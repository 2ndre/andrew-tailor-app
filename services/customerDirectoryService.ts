import * as QRCode from "qrcode";
import { Customer, GalleryItem, Order, OrderStatus, SalesRecord } from "../types";
import { normalizeScannedBarcode } from "./barcodeHardwareService";
import { generateLinearBarcodeDataUrl } from "./printStylesHelper";

export interface CustomerHistoryEntry {
  type: "order" | "sale";
  date: string;
  amount: number;
  id: string;
  details: string;
  status?: string;
}

export interface MergedCustomer {
  id: string;
  name: string;
  phone: string;
  totalSpent: number;
  visitCount: number;
  ordersCount: number;
  salesCount: number;
  pendingOrdersCount: number;
  lastVisitDate: string;
  isManual?: boolean;
  notes?: string;
  barcode?: string;
  photo?: string;
  sketches?: string[];
  history: CustomerHistoryEntry[];
}

export type CustomerTierFilter = "all" | "vip" | "gold" | "manual" | "pending";
export type CustomerSortMode = "recent" | "spent_desc" | "visits_desc" | "name_asc";

export interface CustomerTierInfo {
  id: "vip" | "gold" | "standard";
  label: string;
  avatarBgClass: string;
  badgeTextClass: string;
}

export interface CustomerDirectorySummary {
  totalCount: number;
  vipCount: number;
  goldCount: number;
  manualCount: number;
  pendingCount: number;
  totalRevenue: number;
}

export function normalizeCustomerPhone(phone?: string): string {
  return phone ? phone.replace(/\D/g, "") : "";
}

function getPhoneTail(digits: string): string {
  return digits.length > 8 ? digits.slice(-9) : digits;
}

function phonesMatch(digitsA: string, digitsB: string): boolean {
  if (!digitsA || !digitsB) return false;
  if (digitsA === digitsB) return true;
  const tailA = getPhoneTail(digitsA);
  const tailB = getPhoneTail(digitsB);
  return Boolean(tailA && tailB && (tailA === tailB || tailA.endsWith(tailB) || tailB.endsWith(tailA)));
}

