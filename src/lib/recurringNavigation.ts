// Deep link from an Auto recurring reminder card to its exact rule in
// Expenses → Recurring. The rule id rides in sessionStorage so it
// survives the screen switch (Expenses mounts after the tap), and an
// event covers the case where Expenses is already mounted.

export const OPEN_RECURRING_EVENT = 'xpenzy:open-recurring';
const PENDING_KEY = 'xpenzy-pending-recurring-rule';

export const recurringRuleIdFromSearch = (search: string): string | null => {
  try {
    const id = new URLSearchParams(search).get('recurring');
    return id && id.trim() ? id.trim() : null;
  } catch {
    return null;
  }
};

export const requestOpenRecurring = (ruleId: string | null): void => {
  try {
    if (ruleId) sessionStorage.setItem(PENDING_KEY, ruleId);
    else sessionStorage.removeItem(PENDING_KEY);
  } catch { /* private mode: event below still works if mounted */ }
  window.dispatchEvent(new CustomEvent(OPEN_RECURRING_EVENT, { detail: { ruleId } }));
  window.dispatchEvent(new CustomEvent('xpenzy:navigate', { detail: 'expenses' }));
};

export const readPendingRecurringRule = (): string | null => {
  try {
    return sessionStorage.getItem(PENDING_KEY)
      || recurringRuleIdFromSearch(window.location.search);
  } catch {
    return null;
  }
};

export const clearPendingRecurringRule = (): void => {
  try { sessionStorage.removeItem(PENDING_KEY); } catch { /* ignore */ }
};
