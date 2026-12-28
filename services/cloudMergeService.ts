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
  SalesRecord,
} from "../types";

export interface CloudBackupPayload {
  version?: number;
  timestamp?: string | Date | number;
  lastUpdated?: string | Date | number;
  orders?: Order[];
  notes?: Note[];
  employees?: Employee[];
  inventory?: InventoryItem[];
  expenses?: Expense[];
  sales?: SalesRecord[];
  customers?: Customer[];
  notifications?: AppNotification[];
  heldOrders?: HeldOrder[];
  galleryItems?: GalleryItem[];
  settings?: AppSettings | null;
}

const DATA_SAVER_TOKEN = "[STRIPPED_FOR_DATA_SAVER]";

/**
 * Parses any date value into UTC milliseconds.
 * Treats null/undefined/invalid or epoch <= 1000ms ("1970-01-01T00:00:00.000Z") as 0 (missing).
 */
export const parseSafeTimestamp = (val: unknown): number => {
  if (val === null || val === undefined || val === "") return 0;
  if (typeof val === "number") {
    return Number.isFinite(val) && val > 1000 ? val : 0;
  }
  if (val instanceof Date) {
    const ms = val.getTime();
    return Number.isFinite(ms) && ms > 1000 ? ms : 0;
  }
  if (typeof val === "string") {
    const trimmed = val.trim();
    if (!trimmed) return 0;
    if (/^\d{10,13}$/.test(trimmed)) {
      const n = Number(trimmed);
      const ms = trimmed.length === 10 ? n * 1000 : n;
      return Number.isFinite(ms) && ms > 1000 ? ms : 0;
    }
    const ms = new Date(trimmed).getTime();
    return Number.isFinite(ms) && ms > 1000 ? ms : 0;
  }
  return 0;
};

/**
 * Computes effective modification and fallback timestamps for both new-app records
 * (with `lastModified`) and older-app records (which often only have `createdAt`,
 * `receivedDate`, `date`, `updatedAt`, or nested history/movements dates).
 */
export const getRecordTimestampInfo = (
  item: any
): {
  explicitModTime: number;
  fallbackTime: number;
  effectiveTime: number;
  hasExplicitMod: boolean;
} => {
  if (!item || typeof item !== "object") {
    return { explicitModTime: 0, fallbackTime: 0, effectiveTime: 0, hasExplicitMod: false };
  }

  const explicitModTime = Math.max(
    parseSafeTimestamp(item.lastModified),
    parseSafeTimestamp(item.updatedAt),
    parseSafeTimestamp(item.modifiedAt),
    parseSafeTimestamp(item.lastUpdated)
  );

  let fallbackTime = Math.max(
    parseSafeTimestamp(item.soldDate),
    parseSafeTimestamp(item.completedAt),
    parseSafeTimestamp(item.deliveredAt),
    parseSafeTimestamp(item.date),
    parseSafeTimestamp(item.receivedDate),
    parseSafeTimestamp(item.createdAt),
    parseSafeTimestamp(item.timestamp),
    parseSafeTimestamp(item.joinDate)
  );

  const nestedArrays = [item.history, item.transactions, item.payrollHistory, item.movements, item.auditLog];
  for (const arr of nestedArrays) {
    if (Array.isArray(arr)) {
      for (const entry of arr) {
        if (entry && typeof entry === "object") {
          const entryTime = Math.max(
            parseSafeTimestamp(entry.date),
            parseSafeTimestamp(entry.timestamp),
            parseSafeTimestamp(entry.createdAt)
          );
          if (entryTime > fallbackTime) fallbackTime = entryTime;
        }
      }
    }
  }

  if (Array.isArray(item.instances)) {
    for (const inst of item.instances) {
      if (inst && typeof inst === "object") {
        const instTime = parseSafeTimestamp(inst.soldDate);
        if (instTime > fallbackTime) fallbackTime = instTime;
      }
    }
  }

  const hasExplicitMod = explicitModTime > 0;
  const effectiveTime = hasExplicitMod ? Math.max(explicitModTime, fallbackTime) : fallbackTime;

  return { explicitModTime, fallbackTime, effectiveTime, hasExplicitMod };
};

