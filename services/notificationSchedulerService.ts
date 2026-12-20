import { LocalNotifications } from "@capacitor/local-notifications";
import { Capacitor } from "@capacitor/core";
import { loadSettings } from "./settingsService";
import { useAppStore } from "../store/useAppStore";
import { db } from "../db/db";
import {
  AppNotification,
  InventoryItem,
  Note,
  Order,
  OrderStatus,
} from "../types";
import { playNotification } from "./audioService";
import { hapticNotificationWarning } from "./hapticsService";
import {
  isElectron,
  getIpcRenderer,
  getNativeBackgroundNotificationsPlugin,
} from "./platformService";
import {
  getNotificationBrandIconSync,
  getNotificationBadgeIconSync,
  getNotificationBrandDataUrl,
} from "./dynamicIconService";
import { formatArabicError } from "./errorHelper";

export interface NotificationActionDef {
  id: string;
  title: string;
}

export const getDynamicNotificationActions = (
  type?: string,
  subType?: string
): NotificationActionDef[] => {
  switch (type) {
    case "order":
      return [
        { id: "complete_order", title: "✓ تسليم" },
        { id: "postpone_order", title: "↻ تأجيل يومين" },
      ];
    case "note":
      return [
        { id: "done_note", title: "✓ إنجاز" },
        { id: "snooze_note", title: "⏱ تأجيل ساعة" },
      ];
    case "inventory":
      return [
        { id: "disable_item", title: "⊘ تعطيل الصنف" },
        { id: "snooze_inventory", title: "⏱ تذكير لاحقاً" },
      ];
    case "test":
    case "system":
    default:
      if (subType === "low_stock") {
        return [
          { id: "disable_item", title: "⊘ تعطيل الصنف" },
          { id: "snooze_inventory", title: "⏱ تذكير لاحقاً" },
        ];
      }
      return [
        { id: "mark_read", title: "✓ تأكيد القراءة" },
        { id: "snooze_test", title: "⏱ تذكير بعد دقيقة" },
      ];
  }
};

const resolveActionTypeId = (type?: string): string => {
  switch (type) {
    case "order":
      return "ORDER_ACTIONS";
    case "note":
      return "NOTE_ACTIONS";
    case "inventory":
      return "INVENTORY_ACTIONS";
    default:
      return "TEST_ACTIONS";
  }
};

// Store some generic IDs so they don't collide with scheduled alarms (100..200)
let notificationIdCounter = 50000;
let webSchedulerInterval: any = null;
let webExactAlarmTimeout: any = null;
let webVisibilityBound = false;
let pendingRepeatHoursOverride: number | null = null;
let syncNotificationsLock: Promise<{ scheduledCount: number; repeatHours: number }> | null = null;
let checkAlertsLock: Promise<void> | null = null;
let localNotifListenerRegistered = false;

export const INTERNAL_ALERT_EVENT = "andrew-internal-alert";

export const emitInternalAlert = (alert: AppNotification) => {
  if (typeof window === "undefined") return;
  try {
    window.dispatchEvent(
      new CustomEvent<AppNotification>(INTERNAL_ALERT_EVENT, { detail: alert })
    );
  } catch {}
};

// LocalStorage keys for tracking repeat intervals & dynamic action snoozes
const ALERT_LAST_FIRED_KEY = "andrew_alert_last_fired_times";
const EXTERNAL_LAST_FIRED_KEY = "andrew_external_last_fired_times";
const SNOOZE_UNTIL_KEY = "andrew_snooze_until_map";
const BG_SYNC_DB_NAME = "AndrewBackgroundSyncDB";
const BG_SYNC_STORE_NAME = "syncStore";

export interface NotificationChannelDef {
  id: string;
  group: "app" | "other";
  title: string;
  description: string;
  supportsSchedule?: boolean;
  defaultSound?: boolean;
  defaultVibrate?: boolean;
  defaultBanner?: boolean;
  defaultLockScreen?: boolean;
  defaultBadge?: boolean;
}

export const NOTIFICATION_CHANNEL_CATALOG: NotificationChannelDef[] = [
  {
    id: "orders_due",
    group: "app",
    title: "الطلبات ومواعيد التسليم",
    description: "تنبيهات الطلبات القريبة من موعد التسليم والجاهزة للاستلام",
    supportsSchedule: true,
    defaultSound: true,
    defaultVibrate: true,
    defaultBanner: true,
    defaultLockScreen: true,
    defaultBadge: true,
  },
  {
    id: "orders_late",
    group: "app",
    title: "الطلبات المتأخرة والمستعجلة",
    description: "تنبيهات الأولوية العالية للطلبات المتأخرة أو العاجلة",
    supportsSchedule: true,
    defaultSound: true,
    defaultVibrate: true,
    defaultBanner: true,
    defaultLockScreen: true,
    defaultBadge: true,
  },
  {
    id: "low_stock",
    group: "app",
    title: "نواقص المخزون والأقمشة",
    description: "إشعارات انخفاض رصيد الأقمشة والمستلزمات عن الحد الأدنى",
    supportsSchedule: true,
    defaultSound: true,
    defaultVibrate: true,
    defaultBanner: true,
    defaultLockScreen: true,
    defaultBadge: true,
  },
  {
    id: "notes_reminders",
    group: "app",
    title: "الملاحظات والتذكيرات",
    description: "تذكيرات الملاحظات الداخلية ومهام الورشة المؤجلة",
    supportsSchedule: true,
    defaultSound: true,
    defaultVibrate: true,
    defaultBanner: true,
    defaultLockScreen: true,
    defaultBadge: true,
  },
  {
    id: "pos_sales",
    group: "app",
    title: "نقطة البيع والفواتير",
    description: "تأكيدات المبيعات السريعة والفواتير المعلقة والمرتجعات",
    defaultSound: true,
    defaultVibrate: true,
    defaultBanner: true,
    defaultLockScreen: true,
    defaultBadge: true,
  },
  {
    id: "customers",
    group: "app",
    title: "العملاء والتواصل",
    description: "تحديثات العملاء والمقاسات ورسائل الواتساب",
    defaultSound: true,
    defaultVibrate: true,
    defaultBanner: true,
    defaultLockScreen: true,
    defaultBadge: true,
  },
  {
    id: "employees",
    group: "app",
    title: "الموظفين والحضور والرواتب",
    description: "تنبيهات الحضور والانصراف والسلف ومواعيد الرواتب",
    defaultSound: true,
    defaultVibrate: true,
    defaultBanner: true,
    defaultLockScreen: true,
    defaultBadge: true,
  },
  {
    id: "expenses",
    group: "app",
    title: "المصروفات وحركة الخزينة",
    description: "إشعارات تسجيل المصروفات اليومية وتنبيهات الخزينة",
    defaultSound: true,
    defaultVibrate: true,
    defaultBanner: true,
    defaultLockScreen: true,
    defaultBadge: true,
  },
  {
    id: "reports_daily",
    group: "app",
    title: "التقارير والملخص اليومي",
    description: "ملخص المبيعات والأرباح والتسليمات في وقت البدء المحدد",
    supportsSchedule: true,
    defaultSound: true,
    defaultVibrate: false,
    defaultBanner: true,
    defaultLockScreen: true,
    defaultBadge: true,
  },
  {
    id: "calendar_events",
    group: "app",
    title: "تقويم المواعيد والورشة",
    description: "مواعيد القياس والبروفة والتسليمات المجدولة في التقويم",
    supportsSchedule: true,
    defaultSound: true,
    defaultVibrate: true,
    defaultBanner: true,
    defaultLockScreen: true,
    defaultBadge: true,
  },
  {
    id: "cloud_sync",
    group: "app",
    title: "المزامنة والنسخ الاحتياطي",
    description: "إشعارات اكتمال أو تعذر النسخ الاحتياطي السحابي",
    defaultSound: false,
    defaultVibrate: false,
    defaultBanner: true,
    defaultLockScreen: true,
    defaultBadge: false,
  },
  {
    id: "security_alerts",
    group: "app",
    title: "الأمان وتنبيهات النظام",
    description: "تنبيهات القفل وكلمات المرور وتحديثات التطبيق الهامة",
    defaultSound: true,
    defaultVibrate: true,
    defaultBanner: true,
    defaultLockScreen: true,
    defaultBadge: true,
  },
  {
    id: "device_level",
    group: "other",
    title: "الإشعارات على مستوى الجهاز",
    description: "إشعارات التشغيل الخلفي والوصول السريع على الهاتف والكمبيوتر",
    defaultSound: true,
    defaultVibrate: true,
    defaultBanner: true,
    defaultLockScreen: true,
    defaultBadge: true,
  },
  {
    id: "media_upload",
    group: "other",
    title: "قناة رفع الوسائط والملفات",
    description: "شريط تقدم رفع الصور والملفات والنسخ الاحتياطية",
    defaultSound: false,
    defaultVibrate: false,
    defaultBanner: false,
    defaultLockScreen: true,
    defaultBadge: false,
  },
];

export const resolveNotificationChannelId = (
  type?: string,
  subType?: string
): string => {
  if (type === "order") {
    return subType === "late" || subType === "urgent"
      ? "orders_late"
      : "orders_due";
  }
  if (type === "inventory" || subType === "low_stock") return "low_stock";
  if (type === "note" || subType === "reminder") return "notes_reminders";
  if (type === "pos" || type === "sale") return "pos_sales";
  if (type === "customer") return "customers";
  if (type === "employee") return "employees";
  if (type === "expense") return "expenses";
  if (type === "report") return "reports_daily";
  if (type === "calendar") return "calendar_events";
  if (type === "sync" || type === "backup") return "cloud_sync";
  if (type === "security") return "security_alerts";
  return "device_level";
};

export const isInQuietHours = (
  settings: {
    notificationQuietHoursEnabled?: boolean;
    notificationQuietStartHour?: number;
    notificationQuietEndHour?: number;
  },
  nowDate: Date = new Date()
): boolean => {
  if (!settings.notificationQuietHoursEnabled) return false;
  const start = Math.max(0, Math.min(23, Number(settings.notificationQuietStartHour ?? 23)));
  const end = Math.max(0, Math.min(23, Number(settings.notificationQuietEndHour ?? 7)));
  if (start === end) return false;
  const h = nowDate.getHours();
  if (start > end) {
    return h >= start || h < end;
  }
  return h >= start && h < end;
};

export interface NormalizedAlertConfig {
  enabled: boolean;
  orderLeadDays: number;
  notificationHour: number;
  notificationMinute: number;
  repeatIntervalHours: number;
  lowStockAlerts: boolean;
  lowStockThreshold: number;
  enableSounds: boolean;
  enableNotificationSounds: boolean;
  silent: boolean;
  vibrate: boolean;
  showLockScreen: boolean;
  showBanner: boolean;
  showBadges: boolean;
  hideLockDetails: boolean;
  bubbles: boolean;
  allowDnd: boolean;
}

export const getNormalizedAlertConfig = (
  overrideRepeatHours?: number
): NormalizedAlertConfig => {
  const lsSettings = loadSettings();
  let storeSettings: any = null;
  try {
    storeSettings = useAppStore.getState().settings;
  } catch {}
  const s = { ...lsSettings, ...(storeSettings || {}) };

  const rawRepeat =
    overrideRepeatHours !== undefined
      ? overrideRepeatHours
      : pendingRepeatHoursOverride ??
        s.repeatIntervalHours ??
        s.reminderInterval ??
        4;

  const repeatIntervalHours = Math.max(
    1,
    Math.min(48, Math.round(Number(rawRepeat) || 4))
  );
  const rawLead = s.orderLeadDays !== undefined ? s.orderLeadDays : s.urgentThreshold;
  const orderLeadDays = Math.max(0, Math.min(30, Number(rawLead ?? 1)));
  const notificationHour = Math.max(0, Math.min(23, Number(s.notificationHour ?? 9)));
  const notificationMinute = Math.max(0, Math.min(59, Number(s.notificationMinute ?? 0)));
  const lowStockAlerts = s.lowStockAlerts !== false;
  const lowStockThreshold = Math.max(1, Number(s.lowStockThreshold ?? 5));
  const enabled = s.enableNotifications !== false;
  const enableSounds = s.enableSounds !== false;
  const enableNotificationSounds =
    s.enableNotificationSounds !== false && s.notificationRingSound !== false;
  const silentMode = Boolean(s.notificationSilentMode);
  const quietNow = isInQuietHours(s) && !s.notificationAllowDnd;
  const silent = silentMode || quietNow || !enableSounds || !enableNotificationSounds;
  const vibrate =
    !silentMode && !quietNow && s.notificationVibrate !== false;

  return {
    enabled,
    orderLeadDays,
    notificationHour,
    notificationMinute,
    repeatIntervalHours,
    lowStockAlerts,
    lowStockThreshold,
    enableSounds,
    enableNotificationSounds,
    silent,
    vibrate,
    showLockScreen: s.notificationShowLockScreen !== false,
    showBanner: s.notificationShowBanner !== false,
    showBadges: s.notificationShowBadges !== false,
    hideLockDetails: Boolean(s.notificationHideLockDetails),
    bubbles: Boolean(s.notificationBubbles),
    allowDnd: Boolean(s.notificationAllowDnd),
  };
};

