import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Shield, Lock, EyeOff, KeyRound, LogOut, Smartphone } from 'lucide-react';
import { useSecuritySettings } from '@/hooks/useSecuritySettings';
import { useAppLock } from '@/hooks/useAppLock';
import { useAuth } from '@/contexts/AuthContext';
import { PinSetupDialog } from '@/components/ui/pin-setup-dialog';
import { loadNotificationPrefs, saveNotificationPrefs } from '@/lib/notificationCenter';
import { supabase } from '@/integrations/supabase/client';
import { useToast } from '@/hooks/use-toast';
import { SignedInDevices } from '@/components/settings/SignedInDevices';
import { revokeAllDevices } from '@/lib/userDevices';
import { probeConnectivity } from '@/lib/connectivity';

export const Security = ({ onNavigate, embedded, onChangePassword }: { onNavigate?: (screen: string) => void; embedded?: boolean; onChangePassword?: () => void }) => {
  const { settings, loading, updateSetting } = useSecuritySettings();
  const { hasPin, lockApp, setAutoLockTimeout } = useAppLock();
  const { user } = useAuth();
  const { toast } = useToast();
  const [showPinSetup, setShowPinSetup] = useState(false);
  const [pinMode, setPinMode] = useState<'setup' | 'change' | 'remove'>('setup');
  const [hideAmounts, setHideAmounts] = useState(() => loadNotificationPrefs().hideAmounts);
  const [signingOut, setSigningOut] = useState(false);

  if (loading) return <div className="flex min-h-[50vh] items-center justify-center"><div className="h-10 w-10 animate-spin rounded-full border-b-2 border-primary" /></div>;

  const openPin = (mode: 'setup' | 'change' | 'remove') => { setPinMode(mode); setShowPinSetup(true); };
  const timeout = settings?.auto_lock_timeout ?? 300;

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
          <div><p className="font-medium">App Lock</p><p className="text-sm text-muted-foreground">{hasPin ? 'PIN protection enabled' : 'Secure app with PIN'}</p></div>
        </div>
        <Switch checked={hasPin} onCheckedChange={(checked) => { openPin(checked ? 'setup' : 'remove'); updateSetting('app_lock', checked); }} aria-label="App Lock" />
      </div>

      {hasPin && (
        <>
          <div className={row}>
            <div className="flex items-center gap-3">
              <span className={iconBox}><Smartphone className="h-5 w-5" /></span>
              <div><p className="font-medium">Auto Lock</p><p className="text-sm text-muted-foreground">Lock when inactive</p></div>
            </div>
            <div className="flex items-center gap-2">
              <Select value={String(timeout)} onValueChange={(v) => { updateSetting('auto_lock_timeout', Number(v)); setAutoLockTimeout(Number(v)); }}>
                <SelectTrigger className="h-11 w-28 rounded-xl text-sm" aria-label="Auto lock time"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="60">1 minute</SelectItem>
                  <SelectItem value="300">5 minutes</SelectItem>
                  <SelectItem value="900">15 minutes</SelectItem>
                  <SelectItem value="1800">30 minutes</SelectItem>
                </SelectContent>
              </Select>
              <Switch checked={settings?.auto_lock ?? false} onCheckedChange={(c) => updateSetting('auto_lock', c)} aria-label="Auto Lock" />
            </div>
          </div>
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
          onCheckedChange={(c) => { setHideAmounts(c); saveNotificationPrefs({ ...loadNotificationPrefs(), hideAmounts: c }); }} />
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
