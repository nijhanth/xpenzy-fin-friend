import { useCallback, useEffect, useRef, useState } from 'react';
import { Bell, BellOff, BellRing, Check, CircleDot, Coins, Music, Play, Smartphone, Volume2 } from 'lucide-react';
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
  APP_NOTIFICATION_SOUNDS, isAppNotificationSound,
  notificationSoundDisplayOptions, previewNotificationSound,
  type AppNotificationSoundChoice, type NotificationSoundChoice,
} from '@/lib/notificationSound';

const appSoundIcons: Record<AppNotificationSoundChoice, typeof Music> = {
  app: Music,
  coin: Coins,
  bell: BellRing,
  pop: CircleDot,
};

const otherSoundOptions: {
  value: Extract<NotificationSoundChoice, 'mobile' | 'silent'>;
  icon: typeof Volume2;
  title: string;
  desc: string;
}[] = [
  { value: 'mobile', icon: Volume2, title: 'Mobile default', desc: 'Use your phone notification sound' },
  { value: 'silent', icon: BellOff, title: 'Silent', desc: 'Show notifications with no sound' },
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
 const standalone=typeof window!=='undefined' && (window.matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & {standalone?:boolean}).standalone===true);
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
     const options={body:'Notifications are working on this device.',icon:'/icon-192x192.png',badge:'/badge-192x192.png',...soundOpts} as NotificationOptions;
     if(isAppNotificationSound(prefs.sound)) void previewNotificationSound(prefs.sound);
     if(reg) await reg.showNotification('Xpenzy test notification',options);
     else new Notification('Xpenzy test notification',options);
     toast({title:'Test sent',description:'Check your phone notification area.'});
   }catch{toast({title:'Test failed',description:'Check notification permission for Xpenzy.',variant:'destructive'});}
 };
 const previewSound=async(choice:AppNotificationSoundChoice,showError=true)=>{
   const played=await previewNotificationSound(choice);
   if(!played&&showError) toast({title:'Sound could not play',description:'Check phone volume / silent switch, then tap Preview again.',variant:'destructive'});
   return played;
 };
 const selectSound=(choice:NotificationSoundChoice)=>{
   set('sound',choice);
   // Selecting an app tone previews it immediately, like a phone
   // ringtone picker; the separate Preview button can replay it.
   if(isAppNotificationSound(choice)) void previewSound(choice,false);
 };
 return <Card className="min-w-0 overflow-hidden border-border bg-gradient-card shadow-card">
  <CardHeader className="px-4 pb-3 pt-4 sm:px-6 sm:pt-6">
   <CardTitle className="flex items-center gap-2 text-lg font-semibold"><Bell className="h-5 w-5 shrink-0"/>Notifications</CardTitle>
  </CardHeader>
  <CardContent className="space-y-6 px-4 pb-4 pt-0 sm:px-6 sm:pb-6">
   {!online&&<p className="rounded-2xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm leading-relaxed">Offline — changes save on this phone and sync when internet returns.</p>}

   <section aria-labelledby="notification-connection-heading" className="rounded-3xl bg-[linear-gradient(135deg,#0f2a23,#214b40_70%,#2da66a)] p-4 text-white">
    <div className="flex flex-wrap items-start justify-between gap-3">
     <div className="min-w-0 flex-1">
      <h3 id="notification-connection-heading" className="font-bold leading-tight">{standalone?'Installed app':isIOS?'iPhone browser':'Browser / desktop'}</h3>
      <p className="mt-1 text-xs leading-relaxed text-white/80">{standalone?'Lock-screen notifications supported':isIOS?'Install to Home Screen for lock-screen notifications':'Notifications supported after permission'}</p>
     </div>
     <span className="shrink-0 rounded-full bg-white/15 px-3 py-1 text-xs font-bold">{connection===null?'Checking…':connection.connected?'● Connected':'Not connected'}</span>
    </div>
    <p className="mt-3 text-sm font-semibold leading-snug">This phone: {connection===null?'Checking…':connection.label}</p>
    {connection&&<p className="mt-1 text-xs leading-relaxed text-white/85">{connection.reason}</p>}
    {connection?.connected
      ?<Button type="button" onClick={test} className="mt-3 h-11 w-full bg-white font-bold text-emerald-900 hover:bg-white/90"><BellRing className="mr-2 h-4 w-4 shrink-0"/>Send test notification</Button>
      :<Button type="button" onClick={enable} disabled={connecting||connection===null} className="mt-3 h-11 w-full bg-white font-bold text-emerald-900 hover:bg-white/90"><Smartphone className="mr-2 h-4 w-4 shrink-0"/>{connecting?'Connecting…':'Connect this phone'}</Button>}
    {isIOS&&!standalone&&<p className="mt-2 text-xs leading-relaxed text-white/85">Safari Share → Add to Home Screen → open Xpenzy icon → Settings → Connect this phone.</p>}
   </section>

   <section aria-labelledby="notification-alerts-heading" className="space-y-3">
    <div>
     <h3 id="notification-alerts-heading" className="text-base font-semibold leading-tight">Alert types</h3>
     <p className="mt-1 text-xs leading-relaxed text-muted-foreground">Choose which updates Xpenzy can send.</p>
    </div>
    <div className="divide-y divide-border overflow-hidden rounded-2xl border border-border">
     {rows.map(row=><div key={row.key} className="flex min-h-[68px] items-center gap-3 p-3 sm:px-4">
       <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-muted text-lg" aria-hidden="true">{row.icon}</span>
       <div className="min-w-0 flex-1">
        <p className="font-semibold leading-tight">{row.title}</p>
        <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{row.desc}</p>
       </div>
       <Switch className="shrink-0" checked={Boolean(prefs[row.key])} onCheckedChange={v=>set(row.key,v)} aria-label={row.title}/>
     </div>)}
    </div>
   </section>

   <section aria-labelledby="notification-sound-heading" className="space-y-3">
    <div>
     <h3 id="notification-sound-heading" className="text-base font-semibold leading-tight">Notification sound</h3>
     <p className="mt-1 text-xs leading-relaxed text-muted-foreground">For this phone. Tap an app sound to select and hear it. App sounds play when Xpenzy is open; on iPhone, closed-app sound is controlled by iOS.</p>
    </div>
    <div className="overflow-hidden rounded-2xl border border-border" role="radiogroup" aria-label="Notification sound">
     <div className="divide-y divide-border">
      {APP_NOTIFICATION_SOUNDS.map(sound=>{
        const Icon=appSoundIcons[sound.value];
        const selected=prefs.sound===sound.value;
        return <div key={sound.value} className={`flex min-h-[68px] items-stretch gap-2 p-2 transition ${selected?'bg-emerald-600/10':'bg-background'}`}>
         <button type="button" role="radio" aria-checked={selected} onClick={()=>selectSound(sound.value)}
           className="flex min-w-0 flex-1 items-center gap-3 rounded-xl px-2 py-1 text-left outline-none transition active:scale-[0.99] focus-visible:ring-2 focus-visible:ring-emerald-600">
          <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${selected?'bg-emerald-600 text-white':'bg-muted text-muted-foreground'}`}>
           <Icon className="h-5 w-5"/>
          </span>
          <span className="min-w-0 flex-1">
           <span className="block truncate font-semibold leading-tight">{sound.label}</span>
           <span className="mt-1 block text-xs leading-relaxed text-muted-foreground">{sound.description}</span>
          </span>
          <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border ${selected?'border-emerald-600 bg-emerald-600 text-white':'border-border text-transparent'}`} aria-hidden="true">
           <Check className="h-4 w-4"/>
          </span>
         </button>
         <Button type="button" variant="outline" aria-label={`Preview ${sound.label}`}
           onClick={()=>void previewSound(sound.value)}
           className="h-auto min-h-11 w-11 shrink-0 self-center rounded-xl px-0 font-bold sm:w-auto sm:px-3">
          <Play className="h-4 w-4 sm:mr-1.5"/><span className="hidden sm:inline">Preview</span>
         </Button>
        </div>;
      })}
      {otherSoundOptions.map(option=>{
        const Icon=option.icon;
        const selected=prefs.sound===option.value;
        return <div key={option.value} className={`flex min-h-[68px] items-stretch gap-2 p-2 transition ${selected?'bg-emerald-600/10':'bg-background'}`}>
         <button type="button" role="radio" aria-checked={selected} onClick={()=>selectSound(option.value)}
           className="flex min-w-0 flex-1 items-center gap-3 rounded-xl px-2 py-1 text-left outline-none transition active:scale-[0.99] focus-visible:ring-2 focus-visible:ring-emerald-600">
          <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${selected?'bg-emerald-600 text-white':'bg-muted text-muted-foreground'}`}>
           <Icon className="h-5 w-5"/>
          </span>
          <span className="min-w-0 flex-1">
           <span className="block truncate font-semibold leading-tight">{option.title}</span>
           <span className="mt-1 block text-xs leading-relaxed text-muted-foreground">{option.desc}</span>
          </span>
          <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border ${selected?'border-emerald-600 bg-emerald-600 text-white':'border-border text-transparent'}`} aria-hidden="true">
           <Check className="h-4 w-4"/>
          </span>
         </button>
         <span className="hidden w-[104px] shrink-0 sm:block" aria-hidden="true"/>
        </div>;
      })}
     </div>
    </div>
   </section>

   <section aria-labelledby="notification-schedule-heading" className="space-y-3">
    <div>
     <h3 id="notification-schedule-heading" className="text-base font-semibold leading-tight">Schedule &amp; privacy</h3>
     <p className="mt-1 text-xs leading-relaxed text-muted-foreground">Control when alerts arrive and what appears on the lock screen.</p>
    </div>
    <div className="divide-y divide-border overflow-hidden rounded-2xl border border-border">
     <div className="flex min-h-[68px] flex-col justify-center gap-3 p-3 sm:flex-row sm:items-center sm:px-4">
      <div className="min-w-0 flex-1">
       <p className="font-semibold leading-tight">Daily reminder time</p>
       <p className="mt-1 text-xs leading-relaxed text-muted-foreground">Choose any AM / PM time. Default 9:00 PM. Sent within 30 minutes of this time.</p>
      </div>
      <Input type="time" value={prefs.dailyTime} onChange={e=>{if(e.target.value) set('dailyTime',e.target.value);}} className="h-11 w-full shrink-0 rounded-xl text-base sm:w-36" aria-label="Daily reminder time"/>
     </div>
     <div className="flex min-h-[68px] items-center gap-3 p-3 sm:px-4">
      <div className="min-w-0 flex-1">
       <p className="font-semibold leading-tight">Quiet hours</p>
       <p className="mt-1 text-xs leading-relaxed text-muted-foreground">No summary 10 PM – 7 AM</p>
      </div>
      <Switch className="shrink-0" checked={prefs.quietHours} onCheckedChange={v=>set('quietHours',v)} aria-label="Quiet hours"/>
     </div>
     <div className="flex min-h-[68px] items-center gap-3 p-3 sm:px-4">
      <div className="min-w-0 flex-1">
       <p className="font-semibold leading-tight">Hide amounts on lock screen</p>
       <p className="mt-1 text-xs leading-relaxed text-muted-foreground">Show reminder without ₹ amount</p>
      </div>
      <Switch className="shrink-0" checked={prefs.hideAmounts} onCheckedChange={v=>set('hideAmounts',v)} aria-label="Hide amounts"/>
     </div>
    </div>
   </section>
  </CardContent></Card>;
};
