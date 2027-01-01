import React, { useState, useRef, useEffect, useMemo } from "react";
import {
  Order,
  OrderStatus,
  OrderType,
  Measurements,
  formatDigits,
} from "../types";
import {
  Phone,
  Calendar,
  Ruler,
  CheckCircle,
  Clock,
  Trash2,
  Edit,
  ArrowRightCircle,
  Printer,
  Coins,
  RotateCcw,
  Flame,
  QrCode,
  Receipt,
  FileText,
  MoreVertical,
  Image as ImageIconLucide,
  FileDown,
  MessageCircle,
  ChevronDown,
  Barcode,
  Star,
  Hammer,
  Sticker,
  AlarmClock,
  Scissors,
} from "lucide-react";
import { exportOrder } from "../services/storageService";
import { loadSettings } from "../services/settingsService";
import { convertLogoToBlackDataUrl } from "../services/printService";
import ConfirmModal from "./ConfirmModal";
import type { PaperSize } from "./PrintPreviewModal";
const PrintPreviewModal = React.lazy(() => import("./PrintPreviewModal"));
const ImageViewerModal = React.lazy(() => import("./ImageViewerModal"));
import * as QRCode from "qrcode";
import { Capacitor } from "@capacitor/core";
import { Filesystem, Directory } from "@capacitor/filesystem";
import { Share } from "@capacitor/share";
import { useBackButton } from "../hooks/useBackButton";
import { useAppStore } from "../store/useAppStore";
import { printDocument } from "../services/printService";
import { openWhatsAppChat } from "../services/whatsappService";
import {
  generateLinearBarcodeDataUrl,
  getBarcodeDynamicCss,
  getThermalDynamicCss,
  getA4A5DynamicCss,
  getPrintFontsLink,
  resolveFontFamily,
} from "../services/printStylesHelper";
import { playClick, playSuccess } from "../services/audioService";
import { hapticImpact } from "../services/hapticsService";

interface OrderCardProps {
  order: Order;
  urgentThreshold: number;
  logo?: string;
  appName?: string;
  appDescription?: string;
  allOrders?: Order[];
  customerTotalSpent?: number;
  onEdit: (order: Order) => void;
  onDelete: (id: string) => void;
  onStatusChange: (id: string, newStatus: OrderStatus) => void;
  onPayRemaining: (id: string, amount: number) => void;
  onSendWhatsApp?: (order: Order) => void;
  enableWhatsApp?: boolean;
}

const measurementLabels: Record<keyof Measurements, string> = {
  waist: "الوسط",
  chest: "الصدر",
  shirtLength: "طول القميص",
  sleeve: "الكم",
  shoulder: "الكتف",
  back: "الظهر",
  neck: "الرقبة",
  cuff: "الأساور",
  hips: "الهانش",
  trousersLength: "طول البنطلون",
  legOpening: "رجل البنطلون",
  crotch: "الحجر",
  knee: "الركبة",
  thigh: "الفخد",
  notes: "ملاحظات",
};

