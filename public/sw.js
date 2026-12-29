const CACHE_NAME = "andrew-app-v41-offline";
const EXTERNAL_CACHE_NAME = "andrew-ext-assets-v3";
const OTA_CACHE_NAME = "andrew-ota-live-v1";
const BG_SYNC_DB_NAME = "AndrewBackgroundSyncDB";
const BG_SYNC_STORE_NAME = "syncStore";
const APP_DB_NAME = "AndrewTailorDB";
const BACKUP_FILENAME = "Andrew_System_Database.json";

const CORE_SHELL_ASSETS = [
  "/",
  "/index.html",
  "/pwa-shell",
  "/offline-shell.html",
  "/manifest.json",
  "/about",
  "/about.html",
  "/privacy",
  "/privacy.html",
  "/terms",
  "/terms.html",
  "/logo.png",
  "/icon.ico",
  "/apple-touch-icon.png",
  "/pwa-192x192.png",
  "/pwa-512x512.png",
  "/pwa-maskable-192x192.png",
  "/pwa-maskable-512x512.png",
  "/shortcuts/barcode.png",
  "/shortcuts/new_order.png",
  "/shortcuts/pos.png",
  "/shortcuts/quick_expense.png",
  "/shortcuts/quick_note.png",
  "/shortcuts/deliveries_today.png",
  "/shortcuts/calendar.png",
  "/shortcuts/employees.png",
  "/shortcuts/expenses.png",
  "/shortcuts/stats.png",
  "/shortcuts/inventory.png",
  "/shortcuts/customers.png",
  "/shortcuts/search.png",
  "/shortcuts/cloud_sync.png",
  "/shortcuts/open_order.png",
];

const OFFLINE_VITE_CLIENT_STUB = `
export class ErrorOverlay extends HTMLElement {}
export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    decline() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
}
export function injectQuery(id) { return id; }
export function updateStyle(id, css) {
  try {
    if (typeof document === "undefined") return;
    let el = document.querySelector('style[data-vite-dev-id="' + id + '"]');
    if (!el) {
      el = document.createElement("style");
      el.setAttribute("data-vite-dev-id", id);
      document.head.appendChild(el);
    }
    el.textContent = css || "";
  } catch {}
}
export function removeStyle(id) {
  try {
    const el = document.querySelector('style[data-vite-dev-id="' + id + '"]');
    if (el) el.remove();
  } catch {}
}
export default {};
`;

function isDeviceOffline() {
  return typeof navigator !== "undefined" && navigator.onLine === false;
}

async function verifySwConnectivity(timeoutMs = 2500) {
  if (typeof navigator !== "undefined" && navigator.onLine === true) {
    return true;
  }
  try {
    const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
    try {
      const res = await fetch(`/api/health?t=${Date.now()}`, {
        method: "GET",
        cache: "no-store",
        ...(controller ? { signal: controller.signal } : {}),
      });
      if (timer) clearTimeout(timer);
      if (res && res.ok) return true;
    } finally {
      if (timer) clearTimeout(timer);
    }
  } catch {}
  return false;
}

function isHtmlContentType(resp) {
  if (!resp || !resp.headers) return false;
  return (resp.headers.get("content-type") || "").toLowerCase().includes("text/html");
}

function isScriptOrStylePath(pathname) {
  return /\.(?:js|mjs|ts|tsx|jsx|css)(?:$|\?)/i.test(pathname);
}

function isViteDevOrMutableModule(url) {
  const p = url.pathname;
  return (
    p.startsWith("/@vite/") ||
    p.startsWith("/@react-refresh") ||
    p.startsWith("/@id/") ||
    p.startsWith("/@fs/") ||
    p.startsWith("/node_modules/") ||
    /\.(?:ts|tsx|jsx)(?:$|\?)/i.test(p) ||
    url.searchParams.has("t") ||
    url.searchParams.has("import") ||
    (url.searchParams.has("v") && !p.startsWith("/custom-app-icon") && !p.startsWith("/manifest") && !p.startsWith("/logo.png"))
  );
}

async function precacheProductionBundleAssets(cache) {
  try {
    // 1. Precache self-contained production PWA shell
    try {
      const shellRes = await fetch("/pwa-shell", { credentials: "same-origin" }).catch(() => null);
      if (shellRes && shellRes.ok && isHtmlContentType(shellRes)) {
        await cache.put("/pwa-shell", shellRes.clone());
        await cache.put("/offline-shell.html", shellRes.clone());
        await cache.put("/index.html", shellRes.clone());
        await cache.put("/", shellRes.clone());
        console.log("[SW] Self-contained PWA shell cached successfully");
      }
    } catch (e) {
      console.warn("[SW] PWA shell caching error:", e);
    }

    // 2. Precache all compiled production JS and CSS bundles
    const res = await fetch("/api/pwa-manifest-assets", { cache: "no-store" }).catch(() => null);
    if (!res || !res.ok) return;
    const data = await res.json().catch(() => null);
    const list = Array.isArray(data?.assets) ? data.assets : [];
    console.log("[SW] Pre-caching production bundle assets:", list.length);
    await Promise.allSettled(
      list.map(async (assetUrl) => {
        if (!assetUrl || typeof assetUrl !== "string") return;
        try {
          const req = new Request(assetUrl, { credentials: "same-origin" });
          const existing = await cache.match(req);
          if (existing && !isHtmlContentType(existing)) return;
          const resp = await fetch(req).catch(() => null);
          if (resp && resp.ok && !isHtmlContentType(resp)) {
            await cache.put(req, resp.clone());
          }
        } catch {}
      })
    );
  } catch (err) {
    console.warn("[SW] Production assets precache error:", err);
  }
}

