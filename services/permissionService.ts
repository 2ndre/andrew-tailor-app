import { Capacitor } from "@capacitor/core";
import { Camera } from "@capacitor/camera";
import { LocalNotifications } from "@capacitor/local-notifications";
import { Clipboard } from "@capacitor/clipboard";
import { Filesystem } from "@capacitor/filesystem";
import {
  isFaceIdSupported,
  isFingerprintSupported,
  authenticateWithFace,
  authenticateWithFingerprint,
  isBiometricEnrolledAsync,
  getBiometricInfo,
} from "./biometricService";

import {
  autoConnectBluetoothPrinter,
  connectWebBluetooth,
  connectWebSerial,
} from "./directPrinterService";
import {
  connectDirectBleScanner,
  connectDirectHidScanner,
  connectDirectSerialScanner,
  isBleScannerSupported,
  isWebHidSupported,
  isWebSerialSupported,
} from "./barcodeHardwareService";
import {
  isElectron as detectElectron,
  getIpcRenderer,
  getNativeBackgroundNotificationsPlugin,
  getNativeIosBridgePlugin,
  getDesktopBehavior,
  setDesktopBehavior,
} from "./platformService";
import { registerBackgroundSync } from "./backgroundSyncService";
import {
  installOrUpdateScreenAppIcon,
  syncBrandLogoAcrossPlatforms,
} from "./dynamicIconService";
import { loadSettings } from "./settingsService";

export type PlatformTarget = "android" | "windows" | "web" | "ios" | "all";

export type PermissionType =
  // Android Specific
  | "android_notifications"
  | "android_alarms"
  | "android_battery"
  | "android_home_shortcut"
  // Windows Specific
  | "windows_notifications"
  | "windows_alarms_resume"
  | "windows_background"
  | "windows_autostart"
  | "windows_desktop_icon"
  | "windows_printers"
  | "windows_barcode_scanners"
  | "windows_wakelock"
  // Web Specific
  | "web_notifications"
  | "web_periodic_notifications"
  | "web_custom_app_icon"
  | "persistent_storage"
  | "cloud_sync"
  | "wakelock"
  // iOS Specific
  | "ios_pwa_install"
  | "ios_home_icon"
  | "ios_notifications"
  | "ios_background_sync"
  | "ios_printers_scanners"
  | "ios_wakelock"
  // Shared / Cross-platform
  | "camera"
  | "media_photos"
  | "notifications"
  | "microphone"
  | "clipboard"
  | "storage"
  | "biometric_face"
  | "biometric_fingerprint"
  | "bluetooth"
  | "usb"
  | "wireless_lan_printing"
  | "ble_scanner"
  | "usb_hid_scanner"
  | "serial_com"
  | "contacts"
  | "call_log";

export type PermissionStatusValue =
  | "granted"
  | "denied"
  | "prompt"
  | "unsupported";

export interface PermissionItem {
  id: PermissionType;
  platform: PlatformTarget;
  title: string;
  platformBadge: string;
  description: string;
  guideAction?: string;
  iconName: string;
  status: PermissionStatusValue;
  isEssential: boolean;
}

export interface PlatformInfo {
  isNative: boolean;
  isAndroid: boolean;
  isIos: boolean;
  isWindows: boolean;
  isWeb: boolean;
  isElectron: boolean;
  isPWA: boolean;
  currentPlatformId: "android" | "windows" | "web" | "ios";
  name: string;
}

/**
 * Get comprehensive platform details with precise operating system detection
 */
export const getPlatformInfo = (): PlatformInfo => {
  const isNative = Capacitor.isNativePlatform();
  const capPlatform = Capacitor.getPlatform();
  const ua = typeof navigator !== "undefined" ? navigator.userAgent : "";
  const isElectron = detectElectron();
  const isPWA =
    typeof window !== "undefined" &&
    (window.matchMedia("(display-mode: standalone)").matches ||
      (window.navigator as any).standalone === true);

  const isAndroid =
    capPlatform === "android" ||
    (!isNative && /Android/i.test(ua));

  const isIos =
    capPlatform === "ios" ||
    (!isNative &&
      (/iPhone|iPad|iPod/i.test(ua) ||
        (typeof navigator !== "undefined" &&
          navigator.platform === "MacIntel" &&
          navigator.maxTouchPoints > 1)));

  const isWindows =
    isElectron ||
    (!isNative && (/Win/i.test(ua) || /Windows/i.test(ua)));

  const isWeb = !isNative && !isElectron;

  let currentPlatformId: "android" | "windows" | "web" | "ios" = "web";
  let name = "متصفح الويب (Web Browser)";

  if (isAndroid) {
    currentPlatformId = "android";
    name = isNative ? "تطبيق أندرويد (Android App)" : "تطبيق أندرويد مثبت (Android PWA)";
  } else if (isIos) {
    currentPlatformId = "ios";
    name = isNative ? "تطبيق آيفون (iOS App)" : "تطبيق آيفون مثبت (iOS Safari PWA)";
  } else if (isWindows) {
    currentPlatformId = "windows";
    name = isElectron ? "برنامج كمبيوتر مكتبي (Windows Desktop)" : "تطبيق ويندوز مثبت (Windows Web/PWA)";
  } else if (isPWA) {
    name = "تطبيق ويب مثبت (PWA Standalone)";
  }

  return {
    isNative,
    isAndroid,
    isIos,
    isWindows,
    isWeb,
    isElectron,
    isPWA,
    currentPlatformId,
    name,
  };
};

const withTimeout = <T>(
  promise: Promise<T>,
  ms: number,
  onTimeout?: () => T | Promise<T>
): Promise<T> => {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      if (onTimeout) {
        Promise.resolve(onTimeout()).then(resolve, reject);
      } else {
        reject(new DOMException("Permission request timed out", "TimeoutError"));
      }
    }, ms);
    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
};

/**
 * Check the status of a specific permission across all platforms
 */
