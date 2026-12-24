import { useEffect, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import {
  fetchLiveFestivalOffer,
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
}: {
  offer?: FestivalOffer | null;
  onOpenPlans?: () => void;
  compact?: boolean;
}) => {
  const [fetched, setFetched] = useState<FestivalOffer | null>(null);
  const controlled = offerProp !== undefined;

  useEffect(() => {
    if (controlled) return;
    let active = true;
    void fetchLiveFestivalOffer().then((offer) => {
      if (active) setFetched(offer);
    });
    return () => {
      active = false;
    };
  }, [controlled]);

  const offer = controlled ? offerProp : fetched;
  if (!offer) return null;

  const discount = Number(offer.discount_percent);
  // Christmas & New Year: payment opens later, so Notify me locks the
  // price (Rs.29 / Rs.71) for the account instead of charging now.
  const isChristmasLock = offer.festival_key === 'christmas-new-year';
  const content = (
    <>
      <span className="relative grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-white/15 text-[22px] leading-none shadow-inner" aria-hidden>
        {offer.icon}
      </span>
      <span className="relative min-w-0 flex-1 text-left">
        <span className="block truncate text-[11px] font-extrabold uppercase tracking-[0.18em] text-amber-200">
          {offer.name} offer · {discount}% off
        </span>
        <span className="block truncate text-sm font-bold text-white">
          {offer.banner_text || `${discount}% off Standard & Premium`}
        </span>
        <span className="block text-xs text-white/75">
          {isChristmasLock
            ? `Tap Notify me before ${formatOfferEndDate(offer.ends_at)} to lock ₹29 / ₹71 — pay when payments open`
            : `Till ${formatOfferEndDate(offer.ends_at)} · renewal at regular price`}
        </span>
      </span>
      {onOpenPlans && <ChevronRight className="relative h-5 w-5 shrink-0 text-white/80" aria-hidden />}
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
