/**
 * Dynamic App Icon, Notification Brand Logo & Cross-Platform Screen Icon Manager Service
 * Multi-platform support: Web Browser, PWA, Windows Desktop (Electron), Android & iOS (Capacitor / Safari)
 * Ensures the custom Appearance tab logo (appSettings.logo) is used across:
 * - External notifications & cloud sync progress notifications
 * - Phone Home Screen / Android Widget / Pinned Launcher Shortcut / iOS apple-touch-icon / PWA WebAPK
 * - Computer Desktop shortcut, Taskbar, Window Icon, System Tray & Jump List
 */

import { Capacitor } from "@capacitor/core";
import { Preferences } from "@capacitor/preferences";
import {
  isElectron,
  getIpcRenderer,
  getNativeBackgroundNotificationsPlugin,
  getNativeIosBridgePlugin,
} from "./platformService";
import {
  extractCleanLogoMaskDataUrl,
  generateExternalGoldMaskIconDataUrl,
  invalidateLogoMaskCache,
  saveBootMaskedLogoCache,
} from "./logoMaskService";
import { loadSettings } from "./settingsService";

let dynamicManifestBlobUrl: string | null = null;
const DYNAMIC_ICON_STORAGE_KEY = "andrew_dynamic_app_icon";
const CUSTOM_BRAND_LOGO_KEY = "andrew_custom_brand_logo";
const CUSTOM_BRAND_LOGO_TS_KEY = "andrew_custom_brand_logo_ts";
const CUSTOM_NOTIF_BRAND_LOGO_KEY = "andrew_custom_notif_brand_logo";
const CUSTOM_NOTIF_BADGE_LOGO_KEY = "andrew_custom_notif_badge_logo";
const MASKED_EXTERNAL_ICON_KEY = "andrew_masked_external_icon";
const BG_SYNC_DB_NAME = "AndrewBackgroundSyncDB";
const BG_SYNC_STORE_NAME = "syncStore";
const DEFAULT_APP_NAME = "أندرو";
const DEFAULT_APP_DESC = "لا ندعي التميز بل نصنعه";

export type IconPresetType =
  | "needle"
  | "scissors"
  | "crown"
  | "machine"
  | "initials"
  | "gold_badge"
  | "custom";

