import { supabase } from '@/integrations/supabase/client';

export interface FestivalOffer {
  id: string;
  festival_key: string;
  name: string;
  icon: string;
  festival_date: string;
  discount_percent: number;
  starts_at: string;
  ends_at: string;
  banner_text: string;
  banner_color: string;
  is_active: boolean;
}

/**
 * The ONE live festival offer shown (active + inside its window), or null.
 * If two overlap, biggest discount wins; ties go to latest-ending
 * (Christmas & New Year till 1 Jan beats Christmas till 25 Dec at 40%).
 * RLS already restricts reads to live offers; the window filter is repeated
 * here so a stale cached row can never keep an expired banner on screen.
 * Returns null before the festival_offers migration has run.
 */
export async function fetchLiveFestivalOffer(): Promise<FestivalOffer | null> {
  const now = new Date().toISOString();
  const { data, error } = await supabase
    .from('festival_offers' as never)
    .select('id, festival_key, name, icon, festival_date, discount_percent, starts_at, ends_at, banner_text, banner_color, is_active')
    .eq('is_active', true)
    .lte('starts_at', now)
    .gte('ends_at', now)
    .order('discount_percent', { ascending: false })
    .order('ends_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) return null;
  return (data as FestivalOffer | null) ?? null;
}

// Whole rupees, exactly like the server checkout (offerPriceInr in
// supabase/functions/_shared/razorpay.ts): 40% off Rs.49 = Rs.29 and
// 40% off Rs.119 = Rs.71 — never Rs.29.40 / Rs.71.40 in the banner
// while checkout charges Rs.29 / Rs.71.
export const festivalOfferPrice = (regularPrice: number, discountPercent: number) =>
  Math.max(1, Math.round(regularPrice * (1 - discountPercent / 100)));

export const formatOfferEndDate = (endsAt: string) =>
  new Date(endsAt).toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    timeZone: 'Asia/Kolkata',
  });

/** Regular plan prices from Admin (subscription_plan_prices). */
export async function fetchRegularPlanPrices(): Promise<{ standard: number; premium: number }> {
  const { data } = await supabase
    .from('subscription_plan_prices')
    .select('plan, monthly_price_inr')
    .in('plan', ['standard', 'premium']);
  return {
    standard: Number(data?.find((r) => r.plan === 'standard')?.monthly_price_inr) || 49,
    premium: Number(data?.find((r) => r.plan === 'premium')?.monthly_price_inr) || 119,
  };
}

/**
 * Banner price text is automatic — regular prices x festival discount,
 * whole rupees, exactly what plan page and checkout charge. Changing
 * discount in Admin or regular price updates it everywhere; the stored
 * banner_text is never shown stale.
 */
export const autoBannerText = (discountPercent: number, standardRegular = 49, premiumRegular = 119) =>
  `Standard ₹${festivalOfferPrice(standardRegular, discountPercent)} · Premium ₹${festivalOfferPrice(premiumRegular, discountPercent)}`;
