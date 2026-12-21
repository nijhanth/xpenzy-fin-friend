import { useEffect, useState } from 'react';
import { CalendarClock, Crown, ShieldCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Progress } from '@/components/ui/progress';
import { supabase } from '@/integrations/supabase/client';

// One clear message whenever a plan limit stops an add, e.g.
// "Free limit reached: 50 / 50 expenses this month", with Upgrade and
// "Wait till next month" actions and reassurance that existing data is
// safe. Enforcement sites call showPlanLimitReached(); the host mounted in
// FinancialProvider renders the dialog and fills in the exact plan name and
// used count (mirroring how the database trigger counts) when the caller
// only knows the limit.

export type PlanLimitFeature = 'expenses' | 'income' | 'savings-goals' | 'investments' | 'ai-tokens';

export interface PlanLimitDetail {
  feature: PlanLimitFeature;
  limit: number;
  used?: number;
  planName?: string;
  note?: string;
}

const FEATURE_COPY: Record<PlanLimitFeature, { unit: string; period: string; monthly: boolean; waitHint: string }> = {
  expenses: { unit: 'expenses', period: 'this month', monthly: true, waitHint: 'You can add expenses again from the 1st of next month.' },
  income: { unit: 'income entries', period: 'this month', monthly: true, waitHint: 'You can add income again from the 1st of next month.' },
  'savings-goals': { unit: 'active savings goals', period: '', monthly: false, waitHint: 'Close an active goal to free a slot, or upgrade for more goals.' },
  investments: { unit: 'investments', period: '', monthly: false, waitHint: 'Upgrade to create more investments.' },
  'ai-tokens': { unit: 'AI tokens', period: 'this month', monthly: true, waitHint: 'AI replies start again from the 1st of next month.' },
};

const PLAN_NAMES: Record<string, string> = { free: 'Free', standard: 'Standard', premium: 'Premium' };

export const planLimitHeadline = (detail: PlanLimitDetail) => {
  const copy = FEATURE_COPY[detail.feature];
  const used = Math.max(detail.used ?? detail.limit, detail.limit);
  return `${detail.planName ?? 'Free'} limit reached: ${used.toLocaleString('en-IN')} / ${detail.limit.toLocaleString('en-IN')} ${copy.unit}${copy.period ? ` ${copy.period}` : ''}`;
};

const PLAN_LIMIT_EVENT = 'xpenzy:plan-limit';

export const showPlanLimitReached = (detail: PlanLimitDetail) => {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent<PlanLimitDetail>(PLAN_LIMIT_EVENT, { detail }));
};

// Exact used count, counted the same way enforcement counts it: monthly
// features by created_at in the current (UTC) month, savings by active
// goals, investments by total records.
const fetchUsedCount = async (feature: PlanLimitFeature, userId: string): Promise<number | null> => {
  const now = new Date();
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString();
  if (feature === 'expenses' || feature === 'income') {
    const { count, error } = await supabase
      .from(feature === 'expenses' ? 'expense_entries' : 'income_entries')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', userId)
      .gte('created_at', monthStart);
    return error ? null : count;
  }
  if (feature === 'savings-goals') {
    const { count, error } = await supabase
      .from('savings_goals')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', userId)
      .eq('status', 'active');
    return error ? null : count;
  }
  if (feature === 'investments') {
    const { count, error } = await supabase
      .from('investment_entries')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', userId);
    return error ? null : count;
  }
  const { data, error } = await supabase
    .from('ai_token_usage')
    .select('total_tokens')
    .eq('user_id', userId)
    .gte('created_at', monthStart);
  return error ? null : (data ?? []).reduce((sum, row) => sum + Math.max(0, row.total_tokens || 0), 0);
};

export const PlanLimitDialogHost = () => {
  const [detail, setDetail] = useState<PlanLimitDetail | null>(null);

  useEffect(() => {
    const onLimit = (event: Event) => {
      const next = (event as CustomEvent<PlanLimitDetail>).detail;
      if (!next || !FEATURE_COPY[next.feature]) return;
      setDetail(next);
      // Fill in plan name + exact used count; the dialog already shows
      // used = limit until (and unless) this returns.
      if (next.planName && next.used !== undefined) return;
      void (async () => {
        try {
          const { data: authData } = await supabase.auth.getUser();
          if (!authData.user) return;
          const [{ data: subscription }, used] = await Promise.all([
            supabase.from('user_subscriptions').select('plan').eq('user_id', authData.user.id).maybeSingle(),
            next.used === undefined ? fetchUsedCount(next.feature, authData.user.id) : Promise.resolve(next.used),
          ]);
          setDetail((current) => (current === next || (current && current.feature === next.feature && current.limit === next.limit)
            ? {
                ...next,
                planName: next.planName ?? PLAN_NAMES[subscription?.plan ?? 'free'] ?? 'Free',
                used: used ?? next.used,
              }
            : current));
        } catch {
          // Keep the limit-only message; it is already accurate.
        }
      })();
    };
    window.addEventListener(PLAN_LIMIT_EVENT, onLimit);
    return () => window.removeEventListener(PLAN_LIMIT_EVENT, onLimit);
  }, []);

  if (!detail) return null;
  const copy = FEATURE_COPY[detail.feature];
  const used = Math.max(detail.used ?? detail.limit, detail.limit);
  const pct = detail.limit > 0 ? Math.min(100, (used / detail.limit) * 100) : 100;

  const upgrade = () => {
    setDetail(null);
    window.dispatchEvent(new CustomEvent('xpenzy:navigate', { detail: 'subscription' }));
  };

  return (
    <Dialog open onOpenChange={(open) => { if (!open) setDetail(null); }}>
      <DialogContent className="max-w-sm gap-3 rounded-3xl p-5">
        <DialogHeader className="space-y-1 text-left">
          <DialogTitle className="flex items-start gap-2 text-base leading-snug">
            <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-amber-500/15 text-amber-600 dark:text-amber-400">
              <CalendarClock className="h-4 w-4" aria-hidden />
            </span>
            <span>{planLimitHeadline(detail)}</span>
          </DialogTitle>
          <DialogDescription className="pl-10 text-sm">
            {copy.waitHint}
            {detail.note ? ` ${detail.note}` : ''}
          </DialogDescription>
        </DialogHeader>

        <div className="pl-10">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>Used</span>
            <span className="font-semibold tabular-nums text-foreground">
              {used.toLocaleString('en-IN')} / {detail.limit.toLocaleString('en-IN')}
            </span>
          </div>
          <Progress value={pct} className="mt-1.5 h-2 [&>div]:bg-amber-500" aria-label="Plan usage" />
          <p className="mt-3 flex items-start gap-1.5 rounded-xl bg-emerald-500/10 px-3 py-2 text-xs font-medium text-emerald-800 dark:text-emerald-300">
            <ShieldCheck className="mt-px h-3.5 w-3.5 shrink-0" aria-hidden />
            Existing data is safe. Nothing is deleted — this only pauses adding more.
          </p>
        </div>

        <DialogFooter className="flex-col gap-2 pl-10 sm:flex-col sm:space-x-0">
          <Button type="button" className="h-11 w-full bg-emerald-700 text-white hover:bg-emerald-800" onClick={upgrade}>
            <Crown className="mr-2 h-4 w-4" aria-hidden />
            Upgrade
          </Button>
          <Button type="button" variant="outline" className="h-11 w-full" onClick={() => setDetail(null)}>
            {copy.monthly ? 'Wait till next month' : 'Not now'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
