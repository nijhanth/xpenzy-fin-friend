import { useMemo, useRef, useState } from 'react';
import { ArrowDownLeft, ArrowUpRight, BellRing, CalendarClock, CircleCheck, HandCoins, History, Pencil, Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Switch } from '@/components/ui/switch';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { AccountPicker } from '@/components/forms/AccountPicker';
import { useFinancial } from '@/contexts/FinancialContext';
import { useToast } from '@/hooks/use-toast';
import { lendBorrowService } from '@/lib/database';
import { getDefaultAccountId } from '@/lib/financialAccounts';
import { formatDisplayDate } from '@/lib/dateFormat';
import { useCardGradient } from '@/lib/cardColors';
import type { LendBorrowEntry } from '@/types/financial';

const inr=(n:number)=>`₹${n.toLocaleString('en-IN',{maximumFractionDigits:2})}`;
const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata'}).format(new Date());
const newId=()=>crypto.randomUUID();

export const LendBorrow=({initialDirection}:{initialDirection?:'lend'|'borrow'})=>{
  const {data,refreshLendBorrow}=useFinancial(); const {toast}=useToast();
  const cardGradient=useCardGradient('lendborrow');
  // Deleted cards disappear immediately, without waiting for refresh/reopen.
  const [removedIds,setRemovedIds]=useState<Set<string>>(new Set());
  const [removedPaymentIds,setRemovedPaymentIds]=useState<Set<string>>(new Set());
  const entries=(data.lendBorrowEntries||[]).filter(e=>!removedIds.has(e.id));
  const payments=(data.lendBorrowPayments||[]).filter(p=>!removedPaymentIds.has(p.id)&&!removedIds.has(p.entry_id));
  const [filter,setFilter]=useState<'all'|'lend'|'borrow'|'settled'>('all');
  const [formOpen,setFormOpen]=useState(Boolean(initialDirection));
  const [editing,setEditing]=useState<LendBorrowEntry|null>(null);
  const [paying,setPaying]=useState<LendBorrowEntry|null>(null);
  const [history,setHistory]=useState<LendBorrowEntry|null>(null);
  const [busy,setBusy]=useState(false);
  const opRef=useRef(newId());
  const defaultAccount=getDefaultAccountId(data.accounts)||data.accounts.find(a=>a.isActive)?.id||'';
  const [form,setForm]=useState({direction:initialDirection||'lend',person_name:'',principal:'',account_id:defaultAccount,entry_date:today(),due_date:'',note:'',reminder_enabled:true});
  const [pay,setPay]=useState({amount:'',account_id:defaultAccount,payment_date:today(),note:''});
  const paidBy=useMemo(()=>{const m=new Map<string,number>();payments.forEach(p=>m.set(p.entry_id,(m.get(p.entry_id)||0)+Number(p.amount)));return m;},[payments]);
  const outstanding=(e:LendBorrowEntry)=>Math.max(0,Number(e.principal)-(paidBy.get(e.id)||0));
  const receivable=entries.filter(e=>e.direction==='lend').reduce((s,e)=>s+outstanding(e),0);
  const payable=entries.filter(e=>e.direction==='borrow').reduce((s,e)=>s+outstanding(e),0);
  const pendingCount=entries.filter(e=>outstanding(e)>0).length;
  const overdueEntries=entries.filter(e=>outstanding(e)>0&&e.due_date&&e.due_date<today());
  const shown=entries.filter(e=>filter==='all'?outstanding(e)>0:filter==='settled'?outstanding(e)<=0:e.direction===filter&&outstanding(e)>0)
    .sort((a,b)=>(a.due_date||'9999').localeCompare(b.due_date||'9999'));
  const counts={all:pendingCount,lend:entries.filter(e=>e.direction==='lend'&&outstanding(e)>0).length,borrow:entries.filter(e=>e.direction==='borrow'&&outstanding(e)>0).length,settled:entries.filter(e=>outstanding(e)<=0).length};
  const openAdd=(direction:'lend'|'borrow')=>{setEditing(null);opRef.current=newId();setForm({direction,person_name:'',principal:'',account_id:defaultAccount,entry_date:today(),due_date:'',note:'',reminder_enabled:true});setFormOpen(true);};
  const openEdit=(e:LendBorrowEntry)=>{setEditing(e);opRef.current=newId();setForm({direction:e.direction,person_name:e.person_name,principal:String(e.principal),account_id:e.account_id,entry_date:e.entry_date,due_date:e.due_date||'',note:e.note||'',reminder_enabled:e.reminder_enabled});setFormOpen(true);};
  const run=async(fn:()=>Promise<void>,title:string)=>{setBusy(true);try{await fn();await refreshLendBorrow();toast({title});return true;}catch(e:any){toast({variant:'destructive',title:'Could not save',description:e?.message||'Try again.'});return false;}finally{setBusy(false);}};
  const save=async()=>{if(!form.person_name.trim()||!(Number(form.principal)>0)||!form.account_id){toast({variant:'destructive',title:'Enter person, amount and account'});return;}
    if(await run(()=>lendBorrowService.save(opRef.current,editing?.id||null,{...form,principal:Number(form.principal)}).then(()=>{}),editing?'Updated':form.direction==='lend'?'Money lent saved':'Money borrowed saved'))setFormOpen(false);};
  const settle=async()=>{if(!paying)return;if(!(Number(pay.amount)>0)||!pay.account_id){toast({variant:'destructive',title:'Enter amount and account'});return;}
    if(await run(()=>lendBorrowService.recordPayment(opRef.current,paying.id,{...pay,amount:Number(pay.amount)}).then(()=>{}),paying.direction==='lend'?'Received saved':'Paid back saved'))setPaying(null);};
  const remove=async(e:LendBorrowEntry)=>{if(!confirm(`Delete ${e.person_name}? Account balance and history will be reversed.`))return;
    if(await run(()=>lendBorrowService.remove(newId(),e.id),'Deleted'))setRemovedIds(prev=>new Set(prev).add(e.id));};
  const accountName=(id:string)=>data.accounts.find(a=>a.id===id)?.name||'Account';
  return <div className="mx-auto w-full max-w-6xl space-y-3 px-4 pb-40 pt-4 sm:px-6 md:pb-8">
    <section className="relative overflow-hidden rounded-[24px] p-4 text-white shadow-lg sm:p-5" style={cardGradient} aria-label="Lend and borrow summary">
      <div className="pointer-events-none absolute -right-10 -top-14 h-40 w-40 rounded-full bg-white/10 blur-2xl" aria-hidden />
      <div className="relative flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="flex items-center gap-2 text-xl font-bold tracking-tight sm:text-2xl"><HandCoins className="h-6 w-6 shrink-0"/>Lend & Borrow</h1>
          <p className="mt-0.5 text-[13px] text-white/70">{pendingCount} pending{overdueEntries.length?` · ${overdueEntries.length} overdue`:''} · Not expense or income</p>
        </div>
        <span className="shrink-0 rounded-full bg-white/15 px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-white/85">Net {inr(receivable-payable)}</span>
      </div>
      <div className="relative mt-4 grid grid-cols-2 gap-2">
        <div className="min-w-0 rounded-2xl border border-white/15 bg-white/10 p-3 backdrop-blur-sm">
          <p className="flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wider text-white/65"><ArrowUpRight className="h-3.5 w-3.5"/>To receive</p>
          <p className="mt-1 truncate text-[22px] font-extrabold leading-tight tabular-nums">{inr(receivable)}</p>
        </div>
        <div className="min-w-0 rounded-2xl border border-white/15 bg-white/10 p-3 backdrop-blur-sm">
          <p className="flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wider text-white/65"><ArrowDownLeft className="h-3.5 w-3.5"/>To pay</p>
          <p className="mt-1 truncate text-[22px] font-extrabold leading-tight tabular-nums">{inr(payable)}</p>
        </div>
      </div>
      <div className="relative mt-3 grid grid-cols-2 gap-2">
        <Button data-tour="add-lend" onClick={()=>openAdd('lend')} className="h-11 rounded-full bg-white font-semibold text-slate-900 hover:bg-white/90"><Plus className="mr-1 h-4 w-4"/>Lend money</Button>
        <Button data-tour="add-borrow" onClick={()=>openAdd('borrow')} className="h-11 rounded-full border border-white/30 bg-white/10 font-semibold text-white hover:bg-white/20"><Plus className="mr-1 h-4 w-4"/>Borrow money</Button>
      </div>
    </section>

    {overdueEntries.length>0&&<div className="flex min-h-11 items-center gap-3 rounded-2xl border-2 border-rose-500/40 bg-rose-500/[0.06] px-4 py-3">
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-rose-600 text-white"><CalendarClock className="h-5 w-5" aria-hidden/></span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-bold">{overdueEntries.length} return{overdueEntries.length===1?'':'s'} overdue</span>
        <span className="block truncate text-xs text-muted-foreground">{overdueEntries.slice(0,3).map(e=>`${e.person_name} · ${inr(outstanding(e))}`).join('  ·  ')}</span>
      </span>
    </div>}

    <div className="scrollbar-hide flex max-w-full snap-x gap-1 overflow-x-auto rounded-xl bg-muted/60 p-1" role="tablist" aria-label="Filter lend and borrow">
      {(['all','lend','borrow','settled'] as const).map(f=><button key={f} type="button" role="tab" aria-selected={filter===f} onClick={()=>setFilter(f)}
        className={`min-h-11 flex-1 shrink-0 snap-start rounded-lg px-3 py-2 text-xs font-medium transition-colors sm:text-sm ${filter===f?'bg-background text-foreground shadow-sm':'text-muted-foreground hover:text-foreground'}`}>
        {f==='all'?'Pending':f==='lend'?'Lent':f==='borrow'?'Borrowed':'Settled'}<span className="ml-1.5 text-[10px] opacity-70">{counts[f]}</span>
      </button>)}
    </div>

    {!shown.length&&<div className="rounded-[24px] border border-border/80 bg-card p-8 text-center shadow-[0_18px_45px_-28px_rgba(0,0,0,0.45)]">
      <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-500/10 text-emerald-600"><HandCoins className="h-6 w-6"/></span>
      <p className="mt-3 text-sm font-semibold">No entries here</p>
      <p className="mt-1 text-xs text-muted-foreground">Lend or borrow money and it will show here with the return date.</p>
    </div>}

    <div className="grid gap-3 lg:grid-cols-2">
    {shown.map(e=>{const out=outstanding(e),paid=paidBy.get(e.id)||0,overdue=out>0&&e.due_date&&e.due_date<today(),pct=Number(e.principal)>0?Math.min(100,paid/Number(e.principal)*100):0;
      return <article key={e.id} className="min-w-0 overflow-hidden rounded-[24px] border border-border/80 bg-card p-4 shadow-[0_18px_45px_-28px_rgba(0,0,0,0.45)]">
        <div className="flex items-start gap-3">
          <span className={`relative flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl text-base font-extrabold ${e.direction==='lend'?'bg-emerald-500/12 text-emerald-600 dark:text-emerald-400':'bg-amber-500/15 text-amber-600 dark:text-amber-400'}`}>
            {e.person_name.trim().charAt(0).toUpperCase()||'?'}
            <span className={`absolute -bottom-1 -right-1 flex h-5 w-5 items-center justify-center rounded-full border-2 border-card text-white ${e.direction==='lend'?'bg-emerald-600':'bg-amber-500'}`}>
              {e.direction==='lend'?<ArrowUpRight className="h-3 w-3"/>:<ArrowDownLeft className="h-3 w-3"/>}
            </span>
          </span>
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-base font-bold leading-tight">{e.person_name}</h2>
            <p className="mt-0.5 truncate text-xs text-muted-foreground">{e.direction==='lend'?'You gave':'You took'} {inr(Number(e.principal))} · {accountName(e.account_id)} · {formatDisplayDate(e.entry_date)}</p>
            {e.due_date&&out>0&&<p className={`mt-1.5 inline-flex max-w-full items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ${overdue?'bg-rose-500/10 text-rose-600 dark:text-rose-400':'bg-muted text-muted-foreground'}`}>
              <CalendarClock className="h-3.5 w-3.5 shrink-0"/><span className="truncate">{overdue?'Overdue · ':''}Return {formatDisplayDate(e.due_date)}{e.reminder_enabled?' · Reminder on':''}</span></p>}
            {out<=0&&<p className="mt-1.5 inline-flex items-center gap-1 rounded-full bg-emerald-500/10 px-2 py-0.5 text-[11px] font-semibold text-emerald-600 dark:text-emerald-400"><CircleCheck className="h-3.5 w-3.5"/>Settled</p>}
            {e.note&&<p className="mt-1 line-clamp-2 text-xs text-muted-foreground">{e.note}</p>}
          </div>
          <div className="shrink-0 text-right">
            <p className="text-lg font-extrabold leading-tight tabular-nums">{inr(out)}</p>
            <p className="text-[11px] text-muted-foreground">{out>0?'pending':'settled'}{paid>0?` · ${inr(paid)} done`:''}</p>
          </div>
        </div>
        {paid>0&&<div className="mt-3 h-1.5 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-gradient-to-r from-emerald-400 to-teal-600 transition-all duration-700" style={{width:`${pct}%`}}/></div>}
        <div className="mt-3 grid grid-cols-4 gap-1.5">
          {out>0
            ?<Button size="sm" className="col-span-1 h-10 min-w-0 rounded-xl px-1 text-xs font-semibold" onClick={()=>{opRef.current=newId();setPay({amount:String(out),account_id:e.account_id,payment_date:today(),note:''});setPaying(e);}}>{e.direction==='lend'?'Received':'Paid back'}</Button>
            :<span className="col-span-1"/>}
          <Button size="sm" variant="outline" className="h-10 min-w-0 rounded-xl px-1 text-xs" onClick={()=>setHistory(e)}><History className="h-3.5 w-3.5 shrink-0"/>History</Button>
          <Button size="sm" variant="outline" className="h-10 min-w-0 rounded-xl px-1 text-xs" onClick={()=>openEdit(e)}><Pencil className="h-3.5 w-3.5 shrink-0"/>Edit</Button>
          <Button size="sm" variant="ghost" className="h-10 min-w-0 rounded-xl px-1 text-xs text-destructive hover:text-destructive" disabled={busy} onClick={()=>remove(e)}><Trash2 className="h-3.5 w-3.5 shrink-0"/>Delete</Button>
        </div>
      </article>;})}
    </div>

    <Dialog open={formOpen} onOpenChange={setFormOpen}><DialogContent className="max-h-[92dvh] overflow-y-auto rounded-[24px]">
      <DialogHeader><DialogTitle>{editing?'Edit':form.direction==='lend'?'Lend money':'Borrow money'}</DialogTitle></DialogHeader>
      <div className="space-y-3">
        {!editing&&<div className="grid grid-cols-2 gap-1 rounded-xl bg-muted/60 p-1">
          {(['lend','borrow'] as const).map(d=><button key={d} type="button" onClick={()=>setForm({...form,direction:d})}
            className={`min-h-11 rounded-lg px-3 py-2 text-sm font-semibold transition-colors ${form.direction===d?'bg-background text-foreground shadow-sm':'text-muted-foreground'}`}>{d==='lend'?'Lend':'Borrow'}</button>)}
        </div>}
        <label className="block text-sm font-medium">Person name<Input className="mt-1 h-11" value={form.person_name} onChange={e=>setForm({...form,person_name:e.target.value})} placeholder="Friend name"/></label>
        <label className="block text-sm font-medium">Amount<Input className="mt-1 h-11" inputMode="decimal" type="number" min="0" step="0.01" value={form.principal} onChange={e=>setForm({...form,principal:e.target.value})} placeholder="5000"/></label>
        <AccountPicker id="lend-account" required accounts={data.accounts} value={form.account_id} entryDate={form.entry_date} onChange={v=>setForm({...form,account_id:v||''})}/>
        <div className="grid grid-cols-2 gap-2">
          <label className="min-w-0 text-sm font-medium">Date<Input className="mt-1 h-11 min-w-0" type="date" value={form.entry_date} onChange={e=>setForm({...form,entry_date:e.target.value})}/></label>
          <label className="min-w-0 text-sm font-medium">Return date<Input className="mt-1 h-11 min-w-0" type="date" value={form.due_date} onChange={e=>setForm({...form,due_date:e.target.value})}/></label>
        </div>
        <label className="block text-sm font-medium">Note<Textarea className="mt-1" value={form.note} onChange={e=>setForm({...form,note:e.target.value})} placeholder="Emergency, optional"/></label>
        <label className="flex items-center justify-between gap-3 rounded-2xl border p-3 text-sm font-medium"><span className="flex items-center gap-2"><BellRing className="h-4 w-4 shrink-0"/>Reminder on return date</span><Switch checked={form.reminder_enabled} onCheckedChange={v=>setForm({...form,reminder_enabled:v})}/></label>
        <p className="text-xs text-muted-foreground">{form.direction==='lend'?'Account will reduce. Pending amount stays in net worth as To receive.':'Account will increase. Pending amount reduces net worth as To pay.'}</p>
      </div>
      <DialogFooter className="grid grid-cols-2 gap-2"><Button variant="outline" className="h-11 rounded-full" onClick={()=>setFormOpen(false)}>Cancel</Button><Button className="h-11 rounded-full" disabled={busy} onClick={save}>{busy?'Saving…':'Save'}</Button></DialogFooter>
    </DialogContent></Dialog>

    <Dialog open={Boolean(paying)} onOpenChange={v=>!v&&setPaying(null)}><DialogContent className="rounded-[24px]">
      <DialogHeader><DialogTitle>{paying?.direction==='lend'?'Money received':'Money paid back'} · {paying?.person_name}</DialogTitle></DialogHeader>
      <div className="space-y-3">
        <label className="block text-sm font-medium">Amount<Input className="mt-1 h-11" type="number" inputMode="decimal" min="0" step="0.01" value={pay.amount} onChange={e=>setPay({...pay,amount:e.target.value})}/></label>
        <AccountPicker id="settle-account" required accounts={data.accounts} value={pay.account_id} entryDate={pay.payment_date} onChange={v=>setPay({...pay,account_id:v||''})}/>
        <label className="block text-sm font-medium">Date<Input className="mt-1 h-11" type="date" value={pay.payment_date} onChange={e=>setPay({...pay,payment_date:e.target.value})}/></label>
        <label className="block text-sm font-medium">Note<Textarea className="mt-1" value={pay.note} onChange={e=>setPay({...pay,note:e.target.value})}/></label>
        <p className="text-xs text-muted-foreground">Partial amount is allowed. This is not income/expense.</p>
      </div>
      <DialogFooter className="grid grid-cols-2 gap-2"><Button variant="outline" className="h-11 rounded-full" onClick={()=>setPaying(null)}>Cancel</Button><Button className="h-11 rounded-full" disabled={busy} onClick={settle}>Save</Button></DialogFooter>
    </DialogContent></Dialog>

    <Dialog open={Boolean(history)} onOpenChange={v=>!v&&setHistory(null)}><DialogContent className="max-h-[92dvh] overflow-y-auto rounded-[24px]">
      <DialogHeader><DialogTitle>History · {history?.person_name}</DialogTitle></DialogHeader>
      <div className="space-y-2">
        {history&&<div className="rounded-2xl border bg-muted/40 p-3 text-sm"><b>{history.direction==='lend'?'Lent':'Borrowed'} {inr(Number(history.principal))}</b><p className="text-xs text-muted-foreground">{formatDisplayDate(history.entry_date)} · {accountName(history.account_id)}</p></div>}
        {payments.filter(p=>p.entry_id===history?.id).map(p=><div key={p.id} className="flex items-center gap-2 rounded-2xl border p-3 text-sm"><div className="min-w-0 flex-1"><b>{history?.direction==='lend'?'Received':'Paid back'} {inr(Number(p.amount))}</b><p className="truncate text-xs text-muted-foreground">{formatDisplayDate(p.payment_date)} · {accountName(p.account_id)}{p.note?` · ${p.note}`:''}</p></div>
          <Button size="icon" variant="ghost" className="shrink-0 text-destructive" aria-label="Delete history" onClick={async()=>{if(confirm('Delete this history? Balance will reverse.')&&await run(()=>lendBorrowService.removePayment(newId(),p.id),'History deleted'))setRemovedPaymentIds(prev=>new Set(prev).add(p.id));}}><Trash2/></Button></div>)}
        {history&&!payments.some(p=>p.entry_id===history.id)&&<p className="text-sm text-muted-foreground">No received/paid history yet.</p>}
      </div>
    </DialogContent></Dialog>
  </div>;
};
