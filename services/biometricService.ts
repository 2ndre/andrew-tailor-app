import { Capacitor } from "@capacitor/core";
import { NativeBiometric, BiometryType } from "@capgo/capacitor-native-biometric";
import {
  getNativeBackgroundNotificationsPlugin,
  getNativeIosBridgePlugin,
  isElectron,
} from "./platformService";

const WEB_BIOMETRIC_KEY = "andrew_web_biometric_cred_id";
const WEB_BIOMETRIC_TYPE_KEY = "andrew_web_biometric_type";

export type BiometricAuthType =
  | "face"
  | "fingerprint"
  | "both"
  | "webauthn"
  | "none";

export type BiometricEnvironment =
  | "android"
  | "ios"
  | "electron_windows"
  | "electron_mac"
  | "electron_linux"
  | "web_pwa"
  | "iframe_blocked"
  | "unsupported";

export interface BiometricInfo {
  isAvailable: boolean;
  hasFace: boolean;
  hasFingerprint: boolean;
  authType: BiometricAuthType;
  label: string;
  sublabel: string;
  biometryTypeRaw?: number;
  environment?: BiometricEnvironment;
  notEnrolled?: boolean;
  lockout?: boolean;
  hardwareUnavailable?: boolean;
  strongAvailable?: boolean;
  weakAvailable?: boolean;
  weakFaceOnlyMode?: boolean;
  deviceSecure?: boolean;
  hasFaceHardware?: boolean;
  hasFingerprintHardware?: boolean;
  sdkInt?: number;
}

export interface BiometricVerifyResult {
  success: boolean;
  cancelled?: boolean;
  notEnrolled?: boolean;
  lockout?: boolean;
  hardwareUnavailable?: boolean;
  modeUsed?: "face" | "fingerprint" | "both" | "any";
  method?: string;
  message?: string;
}

let lastBiometricResult: BiometricVerifyResult | null = null;

export const getLastBiometricResult = (): BiometricVerifyResult | null =>
  lastBiometricResult;

export const getLastBiometricError = (): string | null => {
  if (!lastBiometricResult || lastBiometricResult.success) return null;
  return lastBiometricResult.message || null;
};

export const clearLastBiometricResult = (): void => {
  lastBiometricResult = null;
};

function recordResult(result: BiometricVerifyResult): BiometricVerifyResult {
  lastBiometricResult = result;
  return result;
}

export const getBiometricEnvironment = (): BiometricEnvironment => {
  if (Capacitor.isNativePlatform()) {
    const plat = Capacitor.getPlatform();
    if (plat === "android") return "android";
    if (plat === "ios") return "ios";
  }
  if (typeof window === "undefined") return "unsupported";
  if (isElectron()) {
    const ua = navigator.userAgent.toLowerCase();
    if (ua.includes("win")) return "electron_windows";
    if (ua.includes("mac")) return "electron_mac";
    return "electron_linux";
  }
  if (!isWebAuthnPolicyAllowed()) return "iframe_blocked";
  if (window.PublicKeyCredential) return "web_pwa";
  return "unsupported";
};

