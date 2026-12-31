import { Capacitor, registerPlugin } from "@capacitor/core";
import { Browser } from "@capacitor/browser";
import { Clipboard } from "@capacitor/clipboard";

/**
 * Shared cross-platform runtime & encoding helpers.
 * Used across Web/PWA, Electron Desktop (Windows), and Capacitor (Android/iOS).
 */

export interface ElectronIpcRendererLike {
  invoke: (channel: string, ...args: unknown[]) => Promise<any>;
  send: (channel: string, ...args: unknown[]) => void;
  on?: (channel: string, listener: (...args: any[]) => void) => void;
  removeListener?: (channel: string, listener: (...args: any[]) => void) => void;
  removeAllListeners?: (channel: string) => void;
}

export interface DesktopBehavior {
  launchOnStartup: boolean;
  minimizeToTrayOnClose: boolean;
}

interface BackgroundNotificationsPlugin {
  configureBackgroundSync(options: {
    syncFrequency: string;
    wifiOnlySync: boolean;
    isConnected: boolean;
    showSyncProgressNotification?: boolean;
    lastAutoSync?: number;
    credentials?: Record<string, unknown>;
  }): Promise<{ scheduled: boolean }>;
  scheduleCloudSync(options: {
    snapshotJson?: string;
    wifiOnlySync?: boolean;
    clearPending?: boolean;
    forceSync?: boolean;
    markPending?: boolean;
  }): Promise<{ queued: boolean; cleared?: boolean; snapshotUpdated?: boolean }>;
  showSyncProgress(options: {
    progress: number;
    title: string;
    message: string;
    ongoing: boolean;
    isError?: boolean;
    isDeferred?: boolean;
  }): Promise<{ shown: boolean }>;
  triggerBackgroundSyncNow(options: {
    snapshotJson?: string;
    wifiOnlySync?: boolean;
    showProgress?: boolean;
  }): Promise<{ queued: boolean }>;
  consumeSyncedCloudSnapshot(): Promise<{
    hasSnapshot: boolean;
    snapshotJson?: string;
    syncedAt?: number;
  }>;
  clearBackgroundSync(): Promise<{ cleared: boolean }>;
  checkBackgroundPermissions?(): Promise<{
    batteryOptimizationIgnored: boolean;
    exactAlarmAllowed: boolean;
    notificationsGranted: boolean;
    networkAvailable?: boolean;
    wifiConnected?: boolean;
    periodicJobScheduled?: boolean;
  }>;
  requestNotificationPermissionNative?(options?: {
    promptOnly?: boolean;
  }): Promise<{
    granted: boolean;
    requested?: boolean;
    opened?: boolean;
  }>;
  requestBatteryOptimizationExemption?(): Promise<{
    granted: boolean;
    opened?: boolean;
  }>;
  requestExactAlarmPermission?(): Promise<{
    granted: boolean;
    opened?: boolean;
  }>;
  showWithActions(options: {
    id: number;
    title: string;
    body: string;
    extra?: Record<string, unknown>;
    actions: Array<{ id: string; title: string }>;
  }): Promise<{ success: boolean; id: number }>;
  scheduleWithActions(options: {
    notifications: Array<{
      id: number;
      title: string;
      body: string;
      at: number;
      extra?: Record<string, unknown>;
      actions: Array<{ id: string; title: string }>;
    }>;
  }): Promise<{ scheduled: number }>;
  cancelByTarget(options: { targetId: string }): Promise<void>;
  cancelAllScheduled(): Promise<void>;
  syncAlertScheduleSnapshot?(options: {
    snapshot: Record<string, unknown>;
    externalLastFired?: Record<string, number>;
  }): Promise<{ ok: boolean }>;
  consumeFiredBackgroundNotifications?(): Promise<{
    extLastFired: Record<string, number>;
    firedAlerts: Array<{
      key: string;
      notifId?: number;
      type: string;
      subType?: string;
      targetId: string;
      title: string;
      body: string;
      firedAt: number;
    }>;
  }>;
  consumePendingActions(): Promise<{ actions: Array<Record<string, unknown>> }>;
  consumePendingShortcut(): Promise<{
    hasShortcut: boolean;
    payload?: { action: string; code?: string; ts?: number };
  }>;
  consumePendingQuickEntries(): Promise<{
    entries: Array<{
      id: string;
      kind: "expense" | "note";
      title: string;
      amount?: number;
      category?: string;
      content?: string;
      createdAt: string;
    }>;
  }>;
  consumePendingShareTarget(): Promise<{
    hasShare: boolean;
    payload?: {
      text?: string;
      subject?: string;
      images?: string[];
      ts?: number;
    };
  }>;
  updateDynamicShortcuts(options: {
    shortcuts: Array<{
      id: string;
      action: string;
      shortLabel: string;
      longLabel: string;
      code?: string;
    }>;
  }): Promise<{ updated: number; success?: boolean }>;
  pinAppShortcut(options: {
    id: string;
    action: string;
    shortLabel: string;
    longLabel: string;
    code?: string;
    useCustomLogo?: boolean;
  }): Promise<{ supported: boolean; pinned: boolean }>;
  setCustomAppLogo?(options: {
    logoBase64: string;
    appName?: string;
    logoBgColor?: string;
    splashBgColor?: string;
    logoMaskColor?: string;
  }): Promise<{ updated: boolean; cleared?: boolean }>;
  setMainLauncherIcon?(options: {
    logoBgColor?: string;
    splashBgColor?: string;
    logoMaskColor?: string;
    applyNow?: boolean;
  }): Promise<{
    supported: boolean;
    updated: boolean;
    alias?: string;
    currentAlias?: string;
    changed?: boolean;
    appliedImmediately?: boolean;
    scheduledOnExit?: boolean;
    splashBgColor?: string;
    logoBgColor?: string;
    logoMaskColor?: string;
    error?: string;
  }>;
  checkShortcutPinPermission?(): Promise<{
    supported: boolean;
    dynamicLauncherIcon?: boolean;
    taskDescriptionSupported?: boolean;
    notificationsGranted?: boolean;
    currentAlias?: string;
    pendingAlias?: string;
    splashBgColor?: string;
    logoBgColor?: string;
    logoMaskColor?: string;
  }>;
  openAppNotificationSettings?(): Promise<{ opened: boolean }>;
  checkRuntimeHardwarePermissions?(): Promise<{
    recordAudio: boolean;
    mediaImages: boolean;
    mediaPhotos?: boolean;
    writeExternalStorage?: boolean;
    bluetoothConnect: boolean;
    bluetoothScan: boolean;
    nearbyWifi?: boolean;
    wifiEnabled?: boolean;
    usbSupported?: boolean;
    usbDeviceCount?: number;
    usbAllGranted?: boolean;
    contacts?: boolean;
    callLog?: boolean;
    camera?: boolean;
    hasCameraFlash?: boolean;
  }>;
  requestRuntimeHardwarePermission?(options: {
    permission:
      | "microphone"
      | "photos"
      | "storage"
      | "bluetooth"
      | "usb"
      | "contacts"
      | "call_log"
      | "camera"
      | "nearby_wifi";
  }): Promise<{
    granted: boolean;
    requested?: boolean;
    waitedForResult?: boolean;
    deviceCount?: number;
    deviceName?: string;
  }>;
  getPhoneContacts?(): Promise<{
    granted: boolean;
    contacts: Array<{ id: string; name: string; phone: string }>;
    error?: string;
  }>;
  getCallLogEntries?(): Promise<{
    granted: boolean;
    entries: Array<{
      id: string;
      name: string;
      phone: string;
      type: "incoming" | "outgoing" | "missed";
      date: number;
      duration: number;
    }>;
    error?: string;
  }>;
  shareImageToWhatsApp?(options: {
    imageBase64: string;
    phone?: string;
    caption?: string;
  }): Promise<{
    success: boolean;
    method?: string;
    cancelled?: boolean;
    captionCopied?: boolean;
    error?: string;
  }>;
  shareImagesToWhatsApp?(options: {
    imagesBase64: string[];
    phone?: string;
    caption?: string;
  }): Promise<{
    success: boolean;
    method?: string;
    count?: number;
    cancelled?: boolean;
    captionCopied?: boolean;
    error?: string;
  }>;
  openWhatsAppChat?(options: {
    phone?: string;
    text?: string;
  }): Promise<{
    opened: boolean;
    method?: string;
    error?: string;
  }>;
  saveImageToGallery?(options: {
    imageBase64: string;
    fileName?: string;
    mimeType?: string;
  }): Promise<{
    saved: boolean;
    uri?: string;
    album?: string;
    permissionMissing?: boolean;
    error?: string;
  }>;
  updateHomeWidgetStats(options: {
    shopName: string;
    todayDeliveries: number;
    urgentCount: number;
    activeCount: number;
    todaySales: string;
    privacyMode: boolean;
  }): Promise<{ updated: boolean }>;
  listBondedBluetoothPrinters(): Promise<{
    supported: boolean;
    permissionMissing?: boolean;
    bluetoothEnabled?: boolean;
    devices: Array<{ name: string; address: string; isLikelyPrinter?: boolean }>;
    error?: string;
  }>;
  connectBluetoothPrinter(options: {
    address?: string;
    name?: string;
  }): Promise<{
    isConnected: boolean;
    deviceName?: string;
    address?: string;
    error?: string;
  }>;
  autoConnectBluetoothPrinterNative(options?: {
    address?: string;
    name?: string;
  }): Promise<{
    isConnected: boolean;
    deviceName?: string;
    address?: string;
    error?: string;
  }>;
  sendBluetoothRawBytes(options: {
    dataBase64: string;
    address?: string;
    name?: string;
  }): Promise<{
    success: boolean;
    error?: string;
    deviceName?: string;
  }>;
  isBluetoothPrinterConnected(): Promise<{
    isConnected: boolean;
    deviceName?: string;
    address?: string;
  }>;
  getSavedBluetoothPrinter?(): Promise<{
    hasPrinter: boolean;
    address: string;
    name: string;
    isBonded: boolean;
    isConnected: boolean;
  }>;
  disconnectBluetoothPrinter(options?: { forget?: boolean }): Promise<{
    disconnected: boolean;
  }>;
  listUsbPrinters?(): Promise<{
    devices: Array<{
      deviceId: number;
      deviceName: string;
      productName: string;
      vendorId: number;
      productId: number;
      hasPermission: boolean;
      isLikelyPrinter: boolean;
    }>;
  }>;
  sendUsbRawBytes?(options: {
    dataBase64: string;
    deviceId?: number;
  }): Promise<{
    success: boolean;
    bytesWritten?: number;
    deviceName?: string;
    error?: string;
  }>;
  addListener?(
    eventName: string,
    listenerFunc: (data: any) => void
  ): Promise<{ remove: () => Promise<void> }>;
  getStoredCloudCredentials?(): Promise<{
    hasCredentials?: boolean;
    hasNativeAccount?: boolean;
    permanentlyConnected?: boolean;
    isConnected?: boolean;
    accessToken?: string;
    refreshToken?: string;
    expiresAt?: number;
    clientId?: string;
    clientSecret?: string;
    proxyUrl?: string;
    email?: string;
    error?: string;
  }>;
  getNativeGoogleDriveToken?(options?: {
    forceRefresh?: boolean;
    oldToken?: string;
    email?: string;
  }): Promise<{
    token?: string;
    expiresAt?: number;
    scope?: string;
    email?: string;
    needsRecovery?: boolean;
    error?: string;
  }>;
  getInstalledAppVersion?(): Promise<{
    versionName: string;
    versionCode: number;
    packageName?: string;
    canRequestPackageInstalls?: boolean;
    error?: string;
  }>;
  installApkFile?(options: {
    fileUri?: string;
    filePath?: string;
    fileName?: string;
  }): Promise<{
    launched: boolean;
    needsPermission?: boolean;
    apkPath?: string;
    sizeBytes?: number;
    message?: string;
    error?: string;
  }>;
  downloadAndInstallApk?(options: {
    url: string;
    token?: string;
    accept?: string;
    fileName?: string;
  }): Promise<{
    launched: boolean;
    needsPermission?: boolean;
    apkPath?: string;
    fileName?: string;
    sizeBytes?: number;
    httpStatus?: number;
    message?: string;
    error?: string;
  }>;
  getBiometricCapabilities?(): Promise<{
    isAvailable: boolean;
    strongAvailable?: boolean;
    weakAvailable?: boolean;
    strongStatus?: number;
    weakStatus?: number;
    hasFace?: boolean;
    hasFingerprint?: boolean;
    hasIris?: boolean;
    hasFaceHardware?: boolean;
    hasFingerprintHardware?: boolean;
    weakFaceOnlyMode?: boolean;
    deviceSecure?: boolean;
    notEnrolled?: boolean;
    hardwareUnavailable?: boolean;
    securityUpdateRequired?: boolean;
    sdkInt?: number;
    error?: string;
  }>;
  verifyBiometric?(options: {
    mode?: "face" | "fingerprint" | "both";
    title?: string;
    subtitle?: string;
    description?: string;
    reason?: string;
    negativeButtonText?: string;
    confirmationRequired?: boolean;
  }): Promise<{
    success: boolean;
    cancelled?: boolean;
    lockout?: boolean;
    notEnrolled?: boolean;
    hardwareUnavailable?: boolean;
    errorCode?: number;
    modeUsed?: string;
    authenticatorLevel?: string;
    authenticationType?: number;
    error?: string;
  }>;
  openSecuritySettings?(): Promise<{
    opened: boolean;
    error?: string;
  }>;
}

