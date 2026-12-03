import { useEffect, useState } from 'react';
import { CreditCard, Loader2, RefreshCw } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { PlanComparison } from '@/components/subscriptions/PlanComparison';
import { useAuth } from '@/contexts/AuthContext';
import { supabase } from '@/integrations/supabase/client';
import type { Tables } from '@/integrations/supabase/types';

type UserSubscription = Pick<Tables<'user_subscriptions'>, 'plan'>;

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
          .select('plan')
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

      <PlanComparison currentPlan={subscription?.plan} compact />
    </main>
  );
};
