import { Capacitor } from "@capacitor/core";
import {
  getIpcRenderer,
  getNativeBackgroundNotificationsPlugin,
  getNativeIosBridgePlugin,
  isElectron,
} from "./platformService";

interface NavigatorWithConnection extends Navigator {
  connection?: { type?: string };
  mozConnection?: { type?: string };
  webkitConnection?: { type?: string };
}

interface ServiceWorkerRegistrationWithSync extends ServiceWorkerRegistration {
  sync?: { register: (tag: string) => Promise<void> };
  periodicSync?: {
    register: (tag: string, options: { minInterval: number }) => Promise<void>;
    unregister: (tag: string) => Promise<void>;
  };
}

// Shared IndexedDB between Main App (Window) and Service Worker (public/sw.js)
// Enables silent background & closed-app Google Drive synchronization
export const BG_SYNC_DB_NAME = "AndrewBackgroundSyncDB";
export const BG_SYNC_STORE_NAME = "syncStore";
export const BG_SYNC_TAG = "andrew-auto-sync";
export const PERIODIC_SYNC_TAG = "andrew-periodic-sync";

export interface SyncAuthSnapshot {
  accessToken: string | null;
  refreshToken: string | null;
  expiresAt: number;
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  proxyUrl?: string;
  serverUrls: string[];
  email?: string;
  permanentlyConnected?: boolean;
  updatedAt: number;
}

export interface SyncConfigSnapshot {
  syncFrequency: "realtime" | "startup" | "hourly" | "daily" | "manual";
  wifiOnlySync: boolean;
  enableDataSaver: boolean;
  showSyncProgressNotification?: boolean;
  lastAutoSync: number;
  pendingSync: boolean;
  deferredSyncDue?: boolean;
  deferredSyncAt?: number;
  deferredReason?: string;
  updatedAt: number;
}

export interface BackgroundSyncDiagnostics {
  swSupported: boolean;
  swActive: boolean;
  backgroundSyncSupported: boolean;
  periodicSyncSupported: boolean;
  periodicSyncPermission: "granted" | "denied" | "prompt" | "unsupported";
  persistentStorage: boolean;
  hasAuthInIDB: boolean;
  hasRefreshTokenInIDB: boolean;
  pendingSync: boolean;
  deferredSyncDue: boolean;
  deferredSyncAt: number;
  deferredReason?: string;
  lastAutoSync: number;
  isWifiOrEthernet: boolean;
}

