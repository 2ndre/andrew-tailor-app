import * as QRCode from "qrcode";
import {
  AppSettings,
  InventoryInstance,
  InventoryItem,
  PaymentMethod,
  PosShiftRecord,
  SalesRecord,
} from "../types";
import { normalizeScannedBarcode } from "./barcodeHardwareService";
import { convertLogoToBlackDataUrl } from "./printService";
import {
  generateLinearBarcodeDataUrl,
  getPrintFontsLink,
  getThermalDynamicCss,
} from "./printStylesHelper";

const ACTIVE_SHIFT_KEY = "andrew_pos_active_shift_v1";
const SHIFT_HISTORY_KEY = "andrew_pos_shift_history_v1";
const STOCKTAKING_DRAFT_KEY = "andrew_stocktaking_draft_v1";

export const escapeHtml = (unsafe: string | number | undefined | null): string => {
  if (unsafe === undefined || unsafe === null) return "";
  return String(unsafe)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
};

export const paymentMethodLabel = (method: string): string => {
  switch (method) {
    case "cash":
      return "نقدي (كاش)";
    case "visa":
    case "card":
      return "شبكة / بطاقة";
    case "transfer":
      return "تحويل بنكي";
    case "credit":
      return "آجل (ذمم)";
    default:
      return method;
  }
};

export interface PosCalculationResult {
  subtotal: number;
  discountAmount: number;
  discountClamped: boolean;
  maxAllowedDiscount: number;
  afterDiscount: number;
  taxRate: number;
  taxInclusive: boolean;
  taxAmount: number;
  rawNet: number;
  roundingAdjustment: number;
  finalNet: number;
  totalCost: number;
  estimatedProfit: number;
  profitMarginPercent: number;
}

export const calculatePosTotals = (params: {
  subtotal: number;
  totalCost: number;
  discountInput: number;
  discountType: "fixed" | "percent";
  maxDiscountPercent?: number;
  taxRate?: number;
  taxInclusive?: boolean;
  roundingMode?: "none" | "nearest_1" | "nearest_5";
  discountsEnabled?: boolean;
}): PosCalculationResult => {
  const subtotal = Math.max(0, Math.round((params.subtotal || 0) * 100) / 100);
  const totalCost = Math.max(0, Math.round((params.totalCost || 0) * 100) / 100);
  const maxPct =
    typeof params.maxDiscountPercent === "number"
      ? Math.max(0, Math.min(100, params.maxDiscountPercent))
      : 100;
  const maxAllowedDiscount =
    Math.round(subtotal * (maxPct / 100) * 100) / 100;

  let requestedDiscount = 0;
  if (params.discountsEnabled !== false && params.discountInput > 0) {
    if (params.discountType === "percent") {
      requestedDiscount = (subtotal * Math.min(100, params.discountInput)) / 100;
    } else {
      requestedDiscount = params.discountInput;
    }
  }
  requestedDiscount = Math.max(0, Math.round(requestedDiscount * 100) / 100);

  const discountClamped = requestedDiscount > maxAllowedDiscount + 0.001;
  const discountAmount = Math.min(requestedDiscount, maxAllowedDiscount);
  const afterDiscount = Math.max(
    0,
    Math.round((subtotal - discountAmount) * 100) / 100,
  );

  const taxRate = Math.max(0, params.taxRate || 0);
  const taxInclusive = !!params.taxInclusive;
  let taxAmount = 0;
  let rawNet = afterDiscount;

  if (taxRate > 0) {
    if (taxInclusive) {
      // Extract included VAT component for reporting accuracy
      taxAmount =
        Math.round(
          (afterDiscount - afterDiscount / (1 + taxRate / 100)) * 100,
        ) / 100;
      rawNet = afterDiscount;
    } else {
      taxAmount = Math.round(afterDiscount * (taxRate / 100) * 100) / 100;
      rawNet = Math.round((afterDiscount + taxAmount) * 100) / 100;
    }
  }

  let finalNet = rawNet;
  if (params.roundingMode === "nearest_1") {
    finalNet = Math.round(rawNet);
  } else if (params.roundingMode === "nearest_5") {
    finalNet = Math.round(rawNet / 5) * 5;
  }
  const roundingAdjustment =
    Math.round((finalNet - rawNet) * 100) / 100;

  const revenueExclTax = finalNet - taxAmount;
  const estimatedProfit =
    Math.round((revenueExclTax - totalCost) * 100) / 100;
  const profitMarginPercent =
    revenueExclTax > 0
      ? Math.round((estimatedProfit / revenueExclTax) * 1000) / 10
      : 0;

  return {
    subtotal,
    discountAmount,
    discountClamped,
    maxAllowedDiscount,
    afterDiscount,
    taxRate,
    taxInclusive,
    taxAmount,
    rawNet,
    roundingAdjustment,
    finalNet,
    totalCost,
    estimatedProfit,
    profitMarginPercent,
  };
};

// --- SHIFT PERSISTENCE & ANALYTICS ---

