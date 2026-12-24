import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Loader2, ShieldCheck } from 'lucide-react';
import { FormDialog } from '@/components/ui/form-dialog';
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
import {
  angelScripIdentity, existingAngelFingerprintCounts, filterDuplicateAngelTrades,
  parseAngelCsv, parseAngelRows, validateAngelImportFile,
  type AngelAssetKind, type AngelHolding, type AngelImportResult,
} from '@/lib/angelOneImport';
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
  const { data, addInvestment, addInvestmentAssetDetails, addInvestmentAssetEvent, updateInvestmentAssetEvent, updateInvestmentEntry, updateInvestmentAssetDetails, deleteInvestment } = useFinancial();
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
  const [broker, setBroker] = useState(''); const [portfolio, setPortfolio] = useState('Indian Equity');
  const [priceSource, setPriceSource] = useState<'live' | 'manual'>('manual'); const [liveNote, setLiveNote] = useState(''); const [fetchingLive, setFetchingLive] = useState(false); const [quantity, setQuantity] = useState('');
  const [buyPrice, setBuyPrice] = useState(''); const [currentPrice, setCurrentPrice] = useState('');
  const [charges, setCharges] = useState(''); const [error, setError] = useState('');
  const [importNote, setImportNote] = useState(''); const [reading, setReading] = useState(false);
  const [aiConsent, setAiConsent] = useState(false); const savingRef = useRef(false);
  const [angelPreview, setAngelPreview] = useState<AngelImportResult | null>(null);
  const [angelSelected, setAngelSelected] = useState<Set<string>>(new Set());
  const [angelKinds, setAngelKinds] = useState<Record<string, AngelAssetKind>>({});
  const angelAttemptRef = useRef<{ investments: Record<string, string>; operations: Record<string, string> }>({ investments: {}, operations: {} });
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
    setPortfolio(details?.portfolio_name || (editKind === 'etf' ? 'Indian ETF' : 'Indian Equity'));
    setPriceSource(details?.price_source || 'manual'); setLiveNote('');
    if (editing && editKind !== 'rd') {
      const events = data.investmentAssetEvents.filter(item => item.investment_id === editing.id)
        .slice().sort((a, b) => a.date.localeCompare(b.date) || String(a.created_at || '').localeCompare(String(b.created_at || '')));
      const acquisitions = events.filter(item => item.event_type === 'opening' || item.event_type === 'purchase');
      const boughtQty = acquisitions.reduce((sum, item) => sum + Number(item.quantity || 0), 0);
      const soldQty = events.filter(item => item.event_type === 'sale').reduce((sum, item) => sum + Number(item.quantity || 0), 0);
      const remainingQty = Math.max(0, boughtQty - soldQty);
      const gross = acquisitions.reduce((sum, item) => sum + (item.event_type === 'opening'
        ? Math.max(0, Number(item.total_value || 0) - Number(item.fees || 0) - Number(item.taxes || 0))
        : Number(item.quantity || 0) * Number(item.unit_price || 0)), 0);
      const totalCharges = acquisitions.reduce((sum, item) => sum + (item.event_type === 'opening'
        ? Math.max(0, Number(item.total_value || 0) - Number(item.quantity || 0) * Number(item.unit_price || 0))
        : Number(item.fees || 0) + Number(item.taxes || 0)), 0);
      const latestValuation = [...events].reverse().find(item => item.event_type === 'valuation');
      const latestTrade = [...acquisitions].reverse()[0];
      setDate(acquisitions[0]?.date || editing.date || today());
      setQuantity(remainingQty ? String(remainingQty) : '');
      setBuyPrice(boughtQty ? String(Math.round((gross / boughtQty) * 100) / 100) : '');
      setCurrentPrice(String(latestValuation?.unit_price ?? (remainingQty > 0 ? editing.current / remainingQty : latestTrade?.unit_price ?? '')));
      setCharges(String(Math.round((boughtQty ? totalCharges * remainingQty / boughtQty : 0) * 100) / 100));
    } else {
      setQuantity(''); setBuyPrice(''); setCurrentPrice(''); setCharges('');
    }
    setError(''); setImportNote('');
    setAiConsent(hasAiDataUseConsent(user?.id)); attemptRef.current = { key: '' };
    setAngelPreview(null); setAngelSelected(new Set()); setAngelKinds({});
    angelAttemptRef.current = { investments: {}, operations: {} };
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
    // The button the user tapped owns this form. Screenshot text must never
    // switch an Equity form to ETF (or the other way around).
    setName(clean.name || ''); setSymbol(clean.symbol || '');
    setExchange(clean.exchange || 'NSE'); setBroker(clean.broker || '');
    setPortfolio(clean.portfolio || (kind === 'etf' ? 'Indian ETF' : 'Indian Equity')); setPriceSource('manual'); setLiveNote(''); setDate(clean.buyDate || today());
    setQuantity(clean.quantity ? String(clean.quantity) : ''); setBuyPrice(clean.buyPrice ? String(clean.buyPrice) : '');
    setCurrentPrice(clean.currentPrice ? String(clean.currentPrice) : ''); setCharges(clean.charges ? String(clean.charges) : '');
    setOldHolding(true);
    setImportNote(`Preview ready for ${kind === 'etf' ? 'ETF' : 'Equity'}. Correct anything wrong, then Save. Image and demat/client/account IDs are not stored.`);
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
        body: JSON.stringify({ action: 'extract_equity', image: { mimeType, data: imageData }, input: `Extract ${kind === 'etf' ? 'ETF' : 'Equity'} holding details only.` }),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok || !result?.draft) throw new Error(result?.error || 'AI could not read this screenshot. Enter manually.');
      fillEquity(typeof result.draft === 'string' ? parseEquityImageText(result.draft) : result.draft);
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not read screenshot.'); }
    finally { setReading(false); }
  };

  const fetchLivePrice = async () => {
    if (!symbol.trim()) { setError('Enter Stock Symbol first for Live price.'); return; }
    setError(''); setFetchingLive(true);
    try {
      const response = await fetch(`${SUPABASE_URL}/functions/v1/market-rates`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', apikey: SUPABASE_PUBLISHABLE_KEY },
        body: JSON.stringify({ symbol: symbol.trim().toUpperCase(), exchange }),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok || !(Number(result?.price) > 0)) throw new Error(result?.error || 'Live price unavailable. Use Manual.');
      setCurrentPrice(String(Math.round(Number(result.price) * 100) / 100));
      setPriceSource('live');
      setLiveNote(`Live delayed price${result.asOf ? ` · ${new Date(result.asOf).toLocaleString('en-IN')}` : ''}. Indicative, not for trading.`);
    } catch (e) { setError(e instanceof Error ? e.message : 'Live price unavailable. Use Manual.'); }
    finally { setFetchingLive(false); }
  };


  const angelDuplicates = useMemo(() => {
    if (!angelPreview) return { holdings: [] as AngelHolding[], duplicateCount: 0 };
    return filterDuplicateAngelTrades(
      angelPreview.holdings,
      existingAngelFingerprintCounts(data.investments, data.investmentAssetDetails, data.investmentAssetEvents),
    );
  }, [angelPreview, data.investments, data.investmentAssetDetails, data.investmentAssetEvents]);
  const angelNewByKey = useMemo(
    () => new Map(angelDuplicates.holdings.map(holding => [holding.key, holding])),
    [angelDuplicates],
  );

  const readAngelFile = async (file?: File) => {
    if (!file) return; setError(''); setReading(true);
    try {
      const valid = validateAngelImportFile(file);
      if (!valid.ok) throw new Error(valid.error);
      const result = valid.kind === 'csv'
        ? parseAngelCsv(await file.text())
        : parseAngelRows(await readFirstWorksheet(file));
      if (!result.holdings.length) throw new Error(result.warnings[0] || 'No trades found in this file.');
      setAngelPreview(result);
      setAngelSelected(new Set(result.holdings.filter(holding => holding.valid).map(holding => holding.key)));
      setAngelKinds(Object.fromEntries(result.holdings.map(holding => [holding.key, holding.kind])));
      angelAttemptRef.current = { investments: {}, operations: {} };
      setImportNote('');
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not read Angel One file.'); }
    finally { setReading(false); }
  };

  const importAngel = async () => {
    if (!angelPreview || savingRef.current) return;
    setError('');
    const selected = angelPreview.holdings.filter(holding => angelSelected.has(holding.key));
    const plan = selected
      .map(holding => ({ holding, fresh: angelNewByKey.get(holding.key) }))
      .filter(item => item.fresh && item.fresh.trades.length > 0);
    if (!selected.length) { setError('Select at least one holding to import.'); return; }
    if (selected.some(holding => !holding.valid)) {
      setError('One selected holding has sell quantity more than buy quantity. Deselect it or import the full history.');
      return;
    }
    if (!plan.length) { setError('All selected trades are already saved. Duplicate import blocked.'); return; }
    savingRef.current = true;
    try {
      let importedTrades = 0;
      for (const { holding, fresh } of plan) {
        if (!fresh) continue;
        const holdingKind = angelKinds[holding.key] || holding.kind;
        const identity = angelScripIdentity(holding.scrip, holding.symbol);
        const existing = data.investments.find(item =>
          (item.type === 'Equity' || item.type === 'ETF')
          && (angelScripIdentity(item.name, data.investmentAssetDetails.find(d => d.investment_id === item.id)?.symbol || '') === identity
            || angelScripIdentity(item.name, '') === angelScripIdentity(holding.scrip, '')));
        let investmentId = angelAttemptRef.current.investments[holding.key] || existing?.id;
        const isNewHolding = !existing && !angelAttemptRef.current.investments[holding.key];
        if (!investmentId) {
          const created = await addInvestment({
            type: holdingKind === 'etf' ? 'ETF' : 'Equity', name: holding.scrip,
            initial_invested: 0, invested: 0, current: 0, date: fresh.firstDate, notes: '', linked_note_id: null,
          }, false);
          if (!created) throw new Error(`Could not create ${holding.scrip}. Tap Import to retry.`);
          investmentId = created.id;
          angelAttemptRef.current.investments[holding.key] = created.id;
          if (!await addInvestmentAssetDetails({
            investment_id: created.id, unit_label: 'shares', purity: null, is_legacy_tracking: true,
            asset_kind: holdingKind, symbol: holding.symbol || null, exchange: holding.exchange,
            broker: 'Angel One', portfolio_name: holdingKind === 'etf' ? 'Indian ETF' : 'Indian Equity',
            price_source: 'manual', status: 'active', default_account_id: null,
          })) throw new Error(`Details for ${holding.scrip} could not be saved. Tap Import to retry.`);
        }
        const occurrence = new Map<string, number>();
        for (const trade of fresh.trades) {
          const seen = (occurrence.get(trade.fingerprint) || 0) + 1;
          occurrence.set(trade.fingerprint, seen);
          const opKey = `${trade.fingerprint}#${seen}`;
          const operationId = angelAttemptRef.current.operations[opKey] ??= newClientId();
          // Old import: buys are opening holdings and sells are history.
          // account_id stays null, so no bank balance is deducted/credited.
          const saved = await addInvestmentAssetEvent({
            investment_id: investmentId,
            event_type: trade.side === 'buy' ? 'opening' : 'sale',
            date: trade.date, quantity: trade.quantity, unit_price: trade.price,
            total_value: trade.side === 'buy' ? Math.round(trade.quantity * trade.price * 100) / 100 : null,
            fees: trade.charges, taxes: 0,
            annual_interest_rate: null, compounding_frequency: null, maturity_date: null,
            notes: null, account_id: null,
          }, operationId);
          if (!saved) throw new Error(`Import stopped at ${holding.scrip}. Tap Import to retry — saved trades will not duplicate.`);
          importedTrades += 1;
        }
        if (isNewHolding && fresh.netQuantity > 0) {
          const opKey = `valuation|${holding.key}`;
          const operationId = angelAttemptRef.current.operations[opKey] ??= newClientId();
          await addInvestmentAssetEvent({
            investment_id: investmentId, event_type: 'valuation',
            date: fresh.lastDate <= today() ? fresh.lastDate : today(),
            quantity: null, unit_price: fresh.lastPrice, total_value: null, fees: 0, taxes: 0,
            annual_interest_rate: null, compounding_frequency: null, maturity_date: null,
            notes: null, account_id: null,
          }, operationId);
        }
      }
      toast({
        title: 'Angel One import done',
        description: `${importedTrades} trade${importedTrades === 1 ? '' : 's'} imported as old holdings. No bank balance changed.${angelDuplicates.duplicateCount ? ` ${angelDuplicates.duplicateCount} duplicate trade(s) blocked.` : ''}`,
      });
      setAngelPreview(null); onClose();
    } catch (e) { setError(plainSaveError(e, 'Import could not finish. Tap Import to retry.')); }
    finally { savingRef.current = false; }
  };

  const submit = async () => {
    if (angelPreview && !editing) { await importAngel(); return; }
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
    if (!isRd && (!name.trim() || !portfolio.trim() || !(qty > 0) || !(buy > 0) || !(current >= 0) || !(fees >= 0))) {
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
        broker: broker.trim() || null, portfolio_name: portfolio.trim() || (kind === 'etf' ? 'Indian ETF' : 'Indian Equity'),
        price_source: priceSource, status: 'active' as const, default_account_id: accountId,
      };
      if (editing) {
        if (!await updateInvestmentEntry(editing.id, { name: (isRd ? name || `${bank} RD` : name).trim(), date }, false)) throw new Error('Could not update investment.');
        if (details && !await updateInvestmentAssetDetails(editing.id, metadata)) throw new Error('Could not update details.');
        if (!isRd) {
          const events = data.investmentAssetEvents.filter(item => item.investment_id === editing.id);
          const acquisitions = events.filter(item => item.event_type === 'opening' || item.event_type === 'purchase');
          const sales = events.filter(item => item.event_type === 'sale');
          const first = acquisitions[0];
          if (first && acquisitions.length === 1 && sales.length === 0
            && (first.date !== date || Number(first.quantity || 0) !== qty || Number(first.unit_price || 0) !== buy)) {
            const updated = await updateInvestmentAssetEvent(first.id, {
              investment_id: editing.id, event_type: first.event_type, date, quantity: qty, unit_price: buy,
              total_value: first.event_type === 'opening' ? qty * buy : null,
              fees, taxes: 0, annual_interest_rate: null, compounding_frequency: null,
              maturity_date: null, notes: first.notes, account_id: first.account_id ?? null,
            });
            if (!updated) throw new Error('Buy details could not be updated.');
          } else if (first && acquisitions.length === 1 && sales.length === 0) {
            const oldCharges = first.event_type === 'opening'
              ? Math.max(0, Number(first.total_value || 0) - Number(first.quantity || 0) * Number(first.unit_price || 0))
              : Number(first.fees || 0) + Number(first.taxes || 0);
            if (oldCharges !== fees) {
              const updated = await updateInvestmentAssetEvent(first.id, {
                investment_id: editing.id, event_type: first.event_type, date: first.date,
                quantity: first.quantity, unit_price: first.unit_price,
                total_value: first.event_type === 'opening' ? Number(first.quantity || 0) * Number(first.unit_price || 0) : null,
                fees, taxes: 0, annual_interest_rate: null, compounding_frequency: null,
                maturity_date: null, notes: first.notes, account_id: first.account_id ?? null,
              });
              if (!updated) throw new Error('Brokerage & Charges could not be updated.');
            }
          }
          const latestValuation = [...events].reverse().find(item => item.event_type === 'valuation');
          const existingCurrent = latestValuation?.unit_price ?? (qty > 0 ? editing.current / qty : buy);
          if (current !== existingCurrent) {
            if (!await addInvestmentAssetEvent({
              investment_id: editing.id, event_type: 'valuation', date: today() >= date ? today() : date,
              quantity: null, unit_price: current, total_value: null, fees: 0, taxes: 0,
              annual_interest_rate: null, compounding_frequency: null, maturity_date: null, notes: null, account_id: null,
            })) throw new Error('Current Market Price could not be updated.');
          }
        }
        toast({ title: 'Investment updated' }); onClose(); return;
      }
      const key = JSON.stringify([kind, name, date, bank, monthly, paid, symbol, exchange, broker, portfolio, priceSource, quantity, buyPrice, currentPrice, charges, accountId, oldHolding]);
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
              unit_price: isRd ? 1 : buy, total_value: isRd ? paid : qty * buy, fees: isRd ? 0 : fees, account_id: null }, attempt.eventOperationId ??= newClientId())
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
    <div className="min-w-0 max-w-full space-y-2"><Label htmlFor={id}>{label}</Label>
      <Input id={id} className="h-12 text-base" value={value} onChange={e => set(e.target.value)} {...props} /></div>
  );
  const kindLabel = kind === 'rd' ? 'RD' : kind === 'etf' ? 'ETF' : 'Equity';
  return <FormDialog open={open} onClose={onClose} onSave={submit}
    title={editing ? `Edit ${kindLabel}` : `Add ${kindLabel}`}
    description={kind === 'rd'
      ? 'RD details only. Preview and correct import details before saving. Sensitive IDs are never stored.'
      : `${kindLabel} details only. Preview and correct import details before saving. Sensitive IDs are never stored.`}
    saveLabel={angelPreview && !editing ? 'Import selected' : editing ? 'Save changes' : `Save ${kindLabel}`}>
    <div className="min-w-0 max-w-full space-y-4">
      {!editing && kind === 'rd' && <div className="rounded-xl border p-3 space-y-2">
        <Label htmlFor="rd-import">Import RD Excel / CSV (max 2 MB)</Label>
        <Input id="rd-import" type="file" accept=".xlsx,.csv" onChange={e => void readRdFile(e.target.files?.[0])} />
        <p className="flex gap-1 text-xs text-muted-foreground"><ShieldCheck className="h-4 w-4 shrink-0" />Read on this device. File, full account, name and address are not stored.</p>
      </div>}
      {!editing && kind !== 'rd' && !angelPreview && <div className="rounded-xl border p-3 space-y-2">
        <Label htmlFor="angel-import">Import Angel One Excel / CSV (max 2 MB)</Label>
        <Input id="angel-import" type="file" accept=".xlsx,.csv" onChange={e => void readAngelFile(e.target.files?.[0])} />
        <p className="flex gap-1 text-xs text-muted-foreground"><ShieldCheck className="h-4 w-4 shrink-0" />Read on this device. File, order/trade IDs, client/demat/account IDs and name are not stored. Imported as old holdings — no bank deduction.</p>
      </div>}
      {!editing && kind !== 'rd' && !angelPreview && <div className="rounded-xl border p-3 space-y-2">
        <Label htmlFor="equity-image">Import {kindLabel} from screenshot</Label>
        <Input id="equity-image" type="file" accept="image/*" onChange={e => void readEquityImage(e.target.files?.[0])} />
        <label className="flex items-start gap-2 text-xs text-muted-foreground">
          <Checkbox checked={aiConsent} onCheckedChange={v => setAiConsent(v === true)} />
          <span>Send screenshot to AI to read it. Image is not stored by Xpenzy; demat/client/account IDs are discarded.</span>
        </label>
      </div>}
      {reading && <p className="flex items-center gap-2 text-sm"><Loader2 className="h-4 w-4 animate-spin" />Reading…</p>}
      {importNote && <p className="rounded-lg bg-muted p-3 text-sm">{importNote}</p>}
      {angelPreview && <div className="min-w-0 max-w-full space-y-3">
        <div className="rounded-xl border p-3 space-y-1 text-sm">
          <p className="font-semibold">Angel One preview — check, then Import selected</p>
          <p className="text-muted-foreground">
            {angelPreview.trades.length} trades · {angelPreview.holdings.length} holdings
            {angelPreview.summary.totalCharges > 0 ? ` · File total charges ${money(angelPreview.summary.totalCharges)}` : ''}
            {angelDuplicates.duplicateCount > 0 ? ` · ${angelDuplicates.duplicateCount} already saved (blocked)` : ''}
          </p>
          <p className="text-muted-foreground">Old holdings only: no bank balance will be deducted or credited. Current price starts at last trade price — update it after import.</p>
          {angelPreview.warnings.map(warning => <p key={warning} className="text-amber-700 dark:text-amber-400">{warning}</p>)}
        </div>
        {angelPreview.holdings.map(holding => {
          const fresh = angelNewByKey.get(holding.key);
          const duplicateTrades = holding.trades.length - (fresh?.trades.length || 0);
          return <div key={holding.key} className="min-w-0 rounded-xl border p-3 space-y-2">
            <div className="flex min-w-0 items-start gap-2">
              <Checkbox className="mt-1 shrink-0" checked={angelSelected.has(holding.key)} disabled={!holding.valid || !fresh}
                onCheckedChange={v => setAngelSelected(prev => {
                  const next = new Set(prev);
                  if (v === true) next.add(holding.key); else next.delete(holding.key);
                  return next;
                })} aria-label={`Import ${holding.scrip}`} />
              <div className="min-w-0 flex-1">
                <p className="break-words font-semibold">{holding.scrip}</p>
                <p className="text-sm text-muted-foreground">
                  {holding.exchange} · Buy {holding.buyQuantity} ({money(holding.buyValue)})
                  {holding.sellQuantity > 0 ? ` · Sell ${holding.sellQuantity} (${money(holding.sellValue)})` : ''}
                  {' '}· Holding {holding.netQuantity} · Charges {money(holding.totalCharges)}
                </p>
                <p className="text-sm text-muted-foreground">{holding.trades.length} trades · {holding.firstDate} to {holding.lastDate} · Last price {money(holding.lastPrice)}</p>
                {duplicateTrades > 0 && <p className="text-sm text-amber-700 dark:text-amber-400">{duplicateTrades} trade(s) already saved — will be blocked.</p>}
                {!fresh && <p className="text-sm text-amber-700 dark:text-amber-400">Already imported. Duplicate blocked.</p>}
                {holding.warning && <p className="text-sm text-destructive">{holding.warning}</p>}
              </div>
              <Select value={angelKinds[holding.key] || holding.kind}
                onValueChange={v => setAngelKinds(prev => ({ ...prev, [holding.key]: v as AngelAssetKind }))}>
                <SelectTrigger className="h-11 w-24 shrink-0" aria-label={`Type for ${holding.scrip}`}><SelectValue /></SelectTrigger>
                <SelectContent><SelectItem value="equity">Equity</SelectItem><SelectItem value="etf">ETF</SelectItem></SelectContent>
              </Select>
            </div>
          </div>;
        })}
        <button type="button" onClick={() => { setAngelPreview(null); setError(''); }}
          className="min-h-11 rounded-lg border px-3 text-sm font-medium">Cancel import — enter manually</button>
      </div>}
      {!angelPreview && (kind === 'rd' ? <>
        <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-3 sm:grid-cols-[repeat(2,minmax(0,1fr))]">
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
        {(() => {
          const events = editing ? data.investmentAssetEvents.filter(item => item.investment_id === editing.id) : [];
          const complexHolding = Boolean(editing && (events.filter(item => item.event_type === 'opening' || item.event_type === 'purchase').length > 1
            || events.some(item => item.event_type === 'sale')));
          const totalInvestment = (num(quantity) || 0) * (num(buyPrice) || 0) + (num(charges) || 0);
          const currentMarketValue = (num(quantity) || 0) * (num(currentPrice) || num(buyPrice) || 0);
          const unrealized = currentMarketValue - totalInvestment;
          const detailRows: [string, string][] = [
            [kind === 'etf' ? 'ETF Name' : 'Stock Name', name || '—'],
            [kind === 'etf' ? 'ETF Symbol' : 'Stock Symbol', symbol || '—'],
            ['Exchange', exchange === 'NSE/BSE' ? 'NSE / BSE' : exchange],
            ['Quantity', quantity || '—'],
            ['Buy Price', num(buyPrice) > 0 ? money(num(buyPrice)) : '—'],
            ['Total Investment', totalInvestment > 0 ? money(totalInvestment) : '—'],
            ['Buy Date', date || '—'],
            ['Current Market Price', `${num(currentPrice) > 0 || num(buyPrice) > 0 ? money(num(currentPrice) || num(buyPrice)) : '—'} (${priceSource === 'live' ? 'Live delayed' : 'Manual'})`],
            ['Current Market Value', currentMarketValue > 0 ? money(currentMarketValue) : '—'],
            ['Unrealized P&L', totalInvestment > 0 ? `${unrealized >= 0 ? '+' : '−'}${money(Math.abs(unrealized))}` : '—'],
            ['Brokerage & Charges', money(num(charges) || 0)],
            ['Demat Broker', broker || '—'],
            ['Portfolio', portfolio || (kind === 'etf' ? 'Indian ETF' : 'Indian Equity')],
          ];
          return <>
        <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-3 sm:grid-cols-[repeat(2,minmax(0,1fr))]">
          {field('eq-name', kind === 'etf' ? 'ETF Name' : 'Stock Name', name, setName, { placeholder: 'YES BANK' })}
          {field('eq-symbol', kind === 'etf' ? 'ETF Symbol' : 'Stock Symbol', symbol, v => setSymbol(v.toUpperCase()), { placeholder: 'YESBANK' })}
          <div className="min-w-0 max-w-full space-y-2"><Label>Exchange</Label>
            <Select value={exchange} onValueChange={setExchange}><SelectTrigger className="h-12"><SelectValue /></SelectTrigger>
              <SelectContent><SelectItem value="NSE">NSE</SelectItem><SelectItem value="BSE">BSE</SelectItem><SelectItem value="NSE/BSE">NSE / BSE</SelectItem></SelectContent>
            </Select></div>
          {field('eq-quantity', 'Quantity', quantity, setQuantity, { type: 'number', min: '0', step: 'any', inputMode: 'decimal', readOnly: complexHolding })}
          {field('eq-buy', 'Buy Price (₹)', buyPrice, setBuyPrice, { type: 'number', min: '0', step: '0.01', inputMode: 'decimal', readOnly: complexHolding })}
          <div className="min-w-0 space-y-2"><Label>Total Investment</Label>
            <Input className="h-12 text-base" value={totalInvestment > 0 ? money(totalInvestment) : '—'} readOnly aria-label="Total Investment" /></div>
          {field('eq-date', 'Buy Date', date, setDate, { type: 'date', max: today(), readOnly: complexHolding })}
          <div className="min-w-0 space-y-2"><Label>Current Market Price</Label>
            <div className="flex min-w-0 gap-2">
              <Input id="eq-current" className="h-12 min-w-0 text-base" type="number" min="0" step="0.01" inputMode="decimal"
                value={currentPrice} onChange={e => { setCurrentPrice(e.target.value); setPriceSource('manual'); setLiveNote(''); }} />
              <Select value={priceSource} onValueChange={v => setPriceSource(v as 'live' | 'manual')}>
                <SelectTrigger className="h-12 w-28 shrink-0" aria-label="Current Market Price source"><SelectValue /></SelectTrigger>
                <SelectContent><SelectItem value="live">Live</SelectItem><SelectItem value="manual">Manual</SelectItem></SelectContent>
              </Select>
            </div>
            {priceSource === 'live' && <button type="button" onClick={() => void fetchLivePrice()} disabled={fetchingLive}
              className="min-h-11 rounded-lg border px-3 text-sm font-medium disabled:opacity-60">
              {fetchingLive ? 'Fetching live price…' : 'Fetch Live Price'}
            </button>}
            {liveNote && <p className="text-xs text-muted-foreground">{liveNote}</p>}
          </div>
          <div className="min-w-0 space-y-2"><Label>Current Market Value</Label>
            <Input className="h-12 text-base" value={currentMarketValue > 0 ? money(currentMarketValue) : '—'} readOnly aria-label="Current Market Value" /></div>
          <div className="min-w-0 space-y-2"><Label>Unrealized P&amp;L</Label>
            <Input className="h-12 text-base" value={totalInvestment > 0 ? `${unrealized >= 0 ? '+' : '−'}${money(Math.abs(unrealized))}` : '—'} readOnly aria-label="Unrealized P&L" /></div>
          {field('eq-charges', 'Brokerage & Charges (₹)', charges, setCharges, { type: 'number', min: '0', step: '0.01', inputMode: 'decimal', readOnly: complexHolding })}
          {field('eq-broker', 'Demat Broker', broker, setBroker, { placeholder: 'Angel One' })}
          {field('eq-portfolio', 'Portfolio', portfolio, setPortfolio, { placeholder: kind === 'etf' ? 'Indian ETF' : 'Indian Equity' })}
        </div>
        {complexHolding && <p className="text-sm text-muted-foreground">Quantity, Buy Price, Buy Date and charges are totals from multiple transactions. Edit individual buys/sales in Transaction History.</p>}
        <div className="overflow-hidden rounded-xl border" aria-label={`${kindLabel} details`}>
          {detailRows.map(([label, value]) => (
            <div key={label} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-3 border-b px-3 py-2.5 text-sm last:border-b-0">
              <span className="text-muted-foreground">{label}</span>
              <span className="min-w-0 break-words text-right font-medium tabular-nums">{value}</span>
            </div>
          ))}
        </div>
          </>;
        })()}
      </>)}
      {!angelPreview && !editing && <label className="flex items-start gap-2 text-sm">
        <Checkbox checked={oldHolding} onCheckedChange={v => setOldHolding(v === true)} />
        <span>Old / existing holding — do not deduct today’s bank balance again</span>
      </label>}
      {kind === 'rd' && !editing && <label className="flex items-start gap-2 text-sm">
        <Checkbox checked={reminder} onCheckedChange={v => setReminder(v === true)} />
        <span>Monthly installment reminder</span>
      </label>}
      {!angelPreview && <AccountPicker id="rd-eq-account" accounts={data.accounts} value={accountId} onChange={setAccountId}
        label={oldHolding && !editing ? 'Paid from account (for future payments)' : 'Paid from account'} required={!oldHolding && !editing} showWhenEmpty entryDate={date} />}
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
    <div className="min-w-0 max-w-full space-y-4">
      <div className="min-w-0 max-w-full space-y-2"><Label htmlFor="rd-action-date">Date</Label>
        <Input id="rd-action-date" className="h-12" type="date" max={today()} value={date} onChange={e => setDate(e.target.value)} /></div>
      <div className="min-w-0 max-w-full space-y-2"><Label htmlFor="rd-action-amount">{mode === 'close' ? 'Amount received (₹)' : 'Amount (₹)'}</Label>
        <Input id="rd-action-amount" className="h-12 text-base" type="number" min="0" step="0.01" inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value)} /></div>
      {mode === 'close' && <p className="text-sm text-muted-foreground">Paid principal {money(investment.invested)} · Interest/profit {money((num(amount) || 0) - investment.invested)}</p>}
      <AccountPicker id="rd-action-account" accounts={data.accounts} value={accountId} onChange={setAccountId}
        label={mode === 'installment' ? 'Paid from account' : 'Received in account'} required showWhenEmpty entryDate={date} />
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    </div>
  </FormDialog>;
}
