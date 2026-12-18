import {
  Order,
  SalesRecord,
  InventoryItem,
  Customer,
  Expense,
  Employee,
  Note,
} from "../types";
import { useAppStore } from "../store/useAppStore";
import { Capacitor } from "@capacitor/core";
import { Filesystem, Directory, Encoding } from "@capacitor/filesystem";
import { Share } from "@capacitor/share";
import { isElectron, getIpcRenderer } from "./platformService";

/**
 * Normalizes Arabic/Persian numerals (٠-٩, ۰-۹) and Arabic decimal marks (٫) to ASCII.
 */
export const normalizeDigits = (val: unknown): string => {
  if (val === null || val === undefined) return "";
  return String(val)
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/٫/g, ".")
    .replace(/٬/g, "");
};

/**
 * Parses numeric values cleanly from localized CSV strings (e.g., "١,٢٥٠.٥٠ ج.م").
 */
export const parseNumericValue = (val: unknown, fallback = 0): number => {
  if (typeof val === "number") return Number.isFinite(val) ? val : fallback;
  const normalized = normalizeDigits(val)
    .replace(/,/g, "")
    .replace(/[^\d.-]/g, "")
    .trim();
  if (!normalized || normalized === "-" || normalized === ".") return fallback;
  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : fallback;
};

/**
 * Returns local calendar date stamp YYYY-MM-DD (avoids UTC off-by-one midnight shift).
 */
export const getLocalDateStamp = (date: Date = new Date()): string => {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
};

/**
 * Escapes a cell value for standard CSV formatting (RFC 4180).
 */
const escapeCSVValue = (val: unknown): string => {
  if (val === null || val === undefined) return '""';
  if (typeof val === "number" || typeof val === "boolean") return String(val);
  const str = typeof val === "object" ? JSON.stringify(val) : String(val);
  return `"${str.replace(/"/g, '""')}"`;
};

/**
 * Converts array of objects to UTF-8 CSV string with Excel UTF-8 Byte Order Mark (BOM).
 */
export const convertToCSV = (dataRows: Array<Record<string, unknown>>): string => {
  if (!Array.isArray(dataRows) || dataRows.length === 0) return "\uFEFF";

  const headerSet = new Set<string>();
  dataRows.forEach((row) => {
    if (row && typeof row === "object") {
      Object.keys(row).forEach((k) => headerSet.add(k));
    }
  });
  const headers = Array.from(headerSet);
  if (headers.length === 0) return "\uFEFF";

  const headerLine = headers.map(escapeCSVValue).join(",");
  const rows = dataRows.map((row) =>
    headers.map((h) => escapeCSVValue(row?.[h])).join(",")
  );

  return "\uFEFF" + [headerLine, ...rows].join("\r\n");
};

/**
 * Detects whether a CSV header line uses comma (,), semicolon (;), or tab (\t).
 */
const detectCSVDelimiter = (sampleText: string): "," | ";" | "\t" => {
  let commas = 0;
  let semicolons = 0;
  let tabs = 0;
  let inQuotes = false;

  for (let i = 0; i < sampleText.length; i++) {
    const ch = sampleText[i];
    if (ch === '"') {
      if (inQuotes && sampleText[i + 1] === '"') {
        i++;
      } else {
        inQuotes = !inQuotes;
      }
      continue;
    }
    if (!inQuotes) {
      if (ch === "\r" || ch === "\n") break;
      if (ch === ",") commas++;
      else if (ch === ";") semicolons++;
      else if (ch === "\t") tabs++;
    }
  }

  if (semicolons > commas && semicolons >= tabs) return ";";
  if (tabs > commas && tabs > semicolons) return "\t";
  return ",";
};

/**
 * Robust CSV parser that handles quotes, escaped quotes, multiline values, BOM, and [, ; \t] delimiters.
 */
