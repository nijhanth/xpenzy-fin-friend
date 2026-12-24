import React, { useEffect, useMemo, useRef, useState } from 'react';
import { FileUp, ImagePlus, Loader2, ShieldCheck } from 'lucide-react';
import { FormDialog } from '@/components/ui/form-dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Checkbox } from '@/components/ui/checkbox';
import { AccountPicker } from '@/components/forms/AccountPicker';
import { useFinancial } from '@/contexts/FinancialContext';
import { useAuth } from '@/contexts/AuthContext';
import { useToast } from '@/hooks/use-toast';
import { getDefaultAccountId } from '@/lib/financialAccounts';
import { database } from '@/lib/database';
import { readFirstWorksheet } from '@/lib/xlsxReader';
import { parseRdCsv, parseRdRows, rdDuplicateKey, validateRdImportFile, type ImportedRd } from '@/lib/rdImport';
import { parseEquityImageText, sanitizeEquityDraft, type EquityImageDraft } from '@/lib/equityImageImport';
import { supabase, SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL } from '@/integrations/supabase/client';
import { hasAiDataUseConsent, grantAiDataUseConsent } from '@/lib/userIsolation';
import { newClientId } from '@/lib/offlineQueue';
import { plainSaveError } from '@/lib/plainError';
import type { InvestmentEntry } from '@/types/financial';

