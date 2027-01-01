import {
  Order,
  Note,
  Employee,
  InventoryItem,
  Expense,
  SalesRecord,
  Customer,
  AppNotification,
  HeldOrder,
  GalleryItem,
  AppSettings,
  formatDigits,
} from "../types";

/**
 * Shared pure utility helpers unified from duplicated implementations
 * across App.tsx, db/db.ts, store/useAppStore.ts, services/*, and components/*.
 */

export const normalizeSearchDigits = (value?: string | null): string =>
  (value || "")
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .toLowerCase();

export const safeTimestampMs = (value?: string | null): number => {
  if (!value) return 0;
  const ms = new Date(value).getTime();
  return Number.isFinite(ms) ? ms : 0;
};

export const parseDateStartOfDayMs = (dateStr?: string | null): number | null => {
  if (!dateStr) return null;
  const trimmed = dateStr.trim();
  const ymdMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (ymdMatch) {
    const dt = new Date(
      Number(ymdMatch[1]),
      Number(ymdMatch[2]) - 1,
      Number(ymdMatch[3])
    );
    return Number.isFinite(dt.getTime()) ? dt.getTime() : null;
  }
  const dt = new Date(trimmed);
  if (!Number.isFinite(dt.getTime())) return null;
  dt.setHours(0, 0, 0, 0);
  return dt.getTime();
};

export const escapeHtml = (unsafe?: string | number | null): string => {
  if (unsafe === undefined || unsafe === null) return "";
  return String(unsafe)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
};

export const formatBytes = (
  bytes?: number | null,
  digitStyle: "western" | "eastern" = "western"
): string => {
  if (!bytes || bytes <= 0) return formatDigits("0 KB", digitStyle);
  if (bytes < 1024 * 1024) {
    return `${formatDigits((bytes / 1024).toFixed(0), digitStyle)} KB`;
  }
  return `${formatDigits((bytes / (1024 * 1024)).toFixed(2), digitStyle)} MB`;
};

export const formatDateShort = (iso?: string | null): string => {
  if (!iso) return "غير محدد";
  try {
    return new Date(iso).toLocaleString("ar-EG", {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return String(iso || "");
  }
};

export interface CloudBackupSnapshotInput {
  orders: Order[];
  notes: Note[];
  employees: Employee[];
  inventory: InventoryItem[];
  expenses: Expense[];
  sales: SalesRecord[];
  customers: Customer[];
  notifications: AppNotification[];
  heldOrders: HeldOrder[];
  galleryItems: GalleryItem[];
  settings: AppSettings;
  version?: number;
  timestamp?: string;
}

export const buildCloudBackupSnapshot = (input: CloudBackupSnapshotInput) => ({
  orders: input.orders,
  notes: input.notes,
  employees: input.employees,
  inventory: input.inventory,
  expenses: input.expenses,
  sales: input.sales,
  customers: input.customers,
  notifications: input.notifications,
  heldOrders: input.heldOrders,
  galleryItems: input.galleryItems,
  settings: input.settings,
  version: input.version ?? 4,
  timestamp: input.timestamp ?? new Date().toISOString(),
});

export const serializeCloudBackupSnapshot = (
  input: CloudBackupSnapshotInput
): string => JSON.stringify(buildCloudBackupSnapshot(input));