function openBgIconDb(): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    if (typeof indexedDB === "undefined") {
      resolve(null);
      return;
    }
    try {
      const req = indexedDB.open(BG_SYNC_DB_NAME, 1);
      req.onupgradeneeded = (event) => {
        const db = (event.target as IDBOpenDBRequest).result;
        if (!db.objectStoreNames.contains(BG_SYNC_STORE_NAME)) {
          db.createObjectStore(BG_SYNC_STORE_NAME);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function idbSetIconKey(key: string, value: unknown): Promise<void> {
  try {
    const db = await openBgIconDb();
    if (!db) return;
    await new Promise<void>((resolve) => {
      const tx = db.transaction(BG_SYNC_STORE_NAME, "readwrite");
      tx.objectStore(BG_SYNC_STORE_NAME).put(value, key);
      tx.oncomplete = () => {
        try {
          db.close();
        } catch {}
        resolve();
      };
      tx.onerror = () => {
        try {
          db.close();
        } catch {}
        resolve();
      };
    });
  } catch {}
}

async function idbDeleteIconKey(key: string): Promise<void> {
  try {
    const db = await openBgIconDb();
    if (!db) return;
    await new Promise<void>((resolve) => {
      const tx = db.transaction(BG_SYNC_STORE_NAME, "readwrite");
      tx.objectStore(BG_SYNC_STORE_NAME).delete(key);
      tx.oncomplete = () => {
        try {
          db.close();
        } catch {}
        resolve();
      };
      tx.onerror = () => {
        try {
          db.close();
        } catch {}
        resolve();
      };
    });
  } catch {}
}

/**
 * Converts any image source, SVG, or Data URL into a square PNG Canvas Data URL
 * preserving aspect ratio cleanly without stretching.
 */
export function convertToPngDataUrl(
  sourceUrl: string,
  size: number = 512,
  backgroundFill?: string
): Promise<string> {
  return new Promise((resolve) => {
    if (!sourceUrl || typeof window === "undefined") {
      resolve(sourceUrl);
      return;
    }

    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      try {
        const canvas = document.createElement("canvas");
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          resolve(sourceUrl);
          return;
        }

        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = "high";

        if (backgroundFill) {
          ctx.fillStyle = backgroundFill;
          ctx.fillRect(0, 0, size, size);
        } else {
          ctx.clearRect(0, 0, size, size);
        }

        const padding = backgroundFill ? Math.round(size * 0.08) : Math.round(size * 0.03);
        const avail = size - padding * 2;
        const w = Math.max(1, img.naturalWidth || img.width || size);
        const h = Math.max(1, img.naturalHeight || img.height || size);
        const scale = Math.min(avail / w, avail / h);
        const drawW = Math.round(w * scale);
        const drawH = Math.round(h * scale);
        const offsetX = Math.round((size - drawW) / 2);
        const offsetY = Math.round((size - drawH) / 2);

        ctx.drawImage(img, offsetX, offsetY, drawW, drawH);
        resolve(canvas.toDataURL("image/png"));
      } catch (err) {
        console.warn("Canvas conversion to PNG fallback:", err);
        resolve(sourceUrl);
      }
    };
    img.onerror = () => {
      resolve(sourceUrl);
    };
    img.src = sourceUrl;
  });
}

/**
 * Returns the cached PNG Data URL for the active Appearance tab logo (or empty string if default).
 */
export function getNotificationBrandDataUrl(): string {
  if (typeof localStorage === "undefined") return "";
  try {
    return localStorage.getItem(CUSTOM_BRAND_LOGO_KEY) || "";
  } catch {
    return "";
  }
}

function computeBrandVersionHash(input: string): string {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
}

/**
 * Synchronous icon URL helper for external Web/PWA notifications and progress bars.
 * Always returns inline PNG Data URL when cached so Service Worker / WebAPK notification builders
 * never fall back to domain letter monograms (A) due to SW self-fetch bypass or offline mode.
 */
export function getNotificationBrandIconSync(): string {
  if (typeof window === "undefined") return "/pwa-192x192.png";
  try {
    const inlineIcon =
      localStorage.getItem(CUSTOM_NOTIF_BRAND_LOGO_KEY) ||
      localStorage.getItem(CUSTOM_BRAND_LOGO_KEY) ||
      localStorage.getItem(MASKED_EXTERNAL_ICON_KEY) ||
      "";
    if (inlineIcon.startsWith("data:image/")) {
      return inlineIcon;
    }
    if (inlineIcon) {
      const ts = localStorage.getItem(CUSTOM_BRAND_LOGO_TS_KEY) || "1";
      if ("serviceWorker" in navigator && navigator.serviceWorker.controller) {
        return `/custom-app-icon.png?v=${ts}`;
      }
      return inlineIcon;
    }
  } catch {}
  return "/pwa-192x192.png";
}

/**
 * Synchronous transparent-background mask URL helper for notification `badge` (status bar monochrome icon).
 */
export function getNotificationBadgeIconSync(): string {
  if (typeof window === "undefined") return "/logo.png";
  try {
    const hasCustom = Boolean(localStorage.getItem(CUSTOM_BRAND_LOGO_KEY));
    if (hasCustom) {
      const inlineBadge = localStorage.getItem(CUSTOM_NOTIF_BADGE_LOGO_KEY) || "";
      if (inlineBadge.startsWith("data:image/")) {
        return inlineBadge;
      }
      const ts = localStorage.getItem(CUSTOM_BRAND_LOGO_TS_KEY) || "1";
      if ("serviceWorker" in navigator && navigator.serviceWorker.controller) {
        return `/logo.png?v=${ts}`;
      }
    }
  } catch {}
  return "/logo.png";
}

/**
 * Synchronizes the active branding logo across Web/PWA/SW, iOS Home Screen, Android Native, and Windows Desktop.
 * Priority: Appearance tab `logo` -> `dynamicAppIcon` -> bundled defaults (when cleared).
 */
export async function syncBrandLogoAcrossPlatforms(options: {
  logo?: string;
  dynamicAppIcon?: string;
  appName?: string;
  appDescription?: string;
  theme?: string;
  logoBgColor?: string;
  splashBgColor?: string;
  logoMaskColor?: string;
}): Promise<string> {
  if (typeof window === "undefined") return "";

  const appName = (options.appName || "").trim() || DEFAULT_APP_NAME;
  const shortName = appName.length > 14 ? appName.slice(0, 14) : appName;
  const description = (options.appDescription || "").trim() || DEFAULT_APP_DESC;
  document.title = appName;

  const rawPrimary =
    (options.logo && options.logo.trim()) ||
    (options.dynamicAppIcon && options.dynamicAppIcon.trim()) ||
    "";

  const hasCustomLogo = Boolean(rawPrimary);
  const effectiveSource = rawPrimary || "/logo.png";

  const splashBg = (options.splashBgColor || "").trim() || "#0f172a";
  const logoBg = (options.logoBgColor || "").trim() || "transparent";
  const maskColor = (options.logoMaskColor || "").trim() || "gold";
  const iconTileBg = logoBg !== "transparent" ? logoBg : (splashBg || "#0f172a");

  const updatedAt = computeBrandVersionHash(
    `${hasCustomLogo ? "custom" : "default"}|${effectiveSource}|${appName}|${shortName}|${description}|${splashBg}|${logoBg}|${maskColor}|v4`
  );

  // Fast-path: skip expensive 5x 512px canvas pixel processing if brand signature is unchanged
  try {
    const prevHash = localStorage.getItem(CUSTOM_BRAND_LOGO_TS_KEY);
    const cachedIcon = localStorage.getItem(MASKED_EXTERNAL_ICON_KEY);
    if (prevHash === String(updatedAt) && cachedIcon && cachedIcon.startsWith("data:image/")) {
      return cachedIcon;
    }
  } catch {}

  try {
    // 1. Extract clean transparent-background alpha mask for UI / Splash / SW /logo.png
    const cleanMaskUrl = await extractCleanLogoMaskDataUrl(effectiveSource, 512);
    saveBootMaskedLogoCache(cleanMaskUrl);

    // 2. Render Chosen Mask Color Icon with tile background fill
    const pngIconUrl = await generateExternalGoldMaskIconDataUrl(effectiveSource, 512, {
      backgroundFill: iconTileBg,
      shape: "rounded",
      paddingRatio: 0.1,
      maskColor,
    });
    // Compact 192x192 notification icon + 96x96 badge for fast, reliable inline Web/SW notifications
    const notifIconUrl = await generateExternalGoldMaskIconDataUrl(effectiveSource, 192, {
      backgroundFill: null,
      paddingRatio: 0.04,
      maskColor,
    });
    const notifBadgeUrl = await extractCleanLogoMaskDataUrl(effectiveSource, 96);
    // Opaque square icon strictly for iOS apple-touch-icon and PWA maskable icon
    const appleTouchUrl = await generateExternalGoldMaskIconDataUrl(effectiveSource, 512, {
      backgroundFill: iconTileBg,
      shape: "square",
      paddingRatio: 0.14,
      maskColor,
    });

    try {
      localStorage.setItem(MASKED_EXTERNAL_ICON_KEY, pngIconUrl);
      localStorage.setItem(CUSTOM_BRAND_LOGO_TS_KEY, String(updatedAt));
      localStorage.setItem("andrew_splash_bg_color", splashBg);
      localStorage.setItem("andrew_logo_bg_color", logoBg);
      localStorage.setItem("andrew_logo_mask_color", maskColor);
      if (notifIconUrl.startsWith("data:image/")) {
        localStorage.setItem(CUSTOM_NOTIF_BRAND_LOGO_KEY, notifIconUrl);
      } else {
        localStorage.removeItem(CUSTOM_NOTIF_BRAND_LOGO_KEY);
      }
      if (hasCustomLogo) {
        localStorage.setItem(CUSTOM_BRAND_LOGO_KEY, pngIconUrl);
        localStorage.setItem(DYNAMIC_ICON_STORAGE_KEY, pngIconUrl);
        if (notifBadgeUrl.startsWith("data:image/")) {
          localStorage.setItem(CUSTOM_NOTIF_BADGE_LOGO_KEY, notifBadgeUrl);
        } else {
          localStorage.removeItem(CUSTOM_NOTIF_BADGE_LOGO_KEY);
        }
      } else {
        localStorage.removeItem(CUSTOM_BRAND_LOGO_KEY);
        localStorage.removeItem(DYNAMIC_ICON_STORAGE_KEY);
        localStorage.removeItem(CUSTOM_NOTIF_BADGE_LOGO_KEY);
      }
    } catch {}

    // Always wipe legacy unversioned mask key so previously poisoned icon badges never leak into /logo.png
    await idbDeleteIconKey("custom_app_logo_mask_png");

    if (hasCustomLogo) {
      await Preferences.set({
        key: DYNAMIC_ICON_STORAGE_KEY,
        value: pngIconUrl,
      }).catch(() => {});
      await idbSetIconKey("custom_user_logo_mask_v2", cleanMaskUrl);
      await idbSetIconKey("custom_app_logo_badge_png", notifBadgeUrl);
    } else {
      await Preferences.remove({ key: DYNAMIC_ICON_STORAGE_KEY }).catch(() => {});
      await idbDeleteIconKey("custom_user_logo_mask_v2");
      await idbDeleteIconKey("custom_app_logo_badge_png");
    }

    await idbSetIconKey("custom_app_logo_png", pngIconUrl);
    await idbSetIconKey("custom_app_maskable_png", appleTouchUrl);
    await idbSetIconKey("custom_app_logo_notif_png", notifIconUrl);
    await idbSetIconKey("custom_app_logo_meta", {
      hasCustomLogo,
      maskVersion: 3,
      hasExternalMaskedIcon: true,
      updatedAt,
      appName,
      shortName,
      description,
      splashBg,
      logoBg,
      maskColor,
    });

    invalidateLogoMaskCache("/logo.png");
    try {
      window.dispatchEvent(new CustomEvent("andrew-logo-cache-updated"));
    } catch {}

    updateIconLink("icon", pngIconUrl, "image/png");
    updateIconLink("shortcut icon", pngIconUrl, "image/png");
    updateIconLink("apple-touch-icon", appleTouchUrl, "image/png");
    updateIconLink("apple-touch-icon-precomposed", appleTouchUrl, "image/png");
    updateMetaTag("property", "og:image", pngIconUrl);
    updateMetaTag("name", "twitter:image", pngIconUrl);
    updateMetaTag("name", "theme-color", splashBg);
    updateMetaTag(
      "name",
      "apple-mobile-web-app-status-bar-style",
      isLightHexColor(splashBg) ? "default" : "black-translucent"
    );
    updateDynamicManifest(
      `/custom-app-icon.png?v=${updatedAt}`,
      `/custom-app-icon.png?v=${updatedAt}`,
      appName,
      description,
      `/manifest.json?v=${updatedAt}`,
      shortName,
      splashBg
    );

    updateElectronAppIcon(pngIconUrl, appName, splashBg, logoBg, maskColor);
    await updateAndroidNativeLogo(pngIconUrl, appName, {
      logoBgColor: logoBg,
      splashBgColor: splashBg,
      logoMaskColor: maskColor,
    });
    await updateIosNativeBranding({
      splashBgColor: splashBg,
      logoBgColor: logoBg,
      logoMaskColor: maskColor,
    });
    notifyServiceWorkerLogoChanged(hasCustomLogo, updatedAt, appName);

    return pngIconUrl;
  } catch (err) {
    console.warn("Failed to sync brand logo across platforms:", err);
    return rawPrimary || "/pwa-192x192.png";
  }
}

function notifyServiceWorkerLogoChanged(
  hasCustomLogo: boolean,
  updatedAt: number | string,
  appName: string
): void {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;
  try {
    navigator.serviceWorker.controller?.postMessage({
      type: "CUSTOM_LOGO_UPDATED",
      hasCustomLogo,
      updatedAt,
      appName,
    });
  } catch {}
}

async function updateAndroidNativeLogo(
  pngDataUrl: string | null,
  appName: string,
  brandColors?: {
    logoBgColor?: string;
    splashBgColor?: string;
    logoMaskColor?: string;
  }
): Promise<void> {
  const nativeBg = getNativeBackgroundNotificationsPlugin();
  if (!nativeBg?.setCustomAppLogo) return;
  try {
    await nativeBg.setCustomAppLogo({
      logoBase64: pngDataUrl || "",
      appName,
      logoBgColor: brandColors?.logoBgColor,
      splashBgColor: brandColors?.splashBgColor,
      logoMaskColor: brandColors?.logoMaskColor,
    });
  } catch (err) {
    console.warn("Android setCustomAppLogo failed:", err);
  }
}

function isLightHexColor(hexColor: string): boolean {
  const clean = (hexColor || "").trim().replace("#", "");
  if (!/^[0-9a-f]{6}$/i.test(clean)) return false;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return 0.299 * r + 0.587 * g + 0.114 * b > 170;
}

async function updateIosNativeBranding(brandColors: {
  splashBgColor: string;
  logoBgColor?: string;
  logoMaskColor?: string;
}): Promise<void> {
  if (!Capacitor.isNativePlatform() || Capacitor.getPlatform() !== "ios") return;
  const iosBridge = getNativeIosBridgePlugin();
  if (!iosBridge?.setBrandingColors) return;
  try {
    await iosBridge.setBrandingColors({
      splashBgColor: brandColors.splashBgColor,
      logoBgColor: brandColors.logoBgColor,
      logoMaskColor: brandColors.logoMaskColor,
    });
  } catch (err) {
    console.warn("iOS setBrandingColors failed:", err);
  }
}

/**
 * Legacy helper kept for backward compatibility (preserves Appearance tab priority flow).
 */
export async function updateDynamicAppIcon(
  iconUrl: string,
  appName: string = DEFAULT_APP_NAME
): Promise<string> {
  return syncBrandLogoAcrossPlatforms({
    logo: iconUrl,
    appName,
  });
}

/**
 * Helper to update or create a <link> tag in <head>
 */
function updateIconLink(
  rel: string,
  href: string,
  type: string = "image/png"
): void {
  let link = document.querySelector<HTMLLinkElement>(`link[rel="${rel}"]`);

  if (!link) {
    link = document.createElement("link");
    link.rel = rel;
    document.head.appendChild(link);
  }

  link.href = href;
  link.type = type;
}

/**
 * Helper to update or create a <meta> tag in <head>
 */
function updateMetaTag(
  attrName: "name" | "property",
  attrValue: string,
  content: string
): void {
  let meta = document.querySelector<HTMLMetaElement>(
    `meta[${attrName}="${attrValue}"]`
  );
  if (!meta) {
    meta = document.createElement("meta");
    meta.setAttribute(attrName, attrValue);
    document.head.appendChild(meta);
  }
  meta.content = content;
}

function resetManifestLink(
  updatedAt: number | string,
  appName: string,
  shortName: string,
  description: string
): void {
  const isDefaultBranding =
    (!appName || appName === DEFAULT_APP_NAME || appName === "أندرو للخياطة") &&
    (!description || description === DEFAULT_APP_DESC);
  updateDynamicManifest(
    "/pwa-192x192.png",
    "/pwa-512x512.png",
    appName,
    description,
    isDefaultBranding ? "/manifest.json" : `/manifest.json?v=${updatedAt}`,
    shortName
  );
}

/**
 * Updates PWA Web App Manifest link (points to SW-intercepted /manifest.json when controlled,
 * or Data URI fallback containing the active icon URL).
 */
function updateDynamicManifest(
  icon192Url: string,
  icon512Url: string,
  appName: string,
  description: string = DEFAULT_APP_DESC,
  preferredManifestHref?: string,
  shortNameOverride?: string,
  splashBgColor: string = "#0f172a"
): void {
  const shortName =
    shortNameOverride || (appName.length > 14 ? appName.slice(0, 14) : appName);

  const manifestData = {
    short_name: shortName,
    name: appName,
    id: "/",
    start_url: "/",
    scope: "/",
    display: "standalone",
    prefer_related_applications: false,
    theme_color: splashBgColor,
    background_color: splashBgColor,
    orientation: "any",
    lang: "ar",
    dir: "rtl",
    categories: ["productivity", "business", "utilities"],
    description,
    icons: [
      {
        src: icon192Url,
        type: "image/png",
        sizes: "192x192",
        purpose: "any",
      },
      {
        src: icon512Url,
        type: "image/png",
        sizes: "512x512",
        purpose: "any",
      },
      {
        src: icon192Url.startsWith("/custom-app-icon.png")
          ? icon192Url.replace("/custom-app-icon.png", "/custom-app-maskable-icon.png")
          : "/pwa-maskable-192x192.png",
        type: "image/png",
        sizes: "192x192",
        purpose: "maskable",
      },
      {
        src: icon512Url.startsWith("/custom-app-icon.png")
          ? icon512Url.replace("/custom-app-icon.png", "/custom-app-maskable-icon.png")
          : "/pwa-maskable-512x512.png",
        type: "image/png",
        sizes: "512x512",
        purpose: "maskable",
      },
    ],
  };

  const manifestHref = preferredManifestHref || "/manifest.json";

  let manifestLink = document.querySelector<HTMLLinkElement>('link[rel="manifest"]');
  if (!manifestLink) {
    manifestLink = document.createElement("link");
    manifestLink.rel = "manifest";
    document.head.appendChild(manifestLink);
  }
  manifestLink.removeAttribute("crossorigin");
  if (manifestLink.getAttribute("href") !== manifestHref) {
    manifestLink.href = manifestHref;
  }

  try {
    const manifestJson = JSON.stringify(manifestData, null, 2);
    const blob = new Blob([manifestJson], { type: "application/json" });
    if (dynamicManifestBlobUrl) {
      URL.revokeObjectURL(dynamicManifestBlobUrl);
    }
    dynamicManifestBlobUrl = URL.createObjectURL(blob);
  } catch {}
}

/**
 * Send IPC message to Electron (Windows / Desktop) to update app window, taskbar, tray, jump list & desktop .ico
 */
function updateElectronAppIcon(
  iconUrl: string | null,
  appName: string = DEFAULT_APP_NAME,
  splashBgColor: string = "#0f172a",
  logoBgColor: string = "transparent",
  logoMaskColor: string = "gold"
): void {
  if (typeof window === "undefined" || !isElectron()) return;

  try {
    const ipcRenderer = getIpcRenderer();
    if (ipcRenderer && typeof ipcRenderer.invoke === "function") {
      ipcRenderer
        .invoke("set-app-icon", {
          iconBase64: iconUrl,
          appName,
          splashBgColor,
          logoBgColor,
          logoMaskColor,
        })
        .catch((err: any) => {
          console.warn("Electron set-app-icon IPC error:", err);
        });
    }
  } catch (e) {
    console.warn("Electron IPC check failed:", e);
  }
}

/**
 * Updates the MAIN App Icon, Window/Taskbar/Tray, Splash Screen, Widget & Notifications
 * across all platforms WITHOUT creating any duplicate shortcut icons.
 */
export async function installOrUpdateScreenAppIcon(options?: {
  logo?: string;
  appName?: string;
  appDescription?: string;
  theme?: string;
  logoBgColor?: string;
  splashBgColor?: string;
  logoMaskColor?: string;
}): Promise<{
  success: boolean;
  platform: "windows" | "android" | "ios" | "web";
  message: string;
}> {
  const name = (options?.appName || "").trim() || DEFAULT_APP_NAME;
  const logoBgColor = (options?.logoBgColor || "").trim() || "transparent";
  const splashBgColor = (options?.splashBgColor || "").trim() || "#0f172a";
  const logoMaskColor = (options?.logoMaskColor || "").trim() || "gold";

  const syncedPng = await syncBrandLogoAcrossPlatforms({
    logo: options?.logo,
    appName: name,
    appDescription: options?.appDescription,
    theme: options?.theme,
    logoBgColor,
    splashBgColor,
    logoMaskColor,
  });

  // 1. Desktop Electron (Windows & macOS): update main window, taskbar/dock, tray, jump list, splash bg & EXISTING shortcuts only
  if (isElectron()) {
    const ipc = getIpcRenderer();
    if (ipc) {
      try {
        const res = await ipc.invoke("set-app-icon", {
          appName: name,
          iconBase64: syncedPng && syncedPng.startsWith("data:image/") ? syncedPng : null,
          splashBgColor,
          logoBgColor,
          logoMaskColor,
        });
        const ok = typeof res === "boolean" ? res : Boolean(res?.success);
        const updatedShortcuts =
          typeof res === "object" && res !== null ? Number(res.updatedShortcuts || 0) : 0;
        const isMac =
          typeof window !== "undefined" &&
          (window as any).electron?.platform === "darwin";
        if (ok) {
          return {
            success: true,
            platform: "windows",
            message: isMac
              ? "تم تحديث أيقونة التطبيق في Dock والنافذة وشريط القائمة ولون خلفية الشاشة الافتتاحية بنجاح دون إنشاء اختصارات إضافية."
              : updatedShortcuts > 0
                ? "تم تحديث الأيقونة الرئيسية للتطبيق وشريط المهام وصينية النظام ولون الشاشة الافتتاحية وتحديث الاختصارات الموجودة مسبقاً (سطح المكتب / قائمة ابدأ / شريط المهام) وتحديث ذاكرة أيقونات ويندوز."
                : "تم تحديث الأيقونة الرئيسية للتطبيق وشريط المهام وصينية النظام ولون خلفية النافذة الافتتاحية بنجاح دون إنشاء اختصار جديد.",
          };
        }
      } catch (err: any) {
        return {
          success: false,
          platform: "windows",
          message: `تعذر تحديث أيقونة التطبيق الرئيسية: ${err?.message || "خطأ غير معروف"}`,
        };
      }
    }
  }

  // 2. Android Native: switch MAIN launcher icon via <activity-alias> + update TaskDescription/splash/widget/notifications
  if (Capacitor.isNativePlatform() && Capacitor.getPlatform() === "android") {
    const nativeBg = getNativeBackgroundNotificationsPlugin();
    if (nativeBg?.setMainLauncherIcon) {
      try {
        const res = await nativeBg.setMainLauncherIcon({
          logoBgColor,
          splashBgColor,
          logoMaskColor,
          applyNow: false,
        });
        if (res?.updated) {
          return {
            success: true,
            platform: "android",
            message: res.changed
              ? "تم اعتماد الألوان للأيقونة الرئيسية للتطبيق وتحديث شاشة التطبيقات الأخيرة والشاشة الافتتاحية والويدجت والإشعارات. ستتبدل الأيقونة الرئيسية تلقائياً فور خروجك إلى شاشة الهاتف بدون إنشاء اختصار مكرر."
              : "الأيقونة الرئيسية للتطبيق مفعّلة بالفعل بهذا المظهر، وتم تحديث شاشة التطبيقات الأخيرة والشاشة الافتتاحية والويدجت والإشعارات بنجاح.",
          };
        }
      } catch {}
    }
    return {
      success: true,
      platform: "android",
      message:
        "تم حفظ ألوان الشعار والشاشة الافتتاحية وتحديث الويدجت والإشعارات. يرجى تحديث التطبيق لآخر نسخة APK لتفعيل تبديل الأيقونة الرئيسية تلقائياً.",
    };
  }

  // 3. iPhone / iPad (Native IPA & Safari PWA)
  const ua = typeof navigator !== "undefined" ? navigator.userAgent : "";
  const isIos =
    Capacitor.getPlatform() === "ios" ||
    /iPhone|iPad|iPod/i.test(ua) ||
    (typeof navigator !== "undefined" &&
      navigator.platform === "MacIntel" &&
      navigator.maxTouchPoints > 1);

  if (isIos) {
    if (Capacitor.isNativePlatform()) {
      const iosBridge = getNativeIosBridgePlugin();
      if (iosBridge?.setMainLauncherIcon) {
        try {
          const res = await iosBridge.setMainLauncherIcon({
            logoBgColor,
            splashBgColor,
            logoMaskColor,
          });
          if (res?.updated) {
            return {
              success: true,
              platform: "ios",
              message: res.changed
                ? "تم تبديل أيقونة تطبيق الآيفون الرئيسية وتحديث ألوان الشاشة الافتتاحية وشريط الحالة بنجاح دون إنشاء اختصارات مكررة."
                : "أيقونة الآيفون الرئيسية مفعّلة بالفعل بهذه الألوان، وتم تحديث الشاشة الافتتاحية وشريط الحالة بنجاح.",
            };
          }
          if (res && res.supported === false) {
            return {
              success: true,
              platform: "ios",
              message:
                "تم تحديث ألوان الشاشة الافتتاحية وشريط الحالة داخل تطبيق الآيفون. لا يدعم الجهاز تبديل الأيقونة البديلة برمجياً.",
            };
          }
        } catch {}
      }
      return {
        success: true,
        platform: "ios",
        message:
          "تم تحديث الشعار وخلفية الشاشة الافتتاحية وشريط الحالة داخل تطبيق الآيفون. يرجى إعادة بناء نسخة iOS (Xcode/IPA) لتفعيل حزمة الأيقونات البديلة على الجهاز.",
      };
    }
    return {
      success: true,
      platform: "ios",
      message:
        "تم تحديث شعار التطبيق وألوان الشاشة الافتتاحية وشريط الحالة لمتصفح Safari والأيقونة الرئيسية. لم تُنشأ أي اختصارات إضافية.",
    };
  }

  return {
    success: true,
    platform: "web",
    message:
      "تم تحديث الأيقونة الرئيسية للتطبيق ولون خلفيته والشاشة الافتتاحية على المتصفح وملف التثبيت (PWA) وجميع الإشعارات الخارجية دون إنشاء اختصارات مكررة.",
  };
}

export interface BrandingEnvironmentStatus {
  environment: "android" | "ios_native" | "ios_pwa" | "windows" | "macos" | "web";
  label: string;
  supportsDynamicIcon: boolean;
  supportsSplashColor: boolean;
  permissionsGranted: boolean;
  permissionId: "android_home_shortcut" | "ios_home_icon" | "windows_desktop_icon" | "web_custom_app_icon";
  activeIcon: string;
  details: string;
}

export async function getBrandingEnvironmentStatus(): Promise<BrandingEnvironmentStatus> {
  if (typeof window === "undefined") {
    return {
      environment: "web",
      label: "الويب / PWA",
      supportsDynamicIcon: true,
      supportsSplashColor: true,
      permissionsGranted: false,
      permissionId: "web_custom_app_icon",
      activeIcon: "manifest",
      details: "جارٍ التحقق من البيئة...",
    };
  }

  if (isElectron()) {
    const isMac = (window as any).electron?.platform === "darwin";
    const ipc = getIpcRenderer();
    let customIconActive = false;
    let brandingAllowed = true;
    try {
      const status = await ipc?.invoke("get-branding-status");
      if (status) {
        brandingAllowed = Boolean(status.brandingAllowed ?? true);
        customIconActive = Boolean(status.customIconActive);
      }
    } catch {}
    return {
      environment: isMac ? "macos" : "windows",
      label: isMac ? "macOS (Desktop)" : "ويندوز (Desktop)",
      supportsDynamicIcon: true,
      supportsSplashColor: true,
      permissionsGranted: brandingAllowed,
      permissionId: "windows_desktop_icon",
      activeIcon: customIconActive ? "مخصّصة نشطة" : "الافتراضية",
      details: isMac
        ? "تحكم كامل بأيقونة Dock والنافذة وشريط القائمة ولون خلفية البدء"
        : "ملف ICO متعدد الدقات مع تحديث تلقائي للنافذة وشريط المهام وصينية النظام والاختصارات",
    };
  }

  if (Capacitor.isNativePlatform() && Capacitor.getPlatform() === "android") {
    const nativeBg = getNativeBackgroundNotificationsPlugin();
    let dynamicLauncherIcon = true;
    let notificationsGranted = true;
    let currentAlias = "";
    let pendingAlias = "";
    try {
      const check = await nativeBg?.checkShortcutPinPermission?.();
      if (check) {
        dynamicLauncherIcon = Boolean(check.dynamicLauncherIcon ?? check.supported);
        notificationsGranted = Boolean(check.notificationsGranted ?? true);
        currentAlias = check.currentAlias || "";
        pendingAlias = check.pendingAlias || "";
      }
    } catch {}
    const shortAlias = (pendingAlias || currentAlias).split(".").pop() || "Default";
    return {
      environment: "android",
      label: "أندرويد (APK)",
      supportsDynamicIcon: dynamicLauncherIcon,
      supportsSplashColor: true,
      permissionsGranted: dynamicLauncherIcon && notificationsGranted,
      permissionId: "android_home_shortcut",
      activeIcon: pendingAlias && pendingAlias !== currentAlias ? `${shortAlias} (قيد التطبيق عند الخروج)` : shortAlias,
      details: "تبديل تلقائي للأيقونة الرئيسية + ألوان شاشة التطبيقات الأخيرة والشاشة الافتتاحية والويدجت",
    };
  }

  const ua = typeof navigator !== "undefined" ? navigator.userAgent : "";
  const isIos =
    Capacitor.getPlatform() === "ios" ||
    /iPhone|iPad|iPod/i.test(ua) ||
    (typeof navigator !== "undefined" &&
      navigator.platform === "MacIntel" &&
      navigator.maxTouchPoints > 1);

  if (isIos) {
    if (Capacitor.isNativePlatform()) {
      const iosBridge = getNativeIosBridgePlugin();
      let supportsAlt = true;
      let currentIconName = "AppIcon";
      let notificationsGranted = true;
      try {
        const check = await iosBridge?.checkBrandingPermissions?.();
        if (check) {
          supportsAlt = Boolean(check.supportsAlternateIcons ?? check.supported);
          currentIconName = check.currentIconName || "AppIcon";
          notificationsGranted = Boolean(check.notificationsGranted ?? true);
        }
      } catch {}
      return {
        environment: "ios_native",
        label: "آيفون (IPA / Native)",
        supportsDynamicIcon: supportsAlt,
        supportsSplashColor: true,
        permissionsGranted: supportsAlt && notificationsGranted,
        permissionId: "ios_home_icon",
        activeIcon: currentIconName,
        details: supportsAlt
          ? "حزمة أيقونات بديلة مدمجة + تحديث فوري للون الشاشة الافتتاحية وشريط الحالة"
          : "يتم تحديث الشاشة الافتتاحية وشريط الحالة فقط (الأيقونات البديلة غير مدعومة)",
      };
    }
    const isStandalone =
      window.matchMedia?.("(display-mode: standalone)").matches ||
      Boolean((navigator as any).standalone);
    return {
      environment: "ios_pwa",
      label: "آيفون (Safari / PWA)",
      supportsDynamicIcon: true,
      supportsSplashColor: true,
      permissionsGranted: isStandalone,
      permissionId: "ios_home_icon",
      activeIcon: isStandalone ? "مُثبّتة على الشاشة" : "Apple Touch Icon",
      details: "تحديث تلقائي لأيقونة Safari ولون شريط الحالة والشاشة الافتتاحية",
    };
  }

  let swActive = false;
  if (typeof navigator !== "undefined" && "serviceWorker" in navigator) {
    try {
      const reg = await Promise.race([
        navigator.serviceWorker.ready,
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 500)),
      ]);
      swActive = Boolean(reg?.active);
    } catch {}
  }

  return {
    environment: "web",
    label: "الويب / PWA",
    supportsDynamicIcon: true,
    supportsSplashColor: true,
    permissionsGranted: swActive,
    permissionId: "web_custom_app_icon",
    activeIcon: swActive ? "Service Worker نشط" : "أيقونة المتصفح",
    details: "تحديث فوري لأيقونة التثبيت وملف Manifest ولون الشاشة الافتتاحية والإشعارات",
  };
}

