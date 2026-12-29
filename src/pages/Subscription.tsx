import { useEffect, useRef, useState } from 'react';
import { CreditCard, Download, Eye, FileText, Loader2, RefreshCw } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { planDaysLeft } from '@/components/subscriptions/PlanExpiryBanner';
import { downloadPaymentInvoice, viewPaymentInvoice, type InvoicePayment } from '@/lib/paymentInvoice';
import { toast } from 'sonner';
import { PlanComparison } from '@/components/subscriptions/PlanComparison';
import { PlanUsage } from '@/components/subscriptions/PlanUsage';
import { LegalDialog, type LegalPageType } from '@/components/ui/legal-dialog';
import { useAuth } from '@/contexts/AuthContext';
import { useFinancial } from '@/contexts/FinancialContext';
import { formatDisplayDate } from '@/lib/dateFormat';
import { READ_ONLY_INVESTMENTS_COPY, READ_ONLY_SAVINGS_COPY, istMonthKey } from '@/lib/planLimits';
import { supabase } from '@/integrations/supabase/client';
import type { Tables } from '@/integrations/supabase/types';

type UserSubscription = Pick<Tables<'user_subscriptions'>, 'plan' | 'billing_interval' | 'created_at' | 'plan_started_at' | 'plan_expires_at' | 'last_paid_plan'>;

