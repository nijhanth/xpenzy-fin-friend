import { useEffect, useState } from 'react';
import { Check, Loader2, RefreshCw, ShieldCheck, Sparkles } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { FestivalOfferBanner } from '@/components/subscriptions/FestivalOfferBanner';
import { fetchLiveFestivalOffer, festivalOfferPrice, formatOfferEndDate, type FestivalOffer } from '@/lib/festivalOffer';
import { fetchMyChristmasPriceLock, type PaidPlanPriceLock } from '@/lib/paidPlanInterest';
import { buyPlan, type PaidPlan } from '@/lib/razorpayCheckout';
import { useAuth } from '@/contexts/AuthContext';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import type { Tables } from '@/integrations/supabase/types';

type Plan = 'free' | 'standard' | 'premium';
type Feature = Tables<'subscription_features'>;
type PlanFeature = Tables<'subscription_plan_features'>;

// Whole rupees only — ₹29 / ₹49 / ₹71, never ₹29.00.
const formatInr = (value: number) => `₹${Math.round(value).toLocaleString('en-IN')}`;

const formatPercent = (value: number) =>
  new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2 }).format(value);

const formatFeatureLimit = (assignment: PlanFeature | undefined) => {
  if (!assignment || assignment.counting_method === 'none') return 'Available';
  if (assignment.is_unlimited) return 'Unlimited';
  if (assignment.counting_method === 'monthly') {
    return assignment.monthly_limit === null ? 'Unlimited / month' : `${assignment.monthly_limit.toLocaleString('en-IN')} / month`;
  }
  const recordLabel = assignment.counting_method === 'active' ? 'active' : 'total';
  return assignment.record_limit === null ? `Unlimited ${recordLabel}` : `${assignment.record_limit.toLocaleString('en-IN')} ${recordLabel}`;
};

const isAssignmentIncluded = (assignment: PlanFeature | undefined) =>
  Boolean(assignment && (assignment.is_enabled ?? assignment.is_included));

// Keep the public plan cards aligned with the features admins can configure.
// Some legacy catalogs contain multiple keys for one feature (for example,
// expenses and transaction-tracking), so resolve one catalog entry per group.
// Plan limits (synced with migrations 20261224210000/20261224211000 and Admin):
// Free explores every feature — 3 accounts, 5 goals, 10 investments,
// 5 recurring, ads, 50,000 AI tokens/month. Standard Rs.49/month —
// 10/15/50, unlimited recurring, no ads, Drive + email auto-add,
// 100,000 AI tokens/month. Premium Rs.119/3 months — unlimited
// records, no ads, 500,000 AI tokens/month. Values shown come from
// the database catalog, so Admin edits appear here automatically.
export const configurableFeatureGroups: Array<{ label: string; keys: string[] }> = [
  { label: 'Expense', keys: ['expenses', 'transaction-tracking'] },
  { label: 'Income', keys: ['income'] },
  { label: 'Accounts', keys: ['account-tracking', 'accounts'] },
  { label: 'Budgets', keys: ['budgets'] },
  { label: 'Savings', keys: ['savings-goals', 'savings'] },
  { label: 'Investments', keys: ['investment-tracking', 'investments'] },
  { label: 'Recurring', keys: ['recurring-transactions'] },
  { label: 'Lend & Borrow', keys: ['lend-borrow'] },
  { label: 'Calendar', keys: ['calendar-reminders', 'calendar'] },
  { label: 'Reminders', keys: ['financial-notes', 'notes'] },
  { label: 'Reports', keys: ['basic-reports', 'reports'] },
  { label: 'Google Drive backup', keys: ['google-drive-backup'] },
  { label: 'Email auto-add', keys: ['email-auto-add'] },
  { label: 'No ads', keys: ['no-ads'] },
  { label: 'AI Tokens', keys: ['ai-tokens', 'ai_tokens', 'ai-tokens-usage', 'ai-token', 'ai-insights', 'ai-assistant'] },
];

interface PlanComparisonProps {
  currentPlan?: Plan | null;
  onGetStarted?: () => void;
  onChooseFree?: () => void;
  compact?: boolean;
  signupMode?: boolean;
  /** Subscription page only: show Buy / Renew / Upgrade (Razorpay). */
  enableCheckout?: boolean;
  onPlanActivated?: () => void;
}