export interface IosNativeBridgePlugin {
  printHTML(options: {
    html: string;
    title?: string;
    paperSize?: string;
  }): Promise<{ printed: boolean; error?: string }>;
  saveImageToGallery(options: {
    imageBase64: string;
    fileName?: string;
    mimeType?: string;
  }): Promise<{
    saved: boolean;
    album?: string;
    permissionMissing?: boolean;
    error?: string;
  }>;
  consumePendingShortcut(): Promise<{
    hasShortcut: boolean;
    payload?: { action: string; code?: string; ts?: number };
  }>;
  updateDynamicShortcuts(options: {
    shortcuts: Array<{
      id: string;
      action: string;
      shortLabel: string;
      longLabel: string;
      code?: string;
    }>;
  }): Promise<{ updated: number; success?: boolean }>;
  checkRuntimePermissions(): Promise<{
    camera: boolean;
    recordAudio: boolean;
    mediaPhotos: boolean;
    contacts: boolean;
    notificationsGranted: boolean;
    biometricAvailable?: boolean;
    biometricType?: string;
  }>;
  requestRuntimePermission(options: {
    permission: "camera" | "microphone" | "photos" | "contacts";
  }): Promise<{ granted: boolean }>;
  getPhoneContacts(): Promise<{
    granted: boolean;
    contacts: Array<{ id: string; name: string; phone: string }>;
    error?: string;
  }>;
  setBadgeCount(options: { count: number }): Promise<{
    updated: boolean;
    count: number;
  }>;
  shareImageToWhatsApp(options: {
    imageBase64: string;
    phone?: string;
    caption?: string;
  }): Promise<{
    success: boolean;
    method?: string;
    cancelled?: boolean;
    captionCopied?: boolean;
    error?: string;
  }>;
  shareImagesToWhatsApp?(options: {
    imagesBase64: string[];
    phone?: string;
    caption?: string;
  }): Promise<{
    success: boolean;
    method?: string;
    count?: number;
    cancelled?: boolean;
    captionCopied?: boolean;
    error?: string;
  }>;
  openWhatsAppChat?(options: {
    phone?: string;
    text?: string;
  }): Promise<{
    opened: boolean;
    method?: string;
    error?: string;
  }>;
  setBrandingColors?(options: {
    splashBgColor?: string;
    logoBgColor?: string;
    logoMaskColor?: string;
  }): Promise<{
    updated: boolean;
    splashBgColor?: string;
    logoBgColor?: string;
    logoMaskColor?: string;
  }>;
  setMainLauncherIcon?(options: {
    logoBgColor?: string;
    splashBgColor?: string;
    logoMaskColor?: string;
  }): Promise<{
    supported: boolean;
    updated: boolean;
    changed?: boolean;
    alternateIconName?: string;
    currentIconName?: string;
    splashBgColor?: string;
    logoBgColor?: string;
    logoMaskColor?: string;
    error?: string;
  }>;
  checkBrandingPermissions?(): Promise<{
    supported: boolean;
    supportsAlternateIcons?: boolean;
    currentIconName?: string;
    notificationsGranted?: boolean;
    splashBgColor?: string;
    logoBgColor?: string;
    logoMaskColor?: string;
  }>;
  saveCloudCredentials?(options: {
    accessToken?: string;
    refreshToken?: string;
    expiresAt?: number;
    clientId?: string;
    clientSecret?: string;
    redirectUri?: string;
    proxyUrl?: string;
    serverUrls?: string[];
    email?: string;
    permanentlyConnected?: boolean;
    clearAccessToken?: boolean;
    clearRefreshToken?: boolean;
  }): Promise<{ saved: boolean }>;
  getStoredCloudCredentials?(): Promise<{
    hasCredentials?: boolean;
    isConnected?: boolean;
    permanentlyConnected?: boolean;
    accessToken?: string;
    refreshToken?: string;
    expiresAt?: number;
    clientId?: string;
    clientSecret?: string;
    redirectUri?: string;
    proxyUrl?: string;
    serverUrls?: string[];
    email?: string;
  }>;
  clearCloudCredentials?(): Promise<{ cleared: boolean }>;
  getBiometricCapabilities?(): Promise<{
    isAvailable: boolean;
    hasFace?: boolean;
    hasFingerprint?: boolean;
    biometryType?: string;
    deviceSecure?: boolean;
    notEnrolled?: boolean;
    lockout?: boolean;
    hardwareUnavailable?: boolean;
    strongAvailable?: boolean;
    weakAvailable?: boolean;
  }>;
  verifyBiometric?(options: {
    mode?: "face" | "fingerprint" | "both";
    reason?: string;
    description?: string;
    negativeButtonText?: string;
  }): Promise<{
    success: boolean;
    cancelled?: boolean;
    lockout?: boolean;
    notEnrolled?: boolean;
    hardwareUnavailable?: boolean;
    errorCode?: number;
    modeUsed?: string;
    biometryType?: string;
    error?: string;
  }>;
  openSecuritySettings?(): Promise<{
    opened: boolean;
    error?: string;
  }>;
}

