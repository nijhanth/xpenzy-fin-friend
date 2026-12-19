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
      <DialogContent className="bottom-0 left-0 top-auto max-h-[88dvh] w-full max-w-none translate-x-0 translate-y-0 overflow-y-auto rounded-t-[28px] rounded-b-none p-0 sm:bottom-auto sm:left-[50%] sm:top-[50%] sm:max-w-md sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-3xl">
        <DialogHeader className="sticky top-0 z-10 border-b bg-background/95 px-5 pb-3 pt-5 backdrop-blur"><div className="mx-auto mb-3 h-1.5 w-12 rounded-full bg-muted sm:hidden"/><DialogTitle className="flex items-center justify-between gap-3 pr-10 text-xl">Notifications {unread>0 && <button type="button" onClick={markAll} className="flex h-11 shrink-0 items-center gap-1.5 rounded-full bg-muted px-4 text-sm font-bold"><CheckCheck className="h-4 w-4"/>Mark all read</button>}</DialogTitle></DialogHeader>
        {items.length===0 ? <div className="px-5 py-14 text-center"><div className="text-4xl">🔔</div><p className="mt-2 font-semibold">All clear</p><p className="text-sm text-muted-foreground">No reminders or alerts right now.</p></div> :
        <div className="space-y-3 px-4 pb-6 pt-4">{items.map(item=>(
          <div key={item.id} className={`rounded-3xl border p-4 shadow-sm ${read.includes(item.id)?'opacity-70':'border-emerald-500/30 bg-emerald-500/[0.05]'}`}>
            <button type="button" onClick={()=>openItem(item)} className="flex w-full items-start gap-3 text-left">
              <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-muted text-2xl">{item.icon}</span>
              <span className="min-w-0 flex-1"><span className="block text-[17px] font-bold leading-snug">{item.title}</span><span className="mt-1 block text-[15px] leading-relaxed text-muted-foreground">{item.body}</span></span>
              {!read.includes(item.id) && <span className="mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full bg-emerald-500"/>}
            </button>
            {item.action==='add-expense' && item.actionDate && <div className="mt-4 grid grid-cols-2 gap-3">
              <button type="button" onClick={()=>openItem(item)} className="flex h-12 items-center justify-center gap-1.5 rounded-2xl bg-emerald-600 text-base font-bold text-white active:scale-[0.98]"><Plus className="h-4 w-4"/>Add expense</button>
              <button type="button" onClick={()=>{markNoSpend(item.actionDate!);markAll();void refresh();}} className="h-12 rounded-2xl bg-muted text-base font-bold active:scale-[0.98]">No spend</button>
            </div>}
          </div>))}</div>}
      </DialogContent>
    </Dialog>
  </>;
};
