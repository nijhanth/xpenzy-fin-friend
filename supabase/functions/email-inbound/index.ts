// @ts-nocheck
/**
 * email-inbound: receives forwarded bank/UPI mail from the Cloudflare Email
 * Worker on add.xpenzy.in (see docs/email-forward-setup.md).
 *
 * POST { to, from, subject, text } with header x-email-secret.
 * - Looks up the private token -> user. Unknown/disabled token: drop.
 * - Gmail forwarding confirmation mail: stores the code on the config row
 *   so the user can read it in the app.
 * - Parses amount/direction/merchant by rules (free, no AI). Unparseable
 *   mail is dropped, never guessed.
 * - Inserts email_pending_approvals (unique fingerprint = duplicate guard).
 * - Trusted merchant + trusted_auto_enabled ON -> saves expense/income
 *   directly and marks the row auto_saved. Default is OFF: wait for Confirm.
 */
import { createClient } from 'jsr:@supabase/supabase-js@2';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const CATEGORY_RULES: Array<[RegExp, string]> = [
  [/petrol|diesel|fuel|hpcl|iocl|bpcl|indian oil|shell|nayara/i, 'Petrol'],
  [/swiggy|zomato|restaurant|cafe|biryani|pizza|burger|bakery/i, 'Food'],
  [/bigbasket|blinkit|zepto|grocer|supermarket|dmart|kirana/i, 'Groceries'],
  [/amazon|flipkart|myntra|meesho|ajio|shopping|mall/i, 'Shopping'],
  [/electricity|tangedco|water bill|gas bill|broadband|jio|airtel|recharge|dth/i, 'Bills'],
  [/netflix|prime video|hotstar|spotify|youtube|cinema|movie|pvr|inox/i, 'Entertainment'],
  [/hospital|pharmacy|medical|apollo|clinic|doctor/i, 'Health'],
  [/school|college|tuition|course|udemy|fees/i, 'Education'],
  [/uber|ola|rapido|irctc|railway|flight|metro|makemytrip|redbus/i, 'Travel'],
  [/rent|landlord/i, 'Rent'],
  [/gym|fitness/i, 'Gym'],
  [/emi|loan/i, 'EMI'],
  [/insurance|lic|premium/i, 'Insurance'],
];
const BANKS = ['ICICI', 'HDFC', 'SBI', 'Axis', 'Kotak', 'PNB', 'BOB', 'Canara', 'Indian Bank', 'IDFC', 'Yes Bank', 'Federal', 'IOB', 'Union Bank'];
const merchantKey = (m: string) => m.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

function parseAmount(raw: string): number | null {
  const text = raw.replace(/(?:avl\.?\s*bal|available balance|closing balance|balance is|bal[:\s])[^.]{0,40}/gi, ' ');
  for (const p of [/(?:rs\.?|inr|₹)\s*([\d,]+(?:\.\d{1,2})?)/i, /([\d,]+(?:\.\d{1,2})?)\s*(?:rs\.?|inr|₹)/i]) {
    const m = text.match(p);
    if (m) {
      const v = parseFloat(m[1].replace(/,/g, ''));
      if (v > 0) return v;
    }
  }
  return null;
}

function parseDate(text: string): string {
  const months: Record<string, number> = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };
  const pad = (n: number) => String(n).padStart(2, '0');
  let m = text.match(/(\d{1,2})[-/](\d{1,2})[-/](\d{2,4})/);
  if (m) return `${m[3].length === 2 ? 2000 + Number(m[3]) : m[3]}-${pad(Number(m[2]))}-${pad(Number(m[1]))}`;
  m = text.match(/(\d{1,2})[-\s](jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*[-\s]?(\d{2,4})?/i);
  if (m) {
    const year = m[3] ? (m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3])) : new Date().getFullYear();
    return `${year}-${pad(months[m[2].toLowerCase()] + 1)}-${pad(Number(m[1]))}`;
  }
  // IST today
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
}

