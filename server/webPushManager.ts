import fs from "fs";
import path from "path";
import * as webpush from "web-push";

export interface PushDeviceSettings {
  enabled?: boolean;
  orderLeadDays: number;
  notificationHour: number;
  notificationMinute: number;
  repeatIntervalHours: number;
  lowStockAlerts: boolean;
  lowStockThreshold: number;
  silent: boolean;
}

export interface CompactOrderAlertItem {
  id: string;
  customerName: string;
  phone?: string;
  deliveryDate: string;
  appointmentTime?: string;
  status: string;
  isUrgent?: boolean;
  isDeleted?: boolean;
}

export interface CompactNoteAlertItem {
  id: string;
  title: string;
  reminderDate?: string;
  isDeleted?: boolean;
}

export interface CompactInventoryAlertItem {
  id: string;
  name: string;
  availableCount: number;
  minLevel: number;
  isDisabled?: boolean;
  isService?: boolean;
  isDeleted?: boolean;
}

export interface AlertsSnapshotPayload {
  orders: CompactOrderAlertItem[];
  notes: CompactNoteAlertItem[];
  inventory: CompactInventoryAlertItem[];
  readTargetIds?: string[];
  readSubKeys?: Record<string, boolean>;
  snoozeMap?: Record<string, number>;
  externalLastFired?: Record<string, number>;
}

export interface StoredPushDevice {
  deviceId: string;
  subscription: webpush.PushSubscription;
  timezoneOffsetMinutes: number;
  timeZone?: string;
  settings: PushDeviceSettings;
  alertsSnapshot: AlertsSnapshotPayload;
  lastFired: Record<string, number>;
  updatedAt: number;
}

interface PersistedPushStore {
  devices: Record<string, StoredPushDevice>;
}

const DATA_DIR = path.join(process.cwd(), ".data");
const VAPID_FILE = path.join(DATA_DIR, "vapid-keys.json");
const STORE_FILE = path.join(DATA_DIR, "push-store.json");

let vapidPublicKey = "";
let vapidPrivateKey = "";
let vapidSubject = "mailto:ndrew7533@gmail.com";
let vapidInitialized = false;

const devicesMap = new Map<string, StoredPushDevice>();
let storeLoaded = false;
let saveTimer: NodeJS.Timeout | null = null;
let schedulerInterval: NodeJS.Timeout | null = null;
let evaluating = false;

function ensureDataDir(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
  }
}

export function initWebPush(): { publicKey: string } {
  if (vapidInitialized && vapidPublicKey && vapidPrivateKey) {
    return { publicKey: vapidPublicKey };
  }

  const envPub = (process.env.VAPID_PUBLIC_KEY || "").trim();
  const envPriv = (process.env.VAPID_PRIVATE_KEY || "").trim();
  const envSubj = (process.env.VAPID_SUBJECT || "").trim();
  if (envSubj && (envSubj.startsWith("mailto:") || envSubj.startsWith("https:"))) {
    vapidSubject = envSubj;
  }

  if (envPub && envPriv) {
    vapidPublicKey = envPub;
    vapidPrivateKey = envPriv;
  } else {
    ensureDataDir();
    if (fs.existsSync(VAPID_FILE)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(VAPID_FILE, "utf8"));
        if (parsed?.publicKey && parsed?.privateKey) {
          vapidPublicKey = String(parsed.publicKey);
          vapidPrivateKey = String(parsed.privateKey);
        }
      } catch {}
    }

    if (!vapidPublicKey || !vapidPrivateKey) {
      const keys = webpush.generateVAPIDKeys();
      vapidPublicKey = keys.publicKey;
      vapidPrivateKey = keys.privateKey;
      try {
        fs.writeFileSync(
          VAPID_FILE,
          JSON.stringify(
            {
              publicKey: vapidPublicKey,
              privateKey: vapidPrivateKey,
              createdAt: new Date().toISOString(),
            },
            null,
            2
          ),
          { mode: 0o600 }
        );
      } catch (err) {
        console.warn("[WebPush] Could not persist VAPID keys:", err);
      }
    }
  }

  webpush.setVapidDetails(vapidSubject, vapidPublicKey, vapidPrivateKey);
  vapidInitialized = true;
  loadStoreOnce();
  return { publicKey: vapidPublicKey };
}

