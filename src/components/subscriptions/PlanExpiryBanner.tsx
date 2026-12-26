import { useEffect, useState } from 'react';
import { AlarmClock, ChevronRight } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { supabase } from '@/integrations/supabase/client';

// In-app renewal reminder: shows on Home when a paid plan ends within
// 7 days (same 7/3/1/0-day points as the push reminder), and for a week
// after expiry. Manual renewal, no autopay -- tapping opens Subscription.

interface ExpiryState {
  plan: 'standard' | 'premium';
  expiresAt: string;
  daysLeft: number; // IST calendar days; 0 = ends today, negative = expired
}

const istDateKey = (d: Date) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(d);

export const planDaysLeft = (expiresAt: string, now: Date = new Date()): number => {
  const today = Date.parse(`${istDateKey(now)}T12:00:00Z`);
  const expiryDay = Date.parse(`${istDateKey(new Date(expiresAt))}T12:00:00Z`);
  return Math.round((expiryDay - today) / 86400000);
};

export const PlanExpiryBanner = ({ onOpenPlans }: { onOpenPlans: () => void }) => {
  const { user } = useAuth();
  const [state, setState] = useState<ExpiryState | null>(null);

  useEffect(() => {
    if (!user) return;
    let active = true;
    (async () => {
      const { data, error } = await supabase
        .from('user_subscriptions')
        .select('plan, plan_expires_at, last_paid_plan')
        .eq('user_id', user.id)
        .maybeSingle();
      if (!active || error || !data?.plan_expires_at) return;
      const daysLeft = planDaysLeft(data.plan_expires_at as string);
      const paidPlan = data.plan === 'standard' || data.plan === 'premium'
        ? data.plan
        // Just expired: plan already flipped to Free, expiry date kept.
        : daysLeft < 0 && daysLeft >= -7 && (data.last_paid_plan === 'standard' || data.last_paid_plan === 'premium')
          ? data.last_paid_plan : null;
      if (!paidPlan || daysLeft > 7 || daysLeft < -7) return;
      setState({ plan: paidPlan, expiresAt: data.plan_expires_at as string, daysLeft });
    })();
    return () => { active = false; };
  }, [user]);

  if (!state) return null;
  const planName = state.plan === 'standard' ? 'Standard' : 'Premium';
  const expiryLabel = new Date(state.expiresAt).toLocaleDateString('en-IN', {
    day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata',
  });
  const message = state.daysLeft < 0
    ? `${planName} expired on ${expiryLabel}. Your data is safe — renew to get paid features back.`
    : state.daysLeft === 0
      ? `${planName} ends today (${expiryLabel}). Renew now — no autopay, one payment.`
      : `${planName} ends in ${state.daysLeft} day${state.daysLeft === 1 ? '' : 's'} (${expiryLabel}). Renew manually — no autopay.`;

  return (
    <button
      type="button"
      onClick={onOpenPlans}
      className="flex w-full items-center gap-3 rounded-2xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-left"
    >
      <AlarmClock className="h-5 w-5 shrink-0 text-amber-700 dark:text-amber-300" aria-hidden />
      <span className="min-w-0 flex-1 text-sm font-medium text-foreground">{message}</span>
      <span className="flex shrink-0 items-center gap-0.5 text-sm font-semibold text-amber-800 dark:text-amber-200">
        Renew <ChevronRight className="h-4 w-4" aria-hidden />
      </span>
    </button>
  );
};
