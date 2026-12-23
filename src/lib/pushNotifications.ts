import { supabase } from '@/integrations/supabase/client';
import type { NotificationPrefs } from '@/lib/notificationCenter';
import { normalizeNotificationSound } from '@/lib/notificationSound';
import {
  derivePushConnectionState,
  type PushConnectionState,
  type PushPermission,
} from '@/lib/notificationRules';

const urlBase64ToUint8Array = (base64String: string) => {
  const padding = '='.repeat((4 - base64String.length % 4) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = window.atob(base64);
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
};
const keyToBase64 = (key: ArrayBuffer | null) => key
  ? btoa(String.fromCharCode(...new Uint8Array(key))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
  : '';

/**
 * Save notification preferences (including hide-amounts) to the
 * server row the send-push-notifications function reads. This must
 * NOT depend on notification permission or a push subscription
 * existing on this phone: a user who turns on "hide amounts" in
 * Security — possibly before ever enabling push, or on a second
 * device — expects the server to honour it for every phone that IS
 * subscribed. Previously only the Notifications settings screen
 * synced, and only when permission was already granted, so the
 * Security toggle changed nothing on the lock screen.
 */
export async function syncNotificationPreferences(
  prefs: NotificationPrefs,
  onlyHideAmounts = false,
): Promise<{ ok: boolean; reason?: string }> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { ok: false, reason: 'Please sign in again' };
  if (onlyHideAmounts) {
    // Security toggle: update ONLY hide_amounts so a phone with
    // stale local prefs cannot overwrite choices made on another
    // phone. No server row yet -> fall through to the full upsert.
    const { data, error } = await (supabase as any).from('notification_preferences')
      .update({ hide_amounts: prefs.hideAmounts, updated_at: new Date().toISOString() })
      .eq('user_id', user.id).select('user_id');
    if (!error && data?.length) return { ok: true };
    if (error) return { ok: false, reason: error.message };
  }
  const row = {
    user_id: user.id,
    reminders: prefs.reminders, budgets: prefs.budgets, daily: prefs.daily,
    weekly: prefs.weekly, monthly: prefs.monthly, savings_investment: prefs.savingsInvestment,
    daily_time: prefs.dailyTime, quiet_hours: prefs.quietHours, hide_amounts: prefs.hideAmounts,
    sound_choice: normalizeNotificationSound(prefs.sound),
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Kolkata',
    updated_at: new Date().toISOString(),
  };
  let { error } = await (supabase as any).from('notification_preferences').upsert(row);
  if (error && /sound_choice/.test(error.message || '')) {
    // Migration not run yet: keep every other preference syncing.
    const { sound_choice: _dropped, ...legacyRow } = row;
    ({ error } = await (supabase as any).from('notification_preferences').upsert(legacyRow));
  }
  return error ? { ok: false, reason: error.message } : { ok: true };
}

/**
 * Server copy of the account's notification preferences, or null if
 * none saved yet / unreachable. Settings hydrates from this before
 * syncing, so opening Notifications on a new phone (local defaults)
 * cannot overwrite choices — e.g. hide-amounts — made on another
 * phone.
 */
export async function fetchNotificationPreferences(): Promise<NotificationPrefs | null> {
  try {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return null;
    const { data, error } = await (supabase as any).from('notification_preferences')
      .select('*').eq('user_id', user.id).maybeSingle();
    if (error || !data) return null;
    return {
      reminders: Boolean(data.reminders), budgets: Boolean(data.budgets),
      daily: Boolean(data.daily), weekly: Boolean(data.weekly),
      monthly: Boolean(data.monthly), savingsInvestment: Boolean(data.savings_investment),
      dailyTime: String(data.daily_time || '21:00').slice(0, 5),
      quietHours: Boolean(data.quiet_hours), hideAmounts: Boolean(data.hide_amounts),
      sound: normalizeNotificationSound(data.sound_choice),
    };
  } catch { return null; }
}

export async function syncPushSubscription(prefs: NotificationPrefs): Promise<{ ok: boolean; reason?: string }> {
  const vapid = (import.meta.env.VITE_VAPID_PUBLIC_KEY as string | undefined) || 'BBLnt6y6992K67BVMT0zzePaX2BziL5PKljx1aC_Vwxt4ZosXsd3nXvOBiRoUuGxx_jbSVW4X1Oj27nMxTj681I';
  if (!vapid) return { ok: false, reason: 'VAPID public key not set yet' };
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || typeof Notification === 'undefined')
    return { ok: false, reason: 'Push not supported on this browser. On iPhone install Xpenzy to Home Screen first.' };
  if (Notification.permission !== 'granted') return { ok: false, reason: 'Notification permission not allowed' };
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { ok: false, reason: 'Please sign in again' };
  const registration = await navigator.serviceWorker.ready;
  let subscription = await registration.pushManager.getSubscription();
  if (!subscription) {
    subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(vapid) as BufferSource,
    });
  }
  const json = subscription.toJSON();
  const subRow = {
    user_id: user.id,
    endpoint: subscription.endpoint,
    p256dh: json.keys?.p256dh || keyToBase64(subscription.getKey('p256dh')),
    auth: json.keys?.auth || keyToBase64(subscription.getKey('auth')),
    user_agent: navigator.userAgent,
    // This phone's own sound choice for closed-app push.
    sound_choice: normalizeNotificationSound(prefs.sound),
    updated_at: new Date().toISOString(),
  };
  let { error: subError } = await (supabase as any).from('push_subscriptions')
    .upsert(subRow, { onConflict: 'endpoint' });
  if (subError && /sound_choice/.test(subError.message || '')) {
    const { sound_choice: _dropped, ...legacyRow } = subRow;
    ({ error: subError } = await (supabase as any).from('push_subscriptions')
      .upsert(legacyRow, { onConflict: 'endpoint' }));
  }
  if (subError) return { ok: false, reason: subError.message };
  return syncNotificationPreferences(prefs);
}

