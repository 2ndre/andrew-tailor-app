import { Capacitor } from "@capacitor/core";
import { NativeBiometric, BiometryType } from "@capgo/capacitor-native-biometric";

const WEB_BIOMETRIC_KEY = "andrew_web_biometric_cred_id";
const WEB_BIOMETRIC_TYPE_KEY = "andrew_web_biometric_type";

export type BiometricAuthType = "face" | "fingerprint" | "both" | "webauthn" | "none";

export interface BiometricInfo {
  isAvailable: boolean;
  hasFace: boolean;
  hasFingerprint: boolean;
  authType: BiometricAuthType;
  label: string;
  sublabel: string;
  biometryTypeRaw?: number;
}

// Helper to convert ArrayBuffer to base64url
function arrayBufferToBase64Url(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=/g, "");
}

// Helper to convert base64url to Uint8Array
function base64UrlToUint8Array(base64url: string): Uint8Array {
  const padding = "=".repeat((4 - (base64url.length % 4)) % 4);
  const base64 = (base64url + padding)
    .replace(/-/g, "+")
    .replace(/_/g, "/");
  const raw = atob(base64);
  const rawLength = raw.length;
  const array = new Uint8Array(new ArrayBuffer(rawLength));
  for (let i = 0; i < rawLength; i++) {
    array[i] = raw.charCodeAt(i);
  }
  return array;
}

/**
 * Check if the browser document / iframe Permissions Policy allows WebAuthn (publickey-credentials)
 */
export const isWebAuthnPolicyAllowed = (): boolean => {
  if (typeof window === "undefined" || typeof document === "undefined") return false;

  // Check Permissions Policy API (document.permissionsPolicy or document.featurePolicy)
  const pp: any = (document as any).permissionsPolicy || (document as any).featurePolicy;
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

  // Detect if running inside an iframe (e.g. AI Studio preview or cross-origin embed)
  let inIframe = false;
  try {
    inIframe = window.self !== window.top;
  } catch {
    // Cross-origin access threw SecurityError -> definitely in a cross-origin iframe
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
      // In an iframe without permissionsPolicy API, WebAuthn is forbidden by default
      return false;
    }
  }

  return true;
};

/**
 * Check if the device / browser supports biometrics (Face ID, Fingerprint, or Windows Hello)
 */
export const isBiometricSupported = async (): Promise<boolean> => {
  if (Capacitor.isNativePlatform()) {
    try {
      const result = await NativeBiometric.isAvailable();
      return !!result.isAvailable;
    } catch (e) {
      console.warn("Native biometric availability check failed", e);
      return false;
    }
  }

  // Web / PWA / Electron environment (WebAuthn / Windows Hello)
  if (typeof window !== "undefined" && window.PublicKeyCredential) {
    // Check if Permissions Policy allows publickey-credentials in this document context
    if (!isWebAuthnPolicyAllowed()) {
      return false;
    }

    try {
      const isAvailable = await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
      return isAvailable;
    } catch (e) {
      console.warn("Web biometric availability check failed", e);
      return false;
    }
  }

  return false;
};

/**
 * Get detailed information about available biometrics (Face, Fingerprint, Iris, etc.)
 */
