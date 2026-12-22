import { Skeleton } from '@/components/ui/skeleton';
import { Button } from '@/components/ui/button';
import { useFinancial } from '@/contexts/FinancialContext';

/** Page-level loading state so a slow load never looks like an empty account. */
export const PageSkeleton = ({ label }: { label: string }) => (
  <div
    className="mx-auto w-full max-w-6xl space-y-6 p-4 pb-8 sm:p-6"
    role="status"
    aria-label={`Loading ${label}`}
  >
    <Skeleton className="h-36 w-full rounded-2xl" />
    <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
      {[1, 2, 3, 4].map((item) => (
        <Skeleton key={item} className="h-28 w-full rounded-2xl" />
      ))}
    </div>
    <Skeleton className="h-64 w-full rounded-2xl" />
    <div className="space-y-3">
      {[1, 2, 3].map((item) => (
        <Skeleton key={item} className="h-16 w-full rounded-xl" />
      ))}
    </div>
    <span className="sr-only">Loading {label}…</span>
  </div>
);


/**
 * Gate for pages whose totals combine many collections (Home,
 * Budgets, Reports). Until a complete snapshot exists — every core
 * collection verified in one load, or a previously verified cache —
 * show a skeleton, then a retry card. Never render the partial
 * slices: expenses alone with income/savings/investments still
 * loading reads as ₹0s and a false negative cash-left.
 */
export const FinancialLoadGate = ({ label }: { label: string }) => {
  const { loadState, isRefreshingData, retryLoad } = useFinancial();
  if ((loadState === 'partial' || loadState === 'error') && !isRefreshingData) {
    return (
      <div className="mx-auto w-full max-w-6xl p-4 pb-8 sm:p-6">
        <div className="rounded-2xl border border-border/70 bg-card p-6 text-center shadow-sm" role="alert">
          <h2 className="text-base font-bold text-foreground">Could not load all your data</h2>
          <p className="mx-auto mt-1.5 max-w-sm text-sm text-muted-foreground">
            Your saved data is safe. We will not show partial totals, so please try loading again.
          </p>
          <Button type="button" className="mt-4 h-11 px-6" onClick={retryLoad}>
            Try again
          </Button>
        </div>
      </div>
    );
  }
  return <PageSkeleton label={label} />;
};

/** Shown over a verified snapshot when the latest refresh was partial. */
export const FinancialLoadNotice = () => {
  const { hasCompleteSnapshot, loadState, isRefreshingData, retryLoad } = useFinancial();
  if (!hasCompleteSnapshot || isRefreshingData || loadState === 'ready' || loadState === 'loading') {
    return null;
  }
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-amber-500/40 bg-amber-500/10 px-3.5 py-2.5" role="status">
      <p className="min-w-0 text-xs font-medium text-foreground">
        Showing last saved data. Some latest data could not load.
      </p>
      <Button type="button" variant="outline" size="sm" className="h-9 shrink-0" onClick={retryLoad}>
        Try again
      </Button>
    </div>
  );
};
