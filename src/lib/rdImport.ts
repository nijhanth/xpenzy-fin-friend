/**
 * Recurring Deposit (RD) statement import parsing.
 *
 * Input is either worksheet rows (`string[][]`, e.g. from
 * `readFirstWorksheet` in xlsxReader.ts) or raw CSV text. Both the
 * label/value summary layout banks such as HDFC export and a tabular
 * layout (header row + one row per RD) are understood.
 *
 * Privacy: only the fields below are ever returned. The full account
 * number is reduced to its last 4 digits at parse time, and customer
 * name / address / branch cells are never read into the result or
 * echoed in warnings.
 */

export type ImportedRd = {
  /** e.g. "HDFC Bank"; '' when the file does not state it. */
  bankName: string;
  /** Last 4 digits of the RD account number only; '' when not found. */
  last4: string;
  /** Monthly installment amount; 0 when not found. */
  monthlyAmount: number;
  /** YYYY-MM-DD; '' when not found. */
  startDate: string;
  /** Tenure in months; 0 when not found and not derivable from dates. */
  tenureMonths: number;
  /** Interest rate in % per year, e.g. 6.25; 0 when not found. */
  rate: number;
  /** Maturity amount; 0 when not found. */
  maturityAmount: number;
  /** YYYY-MM-DD; '' when not found and not derivable from start + tenure. */
  maturityDate: string;
  /** Principal paid so far; 0 when the file does not state it. Never guessed. */
  paidPrincipal: number;
};

export type RdImportResult = {
  records: ImportedRd[];
  /** Plain-language notes for the preview UI. Never contain cell contents. */
  warnings: string[];
};

export type RdImportFileMeta = {
  name: string;
  size: number;
  type?: string;
};

export type RdImportFileValidation =
  | { ok: true; kind: 'xlsx' | 'csv' }
  | { ok: false; error: string };

/** RD statement files are small; anything bigger is not one. */
export const RD_IMPORT_MAX_BYTES = 2 * 1024 * 1024;

/** For the file input's `accept` attribute. */
export const RD_IMPORT_ACCEPT = '.xlsx,.csv';

export function validateRdImportFile(file: RdImportFileMeta | null | undefined): RdImportFileValidation {
  if (!file || !file.name) return { ok: false, error: 'Please choose a file.' };
  const extension = file.name.trim().toLowerCase().split('.').pop() || '';
  if (extension !== 'xlsx' && extension !== 'csv') {
    return {
      ok: false,
      error: 'Please choose an Excel (.xlsx) or CSV file. Older .xls files are not supported — save the file as .xlsx and try again.',
    };
  }
  if (!Number.isFinite(file.size) || file.size <= 0) {
    return { ok: false, error: 'That file is empty. Please choose the RD statement file again.' };
  }
  if (file.size > RD_IMPORT_MAX_BYTES) {
    return { ok: false, error: 'The file must be 2 MB or smaller.' };
  }
  return { ok: true, kind: extension };
}

/**
 * Stable key for spotting the same RD imported twice. Uses only the
 * last 4 digits, never the full account number.
 */
