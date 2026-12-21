import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { getOnline } from '@/lib/connectivity';
import { X } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { useFinancial } from '@/contexts/FinancialContext';
import {
  REPLAY_TOUR_EVENT,
  markTourCompleted,
  readTourCompleted,
  shouldAutoShowTour,
} from '@/lib/newUserTour';
import { placeTourCard, spotlightHole } from '@/lib/tourPlacement';

/**
 * Real-page tour: each step navigates to the actual app page, dims the
 * screen, and spotlights the real button (data-tour attribute) while the
 * explanation card shows a dummy-data example. Dummy data is only a
 * picture inside the card — it is never saved.
 */

const DummyBadge = () => (
  <span className="absolute right-3 top-3 rounded-full bg-amber-400/90 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-amber-950">
    Example
  </span>
);

const DummyHome = () => (
  <div className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-emerald-600 to-teal-700 p-3.5 text-white">
    <DummyBadge />
    <p className="text-[11px] font-semibold uppercase tracking-wider text-white/70">Left this month</p>
    <p className="mt-1 text-3xl font-extrabold tabular-nums">₹12,000</p>
    <p className="mt-1 text-xs text-white/85">Income ₹40,000 · Expenses ₹28,000</p>
    <div className="mt-3 flex gap-2 text-[11px] font-semibold">
      <span className="rounded-full bg-white/15 px-2.5 py-1">₹40,000 − ₹28,000 = ₹12,000</span>
    </div>
  </div>
);


const DummyAccount = () => (
  <div className="relative rounded-2xl border border-border/70 bg-background/70 p-3.5">
    <DummyBadge />
    <p className="pr-16 font-bold">🏦 Example Bank</p>
    <p className="mt-1 text-3xl font-extrabold tabular-nums">₹25,000</p>
    <p className="mt-1 text-xs text-muted-foreground">Opening balance · Salary account</p>
  </div>
);

const DummyIncome = () => (
  <div className="relative rounded-2xl border border-border/70 bg-background/70 p-3.5">
    <DummyBadge />
    <div className="flex items-start justify-between gap-2 pr-16">
      <div>
        <p className="font-bold">💼 Salary</p>
        <p className="text-xs text-muted-foreground">1st of month · Example Bank</p>
      </div>
      <p className="font-bold tabular-nums text-emerald-600 dark:text-emerald-400">+₹40,000</p>
    </div>
    <p className="mt-3 text-xs text-muted-foreground">Money coming in this month: <b className="text-foreground">₹40,000</b></p>
  </div>
);

const DummyExpense = () => (
  <div className="relative rounded-2xl border border-border/70 bg-background/70 p-3.5">
    <DummyBadge />
    <div className="flex items-start justify-between gap-2 pr-16">
      <div>
        <p className="font-bold">🍽️ Dinner</p>
        <p className="text-xs text-muted-foreground">Food · UPI · Example Bank · Today</p>
      </div>
      <p className="font-bold tabular-nums text-rose-600 dark:text-rose-400">−₹100</p>
    </div>
    <p className="mt-3 text-xs text-muted-foreground">Account balance goes down by ₹100 automatically.</p>
  </div>
);

const DummySavings = () => (
  <div className="relative rounded-2xl border border-border/70 bg-background/70 p-3.5">
    <DummyBadge />
    <div className="flex items-center justify-between gap-2 pr-16">
      <p className="font-bold">🛟 Emergency Fund</p>
      <p className="text-sm tabular-nums"><b>₹6,000</b> <span className="text-muted-foreground">/ ₹40,000</span></p>
    </div>
    <div className="mt-3 h-2.5 overflow-hidden rounded-full bg-border/70">
      <div className="h-full w-[15%] rounded-full bg-sky-500" />
    </div>
    <p className="mt-2 text-xs text-muted-foreground">15% saved · ₹34,000 more to reach the goal</p>
  </div>
);

const DummyInvestments = () => (
  <div className="relative rounded-2xl border border-border/70 bg-background/70 p-3.5">
    <DummyBadge />
    <div className="flex items-start justify-between gap-2 pr-16">
      <div>
        <p className="font-bold">📈 Mutual Fund SIP</p>
        <p className="text-xs text-muted-foreground">₹1,500 every month · Auto debit</p>
      </div>
      <p className="font-bold tabular-nums text-emerald-600 dark:text-emerald-400">+6.4%</p>
    </div>
    <div className="my-3 border-t border-border/60" />
    <div className="flex items-start justify-between gap-2">
      <div>
        <p className="font-bold">🪙 Gold</p>
        <p className="text-xs text-muted-foreground">0.250g · Digital gold</p>
      </div>
      <p className="font-bold tabular-nums">₹2,900</p>
    </div>
  </div>
);