const BackgroundNotifications = registerPlugin<BackgroundNotificationsPlugin>(
  "BackgroundNotifications"
);

const IosNativeBridge = registerPlugin<IosNativeBridgePlugin>(
  "IosNativeBridge"
);

export const getNativeBackgroundNotificationsPlugin =
  (): BackgroundNotificationsPlugin | null => {
    if (!Capacitor.isNativePlatform() || Capacitor.getPlatform() !== "android") {
      return null;
    }
    return BackgroundNotifications;
  };

export const getNativeIosBridgePlugin = (): IosNativeBridgePlugin | null => {
  if (!Capacitor.isNativePlatform() || Capacitor.getPlatform() !== "ios") {
    return null;
  }
  return IosNativeBridge;
};

export const isElectron = (): boolean => {
  if (typeof window === "undefined") return false;
  const win = window as unknown as {
    electron?: { isElectron?: boolean };
    process?: { type?: string; versions?: { electron?: string } };
  };
  return Boolean(
    win.electron ||
      win.process?.type === "renderer" ||
      win.process?.versions?.electron
  );
};

export const getIpcRenderer = (): ElectronIpcRendererLike | null => {
  if (typeof window === "undefined") return null;
  const win = window as unknown as {
    electron?: { ipcRenderer?: ElectronIpcRendererLike };
    require?: (mod: string) => { ipcRenderer?: ElectronIpcRendererLike };
  };
  if (win.electron?.ipcRenderer) {
    return win.electron.ipcRenderer;
  }
  if (typeof win.require === "function") {
    try {
      return win.require("electron")?.ipcRenderer ?? null;
    } catch {
      return null;
    }
  }
  return null;
};

