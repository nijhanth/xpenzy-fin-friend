import { useEffect, useState } from 'react';
import { CheckCircle2, Loader2, ShieldCheck, Star } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { StarRating } from './StarRating';
import { fetchMyReview, submitReview, REVIEW_MAX } from '@/lib/userReviews';
import { useToast } from '@/hooks/use-toast';

const LABELS = ['', 'Not good', 'Okay', 'Good', 'Very good', 'Excellent'];

/**
 * Settings → Review Xpenzy: tap stars, write a line, submit. Edit anytime.
 * Premium deep-emerald + gold card, matching the landing reviews panel.
 */
export const ReviewXpenzy = ({ displayName }: { displayName: string }) => {
  const { toast } = useToast();
  const [rating, setRating] = useState(0);
  const [text, setText] = useState('');
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    void fetchMyReview().then((mine) => {
      if (!active || !mine) return;
      setRating(mine.rating);
      setText(mine.review_text);
      setSaved(true);
    });
    return () => { active = false; };
  }, []);

  const submit = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await submitReview(rating, text, displayName);
      setSaved(true);
      toast({ title: 'Thank you ⭐', description: 'Your review is saved. It may show on xpenzy.in.' });
    } catch (e: any) {
      toast({
        title: 'Could not save review',
        description: e?.message === 'Tap the stars first' ? e.message : 'Check internet and try again.',
        variant: 'destructive',
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="relative overflow-hidden rounded-[28px] bg-gradient-to-br from-[#0a1f18] via-[#0d2b20] to-[#07130f] p-5 text-white shadow-xl shadow-emerald-950/25 ring-1 ring-emerald-300/20 sm:p-6">
      <div aria-hidden className="pointer-events-none absolute -top-20 right-[-3rem] h-48 w-48 rounded-full bg-amber-400/20 blur-3xl" />
      <div aria-hidden className="pointer-events-none absolute inset-x-8 top-0 h-px bg-gradient-to-r from-transparent via-amber-300/70 to-transparent" />

      <div className="relative">
        <div className="flex items-start gap-3.5">
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-amber-300 to-amber-500 shadow-lg shadow-amber-500/30">
            <Star className="h-6 w-6 fill-emerald-950 text-emerald-950" aria-hidden />
          </span>
          <div className="min-w-0">
            <p className="font-poppins text-lg font-bold leading-snug">How is Xpenzy for you?</p>
            <p className="mt-0.5 text-sm leading-relaxed text-emerald-50/70">
              Tap the stars. Your review helps new users trust Xpenzy.
            </p>
          </div>
          {saved && rating > 0 && (
            <span className="ml-auto inline-flex shrink-0 items-center gap-1 rounded-full border border-emerald-300/30 bg-emerald-400/15 px-2.5 py-1 text-xs font-semibold text-emerald-200">
              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden />
              Saved
            </span>
          )}
        </div>

        <div className="mt-5 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-3xl border border-white/12 bg-white/[0.07] px-3 py-2 backdrop-blur">
          <StarRating value={rating} onChange={(r) => { setRating(r); setSaved(false); }} size="lg" />
          {rating > 0 ? (
            <span className="rounded-full bg-gradient-to-r from-amber-300 to-amber-400 px-3 py-1 text-sm font-bold text-emerald-950 shadow">
              {LABELS[rating]}
            </span>
          ) : (
            <span className="text-sm font-medium text-emerald-50/70">Tap to rate</span>
          )}
        </div>

        <Textarea
          value={text}
          maxLength={REVIEW_MAX}
          rows={3}
          placeholder="Write your review (optional) — e.g. Safe per day helped me control spending"
          aria-label="Your review"
          onChange={(e) => { setText(e.target.value); setSaved(false); }}
          className="mt-4 resize-none rounded-3xl border-white/15 bg-white px-4 py-3.5 text-[15px] leading-relaxed text-emerald-950 shadow-inner placeholder:text-emerald-950/45 focus-visible:ring-amber-300"
        />

        <div className="mt-4 flex items-center gap-3">
          <Button
            className="h-12 flex-1 rounded-2xl bg-gradient-to-r from-amber-300 via-amber-400 to-yellow-300 font-poppins text-base font-bold text-emerald-950 shadow-lg shadow-amber-500/30 transition hover:from-amber-200 hover:to-yellow-200 active:scale-[0.99] disabled:opacity-50"
            disabled={busy || rating === 0}
            onClick={submit}
          >
            {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : saved ? 'Update review' : 'Submit review'}
          </Button>
          <span className="shrink-0 text-xs font-medium text-emerald-50/60">{text.length}/{REVIEW_MAX}</span>
        </div>

        <p className="mt-4 flex items-start gap-1.5 text-xs leading-relaxed text-emerald-50/65">
          <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-300" aria-hidden />
          Your first name and review may show on xpenzy.in. Email and money data never show.
        </p>
      </div>
    </div>
  );
};