export const checkPermission = async (
  type: PermissionType
): Promise<PermissionStatusValue> => {
  const { isNative, isAndroid, isIos, isElectron, isPWA } = getPlatformInfo();

  try {
    switch (type) {
      // --- ANDROID ---
      case "android_notifications":
      case "notifications":
      case "windows_notifications":
      case "web_notifications":
      case "ios_notifications":
        if (isNative) {
          let nativeNotifGranted: boolean | null = null;
          if (isAndroid) {
            const nativeBg = getNativeBackgroundNotificationsPlugin();
            if (nativeBg?.checkBackgroundPermissions) {
              try {
                const bgPerm = await nativeBg.checkBackgroundPermissions();
                if (typeof bgPerm?.notificationsGranted === "boolean") {
                  nativeNotifGranted = bgPerm.notificationsGranted;
                  if (nativeNotifGranted) return "granted";
                }
              } catch {}
            }
          }
          const status = await LocalNotifications.checkPermissions();
          if (nativeNotifGranted === false) {
            return status.display === "denied" ? "denied" : "prompt";
          }
          if (status.display === "granted") return "granted";
          if (status.display === "denied") return "denied";
          return "prompt";
        } else if (typeof Notification !== "undefined") {
          if (Notification.permission === "granted") return "granted";
          if (Notification.permission === "denied") return "denied";
          return "prompt";
        }
        return "unsupported";

      case "android_alarms": {
        if (!isNative || !isAndroid) return "unsupported";
        const nativeBg = getNativeBackgroundNotificationsPlugin();
        if (nativeBg?.checkBackgroundPermissions) {
          try {
            const bgPerm = await nativeBg.checkBackgroundPermissions();
            return bgPerm.exactAlarmAllowed ? "granted" : "prompt";
          } catch {}
        }
        return "granted";
      }

      case "android_battery": {
        if (!isNative || !isAndroid) return "unsupported";
        const nativeBg = getNativeBackgroundNotificationsPlugin();
        if (nativeBg?.checkBackgroundPermissions) {
          try {
            const bgPerm = await nativeBg.checkBackgroundPermissions();
            return bgPerm.batteryOptimizationIgnored ? "granted" : "prompt";
          } catch {}
        }
        return "prompt";
      }

      case "android_home_shortcut": {
        if (!isNative || !isAndroid) return "unsupported";
        const nativeBg = getNativeBackgroundNotificationsPlugin();
        if (nativeBg?.checkShortcutPinPermission) {
          try {
            const res = await nativeBg.checkShortcutPinPermission();
            if (res?.dynamicLauncherIcon === false) return "prompt";
            return res?.supported ? "granted" : "prompt";
          } catch {}
        }
        return "granted";
      }

      case "windows_background": {
        if (!isElectron) return "unsupported";
        const behavior = await getDesktopBehavior();
        if (!behavior) return "granted";
        return behavior.minimizeToTrayOnClose ? "granted" : "prompt";
      }

      case "windows_alarms_resume": {
        if (!isElectron) return "unsupported";
        const ipc = getIpcRenderer();
        if (ipc) {
          try {
            const hw = await ipc.invoke("get-desktop-hardware-permissions");
            return hw?.minimizeToTrayOnClose ? "granted" : "prompt";
          } catch {}
        }
        return "granted";
      }

      case "windows_autostart": {
        if (!isElectron) return "unsupported";
        const behavior = await getDesktopBehavior();
        return behavior?.launchOnStartup ? "granted" : "prompt";
      }

      case "windows_desktop_icon": {
        if (!isElectron) return "unsupported";
        const ipc = getIpcRenderer();
        if (ipc) {
          try {
            const status = await ipc.invoke("get-branding-status");
            if (status && status.brandingAllowed === false) return "denied";
            return status?.supported ? "granted" : "prompt";
          } catch {
            try {
              const hw = await ipc.invoke("get-desktop-hardware-permissions");
              return hw?.brandingAllowed === false ? "prompt" : "granted";
            } catch {}
          }
        }
        return "granted";
      }

      case "windows_printers": {
        const { isWindows } = getPlatformInfo();
        if (isElectron) {
          const ipc = getIpcRenderer();
          if (ipc) {
            try {
              const hw = await ipc.invoke("get-desktop-hardware-permissions");
              return hw?.usbAllowed && hw?.serialAllowed ? "granted" : "prompt";
            } catch {}
          }
          return "granted";
        }
        if (!isWindows) return "unsupported";
        if (typeof navigator !== "undefined" && ("serial" in navigator || "usb" in navigator)) {
          try {
            const ports = await (navigator as any).serial?.getPorts?.();
            const usbDevs = await (navigator as any).usb?.getDevices?.();
            if ((Array.isArray(ports) && ports.length > 0) || (Array.isArray(usbDevs) && usbDevs.length > 0)) {
              return "granted";
            }
          } catch {}
          return "prompt";
        }
        return "granted";
      }

      case "windows_barcode_scanners": {
        const { isWindows } = getPlatformInfo();
        if (isElectron) {
          const ipc = getIpcRenderer();
          if (ipc) {
            try {
              const hw = await ipc.invoke("get-desktop-hardware-permissions");
              return hw?.hidAllowed && hw?.serialAllowed && hw?.usbAllowed ? "granted" : "prompt";
            } catch {}
          }
          return "granted";
        }
        if (!isWindows) return "unsupported";
        if (typeof navigator !== "undefined" && ("hid" in navigator || "serial" in navigator || "usb" in navigator)) {
          try {
            const hidDevs = await (navigator as any).hid?.getDevices?.();
            const ports = await (navigator as any).serial?.getPorts?.();
            if ((Array.isArray(hidDevs) && hidDevs.length > 0) || (Array.isArray(ports) && ports.length > 0)) {
              return "granted";
            }
          } catch {}
          return "prompt";
        }
        return "granted";
      }

      case "windows_wakelock": {
        const { isWindows } = getPlatformInfo();
        if (isElectron) {
          const ipc = getIpcRenderer();
          if (ipc) {
            try {
              const hw = await ipc.invoke("get-desktop-hardware-permissions");
              return hw?.wakeLockAllowed ? "granted" : "prompt";
            } catch {}
          }
          return "granted";
        }
        if (!isWindows) return "unsupported";
        return typeof navigator !== "undefined" && "wakeLock" in navigator ? "granted" : "unsupported";
      }

      case "persistent_storage":
        if (
          typeof navigator !== "undefined" &&
          navigator.storage &&
          navigator.storage.persisted
        ) {
          try {
            const isPersisted = await navigator.storage.persisted();
            return isPersisted ? "granted" : "prompt";
          } catch {
            return "prompt";
          }
        }
        return isNative || isElectron ? "granted" : "unsupported";

      case "cloud_sync": {
        if (isNative && isAndroid) {
          const nativeBg = getNativeBackgroundNotificationsPlugin();
          if (nativeBg?.checkBackgroundPermissions) {
            try {
              const bgPerm = await nativeBg.checkBackgroundPermissions();
              return bgPerm.notificationsGranted &&
                bgPerm.batteryOptimizationIgnored &&
                bgPerm.exactAlarmAllowed
                ? "granted"
                : "prompt";
            } catch {}
          }
          return "prompt";
        }
        if (isElectron) {
          const behavior = await getDesktopBehavior();
          const notifOk =
            typeof Notification === "undefined" || Notification.permission === "granted";
          let bgSyncOk = true;
          const ipc = getIpcRenderer();
          if (ipc) {
            try {
              const hw = await ipc.invoke("get-desktop-hardware-permissions");
              bgSyncOk = hw?.backgroundSyncAllowed !== false;
            } catch {}
          }
          return behavior?.minimizeToTrayOnClose !== false && notifOk && bgSyncOk
            ? "granted"
            : "prompt";
        }
        if (isIos) {
          const notifOk = isNative
            ? (await LocalNotifications.checkPermissions().catch(() => ({ display: "prompt" }))).display === "granted"
            : typeof Notification !== "undefined" && Notification.permission === "granted";
          if (isNative) return notifOk ? "granted" : "prompt";
          let swActive = false;
          if (typeof navigator !== "undefined" && "serviceWorker" in navigator) {
            try {
              const reg = await Promise.race([
                navigator.serviceWorker.ready,
                new Promise<null>((resolve) => setTimeout(() => resolve(null), 600)),
              ]);
              swActive = Boolean(reg && reg.active);
            } catch {}
          }
          return isPWA && swActive && notifOk ? "granted" : "prompt";
        }
        let swActive = false;
        if (typeof navigator !== "undefined" && "serviceWorker" in navigator) {
          try {
            const reg = await Promise.race([
              navigator.serviceWorker.ready,
              new Promise<null>((resolve) => setTimeout(() => resolve(null), 600)),
            ]);
            swActive = Boolean(reg && reg.active);
          } catch {}
        }
        let persisted = true;
        if (typeof navigator !== "undefined" && navigator.storage?.persisted) {
          persisted = await navigator.storage.persisted().catch(() => false);
        }
        const notifOk =
          typeof Notification === "undefined" || Notification.permission === "granted";
        if (typeof Notification !== "undefined" && Notification.permission === "denied") {
          return "denied";
        }
        return swActive && persisted && notifOk ? "granted" : "prompt";
      }

      case "web_periodic_notifications": {
        if (isNative || isElectron || isIos) return "unsupported";
        if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) {
          return "unsupported";
        }
        const notifPerm =
          typeof Notification !== "undefined" ? Notification.permission : "default";
        if (notifPerm === "denied") return "denied";
        let reg: any = null;
        try {
          reg = await Promise.race([
            navigator.serviceWorker.ready,
            new Promise<null>((resolve) => setTimeout(() => resolve(null), 600)),
          ]);
        } catch {}
        if (!reg || !reg.active) return "prompt";
        const supportsBgSync = Boolean(reg?.periodicSync?.register || reg?.sync?.register);
        if (!supportsBgSync) return "unsupported";
        if (notifPerm !== "granted") return "prompt";
        if (navigator.permissions && navigator.permissions.query) {
          try {
            const pbs = await navigator.permissions.query({
              name: "periodic-background-sync" as any,
            });
            if (pbs.state === "denied") return "denied";
            if (pbs.state === "granted") return "granted";
            return "prompt";
          } catch {}
        }
        return reg?.sync?.register ? "granted" : "prompt";
      }

      case "web_custom_app_icon":
        if (isNative || isElectron) return "unsupported";
        if (typeof navigator !== "undefined" && "serviceWorker" in navigator) {
          try {
            const reg = await Promise.race([
              navigator.serviceWorker.ready,
              new Promise<null>((resolve) => setTimeout(() => resolve(null), 600)),
            ]);
            if (reg && reg.active) return "granted";
          } catch {}
          return "prompt";
        }
        return typeof document !== "undefined" ? "granted" : "unsupported";

      case "wakelock":
        return "wakeLock" in navigator ? "granted" : "unsupported";

      // --- iOS ---
      case "ios_pwa_install":
        if (!isIos) return "unsupported";
        return isNative || isPWA ? "granted" : "prompt";

      case "ios_home_icon": {
        if (!isIos) return "unsupported";
        if (isNative) {
          const iosBridge = getNativeIosBridgePlugin();
          if (iosBridge?.checkBrandingPermissions) {
            try {
              const res = await iosBridge.checkBrandingPermissions();
              return res?.supportsAlternateIcons ? "granted" : "prompt";
            } catch {}
          }
          return "granted";
        }
        return isPWA ? "granted" : "prompt";
      }

      case "ios_background_sync":
        if (!isIos) return "unsupported";
        if (isNative) return "granted";
        return isPWA && typeof navigator !== "undefined" && "serviceWorker" in navigator
          ? "granted"
          : "prompt";

      case "ios_printers_scanners":
        if (!isIos) return "unsupported";
        return isNative || isPWA ? "granted" : "prompt";

      case "ios_wakelock":
        if (!isIos) return "unsupported";
        if (isNative) return "granted";
        return typeof navigator !== "undefined" && "wakeLock" in navigator ? "granted" : "prompt";

      // --- COMMON / HARDWARE ---
      case "biometric_face": {
        const info = await getBiometricInfo();
        const supported = await isFaceIdSupported();
        if (!supported && !info.hasFace) return "unsupported";
        if (info.notEnrolled || !info.isAvailable) return "prompt";
        return (await isBiometricEnrolledAsync()) ? "granted" : "prompt";
      }

      case "biometric_fingerprint": {
        const info = await getBiometricInfo();
        const supported = await isFingerprintSupported();
        if (!supported && !info.hasFingerprint) return "unsupported";
        if (info.notEnrolled || !info.isAvailable) return "prompt";
        return (await isBiometricEnrolledAsync()) ? "granted" : "prompt";
      }

      case "camera":
        if (isNative) {
          try {
            const status = await withTimeout(Camera.checkPermissions(), 2000);
            if (status.camera === "granted") return "granted";
            if (status.camera === "denied") return "denied";
          } catch {}
          if (isAndroid) {
            const nativeBg = getNativeBackgroundNotificationsPlugin();
            if (nativeBg?.checkRuntimeHardwarePermissions) {
              try {
                const hw = await nativeBg.checkRuntimeHardwarePermissions();
                if (hw?.camera) return "granted";
              } catch {}
            }
          } else if (isIos) {
            const iosBridge = getNativeIosBridgePlugin();
            if (iosBridge?.checkRuntimePermissions) {
              try {
                const hw = await iosBridge.checkRuntimePermissions();
                if (hw?.camera) return "granted";
              } catch {}
            }
          }
          return "prompt";
        }
        if (isElectron) {
          const ipc = getIpcRenderer();
          if (ipc) {
            try {
              const hw = await ipc.invoke("get-desktop-hardware-permissions");
              if (hw?.mediaAllowed) return "granted";
            } catch {}
          }
        }
        if (navigator.permissions && navigator.permissions.query) {
          try {
            const query = await withTimeout(
              navigator.permissions.query({
                name: "camera" as any,
              }),
              1500
            );
            return query.state as PermissionStatusValue;
          } catch {
            return typeof navigator.mediaDevices?.getUserMedia === "function"
              ? "prompt"
              : "unsupported";
          }
        } else {
          return typeof navigator.mediaDevices?.getUserMedia === "function"
            ? "prompt"
            : "unsupported";
        }

      case "media_photos":
        if (isNative) {
          if (isAndroid) {
            const nativeBg = getNativeBackgroundNotificationsPlugin();
            if (nativeBg?.checkRuntimeHardwarePermissions) {
              try {
                const hw = await nativeBg.checkRuntimeHardwarePermissions();
                return hw?.mediaImages ? "granted" : "prompt";
              } catch {}
            }
          } else if (isIos) {
            const iosBridge = getNativeIosBridgePlugin();
            if (iosBridge?.checkRuntimePermissions) {
              try {
                const hw = await iosBridge.checkRuntimePermissions();
                if (hw?.mediaPhotos) return "granted";
              } catch {}
            }
          }
          const camStatus = await Camera.checkPermissions().catch(() => null);
          const photoState = (camStatus as any)?.photos;
          if (photoState === "granted" || photoState === "limited") return "granted";
          if (photoState === "denied") return "denied";
          return "prompt";
        }
        if (isElectron) return "granted";
        return "granted";

      case "microphone":
        if (isNative && isAndroid) {
          const nativeBg = getNativeBackgroundNotificationsPlugin();
          if (nativeBg?.checkRuntimeHardwarePermissions) {
            try {
              const hw = await nativeBg.checkRuntimeHardwarePermissions();
              return hw?.recordAudio ? "granted" : "prompt";
            } catch {}
          }
        }
        if (isNative && isIos) {
          const iosBridge = getNativeIosBridgePlugin();
          if (iosBridge?.checkRuntimePermissions) {
            try {
              const hw = await iosBridge.checkRuntimePermissions();
              return hw?.recordAudio ? "granted" : "prompt";
            } catch {}
          }
        }
        if (navigator.permissions && navigator.permissions.query) {
          try {
            const query = await withTimeout(
              navigator.permissions.query({
                name: "microphone" as any,
              }),
              1500
            );
            return query.state as PermissionStatusValue;
          } catch {
            return typeof navigator.mediaDevices?.getUserMedia === "function"
              ? "prompt"
              : "unsupported";
          }
        } else {
          return typeof navigator.mediaDevices?.getUserMedia === "function"
            ? "prompt"
            : "unsupported";
        }

      case "clipboard":
        if (isNative || isElectron) {
          return "granted";
        }
        if (typeof navigator !== "undefined" && navigator.permissions?.query) {
          try {
            const q = await withTimeout(
              navigator.permissions.query({
                name: "clipboard-read" as any,
              }),
              1500
            );
            if (q.state === "denied") return "denied";
            return q.state as PermissionStatusValue;
          } catch {}
        }
        return typeof navigator !== "undefined" && navigator.clipboard ? "granted" : "unsupported";

      case "storage":
        if (isNative) {
          try {
            const fsPerm = await Filesystem.checkPermissions();
            if ((fsPerm as any)?.publicStorage === "denied") return "denied";
            if ((fsPerm as any)?.publicStorage === "prompt") return "prompt";
          } catch {}
          return "granted";
        }
        if (isElectron) return "granted";
        if (typeof indexedDB !== "undefined") return "granted";
        return "unsupported";

      case "bluetooth":
        if (isNative) {
          if (isAndroid) {
            const nativeBg = getNativeBackgroundNotificationsPlugin();
            if (nativeBg?.checkRuntimeHardwarePermissions) {
              try {
                const hw = await nativeBg.checkRuntimeHardwarePermissions();
                return hw?.bluetoothConnect && hw?.bluetoothScan ? "granted" : "prompt";
              } catch {}
            }
          }
          return "granted";
        }
        if (isElectron) {
          const ipc = getIpcRenderer();
          if (ipc) {
            try {
              const hw = await ipc.invoke("get-desktop-hardware-permissions");
              if (hw?.bluetoothAllowed) return "granted";
            } catch {}
          }
          return "granted";
        }
        if (typeof navigator !== "undefined" && "bluetooth" in navigator) {
          try {
            const hasSavedBt =
              typeof localStorage !== "undefined" &&
              Boolean(
                localStorage.getItem("andrew_bluetooth_device_id") ||
                  localStorage.getItem("andrew_bluetooth_device_name")
              );
            if (hasSavedBt) return "granted";
            const devs = await (navigator as any).bluetooth?.getDevices?.().catch(() => []);
            if (Array.isArray(devs) && devs.length > 0) return "granted";
            const avail = await withTimeout(
              Promise.resolve((navigator as any).bluetooth?.getAvailability?.()),
              1500,
              () => true
            );
            return avail === false ? "unsupported" : "prompt";
          } catch {
            return "prompt";
          }
        }
        return "unsupported";

      case "usb": {
        if (isNative && isAndroid) {
          const nativeBg = getNativeBackgroundNotificationsPlugin();
          if (nativeBg?.checkRuntimeHardwarePermissions) {
            try {
              const hw = await nativeBg.checkRuntimeHardwarePermissions();
              if (hw?.usbSupported === false) return "unsupported";
              if ((hw?.usbDeviceCount || 0) > 0 && hw?.usbAllGranted === false) {
                return "prompt";
              }
              return "granted";
            } catch {}
          }
          return "granted";
        }
        if (isElectron) {
          const ipc = getIpcRenderer();
          if (ipc) {
            try {
              const hw = await ipc.invoke("get-desktop-hardware-permissions");
              return hw?.usbAllowed && hw?.serialAllowed && hw?.hidAllowed ? "granted" : "prompt";
            } catch {}
          }
          return "granted";
        }
        if (
          typeof navigator !== "undefined" &&
          ("serial" in navigator || "usb" in navigator || "hid" in navigator)
        ) {
          try {
            const ports = await (navigator as any).serial?.getPorts?.();
            const usbDevs = await (navigator as any).usb?.getDevices?.();
            const hidDevs = await (navigator as any).hid?.getDevices?.();
            if (
              (Array.isArray(ports) && ports.length > 0) ||
              (Array.isArray(usbDevs) && usbDevs.length > 0) ||
              (Array.isArray(hidDevs) && hidDevs.length > 0)
            ) {
              return "granted";
            }
          } catch {}
          return "prompt";
        }
        return isIos ? "granted" : "unsupported";
      }

      case "wireless_lan_printing": {
        if (isNative && isAndroid) {
          const nativeBg = getNativeBackgroundNotificationsPlugin();
          if (nativeBg?.checkRuntimeHardwarePermissions) {
            try {
              const hw = await nativeBg.checkRuntimeHardwarePermissions();
              return hw?.nearbyWifi ? "granted" : "prompt";
            } catch {}
          }
          return "prompt";
        }
        if (isElectron) {
          const ipc = getIpcRenderer();
          if (ipc) {
            try {
              const hw = await ipc.invoke("get-desktop-hardware-permissions");
              return hw?.wirelessLanAllowed !== false ? "granted" : "prompt";
            } catch {}
          }
          return "granted";
        }
        if (isIos) {
          return isNative || isPWA ? "granted" : "prompt";
        }
        return typeof window !== "undefined" && window.isSecureContext ? "granted" : "prompt";
      }

      case "ble_scanner": {
        if (isNative && isAndroid) {
          const nativeBg = getNativeBackgroundNotificationsPlugin();
          if (nativeBg?.checkRuntimeHardwarePermissions) {
            try {
              const hw = await nativeBg.checkRuntimeHardwarePermissions();
              return hw?.bluetoothConnect && hw?.bluetoothScan ? "granted" : "prompt";
            } catch {}
          }
          return "prompt";
        }
        if (isElectron) {
          const ipc = getIpcRenderer();
          if (ipc) {
            try {
              const hw = await ipc.invoke("get-desktop-hardware-permissions");
              return hw?.bluetoothAllowed ? "granted" : "prompt";
            } catch {}
          }
          return "granted";
        }
        if (isBleScannerSupported()) {
          try {
            const hasSavedBle =
              typeof localStorage !== "undefined" &&
              Boolean(
                localStorage.getItem("andrew_scanner_ble_id") ||
                  localStorage.getItem("andrew_scanner_ble_name")
              );
            if (hasSavedBle) return "granted";
            const devs = await (navigator as any).bluetooth?.getDevices?.().catch(() => []);
            if (Array.isArray(devs) && devs.length > 0) return "granted";
            return "prompt";
          } catch {
            return "prompt";
          }
        }
        return isIos ? "prompt" : "unsupported";
      }

      case "usb_hid_scanner": {
        if (isNative && isAndroid) {
          const nativeBg = getNativeBackgroundNotificationsPlugin();
          if (nativeBg?.checkRuntimeHardwarePermissions) {
            try {
              const hw = await nativeBg.checkRuntimeHardwarePermissions();
              if (hw?.usbSupported === false) return "unsupported";
              if ((hw?.usbDeviceCount || 0) > 0 && hw?.usbAllGranted === false) return "prompt";
              return "granted";
            } catch {}
          }
          return "granted";
        }
        if (isElectron) {
          const ipc = getIpcRenderer();
          if (ipc) {
            try {
              const hw = await ipc.invoke("get-desktop-hardware-permissions");
              return hw?.hidAllowed && hw?.usbAllowed ? "granted" : "prompt";
            } catch {}
          }
          return "granted";
        }
        if (isWebHidSupported()) {
          try {
            const hidDevs = await (navigator as any).hid?.getDevices?.();
            if (Array.isArray(hidDevs) && hidDevs.length > 0) return "granted";
          } catch {}
          return "prompt";
        }
        return isIos ? "prompt" : "unsupported";
      }

      case "serial_com": {
        if (isNative && isAndroid) {
          const nativeBg = getNativeBackgroundNotificationsPlugin();
          if (nativeBg?.checkRuntimeHardwarePermissions) {
            try {
              const hw = await nativeBg.checkRuntimeHardwarePermissions();
              return hw?.usbSupported === false ? "unsupported" : "granted";
            } catch {}
          }
          return "granted";
        }
        if (isElectron) {
          const ipc = getIpcRenderer();
          if (ipc) {
            try {
              const hw = await ipc.invoke("get-desktop-hardware-permissions");
              return hw?.serialAllowed ? "granted" : "prompt";
            } catch {}
          }
          return "granted";
        }
        if (isWebSerialSupported()) {
          try {
            const ports = await (navigator as any).serial?.getPorts?.();
            if (Array.isArray(ports) && ports.length > 0) return "granted";
          } catch {}
          return "prompt";
        }
        return "unsupported";
      }

      case "contacts": {
        if (isNative && isAndroid) {
          const nativeBg = getNativeBackgroundNotificationsPlugin();
          if (nativeBg?.checkRuntimeHardwarePermissions) {
            try {
              const hw = await nativeBg.checkRuntimeHardwarePermissions();
              return hw?.contacts ? "granted" : "prompt";
            } catch {}
          }
          return "prompt";
        }
        if (isNative && isIos) {
          const iosBridge = getNativeIosBridgePlugin();
          if (iosBridge?.checkRuntimePermissions) {
            try {
              const hw = await iosBridge.checkRuntimePermissions();
              return hw?.contacts ? "granted" : "prompt";
            } catch {}
          }
          return "prompt";
        }
        if (typeof navigator !== "undefined" && "contacts" in navigator) {
          return "granted";
        }
        return "prompt";
      }

      case "call_log": {
        if (isNative && isAndroid) {
          const nativeBg = getNativeBackgroundNotificationsPlugin();
          if (nativeBg?.checkRuntimeHardwarePermissions) {
            try {
              const hw = await nativeBg.checkRuntimeHardwarePermissions();
              return hw?.callLog ? "granted" : "prompt";
            } catch {}
          }
          return "prompt";
        }
        return isNative ? "unsupported" : "prompt";
      }

      default:
        return "unsupported";
    }
  } catch (error) {
    console.warn(`Error checking permission ${type}:`, error);
    return "prompt";
  }
};