// Shared IndexedDB helpers for headless background synchronization
function openSyncDB() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("IndexedDB unavailable"));
      return;
    }
    const req = indexedDB.open(BG_SYNC_DB_NAME, 1);
    req.onupgradeneeded = (event) => {
      const db = event.target.result;
      if (!db.objectStoreNames.contains(BG_SYNC_STORE_NAME)) {
        db.createObjectStore(BG_SYNC_STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function idbGet(key) {
  try {
    const db = await openSyncDB();
    return await new Promise((resolve) => {
      const tx = db.transaction(BG_SYNC_STORE_NAME, "readonly");
      const req = tx.objectStore(BG_SYNC_STORE_NAME).get(key);
      req.onsuccess = () => resolve(req.result ?? null);
      req.onerror = () => resolve(null);
      tx.oncomplete = () => { try { db.close(); } catch {} };
      tx.onerror = () => { try { db.close(); } catch {} };
    });
  } catch {
    return null;
  }
}

let __cachedOtaState = undefined;
let __cachedOtaStateAt = 0;
async function getCachedOtaState() {
  const now = Date.now();
  if (__cachedOtaState !== undefined && now - __cachedOtaStateAt < 30000) {
    return __cachedOtaState;
  }
  const val = await idbGet("ota_update_state");
  __cachedOtaState = val;
  __cachedOtaStateAt = now;
  return val;
}

async function idbSet(key, value) {
  if (key === "ota_update_state") {
    __cachedOtaState = value;
    __cachedOtaStateAt = Date.now();
  }
  try {
    const db = await openSyncDB();
    return await new Promise((resolve) => {
      const tx = db.transaction(BG_SYNC_STORE_NAME, "readwrite");
      tx.objectStore(BG_SYNC_STORE_NAME).put(value, key);
      tx.oncomplete = () => { try { db.close(); } catch {} resolve(true); };
      tx.onerror = () => { try { db.close(); } catch {} resolve(false); };
    });
  } catch {
    return false;
  }
}

async function idbDelete(key) {
  if (key === "ota_update_state") {
    __cachedOtaState = null;
    __cachedOtaStateAt = Date.now();
  }
  try {
    const db = await openSyncDB();
    return await new Promise((resolve) => {
      const tx = db.transaction(BG_SYNC_STORE_NAME, "readwrite");
      tx.objectStore(BG_SYNC_STORE_NAME).delete(key);
      tx.oncomplete = () => { try { db.close(); } catch {} resolve(true); };
      tx.onerror = () => { try { db.close(); } catch {} resolve(false); };
    });
  } catch {
    return false;
  }
}

function isWifiConditionSatisfied(cfg) {
  if (!cfg || !cfg.wifiOnlySync) return true;
  const nav = self.navigator;
  if (!nav) return true;
  const conn = nav.connection || nav.mozConnection || nav.webkitConnection;
  if (!conn) return true;
  return conn.type !== "cellular";
}

async function notifyClientsOfTokenRefresh(updatedAuth) {
  try {
    const clients = await self.clients.matchAll({ includeUncontrolled: true, type: "window" });
    for (const client of clients) {
      client.postMessage({
        type: "AUTH_TOKEN_REFRESHED",
        accessToken: updatedAuth.accessToken,
        expiresAt: updatedAuth.expiresAt,
        refreshToken: updatedAuth.refreshToken || null,
      });
    }
  } catch {}
}

async function fetchWithTimeoutSW(url, options, timeoutMs = 12000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function refreshAccessTokenInSW(auth, forceRefresh = false) {
  if (!auth) return null;
  const now = Date.now();
  const isUnexpired = Boolean(auth.accessToken && auth.expiresAt && now < auth.expiresAt);
  if (!forceRefresh && isUnexpired) {
    return auth.accessToken;
  }
  if (!auth.refreshToken || !auth.clientId) {
    return !forceRefresh && isUnexpired ? auth.accessToken : null;
  }
  if (typeof self.navigator !== "undefined" && self.navigator.onLine === false) {
    return !forceRefresh && isUnexpired ? auth.accessToken : null;
  }

  const rawUrls = Array.isArray(auth.serverUrls) ? auth.serverUrls.slice() : [];
  const seenUrls = new Set();
  const urls = [];
  const pushUniqueUrl = (u) => {
    const normalized = String(u || "").trim().replace(/\/+$/, "");
    if (seenUrls.has(normalized)) return;
    seenUrls.add(normalized);
    urls.push(normalized);
  };
  if (self.location && self.location.origin && !self.location.origin.includes("localhost")) {
    pushUniqueUrl("");
    pushUniqueUrl(self.location.origin);
  }
  for (const u of rawUrls) {
    if (typeof u === "string" && u.startsWith("http")) {
      pushUniqueUrl(u);
    }
  }

  const sentRefreshToken = String(auth.refreshToken).trim();

  for (const baseUrl of urls) {
    try {
      const endpoint = baseUrl ? `${baseUrl}/api/oauth/exchange` : "/api/oauth/exchange";
      const res = await fetchWithTimeoutSW(
        endpoint,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            client_id: auth.clientId,
            client_secret: auth.clientSecret || "",
            refresh_token: sentRefreshToken,
            grant_type: "refresh_token",
          }),
        },
        12000
      );
      if (res.ok) {
        const data = await res.json();
        if (data && data.access_token) {
          const expiresIn = Number(data.expires_in) || 3600;
          const rotatedRefresh =
            typeof data.refresh_token === "string" && data.refresh_token.trim()
              ? data.refresh_token.trim()
              : sentRefreshToken;
          const updatedAuth = {
            ...auth,
            accessToken: data.access_token,
            refreshToken: rotatedRefresh,
            permanentlyConnected: true,
            expiresAt: Date.now() + Math.max(60, expiresIn - 480) * 1000,
            updatedAt: Date.now(),
          };
          await idbSet("auth", updatedAuth);
          await notifyClientsOfTokenRefresh(updatedAuth);
          return data.access_token;
        }
      }
    } catch {}
  }

  try {
    const params = new URLSearchParams({
      refresh_token: sentRefreshToken,
      client_id: auth.clientId,
      grant_type: "refresh_token",
    });
    if (auth.clientSecret) {
      params.append("client_secret", auth.clientSecret);
    }
    const res = await fetchWithTimeoutSW(
      "https://oauth2.googleapis.com/token",
      {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: params.toString(),
      },
      15000
    );
    const data = await res.json().catch(() => null);
    if (data && data.access_token) {
      const expiresIn = Number(data.expires_in) || 3600;
      const rotatedRefresh =
        typeof data.refresh_token === "string" && data.refresh_token.trim()
          ? data.refresh_token.trim()
          : sentRefreshToken;
      const updatedAuth = {
        ...auth,
        accessToken: data.access_token,
        refreshToken: rotatedRefresh,
        permanentlyConnected: true,
        expiresAt: Date.now() + Math.max(60, expiresIn - 480) * 1000,
        updatedAt: Date.now(),
      };
      await idbSet("auth", updatedAuth);
      await notifyClientsOfTokenRefresh(updatedAuth);
      return data.access_token;
    } else if (
      data &&
      data.error === "invalid_grant" &&
      (typeof self.navigator === "undefined" || self.navigator.onLine !== false)
    ) {
      // Re-read IDB so we never wipe a refresh token that another tab or native worker just rotated
      const latestAuth = await idbGet("auth").catch(() => null);
      const latestRefresh = String(latestAuth?.refreshToken || "").trim();
      if (latestRefresh && latestRefresh !== sentRefreshToken) {
        return latestAuth?.accessToken || null;
      }
      await idbSet("auth", {
        ...(latestAuth || auth),
        accessToken: null,
        refreshToken: null,
        expiresAt: 0,
        permanentlyConnected: true,
        updatedAt: Date.now(),
      });
      return null;
    }
  } catch {}

  return !forceRefresh && isUnexpired ? auth.accessToken : null;
}

function dataUrlToUint8Array(dataUrl) {
  try {
    const raw = String(dataUrl || "");
    const commaIdx = raw.indexOf(",");
    const b64 = commaIdx >= 0 ? raw.slice(commaIdx + 1) : raw;
    const binary = atob(b64);
    const len = binary.length;
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  } catch {
    return null;
  }
}

function uint8ArrayToDataUrl(bytes, mimeType = "image/png") {
  try {
    if (!bytes || !bytes.byteLength) return "";
    const chunkSize = 8192;
    let binary = "";
    for (let i = 0; i < bytes.byteLength; i += chunkSize) {
      const slice = bytes.subarray(i, Math.min(i + chunkSize, bytes.byteLength));
      binary += String.fromCharCode.apply(null, slice);
    }
    return `data:${mimeType};base64,${btoa(binary)}`;
  } catch {
    return "";
  }
}

let swLogoDataUrlCache = null;
let swLogoDataUrlVersion = "";
let swBadgeDataUrlCache = null;
let swBadgeDataUrlVersion = "";

function clearSwLogoMemoryCache() {
  swLogoDataUrlCache = null;
  swLogoDataUrlVersion = "";
  swBadgeDataUrlCache = null;
  swBadgeDataUrlVersion = "";
}

async function readStaticAssetAsDataUrl(assetPath) {
  try {
    let resp = await caches.match(assetPath, { ignoreSearch: true });
    if ((!resp || !resp.ok) && !isDeviceOffline()) {
      resp = await fetch(assetPath, { credentials: "same-origin" }).catch(() => null);
      if (resp && resp.ok) {
        const clone = resp.clone();
        caches.open(CACHE_NAME).then((c) => c.put(assetPath, clone)).catch(() => {});
      }
    }
    if (resp && resp.ok && !isHtmlContentType(resp)) {
      const contentType = resp.headers.get("content-type") || "image/png";
      if (contentType.toLowerCase().startsWith("image/")) {
        const buf = await resp.arrayBuffer();
        const dataUrl = uint8ArrayToDataUrl(new Uint8Array(buf), contentType.split(";")[0].trim());
        if (dataUrl) return dataUrl;
      }
    }
  } catch {}
  return "";
}

async function getSwNotificationLogoUrl() {
  try {
    const meta = await idbGet("custom_app_logo_meta");
    const ver = String((meta && meta.updatedAt) || "default");
    if (swLogoDataUrlCache && swLogoDataUrlVersion === ver) {
      return swLogoDataUrlCache;
    }

    const notifPng = await idbGet("custom_app_logo_notif_png");
    if (typeof notifPng === "string" && notifPng.startsWith("data:image/")) {
      swLogoDataUrlCache = notifPng;
      swLogoDataUrlVersion = ver;
      return notifPng;
    }

    const pngData = await idbGet("custom_app_logo_png");
    if (typeof pngData === "string" && pngData.startsWith("data:image/")) {
      swLogoDataUrlCache = pngData;
      swLogoDataUrlVersion = ver;
      return pngData;
    }

    const cachedStaticDataUrl = await readStaticAssetAsDataUrl("/pwa-192x192.png");
    if (cachedStaticDataUrl) {
      swLogoDataUrlCache = cachedStaticDataUrl;
      swLogoDataUrlVersion = ver;
      return cachedStaticDataUrl;
    }
  } catch {}
  return "/pwa-192x192.png";
}

async function getSwNotificationBadgeUrl() {
  try {
    const meta = await idbGet("custom_app_logo_meta");
    const ver = `${meta && meta.hasCustomLogo ? "custom" : "default"}:${String((meta && meta.updatedAt) || "0")}`;
    if (swBadgeDataUrlCache && swBadgeDataUrlVersion === ver) {
      return swBadgeDataUrlCache;
    }

    if (meta && meta.hasCustomLogo) {
      const badgePng = await idbGet("custom_app_logo_badge_png");
      if (typeof badgePng === "string" && badgePng.startsWith("data:image/")) {
        swBadgeDataUrlCache = badgePng;
        swBadgeDataUrlVersion = ver;
        return badgePng;
      }
      if (meta.maskVersion === 2) {
        const customMask = await idbGet("custom_user_logo_mask_v2");
        if (typeof customMask === "string" && customMask.startsWith("data:image/")) {
          swBadgeDataUrlCache = customMask;
          swBadgeDataUrlVersion = ver;
          return customMask;
        }
      }
    }

    const staticLogoDataUrl = await readStaticAssetAsDataUrl("/logo.png");
    if (staticLogoDataUrl) {
      swBadgeDataUrlCache = staticLogoDataUrl;
      swBadgeDataUrlVersion = ver;
      return staticLogoDataUrl;
    }
  } catch {}
  return "/logo.png";
}

function buildSwProgressBar(progress, isError = false, isDeferred = false, deferredReason = "") {
  const pct = Math.max(0, Math.min(100, Math.round(Number(progress) || 0)));
  const totalSlots = 12;
  const filled = Math.round((pct / 100) * totalSlots);
  const bar = `${"▰".repeat(filled)}${"▱".repeat(totalSlots - filled)}`;
  if (isError) return `⚠️ ${bar}  ${pct}%`;
  if (isDeferred) {
    if (deferredReason === "offline") return `⏳ ${bar}  بانتظار الإنترنت`;
    if (deferredReason === "waiting-wifi") return `⏳ ${bar}  بانتظار الواي فاي`;
    return `⏳ ${bar}  مؤجلة مؤقتاً`;
  }
  if (pct >= 100) return `✨ ${bar}  100% مكتمل`;
  return `⚡ ${bar}  ${pct}%`;
}

async function showSwSyncProgress(cfg, progress, title, message, ongoing = true, isError = false, isDeferred = false, deferredReason = "", isManualTest = false) {
  try {
    try {
      const openClients = await self.clients.matchAll({ includeUncontrolled: true, type: "window" });
      openClients.forEach((client) => {
        client.postMessage({
          type: "BACKGROUND_SYNC_PROGRESS",
          progress: Math.max(0, Math.min(100, Math.round(Number(progress) || 0))),
          message: String(message || ""),
          ongoing: Boolean(ongoing),
          isError: Boolean(isError),
          isDeferred: Boolean(isDeferred),
          isManualTest: Boolean(isManualTest),
        });
      });
    } catch {}
    if (cfg && cfg.showSyncProgressNotification === false) return;
    if (typeof Notification !== "undefined" && Notification.permission && Notification.permission !== "granted") {
      return;
    }
    if (!self.registration || typeof self.registration.showNotification !== "function") {
      return;
    }
    const bar = buildSwProgressBar(progress, isError, isDeferred, deferredReason);
    const [iconUrl, badgeUrl] = await Promise.all([
      getSwNotificationLogoUrl(),
      getSwNotificationBadgeUrl(),
    ]);
    await self.registration.showNotification(title, {
      body: `${bar}\n${message}`,
      icon: iconUrl,
      badge: badgeUrl,
      tag: "andrew-cloud-sync-progress",
      renotify: !ongoing || isError || isDeferred,
      silent: ongoing && !isError && !isDeferred,
      requireInteraction: false,
      data: { type: "cloud_sync" },
    });
  } catch {}
}

function swParseSafeTimestamp(val) {
  if (!val) return 0;
  if (typeof val === "number") return isFinite(val) && val > 1000 ? val : 0;
  const str = String(val).trim();
  if (!str) return 0;
  const num = Number(str);
  if (!isNaN(num) && num > 1000 && /^\d+$/.test(str)) return num;
  const ms = Date.parse(str);
  return isNaN(ms) || ms <= 1000 ? 0 : ms;
}

function swGetRecordEffectiveTime(item) {
  if (!item || typeof item !== "object") return 0;
  const candidates = [
    item.lastModified,
    item.updatedAt,
    item.modifiedAt,
    item.lastUpdated,
    item.soldDate,
    item.completedAt,
    item.deliveredAt,
    item.date,
    item.receivedDate,
    item.createdAt,
    item.timestamp,
    item.joinDate,
  ];
  let best = 0;
  for (const c of candidates) {
    const t = swParseSafeTimestamp(c);
    if (t > best) best = t;
  }
  const arrays = ["history", "transactions", "payrollHistory", "movements", "auditLog", "instances"];
  for (const key of arrays) {
    if (Array.isArray(item[key])) {
      for (const entry of item[key]) {
        if (entry && typeof entry === "object") {
          const et = Math.max(
            swParseSafeTimestamp(entry.lastModified),
            swParseSafeTimestamp(entry.date),
            swParseSafeTimestamp(entry.timestamp),
            swParseSafeTimestamp(entry.createdAt),
            swParseSafeTimestamp(entry.soldDate)
          );
          if (et > best) best = et;
        }
      }
    }
  }
  return best;
}

function swMergeRecordDetails(primary, secondary) {
  const out = { ...secondary, ...primary };
  const stripPlaceholder = "[STRIPPED_FOR_DATA_SAVER]";
  if (out.imageUrl === stripPlaceholder && secondary?.imageUrl && secondary.imageUrl !== stripPlaceholder) {
    out.imageUrl = secondary.imageUrl;
  }
  if (out.thumbnailUrl === stripPlaceholder && secondary?.thumbnailUrl && secondary.thumbnailUrl !== stripPlaceholder) {
    out.thumbnailUrl = secondary.thumbnailUrl;
  }
  if (out.originalUrl === stripPlaceholder && secondary?.originalUrl && secondary.originalUrl !== stripPlaceholder) {
    out.originalUrl = secondary.originalUrl;
  }
  const mergeNestedById = (a, b, fallbackKey) => {
    const arrA = Array.isArray(a) ? a : [];
    const arrB = Array.isArray(b) ? b : [];
    if (arrA.length === 0 && arrB.length === 0) return undefined;
    const m = new Map();
    for (const row of [...arrB, ...arrA]) {
      if (!row || typeof row !== "object") continue;
      const key = row.id ? String(row.id) : `${row[fallbackKey] || ""}_${row.amount || row.quantity || ""}_${row.type || row.action || ""}`;
      m.set(key, row);
    }
    return Array.from(m.values());
  };
  const h = mergeNestedById(primary?.history, secondary?.history, "date");
  if (h) out.history = h;
  const tx = mergeNestedById(primary?.transactions, secondary?.transactions, "date");
  if (tx) out.transactions = tx;
  const ph = mergeNestedById(primary?.payrollHistory, secondary?.payrollHistory, "date");
  if (ph) out.payrollHistory = ph;
  const mv = mergeNestedById(primary?.movements, secondary?.movements, "date");
  if (mv) out.movements = mv;
  if (Array.isArray(primary?.absenceDates) || Array.isArray(secondary?.absenceDates)) {
    out.absenceDates = Array.from(new Set([...(secondary?.absenceDates || []), ...(primary?.absenceDates || [])]));
  }
  return out;
}

function mergeArrayById(localArr, cloudArr, cloudBackupTime = 0) {
  const map = new Map();
  if (Array.isArray(cloudArr)) {
    for (const item of cloudArr) {
      if (item && item.id !== undefined) {
        map.set(String(item.id), item);
      }
    }
  }
  if (Array.isArray(localArr)) {
    for (const item of localArr) {
      if (!item || item.id === undefined) continue;
      const id = String(item.id);
      const existing = map.get(id);
      if (!existing) {
        map.set(id, item);
      } else {
        const lRaw = swGetRecordEffectiveTime(item);
        const cRaw = swGetRecordEffectiveTime(existing);
        let chooseLocal = true;
        if (cRaw > lRaw) {
          chooseLocal = false;
        } else if (cRaw === 0 && lRaw === 0) {
          chooseLocal = true;
        } else if (cRaw === 0 && lRaw > 0 && cloudBackupTime > lRaw) {
          // Older app uploaded without timestamps AFTER this local edit -> keep old-app edit safely
          chooseLocal = false;
        }
        map.set(id, chooseLocal ? swMergeRecordDetails(item, existing) : swMergeRecordDetails(existing, item));
      }
    }
  }
  return Array.from(map.values());
}

function swFilterClearedSafe(items, clearIso, backupTimestampMs = 0) {
  if (!Array.isArray(items) || !clearIso) return items;
  const clearTime = swParseSafeTimestamp(clearIso);
  if (!clearTime) return items;
  if (backupTimestampMs > clearTime) {
    // Only filter items with explicit timestamp <= clearTime; keep undated old-app items
    return items.filter((item) => {
      const t = swGetRecordEffectiveTime(item);
      if (t === 0) return true;
      return t > clearTime;
    });
  }
  return items.filter((item) => {
    const t = swGetRecordEffectiveTime(item);
    return t > clearTime;
  });
}

function mergeCloudSnapshot(localData, cloudData) {
  const collections = [
    "orders",
    "notes",
    "employees",
    "inventory",
    "expenses",
    "sales",
    "customers",
    "notifications",
    "heldOrders",
    "galleryItems",
  ];
  const cloudBackupTime = swParseSafeTimestamp(cloudData?.timestamp);
  const localBackupTime = swParseSafeTimestamp(localData?.timestamp);

  const lClears = localData?.settings?.collectionsClears || {};
  const cClears = cloudData?.settings?.collectionsClears || {};
  const mergedClears = { ...cClears };
  for (const col of Object.keys(lClears)) {
    const lt = swParseSafeTimestamp(lClears[col]);
    const ct = swParseSafeTimestamp(cClears[col]);
    if (lt >= ct) mergedClears[col] = lClears[col];
  }

  const merged = {};
  for (const col of collections) {
    const cleanLocal = swFilterClearedSafe(localData?.[col], mergedClears[col], localBackupTime);
    const cleanCloud = swFilterClearedSafe(cloudData?.[col], mergedClears[col], cloudBackupTime);
    if (col === "galleryItems" && (!Array.isArray(cleanCloud) || cleanCloud.length === 0) && Array.isArray(cleanLocal) && cleanLocal.length > 0) {
      merged[col] = cleanLocal;
    } else {
      merged[col] = mergeArrayById(cleanLocal, cleanCloud, cloudBackupTime);
    }
  }

  const mergedSettings =
    cloudBackupTime > localBackupTime && cloudData?.settings
      ? { ...(localData?.settings || {}), ...cloudData.settings }
      : { ...(cloudData?.settings || {}), ...(localData?.settings || {}) };
  if (Object.keys(mergedClears).length > 0) {
    mergedSettings.collectionsClears = mergedClears;
  }
  merged.settings = mergedSettings;
  merged.version = 4;
  merged.timestamp = new Date().toISOString();
  return merged;
}

async function swFetchWithTimeoutAndRetry(url, options = {}, timeoutMs = 45000, maxAttempts = 4) {
  let lastError = null;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    if (isDeviceOffline() && !(await verifySwConnectivity(1800))) {
      throw new Error("OFFLINE");
    }
    const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
    try {
      const res = await fetch(url, {
        ...options,
        ...(controller ? { signal: controller.signal } : {}),
      });
      if (timer) clearTimeout(timer);
      if (res.status === 401) return res;
      if (res.status === 408 || res.status === 429 || res.status >= 500) {
        if (attempt < maxAttempts - 1) {
          const delay = Math.min(12000, 1000 * Math.pow(2, attempt)) + Math.floor(Math.random() * 400);
          await new Promise((r) => setTimeout(r, delay));
          continue;
        }
      }
      return res;
    } catch (err) {
      if (timer) clearTimeout(timer);
      lastError = err;
      if (attempt < maxAttempts - 1) {
        const delay = Math.min(12000, 1200 * Math.pow(2, attempt)) + Math.floor(Math.random() * 400);
        await new Promise((r) => setTimeout(r, delay));
      }
    }
  }
  throw lastError || new Error("NETWORK_ERROR");
}