const openSyncIDB = (): Promise<IDBDatabase> => {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("IndexedDB not available"));
      return;
    }
    const request = indexedDB.open(BG_SYNC_DB_NAME, 1);
    request.onupgradeneeded = (event) => {
      const db = (event.target as IDBOpenDBRequest).result;
      if (!db.objectStoreNames.contains(BG_SYNC_STORE_NAME)) {
        db.createObjectStore(BG_SYNC_STORE_NAME);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
};

const idbGet = async <T = any>(key: string): Promise<T | null> => {
  try {
    const db = await openSyncIDB();
    return await new Promise<T | null>((resolve) => {
      const tx = db.transaction(BG_SYNC_STORE_NAME, "readonly");
      const req = tx.objectStore(BG_SYNC_STORE_NAME).get(key);
      req.onsuccess = () => resolve((req.result as T) ?? null);
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
};

const idbSet = async (key: string, value: any): Promise<boolean> => {
  try {
    const db = await openSyncIDB();
    return await new Promise<boolean>((resolve) => {
      const tx = db.transaction(BG_SYNC_STORE_NAME, "readwrite");
      tx.objectStore(BG_SYNC_STORE_NAME).put(value, key);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    });
  } catch {
    return false;
  }
};

const idbDelete = async (key: string): Promise<void> => {
  try {
    const db = await openSyncIDB();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(BG_SYNC_STORE_NAME, "readwrite");
      tx.objectStore(BG_SYNC_STORE_NAME).delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {}
};

export const consumePendingWebShareTarget = async (): Promise<{
  text?: string;
  subject?: string;
  images?: string[];
  ts?: number;
} | null> => {
  const payload = await idbGet("pending_share_target");
  if (!payload) return null;
  await idbDelete("pending_share_target");
  return payload;
};

export type SyncFrequency = "realtime" | "startup" | "hourly" | "daily" | "manual";

export const getSyncIntervalMs = (syncFrequency?: SyncFrequency): number => {
  if (syncFrequency === "hourly") return 60 * 60 * 1000;
  if (syncFrequency === "daily") return 24 * 60 * 60 * 1000;
  if (syncFrequency === "realtime" || !syncFrequency) return 15 * 60 * 1000;
  return Number.POSITIVE_INFINITY;
};

export const getEffectiveLastAutoSync = (diagLastAutoSync?: number): number => {
  let lsTs = 0;
  if (typeof window !== "undefined" && window.localStorage) {
    try {
      const raw = window.localStorage.getItem("last_auto_sync");
      if (raw) {
        const parsed = parseInt(raw, 10);
        if (Number.isFinite(parsed) && parsed > 0) lsTs = parsed;
      }
    } catch {}
  }
  const idbTs = Number(diagLastAutoSync || 0);
  const best = Math.max(lsTs, Number.isFinite(idbTs) && idbTs > 0 ? idbTs : 0);
  if (best > lsTs && typeof window !== "undefined" && window.localStorage) {
    try {
      window.localStorage.setItem("last_auto_sync", String(best));
    } catch {}
  }
  return best;
};

export const isCloudSyncScheduleDue = (params: {
  syncFrequency?: SyncFrequency;
  trigger: "startup" | "interval" | "resume" | "online" | "sw_trigger";
  hasPending: boolean;
  deferredSyncDue: boolean;
  lastAutoSync: number;
  now?: number;
}): boolean => {
  const freq = params.syncFrequency || "realtime";
  if (freq === "manual") return false;
  if (params.deferredSyncDue) return true;
  if (freq === "startup") {
    return params.trigger === "startup" || params.trigger === "resume";
  }
  const now = params.now ?? Date.now();
  const elapsed = now - (params.lastAutoSync || 0);
  if (freq === "realtime") {
    if (params.hasPending) return true;
    return elapsed >= 15 * 60 * 1000;
  }
  // hourly / daily: strictly adhere to interval regardless of edit pending flags or app opens
  return elapsed >= getSyncIntervalMs(freq);
};

export const loadSyncAuthStateFromIDB = async (): Promise<SyncAuthSnapshot | null> => {
  return await idbGet<SyncAuthSnapshot>("auth");
};

export const saveSyncAuthStateToIDB = async (
  partial: Partial<SyncAuthSnapshot>
): Promise<void> => {
  const existing = (await idbGet<SyncAuthSnapshot>("auth")) || {
    accessToken: null,
    refreshToken: null,
    expiresAt: 0,
    clientId: "",
    clientSecret: "",
    redirectUri: "",
    proxyUrl: "",
    serverUrls: [],
    permanentlyConnected: false,
    updatedAt: Date.now(),
  };

  const nextRefresh =
    partial.refreshToken === null
      ? null
      : partial.refreshToken && partial.refreshToken.trim()
        ? partial.refreshToken.trim()
        : existing.refreshToken;

  const merged: SyncAuthSnapshot = {
    ...existing,
    ...partial,
    accessToken:
      partial.accessToken === null
        ? null
        : partial.accessToken && partial.accessToken.trim()
          ? partial.accessToken
          : existing.accessToken,
    refreshToken: nextRefresh,
    clientId:
      partial.clientId && partial.clientId.trim()
        ? partial.clientId.trim()
        : existing.clientId,
    clientSecret:
      partial.clientSecret && partial.clientSecret.trim()
        ? partial.clientSecret.trim()
        : existing.clientSecret,
    redirectUri:
      partial.redirectUri && partial.redirectUri.trim()
        ? partial.redirectUri.trim()
        : existing.redirectUri,
    proxyUrl:
      partial.proxyUrl && partial.proxyUrl.trim()
        ? partial.proxyUrl.trim()
        : existing.proxyUrl || "",
    serverUrls:
      partial.serverUrls && partial.serverUrls.length > 0
        ? partial.serverUrls
        : existing.serverUrls,
    email:
      partial.email && partial.email.trim()
        ? partial.email.trim()
        : existing.email,
    permanentlyConnected:
      partial.permanentlyConnected === true ||
      existing.permanentlyConnected === true ||
      Boolean(nextRefresh),
    expiresAt:
      partial.accessToken === null
        ? 0
        : partial.accessToken && partial.accessToken.trim()
          ? partial.expiresAt ?? existing.expiresAt
          : existing.expiresAt,
    updatedAt: Date.now(),
  };

  await idbSet("auth", merged);

  const nativeBg = getNativeBackgroundNotificationsPlugin();
  if (nativeBg) {
    const cfg = await idbGet<SyncConfigSnapshot>("config");
    const effectiveLastSync = getEffectiveLastAutoSync(cfg?.lastAutoSync);
    await nativeBg
      .configureBackgroundSync({
        syncFrequency: cfg?.syncFrequency || "realtime",
        wifiOnlySync: Boolean(cfg?.wifiOnlySync),
        isConnected: Boolean(merged.accessToken || merged.refreshToken || merged.permanentlyConnected),
        showSyncProgressNotification: cfg?.showSyncProgressNotification !== false,
        lastAutoSync: effectiveLastSync,
        credentials: {
          accessToken: merged.accessToken || "",
          refreshToken: merged.refreshToken || "",
          expiresAt: merged.expiresAt || 0,
          clientId: merged.clientId || "",
          clientSecret: merged.clientSecret || "",
          proxyUrl: merged.proxyUrl || merged.serverUrls?.[0] || "",
          proxyUrls: merged.serverUrls || [],
          email: merged.email || "",
        },
      })
      .catch(() => {});
  }

  const iosBridge = getNativeIosBridgePlugin();
  if (iosBridge?.saveCloudCredentials) {
    await iosBridge
      .saveCloudCredentials({
        accessToken: merged.accessToken || "",
        refreshToken: merged.refreshToken || "",
        expiresAt: merged.expiresAt || 0,
        clientId: merged.clientId || "",
        clientSecret: merged.clientSecret || "",
        redirectUri: merged.redirectUri || "",
        proxyUrl: merged.proxyUrl || merged.serverUrls?.[0] || "",
        serverUrls: merged.serverUrls || [],
        email: merged.email || "",
        permanentlyConnected: Boolean(merged.permanentlyConnected),
        clearAccessToken: partial.accessToken === null,
        clearRefreshToken: partial.refreshToken === null,
      })
      .catch(() => {});
  }

  if (isElectron()) {
    const ipc = getIpcRenderer();
    if (ipc) {
      await ipc
        .invoke("save-cloud-auth-state", {
          accessToken: merged.accessToken,
          refreshToken: merged.refreshToken,
          expiresAt: merged.expiresAt || 0,
          clientId: merged.clientId || "",
          clientSecret: merged.clientSecret || "",
          redirectUri: merged.redirectUri || "",
          proxyUrl: merged.proxyUrl || merged.serverUrls?.[0] || "",
          serverUrls: merged.serverUrls || [],
          email: merged.email || "",
          permanentlyConnected: Boolean(merged.permanentlyConnected),
        })
        .catch(() => {});
    }
  }
};

export const clearSyncAuthStateInIDB = async (): Promise<void> => {
  await idbDelete("auth");
  await idbDelete("payload");
  await idbDelete("latest_payload");
  await idbDelete("synced_cloud_payload");
  if (typeof window !== "undefined" && window.localStorage) {
    try {
      window.localStorage.removeItem("andrew_cloud_sync_meta_v1");
    } catch {}
  }
  const nativeBg = getNativeBackgroundNotificationsPlugin();
  if (nativeBg) {
    await nativeBg.clearBackgroundSync().catch(() => {});
  }
  const iosBridge = getNativeIosBridgePlugin();
  if (iosBridge?.clearCloudCredentials) {
    await iosBridge.clearCloudCredentials().catch(() => {});
  }
  if (isElectron()) {
    const ipc = getIpcRenderer();
    if (ipc) {
      await ipc.invoke("clear-cloud-auth-state").catch(() => {});
    }
  }
};

export const saveSyncConfigToIDB = async (
  partial: Partial<SyncConfigSnapshot>
): Promise<SyncConfigSnapshot> => {
  const existing = (await idbGet<SyncConfigSnapshot>("config")) || {
    syncFrequency: "realtime",
    wifiOnlySync: false,
    enableDataSaver: false,
    showSyncProgressNotification: true,
    lastAutoSync: 0,
    pendingSync: false,
    updatedAt: Date.now(),
  };

  const mergedLastSync = Math.max(
    Number(existing.lastAutoSync || 0),
    Number(partial.lastAutoSync || 0),
    getEffectiveLastAutoSync(0)
  );

  const merged: SyncConfigSnapshot = {
    ...existing,
    ...partial,
    lastAutoSync: mergedLastSync,
    showSyncProgressNotification:
      partial.showSyncProgressNotification !== undefined
        ? partial.showSyncProgressNotification
        : existing.showSyncProgressNotification !== undefined
        ? existing.showSyncProgressNotification
        : true,
    updatedAt: Date.now(),
  };

  await idbSet("config", merged);
  return merged;
};

export const savePendingPayloadToIDB = async (
  payloadJson: string,
  markPending: boolean,
  syncFrequencyOverride?: SyncFrequency,
  queueImmediateNativeJob: boolean = true
): Promise<void> => {
  const record = {
    json: payloadJson,
    savedAt: Date.now(),
  };
  await idbSet("latest_payload", record);
  const existingCfg = await idbGet<SyncConfigSnapshot>("config");
  const freq = syncFrequencyOverride || existingCfg?.syncFrequency || "realtime";
  const effectiveMarkPending = markPending && (freq === "realtime" || !queueImmediateNativeJob);
  const nativeBg = getNativeBackgroundNotificationsPlugin();

  if (effectiveMarkPending) {
    await idbSet("payload", record);
    const cfg = await saveSyncConfigToIDB({ pendingSync: true });
    if (typeof window !== "undefined" && window.localStorage) {
      try {
        window.localStorage.setItem("andrew_pending_cloud_sync", "true");
      } catch {}
    }
    if (nativeBg) {
      await nativeBg
        .scheduleCloudSync({
          snapshotJson: payloadJson,
          wifiOnlySync: Boolean(cfg.wifiOnlySync),
          markPending: true,
          forceSync: queueImmediateNativeJob,
        })
        .catch(() => {});
    }
  } else {
    if (nativeBg) {
      await nativeBg
        .scheduleCloudSync({
          snapshotJson: payloadJson,
          forceSync: false,
          markPending: false,
        })
        .catch(() => {});
    }
  }
};

export const markSyncDeferredInIDB = async (
  reason: string = "offline"
): Promise<void> => {
  const now = Date.now();
  const existingCfg = await idbGet<SyncConfigSnapshot>("config");
  const isRealtime = (existingCfg?.syncFrequency || "realtime") === "realtime";
  await saveSyncConfigToIDB({
    deferredSyncDue: true,
    deferredSyncAt: now,
    deferredReason: reason,
    pendingSync: isRealtime,
  });
  if (typeof navigator !== "undefined" && "serviceWorker" in navigator) {
    try {
      const reg = (await Promise.race([
        navigator.serviceWorker.ready,
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 600)),
      ])) as ServiceWorkerRegistrationWithSync | null;
      if (reg?.sync) {
        await reg.sync.register(BG_SYNC_TAG).catch(() => {});
      }
    } catch {}
  }
};

export const clearSyncDeferredInIDB = async (): Promise<void> => {
  await saveSyncConfigToIDB({
    deferredSyncDue: false,
    deferredSyncAt: 0,
    deferredReason: "",
  });
  await dismissSyncProgressNotifications();
};

export const dismissSyncProgressNotifications = async (): Promise<void> => {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;
  try {
    const reg = await Promise.race([
      navigator.serviceWorker.ready,
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 500)),
    ]);
    if (reg && typeof reg.getNotifications === "function") {
      const notifs = await reg.getNotifications({ tag: "andrew-cloud-sync-progress" });
      notifs.forEach((n) => {
        try { n.close(); } catch {}
      });
    }
    reg?.active?.postMessage({ type: "DISMISS_SYNC_PROGRESS_NOTIF" });
  } catch {}
};

export const verifyOnlineConnectivity = async (timeoutMs = 2500): Promise<boolean> => {
  if (typeof window === "undefined") return true;
  if (typeof navigator !== "undefined" && navigator.onLine === true) {
    return true;
  }
  const isHttpWeb =
    window.location.protocol.startsWith("http") &&
    !Capacitor.isNativePlatform();
  const probeUrl = isHttpWeb
    ? `/api/health?t=${Date.now()}`
    : "https://www.googleapis.com/generate_204";
  try {
    const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
    try {
      const res = await fetch(probeUrl, {
        method: "GET",
        cache: "no-store",
        ...(controller ? { signal: controller.signal } : {}),
      });
      if (timer) clearTimeout(timer);
      return Boolean(res && (res.ok || res.status === 204 || res.type === "opaque"));
    } finally {
      if (timer) clearTimeout(timer);
    }
  } catch {
    return false;
  }
};

export const markSyncCompletedInIDB = async (
  timestamp: number = Date.now(),
  latestJson?: string
): Promise<void> => {
  await saveSyncConfigToIDB({
    lastAutoSync: timestamp,
    pendingSync: false,
    deferredSyncDue: false,
    deferredSyncAt: 0,
    deferredReason: "",
  });
  await idbDelete("payload");
  if (latestJson) {
    await idbSet("latest_payload", { json: latestJson, savedAt: timestamp });
  }
  if (typeof window !== "undefined" && window.localStorage) {
    try {
      window.localStorage.setItem("last_auto_sync", timestamp.toString());
      window.localStorage.removeItem("andrew_pending_cloud_sync");
    } catch {}
  }
  await dismissSyncProgressNotifications();
  const nativeBg = getNativeBackgroundNotificationsPlugin();
  if (nativeBg) {
    await nativeBg
      .scheduleCloudSync({
        clearPending: true,
        ...(latestJson ? { snapshotJson: latestJson } : {}),
      })
      .catch(() => {});
  }
};

export const consumeSyncedCloudPayloadInIDB = async (): Promise<{
  json: string;
  syncedAt: number;
} | null> => {
  const nativeBg = getNativeBackgroundNotificationsPlugin();
  if (nativeBg) {
    try {
      const res = await nativeBg.consumeSyncedCloudSnapshot();
      if (res?.hasSnapshot && res.snapshotJson) {
        return {
          json: res.snapshotJson,
          syncedAt: res.syncedAt || Date.now(),
        };
      }
    } catch {}
  }
  const idbSynced = await idbGet<{ json: string; syncedAt: number }>("synced_cloud_payload");
  if (idbSynced && idbSynced.json) {
    await idbDelete("synced_cloud_payload");
    return idbSynced;
  }
  return null;
};

export const hasPendingSyncFlag = async (): Promise<boolean> => {
  try {
    if (
      typeof window !== "undefined" &&
      window.localStorage?.getItem("andrew_pending_cloud_sync") === "true"
    ) {
      return true;
    }
  } catch {}
  const cfg = await idbGet<SyncConfigSnapshot>("config");
  return !!cfg?.pendingSync;
};

export const isWifiConnectionSatisfied = (wifiOnlySync?: boolean): boolean => {
  if (!wifiOnlySync) return true;
  if (typeof navigator === "undefined") return true;
  const nav = navigator as NavigatorWithConnection;
  const conn = nav.connection || nav.mozConnection || nav.webkitConnection;
  if (!conn) return true;
  // If browser explicitly reports cellular, block wifi-only background sync
  if (conn.type === "cellular") return false;
  return true;
};

/**
 * Registers One-off Background Sync and Periodic Background Sync with the Service Worker
 * (and native Android JobScheduler on Capacitor Android)
 * so synchronization continues even when the browser/PWA tab or app is completely closed.
 */
export const registerBackgroundSync = async (
  syncFrequency: "realtime" | "startup" | "hourly" | "daily" | "manual" = "realtime",
  wifiOnlySync: boolean = false,
  showSyncProgressNotification: boolean = true
): Promise<{ syncRegistered: boolean; periodicRegistered: boolean }> => {
  let syncRegistered = false;
  let periodicRegistered = false;

  const existingCfg = await idbGet<SyncConfigSnapshot>("config");
  const effectiveLastSync = getEffectiveLastAutoSync(existingCfg?.lastAutoSync);
  const clearNonRealtimePending = syncFrequency !== "realtime";

  if (clearNonRealtimePending) {
    await idbDelete("payload");
    if (typeof window !== "undefined" && window.localStorage) {
      try {
        window.localStorage.removeItem("andrew_pending_cloud_sync");
      } catch {}
    }
  }

  const savedCfg = await saveSyncConfigToIDB({
    syncFrequency,
    wifiOnlySync,
    showSyncProgressNotification,
    lastAutoSync: effectiveLastSync,
    ...(clearNonRealtimePending ? { pendingSync: false } : {}),
    ...(syncFrequency === "manual"
      ? { deferredSyncDue: false, deferredSyncAt: 0, deferredReason: "" }
      : {}),
  });

  const nativeBg = getNativeBackgroundNotificationsPlugin();
  if (nativeBg) {
    const auth = await idbGet<SyncAuthSnapshot>("auth");
    try {
      const res = await nativeBg.configureBackgroundSync({
        syncFrequency,
        wifiOnlySync,
        showSyncProgressNotification,
        lastAutoSync: effectiveLastSync,
        isConnected: Boolean(auth?.accessToken || auth?.refreshToken),
        credentials: auth
          ? {
              accessToken: auth.accessToken || "",
              refreshToken: auth.refreshToken || "",
              expiresAt: auth.expiresAt || 0,
              clientId: auth.clientId || "",
              clientSecret: auth.clientSecret || "",
              proxyUrl: auth.serverUrls?.[0] || "",
              proxyUrls: auth.serverUrls || [],
              email: auth.email || "",
            }
          : undefined,
      });
      syncRegistered = Boolean(res?.scheduled);
      periodicRegistered = Boolean(res?.scheduled);
    } catch {}
    return { syncRegistered, periodicRegistered };
  }

  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) {
    return { syncRegistered, periodicRegistered };
  }

  try {
    const registration = (await Promise.race([
      navigator.serviceWorker.ready,
      new Promise<null>((_, reject) =>
        setTimeout(() => reject(new Error("SW ready timeout")), 1500)
      ),
    ])) as ServiceWorkerRegistrationWithSync | null;

    if (!registration) {
      return { syncRegistered, periodicRegistered };
    }

    // Notify active SW immediately about config updates (including lastAutoSync & cleared pendingSync)
    if (registration.active) {
      registration.active.postMessage({
        type: "SYNC_CONFIG_UPDATED",
        config: {
          syncFrequency,
          wifiOnlySync,
          showSyncProgressNotification,
          lastAutoSync: effectiveLastSync,
          ...(clearNonRealtimePending ? { pendingSync: false } : {}),
          ...(syncFrequency === "manual"
            ? { deferredSyncDue: false, deferredSyncAt: 0, deferredReason: "" }
            : {}),
        },
      });
    }

    if (syncFrequency === "manual" || syncFrequency === "startup") {
      try {
        if (registration.periodicSync) {
          await registration.periodicSync.unregister(PERIODIC_SYNC_TAG);
        }
      } catch {}
      return { syncRegistered, periodicRegistered };
    }

    // 1. One-off Background Sync: ONLY register if there is a pending/deferred sync waiting
    // (avoid waking the SW sync event unconditionally on every app launch)
    if (registration.sync && (savedCfg.pendingSync || savedCfg.deferredSyncDue)) {
      try {
        await registration.sync.register(BG_SYNC_TAG);
        syncRegistered = true;
      } catch {
        // Expected on browsers without BackgroundSyncManager (e.g., Firefox / Safari)
      }
    }

    // 2. Periodic Background Sync (fires periodically even if app is completely closed on Chrome/Edge/Android PWA)
    if (registration.periodicSync) {
      try {
        let permGranted = false;
        if (navigator.permissions && navigator.permissions.query) {
          try {
            const status = await navigator.permissions.query({
              name: "periodic-background-sync" as PermissionName,
            });
            permGranted = status.state === "granted";
          } catch {}
        }

        if (permGranted || syncFrequency === "hourly" || syncFrequency === "daily" || syncFrequency === "realtime") {
          const minInterval =
            syncFrequency === "daily"
              ? 24 * 60 * 60 * 1000
              : syncFrequency === "hourly"
              ? 60 * 60 * 1000
              : 15 * 60 * 1000;
          await registration.periodicSync.register(PERIODIC_SYNC_TAG, {
            minInterval,
          });
          periodicRegistered = true;
        }
      } catch {
        // Requires installed PWA + site engagement on Chromium
      }
    }
  } catch {}

  return { syncRegistered, periodicRegistered };
};