const restoreStrippedFields = <T extends Record<string, any>>(winner: T, fallback: T): T => {
  const copy: any = { ...winner };
  if (Array.isArray(copy.images) && copy.images[0] === DATA_SAVER_TOKEN) {
    copy.images = Array.isArray(fallback.images) ? fallback.images : [];
  }
  const singleImgKeys = ["image", "photo", "originalImage", "processedImage", "receiptImage"];
  for (const key of singleImgKeys) {
    if (copy[key] === DATA_SAVER_TOKEN && fallback[key] && fallback[key] !== DATA_SAVER_TOKEN) {
      copy[key] = fallback[key];
    }
  }
  if (Array.isArray(copy.subImages) && Array.isArray(fallback.subImages)) {
    const fallbackById = new Map<string, any>();
    for (const sf of fallback.subImages) {
      if (sf?.id !== undefined) fallbackById.set(String(sf.id), sf);
    }
    copy.subImages = copy.subImages.map((sub: any) => {
      if (!sub || typeof sub !== "object") return sub;
      const fb = fallbackById.get(String(sub.id));
      if (!fb) return sub;
      const nextSub = { ...sub };
      for (const key of ["originalImage", "processedImage", "image"]) {
        if (nextSub[key] === DATA_SAVER_TOKEN && fb[key] && fb[key] !== DATA_SAVER_TOKEN) {
          nextSub[key] = fb[key];
        }
      }
      return nextSub;
    });
  }
  return copy as T;
};

const isHeavyInlineImage = (val: unknown): boolean =>
  typeof val === "string" && val.length > 4096 && val.startsWith("data:image/");

/**
 * Strips large inline base64 images for cloud upload when Data Saver mode is enabled,
 * replacing them with DATA_SAVER_TOKEN so receiving devices keep their local images intact.
 */
export const stripHeavyImagesForDataSaver = <T extends Record<string, any>>(payload: T): T => {
  const out: any = { ...payload };
  if (Array.isArray(out.galleryItems)) {
    out.galleryItems = out.galleryItems.map((item: any) => {
      if (!item || typeof item !== "object") return item;
      const next = { ...item };
      for (const key of ["originalImage", "processedImage", "image", "photo"]) {
        if (isHeavyInlineImage(next[key])) next[key] = DATA_SAVER_TOKEN;
      }
      if (Array.isArray(next.subImages)) {
        next.subImages = next.subImages.map((sub: any) => {
          if (!sub || typeof sub !== "object") return sub;
          const nextSub = { ...sub };
          for (const key of ["originalImage", "processedImage", "image"]) {
            if (isHeavyInlineImage(nextSub[key])) nextSub[key] = DATA_SAVER_TOKEN;
          }
          return nextSub;
        });
      }
      return next;
    });
  }
  if (Array.isArray(out.orders)) {
    out.orders = out.orders.map((ord: any) => {
      if (!ord || typeof ord !== "object") return ord;
      let changed = false;
      const next = { ...ord };
      if (Array.isArray(next.images) && next.images.some((img: unknown) => isHeavyInlineImage(img))) {
        next.images = [DATA_SAVER_TOKEN];
        changed = true;
      }
      if (isHeavyInlineImage(next.receiptImage)) {
        next.receiptImage = DATA_SAVER_TOKEN;
        changed = true;
      }
      return changed ? next : ord;
    });
  }
  if (Array.isArray(out.expenses)) {
    out.expenses = out.expenses.map((exp: any) => {
      if (!exp || typeof exp !== "object") return exp;
      if (isHeavyInlineImage(exp.receiptImage) || isHeavyInlineImage(exp.image)) {
        return {
          ...exp,
          ...(isHeavyInlineImage(exp.receiptImage) ? { receiptImage: DATA_SAVER_TOKEN } : {}),
          ...(isHeavyInlineImage(exp.image) ? { image: DATA_SAVER_TOKEN } : {}),
        };
      }
      return exp;
    });
  }
  return out as T;
};

/**
 * Fast deterministic 64-bit dual-lane FNV-1a hash of a JSON-serializable payload,
 * ignoring volatile sync envelope fields (`timestamp`, `lastUpdated`, `version`).
 */
