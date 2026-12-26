import { supabase } from '@/integrations/supabase/client';
import { getOnline } from '@/lib/connectivity';
import { deviceRevokedAfterSignIn } from '@/lib/authSession';

// Signed-in devices: a lightweight registry so the user can see where the
// account is signed in and sign out a lost/other device. Only a parsed
// device/browser label is stored — never IP address or location.

export interface DeviceInfo {
  label: string;
  platform: string;
  browser: string;
  isInstalledApp: boolean;
}

export interface UserDeviceRow {
  id: string;
  user_id: string;
  device_id: string;
  label: string;
  platform: string | null;
  browser: string | null;
  is_installed_app: boolean;
  first_seen_at: string;
  last_seen_at: string;
  revoked_at: string | null;
}

const DEVICE_ID_KEY = 'xpenzy:device-id';
const AUTH_AT_KEY = 'xpenzy:device-signed-in-at';
const LAST_REGISTER_KEY = 'xpenzy:device-last-register';
const CACHE_PREFIX = 'xpenzy:devices-cache:';
const REGISTER_THROTTLE_MS = 5 * 60 * 1000;

export function parseDeviceInfo(userAgent: string, isInstalledApp = false): DeviceInfo {
  const ua = userAgent || '';
  let platform = 'Device';
  if (/iPhone/i.test(ua)) platform = 'iPhone';
  else if (/iPad/i.test(ua)) platform = 'iPad';
  else if (/Android/i.test(ua)) platform = /Mobile/i.test(ua) ? 'Android phone' : 'Android tablet';
  else if (/Windows/i.test(ua)) platform = 'Windows';
  else if (/Macintosh|Mac OS/i.test(ua)) platform = 'Mac';
  else if (/Linux/i.test(ua)) platform = 'Linux';

  let browser = 'Browser';
  if (/Edg\//i.test(ua)) browser = 'Edge';
  else if (/SamsungBrowser/i.test(ua)) browser = 'Samsung Internet';
  else if (/OPR\/|Opera/i.test(ua)) browser = 'Opera';
  else if (/Firefox\//i.test(ua)) browser = 'Firefox';
  else if (/CriOS/i.test(ua)) browser = 'Chrome';
  else if (/Chrome\//i.test(ua)) browser = 'Chrome';
  else if (/Safari\//i.test(ua)) browser = 'Safari';

  const label = isInstalledApp ? `${platform} · Installed app` : `${platform} · ${browser}`;
  return { label, platform, browser, isInstalledApp };
}

export function currentDeviceInfo(): DeviceInfo {
  const standalone =
    (typeof window !== 'undefined' && window.matchMedia?.('(display-mode: standalone)').matches) ||
    ((navigator as Navigator & { standalone?: boolean }).standalone === true);
  return parseDeviceInfo(typeof navigator !== 'undefined' ? navigator.userAgent : '', Boolean(standalone));
}

let fallbackDeviceId: string | null = null;

export function getDeviceId(): string {
  try {
    const existing = localStorage.getItem(DEVICE_ID_KEY);
    if (existing) return existing;
    const id = typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID()
      : `dev-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
    localStorage.setItem(DEVICE_ID_KEY, id);
    return id;
  } catch {
    // Storage blocked (private mode / partitioned storage): never fall back
    // to one shared id — every such device would share a registry row, so
    // signing out one would sign out all of them. A per-load unique id at
    // worst adds an extra row in the device list.
    if (!fallbackDeviceId) {
      fallbackDeviceId = typeof crypto !== 'undefined' && 'randomUUID' in crypto
        ? crypto.randomUUID()
        : `dev-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
    }
    return fallbackDeviceId;
  }
}

/** Record a fresh sign-in on this device (distinguishes re-login after a revoke). */
export function markDeviceSignedInNow(): void {
  try {
    localStorage.setItem(AUTH_AT_KEY, new Date().toISOString());
    localStorage.removeItem(LAST_REGISTER_KEY);
  } catch { /* storage unavailable */ }
}

function deviceSignedInAt(): number {
  try {
    const raw = localStorage.getItem(AUTH_AT_KEY);
    const t = raw ? Date.parse(raw) : NaN;
    return Number.isFinite(t) ? t : 0;
  } catch { return 0; }
}

export function isDevicesTableMissing(error: unknown): boolean {
  const e = error as { code?: string; message?: string } | null;
  if (!e) return false;
  return e.code === '42P01' || e.code === 'PGRST205' ||
    /user_devices/i.test(e.message || '') && /not exist|schema cache|find the table/i.test(e.message || '');
}

// user_devices is newer than the generated Database types; use an untyped view.
const devicesTable = () => (supabase as unknown as { from: (t: string) => any }).from('user_devices');

export type RegisterResult = 'ok' | 'revoked' | 'unavailable' | 'offline' | 'error';

/**
 * Register/refresh this device and check whether it was signed out from
 * another device. A revoke only applies if it happened after this device's
 * last fresh sign-in, so signing in again after a revoke works normally.
 */
export async function registerCurrentDevice(userId: string, force = false): Promise<RegisterResult> {
  if (!getOnline()) return 'offline';
  const deviceId = getDeviceId();
  try {
    const { data: existing, error: readError } = await devicesTable()
      .select('id, revoked_at')
      .eq('user_id', userId)
      .eq('device_id', deviceId)
      .maybeSingle();
    if (readError) return isDevicesTableMissing(readError) ? 'unavailable' : 'error';

    if (deviceRevokedAfterSignIn(existing?.revoked_at, deviceSignedInAt())) {
      return 'revoked';
    }

    if (!force && existing) {
      try {
        const last = Number(localStorage.getItem(LAST_REGISTER_KEY) || 0);
        if (Date.now() - last < REGISTER_THROTTLE_MS) return 'ok';
      } catch { /* fall through and register */ }
    }

    const info = currentDeviceInfo();
    const now = new Date().toISOString();
    const { error } = await devicesTable().upsert(
      {
        user_id: userId,
        device_id: deviceId,
        label: info.label,
        platform: info.platform,
        browser: info.browser,
        is_installed_app: info.isInstalledApp,
        last_seen_at: now,
        revoked_at: null,
        updated_at: now,
      },
      { onConflict: 'user_id,device_id' },
    );
    if (error) return isDevicesTableMissing(error) ? 'unavailable' : 'error';
    try { localStorage.setItem(LAST_REGISTER_KEY, String(Date.now())); } catch { /* optional */ }
    return 'ok';
  } catch {
    return !getOnline() ? 'offline' : 'error';
  }
}

export async function fetchUserDevices(userId: string): Promise<{ devices: UserDeviceRow[]; unavailable: boolean }> {
  const { data, error } = await devicesTable()
    .select('id,user_id,device_id,label,platform,browser,is_installed_app,first_seen_at,last_seen_at,revoked_at')
    .eq('user_id', userId)
    .order('last_seen_at', { ascending: false });
  if (error) {
    if (isDevicesTableMissing(error)) return { devices: [], unavailable: true };
    throw error;
  }
  const devices = (data || []) as UserDeviceRow[];
  try { localStorage.setItem(CACHE_PREFIX + userId, JSON.stringify(devices)); } catch { /* optional */ }
  return { devices, unavailable: false };
}

export function cachedUserDevices(userId: string): UserDeviceRow[] {
  try {
    const raw = localStorage.getItem(CACHE_PREFIX + userId);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch { return []; }
}

export async function revokeDevice(userId: string, deviceRowId: string): Promise<void> {
  const { error } = await devicesTable()
    .update({ revoked_at: new Date().toISOString(), updated_at: new Date().toISOString() })
    .eq('user_id', userId)
    .eq('id', deviceRowId);
  if (error) throw error;
}

/** Mark only this device signed out in the registry (normal sign-out). */
export async function revokeCurrentDevice(userId: string): Promise<void> {
  const now = new Date().toISOString();
  const { error } = await devicesTable()
    .update({ revoked_at: now, updated_at: now })
    .eq('user_id', userId)
    .eq('device_id', getDeviceId());
  if (error && !isDevicesTableMissing(error)) throw error;
}

export async function revokeAllDevices(userId: string): Promise<void> {
  const now = new Date().toISOString();
  const { error } = await devicesTable()
    .update({ revoked_at: now, updated_at: now })
    .eq('user_id', userId)
    .is('revoked_at', null);
  if (error && !isDevicesTableMissing(error)) throw error;
}
