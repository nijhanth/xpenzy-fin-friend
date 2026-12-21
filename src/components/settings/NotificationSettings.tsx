import { useEffect, useState } from 'react';
import { Bell, BellRing, Smartphone } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { Input } from '@/components/ui/input';
import { useToast } from '@/hooks/use-toast';
import { loadNotificationPrefs, saveNotificationPrefs, type NotificationPrefs } from '@/lib/notificationCenter';
import { syncPushSubscription } from '@/lib/pushNotifications';
import { useOnline } from '@/lib/connectivity';

const rows: {key:keyof NotificationPrefs;icon:string;title:string;desc:string}[]=[
 {key:'reminders',icon:'🔔',title:'Reminder due',desc:'Rent, recharge, EMI — tomorrow, today & overdue'},
 {key:'budgets',icon:'🎯',title:'Budget alerts',desc:'At 80% used and when budget crossed'},
 {key:'daily',icon:'🌙',title:'Daily expense reminder',desc:'Ask if today’s expenses are added'},
 {key:'weekly',icon:'📊',title:'Weekly report',desc:'Sunday 7 PM spending summary'},
 {key:'monthly',icon:'🗓️',title:'Monthly report',desc:'1st date full money summary'},
 {key:'savingsInvestment',icon:'🐷',title:'Savings & investment',desc:'Goal progress, SIP/FD maturity'},
];
export const NotificationSettings=()=>{
 const {toast}=useToast(); const online=useOnline();
 const [prefs,setPrefs]=useState<NotificationPrefs>(()=>loadNotificationPrefs());
 const [permission,setPermission]=useState<string>(typeof Notification!=='undefined'?Notification.permission:'unsupported');
 const standalone=typeof window!=='undefined' && (window.matchMedia('(display-mode: standalone)').matches || (navigator as any).standalone===true);
 const isIOS=typeof navigator!=='undefined' && /iphone|ipad|ipod/i.test(navigator.userAgent);
 useEffect(()=>{saveNotificationPrefs(prefs); if(online&&typeof Notification!=='undefined'&&Notification.permission==='granted'){syncPushSubscription(prefs).catch(()=>{});}},[prefs,online]);
 const set=(key:keyof NotificationPrefs,value:boolean|string)=>setPrefs(p=>({...p,[key]:value}));
 const enable=async()=>{
   if(typeof Notification==='undefined'){toast({title:'Install Xpenzy first',description:isIOS?'On iPhone, Add to Home Screen, open installed Xpenzy, then enable notifications.':'This browser does not support notifications.',variant:'destructive'});return;}
   const result=await Notification.requestPermission(); setPermission(result);
   if(result==='granted'){const synced=await syncPushSubscription(prefs); toast(synced.ok?{title:'Mobile push connected',description:'This phone will receive Xpenzy alerts even when app is closed.'}:{title:'Allowed, but push not connected',description:synced.reason||'Please try again.',variant:'destructive'}); return;} toast({title:'Notifications blocked',description:'Allow Xpenzy notifications in phone/browser settings.',variant:'destructive'}); if(false) toast(result==='granted'?{title:'Notifications allowed',description:'Tap Send test notification to check this phone.'}:{title:'Notifications blocked',description:'Allow Xpenzy notifications in phone/browser settings.',variant:'destructive'});
 };
 const test=async()=>{
   if(permission!=='granted'){await enable();return;}
   try{
     const reg='serviceWorker' in navigator?await navigator.serviceWorker.ready.catch(()=>null):null;
     if(reg) await reg.showNotification('Xpenzy test notification',{body:'Notifications are working on this device.',icon:'/icon-192x192.png',badge:'/icon-192x192.png'});
     else new Notification('Xpenzy test notification',{body:'Notifications are working on this device.',icon:'/icon-192x192.png'});
     toast({title:'Test sent',description:'Check your phone notification area.'});
   }catch{toast({title:'Test failed',description:'Check notification permission for Xpenzy.',variant:'destructive'});}
 };
 return <Card className="min-w-0 overflow-hidden border-border bg-gradient-card shadow-card">
  <CardHeader><CardTitle className="flex items-center gap-2 text-lg font-semibold"><Bell className="h-5 w-5"/>Notifications</CardTitle></CardHeader>
  <CardContent className="space-y-4">
   {!online&&<p className="rounded-2xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm">Offline — toggles save on this phone and sync when internet returns.</p>}
   <div className="rounded-3xl bg-[linear-gradient(135deg,#0f2a23,#214b40_70%,#2da66a)] p-4 text-white">
    <div className="flex items-center justify-between gap-3"><div><p className="font-bold">{standalone?'Installed app':isIOS?'iPhone browser':'Browser / desktop'}</p><p className="text-xs text-white/80">{standalone?'Lock-screen notifications supported':isIOS?'Install to Home Screen for lock-screen notifications':'Notifications supported after permission'}</p></div>
    <span className="rounded-full bg-white/15 px-3 py-1 text-xs font-bold">{permission==='granted'?'● Allowed':permission==='denied'?'Blocked':'Not allowed'}</span></div>
    {permission==='granted'
      ?<Button type="button" onClick={test} className="mt-3 h-11 w-full bg-white font-bold text-emerald-900 hover:bg-white/90"><BellRing className="mr-2 h-4 w-4"/>Send test notification</Button>
      :<Button type="button" onClick={enable} className="mt-3 h-11 w-full bg-white font-bold text-emerald-900 hover:bg-white/90"><Smartphone className="mr-2 h-4 w-4"/>Enable notifications</Button>}
    {isIOS&&!standalone&&<p className="mt-2 text-xs leading-relaxed text-white/85">Safari Share → Add to Home Screen → open Xpenzy icon → Settings → Enable notifications.</p>}
   </div>
   <div className="divide-y divide-border rounded-2xl border border-border">
    {rows.map(row=><div key={row.key} className="flex items-center gap-3 p-3">
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-muted text-lg">{row.icon}</span>
      <div className="min-w-0 flex-1"><p className="font-semibold">{row.title}</p><p className="text-xs text-muted-foreground">{row.desc}</p></div>
      <Switch checked={Boolean(prefs[row.key])} onCheckedChange={v=>set(row.key,v)} aria-label={row.title}/>
    </div>)}
   </div>
   <div className="flex items-center justify-between gap-3"><div><p className="font-semibold">Daily reminder time</p><p className="text-xs text-muted-foreground">Choose any AM / PM time. Default 9:00 PM</p></div>
    <Input type="time" value={prefs.dailyTime} onChange={e=>{if(e.target.value) set('dailyTime',e.target.value);}} className="h-11 w-36 shrink-0 rounded-xl text-base" aria-label="Daily reminder time"/></div>
   <div className="flex items-center justify-between gap-3"><div><p className="font-semibold">Quiet hours</p><p className="text-xs text-muted-foreground">No summary 10 PM – 7 AM</p></div><Switch checked={prefs.quietHours} onCheckedChange={v=>set('quietHours',v)} aria-label="Quiet hours"/></div>
   <div className="flex items-center justify-between gap-3"><div><p className="font-semibold">Hide amounts on lock screen</p><p className="text-xs text-muted-foreground">Show reminder without ₹ amount</p></div><Switch checked={prefs.hideAmounts} onCheckedChange={v=>set('hideAmounts',v)} aria-label="Hide amounts"/></div>
  </CardContent></Card>;
};
