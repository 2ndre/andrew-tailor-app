import { Capacitor } from "@capacitor/core";
import {
  getIpcRenderer,
  getNativeBackgroundNotificationsPlugin,
  getNativeIosBridgePlugin,
  isElectron,
  openExternalUrl,
} from "./platformService";

export type WhatsAppEnvironment =
  | "android_native"
  | "ios_native"
  | "electron_desktop"
  | "mobile_web"
  | "desktop_web";

export interface WhatsAppOpenOptions {
  phone?: string;
  text?: string;
}

export interface WhatsAppOpenResult {
  opened: boolean;
  env: WhatsAppEnvironment;
  method: string;
  url?: string;
}

const ARABIC_INDIC_ZERO = 0x0660;
const EXTENDED_ARABIC_ZERO = 0x06f0;

const toAsciiDigits = (input: string): string =>
  String(input || "")
    .replace(/[٠-٩]/g, (ch) => String(ch.charCodeAt(0) - ARABIC_INDIC_ZERO))
    .replace(/[۰-۹]/g, (ch) => String(ch.charCodeAt(0) - EXTENDED_ARABIC_ZERO));

/**
 * Detects the active runtime environment to pick the optimal WhatsApp transport:
 * - android_native: Direct Android Intent targeting WhatsApp / WhatsApp Business
 * - ios_native: Native iOS URL scheme (`whatsapp://` / `whatsapp-smb://`) with universal fallback
 * - electron_desktop: Windows/Desktop native protocol (`whatsapp://`) when installed, else WhatsApp Web
 * - mobile_web: Universal mobile link (`https://api.whatsapp.com/send`)
 * - desktop_web: Direct WhatsApp Web (`https://web.whatsapp.com/send`)
 */
export const getWhatsAppEnvironment = (): WhatsAppEnvironment => {
  if (Capacitor.isNativePlatform()) {
    const platform = Capacitor.getPlatform();
    if (platform === "android") return "android_native";
    if (platform === "ios") return "ios_native";
  }

  if (isElectron()) {
    return "electron_desktop";
  }

  if (typeof navigator !== "undefined") {
    const ua = navigator.userAgent || "";
    const isMobileUa =
      /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(ua);
    const isIpadDesktopMode =
      /Macintosh/i.test(ua) &&
      typeof navigator.maxTouchPoints === "number" &&
      navigator.maxTouchPoints > 1;
    if (isMobileUa || isIpadDesktopMode) {
      return "mobile_web";
    }
  }

  return "desktop_web";
};

export const getWhatsAppEnvironmentLabel = (
  env: WhatsAppEnvironment = getWhatsAppEnvironment()
): string => {
  switch (env) {
    case "android_native":
      return "تطبيق واتساب أندرويد المباشر";
    case "ios_native":
      return "تطبيق واتساب آيفون المباشر";
    case "electron_desktop":
      return "تطبيق واتساب سطح المكتب / الويب";
    case "mobile_web":
      return "واتساب متصفح الجوال";
    case "desktop_web":
    default:
      return "واتساب ويب للحاسوب";
  }
};

/**
 * Normalizes phone numbers for WhatsApp while preserving international numbers
 * and converting Arabic/Persian digits to ASCII.
 * Egyptian local formats (`01xxxxxxxxx` or `10/11/12/15xxxxxxxx`) receive the `20` country code.
 */
export const normalizeWhatsAppPhone = (rawPhone?: string): string => {
  if (!rawPhone) return "";
  let digits = toAsciiDigits(rawPhone).replace(/[^\d+]/g, "");
  if (digits.startsWith("+")) digits = digits.slice(1);
  if (!digits) return "";
  if (digits.startsWith("00")) digits = digits.slice(2);

  if (digits.length === 11 && digits.startsWith("01")) {
    return `2${digits}`;
  }
  if (
    digits.length === 10 &&
    (digits.startsWith("10") ||
      digits.startsWith("11") ||
      digits.startsWith("12") ||
      digits.startsWith("15"))
  ) {
    return `20${digits}`;
  }
  return digits;
};

export const isValidWhatsAppPhone = (rawPhone?: string): boolean => {
  const normalized = normalizeWhatsAppPhone(rawPhone);
  return (
    normalized.length >= 10 &&
    normalized.length <= 15 &&
    !normalized.startsWith("0")
  );
};

const encodeWhatsAppQuery = (phone: string, text: string): string => {
  const parts: string[] = [];
  if (phone) {
    parts.push(`phone=${encodeURIComponent(phone)}`);
  }
  if (text) {
    parts.push(`text=${encodeURIComponent(text)}`);
  }
  return parts.join("&");
};

