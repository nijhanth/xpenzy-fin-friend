// @ts-nocheck
import { createClient } from 'jsr:@supabase/supabase-js@2';
import webpush from 'npm:web-push@3.6.7';

const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-cron-secret' };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

function localParts(timezone: string) {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', weekday: 'short' }).formatToParts(new Date());
  const get = (t: string) => parts.find((p) => p.type === t)?.value || '';
  return { date: `${get('year')}-${get('month')}-${get('day')}`, time: `${get('hour')}:${get('minute')}`, hour: Number(get('hour')), day: Number(get('day')), weekday: get('weekday') };
}
const addDays = (date: string, days: number) => { const d = new Date(`${date}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + days); return d.toISOString().slice(0, 10); };
// Send window (Batch 4): a scheduled alert may go out within ±30
// minutes of its target time instead of only in the exact target
// minute, so one delayed/skipped cron tick no longer silently drops
// that day's alert. push_send_log dedupe keys still guarantee a
// single send per alert per period. The window does not wrap across
// midnight (23:50 target never fires at 00:10 next day — wrong day's
// data, and it would consume the next day's dedupe key). Keep in
// step with isWithinSendWindow in src/lib/notificationRules.ts.
const minutesOfDay = (time: string) => {
  const match = /^(\d{1,2}):(\d{2})/.exec(String(time || '').trim());
  if (!match) return null;
  const hours = Number(match[1]); const minutes = Number(match[2]);
  return hours > 23 || minutes > 59 ? null : hours * 60 + minutes;
};
const inSendWindow = (localTime: string, targetTime: string, windowMinutes = 30) => {
  const now = minutesOfDay(localTime); const target = minutesOfDay(targetTime);
  return now !== null && target !== null && Math.abs(now - target) <= windowMinutes;
};
const money = (v: number) => `₹${Math.round(v).toLocaleString('en-IN')}`;
const sum = (rows: any[]) => (rows || []).reduce((s: number, e: any) => s + Number(e.amount || 0), 0);
const topCategory = (rows: any[]) => {
  const by = new Map<string, number>();
  (rows || []).forEach((e: any) => { const c = e.custom_category || e.category || 'Other'; by.set(c, (by.get(c) || 0) + Number(e.amount || 0)); });
  return [...by.entries()].sort((a, b) => b[1] - a[1])[0] as [string, number] | undefined;
};

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const cronSecret = Deno.env.get('PUSH_CRON_SECRET');
  if (!cronSecret || req.headers.get('x-cron-secret') !== cronSecret) return json({ error: 'unauthorized' }, 401);
  const vapidPublic = Deno.env.get('VAPID_PUBLIC_KEY');
  const vapidPrivate = Deno.env.get('VAPID_PRIVATE_KEY');
  if (!vapidPublic || !vapidPrivate) return json({ error: 'VAPID keys not set' }, 500);
  webpush.setVapidDetails('mailto:support@xpenzy.in', vapidPublic, vapidPrivate);
  const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  // Paid-plan expiry: flip expired Standard/Premium back to Free on
  // every run, so limits/ads follow the real plan even if the user
  // never opens the app. Data is untouched; renewal restores limits.
  const { error: expireError } = await supabase.rpc('expire_due_subscriptions');
  if (expireError) console.error('expire_due_subscriptions', expireError.message);
  const { data: prefsList, error } = await supabase.from('notification_preferences').select('*');
  if (error) return json({ error: error.message }, 500);
  let sent = 0; const failures: string[] = [];

  for (const prefs of prefsList || []) {
    const local = localParts(prefs.timezone || 'Asia/Kolkata');
    const quiet = prefs.quiet_hours && (local.hour >= 22 || local.hour < 7);
    const dailyTime = String(prefs.daily_time || '21:00').slice(0, 5);
    const hide = !!prefs.hide_amounts;
    const messages: { key: string; title: string; body: string; url: string; reminderId?: string }[] = [];

    // Expenses are fetched once, only at the times a message can be built.
    const needExpenses = (prefs.daily && inSendWindow(local.time, dailyTime))
      || (prefs.budgets && (inSendWindow(local.time, '09:00') || inSendWindow(local.time, dailyTime)))
      || (!quiet && prefs.weekly && local.weekday === 'Sun' && inSendWindow(local.time, '19:00'))
      || (!quiet && prefs.monthly && local.day === 1 && inSendWindow(local.time, '09:00'));
    let expenses: any[] = [];
    if (needExpenses) {
      // NOTE: the table is expense_entries (not "expenses") — reading the wrong
      // table made every daily push fall back to the generic prompt.
      const { data, error: expError } = await supabase.from('expense_entries')
        .select('amount,category,custom_category,date')
        .eq('user_id', prefs.user_id).gte('date', addDays(local.date, -370)).lte('date', local.date);
      if (expError) failures.push(`expense_entries: ${expError.message}`);
      expenses = data || [];
    }
    const on = (d: string) => expenses.filter((e: any) => String(e.date).slice(0, 10) === d);

    // Chosen daily time always wins over quiet hours.
    if (prefs.daily && inSendWindow(local.time, dailyTime)) {
      const todayRows = on(local.date);
      const total = sum(todayRows);
      if (total > 0) {
        const top = topCategory(todayRows);
        messages.push({
          key: `daily-${local.date}`,
          title: hide ? `Today: ${todayRows.length} expense${todayRows.length === 1 ? '' : 's'} recorded` : `Today spent ${money(total)}`,
          body: hide ? 'Missed anything? Tap to add.' : `${todayRows.length} entr${todayRows.length === 1 ? 'y' : 'ies'}${top ? ` · biggest ${top[0]} ${money(top[1])}` : ''}. Missed anything?`,
          url: '/app',
        });
      } else {
        const yesterdayTotal = sum(on(addDays(local.date, -1)));
        messages.push({
          key: `daily-${local.date}`,
          title: 'No expense added today',
          body: !hide && yesterdayTotal > 0
            ? `Yesterday you spent ${money(yesterdayTotal)}. Add today's, or mark no-spend.`
            : 'Add it now so your budget stays correct, or mark no-spend.',
          url: '/app',
        });
      }
    }

    if (prefs.reminders && inSendWindow(local.time, '09:00')) {
      const { data: notes } = await supabase.from('notes').select('id,title,amount,due_date,is_completed')
        .eq('user_id', prefs.user_id).eq('is_completed', false)
        .gte('due_date', addDays(local.date, -30)).lte('due_date', addDays(local.date, 1));
      for (const note of notes || []) {
        const due = String(note.due_date).slice(0, 10);
        const amountText = Number(note.amount) > 0 && !hide ? ` ${money(Number(note.amount))}` : '';
        if (due < local.date) {
          const late = Math.round((Date.parse(`${local.date}T12:00:00Z`) - Date.parse(`${due}T12:00:00Z`)) / 86400000);
          messages.push({ key: `reminder-overdue-${note.id}-${local.date}`, title: `${note.title} overdue${amountText}`, body: `${late} day${late === 1 ? '' : 's'} late · was due ${due}. Tap to open this reminder.`, url: `/app?screen=notes&reminder=${encodeURIComponent(note.id)}`, reminderId: note.id });
        } else {
          const when = due === local.date ? 'due today' : 'due tomorrow';
          messages.push({ key: `reminder-${note.id}-${local.date}`, title: `${note.title} ${when}${amountText}`, body: due === local.date ? 'Tap to open this reminder and mark it paid.' : 'Keep the amount ready. Tap to open this reminder.', url: `/app?screen=notes&reminder=${encodeURIComponent(note.id)}`, reminderId: note.id });
        }
      }
    }

    // Budget alerts: category + spent/limit + over/left amount. Checked at
    // 09:00 and the chosen daily time; dedupe key stops repeats per period.
    if (prefs.budgets && (inSendWindow(local.time, '09:00') || inSendWindow(local.time, dailyTime))) {
      const { data: budgets, error: budgetError } = await supabase.from('budget_categories')
        .select('id,category,limit_amount,period,year,month,linked_type').eq('user_id', prefs.user_id);
      if (budgetError) failures.push(`budget_categories: ${budgetError.message}`);
      const month = local.date.slice(0, 7); const year = local.date.slice(0, 4);
      const d = new Date(`${local.date}T12:00:00Z`);
      const weekStart = addDays(local.date, -d.getUTCDay());
      const norm = (v?: string) => (v || '').trim().toLowerCase().replace(/s$/, '');
      const alerts: { pct: number; message: { key: string; title: string; body: string; url: string } }[] = [];
      for (const b of budgets || []) {
        if (!['monthly', 'weekly', 'yearly'].includes(b.period)) continue;
        if (b.linked_type && b.linked_type !== 'expenses') continue;
        const limit = Number(b.limit_amount || 0); if (!limit) continue;
        const inPeriod = (date: string) => b.period === 'monthly' ? date.slice(0, 7) === month
          : b.period === 'yearly' ? date >= `${b.year ?? year}-${String((b.month ?? 0) + 1).padStart(2, '0')}-01` && date < `${Number(b.year ?? year) + 1}-${String((b.month ?? 0) + 1).padStart(2, '0')}-01`
          : date >= weekStart && date <= addDays(weekStart, 6);
        const spent = sum(expenses.filter((e: any) => (norm(e.category) === norm(b.category) || norm(e.custom_category) === norm(b.category)) && inPeriod(String(e.date).slice(0, 10))));
        const pct = Math.round(spent / limit * 100);
        const periodKey = b.period === 'monthly' ? month : b.period === 'yearly' ? year : weekStart;
        const leftLabel = b.period === 'monthly' ? 'left this month' : b.period === 'yearly' ? 'left this year' : 'left this week';
        if (pct >= 100) alerts.push({ pct, message: { key: `budget-crossed-${b.id}-${periodKey}`, title: `${b.category} budget over${hide ? '' : ` by ${money(spent - limit)}`}`, body: hide ? `${pct}% of your ${b.period} budget used.` : `${money(spent)} spent of ${money(limit)} ${b.period} budget · ${pct}% used.`, url: '/app' } });
        else if (pct >= 80) alerts.push({ pct, message: { key: `budget-80-${b.id}-${periodKey}`, title: `${b.category} budget ${pct}% used`, body: hide ? `Near your ${b.period} limit.` : `${money(spent)} of ${money(limit)} · ${money(limit - spent)} ${leftLabel}.`, url: '/app' } });
      }
      // Worst first, max 3 at a time so one check never floods the lock screen.
      messages.push(...alerts.sort((a, b) => b.pct - a.pct).slice(0, 3).map((a) => a.message));
    }

    // Savings goals near / at target, named with the amount still left.
    if (prefs.savings_investment && inSendWindow(local.time, '09:00')) {
      const { data: goals } = await supabase.from('savings_goals')
        .select('id,name,target,current,status').eq('user_id', prefs.user_id);
      for (const g of goals || []) {
        const target = Number(g.target || 0); if (!target || g.status === 'completed') continue;
        const saved = Number(g.current || 0);
        const pct = Math.round(saved / target * 100);
        if (pct >= 100) messages.push({ key: `savings-done-${g.id}`, title: `${g.name} goal completed 🎉`, body: hide ? 'Target reached. Well done!' : `${money(saved)} saved of ${money(target)} target. Well done!`, url: '/app' });
        else if (pct >= 80) messages.push({ key: `savings-near-${g.id}-${Math.floor(pct / 10) * 10}`, title: `${g.name} ${pct}% saved`, body: hide ? 'Almost there — tap to see what is left.' : `${money(saved)} of ${money(target)} · only ${money(target - saved)} left.`, url: '/app' });
      }
    }

    if (!quiet && prefs.weekly && local.weekday === 'Sun' && inSendWindow(local.time, '19:00')) {
      const start = addDays(local.date, -6);
      const rows = expenses.filter((e: any) => String(e.date).slice(0, 10) >= start);
      const prev = sum(expenses.filter((e: any) => { const date = String(e.date).slice(0, 10); return date >= addDays(local.date, -13) && date < start; }));
      const total = sum(rows); const top = topCategory(rows);
      const diff = prev > 0 ? Math.round((total - prev) / prev * 100) : null;
      messages.push({
        key: `weekly-${local.date}`,
        title: hide ? 'Your week in money' : `This week spent ${money(total)}`,
        body: hide ? 'Tap to see this week.' : total === 0 ? 'No expenses recorded this week.'
          : `${top ? `Top: ${top[0]} ${money(top[1])}` : ''}${diff !== null ? ` · ${Math.abs(diff)}% ${diff <= 0 ? 'less' : 'more'} than last week` : ''}.`,
        url: '/app',
      });
    }

    if (!quiet && prefs.monthly && local.day === 1 && inSendWindow(local.time, '09:00')) {
      const last = new Date(`${local.date}T12:00:00Z`); last.setUTCDate(0);
      const lm = last.toISOString().slice(0, 7);
      const monthName = last.toLocaleString('en-IN', { month: 'long', timeZone: 'UTC' });
      const expRows = expenses.filter((e: any) => String(e.date).slice(0, 7) === lm);
      const exp = sum(expRows); const top = topCategory(expRows);
      const { data: incomeRows } = await supabase.from('income_entries').select('amount')
        .eq('user_id', prefs.user_id).gte('date', `${lm}-01`).lte('date', last.toISOString().slice(0, 10));
      const inc = sum(incomeRows || []);
      messages.push({
        key: `monthly-${local.date.slice(0, 7)}`,
        title: `${monthName} report ready`,
        body: hide ? `Tap to see your ${monthName} income and expenses.`
          : `Income ${money(inc)} · spent ${money(exp)} · ${inc - exp >= 0 ? `kept ${money(inc - exp)}` : `overspent ${money(exp - inc)}`}${top ? ` · top ${top[0]} ${money(top[1])}` : ''}.`,
        url: '/app',
      });
    }

    // Plan renewal reminders at 09:00 local, 7 / 3 / 1 / 0 days before
    // expiry (IST calendar days). Manual renewal, no autopay -- the
    // message says so. Dedupe key includes the expiry date, so an
    // early renewal (new expiry) gets its own fresh reminders.
    if (prefs.reminders && inSendWindow(local.time, '09:00')) {
      const { data: subRow } = await supabase.from('user_subscriptions')
        .select('plan, plan_expires_at').eq('user_id', prefs.user_id).maybeSingle();
      if (subRow && subRow.plan !== 'free' && subRow.plan_expires_at) {
        const expiryDate = localParts('Asia/Kolkata').date === local.date
          ? new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(subRow.plan_expires_at))
          : new Intl.DateTimeFormat('en-CA', { timeZone: prefs.timezone || 'Asia/Kolkata' }).format(new Date(subRow.plan_expires_at));
        const daysLeft = Math.round((Date.parse(`${expiryDate}T12:00:00Z`) - Date.parse(`${local.date}T12:00:00Z`)) / 86400000);
        if ([7, 3, 1, 0].includes(daysLeft)) {
          const planName = subRow.plan === 'standard' ? 'Standard' : 'Premium';
          messages.push({
            key: `plan-expiry-${daysLeft}-${expiryDate}`,
            title: daysLeft === 0 ? `${planName} ends today` : `${planName} ends in ${daysLeft} day${daysLeft === 1 ? '' : 's'}`,
            body: 'Renew manually in Subscription — no autopay, money is never taken automatically. Your data stays safe either way.',
            url: '/app?screen=subscription',
          });
        }
      }
    }

    if (!messages.length) continue;

    const { data: subs } = await supabase.from('push_subscriptions').select('*').eq('user_id', prefs.user_id);
    if (!subs?.length) continue;
    for (const message of messages) {
      const { error: logError } = await supabase.from('push_send_log').insert({ user_id: prefs.user_id, dedupe_key: message.key });
      if (logError) continue; // already sent
      for (const sub of subs) {
        try {
          // Sound choice is per phone (push_subscriptions row),
          // falling back to the account preference, then mobile
          // default. The service worker turns this into the silent
          // flag. No sound file is sent (no binary asset); the
          // selected tone itself is WebAudio-only while the app is open.
          const validSoundChoices = ['app', 'coin', 'bell', 'pop', 'silent'];
          const soundChoice = validSoundChoices.includes(sub.sound_choice)
            ? sub.sound_choice
            : validSoundChoices.includes(prefs.sound_choice) ? prefs.sound_choice : 'mobile';
          await webpush.sendNotification(
            { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
            JSON.stringify({
              title: message.title, body: message.body, tag: message.key,
              soundChoice,
              silent: soundChoice === 'silent',
              data: { url: message.url, reminderId: message.reminderId },
            }),
          );
          sent++;
        } catch (e: any) {
          failures.push(String(e?.statusCode || e?.message || e));
          if (e?.statusCode === 404 || e?.statusCode === 410) await supabase.from('push_subscriptions').delete().eq('id', sub.id);
        }
      }
    }
  }
  return json({ ok: true, sent, failures });
});
