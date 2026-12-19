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

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const cronSecret = Deno.env.get('PUSH_CRON_SECRET');
  if (!cronSecret || req.headers.get('x-cron-secret') !== cronSecret) return json({ error: 'unauthorized' }, 401);
  const vapidPublic = Deno.env.get('VAPID_PUBLIC_KEY');
  const vapidPrivate = Deno.env.get('VAPID_PRIVATE_KEY');
  if (!vapidPublic || !vapidPrivate) return json({ error: 'VAPID keys not set' }, 500);
  webpush.setVapidDetails('mailto:support@xpenzy.in', vapidPublic, vapidPrivate);
  const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  const { data: prefsList, error } = await supabase.from('notification_preferences').select('*');
  if (error) return json({ error: error.message }, 500);
  let sent = 0; const failures: string[] = [];

  for (const prefs of prefsList || []) {
    const local = localParts(prefs.timezone || 'Asia/Kolkata');
    const quiet = prefs.quiet_hours && (local.hour >= 22 || local.hour < 7);
    const messages: { key: string; title: string; body: string; url: string }[] = [];

    // Chosen daily time always wins over quiet hours.
    if (prefs.daily && local.time === String(prefs.daily_time || '21:00').slice(0, 5)) {
      const { data: expenses } = await supabase.from('expenses').select('amount').eq('user_id', prefs.user_id).eq('date', local.date);
      const total = (expenses || []).reduce((s: number, e: any) => s + Number(e.amount || 0), 0);
      messages.push(total > 0
        ? { key: `daily-${local.date}`, title: prefs.hide_amounts ? 'Today expenses recorded' : `Today recorded: ₹${Math.round(total).toLocaleString('en-IN')}`, body: 'Missed anything? Tap to add.', url: '/app' }
        : { key: `daily-${local.date}`, title: 'Did you spend anything today?', body: 'Add it now so your budget stays correct, or mark no-spend.', url: '/app' });
    }
    if (prefs.reminders && local.time === '09:00') {
      const { data: notes } = await supabase.from('notes').select('id,title,amount,due_date,is_completed').eq('user_id', prefs.user_id).eq('is_completed', false).in('due_date', [local.date, addDays(local.date, 1)]);
      for (const note of notes || []) {
        const when = String(note.due_date).slice(0, 10) === local.date ? 'due today' : 'due tomorrow';
        messages.push({ key: `reminder-${note.id}-${local.date}`, title: `${note.title} ${when}`, body: Number(note.amount) > 0 && !prefs.hide_amounts ? `Amount ₹${Math.round(Number(note.amount)).toLocaleString('en-IN')}.` : 'Tap to open Xpenzy Calendar.', url: '/app' });
      }
    }
    if (!quiet && prefs.weekly && local.weekday === 'Sun' && local.time === '19:00')
      messages.push({ key: `weekly-${local.date}`, title: 'Weekly report ready', body: 'Tap to see this week spending.', url: '/app' });
    if (!quiet && prefs.monthly && local.day === 1 && local.time === '09:00')
      messages.push({ key: `monthly-${local.date.slice(0, 7)}`, title: 'Monthly report ready', body: 'Tap to see last month income, expenses and savings.', url: '/app' });
    if (!messages.length) continue;

    const { data: subs } = await supabase.from('push_subscriptions').select('*').eq('user_id', prefs.user_id);
    if (!subs?.length) continue;
    for (const message of messages) {
      const { error: logError } = await supabase.from('push_send_log').insert({ user_id: prefs.user_id, dedupe_key: message.key });
      if (logError) continue; // already sent
      for (const sub of subs) {
        try {
          await webpush.sendNotification(
            { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
            JSON.stringify({ title: message.title, body: message.body, tag: message.key, data: { url: message.url } }),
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
