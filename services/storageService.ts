
import {
  Order,
  OrderStatus,
  AppSettings,
  OrderType,
  Note,
  Employee,
  InventoryItem,
  InventoryInstance,
  InventoryCategory,
  FinancialTransaction,
  Expense,
  SalesRecord,
  Customer,
  AuditLogEntry,
  AppNotification,
  HeldOrder,
  GalleryItem,
} from '../types';
import { db } from '../db/db';
import { useAppStore } from '../store/useAppStore';
import { loadSettings as loadFromLocal, saveSettings as saveToLocal } from './settingsService';
import { Capacitor } from '@capacitor/core';
import { Filesystem, Directory, Encoding } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { encryptData, decryptData } from './cryptoService';
import { mergeCloudDatasets, mergeSmartCollection } from './cloudMergeService';
import {
  parseCSV,
  parseNumericValue,
  saveFileCrossPlatform,
  getLocalDateStamp,
} from './exportService';

const SETTINGS_KEY = 'andrew_tailor_settings';
const AUDIT_LOG_KEY = 'andrew_audit_log';

// --- GENERIC MERGE LOGIC (delegated to cloudMergeService) ---
const mergeItems = <T extends { id: string; lastModified?: string; isDeleted?: boolean }>(
  localItems: T[],
  cloudItems: T[] = []
): T[] => {
  return mergeSmartCollection(localItems, cloudItems, 'generic', 0).items;
};

/**
 * Deduplicates an array of records by `id`, keeping the newest `lastModified` (or later entry).
 */
const dedupeById = <T extends { id: string; lastModified?: string }>(items: T[]): T[] => {
  const map = new Map<string, T>();
  for (const item of items) {
    if (!item || !item.id) continue;
    const existing = map.get(item.id);
    if (!existing) {
      map.set(item.id, item);
      continue;
    }
    const existingTs = existing.lastModified ? Date.parse(existing.lastModified) : 0;
    const incomingTs = item.lastModified ? Date.parse(item.lastModified) : 0;
    if (incomingTs >= existingTs) {
      map.set(item.id, item);
    }
  }
  return Array.from(map.values());
};

