export interface PendingApproval {
  id: string;
  type: 'expense' | 'income';
  amount: number;
  category: string;
  paymentMode: 'Cash' | 'UPI' | 'Card' | 'Bank Transfer' | 'Net Banking';
  date: string; // YYYY-MM-DD
  note: string;
  source: string; // SMS / GPay / PhonePe / Bank / Email
  raw: string;
  createdAt: number;
  merchant?: string;
  accountId?: string | null;
  bankHint?: string;
  lastFour?: string;
  reference?: string;
  fingerprint?: string;
  channel?: 'sms' | 'email' | 'paste';
  trusted?: boolean;
  remote?: boolean; // true = row in email_pending_approvals
  /** Connected Gmail this mail was forwarded from (email channel). */
  sourceEmail?: string;
  /** email_forward_configs row id the mail arrived through. */
  emailConfigId?: string;
  /** email_bank_mappings row for this bank+last4, when known/detected. */
  bankMappingId?: string;
  /** Bank+last4 seen but not mapped to an account yet: user picks once. */
  needsBankMap?: boolean;
}

const PENDING_KEY = 'xpenzy-waiting-approvals';
const ENABLED_KEY = 'xpenzy-waiting-approvals-enabled';
export const WAITING_EVENT = 'xpenzy-waiting-approvals-changed';