/**
 * Request a specific permission interactively
 */
export const requestPermission = async (
  type: PermissionType
): Promise<boolean> => {
  const { isNative } = getPlatformInfo();

  try {
    switch (type) {
      case "android_notifications":
      case "windows_notifications":
      case "web_notifications":
      case "ios_notifications":
      case "notifications":
        if (isNative) {
          const res = await LocalNotifications.requestPermissions();
          if (res.display === "granted") return true;
          const { isAndroid } = getPlatformInfo();
          if (isAndroid) {
            const nativeBg = getNativeBackgroundNotificationsPlugin();
            if (nativeBg?.requestNotificationPermissionNative) {
              const natRes = await nativeBg.requestNotificationPermissionNative({ promptOnly: false });
              if (natRes?.opened) {
                await waitForAppForegroundReturn(15000);
                const post = await LocalNotifications.checkPermissions().catch(() => ({ display: "prompt" }));
                return post.display === "granted";
              }
              return Boolean(natRes?.granted);
            }
          }
          return false;
        } else if (typeof Notification !== "undefined") {
          const perm = await withTimeout(
            Notification.requestPermission(),
            15000,
            () => Notification.permission
          );
          if (perm === "granted") {
            import("./notificationSchedulerService")
              .then((m) => m.syncWebPushSubscriptionAndSchedules(true))
              .catch(() => {});
          }
          return perm === "granted";
        }
        return false;

      case "camera":
        if (isNative) {
          try {
            const res = await Camera.requestPermissions({ permissions: ["camera"] });
            if (res.camera === "granted") return true;
          } catch {}
          const { isAndroid, isIos } = getPlatformInfo();
          if (isAndroid) {
            const nativeBg = getNativeBackgroundNotificationsPlugin();
            if (nativeBg?.requestRuntimeHardwarePermission) {
              try {
                const nRes = await nativeBg.requestRuntimeHardwarePermission({
                  permission: "camera",
                });
                if (nRes?.granted) return true;
                if (nRes?.requested) {
                  await waitForAppForegroundReturn(12000);
                  const recheck = await nativeBg.checkRuntimeHardwarePermissions?.();
                  if (recheck?.camera) return true;
                }
              } catch {}
            }
          } else if (isIos) {
            const iosBridge = getNativeIosBridgePlugin();
            if (iosBridge?.requestRuntimePermission) {
              try {
                const iRes = await iosBridge.requestRuntimePermission({ permission: "camera" });
                if (iRes?.granted) return true;
              } catch {}
            }
          }
          const finalCam = await Camera.checkPermissions().catch(() => null);
          return finalCam?.camera === "granted";
        } else {
          if (detectElectron()) {
            const ipc = getIpcRenderer();
            if (ipc) {
              try {
                const dRes = await ipc.invoke("request-desktop-hardware-permission", {
                  type: "camera",
                });
                if (dRes && dRes.granted === false) return false;
              } catch {}
            }
          }
          if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
            const stream = await withTimeout(
              navigator.mediaDevices.getUserMedia({ video: true }),
              18000
            );
            try {
              stream.getTracks().forEach((track) => track.stop());
            } catch {}
            return true;
          }
        }
        return false;

      case "media_photos":
        if (isNative) {
          const { isAndroid, isIos } = getPlatformInfo();
          if (isAndroid) {
            const nativeBg = getNativeBackgroundNotificationsPlugin();
            if (nativeBg?.requestRuntimeHardwarePermission) {
              const res = await withTimeout(
                nativeBg.requestRuntimeHardwarePermission({ permission: "photos" }),
                15000
              ).catch(() => null);
              if (res?.granted) return true;
              if (res?.waitedForResult) return false;
              if (res?.requested) {
                await waitForAppForegroundReturn(6000);
                const recheck = await nativeBg.checkRuntimeHardwarePermissions?.().catch(() => null);
                return Boolean(recheck?.mediaImages);
              }
            }
          } else if (isIos) {
            const iosBridge = getNativeIosBridgePlugin();
            if (iosBridge?.requestRuntimePermission) {
              try {
                const iRes = await iosBridge.requestRuntimePermission({ permission: "photos" });
                if (iRes?.granted) return true;
              } catch {}
            }
          }
          const camRes = await withTimeout(
            Camera.requestPermissions({ permissions: ["photos"] }),
            12000
          ).catch(() => null);
          const photoState = (camRes as any)?.photos;
          return photoState === "granted" || photoState === "limited";
        }
        return true;

      case "microphone": {
        const { isAndroid, isIos } = getPlatformInfo();
        if (isNative && isAndroid) {
          const nativeBg = getNativeBackgroundNotificationsPlugin();
          if (nativeBg?.requestRuntimeHardwarePermission) {
            const res = await withTimeout(
              nativeBg.requestRuntimeHardwarePermission({ permission: "microphone" }),
              15000
            ).catch(() => null);
            if (res?.granted) return true;
            if (res?.waitedForResult) return false;
            if (res?.requested) {
              await waitForAppForegroundReturn(6000);
              const recheck = await nativeBg.checkRuntimeHardwarePermissions?.().catch(() => null);
              return Boolean(recheck?.recordAudio);
            }
          }
        }
        if (isNative && isIos) {
          const iosBridge = getNativeIosBridgePlugin();
          if (iosBridge?.requestRuntimePermission) {
            try {
              const iRes = await iosBridge.requestRuntimePermission({ permission: "microphone" });
              return Boolean(iRes?.granted);
            } catch {}
          }
        }
        if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
          const stream = await withTimeout(
            navigator.mediaDevices.getUserMedia({ audio: true }),
            18000
          );
          try {
            stream.getTracks().forEach((track) => track.stop());
          } catch {}
          return true;
        }
        return false;
      }

      case "persistent_storage":
        if (
          typeof navigator !== "undefined" &&
          navigator.storage &&
          navigator.storage.persist
        ) {
          try {
            return await withTimeout(navigator.storage.persist(), 2500, () => false);
          } catch {
            return false;
          }
        }
        return true;

      case "wakelock":
        if ("wakeLock" in navigator) {
          try {
            const wl = await withTimeout(
              (navigator as any).wakeLock.request("screen"),
              2500
            );
            (wl as any)?.release?.();
            return true;
          } catch {
            return false;
          }
        }
        return false;

      case "biometric_face":
        return await authenticateWithFace(
          "أندرو",
          "تأكيد إذن واستخدام بصمة الوجه (Face ID)"
        );

      case "biometric_fingerprint":
        return await authenticateWithFingerprint(
          "أندرو",
          "تأكيد إذن واستخدام بصمة الإصبع"
        );

      case "clipboard":
        if (isNative) {
          await Clipboard.write({ string: "" }).catch(() => {});
          return true;
        } else if (navigator.clipboard && navigator.clipboard.readText) {
          try {
            await withTimeout(navigator.clipboard.readText(), 12000);
            return true;
          } catch (err: any) {
            const name = String(err?.name || "");
            if (name === "NotFoundError" || name === "DataError") {
              return true;
            }
            return false;
          }
        }
        return false;

      case "android_battery": {
        const nativeBg = getNativeBackgroundNotificationsPlugin();
        if (nativeBg?.requestBatteryOptimizationExemption) {
          const res = await nativeBg.requestBatteryOptimizationExemption();
          if (res?.opened && !res?.granted) {
            await waitForAppForegroundReturn(15000);
            const postStatus = await checkPermission("android_battery");
            return postStatus === "granted";
          }
          return Boolean(res?.granted);
        }
        return false;
      }

      case "android_alarms": {
        const nativeBg = getNativeBackgroundNotificationsPlugin();
        if (nativeBg?.requestExactAlarmPermission) {
          const res = await nativeBg.requestExactAlarmPermission();
          if (res?.opened && !res?.granted) {
            await waitForAppForegroundReturn(15000);
            const postStatus = await checkPermission("android_alarms");
            return postStatus === "granted";
          }
          return Boolean(res?.granted);
        }
        return false;
      }

      case "windows_background": {
        const updated = await setDesktopBehavior({ minimizeToTrayOnClose: true });
        return Boolean(updated?.minimizeToTrayOnClose);
      }

      case "windows_alarms_resume": {
        const ipc = getIpcRenderer();
        if (ipc) {
          const res = await ipc.invoke("request-desktop-hardware-permission", {
            type: "windows_alarms_resume",
          });
          return Boolean(res?.granted);
        }
        return false;
      }

      case "windows_autostart": {
        const updated = await setDesktopBehavior({ launchOnStartup: true });
        return Boolean(updated?.launchOnStartup);
      }

      case "windows_printers": {
        if (detectElectron()) {
          const ipc = getIpcRenderer();
          if (ipc) {
            const res = await ipc.invoke("request-desktop-hardware-permission", {
              type: "windows_printers",
            });
            return Boolean(res?.granted);
          }
          return true;
        }
        if (typeof navigator !== "undefined" && "serial" in navigator) {
          try {
            const res = await connectWebSerial();
            return res.isConnected;
          } catch {
            return false;
          }
        }
        if (typeof navigator !== "undefined" && "usb" in navigator) {
          try {
            const dev = await (navigator as any).usb.requestDevice({ filters: [] });
            return Boolean(dev);
          } catch {
            return false;
          }
        }
        return true;
      }

      case "windows_barcode_scanners": {
        if (detectElectron()) {
          const ipc = getIpcRenderer();
          if (ipc) {
            const res = await ipc.invoke("request-desktop-hardware-permission", {
              type: "windows_barcode_scanners",
            });
            return Boolean(res?.granted);
          }
          return true;
        }
        if (typeof navigator !== "undefined" && "hid" in navigator) {
          try {
            const devs = await (navigator as any).hid.requestDevice({ filters: [] });
            return Array.isArray(devs) && devs.length > 0;
          } catch {
            return false;
          }
        }
        if (typeof navigator !== "undefined" && "serial" in navigator) {
          try {
            const res = await connectWebSerial();
            return res.isConnected;
          } catch {
            return false;
          }
        }
        return true;
      }

      case "windows_wakelock": {
        if (detectElectron()) {
          const ipc = getIpcRenderer();
          if (ipc) {
            const res = await ipc.invoke("request-desktop-hardware-permission", {
              type: "windows_wakelock",
            });
            return Boolean(res?.granted);
          }
        }
        if (typeof navigator !== "undefined" && "wakeLock" in navigator) {
          try {
            const wl = await (navigator as any).wakeLock.request("screen");
            wl.release();
            return true;
          } catch {
            return false;
          }
        }
        return detectElectron();
      }

      case "android_home_shortcut":
      case "windows_desktop_icon":
      case "web_custom_app_icon":
      case "ios_home_icon": {
        const currentSettings = loadSettings();
        const currentLogo = currentSettings?.logo || undefined;
        const appName = currentSettings?.appName || document.title || "أندرو";
        if (type === "windows_desktop_icon" && detectElectron()) {
          const ipc = getIpcRenderer();
          await ipc
            ?.invoke("request-desktop-hardware-permission", {
              type: "windows_desktop_icon",
            })
            .catch(() => null);
        }
        if (type === "web_custom_app_icon" || type === "ios_home_icon") {
          if (typeof navigator !== "undefined" && navigator.storage?.persist) {
            await navigator.storage.persist().catch(() => false);
          }
          if (typeof navigator !== "undefined" && "serviceWorker" in navigator) {
            await navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => null);
          }
        }
        await syncBrandLogoAcrossPlatforms({
          logo: currentLogo,
          dynamicAppIcon: currentSettings?.dynamicAppIcon,
          appName,
          appDescription: currentSettings?.appDescription,
          theme: currentSettings?.theme,
          logoBgColor: currentSettings?.logoBgColor,
          splashBgColor: currentSettings?.splashBgColor,
          logoMaskColor: currentSettings?.logoMaskColor,
        });
        const res = await installOrUpdateScreenAppIcon({
          logo: currentLogo,
          appName,
          appDescription: currentSettings?.appDescription,
          theme: currentSettings?.theme,
          logoBgColor: currentSettings?.logoBgColor,
          splashBgColor: currentSettings?.splashBgColor,
          logoMaskColor: currentSettings?.logoMaskColor,
        });
        return Boolean(res?.success);
      }

      case "cloud_sync": {
        const { isAndroid, isIos, isElectron } = getPlatformInfo();
        if (typeof navigator !== "undefined" && navigator.storage?.persist) {
          await navigator.storage.persist().catch(() => false);
        }
        if (isNative) {
          await LocalNotifications.requestPermissions().catch(() => null);
          if (isAndroid) {
            const nativeBg = getNativeBackgroundNotificationsPlugin();
            if (nativeBg?.checkBackgroundPermissions) {
              const pre = await nativeBg.checkBackgroundPermissions().catch(() => null);
              if (pre && !pre.notificationsGranted && nativeBg.requestNotificationPermissionNative) {
                const nRes = await nativeBg.requestNotificationPermissionNative({ promptOnly: false });
                if (nRes?.opened) await waitForAppForegroundReturn(12000);
              }
              if (pre && !pre.batteryOptimizationIgnored && nativeBg.requestBatteryOptimizationExemption) {
                const bRes = await nativeBg.requestBatteryOptimizationExemption();
                if (bRes?.opened && !bRes?.granted) await waitForAppForegroundReturn(12000);
              }
              if (pre && !pre.exactAlarmAllowed && nativeBg.requestExactAlarmPermission) {
                const aRes = await nativeBg.requestExactAlarmPermission();
                if (aRes?.opened && !aRes?.granted) await waitForAppForegroundReturn(12000);
              }
            }
          }
        } else if (typeof Notification !== "undefined" && Notification.permission !== "granted") {
          await Notification.requestPermission().catch(() => "denied");
        }
        if (isElectron) {
          await setDesktopBehavior({ minimizeToTrayOnClose: true });
          const ipc = getIpcRenderer();
          if (ipc) {
            await ipc
              .invoke("request-desktop-hardware-permission", { type: "cloud_sync" })
              .catch(() => null);
          }
        }
        if (typeof navigator !== "undefined" && "serviceWorker" in navigator && !isNative) {
          try {
            const reg: any = await navigator.serviceWorker.ready;
            if (reg?.periodicSync?.register) {
              await reg.periodicSync
                .register("andrew-periodic-sync", { minInterval: 15 * 60 * 1000 })
                .catch(() => {});
            }
          } catch {}
        }
        await registerBackgroundSync("realtime", false, true).catch(() => {});
        const statusNow = await checkPermission("cloud_sync");
        return isIos ? statusNow === "granted" || !isNative : statusNow === "granted";
      }

      case "web_periodic_notifications": {
        let notifGranted = true;
        if (typeof Notification !== "undefined" && Notification.permission !== "granted") {
          const perm = await Notification.requestPermission().catch(() => "denied");
          notifGranted = perm === "granted";
        }
        if (typeof navigator !== "undefined" && navigator.storage?.persist) {
          await navigator.storage.persist().catch(() => false);
        }
        if (typeof navigator !== "undefined" && "serviceWorker" in navigator) {
          try {
            const reg: any = await navigator.serviceWorker.ready;
            if (reg?.periodicSync?.register) {
              await reg.periodicSync
                .register("andrew-periodic-notifications", {
                  minInterval: 60 * 60 * 1000,
                })
                .catch(() => {});
            }
            if (reg?.sync?.register) {
              await reg.sync.register("andrew-notif-check").catch(() => {});
            }
            if (reg?.active) {
              reg.active.postMessage({ type: "RUN_BG_NOTIF_CHECK" });
            }
          } catch {}
        }
        if (notifGranted) {
          await import("./notificationSchedulerService")
            .then((m) => m.syncWebPushSubscriptionAndSchedules(true))
            .catch(() => {});
        }
        const periodicStatus = await checkPermission("web_periodic_notifications");
        return notifGranted && periodicStatus === "granted";
      }

      case "ios_background_sync": {
        if (typeof navigator !== "undefined" && navigator.storage?.persist) {
          await navigator.storage.persist().catch(() => false);
        }
        await registerBackgroundSync("realtime", false, true).catch(() => {});
        const info = getPlatformInfo();
        return info.isNative || info.isPWA;
      }

      case "ios_printers_scanners": {
        const info = getPlatformInfo();
        return info.isIos && (info.isNative || info.isPWA);
      }

      case "ios_wakelock": {
        if (typeof navigator !== "undefined" && "wakeLock" in navigator) {
          try {
            const wl = await (navigator as any).wakeLock.request("screen");
            wl.release();
            return true;
          } catch {}
        }
        const info = getPlatformInfo();
        return info.isIos && info.isNative;
      }

      case "storage": {
        if (isNative) {
          const { isAndroid } = getPlatformInfo();
          if (isAndroid) {
            const nativeBg = getNativeBackgroundNotificationsPlugin();
            if (nativeBg?.requestRuntimeHardwarePermission) {
              const res = await withTimeout(
                nativeBg.requestRuntimeHardwarePermission({ permission: "storage" }),
                12000
              ).catch(() => null);
              if (!res?.waitedForResult && res?.requested) {
                await waitForAppForegroundReturn(6000);
              }
            } else {
              await Filesystem.requestPermissions().catch(() => null);
            }
          } else {
            await Filesystem.requestPermissions().catch(() => null);
          }
        }
        if (typeof navigator !== "undefined" && navigator.storage?.persist) {
          await navigator.storage.persist().catch(() => false);
        }
        return true;
      }

      case "bluetooth":
        if (isNative) {
          const { isAndroid } = getPlatformInfo();
          if (isAndroid) {
            const nativeBg = getNativeBackgroundNotificationsPlugin();
            if (nativeBg?.requestRuntimeHardwarePermission) {
              const res = await withTimeout(
                nativeBg.requestRuntimeHardwarePermission({ permission: "bluetooth" }),
                15000
              ).catch(() => null);
              if (res?.granted) return true;
              if (res?.waitedForResult) return false;
              if (res?.requested) {
                await waitForAppForegroundReturn(6000);
                const recheck = await nativeBg.checkRuntimeHardwarePermissions?.().catch(() => null);
                return Boolean(recheck?.bluetoothConnect && recheck?.bluetoothScan);
              }
              return false;
            }
          }
          return true;
        }
        if (typeof navigator !== "undefined" && "bluetooth" in navigator) {
          try {
            const autoRes = await autoConnectBluetoothPrinter();
            if (autoRes.isConnected) return true;
            const res = await connectWebBluetooth({ forcePrompt: false });
            return res.isConnected;
          } catch {
            return false;
          }
        }
        return false;

      case "usb": {
        const { isAndroid, isIos } = getPlatformInfo();
        if (isNative && isAndroid) {
          const nativeBg = getNativeBackgroundNotificationsPlugin();
          if (nativeBg?.requestRuntimeHardwarePermission) {
            const res = await nativeBg.requestRuntimeHardwarePermission({ permission: "usb" });
            return Boolean(res?.granted);
          }
          return true;
        }
        if (detectElectron()) {
          const ipc = getIpcRenderer();
          if (ipc) {
            const res = await ipc.invoke("request-desktop-hardware-permission", {
              type: "usb",
            });
            return Boolean(res?.granted);
          }
          return true;
        }
        if (typeof navigator !== "undefined" && ("serial" in navigator || "usb" in navigator)) {
          try {
            if ("serial" in navigator) {
              const res = await connectWebSerial();
              return res.isConnected;
            }
            const dev = await (navigator as any).usb.requestDevice({ filters: [] });
            return Boolean(dev);
          } catch {
            return false;
          }
        }
        if (typeof navigator !== "undefined" && "hid" in navigator) {
          try {
            const devs = await (navigator as any).hid.requestDevice({ filters: [] });
            return Array.isArray(devs) && devs.length > 0;
          } catch {
            return false;
          }
        }
        return isIos;
      }

      case "wireless_lan_printing": {
        const { isAndroid, isIos } = getPlatformInfo();
        if (isNative && isAndroid) {
          const nativeBg = getNativeBackgroundNotificationsPlugin();
          if (nativeBg?.requestRuntimeHardwarePermission) {
            const res = await nativeBg.requestRuntimeHardwarePermission({ permission: "nearby_wifi" });
            if (res?.granted) return true;
            if (res?.requested) {
              await waitForAppForegroundReturn(12000);
              return (await checkPermission("wireless_lan_printing")) === "granted";
            }
          }
          return false;
        }
        if (detectElectron()) {
          const ipc = getIpcRenderer();
          if (ipc) {
            const res = await ipc.invoke("request-desktop-hardware-permission", {
              type: "wireless_lan_printing",
            });
            return Boolean(res?.granted);
          }
          return true;
        }
        if (isIos) {
          return true;
        }
        return typeof window !== "undefined" && window.isSecureContext;
      }

      case "ble_scanner": {
        const { isAndroid } = getPlatformInfo();
        if (isNative && isAndroid) {
          const nativeBg = getNativeBackgroundNotificationsPlugin();
          if (nativeBg?.requestRuntimeHardwarePermission) {
            const res = await nativeBg.requestRuntimeHardwarePermission({ permission: "bluetooth" });
            if (res?.granted) return true;
            if (res?.requested) {
              await waitForAppForegroundReturn(12000);
              return (await checkPermission("ble_scanner")) === "granted";
            }
          }
          return false;
        }
        if (detectElectron()) {
          const ipc = getIpcRenderer();
          if (ipc) {
            const res = await ipc.invoke("request-desktop-hardware-permission", {
              type: "ble_scanner",
            });
            return Boolean(res?.granted);
          }
          return true;
        }
        if (isBleScannerSupported()) {
          const res = await connectDirectBleScanner();
          return Boolean(res.success);
        }
        return false;
      }

      case "usb_hid_scanner": {
        const { isAndroid } = getPlatformInfo();
        if (isNative && isAndroid) {
          const nativeBg = getNativeBackgroundNotificationsPlugin();
          if (nativeBg?.requestRuntimeHardwarePermission) {
            const res = await nativeBg.requestRuntimeHardwarePermission({ permission: "usb" });
            return Boolean(res?.granted);
          }
          return true;
        }
        if (detectElectron()) {
          const ipc = getIpcRenderer();
          if (ipc) {
            const res = await ipc.invoke("request-desktop-hardware-permission", {
              type: "usb_hid_scanner",
            });
            return Boolean(res?.granted);
          }
          return true;
        }
        if (isWebHidSupported()) {
          const res = await connectDirectHidScanner();
          return Boolean(res.success);
        }
        return false;
      }

      case "serial_com": {
        const { isAndroid } = getPlatformInfo();
        if (isNative && isAndroid) {
          const nativeBg = getNativeBackgroundNotificationsPlugin();
          if (nativeBg?.requestRuntimeHardwarePermission) {
            const res = await nativeBg.requestRuntimeHardwarePermission({ permission: "usb" });
            return Boolean(res?.granted);
          }
          return true;
        }
        if (detectElectron()) {
          const ipc = getIpcRenderer();
          if (ipc) {
            const res = await ipc.invoke("request-desktop-hardware-permission", {
              type: "serial_com",
            });
            return Boolean(res?.granted);
          }
          return true;
        }
        if (isWebSerialSupported()) {
          const currentSettings = loadSettings();
          const res = await connectDirectSerialScanner(currentSettings?.barcodeScannerBaudRate || 9600);
          return Boolean(res.success);
        }
        return false;
      }

      case "contacts": {
        const { isAndroid, isIos } = getPlatformInfo();
        if (isNative && isAndroid) {
          const nativeBg = getNativeBackgroundNotificationsPlugin();
          if (nativeBg?.requestRuntimeHardwarePermission) {
            const res = await nativeBg.requestRuntimeHardwarePermission({ permission: "contacts" });
            if (res?.granted) return true;
            if (res?.requested) {
              await waitForAppForegroundReturn(15000);
              return (await checkPermission("contacts")) === "granted";
            }
          }
        }
        if (isNative && isIos) {
          const iosBridge = getNativeIosBridgePlugin();
          if (iosBridge?.requestRuntimePermission) {
            try {
              const res = await iosBridge.requestRuntimePermission({ permission: "contacts" });
              return Boolean(res?.granted);
            } catch {}
          }
        }
        if (typeof navigator !== "undefined" && "contacts" in navigator) {
          return true;
        }
        return false;
      }

      case "call_log": {
        const { isAndroid } = getPlatformInfo();
        if (isNative && isAndroid) {
          const nativeBg = getNativeBackgroundNotificationsPlugin();
          if (nativeBg?.requestRuntimeHardwarePermission) {
            const res = await nativeBg.requestRuntimeHardwarePermission({ permission: "call_log" });
            if (res?.granted) return true;
            if (res?.requested) {
              await waitForAppForegroundReturn(15000);
              return (await checkPermission("call_log")) === "granted";
            }
          }
        }
        return false;
      }

      default:
        return true;
    }
  } catch (error) {
    console.warn(`Error requesting permission ${type}:`, error);
    return false;
  }
};

