import { useEffect, useState } from 'react';
import { Loader2, RefreshCw, ShieldCheck } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import { configurableFeatureGroups } from '@/components/subscriptions/PlanComparison';
import { supabase } from '@/integrations/supabase/client';

// "Your usage" on the Subscription page: used / limit for every plan
// feature, using the effective limit (per-user override first, then the
// plan's configured limit — values are read, never changed here).
// Monthly expense/income/AI counts mirror enforcement (created_at in the
// current UTC month); other counts come from the caller's loaded data so
// offline entries are included.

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
  limit: number | null; // null = unlimited / included
  limitLabel: string;
  periodLabel: string;
  included: boolean;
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
        const now = new Date();
        const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString();
        const [featuresResult, assignmentsResult, overridesResult, expenseCount, incomeCount, aiUsage, notesCount] = await Promise.all([
          supabase.from('subscription_features').select('feature_key, name, availability').eq('is_active', true).order('sort_order').order('name'),
          supabase.from('subscription_plan_features')
            .select('feature_key, is_included, is_enabled, counting_method, monthly_limit, record_limit, is_unlimited')
            .eq('plan', plan),
          supabase.from('user_feature_overrides')
            .select('feature_key, is_enabled, is_unlimited, monthly_limit, record_limit')
            .eq('user_id', userId),
          supabase.from('expense_entries').select('id', { count: 'exact', head: true }).eq('user_id', userId).gte('created_at', monthStart),
          supabase.from('income_entries').select('id', { count: 'exact', head: true }).eq('user_id', userId).gte('created_at', monthStart),
          supabase.from('ai_token_usage').select('total_tokens').eq('user_id', userId).gte('created_at', monthStart),
          supabase.from('notes').select('id', { count: 'exact', head: true }).eq('user_id', userId),
        ]);
        if (!active) return;
        if (featuresResult.error) throw featuresResult.error;
        if (assignmentsResult.error) throw assignmentsResult.error;

        const features = featuresResult.data ?? [];
        const assignments = assignmentsResult.data ?? [];
        const overrides = overridesResult.error ? [] : overridesResult.data ?? [];
        const serverCounts: Record<string, number | null> = {
          Expense: expenseCount.error ? null : expenseCount.count,
          Income: incomeCount.error ? null : incomeCount.count,
          'AI Tokens': aiUsage.error ? null : (aiUsage.data ?? []).reduce((sum, row) => sum + Math.max(0, row.total_tokens || 0), 0),
          Reminders: notesCount.error ? null : notesCount.count,
        };

        const nextRows = configurableFeatureGroups.flatMap(({ label, keys }) => {
          const feature = features.find((item) => keys.includes(item.feature_key))
            ?? (keys.includes('ai-tokens')
              ? features.find((item) => ['ai tokens', 'ai assistant', 'ai insights', 'ai financial insights'].includes(item.name.trim().toLowerCase()))
              : undefined);
          if (!feature) return [];
          const assignment = assignments.find((item) => item.feature_key === feature.feature_key);
          const override = overrides.find((item) => keys.includes(item.feature_key));
          const included = Boolean(override?.is_enabled ?? assignment?.is_enabled ?? assignment?.is_included);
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
                ? 'Included'
                : limit === null
                  ? 'Unlimited'
                  : `${limit.toLocaleString('en-IN')}`;
          return [{
            label,
            used: included && counting !== 'none' ? used : null,
            limit,
            limitLabel,
            periodLabel: PERIOD_LABELS[counting] ?? '',
            included,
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

  return (
    <div>
      <ul className="divide-y divide-border/60 rounded-2xl border border-border/70">
        {rows.map((row) => {
          const reached = row.limit !== null && row.used !== null && row.used >= row.limit;
          const near = !reached && row.limit !== null && row.limit > 0 && row.used !== null && row.used / row.limit >= 0.9;
          return (
            <li key={row.label} className="px-3.5 py-2.5">
              <div className="flex items-center justify-between gap-3">
                <span className="flex min-w-0 items-center gap-2 text-sm font-medium text-foreground">
                  {row.label}
                  {row.periodLabel && <span className="text-xs font-normal text-muted-foreground">{row.periodLabel}</span>}
                  {reached && <Badge variant="destructive" className="shrink-0">Limit reached</Badge>}
                  {near && <Badge className="shrink-0 bg-amber-500/15 text-amber-700 hover:bg-amber-500/15 dark:text-amber-300">Near limit</Badge>}
                </span>
                <span className="shrink-0 text-sm tabular-nums text-muted-foreground">
                  {row.used !== null && row.limit !== null ? (
                    <>
                      <strong className={reached ? 'text-destructive' : 'text-foreground'}>{row.used.toLocaleString('en-IN')}</strong>
                      {' / '}{row.limit.toLocaleString('en-IN')} used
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
        Existing data is safe. Reaching a limit only pauses adding more — upgrade, or wait till next month for monthly limits.
      </p>
    </div>
  );
};