const SAFE_EXTERNAL_PROTOCOLS = new Set([
  "https:",
  "http:",
  "mailto:",
  "tel:",
  "sms:",
  "whatsapp:",
]);

export const openExternalUrl = async (rawUrl: string): Promise<boolean> => {
  if (typeof window === "undefined" || !rawUrl) return false;
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return false;
  }
  if (!SAFE_EXTERNAL_PROTOCOLS.has(parsed.protocol.toLowerCase())) {
    return false;
  }

  const normalizedUrl = parsed.toString();

  if (Capacitor.isNativePlatform() && (parsed.protocol === "https:" || parsed.protocol === "http:")) {
    try {
      await Browser.open({ url: normalizedUrl });
      return true;
    } catch {
      // Fallback below
    }
  }

  if (isElectron()) {
    const ipc = getIpcRenderer();
    if (ipc) {
      try {
        const opened = await ipc.invoke("open-external", { url: normalizedUrl });
        if (opened) return true;
      } catch {
        // Fallback below
      }
    }
  }

  try {
    if (parsed.protocol === "mailto:" || parsed.protocol === "tel:" || parsed.protocol === "sms:") {
      window.location.href = normalizedUrl;
      return true;
    }
    const anchor = document.createElement("a");
    anchor.href = normalizedUrl;
    anchor.target = "_blank";
    anchor.rel = "noopener noreferrer";
    anchor.style.display = "none";
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    return true;
  } catch {
    return false;
  }
};

