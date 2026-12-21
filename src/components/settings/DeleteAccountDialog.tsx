import { useEffect, useState } from 'react';
import { probeConnectivity } from '@/lib/connectivity';
import { Loader2, Trash2 } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { useToast } from '@/hooks/use-toast';

type Step = 'warn' | 'otp' | 'deleting';

const OTP_LENGTH = 6;
const RESEND_SECONDS = 60;

function clearLocalAppData() {
  try {
    Object.keys(localStorage)
      .filter((key) => key.startsWith('xpenzy') || key.startsWith('sb-'))
      .forEach((key) => localStorage.removeItem(key));
    Object.keys(sessionStorage)
      .filter((key) => key.startsWith('xpenzy') || key.startsWith('sb-'))
      .forEach((key) => sessionStorage.removeItem(key));
  } catch {
    // Storage may be unavailable; sign-out below still runs.
  }
}

export const DeleteAccountDialog = ({
  open,
  onOpenChange,
  email,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  email?: string | null;
}) => {
  const { toast } = useToast();
  const [step, setStep] = useState<Step>('warn');
  const [confirmText, setConfirmText] = useState('');
  const [otp, setOtp] = useState('');
  const [busy, setBusy] = useState(false);
  const [resendIn, setResendIn] = useState(0);

  useEffect(() => {
    if (!open) {
      setStep('warn');
      setConfirmText('');
      setOtp('');
      setBusy(false);
      setResendIn(0);
    }
  }, [open]);

  useEffect(() => {
    if (resendIn <= 0) return;
    const timer = window.setTimeout(() => setResendIn((value) => value - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [resendIn]);

  const sendOtp = async () => {
    if (!(await probeConnectivity(true))) {
      toast({ title: 'Needs internet', description: 'Account deletion needs internet for the email code. Connect and try again.', variant: 'destructive' });
      return false;
    }
    if (!email) {
      toast({
        title: 'No email on this account',
        description: 'Contact support@xpenzy.in to delete this account.',
        variant: 'destructive',
      });
      return false;
    }
    setBusy(true);
    try {
      const { error } = await supabase.auth.signInWithOtp({
        email,
        options: { shouldCreateUser: false },
      });
      if (error) throw error;
      setResendIn(RESEND_SECONDS);
      setStep('otp');
      toast({ title: 'Code sent', description: `Enter the ${OTP_LENGTH}-digit code sent to ${email}.` });
      return true;
    } catch (error) {
      toast({
        title: 'Could not send code',
        description: error instanceof Error ? error.message : 'Please wait a minute and try again.',
        variant: 'destructive',
      });
      return false;
    } finally {
      setBusy(false);
    }
  };

  const verifyAndDelete = async () => {
    if (!email || otp.length !== OTP_LENGTH) return;
    setBusy(true);
    setStep('deleting');
    try {
      const { data, error: verifyError } = await supabase.auth.verifyOtp({
        email,
        token: otp,
        type: 'email',
      });
      if (verifyError || !data.session) {
        setStep('otp');
        toast({
          title: 'Code not accepted',
          description: 'That code is wrong or expired. Request a new code and try again. Nothing was deleted.',
          variant: 'destructive',
        });
        return;
      }

      const { data: result, error: deleteError } = await supabase.functions.invoke('delete-account', {
        body: { confirmation: 'DELETE' },
      });
      if (deleteError || !(result as { ok?: boolean } | null)?.ok) {
        let message = 'Account deletion could not finish. Nothing more was deleted — please retry.';
        const context = (deleteError as { context?: Response } | null)?.context;
        if (context) {
          try {
            const payload = await context.clone().json();
            if (payload?.error) message = String(payload.error);
          } catch {
            // Keep the friendly fallback message.
          }
        } else if (deleteError?.message) {
          message = deleteError.message;
        }
        setStep('otp');
        setOtp('');
        toast({ title: 'Deletion not finished', description: message, variant: 'destructive' });
        return;
      }

      clearLocalAppData();
      await supabase.auth.signOut({ scope: 'local' }).catch(() => undefined);
      toast({
        title: 'Account deleted',
        description: 'Your Xpenzy account and data have been permanently deleted.',
      });
      onOpenChange(false);
      window.setTimeout(() => window.location.assign('/'), 600);
    } catch (error) {
      setStep('otp');
      toast({
        title: 'Deletion not finished',
        description: error instanceof Error ? error.message : 'Please try again.',
        variant: 'destructive',
      });
    } finally {
      setBusy(false);
    }
  };

  const busyOrDeleting = busy || step === 'deleting';

  return (
    <AlertDialog open={open} onOpenChange={(next) => { if (!busyOrDeleting) onOpenChange(next); }}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete your Xpenzy account?</AlertDialogTitle>
          <AlertDialogDescription>
            This permanently deletes your login and all your data — expenses, income, budgets,
            savings, investments, notes, accounts, AI history and profile. This cannot be undone,
            and any paid Premium time left is lost without a refund. Download a backup first if
            you may need your records.
          </AlertDialogDescription>
        </AlertDialogHeader>

        {step === 'warn' && (
          <div className="space-y-2">
            <Label htmlFor="delete-account-confirm">Type DELETE to continue</Label>
            <Input
              id="delete-account-confirm"
              value={confirmText}
              onChange={(event) => setConfirmText(event.target.value)}
              placeholder="DELETE"
              autoComplete="off"
              autoCapitalize="characters"
              disabled={busy}
            />
            <p className="text-sm text-muted-foreground">
              Next, we email a {OTP_LENGTH}-digit code to {email || 'your account email'} to prove it is you.
            </p>
          </div>
        )}

        {step !== 'warn' && (
          <div className="space-y-2">
            <Label htmlFor="delete-account-otp">Email code</Label>
            <Input
              id="delete-account-otp"
              value={otp}
              onChange={(event) => setOtp(event.target.value.replace(/\D/g, '').slice(0, OTP_LENGTH))}
              placeholder={`${OTP_LENGTH}-digit code`}
              inputMode="numeric"
              autoComplete="one-time-code"
              disabled={busyOrDeleting}
            />
            <button
              type="button"
              className="text-sm font-medium text-primary disabled:text-muted-foreground"
              disabled={busyOrDeleting || resendIn > 0}
              onClick={() => void sendOtp()}
            >
              {resendIn > 0 ? `Resend code in ${resendIn}s` : 'Resend code'}
            </button>
          </div>
        )}

        <AlertDialogFooter>
          <AlertDialogCancel disabled={busyOrDeleting}>Cancel</AlertDialogCancel>
          {step === 'warn' ? (
            <Button
              variant="destructive"
              disabled={busy || confirmText !== 'DELETE'}
              onClick={() => void sendOtp()}
            >
              {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Trash2 className="mr-2 h-4 w-4" />}
              Email me the code
            </Button>
          ) : (
            <Button
              variant="destructive"
              disabled={busyOrDeleting || otp.length !== OTP_LENGTH}
              onClick={() => void verifyAndDelete()}
            >
              {busyOrDeleting ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Trash2 className="mr-2 h-4 w-4" />}
              {step === 'deleting' ? 'Deleting…' : 'Delete my account'}
            </Button>
          )}
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
};
