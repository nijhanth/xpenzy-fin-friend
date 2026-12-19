import { useCallback, useEffect, useState } from 'react';
import { Bell, CheckCheck, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useFinancial } from '@/contexts/FinancialContext';
import { buildNotifications, loadNotificationPrefs, loadReadIds, markNoSpend, saveReadIds, type AppNotification } from '@/lib/notificationCenter';

export const NotificationCenter = ({ onNavigate, onAddExpense }: { onNavigate: (tab:string)=>void; onAddExpense: ()=>void }) => {
  const { data } = useFinancial();
  const [open,setOpen]=useState(false);
  const [items,setItems]=useState<AppNotification[]>([]);
  const [read,setRead]=useState<string[]>(()=>loadReadIds());
  const refresh=useCallback(async()=>{ setItems(await buildNotifications(data, loadNotificationPrefs())); },[data]);
  useEffect(()=>{ void refresh(); const t=window.setInterval(()=>void refresh(),60000); return ()=>window.clearInterval(t); },[refresh]);
  const unread=items.filter(i=>!read.includes(i.id)).length;
  const markAll=()=>{ const next=Array.from(new Set([...read,...items.map(i=>i.id)])); setRead(next); saveReadIds(next); };
  const openItem=(item:AppNotification)=>{
    const next=Array.from(new Set([...read,item.id])); setRead(next); saveReadIds(next); setOpen(false);
    if(item.action==='add-expense') onAddExpense(); else onNavigate(item.target);
  };
  return <>
    <Button type="button" variant="ghost" size="icon" onClick={()=>{setOpen(true);void refresh();}} aria-label={`Notifications${unread?`, ${unread} unread`:''}`} title="Notifications" className="relative h-11 w-11 rounded-xl">
      <Bell className="h-5 w-5" aria-hidden />
      {unread>0 && <span className="absolute right-1 top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-rose-600 px-1 text-[10px] font-bold text-white">{unread>9?'9+':unread}</span>}
    </Button>
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="max-h-[calc(100dvh-1.5rem)] overflow-y-auto sm:max-w-md">
        <DialogHeader><DialogTitle className="flex items-center justify-between gap-3">Notifications {unread>0 && <button type="button" onClick={markAll} className="flex h-9 items-center gap-1 rounded-full bg-muted px-3 text-xs font-semibold"><CheckCheck className="h-4 w-4"/>Mark all read</button>}</DialogTitle></DialogHeader>
        {items.length===0 ? <div className="py-10 text-center"><div className="text-4xl">🔔</div><p className="mt-2 font-semibold">All clear</p><p className="text-sm text-muted-foreground">No reminders or alerts right now.</p></div> :
        <div className="space-y-2">{items.map(item=>(
          <div key={item.id} className={`rounded-2xl border p-3 ${read.includes(item.id)?'opacity-70':'border-emerald-500/30 bg-emerald-500/[0.05]'}`}>
            <button type="button" onClick={()=>openItem(item)} className="flex w-full items-start gap-3 text-left">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-muted text-xl">{item.icon}</span>
              <span className="min-w-0 flex-1"><span className="block font-bold leading-snug">{item.title}</span><span className="mt-0.5 block text-sm text-muted-foreground">{item.body}</span></span>
              {!read.includes(item.id) && <span className="mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full bg-emerald-500"/>}
            </button>
            {item.action==='add-expense' && item.actionDate && <div className="mt-3 flex gap-2 pl-14">
              <button type="button" onClick={()=>openItem(item)} className="flex h-10 flex-1 items-center justify-center gap-1 rounded-xl bg-emerald-600 text-sm font-bold text-white"><Plus className="h-4 w-4"/>Add expense</button>
              <button type="button" onClick={()=>{markNoSpend(item.actionDate!);markAll();void refresh();}} className="h-10 flex-1 rounded-xl bg-muted text-sm font-bold">No spend</button>
            </div>}
          </div>))}</div>}
      </DialogContent>
    </Dialog>
  </>;
};