export const getBiometricInfo = async (): Promise<BiometricInfo> => {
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
          label: "غير مدعوم بالجهاز",
          sublabel: "الجهاز لا يحتوي على مستشعر بصمة أو كاميرا وجه مجهزة",
          biometryTypeRaw: raw,
        };
      }

      // Check biometry type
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
          label: raw === BiometryType.FACE_ID ? "بصمة الوجه (Face ID)" : "التعرف على الوجه (Face Unlock)",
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
          label: raw === BiometryType.TOUCH_ID ? "بصمة الإصبع (Touch ID)" : "بصمة الإصبع (Fingerprint)",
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
          label: "بصمة الوجه وبصمة الإصبع",
          sublabel: "الجهاز يدعم كلاً من التعرف على الوجه وبصمة الإصبع معاً",
          biometryTypeRaw: raw,
        };
      }

      // Fallback native
      return {
        isAvailable: true,
        hasFace: true,
        hasFingerprint: true,
        authType: "both",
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
        label: "خطأ في فحص المستشعر",
        sublabel: "",
      };
    }
  }

  // Web / PWA / Electron / Windows
  if (typeof window !== "undefined" && window.PublicKeyCredential) {
    if (!isWebAuthnPolicyAllowed()) {
      return {
        isAvailable: false,
        hasFace: false,
        hasFingerprint: false,
        authType: "none",
        label: "غير مدعوم داخل نافذة المعاينة (Iframe)",
        sublabel: "تعمل البصمة تلقائياً في النافذة المستقلة والتطبيق المثبت (PWA / Android / iOS)",
      };
    }

    try {
      const isAvailable = await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
      if (!isAvailable) {
        return {
          isAvailable: false,
          hasFace: false,
          hasFingerprint: false,
          authType: "none",
          label: "غير مدعوم بالمتصفح",
          sublabel: "يتطلب متصفحاً حديثاً ونظاماً يدعم المصادقة البيومترية",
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
        label = "Windows Hello (بصمة الوجه أو الإصبع)";
        sublabel = "التعرف على الوجه أو قارئ البصمة لنظام ويندوز";
      } else if (isIos) {
        label = "بصمة الوجه Face ID / Touch ID";
        sublabel = "المصادقة السريعة لنظام Apple";
      } else if (isMac) {
        label = "Touch ID / بصمة الماك";
        sublabel = "المصادقة البيومترية لنظام macOS";
      } else if (isAndroid) {
        label = "بصمة الوجه أو الإصبع (Android Biometric)";
        sublabel = "مستشعر الهاتف للويب والتطبيقات";
      }

      return {
        isAvailable: true,
        hasFace: true,
        hasFingerprint: true,
        authType: "both",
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
    label: "غير مدعوم",
    sublabel: "",
  };
};

/**
 * Specifically check if Face ID / Face Authentication is supported
 */
export const isFaceIdSupported = async (): Promise<boolean> => {
  const info = await getBiometricInfo();
  return info.isAvailable && info.hasFace;
};

/**
 * Specifically check if Fingerprint / Touch ID is supported
 */
export const isFingerprintSupported = async (): Promise<boolean> => {
  const info = await getBiometricInfo();
  return info.isAvailable && info.hasFingerprint;
};

export const isBiometricEnrolled = (): boolean => {
  if (Capacitor.isNativePlatform()) {
    return true;
  }
  return !!localStorage.getItem(WEB_BIOMETRIC_KEY) || !!localStorage.getItem("andrew_face_camera_enrolled");
};

/**
 * Enroll biometric credential
 */
export const enrollBiometric = async (
  appName: string = "أندرو",
  targetMode: "face" | "fingerprint" | "any" = "any"
): Promise<boolean> => {
  if (Capacitor.isNativePlatform()) {
    try {
      const reason =
        targetMode === "face"
          ? "يرجى النظر للكاميرا لتأكيد بصمة الوجه (Face ID)"
          : targetMode === "fingerprint"
          ? "يرجى لمس مستشعر البصمة لتأكيد بصمة الإصبع"
          : "يرجى تأكيد بصمة الوجه أو الإصبع لتفعيل الدخول التلقائي";

      await NativeBiometric.verifyIdentity({
        reason,
        title: targetMode === "face" ? "تفعيل بصمة الوجه" : "تفعيل البصمة",
        subtitle: appName,
        description: "استخدم بصمة الإصبع أو التعرف على الوجه",
      });
      return true;
    } catch (e) {
      console.warn("Native biometric enrollment verification failed", e);
      return false;
    }
  }

  // Web / PWA environment
  if (!window.PublicKeyCredential || !isWebAuthnPolicyAllowed()) {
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
      return true;
    }
    return false;
  } catch (e) {
    console.warn("WebAuthn enrollment failed or cancelled:", e);
    return false;
  }
};

/**
 * Specifically authenticate using Face ID / Face Recognition
 */
export const authenticateWithFace = async (
  appName: string = "أندرو",
  customReason?: string
): Promise<boolean> => {
  if (Capacitor.isNativePlatform()) {
    try {
      await NativeBiometric.verifyIdentity({
        reason: customReason || "يرجى النظر إلى الشاشة للتحقق من بصمة الوجه (Face ID)",
        title: "التحقق من بصمة الوجه",
        subtitle: appName,
        description: "استخدم التعرف على الوجه للمصادقة الفورية",
      });
      return true;
    } catch (e) {
      console.warn("Native Face authentication failed:", e);
      return false;
    }
  }

  return authenticateBiometric(appName, customReason);
};

/**
 * Specifically authenticate using Fingerprint / Touch ID
 */
export const authenticateWithFingerprint = async (
  appName: string = "أندرو",
  customReason?: string
): Promise<boolean> => {
  if (Capacitor.isNativePlatform()) {
    try {
      await NativeBiometric.verifyIdentity({
        reason: customReason || "يرجى لمس مستشعر البصمة للمتابعة",
        title: "التحقق من بصمة الإصبع",
        subtitle: appName,
        description: "استخدم قارئ بصمة الإصبع للمصادقة الفورية",
      });
      return true;
    } catch (e) {
      console.warn("Native Fingerprint authentication failed:", e);
      return false;
    }
  }

  return authenticateBiometric(appName, customReason);
};

/**
 * Universal biometric authentication with smart detection of Face vs Fingerprint
 */
export const authenticateBiometric = async (
  appName: string = "أندرو",
  customReason?: string
): Promise<boolean> => {
  if (Capacitor.isNativePlatform()) {
    try {
      await NativeBiometric.verifyIdentity({
        reason: customReason || "يرجى تأكيد بصمة الوجه أو الإصبع للدخول التلقائي",
        title: "تسجيل الدخول التلقائي",
        subtitle: appName,
        description: "استخدم بصمة الإصبع أو التعرف على الوجه",
      });
      return true;
    } catch (e) {
      console.warn("Native biometric auth verification failed", e);
      return false;
    }
  }

  // Web / PWA / Windows Hello environment
  if (!isWebAuthnPolicyAllowed()) {
    return false;
  }

  const savedCredId = localStorage.getItem(WEB_BIOMETRIC_KEY);

  // If no biometric key exists yet on this browser, enroll now seamlessly if policy allows
  if (!savedCredId) {
    try {
      const enrolled = await enrollBiometric(appName);
      return enrolled;
    } catch (err) {
      console.warn("Auto-enrollment skipped or failed:", err);
      return false;
    }
  }

  try {
    const challenge = new Uint8Array(32);
    window.crypto.getRandomValues(challenge);

    const allowCredentials: any[] = savedCredId
      ? [
          {
            type: "public-key",
            id: base64UrlToUint8Array(savedCredId),
          },
        ]
      : [];

    const assertion = await navigator.credentials.get({
      publicKey: {
        challenge,
        allowCredentials,
        userVerification: "required",
        timeout: 60000,
      },
    });

    return !!assertion;
  } catch (e: any) {
    console.warn("WebAuthn assertion failed, trying fallback...", e);

    // Fallback: If credential was revoked or not found, try discoverable passkey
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
      return !!fallbackAssertion;
    } catch (fallbackErr) {
      console.warn("Biometric authentication fallback failed", fallbackErr);
      return false;
    }
  }
};

export const unenrollBiometric = (): void => {
  localStorage.removeItem(WEB_BIOMETRIC_KEY);
  localStorage.removeItem(WEB_BIOMETRIC_TYPE_KEY);
  localStorage.removeItem("andrew_face_camera_enrolled");
};

