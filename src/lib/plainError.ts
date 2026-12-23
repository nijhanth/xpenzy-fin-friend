// User-facing save errors. Server/Postgres messages (ambiguous column,
// constraint names, SQLSTATEs, schema-cache text) must never reach a
// toast: they read as a crash and tell the user nothing they can act on.
// Plain validation messages written for users ("Enter a valid quantity…")
// pass through unchanged; everything technical becomes one calm sentence.

const TECHNICAL = /ambiguous|column reference|relation .* does not exist|constraint|duplicate key|violates|invalid input syntax|operator does not exist|function .* does not exist|schema cache|pgrst\d+|sqlstate|postgres|plpgsql|row-level security|permission denied for|jwt|invalid uuid|operator is not unique|could not find the function|syntax error at or near|undefined_column|undefined_table|undefined_function/i;

export const plainSaveError = (
  error: unknown,
  fallback = 'Something went wrong while saving. Nothing was duplicated — please try again.',
): string => {
  const message = error instanceof Error
    ? error.message
    : (typeof error === 'object' && error !== null && 'message' in error
      && typeof (error as { message?: unknown }).message === 'string'
      ? (error as { message: string }).message
      : '');
  const code = (typeof error === 'object' && error !== null && 'code' in error)
    ? String((error as { code?: unknown }).code ?? '')
    : '';

  if (/failed to fetch|load failed|network|timed?\s?out/i.test(message)) {
    return 'No connection right now. Check your internet, then try again.';
  }
  if (/authentication is required|not authenticated|jwt|session.*expired/i.test(message) || code === '28000') {
    return 'Your sign-in needs refreshing. Sign in again, then retry.';
  }
  if (/duplicate key|already exists|unique constraint/i.test(message) || code === '23505') {
    return 'This was already saved. Refresh the page to see it — do not add it again.';
  }
  if (/foreign key|not present in table/i.test(message) || code === '23503') {
    return 'Something this entry links to is no longer in your account. Refresh and try again.';
  }
  if (TECHNICAL.test(message) || /^(22|23|42|PGRST)/.test(code)) {
    return fallback;
  }
  // Short, human validation text from our own RPCs/forms is safe to show.
  if (message && message.length <= 180 && !/[{}<>]|::|_id\b|_at\b/.test(message)) {
    return message;
  }
  return fallback;
};
