import Dexie, { Table } from "dexie";
import {
  Order,
  Note,
  Employee,
  InventoryItem,
  Expense,
  SalesRecord,
  AppSettings,
  HeldOrder,
  Customer,
  AppNotification,
  GalleryItem,
} from "../types";

class AndrewDatabase extends Dexie {
  orders!: Table<Order, string>;
  notes!: Table<Note, string>;
  employees!: Table<Employee, string>;
  inventory!: Table<InventoryItem, string>;
  expenses!: Table<Expense, string>;
  sales!: Table<SalesRecord, string>;
  heldOrders!: Table<HeldOrder, string>;
  customers!: Table<Customer, string>;
  notifications!: Table<AppNotification, string>; // New Schema
  galleryItems!: Table<GalleryItem, string>;
  settings!: Table<AppSettings, number>;

  constructor() {
    super("AndrewTailorDB");

    this.version(1).stores({
      orders:
        "id, customerName, phone, status, receivedDate, deliveryDate, isUrgent",
      notes: "id, title, isPinned, createdAt",
      employees: "id, name, phone",
      inventory: "id, name, category, baseBarcodePrefix",
      expenses: "id, category, date",
      sales: "id, date, customerName, customerPhone",
      heldOrders: "id, date, customerName",
      customers: "id, name, phone",
      notifications: "id, type, subType, targetId, isRead, createdAt", // Optimized Schema
      settings: "++id",
    });

    this.version(2).stores({
      orders:
        "id, customerName, phone, status, receivedDate, deliveryDate, isUrgent",
      notes: "id, title, isPinned, createdAt",
      employees: "id, name, phone",
      inventory: "id, name, category, baseBarcodePrefix",
      expenses: "id, category, date",
      sales: "id, date, customerName, customerPhone",
      heldOrders: "id, date, customerName",
      customers: "id, name, phone",
      notifications: "id, type, subType, targetId, isRead, createdAt",
      galleryItems: "id, title, category, createdAt",
      settings: "++id",
    });
  }
}

export const db = new AndrewDatabase();

export const initSettings = async (defaultSettings: AppSettings) => {
  const exists = await db.settings.get(1);
  if (!exists) {
    await db.settings.put(defaultSettings, 1);
  }
  return await db.settings.get(1);
};

export const getOrdersByStatus = async (status: string) => {
  return await db.orders.where("status").equals(status).toArray();
};

const normalizeSearchDigits = (val: string): string =>
  val
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .toLowerCase();

export const searchOrders = async (query: string) => {
  const q = normalizeSearchDigits((query || "").trim());
  if (!q) return [];
  const qCompact = q.replace(/\s+/g, "");
  return await db.orders
    .filter((o) => {
      if (o.isDeleted) return false;
      const name = normalizeSearchDigits(o.customerName || "");
      const phone = normalizeSearchDigits(o.phone || "").replace(/\s+/g, "");
      const id = normalizeSearchDigits(o.id || "");
      return (
        name.includes(q) ||
        (qCompact.length > 0 && phone.includes(qCompact)) ||
        id.includes(q)
      );
    })
    .limit(50)
    .toArray();
};

export const getUrgentOrders = async () => {
  return await db.orders.filter((o) => !!o.isUrgent && !o.isDeleted).toArray();
};
