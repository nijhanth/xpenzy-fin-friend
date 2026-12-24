// Self-healing payment check: if money was deducted but the plan did
// not activate (verify call lost, webhook missed/secret mismatch,
// browser closed), this finds the signed-in user's own unpaid orders,
// asks Razorpay directly whether they were paid, and activates through
// the same idempotent activate_paid_plan(). Never creates an order and
// never charges -- safe to call on every Subscription open and before
// every Buy/Try again, so a paid user is never charged twice.
// @ts-nocheck
import { createClient } from 'jsr:@supabase/supabase-js@2';
import { cors, json, razorpayKeys, razorpayApi } from '../_shared/razorpay.ts';
import { sendInvoiceEmail } from '../_shared/invoice.ts';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  const { keyId, keySecret } = razorpayKeys();
  if (!keyId || !keySecret) return json({ ok: true, activated: false, reason: 'not_configured' });

  const token = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '').trim();
  if (!token) return json({ error: 'Sign in.' }, 401);

  const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
  const anon = createClient(supabaseUrl, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const { data: userData, error: userError } = await anon.auth.getUser(token);
  const user = userData?.user;
  if (userError || !user) return json({ error: 'Session is invalid. Sign in again.' }, 401);

  const admin = createClient(supabaseUrl, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  // Own orders that Razorpay may have collected but we never marked
  // paid. 'failed' included: a payment.failed webhook can land before
  // a later successful attempt on the same order captures.
  const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
  const { data: orders, error: ordersError } = await admin
    .from('payment_orders')
    .select('id, plan, amount_paise, status, razorpay_order_id, created_at')
    .eq('user_id', user.id)
    .in('status', ['created', 'failed'])
    .not('razorpay_order_id', 'is', null)
    .gte('created_at', since)
    .order('created_at', { ascending: false })
    .limit(10);
  if (ordersError) {
    console.error('reconcile orders query failed', ordersError.message);
    return json({ ok: true, activated: false, reason: 'query_failed' });
  }

  let activated: any = null;
  for (const order of orders || []) {
    const fetched = await razorpayApi(
      `/orders/${encodeURIComponent(order.razorpay_order_id)}/payments`,
    );
    if (!fetched.ok) continue; // e.g. test-mode order under live keys
    const items = fetched.data?.items || [];
    const paid = items.find((p: any) =>
      ['captured', 'authorized'].includes(p.status)
      && Number(p.amount) === Number(order.amount_paise)
      && p.currency === 'INR');
    if (!paid) continue;

    const { data, error } = await admin.rpc('activate_paid_plan', {
      p_order_id: order.id,
      p_razorpay_payment_id: paid.id,
      p_payment_method: paid.method || null,
    });
    if (error) {
      console.error('reconcile activate failed', order.id, error.message);
      continue;
    }
    try { await sendInvoiceEmail(admin, order.id); } catch { /* retry paths exist */ }
    activated = { plan: order.plan, order_id: order.id, ...data };
    break; // one activation per call; next open reconciles any other
  }

  return json({ ok: true, activated: Boolean(activated), ...(activated || {}) });
});