export function escapeHtml(value: string | number | undefined | null): string {
  const str = String(value ?? "");
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function getCustomerLevel(spent: number): CustomerTierInfo {
  if (spent > 5000) {
    return {
      id: "vip",
      label: "VIP",
      avatarBgClass: "bg-gradient-to-br from-amber-500 to-amber-700 text-white",
      badgeTextClass: "text-amber-600 dark:text-amber-400",
    };
  }
  if (spent > 2000) {
    return {
      id: "gold",
      label: "ذهبي",
      avatarBgClass: "bg-gradient-to-br from-yellow-500 to-amber-600 text-slate-950",
      badgeTextClass: "text-yellow-600 dark:text-yellow-400",
    };
  }
  return {
    id: "standard",
    label: "عميل",
    avatarBgClass: "bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200",
    badgeTextClass: "text-slate-500 dark:text-slate-400",
  };
}

function findMatchingCustomerKey(
  map: Map<string, MergedCustomer>,
  phoneDigits: string,
  name: string
): string | null {
  const normalizedName = name.trim().toLowerCase();
  if (phoneDigits) {
    for (const [key, customer] of map.entries()) {
      if (phonesMatch(normalizeCustomerPhone(customer.phone), phoneDigits)) {
        return key;
      }
    }
  }
  if (normalizedName) {
    for (const [key, customer] of map.entries()) {
      if (customer.name.trim().toLowerCase() === normalizedName) {
        return key;
      }
    }
  }
  return null;
}

export function aggregateCustomers(
  orders: Order[],
  sales: SalesRecord[] = [],
  manualCustomers: Customer[] = []
): MergedCustomer[] {
  const map = new Map<string, MergedCustomer>();

  // 1. Manual customers first (authoritative profile metadata: notes, barcode, photo, sketches)
  for (const c of manualCustomers) {
    if (c.isDeleted) continue;
    const cleanName = (c.name || "").trim();
    if (!cleanName && !c.phone) continue;
    const phoneDigits = normalizeCustomerPhone(c.phone);
    const key = phoneDigits || `name:${cleanName.toLowerCase()}` || c.id;
    map.set(key, {
      id: c.id,
      name: cleanName || c.phone || "عميل",
      phone: c.phone || "",
      totalSpent: 0,
      visitCount: 0,
      ordersCount: 0,
      salesCount: 0,
      pendingOrdersCount: 0,
      lastVisitDate: (c.createdAt || "").split("T")[0] || "",
      isManual: true,
      notes: c.notes,
      barcode: c.barcode || "",
      photo: c.photo,
      sketches: Array.isArray(c.sketches) ? c.sketches : [],
      history: [],
    });
  }

  // 2. Tailoring orders
  for (const order of orders) {
    if (order.isDeleted || !order.customerName) continue;
    const cleanName = order.customerName.trim();
    const phoneDigits = normalizeCustomerPhone(order.phone);
    let key =
      findMatchingCustomerKey(map, phoneDigits, cleanName) ||
      phoneDigits ||
      `name:${cleanName.toLowerCase()}`;

    if (!map.has(key)) {
      map.set(key, {
        id: key,
        name: cleanName,
        phone: order.phone || "",
        totalSpent: 0,
        visitCount: 0,
        ordersCount: 0,
        salesCount: 0,
        pendingOrdersCount: 0,
        lastVisitDate: "",
        sketches: [],
        history: [],
      });
    }

    const customer = map.get(key)!;
    const rawPrice = parseFloat(order.price || "0");
    const amount = Number.isFinite(rawPrice) ? rawPrice : 0;

    customer.totalSpent += amount;
    customer.visitCount += 1;
    customer.ordersCount += 1;

    if (
      order.status === OrderStatus.PENDING ||
      order.status === OrderStatus.IN_PROGRESS
    ) {
      customer.pendingOrdersCount += 1;
    }

    const orderDate = order.receivedDate || "";
    if (!customer.lastVisitDate || orderDate > customer.lastVisitDate) {
      customer.lastVisitDate = orderDate;
    }

    if (!customer.phone && order.phone) {
      customer.phone = order.phone;
    }

    customer.history.push({
      type: "order",
      date: orderDate,
      amount,
      id: order.id,
      details: order.orderType || "تفصيل",
      status: order.status,
    });
  }

  // 3. POS sales
  for (const sale of sales) {
    if (sale.isDeleted) continue;
    const cleanName = (sale.customerName || "عميل كاشير").trim();
    const phoneDigits = normalizeCustomerPhone(sale.customerPhone || "");

    if (cleanName === "عميل كاشير" && !phoneDigits) continue;

    let key =
      findMatchingCustomerKey(map, phoneDigits, cleanName) ||
      phoneDigits ||
      `name:${cleanName.toLowerCase()}`;

    if (!map.has(key)) {
      map.set(key, {
        id: key,
        name: cleanName,
        phone: sale.customerPhone || "",
        totalSpent: 0,
        visitCount: 0,
        ordersCount: 0,
        salesCount: 0,
        pendingOrdersCount: 0,
        lastVisitDate: "",
        sketches: [],
        history: [],
      });
    }

    const customer = map.get(key)!;
    const amount = Number.isFinite(sale.netAmount) ? sale.netAmount : 0;

    customer.totalSpent += amount;
    customer.visitCount += 1;
    customer.salesCount += 1;

    const saleDate = (sale.date || "").split("T")[0] || "";
    if (!customer.lastVisitDate || saleDate > customer.lastVisitDate) {
      customer.lastVisitDate = saleDate;
    }

    if (!customer.phone && sale.customerPhone) {
      customer.phone = sale.customerPhone;
    }

    customer.history.push({
      type: "sale",
      date: saleDate,
      amount,
      id: sale.id,
      details: `مشتريات (${sale.items?.length || 0})`,
    });
  }

  const list = Array.from(map.values());
  for (const customer of list) {
    customer.history.sort(
      (a, b) => new Date(b.date || 0).getTime() - new Date(a.date || 0).getTime()
    );
  }

  return list.sort((a, b) => b.lastVisitDate.localeCompare(a.lastVisitDate));
}

export function getCustomerDirectorySummary(
  customers: MergedCustomer[]
): CustomerDirectorySummary {
  let vipCount = 0;
  let goldCount = 0;
  let manualCount = 0;
  let pendingCount = 0;
  let totalRevenue = 0;

  for (const c of customers) {
    if (c.totalSpent > 5000) vipCount += 1;
    else if (c.totalSpent > 2000) goldCount += 1;
    if (c.isManual) manualCount += 1;
    if (c.pendingOrdersCount > 0) pendingCount += 1;
    totalRevenue += c.totalSpent;
  }

  return {
    totalCount: customers.length,
    vipCount,
    goldCount,
    manualCount,
    pendingCount,
    totalRevenue,
  };
}

export function filterAndSortCustomers(
  customers: MergedCustomer[],
  options: {
    search?: string;
    tierFilter?: CustomerTierFilter;
    sortMode?: CustomerSortMode;
  }
): MergedCustomer[] {
  const term = normalizeScannedBarcode(options.search || "")
    .replace(/^CUST:/i, "")
    .trim()
    .toLowerCase();
  const termDigits = term.replace(/\D/g, "");
  const tierFilter = options.tierFilter || "all";
  const sortMode = options.sortMode || "recent";

  const filtered = customers.filter((c) => {
    if (tierFilter === "vip" && c.totalSpent <= 5000) return false;
    if (tierFilter === "gold" && (c.totalSpent <= 2000 || c.totalSpent > 5000)) return false;
    if (tierFilter === "manual" && !c.isManual) return false;
    if (tierFilter === "pending" && c.pendingOrdersCount <= 0) return false;

    if (!term) return true;
    if (c.name.toLowerCase().includes(term)) return true;
    if (c.phone.toLowerCase().includes(term)) return true;
    if (termDigits && normalizeCustomerPhone(c.phone).includes(termDigits)) return true;
    if ((c.barcode || "").toLowerCase().includes(term)) return true;
    if (c.id.toLowerCase().includes(term)) return true;
    if ((c.notes || "").toLowerCase().includes(term)) return true;
    return false;
  });

  const sorted = [...filtered];
  sorted.sort((a, b) => {
    switch (sortMode) {
      case "spent_desc":
        return b.totalSpent - a.totalSpent || b.visitCount - a.visitCount;
      case "visits_desc":
        return b.visitCount - a.visitCount || b.totalSpent - a.totalSpent;
      case "name_asc":
        return a.name.localeCompare(b.name, "ar");
      case "recent":
      default:
        return b.lastVisitDate.localeCompare(a.lastVisitDate);
    }
  });

  return sorted;
}

export function matchCustomerByCode(
  customers: MergedCustomer[],
  orders: Order[],
  rawCode: string
): { cleanToken: string; matchedCustomer: MergedCustomer | null } {
  const normalized = normalizeScannedBarcode(rawCode);
  const cleanToken = normalized.replace(/^CUST:/i, "").trim();
  if (!cleanToken) return { cleanToken: "", matchedCustomer: null };

  const lower = cleanToken.toLowerCase();
  const digitsOnly = cleanToken.replace(/\D/g, "");

  let exactMatch = customers.find((c) => {
    if (c.id.toLowerCase() === lower) return true;
    if (c.barcode && c.barcode.trim().toLowerCase() === lower) return true;
    if (c.name.trim().toLowerCase() === lower) return true;
    const cDigits = normalizeCustomerPhone(c.phone);
    if (digitsOnly && cDigits && cDigits === digitsOnly) return true;
    return false;
  });

  if (!exactMatch) {
    const matchedOrder = orders.find(
      (o) =>
        !o.isDeleted &&
        (o.id.toLowerCase() === lower ||
          o.id.slice(-4).toLowerCase() === lower ||
          o.attachedItems?.some(
            (ai) => ai.instanceBarcode?.toLowerCase() === lower
          ))
    );
    if (matchedOrder) {
      const ordDigits = normalizeCustomerPhone(matchedOrder.phone);
      exactMatch = customers.find(
        (c) =>
          c.name.trim().toLowerCase() === matchedOrder.customerName.trim().toLowerCase() ||
          (ordDigits && phonesMatch(normalizeCustomerPhone(c.phone), ordDigits))
      );
    }
  }

  return { cleanToken, matchedCustomer: exactMatch || null };
}

export function matchGalleryPhotosForCustomer(
  galleryItems: GalleryItem[],
  customer: Pick<MergedCustomer, "name" | "phone">
): GalleryItem[] {
  const selName = customer.name.trim().toLowerCase();
  const selDigits = normalizeCustomerPhone(customer.phone);

  return (galleryItems || [])
    .filter((g) => {
      if (g.isDeleted) return false;
      const gDigits = normalizeCustomerPhone(g.customerPhone);
      const phoneHit = phonesMatch(selDigits, gDigits);
      const nameHit = Boolean(
        selName && (g.customerName || "").trim().toLowerCase() === selName
      );
      return phoneHit || nameHit;
    })
    .sort(
      (a, b) =>
        new Date(b.createdAt || 0).getTime() -
        new Date(a.createdAt || 0).getTime()
    );
}

export async function buildCustomerCardPrintHtml(
  customer: MergedCustomer,
  appName: string
): Promise<string> {
  const safeAppName = escapeHtml(appName?.trim() || "أندرو");
  const codeValue =
    customer.barcode?.trim() ||
    customer.phone?.replace(/\s+/g, "") ||
    customer.id;
  const qrPayload = `CUST:${codeValue}`;

  let qrDataUrl = "";
  try {
    qrDataUrl = await QRCode.toDataURL(qrPayload, {
      width: 220,
      margin: 1,
      errorCorrectionLevel: "M",
    });
  } catch {}

  const barcodeDataUrl = generateLinearBarcodeDataUrl(codeValue, {
    barWidth: 2,
    height: 78,
    margin: 10,
    displayValue: true,
    fontSize: 15,
    textMargin: 2,
  });

  return `
    <div class="label-card" dir="rtl" style="font-family:'Cairo',sans-serif;text-align:center;padding:1.5mm 2mm;border:1px solid #000;border-radius:4px;background:#fff;color:#000;box-sizing:border-box;overflow:visible !important;height:auto !important;">
      <div style="font-size:9px;font-weight:800;border-bottom:1px dashed #000;padding-bottom:1px;margin-bottom:2px;line-height:1.2;overflow:visible !important;">
        ${safeAppName} · بطاقة عميل
      </div>
      <div style="font-size:11px;font-weight:900;margin-bottom:1px;line-height:1.2;white-space:pre-wrap;letter-spacing:normal;word-spacing:normal;overflow:visible !important;">${escapeHtml(customer.name)}</div>
      ${
        customer.phone
          ? `<div style="font-size:9px;font-family:monospace;font-weight:700;margin-bottom:2px;line-height:1.2;overflow:visible !important;" dir="ltr">${escapeHtml(customer.phone)}</div>`
          : ""
      }
      <div style="display:flex;align-items:center;justify-content:center;gap:4px;flex-wrap:wrap;overflow:visible !important;">
        ${
          qrDataUrl
            ? `<img src="${qrDataUrl}" alt="QR" style="width:14mm;height:14mm;object-fit:contain;image-rendering:pixelated;" />`
            : ""
        }
      </div>
      ${
        barcodeDataUrl
          ? `<div style="margin-top:2px;background:#fff;overflow:visible !important;"><img src="${barcodeDataUrl}" alt="Barcode" style="width:100%;max-width:100%;height:12mm;object-fit:contain;image-rendering:pixelated;" /></div>`
          : ""
      }
    </div>
  `;
}

export function buildCustomerStatementPrintHtml(
  customer: MergedCustomer,
  options: { appName?: string; printFooter?: string }
): string {
  const safeAppName = escapeHtml(options.appName?.trim() || "أندرو");
  const safeFooter = escapeHtml(options.printFooter?.trim() || "شكراً لزيارتكم");

  const sortedHistory = [...customer.history].sort(
    (a, b) => new Date(b.date || 0).getTime() - new Date(a.date || 0).getTime()
  );

  const rowsHtml = sortedHistory
    .slice(0, 35)
    .map(
      (h) => `
        <tr>
          <td style="padding:4px 3px;border-bottom:1px dashed #ccc;font-size:11px;">${escapeHtml(h.date || "-")}</td>
          <td style="padding:4px 3px;border-bottom:1px dashed #ccc;font-size:11px;">${h.type === "order" ? "تفصيل" : "كاشير"} - ${escapeHtml(h.details)}</td>
          <td style="padding:4px 3px;border-bottom:1px dashed #ccc;font-size:11px;font-weight:800;text-align:left;font-variant-numeric:tabular-nums;">${h.amount.toLocaleString()} ج.م</td>
        </tr>
      `
    )
    .join("");

  return `
    <div class="thermal-receipt" dir="rtl" style="font-family:'Cairo',sans-serif;padding:4mm;color:#000;background:#fff;overflow:visible !important;height:auto !important;">
      <div style="text-align:center;border-bottom:2px solid #000;padding-bottom:6px;margin-bottom:8px;overflow:visible !important;">
        <div style="font-size:15px;font-weight:900;line-height:1.25;">${safeAppName}</div>
        <div style="font-size:12px;font-weight:800;line-height:1.25;">كشف حساب وسجل العميل</div>
        <div style="font-size:10px;color:#444;line-height:1.25;">${escapeHtml(new Date().toLocaleDateString("ar-EG"))}</div>
      </div>
      <div style="font-size:12px;margin-bottom:8px;line-height:1.5;overflow:visible !important;">
        <div><strong>الاسم:</strong> ${escapeHtml(customer.name)}</div>
        <div><strong>الهاتف:</strong> <span dir="ltr">${escapeHtml(customer.phone || "-")}</span></div>
        <div><strong>إجمالي التعاملات:</strong> ${customer.totalSpent.toLocaleString()} ج.م</div>
        <div><strong>عدد الزيارات:</strong> ${customer.visitCount}</div>
      </div>
      <table style="width:100%;border-collapse:collapse;margin-top:6px;">
        <thead>
          <tr style="border-bottom:1.5px solid #000;font-size:11px;">
            <th style="text-align:right;padding:4px 3px;">التاريخ</th>
            <th style="text-align:right;padding:4px 3px;">البيان</th>
            <th style="text-align:left;padding:4px 3px;">المبلغ</th>
          </tr>
        </thead>
        <tbody>
          ${rowsHtml || `<tr><td colspan="3" style="text-align:center;padding:8px;font-size:11px;">لا توجد تعاملات مسجلة</td></tr>`}
        </tbody>
      </table>
      <div style="margin-top:10px;padding-top:6px;border-top:1.5px dashed #000;text-align:center;font-size:10px;overflow:visible !important;">
        ${safeFooter}
      </div>
    </div>
  `;
}