export const computeSyncContentHash = (data: Record<string, any>): string => {
  const canonical = JSON.stringify({
    orders: data.orders || [],
    notes: data.notes || [],
    employees: data.employees || [],
    inventory: data.inventory || [],
    expenses: data.expenses || [],
    sales: data.sales || [],
    customers: data.customers || [],
    notifications: data.notifications || [],
    heldOrders: data.heldOrders || [],
    galleryItems: data.galleryItems || [],
    settings: data.settings || null,
  });
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  const len = canonical.length;
  for (let i = 0; i < len; i++) {
    const ch = canonical.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch ^ (i & 0xff);
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return `${len.toString(36)}:${(h1 >>> 0).toString(16).padStart(8, "0")}${(h2 >>> 0).toString(16).padStart(8, "0")}`;
};

const mergeDistinctSubArray = (a: any[] | undefined, b: any[] | undefined, keyFn: (x: any) => string): any[] => {
  const listA = Array.isArray(a) ? a : [];
  const listB = Array.isArray(b) ? b : [];
  if (listA.length === 0) return listB;
  if (listB.length === 0) return listA;
  const map = new Map<string, any>();
  for (const item of listA) {
    map.set(keyFn(item), item);
  }
  for (const item of listB) {
    const k = keyFn(item);
    if (!map.has(k)) map.set(k, item);
  }
  return Array.from(map.values());
};

const mergeRecordDetail = <T extends Record<string, any>>(
  winner: T,
  loser: T,
  collectionName: string
): T => {
  const merged: any = restoreStrippedFields(winner, loser);

  if (collectionName === "orders") {
    if (Array.isArray(merged.history) || Array.isArray(loser.history)) {
      merged.history = mergeDistinctSubArray(
        merged.history,
        loser.history,
        (h) => `${h?.date || ""}|${h?.action || h?.status || ""}|${h?.details || h?.note || ""}`
      );
    }
    if ((!Array.isArray(merged.images) || merged.images.length === 0) && Array.isArray(loser.images) && loser.images.length > 0 && loser.images[0] !== DATA_SAVER_TOKEN) {
      merged.images = loser.images;
    }
  } else if (collectionName === "employees") {
    if (Array.isArray(merged.transactions) || Array.isArray(loser.transactions)) {
      merged.transactions = mergeDistinctSubArray(
        merged.transactions,
        loser.transactions,
        (t) => String(t?.id || `${t?.date || ""}|${t?.type || ""}|${t?.amount || 0}`)
      );
    }
    if (Array.isArray(merged.payrollHistory) || Array.isArray(loser.payrollHistory)) {
      merged.payrollHistory = mergeDistinctSubArray(
        merged.payrollHistory,
        loser.payrollHistory,
        (p) => String(p?.id || `${p?.month || p?.date || ""}|${p?.netSalary || p?.amount || 0}`)
      );
    }
    if (Array.isArray(merged.absenceDates) || Array.isArray(loser.absenceDates)) {
      merged.absenceDates = mergeDistinctSubArray(merged.absenceDates, loser.absenceDates, (d) => String(d));
    }
  } else if (collectionName === "inventory") {
    if (Array.isArray(merged.movements) || Array.isArray(loser.movements)) {
      merged.movements = mergeDistinctSubArray(
        merged.movements,
        loser.movements,
        (m) => String(m?.id || `${m?.date || ""}|${m?.type || ""}|${m?.quantity || 0}`)
      );
    }
  }

  // Ensure every merged record carries a normalized ISO `lastModified` when available so future merges stay stable
  const winInfo = getRecordTimestampInfo(merged);
  if (!merged.lastModified || parseSafeTimestamp(merged.lastModified) === 0) {
    if (winInfo.effectiveTime > 0) {
      merged.lastModified = new Date(winInfo.effectiveTime).toISOString();
    }
  }

  return merged as T;
};

/**
 * Bidirectional 2-way merge compatible with BOTH current app backups (v4+)
 * and older app backups (which may omit `lastModified`, `version`, or newer collections).
 */
export const mergeSmartCollection = <T extends { id: string; lastModified?: string; isDeleted?: boolean }>(
  localItems: T[] = [],
  cloudItems: T[] | undefined,
  collectionName: string,
  cloudBackupTime: number = 0
): { items: T[]; fromCloudIds: Set<string> } => {
  // If an older app version doesn't even export a collection key (e.g. galleryItems is undefined),
  // preserve local records completely instead of wiping them.
  if (!Array.isArray(cloudItems)) {
    return { items: Array.isArray(localItems) ? localItems : [], fromCloudIds: new Set() };
  }

  const mergedMap = new Map<string, T>();
  const fromCloudIds = new Set<string>();

  for (const item of localItems || []) {
    if (!item || item.id === undefined || item.id === null) continue;
    mergedMap.set(String(item.id), item);
  }

  for (const rawCloudItem of cloudItems) {
    if (!rawCloudItem || rawCloudItem.id === undefined || rawCloudItem.id === null) continue;
    const id = String(rawCloudItem.id);
    const localItem = mergedMap.get(id);

    if (!localItem) {
      // Brand new item from cloud (including items added in older app version) -> ALWAYS preserve
      const normalized = { ...rawCloudItem };
      const cInfo = getRecordTimestampInfo(normalized);
      if ((!normalized.lastModified || parseSafeTimestamp(normalized.lastModified) === 0) && cInfo.effectiveTime > 0) {
        normalized.lastModified = new Date(cInfo.effectiveTime).toISOString();
      } else if ((!normalized.lastModified || parseSafeTimestamp(normalized.lastModified) === 0) && cloudBackupTime > 0) {
        normalized.lastModified = new Date(cloudBackupTime).toISOString();
      }
      mergedMap.set(id, normalized);
      fromCloudIds.add(id);
      continue;
    }

    const localInfo = getRecordTimestampInfo(localItem);
    const cloudInfo = getRecordTimestampInfo(rawCloudItem);

    let cloudWins = false;
    if (cloudInfo.effectiveTime > localInfo.effectiveTime) {
      cloudWins = true;
    } else if (!cloudInfo.hasExplicitMod && cloudBackupTime > localInfo.effectiveTime) {
      // Older app edited an existing record without updating `lastModified`.
      // Because the cloud snapshot timestamp is newer than local item's last modification,
      // preserve edits from the older app!
      cloudWins = true;
    } else if (
      cloudInfo.effectiveTime === localInfo.effectiveTime &&
      !localItem.isDeleted &&
      rawCloudItem.isDeleted === false
    ) {
      cloudWins = false;
    }

    // Extra safety: never let a stale undated soft-delete erase an active cloud record
    if (!cloudWins && localItem.isDeleted && !rawCloudItem.isDeleted) {
      if (localInfo.explicitModTime === 0 && cloudBackupTime >= localInfo.effectiveTime) {
        cloudWins = true;
      }
    }

    if (cloudWins) {
      const winner = mergeRecordDetail(rawCloudItem as any, localItem as any, collectionName) as T;
      mergedMap.set(id, winner);
      fromCloudIds.add(id);
    } else {
      const winner = mergeRecordDetail(localItem as any, rawCloudItem as any, collectionName) as T;
      mergedMap.set(id, winner);
    }
  }

  return { items: Array.from(mergedMap.values()), fromCloudIds };
};

export const mergeCloudDatasets = (
  currentOrders: Order[],
  currentNotes: Note[],
  currentEmployees: Employee[],
  cloudData: CloudBackupPayload | Record<string, any> = {},
  currentInventory: InventoryItem[] = [],
  currentExpenses: Expense[] = [],
  currentSales: SalesRecord[] = [],
  currentCustomers: Customer[] = [],
  currentNotifications: AppNotification[] = [],
  currentHeldOrders: HeldOrder[] = [],
  currentSettings: AppSettings | null = null,
  currentGalleryItems: GalleryItem[] = []
) => {
  const safeCloud: any = cloudData && typeof cloudData === "object" ? cloudData : {};
  const cloudBackupTime = Math.max(
    parseSafeTimestamp(safeCloud.timestamp),
    parseSafeTimestamp(safeCloud.lastUpdated)
  );
  const isLegacyCloudSchema = !safeCloud.version || Number(safeCloud.version) < 4;

  const ordersRes = mergeSmartCollection(currentOrders, safeCloud.orders, "orders", cloudBackupTime);
  const notesRes = mergeSmartCollection(currentNotes, safeCloud.notes, "notes", cloudBackupTime);
  const employeesRes = mergeSmartCollection(currentEmployees, safeCloud.employees, "employees", cloudBackupTime);
  const inventoryRes = mergeSmartCollection(currentInventory, safeCloud.inventory, "inventory", cloudBackupTime);
  const expensesRes = mergeSmartCollection(currentExpenses, safeCloud.expenses, "expenses", cloudBackupTime);
  const salesRes = mergeSmartCollection(currentSales, safeCloud.sales, "sales", cloudBackupTime);
  const customersRes = mergeSmartCollection(currentCustomers, safeCloud.customers, "customers", cloudBackupTime);
  const notificationsRes = mergeSmartCollection(currentNotifications, safeCloud.notifications, "notifications", cloudBackupTime);
  const heldOrdersRes = mergeSmartCollection(currentHeldOrders, safeCloud.heldOrders, "heldOrders", cloudBackupTime);
  const galleryRes = mergeSmartCollection(currentGalleryItems, safeCloud.galleryItems, "galleryItems", cloudBackupTime);

  const mergedSettings: AppSettings | null = (() => {
    if (!safeCloud.settings) return currentSettings;
    if (!currentSettings) return safeCloud.settings;

    const localDate = parseSafeTimestamp(currentSettings.lastModified);
    const cloudDate = parseSafeTimestamp(safeCloud.settings.lastModified);

    const base = cloudDate > localDate ? { ...currentSettings, ...safeCloud.settings } : { ...safeCloud.settings, ...currentSettings };

    // Always preserve latest collectionsClears timestamps across devices
    const mergedClears: Record<string, string> = {
      ...(safeCloud.settings.collectionsClears || {}),
      ...(currentSettings.collectionsClears || {}),
    };
    if (safeCloud.settings.collectionsClears && currentSettings.collectionsClears) {
      for (const k of Object.keys(mergedClears)) {
        const t1 = parseSafeTimestamp(safeCloud.settings.collectionsClears[k]);
        const t2 = parseSafeTimestamp(currentSettings.collectionsClears[k]);
        if (t1 > 0 || t2 > 0) {
          mergedClears[k] = new Date(Math.max(t1, t2)).toISOString();
        }
      }
    }
    base.collectionsClears = mergedClears;

    // Preserve active Google auth user metadata if current device has it and incoming older backup doesn't
    if (!base.googleDriveConnectedUser && currentSettings.googleDriveConnectedUser) {
      base.googleDriveConnectedUser = currentSettings.googleDriveConnectedUser;
    }
    return base;
  })();

  // Safe collection-clear filter:
  // NEVER wipe undated records or items coming from older app versions uploaded AFTER clearTime!
  const filterClearedSafe = <T extends { id: string; lastModified?: string }>(
    result: { items: T[]; fromCloudIds: Set<string> },
    collectionName: string
  ): T[] => {
    const clearTimeStr = mergedSettings?.collectionsClears?.[collectionName];
    if (!clearTimeStr) return result.items;
    const clearTime = parseSafeTimestamp(clearTimeStr);
    if (!clearTime) return result.items;

    return result.items.filter((item) => {
      const info = getRecordTimestampInfo(item);
      // If item has NO valid timestamp at all (common in old app exports), NEVER delete it!
      if (info.effectiveTime === 0) {
        return true;
      }
      // If cloud snapshot itself came from an older schema uploaded AFTER clearTime, keep new cloud items
      if (isLegacyCloudSchema && result.fromCloudIds.has(String(item.id)) && cloudBackupTime > clearTime) {
        return true;
      }
      return info.effectiveTime > clearTime;
    });
  };

  return {
    orders: filterClearedSafe(ordersRes, "orders"),
    notes: filterClearedSafe(notesRes, "notes"),
    employees: filterClearedSafe(employeesRes, "employees"),
    inventory: filterClearedSafe(inventoryRes, "inventory"),
    expenses: filterClearedSafe(expensesRes, "expenses"),
    sales: filterClearedSafe(salesRes, "sales"),
    customers: filterClearedSafe(customersRes, "customers"),
    notifications: filterClearedSafe(notificationsRes, "notifications"),
    heldOrders: filterClearedSafe(heldOrdersRes, "heldOrders"),
    galleryItems: filterClearedSafe(galleryRes, "galleryItems"),
    settings: mergedSettings,
  };
};