export const getDesktopBehavior = async (): Promise<DesktopBehavior | null> => {
  const ipc = getIpcRenderer();
  if (!ipc) return null;
  try {
    return (await ipc.invoke("get-desktop-behavior")) as DesktopBehavior;
  } catch {
    return null;
  }
};

export const setDesktopBehavior = async (
  partial: Partial<DesktopBehavior>
): Promise<DesktopBehavior | null> => {
  const ipc = getIpcRenderer();
  if (!ipc) return null;
  try {
    return (await ipc.invoke("set-desktop-behavior", partial)) as DesktopBehavior;
  } catch {
    return null;
  }
};

export const buildTextProgressBar = (
  progress: number,
  options?: { isError?: boolean; isDeferred?: boolean }
): string => {
  const pct = Math.max(0, Math.min(100, Math.round(progress)));
  const totalSlots = 12;
  const filled = Math.round((pct / 100) * totalSlots);
  const bar = `${"▰".repeat(filled)}${"▱".repeat(totalSlots - filled)}`;
  if (options?.isError) return `⚠️ ${bar}  ${pct}%`;
  if (options?.isDeferred) {
    const isOffline = typeof navigator !== "undefined" && navigator.onLine === false;
    return isOffline ? `⏳ ${bar}  بانتظار الإنترنت` : `⏳ ${bar}  مؤجلة مؤقتاً`;
  }
  if (pct >= 100) return `✨ ${bar}  100% مكتمل`;
  return `⚡ ${bar}  ${pct}%`;
};

