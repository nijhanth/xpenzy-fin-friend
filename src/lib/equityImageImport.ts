/**
 * Equity / ETF draft extraction from AI or OCR text taken from a broker
 * screenshot (e.g. an Angel One holding screen).
 *
 * Privacy rule: a screenshot can also show a demat account number, client
 * ID, PAN, phone, etc. Those must NEVER reach the draft. This module only
 * ever returns the whitelisted fields below, strips lines/segments that
 * carry account-style identifiers before parsing, and ignores long digit
 * runs wherever they appear. Nothing here is saved; the caller shows the
 * draft for the user to confirm and correct.
 */

export type EquityAssetKind = 'equity' | 'etf';

export type EquityImageDraft = {
  assetKind: EquityAssetKind;
  name: string;
  symbol: string;
  /** 'NSE' | 'BSE' | '' when the screenshot does not say. */
  exchange: string;
  broker: string;
  portfolio: string;
  /** YYYY-MM-DD, or '' when no buy/purchase date is stated. Never guessed. */
  buyDate: string;
  quantity: number;
  buyPrice: number;
  currentPrice: number;
  charges: number;
};

const emptyDraft = (): EquityImageDraft => ({
  assetKind: 'equity',
  name: '',
  symbol: '',
  exchange: '',
  broker: '',
  portfolio: '',
  buyDate: '',
  quantity: 0,
  buyPrice: 0,
  currentPrice: 0,
  charges: 0,
});

/* ------------------------------------------------------------------ */
/* Identifier stripping                                                */
/* ------------------------------------------------------------------ */

/**
 * Labels whose value is a personal/account identifier. A line starting
 * with one of these is dropped whole; a segment after one of these
 * inside another line is cut off.
 */
const SENSITIVE_LABEL =
  /\b(?:demat(?!\s+broker\b)(?:\s*(?:account|a\/c|id|no\.?|number))?|client\s*(?:id|code|no\.?|number)|account\s*(?:id|no\.?|number)|a\/c\s*(?:no\.?|number)|dp\s*id|bo\s*id|beneficiary(?:\s*(?:id|account))?|pan(?:\s*(?:no\.?|number|card))?|aadha?ar(?:\s*(?:no\.?|number))?|folio\s*(?:no\.?|number)|uan|crn|customer\s*(?:id|no\.?|number|name)|client\s*name|account\s*holder|holder\s*name|user\s*id|login\s*id|mobile(?:\s*(?:no\.?|number))?|phone(?:\s*(?:no\.?|number))?|e-?mail(?:\s*(?:id|address))?|isin)\b/i;

/** Long digit runs and grouped digit blocks look like account numbers. */
const LONG_DIGITS = /\b\d{7,}\b/g;
const GROUPED_DIGITS = /\b\d{3,4}(?:[ -]\d{3,4}){2,}\b/g;
const PAN_PATTERN = /\b[A-Z]{5}\d{4}[A-Z]\b/g;
const EMAIL_PATTERN = /\b[^\s@]+@[^\s@]+\.[^\s@]+\b/g;
const MASKED_ID = /[•*xX]{2,}[\d•*xX-]*/g;

