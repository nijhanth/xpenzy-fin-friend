import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, ExternalLink, Loader2, Newspaper, RefreshCw } from 'lucide-react';
import { supabase, SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL } from '@/integrations/supabase/client';
import { cn } from '@/lib/utils';

type Tab = 'top' | 'india' | 'state' | 'gold' | 'stock' | 'petrol';
type Story = {
  headline: string;
  summary?: string;
  sourceTitle?: string;
  sourceUrl?: string;
  publisherUrl?: string;
  publishedAt?: string | null;
};
type Rates = {
  sensex: { value: number; changePercent: number | null };
  nifty: { value: number; changePercent: number | null };
  gold: { perGram22k: number; perGram24k: number; changePercent: number | null };
  silver: { perGram: number; changePercent: number | null };
  usdInr?: number;
  asOf: string;
};

const STATES = [
  'Andhra Pradesh', 'Arunachal Pradesh', 'Assam', 'Bihar', 'Chhattisgarh', 'Goa', 'Gujarat',
  'Haryana', 'Himachal Pradesh', 'Jharkhand', 'Karnataka', 'Kerala', 'Madhya Pradesh',
  'Maharashtra', 'Manipur', 'Meghalaya', 'Mizoram', 'Nagaland', 'Odisha', 'Punjab',
  'Rajasthan', 'Sikkim', 'Tamil Nadu', 'Telangana', 'Tripura', 'Uttar Pradesh',
  'Uttarakhand', 'West Bengal', 'Andaman and Nicobar Islands', 'Chandigarh',
  'Dadra and Nagar Haveli and Daman and Diu', 'Delhi', 'Jammu and Kashmir', 'Ladakh',
  'Lakshadweep', 'Puducherry',
];

const TABS: Array<{ id: Tab; label: string }> = [
  { id: 'top', label: 'Top' },
  { id: 'india', label: 'India' },
  { id: 'state', label: 'State' },
  { id: 'gold', label: 'Gold' },
  { id: 'stock', label: 'Stock' },
  { id: 'petrol', label: 'Petrol' },
];

const PETROL_BRANDS = [
  { name: 'IndianOil', short: 'IO', className: 'bg-orange-500 text-white' },
  { name: 'HP Petrol', short: 'HP', className: 'bg-blue-600 text-white' },
  { name: 'Bharat Petroleum', short: 'BP', className: 'bg-green-600 text-white' },
  { name: 'Shell', short: 'S', className: 'bg-yellow-400 text-black' },
  { name: 'Nayara', short: 'N', className: 'bg-violet-600 text-white' },
];

const inr = (value: number, digits = 0) =>
  value.toLocaleString('en-IN', { minimumFractionDigits: digits, maximumFractionDigits: digits });

const cleanHeadline = (headline: string) => headline.replace(/\s+-\s+[^-]{2,60}$/, '').trim();

const timeAgo = (iso?: string | null) => {
  if (!iso) return '';
  const mins = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  if (mins < 60) return `${Math.max(1, mins)}m ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.round(hours / 24)}d ago`;
};

const isCrisis = (text: string) =>
  /(crisis|crash|fall|falls|drop|plunge|inflation|rate hike|raise rates|recession|default|war|shock|slump|layoff|unemployment)/i.test(text);

const meaningFor = (story: Story, tab: Tab, state: string) => {
  const text = story.headline.toLowerCase();
  if (/(rbi|repo|interest rate|rate hike|raise rates)/.test(text)) return 'Meaning: Loan EMI and FD rates may change. Check your EMI budget.';
  if (/(inflation|price rise|costlier|food price)/.test(text)) return 'Meaning: Daily expenses may go up. Keep emergency money ready.';
  if (/(gold|silver)/.test(text) || tab === 'gold') return 'Meaning: Your gold/silver investment value may change. See Investments.';
  if (/(sensex|nifty|stock|market|shares)/.test(text) || tab === 'stock') return 'Meaning: Mutual fund and stock values may move. Do not panic on one day.';
  if (/(petrol|diesel|fuel|lpg)/.test(text) || tab === 'petrol') return 'Meaning: Travel and delivery costs may change. Price varies by dealer.';
  if (/(rupee|dollar|usd)/.test(text)) return 'Meaning: Imported items and foreign travel may cost more or less.';
  if (/(tax|gst|itr)/.test(text)) return 'Meaning: Check tax dates and keep your records ready.';
  if (tab === 'state') return `Meaning: This may affect prices, jobs or schemes in ${state}.`;
  return 'Meaning: This may affect prices, income or investments in India.';
};

