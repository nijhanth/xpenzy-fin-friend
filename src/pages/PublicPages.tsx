import { useEffect } from 'react';
import { Link, Navigate, useParams } from 'react-router-dom';
import {
  ArrowRight, BookOpen, Calculator, CalendarClock, CreditCard, HandCoins,
  LifeBuoy, Mail, PiggyBank, ShieldCheck, Sparkles, Target, TrendingUp,
  Wallet, type LucideIcon,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { FinanceLogo } from '@/components/ui/finance-logo';

/**
 * Public, crawlable pages (About / Contact / Guides).
 * These exist so anyone — including search engines and ad reviewers —
 * can read what Xpenzy is and learn money basics without signing in.
 * Content is original, written for Indian households, and is general
 * education only, not financial advice.
 */

export const GUIDE_AUTHOR = 'Xpenzy Team';
export const GUIDE_UPDATED = '1 January 2027';
export const GUIDE_UPDATED_ISO = '2027-01-01';

const usePageMeta = (title: string, description: string) => {
  useEffect(() => {
    const previousTitle = document.title;
    document.title = title;
    const meta = document.querySelector<HTMLMetaElement>('meta[name="description"]');
    const previousDescription = meta?.content;
    if (meta) meta.content = description;
    const canonical = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    const previousCanonical = canonical?.href;
    if (canonical) canonical.href = `https://xpenzy.in${window.location.pathname}`;
    const author = document.querySelector<HTMLMetaElement>('meta[name="author"]');
    const previousAuthor = author?.content;
    if (author) author.content = GUIDE_AUTHOR;
    window.scrollTo({ top: 0 });
    return () => {
      document.title = previousTitle;
      if (meta && previousDescription) meta.content = previousDescription;
      if (canonical && previousCanonical) canonical.href = previousCanonical;
      if (author && previousAuthor) author.content = previousAuthor;
    };
  }, [title, description]);
};

const GuideByline = () => (
  <p className="text-sm text-muted-foreground">
    By <Link className="font-medium text-primary hover:underline" to="/about">{GUIDE_AUTHOR}</Link>
    {' · '}Updated <time dateTime={GUIDE_UPDATED_ISO}>{GUIDE_UPDATED}</time>
    {' · '}General education, not financial advice.
  </p>
);

const PublicHeader = () => (
  <header className="sticky top-0 z-50 border-b border-border bg-background/95 pt-[env(safe-area-inset-top)] backdrop-blur">
    <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
      <Link to="/" className="flex items-center gap-2.5" aria-label="Xpenzy home">
        <FinanceLogo className="h-9 w-9 shrink-0" />
        <span className="text-xl font-bold font-poppins">Xpenzy</span>
      </Link>
      <nav aria-label="Public pages" className="hidden items-center gap-6 text-sm font-medium text-muted-foreground md:flex">
        <Link className="hover:text-foreground" to="/guides">Guides</Link>
        <Link className="hover:text-foreground" to="/about">About</Link>
        <Link className="hover:text-foreground" to="/contact">Contact</Link>
        <Link className="hover:text-foreground" to="/privacy">Privacy</Link>
      </nav>
      <div className="flex items-center gap-2">
        <Button asChild variant="ghost" className="hidden sm:inline-flex">
          <Link to="/auth?mode=signin">Sign in</Link>
        </Button>
        <Button asChild className="min-h-11 font-semibold">
          <Link to="/auth?mode=signup">Start free</Link>
        </Button>
      </div>
    </div>
    <nav aria-label="Public pages mobile" className="flex gap-5 overflow-x-auto px-4 pb-3 text-sm font-medium text-muted-foreground md:hidden">
      <Link className="shrink-0 hover:text-foreground" to="/guides">Guides</Link>
      <Link className="shrink-0 hover:text-foreground" to="/about">About</Link>
      <Link className="shrink-0 hover:text-foreground" to="/contact">Contact</Link>
      <Link className="shrink-0 hover:text-foreground" to="/privacy">Privacy</Link>
      <Link className="shrink-0 hover:text-foreground" to="/terms">Terms</Link>
    </nav>
  </header>
);

export const PublicFooter = () => (
  <footer className="border-t border-border bg-card">
    <div className="mx-auto grid max-w-6xl gap-8 px-4 py-12 sm:grid-cols-2 sm:px-6 lg:grid-cols-4">
      <div className="space-y-3">
        <div className="flex items-center gap-2.5">
          <FinanceLogo className="h-10 w-10 shrink-0" />
          <span className="text-lg font-bold font-poppins">Xpenzy</span>
        </div>
        <p className="text-sm leading-relaxed text-muted-foreground">
          Your money, organised. Track expenses, budgets, savings and investments in one simple app made for India.
        </p>
      </div>
      <nav aria-label="Money guides">
        <h2 className="mb-3 font-semibold">Money guides</h2>
        <ul className="space-y-2 text-sm text-muted-foreground">
          {GUIDES.map((guide) => (
            <li key={guide.slug}>
              <Link className="hover:text-foreground" to={`/guides/${guide.slug}`}>{guide.shortTitle}</Link>
            </li>
          ))}
          <li><Link className="font-medium text-primary hover:underline" to="/guides">All guides</Link></li>
        </ul>
      </nav>
      <nav aria-label="Company">
        <h2 className="mb-3 font-semibold">Company</h2>
        <ul className="space-y-2 text-sm text-muted-foreground">
          <li><Link className="hover:text-foreground" to="/about">About Xpenzy</Link></li>
          <li><Link className="hover:text-foreground" to="/contact">Contact us</Link></li>
          <li><Link className="hover:text-foreground" to="/auth?mode=signup">Get started free</Link></li>
          <li><Link className="hover:text-foreground" to="/auth?mode=signin">Sign in</Link></li>
        </ul>
      </nav>
      <nav aria-label="Legal">
        <h2 className="mb-3 font-semibold">Legal</h2>
        <ul className="space-y-2 text-sm text-muted-foreground">
          <li><Link className="hover:text-foreground" to="/privacy">Privacy Policy</Link></li>
          <li><Link className="hover:text-foreground" to="/terms">Terms &amp; Conditions</Link></li>
          <li><Link className="hover:text-foreground" to="/refund">Refund &amp; Cancellation</Link></li>
          <li>
            <a className="hover:text-foreground" href="mailto:support@xpenzy.in">support@xpenzy.in</a>
          </li>
        </ul>
      </nav>
    </div>
    <div className="border-t border-border px-4 py-6 text-center text-sm text-muted-foreground">
      © 2027 Xpenzy. All rights reserved. Guides are general education, not financial advice.
    </div>
  </footer>
);

const Shell = ({
  eyebrow, title, intro, children,
}: {
  eyebrow: string; title: string; intro: string; children: React.ReactNode;
}) => (
  <div className="min-h-screen bg-background text-foreground">
    <PublicHeader />
    <section className="bg-gradient-to-br from-emerald-950 via-emerald-900 to-emerald-700 text-white">
      <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6 sm:py-16">
        <p className="text-sm font-semibold uppercase tracking-widest text-emerald-200">{eyebrow}</p>
        <h1 className="mt-3 max-w-3xl text-3xl font-bold leading-tight font-poppins sm:text-5xl">{title}</h1>
        <p className="mt-4 max-w-2xl leading-relaxed text-emerald-50/90 sm:text-lg">{intro}</p>
      </div>
    </section>
    <main className="mx-auto max-w-6xl px-4 py-10 sm:px-6 sm:py-14">{children}</main>
    <PublicFooter />
  </div>
);

const StartFreeCard = () => (
  <section className="mt-12 rounded-3xl bg-gradient-to-br from-emerald-950 to-emerald-800 p-6 text-white sm:p-8">
    <h2 className="text-2xl font-bold font-poppins">See your real money left, every day</h2>
    <p className="mt-2 max-w-2xl leading-relaxed text-emerald-50/90">
      Xpenzy is free to start, needs no bank linking and no card. Add your first account with its
      opening balance, record income and expenses, and Xpenzy shows your safe-to-spend amount per day.
    </p>
    <Button asChild size="lg" className="mt-5 min-h-12 bg-white font-bold text-emerald-900 hover:bg-emerald-50">
      <Link to="/auth?mode=signup">
        Start free on Xpenzy <ArrowRight className="ml-2 h-5 w-5" />
      </Link>
    </Button>
  </section>
);

/* ------------------------------------------------------------------ */
/* Guides data                                                         */
/* ------------------------------------------------------------------ */

type GuideSection = { heading: string; paragraphs: string[]; bullets?: string[] };
type Guide = {
  slug: string;
  shortTitle: string;
  title: string;
  description: string;
  readMinutes: number;
  icon: LucideIcon;
  intro: string;
  sections: GuideSection[];
  example: { title: string; lines: string[] };
  checklist: string[];
  faqs: { question: string; answer: string }[];
};

export const GUIDES: Guide[] = [
  {
    slug: 'monthly-budget-india',
    shortTitle: 'Monthly budget',
    title: 'How to make a monthly budget in India that actually works',
    description:
      'A simple monthly budget method for Indian salaries: actual income only, fixed bills first, category limits, and a safe amount to spend per day.',
    readMinutes: 6,
    icon: Wallet,
    intro:
      'Most budgets fail in the first week because they are built on hoped-for income and perfect behaviour. A budget that works in a real Indian household starts from money actually received, pays the fixed bills first, and leaves a clear daily amount for everything else.',
    sections: [
      {
        heading: 'Start with actual income, not expected income',
        paragraphs: [
          'Write down only the money that has reached your account this month: salary credited, business receipts, rent received, or any other income already in hand. Do not add a bonus you are expecting, a payment a client promised, or salary that will arrive next month. Planning with money you do not yet have is how a budget looks fine on paper while the account runs empty by the 20th.',
          'If your income changes month to month, budget from the lower, safer figure you received in recent months. Extra money that arrives later can go to savings or next month — it should never be needed to make this month work.',
        ],
      },
      {
        heading: 'Pay fixed costs first',
        paragraphs: [
          'List everything that must be paid whether you spend or not: house rent or home-loan EMI, electricity, water, mobile and broadband, school fees, insurance premiums, loan EMIs, subscriptions, and regular help at home. These are not choices you make daily, so remove them from the money you think of as available.',
          'Annual bills such as vehicle insurance, health insurance, or a yearly school payment should be divided by twelve and kept aside monthly. That one habit removes most “sudden” expenses, because very few of them are actually sudden.',
        ],
        bullets: [
          'Rent / EMI, utilities, mobile, broadband',
          'School fees, insurance premiums, loan EMIs',
          'Subscriptions you truly use — cancel the rest',
          'One-twelfth of every yearly bill, kept aside monthly',
        ],
      },
      {
        heading: 'Give the remaining money jobs',
        paragraphs: [
          'After fixed costs and a savings amount, split what is left into a few plain categories: groceries, eating out, transport and fuel, shopping, medical, and personal spending. Keep the list short. Ten categories you update daily beat forty categories you abandon in a week.',
          'A useful starting shape for many salaried households is roughly half the income for needs, about a third for wants, and the rest for savings and investments. Treat that as a reference, not a rule — a family paying high city rent will differ from someone living in their own house, and both budgets can be healthy.',
        ],
      },
      {
        heading: 'Turn the monthly plan into a daily number',
        paragraphs: [
          'A monthly limit is hard to feel while buying vegetables or booking a cab. Divide the money left for flexible spending by the days remaining in the month. If ₹9,000 is left for daily spending and 15 days remain, your safe amount is ₹600 a day. Spend less today and tomorrow’s number rises; overspend and it falls. That single number is easier to follow than a full spreadsheet.',
          'Bills that are due later in the month should already be removed from this daily amount, otherwise the daily number will flatter you until the bill arrives.',
        ],
      },
      {
        heading: 'Review for ten minutes every week',
        paragraphs: [
          'Once a week, compare what you planned with what actually happened, category by category. The goal is not guilt; it is information. If groceries cross the limit every month, the limit is wrong or the shopping pattern needs one change — either way, adjust next month using real numbers instead of repeating the same plan and failing the same way.',
        ],
      },
    ],
    example: {
      title: 'Example: ₹60,000 salary credited',
      lines: [
        'Fixed costs: rent ₹15,000 + utilities and mobile ₹3,500 + EMI ₹8,000 + subscriptions ₹500 = ₹27,000',
        'Savings and SIP kept aside first: ₹10,000',
        'Flexible spending left: ₹60,000 − ₹27,000 − ₹10,000 = ₹23,000',
        'With 30 days in the month, safe daily spending is about ₹766 a day',
      ],
    },
    checklist: [
      'Budget only from income already received',
      'List and remove every fixed bill first',
      'Keep one-twelfth of yearly bills aside monthly',
      'Use a few categories you will actually update',
      'Check one safe-per-day number before spending',
      'Review planned versus actual once a week',
    ],
    faqs: [
      {
        question: 'What if my salary date is not the 1st of the month?',
        answer:
          'Keep the budget month simple — the 1st to month end — and treat salary as income in the month it is credited. Your account balance carries the timing difference; the budget only needs to match money received with money spent.',
      },
      {
        question: 'Should I budget a bonus before it arrives?',
        answer:
          'No. Add it when it is credited, then decide how much goes to savings, a goal, or spending. Budgeting it early creates a shortfall if it is delayed or smaller than expected.',
      },
    ],
  },
  {
    slug: 'track-expenses',
    shortTitle: 'Track expenses',
    title: 'How to track daily expenses without giving up in a week',
    description:
      'A low-effort expense tracking routine: record in seconds, use few categories, check weekly, and find the leaks that quietly eat a salary.',
    readMinutes: 5,
    icon: Calculator,
    intro:
      'Expense tracking fails when it feels like homework. The routine that survives is boring and fast: record each spend in a few seconds, keep categories simple, and look at the totals once a week. Accuracy to the last rupee matters less than not missing whole days.',
    sections: [
      {
        heading: 'Record at the moment of spending',
        paragraphs: [
          'Memory is the weakest part of any money system. A ₹80 auto ride, a ₹140 snack, and a ₹60 recharge feel too small to write down, yet ten such spends are ₹1,000. Recording immediately — amount, category, and which account or wallet paid — takes seconds and removes the end-of-day guessing that makes people quit.',
          'If you pay by UPI, card, and cash, note the payment mode as well. At month end you can then match your records with bank and card statements and quickly spot a charge you do not recognise.',
        ],
      },
      {
        heading: 'Use few, plain categories',
        paragraphs: [
          'Start with categories that match how your household actually spends: groceries, food outside, transport, bills, shopping, medical, education, and personal. Add a category only when a real, repeated spend has no home. Too many categories slow down every entry and split one habit across three labels, which hides the total you wanted to see.',
        ],
        bullets: [
          'Groceries and household needs',
          'Eating out and food delivery',
          'Transport, fuel, and travel',
          'Bills, rent, and subscriptions',
          'Shopping, medical, education, personal',
        ],
      },
      {
        heading: 'Separate transfers from expenses',
        paragraphs: [
          'Moving money from your bank to your wallet, paying a credit-card bill, or lending money to a friend is not the same as spending. If transfers are recorded as expenses, your reports will double-count: once when the card was swiped and again when the bill was paid. Record the original purchase as the expense, and treat bill payment as a transfer between your own accounts.',
          'The same care applies to savings. Money moved into a savings goal is still your money, set aside inside your accounts — it should reduce what is free to spend, not appear as money lost.',
        ],
      },
      {
        heading: 'Look for leaks once a week',
        paragraphs: [
          'Once a week, open the category totals and ask three questions. Which category is higher than expected? Was it one large necessary payment or many small ones? What single change next week would bring it down? Food delivery, small online orders, and subscriptions are the usual quiet leaks in Indian households, but your own data may point somewhere else — trust the totals, not general advice.',
        ],
      },
      {
        heading: 'Keep going after a bad week',
        paragraphs: [
          'Everyone misses days. When that happens, do not try to rebuild the whole week from memory and do not abandon the habit. Record today’s spends, add any large payments you clearly remember, and continue. A record that is 90% complete still shows your real spending pattern; a perfect record abandoned in February shows nothing.',
        ],
      },
    ],
    example: {
      title: 'Example: where did ₹3,200 go?',
      lines: [
        'Food delivery: 6 orders × ₹320 average = ₹1,920',
        'Small online orders: 4 × ₹210 = ₹840',
        'Snacks and tea outside: ₹440',
        'One category view turns “money just finishes” into three fixable habits',
      ],
    },
    checklist: [
      'Record each spend within a minute of paying',
      'Note amount, category, account, and payment mode',
      'Keep categories few and plain',
      'Never count transfers or card-bill payments as expenses',
      'Review category totals once a week',
      'After missed days, restart from today',
    ],
    faqs: [
      {
        question: 'Should I track cash spending too?',
        answer:
          'Yes. Cash is where small spends disappear fastest. Keep a home-cash or wallet balance: when you withdraw cash, move it from bank to wallet; when you spend it, record the expense from the wallet.',
      },
      {
        question: 'Is it enough to check my bank statement monthly?',
        answer:
          'A statement shows totals after the money is gone and mixes transfers with spending. Daily tracking shows the pattern while you can still change it, and category totals explain why the balance fell.',
      },
    ],
  },
  {
    slug: 'sip-investing-basics',
    shortTitle: 'SIP basics',
    title: 'SIP investing basics for beginners in India',
    description:
      'What a SIP is, how much to start with, choosing a fund category, step-up SIPs, and the mistakes that hurt beginners most.',
    readMinutes: 6,
    icon: TrendingUp,
    intro:
      'A Systematic Investment Plan, or SIP, invests a fixed amount into a mutual fund at regular intervals, usually monthly. It suits salaried households because the investment leaves the account soon after salary arrives, before spending expands to fill the month.',
    sections: [
      {
        heading: 'How a SIP actually works',
        paragraphs: [
          'On your chosen date each month, the SIP amount is debited from your bank account and buys units of the mutual fund at that day’s price, called the NAV. When markets are lower, the same amount buys more units; when markets are higher, it buys fewer. Over years, this averaging removes the pressure to guess the perfect day to invest.',
          'A SIP is a method of investing, not a separate product and not a guarantee. Returns depend on the fund and the market, and the value can fall below what you invested, especially over short periods.',
        ],
      },
      {
        heading: 'Decide the amount from your budget',
        paragraphs: [
          'Start with an amount your monthly budget can carry in a bad month, not only a good one. Many beginners start with ₹1,000 to ₹5,000 and increase later. Before investing, keep an emergency fund in a savings account and clear high-interest debt such as credit-card balances — no market return reliably beats card interest.',
          'A practical order is: emergency fund first, costly debt cleared, insurance in place, then a SIP for long-term goals such as retirement, a child’s education, or a house deposit several years away.',
        ],
      },
      {
        heading: 'Choose the fund category before the fund',
        paragraphs: [
          'Equity funds invest mainly in shares and suit goals five years or more away, with ups and downs along the way. Debt funds are steadier and suit shorter goals. Hybrid funds mix the two. Index funds simply follow a market index such as the Nifty 50 and usually charge lower fees than actively managed funds.',
          'For a first SIP, one broad, low-cost fund you understand is better than five funds you cannot explain. Check the expense ratio, the fund’s category, and whether the goal’s time period matches the risk. Past returns alone do not predict future returns.',
        ],
        bullets: [
          'Goal under 3 years: keep it safe and liquid, not in equity',
          'Goal 5+ years: equity or index funds become reasonable to consider',
          'Compare expense ratios — small fees compound too',
          'One fund you understand beats five you do not',
        ],
      },
      {
        heading: 'Step up as income grows',
        paragraphs: [
          'A step-up SIP increases your monthly amount by a fixed percentage each year, for example 10%. If you start at ₹5,000 and step up yearly, your investment grows with your salary instead of staying at the level of your first job. Even without a formal step-up, raising the SIP whenever you get an increment is one of the strongest habits a beginner can build.',
        ],
      },
      {
        heading: 'Mistakes that hurt beginners',
        paragraphs: [
          'Stopping the SIP whenever markets fall locks in the worst behaviour: buying when prices are high and stopping when units are cheap. Checking the value daily has the same effect. Review your SIP once or twice a year, or when your goal or income changes — not with every market headline.',
          'Also avoid investing money you will need soon, borrowing to invest, and chasing whichever fund topped last year’s chart. A SIP rewards patience and regularity far more than clever timing.',
        ],
      },
    ],
    example: {
      title: 'Example: starting small, stepping up',
      lines: [
        'Start: ₹3,000 a month in one broad index fund',
        'Step up 10% every year as salary grows',
        'Year 2: ₹3,300 a month · Year 3: ₹3,630 a month',
        'The habit and the step-up matter more than the starting amount',
      ],
    },
    checklist: [
      'Emergency fund and costly debt handled first',
      'Amount fits a bad month, not only a good one',
      'Fund category matches the goal’s time period',
      'Expense ratio checked before investing',
      'Step-up planned with every increment',
      'Review yearly, not daily',
    ],
    faqs: [
      {
        question: 'Can I pause or stop a SIP?',
        answer:
          'Yes, SIPs can generally be paused or stopped, and stopping a SIP does not force you to sell the units you already own. Pause for a genuine cash-flow problem, not because markets fell.',
      },
      {
        question: 'Is a SIP safe?',
        answer:
          'No market investment is guaranteed. Equity SIPs can fall in value, particularly over short periods, which is why they suit long-term goals and money you will not need soon.',
      },
    ],
  },
  {
    slug: 'emergency-fund',
    shortTitle: 'Emergency fund',
    title: 'Emergency fund: how much to keep and where to keep it',
    description:
      'Why every Indian household needs an emergency fund, how to size it from monthly expenses, where to park it, and how to rebuild after using it.',
    readMinutes: 5,
    icon: LifeBuoy,
    intro:
      'An emergency fund is money kept aside only for genuine shocks: a job loss, a medical bill, an urgent repair, or a family need that cannot wait. Its job is to stop one bad month from becoming credit-card debt or a personal loan.',
    sections: [
      {
        heading: 'Size it from expenses, not income',
        paragraphs: [
          'Add up one month of essential spending: rent or EMI, groceries, utilities, school fees, insurance, transport, and minimum loan payments. That monthly figure — not your salary — is the unit. A common target is three to six months of essential expenses, with six months or more for single-income households, freelancers, and anyone whose income is irregular.',
          'If the full target feels impossible, build in stages. One month of expenses already changes a crisis. Then aim for three months, and only then stretch toward six while continuing other goals.',
        ],
      },
      {
        heading: 'Keep it separate and reachable',
        paragraphs: [
          'The fund should sit apart from daily spending money so it is not quietly absorbed, but still be reachable within a day when needed. A separate savings account is the simplest home. Some households keep part in a sweep-in fixed deposit or a liquid fund, understanding that withdrawals may take a day and values are not a bank guarantee.',
          'Do not keep emergency money in shares, equity mutual funds, or crypto. The emergency that forces you to withdraw often arrives with a market fall, and selling then locks in a loss at the worst moment.',
        ],
        bullets: [
          'Separate savings account, clearly labelled as emergency',
          'Reachable within a day, without penalty drama',
          'Not invested in equity or locked for years',
          'Not counted as money free to spend',
        ],
      },
      {
        heading: 'Build it automatically',
        paragraphs: [
          'Treat the emergency fund like a bill. On salary day, move a fixed amount to the separate account before discretionary spending begins. Even ₹2,000 a month becomes ₹24,000 in a year, and the automatic transfer matters more than the starting amount. Windfalls — a bonus, a tax refund, money from selling something unused — can shorten the journey if part of them is directed here first.',
        ],
      },
      {
        heading: 'Define what counts as an emergency',
        paragraphs: [
          'Decide in advance, while calm. Job loss, essential medical costs, urgent home or vehicle repair, and unavoidable family obligations qualify. A sale, a holiday, a new phone, or a festival gift does not — those belong in savings goals with their own monthly amounts. Without this line, the fund leaks into ordinary spending and is empty when it is truly needed.',
        ],
      },
      {
        heading: 'Refill after every use',
        paragraphs: [
          'Using the fund is not failure; it is the fund doing its job. After the emergency passes, make refilling it the first savings priority, pausing extra investing if needed, until it returns to target. Households that refill immediately stay protected; households that “will refill later” often meet the next emergency with a credit card.',
        ],
      },
    ],
    example: {
      title: 'Example: sizing the fund',
      lines: [
        'Essential monthly expenses: rent ₹14,000 + groceries ₹9,000 + bills ₹4,000 + EMI ₹7,000 + transport ₹3,000 = ₹37,000',
        'Three-month target: ₹1,11,000',
        'Six-month target: ₹2,22,000',
        'First milestone: one month, ₹37,000 — then build upward',
      ],
    },
    checklist: [
      'Monthly essential expenses calculated honestly',
      'Target set: 3–6 months of essentials',
      'Kept separate, liquid, and not in equity',
      'Automatic transfer on salary day',
      'Written line between emergency and ordinary spending',
      'Refilled first after any use',
    ],
    faqs: [
      {
        question: 'Should I invest before finishing the emergency fund?',
        answer:
          'Build at least one month of essentials first. After that, many households split extra money between the fund and long-term investing until the fund reaches its target.',
      },
      {
        question: 'Is a credit card a substitute for an emergency fund?',
        answer:
          'No. A card is borrowed money with high interest if not repaid in full, and limits can be reduced. It can bridge a few days, but it is not savings.',
      },
    ],
  },
  {
    slug: 'credit-card-smart-use',
    shortTitle: 'Credit cards',
    title: 'Using a credit card smartly: rewards without the interest trap',
    description:
      'How credit-card billing cycles, grace periods, minimum due, and interest really work in India — and the rules that keep a card free.',
    readMinutes: 6,
    icon: CreditCard,
    intro:
      'A credit card used well is a free payment tool with rewards and a short interest-free period. Used carelessly, it is among the most expensive loans in India. The difference is a handful of rules, followed every month without exception.',
    sections: [
      {
        heading: 'Understand the billing cycle',
        paragraphs: [
          'Every card has a statement date and a payment due date, usually about 15–20 days apart. Purchases made before the statement date appear on that statement; purchases after it go to the next statement. This is why a purchase can sometimes give you up to roughly 45–50 days before payment is due — but the due date on the statement is the only date that matters.',
          'The interest-free period applies only when the previous statement was paid in full. Once interest starts, it can apply to new purchases as well, and the card stops being free until the full balance is cleared.',
        ],
      },
      {
        heading: 'Always pay the total due, never the minimum',
        paragraphs: [
          'The “minimum amount due” keeps the account from being marked late; it does not stop interest. Interest on the remaining balance in India is commonly around 3–4% per month, which compounds to a very high yearly rate, and it is charged on the outstanding amount from the purchase date, not just from the due date.',
          'Paying only the minimum for a few months can turn a ₹30,000 purchase into a much larger repayment while the balance barely moves. If you cannot pay in full, stop using the card, pay as much as possible above the minimum, and clear it before any new spending.',
        ],
      },
      {
        heading: 'Keep utilisation low',
        paragraphs: [
          'Credit utilisation is the share of your limit you use. Regularly using most of a ₹1,00,000 limit can hurt your credit score and signals dependence on borrowed money, even if you pay on time. Keeping usage below roughly a third of the limit is a healthier pattern, and paying part of the balance before the statement date can lower the reported utilisation.',
        ],
      },
      {
        heading: 'Rewards are a bonus, not income',
        paragraphs: [
          'Cashback and points only help when the spending was necessary and the bill is paid in full. Spending ₹10,000 extra to earn ₹200 cashback is a loss dressed as a reward. Choose a card whose rewards match spending you already do — groceries, fuel, or online orders — check the annual fee against realistic rewards, and never let a reward target change what you buy.',
        ],
        bullets: [
          'Pay total due in full, before the due date, every month',
          'Set autopay for the total due as a safety net',
          'Keep utilisation below about a third of the limit',
          'Never withdraw cash on a credit card',
          'Rewards only on spending you would do anyway',
        ],
      },
      {
        heading: 'Track the card like a bank account',
        paragraphs: [
          'Record each card purchase as an expense when it happens, from the card account. When the bill is paid, record a transfer from your bank to the card — not a second expense. This way your monthly spending is honest, the card balance is always visible, and the statement never arrives as a surprise.',
        ],
      },
    ],
    example: {
      title: 'Example: minimum due trap',
      lines: [
        'Statement total due: ₹30,000 · Minimum due: about ₹1,500',
        'Paying only the minimum leaves roughly ₹28,500 earning interest',
        'At about 3.5% monthly interest, that is close to ₹1,000 interest in a month',
        'Paying the total due costs ₹0 interest — the card stays free',
      ],
    },
    checklist: [
      'Statement date and due date known',
      'Autopay set for total due, not minimum',
      'Utilisation kept below about a third of the limit',
      'No cash withdrawals on the card',
      'Every purchase recorded when it happens',
      'Bill payment recorded as a transfer, not an expense',
    ],
    faqs: [
      {
        question: 'Does paying in full build my credit score?',
        answer:
          'Paying the total due on time, every month, with moderate utilisation is exactly the behaviour credit scores reward. Carrying a balance does not help your score; it only costs interest.',
      },
      {
        question: 'How many credit cards should I have?',
        answer:
          'One or two well-chosen cards are enough for most households. More cards mean more due dates, more fees, and more chances to miss a payment.',
      },
    ],
  },
  {
    slug: 'savings-goals',
    shortTitle: 'Savings goals',
    title: 'Savings goals that finish: name it, price it, fund it monthly',
    description:
      'How to turn wishes into finished savings goals: set a target and date, calculate the monthly amount, keep the money separate, and track progress.',
    readMinutes: 5,
    icon: Target,
    intro:
      '“Save more” is a wish, not a goal. A goal that finishes has a name, a price, a date, and a monthly amount that leaves your account automatically. Whether it is a phone, a trip, a child’s school admission, or a house deposit, the method is the same.',
    sections: [
      {
        heading: 'Name the goal and price it honestly',
        paragraphs: [
          'Write the goal in plain words — “family trip to Kerala”, “new laptop”, “school admission fees” — and attach a realistic total cost, including the small parts people forget: travel, food, accessories, taxes, or a buffer for price rises. A goal priced too low finishes underfunded; a goal priced honestly can be planned.',
          'Give it a date as well. A date turns saving from “someday” into arithmetic: target amount divided by months remaining equals the monthly saving needed.',
        ],
      },
      {
        heading: 'Calculate the monthly amount',
        paragraphs: [
          'If a goal costs ₹90,000 and you have nine months, you need ₹10,000 a month. If that amount does not fit the budget, you have three honest choices: extend the date, reduce the target, or free money from another category. Pretending the amount fits is the fourth choice, and it is how goals quietly die.',
          'Check the monthly amount against your budget after fixed bills and essentials. A goal that survives a tight month is worth more than an ambitious goal abandoned in the second month.',
        ],
      },
      {
        heading: 'Keep goal money separate from spending money',
        paragraphs: [
          'Money sitting in the same balance as daily spending gets spent. Keep goal savings in a separate account, or at least track it as set aside inside your accounts so your free-to-spend balance excludes it. The key idea: savings allocated to a goal is still your money, but it is no longer available for daily spending, and your reports should show both facts clearly.',
          'For goals less than a year or two away, safety and easy access matter more than returns. Long-term goals can be invested, with the understanding that market values move up and down.',
        ],
        bullets: [
          'Separate account or clearly allocated inside your accounts',
          'Free-to-spend balance excludes goal money',
          'Short goals: safe and liquid · Long goals: may be invested',
          'Automatic transfer on salary day',
        ],
      },
      {
        heading: 'Track progress where you will see it',
        paragraphs: [
          'A simple progress bar — saved amount against target, with months left — keeps a goal alive better than willpower. Review it when you review your budget. If a month is missed, spread the shortfall over the remaining months immediately rather than hoping to catch up “later”.',
          'Celebrate milestones at a quarter, half, and three-quarters. It sounds small, but visible progress is what carries a goal through the boring middle months.',
        ],
      },
      {
        heading: 'Finish, then redirect',
        paragraphs: [
          'When a goal is complete, spend it for its purpose without guilt — that was the plan. Then redirect the same monthly amount to the next goal immediately, while the habit is warm. Households that chain goals this way save far more over a decade than households that restart from zero after every purchase.',
        ],
      },
    ],
    example: {
      title: 'Example: a ₹90,000 goal in 9 months',
      lines: [
        'Monthly saving needed: ₹90,000 ÷ 9 = ₹10,000',
        'Transfer on salary day, before discretionary spending',
        'After 4 months: ₹40,000 saved, about 44% of the goal',
        'One missed month means ₹12,500 a month for the remaining 8 — adjust early',
      ],
    },
    checklist: [
      'Goal named, honestly priced, and dated',
      'Monthly amount calculated and checked against the budget',
      'Money kept separate from daily spending',
      'Automatic transfer on salary day',
      'Progress reviewed with the weekly budget check',
      'On finishing, the same amount redirected to the next goal',
    ],
    faqs: [
      {
        question: 'How many goals should I save for at once?',
        answer:
          'Two or three active goals are manageable for most households. More than that splits the monthly amount so thinly that nothing finishes and motivation fades.',
      },
      {
        question: 'Should goal money be invested?',
        answer:
          'Only for long-term goals where a market fall would not break the plan. Money needed within a year or two belongs somewhere safe and reachable.',
      },
    ],
  },
  {
    slug: 'safe-to-spend-per-day',
    shortTitle: 'Safe per day',
    title: 'Safe to spend per day: the one number that controls a month',
    description:
      'How to calculate a safe daily spending amount from your real balance and remaining budget, and why it works better than a monthly limit alone.',
    readMinutes: 5,
    icon: Sparkles,
    intro:
      'Salary arrives, the balance looks healthy, and by the 20th the money is thin. The problem is rarely one big purchase; it is daily spending with no daily limit. A safe-per-day number fixes that by translating your month into today’s decision.',
    sections: [
      {
        heading: 'Why monthly limits feel invisible',
        paragraphs: [
          'A ₹20,000 monthly spending limit gives no signal at the moment of a ₹450 food order on the 6th. The purchase feels small against the month, and so does the next one. By the time the monthly total is visible, the month is nearly over and the only remaining lever is stopping everything, which nobody enjoys.',
          'A daily number gives feedback at the right moment. Before spending, you know whether today has room, and a heavy day automatically makes tomorrow’s number smaller instead of silently borrowing from the month end.',
        ],
      },
      {
        heading: 'Calculate it from two limits',
        paragraphs: [
          'Your safe amount should respect both your plan and your cash. Take the smaller of two figures: the budget left for flexible spending, and your free balance — account balances minus money already set aside for savings goals. Divide that smaller figure by the days remaining in the month, and round down.',
          'Using the smaller figure matters. A budget may say ₹12,000 is left, but if only ₹8,000 is actually free in your accounts, spending to the budget would overdraw real money. Cash is the truth; the budget is the plan; the safe number obeys both.',
        ],
        bullets: [
          'Free balance = account balances − savings set aside',
          'Plan left = flexible budget − flexible spending so far',
          'Safe per day = smaller of the two ÷ days left, rounded down',
          'Bills still due this month are removed before dividing',
        ],
      },
      {
        heading: 'Let the number move',
        paragraphs: [
          'The safe amount is recalculated as the month goes on. Spend less than the daily amount for a few days and it rises; a celebration weekend lowers it for the remaining days. This movement is the point — it spreads every decision across the rest of the month instead of letting one week consume the whole plan.',
          'Income received mid-month, such as a reimbursement or side income, raises the free balance and therefore the daily number. Money moved into savings lowers it, correctly, because that money is no longer free to spend.',
        ],
      },
      {
        heading: 'Use it without becoming rigid',
        paragraphs: [
          'The daily number is a guide for flexible spending, not a law for emergencies or essential bills, which are already removed from it. Some days will cross it; the system works if the following days adjust. Judging yourself daily is unnecessary — glancing at one number before a discretionary purchase is enough.',
        ],
      },
    ],
    example: {
      title: 'Example: calculating safe per day',
      lines: [
        'Account balances: ₹36,208 · Savings set aside: ₹24,000',
        'Free balance: ₹36,208 − ₹24,000 = ₹12,208',
        'Budget plan left for the month: ₹14,000 · Days left: 7',
        'Smaller figure is ₹12,208 → safe per day = ₹12,208 ÷ 7 ≈ ₹1,743',
      ],
    },
    checklist: [
      'Free balance excludes savings set aside',
      'Upcoming bills removed before dividing',
      'Smaller of cash left and plan left is used',
      'Number recalculated as days pass',
      'Checked before discretionary spending, not after',
    ],
    faqs: [
      {
        question: 'What if the safe amount looks too small?',
        answer:
          'It is showing a real gap between the plan, the cash, and the days left. The fixes are honest ones: reduce flexible spending, move a goal date, or add income — the number itself is only the messenger.',
      },
      {
        question: 'Does a big essential bill break the system?',
        answer:
          'No, if bills are removed from the calculation before dividing. The daily number is for flexible spending; fixed bills are planned separately.',
      },
    ],
  },
  {
    slug: 'recurring-bills-reminders',
    shortTitle: 'Recurring bills',
    title: 'Recurring bills and subscriptions: never miss, never overpay',
    description:
      'How to list, schedule, and review recurring bills, EMIs, SIPs, and subscriptions so nothing is missed and nothing renews unnoticed.',
    readMinutes: 5,
    icon: CalendarClock,
    intro:
      'Rent, EMIs, SIPs, insurance, school fees, streaming, cloud storage, gym — a modern household runs on recurring payments. Managed well, they are invisible. Managed badly, they cause late fees, failed debits, and subscriptions nobody remembers starting.',
    sections: [
      {
        heading: 'Make one complete list',
        paragraphs: [
          'Write down every recurring payment with its amount, due date, frequency, and the account or card it leaves from. Include weekly, monthly, quarterly, and yearly items. Most households discover at least one subscription they no longer use, and one yearly bill they had forgotten entirely.',
          'Check bank and card statements for the last three months while making the list. Recurring charges hide in statements with unclear names, and the statement is the only complete record of what actually leaves your accounts.',
        ],
      },
      {
        heading: 'Put reminders before due dates',
        paragraphs: [
          'A reminder on the due date is often too late to fix a low balance. Set reminders two or three days before large debits such as rent, EMI, and insurance, so money can be moved in time. For yearly bills, a reminder a month ahead lets you keep the amount aside instead of absorbing it in one month.',
          'Keep the account that pays fixed debits funded first on salary day. A failed EMI or insurance debit can mean penalties, a damaged credit record, or a lapsed policy — all far costlier than the few minutes of planning.',
        ],
        bullets: [
          'Reminder 2–3 days before large debits',
          'Yearly bills: reminder one month ahead',
          'Salary day: fund the bills account first',
          'One calendar view of every due date',
        ],
      },
      {
        heading: 'Review subscriptions every quarter',
        paragraphs: [
          'Subscriptions renew silently and prices rise quietly. Every three months, ask of each one: did we use this in the last month, and would we buy it again today at this price? Cancel or pause the rest immediately, while the decision is fresh. A ₹299 subscription nobody uses is ₹3,588 a year — small monthly, real annually.',
          'Watch free trials with the same care. Note the trial end date when you start, and decide before it converts, not after the first charge appears.',
        ],
      },
      {
        heading: 'Record recurring payments correctly',
        paragraphs: [
          'When a recurring bill is paid, record it once, in its category, from the account that paid. A SIP or investment transfer is money moved into an investment, not an expense. An EMI contains interest and principal; for household tracking, recording the full EMI as a fixed monthly outflow keeps the budget honest and simple.',
          'If a recurring amount changes — rent revision, premium increase, plan upgrade — update the schedule the same day. Outdated schedules produce wrong budgets and missed expectations for months.',
        ],
      },
    ],
    example: {
      title: 'Example: the forgotten subscriptions',
      lines: [
        'Streaming service unused for 2 months: ₹299 a month',
        'Cloud storage duplicated by another plan: ₹149 a month',
        'Gym membership paused in practice, billing in reality: ₹999 a month',
        'Cancelling all three saves ₹1,447 a month — ₹17,364 a year',
      ],
    },
    checklist: [
      'Every recurring payment listed with amount and date',
      'Statements checked for hidden recurring charges',
      'Reminders set before, not on, due dates',
      'Yearly bills divided and kept aside monthly',
      'Subscriptions reviewed every quarter',
      'Amount changes updated the same day',
    ],
    faqs: [
      {
        question: 'Should I use autopay for everything?',
        answer:
          'Autopay suits fixed, essential bills such as EMI, insurance, and utilities, where a missed payment is costly. For subscriptions you may cancel, manual payment keeps the decision conscious.',
      },
      {
        question: 'What if a recurring debit fails?',
        answer:
          'Pay it manually the same day, check for penalties or policy impact, and fix the cause — usually an underfunded account or an expired card — before the next cycle.',
      },
    ],
  },
  {
    slug: 'lend-borrow-tracking',
    shortTitle: 'Lend & borrow',
    title: 'Lending money to friends and family without losing track',
    description:
      'How to record money lent and borrowed, partial repayments, and return dates — so relationships stay clear and net worth stays honest.',
    readMinutes: 5,
    icon: HandCoins,
    intro:
      'Money given to a friend in an emergency, a deposit paid for family, a small amount borrowed until salary day — these are part of real life in India. The stress usually comes not from the amount, but from nobody remembering exactly what was agreed.',
    sections: [
      {
        heading: 'Lent money is not an expense',
        paragraphs: [
          'When you lend ₹5,000, your bank balance falls, but you have not spent ₹5,000 — you hold a promise to receive it back. Recording it as an expense makes your monthly spending look worse than it is and hides money that is still yours. Record it as “to receive” from that person, with the date and the account it left from.',
          'The mirror image applies when you borrow. Borrowed money raises your balance but is not income; it is “to pay”, and your true position only improves when it is repaid.',
        ],
      },
      {
        heading: 'Write the agreement down, kindly',
        paragraphs: [
          'Note the amount, the date, and the expected return date, and confirm it in a message so both sides share the same facts. This is not distrust; it is protection for the relationship. Most money quarrels between friends start with two different memories of the same conversation.',
          'If interest is involved, write that too, plainly. If it is a gift, call it a gift and record it as an expense or gift, so you do not silently expect it back.',
        ],
        bullets: [
          'Amount, date, person, and account recorded',
          'Expected return date agreed in a message',
          'Gift versus loan decided honestly at the start',
          'Interest, if any, written in plain words',
        ],
      },
      {
        heading: 'Track partial repayments',
        paragraphs: [
          'Repayments often arrive in parts: ₹2,000 this week, ₹3,000 after salary. Record each part against the same record so the remaining balance is always clear. When the last part arrives, close the record. A clear remaining figure prevents both awkward over-asking and silent under-repayment.',
          'Set a gentle reminder a few days before the return date for yourself, so follow-up is calm and planned rather than sudden and emotional.',
        ],
      },
      {
        heading: 'Keep net worth honest',
        paragraphs: [
          'Your net worth is what you own minus what you owe: account balances and investments, plus money to receive, minus money to pay. Including lend-and-borrow records keeps that figure true. Excluding a large amount lent makes you look poorer than you are; excluding a large amount borrowed makes you look richer — the more dangerous error.',
          'If a loan becomes genuinely unrecoverable, write it off consciously and record the loss then. Carrying it forever as “to receive” only flatters the numbers.',
        ],
      },
    ],
    example: {
      title: 'Example: ₹5,000 lent, repaid in parts',
      lines: [
        'Day 1: ₹5,000 leaves your bank → To receive: ₹5,000 (not an expense)',
        'Week 2: ₹2,000 returned → To receive: ₹3,000',
        'Salary day: ₹3,000 returned → record closed',
        'Your spending reports stayed honest the whole time',
      ],
    },
    checklist: [
      'Lent money recorded as to-receive, not expense',
      'Borrowed money recorded as to-pay, not income',
      'Amount and return date confirmed in a message',
      'Each partial repayment recorded against the same record',
      'Reminder set before the return date',
      'Net worth includes both to-receive and to-pay',
    ],
    faqs: [
      {
        question: 'Should I lend money I may need soon?',
        answer:
          'Only lend what you can genuinely spare until the return date, and never from your emergency fund. If lending would put your own bills at risk, a smaller amount or a clear no is kinder to everyone.',
      },
      {
        question: 'What if the return date passes?',
        answer:
          'Follow up once, calmly, with the recorded facts and a new agreed date. Update the record with the new date so the history stays clear.',
      },
    ],
  },
];

const GUIDE_SOURCES: Record<string, { label: string; href: string }[]> = {
  'sip-investing-basics': [
    { label: 'SEBI Investor Education — Mutual Funds: What They Are and How They Work', href: 'https://investor.sebi.gov.in/ssis/investing-through-mutual-funds-01.html' },
    { label: 'SEBI Investor Education — Choosing a Mutual Fund Scheme', href: 'https://investor.sebi.gov.in/ssis/investing-through-mutual-funds-02.html' },
    { label: 'AMFI Investor Corner', href: 'https://www.amfiindia.com/investor' },
  ],
  'emergency-fund': [
    { label: 'DICGC — deposit insurance safety net for bank deposits (PDF)', href: 'https://www.dicgc.org.in/sites/default/files/2025-02/dicgc-poster.pdf' },
  ],
  'savings-goals': [
    { label: 'DICGC — deposit insurance safety net for bank deposits (PDF)', href: 'https://www.dicgc.org.in/sites/default/files/2025-02/dicgc-poster.pdf' },
  ],
  'credit-card-smart-use': [
    { label: 'Reserve Bank of India — Credit card frequently asked questions', href: 'https://rbi.org.in/scripts/FAQView.aspx?Id=103' },
  ],
  'recurring-bills-reminders': [
    { label: 'NPCI — UPI Autopay for recurring payments', href: 'https://www.npci.org.in/product/autopay' },
  ],
};

/* ------------------------------------------------------------------ */
/* Pages                                                               */
/* ------------------------------------------------------------------ */

export const GuidesPage = () => {
  usePageMeta(
    'Money guides for India — Xpenzy',
    'Free, plain-language money guides for Indian households: monthly budgets, expense tracking, SIP basics, emergency funds, credit cards, savings goals and more.',
  );
  return (
    <Shell
      eyebrow="Xpenzy money guides"
      title="Simple money guides, written for real households"
      intro="Plain-language guides on budgeting, saving, investing basics, and everyday money decisions in India. Free to read, no sign-up needed."
    >
      <div className="mb-8 rounded-3xl border border-border bg-card p-6">
        <GuideByline />
        <p className="mt-3 leading-relaxed text-muted-foreground">
          Every guide is written in plain language for Indian households, with worked examples in rupees.
          Examples are illustrations, not promises. These guides explain general concepts only and are not
          financial, investment, tax, or legal advice. Where a guide mentions regulated products, we link to
          the official regulator or industry source so you can check the current rules yourself.
        </p>
      </div>
      <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
        {GUIDES.map((guide) => (
          <Link
            key={guide.slug}
            to={`/guides/${guide.slug}`}
            className="group flex flex-col rounded-3xl border border-border bg-card p-6 shadow-sm transition hover:-translate-y-0.5 hover:shadow-md"
          >
            <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-700/10 text-emerald-700 dark:text-emerald-300">
              <guide.icon className="h-6 w-6" aria-hidden="true" />
            </span>
            <h2 className="mt-4 text-lg font-bold leading-snug font-poppins group-hover:text-primary">
              {guide.title}
            </h2>
            <p className="mt-2 flex-1 text-sm leading-relaxed text-muted-foreground">{guide.description}</p>
            <span className="mt-4 text-xs text-muted-foreground">
              {GUIDE_AUTHOR} · Updated {GUIDE_UPDATED}
            </span>
            <span className="mt-2 inline-flex items-center gap-1 text-sm font-semibold text-primary">
              Read guide · {guide.readMinutes} min <ArrowRight className="h-4 w-4" />
            </span>
          </Link>
        ))}
      </div>
      <StartFreeCard />
    </Shell>
  );
};

export const GuidePage = () => {
  const { slug } = useParams();
  const guide = GUIDES.find((item) => item.slug === slug);
  usePageMeta(
    guide ? `${guide.title} — Xpenzy` : 'Money guides — Xpenzy',
    guide?.description ?? 'Free money guides for Indian households from Xpenzy.',
  );
  if (!guide) return <Navigate to="/guides" replace />;
  const guideIndex = GUIDES.findIndex((item) => item.slug === guide.slug);
  const related = [1, 2, 3].map((offset) => GUIDES[(guideIndex + offset) % GUIDES.length]);
  const sources = GUIDE_SOURCES[guide.slug] ?? [];

  return (
    <Shell eyebrow={`Money guide · ${guide.readMinutes} min read`} title={guide.title} intro={guide.intro}>
      <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_320px]">
        <article className="min-w-0">
          <nav aria-label="Breadcrumb" className="mb-4 text-sm text-muted-foreground">
            <Link className="hover:text-primary" to="/">Home</Link>
            {' › '}
            <Link className="hover:text-primary" to="/guides">Money guides</Link>
            {' › '}
            <span aria-current="page">{guide.shortTitle}</span>
          </nav>
          <GuideByline />
          <p className="mt-4 rounded-2xl bg-muted p-4 text-sm leading-relaxed text-muted-foreground">
            Please read this first: this article is general education from the {GUIDE_AUTHOR}. It does not
            recommend any product and is not financial, investment, tax, or legal advice. Figures are worked
            examples for learning, not guaranteed outcomes. Check current product terms and official sources
            before you decide, or speak to a qualified adviser about your own situation.
          </p>
          <div className="mt-10" />
          {guide.sections.map((section) => (
            <section key={section.heading} className="mb-10">
              <h2 className="text-2xl font-bold font-poppins">{section.heading}</h2>
              {section.paragraphs.map((paragraph) => (
                <p key={paragraph.slice(0, 40)} className="mt-3 leading-relaxed text-muted-foreground">
                  {paragraph}
                </p>
              ))}
              {section.bullets && (
                <ul className="mt-4 list-disc space-y-2 pl-6 leading-relaxed text-muted-foreground">
                  {section.bullets.map((bullet) => <li key={bullet}>{bullet}</li>)}
                </ul>
              )}
            </section>
          ))}

          <section className="rounded-3xl border border-emerald-700/20 bg-emerald-700/5 p-6">
            <h2 className="text-xl font-bold font-poppins">{guide.example.title}</h2>
            <ul className="mt-3 space-y-2 leading-relaxed text-muted-foreground">
              {guide.example.lines.map((line) => <li key={line}>{line}</li>)}
            </ul>
          </section>

          {sources.length > 0 && (
            <section className="mt-10">
              <h2 className="text-2xl font-bold font-poppins">Official sources to check</h2>
              <p className="mt-3 leading-relaxed text-muted-foreground">
                Rules, limits, and product terms can change. Use these official sources to verify the
                current position before acting on this guide.
              </p>
              <ul className="mt-4 list-disc space-y-2 pl-6 leading-relaxed">
                {sources.map((source) => (
                  <li key={source.href}>
                    <a className="font-medium text-primary hover:underline" href={source.href} target="_blank" rel="noreferrer">
                      {source.label}
                    </a>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section className="mt-10">
            <h2 className="text-2xl font-bold font-poppins">Quick checklist</h2>
            <ul className="mt-4 space-y-2.5">
              {guide.checklist.map((item) => (
                <li key={item} className="flex gap-3 leading-relaxed text-muted-foreground">
                  <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-emerald-700 dark:text-emerald-300" aria-hidden="true" />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </section>

          <section className="mt-10">
            <h2 className="text-2xl font-bold font-poppins">Common questions</h2>
            {guide.faqs.map((faq) => (
              <div key={faq.question} className="mt-5">
                <h3 className="font-semibold">{faq.question}</h3>
                <p className="mt-1.5 leading-relaxed text-muted-foreground">{faq.answer}</p>
              </div>
            ))}
          </section>

          <p className="mt-10 rounded-2xl bg-muted p-4 text-sm leading-relaxed text-muted-foreground">
            This guide is general education from the Xpenzy team, not financial, investment, tax, or legal
            advice. Market investments carry risk, including possible loss of principal. Please consider your
            own situation, or speak to a qualified adviser, before making financial decisions.
          </p>
        </article>

        <aside className="space-y-5 lg:sticky lg:top-32 lg:self-start">
          <div className="rounded-3xl border border-border bg-card p-6 shadow-sm">
            <BookOpen className="h-7 w-7 text-emerald-700 dark:text-emerald-300" aria-hidden="true" />
            <h2 className="mt-3 font-bold font-poppins">More money guides</h2>
            <ul className="mt-3 space-y-3 text-sm">
              {related.map((item) => (
                <li key={item.slug}>
                  <Link className="font-medium leading-snug hover:text-primary" to={`/guides/${item.slug}`}>
                    {item.title}
                  </Link>
                </li>
              ))}
            </ul>
            <Link className="mt-4 inline-flex items-center gap-1 text-sm font-semibold text-primary" to="/guides">
              All guides <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
          <div className="rounded-3xl bg-gradient-to-br from-emerald-950 to-emerald-800 p-6 text-white">
            <PiggyBank className="h-7 w-7 text-emerald-200" aria-hidden="true" />
            <h2 className="mt-3 font-bold font-poppins">Put this into practice</h2>
            <p className="mt-2 text-sm leading-relaxed text-emerald-50/90">
              Track it free in Xpenzy — budgets, goals, bills, and your safe amount per day, with no bank linking.
            </p>
            <Button asChild className="mt-4 min-h-11 bg-white font-bold text-emerald-900 hover:bg-emerald-50">
              <Link to="/auth?mode=signup">Start free</Link>
            </Button>
          </div>
        </aside>
      </div>
    </Shell>
  );
};

export const AboutPage = () => {
  usePageMeta(
    'About Xpenzy — personal finance manager for India',
    'What Xpenzy is, who it is for, how it handles your finance data, and the principles behind its budgets, savings, investments, and AI assistant.',
  );
  const principles = [
    {
      icon: Wallet,
      title: 'Real balance first',
      text: 'Xpenzy starts from your actual accounts — bank, home cash, and wallet — with opening balances. Income adds, expenses deduct, and the money left is always your real money, never an estimate.',
    },
    {
      icon: ShieldCheck,
      title: 'No bank linking, no passwords',
      text: 'You never share bank passwords, PINs, or one-time codes. Entries are added by you, by voice or text with the AI assistant, or by forwarding bank emails for your approval.',
    },
    {
      icon: PiggyBank,
      title: 'Savings without double-counting',
      text: 'Money set aside for a goal still sits inside your accounts. Xpenzy shows your free balance as accounts minus goals, so the same rupee is never counted twice.',
    },
    {
      icon: Sparkles,
      title: 'Help in your language',
      text: 'The AI assistant works in English, Hindi, Tamil, and Telugu, including Tanglish and Hinglish, so an expense can be added by voice while walking or driving — with full details read back before you confirm.',
    },
  ];
  return (
    <Shell
      eyebrow="About Xpenzy"
      title="Your money, organised — simply"
      intro="Xpenzy is a personal finance manager made for India. It helps households track expenses and income, plan monthly budgets, build savings goals, follow investments, and never miss a bill — in one clean app that works on phone and Windows."
    >
      <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_320px]">
        <article className="min-w-0 space-y-10">
          <section>
            <h2 className="text-2xl font-bold font-poppins">Why Xpenzy exists</h2>
            <p className="mt-3 leading-relaxed text-muted-foreground">
              Many finance apps are built around bank linking, credit scores, or selling loans. Most households
              need something simpler: know how much money is really left, what it is already promised to, and
              how much is safe to spend today. Xpenzy was built around those three questions, using the way
              Indian households actually handle money — salary credits, UPI payments, cash at home, yearly
              insurance premiums, SIPs, gold, recurring deposits, and money lent to or borrowed from people
              they trust.
            </p>
            <p className="mt-3 leading-relaxed text-muted-foreground">
              Every feature follows the same rule: numbers must agree everywhere. The balance on Home, the
              budget left, the report total, and the safe-per-day amount all come from the same records, so
              the app never tells two different stories about the same money.
            </p>
          </section>
          <section>
            <h2 className="text-2xl font-bold font-poppins">What you can do in Xpenzy</h2>
            <ul className="mt-4 list-disc space-y-2 pl-6 leading-relaxed text-muted-foreground">
              <li>Track expenses and income across bank, cash, and wallet accounts, online or offline.</li>
              <li>Plan weekly, monthly, and yearly budgets and see a safe-to-spend amount per day.</li>
              <li>Set savings goals and see exactly where the saved money is kept.</li>
              <li>Follow mutual funds, equity and ETF holdings, recurring deposits, gold in grams, silver, FDs, and property.</li>
              <li>Schedule recurring bills, SIPs, and reminders with calendar alerts.</li>
              <li>Track money lent and borrowed, including partial repayments and return dates.</li>
              <li>Read category, account, and payment-mode reports, with PDF and CSV export.</li>
              <li>Back up your data, restore it anytime, and keep a copy in Google Drive.</li>
            </ul>
          </section>
          <section>
            <h2 className="text-2xl font-bold font-poppins">How Xpenzy earns</h2>
            <p className="mt-3 leading-relaxed text-muted-foreground">
              Xpenzy has a free plan with every feature and sensible limits. Standard and Premium plans raise
              those limits and remove ads, for a flat price with manual renewal — no autopay, and your data
              stays untouched if a plan expires. The free plan may show clearly labelled sponsored offers.
              We do not sell your personal information or finance data, and the admin panel is designed to
              show account details such as email and plan, not your finance entries.
            </p>
          </section>
          <section>
            <h2 className="text-2xl font-bold font-poppins">Who runs Xpenzy</h2>
            <p className="mt-3 leading-relaxed text-muted-foreground">
              Xpenzy is operated by the {GUIDE_AUTHOR} in India. The team builds and supports the app at
              xpenzy.in and publishes these guides under the Xpenzy name. For account help, payment questions,
              privacy requests, corrections to a guide, or feedback, contact us at{' '}
              <a className="font-medium text-primary hover:underline" href="mailto:support@xpenzy.in">
                support@xpenzy.in
              </a>{' '}
              or through the <Link className="font-medium text-primary hover:underline" to="/contact">contact page</Link>.
              We will never ask for your password, bank PIN, card number, or a one-time code.
            </p>
          </section>
          <section>
            <h2 className="text-2xl font-bold font-poppins">How we write and review guides</h2>
            <p className="mt-3 leading-relaxed text-muted-foreground">
              Guides are written by the {GUIDE_AUTHOR} in plain language, using everyday Indian household
              examples in rupees. We show the calculation behind each example, separate facts from opinions,
              and link to official regulator or industry sources where a guide covers regulated products such
              as mutual funds, bank deposits, credit cards, or recurring payments. Each guide shows its last
              updated date. If you spot an error or an out-of-date rule, email support@xpenzy.in and we will
              review and correct it.
            </p>
            <p className="mt-3 leading-relaxed text-muted-foreground">
              Our guides are general education only. They are not financial, investment, tax, or legal advice,
              they do not recommend any specific product, and market investments carry risk, including possible
              loss of principal. Sponsored offers inside the app, when shown, are labelled as sponsored and do
              not decide what our guides say.
            </p>
          </section>
          <section>
            <h2 className="text-2xl font-bold font-poppins">Our guides</h2>
            <p className="mt-3 leading-relaxed text-muted-foreground">
              The <Link className="font-medium text-primary hover:underline" to="/guides">Xpenzy money guides</Link> are
              free, plain-language articles on budgeting, saving, and investing basics for Indian households.
              They are general education, not financial advice, and they are written to be useful whether or
              not you use the app.
            </p>
          </section>
        </article>
        <aside className="space-y-5">
          {principles.map((item) => (
            <div key={item.title} className="rounded-3xl border border-border bg-card p-6 shadow-sm">
              <item.icon className="h-7 w-7 text-emerald-700 dark:text-emerald-300" aria-hidden="true" />
              <h2 className="mt-3 font-bold font-poppins">{item.title}</h2>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{item.text}</p>
            </div>
          ))}
        </aside>
      </div>
      <StartFreeCard />
    </Shell>
  );
};

export const ContactPage = () => {
  usePageMeta(
    'Contact Xpenzy — support@xpenzy.in',
    'Contact the Xpenzy team for account help, payment and plan questions, privacy requests, or feedback. Email support@xpenzy.in.',
  );
  const topics = [
    {
      title: 'Account and app help',
      text: 'Sign-in trouble, a feature not working, or a question about budgets, savings, investments, or reports. Tell us what you tapped, what you expected, and what happened instead — a screenshot helps.',
    },
    {
      title: 'Payment and plan help',
      text: 'Standard or Premium payment, invoice, plan expiry, or renewal questions. Please include the email address on your Xpenzy account and your transaction reference if you have one.',
    },
    {
      title: 'Privacy requests',
      text: 'Correction or deletion of personal information, or any privacy grievance. Please write from, or include, the email address linked to your account so we can identify your request.',
    },
    {
      title: 'Feedback and ideas',
      text: 'A feature you wish Xpenzy had, a guide topic you want explained, or anything that felt confusing. Real household cases make the app better, so examples are welcome.',
    },
  ];
  return (
    <Shell
      eyebrow="Contact us"
      title="Talk to the Xpenzy team"
      intro="Questions, problems, payment help, or ideas — email is the fastest way to reach us. We read every message sent to support@xpenzy.in."
    >
      <div className="grid gap-5 md:grid-cols-2">
        {topics.map((topic) => (
          <section key={topic.title} className="rounded-3xl border border-border bg-card p-6 shadow-sm">
            <h2 className="text-lg font-bold font-poppins">{topic.title}</h2>
            <p className="mt-2 leading-relaxed text-muted-foreground">{topic.text}</p>
          </section>
        ))}
      </div>

      <section className="mt-8 rounded-3xl bg-gradient-to-br from-emerald-950 to-emerald-800 p-6 text-white sm:p-8">
        <Mail className="h-8 w-8 text-emerald-200" aria-hidden="true" />
        <h2 className="mt-3 text-2xl font-bold font-poppins">support@xpenzy.in</h2>
        <p className="mt-2 max-w-2xl leading-relaxed text-emerald-50/90">
          Write to us any time. Including your account email and a short description of the issue helps us
          reply with a useful answer the first time.
        </p>
        <Button asChild size="lg" className="mt-5 min-h-12 bg-white font-bold text-emerald-900 hover:bg-emerald-50">
          <a href="mailto:support@xpenzy.in">Email Xpenzy support</a>
        </Button>
      </section>

      <section className="mt-8 rounded-3xl border border-amber-600/30 bg-amber-500/10 p-6">
        <h2 className="font-bold font-poppins">Stay safe</h2>
        <p className="mt-2 leading-relaxed text-muted-foreground">
          Xpenzy will never ask for your password, bank PIN, card number, or a one-time code (OTP) by email,
          phone, or message. If anyone asks for these in Xpenzy’s name, do not share them, and please report
          it to support@xpenzy.in.
        </p>
      </section>

      <section className="mt-8">
        <h2 className="text-2xl font-bold font-poppins">Follow Xpenzy</h2>
        <ul className="mt-3 space-y-2 leading-relaxed text-muted-foreground">
          <li>
            Instagram:{' '}
            <a className="font-medium text-primary hover:underline" href="https://www.instagram.com/xpenzy.in/" target="_blank" rel="noreferrer">
              @xpenzy.in
            </a>
          </li>
          <li>
            YouTube:{' '}
            <a className="font-medium text-primary hover:underline" href="https://www.youtube.com/@xpenzyin" target="_blank" rel="noreferrer">
              @xpenzyin
            </a>
          </li>
        </ul>
        <p className="mt-4 leading-relaxed text-muted-foreground">
          You may also find these pages useful:{' '}
          <Link className="font-medium text-primary hover:underline" to="/about">About Xpenzy</Link>,{' '}
          <Link className="font-medium text-primary hover:underline" to="/guides">Money guides</Link>,{' '}
          <Link className="font-medium text-primary hover:underline" to="/privacy">Privacy Policy</Link>,{' '}
          <Link className="font-medium text-primary hover:underline" to="/terms">Terms &amp; Conditions</Link>, and{' '}
          <Link className="font-medium text-primary hover:underline" to="/refund">Refund &amp; Cancellation</Link>.
        </p>
      </section>
    </Shell>
  );
};