export const loadActiveShift = (): PosShiftRecord | null => {
  try {
    const raw = localStorage.getItem(ACTIVE_SHIFT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && parsed.status === "open" ? parsed : null;
  } catch {
    return null;
  }
};

export const saveActiveShift = (shift: PosShiftRecord | null): void => {
  try {
    if (!shift) {
      localStorage.removeItem(ACTIVE_SHIFT_KEY);
    } else {
      localStorage.setItem(ACTIVE_SHIFT_KEY, JSON.stringify(shift));
    }
  } catch {
    // ignore storage errors
  }
};

export const loadShiftHistory = (): PosShiftRecord[] => {
  try {
    const raw = localStorage.getItem(SHIFT_HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

export const saveShiftToHistory = (closedShift: PosShiftRecord): PosShiftRecord[] => {
  const existing = loadShiftHistory().filter((s) => s.id !== closedShift.id);
  const updated = [closedShift, ...existing].slice(0, 50);
  try {
    localStorage.setItem(SHIFT_HISTORY_KEY, JSON.stringify(updated));
  } catch {
    // ignore
  }
  return updated;
};

export interface ShiftLiveStats {
  salesCount: number;
  grossSalesTotal: number;
  cashSalesTotal: number;
  cardSalesTotal: number;
  transferSalesTotal: number;
  creditSalesTotal: number;
  returnsTotal: number;
  discountsTotal: number;
  expectedCash: number;
  saleIds: string[];
}

export const computeShiftLiveStats = (
  shift: PosShiftRecord,
  allSales: SalesRecord[],
): ShiftLiveStats => {
  const openMs = new Date(shift.openedAt).getTime();
  const closeMs = shift.closedAt ? new Date(shift.closedAt).getTime() : Date.now();

  const shiftSales = allSales.filter((s) => {
    if (s.isDeleted) return false;
    if (s.shiftId) return s.shiftId === shift.id;
    const saleMs = new Date(s.date).getTime();
    return saleMs >= openMs && saleMs <= closeMs;
  });

  let cashSalesTotal = 0;
  let cardSalesTotal = 0;
  let transferSalesTotal = 0;
  let creditSalesTotal = 0;
  let returnsTotal = 0;
  let discountsTotal = 0;
  let grossSalesTotal = 0;
  const saleIds: string[] = [];

  let cashReturnsTotal = 0;

  shiftSales.forEach((sale) => {
    saleIds.push(sale.id);
    if (sale.isReturn) {
      const retAmount = Math.abs(sale.netAmount || 0);
      returnsTotal += retAmount;
      if (sale.payments && sale.payments.length > 0) {
        sale.payments.forEach((p) => {
          if (p.method === "cash") cashReturnsTotal += Math.abs(p.amount || 0);
        });
      } else {
        cashReturnsTotal += retAmount;
      }
      return;
    }
    grossSalesTotal += sale.netAmount || 0;
    discountsTotal += sale.discount || 0;

    if (sale.payments && sale.payments.length > 0) {
      sale.payments.forEach((p) => {
        if (p.method === "cash") cashSalesTotal += p.amount || 0;
        else if (p.method === "visa" || p.method === "card")
          cardSalesTotal += p.amount || 0;
        else if (p.method === "transfer") transferSalesTotal += p.amount || 0;
        else if (p.method === "credit") creditSalesTotal += p.amount || 0;
      });
    } else {
      cashSalesTotal += sale.netAmount || 0;
    }
  });

  const round2 = (n: number) => Math.round(n * 100) / 100;
  const expectedCash = round2(
    (shift.openingCash || 0) + cashSalesTotal - cashReturnsTotal,
  );

  return {
    salesCount: shiftSales.length,
    grossSalesTotal: round2(grossSalesTotal),
    cashSalesTotal: round2(cashSalesTotal),
    cardSalesTotal: round2(cardSalesTotal),
    transferSalesTotal: round2(transferSalesTotal),
    creditSalesTotal: round2(creditSalesTotal),
    returnsTotal: round2(returnsTotal),
    discountsTotal: round2(discountsTotal),
    expectedCash,
    saleIds,
  };
};

// --- STOCKTAKING DRAFT PERSISTENCE ---

export interface StocktakingDraft {
  counts: Record<string, number>;
  scannedSerials: string[];
  updatedAt: string;
}

export const loadStocktakingDraft = (): StocktakingDraft | null => {
  try {
    const raw = localStorage.getItem(STOCKTAKING_DRAFT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return null;
    return {
      counts: parsed.counts && typeof parsed.counts === "object" ? parsed.counts : {},
      scannedSerials: Array.isArray(parsed.scannedSerials) ? parsed.scannedSerials : [],
      updatedAt: parsed.updatedAt || new Date().toISOString(),
    };
  } catch {
    return null;
  }
};

export const saveStocktakingDraft = (
  countsMap: Map<string, number>,
  scannedSerialsSet: Set<string>,
): void => {
  try {
    if (countsMap.size === 0 && scannedSerialsSet.size === 0) {
      localStorage.removeItem(STOCKTAKING_DRAFT_KEY);
      return;
    }
    const counts: Record<string, number> = {};
    countsMap.forEach((qty, code) => {
      counts[code] = qty;
    });
    const draft: StocktakingDraft = {
      counts,
      scannedSerials: Array.from(scannedSerialsSet),
      updatedAt: new Date().toISOString(),
    };
    localStorage.setItem(STOCKTAKING_DRAFT_KEY, JSON.stringify(draft));
  } catch {
    // ignore storage errors
  }
};

export const clearStocktakingDraft = (): void => {
  try {
    localStorage.removeItem(STOCKTAKING_DRAFT_KEY);
  } catch {
    // ignore
  }
};

// --- THERMAL RECEIPT & REPORT HTML BUILDERS ---

export const buildPosThermalReceiptHtml = async (
  sale: SalesRecord,
  settings: AppSettings,
): Promise<string> => {
  const {
    appName,
    printHeader,
    printFooter,
    posReceiptFooter,
    receiptQrLink,
    taxNumber,
    enableVat,
    vatRate,
    taxRate,
    taxInclusive,
    showLogoOnReceipt,
    logo,
    shopPhone,
    showPhoneOnReceipt,
    invoiceTerms,
    receiptPromoMessage,
    receiptCopiesCount,
  } = settings;

  const rawLogo = logo || "./logo.png";
  const blackLogo = showLogoOnReceipt
    ? await convertLogoToBlackDataUrl(rawLogo)
    : "";
  const toDataURL = QRCode.toDataURL || (QRCode as any).default?.toDataURL;
  let qrUrl = "";
  if (settings.thermalShowQr !== false && receiptQrLink && toDataURL) {
    try {
      qrUrl = await toDataURL(receiptQrLink, {
        width: 150,
        margin: 0,
        color: { dark: "#000000", light: "#00000000" },
      });
    } catch {
      qrUrl = "";
    }
  }

  let invoiceBarcodeUrl = "";
  try {
    const shortId = (sale.id || "").replace(/[^\w-]/g, "").slice(-10) || "INV";
    invoiceBarcodeUrl = generateLinearBarcodeDataUrl(shortId, {
      barWidth: 2,
      height: 72,
      margin: 10,
      displayValue: false,
    });
  } catch {
    invoiceBarcodeUrl = "";
  }

  // Accurate tax & subtotal calculation (handles both new and legacy SalesRecords without double-taxation!)
  const itemsRawSubtotal = sale.items.reduce(
    (sum, i) => sum + i.price * i.quantity,
    0,
  );
  const subtotal =
    sale.subtotal !== undefined ? sale.subtotal : itemsRawSubtotal;
  const discountAmount = sale.discount || 0;
  const effectiveTaxRate =
    sale.taxRateApplied !== undefined
      ? sale.taxRateApplied
      : taxRate || (enableVat ? vatRate : 0) || 0;
  const effectiveInclusive =
    sale.taxInclusiveApplied !== undefined
      ? sale.taxInclusiveApplied
      : !!taxInclusive;

  const computedVatAmount =
    sale.taxAmount !== undefined
      ? sale.taxAmount
      : effectiveTaxRate > 0
        ? effectiveInclusive
          ? Math.max(0, subtotal - discountAmount) -
            Math.max(0, subtotal - discountAmount) / (1 + effectiveTaxRate / 100)
          : Math.max(0, (sale.netAmount || 0) - Math.max(0, subtotal - discountAmount))
        : 0;

  let vatRow = "";
  if (effectiveTaxRate > 0) {
    if (effectiveInclusive) {
      vatRow = `<div class="t-row"><span class="label">شامل ضريبة (${effectiveTaxRate}%):</span><span>${computedVatAmount.toFixed(2)}</span></div>`;
    } else if (computedVatAmount > 0) {
      vatRow = `<div class="t-row"><span class="label">ضريبة القيمة المضافة (${effectiveTaxRate}%):</span><span>+${computedVatAmount.toFixed(2)}</span></div>`;
    }
  }

  const roundingRow =
    sale.roundingAdjustment && Math.abs(sale.roundingAdjustment) >= 0.01
      ? `<div class="t-row"><span class="label">تقريب:</span><span>${sale.roundingAdjustment > 0 ? "+" : ""}${sale.roundingAdjustment.toFixed(2)}</span></div>`
      : "";

  const itemsHtml = sale.items
    .map(
      (i) =>
        `<tr><td>${escapeHtml(i.itemName)} <span class="qty-tag">(${i.quantity}x)</span></td><td class="price">${i.price.toFixed(2)}</td><td class="price">${(i.price * i.quantity).toFixed(2)}</td></tr>`,
    )
    .join("");

  const paymentsHtml =
    sale.payments && sale.payments.length > 0
      ? sale.payments
          .map(
            (p) =>
              `<div class="t-row small-pay"><span>${escapeHtml(paymentMethodLabel(p.method))}:</span><span>${(p.amount || 0).toFixed(2)} ج.م</span></div>`,
          )
          .join("")
      : "";

  const isOffline = typeof navigator !== "undefined" && !navigator.onLine;
  const fontsLink = isOffline ? "" : getPrintFontsLink();
  const thermalCss = getThermalDynamicCss(settings);
  const copies = Math.max(1, Math.min(3, receiptCopiesCount || 1));

  const buildSingleCopy = (copyIdx: number) => `
    <div class="container ${copyIdx > 0 ? "copy-break" : ""}">
      ${copies > 1 ? `<div class="copy-badge">نسخة ${copyIdx + 1} من ${copies}</div>` : ""}
      ${sale.isReturn ? `<div class="return-badge">إشعار مرتجع مبيعات</div>` : ""}
      <div class="header">
        <div class="shop-info">
          <div class="shop-name">${escapeHtml(appName || "أندرو")}</div>
          ${printHeader ? `<div class="shop-desc">${escapeHtml(printHeader)}</div>` : ""}
          ${showPhoneOnReceipt && shopPhone ? `<div class="shop-phone">${escapeHtml(shopPhone)}</div>` : ""}
        </div>
        ${showLogoOnReceipt && blackLogo ? `<div class="logo-wrap"><img src="${blackLogo}" class="logo" alt="Logo" /></div>` : ""}
      </div>
      <table class="meta-table">
        <tr><td class="label">رقم الفاتورة:</td><td class="val">#${escapeHtml(sale.id.slice(-6))}</td></tr>
        <tr><td class="label">التاريخ:</td><td class="val" dir="ltr">${escapeHtml(new Date(sale.date).toLocaleString("ar-EG", { hour12: true, dateStyle: "short", timeStyle: "short" }))}</td></tr>
        <tr><td class="label">العميل:</td><td class="val">${escapeHtml(sale.customerName || "عميل نقدي")}</td></tr>
        ${sale.customerPhone ? `<tr><td class="label">الهاتف:</td><td class="val" dir="ltr">${escapeHtml(sale.customerPhone)}</td></tr>` : ""}
      </table>
      <table>
        <thead><tr><th>الصنف (الكمية)</th><th class="price">السعر</th><th class="price">الإجمالي</th></tr></thead>
        <tbody>${itemsHtml}</tbody>
      </table>
      <div class="totals">
        <div class="t-row"><span class="label">المجموع الفرعي:</span><span>${subtotal.toFixed(2)}</span></div>
        ${discountAmount > 0 ? `<div class="t-row" style="color:#000"><span class="label">الخصم${sale.discountDetails ? ` (${escapeHtml(sale.discountDetails)})` : ""}:</span><span>-${discountAmount.toFixed(2)}</span></div>` : ""}
        ${vatRow}
        ${roundingRow}
        <div class="net-box">
          <div style="font-size:10px; font-weight:normal;">المبلغ الصافي</div>
          ${(sale.netAmount || 0).toFixed(2)} ج.م
        </div>
        ${paymentsHtml ? `<div class="pay-box">${paymentsHtml}</div>` : ""}
      </div>
      <div class="footer">
        ${invoiceTerms ? `<div class="terms">${escapeHtml(invoiceTerms)}</div>` : ""}
        ${receiptPromoMessage ? `<div class="promo-box">${escapeHtml(receiptPromoMessage)}</div>` : ""}
        ${taxNumber ? `<div class="tax-number">الرقم الضريبي: ${escapeHtml(taxNumber)}</div>` : ""}
        ${qrUrl ? `<img src="${qrUrl}" class="qr-img" alt="QR"/>` : ""}
        ${invoiceBarcodeUrl ? `<img src="${invoiceBarcodeUrl}" class="inv-barcode" alt="Barcode"/>` : ""}
        <div class="thanks">${escapeHtml(posReceiptFooter || printFooter || "شكراً لزيارتكم!")}</div>
        <div class="id-text">#${escapeHtml(sale.id)}</div>
      </div>
    </div>
  `;

  const copiesHtml = Array.from({ length: copies }, (_, idx) =>
    buildSingleCopy(idx),
  ).join("");

  return `<!DOCTYPE html><html lang="ar" dir="rtl"><head><meta charset="UTF-8"><title>فاتورة #${escapeHtml(sale.id.slice(-4))}</title>${fontsLink}<style>${thermalCss}
  html, body { width: 100%; height: auto; margin: 0; padding: 0; background: #fff; font-family: 'Almarai', 'Tajawal', 'Cairo', sans-serif; overflow: visible !important; -webkit-print-color-adjust: exact; print-color-adjust: exact; color: #000; }
  *, p, span, div, td, th, h1, h2, h3 { overflow: visible !important; text-overflow: clip !important; }
  @media print { html, body, *, .container { overflow: visible !important; text-overflow: clip !important; } }
  .container { width: 100%; max-width: 100%; height: auto; padding: 4px; box-sizing: border-box; display: flex; flex-direction: column; overflow: visible !important; }
  .copy-break { page-break-before: always; border-top: 2px dashed #000; margin-top: 10px; padding-top: 10px; }
  .copy-badge, .return-badge { text-align: center; font-size: 10px; font-weight: 900; border: 1px solid #000; padding: 2px 6px; margin-bottom: 6px; }
  .header { display: flex; flex-direction: row; justify-content: space-between; align-items: center; border-bottom: 2px dashed #000; padding-bottom: 8px; margin-bottom: 8px; width: 100%; box-sizing: border-box; direction: rtl; }
  .shop-info { display: flex; flex-direction: column; align-items: flex-start; text-align: right; flex: 1 1 auto; min-width: 0; padding-left: 8px; }
  .shop-name { font-size: 16px; font-weight: 900; margin: 0; line-height: 1.25; color: #000; word-break: break-word; }
  .shop-desc { font-size: 11px; font-weight: bold; color: #333; margin-top: 3px; word-break: break-word; line-height: 1.25; }
  .shop-phone { font-size: 10px; font-weight: bold; color: #000; margin-top: 3px; direction: ltr; text-align: right; line-height: 1.25; }
  .logo-wrap { flex: 0 0 auto; display: flex; align-items: center; justify-content: flex-end; }
  .logo { width: 52px; height: 52px; max-width: 52px; max-height: 52px; object-fit: contain; background: transparent; }
  .meta-table { width: 100%; font-size: 10.5px; margin-bottom: 8px; font-weight: 700; border-bottom: 1px solid #000; padding-bottom: 6px; }
  .meta-table td { padding: 2px 0; vertical-align: middle; line-height: 1.25; }
  .label { color: #333; }
  .val { text-align: left; }
  table { width: 100%; border-collapse: collapse; font-size: 10.5px; margin: 6px 0; }
  th, td { padding: 4px 2px; vertical-align: middle; line-height: 1.25; }
  th { text-align: right; border-bottom: 1px solid #000; font-weight: 900; }
  .qty-tag { font-weight: 900; }
  .price { text-align: left; font-family: monospace; }
  .totals { border-top: 1px dashed #000; margin-top: 5px; padding-top: 6px; }
  .t-row { display: flex; justify-content: space-between; font-weight: 700; margin-bottom: 3px; line-height: 1.25; font-size: 10.5px; }
  .net-box { border: 2px solid #000; padding: 6px; text-align: center; margin-top: 6px; font-size: 16px; font-weight: 900; background: #eee; line-height: 1.25; }
  .pay-box { margin-top: 6px; border-top: 1px dotted #555; padding-top: 4px; }
  .small-pay { font-size: 9.5px; }
  .footer { text-align: center; margin-top: 10px; border-top: 2px dashed #000; padding-top: 8px; display: flex; flex-direction: column; align-items: center; }
  .qr-img { width: 76px; height: 76px; margin: 4px auto; }
  .inv-barcode { max-width: 140px; height: 28px; margin: 4px auto; }
  .thanks { font-size: 11px; font-weight: 900; margin-bottom: 4px; line-height: 1.25; }
  .promo-box { font-size: 10px; font-weight: 800; border: 1px dashed #000; padding: 4px 8px; margin: 4px 0; width: 92%; }
  .terms { font-size: 9.5px; margin-top: 4px; padding-top: 6px; border-top: 1px dashed #555; white-space: pre-wrap; color: #333; line-height: 1.25; }
  .tax-number { font-size: 10.5px; font-weight: bold; margin: 4px 0; }
  .id-text { font-size: 9px; font-family: monospace; font-weight: bold; }
  </style></head><body>${copiesHtml}</body></html>`;
};

export const buildShiftZReportHtml = (
  shift: PosShiftRecord,
  stats: ShiftLiveStats,
  settings: AppSettings,
): string => {
  const actual = shift.actualCash !== undefined ? shift.actualCash : stats.expectedCash;
  const variance = Math.round((actual - stats.expectedCash) * 100) / 100;
  const isOffline = typeof navigator !== "undefined" && !navigator.onLine;
  const fontsLink = isOffline ? "" : getPrintFontsLink();

  return `<!DOCTYPE html><html lang="ar" dir="rtl"><head><meta charset="UTF-8"><title>تقرير وردية Z-Report</title>${fontsLink}<style>
  html, body { width: 100%; height: auto; margin: 0; padding: 0; background: #fff; font-family: 'Almarai', 'Tajawal', sans-serif; color: #000; overflow: visible !important; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  *, p, span, div, h2 { overflow: visible !important; text-overflow: clip !important; }
  @media print { html, body, *, .container { overflow: visible !important; text-overflow: clip !important; } }
  .container { width: 100%; height: auto; padding: 6px; box-sizing: border-box; overflow: visible !important; }
  .title { text-align: center; border-bottom: 2px solid #000; padding-bottom: 8px; margin-bottom: 8px; }
  .title h2 { margin: 0; font-size: 15px; font-weight: 900; line-height: 1.25; }
  .title p { margin: 2px 0 0; font-size: 10px; font-weight: 700; line-height: 1.25; }
  .row { display: flex; justify-content: space-between; font-size: 11px; font-weight: 700; padding: 3px 0; border-bottom: 1px dashed #ccc; line-height: 1.25; }
  .sec { margin-top: 10px; font-size: 11px; font-weight: 900; background: #f1f5f9; padding: 4px 6px; border-right: 3px solid #000; line-height: 1.25; }
  .total-box { border: 2px solid #000; padding: 6px; margin-top: 10px; text-align: center; font-weight: 900; font-size: 13px; background: #eee; line-height: 1.25; }
  .sign { margin-top: 16px; border-top: 1px dashed #000; padding-top: 8px; font-size: 10px; text-align: center; font-weight: 700; }
  </style></head><body><div class="container">
    <div class="title">
      <h2>${escapeHtml(settings.appName || "أندرو")} - تقرير إغلاق وردية (Z)</h2>
      <p>#${escapeHtml(shift.id.slice(-6))}</p>
    </div>
    <div class="row"><span>فتح الوردية:</span><span dir="ltr">${escapeHtml(new Date(shift.openedAt).toLocaleString("ar-EG", { dateStyle: "short", timeStyle: "short" }))}</span></div>
    <div class="row"><span>إغلاق الوردية:</span><span dir="ltr">${escapeHtml(new Date(shift.closedAt || Date.now()).toLocaleString("ar-EG", { dateStyle: "short", timeStyle: "short" }))}</span></div>
    <div class="row"><span>عدد الفواتير:</span><span>${stats.salesCount}</span></div>

    <div class="sec">ملخص المبيعات والتحصيل</div>
    <div class="row"><span>إجمالي المبيعات الصافي:</span><span>${stats.grossSalesTotal.toFixed(2)} ج.م</span></div>
    <div class="row"><span>مبيعات الكاش:</span><span>${stats.cashSalesTotal.toFixed(2)} ج.م</span></div>
    <div class="row"><span>مبيعات الشبكة/فيزا:</span><span>${stats.cardSalesTotal.toFixed(2)} ج.م</span></div>
    <div class="row"><span>التحويل البنكي:</span><span>${stats.transferSalesTotal.toFixed(2)} ج.م</span></div>
    <div class="row"><span>المبيعات الآجلة:</span><span>${stats.creditSalesTotal.toFixed(2)} ج.م</span></div>
    <div class="row"><span>إجمالي الخصومات:</span><span>${stats.discountsTotal.toFixed(2)} ج.م</span></div>
    <div class="row"><span>المرتجعات:</span><span>-${stats.returnsTotal.toFixed(2)} ج.م</span></div>

    <div class="sec">مطابقة الدرج النقدي</div>
    <div class="row"><span>الرصيد الافتتاحي:</span><span>${shift.openingCash.toFixed(2)} ج.م</span></div>
    <div class="row"><span>المتوقع في الدرج:</span><span>${stats.expectedCash.toFixed(2)} ج.م</span></div>
    <div class="row"><span>الجرد الفعلي للدرج:</span><span>${actual.toFixed(2)} ج.م</span></div>
    <div class="total-box">
      ${variance === 0 ? "الدرج مطابق تماماً (0.00 ج.م)" : variance > 0 ? `زيادة بالدرج: +${variance.toFixed(2)} ج.م` : `عجز بالدرج: ${variance.toFixed(2)} ج.م`}
    </div>
    ${shift.notes ? `<div class="row" style="margin-top:8px;"><span>ملاحظات:</span><span>${escapeHtml(shift.notes)}</span></div>` : ""}
    <div class="sign">توقيع مسؤول الكاشير: ___________________</div>
  </div></body></html>`;
};

export interface StocktakingReportRow {
  code: string;
  itemName: string;
  category: string;
  systemQty: number;
  scannedQty: number | null;
  diff: number;
  unitCost: number;
  costVariance: number;
  variancePct?: number;
  highVariance?: boolean;
}

export const buildStocktakingReportHtml = (
  rows: StocktakingReportRow[],
  summary: {
    totalItems: number;
    countedItems: number;
    matchedItems: number;
    excessItems: number;
    deficitItems: number;
    uncountedItems: number;
    netCostVariance: number;
    auditNote?: string;
    varianceWarningPct?: number;
  },
  settings: AppSettings,
): string => {
  const isOffline = typeof navigator !== "undefined" && !navigator.onLine;
  const fontsLink = isOffline ? "" : getPrintFontsLink();

  const rowsHtml = rows
    .map((r) => {
      const physicalText = r.scannedQty === null ? "لم يُجرد" : String(r.scannedQty);
      const diffText =
        r.scannedQty === null
          ? "-"
          : r.diff > 0
            ? `+${r.diff}`
            : String(r.diff);
      const warnTag = r.highVariance
        ? `<span class="crit-tag">فرق حرج (${Math.round(r.variancePct || 0)}%)</span>`
        : "";
      return `<tr class="${r.highVariance ? "crit-row" : ""}">
        <td>${escapeHtml(r.itemName)} ${warnTag}<div class="code">${escapeHtml(r.code)}</div></td>
        <td class="num">${r.systemQty}</td>
        <td class="num">${physicalText}</td>
        <td class="num ${r.diff > 0 ? "pos" : r.diff < 0 ? "neg" : ""}">${diffText}</td>
        <td class="num">${r.scannedQty === null ? "-" : r.costVariance.toFixed(2)}</td>
      </tr>`;
    })
    .join("");

  return `<!DOCTYPE html><html lang="ar" dir="rtl"><head><meta charset="UTF-8"><title>تقرير جرد المخزون</title>${fontsLink}<style>
  html, body { width: 100%; height: auto; margin: 0; padding: 0; background: #fff; font-family: 'Cairo', 'Tajawal', sans-serif; color: #0f172a; overflow: visible !important; }
  *, p, span, div, td, th, h1 { overflow: visible !important; text-overflow: clip !important; }
  @media print { html, body, *, .wrap { overflow: visible !important; text-overflow: clip !important; } }
  .wrap { padding: 14px; overflow: visible !important; }
  .hdr { display: flex; justify-content: space-between; align-items: center; border-bottom: 2px solid #0f172a; padding-bottom: 10px; margin-bottom: 12px; gap: 10px; }
  .hdr h1 { margin: 0; font-size: 18px; font-weight: 900; line-height: 1.25; }
  .hdr p { margin: 2px 0 0; font-size: 11px; color: #475569; line-height: 1.25; }
  .note-box { background: #fffbeb; border: 1px solid #f59e0b; border-radius: 8px; padding: 7px 10px; font-size: 11px; font-weight: 700; margin-bottom: 12px; color: #78350f; }
  .kpi-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin-bottom: 14px; }
  .kpi { border: 1px solid #cbd5e1; border-radius: 8px; padding: 8px; text-align: center; }
  .kpi .lbl { font-size: 10px; color: #64748b; font-weight: 700; line-height: 1.25; }
  .kpi .val { font-size: 15px; font-weight: 900; margin-top: 2px; line-height: 1.25; }
  table { width: 100%; border-collapse: collapse; font-size: 11px; }
  th, td { border: 1px solid #cbd5e1; padding: 6px 8px; text-align: right; line-height: 1.25; }
  th { background: #f1f5f9; font-weight: 900; }
  .crit-row { background: #fff1f2; }
  .crit-tag { display: inline-block; font-size: 9px; font-weight: 900; background: #fee2e2; color: #b91c1c; border: 1px solid #fca5a5; border-radius: 4px; padding: 1px 5px; margin-right: 4px; }
  .num { text-align: center; font-family: monospace; font-weight: 800; }
  .pos { color: #b45309; }
  .neg { color: #dc2626; }
  .code { font-size: 9px; color: #64748b; font-family: monospace; }
  </style></head><body><div class="wrap">
    <div class="hdr">
      <div>
        <h1>تقرير مطابقة وجرد المخزون - ${escapeHtml(settings.appName || "أندرو")}</h1>
        <p>تاريخ التقرير: ${escapeHtml(new Date().toLocaleString("ar-EG"))}${summary.varianceWarningPct ? ` • حد تنبيه الفروقات الحرجة: ${summary.varianceWarningPct}%` : ""}</p>
      </div>
      <div style="font-size:12px;font-weight:900;">صافي فرق التكلفة: ${summary.netCostVariance >= 0 ? "+" : ""}${summary.netCostVariance.toFixed(2)} ج.م</div>
    </div>
    ${summary.auditNote ? `<div class="note-box">ملاحظة الجرد: ${escapeHtml(summary.auditNote)}</div>` : ""}
    <div class="kpi-grid">
      <div class="kpi"><div class="lbl">تم جرده</div><div class="val">${summary.countedItems} / ${summary.totalItems}</div></div>
      <div class="kpi"><div class="lbl">مطابق</div><div class="val">${summary.matchedItems}</div></div>
      <div class="kpi"><div class="lbl">زيادة (+)</div><div class="val pos">${summary.excessItems}</div></div>
      <div class="kpi"><div class="lbl">عجز (-)</div><div class="val neg">${summary.deficitItems}</div></div>
    </div>
    <table>
      <thead><tr><th>الصنف والباركود</th><th class="num">رصيد النظام</th><th class="num">الجرد الفعلي</th><th class="num">الفرق</th><th class="num">فرق التكلفة</th></tr></thead>
      <tbody>${rowsHtml}</tbody>
    </table>
  </div></body></html>`;
};

// --- QUICK RETURN HELPERS (SHARED SINGLE SOURCE OF TRUTH) ---

export const getSaleReturnedQtyMap = (
  saleId: string,
  allSales: SalesRecord[],
): Map<string, number> => {
  const returnedMap = new Map<string, number>();
  allSales.forEach((s) => {
    if (!s.isDeleted && s.isReturn && s.originalSaleId === saleId) {
      s.items.forEach((it) => {
        returnedMap.set(it.itemId, (returnedMap.get(it.itemId) || 0) + (it.quantity || 0));
      });
    }
  });
  return returnedMap;
};

export const getSaleAlreadyRefundedNet = (
  saleId: string,
  allSales: SalesRecord[],
): number => {
  let refunded = 0;
  allSales.forEach((s) => {
    if (!s.isDeleted && s.isReturn && s.originalSaleId === saleId) {
      refunded += Math.abs(s.netAmount || 0);
    }
  });
  return Math.round(refunded * 100) / 100;
};

export const getSaleReturnedBarcodeSet = (
  saleId: string,
  allSales: SalesRecord[],
): Set<string> => {
  const barcodes = new Set<string>();
  allSales.forEach((s) => {
    if (!s.isDeleted && s.isReturn && s.originalSaleId === saleId) {
      s.items.forEach((it) => {
        if (it.barcode) barcodes.add(it.barcode.trim().toLowerCase());
      });
    }
  });
  return barcodes;
};

export const isSaleFullyReturned = (
  sale: SalesRecord,
  allSales: SalesRecord[],
): boolean => {
  if (sale.isReturn) return false;
  if (sale.auditLog?.some((l) => l.includes("استرجاع كامل"))) return true;
  if (!sale.items || sale.items.length === 0) return true;
  const returnedRemaining = getSaleReturnedQtyMap(sale.id, allSales);
  return sale.items.every((it) => {
    const availRet = returnedRemaining.get(it.itemId) || 0;
    const consumed = Math.min(availRet, it.quantity);
    returnedRemaining.set(it.itemId, availRet - consumed);
    return it.quantity - consumed <= 0;
  });
};

export const getReturnedOriginalSaleIds = (
  allSales: SalesRecord[],
): Set<string> => {
  const ids = new Set<string>();
  allSales.forEach((s) => {
    if (!s.isDeleted && !s.isReturn && isSaleFullyReturned(s, allSales)) {
      ids.add(s.id);
    }
  });
  return ids;
};

export type BarcodeReturnLookupResult =
  | { status: "empty" }
  | {
      status: "sold";
      code: string;
      item: InventoryItem;
      instance: InventoryInstance;
      linkedSale?: SalesRecord;
      estimatedRefund: number;
    }
  | {
      status: "available";
      code: string;
      item: InventoryItem;
      instance: InventoryInstance;
    }
  | {
      status: "prefix_match";
      code: string;
      item: InventoryItem;
      soldInstances: InventoryInstance[];
    }
  | { status: "not_found"; code: string };

const computeUnitRefundBreakdown = (
  sale: SalesRecord,
  soldItem: SalesRecord["items"][number],
  inventory: InventoryItem[],
  allSales: SalesRecord[],
) => {
  const unitPrice = soldItem.price || 0;
  const oldSubtotal =
    sale.subtotal ??
    sale.items.reduce((sum, i) => sum + (i.price || 0) * (i.quantity || 0), 0);
  const ratio = oldSubtotal > 0 ? Math.min(1, unitPrice / oldSubtotal) : 0;
  const unitDiscount = Math.round((sale.discount || 0) * ratio * 100) / 100;
  const afterDiscount = Math.max(0, unitPrice - unitDiscount);
  const effectiveRate = sale.taxRateApplied || 0;
  const unitTax =
    effectiveRate > 0 && !sale.taxInclusiveApplied
      ? Math.round(afterDiscount * (effectiveRate / 100) * 100) / 100
      : effectiveRate > 0 && sale.taxInclusiveApplied
        ? Math.round((afterDiscount - afterDiscount / (1 + effectiveRate / 100)) * 100) / 100
        : 0;
  let unitNet =
    effectiveRate > 0 && !sale.taxInclusiveApplied
      ? Math.round((afterDiscount + unitTax) * 100) / 100
      : Math.round(afterDiscount * 100) / 100;

  const alreadyRefunded = getSaleAlreadyRefundedNet(sale.id, allSales);
  const maxRemainingNet = Math.max(0, Math.round(((sale.netAmount || 0) - alreadyRefunded) * 100) / 100);
  if (unitNet > maxRemainingNet) {
    unitNet = maxRemainingNet;
  }

  let unitCost = soldItem.purchasePrice || 0;
  if (unitCost === 0) {
    const invRef = inventory.find((i) => i.id === soldItem.itemId);
    if (invRef) unitCost = invRef.purchasePrice || 0;
  }
  const unitProfit =
    Math.round(
      (afterDiscount - (sale.taxInclusiveApplied ? unitTax : 0) - unitCost) * 100,
    ) / 100;

  return {
    unitSubtotal: Math.round(unitPrice * 100) / 100,
    unitDiscount,
    unitTax,
    unitNet,
    unitCost: Math.round(unitCost * 100) / 100,
    unitProfit,
  };
};

export const findBarcodeReturnLookup = (
  inventory: InventoryItem[],
  sales: SalesRecord[],
  rawCode: string,
): BarcodeReturnLookupResult => {
  const cleanCode = (normalizeScannedBarcode(rawCode) || rawCode).trim();
  if (!cleanCode) return { status: "empty" };
  const lower = cleanCode.toLowerCase();

  for (const item of inventory) {
    if (item.isDeleted) continue;
    const soldInst = item.instances.find(
      (inst) => inst.barcode.toLowerCase() === lower && inst.status === "sold",
    );
    if (soldInst) {
      const linkedSale = soldInst.soldToOrderId
        ? sales.find((s) => !s.isDeleted && s.id === soldInst.soldToOrderId)
        : undefined;
      let estimatedRefund = item.sellingPrice || 0;
      if (linkedSale) {
        const soldLine = linkedSale.items.find((i) => i.itemId === item.id);
        if (soldLine) {
          estimatedRefund = computeUnitRefundBreakdown(
            linkedSale,
            soldLine,
            inventory,
            sales,
          ).unitNet;
        }
      }
      return {
        status: "sold",
        code: soldInst.barcode,
        item,
        instance: soldInst,
        linkedSale,
        estimatedRefund,
      };
    }

    const availInst = item.instances.find(
      (inst) => inst.barcode.toLowerCase() === lower && inst.status === "available",
    );
    if (availInst) {
      return {
        status: "available",
        code: availInst.barcode,
        item,
        instance: availInst,
      };
    }
  }

  const prefixItem = inventory.find(
    (i) => !i.isDeleted && i.baseBarcodePrefix.toLowerCase() === lower,
  );
  if (prefixItem) {
    const soldInstances = prefixItem.instances.filter((inst) => inst.status === "sold");
    return {
      status: "prefix_match",
      code: prefixItem.baseBarcodePrefix,
      item: prefixItem,
      soldInstances,
    };
  }

  return { status: "not_found", code: cleanCode };
};

export interface ReturnOperationResult {
  updatedInventory: InventoryItem[];
  updatedSales: SalesRecord[];
  creditMemo: SalesRecord | null;
  linkedSaleFound: boolean;
  isFullCompletion: boolean;
  refundedAmount: number;
}

export const executeUnitReturn = (params: {
  inventory: InventoryItem[];
  sales: SalesRecord[];
  itemId: string;
  barcode?: string;
  sale?: SalesRecord;
  activeShiftId?: string;
  reason?: string;
  refundMethod?: PaymentMethod;
}): ReturnOperationResult => {
  const {
    inventory,
    sales,
    itemId,
    barcode,
    sale: explicitSale,
    activeShiftId,
    reason,
    refundMethod = "cash",
  } = params;

  const now = new Date().toISOString();
  const dateAr = new Date().toLocaleString("ar-EG");
  const reasonSuffix = reason?.trim() ? ` (${reason.trim()})` : "";

  const targetItem = inventory.find((i) => !i.isDeleted && i.id === itemId);
  const targetInstance = targetItem
    ? barcode
      ? targetItem.instances.find((inst) => inst.barcode === barcode && inst.status === "sold")
      : explicitSale
        ? targetItem.instances.find(
            (inst) => inst.status === "sold" && inst.soldToOrderId === explicitSale.id,
          )
        : undefined
    : undefined;

  const resolvedSaleId = explicitSale?.id || targetInstance?.soldToOrderId;
  const targetSale = resolvedSaleId
    ? sales.find((s) => !s.isDeleted && !s.isReturn && s.id === resolvedSaleId)
    : undefined;

  const updatedInventory = inventory.map((item) => {
    if (item.id !== itemId || item.isService) return item;
    let restoredOnce = false;
    const newInstances = item.instances.map((inst) => {
      const matchesTarget = barcode
        ? inst.barcode === barcode && inst.status === "sold"
        : !restoredOnce &&
          inst.status === "sold" &&
          (!resolvedSaleId || inst.soldToOrderId === resolvedSaleId);
      if (matchesTarget && !restoredOnce) {
        restoredOnce = true;
        return {
          ...inst,
          status: "available" as const,
          soldDate: undefined,
          soldToOrderId: undefined,
        };
      }
      return inst;
    });
    const descCode = targetInstance?.barcode || barcode || `#${resolvedSaleId?.slice(-4) || ""}`;
    return {
      ...item,
      instances: newInstances,
      movements: [
        ...(item.movements || []),
        {
          id: `${Date.now()}-${Math.random()}`,
          type: "return" as const,
          quantity: 1,
          date: now,
          description: `مرتجع سريع قطعة ${descCode}${reasonSuffix}`,
        },
      ],
      lastModified: now,
    };
  });

  if (!targetSale) {
    return {
      updatedInventory,
      updatedSales: sales,
      creditMemo: null,
      linkedSaleFound: false,
      isFullCompletion: false,
      refundedAmount: targetItem?.sellingPrice || 0,
    };
  }

  const normalizedBarcode = (targetInstance?.barcode || barcode || "").trim().toLowerCase();
  const soldLine =
    (normalizedBarcode
      ? targetSale.items.find(
          (i) =>
            i.itemId === itemId &&
            (i.barcode || "").trim().toLowerCase() === normalizedBarcode,
        )
      : undefined) ||
    targetSale.items.find((i) => i.itemId === itemId) || {
      itemId,
      itemName: targetItem?.name || "صنف",
      barcode: targetInstance?.barcode || barcode || "",
      price: targetItem?.sellingPrice || 0,
      purchasePrice: targetItem?.purchasePrice || 0,
      quantity: 1,
    };

  const totalSoldUnits = targetSale.items.reduce(
    (sum, it) => sum + (it.quantity || 0),
    0,
  );
  const returnedBefore = getSaleReturnedQtyMap(targetSale.id, sales);
  let totalReturnedBefore = 0;
  returnedBefore.forEach((qty) => {
    totalReturnedBefore += qty;
  });
  const remainingUnitsAfter = Math.max(0, totalSoldUnits - (totalReturnedBefore + 1));

  const isFullCompletion = remainingUnitsAfter === 0;
  const breakdown = computeUnitRefundBreakdown(targetSale, soldLine, inventory, sales);
  const alreadyRefunded = getSaleAlreadyRefundedNet(targetSale.id, sales);
  const refundNet = isFullCompletion
    ? Math.max(0, Math.round(((targetSale.netAmount || 0) - alreadyRefunded) * 100) / 100)
    : breakdown.unitNet;

  const returnMemoId = `RET-${Date.now().toString().slice(-6)}-${targetSale.id.slice(-4)}`;
  const unitLabel = targetInstance?.barcode || barcode || soldLine.itemName;

  const creditMemo: SalesRecord = {
    id: returnMemoId,
    date: now,
    customerName: targetSale.customerName,
    customerPhone: targetSale.customerPhone,
    items: [
      {
        ...soldLine,
        barcode: targetInstance?.barcode || barcode || soldLine.barcode,
        quantity: 1,
      },
    ],
    subtotal: breakdown.unitSubtotal,
    totalAmount: breakdown.unitSubtotal,
    discount: breakdown.unitDiscount,
    discountDetails: targetSale.discountDetails,
    taxAmount: breakdown.unitTax,
    taxRateApplied: targetSale.taxRateApplied,
    taxInclusiveApplied: targetSale.taxInclusiveApplied,
    netAmount: refundNet,
    totalCost: breakdown.unitCost,
    profit: breakdown.unitProfit,
    payments: [{ method: refundMethod, amount: refundNet }],
    shiftId: activeShiftId,
    isReturn: true,
    originalSaleId: targetSale.id,
    auditLog: [
      `${isFullCompletion ? "إشعار مرتجع (استكمال كامل)" : "إشعار مرتجع جزئي"}: 1 × ${soldLine.itemName} (${unitLabel}) من الفاتورة #${targetSale.id.slice(-6)}${reasonSuffix} بتاريخ ${dateAr}`,
    ],
    isDeleted: false,
    lastModified: now,
  };

  const updatedOriginal: SalesRecord = {
    ...targetSale,
    isDeleted: false,
    lastModified: now,
    auditLog: [
      ...(targetSale.auditLog || []),
      isFullCompletion
        ? `استرجاع كامل للفاتورة عبر إشعار #${returnMemoId.slice(-6)} (${unitLabel})${reasonSuffix} بتاريخ ${dateAr}`
        : `مرتجع جزئي: 1 × ${soldLine.itemName} (${unitLabel}) عبر إشعار #${returnMemoId.slice(-6)}${reasonSuffix} بتاريخ ${dateAr}`,
    ],
  };

  return {
    updatedInventory,
    updatedSales: [
      creditMemo,
      ...sales.map((s) => (s.id === targetSale.id ? updatedOriginal : s)),
    ],
    creditMemo,
    linkedSaleFound: true,
    isFullCompletion,
    refundedAmount: refundNet,
  };
};

export const executeFullSaleReturn = (params: {
  inventory: InventoryItem[];
  sales: SalesRecord[];
  sale: SalesRecord;
  activeShiftId?: string;
  reason?: string;
  refundMethod?: PaymentMethod;
}): ReturnOperationResult | null => {
  const {
    inventory,
    sales,
    sale,
    activeShiftId,
    reason,
    refundMethod,
  } = params;

  if (sale.isReturn || isSaleFullyReturned(sale, sales)) return null;

  const now = new Date().toISOString();
  const dateAr = new Date().toLocaleString("ar-EG");
  const reasonSuffix = reason?.trim() ? ` (${reason.trim()})` : "";
  const returnedBefore = getSaleReturnedQtyMap(sale.id, sales);
  const returnedBarcodes = getSaleReturnedBarcodeSet(sale.id, sales);
  const alreadyRefunded = getSaleAlreadyRefundedNet(sale.id, sales);

  // Pass 1: deduct lines whose exact serialized barcode was already returned
  const consumedByItem = new Map<string, number>();
  const afterExactMatches = sale.items
    .map((it) => {
      const bc = (it.barcode || "").trim().toLowerCase();
      if (it.quantity === 1 && bc && returnedBarcodes.has(bc)) {
        const retTotal = returnedBefore.get(it.itemId) || 0;
        const alreadyConsumed = consumedByItem.get(it.itemId) || 0;
        if (alreadyConsumed < retTotal) {
          consumedByItem.set(it.itemId, alreadyConsumed + 1);
          returnedBarcodes.delete(bc);
          return null;
        }
      }
      return it;
    })
    .filter((it): it is NonNullable<typeof it> => Boolean(it));

  // Pass 2: deduct any remaining unattributed returned qty per itemId sequentially
  const remainingItems = afterExactMatches
    .map((it) => {
      const retLeft = Math.max(
        0,
        (returnedBefore.get(it.itemId) || 0) - (consumedByItem.get(it.itemId) || 0),
      );
      if (retLeft <= 0) return it;
      const take = Math.min(retLeft, it.quantity);
      consumedByItem.set(it.itemId, (consumedByItem.get(it.itemId) || 0) + take);
      const remQty = it.quantity - take;
      return remQty > 0 ? { ...it, quantity: remQty } : null;
    })
    .filter((it): it is NonNullable<typeof it> => Boolean(it));

  if (remainingItems.length === 0) return null;

  const remainingNet = Math.max(
    0,
    Math.round(((sale.netAmount || 0) - alreadyRefunded) * 100) / 100,
  );
  const remainingSubtotal =
    Math.round(
      remainingItems.reduce((sum, it) => sum + (it.price || 0) * it.quantity, 0) * 100,
    ) / 100;
  const remainingCost =
    Math.round(
      remainingItems.reduce((sum, it) => sum + (it.purchasePrice || 0) * it.quantity, 0) * 100,
    ) / 100;
  const returnTaxAmount = alreadyRefunded > 0 ? 0 : sale.taxAmount || 0;
  const remainingProfit =
    Math.round((remainingNet - returnTaxAmount - remainingCost) * 100) / 100;

  const returnMemoId = `RET-${Date.now().toString().slice(-6)}-${sale.id.slice(-4)}`;

  const updatedOriginal: SalesRecord = {
    ...sale,
    isDeleted: false,
    lastModified: now,
    auditLog: [
      ...(sale.auditLog || []),
      `استرجاع كامل للفاتورة عبر إشعار #${returnMemoId.slice(-6)}${reasonSuffix} بتاريخ ${dateAr}`,
    ],
  };

  const paymentsToRecord =
    refundMethod
      ? [{ method: refundMethod, amount: remainingNet }]
      : alreadyRefunded > 0
        ? [{ method: "cash" as PaymentMethod, amount: remainingNet }]
        : sale.payments;

  const creditMemo: SalesRecord = {
    id: returnMemoId,
    date: now,
    customerName: sale.customerName,
    customerPhone: sale.customerPhone,
    items: remainingItems,
    subtotal: remainingSubtotal,
    totalAmount: remainingSubtotal,
    discount: alreadyRefunded > 0 ? 0 : sale.discount,
    discountType: sale.discountType,
    discountValue: sale.discountValue,
    discountDetails: sale.discountDetails,
    taxAmount: returnTaxAmount,
    taxRateApplied: sale.taxRateApplied,
    taxInclusiveApplied: sale.taxInclusiveApplied,
    roundingAdjustment: alreadyRefunded > 0 ? 0 : sale.roundingAdjustment,
    netAmount: remainingNet,
    totalCost: remainingCost,
    profit: remainingProfit,
    payments: paymentsToRecord,
    shiftId: activeShiftId,
    isReturn: true,
    originalSaleId: sale.id,
    auditLog: [
      `إشعار مرتجع كامل للفاتورة #${sale.id.slice(-6)}${reasonSuffix} بتاريخ ${dateAr}`,
    ],
    isDeleted: false,
    lastModified: now,
  };

  const updatedInventory = [...inventory];
  remainingItems.forEach((soldItem) => {
    const invItemIdx = updatedInventory.findIndex((i) => i.id === soldItem.itemId);
    if (invItemIdx >= 0) {
      const invItem = updatedInventory[invItemIdx];
      if (invItem.isService) return;
      let restoredCount = 0;
      const targetBcLower = (soldItem.barcode || "").trim().toLowerCase();
      // Prefer restoring the exact serialized barcode first if it was recorded on the line
      let newInstances = invItem.instances.map((inst) => {
        if (
          targetBcLower &&
          restoredCount < soldItem.quantity &&
          inst.status === "sold" &&
          inst.soldToOrderId === sale.id &&
          inst.barcode.trim().toLowerCase() === targetBcLower
        ) {
          restoredCount++;
          return {
            ...inst,
            status: "available" as const,
            soldDate: undefined,
            soldToOrderId: undefined,
          };
        }
        return inst;
      });
      if (restoredCount < soldItem.quantity) {
        newInstances = newInstances.map((inst) => {
          if (
            inst.status === "sold" &&
            inst.soldToOrderId === sale.id &&
            restoredCount < soldItem.quantity
          ) {
            restoredCount++;
            return {
              ...inst,
              status: "available" as const,
              soldDate: undefined,
              soldToOrderId: undefined,
            };
          }
          return inst;
        });
      }
      updatedInventory[invItemIdx] = {
        ...invItem,
        instances: newInstances,
        movements: [
          ...(invItem.movements || []),
          {
            id: `${Date.now()}-${Math.random()}`,
            type: "return" as const,
            quantity: restoredCount || soldItem.quantity,
            date: now,
            description: `مرتجع فاتورة #${sale.id.slice(-4)}${reasonSuffix}`,
          },
        ],
        lastModified: now,
      };
    }
  });

  return {
    updatedInventory,
    updatedSales: [
      creditMemo,
      ...sales.map((s) => (s.id === sale.id ? updatedOriginal : s)),
    ],
    creditMemo,
    linkedSaleFound: true,
    isFullCompletion: true,
    refundedAmount: remainingNet,
  };
};

