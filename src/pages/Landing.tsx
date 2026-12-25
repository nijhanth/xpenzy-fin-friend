import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Link, useNavigate } from 'react-router-dom';
import { useEffect, useState } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { FinanceLogo } from '@/components/ui/finance-logo';
import { PlanComparison } from '@/components/subscriptions/PlanComparison';
import { FestivalOfferBanner } from '@/components/subscriptions/FestivalOfferBanner';
import { fetchLiveFestivalOffer, fetchRegularPlanPrices, festivalOfferPrice, formatOfferEndDate, type FestivalOffer } from '@/lib/festivalOffer';
import { usePWAInstall } from '@/hooks/usePWAInstall';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { 
  TrendingUp, 
  PieChart, 
  BarChart3, 
  DollarSign, 
  Smartphone, 
  Zap,
  Target,
  Sparkles,
  ArrowRight,
  CheckCircle,
  Download,
  Newspaper,
  Wallet,
  Repeat,
  HandCoins,
  MailCheck,
  ShieldCheck
} from 'lucide-react';
import financeHero from '@/assets/finance-chart-hero.jpg';
import financeDashboard from '@/assets/finance-dashboard-bg.jpg';

const Landing = () => {
  const navigate = useNavigate();
  const { user, loading } = useAuth();
  const { isInstallable, isInstalled, promptInstall } = usePWAInstall();
  const [showInstallHelp, setShowInstallHelp] = useState(false);
  const [festivalOffer, setFestivalOffer] = useState<FestivalOffer | null>(null);
  const [regularPrices, setRegularPrices] = useState({ standard: 49, premium: 119 });

  // Live festival offer + regular prices, same source as the plan
  // cards and checkout, so hero prices can never go stale.
  useEffect(() => {
    let active = true;
    void Promise.all([fetchLiveFestivalOffer(), fetchRegularPlanPrices()]).then(([offer, prices]) => {
      if (!active) return;
      setFestivalOffer(offer);
      setRegularPrices(prices);
    });
    return () => { active = false; };
  }, []);
  const userAgent = navigator.userAgent;
  const isIOS = /iPad|iPhone|iPod/.test(userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const isAndroid = /Android/i.test(userAgent);
  const isWindows = /Windows/i.test(userAgent);

  // Redirect to app if already authenticated
  useEffect(() => {
    if (!loading && user) {
      navigate('/app');
    }
  }, [user, loading, navigate]);

  const handleInstall = async () => {
    if (isInstalled) return;

    // Chromium browsers expose a native prompt; iOS Safari requires its Share menu.
    if (isInstallable) {
      try {
        await promptInstall();
        return;
      } catch (error) {
        console.error('Unable to open the browser install prompt:', error);
      }
    }
    setShowInstallHelp(true);
  };

  const features = [
    {
      icon: Sparkles,
      title: "Xpenzy AI Assistant",
      description: "Talk or type in English, Hindi, Tamil or Telugu. Say an expense while walking or driving, hear full details, modify by voice, then confirm."
    },
    {
      icon: Wallet,
      title: "Accounts, real balance",
      description: "Bank, home cash and wallet with opening balance. Income adds, expenses deduct — money left is always your real money."
    },
    {
      icon: TrendingUp,
      title: "Budgets that match salary",
      description: "Monthly budgets first, plus weekly and yearly for insurance and annual bills. Safe-to-spend per day, clearly shown."
    },
    {
      icon: PieChart,
      title: "Investments, India rates",
      description: "Mutual funds, Equity/ETF, RD, gold in grams, silver, FD, crypto and property — with Nifty, Sensex and India gold rates."
    },
    {
      icon: Repeat,
      title: "Recurring & reminders",
      description: "Netflix, rent, SIP and bills repeat automatically with calendar reminders, brand icons and due alerts."
    },
    {
      icon: HandCoins,
      title: "Lend & Borrow",
      description: "Gave money to a friend? Track To receive and To pay, partial returns and return-date reminders. Not counted as expense."
    },
    {
      icon: BarChart3,
      title: "Reports that explain",
      description: "Category, account and payment-mode charts with the numbers under them, plus PDF/CSV export."
    },
    {
      icon: MailCheck,
      title: "Email auto-add",
      description: "Forward bank debit/credit emails and approve entries in one tap. No bank password, PIN or OTP ever asked."
    },
    {
      icon: Newspaper,
      title: "Economy News, 15 languages",
      description: "India and your state economy, gold, stock market and petrol prices — headlines in Tamil, Hindi, Telugu, Malayalam and more."
    },
    {
      icon: Target,
      title: "Savings goals",
      description: "Set goals, see where the money is kept, and track progress without double-counting your account balance."
    },
    {
      icon: Smartphone,
      title: "Mobile first, works offline",
      description: "Install on iPhone or Android home screen. Add expenses offline; they sync when internet returns."
    },
    {
      icon: ShieldCheck,
      title: "Backup & privacy",
      description: "Download backup, restore anytime, Google Drive backup. No bank linking. Your finance data is yours."
    }
  ];

  const offerDiscount = festivalOffer ? Number(festivalOffer.discount_percent) : 0;
  const standardNow = offerDiscount > 0 ? festivalOfferPrice(regularPrices.standard, offerDiscount) : regularPrices.standard;
  const premiumNow = offerDiscount > 0 ? festivalOfferPrice(regularPrices.premium, offerDiscount) : regularPrices.premium;
  const stats = [
    { value: "₹0", label: "Free plan" },
    { value: `₹${standardNow}`, label: offerDiscount > 0 ? `Standard offer / month` : "Standard / month" },
    { value: `₹${premiumNow}`, label: offerDiscount > 0 ? `Premium offer / 3 months` : "Premium / 3 months" },
  ];

    return (
    <div className="landing-page min-h-screen bg-background text-foreground">
      {/* Navigation */}
      <nav className="sticky top-0 z-50 pt-[env(safe-area-inset-top)] bg-background border-b border-border">
        <div className="container mx-auto px-4 py-3 sm:px-6 sm:py-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <FinanceLogo className="h-12 w-12 shrink-0 drop-shadow-sm sm:h-14 sm:w-14" />
              <h1 className="text-[28px] font-bold font-poppins tracking-tight sm:text-3xl">
                Xpenzy
              </h1>
            </div>
            <div className="flex items-center gap-1.5 sm:gap-4">
              <a href="#features" className="hidden text-sm font-medium text-muted-foreground hover:text-foreground md:block">
                Features
              </a>
              <a href="#plans" className="hidden text-sm font-medium text-muted-foreground hover:text-foreground sm:block">
                Plans & offers
              </a>
              <Button 
                variant="ghost" 
                onClick={() => navigate('/auth?mode=signin')}
                className="px-2 font-medium sm:px-4"
              >
                Sign In
              </Button>
              <Button 
                onClick={() => navigate('/auth?mode=signup')}
                className="bg-primary px-3 hover:bg-primary/90 font-medium sm:px-4"
              >
                Get Started
              </Button>
            </div>
          </div>
        </div>
      </nav>

      {/* Hero Section */}
      <section className="hero-section relative overflow-hidden">
        <div className="absolute inset-0 bg-gradient-to-br from-background via-background/95 to-primary/5"></div>
        <div className="hero-orb hero-orb-one" aria-hidden="true" />
        <div className="hero-orb hero-orb-two" aria-hidden="true" />
        <div className="container mx-auto px-4 py-12 relative sm:px-6 sm:py-24">
          <div className="grid lg:grid-cols-2 gap-12 items-center">
            <div className="hero-copy space-y-8">
              <Badge variant="secondary" className="w-fit border border-amber-500/30 bg-amber-500/10 text-amber-900 dark:text-amber-200">
                <Zap className="w-4 h-4 mr-2" />
                {festivalOffer
                  ? `${festivalOffer.name} offer · ${offerDiscount}% OFF till ${formatOfferEndDate(festivalOffer.ends_at)}`
                  : 'Personal finance, made simple'}
              </Badge>
              
              <div className="space-y-6">
                <h1 className="text-4xl sm:text-5xl lg:text-6xl font-bold font-poppins leading-tight">
                  A clearer view of your
                  <span className="bg-gradient-to-r from-primary to-accent bg-clip-text text-transparent">
                    {" "}finances
                  </span>
                </h1>
                
                <p className="text-base text-muted-foreground leading-relaxed sm:text-xl">
                  Track spending, plan budgets, and understand where your money goes with one calm, easy-to-use workspace.
                </p>
              </div>

              <div className="flex flex-col sm:flex-row gap-4">
                <Button 
                  size="lg" 
                  onClick={() => navigate('/auth?mode=signup')}
                  className="bg-primary hover:bg-primary/90 text-primary-foreground font-semibold px-8 py-6 text-lg group"
                >
                  Get started — it’s free
                  <ArrowRight className="ml-2 w-5 h-5 group-hover:translate-x-1 transition-transform" />
                </Button>
                <Button
                  size="lg"
                  variant="outline"
                  onClick={handleInstall}
                  disabled={isInstalled}
                  className="font-semibold px-8 py-6 text-lg"
                >
                  {isInstalled ? <CheckCircle className="mr-2 w-5 h-5" /> : <Download className="mr-2 w-5 h-5" />}
                  {isInstalled ? 'Installed' : 'Install App'}
                </Button>
              </div>

              {festivalOffer && (
                <FestivalOfferBanner
                  offer={festivalOffer}
                  regularPrices={regularPrices}
                  onOpenPlans={() => document.getElementById('plans')?.scrollIntoView({ behavior: 'smooth' })}
                />
              )}

              <div className="flex items-center gap-5 pt-2 sm:gap-8 sm:pt-4">
                {stats.map((stat, index) => (
                  <div key={index} className="text-center">
                    <div className="text-2xl font-bold text-primary">{stat.value}</div>
                    <div className="text-sm text-muted-foreground">{stat.label}</div>
                  </div>
                ))}
              </div>
            </div>

            <div className="relative">
              <div className="hero-art relative z-10 [animation:xpenzy-float_5s_ease-in-out_infinite]">
                <img 
                  src={financeHero} 
                  alt="Financial Dashboard Preview" 
                  className="w-full h-auto rounded-2xl shadow-2xl transition-transform duration-700 hover:scale-[1.02]"
                />
              </div>
              <div className="absolute -inset-4 bg-gradient-to-r from-primary/20 to-accent/20 rounded-3xl blur-2xl opacity-50"></div>
            </div>
          </div>
        </div>
      </section>

      <Dialog open={showInstallHelp} onOpenChange={setShowInstallHelp}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Install Xpenzy</DialogTitle>
            <DialogDescription>
              {isIOS
                ? 'Add Xpenzy to your Home Screen from Safari.'
                : isAndroid
                  ? 'Install Xpenzy from your browser menu.'
                  : isWindows
                    ? 'Install Xpenzy as an app from Microsoft Edge or Google Chrome.'
                    : 'Use your browser menu to install Xpenzy on this device.'}
            </DialogDescription>
          </DialogHeader>
          {isIOS ? (
            <ol className="list-decimal space-y-2 pl-5 text-sm text-muted-foreground">
              <li>Open this page in Safari.</li>
              <li>Tap the <strong className="text-foreground">Share</strong> button.</li>
              <li>Choose <strong className="text-foreground">Add to Home Screen</strong>, then tap <strong className="text-foreground">Add</strong>.</li>
            </ol>
          ) : isAndroid ? (
            <ol className="list-decimal space-y-2 pl-5 text-sm text-muted-foreground">
              <li>Open this page in Chrome.</li>
              <li>Tap the <strong className="text-foreground">⋮</strong> menu.</li>
              <li>Choose <strong className="text-foreground">Install app</strong> or <strong className="text-foreground">Add to Home screen</strong>, then confirm.</li>
            </ol>
          ) : isWindows ? (
            <ol className="list-decimal space-y-2 pl-5 text-sm text-muted-foreground">
              <li>Open this page in Microsoft Edge or Google Chrome.</li>
              <li>Select the <strong className="text-foreground">Install</strong> icon in the address bar, or open the browser menu.</li>
              <li>Choose <strong className="text-foreground">Install Xpenzy</strong> and confirm.</li>
            </ol>
          ) : (
            <p className="text-sm text-muted-foreground">
              Open your browser menu and choose <strong className="text-foreground">Install app</strong> or <strong className="text-foreground">Add to Home Screen</strong>.
            </p>
          )}
        </DialogContent>
      </Dialog>

      {/* Features Section */}
      <section id="features" className="py-24 bg-card/30">
        <div className="container mx-auto px-6">
          <div className="text-center mb-16">
            <Badge variant="secondary" className="mb-4">
              Features
            </Badge>
            <h2 className="text-4xl font-bold font-poppins mb-4">
              Everything in one app
            </h2>
            <p className="text-xl text-muted-foreground max-w-2xl mx-auto">
              Expenses, income, accounts, budgets, savings, investments, recurring, Lend & Borrow, calendar, reminders, reports, Drive backup, email auto-add and AI — included from the Free plan.
            </p>
          </div>

          <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-8">
            {features.map((feature, index) => (
              <Card key={index} style={{ animationDelay: `${index * 90}ms` }} className={`feature-card bg-card border-border hover:shadow-xl hover:-translate-y-1 transition-all duration-300 group`}>
                <CardContent className="p-8">
                  <div className="mb-6">
                    <div className="w-14 h-14 bg-primary/10 rounded-xl flex items-center justify-center group-hover:scale-110 transition-transform">
                      <feature.icon className="w-7 h-7 text-primary" />
                    </div>
                  </div>
                  <h3 className="text-xl font-semibold mb-4 font-poppins">{feature.title}</h3>
                  <p className="text-muted-foreground leading-relaxed">{feature.description}</p>
                </CardContent>
              </Card>
            ))}
          </div>
        </div>
      </section>

      <section className="relative overflow-hidden py-14 sm:py-24">
        <div className="container relative mx-auto px-4 sm:px-6">
          <div className="mb-10 text-center">
            <Badge variant="secondary" className="mb-4">Dashboard</Badge>
            <h2 className="mb-3 text-3xl font-bold font-poppins sm:text-4xl">Your money, one clear screen</h2>
            <p className="mx-auto max-w-2xl text-base text-muted-foreground sm:text-xl">Income, expenses, savings, investments and budget remaining — without bank linking.</p>
          </div>
          <div className="mx-auto w-full max-w-sm rounded-[36px] border border-border bg-card p-3 shadow-2xl [animation:xpenzy-float_6s_ease-in-out_infinite]">
            <div className="rounded-[28px] bg-gradient-to-br from-[#0f2a23] via-[#18352e] to-[#214b40] p-5 text-white">
              <p className="text-xs uppercase tracking-wider text-white/60">Left this month</p>
              <p className="mt-1 text-4xl font-extrabold tabular-nums">₹6,068</p>
              <div className="mt-4 grid grid-cols-3 gap-2 text-center text-xs">
                <div className="rounded-2xl bg-white/10 p-2.5">Income<p className="mt-0.5 text-sm font-bold">₹37,000</p></div>
                <div className="rounded-2xl bg-white/10 p-2.5">Expenses<p className="mt-0.5 text-sm font-bold">₹24,932</p></div>
                <div className="rounded-2xl bg-white/10 p-2.5">Saved<p className="mt-0.5 text-sm font-bold">₹6,000</p></div>
              </div>
              <p className="mt-4 text-xs text-white/70">Monthly budget ₹38,000 · 84% used</p>
              <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-white/15"><div className="h-full w-[84%] rounded-full bg-amber-300" /></div>
            </div>
            <div className="space-y-2 p-2 pt-3 text-sm">
              {[['Groceries','UPI · ICICI','−₹93'],['Salary','Bank transfer','+₹37,000'],['Digi Gold','Investment','₹1,000 / ₹1,000']].map(([a,b,c])=>(
                <div key={a} className="flex items-center justify-between rounded-2xl bg-muted/50 px-4 py-3">
                  <div><p className="font-semibold">{a}</p><p className="text-xs text-muted-foreground">{b}</p></div>
                  <p className="font-bold tabular-nums">{c}</p>
                </div>))}
            </div>
          </div>
          <p className="mt-4 text-center text-xs text-muted-foreground">Example screen with sample amounts.</p>
        </div>
      </section>

      <section className="relative overflow-hidden bg-gradient-to-b from-emerald-500/[0.06] via-background to-amber-500/[0.06]">
        <div className="container mx-auto px-4 sm:px-6">
          <PlanComparison onGetStarted={() => navigate('/auth?mode=signup')} />
          <p className="mx-auto -mt-4 max-w-2xl pb-12 text-center text-sm text-muted-foreground sm:pb-16">
            Pay once by UPI, card or netbanking inside the app. No autopay, manual renewal only.
            If a plan ends, your data stays safe and only paid limits return to Free.
          </p>
        </div>
      </section>

      <section className="py-14 sm:py-20">
        <div className="container mx-auto max-w-3xl px-4 sm:px-6">
          <h2 className="mb-8 text-center text-3xl font-bold font-poppins">Questions</h2>
          <div className="space-y-3">
            {[
              ['Is Xpenzy free?', 'Yes. Start on the Free plan, no payment details required. Standard and Premium are open inside the app when you want higher limits and no ads — one payment, no autopay.'],
              ['How does the festival offer work?', 'When a festival offer is live, the discounted price shows on the plan cards above and is applied automatically at checkout. Renewal is at the regular price.'],
              ['Do I need to link my bank account?', 'No. You add entries yourself or by AI voice/chat. No bank password, PIN or OTP is ever asked.'],
              ['Does it work offline?', 'Yes. Installed app opens offline, shows saved data, and queues new expenses/income to sync later.'],
              ['Which languages does AI voice support?', 'English, Hindi, Tamil and Telugu, including Tanglish and Hinglish speech.'],
              ['Can I take my data out?', 'Yes. Download a full backup from Settings and restore it later.'],
            ].map(([q,a])=>(
              <div key={q} className="rounded-2xl border border-border bg-card p-5">
                <h3 className="font-semibold">{q}</h3><p className="mt-1 text-sm text-muted-foreground">{a}</p>
              </div>))}
          </div>
        </div>
      </section>

      {/* CTA Section */}
      <section className="py-24 bg-gradient-to-r from-primary/10 via-accent/10 to-primary/10">
        <div className="container mx-auto px-6 text-center">
          <div className="max-w-3xl mx-auto space-y-8">
            <h2 className="text-4xl lg:text-5xl font-bold font-poppins">
              Ready to Transform Your Finances?
            </h2>
            <p className="text-xl text-muted-foreground">
              Start with the Free plan. No payment details are required.
            </p>
            
            <div className="flex flex-col sm:flex-row gap-4 justify-center">
              <Button 
                size="lg" 
                onClick={() => navigate('/auth?mode=signup')}
                className="bg-primary hover:bg-primary/90 text-primary-foreground font-semibold px-12 py-6 text-lg group"
              >
                Get Started Free
                <ArrowRight className="ml-2 w-5 h-5 group-hover:translate-x-1 transition-transform" />
              </Button>
            </div>

            <div className="flex items-center justify-center gap-6 pt-8">
              <div className="flex items-center gap-2 text-sm text-muted-foreground">
                <CheckCircle className="w-4 h-4 text-primary" />
                No credit card required
              </div>
              <div className="flex items-center gap-2 text-sm text-muted-foreground">
                <CheckCircle className="w-4 h-4 text-primary" />
                No autopay
              </div>
              <div className="flex items-center gap-2 text-sm text-muted-foreground">
                <CheckCircle className="w-4 h-4 text-primary" />
                Made for India
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Footer */}
      <footer className="bg-card border-t border-border pb-28 pt-16 sm:pb-16">
        <div className="container mx-auto px-6">
          <div className="grid md:grid-cols-4 gap-8">
            <div className="space-y-4">
              <div className="flex items-center gap-3">
                <FinanceLogo className="h-11 w-11 shrink-0" />
                <h3 className="text-xl font-bold font-poppins">Xpenzy</h3>
              </div>
              <p className="text-muted-foreground">
                Empowering individuals and businesses to make smarter financial decisions through intelligent technology.
              </p>
            </div>

            <div>
              <h4 className="font-semibold mb-4">Product</h4>
              <ul className="space-y-2 text-muted-foreground">
                <li><a href="#features" className="hover:text-foreground transition-colors">Features</a></li>
                <li><a href="#plans" className="hover:text-foreground transition-colors">Plans & pricing</a></li>
                <li><Link to="/auth?mode=signup" className="hover:text-foreground transition-colors">Get started free</Link></li>
                <li><Link to="/auth?mode=signin" className="hover:text-foreground transition-colors">Sign in</Link></li>
              </ul>
            </div>

            <div>
              <h4 className="font-semibold mb-4">Legal</h4>
              <ul className="space-y-2 text-muted-foreground">
                <li><Link to="/privacy" className="hover:text-foreground transition-colors">Privacy Policy</Link></li>
                <li><Link to="/terms" className="hover:text-foreground transition-colors">Terms & Conditions</Link></li>
                <li><Link to="/refund" className="hover:text-foreground transition-colors">Refund & Cancellation</Link></li>
              </ul>
            </div>

            <div>
              <h4 className="font-semibold mb-4">Support</h4>
              <ul className="space-y-2 text-muted-foreground">
                <li>
                  <a href="mailto:support@xpenzy.in" className="hover:text-foreground transition-colors">support@xpenzy.in</a>
                </li>
                <li><Link to="/privacy" className="hover:text-foreground transition-colors">Privacy questions</Link></li>
                <li><Link to="/refund" className="hover:text-foreground transition-colors">Payment & expiry help</Link></li>
              </ul>
            </div>
          </div>

          <div className="border-t border-border mt-12 pt-8 text-center text-muted-foreground">
            <p>&copy; 2027 Xpenzy. All rights reserved. · Version 1.0</p>
          </div>
        </div>
      </footer>

      {/* Sticky mobile Start Free bar */}
      <div className="fixed inset-x-0 bottom-0 z-50 border-t border-border bg-background/95 px-4 pt-3 backdrop-blur-lg [padding-bottom:calc(env(safe-area-inset-bottom)+12px)] sm:hidden">
        <div className="mx-auto flex max-w-md items-center gap-3">
          <Button variant="ghost" onClick={() => navigate('/auth?mode=signin')} className="shrink-0 font-semibold">
            Sign In
          </Button>
          <Button onClick={() => navigate('/auth?mode=signup')} className="h-12 flex-1 bg-primary text-base font-bold hover:bg-primary/90">
            Start Free — no card needed
            <ArrowRight className="ml-2 h-5 w-5" />
          </Button>
        </div>
      </div>
    </div>
  );
};

export default Landing;