async function uploadSnapshotResumableInSw(token, existingFileId, finalContent, onProgress) {
  const bytes = new TextEncoder().encode(finalContent);
  const totalBytes = bytes.byteLength;
  const initUrl = existingFileId
    ? `https://www.googleapis.com/upload/drive/v3/files/${existingFileId}?uploadType=resumable`
    : "https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable";

  const initRes = await swFetchWithTimeoutAndRetry(
    initUrl,
    {
      method: existingFileId ? "PATCH" : "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json; charset=UTF-8",
        "X-Upload-Content-Type": "application/json",
        "X-Upload-Content-Length": String(totalBytes),
      },
      body: JSON.stringify({
        name: BACKUP_FILENAME,
        mimeType: "application/json",
        modifiedTime: new Date().toISOString(),
      }),
    },
    30000,
    3
  );

  if (initRes.status === 401) throw new Error("UNAUTHORIZED");
  const sessionUri = initRes.headers.get("Location") || initRes.headers.get("location");
  if (!initRes.ok || !sessionUri) {
    throw new Error(`RESUMABLE_INIT_FAILED_${initRes.status}`);
  }

  const chunkSize = 256 * 1024;
  let offset = 0;

  while (offset < totalBytes) {
    const end = Math.min(offset + chunkSize, totalBytes);
    const chunk = bytes.slice(offset, end);
    let chunkUploaded = false;

    for (let attempt = 0; attempt < 5; attempt++) {
      try {
        const putRes = await swFetchWithTimeoutAndRetry(
          sessionUri,
          {
            method: "PUT",
            headers: {
              "Content-Type": "application/json",
              "Content-Range": `bytes ${offset}-${end - 1}/${totalBytes}`,
            },
            body: chunk,
          },
          55000,
          2
        );
        if (putRes.status === 401) throw new Error("UNAUTHORIZED");
        if (putRes.status === 200 || putRes.status === 201) {
          if (onProgress) await onProgress(95, "جاري تثبيت النسخة السحابية على Google Drive...");
          return;
        }
        if (putRes.status === 308) {
          const rangeHeader = putRes.headers.get("Range") || putRes.headers.get("range");
          const match = rangeHeader && /bytes=0-(\d+)/.exec(rangeHeader);
          offset = match ? Number(match[1]) + 1 : end;
          const pct = Math.min(94, 76 + Math.round((offset / totalBytes) * 18));
          if (onProgress) await onProgress(pct, `جاري الرفع المجزأ (${Math.round((offset / totalBytes) * 100)}%)...`);
          chunkUploaded = true;
          break;
        }
      } catch (err) {
        if (err && err.message === "UNAUTHORIZED") throw err;
        // Probe offset
        try {
          const statusRes = await swFetchWithTimeoutAndRetry(
            sessionUri,
            {
              method: "PUT",
              headers: { "Content-Range": `bytes */${totalBytes}` },
            },
            20000,
            1
          );
          if (statusRes.status === 200 || statusRes.status === 201) return;
          if (statusRes.status === 308) {
            const r = statusRes.headers.get("Range") || statusRes.headers.get("range");
            const m = r && /bytes=0-(\d+)/.exec(r);
            if (m) {
              offset = Number(m[1]) + 1;
              chunkUploaded = true;
              break;
            }
          }
        } catch {}
      }
      await new Promise((r) => setTimeout(r, Math.min(8000, 1200 * (attempt + 1))));
    }

    if (!chunkUploaded) {
      throw new Error("RESUMABLE_CHUNK_FAILED");
    }
  }
}

async function uploadSnapshotViaDrive(token, payloadJson, onProgress) {
  if (onProgress) await onProgress(36, "جاري فحص النسخة السحابية على Google Drive...");
  const searchParams = new URLSearchParams({
    q: `name = '${BACKUP_FILENAME}' and trashed = false`,
    fields: "files(id, name, modifiedTime)",
    orderBy: "modifiedTime desc",
    spaces: "drive",
  });
  const searchRes = await swFetchWithTimeoutAndRetry(
    `https://www.googleapis.com/drive/v3/files?${searchParams}`,
    { headers: { Authorization: `Bearer ${token}` } },
    35000,
    4
  );
  if (searchRes.status === 401) {
    throw new Error("UNAUTHORIZED");
  }
  let existingFileId = null;
  let cloudData = null;
  if (searchRes.ok) {
    const searchData = await searchRes.json();
    if (searchData.files && searchData.files.length > 0) {
      existingFileId = searchData.files[0].id;
      if (onProgress) await onProgress(55, "جاري تنزيل ودمج تعديلات السحابة والإصدارات السابقة...");
      try {
        const dlRes = await swFetchWithTimeoutAndRetry(
          `https://www.googleapis.com/drive/v3/files/${existingFileId}?alt=media`,
          { headers: { Authorization: `Bearer ${token}` } },
          60000,
          4
        );
        if (dlRes.status === 401) throw new Error("UNAUTHORIZED");
        if (dlRes.ok) {
          cloudData = await dlRes.json();
        }
      } catch (dlErr) {
        if (dlErr && dlErr.message === "UNAUTHORIZED") throw dlErr;
      }
    }
  }

  let finalContent = payloadJson;
  let parsedLocal = {};
  try {
    parsedLocal = JSON.parse(payloadJson || "{}");
  } catch {
    parsedLocal = {};
  }
  if (cloudData && typeof cloudData === "object") {
    finalContent = JSON.stringify(mergeCloudSnapshot(parsedLocal, cloudData));
  }

  if (onProgress) await onProgress(76, "جاري رفع النسخة المدمجة بأمان...");

  const byteLen = new TextEncoder().encode(finalContent).byteLength;
  if (byteLen > 240 * 1024) {
    try {
      await uploadSnapshotResumableInSw(token, existingFileId, finalContent, onProgress);
      return finalContent;
    } catch (resumableErr) {
      if (resumableErr && resumableErr.message === "UNAUTHORIZED") throw resumableErr;
      // Fallback to multipart retry below
    }
  }

  const form = new FormData();
  form.append(
    "metadata",
    new Blob(
      [
        JSON.stringify({
          name: BACKUP_FILENAME,
          mimeType: "application/json",
          modifiedTime: new Date().toISOString(),
        }),
      ],
      { type: "application/json" }
    )
  );
  form.append("file", new Blob([finalContent], { type: "application/json" }));

  const uploadUrl = existingFileId
    ? `https://www.googleapis.com/upload/drive/v3/files/${existingFileId}?uploadType=multipart`
    : "https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart";

  if (onProgress) await onProgress(86, "جاري رفع الحزمة السحابية إلى Google Drive...");

  const uploadRes = await swFetchWithTimeoutAndRetry(
    uploadUrl,
    {
      method: existingFileId ? "PATCH" : "POST",
      headers: { Authorization: `Bearer ${token}` },
      body: form,
    },
    65000,
    4
  );

  if (uploadRes.status === 401) {
    throw new Error("UNAUTHORIZED");
  }
  if (!uploadRes.ok) {
    throw new Error(`UPLOAD_FAILED_${uploadRes.status}`);
  }
  if (onProgress) await onProgress(96, "جاري تأكيد حفظ النسخة السحابية...");
  return finalContent;
}

function isSwScheduleDue(cfg, forceSync) {
  if (forceSync) return true;
  if (!cfg) return false;
  if (cfg.syncFrequency === "manual") return false;
  if (cfg.deferredSyncDue) return true;
  if (cfg.syncFrequency === "startup") return false;
  const now = Date.now();
  const last = Number(cfg.lastAutoSync || 0);
  const elapsed = now - last;
  if (cfg.syncFrequency === "daily") return elapsed >= 24 * 60 * 60 * 1000;
  if (cfg.syncFrequency === "hourly") return elapsed >= 60 * 60 * 1000;
  // realtime
  if (cfg.pendingSync) return true;
  return elapsed >= 15 * 60 * 1000;
}

async function markSwSyncDeferred(cfg, reason = "offline") {
  const now = Date.now();
  const prevReason = cfg?.deferredReason || "";
  const prevAt = Number(cfg?.deferredSyncAt || 0);
  const isRealtime = !cfg?.syncFrequency || cfg.syncFrequency === "realtime";

  await idbSet("config", {
    ...(cfg || {}),
    deferredSyncDue: true,
    deferredSyncAt: now,
    deferredReason: reason,
    pendingSync: isRealtime,
    updatedAt: now,
  });
  try {
    if (self.registration && self.registration.sync) {
      await self.registration.sync.register("andrew-auto-sync");
    }
  } catch {}

  // Avoid repeatedly spamming identical token_retry/offline banners every few minutes
  if (reason === prevReason && now - prevAt < 60 * 60 * 1000 && (reason === "token_retry" || reason === "auth_retry")) {
    return;
  }

  let msg = "";
  if (reason === "waiting-wifi") {
    msg = "بانتظار شبكة الواي فاي — تم حفظ الجدولة وستبدأ المزامنة تلقائياً فور توفر الواي فاي.";
  } else if (reason === "token_retry" || reason === "auth_retry") {
    msg = "بانتظار استكمال تصريح السحابة — سيتم استئناف المزامنة تلقائياً فور فتح التطبيق.";
  } else if (reason === "network_retry") {
    msg = "استجابة السحابة بطيئة — تم حفظ التعديلات في طابور المزامنة لإعادة المحاولة تلقائياً.";
  } else if (reason !== "offline") {
    msg = "تم حفظ جدولة المزامنة السحابية وستنطلق فور توفر خادم السحابة.";
  } else {
    msg = "لا يوجد اتصال بالإنترنت حالياً — تم حفظ الجدولة وستبدأ المزامنة تلقائياً فور عودة الشبكة.";
  }

  await showSwSyncProgress(
    cfg,
    0,
    "⏳ أندرو • المزامنة السحابية مؤجلة",
    msg,
    false,
    false,
    true,
    reason,
    false
  );
}

async function dismissSwProgressNotif() {
  try {
    if (self.registration && typeof self.registration.getNotifications === "function") {
      const notifs = await self.registration.getNotifications({ tag: "andrew-cloud-sync-progress" });
      notifs.forEach((n) => n.close());
    }
  } catch {}
}