/** Remove identifier-bearing text before any field extraction runs. */
function stripSensitiveText(text: string): string {
  return text
    .split(/\r?\n/)
    .map((line) => {
      if (/[{}]/.test(line) || /["'][A-Za-z_]+["']\s*:/.test(line)) return line;
      const label = line.match(SENSITIVE_LABEL);
      if (!label || label.index === undefined) return line;
      const before = line.slice(0, label.index).replace(/[\s:|-]+$/, '');
      // "Demat Account: 1234…" -> drop the line. "YESBANK  Client ID: X"
      // -> keep only what came before the label.
      return before.length >= 2 && /[A-Za-z]/.test(before) ? before : '';
    })
    .join('\n')
    .replace(EMAIL_PATTERN, ' ')
    .replace(PAN_PATTERN, ' ')
    .replace(GROUPED_DIGITS, ' ')
    .replace(LONG_DIGITS, ' ')
    .replace(MASKED_ID, ' ');
}

/** Clean a free-text field (name / broker): no IDs, no long digit runs. */
function cleanText(value: unknown, maxLength = 80): string {
  if (typeof value !== 'string' && typeof value !== 'number') return '';
  let text = String(value);
  const label = text.match(SENSITIVE_LABEL);
  if (label && label.index !== undefined) text = text.slice(0, label.index);
  text = text
    .replace(EMAIL_PATTERN, ' ')
    .replace(PAN_PATTERN, ' ')
    .replace(GROUPED_DIGITS, ' ')
    .replace(LONG_DIGITS, ' ')
    .replace(MASKED_ID, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[\s:|,•·-]+|[\s:|,•·-]+$/g, '')
    .trim();
  // A value that is only digits/punctuation is an ID, not a name.
  if (!/[A-Za-z]/.test(text)) return '';
  return text.slice(0, maxLength).trim();
}

function cleanSymbol(value: unknown): string {
  if (typeof value !== 'string' && typeof value !== 'number') return '';
  let symbol = String(value).trim().toUpperCase();
  // "YESBANK-EQ" / "YESBANK EQ" / "YESBANK (NSE)" -> YESBANK
  symbol = symbol.replace(/\s*\((?:NSE|BSE)\)\s*$/, '');
  symbol = symbol.split(/[\s|•·/]+/)[0] || '';
  symbol = symbol.replace(/-(?:EQ|BE|BL|SM|ST)$/, '');
  symbol = symbol.replace(/[^A-Z0-9&.-]/g, '').replace(/^[.-]+|[.-]+$/g, '');
  // Must contain a letter (rejects BSE scrip codes and account numbers),
  // must not embed a long digit run, and tickers are short.
  if (!/[A-Z]/.test(symbol) || /\d{6,}/.test(symbol) || symbol.length > 20) return '';
  if (['NSE', 'BSE', 'ETF', 'EQ', 'CNC', 'MIS', 'NRML'].includes(symbol)) return '';
  return symbol;
}

function cleanExchange(value: unknown): string {
  if (typeof value !== 'string') return '';
  const upper = value.toUpperCase();
  if (/\bNSE\b/.test(upper) && /\bBSE\b/.test(upper)) return 'NSE/BSE';
  const match = upper.match(/\b(NSE|BSE)\b/);
  return match ? match[1] : '';
}

const KNOWN_BROKERS: Array<[RegExp, string]> = [
  [/\bangel\s*(?:one|broking)\b/i, 'Angel One'],
  [/\bzerodha\b|\bkite\b/i, 'Zerodha'],
  [/\bgroww\b/i, 'Groww'],
  [/\bupstox\b/i, 'Upstox'],
  [/\bdhan\b/i, 'Dhan'],
  [/\bicici\s*direct\b/i, 'ICICI Direct'],
  [/\bhdfc\s*securities\b/i, 'HDFC Securities'],
  [/\bkotak\s*(?:securities|neo)\b/i, 'Kotak Securities'],
  [/\bmotilal\s*oswal\b/i, 'Motilal Oswal'],
  [/\bsharekhan\b/i, 'Sharekhan'],
  [/\b5paisa\b/i, '5paisa'],
  [/\bpaytm\s*money\b/i, 'Paytm Money'],
  [/\bfyers\b/i, 'Fyers'],
  [/\biifl(?:\s*securities)?\b/i, 'IIFL Securities'],
  [/\baxis\s*direct\b/i, 'Axis Direct'],
  [/\bsbi\s*secur(?:ities)?\b/i, 'SBI Securities'],
  [/\bgeojit\b/i, 'Geojit'],
  [/\balice\s*blue\b/i, 'Alice Blue'],
  [/\bindmoney\b/i, 'INDmoney'],
  [/\bnuvama\b/i, 'Nuvama'],
  [/\banand\s*rathi\b/i, 'Anand Rathi'],
  [/\bchoice(?:\s*broking)?\b/i, 'Choice'],
  [/\bblinkx\b/i, 'BlinkX'],
  [/\bm\.?\s*stock\b/i, 'm.Stock'],
  [/\bventura\b/i, 'Ventura'],
];

function canonicalBroker(text: string): string {
  for (const [pattern, name] of KNOWN_BROKERS) {
    if (pattern.test(text)) return name;
  }
  return '';
}

function cleanBroker(value: unknown): string {
  const text = cleanText(value, 40);
  if (!text) return '';
  return canonicalBroker(text) || text;
}

/* ------------------------------------------------------------------ */
/* Numbers and dates                                                   */
/* ------------------------------------------------------------------ */

/**
 * Parse a money/quantity value. A bare integer with 9+ digits is treated
 * as an account-style ID and ignored, never as a price or quantity.
 */
function toNumber(value: unknown): number {
  if (typeof value === 'number') {
    return Number.isFinite(value) && Math.abs(value) < 100_000_000 ? value : 0;
  }
  if (typeof value !== 'string') return 0;
  const cleaned = value.replace(/[₹,\s]/g, '').replace(/^(?:rs\.?|inr)/i, '');
  const match = cleaned.match(/-?\d+(?:\.\d+)?/);
  if (!match) return 0;
  const integerPart = match[0].replace('-', '').split('.')[0];
  if (integerPart.length >= 9) return 0;
  const parsed = Number(match[0]);
  return Number.isFinite(parsed) ? parsed : 0;
}

const round2 = (value: number) => Math.round(value * 100) / 100;

function cleanAmount(value: unknown, max = 10_000_000): number {
  const parsed = toNumber(value);
  if (!Number.isFinite(parsed) || parsed <= 0 || parsed > max) return 0;
  return round2(parsed);
}

function cleanQuantity(value: unknown): number {
  const parsed = toNumber(value);
  if (!Number.isFinite(parsed) || parsed <= 0 || parsed > 10_000_000) return 0;
  return Math.round(parsed * 10_000) / 10_000;
}

const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6,
  jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12,
};

function isoDate(year: number, month: number, day: number): string {
  if (year < 1990 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) return '';
  const parsed = new Date(Date.UTC(year, month - 1, day));
  if (
    parsed.getUTCFullYear() !== year
    || parsed.getUTCMonth() !== month - 1
    || parsed.getUTCDate() !== day
  ) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${year}-${pad(month)}-${pad(day)}`;
}

/** Accept YYYY-MM-DD, DD/MM/YYYY, DD-MM-YYYY, DD MMM YYYY, MMM DD, YYYY. */
function cleanDate(value: unknown): string {
  if (typeof value !== 'string') return '';
  const text = value.trim();
  let match = text.match(/\b(\d{4})-(\d{1,2})-(\d{1,2})\b/);
  if (match) return isoDate(Number(match[1]), Number(match[2]), Number(match[3]));
  match = text.match(/\b(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})\b/);
  if (match) {
    const year = Number(match[3]) < 100 ? 2000 + Number(match[3]) : Number(match[3]);
    return isoDate(year, Number(match[2]), Number(match[1]));
  }
  match = text.match(/\b(\d{1,2})[ -]([A-Za-z]{3,9})[ -](\d{2,4})\b/);
  if (match) {
    const month = MONTHS[match[2].slice(0, 3).toLowerCase()];
    const year = Number(match[3]) < 100 ? 2000 + Number(match[3]) : Number(match[3]);
    return month ? isoDate(year, month, Number(match[1])) : '';
  }
  match = text.match(/\b([A-Za-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})\b/);
  if (match) {
    const month = MONTHS[match[1].slice(0, 3).toLowerCase()];
    return month ? isoDate(Number(match[3]), month, Number(match[2])) : '';
  }
  return '';
}

function detectAssetKind(...texts: string[]): EquityAssetKind {
  const joined = texts.join(' ');
  if (/\betf\b/i.test(joined) || /\bbees\b/i.test(joined)) return 'etf';
  return 'equity';
}

/* ------------------------------------------------------------------ */
/* sanitizeEquityDraft                                                 */
/* ------------------------------------------------------------------ */

const ALIASES: Record<string, string[]> = {
  assetKind: ['assetKind', 'asset_kind', 'kind', 'type', 'assetType', 'asset_type', 'category'],
  name: ['name', 'company', 'companyName', 'company_name', 'stockName', 'stock_name', 'scrip', 'scripName', 'scrip_name', 'instrument', 'security', 'holdingName', 'holding_name', 'title'],
  symbol: ['symbol', 'ticker', 'tradingSymbol', 'trading_symbol', 'stockSymbol', 'stock_symbol'],
  exchange: ['exchange', 'market'],
  broker: ['broker', 'brokerName', 'broker_name', 'platform', 'source'],
  portfolio: ['portfolio', 'portfolioName', 'portfolio_name', 'portfolioType', 'portfolio_type'],
  buyDate: ['buyDate', 'buy_date', 'purchaseDate', 'purchase_date', 'tradeDate', 'trade_date', 'boughtOn', 'bought_on', 'investedOn', 'invested_on', 'date'],
  quantity: ['quantity', 'qty', 'units', 'shares', 'holdingQty', 'holding_qty', 'holdingQuantity'],
  buyPrice: ['buyPrice', 'buy_price', 'averagePrice', 'average_price', 'avgPrice', 'avg_price', 'avgCost', 'avg_cost', 'purchasePrice', 'purchase_price', 'costPrice', 'cost_price'],
  currentPrice: ['currentPrice', 'current_price', 'ltp', 'marketPrice', 'market_price', 'lastPrice', 'last_price', 'cmp', 'currentMarketPrice', 'price'],
  charges: ['charges', 'totalCharges', 'total_charges', 'brokerage', 'fees', 'transactionCharges', 'transaction_charges'],
  investedValue: ['investedValue', 'invested_value', 'invested', 'buyValue', 'buy_value', 'costValue', 'cost_value'],
  currentValue: ['currentValue', 'current_value', 'marketValue', 'market_value', 'holdingValue', 'holding_value'],
};

function pick(source: Record<string, unknown>, field: string): unknown {
  for (const key of ALIASES[field]) {
    if (source[key] !== undefined && source[key] !== null && source[key] !== '') return source[key];
  }
  return undefined;
}

/**
 * Turn any AI/OCR-produced object into a safe draft. Only whitelisted
 * fields (and their aliases) are read — demat/client/account IDs and any
 * other extra keys are dropped — and every value is cleaned, so a long
 * digit ID can never survive in a name, symbol, broker or amount.
 */
export function sanitizeEquityDraft(input: unknown): EquityImageDraft {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return emptyDraft();
  const source = input as Record<string, unknown>;

  const symbol = cleanSymbol(pick(source, 'symbol'));
  let name = cleanText(pick(source, 'name'));
  // A name that is just the symbol/exchange decoration adds nothing.
  name = name.replace(/\s*\((?:NSE|BSE)\)\s*$/i, '').replace(/\s*[|•·/-]?\s*(?:NSE|BSE)\s*$/i, '').trim();
  if (!name && symbol) name = symbol;

  const quantity = cleanQuantity(pick(source, 'quantity'));
  let buyPrice = cleanAmount(pick(source, 'buyPrice'));
  let currentPrice = cleanAmount(pick(source, 'currentPrice'));
  // Holdings screens often show totals instead of per-share prices.
  if (!buyPrice && quantity > 0) {
    const invested = cleanAmount(pick(source, 'investedValue'), 1_000_000_000);
    if (invested > 0) buyPrice = round2(invested / quantity);
  }
  if (!currentPrice && quantity > 0) {
    const current = cleanAmount(pick(source, 'currentValue'), 1_000_000_000);
    if (current > 0) currentPrice = round2(current / quantity);
  }

  const kindText = cleanText(pick(source, 'assetKind'), 30);
  return {
    assetKind: detectAssetKind(kindText, name, symbol),
    name,
    symbol,
    exchange: cleanExchange(pick(source, 'exchange')),
    broker: cleanBroker(pick(source, 'broker')),
    portfolio: /[{}"]/.test(String(pick(source, 'portfolio') ?? '')) ? '' : cleanText(pick(source, 'portfolio'), 80),
    buyDate: cleanDate(pick(source, 'buyDate')),
    quantity,
    buyPrice,
    currentPrice,
    charges: cleanAmount(pick(source, 'charges')),
  };
}

/* ------------------------------------------------------------------ */
/* JSON-ish extraction                                                 */
/* ------------------------------------------------------------------ */

function tryParseJson(text: string): unknown {
  const start = text.search(/[[{]/);
  if (start < 0) return null;
  const end = Math.max(text.lastIndexOf('}'), text.lastIndexOf(']'));
  if (end <= start) return null;
  const slice = text.slice(start, end + 1);
  const attempts = [
    slice,
    // Trailing commas.
    slice.replace(/,\s*([}\]])/g, '$1'),
    // Single quotes and unquoted keys (common AI output).
    slice
      .replace(/([{,]\s*)([A-Za-z_][A-Za-z0-9_]*)\s*:/g, '$1"$2":')
      .replace(/'([^']*)'/g, '"$1"')
      .replace(/,\s*([}\]])/g, '$1'),
  ];
  for (const attempt of attempts) {
    try {
      return JSON.parse(attempt);
    } catch {
      // try the next repair
    }
  }
  return null;
}

const KNOWN_KEYS = new Set(Object.values(ALIASES).flat());

/** Find the object that actually holds holding fields (unwrap nesting). */
function findDraftObject(value: unknown, depth = 0): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || depth > 3) return null;
  if (Array.isArray(value)) {
    for (const item of value) {
      const found = findDraftObject(item, depth + 1);
      if (found) return found;
    }
    return null;
  }
  const record = value as Record<string, unknown>;
  if (Object.keys(record).some((key) => KNOWN_KEYS.has(key))) return record;
  for (const nested of Object.values(record)) {
    const found = findDraftObject(nested, depth + 1);
    if (found) return found;
  }
  return null;
}

/* ------------------------------------------------------------------ */
/* OCR / labelled-text extraction                                      */
/* ------------------------------------------------------------------ */

/**
 * Find "Label: value", "Label value", or a label on its own line with
 * the value on the next line (how broker apps stack fields).
 */
function labelledValue(lines: string[], labels: RegExp[]): string {
  for (const label of labels) {
    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i].replace(/^["']|["'],?$/g, '').trim();
      const match = line.match(label);
      if (!match || match.index === undefined) continue;
      const rest = line
        .slice(match.index + match[0].length)
        .replace(/^[\s:"'=|-]+/, '')
        .replace(/["'],?$/, '')
        .trim();
      if (rest) return rest.split(/["']\s*,\s*["']/)[0].replace(/["'],?$/, '').trim();
      const next = lines.slice(i + 1).find((candidate) => candidate.trim());
      if (next && !/^[A-Za-z][A-Za-z .]{2,}[:|]/.test(next.trim())) return next.trim();
    }
  }
  return '';
}

const NON_NAME_LINE =
  /\b(?:holdings?|portfolio|watchlist|orders?|positions?|invested|current\s*value|market\s*value|profit|loss|p\s*&\s*l|returns?|day\s*change|total|quantity|qty|avg|average|ltp|price|charges?|brokerage|buy|sell|equity|delivery|cash|margin|funds?|balance|statement|as\s*on|profit\s*&\s*loss|unrealised|realised|overall|today|gainers?|losers?)\b/i;

function heuristicNameSymbol(lines: string[], broker: string): { name: string; symbol: string } {
  // "Yes Bank (YESBANK)" or "YESBANK (NSE)" style lines first.
  for (const line of lines) {
    const match = line.match(/^(.+?)\s*\(([A-Z][A-Z0-9&.-]{1,19})\)\s*$/);
    if (match && !/^(?:NSE|BSE)$/.test(match[2]) && /[A-Za-z]/.test(match[1])) {
      const name = cleanText(match[1]);
      const symbol = cleanSymbol(match[2]);
      if (name && symbol && !NON_NAME_LINE.test(name)) return { name, symbol };
    }
  }

  const candidates = lines
    .map((line) => line.replace(/^[-•·*]\s*/, '').trim())
    .filter((line) => {
      if (!line || !/[A-Za-z]/.test(line)) return false;
      if (/[{}[\]"]/.test(line) || /:\s*\S/.test(line)) return false;
      if (NON_NAME_LINE.test(line)) return false;
      if (broker && line.toLowerCase() === broker.toLowerCase()) return false;
      if (canonicalBroker(line) && line.split(/\s+/).length <= 3) return false;
      if (/^(?:NSE|BSE|ETF|EQ|CNC|MIS|NRML)$/i.test(line)) return false;
      if (cleanDate(line)) return false;
      // Mostly numbers / percentages / currency is a figure, not a name.
      const letters = (line.match(/[A-Za-z]/g) || []).length;
      return letters >= 2 && letters >= line.replace(/\s/g, '').length / 2;
    });

  // "YESBANK • NSE", "YESBANK | BSE", "YESBANK - NSE"
  let symbol = '';
  for (const line of lines) {
    const match = line.match(/\b([A-Z][A-Z0-9&.-]{1,19})(?:-(?:EQ|BE))?\s*[|•·/-]\s*(?:NSE|BSE)\b/);
    if (match) {
      symbol = cleanSymbol(match[1]);
      if (symbol) break;
    }
    const reversed = line.match(/\b(?:NSE|BSE)\s*[:|•·/-]\s*([A-Z][A-Z0-9&.-]{1,19})\b/);
    if (reversed) {
      symbol = cleanSymbol(reversed[1]);
      if (symbol) break;
    }
  }

  const isSingleToken = (line: string) => !/\s/.test(line.trim());
  let name = '';
  for (const candidate of candidates) {
    const cleaned = cleanText(candidate.replace(/\s*[|•·/-]\s*(?:NSE|BSE)\s*$/i, ''));
    if (!cleaned) continue;
    if (isSingleToken(cleaned)) {
      // A lone all-caps token is the symbol; keep looking for the name.
      if (!symbol && cleaned === cleaned.toUpperCase()) symbol = cleanSymbol(cleaned);
      continue;
    }
    name = cleaned;
    break;
  }
  if (!symbol) {
    for (const candidate of candidates) {
      const cleaned = cleanText(candidate);
      if (isSingleToken(cleaned) && cleaned === cleaned.toUpperCase()) {
        symbol = cleanSymbol(cleaned);
        if (symbol) break;
      }
    }
  }
  if (!name && symbol) name = symbol;
  return { name, symbol };
}

function parseLabelledText(text: string): EquityImageDraft {
  const lines = text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);

  const quantityText = labelledValue(lines, [
    /\b(?:holding\s*)?(?:quantity|qty)\b/i,
    /\b(?:shares?\s*held|no\.?\s*of\s*shares|units)\b/i,
  ]);
  const sharesFallback = text.match(/\b(\d[\d,]*)\s+shares?\b/i)
    || text.match(/\bqty\s*:?\s*(\d[\d,]*(?:\.\d+)?)/i);

  const buyPriceText = labelledValue(lines, [
    /\b(?:avg\.?|average)\s*(?:buy\s*)?(?:price|cost)\b/i, /\b(?:buyPrice|avgPrice|averagePrice|purchasePrice|costPrice)\b/,
    /\b(?:buy|purchase|cost|entry)\s*price\b/i,
    /\bbought\s*(?:at|@)\b/i,
  ]);
  const buyCompact = buyPriceText || text.match(/\bbuy(?!\s*(?:date|value))\s*(?:price)?\s*:?\s*₹?\s*(\d[\d,]*(?:\.\d+)?)/i)?.[1] || '';
  const currentPriceText = labelledValue(lines, [
    /\b(?:ltp|last\s*traded\s*price)\b/i,
    /\b(?:current|market)\s*price\b/i, /\b(?:currentPrice|marketPrice|lastPrice)\b/,
    /\bcmp\b/i,
    /\bclosing\s*price\b/i,
  ]);
  const currentCompact = currentPriceText || text.match(/\bcurrent(?!\s*value)\s*(?:price)?\s*:?\s*₹?\s*(\d[\d,]*(?:\.\d+)?)/i)?.[1] || '';
  const investedText = labelledValue(lines, [/\b(?:invested|buy|cost)\s*(?:value|amount)\b/i, /\binvested\b/i]);
  const currentValueText = labelledValue(lines, [/\b(?:current|market|holding)\s*value\b/i]);

  // Charges: an explicit total wins; otherwise sum the components shown.
  const totalChargesText = labelledValue(lines, [
    /\btotal\s*(?:charges?|fees?|cost)\b/i, /\btotalCharges\b/,
    /^\s*["']?(?:charges?|fees)["']?\b/i,
  ]);
  let charges = cleanAmount(totalChargesText);
  if (!charges) {
    const componentLabels = [
      /\bbrokerage\b/i, /\bstt\b/i, /\bgst\b/i, /\bstamp\s*duty\b/i,
      /\bsebi\s*charges?\b/i, /\b(?:exchange|transaction)\s*charges?\b/i, /\bdp\s*charges?\b/i,
    ];
    charges = round2(componentLabels.reduce(
      (sum, label) => sum + cleanAmount(labelledValue(lines, [label])),
      0,
    ));
  }

  const brokerLabel = labelledValue(lines, [/\bbroker\b/i]);
  const broker = cleanBroker(brokerLabel) || canonicalBroker(text);

  const labelledName = cleanText(labelledValue(lines, [
    /\b(?:company|stock|scrip|instrument|security|holding)\s*name\b/i,
    /\bname\b/i,
  ]));
  const labelledSymbol = cleanSymbol(labelledValue(lines, [
    /\b(?:trading\s*)?symbol\b/i,
    /\bticker\b/i,
  ]));
  let heuristic = heuristicNameSymbol(lines, broker);
  if (!heuristic.name || /\d/.test(heuristic.name)) {
    const compact = text
      .replace(/\b(?:qty|quantity|buy|current|ltp|avg|charges?)\s*(?:price)?\s*:?\s*₹?\s*\d[\d,]*(?:\.\d+)?/gi, ' ')
      .replace(/\b(?:NSE|BSE)\b/g, ' ')
      .replace(broker ? new RegExp(broker.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i') : /$^/, ' ')
      .replace(/[^A-Za-z& ]/g, ' ')
      .split(/\s+/).filter(Boolean);
    const symbolToken = compact
      .filter((token) => token.length >= 3 && token === token.toUpperCase())
      .sort((a, b) => b.length - a.length)[0];
    if (symbolToken && compact.length > 1) {
      const nameTokens = [...compact];
      nameTokens.splice(nameTokens.indexOf(symbolToken), 1);
      heuristic = { name: cleanText(nameTokens.join(' ')), symbol: cleanSymbol(symbolToken) };
    }
  }

  const raw: Record<string, unknown> = {
    assetKind: labelledValue(lines, [/\b(?:asset\s*)?(?:kind|type)\b/i]) || text,
    name: (labelledName && labelledName.toLowerCase() !== broker.toLowerCase() && !canonicalBroker(labelledName) ? labelledName : '') || heuristic.name,
    symbol: labelledSymbol || heuristic.symbol,
    exchange: labelledValue(lines, [/\bexchange\b/i]) || text,
    broker,
    portfolio: labelledValue(lines, [/\bportfolio\b/i]),
    // Only a labelled buy/purchase/trade date counts — a statement or
    // screenshot date must not become the buy date.
    buyDate: labelledValue(lines, [
      /\b(?:buy|purchase|trade|bought|invested)\s*(?:date|on)\b/i, /\b(?:buyDate|purchaseDate|tradeDate)\b/, /\b(?:buy|purchase)\s*:/i,
    ]),
    quantity: quantityText || (sharesFallback ? sharesFallback[1] : ''),
    buyPrice: buyCompact,
    currentPrice: currentCompact,
    charges,
    investedValue: investedText,
    currentValue: currentValueText,
  };
  const draft = sanitizeEquityDraft(raw);
  // assetKind/exchange were fed the whole text as a fallback; re-derive
  // them from the cleaned fields so stray words cannot leak through.
  draft.assetKind = detectAssetKind(
    String(raw.assetKind === text ? '' : raw.assetKind),
    draft.name,
    draft.symbol,
    /\betf\b/i.test(text) ? 'etf' : '',
  );
  draft.exchange = cleanExchange(labelledValue(lines, [/\bexchange\b/i])) || cleanExchange(text);
  return draft;
}

/* ------------------------------------------------------------------ */
/* parseEquityImageText                                                */
/* ------------------------------------------------------------------ */

/**
 * Parse AI/OCR text (plain labelled text, JSON, or JSON-ish output) from
 * an equity/ETF screenshot into a sanitized draft. Missing fields stay
 * empty/0 for the user to fill in; identifiers are never returned.
 */
export function parseEquityImageText(text: string): EquityImageDraft {
  if (typeof text !== 'string' || !text.trim()) return emptyDraft();
  const stripped = stripSensitiveText(text.replace(/```(?:json)?/gi, ' '));

  const fromText = parseLabelledText(stripped);
  const jsonObject = findDraftObject(tryParseJson(stripped));
  if (!jsonObject) return fromText;

  const fromJson = sanitizeEquityDraft(jsonObject);
  // Structured values win; labelled text only fills the gaps.
  return {
    assetKind: fromJson.name || fromJson.symbol ? fromJson.assetKind : fromText.assetKind,
    name: fromJson.name || fromText.name,
    symbol: fromJson.symbol || fromText.symbol,
    exchange: fromJson.exchange || fromText.exchange,
    broker: fromJson.broker || fromText.broker,
    portfolio: fromJson.portfolio || fromText.portfolio,
    buyDate: fromJson.buyDate || fromText.buyDate,
    quantity: fromJson.quantity || fromText.quantity,
    buyPrice: fromJson.buyPrice || fromText.buyPrice,
    currentPrice: fromJson.currentPrice || fromText.currentPrice,
    charges: fromJson.charges || fromText.charges,
  };
}
