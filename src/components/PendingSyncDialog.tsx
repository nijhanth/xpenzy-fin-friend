import { useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, Clock3, Pencil, RefreshCw, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { useFinancial } from '@/contexts/FinancialContext';
import { useConnectivityState } from '@/lib/connectivity';
import {
  describeOfflineOp, opDependencies, opDependsOn, plainSyncError,
  usePendingSyncOps, type OfflineEntity, type OfflineOp,
} from '@/lib/offlineQueue';
import { useToast } from '@/hooks/use-toast';

// Pending sync list: every change saved in this phone that is not in the
// account yet, in plain words, with Retry / Edit / Discard per change.
// Opened by tapping the top banner. A change the server rejected stays
// here with a plain reason until the user fixes or discards it — it no
// longer blocks independent changes from syncing.

interface EditableFields {
  nameKey?: string;
  nameLabel?: string;
  amountKey?: string;
  amountLabel?: string;
  allowZeroAmount?: boolean;
}

const EDITABLE: Partial<Record<OfflineEntity, EditableFields>> = {
  expense: { nameKey: 'notes', nameLabel: 'Name / note', amountKey: 'amount', amountLabel: 'Amount (₹)' },
  income: { nameKey: 'notes', nameLabel: 'Name / note', amountKey: 'amount', amountLabel: 'Amount (₹)' },
  account: { nameKey: 'name', nameLabel: 'Account name', amountKey: 'openingBalance', amountLabel: 'Opening balance (₹)', allowZeroAmount: true },
  transfer: { nameKey: 'notes', nameLabel: 'Name / note', amountKey: 'amount', amountLabel: 'Amount (₹)' },
  budget: { nameKey: 'category', nameLabel: 'Category', amountKey: 'limit_amount', amountLabel: 'Budget amount (₹)' },
  savingsGoal: { nameKey: 'name', nameLabel: 'Goal name', amountKey: 'target', amountLabel: 'Target amount (₹)' },
  savingsTransaction: { nameKey: 'notes', nameLabel: 'Name / note', amountKey: 'amount', amountLabel: 'Amount (₹)' },
  investment: { nameKey: 'name', nameLabel: 'Investment name' },
  investmentTransaction: { nameKey: 'notes', nameLabel: 'Name / note', amountKey: 'amount', amountLabel: 'Amount (₹)' },
  note: { nameKey: 'title', nameLabel: 'Reminder title', amountKey: 'amount', amountLabel: 'Amount (₹)', allowZeroAmount: true },
};

const editableFor = (op: OfflineOp): EditableFields | null => {
  if (op.action !== 'create' && op.action !== 'update') return null;
  const config = EDITABLE[op.entity];
  if (!config) return null;
  const payload = op.payload || {};
  const hasName = Boolean(config.nameKey && config.nameKey in payload);
  const hasAmount = Boolean(config.amountKey && config.amountKey in payload && payload[config.amountKey] !== null);
  if (!hasName && !hasAmount) return null;
  return {
    ...config,
    nameKey: hasName ? config.nameKey : undefined,
    amountKey: hasAmount ? config.amountKey : undefined,
  };
};

const noEditReason = (op: OfflineOp): string => {
  if (op.action === 'delete') return 'A delete cannot be edited here. Retry it, or discard it to keep the entry.';
  if (op.action === 'rpc') return 'This cannot be edited here. Retry it, or discard it.';
  return 'Edit this from its own page — your change will join this waiting change.';
};

/** How many other queued changes would be removed with this one. */
const dependentCount = (op: OfflineOp, ops: OfflineOp[]): number => {
  if (op.action !== 'create') return 0;
  const removed = new Set([op.opId]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const candidate of ops) {
      if (removed.has(candidate.opId)) continue;
      if (ops.some((parent) => removed.has(parent.opId) && parent.action === 'create' && opDependsOn(candidate, parent))) {
        removed.add(candidate.opId);
        grew = true;
      }
    }
  }
  return removed.size - 1;
};

const discardConsequence = (op: OfflineOp, ops: OfflineOp[]): string => {
  const linked = dependentCount(op, ops);
  const linkedText = linked > 0
    ? ` ${linked} linked waiting change${linked === 1 ? '' : 's'} that depend${linked === 1 ? 's' : ''} on it will also be removed.`
    : '';
  if (op.action === 'create') {
    return `This removes it from your phone. It was never saved to your account.${linkedText}`;
  }
  if (op.action === 'update') {
    return op.before
      ? 'The earlier values will be put back on this screen, and this change will not sync.'
      : 'This change will not sync. This screen may keep showing it until the next refresh.';
  }
  if (op.action === 'delete') {
    return op.before
      ? 'The entry will come back on this screen, and the delete will not sync.'
      : 'The delete will not sync. The entry may stay hidden on this screen until the next refresh online.';
  }
  if (op.entity === 'preference' || op.entity === 'profile') {
    return 'The setting stays as you set it on this phone. It just will not sync to your account.';
  }
  if (op.uncertain) {
    return 'This was sent once and the result is unknown, so it may already be in your account. Discarding only removes the waiting copy — check the balance after a refresh.';
  }
  return 'The balance will be put back on this screen, and this will not sync.';
};