const OrderCard: React.FC<OrderCardProps> = ({
  order,
  urgentThreshold,
  logo,
  appName,
  appDescription,
  allOrders,
  customerTotalSpent,
  onEdit,
  onDelete,
  onStatusChange,
  onPayRemaining,
  onSendWhatsApp,
  enableWhatsApp,
}) => {
  const [previewImageIndex, setPreviewImageIndex] = useState<number | null>(
    null,
  );
  const [showRevertModal, setShowRevertModal] = useState(false);
  const [showPrintMenu, setShowPrintMenu] = useState(false);
  const [showWhatsAppMenu, setShowWhatsAppMenu] = useState(false);
  const touchStartX = useRef(0);

  const [isPreviewOpen, setIsPreviewOpen] = useState(false);
  const [previewContent, setPreviewContent] = useState("");
  const [previewTitle, setPreviewTitle] = useState("");
  const [previewFormat, setPreviewFormat] = useState<PaperSize>("A4");

  const [barcodeType, setBarcodeType] = useState<"qr" | "linear">("linear");
  const showDialog = useAppStore((state) => state.showDialog);
  const settings = useAppStore((state) => state.settings);
  const isDirectPrint = Boolean(settings?.skipPreviewForBarcodeAndThermal);
  const customLabels = useMemo(() => {
    return {
      ...measurementLabels,
      ...(settings?.customMeasurementLabels || {}),
    };
  }, [settings]);

  useBackButton(() => setShowPrintMenu(false), showPrintMenu);
  useBackButton(() => setShowWhatsAppMenu(false), showWhatsAppMenu);

  // Effect to regenerate label when barcodeType changes while preview is open
  useEffect(() => {
    if (isPreviewOpen && previewTitle.includes("ملصق")) {
      handlePreviewLabel();
    }
  }, [barcodeType]);

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  let diffDays = 999;
  if (order.deliveryDate) {
    const ymdMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(order.deliveryDate.trim());
    const due = ymdMatch
      ? new Date(Number(ymdMatch[1]), Number(ymdMatch[2]) - 1, Number(ymdMatch[3]))
      : new Date(order.deliveryDate);
    if (!Number.isNaN(due.getTime())) {
      due.setHours(0, 0, 0, 0);
      diffDays = Math.round((due.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
    }
  }

  const isDueSoon =
    diffDays <= urgentThreshold &&
    diffDays >= 0 &&
    order.status !== OrderStatus.DELIVERED &&
    order.status !== OrderStatus.COMPLETED;
  const isOverdue =
    diffDays < 0 &&
    order.status !== OrderStatus.DELIVERED &&
    order.status !== OrderStatus.COMPLETED;

  const price = parseFloat(order.price || "0");
  const deposit = parseFloat(order.deposit || "0");
  const discount = parseFloat(order.discount || "0");
  const remaining = price - discount - deposit;

  const loyaltyPoints = useMemo(() => {
    if (typeof customerTotalSpent === "number") {
      return Math.floor(customerTotalSpent / 100);
    }
    if (!allOrders) return 0;
    const totalSpent = allOrders
      .filter((o) => o.customerName === order.customerName)
      .reduce((sum, o) => sum + (parseFloat(o.deposit) || 0), 0);
    return Math.floor(totalSpent / 100);
  }, [customerTotalSpent, allOrders, order.customerName]);

  const getStatusColor = (status: OrderStatus) => {
    switch (status) {
      case OrderStatus.COMPLETED:
        return "bg-emerald-50 text-emerald-800 border-emerald-300 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-700 shadow-sm";
      case OrderStatus.DELIVERED:
        return "bg-blue-50 text-blue-800 border-blue-300 dark:bg-blue-950/50 dark:text-blue-300 dark:border-blue-700 shadow-sm";
      case OrderStatus.IN_PROGRESS:
        return "bg-amber-50 text-amber-800 border-amber-300 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-700 shadow-sm";
      default:
        return "bg-slate-100 text-slate-700 border-slate-300 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-600";
    }
  };

  const getNextStatusAction = () => {
    switch (order.status) {
      case OrderStatus.PENDING:
        return {
          label: "بدء العمل",
          icon: ArrowRightCircle,
          next: OrderStatus.IN_PROGRESS,
          color: "bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 text-white shadow-md shadow-amber-500/25",
        };
      case OrderStatus.IN_PROGRESS:
        return {
          label: "إتمام الخياطة",
          icon: CheckCircle,
          next: OrderStatus.COMPLETED,
          color: "bg-gradient-to-r from-emerald-500 to-emerald-600 hover:from-emerald-400 hover:to-emerald-500 text-white shadow-md shadow-emerald-500/25",
        };
      case OrderStatus.COMPLETED:
        return {
          label: "تسليم للعميل",
          icon: CheckCircle,
          next: OrderStatus.DELIVERED,
          color: "bg-gradient-to-r from-blue-500 to-blue-600 hover:from-blue-400 hover:to-blue-500 text-white shadow-md shadow-blue-500/25",
        };
      default:
        return null;
    }
  };

  const action = getNextStatusAction();

  const handleMainAction = () => {
    if (!action) return;
    playSuccess();
    hapticImpact();
    onStatusChange(order.id, action.next);
  };

  const handleRevert = () => {
    onStatusChange(order.id, OrderStatus.IN_PROGRESS);
    setShowRevertModal(false);
  };

  const handleDownloadImage = async (src: string) => {
    const fileName = `order_img_${Date.now()}.jpg`;
    if (Capacitor.isNativePlatform()) {
      try {
        // Request permissions first
        await Filesystem.requestPermissions();

        const base64Data = src.includes(",") ? src.split(",")[1] : src;
        await Filesystem.writeFile({
          path: `Andrew_Media/${fileName}`,
          data: base64Data,
          directory: Directory.Documents,
          recursive: true,
        });
        showDialog({
          title: "تم الحفظ",
          message: "تم حفظ الصورة في مجلد المستندات.",
          variant: "success",
        });
      } catch (e) {
        console.error(e);
        showDialog({
          title: "خطأ",
          message: "فشل حفظ الصورة.",
          variant: "danger",
        });
      }
    } else {
      const link = document.createElement("a");
      link.href = src;
      link.download = fileName;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    }
  };

  const handleShareImage = async (src: string) => {
    if (!src) return;
    if (Capacitor.isNativePlatform()) {
      try {
        const base64Data = src.includes(",") ? src.split(",")[1] : src;
        const fileName = `share_img_${Date.now()}.jpg`;
        const result = await Filesystem.writeFile({
          path: fileName,
          data: base64Data,
          directory: Directory.Cache,
        });
        await Share.share({ title: "مشاركة صورة", url: result.uri });
      } catch (e: any) {
        if (
          e.name !== "AbortError" &&
          e.message !== "Share canceled" &&
          !e.message?.includes("canceled")
        ) {
          console.error(e);
          showDialog({
            title: "خطأ",
            message: "فشل مشاركة الصورة.",
            variant: "danger",
          });
        }
      }
    } else {
      try {
        let shared = false;
        if (navigator.share) {
          try {
            const response = await fetch(src);
            const blob = await response.blob();
            const file = new File([blob], "image.jpg", { type: "image/jpeg" });
            if (navigator.canShare ? navigator.canShare({ files: [file] }) : true) {
              await navigator.share({ files: [file] });
              shared = true;
            }
          } catch (shareErr: any) {
            if (
              shareErr.name === "AbortError" ||
              shareErr.message?.includes("canceled") ||
              shareErr.message?.includes("Share canceled")
            ) {
              return;
            }
            console.warn("navigator.share failed, fallback to download:", shareErr);
          }
        }

        if (!shared) {
          const a = document.createElement("a");
          a.href = src;
          a.download = "image.jpg";
          a.target = "_blank";
          document.body.appendChild(a);
          a.click();
          document.body.removeChild(a);
        }
      } catch (e: any) {
        if (
          e.name !== "AbortError" &&
          e.name !== "NotAllowedError" &&
          !e.message?.includes("canceled") &&
          !e.message?.includes("gesture")
        ) {
          console.error(e);
        }
      }
    }
  };

  const handleTouchStart = (e: React.TouchEvent) => {
    touchStartX.current = e.touches[0].clientX;
  };
  const handleTouchEnd = (e: React.TouchEvent) => {
    if (previewImageIndex === null || !order.images) return;
    const touchEndX = e.changedTouches[0].clientX;
    const diff = touchStartX.current - touchEndX;
    if (Math.abs(diff) > 50)
      setPreviewImageIndex((prev) =>
        prev !== null
          ? (diff > 0 ? prev + 1 : prev - 1 + order.images.length) %
            order.images.length
          : 0,
      );
  };

  // --- PRINT HANDLERS ---

  const handlePreviewLabel = async () => {
    try {
      let imgDataUrl = "";
      let htmlBody = "";

      // CSS fixes:
      const settings = loadSettings();
      const defaultBarcodeFormat = (localStorage.getItem("andrew_default_paper_barcode") || settings?.defaultBarcodePaperSize || settings?.customBarcodePaperSize || "50x30") as PaperSize;
      const commonStyle = getBarcodeDynamicCss(settings, defaultBarcodeFormat);
      const fontsLink = getPrintFontsLink();

      if (barcodeType === "qr") {
        // Generate QR Code
        imgDataUrl = await QRCode.toDataURL(order.id, {
          width: 400,
          margin: 0,
          errorCorrectionLevel: "M",
          color: { dark: "#000000", light: "#ffffff" },
        });
        htmlBody = `
                <div class="label-card qr-layout">
                    <div class="data-side qr-info">
                        <div class="field-value">${order.customerName}</div>
                        <div class="notes-value">${order.orderType}</div>
                        <div class="code-text" dir="ltr">#${order.id.slice(-6)}</div>
                    </div>
                    <div class="barcode-side qr-img-box">
                        <img src="${imgDataUrl}" class="qr-img" />
                    </div>
                </div>
            `;
      } else {
        const cleanOrderId = (order.id || "").replace(/[^\x00-\x7F]/g, "") || "12345678";
        imgDataUrl = generateLinearBarcodeDataUrl(cleanOrderId, {
          barWidth: 2,
          height: 82,
          margin: 10,
          displayValue: false,
        });
        htmlBody = `
                <div class="label-card linear-layout">
                    <div class="linear-text-top">
                        <div class="field-value">${order.customerName}</div>
                        <div class="linear-meta"><span>${order.orderType}</span><span>${new Date().toLocaleDateString("ar-EG")}</span></div>
                    </div>
                    <div class="barcode-wrap">
                        <img src="${imgDataUrl}" class="linear-barcode-img" />
                    </div>
                    <div class="code-text">#${order.id}</div>
                </div>
            `;
      }

      const htmlContent = `<!DOCTYPE html><html lang="ar" dir="rtl"><head><meta charset="UTF-8">${fontsLink}<style>${commonStyle}</style></head><body>${htmlBody}</body></html>`;
      setPreviewContent(htmlContent);
      setPreviewTitle(`ملصق - ${order.customerName}`);
      setPreviewFormat(defaultBarcodeFormat);
      setIsPreviewOpen(true);
    } catch (err) {
      console.error(err);
      showDialog({
        title: "خطأ",
        message: "حدث خطأ أثناء إنشاء الملصق.",
        variant: "danger",
      });
    }
  };

  const handlePreviewThermal = async () => {
    try {
      const settings = loadSettings();
      const {
        appName,
        logo,
        receiptQrLink,
        printHeader,
        printFooter,
        invoiceTerms,
        showLogoOnReceipt,
        enableVat,
        vatRate,
        taxNumber,
        shopPhone,
        showPhoneOnReceipt,
      } = settings;
      const headerText = printHeader || "لا ندعي التميز بل نصنعه";
      const footerText = printFooter || "شكراً لزيارتكم";
      const rawLogo = logo || "./logo.png";
      const blackLogo = await convertLogoToBlackDataUrl(rawLogo);
      const toDataURL = QRCode.toDataURL || (QRCode as any).default?.toDataURL;
      if (!toDataURL) throw new Error("QRCode error");
      const qrUrl =
        settings?.thermalShowQr !== false
          ? await toDataURL(
              receiptQrLink || "https://maps.app.goo.gl/9yCx9W8xrk3FXAXX7",
              { width: 150, margin: 0 },
            )
          : "";
      let vatRow = "";
      let totalWithVat = price;
      if (enableVat && vatRate && vatRate > 0) {
        const vatAmount = price * (vatRate / 100);
        totalWithVat += vatAmount;
        vatRow = `<div class="t-row"><span class="label">الضريبة المضافة (${vatRate}%):</span><span>${vatAmount.toFixed(2)}</span></div>`;
      }
      const finalRemaining = totalWithVat - discount - deposit;
      const piecesCountVal = order.piecesCount ?? 1;
      const attachedItemsHtml =
        order.attachedItems && order.attachedItems.length > 0
          ? `<div style="border-top: 1px dashed #000; margin-top: 6px; padding-top: 6px;">
              <div style="font-weight: 900; font-size: 11px; margin-bottom: 3px;">الأصناف / المستلزمات المرفقة:</div>
              ${order.attachedItems
                .map(
                  (item) => `
                <div class="row" style="font-size: 11px; font-weight: 700;">
                  <span>- ${item.itemName}</span>
                  <span>العدد: ${item.quantity || 1}</span>
                </div>
              `,
                )
                .join("")}
            </div>`
          : "";

      const htmlContent = `<!DOCTYPE html><html lang="ar" dir="rtl"><head><meta charset="UTF-8"><title>فاتورة - ${order.customerName}</title><link href="https://fonts.googleapis.com/css2?family=Almarai:wght@400;700;800&family=Tajawal:wght@400;500;700;900&display=swap" rel="stylesheet"><style>html, body { width: 100%; height: auto; margin: 0; padding: 0; background: #fff; font-family: 'Almarai', 'Tajawal', sans-serif; overflow: visible !important; -webkit-print-color-adjust: exact; print-color-adjust: exact; } *, p, span, div, td, th { overflow: visible !important; text-overflow: clip !important; } @media print { html, body, *, .container { overflow: visible !important; text-overflow: clip !important; } } .container { width: 100%; max-width: 100%; height: auto; padding: 4px; box-sizing: border-box; display: flex; flex-direction: column; overflow: visible !important; } .header { display: flex; flex-direction: row; justify-content: space-between; align-items: center; border-bottom: 2px dashed #000; padding-bottom: 8px; margin-bottom: 8px; width: 100%; box-sizing: border-box; direction: rtl; } .shop-info { display: flex; flex-direction: column; align-items: flex-start; text-align: right; flex: 1 1 auto; min-width: 0; padding-left: 8px; } .shop-name { font-size: 16px; font-weight: 900; margin: 0; line-height: 1.25; color: #000; word-break: break-word; } .shop-desc { font-size: 11px; font-weight: 700; color: #333; margin-top: 2px; line-height: 1.25; } .shop-phone { font-size: 10px; direction: ltr; font-weight: bold; margin-top: 2px; color: #000; } .logo-wrap { flex: 0 0 auto; display: flex; align-items: center; justify-content: flex-end; } .logo { width: 56px; height: 56px; max-width: 56px; max-height: 56px; object-fit: contain; background: transparent; } .meta-table { width: 100%; font-size: 12px; margin-bottom: 10px; font-weight: 700; border-bottom: 1px solid #000; padding-bottom: 10px; } .meta-table td { padding: 2px 0; line-height: 1.25; } .label { color: #555; } .val { text-align: left; } .details-box { border-bottom: 1px solid #000; padding-bottom: 10px; margin-bottom: 10px; } .row { display: flex; justify-content: space-between; font-size: 13px; font-weight: 900; margin-bottom: 4px; line-height: 1.25; } .totals { margin-bottom: 15px; font-size: 13px; } .t-row { display: flex; justify-content: space-between; font-weight: 700; margin-bottom: 4px; line-height: 1.25; } .net-box { border: 2px solid #000; border-radius: 8px; padding: 8px; text-align: center; margin-top: 8px; font-size: 18px; font-weight: 900; background: #eee; line-height: 1.25; } .footer { text-align: center; margin-top: 5px; border-top: 2px dashed #000; padding-top: 15px; display: flex; flex-direction: column; align-items: center; } .qr-img { width: 100px; height: 100px; object-fit: contain; margin: 10px auto; } .thanks { font-size: 12px; font-weight: 900; margin-bottom: 5px; line-height: 1.25; } .terms { font-size: 9px; margin-top: 8px; padding-top: 8px; border-top: 1px dashed #555; white-space: pre-wrap; color: #333; line-height: 1.25; } .tax-number { font-size: 11px; font-weight: bold; margin: 5px 0; } .id-text { font-size: 10px; font-family: monospace; font-weight: bold; } </style></head><body><div class="container"><div class="header"><div class="shop-info"><div class="shop-name">${appName || "أندرو"}</div><div class="shop-desc">${headerText}</div>${showPhoneOnReceipt && shopPhone ? `<div class="shop-phone">${shopPhone}</div>` : ""}</div>${showLogoOnReceipt && blackLogo ? `<div class="logo-wrap"><img src="${blackLogo}" class="logo" alt="Logo" /></div>` : ""}</div><table class="meta-table"><tr><td class="label">رقم الطلب:</td><td class="val">#${order.id.slice(-4)}</td></tr><tr><td class="label">التاريخ:</td><td class="val" dir="ltr">${new Date().toLocaleString("ar-EG", { hour12: true, dateStyle: "short", timeStyle: "short" })}</td></tr><tr><td class="label">العميل:</td><td class="val">${order.customerName}</td></tr><tr><td class="label">هاتف:</td><td class="val" dir="ltr">${order.phone || "-"}</td></tr></table><div class="details-box"><div class="row"><span>نوع الطلب:</span><span>${order.orderType}</span></div><div class="row"><span>عدد القطع:</span><span>${piecesCountVal} قطعة</span></div><div class="row"><span>موعد التسليم:</span><span>${order.deliveryDate}</span></div>${order.appointmentTime ? `<div class="row"><span>الموعد:</span><span dir="ltr">${order.appointmentTime}</span></div>` : ""}${attachedItemsHtml}</div><div class="totals"><div class="t-row"><span class="label">الإجمالي:</span><span>${price.toFixed(2)}</span></div>${vatRow}${discount > 0 ? `<div class="t-row" style="color:black"><span class="label">خصم:</span><span>-${discount.toFixed(2)}</span></div>` : ""}<div class="t-row"><span class="label">المدفوع:</span><span>${deposit.toFixed(2)}</span></div><div class="net-box"><div style="font-size:10px; font-weight:normal;">المبلغ المتبقي</div>${finalRemaining.toFixed(2)} ج.م</div></div><div class="footer">${invoiceTerms ? `<div class="terms">${invoiceTerms}</div>` : ""}${taxNumber ? `<div class="tax-number">الرقم الضريبي: ${taxNumber}</div>` : ""}${qrUrl ? `<img src="${qrUrl}" class="qr-img"/>` : ""}<div class="thanks">${footerText}</div><div class="id-text">#${order.id}</div></div></div></body></html>`;

      const defaultThermalFormat = (localStorage.getItem("andrew_default_paper_thermal") || settings?.defaultThermalPaperSize || settings?.defaultPaperSize || "58mm") as PaperSize;
      setPreviewContent(htmlContent);
      setPreviewTitle(isDirectPrint ? "طباعة الفاتورة الحرارية" : "معاينة الفاتورة الحرارية");
      setPreviewFormat(defaultThermalFormat);
      setIsPreviewOpen(true);
    } catch (e) {
      console.error(e);
      showDialog({
        title: "خطأ",
        message: isDirectPrint ? "حدث خطأ أثناء طباعة الفاتورة." : "حدث خطأ أثناء معاينة الفاتورة.",
        variant: "danger",
      });
    }
  };

  // Thermal Receipt for Cutter / Tailor ("بون المشير الحراري")
  const handlePreviewCutterThermal = async () => {
    try {
      const settings = loadSettings();
      const {
        appName,
        logo,
        receiptQrLink,
        printHeader,
        showLogoOnReceipt,
        shopPhone,
        showPhoneOnReceipt,
      } = settings;
      const headerText = printHeader || "لا ندعي التميز بل نصنعه";
      const rawLogo = logo || "./logo.png";
      const blackLogo = await convertLogoToBlackDataUrl(rawLogo);
      const toDataURL = QRCode.toDataURL || (QRCode as any).default?.toDataURL;
      if (!toDataURL) throw new Error("QRCode error");
      const qrUrl =
        settings?.thermalShowQr !== false
          ? await toDataURL(
              receiptQrLink || "https://maps.app.goo.gl/9yCx9W8xrk3FXAXX7",
              { width: 140, margin: 0 },
            )
          : "";

      const preferredPrintOrder = [
        "waist",
        "chest",
        "shirtLength",
        "sleeve",
        "shoulder",
        "back",
        "neck",
        "cuff",
        "hips",
        "trousersLength",
        "legOpening",
        "crotch",
        "knee",
        "thigh",
      ];
      const filledMeasurements = Object.entries(order.measurements)
        .filter(
          ([key, val]) =>
            key !== "notes" && typeof val === "string" && val.trim() !== "",
        )
        .sort(([keyA], [keyB]) => {
          const a = preferredPrintOrder.indexOf(keyA);
          const b = preferredPrintOrder.indexOf(keyB);
          return (a === -1 ? 999 : a) - (b === -1 ? 999 : b);
        })
        .map(([key, val]) => ({
          label: customLabels[key as keyof Measurements] || key,
          val: val as string,
        }));

      const piecesCountVal = order.piecesCount ?? 1;
      const attachedItemsHtml =
        order.attachedItems && order.attachedItems.length > 0
          ? `<div style="border-top: 1px dashed #000; margin-top: 6px; padding-top: 6px;">
              <div style="font-weight: 900; font-size: 11px; margin-bottom: 3px;">الأصناف / المستلزمات المرفقة:</div>
              ${order.attachedItems
                .map(
                  (item) => `
                <div class="row" style="font-size: 11px; font-weight: 700;">
                  <span>- ${item.itemName}</span>
                  <span>العدد: ${item.quantity || 1}</span>
                </div>
              `,
                )
                .join("")}
            </div>`
          : "";

      const htmlContent = `<!DOCTYPE html><html lang="ar" dir="rtl"><head><meta charset="UTF-8"><title>بون المشير - ${order.customerName}</title><link href="https://fonts.googleapis.com/css2?family=Almarai:wght@400;700;800&family=Tajawal:wght@400;500;700;900&display=swap" rel="stylesheet"><style>html, body { width: 100%; height: auto; margin: 0; padding: 0; background: #fff; font-family: 'Almarai', 'Tajawal', sans-serif; overflow: visible !important; -webkit-print-color-adjust: exact; print-color-adjust: exact; } *, p, span, div, td, th { overflow: visible !important; text-overflow: clip !important; } @media print { html, body, *, .container { overflow: visible !important; text-overflow: clip !important; } } .container { width: 100%; max-width: 100%; height: auto; padding: 4px; box-sizing: border-box; display: flex; flex-direction: column; overflow: visible !important; } .header { display: flex; flex-direction: row; justify-content: space-between; align-items: center; border-bottom: 2px dashed #000; padding-bottom: 8px; margin-bottom: 8px; width: 100%; box-sizing: border-box; direction: rtl; } .shop-info { display: flex; flex-direction: column; align-items: flex-start; text-align: right; flex: 1 1 auto; min-width: 0; padding-left: 8px; } .shop-name { font-size: 16px; font-weight: 900; margin: 0; line-height: 1.25; color: #000; word-break: break-word; } .ticket-badge { background: transparent; color: #000; font-size: 13.5px; font-weight: 900; padding: 0; display: inline-block; margin-top: 3px; line-height: 1.25; } .logo-wrap { flex: 0 0 auto; display: flex; align-items: center; justify-content: flex-end; } .logo { width: 44px; height: 44px; max-width: 44px; max-height: 44px; object-fit: contain; background: transparent; } .meta-table { width: 100%; font-size: 11.5px; margin-bottom: 8px; font-weight: 700; border-bottom: 1px solid #000; padding-bottom: 6px; } .meta-table td { padding: 3px 0 4px 0; vertical-align: middle; line-height: 1.25; } .label { color: #555; } .val { text-align: left; } .m-grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 4px; margin-bottom: 8px; border-bottom: 1px dashed #000; padding-bottom: 8px; } .m-card { border: 1px solid #000; text-align: center; padding: 3px; background: #fff; } .m-lbl { font-size: 10px; font-weight: bold; background: #f0f0f0; display: block; padding: 2px 1px 3px 1px; line-height: 1.25; } .m-num { font-size: 15px; font-weight: 900; display: block; margin-top: 1px; line-height: 1.25; padding-bottom: 2px; } .notes-box { border: 1px dashed #000; padding: 6px; margin-bottom: 8px; font-size: 11px; font-weight: bold; background: #fafafa; line-height: 1.3; } .footer { text-align: center; margin-top: 4px; border-top: 2px dashed #000; padding-top: 8px; display: flex; flex-direction: column; align-items: center; } .qr-img { width: 90px; height: 90px; object-fit: contain; margin: 6px auto; } .id-text { font-size: 10px; font-family: monospace; font-weight: bold; } </style></head><body><div class="container"><div class="header"><div class="shop-info"><div class="shop-name">${appName || "أندرو"}</div><div class="ticket-badge">بون المشير / القص</div>${showPhoneOnReceipt && shopPhone ? `<div style="font-size:10px;direction:ltr;font-weight:bold;margin-top:2px;">${shopPhone}</div>` : ""}</div>${showLogoOnReceipt && blackLogo ? `<div class="logo-wrap"><img src="${blackLogo}" class="logo" alt="Logo" /></div>` : ""}</div><table class="meta-table"><tr><td class="label">رقم الطلب:</td><td class="val">#${order.id.slice(-4)}</td></tr><tr><td class="label">العميل:</td><td class="val">${order.customerName}</td></tr><tr><td class="label">النوع:</td><td class="val">${order.orderType} (${piecesCountVal} قطعة)</td></tr><tr><td class="label">التسليم:</td><td class="val" dir="ltr">${order.deliveryDate} ${order.appointmentTime || ""}</td></tr></table><div class="m-grid">${filledMeasurements.map((m) => `<div class="m-card"><span class="m-lbl">${m.label}</span><span class="m-num">${m.val}</span></div>`).join("")}</div><div class="notes-box"><div style="font-size:10px;color:#666;margin-bottom:2px;">ملاحظات التفصيل:</div>${order.measurements.notes || "لا توجد ملاحظات"}</div>${attachedItemsHtml}<div class="footer">${qrUrl ? `<img src="${qrUrl}" class="qr-img"/>` : ""}<div class="id-text">#${order.id}</div></div></div></body></html>`;
      const defaultThermalFormat = (localStorage.getItem("andrew_default_paper_thermal") || settings?.defaultThermalPaperSize || settings?.defaultPaperSize || "58mm") as PaperSize;
      setPreviewContent(htmlContent);
      setPreviewTitle(isDirectPrint ? "طباعة بون المشير (حراري)" : "معاينة بون المشير (حراري)");
      setPreviewFormat(defaultThermalFormat);
      setIsPreviewOpen(true);
    } catch (e) {
      console.error(e);
      showDialog({
        title: "خطأ",
        message: isDirectPrint ? "حدث خطأ أثناء طباعة بون المشير." : "حدث خطأ أثناء معاينة بون المشير.",
        variant: "danger",
      });
    }
  };

  // ... (Other print handlers for A4/A5 remain same) ...
  const handlePreviewJobTicket = async () => {
    const settings = loadSettings();
    const rawLogo = settings?.logo || "./logo.png";
    const blackLogo = await convertLogoToBlackDataUrl(rawLogo);
    const receiptQrLink = settings?.receiptQrLink || "https://maps.app.goo.gl/9yCx9W8xrk3FXAXX7";
    let qrUrl = "";
    try {
      const toDataURL = QRCode.toDataURL || (QRCode as any).default?.toDataURL;
      if (toDataURL) {
        qrUrl = await toDataURL(receiptQrLink, { width: 120, margin: 0 });
      }
    } catch (e) {
      console.error(e);
    }

    const preferredPrintOrder = [
      "waist",
      "chest",
      "shirtLength",
      "sleeve",
      "shoulder",
      "back",
      "neck",
      "cuff",
      "hips",
      "trousersLength",
      "legOpening",
      "crotch",
      "knee",
      "thigh",
    ];
    const filledMeasurements = Object.entries(order.measurements)
      .filter(
        ([key, val]) =>
          key !== "notes" && typeof val === "string" && val.trim() !== "",
      )
      .sort(([keyA], [keyB]) => {
        const a = preferredPrintOrder.indexOf(keyA);
        const b = preferredPrintOrder.indexOf(keyB);
        return (a === -1 ? 999 : a) - (b === -1 ? 999 : b);
      })
      .map(([key, val]) => ({
        label: customLabels[key as keyof Measurements] || key,
        val: val as string,
      }));
    const imgHtml =
      order.images && order.images.length > 0
        ? `<div class="img-box"><img src="${order.images[0]}" /></div>`
        : "";
    const htmlContent = `<!DOCTYPE html><html lang="ar" dir="rtl"><head><meta charset="UTF-8"><title>أمر تشغيل</title><link href="https://fonts.googleapis.com/css2?family=Cairo:wght@400;500;700;900&display=swap" rel="stylesheet"><style> @page { size: 148mm 210mm; margin: 0; } html, body { font-family:'Cairo',sans-serif; background:#fff; color:#000; margin:0; padding:4mm; box-sizing:border-box; width: 100%; max-width: 148mm; height: auto; font-size: 10pt; overflow: visible !important; } *, p, span, div, td, th { overflow: visible !important; text-overflow: clip !important; } @media print { html, body, *, .container { overflow: visible !important; text-overflow: clip !important; } } .container { width: 100%; height: auto; border: 1px solid #000; display: flex; flex-direction: column; padding: 2mm; box-sizing: border-box; overflow: visible !important; } .header { display:grid; grid-template-columns: 50px 1fr 90px; gap: 8px; align-items:center; border-bottom:1px solid #000; padding-bottom:3mm; margin-bottom:3mm; } .logo-box { width:50px; height:50px; display:flex; align-items:center; justify-content:center; } .logo { width:100%; height:100%; object-fit: contain; background: transparent; } .title { font-size: 16pt; font-weight:900; background:transparent; color:#000; display:inline-block; padding:0; line-height: 1.25; } .meta { display:flex; justify-content:space-between; margin-bottom:3mm; border:1px solid #000; padding:2mm; } .meta-item { font-weight:bold; font-size: 10pt; line-height: 1.25; } .measurements-grid { display:grid; grid-template-columns:repeat(3,1fr); gap:2mm; border:1px solid #000; padding:2mm; margin-bottom:3mm; } .m-item { border:1px solid #ccc; text-align:center; padding:1mm; display:flex; flex-direction:column; } .m-label { font-size:8pt; background:#eee; padding:1mm; line-height: 1.25; } .m-val { font-size:14pt; font-weight:900; line-height: 1.25; } .notes-footer-row { display:flex; gap:3mm; align-items:stretch; margin-top:3mm; } .notes { flex:1; border:1px dashed #000; padding:3mm; min-height:15mm; font-weight:bold; font-size:10pt; position:relative; line-height: 1.3; } .notes::before { content:"ملاحظات:"; position:absolute; top:-3mm; right:3mm; background:#fff; padding:0 1mm; font-size:9pt; } .qr-box { width:55px; height:55px; border:1px solid #000; display:flex; align-items:center; justify-content:center; padding:2px; } .qr-box img { width:100%; height:100%; object-fit:contain; } .img-box { margin-top:3mm; text-align:center; border:1px solid #000; height:auto; max-height:60mm; overflow:visible !important; display: flex; align-items: center; justify-content: center; padding: 2px; } .img-box img { max-width:100%; max-height:55mm; object-fit:contain; } </style></head><body><div class="container"><div class="header"><div class="logo-box"><img src="${blackLogo}" class="logo" alt="Logo" /></div><div style="text-align:center;"><div class="title">أمر تشغيل</div><div style="font-size:9pt;margin-top:2mm">${new Date().toLocaleString("ar-EG")}</div></div><div style="text-align:left; font-size:11pt; font-weight:900;">#${order.id.slice(-4)}</div></div><div class="meta"><div class="meta-item">العميل: ${order.customerName}</div><div class="meta-item">النوع: ${order.orderType}</div><div class="meta-item">التسليم: ${order.deliveryDate}</div></div><div class="measurements-grid">${filledMeasurements.map((m) => `<div class="m-item"><span class="m-label">${m.label}</span><span class="m-val">${m.val}</span></div>`).join("")}</div><div class="notes-footer-row"><div class="notes">${order.measurements.notes || "لا توجد ملاحظات"}</div>${qrUrl ? `<div class="qr-box"><img src="${qrUrl}" alt="QR" /></div>` : ""}</div>${imgHtml}</div></body></html>`;
    const defaultDocFormat = (localStorage.getItem("andrew_default_paper_document") || settings?.defaultDocumentPaperSize || "A5") as PaperSize;
    setPreviewContent(htmlContent);
    setPreviewTitle("أمر تشغيل (للمعمل)");
    setPreviewFormat(defaultDocFormat);
    setIsPreviewOpen(true);
  };

  const handlePreviewA4 = async () => {
    const rawLogo = logo || "./logo.png";
    const blackLogo = await convertLogoToBlackDataUrl(rawLogo);
    const discountVal =
      discount > 0
        ? `<div class="fin-row" style="color:red">خصم: -${discount} ج.م</div>`
        : "";
    const preferredPrintOrder = [
      "waist",
      "chest",
      "shirtLength",
      "sleeve",
      "shoulder",
      "back",
      "neck",
      "cuff",
      "hips",
      "trousersLength",
      "legOpening",
      "crotch",
      "knee",
      "thigh",
    ];
    const filledMeasurements = Object.entries(order.measurements)
      .filter(
        ([key, val]) =>
          key !== "notes" && typeof val === "string" && val.trim() !== "",
      )
      .sort(([keyA], [keyB]) => {
        const a = preferredPrintOrder.indexOf(keyA);
        const b = preferredPrintOrder.indexOf(keyB);
        return (a === -1 ? 999 : a) - (b === -1 ? 999 : b);
      })
      .map(([key, val]) => ({
        label: customLabels[key as keyof Measurements] || key,
        val: val as string,
      }));
    const htmlContent = `<!DOCTYPE html><html lang="ar" dir="rtl"><head><meta charset="UTF-8"><title>أمر شغل</title><link href="https://fonts.googleapis.com/css2?family=Cairo:wght@400;500;700;900&display=swap" rel="stylesheet"><style> @page { size: 210mm 297mm; margin: 0; } html, body { font-family:'Cairo',sans-serif; background:#fff; color:#000; margin:0; padding:6mm; box-sizing:border-box; width: 100%; max-width: 210mm; height: auto; font-size: 12pt; overflow: visible !important; } *, p, span, div, td, th { overflow: visible !important; text-overflow: clip !important; } @media print { html, body, *, .container { overflow: visible !important; text-overflow: clip !important; } } .container { border:1px solid #000; padding:5mm; height: auto; position:relative; display:flex; flex-direction:column; box-sizing: border-box; overflow: visible !important; } .header { display:grid; grid-template-columns: 76px 1fr 150px; gap: 10px; align-items:center; border-bottom:1px solid #000; padding-bottom:5mm; margin-bottom:5mm; } .logo-box { width:76px; height:76px; display:flex; align-items:center; justify-content:center; } .logo { width:100%; height:100%; object-fit: contain; background: transparent; } .company-info { text-align:center; } .company-name { font-size:24pt; font-weight:900; margin:0; line-height: 1.25; } .company-desc { font-size:10pt; margin:2mm 0 0; line-height: 1.25; } .order-meta { display:flex; flex-direction:column; align-items:flex-end; } .order-id { font-size:14pt; font-weight:900; background:#000; color:#fff; padding:2mm 5mm; border-radius:2mm; } .order-date { font-size:9pt; margin-top:2mm; font-weight:bold; } .grid-box { display:grid; grid-template-columns:1fr 1fr; gap:5mm; margin-bottom:5mm; } .box-item { border:1px solid #000; padding:3mm; border-radius:2mm; } .box-label { font-size:9pt; color:#444; font-weight:700; line-height: 1.25; } .box-value { font-size:14pt; font-weight:900; line-height: 1.25; } .section-title { font-size:14pt; font-weight:900; border-bottom:1px solid #000; margin-bottom:3mm; padding-bottom:2mm; } .measurements-grid { display:grid; grid-template-columns:repeat(4,1fr); gap:0; border:1px solid #000; margin-bottom:5mm; } .m-item { border:1px solid #000; text-align:center; padding:3mm 2mm; margin:-0.5px; } .m-label { font-size:10pt; font-weight:700; margin-bottom:2mm; background:#f0f0f0; display:block; line-height: 1.25; } .m-value { font-size:16pt; font-weight:900; line-height: 1.25; } .notes-area { border:1px dashed #000; min-height:30mm; height: auto; margin-bottom:5mm; padding:3mm; position:relative; background:#fafafa; } .notes-content { font-size:11pt; font-weight:700; white-space:pre-wrap; line-height:1.4; } .footer { display:grid; grid-template-columns: 1fr 1fr; gap: 20px; align-items:end; margin-top:auto; padding-top:5mm; border-top:1px solid #000; } .financials { text-align: right; } .fin-row { font-size:11pt; font-weight:700; margin-bottom:2mm; } .fin-total { font-size:16pt; font-weight:900; background:#000; color:#fff; padding:2mm 4mm; display:inline-block; border-radius:2mm; } .signature-box { text-align:left; display: flex; flex-direction: column; align-items: flex-end; } .sig-line { border-bottom:1px solid #000; width: 60mm; height:10mm; margin-bottom:2mm; } </style></head><body><div class="container"><div class="header"><div class="logo-box"><img src="${blackLogo}" class="logo" alt="Logo" /></div><div class="company-info"><h1 class="company-name">${appName || "أندرو"}</h1><p class="company-desc">${appDescription || "لا ندعي التميز بل نصنعه"}</p><div style="font-size:12pt;margin-top:2mm;font-weight:bold">${order.orderType}</div></div><div class="order-meta"><div class="order-id">#${order.id.slice(-4)}</div><div class="order-date">${new Date().toLocaleDateString("ar-EG")}</div>${order.isUrgent ? '<div style="margin-top:2mm;color:red;border:1px solid red;padding:1mm 2mm;font-size:9pt;font-weight:bold;">طلب مستعجل</div>' : ""}</div></div><div class="grid-box"><div class="box-item"><div class="box-label">اسم العميل</div><div class="box-value">${order.customerName}</div></div><div class="box-item"><div class="box-label">رقم الهاتف</div><div class="box-value" dir="ltr">${order.phone}</div></div><div class="box-item"><div class="box-label">تاريخ الاستلام</div><div class="box-value">${order.receivedDate}</div></div><div class="box-item"><div class="box-label">تاريخ التسليم</div><div class="box-value">${order.deliveryDate}</div></div></div><div class="section-title"><span>📏 المقاسات (سم)</span></div><div class="measurements-grid">${filledMeasurements.map((m) => `<div class="m-item"><span class="m-label">${m.label}</span><span class="m-val">${m.val}</span></div>`).join("")}${Array(
      Math.max(0, (4 - (filledMeasurements.length % 4)) % 4),
    )
      .fill("")
      .map(() => `<div class="m-item" style="background:#f9f9f9;"></div>`)
      .join(
        "",
      )}</div><div class="section-title"><span>✏️ تفاصيل الموديل / ملاحظات القص</span></div><div class="notes-area"><div class="notes-content">${order.measurements.notes || ""}</div></div><div class="footer"><div class="financials"><div class="fin-row">إجمالي المطلوب: ${price} ج.م</div>${discountVal}<div class="fin-row">المدفوع مقدماً: ${deposit} ج.م</div><div class="fin-total">المتبقي: ${remaining} ج.م</div></div><div class="signature-box"><div class="sig-line"></div><div style="font-size:9pt;font-weight:bold; width: 60mm; text-align: center;">توقيع المستلم / المحل</div></div></div></div></body></html>`;

    const defaultA4Format = (localStorage.getItem("andrew_default_paper_document") || settings?.defaultDocumentPaperSize || "A4") as PaperSize;
    setPreviewContent(htmlContent);
    setPreviewTitle(isDirectPrint ? "طباعة كارت المقاسات (A4)" : "معاينة كارت المقاسات (A4)");
    setPreviewFormat(defaultA4Format);
    setIsPreviewOpen(true);
  };

  const handleSendWhatsAppTemplate = (
    templateType: "ready" | "fitting" | "delay" | "holiday",
  ) => {
    if (!order.phone) return;
    let msg = "";
    switch (templateType) {
      case "ready":
        msg = `مرحباً ${order.customerName}،\nطلبك (${order.orderType}) جاهز للاستلام من محل ${appName}. ✅`;
        break;
      case "fitting":
        msg = `مرحباً ${order.customerName}،\nنذكرك بموعد البروفة لطلبك (${order.orderType}) غداً. 📏`;
        break;
      case "delay":
        msg = `عذراً ${order.customerName}،\nيوجد تأخير بسيط في طلبك (${order.orderType}) لضغط العمل. سنبلغك فور انتهائه. 🙏`;
        break;
      case "holiday":
        msg = `كل عام وأنتم بخير! 🎉\nيهنئكم محل ${appName} بحلول العيد.`;
        break;
    }
    void openWhatsAppChat({ phone: order.phone, text: msg });
    setShowWhatsAppMenu(false);
  };

  const getDisplayMeasurements = () => {
    const items = [];
    const m = order.measurements;
    if (m.waist) items.push({ label: "الوسط", val: m.waist });
    if (
      order.orderType === OrderType.TROUSERS ||
      order.orderType === OrderType.SUIT
    ) {
      if (m.hips) items.push({ label: "الهانش", val: m.hips });
      if (m.trousersLength)
        items.push({ label: "الطول", val: m.trousersLength });
    }
    if (
      order.orderType === OrderType.SHIRT ||
      order.orderType === OrderType.SUIT
    ) {
      if (m.shirtLength) items.push({ label: "طول قميص", val: m.shirtLength });
      if (m.chest) items.push({ label: "الصدر", val: m.chest });
      if (m.shoulder) items.push({ label: "الكتف", val: m.shoulder });
      if (m.sleeve) items.push({ label: "الكم", val: m.sleeve });
    }
    if (m.thigh && items.length < 5)
      items.push({ label: "الفخد", val: m.thigh });
    return items.slice(0, 6);
  };
  const displayItems = getDisplayMeasurements();
  const getProgress = () => {
    if (order.status === OrderStatus.PENDING) return 1;
    if (order.status === OrderStatus.IN_PROGRESS) return 2;
    if (order.status === OrderStatus.COMPLETED) return 3;
    if (order.status === OrderStatus.DELIVERED) return 4;
    return 0;
  };

  return (
    <>
      <div
        className={`relative bg-white dark:bg-slate-800 rounded-xl border-2 transition-all duration-300 hover:shadow-lg flex flex-col justify-between group 
        ${
          isOverdue
            ? "border-red-400 shadow-red-100 dark:border-red-900/50"
            : order.isUrgent
              ? "border-rose-500 shadow-rose-100 dark:border-rose-800/80 ring-1 ring-rose-200 dark:ring-rose-900"
              : isDueSoon
                ? "border-amber-300 shadow-amber-100 dark:border-amber-700/50"
                : "border-slate-100 dark:border-slate-700 shadow-sm"
        }`}
      >
        <div className="absolute top-0 right-0 z-10 flex flex-col items-end">
          {isOverdue && (
            <div className="bg-red-600 text-white text-[10px] font-bold px-3 py-1 rounded-bl-xl first:rounded-tr-[10px] shadow-md animate-pulse mb-1">
              تأخر التسليم!
            </div>
          )}
          {order.isUrgent && (
            <div className="bg-rose-600 text-white text-[10px] font-bold px-3 py-1 rounded-bl-xl first:rounded-tr-[10px] shadow-md mb-1 flex items-center gap-1">
              <Flame size={12} /> مستعجل
            </div>
          )}
          {!isOverdue && isDueSoon && (
            <div className="bg-amber-500 text-white text-[10px] font-bold px-3 py-1 rounded-bl-xl first:rounded-tr-[10px] shadow-md">
              اقترب الموعد
            </div>
          )}
        </div>

        <div className="p-4 sm:p-5">
          <div className="flex justify-between items-start mb-4">
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-lg sm:text-xl font-bold text-slate-800 dark:text-slate-100 truncate">
                  {order.customerName}
                </h3>
                {loyaltyPoints > 0 && (
                  <div
                    className="flex items-center gap-1 bg-amber-100 dark:bg-amber-900/40 text-amber-700 dark:text-amber-400 px-2 py-0.5 rounded-full text-[10px] font-bold border border-amber-200 dark:border-amber-800"
                    title="نقاط الولاء"
                  >
                    <Star size={10} />
                    <span>{loyaltyPoints}</span>
                  </div>
                )}
                {remaining > 0 && (
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      playClick();
                      hapticImpact();
                      onPayRemaining(order.id, remaining);
                    }}
                    className="bg-rose-50 hover:bg-rose-100 text-rose-600 dark:bg-rose-900/20 dark:text-rose-400 dark:hover:bg-rose-900/40 border border-rose-100 dark:border-rose-800 px-2 py-0.5 rounded-full text-[10px] font-bold flex items-center gap-1 transition animate-fade-in group/btn whitespace-nowrap"
                    title="اضغط لتسديد المبلغ المتبقي"
                  >
                    <Coins
                      size={12}
                      className="group-hover/btn:animate-bounce"
                    />
                    <span>متبقي: {remaining}</span>
                  </button>
                )}
              </div>
              <div className="flex flex-wrap gap-2 mt-1 items-center">
                <span className="text-[10px] bg-slate-100 dark:bg-slate-700 text-slate-500 dark:text-slate-300 px-2 py-0.5 rounded-full border border-slate-200 dark:border-slate-600">
                  {order.orderType || OrderType.SUIT}
                </span>
                {order.piecesCount !== undefined &&
                  order.piecesCount !== null && (
                    <span className="text-[10px] bg-amber-50 dark:bg-amber-900/10 text-amber-600 dark:text-amber-400 px-2 py-0.5 rounded-full border border-amber-200/50 dark:border-amber-800/30 font-bold whitespace-nowrap">
                      {order.piecesCount} قطع
                    </span>
                  )}
                {order.phone && (
                  <a
                    href={`tel:${order.phone}`}
                    className="flex items-center gap-1 text-slate-500 dark:text-slate-400 text-sm hover:text-amber-600 transition-colors w-fit"
                  >
                    <Phone size={14} />
                    {order.phone}
                  </a>
                )}
              </div>
            </div>

            <div className="flex flex-col items-end gap-1 mt-4 sm:mt-0 shrink-0">
              <div className="flex items-center gap-2">
                {(order.status === OrderStatus.COMPLETED ||
                  order.status === OrderStatus.DELIVERED) && (
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      playClick();
                      hapticImpact();
                      setShowRevertModal(true);
                    }}
                    className="p-1.5 text-amber-600 bg-amber-50 dark:bg-amber-900/20 dark:text-amber-400 rounded-lg hover:bg-amber-100 dark:hover:bg-amber-900/40 transition"
                    title="إعادة لقيد العمل"
                  >
                    <RotateCcw size={16} />
                  </button>
                )}
                <span
                  className={`px-3 py-1 rounded-lg text-xs font-bold border whitespace-nowrap ${getStatusColor(order.status)}`}
                >
                  {order.status}
                </span>
              </div>
              <span className="text-xs text-slate-400 dark:text-slate-500 font-mono">
                #{order.id.slice(-4)}
              </span>
            </div>
          </div>

          {displayItems.length > 0 && (
            <div className="mb-4 mt-2">
              <div className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-2 flex items-center gap-1">
                <Ruler size={12} /> المقاسات (
                {settings.measurementUnit === "inch" ? "بوصة" : "سم"})
              </div>
              <div className="grid grid-cols-3 gap-2 text-center">
                {displayItems.map((item, idx) => (
                  <div
                    key={idx}
                    className="bg-white dark:bg-slate-700/50 border border-slate-100 dark:border-slate-700 rounded-lg p-1.5 shadow-sm hover:border-amber-200 dark:hover:border-amber-800 transition-colors"
                  >
                    <span className="block text-[10px] text-slate-400 mb-0.5">
                      {item.label}
                    </span>
                    <span className="font-bold text-slate-700 dark:text-slate-200 font-mono text-sm">
                      {formatDigits(item.val, settings.numberFormatStyle)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="flex gap-2 sm:gap-3 mb-4 bg-slate-50/50 dark:bg-slate-800/50 p-3 rounded-lg border border-slate-100 dark:border-slate-700 items-center">
            <div className="flex-1 text-center border-l border-slate-200 dark:border-slate-600 pl-2">
              <span className="text-[10px] font-bold text-slate-400 mb-1 block">
                السعر الكلي
              </span>
              <span className="text-lg font-black text-slate-800 dark:text-slate-100">
                {formatDigits(order.price || "0", settings.numberFormatStyle)}{" "}
                <span className="text-[10px] font-normal text-slate-400">
                  ج.م
                </span>
              </span>
            </div>
            <div className="flex-1 text-center">
              <span className="text-[10px] font-bold text-slate-400 mb-1 block">
                المدفوع
              </span>
              <span className="text-lg font-black text-green-600 dark:text-green-400">
                {formatDigits(order.deposit || "0", settings.numberFormatStyle)}{" "}
                <span className="text-[10px] font-normal text-green-600/70">
                  ج.م
                </span>
              </span>
            </div>
          </div>

          <div className="flex flex-wrap gap-4 text-sm mb-4 bg-slate-50/80 dark:bg-slate-700/30 p-3 rounded-lg border border-slate-100 dark:border-slate-700">
            <div className="flex-1 min-w-[120px]">
              <span className="block text-slate-400 dark:text-slate-500 text-xs mb-1">
                تاريخ الاستلام
              </span>
              <div className="flex items-center gap-1 font-medium text-slate-700 dark:text-slate-200">
                <Calendar size={14} className="text-slate-400" />
                {order.receivedDate}
              </div>
            </div>
            <div className="hidden sm:block w-px bg-slate-200 dark:bg-slate-600"></div>
            <div className="flex-1 min-w-[120px]">
              <span className="block text-slate-400 dark:text-slate-500 text-xs mb-1">
                تاريخ التسليم
              </span>
              <div
                className={`flex items-center gap-1 font-bold ${isOverdue ? "text-red-600 dark:text-red-400" : "text-slate-700 dark:text-slate-200"}`}
              >
                <Clock
                  size={14}
                  className={isOverdue ? "text-red-500" : "text-slate-400"}
                />
                {order.deliveryDate}
              </div>
              {order.appointmentTime && (
                <div className="flex items-center gap-1 text-[10px] text-amber-600 dark:text-amber-500 mt-1 font-bold">
                  <AlarmClock size={10} /> {order.appointmentTime}
                </div>
              )}
            </div>
          </div>

          <div className="flex items-center justify-between gap-3 mt-4 pt-4 border-t border-slate-50 dark:border-slate-700">
            <div className="flex-1">
              {action ? (
                <button
                  onClick={handleMainAction}
                  className={`w-full md:w-auto md:min-w-[120px] py-2 px-3 rounded-lg flex items-center justify-center gap-2 text-sm font-bold text-white shadow-md transition transform active:scale-95 whitespace-nowrap ${action.color}`}
                >
                  <action.icon size={18} />
                  <span className="whitespace-nowrap">{action.label}</span>
                </button>
              ) : (
                <div className="w-full md:w-auto md:min-w-[120px] py-2 px-3 rounded-lg flex items-center justify-center gap-2 text-sm font-bold bg-slate-100 dark:bg-slate-700 text-slate-500 dark:text-slate-400 cursor-default border border-slate-200 dark:border-slate-600 whitespace-nowrap">
                  {order.status === OrderStatus.COMPLETED ? (
                    <CheckCircle size={18} />
                  ) : (
                    <CheckCircle size={18} className="text-blue-500" />
                  )}
                  <span className="whitespace-nowrap">
                    {order.status === OrderStatus.COMPLETED
                      ? "مكتمل"
                      : "تم التسليم"}
                  </span>
                </div>
              )}
            </div>

            <div className="flex items-center gap-1">
              {enableWhatsApp && order.phone && (
                <div className="relative">
                  <button
                    onClick={() => {
                      playClick();
                      hapticImpact();
                      setShowWhatsAppMenu(!showWhatsAppMenu);
                    }}
                    className="p-2 text-green-600 dark:text-green-400 hover:bg-green-50 dark:hover:bg-green-900/20 rounded-lg transition border border-transparent hover:border-green-100 dark:hover:border-green-800"
                    title="واتساب"
                  >
                    <MessageCircle size={18} />
                  </button>
                  {showWhatsAppMenu && (
                    <>
                      <div
                        className="fixed inset-0 z-20"
                        onClick={() => setShowWhatsAppMenu(false)}
                      />
                      <div className="absolute bottom-full right-0 mb-2 w-48 bg-white dark:bg-slate-800 rounded-xl shadow-xl border border-slate-200 dark:border-slate-700 py-1 z-[21] overflow-hidden animate-fade-in flex flex-col">
                        <button
                          onClick={() => handleSendWhatsAppTemplate("ready")}
                          className="w-full text-right px-4 py-3 hover:bg-slate-50 dark:hover:bg-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200"
                        >
                          ✅ الطلب جاهز
                        </button>
                        <button
                          onClick={() => handleSendWhatsAppTemplate("fitting")}
                          className="w-full text-right px-4 py-3 hover:bg-slate-50 dark:hover:bg-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200"
                        >
                          📏 تذكير بالبروفة
                        </button>
                        <button
                          onClick={() => handleSendWhatsAppTemplate("delay")}
                          className="w-full text-right px-4 py-3 hover:bg-slate-50 dark:hover:bg-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200"
                        >
                          ⚠️ تأجيل موعد
                        </button>
                        <button
                          onClick={() => handleSendWhatsAppTemplate("holiday")}
                          className="w-full text-right px-4 py-3 hover:bg-slate-50 dark:hover:bg-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200"
                        >
                          🎉 تهنئة
                        </button>
                      </div>
                    </>
                  )}
                </div>
              )}

              <button
                onClick={() => {
                  playClick();
                  hapticImpact();
                  onEdit(order);
                }}
                className="p-2 text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-900/20 rounded-lg transition border border-transparent hover:border-blue-100 dark:hover:border-blue-800"
                title="تعديل"
              >
                <Edit size={18} />
              </button>

              <div className="hidden md:flex items-center gap-1">
                {order.images && order.images.length > 0 && (
                  <button
                    onClick={() => {
                      playClick();
                      hapticImpact();
                      setPreviewImageIndex(0);
                    }}
                    className="p-2 text-purple-600 dark:text-purple-400 hover:bg-purple-50 dark:hover:bg-purple-900/20 rounded-lg transition"
                    title="الصور"
                  >
                    <ImageIconLucide size={18} />
                  </button>
                )}
                <button
                  onClick={async () => {
                    playClick();
                    hapticImpact();
                    await exportOrder(order);
                  }}
                  className="p-2 text-sky-600 dark:text-sky-400 hover:bg-sky-50 dark:hover:bg-sky-900/20 rounded-lg transition"
                  title="تصدير"
                >
                  <FileDown size={18} />
                </button>
                <button
                  onClick={() => {
                    playClick();
                    hapticImpact();
                    onDelete(order.id);
                  }}
                  className="p-2 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-lg transition"
                  title="حذف"
                >
                  <Trash2 size={18} />
                </button>
              </div>

              <div className="relative shrink-0">
                <button
                  onClick={() => {
                    playClick();
                    hapticImpact();
                    setShowPrintMenu(!showPrintMenu);
                  }}
                  className="p-2 text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-lg transition border border-transparent hover:border-slate-200 dark:hover:border-slate-600 flex items-center gap-1"
                  title={isDirectPrint ? "الطباعة المباشرة" : "خيارات الطباعة"}
                >
                  <span className="hidden md:block">
                    <Printer size={18} />
                  </span>
                  <span className="md:hidden">
                    <MoreVertical size={18} />
                  </span>
                  <ChevronDown
                    size={14}
                    className="opacity-50 hidden md:block"
                  />
                </button>

                {showPrintMenu && (
                  <>
                    <div
                      className="fixed inset-0 z-20"
                      onClick={() => setShowPrintMenu(false)}
                    />
                    <div className="absolute bottom-full left-0 mb-2 w-56 bg-white dark:bg-slate-800 rounded-xl shadow-xl border border-slate-200 dark:border-slate-700 py-1 z-[21] overflow-hidden animate-fade-in flex flex-col">
                      <div className="px-4 py-2 text-[10px] font-bold text-slate-400 uppercase tracking-wider bg-slate-50 dark:bg-slate-700/50 flex items-center justify-between">
                        <span>{isDirectPrint ? "الطباعة المباشرة" : "خيارات الطباعة"}</span>
                        {isDirectPrint && (
                          <span className="text-[9px] bg-amber-500/20 text-amber-600 dark:text-amber-400 px-1.5 py-0.2 rounded font-bold">
                            فوري
                          </span>
                        )}
                      </div>
                      <button
                        onClick={() => {
                          handlePreviewThermal();
                          setShowPrintMenu(false);
                        }}
                        className="w-full text-right px-4 py-3 flex items-center gap-3 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200"
                        title={isDirectPrint ? "طباعة الفاتورة فوراً" : "معاينة الفاتورة الحرارية"}
                      >
                        <Receipt size={18} className="text-amber-500" />
                        <span className="text-sm font-bold">
                          {isDirectPrint ? "طباعة: فاتورة حرارية" : "فاتورة حرارية (للعميل)"}
                        </span>
                      </button>

                      <button
                        onClick={() => {
                          handlePreviewCutterThermal();
                          setShowPrintMenu(false);
                        }}
                        className="w-full text-right px-4 py-3 flex items-center gap-3 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border-b border-slate-100 dark:border-slate-700/60"
                        title={isDirectPrint ? "طباعة بون المشير فوراً" : "معاينة بون المشير"}
                      >
                        <Scissors size={18} className="text-blue-500" />
                        <span className="text-sm font-bold">
                          {isDirectPrint ? "طباعة: بون المشير" : "بون المشير (حراري)"}
                        </span>
                      </button>

                      {/* Updated: Toggle logic included in handler, but we also ensure modal knows to refresh */}
                      <button
                        onClick={() => {
                          setBarcodeType("linear"); // Set default to linear initially
                          handlePreviewLabel();
                          setShowPrintMenu(false);
                        }}
                        className="w-full text-right px-4 py-3 flex items-center gap-3 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200"
                        title={isDirectPrint ? "طباعة ملصق العميل فوراً" : "معاينة ملصق العميل"}
                      >
                        <Sticker size={18} className="text-slate-500" />
                        <span className="text-sm font-bold">
                          {isDirectPrint ? "طباعة: ملصق العميل" : "ملصق العميل "}
                        </span>
                      </button>

                      <button
                        onClick={() => {
                          handlePreviewA4();
                          setShowPrintMenu(false);
                        }}
                        className="w-full text-right px-4 py-3 flex items-center gap-3 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200"
                        title={isDirectPrint ? "طباعة كارت المقاسات فوراً" : "معاينة تقرير / كارت A4"}
                      >
                        <FileText size={18} className="text-slate-500" />
                        <span className="text-sm font-bold">
                          {isDirectPrint ? "طباعة: كارت (A4)" : "تقرير / كارت (A4)"}
                        </span>
                      </button>
                      <button
                        onClick={() => {
                          handlePreviewJobTicket();
                          setShowPrintMenu(false);
                        }}
                        className="w-full text-right px-4 py-3 flex items-center gap-3 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200"
                        title={isDirectPrint ? "طباعة أمر التشغيل فوراً" : "معاينة أمر تشغيل A5"}
                      >
                        <Hammer size={18} className="text-slate-500" />
                        <span className="text-sm font-bold">
                          {isDirectPrint ? "طباعة: أمر تشغيل (A5)" : "أمر تشغيل (A5)"}
                        </span>
                      </button>

                      <div className="md:hidden border-t border-slate-100 dark:border-slate-700 mt-1">
                        {order.images && order.images.length > 0 && (
                          <button
                            onClick={() => {
                              setPreviewImageIndex(0);
                              setShowPrintMenu(false);
                            }}
                            className="w-full text-right px-4 py-3 flex items-center gap-3 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200"
                          >
                            <ImageIconLucide
                              size={18}
                              className="text-purple-500"
                            />
                            <span className="text-sm font-bold">عرض الصور</span>
                          </button>
                        )}

                        <button
                          onClick={async () => {
                            await exportOrder(order);
                            setShowPrintMenu(false);
                          }}
                          className="w-full text-right px-4 py-3 flex items-center gap-3 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200"
                        >
                          <FileDown size={18} className="text-blue-500" />
                          <span className="text-sm font-bold">تصدير الملف</span>
                        </button>

                        <button
                          onClick={() => {
                            onDelete(order.id);
                            setShowPrintMenu(false);
                          }}
                          className="w-full text-right px-4 py-3 flex items-center gap-3 hover:bg-red-50 dark:hover:bg-red-900/20 text-red-600 dark:text-red-400"
                        >
                          <Trash2 size={18} />
                          <span className="text-sm font-bold">حذف الطلب</span>
                        </button>
                      </div>
                    </div>
                  </>
                )}
              </div>
            </div>
          </div>
        </div>

        <div className="bg-slate-100 dark:bg-slate-700 h-1.5 w-full flex rounded-b-xl overflow-hidden">
          <div
            className={`h-full ${getProgress() >= 1 ? "bg-gradient-to-r from-amber-300 to-amber-400" : "bg-transparent"} flex-1 transition-all duration-500`}
          ></div>
          <div
            className={`h-full ${getProgress() >= 2 ? "bg-gradient-to-r from-amber-400 to-amber-500" : "bg-transparent"} flex-1 transition-all duration-500`}
          ></div>
          <div
            className={`h-full ${getProgress() >= 3 ? "bg-gradient-to-r from-green-400 to-green-500" : "bg-transparent"} flex-1 transition-all duration-500`}
          ></div>
          <div
            className={`h-full ${getProgress() >= 4 ? "bg-gradient-to-r from-blue-500 to-blue-600" : "bg-transparent"} flex-1 transition-all duration-500`}
          ></div>
        </div>
      </div>

      {previewImageIndex !== null &&
        order.images &&
        order.images.length > 0 && (
          <React.Suspense fallback={null}>
            <ImageViewerModal
              images={order.images}
              initialIndex={previewImageIndex}
              onClose={() => setPreviewImageIndex(null)}
              onDownload={handleDownloadImage}
              onShare={handleShareImage}
            />
          </React.Suspense>
        )}

      {isPreviewOpen && (
        <React.Suspense fallback={null}>
          <PrintPreviewModal
            isOpen={isPreviewOpen}
            onClose={() => setIsPreviewOpen(false)}
            htmlContent={previewContent}
            title={previewTitle}
            category={
              previewTitle.includes("ملصق") || previewTitle.includes("باركود")
                ? "barcode"
                : previewTitle.includes("حرار") || previewTitle.includes("بون") || previewTitle.includes("إيصال")
                ? "thermal"
                : "document"
            }
            windowContext={
              previewTitle.includes("ملصق") || previewTitle.includes("باركود")
                ? "order_barcode"
                : previewTitle.includes("حرار") || previewTitle.includes("بون") || previewTitle.includes("إيصال")
                ? "order_thermal"
                : "order_invoice"
            }
            defaultFormat={previewFormat}
            onConfirmPrint={() => {
              setIsPreviewOpen(false);
            }}
            customActions={
              previewTitle.includes("ملصق") ? (
                <button
                  onClick={() => {
                    // Toggle barcode type
                    setBarcodeType((prev) => (prev === "qr" ? "linear" : "qr"));
                    // Note: The useEffect will catch this change and regenerate content
                  }}
                  className="p-2 text-indigo-400 hover:bg-slate-700 hover:text-white rounded-lg transition border border-transparent hover:border-slate-600"
                  title={
                    barcodeType === "qr" ? "تحويل لباركود خطي" : "تحويل لباركود QR"
                  }
                >
                  {barcodeType === "linear" ? (
                    <QrCode size={18} />
                  ) : (
                    <Barcode size={18} />
                  )}
                </button>
              ) : null
            }
          />
        </React.Suspense>
      )}

      {showRevertModal && (
        <ConfirmModal
          isOpen={showRevertModal}
          title="إعادة الطلب للعمل"
          message="هل أنت متأكد من إعادة هذا الطلب إلى حالة 'جاري العمل'؟"
          confirmText="نعم، إعادة"
          variant="danger"
          onConfirm={handleRevert}
          onCancel={() => setShowRevertModal(false)}
        />
      )}
    </>
  );
};

export default React.memo(OrderCard);
