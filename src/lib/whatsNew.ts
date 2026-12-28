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
  version: '1.0.10',
  date: '28 Dec 2026',
  title: 'AI entries and categories',
  items: [
    'AI chat: send expenses one after another — each message now opens its own review card, with correct today/yesterday date.',
    'Categories: choose from main categories and subcategories with icons in Expense, Budget and Recurring.',
    'Search a category, or create your own custom category with icon and colour.',
    'Old categories still match your budgets and reports — nothing to re-enter.',
    'Expenses and Reports now show subcategory with its main category clearly.',
    'Review Xpenzy: Settings → Review Xpenzy, tap stars and write. Your review may show on xpenzy.in.',
    'Reminders: closed a recurring month by mistake? Bring back that date from the card, or tap Undo right after closing.',
    'Subscription: Your usage now clearly marks extra access on your account, so it matches the plan cards.',
    'New free Money guides, About, and Contact pages — no sign-up needed to read.',
    'Privacy Policy now explains ads and advertising cookies clearly.',
    'App updates now shows correct current version.',
    'Refresh & update button fits mobile screen.',
    'Waiting Approvals and Settings now use proper Windows/desktop width with two-column layout.',
    'Windows/desktop has a left sidebar and proper screen width — no stretched mobile layout.',
    'Reports filters fit on desktop: This year and Custom are visible.',
    'Settings shows your app version, checks for updates, and updates with one tap.',
    'When a new app update is ready, one notification (if allowed) opens Settings → App updates.',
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
