import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Archive, History, Loader2, Pencil, RotateCcw, Search, Star, Trash2, Wallet,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { FormDialog } from '@/components/ui/form-dialog';
import { Input } from '@/components/ui/input';
import { accountHistoryService } from '@/lib/database';
import {
  accountHistoryLines,
  accountHistoryTitle,
  filterAccountHistory,
  loadLocalAccountHistory,
  mergeAccountHistory,
  type AccountHistoryFilter,
} from '@/lib/accountHistory';
import { getOnline } from '@/lib/connectivity';
import { currentStoredUserId } from '@/lib/userIsolation';
import type { AccountHistoryEvent, FinancialAccount } from '@/types/financial';

const FILTERS: Array<{ value: AccountHistoryFilter; label: string }> = [
  { value: 'all', label: 'All' },
  { value: 'balance', label: 'Balance' },
  { value: 'edit', label: 'Edit' },
  { value: 'deleted', label: 'Deleted' },
];

const eventIcon = (event: AccountHistoryEvent) => {
  switch (event.eventType) {
    case 'created': return <Wallet className="h-4 w-4" aria-hidden />;
    case 'balance_changed': return <RotateCcw className="h-4 w-4" aria-hidden />;
    case 'edited': return <Pencil className="h-4 w-4" aria-hidden />;
    case 'archived': return <Archive className="h-4 w-4" aria-hidden />;
    case 'deleted': return <Trash2 className="h-4 w-4" aria-hidden />;
    case 'restored': return <RotateCcw className="h-4 w-4" aria-hidden />;
    case 'default_set':
    case 'default_removed': return <Star className="h-4 w-4" aria-hidden />;
    default: return <History className="h-4 w-4" aria-hidden />;
  }
};

const formatWhen = (iso: string) => {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: 'numeric', month: 'short', year: 'numeric',
    hour: 'numeric', minute: '2-digit',
  }).format(date);
};

interface AccountHistoryDialogProps {
  open: boolean;
  onClose: () => void;
  accounts: FinancialAccount[];
  onRestore: (account: FinancialAccount) => Promise<void>;
}

/**
 * Common history for all accounts: created, balance modify/restart,
 * edits, default changes, archived/deleted and restored — one clean
 * timeline with All / Balance / Edit / Deleted filters and search.
 * Server rows merge with the local copy (offline / pre-migration) and
 * synthesized created rows for older accounts, without duplicates.
 */
