import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Shield, Lock, EyeOff, KeyRound, LogOut, Smartphone } from 'lucide-react';
import { useSecuritySettings } from '@/hooks/useSecuritySettings';
import { useAppLock } from '@/hooks/useAppLock';
import { useAuth } from '@/contexts/AuthContext';
import { PinSetupDialog } from '@/components/ui/pin-setup-dialog';
import {
  loadNotificationPrefs, saveNotificationPrefs, NOTIFICATION_PREFS_CHANGED_EVENT,
} from '@/lib/notificationCenter';
import { syncNotificationPreferences } from '@/lib/pushNotifications';
import { supabase } from '@/integrations/supabase/client';
import { useToast } from '@/hooks/use-toast';
import { SignedInDevices } from '@/components/settings/SignedInDevices';
import { revokeAllDevices } from '@/lib/userDevices';
import { disablePushForSignOut } from '@/lib/pushNotifications';
import { probeConnectivity } from '@/lib/connectivity';

export const Security = ({ onNavigate, embedded, onChangePassword }: { onNavigate?: (screen: string) => void; embedded?: boolean; onChangePassword?: () => void }) => {
  const { loading, updateSetting } = useSecuritySettings();
  const { hasPin, lockApp, autoLock, autoLockTimeout, setAutoLock, setAutoLockTimeout, loading: appLockLoading } = useAppLock();
  const { user } = useAuth();
  const { toast } = useToast();
  const [showPinSetup, setShowPinSetup] = useState(false);
  const [pinMode, setPinMode] = useState<'setup' | 'change' | 'remove'>('setup');
  const [hideAmounts, setHideAmounts] = useState(() => loadNotificationPrefs().hideAmounts);
  const [signingOut, setSigningOut] = useState(false);

  // Same preference as Settings → Notifications → Hide amounts: stay
  // in step if it is changed there while both are mounted.
  useEffect(() => {
    const onChanged = () => setHideAmounts(loadNotificationPrefs().hideAmounts);
    window.addEventListener(NOTIFICATION_PREFS_CHANGED_EVENT, onChanged);
    return () => window.removeEventListener(NOTIFICATION_PREFS_CHANGED_EVENT, onChanged);
  }, []);

  const changeHideAmounts = (checked: boolean) => {
    setHideAmounts(checked);
    const prefs = { ...loadNotificationPrefs(), hideAmounts: checked };
    saveNotificationPrefs(prefs);
    // Sync to the server row the push function reads, so lock-screen
    // alerts honour this even if Notifications settings is never
    // opened. Offline failure is not silent: the toggle stays saved
    // on this phone and syncs next time Notifications settings opens
    // online — say so plainly.
    void syncNotificationPreferences(prefs, true).then((result) => {
      if (!result.ok) {
        toast({
          title: 'Saved on this phone',
          description: 'Hide amounts will apply to lock-screen alerts once internet returns and settings sync.',
        });
      }
    }).catch(() => {
      toast({
        title: 'Saved on this phone',
        description: 'Hide amounts will apply to lock-screen alerts once internet returns and settings sync.',
      });
    });
  };

  if (loading || appLockLoading) return <div className="flex min-h-[50vh] items-center justify-center"><div className="h-10 w-10 animate-spin rounded-full border-b-2 border-primary" /></div>;

  const openPin = (mode: 'setup' | 'change' | 'remove') => { setPinMode(mode); setShowPinSetup(true); };
  // The lock hook resolves the saved switch/timeout; the security
  // settings copy is kept in step on every change below.
  const timeout = autoLockTimeout;
  const timeoutLabel = timeout === 0
    ? 'Locks as soon as you leave the app and come back'
    : `Locks after ${timeout / 60} minute${timeout === 60 ? '' : 's'} away from the app`;

  const signOutAll = async () => {
    if (!(await probeConnectivity(true))) {
      toast({ title: 'Needs internet', description: 'Sign out all devices needs internet. Connect and try again. Nothing was changed.', variant: 'destructive' });
      return;
    }
    if (!window.confirm('Sign out from all devices? You will need to log in again everywhere.')) return;
    setSigningOut(true);
    // Mark every registered device revoked first so other devices sign
    // themselves out on next open even if their token refresh is delayed.
    if (user) { try { await revokeAllDevices(user.id); } catch { /* global sign-out still applies */ } }
    // Stop this device receiving this account's push alerts; the
    // AuthContext SIGNED_OUT handler clears local caches after.
    if (user) await disablePushForSignOut(user.id);
    const { error } = await supabase.auth.signOut({ scope: 'global' });
    setSigningOut(false);
    if (error) toast({ title: 'Could not sign out', description: error.message, variant: 'destructive' });
  };

  const row = "flex items-center justify-between gap-3 rounded-2xl border border-border/70 bg-card p-3.5";
  const iconBox = "flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary";

  return (
    <div className={embedded ? "space-y-3" : "mx-auto w-full max-w-3xl space-y-3 p-4 pb-6 sm:p-6 animate-fade-in"}>
      {!embedded && (<section className="rounded-[24px] bg-gradient-to-br from-[#0f2a23] via-[#18352e] to-[#214b40] p-4 text-white shadow-lg sm:p-5">
        <div className="flex items-center gap-3">
          <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-white/15"><Shield className="h-5 w-5" /></span>
          <div>
            <h1 className="text-xl font-bold tracking-tight">Security</h1>
            <p className="text-xs text-white/70">{hasPin ? 'App Lock is ON' : 'App Lock is OFF — set a PIN to protect your data'}</p>
          </div>
        </div>
      </section>)}

      <div className={row}>
        <div className="flex items-center gap-3">
          <span className={iconBox}><Lock className="h-5 w-5" /></span>
          <div><p className="font-medium">App Lock</p><p className="text-sm text-muted-foreground">{hasPin ? 'PIN is on — locking does not sign you out' : 'Set a PIN to lock the app'}</p></div>
        </div>
        {/* Only open the PIN dialog here. The saved setting changes
            after the PIN is actually set/removed, so cancelling the
            dialog cannot leave a wrong saved state. */}
        <Switch checked={hasPin} onCheckedChange={(checked) => openPin(checked ? 'setup' : 'remove')} aria-label="App Lock" />
      </div>

      {hasPin && (
        <>
          <div className={row}>
            <div className="flex items-center gap-3">
              <span className={iconBox}><Smartphone className="h-5 w-5" /></span>
              <div>
                <p className="font-medium">Auto Lock</p>
                <p className="text-sm text-muted-foreground">{autoLock ? timeoutLabel : 'Off — the app will not lock by itself'}</p>
              </div>
            </div>
            <Switch checked={autoLock} onCheckedChange={(c) => { setAutoLock(c); updateSetting('auto_lock', c); }} aria-label="Auto Lock" />
          </div>
          <div className={row}>
            <div className="flex items-center gap-3">
              <span className={iconBox}><Lock className="h-5 w-5" /></span>
              <div>
                <p className="font-medium">Lock after</p>
                <p className="text-sm text-muted-foreground">{autoLock ? 'Time away before the PIN is asked again' : 'Turn Auto Lock on to use this'}</p>
              </div>
            </div>
            <Select value={String(timeout)} disabled={!autoLock} onValueChange={(v) => { updateSetting('auto_lock_timeout', Number(v)); setAutoLockTimeout(Number(v)); }}>
              <SelectTrigger className="h-11 w-32 shrink-0 rounded-xl text-sm" aria-label="Lock after"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="0">Immediately</SelectItem>
                <SelectItem value="60">1 minute</SelectItem>
                <SelectItem value="300">5 minutes</SelectItem>
                <SelectItem value="900">15 minutes</SelectItem>
                <SelectItem value="1800">30 minutes</SelectItem>
              </SelectContent>
            </Select>
          </div>
          {!autoLock && (
            <p className="px-1 text-xs text-muted-foreground">“Lock App Now” still locks the app straight away.</p>
          )}
          <div className="grid grid-cols-2 gap-2">
            <Button variant="outline" className="h-12 rounded-2xl" onClick={() => openPin('change')}>Change PIN</Button>
            <Button variant="outline" className="h-12 rounded-2xl" onClick={lockApp}>Lock App Now</Button>
          </div>
        </>
      )}

      <div className={row}>
        <div className="flex items-center gap-3">
          <span className={iconBox}><EyeOff className="h-5 w-5" /></span>
          <div><p className="font-medium">Hide amounts in notifications</p><p className="text-sm text-muted-foreground">No money values on lock screen</p></div>
        </div>
        <Switch checked={hideAmounts} aria-label="Hide amounts in notifications"
          onCheckedChange={changeHideAmounts} />
      </div>

      <button type="button" onClick={() => onChangePassword ? onChangePassword() : onNavigate?.('settings')} className={`${row} w-full text-left active:scale-[0.99]`}>
        <div className="flex items-center gap-3">
          <span className={iconBox}><KeyRound className="h-5 w-5" /></span>
          <div><p className="font-medium">Change password</p><p className="text-sm text-muted-foreground">{user?.email || 'Account password'}</p></div>
        </div>
        <span className="text-muted-foreground">›</span>
      </button>

      <SignedInDevices />

      <Button variant="outline" className="h-12 w-full rounded-2xl text-destructive" disabled={signingOut} onClick={() => void signOutAll()}>
        <LogOut className="mr-2 h-4 w-4" /> {signingOut ? 'Signing out…' : 'Sign out all devices'}
      </Button>
      <p className="px-1 text-xs text-muted-foreground">Use sign out all devices if your phone is lost or you logged in on another device.</p>

      <PinSetupDialog open={showPinSetup} onOpenChange={setShowPinSetup} mode={pinMode} />
    </div>
  );
};
