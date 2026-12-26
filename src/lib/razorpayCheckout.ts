import { supabase } from '@/integrations/supabase/client';

// Razorpay Checkout for Standard / Premium. One-time payment, manual
// renewal -- no autopay. The amount is decided by the
// razorpay-create-order edge function (regular / festival / locked
// price); this client never sends a price. After Checkout succeeds the
// razorpay-verify-payment function checks the signature server-side and
// activates the plan; the webhook is the backup if the browser closes.

export type PaidPlan = 'standard' | 'premium';

export interface CheckoutResult {
  plan: PaidPlan;
  periodEnd: string | null;
  alreadyPaid: boolean;
}

interface CreateOrderResponse {
  key_id: string;
  order_id: string;
  amount_paise: number;
  regular_amount_paise: number;
  discount_source: 'regular' | 'new_member' | 'festival' | 'price_lock';
  currency: string;
  plan: PaidPlan;
  billing_months: number;
  email: string;
  key_mode?: 'live' | 'test';
}

declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => {
      open: () => void;
      on: (event: string, handler: (response: never) => void) => void;
    };
  }
}

let scriptPromise: Promise<void> | null = null;
const loadCheckoutScript = (): Promise<void> => {
  if (window.Razorpay) return Promise.resolve();
  if (!scriptPromise) {
    scriptPromise = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'https://checkout.razorpay.com/v1/checkout.js';
      script.async = true;
      script.onload = () => resolve();
      script.onerror = () => {
        scriptPromise = null;
        reject(new Error('Could not load the payment window. Check your connection and try again.'));
      };
      document.body.appendChild(script);
    });
  }
  return scriptPromise;
};

const functionError = async (error: unknown, fallback: string): Promise<Error> => {
  // Edge functions return { error: "plain message" }; surface that text.
  const context = (error as { context?: Response })?.context;
  if (context && typeof context.json === 'function') {
    try {
      const body = await context.clone().json();
      if (body?.error) return new Error(String(body.error));
    } catch { /* fall through */ }
  }
  return new Error(fallback);
};

/**
 * Buy / renew / upgrade a plan. Resolves after the server verifies the
 * payment and activates the plan. Rejects with a plain message on
 * cancel, failure, or a not-yet-configured payment setup -- the caller
 * shows it and keeps a Try again button (retry reuses the same unpaid
 * order for 30 minutes, so a double-tap never creates two charges).
 */
export async function buyPlan(plan: PaidPlan): Promise<CheckoutResult> {
  // Money already deducted but plan not active? Reconcile first so
  // Try again can never charge twice for the same purchase.
  try {
    const { data: rec } = await supabase.functions.invoke<{
      ok: boolean; activated: boolean; plan?: PaidPlan; period_end?: string | null;
    }>('razorpay-reconcile', { body: {} });
    if (rec?.activated && rec.plan) {
      return { plan: rec.plan, periodEnd: rec.period_end ?? null, alreadyPaid: true };
    }
  } catch { /* reconcile is best-effort; normal checkout continues */ }

  const { data: order, error: orderError } = await supabase.functions.invoke<CreateOrderResponse>(
    'razorpay-create-order',
    { body: { plan } },
  );
  if (orderError || !order?.order_id) {
    throw await functionError(orderError, 'Could not start payment. Please try again.');
  }

  if (order.key_mode === 'test' && /(^|\.)xpenzy\.in$/.test(window.location.hostname)) {
    throw new Error('Payments are being switched to live mode. Please try again in a few minutes — no money was deducted.');
  }
  await loadCheckoutScript();
  if (!window.Razorpay) throw new Error('Could not load the payment window. Please try again.');

  const planName = plan === 'standard' ? 'Standard' : 'Premium';
  const periodLabel = order.billing_months === 3 ? '3 months' : '1 month';

  // Prefill contact details we already have so Checkout opens straight
  // on the payment methods instead of the contact-details step. Name /
  // email come from the signed-in account; phone only if the account
  // has one (email signups have none, so Razorpay asks once).
  let prefillName: string | undefined;
  let prefillContact: string | undefined;
  try {
    const { data: { user } } = await supabase.auth.getUser();
    const meta = (user?.user_metadata ?? {}) as Record<string, unknown>;
    const rawName = meta.display_name || meta.full_name || meta.name;
    if (typeof rawName === 'string' && rawName.trim()) prefillName = rawName.trim();
    const rawContact = user?.phone || meta.phone || meta.mobile;
    if (typeof rawContact === 'string' && rawContact.trim()) prefillContact = rawContact.trim();
  } catch { /* prefill is best-effort; email below still applies */ }

  return new Promise<CheckoutResult>((resolve, reject) => {
    let settled = false;
    const fail = (message: string) => {
      if (!settled) { settled = true; reject(new Error(message)); }
    };

    const checkout = new window.Razorpay!({
      key: order.key_id,
      order_id: order.order_id,
      amount: order.amount_paise,
      currency: order.currency || 'INR',
      name: 'Xpenzy',
      // Real Xpenzy logo (512x512 PNG on the live site). Absolute URL
      // so it shows correctly on every domain / preview.
      image: 'https://xpenzy.in/xpenzy-logo.png',
      description: `${planName} plan · ${periodLabel} · one-time payment, no autopay`,
      prefill: {
        name: prefillName,
        email: order.email || undefined,
        contact: prefillContact,
      },
      theme: { color: '#14532d' },
      modal: {
        ondismiss: () => fail('Payment cancelled. No money was deducted.'),
      },
      handler: async (response: {
        razorpay_order_id: string;
        razorpay_payment_id: string;
        razorpay_signature: string;
      }) => {
        try {
          const { data, error } = await supabase.functions.invoke<{
            ok: boolean; plan: PaidPlan; period_end: string | null; already_paid?: boolean;
          }>('razorpay-verify-payment', { body: response });
          if (error || !data?.ok) {
            throw await functionError(
              error,
              'Payment received but still confirming. Reopen Subscription in a minute — it activates automatically.',
            );
          }
          if (!settled) {
            settled = true;
            resolve({ plan: data.plan, periodEnd: data.period_end, alreadyPaid: Boolean(data.already_paid) });
          }
        } catch (verifyError) {
          fail(verifyError instanceof Error ? verifyError.message : 'Payment is still confirming.');
        }
      },
    });

    checkout.on('payment.failed', ((response: {
      error?: { description?: string };
    }) => {
      fail(response?.error?.description
        ? `Payment failed: ${response.error.description}. No plan change — tap Try again.`
        : 'Payment failed. No plan change — tap Try again.');
    }) as never);

    checkout.open();
  });
}

export interface PaymentOrderRow {
  id: string;
  plan: PaidPlan;
  billing_months: number;
  amount_paise: number;
  regular_amount_paise: number;
  discount_source: 'regular' | 'new_member' | 'festival' | 'price_lock';
  status: 'created' | 'paid' | 'failed' | 'refunded';
  payment_method: string | null;
  paid_at: string | null;
  period_end: string | null;
  created_at: string;
}

/** The signed-in user's own payment history (RLS: own rows only). */
export async function fetchMyPayments(userId: string): Promise<PaymentOrderRow[]> {
  const { data, error } = await supabase
    .from('payment_orders' as never)
    .select('id, plan, billing_months, amount_paise, regular_amount_paise, discount_source, status, payment_method, paid_at, period_end, created_at')
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
    .limit(24);
  if (error) return [];
  return (data ?? []) as unknown as PaymentOrderRow[];
}
