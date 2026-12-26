// Create a Razorpay order for Standard / Premium. The price is resolved
// HERE on the server -- regular price from subscription_plan_prices,
// lowered by a live festival offer or the user's locked Notify-me price
// (whichever is lower). The client only sends the plan name, never an
// amount, so a tampered client cannot pay less. One-time payment,
// manual renewal, no autopay.
//
// Env names only: RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET (+ Supabase
// SUPABASE_URL / SUPABASE_ANON_KEY / SUPABASE_SERVICE_ROLE_KEY).
// @ts-nocheck
import { createClient } from 'jsr:@supabase/supabase-js@2';
import {
  cors, json, razorpayKeys, razorpayApi,
  PLAN_FALLBACK, isPaidPlan, offerPriceInr,
} from '../_shared/razorpay.ts';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  const { keyId, keySecret } = razorpayKeys();
  // Mode from the current key prefix: rzp_live_... or rzp_test_...
  const keyMode = keyId.startsWith('rzp_live_') ? 'live'
    : keyId.startsWith('rzp_test_') ? 'test' : '';
  if (!keyId || !keySecret || !keyMode) {
    return json({ error: 'Payments are not switched on yet. Please try again later.' }, 503);
  }

  const token = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '').trim();
  if (!token) return json({ error: 'Sign in to buy a plan.' }, 401);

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
  const plan = body?.plan;
  if (!isPaidPlan(plan)) return json({ error: 'Choose Standard or Premium.' }, 400);

  const admin = createClient(supabaseUrl, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  // Current plan: buying a lower plan while a higher one is still active
  // is blocked (no days silently lost). Same-plan early renewal extends;
  // upgrade starts today. Both are handled in activate_paid_plan().
  const { data: sub } = await admin
    .from('user_subscriptions')
    .select('plan, plan_expires_at')
    .eq('user_id', user.id)
    .maybeSingle();
  const activePlan = sub?.plan_expires_at && new Date(sub.plan_expires_at) > new Date()
    ? sub.plan : 'free';
  if (activePlan === 'premium' && plan === 'standard') {
    return json({
      error: `Premium is active till ${new Date(sub.plan_expires_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' })}. You can buy Standard after it ends.`,
    }, 409);
  }

  // Regular price (admin-editable), fallback to Rs.49 / Rs.119.
  const { data: priceRow } = await admin
    .from('subscription_plan_prices')
    .select('monthly_price_inr, billing_period_months')
    .eq('plan', plan)
    .maybeSingle();
  const regularInr = Number(priceRow?.monthly_price_inr) > 0
    ? Number(priceRow.monthly_price_inr) : PLAN_FALLBACK[plan].priceInr;
  const months = [1, 3].includes(priceRow?.billing_period_months)
    ? priceRow.billing_period_months : PLAN_FALLBACK[plan].months;

  // Live festival offer (active + inside window).
  const nowIso = new Date().toISOString();
  const { data: festival } = await admin
    .from('festival_offers')
    .select('id, name, discount_percent')
    .eq('is_active', true)
    .lte('starts_at', nowIso)
    .gte('ends_at', nowIso)
    .order('discount_percent', { ascending: false })
    .limit(1)
    .maybeSingle();

  // Locked Notify-me price (first payment only, honoured after 1 Jan).
  const { data: lock } = await admin
    .from('paid_plan_interests')
    .select('id, standard_price_inr, premium_price_inr')
    .eq('user_id', user.id)
    .eq('status', 'locked')
    .order('locked_at', { ascending: true })
    .limit(1)
    .maybeSingle();

  // Festival-only offers: festival discount (whole rupees) or the
  // user's locked Notify-me price if lower. Same as plan page/Admin.
  let amountInr = regularInr;
  let discountSource = 'regular';
  let festivalOfferId = null;
  let priceLockId = null;

  if (festival && Number(festival.discount_percent) > 0) {
    const festivalInr = offerPriceInr(regularInr, Number(festival.discount_percent));
    if (festivalInr < amountInr) {
      amountInr = festivalInr;
      discountSource = 'festival';
      festivalOfferId = festival.id;
    }
  }
  if (lock) {
    const lockInr = Number(plan === 'standard' ? lock.standard_price_inr : lock.premium_price_inr);
    // Strictly lower only: an equal lock stays unused for a later
    // payment instead of being redeemed at the same price.
    if (lockInr > 0 && lockInr < amountInr) {
      amountInr = lockInr;
      discountSource = 'price_lock';
      priceLockId = lock.id;
      festivalOfferId = null;
    }
  }

  const amountPaise = Math.round(amountInr * 100);

  // Idempotent double-tap / retry: reuse a fresh unpaid order for the
  // same user + plan + amount instead of creating a second Razorpay order.
  const { data: existing } = await admin
    .from('payment_orders')
    .select('id, razorpay_order_id, amount_paise, regular_amount_paise, discount_source')
    .eq('user_id', user.id)
    .eq('plan', plan)
    .eq('amount_paise', amountPaise)
    .eq('status', 'created')
    .not('razorpay_order_id', 'is', null)
    .gte('created_at', new Date(Date.now() - 30 * 60 * 1000).toISOString())
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (existing) {
    // Reuse only if the old order belongs to the CURRENT key mode.
    // An order created with test keys does not exist under live keys
    // (and vice versa), so fetching it with the current keys is the
    // mode check -- returning the current key_id with an old test
    // order is what kept Checkout in Test Mode after the live keys
    // were saved. Orders created from now on also carry key_mode in
    // their Razorpay notes, checked first when present.
    const fetched = await razorpayApi(`/orders/${existing.razorpay_order_id}`);
    const remote = fetched.ok ? fetched.data : null;
    const remoteMode = remote?.notes?.key_mode;
    const modeMismatch = !remote
      || (remoteMode && remoteMode !== keyMode)
      || Number(remote.amount) !== amountPaise
      || remote.currency !== 'INR';
    if (remote?.status === 'paid') {
      // Money received but our row never flipped (lost verify / missed
      // webhook): activate now instead of a dead-end error, and never
      // create a second order that could charge again.
      const payments = await razorpayApi(`/orders/${existing.razorpay_order_id}/payments`);
      const paid = (payments.data?.items || []).find((p: any) =>
        ['captured', 'authorized'].includes(p.status)
        && Number(p.amount) === Number(existing.amount_paise)
        && p.currency === 'INR');
      if (paid) {
        const { error: actError } = await admin.rpc('activate_paid_plan', {
          p_order_id: existing.id,
          p_razorpay_payment_id: paid.id,
          p_payment_method: paid.method || null,
        });
        if (!actError) {
          return json({ error: 'Payment already received — your plan is now active. Reopen Subscription to see it.' }, 409);
        }
        console.error('create-order reconcile activate failed', actError.message);
      }
      return json({ error: 'This payment is already received. Reopen the app to see your plan.' }, 409);
    }
    if (!modeMismatch && ['created', 'attempted'].includes(remote.status)) {
      return json({
        key_id: keyId,
        order_id: existing.razorpay_order_id,
        amount_paise: existing.amount_paise,
        regular_amount_paise: existing.regular_amount_paise,
        discount_source: existing.discount_source,
        currency: 'INR',
        plan,
        billing_months: months,
        email: user.email || '',
        reused: true, key_mode: keyMode,
      });
    }
    // Stale order from the other mode (or wrong amount): retire it so
    // it is never reused again, then fall through and create a fresh
    // order with the current keys. A transient Razorpay error (5xx)
    // does not retire it -- the fresh order below is simply newer.
    if ((!fetched.ok && [400, 401, 403, 404].includes(fetched.status)) || remote) {
      await admin.from('payment_orders')
        .update({ status: 'failed', failure_reason: 'key_mode_changed', updated_at: new Date().toISOString() })
        .eq('id', existing.id)
        .eq('status', 'created');
    }
  }

  const receipt = `xp_${crypto.randomUUID().replace(/-/g, '').slice(0, 24)}`;
  const { data: orderRow, error: insertError } = await admin
    .from('payment_orders')
    .insert({
      user_id: user.id,
      email: user.email || null,
      plan,
      billing_months: months,
      amount_paise: amountPaise,
      regular_amount_paise: Math.round(regularInr * 100),
      discount_source: discountSource,
      festival_offer_id: festivalOfferId,
      price_lock_id: priceLockId,
      receipt,
    })
    .select('id')
    .single();
  if (insertError) return json({ error: 'Could not start payment. Please try again.' }, 500);

  const created = await razorpayApi('/orders', {
    method: 'POST',
    body: JSON.stringify({
      amount: amountPaise,
      currency: 'INR',
      receipt,
      notes: { user_id: user.id, plan, payment_order_id: orderRow.id, app: 'xpenzy', key_mode: keyMode },
    }),
  });
  if (!created.ok || !created.data?.id) {
    console.error('Razorpay order create failed', created.status, created.data?.error?.description);
    await admin.from('payment_orders')
      .update({ status: 'failed', failure_reason: 'order_create_failed', updated_at: new Date().toISOString() })
      .eq('id', orderRow.id);
    return json({ error: 'Could not start payment. Please try again.' }, 502);
  }

  await admin.from('payment_orders')
    .update({ razorpay_order_id: created.data.id, updated_at: new Date().toISOString() })
    .eq('id', orderRow.id);

  return json({
    key_id: keyId,
    order_id: created.data.id,
    amount_paise: amountPaise,
    regular_amount_paise: Math.round(regularInr * 100),
    discount_source: discountSource,
    currency: 'INR',
    plan,
    billing_months: months,
    email: user.email || '', key_mode: keyMode,
  });
});
