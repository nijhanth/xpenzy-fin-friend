import { useEffect, useState } from 'react';
import { Check, CreditCard, Loader2, RefreshCw } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { PlanComparison } from '@/components/subscriptions/PlanComparison';
import { useAuth } from '@/contexts/AuthContext';
import { supabase } from '@/integrations/supabase/client';
import type { Tables } from '@/integrations/supabase/types';

type UserSubscription = Pick<Tables<'user_subscriptions'>, 'plan' | 'billing_interval'>;

export const Subscription = () => {
  const { user } = useAuth();
  const [subscription, setSubscription] = useState<UserSubscription | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [retryKey, setRetryKey] = useState(0);

  useEffect(() => {
    if (!user) return;

    let active = true;
    setLoading(true);
    setError(null);

    const loadSubscription = async () => {
      try {
        const { data, error: queryError } = await supabase
          .from('user_subscriptions')
          .select('plan, billing_interval')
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
        <h1 className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl">Subscription</h1>
        <p className="text-sm text-muted-foreground">
          View your current plan and learn about what’s coming next.
        </p>
      </header>

      {loading ? (
        <div className="flex items-center justify-center gap-2 py-16 text-sm text-muted-foreground" role="status">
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
      ) : subscription ? (
        <Card
          className={`overflow-hidden ${
            subscription.plan === 'free'
              ? 'border-emerald-600/25 bg-gradient-to-br from-emerald-500/[0.05] to-card'
              : 'border-amber-500/30 bg-gradient-to-br from-amber-500/[0.06] via-card to-emerald-500/[0.04]'
          }`}
        >
          <div
            className={`h-1 ${
              subscription.plan === 'free'
                ? 'bg-gradient-to-r from-emerald-700 to-emerald-400'
                : 'bg-gradient-to-r from-amber-400 via-amber-500 to-emerald-600'
            }`}
          />
          <CardHeader className="flex-row items-start justify-between gap-4 space-y-0">
            <div className="space-y-2">
              <Badge
                className={
                  subscription.plan === 'free'
                    ? 'border-emerald-600/15 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300'
                    : 'border-amber-500/20 bg-amber-500/10 text-amber-800 dark:text-amber-300'
                }
              >
                Active membership
              </Badge>
              <div>
                <CardTitle className="text-xl">Your current plan</CardTitle>
                <p className="mt-1 text-sm text-muted-foreground">
                  Your account is on the {subscription.plan === 'free' ? 'Free' : 'Premium'} plan.
                </p>
              </div>
            </div>
            <Badge
              className={`shrink-0 ${
                subscription.plan === 'free'
                  ? 'bg-emerald-700 text-white hover:bg-emerald-700'
                  : 'bg-amber-300 text-[#18352e] hover:bg-amber-300'
              }`}
            >
              {subscription.plan === 'free' ? 'Free' : 'Premium'}
            </Badge>
          </CardHeader>
          <CardContent className="border-t border-border/60 bg-background/40 pt-4">
            <p className="flex items-center gap-2 text-sm text-foreground/80">
              <Check
                className={`h-4 w-4 ${
                  subscription.plan === 'free'
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-amber-600 dark:text-amber-400'
                }`}
                aria-hidden
              />
              {subscription.plan === 'free'
                ? 'No payment details required.'
                : subscription.billing_interval === 'monthly'
                  ? 'Monthly membership.'
                  : 'Membership plan.'}
            </p>
          </CardContent>
        </Card>
      ) : null}

      <PlanComparison currentPlan={subscription?.plan} compactTopSpacing />
    </main>
  );
};
