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
  version: '1.0.1',
  date: '25 Dec 2026',
  title: 'Better Windows desktop layout',
  items: [
    'Windows/desktop now has a left sidebar and proper screen width — no stretched mobile layout.',
    'Reports filters now fit on desktop: This year and Custom are visible.',
    'Settings shows your app version, checks for updates, and updates with one tap.',
    'When a new app update is ready, one notification (if allowed) opens Settings → App updates.',
    'Premium invoice PDF and payment email with the same design.',
    'Christmas festival offer: Standard ₹29 and Premium ₹71 till 1 Jan.',
    'Ad banners on Home, Expenses and Reports with size options.',
    'Lend & Borrow page and a calculator inside amount fields.',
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
