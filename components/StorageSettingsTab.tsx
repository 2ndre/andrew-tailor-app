import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Archive,
  Banknote,
  Check,
  CheckCircle2,
  ClipboardList,
  Database,
  DownloadCloud,
  Eraser,
  FileBarChart,
  FileImage,
  FileSpreadsheet,
  FileText,
  FileWarning,
  HardDrive,
  Image as ImageIcon,
  Loader2,
  RefreshCw,
  ScrollText,
  ShieldCheck,
  Snowflake,
  Sparkles,
  ToggleLeft,
  ToggleRight,
  Trash2,
  UploadCloud,
  Users,
  Zap,
} from "lucide-react";
import {
  AppNotification,
  AppSettings,
  Customer,
  Employee,
  Expense,
  GalleryItem,
  HeldOrder,
  InventoryItem,
  Note,
  Order,
  OrderStatus,
  SalesRecord,
} from "../types";
import { db } from "../db/db";
import { useAppStore } from "../store/useAppStore";
import * as storage from "../services/storageService";
import * as exportService from "../services/exportService";
import { optimizeBase64String } from "../services/imageService";
import { formatArabicError } from "../services/errorHelper";
import {
  playCancel,
  playClick,
  playConfirm,
  playError,
  playSuccess,
} from "../services/audioService";
import {
  hapticImpactLight,
  hapticImpactMedium,
  hapticNotificationError,
  hapticNotificationSuccess,
} from "../services/hapticsService";

export interface CollectionStatItem {
  count: number;
  size: string;
}

export interface ComputedStorageStats {
  totalMB: string;
  imageMB: string;
  textMB: string;
  totalBytes: number;
  softDeletedCount: number;
  softDeletedBytes: number;
  percentages: {
    images: number;
    data: number;
  };
  breakdown: {
    orders: CollectionStatItem;
    sales: CollectionStatItem;
    inventory: CollectionStatItem;
    customers: CollectionStatItem;
    notes: CollectionStatItem;
    expenses: CollectionStatItem;
    employees: CollectionStatItem;
    notifications: CollectionStatItem;
    heldOrders: CollectionStatItem;
    galleryItems: CollectionStatItem;
    images: CollectionStatItem;
    settings: CollectionStatItem;
  };
}

const formatSizeKB = (bytes: number): string =>
  `${Math.max(0, bytes / 1024).toFixed(1)} KB`;

const safeJsonSize = (data: unknown): number => {
  try {
    return new Blob([JSON.stringify(data)]).size;
  } catch {
    return 0;
  }
};

export const computeAppStorageStats = (params: {
  orders: Order[];
  sales: SalesRecord[];
  inventory: InventoryItem[];
  customers: Customer[];
  notes: Note[];
  expenses: Expense[];
  employees: Employee[];
  notifications: AppNotification[];
  heldOrders: HeldOrder[];
  galleryItems: GalleryItem[];
  settings: AppSettings;
}): ComputedStorageStats => {
  const {
    orders,
    sales,
    inventory,
    customers,
    notes,
    expenses,
    employees,
    notifications,
    heldOrders,
    galleryItems,
    settings,
  } = params;

  const activeCount = <T extends { isDeleted?: boolean }>(arr: T[]) =>
    arr.filter((item) => !item.isDeleted).length;

  let mediaBytes = 0;
  let mediaCount = 0;

  const countStrLen = (val: unknown): number =>
    typeof val === "string" && val.length > 100 ? val.length : 0;

  const ordersJson = safeJsonSize(orders);
  const salesJson = safeJsonSize(sales);
  const inventoryJson = safeJsonSize(inventory);
  const customersJson = safeJsonSize(customers);
  const notesJson = safeJsonSize(notes);
  const expensesJson = safeJsonSize(expenses);
  const employeesJson = safeJsonSize(employees);
  const notificationsJson = safeJsonSize(notifications);
  const heldOrdersJson = safeJsonSize(heldOrders);
  const galleryJson = safeJsonSize(galleryItems);
  const settingsJson = safeJsonSize(settings);

  let ordersMedia = 0;
  orders.forEach((o) => {
    o.images?.forEach((img) => {
      const len = countStrLen(img);
      if (len > 0) {
        ordersMedia += len;
        if (!o.isDeleted) mediaCount++;
      }
    });
  });

  let notesMedia = 0;
  notes.forEach((n) => {
    n.images?.forEach((img) => {
      const len = countStrLen(img);
      if (len > 0) {
        notesMedia += len;
        if (!n.isDeleted) mediaCount++;
      }
    });
    n.audioRecordings?.forEach((aud: any) => {
      const len = countStrLen(typeof aud === "string" ? aud : aud?.data);
      if (len > 0) notesMedia += len;
    });
  });

  let inventoryMedia = 0;
  inventory.forEach((i) => {
    const len = countStrLen(i.image);
    if (len > 0) {
      inventoryMedia += len;
      if (!i.isDeleted) mediaCount++;
    }
  });

  let expensesMedia = 0;
  expenses.forEach((e) => {
    const len = countStrLen(e.receiptImage);
    if (len > 0) {
      expensesMedia += len;
      if (!e.isDeleted) mediaCount++;
    }
  });

  let customersMedia = 0;
  customers.forEach((c) => {
    const len = countStrLen(c.photo);
    if (len > 0) {
      customersMedia += len;
      if (!c.isDeleted) mediaCount++;
    }
  });

  let notificationsMedia = 0;
  notifications.forEach((n) => {
    const len = countStrLen(n.image);
    if (len > 0) {
      notificationsMedia += len;
      if (!n.isDeleted) mediaCount++;
    }
  });

  let galleryMedia = 0;
  galleryItems.forEach((g) => {
    const pLen = countStrLen(g.processedImage);
    if (pLen > 0) {
      galleryMedia += pLen;
      if (!g.isDeleted) mediaCount++;
    }
    if (g.originalImage && g.originalImage !== g.processedImage) {
      const oLen = countStrLen(g.originalImage);
      if (oLen > 0) {
        galleryMedia += oLen;
        if (!g.isDeleted) mediaCount++;
      }
    }
  });

  mediaBytes =
    ordersMedia +
    notesMedia +
    inventoryMedia +
    expensesMedia +
    customersMedia +
    notificationsMedia +
    galleryMedia;

  const rawSum =
    ordersJson +
    salesJson +
    inventoryJson +
    customersJson +
    notesJson +
    expensesJson +
    employeesJson +
    notificationsJson +
    heldOrdersJson +
    galleryJson +
    settingsJson;

  // Subtract embedded media from raw table JSON size so images are NEVER double-counted
  const pureDataBytes = Math.max(0, rawSum - mediaBytes);
  const totalBytes = pureDataBytes + mediaBytes;
  const textPercent = totalBytes > 0 ? (pureDataBytes / totalBytes) * 100 : 0;
  const imagePercent = totalBytes > 0 ? (mediaBytes / totalBytes) * 100 : 0;

  // Measure soft-deleted tombstones taking up IndexedDB space
  const softDeletedSets = [
    orders.filter((x) => x.isDeleted),
    sales.filter((x) => x.isDeleted),
    inventory.filter((x) => x.isDeleted),
    customers.filter((x) => x.isDeleted),
    notes.filter((x) => x.isDeleted),
    expenses.filter((x) => x.isDeleted),
    employees.filter((x) => x.isDeleted),
    notifications.filter((x) => x.isDeleted),
    heldOrders.filter((x) => x.isDeleted),
    galleryItems.filter((x) => x.isDeleted),
  ];
  const softDeletedCount = softDeletedSets.reduce((sum, arr) => sum + arr.length, 0);
  const softDeletedBytes = softDeletedSets.reduce(
    (sum, arr) => sum + (arr.length > 0 ? safeJsonSize(arr) : 0),
    0
  );

  return {
    totalMB: (totalBytes / (1024 * 1024)).toFixed(2),
    imageMB: (mediaBytes / (1024 * 1024)).toFixed(2),
    textMB: (pureDataBytes / (1024 * 1024)).toFixed(2),
    totalBytes,
    softDeletedCount,
    softDeletedBytes,
    percentages: { images: imagePercent, data: textPercent },
    breakdown: {
      orders: {
        count: activeCount(orders),
        size: formatSizeKB(ordersJson),
      },
      sales: {
        count: activeCount(sales),
        size: formatSizeKB(salesJson),
      },
      inventory: {
        count: activeCount(inventory),
        size: formatSizeKB(inventoryJson),
      },
      customers: {
        count: activeCount(customers),
        size: formatSizeKB(customersJson),
      },
      notes: {
        count: activeCount(notes),
        size: formatSizeKB(notesJson),
      },
      notifications: {
        count: activeCount(notifications),
        size: formatSizeKB(notificationsJson),
      },
      settings: {
        count: 1,
        size: formatSizeKB(settingsJson),
      },
      employees: {
        count: activeCount(employees),
        size: formatSizeKB(employeesJson),
      },
      expenses: {
        count: activeCount(expenses),
        size: formatSizeKB(expensesJson),
      },
      heldOrders: {
        count: activeCount(heldOrders),
        size: formatSizeKB(heldOrdersJson),
      },
      galleryItems: {
        count: activeCount(galleryItems),
        size: formatSizeKB(galleryJson),
      },
      images: {
        count: mediaCount,
        size: `${(mediaBytes / (1024 * 1024)).toFixed(2)} MB`,
      },
    },
  };
};

interface StorageSettingsTabProps {
  formData: AppSettings;
  setFormData: React.Dispatch<React.SetStateAction<AppSettings>>;
  localStorageStats: ComputedStorageStats;
  hasData: boolean;
  onLiveSettingsChange?: (settings: Partial<AppSettings>) => void;
  onInstantSave?: (updatedSettings: AppSettings) => void;
  onForceCloudPush: (silent?: boolean) => void;
  onFactoryReset: () => void;
  mergeAndRestore: (parsedData: any, fileId: string) => Promise<void>;
  overwriteLocalData: (parsedData: any) => Promise<void>;
}

interface HealthIssue {
  id: string;
  title: string;
  desc: string;
  severity: "low" | "medium" | "high";
  category: string;
  autoFixable?: boolean;
}

interface LargeMediaItem {
  id: string;
  type: "order" | "note" | "inventory" | "expense" | "customer" | "gallery";
  badge: string;
  title: string;
  desc: string;
  sizeKB: number;
  data: string;
  imageIndex?: number;
  canCompress: boolean;
}

const calculateDateThreshold = (months: number) => {
  const date = new Date();
  date.setMonth(date.getMonth() - months);
  return date;
};

const normalizePhoneKey = (phone?: string): string =>
  (phone || "").replace(/\s+/g, "").trim();

