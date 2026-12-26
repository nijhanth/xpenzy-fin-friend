import { useState, useEffect, useRef } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { hasSupabaseConfig, supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Checkbox } from '@/components/ui/checkbox';
import { captureLead, saveUserSource } from '@/lib/visitorSource';
import { InputOTP, InputOTPGroup, InputOTPSlot } from '@/components/ui/input-otp';
import { useToast } from '@/hooks/use-toast';
import { FinanceLogo } from '@/components/ui/finance-logo';
import { LegalDialog, type LegalPageType } from '@/components/ui/legal-dialog';
import {
  Eye,
  EyeOff,
  Mail,
  Lock,
  User,
  ArrowLeft,
  CheckCircle2,
  ShieldCheck,
} from 'lucide-react';
import { z } from 'zod';
import {
  RESET_LINK_EXPIRED_MESSAGE,
  friendlyResetRequestError,
  friendlySetPasswordError,
  isExpiredRecoveryError,
  parsePasswordRecoveryLink,
} from '@/lib/passwordRecovery';
import { friendlySignInError } from '@/lib/authErrors';

// Validation schemas
const emailSchema = z.string().trim().email('Invalid email format').max(255);
const passwordSchema = z
  .string()
  .min(8, 'Password must be at least 8 characters')
  .max(128, 'Password must be less than 128 characters');
const nameSchema = z
  .string()
  .trim()
  .min(2, 'Name must be at least 2 characters')
  .max(100, 'Name must be less than 100 characters');

type View =
  | 'entry'
  | 'signin'
  | 'signup'
  | 'signup-otp'
  | 'forgot-email'
  | 'forgot-otp'
  | 'forgot-reset'
  | 'forgot-link-error'
  | 'forgot-success';

const EMAIL_OTP_LENGTH = 6;
const PENDING_SIGNUP_EMAIL_KEY = 'xpenzy:pending-signup-email';

const getConfirmationEmailErrorMessage = (message: string) =>
  message.toLowerCase().includes('error sending confirmation email')
    ? 'Supabase could not send the confirmation email. Check SMTP settings in the Supabase project used by this environment, then try again. If the account was created, retry signup to request another code.'
    : message;

const getPendingSignupEmail = () => {
  try { return window.localStorage.getItem(PENDING_SIGNUP_EMAIL_KEY) || window.sessionStorage.getItem(PENDING_SIGNUP_EMAIL_KEY) || ''; } catch { return ''; }
};

const savePendingSignupEmail = (value: string) => {
  try { window.localStorage.setItem(PENDING_SIGNUP_EMAIL_KEY, value); } catch { /* Storage may be unavailable in private browsing. */ }
  try { window.sessionStorage.setItem(PENDING_SIGNUP_EMAIL_KEY, value); } catch { /* ignore */ }
};

const clearPendingSignupEmail = () => {
  try { window.localStorage.removeItem(PENDING_SIGNUP_EMAIL_KEY); } catch { /* ignore */ }
  try { window.sessionStorage.removeItem(PENDING_SIGNUP_EMAIL_KEY); } catch { /* ignore */ }
};

const isAlreadyRegisteredError = (error: any) => {
  const code = String(error?.code || '').toLowerCase();
  const message = String(error?.message || '').toLowerCase();
  return code === 'user_already_exists' || code === 'email_exists' || code === 'identity_already_exists'
    || message.includes('user already registered') || message.includes('already registered')
    || message.includes('email already exists') || message.includes('user already exists');
};
const isEmailNotConfirmedError = (error: any) => {
  const code = String(error?.code || '').toLowerCase();
  const message = String(error?.message || '').toLowerCase();
  return code === 'email_not_confirmed' || message.includes('email not confirmed') || message.includes('not confirmed');
};

interface AuthProps {
  onAuthSuccess: () => void;
}

const AuthShell = ({
  children,
  onHome,
  wide = false,
}: {
  children: React.ReactNode;
  onHome: () => void;
  wide?: boolean;
}) => (
  <div className="min-h-screen min-h-[100svh] relative overflow-x-hidden bg-[radial-gradient(ellipse_at_top_left,_hsl(var(--primary)/.16),_transparent_42%),linear-gradient(135deg,hsl(var(--background)),hsl(var(--secondary)/.55))] font-inter">
    <div
      className={`relative z-10 min-h-screen min-h-[100svh] flex ${
        wide ? 'items-start' : 'items-center'
      } justify-center px-4 pt-[max(2rem,env(safe-area-inset-top))] pb-[max(2rem,env(safe-area-inset-bottom))]`}
    >
      <div className={`w-full ${wide ? 'max-w-6xl' : 'max-w-md'}`}>
        <div className="text-center mb-7">
          <button type="button" onClick={onHome} className="inline-flex flex-col items-center justify-center hover:opacity-80 transition-opacity">
            <FinanceLogo className="w-[72px] h-[72px] mb-3 drop-shadow-lg" />
            <span className="text-[32px] leading-none font-bold text-foreground tracking-[-0.02em]">Xpenzy</span>
          </button>
          <p className="text-[15px] text-muted-foreground mt-2.5">Your money, made clearer. <span className="text-primary font-semibold">Start on the Free plan.</span></p>
        </div>
        <div className="auth-card rounded-[28px] p-7 sm:p-9 bg-card/95 backdrop-blur border border-border/70 shadow-[0_30px_80px_-20px_rgba(0,0,0,0.35)] ring-1 ring-primary/10">{children}</div>
        <p className="text-center mt-5 text-xs text-muted-foreground">Secure account access · No payment details needed</p>
      </div>
    </div>
  </div>
);

