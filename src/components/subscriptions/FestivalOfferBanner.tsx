import { useEffect, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import {
  autoBannerText,
  fetchLiveFestivalOffer,
  fetchRegularPlanPrices,
  formatOfferEndDate,
  type FestivalOffer,
} from '@/lib/festivalOffer';

/**
 * Premium festival banner (Home + plan page). Shows only while an admin
 * festival offer is active and inside its window; hides itself after.
 */
export const FestivalOfferBanner = ({
  offer: offerProp,
  onOpenPlans,
  compact = false,
  regularPrices: regularPricesProp,
}: {
  offer?: FestivalOffer | null;
  onOpenPlans?: () => void;
  compact?: boolean;
  /** Plan page passes its loaded prices; Home banner fetches them. */
  regularPrices?: { standard: number; premium: number };
}) => {
  const [fetched, setFetched] = useState<FestivalOffer | null>(null);
  const [fetchedPrices, setFetchedPrices] = useState<{ standard: number; premium: number } | null>(null);
  const controlled = offerProp !== undefined;

  useEffect(() => {
    let active = true;
    if (!controlled) {
      void fetchLiveFestivalOffer().then((offer) => {
        if (active) setFetched(offer);
      });
    }
    if (!regularPricesProp) {
      void fetchRegularPlanPrices().then((prices) => {
        if (active) setFetchedPrices(prices);
      });
    }
    return () => {
      active = false;
    };
  }, [controlled, regularPricesProp]);

  const offer = controlled ? offerProp : fetched;
  if (!offer) return null;

  const discount = Number(offer.discount_percent);
  const regularPrices = regularPricesProp ?? fetchedPrices ?? { standard: 49, premium: 119 };
  // Icon may hold several emoji; show one so it never overlaps text.
  const icon = [...offer.icon.trim()][0] || '🎁';
  const content = (
    <>
      <span className="relative grid h-11 w-11 shrink-0 place-items-center overflow-hidden rounded-2xl bg-white/15 text-[22px] leading-none shadow-inner ring-1 ring-white/20" aria-hidden>
        {icon}
      </span>
      <span className="relative min-w-0 flex-1 text-left">
        <span className="block break-words text-[11px] font-extrabold uppercase leading-snug tracking-[0.08em] sm:tracking-[0.18em] text-amber-200">
          {offer.name} offer · {discount}% off
        </span>
        <span className="block break-words text-sm font-bold leading-snug text-white sm:text-base">
          {autoBannerText(discount, regularPrices.standard, regularPrices.premium)}
        </span>
        <span className="block break-words text-xs leading-snug text-white/75">
          Till {formatOfferEndDate(offer.ends_at)} · renewal at regular price
        </span>
      </span>
      {onOpenPlans && (
        <span className="relative flex shrink-0 items-center gap-0.5 rounded-full bg-amber-300 px-3 py-2 text-xs font-extrabold text-emerald-950 shadow">
          Buy now
          <ChevronRight className="h-4 w-4" aria-hidden />
        </span>
      )}
    </>
  );

  const className = `relative flex w-full items-center gap-3 overflow-hidden rounded-[24px] border border-amber-300/40 p-3.5 shadow-[0_18px_40px_-18px_rgba(0,0,0,0.55)] ${compact ? '' : 'sm:p-4'}`;
  const style = {
    background: `radial-gradient(circle at top right, rgba(251,191,36,0.35), transparent 45%), linear-gradient(135deg, ${offer.banner_color}, #052e22 130%)`,
  };

  if (!onOpenPlans) {
    return (
      <div className={className} style={style} role="note" aria-label={`${offer.name} offer`}>
        {content}
      </div>
    );
  }
  return (
    <button
      type="button"
      onClick={onOpenPlans}
      className={`${className} transition active:scale-[0.99]`}
      style={style}
      aria-label={`${offer.name} offer, ${discount}% off plans. Open plans.`}
    >
      {content}
    </button>
  );
};
