import { useMemo, useRef, useState } from 'react';
import { ArrowDownLeft, ArrowUpRight, BellRing, CalendarClock, HandCoins, History, Pencil, Plus, Trash2 } from 'lucide-react';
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
import type { LendBorrowEntry } from '@/types/financial';

const inr=(n:number)=>`₹${n.toLocaleString('en-IN',{maximumFractionDigits:2})}`;
const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata'}).format(new Date());
const newId=()=>crypto.randomUUID();

export const LendBorrow=({initialDirection}:{initialDirection?:'lend'|'borrow'})=>{
  const {data,refreshLendBorrow}=useFinancial(); const {toast}=useToast();
  const entries=data.lendBorrowEntries||[]; const payments=data.lendBorrowPayments||[];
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
  const shown=entries.filter(e=>filter==='all'?outstanding(e)>0:filter==='settled'?outstanding(e)<=0:e.direction===filter&&outstanding(e)>0)
    .sort((a,b)=>(a.due_date||'9999').localeCompare(b.due_date||'9999'));
  const openAdd=(direction:'lend'|'borrow')=>{setEditing(null);opRef.current=newId();setForm({direction,person_name:'',principal:'',account_id:defaultAccount,entry_date:today(),due_date:'',note:'',reminder_enabled:true});setFormOpen(true);};
  const openEdit=(e:LendBorrowEntry)=>{setEditing(e);opRef.current=newId();setForm({direction:e.direction,person_name:e.person_name,principal:String(e.principal),account_id:e.account_id,entry_date:e.entry_date,due_date:e.due_date||'',note:e.note||'',reminder_enabled:e.reminder_enabled});setFormOpen(true);};
  const run=async(fn:()=>Promise<void>,title:string)=>{setBusy(true);try{await fn();await refreshLendBorrow();toast({title});return true;}catch(e:any){toast({variant:'destructive',title:'Could not save',description:e?.message||'Try again.'});return false;}finally{setBusy(false);}};
  const save=async()=>{if(!form.person_name.trim()||!(Number(form.principal)>0)||!form.account_id){toast({variant:'destructive',title:'Enter person, amount and account'});return;}
    if(await run(()=>lendBorrowService.save(opRef.current,editing?.id||null,{...form,principal:Number(form.principal)}).then(()=>{}),editing?'Updated':form.direction==='lend'?'Money lent saved':'Money borrowed saved'))setFormOpen(false);};
  const settle=async()=>{if(!paying)return;if(!(Number(pay.amount)>0)||!pay.account_id){toast({variant:'destructive',title:'Enter amount and account'});return;}
    if(await run(()=>lendBorrowService.recordPayment(opRef.current,paying.id,{...pay,amount:Number(pay.amount)}).then(()=>{}),paying.direction==='lend'?'Received saved':'Paid back saved'))setPaying(null);};
  const remove=async(e:LendBorrowEntry)=>{if(!confirm(`Delete ${e.person_name}? Account balance and history will be reversed.`))return;await run(()=>lendBorrowService.remove(newId(),e.id),'Deleted');};
  const accountName=(id:string)=>data.accounts.find(a=>a.id===id)?.name||'Account';
  return <div className="mx-auto min-h-screen max-w-5xl space-y-3 bg-background px-4 pb-40 pt-3 sm:px-6 md:pb-8">
    <div className="rounded-[24px] bg-gradient-to-br from-emerald-700 to-teal-900 p-4 text-white shadow-lg">
      <h1 className="flex items-center gap-2 text-xl font-bold"><HandCoins/>Lend & Borrow</h1>
      <p className="mt-1 text-xs text-white/75">Not expense or income. Account balance changes, budget does not.</p>
      <div className="mt-4 grid grid-cols-2 gap-2">
        <div className="rounded-2xl bg-white/10 p-3"><p className="text-xs text-white/70">To receive</p><p className="text-xl font-extrabold">{inr(receivable)}</p></div>
        <div className="rounded-2xl bg-white/10 p-3"><p className="text-xs text-white/70">To pay</p><p className="text-xl font-extrabold">{inr(payable)}</p></div>
      </div>
      <div className="mt-3 grid grid-cols-2 gap-2">
        <Button data-tour="add-lend" onClick={()=>openAdd('lend')} className="bg-white text-emerald-800 hover:bg-white/90"><ArrowUpRight/>Lend money</Button>
        <Button data-tour="add-borrow" onClick={()=>openAdd('borrow')} variant="secondary"><ArrowDownLeft/>Borrow money</Button>
      </div>
    </div>
    <div className="flex gap-2 overflow-x-auto pb-1">{(['all','lend','borrow','settled'] as const).map(f=><Button key={f} size="sm" variant={filter===f?'default':'outline'} onClick={()=>setFilter(f)}>{f==='all'?'Pending':f==='lend'?'Lent':f==='borrow'?'Borrowed':'Settled'}</Button>)}</div>
    {!shown.length&&<div className="rounded-2xl border bg-card p-6 text-center text-sm text-muted-foreground">No entries here.</div>}
    {shown.map(e=>{const out=outstanding(e),paid=paidBy.get(e.id)||0,overdue=out>0&&e.due_date&&e.due_date<today();
      return <article key={e.id} className="rounded-2xl border bg-card p-4 shadow-sm">
        <div className="flex items-start gap-3">
          <span className={`rounded-full p-2 ${e.direction==='lend'?'bg-emerald-100 text-emerald-700':'bg-amber-100 text-amber-700'}`}>{e.direction==='lend'?<ArrowUpRight/>:<ArrowDownLeft/>}</span>
          <div className="min-w-0 flex-1"><h2 className="truncate font-bold">{e.person_name}</h2>
            <p className="text-xs text-muted-foreground">{e.direction==='lend'?'You gave':'You took'} {inr(Number(e.principal))} · {accountName(e.account_id)} · {formatDisplayDate(e.entry_date)}</p>
            {e.due_date&&<p className={`mt-1 flex items-center gap-1 text-xs font-semibold ${overdue?'text-destructive':'text-muted-foreground'}`}><CalendarClock className="h-3.5 w-3.5"/>{overdue?'Overdue · ':''}Return {formatDisplayDate(e.due_date)}{e.reminder_enabled&&out>0?' · Reminder on':''}</p>}
            {e.note&&<p className="mt-1 text-xs text-muted-foreground">{e.note}</p>}
          </div>
          <div className="text-right"><p className="font-extrabold">{inr(out)}</p><p className="text-[11px] text-muted-foreground">{out>0?'pending':'settled'}{paid>0?` · ${inr(paid)} done`:''}</p></div>
        </div>
        {paid>0&&<div className="mt-3 h-2 overflow-hidden rounded-full bg-muted"><div className="h-full bg-primary" style={{width:`${Math.min(100,paid/Number(e.principal)*100)}%`}}/></div>}
        <div className="mt-3 flex flex-wrap gap-2">
          {out>0&&<Button size="sm" onClick={()=>{opRef.current=newId();setPay({amount:String(out),account_id:e.account_id,payment_date:today(),note:''});setPaying(e);}}>{e.direction==='lend'?'Received':'Paid back'}</Button>}
          <Button size="sm" variant="outline" onClick={()=>setHistory(e)}><History/>History</Button>
          <Button size="sm" variant="outline" onClick={()=>openEdit(e)}><Pencil/>Edit</Button>
          <Button size="sm" variant="ghost" className="text-destructive" onClick={()=>remove(e)}><Trash2/>Delete</Button>
        </div>
      </article>;})}

    <Dialog open={formOpen} onOpenChange={setFormOpen}><DialogContent className="max-h-[92dvh] overflow-y-auto">
      <DialogHeader><DialogTitle>{editing?'Edit':form.direction==='lend'?'Lend money':'Borrow money'}</DialogTitle></DialogHeader>
      <div className="space-y-3">
        {!editing&&<div className="grid grid-cols-2 gap-2"><Button variant={form.direction==='lend'?'default':'outline'} onClick={()=>setForm({...form,direction:'lend'})}>Lend</Button><Button variant={form.direction==='borrow'?'default':'outline'} onClick={()=>setForm({...form,direction:'borrow'})}>Borrow</Button></div>}
        <label className="block text-sm font-medium">Person name<Input value={form.person_name} onChange={e=>setForm({...form,person_name:e.target.value})} placeholder="Friend name"/></label>
        <label className="block text-sm font-medium">Amount<Input inputMode="decimal" type="number" min="0" step="0.01" value={form.principal} onChange={e=>setForm({...form,principal:e.target.value})} placeholder="5000"/></label>
        <AccountPicker id="lend-account" required accounts={data.accounts} value={form.account_id} entryDate={form.entry_date} onChange={v=>setForm({...form,account_id:v||''})}/>
        <div className="grid grid-cols-2 gap-2">
          <label className="text-sm font-medium">Date<Input type="date" value={form.entry_date} onChange={e=>setForm({...form,entry_date:e.target.value})}/></label>
          <label className="text-sm font-medium">Return date<Input type="date" value={form.due_date} onChange={e=>setForm({...form,due_date:e.target.value})}/></label>
        </div>
        <label className="block text-sm font-medium">Note<Textarea value={form.note} onChange={e=>setForm({...form,note:e.target.value})} placeholder="Emergency, optional"/></label>
        <label className="flex items-center justify-between rounded-xl border p-3 text-sm font-medium"><span className="flex gap-2"><BellRing className="h-4 w-4"/>Reminder on return date</span><Switch checked={form.reminder_enabled} onCheckedChange={v=>setForm({...form,reminder_enabled:v})}/></label>
        <p className="text-xs text-muted-foreground">{form.direction==='lend'?'Account will reduce. Pending amount stays in net worth as To receive.':'Account will increase. Pending amount reduces net worth as To pay.'}</p>
      </div>
      <DialogFooter><Button variant="outline" onClick={()=>setFormOpen(false)}>Cancel</Button><Button disabled={busy} onClick={save}>{busy?'Saving…':'Save'}</Button></DialogFooter>
    </DialogContent></Dialog>

    <Dialog open={Boolean(paying)} onOpenChange={v=>!v&&setPaying(null)}><DialogContent>
      <DialogHeader><DialogTitle>{paying?.direction==='lend'?'Money received':'Money paid back'} · {paying?.person_name}</DialogTitle></DialogHeader>
      <div className="space-y-3">
        <label className="block text-sm font-medium">Amount<Input type="number" inputMode="decimal" min="0" step="0.01" value={pay.amount} onChange={e=>setPay({...pay,amount:e.target.value})}/></label>
        <AccountPicker id="settle-account" required accounts={data.accounts} value={pay.account_id} entryDate={pay.payment_date} onChange={v=>setPay({...pay,account_id:v||''})}/>
        <label className="block text-sm font-medium">Date<Input type="date" value={pay.payment_date} onChange={e=>setPay({...pay,payment_date:e.target.value})}/></label>
        <label className="block text-sm font-medium">Note<Textarea value={pay.note} onChange={e=>setPay({...pay,note:e.target.value})}/></label>
        <p className="text-xs text-muted-foreground">Partial amount is allowed. This is not income/expense.</p>
      </div>
      <DialogFooter><Button variant="outline" onClick={()=>setPaying(null)}>Cancel</Button><Button disabled={busy} onClick={settle}>Save</Button></DialogFooter>
    </DialogContent></Dialog>

    <Dialog open={Boolean(history)} onOpenChange={v=>!v&&setHistory(null)}><DialogContent className="max-h-[92dvh] overflow-y-auto">
      <DialogHeader><DialogTitle>History · {history?.person_name}</DialogTitle></DialogHeader>
      <div className="space-y-2">
        {history&&<div className="rounded-xl border p-3 text-sm"><b>{history.direction==='lend'?'Lent':'Borrowed'} {inr(Number(history.principal))}</b><p className="text-xs text-muted-foreground">{formatDisplayDate(history.entry_date)} · {accountName(history.account_id)}</p></div>}
        {payments.filter(p=>p.entry_id===history?.id).map(p=><div key={p.id} className="flex items-center gap-2 rounded-xl border p-3 text-sm"><div className="flex-1"><b>{history?.direction==='lend'?'Received':'Paid back'} {inr(Number(p.amount))}</b><p className="text-xs text-muted-foreground">{formatDisplayDate(p.payment_date)} · {accountName(p.account_id)}{p.note?` · ${p.note}`:''}</p></div>
          <Button size="icon" variant="ghost" className="text-destructive" aria-label="Delete history" onClick={async()=>{if(confirm('Delete this history? Balance will reverse.')){await run(()=>lendBorrowService.removePayment(newId(),p.id),'History deleted');setHistory(null);}}}><Trash2/></Button></div>)}
        {history&&!payments.some(p=>p.entry_id===history.id)&&<p className="text-sm text-muted-foreground">No received/paid history yet.</p>}
      </div>
    </DialogContent></Dialog>
  </div>;
};
