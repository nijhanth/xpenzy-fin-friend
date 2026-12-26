import type { WhatsNew } from './whatsNew.ts';
import {
  isAppNotificationSound,
  notificationSoundDisplayOptions,
  previewNotificationSound,
  type NotificationSoundChoice,
} from './notificationSound.ts';

/**
 * One notification when a new Xpenzy version is downloaded and
 * waiting (Settings → App updates installs it). Tapping it opens
 * Settings scrolled to the App updates card.
 *
 * Permission is never requested here: the notification is sent only
 * when the user has already allowed Xpenzy notifications. The
 * user's quiet-hours and sound choices are honoured the same way
 * as reminder alerts. It fires once per installed build — repeated
 * focus/hourly update checks, close/reopen and manual checks do not
 * re-notify for the same waiting update; after updating, the next
 * waiting update notifies again.
 */
export const APP_UPDATE_NOTIFICATION_TAG = 'xpenzy-app-update';
export const APP_UPDATE_NOTIFICATION_URL = '/app?screen=settings&section=app-updates';
export const OPEN_APP_UPDATES_EVENT = 'xpenzy:open-app-updates';
const OPEN_APP_UPDATES_FLAG = 'xpenzy:open-app-updates';
const NOTIFIED_KEY = 'xpenzy-app-update-notified-build-v1';

/** Dedupe key: the build currently running, waiting to be replaced. */
export const appUpdateNotificationKey = (currentBuildId: string): string =>
  `waiting-from:${currentBuildId}`;

export interface AppUpdateNotificationGate {
  permission: string;
  quietHours: boolean;
  /** IST hour 0–23 (the app's timezone). */
  istHour: number;
  notifiedKey: string | null;
  key: string;
}

/** Pure gate so permission/quiet/dedupe rules are unit-testable. */
export const shouldNotifyAppUpdate = (gate: AppUpdateNotificationGate): boolean => {
  if (gate.permission !== 'granted') return false;
  if (gate.notifiedKey === gate.key) return false;
  // Quiet hours 10pm–7am IST, same window as server push. Not
  // recording the key here means a later check (focus/hourly, after
  // 7am) still sends the one notification.
  if (gate.quietHours && (gate.istHour >= 22 || gate.istHour < 7)) return false;
  return true;
};

export const istHourNow = (now = new Date()): number =>
  Number(new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata', hour: '2-digit', hourCycle: 'h23',
  }).format(now));

/**
 * Ask Settings to scroll to the App updates card. The flag covers
 * Settings not being mounted yet (notification tap from closed app
 * or another screen); the event covers it already being open.
 */
export const requestAppUpdatesFocus = (): void => {
  try { sessionStorage.setItem(OPEN_APP_UPDATES_FLAG, '1'); } catch { /* ignore */ }
  try { window.dispatchEvent(new Event(OPEN_APP_UPDATES_EVENT)); } catch { /* ignore */ }
};

/** True once per request: consumes the flag / deep-link section. */
export const consumeAppUpdatesFocus = (): boolean => {
  let requested = false;
  try {
    requested = sessionStorage.getItem(OPEN_APP_UPDATES_FLAG) === '1';
    if (requested) sessionStorage.removeItem(OPEN_APP_UPDATES_FLAG);
  } catch { /* ignore */ }
  try {
    if (new URLSearchParams(window.location.search).get('section') === 'app-updates') {
      requested = true;
    }
  } catch { /* ignore */ }
  return requested;
};

let notifyInFlight = false;

/**
 * Show the update notification through the service worker (so the
 * tap is handled by sw.js notificationclick even if the app is then
 * closed). Returns true only when a notification was shown.
 */
export interface AppUpdateNotificationPrefs {
  quietHours: boolean;
  sound: NotificationSoundChoice;
}

export const notifyAppUpdateAvailable = async (
  registration: ServiceWorkerRegistration,
  whatsNew: WhatsNew,
  currentBuildId: string,
  prefs: AppUpdateNotificationPrefs,
): Promise<boolean> => {
  if (notifyInFlight) return false;
  if (typeof Notification === 'undefined') return false;
  const key = appUpdateNotificationKey(currentBuildId);
  let notifiedKey: string | null = null;
  try { notifiedKey = localStorage.getItem(NOTIFIED_KEY); } catch { /* ignore */ }
  if (!shouldNotifyAppUpdate({
    permission: Notification.permission,
    quietHours: prefs.quietHours,
    istHour: istHourNow(),
    notifiedKey,
    key,
  })) return false;

  notifyInFlight = true;
  try {
    const visible = document.visibilityState === 'visible';
    const options = {
      body: `Version ${whatsNew.version} — ${whatsNew.title}. Tap to open Settings → App updates.`,
      icon: '/icon-192x192.png',
      badge: '/icon-192x192.png',
      tag: APP_UPDATE_NOTIFICATION_TAG,
      renotify: false,
      requireInteraction: false,
      ...notificationSoundDisplayOptions(prefs.sound, visible),
      data: { type: 'app-update', url: APP_UPDATE_NOTIFICATION_URL },
    } as NotificationOptions;
    await registration.showNotification('Xpenzy update available', options);
    // Record only after it actually showed: if permission was not
    // granted yet (or quiet hours deferred it), a later check can
    // still send the one notification.
    try { localStorage.setItem(NOTIFIED_KEY, key); } catch { /* ignore */ }
    if (visible && isAppNotificationSound(prefs.sound)) {
      void previewNotificationSound(prefs.sound);
    }
    return true;
  } catch (error) {
    console.warn('App update notification could not be shown:', error);
    return false;
  } finally {
    notifyInFlight = false;
  }
};

/** Clear a still-showing update notification once updating starts. */
export const closeAppUpdateNotification = async (
  registration: ServiceWorkerRegistration | null,
): Promise<void> => {
  try {
    const shown = await registration?.getNotifications({ tag: APP_UPDATE_NOTIFICATION_TAG });
    shown?.forEach((notification) => notification.close());
  } catch { /* ignore */ }
};
