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

const formatInr = (value: number) =>
  new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 2,
  }).format(value);

const formatPercent = (value: number) =>
  new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2 }).format(value);

interface PlanComparisonProps {
  currentPlan?: Plan | null;
  onGetStarted?: () => void;
  onChooseFree?: () => void;
  compact?: boolean;
  signupMode?: boolean;
}

export const PlanComparison = ({
  currentPlan,
  onGetStarted,
  onChooseFree,
  compact = false,
  signupMode = false,
}: PlanComparisonProps) => {
  const [features, setFeatures] = useState<Feature[]>([]);
  const [assignments, setAssignments] = useState<PlanFeature[]>([]);
  const [premiumMonthlyPrice, setPremiumMonthlyPrice] = useState<number | null>(null);
  const [premiumDiscountPercent, setPremiumDiscountPercent] = useState(0);
  const [discountDurationDays, setDiscountDurationDays] = useState(90);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [pricingError, setPricingError] = useState<string | null>(null);
  const [retryKey, setRetryKey] = useState(0);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    setPricingError(null);

    const loadPlans = async () => {
      try {
        const [featuresResult, assignmentsResult, priceResult] = await Promise.all([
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
          supabase
            .from('subscription_plan_prices')
            .select('monthly_price_inr, discount_percent, discount_duration_days')
            .eq('plan', 'premium')
            .maybeSingle(),
        ]);

        if (!active) return;
        if (featuresResult.error) throw featuresResult.error;
        if (assignmentsResult.error) throw assignmentsResult.error;

        setFeatures(featuresResult.data ?? []);
        setAssignments(assignmentsResult.data ?? []);
        if (priceResult.error) {
          console.error('Could not load Premium price:', priceResult.error);
          setPricingError('Monthly pricing is temporarily unavailable.');
          setPremiumMonthlyPrice(null);
          setPremiumDiscountPercent(0);
          setDiscountDurationDays(90);
        } else {
          setPremiumMonthlyPrice(priceResult.data?.monthly_price_inr ?? null);
          setPremiumDiscountPercent(priceResult.data?.discount_percent ?? 0);
          setDiscountDurationDays(priceResult.data?.discount_duration_days ?? 90);
        }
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
  const featureRows = comparedFeatures.map((feature) => ({
    ...feature,
    includedInFree: freeKeys.has(feature.feature_key),
    includedInPremium: freeKeys.has(feature.feature_key) || premiumKeys.has(feature.feature_key),
  }));
  const discountDurationLabel = `${discountDurationDays} ${
    discountDurationDays === 1 ? 'day' : 'days'
  }`;
  const hasPremiumDiscount =
    premiumMonthlyPrice !== null && premiumDiscountPercent > 0 && currentPlan !== 'premium';
  const discountAmount = hasPremiumDiscount
    ? Math.round((premiumMonthlyPrice * premiumDiscountPercent / 100 + Number.EPSILON) * 100) / 100
    : 0;
  const discountedMonthlyPrice = hasPremiumDiscount
    ? Math.max(0, Math.round((premiumMonthlyPrice - discountAmount + Number.EPSILON) * 100) / 100)
    : premiumMonthlyPrice;
  const premiumPriceLabel = pricingError
    ? 'Price unavailable'
    : premiumMonthlyPrice === null
      ? 'Coming soon'
      : formatInr(discountedMonthlyPrice ?? premiumMonthlyPrice);
  const premiumPriceDescription =
    pricingError ??
    (premiumMonthlyPrice === null
      ? 'Monthly billing in INR. Price will appear when configured.'
      : hasPremiumDiscount
        ? `Intro offer for new subscribers. Then ${formatInr(premiumMonthlyPrice)}/month after ${discountDurationLabel}.`
        : 'Monthly billing in INR; annual plans are not offered.');

  return (
    <section
      id="plans"
      className={
        signupMode
          ? 'space-y-6'
          : compact
            ? 'space-y-6 pb-12 sm:pb-16'
            : 'space-y-8 py-12 sm:py-16'
      }
      aria-label={compact ? 'Plan comparison' : undefined}
      aria-labelledby={compact ? undefined : 'plan-comparison-title'}
    >
      {!compact && (
        <header className="mx-auto max-w-2xl space-y-3 text-center">
          <Badge
            variant="secondary"
            className="gap-1.5 border border-emerald-600/15 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300"
          >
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
      )}

      <div className={`grid gap-4 sm:gap-5 ${signupMode ? 'grid-cols-1 sm:grid-cols-2' : 'md:grid-cols-2'}`}>
        <Card
          className={`overflow-hidden border-emerald-600/25 bg-gradient-to-br from-emerald-500/[0.07] to-card shadow-sm ${
            currentPlan === 'free' ? 'ring-2 ring-emerald-600/20' : ''
          }`}
        >
          <div className="h-1 bg-gradient-to-r from-emerald-700 to-emerald-400" />
          <CardHeader
            className={`flex-row items-start justify-between gap-4 ${compact ? 'p-3 sm:p-4' : ''}`}
          >
            <div className="space-y-1">
              {!compact && (
                <Badge className="border-emerald-600/15 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300">
                  Free plan
                </Badge>
              )}
              <CardTitle className={compact ? 'text-lg' : 'pt-2 text-xl'}>Free</CardTitle>
              <p className="text-sm text-muted-foreground">The essentials for managing your money.</p>
            </div>
            {currentPlan === 'free' && (
              <Badge className="shrink-0 bg-emerald-700 text-white hover:bg-emerald-700">
                {signupMode ? 'Selected for signup' : 'Current plan'}
              </Badge>
            )}
          </CardHeader>
          <CardContent className={compact ? 'space-y-3 p-3 pt-0 sm:p-4 sm:pt-0' : 'space-y-5'}>
            <p
              className={`font-bold tracking-tight text-emerald-950 dark:text-emerald-100 ${
                compact ? 'text-2xl' : 'text-3xl'
              }`}
            >
              ₹0 <span className="text-sm font-normal text-muted-foreground">/ month</span>
            </p>
            {signupMode ? (
              <Button
                type="button"
                className="w-full"
                onClick={onChooseFree}
                disabled={!onChooseFree}
              >
                Continue with Free
              </Button>
            ) : onGetStarted ? (
              <Button
                type="button"
                variant="outline"
                className="w-full border-emerald-700/30 text-emerald-900 hover:bg-emerald-500/10 dark:text-emerald-200"
                onClick={onGetStarted}
              >
                Get started free
              </Button>
            ) : null}
          </CardContent>
      </Card>

        <Card
          className={`relative overflow-hidden border-amber-400/40 bg-[linear-gradient(135deg,#18352e_0%,#214b40_54%,#2da66a_100%)] text-white shadow-[0_20px_60px_-30px_rgba(24,53,46,0.65)] ${
            currentPlan === 'premium' ? 'ring-2 ring-amber-400/30' : ''
          }`}
        >
          <div className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-amber-300 via-amber-500 to-yellow-200" />
          {compact ? (
            <div className="px-3 pt-3 sm:px-4">
              <Badge className="border-0 bg-amber-300 text-xs font-semibold text-[#18352e] hover:bg-amber-300">
                {hasPremiumDiscount
                  ? `${formatPercent(premiumDiscountPercent)}% off for ${discountDurationLabel}`
                  : 'More insights'}
              </Badge>
            </div>
          ) : (
            <div className="absolute right-0 top-1 rounded-bl-lg bg-amber-300 px-3 py-1 text-xs font-semibold text-[#18352e]">
              {hasPremiumDiscount
                ? `${formatPercent(premiumDiscountPercent)}% OFF · first ${discountDurationLabel}`
                : 'More insights'}
            </div>
          )}
          <CardHeader
            className={`flex-row items-start justify-between gap-3 ${
              compact ? 'px-3 pb-2 pt-2 sm:px-4 sm:pb-3 sm:pt-2' : 'gap-4 pr-36 pt-8'
            }`}
          >
            <div className="space-y-1">
              {!compact && (
                <Badge className="border border-amber-200/30 bg-amber-300/15 text-amber-100">
                  Premium plan
                </Badge>
              )}
              <CardTitle className={compact ? 'pt-1 text-lg text-white' : 'pt-2 text-xl text-white'}>
                Premium
              </CardTitle>
              <p className="text-sm text-white/75">More ways to understand and plan ahead.</p>
            </div>
            {currentPlan === 'premium' && (
              <Badge className="shrink-0 bg-amber-300 text-[#18352e] hover:bg-amber-300">Current plan</Badge>
            )}
          </CardHeader>
          <CardContent className={compact ? 'space-y-3 p-3 pt-0 sm:p-4 sm:pt-0' : 'space-y-5'}>
            {hasPremiumDiscount && (
              <p
                className="text-sm font-medium text-white/65 line-through decoration-amber-200/80"
                aria-label={`Regular monthly price ${formatInr(premiumMonthlyPrice)}`}
              >
                {formatInr(premiumMonthlyPrice)}
              </p>
            )}
            <p className={`font-bold tracking-tight text-white ${compact ? 'text-2xl' : 'text-3xl'}`}>
              {premiumPriceLabel}
              {premiumMonthlyPrice !== null && !pricingError && (
                <span className="ml-2 text-sm font-normal text-white/75">/ month</span>
              )}
            </p>
            <p className="text-sm text-white/75">{premiumPriceDescription}</p>
            <Button
              type="button"
              className="w-full border border-amber-200/30 bg-amber-300/15 text-amber-50 hover:bg-amber-300/15"
              disabled
            >
              {currentPlan === 'premium' ? 'Active' : 'Coming soon'}
            </Button>
          </CardContent>
        </Card>
      </div>

      <Card className="overflow-hidden shadow-sm">
        <CardHeader className={`border-b bg-muted/20 ${compact ? 'p-4 sm:p-5' : ''}`}>
          <CardTitle className="text-lg">{compact ? 'Plan features' : 'Compare plan features'}</CardTitle>
          <p className="text-sm text-muted-foreground">
            {compact
              ? 'See what’s included now and what’s coming to Premium.'
              : 'Premium includes every feature in Free, plus the Premium additions shown below.'}
          </p>
        </CardHeader>
        <CardContent className={compact ? 'p-0 sm:p-0' : undefined}>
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
            <>
              {compact ? (
                <div className="divide-y px-4 md:hidden">
                  {featureRows.map((feature) => {
                    const includedInFree = feature.includedInFree;
                    const comingSoon = feature.availability === 'coming_soon';
                    const isFreeAndAvailable = includedInFree && !comingSoon;
                    const featureStatus = comingSoon ? 'Coming soon' : includedInFree ? 'Free' : 'Premium';

                    return (
                      <div key={feature.feature_key} className="flex items-center gap-3 py-3.5 first:pt-4 last:pb-4">
                        <span
                          className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${
                            isFreeAndAvailable
                              ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400'
                              : 'bg-amber-500/10 text-amber-700 dark:text-amber-400'
                          }`}
                        >
                          {isFreeAndAvailable ? (
                            <Check className="h-4 w-4" aria-hidden />
                          ) : (
                            <Sparkles className="h-4 w-4" aria-hidden />
                          )}
                        </span>
                        <span className="min-w-0 flex-1 text-sm font-medium leading-snug">{feature.name}</span>
                        <Badge
                          variant="outline"
                          className={`shrink-0 text-[11px] ${
                            isFreeAndAvailable
                              ? 'border-emerald-600/20 bg-emerald-500/[0.06] text-emerald-800 dark:text-emerald-300'
                              : 'border-amber-600/20 bg-amber-500/[0.06] text-amber-800 dark:text-amber-300'
                          }`}
                        >
                          {featureStatus}
                        </Badge>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="space-y-3 md:hidden">
                  {featureRows.map((feature) => (
                    <div key={feature.feature_key} className="rounded-lg border p-3">
                      <div className="flex items-start justify-between gap-2">
                        <p className="text-sm font-medium">{feature.name}</p>
                        {feature.availability === 'coming_soon' && (
                          <Badge variant="outline" className="shrink-0 text-xs">Coming soon</Badge>
                        )}
                      </div>
                      {feature.description && (
                        <p className="mt-1 text-sm text-muted-foreground">{feature.description}</p>
                      )}
                      <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
                        <span className="flex items-center gap-1.5">
                          {feature.includedInFree ? (
                            <Check className="h-4 w-4 shrink-0 text-emerald-700 dark:text-emerald-400" aria-hidden />
                          ) : (
                            <Minus className="h-4 w-4 shrink-0 text-muted-foreground/60" aria-hidden />
                          )}
                          Free: {feature.includedInFree ? 'Included' : 'Not included'}
                        </span>
                        <span className="flex items-center gap-1.5">
                          {feature.includedInPremium ? (
                            <Check className="h-4 w-4 shrink-0 text-amber-700 dark:text-amber-400" aria-hidden />
                          ) : (
                            <Minus className="h-4 w-4 shrink-0 text-muted-foreground/60" aria-hidden />
                          )}
                          Premium: {feature.includedInPremium ? 'Included' : 'Not included'}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
              <div className="hidden overflow-x-auto md:block">
                <table className="w-full min-w-[36rem] text-sm">
                  <thead>
                    <tr className="border-b bg-muted/30 text-left text-muted-foreground">
                      <th scope="col" className="py-3 pr-4 font-medium">Feature</th>
                      <th scope="col" className="w-28 bg-emerald-500/[0.06] px-3 py-3 text-center font-semibold text-emerald-800 dark:text-emerald-300">Free</th>
                      <th scope="col" className="w-36 bg-amber-500/[0.08] px-3 py-3 text-center font-semibold text-amber-800 dark:text-amber-300">Premium</th>
                    </tr>
                  </thead>
                  <tbody>
                    {featureRows.map((feature) => (
                      <tr key={feature.feature_key} className="border-b transition-colors hover:bg-muted/30 last:border-0">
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
                        <td className="bg-emerald-500/[0.035] px-3 py-4 text-center">
                          {feature.includedInFree ? (
                            <Check className="mx-auto h-4 w-4 text-emerald-700 dark:text-emerald-400" aria-label="Included in Free" />
                          ) : (
                            <Minus className="mx-auto h-4 w-4 text-muted-foreground/60" aria-label="Not included in Free" />
                          )}
                        </td>
                        <td className="bg-amber-500/[0.045] px-3 py-4 text-center">
                          {feature.includedInPremium ? (
                            <Check className="mx-auto h-4 w-4 text-amber-700 dark:text-amber-400" aria-label="Included in Premium" />
                          ) : (
                            <Minus className="mx-auto h-4 w-4 text-muted-foreground/60" aria-label="Not included in Premium" />
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
          {featureRows.some((feature) => feature.availability === 'coming_soon') && (
            <p className={`border-t text-center text-xs text-muted-foreground ${compact ? 'mx-4 mt-1 py-3' : 'mt-4 pt-4'}`}>
              Features marked “Coming soon” are planned and not available yet.
            </p>
          )}
        </CardContent>
        </Card>
      {signupMode && (
        <div className="flex justify-end">
          <Button type="button" onClick={onChooseFree} disabled={!onChooseFree}>
            Continue with Free
          </Button>
        </div>
      )}
    </section>
  );
};