export function loadPending(): PendingApproval[] {
  try {
    const raw = localStorage.getItem(PENDING_KEY);
    const list = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

export function savePending(list: PendingApproval[]) {
  localStorage.setItem(PENDING_KEY, JSON.stringify(list));
  window.dispatchEvent(new Event(WAITING_EVENT));
}

export function pendingCount(): number {
  return loadPending().length;
}

export function isWaitingEnabled(): boolean {
  return localStorage.getItem(ENABLED_KEY) !== 'off';
}

export function setWaitingEnabled(on: boolean) {
  localStorage.setItem(ENABLED_KEY, on ? 'on' : 'off');
  window.dispatchEvent(new Event(WAITING_EVENT));
}

const CATEGORY_RULES: Array<[RegExp, string, string]> = [
  // [pattern, expense category, emoji label]
  [/petrol|diesel|fuel|hpcl|iocl|bpcl|indian oil|bharat petroleum|hindustan petroleum|shell|nayara/i, 'Petrol', '⛽ Petrol'],
  [/swiggy|zomato|restaurant|cafe|hotel|biriyani|biryani|pizza|burger|food|snacks|bakery/i, 'Food', '🍛 Food'],
  [/bigbasket|blinkit|zepto|grocer|supermarket|dmart|reliance fresh|more store|kirana/i, 'Groceries', '🛒 Groceries'],
  [/amazon|flipkart|myntra|meesho|ajio|shopping|mall/i, 'Shopping', '🛍️ Shopping'],
  [/electricity|eb bill|tangedco|water bill|gas bill|broadband|jio|airtel|vi |vodafone|recharge|dth|tata play/i, 'Bills', '🧾 Bills'],
  [/netflix|prime video|hotstar|spotify|youtube|cinema|movie|pvr|inox/i, 'Entertainment', '🎬 Entertainment'],
  [/hospital|pharmacy|medical|apollo|clinic|doctor|health/i, 'Health', '🏥 Health'],
  [/school|college|tuition|course|udemy|education|fees/i, 'Education', '🎓 Education'],
  [/uber|ola|rapido|irctc|railway|flight|bus|metro|travel|makemytrip|redbus/i, 'Travel', '✈️ Travel'],
  [/rent|landlord/i, 'Rent', '🏠 Rent'],
  [/gym|fitness/i, 'Gym', '🏋️ Gym'],
  [/emi|loan/i, 'EMI', '🏦 EMI'],
  [/insurance|lic|premium/i, 'Insurance', '🛡️ Insurance'],
];

const INCOME_RULES: Array<[RegExp, string]> = [
  [/salary|payroll/i, 'Salary'],
  [/interest/i, 'Investment'],
  [/refund|cashback/i, 'Custom'],
  [/rent received/i, 'Custom'],
];

const BANKS = ['ICICI', 'HDFC', 'SBI', 'Axis', 'Kotak', 'PNB', 'BOB', 'Canara', 'Indian Bank', 'IDFC', 'Yes Bank', 'Federal', 'IOB', 'Union Bank'];

function parseAmount(rawText: string): number | null {
  // Drop balance mentions first so "Avl Bal Rs.12,000" is never the amount.
  const text = rawText.replace(/(?:avl\.?\s*bal|available balance|closing balance|balance is|bal[:\s])[^.]{0,40}/gi, ' ');
  const patterns = [
    /(?:rs\.?|inr|₹)\s*([\d,]+(?:\.\d{1,2})?)/i,
    /([\d,]+(?:\.\d{1,2})?)\s*(?:rs\.?|inr|₹)/i,
    /amount\s*(?:of\s*)?([\d,]+(?:\.\d{1,2})?)/i,
  ];
  for (const p of patterns) {
    const m = text.match(p);
    if (m) {
      const value = parseFloat(m[1].replace(/,/g, ''));
      if (value > 0) return value;
    }
  }
  return null;
}

function parseDate(text: string): string {
  const months: Record<string, number> = {
    jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5,
    jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11,
  };
  const pad = (n: number) => String(n).padStart(2, '0');
  let m = text.match(/(\d{1,2})[-/](\d{1,2})[-/](\d{2,4})/);
  if (m) {
    const year = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
    return `${year}-${pad(Number(m[2]))}-${pad(Number(m[1]))}`;
  }
  m = text.match(/(\d{1,2})[-\s](jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*[-\s]?(\d{2,4})?/i);
  if (m) {
    const year = m[3] ? (m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3])) : new Date().getFullYear();
    return `${year}-${pad(months[m[2].toLowerCase()] + 1)}-${pad(Number(m[1]))}`;
  }
  const now = new Date();
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

const MERCHANT_STOP = /^(?:your|the|a|an|account|bank|upi|ref|on|via|using|through|imps|neft|rtgs)\b/i;

/** Best-effort merchant/payee name: "to ZEPTO", "at AMAZON", "for NETFLIX". */
export function parseMerchant(text: string): string | undefined {
  const patterns = [
    /(?:paid to|sent to|transferred to|payment to|to)\s+([A-Za-z][A-Za-z0-9&.'\- ]{1,40}?)(?=\s+(?:via|on|using|through|ref|upi|a\/c|account|for rs|rs\.?|inr|₹)|[.,]|$)/i,
    /(?:at|for)\s+([A-Za-z][A-Za-z0-9&.'\- ]{1,40}?)(?=\s+(?:via|on|using|through|ref|upi|a\/c|account|rs\.?|inr|₹)|[.,]|$)/i,
    /(?:from)\s+([A-Za-z][A-Za-z0-9&.'\- ]{1,40}?)(?=\s+(?:via|on|using|through|ref|upi|a\/c|account|rs\.?|inr|₹)|[.,]|$)/i,
  ];
  for (const p of patterns) {
    const m = text.match(p);
    if (!m) continue;
    const name = m[1].replace(/\s+/g, ' ').trim().replace(/\s+(?:ltd|limited|pvt|private)$/i, '');
    if (name.length >= 2 && !MERCHANT_STOP.test(name) && !/^\d+$/.test(name)) {
      return name === name.toUpperCase() ? name.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase()) : name;
    }
  }
  return undefined;
}

export function parseLastFour(text: string): string | undefined {
  const m = text.match(/(?:a\/c|account|acct|card)[^0-9]{0,12}(?:x{2,}|\*{2,}|ending\s*)?(\d{4})\b/i)
    || text.match(/\b[x*]{2,}(\d{4})\b/);
  return m?.[1];
}

export function parseReference(text: string): string | undefined {
  const m = text.match(/(?:ref(?:erence)?(?:\s*(?:no|number|id))?|utr|txn(?:\s*id)?|transaction id)[:\s#-]*([A-Za-z0-9]{6,24})/i);
  return m?.[1];
}

/** Parse one bank/UPI SMS into a pending approval. Returns null if no amount found. */
export function parseSms(text: string): PendingApproval | null {
  const clean = text.trim();
  if (!clean) return null;
  const amount = parseAmount(clean);
  if (!amount) return null;

  const isCredit = /credit|credited|received|deposited|salary|refund|cashback/i.test(clean)
    && !/debit|debited|spent|paid|purchase|withdrawn/i.test(clean);
  const type: PendingApproval['type'] = isCredit ? 'income' : 'expense';

  let category = type === 'income' ? 'Custom' : 'Other';
  let label = '';
  if (type === 'income') {
    for (const [pattern, cat] of INCOME_RULES) {
      if (pattern.test(clean)) { category = cat; break; }
    }
    label = category === 'Salary' ? '💼 Salary' : '💰 Income';
  } else {
    for (const [pattern, cat, lab] of CATEGORY_RULES) {
      if (pattern.test(clean)) { category = cat; label = lab; break; }
    }
    if (!label) label = '🧾 Expense';
  }

  let paymentMode: PendingApproval['paymentMode'] = 'Bank Transfer';
  if (/upi|gpay|google pay|phonepe|paytm|bhim/i.test(clean)) paymentMode = 'UPI';
  else if (/card|visa|mastercard|rupay/i.test(clean)) paymentMode = 'Card';
  else if (/neft|imps|rtgs/i.test(clean)) paymentMode = 'Bank Transfer';
  else if (/atm|cash/i.test(clean)) paymentMode = 'Cash';

  const merchant = parseMerchant(clean);
  const bankHint = BANKS.find((b) => new RegExp(`\\b${b}\\b`, 'i').test(clean));
  let source = 'SMS';
  if (/gpay|google pay/i.test(clean)) source = 'GPay';
  else if (/phonepe/i.test(clean)) source = 'PhonePe';
  else if (/paytm/i.test(clean)) source = 'Paytm';
  const bank = BANKS.find((b) => new RegExp(`\\b${b}\\b`, 'i').test(clean));
  if (bank) source = `${bank} SMS`;

  return {
    id: `wa-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    type,
    amount,
    category,
    paymentMode,
    date: parseDate(clean),
    note: merchant || label,
    merchant,
    bankHint,
    lastFour: parseLastFour(clean),
    reference: parseReference(clean),
    channel: 'sms',
    source,
    raw: clean.slice(0, 300),
    createdAt: Date.now(),
  };
}

/** Split pasted text into separate SMS blocks (blank line separated, or one per line). */
export function parseSmsBatch(text: string): PendingApproval[] {
  const blocks = text
    .split(/\n\s*\n/)
    .map((b) => b.trim())
    .filter(Boolean);
  const parts = blocks.length > 1 ? blocks : text.split('\n').map((l) => l.trim()).filter(Boolean);
  return parts
    .map((part) => parseSms(part))
    .filter((item): item is PendingApproval => item !== null);
}
