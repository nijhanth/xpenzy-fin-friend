import { supabase } from '@/integrations/supabase/client';
import type { NotificationPrefs } from '@/lib/notificationCenter';

const urlBase64ToUint8Array = (base64String: string) => {
  const padding = '='.repeat((4 - base64String.length % 4) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = window.atob(base64);
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
};
const keyToBase64 = (key: ArrayBuffer | null) => key
  ? btoa(String.fromCharCode(...new Uint8Array(key))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
  : '';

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
  const { error: subError } = await (supabase as any).from('push_subscriptions').upsert({
    user_id: user.id,
    endpoint: subscription.endpoint,
    p256dh: json.keys?.p256dh || keyToBase64(subscription.getKey('p256dh')),
    auth: json.keys?.auth || keyToBase64(subscription.getKey('auth')),
    user_agent: navigator.userAgent,
    updated_at: new Date().toISOString(),
  }, { onConflict: 'endpoint' });
  if (subError) return { ok: false, reason: subError.message };
  const { error: prefError } = await (supabase as any).from('notification_preferences').upsert({
    user_id: user.id,
    reminders: prefs.reminders, budgets: prefs.budgets, daily: prefs.daily,
    weekly: prefs.weekly, monthly: prefs.monthly, savings_investment: prefs.savingsInvestment,
    daily_time: prefs.dailyTime, quiet_hours: prefs.quietHours, hide_amounts: prefs.hideAmounts,
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Kolkata',
    updated_at: new Date().toISOString(),
  });
  if (prefError) return { ok: false, reason: prefError.message };
  return { ok: true };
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
