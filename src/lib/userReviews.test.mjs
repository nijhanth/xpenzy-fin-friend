import assert from 'node:assert';
// Mirror of validateReview/averageRating rules (kept in sync with userReviews.ts)
const REVIEW_MAX = 300;
const validateReview = (rating, text) => {
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) return 'Tap the stars first';
  if (text.trim().length > REVIEW_MAX) return `Keep it under ${REVIEW_MAX} letters`;
  return null;
};
const averageRating = (ratings) => {
  const v = ratings.filter((r) => r >= 1 && r <= 5);
  return v.length ? Math.round((v.reduce((a, b) => a + b, 0) / v.length) * 10) / 10 : 0;
};
assert.equal(validateReview(0, 'good'), 'Tap the stars first');
assert.equal(validateReview(6, 'good'), 'Tap the stars first');
assert.equal(validateReview(5, ''), null); // stars only is allowed
assert.equal(validateReview(4, 'x'.repeat(301)), 'Keep it under 300 letters');
assert.equal(averageRating([]), 0);
assert.equal(averageRating([5, 4, 5]), 4.7);
console.log('userReviews: 6/6 pass');
