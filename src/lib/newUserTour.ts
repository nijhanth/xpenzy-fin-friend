export const REPLAY_TOUR_EVENT = 'xpenzy:replay-tour';

export const tourCompletedKey = (userId: string) => `xpenzy:tour-completed:${userId}`;

export interface TourDataCounts {
  income: number;
  expenses: number;
  budgets: number;
  savings: number;
  investments: number;
}

/**
 * Auto-show only for a genuinely new/empty account. An existing user who
 * updates the app already has entries, so they never get the tour suddenly;
 * they can still open it any time from Settings → Replay tour.
 * Offline auto-show is deferred: cached data may be empty on a fresh
 * install, and the tour must never block offline startup.
 */
export const shouldAutoShowTour = (input: {
  userId: string | null | undefined;
  completed: boolean;
  dataLoaded: boolean;
  online: boolean;
  counts: TourDataCounts;
}): boolean => {
  if (!input.userId || input.completed || !input.dataLoaded || !input.online) return false;
  const { income, expenses, budgets, savings, investments } = input.counts;
  return income + expenses + budgets + savings + investments === 0;
};

export const readTourCompleted = (userId: string): boolean => {
  try {
    return localStorage.getItem(tourCompletedKey(userId)) === '1';
  } catch {
    return false;
  }
};

export const markTourCompleted = (userId: string): void => {
  try {
    localStorage.setItem(tourCompletedKey(userId), '1');
  } catch {
    /* storage unavailable: closing still works for this session */
  }
};