/**
 * Saves chosen icon to persistent storage
 */
export async function saveStoredIcon(iconUrl: string): Promise<void> {
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(DYNAMIC_ICON_STORAGE_KEY, iconUrl);
    }
    await Preferences.set({
      key: DYNAMIC_ICON_STORAGE_KEY,
      value: iconUrl,
    }).catch(() => {});
  } catch {}
}

/**
 * Restores stored icon on startup
 */
export async function initStoredAppIcon(): Promise<string | null> {
  try {
    const settings = loadSettings();
    const rawLogo = settings?.logo || undefined;
    const rawDynamic = settings?.dynamicAppIcon || undefined;
    await syncBrandLogoAcrossPlatforms({
      logo: rawLogo,
      dynamicAppIcon: rawDynamic,
      appName: settings?.appName,
      appDescription: settings?.appDescription,
      theme: settings?.theme,
      logoBgColor: settings?.logoBgColor,
      splashBgColor: settings?.splashBgColor,
      logoMaskColor: settings?.logoMaskColor,
    });
    return rawLogo || rawDynamic || null;
  } catch (e) {
    console.warn("Failed to restore dynamic app icon:", e);
  }
  return null;
}

/**
 * Downloads the high-resolution PNG icon for Windows desktop shortcuts or phone storage
 */
