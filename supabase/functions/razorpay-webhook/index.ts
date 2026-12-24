// Razorpay webhook: the safety net when the browser closes mid-payment.
// Verifies X-Razorpay-Signature over the RAW body with
// RAZORPAY_WEBHOOK_SECRET, dedupes by event id, and activates through
// the same idempotent activate_paid_plan() as the verify function.
// Events to enable in Razorpay: payment.captured, payment.failed,
// order.paid. verify_jwt = false (config.toml) -- Razorpay has no JWT;
// the signature is the authentication.
// @ts-nocheck
import { createClient } from 'jsr:@supabase/supabase-js@2';
import { json, razorpayKeys, hmacSha256Hex, timingSafeEqual } from '../_shared/razorpay.ts';
import { sendInvoiceEmail } from '../_shared/invoice.ts';

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  const { webhookSecret } = razorpayKeys();
  if (!webhookSecret) return json({ error: 'Webhook not configured' }, 503);

  const raw = await req.text();
  const signature = req.headers.get('x-razorpay-signature') || '';
  const expected = await hmacSha256Hex(webhookSecret, raw);
  if (!signature || !timingSafeEqual(expected, signature)) {
    return json({ error: 'Invalid signature' }, 400);
  }

  let event: any = {};
  try { event = JSON.parse(raw); } catch { return json({ error: 'Invalid JSON' }, 400); }
  const type = String(event?.event || '');
  const payment = event?.payload?.payment?.entity || {};
  const orderEntity = event?.payload?.order?.entity || {};
  const razorpayOrderId = payment.order_id || orderEntity.id || null;
  const razorpayPaymentId = payment.id || null;
  const eventId = req.headers.get('x-razorpay-event-id')
    || `${type}:${razorpayPaymentId || razorpayOrderId || 'unknown'}`;

  const admin = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
    { auth: { autoRefreshToken: false, persistSession: false } },
  );

  // Dedupe first: a retried delivery returns 200 without re-processing.
  const { error: dedupeError } = await admin.from('payment_webhook_events').insert({
    event_id: eventId,
    event_type: type,
    razorpay_order_id: razorpayOrderId,
    razorpay_payment_id: razorpayPaymentId,
  });
  if (dedupeError) {
    if (dedupeError.code === '23505') return json({ ok: true, duplicate: true });
    console.error('webhook dedupe insert failed', dedupeError.message);
    return json({ error: 'Retry' }, 500); // Razorpay will redeliver
  }

  if (!razorpayOrderId) return json({ ok: true, ignored: type });

  const { data: orderRow } = await admin
    .from('payment_orders')
    .select('id, amount_paise, status')
    .eq('razorpay_order_id', razorpayOrderId)
    .maybeSingle();
  if (!orderRow) return json({ ok: true, ignored: 'unknown order' });

  if ((type === 'payment.captured' || type === 'order.paid') && razorpayPaymentId) {
    if (Number(payment.amount) !== Number(orderRow.amount_paise) || payment.currency !== 'INR') {
      console.error('webhook amount mismatch', razorpayOrderId);
      return json({ ok: true, ignored: 'amount mismatch' });
    }
    const { error } = await admin.rpc('activate_paid_plan', {
      p_order_id: orderRow.id,
      p_razorpay_payment_id: razorpayPaymentId,
      p_payment_method: payment.method || null,
    });
    if (error) {
      // Remove the dedupe row so Razorpay's retry can process again.
      await admin.from('payment_webhook_events').delete().eq('event_id', eventId);
      console.error('webhook activate failed', error.message);
      return json({ error: 'Retry' }, 500);
    }
    await sendInvoiceEmail(admin, orderRow.id);
    return json({ ok: true, activated: true });
  }

  if (type === 'payment.failed' && orderRow.status === 'created') {
    await admin.from('payment_orders').update({
      status: 'failed',
      failure_reason: String(payment.error_description || payment.error_code || 'payment_failed').slice(0, 200),
      updated_at: new Date().toISOString(),
    }).eq('id', orderRow.id).eq('status', 'created');
    return json({ ok: true, failed: true });
  }

  return json({ ok: true, ignored: type });
});