const savedWhen = (createdAt: number): string =>
  new Date(createdAt).toLocaleString('en-IN', {
    day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit',
  });

export const PendingSyncDialog = ({
  open, onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) => {
  const ops = usePendingSyncOps();
  const { retryPendingSync, editPendingSync, discardPendingSync } = useFinancial();
  const connectivity = useConnectivityState();
  const online = connectivity !== 'offline';
  const { toast } = useToast();
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editAmount, setEditAmount] = useState('');
  const [discardTarget, setDiscardTarget] = useState<OfflineOp | null>(null);
  const [discarding, setDiscarding] = useState(false);

  const failedCount = useMemo(() => ops.filter((op) => op.syncError).length, [ops]);

  const startEdit = (op: OfflineOp, config: EditableFields) => {
    setEditingId(op.opId);
    setEditName(config.nameKey ? String((op.payload || {})[config.nameKey] ?? '') : '');
    setEditAmount(config.amountKey ? String((op.payload || {})[config.amountKey] ?? '') : '');
  };

  const saveEdit = (op: OfflineOp, config: EditableFields) => {
    const patch: Record<string, unknown> = {};
    if (config.nameKey) {
      const originalName = String((op.payload || {})[config.nameKey] ?? '').trim();
      if (!editName.trim() && originalName) {
        toast({ variant: 'destructive', title: 'Name is empty', description: 'Enter a name, or cancel the edit.' });
        return;
      }
      patch[config.nameKey] = editName.trim();
    }
    if (config.amountKey) {
      const amount = Number(editAmount);
      if (!Number.isFinite(amount) || amount < 0 || (amount === 0 && !config.allowZeroAmount)) {
        toast({ variant: 'destructive', title: 'Check the amount', description: 'Enter an amount more than ₹0.' });
        return;
      }
      patch[config.amountKey] = amount;
    }
    if (!editPendingSync(op.opId, patch)) return;
    setEditingId(null);
    toast({
      title: 'Change updated',
      description: online ? 'Trying to sync it now.' : 'It will sync when you are online.',
    });
    if (online) retryPendingSync(op.opId);
  };

  const confirmDiscard = async () => {
    if (!discardTarget || discarding) return;
    setDiscarding(true);
    try {
      const removed = await discardPendingSync(discardTarget.opId);
      if (removed > 0) setDiscardTarget(null);
    } finally {
      setDiscarding(false);
    }
  };

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="z-[110] max-w-md gap-3 rounded-3xl p-5">
          <DialogHeader className="space-y-1 text-left">
            <DialogTitle className="pr-10 text-base">Pending sync</DialogTitle>
            <DialogDescription className="text-sm">
              Changes saved in this phone that are not in your account yet.
              Nothing here is lost — retry, edit, or discard each one.
              {!online ? ' You are offline now; retry works when internet returns.' : ''}
            </DialogDescription>
          </DialogHeader>

          {ops.length === 0 ? (
            <div className="flex items-start gap-2 rounded-2xl bg-emerald-500/10 px-3 py-3 text-sm text-emerald-800 dark:text-emerald-300">
              <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0" aria-hidden />
              <span>Everything is synced. No changes are waiting in this phone.</span>
            </div>
          ) : (
            <ul className="max-h-[55dvh] space-y-2 overflow-y-auto pr-0.5">
              {ops.map((op) => {
                const config = editableFor(op);
                const blockedByFailed = !op.syncError
                  && opDependencies(op, ops).some((dep) => dep.syncError);
                const editing = editingId === op.opId;
                return (
                  <li key={op.opId} className="rounded-2xl border border-border bg-card px-3 py-3">
                    <div className="flex items-start gap-2">
                      {op.syncError
                        ? <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden />
                        : <Clock3 className="mt-0.5 h-5 w-5 shrink-0 text-muted-foreground" aria-hidden />}
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-semibold leading-snug">{describeOfflineOp(op)}</p>
                        <p className="mt-0.5 text-xs text-muted-foreground">
                          Saved in phone · {savedWhen(op.createdAt)}
                        </p>
                        {op.syncError ? (
                          <p className="mt-1.5 text-xs font-medium text-amber-700 dark:text-amber-300">
                            Could not sync: {plainSyncError(op.syncError)}
                          </p>
                        ) : blockedByFailed ? (
                          <p className="mt-1.5 text-xs text-muted-foreground">
                            Waiting for a linked change above to sync first.
                          </p>
                        ) : op.saveWarning ? (
                          <p className="mt-1.5 text-xs font-medium text-amber-700 dark:text-amber-300">
                            {op.saveWarning}
                          </p>
                        ) : (
                          <p className="mt-1.5 text-xs text-muted-foreground">
                            {online ? 'Will sync automatically.' : 'Will sync when online.'}
                          </p>
                        )}
                        {op.uncertain && !op.syncError ? (
                          <p className="mt-1 text-xs text-muted-foreground">
                            Sent once, result unknown. Retry is safe — it will not be applied twice.
                          </p>
                        ) : null}
                        {!config && !editing ? (
                          <p className="mt-1 text-xs text-muted-foreground">{noEditReason(op)}</p>
                        ) : null}
                      </div>
                    </div>

                    {editing && config ? (
                      <div className="mt-3 space-y-2">
                        {config.nameKey ? (
                          <label className="block text-xs font-medium text-muted-foreground">
                            {config.nameLabel}
                            <Input
                              className="mt-1 h-11 text-base"
                              value={editName}
                              onChange={(event) => setEditName(event.target.value)}
                            />
                          </label>
                        ) : null}
                        {config.amountKey ? (
                          <label className="block text-xs font-medium text-muted-foreground">
                            {config.amountLabel}
                            <Input
                              className="mt-1 h-11 text-base"
                              calculator
                              inputMode="decimal"
                              value={editAmount}
                              onChange={(event) => setEditAmount(event.target.value)}
                            />
                          </label>
                        ) : null}
                        <div className="flex gap-2">
                          <Button type="button" className="h-11 flex-1" onClick={() => saveEdit(op, config)}>
                            {online ? 'Save & retry' : 'Save'}
                          </Button>
                          <Button type="button" variant="outline" className="h-11 flex-1" onClick={() => setEditingId(null)}>
                            Cancel
                          </Button>
                        </div>
                      </div>
                    ) : (
                      <div className="mt-3 flex gap-2">
                        <Button
                          type="button"
                          variant="outline"
                          className="h-11 flex-1"
                          disabled={!online}
                          title={online ? 'Retry now' : 'You are offline — retry works when internet returns'}
                          aria-label={online ? 'Retry this change' : 'Retry unavailable while offline'}
                          onClick={() => retryPendingSync(op.opId)}
                        >
                          <RefreshCw className="mr-1.5 h-4 w-4" aria-hidden />
                          {online ? 'Retry' : 'Offline'}
                        </Button>
                        {config ? (
                          <Button
                            type="button"
                            variant="outline"
                            className="h-11 flex-1"
                            onClick={() => startEdit(op, config)}
                          >
                            <Pencil className="mr-1.5 h-4 w-4" aria-hidden />
                            Edit
                          </Button>
                        ) : null}
                        <Button
                          type="button"
                          variant="outline"
                          className="h-11 flex-1 border-destructive/40 text-destructive hover:bg-destructive/10 hover:text-destructive"
                          onClick={() => setDiscardTarget(op)}
                        >
                          <Trash2 className="mr-1.5 h-4 w-4" aria-hidden />
                          Discard
                        </Button>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}

          <DialogFooter className="flex-col gap-2 sm:flex-col sm:space-x-0">
            {ops.length > 1 ? (
              <Button
                type="button"
                className="h-11 w-full"
                disabled={!online}
                title={online ? 'Retry all changes' : 'You are offline — retry works when internet returns'}
                onClick={() => retryPendingSync()}
              >
                <RefreshCw className="mr-2 h-4 w-4" aria-hidden />
                {online ? `Retry all ${ops.length} changes${failedCount ? ` (${failedCount} could not sync)` : ''}` : 'Offline — retry when internet returns'}
              </Button>
            ) : null}
            <Button type="button" variant="outline" className="h-11 w-full" onClick={() => onOpenChange(false)}>
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={Boolean(discardTarget)} onOpenChange={(next) => { if (!next && !discarding) setDiscardTarget(null); }}>
        <AlertDialogContent className="z-[120] max-w-sm rounded-3xl">
          <AlertDialogHeader>
            <AlertDialogTitle>Discard this change?</AlertDialogTitle>
            <AlertDialogDescription>
              {discardTarget ? (
                <>
                  <span className="font-semibold text-foreground">{describeOfflineOp(discardTarget)}</span>
                  <br />
                  Saved in phone · {savedWhen(discardTarget.createdAt)}
                  <br />
                  {discardConsequence(discardTarget, ops)}
                </>
              ) : null}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="flex-row gap-2 sm:space-x-0">
            <AlertDialogCancel className="mt-0 h-11 flex-1" disabled={discarding}>Cancel — keep it</AlertDialogCancel>
            <AlertDialogAction
              className="h-11 flex-1 bg-destructive text-destructive-foreground hover:bg-destructive/90"
              disabled={discarding}
              onClick={(event) => { event.preventDefault(); void confirmDiscard(); }}
            >
              {discarding ? 'Discarding…' : 'Discard'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
};