async function handleBackgroundCloudSync(messageType, forceSync = false) {
  const clients = await self.clients.matchAll({ includeUncontrolled: true, type: "window" });
  const cfg = await idbGet("config");

  if (!forceSync && cfg && cfg.syncFrequency === "manual") {
    return;
  }

  const scheduleDue = isSwScheduleDue(cfg, forceSync);
  if (!scheduleDue) {
    return;
  }

  const swOnline = await verifySwConnectivity(2500);
  if (!swOnline) {
    if (clients.length === 0 || messageType === "TRIGGER_PERIODIC_CLOUD_SYNC" || messageType === "TRIGGER_BACKGROUND_CLOUD_SYNC") {
      await markSwSyncDeferred(cfg, "offline");
    }
    return;
  }

  if (!forceSync && !isWifiConditionSatisfied(cfg)) {
    if (clients.length === 0 || messageType === "TRIGGER_PERIODIC_CLOUD_SYNC" || messageType === "TRIGGER_BACKGROUND_CLOUD_SYNC") {
      await markSwSyncDeferred(cfg, "waiting-wifi");
    }
    return;
  }

  if (clients.length > 0 && messageType !== "RUN_SILENT_SYNC_NOW") {
    if (messageType === "TRIGGER_ACTIVATE_CLOUD_SYNC") {
      // Foreground window handles its own startup sync schedule
      return;
    }
    clients.forEach((client) => {
      client.postMessage({ type: messageType });
    });
    return;
  }

  // Headless closed-app sync using persisted auth & latest/pending snapshot (or empty skeleton to pull old-app cloud data)
  const [auth, pendingPayload, latestPayload] = await Promise.all([
    idbGet("auth"),
    idbGet("payload"),
    idbGet("latest_payload"),
  ]);

  if (!auth || (!auth.accessToken && !auth.refreshToken)) {
    return;
  }

  const isManualTest = Boolean(forceSync);
  await showSwSyncProgress(cfg, 12, "⚡ أندرو • المزامنة السحابية في الخلفية", "تهيئة الاتصال وتجديد الجلسة تلقائياً...", true, false, false, "", isManualTest);

  const activePayload =
    pendingPayload && pendingPayload.json
      ? pendingPayload
      : latestPayload && latestPayload.json
      ? latestPayload
      : {
          json: JSON.stringify({
            orders: [],
            notes: [],
            employees: [],
            inventory: [],
            expenses: [],
            sales: [],
            customers: [],
            notifications: [],
            heldOrders: [],
            galleryItems: [],
            version: 4,
            timestamp: new Date(0).toISOString(),
          }),
          savedAt: 0,
        };

  let token = await refreshAccessTokenInSW(auth, false);
  if (!token) {
    const stillOnline = await verifySwConnectivity(1800);
    if (!stillOnline) {
      await markSwSyncDeferred(cfg, "offline");
      return;
    }
    await markSwSyncDeferred(cfg, "token_retry");
    return;
  }

  await showSwSyncProgress(cfg, 26, "⚡ أندرو • المزامنة السحابية في الخلفية", "الاتصال نشط، جاري التزامن مع Google Drive...", true, false, false, "", isManualTest);

  const progressCb = async (pct, msg) => {
    await showSwSyncProgress(cfg, pct, "⚡ أندرو • المزامنة السحابية في الخلفية", msg, true, false, false, "", isManualTest);
  };

  let syncedContent = activePayload.json;
  try {
    syncedContent = await uploadSnapshotViaDrive(token, activePayload.json, progressCb);
  } catch (err) {
    if (err && err.message === "UNAUTHORIZED" && auth.refreshToken) {
      const freshAuth = await idbGet("auth");
      token = await refreshAccessTokenInSW(freshAuth || auth, true);
      if (!token) {
        await markSwSyncDeferred(cfg, "auth_retry");
        return;
      }
      try {
        syncedContent = await uploadSnapshotViaDrive(token, activePayload.json, progressCb);
      } catch (retryErr) {
        if (retryErr && retryErr.message === "UNAUTHORIZED") {
          await markSwSyncDeferred(cfg, "auth_retry");
        } else {
          await markSwSyncDeferred(cfg, "network_retry");
        }
        return;
      }
    } else if (err && err.message === "UNAUTHORIZED") {
      await markSwSyncDeferred(cfg, "auth_retry");
      return;
    } else {
      await markSwSyncDeferred(cfg, "network_retry");
      return;
    }
  }

  const now = Date.now();
  await idbSet("config", {
    ...(cfg || {}),
    lastAutoSync: now,
    pendingSync: false,
    deferredSyncDue: false,
    deferredSyncAt: 0,
    deferredReason: "",
    updatedAt: now,
  });
  await idbDelete("payload");
  await idbSet("latest_payload", { json: syncedContent, savedAt: now });
  await idbSet("synced_cloud_payload", { json: syncedContent, syncedAt: now });

  await showSwSyncProgress(
    cfg,
    100,
    "✅ أندرو • اكتملت المزامنة السحابية بنجاح",
    "تم دمج وحفظ جميع التعديلات والإصدارات بأمان على Google Drive.",
    false,
    false,
    false,
    "",
    isManualTest
  );

  setTimeout(async () => {
    try {
      if (self.registration && typeof self.registration.getNotifications === "function") {
        const notifs = await self.registration.getNotifications({ tag: "andrew-cloud-sync-progress" });
        notifs.forEach((n) => n.close());
      }
    } catch {}
  }, 5000);

  clients.forEach((client) => {
    client.postMessage({ type: "BACKGROUND_SYNC_COMPLETED", timestamp: now });
  });
}

// 1. Install & Pre-cache (resilient per-asset caching + production bundle precache)
self.addEventListener("install", (event) => {
  self.skipWaiting();
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE_NAME);
      console.log("[SW] Pre-caching core application shell & assets...");
      await Promise.allSettled(
        CORE_SHELL_ASSETS.map(async (assetPath) => {
          try {
            const req = new Request(assetPath, { cache: "reload", credentials: "same-origin" });
            const resp = await fetch(req);
            if (resp && resp.ok) {
              await cache.put(assetPath, resp.clone());
            }
          } catch {}
        })
      );
      await precacheProductionBundleAssets(cache);
    })()
  );
});

// 2. Activate & Clean legacy caches
self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) => {
      return Promise.all(
        keys
          .filter((key) => key !== CACHE_NAME && key !== EXTERNAL_CACHE_NAME && key !== OTA_CACHE_NAME)
          .map((key) => {
            console.log("[SW] Removed legacy cache:", key);
            return caches.delete(key);
          })
      );
    }).then(() => self.clients.claim())
      .then(async () => {
        try {
          const otaState = await idbGet("ota_update_state");
          if (
            otaState &&
            otaState.installedUnderCacheName &&
            otaState.installedUnderCacheName !== CACHE_NAME
          ) {
            await Promise.allSettled([
              idbDelete("ota_update_state"),
              caches.delete(OTA_CACHE_NAME),
            ]);
          }
        } catch {}
        try {
          const cache = await caches.open(CACHE_NAME);
          await precacheProductionBundleAssets(cache);
        } catch {}
      })
      .then(() =>
        Promise.allSettled([
          checkAndDispatchSwNotifications("activate"),
          handleBackgroundCloudSync("TRIGGER_ACTIVATE_CLOUD_SYNC", false),
        ])
      )
  );
});

// 3. Message handling
self.addEventListener("message", (event) => {
  if (!event.data || !event.data.type) return;

  if (event.data.type === "SKIP_WAITING") {
    self.skipWaiting();
  } else if (event.data.type === "PRECACHE_ASSETS" && Array.isArray(event.data.urls)) {
    event.waitUntil(
      (async () => {
        const appCache = await caches.open(CACHE_NAME);
        const extCache = await caches.open(EXTERNAL_CACHE_NAME);
        await Promise.allSettled(
          event.data.urls.map(async (rawUrl) => {
            try {
              const parsed = new URL(rawUrl, self.location.origin);
              const isSameOrigin = parsed.origin === self.location.origin;
              const req = isSameOrigin
                ? new Request(parsed.href, { credentials: "same-origin" })
                : new Request(parsed.href, { mode: "cors" });
              const target = isSameOrigin ? appCache : extCache;
              const hasSearch = Boolean(parsed.search);
              const existing = await target.match(req, { ignoreSearch: !hasSearch });
              if (!existing || (isScriptOrStylePath(parsed.pathname) && isHtmlContentType(existing))) {
                const resp = await fetch(req).catch(() => null);
                if (resp && (resp.status === 200 || resp.status === 0)) {
                  if (isScriptOrStylePath(parsed.pathname) && isHtmlContentType(resp)) {
                    return;
                  }
                  await target.put(req, resp.clone());
                }
              }
            } catch {}
          })
        );
      })()
    );
  } else if (event.data.type === "SYNC_CONFIG_UPDATED" && event.data.config) {
    event.waitUntil(
      idbGet("config").then((existing) =>
        idbSet("config", {
          ...(existing || {}),
          ...event.data.config,
          updatedAt: Date.now(),
        })
      )
    );
  } else if (event.data.type === "NOTIF_SETTINGS_UPDATED" && event.data.notifSettings) {
    event.waitUntil(
      idbSet("notif_settings", {
        ...event.data.notifSettings,
        updatedAt: Date.now(),
      })
    );
  } else if (event.data.type === "CUSTOM_LOGO_UPDATED") {
    clearSwLogoMemoryCache();
  } else if (event.data.type === "RUN_BG_NOTIF_CHECK") {
    event.waitUntil(
      checkAndDispatchSwNotifications("message").catch(() => {})
    );
  } else if (event.data.type === "RUN_SILENT_SYNC_NOW") {
    event.waitUntil(
      (async () => {
        if (typeof event.data.payloadJson === "string" && event.data.payloadJson.trim()) {
          const rec = { json: event.data.payloadJson, savedAt: Date.now() };
          await idbSet("latest_payload", rec).catch(() => {});
          await idbSet("payload", rec).catch(() => {});
          const existingCfg = await idbGet("config").catch(() => null);
          await idbSet("config", {
            ...(existingCfg || {}),
            pendingSync: true,
            updatedAt: Date.now(),
          }).catch(() => {});
        }
        await handleBackgroundCloudSync("RUN_SILENT_SYNC_NOW", Boolean(event.data.forceSync));
      })().catch((err) => {
        console.warn("[SW] Silent sync retry scheduled:", err);
      })
    );
  } else if (event.data.type === "DISMISS_SYNC_PROGRESS_NOTIF") {
    event.waitUntil(dismissSwProgressNotif());
  } else if (event.data.type === "SET_OTA_ACTIVE" && event.data.state) {
    event.waitUntil(
      idbSet("ota_update_state", {
        ...event.data.state,
        installedUnderCacheName: CACHE_NAME,
        active: true,
        updatedAt: Date.now(),
      }).then((ok) => {
        try {
          event.ports?.[0]?.postMessage({ ok: Boolean(ok) });
        } catch {}
      })
    );
  } else if (event.data.type === "CLEAR_OTA_CACHE") {
    event.waitUntil(
      Promise.all([
        idbDelete("ota_update_state"),
        caches.delete(OTA_CACHE_NAME),
      ]).then(() => {
        try {
          event.ports?.[0]?.postMessage({ ok: true });
        } catch {}
      })
    );
  }
});

