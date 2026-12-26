import { useEffect, useState } from 'react';
import { BadgeCheck, Quote, Sparkles } from 'lucide-react';
import { StarRating } from './StarRating';
import { fetchPublicReviews, type ReviewsSummary } from '@/lib/userReviews';

/**
 * Landing "User reviews" — real reviews only, never fake ones.
 * Hidden until the reviews SQL is run / first review exists, so the
 * landing never shows an empty or invented rating.
 *
 * Premium look matches the landing hero / invoice identity:
 * deep emerald panel, gold stars, glass review cards.
 */
export const LandingReviews = () => {
  const [summary, setSummary] = useState<ReviewsSummary | null>(null);
  useEffect(() => {
    let active = true;
    void fetchPublicReviews().then((s) => { if (active) setSummary(s); });
    return () => { active = false; };
  }, []);

  if (!summary || summary.count === 0) return null;

  const shown = summary.reviews.slice(0, 6);

  return (
    <section id="reviews" className="relative overflow-hidden py-14 sm:py-20">
      <div className="container mx-auto px-4 sm:px-6">
        <div className="relative overflow-hidden rounded-[32px] bg-gradient-to-br from-[#0a1f18] via-[#0d2b20] to-[#07130f] px-5 py-10 text-white shadow-2xl shadow-emerald-950/25 ring-1 ring-emerald-300/20 sm:px-10 sm:py-14">
          {/* Gold / emerald glow, same family as the hero art */}
          <div aria-hidden className="pointer-events-none absolute -top-28 right-[-4rem] h-72 w-72 rounded-full bg-amber-400/20 blur-3xl" />
          <div aria-hidden className="pointer-events-none absolute -bottom-32 left-[-4rem] h-72 w-72 rounded-full bg-emerald-400/20 blur-3xl" />
          <div aria-hidden className="pointer-events-none absolute inset-x-10 top-0 h-px bg-gradient-to-r from-transparent via-amber-300/70 to-transparent" />

          <div className="relative text-center">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-300/30 bg-amber-300/10 px-3.5 py-1.5 text-xs font-semibold uppercase tracking-[0.14em] text-amber-200">
              <Sparkles className="h-3.5 w-3.5" aria-hidden />
              User reviews
            </span>
            <h2 className="mt-5 font-poppins text-3xl font-bold leading-tight sm:text-4xl">
              Loved by{' '}
              <span className="bg-gradient-to-r from-amber-200 via-amber-400 to-yellow-200 bg-clip-text text-transparent">
                Xpenzy users
              </span>
            </h2>
            <p className="mx-auto mt-3 max-w-xl text-sm leading-relaxed text-emerald-50/70 sm:text-base">
              Real reviews from people tracking their money with Xpenzy.
            </p>

            <div className="mx-auto mt-7 flex w-fit max-w-full flex-wrap items-center justify-center gap-x-4 gap-y-2 rounded-full border border-white/15 bg-white/[0.07] px-5 py-3 shadow-inner backdrop-blur">
              <span className="font-poppins text-3xl font-bold leading-none text-amber-300">
                {summary.average.toFixed(1)}
              </span>
              <span className="flex flex-col items-start gap-1">
                <StarRating value={summary.average} size="md" />
                <span className="text-xs font-medium text-emerald-50/75">
                  {summary.count} review{summary.count === 1 ? '' : 's'} · from signed-in users
                </span>
              </span>
            </div>
          </div>

          {shown.length > 0 && (
            <div className="relative mx-auto mt-10 grid max-w-5xl gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {shown.map((review, i) => {
                const name = (review.display_name || 'Xpenzy user').trim() || 'Xpenzy user';
                const initial = name.charAt(0).toUpperCase();
                const text = review.review_text?.trim();
                return (
                  <article
                    key={`${name}-${review.created_at ?? i}`}
                    style={{ animationDelay: `${i * 90}ms` }}
                    className="feature-card group min-w-0 rounded-3xl border border-white/12 bg-white/[0.07] p-5 shadow-lg shadow-black/20 backdrop-blur transition duration-300 hover:-translate-y-1 hover:border-amber-300/35 hover:bg-white/[0.1]"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <StarRating value={review.rating} size="sm" />
                      <Quote className="h-5 w-5 shrink-0 text-amber-300/50 transition group-hover:text-amber-300/80" aria-hidden />
                    </div>
                    <p className="mt-4 break-words leading-relaxed text-emerald-50/95">
                      {text ? `“${text}”` : `Rated Xpenzy ${review.rating} out of 5 stars.`}
                    </p>
                    <div className="mt-5 flex items-center gap-3 border-t border-white/10 pt-4">
                      <span
                        aria-hidden
                        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-amber-300 to-amber-500 font-poppins text-base font-bold text-emerald-950 shadow-md shadow-amber-500/25"
                      >
                        {initial}
                      </span>
                      <span className="min-w-0">
                        <span className="block truncate font-semibold text-white">{name}</span>
                        <span className="flex items-center gap-1 text-xs text-emerald-50/65">
                          <BadgeCheck className="h-3.5 w-3.5 shrink-0 text-emerald-300" aria-hidden />
                          Xpenzy user
                        </span>
                      </span>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </section>
  );
};
