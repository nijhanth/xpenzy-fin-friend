/**
 * Angel One "TradesAndCharges" Excel/CSV import parsing.
 *
 * The sheet carries a charges summary followed by a TradeBook table
 * (Scrip/Contract, Buy/Sell, prices, quantity, charge columns, exchange,
 * date). It also carries personal identifiers (order/trade IDs, client or
 * demat IDs, account numbers, holder name). Those columns are NEVER read:
 * only the whitelisted columns below are looked up by header name, and
 * summary parsing only accepts known charge labels. Nothing returned here
 * can contain an identifier, and the caller never stores the file.
 *
 * Duplicate protection uses a non-ID fingerprint (scrip + side + date +
 * quantity + price + charges + exchange), counted with multiplicity so a
 * genuine repeat trade in one file still imports, while re-importing the
 * same file is blocked.
 */

export type AngelAssetKind = 'equity' | 'etf';

export type AngelChargeBreakdown = {
  brokerage: number;
  gst: number;
  stt: number;
  sebi: number;
  exchangeCharges: number;
  stampDuty: number;
  otherCharges: number;
  ipftCharges: number;
};

export type AngelTrade = {
  scrip: string;
  symbol: string;
  kind: AngelAssetKind;
  side: 'buy' | 'sell';
  /** YYYY-MM-DD */
  date: string;
  quantity: number;
  price: number;
  charges: number;
  chargeBreakdown: AngelChargeBreakdown;
  exchange: string;
  orderType: string;
  segment: string;
  fingerprint: string;
};

export type AngelHolding = {
  key: string;
  scrip: string;
  symbol: string;
  kind: AngelAssetKind;
  exchange: string;
  trades: AngelTrade[];
  buyQuantity: number;
  sellQuantity: number;
  netQuantity: number;
  buyValue: number;
  sellValue: number;
  totalCharges: number;
  firstDate: string;
  lastDate: string;
  lastPrice: number;
  /** False when sells exceed buys at some point (incomplete history). */
  valid: boolean;
  warning: string;
};

export type AngelSummary = {
  totalTrades: number;
  totalCharges: number;
  totalTradeCharges: number;
  totalNonTradeCharges: number;
};

export type AngelImportResult = {
  holdings: AngelHolding[];
  trades: AngelTrade[];
  summary: AngelSummary;
  warnings: string[];
};

export const ANGEL_IMPORT_MAX_BYTES = 2 * 1024 * 1024;
export const ANGEL_IMPORT_ACCEPT = '.xlsx,.csv';