/**
 * Real "this phone" connection check: permission AND a live push
 * subscription on this device AND (when online) the server holding
 * this endpoint for the signed-in account. The old settings badge
 * showed only permission, so it could say "Allowed" while no
 * subscription existed and closed-app alerts never arrived.
 */
export async function getPushConnectionStatus(): Promise<PushConnectionState> {
  const supported = typeof Notification !== 'undefined'
    && 'serviceWorker' in navigator && 'PushManager' in window;
  const permission: PushPermission = typeof Notification === 'undefined'
    ? 'unsupported'
    : Notification.permission;
  if (!supported || permission !== 'granted') {
    return derivePushConnectionState({
      supported, permission, hasSubscription: false, serverRegistered: null,
    });
  }
  let subscription: PushSubscription | null = null;
  try {
    const registration = await Promise.race([
      navigator.serviceWorker.ready,
      new Promise<null>((resolve) => { setTimeout(() => resolve(null), 4000); }),
    ]);
    subscription = await registration?.pushManager.getSubscription().catch(() => null) ?? null;
  } catch { subscription = null; }
  if (!subscription) {
    return derivePushConnectionState({
      supported, permission, hasSubscription: false, serverRegistered: null,
    });
  }
  // Verify the server knows this endpoint for THIS account. Offline
  // or a failed query is "unknown" (null), never a false claim
  // either way; a successful empty result is a real not-connected.
  let serverRegistered: boolean | null = null;
  try {
    const { data: { user } } = await supabase.auth.getUser();
    if (user) {
      const { data, error } = await (supabase as any).from('push_subscriptions')
        .select('id').eq('user_id', user.id).eq('endpoint', subscription.endpoint)
        .maybeSingle();
      if (!error) serverRegistered = Boolean(data);
    }
  } catch { serverRegistered = null; }
  return derivePushConnectionState({
    supported, permission, hasSubscription: true, serverRegistered,
  });
}

/**
 * Stop this device receiving the departing user's push alerts (which
 * can contain amounts) on sign-out. The server row is deleted first,
 * while the user is still authenticated (RLS only allows deleting
 * one's own row), then the browser subscription itself is cancelled
 * so the endpoint is dead even if the row delete could not run —
 * e.g. the session already ended (revoked device, sign-out-all,
 * expired token), where `userId` is passed as null and only the local
 * unsubscribe happens. Best-effort with a timeout: a slow network
 * must never trap the user in a signed-in state on a shared phone.
 */
export async function disablePushForSignOut(userId: string | null): Promise<void> {
  try {
    if (!('serviceWorker' in navigator) || !('PushManager' in window)) return;
    const registration = await Promise.race([
      navigator.serviceWorker.ready,
      new Promise<null>((resolve) => { setTimeout(() => resolve(null), 3000); }),
    ]);
    const subscription = await registration?.pushManager.getSubscription().catch(() => null);
    if (!subscription) return;
    if (userId) {
      try {
        await Promise.race([
          (supabase as any).from('push_subscriptions').delete()
            .eq('user_id', userId).eq('endpoint', subscription.endpoint),
          new Promise((resolve) => { setTimeout(resolve, 4000); }),
        ]);
      } catch { /* local unsubscribe below still stops delivery */ }
    }
    await subscription.unsubscribe().catch(() => undefined);
  } catch { /* push cleanup must never block sign-out */ }
}
