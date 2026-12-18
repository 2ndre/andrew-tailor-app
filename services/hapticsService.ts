import { Capacitor } from "@capacitor/core";
import { Haptics, ImpactStyle, NotificationType } from "@capacitor/haptics";
import { useAppStore } from "../store/useAppStore";
import { AppSettings } from "../types";

/**
 * Provides haptic feedback on native devices (Capacitor Haptics)
 * with graceful Vibration API fallback on mobile web/PWA devices.
 */

const getMergedSettings = (overrideSettings?: Partial<AppSettings>): AppSettings => {
  const { settings } = useAppStore.getState();
  return overrideSettings ? { ...settings, ...overrideSettings } : settings;
};

export const isHapticsSupportedDevice = (): boolean => {
  if (Capacitor.isNativePlatform()) return true;
  if (typeof navigator === "undefined") return false;
  const isMobileUa = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent || "");
  return isMobileUa && typeof navigator.vibrate === "function";
};

const canVibrate = (overrideSettings?: Partial<AppSettings>): boolean => {
  const settings = getMergedSettings(overrideSettings);
  if (settings.enableHaptics === false) return false;
  return isHapticsSupportedDevice();
};

const webVibrate = (pattern: number | number[]) => {
  try {
    if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
      navigator.vibrate(pattern);
    }
  } catch {}
};

const impactToMs = (style: ImpactStyle): number => {
  switch (style) {
    case ImpactStyle.Light:
      return 12;
    case ImpactStyle.Heavy:
      return 36;
    case ImpactStyle.Medium:
    default:
      return 22;
  }
};

export const hapticImpact = (
  overrideStyle?: ImpactStyle,
  overrideSettings?: Partial<AppSettings>
) => {
  if (!canVibrate(overrideSettings)) return;

  let style = overrideStyle;
  if (!style) {
    const { hapticIntensity } = getMergedSettings(overrideSettings);
    switch (hapticIntensity) {
      case "light":
        style = ImpactStyle.Light;
        break;
      case "heavy":
        style = ImpactStyle.Heavy;
        break;
      default:
        style = ImpactStyle.Medium;
    }
  }

  if (Capacitor.isNativePlatform()) {
    void Haptics.impact({ style }).catch(() => {});
  } else {
    webVibrate(impactToMs(style));
  }
};

// --- Rhythmic Patterns ---

export const hapticPatternSuccess = async (overrideSettings?: Partial<AppSettings>) => {
  if (!canVibrate(overrideSettings)) return;
  if (!Capacitor.isNativePlatform()) {
    webVibrate([12, 60, 12, 60, 28]);
    return;
  }
  try {
    await Haptics.impact({ style: ImpactStyle.Light });
    await new Promise((r) => setTimeout(r, 100));
    await Haptics.impact({ style: ImpactStyle.Light });
    await new Promise((r) => setTimeout(r, 100));
    await Haptics.notification({ type: NotificationType.Success });
  } catch {}
};

export const hapticPatternFailure = async (overrideSettings?: Partial<AppSettings>) => {
  if (!canVibrate(overrideSettings)) return;
  if (!Capacitor.isNativePlatform()) {
    webVibrate([35, 90, 45]);
    return;
  }
  try {
    await Haptics.impact({ style: ImpactStyle.Heavy });
    await new Promise((r) => setTimeout(r, 150));
    await Haptics.impact({ style: ImpactStyle.Heavy });
    await Haptics.notification({ type: NotificationType.Error });
  } catch {}
};

export const hapticSelectionChanged = (overrideSettings?: Partial<AppSettings>) => {
  if (!canVibrate(overrideSettings)) return;
  if (Capacitor.isNativePlatform()) {
    void Haptics.selectionStart()
      .then(() => Haptics.selectionChanged())
      .then(() => Haptics.selectionEnd())
      .catch(() => {});
  } else {
    webVibrate(8);
  }
};

// --- Standard Helpers ---

export const hapticImpactLight = (overrideSettings?: Partial<AppSettings>) => {
  hapticImpact(undefined, overrideSettings);
};

export const hapticImpactMedium = (overrideSettings?: Partial<AppSettings>) => {
  hapticImpact(ImpactStyle.Medium, overrideSettings);
};

export const hapticNotificationSuccess = (overrideSettings?: Partial<AppSettings>) => {
  if (!canVibrate(overrideSettings)) return;
  if (Capacitor.isNativePlatform()) {
    void Haptics.notification({ type: NotificationType.Success }).catch(() => {});
  } else {
    webVibrate([16, 45, 24]);
  }
};

export const hapticNotificationWarning = (overrideSettings?: Partial<AppSettings>) => {
  if (!canVibrate(overrideSettings)) return;
  if (Capacitor.isNativePlatform()) {
    void Haptics.notification({ type: NotificationType.Warning }).catch(() => {});
  } else {
    webVibrate([25, 50, 25]);
  }
};

export const hapticNotificationError = (overrideSettings?: Partial<AppSettings>) => {
  if (!canVibrate(overrideSettings)) return;
  if (Capacitor.isNativePlatform()) {
    void Haptics.notification({ type: NotificationType.Error }).catch(() => {});
  } else {
    webVibrate([40, 60, 40]);
  }
};
