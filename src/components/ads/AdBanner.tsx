import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { supabase, SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';

type Ad = {
  id: string; title: string; image_url: string; link_url: string;
  image_fit?: 'cover' | 'contain' | 'fill' | null;
  image_zoom?: number | null;
  image_pos_x?: number | null;
  image_pos_y?: number | null;
  banner_size?: 'square' | 'wide' | 'tall' | 'custom' | null;
  banner_width?: number | null;
  banner_height?: number | null;
};

// Banner shape chosen per ad in Admin. Custom is a width:height ratio
// (e.g. 1200 x 628), clamped so an extreme value cannot break the page.
export function adAspectRatio(ad: Pick<Ad, 'banner_size' | 'banner_width' | 'banner_height'>): number {
  if (ad.banner_size === 'wide') return 16 / 9;
  if (ad.banner_size === 'tall') return 3 / 4;
  if (ad.banner_size === 'custom') {
    const w = Number(ad.banner_width); const h = Number(ad.banner_height);
    if (w > 0 && h > 0) return Math.min(4, Math.max(0.4, w / h));
  }
  return 1;
}

// Design samples shown until the first real ad is added from Admin.
// Remove this fallback when ads go live if an empty slot is preferred.
const SAMPLE_ADS: Ad[] = [
  { id: 'sample-1', title: 'Premium Ad', image_url: '', link_url: '' },
  { id: 'sample-2', title: 'Your offer here', image_url: '', link_url: '' },
];

/**
 * Sponsored banner (Square / Wide / Tall / Custom size per ad) for Free users (Home, Expenses bottom,
 * Reports bottom; each page can be switched off separately in Admin). Ads come from Admin → Ad banners (ad_banners).
 * Swipe left/right, auto-rotates every 5s, dots, close hides for the session.
 * Admin controls global on/off and Free-only; views/clicks are tracked.
 */
export type AdPlacement = 'home' | 'expenses' | 'reports';

export function AdBanner({ placement = 'home' }: { placement?: AdPlacement }) {
  const { user } = useAuth();
  const [ads, setAds] = useState<Ad[]>([]);
  const [isFree, setIsFree] = useState<boolean | null>(null);
  const [freeOnly, setFreeOnly] = useState(true);
  const [index, setIndex] = useState(0);
  const [closed, setClosed] = useState(() => sessionStorage.getItem('xpenzy-ad-closed') === '1');
  const [brokenIds, setBrokenIds] = useState<Record<string, boolean>>({});
  const trackRef = useRef<HTMLDivElement>(null);
  const pausedRef = useRef(false);
  const accessTokenRef = useRef<string | null>(null);
  const viewPendingRef = useRef<Set<string>>(new Set());
  const sectionRef = useRef<HTMLElement>(null);
  const [isVisible, setIsVisible] = useState(false);
  const [planRefreshKey, setPlanRefreshKey] = useState(0);
  // Plan changed (payment/reconcile) or app refocused: re-check plan
  // so a newly-paid user stops seeing ads without a full reload.
  useEffect(() => {
    const bump = () => setPlanRefreshKey((k) => k + 1);
    const onVisible = () => { if (document.visibilityState === 'visible') bump(); };
    window.addEventListener('xpenzy:plan-changed', bump);
    window.addEventListener('focus', onVisible);
    document.addEventListener('visibilitychange', onVisible);
    return () => { window.removeEventListener('xpenzy:plan-changed', bump); window.removeEventListener('focus', onVisible); document.removeEventListener('visibilitychange', onVisible); };
  }, []);

  // Keep the current access token ready so a click can start its tracking
  // request synchronously, before the browser opens/backgrounds the link.
  useEffect(() => {
    let cancelled = false;
    void supabase.auth.getSession().then(({ data }) => {
      if (!cancelled) accessTokenRef.current = data.session?.access_token ?? null;
    });
    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
      accessTokenRef.current = session?.access_token ?? null;
    });
    return () => { cancelled = true; listener.subscription.unsubscribe(); };
  }, [user?.id]);

  // Reliable counter call: keepalive lets the request finish even when the
  // ad link opens another tab/app. Returns true only when a row was counted.
  const track = async (kind: 'view' | 'click', ad: Ad): Promise<boolean> => {
    if (ad.id.startsWith('sample-')) return false;
    try {
      let token = accessTokenRef.current;
      if (!token) {
        const { data } = await supabase.auth.getSession();
        token = data.session?.access_token ?? null;
        accessTokenRef.current = token;
      }
      if (!token) throw new Error('No signed-in session for ad tracking');
      const response = await fetch(`${SUPABASE_URL}/rest/v1/rpc/track_ad_${kind}`, {
        method: 'POST',
        keepalive: true,
        headers: {
          apikey: SUPABASE_PUBLISHABLE_KEY,
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ p_ad_id: ad.id }),
      });
      const result: unknown = await response.json().catch(() => null);
      if (!response.ok) {
        throw new Error(`track_ad_${kind} failed (${response.status}): ${JSON.stringify(result)}`);
      }
      // New RPC returns boolean. Older void RPC returns null on success;
      // accept it until the tracking migration is run.
      if (result === false) {
        console.error(`Ad ${kind} was not counted (ad is off, outside its dates, or banner is off):`, ad.id);
        return false;
      }
      return true;
    } catch (error) {
      console.error(`Ad ${kind} tracking failed:`, error);
      return false;
    }
  };

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    (async () => {
      // Admin global controls: banner on/off + Free-only toggle.
      // Pre-migration (no ad_settings yet) defaults to on + Free only.
      let { data: settings, error: settingsError } = await supabase
        .from('ad_settings').select('banner_enabled,free_only,home_enabled,expenses_enabled,reports_enabled').eq('id', 1).maybeSingle();
      if (settingsError) {
        // Per-page columns arrive with their migration; before it runs all pages default on.
        ({ data: settings } = await supabase
          .from('ad_settings').select('banner_enabled,free_only').eq('id', 1).maybeSingle());
      }
      if (cancelled) return;
      const pageEnabled = !settings || (settings as Record<string, unknown>)[`${placement}_enabled`] !== false;
      if (settings && (settings.banner_enabled === false || !pageEnabled)) { setIsFree(false); return; }
      const onlyFree = true; // Ads are Free-only; paid plans never see them.
      setFreeOnly(onlyFree);
      const { data: sub } = await supabase
        .from('user_subscriptions').select('plan').eq('user_id', user.id).maybeSingle();
      if (cancelled) return;
      const free = !sub || sub.plan === 'free';
      setIsFree(free);
      if (onlyFree && !free) { setAds([]); return; }
      const nowIso = new Date().toISOString();
      const query = (columns: string) => supabase
        .from('ad_banners')
        .select(columns)
        .eq('is_active', true)
        // Admin RLS can read every ad, so enforce the live date window here
        // too — otherwise the owner sees off/scheduled/expired ads whose
        // views/clicks the tracking RPC correctly refuses to count.
        .or(`starts_at.is.null,starts_at.lte.${nowIso}`)
        .or(`ends_at.is.null,ends_at.gte.${nowIso}`)
        .order('priority', { ascending: false })
        .order('created_at', { ascending: false });
      // Fit columns arrive with the image-fit migration; fall back before it runs.
      let { data, error } = await query('id,title,image_url,link_url,image_fit,image_zoom,image_pos_x,image_pos_y,banner_size,banner_width,banner_height');
      if (error) ({ data, error } = await query('id,title,image_url,link_url,image_fit,image_zoom,image_pos_x,image_pos_y'));
      if (error) ({ data, error } = await query('id,title,image_url,link_url'));
      if (cancelled) return;
      setAds(!error && data && data.length > 0 ? (data as unknown as Ad[]) : SAMPLE_ADS);
    })();
    return () => { cancelled = true; };
  }, [user, placement, planRefreshKey]);

  // Only count a view when the banner is actually on screen (bottom-of-page
  // placements must not count unseen impressions).
  useEffect(() => {
    const el = sectionRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') { setIsVisible(true); return; }
    const observer = new IntersectionObserver(
      (entries) => setIsVisible(entries.some((entry) => entry.isIntersecting && entry.intersectionRatio >= 0.5)),
      { threshold: [0, 0.5] },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [ads.length, closed]);

  // Track one view per real ad per user session (samples are not counted).
  // Mark as viewed only after the counter succeeds, so a failed request can
  // retry instead of being lost for the whole session.
  useEffect(() => {
    const ad = ads[index];
    if (!ad || closed || !user || !isVisible || ad.id.startsWith('sample-')) return;
    const key = `xpenzy-ad-viewed-${user.id}-${ad.id}`;
    if (sessionStorage.getItem(key) || viewPendingRef.current.has(key)) return;
    let cancelled = false;
    let retryTimer: number | undefined;
    const attempt = (retriesLeft: number) => {
      viewPendingRef.current.add(key);
      void track('view', ad).then((counted) => {
        viewPendingRef.current.delete(key);
        if (counted) sessionStorage.setItem(key, '1');
        if (cancelled) return;
        if (!counted && retriesLeft > 0) retryTimer = window.setTimeout(() => attempt(retriesLeft - 1), 5000);
      });
    };
    attempt(2);
    return () => { cancelled = true; if (retryTimer) window.clearTimeout(retryTimer); };
    // track is stable enough for this effect; ads/index/user drive it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ads, index, closed, user, isVisible]);

  // Every click counts. The keepalive request starts inside the click
  // handler, before the link opens, and navigation is never blocked.
  const trackClick = (ad: Ad) => { void track('click', ad); };

  // Auto-rotate every 5 seconds (paused while touching/swiping, tab hidden,
  // or the user prefers reduced motion — swipe/dots still work).
  useEffect(() => {
    if (ads.length < 2 || closed) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const timer = window.setInterval(() => {
      if (pausedRef.current || document.hidden) return;
      setIndex((current) => {
        const next = (current + 1) % ads.length;
        const track = trackRef.current;
        if (track) track.scrollTo({ left: next * track.clientWidth, behavior: 'smooth' });
        return next;
      });
    }, 5000);
    return () => window.clearInterval(timer);
  }, [ads.length, closed]);

  if (closed || isFree === null || (freeOnly && !isFree) || ads.length === 0) return null;

  const goTo = (next: number) => {
    setIndex(next);
    const track = trackRef.current;
    if (track) track.scrollTo({ left: next * track.clientWidth, behavior: 'smooth' });
  };

  return (
    <section ref={sectionRef} aria-label="Sponsored" className="ad-premium relative overflow-hidden rounded-[28px] p-4">
      <span className="ad-premium-shine" aria-hidden />
      <div className="relative z-[3] flex items-center justify-between">
        <span className="text-[11px] font-extrabold uppercase tracking-[0.2em] text-[#b8860b] dark:text-[#d4af37]">Sponsored</span>
        <button
          type="button"
          aria-label="Close ad"
          onClick={() => { sessionStorage.setItem('xpenzy-ad-closed', '1'); setClosed(true); }}
          className="flex h-8 w-8 items-center justify-center rounded-full text-neutral-500 transition hover:bg-neutral-100 active:scale-95 dark:hover:bg-white/10"
        >
          <X className="h-5 w-5" aria-hidden />
        </button>
      </div>

      <div
        ref={trackRef}
        onTouchStart={() => { pausedRef.current = true; }}
        onTouchEnd={() => { window.setTimeout(() => { pausedRef.current = false; }, 4000); }}
        onScroll={(event) => {
          const el = event.currentTarget;
          if (el.clientWidth > 0) setIndex(Math.round(el.scrollLeft / el.clientWidth));
        }}
        style={{ aspectRatio: String(adAspectRatio(ads[Math.min(index, ads.length - 1)] ?? {})), transition: 'aspect-ratio 0.35s ease' }}
        className="relative z-[1] mt-2 flex snap-x snap-mandatory overflow-x-auto scroll-smooth [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {ads.map((ad) => (
          <div key={ad.id} className="h-full w-full shrink-0 snap-center">
            <a
              href={ad.link_url || undefined}
              target={ad.link_url ? '_blank' : undefined}
              rel={ad.link_url ? 'noopener noreferrer sponsored' : undefined}
              onClick={(event) => { if (!ad.link_url) event.preventDefault(); else trackClick(ad); }}
              className="relative flex h-full w-full items-center justify-center overflow-hidden rounded-2xl bg-[#fff8e1] text-center dark:bg-[#1a1710]"
              aria-label={ad.title || 'Sponsored banner'}
            >
              {ad.image_url && !brokenIds[ad.id] ? (
                <>
                  {(ad.image_fit ?? 'cover') === 'contain' && (
                    <img src={ad.image_url} alt="" aria-hidden className="absolute inset-0 h-full w-full scale-110 object-cover opacity-40 blur-xl" loading="lazy" />
                  )}
                  <span className="ad-premium-img relative block h-full w-full">
                    <img
                      src={ad.image_url}
                      alt={ad.title || 'Sponsored'}
                      className="h-full w-full"
                      style={{
                        objectFit: ad.image_fit ?? 'cover',
                        objectPosition: `${ad.image_pos_x ?? 50}% ${ad.image_pos_y ?? 50}%`,
                        transform: `scale(${Math.min(3, Math.max(1, Number(ad.image_zoom) || 1))})`,
                        transformOrigin: `${ad.image_pos_x ?? 50}% ${ad.image_pos_y ?? 50}%`,
                      }}
                      loading="lazy"
                      onError={() => setBrokenIds((current) => ({ ...current, [ad.id]: true }))}
                    />
                  </span>
                </>
              ) : (
                <span>
                  <span className="block text-[32px] font-black leading-tight text-neutral-800 dark:text-neutral-100">{ad.title || 'Premium Ad'}</span>
                  <span className="mt-1 block text-sm text-neutral-500">Sponsored banner</span>
                </span>
              )}
            </a>
          </div>
        ))}
      </div>

      <div className="relative z-[3] mt-3 flex items-center justify-between">
        <span className="text-sm text-neutral-500">{freeOnly ? 'Free users only' : 'Sponsored offer'}</span>
        {ads.length > 1 && (
          <span className="flex items-center gap-1.5" aria-label={`Ad ${index + 1} of ${ads.length}`}>
            {ads.map((ad, dot) => (
              <button
                key={ad.id}
                type="button"
                aria-label={`Show ad ${dot + 1}`}
                onClick={() => goTo(dot)}
                className={`h-2 rounded-full transition-all ${dot === index ? 'ad-premium-dot-active w-5 bg-[#d4af37]' : 'w-2 bg-neutral-300 dark:bg-neutral-600'}`}
              />
            ))}
          </span>
        )}
        <a
          href={ads[index]?.link_url || undefined}
          target={ads[index]?.link_url ? '_blank' : undefined}
          rel={ads[index]?.link_url ? 'noopener noreferrer sponsored' : undefined}
          onClick={(event) => { if (!ads[index]?.link_url) event.preventDefault(); else trackClick(ads[index]); }}
          className="ad-premium-view rounded-full px-5 py-2 text-sm font-bold text-neutral-900 transition active:scale-95"
        >
          View
        </a>
      </div>
    </section>
  );
}