const parseLocalDateAtTime = (
  dateStr: string,
  hour: number,
  minute: number
): Date => {
  const trimmed = String(dateStr || "").trim();
  const ymd = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (ymd) {
    return new Date(
      Number(ymd[1]),
      Number(ymd[2]) - 1,
      Number(ymd[3]),
      hour,
      minute,
      0,
      0
    );
  }
  const d = new Date(trimmed);
  if (!isNaN(d.getTime())) {
    d.setHours(hour, minute, 0, 0);
  }
  return d;
};

const isAfterDailyStartTime = (
  nowDate: Date,
  targetHour: number,
  targetMinute: number
): boolean => {
  const h = nowDate.getHours();
  const m = nowDate.getMinutes();
  return h > targetHour || (h === targetHour && m >= targetMinute);
};

const openBackgroundSyncIDB = (): Promise<IDBDatabase | null> => {
  return new Promise((resolve) => {
    if (typeof indexedDB === "undefined") {
      resolve(null);
      return;
    }
    try {
      const req = indexedDB.open(BG_SYNC_DB_NAME, 1);
      req.onupgradeneeded = (event: any) => {
        const database = event.target.result;
        if (!database.objectStoreNames.contains(BG_SYNC_STORE_NAME)) {
          database.createObjectStore(BG_SYNC_STORE_NAME);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
};

const bgIdbPut = async (key: string, value: any): Promise<void> => {
  try {
    const database = await openBackgroundSyncIDB();
    if (!database) return;
    await new Promise<void>((resolve) => {
      try {
        const tx = database.transaction(BG_SYNC_STORE_NAME, "readwrite");
        tx.objectStore(BG_SYNC_STORE_NAME).put(value, key);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      } catch {
        resolve();
      }
    });
  } catch {}
};

const bgIdbGet = async <T = any>(key: string): Promise<T | null> => {
  try {
    const database = await openBackgroundSyncIDB();
    if (!database) return null;
    return await new Promise<T | null>((resolve) => {
      try {
        const tx = database.transaction(BG_SYNC_STORE_NAME, "readonly");
        const req = tx.objectStore(BG_SYNC_STORE_NAME).get(key);
        req.onsuccess = () => resolve((req.result as T) ?? null);
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
  } catch {
    return null;
  }
};

export const syncAlertConfigToBackgroundIDB = async (
  cfg: NormalizedAlertConfig,
  lastFiredMap?: Record<string, number>
): Promise<void> => {
  try {
    const payload = { ...cfg, updatedAt: Date.now() };
    await bgIdbPut("notif_settings", payload);
    if (lastFiredMap) {
      const existing = (await bgIdbGet<Record<string, number>>("notif_last_fired")) || {};
      const merged: Record<string, number> = { ...existing, ...lastFiredMap };
      for (const k of Object.keys(existing)) {
        if (!(k in lastFiredMap) && existing[k] < Date.now() - 7 * 86400000) {
          delete merged[k];
        }
      }
      await bgIdbPut("notif_last_fired", merged);
    }
    if (typeof navigator !== "undefined" && "serviceWorker" in navigator) {
      if (navigator.serviceWorker.controller) {
        navigator.serviceWorker.controller.postMessage({
          type: "NOTIF_SETTINGS_UPDATED",
          notifSettings: payload,
        });
      }
      try {
        const reg: any = await Promise.race([
          navigator.serviceWorker.ready,
          new Promise<null>((r) => setTimeout(() => r(null), 500)),
        ]);
        if (reg?.periodicSync?.register) {
          const minMs = Math.max(15 * 60 * 1000, cfg.repeatIntervalHours * 60 * 60 * 1000);
          await reg.periodicSync
            .register("andrew-periodic-notifications", { minInterval: minMs })
            .catch(() => {});
        }
        if (reg?.sync?.register) {
          await reg.sync.register("andrew-notif-check").catch(() => {});
        }
      } catch {}
    }
  } catch {}
};

const PUSH_DEVICE_ID_KEY = "andrew_push_device_id";
let cachedVapidPublicKey = "";
let webPushSubscribeLock: Promise<boolean> | null = null;
let lastWebPushSyncSignature = "";
let lastWebPushSyncAt = 0;

const urlBase64ToUint8Array = (base64String: string): Uint8Array => {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
};

const getOrCreatePushDeviceId = async (): Promise<string> => {
  try {
    let id = localStorage.getItem(PUSH_DEVICE_ID_KEY);
    if (!id) {
      id = `web-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
      localStorage.setItem(PUSH_DEVICE_ID_KEY, id);
    }
    await bgIdbPut("push_device_id", id);
    return id;
  } catch {
    return `web-${Math.random().toString(36).slice(2, 10)}`;
  }
};

const buildCompactAlertsSnapshot = async () => {
  const state = useAppStore.getState();
  let orders = state.orders;
  let notes = state.notes;
  let inventory = state.inventory;
  let notifications = state.notifications;

  if (!orders || orders.length === 0) orders = await db.orders.toArray().catch(() => []);
  if (!notes || notes.length === 0) notes = await db.notes.toArray().catch(() => []);
  if (!inventory || inventory.length === 0) inventory = await db.inventory.toArray().catch(() => []);
  if (!notifications || notifications.length === 0) notifications = await db.notifications.toArray().catch(() => []);

  const readTargetIds = Array.from(
    new Set(
      (notifications || [])
        .filter((n) => n && !n.isDeleted && n.isRead && n.targetId)
        .map((n) => String(n.targetId))
    )
  );

  const cfg = getNormalizedAlertConfig();
  const readSubKeys: Record<string, boolean> = {};
  for (const n of notifications || []) {
    if (!n || n.isDeleted || !n.isRead || !n.targetId) continue;
    if (n.type === "order") {
      readSubKeys[`order_${n.targetId}_${n.subType || "reminder"}`] = true;
    } else {
      readSubKeys[computeCanonicalAlertKey(n.type, n.subType, n.targetId)] = true;
    }
  }

  return {
    orders: (orders || [])
      .filter((o) => o && !o.isDeleted && o.deliveryDate && o.status !== OrderStatus.COMPLETED && o.status !== OrderStatus.DELIVERED)
      .slice(0, 400)
      .map((o) => ({
        id: o.id,
        customerName: o.customerName || "",
        phone: o.phone || "",
        deliveryDate: o.deliveryDate,
        appointmentTime: o.appointmentTime || "",
        status: o.status,
        isUrgent: Boolean(o.isUrgent),
        isDeleted: Boolean(o.isDeleted),
      })),
    notes: (notes || [])
      .filter((n) => n && !n.isDeleted && n.reminderDate)
      .slice(0, 300)
      .map((n) => ({
        id: n.id,
        title: n.title || "",
        reminderDate: n.reminderDate || "",
        isDeleted: Boolean(n.isDeleted),
      })),
    inventory: (inventory || [])
      .filter((i) => i && !i.isDeleted && !i.isDisabled && !i.isService)
      .slice(0, 400)
      .map((i) => {
        const availableCount = Array.isArray(i.instances)
          ? i.instances.filter((x) => x.status === "available").length
          : 0;
        const minLevel = i.minStockLevel !== undefined ? i.minStockLevel : cfg.lowStockThreshold;
        return {
          id: i.id,
          name: i.name || "",
          availableCount,
          minLevel,
          isDisabled: Boolean(i.isDisabled),
          isService: Boolean(i.isService),
          isDeleted: Boolean(i.isDeleted),
        };
      }),
    readTargetIds,
    readSubKeys,
    snoozeMap: getSnoozeUntilMap(),
    externalLastFired: getExternalLastFiredMap(),
  };
};

const computeCanonicalAlertKey = (
  type?: string,
  subType?: string,
  targetId?: string
): string => {
  const safeTarget = String(targetId || "");
  if (type === "order") return `order_${safeTarget}`;
  if (type === "note") return `note_${safeTarget}_reminder`;
  if (type === "inventory") return `inventory_${safeTarget}_low_stock`;
  return `${type || "system"}_${safeTarget}${subType ? `_${subType}` : ""}`;
};

const buildNativeAlertSnapshot = (
  orders: Order[],
  notes: Note[],
  inventory: InventoryItem[],
  allNotifications: AppNotification[],
  cfg: NormalizedAlertConfig
) => {
  const readKeys: Record<string, boolean> = {};
  const readSubKeys: Record<string, boolean> = {};
  for (const n of allNotifications || []) {
    if (!n || n.isDeleted || !n.isRead || !n.targetId) continue;
    readKeys[computeCanonicalAlertKey(n.type, n.subType, n.targetId)] = true;
    if (n.type === "order") {
      readSubKeys[`order_${n.targetId}_${n.subType || "reminder"}`] = true;
    } else {
      readSubKeys[computeCanonicalAlertKey(n.type, n.subType, n.targetId)] = true;
    }
  }
  return {
    config: {
      enabled: cfg.enabled,
      notificationHour: cfg.notificationHour,
      notificationMinute: cfg.notificationMinute,
      orderLeadDays: cfg.orderLeadDays,
      lowStockAlerts: cfg.lowStockAlerts,
      lowStockThreshold: cfg.lowStockThreshold,
      repeatIntervalHours: cfg.repeatIntervalHours,
      silent: cfg.silent,
    },
    orders: (orders || [])
      .filter(
        (o) =>
          o &&
          !o.isDeleted &&
          o.deliveryDate &&
          o.status !== OrderStatus.COMPLETED &&
          o.status !== OrderStatus.DELIVERED
      )
      .slice(0, 400)
      .map((o) => ({
        id: o.id,
        customerName: o.customerName || "",
        phone: o.phone || "",
        deliveryDate: o.deliveryDate,
        appointmentTime: o.appointmentTime || "",
        status: o.status,
        isUrgent: Boolean(o.isUrgent),
        isDeleted: false,
      })),
    notes: (notes || [])
      .filter((n) => n && !n.isDeleted && n.reminderDate)
      .slice(0, 300)
      .map((n) => ({
        id: n.id,
        title: n.title || "",
        reminderDate: n.reminderDate || "",
        isDeleted: false,
      })),
    inventory: (inventory || [])
      .filter((i) => i && !i.isDeleted && !i.isDisabled && !i.isService)
      .slice(0, 400)
      .map((i) => ({
        id: i.id,
        name: i.name || "",
        availableCount: Array.isArray(i.instances)
          ? i.instances.filter((x) => x.status === "available").length
          : 0,
        minStockLevel:
          i.minStockLevel !== undefined
            ? i.minStockLevel
            : cfg.lowStockThreshold,
        isDisabled: false,
        isService: false,
        isDeleted: false,
      })),
    snoozeMap: getSnoozeUntilMap(),
    readKeys,
    readSubKeys,
  };
};

export const syncWebPushSubscriptionAndSchedules = async (
  force = false,
  keepalive = false
): Promise<boolean> => {
  if (
    typeof window === "undefined" ||
    Capacitor.isNativePlatform() ||
    isElectron() ||
    !window.location.protocol.startsWith("http") ||
    !("serviceWorker" in navigator) ||
    !("PushManager" in window) ||
    !("Notification" in window) ||
    Notification.permission !== "granted"
  ) {
    return false;
  }

  if (webPushSubscribeLock && !force) {
    return webPushSubscribeLock;
  }

  const run = async (): Promise<boolean> => {
    try {
      const reg = await Promise.race([
        navigator.serviceWorker.ready,
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 1500)),
      ]);
      if (!reg || !reg.pushManager) return false;

      if (!cachedVapidPublicKey) {
        const keyRes = await fetch("/api/push/vapid-public-key", { cache: "no-store" }).catch(() => null);
        if (!keyRes || !keyRes.ok) return false;
        const keyData = await keyRes.json().catch(() => null);
        if (!keyData?.publicKey) return false;
        cachedVapidPublicKey = String(keyData.publicKey);
      }

      let sub = await reg.pushManager.getSubscription().catch(() => null);
      if (!sub) {
        const appServerKey = urlBase64ToUint8Array(cachedVapidPublicKey);
        sub = await reg.pushManager
          .subscribe({
            userVisibleOnly: true,
            applicationServerKey: appServerKey as unknown as BufferSource,
          })
          .catch(() => null);
      }
      if (!sub) return false;

      const deviceId = await getOrCreatePushDeviceId();
      const cfg = getNormalizedAlertConfig();
      const alertsSnapshot = await buildCompactAlertsSnapshot();
      const timeZone = (() => {
        try {
          return Intl.DateTimeFormat().resolvedOptions().timeZone || "";
        } catch {
          return "";
        }
      })();
      const timezoneOffsetMinutes = new Date().getTimezoneOffset();

      const bodyObj = {
        deviceId,
        subscription: sub.toJSON(),
        timezoneOffsetMinutes,
        timeZone,
        settings: {
          enabled: cfg.enabled,
          orderLeadDays: cfg.orderLeadDays,
          notificationHour: cfg.notificationHour,
          notificationMinute: cfg.notificationMinute,
          repeatIntervalHours: cfg.repeatIntervalHours,
          lowStockAlerts: cfg.lowStockAlerts,
          lowStockThreshold: cfg.lowStockThreshold,
          silent: cfg.silent,
        },
        alertsSnapshot,
      };

      const sig = JSON.stringify({ s: bodyObj.settings, a: bodyObj.alertsSnapshot, e: sub.endpoint });
      const now = Date.now();
      if (!force && sig === lastWebPushSyncSignature && now - lastWebPushSyncAt < 30000) {
        return true;
      }

      const res = await fetch("/api/push/sync-schedules", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(bodyObj),
        keepalive,
      }).catch(() => null);

      if (res && res.ok) {
        lastWebPushSyncSignature = sig;
        lastWebPushSyncAt = now;
        return true;
      }
      return false;
    } catch {
      return false;
    }
  };

  webPushSubscribeLock = run().finally(() => {
    webPushSubscribeLock = null;
  });
  return webPushSubscribeLock;
};

const getAlertLastFiredMap = (): Record<string, number> => {
  try {
    const raw = localStorage.getItem(ALERT_LAST_FIRED_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
};

const setAlertLastFiredMap = (map: Record<string, number>) => {
  try {
    localStorage.setItem(ALERT_LAST_FIRED_KEY, JSON.stringify(map));
    void bgIdbPut("notif_last_fired", map);
  } catch {}
};

const getExternalLastFiredMap = (): Record<string, number> => {
  try {
    const raw = localStorage.getItem(EXTERNAL_LAST_FIRED_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
};

const setExternalLastFiredMap = (map: Record<string, number>) => {
  try {
    localStorage.setItem(EXTERNAL_LAST_FIRED_KEY, JSON.stringify(map));
    void bgIdbPut("external_last_fired", map);
  } catch {}
};

export const getSnoozeUntilMap = (): Record<string, number> => {
  try {
    const raw = localStorage.getItem(SNOOZE_UNTIL_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
};

export const isSnoozedInStorage = (key: string): boolean => {
  if (!key) return false;
  const map = getSnoozeUntilMap();
  const until = map[key];
  return typeof until === "number" && until > Date.now();
};

const syncSnoozeMapToBackgroundIDB = async (map: Record<string, number>) => {
  await bgIdbPut("snooze_map", map);
};

export const formatLocalYMD = (date: Date = new Date()): string => {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
};

export const recordSnoozeUntil = (key: string, untilMs: number) => {
  if (!key) return;
  try {
    const map = getSnoozeUntilMap();
    const now = Date.now();
    for (const k of Object.keys(map)) {
      if (map[k] <= now) delete map[k];
    }
    map[key] = untilMs;
    localStorage.setItem(SNOOZE_UNTIL_KEY, JSON.stringify(map));
    void syncSnoozeMapToBackgroundIDB(map);
  } catch {}
};

export const closeSwNotificationsByTarget = async (
  type: string,
  targetId: string
): Promise<void> => {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;
  try {
    const reg = await Promise.race([
      navigator.serviceWorker.ready,
      new Promise<null>((r) => setTimeout(() => r(null), 400)),
    ]);
    if (!reg || typeof reg.getNotifications !== "function") return;
    const expectedTag = targetId ? `alert-${type}-${targetId}` : "";
    const list = await reg.getNotifications(expectedTag ? { tag: expectedTag } : undefined);
    list.forEach((n) => {
      if (!expectedTag || n.tag === expectedTag || n.data?.targetId === targetId) {
        try {
          n.close();
        } catch {}
      }
    });
  } catch {}
};

export const clearAlertCooldownsForTarget = async (
  type: string,
  targetId: string
): Promise<void> => {
  if (!targetId) return;
  try {
    const map = getAlertLastFiredMap();
    const extMap = getExternalLastFiredMap();
    let changed = false;
    let extChanged = false;
    const keysToRemove = [
      `${type}_${targetId}`,
      `${type}_${targetId}_reminder`,
      `${type}_${targetId}_low_stock`,
      `unread_store_${targetId}`,
    ];
    for (const k of keysToRemove) {
      if (k in map) {
        delete map[k];
        changed = true;
      }
      if (k in extMap) {
        delete extMap[k];
        extChanged = true;
      }
    }
    if (changed) {
      setAlertLastFiredMap(map);
    }
    if (extChanged) {
      setExternalLastFiredMap(extMap);
    }
    const prefix = type === "order" ? "ord_" : type === "inventory" ? "inv_" : "note_";
    localStorage.removeItem(`alert_last_ts_${prefix}${targetId}`);
  } catch {}
  await closeSwNotificationsByTarget(type, targetId);
};

export const consumeAndApplyPendingAndroidActions = async (
  applyFn: (act: {
    actionId: string;
    type: string;
    subType?: string;
    targetId: string;
    title?: string;
    body?: string;
    phone?: string;
    customerName?: string;
  }) => Promise<void> | void
) => {
  if (!Capacitor.isNativePlatform() || Capacitor.getPlatform() !== "android") {
    return;
  }
  const plugin = getNativeBackgroundNotificationsPlugin();
  if (!plugin?.consumePendingActions) return;
  try {
    const res = await plugin.consumePendingActions();
    const actions = Array.isArray(res?.actions) ? res.actions : [];
    for (const act of actions) {
      if (act && typeof act.actionId === "string" && act.actionId) {
        await applyFn({
          actionId: String(act.actionId),
          type: String(act.type || "system"),
          subType: act.subType ? String(act.subType) : "",
          targetId: String(act.targetId || ""),
          title: act.title ? String(act.title) : "",
          body: act.body ? String(act.body) : "",
          phone: act.phone ? String(act.phone) : "",
          customerName: act.customerName ? String(act.customerName) : "",
        });
      }
    }
  } catch (e) {
    console.warn("Failed to consume pending Android actions:", e);
  }
};

// Helper to show modern native notifications across Web, Windows Electron, Android, and iOS
export const showWebNotification = async (
  title: string,
  body: string,
  extra?: any
): Promise<boolean> => {
  if (typeof window === "undefined") return false;

  const cfg = getNormalizedAlertConfig();
  if (!cfg.enabled && !extra?.forceTest) {
    return false;
  }

  const notifType = String(extra?.type || "system");
  const notifSubType = extra?.subType ? String(extra.subType) : "";
  const channelId = String(
    extra?.channelId || resolveNotificationChannelId(notifType, notifSubType)
  );
  const lsSettings = loadSettings();
  let storeSettings: any = null;
  try {
    storeSettings = useAppStore.getState().settings;
  } catch {}
  const mergedSettings = { ...lsSettings, ...(storeSettings || {}) };
  const channelPref = mergedSettings.notificationChannels?.[channelId];

  if (channelPref && channelPref.enabled === false && !extra?.forceTest) {
    return false;
  }

  const targetId = String(extra?.targetId || extra?.id || "");
  const channelSilent =
    channelPref?.silent === true || channelPref?.sound === false;
  const isSilent =
    extra?.silent !== undefined
      ? Boolean(extra.silent)
      : cfg.silent || channelSilent;
  const shouldVibrate =
    !mergedSettings.notificationSilentMode &&
    cfg.vibrate &&
    channelPref?.vibrate !== false;
  const hideDetails =
    Boolean(channelPref?.hideLockDetails ?? cfg.hideLockDetails);
  const displayBody =
    hideDetails && !extra?.forceTest ? "لديك إشعار جديد — افتح التطبيق لعرض التفاصيل" : body;

  const dynActions: NotificationActionDef[] =
    Array.isArray(extra?.actions) && extra.actions.length > 0
      ? extra.actions
      : getDynamicNotificationActions(notifType, notifSubType);

  const enrichedExtra = {
    ...(extra || {}),
    type: notifType,
    subType: notifSubType,
    channelId,
    targetId,
    id: extra?.id || targetId || `${notifType}-${Date.now()}`,
    phone: extra?.phone || "",
    customerName: extra?.customerName || "",
    silent: isSilent,
    repeatHours: extra?.repeatHours || channelPref?.repeatHours || cfg.repeatIntervalHours,
  };

  // Sound & Haptic sensory feedback (only when document is visible & notification sound allowed)
  try {
    if (document.visibilityState === "visible") {
      if (!isSilent) {
        playNotification();
      }
      if (shouldVibrate) {
        hapticNotificationWarning();
      }
    }
  } catch {}

  // 1. Electron Desktop (Windows / PC) with interactive toast buttons & app logo
  try {
    if (isElectron()) {
      const ipcRenderer = getIpcRenderer();
      if (ipcRenderer) {
        ipcRenderer.send("show-notification", {
          title,
          body,
          silent: isSilent,
          actions: dynActions.map((a) => ({
            id: a.id,
            text: a.title,
            type: "button",
          })),
          data: {
            ...enrichedExtra,
            silent: isSilent,
            actionMap: dynActions.map((a) => a.id),
          },
        });
        return true;
      }
    }
  } catch (e) {
    console.warn("Electron notification dispatch failed:", e);
  }

  // 2. Native Capacitor (Android & iOS)
  if (Capacitor.isNativePlatform()) {
    try {
      let hasPermission = await LocalNotifications.checkPermissions();
      if (hasPermission.display !== "granted") {
        hasPermission = await LocalNotifications.requestPermissions();
        if (hasPermission.display !== "granted") return false;
      }

      const notifId = ++notificationIdCounter;
      const androidPlugin =
        Capacitor.getPlatform() === "android"
          ? getNativeBackgroundNotificationsPlugin()
          : null;

      if (androidPlugin?.showWithActions) {
        await androidPlugin.showWithActions({
          id: notifId,
          title,
          body,
          extra: enrichedExtra,
          actions: dynActions,
        });
        return true;
      }

      const isIosNative = Capacitor.getPlatform() === "ios";
      await LocalNotifications.schedule({
        notifications: [
          {
            title,
            body,
            id: notifId,
            schedule: { at: new Date(Date.now() + 250) },
            extra: enrichedExtra,
            actionTypeId: resolveActionTypeId(notifType),
            ...(isIosNative
              ? {}
              : {
                  smallIcon: "ic_stat_icon",
                  iconColor: "#F59E0B",
                }),
          },
        ],
      });
      return true;
    } catch (e) {
      console.warn("Capacitor local notification schedule failed:", e);
    }
  }

  // 3. Web / PWA / iPhone iOS Safari (PWA standalone)
  if (!("Notification" in window)) {
    console.warn("Notifications API not supported in this environment");
    return false;
  }

  if (Notification.permission === "default") {
    try {
      const perm = await Notification.requestPermission();
      if (perm !== "granted") return false;
    } catch {
      return false;
    }
  } else if (Notification.permission !== "granted") {
    return false;
  }

  const swData = {
    ...enrichedExtra,
    title,
    body,
    actions: dynActions,
  };

  const swBrandIcon = getNotificationBrandIconSync();
  const swBadgeIcon = getNotificationBadgeIconSync();
  const directBrandIcon = swBrandIcon || getNotificationBrandDataUrl() || "/pwa-192x192.png";

  // Try service worker with short 900ms timeout race to prevent hanging
  if ("serviceWorker" in navigator) {
    try {
      const reg = await Promise.race([
        navigator.serviceWorker.ready,
        new Promise<null>((_, reject) =>
          setTimeout(() => reject(new Error("SW timeout")), 900)
        ),
      ]);
      if (reg && "showNotification" in reg) {
        const rawMax = (Notification as any)?.maxActions;
        const maxActions = typeof rawMax === "number" ? rawMax : 2;
        const tag = targetId
          ? `alert-${notifType}-${targetId}`
          : `alert-${notifType}-${Date.now()}`;
        const baseOptions: any = {
          body: displayBody,
          icon: swBrandIcon,
          badge: swBadgeIcon,
          ...(isSilent
            ? { silent: true }
            : shouldVibrate
              ? { vibrate: [150, 80, 150] }
              : {}),
          data: swData,
          tag,
          renotify: true,
        };
        if (maxActions > 0 && dynActions.length > 0) {
          try {
            await (reg as any).showNotification(title, {
              ...baseOptions,
              actions: dynActions
                .slice(0, maxActions)
                .map((a) => ({ action: a.id, title: a.title })),
            });
            return true;
          } catch {
            // Fallback without actions if WebKit / browser rejects actions property
          }
        }
        await (reg as any).showNotification(title, baseOptions);
        return true;
      }
    } catch {
      // Fallback to HTML5 Notification below
    }
  }

  // Fallback to direct HTML5 Notification
  try {
    const notif = new Notification(title, {
      body: displayBody,
      icon: directBrandIcon,
      badge: swBadgeIcon,
      silent: isSilent,
      data: swData,
    });
    notif.onclick = () => {
      try {
        window.focus();
      } catch {}
    };
    return true;
  } catch (err) {
    console.warn("HTML5 Notification creation failed:", err);
    return false;
  }
};

// Interactive test external notification function for settings and permissions
export const testExternalNotification = async (): Promise<{
  success: boolean;
  message: string;
}> => {
  if (typeof window === "undefined") {
    return { success: false, message: "بيئة التشغيل غير مهيأة" };
  }

  if (Capacitor.isNativePlatform()) {
    try {
      let status = await LocalNotifications.checkPermissions();
      if (status.display !== "granted") {
        status = await LocalNotifications.requestPermissions();
      }
      if (status.display !== "granted") {
        return {
          success: false,
          message: "إذن الإشعارات مرفوض. يرجى تفعيله من إعدادات الجهاز.",
        };
      }
    } catch (e: any) {
      return {
        success: false,
        message: formatArabicError(e, "تعذر التحقق من إذن الإشعارات."),
      };
    }
  } else if (!isElectron()) {
    if (!("Notification" in window)) {
      return {
        success: false,
        message:
          "المتصفح الحالي لا يدعم إشعارات الويب المباشرة. على أجهزة آيفون (iOS 16.4+)، يرجى إضافة التطبيق للشاشة الرئيسية (Add to Home Screen) لتفعيل إشعارات الويب.",
      };
    }
    if (Notification.permission === "default") {
      const perm = await Notification.requestPermission().catch(() => "denied");
      if (perm !== "granted") {
        return {
          success: false,
          message: "تم رفض أو تجاهل إذن الإشعارات من المتصفح.",
        };
      }
    } else if (Notification.permission === "denied") {
      return {
        success: false,
        message:
          "تم حظر الإشعارات مسبقاً في هذا المتصفح. يرجى الدخول لإعدادات الموقع والضغط على (السماح بالإشعارات).",
      };
    }
  }

  const testTargetId = `test-alert-${Date.now()}`;
  const title = isElectron()
    ? "تجربة إشعار ويندوز التفاعلي 🔔"
    : Capacitor.isNativePlatform()
      ? `تجربة إشعار ${Capacitor.getPlatform() === "ios" ? "آيفون" : "أندرويد"} التفاعلي 🔔`
      : "تجربة إشعار الويب التفاعلي 🔔";
  const body =
    "اضغط على أي زر بالأسفل لتجربة التنفيذ الفوري في الخلفية بدون فتح التطبيق!";

  const success = await showWebNotification(title, body, {
    type: "test",
    subType: "test",
    targetId: testTargetId,
    id: testTargetId,
  });

  if (!Capacitor.isNativePlatform() && !isElectron()) {
    void syncWebPushSubscriptionAndSchedules(true);
  }

  if (success) {
    if (isElectron()) {
      return {
        success: true,
        message: "تم إرسال إشعار ويندوز مزود بأزرار التفاعل بنجاح!",
      };
    }
    if (Capacitor.isNativePlatform()) {
      return {
        success: true,
        message: `تم إرسال الإشعار الخارجي التفاعلي على نظام ${
          Capacitor.getPlatform() === "ios" ? "آيفون" : "أندرويد"
        } بنجاح!`,
      };
    }
    return {
      success: true,
      message: "تم إرسال الإشعار الخارجي وتفعيل استقبال التنبيهات السحابية أثناء إغلاق التطبيق بنجاح!",
    };
  }

  return {
    success: false,
    message: "تعذر إرسال الإشعار الخارجي، تأكد من إعدادات النظام أو PWA.",
  };
};

// Interactive test internal notification (in-app center + floating toast + sound)
export const testInternalNotification = async (): Promise<{
  success: boolean;
  message: string;
}> => {
  if (typeof window === "undefined") {
    return { success: false, message: "بيئة التشغيل غير مهيأة" };
  }
  const cfg = getNormalizedAlertConfig();
  const nowIso = new Date().toISOString();
  const testNotif: AppNotification = {
    id: `test-internal-${Date.now()}`,
    type: "system",
    subType: "info",
    title: "🔔 تجربة الإشعار الداخلي الفوري",
    message: `يعمل نظام التنبيهات الداخلية وجدولة التكرار (كل ${cfg.repeatIntervalHours} س، بدءاً من ${String(cfg.notificationHour).padStart(2, "0")}:${String(cfg.notificationMinute).padStart(2, "0")}، قبل الموعد بـ ${cfg.orderLeadDays} يوم) بنجاح.`,
    isRead: false,
    createdAt: nowIso,
    lastModified: nowIso,
    isDeleted: false,
    targetId: `test-internal-${Date.now()}`,
  };
  await useAppStore.getState().addNotification(testNotif);
  emitInternalAlert(testNotif);
  return {
    success: true,
    message: "تم إرسال الإشعار الداخلي إلى مركز التنبيهات والواجهة بنجاح!",
  };
};

// Unified Scheduler & Poller for BOTH Internal Notifications and External OS/Web Notifications
// driven strictly by Settings -> Alerts tab (orderLeadDays, notificationHour/Minute, repeatIntervalHours)
export const checkAndTriggerWebNotifications = async (overrides?: {
  orders?: Order[];
  notes?: Note[];
  inventory?: InventoryItem[];
  overrideRepeatHours?: number;
}): Promise<void> => {
  if (checkAlertsLock) {
    await checkAlertsLock.catch(() => {});
  }

  const execute = async () => {
    try {
      const cfg = getNormalizedAlertConfig(overrides?.overrideRepeatHours);
      if (!cfg.enabled) {
        return;
      }
      const nowDate = new Date();
      const now = nowDate.getTime();
      const [swLastFired, swExtFired] = await Promise.all([
        bgIdbGet<Record<string, number>>("notif_last_fired"),
        bgIdbGet<Record<string, number>>("external_last_fired"),
      ]);
      const lastFiredMap: Record<string, number> = {
        ...(swLastFired || {}),
        ...getAlertLastFiredMap(),
      };
      const externalFiredMap: Record<string, number> = {
        ...(swExtFired || {}),
        ...getExternalLastFiredMap(),
      };

      const repeatHours = cfg.repeatIntervalHours;
      const repeatIntervalMs = Math.max(1, repeatHours) * 60 * 60 * 1000;
      const targetHour = cfg.notificationHour;
      const targetMinute = cfg.notificationMinute;
      const daysOffset = cfg.orderLeadDays;
      const duringDailyWindow = isAfterDailyStartTime(
        nowDate,
        targetHour,
        targetMinute
      );

      // Load data with fallback to store then IndexedDB
      let orders = overrides?.orders && overrides.orders.length > 0
        ? overrides.orders
        : useAppStore.getState().orders;
      if (!orders || orders.length === 0) {
        orders = await db.orders.toArray();
      }
      let notes = overrides?.notes && overrides.notes.length > 0
        ? overrides.notes
        : useAppStore.getState().notes;
      if (!notes || notes.length === 0) {
        notes = await db.notes.toArray();
      }
      let inventory = overrides?.inventory && overrides.inventory.length > 0
        ? overrides.inventory
        : useAppStore.getState().inventory;
      if (!inventory || inventory.length === 0) {
        inventory = await db.inventory.toArray();
      }

      let allNotifications = await db.notifications.toArray();
      const storeNotifs = useAppStore.getState().notifications || [];
      if (storeNotifs.length > 0) {
        const dbIds = new Set(allNotifications.map((n) => n.id));
        const missingFromDb = storeNotifs.filter((n) => n && !dbIds.has(n.id));
        if (missingFromDb.length > 0) {
          allNotifications = [...missingFromDb, ...allNotifications];
        }
      }

      // Consume notifications that already fired while the app was closed (Android, Electron, iOS, SW)
      const bgFiredAlerts: Array<{
        key: string;
        type: string;
        subType: string;
        targetId: string;
        title: string;
        body: string;
        firedAt: number;
      }> = [];

      if (Capacitor.isNativePlatform() && Capacitor.getPlatform() === "android") {
        const androidPlugin = getNativeBackgroundNotificationsPlugin();
        if (androidPlugin?.consumeFiredBackgroundNotifications) {
          try {
            const consumed = await androidPlugin.consumeFiredBackgroundNotifications();
            const nativeExt = consumed?.extLastFired || {};
            for (const [k, ts] of Object.entries(nativeExt)) {
              const numTs = Number(ts || 0);
              if (numTs > (externalFiredMap[k] || 0)) {
                externalFiredMap[k] = numTs;
              }
            }
            for (const a of consumed?.firedAlerts || []) {
              if (!a || !a.targetId) continue;
              bgFiredAlerts.push({
                key:
                  a.key ||
                  computeCanonicalAlertKey(a.type, a.subType, a.targetId),
                type: a.type || "system",
                subType: a.subType || "reminder",
                targetId: String(a.targetId),
                title: String(a.title || "تنبيه"),
                body: String(a.body || ""),
                firedAt: Number(a.firedAt || now),
              });
            }
          } catch {}
        }
      } else if (Capacitor.isNativePlatform() && Capacitor.getPlatform() === "ios") {
        try {
          const delivered = await LocalNotifications.getDeliveredNotifications();
          for (const dn of delivered?.notifications || []) {
            const extra = dn?.extra || {};
            const dType = String(extra.type || "");
            const dTargetId = String(extra.targetId || extra.id || "");
            if (!dTargetId || (dType !== "order" && dType !== "note" && dType !== "inventory")) {
              continue;
            }
            const dSubType = String(
              extra.subType || (dType === "inventory" ? "low_stock" : "reminder")
            );
            const dKey = computeCanonicalAlertKey(dType, dSubType, dTargetId);
            const scheduledTs = Number(extra.scheduledAt || 0);
            const firedAt =
              scheduledTs > 0 && scheduledTs <= now
                ? scheduledTs
                : Math.min(now, Number(externalFiredMap[dKey] || now));
            bgFiredAlerts.push({
              key: dKey,
              type: dType,
              subType: dSubType,
              targetId: dTargetId,
              title: String(dn.title || "تنبيه"),
              body: String(dn.body || ""),
              firedAt,
            });
          }
        } catch {}
      } else if (isElectron()) {
        const ipc = getIpcRenderer();
        if (ipc) {
          try {
            const consumed = await ipc.invoke("consume-fired-desktop-notifications");
            const deskExt = consumed?.extLastFired || {};
            for (const [k, ts] of Object.entries(deskExt)) {
              const numTs = Number(ts || 0);
              if (numTs > (externalFiredMap[k] || 0)) {
                externalFiredMap[k] = numTs;
              }
            }
            for (const a of consumed?.firedAlerts || []) {
              if (!a || !a.targetId) continue;
              bgFiredAlerts.push({
                key:
                  a.key ||
                  computeCanonicalAlertKey(a.type, a.subType, a.targetId),
                type: a.type || "system",
                subType: a.subType || "reminder",
                targetId: String(a.targetId),
                title: String(a.title || "تنبيه"),
                body: String(a.body || ""),
                firedAt: Number(a.firedAt || now),
              });
            }
          } catch {}
        }
      }

      for (const a of bgFiredAlerts) {
        if (!a.key || !a.targetId) continue;
        const firedAt = Math.min(now, Math.max(1, a.firedAt));
        if (firedAt > (externalFiredMap[a.key] || 0)) {
          externalFiredMap[a.key] = firedAt;
        }
        if (firedAt > (lastFiredMap[a.key] || 0)) {
          lastFiredMap[a.key] = firedAt;
        }
        const alreadyInCenter = allNotifications.find((n) => {
          if (!n || n.isDeleted || n.targetId !== a.targetId) return false;
          if (a.type === "order") {
            return (
              n.type === "order" ||
              n.subType === "late" ||
              n.subType === "urgent" ||
              n.subType === "reminder"
            );
          }
          return n.type === a.type && n.subType === a.subType;
        });
        if (!alreadyInCenter) {
          const iso = new Date(firedAt).toISOString();
          const hydratedNotif: AppNotification = {
            id: `notif-${a.type}-${a.targetId}-${firedAt}`,
            type: (a.type === "order" || a.type === "note" || a.type === "inventory"
              ? a.type
              : "system") as AppNotification["type"],
            subType: (a.subType === "urgent" ||
            a.subType === "late" ||
            a.subType === "low_stock" ||
            a.subType === "reminder"
              ? a.subType
              : "reminder") as AppNotification["subType"],
            title: a.title,
            message: a.body,
            isRead: false,
            createdAt: iso,
            lastModified: iso,
            isDeleted: false,
            targetId: a.targetId,
          };
          await useAppStore
            .getState()
            .addNotification(hydratedNotif, { silent: true });
          allNotifications = [hydratedNotif, ...allNotifications];
        }
      }

      const canDispatchWebUi =
        isElectron() ||
        Capacitor.isNativePlatform() ||
        (typeof window !== "undefined" &&
          "Notification" in window &&
          Notification.permission === "granted");

      const computeOrderLeadInfo = (order: Order) => {
        let deliveryD = parseLocalDateAtTime(
          order.deliveryDate,
          targetHour,
          targetMinute
        );
        let hasSpecificTime = false;
        if (order.appointmentTime) {
          const [hours, minutes] = order.appointmentTime.split(":").map(Number);
          if (!isNaN(hours) && !isNaN(minutes)) {
            deliveryD = parseLocalDateAtTime(order.deliveryDate, hours, minutes);
            hasSpecificTime = true;
          }
        }
        const leadDate = new Date(deliveryD.getTime());
        leadDate.setDate(leadDate.getDate() - daysOffset);
        const isTodayAppt =
          hasSpecificTime && deliveryD.toDateString() === nowDate.toDateString();
        return { deliveryD, leadDate, hasSpecificTime, isTodayAppt };
      };

      // 1. Check Orders Near Delivery & Overdue Orders (Internal + External unified)
      for (const order of orders) {
        if (
          order.status !== OrderStatus.COMPLETED &&
          order.status !== OrderStatus.DELIVERED &&
          order.deliveryDate &&
          !order.isDeleted
        ) {
          if (isSnoozedInStorage(`order_${order.id}`)) continue;

          const { deliveryD, leadDate } = computeOrderLeadInfo(order);
          if (isNaN(deliveryD.getTime())) continue;

          const diffMs = deliveryD.getTime() - now;
          const isLate = diffMs < 0;
          if (isLate || now >= leadDate.getTime()) {
            const diffDays = Math.max(1, Math.ceil(Math.abs(diffMs) / 86400000));
            const subType = (isLate
              ? "late"
              : order.isUrgent
              ? "urgent"
              : "reminder") as "late" | "urgent" | "reminder";
            const key = `order_${order.id}`;

            // Match same or higher urgency so reading an earlier "reminder" never silences "urgent" or "late"
            const matchingOrderNotifs = allNotifications.filter(
              (n) =>
                n.targetId === order.id &&
                !n.isDeleted &&
                (n.type === "order" ||
                  n.subType === "urgent" ||
                  n.subType === "reminder" ||
                  n.subType === "late") &&
                (subType === "late"
                  ? n.subType === "late"
                  : subType === "urgent"
                  ? n.subType === "urgent" || n.subType === "late"
                  : n.subType === "reminder" ||
                    n.subType === "urgent" ||
                    n.subType === "late")
            );
            const existingNotif =
              matchingOrderNotifs.find((n) => !n.isRead) || matchingOrderNotifs[0];

            const title = isLate
              ? "⚠️ تنبيه: تأخر موعد التسليم"
              : order.isUrgent
              ? "🚨 طلب مستعجل وهام"
              : "📦 اقتراب موعد التسليم";
            const message = isLate
              ? `تنبيه هام: تأخر تسليم طلب العميل "${order.customerName}" بمقدار ${diffDays} يوم عن الموعد المحدد.`
              : `تذكير: طلب العميل "${order.customerName}" متبقي على موعد تسليمه ${diffDays} أيام فقط.`;

            let firedInitialOrRepeated = false;
            if (!existingNotif) {
              const nowIso = new Date(now).toISOString();
              const sysNotif: AppNotification = {
                id: `notif-order-${order.id}-${Date.now()}`,
                type: "order",
                subType,
                title,
                message,
                isRead: false,
                createdAt: nowIso,
                lastModified: nowIso,
                isDeleted: false,
                targetId: order.id,
              };

              await useAppStore.getState().addNotification(sysNotif);
              allNotifications = [sysNotif, ...allNotifications];
              emitInternalAlert(sysNotif);
              lastFiredMap[key] = now;
              firedInitialOrRepeated = true;
            } else if (!existingNotif.isRead) {
              const lastFired =
                lastFiredMap[key] || new Date(existingNotif.createdAt).getTime();
              if (now - lastFired >= repeatIntervalMs) {
                const nowIso = new Date(now).toISOString();
                const repeatTitle = isLate
                  ? `⚠️ تذكير متكرر: طلب متأخر عن التسليم`
                  : order.isUrgent
                    ? `🚨 تذكير متكرر: طلب مستعجل وهام`
                    : `📦 تذكير متكرر: اقتراب موعد التسليم`;
                const repeatMsg = `${message} (تذكير كل ${repeatHours} س)`;
                await useAppStore.getState().refreshNotification(
                  existingNotif.id,
                  {
                    title: repeatTitle,
                    message: repeatMsg,
                    subType,
                    createdAt: nowIso,
                  },
                  { playSound: !canDispatchWebUi }
                );
                emitInternalAlert({
                  ...existingNotif,
                  title: repeatTitle,
                  message: repeatMsg,
                  subType,
                  createdAt: nowIso,
                });
                lastFiredMap[key] = now;
                firedInitialOrRepeated = true;
              }
            } else {
              delete lastFiredMap[key];
              delete externalFiredMap[key];
            }

            if (canDispatchWebUi && (!existingNotif || !existingNotif.isRead)) {
              const lastExtFired = externalFiredMap[key] || 0;
              if (!lastExtFired || now - lastExtFired >= repeatIntervalMs) {
                const isRepeatExt = Boolean(lastExtFired);
                const extTitle = isRepeatExt
                  ? isLate
                    ? `⚠️ تذكير متكرر: طلب متأخر عن التسليم`
                    : order.isUrgent
                      ? `🚨 تذكير متكرر: طلب مستعجل وهام`
                      : `📦 تذكير متكرر: اقتراب موعد التسليم`
                  : title;
                const extMsg = isRepeatExt ? `${message} (تذكير كل ${repeatHours} س)` : message;
                const sent = await showWebNotification(extTitle, extMsg, {
                  type: "order",
                  subType,
                  targetId: order.id,
                  id: order.id,
                  phone: order.phone || "",
                  customerName: order.customerName || "",
                  repeatHours,
                  silent: cfg.silent,
                });
                if (sent) externalFiredMap[key] = now;
              }
            }
          }
        }
      }

      // 2. Check Active Note Reminders (fires at note.reminderDate or daily time if date-only, repeats per repeatIntervalHours)
      for (const note of notes) {
        if (note.reminderDate && !note.isDeleted) {
          if (isSnoozedInStorage(`note_${note.id}`)) continue;
          const isDateOnly = /^\d{4}-\d{2}-\d{2}$/.test(String(note.reminderDate).trim());
          const reminderTime = isDateOnly
            ? parseLocalDateAtTime(note.reminderDate, targetHour, targetMinute).getTime()
            : new Date(note.reminderDate).getTime();

          if (!isNaN(reminderTime) && now >= reminderTime) {
            const subType = "reminder" as const;
            const key = `note_${note.id}_${subType}`;

            const existingNotif = allNotifications.find(
              (n) => n.targetId === note.id && n.subType === subType && !n.isDeleted
            );

            const title = `🔔 تذكير هام بالملاحظة`;
            const message = `تذكير: حان وقت الملاحظة "${note.title || "بدون عنوان"}". يرجى الاطلاع واتخاذ الإجراء اللازم.`;
            let firedInitialOrRepeated = false;

            if (!existingNotif) {
              const nowIso = new Date(now).toISOString();
              const sysNotif: AppNotification = {
                id: `notif-note-${note.id}-${Date.now()}`,
                type: "note",
                subType,
                title,
                message,
                isRead: false,
                createdAt: nowIso,
                lastModified: nowIso,
                isDeleted: false,
                targetId: note.id,
              };

              await useAppStore.getState().addNotification(sysNotif);
              allNotifications = [sysNotif, ...allNotifications];
              emitInternalAlert(sysNotif);
              lastFiredMap[key] = now;
              firedInitialOrRepeated = true;
            } else if (!existingNotif.isRead) {
              const lastFired =
                lastFiredMap[key] || new Date(existingNotif.createdAt).getTime();
              if (now - lastFired >= repeatIntervalMs) {
                const nowIso = new Date(now).toISOString();
                const repeatTitle = `🔔 تذكير متكرر بالملاحظة`;
                const repeatMsg = `تذكير متكرر (كل ${repeatHours} س): الملاحظة "${note.title || "بدون عنوان"}" بانتظار إنجازك.`;
                await useAppStore.getState().refreshNotification(
                  existingNotif.id,
                  {
                    title: repeatTitle,
                    message: repeatMsg,
                    createdAt: nowIso,
                  },
                  { playSound: !canDispatchWebUi }
                );
                emitInternalAlert({
                  ...existingNotif,
                  title: repeatTitle,
                  message: repeatMsg,
                  createdAt: nowIso,
                });
                lastFiredMap[key] = now;
                firedInitialOrRepeated = true;
              }
            } else {
              delete lastFiredMap[key];
              delete externalFiredMap[key];
            }

            if (canDispatchWebUi && (!existingNotif || !existingNotif.isRead)) {
              const lastExtFired = externalFiredMap[key] || 0;
              if (!lastExtFired || now - lastExtFired >= repeatIntervalMs) {
                const isRepeatExt = Boolean(lastExtFired);
                const extTitle = isRepeatExt ? `🔔 تذكير متكرر بالملاحظة` : title;
                const extMsg = isRepeatExt
                  ? `تذكير متكرر (كل ${repeatHours} س): الملاحظة "${note.title || "بدون عنوان"}" بانتظار إنجازك.`
                  : message;
                const sent = await showWebNotification(extTitle, extMsg, {
                  type: "note",
                  subType,
                  targetId: note.id,
                  id: note.id,
                  repeatHours,
                  silent: cfg.silent,
                });
                if (sent) externalFiredMap[key] = now;
              }
            }
          }
        }
      }

      // 3. Check Inventory Low Stock Alerts (first daily alert honors start hour/minute; ongoing repeats follow repeatIntervalHours)
      if (cfg.lowStockAlerts) {
        for (const item of inventory) {
          if (item.isDisabled || item.isDeleted || item.isService) continue;
          if (isSnoozedInStorage(`inventory_${item.id}`)) continue;

          const availableCount = item.instances
            ? item.instances.filter((i) => i.status === "available").length
            : 0;
          const minLevel =
            item.minStockLevel !== undefined
              ? item.minStockLevel
              : cfg.lowStockThreshold;

          if (availableCount <= minLevel) {
            const subType = "low_stock" as const;
            const key = `inventory_${item.id}_${subType}`;
            const hasFiredBefore = Boolean(lastFiredMap[key] || externalFiredMap[key]);
            if (!duringDailyWindow && !hasFiredBefore) {
              continue;
            }

            const existingNotif = allNotifications.find(
              (n) => n.targetId === item.id && n.subType === subType && !n.isDeleted
            );
            const title = `📉 تنبيه: انخفاض مخزون ${item.name}`;
            const message = `تنبيه هام: الكمية المتوفرة (${availableCount} قطع) أقل من أو تساوي المنسوب الحرج المحدد (${minLevel}).`;
            let firedInitialOrRepeated = false;

            if (!existingNotif) {
              const nowIso = new Date(now).toISOString();
              const sysNotif: AppNotification = {
                id: `notif-inv-${item.id}-${Date.now()}`,
                type: "inventory",
                subType,
                title,
                message,
                isRead: false,
                createdAt: nowIso,
                lastModified: nowIso,
                isDeleted: false,
                targetId: item.id,
              };

              await useAppStore.getState().addNotification(sysNotif);
              allNotifications = [sysNotif, ...allNotifications];
              emitInternalAlert(sysNotif);
              lastFiredMap[key] = now;
              firedInitialOrRepeated = true;
            } else if (!existingNotif.isRead) {
              const lastFired =
                lastFiredMap[key] || new Date(existingNotif.createdAt).getTime();
              if (now - lastFired >= repeatIntervalMs) {
                const nowIso = new Date(now).toISOString();
                const repeatTitle = `📉 تذكير متكرر: انخفاض مخزون ${item.name}`;
                const repeatMsg = `تذكير متكرر (كل ${repeatHours} س): الكمية المتوفرة (${availableCount} قطع) لا تزال دون الحد الأدنى (${minLevel}).`;
                await useAppStore.getState().refreshNotification(
                  existingNotif.id,
                  {
                    title: repeatTitle,
                    message: repeatMsg,
                    createdAt: nowIso,
                  },
                  { playSound: !canDispatchWebUi }
                );
                emitInternalAlert({
                  ...existingNotif,
                  title: repeatTitle,
                  message: repeatMsg,
                  createdAt: nowIso,
                });
                lastFiredMap[key] = now;
                firedInitialOrRepeated = true;
              }
            } else {
              delete lastFiredMap[key];
              delete externalFiredMap[key];
            }

            if (canDispatchWebUi && (!existingNotif || !existingNotif.isRead)) {
              const lastExtFired = externalFiredMap[key] || 0;
              if (!lastExtFired || now - lastExtFired >= repeatIntervalMs) {
                const isRepeatExt = Boolean(lastExtFired);
                const extTitle = isRepeatExt ? `📉 تذكير متكرر: انخفاض مخزون ${item.name}` : title;
                const extMsg = isRepeatExt
                  ? `تذكير متكرر (كل ${repeatHours} س): الكمية المتوفرة (${availableCount} قطع) لا تزال دون الحد الأدنى (${minLevel}).`
                  : message;
                const sent = await showWebNotification(extTitle, extMsg, {
                  type: "inventory",
                  subType,
                  targetId: item.id,
                  id: item.id,
                  repeatHours,
                  silent: cfg.silent,
                });
                if (sent) externalFiredMap[key] = now;
              }
            }
          }
        }
      }

      // 4. Repeat any remaining unread store notifications (System / General alerts)
      for (const notif of allNotifications) {
        if (!notif.isRead && !notif.isDeleted) {
          if (notif.targetId && isSnoozedInStorage(`${notif.type}_${notif.targetId}`)) {
            continue;
          }
          if (
            notif.type === "order" ||
            notif.type === "note" ||
            notif.type === "inventory"
          ) {
            continue;
          }
          if (!duringDailyWindow) continue;

          const key = `unread_store_${notif.id}`;
          const lastFired = lastFiredMap[key] || new Date(notif.createdAt).getTime();

          if (now - lastFired >= repeatIntervalMs) {
            const nowIso = new Date(now).toISOString();
            const repeatTitle = notif.title.startsWith("🔔 تذكير متكرر")
              ? notif.title
              : `🔔 تذكير متكرر (كل ${repeatHours}س): ${notif.title}`;
            await useAppStore.getState().refreshNotification(
              notif.id,
              {
                title: repeatTitle,
                createdAt: nowIso,
              },
              { playSound: !canDispatchWebUi }
            );
            emitInternalAlert({
              ...notif,
              title: repeatTitle,
              createdAt: nowIso,
            });
            if (canDispatchWebUi) {
              const lastExtStore = externalFiredMap[key] || 0;
              if (!lastExtStore || now - lastExtStore >= repeatIntervalMs) {
                const sent = await showWebNotification(repeatTitle, notif.message, {
                  type: notif.type,
                  subType: notif.subType,
                  targetId: notif.targetId || notif.id,
                  id: notif.targetId || notif.id,
                  repeatHours,
                  silent: cfg.silent,
                });
                if (sent) externalFiredMap[key] = now;
              }
            }
            lastFiredMap[key] = now;
          }
        } else if (notif.isRead || notif.isDeleted) {
          const key = `unread_store_${notif.id}`;
          delete lastFiredMap[key];
        }
      }

      // 5. Auto-resolve stale active internal notifications (completed, deleted, snoozed, restocked, or outside updated orderLeadDays / deliveryDate)
      const orderMap = new Map(orders.map((o) => [o.id, o]));
      const noteMap = new Map(notes.map((n) => [n.id, n]));
      const invMap = new Map(inventory.map((i) => [i.id, i]));
      let resolvedAnyStale = false;
      const resolvedIso = new Date().toISOString();

      for (const notif of allNotifications) {
        if (notif.isDeleted || !notif.targetId) continue;
        let shouldResolve = false;

        if (notif.type === "order") {
          const ord = orderMap.get(notif.targetId);
          if (
            !ord ||
            ord.isDeleted ||
            ord.status === OrderStatus.DELIVERED ||
            ord.status === OrderStatus.COMPLETED ||
            !ord.deliveryDate ||
            isSnoozedInStorage(`order_${ord.id}`)
          ) {
            shouldResolve = true;
          } else {
            const { deliveryD, leadDate } = computeOrderLeadInfo(ord);
            if (!isNaN(deliveryD.getTime()) && now < leadDate.getTime()) {
              shouldResolve = true;
            }
          }
        } else if (notif.type === "note") {
          const nt = noteMap.get(notif.targetId);
          if (!nt || nt.isDeleted || !nt.reminderDate || isSnoozedInStorage(`note_${nt.id}`)) {
            shouldResolve = true;
          } else {
            const isDateOnly = /^\d{4}-\d{2}-\d{2}$/.test(String(nt.reminderDate).trim());
            const remTs = isDateOnly
              ? parseLocalDateAtTime(nt.reminderDate, targetHour, targetMinute).getTime()
              : new Date(nt.reminderDate).getTime();
            if (!isNaN(remTs) && remTs > now) {
              shouldResolve = true;
            }
          }
        } else if (notif.type === "inventory") {
          const item = invMap.get(notif.targetId);
          if (
            !item ||
            item.isDeleted ||
            item.isDisabled ||
            item.isService ||
            !cfg.lowStockAlerts ||
            isSnoozedInStorage(`inventory_${item.id}`)
          ) {
            shouldResolve = true;
          } else {
            const avail = item.instances
              ? item.instances.filter((i) => i.status === "available").length
              : 0;
            const minL =
              item.minStockLevel !== undefined ? item.minStockLevel : cfg.lowStockThreshold;
            if (avail > minL) {
              shouldResolve = true;
            }
          }
        }

        if (shouldResolve) {
          await db.notifications.update(notif.id, {
            isRead: true,
            isDeleted: true,
            lastModified: resolvedIso,
          });
          delete lastFiredMap[`${notif.type}_${notif.targetId}`];
          delete lastFiredMap[`${notif.type}_${notif.targetId}_reminder`];
          delete lastFiredMap[`${notif.type}_${notif.targetId}_low_stock`];
          delete externalFiredMap[`${notif.type}_${notif.targetId}`];
          delete externalFiredMap[`${notif.type}_${notif.targetId}_reminder`];
          delete externalFiredMap[`${notif.type}_${notif.targetId}_low_stock`];
          void closeSwNotificationsByTarget(notif.type, notif.targetId);
          resolvedAnyStale = true;
        }
      }

      if (resolvedAnyStale) {
        const freshNotifs = (await db.notifications.toArray()).sort(
          (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
        );
        useAppStore.setState({ notifications: freshNotifs });
      }

      setAlertLastFiredMap(lastFiredMap);
      setExternalLastFiredMap(externalFiredMap);
      await syncAlertConfigToBackgroundIDB(cfg, lastFiredMap);
    } catch (e) {
      console.error("Error checking web notifications", e);
    }
  };

  checkAlertsLock = execute().finally(() => {
    checkAlertsLock = null;
  });
  return checkAlertsLock;
};

const armWebExactMinuteAlarm = () => {
  if (typeof window === "undefined") return;
  if (webExactAlarmTimeout) {
    clearTimeout(webExactAlarmTimeout);
    webExactAlarmTimeout = null;
  }
  const cfg = getNormalizedAlertConfig();
  const nowDate = new Date();
  const now = nowDate.getTime();
  const targetToday = new Date(
    nowDate.getFullYear(),
    nowDate.getMonth(),
    nowDate.getDate(),
    cfg.notificationHour,
    cfg.notificationMinute,
    2,
    0
  ).getTime();
  let earliestMs =
    targetToday > now ? targetToday : targetToday + 24 * 60 * 60 * 1000;

  try {
    const st = useAppStore.getState();
    for (const nt of st.notes || []) {
      if (!nt || nt.isDeleted || !nt.reminderDate) continue;
      const isDateOnly = /^\d{4}-\d{2}-\d{2}$/.test(String(nt.reminderDate).trim());
      const ms = isDateOnly
        ? parseLocalDateAtTime(nt.reminderDate, cfg.notificationHour, cfg.notificationMinute).getTime()
        : new Date(nt.reminderDate).getTime();
      if (!isNaN(ms) && ms > now && ms < earliestMs) {
        earliestMs = ms + 1500;
      }
    }
    for (const ord of st.orders || []) {
      if (!ord || ord.isDeleted || !ord.deliveryDate || !ord.appointmentTime) continue;
      const parts = String(ord.appointmentTime).split(":").map(Number);
      if (!isNaN(parts[0]) && !isNaN(parts[1])) {
        const ms = parseLocalDateAtTime(ord.deliveryDate, parts[0], parts[1]).getTime();
        if (!isNaN(ms) && ms > now && ms < earliestMs) {
          earliestMs = ms + 1500;
        }
      }
    }
  } catch {}

  const delay = Math.max(1500, Math.min(24 * 60 * 60 * 1000, earliestMs - now));
  webExactAlarmTimeout = setTimeout(() => {
    void checkAndTriggerWebNotifications();
    armWebExactMinuteAlarm();
  }, delay);
};

// Update scheduler frequency immediately when the repeat slider changes
export const updateSchedulerFrequency = (hours?: number) => {
  if (typeof window === "undefined") return;
  if (typeof hours === "number" && Number.isFinite(hours) && hours >= 1) {
    pendingRepeatHoursOverride = Math.max(1, Math.min(48, Math.round(hours)));
  }

  if (webSchedulerInterval) {
    clearInterval(webSchedulerInterval);
    webSchedulerInterval = null;
  }

  // Request notification permissions if in default state when user changes slider
  if ("Notification" in window && Notification.permission === "default") {
    Notification.requestPermission()
      .then((perm) => {
        if (perm === "granted") {
          navigator.storage?.persist?.().catch(() => {});
          void syncAlertConfigToBackgroundIDB(getNormalizedAlertConfig());
          void syncWebPushSubscriptionAndSchedules(true);
        }
      })
      .catch(() => {});
  } else if ("Notification" in window && Notification.permission === "granted") {
    void syncWebPushSubscriptionAndSchedules(false);
  } else if (Capacitor.isNativePlatform()) {
    LocalNotifications.requestPermissions().catch(() => {});
  }

  // Trigger immediate check to reflect changes and dispatch alerts
  void checkAndTriggerWebNotifications();
  armWebExactMinuteAlarm();

  if (!webVisibilityBound && typeof document !== "undefined") {
    webVisibilityBound = true;
    const onWake = () => {
      if (document.visibilityState === "visible") {
        void checkAndTriggerWebNotifications();
        armWebExactMinuteAlarm();
        void syncWebPushSubscriptionAndSchedules(false);
      } else if (document.visibilityState === "hidden") {
        void syncAlertConfigToBackgroundIDB(getNormalizedAlertConfig());
        void syncWebPushSubscriptionAndSchedules(true, true);
      }
    };
    const onHide = () => {
      void syncAlertConfigToBackgroundIDB(getNormalizedAlertConfig());
      void syncWebPushSubscriptionAndSchedules(true, true);
    };
    document.addEventListener("visibilitychange", onWake);
    window.addEventListener("focus", onWake);
    window.addEventListener("pagehide", onHide);
  }

  // Run poller every 30 seconds to check against repeat interval
  webSchedulerInterval = setInterval(() => {
    void checkAndTriggerWebNotifications();
  }, 30000);
};

export const initNotificationScheduler = async () => {
  if (Capacitor.getPlatform() === "web") {
    // Request permission on web if browser supports it
    if (typeof window !== "undefined" && "Notification" in window) {
      if (Notification.permission === "default") {
        await Notification.requestPermission().catch(() => {});
      }
      if (Notification.permission === "granted") {
        void syncWebPushSubscriptionAndSchedules(true);
      }
    }

    // Start periodic check for Web / PWA active notifications
    if (typeof window !== "undefined") {
      updateSchedulerFrequency();
    }
    return;
  }

  // Register LocalNotifications action listener (primarily iOS native / fallback local notifications) once
  if (!localNotifListenerRegistered) {
    localNotifListenerRegistered = true;
    LocalNotifications.addListener(
      "localNotificationActionPerformed",
      async (notificationAction) => {
        const { actionId, notification } = notificationAction;
        if (!actionId || actionId === "tap" || actionId === "dismiss") return;

        const extra = notification.extra || {};
        const settings = loadSettings();
        const snoozeHours =
          settings.repeatIntervalHours || settings.reminderInterval || 4;
        const itemId = String(extra?.targetId || extra?.id || "");
        const notifType = String(extra?.type || "system");

        if (notifType === "order" && itemId) {
          if (actionId === "complete_order" || actionId === "mark_done") {
            const order = await db.orders.get(itemId);
            if (order) {
              order.status = OrderStatus.DELIVERED;
              order.lastModified = new Date().toISOString();
              await db.orders.put(order);

              await db.notifications.put({
                id: `sys-${Date.now()}`,
                type: "system" as const,
                subType: "info" as const,
                title: "تم التحديث",
                message: `تم تسليم طلب ${order.customerName} (عبر الإشعار).`,
                isRead: true,
                createdAt: new Date().toISOString(),
                lastModified: new Date().toISOString(),
                isDeleted: false,
                targetId: order.id,
              });

              const relatedNotifications = await db.notifications
                .where("targetId")
                .equals(itemId)
                .toArray();
              for (const n of relatedNotifications) {
                n.isRead = true;
                n.isDeleted = true;
                n.lastModified = new Date().toISOString();
                await db.notifications.put(n);
              }
            }
            await useAppStore.getState().loadAllData(true);
          } else if (actionId === "postpone_order" || actionId === "snooze") {
            const order = await db.orders.get(itemId);
            if (order) {
              const nextDeliv = new Date();
              nextDeliv.setDate(nextDeliv.getDate() + 2);
              order.deliveryDate = formatLocalYMD(nextDeliv);
              order.lastModified = new Date().toISOString();
              await db.orders.put(order);
              await clearAlertCooldownsForTarget("order", itemId);

              const relatedNotifications = await db.notifications
                .where("targetId")
                .equals(itemId)
                .toArray();
              for (const n of relatedNotifications) {
                n.isRead = true;
                n.isDeleted = true;
                n.lastModified = new Date().toISOString();
                await db.notifications.put(n);
              }
            }
            await useAppStore.getState().loadAllData(true);
          }
        } else if (notifType === "note" && itemId) {
          if (
            actionId === "done_note" ||
            actionId === "dismiss_note" ||
            actionId === "dismiss"
          ) {
            const note = await db.notes.get(itemId);
            if (note) {
              note.reminderDate = "";
              note.lastModified = new Date().toISOString();
              await db.notes.put(note);

              const relatedNotifications = await db.notifications
                .where("targetId")
                .equals(itemId)
                .toArray();
              for (const n of relatedNotifications) {
                n.isRead = true;
                n.isDeleted = true;
                n.lastModified = new Date().toISOString();
                await db.notifications.put(n);
              }
            }
            await useAppStore.getState().loadAllData(true);
          } else if (actionId === "snooze_note" || actionId === "snooze") {
            const diffHours = actionId === "snooze_note" ? 1 : snoozeHours;
            const newAlarm = new Date(
              Date.now() + diffHours * 60 * 60 * 1000
            ).toISOString();

            const note = await db.notes.get(itemId);
            if (note) {
              note.reminderDate = newAlarm;
              note.lastModified = new Date().toISOString();
              await db.notes.put(note);

              const relatedNotifications = await db.notifications
                .where("targetId")
                .equals(itemId)
                .toArray();
              for (const n of relatedNotifications) {
                n.isRead = true;
                n.isDeleted = true;
                n.lastModified = new Date().toISOString();
                await db.notifications.put(n);
              }
            }
            await useAppStore.getState().loadAllData(true);
            await scheduleSnoozeNotification(
              "note",
              itemId,
              diffHours,
              notification.title || "تذكير ملاحظة",
              notification.body || ""
            );
          }
        } else if (notifType === "inventory" && itemId) {
          if (actionId === "disable_item") {
            const item = await db.inventory.get(itemId);
            if (item) {
              item.isDisabled = true;
              item.lastModified = new Date().toISOString();
              await db.inventory.put(item);

              const relatedNotifications = await db.notifications
                .where("targetId")
                .equals(itemId)
                .toArray();
              for (const n of relatedNotifications) {
                n.isRead = true;
                n.isDeleted = true;
                n.lastModified = new Date().toISOString();
                await db.notifications.put(n);
              }

              await db.notifications.put({
                id: `sys-${Date.now()}`,
                type: "system" as const,
                subType: "info" as const,
                title: "تم التعطيل",
                message: `تم إيقاف تنبيهات الصنف ${item.name} بنجاح.`,
                isRead: true,
                createdAt: new Date().toISOString(),
                lastModified: new Date().toISOString(),
                isDeleted: false,
                targetId: item.id,
              });
            }
            await useAppStore.getState().loadAllData(true);
          } else if (actionId === "snooze_inventory" || actionId === "snooze") {
            recordSnoozeUntil(
              `inventory_${itemId}`,
              Date.now() + snoozeHours * 60 * 60 * 1000
            );
            await scheduleSnoozeNotification(
              "inventory",
              itemId,
              snoozeHours,
              notification.title || "تنبيه مخزون",
              notification.body || ""
            );
          }
        } else if (actionId === "mark_read" && itemId) {
          const allN = await db.notifications.toArray();
          for (const n of allN) {
            if (n.id === itemId || n.targetId === itemId) {
              n.isRead = true;
              n.lastModified = new Date().toISOString();
              await db.notifications.put(n);
            }
          }
          await useAppStore.getState().loadAllData(true);
        } else if (actionId === "snooze_test") {
          await LocalNotifications.schedule({
            notifications: [
              {
                title: "⏱ تذكير الإشعار التجريبي",
                body: "تم تنفيذ التأجيل لمدة دقيقة بنجاح في الخلفية!",
                id: notificationIdCounter++,
                schedule: { at: new Date(Date.now() + 60 * 1000) },
                actionTypeId: "TEST_ACTIONS",
                extra: { type: "test", subType: "test", targetId: itemId || `test-${Date.now()}` },
              },
            ],
          });
        }

        await syncAllScheduledNotifications();
      }
    );
  }

  // Always start unified internal + external scheduler on native platforms even if OS notification permission is not granted yet
  if (typeof window !== "undefined") {
    updateSchedulerFrequency();
  }

  const hasPermission = await LocalNotifications.checkPermissions();
  if (hasPermission.display !== "granted") {
    const req = await LocalNotifications.requestPermissions();
    if (req.display !== "granted") return;
  }

  // Register Notification Action Types with foreground: false so buttons execute without opening the app
  await LocalNotifications.registerActionTypes({
    types: [
      {
        id: "ORDER_ACTIONS",
        actions: [
          { id: "complete_order", title: "✓ تسليم", foreground: false },
          { id: "postpone_order", title: "↻ تأجيل يومين", foreground: false },
        ],
      },
      {
        id: "NOTE_ACTIONS",
        actions: [
          { id: "done_note", title: "✓ إنجاز", foreground: false },
          { id: "snooze_note", title: "⏱ تأجيل ساعة", foreground: false },
        ],
      },
      {
        id: "INVENTORY_ACTIONS",
        actions: [
          { id: "disable_item", title: "⊘ تعطيل الصنف", foreground: false },
          { id: "snooze_inventory", title: "⏱ تذكير لاحقاً", foreground: false },
        ],
      },
      {
        id: "TEST_ACTIONS",
        actions: [
          { id: "mark_read", title: "✓ تأكيد القراءة", foreground: false },
          { id: "snooze_test", title: "⏱ تذكير بعد دقيقة", foreground: false },
        ],
      },
    ],
  });

  // Ensure scheduler runs immediately after action types registration
  if (typeof window !== "undefined") {
    updateSchedulerFrequency();
  }
};

const scheduleSnoozeNotification = async (
  type: string,
  targetId: string,
  delayHours: number,
  title: string,
  body: string
) => {
  const fireDate = new Date(Date.now() + delayHours * 60 * 60 * 1000);
  const actionTypeId = resolveActionTypeId(type);
  const dynActions = getDynamicNotificationActions(type);
  const notifId = notificationIdCounter++;

  const androidPlugin =
    Capacitor.isNativePlatform() && Capacitor.getPlatform() === "android"
      ? getNativeBackgroundNotificationsPlugin()
      : null;

  if (androidPlugin?.scheduleWithActions) {
    await androidPlugin.scheduleWithActions({
      notifications: [
        {
          id: notifId,
          title: "مؤجل: " + title,
          body,
          at: fireDate.getTime(),
          extra: { type, id: targetId, targetId },
          actions: dynActions,
        },
      ],
    });
    return;
  }

  await LocalNotifications.schedule({
    notifications: [
      {
        title: "مؤجل: " + title,
        body: body,
        id: notifId,
        schedule: { at: fireDate },
        actionTypeId: actionTypeId,
        extra: { type, id: targetId, targetId: targetId },
      },
    ],
  });
};

// Reschedule all based on current DB state. Serialized with a promise lock so rapid slider drags never race.
export const syncAllScheduledNotifications = async (
  overrideRepeatHours?: number
): Promise<{
  scheduledCount: number;
  repeatHours: number;
}> => {
  if (overrideRepeatHours !== undefined) {
    pendingRepeatHoursOverride = Math.max(
      1,
      Math.min(48, Math.round(overrideRepeatHours))
    );
  }
  if (syncNotificationsLock) {
    await syncNotificationsLock.catch(() => {});
  }

  const run = async (): Promise<{ scheduledCount: number; repeatHours: number }> => {
    const cfg = getNormalizedAlertConfig(overrideRepeatHours);
    const snoozeHours = cfg.repeatIntervalHours;

    if (
      pendingRepeatHoursOverride !== null &&
      (overrideRepeatHours === undefined ||
        pendingRepeatHoursOverride ===
          Math.max(1, Math.min(48, Math.round(overrideRepeatHours))))
    ) {
      pendingRepeatHoursOverride = null;
    }

    // Always sync normalized settings to Service Worker IndexedDB (for closed-tab Web & iPhone PWA checks)
    await syncAlertConfigToBackgroundIDB(cfg);

    const isNative = Capacitor.isNativePlatform();
    const isAndroid = isNative && Capacitor.getPlatform() === "android";
    const androidPlugin = isAndroid ? getNativeBackgroundNotificationsPlugin() : null;
    const isDesktopElectron = isElectron();

    // Run unified internal + external check across ALL platforms (Web, Electron, Android, iOS)
    await checkAndTriggerWebNotifications({ overrideRepeatHours });

    try {
      // Cancel all existing OS timers/alarms to avoid duplicates before re-arming
      if (isNative) {
        if (androidPlugin?.cancelAllScheduled) {
          await androidPlugin.cancelAllScheduled().catch(() => {});
        }
        const pending = await LocalNotifications.getPending();
        if (pending.notifications.length > 0) {
          await LocalNotifications.cancel(pending);
        }
      } else if (isDesktopElectron) {
        const ipc = getIpcRenderer();
        if (ipc) {
          await ipc.invoke("cancel-notifications", { ids: null }).catch(() => {});
        }
      }

      const notificationsToSchedule: { round: number; notif: any }[] = [];
      let idCounter = 100;
      const MAX_REPEATS_PER_ITEM = 12;
      const externalFiredMap = getExternalLastFiredMap();

      let orders = useAppStore.getState().orders;
      if (!orders || orders.length === 0) {
        orders = await db.orders.toArray();
      }
      let notes = useAppStore.getState().notes;
      if (!notes || notes.length === 0) {
        notes = await db.notes.toArray();
      }
      let inventory = useAppStore.getState().inventory;
      if (!inventory || inventory.length === 0) {
        inventory = await db.inventory.toArray();
      }
      let allNotifications = await db.notifications.toArray();

      // Clean up delivered OS notifications for items that are now deleted or disabled (Android/iOS)
      if (isNative) {
        try {
          const delivered = await LocalNotifications.getDeliveredNotifications();
          const toRemove = delivered.notifications.filter((n) => {
            const extra = n.extra;
            if (!extra || !extra.targetId) return false;
            if (extra.type === "order") {
              const order = orders.find((o) => o.id === extra.targetId);
              return !order || order.isDeleted || order.status === OrderStatus.DELIVERED || order.status === OrderStatus.COMPLETED;
            } else if (extra.type === "note") {
              const note = notes.find((nt) => nt.id === extra.targetId);
              return !note || note.isDeleted || !note.reminderDate;
            } else if (extra.type === "inventory") {
              const item = inventory.find((i) => i.id === extra.targetId);
              return !item || item.isDeleted || item.isDisabled;
            }
            return false;
          });

          if (toRemove.length > 0) {
            await LocalNotifications.removeDeliveredNotifications({
              notifications: toRemove,
            });
          }
        } catch (e) {
          console.warn("Could not remove delivered notifications", e);
        }
      }

      const nowDate = new Date();
      const now = nowDate.getTime();
      const targetHour = cfg.notificationHour;
      const targetMinute = cfg.notificationMinute;
      const daysOffset = cfg.orderLeadDays;
      const todayAtTarget = new Date(
        nowDate.getFullYear(),
        nowDate.getMonth(),
        nowDate.getDate(),
        targetHour,
        targetMinute,
        0,
        0
      ).getTime();
      const repeatMs = snoozeHours * 60 * 60 * 1000;

      // 1. Orders Alerts (Lead date -> Delivery date + Overdue repeats every snoozeHours)
      orders.forEach((order) => {
        if (
          order.status !== OrderStatus.COMPLETED &&
          order.status !== OrderStatus.DELIVERED &&
          order.deliveryDate &&
          !order.isDeleted
        ) {
          if (isSnoozedInStorage(`order_${order.id}`)) return;

          let deliveryD = parseLocalDateAtTime(
            order.deliveryDate,
            targetHour,
            targetMinute
          );
          if (order.appointmentTime) {
            const [hours, minutes] = order.appointmentTime.split(":").map(Number);
            if (!isNaN(hours) && !isNaN(minutes)) {
              deliveryD = parseLocalDateAtTime(order.deliveryDate, hours, minutes);
            }
          }
          if (isNaN(deliveryD.getTime())) return;

          const leadDate = new Date(deliveryD.getTime());
          leadDate.setDate(leadDate.getDate() - daysOffset);

          const lastExt = externalFiredMap[`order_${order.id}`] || 0;
          const isAlreadyLate = now > deliveryD.getTime();
          const anchoredNext = lastExt > 0 ? Math.max(now + 60000, lastExt + repeatMs) : now + 10000;
          // Fire promptly when already due & unfired; otherwise respect future lead date / repeat interval
          const startTime =
            !isAlreadyLate && leadDate.getTime() > now
              ? leadDate.getTime()
              : anchoredNext;

          for (let i = 0; i < MAX_REPEATS_PER_ITEM; i++) {
            const targetTime = new Date(startTime + i * repeatMs);
            const willBeLate = targetTime.getTime() > deliveryD.getTime();
            const subType = willBeLate
              ? "late"
              : order.isUrgent
              ? "urgent"
              : "reminder";

            notificationsToSchedule.push({
              round: i,
              notif: {
                title:
                  i === 0
                    ? isAlreadyLate || willBeLate
                      ? "⚠️ تنبيه: تأخر موعد التسليم"
                      : order.isUrgent
                      ? "🚨 اقتراب موعد الطلب المستعجل"
                      : "📦 اقتراب موعد التسليم"
                    : `📦 تذكير متكرر (كل ${snoozeHours}س): موعد التسليم`,
                body:
                  isAlreadyLate || willBeLate
                    ? `طلب العميل "${order.customerName}" تجاوز موعد التسليم المحدد. يرجى المتابعة.`
                    : `طلب العميل "${order.customerName}" — المتبقي ${daysOffset} أيام أو حان موعد التسليم.`,
                id: idCounter++,
                schedule: { at: targetTime },
                silent: cfg.silent,
                actionTypeId: "ORDER_ACTIONS",
                extra: {
                  type: "order",
                  subType,
                  id: order.id,
                  targetId: order.id,
                  phone: order.phone || "",
                  customerName: order.customerName || "",
                  repeatHours: snoozeHours,
                  scheduledAt: targetTime.getTime(),
                  silent: cfg.silent,
                },
              },
            });
          }
        }
      });

      // 2. Notes Alerts (local YYYY-MM-DD & ISO datetime active reminders)
      notes.forEach((note) => {
        if (note.reminderDate && !note.isDeleted) {
          if (isSnoozedInStorage(`note_${note.id}`)) return;
          const isDateOnly = /^\d{4}-\d{2}-\d{2}$/.test(String(note.reminderDate).trim());
          const aTime = isDateOnly
            ? parseLocalDateAtTime(note.reminderDate, targetHour, targetMinute)
            : new Date(note.reminderDate);
          if (isNaN(aTime.getTime())) return;

          const lastExt = externalFiredMap[`note_${note.id}_reminder`] || 0;
          const anchoredNext = lastExt > 0 ? Math.max(now + 60000, lastExt + repeatMs) : now + 10000;
          const startTime = aTime.getTime() > now ? aTime.getTime() : anchoredNext;

          for (let i = 0; i < MAX_REPEATS_PER_ITEM; i++) {
            const targetTime = new Date(startTime + i * repeatMs);
            notificationsToSchedule.push({
              round: i,
              notif: {
                title:
                  i === 0
                    ? "🔔 تذكير هام بالملاحظة"
                    : `🔔 تذكير متكرر (كل ${snoozeHours}س): ملاحظة`,
                body: `تذكير: حان وقت الملاحظة "${note.title || "بدون عنوان"}". يرجى الاطلاع واتخاذ الإجراء اللازم.`,
                id: idCounter++,
                schedule: { at: targetTime },
                silent: cfg.silent,
                actionTypeId: "NOTE_ACTIONS",
                extra: {
                  type: "note",
                  subType: "reminder",
                  id: note.id,
                  targetId: note.id,
                  repeatHours: snoozeHours,
                  scheduledAt: targetTime.getTime(),
                  silent: cfg.silent,
                },
              },
            });
          }
        }
      });

      // 3. Inventory Low Stock Alerts
      if (cfg.lowStockAlerts) {
        inventory.forEach((item) => {
          if (item.isDisabled || item.isDeleted || item.isService) return;
          if (isSnoozedInStorage(`inventory_${item.id}`)) return;

          const availableCount = item.instances
            ? item.instances.filter((i) => i.status === "available").length
            : 0;
          const minLevel =
            item.minStockLevel !== undefined
              ? item.minStockLevel
              : cfg.lowStockThreshold;

          if (availableCount <= minLevel) {
            const lastExt = externalFiredMap[`inventory_${item.id}_low_stock`] || 0;
            const anchoredNext = lastExt > 0 ? Math.max(now + 60000, lastExt + repeatMs) : now + 10000;
            const firstTimeMs =
              lastExt > 0
                ? anchoredNext
                : todayAtTarget > now
                ? todayAtTarget
                : anchoredNext;

            for (let i = 0; i < MAX_REPEATS_PER_ITEM; i++) {
              const targetTime = new Date(firstTimeMs + i * repeatMs);
              notificationsToSchedule.push({
                round: i,
                notif: {
                  title:
                    i === 0
                      ? `📉 تنبيه: انخفاض مخزون ${item.name}`
                      : `📉 تذكير متكرر (كل ${snoozeHours}س): مخزون ${item.name}`,
                  body: `الكمية المتوفرة (${availableCount} قطع) أقل من أو تساوي المنسوب الحرج (${minLevel}).`,
                  id: idCounter++,
                  schedule: { at: targetTime },
                  silent: cfg.silent,
                  actionTypeId: "INVENTORY_ACTIONS",
                  extra: {
                    type: "inventory",
                    subType: "low_stock",
                    id: item.id,
                    targetId: item.id,
                    repeatHours: snoozeHours,
                    scheduledAt: targetTime.getTime(),
                    silent: cfg.silent,
                  },
                },
              });
            }
          }
        });
      }

      // Fairly schedule round 0 (initial trigger for every Order, Note, and Inventory item) BEFORE higher repeat rounds,
      // then sort chronologically within each round so no category starves the 50-slot OS alarm cap
      notificationsToSchedule.sort(
        (a, b) =>
          a.round - b.round ||
          a.notif.schedule.at.getTime() - b.notif.schedule.at.getTime()
      );
      const limitedSchedules = notificationsToSchedule
        .slice(0, 50)
        .map((entry) => entry.notif);
      limitedSchedules.sort(
        (a, b) => a.schedule.at.getTime() - b.schedule.at.getTime()
      );

      if (!isNative && !isDesktopElectron) {
        await bgIdbPut(
          "scheduled_alerts",
          limitedSchedules.map((n) => ({
            id: n.id,
            title: n.title,
            body: n.body,
            at: n.schedule.at.getTime(),
            extra: n.extra,
          }))
        );
        await syncWebPushSubscriptionAndSchedules(true);
        return { scheduledCount: limitedSchedules.length, repeatHours: snoozeHours };
      }

      const nativeSnapshot = buildNativeAlertSnapshot(
        orders,
        notes,
        inventory,
        allNotifications,
        cfg
      );

      if (limitedSchedules.length > 0) {
        if (isAndroid && androidPlugin?.scheduleWithActions) {
          await androidPlugin.scheduleWithActions({
            notifications: limitedSchedules.map((n) => ({
              id: n.id,
              title: n.title,
              body: n.body,
              at: n.schedule.at.getTime(),
              extra: n.extra,
              actions: getDynamicNotificationActions(
                n.extra?.type,
                n.extra?.subType
              ),
            })),
          });
        } else if (isNative) {
          const isIosNative = Capacitor.getPlatform() === "ios";
          const nativeBatch = isIosNative
            ? limitedSchedules.map((n) => ({
                title: n.title,
                body: n.body,
                id: n.id,
                schedule: n.schedule,
                actionTypeId: n.actionTypeId,
                extra: n.extra,
              }))
            : limitedSchedules;
          await LocalNotifications.schedule({
            notifications: nativeBatch,
          });
        } else if (isDesktopElectron) {
          const ipc = getIpcRenderer();
          if (ipc) {
            const electronSchedules = limitedSchedules.map((n) => {
              const dynActions = getDynamicNotificationActions(
                n.extra?.type,
                n.extra?.subType
              );
              return {
                ...n,
                schedule: { at: n.schedule.at.toISOString() },
                silent: cfg.silent,
                actions: dynActions.map((a) => ({
                  id: a.id,
                  text: a.title,
                  type: "button",
                })),
                data: {
                  ...n.extra,
                  silent: cfg.silent,
                  actionMap: dynActions.map((a) => a.id),
                },
              };
            });
            await ipc
              .invoke("schedule-notifications", {
                notifications: electronSchedules,
              })
              .catch(() => {});
          }
        }
      }

      if (isAndroid && androidPlugin?.syncAlertScheduleSnapshot) {
        await androidPlugin
          .syncAlertScheduleSnapshot({
            snapshot: nativeSnapshot,
            externalLastFired: externalFiredMap,
          })
          .catch(() => {});
      } else if (isDesktopElectron) {
        const ipc = getIpcRenderer();
        if (ipc) {
          await ipc
            .invoke("sync-desktop-alert-snapshot", {
              snapshot: nativeSnapshot,
              externalLastFired: externalFiredMap,
            })
            .catch(() => {});
        }
      }

      return { scheduledCount: limitedSchedules.length, repeatHours: snoozeHours };
    } catch (e) {
      console.error("Error syncing notifications", e);
      return { scheduledCount: 0, repeatHours: snoozeHours };
    }
  };

  syncNotificationsLock = run().finally(() => {
    syncNotificationsLock = null;
  });
  return syncNotificationsLock;
};
