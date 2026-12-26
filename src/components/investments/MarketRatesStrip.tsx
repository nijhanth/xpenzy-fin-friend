import { useEffect, useState } from 'react';
import { ArrowDown, ArrowUp } from 'lucide-react';
import { SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL } from '@/integrations/supabase/client';

interface MarketRates {
  nifty: { value: number; change: number | null; changePercent: number | null; series: number[] };
  sensex: { value: number; change: number | null; changePercent: number | null; series: number[] };
  gold: { perGram24k: number; perGram22k: number; perGram18k: number; changePercent: number | null; series: number[] };
  silver: { perGram: number; changePercent: number | null; series: number[] };
  asOf: string;
}

const inr = (value: number, digits = 2) =>
  value.toLocaleString('en-IN', { minimumFractionDigits: digits, maximumFractionDigits: digits });

function Sparkline({ series, positive, active, lineColor }: { series: number[]; positive: boolean; active: boolean; lineColor?: string }) {
  if (!series || series.length < 2) return <div className="h-10 w-24 shrink-0 sm:w-32" aria-hidden />;
  const min = Math.min(...series);
  const max = Math.max(...series);
  const range = max - min || 1;
  const points = series.map((value, index) => {
    const x = (index / (series.length - 1)) * 100;
    const y = 34 - ((value - min) / range) * 30;
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });
  const color = lineColor ?? (positive ? '#34d399' : '#f87171');
  const lastY = 34 - ((series[series.length - 1] - min) / range) * 30;
  return (
    <svg viewBox="0 0 100 38" preserveAspectRatio="none" className="h-10 w-24 shrink-0 sm:w-36" style={{ filter: `drop-shadow(0 4px 10px ${color}66)` }} aria-hidden>
      <polygon points={`0,38 ${points.join(' ')} 100,38`} fill={color} opacity="0.16" />
      <polyline points={points.join(' ')} fill="none" stroke={color} strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round" pathLength={100} strokeDasharray={100} className={active ? 'market-sparkline' : undefined} key={active ? 'active' : 'idle'} />
      <circle cx="99" cy={lastY.toFixed(1)} r="2.2" fill={color} stroke="#ffffff" strokeWidth="0.8" />
    </svg>
  );
}

function RateCard({ label, value, sub, change, changePercent, series, goldValue, lineColor, active }: {
  label: string;
  value: string;
  sub?: string;
  change: number | null;
  changePercent: number | null;
  series: number[];
  goldValue?: boolean;
  lineColor?: string;
  active: boolean;
}) {
  const positive = (changePercent ?? 0) >= 0;
  return (
    <article className="market-rate-card flex w-full shrink-0 snap-center items-end justify-between gap-3 border-r border-white/15 px-4 py-2.5 last:border-r-0 ">
      <div className="min-w-0">
        <p className="text-xs font-bold uppercase tracking-[0.09em] text-white/70">{label}</p>
        <p className={`mt-1 truncate text-[1.65rem] font-extrabold leading-[1.05] tabular-nums tracking-tight drop-shadow-sm sm:text-[1.7rem] ${goldValue ? 'text-amber-300' : 'text-white'}`}>{value}</p>
        {changePercent !== null && (
          <p className={`mt-0.5 flex items-center gap-0.5 text-sm font-bold tabular-nums ${positive ? 'text-emerald-300' : 'text-red-300'}`}>
            {positive ? <ArrowUp className="h-3.5 w-3.5" aria-hidden /> : <ArrowDown className="h-3.5 w-3.5" aria-hidden />}
            {change !== null ? `${inr(Math.abs(change))} ` : ''}({Math.abs(changePercent).toFixed(2)}%)
          </p>
        )}
        {sub && <p className="mt-0.5 text-xs tabular-nums text-white/70">{sub}</p>}
      </div>
      <Sparkline series={series} positive={positive} active={active} lineColor={lineColor} />
    </article>
  );
}