export function validateAngelImportFile(
  file: { name: string; size: number } | null | undefined,
): { ok: true; kind: 'xlsx' | 'csv' } | { ok: false; error: string } {
  if (!file || !file.name) return { ok: false, error: 'Please choose a file.' };
  const extension = file.name.trim().toLowerCase().split('.').pop() || '';
  if (extension !== 'xlsx' && extension !== 'csv') {
    return {
      ok: false,
      error: 'Please choose the Angel One Excel (.xlsx) or CSV file. Older .xls files are not supported — save the file as .xlsx and try again.',
    };
  }
  if (!Number.isFinite(file.size) || file.size <= 0) {
    return { ok: false, error: 'That file is empty. Please choose the Angel One file again.' };
  }
  if (file.size > ANGEL_IMPORT_MAX_BYTES) {
    return { ok: false, error: 'The file must be 2 MB or smaller.' };
  }
  return { ok: true, kind: extension };
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const cellText = (value: unknown) => (value == null ? '' : String(value)).trim();
const round2 = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100;

/** "Scrip/Contract" -> "scripcontract"; "Exchange Turnover Charges" -> "exchangeturnovercharges". */
const normalizeHeader = (value: string) => value.toLowerCase().replace(/[^a-z0-9]/g, '');

/** Identity for matching a scrip across imports/manual entries. */
export function angelScripIdentity(scrip: string, symbol = ''): string {
  const fromSymbol = symbol.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (fromSymbol) return fromSymbol.toLowerCase();
  return scrip
    .toUpperCase()
    .replace(/\b(LIMITED|LTD|PVT|PRIVATE)\b/g, ' ')
    .replace(/[^A-Z0-9]/g, '')
    .toLowerCase();
}

export function angelTradeFingerprint(trade: {
  scrip: string; symbol?: string; side: 'buy' | 'sell'; date: string;
  quantity: number; price: number; charges: number; exchange?: string;
}): string {
  return [
    'angel',
    angelScripIdentity(trade.scrip, trade.symbol || ''),
    trade.side,
    trade.date,
    Number(trade.quantity || 0).toFixed(4),
    Number(trade.price || 0).toFixed(2),
    Number(trade.charges || 0).toFixed(2),
    (trade.exchange || '').toUpperCase(),
  ].join('|');
}

const ETF_PATTERN = /\bETF\b|\bBEES\b|AMC\s*-|-\s*(?:INSURADD|TATSILV|TATAGOLD|AONENIFTY|HDFCNEXT50)\b|\b(?:NIFTY|SENSEX|BANKNIFTY|GOLD|SILVER)\s*(?:ETF|BEES)\b/i;

export function classifyAngelScrip(scrip: string): AngelAssetKind {
  return ETF_PATTERN.test(scrip) ? 'etf' : 'equity';
}

/**
 * Trading symbol only when the scrip itself is code-like (single token,
 * e.g. "YESBANK" or "YESBANK-EQ"). Company names and AMC scheme names do
 * not yield a trustworthy symbol, so they stay blank for the user to fill.
 */
function deriveSymbol(scrip: string): string {
  const text = scrip.trim().toUpperCase();
  if (/\s/.test(text)) return '';
  const symbol = text.replace(/-(?:EQ|BE|BL|SM|ST)$/, '');
  if (!/^[A-Z][A-Z0-9&.-]{1,19}$/.test(symbol) || /\d{6,}/.test(symbol)) return '';
  if (['NSE', 'BSE', 'ETF'].includes(symbol)) return '';
  return symbol;
}

function cleanScrip(value: string): string {
  const text = value.replace(/\s+/g, ' ').trim();
  // A scrip name never contains a long digit run, email or PAN; if it does,
  // the cell is not a scrip name.
  if (!/[A-Za-z]/.test(text) || /\d{7,}/.test(text) || text.includes('@')) return '';
  if (/\b[A-Z]{5}\d{4}[A-Z]\b/.test(text)) return '';
  return text.slice(0, 80);
}

function parseNumber(value: string): number {
  const cleaned = value.replace(/[₹$]/g, ' ').replace(/\brs\.?\b/gi, ' ').replace(/,/g, '');
  const match = cleaned.match(/-?\d+(?:\.\d+)?/);
  if (!match) return NaN;
  if (match[0].replace('-', '').split('.')[0].length >= 9) return NaN;
  const parsed = Number(match[0]);
  return Number.isFinite(parsed) ? parsed : NaN;
}

const amount = (value: string) => {
  const parsed = parseNumber(value);
  return Number.isFinite(parsed) && parsed > 0 ? round2(parsed) : 0;
};

const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6,
  jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12,
};

