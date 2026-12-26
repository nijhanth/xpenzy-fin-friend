export type ImportedMutualFund = {
  name: string;
  units: number;
  invested: number;
  current: number;
  monthlyContribution: number;
  linkedReminderId?: string;
  type: 'Mutual Fund' | 'Stocks';
  /**
   * Only for a previously imported fund that is absent from the new
   * statement and confirmed as redeemed in the import preview: the amount
   * the user says they actually received. Undefined = not a confirmed
   * redemption, so no received amount is recorded.
   */
  receivedAmount?: number;
};

export type ImportedSummary = {
  holdings: ImportedMutualFund[];
  /**
   * Statement date (YYYY-MM-DD), or '' when the file does not state one.
   * Never silently replaced with today: the import preview must ask the
   * user to pick the date before anything is saved.
   */
  asOfDate: string;
  summaryInvested: number;
  summaryCurrent: number;
  source: 'Groww' | 'Angel One';
};

/** Notes prefix written by statement imports (both sources). */
export const isStatementImportedNotes = (notes?: string | null) =>
  !!notes && (notes.startsWith('Imported from mutual fund statement')
    || notes.startsWith('Imported from Angel One statement'));

const normalizedName = (name: string) => name.trim().toLowerCase();

/** An existing holding, reduced to what import classification needs. */
export type ExistingStatementHolding = {
  name: string;
  type: string;
  notes?: string | null;
  invested?: number;
  current?: number;
  linkedReminderId?: string;
  /** Last recorded value before this statement, with its date, if known. */
  lastValue?: number;
  lastValueDate?: string;
};

export type StatementRedemptionPreview = {
  name: string;
  type: 'Mutual Fund' | 'Stocks';
  linkedReminderId: string;
  /** Estimate only: the last value recorded for this fund. */
  lastValue: number;
  lastValueDate: string;
};

export type StatementImportClassification = {
  /** In the statement, not in the app yet: created by the import. */
  newHoldings: ImportedMutualFund[];
  /** In the statement and previously imported: snapshot history updates. */
  updatedHoldings: ImportedMutualFund[];
  /**
   * In the statement but added manually in the app: portfolio history is
   * skipped (only the actual contribution + reminder link are recorded).
   */
  skippedHoldings: ImportedMutualFund[];
  /**
   * Previously imported, absent from this statement, not yet redeemed.
   * These are marked redeemed ONLY if the user ticks the explicit
   * confirmation in the preview; otherwise they are left untouched.
   */
  redeemedFunds: StatementRedemptionPreview[];
  /** Previously imported and already marked redeemed: no change. */
  alreadyRedeemedFunds: StatementRedemptionPreview[];
  /**
   * Absent from this statement, but the statement is older than the fund's
   * last recorded value, so absence proves nothing: not marked redeemed.
   */
  staleRedemptionFunds: StatementRedemptionPreview[];
};

/**
 * Split a parsed statement against the holdings already in the app, so the
 * preview can show New / Updated / Skipped / Will be marked redeemed
 * before anything is saved. Pure: no dates, amounts or reminder links are
 * changed here.
 */
export function classifyStatementImport(
  holdings: ImportedMutualFund[],
  existing: ExistingStatementHolding[],
  statementDate = '',
): StatementImportClassification {
  const classification: StatementImportClassification = {
    newHoldings: [],
    updatedHoldings: [],
    skippedHoldings: [],
    redeemedFunds: [],
    alreadyRedeemedFunds: [],
    staleRedemptionFunds: [],
  };
  const reportKeys = new Set(holdings.map(holding => `${holding.type}:${normalizedName(holding.name)}`));
  const importedTypes = new Set(holdings.map(holding => holding.type));

  for (const holding of holdings) {
    const match = existing.find(item => item.type === holding.type
      && normalizedName(item.name) === normalizedName(holding.name));
    if (!match) classification.newHoldings.push(holding);
    else if (isStatementImportedNotes(match.notes)) classification.updatedHoldings.push(holding);
    else classification.skippedHoldings.push(holding);
  }

  for (const item of existing) {
    if (!importedTypes.has(item.type as 'Mutual Fund' | 'Stocks')) continue;
    if (!isStatementImportedNotes(item.notes)) continue;
    if (reportKeys.has(`${item.type}:${normalizedName(item.name)}`)) continue;
    const preview: StatementRedemptionPreview = {
      name: item.name,
      type: item.type as 'Mutual Fund' | 'Stocks',
      linkedReminderId: item.linkedReminderId || '',
      lastValue: Number(item.lastValue ?? item.current ?? 0),
      lastValueDate: item.lastValueDate || '',
    };
    const alreadyRedeemed = /REDEEMED:\s*\d{4}-\d{2}-\d{2}/.test(item.notes || '')
      && Number(item.invested || 0) === 0 && Number(item.current || 0) === 0;
    if (alreadyRedeemed) classification.alreadyRedeemedFunds.push(preview);
    else if (statementDate && preview.lastValueDate > statementDate) classification.staleRedemptionFunds.push(preview);
    else classification.redeemedFunds.push(preview);
  }

  return classification;
}