export const Auth = ({ onAuthSuccess }: AuthProps) => {
  const [searchParams] = useSearchParams();
  const requestedView = searchParams.get('mode');
  // Capture the reset-link shape before anything cleans the URL. A reset
  // link creates a session, so without this the user would be signed
  // straight into the app and never asked for a new password.
  const [recoveryLink] = useState(() =>
    parsePasswordRecoveryLink(window.location.search, window.location.hash));
  const [view, setView] = useState<View>(() => recoveryLink.hasError
    ? 'forgot-link-error'
    : recoveryLink.isRecovery
      ? 'forgot-reset'
      : getPendingSignupEmail()
        ? 'signup-otp'
        : requestedView === 'signup' ? 'signup' : requestedView === 'signin' ? 'signin' : 'entry');
  // 'checking' while a reset link's session is being confirmed; the
  // set-password form stays disabled until it is 'ready'.
  const [recoveryStatus, setRecoveryStatus] = useState<'checking' | 'ready' | 'error'>(
    () => (recoveryLink.isRecovery && !recoveryLink.hasError ? 'checking' : 'ready'),
  );

  // Sign in / sign up fields
  const [email, setEmail] = useState(getPendingSignupEmail);
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [signupOtp, setSignupOtp] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [acceptTerms, setAcceptTerms] = useState(false);
  const [legalDialog, setLegalDialog] = useState<LegalPageType | null>(null);

  // Inline errors
  const [errors, setErrors] = useState<Record<string, string>>({});

  // Forgot password state
  const [resetEmail, setResetEmail] = useState('');
  const [otp, setOtp] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [resendCooldown, setResendCooldown] = useState(0);
  const cooldownRef = useRef<number | null>(null);
  const isVerifyingRecoveryOtp = useRef(false);

  const [showPassword, setShowPassword] = useState(false);
  const [offerConsent,setOfferConsent]=useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);

  const { signUp, signIn, user } = useAuth();
  const { toast } = useToast();
  const navigate = useNavigate();
  const requireSupabaseConfig = (field: string) => {
    if (hasSupabaseConfig) return true;
    const message = import.meta.env.DEV
      ? 'Local development is isolated from live data. Start a local Supabase instance or set VITE_DEV_SUPABASE_URL and VITE_DEV_SUPABASE_PUBLISHABLE_KEY to a separate development project, then restart the dev server.'
      : 'Supabase is not configured for this Lovable deployment. Add VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY in the project environment, then rebuild and publish.';
    setErrors({ [field]: message });
    return false;
  };

  useEffect(() => {
    if (user) void saveUserSource(user.id,user.email??null);
    if (user && view !== 'forgot-reset' && view !== 'forgot-link-error' && view !== 'forgot-success' && !isVerifyingRecoveryOtp.current) {
      onAuthSuccess();
    }
  }, [user, view, onAuthSuccess]);

  // Reset-link landing: confirm the recovery session (hash tokens are
  // picked up by the Supabase client, a PKCE code is exchanged here),
  // then show set-new-password. Expired/used links get a plain retry.
  useEffect(() => {
    if (!recoveryLink.isRecovery) return;
    // Remove tokens/code/error from the address bar so they are not kept
    // in history or screenshots; the session is already stored.
    const cleanUrl = () => window.history.replaceState(null, '', '/auth?mode=reset-password');
    if (recoveryLink.hasError) {
      cleanUrl();
      setRecoveryStatus('error');
      return;
    }
    let cancelled = false;
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (cancelled) return;
      if (event === 'PASSWORD_RECOVERY' || (session && recoveryLink.code)) {
        setRecoveryStatus('ready');
        setView('forgot-reset');
      }
    });
    const confirm = async () => {
      try {
        if (recoveryLink.code) {
          const { error } = await supabase.auth.exchangeCodeForSession(recoveryLink.code);
          if (cancelled) return;
          if (error) {
            setRecoveryStatus('error');
            setView('forgot-link-error');
            return;
          }
        } else {
          // Hash-token link: the client stores the session on load.
          // Give it a moment, then require a real session.
          for (let attempt = 0; attempt < 10 && !cancelled; attempt += 1) {
            const { data: { session } } = await supabase.auth.getSession();
            if (session) break;
            await new Promise((resolve) => window.setTimeout(resolve, 300));
          }
          const { data: { session } } = await supabase.auth.getSession();
          if (cancelled) return;
          if (!session) {
            setRecoveryStatus('error');
            setView('forgot-link-error');
            return;
          }
        }
        if (!cancelled) {
          setRecoveryStatus('ready');
          setView('forgot-reset');
        }
      } catch {
        if (!cancelled) {
          setRecoveryStatus('error');
          setView('forgot-link-error');
        }
      } finally {
        if (!cancelled) cleanUrl();
      }
    };
    void confirm();
    return () => {
      cancelled = true;
      subscription.unsubscribe();
    };
    // Runs once for the link this page was opened with.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    return () => {
      if (cooldownRef.current) window.clearInterval(cooldownRef.current);
    };
  }, []);

  const startCooldown = (seconds = 120) => {
    setResendCooldown(seconds);
    if (cooldownRef.current) window.clearInterval(cooldownRef.current);
    cooldownRef.current = window.setInterval(() => {
      setResendCooldown((s) => {
        if (s <= 1) {
          if (cooldownRef.current) window.clearInterval(cooldownRef.current);
          return 0;
        }
        return s - 1;
      });
    }, 1000);
  };

  const goTo = (next: View) => {
    setErrors({});
    setView(next);
  };

  const openSignupOtp = (targetEmail: string, notice?: string) => {
    setSignupOtp('');
    savePendingSignupEmail(targetEmail.trim());
    goTo('signup-otp');
    if (notice) setErrors({ signupOtp: notice });
  };

  // Resend signup verification. Returns: 'sent' | 'confirmed' | 'rate-limited' | 'error'
  const resendSignupVerification = async (targetEmail: string) => {
    const { error } = await supabase.auth.resend({
      type: 'signup',
      email: targetEmail.trim(),
      options: { emailRedirectTo: window.location.origin + '/?confirmed=1' },
    });
    if (!error) return { status: 'sent' as const, message: '' };
    const code = String((error as any).code || '');
    const message = String(error.message || '');
    if (message.toLowerCase().includes('already confirmed') || code === 'user_already_exists') {
      return { status: 'confirmed' as const, message: 'This email is already verified. Please sign in.' };
    }
    if (code === 'over_email_send_rate_limit' || message.toLowerCase().includes('rate limit') || message.toLowerCase().includes('too many')) {
      return { status: 'rate-limited' as const, message: 'A code was sent recently. Enter that code, or wait a while and resend.' };
    }
    return { status: 'error' as const, message: getConfirmationEmailErrorMessage(message) };
  };

  const guideExistingSignup = async (targetEmail: string) => {
    const result = await resendSignupVerification(targetEmail);
    if (result.status === 'confirmed') {
      clearPendingSignupEmail();
      goTo('signin');
      setErrors({ form: result.message });
      toast({ title: 'Already verified', description: result.message });
      return;
    }
    startCooldown(120);
    openSignupOtp(targetEmail, result.status === 'sent' ? undefined : result.message);
    toast({
      title: result.status === 'sent' ? 'Account already started' : 'Verify your email',
      description: result.status === 'sent'
        ? 'This email already signed up but is not verified. We sent a new code — enter it to finish.'
        : result.message,
    });
  };

  // ---------- Sign In ----------
  const handleSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!requireSupabaseConfig('form')) return;
    const fieldErrors: Record<string, string> = {};
    const emailRes = emailSchema.safeParse(email);
    if (!emailRes.success) fieldErrors.email = emailRes.error.errors[0].message;
    if (!password) fieldErrors.password = 'Password is required';
    setErrors(fieldErrors);
    if (Object.keys(fieldErrors).length) return;

    setIsLoading(true);
    try {
      const { error } = await signIn(email.trim(), password);
      if (error && isEmailNotConfirmedError(error)) {
        await guideExistingSignup(email.trim());
        return;
      }
      if (error) {
        // Never show raw "Failed to fetch": a network failure means the
        // password was not checked, not that it was wrong.
        const friendly = friendlySignInError(error);
        setErrors({ form: friendly });
        toast({ variant: 'destructive', title: 'Sign In Failed', description: friendly });
      } else {
        toast({ title: 'Welcome back!', description: 'You have successfully signed in.' });
      }
    } catch (error) {
      const friendly = friendlySignInError(error);
      setErrors({ form: friendly });
      toast({ variant: 'destructive', title: 'Sign In Failed', description: friendly });
    } finally {
      setIsLoading(false);
    }
  };

  // ---------- Sign Up ----------
  const handleSignUp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!requireSupabaseConfig('form')) return;
    const fieldErrors: Record<string, string> = {};
    const nameRes = nameSchema.safeParse(displayName);
    const emailRes = emailSchema.safeParse(email);
    const passRes = passwordSchema.safeParse(password);
    if (!nameRes.success) fieldErrors.name = nameRes.error.errors[0].message;
    if (!emailRes.success) fieldErrors.email = emailRes.error.errors[0].message;
    if (!passRes.success) fieldErrors.password = passRes.error.errors[0].message;
    if (password !== confirmPassword) fieldErrors.confirmPassword = 'Passwords do not match';
    if (!acceptTerms) fieldErrors.terms = 'You must accept the terms';
    setErrors(fieldErrors);
    if (Object.keys(fieldErrors).length) return;

    setIsLoading(true);
    try {
      const { error, user: signupUser, session } = await signUp(email.trim(), password, displayName.trim());
      if(offerConsent){void captureLead(email.trim(),'incomplete_signup',true).catch(()=>{});}
      if(session&&signupUser){void saveUserSource(signupUser.id,signupUser.email??email.trim());}
      const isExistingSignup = Boolean(isAlreadyRegisteredError(error) || signupUser?.identities?.length === 0);

      if (error && !isExistingSignup) {
        const code = 'code' in error ? String(error.code) : '';
        const friendly = code === 'email_address_not_authorized'
          ? 'Supabase blocked delivery to this address. Configure custom SMTP in Supabase Auth settings.'
          : code === 'over_email_send_rate_limit'
            ? 'Supabase email limit reached. Wait before requesting another code, or configure custom SMTP.'
            : error.message.includes('User already registered')
              ? 'An account with this email already exists'
              : getConfirmationEmailErrorMessage(error.message);
        setErrors({ form: friendly });
        toast({ variant: 'destructive', title: 'Sign Up Failed', description: friendly });
        return;
      }

      if (session) {
        clearPendingSignupEmail();
        toast({ title: 'Account created', description: 'Your email is verified and your account is ready.' });
        return;
      }

      if (isExistingSignup) {
        await guideExistingSignup(email.trim());
        return;
      }

      if (!signupUser) {
        const friendly = 'We could not start signup. Please try again.';
        setErrors({ form: friendly });
        toast({ variant: 'destructive', title: 'Sign Up Failed', description: friendly });
        return;
      }

      setSignupOtp('');
      savePendingSignupEmail(email.trim());
      startCooldown(120);
      toast({ title: 'Check your email', description: `Enter the ${EMAIL_OTP_LENGTH}-digit code we emailed you to finish signing up.` });
      goTo('signup-otp');
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Check your connection and try again.';
      setErrors({ form: message });
      toast({ variant: 'destructive', title: 'Sign Up Failed', description: message });
    } finally {
      setIsLoading(false);
    }
  };

  const handleVerifySignupOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (signupOtp.length !== EMAIL_OTP_LENGTH) {
      setErrors({ signupOtp: `Enter the ${EMAIL_OTP_LENGTH}-digit code from your email.` });
      return;
    }
    setIsLoading(true);
    try {
      let { error } = await supabase.auth.verifyOtp({ email: email.trim(), token: signupOtp, type: 'signup' });
      if (error) {
        const fallback = await supabase.auth.verifyOtp({ email: email.trim(), token: signupOtp, type: 'email' });
        if (!fallback.error) error = null;
      }
      if (error) {
        setErrors({ signupOtp: 'That code is invalid or expired. Request a new code and try again.' });
        toast({ variant: 'destructive', title: 'Email verification failed', description: error.message });
        return;
      }
      toast({ title: 'Email verified', description: 'Your account is ready.' });
      clearPendingSignupEmail();
      onAuthSuccess();
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Check your connection and try again.';
      setErrors({ signupOtp: message });
    } finally {
      setIsLoading(false);
    }
  };

  const handleResendSignupOtp = async () => {
    if (resendCooldown > 0 || isLoading) return;
    if (!emailSchema.safeParse(email).success) { setErrors({ signupOtp: 'Enter a valid email first.' }); return; }
    setIsLoading(true);
    setErrors({});
    try {
      const result = await resendSignupVerification(email.trim());
      if (result.status === 'confirmed') {
        clearPendingSignupEmail();
        goTo('signin');
        setErrors({ form: result.message });
        toast({ title: 'Already verified', description: result.message });
        return;
      }
      startCooldown(120);
      if (result.status === 'sent') {
        toast({ title: 'New code sent', description: 'Check your inbox and spam folder.' });
      } else {
        setErrors({ signupOtp: result.message });
        toast({ variant: 'destructive', title: 'Could not resend code', description: result.message });
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Check your connection and try again.';
      setErrors({ signupOtp: message });
    } finally {
      setIsLoading(false);
    }
  };

  const handleVerifyExistingSignup = async () => {
    if (!emailSchema.safeParse(email).success) {
      setErrors({ email: 'Enter your signup email, then tap verify.' });
      return;
    }
    setIsLoading(true);
    try { await guideExistingSignup(email.trim()); }
    finally { setIsLoading(false); }
  };

  // ---------- Forgot Password: Send OTP ----------
  const sendResetOtp = async (emailToUse: string) => {
    if (!requireSupabaseConfig('resetEmail')) return false;
    const emailRes = emailSchema.safeParse(emailToUse);
    if (!emailRes.success) {
      setErrors({ resetEmail: emailRes.error.errors[0].message });
      return false;
    }

    setIsLoading(true);
    setErrors({});
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(emailToUse.trim(), {
        redirectTo: window.location.origin + '/auth?mode=reset-password',
      });
      if (error) {
        // Plain message only: never reveal whether this email has an
        // account, and never show provider/config errors.
        const message = friendlyResetRequestError(error);
        setErrors({ resetEmail: message });
        toast({ variant: 'destructive', title: 'Could not send reset email', description: message });
        return false;
      }

      startCooldown(120);
      toast({ title: 'Check your email', description: 'If an account exists for this email, we sent a reset link and code. Check inbox and spam.' });
      return true;
    } catch (error) {
      const message = friendlyResetRequestError(error);
      setErrors({ resetEmail: message });
      toast({ variant: 'destructive', title: 'Could not send reset email', description: message });
      return false;
    } finally {
      setIsLoading(false);
    }
  };

  const handleSendOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    const ok = await sendResetOtp(resetEmail);
    if (ok) {
      setOtp('');
      goTo('forgot-otp');
    }
  };

  const handleResendOtp = async () => {
    if (resendCooldown > 0) return;
    await sendResetOtp(resetEmail);
  };

  // ---------- Forgot Password: Verify OTP ----------
  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (otp.length !== EMAIL_OTP_LENGTH) {
      setErrors({ otp: `Enter the ${EMAIL_OTP_LENGTH}-digit code` });
      return;
    }
    setIsLoading(true);
    isVerifyingRecoveryOtp.current = true;
    try {
      const { error } = await supabase.auth.verifyOtp({
        email: resetEmail.trim(),
        token: otp,
        type: 'recovery',
      });
      if (error) {
        setErrors({ otp: 'That code is invalid or expired. Check the latest email, or request a new code.' });
        toast({ variant: 'destructive', title: 'Verification failed', description: 'That code is invalid or expired.' });
        return;
      }
      setRecoveryStatus('ready');
      goTo('forgot-reset');
    } catch (error) {
      const message = friendlyResetRequestError(error);
      setErrors({ otp: message });
      toast({ variant: 'destructive', title: 'Verification failed', description: message });
    } finally {
      isVerifyingRecoveryOtp.current = false;
      setIsLoading(false);
    }
  };

  // ---------- Forgot Password: Set New Password ----------
  const handleSetNewPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    const fieldErrors: Record<string, string> = {};
    const passRes = passwordSchema.safeParse(newPassword);
    if (!passRes.success) fieldErrors.newPassword = passRes.error.errors[0].message;
    if (newPassword !== confirmNewPassword)
      fieldErrors.confirmNewPassword = 'Passwords do not match';
    setErrors(fieldErrors);
    if (Object.keys(fieldErrors).length) return;

    setIsLoading(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) {
        setRecoveryStatus('error');
        goTo('forgot-link-error');
        return;
      }
      const { error } = await supabase.auth.updateUser({ password: newPassword });
      if (error) {
        if (isExpiredRecoveryError(error)) {
          setRecoveryStatus('error');
          goTo('forgot-link-error');
          return;
        }
        const message = friendlySetPasswordError(error);
        setErrors({ form: message });
        toast({ variant: 'destructive', title: 'Update failed', description: message });
        return;
      }
      // Sign out so user logs in fresh with new password. Local scope only:
      // the supabase-js default ('global') would log out every other device.
      const loginEmail = resetEmail.trim() || session.user.email || email;
      await supabase.auth.signOut({ scope: 'local' });
      setEmail(loginEmail);
      setOtp('');
      setNewPassword('');
      setConfirmNewPassword('');
      goTo('forgot-success');
    } catch (error) {
      const message = friendlySetPasswordError(error);
      setErrors({ form: message });
      toast({ variant: 'destructive', title: 'Update failed', description: message });
    } finally {
      setIsLoading(false);
    }
  };

  // Stable layout component prevents form remounts while typing.
  const BackButton = ({ to }: { to: View }) => (
    <button
      type="button"
      onClick={() => {
        if (view === 'signup-otp' && to === 'signup') clearPendingSignupEmail();
        if (to === 'entry') navigate('/');
        else goTo(to);
      }}
      className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground mb-4 transition-colors"
    >
      <ArrowLeft className="h-4 w-4" /> Back
    </button>
  );

  // ---------- Views ----------
  if (view === 'entry') {
    return (
      <AuthShell onHome={() => navigate('/') }>
        <div className="space-y-4">
          <h2 className="text-2xl leading-snug font-bold tracking-[-0.01em] text-center text-foreground">Welcome</h2>
          <p className="text-center text-muted-foreground text-sm">
            Sign in or create an account to continue
          </p>
          <Button className="w-full mt-6 h-12 rounded-xl text-base font-semibold shadow-lg shadow-primary/25" onClick={() => goTo('signin')}>
            Sign In
          </Button>
          <Button
            variant="outline"
            className="w-full h-12 rounded-xl text-base font-semibold shadow-lg shadow-primary/25"
            onClick={() => goTo('signup')}
          >
            Sign Up
          </Button>
        </div>
      </AuthShell>
    );
  }

  if (view === 'signin') {
    return (
      <AuthShell onHome={() => navigate('/')}>
        <BackButton to="entry" />
        <h2 className="text-2xl leading-snug font-bold tracking-[-0.01em] text-foreground mb-2">Welcome back</h2>
        <p className="text-sm text-muted-foreground mb-6">Sign in to pick up where you left off.</p>
        <form onSubmit={handleSignIn} className="space-y-5" noValidate>
          <div className="space-y-2">
            <Label htmlFor="login-email">Email</Label>
            <div className="relative">
              <Mail className="absolute left-3.5 top-4 h-4 w-4 text-muted-foreground" />
              <Input
                id="login-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="pl-11 h-12 rounded-xl text-base"
                disabled={isLoading}
                autoComplete="email"
              />
            </div>
            {errors.email && <p className="text-sm text-destructive">{errors.email}</p>}
          </div>

          <div className="space-y-2">
            <div className="flex justify-between items-center">
              <Label htmlFor="login-password">Password</Label>
              <button
                type="button"
                onClick={() => {
                  setResetEmail(email);
                  goTo('forgot-email');
                }}
                className="-mr-2 inline-flex min-h-11 items-center px-2 text-sm font-semibold text-primary hover:underline"
              >
                Forgot password?
              </button>
            </div>
            <div className="relative">
              <Lock className="absolute left-3.5 top-4 h-4 w-4 text-muted-foreground" />
              <Input
                id="login-password"
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Your password"
                className="pl-11 pr-11 h-12 rounded-xl text-base"
                disabled={isLoading}
                autoComplete="current-password"
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                className="absolute right-3.5 top-4 h-4 w-4 text-muted-foreground hover:text-foreground"
              >
                {showPassword ? <EyeOff /> : <Eye />}
              </button>
            </div>
            {errors.password && (
              <p className="text-sm text-destructive">{errors.password}</p>
            )}
          </div>

          {errors.form && <p className="text-sm text-destructive">{errors.form}</p>}

          <Button type="submit" className="w-full h-12 rounded-xl text-base font-semibold shadow-lg shadow-primary/25" disabled={isLoading}>
            {isLoading ? 'Signing In...' : 'Sign In'}
          </Button>

          <p className="text-center text-sm text-muted-foreground">
            Don't have an account?{' '}
            <button
              type="button"
              onClick={() => goTo('signup')}
              className="text-primary hover:underline font-medium"
            >
              Sign up
            </button>
          </p>
        </form>
      </AuthShell>
    );
  }

  if (view === 'signup') {
    return (
      <AuthShell onHome={() => navigate('/')}>
        <BackButton to="entry" />
        <h2 className="text-2xl leading-snug font-bold tracking-[-0.01em] text-foreground mb-2">Create your free account</h2>
        <p className="text-sm text-muted-foreground mb-6">Start organizing your finances in just a minute.</p>
        <p className="mb-5 rounded-xl border border-emerald-600/25 bg-emerald-500/[0.06] p-3 text-sm text-foreground">
          You start on the <span className="font-semibold">Free plan · ₹0/month</span>. No card needed. Standard & Premium are open inside the app — one payment, no autopay.
        </p>
        <form onSubmit={handleSignUp} className="space-y-4" noValidate>
          <div className="space-y-2">
            <Label htmlFor="signup-name">Full Name</Label>
            <div className="relative">
              <User className="absolute left-3.5 top-4 h-4 w-4 text-muted-foreground" />
              <Input
                id="signup-name"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="Your name"
                className="pl-11 h-12 rounded-xl text-base"
                disabled={isLoading}
              />
            </div>
            {errors.name && <p className="text-sm text-destructive">{errors.name}</p>}
          </div>

          <div className="space-y-2">
            <Label htmlFor="signup-email">Email</Label>
            <div className="relative">
              <Mail className="absolute left-3.5 top-4 h-4 w-4 text-muted-foreground" />
              <Input
                id="signup-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="pl-11 h-12 rounded-xl text-base"
                disabled={isLoading}
                autoComplete="email"
              />
            </div>
            {errors.email && <p className="text-sm text-destructive">{errors.email}</p>}
          </div>

          <div className="space-y-2">
            <Label htmlFor="signup-password">Password</Label>
            <div className="relative">
              <Lock className="absolute left-3.5 top-4 h-4 w-4 text-muted-foreground" />
              <Input
                id="signup-password"
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="At least 8 characters"
                className="pl-11 pr-11 h-12 rounded-xl text-base"
                disabled={isLoading}
                autoComplete="new-password"
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                className="absolute right-3.5 top-4 h-4 w-4 text-muted-foreground hover:text-foreground"
              >
                {showPassword ? <EyeOff /> : <Eye />}
              </button>
            </div>
            {errors.password && (
              <p className="text-sm text-destructive">{errors.password}</p>
            )}
          </div>

          <div className="space-y-2">
            <Label htmlFor="confirm-password">Confirm Password</Label>
            <div className="relative">
              <Lock className="absolute left-3.5 top-4 h-4 w-4 text-muted-foreground" />
              <Input
                id="confirm-password"
                type={showConfirmPassword ? 'text' : 'password'}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Re-enter password"
                className="pl-11 pr-11 h-12 rounded-xl text-base"
                disabled={isLoading}
                autoComplete="new-password"
              />
              <button
                type="button"
                onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                className="absolute right-3.5 top-4 h-4 w-4 text-muted-foreground hover:text-foreground"
              >
                {showConfirmPassword ? <EyeOff /> : <Eye />}
              </button>
            </div>
            {errors.confirmPassword && (
              <p className="text-sm text-destructive">{errors.confirmPassword}</p>
            )}
          </div>

          <div className="flex items-start gap-2 pt-1">
            <Checkbox
              id="terms"
              checked={acceptTerms}
              onCheckedChange={(c) => setAcceptTerms(!!c)}
            />
            <Label htmlFor="terms" className="text-sm text-muted-foreground cursor-pointer leading-tight">
              I agree to the{' '}
              <button
                type="button"
                className="font-medium text-primary hover:underline"
                onClick={(event) => { event.preventDefault(); event.stopPropagation(); setLegalDialog('terms'); }}
              >
                Terms & Conditions
              </button>{' '}
              and{' '}
              <button
                type="button"
                className="font-medium text-primary hover:underline"
                onClick={(event) => { event.preventDefault(); event.stopPropagation(); setLegalDialog('privacy'); }}
              >
                Privacy Policy
              </button>
            </Label>
          </div>
          {errors.terms && <p className="text-sm text-destructive">{errors.terms}</p>}
          <div className="flex items-start gap-2"><Checkbox id="offer" checked={offerConsent} onCheckedChange={(c)=>setOfferConsent(!!c)}/><Label htmlFor="offer" className="text-sm text-muted-foreground cursor-pointer">Email me offer reminders. No spam. (optional)</Label></div>
          <LegalDialog type={legalDialog} onClose={() => setLegalDialog(null)} />
          {errors.form && <p className="text-sm text-destructive">{errors.form}</p>}

          <Button type="submit" className="w-full h-12 rounded-xl text-base font-semibold shadow-lg shadow-primary/25" disabled={isLoading}>
            {isLoading ? 'Creating Account...' : 'Create free account'}
          </Button>

          <p className="text-center text-sm text-muted-foreground">
            Already signed up but email not verified?{' '}
            <button type="button" onClick={handleVerifyExistingSignup} disabled={isLoading} className="text-primary hover:underline font-medium disabled:opacity-50">
              Resend code &amp; verify
            </button>
          </p>
          <p className="text-center text-sm text-muted-foreground">
            Already have an account?{' '}
            <button
              type="button"
              onClick={() => goTo('signin')}
              className="text-primary hover:underline font-medium"
            >
              Sign in
            </button>
          </p>
        </form>
      </AuthShell>
    );
  }

  if (view === 'signup-otp') {
    return (
      <AuthShell onHome={() => navigate('/')}>
        <BackButton to="signup" />
        <div className="mx-auto mb-4 flex h-[72px] w-[72px] items-center justify-center rounded-3xl bg-primary/10 ring-1 ring-primary/20">
          <Mail className="h-9 w-9 text-primary" />
        </div>
        <h2 className="text-2xl leading-snug font-bold tracking-[-0.01em] text-foreground mb-2 text-center">Enter your email code</h2>
        <p className="text-sm text-muted-foreground mb-6 text-center">
          We sent an {EMAIL_OTP_LENGTH}-digit verification code to <span className="font-medium text-foreground">{email}</span>. Enter it below to finish creating your account.
        </p>
        <form onSubmit={handleVerifySignupOtp} className="space-y-5" noValidate>
          <div className="flex justify-center">
            <InputOTP maxLength={EMAIL_OTP_LENGTH} value={signupOtp} onChange={setSignupOtp}>
              <InputOTPGroup>
              <InputOTPSlot index={0} className="h-14 w-11 sm:w-12 rounded-xl text-xl font-bold border-2" />
              <InputOTPSlot index={1} className="h-14 w-11 sm:w-12 rounded-xl text-xl font-bold border-2" />
              <InputOTPSlot index={2} className="h-14 w-11 sm:w-12 rounded-xl text-xl font-bold border-2" />
              <InputOTPSlot index={3} className="h-14 w-11 sm:w-12 rounded-xl text-xl font-bold border-2" />
              <InputOTPSlot index={4} className="h-14 w-11 sm:w-12 rounded-xl text-xl font-bold border-2" />
              <InputOTPSlot index={5} className="h-14 w-11 sm:w-12 rounded-xl text-xl font-bold border-2" />
              </InputOTPGroup>
            </InputOTP>
          </div>
          {errors.signupOtp && <p className="text-sm text-destructive text-center">{errors.signupOtp}</p>}
          <Button type="submit" className="w-full h-12 rounded-xl text-base font-semibold shadow-lg shadow-primary/25" disabled={isLoading || signupOtp.length !== EMAIL_OTP_LENGTH}>
            {isLoading ? 'Verifying...' : 'Verify email and continue'}
          </Button>
          <p className="text-center text-sm text-muted-foreground">Didn't get a code?{' '}
            <button type="button" onClick={handleResendSignupOtp} disabled={resendCooldown > 0 || isLoading} className="font-medium text-primary hover:underline disabled:cursor-not-allowed disabled:text-muted-foreground disabled:no-underline">
              {resendCooldown > 0 ? `Resend in ${Math.floor(resendCooldown/60)}:${String(resendCooldown%60).padStart(2,'0')}` : 'Resend code'}
            </button>
          </p>
          <p className="text-center text-xs text-muted-foreground">Check spam/promotions too. Only the latest code works.</p>
          <p className="text-center text-sm text-muted-foreground">
            Already verified?{' '}
            <button type="button" onClick={() => { clearPendingSignupEmail(); goTo('signin'); }} className="text-primary hover:underline font-medium">Sign in</button>
          </p>
        </form>
      </AuthShell>
    );
  }

  if (view === 'forgot-email') {
    return (
      <AuthShell onHome={() => navigate('/')}>
        <BackButton to="signin" />
        <h2 className="text-2xl leading-snug font-bold tracking-[-0.01em] text-foreground mb-2">Forgot password</h2>
        <p className="text-sm text-muted-foreground mb-6">
          Enter your Xpenzy email. If an account exists, we will send a reset link and code.
        </p>
        <form onSubmit={handleSendOtp} className="space-y-5" noValidate>
          <div className="space-y-2">
            <Label htmlFor="reset-email">Email</Label>
            <div className="relative">
              <Mail className="absolute left-3.5 top-4 h-4 w-4 text-muted-foreground" />
              <Input
                id="reset-email"
                type="email"
                value={resetEmail}
                onChange={(e) => setResetEmail(e.target.value)}
                placeholder="you@example.com"
                className="pl-11 h-12 rounded-xl text-base"
                disabled={isLoading}
                autoComplete="email"
                inputMode="email"
              />
            </div>
            {errors.resetEmail && (
              <p className="text-sm text-destructive">{errors.resetEmail}</p>
            )}
          </div>
          <Button type="submit" className="w-full h-12 rounded-xl text-base font-semibold shadow-lg shadow-primary/25" disabled={isLoading}>
            {isLoading ? 'Sending...' : 'Send reset email'}
          </Button>
          <p className="rounded-xl border border-border/70 bg-secondary/40 p-3 text-sm text-muted-foreground">
            Signed up with Google? You may not have a Xpenzy password to reset — go back and sign in with Google if that option is shown. Google Drive backup alone does not change your Xpenzy password.
          </p>
        </form>
      </AuthShell>
    );
  }

  if (view === 'forgot-otp') {
    return (
      <AuthShell onHome={() => navigate('/')}>
        <BackButton to="forgot-email" />
        <h2 className="text-2xl leading-snug font-bold tracking-[-0.01em] text-foreground mb-2">Enter reset code</h2>
        <p className="text-sm text-muted-foreground mb-6">
          If an account exists for <span className="font-medium text-foreground">{resetEmail}</span>, enter the {EMAIL_OTP_LENGTH}-digit code from the email — or tap the reset link in that email. Check spam too.
        </p>
        <form onSubmit={handleVerifyOtp} className="space-y-5" noValidate>
          <div className="flex justify-center">
            <InputOTP maxLength={EMAIL_OTP_LENGTH} value={otp} onChange={setOtp}>
              <InputOTPGroup>
              <InputOTPSlot index={0} className="h-14 w-11 sm:w-12 rounded-xl text-xl font-bold border-2" />
              <InputOTPSlot index={1} className="h-14 w-11 sm:w-12 rounded-xl text-xl font-bold border-2" />
              <InputOTPSlot index={2} className="h-14 w-11 sm:w-12 rounded-xl text-xl font-bold border-2" />
              <InputOTPSlot index={3} className="h-14 w-11 sm:w-12 rounded-xl text-xl font-bold border-2" />
              <InputOTPSlot index={4} className="h-14 w-11 sm:w-12 rounded-xl text-xl font-bold border-2" />
              <InputOTPSlot index={5} className="h-14 w-11 sm:w-12 rounded-xl text-xl font-bold border-2" />
              </InputOTPGroup>
            </InputOTP>
          </div>
          {errors.otp && (
            <p className="text-sm text-destructive text-center">{errors.otp}</p>
          )}

          <Button type="submit" className="w-full h-12 rounded-xl text-base font-semibold shadow-lg shadow-primary/25" disabled={isLoading || otp.length !== EMAIL_OTP_LENGTH}>
            {isLoading ? 'Verifying...' : 'Verify Code'}
          </Button>

          <div className="text-center text-sm text-muted-foreground">
            Didn't get a code?{' '}
            <button
              type="button"
              onClick={handleResendOtp}
              disabled={resendCooldown > 0 || isLoading}
              className="text-primary hover:underline font-medium disabled:text-muted-foreground disabled:no-underline disabled:cursor-not-allowed"
            >
              {resendCooldown > 0 ? `Resend in ${Math.floor(resendCooldown/60)}:${String(resendCooldown%60).padStart(2,'0')}` : 'Resend OTP'}
            </button>
          </div>
        </form>
      </AuthShell>
    );
  }

  if (view === 'forgot-reset') {
    return (
      <AuthShell onHome={() => navigate('/')}>
        <div className="flex items-center gap-2 mb-4 text-primary">
          <ShieldCheck className="h-5 w-5" />
          <span className="text-sm font-medium">{recoveryStatus === 'checking' ? 'Checking reset link…' : 'Reset verified'}</span>
        </div>
        <h2 className="text-2xl leading-snug font-bold tracking-[-0.01em] text-foreground mb-2">Set new password</h2>
        <p className="text-sm text-muted-foreground mb-6">
          {recoveryStatus === 'checking'
            ? 'Please wait a moment while we confirm your reset link.'
            : "Choose a strong password you haven't used before."}
        </p>
        <form onSubmit={handleSetNewPassword} className="space-y-4" noValidate>
          <div className="space-y-2">
            <Label htmlFor="new-password">New Password</Label>
            <div className="relative">
              <Lock className="absolute left-3.5 top-4 h-4 w-4 text-muted-foreground" />
              <Input
                id="new-password"
                type={showPassword ? 'text' : 'password'}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="At least 8 characters"
                className="pl-11 pr-11 h-12 rounded-xl text-base"
                disabled={isLoading}
                autoComplete="new-password"
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                className="absolute right-3.5 top-4 h-4 w-4 text-muted-foreground hover:text-foreground"
              >
                {showPassword ? <EyeOff /> : <Eye />}
              </button>
            </div>
            {errors.newPassword && (
              <p className="text-sm text-destructive">{errors.newPassword}</p>
            )}
          </div>

          <div className="space-y-2">
            <Label htmlFor="confirm-new-password">Confirm Password</Label>
            <div className="relative">
              <Lock className="absolute left-3.5 top-4 h-4 w-4 text-muted-foreground" />
              <Input
                id="confirm-new-password"
                type={showConfirmPassword ? 'text' : 'password'}
                value={confirmNewPassword}
                onChange={(e) => setConfirmNewPassword(e.target.value)}
                placeholder="Re-enter password"
                className="pl-11 pr-11 h-12 rounded-xl text-base"
                disabled={isLoading}
                autoComplete="new-password"
              />
              <button
                type="button"
                onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                className="absolute right-3.5 top-4 h-4 w-4 text-muted-foreground hover:text-foreground"
              >
                {showConfirmPassword ? <EyeOff /> : <Eye />}
              </button>
            </div>
            {errors.confirmNewPassword && (
              <p className="text-sm text-destructive">{errors.confirmNewPassword}</p>
            )}
          </div>

          {errors.form && <p className="text-sm text-destructive">{errors.form}</p>}

          <Button type="submit" className="w-full h-12 rounded-xl text-base font-semibold shadow-lg shadow-primary/25" disabled={isLoading || recoveryStatus !== 'ready'}>
            {recoveryStatus === 'checking' ? 'Checking link...' : isLoading ? 'Updating...' : 'Update password'}
          </Button>
          <p className="text-center text-sm text-muted-foreground">
            Link not working?{' '}
            <button type="button" onClick={() => goTo('forgot-email')} className="inline-flex min-h-11 items-center font-medium text-primary hover:underline">
              Request a new reset email
            </button>
          </p>
        </form>
      </AuthShell>
    );
  }

  if (view === 'forgot-link-error') {
    return (
      <AuthShell onHome={() => navigate('/')}>
        <div className="text-center space-y-4 py-4">
          <div className="inline-flex items-center justify-center w-16 h-16 rounded-full bg-destructive/10 text-destructive">
            <Lock className="h-8 w-8" />
          </div>
          <h2 className="text-2xl leading-snug font-bold tracking-[-0.01em] text-foreground">
            Reset link expired
          </h2>
          <p className="text-sm text-muted-foreground">{RESET_LINK_EXPIRED_MESSAGE}</p>
          <Button
            className="w-full mt-2 h-12 rounded-xl text-base font-semibold shadow-lg shadow-primary/25"
            onClick={() => goTo('forgot-email')}
          >
            Request new reset email
          </Button>
          <Button variant="outline" className="w-full h-12 rounded-xl text-base font-semibold" onClick={() => goTo('signin')}>
            Back to sign in
          </Button>
        </div>
      </AuthShell>
    );
  }

  if (view === 'forgot-success') {
    return (
      <AuthShell onHome={() => navigate('/')}>
        <div className="text-center space-y-4 py-4">
          <div className="inline-flex items-center justify-center w-16 h-16 rounded-full bg-primary/10 text-primary">
            <CheckCircle2 className="h-10 w-10" />
          </div>
          <h2 className="text-2xl leading-snug font-bold tracking-[-0.01em] text-foreground">
            Password updated successfully
          </h2>
          <p className="text-sm text-muted-foreground">
            You can now sign in with your new password.
          </p>
          <Button
            className="w-full mt-2 h-12 rounded-xl text-base font-semibold shadow-lg shadow-primary/25"
            onClick={() => {
              setPassword('');
              goTo('signin');
            }}
          >
            Go to Login
          </Button>
        </div>
      </AuthShell>
    );
  }

  return null;
};