/**
 * Master catalog of permissions categorized by platform (Android, Windows, Web, iPhone)
 */
export const getPlatformPermissionsCatalog = (): PermissionItem[] => {
  return [
    // ==========================================
    // 1. ANDROID (أندرويد)
    // ==========================================
    {
      id: "android_notifications",
      platform: "android",
      platformBadge: "أندرويد Android",
      title: "إذن الإشعارات الخارجية الفورية (POST_NOTIFICATIONS)",
      description:
        "ضروري في أندرويد 13 فما فوق لعرض إشعارات الطلبات والملاحظات ونواقص المخزون الخارجية بشعار أندرو وأزرار التفاعل المباشرة حتى عند إغلاق التطبيق.",
      guideAction: "اضغط لمنح الإذن فوراً أو فعّله من إعدادات التطبيق في أندرويد",
      iconName: "Bell",
      status: "prompt",
      isEssential: true,
    },
    {
      id: "android_alarms",
      platform: "android",
      platformBadge: "أندرويد Android",
      title: "جدولة التنبيهات الدقيقة بالخلفية (SCHEDULE_EXACT_ALARM)",
      description:
        "يسمح لنظام أندرويد بإيقاظ التطبيق في توقيت بدء التنبيهات اليومي وتكرار الإشعارات كل X ساعة حسب إعدادات التنبيهات الداخلية حتى بعد الإغلاق التام أو إعادة تشغيل الهاتف.",
      guideAction: "اسمح بالتنبيهات والتذكيرات الدقيقة (Alarms & reminders) في أندرويد 12+",
      iconName: "Clock",
      status: "granted",
      isEssential: true,
    },
    {
      id: "android_battery",
      platform: "android",
      platformBadge: "أندرويد Android",
      title: "استثناء توفير الطاقة بالخلفية (Battery Optimization)",
      description:
        "يمنع نظام أندرويد من إيقاف مؤقتات الإشعارات الخارجية المتكررة أو المزامنة السحابية عند قفل الشاشة أو وضع السكون العميق.",
      guideAction: "اختر (غير مقيد / Unrestricted) في إعدادات بطارية التطبيق",
      iconName: "BatteryCharging",
      status: "granted",
      isEssential: true,
    },
    {
      id: "android_home_shortcut",
      platform: "android",
      platformBadge: "أندرويد Android",
      title: "الأيقونة الرئيسية والألوان والشاشة الافتتاحية وشاشة التطبيقات الأخيرة (Dynamic Launcher Icon)",
      description:
        "يسمح بتبديل الأيقونة الرئيسية للتطبيق تلقائياً بلون الخلفية والماسك المحددين من تبويبة المظهر، وتحديث ألوان الشاشة الافتتاحية وشاشة التطبيقات الأخيرة (Recents) والويدجت والإشعارات الخارجية دون إنشاء اختصارات مكررة.",
      guideAction: "اضغط لاعتماد الأيقونة والألوان وتحديث الشاشة الافتتاحية والتطبيقات الأخيرة فوراً",
      iconName: "Sparkles",
      status: "granted",
      isEssential: true,
    },

    // ==========================================
    // 2. WINDOWS (ويندوز) - مطابقة لصلاحيات أندرويد + الطابعات والباركود السلكي
    // ==========================================
    {
      id: "windows_notifications",
      platform: "windows",
      platformBadge: "ويندوز Windows",
      title: "إشعارات مركز إجراءات ويندوز (Toast Notifications)",
      description:
        "إرسال تنبيهات سطح المكتب الخارجية بالشعار المرفق من تبويبة المظهر في الزاوية السفلية مع أزرار الإجراء السريع ودعم وضع الصمت أو الصوت.",
      guideAction: "تأكد من تفعيل إشعارات ويندوز من إعدادات النظام > الإشعارات",
      iconName: "Laptop",
      status: "prompt",
      isEssential: true,
    },
    {
      id: "windows_alarms_resume",
      platform: "windows",
      platformBadge: "ويندوز Windows",
      title: "جدولة التنبيهات الدقيقة واستعادتها بعد السكون (Exact Alarms & Resume)",
      description:
        "حفظ مواعيد الإشعارات والتكرار الساعي على القرص وإطلاقها في توقيتها الدقيق أو استعادة التنبيهات الفائتة فور إيقاظ الكمبيوتر أو فتح القفل.",
      guideAction: "يضمن استمرارية منبهات التسليم والمخزون والملاحظات مثل أندرويد",
      iconName: "Clock",
      status: "granted",
      isEssential: true,
    },
    {
      id: "windows_desktop_icon",
      platform: "windows",
      platformBadge: "ويندوز Windows",
      title: "الأيقونة الرئيسية وشريط المهام وDock ولون الشاشة الافتتاحية (Desktop Icon / Taskbar / Dock)",
      description:
        "يسمح بتوليد أيقونة متعددة الدقات (ICO) وتحديث الأيقونة الرئيسية للتطبيق وشريط المهام وصينية النظام وDock (في macOS) وتحديث جميع الاختصارات الموجودة في سطح المكتب وقائمة ابدأ وشريط المهام ولون خلفية النافذة الافتتاحية دون إنشاء اختصار جديد.",
      guideAction: "اضغط لتطبيق ألوان الشعار والماسك والشاشة الافتتاحية وتحديث ذاكرة أيقونات النظام",
      iconName: "Sparkles",
      status: "granted",
      isEssential: true,
    },
    {
      id: "windows_background",
      platform: "windows",
      platformBadge: "ويندوز Windows",
      title: "العمل بالخلفية في صينية النظام ومنع الإيقاف (System Tray Background)",
      description:
        "يُبقي محرك فحص التنبيهات والمزامنة السحابية الصامتة نشطاً في صينية النظام بجوار الساعة حتى عند إغلاق النافذة (X).",
      guideAction: "يظل التطبيق نشطاً بالخلفية لإرسال التنبيهات والمزامنة دائماً",
      iconName: "Layers",
      status: "granted",
      isEssential: true,
    },
    {
      id: "windows_autostart",
      platform: "windows",
      platformBadge: "ويندوز Windows",
      title: "بدء التشغيل التلقائي بالخلفية مع ويندوز (Auto-start)",
      description:
        "تشغيل التطبيق تلقائياً بصمت في الخلفية فور تشغيل الكمبيوتر لضمان إرسال التنبيهات اليومية ومواعيد التسليم دون فتح النافذة يدوياً.",
      guideAction: "يعمل التطبيق بصمت في شريط المهام فور بدء تشغيل Windows",
      iconName: "Power",
      status: "granted",
      isEssential: true,
    },
    {
      id: "windows_printers",
      platform: "windows",
      platformBadge: "ويندوز Windows",
      title: "صلاحيات الطباعة المباشرة والصامتة للطابعات السلكية (USB / COM / LPT / LAN)",
      description:
        "الكشف والاتصال المباشر بالطابعات السلكية وطابعات الفواتير وملصقات الباركود الحرارية المثبتة في ويندوز أو عبر منافذ USB وCOM والشبكة بدون نافذة معاينة (Silent Printing).",
      guideAction: "اضغط للتحقق من الطابعات السلكية المثبتة وتمكين الطباعة الفورية",
      iconName: "Printer",
      status: "granted",
      isEssential: true,
    },
    {
      id: "windows_barcode_scanners",
      platform: "windows",
      platformBadge: "ويندوز Windows",
      title: "صلاحيات أجهزة مسح الباركود السلكية (USB / HID / Serial / Keyboard-Wedge)",
      description:
        "تمكين قراءة أجهزة مسح الباركود والليزر السلكية الموصلة بـ USB أو COM عبر WebHID وWebSerial ومدخلات لوحة المفاتيح السريعة واختصار المسح العالمي Ctrl+Shift+B.",
      guideAction: "اضغط لتفعيل منافذ HID/USB/COM لقارئات الباركود السلكية",
      iconName: "ScanBarcode",
      status: "granted",
      isEssential: true,
    },
    {
      id: "windows_wakelock",
      platform: "windows",
      platformBadge: "ويندوز Windows",
      title: "منع وضع السكون وإبقاء الشاشة نشطة (Power Save Blocker / Wake Lock)",
      description:
        "يمنع دخول الكمبيوتر في وضع النوم أثناء أخذ المقاسات أو تنفيذ المزامنة السحابية وعمليات الطباعة المتتالية.",
      guideAction: "اضغط لتفعيل منع السكون وحماية استقرار الجلسة على ويندوز",
      iconName: "Sun",
      status: "granted",
      isEssential: true,
    },

    // ==========================================
    // 3. WEB & PWA (الويب والمتصفحات)
    // ==========================================
    {
      id: "web_notifications",
      platform: "web",
      platformBadge: "الويب Web & PWA",
      title: "إشعارات المتصفح وتطبيقات الويب (HTML5 Web Notifications)",
      description:
        "تمكين المتصفح وعامل الخدمة من عرض الإشعارات الخارجية الفورية بالشعار المرفق من تبويبة المظهر وأزرار التحكم وفق إعدادات التنبيهات الداخلية.",
      guideAction: "اضغط على (منح الإذن) ثم اختر (سماح / Allow) في نافذة المتصفح",
      iconName: "Globe",
      status: "prompt",
      isEssential: true,
    },
    {
      id: "web_custom_app_icon",
      platform: "web",
      platformBadge: "الويب Web & PWA",
      title: "أيقونة التثبيت ولون الماسك والشاشة الافتتاحية (Dynamic PWA Manifest)",
      description:
        "يسمح لعامل الخدمة (Service Worker) بتقديم الشعار المرفق ولون خلفيته ولون الماسك ولون خلفية الشاشة الافتتاحية ديناميكياً عند تثبيت التطبيق على الهاتف أو الكمبيوتر وعرضه جوار الإشعارات.",
      guideAction: "اضغط لتحديث ملف التثبيت (PWA) والأيقونة والشاشة الافتتاحية عبر Service Worker",
      iconName: "Sparkles",
      status: "prompt",
      isEssential: true,
    },
    {
      id: "web_periodic_notifications",
      platform: "web",
      platformBadge: "الويب Web & PWA",
      title: "فحص وإرسال الإشعارات بالخلفية عند الإغلاق (Periodic Background Notifications)",
      description:
        "تفعيل عامل الخدمة (Service Worker) لقراءة إعدادات التنبيهات الداخلية من IndexedDB وفحص مواعيد التسليم والملاحظات ونواقص المخزون وإطلاق الإشعارات الخارجية حتى بعد إغلاق التطبيق.",
      guideAction: "ثبّت التطبيق كـ PWA واسمح بالإشعارات والمزامنة الدورية في المتصفح",
      iconName: "Bell",
      status: "prompt",
      isEssential: true,
    },
    {
      id: "persistent_storage",
      platform: "web",
      platformBadge: "الويب Web & PWA",
      title: "التخزين الدائم للبيانات وإعدادات التنبيه (Storage Persist)",
      description:
        "يمنع المتصفح من مسح قاعدة البيانات المحلية أو إعدادات التنبيهات الداخلية وسجل آخر إشعار عند تنظيف الذاكرة.",
      guideAction: "طلب تثبيت مساحة التخزين الدائمة من المتصفح بنقرة واحدة",
      iconName: "HardDrive",
      status: "prompt",
      isEssential: true,
    },
    {
      id: "cloud_sync",
      platform: "all",
      platformBadge: "كافة الأجهزة",
      title: "المزامنة السحابية الدائمة والتشغيل بالخلفية عند الإغلاق (Cloud Sync & Resume)",
      description:
        "تمكين الاتصال الدائم بـ Google Drive، الجدولة الذكية الصامتة عند إغلاق التطبيق تماماً، تأجيل المزامنة تلقائياً عند انقطاع الإنترنت واستئنافها فور العودة، وإظهار شريط تقدم المزامنة العصري في جميع البيئات.",
      guideAction: "اضغط لمنح كافة أذونات المزامنة السحابية والإشعارات والعمل بالخلفية لنظامك",
      iconName: "RefreshCw",
      status: "prompt",
      isEssential: true,
    },
    {
      id: "wakelock",
      platform: "web",
      platformBadge: "الويب Web & PWA",
      title: "إبقاء الشاشة مضاءة أثناء أخذ المقاسات (Screen Wake Lock)",
      description:
        "منع إطفاء أو إقفال شاشة الهاتف أو التابلت تلقائياً أثناء انشغال الخياط بأخذ مقاسات العميل أو إدخال البيانات بالمشغل.",
      guideAction: "يمنع شاشة الجهاز من الدخول في وضع الإطفاء أثناء العمل",
      iconName: "Sun",
      status: "prompt",
      isEssential: false,
    },

    // ==========================================
    // 4. iPHONE & iOS (آيفون وآيباد) - مطابقة لصلاحيات أندرويد
    // ==========================================
    {
      id: "ios_pwa_install",
      platform: "ios",
      platformBadge: "آيفون iPhone & iOS",
      title: "إضافة التطبيق للشاشة الرئيسية (Add to Home Screen)",
      description:
        "شرط أساسي في نظام iOS (من إصدار 16.4 فما فوق) لتفعيل الإشعارات الخارجية وتكرار التنبيهات في سفاري على الآيفون.",
      guideAction:
        "في متصفح Safari، اضغط على زر المشاركة (Share ⎋) ثم اختر (إضافة إلى الصفحة الرئيسية Add to Home Screen)",
      iconName: "Apple",
      status: "prompt",
      isEssential: true,
    },
    {
      id: "ios_home_icon",
      platform: "ios",
      platformBadge: "آيفون iPhone & iOS",
      title: "الأيقونات البديلة للآيفون وألوان الشاشة الافتتاحية وشريط الحالة (Alternate App Icons / Apple Touch)",
      description:
        "يسمح بتبديل الأيقونة الرئيسية لتطبيق الآيفون المثبت عبر حزمة الأيقونات البديلة (17 لون وماسك) وتحديث لون الشاشة الافتتاحية وشريط الحالة وتجهيز أيقونة Safari Add to Home Screen والإشعارات الخارجية.",
      guideAction:
        "اضغط لتطبيق الألوان والأيقونة البديلة على الآيفون وتحديث الشاشة الافتتاحية وشريط الحالة",
      iconName: "Sparkles",
      status: "prompt",
      isEssential: true,
    },
    {
      id: "ios_notifications",
      platform: "ios",
      platformBadge: "آيفون iPhone & iOS",
      title: "تنبيهات وإشعارات نظام آبل (iOS Web Push / UNUserNotificationCenter)",
      description:
        "استقبال إشعارات مواعيد تسليم الطلبات والملاحظات ونواقص المخزون وفق إعدادات التنبيهات الداخلية على شاشة قفل الآيفون حتى عند إغلاق التطبيق.",
      guideAction:
        "بعد إضافة التطبيق للشاشة الرئيسية (أو في تطبيق Xcode)، اضغط على تمكين الإشعارات",
      iconName: "Bell",
      status: "prompt",
      isEssential: true,
    },
    {
      id: "ios_background_sync",
      platform: "ios",
      platformBadge: "آيفون iPhone & iOS",
      title: "التشغيل والمزامنة بالخلفية (iOS Background Modes)",
      description:
        "تمكين تحديث التطبيق بالخلفية (Background App Refresh / UIBackgroundModes: fetch, processing, remote-notification) لمزامنة البيانات وجدولة الإشعارات عند إغلاق التطبيق.",
      guideAction:
        "ثبّت التطبيق على الشاشة الرئيسية وفعّل (تحديث التطبيقات بالخلفية) في إعدادات الآيفون",
      iconName: "RefreshCw",
      status: "prompt",
      isEssential: true,
    },
    {
      id: "ios_printers_scanners",
      platform: "ios",
      platformBadge: "آيفون iPhone & iOS",
      title: "طابعات الشبكة وملحقات الطباعة والباركود السلكية (AirPrint / Local Network / MFi)",
      description:
        "صلاحيات الشبكة المحلية NSLocalNetwork وBonjour والملحقات الخارجية Lightning/USB-C لربط طابعات الفواتير السلكية والشبكية وقارئات الباركود في آيفون وآيباد.",
      guideAction:
        "تأكد من السماح بوصول الشبكة المحلية في إعدادات الآيفون وتوصيل الطابعة أو قارئ الباركود",
      iconName: "Printer",
      status: "prompt",
      isEssential: false,
    },
    {
      id: "ios_wakelock",
      platform: "ios",
      platformBadge: "آيفون iPhone & iOS",
      title: "إبقاء شاشة الآيفون مضاءة أثناء العمل (Screen Wake Lock / Idle Timer)",
      description:
        "منع إطفاء شاشة الآيفون أو الآيباد تلقائياً أثناء تسجيل المقاسات والفواتير والمزامنة السحابية.",
      guideAction:
        "اضغط لتفعيل Screen Wake Lock على iOS 16.4+ أثناء جلسة العمل",
      iconName: "Sun",
      status: "prompt",
      isEssential: false,
    },

    // ==========================================
    // 5. HARDWARE & MEDIA (صلاحيات الكاميرا والعتاد لكافة الأنظمة)
    // ==========================================
    {
      id: "camera",
      platform: "all",
      platformBadge: "كافة الأجهزة",
      title: "الكاميرا ومسح الباركود والـ QR",
      description:
        "لمسح باركود أقمشة المخزن، قراءة كود كروت التفصيل، وتصوير تصميمات الملابس ورفعها مباشرة للطلب.",
      guideAction: "السماح بالوصول للكاميرا الخلفية لمسح الأكواد والتقاط الصور",
      iconName: "Camera",
      status: "prompt",
      isEssential: true,
    },
    {
      id: "media_photos",
      platform: "all",
      platformBadge: "كافة الأجهزة",
      title: "معرض الصور والشعار والوسائط (READ_MEDIA_IMAGES / Photos)",
      description:
        "لرفع شعار المحل من المعرض في تبويبة المظهر، وإرفاق صور الموديلات والأقمشة مع الطلبات ودعم الاختيار الجزئي للصور في أندرويد 14/15.",
      guideAction: "السماح بالوصول إلى الصور لاختيار الشعار وتصاميم العملاء",
      iconName: "Image",
      status: "prompt",
      isEssential: true,
    },
    {
      id: "microphone",
      platform: "all",
      platformBadge: "كافة الأجهزة",
      title: "الميكروفون والملاحظات الصوتية والإملاء (RECORD_AUDIO / Speech)",
      description:
        "لتسجيل الملاحظات الصوتية السريعة والإملاء الصوتي مع طلب العميل أو تفاصيل التعديل على البروفة بدلاً من الكتابة اليدوية.",
      guideAction: "السماح بالوصول للميكروفون لتسجيل الصوت والتحويل لنص",
      iconName: "Mic",
      status: "prompt",
      isEssential: false,
    },
    {
      id: "usb",
      platform: "all",
      platformBadge: "كافة الأجهزة",
      title: "الطباعة المباشرة عبر USB وقارئات الباركود السلكية (USB / Serial / HID / OTG)",
      description:
        "للاتصال المباشر بالطابعات الحرارية السلكية وأجهزة مسح الباركود السلكية (USB / COM / HID) على ويندوز وأندرويد (USB OTG) ومتصفحات الويب والآيفون.",
      guideAction: "اسمح بإذن USB / Serial / HID عند توصيل الطابعة السلكية أو قارئ الباركود السلكي",
      iconName: "Usb",
      status: "prompt",
      isEssential: true,
    },
    {
      id: "bluetooth",
      platform: "all",
      platformBadge: "كافة الأجهزة",
      title: "البلوتوث والطابعات الحرارية القريبة (BLUETOOTH_CONNECT / SCAN)",
      description:
        "للبحث عن طابعات الفواتير وملصقات الباركود الحرارية بالبلوتوث والربط التلقائي بها على أندرويد 12+ وويندوز والويب وآيفون.",
      guideAction: "اسمح بصلاحية الأجهزة القريبة للاتصال التلقائي بالطابعة الحرارية",
      iconName: "Bluetooth",
      status: "prompt",
      isEssential: false,
    },
    {
      id: "wireless_lan_printing",
      platform: "all",
      platformBadge: "كافة الأجهزة",
      title: "الطباعة اللاسلكية عبر الشبكة (Wi-Fi / LAN / AirPrint / Mopria)",
      description:
        "لاكتشاف والاتصال بطابعات المستندات وطابعات الفواتير والباركود المتصلة بشبكة الواي فاي المحلية عبر RAW TCP 9100 أو AirPrint وMopria.",
      guideAction: "امنح إذن أجهزة الواي فاي القريبة في أندرويد 13+ أو الشبكة المحلية في الآيفون وويندوز",
      iconName: "Wifi",
      status: "prompt",
      isEssential: false,
    },
    {
      id: "usb_hid_scanner",
      platform: "all",
      platformBadge: "كافة الأجهزة",
      title: "قارئات الباركود السلكية واللاسلكية 2.4GHz (WebHID / USB OTG)",
      description:
        "لربط ماسحات الباركود السلكية وماسحات دونجل 2.4GHz اللاسلكية مباشرة لقراءة الأكواد بالخلفية حتى مع الكتابة العربية.",
      guideAction: "اختر قارئ الباركود من قائمة HID أو وصّل الماسح السلكي بـ USB",
      iconName: "ScanBarcode",
      status: "prompt",
      isEssential: false,
    },
    {
      id: "serial_com",
      platform: "all",
      platformBadge: "كافة الأجهزة",
      title: "المنافذ التسلسلية للطابعات والماسحات (RS232 / COM / WebSerial)",
      description:
        "للتواصل المباشر مع طابعات الفواتير والملصقات وماسحات الباركود التسلسلية عبر منفذ COM بالسرعة المحددة (Baud Rate).",
      guideAction: "امنح إذن المنفذ التسلسلي COM واختر سرعة الاتصال المطابقة للجهاز",
      iconName: "Cable",
      status: "prompt",
      isEssential: false,
    },
    {
      id: "ble_scanner",
      platform: "all",
      platformBadge: "كافة الأجهزة",
      title: "ماسحات الباركود اللاسلكية عبر البلوتوث (BLE GATT)",
      description:
        "لربط أجهزة مسح الباركود اللاسلكية التي تعمل ببروتوكول Bluetooth Low Energy مباشرة دون الحاجة لمحاكاة لوحة المفاتيح.",
      guideAction: "اقترن بماسح الباركود اللاسلكي عبر البلوتوث لتفعيل القراءة المباشرة",
      iconName: "Radio",
      status: "prompt",
      isEssential: false,
    },
    {
      id: "clipboard",
      platform: "all",
      platformBadge: "كافة الأجهزة",
      title: "صلاحية الحافظة (Clipboard Read & Write)",
      description:
        "لنسخ بيانات الفواتير ورسائل الواتساب تلقائياً وقراءة رمز الربط السحابي المباشر من الحافظة على كافة الأنظمة.",
      guideAction: "اسمح بالوصول للحافظة عند اللصق التلقائي أو نسخ الفواتير",
      iconName: "Clipboard",
      status: "granted",
      isEssential: false,
    },
    {
      id: "storage",
      platform: "all",
      platformBadge: "كافة الأجهزة",
      title: "التخزين المحلي وحفظ ومشاركة الملفات (Files & Backups)",
      description:
        "لحفظ الفواتير بصيغة PDF والنسخ الاحتياطية JSON وتصدير تقارير Excel والصور ومشاركتها عبر واتساب والتطبيقات على كافة المنصات.",
      guideAction: "تُفعّل تلقائياً لحفظ وتصدير الفواتير والنسخ الاحتياطية",
      iconName: "HardDrive",
      status: "granted",
      isEssential: true,
    },
    {
      id: "biometric_face",
      platform: "all",
      platformBadge: "كافة الأجهزة",
      title: "بصمة الوجه (Face ID / Windows Hello Face / Face Recognition)",
      description:
        "فك قفل شاشة التطبيق وقفل الإعدادات الحساسة بالتعرف على الوجه في آيفون وأندرويد وويندوز هيلو.",
      guideAction: "تأمين الدخول السريع عبر ميزة التحقق البيومتري بالوجه",
      iconName: "ScanFace",
      status: "prompt",
      isEssential: true,
    },
    {
      id: "biometric_fingerprint",
      platform: "all",
      platformBadge: "كافة الأجهزة",
      title: "بصمة الإصبع (Fingerprint / Touch ID / Windows Hello)",
      description:
        "تسجيل الدخول الآمن وتأكيد العمليات المالية الحساسة عبر قارئ بصمات الأصابع بالهاتف أو اللابتوب.",
      guideAction: "التحقق المباشر من هوية الخياط عبر مستشعر البصمة",
      iconName: "Fingerprint",
      status: "prompt",
      isEssential: true,
    },
    {
      id: "contacts",
      platform: "all",
      platformBadge: "كافة الأجهزة",
      title: "جهات الاتصال وسجل الهاتف (READ_CONTACTS / Contacts Picker)",
      description:
        "لجلب أرقام العملاء من سجل الهاتف مباشرة عند إرسال صور معرض الأعمال عبر واتساب أو عند اختيار جهة اتصال.",
      guideAction: "اسمح بالوصول لجهات الاتصال أو استورد ملف جهات اتصال (.vcf)",
      iconName: "Users",
      status: "prompt",
      isEssential: false,
    },
    {
      id: "call_log",
      platform: "android",
      platformBadge: "أندرويد Android",
      title: "سجل المكالمات (READ_CALL_LOG)",
      description:
        "لعرض أحدث المكالمات الواردة والصادرة في نافذة إرسال صور معرض الأعمال لإرسال الصور بسرعة عبر واتساب.",
      guideAction: "اسمح بالوصول لسجل المكالمات في أندرويد لاختيار المتصلين بلمسة واحدة",
      iconName: "PhoneCall",
      status: "prompt",
      isEssential: false,
    },
  ];
};

