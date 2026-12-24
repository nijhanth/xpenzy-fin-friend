import { database } from '@/lib/database';
import { dedupeReminderCards } from '@/lib/recurringReminderMerge';
import {
  currentStoredUserId, notificationPrefsKey, notificationReadKey, noSpendDatesKey,
} from '@/lib/userIsolation';
import {
  DEFAULT_NOTIFICATION_SOUND, normalizeNotificationSound,
  type NotificationSoundChoice,
} from '@/lib/notificationSound';

export type { NotificationSoundChoice };

export interface NotificationPrefs {
  reminders: boolean; budgets: boolean; daily: boolean; weekly: boolean; monthly: boolean;
  savingsInvestment: boolean; dailyTime: string; quietHours: boolean; hideAmounts: boolean;
  /** App tone / mobile default / silent. Stored per user on this
   *  device, and synced per push subscription so each phone keeps
   *  its own choice for closed-app alerts. */
  sound: NotificationSoundChoice;
}
export const defaultNotificationPrefs: NotificationPrefs = {
  reminders: true, budgets: true, daily: true, weekly: true, monthly: false,
  savingsInvestment: false, dailyTime: '21:00', quietHours: true, hideAmounts: false,
  sound: DEFAULT_NOTIFICATION_SOUND,
};
// Prefs/read/no-spend state is per account: a different user signing
// in on this phone starts from defaults, never the previous user's
// settings (including hide-amounts). Legacy unscoped keys are deleted
// unread. Signed out, nothing is read or persisted.
const scopedKey = (build: (userId: string) => string, legacy: string): string | null => {
  try { localStorage.removeItem(legacy); } catch { /* ignore */ }
  const userId = currentStoredUserId();
  return userId ? build(userId) : null;
};
export const loadNotificationPrefs = (): NotificationPrefs => {
  const key = scopedKey(notificationPrefsKey, 'xpenzy-notification-prefs');
  if (!key) return defaultNotificationPrefs;
  try {
    const parsed = JSON.parse(localStorage.getItem(key) || '{}');
    return { ...defaultNotificationPrefs, ...parsed, sound: normalizeNotificationSound(parsed.sound) };
  }
  catch { return defaultNotificationPrefs; }
};
/**
 * Fired whenever notification prefs are saved, so every surface
 * showing them (Notifications settings, Security hide-amounts, the
 * bell) stays in step — Security and Notifications can both be
 * mounted inside Settings at the same time.
 */
export const NOTIFICATION_PREFS_CHANGED_EVENT = 'xpenzy:notification-prefs-changed';

export const saveNotificationPrefs = (prefs: NotificationPrefs) => {
  const key = scopedKey(notificationPrefsKey, 'xpenzy-notification-prefs');
  if (key) try { localStorage.setItem(key, JSON.stringify(prefs)); } catch { /* ignore */ }
  try { window.dispatchEvent(new Event(NOTIFICATION_PREFS_CHANGED_EVENT)); } catch { /* ignore */ }
};
export const loadReadIds = (): string[] => {
  const key = scopedKey(notificationReadKey, 'xpenzy-notification-read');
  if (!key) return [];
  try { return JSON.parse(localStorage.getItem(key) || '[]'); } catch { return []; }
};
export const saveReadIds = (ids: string[]) => {
  const key = scopedKey(notificationReadKey, 'xpenzy-notification-read');
  if (key) try { localStorage.setItem(key, JSON.stringify(ids.slice(-200))); } catch { /* ignore */ }
};
export const loadNoSpendDates = (): string[] => {
  const key = scopedKey(noSpendDatesKey, 'xpenzy-no-spend-dates');
  if (!key) return [];
  try { return JSON.parse(localStorage.getItem(key) || '[]'); } catch { return []; }
};
export const markNoSpend = (date: string) => {
  const key = scopedKey(noSpendDatesKey, 'xpenzy-no-spend-dates');
  if (!key) return;
  const dates = Array.from(new Set([...loadNoSpendDates(), date]));
  try { localStorage.setItem(key, JSON.stringify(dates)); } catch { /* ignore */ }
};
export interface AppNotification {
  id: string; icon: string; title: string; body: string; target: string;
  action?: 'add-expense' | 'no-spend'; actionDate?: string; urgent?: boolean;
  /** Exact reminder this alert is about, so tapping highlights it. */
  reminderId?: string;
}
const key = (d: Date) => `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
const money = (v: number) => `₹${Math.round(v).toLocaleString('en-IN')}`;
const sum = (rows: any[]) => rows.reduce((t: number, e: any) => t + Number(e.amount || 0), 0);
const topCategory = (rows: any[]) => {
  const by = new Map<string, number>();
  rows.forEach((e: any) => { const c = e.customCategory || e.category || 'Other'; by.set(c, (by.get(c) || 0) + Number(e.amount || 0)); });
  return [...by.entries()].sort((a, b) => b[1] - a[1])[0] as [string, number] | undefined;
};
const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T12:00:00`) - Date.parse(`${a}T12:00:00`)) / 86400000);

