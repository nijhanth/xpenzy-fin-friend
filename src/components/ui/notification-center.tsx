import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Bell, BellRing, Check, CheckCheck, ChevronRight, Plus, Settings2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useFinancial } from '@/contexts/FinancialContext';
import { buildNotifications, loadNotificationPrefs, loadReadIds, markNoSpend, saveReadIds, type AppNotification } from '@/lib/notificationCenter';
import { requestReminderFocus } from '@/lib/reminderHighlight';
import { playNotificationChime } from '@/lib/notificationSound';

/**
 * Notification bell + popup.
 * Mobile: premium bottom sheet sliding up. Desktop: centred dialog.
 * Tap a card to open it (marks read), tap the check to mark read in place,
 * "Mark all read" in the header, X / Close button / swipe-down area to dismiss.
 */
export const NotificationCenter = ({ onNavigate, onAddExpense }: { onNavigate: (tab: string) => void; onAddExpense: () => void }) => {
  const { data } = useFinancial();
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<AppNotification[]>([]);
  const [read, setRead] = useState<string[]>(() => loadReadIds());
  const [filter, setFilter] = useState<'all' | 'unread'>('all');

  // Chime once for a genuinely new unread alert while the app is
  // open — never for alerts that were already waiting on first load,
  // and never a burst (playNotificationChime dedupes + cools down).
  const seenIdsRef = useRef<Set<string> | null>(null);
  const refresh = useCallback(async () => {
    const prefs = loadNotificationPrefs();
    const next = await buildNotifications(data, prefs);
    setItems(next);
    const readIds = loadReadIds();
    const unreadIds = next.filter((i) => !readIds.includes(i.id)).map((i) => i.id);
    if (seenIdsRef.current === null) {
      seenIdsRef.current = new Set(unreadIds);
    } else {
      const fresh = unreadIds.filter((id) => !seenIdsRef.current!.has(id));
      fresh.forEach((id) => seenIdsRef.current!.add(id));
      if (fresh.length) playNotificationChime(prefs.sound, fresh[0]);
    }
  }, [data]);

  useEffect(() => {
    void refresh();
    const t = window.setInterval(() => void refresh(), 60000);
    return () => window.clearInterval(t);
  }, [refresh]);

  const unreadItems = useMemo(() => items.filter((i) => !read.includes(i.id)), [items, read]);
  const readItems = useMemo(() => items.filter((i) => read.includes(i.id)), [items, read]);
  const unread = unreadItems.length;

  const persistRead = (next: string[]) => {
    setRead(next);
    saveReadIds(next);
  };
  const markRead = (id: string) => persistRead(Array.from(new Set([...read, id])));
  const markAll = () => persistRead(Array.from(new Set([...read, ...items.map((i) => i.id)])));

  const openItem = (item: AppNotification) => {
    markRead(item.id);
    setOpen(false);
    if (item.action === 'add-expense') onAddExpense();
    else {
      // Land on the exact reminder, highlighted, not just the page.
      if (item.reminderId) requestReminderFocus(item.reminderId);
      onNavigate(item.target);
    }
  };

  const goSettings = () => {
    setOpen(false);
    onNavigate('settings');
  };

  const renderItem = (item: AppNotification) => {
    const isRead = read.includes(item.id);
    return (
      <div
        key={item.id}
        className={`rounded-3xl border p-4 shadow-sm transition ${
          isRead
            ? 'border-border/60 bg-card opacity-70'
            : item.urgent
              ? 'border-rose-500/30 bg-rose-500/[0.05]'
              : 'border-emerald-500/30 bg-emerald-500/[0.05]'
        }`}
      >
        <div className="flex items-start gap-3">
          <button type="button" onClick={() => openItem(item)} className="flex min-w-0 flex-1 items-start gap-3 text-left">
            <span
              className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl text-2xl ${
                isRead ? 'bg-muted' : item.urgent ? 'bg-rose-500/10' : 'bg-emerald-500/10'
              }`}
              aria-hidden
            >
              {item.icon}
            </span>
            <span className="min-w-0 flex-1">
              <span className="flex items-start gap-2">
                <span className="min-w-0 flex-1 text-[16px] font-bold leading-snug">{item.title}</span>
                {!isRead && <span className={`mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full ${item.urgent ? 'bg-rose-500' : 'bg-emerald-500'}`} aria-label="Unread" />}
              </span>
              <span className="mt-1 block text-[14px] leading-relaxed text-muted-foreground">{item.body}</span>
            </span>
            <ChevronRight className="mt-1 h-5 w-5 shrink-0 text-muted-foreground/60" aria-hidden />
          </button>
          {!isRead && (
            <button
              type="button"
              onClick={() => markRead(item.id)}
              aria-label={`Mark "${item.title}" as read`}
              title="Mark as read"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-muted text-foreground transition hover:bg-emerald-500/15 hover:text-emerald-600 active:scale-95"
            >
              <Check className="h-5 w-5" aria-hidden />
            </button>
          )}
        </div>
        {item.action === 'add-expense' && item.actionDate && (
          <div className="mt-4 grid grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => openItem(item)}
              className="flex h-12 items-center justify-center gap-1.5 rounded-2xl bg-emerald-600 text-base font-bold text-white shadow-sm transition active:scale-[0.98]"
            >
              <Plus className="h-4 w-4" aria-hidden />
              Add expense
            </button>
            <button
              type="button"
              onClick={() => {
                markNoSpend(item.actionDate!);
                markRead(item.id);
                void refresh();
              }}
              className="h-12 rounded-2xl bg-muted text-base font-bold transition active:scale-[0.98]"
            >
              No spend
            </button>
          </div>
        )}
      </div>
    );
  };

  const section = (label: string, list: AppNotification[]) =>
    list.length > 0 && (
      <div key={label} className="space-y-3">
        <p className="px-1 text-[11px] font-bold uppercase tracking-[0.14em] text-muted-foreground">{label}</p>
        {list.map(renderItem)}
      </div>
    );

  return (
    <>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        onClick={() => {
          setFilter('all');
          setOpen(true);
          void refresh();
        }}
        aria-label={`Notifications${unread ? `, ${unread} unread` : ''}`}
        title="Notifications"
        className="relative h-11 w-11 rounded-full bg-card shadow-sm ring-1 ring-border/70 transition active:scale-95"
      >
        {unread > 0 ? <BellRing className="h-5 w-5" aria-hidden /> : <Bell className="h-5 w-5" aria-hidden />}
        {unread > 0 && (
          <span className="absolute -right-0.5 -top-0.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-rose-600 px-1 text-[10px] font-bold text-white ring-2 ring-background">
            {unread > 99 ? '99+' : unread}
          </span>
        )}
      </Button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          className="bottom-0 left-0 top-auto flex max-h-[calc(100dvh-env(safe-area-inset-top)-0.75rem)] w-full max-w-none translate-x-0 translate-y-0 flex-col gap-0 overflow-hidden rounded-b-none rounded-t-[28px] border-b-0 p-0 shadow-2xl duration-300 data-[state=closed]:slide-out-to-bottom-10 data-[state=closed]:slide-out-to-left-0 data-[state=closed]:zoom-out-100 data-[state=open]:slide-in-from-bottom-10 data-[state=open]:slide-in-from-left-0 data-[state=open]:zoom-in-100 sm:bottom-auto sm:left-[50%] sm:top-[50%] sm:max-h-[85dvh] sm:max-w-md sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-3xl sm:border-b sm:data-[state=closed]:slide-out-to-bottom-2 sm:data-[state=open]:slide-in-from-bottom-2"
          aria-describedby={undefined}
        >
          <DialogHeader className="shrink-0 border-b bg-background px-5 pb-4 pt-3 text-left sm:pt-5">
            <div className="mx-auto mb-3 h-1.5 w-12 rounded-full bg-muted sm:hidden" aria-hidden />
            <div className="flex items-center gap-3 pr-12">
              <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-emerald-500 to-emerald-700 text-white shadow-md shadow-emerald-600/25">
                <Bell className="h-6 w-6" aria-hidden />
              </span>
              <div className="min-w-0 flex-1">
                <DialogTitle className="text-xl font-extrabold tracking-tight">Notifications</DialogTitle>
                <DialogDescription className="mt-0.5 text-sm">
                  {unread > 0 ? `${unread} unread · ${items.length} total` : items.length > 0 ? 'You are all caught up' : 'Reminders and money alerts'}
                </DialogDescription>
              </div>
            </div>
            {items.length > 0 && (
              <div className="mt-4 flex items-center gap-2">
                <div className="flex rounded-full bg-muted p-1" role="tablist" aria-label="Notification filter">
                  {(
                    [
                      ['all', `All ${items.length}`],
                      ['unread', `Unread ${unread}`],
                    ] as const
                  ).map(([value, label]) => (
                    <button
                      key={value}
                      type="button"
                      role="tab"
                      aria-selected={filter === value}
                      onClick={() => setFilter(value)}
                      className={`h-9 rounded-full px-4 text-sm font-bold transition active:scale-95 ${
                        filter === value ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                {unread > 0 && (
                  <button
                    type="button"
                    onClick={markAll}
                    className="ml-auto flex h-10 shrink-0 items-center gap-1.5 rounded-full bg-emerald-600/10 px-4 text-sm font-bold text-emerald-700 transition hover:bg-emerald-600/15 active:scale-95 dark:text-emerald-400"
                  >
                    <CheckCheck className="h-4 w-4" aria-hidden />
                    Mark all read
                  </button>
                )}
              </div>
            )}
          </DialogHeader>

          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4">
            {items.length === 0 ? (
              <div className="px-2 py-14 text-center">
                <span className="mx-auto flex h-16 w-16 items-center justify-center rounded-3xl bg-emerald-500/10 text-emerald-600">
                  <CheckCheck className="h-8 w-8" aria-hidden />
                </span>
                <p className="mt-4 text-lg font-bold">All clear</p>
                <p className="mx-auto mt-1 max-w-[260px] text-sm leading-relaxed text-muted-foreground">
                  No reminders or alerts right now. Budget, bill and daily alerts will appear here.
                </p>
              </div>
            ) : filter === 'unread' && unread === 0 ? (
              <div className="px-2 py-14 text-center">
                <span className="mx-auto flex h-16 w-16 items-center justify-center rounded-3xl bg-emerald-500/10 text-emerald-600">
                  <CheckCheck className="h-8 w-8" aria-hidden />
                </span>
                <p className="mt-4 text-lg font-bold">No unread notifications</p>
                <p className="mt-1 text-sm text-muted-foreground">Everything here has been read.</p>
                <button type="button" onClick={() => setFilter('all')} className="mt-5 h-11 rounded-full bg-muted px-5 text-sm font-bold transition active:scale-95">
                  View all
                </button>
              </div>
            ) : (
              <div className="space-y-5 pb-1">
                {filter === 'all' ? (
                  <>
                    {section('Unread', unreadItems)}
                    {section('Earlier', readItems)}
                  </>
                ) : (
                  <div className="space-y-3">{unreadItems.map(renderItem)}</div>
                )}
              </div>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-3 border-t bg-background/95 px-4 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3 backdrop-blur">
            <button
              type="button"
              onClick={goSettings}
              className="flex h-12 shrink-0 items-center gap-2 rounded-2xl bg-muted px-4 text-sm font-bold transition active:scale-95"
            >
              <Settings2 className="h-4 w-4" aria-hidden />
              Settings
            </button>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="h-12 flex-1 rounded-2xl bg-emerald-600 text-base font-bold text-white shadow-sm transition active:scale-[0.98]"
            >
              Close
            </button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
};