function loadStoreOnce(): void {
  if (storeLoaded) return;
  storeLoaded = true;
  try {
    ensureDataDir();
    if (fs.existsSync(STORE_FILE)) {
      const raw = JSON.parse(fs.readFileSync(STORE_FILE, "utf8")) as PersistedPushStore;
      if (raw && raw.devices && typeof raw.devices === "object") {
        for (const [id, dev] of Object.entries(raw.devices)) {
          if (dev && dev.subscription && dev.subscription.endpoint) {
            devicesMap.set(id, dev);
          }
        }
      }
    }
  } catch (err) {
    console.warn("[WebPush] Failed reading push store:", err);
  }
}

function schedulePersistStore(): void {
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    try {
      ensureDataDir();
      const obj: PersistedPushStore = {
        devices: Object.fromEntries(devicesMap.entries()),
      };
      const tmp = `${STORE_FILE}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(obj), { mode: 0o600 });
      fs.renameSync(tmp, STORE_FILE);
    } catch (err) {
      console.warn("[WebPush] Failed writing push store:", err);
    }
  }, 600);
}

function normalizeSettings(raw?: Partial<PushDeviceSettings>): PushDeviceSettings {
  return {
    enabled: raw?.enabled !== false,
    orderLeadDays: Math.max(0, Math.min(30, Number(raw?.orderLeadDays ?? 1))),
    notificationHour: Math.max(0, Math.min(23, Number(raw?.notificationHour ?? 9))),
    notificationMinute: Math.max(0, Math.min(59, Number(raw?.notificationMinute ?? 0))),
    repeatIntervalHours: Math.max(1, Math.min(48, Math.round(Number(raw?.repeatIntervalHours || 4)))),
    lowStockAlerts: raw?.lowStockAlerts !== false,
    lowStockThreshold: Math.max(1, Number(raw?.lowStockThreshold ?? 5)),
    silent: Boolean(raw?.silent),
  };
}

function normalizeSnapshot(raw?: Partial<AlertsSnapshotPayload>): AlertsSnapshotPayload {
  return {
    orders: Array.isArray(raw?.orders) ? raw!.orders.slice(0, 400) : [],
    notes: Array.isArray(raw?.notes) ? raw!.notes.slice(0, 300) : [],
    inventory: Array.isArray(raw?.inventory) ? raw!.inventory.slice(0, 400) : [],
    readTargetIds: Array.isArray(raw?.readTargetIds) ? raw!.readTargetIds.map(String) : [],
    readSubKeys: raw?.readSubKeys && typeof raw.readSubKeys === "object" ? raw.readSubKeys : {},
    snoozeMap: raw?.snoozeMap && typeof raw.snoozeMap === "object" ? raw.snoozeMap : {},
    externalLastFired:
      raw?.externalLastFired && typeof raw.externalLastFired === "object"
        ? raw.externalLastFired
        : {},
  };
}

export function upsertDeviceSubscription(params: {
  deviceId: string;
  subscription?: webpush.PushSubscription;
  timezoneOffsetMinutes?: number;
  timeZone?: string;
  settings?: Partial<PushDeviceSettings>;
  alertsSnapshot?: Partial<AlertsSnapshotPayload>;
}): { ok: boolean; subscribed: boolean } {
  initWebPush();
  const deviceId = String(params.deviceId || "").trim();
  if (!deviceId) return { ok: false, subscribed: false };

  const existing = devicesMap.get(deviceId);
  const sub = params.subscription?.endpoint ? params.subscription : existing?.subscription;
  if (!sub || !sub.endpoint) {
    return { ok: false, subscribed: false };
  }

  const normalizedSnap = params.alertsSnapshot
    ? normalizeSnapshot(params.alertsSnapshot)
    : existing?.alertsSnapshot || normalizeSnapshot();

  const mergedFired: Record<string, number> = {
    ...(existing?.lastFired || {}),
  };
  if (normalizedSnap.externalLastFired) {
    for (const [k, v] of Object.entries(normalizedSnap.externalLastFired)) {
      const ts = Number(v);
      if (Number.isFinite(ts) && ts > (mergedFired[k] || 0)) {
        mergedFired[k] = ts;
      }
    }
  }

  const mergedSnooze: Record<string, number> = {
    ...(existing?.alertsSnapshot?.snoozeMap || {}),
    ...(normalizedSnap.snoozeMap || {}),
  };
  normalizedSnap.snoozeMap = mergedSnooze;

  const updated: StoredPushDevice = {
    deviceId,
    subscription: sub,
    timezoneOffsetMinutes: Number.isFinite(Number(params.timezoneOffsetMinutes))
      ? Number(params.timezoneOffsetMinutes)
      : existing?.timezoneOffsetMinutes ?? 0,
    timeZone: params.timeZone || existing?.timeZone,
    settings: params.settings ? normalizeSettings(params.settings) : existing?.settings || normalizeSettings(),
    alertsSnapshot: normalizedSnap,
    lastFired: mergedFired,
    updatedAt: Date.now(),
  };

  devicesMap.set(deviceId, updated);
  schedulePersistStore();
  return { ok: true, subscribed: true };
}

export function removeDeviceSubscription(deviceId: string): boolean {
  initWebPush();
  const existed = devicesMap.delete(String(deviceId || "").trim());
  if (existed) schedulePersistStore();
  return existed;
}

export function ackDeviceAction(params: {
  deviceId?: string;
  targetId?: string;
  actionId?: string;
  snoozeUntil?: number;
}): boolean {
  initWebPush();
  const targetId = String(params.targetId || "").trim();
  const actionId = String(params.actionId || "").trim();
  if (!targetId || !actionId) return false;

  const now = Date.now();
  const deviceIds = params.deviceId && devicesMap.has(params.deviceId)
    ? [params.deviceId]
    : Array.from(devicesMap.keys());

  let changed = false;
  for (const id of deviceIds) {
    const dev = devicesMap.get(id);
    if (!dev) continue;

    if (actionId === "complete_order") {
      dev.alertsSnapshot.orders = dev.alertsSnapshot.orders.map((o) =>
        o.id === targetId ? { ...o, status: "تم التسليم" } : o
      );
      changed = true;
    } else if (actionId === "postpone_order") {
      const nextDate = new Date(now);
      nextDate.setDate(nextDate.getDate() + 2);
      const nextStr = `${nextDate.getFullYear()}-${String(nextDate.getMonth() + 1).padStart(2, "0")}-${String(nextDate.getDate()).padStart(2, "0")}`;
      dev.alertsSnapshot.orders = dev.alertsSnapshot.orders.map((o) =>
        o.id === targetId ? { ...o, deliveryDate: nextStr } : o
      );
      delete dev.lastFired[`order_${targetId}`];
      changed = true;
    } else if (actionId === "done_note" || actionId === "dismiss_note") {
      dev.alertsSnapshot.notes = dev.alertsSnapshot.notes.map((n) =>
        n.id === targetId ? { ...n, reminderDate: "" } : n
      );
      changed = true;
    } else if (actionId === "snooze_note") {
      const until = params.snoozeUntil || now + 60 * 60 * 1000;
      dev.alertsSnapshot.snoozeMap = {
        ...(dev.alertsSnapshot.snoozeMap || {}),
        [`note_${targetId}`]: until,
      };
      changed = true;
    } else if (actionId === "disable_item") {
      dev.alertsSnapshot.inventory = dev.alertsSnapshot.inventory.map((i) =>
        i.id === targetId ? { ...i, isDisabled: true } : i
      );
      changed = true;
    } else if (actionId === "snooze_inventory") {
      const repeatMs = Math.max(1, dev.settings.repeatIntervalHours) * 60 * 60 * 1000;
      const until = params.snoozeUntil || now + repeatMs;
      dev.alertsSnapshot.snoozeMap = {
        ...(dev.alertsSnapshot.snoozeMap || {}),
        [`inventory_${targetId}`]: until,
      };
      changed = true;
    } else if (actionId === "mark_read") {
      const reads = new Set(dev.alertsSnapshot.readTargetIds || []);
      reads.add(targetId);
      dev.alertsSnapshot.readTargetIds = Array.from(reads);
      changed = true;
    }
  }

  if (changed) schedulePersistStore();
  return changed;
}

interface LocalDateParts {
  year: number;
  month: number; // 1-12
  day: number;
  hour: number;
  minute: number;
  second: number;
}

function getDeviceLocalParts(
  epochMs: number,
  timeZone?: string,
  timezoneOffsetMinutes = 0
): LocalDateParts {
  if (timeZone) {
    try {
      const dtf = new Intl.DateTimeFormat("en-US", {
        timeZone,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        hour12: false,
      });
      const parts = dtf.formatToParts(new Date(epochMs));
      const map: Record<string, number> = {};
      for (const p of parts) {
        if (p.type !== "literal") map[p.type] = Number(p.value);
      }
      if (map.year && map.month && map.day) {
        return {
          year: map.year,
          month: map.month,
          day: map.day,
          hour: map.hour === 24 ? 0 : map.hour || 0,
          minute: map.minute || 0,
          second: map.second || 0,
        };
      }
    } catch {}
  }

  const shifted = new Date(epochMs - timezoneOffsetMinutes * 60000);
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
    hour: shifted.getUTCHours(),
    minute: shifted.getUTCMinutes(),
    second: shifted.getUTCSeconds(),
  };
}

function deviceLocalWallTimeToEpoch(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  timeZone?: string,
  timezoneOffsetMinutes = 0
): number {
  const utcGuess = Date.UTC(year, month - 1, day, hour, minute, 0, 0);
  if (timeZone) {
    try {
      const approx = utcGuess + timezoneOffsetMinutes * 60000;
      const actualLocal = getDeviceLocalParts(approx, timeZone, timezoneOffsetMinutes);
      const actualAsUtc = Date.UTC(
        actualLocal.year,
        actualLocal.month - 1,
        actualLocal.day,
        actualLocal.hour,
        actualLocal.minute,
        0,
        0
      );
      return approx + (utcGuess - actualAsUtc);
    } catch {}
  }
  return utcGuess + timezoneOffsetMinutes * 60000;
}

function parseAlertLocalDateAtTime(
  dateStr: string,
  hour: number,
  minute: number,
  timeZone?: string,
  timezoneOffsetMinutes = 0
): number {
  const trimmed = String(dateStr || "").trim();
  const ymd = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (ymd) {
    return deviceLocalWallTimeToEpoch(
      Number(ymd[1]),
      Number(ymd[2]),
      Number(ymd[3]),
      hour,
      minute,
      timeZone,
      timezoneOffsetMinutes
    );
  }
  const d = new Date(trimmed);
  if (isNaN(d.getTime())) return NaN;
  const local = getDeviceLocalParts(d.getTime(), timeZone, timezoneOffsetMinutes);
  return deviceLocalWallTimeToEpoch(
    local.year,
    local.month,
    local.day,
    hour,
    minute,
    timeZone,
    timezoneOffsetMinutes
  );
}

async function sendPayloadToDevice(
  device: StoredPushDevice,
  payload: Record<string, any>
): Promise<"sent" | "gone" | "error"> {
  try {
    await webpush.sendNotification(device.subscription, JSON.stringify(payload), {
      TTL: 60 * 60 * 4,
      urgency: "high",
    });
    return "sent";
  } catch (err: any) {
    const status = err?.statusCode;
    if (status === 404 || status === 410) {
      devicesMap.delete(device.deviceId);
      schedulePersistStore();
      return "gone";
    }
    console.warn("[WebPush] Send error:", status || err?.message);
    return "error";
  }
}

export async function sendTestPushToDevice(params: {
  deviceId: string;
  subscription?: webpush.PushSubscription;
  title?: string;
  body?: string;
  delaySeconds?: number;
}): Promise<{ ok: boolean; status: string; message?: string }> {
  initWebPush();
  if (params.subscription?.endpoint && params.deviceId) {
    upsertDeviceSubscription({
      deviceId: params.deviceId,
      subscription: params.subscription,
    });
  }
  const device = devicesMap.get(params.deviceId);
  if (!device) {
    return { ok: false, status: "not_subscribed", message: "الجهاز غير مشترك في خدمة الدفع السحابي." };
  }

  const delayMs = Math.max(0, Math.min(30, Number(params.delaySeconds || 0))) * 1000;
  const testId = `push-test-${Date.now()}`;
  const payload = {
    kind: "alert",
    key: testId,
    title: params.title || "🔔 تجربة إشعار الخلفية المغلقة",
    body:
      params.body ||
      "وصل هذا الإشعار عبر خادم Web Push حتى لو كان التطبيق مغلقاً تماماً!",
    tag: `alert-test-${testId}`,
    silent: false,
    createdAt: Date.now(),
    data: {
      type: "test",
      subType: "test",
      targetId: testId,
      id: testId,
      serverPush: true,
    },
  };

  if (delayMs > 0) {
    setTimeout(() => {
      void sendPayloadToDevice(device, payload);
    }, delayMs);
    return { ok: true, status: "scheduled" };
  }

  const result = await sendPayloadToDevice(device, payload);
  return {
    ok: result === "sent",
    status: result,
    ...(result === "gone" ? { message: "انتهت صلاحية اشتراك المتصفح، يرجى إعادة الاشتراك." } : {}),
  };
}

export async function evaluateAllDevicePushSchedules(): Promise<void> {
  if (evaluating) return;
  evaluating = true;
  try {
    initWebPush();
    if (devicesMap.size === 0) return;

    const now = Date.now();
    let mutated = false;

    for (const device of Array.from(devicesMap.values())) {
      const cfg = device.settings;
      const snap = device.alertsSnapshot;
      if (!snap || cfg.enabled === false) continue;

      const localNow = getDeviceLocalParts(
        now,
        device.timeZone,
        device.timezoneOffsetMinutes
      );
      const duringDailyWindow =
        localNow.hour > cfg.notificationHour ||
        (localNow.hour === cfg.notificationHour && localNow.minute >= cfg.notificationMinute);
      const repeatIntervalMs = Math.max(1, cfg.repeatIntervalHours) * 60 * 60 * 1000;
      const readSet = new Set(snap.readTargetIds || []);
      const readSubKeys = snap.readSubKeys || {};
      const hasReadSubKeys = Object.keys(readSubKeys).length > 0;
      const isOrderReadForSubType = (oid: string, st: "late" | "urgent" | "reminder") => {
        if (hasReadSubKeys) {
          if (st === "late") return Boolean(readSubKeys[`order_${oid}_late`]);
          if (st === "urgent") return Boolean(readSubKeys[`order_${oid}_urgent`] || readSubKeys[`order_${oid}_late`]);
          return Boolean(readSubKeys[`order_${oid}_reminder`] || readSubKeys[`order_${oid}_urgent`] || readSubKeys[`order_${oid}_late`]);
        }
        return readSet.has(oid);
      };
      const snoozeMap = snap.snoozeMap || {};
      const isSnoozed = (k: string) => typeof snoozeMap[k] === "number" && snoozeMap[k] > now;

      const payloadsToSend: Array<{ key: string; payload: Record<string, any> }> = [];

      // 1. Orders
      for (const order of snap.orders || []) {
        if (
          !order ||
          order.isDeleted ||
          order.status === "مكتمل" ||
          order.status === "تم التسليم" ||
          !order.deliveryDate
        ) {
          continue;
        }
        if (isSnoozed(`order_${order.id}`)) continue;

        let targetHour = cfg.notificationHour;
        let targetMinute = cfg.notificationMinute;
        if (order.appointmentTime) {
          const parts = String(order.appointmentTime).split(":").map(Number);
          if (!isNaN(parts[0]) && !isNaN(parts[1])) {
            targetHour = parts[0];
            targetMinute = parts[1];
          }
        }
        const deliveryMs = parseAlertLocalDateAtTime(
          order.deliveryDate,
          targetHour,
          targetMinute,
          device.timeZone,
          device.timezoneOffsetMinutes
        );
        if (isNaN(deliveryMs)) continue;

        const isLate = deliveryMs - now < 0;
        const leadMs = deliveryMs - cfg.orderLeadDays * 86400000;
        // Urgent/late orders always qualify once due; upcoming orders already encode notificationHour:notificationMinute inside leadMs
        if (!isLate && !order.isUrgent && now < leadMs) continue;
        if (isLate || order.isUrgent) {
          if (now < leadMs && !isLate) continue;
        }

        const subType = isLate ? "late" : order.isUrgent ? "urgent" : "reminder";
        if (isOrderReadForSubType(order.id, subType)) continue;

        const key = `order_${order.id}`;
        const lastExt = device.lastFired[key] || 0;
        if (lastExt && now - lastExt < repeatIntervalMs) continue;

        const diffDays = Math.max(1, Math.ceil(Math.abs(deliveryMs - now) / 86400000));
        const isRep = Boolean(lastExt);
        const baseTitle = isLate
          ? "⚠️ تنبيه: تأخر موعد التسليم"
          : order.isUrgent
          ? "🚨 طلب مستعجل وهام"
          : "📦 اقتراب موعد التسليم";
        const extTitle = isRep
          ? isLate
            ? "⚠️ تذكير متكرر: طلب متأخر عن التسليم"
            : order.isUrgent
            ? "🚨 تذكير متكرر: طلب مستعجل وهام"
            : "📦 تذكير متكرر: اقتراب موعد التسليم"
          : baseTitle;
        const message = isLate
          ? `تنبيه هام: تأخر تسليم طلب العميل "${order.customerName}" بمقدار ${diffDays} يوم عن الموعد المحدد.`
          : `تذكير: طلب العميل "${order.customerName}" متبقي على موعد تسليمه ${diffDays} أيام فقط.`;
        const extBody = isRep ? `${message} (كل ${cfg.repeatIntervalHours} س)` : message;

        payloadsToSend.push({
          key,
          payload: {
            kind: "alert",
            key,
            title: extTitle,
            body: extBody,
            tag: `alert-order-${order.id}`,
            silent: cfg.silent,
            createdAt: now,
            data: {
              type: "order",
              subType,
              targetId: order.id,
              id: order.id,
              phone: order.phone || "",
              customerName: order.customerName || "",
              repeatHours: cfg.repeatIntervalHours,
              serverPush: true,
            },
          },
        });
      }

      // 2. Notes
      for (const note of snap.notes || []) {
        if (!note || note.isDeleted || !note.reminderDate) continue;
        if (readSet.has(note.id) || isSnoozed(`note_${note.id}`)) continue;

        const isDateOnly = /^\d{4}-\d{2}-\d{2}$/.test(String(note.reminderDate).trim());
        const rMs = isDateOnly
          ? parseAlertLocalDateAtTime(
              note.reminderDate,
              cfg.notificationHour,
              cfg.notificationMinute,
              device.timeZone,
              device.timezoneOffsetMinutes
            )
          : new Date(note.reminderDate).getTime();
        if (isNaN(rMs) || now < rMs) continue;

        const key = `note_${note.id}_reminder`;
        const lastExt = device.lastFired[key] || 0;
        if (lastExt && now - lastExt < repeatIntervalMs) continue;

        const isRep = Boolean(lastExt);
        const title = isRep ? "🔔 تذكير متكرر بالملاحظة" : "🔔 تذكير هام بالملاحظة";
        const body = isRep
          ? `تذكير متكرر (كل ${cfg.repeatIntervalHours} س): الملاحظة "${note.title || "بدون عنوان"}" بانتظار إنجازك.`
          : `تذكير: حان وقت الملاحظة "${note.title || "بدون عنوان"}". يرجى الاطلاع واتخاذ الإجراء اللازم.`;

        payloadsToSend.push({
          key,
          payload: {
            kind: "alert",
            key,
            title,
            body,
            tag: `alert-note-${note.id}`,
            silent: cfg.silent,
            createdAt: now,
            data: {
              type: "note",
              subType: "reminder",
              targetId: note.id,
              id: note.id,
              repeatHours: cfg.repeatIntervalHours,
              serverPush: true,
            },
          },
        });
      }

      // 3. Inventory Low Stock (first alert honors daily start hour/minute; active repeats continue on repeatIntervalHours)
      if (cfg.lowStockAlerts) {
        for (const item of snap.inventory || []) {
          if (!item || item.isDeleted || item.isDisabled || item.isService) continue;
          if (readSet.has(item.id) || isSnoozed(`inventory_${item.id}`)) continue;
          if (item.availableCount > item.minLevel) continue;

          const key = `inventory_${item.id}_low_stock`;
          const lastExt = device.lastFired[key] || 0;
          if (!duringDailyWindow && !lastExt) continue;
          if (lastExt && now - lastExt < repeatIntervalMs) continue;

          const isRep = Boolean(lastExt);
          const title = isRep
            ? `📉 تذكير متكرر: انخفاض مخزون ${item.name}`
            : `📉 تنبيه: انخفاض مخزون ${item.name}`;
          const body = isRep
            ? `تذكير متكرر (كل ${cfg.repeatIntervalHours} س): الكمية المتوفرة (${item.availableCount} قطع) لا تزال دون الحد الأدنى (${item.minLevel}).`
            : `تنبيه هام: الكمية المتوفرة (${item.availableCount} قطع) أقل من أو تساوي المنسوب الحرج (${item.minLevel}).`;

          payloadsToSend.push({
            key,
            payload: {
              kind: "alert",
              key,
              title,
              body,
              tag: `alert-inventory-${item.id}`,
              silent: cfg.silent,
              createdAt: now,
              data: {
                type: "inventory",
                subType: "low_stock",
                targetId: item.id,
                id: item.id,
                repeatHours: cfg.repeatIntervalHours,
                serverPush: true,
              },
            },
          });
        }
      }

      if (payloadsToSend.length > 0) {
        // Dispatch up to 6 alerts per cycle per device to prevent push throttling
        for (const item of payloadsToSend.slice(0, 6)) {
          const res = await sendPayloadToDevice(device, item.payload);
          if (res === "sent") {
            device.lastFired[item.key] = now;
            mutated = true;
          } else if (res === "gone") {
            mutated = true;
            break;
          }
        }
      }
    }

    if (mutated) {
      schedulePersistStore();
    }
  } finally {
    evaluating = false;
  }
}

export function startWebPushScheduler(): void {
  initWebPush();
  if (schedulerInterval) return;
  schedulerInterval = setInterval(() => {
    void evaluateAllDevicePushSchedules();
  }, 30000);
  // Warm run shortly after boot
  setTimeout(() => {
    void evaluateAllDevicePushSchedules();
  }, 4000);
}