export const PlanComparison = ({
  currentPlan,
  onGetStarted,
  onChooseFree,
  compact = false,
  signupMode = false,
  enableCheckout = false,
  onPlanActivated,
}: PlanComparisonProps) => {
  const { user } = useAuth();
  const [buyingPlan, setBuyingPlan] = useState<PaidPlan | null>(null);
  const [failedPlan, setFailedPlan] = useState<PaidPlan | null>(null);
  const [priceLock, setPriceLock] = useState<PaidPlanPriceLock | null>(null);

  // A locked Notify-me price stays valid for the first payment even
  // after the festival ends -- show it on the cards.
  useEffect(() => {
    if (!enableCheckout || !user) return;
    let active = true;
    fetchMyChristmasPriceLock(user.id).then((lock) => {
      if (active && lock?.status === 'locked') setPriceLock(lock);
    });
    return () => { active = false; };
  }, [enableCheckout, user]);

  useEffect(() => {
    if (failedPlan && currentPlan === failedPlan) setFailedPlan(null);
  }, [currentPlan, failedPlan]);

  const handleBuy = async (plan: PaidPlan) => {
    if (buyingPlan) return; // double-tap guard; server order reuse is the second lock
    setBuyingPlan(plan);
    setFailedPlan(null);
    try {
      const result = await buyPlan(plan);
      toast.success(
        `${plan === 'standard' ? 'Standard' : 'Premium'} active${result.periodEnd ? ` till ${new Date(result.periodEnd).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' })}` : ''}. No autopay — renew manually before it ends.`,
      );
      onPlanActivated?.();
    } catch (buyError) {
      setFailedPlan(plan);
      // Payment may have succeeded server-side even if verify failed;
      // reload current plan so Buy/Try-again does not stay stale.
      onPlanActivated?.();
      toast.error(buyError instanceof Error ? buyError.message : 'Payment failed. Please try again.');
    } finally {
      setBuyingPlan(null);
    }
  };
  const [features, setFeatures] = useState<Feature[]>([]);
  const [assignments, setAssignments] = useState<PlanFeature[]>([]);
  const [standardPrice, setStandardPrice] = useState<number | null>(49);
  const [premiumMonthlyPrice, setPremiumMonthlyPrice] = useState<number | null>(119);
  const [premiumBillingMonths, setPremiumBillingMonths] = useState(3);
  const [standardBillingMonths, setStandardBillingMonths] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [pricingError, setPricingError] = useState<string | null>(null);
  const [retryKey, setRetryKey] = useState(0);
  const [festivalOffer, setFestivalOffer] = useState<FestivalOffer | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    setPricingError(null);

    const loadPlans = async () => {
      try {
        const [liveFestivalOffer, featuresResult, assignmentsResult, priceResult] = await Promise.all([
          fetchLiveFestivalOffer(),
          supabase
            .from('subscription_features')
            .select('*')
            .eq('is_active', true)
            .order('sort_order')
            .order('name'),
          supabase
            .from('subscription_plan_features')
            .select('plan, feature_key, is_included, is_enabled, counting_method, monthly_limit, record_limit, is_unlimited'),
          supabase
            .from('subscription_plan_prices')
            .select('plan, monthly_price_inr, billing_period_months')
            .in('plan', ['standard', 'premium']),
        ]);

        if (!active) return;
        if (featuresResult.error) throw featuresResult.error;
        if (assignmentsResult.error) throw assignmentsResult.error;

        setFestivalOffer(liveFestivalOffer);
        setFeatures(featuresResult.data ?? []);
        setAssignments(assignmentsResult.data ?? []);
        if (priceResult.error) {
          console.error('Could not load plan prices:', priceResult.error);
          setPricingError('Monthly pricing is temporarily unavailable.');
          setPremiumMonthlyPrice(null);
        } else {
          for (const price of priceResult.data ?? []) {
            if (price.plan === 'standard') {
              setStandardPrice(price.monthly_price_inr);
              setStandardBillingMonths(price.billing_period_months ?? 1);
            }
            if (price.plan === 'premium') {
              setPremiumMonthlyPrice(price.monthly_price_inr);
              setPremiumBillingMonths(price.billing_period_months ?? 3);
            }
          }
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
  const managedFeatures = configurableFeatureGroups.flatMap(({ label, keys }) => {
    const feature = features.find((item) => keys.includes(item.feature_key))
      ?? (keys.includes('ai-tokens') ? features.find((item) => ['ai tokens', 'ai assistant', 'ai insights', 'ai financial insights'].includes(item.name.trim().toLowerCase())) : undefined);
    return feature ? [{ feature, label }] : [];
  });
  const featureRows = managedFeatures.map(({ feature, label }) => {
    const freeAssignment = assignments.find((assignment) => assignment.feature_key === feature.feature_key && assignment.plan === 'free');
    const standardAssignment = assignments.find((assignment) => assignment.feature_key === feature.feature_key && assignment.plan === 'standard');
    // No fallback: a feature removed from Premium in Admin must not
    // reappear here just because Free has it. Admin preview uses the
    // same rule, so both lists always match.
    const premiumAssignment = assignments.find((assignment) => assignment.feature_key === feature.feature_key && assignment.plan === 'premium');
    const includedInFree = isAssignmentIncluded(freeAssignment);
    const includedInStandard = isAssignmentIncluded(standardAssignment);
    const includedInPremium = isAssignmentIncluded(premiumAssignment);
    return {
      ...feature,
      displayName: label,
      includedInFree,
      includedInStandard,
      includedInPremium,
      freeLimitLabel: includedInFree ? formatFeatureLimit(freeAssignment) : feature.availability === 'coming_soon' ? 'Coming soon' : 'Not available',
      standardLimitLabel: includedInStandard ? formatFeatureLimit(standardAssignment) : feature.availability === 'coming_soon' ? 'Coming soon' : 'Not available',
      premiumLimitLabel: includedInPremium ? formatFeatureLimit(premiumAssignment) : feature.availability === 'coming_soon' ? 'Coming soon' : 'Not available',
    };
  }).filter((feature) => feature.includedInFree || feature.includedInStandard || feature.includedInPremium);
  const renderPlanFeatures = (plan: Plan) => {
    const isPremium = plan === 'premium';
    const limitFor = (label: string, fallback: string) => {
      const row = featureRows.find((f) => f.displayName === label);
      if (!row) return fallback;
      const v = plan === 'free' ? row.freeLimitLabel : plan === 'standard' ? row.standardLimitLabel : row.premiumLimitLabel;
      // Strip trailing words: "3 total" -> "3", "50,000 / month" stays handled by caller
      return v.replace(/ (total|active)$/, '');
    };
    const fallbacks: Record<Plan, Record<string,string>> = {
      free:{Accounts:'3',Savings:'5',Investments:'10',Recurring:'5','AI Tokens':'50,000 / month'},
      standard:{Accounts:'10',Savings:'15',Investments:'50',Recurring:'Unlimited','AI Tokens':'100,000 / month'},
      premium:{Accounts:'Unlimited',Savings:'Unlimited',Investments:'Unlimited',Recurring:'Unlimited','AI Tokens':'500,000 / month'},
    };
    const f = fallbacks[plan];
    const rows = [
      'All features included',
      'Unlimited expense & income entries',
      `${limitFor('Accounts',f.Accounts)} accounts · ${limitFor('Savings',f.Savings)} goals`,
      `${limitFor('Investments',f.Investments)} investments · ${limitFor('Recurring',f.Recurring)} recurring`,
      `AI ${limitFor('AI Tokens',f['AI Tokens']).replace(' / month','')} tokens/month`,
      plan === 'free' ? 'Ads shown' : 'No ads',
    ];
    const borderClass = isPremium ? 'border-white/15' : plan === 'standard' ? 'border-amber-700/10' : 'border-emerald-700/10';
    return (
      <div className={`border-t pt-3 ${borderClass}`}>
        {loading ? (
          <p className={`text-sm ${isPremium ? 'text-white/65' : 'text-muted-foreground'}`}>Loading plan features.</p>
        ) : (
          <ul className="space-y-2">
            {rows.map((row) => (
              <li key={row} className={`flex items-start gap-2 text-sm font-medium ${isPremium ? 'text-white/95' : ''}`}>
                <Check className={`mt-0.5 h-4 w-4 shrink-0 ${isPremium ? 'text-amber-300' : 'text-emerald-600'}`} aria-hidden />
                <span>{row}</span>
              </li>
            ))}
          </ul>
        )}
        {error && !loading && (
          <button type="button" onClick={retry} className={`mt-2 inline-flex items-center gap-1 text-xs font-semibold ${isPremium ? 'text-amber-200' : 'text-emerald-700'}`}><RefreshCw className="h-3.5 w-3.5" aria-hidden />Refresh live limits</button>
        )}
      </div>
    );
  };
  // Festival-only offers: price = live festival discount (whole
  // rupees, e.g. 40% off = Rs.29/Rs.71) or the user's locked
  // Notify-me price if lower. Same rule in Admin preview and server
  // checkout (razorpay-create-order).
  const festivalPercent = festivalOffer ? Number(festivalOffer.discount_percent) : 0;
  const effectivePrice = (regular: number | null, lockPrice: number | null) => {
    if (regular === null) return { price: null as number | null, source: 'regular' as const };
    let price = regular;
    let source: 'regular' | 'festival' | 'price_lock' = 'regular';
    if (festivalPercent > 0) {
      const festival = festivalOfferPrice(regular, festivalPercent);
      if (festival < price) { price = festival; source = 'festival'; }
    }
    if (lockPrice !== null && lockPrice > 0 && lockPrice < price) { price = lockPrice; source = 'price_lock'; }
    return { price, source };
  };
  const lockedStandardPrice = priceLock ? priceLock.standard_price_inr : null;
  const lockedPremiumPrice = priceLock ? priceLock.premium_price_inr : null;
  const standardEffective = effectivePrice(standardPrice, lockedStandardPrice);
  const premiumEffective = effectivePrice(premiumMonthlyPrice, lockedPremiumPrice);
  const standardFestival = standardEffective.source === 'festival';
  const premiumFestival = premiumEffective.source === 'festival';
  const hasStandardDiscount = standardPrice !== null && standardEffective.price !== null && standardEffective.price < standardPrice;
  const hasPremiumDiscount = premiumMonthlyPrice !== null && premiumEffective.price !== null && premiumEffective.price < premiumMonthlyPrice;
  const standardDiscountedPrice = standardEffective.price;
  const discountedMonthlyPrice = premiumEffective.price;
  const isChristmasLock = festivalOffer?.festival_key === 'christmas-new-year';
  const festivalBadge = festivalOffer
    ? `${festivalOffer.icon} ${formatPercent(festivalPercent)}% OFF · till ${formatOfferEndDate(festivalOffer.ends_at)}`
    : '';
  const premiumPriceLabel = pricingError
    ? 'Price unavailable'
    : premiumMonthlyPrice === null
      ? 'Not open yet'
      : formatInr(discountedMonthlyPrice ?? premiumMonthlyPrice);
  const standardPriceLabel = pricingError
    ? 'Price unavailable'
    : standardPrice === null
      ? 'Not open yet'
      : formatInr(standardPrice);
  const premiumPriceDescription =
    pricingError ??
    (premiumMonthlyPrice === null
      ? 'Quarterly billing in INR. Price will appear when configured.'
      : hasPremiumDiscount
        ? premiumFestival
          ? isChristmasLock
            ? `Christmas & New Year price till ${formatOfferEndDate(festivalOffer!.ends_at)}. Renewal ${formatInr(premiumMonthlyPrice)} / ${premiumBillingMonths} months regular price.`
            : `Offer price till ${formatOfferEndDate(festivalOffer!.ends_at)}. Renewal ${formatInr(premiumMonthlyPrice)} / ${premiumBillingMonths} months regular price.`
          : premiumEffective.source === 'price_lock'
            ? `Your locked price. Renewal ${formatInr(premiumMonthlyPrice)} / ${premiumBillingMonths} months regular price.`
            : ' '
        : ' ');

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
      aria-labelledby="plan-comparison-title"
    >
      <header className={`mx-auto max-w-2xl text-center ${compact ? 'space-y-2' : 'space-y-3'}`}>
          <Badge
            variant="secondary"
            className="gap-1.5 border border-emerald-600/15 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300"
          >
            <Sparkles className="h-3.5 w-3.5" aria-hidden />
            Plans & offers
          </Badge>
          <h2 id="plan-comparison-title" className={compact ? 'text-2xl font-bold tracking-tight sm:text-3xl' : 'text-3xl font-bold tracking-tight sm:text-4xl'}>
            {enableCheckout ? 'Choose your plan. One payment, no autopay.' : 'All features. Every plan.'}
          </h2>
          <p className="text-muted-foreground">
            {enableCheckout
              ? 'Pay once with UPI, card or netbanking. Renew manually before expiry — money is never taken automatically. Your data stays safe even after a plan ends.'
              : 'Paid plans only raise limits and remove ads. Existing users also get live offers on renewal — offer price applies automatically at checkout.'}
          </p>
      </header>

      {festivalOffer && (standardFestival || premiumFestival) && (
        <div className="mx-auto max-w-3xl">
          <FestivalOfferBanner offer={festivalOffer} regularPrices={{ standard: standardPrice ?? 49, premium: premiumMonthlyPrice ?? 119 }} />
        </div>
      )}

      <div className={`grid gap-4 sm:gap-5 ${signupMode ? 'grid-cols-1 sm:grid-cols-2 xl:grid-cols-3' : 'md:grid-cols-2 xl:grid-cols-3'}`}>
        <Card
          className={`rounded-3xl overflow-hidden border-emerald-600/25 bg-gradient-to-br from-emerald-500/[0.07] to-card shadow-sm ${
            currentPlan === 'free' ? 'ring-2 ring-emerald-600/20' : ''
          }`}
        >
          <div className="h-1 bg-gradient-to-r from-emerald-700 to-emerald-400" />
          <CardHeader
            className="flex-row items-start justify-between gap-4 px-3 pb-0 pt-3 sm:px-4 sm:pb-0 sm:pt-4"
          >
            <div className="space-y-1">
              <Badge className="border-emerald-600/15 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300">
                Start here · No card needed
              </Badge>
              <CardTitle className={compact ? 'text-lg' : 'text-xl'}>Free</CardTitle>
            </div>
            {currentPlan === 'free' && (
              <Badge className="shrink-0 bg-emerald-700 text-white hover:bg-emerald-700">
                {signupMode ? 'Selected for signup' : 'Current plan'}
              </Badge>
            )}
          </CardHeader>
          <CardContent className={compact ? 'space-y-1.5 p-3 pt-0 sm:p-4 sm:pt-0' : 'space-y-1.5 p-3 pt-0 sm:p-4 sm:pt-0'}>
            <p
              className={`font-bold tracking-tight text-emerald-950 dark:text-emerald-100 ${
                compact ? 'text-2xl' : 'text-3xl'
              }`}
            >
              ₹0 <span className="text-sm font-normal text-muted-foreground">forever</span>
            </p>
            <p className="min-h-4 text-xs text-muted-foreground">All features to explore. Ads shown.</p>
            {renderPlanFeatures('free')}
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

        <Card className={`relative rounded-3xl overflow-hidden border-amber-400/40 bg-gradient-to-br from-amber-300/[0.14] to-card shadow-sm ${currentPlan === 'standard' ? 'ring-2 ring-amber-500/20' : ''}`}>
          <div className="h-1 bg-gradient-to-r from-yellow-400 to-amber-300" />
          <CardHeader className="flex-row items-start justify-between gap-3 px-3 pb-0 pt-3 sm:px-4 sm:pb-0 sm:pt-4">
            <div className="min-w-0 space-y-1">
              <Badge className="border-amber-600/20 bg-amber-500/10 text-amber-900 dark:text-amber-200">Most popular</Badge>
              <CardTitle className={compact ? 'text-lg' : 'text-xl'}>Standard</CardTitle>
            </div>
            {/* Badges stack in flow (never absolute) so festival +
                Current plan cannot overlap on mobile. */}
            <div className="flex shrink-0 flex-col items-end gap-1.5">
              {hasStandardDiscount && <div className="whitespace-nowrap rounded-full border border-amber-500/25 bg-amber-300/30 px-2.5 py-1 text-[11px] font-semibold text-amber-950 shadow-sm">{standardFestival ? festivalBadge : 'Locked price'}</div>}
              {currentPlan === 'standard' && <Badge className="shrink-0 bg-amber-600 text-white hover:bg-amber-600">Current plan</Badge>}
            </div>
          </CardHeader>
          <CardContent className={compact ? 'space-y-1.5 p-3 pt-0 sm:p-4 sm:pt-0' : 'space-y-1.5 p-3 pt-0 sm:p-4 sm:pt-0'}>
            <p className={`font-bold tracking-tight text-amber-950 dark:text-amber-100 ${compact ? 'text-2xl' : 'text-3xl'}`}>
              {hasStandardDiscount ? formatInr(standardDiscountedPrice ?? standardPrice ?? 0) : standardPriceLabel}
              {hasStandardDiscount && standardPrice !== null && <span className="ml-2 align-middle text-base font-semibold text-muted-foreground line-through">{formatInr(standardPrice)}</span>}
              {standardPrice !== null && !pricingError && <span className="ml-2 text-sm font-normal text-muted-foreground">/ {standardBillingMonths === 1 ? 'month' : `${standardBillingMonths} months`}</span>}
            </p>
            <p className="min-h-4 text-xs text-muted-foreground">
              {hasStandardDiscount && standardPrice !== null && standardDiscountedPrice !== null ? <span className="mr-2 rounded-full bg-emerald-600/10 px-2 py-0.5 font-bold text-emerald-700 dark:text-emerald-300">Save {formatInr(standardPrice - standardDiscountedPrice)}</span> : null}
              {hasStandardDiscount && standardPrice !== null
                ? standardFestival
                  ? isChristmasLock
                    ? `Christmas & New Year price till ${formatOfferEndDate(festivalOffer!.ends_at)}. Renewal ${formatInr(standardPrice)} / ${standardBillingMonths === 1 ? 'month' : `${standardBillingMonths} months`} regular price.`
                    : `Offer price till ${formatOfferEndDate(festivalOffer!.ends_at)}. Renewal ${formatInr(standardPrice)} / ${standardBillingMonths === 1 ? 'month' : `${standardBillingMonths} months`} regular price.`
                  : standardEffective.source === 'price_lock' ? `Your locked price. Renewal ${formatInr(standardPrice)} regular price.` : ' '
                : ' '}
            </p>
            {renderPlanFeatures('standard')}
            {enableCheckout ? (
              <Button
                type="button"
                className="h-11 w-full bg-amber-600 text-white hover:bg-amber-700"
                disabled={buyingPlan !== null || currentPlan === 'premium'}
                onClick={() => handleBuy('standard')}
              >
                {buyingPlan === 'standard'
                  ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden /> Opening payment…</>
                  : currentPlan === 'premium'
                    ? 'Premium active'
                    : failedPlan === 'standard'
                      ? 'Try again'
                      : currentPlan === 'standard'
                        ? `Renew Standard · ${formatInr(standardDiscountedPrice ?? standardPrice ?? 0)}`
                        : `Buy Standard · ${formatInr(standardDiscountedPrice ?? standardPrice ?? 0)}`}
              </Button>
            ) : (
              <Button type="button" className="h-11 w-full bg-amber-500 font-semibold text-amber-950 hover:bg-amber-400" onClick={onGetStarted} disabled={!onGetStarted}>
                Start free · Standard inside
              </Button>
            )}
          </CardContent>
        </Card>

        <Card
          className={`relative rounded-3xl overflow-hidden border-amber-400/40 bg-[linear-gradient(135deg,#18352e_0%,#214b40_54%,#2da66a_100%)] text-white shadow-[0_20px_60px_-30px_rgba(24,53,46,0.65)] ${
            currentPlan === 'premium' ? 'ring-2 ring-amber-400/30' : ''
          }`}
        >
          <div className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-amber-300 via-amber-500 to-yellow-200" />
          <CardHeader
            className="flex-row items-start justify-between gap-3 px-3 pb-0 pt-4 sm:px-4 sm:pb-0 sm:pt-4"
          >
            <div className="min-w-0 space-y-1">
              <Badge className="border border-amber-200/30 bg-amber-300/15 text-amber-100">
                Best value
              </Badge>
              <CardTitle className={compact ? 'text-lg text-white' : 'text-xl text-white'}>
                Premium
              </CardTitle>
            </div>
            <div className="flex shrink-0 flex-col items-end gap-1.5">
              <div className="whitespace-nowrap rounded-full border border-amber-100/30 bg-amber-200/20 px-2.5 py-1 text-[11px] font-semibold text-amber-50 shadow-sm">
                {hasPremiumDiscount
                  ? premiumFestival
                    ? festivalBadge
                    : 'Locked price'
                  : 'More insights'}
              </div>
              {currentPlan === 'premium' && (
                <Badge className="shrink-0 bg-amber-300 text-[#18352e] hover:bg-amber-300">Current plan</Badge>
              )}
            </div>
          </CardHeader>
          <CardContent className={compact ? 'space-y-1.5 p-3 pt-0 sm:p-4 sm:pt-0' : 'space-y-1.5 p-3 pt-0 sm:p-4 sm:pt-0'}>
            <p className={`font-bold tracking-tight text-white ${compact ? 'text-2xl' : 'text-3xl'}`}>
              {premiumPriceLabel}
              {hasPremiumDiscount && premiumMonthlyPrice !== null && <span className="ml-2 align-middle text-base font-semibold text-white/60 line-through">{formatInr(premiumMonthlyPrice)}</span>}
              {premiumMonthlyPrice !== null && !pricingError && (
                <span className="ml-2 text-sm font-normal text-white/75">/ {premiumBillingMonths === 1 ? 'month' : `${premiumBillingMonths} months`}</span>
              )}
            </p>
            <p className="min-h-4 text-xs text-white/75">
              {discountedMonthlyPrice !== null && premiumMonthlyPrice !== null && !pricingError ? <span className="mr-2 rounded-full bg-amber-300/20 px-2 py-0.5 font-bold text-amber-100">≈{formatInr(discountedMonthlyPrice / premiumBillingMonths)}/month{hasPremiumDiscount ? ` · Save ${formatInr(premiumMonthlyPrice - discountedMonthlyPrice)}` : ''}</span> : null}
              {premiumPriceDescription}
            </p>
            {renderPlanFeatures('premium')}
            {enableCheckout ? (
              <Button
                type="button"
                className="h-11 w-full bg-amber-300 font-semibold text-[#18352e] hover:bg-amber-200"
                disabled={buyingPlan !== null}
                onClick={() => handleBuy('premium')}
              >
                {buyingPlan === 'premium'
                  ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden /> Opening payment…</>
                  : failedPlan === 'premium'
                    ? 'Try again'
                    : currentPlan === 'premium'
                      ? `Renew Premium · ${formatInr(discountedMonthlyPrice ?? premiumMonthlyPrice ?? 0)}`
                      : currentPlan === 'standard'
                        ? `Upgrade to Premium · ${formatInr(discountedMonthlyPrice ?? premiumMonthlyPrice ?? 0)}`
                        : `Buy Premium · ${formatInr(discountedMonthlyPrice ?? premiumMonthlyPrice ?? 0)}`}
              </Button>
            ) : (
              <Button
                type="button"
                className="h-11 w-full bg-amber-300 font-semibold text-[#18352e] hover:bg-amber-200"
                onClick={onGetStarted}
                disabled={!onGetStarted}
              >
                Start free · Premium inside
              </Button>
            )}
          </CardContent>
        </Card>
      </div>

      <div className="mx-auto flex max-w-3xl flex-wrap items-center justify-center gap-x-5 gap-y-2 rounded-2xl border border-emerald-600/15 bg-emerald-500/[0.06] px-4 py-3 text-center text-xs font-semibold text-emerald-900 dark:text-emerald-200 sm:text-sm">
        {['One payment','No autopay','Manual renewal','Data safe after expiry'].map((x)=>(
          <span key={x} className="inline-flex items-center gap-1.5"><ShieldCheck className="h-4 w-4 text-emerald-600" aria-hidden />{x}</span>
        ))}
      </div>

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