const emojiFor = (story: Story, tab: Tab) => {
  const text = story.headline.toLowerCase();
  if (/(gold|silver)/.test(text) || tab === 'gold') return '🥇';
  if (/(petrol|diesel|fuel|lpg)/.test(text) || tab === 'petrol') return '⛽';
  if (/(sensex|nifty|stock|market|shares)/.test(text) || tab === 'stock') return '📈';
  if (/(rbi|bank|loan|emi|interest)/.test(text)) return '🏦';
  if (/(tax|gst|itr|budget)/.test(text)) return '🧾';
  if (/(rupee|dollar)/.test(text)) return '💱';
  if (isCrisis(text)) return '🔴';
  return '📰';
};

const categoryFor = (story: Story, tab: Tab, state: string) => {
  if (isCrisis(story.headline)) return '🔴 Crisis watch';
  if (tab === 'state') return state.toUpperCase();
  if (tab === 'gold') return 'Gold';
  if (tab === 'stock') return 'Market';
  if (tab === 'petrol') return `Petrol · ${state}`;
  return 'India Economy';
};

const matchesTab = (story: Story, tab: Tab) => {
  const text = story.headline.toLowerCase();
  if (tab === 'gold') return /(gold|silver|bullion)/.test(text);
  if (tab === 'stock') return /(sensex|nifty|stock|shares|market|bse|nse)/.test(text);
  if (tab === 'petrol') return /(petrol|diesel|fuel|lpg|crude)/.test(text);
  return true;
};