export function downloadAppIconPng(
  iconUrl: string,
  filename: string = "andrew-tailor-app-icon.png"
): void {
  if (typeof window === "undefined" || !iconUrl) return;
  const a = document.createElement("a");
  a.href = iconUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}

/**
 * Processes a custom uploaded image file, data URL, or camera photo
 * and renders it on a high-fidelity 512x512 app icon canvas.
 */
export function processCustomAppIcon(
  source: File | string,
  shape: "squircle" | "circle" | "square" = "squircle"
): Promise<string> {
  return new Promise((resolve, reject) => {
    const renderImage = (img: HTMLImageElement) => {
      try {
        const canvas = document.createElement("canvas");
        canvas.width = 512;
        canvas.height = 512;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          reject(new Error("فشل إنشاء محرك الرسوم Canvas"));
          return;
        }

        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = "high";

        ctx.fillStyle = "#0f172a";
        ctx.beginPath();

        if (shape === "squircle") {
          drawSquircle(ctx, 0, 0, 512, 512, 110);
        } else if (shape === "circle") {
          ctx.arc(256, 256, 256, 0, Math.PI * 2);
        } else {
          ctx.rect(0, 0, 512, 512);
        }
        ctx.fill();

        ctx.save();
        ctx.beginPath();
        if (shape === "squircle") {
          drawSquircle(ctx, 16, 16, 480, 480, 96);
        } else if (shape === "circle") {
          ctx.arc(256, 256, 240, 0, Math.PI * 2);
        } else {
          ctx.rect(16, 16, 480, 480);
        }
        ctx.clip();

        const targetSize = 480;
        let drawWidth = targetSize;
        let drawHeight = targetSize;
        let offsetX = 16;
        let offsetY = 16;

        const imgAspect = img.width / img.height;
        if (imgAspect > 1) {
          drawHeight = targetSize;
          drawWidth = targetSize * imgAspect;
          offsetX = 16 - (drawWidth - targetSize) / 2;
        } else {
          drawWidth = targetSize;
          drawHeight = targetSize / imgAspect;
          offsetY = 16 - (drawHeight - targetSize) / 2;
        }

        ctx.drawImage(img, offsetX, offsetY, drawWidth, drawHeight);
        ctx.restore();

        ctx.strokeStyle = "#f59e0b";
        ctx.lineWidth = 14;
        ctx.beginPath();
        if (shape === "squircle") {
          drawSquircle(ctx, 8, 8, 496, 496, 104);
        } else if (shape === "circle") {
          ctx.arc(256, 256, 248, 0, Math.PI * 2);
        } else {
          ctx.rect(8, 8, 496, 496);
        }
        ctx.stroke();

        resolve(canvas.toDataURL("image/png"));
      } catch (err: any) {
        reject(new Error(err?.message || "فشل معالجة الصورة في Canvas"));
      }
    };

    if (typeof source === "string") {
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.onload = () => renderImage(img);
      img.onerror = () => reject(new Error("فشل قراءة بيانات الصورة الممررة"));
      img.src = source;
    } else if (source instanceof File) {
      if (!source.type.startsWith("image/")) {
        reject(new Error("الملف المختار ليس صورة صالحة"));
        return;
      }

      const reader = new FileReader();
      reader.readAsDataURL(source);
      reader.onload = () => {
        const img = new Image();
        img.crossOrigin = "anonymous";
        img.onload = () => renderImage(img);
        img.onerror = () => reject(new Error("فشل قراءة بيانات الصورة"));
        img.src = reader.result as string;
      };
      reader.onerror = () => reject(new Error("فشل قراءة الملف من الجهاز"));
    } else {
      reject(new Error("مصدر الصورة غير صالح"));
    }
  });
}