export function MarketRatesStrip() {
  const [rates, setRates] = useState<MarketRates | null>(null);
  const [failed, setFailed] = useState(false);
  const [activeCard, setActiveCard] = useState(0);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const response = await fetch(`${SUPABASE_URL}/functions/v1/market-rates`, {
          headers: { apikey: SUPABASE_PUBLISHABLE_KEY },
        });
        if (!response.ok) throw new Error('unavailable');
        const data = await response.json() as MarketRates;
        if (cancelled) return;
        setRates(data);
        setFailed(false);
        try {
          window.sessionStorage.setItem('xpenzy-market-rates-v2', JSON.stringify({
            goldPerGram24k: data.gold.perGram24k,
            goldPerGram22k: data.gold.perGram22k,
            goldPerGram18k: data.gold.perGram18k,
            silverPerGram: data.silver.perGram,
            asOf: data.asOf,
            cachedAt: Date.now(),
          }));
        } catch { /* Prefill is optional. */ }
      } catch {
        if (!cancelled) setFailed(true);
      }
    };
    void load();
    const timer = window.setInterval(load, 5 * 60 * 1000);
    return () => { cancelled = true; window.clearInterval(timer); };
  }, []);

  if (failed && !rates) return null;

  const nowIst = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Kolkata' }));
  const minutes = nowIst.getHours() * 60 + nowIst.getMinutes();
  const marketOpen = nowIst.getDay() >= 1 && nowIst.getDay() <= 5 && minutes >= 555 && minutes <= 930;
  const asOfLabel = rates
    ? new Date(rates.asOf).toLocaleString('en-IN', {
      timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit', day: 'numeric', month: 'short', year: 'numeric',
    })
    : '';

  return (
    <section aria-label="Market rates" className="relative isolate overflow-hidden rounded-[20px] font-inter text-white antialiased shadow-[0_20px_60px_-30px_hsl(var(--primary)/0.7)]" style={{ background: 'linear-gradient(135deg, #0f2a23 0%, #18352e 38%, #214b40 68%, #2da66a 115%)' }}>
      <div aria-hidden className="pointer-events-none absolute -right-16 -top-24 h-56 w-56 rounded-full bg-emerald-300/20 blur-3xl" />
      <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-amber-200/70 to-transparent" />
      <div className="relative flex flex-wrap items-center gap-x-2 px-4 pt-2 text-[11px]">
        <span className={`flex items-center gap-1.5 font-extrabold uppercase tracking-wide ${marketOpen ? 'text-emerald-300' : 'text-red-300'}`}>
          <span className={`h-2 w-2 rounded-full ${marketOpen ? 'animate-pulse bg-emerald-400' : 'bg-red-400'}`} aria-hidden />
          {marketOpen ? 'Market open' : 'Closed'}
        </span>
        {asOfLabel && <span className="text-white/70">- {asOfLabel}</span>}
        <span className="ml-auto hidden text-white/60 sm:inline">Swipe →</span>
      </div>
      {rates ? (
        <div className="scrollbar-hide relative flex snap-x snap-mandatory overflow-x-auto overscroll-x-contain"
          onScroll={(event) => {
            const el = event.currentTarget;
            if (el.clientWidth > 0) setActiveCard(Math.min(3, Math.round(el.scrollLeft / el.clientWidth)));
          }} role="region" aria-label="Sensex, Nifty, gold and silver rates; swipe sideways for more">
          <RateCard label="Sensex" value={inr(rates.sensex.value)} change={rates.sensex.change} changePercent={rates.sensex.changePercent} series={rates.sensex.series} active={activeCard === 0} />
          <RateCard label="Nifty 50" value={inr(rates.nifty.value)} change={rates.nifty.change} changePercent={rates.nifty.changePercent} series={rates.nifty.series} active={activeCard === 1} />
          <RateCard
            label="Gold 24K / gram"
            value={`₹${inr(rates.gold.perGram24k, 0)}`}
            sub={`22K ₹${inr(rates.gold.perGram22k, 0)} · 18K ₹${inr(rates.gold.perGram18k, 0)}`}
            change={null}
            changePercent={rates.gold.changePercent} goldValue lineColor="#fbbf24"
            series={rates.gold.series} active={activeCard === 2}
          />
          <RateCard label="Silver / gram" value={`₹${inr(rates.silver.perGram)}`} change={null} changePercent={rates.silver.changePercent} lineColor="#e2e8f0" series={rates.silver.series} active={activeCard === 3} />
        </div>
      ) : (
        <div className="flex gap-4 px-4 py-5" role="status" aria-label="Loading market rates">
          {[1, 2].map((item) => (
            <div key={item} className="w-[70%] shrink-0 space-y-2 sm:w-[40%]">
              <div className="h-3 w-16 animate-pulse rounded bg-white/15" />
              <div className="h-7 w-32 animate-pulse rounded bg-white/15" />
              <div className="h-4 w-24 animate-pulse rounded bg-white/15" />
            </div>
          ))}
        </div>
      )}
      <div className="relative flex justify-center gap-1.5 pb-1 pt-0.5 " aria-hidden>
        {[0, 1, 2, 3].map((dot) => <span key={dot} className={`h-1.5 rounded-full transition-all duration-300 ${dot === activeCard ? 'w-5 bg-amber-300' : 'w-1.5 bg-white/40'}`} />)}
      </div>
      <p className="relative border-t border-white/15 px-4 py-1.5 text-[10px] leading-tight text-white/65">
        Indicative rates · may be delayed by a few minutes · India gold/silver rate incl. duty & premium, excl. GST/making charges, may differ from your jeweller · not for trading
      </p>
    </section>
  );
}
