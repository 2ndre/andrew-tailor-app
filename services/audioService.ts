import { useAppStore } from "../store/useAppStore";
import { AppSettings } from "../types";

let audioCtx: AudioContext | null = null;
let lastNotificationTime = 0;

export type SoundTheme = "soft" | "retro" | "modern";

export type SoundType =
  | "success"
  | "error"
  | "click"
  | "confirm"
  | "cancel"
  | "scan_success"
  | "notification";

const getAudioContext = (): AudioContext | null => {
  if (typeof window === "undefined") return null;
  if (!audioCtx || audioCtx.state === "closed") {
    try {
      const AudioCtx =
        window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        audioCtx = new AudioCtx();
      }
    } catch {
      return null;
    }
  }
  return audioCtx;
};

const safeDisconnect = (nodes: AudioNode[]) => {
  for (const node of nodes) {
    try {
      node.disconnect();
    } catch {}
  }
};

const triggerTone = (
  ctx: AudioContext,
  type: SoundType,
  theme: SoundTheme,
  rawVolume: number
) => {
  try {
    const volume = Math.min(1, Math.max(0.01, rawVolume));
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.onended = () => safeDisconnect([osc, gain]);

    if (theme === "retro") {
      osc.type = "square";
    } else if (theme === "modern") {
      osc.type = type === "click" ? "triangle" : "sawtooth";
    } else {
      osc.type = "sine";
    }

    const baseGain = Math.max(0.001, volume * 0.2);
    gain.gain.setValueAtTime(baseGain, now);

    switch (type) {
      case "success":
      case "scan_success":
        if (theme === "retro") {
          osc.frequency.setValueAtTime(900, now);
          osc.frequency.setValueAtTime(1800, now + 0.1);
          gain.gain.setValueAtTime(Math.max(0.001, volume * 0.12), now);
          gain.gain.linearRampToValueAtTime(0.0001, now + 0.3);
          osc.start(now);
          osc.stop(now + 0.3);
        } else if (theme === "modern") {
          osc.frequency.setValueAtTime(420, now);
          osc.frequency.exponentialRampToValueAtTime(1220, now + 0.15);
          gain.gain.setValueAtTime(Math.max(0.001, volume * 0.15), now);
          gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.16);
          osc.start(now);
          osc.stop(now + 0.16);
        } else {
          osc.frequency.setValueAtTime(800, now);
          osc.frequency.linearRampToValueAtTime(1200, now + 0.1);
          gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.16);
          osc.start(now);
          osc.stop(now + 0.16);
        }
        break;

      case "error":
        osc.type = "sawtooth";
        if (theme === "retro") {
          osc.frequency.setValueAtTime(150, now);
          gain.gain.setValueAtTime(Math.max(0.001, volume * 0.2), now);
          gain.gain.linearRampToValueAtTime(0.0001, now + 0.3);
          osc.start(now);
          osc.stop(now + 0.3);
        } else {
          osc.frequency.setValueAtTime(150, now);
          osc.frequency.linearRampToValueAtTime(100, now + 0.2);
          gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.21);
          osc.start(now);
          osc.stop(now + 0.21);
        }
        break;

      case "confirm":
        osc.frequency.setValueAtTime(theme === "retro" ? 440 : 660, now);
        osc.frequency.exponentialRampToValueAtTime(
          theme === "retro" ? 880 : 440,
          now + 0.1
        );
        gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.15);
        osc.start(now);
        osc.stop(now + 0.15);
        break;

      case "cancel":
        osc.type = "triangle";
        osc.frequency.setValueAtTime(400, now);
        osc.frequency.linearRampToValueAtTime(200, now + 0.1);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.11);
        osc.start(now);
        osc.stop(now + 0.11);
        break;

      case "notification":
        if (theme === "retro") {
          osc.frequency.setValueAtTime(600, now);
          osc.frequency.setValueAtTime(900, now + 0.08);
          osc.frequency.setValueAtTime(1200, now + 0.16);
          gain.gain.setValueAtTime(Math.max(0.001, volume * 0.12), now);
          gain.gain.linearRampToValueAtTime(0.0001, now + 0.35);
          osc.start(now);
          osc.stop(now + 0.35);
        } else if (theme === "modern") {
          osc.frequency.setValueAtTime(800, now);
          osc.frequency.setValueAtTime(1200, now + 0.08);
          gain.gain.setValueAtTime(Math.max(0.001, volume * 0.15), now);
          gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.12);

          const gain2 = ctx.createGain();
          const osc2 = ctx.createOscillator();
          osc2.type = "sawtooth";
          osc2.connect(gain2);
          gain2.connect(ctx.destination);
          osc2.onended = () => safeDisconnect([osc2, gain2]);

          osc2.frequency.setValueAtTime(1000, now + 0.15);
          gain2.gain.setValueAtTime(0.0001, now);
          gain2.gain.setValueAtTime(Math.max(0.001, volume * 0.15), now + 0.15);
          gain2.gain.exponentialRampToValueAtTime(0.0001, now + 0.28);

          osc.start(now);
          osc.stop(now + 0.13);
          osc2.start(now + 0.15);
          osc2.stop(now + 0.29);
        } else {
          osc.frequency.setValueAtTime(660, now);
          osc.frequency.exponentialRampToValueAtTime(880, now + 0.1);
          gain.gain.setValueAtTime(Math.max(0.001, volume * 0.15), now);
          gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.15);

          const gain2 = ctx.createGain();
          const osc2 = ctx.createOscillator();
          osc2.type = "sine";
          osc2.connect(gain2);
          gain2.connect(ctx.destination);
          osc2.onended = () => safeDisconnect([osc2, gain2]);

          osc2.frequency.setValueAtTime(880, now + 0.18);
          gain2.gain.setValueAtTime(0.0001, now);
          gain2.gain.setValueAtTime(Math.max(0.001, volume * 0.15), now + 0.18);
          gain2.gain.exponentialRampToValueAtTime(0.0001, now + 0.36);

          osc.start(now);
          osc.stop(now + 0.16);
          osc2.start(now + 0.18);
          osc2.stop(now + 0.37);
        }
        break;

      case "click":
      default:
        osc.frequency.setValueAtTime(theme === "retro" ? 600 : 1000, now);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.05);
        osc.start(now);
        osc.stop(now + 0.05);
        break;
    }
  } catch {}
};