export const StorageSettingsTab: React.FC<StorageSettingsTabProps> = ({
  formData,
  setFormData,
  localStorageStats,
  hasData,
  onLiveSettingsChange,
  onInstantSave,
  onForceCloudPush,
  onFactoryReset,
  mergeAndRestore,
  overwriteLocalData,
}) => {
  const orders = useAppStore((s) => s.orders);
  const notes = useAppStore((s) => s.notes);
  const employees = useAppStore((s) => s.employees);
  const inventory = useAppStore((s) => s.inventory);
  const expenses = useAppStore((s) => s.expenses);
  const sales = useAppStore((s) => s.sales);
  const customers = useAppStore((s) => s.customers);
  const notifications = useAppStore((s) => s.notifications);
  const heldOrders = useAppStore((s) => s.heldOrders);
  const galleryItems = useAppStore((s) => s.galleryItems);
  const settings = useAppStore((s) => s.settings);
  const loadAllData = useAppStore((s) => s.loadAllData);
  const showDialog = useAppStore((s) => s.showDialog);

  const [cleaningState, setCleaningState] = useState<string | null>(null);
  const [optimizationProgress, setOptimizationProgress] = useState(0);
  const [archiveThresholdMonths, setArchiveThresholdMonths] = useState(12);
  const [isCheckingHealth, setIsCheckingHealth] = useState(false);
  const [hasRunHealthCheck, setHasRunHealthCheck] = useState(false);
  const [healthSummary, setHealthSummary] = useState<{
    checkedAt: string;
    recordsScanned: number;
    fixableCount: number;
    noticesCount: number;
  } | null>(null);
  const [discoveredIssues, setDiscoveredIssues] = useState<HealthIssue[]>([]);
  const [deviceQuota, setDeviceQuota] = useState<{
    usageMB: string;
    quotaMB: string;
    usagePercent: number;
    persisted: boolean | null;
  } | null>(null);
  const [cacheStats, setCacheStats] = useState<{
    totalMB: string;
    totalBytes: number;
    entriesCount: number;
    aiModelMB: string;
    aiModelBytes: number;
  } | null>(null);
  const [isRefreshingQuota, setIsRefreshingQuota] = useState(false);
  const [isRequestingPersist, setIsRequestingPersist] = useState(false);
  const [showAllLargeImages, setShowAllLargeImages] = useState(false);
  const [isExportingLocalBackup, setIsExportingLocalBackup] = useState(false);
  const [isImportingLocalBackup, setIsImportingLocalBackup] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const refreshDeviceQuota = useCallback(async () => {
    setIsRefreshingQuota(true);
    try {
      if (typeof navigator !== "undefined" && navigator.storage?.estimate) {
        const [estimate, persisted] = await Promise.all([
          navigator.storage.estimate(),
          navigator.storage.persisted
            ? navigator.storage.persisted().catch(() => null)
            : Promise.resolve(null),
        ]);
        const usage = estimate.usage || 0;
        const quota = estimate.quota || 0;
        const pct = quota > 0 ? Math.min(100, (usage / quota) * 100) : 0;
        setDeviceQuota({
          usageMB: (usage / (1024 * 1024)).toFixed(1),
          quotaMB:
            quota >= 1024 * 1024 * 1024
              ? `${(quota / (1024 * 1024 * 1024)).toFixed(1)} GB`
              : `${(quota / (1024 * 1024)).toFixed(0)} MB`,
          usagePercent: pct,
          persisted,
        });
      }

      // Measure real CacheStorage sizes (offline assets + IS-Net AI background-removal model)
      if (typeof caches !== "undefined" && typeof caches.keys === "function") {
        const keys = await caches.keys();
        let totalCacheBytes = 0;
        let totalEntries = 0;
        let aiBytes = 0;

        for (const key of keys) {
          try {
            const cache = await caches.open(key);
            const reqs = await cache.keys();
            totalEntries += reqs.length;
            const isAiCache = key.includes("ai-cutout");
            for (const req of reqs) {
              const res = await cache.match(req);
              if (!res) continue;
              const lenHdr = Number(res.headers.get("content-length") || 0);
              let size = Number.isFinite(lenHdr) && lenHdr > 0 ? lenHdr : 0;
              if (size === 0 && reqs.length <= 45) {
                try {
                  const blob = await res.clone().blob();
                  size = blob.size;
                } catch {}
              }
              totalCacheBytes += size;
              if (isAiCache) aiBytes += size;
            }
          } catch {}
        }

        setCacheStats({
          totalBytes: totalCacheBytes,
          totalMB: (totalCacheBytes / (1024 * 1024)).toFixed(1),
          entriesCount: totalEntries,
          aiModelBytes: aiBytes,
          aiModelMB: (aiBytes / (1024 * 1024)).toFixed(1),
        });
      }
    } catch {
      // Ignore quota estimation restrictions on unsupported environments
    } finally {
      setIsRefreshingQuota(false);
    }
  }, []);

  useEffect(() => {
    void refreshDeviceQuota();
  }, [refreshDeviceQuota]);

  const handleRequestPersistentStorage = async () => {
    if (isRequestingPersist) return;
    setIsRequestingPersist(true);
    playClick(formData);
    try {
      const granted = (await navigator.storage?.persist?.()) ?? false;
      await refreshDeviceQuota();
      if (granted) {
        playSuccess(formData);
        hapticNotificationSuccess();
        showDialog({
          title: "تم تفعيل حماية التخزين",
          message:
            "تم اعتماد التخزين الدائم لهذا الجهاز لحماية قاعدة البيانات المحلية من المسح التلقائي بواسطة المتصفح.",
          variant: "success",
        });
      } else {
        showDialog({
          title: "حماية المتصفح",
          message:
            "يدير المتصفح الحماية التلقائية بناءً على الاستخدام أو التثبيت على الشاشة الرئيسية.",
          variant: "info",
        });
      }
    } finally {
      setIsRequestingPersist(false);
    }
  };

  const handleClearCaches = (scope: "all" | "ai_only") => {
    const isAiOnly = scope === "ai_only";
    showDialog({
      title: isAiOnly ? "حذف كاش نموذج الذكاء الاصطناعي" : "تنظيف الذاكرة المؤقتة (Cache)",
      message: isAiOnly
        ? "سيتم مسح ملفات نموذج عزل الخلفيات بالذكاء الاصطناعي المحفوظة محلياً (سيُعاد تحميلها تلقائياً عند استخدام الاستوديو لاحقاً). لن تُحذف أي بيانات أو صور خاصة بك."
        : "سيتم مسح الملفات المؤقتة للنظام وأدوات الذكاء الاصطناعي لتوفير مساحة على الجهاز. لن تتأثر الطلبات أو العملاء أو الصور المحفوظة.",
      variant: "info",
      confirmText: "تنظيف الآن",
      cancelText: "إلغاء",
      onConfirm: async () => {
        setCleaningState("clearing-cache");
        try {
          if (typeof caches !== "undefined") {
            const keys = await caches.keys();
            for (const key of keys) {
              if (!isAiOnly || key.includes("ai-cutout")) {
                await caches.delete(key);
              }
            }
          }
          await refreshDeviceQuota();
          storage.logActivity(
            "MAINTENANCE",
            isAiOnly ? "تنظيف كاش نموذج الذكاء الاصطناعي" : "تنظيف الذاكرة المؤقتة للتطبيق"
          );
          playSuccess(formData);
          hapticNotificationSuccess();
          showDialog({
            title: "تم التنظيف",
            message: "تم تفريغ الذاكرة المؤقتة وتحرير المساحة بنجاح.",
            variant: "success",
          });
        } catch (err: any) {
          playError(formData);
          showDialog({
            title: "تعذر التنظيف",
            message: formatArabicError(err, "حدث خطأ أثناء تنظيف الذاكرة المؤقتة."),
            variant: "danger",
          });
        } finally {
          setCleaningState(null);
        }
      },
    });
  };

  const handlePurgeSoftDeleted = () => {
    if (localStorageStats.softDeletedCount === 0) return;
    showDialog({
      title: "تفريغ سلة المحذوفات نهائياً",
      message: `توجد ${localStorageStats.softDeletedCount} سجلات محذوفة مسبقاً تشغل حوالي ${(
        localStorageStats.softDeletedBytes /
        (1024 * 1024)
      ).toFixed(2)} MB من المساحة.\n\nهل تريد حذفها نهائياً من قاعدة البيانات المحلية لتوفير المساحة؟`,
      variant: "danger",
      confirmText: "حذف نهائي وتفريغ المساحة",
      cancelText: "إلغاء",
      onConfirm: async () => {
        setCleaningState("purging-trash");
        try {
          await Promise.all([
            storage.saveOrders(orders.filter((x) => !x.isDeleted)),
            storage.saveNotes(notes.filter((x) => !x.isDeleted)),
            storage.saveEmployees(employees.filter((x) => !x.isDeleted)),
            storage.saveInventory(inventory.filter((x) => !x.isDeleted)),
            storage.saveExpenses(expenses.filter((x) => !x.isDeleted)),
            storage.saveSales(sales.filter((x) => !x.isDeleted)),
            storage.saveCustomers(customers.filter((x) => !x.isDeleted)),
            storage.saveNotifications(notifications.filter((x) => !x.isDeleted)),
            storage.saveHeldOrders(heldOrders.filter((x) => !x.isDeleted)),
            storage.saveGalleryItems(galleryItems.filter((x) => !x.isDeleted)),
          ]);
          await loadAllData(true);
          await refreshDeviceQuota();
          storage.logActivity(
            "DELETE",
            `تفريغ ${localStorageStats.softDeletedCount} سجل من سلة المحذوفات`
          );
          playSuccess(formData);
          hapticNotificationSuccess();
          showDialog({
            title: "تم التفريغ بنجاح",
            message: `تم حذف ${localStorageStats.softDeletedCount} سجل محذوف نهائياً واستعادة المساحة.`,
            variant: "success",
          });
        } catch (err: any) {
          playError(formData);
          showDialog({
            title: "تعذر التفريغ",
            message: formatArabicError(err, "حدث خطأ أثناء تفريغ سلة المحذوفات."),
            variant: "danger",
          });
        } finally {
          setCleaningState(null);
        }
      },
    });
  };

  const handleClearCollection = (collectionName: string, label: string) => {
    showDialog({
      title: "مسح البيانات جذرياً",
      message: `هل أنت متأكد من مسح وحدة (${label}) وتصفيرها محلياً بحيث تُحذف من التخزين السحابي أيضاً عند المزامنة؟ لا يمكن التراجع!`,
      variant: "danger",
      confirmText: "نعم، قم بالحذف والتصفير",
      cancelText: "تراجع",
      onConfirm: async () => {
        setCleaningState(`clear-${collectionName}`);
        try {
          const nowIso = new Date().toISOString();
          if (collectionName === "images") {
            const updatedOrders = orders.map((o) =>
              o.images?.length ? { ...o, images: [], lastModified: nowIso } : o
            );
            const updatedNotes = notes.map((n) =>
              n.images?.length ? ({ ...n, images: [], lastModified: nowIso } as Note) : n
            );
            const updatedInv = inventory.map((i) =>
              i.image ? { ...i, image: undefined, lastModified: nowIso } : i
            );
            const updatedExpenses = expenses.map((e) =>
              e.receiptImage ? { ...e, receiptImage: undefined, lastModified: nowIso } : e
            );
            const updatedCustomers = customers.map((c) =>
              c.photo ? { ...c, photo: undefined, lastModified: nowIso } : c
            );

            await Promise.all([
              storage.saveOrders(updatedOrders),
              storage.saveNotes(updatedNotes),
              storage.saveInventory(updatedInv),
              storage.saveExpenses(updatedExpenses),
              storage.saveCustomers(updatedCustomers),
            ]);
          } else if (collectionName === "settings") {
            await db.table("settings").clear();
            localStorage.clear();
            window.location.reload();
            return;
          } else {
            await db.table(collectionName).clear();
            const updatedSettings: AppSettings = {
              ...settings,
              lastModified: nowIso,
              collectionsClears: {
                ...(settings.collectionsClears || {}),
                [collectionName]: nowIso,
              },
            };
            await useAppStore.getState().updateSettings(updatedSettings);
            setFormData(updatedSettings);
          }

          storage.logActivity("DELETE", `مسح وتصفير وحدة: ${label}`);
          await loadAllData(true);
          await refreshDeviceQuota();
          onForceCloudPush(true);
          playSuccess(formData);
          hapticNotificationSuccess();
        } catch (err: any) {
          console.error(err);
          playError(formData);
          hapticNotificationError();
          showDialog({
            title: "تعذر مسح البيانات",
            message: formatArabicError(
              err,
              "حدث خطأ أثناء مسح البيانات المحددة. يرجى المحاولة مرة أخرى."
            ),
            variant: "danger",
          });
        } finally {
          setCleaningState(null);
        }
      },
    });
  };

  const storageCounts = useMemo(() => {
    const getOrderCount = (months: number) => {
      const threshold = calculateDateThreshold(months);
      return orders.filter((o) => {
        if (o.isDeleted) return false;
        const orderDate = new Date(o.receivedDate);
        if (isNaN(orderDate.getTime())) return false;
        const isDone =
          o.status === OrderStatus.COMPLETED || o.status === OrderStatus.DELIVERED;
        return isDone && orderDate < threshold;
      }).length;
    };
    const getSalesCount = (months: number) => {
      const threshold = calculateDateThreshold(months);
      return sales.filter((s) => {
        if (s.isDeleted) return false;
        const d = new Date(s.date);
        return !isNaN(d.getTime()) && d < threshold;
      }).length;
    };
    const getImagesCount = () => {
      const threshold = calculateDateThreshold(3);
      return orders.filter((o) => {
        if (o.isDeleted || o.status !== OrderStatus.DELIVERED || !o.images?.length) {
          return false;
        }
        const d = new Date(o.receivedDate);
        return !isNaN(d.getTime()) && d < threshold;
      }).length;
    };

    return {
      orders12: getOrderCount(12),
      sales12: getSalesCount(12),
      images: getImagesCount(),
    };
  }, [orders, sales]);

  const largeImagesList = useMemo<LargeMediaItem[]>(() => {
    const list: LargeMediaItem[] = [];
    const addImg = (
      img: string | undefined,
      item: Omit<LargeMediaItem, "sizeKB" | "data">
    ) => {
      if (img && img.length > 50000) {
        list.push({
          ...item,
          sizeKB: Math.round((img.length * 0.75) / 1024),
          data: img,
        });
      }
    };

    orders.forEach((o) => {
      if (o.isDeleted) return;
      o.images?.forEach((img, idx) => {
        addImg(img, {
          id: o.id,
          type: "order",
          badge: "طلب",
          title: `طلب ${o.id.slice(0, 8)}`,
          desc: `العميل: ${o.customerName || "غير مسمى"}`,
          imageIndex: idx,
          canCompress: true,
        });
      });
    });

    notes.forEach((n) => {
      if (n.isDeleted) return;
      n.images?.forEach((img, idx) => {
        addImg(img, {
          id: n.id,
          type: "note",
          badge: "ملاحظة",
          title: `ملاحظة: ${n.title}`,
          desc: n.content ? `${n.content.substring(0, 24)}...` : "مرفق مرئي",
          imageIndex: idx,
          canCompress: true,
        });
      });
    });

    inventory.forEach((i) => {
      if (i.isDeleted) return;
      addImg(i.image, {
        id: i.id,
        type: "inventory",
        badge: "مخزون",
        title: `صنف: ${i.name}`,
        desc: `سعر البيع: ${i.sellingPrice} ج.م`,
        canCompress: true,
      });
    });

    expenses.forEach((e) => {
      if (e.isDeleted) return;
      addImg(e.receiptImage, {
        id: e.id,
        type: "expense",
        badge: "مصروف",
        title: `مصروف: ${e.title}`,
        desc: `المبلغ: ${e.amount} ج.م`,
        canCompress: true,
      });
    });

    customers.forEach((c) => {
      if (c.isDeleted) return;
      addImg(c.photo, {
        id: c.id,
        type: "customer",
        badge: "عميل",
        title: `عميل: ${c.name}`,
        desc: c.phone || "صورة شخصية",
        canCompress: true,
      });
    });

    galleryItems.forEach((g) => {
      if (g.isDeleted) return;
      addImg(g.originalImage || g.processedImage, {
        id: g.id,
        type: "gallery",
        badge: "معرض",
        title: `معرض: ${g.title}`,
        desc: g.category || "تصميم",
        canCompress: false,
      });
    });

    return list.sort((a, b) => b.sizeKB - a.sizeKB);
  }, [orders, notes, inventory, expenses, customers, galleryItems]);

  const dynamicStorageCounts = useMemo(() => {
    const threshold = calculateDateThreshold(archiveThresholdMonths);
    const ordersToArchive = orders.filter((o) => {
      if (o.isDeleted) return false;
      const orderDate = new Date(o.receivedDate);
      if (isNaN(orderDate.getTime())) return false;
      const isDone =
        o.status === OrderStatus.COMPLETED || o.status === OrderStatus.DELIVERED;
      return isDone && orderDate < threshold;
    });
    const salesToArchive = sales.filter((s) => {
      if (s.isDeleted) return false;
      const d = new Date(s.date);
      return !isNaN(d.getTime()) && d < threshold;
    });
    const totalToArchive = ordersToArchive.length + salesToArchive.length;

    let imagesSizeToArchive = 0;
    ordersToArchive.forEach((o) => {
      o.images?.forEach((img) => {
        if (img) imagesSizeToArchive += img.length;
      });
    });
    const predictedBytes = totalToArchive * 3000 + imagesSizeToArchive;
    const predictedMB = ((predictedBytes * 0.75) / (1024 * 1024)).toFixed(2);

    return {
      ordersCount: ordersToArchive.length,
      salesCount: salesToArchive.length,
      totalCount: totalToArchive,
      predictedMB: Number(predictedMB) < 0.01 ? "0.01" : predictedMB,
    };
  }, [orders, sales, archiveThresholdMonths]);

  const handleImageOptimization = async () => {
    showDialog({
      title: "ضغط الصور الذكي",
      message:
        "سيتم فحص كافة صور الطلبات والملاحظات والمخزن والمصروفات والعملاء الأكبر من 110 KB وضغطها لتوفير المساحة مع الحفاظ على وضوح التفاصيل.",
      confirmText: "بدء التحسين",
      onConfirm: async () => {
        setCleaningState("optimizing");
        setOptimizationProgress(0);
        let processed = 0;
        let originalBytes = 0;
        let savedBytes = 0;
        let compressedCount = 0;

        const activeOrdersImgs = orders
          .filter((o) => !o.isDeleted)
          .reduce((sum, o) => sum + (o.images?.length || 0), 0);
        const activeNotesImgs = notes
          .filter((n) => !n.isDeleted)
          .reduce((sum, n) => sum + (n.images?.length || 0), 0);
        const activeInvImgs = inventory.filter((i) => !i.isDeleted && i.image).length;
        const activeExpImgs = expenses.filter(
          (e) => !e.isDeleted && e.receiptImage
        ).length;
        const activeCustImgs = customers.filter((c) => !c.isDeleted && c.photo).length;

        const totalImages =
          activeOrdersImgs +
          activeNotesImgs +
          activeInvImgs +
          activeExpImgs +
          activeCustImgs;

        if (totalImages === 0) {
          setCleaningState(null);
          showDialog({
            title: "لا توجد صور",
            message: "لا توجد صور نشطة مخزنة حالياً لضغطها.",
            variant: "info",
          });
          return;
        }

        const nowIso = new Date().toISOString();

        const updatedOrders = await Promise.all(
          orders.map(async (order) => {
            if (order.isDeleted || !order.images || order.images.length === 0) {
              return order;
            }
            let changed = false;
            const newImages = await Promise.all(
              order.images.map(async (img) => {
                processed++;
                originalBytes += img.length;
                setOptimizationProgress(
                  Math.min(99, Math.round((processed / totalImages) * 100))
                );
                if (img.length > 150000) {
                  const optimized = await optimizeBase64String(img, 0.52);
                  if (optimized && optimized.length < img.length) {
                    savedBytes += img.length - optimized.length;
                    compressedCount++;
                    changed = true;
                    return optimized;
                  }
                }
                return img;
              })
            );
            return changed ? { ...order, images: newImages, lastModified: nowIso } : order;
          })
        );

        const updatedNotes = await Promise.all(
          notes.map(async (note) => {
            if (note.isDeleted || !note.images || note.images.length === 0) {
              return note;
            }
            let changed = false;
            const newImages = await Promise.all(
              note.images.map(async (img) => {
                processed++;
                originalBytes += img.length;
                setOptimizationProgress(
                  Math.min(99, Math.round((processed / totalImages) * 100))
                );
                if (img.length > 150000) {
                  const optimized = await optimizeBase64String(img, 0.52);
                  if (optimized && optimized.length < img.length) {
                    savedBytes += img.length - optimized.length;
                    compressedCount++;
                    changed = true;
                    return optimized;
                  }
                }
                return img;
              })
            );
            return changed ? { ...note, images: newImages, lastModified: nowIso } : note;
          })
        );

        const updatedInventory = await Promise.all(
          inventory.map(async (item) => {
            if (item.isDeleted || !item.image) return item;
            processed++;
            originalBytes += item.image.length;
            setOptimizationProgress(
              Math.min(99, Math.round((processed / totalImages) * 100))
            );
            if (item.image.length > 150000) {
              const optimized = await optimizeBase64String(item.image, 0.52);
              if (optimized && optimized.length < item.image.length) {
                savedBytes += item.image.length - optimized.length;
                compressedCount++;
                return { ...item, image: optimized, lastModified: nowIso };
              }
            }
            return item;
          })
        );

        const updatedExpenses = await Promise.all(
          expenses.map(async (exp) => {
            if (exp.isDeleted || !exp.receiptImage) return exp;
            processed++;
            originalBytes += exp.receiptImage.length;
            setOptimizationProgress(
              Math.min(99, Math.round((processed / totalImages) * 100))
            );
            if (exp.receiptImage.length > 150000) {
              const optimized = await optimizeBase64String(exp.receiptImage, 0.52);
              if (optimized && optimized.length < exp.receiptImage.length) {
                savedBytes += exp.receiptImage.length - optimized.length;
                compressedCount++;
                return { ...exp, receiptImage: optimized, lastModified: nowIso };
              }
            }
            return exp;
          })
        );

        const updatedCustomers = await Promise.all(
          customers.map(async (cust) => {
            if (cust.isDeleted || !cust.photo) return cust;
            processed++;
            originalBytes += cust.photo.length;
            setOptimizationProgress(
              Math.min(99, Math.round((processed / totalImages) * 100))
            );
            if (cust.photo.length > 150000) {
              const optimized = await optimizeBase64String(cust.photo, 0.52);
              if (optimized && optimized.length < cust.photo.length) {
                savedBytes += cust.photo.length - optimized.length;
                compressedCount++;
                return { ...cust, photo: optimized, lastModified: nowIso };
              }
            }
            return cust;
          })
        );

        setOptimizationProgress(100);

        await Promise.all([
          storage.saveOrders(updatedOrders),
          storage.saveNotes(updatedNotes),
          storage.saveInventory(updatedInventory),
          storage.saveExpenses(updatedExpenses),
          storage.saveCustomers(updatedCustomers),
        ]);

        useAppStore.setState({
          orders: updatedOrders,
          notes: updatedNotes,
          inventory: updatedInventory,
          expenses: updatedExpenses,
          customers: updatedCustomers,
        });

        storage.logActivity(
          "OPTIMIZE",
          `ضغط ${compressedCount} صورة وتوفير ${((savedBytes * 0.75) / (1024 * 1024)).toFixed(2)} MB`
        );

        setCleaningState(null);
        setOptimizationProgress(0);
        await refreshDeviceQuota();

        playSuccess(formData);
        hapticNotificationSuccess();

        showDialog({
          title: "تم التحسين بنجاح",
          message: `تم فحص جميع الصور المكتشفة (${totalImages}).\n\n- عدد الصور التي تم ضغطها: ${compressedCount} صورة.\n- المساحة الإجمالية التي تم توفيرها: ${(
            (savedBytes * 0.75) /
            (1024 * 1024)
          ).toFixed(2)} MB.\n- نسبة تقليل الحجم للصور المعالجة: ${
            originalBytes > 0
              ? Math.max(0, Math.round((savedBytes / originalBytes) * 100))
              : 0
          }%`,
          variant: "success",
        });
      },
    });
  };

  const handleOptimizeIndividualImage = async (item: LargeMediaItem) => {
    if (!item.canCompress) return;
    playClick(formData);
    hapticImpactLight();

    const optimized = await optimizeBase64String(item.data, 0.42);
    if (!optimized || optimized.length >= item.data.length) {
      showDialog({
        title: "الحجم مثالي بالفعل",
        message: "هذه الصورة مضغوطة بأفضل نسبة ممكنة دون التأثير على جودتها.",
        variant: "info",
      });
      return;
    }

    const diffKB = Math.round(((item.data.length - optimized.length) * 0.75) / 1024);
    const nowIso = new Date().toISOString();

    try {
      if (item.type === "order") {
        const updatedOrders = orders.map((o) => {
          if (o.id === item.id && o.images && item.imageIndex !== undefined) {
            const newImgs = [...o.images];
            newImgs[item.imageIndex] = optimized;
            return { ...o, images: newImgs, lastModified: nowIso };
          }
          return o;
        });
        await storage.saveOrders(updatedOrders);
        useAppStore.setState({ orders: updatedOrders });
      } else if (item.type === "note") {
        const updatedNotes = notes.map((n) => {
          if (n.id === item.id && n.images && item.imageIndex !== undefined) {
            const newImgs = [...n.images];
            newImgs[item.imageIndex] = optimized;
            return { ...n, images: newImgs, lastModified: nowIso };
          }
          return n;
        });
        await storage.saveNotes(updatedNotes);
        useAppStore.setState({ notes: updatedNotes });
      } else if (item.type === "inventory") {
        const updatedInventory = inventory.map((i) =>
          i.id === item.id ? { ...i, image: optimized, lastModified: nowIso } : i
        );
        await storage.saveInventory(updatedInventory);
        useAppStore.setState({ inventory: updatedInventory });
      } else if (item.type === "expense") {
        const updatedExpenses = expenses.map((e) =>
          e.id === item.id ? { ...e, receiptImage: optimized, lastModified: nowIso } : e
        );
        await storage.saveExpenses(updatedExpenses);
        useAppStore.setState({ expenses: updatedExpenses });
      } else if (item.type === "customer") {
        const updatedCustomers = customers.map((c) =>
          c.id === item.id ? { ...c, photo: optimized, lastModified: nowIso } : c
        );
        await storage.saveCustomers(updatedCustomers);
        useAppStore.setState({ customers: updatedCustomers });
      }

      await refreshDeviceQuota();
      playSuccess(formData);
      hapticNotificationSuccess();
      showDialog({
        title: "تم التحسين بنجاح",
        message: `تم ضغط الصورة وتوفير ${diffKB} KB بنجاح.`,
        variant: "success",
      });
    } catch {
      showDialog({
        title: "خطأ",
        message: "فشل ضغط الصورة الفردية.",
        variant: "danger",
      });
    }
  };

  const handleDeleteIndividualImage = async (item: LargeMediaItem) => {
    playCancel(formData);
    hapticImpactLight();

    showDialog({
      title: "حذف المرفق",
      message:
        item.type === "gallery"
          ? "سيتم نقل هذا العنصر من معرض الصور إلى سلة المحذوفات لتوفير المساحة. هل تريد المتابعة؟"
          : "هل أنت متأكد من رغبتك في حذف هذه الصورة المرفقة نهائياً؟ لا يمكن التراجع.",
      variant: "danger",
      onConfirm: async () => {
        const nowIso = new Date().toISOString();
        try {
          if (item.type === "order") {
            const updatedOrders = orders.map((o) => {
              if (o.id === item.id && o.images && item.imageIndex !== undefined) {
                const newImgs = o.images.filter((_, idx) => idx !== item.imageIndex);
                return { ...o, images: newImgs, lastModified: nowIso };
              }
              return o;
            });
            await storage.saveOrders(updatedOrders);
            useAppStore.setState({ orders: updatedOrders });
          } else if (item.type === "note") {
            const updatedNotes = notes.map((n) => {
              if (n.id === item.id && n.images && item.imageIndex !== undefined) {
                const newImgs = n.images.filter((_, idx) => idx !== item.imageIndex);
                return { ...n, images: newImgs, lastModified: nowIso };
              }
              return n;
            });
            await storage.saveNotes(updatedNotes);
            useAppStore.setState({ notes: updatedNotes });
          } else if (item.type === "inventory") {
            const updatedInventory = inventory.map((i) =>
              i.id === item.id ? { ...i, image: undefined, lastModified: nowIso } : i
            );
            await storage.saveInventory(updatedInventory);
            useAppStore.setState({ inventory: updatedInventory });
          } else if (item.type === "expense") {
            const updatedExpenses = expenses.map((e) =>
              e.id === item.id ? { ...e, receiptImage: undefined, lastModified: nowIso } : e
            );
            await storage.saveExpenses(updatedExpenses);
            useAppStore.setState({ expenses: updatedExpenses });
          } else if (item.type === "customer") {
            const updatedCustomers = customers.map((c) =>
              c.id === item.id ? { ...c, photo: undefined, lastModified: nowIso } : c
            );
            await storage.saveCustomers(updatedCustomers);
            useAppStore.setState({ customers: updatedCustomers });
          } else if (item.type === "gallery") {
            const updatedGallery = galleryItems.filter((g) => g.id !== item.id);
            await storage.saveGalleryItems(updatedGallery);
            useAppStore.setState({ galleryItems: updatedGallery });
          }

          await refreshDeviceQuota();
          playSuccess(formData);
          hapticNotificationSuccess();
          showDialog({
            title: "تم الحذف",
            message: "تمت إزالة المرفق لتوفير المساحة بنجاح.",
            variant: "success",
          });
        } catch {
          showDialog({
            title: "خطأ",
            message: "فشل حذف المرفق المختار.",
            variant: "danger",
          });
        }
      },
    });
  };

  const handleColdArchive = async () => {
    showDialog({
      title: `الأرشفة الباردة (${archiveThresholdMonths} شهراً)`,
      message: `سيتم نقل طلبات ومبيعات منتهية أقدم من ${archiveThresholdMonths} شهراً (${dynamicStorageCounts.totalCount} سجل) إلى ملف أرشيف خارجي وحذفه من قاعدة البيانات النشطة لتسريع الأداء. هل تود المتابعة؟`,
      variant: "info",
      confirmText: "بدء الأرشفة",
      onConfirm: async () => {
        setCleaningState("archiving");
        try {
          const threshold = calculateDateThreshold(archiveThresholdMonths);
          const result = await storage.archiveOldData(orders, sales, threshold);
          if (result.count > 0) {
            const archivedOrderIds = new Set(result.archivedOrders.map((ao) => ao.id));
            const archivedSalesIds = new Set(result.archivedSales.map((as) => as.id));
            const newOrders = orders.filter((o) => !archivedOrderIds.has(o.id));
            const newSales = sales.filter((s) => !archivedSalesIds.has(s.id));

            await Promise.all([
              storage.saveOrders(newOrders),
              storage.saveSales(newSales),
            ]);
            useAppStore.setState({ orders: newOrders, sales: newSales });
            storage.logActivity(
              "ARCHIVE",
              `أرشفة ${result.count} سجل قديم (عتبة ${archiveThresholdMonths} شهراً)`
            );
            await refreshDeviceQuota();
            playSuccess(formData);
            hapticNotificationSuccess();
            showDialog({
              title: "نجاح الأرشفة",
              message: `تمت أرشفة ${result.count} سجل وتنزيل ملف الأرشيف بنجاح، مما وفر قرابة ${dynamicStorageCounts.predictedMB} MB!`,
              variant: "success",
            });
          } else {
            showDialog({
              title: "لا توجد سجلات",
              message: "لا توجد بيانات تطابق عتبة التصفية الحالية للأرشفة.",
              variant: "info",
            });
          }
        } catch (e: any) {
          showDialog({
            title: "فشل الأرشفة",
            message: formatArabicError(e, "حدث خطأ أثناء أرشفة السجلات القديمة."),
            variant: "danger",
          });
        } finally {
          setCleaningState(null);
        }
      },
    });
  };

  const startRealHealthCheck = async () => {
    if (isCheckingHealth) return;
    setIsCheckingHealth(true);
    setDiscoveredIssues([]);
    playClick(formData);
    hapticImpactLight();

    try {
      await new Promise((r) => setTimeout(r, 200));

      const activeOrders = orders.filter((o) => !o.isDeleted);
      const activeSales = sales.filter((s) => !s.isDeleted);
      const activeCustomers = customers.filter((c) => !c.isDeleted);
      const activeNotifications = notifications.filter((n) => !n.isDeleted);
      const activeInventory = inventory.filter((i) => !i.isDeleted);
      const activeNotes = notes.filter((n) => !n.isDeleted);
      const activeExpenses = expenses.filter((e) => !e.isDeleted);
      const activeEmployees = employees.filter((e) => !e.isDeleted);
      const activeGallery = galleryItems.filter((g) => !g.isDeleted);

      const issues: HealthIssue[] = [];
      const validStatuses = new Set(Object.values(OrderStatus));

      // 1. Order prices, customer names & invalid statuses
      const suspiciousOrders = activeOrders.filter(
        (o) =>
          !o.customerName?.trim() ||
          isNaN(Number(o.price)) ||
          Number(o.price) < 0 ||
          !validStatuses.has(o.status)
      );
      if (suspiciousOrders.length > 0) {
        issues.push({
          id: "order-price",
          title: "طلبات ببيانات ناقصة أو أسعار/حالات غير صالحة",
          desc: `وجدنا ${suspiciousOrders.length} طلبات بدون اسم عميل أو بأسعار سالبة أو بحالة غير معروفة.`,
          severity: "medium",
          category: "orders",
          autoFixable: true,
        });
      }

      // 2. Unlinked customers from orders & sales (normalized phone matching)
      const knownPhones = new Set(
        activeCustomers.map((c) => normalizePhoneKey(c.phone)).filter(Boolean)
      );
      const missingPhones = new Set<string>();
      activeOrders.forEach((o) => {
        const key = normalizePhoneKey(o.phone);
        if (key && !knownPhones.has(key)) missingPhones.add(key);
      });
      activeSales.forEach((s) => {
        const key = normalizePhoneKey(s.customerPhone);
        if (key && !knownPhones.has(key)) missingPhones.add(key);
      });
      if (missingPhones.size > 0) {
        issues.push({
          id: "missing-customers",
          title: "عملاء غير مسجلين بدليل العملاء",
          desc: `هناك ${missingPhones.size} أرقام هواتف في الطلبات أو الفواتير ليس لها بطاقة عميل مستقلة.`,
          severity: "low",
          category: "customers",
          autoFixable: true,
        });
      }

      // 3. Old accumulated notifications (> 30 days)
      const oldNotifications = activeNotifications.filter((n) => {
        const createdMs = new Date(n.createdAt).getTime();
        if (isNaN(createdMs)) return false;
        return (Date.now() - createdMs) / (1000 * 60 * 60 * 24) > 30;
      });
      if (oldNotifications.length > 50) {
        issues.push({
          id: "notifications-cleanup",
          title: "تراكم إشعارات قديمة",
          desc: `هناك ${oldNotifications.length} إشعاراً مر عليها أكثر من شهر.`,
          severity: "low",
          category: "notifications",
          autoFixable: true,
        });
      }

      // 4. Corrupt / incomplete image strings across all media tables
      let orphanImagesCount = 0;
      activeOrders.forEach((o) =>
        o.images?.forEach((img) => {
          if (img && img.length < 100) orphanImagesCount++;
        })
      );
      activeNotes.forEach((n) =>
        n.images?.forEach((img) => {
          if (img && img.length < 100) orphanImagesCount++;
        })
      );
      activeInventory.forEach((i) => {
        if (i.image && i.image.length < 100) orphanImagesCount++;
      });
      activeExpenses.forEach((e) => {
        if (e.receiptImage && e.receiptImage.length < 100) orphanImagesCount++;
      });
      activeCustomers.forEach((c) => {
        if (c.photo && c.photo.length < 100) orphanImagesCount++;
      });
      if (orphanImagesCount > 0) {
        issues.push({
          id: "corrupt-images",
          title: "مرفقات صور تالفة أو غير مكتملة",
          desc: `تم اكتشاف ${orphanImagesCount} صور تالفة بحجم غير صالح عبر الأقسام.`,
          severity: "medium",
          category: "images",
          autoFixable: true,
        });
      }

      // 5. Out-of-stock notices (informational)
      const inventoryIssues: HealthIssue[] = [];
      activeInventory.forEach((item) => {
        if (!item.isDisabled && !item.isService) {
          const availCount = item.instances.filter(
            (inst) => inst.status === "available"
          ).length;
          if (availCount === 0) {
            inventoryIssues.push({
              id: `inv-empty-${item.id}`,
              title: `نفاد كمية صنف: ${item.name}`,
              desc: "الصنف مسجل في المخزن ولكن الوحدات المتوفرة تساوي صفر.",
              severity: "low",
              category: "inventory",
              autoFixable: false,
            });
          }
        }
      });

      const allDiscovered = [...issues, ...inventoryIssues];
      const fixableCount = allDiscovered.filter((i) => i.autoFixable !== false).length;
      const noticesCount = allDiscovered.filter((i) => i.autoFixable === false).length;

      setDiscoveredIssues(allDiscovered);
      setHasRunHealthCheck(true);
      setHealthSummary({
        checkedAt: new Date().toLocaleTimeString("ar-EG", {
          hour: "2-digit",
          minute: "2-digit",
        }),
        recordsScanned:
          activeOrders.length +
          activeSales.length +
          activeCustomers.length +
          activeInventory.length +
          activeNotes.length +
          activeExpenses.length +
          activeEmployees.length +
          activeNotifications.length +
          activeGallery.length,
        fixableCount,
        noticesCount,
      });

      playSuccess(formData);
      hapticNotificationSuccess();
    } finally {
      setIsCheckingHealth(false);
    }
  };

  const handleFixAllDiscoveredIssues = async () => {
    setCleaningState("fixing-health");
    playConfirm(formData);
    hapticImpactMedium();

    let fixedCount = 0;
    const nowIso = new Date().toISOString();
    const validStatuses = new Set(Object.values(OrderStatus));

    try {
      let currentOrders = [...orders];
      let ordersModified = false;

      // 1. Missing customers fix (from orders + sales, normalized phone keys)
      if (discoveredIssues.some((i) => i.id === "missing-customers")) {
        const knownPhones = new Set(
          customers
            .filter((c) => !c.isDeleted)
            .map((c) => normalizePhoneKey(c.phone))
            .filter(Boolean)
        );
        const missingList: Customer[] = [];
        const addedPhones = new Set<string>();

        currentOrders.forEach((o) => {
          const key = normalizePhoneKey(o.phone);
          if (!o.isDeleted && key && !knownPhones.has(key) && !addedPhones.has(key)) {
            addedPhones.add(key);
            missingList.push({
              id: `cust_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
              name: o.customerName?.trim() || "عميل غير معروف",
              phone: o.phone.trim(),
              notes: "تم إنشاؤه تلقائياً بواسطة فاحص قواعد البيانات.",
              createdAt: nowIso,
              isDeleted: false,
              lastModified: nowIso,
            });
          }
        });

        sales.forEach((s) => {
          const key = normalizePhoneKey(s.customerPhone);
          if (!s.isDeleted && key && !knownPhones.has(key) && !addedPhones.has(key)) {
            addedPhones.add(key);
            missingList.push({
              id: `cust_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
              name: s.customerName?.trim() || "عميل مبيعات",
              phone: s.customerPhone!.trim(),
              notes: "تم إنشاؤه تلقائياً بواسطة فاحص قواعد البيانات من فواتير المبيعات.",
              createdAt: nowIso,
              isDeleted: false,
              lastModified: nowIso,
            });
          }
        });

        if (missingList.length > 0) {
          const newCustomersList = [...customers, ...missingList];
          await storage.saveCustomers(newCustomersList);
          useAppStore.setState({ customers: newCustomersList });
          fixedCount += missingList.length;
        }
      }

      // 2. Old notifications cleanup
      if (discoveredIssues.some((i) => i.id === "notifications-cleanup")) {
        const cutoffMs = Date.now() - 30 * 24 * 60 * 60 * 1000;
        const recentNotifications = notifications
          .filter((n) => {
            if (n.isDeleted) return false;
            const createdMs = new Date(n.createdAt).getTime();
            return !isNaN(createdMs) && createdMs >= cutoffMs;
          })
          .sort(
            (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
          );
        const keptNotifications =
          recentNotifications.length > 0
            ? recentNotifications
            : [...notifications]
                .filter((n) => !n.isDeleted)
                .sort(
                  (a, b) =>
                    new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
                )
                .slice(0, 30);
        await storage.saveNotifications(keptNotifications);
        useAppStore.setState({ notifications: keptNotifications });
        fixedCount++;
      }

      // 3. Corrupt images cleanup across orders, notes, inventory, expenses, customers
      if (discoveredIssues.some((i) => i.id === "corrupt-images")) {
        currentOrders = currentOrders.map((o) => {
          if (!o.isDeleted && o.images) {
            const validImgs = o.images.filter((img) => img && img.length >= 100);
            if (validImgs.length !== o.images.length) {
              ordersModified = true;
              return { ...o, images: validImgs, lastModified: nowIso };
            }
          }
          return o;
        });

        let notesModified = false;
        const cleanedNotes = notes.map((n) => {
          if (!n.isDeleted && n.images) {
            const validImgs = n.images.filter((img) => img && img.length >= 100);
            if (validImgs.length !== n.images.length) {
              notesModified = true;
              return { ...n, images: validImgs, lastModified: nowIso };
            }
          }
          return n;
        });
        if (notesModified) {
          await storage.saveNotes(cleanedNotes);
          useAppStore.setState({ notes: cleanedNotes });
        }

        let invModified = false;
        const cleanedInv = inventory.map((i) => {
          if (!i.isDeleted && i.image && i.image.length < 100) {
            invModified = true;
            return { ...i, image: undefined, lastModified: nowIso };
          }
          return i;
        });
        if (invModified) {
          await storage.saveInventory(cleanedInv);
          useAppStore.setState({ inventory: cleanedInv });
        }

        let expModified = false;
        const cleanedExp = expenses.map((e) => {
          if (!e.isDeleted && e.receiptImage && e.receiptImage.length < 100) {
            expModified = true;
            return { ...e, receiptImage: undefined, lastModified: nowIso };
          }
          return e;
        });
        if (expModified) {
          await storage.saveExpenses(cleanedExp);
          useAppStore.setState({ expenses: cleanedExp });
        }

        let custModified = false;
        const cleanedCust = customers.map((c) => {
          if (!c.isDeleted && c.photo && c.photo.length < 100) {
            custModified = true;
            return { ...c, photo: undefined, lastModified: nowIso };
          }
          return c;
        });
        if (custModified) {
          await storage.saveCustomers(cleanedCust);
          useAppStore.setState({ customers: cleanedCust });
        }

        fixedCount++;
      }

      // 4. Broken order prices / missing names / invalid statuses
      if (discoveredIssues.some((i) => i.id === "order-price")) {
        currentOrders = currentOrders.map((o) => {
          if (o.isDeleted) return o;
          const numericPrice = Number(o.price);
          const hasInvalidPrice = isNaN(numericPrice) || numericPrice < 0;
          const hasMissingName = !o.customerName?.trim();
          const hasInvalidStatus = !validStatuses.has(o.status);
          if (hasInvalidPrice || hasMissingName || hasInvalidStatus) {
            ordersModified = true;
            return {
              ...o,
              customerName: hasMissingName ? "عميل بدون اسم" : o.customerName,
              price: isNaN(numericPrice)
                ? "0"
                : numericPrice < 0
                ? Math.abs(numericPrice).toString()
                : o.price,
              status: hasInvalidStatus ? OrderStatus.PENDING : o.status,
              lastModified: nowIso,
            };
          }
          return o;
        });
        fixedCount++;
      }

      if (ordersModified) {
        await storage.saveOrders(currentOrders);
        useAppStore.setState({ orders: currentOrders });
      }

      storage.logActivity(
        "MAINTENANCE",
        `تنظيف وإصلاح قاعدة البيانات ومعالجة ${fixedCount} مشكلة اتساق.`
      );
      await refreshDeviceQuota();

      const remainingNotices = discoveredIssues.filter((i) => i.autoFixable === false);
      setDiscoveredIssues(remainingNotices);
      setHealthSummary((prev) =>
        prev
          ? {
              ...prev,
              fixableCount: 0,
              noticesCount: remainingNotices.length,
            }
          : prev
      );

      playSuccess(formData);
      hapticNotificationSuccess();
      showDialog({
        title: "تم الإصلاح بنجاح",
        message:
          remainingNotices.length > 0
            ? `تم إصلاح جميع مشاكل قاعدة البيانات التلقائية بنجاح. تبقى ${remainingNotices.length} تنبيه مخزون للأصناف التي نفدت كميتها.`
            : "تم إصلاح جميع المشاكل وتحسين البيانات المحددة بنجاح.",
        variant: "success",
      });
    } catch (err: any) {
      showDialog({
        title: "تعذر إكمال الإصلاح",
        message: formatArabicError(err, "حدث خطأ أثناء محاولة إصلاح المشاكل."),
        variant: "danger",
      });
    } finally {
      setCleaningState(null);
    }
  };

  const createCleanupAction = (
    type: "orders" | "sales" | "images",
    months: number,
    count: number
  ) => {
    const action = async () => {
      setCleaningState(`${type}-${months}`);
      const nowIso = new Date().toISOString();
      try {
        const threshold = calculateDateThreshold(months);
        if (type === "orders") {
          const keptOrders = orders.filter((o) => {
            if (o.isDeleted) return true;
            const d = new Date(o.receivedDate);
            const isDone =
              o.status === OrderStatus.COMPLETED || o.status === OrderStatus.DELIVERED;
            return !isDone || isNaN(d.getTime()) || d >= threshold;
          });
          await storage.saveOrders(keptOrders);
          useAppStore.setState({ orders: keptOrders });
        } else if (type === "sales") {
          const keptSales = sales.filter((s) => {
            if (s.isDeleted) return true;
            const d = new Date(s.date);
            return isNaN(d.getTime()) || d >= threshold;
          });
          await storage.saveSales(keptSales);
          useAppStore.setState({ sales: keptSales });
        } else if (type === "images") {
          const updatedOrders = orders.map((o) => {
            if (
              !o.isDeleted &&
              o.status === OrderStatus.DELIVERED &&
              o.images?.length &&
              !isNaN(new Date(o.receivedDate).getTime()) &&
              new Date(o.receivedDate) < threshold
            ) {
              return { ...o, images: [], lastModified: nowIso };
            }
            return o;
          });
          await storage.saveOrders(updatedOrders);
          useAppStore.setState({ orders: updatedOrders });
        }

        storage.logActivity(
          "DELETE",
          `تنظيف ${count} عنصر من ${type} أقدم من ${months} شهر`
        );
        await refreshDeviceQuota();
        playSuccess(formData);
        hapticNotificationSuccess();
        showDialog({
          title: "نجاح",
          message: `تم حذف ${count} عنصر بنجاح وتحديث المساحة.`,
          variant: "success",
        });
      } catch {
        showDialog({
          title: "خطأ",
          message: "حدث خطأ أثناء عملية التنظيف.",
          variant: "danger",
        });
      } finally {
        setCleaningState(null);
      }
    };

    showDialog({
      title: `حذف ${count} عنصر`,
      message: "هل أنت متأكد؟ لا يمكن التراجع عن هذا الإجراء.",
      variant: "danger",
      onConfirm: action,
    });
  };

  const handleExport = async (
    type:
      | "orders"
      | "sales"
      | "inventory"
      | "customers"
      | "expenses"
      | "employees"
      | "notes"
  ) => {
    if (!hasData) {
      showDialog({
        title: "فارغ",
        message: "لا توجد بيانات للتصدير.",
        variant: "info",
      });
      return;
    }
    try {
      playClick(formData);
      let exported = false;
      if (type === "orders") exported = await exportService.exportOrdersToCSV(orders);
      else if (type === "sales") exported = await exportService.exportSalesToCSV(sales);
      else if (type === "inventory")
        exported = await exportService.exportInventoryToCSV(inventory);
      else if (type === "customers")
        exported = await exportService.exportCustomersToCSV(customers, orders);
      else if (type === "expenses")
        exported = await exportService.exportExpensesToCSV(expenses);
      else if (type === "employees")
        exported = await exportService.exportEmployeesToCSV(employees);
      else if (type === "notes") exported = await exportService.exportNotesToCSV(notes);

      if (exported) {
        storage.logActivity("EXPORT", `تصدير جدول ${type} بصيغة CSV`);
        playSuccess(formData);
        hapticNotificationSuccess();
      }
    } catch (e) {
      playError(formData);
      showDialog({
        title: "فشل التصدير",
        message: formatArabicError(e, "حدث خطأ أثناء تصدير ملف CSV."),
        variant: "danger",
      });
    }
  };

  const handleLocalBackupExport = async () => {
    if (isExportingLocalBackup) return;
    if (!hasData) {
      showDialog({
        title: "لا توجد بيانات",
        message: "لا توجد بيانات محلية لتصديرها حالياً.",
        variant: "info",
      });
      return;
    }
    setIsExportingLocalBackup(true);
    playClick(formData);
    try {
      const exported = await storage.exportData(
        orders,
        notes,
        employees,
        inventory,
        expenses,
        sales,
        customers,
        notifications,
        heldOrders,
        formData,
        galleryItems
      );
      if (exported) {
        storage.logActivity("BACKUP", "تصدير نسخة احتياطية محلية كاملة");
        playSuccess(formData);
        hapticNotificationSuccess();
      }
    } catch (e: any) {
      playError(formData);
      showDialog({
        title: "فشل التصدير",
        message: formatArabicError(e, "تعذر تصدير النسخة الاحتياطية الكاملة."),
        variant: "danger",
      });
    } finally {
      setIsExportingLocalBackup(false);
    }
  };

  const handleLocalBackupImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setIsImportingLocalBackup(true);
    playClick(formData);
    try {
      const parsed = await storage.importData(file);

      const hasOrders = parsed.orders.length > 0;
      const hasNotes = parsed.notes.length > 0;
      const hasEmployees = parsed.employees.length > 0;
      const hasInventory = parsed.inventory.length > 0;
      const hasExpenses = parsed.expenses.length > 0;
      const hasSales = parsed.sales.length > 0;
      const hasCustomers = parsed.customers.length > 0;
      const hasGallery = parsed.galleryItems.length > 0;

      const nonZeroCollections = [
        hasOrders,
        hasNotes,
        hasEmployees,
        hasInventory,
        hasExpenses,
        hasSales,
        hasCustomers,
        hasGallery,
      ].filter(Boolean).length;

      const sourceLabel =
        parsed.summary?.source === "encrypted"
          ? "ملف مشفر"
          : parsed.summary?.source === "csv"
          ? "ملف CSV"
          : "ملف JSON";

      if (nonZeroCollections === 0) {
        if (parsed.settings) {
          showDialog({
            title: "استيراد الإعدادات فقط",
            message: `تم فحص الملف "${file.name}" (${sourceLabel}). يحتوي الملف على إعدادات النظام فقط دون سجلات بيانات.\n\nهل ترغب في تطبيق الإعدادات المستوردة؟`,
            variant: "info",
            confirmText: "تطبيق الإعدادات",
            cancelText: "إلغاء",
            showCancel: true,
            onConfirm: async () => {
              const updatedSettings = { ...formData, ...parsed.settings };
              storage.saveSettings(updatedSettings);
              setFormData(updatedSettings);
              useAppStore.setState({ settings: updatedSettings });
              storage.logActivity("IMPORT", `استعادة الإعدادات من ملف: ${file.name}`);
              playSuccess(updatedSettings);
              hapticNotificationSuccess();
              showDialog({
                title: "تم تحديث الإعدادات",
                message:
                  "تم تطبيق الإعدادات من الملف بنجاح دون المساس بسجلات البيانات.",
                variant: "success",
              });
            },
          });
        } else {
          showDialog({
            title: "ملف بدون سجلات",
            message: `الملف "${file.name}" لا يحتوي على أي سجلات قابلة للاستيراد.`,
            variant: "info",
          });
        }
        return;
      }

      const isSingleCollection = nonZeroCollections === 1;
      const typeLabel =
        parsed.summary?.detectedType ||
        (isSingleCollection ? "مجموعة بيانات فردية" : "نسخة احتياطية كاملة");

      const parts: string[] = [];
      if (hasOrders) parts.push(`• الطلبات: ${parsed.orders.length}`);
      if (hasSales) parts.push(`• المبيعات: ${parsed.sales.length}`);
      if (hasInventory) parts.push(`• المخزون والأصناف: ${parsed.inventory.length}`);
      if (hasCustomers) parts.push(`• العملاء: ${parsed.customers.length}`);
      if (hasExpenses) parts.push(`• المصروفات: ${parsed.expenses.length}`);
      if (hasEmployees) parts.push(`• الموظفين: ${parsed.employees.length}`);
      if (hasNotes) parts.push(`• الملاحظات: ${parsed.notes.length}`);
      if (hasGallery) parts.push(`• معرض الصور: ${parsed.galleryItems.length}`);
      if (parsed.settings) parts.push("• يتضمن إعدادات التطبيق");

      const summaryText = parts.join("\n");

      if (isSingleCollection) {
        showDialog({
          title: `استيراد: ${typeLabel}`,
          message: `تم فحص الملف "${file.name}" بنجاح (${sourceLabel}).\n\n${summaryText}\n\nكيف ترغب في إضافة هذه البيانات لقاعدة البيانات الحالية؟`,
          variant: "info",
          confirmText: "دمج مع البيانات الحالية (الموصى به)",
          neutralText: "استبدال هذا القسم فقط",
          showCancel: true,
          cancelText: "إلغاء",
          onConfirm: async () => {
            await mergeAndRestore(parsed, file.name);
            await refreshDeviceQuota();
          },
          onNeutral: async () => {
            if (hasOrders) await storage.saveOrders(parsed.orders);
            if (hasNotes) await storage.saveNotes(parsed.notes);
            if (hasEmployees) await storage.saveEmployees(parsed.employees);
            if (hasInventory) await storage.saveInventory(parsed.inventory);
            if (hasExpenses) await storage.saveExpenses(parsed.expenses);
            if (hasSales) await storage.saveSales(parsed.sales);
            if (hasCustomers) await storage.saveCustomers(parsed.customers);
            if (hasGallery) await storage.saveGalleryItems(parsed.galleryItems);

            await loadAllData(true);
            await refreshDeviceQuota();
            storage.logActivity("IMPORT", `استبدال ${typeLabel} من ملف ${file.name}`);
            playSuccess(formData);
            hapticNotificationSuccess();
            showDialog({
              title: "تم الاستبدال بنجاح",
              message: `تم تحديث قسم ${typeLabel} بالكامل من الملف مع الحفاظ على باقي الأقسام.`,
              variant: "success",
            });
          },
        });
      } else {
        showDialog({
          title: "استيراد نسخة احتياطية محلية",
          message: `تم فحص الملف "${file.name}" بنجاح (${sourceLabel}).\n\n${summaryText}\n\nكيف ترغب في استيراد وتطبيق النسخة الاحتياطية؟`,
          variant: "info",
          confirmText: "دمج ذكي (الموصى به)",
          neutralText: "استبدال بالكامل لكافة الأقسام",
          showCancel: true,
          cancelText: "إلغاء",
          onConfirm: async () => {
            await mergeAndRestore(parsed, file.name);
            await refreshDeviceQuota();
          },
          onNeutral: async () => {
            await overwriteLocalData(parsed);
            await refreshDeviceQuota();
          },
        });
      }
    } catch (err: any) {
      playError(formData);
      showDialog({
        title: "فشل قراءة الملف",
        message: formatArabicError(
          err,
          "الملف غير صالح أو تعذر فك تشفيره. تأكد من اختيار ملف JSON أو CSV أو ملف مشفر صالح."
        ),
        variant: "danger",
      });
    } finally {
      setIsImportingLocalBackup(false);
    }
  };

  return (
    <div className="space-y-6 animate-fade-in max-w-3xl mx-auto pb-10">
      {/* 1. Storage Usage Overview, Real Device Quota & CacheStorage */}
      <div className="bg-white dark:bg-slate-800 p-5 rounded-3xl border border-slate-200 dark:border-slate-700 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100 dark:border-slate-700">
          <div className="flex items-center gap-2.5">
            <HardDrive
              size={20}
              className="text-amber-600 dark:text-amber-500 shrink-0"
            />
            <div>
              <h3 className="font-bold text-slate-800 dark:text-white text-sm">
                تحليل التخزين واستهلاك الذاكرة
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                توزيع بيانات قاعدة البيانات والمرفقات والذاكرة المؤقتة على هذا الجهاز
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {deviceQuota && (
              <div className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                <span>الجهاز:</span>
                <span className="font-bold text-slate-700 dark:text-slate-200 font-mono">
                  {deviceQuota.usageMB} MB / {deviceQuota.quotaMB}
                </span>
              </div>
            )}
            <button
              type="button"
              onClick={() => void refreshDeviceQuota()}
              disabled={isRefreshingQuota}
              className="p-1.5 rounded-lg bg-slate-100 dark:bg-slate-900/60 text-slate-500 hover:text-amber-600 dark:hover:text-amber-400 transition disabled:opacity-50"
              title="تحديث قياس المساحة"
            >
              <RefreshCw
                size={14}
                className={isRefreshingQuota ? "animate-spin" : ""}
              />
            </button>
          </div>
        </div>

        <div className="flex flex-col md:flex-row items-center gap-7">
          <div className="relative w-36 h-36 shrink-0">
            <div
              className="w-full h-full rounded-full"
              style={{
                background: `conic-gradient(
                  #f59e0b 0% ${localStorageStats.percentages.images}%,
                  #0ea5e9 ${localStorageStats.percentages.images}% ${
                    localStorageStats.percentages.images +
                    localStorageStats.percentages.data
                  }%,
                  #e2e8f0 ${
                    localStorageStats.percentages.images +
                    localStorageStats.percentages.data
                  }% 100%
                )`,
              }}
            />
            <div className="absolute inset-4 bg-white dark:bg-slate-800 rounded-full flex flex-col items-center justify-center border border-slate-100 dark:border-slate-700">
              <div className="text-xl font-black text-slate-800 dark:text-white tabular-nums font-mono">
                {localStorageStats.totalMB}
              </div>
              <span className="text-[11px] text-slate-500 font-bold">
                MB قاعدة البيانات
              </span>
            </div>
          </div>

          <div className="flex-1 w-full space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="bg-slate-50 dark:bg-slate-900/60 p-3.5 rounded-2xl border border-slate-200/80 dark:border-slate-700/80 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-sky-500 shrink-0" />
                  <div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 font-bold">
                      السجلات والنصوص الصافية
                    </div>
                    <div className="text-base font-black text-slate-800 dark:text-white font-mono tabular-nums">
                      {localStorageStats.textMB} MB
                    </div>
                  </div>
                </div>
                <Database size={18} className="text-sky-500 shrink-0" />
              </div>

              <div className="bg-slate-50 dark:bg-slate-900/60 p-3.5 rounded-2xl border border-slate-200/80 dark:border-slate-700/80 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-amber-500 shrink-0" />
                  <div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 font-bold">
                      الصور والوسائط ({localStorageStats.breakdown.images.count})
                    </div>
                    <div className="text-base font-black text-slate-800 dark:text-white font-mono tabular-nums">
                      {localStorageStats.breakdown.images.size}
                    </div>
                  </div>
                </div>
                <FileImage size={18} className="text-amber-500 shrink-0" />
              </div>
            </div>

            {/* Browser / AI Cutout Cache & Trash Quick Actions */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {cacheStats && (
                <div className="flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-900/50 border border-slate-200/80 dark:border-slate-800 text-xs">
                  <div className="min-w-0">
                    <div className="font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                      <Sparkles size={13} className="text-amber-500 shrink-0" />
                      <span>الكاش ونموذج الذكاء</span>
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums truncate">
                      {cacheStats.totalMB} MB · {cacheStats.entriesCount} ملف
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleClearCaches("all")}
                    disabled={cacheStats.entriesCount === 0 || !!cleaningState}
                    className="px-2.5 py-1.5 rounded-lg bg-slate-200/80 hover:bg-amber-500 hover:text-slate-950 dark:bg-slate-800 dark:hover:bg-amber-500 text-slate-700 dark:text-slate-200 font-bold text-[11px] transition shrink-0 disabled:opacity-40"
                  >
                    {cleaningState === "clearing-cache" ? "..." : "تنظيف"}
                  </button>
                </div>
              )}

              <div className="flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-900/50 border border-slate-200/80 dark:border-slate-800 text-xs">
                <div className="min-w-0">
                  <div className="font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                    <Trash2 size={13} className="text-rose-500 shrink-0" />
                    <span>سلة المحذوفات</span>
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums truncate">
                    {localStorageStats.softDeletedCount} سجل ·{" "}
                    {(localStorageStats.softDeletedBytes / (1024 * 1024)).toFixed(2)} MB
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handlePurgeSoftDeleted}
                  disabled={localStorageStats.softDeletedCount === 0 || !!cleaningState}
                  className="px-2.5 py-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500 text-rose-600 hover:text-white dark:text-rose-400 font-bold text-[11px] transition shrink-0 disabled:opacity-40"
                >
                  {cleaningState === "purging-trash" ? "..." : "إفراغ"}
                </button>
              </div>
            </div>

            {deviceQuota && deviceQuota.persisted !== null && (
              <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-900/50 border border-slate-200/80 dark:border-slate-800 text-xs">
                <div className="flex items-center gap-2 text-slate-600 dark:text-slate-300">
                  <ShieldCheck
                    size={15}
                    className={
                      deviceQuota.persisted
                        ? "text-emerald-600 dark:text-emerald-400 shrink-0"
                        : "text-amber-600 dark:text-amber-400 shrink-0"
                    }
                  />
                  <span className="font-bold">
                    {deviceQuota.persisted
                      ? "التخزين محمي ضد المسح التلقائي (Persistent)"
                      : "التخزين المحلي غير مقفل ضد المسح التلقائي"}
                  </span>
                </div>
                {!deviceQuota.persisted && (
                  <button
                    type="button"
                    onClick={handleRequestPersistentStorage}
                    disabled={isRequestingPersist}
                    className="px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-600 text-slate-950 font-bold text-[11px] transition whitespace-nowrap shrink-0 disabled:opacity-60"
                  >
                    {isRequestingPersist ? "جاري التفعيل..." : "تفعيل الحماية الدائمة"}
                  </button>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Structured Collections Breakdown */}
        <div className="pt-2 border-t border-slate-100 dark:border-slate-700/80">
          <div className="text-xs font-bold text-slate-600 dark:text-slate-300 mb-3">
            تفاصيل الوحدات المخزنة ({Object.keys(localStorageStats.breakdown).length} وحدة)
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
            {[
              { id: "orders", label: "الطلبات", stats: localStorageStats.breakdown.orders },
              { id: "sales", label: "المبيعات", stats: localStorageStats.breakdown.sales },
              { id: "inventory", label: "المستودع", stats: localStorageStats.breakdown.inventory },
              { id: "customers", label: "العملاء", stats: localStorageStats.breakdown.customers },
              { id: "notes", label: "الملاحظات", stats: localStorageStats.breakdown.notes },
              { id: "expenses", label: "النفقات", stats: localStorageStats.breakdown.expenses },
              { id: "employees", label: "الموظفون", stats: localStorageStats.breakdown.employees },
              {
                id: "notifications",
                label: "الإشعارات",
                stats: localStorageStats.breakdown.notifications,
              },
              {
                id: "heldOrders",
                label: "الطلبات المعلقة",
                stats: localStorageStats.breakdown.heldOrders,
              },
              {
                id: "galleryItems",
                label: "معرض الصور",
                stats: localStorageStats.breakdown.galleryItems,
              },
              { id: "images", label: "ملفات الصور", stats: localStorageStats.breakdown.images },
              { id: "settings", label: "الإعدادات", stats: localStorageStats.breakdown.settings },
            ].map((item) => (
              <div
                key={item.id}
                className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-900/50 border border-slate-200/70 dark:border-slate-700/70 text-xs"
              >
                <div className="min-w-0">
                  <div className="font-bold text-slate-700 dark:text-slate-200 truncate">
                    {item.label}
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                    {item.stats.count} سجل · {item.stats.size}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => handleClearCollection(item.id, item.label)}
                  disabled={(item.stats.count === 0 && item.id !== "settings") || !!cleaningState}
                  className="p-2 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 dark:hover:text-rose-400 transition disabled:opacity-30 disabled:pointer-events-none shrink-0"
                  title={`تفريغ وحدة ${item.label}`}
                >
                  <Trash2 size={14} />
                </button>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* 2. Database Health Check & Auto-Fix */}
      <div className="bg-white dark:bg-slate-800 p-5 rounded-3xl border border-slate-200 dark:border-slate-700 space-y-4">
        <div className="flex flex-wrap justify-between items-center gap-3 pb-3 border-b border-slate-100 dark:border-slate-700">
          <div className="flex items-center gap-2.5">
            <ShieldCheck
              size={20}
              className="text-amber-600 dark:text-amber-500 shrink-0"
            />
            <div>
              <h3 className="font-bold text-slate-800 dark:text-white text-sm">
                فحص سلامة قواعد البيانات والاتساق
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                فحص الطلبات والفواتير والعملاء والمخزون والصور التالفة عبر كافة الجداول
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={startRealHealthCheck}
            disabled={isCheckingHealth}
            className="px-4 py-2 bg-amber-500 hover:bg-amber-600 text-slate-950 rounded-xl text-xs font-bold flex items-center gap-1.5 transition whitespace-nowrap shrink-0 disabled:opacity-60"
          >
            {isCheckingHealth ? (
              <Loader2 size={14} className="animate-spin" />
            ) : (
              <RefreshCw size={14} />
            )}
            <span>{isCheckingHealth ? "جاري الفحص..." : "فحص قاعدة البيانات"}</span>
          </button>
        </div>

        {hasRunHealthCheck && healthSummary && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-900/50 px-3.5 py-2.5 rounded-xl border border-slate-200/80 dark:border-slate-800">
              <span className="font-bold tabular-nums">
                تم فحص {healthSummary.recordsScanned} سجل الساعة {healthSummary.checkedAt}
              </span>
              <span
                className={`font-bold ${
                  discoveredIssues.length === 0
                    ? "text-emerald-600 dark:text-emerald-400"
                    : "text-amber-600 dark:text-amber-400"
                }`}
              >
                {discoveredIssues.length === 0
                  ? "قاعدة البيانات سليمة تماماً"
                  : `تم رصد ${discoveredIssues.length} ملاحظة`}
              </span>
            </div>

            {discoveredIssues.length > 0 ? (
              <div className="space-y-2.5">
                {discoveredIssues.map((issue) => (
                  <div
                    key={issue.id}
                    className="text-xs text-slate-700 dark:text-slate-300 flex justify-between items-center gap-3 bg-slate-50 dark:bg-slate-900/40 p-3 rounded-xl border border-slate-200/80 dark:border-slate-700/80"
                  >
                    <div className="text-right flex-1 min-w-0">
                      <div className="font-bold text-slate-800 dark:text-white">
                        {issue.title}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                        {issue.desc}
                      </div>
                    </div>
                    <span
                      className={`text-[11px] font-bold shrink-0 ${
                        issue.autoFixable === false
                          ? "text-slate-500 dark:text-slate-400"
                          : issue.severity === "high"
                          ? "text-rose-600 dark:text-rose-400"
                          : "text-amber-600 dark:text-amber-400"
                      }`}
                    >
                      {issue.autoFixable === false
                        ? "تنبيه مخزون"
                        : issue.severity === "high"
                        ? "أولوية عالية"
                        : issue.severity === "medium"
                        ? "متوسط"
                        : "بسيط"}
                    </span>
                  </div>
                ))}

                {discoveredIssues.some((i) => i.autoFixable !== false) && (
                  <button
                    type="button"
                    onClick={handleFixAllDiscoveredIssues}
                    disabled={cleaningState === "fixing-health"}
                    className="w-full py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-bold text-xs transition flex items-center justify-center gap-2 disabled:opacity-60"
                  >
                    {cleaningState === "fixing-health" ? (
                      <Loader2 size={14} className="animate-spin" />
                    ) : (
                      <Check size={14} />
                    )}
                    <span>إصلاح المشاكل القابلة للمعالجة تلقائياً</span>
                  </button>
                )}
              </div>
            ) : (
              <div className="bg-emerald-50/70 dark:bg-emerald-950/20 p-4 rounded-2xl border border-emerald-200 dark:border-emerald-800/60 flex items-center gap-3">
                <CheckCircle2
                  size={24}
                  className="text-emerald-600 dark:text-emerald-400 shrink-0"
                />
                <div>
                  <div className="font-bold text-emerald-800 dark:text-emerald-300 text-xs">
                    جميع السجلات متطابقة وسليمة 100%
                  </div>
                  <div className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5">
                    لا توجد طلبات بأسعار معطوبة أو مرفقات صور تالفة أو عملاء غير مربوطين.
                  </div>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* 3. Smart Image Optimizer & Cold Archiving */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="bg-white dark:bg-slate-800 p-5 rounded-3xl border border-slate-200 dark:border-slate-700 flex flex-col justify-between">
          <div>
            <div className="flex items-center gap-2 mb-3 pb-2.5 border-b border-slate-100 dark:border-slate-700">
              <Zap
                size={19}
                className="text-amber-600 dark:text-amber-500 shrink-0"
              />
              <h3 className="font-bold text-slate-800 dark:text-white text-sm">
                ضغط الصور الكلي الذكي
              </h3>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mb-4 leading-relaxed">
              ضغط صور الطلبات والملاحظات والمخزن والعملاء وإيصالات المصروفات الكبيرة لتوفير المساحة دون فقدان الوضوح.
            </p>
          </div>
          {cleaningState === "optimizing" ? (
            <div className="w-full space-y-1.5">
              <div className="flex justify-between text-xs font-bold text-amber-600 dark:text-amber-400 tabular-nums">
                <span>جاري المعالجة والضغط...</span>
                <span>{optimizationProgress}%</span>
              </div>
              <div className="h-2 bg-slate-100 dark:bg-slate-900 rounded-full overflow-hidden">
                <div
                  className="h-full bg-amber-500 transition-all duration-200"
                  style={{ width: `${optimizationProgress}%` }}
                />
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={handleImageOptimization}
              disabled={!!cleaningState}
              className="w-full py-2.5 px-4 bg-amber-500 hover:bg-amber-600 text-slate-950 rounded-xl font-bold text-xs transition active:scale-[0.98] disabled:opacity-50 whitespace-nowrap"
            >
              بدء ضغط الصور الكبيرة
            </button>
          )}
        </div>

        <div className="bg-white dark:bg-slate-800 p-5 rounded-3xl border border-slate-200 dark:border-slate-700 flex flex-col justify-between">
          <div>
            <div className="flex items-center gap-2 mb-3 pb-2.5 border-b border-slate-100 dark:border-slate-700">
              <Snowflake
                size={19}
                className="text-sky-600 dark:text-sky-400 shrink-0"
              />
              <h3 className="font-bold text-slate-800 dark:text-white text-sm">
                الأرشفة الباردة المخصصة
              </h3>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mb-3 leading-relaxed">
              تصدير الطلبات والمبيعات المنتهية القديمة إلى ملف أرشيف خارجي وحذفها من قاعدة البيانات النشطة.
            </p>

            <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-900 rounded-xl mb-3">
              {[3, 6, 12, 24].map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => {
                    setArchiveThresholdMonths(m);
                    hapticImpactLight();
                    playClick(formData);
                  }}
                  className={`flex-1 text-[11px] py-1.5 px-2 rounded-lg font-bold transition whitespace-nowrap ${
                    archiveThresholdMonths === m
                      ? "bg-white dark:bg-slate-800 text-amber-600 dark:text-amber-400 shadow-sm"
                      : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200"
                  }`}
                >
                  {m === 12 ? "سنة" : m === 24 ? "سنتان" : `${m} أشهر`}
                </button>
              ))}
            </div>

            <div className="text-xs bg-slate-50 dark:bg-slate-900/60 p-3 rounded-xl border border-slate-200/70 dark:border-slate-800 mb-4 space-y-1.5 text-slate-600 dark:text-slate-300 tabular-nums">
              <div className="flex justify-between">
                <span>الطلبات المؤهلة للأرشفة</span>
                <span className="font-bold text-amber-600 dark:text-amber-400 font-mono">
                  {dynamicStorageCounts.ordersCount}
                </span>
              </div>
              <div className="flex justify-between">
                <span>المبيعات المؤهلة للأرشفة</span>
                <span className="font-bold text-amber-600 dark:text-amber-400 font-mono">
                  {dynamicStorageCounts.salesCount}
                </span>
              </div>
              <div className="border-t border-slate-200 dark:border-slate-800 pt-1.5 flex justify-between font-bold">
                <span>المساحة المتوقع توفيرها</span>
                <span className="text-emerald-600 dark:text-emerald-400 font-mono">
                  {dynamicStorageCounts.predictedMB} MB
                </span>
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={handleColdArchive}
            disabled={dynamicStorageCounts.totalCount === 0 || !!cleaningState}
            className={`w-full py-2.5 px-4 rounded-xl font-bold text-xs transition active:scale-[0.98] flex items-center justify-center gap-2 whitespace-nowrap ${
              dynamicStorageCounts.totalCount > 0
                ? "bg-amber-500 hover:bg-amber-600 text-slate-950"
                : "bg-slate-100 dark:bg-slate-700 text-slate-400 cursor-not-allowed"
            }`}
          >
            {cleaningState === "archiving" ? (
              <Loader2 size={14} className="animate-spin" />
            ) : (
              <Archive size={14} />
            )}
            <span>
              {dynamicStorageCounts.totalCount > 0
                ? `أرشفة وحفظ (${dynamicStorageCounts.totalCount} سجل)`
                : "لا توجد سجلات تطابق الفترة"}
            </span>
          </button>
        </div>
      </div>

      {/* 4. Top Large Images Manager */}
      <div className="bg-white dark:bg-slate-800 p-5 rounded-3xl border border-slate-200 dark:border-slate-700 space-y-4">
        <div className="flex flex-wrap justify-between items-center gap-2 pb-3 border-b border-slate-100 dark:border-slate-700">
          <div className="flex items-center gap-2.5">
            <FileImage
              size={20}
              className="text-amber-600 dark:text-amber-500 shrink-0"
            />
            <div>
              <h3 className="font-bold text-slate-800 dark:text-white text-sm">
                إدارة الصور الكبيرة
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {largeImagesList.length > 0
                  ? `${largeImagesList.length} صورة تتجاوز 37 KB قابلة للضغط أو الحذف`
                  : "جميع المرفقات مضغوطة بأحجام مثالية"}
              </p>
            </div>
          </div>
          {largeImagesList.length > 4 && (
            <button
              type="button"
              onClick={() => setShowAllLargeImages((prev) => !prev)}
              className="text-xs font-bold text-amber-600 dark:text-amber-400 hover:underline whitespace-nowrap"
            >
              {showAllLargeImages
                ? "إظهار أقل"
                : `عرض الكل (${largeImagesList.length})`}
            </button>
          )}
        </div>

        {largeImagesList.length === 0 ? (
          <div className="p-4 text-center text-slate-500 dark:text-slate-400 text-xs bg-slate-50 dark:bg-slate-900/40 rounded-2xl">
            كافة المرفقات والصور لديك محسّنة ولا توجد ملفات متضخمة.
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 max-h-80 overflow-y-auto custom-scrollbar pr-1">
            {(showAllLargeImages ? largeImagesList : largeImagesList.slice(0, 4)).map(
              (item) => (
                <div
                  key={`${item.type}-${item.id}-${item.imageIndex ?? 0}`}
                  className="p-3 bg-slate-50 dark:bg-slate-900/50 border border-slate-200/80 dark:border-slate-700/80 rounded-2xl flex gap-3 items-center"
                >
                  <div className="w-12 h-12 shrink-0 bg-slate-200 dark:bg-slate-800 rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700">
                    <img
                      src={item.data}
                      alt={item.title}
                      className="w-full h-full object-cover"
                      referrerPolicy="no-referrer"
                    />
                  </div>

                  <div className="flex-1 text-right min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="px-1.5 py-0.5 rounded bg-slate-200/80 dark:bg-slate-800 text-[10px] font-bold text-slate-600 dark:text-slate-300 shrink-0">
                        {item.badge}
                      </span>
                      <span className="font-bold text-xs text-slate-800 dark:text-white truncate">
                        {item.title}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                      {item.desc}
                    </div>
                    <div className="text-[11px] text-amber-600 dark:text-amber-400 font-mono font-bold tabular-nums mt-0.5">
                      {item.sizeKB} KB
                    </div>
                  </div>

                  <div className="flex flex-col gap-1.5 shrink-0">
                    {item.canCompress && (
                      <button
                        type="button"
                        onClick={() => handleOptimizeIndividualImage(item)}
                        className="px-2.5 py-1 bg-amber-100 hover:bg-amber-200 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300 rounded-lg text-[11px] font-bold transition"
                        title="ضغط الصورة"
                      >
                        ضغط
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleDeleteIndividualImage(item)}
                      className="px-2.5 py-1 bg-rose-50 hover:bg-rose-100 text-rose-600 dark:bg-rose-950/40 dark:text-rose-400 rounded-lg text-[11px] font-bold transition"
                      title="حذف المرفق"
                    >
                      حذف
                    </button>
                  </div>
                </div>
              )
            )}
          </div>
        )}
      </div>

      {/* 5. Low Storage Mode Switch */}
      <div className="bg-white dark:bg-slate-800 p-5 rounded-3xl border border-slate-200 dark:border-slate-700">
        <div className="flex items-center justify-between gap-4">
          <div className="text-right">
            <div className="text-sm font-bold text-slate-800 dark:text-white">
              وضع توفير المساحة التلقائي (Low Storage)
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              ضغط وتحجيم جميع الصور المضافة حديثاً تلقائياً لتقليل استهلاك الذاكرة وتسريع المزامنة
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              hapticImpactLight();
              playClick(formData);
              const nextVal = !formData.lowStorageMode;
              const updated = { ...formData, lowStorageMode: nextVal };
              setFormData(updated);
              onLiveSettingsChange?.({ lowStorageMode: nextVal });
              onInstantSave?.(updated);
            }}
            className={`p-1 rounded-full transition-colors shrink-0 ${
              formData.lowStorageMode ? "text-emerald-500" : "text-slate-400"
            }`}
            title="تفعيل أو تعطيل وضع توفير المساحة"
          >
            {formData.lowStorageMode ? (
              <ToggleRight size={32} />
            ) : (
              <ToggleLeft size={32} />
            )}
          </button>
        </div>
      </div>

      {/* 6. Local Full Backup & Excel/CSV Export Center */}
      <div className="bg-white dark:bg-slate-800 p-5 rounded-3xl border border-slate-200 dark:border-slate-700 space-y-4">
        <div className="flex items-center gap-2.5 pb-3 border-b border-slate-100 dark:border-slate-700">
          <FileSpreadsheet
            size={20}
            className="text-amber-600 dark:text-amber-500 shrink-0"
          />
          <div>
            <h3 className="font-bold text-slate-800 dark:text-white text-sm">
              النسخ الاحتياطي المحلي وتصدير التقارير
            </h3>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              حفظ واستعادة نسخة كاملة من الجهاز بصيغة JSON أو تصدير جداول Excel / CSV
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <button
            type="button"
            onClick={handleLocalBackupExport}
            disabled={isExportingLocalBackup || !hasData}
            className="py-3 px-4 bg-amber-500 hover:bg-amber-600 text-slate-950 rounded-xl text-xs font-bold flex items-center justify-center gap-2 transition disabled:opacity-50"
          >
            {isExportingLocalBackup ? (
              <Loader2 size={15} className="animate-spin" />
            ) : (
              <DownloadCloud size={15} />
            )}
            <span>تصدير نسخة احتياطية كاملة (JSON)</span>
          </button>

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={isImportingLocalBackup}
            className="py-3 px-4 bg-slate-100 dark:bg-slate-700 hover:bg-slate-200 dark:hover:bg-slate-600 text-slate-800 dark:text-white rounded-xl text-xs font-bold flex items-center justify-center gap-2 transition disabled:opacity-50"
          >
            {isImportingLocalBackup ? (
              <Loader2 size={15} className="animate-spin" />
            ) : (
              <UploadCloud size={15} />
            )}
            <span>استعادة من ملف محلي (JSON / CSV)</span>
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".json,.txt,.csv,application/json,text/plain,text/csv"
            onChange={handleLocalBackupImport}
            className="hidden"
          />
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 pt-1">
          <button
            type="button"
            onClick={() => handleExport("orders")}
            className="p-3 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-bold hover:border-amber-500 hover:text-amber-600 dark:hover:text-amber-400 transition text-slate-600 dark:text-slate-300 flex items-center justify-between gap-2 group"
          >
            <span className="flex items-center gap-2 min-w-0">
              <FileText
                size={15}
                className="text-slate-400 group-hover:text-amber-500 transition-colors shrink-0"
              />
              <span className="truncate">الطلبات (CSV)</span>
            </span>
            <span className="font-mono tabular-nums text-[11px] text-slate-400">
              {orders.filter((o) => !o.isDeleted).length}
            </span>
          </button>
          <button
            type="button"
            onClick={() => handleExport("sales")}
            className="p-3 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-bold hover:border-amber-500 hover:text-amber-600 dark:hover:text-amber-400 transition text-slate-600 dark:text-slate-300 flex items-center justify-between gap-2 group"
          >
            <span className="flex items-center gap-2 min-w-0">
              <FileBarChart
                size={15}
                className="text-slate-400 group-hover:text-amber-500 transition-colors shrink-0"
              />
              <span className="truncate">المبيعات (CSV)</span>
            </span>
            <span className="font-mono tabular-nums text-[11px] text-slate-400">
              {sales.filter((s) => !s.isDeleted).length}
            </span>
          </button>
          <button
            type="button"
            onClick={() => handleExport("inventory")}
            className="p-3 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-bold hover:border-amber-500 hover:text-amber-600 dark:hover:text-amber-400 transition text-slate-600 dark:text-slate-300 flex items-center justify-between gap-2 group"
          >
            <span className="flex items-center gap-2 min-w-0">
              <Database
                size={15}
                className="text-slate-400 group-hover:text-amber-500 transition-colors shrink-0"
              />
              <span className="truncate">المستودع (CSV)</span>
            </span>
            <span className="font-mono tabular-nums text-[11px] text-slate-400">
              {inventory.filter((i) => !i.isDeleted).length}
            </span>
          </button>
          <button
            type="button"
            onClick={() => handleExport("customers")}
            className="p-3 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-bold hover:border-amber-500 hover:text-amber-600 dark:hover:text-amber-400 transition text-slate-600 dark:text-slate-300 flex items-center justify-between gap-2 group"
          >
            <span className="flex items-center gap-2 min-w-0">
              <Users
                size={15}
                className="text-slate-400 group-hover:text-amber-500 transition-colors shrink-0"
              />
              <span className="truncate">العملاء (CSV)</span>
            </span>
            <span className="font-mono tabular-nums text-[11px] text-slate-400">
              {customers.filter((c) => !c.isDeleted).length}
            </span>
          </button>
          <button
            type="button"
            onClick={() => handleExport("expenses")}
            className="p-3 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-bold hover:border-amber-500 hover:text-amber-600 dark:hover:text-amber-400 transition text-slate-600 dark:text-slate-300 flex items-center justify-between gap-2 group"
          >
            <span className="flex items-center gap-2 min-w-0">
              <Banknote
                size={15}
                className="text-slate-400 group-hover:text-amber-500 transition-colors shrink-0"
              />
              <span className="truncate">المصروفات (CSV)</span>
            </span>
            <span className="font-mono tabular-nums text-[11px] text-slate-400">
              {expenses.filter((e) => !e.isDeleted).length}
            </span>
          </button>
          <button
            type="button"
            onClick={() => handleExport("employees")}
            className="p-3 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-bold hover:border-amber-500 hover:text-amber-600 dark:hover:text-amber-400 transition text-slate-600 dark:text-slate-300 flex items-center justify-between gap-2 group"
          >
            <span className="flex items-center gap-2 min-w-0">
              <ClipboardList
                size={15}
                className="text-slate-400 group-hover:text-amber-500 transition-colors shrink-0"
              />
              <span className="truncate">الموظفين (CSV)</span>
            </span>
            <span className="font-mono tabular-nums text-[11px] text-slate-400">
              {employees.filter((e) => !e.isDeleted).length}
            </span>
          </button>
          <button
            type="button"
            onClick={() => handleExport("notes")}
            className="p-3 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-bold hover:border-amber-500 hover:text-amber-600 dark:hover:text-amber-400 transition text-slate-600 dark:text-slate-300 flex items-center justify-between gap-2 group sm:col-span-3"
          >
            <span className="flex items-center gap-2 min-w-0">
              <ScrollText
                size={15}
                className="text-slate-400 group-hover:text-amber-500 transition-colors shrink-0"
              />
              <span className="truncate">سجل الملاحظات والتذكيرات (CSV)</span>
            </span>
            <span className="font-mono tabular-nums text-[11px] text-slate-400">
              {notes.filter((n) => !n.isDeleted).length}
            </span>
          </button>
        </div>
      </div>

      {/* 7. Old Data Cleanup */}
      <div className="bg-white dark:bg-slate-800 p-5 rounded-3xl border border-slate-200 dark:border-slate-700 space-y-4">
        <div className="flex items-center gap-2.5 pb-3 border-b border-slate-100 dark:border-slate-700">
          <Eraser size={20} className="text-rose-600 dark:text-rose-400 shrink-0" />
          <div>
            <h3 className="font-bold text-slate-800 dark:text-white text-sm">
              تنظيف البيانات القديمة
            </h3>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              حذف السجلات المكتملة القديمة أو صور الطلبات المسلمة لتخفيف حجم قاعدة البيانات
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={() => createCleanupAction("orders", 12, storageCounts.orders12)}
            disabled={storageCounts.orders12 === 0 || !!cleaningState}
            className={`py-2.5 px-4 rounded-xl text-xs font-bold transition flex items-center justify-between gap-2 ${
              storageCounts.orders12 > 0
                ? "bg-slate-100 dark:bg-slate-700 hover:bg-amber-100 text-slate-700 hover:text-amber-800 dark:text-slate-200"
                : "bg-slate-50 dark:bg-slate-900/40 text-slate-400 cursor-not-allowed"
            }`}
          >
            <span className="flex items-center gap-2">
              {cleaningState === "orders-12" && (
                <Loader2 size={13} className="animate-spin" />
              )}
              <span>حذف الطلبات الأقدم من سنة</span>
            </span>
            <span className="font-mono tabular-nums text-[11px]">
              {storageCounts.orders12}
            </span>
          </button>

          <button
            type="button"
            onClick={() => createCleanupAction("sales", 12, storageCounts.sales12)}
            disabled={storageCounts.sales12 === 0 || !!cleaningState}
            className={`py-2.5 px-4 rounded-xl text-xs font-bold transition flex items-center justify-between gap-2 ${
              storageCounts.sales12 > 0
                ? "bg-slate-100 dark:bg-slate-700 hover:bg-amber-100 text-slate-700 hover:text-amber-800 dark:text-slate-200"
                : "bg-slate-50 dark:bg-slate-900/40 text-slate-400 cursor-not-allowed"
            }`}
          >
            <span className="flex items-center gap-2">
              {cleaningState === "sales-12" && (
                <Loader2 size={13} className="animate-spin" />
              )}
              <span>حذف المبيعات الأقدم من سنة</span>
            </span>
            <span className="font-mono tabular-nums text-[11px]">
              {storageCounts.sales12}
            </span>
          </button>
        </div>

        <button
          type="button"
          onClick={() => createCleanupAction("images", 3, storageCounts.images)}
          disabled={storageCounts.images === 0 || !!cleaningState}
          className={`w-full py-3 px-4 rounded-xl font-bold text-xs flex items-center justify-between gap-2 transition ${
            storageCounts.images > 0
              ? "bg-amber-50 dark:bg-amber-900/20 text-amber-700 dark:text-amber-400 hover:bg-amber-100"
              : "bg-slate-50 dark:bg-slate-900/40 text-slate-400 cursor-not-allowed"
          }`}
        >
          <span className="flex items-center gap-2">
            {cleaningState === "images-3" ? (
              <Loader2 size={15} className="animate-spin" />
            ) : (
              <ImageIcon size={15} />
            )}
            <span>حذف صور الطلبات المسلمة الأقدم من 3 أشهر</span>
          </span>
          <span className="font-mono tabular-nums">{storageCounts.images} طلب</span>
        </button>
      </div>

      {/* 8. Danger Zone */}
      <div className="bg-red-50 dark:bg-red-950/20 p-5 rounded-3xl border border-red-200 dark:border-red-900/40 space-y-3">
        <div className="flex items-center gap-2">
          <FileWarning size={20} className="text-red-500 shrink-0" />
          <h3 className="font-bold text-red-700 dark:text-red-400 text-sm">
            منطقة الخطر وإعادة التهيئة
          </h3>
        </div>
        <p className="text-xs text-red-600/80 dark:text-red-400/80 leading-relaxed">
          هذا الإجراء سيقوم بمسح كافة البيانات والذاكرة المؤقتة من هذا الجهاز وإعادة التطبيق لحالة المصنع. تأكد من حفظ نسخة احتياطية قبل المتابعة.
        </p>
        <button
          type="button"
          onClick={onFactoryReset}
          className="w-full py-3 px-4 bg-red-600 hover:bg-red-700 text-white rounded-xl font-bold text-xs flex items-center justify-center gap-2 transition"
        >
          <Trash2 size={15} />
          <span>إعادة ضبط المصنع (Format)</span>
        </button>
      </div>
    </div>
  );
};

export default StorageSettingsTab;
