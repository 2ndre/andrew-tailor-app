import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  PackageCheck,
  Printer,
  Receipt,
  RotateCcw,
  Scan,
  ScanLine,
  Search,
  User,
  X,
} from "lucide-react";
import {
  InventoryItem,
  PaymentMethod,
  SalesRecord,
} from "../types";
import {
  buildPosThermalReceiptHtml,
  executeFullSaleReturn,
  executeUnitReturn,
  findBarcodeReturnLookup,
  getSaleAlreadyRefundedNet,
  getSaleReturnedQtyMap,
  isSaleFullyReturned,
  loadActiveShift,
  paymentMethodLabel,
} from "../services/inventoryPosService";
import { loadSettings } from "../services/settingsService";
import { normalizeScannedBarcode } from "../services/barcodeHardwareService";
import { playClick, playError, playScanSuccess } from "../services/audioService";
import { hapticImpactLight, hapticSelectionChanged } from "../services/hapticsService";
import { useBarcodeScanner } from "../hooks/useBarcodeScanner";
import { useBackButton } from "../hooks/useBackButton";
import { useAppStore } from "../store/useAppStore";
import QRScannerModal from "./QRScannerModal";
import ConfirmModal from "./ConfirmModal";
import PrintPreviewModal from "./PrintPreviewModal";

interface QuickReturnModalProps {
  isOpen: boolean;
  onClose: () => void;
  inventory: InventoryItem[];
  sales: SalesRecord[];
  onTransaction: (
    newInventory: InventoryItem[],
    newSales: SalesRecord[],
  ) => void;
  activeShiftId?: string;
}

const RETURN_REASONS = [
  "تبديل مقاس",
  "تغيير موديل / لون",
  "عيب تصنيع",
  "استرجاع نقدي",
] as const;

const REFUND_METHODS: Array<{ id: PaymentMethod; label: string }> = [
  { id: "cash", label: "نقدي (كاش)" },
  { id: "transfer", label: "تحويل بنكي" },
  { id: "card", label: "شبكة / بطاقة" },
  { id: "credit", label: "خصم من الآجل" },
];

interface SessionReturnEntry {
  id: string;
  label: string;
  refundedAmount: number;
  creditMemo: SalesRecord | null;
  timeLabel: string;
}