/**
 * Retrieve permissions filtered by platform target
 */
export const getAllPermissionsList = async (
  platformFilter: PlatformTarget = "all"
): Promise<PermissionItem[]> => {
  const catalog = getPlatformPermissionsCatalog();
  const filtered =
    platformFilter === "all"
      ? catalog
      : catalog.filter(
          (item) => item.platform === platformFilter || item.platform === "all"
        );

  const results: PermissionItem[] = [];
  for (const item of filtered) {
    const status = await checkPermission(item.id);
    results.push({
      ...item,
      status,
    });
  }

  return results;
};

const delayMs = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const waitForAppForegroundReturn = (maxWaitMs = 15000): Promise<void> => {
  if (typeof document === "undefined" || typeof window === "undefined") {
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    let settled = false;
    let sawLeave = false;

    const cleanup = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      clearTimeout(minTimer);
      document.removeEventListener("visibilitychange", onVisibleOrFocus);
      window.removeEventListener("focus", onVisibleOrFocus);
      window.removeEventListener("blur", onLeave);
      resolve();
    };

    const onLeave = () => {
      sawLeave = true;
    };

    const onVisibleOrFocus = () => {
      if (document.visibilityState === "hidden") {
        sawLeave = true;
        return;
      }
      if (sawLeave && document.visibilityState === "visible") {
        setTimeout(cleanup, 250);
      }
    };

    // Wait briefly in case Android Settings intent switches activity immediately
    const minTimer = setTimeout(() => {
      if (!sawLeave && document.visibilityState === "visible") {
        cleanup();
      }
    }, 1100);

    const timer = setTimeout(cleanup, maxWaitMs);
    document.addEventListener("visibilitychange", onVisibleOrFocus);
    window.addEventListener("focus", onVisibleOrFocus);
    window.addEventListener("blur", onLeave);
  });
};