export function rdDuplicateKey(
  record: Pick<ImportedRd, 'bankName' | 'last4' | 'monthlyAmount' | 'startDate' | 'maturityDate'>,
): string {
  const bank = (record.bankName || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const amount = Number(record.monthlyAmount || 0).toFixed(2);
  return ['rd', bank, record.last4 || '', record.startDate || '', amount, record.maturityDate || ''].join('|');
}

// ---------------------------------------------------------------------------
// Label matching
// ---------------------------------------------------------------------------

type RdField =
  | 'bankName' | 'account' | 'monthlyAmount' | 'startDate' | 'tenureMonths'
  | 'rate' | 'maturityAmount' | 'maturityDate' | 'paidPrincipal';

/**
 * Accepted labels per field, most specific first. Earlier aliases win when
 * a sheet carries two labels for the same field (e.g. "Current Principal"
 * is the amount paid so far, while a bare "Principal Amount" may mean the
 * total principal, so it is only a fallback).
 */
const FIELD_LABELS: Record<RdField, string[]> = {
  bankName: ['bankname', 'bank'],
  account: [
    'rdaccountnumber', 'recurringdepositaccountnumber', 'depositaccountnumber',
    'accountnumber', 'rdaccountno', 'accountno', 'depositnumber', 'rdnumber', 'account',
  ],
  monthlyAmount: [
    'monthlyinstallmentamount', 'monthlyinstalmentamount', 'installmentamount',
    'instalmentamount', 'rdinstallmentamount', 'monthlyinstallment', 'monthlyinstalment',
    'installment', 'instalment', 'monthlyamount', 'monthlydepositamount', 'depositamount',
  ],
  startDate: [
    'startdate', 'rdstartdate', 'depositstartdate', 'accountopeningdate',
    'openingdate', 'bookeddate', 'bookingdate', 'depositdate', 'effectivedate',
  ],
  tenureMonths: [
    'tenuremonths', 'tenureinmonths', 'deposittenure', 'tenure',
    'periodinmonths', 'period', 'term',
  ],
  rate: ['interestrate', 'rateofinterest', 'interestratepa', 'roi', 'rate'],
  maturityAmount: ['maturityamount', 'maturityvalue'],
  maturityDate: ['maturitydate'],
  paidPrincipal: [
    'currentprincipal', 'principalpaid', 'paidprincipal', 'totalamountpaid',
    'amountpaid', 'principalamount', 'principal',
  ],
};

const LABEL_TO_FIELD = new Map<string, { field: RdField; rank: number }>();
for (const [field, labels] of Object.entries(FIELD_LABELS) as [RdField, string[]][]) {
  labels.forEach((label, rank) => {
    if (!LABEL_TO_FIELD.has(label)) LABEL_TO_FIELD.set(label, { field, rank });
  });
}

/** "Installment Amount (INR)" -> "installmentamount"; "Rate of Interest (% p.a.)" -> "rateofinterest". */
const normalizeLabel = (value: string) =>
  value.toLowerCase().replace(/\([^)]*\)/g, ' ').replace(/[^a-z0-9]/g, '');

const matchLabel = (value: string) => LABEL_TO_FIELD.get(normalizeLabel(value));

// ---------------------------------------------------------------------------
// Value parsing
// ---------------------------------------------------------------------------

const cellText = (value: unknown) => (value == null ? '' : String(value)).trim();

/** "₹6,206.00" / "Rs. 500" / "6.25 % p.a." -> number; NaN when nothing numeric. */
function parseAmount(value: string): number {
  const cleaned = value.replace(/[₹$]/g, ' ').replace(/\brs\.?\b/gi, ' ').replace(/,/g, '');
  const match = cleaned.match(/-?\d+(?:\.\d+)?/);
  if (!match) return NaN;
  const amount = Number(match[0]);
  return Number.isFinite(amount) ? Math.round(amount * 100) / 100 : NaN;
}

const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6,
  jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12,
};

const toIsoDate = (year: number, month: number, day: number): string => {
  if (year < 1990 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) return '';
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return '';
  const pad = (part: number) => String(part).padStart(2, '0');
  return `${year}-${pad(month)}-${pad(day)}`;
};

/**
 * Accepts 08-May-2026, 08 May 2026, 08/05/2026 (day first), 2026-05-08,
 * May 08, 2026, and raw Excel serial numbers (date cells read from xlsx
 * arrive as serials). Returns '' for anything else, including impossible
 * dates such as 31-Feb-2026.
 */
