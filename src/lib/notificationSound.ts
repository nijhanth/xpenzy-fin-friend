/**
 * Xpenzy notification sound choice.
 *
 * App sounds (`app`, `coin`, `bell`, `pop`) are original WebAudio
 * tones played while the app is open/visible. `app` is the original
 * Xpenzy Classic chime and keeps its stored value so existing users
 * who already selected it need no data change. Closed-app push
 * carries only `soundChoice`/`silent`; the phone/browser default
 * sound plays there (no audio asset).
 * - `mobile`: no custom sound — the phone/browser default plays.
 * - `silent`: notification shows with no sound (`silent: true`).
 *
 * iPhone closed-app push sound is controlled by iOS; no web app can
 * override it. The Settings copy says so plainly.
 */
export type AppNotificationSoundChoice = 'app' | 'coin' | 'bell' | 'pop';
export type NotificationSoundChoice = AppNotificationSoundChoice | 'mobile' | 'silent';

export const APP_NOTIFICATION_SOUND_CHOICES: AppNotificationSoundChoice[] = [
  'app', 'coin', 'bell', 'pop',
];
export const NOTIFICATION_SOUND_CHOICES: NotificationSoundChoice[] = [
  ...APP_NOTIFICATION_SOUND_CHOICES, 'mobile', 'silent',
];

/** Current behaviour for existing users until they choose otherwise. */
export const DEFAULT_NOTIFICATION_SOUND: NotificationSoundChoice = 'mobile';

export interface NotificationSoundNote {
  frequency: number;
  /** Optional pitch glide target, used by Soft Pop. */
  endFrequency?: number;
  start: number;
  duration: number;
  gain: number;
  waveform?: OscillatorType;
  /** Harmonic oscillator frequency multiplier; 0 disables it. */
  harmonicRatio?: number;
  harmonicGainRatio?: number;
}

export interface AppNotificationSound {
  value: AppNotificationSoundChoice;
  label: string;
  description: string;
  notes: readonly NotificationSoundNote[];
}

/**
 * Original generated tones. No sampled/copyrighted audio and no
 * binary asset, so every choice works from the same small bundle.
 */
export const APP_NOTIFICATION_SOUNDS: readonly AppNotificationSound[] = [
  {
    value: 'app',
    label: 'Xpenzy Classic',
    description: 'Three-note Xpenzy chime',
    notes: [
      { frequency: 783.99, start: 0, duration: 0.34, gain: 0.14 },
      { frequency: 987.77, start: 0.11, duration: 0.36, gain: 0.13 },
      { frequency: 1318.51, start: 0.22, duration: 0.5, gain: 0.12 },
    ],
  },
  {
    value: 'coin',
    label: 'Coin',
    description: 'Bright two-tone coin sparkle',
    notes: [
      { frequency: 1567.98, start: 0, duration: 0.16, gain: 0.1, waveform: 'triangle', harmonicRatio: 2.76, harmonicGainRatio: 0.18 },
      { frequency: 2093, start: 0.07, duration: 0.28, gain: 0.11, waveform: 'triangle', harmonicRatio: 2.76, harmonicGainRatio: 0.16 },
    ],
  },
  {
    value: 'bell',
    label: 'Bell',
    description: 'Clear, gentle bell ring',
    notes: [
      { frequency: 1046.5, start: 0, duration: 0.72, gain: 0.13, harmonicRatio: 2.02, harmonicGainRatio: 0.32 },
      { frequency: 1567.98, start: 0.16, duration: 0.58, gain: 0.07, harmonicRatio: 2.74, harmonicGainRatio: 0.2 },
    ],
  },
  {
    value: 'pop',
    label: 'Soft Pop',
    description: 'Short, soft rounded pop',
    notes: [
      { frequency: 540, endFrequency: 190, start: 0, duration: 0.18, gain: 0.16, harmonicRatio: 0 },
      { frequency: 760, endFrequency: 320, start: 0.13, duration: 0.16, gain: 0.1, harmonicRatio: 0 },
    ],
  },
] as const;

