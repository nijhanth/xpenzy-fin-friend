import { Skeleton } from '@/components/ui/skeleton';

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