export const reportSyncProgressOS = async (options: {
  progress: number;
  title: string;
  message: string;
  ongoing: boolean;
  isError?: boolean;
  isDeferred?: boolean;
  showOsNotification?: boolean;
}): Promise<void> => {
  const pct = Math.max(0, Math.min(100, Math.round(options.progress)));
  const allowNotif = options.showOsNotification !== false;

  // 1. Electron (Windows taskbar progress bar + tray tooltip + modern toast progress)
  if (isElectron()) {
    const ipc = getIpcRenderer();
    if (ipc) {
      try {
        await ipc.invoke("update-sync-progress", {
          progress: pct,
          title: options.title,
          message: options.message,
          ongoing: options.ongoing,
          isError: Boolean(options.isError),
          isDeferred: Boolean(options.isDeferred),
          showNotification: allowNotif,
        });
      } catch {}
    }
    return;
  }

  // 2. Android Native RemoteViews NotificationCompat progress bar
  const nativeBg = getNativeBackgroundNotificationsPlugin();
  if (nativeBg && allowNotif) {
    try {
      await nativeBg.showSyncProgress({
        progress: pct,
        title: options.title,
        message: options.message,
        ongoing: options.ongoing,
        isError: Boolean(options.isError),
        isDeferred: Boolean(options.isDeferred),
      });
    } catch {}
    return;
  }

  // 3. Web / PWA Service Worker notification with sleek segmented bar + HTML5 fallback
  if (
    allowNotif &&
    typeof window !== "undefined" &&
    "Notification" in window &&
    Notification.permission === "granted"
  ) {
    const bar = buildTextProgressBar(pct, {
      isError: options.isError,
      isDeferred: options.isDeferred,
    });
    const customTs =
      typeof localStorage !== "undefined" && localStorage.getItem("andrew_custom_brand_logo")
        ? localStorage.getItem("andrew_custom_brand_logo_ts") || "1"
        : "";
    const iconUrl = customTs ? `/custom-app-icon.png?v=${customTs}` : "/pwa-192x192.png";
    const badgeUrl = customTs ? `/logo.png?v=${customTs}` : "/logo.png";

    let shownViaSw = false;
    if ("serviceWorker" in navigator) {
      try {
        const reg = await Promise.race([
          navigator.serviceWorker.ready,
          new Promise<null>((_, reject) => setTimeout(() => reject(null), 900)),
        ]);
        if (reg && "showNotification" in reg) {
          await (reg as any).showNotification(options.title, {
            body: `${bar}\n${options.message}`,
            icon: iconUrl,
            badge: badgeUrl,
            tag: "andrew-cloud-sync-progress",
            renotify: !options.ongoing || Boolean(options.isError) || Boolean(options.isDeferred),
            silent: options.ongoing && !options.isError && !options.isDeferred,
          });
          shownViaSw = true;
        }
      } catch {}
    }

    if (!shownViaSw) {
      try {
        const n = new Notification(options.title, {
          body: `${bar}\n${options.message}`,
          icon: iconUrl,
          tag: "andrew-cloud-sync-progress",
          silent: options.ongoing && !options.isError && !options.isDeferred,
        });
        n.onclick = () => {
          try {
            window.focus();
          } catch {}
        };
      } catch {}
    }
  }
};

