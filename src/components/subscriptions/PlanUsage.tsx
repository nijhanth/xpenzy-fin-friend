import { useEffect, useState } from 'react';
import { Loader2, RefreshCw, ShieldCheck } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import { configurableFeatureGroups } from '@/components/subscriptions/PlanComparison';
import { supabase } from '@/integrations/supabase/client';
import { loadQueueForUser } from '@/lib/offlineQueue';
import { PAID_PLANS_NOT_OPEN, istMonthRange, pendingCreateCount } from '@/lib/planLimits';
import { hasExtraAccess } from '@/lib/planUsageAccess';

// "Your usage" on the Subscription page: used / limit for every plan
// feature, using the effective limit (per-user override first, then the
// plan's configured limit — values are read, never changed here).
// Monthly expense/income/AI counts mirror enforcement (creation time in
// the current IST calendar month) and include pending offline entries
// the server has not seen yet; other counts come from the caller's
// loaded data, which already includes offline entries.

type Plan = 'free' | 'standard' | 'premium';

interface PlanUsageProps {
  plan: Plan;
  userId: string;
  /** Local counts by feature-group label, e.g. { Budgets: 3, Savings: 2 }. */
  localCounts: Record<string, number>;
}

interface UsageRow {
  label: string;
  used: number | null;
  pending: number;
  limit: number | null; // null = unlimited / included
  limitLabel: string;
  periodLabel: string;
  included: boolean;
  /** Override gives this account more than the plan row (owner /
   *  grandfathered) — label it "for you" so it cannot be read as
   *  the plan's normal limit. */
  extraAccess: boolean;
}

const PERIOD_LABELS: Record<string, string> = {
  monthly: 'this month',
  active: 'active',
  total: 'total',
  none: '',
};