function parseDate(value: string): string {
  const text = value.trim();
  if (!text) return '';

  if (/^\d{5}(?:\.\d+)?$/.test(text)) {
    const serial = Math.floor(Number(text));
    if (serial > 20000 && serial < 90000) {
      const date = new Date(Date.UTC(1899, 11, 30) + serial * 86_400_000);
      return toIsoDate(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate());
    }
    return '';
  }

  let match = text.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (match) return toIsoDate(Number(match[1]), Number(match[2]), Number(match[3]));

  match = text.match(/^(\d{1,2})[-\s/]([A-Za-z]{3,9})[-\s/,]+(\d{2,4})$/);
  if (match) {
    const month = MONTHS[match[2].toLowerCase().slice(0, 4)] || MONTHS[match[2].toLowerCase().slice(0, 3)];
    const year = Number(match[3]) < 100 ? 2000 + Number(match[3]) : Number(match[3]);
    return month ? toIsoDate(year, month, Number(match[1])) : '';
  }

  match = text.match(/^([A-Za-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})$/);
  if (match) {
    const month = MONTHS[match[1].toLowerCase().slice(0, 4)] || MONTHS[match[1].toLowerCase().slice(0, 3)];
    return month ? toIsoDate(Number(match[3]), month, Number(match[2])) : '';
  }

  match = text.match(/^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{2,4})$/);
  if (match) {
    let day = Number(match[1]);
    let month = Number(match[2]);
    const year = Number(match[3]) < 100 ? 2000 + Number(match[3]) : Number(match[3]);
    // Indian statements are day-first; only swap when day-first is impossible.
    if (month > 12 && day <= 12) [day, month] = [month, day];
    return toIsoDate(year, month, day);
  }

  return '';
}

/** "12 Months" / "1 Year" / "1 Year 6 Months" / "365 Days" / "12" -> months. */
function parseTenureMonths(value: string): number {
  const text = value.toLowerCase();
  const years = text.match(/(\d+(?:\.\d+)?)\s*(?:years?|yrs?)\b/);
  const months = text.match(/(\d+(?:\.\d+)?)\s*(?:months?|mos?)\b/);
  const days = text.match(/(\d+(?:\.\d+)?)\s*days?\b/);
  let total = 0;
  if (years) total += Number(years[1]) * 12;
  if (months) total += Number(months[1]);
  if (!years && !months && days) total = Math.round(Number(days[1]) / 30.4375);
  if (!total) {
    const plain = parseAmount(value);
    if (Number.isFinite(plain) && plain > 0) total = plain;
  }
  total = Math.round(total);
  return total >= 1 && total <= 600 ? total : 0;
}

/** Only the last 4 digits survive; masked numbers ("XXXX6789") work too. */
function last4Of(value: string): string {
  const digits = value.replace(/\D/g, '');
  return digits.length >= 4 ? digits.slice(-4) : '';
}

/** Bank name from a label value or title cell; rejects anything that is not name-like. */
function cleanBankName(value: string): string {
  const text = value.replace(/\s+/g, ' ').trim();
  if (!text || text.length > 60 || /\d{5,}/.test(text) || text.includes('@')) return '';
  if (/\bhdfc\b/i.test(text)) return 'HDFC Bank';
  return text;
}

/** Finds "HDFC BANK" style title cells near the top of the sheet. */
function bankNameFromTitle(rows: string[][], upToRow: number): string {
  const limit = Math.min(rows.length, Math.max(upToRow, 6));
  for (let rowIndex = 0; rowIndex < limit; rowIndex += 1) {
    for (const cell of rows[rowIndex]) {
      const text = cellText(cell);
      if (!text || text.length > 40 || /\d/.test(text)) continue;
      if (/branch|address|account|customer|nominee/i.test(text)) continue;
      if (/\bhdfc\b/i.test(text)) return 'HDFC Bank';
      if (/\bbank\b/i.test(text)) return cleanBankName(text);
    }
  }
  return '';
}

// ---------------------------------------------------------------------------
// Record assembly
// ---------------------------------------------------------------------------

type RawRecord = Partial<Record<RdField, { value: string; rank: number }>>;

const emptyRecord = (): ImportedRd => ({
  bankName: '',
  last4: '',
  monthlyAmount: 0,
  startDate: '',
  tenureMonths: 0,
  rate: 0,
  maturityAmount: 0,
  maturityDate: '',
  paidPrincipal: 0,
});