/**
 * Triggers the Service Worker to flush any pending upload immediately in the background
 * (survives tab/app close via Service Worker event.waitUntil).
 */
export const triggerServiceWorkerSilentSync = async (
  forceSync: boolean = false,
  payloadJson?: string
): Promise<boolean> => {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) {
    return false;
  }
  const msg = {
    type: "RUN_SILENT_SYNC_NOW",
    forceSync,
    ...(payloadJson ? { payloadJson } : {}),
  };
  try {
    if (navigator.serviceWorker.controller) {
      navigator.serviceWorker.controller.postMessage(msg);
      return true;
    }
    const registration = await Promise.race([
      navigator.serviceWorker.ready,
      new Promise<null>((_, reject) => setTimeout(() => reject(null), 800)),
    ]);
    if (registration && registration.active) {
      registration.active.postMessage(msg);
      return true;
    }
  } catch {}
  return false;
};

export const takeoverActiveSyncOnClose = async (
  snapshotJson: string,
  wifiOnlySync: boolean = false,
  showProgress: boolean = true
): Promise<boolean> => {
  const nativeBg = getNativeBackgroundNotificationsPlugin();
  if (nativeBg) {
    try {
      const res = await nativeBg.triggerBackgroundSyncNow({
        snapshotJson,
        wifiOnlySync,
        showProgress,
      });
      return Boolean(res?.queued);
    } catch {
      return false;
    }
  }
  const swTriggered = await triggerServiceWorkerSilentSync(true, snapshotJson);
  await savePendingPayloadToIDB(snapshotJson, true, undefined, false).catch(() => {});
  return swTriggered;
};