const appSoundByValue = new Map(APP_NOTIFICATION_SOUNDS.map((sound) => [sound.value, sound]));

/** Backwards-compatible name for the original Classic notes. */
export const XPENZY_CHIME_NOTES = appSoundByValue.get('app')!.notes;

export const isAppNotificationSound = (
  value: unknown,
): value is AppNotificationSoundChoice =>
  typeof value === 'string' && appSoundByValue.has(value as AppNotificationSoundChoice);

export const normalizeNotificationSound = (value: unknown): NotificationSoundChoice =>
  isAppNotificationSound(value) || value === 'silent' ? value : DEFAULT_NOTIFICATION_SOUND;

export interface NotificationSoundDisplayOptions {
  silent: boolean;
}

/**
 * Options for showNotification. When the app is visible and the user
 * picked an app sound, the OS notification is silent and WebAudio
 * plays that tone instead — otherwise both would ring together.
 * When the app is not visible there is no audio asset to play, so
 * the notification is not silent and the phone default rings.
 */
export const notificationSoundDisplayOptions = (
  choice: NotificationSoundChoice,
  appVisible: boolean,
): NotificationSoundDisplayOptions => {
  if (choice === 'silent') return { silent: true };
  if (isAppNotificationSound(choice)) {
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
  if (!isAppNotificationSound(input.choice) || !input.visible) return false;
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

const scheduleChime = (ctx: AudioContext, choice: AppNotificationSoundChoice) => {
  const sound = appSoundByValue.get(choice) || appSoundByValue.get('app')!;
  const startAt = ctx.currentTime + 0.02;
  for (const note of sound.notes) {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = note.waveform || 'sine';
    const t = startAt + note.start;
    osc.frequency.setValueAtTime(note.frequency, t);
    if (note.endFrequency) {
      osc.frequency.exponentialRampToValueAtTime(note.endFrequency, t + note.duration);
    }
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(note.gain, t + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + note.duration);
    osc.connect(gain).connect(ctx.destination);
    osc.start(t);
    osc.stop(t + note.duration + 0.05);

    const harmonicRatio = note.harmonicRatio ?? 2;
    if (harmonicRatio > 0) {
      // Soft harmonic so the tone is recognisable on small speakers.
      const harmonic = ctx.createOscillator();
      const harmonicGain = ctx.createGain();
      harmonic.type = 'triangle';
      harmonic.frequency.setValueAtTime(note.frequency * harmonicRatio, t);
      if (note.endFrequency) {
        harmonic.frequency.exponentialRampToValueAtTime(
          note.endFrequency * harmonicRatio,
          t + note.duration,
        );
      }
      harmonicGain.gain.setValueAtTime(0, t);
      harmonicGain.gain.linearRampToValueAtTime(
        note.gain * (note.harmonicGainRatio ?? 0.25),
        t + 0.015,
      );
      harmonicGain.gain.exponentialRampToValueAtTime(0.0001, t + note.duration * 0.7);
      harmonic.connect(harmonicGain).connect(ctx.destination);
      harmonic.start(t);
      harmonic.stop(t + note.duration);
    }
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

/** Settings Preview button — plays the requested app sound; tap = gesture. */
export const previewNotificationSound = async (
  choice: NotificationSoundChoice = 'app',
): Promise<boolean> => {
  if (!isAppNotificationSound(choice)) return false;
  const ctx = getAudioContext();
  if (!ctx) return false;
  try {
    if (ctx.state === 'suspended') await ctx.resume();
    if (ctx.state !== 'running') return false;
    scheduleChime(ctx, choice);
    lastChimeAt = Date.now();
    return true;
  } catch {
    return false;
  }
};

/**
 * Play the chime for a real in-app notification. Returns false (and
 * stays silent) when the choice is not an app sound, the app is hidden,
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
    scheduleChime(ctx, choice as AppNotificationSoundChoice);
    lastChimeKey = key || null;
    lastChimeAt = now;
    return true;
  } catch {
    return false;
  }
};
