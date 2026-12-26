// Retry invoice email for the signed-in user's own paid order.
// Idempotent: claim_invoice_email() ensures exactly one send.
// @ts-nocheck
import { createClient } from 'jsr:@supabase/supabase-js@2';
import { cors, json } from '../_shared/razorpay.ts';
import { sendInvoiceEmail } from '../_shared/invoice.ts';
Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  const token = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '').trim();
  if (!token) return json({ error: 'Sign in first.' }, 401);
  const url = Deno.env.get('SUPABASE_URL')!;
  const anon = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: `Bearer ${token}` } }, auth: { autoRefreshToken: false, persistSession: false } });
  const { data: userData } = await anon.auth.getUser(token);
  const user = userData?.user;
  if (!user) return json({ error: 'Session is invalid.' }, 401);
  let body: any = {}; try { body = await req.json(); } catch { /* below */ }
  const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { autoRefreshToken: false, persistSession: false } });
  const { data: row } = await admin.from('payment_orders').select('id,user_id,status').eq('id', String(body?.order_id || '')).maybeSingle();
  if (!row || row.user_id !== user.id || row.status !== 'paid') return json({ error: 'Paid payment not found.' }, 404);
  const result = await sendInvoiceEmail(admin, row.id, true);
  return json({ ok: result.ok, sent: Boolean(result.sent), skipped: Boolean(result.skipped) });
});