function parseMerchant(text: string): string | null {
  const stop = /^(?:your|the|a|an|account|bank|upi|ref|on|via|using|through|imps|neft|rtgs)\b/i;
  for (const p of [
    /(?:paid to|sent to|transferred to|payment to|to)\s+([A-Za-z][A-Za-z0-9&.'\- ]{1,40}?)(?=\s+(?:via|on|using|through|ref|upi|a\/c|account|for rs|rs\.?|inr|₹)|[.,]|$)/i,
    /(?:at|for)\s+([A-Za-z][A-Za-z0-9&.'\- ]{1,40}?)(?=\s+(?:via|on|using|through|ref|upi|a\/c|account|rs\.?|inr|₹)|[.,]|$)/i,
    /(?:from)\s+([A-Za-z][A-Za-z0-9&.'\- ]{1,40}?)(?=\s+(?:via|on|using|through|ref|upi|a\/c|account|rs\.?|inr|₹)|[.,]|$)/i,
  ]) {
    const m = text.match(p);
    if (!m) continue;
    const name = m[1].replace(/\s+/g, ' ').trim();
    if (name.length >= 2 && !stop.test(name)) return name === name.toUpperCase() ? name.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase()) : name;
  }
  return null;
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'method not allowed' }, 405);
  const secret = Deno.env.get('EMAIL_INBOUND_SECRET');
  if (!secret || req.headers.get('x-email-secret') !== secret) return json({ error: 'unauthorized' }, 401);

  let payload: { to?: string; from?: string; subject?: string; text?: string };
  try { payload = await req.json(); } catch { return json({ error: 'bad json' }, 400); }
  const to = String(payload.to || '').toLowerCase();
  const token = to.split('@')[0];
  if (!to.endsWith('@add.xpenzy.in') || !/^u-[a-z0-9]{6,24}$/.test(token)) {
    return json({ ok: true, dropped: 'unknown address' });
  }

  const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  const { data: config } = await supabase
    .from('email_forward_configs').select('*').eq('token', token).maybeSingle();
  if (!config || !config.enabled) return json({ ok: true, dropped: 'unknown or disabled' });

  const subject = String(payload.subject || '');
  const body = String(payload.text || '').slice(0, 20000);
  const text = `${subject} ${body}`.replace(/\s+/g, ' ').trim();

  // Gmail forwarding confirmation: save the code for the app to show.
  if (/forwarding confirmation|gmail forwarding/i.test(text)) {
    const code = text.match(/confirmation code[:\s]*(\d{6,12})/i)?.[1]
      || text.match(/\b(\d{9})\b/)?.[1];
    if (code) {
      await supabase.from('email_forward_configs')
        .update({ gmail_confirm_code: code, gmail_confirm_at: new Date().toISOString() })
        .eq('user_id', config.user_id);
    }
    return json({ ok: true, gmailConfirm: Boolean(code) });
  }

  if (!/debit|credit|upi|paid|received|spent|withdrawn|deposited/i.test(text)) {
    return json({ ok: true, dropped: 'not a transaction mail' });
  }
  const amount = parseAmount(text);
  if (!amount) return json({ ok: true, dropped: 'no amount' });

  const isCredit = /credit|credited|received|deposited|salary|refund|cashback/i.test(text)
    && !/debit|debited|spent|paid|purchase|withdrawn/i.test(text);
  const type = isCredit ? 'income' : 'expense';
  const merchant = parseMerchant(text);
  const bankHint = BANKS.find((b) => new RegExp(`\\b${b}\\b`, 'i').test(text)) || null;
  const lastFour = text.match(/(?:a\/c|account|acct|card)[^0-9]{0,12}(?:x{2,}|\*{2,}|ending\s*)?(\d{4})\b/i)?.[1]
    || text.match(/\b[x*]{2,}(\d{4})\b/)?.[1] || null;
  const reference = text.match(/(?:ref(?:erence)?(?:\s*(?:no|number|id))?|utr|txn(?:\s*id)?|transaction id)[:\s#-]*([A-Za-z0-9]{6,24})/i)?.[1] || null;
  const entryDate = parseDate(text);
  const paymentMode = /upi|gpay|google pay|phonepe|paytm|bhim/i.test(text) ? 'UPI'
    : /card|visa|mastercard|rupay/i.test(text) ? 'Card'
    : /atm|cash/i.test(text) ? 'Cash' : 'Bank Transfer';

  let category = type === 'income' ? 'Custom' : 'Other';
  if (type === 'income' && /salary|payroll/i.test(text)) category = 'Salary';
  if (type === 'expense') {
    for (const [pattern, cat] of CATEGORY_RULES) {
      if (pattern.test(text)) { category = cat; break; }
    }
  }

  // Smart learn: learned merchant rule wins for category/account/mode.
  let accountId: string | null = null;
  let trusted = false;
  if (merchant) {
    const { data: rule } = await supabase.from('email_merchant_rules').select('*')
      .eq('user_id', config.user_id).eq('merchant_key', merchantKey(merchant)).maybeSingle();
    if (rule) {
      category = rule.category || category;
      accountId = rule.account_id || null;
      trusted = rule.trusted === true;
    }
  }
  if (!accountId && lastFour) {
    const { data: account } = await supabase.from('financial_accounts').select('id')
      .eq('user_id', config.user_id).eq('last_four', lastFour).maybeSingle();
    accountId = account?.id || null;
  }

  const fingerprint = reference
    ? `ref:${reference.toLowerCase()}`
    : [type, amount.toFixed(2), entryDate, merchantKey(merchant || '')].join('|');

  const autoSave = config.trusted_auto_enabled === true && trusted;
  const { data: pending, error: insertError } = await supabase
    .from('email_pending_approvals')
    .insert({
      user_id: config.user_id,
      type,
      amount,
      category,
      payment_mode: paymentMode,
      entry_date: entryDate,
      merchant,
      account_id: accountId,
      bank_hint: bankHint,
      last_four: lastFour,
      reference,
      fingerprint,
      source: bankHint ? `${bankHint} email` : 'Email',
      raw_excerpt: text.slice(0, 500),
      status: autoSave ? 'auto_saved' : 'pending',
      resolved_at: autoSave ? new Date().toISOString() : null,
    })
    .select('id')
    .single();

  if (insertError) {
    // Unique fingerprint = same mail forwarded twice / duplicate entry.
    if (String(insertError.message || '').includes('duplicate')) {
      return json({ ok: true, duplicate: true });
    }
    return json({ error: insertError.message }, 500);
  }

  if (autoSave) {
    const notes = [merchant || category, bankHint ? `${bankHint} email` : 'Email'].join(' · ');
    const table = type === 'income' ? 'income_entries' : 'expense_entries';
    const row = type === 'income'
      ? { user_id: config.user_id, amount, date: entryDate, account_id: accountId, category, payment_mode: paymentMode, notes }
      : { user_id: config.user_id, amount, date: entryDate, account_id: accountId, category, subcategory: '', payment_mode: paymentMode, notes };
    const { error: saveError } = await supabase.from(table).insert(row);
    if (saveError) {
      // Fall back to waiting: never lose the entry.
      await supabase.from('email_pending_approvals')
        .update({ status: 'pending', resolved_at: null }).eq('id', pending.id);
      return json({ ok: true, pending: pending.id, autoSaveFailed: true });
    }
    return json({ ok: true, autoSaved: pending.id });
  }

  return json({ ok: true, pending: pending.id });
});
