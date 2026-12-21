import { useCallback, useEffect, useRef, useState } from 'react';
import { BarChart3, Bot, Plus, Target, X } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { useFinancial } from '@/contexts/FinancialContext';
import { FinanceLogo } from '@/components/ui/finance-logo';
import {
  REPLAY_TOUR_EVENT,
  markTourCompleted,
  readTourCompleted,
  shouldAutoShowTour,
} from '@/lib/newUserTour';

const STEPS = [
  {
    title: 'Welcome to Xpenzy',
    body: 'Track income, expenses, budgets and investments in one place.',
    example: 'No bank linking needed',
  },
  {
    title: 'Add money entries',
    body: 'Tap + to add income or expense in seconds.',
    example: 'Salary ₹38,250 · Dinner ₹100',
  },
  {
    title: 'Create your budget',
    body: 'Set monthly limit for Food, Rent, Petrol and more.',
    example: 'Food budget ₹5,000 / month',
  },
  {
    title: 'Use AI chat',
    body: 'Just type naturally. AI will show confirmation card.',
    example: '“Spent ₹100 on dinner”',
  },
  {
    title: 'See reports & reminders',
    body: 'Check where money went, upcoming bills and investment growth.',
    example: 'Reports · Reminders · News',
  },
] as const;

const StepIcon = ({ step }: { step: number }) => {
  const cls = 'h-12 w-12 text-primary';
  switch (step) {
    case 0:
      return <FinanceLogo className="h-16 w-16 drop-shadow-sm" />;
    case 1:
      return (
        <span className="flex h-16 w-16 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-lg shadow-primary/25">
          <Plus className="h-9 w-9" aria-hidden="true" />
        </span>
      );
    case 2:
      return <Target className={cls} aria-hidden="true" />;
    case 3:
      return <Bot className={cls} aria-hidden="true" />;
    default:
      return <BarChart3 className={cls} aria-hidden="true" />;
  }
};

/**
 * First-time tour, mounted only inside the signed-in app (Index), never on
 * landing/auth. Auto-shows once for a new empty account; Settings → Replay
 * tour reopens it any time via REPLAY_TOUR_EVENT.
 */
export const NewUserTour = () => {
  const { user } = useAuth();
  const { data, isLoading } = useFinancial();
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState(0);
  const decidedForUserRef = useRef<string | null>(null);
  const nextButtonRef = useRef<HTMLButtonElement>(null);

  const userId = user?.id ?? null;
  const counts = {
    income: data.income.length,
    expenses: data.expenses.length,
    budgets: data.budgets.length,
    savings: data.savings.length,
    investments: data.investments.length,
  };
  const hasData = Object.values(counts).some((count) => count > 0);

  // Auto-show decision, once per user per session, after data has loaded.
  useEffect(() => {
    if (!userId || isLoading || decidedForUserRef.current === userId) return;
    if (!navigator.onLine) return; // defer offline; rechecked on 'online' below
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
      const timer = window.setTimeout(() => {
        setStep(0);
        setOpen(true);
      }, 600);
      return () => window.clearTimeout(timer);
    }
    // Existing user with data: remember as completed so a later empty
    // state (e.g. after deleting entries) does not suddenly tour them.
    if (hasData) markTourCompleted(userId);
    // counts/hasData are read at decision time only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, isLoading]);

  // If we started offline, make the auto-show decision once back online.
  useEffect(() => {
    const onOnline = () => {
      if (decidedForUserRef.current === userId) return;
      // Force the decision effect to re-run by clearing the marker check:
      // it runs on isLoading/userId change, so nudge via a state-free path —
      // simplest is to evaluate directly here.
      if (!userId || isLoading) return;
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
        setStep(0);
        setOpen(true);
      } else if (hasData) {
        markTourCompleted(userId);
      }
    };
    window.addEventListener('online', onOnline);
    return () => window.removeEventListener('online', onOnline);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, isLoading, hasData]);

  // Settings → Replay tour.
  useEffect(() => {
    const onReplay = () => {
      setStep(0);
      setOpen(true);
    };
    window.addEventListener(REPLAY_TOUR_EVENT, onReplay);
    return () => window.removeEventListener(REPLAY_TOUR_EVENT, onReplay);
  }, []);

  const close = useCallback(() => {
    if (userId) markTourCompleted(userId);
    setOpen(false);
  }, [userId]);

  // Focus the primary button on open/step change; Escape skips.
  useEffect(() => {
    if (!open) return;
    nextButtonRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close();
      if (event.key === 'ArrowRight') setStep((s) => Math.min(s + 1, STEPS.length - 1));
      if (event.key === 'ArrowLeft') setStep((s) => Math.max(s - 1, 0));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, step, close]);

  if (!open || !userId) return null;

  const current = STEPS[step];
  const isLast = step === STEPS.length - 1;

  return (
    <div
      className="fixed inset-0 z-[120] flex items-end justify-center bg-black/55 p-3 backdrop-blur-[2px] sm:items-center sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="xpenzy-tour-title"
      aria-describedby="xpenzy-tour-body"
    >
      <div className="max-h-[calc(100dvh-1.5rem)] w-full max-w-[420px] overflow-y-auto rounded-[26px] border border-border/70 bg-card p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] text-card-foreground shadow-2xl sm:p-6">
        <div className="flex items-center justify-between gap-3">
          <p className="text-sm font-bold">New user tour</p>
          <button
            type="button"
            onClick={close}
            className="flex min-h-11 items-center gap-1 rounded-full px-3 text-sm font-semibold text-muted-foreground transition hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            aria-label="Skip tour"
          >
            Skip <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="mt-2 flex gap-1.5" aria-hidden="true">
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

        <div className="mt-5 flex min-h-[104px] items-center justify-center rounded-[20px] bg-muted/60 px-4 py-5 dark:bg-muted/40">
          <StepIcon step={step} />
        </div>

        <h2 id="xpenzy-tour-title" className="mt-5 text-center text-xl font-bold tracking-tight">
          {current.title}
        </h2>
        <p id="xpenzy-tour-body" className="mx-auto mt-2 max-w-[320px] text-center text-sm leading-relaxed text-muted-foreground">
          {current.body}
        </p>
        <p className="mt-4 rounded-2xl border border-border/70 bg-background/60 px-4 py-3 text-center text-sm font-semibold">
          {current.example}
        </p>

        <div className="mt-5 flex gap-2.5">
          <button
            type="button"
            onClick={() => setStep((s) => Math.max(s - 1, 0))}
            disabled={step === 0}
            className="min-h-12 flex-1 rounded-full border border-border bg-card px-4 font-bold transition enabled:hover:bg-muted disabled:opacity-35 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            Back
          </button>
          <button
            ref={nextButtonRef}
            type="button"
            onClick={() => (isLast ? close() : setStep((s) => s + 1))}
            className="min-h-12 flex-[2] rounded-full bg-primary px-4 font-bold text-primary-foreground shadow-lg shadow-primary/20 transition hover:opacity-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
          >
            {isLast ? 'Start using Xpenzy' : 'Next'}
          </button>
        </div>

        <p className="mt-4 text-center text-xs text-muted-foreground">
          First time only · Settings → Replay tour
        </p>
      </div>
    </div>
  );
};