// 4. Fetch router
self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);

  // Handle PWA Web Share Target (WhatsApp / Gallery -> Andrew Tailor)
  if (event.request.method === "POST" && url.pathname === "/share-target") {
    event.respondWith(
      (async () => {
        try {
          const formData = await event.request.formData();
          const title = String(formData.get("title") || "");
          const text = String(formData.get("text") || "");
          const sharedUrl = String(formData.get("url") || "");
          const files = formData.getAll("media") || [];
          const images = [];

          for (const file of files.slice(0, 4)) {
            if (file && typeof file.arrayBuffer === "function") {
              const buf = await file.arrayBuffer();
              const bytes = new Uint8Array(buf);
              let binary = "";
              for (let i = 0; i < bytes.byteLength; i++) {
                binary += String.fromCharCode(bytes[i]);
              }
              const b64 = btoa(binary);
              const mime = file.type || "image/jpeg";
              images.push(`data:${mime};base64,${b64}`);
            }
          }

          await idbSet("pending_share_target", {
            subject: title,
            text: [text, sharedUrl].filter(Boolean).join("\n"),
            images,
            ts: Date.now(),
          });
        } catch (err) {
          console.warn("[SW] Share target parse notice:", err);
        }
        return Response.redirect("/?shortcut=share_import", 303);
      })()
    );
    return;
  }

  // Bypass for non-GET and backend APIs
  if (event.request.method !== "GET" || url.pathname.startsWith("/api/")) {
    return;
  }

  // CRITICAL: Never satisfy Vite HMR ping requests from cache or synthetic responses.
  // Vite's waitForSuccessfulPing() treats ANY non-throwing fetch() as server recovery and calls location.reload(),
  // which creates an endless offline reload loop cycling between boot splash, loading screen, and dashboard.
  const acceptHeader = (event.request.headers.get("accept") || "").toLowerCase();
  if (acceptHeader.includes("text/x-vite-ping")) {
    event.respondWith(
      isDeviceOffline()
        ? Promise.reject(new TypeError("Offline"))
        : fetch(event.request, { cache: "no-store" })
    );
    return;
  }

  // Serve a safe no-op Vite HMR client stub offline so Vite never opens reconnect/reload loops
  if (url.origin === self.location.origin && url.pathname === "/@vite/client") {
    const stubResponse = () =>
      new Response(OFFLINE_VITE_CLIENT_STUB, {
        status: 200,
        headers: {
          "Content-Type": "application/javascript; charset=utf-8",
          "Cache-Control": "no-store",
        },
      });
    if (isDeviceOffline()) {
      event.respondWith(stubResponse());
      return;
    }
    event.respondWith(
      (async () => {
        try {
          const netRes = await Promise.race([
            fetch(event.request),
            new Promise((_, reject) => setTimeout(() => reject(new Error("vite-client-timeout")), 700)),
          ]);
          if (netRes && netRes.ok && !isHtmlContentType(netRes)) {
            return netRes;
          }
        } catch {}
        return stubResponse();
      })()
    );
    return;
  }

  // Transparent mask PNG route for /logo.png (only override if user explicitly uploaded a custom logo mask v2)
  if (url.origin === self.location.origin && url.pathname === "/logo.png") {
    event.respondWith(
      (async () => {
        try {
          const meta = await idbGet("custom_app_logo_meta");
          if (meta && meta.hasCustomLogo && meta.maskVersion === 2) {
            const customMaskUrl = await idbGet("custom_user_logo_mask_v2");
            if (customMaskUrl) {
              const bytes = dataUrlToUint8Array(customMaskUrl);
              if (bytes && bytes.byteLength > 0) {
                return new Response(bytes, {
                  status: 200,
                  headers: {
                    "Content-Type": "image/png",
                    "Cache-Control": "no-store, max-age=0",
                  },
                });
              }
            }
          }
        } catch {}

        const cached = await caches.match("/logo.png", { ignoreSearch: true });
        if (cached) return cached;
        return fetch("/logo.png").catch(() => new Response("", { status: 404 }));
      })()
    );
    return;
  }

  // Dynamic Custom / Masked Gold External Brand Icon Interception (Same-Origin)
  if (
    url.origin === self.location.origin &&
    (url.pathname === "/custom-app-icon.png" ||
      url.pathname === "/custom-app-maskable-icon.png" ||
      url.pathname === "/pwa-192x192.png" ||
      url.pathname === "/pwa-512x512.png" ||
      url.pathname === "/pwa-maskable-192x192.png" ||
      url.pathname === "/pwa-maskable-512x512.png" ||
      url.pathname === "/apple-touch-icon.png")
  ) {
    event.respondWith(
      (async () => {
        const isMaskableOrApplePath =
          url.pathname === "/custom-app-maskable-icon.png" ||
          url.pathname === "/pwa-maskable-192x192.png" ||
          url.pathname === "/pwa-maskable-512x512.png" ||
          url.pathname === "/apple-touch-icon.png";
        try {
          const customDataUrl = isMaskableOrApplePath
            ? (await idbGet("custom_app_maskable_png")) || (await idbGet("custom_app_logo_png"))
            : await idbGet("custom_app_logo_png");
          if (customDataUrl) {
            const bytes = dataUrlToUint8Array(customDataUrl);
            if (bytes && bytes.byteLength > 0) {
              return new Response(bytes, {
                status: 200,
                headers: {
                  "Content-Type": "image/png",
                  "Cache-Control": url.searchParams.has("v") ? "public, max-age=3600" : "no-store, max-age=0",
                },
              });
            }
          }
        } catch {}

        const fallbackPath =
          url.pathname === "/custom-app-icon.png"
            ? "/pwa-192x192.png"
            : url.pathname === "/custom-app-maskable-icon.png"
            ? "/pwa-maskable-512x512.png"
            : url.pathname;
        const cached = await caches.match(fallbackPath, { ignoreSearch: true });
        if (cached) return cached;
        return fetch(fallbackPath).catch(() => new Response("", { status: 404 }));
      })()
    );
    return;
  }

  if (url.origin === self.location.origin && (url.pathname === "/manifest.json" || url.pathname === "/manifest.webmanifest")) {
    event.respondWith(
      (async () => {
        let baseManifest = null;
        if (!isDeviceOffline()) {
          try {
            const netRes = await Promise.race([
              fetch(event.request),
              new Promise((_, reject) => setTimeout(() => reject(new Error("manifest-timeout")), 1800)),
            ]).catch(() => null);
            if (netRes && netRes.ok && !isHtmlContentType(netRes)) {
              const copy = netRes.clone();
              caches.open(CACHE_NAME).then((c) => c.put("/manifest.json", copy)).catch(() => {});
              baseManifest = await netRes.json();
            }
          } catch {}
        }

        if (!baseManifest) {
          try {
            const cachedManifest = await caches.match("/manifest.json", { ignoreSearch: true });
            if (cachedManifest && cachedManifest.ok) {
              baseManifest = await cachedManifest.json();
            }
          } catch {}
        }

        if (!baseManifest) {
          baseManifest = {
            short_name: "أندرو",
            name: "أندرو",
            id: "/",
            start_url: "/",
            scope: "/",
            display: "standalone",
            theme_color: "#0f172a",
            background_color: "#0f172a",
            lang: "ar",
            dir: "rtl",
            icons: [
              { src: "/pwa-192x192.png", type: "image/png", sizes: "192x192", purpose: "any" },
              { src: "/pwa-512x512.png", type: "image/png", sizes: "512x512", purpose: "any" },
              { src: "/pwa-maskable-192x192.png", type: "image/png", sizes: "192x192", purpose: "maskable" },
              { src: "/pwa-maskable-512x512.png", type: "image/png", sizes: "512x512", purpose: "maskable" },
            ],
          };
        }

        const meta = await idbGet("custom_app_logo_meta");
        const customShortcuts = await idbGet("custom_pwa_shortcuts");
        const hasMaskedIcon = Boolean(
          meta?.hasCustomLogo ||
            meta?.hasExternalMaskedIcon ||
            (await idbGet("custom_app_logo_png"))
        );
        if (baseManifest && (hasMaskedIcon || meta?.appName || Array.isArray(customShortcuts))) {
          const updatedAt = meta?.updatedAt || "1";
          const iconSrc = hasMaskedIcon ? `/custom-app-icon.png?v=${updatedAt}` : "/pwa-192x192.png";
          const largeIconSrc = hasMaskedIcon ? `/custom-app-icon.png?v=${updatedAt}` : "/pwa-512x512.png";
          const maskableSmallSrc = hasMaskedIcon
            ? `/custom-app-maskable-icon.png?v=${updatedAt}`
            : "/pwa-maskable-192x192.png";
          const maskableLargeSrc = hasMaskedIcon
            ? `/custom-app-maskable-icon.png?v=${updatedAt}`
            : "/pwa-maskable-512x512.png";
          const baseShortcuts = Array.isArray(customShortcuts) && customShortcuts.length > 0
            ? customShortcuts
            : Array.isArray(baseManifest.shortcuts)
            ? baseManifest.shortcuts
            : [];
          const modified = {
            ...baseManifest,
            ...(meta?.appName ? { name: meta.appName } : {}),
            ...(meta?.shortName ? { short_name: meta.shortName } : {}),
            ...(meta?.description ? { description: meta.description } : {}),
            ...(meta?.splashBg
              ? {
                  theme_color: meta.splashBg,
                  background_color: meta.splashBg,
                }
              : {}),
            ...(hasMaskedIcon
              ? {
                  icons: [
                    { src: iconSrc, type: "image/png", sizes: "192x192", purpose: "any" },
                    { src: largeIconSrc, type: "image/png", sizes: "512x512", purpose: "any" },
                    { src: maskableSmallSrc, type: "image/png", sizes: "192x192", purpose: "maskable" },
                    { src: maskableLargeSrc, type: "image/png", sizes: "512x512", purpose: "maskable" },
                  ],
                }
              : {}),
            shortcuts: baseShortcuts.map((s) => {
              const allowedActions = new Set([
                "barcode",
                "new_order",
                "pos",
                "quick_expense",
                "quick_note",
                "deliveries_today",
                "calendar",
                "employees",
                "expenses",
                "stats",
                "inventory",
                "customers",
                "search",
                "cloud_sync",
                "open_order",
              ]);
              let mappedSrc = null;
              try {
                if (typeof s?.url === "string" && s.url.trim()) {
                  const parsed = new URL(s.url, self.location.origin);
                  const act = (parsed.searchParams.get("shortcut") || "").trim();
                  if (allowedActions.has(act)) {
                    mappedSrc = `/shortcuts/${act}.png`;
                  }
                }
              } catch {}
              const existingIconSrc =
                Array.isArray(s?.icons) &&
                typeof s.icons[0]?.src === "string" &&
                s.icons[0].src.startsWith("/shortcuts/")
                  ? s.icons[0].src
                  : null;
              const finalIconSrc = mappedSrc || existingIconSrc || iconSrc;
              return {
                ...s,
                icons: [{ src: finalIconSrc, sizes: "192x192", type: "image/png" }],
              };
            }),
          };
          return new Response(JSON.stringify(modified, null, 2), {
            status: 200,
            headers: {
              "Content-Type": "application/manifest+json; charset=utf-8",
              "Cache-Control": "no-store, max-age=0",
            },
          });
        }
        return new Response(JSON.stringify(baseManifest, null, 2), {
          status: 200,
          headers: { "Content-Type": "application/manifest+json; charset=utf-8" },
        });
      })()
    );
    return;
  }

  // A. Navigation (HTML Pages) — OTA override (if active) -> Network-First with fast 2s timeout -> Instant Cache Offline
  if (event.request.mode === "navigate") {
    const isStandalonePublicPage =
      /^\/(?:privacy|privacy\.html|privacy-policy|terms|terms\.html|terms-of-service|about|about\.html)\/?$/i.test(
        url.pathname
      ) || /^\/google[a-zA-Z0-9_-]+\.html$/i.test(url.pathname);

    if (isStandalonePublicPage) {
      event.respondWith(
        (async () => {
          if (!isDeviceOffline()) {
            try {
              const response = await Promise.race([
                fetch(event.request, { cache: "no-cache" }),
                new Promise((_, reject) => setTimeout(() => reject(new Error("static-nav-timeout")), 3500)),
              ]);
              if (response && response.ok && isHtmlContentType(response)) {
                const copy = response.clone();
                caches.open(CACHE_NAME).then((cache) => cache.put(url.pathname, copy)).catch(() => {});
                return response;
              }
            } catch {}
          }
          const normalizedPath = url.pathname.replace(/\/+$/, "").toLowerCase();
          const fallbackHtmlPath =
            normalizedPath.startsWith("/privacy")
              ? "/privacy.html"
              : normalizedPath.startsWith("/terms")
              ? "/terms.html"
              : normalizedPath.startsWith("/about")
              ? "/about.html"
              : url.pathname;
          const cachedStatic =
            (await caches.match(url.pathname, { ignoreSearch: true })) ||
            (await caches.match(fallbackHtmlPath, { ignoreSearch: true }));
          if (cachedStatic && isHtmlContentType(cachedStatic)) return cachedStatic;
          return fetch(event.request).catch(() => new Response("Offline", { status: 503, statusText: "Offline" }));
        })()
      );
      return;
    }

    event.respondWith(
      (async () => {
        try {
          const otaState = await getCachedOtaState();
          if (otaState && otaState.active) {
            const otaCache = await caches.open(OTA_CACHE_NAME);
            const otaIndex = await otaCache.match("/index.html");
            if (otaIndex && isHtmlContentType(otaIndex)) {
              return otaIndex;
            }
          }
        } catch {}

        const cachedShell =
          (await caches.match("/index.html", { ignoreSearch: true })) ||
          (await caches.match("/pwa-shell", { ignoreSearch: true })) ||
          (await caches.match("/offline-shell.html", { ignoreSearch: true })) ||
          (await caches.match("/", { ignoreSearch: true }));
        const validCachedShell = cachedShell && isHtmlContentType(cachedShell) ? cachedShell : null;

        if (!isDeviceOffline()) {
          try {
            const response = await Promise.race([
              fetch(event.request, { cache: "no-cache" }),
              new Promise((_, reject) => setTimeout(() => reject(new Error("nav-timeout")), 4500)),
            ]);
            if (response && response.ok && isHtmlContentType(response)) {
              const copy1 = response.clone();
              const copy2 = response.clone();
              caches.open(CACHE_NAME).then((cache) => {
                cache.put("/index.html", copy1);
                cache.put("/pwa-shell", copy2);
              }).catch(() => {});
              return response;
            }
          } catch {}
        }

        const cachedExact = await caches.match(event.request, { ignoreSearch: true });
        if (cachedExact && isHtmlContentType(cachedExact)) return cachedExact;
        if (validCachedShell) return validCachedShell;

        return new Response(
          `<!DOCTYPE html>
<html lang="ar" dir="rtl">
  <head>
    <meta charset="UTF-8" />
    <title>أندرو</title>
    <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />
    <meta name="theme-color" content="#0f172a" />
    <link rel="manifest" href="/manifest.json">
  </head>
  <body style="background:#0f172a;color:#f8fafc;font-family:'Cairo',system-ui,sans-serif;margin:0;padding:0;">
    <div id="root">
      <div style="background:#0f172a;min-height:100vh;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:1.5rem;text-align:center;">
        <h2 style="color:#f59e0b;font-weight:900;font-size:1.5rem;margin:0 0 12px 0;">أندرو</h2>
        <p style="color:#94a3b8;font-size:0.95rem;margin:0 0 20px 0;">جاري تحميل التطبيق في وضع عدم الاتصال...</p>
        <button onclick="location.reload()" style="background:#f59e0b;color:#0f172a;border:none;padding:12px 24px;border-radius:12px;font-weight:bold;cursor:pointer;">إعادة المحاولة</button>
      </div>
    </div>
  </body>
</html>`,
          { status: 200, headers: { "Content-Type": "text/html; charset=utf-8" } }
        );
      })()
    );
    return;
  }

  // B. Google Fonts & AI Cutout Model CDN (staticimgly.com) — Cache First with long-term retention
  if (
    url.hostname.includes("fonts.googleapis.com") ||
    url.hostname.includes("fonts.gstatic.com") ||
    url.hostname.includes("staticimgly.com")
  ) {
    event.respondWith(
      caches.match(event.request).then((cached) => {
        if (cached) return cached;
        if (isDeviceOffline()) return new Response("", { status: 408 });
        return fetch(event.request)
          .then((networkResponse) => {
            if (networkResponse && (networkResponse.status === 200 || networkResponse.status === 0)) {
              const copy = networkResponse.clone();
              caches.open(EXTERNAL_CACHE_NAME).then((cache) => {
                cache.put(event.request, copy);
              });
            }
            return networkResponse;
          })
          .catch(() => cached || new Response("", { status: 408 }));
      })
    );
    return;
  }

  // C. Vite Dev Modules & Mutable App Sources — Network-First when online, Instant Cache Offline
  if (url.origin === self.location.origin && isViteDevOrMutableModule(url)) {
    event.respondWith(
      (async () => {
        const findCachedDevModule = async () => {
          const cachedExact = await caches.match(event.request);
          if (cachedExact && !(isScriptOrStylePath(url.pathname) && isHtmlContentType(cachedExact))) {
            return cachedExact;
          }
          if (url.searchParams.has("t")) {
            const cleanUrl = new URL(url.href);
            cleanUrl.searchParams.delete("t");
            const cachedNoTs = await caches.match(cleanUrl.href);
            if (cachedNoTs && !(isScriptOrStylePath(url.pathname) && isHtmlContentType(cachedNoTs))) {
              return cachedNoTs;
            }
          }
          const cachedByPath = await caches.match(url.pathname, { ignoreSearch: true });
          if (cachedByPath && !(isScriptOrStylePath(url.pathname) && isHtmlContentType(cachedByPath))) {
            return cachedByPath;
          }
          return null;
        };

        const cachedFallback = await findCachedDevModule();
        if (isDeviceOffline()) {
          return cachedFallback || new Response("", { status: 503, statusText: "Offline" });
        }

        try {
          const networkResponse = await Promise.race([
            fetch(event.request, { cache: "no-store" }),
            new Promise((_, reject) => setTimeout(() => reject(new Error("module-timeout")), 2200)),
          ]);
          if (networkResponse && networkResponse.ok) {
            if (!(isScriptOrStylePath(url.pathname) && isHtmlContentType(networkResponse))) {
              const copy = networkResponse.clone();
              caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy)).catch(() => {});
              return networkResponse;
            }
          }
        } catch {}

        if (cachedFallback) {
          return cachedFallback;
        }

        return new Response("", { status: 503, statusText: "Offline" });
      })()
    );
    return;
  }

  // D. Production Hashed Bundles & Static Assets — OTA override -> Cache First with MIME Validation + Network Refresh
  event.respondWith(
    (async () => {
      const expectScriptOrStyle = isScriptOrStylePath(url.pathname);
      if (url.origin === self.location.origin) {
        try {
          const otaState = await getCachedOtaState();
          if (otaState && otaState.active) {
            const otaCache = await caches.open(OTA_CACHE_NAME);
            const otaAsset = await otaCache.match(url.pathname, { ignoreSearch: true });
            if (otaAsset && !(expectScriptOrStyle && isHtmlContentType(otaAsset))) {
              return otaAsset;
            }
          }
        } catch {}
      }

      const cached = await caches.match(event.request, {
        ignoreSearch: !url.search || !url.searchParams.has("v"),
      });
      const validCached = cached && !(expectScriptOrStyle && isHtmlContentType(cached)) ? cached : null;
      if (validCached) {
        if (!isDeviceOffline()) {
          fetch(event.request)
            .then((networkResponse) => {
              if (networkResponse && networkResponse.status === 200 && !(expectScriptOrStyle && isHtmlContentType(networkResponse))) {
                const targetCache = url.hostname === self.location.hostname ? CACHE_NAME : EXTERNAL_CACHE_NAME;
                caches.open(targetCache).then((cache) => cache.put(event.request, networkResponse.clone())).catch(() => {});
              }
            })
            .catch(() => {});
        }
        return validCached;
      }

      if (isDeviceOffline()) {
        return new Response("", { status: 503, statusText: "Offline" });
      }

      try {
        const networkResponse = await fetch(event.request);
        if (networkResponse && networkResponse.status === 200) {
          if (expectScriptOrStyle && isHtmlContentType(networkResponse)) {
            return networkResponse;
          }
          const copy = networkResponse.clone();
          const targetCache = url.hostname === self.location.hostname ? CACHE_NAME : EXTERNAL_CACHE_NAME;
          caches.open(targetCache).then((cache) => cache.put(event.request, copy)).catch(() => {});
        }
        return networkResponse;
      } catch {
        return new Response("", { status: 503, statusText: "Offline" });
      }
    })()
  );
});