/**
 * Builds the environment-specific WhatsApp URL.
 * - `forQr`: compact universal `https://wa.me/...` link ideal for QR codes scanned on any phone.
 * - native envs (`android_native`, `ios_native`, `electron_desktop`): `whatsapp://send?...`
 * - `mobile_web`: `https://api.whatsapp.com/send?...`
 * - `desktop_web`: `https://web.whatsapp.com/send?...`
 */
export const buildWhatsAppUrl = (
  options: WhatsAppOpenOptions & {
    forQr?: boolean;
    env?: WhatsAppEnvironment;
  }
): string => {
  const phone = normalizeWhatsAppPhone(options.phone);
  const text = options.text ? String(options.text) : "";

  if (options.forQr) {
    const base = phone ? `https://wa.me/${phone}` : "https://wa.me/";
    return text ? `${base}?text=${encodeURIComponent(text)}` : base;
  }

  const env = options.env || getWhatsAppEnvironment();
  const query = encodeWhatsAppQuery(phone, text);

  if (
    env === "android_native" ||
    env === "ios_native" ||
    env === "electron_desktop"
  ) {
    return query ? `whatsapp://send?${query}` : "whatsapp://send";
  }

  if (env === "mobile_web") {
    return query
      ? `https://api.whatsapp.com/send?${query}`
      : "https://api.whatsapp.com/send";
  }

  return query
    ? `https://web.whatsapp.com/send?${query}`
    : "https://web.whatsapp.com";
};

/**
 * Opens a WhatsApp chat using the best native or web mechanism for the active environment.
 */
export const openWhatsAppChat = async (
  options: WhatsAppOpenOptions
): Promise<WhatsAppOpenResult> => {
  const env = getWhatsAppEnvironment();
  const phone = normalizeWhatsAppPhone(options.phone);
  const text = options.text ? String(options.text) : "";
  const query = encodeWhatsAppQuery(phone, text);

  // 1. Android Native — direct Intent to WhatsApp / WhatsApp Business
  if (env === "android_native") {
    const nativeBg = getNativeBackgroundNotificationsPlugin();
    if (nativeBg?.openWhatsAppChat) {
      try {
        const res = await nativeBg.openWhatsAppChat({ phone, text });
        if (res?.opened) {
          return {
            opened: true,
            env,
            method: res.method || "android_intent",
          };
        }
      } catch {
        // Fallback below
      }
    }
    const mobileFallback = query
      ? `https://api.whatsapp.com/send?${query}`
      : "https://api.whatsapp.com/send";
    const opened = await openExternalUrl(mobileFallback);
    return { opened, env, method: "android_browser_fallback", url: mobileFallback };
  }

  // 2. iOS Native — direct URL scheme (`whatsapp://` / `whatsapp-smb://`)
  if (env === "ios_native") {
    const iosBridge = getNativeIosBridgePlugin();
    if (iosBridge?.openWhatsAppChat) {
      try {
        const res = await iosBridge.openWhatsAppChat({ phone, text });
        if (res?.opened) {
          return {
            opened: true,
            env,
            method: res.method || "ios_scheme",
          };
        }
      } catch {
        // Fallback below
      }
    }
    const mobileFallback = query
      ? `https://api.whatsapp.com/send?${query}`
      : "https://api.whatsapp.com/send";
    const opened = await openExternalUrl(mobileFallback);
    return { opened, env, method: "ios_browser_fallback", url: mobileFallback };
  }

  // 3. Electron Desktop — native WhatsApp Desktop protocol if installed, else WhatsApp Web
  if (env === "electron_desktop") {
    const ipc = getIpcRenderer();
    if (ipc) {
      try {
        const res = (await ipc.invoke("open-whatsapp", {
          phone,
          text,
        })) as { opened?: boolean; method?: string; url?: string } | null;
        if (res?.opened) {
          return {
            opened: true,
            env,
            method: res.method || "electron_ipc",
            url: res.url,
          };
        }
      } catch {
        // Fallback below
      }
    }
    const desktopFallback = query
      ? `https://web.whatsapp.com/send?${query}`
      : "https://web.whatsapp.com";
    const opened = await openExternalUrl(desktopFallback);
    return {
      opened,
      env,
      method: "electron_web_fallback",
      url: desktopFallback,
    };
  }

  // 4. Mobile Web / PWA & 5. Desktop Web / PWA
  const url = buildWhatsAppUrl({ phone, text, env });
  const opened = await openExternalUrl(url);
  return {
    opened,
    env,
    method: env === "mobile_web" ? "mobile_api_link" : "desktop_web_link",
    url,
  };
};