const DummySettings = () => (
  <div className="relative rounded-2xl border border-border/70 bg-background/70 p-3.5">
    <DummyBadge />
    <p className="pr-16 font-bold">More & Settings</p>
    <div className="mt-3 grid grid-cols-2 gap-2 text-sm font-semibold">
      <span className="rounded-xl bg-muted/70 px-3 py-2">📰 News</span>
      <span className="rounded-xl bg-muted/70 px-3 py-2">🌙 Appearance</span>
      <span className="rounded-xl bg-muted/70 px-3 py-2">☁️ Backup</span>
      <span className="rounded-xl bg-muted/70 px-3 py-2">🔒 Security</span>
    </div>
    <p className="mt-3 text-xs text-muted-foreground">Replay this tour any time from Settings.</p>
  </div>
);

const DummyBudget = () => (
  <div className="relative rounded-2xl border border-border/70 bg-background/70 p-3.5">
    <DummyBadge />
    <div className="flex items-center justify-between gap-2 pr-16">
      <p className="font-bold">🍔 Food</p>
      <p className="text-sm tabular-nums"><b>₹3,250</b> <span className="text-muted-foreground">/ ₹5,000</span></p>
    </div>
    <div className="mt-3 h-2.5 overflow-hidden rounded-full bg-border/70">
      <div className="h-full w-[65%] rounded-full bg-primary" />
    </div>
    <p className="mt-2 text-xs text-muted-foreground">65% used · ₹1,750 left this month</p>
  </div>
);

const DummyAi = () => (
  <div className="relative rounded-2xl border border-border/70 bg-background/70 p-3.5" aria-hidden="true">
    <DummyBadge />
    <div className="ml-10 rounded-2xl rounded-br-md bg-primary px-3.5 py-2.5 text-sm font-semibold text-primary-foreground">
      Spent ₹100 on dinner
    </div>
    <div className="mr-8 mt-3 rounded-2xl rounded-bl-md border border-border/70 bg-card p-3.5">
      <p className="text-sm font-bold">Confirm expense?</p>
      <p className="mt-1 text-sm">🍽️ Dinner · <b className="tabular-nums">₹100</b></p>
      <p className="mt-0.5 text-xs text-muted-foreground">Food · UPI · Today</p>
      <div className="mt-3 flex gap-2 text-center text-sm font-bold">
        <span className="flex-1 rounded-full border border-border py-2">Cancel</span>
        <span className="flex-1 rounded-full bg-primary py-2 text-primary-foreground">Confirm</span>
      </div>
    </div>
  </div>
);

const DummyReminders = () => (
  <div className="relative rounded-2xl border border-border/70 bg-background/70 p-3.5">
    <DummyBadge />
    <div className="flex items-start justify-between gap-2 pr-16">
      <div>
        <p className="font-bold">📱 Mobile recharge</p>
        <p className="text-xs text-muted-foreground">Due tomorrow · Monthly</p>
      </div>
      <p className="font-bold tabular-nums text-amber-600 dark:text-amber-400">₹249</p>
    </div>
    <div className="my-3 border-t border-border/60" />
    <div className="flex items-start justify-between gap-2">
      <div>
        <p className="font-bold">📈 MF SIP</p>
        <p className="text-xs text-muted-foreground">Due 10th · Auto debit</p>
      </div>
      <p className="font-bold tabular-nums">₹1,500</p>
    </div>
  </div>
);

const DummyReports = () => {
  const rows = [
    { label: 'Rent', amount: '₹9,000', width: '100%', color: 'bg-emerald-600' },
    { label: 'Food', amount: '₹3,600', width: '40%', color: 'bg-amber-500' },
    { label: 'Petrol', amount: '₹1,400', width: '16%', color: 'bg-blue-600' },
  ];
  return (
    <div className="relative rounded-2xl border border-border/70 bg-background/70 p-3.5">
      <DummyBadge />
      <p className="pr-16 font-bold">Example month spending</p>
      <div className="mt-3 space-y-3">
        {rows.map((row) => (
          <div key={row.label}>
            <div className="flex justify-between text-sm">
              <span>{row.label}</span>
              <b className="tabular-nums">{row.amount}</b>
            </div>
            <div className="mt-1 h-2 overflow-hidden rounded-full bg-border/60">
              <div className={`h-full rounded-full ${row.color}`} style={{ width: row.width }} />
            </div>
          </div>
        ))}
      </div>
      <p className="mt-3 text-[11px] text-muted-foreground">Dummy data only for tour</p>
    </div>
  );
};