export const parseCSV = (csvText: string): Array<Record<string, string>> => {
  if (!csvText || typeof csvText !== "string") return [];
  const clean = csvText.replace(/^\uFEFF/, "").trim();
  if (!clean) return [];

  const delimiter = detectCSVDelimiter(clean);
  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentCell = "";
  let inQuotes = false;

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    const nextCh = clean[i + 1];

    if (inQuotes) {
      if (ch === '"') {
        if (nextCh === '"') {
          currentCell += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        currentCell += ch;
      }
    } else {
      if (ch === '"') {
        inQuotes = true;
      } else if (ch === delimiter) {
        currentRow.push(currentCell.trim());
        currentCell = "";
      } else if (ch === "\r") {
        if (nextCh === "\n") i++;
        currentRow.push(currentCell.trim());
        rows.push(currentRow);
        currentRow = [];
        currentCell = "";
      } else if (ch === "\n") {
        currentRow.push(currentCell.trim());
        rows.push(currentRow);
        currentRow = [];
        currentCell = "";
      } else {
        currentCell += ch;
      }
    }
  }

  if (currentCell.length > 0 || currentRow.length > 0) {
    currentRow.push(currentCell.trim());
    rows.push(currentRow);
  }

  if (rows.length < 2) return [];
  const headers = rows[0]
    .map((h) => h.replace(/^["']|["']$/g, "").trim())
    .filter((h, idx, arr) => h.length > 0 || idx < arr.length - 1);

  if (headers.length === 0) return [];

  const parsedObjects: Array<Record<string, string>> = [];

  for (let r = 1; r < rows.length; r++) {
    const row = rows[r];
    if (row.length === 0 || row.every((cell) => !cell || !cell.trim())) continue;
    const item: Record<string, string> = {};
    headers.forEach((h, idx) => {
      if (!h) return;
      item[h] =
        row[idx] !== undefined ? row[idx].replace(/^["']|["']$/g, "").trim() : "";
    });
    if (Object.values(item).some((v) => v !== "")) {
      parsedObjects.push(item);
    }
  }

  return parsedObjects;
};

export interface CrossPlatformSaveOptions {
  content: string;
  fileName: string;
  mimeType: string;
  extensions: string[];
  description: string;
  successTitle?: string;
  successMessage?: string;
  shareTitle?: string;
  shareText?: string;
  shareDialogTitle?: string;
  nativeReadyTitle?: string;
  nativeReadyMessage?: string;
}

/**
 * Universal file saver supporting Electron (native disk dialog), Capacitor (Share Sheet/Cache), and Web (Blob download).
 */
export const saveFileCrossPlatform = async (
  options: CrossPlatformSaveOptions
): Promise<boolean> => {
  const settings = useAppStore.getState().settings;
  const currentAppName = settings?.appName?.trim() || "Andrew";
  const {
    content,
    fileName,
    mimeType,
    extensions,
    description,
    successTitle = "نجاح التصدير",
    successMessage = `تم تصدير ملف ${fileName} بنجاح!`,
    shareTitle = `تصدير بيانات ${currentAppName}`,
    shareText = `ملف بيانات مستخرج: ${fileName}`,
    shareDialogTitle = "حفظ أو مشاركة الملف",
    nativeReadyTitle = "تم تجهيز الملف",
    nativeReadyMessage = `تم إنشاء الملف بنجاح (${fileName}).\n\nهل تود مشاركة أو حفظ الملف الآن؟`,
  } = options;

  if (isElectron()) {
    try {
      const ipcRenderer = getIpcRenderer();
      if (ipcRenderer) {
        const filePath = await ipcRenderer.invoke("save-file-disk", {
          data: content,
          name: fileName,
          extensions,
          description,
        });
        if (filePath) {
          useAppStore.getState().showDialog({
            title: successTitle,
            message: `تم حفظ الملف بنجاح في:\n${filePath}`,
            variant: "success",
          });
          return true;
        }
        return false;
      }
    } catch (err) {
      console.error("Electron file save failed:", err);
      useAppStore.getState().showDialog({
        title: "خطأ",
        message: "فشل حفظ الملف على جهاز الكمبيوتر.",
        variant: "danger",
      });
      return false;
    }
  }

  if (Capacitor.isNativePlatform()) {
    try {
      await Filesystem.requestPermissions().catch(() => {});
      await Filesystem.writeFile({
        path: fileName,
        data: content,
        directory: Directory.Cache,
        encoding: Encoding.UTF8,
      });

      const { uri } = await Filesystem.getUri({
        path: fileName,
        directory: Directory.Cache,
      });

      useAppStore.getState().showDialog({
        title: nativeReadyTitle,
        message: nativeReadyMessage,
        variant: "success",
        confirmText: "نعم، مشاركة",
        cancelText: "إغلاق",
        showCancel: true,
        onConfirm: async () => {
          try {
            await Share.share({
              title: shareTitle,
              text: shareText,
              url: uri,
              dialogTitle: shareDialogTitle,
            });
          } catch (shareErr) {
            console.log("Sharing canceled or dismissed", shareErr);
          }
        },
      });
      return true;
    } catch (e: any) {
      if (
        e?.message?.includes("canceled") ||
        e?.message?.includes("cancelled") ||
        e?.name === "AbortError"
      ) {
        return false;
      }
      console.error("Native file save failed:", e);
      useAppStore.getState().showDialog({
        title: "خطأ",
        message: "فشل حفظ الملف على ذاكرة الجهاز.",
        variant: "danger",
      });
      return false;
    }
  }

  try {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.download = fileName;
    link.href = url;
    link.style.visibility = "hidden";
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    // Defer revocation so browsers and WebViews finish reading the blob before cleanup
    setTimeout(() => URL.revokeObjectURL(url), 1500);
    useAppStore.getState().showDialog({
      title: successTitle,
      message: successMessage,
      variant: "success",
    });
    return true;
  } catch (err) {
    console.error("Web file download failed:", err);
    useAppStore.getState().showDialog({
      title: "خطأ",
      message: "فشل تصدير الملف من المتصفح.",
      variant: "danger",
    });
    return false;
  }
};

/**
 * Universal CSV saver supporting Electron, Capacitor, and Web.
 */
export const downloadCSV = async (
  csvContent: string,
  fileName: string
): Promise<boolean> => {
  const settings = useAppStore.getState().settings;
  const currentAppName = settings?.appName?.trim() || "Andrew";
  return saveFileCrossPlatform({
    content: csvContent,
    fileName,
    mimeType: "text/csv;charset=utf-8;",
    extensions: ["csv"],
    description: `ملف بيانات ${currentAppName} (CSV)`,
    successTitle: "نجاح التصدير",
    successMessage: `تم تصدير ملف ${fileName} بنجاح!`,
    shareTitle: `تصدير بيانات ${currentAppName}`,
    shareText: `ملف بيانات مستخرج: ${fileName}`,
    shareDialogTitle: "حفظ أو مشاركة ملف البيانات",
    nativeReadyTitle: "تم تجهيز ملف البيانات",
    nativeReadyMessage: `تم إنشاء ملف CSV بنجاح (${fileName}).\n\nهل تود مشاركة أو إرسال الملف الآن؟`,
  });
};

/**
 * 1. Export Orders to CSV with clear headers
 */
export const exportOrdersToCSV = async (orders: Order[]): Promise<boolean> => {
  const activeOrders = orders.filter((o) => !o.isDeleted);
  if (activeOrders.length === 0) {
    useAppStore.getState().showDialog({
      title: "لا توجد بيانات",
      message: "لا توجد طلبات لتصديرها حالياً.",
      variant: "info",
    });
    return false;
  }

  const dateStamp = getLocalDateStamp();
  const rows = activeOrders.map((o) => {
    const priceNum = parseNumericValue(o.price, 0);
    const depNum = parseNumericValue(o.deposit, 0);
    const discNum = parseNumericValue(o.discount, 0);
    const remNum = Math.max(0, priceNum - depNum - discNum);

    return {
      "رقم_الطلب": o.id,
      "اسم_العميل": o.customerName || "عميل غير معروف",
      "نوع_الطلب": o.orderType || "طقم (بنطلون وقميص)",
      "رقم_الهاتف": o.phone || "",
      "السعر_الإجمالي_جم": priceNum,
      "العربون_المدفوع_جم": depNum,
      "الخصم_جم": discNum,
      "المتبقي_جم": remNum,
      "تاريخ_الاستلام": o.receivedDate || "",
      "تاريخ_التسليم": o.deliveryDate || "",
      "وقت_الموعد": o.appointmentTime || "",
      "حالة_الطلب": o.status || "قيد الانتظار",
      "عدد_القطع": o.piecesCount ?? 1,
      "طلب_عاجل": o.isUrgent ? "نعم" : "لا",
      "المسؤول": o.assigneeId || "",
      "ملاحظات_المقاسات": o.measurements?.notes || "",
    };
  });

  return downloadCSV(convertToCSV(rows), `Orders_${dateStamp}.csv`);
};

/**
 * 2. Export Sales to CSV with detailed billing and payment breakdown
 */
export const exportSalesToCSV = async (sales: SalesRecord[]): Promise<boolean> => {
  const activeSales = sales.filter((s) => !s.isDeleted);
  if (activeSales.length === 0) {
    useAppStore.getState().showDialog({
      title: "لا توجد بيانات",
      message: "لا توجد مبيعات لتصديرها حالياً.",
      variant: "info",
    });
    return false;
  }

  const dateStamp = getLocalDateStamp();
  const rows = activeSales.map((s) => {
    const paymentMethods = Array.isArray(s.payments)
      ? s.payments.map((p) => `${p.method}:${p.amount}`).join(" | ")
      : "cash";

    const itemsSummary = Array.isArray(s.items)
      ? s.items.map((i) => `${i.itemName} (×${i.quantity})`).join(" + ")
      : "";

    return {
      "رقم_الفاتورة": s.id,
      "تاريخ_البيع": s.date || "",
      "اسم_العميل": s.customerName || "عميل نقدي",
      "رقم_الهاتف": s.customerPhone || "",
      "المجموع_قبل_الخصم_جم": s.subtotal ?? s.totalAmount,
      "قيمة_الخصم_جم": s.discount || 0,
      "الضريبة_جم": s.taxAmount || 0,
      "الصافي_النهائي_جم": s.netAmount || 0,
      "طريقة_الدفع": paymentMethods,
      "الربح_المحقق_جم": s.profit ?? "",
      "نوع_الفاتورة": s.isReturn ? "فاتورة مرتجع" : "بيع مكتمل",
      "عدد_الأصناف": s.items?.length || 0,
      "تفاصيل_الأصناف": itemsSummary,
    };
  });

  return downloadCSV(convertToCSV(rows), `Sales_${dateStamp}.csv`);
};

/**
 * 3. Export Inventory to CSV with cost, price, profit margin, and stock levels
 */
export const exportInventoryToCSV = async (
  inventory: InventoryItem[]
): Promise<boolean> => {
  const activeItems = inventory.filter((i) => !i.isDeleted);
  if (activeItems.length === 0) {
    useAppStore.getState().showDialog({
      title: "لا توجد بيانات",
      message: "لا توجد أصناف مخزون لتصديرها حالياً.",
      variant: "info",
    });
    return false;
  }

  const dateStamp = getLocalDateStamp();
  const rows = activeItems.map((i) => {
    const stockQty = i.isService
      ? "خدمة"
      : Array.isArray(i.instances)
      ? i.instances.filter((x) => x.status === "available").length
      : 0;

    const profitMargin = Math.max(
      0,
      (i.sellingPrice || 0) - (i.purchasePrice || 0)
    );

    return {
      "كود_الصنف": i.id,
      "اسم_الصنف": i.name || "صنف غير معروف",
      "الباركود": i.baseBarcodePrefix || "",
      "التصنيف": i.category || "general",
      "اسم_المورد": i.supplier || "",
      "سعر_الشراء_التكلفة_جم": i.purchasePrice || 0,
      "سعر_البيع_جم": i.sellingPrice || 0,
      "هامش_الربح_المتوقع_جم": profitMargin,
      "الكمية_المتوفرة": stockQty,
      "حد_الطلب_الأدنى": i.minStockLevel ?? 3,
      "نوع_الصنف": i.isService ? "خدمة غير ملموسة" : "صنف ملموس",
      "حالة_الصنف": i.isDisabled ? "معطل / موقوف" : "نشط",
    };
  });

  return downloadCSV(convertToCSV(rows), `Inventory_${dateStamp}.csv`);
};

/**
 * 4. Export Customers to CSV with phones, notes, and registration date
 */
export const exportCustomersToCSV = async (
  customers: Customer[],
  orders: Order[] = []
): Promise<boolean> => {
  const activeCustomers = customers.filter((c) => !c.isDeleted);
  if (activeCustomers.length === 0) {
    useAppStore.getState().showDialog({
      title: "لا توجد بيانات",
      message: "لا يوجد عملاء لتصديرهم حالياً.",
      variant: "info",
    });
    return false;
  }

  const dateStamp = getLocalDateStamp();
  const ordersCountMap = new Map<string, number>();
  orders.forEach((o) => {
    if (!o.isDeleted && o.phone) {
      const normalized = o.phone.trim();
      ordersCountMap.set(normalized, (ordersCountMap.get(normalized) || 0) + 1);
    }
  });

  const rows = activeCustomers.map((c) => {
    const totalOrders = (c.phone ? ordersCountMap.get(c.phone.trim()) : 0) || 0;
    return {
      "كود_العميل": c.id,
      "اسم_العميل": c.name || "عميل",
      "رقم_الهاتف": c.phone || "",
      "كود_الباركود": c.barcode || "",
      "تاريخ_التسجيل": c.createdAt ? c.createdAt.split("T")[0] : "",
      "إجمالي_الطلبات_المسجلة": totalOrders,
      "ملاحظات": c.notes || "",
    };
  });

  return downloadCSV(convertToCSV(rows), `Customers_${dateStamp}.csv`);
};

/**
 * 5. Export Expenses to CSV with categories, payment methods, and receipt indicators
 */
export const exportExpensesToCSV = async (expenses: Expense[]): Promise<boolean> => {
  const activeExpenses = expenses.filter((e) => !e.isDeleted);
  if (activeExpenses.length === 0) {
    useAppStore.getState().showDialog({
      title: "لا توجد بيانات",
      message: "لا توجد مصروفات لتصديرها حالياً.",
      variant: "info",
    });
    return false;
  }

  const dateStamp = getLocalDateStamp();
  const rows = activeExpenses.map((e) => ({
    "كود_المصروف": e.id,
    "عنوان_المصروف": e.title || "مصروف",
    "المبلغ_جم": e.amount || 0,
    "التصنيف": e.category || "other",
    "التاريخ": e.date ? e.date.split("T")[0] : "",
    "طريقة_السداد": e.paymentMethod || "cash",
    "مرفق_صورة_إيصال": e.receiptImage ? "نعم" : "لا",
  }));

  return downloadCSV(convertToCSV(rows), `Expenses_${dateStamp}.csv`);
};

/**
 * 6. Export Employees to CSV with salaries, joining dates, and totals
 */
export const exportEmployeesToCSV = async (
  employees: Employee[]
): Promise<boolean> => {
  const activeEmployees = employees.filter((e) => !e.isDeleted);
  if (activeEmployees.length === 0) {
    useAppStore.getState().showDialog({
      title: "لا توجد بيانات",
      message: "لا يوجد موظفين لتصديرهم حالياً.",
      variant: "info",
    });
    return false;
  }

  const dateStamp = getLocalDateStamp();
  const rows = activeEmployees.map((emp) => {
    const totalWithdrawals = Array.isArray(emp.transactions)
      ? emp.transactions
          .filter((t) => t.type === "withdrawal")
          .reduce((sum, t) => sum + (Number(t.amount) || 0), 0)
      : 0;

    const totalBonuses = Array.isArray(emp.transactions)
      ? emp.transactions
          .filter((t) => t.type === "bonus" || t.type === "commission")
          .reduce((sum, t) => sum + (Number(t.amount) || 0), 0)
      : 0;

    return {
      "كود_الموظف": emp.id,
      "اسم_الموظف": emp.name || "موظف",
      "رقم_الهاتف": emp.phone || "",
      "الراتب_الأساسي_جم": emp.salary || 0,
      "تاريخ_الالتحاق": emp.joinDate ? emp.joinDate.split("T")[0] : "",
      "إجمالي_المسحوبات_والسلف_جم": totalWithdrawals,
      "إجمالي_المكافآت_والعمولات_جم": totalBonuses,
      "عدد_أيام_الغياب_المسجلة": emp.absenceDates?.length || 0,
    };
  });

  return downloadCSV(convertToCSV(rows), `Employees_${dateStamp}.csv`);
};

/**
 * 7. Export Notes to CSV
 */
export const exportNotesToCSV = async (notes: Note[]): Promise<boolean> => {
  const activeNotes = notes.filter((n) => !n.isDeleted);
  if (activeNotes.length === 0) {
    useAppStore.getState().showDialog({
      title: "لا توجد بيانات",
      message: "لا توجد ملاحظات لتصديرها حالياً.",
      variant: "info",
    });
    return false;
  }

  const dateStamp = getLocalDateStamp();
  const rows = activeNotes.map((n) => ({
    "كود_الملاحظة": n.id,
    "عنوان_الملاحظة": n.title || "بدون عنوان",
    "المحتوى": n.content || "",
    "تاريخ_التذكير": n.reminderDate || "",
    "مثبتة": n.isPinned ? "نعم" : "لا",
    "الوسوم": Array.isArray(n.tags) ? n.tags.join(" | ") : "",
    "تاريخ_الإنشاء": n.createdAt ? n.createdAt.split("T")[0] : "",
  }));

  return downloadCSV(convertToCSV(rows), `Notes_${dateStamp}.csv`);
};