export type RdEquityKind = 'rd' | 'equity' | 'etf';
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
const num = (value: string) => value.trim() === '' ? NaN : Number(value);
const addMonths = (date: string, months: number) => {
  const [y, m, d] = date.split('-').map(Number);
  const target = new Date(Date.UTC(y, m - 1 + months, 1));
  const last = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  return `${target.getUTCFullYear()}-${String(target.getUTCMonth() + 1).padStart(2, '0')}-${String(Math.min(d, last)).padStart(2, '0')}`;
};
const money = (value: number) => `₹${value.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

async function compressImage(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file);
  try {
    const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Image could not be opened.');
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.85);
  } finally { bitmap.close(); }
}

export function RdEquityInvestmentForm({ open, onClose, initialKind, editing }: {
  open: boolean; onClose: () => void; initialKind: RdEquityKind; editing?: InvestmentEntry | null;
}) {
  const { data, addInvestment, addInvestmentAssetDetails, addInvestmentAssetEvent, updateInvestmentEntry, updateInvestmentAssetDetails, deleteInvestment } = useFinancial();
  const { user } = useAuth(); const { toast } = useToast();
  const details = editing ? data.investmentAssetDetails.find(item => item.investment_id === editing.id) : undefined;
  const [kind, setKind] = useState<RdEquityKind>(initialKind);
  const [name, setName] = useState(''); const [date, setDate] = useState(today());
  const [accountId, setAccountId] = useState<string | null>(null);
  const [oldHolding, setOldHolding] = useState(false); const [reminder, setReminder] = useState(true);
  const [bank, setBank] = useState(''); const [last4, setLast4] = useState('');
  const [monthly, setMonthly] = useState(''); const [tenure, setTenure] = useState('12');
  const [rate, setRate] = useState(''); const [maturityDate, setMaturityDate] = useState('');
  const [maturityAmount, setMaturityAmount] = useState(''); const [paidPrincipal, setPaidPrincipal] = useState('');
  const [symbol, setSymbol] = useState(''); const [exchange, setExchange] = useState('NSE');
  const [broker, setBroker] = useState(''); const [quantity, setQuantity] = useState('');
  const [buyPrice, setBuyPrice] = useState(''); const [currentPrice, setCurrentPrice] = useState('');
  const [charges, setCharges] = useState(''); const [error, setError] = useState('');
  const [importNote, setImportNote] = useState(''); const [reading, setReading] = useState(false);
  const [aiConsent, setAiConsent] = useState(false); const savingRef = useRef(false);
  const attemptRef = useRef<{ key: string; investment?: InvestmentEntry; detailsDone?: boolean; eventDone?: boolean; valuationDone?: boolean; eventOperationId?: string; valuationOperationId?: string }>({ key: '' });

  useEffect(() => {
    if (!open) return;
    const editKind = details?.asset_kind || (editing?.type === 'RD' ? 'rd' : editing?.type === 'ETF' ? 'etf' : 'equity');
    setKind(editing ? editKind : initialKind);
    setName(editing?.name || ''); setDate(editing?.date || today());
    setAccountId(details?.default_account_id || getDefaultAccountId(data.accounts));
    setOldHolding(Boolean(details?.is_legacy_tracking)); setReminder(true);
    setBank(details?.bank_name || ''); setLast4(details?.last_four || '');
    setMonthly(details?.monthly_amount ? String(details.monthly_amount) : '');
    setTenure(details?.tenure_months ? String(details.tenure_months) : '12');
    setRate(details?.annual_rate != null ? String(details.annual_rate) : '');
    setMaturityDate(details?.maturity_date || ''); setMaturityAmount(details?.maturity_amount ? String(details.maturity_amount) : '');
    setPaidPrincipal(editing?.type === 'RD' ? String(editing.invested || '') : '');
    setSymbol(details?.symbol || ''); setExchange(details?.exchange || 'NSE'); setBroker(details?.broker || '');
    setQuantity(''); setBuyPrice(''); setCurrentPrice(''); setCharges(''); setError(''); setImportNote('');
    setAiConsent(hasAiDataUseConsent(user?.id)); attemptRef.current = { key: '' };
  }, [open, initialKind, editing?.id]);

  const duplicateRd = useMemo(() => {
    if (kind !== 'rd' || editing) return false;
    const key = rdDuplicateKey({ bankName: bank, last4, monthlyAmount: num(monthly), startDate: date, maturityDate });
    return data.investmentAssetDetails.some(item => item.asset_kind === 'rd' && rdDuplicateKey({
      bankName: item.bank_name || '', last4: item.last_four || '', monthlyAmount: Number(item.monthly_amount || 0),
      startDate: data.investments.find(inv => inv.id === item.investment_id)?.date || '', maturityDate: item.maturity_date || '',
    }) === key);
  }, [kind, editing, bank, last4, monthly, date, maturityDate, data]);

  const fillRd = (draft: ImportedRd) => {
    setBank(draft.bankName || ''); setLast4(draft.last4 || ''); setMonthly(String(draft.monthlyAmount || ''));
    setDate(draft.startDate || today()); setTenure(String(draft.tenureMonths || 12)); setRate(String(draft.rate ?? ''));
    setMaturityDate(draft.maturityDate || ''); setMaturityAmount(String(draft.maturityAmount || ''));
    setPaidPrincipal(String(draft.paidPrincipal || '')); setOldHolding(true);
    setName(`${draft.bankName || 'Bank'} RD${draft.last4 ? ` ••${draft.last4}` : ''}`);
    setImportNote('Preview ready. Check details, then Save. Full account number, name, address and file are not stored.');
  };
  const readRdFile = async (file?: File) => {
    if (!file) return; setError(''); setReading(true);
    try {
      const valid = validateRdImportFile(file);
      if (!valid.ok) throw new Error(valid.error);
      const result = valid.kind === 'csv' ? parseRdCsv(await file.text()) : parseRdRows(await readFirstWorksheet(file));
      if (!result.records[0]) throw new Error(result.warnings[0] || 'RD details not found in this file.');
      fillRd(result.records[0]);
      if (result.records.length > 1) setImportNote(`Previewing first of ${result.records.length} RDs. Save it, then import again for the next. Full account/name/address/file are not stored.`);
      else if (result.warnings.length) setImportNote(`Preview ready. ${result.warnings.join(' ')} Full account/name/address/file are not stored.`);
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not read RD file.'); }
    finally { setReading(false); }
  };
  const fillEquity = (draft: EquityImageDraft) => {
    const clean = sanitizeEquityDraft(draft);
    setKind(clean.assetKind === 'etf' ? 'etf' : 'equity'); setName(clean.name || ''); setSymbol(clean.symbol || '');
    setExchange(clean.exchange || 'NSE'); setBroker(clean.broker || ''); setDate(clean.buyDate || today());
    setQuantity(clean.quantity ? String(clean.quantity) : ''); setBuyPrice(clean.buyPrice ? String(clean.buyPrice) : '');
    setCurrentPrice(clean.currentPrice ? String(clean.currentPrice) : ''); setCharges(clean.charges ? String(clean.charges) : '');
    setOldHolding(true);
    setImportNote('Preview ready. Correct anything wrong, then Save. Image and demat/client/account IDs are not stored.');
  };
  const readEquityImage = async (file?: File) => {
    if (!file) return; setError('');
    if (!file.type.startsWith('image/') || file.size > 15 * 1024 * 1024) { setError('Choose a screenshot image under 15 MB.'); return; }
    if (!aiConsent) { setError('Tick AI screenshot consent first, or enter details manually.'); return; }
    setReading(true);
    try {
      grantAiDataUseConsent(user?.id);
      const dataUrl = await compressImage(file);
      const [header, imageData] = dataUrl.split(',', 2);
      const mimeType = header.match(/^data:(image\/jpeg);base64$/)?.[1];
      const { data: session } = await supabase.auth.getSession();
      if (!mimeType || !session.session?.access_token) throw new Error('Please sign in again.');
      const response = await fetch(`${SUPABASE_URL}/functions/v1/ai-assistant`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', apikey: SUPABASE_PUBLISHABLE_KEY, Authorization: `Bearer ${session.session.access_token}` },
        body: JSON.stringify({ action: 'extract_equity', image: { mimeType, data: imageData }, input: 'Extract Equity or ETF holding details only.' }),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok || !result?.draft) throw new Error(result?.error || 'AI could not read this screenshot. Enter manually.');
      fillEquity(typeof result.draft === 'string' ? parseEquityImageText(result.draft) : result.draft);
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not read screenshot.'); }
    finally { setReading(false); }
  };

  const submit = async () => {
    if (savingRef.current) return; setError('');
    const isRd = kind === 'rd';
    const monthlyAmount = num(monthly), tenureMonths = num(tenure), annualRate = num(rate);
    const paid = paidPrincipal.trim() === '' ? 0 : num(paidPrincipal);
    const qty = num(quantity), buy = num(buyPrice), current = currentPrice.trim() === '' ? buy : num(currentPrice);
    const fees = charges.trim() === '' ? 0 : num(charges);
    const cleanLast4 = last4.replace(/\D/g, '');
    if (!date || date > today()) { setError('Enter a valid start/buy date, not future.'); return; }
    if (isRd && (!bank.trim() || !(monthlyAmount > 0) || !(tenureMonths > 0) || !(annualRate >= 0) || !maturityDate || maturityDate <= date || !(paid >= 0))) {
      setError('Enter bank, monthly amount, tenure, interest, maturity date and paid principal.'); return;
    }
    if (isRd && cleanLast4 && cleanLast4.length !== 4) { setError('Enter only last 4 digits, or leave blank.'); return; }
    if (duplicateRd) { setError('This RD already exists. Duplicate blocked.'); return; }
    if (!isRd && !editing && (!name.trim() || !(qty > 0) || !(buy > 0) || !(current >= 0) || !(fees >= 0))) {
      setError('Enter name, quantity, buy price and current price.'); return;
    }
    if (!editing && !oldHolding && !accountId && (isRd ? paid > 0 : true)) { setError('Select Paid from account. Old holding: tick old/existing.'); return; }
    savingRef.current = true;
    try {
      const metadata = isRd ? {
        asset_kind: 'rd' as const, bank_name: bank.trim(), last_four: cleanLast4 || null,
        monthly_amount: monthlyAmount, tenure_months: tenureMonths, annual_rate: annualRate,
        maturity_date: maturityDate, maturity_amount: maturityAmount.trim() ? num(maturityAmount) : null,
        status: 'active' as const, default_account_id: accountId,
      } : {
        asset_kind: kind, symbol: symbol.trim().toUpperCase() || null, exchange: exchange || null,
        broker: broker.trim() || null, status: 'active' as const, default_account_id: accountId,
      };
      if (editing) {
        if (!await updateInvestmentEntry(editing.id, { name: (isRd ? name || `${bank} RD` : name).trim(), date }, false)) throw new Error('Could not update investment.');
        if (details && !await updateInvestmentAssetDetails(editing.id, metadata)) throw new Error('Could not update details.');
        toast({ title: 'Investment updated' }); onClose(); return;
      }
      const key = JSON.stringify([kind, name, date, bank, monthly, paid, symbol, quantity, buyPrice, currentPrice, charges, accountId, oldHolding]);
      if (attemptRef.current.key !== key) {
        if (attemptRef.current.investment) await deleteInvestment(attemptRef.current.investment.id);
        attemptRef.current = { key };
      }
      const attempt = attemptRef.current;
      let investment = attempt.investment;
      if (!investment) {
        investment = await addInvestment({
          type: isRd ? 'RD' : kind === 'etf' ? 'ETF' : 'Equity',
          name: (isRd ? name || `${bank.trim()} RD${cleanLast4 ? ` ••${cleanLast4}` : ''}` : name).trim(),
          initial_invested: 0, invested: 0, current: 0, date, notes: '', linked_note_id: null,
        }, false) || undefined;
        if (!investment) throw new Error('Investment could not be created.');
        attempt.investment = investment;
      }
      if (!attempt.detailsDone) {
        if (!await addInvestmentAssetDetails({
          investment_id: investment.id, unit_label: isRd ? '₹ principal' : 'shares', purity: null,
          is_legacy_tracking: oldHolding, ...metadata,
        })) throw new Error('Details could not be saved. Tap Save to retry.');
        attempt.detailsDone = true;
      }
      const eventBase = {
        investment_id: investment.id, date, fees: 0, taxes: 0,
        annual_interest_rate: isRd ? annualRate : null,
        compounding_frequency: isRd ? 'quarterly' as const : null,
        maturity_date: isRd ? maturityDate : null, notes: null,
      };
      if (!attempt.eventDone && (isRd ? paid > 0 : true)) {
        const saved = oldHolding
          ? await addInvestmentAssetEvent({ ...eventBase, event_type: 'opening', quantity: isRd ? paid : qty,
              unit_price: isRd ? 1 : buy, total_value: isRd ? paid : qty * buy + fees, fees: 0, account_id: null }, attempt.eventOperationId ??= newClientId())
          : await addInvestmentAssetEvent({ ...eventBase, event_type: 'purchase', quantity: isRd ? paid : qty,
              unit_price: isRd ? 1 : buy, total_value: null, fees: isRd ? 0 : fees, account_id: accountId }, attempt.eventOperationId ??= newClientId());
        if (!saved) throw new Error('Save did not finish. Tap Save to retry — no duplicate.');
        attempt.eventDone = true;
      }
      if (!isRd && !attempt.valuationDone && current !== buy) {
        if (!await addInvestmentAssetEvent({ investment_id: investment.id, event_type: 'valuation', date: today() >= date ? today() : date,
          quantity: null, unit_price: current, total_value: null, fees: 0, taxes: 0,
          annual_interest_rate: null, compounding_frequency: null, maturity_date: null, notes: null, account_id: null }, attempt.valuationOperationId ??= newClientId())) {
          throw new Error('Current price could not be saved. Tap Save to retry.');
        }
        attempt.valuationDone = true;
      }
      if (isRd && reminder) {
        try {
          const paidCount = monthlyAmount > 0 ? Math.floor(paid / monthlyAmount) : 0;
          const due = addMonths(date, Math.min(paidCount, tenureMonths));
          if (paidCount < tenureMonths) {
            const note = await database.notes.create({
              title: `${bank.trim()} RD installment`, notes: `RD ${money(monthlyAmount)} · ${investment.name}`,
              amount: monthlyAmount, category: 'Investment', due_date: due, is_completed: false,
              repeat_monthly: true, repeat_anchor_day: Number(date.slice(8, 10)),
            });
            await updateInvestmentEntry(investment.id, { linked_note_id: note.id }, false);
          }
        } catch { toast({ title: 'RD saved', description: 'Reminder could not be created. Add it from Reminders.' }); }
      }
      toast({ title: isRd ? 'RD added' : `${kind === 'etf' ? 'ETF' : 'Equity'} added` });
      attemptRef.current = { key: '' }; onClose();
    } catch (e) { setError(plainSaveError(e, 'Could not save. Please try again.')); }
    finally { savingRef.current = false; }
  };

  const field = (id: string, label: string, value: string, set: (v: string) => void, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <div className="space-y-2"><Label htmlFor={id}>{label}</Label>
      <Input id={id} className="h-12 text-base" value={value} onChange={e => set(e.target.value)} {...props} /></div>
  );
  return <FormDialog open={open} onClose={onClose} onSave={submit}
    title={editing ? `Edit ${kind === 'rd' ? 'RD' : kind.toUpperCase()}` : `Add ${kind === 'rd' ? 'RD' : kind === 'etf' ? 'ETF' : 'Equity'}`}
    description="Preview and correct import details before saving. Sensitive IDs are never stored."
    saveLabel={editing ? 'Save changes' : 'Save investment'}>
    <div className="space-y-4">
      {!editing && <div className="grid grid-cols-3 gap-2" role="group" aria-label="Investment kind">
        {(['equity', 'etf', 'rd'] as const).map(item => <Button key={item} type="button" className="h-11"
          variant={kind === item ? 'default' : 'outline'} onClick={() => setKind(item)}>{item === 'rd' ? 'RD' : item.toUpperCase()}</Button>)}
      </div>}
      {!editing && kind === 'rd' && <div className="rounded-xl border p-3 space-y-2">
        <Label htmlFor="rd-import">Import RD Excel / CSV (max 2 MB)</Label>
        <Input id="rd-import" type="file" accept=".xlsx,.csv" onChange={e => void readRdFile(e.target.files?.[0])} />
        <p className="flex gap-1 text-xs text-muted-foreground"><ShieldCheck className="h-4 w-4 shrink-0" />Read on this device. File, full account, name and address are not stored.</p>
      </div>}
      {!editing && kind !== 'rd' && <div className="rounded-xl border p-3 space-y-2">
        <Label htmlFor="equity-image">Import from screenshot</Label>
        <Input id="equity-image" type="file" accept="image/*" onChange={e => void readEquityImage(e.target.files?.[0])} />
        <label className="flex items-start gap-2 text-xs text-muted-foreground">
          <Checkbox checked={aiConsent} onCheckedChange={v => setAiConsent(v === true)} />
          <span>Send screenshot to AI to read it. Image is not stored by Xpenzy; demat/client/account IDs are discarded.</span>
        </label>
      </div>}
      {reading && <p className="flex items-center gap-2 text-sm"><Loader2 className="h-4 w-4 animate-spin" />Reading…</p>}
      {importNote && <p className="rounded-lg bg-muted p-3 text-sm">{importNote}</p>}
      {kind === 'rd' ? <>
        <div className="grid gap-3 sm:grid-cols-2">
          {field('rd-bank', 'Bank name', bank, setBank, { placeholder: 'HDFC Bank' })}
          {field('rd-last4', 'Last 4 digits (optional)', last4, v => setLast4(v.replace(/\D/g, '').slice(0, 4)), { inputMode: 'numeric', placeholder: '1234' })}
          {field('rd-monthly', 'Monthly amount (₹)', monthly, setMonthly, { type: 'number', min: '1', inputMode: 'decimal' })}
          {field('rd-start', 'Start date', date, setDate, { type: 'date', max: today() })}
          {field('rd-tenure', 'Tenure (months)', tenure, setTenure, { type: 'number', min: '1', inputMode: 'numeric' })}
          {field('rd-rate', 'Interest rate (% / year)', rate, setRate, { type: 'number', min: '0', step: '0.01', inputMode: 'decimal' })}
          {field('rd-maturity-date', 'Maturity date', maturityDate, setMaturityDate, { type: 'date' })}
          {field('rd-maturity-amount', 'Maturity amount (₹)', maturityAmount, setMaturityAmount, { type: 'number', min: '0', inputMode: 'decimal' })}
          {!editing && field('rd-paid', 'Paid principal till now (₹)', paidPrincipal, setPaidPrincipal, { type: 'number', min: '0', inputMode: 'decimal' })}
        </div>
        {num(monthly) > 0 && num(tenure) > 0 && <p className="text-sm text-muted-foreground">
          Total installments {money(num(monthly) * num(tenure))} · Paid {money(num(paidPrincipal) || 0)} ·
          Balance {money(Math.max(0, num(monthly) * num(tenure) - (num(paidPrincipal) || 0)))}
        </p>}
      </> : <>
        <div className="grid gap-3 sm:grid-cols-2">
          {field('eq-name', kind === 'etf' ? 'ETF name' : 'Stock name', name, setName, { placeholder: 'YES BANK' })}
          {field('eq-symbol', 'Symbol', symbol, v => setSymbol(v.toUpperCase()), { placeholder: 'YESBANK' })}
          <div className="space-y-2"><Label>Exchange</Label>
            <Select value={exchange} onValueChange={setExchange}><SelectTrigger className="h-12"><SelectValue /></SelectTrigger>
              <SelectContent><SelectItem value="NSE">NSE</SelectItem><SelectItem value="BSE">BSE</SelectItem><SelectItem value="NSE/BSE">NSE / BSE</SelectItem></SelectContent>
            </Select></div>
          {field('eq-broker', 'Demat broker', broker, setBroker, { placeholder: 'Angel One' })}
          {!editing && <>
            {field('eq-date', 'Buy date', date, setDate, { type: 'date', max: today() })}
            {field('eq-qty', 'Quantity', quantity, setQuantity, { type: 'number', min: '0', step: 'any', inputMode: 'decimal' })}
            {field('eq-buy', 'Buy price (₹)', buyPrice, setBuyPrice, { type: 'number', min: '0', step: '0.01', inputMode: 'decimal' })}
            {field('eq-current', 'Current price (₹)', currentPrice, setCurrentPrice, { type: 'number', min: '0', step: '0.01', inputMode: 'decimal' })}
            {field('eq-charges', 'Brokerage & charges (₹, optional)', charges, setCharges, { type: 'number', min: '0', step: '0.01', inputMode: 'decimal' })}
          </>}
        </div>
        {!editing && num(quantity) > 0 && num(buyPrice) > 0 && <p className="text-sm text-muted-foreground">
          Invested {money(num(quantity) * num(buyPrice) + (num(charges) || 0))} · Current {money(num(quantity) * (num(currentPrice) || num(buyPrice)))} ·
          P&amp;L {money(num(quantity) * ((num(currentPrice) || num(buyPrice)) - num(buyPrice)) - (num(charges) || 0))}
        </p>}
      </>}
      {!editing && <label className="flex items-start gap-2 text-sm">
        <Checkbox checked={oldHolding} onCheckedChange={v => setOldHolding(v === true)} />
        <span>Old / existing holding — do not deduct today’s bank balance again</span>
      </label>}
      {kind === 'rd' && !editing && <label className="flex items-start gap-2 text-sm">
        <Checkbox checked={reminder} onCheckedChange={v => setReminder(v === true)} />
        <span>Monthly installment reminder</span>
      </label>}
      <AccountPicker id="rd-eq-account" accounts={data.accounts} value={accountId} onChange={setAccountId}
        label={oldHolding && !editing ? 'Paid from account (for future payments)' : 'Paid from account'} required={!oldHolding && !editing} showWhenEmpty entryDate={date} />
      {duplicateRd && <p role="alert" className="text-sm text-destructive">This RD already exists. Duplicate blocked.</p>}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    </div>
  </FormDialog>;
}

export function RdEquityActionForm({ open, onClose, investment, mode }: {
  open: boolean; onClose: () => void; investment: InvestmentEntry;
  mode: 'installment' | 'close' | 'dividend';
}) {
  const { data, addInvestmentAssetEvent, updateInvestmentAssetDetails } = useFinancial();
  const { toast } = useToast();
  const details = data.investmentAssetDetails.find(item => item.investment_id === investment.id);
  const [date, setDate] = useState(today()); const [amount, setAmount] = useState('');
  const [accountId, setAccountId] = useState<string | null>(null); const [error, setError] = useState('');
  const savingRef = useRef(false); const operationRef = useRef('');
  useEffect(() => {
    if (!open) return;
    setDate(today()); setError(''); operationRef.current = newClientId();
    setAmount(mode === 'installment' ? String(details?.monthly_amount || '') : mode === 'close' ? String(details?.maturity_amount || investment.current || '') : '');
    setAccountId(details?.default_account_id || getDefaultAccountId(data.accounts));
  }, [open, mode, investment.id]);
  const submit = async () => {
    if (savingRef.current) return;
    const value = num(amount);
    if (!date || date > today() || !(value > 0) || !accountId || (mode === 'close' && !(investment.invested > 0))) { setError('Enter date, amount and account.'); return; }
    savingRef.current = true;
    try {
      const base = { investment_id: investment.id, date, fees: 0, taxes: 0, notes: null, account_id: accountId };
      const saved = mode === 'dividend'
        ? await addInvestmentAssetEvent({ ...base, event_type: 'dividend', quantity: null, unit_price: null, total_value: value,
            annual_interest_rate: null, compounding_frequency: null, maturity_date: null }, operationRef.current)
        : mode === 'installment'
          ? await addInvestmentAssetEvent({ ...base, event_type: 'purchase', quantity: value, unit_price: 1, total_value: null,
              annual_interest_rate: details?.annual_rate ?? 0, compounding_frequency: 'quarterly', maturity_date: details?.maturity_date || date }, operationRef.current)
          : await addInvestmentAssetEvent({ ...base, event_type: 'sale', quantity: investment.invested,
              unit_price: investment.invested > 0 ? value / investment.invested : 0, total_value: null,
              annual_interest_rate: null, compounding_frequency: null, maturity_date: null }, operationRef.current);
      if (!saved) throw new Error('Could not save. Tap again to retry.');
      if (mode === 'close') {
        await updateInvestmentAssetDetails(investment.id, { status: 'closed' });
        if (investment.linked_note_id) await database.notes.markComplete(investment.linked_note_id, true).catch(() => undefined);
      }
      if (mode === 'installment' && investment.linked_note_id) {
        const paidCount = details?.monthly_amount ? Math.round((investment.invested + value) / details.monthly_amount) : 0;
        if (details?.tenure_months && paidCount >= details.tenure_months) {
          await database.notes.markComplete(investment.linked_note_id, true).catch(() => undefined);
        } else {
          await database.notes.update(investment.linked_note_id, { due_date: addMonths(investment.date, paidCount), is_completed: false }).catch(() => undefined);
        }
      }
      toast({ title: mode === 'installment' ? 'Installment marked paid' : mode === 'close' ? 'RD closed' : 'Dividend added' });
      onClose();
    } catch (e) { setError(plainSaveError(e, 'Could not save.')); }
    finally { savingRef.current = false; }
  };
  return <FormDialog open={open} onClose={onClose} onSave={submit}
    title={mode === 'installment' ? 'Mark RD installment paid' : mode === 'close' ? 'Close RD / maturity' : 'Add dividend'}
    description={investment.name} saveLabel="Save">
    <div className="space-y-4">
      <div className="space-y-2"><Label htmlFor="rd-action-date">Date</Label>
        <Input id="rd-action-date" className="h-12" type="date" max={today()} value={date} onChange={e => setDate(e.target.value)} /></div>
      <div className="space-y-2"><Label htmlFor="rd-action-amount">{mode === 'close' ? 'Amount received (₹)' : 'Amount (₹)'}</Label>
        <Input id="rd-action-amount" className="h-12 text-base" type="number" min="0" step="0.01" inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value)} /></div>
      {mode === 'close' && <p className="text-sm text-muted-foreground">Paid principal {money(investment.invested)} · Interest/profit {money((num(amount) || 0) - investment.invested)}</p>}
      <AccountPicker id="rd-action-account" accounts={data.accounts} value={accountId} onChange={setAccountId}
        label={mode === 'installment' ? 'Paid from account' : 'Received in account'} required showWhenEmpty entryDate={date} />
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    </div>
  </FormDialog>;
}
