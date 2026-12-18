import { Capacitor } from "@capacitor/core";
import { Order, OrderStatus, SalesRecord, AppSettings } from "../types";
import {
  getIpcRenderer,
  getNativeBackgroundNotificationsPlugin,
  getNativeIosBridgePlugin,
  isElectron,
} from "./platformService";
import { getNotificationBrandDataUrl } from "./dynamicIconService";

export interface AndroidShortcutDefinition {
  id: string;
  action: string;
  shortLabel: string;
  longLabel: string;
  description: string;
  iconPath: string;
  supportsZeroWebView?: boolean;
}

const KNOWN_SHORTCUT_ICON_ACTIONS = new Set([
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

export const getShortcutIconPath = (action: string): string => {
  const safeAction = String(action || "").trim();
  if (KNOWN_SHORTCUT_ICON_ACTIONS.has(safeAction)) {
    return `/shortcuts/${safeAction}.png`;
  }
  return "/shortcuts/new_order.png";
};

export const ANDROID_SHORTCUT_CATALOG: AndroidShortcutDefinition[] = [
  {
    id: "barcode",
    action: "barcode",
    shortLabel: "مسح باركود",
    longLabel: "مسح باركود بالكاميرا فوراً",
    description: "يفتح الكاميرا مباشرة قبل تحميل التطبيق ويوجهك للطلب أو الصنف",
    iconPath: "/shortcuts/barcode.png",
    supportsZeroWebView: true,
  },
  {
    id: "quick_expense",
    action: "quick_expense",
    shortLabel: "مصروف سريع",
    longLabel: "تسجيل مصروف سريع",
    description: "نافذة مصغرة عائمة لتسجيل المصروف في ثوانٍ بدون فتح النظام",
    iconPath: "/shortcuts/quick_expense.png",
    supportsZeroWebView: true,
  },
  {
    id: "quick_note",
    action: "quick_note",
    shortLabel: "ملاحظة سريعة",
    longLabel: "إضافة ملاحظة أو تذكير سريع",
    description: "نافذة عائمة لتدوين ملاحظة أو مقاس سريع فوراً",
    iconPath: "/shortcuts/quick_note.png",
    supportsZeroWebView: true,
  },
  {
    id: "new_order",
    action: "new_order",
    shortLabel: "طلب جديد",
    longLabel: "إضافة طلب تفصيل جديد",
    description: "يفتح شاشة إضافة طلب خياطة جديد فوراً",
    iconPath: "/shortcuts/new_order.png",
  },
  {
    id: "pos",
    action: "pos",
    shortLabel: "كاشير",
    longLabel: "نقطة بيع سريعة",
    description: "يفتح شاشة البيع السريع والكاشير مباشرة",
    iconPath: "/shortcuts/pos.png",
  },
  {
    id: "deliveries_today",
    action: "deliveries_today",
    shortLabel: "تسليمات اليوم",
    longLabel: "الطلبات المستحقة أو الجاهزة اليوم",
    description: "يعرض تسليمات اليوم والطلبات الجاهزة بنقرة واحدة",
    iconPath: "/shortcuts/deliveries_today.png",
  },
  {
    id: "calendar",
    action: "calendar",
    shortLabel: "تقويم العمل",
    longLabel: "فتح تقويم المواعيد والتسليمات",
    description: "يفتح التقويم الشهري والأسبوعي لإدارة مواعيد التسليم والورشة",
    iconPath: "/shortcuts/calendar.png",
  },
  {
    id: "employees",
    action: "employees",
    shortLabel: "الموظفين",
    longLabel: "إدارة الموظفين والرواتب والحضور",
    description: "يفتح ملفات فريق العمل والرواتب وسجل الحضور والإنتاجية",
    iconPath: "/shortcuts/employees.png",
  },
  {
    id: "expenses",
    action: "expenses",
    shortLabel: "المصروفات",
    longLabel: "إدارة المصروفات وحركة الخزينة",
    description: "يفتح سجل المصروفات اليومية والفواتير وحساب الدفع",
    iconPath: "/shortcuts/expenses.png",
  },
  {
    id: "stats",
    action: "stats",
    shortLabel: "التقارير",
    longLabel: "مركز التقارير الموحد والأرباح",
    description: "يفتح التحليلات المالية والتشغيلية وكشوف الخزينة",
    iconPath: "/shortcuts/stats.png",
  },
  {
    id: "inventory",
    action: "inventory",
    shortLabel: "المخزون",
    longLabel: "عرض وإدارة المخزون",
    description: "يفتح قائمة الأقمشة والإكسسوارات والمخزون",
    iconPath: "/shortcuts/inventory.png",
  },
  {
    id: "customers",
    action: "customers",
    shortLabel: "العملاء",
    longLabel: "سجل العملاء والمقاسات",
    description: "يفتح قاعدة بيانات العملاء وحساباتهم",
    iconPath: "/shortcuts/customers.png",
  },
  {
    id: "search",
    action: "search",
    shortLabel: "بحث في النظام",
    longLabel: "بحث سريع عن طلب أو عميل",
    description: "يركز مباشرة على شريط البحث الرئيسي",
    iconPath: "/shortcuts/search.png",
  },
  {
    id: "cloud_sync",
    action: "cloud_sync",
    shortLabel: "نسخ احتياطي",
    longLabel: "مزامنة سحابية فورية",
    description: "يرفع نسخة احتياطية فورية إلى جوجل درايف",
    iconPath: "/shortcuts/cloud_sync.png",
  },
];

export interface PendingQuickEntry {
  id: string;
  kind: "expense" | "note";
  title: string;
  amount?: number;
  category?: string;
  content?: string;
  createdAt: string;
}

export interface SharedOrderDraftPayload {
  customerName?: string;
  phone?: string;
  notes?: string;
  images?: string[];
}

export const parseSharedContentToOrderDraft = (
  text?: string,
  subject?: string,
  images: string[] = []
): SharedOrderDraftPayload => {
  const rawText = (text || "").trim();
  const phoneMatch = rawText.match(/(?:\+?20|0)?1[0125]\d{8}|(?:\+?\d[\d\s-]{7,14}\d)/);
  const detectedPhone = phoneMatch ? phoneMatch[0].replace(/[\s-]/g, "") : "";

  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  let detectedName = "";
  if (subject && subject.trim() && !subject.toLowerCase().includes("whatsapp")) {
    detectedName = subject.trim().slice(0, 60);
  } else if (lines.length > 0 && lines[0].length <= 45 && !/\d{6,}/.test(lines[0])) {
    detectedName = lines[0];
  }

  return {
    customerName: detectedName,
    phone: detectedPhone,
    notes: rawText,
    images: Array.isArray(images) ? images.filter(Boolean).slice(0, 4) : [],
  };
};

export const consumePendingAndroidShortcut = async () => {
  const androidPlugin = getNativeBackgroundNotificationsPlugin();
  if (androidPlugin) {
    try {
      const res = await androidPlugin.consumePendingShortcut();
      if (res?.hasShortcut && res.payload?.action) {
        return res.payload;
      }
    } catch {}
  }

  const iosPlugin = getNativeIosBridgePlugin();
  if (iosPlugin) {
    try {
      const res = await iosPlugin.consumePendingShortcut();
      if (res?.hasShortcut && res.payload?.action) {
        return res.payload;
      }
    } catch {}
  }

  return null;
};

export const consumePendingAndroidQuickEntries = async (): Promise<PendingQuickEntry[]> => {
  const plugin = getNativeBackgroundNotificationsPlugin();
  if (!plugin) return [];
  try {
    const res = await plugin.consumePendingQuickEntries();
    return Array.isArray(res?.entries) ? res.entries : [];
  } catch {
    return [];
  }
};

export const consumePendingAndroidShareTarget = async () => {
  const plugin = getNativeBackgroundNotificationsPlugin();
  if (!plugin) return null;
  try {
    const res = await plugin.consumePendingShareTarget();
    if (res?.hasShare && res.payload) {
      return res.payload;
    }
  } catch {}
  return null;
};

export const getTodayISOString = (): string => {
  const now = new Date();
  const offset = now.getTimezoneOffset() * 60000;
  return new Date(now.getTime() - offset).toISOString().split("T")[0];
};

export const updateAndroidWidgetStats = async (
  orders: Order[],
  sales: SalesRecord[],
  settings: AppSettings
) => {
  const plugin = getNativeBackgroundNotificationsPlugin();
  if (!plugin) return;

  const today = getTodayISOString();
  const visibleOrders = orders.filter((o) => !o.isDeleted);

  const todayDeliveries = visibleOrders.filter(
    (o) =>
      o.status !== OrderStatus.DELIVERED &&
      (o.deliveryDate === today || o.status === OrderStatus.COMPLETED)
  ).length;

  const urgentCount = visibleOrders.filter(
    (o) => o.isUrgent && o.status !== OrderStatus.DELIVERED
  ).length;

  const activeCount = visibleOrders.filter(
    (o) => o.status === OrderStatus.PENDING || o.status === OrderStatus.IN_PROGRESS
  ).length;

  const todaySalesTotal = sales
    .filter((s) => !s.isDeleted && (s.date || "").startsWith(today))
    .reduce(
      (acc, s) =>
        acc +
        (s.isReturn
          ? -Math.abs(Number(s.netAmount) || 0)
          : Number(s.netAmount) || 0),
      0,
    );

  try {
    await plugin.updateHomeWidgetStats({
      shopName: settings.appName?.trim() || "أندرو",
      todayDeliveries,
      urgentCount,
      activeCount,
      todaySales: Math.round(todaySalesTotal).toLocaleString("en-US"),
      privacyMode: Boolean(settings.enablePrivacyMode),
    });
  } catch {}
};

export const syncAndroidDynamicShortcuts = async (
  orders: Order[],
  settings: AppSettings
) => {
  const androidPlugin = getNativeBackgroundNotificationsPlugin();
  const iosPlugin = getNativeIosBridgePlugin();
  if (!androidPlugin && !iosPlugin) return;

  const today = getTodayISOString();
  const preferredIds =
    Array.isArray(settings.androidLauncherShortcuts) && settings.androidLauncherShortcuts.length > 0
      ? settings.androidLauncherShortcuts
      : ["new_order", "pos", "deliveries_today", "quick_note"];

  const dynamicItems: Array<{
    id: string;
    action: string;
    shortLabel: string;
    longLabel: string;
    code?: string;
  }> = [];

  if (settings.enableDynamicShortcuts !== false) {
    // 1. Dynamic shortcut for last worked customer/order
    const lastOrder =
      (settings.lastActiveOrderId &&
        orders.find((o) => !o.isDeleted && o.id === settings.lastActiveOrderId)) ||
      orders.find((o) => !o.isDeleted && o.status !== OrderStatus.DELIVERED);

    if (lastOrder) {
      const firstName = (lastOrder.customerName || "عميل").trim().slice(0, 16);
      dynamicItems.push({
        id: "dyn_last_order",
        action: "open_order",
        shortLabel: `متابعة: ${firstName}`,
        longLabel: `فتح طلب ${lastOrder.customerName}`,
        code: lastOrder.id,
      });
    }

    // 2. Dynamic shortcut for today's deliveries count
    const dueTodayCount = orders.filter(
      (o) =>
        !o.isDeleted &&
        o.status !== OrderStatus.DELIVERED &&
        (o.deliveryDate === today || o.status === OrderStatus.COMPLETED)
    ).length;

    if (dueTodayCount > 0) {
      dynamicItems.push({
        id: "dyn_deliveries_today",
        action: "deliveries_today",
        shortLabel: `تسليمات (${dueTodayCount})`,
        longLabel: `تسليمات اليوم والجاهز (${dueTodayCount})`,
      });
    }
  }

  for (const scId of preferredIds) {
    if (dynamicItems.length >= 4) break;
    const def = ANDROID_SHORTCUT_CATALOG.find((c) => c.id === scId);
    if (!def) continue;
    if (dynamicItems.some((d) => d.action === def.action)) continue;
    dynamicItems.push({
      id: `pref_${def.id}`,
      action: def.action,
      shortLabel: def.shortLabel,
      longLabel: def.longLabel,
    });
  }

  const sliced = dynamicItems.slice(0, 4);
  if (androidPlugin) {
    try {
      await androidPlugin.updateDynamicShortcuts({ shortcuts: sliced });
    } catch {}
  }
  if (iosPlugin) {
    try {
      await iosPlugin.updateDynamicShortcuts({ shortcuts: sliced });
    } catch {}
  }
};

async function saveCustomPwaShortcutsToIdb(shortcuts: Array<{
  name: string;
  short_name: string;
  description: string;
  url: string;
  icons: Array<{ src: string; sizes: string; type: string }>;
}>): Promise<void> {
  if (typeof indexedDB === "undefined") return;
  try {
    const db = await new Promise<IDBDatabase | null>((resolve) => {
      const req = indexedDB.open("AndrewBackgroundSyncDB", 1);
      req.onupgradeneeded = (event) => {
        const d = (event.target as IDBOpenDBRequest).result;
        if (!d.objectStoreNames.contains("syncStore")) {
          d.createObjectStore("syncStore");
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    });
    if (!db) return;
    await new Promise<void>((resolve) => {
      const tx = db.transaction("syncStore", "readwrite");
      tx.objectStore("syncStore").put(shortcuts, "custom_pwa_shortcuts");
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

export const pinAndroidShortcutToHomeScreen = async (
  def: AndroidShortcutDefinition
): Promise<{
  supported: boolean;
  pinned: boolean;
  platform: "android" | "desktop" | "pwa" | "web" | "ios";
  shortcutUrl?: string;
  message?: string;
}> => {
  // 1. Native Android APK (ShortcutManagerCompat + Custom Gold-Masked Icon)
  const plugin = getNativeBackgroundNotificationsPlugin();
  if (plugin && Capacitor.isNativePlatform()) {
    try {
      const res = await plugin.pinAppShortcut({
        id: def.id,
        action: def.action,
        shortLabel: def.shortLabel,
        longLabel: def.longLabel,
        useCustomLogo: false,
      });
      if (res?.pinned) {
        return {
          supported: true,
          pinned: true,
          platform: "android",
          message: `تم إرسال اختصار «${def.shortLabel}» إلى شاشة الهاتف الرئيسية بنجاح.`,
        };
      }
      return {
        supported: Boolean(res?.supported),
        pinned: false,
        platform: "android",
        message: res?.supported
          ? "قد يمنع نظام الهاتف تثبيت الاختصارات التلقائي؛ تأكد من تفعيل إذن «اختصارات الشاشة الرئيسية» للتطبيق من إعدادات الهاتف."
          : "لانشر الهاتف لا يدعم التثبيت المباشر؛ يمكنك الضغط مطولاً على أيقونة التطبيق وسحب الاختصار للشاشة.",
      };
    } catch {
      return {
        supported: false,
        pinned: false,
        platform: "android",
        message: "تعذر إرسال طلب التثبيت للنظام. يمكنك سحب الاختصار من الضغط المطول على أيقونة التطبيق.",
      };
    }
  }

  // 2. Windows Desktop (Electron .lnk shortcut on Desktop)
  if (isElectron()) {
    const ipc = getIpcRenderer();
    if (ipc) {
      try {
        const iconBase64 = getNotificationBrandDataUrl() || undefined;
        let functionalIconBase64: string | undefined;
        try {
          const iconRes = await fetch(def.iconPath);
          if (iconRes.ok) {
            const blob = await iconRes.blob();
            functionalIconBase64 = await new Promise<string | undefined>((resolve) => {
              const reader = new FileReader();
              reader.onloadend = () =>
                resolve(typeof reader.result === "string" ? reader.result : undefined);
              reader.onerror = () => resolve(undefined);
              reader.readAsDataURL(blob);
            });
          }
        } catch {}
        const res = await ipc.invoke("create-desktop-shortcut", {
          appName: def.shortLabel,
          iconBase64: functionalIconBase64 || iconBase64,
          shortcutAction: def.action,
        });
        if (res?.success && !res?.unsupportedDesktopShortcut) {
          return {
            supported: true,
            pinned: true,
            platform: "desktop",
            message: `تم إنشاء اختصار «${def.shortLabel}» على سطح المكتب بنجاح.`,
          };
        }
        return {
          supported: false,
          pinned: false,
          platform: "desktop",
          message: res?.unsupportedDesktopShortcut
            ? "إنشاء اختصارات سطح المكتب المباشرة مدعوم حالياً على نظام ويندوز؛ يمكنك استخدام اختصارات لوحة المفاتيح أو قائمة النظام."
            : res?.error || "تعذر إنشاء اختصار سطح المكتب على هذا الجهاز.",
        };
      } catch {}
    }
    return {
      supported: false,
      pinned: false,
      platform: "desktop",
      message: "تعذر الاتصال بواجهة سطح المكتب لإنشاء الاختصار.",
    };
  }

  // 3. Web / Android Chrome PWA / iOS Safari
  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const shortcutUrl = `${origin}/?shortcut=${encodeURIComponent(def.action)}`;

  // Register this shortcut in dynamic PWA manifest shortcuts (shows on long-press of installed PWA icon)
  try {
    const existingRaw = localStorage.getItem("andrew_pinned_pwa_shortcuts");
    const existingIds: string[] = existingRaw ? JSON.parse(existingRaw) : [];
    const mergedIds = [def.id, ...existingIds.filter((x) => x !== def.id)].slice(0, 6);
    localStorage.setItem("andrew_pinned_pwa_shortcuts", JSON.stringify(mergedIds));

    const manifestShortcuts = mergedIds
      .map((id) => ANDROID_SHORTCUT_CATALOG.find((c) => c.id === id))
      .filter((c): c is AndroidShortcutDefinition => Boolean(c))
      .map((c) => ({
        name: c.longLabel || c.shortLabel,
        short_name: c.shortLabel,
        description: c.description,
        url: `/?shortcut=${encodeURIComponent(c.action)}`,
        icons: [
          {
            src: c.iconPath || getShortcutIconPath(c.action),
            sizes: "192x192",
            type: "image/png",
          },
        ],
      }));

    await saveCustomPwaShortcutsToIdb(manifestShortcuts);

    // Refresh manifest link cache-buster so Chrome updates PWA app shortcuts
    const manifestLink = document.querySelector<HTMLLinkElement>('link[rel="manifest"]');
    if (manifestLink) {
      manifestLink.href = `/manifest.json?v=${Date.now()}`;
    }
  } catch {}

  const ua = typeof navigator !== "undefined" ? navigator.userAgent : "";
  const isIos =
    /iPhone|iPad|iPod/i.test(ua) ||
    (typeof navigator !== "undefined" &&
      navigator.platform === "MacIntel" &&
      navigator.maxTouchPoints > 1);

  const isStandalone =
    typeof window !== "undefined" &&
    (window.matchMedia?.("(display-mode: standalone)")?.matches ||
      (window.navigator as any)?.standalone === true);

  // If browser PWA install prompt is available and app isn't installed yet, offer direct install
  const deferredPrompt = typeof window !== "undefined" ? (window as any).__pwaInstallPrompt : null;
  if (!isStandalone && deferredPrompt && typeof deferredPrompt.prompt === "function") {
    try {
      await deferredPrompt.prompt();
      const choice = await deferredPrompt.userChoice;
      if (choice?.outcome === "accepted") {
        (window as any).__pwaInstallPrompt = null;
        return {
          supported: true,
          pinned: true,
          platform: "pwa",
          shortcutUrl,
          message: `تم تثبيت التطبيق على الشاشة الرئيسية وإضافة اختصار «${def.shortLabel}» في قائمة الضغط المطوّل على أيقونة التطبيق.`,
        };
      }
    } catch {}
  }

  // Copy direct shortcut URL silently for easy Chrome/Safari "Add to Home Screen" pinning
  try {
    await navigator.clipboard?.writeText?.(shortcutUrl);
  } catch {}

  if (isIos) {
    return {
      supported: true,
      pinned: false,
      platform: "ios",
      shortcutUrl,
      message: `تم نسخ رابط الاختصار وتجهيزه للآيفون.\nللتثبيت كأيقونة مستقلة على الشاشة: افتح الرابط في Safari واضغط «مشاركة» ثم «إضافة إلى الشاشة الرئيسية».`,
    };
  }

  if (isStandalone) {
    return {
      supported: true,
      pinned: true,
      platform: "pwa",
      shortcutUrl,
      message: `تمت إضافة «${def.shortLabel}» إلى قائمة الضغط المطوّل على أيقونة التطبيق بالشاشة الرئيسية، كما تم نسخ رابطه المباشر لعمل أيقونة مستقلة من قائمة المتصفح (⋮ ← إضافة إلى الشاشة الرئيسية).`,
    };
  }

  return {
    supported: true,
    pinned: false,
    platform: "web",
    shortcutUrl,
    message: `متصفحات الويب لا تسمح بإضافة أيقونات مباشرة للشاشة الرئيسية بدون تأكيد من قائمة المتصفح.\nتمت إضافة «${def.shortLabel}» لاختصارات التطبيق ونسخ رابطه المباشر؛ افتحه في المتصفح ثم اختر (⋮ ← إضافة إلى الشاشة الرئيسية) أو ثبّت التطبيق كـ PWA أولاً.`,
  };
};
