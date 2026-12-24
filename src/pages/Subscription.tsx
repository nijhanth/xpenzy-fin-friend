import { useEffect, useState } from 'react';
import { CreditCard, FileText, Loader2, RefreshCw } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { NotifyPaidPlansButton } from '@/components/subscriptions/NotifyPaidPlansButton';
import { PlanComparison } from '@/components/subscriptions/PlanComparison';
import { PlanUsage } from '@/components/subscriptions/PlanUsage';
import { LegalDialog, type LegalPageType } from '@/components/ui/legal-dialog';
import { useAuth } from '@/contexts/AuthContext';
import { useFinancial } from '@/contexts/FinancialContext';
import { formatDisplayDate } from '@/lib/dateFormat';
import { PAID_PLANS_NOT_OPEN, READ_ONLY_INVESTMENTS_COPY, READ_ONLY_SAVINGS_COPY, istMonthKey } from '@/lib/planLimits';
import { supabase } from '@/integrations/supabase/client';
import type { Tables } from '@/integrations/supabase/types';

type UserSubscription = Pick<Tables<'user_subscriptions'>, 'plan' | 'billing_interval' | 'created_at'>;

export const Subscription = () => {
  const { user } = useAuth();
  const { data } = useFinancial();
  const [subscription, setSubscription] = useState<UserSubscription | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [retryKey, setRetryKey] = useState(0);
  const [legalDialog, setLegalDialog] = useState<LegalPageType | null>(null);

  useEffect(() => {
    if (!user) return;

    let active = true;
    setLoading(true);
    setError(null);

    const loadSubscription = async () => {
      try {
        const { data, error: queryError } = await supabase
          .from('user_subscriptions')
          .select('plan, billing_interval, created_at')
          .eq('user_id', user.id)
          .maybeSingle();

        if (!active) return;
        if (queryError) {
          console.error('Could not load subscription:', queryError);
          setError('We couldn’t load your plan. Please try again.');
        } else if (!data) {
          setError('Your plan record is missing. Please try again later or contact support.');
        } else {
          setSubscription(data);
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

  return (
    <main className="mx-auto max-w-5xl space-y-6 px-4 py-6 sm:px-6 sm:py-8">
      <header className="space-y-2">
        <Badge
          variant="secondary"
          className="gap-1.5 border border-emerald-600/15 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300"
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
          <Card>
            <CardContent className="space-y-4 p-6">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="text-sm text-muted-foreground">Your current plan</p>
                  <p className="mt-1 text-2xl font-bold text-foreground">{planName}</p>
                  <p className="mt-1 text-sm text-muted-foreground">
                    {subscription.plan === 'free'
                      ? 'No card needed, nothing to cancel.'
                      : `Active${subscription.billing_interval ? ` · billed ${subscription.billing_interval}` : ''}. Paid access stays available until its expiry date, even if you cancel.`}
                  </p>
                  {subscription.created_at && (
                    <p className="mt-1 text-xs text-muted-foreground">Plan since {formatDisplayDate(subscription.created_at.slice(0, 10))}</p>
                  )}
                </div>
                <Badge variant="secondary">{planName}</Badge>
              </div>

              <div>
                <p className="text-sm font-medium text-foreground">Your usage</p>
                <p className="mb-2 text-xs text-muted-foreground">Used / limit for each feature on your {planName} plan.</p>
                {user && <PlanUsage plan={subscription.plan} userId={user.id} localCounts={localCounts} />}
              </div>

              <div className="rounded-xl border border-border/70 p-4 text-sm text-muted-foreground">
                <p className="font-medium text-foreground">If a plan limit ever locks an item</p>
                <p className="mt-1">{READ_ONLY_SAVINGS_COPY}</p>
                <p className="mt-1">{READ_ONLY_INVESTMENTS_COPY}</p>
                <p className="mt-1">Nothing is deleted when a limit is reached — adding more only pauses until the 1st (monthly limits) or until you close/delete an item (goal and investment limits).</p>
              </div>

              {subscription.plan === 'free' && (
                <div className="flex flex-col gap-3 rounded-xl border border-border/70 p-4 sm:flex-row sm:items-center sm:justify-between">
                  <p className="text-sm text-muted-foreground">{PAID_PLANS_NOT_OPEN} Standard and Premium below are a preview only. Want us to tell you when they open?</p>
                  <NotifyPaidPlansButton userId={user?.id} className="h-11 shrink-0 bg-emerald-700 text-white hover:bg-emerald-800" />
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

      <PlanComparison currentPlan={subscription?.plan} compact />
      <LegalDialog type={legalDialog} onClose={() => setLegalDialog(null)} />
    </main>
  );
};