export const PlanUsage = ({ plan, userId, localCounts }: PlanUsageProps) => {
  const [rows, setRows] = useState<UsageRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [retryKey, setRetryKey] = useState(0);

  useEffect(() => {
    let active = true;
    setError(null);

    const load = async () => {
      try {
        const { startIso: monthStart, endIso: monthEnd } = istMonthRange();
        const [featuresResult, assignmentsResult, overridesResult, expenseCount, incomeCount, aiUsage, notesCount, recurringCount] = await Promise.all([
          supabase.from('subscription_features').select('feature_key, name, availability').eq('is_active', true).order('sort_order').order('name'),
          supabase.from('subscription_plan_features')
            .select('feature_key, is_included, is_enabled, counting_method, monthly_limit, record_limit, is_unlimited')
            .eq('plan', plan),
          supabase.from('user_feature_overrides')
            .select('feature_key, is_enabled, is_unlimited, monthly_limit, record_limit')
            .eq('user_id', userId),
          supabase.from('expense_entries').select('id', { count: 'exact', head: true }).eq('user_id', userId).gte('created_at', monthStart).lt('created_at', monthEnd),
          supabase.from('income_entries').select('id', { count: 'exact', head: true }).eq('user_id', userId).gte('created_at', monthStart).lt('created_at', monthEnd),
          supabase.from('ai_token_usage').select('total_tokens').eq('user_id', userId).gte('created_at', monthStart).lt('created_at', monthEnd),
          supabase.from('notes').select('id', { count: 'exact', head: true }).eq('user_id', userId),
          supabase.from('recurring_expense_rules' as never).select('id', { count: 'exact', head: true }).eq('user_id', userId).eq('is_active', true),
        ]);
        if (!active) return;
        if (featuresResult.error) throw featuresResult.error;
        if (assignmentsResult.error) throw assignmentsResult.error;

        const features = featuresResult.data ?? [];
        const assignments = assignmentsResult.data ?? [];
        const overrides = overridesResult.error ? [] : overridesResult.data ?? [];
        // Pending offline creates count toward usage too. A queued
        // create whose client id is already on the server (an uncertain
        // sync that did land) is already in the server count, so it is
        // excluded here to avoid counting it twice.
        const ops = loadQueueForUser(userId);
        const pendingFor = async (
          entity: string,
          table: 'expense_entries' | 'income_entries' | 'notes',
          monthly: boolean,
        ): Promise<number> => {
          const ids = ops
            .filter((op) => op.entity === entity && op.action === 'create' && op.clientId)
            .map((op) => op.clientId as string);
          let existingIds = new Set<string>();
          if (ids.length) {
            const { data: existing } = await supabase.from(table).select('id').in('id', ids);
            existingIds = new Set((existing ?? []).map((row) => row.id));
          }
          return pendingCreateCount(ops, entity, { monthly, existingIds });
        };
        const [pendingExpenses, pendingIncome, pendingNotes] = await Promise.all([
          pendingFor('expense', 'expense_entries', true),
          pendingFor('income', 'income_entries', true),
          pendingFor('note', 'notes', false),
        ]);
        if (!active) return;
        const pendingCounts: Record<string, number> = {
          Expense: pendingExpenses,
          Income: pendingIncome,
          Reminders: pendingNotes,
        };
        const serverCounts: Record<string, number | null> = {
          Expense: expenseCount.error ? null : (expenseCount.count ?? 0) + pendingExpenses,
          Income: incomeCount.error ? null : (incomeCount.count ?? 0) + pendingIncome,
          'AI Tokens': aiUsage.error ? null : (aiUsage.data ?? []).reduce((sum, row) => sum + Math.max(0, row.total_tokens || 0), 0),
          Reminders: notesCount.error ? null : (notesCount.count ?? 0) + pendingNotes,
          Recurring: recurringCount.error ? null : recurringCount.count ?? 0,
        };
        // Owner/admin unlimited overrides are labelled per-row via
        // hasExtraAccess below ("Unlimited for you" + banner).

        const nextRows = configurableFeatureGroups.flatMap(({ label, keys }) => {
          const feature = features.find((item) => keys.includes(item.feature_key))
            ?? (keys.includes('ai-tokens')
              ? features.find((item) => ['ai tokens', 'ai assistant', 'ai insights', 'ai financial insights'].includes(item.name.trim().toLowerCase()))
              : undefined);
          if (!feature) return [];
          const assignment = assignments.find((item) => item.feature_key === feature.feature_key);
          const override = overrides.find((item) => keys.includes(item.feature_key));
          const included = Boolean(override?.is_enabled ?? assignment?.is_enabled ?? assignment?.is_included);
          const extraAccess = hasExtraAccess(assignment, override);
          const counting = assignment?.counting_method ?? 'none';
          const unlimited = Boolean(override?.is_unlimited ?? assignment?.is_unlimited);
          const rawLimit = counting === 'monthly'
            ? override?.monthly_limit ?? assignment?.monthly_limit ?? null
            : override?.record_limit ?? assignment?.record_limit ?? null;
          const limit = !included || counting === 'none' || unlimited ? null : rawLimit;
          const used = serverCounts[label] ?? localCounts[label] ?? null;
          // Real usage/inclusion beats a stale coming_soon flag (AI
          // tokens are used today, so never label them Coming soon).
          const limitLabel = feature.availability === 'coming_soon' && !included && used === null
            ? 'Coming soon'
            : !included
              ? 'Not included'
              : counting === 'none'
                ? extraAccess ? 'Included for you' : 'Included'
                : limit === null
                  ? extraAccess ? 'Unlimited for you' : 'Unlimited'
                  : `${limit.toLocaleString('en-IN')}`;
          return [{
            label,
            used: included && counting !== 'none' ? used : null,
            pending: pendingCounts[label] ?? 0,
            limit,
            limitLabel,
            periodLabel: PERIOD_LABELS[counting] ?? '',
            included,
            extraAccess,
          }];
        });
        setRows(nextRows);
      } catch (loadError) {
        if (!active) return;
        console.error('Could not load plan usage:', loadError);
        setError('We couldn’t load your usage. Please try again.');
      }
    };

    void load();
    return () => { active = false; };
    // localCounts identity changes as data loads; counts are read once per
    // plan/user/retry and refreshed when the page remounts.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plan, userId, retryKey]);

  if (error) {
    return (
      <div className="space-y-2">
        <p className="text-sm text-destructive" role="alert">{error}</p>
        <Button type="button" variant="outline" size="sm" onClick={() => setRetryKey((key) => key + 1)}>
          <RefreshCw className="mr-2 h-4 w-4" aria-hidden />
          Try again
        </Button>
      </div>
    );
  }

  if (!rows) {
    return (
      <p className="flex items-center gap-2 py-3 text-sm text-muted-foreground" role="status">
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
        Loading your usage
      </p>
    );
  }

  const planName = plan === 'free' ? 'Free' : plan === 'standard' ? 'Standard' : 'Premium';
  const anyExtraAccess = rows.some((row) => row.extraAccess);

  return (
    <div>
      {anyExtraAccess && (
        <p className="mb-2 rounded-xl border border-emerald-600/20 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-900 dark:text-emerald-200" role="note">
          Extra access is active on your account, so rows marked “for you” can go above the normal {planName} plan limits. The plan cards below show the normal {planName} limits for everyone.
        </p>
      )}
      <ul className="divide-y divide-border/60 rounded-2xl border border-border/70">
        {rows.map((row) => {
          const reached = row.limit !== null && row.used !== null && row.used >= row.limit;
          const near = !reached && row.limit !== null && row.limit > 0 && row.used !== null && row.used / row.limit >= 0.9;
          return (
            <li key={row.label} className="px-3.5 py-2.5">
              <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5">
                <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-sm font-medium text-foreground">
                  {row.label}
                  {row.periodLabel && <span className="text-xs font-normal text-muted-foreground">{row.periodLabel}{row.periodLabel === 'this month' ? ' (IST)' : ''}</span>}
                  {row.pending > 0 && <span className="text-xs font-normal text-muted-foreground">incl. {row.pending} offline</span>}
                  {reached && <Badge variant="destructive" className="shrink-0">Limit reached</Badge>}
                  {near && <Badge className="shrink-0 bg-amber-500/15 text-amber-700 hover:bg-amber-500/15 dark:text-amber-300">Near limit</Badge>}
                </span>
                <span className="ml-auto shrink-0 text-right text-sm tabular-nums text-muted-foreground">
                  {row.used !== null && row.limit !== null ? (
                    <>
                      <strong className={reached ? 'text-destructive' : 'text-foreground'}>{row.used.toLocaleString('en-IN')}</strong>
                      {' / '}{row.limit.toLocaleString('en-IN')} used{row.extraAccess ? ' · your limit' : ''}
                    </>
                  ) : row.used !== null ? (
                    <><strong className="text-foreground">{row.used.toLocaleString('en-IN')}</strong> used · {row.limitLabel}</>
                  ) : (
                    row.limitLabel
                  )}
                </span>
              </div>
              {row.limit !== null && row.limit > 0 && row.used !== null && (
                <Progress
                  value={Math.min(100, (row.used / row.limit) * 100)}
                  className={`mt-1.5 h-1.5 ${reached ? '[&>div]:bg-destructive' : near ? '[&>div]:bg-amber-500' : '[&>div]:bg-emerald-600'}`}
                  aria-label={`${row.label} usage`}
                />
              )}
            </li>
          );
        })}
      </ul>
      <p className="mt-2 flex items-start gap-1.5 text-xs text-muted-foreground">
        <ShieldCheck className="mt-px h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden />
        Monthly usage counts the IST calendar month and includes entries saved offline waiting to sync. Existing data is safe — reaching a limit only pauses adding more. {PAID_PLANS_NOT_OPEN} Wait till the 1st for monthly limits, or close/delete an item to free a slot.
      </p>
    </div>
  );
};
