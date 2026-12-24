// Plain sign-in error wording. A network failure ("Failed to fetch" on
// Chrome/Android, "Load failed" on Safari/iOS) means the password was
// never checked by the server — it must never read as a wrong password,
// and raw provider/network text must never reach the user.

export interface AuthErrorLike {
  message?: unknown;
  code?: unknown;
  name?: unknown;
  status?: unknown;
}

const text = (value: unknown): string => (typeof value === 'string' ? value : '');

export const isAuthNetworkError = (error: unknown): boolean => {
  if (!error || typeof error !== 'object') return false;
  const { message, code, name, status } = error as AuthErrorLike;
  // supabase-js wraps a failed fetch as AuthRetryableFetchError (status 0).
  if (text(name) === 'AuthRetryableFetchError' || status === 0) return true;
  if (text(code) === 'network_error' || text(code) === '0') return true;
  return /failed to fetch|load failed|fetch failed|network|timed out|timeout|abort|offline|connection/i
    .test(text(message));
};

export const friendlySignInError = (error: unknown): string => {
  const { message, code, status } = (error && typeof error === 'object' ? error : {}) as AuthErrorLike;
  const normalized = text(message).toLowerCase();
  const errorCode = text(code).toLowerCase();

  if (isAuthNetworkError(error)) {
    return 'Could not reach the Xpenzy server, so your password was not checked. Check your internet connection and tap Sign in again.';
  }
  if (errorCode === 'invalid_credentials' || normalized.includes('invalid login credentials')) {
    return 'Invalid email or password. Please check your details or use Forgot password to reset it.';
  }
  if (errorCode === 'email_not_confirmed' || normalized.includes('email not confirmed')) {
    return 'Please confirm your email address before signing in. Check your inbox for the verification code.';
  }
  if (errorCode.includes('rate_limit') || normalized.includes('rate limit') || status === 429) {
    return 'Too many sign-in attempts. Please wait a minute and try again.';
  }
  if (normalized.includes('invalid api key') || (typeof status === 'number' && status >= 500)) {
    return 'Sign in is temporarily unavailable. Please try again in a few minutes.';
  }
  return 'Sign in failed. Please try again.';
};
