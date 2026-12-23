import { useCallback, useEffect, useRef, useState } from 'react';
import { Bell, BellOff, BellRing, Music, Play, Smartphone, Volume2 } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { Input } from '@/components/ui/input';
import { useToast } from '@/hooks/use-toast';
import {
  loadNotificationPrefs, saveNotificationPrefs,
  NOTIFICATION_PREFS_CHANGED_EVENT, type NotificationPrefs,
} from '@/lib/notificationCenter';
import {
  fetchNotificationPreferences, getPushConnectionStatus,
  syncNotificationPreferences, syncPushSubscription,
} from '@/lib/pushNotifications';
import type { PushConnectionState } from '@/lib/notificationRules';
import { useOnline } from '@/lib/connectivity';
import {
  notificationSoundDisplayOptions, previewNotificationSound,
  type NotificationSoundChoice,
} from '@/lib/notificationSound';

const soundOptions: { value: NotificationSoundChoice; icon: typeof Music; title: string; desc: string }[] = [
  { value: 'app', icon: Music, title: 'App sound', desc: 'Unique Xpenzy chime' },
  { value: 'mobile', icon: Volume2, title: 'Mobile default', desc: 'Your phone sound' },
  { value: 'silent', icon: BellOff, title: 'Silent', desc: 'No sound' },
];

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
 // Real connection state (permission + subscription on this phone +
 // server registration), not permission alone. null = still checking.
 const [connection,setConnection]=useState<PushConnectionState|null>(null);
 const [connecting,setConnecting]=useState(false);
 const standalone=typeof window!=='undefined' && (window.matchMedia('(display-mode: standalone)').matches || (navigator as any).standalone===true);
 const isIOS=typeof navigator!=='undefined' && /iphone|ipad|ipod/i.test(navigator.userAgent);
 const refreshConnection=useCallback(async()=>{
   try{ setConnection(await getPushConnectionStatus()); }
   catch{ setConnection(null); }
 },[]);
 useEffect(()=>{ void refreshConnection(); },[refreshConnection,online]);
 useEffect(()=>{
   const onFocus=()=>{ void refreshConnection(); };
   window.addEventListener('focus',onFocus);
   document.addEventListener('visibilitychange',onFocus);
   return ()=>{ window.removeEventListener('focus',onFocus); document.removeEventListener('visibilitychange',onFocus); };
 },[refreshConnection]);
 // Keep in step with the Security hide-amounts toggle (both can be
 // mounted inside Settings together). The ref stops our own save
 // event from looping back into setPrefs.
 const savingRef=useRef(false);
 useEffect(()=>{
   const onChanged=()=>{ if(!savingRef.current) setPrefs(loadNotificationPrefs()); };
   window.addEventListener(NOTIFICATION_PREFS_CHANGED_EVENT,onChanged);
   return ()=>window.removeEventListener(NOTIFICATION_PREFS_CHANGED_EVENT,onChanged);
 },[]);
 // Hydrate from the server copy once (when online) before the sync
 // effect below can push this phone's local values up: a new phone's
 // defaults must not overwrite e.g. hide-amounts set on another phone.
 const [hydrated,setHydrated]=useState(false);
 const dirtyRef=useRef(false);
 useEffect(()=>{
   if(!online||hydrated) return;
   let cancelled=false;
   fetchNotificationPreferences().then(serverPrefs=>{
     if(cancelled) return;
     // Adopt the server copy unless the user already changed
     // something here — their tap wins over hydration.
     if(serverPrefs&&!dirtyRef.current){
       // Sound is per phone: never let another phone's choice
       // overwrite this one's during hydration.
       setPrefs(current=>{
         const merged={...serverPrefs,sound:current.sound};
         return JSON.stringify(current)===JSON.stringify(merged)?current:merged;
       });
     }
     setHydrated(true);
   }).catch(()=>{ if(!cancelled) setHydrated(true); });
   return ()=>{cancelled=true;};
 },[online,hydrated]);
 useEffect(()=>{
   savingRef.current=true;
   saveNotificationPrefs(prefs);
   savingRef.current=false;
   // Wait for the one-time server hydration before pushing local
   // values up (see above); local save already happened.
   if(!online||!hydrated) return;
   // Preferences (incl. hide-amounts) always sync to the server row
   // the push function reads — even before permission is granted or
   // when this phone is not the subscribed one. If permission IS
   // granted, also (re)register this phone's subscription.
   if(typeof Notification!=='undefined'&&Notification.permission==='granted'){
     syncPushSubscription(prefs).then(()=>refreshConnection()).catch(()=>{});
   }else{
     syncNotificationPreferences(prefs).catch(()=>{});
   }
 },[prefs,online,hydrated,refreshConnection]);
 const set=(key:keyof NotificationPrefs,value:boolean|string)=>{dirtyRef.current=true;setPrefs(p=>({...p,[key]:value}));};
 const enable=async()=>{
   if(typeof Notification==='undefined'){toast({title:'Install Xpenzy first',description:isIOS?'On iPhone, Add to Home Screen, open installed Xpenzy, then enable notifications.':'This browser does not support notifications.',variant:'destructive'});return;}
   setConnecting(true);
   try{
     const result=await Notification.requestPermission();
     if(result!=='granted'){
       toast({title:'Notifications blocked',description:'Allow Xpenzy notifications in phone/browser settings.',variant:'destructive'});
       return;
     }
     const synced=await syncPushSubscription(prefs);
     toast(synced.ok
       ?{title:'This phone: Connected',description:'This phone will receive Xpenzy alerts even when app is closed.'}
       :{title:'Allowed, but not connected',description:synced.reason||'Please try again.',variant:'destructive'});
   }finally{
     setConnecting(false);
     void refreshConnection();
   }
 };
 const test=async()=>{
   if(!connection?.connected){await enable();return;}
   try{
     const reg='serviceWorker' in navigator?await navigator.serviceWorker.ready.catch(()=>null):null;
     const soundOpts=notificationSoundDisplayOptions(prefs.sound,document.visibilityState==='visible');
     const options={body:'Notifications are working on this device.',icon:'/icon-192x192.png',badge:'/icon-192x192.png',...soundOpts} as NotificationOptions;
     if(prefs.sound==='app') void previewNotificationSound();
     if(reg) await reg.showNotification('Xpenzy test notification',options);
     else new Notification('Xpenzy test notification',options);
     toast({title:'Test sent',description:'Check your phone notification area.'});
   }catch{toast({title:'Test failed',description:'Check notification permission for Xpenzy.',variant:'destructive'});}
 };
 return <Card className="min-w-0 overflow-hidden border-border bg-gradient-card shadow-card">
  <CardHeader><CardTitle className="flex items-center gap-2 text-lg font-semibold"><Bell className="h-5 w-5"/>Notifications</CardTitle></CardHeader>
  <CardContent className="space-y-4">
   {!online&&<p className="rounded-2xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm">Offline — toggles save on this phone and sync when internet returns.</p>}
   <div className="rounded-3xl bg-[linear-gradient(135deg,#0f2a23,#214b40_70%,#2da66a)] p-4 text-white">
    <div className="flex items-center justify-between gap-3"><div><p className="font-bold">{standalone?'Installed app':isIOS?'iPhone browser':'Browser / desktop'}</p><p className="text-xs text-white/80">{standalone?'Lock-screen notifications supported':isIOS?'Install to Home Screen for lock-screen notifications':'Notifications supported after permission'}</p></div>
    <span className="rounded-full bg-white/15 px-3 py-1 text-xs font-bold">{connection===null?'Checking…':connection.connected?'● Connected':'Not connected'}</span></div>
    <p className="mt-2 text-sm font-semibold">This phone: {connection===null?'Checking…':connection.label}</p>
    {connection&&<p className="mt-0.5 text-xs leading-relaxed text-white/85">{connection.reason}</p>}
    {connection?.connected
      ?<Button type="button" onClick={test} className="mt-3 h-11 w-full bg-white font-bold text-emerald-900 hover:bg-white/90"><BellRing className="mr-2 h-4 w-4"/>Send test notification</Button>
      :<Button type="button" onClick={enable} disabled={connecting||connection===null} className="mt-3 h-11 w-full bg-white font-bold text-emerald-900 hover:bg-white/90"><Smartphone className="mr-2 h-4 w-4"/>{connecting?'Connecting…':'Connect this phone'}</Button>}
    {isIOS&&!standalone&&<p className="mt-2 text-xs leading-relaxed text-white/85">Safari Share → Add to Home Screen → open Xpenzy icon → Settings → Connect this phone.</p>}
   </div>
   <div className="divide-y divide-border rounded-2xl border border-border">
    {rows.map(row=><div key={row.key} className="flex items-center gap-3 p-3">
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-muted text-lg">{row.icon}</span>
      <div className="min-w-0 flex-1"><p className="font-semibold">{row.title}</p><p className="text-xs text-muted-foreground">{row.desc}</p></div>
      <Switch checked={Boolean(prefs[row.key])} onCheckedChange={v=>set(row.key,v)} aria-label={row.title}/>
    </div>)}
   </div>
   <div>
    <div className="flex items-center justify-between gap-3">
     <div><p className="font-semibold">Notification sound</p>
     <p className="text-xs text-muted-foreground">For this phone. App sound plays when Xpenzy is open; on iPhone, closed-app sound is controlled by iOS.</p></div>
     <Button type="button" variant="outline" className="h-11 shrink-0 rounded-xl font-bold"
       onClick={async()=>{ if(!await previewNotificationSound()) toast({title:'Sound could not play',description:'Check phone volume / silent switch, then tap Preview again.',variant:'destructive'}); }}>
       <Play className="mr-1.5 h-4 w-4"/>Preview
     </Button>
    </div>
    <div className="mt-2 grid grid-cols-3 gap-2" role="radiogroup" aria-label="Notification sound">
     {soundOptions.map(option=>{ const Icon=option.icon; const selected=prefs.sound===option.value; return (
      <button key={option.value} type="button" role="radio" aria-checked={selected}
        onClick={()=>set('sound',option.value)}
        className={`min-h-16 rounded-2xl border p-2 text-center transition active:scale-[0.98] ${selected?'border-emerald-600 bg-emerald-600/10 ring-1 ring-emerald-600':'border-border bg-background'}`}>
        <Icon className={`mx-auto h-5 w-5 ${selected?'text-emerald-700 dark:text-emerald-400':'text-muted-foreground'}`}/>
        <span className="mt-1 block text-sm font-bold leading-tight">{option.title}</span>
        <span className="block text-[11px] leading-tight text-muted-foreground">{option.desc}</span>
      </button>); })}
    </div>
   </div>
   <div className="flex items-center justify-between gap-3"><div><p className="font-semibold">Daily reminder time</p><p className="text-xs text-muted-foreground">Choose any AM / PM time. Default 9:00 PM. Sent within 30 minutes of this time.</p></div>
    <Input type="time" value={prefs.dailyTime} onChange={e=>{if(e.target.value) set('dailyTime',e.target.value);}} className="h-11 w-36 shrink-0 rounded-xl text-base" aria-label="Daily reminder time"/></div>
   <div className="flex items-center justify-between gap-3"><div><p className="font-semibold">Quiet hours</p><p className="text-xs text-muted-foreground">No summary 10 PM – 7 AM</p></div><Switch checked={prefs.quietHours} onCheckedChange={v=>set('quietHours',v)} aria-label="Quiet hours"/></div>
   <div className="flex items-center justify-between gap-3"><div><p className="font-semibold">Hide amounts on lock screen</p><p className="text-xs text-muted-foreground">Show reminder without ₹ amount</p></div><Switch checked={prefs.hideAmounts} onCheckedChange={v=>set('hideAmounts',v)} aria-label="Hide amounts"/></div>
  </CardContent></Card>;
};