export const SEQUENTIAL_PERMISSIONS_COMPLETED_KEY =
  "andrew_sequential_perms_completed_v1";

/**
 * Returns the ordered, deduplicated list of permissions for the current platform
 * (Android, iPhone/iOS, Web/PWA, or Windows) to be requested one by one.
 */
export const getSequentialInstallPermissionQueue = async (options?: {
  includeAlreadyGranted?: boolean;
  includeHardwarePickers?: boolean;
}): Promise<PermissionItem[]> => {
  const { isNative, isAndroid, isIos, isElectron } = getPlatformInfo();
  const currentList = await getAllPermissionsList(
    isAndroid ? "android" : isIos ? "ios" : isElectron ? "windows" : "web"
  );

  // Ordered priority sequence for sequential onboarding
  const preferredOrder: PermissionType[] = isAndroid
    ? [
        isNative ? "android_notifications" : "web_notifications",
        "camera",
        "microphone",
        "media_photos",
        "storage",
        "persistent_storage",
        ...(isNative
          ? ([
              "bluetooth",
              "android_alarms",
              "android_battery",
              "cloud_sync",
              "usb",
              "android_home_shortcut",
            ] as PermissionType[])
          : ([
              "web_periodic_notifications",
              "cloud_sync",
              "web_custom_app_icon",
            ] as PermissionType[])),
        "clipboard",
        "wakelock",
      ]
    : isIos
    ? [
        "ios_notifications",
        "camera",
        "microphone",
        ...(isNative ? (["media_photos", "storage"] as PermissionType[]) : []),
        "persistent_storage",
        "clipboard",
        "ios_wakelock",
        "ios_background_sync",
        "cloud_sync",
        "ios_home_icon",
        "ios_printers_scanners",
      ]
    : isElectron
    ? [
        "windows_notifications",
        "camera",
        "microphone",
        "windows_printers",
        "windows_barcode_scanners",
        "windows_alarms_resume",
        "windows_background",
        "cloud_sync",
        "windows_autostart",
        "windows_desktop_icon",
        "windows_wakelock",
        "clipboard",
        "storage",
      ]
    : [
        "web_notifications",
        "camera",
        "microphone",
        "persistent_storage",
        "clipboard",
        "wakelock",
        "web_periodic_notifications",
        "cloud_sync",
        "web_custom_app_icon",
        ...(options?.includeHardwarePickers
          ? (["bluetooth", "usb"] as PermissionType[])
          : []),
      ];

  const byId = new Map<PermissionType, PermissionItem>();
  for (const item of currentList) {
    byId.set(item.id, item);
  }

  const ordered: PermissionItem[] = [];
  for (const id of preferredOrder) {
    const item = byId.get(id);
    if (!item) continue;
    if (item.status === "unsupported") continue;
    if (!options?.includeAlreadyGranted && item.status === "granted") continue;
    ordered.push(item);
  }

  return ordered;
};