export const Subscription = () => {
  const { user } = useAuth();
  const { data } = useFinancial();
  const [subscription, setSubscription] = useState<UserSubscription | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [retryKey, setRetryKey] = useState(0);
  const [legalDialog, setLegalDialog] = useState<LegalPageType | null>(null);
  const [payments, setPayments] = useState<InvoicePayment[]>([]);

  useEffect(() => {
    if (!user) return;

    let active = true;
    setLoading(true);
    setError(null);

    const loadSubscription = async () => {
      try {
        // Flip an expired paid plan to Free first, so this page never
        // shows Premium after its expiry date. Best-effort: the push
        // cron does the same for everyone.
        await supabase.rpc('refresh_my_subscription_expiry' as never).then(
          () => undefined,
          () => undefined,
        );
        // Money deducted but plan not active (lost verify / missed
        // webhook)? Server checks Razorpay and activates. No charge.
        await supabase.functions.invoke('razorpay-reconcile', { body: {} }).then(
          () => undefined,
          () => undefined,
        );
        const { data, error: queryError } = await supabase
          .from('user_subscriptions')
          .select('plan, billing_interval, created_at, plan_started_at, plan_expires_at, last_paid_plan')
          .eq('user_id', user.id)
          .maybeSingle();
        // Own rows only (RLS); invoice fields included for paid rows.
        supabase.from('payment_orders' as never)
          .select('id, email, plan, billing_months, amount_paise, regular_amount_paise, discount_source, status, payment_method, razorpay_order_id, razorpay_payment_id, paid_at, period_start, period_end, invoice_number, invoice_email_sent_at, created_at')
          .eq('user_id', user.id).order('created_at', { ascending: false }).limit(24)
          .then(({ data: rows }) => { if (!active) return; const list = (rows ?? []) as unknown as InvoicePayment[]; setPayments(list); const unsent = list.find((x) => x.status === 'paid' && !(x as unknown as { invoice_email_sent_at?: string | null }).invoice_email_sent_at); if (unsent) void supabase.functions.invoke('razorpay-invoice-email', { body: { order_id: unsent.id } }).catch(() => undefined); });

        if (!active) return;
        if (queryError) {
          console.error('Could not load subscription:', queryError);
          setError('We couldn’t load your plan. Please try again.');
        } else if (!data) {
          setError('Your plan record is missing. Please try again later or contact support.');
        } else {
          setSubscription(data);
          // Tell ads/other mounted pages the plan may have changed
          // (reconcile just activated it) so they re-check, not stale.
          window.dispatchEvent(new CustomEvent('xpenzy:plan-changed', { detail: { plan: data.plan } }));
        }
      } catch (loadError) {
        if (!active) return;
        console.error('Could not load subscription:', loadError);
        setError('We couldn’t load your plan. Please try again.');
      } finally {
        if (active) setLoading(false);
      }
    };

    void loadSubscription();

    return () => {
      active = false;
    };
  }, [user, retryKey]);

  const retry = () => setRetryKey((key) => key + 1);
  const lastFocusRefresh = useRef(0);
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return;
      const now = Date.now();
      if (now - lastFocusRefresh.current < 10000) return;
      lastFocusRefresh.current = now;
      setRetryKey((key) => key + 1);
    };
    window.addEventListener('focus', onVisible);
    document.addEventListener('visibilitychange', onVisible);
    return () => { window.removeEventListener('focus', onVisible); document.removeEventListener('visibilitychange', onVisible); };
  }, []);

  // Invoice email deep link: /app?screen=subscription&invoice=1 lands
  // on Payment history (invoice download) once payments have loaded.
  useEffect(() => {
    if (payments.length === 0) return;
    try {
      if (new URLSearchParams(window.location.search).get('invoice') !== '1') return;
    } catch { return; }
    const timer = window.setTimeout(() => {
      document.getElementById('payment-history')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 350);
    return () => window.clearTimeout(timer);
  }, [payments.length]);

  return (
    <main className="mx-auto max-w-5xl space-y-6 px-4 py-6 sm:px-6 sm:py-8">
      <header className="space-y-2">
        <Badge
          variant="secondary"
          className="gap-1.5 border border-amber-400/40 bg-gradient-to-r from-neutral-900 to-stone-800 text-amber-200"
        >
          <CreditCard className="h-3.5 w-3.5" aria-hidden />
          Membership
        </Badge>
        <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-foreground">Subscription</h1>
        <p className="text-sm text-muted-foreground">
          Your plan and usage.
        </p>
      </header>

      {loading ? (
        <div className="flex items-center justify-center gap-2 py-8 text-sm text-muted-foreground" role="status">
          <Loader2 className="h-5 w-5 animate-spin" aria-hidden />
          Loading your plan
        </div>
      ) : error ? (
        <Card>
          <CardContent className="flex flex-col items-start gap-4 p-6">
            <p className="text-sm text-destructive" role="alert">{error}</p>
            <Button type="button" variant="outline" onClick={retry}>
              <RefreshCw className="mr-2 h-4 w-4" aria-hidden />
              Try again
            </Button>
          </CardContent>
        </Card>
      ) : null}


      {subscription && !loading && !error && (() => {
        const monthKey = istMonthKey();
        const planName = subscription.plan === 'free' ? 'Free' : subscription.plan === 'standard' ? 'Standard' : 'Premium';
        // Local counts for features counted from loaded data (includes
        // offline entries). Monthly expense/income/AI counts are read
        // in PlanUsage for the IST calendar month, including pending
        // offline entries, mirroring limit enforcement.
        const localCounts = {
          Expense: data.expenses.filter((e) => e.date?.startsWith(monthKey)).length,
          Income: data.income.filter((e) => e.date?.startsWith(monthKey)).length,
          Accounts: data.accounts.filter((account) => account.isActive).length,
          Budgets: data.budgets.length,
          Savings: data.savings.filter((goal) => (goal.status ?? 'active') === 'active').length,
          Investments: data.investments.length,
        };
        return (
          <Card className="overflow-hidden border-amber-400/40 bg-gradient-to-br from-neutral-950 via-neutral-900 to-stone-800 text-white shadow-lg ring-1 ring-amber-300/30">
            <CardContent className="space-y-4 p-6 [&_.text-muted-foreground]:text-white/70 [&_.text-foreground]:text-white">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="text-sm text-muted-foreground">Your current plan</p>
                  <p className="mt-1 text-2xl font-bold text-foreground">{planName}</p>
                  <p className="mt-1 text-sm text-muted-foreground">
                    {subscription.plan === 'free'
                      ? subscription.plan_expires_at && subscription.last_paid_plan
                        ? `${subscription.last_paid_plan === 'standard' ? 'Standard' : 'Premium'} expired on ${formatDisplayDate(subscription.plan_expires_at)}. Your data is safe — renew below to get paid features back.`
                        : 'No card needed, nothing to cancel.'
                      : `Active${subscription.plan_expires_at ? ` till ${formatDisplayDate(subscription.plan_expires_at)} (${Math.max(0, planDaysLeft(subscription.plan_expires_at))} days left)` : ''}. One-time payment, no autopay — renew manually before it ends. Early renewal adds days, nothing is lost.`}
                  </p>
                  {subscription.plan !== 'free' && subscription.plan_started_at && (
                    <p className="mt-1 text-xs text-muted-foreground">Plan since {formatDisplayDate(subscription.plan_started_at)}</p>
                  )}
                </div>
                <Badge variant="secondary">{planName}</Badge>
              </div>

              <div>
                <p className="text-sm font-medium text-foreground">Your usage</p>
                <p className="mb-2 text-xs text-muted-foreground">Used / limit for your account on the {planName} plan.</p>
                {user && <PlanUsage plan={subscription.plan} userId={user.id} localCounts={localCounts} />}
              </div>

              <div className="rounded-xl border border-border/70 p-4 text-sm text-muted-foreground">
                <p className="font-medium text-foreground">If a plan limit ever locks an item</p>
                <p className="mt-1">{READ_ONLY_SAVINGS_COPY}</p>
                <p className="mt-1">{READ_ONLY_INVESTMENTS_COPY}</p>
                <p className="mt-1">Nothing is deleted when a limit is reached — adding more only pauses until the 1st (monthly limits) or until you close/delete an item (goal and investment limits).</p>
              </div>

              <div className="rounded-xl border border-border/70 p-4 text-sm text-muted-foreground">
                <p className="font-medium text-foreground">How payment works</p>
                <p className="mt-1">Pay once by UPI, card or netbanking. No autopay — money is never taken automatically. We remind you 7, 3, 1 and 0 days before expiry, in the app and by notification. If a plan ends, your data stays safe; only paid limits go back to Free until you renew.</p>
              </div>

              {payments.length > 0 && (
                <div id="payment-history" className="scroll-mt-24">
                  <p className="text-sm font-medium text-foreground">Payment history</p>
                  <ul className="mt-2 divide-y divide-border/60">
                    {payments.map((payment) => (
                      <li key={payment.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm">
                        <span>
                          <span className="font-medium text-foreground">{payment.plan === 'standard' ? 'Standard' : 'Premium'}</span>
                          <span className="text-muted-foreground"> · {payment.billing_months === 3 ? '3 months' : '1 month'}
                            {payment.discount_source !== 'regular' ? ` · ${payment.discount_source === 'price_lock' ? 'Christmas price locked' : payment.discount_source === 'new_member' ? 'new-member offer' : 'festival offer'}` : ''}
                            {payment.payment_method ? ` · ${payment.payment_method.toUpperCase()}` : ''}
                          </span>
                          <span className="block text-xs text-muted-foreground">
                            {formatDisplayDate(payment.paid_at ?? payment.created_at)}
                            {payment.status === 'paid' && payment.period_end ? ` · active till ${formatDisplayDate(payment.period_end)}` : ''}
                          </span>
                        </span>
                        <span className="flex items-center gap-2">
                          <span className="font-semibold text-foreground">₹{(payment.amount_paise / 100).toLocaleString('en-IN')}</span>
                          <Badge variant="secondary" className={payment.status === 'paid' ? 'border-[#d4af37] bg-[#d4af37] font-bold capitalize text-white hover:bg-[#d4af37] dark:border-[#d4af37] dark:bg-[#d4af37] dark:text-white' : 'capitalize'}>{payment.status}</Badge>
                          {payment.status === 'paid' && (
                            <>
                              <Button type="button" size="sm" variant="outline" className="min-h-9"
                                onClick={() => viewPaymentInvoice(payment, user?.email).catch(() => toast.error('Could not make the invoice PDF. Please try again.'))}>
                                <Eye className="mr-1.5 h-3.5 w-3.5" aria-hidden />View invoice
                              </Button>
                              <Button type="button" size="sm" variant="outline" className="min-h-9"
                                onClick={() => downloadPaymentInvoice(payment, user?.email).catch(() => toast.error('Could not make the invoice PDF. Please try again.'))}>
                                <Download className="mr-1.5 h-3.5 w-3.5" aria-hidden />Download invoice
                              </Button>
                            </>
                          )}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              <nav aria-label="Plan policies" className="flex flex-wrap gap-x-4 gap-y-2 text-sm">
                {([['Refund & Cancellation Policy', 'refund'], ['Terms of Service', 'terms'], ['Privacy Policy', 'privacy']] as [string, LegalPageType][]).map(([label, type]) => (
                  <button key={type} type="button" onClick={() => setLegalDialog(type)} className="inline-flex min-h-11 items-center gap-1 text-primary hover:underline">
                    <FileText className="h-3.5 w-3.5" aria-hidden />{label}
                  </button>
                ))}
              </nav>
            </CardContent>
          </Card>
        );
      })()}

      <PlanComparison currentPlan={subscription?.plan} compact enableCheckout onPlanActivated={retry} />
      <LegalDialog type={legalDialog} onClose={() => setLegalDialog(null)} />
    </main>
  );
};