/**
 * Safely encodes a Uint8Array to Base64 in chunks without risking
 * RangeError ("Maximum call stack size exceeded") on large buffers.
 */
export const uint8ArrayToBase64 = (bytes: Uint8Array): string => {
  const chunkSize = 0x8000; // 32 KB chunks
  const parts: string[] = [];
  for (let i = 0; i < bytes.byteLength; i += chunkSize) {
    const chunk = bytes.subarray(i, Math.min(i + chunkSize, bytes.byteLength));
    let chunkStr = "";
    for (let j = 0; j < chunk.length; j++) {
      chunkStr += String.fromCharCode(chunk[j]);
    }
    parts.push(chunkStr);
  }
  return btoa(parts.join(""));
};

export const base64ToUint8Array = (base64: string): Uint8Array => {
  const binary = atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
};

export const utf8ToBase64 = (text: string): string => {
  const bytes = new TextEncoder().encode(text);
  return uint8ArrayToBase64(bytes);
};

export const utf8ToBase64Url = (text: string): string => {
  return utf8ToBase64(text)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
};

export const copyTextSafely = async (text: string): Promise<boolean> => {
  const value = String(text ?? "");
  if (!value) return false;

  if (Capacitor.isNativePlatform()) {
    try {
      await Clipboard.write({ string: value });
      return true;
    } catch {
      // Fallback below
    }
  }

  if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(value);
      return true;
    } catch {
      // Fallback below
    }
  }

  if (typeof document !== "undefined") {
    try {
      const textarea = document.createElement("textarea");
      textarea.value = value;
      textarea.setAttribute("readonly", "");
      textarea.style.position = "fixed";
      textarea.style.opacity = "0";
      textarea.style.pointerEvents = "none";
      document.body.appendChild(textarea);
      textarea.select();
      textarea.setSelectionRange(0, value.length);
      const copied = document.execCommand("copy");
      document.body.removeChild(textarea);
      if (copied) return true;
    } catch {
      // Ignore
    }
  }

  try {
    await Clipboard.write({ string: value });
    return true;
  } catch {
    return false;
  }
};

/**
 * Returns true ONLY when running inside Google AI Studio's dev/preview web host.
 * Always false in Android (Capacitor), iOS (Capacitor), Windows (Electron),
 * Firebase Hosting (*.web.app / *.firebaseapp.com), and custom production web domains.
 */
export function isAiStudioBuildEnvironment(): boolean {
  if (typeof window === "undefined") return false;
  if (isElectron()) return false;
  if (Capacitor.isNativePlatform()) return false;
  const host = (window.location.hostname || "").toLowerCase();
  if (!host) return false;
  if (host.endsWith(".web.app") || host.endsWith(".firebaseapp.com")) return false;
  return (
    /^(ais-dev|ais-pre|ais-shared|ais-mob)-/i.test(host) &&
    host.endsWith(".run.app")
  );
}

