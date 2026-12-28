// What's new for the current release. Keep public/whats-new.json identical:
// Settings fetches that file (no-store) when a service-worker update is
// waiting, so users see the NEW release notes before they tap Update;
// this bundled copy is what shows after updating / when offline.
export interface WhatsNew {
  version: string;
  date: string;
  title: string;
  items: string[];
}

export const CURRENT_WHATS_NEW: WhatsNew = {
  version: '1.0.11',
  date: '28 Dec 2026',
  title: 'Clear accounts, all pages open',
  items: [
    'My accounts: Money now, goals inside and free to spend — clear, no long notes.',
    'Swipe or tap month to see income, expenses, savings, investments and left for any month/year.',
    'To receive and To pay friend amounts now show in My accounts.',
    'Premium accounts popup, less extra bottom space, and Expenses, Budgets and More pages open reliably.',
  ],
};

const isWhatsNew = (value: unknown): value is WhatsNew =>
  typeof value === 'object'
  && value !== null
  && 'version' in value && typeof value.version === 'string'
  && 'date' in value && typeof value.date === 'string'
  && 'title' in value && typeof value.title === 'string'
  && 'items' in value && Array.isArray(value.items)
  && value.items.every((item) => typeof item === 'string' && item.trim().length > 0);

/** Latest release notes from the server; falls back to the bundled copy. */
export const fetchWhatsNew = async (): Promise<WhatsNew> => {
  try {
    const response = await fetch(`/whats-new.json?t=${Date.now()}`, { cache: 'no-store' });
    if (!response.ok) return CURRENT_WHATS_NEW;
    const data: unknown = await response.json();
    return isWhatsNew(data) ? data : CURRENT_WHATS_NEW;
  } catch {
    return CURRENT_WHATS_NEW;
  }
};
