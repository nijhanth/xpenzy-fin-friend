// Plan-limit counting and paid-plan copy, in one place.
//
// Paid plans are NOT open yet (payments are paused), so no screen may
// promise an upgrade the user cannot actually buy. The honest offer is
// "Notify me": interest saved on the server (paid_plan_interests), which
// before 1 Jan 2027 also locks the Christmas price (Rs.29 / Rs.71) for
// the account, plus the support email for anyone who wants an actual
// email when plans open.
//
// Monthly limits count by the India (IST) calendar month: an entry
// created at 12:30am IST on the 1st counts in the new month, even
// though it is still the previous month in UTC. The database trigger
// (migration 20261221230000) counts the same IST month server-side;
// this module keeps every client count (usage page, limit dialog,
// pre-checks, AI token meter) on the same month, and adds pending
// offline creates that the server has not seen yet.

// Razorpay payments are open (one-time, manual renewal, no autopay).
// Export name kept from the pre-payment era to avoid churn; copy now
// points at the upgrade path.
export const PAID_PLANS_NOT_OPEN = "Upgrade in Subscription to raise this limit.";

export const PAID_PLAN_NOTIFY_MAILTO =
  `mailto:support@xpenzy.in?subject=${encodeURIComponent('Notify me when Xpenzy paid plans open')}`;

// Plain-words read-only explanation. Downgrade rule (server-enforced):
// the oldest items inside the plan limit stay fully editable; items
// beyond the limit are locked for editing/adding money, but viewing
// history, withdrawing and deleting always stay available, and
// closing/deleting an item frees its slot for a locked one.
export const READ_ONLY_SAVINGS_COPY =
  'Your oldest goals inside your plan limit stay fully editable. Goals beyond the limit are read-only: you can still view their history, withdraw money, or delete them, but you cannot edit them or add money. Close or delete an active goal to free a slot.';

export const READ_ONLY_INVESTMENTS_COPY =
  'Your oldest investments inside your plan limit stay fully editable. Investments beyond the limit are read-only: you can still view their history, sell or withdraw, or delete them, but you cannot edit them, add purchases, or update valuations. Delete an investment to free a slot.';

// --- IST calendar month -------------------------------------------------
// India has no daylight saving; IST is a fixed UTC+05:30. The IST
// year/month of an instant comes from Intl (correct at boundaries),
// and the month start instant is that IST midnight in UTC terms.
const IST_OFFSET_MS = (5 * 60 + 30) * 60_000;

const istYearMonth = (instant: Date): { year: number; month: number } => {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit',
  }).formatToParts(instant);
  const get = (type: string) => Number(parts.find((part) => part.type === type)?.value);
  return { year: get('year'), month: get('month') };
};

/** Start (inclusive) and end (exclusive) instants of the IST month containing `now`. */
export const istMonthRange = (now: Date = new Date()): { startMs: number; endMs: number; startIso: string; endIso: string } => {
  const { year, month } = istYearMonth(now);
  const startMs = Date.UTC(year, month - 1, 1) - IST_OFFSET_MS;
  const endMs = Date.UTC(year, month, 1) - IST_OFFSET_MS;
  return { startMs, endMs, startIso: new Date(startMs).toISOString(), endIso: new Date(endMs).toISOString() };
};

export const istMonthStartIso = (now: Date = new Date()): string => istMonthRange(now).startIso;

/** "2026-12" for the IST month containing the instant. */
export const istMonthKey = (instant: Date = new Date()): string => {
  const { year, month } = istYearMonth(instant);
  return `${year}-${String(month).padStart(2, '0')}`;
};

export const isInIstMonth = (timestampMs: number, now: Date = new Date()): boolean => {
  const { startMs, endMs } = istMonthRange(now);
  return timestampMs >= startMs && timestampMs < endMs;
};

/** e.g. "1 Jan 2027" — the day monthly limits reset (IST). */
export const nextIstMonthStartLabel = (now: Date = new Date()): string =>
  new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric',
  }).format(new Date(istMonthRange(now).endMs));

// --- Pending offline creates in usage -----------------------------------
// Structural minimum of an offline-queue op (avoids importing the queue
// module, which pulls in React, into pure counting code and tests).
export interface PendingOpLike {
  entity: string;
  action: string;
  createdAt: number;
  clientId?: string;
  tempId?: string;
  payload?: Record<string, unknown>;
}

/**
 * How many not-yet-synced creates count toward a plan limit.
 * - monthly features: only creates queued in the current IST month
 *   (the month they were made in, matching how the server will count
 *   them by creation time once synced in that month);
 * - record features (goals/investments): every pending create;
 * - `existingIds`: server row ids already counted — a queued create
 *   whose client id is already on the server (uncertain sync that did
 *   land) must not be counted twice.
 */
export const pendingCreateCount = (
  ops: readonly PendingOpLike[],
  entity: string,
  options: { now?: Date; monthly?: boolean; existingIds?: ReadonlySet<string>; activeOnly?: boolean } = {},
): number => {
  const now = options.now ?? new Date();
  return ops.filter((op) => {
    if (op.entity !== entity || op.action !== 'create') return false;
    if (options.monthly && !isInIstMonth(op.createdAt, now)) return false;
    if (options.activeOnly && op.payload?.status && op.payload.status !== 'active') return false;
    if (options.existingIds && op.clientId && options.existingIds.has(op.clientId)) return false;
    return true;
  }).length;
};

// --- Notify-me interest (device-local hint, per account) ----------------
// The server record lives in paid_plan_interests (see
// src/lib/paidPlanInterest.ts). This device flag is only an offline hint
// under the signed-in account's key (a shared phone never mixes
// accounts); the UI also offers the support email for anyone who wants
// a real email when paid plans open.
export const paidPlanInterestKey = (userId: string | null | undefined): string =>
  `xpenzy-paid-plan-notify:${userId ?? 'signed-out'}`;

export const hasPaidPlanInterest = (userId: string | null | undefined): boolean => {
  try { return Boolean(localStorage.getItem(paidPlanInterestKey(userId))); } catch { return false; }
};

export const recordPaidPlanInterest = (userId: string | null | undefined): boolean => {
  try {
    localStorage.setItem(paidPlanInterestKey(userId), new Date().toISOString());
    return true;
  } catch { return false; }
};
