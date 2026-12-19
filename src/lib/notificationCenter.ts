import { database } from '@/lib/database';
import type { FinancialData } from '@/types/financial';

export interface NotificationPrefs {
  reminders: boolean; budgets: boolean; daily: boolean; weekly: boolean; monthly: boolean;
  savingsInvestment: boolean; dailyTime: string; quietHours: boolean; hideAmounts: boolean;
}
export const defaultNotificationPrefs: NotificationPrefs = {
  reminders: true, budgets: true, daily: true, weekly: true, monthly: false,
  savingsInvestment: false, dailyTime: '21:00', quietHours: true, hideAmounts: false,
};
const PREFS_KEY = 'xpenzy-notification-prefs';
const READ_KEY = 'xpenzy-notification-read';
const NOSPEND_KEY = 'xpenzy-no-spend-dates';
export const loadNotificationPrefs = (): NotificationPrefs => {
  try { return { ...defaultNotificationPrefs, ...JSON.parse(localStorage.getItem(PREFS_KEY) || '{}') }; }
  catch { return defaultNotificationPrefs; }
};
export const saveNotificationPrefs = (prefs: NotificationPrefs) => localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
export const loadReadIds = (): string[] => { try { return JSON.parse(localStorage.getItem(READ_KEY) || '[]'); } catch { return []; } };
export const saveReadIds = (ids: string[]) => localStorage.setItem(READ_KEY, JSON.stringify(ids.slice(-200)));
export const loadNoSpendDates = (): string[] => { try { return JSON.parse(localStorage.getItem(NOSPEND_KEY) || '[]'); } catch { return []; } };
export const markNoSpend = (date: string) => {
  const dates = Array.from(new Set([...loadNoSpendDates(), date]));
  localStorage.setItem(NOSPEND_KEY, JSON.stringify(dates));
};
export interface AppNotification {
  id: string; icon: string; title: string; body: string; target: string;
  action?: 'add-expense' | 'no-spend'; actionDate?: string; urgent?: boolean;
}
const key = (d: Date) => `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
const money = (v: number) => `₹${Math.round(v).toLocaleString('en-IN')}`;

export async function buildNotifications(data: FinancialData, prefs: NotificationPrefs): Promise<AppNotification[]> {
  const now = new Date(); const today = key(now);
  const tomorrow = new Date(now); tomorrow.setDate(now.getDate()+1);
  const yesterday = new Date(now); yesterday.setDate(now.getDate()-1);
  const out: AppNotification[] = [];
  const amt = (v:number) => prefs.hideAmounts ? '' : ` ${money(v)}`;

  if (prefs.reminders) {
    try {
      const notes = await database.notes.getAll();
      notes.filter(note=>!note.is_completed).forEach(note=>{
        const due = String(note.due_date||'').slice(0,10);
        if (due < today) out.push({id:`reminder-overdue-${note.id}-${today}`,icon:'⚠️',title:`${note.title} overdue`,body:`Was due ${due}.${Number(note.amount)>0?` Amount${amt(Number(note.amount))}.`:''}`,target:'calendar',urgent:true});
        else if (due===today) out.push({id:`reminder-today-${note.id}`,icon:'🔔',title:`${note.title} due today`,body:Number(note.amount)>0?`Amount${amt(Number(note.amount))}. Tap to open Calendar.`:'Tap to open Calendar.',target:'calendar',urgent:true});
        else if (due===key(tomorrow)) out.push({id:`reminder-tomorrow-${note.id}`,icon:'🔔',title:`${note.title} due tomorrow`,body:Number(note.amount)>0?`Amount${amt(Number(note.amount))}.`:'Plan for tomorrow.',target:'calendar'});
      });
    } catch { /* notes unavailable */ }
  }

  if (prefs.budgets) {
    const month = today.slice(0,7);
    data.budgets.filter(b=>b.period==='monthly' && (!b.linked_type || b.linked_type==='expenses')).forEach(b=>{
      const norm=(v?:string)=>(v||'').trim().toLowerCase().replace(/s$/,''); const spent=data.expenses.filter(e=>(norm(e.category)===norm(b.category)||norm(e.customCategory)===norm(b.category)) && String(e.date).slice(0,7)===month).reduce((sum,e)=>sum+Number(e.amount||0),0);
      const limit=Number(b.limit_amount||0); if(!limit) return;
      const pct=Math.round(spent/limit*100);
      if(pct>=100) out.push({id:`budget-crossed-${b.id}-${month}`,icon:'🎯',title:`${b.category} budget crossed`,body:`${pct}% used.${prefs.hideAmounts?'':` ${money(spent-limit)} over.`}`,target:'budget',urgent:true});
      else if(pct>=80) out.push({id:`budget-80-${b.id}-${month}`,icon:'🎯',title:`${b.category} budget ${pct}% used`,body:prefs.hideAmounts?'Tap to check remaining amount.':`${money(limit-spent)} left this month.`,target:'budget'});
    });
  }

  if (prefs.daily) {
    const [h,m]=prefs.dailyTime.split(':').map(Number);
    const afterTime = now.getHours()>h || (now.getHours()===h && now.getMinutes()>=m);
    const noSpend=loadNoSpendDates();
    const todayExpenses=data.expenses.filter(e=>String(e.date).slice(0,10)===today);
    const yesterdayExpenses=data.expenses.filter(e=>String(e.date).slice(0,10)===key(yesterday));
    if (afterTime && !todayExpenses.length && !noSpend.includes(today)) {
      out.push({id:`daily-missing-${today}`,icon:'🌙',title:'Did you spend anything today?',body:'Add it now so your budget stays correct, or mark no-spend.',target:'expenses',action:'add-expense',actionDate:today});
    } else if (afterTime && todayExpenses.length) {
      const total=todayExpenses.reduce((sum,e)=>sum+Number(e.amount||0),0);
      out.push({id:`daily-summary-${today}`,icon:'🌙',title:prefs.hideAmounts?'Today expenses recorded':`Today recorded: ${money(total)}`,body:'Missed anything? Tap to add.',target:'expenses',action:'add-expense',actionDate:today});
    }
    if (now.getHours()<12 && !yesterdayExpenses.length && !noSpend.includes(key(yesterday))) {
      out.push({id:`daily-yesterday-${key(yesterday)}`,icon:'🗓️',title:'Yesterday expenses not added',body:'Add yesterday’s spending, or mark it as no-spend day.',target:'expenses',action:'add-expense',actionDate:key(yesterday)});
    }
  }

  if (prefs.weekly && now.getDay()===0 && now.getHours()>=19) {
    const start=new Date(now); start.setDate(now.getDate()-6);
    const total=data.expenses.filter(e=>String(e.date).slice(0,10)>=key(start)).reduce((sum,e)=>sum+Number(e.amount||0),0);
    out.push({id:`weekly-${today}`,icon:'📊',title:'Weekly report ready',body:prefs.hideAmounts?'Tap to see this week.':`This week recorded spending ${money(total)}.`,target:'reports'});
  }
  if (prefs.monthly && now.getDate()===1) {
    out.push({id:`monthly-${today.slice(0,7)}`,icon:'🗓️',title:'Monthly report ready',body:'Tap to see last month income, expenses and savings.',target:'reports'});
  }
  return out;
}
