export type ImportedMutualFund = {
  name: string;
  units: number;
  invested: number;
  current: number;
  monthlyContribution: number;
  linkedReminderId?: string;
  type: 'Mutual Fund' | 'Stocks';
};

export type ImportedSummary = {
  holdings: ImportedMutualFund[];
  asOfDate: string;
  summaryInvested: number;
  summaryCurrent: number;
  source: 'Groww' | 'Angel One';
};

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
  const asOfDate = asOfText?.trim().match(/\d{4}-\d{2}-\d{2}/)?.[0] || new Date().toISOString().slice(0, 10);
  return {
    holdings: [...holdings.values()],
    asOfDate,
    summaryInvested: Number.isFinite(summaryInvested) ? summaryInvested : [...holdings.values()].reduce((sum, item) => sum + item.invested, 0),
    summaryCurrent: Number.isFinite(summaryCurrent) ? summaryCurrent : [...holdings.values()].reduce((sum, item) => sum + item.current, 0),
    source: 'Groww',
  };
}