export const QuickReturnModal: React.FC<QuickReturnModalProps> = ({
  isOpen,
  onClose,
  inventory,
  sales,
  onTransaction,
  activeShiftId,
}) => {
  const showDialog = useAppStore((s) => s.showDialog);
  const storeSettings = useAppStore((s) => s.settings);

  const [mode, setMode] = useState<"barcode" | "invoices">("barcode");
  const [barcodeInput, setBarcodeInput] = useState("");
  const [invoiceSearch, setInvoiceSearch] = useState("");
  const [invoicePeriod, setInvoicePeriod] = useState<"all" | "today" | "week">("all");
  const [expandedSaleId, setExpandedSaleId] = useState<string | null>(null);
  const [reasonPreset, setReasonPreset] = useState<string>("");
  const [customReason, setCustomReason] = useState("");
  const [refundMethod, setRefundMethod] = useState<PaymentMethod>("cash");

  const [showScanner, setShowScanner] = useState(false);
  const [confirmFullSale, setConfirmFullSale] = useState<SalesRecord | null>(null);
  const [sessionReturns, setSessionReturns] = useState<SessionReturnEntry[]>([]);

  const [showPrintPreview, setShowPrintPreview] = useState(false);
  const [printHtml, setPrintHtml] = useState("");
  const [printTitle, setPrintTitle] = useState("");
  const [printFormat, setPrintFormat] = useState<any>("58mm");

  const barcodeInputRef = useRef<HTMLInputElement>(null);

  const resolvedShiftId = useMemo(
    () => activeShiftId || loadActiveShift()?.id,
    [activeShiftId, isOpen],
  );

  const effectiveReason = (customReason.trim() || reasonPreset).trim();

  useEffect(() => {
    if (!isOpen) return;
    setMode("barcode");
    setBarcodeInput("");
    setInvoiceSearch("");
    setInvoicePeriod("all");
    setExpandedSaleId(null);
    setReasonPreset("");
    setCustomReason("");
    setRefundMethod("cash");
    setConfirmFullSale(null);
    setSessionReturns([]);
    setShowScanner(false);
    setShowPrintPreview(false);
    const timer = setTimeout(() => {
      barcodeInputRef.current?.focus();
    }, 80);
    return () => clearTimeout(timer);
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (showPrintPreview) {
          setShowPrintPreview(false);
          return;
        }
        if (confirmFullSale) {
          setConfirmFullSale(null);
          return;
        }
        if (showScanner) {
          setShowScanner(false);
          return;
        }
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, showPrintPreview, confirmFullSale, showScanner, onClose]);

  useBackButton(() => {
    onClose();
  }, isOpen && !showScanner && !confirmFullSale && !showPrintPreview);

  useBarcodeScanner(
    (rawCode) => {
      const code = (normalizeScannedBarcode(rawCode) || rawCode).trim();
      if (!code) return;
      setMode("barcode");
      setBarcodeInput(code);
      hapticSelectionChanged();
    },
    isOpen && !showScanner && !confirmFullSale && !showPrintPreview,
    { priority: 25 },
  );

  const barcodeLookup = useMemo(
    () => findBarcodeReturnLookup(inventory, sales, barcodeInput),
    [inventory, sales, barcodeInput],
  );

  const filteredInvoices = useMemo(() => {
    const q = invoiceSearch.trim().toLowerCase();
    const now = Date.now();
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);
    const todayMs = startOfToday.getTime();
    const weekMs = now - 7 * 24 * 60 * 60 * 1000;

    return sales
      .filter((s) => {
        if (s.isDeleted || s.isReturn) return false;
        const saleMs = new Date(s.date).getTime();
        if (invoicePeriod === "today" && saleMs < todayMs) return false;
        if (invoicePeriod === "week" && saleMs < weekMs) return false;

        if (!q) return true;
        const haystack = [
          s.id,
          s.id.slice(-6),
          s.customerName || "",
          s.customerPhone || "",
          ...s.items.map((it) => `${it.itemName} ${it.barcode}`),
        ]
          .join(" ")
          .toLowerCase();
        return haystack.includes(q);
      })
      .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
      .slice(0, 40);
  }, [sales, invoiceSearch, invoicePeriod]);

  const recordSessionReturn = (
    label: string,
    refundedAmount: number,
    creditMemo: SalesRecord | null,
  ) => {
    setSessionReturns((prev) => [
      {
        id: creditMemo?.id || `ret-${Date.now()}`,
        label,
        refundedAmount,
        creditMemo,
        timeLabel: new Date().toLocaleTimeString("ar-EG", {
          hour: "2-digit",
          minute: "2-digit",
        }),
      },
      ...prev,
    ]);
  };

  const handlePrintCreditMemo = async (memo: SalesRecord) => {
    try {
      const currentSettings = loadSettings();
      const html = await buildPosThermalReceiptHtml(memo, currentSettings);
      const format =
        localStorage.getItem("andrew_default_paper_thermal") ||
        currentSettings?.defaultThermalPaperSize ||
        currentSettings?.defaultPaperSize ||
        "58mm";
      setPrintHtml(html);
      setPrintTitle(`إشعار مرتجع #${memo.id.slice(-4)}`);
      setPrintFormat(format);
      setShowPrintPreview(true);
    } catch {
      showDialog({
        title: "تعذر الطباعة",
        message: "حدث خطأ أثناء تجهيز إشعار المرتجع للطباعة.",
        variant: "danger",
      });
    }
  };

  const handleConfirmBarcodeReturn = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (barcodeLookup.status !== "sold") {
      playError();
      if (barcodeLookup.status === "available") {
        showDialog({
          title: "القطعة غير مباعة",
          message: `القطعة (${barcodeLookup.code}) متاحة بالفعل في المخزون ولم تُبع.`,
          variant: "info",
        });
      } else if (barcodeLookup.status === "not_found") {
        showDialog({
          title: "غير موجود بالباركود",
          message:
            "لم يتم العثور على قطعة مباعة بهذا الباركود. جرّب البحث برقم الفاتورة أو اسم العميل.",
          variant: "danger",
        });
      }
      return;
    }

    const result = executeUnitReturn({
      inventory,
      sales,
      itemId: barcodeLookup.item.id,
      barcode: barcodeLookup.instance.barcode,
      sale: barcodeLookup.linkedSale,
      activeShiftId: resolvedShiftId,
      reason: effectiveReason,
      refundMethod,
    });

    onTransaction(result.updatedInventory, result.updatedSales);
    playScanSuccess();
    hapticImpactLight();

    recordSessionReturn(
      `${barcodeLookup.item.name} (${barcodeLookup.instance.barcode})`,
      result.refundedAmount,
      result.creditMemo,
    );
    setBarcodeInput("");
    setCustomReason("");
    setTimeout(() => barcodeInputRef.current?.focus(), 60);

    if (!result.linkedSaleFound) {
      showDialog({
        title: "تمت الإعادة للمخزون",
        message:
          "تمت إعادة القطعة للمخزون، ولكن لم يُعثر على فاتورة بيع مرتبطة بها لتسجيل قيد نقدي.",
        variant: "info",
      });
    }
  };

  const handlePartialItemReturn = (sale: SalesRecord, itemId: string, itemName: string) => {
    const result = executeUnitReturn({
      inventory,
      sales,
      itemId,
      sale,
      activeShiftId: resolvedShiftId,
      reason: effectiveReason,
      refundMethod,
    });

    onTransaction(result.updatedInventory, result.updatedSales);
    playScanSuccess();
    hapticImpactLight();
    recordSessionReturn(
      `${itemName} · فاتورة #${sale.id.slice(-6)}`,
      result.refundedAmount,
      result.creditMemo,
    );
  };

  const handleConfirmFullSaleReturn = () => {
    if (!confirmFullSale) return;
    const result = executeFullSaleReturn({
      inventory,
      sales,
      sale: confirmFullSale,
      activeShiftId: resolvedShiftId,
      reason: effectiveReason,
      refundMethod,
    });
    const saleRef = confirmFullSale;
    setConfirmFullSale(null);

    if (!result) {
      showDialog({
        title: "مسترجعة مسبقاً",
        message: "تم استرجاع جميع أصناف هذه الفاتورة بالفعل.",
        variant: "info",
      });
      return;
    }

    onTransaction(result.updatedInventory, result.updatedSales);
    playScanSuccess();
    hapticImpactLight();
    recordSessionReturn(
      `مرتجع كامل فاتورة #${saleRef.id.slice(-6)}`,
      result.refundedAmount,
      result.creditMemo,
    );
  };

  if (!isOpen) return null;

  const sessionTotalRefund = sessionReturns.reduce(
    (sum, r) => sum + r.refundedAmount,
    0,
  );

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="مرتجع سريع"
      dir="rtl"
      className="fixed inset-0 z-[105] bg-black/70 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4 animate-fade-in"
      onClick={onClose}
    >
      <div
        className="bg-white dark:bg-slate-900 rounded-2xl w-full max-w-2xl max-h-[92vh] shadow-2xl border border-slate-200 dark:border-slate-800 flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Header */}
        <div className="bg-slate-900 px-4 py-3.5 text-white flex items-center justify-between gap-3 shrink-0 border-b border-slate-800">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-rose-500/15 text-rose-400 flex items-center justify-center shrink-0">
              <RotateCcw size={20} />
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-black leading-tight">مرتجع سريع</h2>
              <div className="flex items-center gap-1.5 text-[11px] text-slate-400 mt-0.5 truncate">
                <span>استرجاع بالباركود أو الفاتورة</span>
                <span aria-hidden="true">·</span>
                <span className={resolvedShiftId ? "text-emerald-400" : "text-amber-400"}>
                  {resolvedShiftId ? "مرتبط بالوردية النشطة" : "بدون وردية مفتوحة"}
                </span>
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              playClick();
              onClose();
            }}
            className="min-w-[44px] min-h-[44px] rounded-xl bg-white/10 hover:bg-white/15 text-slate-300 hover:text-white flex items-center justify-center transition shrink-0"
            aria-label="إغلاق المرتجع السريع"
          >
            <X size={20} />
          </button>
        </div>

        {/* Mode Switcher + Refund Options */}
        <div className="p-3 sm:p-4 bg-slate-50 dark:bg-slate-900/80 border-b border-slate-200 dark:border-slate-800 space-y-3 shrink-0">
          <div className="grid grid-cols-2 gap-1.5 p-1 bg-slate-200/80 dark:bg-slate-800 rounded-xl">
            <button
              type="button"
              onClick={() => {
                playClick();
                setMode("barcode");
                setTimeout(() => barcodeInputRef.current?.focus(), 60);
              }}
              className={`min-h-[44px] px-3 py-2 rounded-lg text-xs font-black flex items-center justify-center gap-2 transition whitespace-nowrap ${
                mode === "barcode"
                  ? "bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm"
                  : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
              }`}
            >
              <ScanLine size={16} />
              <span>مسح / باركود القطعة</span>
            </button>
            <button
              type="button"
              onClick={() => {
                playClick();
                setMode("invoices");
              }}
              className={`min-h-[44px] px-3 py-2 rounded-lg text-xs font-black flex items-center justify-center gap-2 transition whitespace-nowrap ${
                mode === "invoices"
                  ? "bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm"
                  : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
              }`}
            >
              <Receipt size={16} />
              <span>بحث بالفواتير والعملاء</span>
            </button>
          </div>

          {/* Shared Return Reason & Refund Method Controls */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div>
              <label className="block text-[11px] font-bold text-slate-500 dark:text-slate-400 mb-1">
                طريقة رد المبلغ
              </label>
              <select
                value={refundMethod}
                onChange={(e) => setRefundMethod(e.target.value as PaymentMethod)}
                className="w-full min-h-[40px] px-3 py-1.5 text-xs font-bold bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded-xl outline-none focus:ring-2 focus:ring-rose-500/40"
              >
                {REFUND_METHODS.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-500 dark:text-slate-400 mb-1">
                سبب الاسترجاع (اختياري)
              </label>
              <div className="flex gap-1.5">
                <select
                  value={reasonPreset}
                  onChange={(e) => {
                    setReasonPreset(e.target.value);
                    if (e.target.value) setCustomReason("");
                  }}
                  className="flex-1 min-h-[40px] px-2.5 py-1.5 text-xs font-bold bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded-xl outline-none focus:ring-2 focus:ring-rose-500/40"
                >
                  <option value="">بدون تحديد سبب</option>
                  {RETURN_REASONS.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  value={customReason}
                  onChange={(e) => setCustomReason(e.target.value)}
                  placeholder="أو اكتب سبباً..."
                  className="w-32 sm:w-36 min-h-[40px] px-2.5 py-1.5 text-xs font-medium bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded-xl outline-none focus:ring-2 focus:ring-rose-500/40"
                />
              </div>
            </div>
          </div>
        </div>

        {/* Main Body */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4 custom-scrollbar">
          {mode === "barcode" ? (
            <div className="space-y-4">
              <form onSubmit={handleConfirmBarcodeReturn} className="space-y-2.5">
                <label className="block text-xs font-bold text-slate-600 dark:text-slate-300">
                  امسح باركود القطعة أو اكتبه يدوياً للتحقق الفوري قبل الإرجاع
                </label>
                <div className="flex gap-2">
                  <div className="relative flex-1">
                    <input
                      ref={barcodeInputRef}
                      type="text"
                      value={barcodeInput}
                      onChange={(e) => setBarcodeInput(e.target.value)}
                      placeholder="باركود القطعة (مثال: FAB-100-1)..."
                      className="w-full min-h-[46px] pr-3.5 pl-10 py-2.5 bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl outline-none font-mono font-bold text-sm text-slate-900 dark:text-white focus:ring-2 focus:ring-rose-500/50 focus:border-rose-500"
                      dir="ltr"
                      autoFocus
                    />
                    {barcodeInput ? (
                      <button
                        type="button"
                        onClick={() => {
                          setBarcodeInput("");
                          barcodeInputRef.current?.focus();
                        }}
                        className="absolute left-2 top-1/2 -translate-y-1/2 p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-white"
                        aria-label="مسح الباركود المدخل"
                      >
                        <X size={16} />
                      </button>
                    ) : (
                      <ScanLine
                        size={18}
                        className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
                      />
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowScanner(true)}
                    className="min-w-[46px] min-h-[46px] px-3.5 bg-slate-800 hover:bg-slate-700 text-white rounded-xl flex items-center justify-center gap-1.5 text-xs font-bold whitespace-nowrap shrink-0 transition"
                    title="فتح الكاميرا لمسح الباركود"
                  >
                    <Scan size={20} />
                    <span className="hidden sm:inline">الكاميرا</span>
                  </button>
                </div>
              </form>

              {/* Live Lookup Feedback */}
              {barcodeLookup.status === "sold" && (
                <div className="p-4 rounded-xl border border-emerald-200 dark:border-emerald-900/50 bg-emerald-50/60 dark:bg-emerald-950/20 space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-[11px] font-bold text-emerald-700 dark:text-emerald-400 flex items-center gap-1.5">
                        <PackageCheck size={14} />
                        <span>قطعة مباعة جاهزة للاسترجاع</span>
                      </div>
                      <h3 className="text-base font-black text-slate-900 dark:text-white mt-0.5 truncate">
                        {barcodeLookup.item.name}
                      </h3>
                      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600 dark:text-slate-300 mt-1">
                        <span className="font-mono font-bold" dir="ltr">
                          {barcodeLookup.instance.barcode}
                        </span>
                        {barcodeLookup.linkedSale && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>
                              فاتورة #{barcodeLookup.linkedSale.id.slice(-6)}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span>
                              {barcodeLookup.linkedSale.customerName || "عميل نقدي"}
                            </span>
                          </>
                        )}
                      </div>
                      {barcodeLookup.instance.soldDate && (
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                          تاريخ البيع:{" "}
                          {new Date(barcodeLookup.instance.soldDate).toLocaleString(
                            "ar-EG",
                            { dateStyle: "short", timeStyle: "short" },
                          )}
                        </div>
                      )}
                    </div>
                    <div className="text-left shrink-0">
                      <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                        صافي الاسترداد
                      </div>
                      <div className="text-xl font-black text-rose-600 dark:text-rose-400 tabular-nums">
                        {storeSettings.enablePrivacyMode
                          ? "••••"
                          : `${barcodeLookup.estimatedRefund.toFixed(2)} ج.م`}
                      </div>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => handleConfirmBarcodeReturn()}
                    className="w-full min-h-[46px] py-2.5 px-4 bg-rose-600 hover:bg-rose-700 text-white rounded-xl font-black text-sm flex items-center justify-center gap-2 transition active:scale-[0.99]"
                  >
                    <RotateCcw size={17} />
                    <span>تأكيد إرجاع القطعة للمخزون</span>
                  </button>
                </div>
              )}

              {barcodeLookup.status === "available" && (
                <div className="p-4 rounded-xl border border-amber-200 dark:border-amber-900/50 bg-amber-50/70 dark:bg-amber-950/20 flex items-start gap-3">
                  <AlertCircle
                    size={20}
                    className="text-amber-600 dark:text-amber-400 shrink-0 mt-0.5"
                  />
                  <div className="text-xs space-y-1">
                    <div className="font-black text-amber-800 dark:text-amber-300">
                      هذه القطعة متاحة بالفعل في المخزون
                    </div>
                    <p className="text-amber-700 dark:text-amber-400/90">
                      الصنف «{barcodeLookup.item.name}» بالباركود{" "}
                      <span className="font-mono font-bold" dir="ltr">
                        {barcodeLookup.code}
                      </span>{" "}
                      حالته متاح ولم يتم تسجيله كمباع.
                    </p>
                  </div>
                </div>
              )}

              {barcodeLookup.status === "prefix_match" && (
                <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-xs font-black text-slate-800 dark:text-slate-100">
                      القطع المباعة من «{barcodeLookup.item.name}»
                    </div>
                    <span className="text-[11px] font-bold text-slate-500 tabular-nums">
                      {barcodeLookup.soldInstances.length} قطعة مباعة
                    </span>
                  </div>
                  {barcodeLookup.soldInstances.length === 0 ? (
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      لا توجد قطع مباعة حالياً من هذا الصنف.
                    </p>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-48 overflow-y-auto">
                      {barcodeLookup.soldInstances.slice(0, 12).map((inst) => (
                        <button
                          key={inst.barcode}
                          type="button"
                          onClick={() => setBarcodeInput(inst.barcode)}
                          className="min-h-[44px] px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:border-rose-400 text-right flex items-center justify-between gap-2 transition"
                        >
                          <span className="font-mono text-xs font-bold text-slate-800 dark:text-slate-100" dir="ltr">
                            {inst.barcode}
                          </span>
                          <span className="text-[11px] text-slate-500">
                            {inst.soldToOrderId
                              ? `#${inst.soldToOrderId.slice(-6)}`
                              : "تحديد"}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {barcodeLookup.status === "not_found" && (
                <div className="p-4 rounded-xl border border-rose-200 dark:border-rose-900/50 bg-rose-50/70 dark:bg-rose-950/20 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-start gap-2.5">
                    <AlertCircle
                      size={18}
                      className="text-rose-600 dark:text-rose-400 shrink-0 mt-0.5"
                    />
                    <div className="text-xs">
                      <div className="font-black text-rose-800 dark:text-rose-300">
                        لم يتم العثور على باركود مطابق
                      </div>
                      <p className="text-rose-700/90 dark:text-rose-400 mt-0.5">
                        تأكد من رقم الباركود أو ابحث عن الفاتورة بالاسم أو الرقم.
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setMode("invoices")}
                    className="min-h-[40px] px-3 py-1.5 rounded-xl bg-white dark:bg-slate-800 border border-rose-200 dark:border-rose-800 text-xs font-bold text-rose-700 dark:text-rose-300 whitespace-nowrap shrink-0"
                  >
                    البحث بالفواتير
                  </button>
                </div>
              )}

              {barcodeLookup.status === "empty" && (
                <div className="p-6 rounded-xl border border-dashed border-slate-200 dark:border-slate-800 text-center space-y-1.5">
                  <ScanLine size={28} className="mx-auto text-slate-400" />
                  <p className="text-xs font-bold text-slate-600 dark:text-slate-300">
                    وجّه قارئ الباركود نحو ملصق القطعة أو استخدم الكاميرا
                  </p>
                  <p className="text-[11px] text-slate-400">
                    يمكنك أيضاً التبديل إلى «بحث بالفواتير والعملاء» للاسترجاع بدون باركود.
                  </p>
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-3">
              {/* Invoice Search & Period Bar */}
              <div className="flex flex-col sm:flex-row gap-2">
                <div className="relative flex-1">
                  <Search
                    size={16}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
                  />
                  <input
                    type="text"
                    value={invoiceSearch}
                    onChange={(e) => setInvoiceSearch(e.target.value)}
                    placeholder="ابحث برقم الفاتورة، العميل، الهاتف، أو الصنف..."
                    className="w-full min-h-[44px] pr-9 pl-8 py-2 bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-bold text-slate-800 dark:text-white outline-none focus:ring-2 focus:ring-rose-500/40"
                    autoFocus
                  />
                  {invoiceSearch && (
                    <button
                      type="button"
                      onClick={() => setInvoiceSearch("")}
                      className="absolute left-2 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 dark:hover:text-white"
                      aria-label="مسح البحث"
                    >
                      <X size={14} />
                    </button>
                  )}
                </div>
                <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-xl shrink-0">
                  {(
                    [
                      { id: "all", label: "الكل" },
                      { id: "today", label: "اليوم" },
                      { id: "week", label: "7 أيام" },
                    ] as const
                  ).map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => setInvoicePeriod(p.id)}
                      className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap transition ${
                        invoicePeriod === p.id
                          ? "bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm"
                          : "text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-white"
                      }`}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Invoices List */}
              {filteredInvoices.length === 0 ? (
                <div className="py-10 text-center space-y-2 border border-dashed border-slate-200 dark:border-slate-800 rounded-xl">
                  <Receipt size={28} className="mx-auto text-slate-400" />
                  <p className="text-xs font-bold text-slate-600 dark:text-slate-300">
                    لا توجد فواتير مطابقة للبحث
                  </p>
                </div>
              ) : (
                <div className="space-y-2">
                  {filteredInvoices.map((sale) => {
                    const fullyReturned = isSaleFullyReturned(sale, sales);
                    const returnedMap = getSaleReturnedQtyMap(sale.id, sales);
                    const alreadyRefunded = getSaleAlreadyRefundedNet(sale.id, sales);
                    const isExpanded = expandedSaleId === sale.id;

                    return (
                      <div
                        key={sale.id}
                        className={`rounded-xl border transition ${
                          fullyReturned
                            ? "border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/30 opacity-70"
                            : "border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900"
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedSaleId(isExpanded ? null : sale.id)
                          }
                          className="w-full p-3 text-right flex items-center justify-between gap-3"
                        >
                          <div className="min-w-0 flex-1 space-y-1">
                            <div className="flex items-center gap-1.5 flex-wrap text-xs">
                              <span className="font-mono font-black text-slate-900 dark:text-white tabular-nums">
                                #{sale.id.slice(-6)}
                              </span>
                              <span aria-hidden="true" className="text-slate-400">
                                ·
                              </span>
                              <span className="font-bold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1">
                                <User size={12} className="text-slate-400" />
                                {sale.customerName || "عميل نقدي"}
                              </span>
                              {fullyReturned && (
                                <>
                                  <span aria-hidden="true" className="text-slate-400">
                                    ·
                                  </span>
                                  <span className="text-[11px] font-bold text-rose-600 dark:text-rose-400">
                                    مسترجعة بالكامل
                                  </span>
                                </>
                              )}
                              {!fullyReturned && alreadyRefunded > 0 && (
                                <>
                                  <span aria-hidden="true" className="text-slate-400">
                                    ·
                                  </span>
                                  <span className="text-[11px] font-bold text-amber-600 dark:text-amber-400 tabular-nums">
                                    مرتجع جزئي ({alreadyRefunded.toFixed(2)} ج.م)
                                  </span>
                                </>
                              )}
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1.5 flex-wrap">
                              <span>
                                {new Date(sale.date).toLocaleString("ar-EG", {
                                  dateStyle: "short",
                                  timeStyle: "short",
                                })}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span className="tabular-nums">
                                {sale.items.reduce((s, i) => s + i.quantity, 0)} قطعة
                              </span>
                              {sale.payments?.[0] && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span>{paymentMethodLabel(sale.payments[0].method)}</span>
                                </>
                              )}
                            </div>
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            <div className="text-left">
                              <div className="text-sm font-black text-slate-900 dark:text-white tabular-nums">
                                {storeSettings.enablePrivacyMode
                                  ? "••••"
                                  : `${(sale.netAmount || 0).toFixed(2)} ج.م`}
                              </div>
                            </div>
                            {isExpanded ? (
                              <ChevronUp size={18} className="text-slate-400" />
                            ) : (
                              <ChevronDown size={18} className="text-slate-400" />
                            )}
                          </div>
                        </button>

                        {isExpanded && (
                          <div className="px-3 pb-3 pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2">
                            <div className="divide-y divide-slate-100 dark:divide-slate-800">
                              {sale.items.map((item, idx) => {
                                const prevRet = returnedMap.get(item.itemId) || 0;
                                const remQty = Math.max(0, item.quantity - prevRet);
                                return (
                                  <div
                                    key={`${sale.id}-${item.itemId}-${idx}`}
                                    className="py-2 flex items-center justify-between gap-2 text-xs"
                                  >
                                    <div className="min-w-0">
                                      <div className="font-bold text-slate-800 dark:text-slate-100 truncate">
                                        {item.itemName}
                                      </div>
                                      <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                                        السعر: {item.price.toFixed(2)} ج.م · المباع:{" "}
                                        {item.quantity}
                                        {prevRet > 0 ? ` · مسترجع: ${prevRet}` : ""}
                                      </div>
                                    </div>
                                    {!fullyReturned && remQty > 0 ? (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          handlePartialItemReturn(
                                            sale,
                                            item.itemId,
                                            item.itemName,
                                          )
                                        }
                                        className="min-h-[38px] px-3 py-1.5 rounded-lg bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-900/50 hover:bg-rose-100 dark:hover:bg-rose-900/40 font-bold text-[11px] whitespace-nowrap shrink-0 transition"
                                      >
                                        إرجاع 1 قطعة
                                      </button>
                                    ) : (
                                      <span className="text-[11px] font-bold text-slate-400 shrink-0">
                                        مسترجع
                                      </span>
                                    )}
                                  </div>
                                );
                              })}
                            </div>

                            {!fullyReturned && (
                              <div className="pt-1 flex justify-end">
                                <button
                                  type="button"
                                  onClick={() => setConfirmFullSale(sale)}
                                  className="min-h-[40px] px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-black flex items-center gap-1.5 whitespace-nowrap transition"
                                >
                                  <RotateCcw size={14} />
                                  <span>استرجاع المتبقي من الفاتورة بالكامل</span>
                                </button>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* Session Completed Returns Log */}
          {sessionReturns.length > 0 && (
            <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-black text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                  <CheckCircle2 size={15} className="text-emerald-500" />
                  <span>المرتجعات المنفذة الآن ({sessionReturns.length})</span>
                </span>
                <span className="font-black text-rose-600 dark:text-rose-400 tabular-nums">
                  إجمالي المسترد:{" "}
                  {storeSettings.enablePrivacyMode
                    ? "••••"
                    : `${sessionTotalRefund.toFixed(2)} ج.م`}
                </span>
              </div>

              <div className="space-y-1.5">
                {sessionReturns.map((entry) => (
                  <div
                    key={entry.id}
                    className="px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700 flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-bold text-slate-800 dark:text-slate-100 truncate">
                        {entry.label}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                        {entry.timeLabel} · -{entry.refundedAmount.toFixed(2)} ج.م
                      </div>
                    </div>
                    {entry.creditMemo && (
                      <button
                        type="button"
                        onClick={() => handlePrintCreditMemo(entry.creditMemo!)}
                        className="min-h-[36px] px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 font-bold text-[11px] flex items-center gap-1 whitespace-nowrap shrink-0"
                      >
                        <Printer size={13} />
                        <span>إشعار</span>
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      <QRScannerModal
        isOpen={showScanner}
        onClose={() => setShowScanner(false)}
        onScan={(code, meta) => {
          const clean = (normalizeScannedBarcode(code) || code).trim();
          setMode("barcode");
          setBarcodeInput(clean);
          if (!meta?.continuous) setShowScanner(false);
        }}
        allowContinuous={false}
      />

      <ConfirmModal
        isOpen={Boolean(confirmFullSale)}
        title="تأكيد مرتجع الفاتورة بالكامل"
        message={
          confirmFullSale
            ? `هل تريد استرجاع جميع الأصناف المتبقية من الفاتورة #${confirmFullSale.id.slice(-6)} وإعادتها إلى المخزون؟`
            : ""
        }
        confirmText="تأكيد الاسترجاع"
        cancelText="إلغاء"
        variant="danger"
        onConfirm={handleConfirmFullSaleReturn}
        onCancel={() => setConfirmFullSale(null)}
        zIndex={120}
      />

      {showPrintPreview && (
        <PrintPreviewModal
          isOpen={showPrintPreview}
          onClose={() => setShowPrintPreview(false)}
          htmlContent={printHtml}
          title={printTitle}
          category="thermal"
          windowContext="pos_thermal"
          defaultFormat={printFormat}
        />
      )}
    </div>
  );
};

export default QuickReturnModal;