function isoDate(year: number, month: number, day: number): string {
  if (year < 1990 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) return '';
  const parsed = new Date(Date.UTC(year, month - 1, day));
  if (parsed.getUTCFullYear() !== year || parsed.getUTCMonth() !== month - 1 || parsed.getUTCDate() !== day) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${year}-${pad(month)}-${pad(day)}`;
}

/** DD/MM/YYYY (optional time), YYYY-MM-DD, DD-Mon-YYYY, Excel serials. */
function parseDate(value: string): string {
  const text = value.trim();
  if (!text) return '';
  if (/^\d{5}(?:\.\d+)?$/.test(text)) {
    const serial = Math.floor(Number(text));
    if (serial > 20000 && serial < 90000) {
      const date = new Date(Date.UTC(1899, 11, 30) + serial * 86_400_000);
      return isoDate(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate());
    }
    return '';
  }
  let match = text.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (match) return isoDate(Number(match[1]), Number(match[2]), Number(match[3]));
  match = text.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})/);
  if (match) {
    let day = Number(match[1]);
    let month = Number(match[2]);
    const year = Number(match[3]) < 100 ? 2000 + Number(match[3]) : Number(match[3]);
    if (month > 12 && day <= 12) [day, month] = [month, day];
    return isoDate(year, month, day);
  }
  match = text.match(/^(\d{1,2})[-\s/]([A-Za-z]{3,9})[-\s/,]+(\d{2,4})/);
  if (match) {
    const month = MONTHS[match[2].toLowerCase().slice(0, 4)] || MONTHS[match[2].toLowerCase().slice(0, 3)];
    const year = Number(match[3]) < 100 ? 2000 + Number(match[3]) : Number(match[3]);
    return month ? isoDate(year, month, Number(match[1])) : '';
  }
  return '';
}

// ---------------------------------------------------------------------------
// Summary (whitelisted charge labels only)
// ---------------------------------------------------------------------------

const SUMMARY_LABELS: Record<string, keyof AngelSummary> = {
  totaltrades: 'totalTrades',
  totalcharges: 'totalCharges',
  totaltradecharges: 'totalTradeCharges',
  totalnontradecharges: 'totalNonTradeCharges',
};

function parseSummary(rows: string[][], upToRow: number): AngelSummary {
  const summary: AngelSummary = { totalTrades: 0, totalCharges: 0, totalTradeCharges: 0, totalNonTradeCharges: 0 };
  for (let rowIndex = 0; rowIndex < upToRow; rowIndex += 1) {
    const row = rows[rowIndex];
    for (let cellIndex = 0; cellIndex < row.length - 1; cellIndex += 1) {
      const field = SUMMARY_LABELS[normalizeHeader(cellText(row[cellIndex]))];
      if (!field || summary[field]) continue;
      const value = parseNumber(cellText(row[cellIndex + 1]));
      if (Number.isFinite(value) && value >= 0) {
        summary[field] = field === 'totalTrades' ? Math.round(value) : round2(value);
      }
    }
  }
  return summary;
}

// ---------------------------------------------------------------------------
// TradeBook table
// ---------------------------------------------------------------------------

type TradeField =
  | 'scrip' | 'side' | 'buyPrice' | 'sellPrice' | 'quantity'
  | 'brokerage' | 'gst' | 'stt' | 'sebi' | 'exchangeCharges' | 'stampDuty'
  | 'otherCharges' | 'ipftCharges' | 'orderType' | 'segment' | 'exchange' | 'date';

/**
 * Whitelist of columns read from the sheet. Identifier columns (Order ID,
 * Trade ID, Client ID, Demat, Account, Name, ...) are deliberately absent,
 * so their cells are never touched.
 */
const COLUMN_LABELS: Record<string, TradeField> = {
  scripcontract: 'scrip',
  scrip: 'scrip',
  contract: 'scrip',
  instrument: 'scrip',
  symbol: 'scrip',
  buysell: 'side',
  transactiontype: 'side',
  buyprice: 'buyPrice',
  sellprice: 'sellPrice',
  quantity: 'quantity',
  qty: 'quantity',
  brokerage: 'brokerage',
  gst: 'gst',
  stt: 'stt',
  sebitax: 'sebi',
  sebicharges: 'sebi',
  sebi: 'sebi',
  exchangeturnovercharges: 'exchangeCharges',
  exchangeturnovercharge: 'exchangeCharges',
  exchangecharges: 'exchangeCharges',
  transactioncharges: 'exchangeCharges',
  stampduty: 'stampDuty',
  othercharges: 'otherCharges',
  ipftcharges: 'ipftCharges',
  ordertype: 'orderType',
  segment: 'segment',
  exchange: 'exchange',
  date: 'date',
  tradedate: 'date',
};

function groupHoldings(trades: AngelTrade[]): AngelHolding[] {
  const byKey = new Map<string, AngelTrade[]>();
  for (const trade of trades) {
    const key = `${trade.kind}|${angelScripIdentity(trade.scrip, trade.symbol)}|${trade.exchange}`;
    byKey.set(key, [...(byKey.get(key) || []), trade]);
  }
  const holdings: AngelHolding[] = [];
  for (const [key, group] of byKey) {
    const ordered = [...group].sort((a, b) => a.date.localeCompare(b.date));
    let running = 0;
    let valid = true;
    for (const trade of ordered) {
      running += trade.side === 'buy' ? trade.quantity : -trade.quantity;
      if (running < -1e-8) valid = false;
    }
    const buys = ordered.filter(trade => trade.side === 'buy');
    const sells = ordered.filter(trade => trade.side === 'sell');
    holdings.push({
      key,
      scrip: ordered[0].scrip,
      symbol: ordered[0].symbol,
      kind: ordered[0].kind,
      exchange: ordered[0].exchange,
      trades: ordered,
      buyQuantity: round2(buys.reduce((sum, trade) => sum + trade.quantity, 0)),
      sellQuantity: round2(sells.reduce((sum, trade) => sum + trade.quantity, 0)),
      netQuantity: round2(running),
      buyValue: round2(buys.reduce((sum, trade) => sum + trade.quantity * trade.price, 0)),
      sellValue: round2(sells.reduce((sum, trade) => sum + trade.quantity * trade.price, 0)),
      totalCharges: round2(ordered.reduce((sum, trade) => sum + trade.charges, 0)),
      firstDate: ordered[0].date,
      lastDate: ordered[ordered.length - 1].date,
      lastPrice: ordered[ordered.length - 1].price,
      valid,
      warning: valid ? '' : 'Sell quantity is more than buy quantity in this file. Import the full history or add the missing buys first.',
    });
  }
  return holdings.sort((a, b) => a.kind.localeCompare(b.kind) || a.scrip.localeCompare(b.scrip));
}

export function parseAngelRows(rows: string[][]): AngelImportResult {
  const safeRows = (Array.isArray(rows) ? rows : [])
    .map(row => (Array.isArray(row) ? row.map(cellText) : []));
  const warnings: string[] = [];

  let headerIndex = -1;
  let columns = new Map<TradeField, number>();
  for (let rowIndex = 0; rowIndex < safeRows.length; rowIndex += 1) {
    const found = new Map<TradeField, number>();
    safeRows[rowIndex].forEach((cell, cellIndex) => {
      const field = COLUMN_LABELS[normalizeHeader(cell)];
      if (field && !found.has(field)) found.set(field, cellIndex);
    });
    if (found.has('scrip') && found.has('side') && found.has('quantity')) {
      headerIndex = rowIndex;
      columns = found;
      break;
    }
  }
  if (headerIndex < 0) {
    return {
      holdings: [], trades: [],
      summary: { totalTrades: 0, totalCharges: 0, totalTradeCharges: 0, totalNonTradeCharges: 0 },
      warnings: ['TradeBook table was not found. Please choose the Angel One TradesAndCharges Excel/CSV file.'],
    };
  }

  const summary = parseSummary(safeRows, headerIndex);
  const get = (row: string[], field: TradeField) => {
    const index = columns.get(field);
    return index === undefined ? '' : cellText(row[index]);
  };

  const trades: AngelTrade[] = [];
  let skipped = 0;
  for (let rowIndex = headerIndex + 1; rowIndex < safeRows.length; rowIndex += 1) {
    const row = safeRows[rowIndex];
    const scrip = cleanScrip(get(row, 'scrip'));
    if (!scrip || /^(grand\s+)?total\b/i.test(scrip)) continue;
    const sideText = get(row, 'side').toLowerCase();
    const side = sideText.startsWith('b') ? 'buy' : sideText.startsWith('s') ? 'sell' : null;
    const quantity = parseNumber(get(row, 'quantity'));
    const price = amount(get(row, side === 'sell' ? 'sellPrice' : 'buyPrice'))
      || amount(get(row, side === 'sell' ? 'buyPrice' : 'sellPrice'));
    const date = parseDate(get(row, 'date'));
    if (!side || !Number.isFinite(quantity) || quantity <= 0 || quantity > 10_000_000 || !(price > 0) || !date) {
      skipped += 1;
      continue;
    }
    const chargeBreakdown: AngelChargeBreakdown = {
      brokerage: amount(get(row, 'brokerage')),
      gst: amount(get(row, 'gst')),
      stt: amount(get(row, 'stt')),
      sebi: amount(get(row, 'sebi')),
      exchangeCharges: amount(get(row, 'exchangeCharges')),
      stampDuty: amount(get(row, 'stampDuty')),
      otherCharges: amount(get(row, 'otherCharges')),
      ipftCharges: amount(get(row, 'ipftCharges')),
    };
    const charges = round2(Object.values(chargeBreakdown).reduce((sum, value) => sum + value, 0));
    const exchangeText = get(row, 'exchange').toUpperCase();
    const exchange = /\bBSE\b/.test(exchangeText) && !/\bNSE\b/.test(exchangeText) ? 'BSE' : 'NSE';
    const symbol = deriveSymbol(scrip);
    const trade: AngelTrade = {
      scrip,
      symbol,
      kind: classifyAngelScrip(scrip),
      side,
      date,
      quantity: Math.round(quantity * 10_000) / 10_000,
      price,
      charges,
      chargeBreakdown,
      exchange,
      orderType: cleanScrip(get(row, 'orderType')),
      segment: cleanScrip(get(row, 'segment')),
      fingerprint: '',
    };
    trade.fingerprint = angelTradeFingerprint(trade);
    trades.push(trade);
  }

  if (!trades.length) {
    warnings.push('No buy/sell trades were found in this file.');
  }
  if (skipped > 0) {
    warnings.push(`${skipped} row${skipped === 1 ? '' : 's'} could not be read and will be skipped.`);
  }
  if (summary.totalTrades > 0 && summary.totalTrades !== trades.length + skipped) {
    warnings.push(`File summary says ${summary.totalTrades} trades; ${trades.length} readable trades found. Check the preview before saving.`);
  }

  return { holdings: groupHoldings(trades), trades, summary, warnings };
}

/** Splits CSV text into rows, honouring quoted fields and escaped quotes. */
function splitCsv(text: string): string[][] {
  const clean = text.replace(/^\uFEFF/, '');
  const firstLine = clean.split(/\r\n|\r|\n/).find(line => line.trim() !== '') || '';
  const delimiter = firstLine.includes('\t') && !firstLine.includes(',')
    ? '\t'
    : (firstLine.split(';').length > firstLine.split(',').length ? ';' : ',');
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  for (let index = 0; index < clean.length; index += 1) {
    const char = clean[index];
    if (inQuotes) {
      if (char === '"') {
        if (clean[index + 1] === '"') { field += '"'; index += 1; } else inQuotes = false;
      } else field += char;
    } else if (char === '"' && field === '') {
      inQuotes = true;
    } else if (char === delimiter) {
      row.push(field); field = '';
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && clean[index + 1] === '\n') index += 1;
      row.push(field); field = ''; rows.push(row); row = [];
    } else field += char;
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  return rows;
}

export function parseAngelCsv(text: string): AngelImportResult {
  if (!text || !text.trim()) {
    return {
      holdings: [], trades: [],
      summary: { totalTrades: 0, totalCharges: 0, totalTradeCharges: 0, totalNonTradeCharges: 0 },
      warnings: ['No buy/sell trades were found in this file.'],
    };
  }
  return parseAngelRows(splitCsv(text));
}

// ---------------------------------------------------------------------------
// Duplicate protection against already-saved holdings
// ---------------------------------------------------------------------------

type ExistingInvestment = { id: string; type: string; name: string };
type ExistingDetails = { investment_id: string; asset_kind?: string | null; symbol?: string | null; exchange?: string | null };
type ExistingEvent = {
  investment_id: string; event_type: string; date: string;
  quantity: number | null; unit_price: number | null; fees: number; taxes: number;
};

/**
 * Fingerprint counts for trades already saved in Xpenzy. Imported buys are
 * stored as 'opening' (old holding, no bank deduction) and manual buys as
 * 'purchase'; both count as the same buy for duplicate purposes.
 */
export function existingAngelFingerprintCounts(
  investments: ExistingInvestment[],
  details: ExistingDetails[],
  events: ExistingEvent[],
): Map<string, number> {
  const counts = new Map<string, number>();
  const byId = new Map(investments.map(item => [item.id, item]));
  const detailsById = new Map(details.map(item => [item.investment_id, item]));
  for (const event of events) {
    if (event.event_type !== 'opening' && event.event_type !== 'purchase' && event.event_type !== 'sale') continue;
    const investment = byId.get(event.investment_id);
    if (!investment || !['Equity', 'ETF', 'Stocks'].includes(investment.type)) continue;
    const detail = detailsById.get(event.investment_id);
    const identities = new Set([
      angelScripIdentity(investment.name, detail?.symbol || ''),
      angelScripIdentity(investment.name, ''),
    ]);
    for (const identity of identities) {
      const fingerprint = angelTradeFingerprint({
        scrip: identity,
        side: event.event_type === 'sale' ? 'sell' : 'buy',
        date: event.date,
        quantity: Number(event.quantity || 0),
        price: Number(event.unit_price || 0),
        charges: round2(Number(event.fees || 0) + Number(event.taxes || 0)),
        exchange: detail?.exchange || 'NSE',
      });
      counts.set(fingerprint, (counts.get(fingerprint) || 0) + 1);
    }
  }
  return counts;
}

/**
 * Remove trades that are already saved (counted with multiplicity).
 * Returns holdings containing only new trades, plus how many were blocked.
 */
export function filterDuplicateAngelTrades(
  holdings: AngelHolding[],
  existingCounts: Map<string, number>,
): { holdings: AngelHolding[]; duplicateCount: number } {
  const remaining = new Map(existingCounts);
  let duplicateCount = 0;
  const newTrades: AngelTrade[] = [];
  for (const holding of holdings) {
    for (const trade of holding.trades) {
      const count = remaining.get(trade.fingerprint) || 0;
      if (count > 0) {
        remaining.set(trade.fingerprint, count - 1);
        duplicateCount += 1;
      } else {
        newTrades.push(trade);
      }
    }
  }
  return { holdings: groupHoldings(newTrades), duplicateCount };
}