function addMonths(isoDate: string, months: number): string {
  const [year, month, day] = isoDate.split('-').map(Number);
  const target = new Date(Date.UTC(year, month - 1 + months, 1));
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  return toIsoDate(target.getUTCFullYear(), target.getUTCMonth() + 1, Math.min(day, lastDay));
}

function monthsBetween(startDate: string, maturityDate: string): number {
  const days = (Date.parse(maturityDate) - Date.parse(startDate)) / 86_400_000;
  if (!Number.isFinite(days) || days <= 0) return 0;
  const months = Math.round(days / 30.4375);
  return months >= 1 && months <= 600 ? months : 0;
}

function buildRecord(raw: RawRecord, fallbackBankName: string): ImportedRd | null {
  const valueOf = (field: RdField) => raw[field]?.value || '';
  const amountOf = (field: RdField) => {
    const amount = parseAmount(valueOf(field));
    return Number.isFinite(amount) && amount > 0 ? amount : 0;
  };

  const record = emptyRecord();
  record.bankName = cleanBankName(valueOf('bankName')) || fallbackBankName;
  record.last4 = last4Of(valueOf('account'));
  record.monthlyAmount = amountOf('monthlyAmount');
  record.startDate = parseDate(valueOf('startDate'));
  record.tenureMonths = parseTenureMonths(valueOf('tenureMonths'));
  const rate = parseAmount(valueOf('rate'));
  record.rate = Number.isFinite(rate) && rate > 0 && rate < 100 ? rate : 0;
  record.maturityAmount = amountOf('maturityAmount');
  record.maturityDate = parseDate(valueOf('maturityDate'));
  record.paidPrincipal = amountOf('paidPrincipal');

  if (!record.tenureMonths && record.startDate && record.maturityDate) {
    record.tenureMonths = monthsBetween(record.startDate, record.maturityDate);
  }
  if (!record.maturityDate && record.startDate && record.tenureMonths) {
    record.maturityDate = addMonths(record.startDate, record.tenureMonths);
  }

  const hasAnything = record.last4 || record.monthlyAmount > 0
    || record.maturityAmount > 0 || record.startDate;
  return hasAnything ? record : null;
}

/** Same RD listed twice (summary + detail): keep one, fill gaps from the other. */
function mergeDuplicates(records: ImportedRd[]): ImportedRd[] {
  const byKey = new Map<string, ImportedRd>();
  for (const record of records) {
    const key = rdDuplicateKey(record);
    const existing = byKey.get(key);
    if (!existing) {
      byKey.set(key, record);
      continue;
    }
    for (const field of Object.keys(existing) as (keyof ImportedRd)[]) {
      if (!existing[field] && record[field]) {
        (existing as Record<string, unknown>)[field] = record[field];
      }
    }
  }
  return [...byKey.values()];
}

function finish(records: ImportedRd[]): RdImportResult {
  const merged = mergeDuplicates(records);
  const warnings: string[] = [];
  if (!merged.length) {
    warnings.push('No recurring deposit details were found in this file. Please check that it is the RD statement from your bank.');
    return { records: merged, warnings };
  }
  if (merged.some(record => !record.monthlyAmount)) {
    warnings.push('Monthly amount was not found in the file — please enter it before saving.');
  }
  if (merged.some(record => !record.startDate)) {
    warnings.push('Start date was not found in the file — please enter it before saving.');
  }
  if (merged.some(record => !record.last4)) {
    warnings.push('Account number was not found in the file, so duplicate checking will use the dates and amount only.');
  }
  return { records: merged, warnings };
}

// ---------------------------------------------------------------------------
// Layouts
// ---------------------------------------------------------------------------