export async function buildNotifications(data: any, prefs: NotificationPrefs): Promise<AppNotification[]> {
  const now = new Date(); const today = key(now);
  const tomorrow = new Date(now); tomorrow.setDate(now.getDate()+1);
  const yesterday = new Date(now); yesterday.setDate(now.getDate()-1);
  const out: AppNotification[] = [];
  const amt = (v:number) => prefs.hideAmounts ? '' : ` ${money(v)}`;

  if (prefs.reminders) {
    try {
      const notes = dedupeReminderCards(await database.notes.getAll());
      notes.filter((n:any)=>!n.is_completed).forEach((n:any)=>{
        const due = String(n.due_date||'').slice(0,10);
        if (due < today) { const late = daysBetween(due, today); out.push({id:`reminder-overdue-${n.id}-${today}`,icon:'⚠️',title:`${n.title} overdue${Number(n.amount)>0?amt(Number(n.amount)):''}`,body:`${late} day${late===1?'':'s'} late · was due ${due}. Tap to open this reminder.`,target:'notes',urgent:true,reminderId:n.id}); }
        else if (due===today) out.push({id:`reminder-today-${n.id}`,icon:'🔔',title:`${n.title} due today${Number(n.amount)>0?amt(Number(n.amount)):''}`,body:'Tap to open this reminder and mark it paid.',target:'notes',urgent:true,reminderId:n.id});
        else if (due===key(tomorrow)) out.push({id:`reminder-tomorrow-${n.id}`,icon:'🔔',title:`${n.title} due tomorrow${Number(n.amount)>0?amt(Number(n.amount)):''}`,body:'Keep the amount ready. Tap to open this reminder.',target:'notes',reminderId:n.id});
      });
    } catch { /* notes unavailable */ }
  }

  if (prefs.budgets) {
    const month = today.slice(0,7); const year = today.slice(0,4);
    const weekStart = new Date(now.getFullYear(), now.getMonth(), now.getDate() - now.getDay());
    const weekKey = key(weekStart);
    (data.budgets||[]).filter((b:any)=>['monthly','weekly','yearly'].includes(b.period) && (!b.linked_type || b.linked_type==='expenses')).forEach((b:any)=>{
      const norm=(v?:string)=>(v||'').trim().toLowerCase().replace(/s$/,'');
      const inPeriod=(d:string)=> b.period==='monthly' ? d.slice(0,7)===month : b.period==='yearly' ? d>=`${b.year??year}-${String((b.month??0)+1).padStart(2,'0')}-01` && d<`${(b.year??year)+1}-${String((b.month??0)+1).padStart(2,'0')}-01` : d>=weekKey && d<=key(new Date(weekStart.getTime()+6*86400000));
      const spent=(data.expenses||[]).filter((e:any)=>(norm(e.category)===norm(b.category)||norm(e.customCategory)===norm(b.category)) && inPeriod(String(e.date).slice(0,10))).reduce((s:number,e:any)=>s+Number(e.amount||0),0);
      const limit=Number(b.limit_amount||0); if(!limit) return;
      const pct=Math.round(spent/limit*100); const periodKey=b.period==='monthly'?month:b.period==='yearly'?year:weekKey;
      const leftLabel=b.period==='monthly'?'left this month':b.period==='yearly'?'left this year':'left this week';
      if(pct>=100) out.push({id:`budget-crossed-${b.id}-${periodKey}`,icon:'🎯',title:`${b.category} budget over${prefs.hideAmounts?'':` by ${money(spent-limit)}`}`,body:prefs.hideAmounts?`${pct}% of your ${b.period} budget used.`:`${money(spent)} spent of ${money(limit)} ${b.period} budget · ${pct}% used.`,target:'budget',urgent:true});
      else if(pct>=80) out.push({id:`budget-80-${b.id}-${periodKey}`,icon:'🎯',title:`${b.category} budget ${pct}% used`,body:prefs.hideAmounts?`Near your ${b.period} limit.`:`${money(spent)} of ${money(limit)} · ${money(limit-spent)} ${leftLabel}.`,target:'budget'});
    });
  }

  if (prefs.savingsInvestment) {
    (data.savings||[]).filter((g:any)=>g.status!=='completed' && Number(g.target)>0).forEach((g:any)=>{
      const saved=Number(g.current||0), target=Number(g.target), pct=Math.round(saved/target*100);
      if (pct>=100) out.push({id:`savings-done-${g.id}`,icon:'🎉',title:`${g.name} goal completed`,body:prefs.hideAmounts?'Target reached. Well done!':`${money(saved)} saved of ${money(target)} target. Well done!`,target:'savings'});
      else if (pct>=80) out.push({id:`savings-near-${g.id}-${Math.floor(pct/10)*10}`,icon:'🎯',title:`${g.name} ${pct}% saved`,body:prefs.hideAmounts?'Almost there — tap to see what is left.':`${money(saved)} of ${money(target)} · only ${money(target-saved)} left.`,target:'savings'});
    });
  }

  if (prefs.daily) {
    const [h,m]=prefs.dailyTime.split(':').map(Number);
    const afterTime = now.getHours()>h || (now.getHours()===h && now.getMinutes()>=m);
    const noSpend=loadNoSpendDates();
    const todayExpenses=(data.expenses||[]).filter((e:any)=>String(e.date).slice(0,10)===today);
    const yesterdayExpenses=(data.expenses||[]).filter((e:any)=>String(e.date).slice(0,10)===key(yesterday));
    if (afterTime && !todayExpenses.length && !noSpend.includes(today)) {
      const yTotal=sum(yesterdayExpenses);
      out.push({id:`daily-missing-${today}`,icon:'🌙',title:'No expense added today',body:!prefs.hideAmounts && yTotal>0?`Yesterday you spent ${money(yTotal)}. Add today's, or mark no-spend.`:'Add it now so your budget stays correct, or mark no-spend.',target:'expenses',action:'add-expense',actionDate:today});
    } else if (afterTime && todayExpenses.length) {
      const total=sum(todayExpenses); const top=topCategory(todayExpenses);
      out.push({id:`daily-summary-${today}`,icon:'🌙',title:prefs.hideAmounts?`Today: ${todayExpenses.length} expense${todayExpenses.length===1?'':'s'} recorded`:`Today spent ${money(total)}`,body:prefs.hideAmounts?'Missed anything? Tap to add.':`${todayExpenses.length} entr${todayExpenses.length===1?'y':'ies'}${top?` · biggest ${top[0]} ${money(top[1])}`:''}. Missed anything?`,target:'expenses',action:'add-expense',actionDate:today});
    }
    if (now.getHours()<12 && !yesterdayExpenses.length && !noSpend.includes(key(yesterday))) {
      out.push({id:`daily-yesterday-${key(yesterday)}`,icon:'🗓️',title:'Yesterday expenses not added',body:'Add yesterday’s spending, or mark it as no-spend day.',target:'expenses',action:'add-expense',actionDate:key(yesterday)});
    }
  }

  if (prefs.weekly && now.getDay()===0 && now.getHours()>=19) {
    const start=new Date(now); start.setDate(now.getDate()-6);
    const prevStart=new Date(now); prevStart.setDate(now.getDate()-13);
    const rows=(data.expenses||[]).filter((e:any)=>String(e.date).slice(0,10)>=key(start));
    const prev=sum((data.expenses||[]).filter((e:any)=>{const d=String(e.date).slice(0,10);return d>=key(prevStart)&&d<key(start);}));
    const total=sum(rows); const top=topCategory(rows);
    const diff=prev>0?Math.round((total-prev)/prev*100):null;
    out.push({id:`weekly-${today}`,icon:'📊',title:prefs.hideAmounts?'Your week in money':`This week spent ${money(total)}`,body:prefs.hideAmounts?'Tap to see this week.':total===0?'No expenses recorded this week.':`${top?`Top: ${top[0]} ${money(top[1])}`:''}${diff!==null?` · ${Math.abs(diff)}% ${diff<=0?'less':'more'} than last week`:''}.`,target:'reports'});
  }
  if (prefs.monthly && now.getDate()===1) {
    const last=new Date(now.getFullYear(),now.getMonth()-1,1); const lm=key(last).slice(0,7);
    const monthName=last.toLocaleString('en-IN',{month:'long'});
    const inc=sum((data.income||[]).filter((e:any)=>String(e.date).slice(0,7)===lm));
    const expRows=(data.expenses||[]).filter((e:any)=>String(e.date).slice(0,7)===lm);
    const exp=sum(expRows); const top=topCategory(expRows);
    out.push({id:`monthly-${today.slice(0,7)}`,icon:'🗓️',title:`${monthName} report ready`,body:prefs.hideAmounts?`Tap to see your ${monthName} income and expenses.`:`Income ${money(inc)} · spent ${money(exp)} · ${inc-exp>=0?`kept ${money(inc-exp)}`:`overspent ${money(exp-inc)}`}${top?` · top ${top[0]} ${money(top[1])}`:''}.`,target:'reports'});
  }
  return out.sort((a,b)=>Number(b.urgent||false)-Number(a.urgent||false));
}
