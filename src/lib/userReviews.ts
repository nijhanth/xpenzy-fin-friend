import { supabase } from '@/integrations/supabase/client';

export interface UserReview {
  display_name: string;
  rating: number;
  review_text: string;
  created_at: string;
}
export interface ReviewsSummary {
  average: number;
  count: number;
  reviews: UserReview[];
}

export const REVIEW_MAX = 300;

export function validateReview(rating: number, text: string): string | null {
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) return 'Tap the stars first';
  if (text.trim().length > REVIEW_MAX) return `Keep it under ${REVIEW_MAX} letters`;
  return null;
}

export function averageRating(ratings: number[]): number {
  const valid = ratings.filter((r) => r >= 1 && r <= 5);
  if (!valid.length) return 0;
  return Math.round((valid.reduce((a, b) => a + b, 0) / valid.length) * 10) / 10;
}

/** Public reviews for the landing page. Returns null until the SQL is run. */
export async function fetchPublicReviews(): Promise<ReviewsSummary | null> {
  try {
    const { data, error } = await (supabase.rpc as any)('public_reviews', { p_limit: 12 });
    if (error || !data) return null;
    const reviews: UserReview[] = Array.isArray(data.reviews) ? data.reviews : [];
    return {
      average: Number(data.average) || averageRating(reviews.map((r) => r.rating)),
      count: Number(data.count) || reviews.length,
      reviews,
    };
  } catch {
    return null;
  }
}

export async function fetchMyReview(): Promise<UserReview | null> {
  try {
    const { data, error } = await (supabase.rpc as any)('my_review');
    if (error || !data) return null;
    return data as UserReview;
  } catch {
    return null;
  }
}

/** One review per user; submitting again edits it. Name shown is first name only. */
export async function submitReview(rating: number, text: string, displayName: string): Promise<void> {
  const problem = validateReview(rating, text);
  if (problem) throw new Error(problem);
  const firstName = (displayName || 'Xpenzy user').trim().split(/\s+/)[0].slice(0, 30) || 'Xpenzy user';
  const { error } = await (supabase.rpc as any)('submit_review', {
    p_rating: rating,
    p_review_text: text.trim(),
    p_display_name: firstName,
  });
  if (error) throw error;
}
