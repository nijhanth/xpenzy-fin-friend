import { useEffect, useState } from 'react';
import { Check, Loader2, Minus, RefreshCw, Sparkles } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { supabase } from '@/integrations/supabase/client';
import type { Tables } from '@/integrations/supabase/types';

type Plan = 'free' | 'premium';
type Feature = Tables<'subscription_features'>;
type PlanFeature = Tables<'subscription_plan_features'>;

interface PlanComparisonProps {
  currentPlan?: Plan | null;
  onGetStarted?: () => void;
}

export const PlanComparison = ({ currentPlan, onGetStarted }: PlanComparisonProps) => {
  const [features, setFeatures] = useState<Feature[]>([]);
  const [assignments, setAssignments] = useState<PlanFeature[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [retryKey, setRetryKey] = useState(0);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);

    const loadPlans = async () => {
      try {
        const [featuresResult, assignmentsResult] = await Promise.all([
          supabase
            .from('subscription_features')
            .select('*')
            .eq('is_active', true)
            .order('sort_order')
            .order('name'),
          supabase
            .from('subscription_plan_features')
            .select('plan, feature_key')
            .eq('is_included', true),
        ]);

        if (!active) return;
        if (featuresResult.error) throw featuresResult.error;
        if (assignmentsResult.error) throw assignmentsResult.error;

        setFeatures(featuresResult.data ?? []);
        setAssignments(assignmentsResult.data ?? []);
      } catch (loadError) {
        if (!active) return;
        console.error('Could not load subscription features:', loadError);
        setError('We couldn’t load plan details. Please try again.');
      } finally {
        if (active) setLoading(false);
      }
    };

    void loadPlans();

    return () => {
      active = false;
    };
  }, [retryKey]);

  const retry = () => setRetryKey((key) => key + 1);
  const freeKeys = new Set(
    assignments.filter((assignment) => assignment.plan === 'free').map((assignment) => assignment.feature_key),
  );
  const premiumKeys = new Set(
    assignments.filter((assignment) => assignment.plan === 'premium').map((assignment) => assignment.feature_key),
  );
  const comparedFeatures = features.filter(
    (feature) => freeKeys.has(feature.feature_key) || premiumKeys.has(feature.feature_key),
  );

  return (
    <section id="plans" className="space-y-8 py-12 sm:py-16" aria-labelledby="plan-comparison-title">
      <header className="mx-auto max-w-2xl space-y-3 text-center">
        <Badge variant="secondary" className="gap-1.5">
          <Sparkles className="h-3.5 w-3.5" aria-hidden />
          Plans
        </Badge>
        <h2 id="plan-comparison-title" className="text-3xl font-bold tracking-tight sm:text-4xl">
          Start free. Upgrade when you’re ready.
        </h2>
        <p className="text-muted-foreground">
          Premium includes everything in Free, with additional features as they become available.
        </p>
      </header>

      <div className="grid gap-4 md:grid-cols-2">
        <Card className={currentPlan === 'free' ? 'border-primary ring-1 ring-primary/20' : ''}>
          <CardHeader className="flex-row items-start justify-between gap-4">
            <div className="space-y-1">
              <CardTitle className="text-xl">Free</CardTitle>
              <p className="text-sm text-muted-foreground">The essentials for managing your money.</p>
            </div>
            {currentPlan === 'free' && <Badge>Current plan</Badge>}
          </CardHeader>
          <CardContent className="space-y-5">
            <p className="text-3xl font-bold tracking-tight">
              ₹0 <span className="text-sm font-normal text-muted-foreground">/ month</span>
            </p>
            {onGetStarted && (
              <Button type="button" variant="outline" className="w-full" onClick={onGetStarted}>
                Get started free
              </Button>
            )}
          </CardContent>
        </Card>

        <Card className={`relative overflow-hidden border-primary/40 ${currentPlan === 'premium' ? 'ring-1 ring-primary/20' : ''}`}>
          <div className="absolute right-0 top-0 rounded-bl-lg bg-primary px-3 py-1 text-xs font-medium text-primary-foreground">
            More insights
          </div>
          <CardHeader className="flex-row items-start justify-between gap-4 pr-28">
            <div className="space-y-1">
              <CardTitle className="text-xl">Premium</CardTitle>
              <p className="text-sm text-muted-foreground">More ways to understand and plan ahead.</p>
            </div>
            {currentPlan === 'premium' && <Badge>Current plan</Badge>}
          </CardHeader>
          <CardContent className="space-y-5">
            <p className="text-3xl font-bold tracking-tight">
              Coming soon <span className="text-sm font-normal text-muted-foreground">/ month</span>
            </p>
            <p className="text-sm text-muted-foreground">
              Monthly billing in INR. Annual plans are not offered.
            </p>
            <Button type="button" className="w-full" disabled>
              {currentPlan === 'premium' ? 'Active' : 'Coming soon'}
            </Button>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-lg">Compare plan features</CardTitle>
          <p className="text-sm text-muted-foreground">
            Premium includes every feature in Free, plus the Premium additions shown below.
          </p>
        </CardHeader>
        <CardContent>
          {loading ? (
            <div className="flex items-center justify-center gap-2 py-10 text-sm text-muted-foreground" role="status">
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
              Loading plan features
            </div>
          ) : error ? (
            <div className="flex flex-col items-center gap-3 py-8 text-center">
              <p className="text-sm text-destructive" role="alert">{error}</p>
              <Button type="button" variant="outline" size="sm" onClick={retry}>
                <RefreshCw className="mr-2 h-4 w-4" aria-hidden />
                Try again
              </Button>
            </div>
          ) : comparedFeatures.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted-foreground">
              Plan features are being set up. Please check back soon.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[36rem] text-sm">
                <thead>
                  <tr className="border-b text-left text-muted-foreground">
                    <th scope="col" className="py-3 pr-4 font-medium">Feature</th>
                    <th scope="col" className="w-28 px-3 py-3 text-center font-medium">Free</th>
                    <th scope="col" className="w-36 px-3 py-3 text-center font-medium">Premium</th>
                  </tr>
                </thead>
                <tbody>
                  {comparedFeatures.map((feature) => {
                    const includedInFree = freeKeys.has(feature.feature_key);
                    const includedInPremium = includedInFree || premiumKeys.has(feature.feature_key);
                    return (
                      <tr key={feature.feature_key} className="border-b last:border-0">
                        <th scope="row" className="py-4 pr-4 text-left font-medium">
                          <span>{feature.name}</span>
                          {feature.availability === 'coming_soon' && (
                            <Badge variant="outline" className="ml-2 align-middle text-xs">
                              Coming soon
                            </Badge>
                          )}
                          {feature.description && (
                            <span className="mt-1 block font-normal text-muted-foreground">
                              {feature.description}
                            </span>
                          )}
                        </th>
                        <td className="px-3 py-4 text-center">
                          {includedInFree ? (
                            <Check className="mx-auto h-4 w-4 text-primary" aria-label="Included in Free" />
                          ) : (
                            <Minus className="mx-auto h-4 w-4 text-muted-foreground/60" aria-label="Not included in Free" />
                          )}
                        </td>
                        <td className="px-3 py-4 text-center">
                          {includedInPremium ? (
                            <Check className="mx-auto h-4 w-4 text-primary" aria-label="Included in Premium" />
                          ) : (
                            <Minus className="mx-auto h-4 w-4 text-muted-foreground/60" aria-label="Not included in Premium" />
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          <p className="mt-4 border-t pt-4 text-center text-xs text-muted-foreground">
            Premium features marked “Coming soon” are planned and are not available yet.
          </p>
        </CardContent>
      </Card>
    </section>
  );
};