const playSound = (
  type: SoundType,
  overrideSettings?: Partial<AppSettings>,
  bypassThrottle = false
) => {
  const globalSettings = useAppStore.getState().settings;
  const settings = overrideSettings
    ? { ...globalSettings, ...overrideSettings }
    : globalSettings;

  if (settings.enableSounds === false) return;

  if (
    (type === "click" || type === "confirm" || type === "cancel") &&
    settings.enableClickSounds === false
  ) {
    return;
  }

  if (
    (type === "success" ||
      type === "error" ||
      type === "scan_success" ||
      type === "notification") &&
    settings.enableNotificationSounds === false
  ) {
    return;
  }

  const volume =
    settings.soundVolume !== undefined ? settings.soundVolume : 0.5;
  if (volume <= 0) return;

  if (type === "notification" && !bypassThrottle) {
    const nowMs = Date.now();
    if (nowMs - lastNotificationTime < 1500) return;
    lastNotificationTime = nowMs;
  }

  const ctx = getAudioContext();
  if (!ctx) return;

  const theme: SoundTheme = settings.soundTheme || "soft";

  if (ctx.state === "suspended") {
    ctx
      .resume()
      .then(() => triggerTone(ctx, type, theme, volume))
      .catch(() => {});
    return;
  }

  triggerTone(ctx, type, theme, volume);
};

export const playSuccess = (overrideSettings?: Partial<AppSettings>) =>
  playSound("success", overrideSettings);
export const playError = (overrideSettings?: Partial<AppSettings>) =>
  playSound("error", overrideSettings);
export const playClick = (overrideSettings?: Partial<AppSettings>) =>
  playSound("click", overrideSettings);
export const playConfirm = (overrideSettings?: Partial<AppSettings>) =>
  playSound("confirm", overrideSettings);
export const playCancel = (overrideSettings?: Partial<AppSettings>) =>
  playSound("cancel", overrideSettings);
export const playScanSuccess = (overrideSettings?: Partial<AppSettings>) =>
  playSound("scan_success", overrideSettings);
export const playNotification = (
  overrideSettings?: Partial<AppSettings>,
  bypassThrottle = false
) => playSound("notification", overrideSettings, bypassThrottle);