export interface SequentialFlowCallbacks {
  items?: PermissionItem[];
  startIndex?: number;
  signal?: AbortSignal;
  onStepStart?: (info: {
    index: number;
    total: number;
    item: PermissionItem;
  }) => void;
  onStepResult?: (info: {
    index: number;
    total: number;
    item: PermissionItem;
    granted: boolean;
    status: PermissionStatusValue;
  }) => void;
}

/**
 * Requests permissions strictly ONE BY ONE sequentially so Android, iOS, and Web
 * system dialogs never collide or cancel each other.
 */
export const requestSequentialPermissionsFlow = async (
  callbacks?: SequentialFlowCallbacks
): Promise<{
  total: number;
  completedCount: number;
  grantedCount: number;
  pausedAtIndex: number | null;
}> => {
  const queue =
    callbacks?.items && callbacks.items.length > 0
      ? callbacks.items
      : await getSequentialInstallPermissionQueue();

  const startIdx = Math.max(0, callbacks?.startIndex || 0);
  const { isNative, isElectron } = getPlatformInfo();
  let grantedCount = 0;
  let completedCount = 0;

  for (let i = startIdx; i < queue.length; i++) {
    if (callbacks?.signal?.aborted) {
      return {
        total: queue.length,
        completedCount,
        grantedCount,
        pausedAtIndex: i,
      };
    }

    const item = queue[i];
    callbacks?.onStepStart?.({ index: i, total: queue.length, item });

    let granted = false;
    let promptErrorName = "";
    try {
      granted = await withTimeout(requestPermission(item.id), 20000);
    } catch (err: any) {
      promptErrorName = String(err?.name || "");
      granted = false;
    }

    const refreshedStatus = await checkPermission(item.id).catch(
      () => (granted ? "granted" : "prompt") as PermissionStatusValue
    );
    const effectiveGranted = granted || refreshedStatus === "granted";
    if (effectiveGranted) grantedCount++;
    completedCount++;

    callbacks?.onStepResult?.({
      index: i,
      total: queue.length,
      item,
      granted: effectiveGranted,
      status: refreshedStatus,
    });

    // On Web/iOS Safari/Android PWA, if an interactive browser dialog could not open because user activation
    // expired after an earlier popup (status remains "prompt" rather than "denied"), pause at
    // this exact step so a single tap grants it and continues the remaining permissions.
    const isInteractiveBrowserPrompt =
      item.id === "camera" ||
      item.id === "microphone" ||
      item.id === "clipboard" ||
      item.id === "web_notifications" ||
      item.id === "ios_notifications";
    if (
      !isNative &&
      !isElectron &&
      isInteractiveBrowserPrompt &&
      !effectiveGranted &&
      (promptErrorName === "NotAllowedError" ||
        promptErrorName === "TimeoutError" ||
        promptErrorName === "AbortError" ||
        refreshedStatus === "prompt")
    ) {
      return {
        total: queue.length,
        completedCount: Math.max(0, completedCount - 1),
        grantedCount,
        pausedAtIndex: i,
      };
    }

    if (i < queue.length - 1) {
      await delayMs(!isNative && !isElectron && isInteractiveBrowserPrompt ? 480 : 260);
    }
  }

  return {
    total: queue.length,
    completedCount,
    grantedCount,
    pausedAtIndex: null,
  };
};