const generateSafeId = (): string =>
  `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

// --- VALIDATORS & SANITIZERS (Data Cleanup) ---
export const sanitizeOrder = (data: any): Order => {
  let images: string[] = [];
  if (Array.isArray(data.images)) {
    images = data.images;
  } else if (data.image) {
    images = [data.image];
  }
  return {
    id: String(data.id || generateSafeId()),
    orderType: Object.values(OrderType).includes(data.orderType)
      ? data.orderType
      : OrderType.SUIT,
    customerName: data.customerName || 'عميل غير معروف',
    phone: data.phone ? String(data.phone) : '',
    measurements: {
      waist: data.measurements?.waist || '',
      chest: data.measurements?.chest || '',
      shirtLength: data.measurements?.shirtLength || data.measurements?.fullLength || '',
      sleeve: data.measurements?.sleeve || data.measurements?.sleeveLength || '',
      shoulder: data.measurements?.shoulder || '',
      back: data.measurements?.back || '',
      neck: data.measurements?.neck || '',
      cuff: data.measurements?.cuff || '',
      trousersLength: data.measurements?.trousersLength || '',
      hips: data.measurements?.hips || '',
      legOpening: data.measurements?.legOpening || '',
      crotch: data.measurements?.crotch || '',
      knee: data.measurements?.knee || '',
      thigh: data.measurements?.thigh || '',
      notes: data.measurements?.notes || '',
    },
    receivedDate: data.receivedDate || getLocalDateStamp(),
    deliveryDate: data.deliveryDate || '',
    appointmentTime: data.appointmentTime || '',
    status: Object.values(OrderStatus).includes(data.status)
      ? data.status
      : OrderStatus.PENDING,
    price: data.price !== undefined && data.price !== null ? String(data.price) : '',
    deposit: data.deposit !== undefined && data.deposit !== null ? String(data.deposit) : '',
    discount: data.discount !== undefined && data.discount !== null ? String(data.discount) : '',
    images,
    piecesCount:
      data.piecesCount !== undefined && data.piecesCount !== null
        ? Math.max(1, Number(data.piecesCount) || 1)
        : 1,
    history: Array.isArray(data.history) ? data.history : [],
    isUrgent: !!data.isUrgent,
    attachedItems: Array.isArray(data.attachedItems) ? data.attachedItems : [],
    assigneeId: data.assigneeId || undefined,
    isDeleted: !!data.isDeleted,
    lastModified: data.lastModified || new Date(0).toISOString(),
  };
};

export const sanitizeNote = (data: any): Note => ({
  id: String(data.id || generateSafeId()),
  title: data.title || 'بدون عنوان',
  content: data.content || '',
  images: Array.isArray(data.images) ? data.images : [],
  reminderDate: data.reminderDate || '',
  createdAt: data.createdAt || new Date().toISOString(),
  color: data.color || 'white',
  isPinned: !!data.isPinned,
  tags: Array.isArray(data.tags) ? data.tags : [],
  isChecklist: !!data.isChecklist,
  checklistItems: Array.isArray(data.checklistItems) ? data.checklistItems : [],
  audioRecordings: Array.isArray(data.audioRecordings) ? data.audioRecordings : [],
  isDeleted: !!data.isDeleted,
  lastModified: data.lastModified || new Date(0).toISOString(),
});

export const sanitizeEmployee = (data: any): Employee => {
  let transactions: FinancialTransaction[] = [];
  if (Array.isArray(data.transactions)) {
    transactions = data.transactions;
  } else if (Array.isArray(data.withdrawals)) {
    transactions = data.withdrawals.map((w: any) => ({
      id: String(w.id || generateSafeId()),
      type: 'withdrawal',
      amount: Number(w.amount) || 0,
      date: w.date || new Date().toISOString(),
      note: w.note,
    }));
  }
  return {
    id: String(data.id || generateSafeId()),
    name: data.name || 'موظف',
    phone: data.phone ? String(data.phone) : undefined,
    salary: Number(data.salary) || 0,
    transactions,
    payrollHistory: Array.isArray(data.payrollHistory) ? data.payrollHistory : [],
    absenceDates: Array.isArray(data.absenceDates) ? data.absenceDates : [],
    joinDate: data.joinDate || new Date().toISOString(),
    isDeleted: !!data.isDeleted,
    lastModified: data.lastModified || new Date(0).toISOString(),
  };
};

export const sanitizeInventoryItem = (data: any): InventoryItem => {
  const id = String(data.id || generateSafeId());
  let instances: InventoryInstance[] = [];
  if (Array.isArray(data.instances)) {
    instances = data.instances;
  } else if (
    !data.isService &&
    typeof data.quantity === 'number' &&
    data.quantity > 0
  ) {
    const qty = Math.min(5000, Math.floor(data.quantity));
    const prefix = data.baseBarcodePrefix || data.barcode || id;
    for (let i = 1; i <= qty; i++) {
      instances.push({ serial: i, barcode: `${prefix}-${i}`, status: 'available' });
    }
  }
  instances = instances.map((inst, idx) => ({
    serial: inst.serial ?? idx + 1,
    barcode: String(inst.barcode || `${id}-${idx + 1}`),
    status: inst.status === 'sold' ? 'sold' : 'available',
    soldDate: inst.soldDate,
    soldToOrderId: inst.soldToOrderId,
  }));
  const validCategories: InventoryCategory[] = [
    'fabric',
    'accessory',
    'consumable',
    'general',
    'service',
  ];
  const parsedMinStock = Number(data.minStockLevel);
  return {
    id,
    name: data.name || 'منتج غير معروف',
    category: validCategories.includes(data.category) ? data.category : 'general',
    image: data.image || undefined,
    purchasePrice: Number(data.purchasePrice) || 0,
    sellingPrice: Number(data.sellingPrice) || 0,
    minStockLevel:
      data.minStockLevel !== undefined && !isNaN(parsedMinStock) ? parsedMinStock : 3,
    baseBarcodePrefix: String(data.baseBarcodePrefix || data.barcode || id),
    instances,
    isService: !!data.isService,
    isDisabled: !!data.isDisabled,
    movements: Array.isArray(data.movements) ? data.movements : [],
    supplier: data.supplier,
    isFavorite: !!data.isFavorite,
    isDeleted: !!data.isDeleted,
    lastModified: data.lastModified || new Date(0).toISOString(),
  };
};

export const sanitizeExpense = (data: any): Expense => ({
  id: String(data.id || generateSafeId()),
  title: data.title || 'مصروف',
  amount: Number(data.amount) || 0,
  category: data.category || 'other',
  date: data.date || new Date().toISOString(),
  receiptImage: data.receiptImage,
  paymentMethod: data.paymentMethod,
  isDeleted: !!data.isDeleted,
  lastModified: data.lastModified || new Date(0).toISOString(),
});

export const sanitizeSalesRecord = (data: any): SalesRecord => ({
  id: String(data.id || generateSafeId()),
  date: data.date || new Date().toISOString(),
  items: Array.isArray(data.items) ? data.items : [],
  subtotal: data.subtotal !== undefined ? Number(data.subtotal) : undefined,
  totalAmount: Number(data.totalAmount) || 0,
  discount: Number(data.discount) || 0,
  discountType: data.discountType,
  discountValue:
    data.discountValue !== undefined ? Number(data.discountValue) : undefined,
  discountDetails: data.discountDetails,
  taxAmount: data.taxAmount !== undefined ? Number(data.taxAmount) : undefined,
  taxRateApplied:
    data.taxRateApplied !== undefined ? Number(data.taxRateApplied) : undefined,
  taxInclusiveApplied:
    data.taxInclusiveApplied !== undefined ? !!data.taxInclusiveApplied : undefined,
  roundingAdjustment:
    data.roundingAdjustment !== undefined
      ? Number(data.roundingAdjustment)
      : undefined,
  netAmount: Number(data.netAmount) || 0,
  customerName: data.customerName,
  customerPhone: data.customerPhone ? String(data.customerPhone) : undefined,
  payments: Array.isArray(data.payments)
    ? data.payments
    : [{ method: 'cash', amount: Number(data.netAmount) || 0 }],
  totalCost: data.totalCost,
  profit: data.profit,
  shiftId: data.shiftId,
  isReturn: data.isReturn !== undefined ? !!data.isReturn : undefined,
  originalSaleId: data.originalSaleId,
  auditLog: Array.isArray(data.auditLog) ? data.auditLog : undefined,
  isDeleted: !!data.isDeleted,
  lastModified: data.lastModified || new Date(0).toISOString(),
});

export const sanitizeCustomer = (data: any): Customer => ({
  id: String(data.id || generateSafeId()),
  name: data.name || 'عميل',
  phone: data.phone ? String(data.phone) : '',
  notes: data.notes || '',
  barcode: data.barcode ? String(data.barcode) : '',
  photo: data.photo || undefined,
  createdAt: data.createdAt || new Date().toISOString(),
  isDeleted: !!data.isDeleted,
  lastModified: data.lastModified || new Date(0).toISOString(),
});

export const sanitizeHeldOrder = (data: any): HeldOrder => ({
  id: String(data.id || generateSafeId()),
  date: data.date || new Date().toISOString(),
  customerName: data.customerName,
  customerPhone: data.customerPhone,
  items: Array.isArray(data.items) ? data.items : [],
  note: data.note,
  isDeleted: !!data.isDeleted,
  lastModified: data.lastModified || new Date(0).toISOString(),
});

export const sanitizeNotification = (data: any): AppNotification => ({
  id: String(data.id || generateSafeId()),
  type: data.type || 'system',
  subType: data.subType || 'info',
  title: data.title || 'إشعار',
  message: data.message || '',
  targetId: data.targetId,
  isRead: !!data.isRead,
  createdAt: data.createdAt || new Date().toISOString(),
  image: data.image,
  isDeleted: !!data.isDeleted,
  lastModified: data.lastModified || new Date(0).toISOString(),
});

export const sanitizeGalleryItem = (data: any): GalleryItem => {
  const extraImages = Array.isArray(data.extraImages)
    ? data.extraImages
        .filter((sub: any) => sub && typeof sub === 'object' && (sub.processedImage || sub.originalImage))
        .map((sub: any) => ({
          id: String(sub.id || generateSafeId()),
          originalImage: sub.originalImage || sub.processedImage || '',
          processedImage: sub.processedImage || sub.originalImage || '',
          studioOptions: sub.studioOptions || undefined,
          createdAt: sub.createdAt || new Date().toISOString(),
        }))
    : undefined;
  return {
    id: String(data.id || generateSafeId()),
    title: data.title || 'عمل جديد',
    category: data.category || 'بدلة',
    notes: data.notes || '',
    originalImage: data.originalImage || data.processedImage || '',
    processedImage: data.processedImage || data.originalImage || '',
    studioOptions: data.studioOptions || undefined,
    extraImages: extraImages && extraImages.length > 0 ? extraImages : undefined,
    customerPhone: data.customerPhone || undefined,
    customerName: data.customerName || undefined,
    isFavorite: Boolean(data.isFavorite),
    createdAt: data.createdAt || new Date().toISOString(),
    isDeleted: !!data.isDeleted,
    lastModified: data.lastModified || new Date(0).toISOString(),
  };
};

const sanitizeCollection = <T extends { id: string; lastModified?: string }>(
  arr: unknown,
  sanitizer: (item: any) => T
): T[] => {
  if (!Array.isArray(arr)) return [];
  const mapped: T[] = [];
  for (const item of arr) {
    if (item && typeof item === 'object') {
      mapped.push(sanitizer(item));
    }
  }
  return dedupeById<T>(mapped);
};

export const validateOrders = (data: unknown): Order[] =>
  sanitizeCollection<Order>(data, sanitizeOrder);

export const sanitizeDataset = (parsedData: any) => ({
  orders: validateOrders(parsedData?.orders),
  notes: sanitizeCollection<Note>(parsedData?.notes, sanitizeNote),
  employees: sanitizeCollection<Employee>(parsedData?.employees, sanitizeEmployee),
  inventory: sanitizeCollection<InventoryItem>(
    parsedData?.inventory,
    sanitizeInventoryItem
  ),
  expenses: sanitizeCollection<Expense>(parsedData?.expenses, sanitizeExpense),
  sales: sanitizeCollection<SalesRecord>(parsedData?.sales, sanitizeSalesRecord),
  customers: sanitizeCollection<Customer>(parsedData?.customers, sanitizeCustomer),
  notifications: sanitizeCollection<AppNotification>(
    parsedData?.notifications,
    sanitizeNotification
  ),
  heldOrders: sanitizeCollection<HeldOrder>(
    parsedData?.heldOrders,
    sanitizeHeldOrder
  ),
  galleryItems: sanitizeCollection<GalleryItem>(
    parsedData?.galleryItems,
    sanitizeGalleryItem
  ),
  settings:
    parsedData?.settings && typeof parsedData.settings === 'object'
      ? (parsedData.settings as AppSettings)
      : null,
});

// --- ASYNC LOADERS (Directly from Dexie) ---
export const loadOrders = async (): Promise<Order[]> => {
  try {
    return await db.orders.toArray();
  } catch {
    return [];
  }
};
export const loadNotes = async (): Promise<Note[]> => {
  try {
    return await db.notes.toArray();
  } catch {
    return [];
  }
};
export const loadEmployees = async (): Promise<Employee[]> => {
  try {
    return await db.employees.toArray();
  } catch {
    return [];
  }
};
export const loadInventory = async (): Promise<InventoryItem[]> => {
  try {
    return await db.inventory.toArray();
  } catch {
    return [];
  }
};
export const loadExpenses = async (): Promise<Expense[]> => {
  try {
    return await db.expenses.toArray();
  } catch {
    return [];
  }
};
export const loadSales = async (): Promise<SalesRecord[]> => {
  try {
    return await db.sales.toArray();
  } catch {
    return [];
  }
};
export const loadCustomers = async (): Promise<Customer[]> => {
  try {
    return await db.customers.toArray();
  } catch {
    return [];
  }
};

// --- ASYNC SAVERS (Robust Transactional Save using bulkPut to avoid duplicate key crashes) ---
export const saveOrders = async (orders: Order[]) => {
  const unique = dedupeById(orders);
  await db.transaction('rw', db.orders, async () => {
    await db.orders.clear();
    if (unique.length > 0) await db.orders.bulkPut(unique);
  });
};
export const saveNotes = async (notes: Note[]) => {
  const unique = dedupeById(notes);
  await db.transaction('rw', db.notes, async () => {
    await db.notes.clear();
    if (unique.length > 0) await db.notes.bulkPut(unique);
  });
};
export const saveEmployees = async (employees: Employee[]) => {
  const unique = dedupeById(employees);
  await db.transaction('rw', db.employees, async () => {
    await db.employees.clear();
    if (unique.length > 0) await db.employees.bulkPut(unique);
  });
};
export const saveInventory = async (items: InventoryItem[]) => {
  const unique = dedupeById(items);
  await db.transaction('rw', db.inventory, async () => {
    await db.inventory.clear();
    if (unique.length > 0) await db.inventory.bulkPut(unique);
  });
};
export const saveExpenses = async (items: Expense[]) => {
  const unique = dedupeById(items);
  await db.transaction('rw', db.expenses, async () => {
    await db.expenses.clear();
    if (unique.length > 0) await db.expenses.bulkPut(unique);
  });
};
export const saveSales = async (items: SalesRecord[]) => {
  const unique = dedupeById(items);
  await db.transaction('rw', db.sales, async () => {
    await db.sales.clear();
    if (unique.length > 0) await db.sales.bulkPut(unique);
  });
};
export const saveCustomers = async (items: Customer[]) => {
  const unique = dedupeById(items);
  await db.transaction('rw', db.customers, async () => {
    await db.customers.clear();
    if (unique.length > 0) await db.customers.bulkPut(unique);
  });
};
export const saveNotifications = async (items: AppNotification[]) => {
  const unique = dedupeById(items);
  await db.transaction('rw', db.notifications, async () => {
    await db.notifications.clear();
    if (unique.length > 0) await db.notifications.bulkPut(unique);
  });
};

export const saveHeldOrders = async (items: HeldOrder[]) => {
  const unique = dedupeById(items);
  await db.transaction('rw', db.heldOrders, async () => {
    await db.heldOrders.clear();
    if (unique.length > 0) await db.heldOrders.bulkPut(unique);
  });
};

export const loadHeldOrders = async (): Promise<HeldOrder[]> => {
  try {
    return await db.heldOrders.toArray();
  } catch {
    return [];
  }
};

export const loadGalleryItems = async (): Promise<GalleryItem[]> => {
  try {
    return await db.galleryItems.toArray();
  } catch {
    return [];
  }
};

export const saveGalleryItems = async (items: GalleryItem[]) => {
  const unique = dedupeById(items);
  await db.transaction('rw', db.galleryItems, async () => {
    await db.galleryItems.clear();
    if (unique.length > 0) {
      await db.galleryItems.bulkPut(unique);
    }
  });
};

// Settings (Kept in LocalStorage for sync boot)
export const loadSettings = loadFromLocal;
export const saveSettings = saveToLocal;

// --- AUDIT LOG MANAGEMENT ---
export const logActivity = (action: string, details: string) => {
  try {
    const entry: AuditLogEntry = {
      id: Date.now().toString(),
      action,
      details,
      timestamp: new Date().toISOString(),
      user: 'Admin',
    };
    const logs = getAuditLogs();
    const updatedLogs = [entry, ...logs].slice(0, 100);
    localStorage.setItem(AUDIT_LOG_KEY, JSON.stringify(updatedLogs));
  } catch (e) {
    console.error('Failed to log activity', e);
  }
};

export const getAuditLogs = (): AuditLogEntry[] => {
  try {
    const data = localStorage.getItem(AUDIT_LOG_KEY);
    return data ? JSON.parse(data) : [];
  } catch {
    return [];
  }
};

export const clearAuditLogs = () => {
  localStorage.removeItem(AUDIT_LOG_KEY);
};

export const mergeDatasets = (
  currentOrders: Order[],
  currentNotes: Note[],
  currentEmployees: Employee[],
  cloudData: {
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
  },
  currentInventory: InventoryItem[] = [],
  currentExpenses: Expense[] = [],
  currentSales: SalesRecord[] = [],
  currentCustomers: Customer[] = [],
  currentNotifications: AppNotification[] = [],
  currentHeldOrders: HeldOrder[] = [],
  currentSettings: AppSettings | null = null,
  currentGalleryItems: GalleryItem[] = []
) => {
  return mergeCloudDatasets(
    currentOrders,
    currentNotes,
    currentEmployees,
    cloudData,
    currentInventory,
    currentExpenses,
    currentSales,
    currentCustomers,
    currentNotifications,
    currentHeldOrders,
    currentSettings,
    currentGalleryItems
  );
};

export const exportData = async (
  orders: Order[],
  notes: Note[],
  employees: Employee[] = [],
  inventory: InventoryItem[] = [],
  expenses: Expense[] = [],
  sales: SalesRecord[] = [],
  customers: Customer[] = [],
  notifications: AppNotification[] = [],
  heldOrders: HeldOrder[] = [],
  settings: AppSettings | null = null,
  galleryItems: GalleryItem[] = []
): Promise<boolean> => {
  const activeSettings = settings || useAppStore.getState().settings;
  const currentAppName = activeSettings?.appName?.trim() || 'Andrew';
  const safeFilePrefix =
    currentAppName.replace(/[^\w\u0600-\u06FF\s-]/g, '_').trim() || 'Andrew';
  const now = new Date();
  const timePart = [
    String(now.getHours()).padStart(2, '0'),
    String(now.getMinutes()).padStart(2, '0'),
    String(now.getSeconds()).padStart(2, '0'),
  ].join('-');
  const timestamp = `${getLocalDateStamp(now)}_${timePart}`;

  const fullData = {
    version: 5,
    exportedAt: now.toISOString(),
    appName: currentAppName,
    platform: Capacitor.getPlatform() || 'web',
    counts: {
      orders: orders.length,
      notes: notes.length,
      employees: employees.length,
      inventory: inventory.length,
      expenses: expenses.length,
      sales: sales.length,
      customers: customers.length,
      notifications: notifications.length,
      heldOrders: heldOrders.length,
      galleryItems: galleryItems.length,
    },
    orders,
    notes,
    employees,
    inventory,
    expenses,
    sales,
    customers,
    notifications,
    heldOrders,
    galleryItems,
    settings: activeSettings,
  };

  const rawStr = JSON.stringify(fullData, null, 2);
  const shouldEncrypt = Boolean(
    activeSettings?.enableBackupEncryption &&
      activeSettings?.backupEncryptionKey?.trim()
  );
  const dataStr = shouldEncrypt
    ? await encryptData(rawStr, activeSettings!.backupEncryptionKey!.trim())
    : rawStr;

  const fileName = shouldEncrypt
    ? `${safeFilePrefix}_Backup_Encrypted_${timestamp}.txt`
    : `${safeFilePrefix}_Backup_${timestamp}.json`;

  const totalCoreRecords =
    orders.length +
    sales.length +
    inventory.length +
    customers.length +
    expenses.length +
    employees.length +
    notes.length +
    galleryItems.length;

  return saveFileCrossPlatform({
    content: dataStr,
    fileName,
    mimeType: shouldEncrypt
      ? 'text/plain;charset=utf-8;'
      : 'application/json;charset=utf-8;',
    extensions: shouldEncrypt ? ['txt', 'json'] : ['json'],
    description: `ملف نسخة ${currentAppName} الاحتياطية`,
    successTitle: 'تم التصدير بنجاح',
    successMessage: `تم تصدير ملف النسخة الاحتياطية بنجاح (${totalCoreRecords} سجل):\n${fileName}`,
    shareTitle: `تصدير بيانات ${currentAppName}`,
    shareText: `ملف النسخة الاحتياطية الكاملة لنظام ${currentAppName}`,
    shareDialogTitle: 'حفظ أو مشاركة ملف النسخة الاحتياطية',
    nativeReadyTitle: 'تم تجهيز النسخة الاحتياطية',
    nativeReadyMessage: `تم إنشاء ملف النسخة الاحتياطية بنجاح (${fileName}).\n\n• إجمالي السجلات: ${totalCoreRecords} سجل.\n\nهل تود مشاركة / إرسال الملف الآن؟`,
  });
};

export const exportOrder = async (order: Order): Promise<boolean> => {
  const dataStr = JSON.stringify([order], null, 2);
  const safeName =
    order.customerName.trim().replace(/[^\w\u0600-\u06FF\s-]/g, '_') || 'order';
  const fileName = `${safeName}.json`;

  return saveFileCrossPlatform({
    content: dataStr,
    fileName,
    mimeType: 'application/json;charset=utf-8;',
    extensions: ['json'],
    description: 'ملف طلب العميل',
    successTitle: 'نجاح التصدير',
    successMessage: `تم تصدير ملف ${fileName} بنجاح!`,
    shareTitle: 'تصدير طلب عميل',
    shareText: `ملف بيانات طلب العميل: ${order.customerName}`,
    shareDialogTitle: 'حفظ أو مشاركة ملف الطلب',
    nativeReadyTitle: 'تم تجهيز ملف الطلب',
    nativeReadyMessage: `تم تجهيز ملف الطلب للعميل: ${order.customerName}.\n\nهل تود مشاركة / إرسال الملف الآن؟`,
  });
};

export interface ImportedDataset {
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
  settings: AppSettings | null;
  summary?: {
    source: 'json' | 'csv' | 'encrypted';
    totalItems: number;
    fileName: string;
    fileSizeKb: number;
    detectedType?: string;
    exportedAt?: string;
    appName?: string;
    settingsIncluded?: boolean;
  };
}

const KNOWN_BACKUP_KEYS = [
  'orders',
  'notes',
  'employees',
  'inventory',
  'expenses',
  'sales',
  'customers',
  'notifications',
  'heldOrders',
  'galleryItems',
  'settings',
];

export const importData = (file: File): Promise<ImportedDataset> => {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = async (event) => {
      try {
        let rawContent = ((event.target?.result as string) || '')
          .replace(/^\uFEFF/, '')
          .trim();

        if (!rawContent) {
          reject(new Error('الملف المختار فارغ ولا يحتوي على أي بيانات.'));
          return;
        }

        const fileSizeKb = Math.max(1, Math.round(file.size / 1024));
        let wasEncrypted = false;

        // --- 1. Handle Encrypted Backup Text ---
        if (rawContent.startsWith('ENC:')) {
          wasEncrypted = true;
          const savedKey = useAppStore
            .getState()
            .settings?.backupEncryptionKey?.trim();
          let decryptedText: string | null = null;
          if (savedKey) {
            try {
              decryptedText = await decryptData(rawContent, savedKey);
            } catch {
              decryptedText = null;
            }
          }
          if (!decryptedText) {
            decryptedText = await new Promise<string | null>((resPrompt) => {
              useAppStore.getState().showDialog({
                title: 'النسخة الاحتياطية مشفرة',
                message:
                  'هذا الملف مشفر بكلمة مرور. أدخل مفتاح التشفير لفكه واستيراده:',
                inputType: 'password',
                confirmText: 'فك التشفير',
                onConfirm: async (pwd) => {
                  if (!pwd) {
                    resPrompt(null);
                    return;
                  }
                  try {
                    const out = await decryptData(rawContent, pwd);
                    resPrompt(out);
                  } catch {
                    resPrompt(null);
                  }
                },
                onCancel: () => resPrompt(null),
              });
            });
          }
          if (!decryptedText) {
            reject(
              new Error(
                'تعذر فك تشفير الملف. تأكد من صحة كلمة مرور التشفير.'
              )
            );
            return;
          }
          rawContent = decryptedText.replace(/^\uFEFF/, '').trim();
        }

        const looksLikeJson =
          rawContent.startsWith('{') || rawContent.startsWith('[');
        const isCsvFile =
          !looksLikeJson &&
          (file.name.toLowerCase().endsWith('.csv') ||
            rawContent.includes('\n') ||
            rawContent.includes(',') ||
            rawContent.includes(';'));

        // --- 2. Handle CSV Spreadsheets ---
        if (isCsvFile) {
          const csvRows = parseCSV(rawContent);
          if (csvRows.length === 0) {
            reject(
              new Error(
                'ملف CSV فارغ أو غير صالح للقراءة. تأكد من وجود صف عناوين وصف بيانات واحد على الأقل.'
              )
            );
            return;
          }

          const firstRow = csvRows[0];
          const keys = Object.keys(firstRow).map((k) => k.toLowerCase());
          const hasAnyKey = (...needles: string[]) =>
            keys.some((k) => needles.some((n) => k.includes(n)));

          // A. Sales CSV detection
          if (
            hasAnyKey(
              'رقم_الفاتورة',
              'الصافي_النهائي',
              'تاريخ_البيع',
              'تفاصيل_الأصناف',
              'netamount',
              'subtotal',
              'طريقة_الدفع'
            )
          ) {
            const sales = dedupeById(
              csvRows.map((r) => {
                const netAmount = parseNumericValue(
                  r['الصافي_النهائي_جم'] ||
                    r['الصافي_النهائي'] ||
                    r['netAmount'] ||
                    r['الإجمالي'],
                  0
                );
                const subtotal = parseNumericValue(
                  r['المجموع_قبل_الخصم_جم'] ||
                    r['المجموع_قبل_الخصم'] ||
                    r['subtotal'] ||
                    netAmount,
                  netAmount
                );
                const discount = parseNumericValue(
                  r['قيمة_الخصم_جم'] || r['الخصم'] || r['discount'],
                  0
                );
                const taxAmount = parseNumericValue(
                  r['الضريبة_جم'] || r['taxAmount'],
                  0
                );
                const profitRaw = r['الربح_المحقق_جم'] || r['profit'];
                const paymentsStr = r['طريقة_الدفع'] || r['payments'] || '';
                const parsedPayments = paymentsStr
                  .split('|')
                  .map((part) => part.trim())
                  .filter(Boolean)
                  .map((part) => {
                    const [m, amt] = part.split(':');
                    const method = (m || 'cash').trim().toLowerCase();
                    const validMethod =
                      method === 'card' ||
                      method === 'visa' ||
                      method === 'transfer' ||
                      method === 'credit'
                        ? method
                        : 'cash';
                    return {
                      method: validMethod as
                        | 'cash'
                        | 'card'
                        | 'visa'
                        | 'transfer'
                        | 'credit',
                      amount: parseNumericValue(amt, netAmount),
                    };
                  });

                return sanitizeSalesRecord({
                  id:
                    r['رقم_الفاتورة'] ||
                    r['ID'] ||
                    r['id'] ||
                    generateSafeId(),
                  date:
                    r['تاريخ_البيع'] ||
                    r['التاريخ'] ||
                    r['date'] ||
                    new Date().toISOString(),
                  customerName:
                    r['اسم_العميل'] || r['customerName'] || 'عميل نقدي',
                  customerPhone:
                    r['رقم_الهاتف'] || r['customerPhone'] || '',
                  subtotal,
                  totalAmount: subtotal,
                  discount,
                  taxAmount,
                  netAmount,
                  profit:
                    profitRaw !== undefined && profitRaw !== ''
                      ? parseNumericValue(profitRaw, 0)
                      : undefined,
                  isReturn:
                    (r['نوع_الفاتورة'] || '').includes('مرتجع') ||
                    r['isReturn'] === 'true',
                  payments:
                    parsedPayments.length > 0
                      ? parsedPayments
                      : [{ method: 'cash', amount: netAmount }],
                  items: [],
                });
              })
            );

            resolve({
              orders: [],
              notes: [],
              employees: [],
              inventory: [],
              expenses: [],
              sales,
              customers: [],
              notifications: [],
              heldOrders: [],
              galleryItems: [],
              settings: null,
              summary: {
                source: wasEncrypted ? 'encrypted' : 'csv',
                detectedType: 'جدول فواتير ومبيعات',
                totalItems: sales.length,
                fileName: file.name,
                fileSizeKb,
              },
            });
            return;
          }

          // B. Employees CSV detection
          if (
            hasAnyKey(
              'موظف',
              'employee',
              'الراتب',
              'salary',
              'تاريخ_الالتحاق',
              'سلف وخصومات'
            )
          ) {
            const employees = dedupeById(
              csvRows
                .map((r) => {
                  const name =
                    r['اسم_الموظف'] ||
                    r['الاسم'] ||
                    r['name'] ||
                    r['Employee'] ||
                    '';
                  const salary = parseNumericValue(
                    r['الراتب_الأساسي_جم'] ||
                      r['الراتب الأساسي'] ||
                      r['الراتب'] ||
                      r['salary'],
                    0
                  );
                  return sanitizeEmployee({
                    id:
                      r['كود_الموظف'] ||
                      r['ID'] ||
                      r['id'] ||
                      generateSafeId(),
                    name: name || 'موظف',
                    phone: r['رقم_الهاتف'] || r['الهاتف'] || r['phone'] || '',
                    salary,
                    joinDate:
                      r['تاريخ_الالتحاق'] ||
                      r['تاريخ الانضمام'] ||
                      r['joinDate'] ||
                      new Date().toISOString(),
                  });
                })
                .filter((emp) => emp.name && emp.name.trim().length > 0)
            );

            resolve({
              orders: [],
              notes: [],
              employees,
              inventory: [],
              expenses: [],
              sales: [],
              customers: [],
              notifications: [],
              heldOrders: [],
              galleryItems: [],
              settings: null,
              summary: {
                source: wasEncrypted ? 'encrypted' : 'csv',
                detectedType: 'جدول موظفين ورواتب',
                totalItems: employees.length,
                fileName: file.name,
                fileSizeKb,
              },
            });
            return;
          }

          // C. Notes CSV detection
          if (
            hasAnyKey('ملاحظة', 'عنوان_الملاحظة', 'تاريخ_التذكير', 'note') &&
            !hasAnyKey('طلب', 'order', 'عميل', 'customer')
          ) {
            const notes = dedupeById(
              csvRows.map((r) =>
                sanitizeNote({
                  id:
                    r['كود_الملاحظة'] ||
                    r['ID'] ||
                    r['id'] ||
                    generateSafeId(),
                  title:
                    r['عنوان_الملاحظة'] || r['العنوان'] || r['title'] || 'ملاحظة',
                  content: r['المحتوى'] || r['content'] || '',
                  reminderDate: r['تاريخ_التذكير'] || r['reminderDate'] || '',
                  isPinned: r['مثبتة'] === 'نعم' || r['isPinned'] === 'true',
                  tags: (r['الوسوم'] || '')
                    .split('|')
                    .map((t) => t.trim())
                    .filter(Boolean),
                  createdAt:
                    r['تاريخ_الإنشاء'] ||
                    r['createdAt'] ||
                    new Date().toISOString(),
                })
              )
            );

            resolve({
              orders: [],
              notes,
              employees: [],
              inventory: [],
              expenses: [],
              sales: [],
              customers: [],
              notifications: [],
              heldOrders: [],
              galleryItems: [],
              settings: null,
              summary: {
                source: wasEncrypted ? 'encrypted' : 'csv',
                detectedType: 'جدول ملاحظات',
                totalItems: notes.length,
                fileName: file.name,
                fileSizeKb,
              },
            });
            return;
          }

          // D. Inventory CSV detection
          if (
            hasAnyKey(
              'صنف',
              'item',
              'شراء',
              'sellingprice',
              'purchaseprice',
              'مخزون',
              'باركود'
            ) &&
            !hasAnyKey('رقم_الطلب', 'اسم_العميل', 'customername')
          ) {
            const inventory = dedupeById(
              csvRows
                .map((r) => {
                  const name =
                    r['اسم_الصنف'] ||
                    r['الصنف'] ||
                    r['name'] ||
                    r['Item'] ||
                    '';
                  const buyPrice = parseNumericValue(
                    r['سعر_الشراء_التكلفة_جم'] ||
                      r['سعر_الشراء'] ||
                      r['purchasePrice'] ||
                      r['التكلفة'],
                    0
                  );
                  const sellPrice = parseNumericValue(
                    r['سعر_البيع_جم'] ||
                      r['سعر_البيع'] ||
                      r['sellingPrice'] ||
                      r['السعر'],
                    0
                  );
                  const qtyRaw =
                    r['الكمية_المتوفرة'] ??
                    r['الكمية'] ??
                    r['stock'] ??
                    r['quantity'] ??
                    '';
                  const isService =
                    (r['نوع_الصنف'] || '').includes('خدمة') ||
                    String(qtyRaw).includes('خدمة') ||
                    r['isService'] === 'true';
                  const parsedQty =
                    qtyRaw === '' || isService
                      ? 0
                      : Math.max(0, Math.floor(parseNumericValue(qtyRaw, 0)));
                  const barcode =
                    r['الباركود'] || r['كود_الصنف'] || r['barcode'] || '';

                  return sanitizeInventoryItem({
                    id:
                      r['كود_الصنف'] ||
                      r['ID'] ||
                      r['id'] ||
                      generateSafeId(),
                    name: name || 'صنف مستورد',
                    baseBarcodePrefix: barcode,
                    category: r['التصنيف'] || r['category'] || 'general',
                    supplier:
                      r['اسم_المورد'] || r['المورد'] || r['supplier'] || '',
                    purchasePrice: buyPrice,
                    sellingPrice: sellPrice,
                    minStockLevel: Math.max(
                      0,
                      Math.floor(
                        parseNumericValue(
                          r['حد_الطلب_الأدنى'] || r['minStockLevel'],
                          3
                        )
                      )
                    ),
                    isService,
                    isDisabled:
                      (r['حالة_الصنف'] || '').includes('معطل') ||
                      r['isDisabled'] === 'true',
                    quantity: parsedQty,
                  });
                })
                .filter((i) => i.name && i.name !== 'صنف مستورد')
            );

            resolve({
              orders: [],
              notes: [],
              employees: [],
              inventory,
              expenses: [],
              sales: [],
              customers: [],
              notifications: [],
              heldOrders: [],
              galleryItems: [],
              settings: null,
              summary: {
                source: wasEncrypted ? 'encrypted' : 'csv',
                detectedType: 'جدول مخزون وأصناف',
                totalItems: inventory.length,
                fileName: file.name,
                fileSizeKb,
              },
            });
            return;
          }

          // E. Customers CSV detection
          if (
            hasAnyKey('عميل', 'customer') &&
            !hasAnyKey('طلب', 'order', 'سعر', 'price', 'عربون', 'deposit')
          ) {
            const customers = dedupeById(
              csvRows
                .map((r) => {
                  const name =
                    r['اسم_العميل'] ||
                    r['الاسم'] ||
                    r['name'] ||
                    r['Customer'] ||
                    '';
                  const phone =
                    r['رقم_الهاتف'] ||
                    r['الهاتف'] ||
                    r['phone'] ||
                    r['Phone'] ||
                    '';
                  return sanitizeCustomer({
                    id:
                      r['كود_العميل'] ||
                      r['ID'] ||
                      r['id'] ||
                      generateSafeId(),
                    name: name || 'عميل',
                    phone,
                    barcode:
                      r['كود_الباركود'] || r['الباركود'] || r['barcode'] || '',
                    notes: r['ملاحظات'] || r['notes'] || '',
                    createdAt:
                      r['تاريخ_التسجيل'] ||
                      r['createdAt'] ||
                      new Date().toISOString(),
                  });
                })
                .filter((c) => c.name || c.phone)
            );

            resolve({
              orders: [],
              notes: [],
              employees: [],
              inventory: [],
              expenses: [],
              sales: [],
              customers,
              notifications: [],
              heldOrders: [],
              galleryItems: [],
              settings: null,
              summary: {
                source: wasEncrypted ? 'encrypted' : 'csv',
                detectedType: 'جدول عملاء',
                totalItems: customers.length,
                fileName: file.name,
                fileSizeKb,
              },
            });
            return;
          }

          // F. Expenses CSV detection
          if (hasAnyKey('مصروف', 'expense', 'البيان', 'وسيلة الدفع')) {
            const expenses = dedupeById(
              csvRows
                .map((r) => {
                  const title =
                    r['عنوان_المصروف'] ||
                    r['البيان'] ||
                    r['العنوان'] ||
                    r['title'] ||
                    '';
                  const amount = Math.abs(
                    parseNumericValue(
                      r['المبلغ_جم'] || r['المبلغ'] || r['amount'],
                      0
                    )
                  );
                  const rawPay =
                    r['طريقة_السداد'] ||
                    r['وسيلة الدفع'] ||
                    r['paymentMethod'] ||
                    'cash';
                  const normalizedPay =
                    rawPay.includes('فيزا') || rawPay.toLowerCase().includes('visa')
                      ? 'visa'
                      : rawPay.includes('تحويل') ||
                        rawPay.toLowerCase().includes('transfer')
                      ? 'transfer'
                      : 'cash';

                  return sanitizeExpense({
                    id:
                      r['كود_المصروف'] ||
                      r['ID'] ||
                      r['id'] ||
                      generateSafeId(),
                    title: title || 'مصروف مستورد',
                    amount,
                    category: r['التصنيف'] || r['category'] || 'other',
                    date:
                      r['التاريخ'] || r['date'] || new Date().toISOString(),
                    paymentMethod: normalizedPay,
                  });
                })
                .filter((e) => e.title)
            );

            resolve({
              orders: [],
              notes: [],
              employees: [],
              inventory: [],
              expenses,
              sales: [],
              customers: [],
              notifications: [],
              heldOrders: [],
              galleryItems: [],
              settings: null,
              summary: {
                source: wasEncrypted ? 'encrypted' : 'csv',
                detectedType: 'جدول مصروفات',
                totalItems: expenses.length,
                fileName: file.name,
                fileSizeKb,
              },
            });
            return;
          }

          // G. Orders CSV detection (guarded against unrelated CSV headers)
          if (
            !hasAnyKey(
              'طلب',
              'order',
              'عميل',
              'customer',
              'هاتف',
              'phone',
              'سعر',
              'price',
              'عربون',
              'deposit',
              'حالة'
            )
          ) {
            reject(
              new Error(
                'لم يتم التعرف على أعمدة ملف CSV. تأكد من أن الملف مُصدر من النظام أو يحتوي على أعمدة الطلبات أو المبيعات أو المخزون أو العملاء أو المصروفات أو الموظفين.'
              )
            );
            return;
          }

          const orders = dedupeById(
            csvRows
              .map((r) => {
                const customerName =
                  r['اسم_العميل'] ||
                  r['العميل'] ||
                  r['customerName'] ||
                  r['Customer'] ||
                  r['الاسم'] ||
                  '';
                const price =
                  r['السعر_الإجمالي_جم'] ||
                  r['السعر_الإجمالي'] ||
                  r['السعر'] ||
                  r['price'] ||
                  '';
                const deposit =
                  r['العربون_المدفوع_جم'] ||
                  r['العربون'] ||
                  r['deposit'] ||
                  '';
                const discount =
                  r['الخصم_جم'] || r['الخصم'] || r['discount'] || '';

                return sanitizeOrder({
                  id:
                    r['رقم_الطلب'] ||
                    r['ID'] ||
                    r['id'] ||
                    generateSafeId(),
                  customerName: customerName || 'عميل غير معروف',
                  phone: r['رقم_الهاتف'] || r['الهاتف'] || r['phone'] || '',
                  orderType:
                    r['نوع_الطلب'] || r['orderType'] || OrderType.SUIT,
                  price:
                    price !== '' ? String(parseNumericValue(price, 0)) : '',
                  deposit:
                    deposit !== '' ? String(parseNumericValue(deposit, 0)) : '',
                  discount:
                    discount !== ''
                      ? String(parseNumericValue(discount, 0))
                      : '',
                  receivedDate:
                    r['تاريخ_الاستلام'] ||
                    r['receivedDate'] ||
                    getLocalDateStamp(),
                  deliveryDate: r['تاريخ_التسليم'] || r['deliveryDate'] || '',
                  appointmentTime:
                    r['وقت_الموعد'] || r['appointmentTime'] || '',
                  status:
                    r['حالة_الطلب'] || r['status'] || OrderStatus.PENDING,
                  piecesCount: Math.max(
                    1,
                    Math.floor(
                      parseNumericValue(
                        r['عدد_القطع'] || r['piecesCount'],
                        1
                      )
                    )
                  ),
                  isUrgent: r['طلب_عاجل'] === 'نعم' || r['isUrgent'] === 'true',
                  assigneeId: r['المسؤول'] || r['assigneeId'] || undefined,
                  measurements: {
                    notes: r['ملاحظات_المقاسات'] || r['ملاحظات'] || '',
                  },
                });
              })
              .filter((o) => o.customerName)
          );

          resolve({
            orders,
            notes: [],
            employees: [],
            inventory: [],
            expenses: [],
            sales: [],
            customers: [],
            notifications: [],
            heldOrders: [],
            galleryItems: [],
            settings: null,
            summary: {
              source: wasEncrypted ? 'encrypted' : 'csv',
              detectedType: 'جدول طلبات',
              totalItems: orders.length,
              fileName: file.name,
              fileSizeKb,
            },
          });
          return;
        }

        // --- 3. Handle JSON Datasets ---
        let parsed: any;
        try {
          parsed = JSON.parse(rawContent);
        } catch {
          reject(
            new Error(
              'فشل تحليل محتوى الملف: تأكد من أن الملف بصيغة JSON أو CSV سليمة وغير تالفة.'
            )
          );
          return;
        }

        const sourceKind: 'json' | 'encrypted' = wasEncrypted
          ? 'encrypted'
          : 'json';

        // A. Single Array JSON (detect collection accurately)
        if (Array.isArray(parsed)) {
          if (parsed.length === 0) {
            resolve({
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
              settings: null,
              summary: {
                source: sourceKind,
                detectedType: 'قائمة فارغة',
                totalItems: 0,
                fileName: file.name,
                fileSizeKb,
              },
            });
            return;
          }

          const sample =
            parsed.find((item) => item && typeof item === 'object') || {};

          if (
            sample.sellingPrice !== undefined ||
            sample.purchasePrice !== undefined ||
            sample.minStockLevel !== undefined
          ) {
            const inventory = dedupeById(
              parsed.filter((d) => d && typeof d === 'object').map(sanitizeInventoryItem)
            );
            resolve({
              orders: [],
              notes: [],
              employees: [],
              inventory,
              expenses: [],
              sales: [],
              customers: [],
              notifications: [],
              heldOrders: [],
              galleryItems: [],
              settings: null,
              summary: {
                source: sourceKind,
                detectedType: 'مخزون وأصناف',
                totalItems: inventory.length,
                fileName: file.name,
                fileSizeKb,
              },
            });
            return;
          }

          if (
            sample.salary !== undefined ||
            sample.joinDate !== undefined ||
            sample.payrollHistory !== undefined
          ) {
            const employees = dedupeById(
              parsed.filter((d) => d && typeof d === 'object').map(sanitizeEmployee)
            );
            resolve({
              orders: [],
              notes: [],
              employees,
              inventory: [],
              expenses: [],
              sales: [],
              customers: [],
              notifications: [],
              heldOrders: [],
              galleryItems: [],
              settings: null,
              summary: {
                source: sourceKind,
                detectedType: 'موظفين',
                totalItems: employees.length,
                fileName: file.name,
                fileSizeKb,
              },
            });
            return;
          }

          if (
            sample.totalAmount !== undefined ||
            sample.netAmount !== undefined ||
            sample.payments !== undefined
          ) {
            const sales = dedupeById(
              parsed.filter((d) => d && typeof d === 'object').map(sanitizeSalesRecord)
            );
            resolve({
              orders: [],
              notes: [],
              employees: [],
              inventory: [],
              expenses: [],
              sales,
              customers: [],
              notifications: [],
              heldOrders: [],
              galleryItems: [],
              settings: null,
              summary: {
                source: sourceKind,
                detectedType: 'فواتير ومبيعات',
                totalItems: sales.length,
                fileName: file.name,
                fileSizeKb,
              },
            });
            return;
          }

          if (
            sample.amount !== undefined &&
            sample.title !== undefined &&
            sample.orderType === undefined &&
            sample.salary === undefined
          ) {
            const expenses = dedupeById(
              parsed.filter((d) => d && typeof d === 'object').map(sanitizeExpense)
            );
            resolve({
              orders: [],
              notes: [],
              employees: [],
              inventory: [],
              expenses,
              sales: [],
              customers: [],
              notifications: [],
              heldOrders: [],
              galleryItems: [],
              settings: null,
              summary: {
                source: sourceKind,
                detectedType: 'مصروفات',
                totalItems: expenses.length,
                fileName: file.name,
                fileSizeKb,
              },
            });
            return;
          }

          if (
            sample.phone !== undefined &&
            sample.name !== undefined &&
            sample.orderType === undefined &&
            sample.salary === undefined &&
            sample.sellingPrice === undefined &&
            sample.totalAmount === undefined &&
            sample.amount === undefined
          ) {
            const customers = dedupeById(
              parsed.filter((d) => d && typeof d === 'object').map(sanitizeCustomer)
            );
            resolve({
              orders: [],
              notes: [],
              employees: [],
              inventory: [],
              expenses: [],
              sales: [],
              customers,
              notifications: [],
              heldOrders: [],
              galleryItems: [],
              settings: null,
              summary: {
                source: sourceKind,
                detectedType: 'عملاء',
                totalItems: customers.length,
                fileName: file.name,
                fileSizeKb,
              },
            });
            return;
          }

          if (
            sample.originalImage !== undefined ||
            sample.processedImage !== undefined
          ) {
            const galleryItems = dedupeById(
              parsed.filter((d) => d && typeof d === 'object').map(sanitizeGalleryItem)
            );
            resolve({
              orders: [],
              notes: [],
              employees: [],
              inventory: [],
              expenses: [],
              sales: [],
              customers: [],
              notifications: [],
              heldOrders: [],
              galleryItems,
              settings: null,
              summary: {
                source: sourceKind,
                detectedType: 'معرض الصور',
                totalItems: galleryItems.length,
                fileName: file.name,
                fileSizeKb,
              },
            });
            return;
          }

          if (
            sample.checklistItems !== undefined ||
            sample.audioRecordings !== undefined ||
            (sample.title !== undefined &&
              sample.content !== undefined &&
              sample.orderType === undefined &&
              sample.amount === undefined)
          ) {
            const notes = dedupeById(
              parsed.filter((d) => d && typeof d === 'object').map(sanitizeNote)
            );
            resolve({
              orders: [],
              notes,
              employees: [],
              inventory: [],
              expenses: [],
              sales: [],
              customers: [],
              notifications: [],
              heldOrders: [],
              galleryItems: [],
              settings: null,
              summary: {
                source: sourceKind,
                detectedType: 'ملاحظات',
                totalItems: notes.length,
                fileName: file.name,
                fileSizeKb,
              },
            });
            return;
          }

          const orders = validateOrders(parsed);
          resolve({
            orders,
            notes: [],
            employees: [],
            inventory: [],
            expenses: [],
            sales: [],
            customers: [],
            notifications: [],
            heldOrders: [],
            galleryItems: [],
            settings: null,
            summary: {
              source: sourceKind,
              detectedType: 'طلبات',
              totalItems: orders.length,
              fileName: file.name,
              fileSizeKb,
            },
          });
          return;
        }

        // B. Full Backup Object JSON
        if (typeof parsed === 'object' && parsed !== null) {
          const hasKnownStructure = KNOWN_BACKUP_KEYS.some((k) => k in parsed);
          if (!hasKnownStructure) {
            reject(
              new Error(
                'ملف JSON لا يحتوي على بنية بيانات معروفة للنظام (طلبات، مخزون، مبيعات، عملاء، أو إعدادات).'
              )
            );
            return;
          }

          const sanitized = sanitizeDataset(parsed);
          const totalItems =
            sanitized.orders.length +
            sanitized.notes.length +
            sanitized.employees.length +
            sanitized.inventory.length +
            sanitized.expenses.length +
            sanitized.sales.length +
            sanitized.customers.length +
            sanitized.galleryItems.length;

          resolve({
            ...sanitized,
            summary: {
              source: sourceKind,
              detectedType: 'نسخة احتياطية شاملة',
              totalItems,
              fileName: file.name,
              fileSizeKb,
              exportedAt: parsed.exportedAt || parsed.timestamp,
              appName: parsed.appName,
              settingsIncluded: Boolean(sanitized.settings),
            },
          });
        } else {
          reject(
            new Error(
              'صيغة الملف غير مدعومة (يجب أن يكون ملف JSON أو CSV أو ملف مشفر).'
            )
          );
        }
      } catch (e: any) {
        reject(e);
      }
    };
    reader.onerror = () =>
      reject(new Error('حدث خطأ أثناء قراءة الملف من الجهاز.'));
    reader.readAsText(file, 'UTF-8');
  });
};

export const archiveOldData = async (
  orders: Order[],
  sales: SalesRecord[],
  dateThreshold: Date
): Promise<{ archivedOrders: Order[]; archivedSales: SalesRecord[]; count: number }> => {
  const oldOrders = orders.filter(
    (o) =>
      (o.status === OrderStatus.COMPLETED || o.status === OrderStatus.DELIVERED) &&
      new Date(o.receivedDate) < dateThreshold &&
      !o.isDeleted
  );

  const oldSales = sales.filter(
    (s) => new Date(s.date) < dateThreshold && !s.isDeleted
  );

  const count = oldOrders.length + oldSales.length;
  if (count === 0) return { archivedOrders: [], archivedSales: [], count: 0 };

  const archiveData = {
    version: 1,
    archivedAt: new Date().toISOString(),
    orders: oldOrders,
    sales: oldSales,
  };

  const dataStr = JSON.stringify(archiveData, null, 2);
  const fileName = `Andrew_Archive_${getLocalDateStamp(dateThreshold)}.json`;

  if (Capacitor.isNativePlatform()) {
    try {
      await Filesystem.requestPermissions().catch(() => {});

      await Filesystem.writeFile({
        path: fileName,
        data: dataStr,
        directory: Directory.Cache,
        encoding: Encoding.UTF8,
      });

      const { uri } = await Filesystem.getUri({
        path: fileName,
        directory: Directory.Cache,
      });

      useAppStore.getState().showDialog({
        title: 'تمت الأرشفة بنجاح',
        message: `تم أرشفة البيانات وتجهيز ملف الأرشيف (${fileName}).\n\nهل تود مشاركة / إرسال ملف الأرشيف الآن؟`,
        variant: 'success',
        confirmText: 'نعم، مشاركة',
        cancelText: 'إغلاق',
        showCancel: true,
        onConfirm: async () => {
          try {
            await Share.share({
              title: 'أرشفة بيانات أندرو',
              url: uri,
              dialogTitle: 'حفظ ملف الأرشفة',
            });
          } catch (shareErr) {
            console.log('Sharing canceled or failed', shareErr);
          }
        },
      });
    } catch (e: any) {
      if (
        e.message?.includes('canceled') ||
        e.message?.includes('cancelled') ||
        e.name === 'AbortError'
      ) {
        return { archivedOrders: [], archivedSales: [], count: 0 };
      }
      throw new Error('فشل حفظ ملف الأرشيف على الجهاز.');
    }
  } else {
    try {
      const blob = new Blob([dataStr], { type: 'application/json;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = fileName;
      link.style.visibility = 'hidden';
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      setTimeout(() => URL.revokeObjectURL(url), 1500);
    } catch (err) {
      console.error('Web archive download failed', err);
      throw new Error('فشل تصدير ملف الأرشيف.');
    }
  }

  return { archivedOrders: oldOrders, archivedSales: oldSales, count };
};

export const runDatabaseHealthCheck = (
  orders: Order[],
  inventory: InventoryItem[],
  sales: SalesRecord[],
  customers: Customer[]
) => {
  const issues: string[] = [];
  let fixedOrders = 0;
  let fixedInventory = 0;

  const validStatuses = new Set(Object.values(OrderStatus));
  orders.forEach((order) => {
    if (order.isDeleted) return;
    if (!validStatuses.has(order.status)) {
      order.status = OrderStatus.PENDING;
      fixedOrders++;
      issues.push(
        `تم تصحيح حالة الطلب غير الصالحة للعميل: ${order.customerName}`
      );
    }
    const parsedPrice = Number(order.price || 0);
    if (Number.isNaN(parsedPrice) || parsedPrice < 0) {
      order.price = '0';
      fixedOrders++;
      issues.push(
        `تم تصحيح قيمة السعر في طلب العميل: ${order.customerName}`
      );
    }
    if (!order.lastModified) {
      order.lastModified = new Date().toISOString();
      fixedOrders++;
    }
  });

  inventory.forEach((item) => {
    if (item.isDeleted || item.isService) return;
    let itemHadIssue = false;
    const normalizedInstances = (item.instances || []).map((inst, idx) => {
      const normalizedStatus = inst.status === 'sold' ? 'sold' : 'available';
      if (inst.status !== 'sold' && inst.status !== 'available') {
        itemHadIssue = true;
      }
      return {
        ...inst,
        serial: inst.serial ?? idx + 1,
        status: normalizedStatus as 'available' | 'sold',
      };
    });
    if (itemHadIssue) {
      item.instances = normalizedInstances;
      issues.push(`تم تصحيح تضارب وحدات مخزون: ${item.name}`);
      fixedInventory++;
    }
  });

  const knownPhones = new Set(
    customers.filter((c) => !c.isDeleted && c.phone).map((c) => c.phone.trim())
  );
  let missingCustomerLinks = 0;
  sales.forEach((s) => {
    if (
      !s.isDeleted &&
      s.customerPhone &&
      !knownPhones.has(s.customerPhone.trim())
    ) {
      missingCustomerLinks++;
    }
  });
  if (missingCustomerLinks > 0) {
    issues.push(
      `تنبيه: توجد ${missingCustomerLinks} فواتير مبيعات بأرقام هواتف غير مسجلة في دليل العملاء.`
    );
  }

  return { issues, fixedCount: fixedOrders + fixedInventory };
};
