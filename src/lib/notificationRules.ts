// Pure notification rules (Batch 4): what "this phone is connected"
// really means, and when a scheduled push may be sent. Kept free of
// Supabase/React/browser APIs so the logic can be simulated in tests.
// The edge function (send-push-notifications) carries its own copy of
// the send-window rule — keep the two in step.

export type PushPermission = 'granted' | 'denied' | 'default' | 'unsupported';

export interface PushConnectionInput {
  /** Notification + serviceWorker + PushManager all present. */
  supported: boolean;
  permission: PushPermission;
  /** A live push subscription exists on THIS device/browser. */
  hasSubscription: boolean;
  /**
   * Whether the server has a push_subscriptions row for this device's
   * endpoint under the signed-in account. null = could not check
   * (offline / query failed), so neither claim is made.
   */
  serverRegistered: boolean | null;
}

export interface PushConnectionState {
  connected: boolean;
  /** Short label for the settings badge. */
  label: 'Connected' | 'Not connected';
  /** Plain-words explanation of the state and what to do next. */
  reason: string;
}

/**
 * "Connected" requires ALL of: push supported, permission granted, a
 * subscription on this phone, and (when checkable) the server knowing
 * this phone's endpoint. Permission alone — the old badge — proves
 * nothing: the subscription can be missing (never created, cleared by
 * the browser, removed on sign-out) while permission stays granted,
 * and then closed-app alerts silently never arrive.
 */
export const derivePushConnectionState = (input: PushConnectionInput): PushConnectionState => {
  if (!input.supported || input.permission === 'unsupported') {
    return {
      connected: false,
      label: 'Not connected',
      reason: 'Push is not supported in this browser. On iPhone, Add Xpenzy to Home Screen and open the installed app.',
    };
  }
  if (input.permission === 'denied') {
    return {
      connected: false,
      label: 'Not connected',
      reason: 'Notifications are blocked for Xpenzy in phone/browser settings. Allow them there, then tap Connect this phone.',
    };
  }
  if (input.permission !== 'granted') {
    return {
      connected: false,
      label: 'Not connected',
      reason: 'Notification permission is not allowed yet. Tap Connect this phone.',
    };
  }
  if (!input.hasSubscription) {
    return {
      connected: false,
      label: 'Not connected',
      reason: 'Permission is allowed, but this phone has no push subscription, so closed-app alerts cannot reach it. Tap Connect this phone.',
    };
  }
  if (input.serverRegistered === false) {
    return {
      connected: false,
      label: 'Not connected',
      reason: 'This phone is subscribed, but the server does not have this phone saved for your account. Tap Connect this phone to register it.',
    };
  }
  if (input.serverRegistered === null) {
    return {
      connected: true,
      label: 'Connected',
      reason: 'This phone is subscribed. Server registration could not be checked just now (offline?) — it will be verified when internet returns.',
    };
  }
  return {
    connected: true,
    label: 'Connected',
    reason: 'This phone will receive Xpenzy alerts even when the app is closed.',
  };
};

/** "HH:MM" (24h) to minutes after midnight, or null if unparseable. */
export const minutesOfDay = (time: string): number | null => {
  const match = /^(\d{1,2}):(\d{2})/.exec(String(time || '').trim());
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 23 || minutes > 59) return null;
  return hours * 60 + minutes;
};

/**
 * A scheduled push may be sent within ±windowMinutes of its target
 * time instead of only in the exact target minute, so a delayed or
 * skipped cron tick does not silently drop that day's alert. The
 * server's per-day dedupe key still guarantees one send.
 *
 * The window does NOT wrap across midnight: a 23:50 target is not
 * sent at 00:10 the next day (that would build the message from the
 * wrong day's data and consume the next day's dedupe key), and a
 * 00:10 target is not sent at 23:50 the evening before. Near-midnight
 * targets simply get the same-day part of their window.
 */
export const isWithinSendWindow = (
  localTime: string,
  targetTime: string,
  windowMinutes = 30,
): boolean => {
  const now = minutesOfDay(localTime);
  const target = minutesOfDay(targetTime);
  if (now === null || target === null) return false;
  return Math.abs(now - target) <= windowMinutes;
};