// Helper to convert base64url to Uint8Array
function base64UrlToUint8Array(base64url: string): Uint8Array<ArrayBuffer> {
  const padding = "=".repeat((4 - (base64url.length % 4)) % 4);
  const base64 = (base64url + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(base64);
  const rawLength = raw.length;
  const array = new Uint8Array(new ArrayBuffer(rawLength));
  for (let i = 0; i < rawLength; i++) {
    array[i] = raw.charCodeAt(i);
  }
  return array;
}

function mapWebAuthnError(err: any, mode: "face" | "fingerprint" | "both" | "any"): BiometricVerifyResult {
  const name = String(err?.name || "");
  if (name === "NotAllowedError" || name === "AbortError") {
    return {
      success: false,
      cancelled: true,
      modeUsed: mode,
      method: "webauthn",
      message: "تم إلغاء التحقق الحيوي أو انتهت مهلة الانتظار.",
    };
  }
  if (name === "NotSupportedError" || name === "SecurityError") {
    return {
      success: false,
      hardwareUnavailable: true,
      modeUsed: mode,
      method: "webauthn",
      message:
        "المصادقة الحيوية غير مدعومة في هذا المتصفح أو النافذة. تأكد من تفعيل Windows Hello / Touch ID وفتح التطبيق في نافذة مستقلة.",
    };
  }
  if (name === "InvalidStateError") {
    return {
      success: false,
      modeUsed: mode,
      method: "webauthn",
      message: "هذا المفتاح الحيوي مسجل بالفعل على الجهاز. يرجى إعادة المحاولة.",
    };
  }
  return {
    success: false,
    modeUsed: mode,
    method: "webauthn",
    message: "تعذر التحقق الحيوي عبر المتصفح. يمكنك إعادة المحاولة أو إدخال رمز PIN.",
  };
}

/**
 * Check if the browser document / iframe Permissions Policy allows WebAuthn (publickey-credentials)
 */
export const isWebAuthnPolicyAllowed = (): boolean => {
  if (typeof window === "undefined" || typeof document === "undefined") {
    return false;
  }

  const pp: any =
    (document as any).permissionsPolicy || (document as any).featurePolicy;
  if (pp && typeof pp.allowsFeature === "function") {
    try {
      if (pp.allowsFeature("publickey-credentials-create") === false) {
        return false;
      }
      if (pp.allowsFeature("publickey-credentials-get") === false) {
        return false;
      }
    } catch {
      // Ignored if browser throws on unknown feature name
    }
  }

  let inIframe = false;
  try {
    inIframe = window.self !== window.top;
  } catch {
    inIframe = true;
  }

  if (inIframe) {
    if (pp && typeof pp.allowsFeature === "function") {
      try {
        const canCreate = pp.allowsFeature("publickey-credentials-create");
        const canGet = pp.allowsFeature("publickey-credentials-get");
        if (!canCreate || !canGet) {
          return false;
        }
      } catch {
        return false;
      }
    } else {
      return false;
    }
  }

  return true;
};

/**
 * Open OS biometric / security settings so the user can enroll Face Unlock / Fingerprint.
 */
export const openBiometricSettings = async (): Promise<boolean> => {
  if (Capacitor.isNativePlatform()) {
    const plat = Capacitor.getPlatform();
    if (plat === "android") {
      const nativeBg = getNativeBackgroundNotificationsPlugin();
      if (nativeBg?.openSecuritySettings) {
        try {
          const res = await nativeBg.openSecuritySettings();
          return !!res?.opened;
        } catch {
          return false;
        }
      }
    } else if (plat === "ios") {
      const iosBridge = getNativeIosBridgePlugin();
      if (iosBridge?.openSecuritySettings) {
        try {
          const res = await iosBridge.openSecuritySettings();
          return !!res?.opened;
        } catch {
          return false;
        }
      }
    }
  }
  return false;
};

/**
 * Check if the device / browser supports biometrics (Face ID, Face Unlock, Fingerprint, or Windows Hello)
 */
export const isBiometricSupported = async (): Promise<boolean> => {
  const info = await getBiometricInfo();
  return info.isAvailable;
};

/**
 * Get detailed information about available biometrics across Android, iOS, Electron/Desktop, and Web/PWA.
 */
export const getBiometricInfo = async (): Promise<BiometricInfo> => {
  const env = getBiometricEnvironment();

  // --- ANDROID NATIVE (supports Class 2 BIOMETRIC_WEAK Face Unlock + Class 3 Fingerprint) ---
  if (env === "android") {
    const nativeBg = getNativeBackgroundNotificationsPlugin();
    if (nativeBg?.getBiometricCapabilities) {
      try {
        const caps = await nativeBg.getBiometricCapabilities();
        const isAvailable = !!caps.isAvailable;
        const hasFace = !!caps.hasFace;
        const hasFingerprint = !!caps.hasFingerprint;
        const notEnrolled = !!caps.notEnrolled;

        if (!isAvailable) {
          return {
            isAvailable: false,
            hasFace: !!caps.hasFaceHardware,
            hasFingerprint: !!caps.hasFingerprintHardware,
            authType: "none",
            environment: env,
            notEnrolled,
            hardwareUnavailable: !!caps.hardwareUnavailable,
            strongAvailable: false,
            weakAvailable: false,
            deviceSecure: !!caps.deviceSecure,
            hasFaceHardware: !!caps.hasFaceHardware,
            hasFingerprintHardware: !!caps.hasFingerprintHardware,
            sdkInt: caps.sdkInt,
            label: notEnrolled
              ? "غير مسجّل في إعدادات الهاتف"
              : "غير متاح على هذا الجهاز",
            sublabel: notEnrolled
              ? "يرجى إضافة بصمة وجه أو إصبع من إعدادات الأمان في الهاتف أولاً ثم إعادة المحاولة."
              : "الجهاز لا يحتوي على مستشعر بصمة وجه أو إصبع جاهز للاستخدام.",
          };
        }

        const authType: BiometricAuthType =
          hasFace && hasFingerprint
            ? "both"
            : hasFace
            ? "face"
            : hasFingerprint
            ? "fingerprint"
            : "both";

        const label =
          authType === "both"
            ? "بصمة الوجه وبصمة الإصبع"
            : authType === "face"
            ? "التعرف على الوجه (Face Unlock)"
            : "بصمة الإصبع (Fingerprint)";

        const sublabel = caps.weakFaceOnlyMode
          ? "يدعم بصمة الوجه (الفئة المرنة BIOMETRIC_WEAK) وبصمة الإصبع بدون تأكيد إضافي"
          : authType === "both"
          ? "يدعم التعرف على الوجه وبصمة الإصبع عبر نظام Android Biometric"
          : "معتمد ومجهز على هاتفك الأندرويد";

        return {
          isAvailable: true,
          hasFace,
          hasFingerprint,
          authType,
          label,
          sublabel,
          environment: env,
          notEnrolled: false,
          hardwareUnavailable: false,
          strongAvailable: !!caps.strongAvailable,
          weakAvailable: !!caps.weakAvailable,
          weakFaceOnlyMode: !!caps.weakFaceOnlyMode,
          deviceSecure: !!caps.deviceSecure,
          hasFaceHardware: !!caps.hasFaceHardware,
          hasFingerprintHardware: !!caps.hasFingerprintHardware,
          sdkInt: caps.sdkInt,
        };
      } catch (e) {
        console.warn("Android native biometric capability check failed, falling back:", e);
      }
    }
  }

  // --- iOS NATIVE (LocalAuthentication Face ID / Touch ID / Optic ID) ---
  if (env === "ios") {
    const iosBridge = getNativeIosBridgePlugin();
    if (iosBridge?.getBiometricCapabilities) {
      try {
        const caps = await iosBridge.getBiometricCapabilities();
        const isAvailable = !!caps.isAvailable;
        const hasFace = !!caps.hasFace;
        const hasFingerprint = !!caps.hasFingerprint;
        const notEnrolled = !!caps.notEnrolled;
        const lockout = !!caps.lockout;

        if (!isAvailable) {
          return {
            isAvailable: false,
            hasFace,
            hasFingerprint,
            authType: "none",
            environment: env,
            notEnrolled,
            lockout,
            hardwareUnavailable: !!caps.hardwareUnavailable,
            deviceSecure: !!caps.deviceSecure,
            label: notEnrolled
              ? "غير مفعّل في إعدادات الآيفون"
              : lockout
              ? "البصمة موقوفة مؤقتاً"
              : "غير مدعوم بالجهاز",
            sublabel: notEnrolled
              ? "يرجى تفعيل Face ID أو Touch ID من إعدادات الجهاز أولاً."
              : lockout
              ? "استخدم رمز القفل (PIN) أو أعد فتح قفل الجهاز لإعادة تفعيل البصمة."
              : "الجهاز لا يحتوي على Face ID أو Touch ID مجهز.",
          };
        }

        const isFace = hasFace || caps.biometryType === "faceID" || caps.biometryType === "opticID";
        return {
          isAvailable: true,
          hasFace: isFace,
          hasFingerprint: hasFingerprint || !isFace,
          authType: isFace ? "face" : "fingerprint",
          environment: env,
          strongAvailable: true,
          weakAvailable: true,
          deviceSecure: !!caps.deviceSecure,
          label: isFace
            ? "بصمة الوجه (Face ID)"
            : "بصمة الإصبع (Touch ID)",
          sublabel: "معتمدة عبر Apple LocalAuthentication",
        };
      } catch (e) {
        console.warn("iOS native biometric capability check failed, falling back:", e);
      }
    }
  }

  // --- NATIVE FALLBACK (@capgo/capacitor-native-biometric) ---
  if (Capacitor.isNativePlatform()) {
    try {
      const result = await NativeBiometric.isAvailable();
      const raw = result.biometryType;
      const isAvailable = !!result.isAvailable;

      if (!isAvailable) {
        return {
          isAvailable: false,
          hasFace: false,
          hasFingerprint: false,
          authType: "none",
          environment: env,
          label: "غير مدعوم بالجهاز",
          sublabel: "الجهاز لا يحتوي على مستشعر بصمة أو كاميرا وجه مجهزة",
          biometryTypeRaw: raw,
        };
      }

      const isFace =
        raw === BiometryType.FACE_ID ||
        raw === BiometryType.FACE_AUTHENTICATION;
      const isFingerprint =
        raw === BiometryType.TOUCH_ID ||
        raw === BiometryType.FINGERPRINT;
      const isMultiple = raw === BiometryType.MULTIPLE;

      if (isFace) {
        return {
          isAvailable: true,
          hasFace: true,
          hasFingerprint: false,
          authType: "face",
          environment: env,
          label:
            raw === BiometryType.FACE_ID
              ? "بصمة الوجه (Face ID)"
              : "التعرف على الوجه (Face Unlock)",
          sublabel: "معتمدة ومجهزة على هاتفك المحمول",
          biometryTypeRaw: raw,
        };
      }

      if (isFingerprint) {
        return {
          isAvailable: true,
          hasFace: false,
          hasFingerprint: true,
          authType: "fingerprint",
          environment: env,
          label:
            raw === BiometryType.TOUCH_ID
              ? "بصمة الإصبع (Touch ID)"
              : "بصمة الإصبع (Fingerprint)",
          sublabel: "معتمدة ومجهزة على هاتفك المحمول",
          biometryTypeRaw: raw,
        };
      }

      if (isMultiple) {
        return {
          isAvailable: true,
          hasFace: true,
          hasFingerprint: true,
          authType: "both",
          environment: env,
          label: "بصمة الوجه وبصمة الإصبع",
          sublabel: "الجهاز يدعم كلاً من التعرف على الوجه وبصمة الإصبع معاً",
          biometryTypeRaw: raw,
        };
      }

      return {
        isAvailable: true,
        hasFace: true,
        hasFingerprint: true,
        authType: "both",
        environment: env,
        label: "المصادقة الحيوية (Biometrics)",
        sublabel: "بصمة الوجه أو الإصبع",
        biometryTypeRaw: raw,
      };
    } catch (e) {
      console.warn("Failed to get native biometric details:", e);
      return {
        isAvailable: false,
        hasFace: false,
        hasFingerprint: false,
        authType: "none",
        environment: env,
        label: "خطأ في فحص المستشعر",
        sublabel: "",
      };
    }
  }

  // --- WEB / PWA / ELECTRON DESKTOP ---
  if (typeof window !== "undefined" && window.PublicKeyCredential) {
    if (!isWebAuthnPolicyAllowed()) {
      return {
        isAvailable: false,
        hasFace: false,
        hasFingerprint: false,
        authType: "none",
        environment: "iframe_blocked",
        label: "غير مدعوم داخل نافذة المعاينة (Iframe)",
        sublabel:
          "تعمل البصمة تلقائياً في النافذة المستقلة والتطبيق المثبت (PWA / Windows / Android / iOS)",
      };
    }

    try {
      const isAvailable =
        await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
      if (!isAvailable) {
        return {
          isAvailable: false,
          hasFace: false,
          hasFingerprint: false,
          authType: "none",
          environment: env,
          notEnrolled: true,
          label: "غير مفعّل أو غير مدعوم بالمتصفح",
          sublabel:
            "يتطلب تفعيل Windows Hello / Touch ID / قفل الشاشة في نظام التشغيل أو استخدام متصفح حديث.",
        };
      }

      const ua = navigator.userAgent.toLowerCase();
      const isMac = ua.includes("mac");
      const isWindows = ua.includes("win");
      const isIos = ua.includes("iphone") || ua.includes("ipad");
      const isAndroid = ua.includes("android");

      let label = "المصادقة الحيوية (WebAuthn / Passkey)";
      let sublabel = "بصمة الوجه أو بصمة الإصبع";

      if (isWindows) {
        label = isElectron()
          ? "Windows Hello (بصمة الوجه أو الإصبع - سطح المكتب)"
          : "Windows Hello (بصمة الوجه أو الإصبع)";
        sublabel = "التعرف على الوجه أو قارئ البصمة لنظام ويندوز";
      } else if (isIos) {
        label = "بصمة الوجه Face ID / Touch ID";
        sublabel = "المصادقة السريعة لنظام Apple";
      } else if (isMac) {
        label = "Touch ID / بصمة الماك";
        sublabel = "المصادقة البيومترية لنظام macOS";
      } else if (isAndroid) {
        label = "بصمة الوجه أو الإصبع (Android WebAuthn)";
        sublabel = "مستشعر الهاتف للويب وتطبيق PWA";
      }

      return {
        isAvailable: true,
        hasFace: true,
        hasFingerprint: true,
        authType: "both",
        environment: env,
        strongAvailable: true,
        weakAvailable: true,
        label,
        sublabel,
      };
    } catch (e) {
      console.warn("Web biometric check failed:", e);
    }
  }

  return {
    isAvailable: false,
    hasFace: false,
    hasFingerprint: false,
    authType: "none",
    environment: "unsupported",
    label: "غير مدعوم",
    sublabel: "",
  };
};

/**
 * Specifically check if Face ID / Face Authentication is supported
 */
export const isFaceIdSupported = async (): Promise<boolean> => {
  const info = await getBiometricInfo();
  return info.hasFace && (info.isAvailable || !!info.notEnrolled);
};

/**
 * Specifically check if Fingerprint / Touch ID is supported
 */
export const isFingerprintSupported = async (): Promise<boolean> => {
  const info = await getBiometricInfo();
  return info.hasFingerprint && (info.isAvailable || !!info.notEnrolled);
};

export const isBiometricEnrolled = (): boolean => {
  if (Capacitor.isNativePlatform()) {
    return true;
  }
  return (
    !!localStorage.getItem(WEB_BIOMETRIC_KEY) ||
    !!localStorage.getItem("andrew_face_camera_enrolled")
  );
};

export const isBiometricEnrolledAsync = async (): Promise<boolean> => {
  if (Capacitor.isNativePlatform()) {
    const info = await getBiometricInfo();
    return info.isAvailable && !info.notEnrolled;
  }
  return isBiometricEnrolled();
};

/**
 * Run native biometric verification with Android BIOMETRIC_WEAK (Class 2 Face Unlock)
 * and iOS LocalAuthentication support, returning detailed status.
 */
async function verifyNativeDetailed(
  mode: "face" | "fingerprint" | "both",
  appName: string,
  customReason?: string,
  explicitTitle?: string
): Promise<BiometricVerifyResult> {
  const plat = Capacitor.getPlatform();
  const title =
    explicitTitle ||
    (mode === "face"
      ? "التحقق من بصمة الوجه"
      : mode === "fingerprint"
      ? "التحقق من بصمة الإصبع"
      : "التحقق الحيوي");
  const description =
    customReason ||
    (mode === "face"
      ? "يرجى النظر إلى الشاشة للتحقق من بصمة الوجه"
      : mode === "fingerprint"
      ? "يرجى لمس مستشعر البصمة للمتابعة"
      : "استخدم بصمة الوجه أو بصمة الإصبع للدخول");

  if (plat === "android") {
    const nativeBg = getNativeBackgroundNotificationsPlugin();
    if (nativeBg?.verifyBiometric) {
      try {
        const res = await nativeBg.verifyBiometric({
          mode,
          title,
          subtitle: appName,
          description,
          negativeButtonText: "استخدام الرمز",
          confirmationRequired: false,
        });
        return recordResult({
          success: !!res.success,
          cancelled: !!res.cancelled,
          notEnrolled: !!res.notEnrolled,
          lockout: !!res.lockout,
          hardwareUnavailable: !!res.hardwareUnavailable,
          modeUsed: mode,
          method: res.authenticatorLevel || "android_biometric_prompt",
          message: res.error,
        });
      } catch (e: any) {
        console.warn("Android verifyBiometric failed, falling back to NativeBiometric:", e);
      }
    }
  }

  if (plat === "ios") {
    const iosBridge = getNativeIosBridgePlugin();
    if (iosBridge?.verifyBiometric) {
      try {
        const res = await iosBridge.verifyBiometric({
          mode,
          reason: description,
          description,
          negativeButtonText: "استخدام الرمز",
        });
        return recordResult({
          success: !!res.success,
          cancelled: !!res.cancelled,
          notEnrolled: !!res.notEnrolled,
          lockout: !!res.lockout,
          hardwareUnavailable: !!res.hardwareUnavailable,
          modeUsed: mode,
          method: res.biometryType || "ios_local_auth",
          message: res.error,
        });
      } catch (e: any) {
        console.warn("iOS verifyBiometric failed, falling back to NativeBiometric:", e);
      }
    }
  }

  // Fallback to @capgo/capacitor-native-biometric
  try {
    await NativeBiometric.verifyIdentity({
      reason: description,
      title,
      subtitle: appName,
      description,
      negativeButtonText: "استخدام الرمز",
    });
    return recordResult({
      success: true,
      modeUsed: mode,
      method: "capacitor_native_biometric",
    });
  } catch (e: any) {
    const msg = String(e?.message || "");
    const code = Number(e?.code || 0);
    const cancelled =
      code === 10 ||
      code === 13 ||
      code === 16 ||
      /cancel/i.test(msg);
    const lockout = code === 7 || code === 9 || /lockout/i.test(msg);
    const notEnrolled = code === 11 || /not enrolled|no biometric/i.test(msg);

    return recordResult({
      success: false,
      cancelled,
      lockout,
      notEnrolled,
      modeUsed: mode,
      method: "capacitor_native_biometric",
      message: cancelled
        ? "تم إلغاء التحقق الحيوي."
        : lockout
        ? "تم قفل البصمة مؤقتاً لكثرة المحاولات. استخدم رمز PIN."
        : notEnrolled
        ? "لم يتم تسجيل بصمة وجه أو إصبع في إعدادات الجهاز."
        : "تعذر التحقق الحيوي. يرجى المحاولة مرة أخرى.",
    });
  }
}

/**
 * Enroll biometric credential
 */
export const enrollBiometric = async (
  appName: string = "أندرو",
  targetMode: "face" | "fingerprint" | "any" = "any"
): Promise<boolean> => {
  clearLastBiometricResult();

  if (Capacitor.isNativePlatform()) {
    const mode = targetMode === "any" ? "both" : targetMode;
    const title =
      targetMode === "face"
        ? "تفعيل بصمة الوجه"
        : targetMode === "fingerprint"
        ? "تفعيل بصمة الإصبع"
        : "تفعيل البصمة الحيوية";
    const reason =
      targetMode === "face"
        ? "يرجى النظر إلى الشاشة لتأكيد بصمة الوجه"
        : targetMode === "fingerprint"
        ? "يرجى لمس مستشعر البصمة لتأكيد بصمة الإصبع"
        : "يرجى تأكيد بصمة الوجه أو الإصبع لتفعيل الدخول التلقائي";

    const res = await verifyNativeDetailed(mode, appName, reason, title);
    return res.success;
  }

  // Web / PWA / Electron environment
  if (!window.PublicKeyCredential || !isWebAuthnPolicyAllowed()) {
    recordResult({
      success: false,
      hardwareUnavailable: true,
      modeUsed: targetMode,
      method: "webauthn",
      message:
        "المصادقة الحيوية غير متاحة في هذه النافذة. افتح التطبيق في متصفح مستقل أو تطبيق سطح المكتب.",
    });
    return false;
  }

  try {
    const challenge = new Uint8Array(32);
    window.crypto.getRandomValues(challenge);

    const userId = new Uint8Array(16);
    window.crypto.getRandomValues(userId);

    const credential = (await navigator.credentials.create({
      publicKey: {
        challenge,
        rp: { name: appName },
        user: {
          id: userId,
          name: "tailor@andrew.app",
          displayName: "مشغل الخياطة أندرو",
        },
        pubKeyCredParams: [
          { type: "public-key", alg: -7 },
          { type: "public-key", alg: -257 },
        ],
        authenticatorSelection: {
          authenticatorAttachment: "platform",
          userVerification: "required",
        },
        timeout: 60000,
      },
    })) as PublicKeyCredential | null;

    if (credential && credential.id) {
      localStorage.setItem(WEB_BIOMETRIC_KEY, credential.id);
      localStorage.setItem(WEB_BIOMETRIC_TYPE_KEY, targetMode);
      recordResult({ success: true, modeUsed: targetMode, method: "webauthn" });
      return true;
    }
    recordResult({
      success: false,
      modeUsed: targetMode,
      method: "webauthn",
      message: "لم يتم إنشاء مفتاح مصادقة حيوية.",
    });
    return false;
  } catch (e: any) {
    console.warn("WebAuthn enrollment failed or cancelled:", e);
    recordResult(mapWebAuthnError(e, targetMode));
    return false;
  }
};

/**
 * Detailed biometric authentication returning structured error/cancel/enrollment states.
 */
export const authenticateBiometricDetailed = async (
  mode: "face" | "fingerprint" | "both" = "both",
  appName: string = "أندرو",
  customReason?: string
): Promise<BiometricVerifyResult> => {
  clearLastBiometricResult();

  if (Capacitor.isNativePlatform()) {
    return verifyNativeDetailed(mode, appName, customReason);
  }

  // Web / PWA / Windows Hello / Electron environment
  if (!window.PublicKeyCredential || !isWebAuthnPolicyAllowed()) {
    return recordResult({
      success: false,
      hardwareUnavailable: true,
      modeUsed: mode,
      method: "webauthn",
      message:
        "تعمل البصمة في النافذة المستقلة أو التطبيق المثبت (Windows / PWA / Android / iOS).",
    });
  }

  const savedCredId = localStorage.getItem(WEB_BIOMETRIC_KEY);

  if (!savedCredId) {
    const enrolled = await enrollBiometric(
      appName,
      mode === "both" ? "any" : mode
    );
    if (enrolled) {
      return recordResult({ success: true, modeUsed: mode, method: "webauthn" });
    }
    return (
      lastBiometricResult ||
      recordResult({
        success: false,
        modeUsed: mode,
        method: "webauthn",
        message: "تعذر تفعيل البصمة الحيوية لهذا الجهاز.",
      })
    );
  }

  try {
    const challenge = new Uint8Array(32);
    window.crypto.getRandomValues(challenge);

    const allowCredentials: PublicKeyCredentialDescriptor[] = [
      {
        type: "public-key",
        id: base64UrlToUint8Array(savedCredId),
      },
    ];

    const assertion = await navigator.credentials.get({
      publicKey: {
        challenge,
        allowCredentials,
        userVerification: "required",
        timeout: 60000,
      },
    });

    if (assertion) {
      return recordResult({ success: true, modeUsed: mode, method: "webauthn" });
    }
    return recordResult({
      success: false,
      modeUsed: mode,
      method: "webauthn",
      message: "تعذر التحقق الحيوي.",
    });
  } catch (e: any) {
    // If user explicitly cancelled, do NOT trigger a second confusing prompt!
    const name = String(e?.name || "");
    if (name === "NotAllowedError" || name === "AbortError") {
      return recordResult(mapWebAuthnError(e, mode));
    }

    console.warn("WebAuthn assertion failed, trying discoverable fallback...", e);

    try {
      const challenge = new Uint8Array(32);
      window.crypto.getRandomValues(challenge);
      const fallbackAssertion = await navigator.credentials.get({
        publicKey: {
          challenge,
          userVerification: "required",
          timeout: 60000,
        },
      });
      if (fallbackAssertion) {
        return recordResult({ success: true, modeUsed: mode, method: "webauthn" });
      }
      return recordResult({
        success: false,
        modeUsed: mode,
        method: "webauthn",
        message: "تعذر التحقق الحيوي.",
      });
    } catch (fallbackErr: any) {
      console.warn("Biometric authentication fallback failed", fallbackErr);
      return recordResult(mapWebAuthnError(fallbackErr, mode));
    }
  }
};

/**
 * Specifically authenticate using Face ID / Face Unlock
 */
export const authenticateWithFace = async (
  appName: string = "أندرو",
  customReason?: string
): Promise<boolean> => {
  const res = await authenticateBiometricDetailed(
    "face",
    appName,
    customReason || "يرجى النظر إلى الشاشة للتحقق من بصمة الوجه"
  );
  return res.success;
};

/**
 * Specifically authenticate using Fingerprint / Touch ID
 */
export const authenticateWithFingerprint = async (
  appName: string = "أندرو",
  customReason?: string
): Promise<boolean> => {
  const res = await authenticateBiometricDetailed(
    "fingerprint",
    appName,
    customReason || "يرجى لمس مستشعر البصمة للمتابعة"
  );
  return res.success;
};

/**
 * Universal biometric authentication honoring both Face Unlock and Fingerprint
 */
export const authenticateBiometric = async (
  appName: string = "أندرو",
  customReason?: string
): Promise<boolean> => {
  const res = await authenticateBiometricDetailed(
    "both",
    appName,
    customReason || "يرجى تأكيد بصمة الوجه أو الإصبع للدخول"
  );
  return res.success;
};

export const unenrollBiometric = (): void => {
  localStorage.removeItem(WEB_BIOMETRIC_KEY);
  localStorage.removeItem(WEB_BIOMETRIC_TYPE_KEY);
  localStorage.removeItem("andrew_face_camera_enrolled");
  clearLastBiometricResult();
};
