import { useEffect, useState } from 'react';
import { CalendarClock, ShieldCheck } from 'lucide-react';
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
import { loadQueueForUser } from '@/lib/offlineQueue';
import {
  PAID_PLANS_NOT_OPEN,
  READ_ONLY_INVESTMENTS_COPY,
  READ_ONLY_SAVINGS_COPY,
  istMonthRange,
  nextIstMonthStartLabel,
  pendingCreateCount,
} from '@/lib/planLimits';

// One clear message whenever a plan limit stops an add, e.g.
// "Free limit reached: 50 / 50 expenses this month". Paid plans are
// not open yet, so the dialog never offers an "Upgrade" that cannot
// be bought: the options are Notify me, wait till the 1st (monthly
// limits reset on the 1st, IST), or close/delete an item to free a
// slot (record limits). Enforcement sites call showPlanLimitReached();
// the host mounted in FinancialProvider renders the dialog and fills
// in the exact plan name and used count when the caller only knows
// the limit.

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
  'savings-goals': { unit: 'active savings goals', period: '', monthly: false, waitHint: 'Close or delete an active goal to free a slot for a new one.' },
  investments: { unit: 'investments', period: '', monthly: false, waitHint: 'Delete an investment to free a slot for a new one.' },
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

const FEATURE_TABLE: Partial<Record<PlanLimitFeature, 'expense_entries' | 'income_entries' | 'savings_goals' | 'investment_entries'>> = {
  expenses: 'expense_entries',
  income: 'income_entries',
  'savings-goals': 'savings_goals',
  investments: 'investment_entries',
};
const FEATURE_ENTITY: Partial<Record<PlanLimitFeature, string>> = {
  expenses: 'expense',
  income: 'income',
  'savings-goals': 'savingsGoal',
  investments: 'investment',
};

// Exact used count, counted the same way enforcement counts it:
// monthly features by creation time in the current IST calendar
// month, savings by active goals, investments by total records —
// plus pending offline creates the server has not seen yet (a queued
// create already on the server is not counted twice).
const fetchUsedCount = async (
  feature: PlanLimitFeature,
  userId: string,
): Promise<{ used: number; pending: number } | null> => {
  const { startIso, endIso } = istMonthRange();
  const table = FEATURE_TABLE[feature];
  if (!table) {
    const { data, error } = await supabase
      .from('ai_token_usage')
      .select('total_tokens')
      .eq('user_id', userId)
      .gte('created_at', startIso)
      .lt('created_at', endIso);
    return error ? null : { used: (data ?? []).reduce((sum, row) => sum + Math.max(0, row.total_tokens || 0), 0), pending: 0 };
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let query: any = supabase.from(table).select('id', { count: 'exact', head: true }).eq('user_id', userId);
  if (feature === 'expenses' || feature === 'income') {
    query = query.gte('created_at', startIso).lt('created_at', endIso);
  } else if (feature === 'savings-goals') {
    query = query.eq('status', 'active');
  }
  const { count, error } = await query;
  if (error || count === null) return null;

  const entity = FEATURE_ENTITY[feature]!;
  const ops = loadQueueForUser(userId);
  const pendingIds = ops
    .filter((op) => op.entity === entity && op.action === 'create' && op.clientId)
    .map((op) => op.clientId as string);
  let existingIds = new Set<string>();
  if (pendingIds.length) {
    const { data: existing } = await supabase.from(table).select('id').in('id', pendingIds);
    existingIds = new Set((existing ?? []).map((row) => row.id));
  }
  const pending = pendingCreateCount(ops, entity, {
    monthly: FEATURE_COPY[feature].monthly,
    activeOnly: feature === 'savings-goals',
    existingIds,
  });
  return { used: count + pending, pending };
};

export const PlanLimitDialogHost = () => {
  const [detail, setDetail] = useState<PlanLimitDetail | null>(null);
  const [pendingCount, setPendingCount] = useState(0);

  useEffect(() => {
    const onLimit = (event: Event) => {
      const next = (event as CustomEvent<PlanLimitDetail>).detail;
      if (!next || !FEATURE_COPY[next.feature]) return;
      setDetail(next);
      setPendingCount(0);
      // Fill in plan name + exact used count; the dialog already shows
      // used = limit until (and unless) this returns.
      void (async () => {
        try {
          const { data: authData } = await supabase.auth.getUser();
          if (!authData.user) return;
          const [{ data: subscription }, counted] = await Promise.all([
            supabase.from('user_subscriptions').select('plan').eq('user_id', authData.user.id).maybeSingle(),
            fetchUsedCount(next.feature, authData.user.id),
          ]);
          setDetail((current) => (current === next || (current && current.feature === next.feature && current.limit === next.limit)
            ? {
                ...next,
                planName: next.planName ?? PLAN_NAMES[subscription?.plan ?? 'free'] ?? 'Free',
                used: counted?.used ?? next.used,
              }
            : current));
          if (counted) setPendingCount(counted.pending);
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
  const resetLabel = nextIstMonthStartLabel();

  const close = () => setDetail(null);
  const goToItems = () => {
    setDetail(null);
    window.dispatchEvent(new CustomEvent('xpenzy:navigate', {
      detail: detail.feature === 'savings-goals' ? 'savings' : 'investments',
    }));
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
            {PAID_PLANS_NOT_OPEN} {copy.waitHint}
            {detail.note ? ` ${detail.note}` : ''}
          </DialogDescription>
        </DialogHeader>

        <div className="pl-10">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>Used{copy.monthly ? ' this month (IST)' : ''}</span>
            <span className="font-semibold tabular-nums text-foreground">
              {used.toLocaleString('en-IN')} / {detail.limit.toLocaleString('en-IN')}
            </span>
          </div>
          <Progress value={pct} className="mt-1.5 h-2 [&>div]:bg-amber-500" aria-label="Plan usage" />
          {pendingCount > 0 && (
            <p className="mt-1.5 text-xs text-muted-foreground">
              Includes {pendingCount} saved offline, waiting to sync.
            </p>
          )}
          {(detail.feature === 'savings-goals' || detail.feature === 'investments') && (
            <p className="mt-3 rounded-xl bg-amber-500/10 px-3 py-2 text-xs text-foreground">
              {detail.feature === 'savings-goals' ? READ_ONLY_SAVINGS_COPY : READ_ONLY_INVESTMENTS_COPY}
            </p>
          )}
          <p className="mt-3 flex items-start gap-1.5 rounded-xl bg-emerald-500/10 px-3 py-2 text-xs font-medium text-emerald-800 dark:text-emerald-300">
            <ShieldCheck className="mt-px h-3.5 w-3.5 shrink-0" aria-hidden />
            Existing data is safe. Nothing is deleted — this only pauses adding more.
          </p>
        </div>

        <DialogFooter className="flex-col gap-2 pl-10 sm:flex-col sm:space-x-0">
          <Button type="button" className="h-11 w-full bg-emerald-700 text-white hover:bg-emerald-800" onClick={() => { setDetail(null); window.dispatchEvent(new CustomEvent('xpenzy:navigate', { detail: 'subscription' })); }}>
            Upgrade plan
          </Button>
          {copy.monthly ? (
            <Button type="button" variant="outline" className="h-11 w-full" onClick={close}>
              Wait till {resetLabel}
            </Button>
          ) : (
            <Button type="button" variant="outline" className="h-11 w-full" onClick={goToItems}>
              {detail.feature === 'savings-goals' ? 'Close an active goal' : 'Delete an investment to free a slot'}
            </Button>
          )}
          <Button type="button" variant="ghost" className="h-11 w-full" onClick={close}>
            Not now
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