export const AccountHistoryDialog = ({
  open, onClose, accounts, onRestore,
}: AccountHistoryDialogProps) => {
  const [filter, setFilter] = useState<AccountHistoryFilter>('all');
  const [query, setQuery] = useState('');
  const [serverEvents, setServerEvents] = useState<AccountHistoryEvent[]>([]);
  const [serverAvailable, setServerAvailable] = useState<boolean | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [localTick, setLocalTick] = useState(0);
  const [restoringId, setRestoringId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setIsLoading(true);
    setLoadFailed(false);
    try {
      const result = await accountHistoryService.getAll();
      setServerEvents(result.events);
      setServerAvailable(result.available);
    } catch {
      // Offline or a transient failure: the local copy below still
      // shows; never crash or blank the timeline.
      setServerAvailable(false);
      setLoadFailed(true);
    } finally {
      setIsLoading(false);
      setLocalTick(tick => tick + 1);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    setFilter('all');
    setQuery('');
    void load();
  }, [open, load]);

  const events = useMemo(() => {
    void localTick;
    return mergeAccountHistory(
      serverEvents,
      loadLocalAccountHistory(currentStoredUserId()),
      accounts,
    );
  }, [serverEvents, accounts, localTick]);

  const visible = useMemo(
    () => filterAccountHistory(events, filter, query),
    [events, filter, query],
  );

  const restore = async (account: FinancialAccount) => {
    if (restoringId) return;
    setRestoringId(account.id);
    try {
      await onRestore(account);
      await load();
    } finally {
      setRestoringId(null);
    }
  };

  const note = !getOnline()
    ? 'You are offline. Showing history saved in this phone.'
    : loadFailed
      ? 'Could not load the latest history. Showing history saved in this phone.'
      : serverAvailable === false
        ? 'Showing history saved in this phone. Full history starts after the database update.'
        : null;

  return (
    <FormDialog
      open={open}
      onClose={onClose}
      title="Accounts History"
      description="Every account change in one place."
      size="md"
      footer={(
        <Button type="button" variant="outline" onClick={onClose} className="h-11 flex-1 rounded-xl sm:flex-none sm:px-8">
          Close
        </Button>
      )}
    >
      <div className="min-w-0 space-y-3 overflow-x-hidden">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input
            type="search"
            value={query}
            onChange={event => setQuery(event.target.value)}
            placeholder="Search account, bank, change…"
            aria-label="Search account history"
            className="h-11 pl-9"
          />
        </div>

        <div className="grid grid-cols-4 gap-1.5" role="tablist" aria-label="History filter">
          {FILTERS.map(item => (
            <button
              key={item.value}
              type="button"
              role="tab"
              aria-selected={filter === item.value}
              onClick={() => setFilter(item.value)}
              className={`min-h-11 rounded-xl px-1 text-sm font-medium transition active:scale-[0.98] ${
                filter === item.value
                  ? 'bg-primary text-primary-foreground'
                  : 'bg-muted/70 text-foreground'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        {note && <p className="text-xs leading-5 text-muted-foreground">{note}</p>}

        {isLoading && events.length === 0 ? (
          <p className="flex items-center justify-center gap-2 py-8 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Loading history…
          </p>
        ) : visible.length === 0 ? (
          <div className="rounded-xl border border-dashed border-border p-5 text-center">
            <History className="mx-auto mb-2 h-6 w-6 text-muted-foreground" aria-hidden />
            <p className="text-sm font-medium">
              {query.trim() ? 'No history matches your search' : 'No history here yet'}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              Account created, balance, edit and delete changes will show here.
            </p>
          </div>
        ) : (
          <>
            <p className="text-xs text-muted-foreground">
              {visible.length} {visible.length === 1 ? 'change' : 'changes'}
              {filter !== 'all' ? ` · ${FILTERS.find(item => item.value === filter)?.label}` : ''}
            </p>
            <div className="space-y-2">
              {visible.map(event => {
                const account = event.accountId
                  ? accounts.find(item => item.id === event.accountId)
                  : undefined;
                const canRestore = Boolean(account && !account.isActive)
                  && (event.eventType === 'archived' || event.eventType === 'deleted');
                return (
                  <article
                    key={event.id}
                    className="min-w-0 rounded-xl border border-border bg-card p-3"
                  >
                    <div className="flex min-w-0 items-start gap-2.5">
                      <span className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${
                        event.category === 'deleted'
                          ? 'bg-destructive/10 text-destructive'
                          : event.category === 'balance'
                            ? 'bg-primary/10 text-primary'
                            : 'bg-muted text-foreground'
                      }`}>
                        {eventIcon(event)}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="break-words text-sm font-semibold leading-snug">
                          {accountHistoryTitle(event)}
                          <span className="font-medium text-muted-foreground">
                            {' · '}{event.accountName}
                            {event.lastFour ? ` ••${event.lastFour}` : ''}
                          </span>
                        </p>
                        <p className="mt-0.5 text-xs text-muted-foreground">
                          {formatWhen(event.createdAt)}
                          {event.bankName ? ` · ${event.bankName}` : ''}
                          {event.details.backfilled ? ' · Existing account' : ''}
                          {event.pending ? ' · Saved in phone' : ''}
                        </p>
                        {accountHistoryLines(event).map(line => (
                          <p key={line} className="mt-1 break-words text-[13px] leading-5 text-muted-foreground">
                            {line}
                          </p>
                        ))}
                        {event.reason && (
                          <p className="mt-1 break-words text-[13px] leading-5">
                            <span className="font-medium">Reason:</span> {event.reason}
                          </p>
                        )}
                        {canRestore && account && (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="mt-2 min-h-10"
                            disabled={restoringId === account.id}
                            onClick={() => { void restore(account); }}
                          >
                            {restoringId === account.id
                              ? <Loader2 className="mr-1 h-4 w-4 animate-spin" aria-hidden />
                              : <RotateCcw className="mr-1 h-4 w-4" aria-hidden />}
                            Restore account
                          </Button>
                        )}
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          </>
        )}
      </div>
    </FormDialog>
  );
};