// 5. Background Sync, Periodic Sync & Push Handlers (Cloud Data + Closed-App Notifications)
self.addEventListener("sync", (event) => {
  if (
    event.tag === "cloud-backup-sync" ||
    event.tag === "andrew-auto-sync" ||
    event.tag === "andrew-notif-check"
  ) {
    console.log("[SW] Background Sync triggered:", event.tag);
    event.waitUntil(
      Promise.all([
        checkAndDispatchSwNotifications("sync").catch(() => {}),
        event.tag !== "andrew-notif-check"
          ? handleBackgroundCloudSync("TRIGGER_BACKGROUND_CLOUD_SYNC").catch((err) => {
              console.warn("[SW] Background sync failed, will retry:", err);
              throw err;
            })
          : Promise.resolve(),
      ])
    );
  }
});

self.addEventListener("periodicsync", (event) => {
  if (
    event.tag === "periodic-cloud-sync" ||
    event.tag === "andrew-periodic-sync" ||
    event.tag === "andrew-periodic-notifications"
  ) {
    console.log("[SW] Periodic Background Sync triggered:", event.tag);
    event.waitUntil(
      Promise.all([
        checkAndDispatchSwNotifications("periodicsync").catch(() => {}),
        event.tag !== "andrew-periodic-notifications"
          ? handleBackgroundCloudSync("TRIGGER_PERIODIC_CLOUD_SYNC").catch((err) => {
              console.warn("[SW] Periodic background sync failed:", err);
            })
          : Promise.resolve(),
      ])
    );
  }
});

self.addEventListener("push", (event) => {
  event.waitUntil(
    (async () => {
      try {
        const payload = event.data ? event.data.json() : null;
        if (payload && payload.title) {
          const pushData = payload.data || { type: "system" };
          const tag = payload.tag || (pushData.targetId ? `alert-${pushData.type || "system"}-${pushData.targetId}` : `alert-push-${Date.now()}`);
          await showSwAlertWithLogo(
            payload.title,
            payload.body || "",
            pushData,
            tag,
            Boolean(payload.silent)
          );

          const now = Date.now();
          if (payload.key) {
            try {
              const [lastFiredRaw, extFiredRaw] = await Promise.all([
                idbGet("notif_last_fired"),
                idbGet("external_last_fired"),
              ]);
              const lastFiredMap = lastFiredRaw && typeof lastFiredRaw === "object" ? { ...lastFiredRaw } : {};
              const extFiredMap = extFiredRaw && typeof extFiredRaw === "object" ? { ...extFiredRaw } : {};
              lastFiredMap[payload.key] = now;
              extFiredMap[payload.key] = now;
              await Promise.all([
                idbSet("notif_last_fired", lastFiredMap),
                idbSet("external_last_fired", extFiredMap),
              ]);
            } catch {}
          }

          if (pushData.targetId && pushData.type && pushData.type !== "test") {
            let appDb = null;
            try {
              appDb = await openExistingAppDB();
              if (appDb) {
                const existing = await appDbGetAll(appDb, "notifications");
                const hasUnread = existing.some(
                  (n) => n && !n.isDeleted && !n.isRead && n.targetId === pushData.targetId && n.type === pushData.type
                );
                if (!hasUnread) {
                  const iso = new Date(now).toISOString();
                  await appDbPut(appDb, "notifications", {
                    id: `notif-push-${pushData.targetId}-${now}`,
                    type: pushData.type,
                    subType: pushData.subType || "reminder",
                    title: payload.title,
                    message: payload.body || "",
                    isRead: false,
                    createdAt: iso,
                    lastModified: iso,
                    isDeleted: false,
                    targetId: pushData.targetId,
                  });
                }
              }
            } catch {} finally {
              if (appDb) { try { appDb.close(); } catch {} }
            }
          }

          void handleBackgroundCloudSync("TRIGGER_PERIODIC_CLOUD_SYNC", false).catch(() => {});
          return;
        }
      } catch {}
      await Promise.allSettled([
        checkAndDispatchSwNotifications("push").catch(() => {}),
        handleBackgroundCloudSync("TRIGGER_PERIODIC_CLOUD_SYNC", false).catch(() => {}),
      ]);
    })()
  );
});

