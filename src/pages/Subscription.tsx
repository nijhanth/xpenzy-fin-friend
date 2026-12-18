import { useEffect, useState } from 'react';
import { BellRing, CreditCard, FileText, Loader2, RefreshCw } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { PlanComparison } from '@/components/subscriptions/PlanComparison';
import { LegalDialog, type LegalPageType } from '@/components/ui/legal-dialog';
import { useAuth } from '@/contexts/AuthContext';
import { useFinancial } from '@/contexts/FinancialContext';
import { formatDisplayDate } from '@/lib/dateFormat';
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
        const now = new Date();
        const monthKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
        const planName = subscription.plan === 'free' ? 'Free' : subscription.plan === 'standard' ? 'Standard' : 'Premium';
        const usage = [
          ['Expenses this month', data.expenses.filter((e) => e.date?.startsWith(monthKey)).length],
          ['Income entries this month', data.income.filter((e) => e.date?.startsWith(monthKey)).length],
          ['Budgets', data.budgets.length],
          ['Savings goals', data.savings.length],
          ['Investments', data.investments.length],
        ] as const;
        return (
          <Card>
            <CardContent className="space-y-4 p-6">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="text-sm text-muted-foreground">Your current plan</p>
                  <p className="mt-1 text-2xl font-bold text-foreground">{planName}</p>
                  <p className="mt-1 text-sm text-muted-foreground">
                    {subscription.plan === 'free'
                      ? 'Free forever. No card needed, nothing to cancel.'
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
                <ul className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {usage.map(([label, value]) => (
                    <li key={label} className="rounded-xl border border-border/70 p-3">
                      <p className="text-lg font-semibold tabular-nums text-foreground">{value}</p>
                      <p className="text-xs text-muted-foreground">{label}</p>
                    </li>
                  ))}
                </ul>
                <p className="mt-2 text-xs text-muted-foreground">Plan limits for each feature are shown in the comparison below.</p>
              </div>

              {subscription.plan === 'free' && (
                <div className="flex flex-col gap-3 rounded-xl border border-border/70 p-4 sm:flex-row sm:items-center sm:justify-between">
                  <p className="text-sm text-muted-foreground">Standard and Premium are coming soon. Want us to tell you when they open?</p>
                  <Button type="button" variant="outline" asChild>
                    <a href={`mailto:support@xpenzy.in?subject=${encodeURIComponent('Notify me when Xpenzy paid plans open')}`}>
                      <BellRing className="mr-2 h-4 w-4" aria-hidden />
                      Notify me
                    </a>
                  </Button>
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