export const News = () => {
  const [tab, setTab] = useState<Tab>('top');
  const [state, setState] = useState(() => {
    try { return localStorage.getItem('xpenzy-news-state') || 'Tamil Nadu'; } catch { return 'Tamil Nadu'; }
  });
  const [stories, setStories] = useState<Story[]>([]);
  const [rates, setRates] = useState<Rates | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let cancelled = false;
    fetch(`${SUPABASE_URL}/functions/v1/market-rates`, { headers: { apikey: SUPABASE_PUBLISHABLE_KEY } })
      .then(async (response) => {
        if (!response.ok) throw new Error('rates unavailable');
        return response.json() as Promise<Rates>;
      })
      .then((data) => { if (!cancelled) setRates(data); })
      .catch(() => { if (!cancelled) setRates(null); });
    return () => { cancelled = true; };
  }, [reloadKey]);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      setLoading(true);
      setError('');
      try {
        const { data, error: invokeError } = await supabase.functions.invoke('ai-assistant', {
          body: {
            action: 'india_economy_news_rss',
            input: {
              state: tab === 'state' || tab === 'petrol' ? state : undefined,
              topic: tab,
            },
          },
        });
        if (invokeError) throw invokeError;
        const list = Array.isArray(data?.stories)
          ? data.stories.filter((s: Story) => s && typeof s.headline === 'string' && s.headline)
          : [];
        if (!cancelled) setStories(list);
      } catch {
        if (!cancelled) {
          setStories([]);
          setError('News could not be loaded. Check internet and try again.');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void load();
    return () => { cancelled = true; };
  }, [tab, state, reloadKey]);

  const visible = useMemo(() => {
    const filtered = stories.filter((story) => matchesTab(story, tab));
    return filtered.length ? filtered : stories;
  }, [stories, tab]);

  const breaking = visible.find((story) => isCrisis(story.headline)) || visible[0];
  const rest = visible.filter((story) => story !== breaking).slice(0, 9);
  const reportedPetrol = useMemo(() => {
    const text = visible.map((s) => `${s.headline} ${s.summary || ''}`).join(' ');
    const match = text.match(/₹\s?(\d{2,3}(?:\.\d{1,2})?)\s*(?:\/|per)\s*(?:litre|liter|l\b)/i);
    return match ? Number(match[1]) : null;
  }, [visible]);

  const changeState = (value: string) => {
    setState(value);
    try { localStorage.setItem('xpenzy-news-state', value); } catch { /* optional */ }
  };

  const tickerItem = (label: string, value?: string, change?: number | null) => (
    <span key={label} className="shrink-0">
      {label}{' '}
      <strong className={change == null ? 'text-amber-300' : change >= 0 ? 'text-green-300' : 'text-red-300'}>
        {value || '—'}{change != null ? ` ${change >= 0 ? '▲' : '▼'}${Math.abs(change).toFixed(2)}%` : ''}
      </strong>
    </span>
  );

  return (
    <div className="mx-auto w-full max-w-2xl space-y-4 pb-6">
      <section className="overflow-hidden rounded-[22px] bg-white text-foreground shadow-[0_16px_38px_rgba(0,0,0,0.12)] dark:border dark:border-[#2a2a2a] dark:bg-[#050505] dark:shadow-none">
        <div className="scrollbar-hide flex gap-5 overflow-x-auto bg-[#052e16] px-4 py-2.5 text-xs text-white" aria-label="Market ticker, delayed indicative rates">
          {tickerItem('SENSEX', rates ? inr(rates.sensex.value) : undefined, rates?.sensex.changePercent)}
          {tickerItem('NIFTY', rates ? inr(rates.nifty.value) : undefined, rates?.nifty.changePercent)}
          {tickerItem('GOLD 22K', rates ? `₹${inr(rates.gold.perGram22k)}/g` : undefined, rates?.gold.changePercent)}
          {tickerItem('SILVER', rates ? `₹${inr(rates.silver.perGram, 2)}/g` : undefined, rates?.silver.changePercent)}
          {tickerItem('USD', rates?.usdInr ? `₹${inr(rates.usdInr, 2)}` : undefined, null)}
        </div>

        <div className="p-4 sm:p-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h1 className="flex items-center gap-2 text-[22px] font-black leading-tight">
                <Newspaper className="h-6 w-6 text-green-700 dark:text-green-300" /> Economy News
              </h1>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Simple meaning, no confusion · Rates delayed/indicative
                {rates?.asOf ? ` · ${new Date(rates.asOf).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}` : ''}
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <span className="rounded-full bg-red-600 px-2.5 py-1 text-[11px] font-extrabold text-white">● LIVE</span>
              <button type="button" onClick={() => setReloadKey((key) => key + 1)} aria-label="Refresh news" className="rounded-full bg-muted p-2 transition hover:bg-muted/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                <RefreshCw className={cn('h-4 w-4', loading && 'animate-spin')} />
              </button>
            </div>
          </div>

          <div className="scrollbar-hide mt-4 flex gap-5 overflow-x-auto border-b border-border text-sm" role="tablist" aria-label="News categories">
            {TABS.map((item) => (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={tab === item.id}
                onClick={() => setTab(item.id)}
                className={cn(
                  'shrink-0 border-b-[3px] pb-2.5 font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                  tab === item.id
                    ? 'border-green-600 text-green-700 dark:border-green-500 dark:text-green-300'
                    : 'border-transparent text-muted-foreground hover:text-foreground',
                )}
              >
                {item.id === 'state' ? state : item.label}
              </button>
            ))}
          </div>

          {(tab === 'state' || tab === 'petrol') && (
            <label className="mt-3 flex items-center justify-between gap-3 rounded-2xl bg-muted/60 px-3.5 py-2.5 text-sm">
              <span className="font-semibold">My state</span>
              <select
                value={state}
                onChange={(event) => changeState(event.target.value)}
                className="max-w-[60%] rounded-full border border-border bg-background px-3 py-1.5 text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                aria-label="Select state"
              >
                {STATES.map((name) => <option key={name} value={name}>{name}</option>)}
              </select>
            </label>
          )}

          {loading && (
            <div className="flex items-center justify-center gap-2 py-14 text-sm text-muted-foreground" role="status">
              <Loader2 className="h-5 w-5 animate-spin" /> Loading latest news…
            </div>
          )}

          {!loading && error && (
            <div className="mt-4 flex items-start gap-2 rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm" role="alert">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
              <span>{error}</span>
            </div>
          )}

          {!loading && !error && !breaking && (
            <p className="py-14 text-center text-sm text-muted-foreground">No recent news found for this section.</p>
          )}

          {!loading && breaking && (
            <>
              <a
                href={breaking.sourceUrl || breaking.publisherUrl || '#'}
                target="_blank"
                rel="noreferrer"
                className={cn(
                  'mt-4 block rounded-[18px] p-4 text-white transition hover:opacity-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                  isCrisis(breaking.headline)
                    ? 'border border-red-500 bg-gradient-to-br from-[#450a0a] to-[#991b1b]'
                    : 'bg-gradient-to-br from-[#052e16] to-[#14532d]',
                )}
              >
                <small className="font-extrabold uppercase tracking-wide">
                  {isCrisis(breaking.headline) ? '🔴 Breaking · Crisis watch' : '⭐ Top story'}
                </small>
                <span className="mt-1.5 block text-[21px] font-black leading-snug">{cleanHeadline(breaking.headline)}</span>
                <span className="mt-1.5 block text-[13px] text-white/85">{meaningFor(breaking, tab, state)}</span>
                <small className="mt-2 flex items-center gap-1 text-white/70">
                  {breaking.sourceTitle || 'News source'}{breaking.publishedAt ? ` · ${timeAgo(breaking.publishedAt)}` : ''}
                  <ExternalLink className="h-3 w-3" />
                </small>
              </a>

              {(tab === 'gold' || tab === 'top') && rates && (
                <div className="mt-3 grid grid-cols-2 gap-2.5">
                  <div className="rounded-[18px] bg-gradient-to-br from-[#052e16] to-[#14532d] p-3.5 text-white">
                    <small>🥇 GOLD 22K</small>
                    <div className="text-xl font-black">₹{inr(rates.gold.perGram22k)}/g</div>
                    <small className="text-white/75">24K ₹{inr(rates.gold.perGram24k)}/g · delayed</small>
                  </div>
                  <div className="rounded-[18px] bg-gradient-to-br from-[#172554] to-[#1d4ed8] p-3.5 text-white">
                    <small>📈 SENSEX</small>
                    <div className="text-xl font-black">{inr(rates.sensex.value)}</div>
                    <small className="text-white/75">Nifty {inr(rates.nifty.value)} · delayed</small>
                  </div>
                </div>
              )}

              {tab === 'petrol' && (
                <div className="mt-3 rounded-[18px] border border-border bg-muted/40 p-4 dark:bg-white/5">
                  <div className="flex items-center justify-between gap-3">
                    <strong>⛽ Petrol · {state}</strong>
                    <small className="text-muted-foreground">
                      {reportedPetrol ? `Reported ₹${inr(reportedPetrol, 2)}/L in news` : 'Brand-wise live price not available'}
                    </small>
                  </div>
                  <div className="mt-3 space-y-2">
                    {PETROL_BRANDS.map((brand) => (
                      <div key={brand.name} className="flex items-center gap-3 rounded-xl bg-white/70 px-3 py-2 text-sm dark:bg-white/5">
                        <span className={cn('flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-xs font-black', brand.className)} aria-hidden>
                          {brand.short}
                        </span>
                        <span className="flex-1 font-semibold">{brand.name}</span>
                        <span className="text-xs text-muted-foreground">Check at pump</span>
                      </div>
                    ))}
                  </div>
                  <p className="mt-2.5 text-[11px] text-muted-foreground">
                    ⚠️ Petrol/diesel price may vary by dealer and area. Brand-wise prices are not shown without a verified live source — confirm at the pump.
                  </p>
                </div>
              )}

              <div>
                {rest.map((story, index) => (
                  <a
                    key={`${story.headline}-${index}`}
                    href={story.sourceUrl || story.publisherUrl || '#'}
                    target="_blank"
                    rel="noreferrer"
                    className="flex gap-3 border-b border-border/70 py-3.5 last:border-b-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <span className="min-w-0 flex-1">
                      <small className="font-extrabold uppercase tracking-wide text-[#b8860b] dark:text-[#d4af37]">
                        {categoryFor(story, tab, state)}
                      </small>
                      <span className="block font-bold leading-snug">{cleanHeadline(story.headline)}</span>
                      <span className="mt-0.5 block text-xs text-muted-foreground">{meaningFor(story, tab, state)}</span>
                      <span className="mt-0.5 block text-xs text-muted-foreground">
                        {story.sourceTitle || 'News source'}{story.publishedAt ? ` · ${timeAgo(story.publishedAt)}` : ''}
                      </span>
                    </span>
                    <span className="flex h-[74px] w-[74px] shrink-0 items-center justify-center rounded-[14px] bg-gradient-to-br from-[#052e16] to-[#16a34a] text-3xl" aria-hidden>
                      {emojiFor(story, tab)}
                    </span>
                  </a>
                ))}
              </div>

              <p className="mt-3 text-center text-[11px] text-muted-foreground">
                Headlines from Google News RSS. Tap a story to read the full report at the source. This is information, not financial advice.
              </p>
            </>
          )}
        </div>
      </section>
    </div>
  );
};
