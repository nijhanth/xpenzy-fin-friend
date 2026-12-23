/**
 * Xpenzy notification sound choice.
 *
 * - `app`: unique Xpenzy chime, played with WebAudio while the app is
 *   open/visible. Closed-app push carries only `soundChoice`/`silent`;
 *   the phone/browser default sound plays there (no audio asset).
 * - `mobile`: no custom sound — the phone/browser default plays.
 * - `silent`: notification shows with no sound (`silent: true`).
 *
 * iPhone closed-app push sound is controlled by iOS; no web app can
 * override it. The Settings copy says so plainly.
 */
export type NotificationSoundChoice = 'app' | 'mobile' | 'silent';

export const NOTIFICATION_SOUND_CHOICES: NotificationSoundChoice[] = ['app', 'mobile', 'silent'];

/** Current behaviour for existing users until they choose otherwise. */
export const DEFAULT_NOTIFICATION_SOUND: NotificationSoundChoice = 'mobile';

/**
 * Original three-note Xpenzy chime (G5 → B5 → E6), generated with
 * WebAudio in-app. No sampled/copyrighted audio, no binary asset.
 */
export const XPENZY_CHIME_NOTES = [
  { frequency: 783.99, start: 0, duration: 0.34, gain: 0.14 },
  { frequency: 987.77, start: 0.11, duration: 0.36, gain: 0.13 },
  { frequency: 1318.51, start: 0.22, duration: 0.5, gain: 0.12 },
] as const;

export const normalizeNotificationSound = (value: unknown): NotificationSoundChoice =>
  value === 'app' || value === 'silent' ? value : DEFAULT_NOTIFICATION_SOUND;

export interface NotificationSoundDisplayOptions {
  silent: boolean;
}

/**
 * Options for showNotification. When the app is visible and the user
 * picked the app sound, the OS notification is silent and WebAudio
 * plays the chime instead — otherwise both would ring together.
 * When the app is not visible there is no chime asset to play, so
 * the notification is not silent and the phone default rings.
 */
export const notificationSoundDisplayOptions = (
  choice: NotificationSoundChoice,
  appVisible: boolean,
): NotificationSoundDisplayOptions => {
  if (choice === 'silent') return { silent: true };
  if (choice === 'app') {
    return appVisible ? { silent: true } : { silent: false };
  }
  return { silent: false };
};

/** One chime at a time, and never a burst: same key once, 10s gap. */
export const NOTIFICATION_CHIME_COOLDOWN_MS = 10_000;

export const canPlayNotificationChime = (input: {
  choice: NotificationSoundChoice;
  visible: boolean;
  key: string;
  lastKey: string | null;
  lastPlayedAt: number;
  now: number;
  cooldownMs?: number;
}): boolean => {
  if (input.choice !== 'app' || !input.visible) return false;
  if (input.key && input.key === input.lastKey) return false;
  return input.now - input.lastPlayedAt >= (input.cooldownMs ?? NOTIFICATION_CHIME_COOLDOWN_MS);
};

// ---- Browser playback (WebAudio) ----

let audioContext: AudioContext | null = null;
let unlockInstalled = false;
let lastChimeKey: string | null = null;
let lastChimeAt = 0;

const getAudioContext = (): AudioContext | null => {
  if (typeof window === 'undefined') return null;
  const Ctor = window.AudioContext
    || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  if (!audioContext) {
    try { audioContext = new Ctor(); } catch { return null; }
  }
  return audioContext;
};

const scheduleChime = (ctx: AudioContext) => {
  const startAt = ctx.currentTime + 0.02;
  for (const note of XPENZY_CHIME_NOTES) {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = note.frequency;
    const t = startAt + note.start;
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(note.gain, t + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + note.duration);
    osc.connect(gain).connect(ctx.destination);
    osc.start(t);
    osc.stop(t + note.duration + 0.05);
    // Soft harmonic so the chime is recognisable on small speakers.
    const harmonic = ctx.createOscillator();
    const harmonicGain = ctx.createGain();
    harmonic.type = 'triangle';
    harmonic.frequency.value = note.frequency * 2;
    harmonicGain.gain.setValueAtTime(0, t);
    harmonicGain.gain.linearRampToValueAtTime(note.gain * 0.25, t + 0.015);
    harmonicGain.gain.exponentialRampToValueAtTime(0.0001, t + note.duration * 0.7);
    harmonic.connect(harmonicGain).connect(ctx.destination);
    harmonic.start(t);
    harmonic.stop(t + note.duration);
  }
};

/**
 * Browsers only allow audio after a user gesture. Prime (create +
 * resume) the context on the first tap/keypress so a later in-app
 * reminder can actually ring; before any gesture we stay quiet
 * instead of queueing a late, confusing chime.
 */
export const installNotificationSoundUnlock = () => {
  if (unlockInstalled || typeof window === 'undefined') return;
  unlockInstalled = true;
  const unlock = () => {
    const ctx = getAudioContext();
    if (ctx && ctx.state === 'suspended') void ctx.resume().catch(() => undefined);
  };
  window.addEventListener('pointerdown', unlock, { passive: true });
  window.addEventListener('keydown', unlock);
};

/** Settings Preview button — always the app chime, tap = gesture. */
export const previewNotificationSound = async (): Promise<boolean> => {
  const ctx = getAudioContext();
  if (!ctx) return false;
  try {
    if (ctx.state === 'suspended') await ctx.resume();
    if (ctx.state !== 'running') return false;
    scheduleChime(ctx);
    lastChimeAt = Date.now();
    return true;
  } catch {
    return false;
  }
};

/**
 * Play the chime for a real in-app notification. Returns false (and
 * stays silent) when the choice is not `app`, the app is hidden,
 * audio was never unlocked by a gesture, or the dedupe/cooldown
 * guard blocks a repeat.
 */
export const playNotificationChime = (
  choice: NotificationSoundChoice,
  key: string,
): boolean => {
  if (typeof document === 'undefined') return false;
  const now = Date.now();
  if (!canPlayNotificationChime({
    choice,
    visible: document.visibilityState === 'visible',
    key,
    lastKey: lastChimeKey,
    lastPlayedAt: lastChimeAt,
    now,
  })) return false;
  const ctx = getAudioContext();
  if (!ctx || ctx.state !== 'running') return false;
  try {
    scheduleChime(ctx);
    lastChimeKey = key || null;
    lastChimeAt = now;
    return true;
  } catch {
    return false;
  }
};