export function parseMutualFundSummary(rows: string[][]): ImportedSummary {
  const headerIndex = rows.findIndex(row => row.some(cell => cell?.trim().toLowerCase() === 'scheme name'));
  if (headerIndex < 0) throw new Error('Could not find a “Scheme Name” holdings table in this workbook.');
  const headers = rows[headerIndex].map(value => value?.trim().toLowerCase() || '');
  const column = (name: string) => headers.indexOf(name);
  const nameColumn = column('scheme name');
  const unitsColumn = column('units');
  const investedColumn = column('invested value');
  const currentColumn = column('current value');
  if ([nameColumn, unitsColumn, investedColumn, currentColumn].some(index => index < 0)) {
    throw new Error('The holdings table must include Scheme Name, Units, Invested Value, and Current Value columns.');
  }

  const holdings = new Map<string, ImportedMutualFund>();
  for (const row of rows.slice(headerIndex + 1)) {
    const name = row[nameColumn]?.trim();
    if (!name || name.toLowerCase() === 'total investments' || /^holdings as on \d{4}-\d{2}-\d{2}$/i.test(name)) continue;
    const toAmount = (value?: string) => Number((value || '').replace(/[,₹\s]/g, ''));
    const units = toAmount(row[unitsColumn]);
    const invested = toAmount(row[investedColumn]);
    const current = toAmount(row[currentColumn]);
    if (![units, invested, current].every(Number.isFinite)) continue;
    const currentHolding = holdings.get(name) || { name, units: 0, invested: 0, current: 0, monthlyContribution: 0, type: 'Mutual Fund' as const };
    currentHolding.units += units;
    currentHolding.invested += invested;
    currentHolding.current += current;
    holdings.set(name, currentHolding);
  }
  if (!holdings.size) throw new Error('No mutual fund holdings were found in this workbook.');

  const summaryRow = rows.find(row => row.some(cell => cell?.trim().toLowerCase() === 'total investments'));
  const summaryInvested = summaryRow ? Number((summaryRow[1] || '').replace(/[,₹\s]/g, '')) : NaN;
  const summaryCurrent = summaryRow ? Number((summaryRow[2] || '').replace(/[,₹\s]/g, '')) : NaN;
  const asOfText = rows.flat().find(value => /^HOLDINGS AS ON \d{4}-\d{2}-\d{2}$/i.test(value?.trim() || ''));
  // Missing statement date stays empty; the preview asks the user to pick
  // it. Guessing today would file the snapshot under the wrong month.
  const asOfDate = asOfText?.trim().match(/\d{4}-\d{2}-\d{2}/)?.[0] || '';
  return {
    holdings: [...holdings.values()],
    asOfDate,
    summaryInvested: Number.isFinite(summaryInvested) ? summaryInvested : [...holdings.values()].reduce((sum, item) => sum + item.invested, 0),
    summaryCurrent: Number.isFinite(summaryCurrent) ? summaryCurrent : [...holdings.values()].reduce((sum, item) => sum + item.current, 0),
    source: 'Groww',
  };
}

