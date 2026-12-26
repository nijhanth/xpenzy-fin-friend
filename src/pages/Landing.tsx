import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Link, useNavigate } from 'react-router-dom';
import { useEffect, useState } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { FinanceLogo } from '@/components/ui/finance-logo';
import { PlanComparison } from '@/components/subscriptions/PlanComparison';
import { LandingReviews } from '@/components/reviews/LandingReviews';
import { fetchLiveFestivalOffer, fetchRegularPlanPrices, festivalOfferPrice, formatOfferEndDate, type FestivalOffer } from '@/lib/festivalOffer';
import { usePWAInstall } from '@/hooks/usePWAInstall';
import { trackVisit, captureLead } from '@/lib/visitorSource';
import { Input } from '@/components/ui/input';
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
  ShieldCheck,
  Instagram,
  Youtube,
  Sparkle
} from 'lucide-react';

const Landing = () => {
  const navigate = useNavigate();
  const { user, loading } = useAuth();
  const { isInstallable, isInstalled, promptInstall } = usePWAInstall();
  const [showInstallHelp, setShowInstallHelp] = useState(false);
  const [festivalOffer, setFestivalOffer] = useState<FestivalOffer | null>(null);
  const [regularPrices, setRegularPrices] = useState({ standard: 49, premium: 119 });
  const [leadEmail,setLeadEmail]=useState('');const [leadConsent,setLeadConsent]=useState(false);const [leadDone,setLeadDone]=useState(false);const [leadErr,setLeadErr]=useState('');
  useEffect(()=>{void trackVisit();},[]);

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
      description: "Just type or talk. Say an expense while walking or driving, hear full details, modify by voice, then confirm."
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
  const socials = [
    { label: 'Instagram', href: 'https://www.instagram.com/xpenzy.in/', icon: Instagram },
    { label: 'YouTube', href: 'https://www.youtube.com/@xpenzyin', icon: Youtube },
  ];
  const [showStickyBar, setShowStickyBar] = useState(false);
  useEffect(() => {
    const onScroll = () => setShowStickyBar(window.scrollY > 720);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);
  const stats = [
    { value: "₹0", label: "Free plan" },
    { value: `₹${standardNow}`, label: offerDiscount > 0 ? `Standard offer / month` : "Standard / month" },
    { value: `₹${premiumNow}`, label: offerDiscount > 0 ? `Premium offer / 3 months` : "Premium / 3 months" },
  ];

    return (
    <div className="landing-page min-h-screen overflow-x-clip bg-background text-foreground">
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
                  Your money,
                  <span className="bg-gradient-to-r from-emerald-600 via-amber-500 to-emerald-500 bg-clip-text text-transparent">
                    {" "}organised
                  </span>
                </h1>
                
                <p className="text-base text-muted-foreground leading-relaxed sm:text-xl">
                  Expenses, budgets, savings, investments, bills & AI — one simple app. Real account balance, Safe per day, no bank linking.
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

              <div className="flex flex-wrap gap-2">
                {['No bank linking','No card needed','Works offline','Data stays safe'].map((x)=>(
                  <span key={x} className="inline-flex items-center gap-1.5 rounded-full border border-white/40 bg-white/50 px-3 py-1.5 text-xs font-semibold shadow-sm backdrop-blur dark:border-white/10 dark:bg-white/10">
                    <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" aria-hidden />{x}
                  </span>
                ))}
              </div>
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold text-muted-foreground">Follow Xpenzy</span>
                {socials.map((s)=>(
                  <a key={s.label} href={s.href} target="_blank" rel="noreferrer" aria-label={`Xpenzy on ${s.label}`} className="flex h-10 w-10 items-center justify-center rounded-full border border-border bg-card shadow-sm transition hover:-translate-y-0.5 hover:shadow">
                    <s.icon className="h-5 w-5 text-emerald-700 dark:text-emerald-300" aria-hidden />
                  </a>
                ))}
              </div>

              <div className="flex flex-wrap items-start gap-x-5 gap-y-3 pt-2 sm:gap-8 sm:pt-4">
                {stats.map((stat, index) => (
                  <div key={index} className="text-center">
                    <div className="text-2xl font-bold text-primary">{stat.value}</div>
                    <div className="max-w-[110px] break-words text-xs leading-snug text-muted-foreground sm:max-w-none sm:text-sm">{stat.label}</div>
                  </div>
                ))}
              </div>
            </div>

            <div className="relative mx-auto w-full max-w-[360px]">
              <div className="absolute -inset-6 rounded-[48px] bg-gradient-to-br from-emerald-500/30 via-amber-400/25 to-emerald-600/20 blur-2xl" aria-hidden />
              <div className="relative rounded-[38px] border border-white/30 bg-[#07130f] p-3 shadow-2xl [animation:xpenzy-float_6s_ease-in-out_infinite]">
                <div className="overflow-hidden rounded-[30px] bg-gradient-to-b from-[#0a1f18] to-[#07130f] p-4 text-white">
                  <div className="mb-4 flex items-center justify-between">
                    <div className="flex items-center gap-2"><FinanceLogo className="h-9 w-9" /><div><p className="text-[10px] font-semibold uppercase tracking-wider text-white/50">Good afternoon</p><p className="text-sm font-bold">Your money today</p></div></div>
                    <span className="rounded-full bg-amber-300/15 px-2.5 py-1 text-[10px] font-bold text-amber-200">LIVE</span>
                  </div>
                  {/* Actual cash left — real Home card */}
                  <div className="rounded-3xl bg-gradient-to-br from-emerald-500 to-emerald-700 p-4 shadow-lg">
                    <div className="flex items-start justify-between">
                      <div><p className="text-xs font-semibold text-white/80">Actual cash left</p><p className="mt-1 text-3xl font-extrabold tabular-nums">₹12,208</p></div>
                      <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-white/20"><Wallet className="h-6 w-6" aria-hidden /></span>
                    </div>
                    <p className="mt-2 text-xs font-medium text-white/85">Accounts ₹36,208 − goals ₹24,000</p>
                  </div>
                  {/* Monthly budget — real Home card */}
                  <div className="mt-3 flex items-center gap-4 rounded-3xl bg-white/[0.08] p-4 ring-1 ring-white/10">
                    <div className="relative h-20 w-20 shrink-0">
                      <svg viewBox="0 0 80 80" className="h-20 w-20 -rotate-90"><circle cx="40" cy="40" r="34" fill="none" stroke="rgba(255,255,255,.15)" strokeWidth="8"/><circle cx="40" cy="40" r="34" fill="none" stroke="#fbbf24" strokeWidth="8" strokeLinecap="round" strokeDasharray="213.6" strokeDashoffset="64.1"/></svg>
                      <span className="absolute inset-0 flex items-center justify-center text-sm font-extrabold">70%</span>
                    </div>
                    <div className="min-w-0 text-sm">
                      <p className="font-bold">Monthly budget</p>
                      <p className="mt-1 text-white/75">Cash left <span className="font-bold text-white">₹12,208</span></p>
                      <p className="text-white/75">Safe <span className="font-bold text-amber-300">₹1,743/day</span></p>
                      <p className="text-xs text-white/55">7 days left</p>
                    </div>
                  </div>
                  <div className="mt-3 flex items-center justify-between rounded-full bg-gradient-to-r from-amber-300 to-amber-400 px-4 py-3 font-bold text-emerald-950 shadow">
                    <span className="inline-flex items-center gap-2"><Sparkles className="h-5 w-5" aria-hidden />Ask AI</span>
                    <span className="text-xs font-semibold">“Spent ₹100 on dinner”</span>
                  </div>
                  <p className="mt-3 text-center text-[10px] text-white/45">Example screen with sample amounts</p>
                </div>
              </div>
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

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 lg:gap-5">
            {features.map((feature, index) => (
              <Card key={index} style={{ animationDelay: `${index * 90}ms` }} className={`feature-card overflow-hidden border-emerald-600/10 bg-gradient-to-br from-card to-emerald-500/[0.05] shadow-sm hover:shadow-xl hover:-translate-y-1 transition-all duration-300 group ${index===0?'sm:col-span-2 lg:col-span-2 bg-gradient-to-br from-[#18352e] to-[#214b40] text-white':''} ${index===3?'lg:row-span-1':''}`}>
                <CardContent className="p-6 sm:p-7">
                  <div className="mb-6">
                    <div className="w-14 h-14 bg-primary/10 rounded-xl flex items-center justify-center group-hover:scale-110 transition-transform">
                      <feature.icon className="w-7 h-7 text-primary" />
                    </div>
                  </div>
                  <h3 className="text-xl font-semibold mb-4 font-poppins">{feature.title}</h3>
                  <p className={`leading-relaxed ${index===0?'text-white/80':'text-muted-foreground'}`}>{feature.description}</p>
                </CardContent>
              </Card>
            ))}
          </div>
        </div>
      </section>

      <section className="relative overflow-hidden bg-gradient-to-b from-emerald-500/[0.06] via-background to-amber-500/[0.06]">
        <div className="container mx-auto px-4 sm:px-6">
          <PlanComparison onGetStarted={() => navigate('/auth?mode=signup')} />
          <div className="mx-auto mb-12 max-w-xl rounded-3xl border border-emerald-200 bg-card p-5 text-center shadow-sm">
            <h3 className="font-bold">Get offer reminder</h3><p className="mt-1 text-sm text-muted-foreground">Offer ending soon? We email you once. No spam.</p>
            {leadDone?<p className="mt-3 font-semibold text-emerald-700">Done ✅ Reminder set for {leadEmail}</p>:<>
            <div className="mt-3 flex gap-2"><Input type="email" placeholder="Your email" value={leadEmail} onChange={e=>setLeadEmail(e.target.value)} aria-label="Email for offer reminder"/><Button onClick={async()=>{setLeadErr('');if(!leadConsent){setLeadErr('Tick consent first');return;}try{await captureLead(leadEmail,'offer_reminder',true);setLeadDone(true);}catch{setLeadErr('Enter valid email');}}}>Remind me</Button></div>
            <label className="mt-3 flex items-center justify-center gap-2 text-xs text-muted-foreground"><input type="checkbox" checked={leadConsent} onChange={e=>setLeadConsent(e.target.checked)}/>Email me offer reminders. No spam.</label>
            {leadErr&&<p className="mt-2 text-xs text-red-600">{leadErr}</p>}</>}
          </div>
          <p className="mx-auto -mt-4 max-w-2xl pb-12 text-center text-sm text-muted-foreground sm:pb-16">
            Pay once by UPI, card or netbanking inside the app. No autopay, manual renewal only.
            If a plan ends, your data stays safe and only paid limits return to Free.
          </p>
        </div>
      </section>

      <LandingReviews />

      <section className="py-14 sm:py-20">
        <div className="container mx-auto max-w-3xl px-4 sm:px-6">
          <h2 className="mb-8 text-center text-3xl font-bold font-poppins">Questions</h2>
          <div className="space-y-3">
            {[
              ['Is Xpenzy free?', 'Yes. Start on the Free plan, no payment details required. Standard and Premium are open inside the app when you want higher limits and no ads — one payment, no autopay.'],
              ['How does the festival offer work?', 'When a festival offer is live, the discounted price shows on the plan cards above and is applied automatically at checkout — existing users also get live offers on renewal. Without a live offer, renewal is at the regular price.'],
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
                Data safe after expiry
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Footer */}
      <footer className="bg-card border-t border-border pb-28 pt-16 sm:pb-16">
        <div className="container mx-auto px-6">
          <div className="grid gap-8 sm:grid-cols-2 lg:grid-cols-5">
            <div className="space-y-4">
              <div className="flex items-center gap-3">
                <FinanceLogo className="h-11 w-11 shrink-0" />
                <h3 className="text-xl font-bold font-poppins">Xpenzy</h3>
              </div>
              <p className="text-muted-foreground">Your money, organised — expenses, budgets, savings, investments, bills & AI in one simple app.</p>
              <div className="flex gap-2">
                {socials.map((s)=>(
                  <a key={s.label} href={s.href} target="_blank" rel="noreferrer" aria-label={`Xpenzy on ${s.label}`} className="flex h-10 w-10 items-center justify-center rounded-full border border-border bg-background shadow-sm transition hover:-translate-y-0.5">
                    <s.icon className="h-5 w-5 text-emerald-700 dark:text-emerald-300" aria-hidden />
                  </a>
                ))}
              </div>
            </div>

            <div>
              <h4 className="font-semibold mb-4">Product</h4>
              <ul className="space-y-2 text-muted-foreground">
                <li><a href="#features" className="hover:text-foreground transition-colors">Features</a></li>
                <li><a href="#plans" className="hover:text-foreground transition-colors">Plans & pricing</a></li>
                <li><a href="#reviews" className="hover:text-foreground transition-colors">User reviews</a></li>
                <li><Link to="/auth?mode=signup" className="hover:text-foreground transition-colors">Get started free</Link></li>
                <li><Link to="/auth?mode=signin" className="hover:text-foreground transition-colors">Sign in</Link></li>
                <li><Link to="/about" className="hover:text-foreground transition-colors">About Xpenzy</Link></li>
              </ul>
            </div>

            <div>
              <h4 className="font-semibold mb-4">Money guides</h4>
              <ul className="space-y-2 text-muted-foreground">
                <li><Link to="/guides/monthly-budget-india" className="hover:text-foreground transition-colors">Monthly budget</Link></li>
                <li><Link to="/guides/track-expenses" className="hover:text-foreground transition-colors">Track expenses</Link></li>
                <li><Link to="/guides/sip-investing-basics" className="hover:text-foreground transition-colors">SIP basics</Link></li>
                <li><Link to="/guides/emergency-fund" className="hover:text-foreground transition-colors">Emergency fund</Link></li>
                <li><Link to="/guides" className="hover:text-foreground transition-colors">All guides</Link></li>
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
                <li><Link to="/contact" className="hover:text-foreground transition-colors">Contact us</Link></li>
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
      <div aria-hidden={!showStickyBar} className={`fixed inset-x-0 bottom-0 z-50 border-t border-border bg-background/95 px-4 pt-3 backdrop-blur-lg transition-transform duration-300 [padding-bottom:calc(env(safe-area-inset-bottom)+12px)] sm:hidden ${showStickyBar ? "translate-y-0" : "pointer-events-none translate-y-full"}`}>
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