export const triggerBackgroundSyncWorkerNow = async (
  snapshotJson: string,
  wifiOnlySync: boolean = false,
  showProgress: boolean = true
): Promise<boolean> => {
  await savePendingPayloadToIDB(snapshotJson, true, undefined, false);
  const nativeBg = getNativeBackgroundNotificationsPlugin();
  if (nativeBg) {
    try {
      const res = await nativeBg.triggerBackgroundSyncNow({
        snapshotJson,
        wifiOnlySync,
        showProgress,
      });
      return Boolean(res?.queued);
    } catch {
      return false;
    }
  }
  return await triggerServiceWorkerSilentSync(true, snapshotJson);
};

/**
 * Checks real diagnostics for background & closed-app sync across platforms.
 */
export const getBackgroundSyncDiagnostics =
  async (): Promise<BackgroundSyncDiagnostics> => {
    const swSupported =
      typeof navigator !== "undefined" && "serviceWorker" in navigator;
    let swActive = false;
    let backgroundSyncSupported = false;
    let periodicSyncSupported = false;
    let periodicSyncPermission: "granted" | "denied" | "prompt" | "unsupported" =
      "unsupported";
    let persistentStorage = false;

    if (swSupported) {
      try {
        const reg = await Promise.race([
          navigator.serviceWorker.ready,
          new Promise<null>((_, reject) => setTimeout(() => reject(null), 800)),
        ]);
        if (reg) {
          swActive = !!reg.active;
          backgroundSyncSupported = "sync" in reg;
          periodicSyncSupported = "periodicSync" in reg;
        }
      } catch {}
    }

    if (typeof navigator !== "undefined" && navigator.permissions?.query) {
      try {
        const res = await navigator.permissions.query({
          name: "periodic-background-sync" as any,
        });
        periodicSyncPermission = res.state as any;
      } catch {
        periodicSyncPermission = periodicSyncSupported ? "prompt" : "unsupported";
      }
    }

    if (
      typeof navigator !== "undefined" &&
      navigator.storage &&
      navigator.storage.persisted
    ) {
      try {
        persistentStorage = await navigator.storage.persisted();
      } catch {}
    } else if (Capacitor.isNativePlatform()) {
      persistentStorage = true;
    }

    const auth = await idbGet<SyncAuthSnapshot>("auth");
    const cfg = await idbGet<SyncConfigSnapshot>("config");

    return {
      swSupported,
      swActive,
      backgroundSyncSupported,
      periodicSyncSupported,
      periodicSyncPermission,
      persistentStorage,
      hasAuthInIDB: !!(auth && (auth.accessToken || auth.refreshToken)),
      hasRefreshTokenInIDB: !!(auth && auth.refreshToken),
      pendingSync: !!cfg?.pendingSync,
      deferredSyncDue: !!cfg?.deferredSyncDue,
      deferredSyncAt: Number(cfg?.deferredSyncAt || 0),
      deferredReason: cfg?.deferredReason,
      lastAutoSync: cfg?.lastAutoSync || Number(localStorage.getItem("last_auto_sync") || 0),
      isWifiOrEthernet: isWifiConnectionSatisfied(true),
    };
  };
