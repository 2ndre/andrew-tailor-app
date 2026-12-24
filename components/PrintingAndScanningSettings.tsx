import React, { useState, useEffect, useCallback } from "react";
import QRCode from "qrcode";
import {
  Printer,
  Wifi,
  Bluetooth,
  QrCode,
  Scissors,
  RefreshCw,
  Zap,
  RotateCcw,
  Smartphone,
  Monitor,
  Cpu,
  Usb,
  SlidersHorizontal,
  ChevronDown,
  Link as LinkIcon,
  Receipt,
  Barcode as BarcodeIcon,
  Globe,
  Activity,
  AlertTriangle,
  Battery,
  FileText,
  ShieldCheck,
  CheckCircle2,
} from "lucide-react";
import { AppSettings, formatDigits } from "../types";
import { useAppStore } from "../store/useAppStore";
import {
  connectWebBluetooth,
  connectWebSerial,
  connectWebUsb,
  disconnectDirectPrinter,
  forgetBluetoothPrinter,
  isBluetoothConnected,
  autoConnectBluetoothPrinter,
  getRememberedBluetoothPrinterName,
  getPrinterBatteryLevel,
  testNetworkPrinter,
  isWebBluetoothSupported,
  isWebSerialSupported,
  isWebUsbSupported,
  isKnownEscPosReceiptPrinterName,
} from "../services/directPrinterService";
import { showPrintErrorDialog } from "../services/printService";
import {
  formatBarcodeTextHtml,
  getBarcodeDynamicCss,
  getThermalDynamicCss,
  getPrintFontsLink,
  generateLinearBarcodeDataUrl,
  resolveLinearBarcodePayload,
} from "../services/printStylesHelper";
import {
  getActiveDigitStyle,
  shapeDigitsText,
} from "../services/digitShapingService";
import {
  getPrintingAndScannerEnvironmentSummary,
  PrintingEnvironmentSummary,
  requestPermission,
  PermissionType,
} from "../services/permissionService";
import { PrintDesignSettingsCard } from "./PrintDesignSettingsCard";
import { playSuccess, playClick } from "../services/audioService";
import { hapticImpactLight, hapticNotificationSuccess } from "../services/hapticsService";
import PrintPreviewModal from "./PrintPreviewModal";

interface PrintingAndScanningSettingsProps {
  formData: AppSettings;
  setFormData: React.Dispatch<React.SetStateAction<AppSettings>>;
  onLiveSettingsChange?: (settings: Partial<AppSettings>) => void;
  systemPrinters: { name: string; displayName: string }[];
  isLoadingPrinters: boolean;
  fetchPrinters: () => Promise<void>;
}

type PrinterRoleTab = "thermal" | "barcode" | "document";

const DITHERING_ALGORITHMS = [
  { id: "best_contrast", name: "أفضل تباين (Best Contrast)", desc: "تحسين حدة التفاصيل والباركود والنصوص" },
  { id: "threshold", name: "حد قياسي (Threshold)", desc: "تحويل مباشر إلى أبيض وأسود صريح" },
  { id: "floyd_steinberg", name: "Floyd-Steinberg", desc: "تدرج نقطي ناعم للصور والشعارات" },
  { id: "atkinson", name: "Atkinson", desc: "نقش دقيق للصور عالية النقاء" },
  { id: "burkes", name: "Burkes", desc: "انتشار خطأ سريع للصور" },
  { id: "siera", name: "Sierra", desc: "مرشح تدرج للرسومات الرمادية" },
  { id: "bayer_matrix", name: "Bayer Matrix", desc: "شبكة هافتون منتظمة" },
  { id: "resize_only", name: "تغيير الحجم فقط", desc: "بدون معالجة تدرج نقطي" },
] as const;

const DIRECT_PORT_OPTIONS = [
  { id: "system", name: "طابعة النظام", sub: "Windows / AirPrint", icon: Monitor },
  { id: "web_bluetooth", name: "بلوتوث لاسلكي", sub: "WebBluetooth / BLE", icon: Bluetooth },
  { id: "web_usb", name: "كابل USB سلكي", sub: "WebUSB / OTG", icon: Usb },
  { id: "web_serial", name: "منفذ COM سلكي", sub: "RS232 / Serial", icon: Cpu },
  { id: "network_ip", name: "شبكة Wi-Fi / LAN", sub: "TCP Port 9100", icon: Wifi },
  { id: "rawbt", name: "تطبيق RawBT", sub: "أندرويد Intent", icon: Smartphone },
] as const;

const BAUD_RATES = ["9600", "19200", "38400", "57600", "115200"] as const;

