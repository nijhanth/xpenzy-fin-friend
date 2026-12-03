import { useEffect, useState } from 'react';
import { Check, CreditCard, Loader2, RefreshCw, Sparkles } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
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
        <Badge variant="secondary" className="gap-1.5">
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
        <div className="grid gap-4 lg:grid-cols-2">
          <Card className="border-primary/30">
            <CardHeader className="flex-row items-start justify-between space-y-0">
              <div>
                <CardTitle className="text-xl">Your current plan</CardTitle>
                <p className="mt-1 text-sm text-muted-foreground">
                  Your account is on the {subscription.plan === 'free' ? 'Free' : 'Premium'} plan.
                </p>
              </div>
              <Badge>{subscription.plan === 'free' ? 'Free' : 'Premium'}</Badge>
            </CardHeader>
            <CardContent className="space-y-3">
              {subscription.plan === 'free' ? (
                <p className="flex items-center gap-2 text-sm text-muted-foreground">
                  <Check className="h-4 w-4 text-primary" aria-hidden />
                  No payment details required.
                </p>
              ) : (
                <p className="text-sm text-muted-foreground">
                  {subscription.billing_interval === 'monthly' ? 'Monthly membership.' : 'Membership plan.'}
                </p>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-xl">
                <Sparkles className="h-5 w-5 text-primary" aria-hidden />
                Premium
              </CardTitle>
              <p className="text-sm text-muted-foreground">
                {subscription.plan === 'premium'
                  ? 'You are currently on the Premium plan.'
                  : 'Premium membership is coming soon.'}
              </p>
            </CardHeader>
            <CardContent className="space-y-3">
              <p className="text-sm text-muted-foreground">
                Monthly billing only. Annual plans are not offered.
              </p>
              <Button type="button" disabled>
                {subscription.plan === 'premium' ? 'Active' : 'Coming soon'}
              </Button>
            </CardContent>
          </Card>
        </div>
      ) : null}
    </main>
  );
};
