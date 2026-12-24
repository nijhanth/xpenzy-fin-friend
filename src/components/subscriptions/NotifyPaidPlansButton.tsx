import { useEffect, useRef, useState } from 'react';
import { BellRing, Check, Loader2, Lock } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  PAID_PLAN_NOTIFY_MAILTO,
  hasPaidPlanInterest,
  recordPaidPlanInterest,
} from '@/lib/planLimits';
import {
  CHRISTMAS_LOCK_PREMIUM_INR,
  CHRISTMAS_LOCK_STANDARD_INR,
  claimChristmasPriceLock,
  fetchMyChristmasPriceLock,
  isChristmasLockOpen,
  type PaidPlanPriceLock,
} from '@/lib/paidPlanInterest';
import { supabase } from '@/integrations/supabase/client';
import { currentStoredUserId } from '@/lib/userIsolation';

// "Notify me" while paid plans are not open yet.
//
// Interest is saved on the server (paid_plan_interests), and tapping
// before 1 Jan 2027 locks the Christmas price for the account:
// Standard Rs.29 / Premium Rs.71 for the first payment when payments
// open, even after 1 Jan. The device-local flag stays as an offline
// hint and for accounts that tapped before the server table existed —
// those are claimed on the server automatically on next open, while
// the lock window is still open.
export const NotifyPaidPlansButton = ({
  userId,
  className,
  noteClassName = 'text-xs text-muted-foreground',
}: {
  userId?: string | null;
  className?: string;
  noteClassName?: string;
}) => {
  const ownerId = userId ?? currentStoredUserId();
  const [lock, setLock] = useState<PaidPlanPriceLock | null>(null);
  const [localSaved, setLocalSaved] = useState(() => hasPaidPlanInterest(ownerId));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [signedOut, setSignedOut] = useState(false);
  const autoClaimTried = useRef(false);

  // On open: read the server lock. If this device already saved interest
  // before the server table existed, claim the lock now (still inside
  // the window) so the earlier tap is honoured.
  useEffect(() => {
    let active = true;
    const sync = async () => {
      const { data } = await supabase.auth.getUser();
      const authUserId = data.user?.id ?? null;
      if (!active) return;
      setSignedOut(!authUserId);
      if (!authUserId) return;
      const existing = await fetchMyChristmasPriceLock(authUserId);
      if (!active) return;
      if (existing) {
        recordPaidPlanInterest(authUserId);
        setLocalSaved(true);
        setLock(existing);
        return;
      }
      if (
        hasPaidPlanInterest(authUserId) &&
        isChristmasLockOpen() &&
        !autoClaimTried.current
      ) {
        autoClaimTried.current = true;
        try {
          const claimed = await claimChristmasPriceLock();
          if (active) setLock(claimed);
        } catch {
          // Keep the local saved state; the button offers a retry below.
          if (active) {
            setError('Your price is not locked on the server yet. Tap to retry.');
          }
        }
      }
    };
    void sync();
    return () => {
      active = false;
    };
  }, []);

  const claim = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const { data } = await supabase.auth.getUser();
      const authUserId = data.user?.id ?? null;
      if (!authUserId) {
        setSignedOut(true);
        setError('Sign in first, then tap Notify me to lock your price.');
        return;
      }
      const claimed = await claimChristmasPriceLock();
      recordPaidPlanInterest(authUserId);
      setLocalSaved(true);
      setLock(claimed);
    } catch (claimError) {
      // Offline or server not ready: keep a device-local hint, but say
      // plainly that the server lock did not happen yet.
      recordPaidPlanInterest(ownerId);
      setLocalSaved(true);
      setError(
        claimError instanceof Error && /closed on 1 Jan/.test(claimError.message)
          ? 'The Christmas price lock closed on 1 Jan. We’ll still show paid plans here when they open.'
          : 'Could not lock your price on the server yet. Check your connection and tap again.',
      );
    } finally {
      setBusy(false);
    }
  };

  if (lock) {
    return (
      <div className="space-y-1">
        <p className="flex items-center gap-1.5 text-sm font-medium text-emerald-700 dark:text-emerald-300" role="status">
          <Lock className="h-4 w-4 shrink-0" aria-hidden />
          Price locked for you — Standard ₹{lock.standard_price_inr} / Premium ₹{lock.premium_price_inr}.
        </p>
        <p className={noteClassName}>
          Pay this price when payments open, even after 1 Jan. Renewal is the regular price.
          Want an email too?{' '}
          <a href={PAID_PLAN_NOTIFY_MAILTO} className="font-medium text-primary underline-offset-2 hover:underline">
            Email support@xpenzy.in
          </a>
        </p>
      </div>
    );
  }

  const lockOpen = isChristmasLockOpen();

  return (
    <div className="space-y-1">
      <Button
        type="button"
        className={className ?? 'h-11 bg-emerald-700 text-white hover:bg-emerald-800'}
        onClick={() => void claim()}
        disabled={busy}
      >
        {busy ? (
          <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden />
        ) : localSaved ? (
          <Check className="mr-2 h-4 w-4" aria-hidden />
        ) : (
          <BellRing className="mr-2 h-4 w-4" aria-hidden />
        )}
        {busy
          ? 'Locking your price…'
          : localSaved
            ? 'Saved — tap to lock price'
            : 'Notify me'}
      </Button>
      {lockOpen && !signedOut && (
        <p className={noteClassName}>
          Tap before 1 Jan to lock Standard ₹{CHRISTMAS_LOCK_STANDARD_INR} / Premium ₹
          {CHRISTMAS_LOCK_PREMIUM_INR} — pay when payments open.
        </p>
      )}
      {signedOut && lockOpen && (
        <p className={noteClassName}>
          Sign in, then tap Notify me before 1 Jan to lock Standard ₹{CHRISTMAS_LOCK_STANDARD_INR} /
          Premium ₹{CHRISTMAS_LOCK_PREMIUM_INR}.
        </p>
      )}
      {error && (
        <p className="text-xs text-destructive" role="alert">
          {error}
        </p>
      )}
    </div>
  );
};