export const PrintingAndScanningSettings: React.FC<PrintingAndScanningSettingsProps> = ({
  formData,
  setFormData,
  onLiveSettingsChange,
  systemPrinters,
  isLoadingPrinters,
  fetchPrinters,
}) => {
  const [activePrinterRole, setActivePrinterRole] = useState<PrinterRoleTab>("thermal");

  // Full Screen Preview Modal State
  const [isPreviewOpen, setIsPreviewOpen] = useState(false);
  const [previewContent, setPreviewContent] = useState("");
  const [previewTitle, setPreviewTitle] = useState("");
  const [previewPaperSize, setPreviewPaperSize] = useState<any>("58mm");
  const [previewCategory, setPreviewCategory] = useState<"barcode" | "thermal">("thermal");

  // Live Hardware & Network States
  const [btLiveConnected, setBtLiveConnected] = useState<boolean>(() => isBluetoothConnected());
  const [btBattery, setBtBattery] = useState<number | null>(
    typeof formData.printerBatteryLevel === "number" ? formData.printerBatteryLevel : null
  );
  const [isBtBusy, setIsBtBusy] = useState<boolean>(false);
  const [isUsbBusy, setIsUsbBusy] = useState<boolean>(false);
  const [netTestStatus, setNetTestStatus] = useState<{
    testing: boolean;
    message?: string;
    ok?: boolean;
  }>({ testing: false });

  // Live Environment Permissions Summary
  const [envSummary, setEnvSummary] = useState<PrintingEnvironmentSummary | null>(null);
  const [isRefreshingPerms, setIsRefreshingPerms] = useState(false);
  const [busyPermId, setBusyPermId] = useState<PermissionType | null>(null);

  const btSupported = isWebBluetoothSupported();
  const usbSupported = isWebUsbSupported();
  const serialSupported = isWebSerialSupported();

  // Persist helper so every print option saves immediately
  const applyPrintPatch = (patch: Partial<AppSettings>) => {
    setFormData((prev) => ({ ...prev, ...patch }));
    if (onLiveSettingsChange) {
      onLiveSettingsChange(patch);
    } else {
      const store = useAppStore.getState();
      if (store.updateSettings && store.settings) {
        store.updateSettings({ ...store.settings, ...patch });
      }
    }
  };

  const refreshEnvironmentPermissions = useCallback(async () => {
    setIsRefreshingPerms(true);
    try {
      const summary = await getPrintingAndScannerEnvironmentSummary();
      setEnvSummary(summary);
    } finally {
      setIsRefreshingPerms(false);
    }
  }, []);

  useEffect(() => {
    void refreshEnvironmentPermissions();
  }, [refreshEnvironmentPermissions]);

  useEffect(() => {
    setBtLiveConnected(isBluetoothConnected());
    const onBtStatus = (e: Event) => {
      const detail = (e as CustomEvent).detail;
      const connected = Boolean(detail?.isConnected);
      setBtLiveConnected(connected);
      if (connected) {
        getPrinterBatteryLevel()
          .then((lvl) => {
            if (typeof lvl === "number") setBtBattery(lvl);
          })
          .catch(() => {});
      } else {
        setBtBattery(null);
      }
    };
    window.addEventListener("bluetooth-printer-status", onBtStatus);

    if (isBluetoothConnected()) {
      getPrinterBatteryLevel()
        .then((lvl) => {
          if (typeof lvl === "number") setBtBattery(lvl);
        })
        .catch(() => {});
    } else if (
      (formData.directPortType === "web_bluetooth" ||
        formData.printerConnectionType === "bluetooth" ||
        formData.thermalConnectionMode === "web_bluetooth") &&
      (formData.thermalMacAddress || formData.printerMacAddress || getRememberedBluetoothPrinterName())
    ) {
      autoConnectBluetoothPrinter(
        formData.thermalMacAddress || formData.printerMacAddress || getRememberedBluetoothPrinterName()
      ).catch(() => {});
    }

    return () => window.removeEventListener("bluetooth-printer-status", onBtStatus);
  }, []);

  // Resolved Role Values
  const thermalPort =
    formData.thermalConnectionMode && formData.thermalConnectionMode !== "inherit"
      ? formData.thermalConnectionMode
      : formData.directPortType || "system";
  const thermalDriver = formData.thermalDriverType || formData.printerDriverType || "escpos";
  const thermalPrinterValue = formData.thermalPrinterName ?? formData.selectedPrinter ?? "";
  const thermalIp = formData.thermalIpAddress || formData.printerIpAddress || "192.168.1.100";
  const thermalPortNum = formData.thermalPortNumber || formData.printerPortNumber || "9100";
  const thermalBaud = String(formData.thermalBaudRate ?? 9600);
  const thermalMac = formData.thermalMacAddress || formData.printerMacAddress || "";

  const barcodeMode = formData.barcodeConnectionMode || "inherit";
  const effectiveBarcodePort = barcodeMode === "inherit" ? thermalPort : barcodeMode;
  const barcodeDriver = formData.barcodeDriverType || "escpos";
  const barcodePrinterValue = formData.barcodePrinterName ?? formData.selectedPrinter ?? "";
  const barcodeIp = formData.barcodeIpAddress || formData.printerIpAddress || "192.168.1.101";
  const barcodePortNum = formData.barcodePortNumber || "9100";
  const barcodeBaud = String(formData.barcodeBaudRate ?? 9600);
  const barcodeMac = formData.barcodeMacAddress || formData.printerMacAddress || "";

  const docMode = formData.documentConnectionMode || "system";
  const docPrinterValue = formData.documentPrinterName ?? formData.selectedPrinter ?? "";
  const docCopies = Math.max(1, Number(formData.documentCopiesCount ?? 1));
  const docOrientation = formData.documentOrientation || "portrait";
  const docColorMode = formData.documentColorMode || "color";
  const docDuplex = formData.documentDuplexMode || "simplex";

  const handleOpenTestPreview = async (mode: "thermal" | "barcode") => {
    playClick();
    hapticImpactLight();
    const fontsLink = getPrintFontsLink();
    const shopName = formData.printHeader || formData.appName || "أتيليه أندرو";
    const footerMsg = formData.printFooter || "شكراً لتعاملكم معنا";
    const activeDigitStyle = getActiveDigitStyle(formData.numberFormatStyle);
    const nowStr = shapeDigitsText(new Date().toLocaleString("ar-EG"), activeDigitStyle);

    if (mode === "barcode") {
      const barcodePaper =
        formData.defaultBarcodePaperSize ||
        localStorage.getItem("andrew_default_paper_barcode") ||
        "50x30";
      const customW = String(formData.barcodeRollWidth || 50);
      const customH = String(formData.barcodeRollHeight || 30);
      const barcodeCss = getBarcodeDynamicCss(formData, barcodePaper, {
        customW,
        customH,
        isMultiLabel: true,
      });

      const baseLinearCode = resolveLinearBarcodePayload(formData);
      const code1 = baseLinearCode;
      const code2 = /^\d+$/.test(baseLinearCode)
        ? String(Number(baseLinearCode) + 1)
        : baseLinearCode;
      const barHeightPx = Math.min(
        120,
        Math.max(58, Math.round(Number(formData.barcodeElementHeightMm ?? 10) * 7.2))
      );
      const barImg1 = generateLinearBarcodeDataUrl(code1, {
        barWidth: 2,
        height: barHeightPx,
        margin: 10,
        displayValue: false,
      });
      const barImg2 = generateLinearBarcodeDataUrl(code2, {
        barWidth: 2,
        height: barHeightPx,
        margin: 10,
        displayValue: false,
      });

      const showLogo =
        formData.customBarcodeShowLogo !== false &&
        formData.barcodeShowLogo !== false &&
        Boolean(formData.logo);
      const showAmount =
        formData.customBarcodeShowAmount !== false && formData.barcodeShowAmount !== false;
      const showNotes =
        formData.customBarcodeShowNotes !== false && formData.barcodeShowNotes !== false;
      const logoMarkup = showLogo
        ? `<div class="logo-wrap"><img src="${formData.logo}" alt="Logo" /></div>`
        : "";

      const html = `<!DOCTYPE html><html lang="ar" dir="rtl"><head><meta charset="UTF-8">${fontsLink}<style>${barcodeCss}</style></head><body>
        <div class="label-card linear-layout">
          <div class="linear-text-top">
            <div class="field-value">${formatBarcodeTextHtml(shapeDigitsText("قميص كلاسيك قطن - اختبار 1", activeDigitStyle))}</div>
            ${showAmount ? `<div class="amount-value">${formatDigits("350", activeDigitStyle)} ج.م</div>` : ""}
            ${showNotes ? `<div class="notes-value">${formatBarcodeTextHtml(shapeDigitsText("مقاس L • أبيض", activeDigitStyle))}</div>` : ""}
          </div>
          ${logoMarkup}
          <div class="barcode-wrap"><img class="linear-barcode-img" src="${barImg1}" alt="${code1}" /></div>
          <div class="code-text" dir="ltr" data-no-digit-shape="true">${code1}</div>
        </div>
        <div class="label-card linear-layout">
          <div class="linear-text-top">
            <div class="field-value">${formatBarcodeTextHtml(shapeDigitsText("بنطلون قماش - اختبار 2", activeDigitStyle))}</div>
            ${showAmount ? `<div class="amount-value">${formatDigits("480", activeDigitStyle)} ج.م</div>` : ""}
            ${showNotes ? `<div class="notes-value">${formatBarcodeTextHtml(shapeDigitsText("مقاس 32 • كحلي", activeDigitStyle))}</div>` : ""}
          </div>
          ${logoMarkup}
          <div class="barcode-wrap"><img class="linear-barcode-img" src="${barImg2}" alt="${code2}" /></div>
          <div class="code-text" dir="ltr" data-no-digit-shape="true">${code2}</div>
        </div>
      </body></html>`;

      setPreviewCategory("barcode");
      setPreviewPaperSize(barcodePaper);
      setPreviewTitle("اختبار طباعة رول الباركود");
      setPreviewContent(html);
      setIsPreviewOpen(true);
      return;
    }

    const thermalPaper =
      formData.defaultThermalPaperSize ||
      formData.defaultPaperSize ||
      localStorage.getItem("andrew_default_paper_thermal") ||
      "58mm";
    const thermalCss = getThermalDynamicCss(formData);
    const showQr = formData.thermalShowQr !== false;
    const qrLink = formData.receiptQrLink || "https://maps.app.goo.gl/9yCx9W8xrk3FXAXX7";
    let qrImgUrl = "";
    if (showQr) {
      try {
        qrImgUrl = await QRCode.toDataURL(qrLink, {
          width: 120,
          margin: 1,
          color: { dark: "#000000", light: "#ffffff" },
          errorCorrectionLevel: "M",
        });
      } catch {
        qrImgUrl = "";
      }
    }

    const thermalHtml = `<!DOCTYPE html><html lang="ar" dir="rtl"><head><meta charset="UTF-8">${fontsLink}<style>${thermalCss}
      .test-table{width:100%;border-collapse:collapse;margin:4px 0;}
      .test-table th,.test-table td{text-align:right;padding:4px 2px;border-bottom:1px dashed #ccc;}
      .net-box{border:2px solid #000;padding:5px;text-align:center;font-weight:900;margin:6px 0;}
    </style></head><body>
      <div class="thermal-receipt">
        <div class="header">
          <div>
            <div class="shop-title">${shopName}</div>
            ${formData.shopPhone ? `<div class="shop-info" dir="ltr">${formData.shopPhone}</div>` : ""}
            ${formData.taxNumber ? `<div class="shop-info">الرقم الضريبي: ${formData.taxNumber}</div>` : ""}
          </div>
          ${formData.logo ? `<img class="logo" src="${formData.logo}" alt="Logo" />` : ""}
        </div>
        <div class="divider"></div>
        <div class="t-row"><span>تذكرة اختبار حرارية</span><span dir="ltr">${nowStr}</span></div>
        <div class="divider"></div>
        <table class="test-table">
          <thead><tr><th>الصنف</th><th>الكمية</th><th>السعر</th></tr></thead>
          <tbody>
            <tr><td>تفصيل بدلة كلاسيك</td><td>${formatDigits("1", activeDigitStyle)}</td><td>${formatDigits("1,200", activeDigitStyle)} ج.م</td></tr>
            <tr><td>قميص قطن مصري</td><td>${formatDigits("2", activeDigitStyle)}</td><td>${formatDigits("600", activeDigitStyle)} ج.م</td></tr>
          </tbody>
        </table>
        <div class="net-box">الإجمالي الصافي: ${formatDigits("1,800", activeDigitStyle)} ج.م</div>
        ${showQr && qrImgUrl ? `<div class="qr-container"><img src="${qrImgUrl}" alt="QR" /><div class="shop-info">امسح الرمز للوصول السريع</div></div>` : ""}
        <div class="divider"></div>
        <div class="footer-text">${footerMsg}</div>
      </div>
    </body></html>`;

    setPreviewCategory("thermal");
    setPreviewPaperSize(thermalPaper);
    setPreviewTitle("اختبار الطباعة الحرارية");
    setPreviewContent(thermalHtml);
    setIsPreviewOpen(true);
  };

  const handleResetPrintSettings = () => {
    playClick();
    useAppStore.getState().showDialog({
      title: "إعادة ضبط إعدادات الطباعة",
      message:
        "هل أنت متأكد من إعادة ضبط كافة إعدادات الطابعات (الحرارية والباركود والمستندات) والماسحات الضوئية إلى القيم الافتراضية؟",
      variant: "danger",
      confirmText: "نعم، استعادة الافتراضي",
      cancelText: "إلغاء",
      onConfirm: () => {
        const defaults: Partial<AppSettings> = {
          selectedPrinter: "",
          printerConnectionType: "system",
          directPortType: "system",
          printerDriverType: "escpos",
          printerIpAddress: "192.168.1.100",
          printerPortNumber: "9100",
          printerMacAddress: "",
          printerPrintSpeed: 4,
          printerDensity: 10,

          thermalPrinterName: "",
          thermalConnectionMode: "inherit",
          thermalDriverType: "escpos",
          thermalIpAddress: "192.168.1.100",
          thermalPortNumber: "9100",
          thermalBaudRate: 9600,
          thermalMacAddress: "",

          barcodePrinterName: "",
          barcodeConnectionMode: "inherit",
          barcodeDriverType: "escpos",
          barcodeIpAddress: "192.168.1.101",
          barcodePortNumber: "9100",
          barcodeBaudRate: 9600,
          barcodeMacAddress: "",
          barcodeSeparateLabels: true,

          documentPrinterName: "",
          documentConnectionMode: "system",
          documentOrientation: "portrait",
          documentColorMode: "color",
          documentDuplexMode: "simplex",
          documentCopiesCount: 1,
          enableSilentPrint: false,
          windowsSilentPrint: false,

          defaultPaperSize: "58mm",
          defaultBarcodePaperSize: "50x30",
          defaultThermalPaperSize: "58mm",
          defaultDocumentPaperSize: "A4",
          customBarcodePaperSize: "50x30",
          barcodeRollWidth: 50,
          barcodeRollHeight: 30,
          tsplBarcodeGap: 2,
          escposFeedMargin: 3,
          barcodeTopMarginMm: 0.7,
          barcodeBottomMarginMm: 1.35,
          autoCutPaper: true,
          openCashDrawer: true,
          skipPreviewForBarcodeAndThermal: false,
          webPrintEngine: "image",

          barcodeScannerType: "all",
          scannerConnectionProfile: "all",
          barcodeScannerBaudRate: 9600,
          barcodeScannerBleName: "",
          barcodeScannerPrefix: "",
          barcodeScannerSuffix: "Enter",
          barcodeArabicNormalization: true,
          cameraPreferredFacing: "environment",
          cameraBarcodeFormatFilter: "all",
          cameraAutofocusMode: "continuous",
          cameraAutoTorch: false,
          cameraContinuousScan: false,

          rawbtImageDithering: "best_contrast",
          rawbtGraphicsMode: "gs_v_0",
          rawbtPrintTxtAsPrn: false,
          rawbtNoAskOpenUrl: true,
          rawbtPaperTrimHeaderFooter: true,
          rawbtPaperTrimBetweenPages: true,
          rawbtPaperCutOnFirstPageTop: false,
          rawbtPaperTrimOuterBorder: false,
          rawbtPaperCutOnPdf: true,

          receiptQrLink: "https://maps.app.goo.gl/9yCx9W8xrk3FXAXX7",
          customBarcodeQrLink: "https://maps.app.goo.gl/9yCx9W8xrk3FXAXX7",
          customBarcodeLinearCode: "",

          barcodeFontFamily: "cairo",
          barcodeFontSize: "medium",
          barcodeFontWeight: "bold",
          barcodeSideMargins: "1mm",
          barcodeBorderThickness: "none",
          barcodeQrSize: "standard",
          barcodeGraphicsContrast: "high_black",
          barcodeShowLogo: true,
          customBarcodeShowLogo: true,
          barcodeShowAmount: true,
          customBarcodeShowAmount: true,
          barcodeShowNotes: true,
          customBarcodeShowNotes: true,
          customBarcodeDefaultName: "",
          customBarcodeDefaultAmount: "",
          customBarcodeDefaultNotes: "",
          customBarcodeDefaultType: "qr",
          barcodeElementHeightMm: 10,
          barcodeElementWidthScale: 1.0,

          thermalFontFamily: "cairo",
          thermalFontSize: "standard",
          thermalFontWeight: "bold",
          thermalSideMargins: "2mm",
          thermalDividerThickness: "1px_dashed",
          thermalLogoContrast: "high_contrast",
          thermalShowQr: true,

          a4a5FontFamily: "cairo",
          a4a5FontSize: "medium",
          a4a5FontWeight: "bold",
          a4a5SideMargins: "10mm",
          a4a5BorderThickness: "thin_1px",
        };
        try {
          localStorage.setItem("andrew_default_paper_barcode", "50x30");
          localStorage.setItem("andrew_default_paper_thermal", "58mm");
          localStorage.setItem("andrew_default_paper_document", "A4");
          localStorage.setItem("andrew_paper_size_cat_barcode", "50x30");
          localStorage.setItem("andrew_paper_size_cat_invoice_thermal", "58mm");
          localStorage.setItem("andrew_paper_size_cat_document", "A4");
          localStorage.setItem("andrew_paper_size_cat_invoice_sheet", "A5");
          localStorage.setItem("andrew_custom_w_cat_barcode", "50");
          localStorage.setItem("andrew_custom_h_cat_barcode", "30");
          localStorage.setItem("andrew_custom_w_cat_invoice_thermal", "72");
          localStorage.setItem("andrew_custom_w_cat_document", "210");
          localStorage.setItem("andrew_custom_h_cat_document", "297");
          localStorage.setItem("andrew_barcode_separate_labels", "true");
          localStorage.setItem("andrew_direct_port_type", "system");
          localStorage.setItem("andrew_printer_connection_type", "system");
        } catch {}
        applyPrintPatch(defaults);
        playSuccess();
        hapticNotificationSuccess();
      },
    });
  };

  // Shared Bluetooth Connection Sub-Panel (for Thermal or dedicated Barcode role)
  const renderBluetoothRolePanel = (role: "thermal" | "barcode") => {
    const savedMac = role === "thermal" ? thermalMac : barcodeMac;
    const displayBtName = savedMac || getRememberedBluetoothPrinterName();
    return (
      <div className="p-3.5 bg-amber-50/70 dark:bg-slate-900 rounded-2xl border border-amber-200/80 dark:border-slate-800 flex flex-col gap-3 animate-slide-down">
        {!btSupported && (
          <div className="p-2.5 bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 rounded-xl text-[11px] font-bold text-rose-700 dark:text-rose-300 flex items-center gap-2">
            <AlertTriangle size={15} className="shrink-0" />
            <span>هذا المتصفح لا يدعم Web Bluetooth مباشرة؛ استخدم Chrome/Edge أو RawBT على أندرويد.</span>
          </div>
        )}
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-xl bg-amber-500/10 dark:bg-amber-500/20 flex items-center justify-center text-amber-600 dark:text-amber-400 shrink-0">
              <Bluetooth size={18} />
            </div>
            <div>
              <div className="text-xs font-black text-slate-800 dark:text-slate-200 flex items-center gap-1.5 flex-wrap">
                <span>{role === "thermal" ? "طابعة الفواتير بالبلوتوث:" : "طابعة الباركود بالبلوتوث:"}</span>
                {displayBtName ? (
                  <span className="inline-flex items-center gap-1.5 font-black text-[11px] text-slate-900 dark:text-white">
                    <span
                      className={`w-2 h-2 rounded-full ${
                        btLiveConnected ? "bg-emerald-500" : "bg-amber-500"
                      }`}
                    />
                    <span>{displayBtName}</span>
                    <span className={btLiveConnected ? "text-emerald-600 dark:text-emerald-400" : "text-amber-600 dark:text-amber-400"}>
                      · {btLiveConnected ? "متصلة" : "محفوظة"}
                    </span>
                    {btLiveConnected && typeof btBattery === "number" && (
                      <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400">
                        · <Battery size={12} /> {btBattery}%
                      </span>
                    )}
                  </span>
                ) : (
                  <span className="text-slate-400 font-normal text-[11px]">غير مقترنة</span>
                )}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 self-end sm:self-center">
            <button
              type="button"
              disabled={isBtBusy || !btSupported}
              onClick={async () => {
                setIsBtBusy(true);
                try {
                  const res = await connectWebBluetooth({
                    forcePrompt: true,
                    allowAllDevices: true,
                  });
                  if (res.isConnected) {
                    const patch: Partial<AppSettings> =
                      role === "thermal"
                        ? {
                            thermalConnectionMode: "web_bluetooth",
                            thermalMacAddress: res.deviceName,
                            thermalPrinterName: res.deviceName,
                            directPortType: "web_bluetooth",
                            printerConnectionType: "bluetooth",
                            printerMacAddress: res.deviceName,
                            selectedPrinter: res.deviceName,
                          }
                        : {
                            barcodeConnectionMode: "web_bluetooth",
                            barcodeMacAddress: res.deviceName,
                            barcodePrinterName: res.deviceName,
                          };
                    applyPrintPatch(patch);
                    useAppStore.getState().updateSettings(patch);
                    useAppStore.getState().showDialog({
                      title: "تم الاقتران بنجاح",
                      message: `تم ربط الطابعة اللاسلكية: ${res.deviceName}.`,
                      variant: "success",
                    });
                    void refreshEnvironmentPermissions();
                  } else if (res.error !== "CANCELLED") {
                    showPrintErrorDialog(res.error, "فشل الاتصال بالطابعة عبر البلوتوث.");
                  }
                } finally {
                  setIsBtBusy(false);
                }
              }}
              className="px-3 py-2 bg-amber-500 hover:bg-amber-600 disabled:opacity-60 text-white rounded-xl text-xs font-bold transition flex items-center justify-center gap-1.5 shadow-xs active:scale-95 whitespace-nowrap"
            >
              <Bluetooth size={14} />
              <span>{displayBtName ? "تغيير الطابعة" : "اقتران بلوتوث"}</span>
            </button>

            {displayBtName && (
              <>
                <button
                  type="button"
                  disabled={isBtBusy}
                  onClick={async () => {
                    setIsBtBusy(true);
                    try {
                      let res = await autoConnectBluetoothPrinter(displayBtName);
                      if (!res.isConnected && !res.matchedKnownDevice) {
                        res = await connectWebBluetooth({
                          forcePrompt: true,
                          preferredDeviceName: displayBtName,
                        });
                      }
                      if (res.isConnected) {
                        const finalName = res.deviceName || displayBtName;
                        const patch: Partial<AppSettings> =
                          role === "thermal"
                            ? {
                                thermalConnectionMode: "web_bluetooth",
                                thermalMacAddress: finalName,
                                thermalPrinterName: finalName,
                                directPortType: "web_bluetooth",
                                printerConnectionType: "bluetooth",
                                printerMacAddress: finalName,
                                selectedPrinter: finalName,
                              }
                            : {
                                barcodeConnectionMode: "web_bluetooth",
                                barcodeMacAddress: finalName,
                                barcodePrinterName: finalName,
                              };
                        applyPrintPatch(patch);
                        useAppStore.getState().updateSettings(patch);
                        useAppStore.getState().showDialog({
                          title: "الاتصال جاهز",
                          message: `الطابعة (${finalName}) متصلة وجاهزة.`,
                          variant: "success",
                        });
                      } else if (res.error !== "CANCELLED") {
                        showPrintErrorDialog(res.error, "تعذر الاتصال بطابعة البلوتوث.");
                      }
                    } finally {
                      setIsBtBusy(false);
                    }
                  }}
                  className="px-2.5 py-2 bg-emerald-50 hover:bg-emerald-100 disabled:opacity-60 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 rounded-xl text-xs font-bold transition whitespace-nowrap"
                >
                  {isBtBusy ? "جاري الاتصال..." : "إعادة اتصال"}
                </button>

                {btLiveConnected && (
                  <button
                    type="button"
                    onClick={async () => {
                      await disconnectDirectPrinter(false);
                      setBtLiveConnected(false);
                      setBtBattery(null);
                    }}
                    className="px-2.5 py-2 bg-amber-100 hover:bg-amber-200 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border border-amber-300 dark:border-amber-800 rounded-xl text-xs font-bold transition whitespace-nowrap"
                  >
                    قطع مؤقت
                  </button>
                )}

                <button
                  type="button"
                  onClick={async () => {
                    await forgetBluetoothPrinter();
                    const patch: Partial<AppSettings> =
                      role === "thermal"
                        ? {
                            thermalMacAddress: "",
                            printerMacAddress: "",
                            ...(formData.selectedPrinter === savedMac ? { selectedPrinter: "" } : {}),
                            ...(formData.thermalPrinterName === savedMac ? { thermalPrinterName: "" } : {}),
                          }
                        : {
                            barcodeMacAddress: "",
                            ...(formData.barcodePrinterName === savedMac ? { barcodePrinterName: "" } : {}),
                          };
                    applyPrintPatch(patch);
                    useAppStore.getState().updateSettings(patch);
                  }}
                  className="px-2.5 py-2 bg-slate-200 hover:bg-slate-300 dark:bg-slate-800 text-slate-700 dark:text-slate-300 rounded-xl text-xs font-bold transition whitespace-nowrap"
                >
                  إلغاء الحفظ
                </button>
              </>
            )}
          </div>
        </div>

        <label className="flex items-center gap-2.5 pt-2 border-t border-amber-200/60 dark:border-slate-800 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={formData.bluetoothAutoReconnect !== false}
            onChange={(e) => {
              playClick();
              applyPrintPatch({ bluetoothAutoReconnect: e.target.checked });
            }}
            className="w-4 h-4 text-amber-500 rounded border-slate-300 focus:ring-amber-400"
          />
          <span className="text-xs font-bold text-slate-700 dark:text-slate-300">
            إعادة الاتصال التلقائي بطابعة البلوتوث المحفوظة عند بدء التشغيل أو الطباعة
          </span>
        </label>
      </div>
    );
  };

  // Shared USB / Serial COM Panel
  const renderWiredUsbSerialPanel = (role: "thermal" | "barcode", port: "web_usb" | "web_serial") => {
    const baudVal = role === "thermal" ? thermalBaud : barcodeBaud;
    return (
      <div className="p-3.5 bg-amber-50/70 dark:bg-slate-900 rounded-2xl border border-amber-200/80 dark:border-slate-800 space-y-3 animate-slide-down">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-amber-500/10 dark:bg-amber-500/20 flex items-center justify-center text-amber-600 dark:text-amber-400 shrink-0 mt-0.5">
              <Usb size={18} />
            </div>
            <div>
              <div className="text-xs font-black text-slate-800 dark:text-slate-200">
                {port === "web_usb"
                  ? "الطباعة السلكية المباشرة عبر كابل USB (OTG)"
                  : "الطباعة السلكية عبر المنفذ التسلسلي (RS232 / COM)"}
              </div>
              <p className="text-[10.5px] text-slate-500 dark:text-slate-400 mt-0.5">
                {port === "web_usb"
                  ? usbSupported
                    ? "جاهز للربط المباشر على Chrome/Edge وأندرويد OTG."
                    : "WebUSB غير مدعوم في هذا المتصفح."
                  : serialSupported
                    ? "جاهز للربط مع منافذ USB-to-Serial و COM بالسرعة المحددة."
                    : "WebSerial غير متاح في هذا المتصفح."}
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={isUsbBusy || (port === "web_usb" ? !usbSupported : !serialSupported)}
            onClick={async () => {
              setIsUsbBusy(true);
              try {
                const res =
                  port === "web_usb"
                    ? await connectWebUsb()
                    : await connectWebSerial(Number(baudVal) || 9600);
                if (res.isConnected) {
                  const patch: Partial<AppSettings> =
                    role === "thermal"
                      ? {
                          thermalConnectionMode: port,
                          directPortType: port,
                          printerConnectionType: "usb",
                          ...(res.deviceName ? { selectedPrinter: res.deviceName, thermalPrinterName: res.deviceName } : {}),
                        }
                      : {
                          barcodeConnectionMode: port,
                          ...(res.deviceName ? { barcodePrinterName: res.deviceName } : {}),
                        };
                  applyPrintPatch(patch);
                  await fetchPrinters();
                  void refreshEnvironmentPermissions();
                  useAppStore.getState().showDialog({
                    title: "تم ربط الطابعة بنجاح",
                    message: `الطابعة (${res.deviceName || "USB / COM"}) جاهزة للطباعة المباشرة.`,
                    variant: "success",
                  });
                } else if (res.error !== "CANCELLED") {
                  showPrintErrorDialog(res.error, "تعذر الربط بمنفذ الطابعة السلكية.");
                }
              } finally {
                setIsUsbBusy(false);
              }
            }}
            className="px-3.5 py-2 bg-amber-500 hover:bg-amber-600 disabled:opacity-60 text-white rounded-xl text-xs font-bold transition flex items-center gap-1.5 shadow-xs active:scale-95 shrink-0 self-end sm:self-center whitespace-nowrap"
          >
            <Usb size={14} />
            <span>
              {isUsbBusy ? "جاري الفحص..." : port === "web_usb" ? "ربط طابعة USB" : "اختيار منفذ COM"}
            </span>
          </button>
        </div>

        {port === "web_serial" && (
          <div className="pt-2 border-t border-amber-200/60 dark:border-slate-800 flex flex-wrap items-center gap-3">
            <label className="text-[11px] font-bold text-slate-700 dark:text-slate-300">
              سرعة الاتصال (Baud Rate):
            </label>
            <select
              value={baudVal}
              onChange={(e) => {
                playClick();
                const parsedBaud = Number(e.target.value) || 9600;
                applyPrintPatch(
                  role === "thermal"
                    ? { thermalBaudRate: parsedBaud }
                    : { barcodeBaudRate: parsedBaud }
                );
              }}
              className="px-3 py-1.5 bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 font-mono font-bold text-xs text-slate-900 dark:text-white outline-none focus:border-amber-500"
            >
              {BAUD_RATES.map((rate) => (
                <option key={rate} value={rate}>
                  {rate} bps
                </option>
              ))}
            </select>
          </div>
        )}
      </div>
    );
  };

  // Shared Wi-Fi / LAN TCP 9100 Panel
  const renderNetworkRolePanel = (role: "thermal" | "barcode") => {
    const ipVal = role === "thermal" ? thermalIp : barcodeIp;
    const portVal = role === "thermal" ? thermalPortNum : barcodePortNum;
    return (
      <div className="p-3.5 bg-amber-50/60 dark:bg-slate-900 rounded-2xl border border-amber-200/70 dark:border-slate-800 space-y-2.5 animate-slide-down">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 items-end">
          <div>
            <label className="text-[10px] font-bold text-slate-500 mb-1 block">
              عنوان IP الشبكي:
            </label>
            <input
              type="text"
              value={ipVal}
              onChange={(e) =>
                applyPrintPatch(
                  role === "thermal"
                    ? { thermalIpAddress: e.target.value, printerIpAddress: e.target.value }
                    : { barcodeIpAddress: e.target.value }
                )
              }
              placeholder="192.168.1.100"
              className="w-full p-2.5 bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 font-mono font-bold text-xs focus:border-amber-500 outline-none dir-ltr text-slate-900 dark:text-white"
            />
          </div>
          <div>
            <label className="text-[10px] font-bold text-slate-500 mb-1 block">
              رقم المنفذ (Port):
            </label>
            <input
              type="text"
              value={portVal}
              onChange={(e) =>
                applyPrintPatch(
                  role === "thermal"
                    ? { thermalPortNumber: e.target.value, printerPortNumber: e.target.value }
                    : { barcodePortNumber: e.target.value }
                )
              }
              placeholder="9100"
              className="w-full p-2.5 bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 font-mono font-bold text-xs focus:border-amber-500 outline-none dir-ltr text-slate-900 dark:text-white"
            />
          </div>
          <button
            type="button"
            disabled={netTestStatus.testing}
            onClick={async () => {
              playClick();
              setNetTestStatus({ testing: true });
              const res = await testNetworkPrinter(ipVal, portVal);
              setNetTestStatus({
                testing: false,
                ok: res.success,
                message: res.success
                  ? `متصلة بنجاح (${res.latency}ms)`
                  : res.error || "تعذر الوصول للطابعة الشبكية",
              });
            }}
            className="px-3.5 py-2.5 bg-amber-500 hover:bg-amber-600 disabled:opacity-60 text-white rounded-xl text-xs font-bold transition flex items-center justify-center gap-1.5 shadow-xs active:scale-95 whitespace-nowrap"
          >
            <Activity size={14} />
            <span>{netTestStatus.testing ? "جاري الفحص..." : "فحص الاتصال"}</span>
          </button>
        </div>
        {netTestStatus.message && (
          <div
            className={`text-[11px] font-bold px-3 py-1.5 rounded-xl border ${
              netTestStatus.ok
                ? "bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800"
                : "bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800"
            }`}
          >
            {netTestStatus.message}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="animate-fade-in max-w-4xl mx-auto space-y-4 sm:space-y-6 pb-12">
      {/* 0. Header Bar & Test/Reset Actions */}
      <div className="bg-gradient-to-r from-amber-500/10 via-amber-500/5 to-transparent dark:from-amber-500/20 dark:via-amber-500/10 dark:to-transparent p-3.5 sm:p-5 rounded-3xl border border-amber-200/60 dark:border-amber-700/40 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 shadow-xs">
        <div className="flex items-center gap-3 w-full sm:w-auto">
          <div className="w-11 h-11 rounded-2xl bg-amber-500 text-white flex items-center justify-center shadow-md shrink-0">
            <Printer size={22} />
          </div>
          <div className="min-w-0 flex-1">
            <h3 className="font-black text-slate-800 dark:text-white text-sm sm:text-base truncate">
              إدارة الطباعة والماسح الضوئي
            </h3>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 font-medium truncate">
              إعداد طابعات الفواتير الحرارية، طابعات الباركود، طابعات المستندات A4/A5، وأجهزة المسح
            </p>
          </div>
        </div>

        {/* Action Buttons Toolbar */}
        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto shrink-0 pt-2 sm:pt-0 border-t sm:border-t-0 border-amber-200/40 dark:border-amber-700/30">
          <button
            type="button"
            onClick={() => handleOpenTestPreview("thermal")}
            className="px-3 py-2 bg-white hover:bg-amber-50 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 font-bold text-xs rounded-xl flex items-center justify-center gap-1.5 shadow-2xs active:scale-95 transition min-h-[40px] sm:min-h-0 whitespace-nowrap"
            title="معاينة واختبار طباعة الفاتورة الحرارية"
          >
            <Receipt size={15} className="text-amber-500" />
            <span>اختبار فاتورة</span>
          </button>

          <button
            type="button"
            onClick={() => handleOpenTestPreview("barcode")}
            className="px-3 py-2 bg-white hover:bg-amber-50 dark:bg-slate-800 dark:hover:bg-slate-700 text-amber-700 dark:text-amber-300 border border-amber-300/80 dark:border-amber-700/60 font-bold text-xs rounded-xl flex items-center justify-center gap-1.5 shadow-2xs active:scale-95 transition min-h-[40px] sm:min-h-0 whitespace-nowrap"
            title="معاينة واختبار طباعة ملصقات الباركود"
          >
            <BarcodeIcon size={15} />
            <span>اختبار الباركود</span>
          </button>

          <button
            type="button"
            onClick={handleResetPrintSettings}
            className="px-3.5 py-2 bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/30 dark:hover:bg-rose-900/50 text-rose-600 dark:text-rose-400 border border-rose-200/80 dark:border-rose-800/60 rounded-xl text-xs font-bold transition flex items-center justify-center gap-1.5 shadow-xs active:scale-95 min-h-[40px] sm:min-h-0 whitespace-nowrap"
            title="إعادة ضبط جميع إعدادات الطباعة للقيم الافتراضية"
          >
            <RotateCcw size={15} className="shrink-0" />
            <span>استعادة الافتراضي</span>
          </button>
        </div>
      </div>

      {/* 0.1 MASTER DIRECT PRINTING TOGGLE */}
      <div className="bg-gradient-to-r from-amber-500/15 via-amber-500/10 to-transparent p-4 sm:p-5 rounded-3xl border-2 border-amber-500/30 dark:border-amber-500/20 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-sm animate-fade-in">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-2xl bg-amber-500 text-white flex items-center justify-center shadow-md shrink-0 mt-0.5">
            <Zap size={20} />
          </div>
          <div>
            <h4 className="font-black text-slate-800 dark:text-white text-sm sm:text-base flex flex-wrap items-center gap-2">
              <span>الطباعة المباشرة (تخطي نافذة المعاينة)</span>
              {formData.skipPreviewForBarcodeAndThermal && (
                <span className="text-amber-600 dark:text-amber-400 text-xs font-black">
                  · مفعّل
                </span>
              )}
            </h4>
            <p className="text-xs text-slate-600 dark:text-slate-300 mt-1 font-medium leading-relaxed">
              عند تفعيل هذا الخيار، يتم تخطي نافذة المعاينة وإرسال الفواتير وملصقات الباركود مباشرة إلى الطابعة المعتمدة.
            </p>
          </div>
        </div>
        <label className="relative inline-flex items-center cursor-pointer select-none shrink-0 self-end sm:self-center">
          <input
            type="checkbox"
            checked={formData.skipPreviewForBarcodeAndThermal === true}
            onChange={(e) => {
              playClick();
              hapticImpactLight();
              applyPrintPatch({ skipPreviewForBarcodeAndThermal: e.target.checked });
            }}
            className="sr-only peer"
          />
          <div className="w-14 h-7 bg-slate-200 dark:bg-slate-700 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full rtl:peer-checked:after:-translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:start-[3px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-6 after:w-6 after:transition-all peer-checked:bg-amber-500"></div>
          <span className="ms-3 text-xs font-black text-slate-800 dark:text-slate-200 whitespace-nowrap">
            {formData.skipPreviewForBarcodeAndThermal ? "مفعلة" : "تفعيل"}
          </span>
        </label>
      </div>

      {/* ========================================================================= */}
      {/* CARD 1: مركز الطابعات المتخصصة (الحرارية / الباركود / المستندات - سلكي ولاسلكي) */}
      {/* ========================================================================= */}
      <div className="bg-white dark:bg-slate-800 p-3.5 sm:p-5 rounded-3xl border border-slate-200 dark:border-slate-700 shadow-xs space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100 dark:border-slate-700">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-amber-500/10 dark:bg-amber-500/20 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
              <Printer size={18} />
            </div>
            <div>
              <h4 className="font-black text-slate-800 dark:text-white text-xs sm:text-sm">
                1. مركز الطابعات المتخصصة (سلكي ولاسلكي)
              </h4>
              <p className="text-[11px] text-slate-400 font-medium">
                خصص طابعة ومنفذ وبروتوكول مستقل لكل نوع: فواتير حرارية، ملصقات باركود، أو مستندات A4/A5
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={isLoadingPrinters}
            onClick={() => {
              playClick();
              hapticImpactLight();
              fetchPrinters();
            }}
            className="px-3 py-1.5 bg-slate-50 dark:bg-slate-900 hover:bg-amber-50 dark:hover:bg-slate-700 text-amber-700 dark:text-amber-300 border border-slate-200 dark:border-slate-700 rounded-xl text-[11px] font-bold flex items-center gap-1.5 transition active:scale-95 disabled:opacity-60 self-end sm:self-center whitespace-nowrap"
          >
            <RefreshCw size={12} className={isLoadingPrinters ? "animate-spin" : ""} />
            <span>{isLoadingPrinters ? "جاري البحث..." : "تحديث طابعات النظام"}</span>
          </button>
        </div>

        {/* 3 Printer Category Tabs */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          {[
            {
              id: "thermal" as PrinterRoleTab,
              title: "طابعات الفواتير الحرارية",
              sub: "رول 58mm / 80mm • ESC/POS / Star",
              icon: Receipt,
            },
            {
              id: "barcode" as PrinterRoleTab,
              title: "طابعات الباركود والملصقات",
              sub: "50×30 / 40×25 • TSPL / CPCL",
              icon: BarcodeIcon,
            },
            {
              id: "document" as PrinterRoleTab,
              title: "طابعات المستندات والتقارير",
              sub: "A4 / A5 • سلكي / AirPrint / PDF",
              icon: FileText,
            },
          ].map((tab) => {
            const active = activePrinterRole === tab.id;
            const Icon = tab.icon;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  playClick();
                  hapticImpactLight();
                  setActivePrinterRole(tab.id);
                }}
                className={`p-3 rounded-2xl border text-right transition flex items-center gap-2.5 ${
                  active
                    ? "bg-amber-500/10 border-amber-500 text-amber-900 dark:text-amber-300 shadow-2xs ring-2 ring-amber-400/20"
                    : "bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:border-slate-300"
                }`}
              >
                <div
                  className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${
                    active
                      ? "bg-amber-500 text-white"
                      : "bg-white dark:bg-slate-800 text-slate-400 border border-slate-200 dark:border-slate-700"
                  }`}
                >
                  <Icon size={16} />
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-black truncate">{tab.title}</div>
                  <div className="text-[9.5px] text-slate-400 truncate mt-0.5">{tab.sub}</div>
                </div>
              </button>
            );
          })}
        </div>

        {/* =============================================================== */}
        {/* ROLE 1: THERMAL RECEIPT PRINTERS                                */}
        {/* =============================================================== */}
        {activePrinterRole === "thermal" && (
          <div className="space-y-4 pt-1 animate-fade-in">
            {/* System Printer Select */}
            <div className="p-3.5 bg-slate-50 dark:bg-slate-900/70 rounded-2xl border border-slate-200/80 dark:border-slate-800 space-y-2">
              <label className="text-xs font-black text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                <Receipt size={14} className="text-amber-500 shrink-0" />
                <span>طابعة الفواتير الحرارية المعتمدة:</span>
              </label>
              <div className="relative">
                <select
                  value={thermalPrinterValue}
                  onChange={(e) => {
                    const val = e.target.value;
                    try {
                      localStorage.setItem("andrew_selected_printer", val);
                    } catch {}
                    applyPrintPatch({ thermalPrinterName: val, selectedPrinter: val });
                  }}
                  className="w-full p-3 bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 font-bold text-xs focus:border-amber-500 outline-none text-slate-900 dark:text-white appearance-none pl-9 pr-3 shadow-2xs"
                >
                  <option value="">-- طابعة النظام الافتراضية (System Default) --</option>
                  {systemPrinters.map((p, idx) => (
                    <option key={idx} value={p.name}>
                      {p.displayName || p.name}
                    </option>
                  ))}
                  {thermalMac &&
                    !systemPrinters.some((p) => p.name === thermalMac) && (
                      <option value={thermalMac}>جهاز بلوتوث مقترن: {thermalMac}</option>
                    )}
                </select>
                <div className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none">
                  <ChevronDown size={14} />
                </div>
              </div>
            </div>

            {/* Connection Mode */}
            <div className="space-y-2">
              <label className="text-xs font-black text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                <Wifi size={14} className="text-amber-500 shrink-0" />
                <span>منفذ توصيل الطابعة الحرارية (سلكي / لاسلكي):</span>
              </label>

              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-2">
                {DIRECT_PORT_OPTIONS.map((mode) => {
                  const isSelected = thermalPort === mode.id;
                  const IconComp = mode.icon;
                  return (
                    <button
                      key={mode.id}
                      type="button"
                      onClick={() => {
                        playClick();
                        hapticImpactLight();
                        const connType =
                          mode.id === "web_bluetooth"
                            ? "bluetooth"
                            : mode.id === "web_serial" || mode.id === "web_usb"
                            ? "usb"
                            : mode.id === "network_ip"
                            ? "wifi"
                            : "system";
                        try {
                          localStorage.setItem("andrew_direct_port_type", mode.id);
                          localStorage.setItem("andrew_printer_connection_type", connType);
                        } catch {}
                        applyPrintPatch({
                          thermalConnectionMode: mode.id,
                          directPortType: mode.id as any,
                          printerConnectionType: connType as any,
                        });
                      }}
                      className={`p-2.5 rounded-2xl border text-center transition-all flex flex-col items-center justify-between gap-1 min-h-[58px] ${
                        isSelected
                          ? "bg-amber-50 dark:bg-amber-950/40 border-amber-500 text-amber-800 dark:text-amber-300 font-black shadow-xs ring-2 ring-amber-400/20"
                          : "bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:border-slate-300"
                      }`}
                    >
                      <IconComp
                        size={16}
                        className={isSelected ? "text-amber-600 dark:text-amber-400" : "text-slate-400"}
                      />
                      <div>
                        <div className="text-[11px] font-bold leading-tight">{mode.name}</div>
                        <div className="text-[8px] text-slate-400 mt-0.5">{mode.sub}</div>
                      </div>
                    </button>
                  );
                })}
              </div>

              {thermalPort === "web_bluetooth" && renderBluetoothRolePanel("thermal")}
              {(thermalPort === "web_usb" || thermalPort === "web_serial") &&
                renderWiredUsbSerialPanel("thermal", thermalPort)}
              {thermalPort === "network_ip" && renderNetworkRolePanel("thermal")}
              {thermalPort === "rawbt" && (
                <div className="p-3 bg-amber-50/70 dark:bg-slate-900 rounded-2xl border border-amber-200/80 dark:border-slate-800 flex items-center gap-2.5 animate-slide-down">
                  <Smartphone size={16} className="text-amber-600 dark:text-amber-400 shrink-0" />
                  <p className="text-[11px] text-slate-600 dark:text-slate-300 font-medium">
                    يرسل وضع RawBT الفواتير مباشرة عبر تطبيق RawBT على أندرويد بالاعتماد على خوارزميات الصور واقتصاص الورق بالأسفل.
                  </p>
                </div>
              )}
            </div>

            {/* Thermal Protocol & Hardware Triggers */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-slate-100 dark:border-slate-700">
              <div className="space-y-2">
                <label className="text-xs font-black text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                  <Cpu size={14} className="text-amber-500 shrink-0" />
                  <span>بروتوكول طابعة الفواتير:</span>
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {[
                    { id: "escpos", name: "ESC/POS", desc: "أغلب الطابعات الحرارية" },
                    { id: "star", name: "Star Line", desc: "طابعات Star Micronics" },
                    { id: "cpcl", name: "CPCL", desc: "طابعات متنقلة" },
                  ].map((drv) => (
                    <button
                      key={drv.id}
                      type="button"
                      onClick={() => {
                        playClick();
                        hapticImpactLight();
                        applyPrintPatch({
                          thermalDriverType: drv.id as "escpos" | "star" | "cpcl",
                          printerDriverType: drv.id as "escpos" | "star" | "cpcl",
                        });
                      }}
                      className={`p-2 rounded-xl border text-right transition ${
                        thermalDriver === drv.id
                          ? "bg-amber-500/10 border-amber-500 text-amber-700 dark:text-amber-400 font-black"
                          : "bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 font-bold"
                      }`}
                    >
                      <div className="text-xs font-black">{drv.name}</div>
                      <div className="text-[9px] text-slate-400">{drv.desc}</div>
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                <label className="text-xs font-black text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                  <Globe size={14} className="text-amber-500 shrink-0" />
                  <span>محرك المعالجة للطباعة (Render Engine):</span>
                </label>
                <div className="grid grid-cols-1 gap-2">
                  {[
                    {
                      id: "image",
                      name: "صورة عالية الدقة (موصى به للعربية والباركود)",
                      desc: "يمنع تقطع الحروف العربية أو تشوه أشرطة الباركود",
                    },
                    {
                      id: "vector",
                      name: "نصوص متجهة مباشرة (Vector HTML)",
                      desc: "أسرع في حوار الطباعة المباشر عبر النظام",
                    },
                  ].map((eng) => {
                    const selected = (formData.webPrintEngine || "image") === eng.id;
                    return (
                      <button
                        key={eng.id}
                        type="button"
                        onClick={() => {
                          playClick();
                          hapticImpactLight();
                          applyPrintPatch({ webPrintEngine: eng.id as any });
                        }}
                        className={`p-2 rounded-xl border text-right transition ${
                          selected
                            ? "bg-amber-500/10 border-amber-500 text-amber-700 dark:text-amber-400 font-black"
                            : "bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 font-bold"
                        }`}
                      >
                        <div className="text-xs font-black">{eng.name}</div>
                        <div className="text-[9px] text-slate-400">{eng.desc}</div>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Thermal Auto-Cut, Cash Drawer & Bottom Feed */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-2 border-t border-slate-100 dark:border-slate-700">
              <label className="flex items-center gap-2.5 p-3 bg-slate-50 dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={formData.autoCutPaper !== false}
                  onChange={(e) => {
                    playClick();
                    applyPrintPatch({ autoCutPaper: e.target.checked });
                  }}
                  className="w-4 h-4 text-amber-500 rounded border-slate-300 focus:ring-amber-400 shrink-0"
                />
                <div>
                  <div className="text-xs font-bold text-slate-800 dark:text-slate-200">القص التلقائي للورق</div>
                  <div className="text-[9.5px] text-slate-400">إرسال أمر Auto-Cut بعد الفاتورة</div>
                </div>
              </label>

              <label className="flex items-center gap-2.5 p-3 bg-slate-50 dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={formData.openCashDrawer !== false}
                  onChange={(e) => {
                    playClick();
                    applyPrintPatch({ openCashDrawer: e.target.checked });
                  }}
                  className="w-4 h-4 text-amber-500 rounded border-slate-300 focus:ring-amber-400 shrink-0"
                />
                <div>
                  <div className="text-xs font-bold text-slate-800 dark:text-slate-200">فتح درج النقدية (DK)</div>
                  <div className="text-[9.5px] text-slate-400">نبضة RJ11 تلقائية مع الفواتير</div>
                </div>
              </label>

              <div className="p-3 bg-slate-50 dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-1.5">
                <div className="flex items-center justify-between text-xs font-bold text-slate-800 dark:text-slate-200">
                  <span>تغذية الورق السفلية (Feed):</span>
                  <span className="font-mono text-amber-600 dark:text-amber-400 tabular-nums">
                    {typeof formData.escposFeedMargin === "number" ? formData.escposFeedMargin : 3} مم
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={15}
                  step={1}
                  value={typeof formData.escposFeedMargin === "number" ? formData.escposFeedMargin : 3}
                  onChange={(e) => applyPrintPatch({ escposFeedMargin: Number(e.target.value) })}
                  className="w-full accent-amber-500 cursor-pointer"
                />
              </div>
            </div>
          </div>
        )}

        {/* =============================================================== */}
        {/* ROLE 2: BARCODE & LABEL PRINTERS                                */}
        {/* =============================================================== */}
        {activePrinterRole === "barcode" && (
          <div className="space-y-4 pt-1 animate-fade-in">
            {/* Barcode Connection Mode Selector */}
            <div className="space-y-2">
              <label className="text-xs font-black text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                <BarcodeIcon size={14} className="text-amber-500 shrink-0" />
                <span>اتصال ومنفذ طابعة الباركود والملصقات (سلكي / لاسلكي):</span>
              </label>

              <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-7 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    playClick();
                    applyPrintPatch({ barcodeConnectionMode: "inherit" });
                  }}
                  className={`p-2.5 rounded-2xl border text-center transition-all flex flex-col items-center justify-between gap-1 min-h-[58px] ${
                    barcodeMode === "inherit"
                      ? "bg-amber-50 dark:bg-amber-950/40 border-amber-500 text-amber-800 dark:text-amber-300 font-black shadow-xs ring-2 ring-amber-400/20"
                      : "bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:border-slate-300"
                  }`}
                >
                  <Printer size={16} className={barcodeMode === "inherit" ? "text-amber-600" : "text-slate-400"} />
                  <div>
                    <div className="text-[11px] font-bold leading-tight">نفس الحرارية</div>
                    <div className="text-[8px] text-slate-400 mt-0.5">موحد</div>
                  </div>
                </button>

                {DIRECT_PORT_OPTIONS.map((mode) => {
                  const isSelected = barcodeMode === mode.id;
                  const IconComp = mode.icon;
                  return (
                    <button
                      key={mode.id}
                      type="button"
                      onClick={() => {
                        playClick();
                        hapticImpactLight();
                        applyPrintPatch({ barcodeConnectionMode: mode.id });
                      }}
                      className={`p-2.5 rounded-2xl border text-center transition-all flex flex-col items-center justify-between gap-1 min-h-[58px] ${
                        isSelected
                          ? "bg-amber-50 dark:bg-amber-950/40 border-amber-500 text-amber-800 dark:text-amber-300 font-black shadow-xs ring-2 ring-amber-400/20"
                          : "bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:border-slate-300"
                      }`}
                    >
                      <IconComp
                        size={16}
                        className={isSelected ? "text-amber-600 dark:text-amber-400" : "text-slate-400"}
                      />
                      <div>
                        <div className="text-[11px] font-bold leading-tight">{mode.name}</div>
                        <div className="text-[8px] text-slate-400 mt-0.5">{mode.sub}</div>
                      </div>
                    </button>
                  );
                })}
              </div>

              {barcodeMode !== "inherit" && (
                <div className="p-3.5 bg-slate-50 dark:bg-slate-900/70 rounded-2xl border border-slate-200/80 dark:border-slate-800 space-y-2">
                  <label className="text-xs font-black text-slate-700 dark:text-slate-300">
                    اختيار طابعة الباركود المستقلة:
                  </label>
                  <div className="relative">
                    <select
                      value={barcodePrinterValue}
                      onChange={(e) => applyPrintPatch({ barcodePrinterName: e.target.value })}
                      className="w-full p-2.5 bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 font-bold text-xs focus:border-amber-500 outline-none text-slate-900 dark:text-white appearance-none pl-9 pr-3"
                    >
                      <option value="">-- طابعة النظام الافتراضية --</option>
                      {systemPrinters.map((p, idx) => (
                        <option key={idx} value={p.name}>
                          {p.displayName || p.name}
                        </option>
                      ))}
                      {barcodeMac &&
                        !systemPrinters.some((p) => p.name === barcodeMac) && (
                          <option value={barcodeMac}>بلوتوث: {barcodeMac}</option>
                        )}
                    </select>
                    <div className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none">
                      <ChevronDown size={14} />
                    </div>
                  </div>
                </div>
              )}

              {barcodeMode === "inherit" && (
                <div className="p-3 bg-slate-50 dark:bg-slate-900/70 rounded-2xl border border-slate-200/80 dark:border-slate-800 text-[11px] font-bold text-slate-600 dark:text-slate-300 flex flex-wrap items-center justify-between gap-2">
                  <span>
                    يتبع منفذ الطابعة الحرارية الحالي:{" "}
                    <span className="text-amber-700 dark:text-amber-400 font-black">
                      {DIRECT_PORT_OPTIONS.find((o) => o.id === effectiveBarcodePort)?.name || effectiveBarcodePort}
                    </span>
                    {(barcodePrinterValue || getRememberedBluetoothPrinterName()) && (
                      <span> ({barcodePrinterValue || getRememberedBluetoothPrinterName()})</span>
                    )}
                  </span>
                </div>
              )}

              {effectiveBarcodePort === "web_bluetooth" &&
                barcodeMode !== "inherit" &&
                renderBluetoothRolePanel("barcode")}
              {(effectiveBarcodePort === "web_usb" || effectiveBarcodePort === "web_serial") &&
                barcodeMode !== "inherit" &&
                renderWiredUsbSerialPanel("barcode", effectiveBarcodePort)}
              {effectiveBarcodePort === "network_ip" &&
                barcodeMode !== "inherit" &&
                renderNetworkRolePanel("barcode")}
            </div>

            {/* Barcode Protocol (ESC/POS Raster / TSPL / CPCL) */}
            <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-700">
              <label className="text-xs font-black text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                <Cpu size={14} className="text-amber-500 shrink-0" />
                <span>بروتوكول طابعة الملصقات (Label Protocol):</span>
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                {[
                  {
                    id: "escpos",
                    name: "ESC/POS Raster (الموصى به)",
                    desc: "لطابعات البلوتوث المحمولة وطابعات الفواتير 58/80 مم (يمنع طباعة الرموز)",
                  },
                  {
                    id: "tspl",
                    name: "TSPL / TSPL2 (Xprinter / TSC)",
                    desc: "لطابعات الملصقات المخصصة مثل XP-365 وTSC فقط",
                  },
                  {
                    id: "cpcl",
                    name: "CPCL Mobile",
                    desc: "لطابعات الملصقات المحمولة المتوافقة مع لغة CPCL",
                  },
                ].map((drv) => (
                  <button
                    key={drv.id}
                    type="button"
                    onClick={() => {
                      playClick();
                      applyPrintPatch({ barcodeDriverType: drv.id as any });
                    }}
                    className={`p-2.5 rounded-2xl border text-right transition ${
                      barcodeDriver === drv.id
                        ? "bg-amber-500/10 border-amber-500 text-amber-700 dark:text-amber-400 font-black"
                        : "bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 font-bold"
                    }`}
                  >
                    <div className="text-xs font-black">{drv.name}</div>
                    <div className="text-[9px] text-slate-400 mt-0.5">{drv.desc}</div>
                  </button>
                ))}
              </div>

              {(barcodeDriver === "tspl" || barcodeDriver === "cpcl") && (() => {
                const activeName =
                  barcodePrinterValue || barcodeMac || getRememberedBluetoothPrinterName();
                const looksEscPos = isKnownEscPosReceiptPrinterName(activeName);
                return (
                  <div
                    className={`p-3 rounded-2xl border text-[11px] font-bold flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 ${
                      looksEscPos
                        ? "bg-rose-50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200"
                        : "bg-amber-50 dark:bg-amber-950/30 border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200"
                    }`}
                  >
                    <div className="flex items-start gap-2">
                      <AlertTriangle size={15} className="shrink-0 mt-0.5" />
                      <span>
                        {looksEscPos
                          ? `الطابعة المقترنة (${activeName}) تعمل بنظام ESC/POS؛ إرسال ${barcodeDriver.toUpperCase()} قد يطبع رموزاً مثل SIZE / BITMAP. استخدم ESC/POS Raster.`
                          : "تنبيه: إذا طبعت الطابعة نصوصاً ورموزاً غريبة مثل SIZE / DENSITY / BITMAP بدلاً من الباركود، فطابعتك تعمل ببروتوكول ESC/POS."}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        playClick();
                        hapticImpactLight();
                        applyPrintPatch({ barcodeDriverType: "escpos" });
                      }}
                      className="px-3 py-1.5 bg-amber-500 hover:bg-amber-600 text-white rounded-xl text-[11px] font-black transition shrink-0 self-end sm:self-center whitespace-nowrap"
                    >
                      تبديل إلى ESC/POS Raster
                    </button>
                  </div>
                );
              })()}
            </div>

            {/* Speed, Density, Gap & Separate Labels */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-2 border-t border-slate-100 dark:border-slate-700">
              <div className="p-3 bg-slate-50 dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-1.5">
                <div className="flex items-center justify-between text-xs font-bold text-slate-800 dark:text-slate-200">
                  <span>سرعة الطباعة (Speed):</span>
                  <span className="font-mono text-amber-600 dark:text-amber-400 tabular-nums">
                    {formData.printerPrintSpeed ?? 4}
                  </span>
                </div>
                <input
                  type="range"
                  min={1}
                  max={8}
                  step={1}
                  value={formData.printerPrintSpeed ?? 4}
                  onChange={(e) => applyPrintPatch({ printerPrintSpeed: Number(e.target.value) })}
                  className="w-full accent-amber-500 cursor-pointer"
                />
                <div className="text-[9.5px] text-slate-400">تقليل السرعة يزيد حدة الخطوط بالباركود</div>
              </div>

              <div className="p-3 bg-slate-50 dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-1.5">
                <div className="flex items-center justify-between text-xs font-bold text-slate-800 dark:text-slate-200">
                  <span>درجة سواد الحرارة (Density):</span>
                  <span className="font-mono text-amber-600 dark:text-amber-400 tabular-nums">
                    {formData.printerDensity ?? 10} / 15
                  </span>
                </div>
                <input
                  type="range"
                  min={1}
                  max={15}
                  step={1}
                  value={formData.printerDensity ?? 10}
                  onChange={(e) => applyPrintPatch({ printerDensity: Number(e.target.value) })}
                  className="w-full accent-amber-500 cursor-pointer"
                />
                <div className="text-[9.5px] text-slate-400">درجة مثالية 9–12 لقراءة سريعة بالعدسة</div>
              </div>

              <div className="p-3 bg-slate-50 dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-1.5">
                <div className="flex items-center justify-between text-xs font-bold text-slate-800 dark:text-slate-200">
                  <span>فجوة الملصق (Label Gap):</span>
                  <span className="font-mono text-amber-600 dark:text-amber-400 tabular-nums">
                    {typeof formData.tsplBarcodeGap === "number" ? formData.tsplBarcodeGap : 2} مم
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={10}
                  step={0.5}
                  value={typeof formData.tsplBarcodeGap === "number" ? formData.tsplBarcodeGap : 2}
                  onChange={(e) => applyPrintPatch({ tsplBarcodeGap: Number(e.target.value) })}
                  className="w-full accent-amber-500 cursor-pointer"
                />
                <div className="text-[9.5px] text-slate-400">المسافة بين كل ستيكر مقصوص</div>
              </div>

              <label className="flex items-center gap-2.5 p-3 bg-slate-50 dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={formData.barcodeSeparateLabels !== false}
                  onChange={(e) => {
                    playClick();
                    try {
                      localStorage.setItem(
                        "andrew_barcode_separate_labels",
                        e.target.checked ? "true" : "false"
                      );
                    } catch {}
                    applyPrintPatch({ barcodeSeparateLabels: e.target.checked });
                  }}
                  className="w-4 h-4 text-amber-500 rounded border-slate-300 focus:ring-amber-400 shrink-0"
                />
                <div>
                  <div className="text-xs font-bold text-slate-800 dark:text-slate-200">فصل كل ملصق بصفحة/أمر</div>
                  <div className="text-[9.5px] text-slate-400">يمرر كل ستيكر بدقة على حساس الفجوة</div>
                </div>
              </label>
            </div>
          </div>
        )}

        {/* =============================================================== */}
        {/* ROLE 3: DOCUMENT PRINTERS (A4 / A5)                             */}
        {/* =============================================================== */}
        {activePrinterRole === "document" && (
          <div className="space-y-4 pt-1 animate-fade-in">
            <div className="space-y-2">
              <label className="text-xs font-black text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                <FileText size={14} className="text-amber-500 shrink-0" />
                <span>طريقة توصيل طابعة المستندات والتقارير (A4 / A5):</span>
              </label>
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                {[
                  { id: "system", name: "طابعة النظام", sub: "Windows / macOS", icon: Monitor },
                  { id: "usb_local", name: "سلكية USB", sub: "طابعة ليزر/إنك جيت", icon: Usb },
                  { id: "wireless_ipp", name: "لاسلكية Wi-Fi", sub: "AirPrint / Mopria / IPP", icon: Wifi },
                  { id: "network_ip", name: "شبكة محلية LAN", sub: "طابعة مكتب مشتركة", icon: Globe },
                  { id: "pdf", name: "حفظ كـ PDF", sub: "تصدير مستند رقمي", icon: FileText },
                ].map((mode) => {
                  const isSelected = docMode === mode.id;
                  const IconComp = mode.icon;
                  return (
                    <button
                      key={mode.id}
                      type="button"
                      onClick={() => {
                        playClick();
                        hapticImpactLight();
                        applyPrintPatch({ documentConnectionMode: mode.id as any });
                      }}
                      className={`p-2.5 rounded-2xl border text-center transition-all flex flex-col items-center justify-between gap-1 min-h-[58px] ${
                        isSelected
                          ? "bg-amber-50 dark:bg-amber-950/40 border-amber-500 text-amber-800 dark:text-amber-300 font-black shadow-xs ring-2 ring-amber-400/20"
                          : "bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:border-slate-300"
                      }`}
                    >
                      <IconComp
                        size={16}
                        className={isSelected ? "text-amber-600 dark:text-amber-400" : "text-slate-400"}
                      />
                      <div>
                        <div className="text-[11px] font-bold leading-tight">{mode.name}</div>
                        <div className="text-[8px] text-slate-400 mt-0.5">{mode.sub}</div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {docMode !== "pdf" && (
              <div className="p-3.5 bg-slate-50 dark:bg-slate-900/70 rounded-2xl border border-slate-200/80 dark:border-slate-800 space-y-2">
                <label className="text-xs font-black text-slate-700 dark:text-slate-300">
                  طابعة المستندات والتقارير المعتمدة (A4 / A5):
                </label>
                <div className="relative">
                  <select
                    value={docPrinterValue}
                    onChange={(e) => applyPrintPatch({ documentPrinterName: e.target.value })}
                    className="w-full p-2.5 bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 font-bold text-xs focus:border-amber-500 outline-none text-slate-900 dark:text-white appearance-none pl-9 pr-3"
                  >
                    <option value="">-- طابعة المستندات الافتراضية بالنظام --</option>
                    {systemPrinters.map((p, idx) => (
                      <option key={idx} value={p.name}>
                        {p.displayName || p.name}
                      </option>
                    ))}
                  </select>
                  <div className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none">
                    <ChevronDown size={14} />
                  </div>
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-2 border-t border-slate-100 dark:border-slate-700">
              <div>
                <label className="text-[11px] font-black text-slate-700 dark:text-slate-300 block mb-1">
                  اتجاه الورق (Orientation):
                </label>
                <select
                  value={docOrientation}
                  onChange={(e) => applyPrintPatch({ documentOrientation: e.target.value as any })}
                  className="w-full p-2.5 bg-slate-50 dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700 font-bold text-xs text-slate-900 dark:text-white outline-none focus:border-amber-500"
                >
                  <option value="portrait">طولي (Portrait)</option>
                  <option value="landscape">عرضي (Landscape)</option>
                </select>
              </div>

              <div>
                <label className="text-[11px] font-black text-slate-700 dark:text-slate-300 block mb-1">
                  نمط الألوان (Color Mode):
                </label>
                <select
                  value={docColorMode}
                  onChange={(e) => applyPrintPatch({ documentColorMode: e.target.value as any })}
                  className="w-full p-2.5 bg-slate-50 dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700 font-bold text-xs text-slate-900 dark:text-white outline-none focus:border-amber-500"
                >
                  <option value="color">ألوان كاملة (Color)</option>
                  <option value="grayscale">أبيض وأسود (Grayscale)</option>
                </select>
              </div>

              <div>
                <label className="text-[11px] font-black text-slate-700 dark:text-slate-300 block mb-1">
                  الطباعة على الوجهين (Duplex):
                </label>
                <select
                  value={docDuplex}
                  onChange={(e) => applyPrintPatch({ documentDuplexMode: e.target.value as any })}
                  className="w-full p-2.5 bg-slate-50 dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700 font-bold text-xs text-slate-900 dark:text-white outline-none focus:border-amber-500"
                >
                  <option value="simplex">وجه واحد (Simplex)</option>
                  <option value="long_edge">وجهين - الحافة الطويلة</option>
                  <option value="short_edge">وجهين - الحافة القصيرة</option>
                </select>
              </div>

              <div>
                <label className="text-[11px] font-black text-slate-700 dark:text-slate-300 block mb-1">
                  عدد النسخ الافتراضي (Copies):
                </label>
                <input
                  type="number"
                  min={1}
                  max={20}
                  value={docCopies}
                  onChange={(e) =>
                    applyPrintPatch({
                      documentCopiesCount: Math.max(1, Math.min(20, Number(e.target.value) || 1)),
                    })
                  }
                  className="w-full p-2.5 bg-slate-50 dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700 font-mono font-bold text-xs text-slate-900 dark:text-white outline-none focus:border-amber-500 tabular-nums"
                />
              </div>
            </div>

            <label className="flex items-center gap-2.5 p-3 bg-slate-50 dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={Boolean(formData.enableSilentPrint || formData.windowsSilentPrint)}
                onChange={(e) => {
                  playClick();
                  applyPrintPatch({
                    enableSilentPrint: e.target.checked,
                    windowsSilentPrint: e.target.checked,
                  });
                }}
                className="w-4 h-4 text-amber-500 rounded border-slate-300 focus:ring-amber-400 shrink-0"
              />
              <div>
                <div className="text-xs font-bold text-slate-800 dark:text-slate-200">
                  تفعيل الطباعة الصامتة المباشرة على ويندوز (Silent Print)
                </div>
                <div className="text-[9.5px] text-slate-400">
                  يرسل الفواتير والتقارير مباشرة للطابعة المحددة دون إظهار نافذة حوار نظام ويندوز
                </div>
              </div>
            </label>
          </div>
        )}
      </div>

      {/* ========================================================================= */}
      {/* CARD 2: معالجة الصور واقتصاص الورق للطباعة الحرارية و RawBT              */}
      {/* ========================================================================= */}
      <div className="bg-white dark:bg-slate-800 p-3.5 sm:p-5 rounded-3xl border border-slate-200 dark:border-slate-700 shadow-xs space-y-4">
        <div className="flex items-center gap-2.5 pb-3 border-b border-slate-100 dark:border-slate-700">
          <div className="w-9 h-9 rounded-xl bg-amber-500/10 dark:bg-amber-500/20 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
            <Scissors size={18} />
          </div>
          <div>
            <h4 className="font-black text-slate-800 dark:text-white text-xs sm:text-sm">
              2. معالجة الصور واقتصاص الورق للطباعة الحرارية
            </h4>
            <p className="text-[11px] text-slate-400 font-medium">
              خوارزمية تحويل الصور والباركود إلى نقطي وأوامر القص وتوفير رول الورق
            </p>
          </div>
        </div>

        <div className="p-3.5 bg-slate-50 dark:bg-slate-900/70 rounded-2xl border border-slate-200/80 dark:border-slate-800 space-y-3">
          <label className="text-xs font-black text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
            <SlidersHorizontal size={14} className="text-amber-500 shrink-0" />
            <span>خوارزمية تحويل الصور والرسومات (Dithering Algorithm):</span>
          </label>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {DITHERING_ALGORITHMS.map((alg) => (
              <button
                key={alg.id}
                type="button"
                onClick={() => {
                  playClick();
                  hapticImpactLight();
                  applyPrintPatch({ rawbtImageDithering: alg.id as any });
                }}
                className={`p-2.5 rounded-2xl border text-right transition active:scale-95 ${
                  (formData.rawbtImageDithering || "best_contrast") === alg.id
                    ? "bg-amber-500/10 border-amber-500 text-amber-700 dark:text-amber-400 font-black shadow-2xs"
                    : "bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 font-bold"
                }`}
              >
                <div className="text-xs font-black">{alg.name}</div>
                <div className="text-[8.5px] text-slate-400 mt-0.5">{alg.desc}</div>
              </button>
            ))}
          </div>

          <div className="pt-2 border-t border-slate-200/60 dark:border-slate-700/60 grid grid-cols-1 sm:grid-cols-3 gap-2">
            {[
              { id: "gs_v_0", name: "GS v 0 (أمر سريع)", desc: "الأفضل للطابعات الحديثة ESC/POS" },
              { id: "esc_asterisk", name: "ESC * 33 (كلاسيكي)", desc: "للطابعات المتوافقة مع Epson" },
              { id: "bit_image", name: "Bit Image (نقاط مباشر)", desc: "تحويل مباشر لشبكة النقاط" },
            ].map((mode) => (
              <button
                key={mode.id}
                type="button"
                onClick={() => {
                  playClick();
                  applyPrintPatch({ rawbtGraphicsMode: mode.id as any });
                }}
                className={`p-2 rounded-xl border text-right text-[11px] font-bold transition ${
                  (formData.rawbtGraphicsMode || "gs_v_0") === mode.id
                    ? "bg-amber-500 text-white border-amber-500 shadow-2xs"
                    : "bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300"
                }`}
              >
                <div>{mode.name}</div>
                <div className="text-[8.5px] opacity-80 mt-0.5">{mode.desc}</div>
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5">
          {[
            {
              id: "rawbtNoAskOpenUrl",
              title: "الطباعة في RawBT بدون تأكيد",
              desc: "إرسال الأمر مباشرة بدون فتح نافذة تأكيد",
              checked: formData.rawbtNoAskOpenUrl !== false,
            },
            {
              id: "rawbtPrintTxtAsPrn",
              title: "طباعة TXT بصيغة .PRN",
              desc: "إرسال النصوص الخام مباشرة لمنفذ الطابعة",
              checked: formData.rawbtPrintTxtAsPrn === true,
            },
            {
              id: "rawbtPaperTrimHeaderFooter",
              title: "إزالة الرأس والتذييل الفارغ",
              desc: "اقتصاص المساحة البيضاء العلوية والسفلية",
              checked: formData.rawbtPaperTrimHeaderFooter !== false,
            },
            {
              id: "rawbtPaperTrimBetweenPages",
              title: "قص الورق بين الصفحات",
              desc: "أمر قص جزئي بين صفحات الفاتورة",
              checked: formData.rawbtPaperTrimBetweenPages !== false,
            },
            {
              id: "rawbtPaperCutOnFirstPageTop",
              title: "قص أعلى الصفحة الأولى",
              desc: "قص الرول قبل بدء الطباعة",
              checked: formData.rawbtPaperCutOnFirstPageTop === true,
            },
            {
              id: "rawbtPaperTrimOuterBorder",
              title: "قص الإطار الخارجي الفارغ",
              desc: "حذف الهوامش الجانبية الزائدة للرول",
              checked: formData.rawbtPaperTrimOuterBorder === true,
            },
            {
              id: "rawbtPaperCutOnPdf",
              title: "القص التلقائي مع PDF",
              desc: "تفعيل القص الآلي لمستندات PDF",
              checked: formData.rawbtPaperCutOnPdf !== false,
            },
          ].map((item) => (
            <label
              key={item.id}
              className="flex items-center gap-2.5 p-3 bg-slate-50 dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 cursor-pointer select-none"
            >
              <input
                type="checkbox"
                checked={item.checked}
                onChange={(e) => {
                  playClick();
                  applyPrintPatch({ [item.id]: e.target.checked } as Partial<AppSettings>);
                }}
                className="w-4 h-4 text-amber-500 rounded border-slate-300 focus:ring-amber-400 shrink-0"
              />
              <div>
                <div className="text-xs font-bold text-slate-800 dark:text-slate-200">
                  {item.title}
                </div>
                <div className="text-[9.5px] text-slate-400">{item.desc}</div>
              </div>
            </label>
          ))}
        </div>
      </div>

      {/* ========================================================================= */}
      {/* CARD 3: تخصيص الخطوط والقياسات ومظهر المستندات وأجهزة المسح الضوئي         */}
      {/* ========================================================================= */}
      <PrintDesignSettingsCard
        formData={formData}
        setFormData={setFormData}
        onLiveSettingsChange={onLiveSettingsChange}
      />

      {/* ========================================================================= */}
      {/* CARD 4: بيانات الترويسة والتذييل ورابط QR الفاتورة                         */}
      {/* ========================================================================= */}
      <div className="bg-white dark:bg-slate-800 p-3.5 sm:p-5 rounded-3xl border border-slate-200 dark:border-slate-700 shadow-xs space-y-4">
        <div className="flex items-center gap-2.5 pb-3 border-b border-slate-100 dark:border-slate-700">
          <div className="w-9 h-9 rounded-xl bg-amber-500/10 dark:bg-amber-500/20 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
            <QrCode size={18} />
          </div>
          <div>
            <h4 className="font-black text-slate-800 dark:text-white text-xs sm:text-sm">
              4. بيانات المحل وترويسة الفاتورة ورابط QR
            </h4>
            <p className="text-[11px] text-slate-400 font-medium">
              النصوص الثابتة المطبوعة في رأس وذيل الإيصالات ورابط المسح السريع أسفل الفاتورة
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="text-[10px] font-bold text-slate-500 uppercase mb-1 block">
              ترويسة الفاتورة (اسم المحل)
            </label>
            <input
              type="text"
              value={formData.printHeader || ""}
              onChange={(e) => applyPrintPatch({ printHeader: e.target.value })}
              className="w-full p-2.5 bg-slate-50 dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700 font-bold text-xs focus:border-amber-500 outline-none text-slate-900 dark:text-white"
              placeholder="اسم المحل"
            />
          </div>

          <div>
            <label className="text-[10px] font-bold text-slate-500 uppercase mb-1 block">
              ذيل الفاتورة (رسالة الشكر)
            </label>
            <input
              type="text"
              value={formData.printFooter || ""}
              onChange={(e) => applyPrintPatch({ printFooter: e.target.value })}
              className="w-full p-2.5 bg-slate-50 dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700 font-bold text-xs focus:border-amber-500 outline-none text-slate-900 dark:text-white"
              placeholder="شكراً لتعاملكم معنا"
            />
          </div>

          <div>
            <label className="text-[10px] font-bold text-slate-500 uppercase mb-1 block">
              رقم الهاتف المطبوع
            </label>
            <input
              type="text"
              value={formData.shopPhone || ""}
              onChange={(e) => applyPrintPatch({ shopPhone: e.target.value })}
              className="w-full p-2.5 bg-slate-50 dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700 font-bold text-xs focus:border-amber-500 outline-none text-slate-900 dark:text-white"
              placeholder="01xxxxxxxxx"
            />
          </div>

          <div>
            <label className="text-[10px] font-bold text-slate-500 uppercase mb-1 block">
              الرقم الضريبي (اختياري)
            </label>
            <input
              type="text"
              value={formData.taxNumber || ""}
              onChange={(e) => applyPrintPatch({ taxNumber: e.target.value })}
              className="w-full p-2.5 bg-slate-50 dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700 font-bold text-xs focus:border-amber-500 outline-none text-slate-900 dark:text-white"
              placeholder="اختياري"
            />
          </div>

          <div className="sm:col-span-2 p-3.5 bg-amber-50/70 dark:bg-slate-900/90 rounded-2xl border border-amber-200 dark:border-slate-700 space-y-1.5">
            <label className="text-xs font-black text-amber-900 dark:text-amber-300 flex items-center gap-1.5">
              <LinkIcon size={14} className="text-amber-600" />
              <span>رابط رمز QR أسفل الفاتورة الحرارية:</span>
            </label>
            <input
              type="text"
              value={formData.receiptQrLink ?? "https://maps.app.goo.gl/9yCx9W8xrk3FXAXX7"}
              onChange={(e) => applyPrintPatch({ receiptQrLink: e.target.value })}
              className="w-full p-2.5 bg-white dark:bg-slate-800 rounded-xl border border-amber-300 dark:border-slate-700 font-bold text-xs focus:border-amber-500 outline-none text-slate-900 dark:text-white"
              dir="ltr"
              placeholder="https://maps.app.goo.gl/..."
            />
          </div>
        </div>
      </div>

      {/* ========================================================================= */}
      {/* CARD 5: صلاحيات الطابعات والماسحات لجميع البيئات                          */}
      {/* ========================================================================= */}
      <div className="bg-white dark:bg-slate-800 p-3.5 sm:p-5 rounded-3xl border border-slate-200 dark:border-slate-700 shadow-xs space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100 dark:border-slate-700">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-amber-500/10 dark:bg-amber-500/20 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
              <ShieldCheck size={18} />
            </div>
            <div>
              <h4 className="font-black text-slate-800 dark:text-white text-xs sm:text-sm">
                5. صلاحيات الطابعات وأجهزة المسح لجميع البيئات
              </h4>
              <p className="text-[11px] text-slate-400 font-medium">
                {envSummary
                  ? `${envSummary.platform.name} · ${envSummary.grantedCount} من ${envSummary.applicableCount} صلاحية جاهزة`
                  : "فحص جاهزية أذونات USB وBluetooth وWi-Fi وSerial وHID والكاميرا"}
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={isRefreshingPerms}
            onClick={() => {
              playClick();
              void refreshEnvironmentPermissions();
            }}
            className="px-3 py-1.5 bg-slate-50 dark:bg-slate-900 hover:bg-amber-50 dark:hover:bg-slate-700 text-amber-700 dark:text-amber-300 border border-slate-200 dark:border-slate-700 rounded-xl text-[11px] font-bold flex items-center gap-1.5 transition active:scale-95 disabled:opacity-60 self-end sm:self-center whitespace-nowrap"
          >
            <RefreshCw size={12} className={isRefreshingPerms ? "animate-spin" : ""} />
            <span>تحديث حالة الصلاحيات</span>
          </button>
        </div>

        {envSummary && (!envSummary.isSecureContext || envSummary.inIframe) && (
          <div className="p-3 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 rounded-2xl text-[11px] font-bold text-amber-800 dark:text-amber-300 flex items-start gap-2">
            <AlertTriangle size={15} className="shrink-0 mt-0.5" />
            <span>
              {!envSummary.isSecureContext
                ? "الربط المباشر عبر WebUSB وWebSerial وWebBluetooth يتطلب تشغيل التطبيق على اتصال HTTPS آمن."
                : "بعض المتصفحات تقيّد نافذة اختيار USB/Serial/Bluetooth داخل الإطار المدمج؛ افتح التطبيق في تبويب مستقل للربط المباشر."}
            </span>
          </div>
        )}

        {envSummary?.platform.isIos && !envSummary.platform.isNative && (
          <div className="p-3 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl text-[11px] font-medium text-slate-600 dark:text-slate-300">
            على نظام iOS / iPadOS تعمل طابعات الشبكة وAirPrint وماسحات لوحة المفاتيح البلوتوث/USB والكاميرا مباشرة، بينما يتطلب ربط USB-Serial استخدام كمبيوتر أو أندرويد.
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
          {(envSummary?.entries || []).map((entry) => {
            const isGranted = entry.status === "granted";
            const isUnsupported = entry.status === "unsupported";
            const isDenied = entry.status === "denied";
            const isBusy = busyPermId === entry.id;

            return (
              <div
                key={entry.id}
                className="p-3 bg-slate-50 dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2.5"
              >
                <div className="min-w-0">
                  <div className="text-xs font-bold text-slate-800 dark:text-slate-200 truncate">
                    {entry.label}
                  </div>
                  <div
                    className={`text-[10.5px] font-bold mt-0.5 flex items-center gap-1 ${
                      isGranted
                        ? "text-emerald-600 dark:text-emerald-400"
                        : isDenied
                          ? "text-rose-600 dark:text-rose-400"
                          : isUnsupported
                            ? "text-slate-400"
                            : "text-amber-600 dark:text-amber-400"
                    }`}
                  >
                    {isGranted && <CheckCircle2 size={12} />}
                    <span>
                      {isGranted
                        ? "مفعّل وجاهز"
                        : isDenied
                          ? "مرفوض من إعدادات النظام"
                          : isUnsupported
                            ? "غير متاح على هذه البيئة"
                            : "جاهز للتفعيل عند الطلب"}
                    </span>
                  </div>
                </div>

                {!isUnsupported && (
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={async () => {
                      playClick();
                      setBusyPermId(entry.id);
                      try {
                        await requestPermission(entry.id);
                        await refreshEnvironmentPermissions();
                      } finally {
                        setBusyPermId(null);
                      }
                    }}
                    className={`px-3 py-1.5 rounded-xl text-[11px] font-bold transition shrink-0 whitespace-nowrap ${
                      isGranted
                        ? "bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 hover:bg-slate-100"
                        : "bg-amber-500 hover:bg-amber-600 text-white shadow-2xs active:scale-95"
                    } disabled:opacity-60`}
                  >
                    {isBusy ? "جاري التفعيل..." : isGranted ? "إعادة فحص" : "تفعيل الصلاحية"}
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Full Screen Interactive Print Preview Modal */}
      {isPreviewOpen && (
        <PrintPreviewModal
          isOpen={isPreviewOpen}
          onClose={() => setIsPreviewOpen(false)}
          title={previewTitle}
          htmlContent={previewContent}
          category={previewCategory}
          windowContext={previewCategory === "barcode" ? "settings_test_barcode" : "settings_test_thermal"}
          defaultFormat={previewPaperSize}
          onConfirmPrint={() => {
            setIsPreviewOpen(false);
          }}
        />
      )}
    </div>
  );
};

export default PrintingAndScanningSettings;