interface TourStep {
  screen: string;
  page: string;
  target: string;
  title: string;
  why: string;
  what: string;
  Dummy: () => JSX.Element;
  /** Settings Accounts section is collapsed; tour opens it for step 2. */
  openAccounts?: boolean;
}

const STEPS: TourStep[] = [
  {
    screen: 'dashboard',
    page: 'Home',
    target: '[data-tour="home-summary"]',
    title: 'Your money at a glance',
    why: 'Home shows your full money position in one place — income, expenses, savings and investments together. Check this card any time to know how much is left this month.',
    what: 'Look at the highlighted summary card. The + button at the bottom adds income or expense from any page.',
    Dummy: DummyHome,
  },
  {
    screen: 'settings',
    page: 'Accounts',
    target: '[data-tour="add-account"]',
    title: 'Add your account first',
    why: 'Xpenzy needs to know where your money is kept. When you add salary or an expense, you select this account, so the balance updates correctly and you know which bank the money was deducted from.',
    what: 'Tap the highlighted Add button, then enter your bank or wallet name and its current balance.',
    Dummy: DummyAccount,
    openAccounts: true,
  },
  {
    screen: 'income',
    page: 'Income',
    target: '[data-tour="add-income"]',
    title: 'Add money coming in',
    why: 'Income is salary and any other money you receive. Adding it makes your monthly total correct, so Home and Budget show how much you can really spend.',
    what: 'Tap the highlighted Add Income button, enter the amount, and choose the account it came into.',
    Dummy: DummyIncome,
  },
  {
    screen: 'expenses',
    page: 'Expenses',
    target: '[data-tour="add-expense"]',
    title: 'Track where money goes',
    why: 'Every expense you add shows where your money is going — food, rent, petrol and more. This is what makes your budget and reports useful.',
    what: 'Tap the highlighted Add expense button, enter amount and category, and pick the account and payment mode.',
    Dummy: DummyExpense,
  },
  {
    screen: 'budget',
    page: 'Budget',
    target: '[data-tour="add-budget"]',
    title: 'Create your budget',
    why: 'A budget sets a monthly limit for each category, so you control spending before the month ends — not after. Xpenzy warns you when a category is near or over its limit.',
    what: 'Tap the highlighted Add Budget button and set a limit, for example Food ₹5,000 per month.',
    Dummy: DummyBudget,
  },
  {
    screen: 'savings',
    page: 'Savings',
    target: '[data-tour="add-goal"]',
    title: 'Save for a goal',
    why: 'Savings goals keep goal money separate from daily spending. You can see how much is saved, how much is left, and add money whenever you can.',
    what: 'Tap the highlighted New goal button, name the goal and target amount, then use Add Money on the goal.',
    Dummy: DummySavings,
  },
  {
    screen: 'investments',
    page: 'Investments',
    target: '[data-tour="add-investment"]',
    title: 'Grow your money',
    why: 'Investments tracks mutual funds, gold, stocks and more in one place. You see current value and profit or loss, instead of checking every app separately.',
    what: 'Tap the highlighted Add button and add your MF SIP, gold or other investment with amount and date.',
    Dummy: DummyInvestments,
  },
  {
    screen: 'dashboard',
    page: 'AI chat',
    target: '[data-tour="ai"]',
    title: 'Add fast with AI',
    why: 'AI is the fastest way to add entries — just type, speak, or send a bill photo. AI fills the details and always shows a confirmation card before saving.',
    what: 'Tap the highlighted AI button and type naturally, for example “Spent ₹100 on dinner”, then Confirm.',
    Dummy: DummyAi,
  },
  {
    screen: 'notes',
    page: 'Reminders',
    target: '[data-tour="add-reminder"]',
    title: 'Never miss a bill',
    why: 'Reminders tell you before a bill, recharge, insurance or SIP is due. You can also link the actual payment, so every month’s history stays connected.',
    what: 'Tap the highlighted Add button, set the amount and due date, and link the payment when it is paid.',
    Dummy: DummyReminders,
  },
  {
    screen: 'reports',
    page: 'Reports',
    target: '[data-tour="reports-filter"]',
    title: 'Understand your month',
    why: 'Reports breaks your money down category, payment mode and account wise, with charts and Excel/PDF export. Calendar shows the same money date by date.',
    what: 'Use the highlighted Overview filter below the summary to choose the report type; date chips are in the same row. Export is at the bottom of the page. Open Calendar from More for a date-wise view.',
    Dummy: DummyReports,
  },
  {
    screen: 'settings',
    page: 'Settings',
    target: '[data-tour="replay-tour"]',
    title: 'Control your app',
    why: 'More and Settings hold News, appearance, backup and security, so your data stays safe and the app looks the way you like. This tour also lives here.',
    what: 'Tap the highlighted Replay tour row any time to see this guide again. You are ready to start!',
    Dummy: DummySettings,
  },
];