// 6. Background Notification Action Execution (Web / PWA / Chrome / iPhone) WITHOUT opening the app
function openExistingAppDB() {
  return new Promise((resolve) => {
    if (typeof indexedDB === "undefined") {
      resolve(null);
      return;
    }
    try {
      const req = indexedDB.open(APP_DB_NAME);
      req.onupgradeneeded = () => {
        // Abort if DB was not previously initialized by Dexie so we never create a partial schema
        try {
          req.transaction.abort();
        } catch {}
        resolve(null);
      };
      req.onsuccess = () => {
        const db = req.result;
        if (!db || !db.objectStoreNames.contains("orders")) {
          try { db.close(); } catch {}
          resolve(null);
          return;
        }
        resolve(db);
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

function appDbGet(db, storeName, key) {
  return new Promise((resolve) => {
    try {
      if (!db || !db.objectStoreNames.contains(storeName)) {
        resolve(null);
        return;
      }
      const tx = db.transaction(storeName, "readonly");
      const req = tx.objectStore(storeName).get(key);
      req.onsuccess = () => resolve(req.result ?? null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

function appDbPut(db, storeName, value) {
  return new Promise((resolve) => {
    try {
      if (!db || !db.objectStoreNames.contains(storeName)) {
        resolve(false);
        return;
      }
      const tx = db.transaction(storeName, "readwrite");
      tx.objectStore(storeName).put(value);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

function appDbGetAll(db, storeName) {
  return new Promise((resolve) => {
    try {
      if (!db || !db.objectStoreNames.contains(storeName)) {
        resolve([]);
        return;
      }
      const tx = db.transaction(storeName, "readonly");
      const req = tx.objectStore(storeName).getAll();
      req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : []);
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

async function markRelatedNotificationsInSw(appDb, targetId, markDeleted, nowIso) {
  if (!appDb || !targetId) return;
  const allNotifs = await appDbGetAll(appDb, "notifications");
  for (const n of allNotifs) {
    if (n && (n.targetId === targetId || n.id === targetId)) {
      const updated = {
        ...n,
        isRead: true,
        isDeleted: markDeleted ? true : Boolean(n.isDeleted),
        lastModified: nowIso,
      };
      await appDbPut(appDb, "notifications", updated);
    }
  }
}

function parseSwLocalDateAtTime(dateStr, hour, minute) {
  const trimmed = String(dateStr || "").trim();
  const ymd = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (ymd) {
    return new Date(Number(ymd[1]), Number(ymd[2]) - 1, Number(ymd[3]), hour, minute, 0, 0);
  }
  const d = new Date(trimmed);
  if (!isNaN(d.getTime())) {
    d.setHours(hour, minute, 0, 0);
  }
  return d;
}

function getSwDynamicActions(type, subType) {
  if (type === "order") {
    return [
      { action: "complete_order", title: "✓ تسليم" },
      { action: "postpone_order", title: "↻ تأجيل يومين" },
    ];
  }
  if (type === "note") {
    return [
      { action: "done_note", title: "✓ إنجاز" },
      { action: "snooze_note", title: "⏱ تأجيل ساعة" },
    ];
  }
  if (type === "inventory" || subType === "low_stock") {
    return [
      { action: "disable_item", title: "⊘ تعطيل الصنف" },
      { action: "snooze_inventory", title: "⏱ تذكير لاحقاً" },
    ];
  }
  return [
    { action: "mark_read", title: "✓ تأكيد القراءة" },
  ];
}

async function showSwAlertWithLogo(title, body, data, tag, silent) {
  try {
    if (!self.registration || typeof self.registration.showNotification !== "function") return;
    if (typeof Notification !== "undefined" && Notification.permission && Notification.permission !== "granted") {
      return;
    }
    const rawMax = typeof Notification !== "undefined" ? Notification.maxActions : 2;
    const maxActions = typeof rawMax === "number" ? rawMax : 2;
    const dynActions = getSwDynamicActions(data?.type, data?.subType);
    const [iconUrl, badgeUrl] = await Promise.all([
      getSwNotificationLogoUrl(),
      getSwNotificationBadgeUrl(),
    ]);
    const baseOpts = {
      body,
      icon: iconUrl,
      badge: badgeUrl,
      tag,
      renotify: true,
      silent: Boolean(silent),
      ...(silent ? {} : { vibrate: [150, 80, 150] }),
      data: {
        ...data,
        title,
        body,
      },
    };
    if (maxActions > 0 && dynActions.length > 0) {
      try {
        await self.registration.showNotification(title, {
          ...baseOpts,
          actions: dynActions.slice(0, maxActions),
        });
        return;
      } catch {}
    }
    await self.registration.showNotification(title, baseOpts);
  } catch {}
}

async function checkAndDispatchSwNotifications(_triggerSource) {
  try {
    if (!self.registration || typeof self.registration.showNotification !== "function") return;
    if (typeof Notification !== "undefined" && Notification.permission && Notification.permission !== "granted") {
      return;
    }

    const windowClients = await self.clients.matchAll({ includeUncontrolled: true, type: "window" });
    const hasVisibleClient = windowClients.some((c) => c.visibilityState === "visible");
    if (hasVisibleClient) {
      // Active foreground app handles its own synchronized loop via checkAndTriggerWebNotifications
      return;
    }

    const [savedCfg, snoozeMapRaw, lastFiredRaw, extFiredRaw, latestPayload, scheduledAlertsRaw] = await Promise.all([
      idbGet("notif_settings"),
      idbGet("snooze_map"),
      idbGet("notif_last_fired"),
      idbGet("external_last_fired"),
      idbGet("latest_payload"),
      idbGet("scheduled_alerts"),
    ]);

    const cfg = {
      enabled: savedCfg?.enabled !== false && savedCfg?.enableNotifications !== false,
      orderLeadDays: Math.max(0, Number(savedCfg?.orderLeadDays ?? 1)),
      notificationHour: Math.max(0, Math.min(23, Number(savedCfg?.notificationHour ?? 9))),
      notificationMinute: Math.max(0, Math.min(59, Number(savedCfg?.notificationMinute ?? 0))),
      repeatIntervalHours: Math.max(1, Math.min(48, Math.round(Number(savedCfg?.repeatIntervalHours || 4)))),
      lowStockAlerts: savedCfg?.lowStockAlerts !== false,
      lowStockThreshold: Math.max(1, Number(savedCfg?.lowStockThreshold ?? 5)),
      silent: savedCfg?.enableSounds === false || savedCfg?.enableNotificationSounds === false || Boolean(savedCfg?.silent),
    };
    if (!cfg.enabled) {
      return;
    }

    const snoozeMap = snoozeMapRaw && typeof snoozeMapRaw === "object" ? snoozeMapRaw : {};
    const lastFiredMap = lastFiredRaw && typeof lastFiredRaw === "object" ? { ...lastFiredRaw } : {};
    const extFiredMap = extFiredRaw && typeof extFiredRaw === "object" ? { ...extFiredRaw } : {};
    const nowDate = new Date();
    const now = nowDate.getTime();
    const repeatIntervalMs = cfg.repeatIntervalHours * 60 * 60 * 1000;
    const duringDailyWindow =
      nowDate.getHours() > cfg.notificationHour ||
      (nowDate.getHours() === cfg.notificationHour && nowDate.getMinutes() >= cfg.notificationMinute);

    const isSwSnoozed = (k) => typeof snoozeMap[k] === "number" && snoozeMap[k] > now;

    let orders = [];
    let notes = [];
    let inventory = [];
    let notifications = [];

    const appDb = await openExistingAppDB();
    try {
      if (appDb) {
        [orders, notes, inventory, notifications] = await Promise.all([
          appDbGetAll(appDb, "orders"),
          appDbGetAll(appDb, "notes"),
          appDbGetAll(appDb, "inventory"),
          appDbGetAll(appDb, "notifications"),
        ]);
      } else if (latestPayload && latestPayload.json) {
        const parsed = JSON.parse(latestPayload.json);
        orders = Array.isArray(parsed.orders) ? parsed.orders : [];
        notes = Array.isArray(parsed.notes) ? parsed.notes : [];
        inventory = Array.isArray(parsed.inventory) ? parsed.inventory : [];
        notifications = Array.isArray(parsed.notifications) ? parsed.notifications : [];
      }

      // 1. Orders (Order Lead Days, Daily Start Hour/Minute, Repeat Interval)
      for (const order of orders) {
        if (
          !order ||
          order.isDeleted ||
          order.status === "مكتمل" ||
          order.status === "تم التسليم" ||
          !order.deliveryDate
        ) {
          continue;
        }
        if (isSwSnoozed(`order_${order.id}`)) continue;

        let deliveryD = parseSwLocalDateAtTime(order.deliveryDate, cfg.notificationHour, cfg.notificationMinute);
        if (order.appointmentTime) {
          const parts = String(order.appointmentTime).split(":").map(Number);
          if (!isNaN(parts[0]) && !isNaN(parts[1])) {
            deliveryD = parseSwLocalDateAtTime(order.deliveryDate, parts[0], parts[1]);
          }
        }
        if (isNaN(deliveryD.getTime())) continue;

        const isLate = deliveryD.getTime() - now < 0;
        const leadDate = new Date(deliveryD.getTime());
        leadDate.setDate(leadDate.getDate() - cfg.orderLeadDays);
        if (!isLate && now < leadDate.getTime()) continue;

        const diffDays = Math.max(1, Math.ceil(Math.abs(deliveryD.getTime() - now) / 86400000));
        const subType = isLate ? "late" : order.isUrgent ? "urgent" : "reminder";
        const key = `order_${order.id}`;

        const matchingOrderNotifs = notifications.filter(
          (n) =>
            n &&
            !n.isDeleted &&
            n.targetId === order.id &&
            (n.type === "order" || n.subType === "urgent" || n.subType === "reminder" || n.subType === "late") &&
            (subType === "late"
              ? n.subType === "late"
              : subType === "urgent"
              ? n.subType === "urgent" || n.subType === "late"
              : n.subType === "reminder" || n.subType === "urgent" || n.subType === "late")
        );
        const existingNotif = matchingOrderNotifs.find((n) => !n.isRead) || matchingOrderNotifs[0];

        const title = isLate
          ? "⚠️ تنبيه: تأخر موعد التسليم"
          : order.isUrgent
          ? "🚨 طلب مستعجل وهام"
          : "📦 اقتراب موعد التسليم";
        const message = isLate
          ? `تنبيه هام: تأخر تسليم طلب العميل "${order.customerName}" بمقدار ${diffDays} يوم عن الموعد المحدد.`
          : `تذكير: طلب العميل "${order.customerName}" متبقي على موعد تسليمه ${diffDays} أيام فقط.`;

        if (!existingNotif) {
          if (appDb) {
            await appDbPut(appDb, "notifications", {
              id: `notif-order-${order.id}-${now}`,
              type: "order",
              subType,
              title,
              message,
              isRead: false,
              createdAt: nowDate.toISOString(),
              lastModified: nowDate.toISOString(),
              isDeleted: false,
              targetId: order.id,
            });
          }
          lastFiredMap[key] = now;
        } else if (!existingNotif.isRead) {
          const lastFired = lastFiredMap[key] || new Date(existingNotif.createdAt).getTime();
          if (now - lastFired >= repeatIntervalMs) {
            lastFiredMap[key] = now;
          }
        } else {
          delete lastFiredMap[key];
          delete extFiredMap[key];
        }

        if (!existingNotif || !existingNotif.isRead) {
          const lastExt = extFiredMap[key] || 0;
          if (!lastExt || now - lastExt >= repeatIntervalMs) {
            const isRep = Boolean(lastExt);
            const extTitle = isRep
              ? isLate
                ? "⚠️ تذكير متكرر: طلب متأخر عن التسليم"
                : order.isUrgent
                ? "🚨 تذكير متكرر: طلب مستعجل وهام"
                : "📦 تذكير متكرر: اقتراب موعد التسليم"
              : title;
            const extBody = isRep ? `${message} (كل ${cfg.repeatIntervalHours} س)` : message;
            await showSwAlertWithLogo(
              extTitle,
              extBody,
              {
                type: "order",
                subType,
                targetId: order.id,
                id: order.id,
                phone: order.phone || "",
                customerName: order.customerName || "",
                repeatHours: cfg.repeatIntervalHours,
              },
              `alert-order-${order.id}`,
              cfg.silent
            );
            extFiredMap[key] = now;
          }
        }
      }

      // 2. Notes Reminders
      for (const note of notes) {
        if (!note || note.isDeleted || !note.reminderDate) continue;
        if (isSwSnoozed(`note_${note.id}`)) continue;
        const isDateOnly = /^\d{4}-\d{2}-\d{2}$/.test(String(note.reminderDate).trim());
        const rMs = isDateOnly
          ? parseSwLocalDateAtTime(note.reminderDate, cfg.notificationHour, cfg.notificationMinute).getTime()
          : new Date(note.reminderDate).getTime();
        if (isNaN(rMs) || now < rMs) continue;

        const key = `note_${note.id}_reminder`;
        const existingNotif = notifications.find(
          (n) => n && !n.isDeleted && n.targetId === note.id && n.subType === "reminder"
        );
        const title = "🔔 تذكير هام بالملاحظة";
        const message = `تذكير: حان وقت الملاحظة "${note.title || "بدون عنوان"}". يرجى الاطلاع واتخاذ الإجراء اللازم.`;

        if (!existingNotif) {
          if (appDb) {
            await appDbPut(appDb, "notifications", {
              id: `notif-note-${note.id}-${now}`,
              type: "note",
              subType: "reminder",
              title,
              message,
              isRead: false,
              createdAt: nowDate.toISOString(),
              lastModified: nowDate.toISOString(),
              isDeleted: false,
              targetId: note.id,
            });
          }
          lastFiredMap[key] = now;
        } else if (!existingNotif.isRead) {
          const lastFired = lastFiredMap[key] || new Date(existingNotif.createdAt).getTime();
          if (now - lastFired >= repeatIntervalMs) {
            lastFiredMap[key] = now;
          }
        } else {
          delete lastFiredMap[key];
          delete extFiredMap[key];
        }

        if (!existingNotif || !existingNotif.isRead) {
          const lastExt = extFiredMap[key] || 0;
          if (!lastExt || now - lastExt >= repeatIntervalMs) {
            const isRep = Boolean(lastExt);
            await showSwAlertWithLogo(
              isRep ? "🔔 تذكير متكرر بالملاحظة" : title,
              isRep
                ? `تذكير متكرر (كل ${cfg.repeatIntervalHours} س): الملاحظة "${note.title || "بدون عنوان"}" بانتظار إنجازك.`
                : message,
              {
                type: "note",
                subType: "reminder",
                targetId: note.id,
                id: note.id,
                repeatHours: cfg.repeatIntervalHours,
              },
              `alert-note-${note.id}`,
              cfg.silent
            );
            extFiredMap[key] = now;
          }
        }
      }

      // 3. Inventory Low Stock (first daily alert honors start hour/minute; ongoing repeats follow repeatIntervalHours)
      if (cfg.lowStockAlerts) {
        for (const item of inventory) {
          if (!item || item.isDeleted || item.isDisabled || item.isService) continue;
          if (isSwSnoozed(`inventory_${item.id}`)) continue;

          const availableCount = Array.isArray(item.instances)
            ? item.instances.filter((x) => x.status === "available").length
            : 0;
          const minLevel = cfg.lowStockThreshold;
          if (availableCount > minLevel) continue;

          const key = `inventory_${item.id}_low_stock`;
          const hasFiredBefore = Boolean(lastFiredMap[key] || extFiredMap[key]);
          if (!duringDailyWindow && !hasFiredBefore) continue;
          const existingNotif = notifications.find(
            (n) => n && !n.isDeleted && n.targetId === item.id && n.subType === "low_stock"
          );
          const title = `📉 تنبيه: انخفاض مخزون ${item.name}`;
          const message = `تنبيه هام: الكمية المتوفرة (${availableCount} قطع) أقل من أو تساوي المنسوب الحرج (${minLevel}).`;

          if (!existingNotif) {
            if (appDb) {
              await appDbPut(appDb, "notifications", {
                id: `notif-inv-${item.id}-${now}`,
                type: "inventory",
                subType: "low_stock",
                title,
                message,
                isRead: false,
                createdAt: nowDate.toISOString(),
                lastModified: nowDate.toISOString(),
                isDeleted: false,
                targetId: item.id,
              });
            }
            lastFiredMap[key] = now;
          } else if (!existingNotif.isRead) {
            const lastFired = lastFiredMap[key] || new Date(existingNotif.createdAt).getTime();
            if (now - lastFired >= repeatIntervalMs) {
              lastFiredMap[key] = now;
            }
          } else {
            delete lastFiredMap[key];
            delete extFiredMap[key];
          }

          if (!existingNotif || !existingNotif.isRead) {
            const lastExt = extFiredMap[key] || 0;
            if (!lastExt || now - lastExt >= repeatIntervalMs) {
              const isRep = Boolean(lastExt);
              await showSwAlertWithLogo(
                isRep ? `📉 تذكير متكرر: انخفاض مخزون ${item.name}` : title,
                isRep
                  ? `تذكير متكرر (كل ${cfg.repeatIntervalHours} س): الكمية المتوفرة (${availableCount} قطع) لا تزال دون الحد الأدنى (${minLevel}).`
                  : message,
                {
                  type: "inventory",
                  subType: "low_stock",
                  targetId: item.id,
                  id: item.id,
                  repeatHours: cfg.repeatIntervalHours,
                },
                `alert-inventory-${item.id}`,
                cfg.silent
              );
              extFiredMap[key] = now;
            }
          }
        }
      }

      // 4. Fallback check on pre-computed scheduled_alerts if main entities weren't available in IDB
      if (orders.length === 0 && notes.length === 0 && inventory.length === 0 && Array.isArray(scheduledAlertsRaw)) {
        for (const item of scheduledAlertsRaw) {
          if (!item || !item.at || item.at > now || now - item.at > 12 * 60 * 60 * 1000) continue;
          const ex = item.extra || {};
          const tId = String(ex.targetId || ex.id || "");
          const tType = String(ex.type || "system");
          if (!tId || isSwSnoozed(`${tType}_${tId}`)) continue;
          const k = tType === "order" ? `order_${tId}` : tType === "note" ? `note_${tId}_reminder` : tType === "inventory" ? `inventory_${tId}_low_stock` : `${tType}_${tId}`;
          const lastExt = extFiredMap[k] || 0;
          if (lastExt >= item.at - 30000) continue;
          await showSwAlertWithLogo(
            item.title || "أندرو",
            item.body || "",
            { ...ex, repeatHours: cfg.repeatIntervalHours },
            `alert-${tType}-${tId}`,
            cfg.silent
          );
          extFiredMap[k] = now;
          lastFiredMap[k] = now;
        }
      }

      await Promise.all([
        idbSet("notif_last_fired", lastFiredMap),
        idbSet("external_last_fired", extFiredMap),
      ]);
    } finally {
      if (appDb) {
        try { appDb.close(); } catch {}
      }
    }
  } catch (err) {
    console.warn("[SW] Background alert evaluation notice:", err);
  }
}

function buildWhatsappUrlInSw(phone, customerName, dateStr) {
  if (!phone || !String(phone).trim()) return "";
  let clean = String(phone).replace(/\D/g, "");
  if (clean.length === 11 && clean.startsWith("01")) clean = "2" + clean;
  else if (clean.length === 10) clean = "20" + clean;
  if (!clean) return "";
  const msg = `مرحباً ${customerName || ""}،\nنعتذر عن التأخير. تم تأجيل موعد تسليم طلبك إلى ${dateStr || "بعد يومين"} لظروف العمل. شكراً لتفهمكم. 🙏`;
  return `https://api.whatsapp.com/send?phone=${clean}&text=${encodeURIComponent(msg)}`;
}

async function executeSwNotificationAction(actionId, data) {
  if (actionId === "whatsapp_order" && data && data.waUrl) {
    try {
      await self.clients.openWindow(data.waUrl);
    } catch {}
    return;
  }

  const now = Date.now();
  const nowIso = new Date(now).toISOString();
  const targetId = String((data && (data.targetId || data.id)) || "");
  const notifType = String((data && data.type) || "system");
  const repeatHours = Math.max(1, Number(data && data.repeatHours) || 4);

  let feedbackTitle = "✅ تم التنفيذ دون فتح التطبيق";
  let feedbackBody = "تم حفظ التحديث في قاعدة البيانات بالخلفية.";
  let waUrl = "";
  let modifiedDb = false;

  const appDb = await openExistingAppDB();

  try {
    if (actionId === "complete_order" && targetId) {
      if (appDb) {
        const order = await appDbGet(appDb, "orders", targetId);
        if (order) {
          order.status = "تم التسليم";
          order.lastModified = nowIso;
          await appDbPut(appDb, "orders", order);
          await markRelatedNotificationsInSw(appDb, targetId, false, nowIso);
          await appDbPut(appDb, "notifications", {
            id: `sys-${now}`,
            type: "system",
            subType: "info",
            title: "تم التحديث",
            message: `تم تسليم طلب ${order.customerName || ""} (من الإشعار بالخلفية).`,
            isRead: true,
            createdAt: nowIso,
            lastModified: nowIso,
            isDeleted: false,
            targetId: order.id,
          });
          feedbackTitle = "✅ تم تسليم الطلب";
          feedbackBody = order.customerName
            ? `تم تحويل طلب «${order.customerName}» إلى تم التسليم دون فتح التطبيق.`
            : "تم تحويل الطلب إلى تم التسليم.";
          modifiedDb = true;
        }
      }
    } else if (actionId === "postpone_order" && targetId) {
      if (appDb) {
        const order = await appDbGet(appDb, "orders", targetId);
        if (order) {
          const nextDate = new Date(now);
          nextDate.setDate(nextDate.getDate() + 2);
          const nextDateStr = `${nextDate.getFullYear()}-${String(nextDate.getMonth() + 1).padStart(2, "0")}-${String(nextDate.getDate()).padStart(2, "0")}`;
          order.deliveryDate = nextDateStr;
          order.lastModified = nowIso;
          await appDbPut(appDb, "orders", order);
          await markRelatedNotificationsInSw(appDb, targetId, true, nowIso);
          waUrl = buildWhatsappUrlInSw(
            order.phone || (data && data.phone),
            order.customerName || (data && data.customerName),
            nextDateStr
          );
          feedbackTitle = "↻ تم تأجيل الطلب يومين";
          feedbackBody = order.customerName
            ? `تم تأجيل تسليم طلب «${order.customerName}» إلى ${nextDateStr}.`
            : `تم تأجيل موعد التسليم إلى ${nextDateStr}.`;
          modifiedDb = true;
        }
      }
    } else if ((actionId === "done_note" || actionId === "dismiss_note") && targetId) {
      if (appDb) {
        const note = await appDbGet(appDb, "notes", targetId);
        if (note) {
          note.reminderDate = "";
          note.lastModified = nowIso;
          await appDbPut(appDb, "notes", note);
          await markRelatedNotificationsInSw(appDb, targetId, true, nowIso);
          feedbackTitle = "✅ تم إنجاز الملاحظة";
          feedbackBody = `تم إنهاء تذكير "${note.title || "الملاحظة"}" بدون فتح التطبيق.`;
          modifiedDb = true;
        }
      }
    } else if (actionId === "snooze_note" && targetId) {
      const nextTimeIso = new Date(now + 60 * 60 * 1000).toISOString();
      if (appDb) {
        const note = await appDbGet(appDb, "notes", targetId);
        if (note) {
          note.reminderDate = nextTimeIso;
          note.lastModified = nowIso;
          await appDbPut(appDb, "notes", note);
          await markRelatedNotificationsInSw(appDb, targetId, true, nowIso);
          modifiedDb = true;
        }
      }
      feedbackTitle = "⏱ تم تأجيل الملاحظة ساعة";
      feedbackBody = "سيتم تذكيرك بالملاحظة مجدداً بعد 60 دقيقة.";
    } else if (actionId === "disable_item" && targetId) {
      if (appDb) {
        const item = await appDbGet(appDb, "inventory", targetId);
        if (item) {
          item.isDisabled = true;
          item.lastModified = nowIso;
          await appDbPut(appDb, "inventory", item);
          await markRelatedNotificationsInSw(appDb, targetId, true, nowIso);
          feedbackTitle = "⊘ تم تعطيل تنبيهات الصنف";
          feedbackBody = `تم إيقاف تنبيهات نقص المخزون لصنف "${item.name || ""}".`;
          modifiedDb = true;
        }
      }
    } else if (actionId === "snooze_inventory" && targetId) {
      const snoozeMap = (await idbGet("snooze_map")) || {};
      snoozeMap[`inventory_${targetId}`] = now + repeatHours * 60 * 60 * 1000;
      await idbSet("snooze_map", snoozeMap);
      if (appDb) {
        await markRelatedNotificationsInSw(appDb, targetId, false, nowIso);
        modifiedDb = true;
      }
      feedbackTitle = "⏱ تم تأجيل تنبيه المخزون";
      feedbackBody = `سيتم التذكير لاحقاً بعد ${repeatHours} ساعة.`;
    } else if (actionId === "mark_read") {
      if (appDb && targetId) {
        await markRelatedNotificationsInSw(appDb, targetId, false, nowIso);
        modifiedDb = true;
      }
      feedbackTitle = "✅ تم تأكيد القراءة";
      feedbackBody = "تم تسجيل قراءة الإشعار في الخلفية بدون فتح التطبيق.";
    } else if (actionId === "snooze_test") {
      feedbackTitle = "⏱ تم جدولة تذكير بعد دقيقة";
      feedbackBody = "سيصلك إشعار تجريبي جديد خلال 60 ثانية بالخلفية.";
    }
  } finally {
    if (appDb) {
      try { appDb.close(); } catch {}
    }
  }

  if (modifiedDb) {
    try {
      const cfg = (await idbGet("config")) || {};
      const isRealtime = !cfg.syncFrequency || cfg.syncFrequency === "realtime";
      await idbSet("config", { ...cfg, pendingSync: isRealtime, updatedAt: now });
    } catch {}
  }

  // Acknowledge action back to Web Push server scheduler so closed-app repeats stop immediately
  if (targetId && actionId && actionId !== "snooze_test") {
    try {
      const deviceId = (await idbGet("push_device_id")) || "";
      await fetch("/api/push/ack", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ deviceId, targetId, actionId }),
      }).catch(() => {});
    } catch {}
  }

  // Inform any live UI tabs WITHOUT focusing or opening them
  try {
    const windowClients = await self.clients.matchAll({ includeUncontrolled: true, type: "window" });
    windowClients.forEach((client) => {
      client.postMessage({
        type: "SW_NOTIFICATION_ACTION_APPLIED",
        actionId,
        itemType: notifType,
        targetId,
        timestamp: now,
      });
    });
  } catch {}

  // Show silent confirmation toast (with optional direct WhatsApp button on postpone_order)
  try {
    if (self.registration && typeof self.registration.showNotification === "function") {
      const [iconUrl, badgeUrl] = await Promise.all([
        getSwNotificationLogoUrl(),
        getSwNotificationBadgeUrl(),
      ]);
      const toastOptions = {
        body: feedbackBody,
        icon: iconUrl,
        badge: badgeUrl,
        tag: "andrew-action-feedback",
        renotify: true,
        silent: true,
        data: {
          type: "feedback",
          waUrl,
        },
      };
      if (waUrl) {
        try {
          await self.registration.showNotification(feedbackTitle, {
            ...toastOptions,
            actions: [{ action: "whatsapp_order", title: "💬 مراسلة العميل واتساب" }],
          });
        } catch {
          await self.registration.showNotification(feedbackTitle, toastOptions);
        }
      } else {
        await self.registration.showNotification(feedbackTitle, toastOptions);
      }
    }
  } catch {}

  // If test reminder requested, wait 60s inside waitUntil and dispatch fresh interactive test notification
  if (actionId === "snooze_test") {
    await new Promise((r) => setTimeout(r, 60000));
    try {
      if (self.registration && typeof self.registration.showNotification === "function") {
        const [iconUrl, badgeUrl] = await Promise.all([
          getSwNotificationLogoUrl(),
          getSwNotificationBadgeUrl(),
        ]);
        const nextId = `test-snoozed-${Date.now()}`;
        const rawMax = typeof Notification !== "undefined" ? Notification.maxActions : 2;
        const maxActions = typeof rawMax === "number" ? rawMax : 2;
        const opts = {
          body: "تم تنفيذ التأجيل لمدة دقيقة بنجاح بالخلفية بدون فتح التطبيق!",
          icon: iconUrl,
          badge: badgeUrl,
          tag: `alert-test-${nextId}`,
          renotify: true,
          data: { type: "test", subType: "test", targetId: nextId, id: nextId },
        };
        if (maxActions > 0) {
          try {
            await self.registration.showNotification("⏱ تذكير الإشعار التجريبي", {
              ...opts,
              actions: [
                { action: "mark_read", title: "✓ تأكيد القراءة" },
                { action: "snooze_test", title: "⏱ تذكير بعد دقيقة" },
              ].slice(0, maxActions),
            });
            return;
          } catch {}
        }
        await self.registration.showNotification("⏱ تذكير الإشعار التجريبي", opts);
      }
    } catch {}
  }
}

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const action = event.action;
  const data = event.notification.data || {};

  // Clicking an action button executes silently in background WITHOUT opening or focusing the app
  if (action) {
    event.waitUntil(executeSwNotificationAction(action, data));
    return;
  }

  // Do not navigate on auxiliary feedback/progress banners
  if (data.type === "feedback" || data.type === "cloud_sync") {
    return;
  }

  // Tapping the notification body opens/focuses the app cleanly
  const targetType = encodeURIComponent(data.type || "system");
  const targetId = encodeURIComponent(data.targetId || data.id || "");
  const destUrl = targetId ? `/?notifType=${targetType}&targetId=${targetId}` : "/";

  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if ("focus" in client) {
          client.postMessage({
            action: "DEEP_LINK",
            payload: {
              type: data.type || "system",
              targetId: data.targetId || data.id || "",
            },
          });
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(destUrl);
      }
      return undefined;
    })
  );
});
