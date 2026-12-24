# Razorpay payments — setup (env names only, no secret values here)

Standard ₹49/month, Premium ₹119/3 months. One-time payment, manual
renewal, **no autopay**. Live festival offer (e.g. Christmas 40% →
₹29 / ₹71) and locked Notify-me prices are honoured server-side for
the first payment; renewal is regular price unless a festival is live.

## 1. Database
Run `supabase/migrations/20261224220000_razorpay_payments.sql` in the
Supabase SQL editor (project `vlafgohsqzhzqtcmlapt`).

## 2. Edge function secrets (Supabase → Edge Functions → Secrets)
Set these names; values come from Razorpay Dashboard → Settings → API Keys:

- `RAZORPAY_KEY_ID` — key id (`rzp_test_…` first, then `rzp_live_…`)
- `RAZORPAY_KEY_SECRET` — key secret (server only, never in the app)
- `RAZORPAY_WEBHOOK_SECRET` — the secret you type when creating the webhook

No `VITE_` variable is needed: the create-order function returns the
public key id to Checkout.

## 3. Webhook (Razorpay Dashboard → Settings → Webhooks)
- URL: `https://vlafgohsqzhzqtcmlapt.supabase.co/functions/v1/razorpay-webhook`
- Secret: same value as `RAZORPAY_WEBHOOK_SECRET`
- Events: `payment.captured`, `payment.failed`, `order.paid`

## 4. Test before live money
1. Use **test** keys. In the NJ test account (`njaiart12@gmail.com`)
   open Subscription → Buy Standard. Pay with Razorpay's test UPI/card.
2. Check: plan becomes Standard with expiry 1 month ahead, payment
   history shows ₹29 (Christmas) / ₹49, Admin → Payments shows the row.
3. Buy again (early renewal): expiry extends by 1 month, no days lost.
4. Cancel checkout once: plain "cancelled" message, Try again works,
   only one order row is reused.
5. Razorpay Dashboard → Webhooks: deliveries show 200.
6. Swap to live keys, repeat one small real payment, refund it from
   Razorpay if needed (refund does not auto-downgrade the plan).

## How it stays correct
- Price is resolved in `razorpay-create-order`; the browser never
  sends an amount.
- `razorpay-verify-payment` checks the Checkout signature and fetches
  the payment from Razorpay before activating.
- Webhook + verify both call idempotent `activate_paid_plan()` —
  double-tap, retries and closed browsers cannot double-extend.
- Expiry flips the plan back to Free (push cron + Subscription open);
  data is never deleted. Reminders at 7/3/1/0 days, push + Home banner.
