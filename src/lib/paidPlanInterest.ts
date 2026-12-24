import { supabase } from '@/integrations/supabase/client';

// Christmas & New Year price lock (migration 20261224214000).
//
// Paid plans are not open yet. Tapping "Notify me" before the deadline
// saves the interest on the server and locks the offer price for that
// account: Standard Rs.29 / Premium Rs.71 for the first paid payment
// when payments open, even after 1 Jan. Renewal is the regular price.
// The server timestamps the claim and fixes the prices; the client can
// neither backdate a lock nor change the amount.

export const CHRISTMAS_LOCK_OFFER_KEY = 'christmas-new-year-2026';
export const CHRISTMAS_LOCK_STANDARD_INR = 29;
export const CHRISTMAS_LOCK_PREMIUM_INR = 71;
/** Last instant a new lock can be claimed: 1 Jan 2027, 23:59:59 IST. */
export const CHRISTMAS_LOCK_DEADLINE_MS = Date.parse('2027-01-01T23:59:59+05:30');

export interface PaidPlanPriceLock {
  id: string;
  user_id: string;
  email: string | null;
  offer_key: string;
  offer_name: string;
  discount_percent: number;
  standard_price_inr: number;
  premium_price_inr: number;
  standard_regular_price_inr: number;
  premium_regular_price_inr: number;
  status: 'locked' | 'redeemed' | 'cancelled';
  locked_at: string;
}

const LOCK_COLUMNS =
  'id, user_id, email, offer_key, offer_name, discount_percent, ' +
  'standard_price_inr, premium_price_inr, standard_regular_price_inr, ' +
  'premium_regular_price_inr, status, locked_at';

const normalizeLock = (row: Record<string, unknown> | null): PaidPlanPriceLock | null => {
  if (!row) return null;
  return {
    ...(row as unknown as PaidPlanPriceLock),
    discount_percent: Number(row.discount_percent),
    standard_price_inr: Number(row.standard_price_inr),
    premium_price_inr: Number(row.premium_price_inr),
    standard_regular_price_inr: Number(row.standard_regular_price_inr),
    premium_regular_price_inr: Number(row.premium_regular_price_inr),
  };
};

/** True while a new Christmas lock can still be claimed. */
export const isChristmasLockOpen = (now: Date = new Date()): boolean =>
  now.getTime() <= CHRISTMAS_LOCK_DEADLINE_MS;

/**
 * The signed-in user's existing Christmas lock, or null.
 * Returns null before the migration has run (table missing) so the UI
 * falls back to the device-local interest flag instead of breaking.
 */
export async function fetchMyChristmasPriceLock(
  userId: string,
): Promise<PaidPlanPriceLock | null> {
  const { data, error } = await supabase
    .from('paid_plan_interests' as never)
    .select(LOCK_COLUMNS)
    .eq('user_id', userId)
    .eq('offer_key', CHRISTMAS_LOCK_OFFER_KEY)
    .maybeSingle();
  if (error) return null;
  return normalizeLock(data as Record<string, unknown> | null);
}

/**
 * Claim the lock on the server (idempotent — repeat taps return the
 * same row). Throws with a plain message when signed out, when the
 * deadline has passed, or when the server cannot be reached, so the
 * button can show a retry instead of pretending the price is locked.
 */
export async function claimChristmasPriceLock(): Promise<PaidPlanPriceLock> {
  const { data, error } = await (supabase as never as {
    rpc: (fn: string) => Promise<{ data: unknown; error: { message: string } | null }>;
  }).rpc('claim_christmas_price_lock');
  if (error) throw new Error(error.message);
  const lock = normalizeLock(data as Record<string, unknown> | null);
  if (!lock) throw new Error('Could not lock the Christmas price. Please try again.');
  return lock;
}
