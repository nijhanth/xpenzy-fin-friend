import { useCallback, useEffect, useMemo, useState } from 'react';
import { probeConnectivity, useOnline } from '@/lib/connectivity';
import { withSettingsTimeout } from '@/lib/settingsCache';
import { Laptop, Loader2, MonitorSmartphone, Smartphone } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/contexts/AuthContext';
import { useToast } from '@/hooks/use-toast';
import {
  cachedUserDevices,
  currentDeviceInfo,
  fetchUserDevices,
  getDeviceId,
  registerCurrentDevice,
  revokeDevice,
  type UserDeviceRow,
} from '@/lib/userDevices';

const formatWhen = (iso: string) => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });
};

export const SignedInDevices = () => {
  const { user, signOut } = useAuth();
  const { toast } = useToast();
  const online = useOnline();
  const offline = !online;
  // Cached devices render immediately; never a stuck "Loading devices…".
  const [devices, setDevices] = useState<UserDeviceRow[]>(() => (user ? cachedUserDevices(user.id) : []));
  const [loading, setLoading] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const myDeviceId = useMemo(() => getDeviceId(), []);
  const myInfo = useMemo(() => currentDeviceInfo(), []);

  const load = useCallback(async () => {
    if (!user) return;
    setDevices(cachedUserDevices(user.id));
    // Verify connectivity first: stale online state + no timeout was
    // leaving this section on "Loading devices…" offline.
    if (!(await probeConnectivity(true))) { setLoading(false); return; }
    try {
      await withSettingsTimeout(registerCurrentDevice(user.id, true));
      const result = await withSettingsTimeout(fetchUserDevices(user.id));
      setDevices(result.devices);
      setUnavailable(result.unavailable);
    } catch {
      setDevices(cachedUserDevices(user.id));
    } finally {
      setLoading(false);
    }
  }, [user, online]);

  useEffect(() => { void load(); }, [load]);

  // Always show this device, even offline / before the table exists.
  const rows = useMemo(() => {
    const active = devices.filter((d) => !d.revoked_at);
    if (active.some((d) => d.device_id === myDeviceId)) return active;
    const now = new Date().toISOString();
    return [{
      id: 'this-device', user_id: user?.id || '', device_id: myDeviceId,
      label: myInfo.label, platform: myInfo.platform, browser: myInfo.browser,
      is_installed_app: myInfo.isInstalledApp, first_seen_at: now, last_seen_at: now, revoked_at: null,
    } as UserDeviceRow, ...active];
  }, [devices, myDeviceId, myInfo, user?.id]);

  const signOutDevice = async (device: UserDeviceRow) => {
    if (!user) return;
    if (!(await probeConnectivity(true))) {
      toast({ title: 'Needs internet', description: 'Signing out a device needs internet. Connect and try again.', variant: 'destructive' });
      return;
    }
    const isThis = device.device_id === myDeviceId;
    const ok = window.confirm(isThis
      ? 'Sign out on this device?'
      : `Sign out ${device.label}? That device will sign out next time Xpenzy is opened there.`);
    if (!ok) return;
    setBusyId(device.id);
    try {
      if (device.id !== 'this-device') await revokeDevice(user.id, device.id);
      if (isThis) {
        await signOut();
      } else {
        setDevices((prev) => prev.filter((d) => d.id !== device.id));
        toast({ title: 'Device signed out', description: 'It will sign out next time Xpenzy is opened on that device.' });
      }
    } catch (error) {
      toast({ title: 'Could not sign out device', description: error instanceof Error ? error.message : 'Please try again.', variant: 'destructive' });
    } finally {
      setBusyId(null);
    }
  };

  return (
    <section className="rounded-2xl border border-border/70 bg-card p-3.5" aria-label="Signed-in devices">
      <div className="flex items-center gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
          <MonitorSmartphone className="h-5 w-5" />
        </span>
        <div>
          <p className="font-medium">Signed-in devices</p>
          <p className="text-sm text-muted-foreground">
            {offline ? 'Offline — showing last known devices' : 'Devices where your account is signed in'}
          </p>
        </div>
      </div>

      {loading ? (
        <div className="flex items-center gap-2 py-4 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading devices…
        </div>
      ) : (
        <ul className="mt-3 space-y-2">
          {rows.map((device) => {
            const isThis = device.device_id === myDeviceId;
            const Icon = /iPhone|Android|iPad/i.test(device.label) ? Smartphone : Laptop;
            return (
              <li key={device.id} className="flex items-center gap-3 rounded-xl border border-border/60 p-3">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
                  <Icon className="h-4 w-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-2 font-medium">
                    {device.label}
                    {isThis && <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-semibold text-primary">This device</span>}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {isThis ? 'Active now' : `Last active ${formatWhen(device.last_seen_at)}`}
                    {device.first_seen_at && device.id !== 'this-device' ? ` · First seen ${formatWhen(device.first_seen_at)}` : ''}
                  </p>
                </div>
                <Button
                  type="button" variant="outline" size="sm" className="shrink-0 rounded-full text-destructive"
                  disabled={busyId === device.id || offline}
                  onClick={() => void signOutDevice(device)}
                >
                  {busyId === device.id ? 'Signing out…' : 'Sign out'}
                </Button>
              </li>
            );
          })}
        </ul>
      )}

      {unavailable && (
        <p className="mt-2 text-xs text-muted-foreground">Full device list will appear after the next app update. This device is shown above.</p>
      )}
      <p className="mt-2 text-xs text-muted-foreground">
        Signing out another device takes effect next time Xpenzy is opened there. Only the device/browser name is stored — no location.
      </p>
    </section>
  );
};