export function parseAngelOneSummary(rows: string[][]): ImportedSummary {
  const normalized = (value?: string) => (value || '').trim().toLowerCase().replace(/[^a-z0-9]/g, '');
  const headerIndex = rows.findIndex(row => {
    const headers = row.map(normalized);
    return headers.some(value => ['tradingsymbol', 'symbol', 'scripname', 'stockname', 'instrument', 'fundname'].includes(value)) &&
      headers.some(value => ['quantity', 'qty', 'holdingqty', 'units'].includes(value));
  });
  if (headerIndex < 0) throw new Error('Could not find an Angel One holdings table. Include columns for Fund Name or Scrip, Units/Quantity, Invested Value, and Current Value.');
  const headers = rows[headerIndex].map(normalized);
  const findColumn = (...names: string[]) => headers.findIndex(value => names.includes(value));
  const nameColumn = findColumn('tradingsymbol', 'symbol', 'scripname', 'stockname', 'instrument', 'fundname');
  const isMutualFundReport = headers[nameColumn] === 'fundname';
  const unitsColumn = findColumn('quantity', 'qty', 'holdingqty', 'units');
  const investedColumn = findColumn('investedvalue', 'investmentvalue', 'costvalue', 'buyvalue', 'averageprice', 'avgprice', 'buyprice');
  const currentColumn = headers.findIndex(value => ['currentvalue', 'marketvalue', 'holdingvalue', 'ltpvalue', 'presentvalue', 'ltp'].includes(value) || value.startsWith('valueason'));
  if ([nameColumn, unitsColumn, investedColumn, currentColumn].some(index => index < 0)) {
    throw new Error('The Angel One holdings table must include Scrip/Trading Symbol, Quantity, Invested/Buy Value, and Current/Market Value columns.');
  }
  const toAmount = (value?: string) => Number((value || '').replace(/[₹,\s]/g, ''));
  const holdings = new Map<string, ImportedMutualFund>();
  for (const row of rows.slice(headerIndex + 1)) {
    const name = row[nameColumn]?.trim();
    if (!name) continue;
    const units = toAmount(row[unitsColumn]);
    const rawInvested = toAmount(row[investedColumn]);
    const rawCurrent = toAmount(row[currentColumn]);
    const invested = headers[investedColumn] === 'averageprice' || headers[investedColumn] === 'avgprice' || headers[investedColumn] === 'buyprice' ? units * rawInvested : rawInvested;
    const current = headers[currentColumn] === 'ltp' ? units * rawCurrent : rawCurrent;
    if (![units, invested, current].every(Number.isFinite) || units <= 0) continue;
    const holding = holdings.get(name) || { name, units: 0, invested: 0, current: 0, monthlyContribution: 0, type: isMutualFundReport ? 'Mutual Fund' as const : 'Stocks' as const };
    holding.units += units;
    holding.invested += invested;
    holding.current += current;
    holdings.set(name, holding);
  }
  if (!holdings.size) throw new Error('No Angel One stock holdings were found in this workbook.');
  const asOfText = rows.flat().find(value => /(?:as\s*on|statement\s*date)\s*:?\s*\d{1,2}[-/ ]\w+[-/ ]\d{2,4}/i.test(value?.trim() || ''));
  const dateMatch = asOfText?.match(/(\d{1,2})[-/ ]([A-Za-z]{3,9}|\d{1,2})[-/ ](\d{2,4})/);
  // Missing/invalid statement date stays empty; the preview asks the user
  // to pick it instead of silently using today.
  let asOfDate = '';
  if (dateMatch) {
    const month = /^\d+$/.test(dateMatch[2]) ? Number(dateMatch[2]) - 1 : new Date(`${dateMatch[2]} 1, 2000`).getMonth();
    const year = Number(dateMatch[3]) < 100 ? 2000 + Number(dateMatch[3]) : Number(dateMatch[3]);
    const day = Number(dateMatch[1]);
    const parsed = new Date(Date.UTC(year, month, day));
    // Reject rollovers (31 Feb) and unknown month names.
    if (Number.isFinite(parsed.getTime()) && parsed.getUTCFullYear() === year
      && parsed.getUTCMonth() === month && parsed.getUTCDate() === day) {
      asOfDate = `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
  }
  const items = [...holdings.values()];
  return { holdings: items, asOfDate, summaryInvested: items.reduce((sum, item) => sum + item.invested, 0), summaryCurrent: items.reduce((sum, item) => sum + item.current, 0), source: 'Angel One' };
}