/**
 * Request all essential permissions sequentially one after another
 */
export const requestAllEssentialPermissions = async (
  onProgress?: (info: {
    index: number;
    total: number;
    item: PermissionItem;
    phase: "start" | "done";
    granted?: boolean;
  }) => void
): Promise<{
  camera: boolean;
  notifications: boolean;
  microphone: boolean;
  storage: boolean;
  wakelock: boolean;
}> => {
  const queue = await getSequentialInstallPermissionQueue({
    includeAlreadyGranted: false,
    includeHardwarePickers: false,
  });

  const resultsMap = new Map<PermissionType, boolean>();

  await requestSequentialPermissionsFlow({
    items: queue,
    onStepStart: ({ index, total, item }) => {
      onProgress?.({ index, total, item, phase: "start" });
    },
    onStepResult: ({ index, total, item, granted }) => {
      resultsMap.set(item.id, granted);
      onProgress?.({ index, total, item, phase: "done", granted });
    },
  });

  return {
    camera:
      resultsMap.get("camera") ??
      ((await checkPermission("camera")) === "granted"),
    notifications:
      resultsMap.get("android_notifications") ??
      resultsMap.get("ios_notifications") ??
      resultsMap.get("web_notifications") ??
      resultsMap.get("windows_notifications") ??
      ((await checkPermission("notifications")) === "granted"),
    microphone:
      resultsMap.get("microphone") ??
      ((await checkPermission("microphone")) === "granted"),
    storage:
      resultsMap.get("storage") ??
      resultsMap.get("persistent_storage") ??
      true,
    wakelock:
      resultsMap.get("wakelock") ??
      resultsMap.get("ios_wakelock") ??
      resultsMap.get("windows_wakelock") ??
      true,
  };
};

/**
 * Generate a high-fidelity themed launcher / shortcut icon dynamically
 */
export const generateDynamicIcon = (
  logoUrl: string,
  isDarkMode: boolean
): Promise<string> => {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      const canvas = document.createElement("canvas");
      canvas.width = 192;
      canvas.height = 192;
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        resolve(logoUrl);
        return;
      }

      ctx.fillStyle = isDarkMode ? "#0f172a" : "#ffffff";
      ctx.beginPath();
      ctx.arc(96, 96, 96, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = isDarkMode
        ? "rgba(245, 158, 11, 0.4)"
        : "rgba(15, 23, 42, 0.15)";
      ctx.lineWidth = 8;
      ctx.stroke();

      const size = 110;
      const x = (192 - size) / 2;
      const y = (192 - size) / 2;

      ctx.save();
      ctx.beginPath();
      ctx.arc(96, 96, 85, 0, Math.PI * 2);
      ctx.clip();
      ctx.drawImage(img, x, y, size, size);
      ctx.restore();

      resolve(canvas.toDataURL("image/png"));
    };
    img.onerror = () => {
      resolve(logoUrl);
    };
    img.src = logoUrl;
  });
};

export interface PosHardwarePermissionEntry {
  id: PermissionType;
  label: string;
  status: PermissionStatusValue;
}

/**
 * Checks real-time POS, Inventory, Stocktaking, and Printer/Scanner permission readiness
 * across Android, Windows Electron, Web/PWA, and iOS.
 */
export const checkPosHardwarePermissionsSummary = async (): Promise<{
  platform: PlatformInfo;
  entries: PosHardwarePermissionEntry[];
  grantedCount: number;
  applicableCount: number;
}> => {
  const platform = getPlatformInfo();
  const printerPermId: PermissionType = platform.isWindows
    ? "windows_printers"
    : platform.isIos
      ? "ios_printers_scanners"
      : "usb";
  const scannerPermId: PermissionType = platform.isWindows
    ? "windows_barcode_scanners"
    : "camera";
  const notifPermId: PermissionType = platform.isNative
    ? platform.isAndroid
      ? "android_notifications"
      : "ios_notifications"
    : platform.isElectron
      ? "windows_notifications"
      : platform.isIos
        ? "ios_notifications"
        : "web_notifications";

  const wakeLockPerm: PosHardwarePermissionEntry | null = platform.isIos
    ? { id: "ios_wakelock", label: "إبقاء الشاشة نشطة للكاشير", status: "prompt" }
    : platform.isWindows
      ? { id: "windows_wakelock", label: "منع سكون الشاشة أثناء البيع", status: "prompt" }
      : { id: "wakelock", label: "إبقاء الشاشة نشطة للكاشير", status: "prompt" };

  const targets: Array<{ id: PermissionType; label: string }> = [
    { id: "camera", label: "كاميرا مسح الباركود" },
    { id: printerPermId, label: "الطابعات الحرارية وطابعات الملصقات" },
    ...(scannerPermId !== "camera"
      ? [{ id: scannerPermId, label: "قارئات الباركود السلكية (HID/USB)" }]
      : []),
    { id: "bluetooth", label: "طابعات البلوتوث القريبة" },
    { id: "storage", label: "حفظ الفواتير وتقارير CSV/PDF" },
    { id: notifPermId, label: "تنبيهات نواقص المخزون" },
    ...(wakeLockPerm ? [{ id: wakeLockPerm.id, label: wakeLockPerm.label }] : []),
  ];

  const entries = await Promise.all(
    targets.map(async (t) => ({
      id: t.id,
      label: t.label,
      status: await checkPermission(t.id).catch(
        () => "prompt" as PermissionStatusValue
      ),
    }))
  );

  const applicable = entries.filter((e) => e.status !== "unsupported");
  const grantedCount = applicable.filter((e) => e.status === "granted").length;

  return {
    platform,
    entries,
    grantedCount,
    applicableCount: applicable.length,
  };
};

/**
 * Checks real-time Gallery Studio permissions across Android, iOS, Windows/Electron, and Web/PWA.
 */
export const getGalleryPermissionsSummary = async (): Promise<{
  platform: PlatformInfo;
  entries: PosHardwarePermissionEntry[];
  grantedCount: number;
  applicableCount: number;
}> => {
  const platform = getPlatformInfo();
  const targets: Array<{ id: PermissionType; label: string }> = [
    { id: "camera", label: "الكاميرا وتصوير الأعمال" },
    { id: "media_photos", label: "معرض الصور والوسائط" },
    { id: "storage", label: "حفظ الصور والتصدير للجهاز" },
    { id: "clipboard", label: "نسخ الصور للمشاركة الفورية" },
    { id: "contacts", label: "جهات الاتصال لإرسال واتساب" },
    ...(platform.isNative && platform.isAndroid
      ? [{ id: "call_log" as PermissionType, label: "سجل المكالمات لواتساب" }]
      : []),
  ];

  const entries = await Promise.all(
    targets.map(async (t) => ({
      id: t.id,
      label: t.label,
      status: await checkPermission(t.id).catch(
        () => "prompt" as PermissionStatusValue
      ),
    }))
  );

  const applicable = entries.filter((e) => e.status !== "unsupported");
  const grantedCount = applicable.filter((e) => e.status === "granted").length;

  return {
    platform,
    entries,
    grantedCount,
    applicableCount: applicable.length,
  };
};

export interface PrintingEnvironmentSummary {
  platform: PlatformInfo;
  isSecureContext: boolean;
  inIframe: boolean;
  entries: PosHardwarePermissionEntry[];
  grantedCount: number;
  applicableCount: number;
}

/**
 * Checks live permissions & hardware readiness for wired/wireless receipt printers,
 * barcode label printers, A4/A5 document printers, and wired/wireless barcode scanners
 * across Web/PWA, Electron Windows, Android APK, and iOS Safari/PWA.
 */
export const getPrintingAndScannerEnvironmentSummary = async (): Promise<PrintingEnvironmentSummary> => {
  const platform = getPlatformInfo();
  const isSecureContext = typeof window !== "undefined" ? Boolean(window.isSecureContext) : true;
  let inIframe = false;
  try {
    inIframe = typeof window !== "undefined" && window.self !== window.top;
  } catch {
    inIframe = true;
  }

  const printerPermId: PermissionType = platform.isElectron
    ? "windows_printers"
    : platform.isIos
      ? "ios_printers_scanners"
      : "usb";

  const scannerPermId: PermissionType = platform.isElectron
    ? "windows_barcode_scanners"
    : "usb_hid_scanner";

  const targets: Array<{ id: PermissionType; label: string }> = [
    { id: printerPermId, label: "منافذ الطابعات السلكية (USB / OTG / System)" },
    { id: "bluetooth", label: "طابعات الفواتير والباركود بالبلوتوث" },
    { id: "wireless_lan_printing", label: "الطابعات اللاسلكية والشبكية (Wi-Fi / AirPrint / Mopria)" },
    { id: scannerPermId, label: "ماسحات الباركود السلكية و 2.4GHz (HID / USB)" },
    { id: "serial_com", label: "منافذ السيريال COM للطابعات والماسحات (RS232)" },
    { id: "ble_scanner", label: "ماسحات الباركود اللاسلكية (BLE GATT)" },
    { id: "camera", label: "كاميرا مسح الباركود المباشرة" },
    {
      id: platform.isElectron ? "windows_wakelock" : platform.isIos ? "ios_wakelock" : "wakelock",
      label: "إبقاء الشاشة نشطة أثناء الطباعة والمسح",
    },
  ];

  const entries = await Promise.all(
    targets.map(async (t) => ({
      id: t.id,
      label: t.label,
      status: await checkPermission(t.id).catch(
        () => "prompt" as PermissionStatusValue
      ),
    }))
  );

  const applicable = entries.filter((e) => e.status !== "unsupported");
  const grantedCount = applicable.filter((e) => e.status === "granted").length;

  return {
    platform,
    isSecureContext,
    inIframe,
    entries,
    grantedCount,
    applicableCount: applicable.length,
  };
};