/** Header row + one row per RD. Returns null when no header row is present. */
function parseTabular(rows: string[][]): ImportedRd[] | null {
  for (let rowIndex = 0; rowIndex < rows.length; rowIndex += 1) {
    const columns = rows[rowIndex].map(cell => matchLabel(cellText(cell)));
    const fields = new Set(columns.filter(Boolean).map(column => column!.field));
    if (fields.size < 3 || (!fields.has('account') && !fields.has('monthlyAmount'))) continue;
    // A label/value row with several pairs ("Installment Amount | 500 |
    // Maturity Amount | 6206") also contains 3+ labels, but half its cells
    // are values. A real header row is almost all labels.
    const nonEmpty = rows[rowIndex].filter(cell => cellText(cell) !== '').length;
    const labelCells = columns.filter(Boolean).length;
    if (nonEmpty === 0 || labelCells / nonEmpty < 0.6) continue;

    const fallbackBankName = bankNameFromTitle(rows, rowIndex);
    const records: ImportedRd[] = [];
    for (let dataIndex = rowIndex + 1; dataIndex < rows.length; dataIndex += 1) {
      const row = rows[dataIndex];
      if (row.some(cell => /^\s*(grand\s+)?total\b/i.test(cellText(cell)))) continue;
      const raw: RawRecord = {};
      columns.forEach((column, columnIndex) => {
        if (!column) return;
        const value = cellText(row[columnIndex]);
        if (!value) return;
        const current = raw[column.field];
        if (!current || column.rank < current.rank) raw[column.field] = { value, rank: column.rank };
      });
      const record = buildRecord(raw, fallbackBankName);
      if (record) records.push(record);
    }
    return records;
  }
  return null;
}

/**
 * Label/value summary layout: "Installment Amount | 500", several pairs
 * per row, or "Installment Amount: 500" in one cell. A second account
 * number starts a new record, so stacked RD blocks also work.
 */
function parseLabelValue(rows: string[][]): ImportedRd[] {
  const fallbackBankName = bankNameFromTitle(rows, 0);
  const records: ImportedRd[] = [];
  let raw: RawRecord = {};

  const flush = () => {
    const record = buildRecord(raw, fallbackBankName);
    if (record) records.push(record);
    raw = {};
  };

  const put = (field: RdField, rank: number, value: string) => {
    if (!value) return;
    if (field === 'account' && raw.account && last4Of(raw.account.value) !== last4Of(value)) {
      flush();
    }
    const current = raw[field];
    if (!current || rank < current.rank) raw[field] = { value, rank };
  };

  for (const row of rows) {
    for (let cellIndex = 0; cellIndex < row.length; cellIndex += 1) {
      const text = cellText(row[cellIndex]);
      if (!text) continue;

      const direct = matchLabel(text);
      if (direct) {
        // Value is the next non-empty cell that is not itself a label.
        for (let next = cellIndex + 1; next < row.length; next += 1) {
          const candidate = cellText(row[next]);
          if (!candidate) continue;
          if (matchLabel(candidate)) break;
          put(direct.field, direct.rank, candidate);
          cellIndex = next;
          break;
        }
        continue;
      }

      const combined = text.match(/^([^:]{2,60}):\s*(.+)$/);
      if (combined) {
        const labelled = matchLabel(combined[1]);
        if (labelled) put(labelled.field, labelled.rank, combined[2].trim());
      }
    }
  }
  flush();
  return records;
}

// ---------------------------------------------------------------------------
// Public parsers
// ---------------------------------------------------------------------------

export function parseRdRows(rows: string[][]): RdImportResult {
  const safeRows = (Array.isArray(rows) ? rows : [])
    .map(row => (Array.isArray(row) ? row.map(cellText) : []))
    .filter(row => row.some(cell => cell !== ''));
  if (!safeRows.length) return finish([]);
  return finish(parseTabular(safeRows) ?? parseLabelValue(safeRows));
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
        if (clean[index + 1] === '"') {
          field += '"';
          index += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += char;
      }
    } else if (char === '"' && field === '') {
      inQuotes = true;
    } else if (char === delimiter) {
      row.push(field);
      field = '';
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && clean[index + 1] === '\n') index += 1;
      row.push(field);
      field = '';
      rows.push(row);
      row = [];
    } else {
      field += char;
    }
  }
  if (field !== '' || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

export function parseRdCsv(text: string): RdImportResult {
  if (!text || !text.trim()) return finish([]);
  return parseRdRows(splitCsv(text));
}
