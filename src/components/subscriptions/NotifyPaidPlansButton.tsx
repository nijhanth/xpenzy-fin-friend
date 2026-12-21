import { useState } from 'react';
import { BellRing, Check } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  PAID_PLAN_NOTIFY_MAILTO,
  hasPaidPlanInterest,
  recordPaidPlanInterest,
} from '@/lib/planLimits';
import { currentStoredUserId } from '@/lib/userIsolation';

// "Notify me" while paid plans are not open yet. Interest is saved on
// this device under the signed-in account (no server list exists yet),
// and the saved state offers the support email for a real email when
// plans open — the copy never promises an email we cannot send.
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
  const [saved, setSaved] = useState(() => hasPaidPlanInterest(ownerId));

  if (saved) {
    return (
      <div className="space-y-1">
        <p className="flex items-center gap-1.5 text-sm font-medium text-emerald-700 dark:text-emerald-300" role="status">
          <Check className="h-4 w-4 shrink-0" aria-hidden />
          Saved — we’ll show paid plans here when they open.
        </p>
        <p className={noteClassName}>
          Want an email too?{' '}
          <a href={PAID_PLAN_NOTIFY_MAILTO} className="font-medium text-primary underline-offset-2 hover:underline">
            Email support@xpenzy.in
          </a>
        </p>
      </div>
    );
  }

  return (
    <Button
      type="button"
      className={className ?? 'h-11 bg-emerald-700 text-white hover:bg-emerald-800'}
      onClick={() => { recordPaidPlanInterest(ownerId); setSaved(true); }}
    >
      <BellRing className="mr-2 h-4 w-4" aria-hidden />
      Notify me
    </Button>
  );
};
