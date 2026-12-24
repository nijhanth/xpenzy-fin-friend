// Verify a Razorpay Checkout success and activate the plan.
// Three checks, all server-side: (1) Checkout signature HMAC,
// (2) payment fetched from Razorpay is captured/authorized for this
// order and amount, (3) the order row belongs to the signed-in user.
// Activation itself is activate_paid_plan() -- idempotent with the
// webhook, so whichever lands first wins and the other is a no-op.
// @ts-nocheck
import { createClient } from 'jsr:@supabase/supabase-js@2';
import {
  cors, json, razorpayKeys, razorpayApi, hmacSha256Hex, timingSafeEqual,
} from '../_shared/razorpay.ts';
import { sendInvoiceEmail } from '../_shared/invoice.ts';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  const { keySecret } = razorpayKeys();
  if (!keySecret) return json({ error: 'Payments are not switched on yet.' }, 503);

  const token = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '').trim();
  if (!token) return json({ error: 'Sign in to confirm payment.' }, 401);

  const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
  const anon = createClient(supabaseUrl, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const { data: userData, error: userError } = await anon.auth.getUser(token);
  const user = userData?.user;
  if (userError || !user) return json({ error: 'Session is invalid. Sign in again.' }, 401);

  let body: any = {};
  try { body = await req.json(); } catch { /* handled below */ }
  const orderId = String(body?.razorpay_order_id || '');
  const paymentId = String(body?.razorpay_payment_id || '');
  const signature = String(body?.razorpay_signature || '');
  if (!orderId || !paymentId || !signature) {
    return json({ error: 'Payment details missing. If money was deducted, it will activate automatically in a few minutes.' }, 400);
  }

  const expected = await hmacSha256Hex(keySecret, `${orderId}|${paymentId}`);
  if (!timingSafeEqual(expected, signature)) {
    return json({ error: 'Payment could not be verified. If money was deducted, contact support@xpenzy.in.' }, 400);
  }

  const admin = createClient(supabaseUrl, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const { data: orderRow } = await admin
    .from('payment_orders')
    .select('id, user_id, plan, amount_paise, status, period_end')
    .eq('razorpay_order_id', orderId)
    .maybeSingle();
  if (!orderRow || orderRow.user_id !== user.id) {
    return json({ error: 'Payment order not found for this account.' }, 404);
  }
  if (orderRow.status === 'paid') {
    await sendInvoiceEmail(admin, orderRow.id);
    return json({ ok: true, already_paid: true, plan: orderRow.plan, period_end: orderRow.period_end });
  }

  // Confirm with Razorpay directly -- never trust the browser alone.
  const payment = await razorpayApi(`/payments/${encodeURIComponent(paymentId)}`);
  const p = payment.data || {};
  if (!payment.ok || p.order_id !== orderId
      || !['captured', 'authorized'].includes(p.status)
      || Number(p.amount) !== Number(orderRow.amount_paise)
      || p.currency !== 'INR') {
    return json({ error: 'Payment is still confirming. Please wait a minute and reopen Subscription.' }, 409);
  }

  const { data: activated, error: activateError } = await admin.rpc('activate_paid_plan', {
    p_order_id: orderRow.id,
    p_razorpay_payment_id: paymentId,
    p_payment_method: p.method || null,
  });
  if (activateError) {
    console.error('activate_paid_plan failed', activateError.message);
    return json({ error: 'Payment received but activation failed. It will retry automatically; contact support@xpenzy.in if the plan does not change.' }, 500);
  }
  await sendInvoiceEmail(admin, orderRow.id);
  return json({ ok: true, ...activated });
});