interface Rect { top: number; left: number; width: number; height: number }

const navigate = (screen: string) => {
  window.dispatchEvent(new CustomEvent('xpenzy:navigate', { detail: screen }));
};

export const NewUserTour = ({ currentScreen }: { currentScreen?: string }) => {
  const { user } = useAuth();
  const { data, isLoading } = useFinancial();
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState(0);
  const [rect, setRect] = useState<Rect | null>(null);
  const decidedForUserRef = useRef<string | null>(null);
  const nextButtonRef = useRef<HTMLButtonElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const cardHeaderRef = useRef<HTMLDivElement>(null);
  const cardBodyRef = useRef<HTMLDivElement>(null);
  const cardFooterRef = useRef<HTMLDivElement>(null);
  // Real measured card height (scrollHeight = full content even when the
  // card is height-capped and scrolling). Conservative estimate first.
  const [cardHeight, setCardHeight] = useState(640);
  const cardHeightRef = useRef(640);
  cardHeightRef.current = cardHeight;
  const returnScreenRef = useRef<string>('dashboard');
  const screenRef = useRef(currentScreen);
  screenRef.current = currentScreen;

  const userId = user?.id ?? null;
  const counts = {
    income: data.income.length,
    expenses: data.expenses.length,
    budgets: data.budgets.length,
    savings: data.savings.length,
    investments: data.investments.length,
  };
  const hasData = Object.values(counts).some((count) => count > 0);

  const openTour = useCallback(() => {
    returnScreenRef.current = screenRef.current || 'dashboard';
    setRect(null);
    setStep(0);
    setOpen(true);
  }, []);

  // Auto-show decision, once per user per session, after data has loaded.
  useEffect(() => {
    if (!userId || isLoading || decidedForUserRef.current === userId) return;
    if (!getOnline()) return; // defer offline; rechecked on 'online' below
    decidedForUserRef.current = userId;
    if (
      shouldAutoShowTour({
        userId,
        completed: readTourCompleted(userId),
        dataLoaded: true,
        online: true,
        counts,
      })
    ) {
      const timer = window.setTimeout(openTour, 600);
      return () => window.clearTimeout(timer);
    }
    // Existing user with data: remember as completed so a later empty
    // state (e.g. after deleting entries) does not suddenly tour them.
    if (hasData) markTourCompleted(userId);
    // counts/hasData are read at decision time only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, isLoading, openTour]);

  // If we started offline, make the auto-show decision once back online.
  useEffect(() => {
    const onOnline = () => {
      if (!userId || isLoading || decidedForUserRef.current === userId) return;
      decidedForUserRef.current = userId;
      if (
        shouldAutoShowTour({
          userId,
          completed: readTourCompleted(userId),
          dataLoaded: true,
          online: true,
          counts,
        })
      ) {
        openTour();
      } else if (hasData) {
        markTourCompleted(userId);
      }
    };
    window.addEventListener('online', onOnline);
    return () => window.removeEventListener('online', onOnline);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, isLoading, hasData, openTour]);

  // Settings → Replay tour.
  useEffect(() => {
    window.addEventListener(REPLAY_TOUR_EVENT, openTour);
    return () => window.removeEventListener(REPLAY_TOUR_EVENT, openTour);
  }, [openTour]);

  const close = useCallback(() => {
    if (userId) markTourCompleted(userId);
    setOpen(false);
    setRect(null);
    navigate(returnScreenRef.current || 'dashboard');
  }, [userId]);

  const goTo = useCallback((next: number) => {
    setRect(null);
    setStep(Math.max(0, Math.min(next, STEPS.length - 1)));
  }, []);

  // Navigate to the step's real page, then track its highlighted element.
  useEffect(() => {
    if (!open) return;
    const current = STEPS[step];
    if (current.openAccounts) {
      try { sessionStorage.setItem('xpenzy:tour-open-accounts', '1'); } catch { /* ignore */ }
      window.dispatchEvent(new Event('xpenzy:tour-open-accounts'));
    }
    navigate(current.screen);

    let cancelled = false;
    let scrolled = false;
    const measure = () => {
      if (cancelled) return;
      const el = document.querySelector<HTMLElement>(current.target);
      if (!el) {
        setRect(null);
        return;
      }
      const r = el.getBoundingClientRect();
      if (r.width === 0 && r.height === 0) {
        setRect(null);
        return;
      }
      // Bring the target near the top of the screen once, leaving the
      // space below it for the tour card. Centring the target (the old
      // scrollIntoView) left too little room above AND below, so the
      // card could sit over a wide target like the Reports filter row.
      // Fixed buttons are already in the viewport, never scroll for them.
      const fixedTarget = current.target.includes('"ai"') || current.target.includes('"add"]');
      const vh = window.innerHeight;
      const spaceBelow = vh - r.bottom;
      const spaceAbove = r.top;
      const cardRoom = Math.min(cardHeightRef.current, vh * 0.6);
      if (
        !scrolled &&
        !fixedTarget &&
        (r.top < 64 ||
          r.bottom > vh - 24 ||
          (Math.max(spaceBelow, spaceAbove) < cardRoom && r.top > 84))
      ) {
        scrolled = true;
        window.scrollBy({ top: r.top - 76, behavior: 'smooth' });
      }
      setRect({ top: r.top, left: r.left, width: r.width, height: r.height });
    };

    // Page switch renders async: poll briefly, then keep tracking so the
    // ring follows scroll, resize and layout animation.
    measure();
    const poll = window.setInterval(measure, 150);
    const stopPoll = window.setTimeout(() => window.clearInterval(poll), 2500);
    const track = window.setInterval(measure, 400);
    window.addEventListener('resize', measure);
    window.addEventListener('scroll', measure, true);
    return () => {
      cancelled = true;
      window.clearInterval(poll);
      window.clearInterval(track);
      window.clearTimeout(stopPoll);
      window.removeEventListener('resize', measure);
      window.removeEventListener('scroll', measure, true);
    };
  }, [open, step]);

  // Focus the primary button on open/step change; Escape skips.
  useEffect(() => {
    if (!open) return;
    if (cardBodyRef.current) cardBodyRef.current.scrollTop = 0;
    nextButtonRef.current?.focus({ preventScroll: true });
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close();
      if (event.key === 'ArrowRight') goTo(step + 1);
      if (event.key === 'ArrowLeft') goTo(step - 1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, step, close, goTo]);

  // Measure the card's full content height so placement can guarantee
  // the card never overlaps the highlighted element. The body scrolls
  // internally (footer buttons always visible), so full height is
  // header + body scrollHeight + footer, not the capped card height.
  useLayoutEffect(() => {
    if (!open) return;
    const header = cardHeaderRef.current;
    const body = cardBodyRef.current;
    const footer = cardFooterRef.current;
    if (!header || !body || !footer) return;
    const measure = () => {
      const height = header.offsetHeight + body.scrollHeight + footer.offsetHeight;
      if (height > 0) {
        setCardHeight((prev) => (Math.abs(prev - height) > 2 ? height : prev));
      }
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(header);
    observer.observe(body);
    observer.observe(footer);
    window.addEventListener('resize', measure);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [open, step]);

  if (!open || !userId) return null;

  const current = STEPS[step];
  const isLast = step === STEPS.length - 1;
  const Dummy = current.Dummy;

  // Spotlight hole with padding, clamped inside the viewport with an
  // inset so the ring is never clipped at a screen edge (AI button).
  const hole = rect ? spotlightHole(rect, window.innerWidth, window.innerHeight) : null;
  // Card placement uses the measured card height and never overlaps the
  // hole: below/above/side, shrunk with internal scroll if needed.
  const placement = placeTourCard(hole, window.innerWidth, window.innerHeight, cardHeight);
  const dim = 'fixed z-[120] bg-black/60 backdrop-blur-[1px]';

  return (
    <>
      {hole ? (
        <>
          <div className={dim} style={{ top: 0, left: 0, right: 0, height: hole.top }} aria-hidden="true" />
          <div className={dim} style={{ top: hole.top + hole.height, left: 0, right: 0, bottom: 0 }} aria-hidden="true" />
          <div className={dim} style={{ top: hole.top, left: 0, width: hole.left, height: hole.height }} aria-hidden="true" />
          <div className={dim} style={{ top: hole.top, left: hole.left + hole.width, right: 0, height: hole.height }} aria-hidden="true" />
          {/* Block taps on the real button during the tour; Next is the path. */}
          <div className="fixed z-[120]" style={{ top: hole.top, left: hole.left, width: hole.width, height: hole.height }} aria-hidden="true" />
          <div
            className="pointer-events-none fixed z-[121] animate-pulse rounded-[20px] border-[3px] border-primary shadow-[0_0_0_4px_hsl(var(--primary)/0.25),0_0_18px_hsl(var(--primary)/0.45)]"
            style={{ top: hole.top, left: hole.left, width: hole.width, height: hole.height }}
            aria-hidden="true"
          />
        </>
      ) : (
        <div className={`${dim} inset-0`} aria-hidden="true" />
      )}

      <div
        ref={cardRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="xpenzy-tour-title"
        aria-describedby="xpenzy-tour-body"
        className="fixed z-[122] flex flex-col overflow-hidden rounded-[26px] border border-border/70 bg-card text-card-foreground shadow-2xl"
        style={{
          top: placement.top,
          left: placement.left,
          width: placement.width,
          height: Math.min(cardHeight, placement.maxHeight),
          maxHeight: placement.maxHeight,
        }}
      >
        {/* Header and footer are pinned; only the body scrolls, so
            Back / Next / Start and the example note are always visible
            without scrolling on every step. */}
        <div ref={cardHeaderRef} className="shrink-0 px-5 pb-1 pt-4">
          <div className="flex items-center justify-between gap-3">
            <p className="text-sm font-bold">Step {step + 1} of {STEPS.length} · {current.page}</p>
            <button
              type="button"
              onClick={close}
              className="flex min-h-11 items-center gap-1 rounded-full px-3 text-sm font-semibold text-muted-foreground transition hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              aria-label="Skip tour"
            >
              Skip <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
          <div className="mt-1 flex gap-1.5" aria-hidden="true">
            {STEPS.map((s, index) => (
              <span
                key={s.title}
                className={`h-1.5 flex-1 rounded-full transition-colors ${index <= step ? 'bg-primary' : 'bg-border'}`}
              />
            ))}
          </div>
          <p className="sr-only" aria-live="polite">
            Step {step + 1} of {STEPS.length}: {current.title}
          </p>
        </div>

        <div ref={cardBodyRef} className="min-h-0 flex-1 overflow-y-auto px-5 py-2">
          <Dummy />
          <h2 id="xpenzy-tour-title" className="mt-3 text-lg font-bold tracking-tight">
            {current.title}
          </h2>
          <div id="xpenzy-tour-body" className="mt-1.5 space-y-2 text-sm leading-snug text-muted-foreground">
            <p>
              <b className="text-foreground">Why this page?</b>
              <br />
              {current.why}
            </p>
            <p>
              <b className="text-foreground">What to do:</b> {current.what}
            </p>
          </div>
        </div>

        <div ref={cardFooterRef} className="shrink-0 border-t border-border/60 bg-card px-5 pb-4 pt-3">
          <div className="flex gap-2.5">
            <button
              type="button"
              onClick={() => goTo(step - 1)}
              disabled={step === 0}
              title={step === 0 ? 'This is the first step' : 'Previous step'}
              className="min-h-12 flex-1 rounded-full border border-border bg-card px-4 font-bold transition enabled:hover:bg-muted disabled:opacity-35 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              Back
            </button>
            <button
              ref={nextButtonRef}
              type="button"
              onClick={() => (isLast ? close() : goTo(step + 1))}
              className="min-h-12 flex-[2] rounded-full bg-primary px-4 font-bold text-primary-foreground shadow-lg shadow-primary/20 transition hover:opacity-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
            >
              {isLast ? 'Start using Xpenzy' : `Next: ${STEPS[step + 1].page} →`}
            </button>
          </div>
          <p className="mt-2 text-center text-[11px] text-muted-foreground">
            Example data only — nothing is saved · Settings → Replay tour
          </p>
        </div>
      </div>
    </>
  );
};