export function processCustomAppIconFile(
  file: File,
  shape: "squircle" | "circle" | "square" = "squircle"
): Promise<string> {
  return processCustomAppIcon(file, shape);
}

function drawSquircle(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

export function generatePresetIconDataUrl(
  type: IconPresetType,
  accentColor: string = "#f59e0b"
): string {
  const svgMap: Record<string, string> = {
    needle: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512"><rect width="512" height="512" rx="120" fill="#0f172a"/><circle cx="256" cy="256" r="236" fill="none" stroke="${accentColor}" stroke-width="12"/><path d="M160 352 L352 160 M330 140 L370 180" stroke="${accentColor}" stroke-width="28" stroke-linecap="round"/><circle cx="340" cy="170" r="12" fill="#0f172a"/><path d="M160 352 Q 130 380 90 352 Q 70 320 120 300" fill="none" stroke="${accentColor}" stroke-width="14" stroke-dasharray="10 8"/></svg>`,
    scissors: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512"><rect width="512" height="512" rx="120" fill="#0f172a"/><circle cx="256" cy="256" r="236" fill="none" stroke="${accentColor}" stroke-width="12"/><path d="M180 180 L330 330 M180 330 L330 180" stroke="${accentColor}" stroke-width="28" stroke-linecap="round"/><circle cx="150" cy="150" r="40" fill="none" stroke="${accentColor}" stroke-width="20"/><circle cx="150" cy="360" r="40" fill="none" stroke="${accentColor}" stroke-width="20"/></svg>`,
    crown: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512"><rect width="512" height="512" rx="120" fill="#0f172a"/><circle cx="256" cy="256" r="236" fill="none" stroke="${accentColor}" stroke-width="12"/><path d="M120 360 L120 220 L200 280 L256 160 L312 280 L392 220 L392 360 Z" fill="${accentColor}"/><circle cx="256" cy="130" r="18" fill="${accentColor}"/><circle cx="120" cy="190" r="14" fill="${accentColor}"/><circle cx="392" cy="190" r="14" fill="${accentColor}"/></svg>`,
    machine: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512"><rect width="512" height="512" rx="120" fill="#0f172a"/><circle cx="256" cy="256" r="236" fill="none" stroke="${accentColor}" stroke-width="12"/><rect x="120" y="320" width="272" height="32" rx="8" fill="${accentColor}"/><path d="M160 320 V180 H320 V240 H280 V320" fill="none" stroke="${accentColor}" stroke-width="24" stroke-linecap="round"/><circle cx="360" cy="220" r="30" fill="none" stroke="${accentColor}" stroke-width="16"/></svg>`,
    initials: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512"><rect width="512" height="512" rx="120" fill="#0f172a"/><circle cx="256" cy="256" r="236" fill="none" stroke="${accentColor}" stroke-width="12"/><text x="256" y="325" font-family="'Cairo', sans-serif" font-weight="900" font-size="240" fill="${accentColor}" text-anchor="middle">أ</text></svg>`,
    gold_badge: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512"><rect width="512" height="512" rx="120" fill="#0f172a"/><path d="M256 64 L384 140 V280 C384 370 256 448 256 448 C256 448 128 370 128 280 V140 Z" fill="none" stroke="${accentColor}" stroke-width="20"/><path d="M200 240 L256 180 L312 240 L280 320 L232 320 Z" fill="${accentColor}"/></svg>`,
  };

  const svgContent = svgMap[type] || svgMap.initials;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svgContent)}`;
}
