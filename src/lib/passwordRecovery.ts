// Pure helpers for the forgot-password flow.
//
// Supabase recovery emails can arrive in three shapes depending on the
// project's email template and auth flow:
//   1. A link back to redirectTo with hash tokens:
//      /auth?mode=reset-password#access_token=...&type=recovery
//   2. A PKCE link back with a code:
//      /auth?mode=reset-password&code=...
//   3. An expired/used link back with an error:
//      /auth?mode=reset-password#error=access_denied&error_code=otp_expired
// The email may also contain a 6-digit code the user types instead.
// All shapes must land on "set new password" (or a plain retry screen),
// never silently sign the user into the app.

export interface PasswordRecoveryLink {
  /** This URL came from a password-reset email. */
  isRecovery: boolean;
  /** The link itself reported an error (expired / already used). */
  hasError: boolean;
  errorCode: string;
  /** PKCE code to exchange for a recovery session, if present. */
  code: string;
}

const params = (value: string): URLSearchParams =>
  new URLSearchParams(String(value || '').replace(/^[?#]/, ''));

export const parsePasswordRecoveryLink = (
  search: string,
  hash: string,
): PasswordRecoveryLink => {
  const query = params(search);
  const fragment = params(hash);
  const get = (key: string) => fragment.get(key) || query.get(key) || '';

  const mode = query.get('mode') || '';
  const type = get('type');
  const errorCode = get('error_code');
  const hasError = Boolean(get('error') || errorCode);
  const code = query.get('code') || '';

  const isRecovery =
    mode === 'reset-password'
    || type === 'recovery'
    // Old reset links redirected to plain /auth with only an error.
    // Signup confirmation redirects to /?confirmed=1, so an auth-page
    // otp_expired error is a dead recovery link.
    || errorCode === 'otp_expired';

  return { isRecovery, hasError: isRecovery && hasError, errorCode, code: isRecovery ? code : '' };
};

export const RESET_LINK_EXPIRED_MESSAGE =
  'This reset link has expired or was already used. Request a new reset email and try again.';

// Never reveal whether an account exists for the email, and never show
// raw provider/config errors to the user.
export const friendlyResetRequestError = (error: unknown): string => {
  const code = String((error as { code?: unknown })?.code || '').toLowerCase();
  const message = String((error as { message?: unknown })?.message || '').toLowerCase();
  if (
    code === 'over_email_send_rate_limit'
    || message.includes('rate limit')
    || message.includes('too many')
    || message.includes('for security purposes')
  ) {
    return 'Too many reset emails were requested. Wait a few minutes, then try again.';
  }
  if (message.includes('fetch') || message.includes('network') || message.includes('offline')) {
    return 'Check your internet connection and try again.';
  }
  return 'We could not send the reset email. Check the email address and try again.';
};

export const isExpiredRecoveryError = (error: unknown): boolean => {
  const code = String((error as { code?: unknown })?.code || '').toLowerCase();
  const message = String((error as { message?: unknown })?.message || '').toLowerCase();
  return (
    code === 'otp_expired'
    || code === 'session_expired'
    || code === 'session_not_found'
    || message.includes('expired')
    || message.includes('invalid or has expired')
    || message.includes('auth session missing')
    || message.includes('session missing')
    || message.includes('jwt expired')
  );
};

export const friendlySetPasswordError = (error: unknown): string => {
  const code = String((error as { code?: unknown })?.code || '').toLowerCase();
  const message = String((error as { message?: unknown })?.message || '').toLowerCase();
  if (isExpiredRecoveryError(error)) return RESET_LINK_EXPIRED_MESSAGE;
  if (code === 'same_password' || message.includes('same as the old password') || message.includes('different from the old password')) {
    return 'Choose a password different from your old password.';
  }
  if (code === 'weak_password' || message.includes('password should be') || message.includes('weak')) {
    return 'That password is too weak. Use at least 8 characters with letters and numbers.';
  }
  if (message.includes('fetch') || message.includes('network') || message.includes('offline')) {
    return 'Check your internet connection and try again.';
  }
  return 'We could not update your password. Try again, or request a new reset email.';
};
