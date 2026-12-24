import { serve } from "https://deno.land/std@0.168.0/http/server.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Max-Age": "86400",
};

// Indicative, delayed market rates for display only (not for trading).
// Source: Yahoo Finance public chart feed, cached in memory for 5 minutes.
const SYMBOLS = {
  nifty: "^NSEI",
  sensex: "^BSESN",
  goldUsdPerOz: "GC=F",
  silverUsdPerOz: "SI=F",
  usdInr: "USDINR=X",
} as const;

const TROY_OUNCE_GRAMS = 31.1034768;
const CACHE_MS = 5 * 60 * 1000;
let cache: { at: number; body: string } | null = null;
const quoteCache = new Map<string, { at: number; body: string }>();

async function fetchSeries(symbol: string, range: string) {
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?interval=15m&range=${range}`;
  const response = await fetch(url, { headers: { "User-Agent": "Mozilla/5.0" } });
  if (!response.ok) return { json: null, series: [] as number[] };
  const json = await response.json();
  const closes = json?.chart?.result?.[0]?.indicators?.quote?.[0]?.close;
  const series = Array.isArray(closes)
    ? closes.filter((value: unknown) => typeof value === "number" && Number.isFinite(value)).slice(-40)
    : [];
  return { json, series };
}

async function fetchQuote(symbol: string) {
  const { json, series: intradaySeries } = await fetchSeries(symbol, "1d");
  const meta = json?.chart?.result?.[0]?.meta;
  const price = Number(meta?.regularMarketPrice);
  if (!Number.isFinite(price) || price <= 0) throw new Error(`No price for ${symbol}`);
  const previousClose = Number(meta?.chartPreviousClose ?? meta?.previousClose);
  const change = Number.isFinite(previousClose) && previousClose > 0 ? price - previousClose : null;
  const changePercent = change !== null ? (change / previousClose) * 100 : Number(meta?.regularMarketChangePercent);
  // Gold/silver futures return no intraday closes on weekends/holidays
  // (range=1d has an empty quote), which left their cards with no graph.
  // Fall back to the last 5 days so every swipe card always has a sparkline.
  const series = intradaySeries.length >= 2
    ? intradaySeries
    : (await fetchSeries(symbol, "5d")).series;
  return {
    price,
    change,
    changePercent: Number.isFinite(changePercent) ? changePercent : null,
    series,
    marketTime: Number(meta?.regularMarketTime) ? Number(meta.regularMarketTime) * 1000 : null,
  };
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  // Equity/ETF Current Market Price (Live): delayed indicative quote for
  // one NSE/BSE symbol, e.g. POST { symbol: "YESBANK", exchange: "NSE" }.
  if (req.method === "POST") {
    try {
      const payload = await req.json().catch(() => null);
      const symbol = String(payload?.symbol ?? "").trim().toUpperCase();
      const exchange = String(payload?.exchange ?? "NSE").trim().toUpperCase();
      if (!/^[A-Z0-9&.-]{1,20}$/.test(symbol) || /\d{6,}/.test(symbol)
        || !["NSE", "BSE", "NSE/BSE"].includes(exchange)) {
        return new Response(JSON.stringify({ error: "Enter a valid Stock Symbol and Exchange." }), {
          status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      const yahooSymbol = `${symbol}.${exchange === "BSE" ? "BO" : "NS"}`;
      const cached = quoteCache.get(yahooSymbol);
      if (cached && Date.now() - cached.at < CACHE_MS) {
        return new Response(cached.body, { headers: { ...corsHeaders, "Content-Type": "application/json" } });
      }
      const quote = await fetchQuote(yahooSymbol);
      const body = JSON.stringify({
        symbol, exchange, price: quote.price, change: quote.change,
        changePercent: quote.changePercent, delayed: true,
        asOf: new Date(quote.marketTime ?? Date.now()).toISOString(),
        note: "Delayed indicative price. Not for trading.",
      });
      quoteCache.set(yahooSymbol, { at: Date.now(), body });
      return new Response(body, { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    } catch (error) {
      console.error("stock quote failed:", error);
      return new Response(JSON.stringify({ error: "Live price is unavailable for this symbol. Use Manual." }), {
        status: 502, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
  }

  if (cache && Date.now() - cache.at < CACHE_MS) {
    return new Response(cache.body, {
      headers: { ...corsHeaders, "Content-Type": "application/json", "Cache-Control": "public, max-age=300" },
    });
  }

  try {
    const [nifty, sensex, gold, silver, usdInr] = await Promise.all([
      fetchQuote(SYMBOLS.nifty),
      fetchQuote(SYMBOLS.sensex),
      fetchQuote(SYMBOLS.goldUsdPerOz),
      fetchQuote(SYMBOLS.silverUsdPerOz),
      fetchQuote(SYMBOLS.usdInr),
    ]);

    // Xpenzy is India-only: international spot converted to INR sits well below
    // Indian jeweller/MCX rates because import duty, cess and local premium are
    // added in India. These factors bring the indicative rate close to the
    // Indian board rate (excl. GST and making charges). Calibrated Dec 2026:
    // gold spot ~Rs10,826/g vs India 24K ~Rs12,737/g; silver spot ~Rs126/g vs
    // MCX/national ~Rs151/g.
    const INDIA_GOLD_FACTOR = 1.176;
    const INDIA_SILVER_FACTOR = 1.2;
    const goldPerGram24k = ((gold.price * usdInr.price) / TROY_OUNCE_GRAMS) * INDIA_GOLD_FACTOR;
    const silverPerGram = ((silver.price * usdInr.price) / TROY_OUNCE_GRAMS) * INDIA_SILVER_FACTOR;

    const body = JSON.stringify({
      nifty: { value: nifty.price, change: nifty.change, changePercent: nifty.changePercent, series: nifty.series },
      sensex: { value: sensex.price, change: sensex.change, changePercent: sensex.changePercent, series: sensex.series },
      gold: {
        perGram24k: goldPerGram24k,
        perGram22k: goldPerGram24k * (22 / 24),
        perGram18k: goldPerGram24k * (18 / 24),
        changePercent: gold.changePercent,
        series: gold.series.map((value: number) => ((value * usdInr.price) / TROY_OUNCE_GRAMS) * INDIA_GOLD_FACTOR),
      },
      silver: {
        perGram: silverPerGram,
        changePercent: silver.changePercent,
        series: silver.series.map((value: number) => ((value * usdInr.price) / TROY_OUNCE_GRAMS) * INDIA_SILVER_FACTOR),
      },
      usdInr: usdInr.price,
      asOf: new Date(Math.max(nifty.marketTime ?? 0, gold.marketTime ?? 0) || Date.now()).toISOString(),
      delayed: true,
      note: "Indicative India rates including import duty and local premium, excluding GST and making charges. May be delayed by a few minutes and differ from local jeweller rates. Not for trading.",
    });
    cache = { at: Date.now(), body };
    return new Response(body, {
      headers: { ...corsHeaders, "Content-Type": "application/json", "Cache-Control": "public, max-age=300" },
    });
  } catch (error) {
    console.error("market-rates failed:", error);
    if (cache) {
      return new Response(cache.body, {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    return new Response(JSON.stringify({ error: "Market rates are temporarily unavailable." }), {
      status: 502,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
