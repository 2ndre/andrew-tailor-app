import React, { useEffect, useRef, useState, ReactNode } from "react";
import { createPortal } from "react-dom";
import {
  X,
  Printer,
  ZoomIn,
  ZoomOut,
  FileText,
  ScrollText,
  Sticker,
  Share2,
  Bluetooth,
  Download,
  Settings2,
  Check,
  Loader2,
  RotateCw,
  Maximize,
  SlidersHorizontal,
  Scissors,
} from "lucide-react";
import { Capacitor } from "@capacitor/core";
import {
  printDocument,
  getPrinters,
  showPrintErrorDialog,
  trimCanvasVerticalWhitespace,
  renderBarcodeCardsIndividually,
  compositeStackedLabelImages,
} from "../services/printService";
import { hydrateSavedBluetoothPrinterFromNative } from "../services/directPrinterService";
import { generatePrintBlackLogoDataUrl } from "../services/logoMaskService";
import { useBackButton } from "../hooks/useBackButton";
import { Filesystem, Directory } from "@capacitor/filesystem";
import { Share } from "@capacitor/share";
import html2canvas from "html2canvas";
import { useAppStore } from "../store/useAppStore";
import {
  getPaperAdaptiveStyles,
  resolvePrintWindowContext,
  getWindowPrintConfig,
  saveWindowPrintConfig,
  savePaperSize,
  resolveLabelDimensions,
  fitBarcodeCardsInDocument,
  WindowPrintConfig,
  PaperSize,
} from "../services/printPaperSizeService";
import {
  getBarcodeDynamicCss,
  wrapBarcodeWordSpacingInDocument,
} from "../services/printStylesHelper";
import {
  applyDigitShapingToDocument,
  getActiveDigitStyle,
} from "../services/digitShapingService";

export type { PaperSize };

const PAPER_CONFIG: Record<
  string,
  {
    name: string;
    width: string;
    height: string;
    isRoll?: boolean;
    icon: any;
    isLabel?: boolean;
  }
> = {
  A4: { name: "A4 (تقرير)", width: "210mm", height: "297mm", icon: FileText },
  A5: { name: "A5 (فاتورة)", width: "148mm", height: "210mm", icon: FileText },
  "80mm": {
    name: "80mm (إيصال حراري)",
    width: "78mm",
    height: "auto",
    isRoll: true,
    icon: ScrollText,
  },
  "58mm": {
    name: "58mm (إيصال صغير)",
    width: "56mm",
    height: "auto",
    isRoll: true,
    icon: ScrollText,
  },
  "50x30": {
    name: "50x30mm (ملصق)",
    width: "50mm",
    height: "30mm",
    isLabel: true,
    icon: Sticker,
  },
  "40x25": {
    name: "40x25mm (ملصق)",
    width: "40mm",
    height: "25mm",
    isLabel: true,
    icon: Sticker,
  },
  "38x25": {
    name: "38x25mm (ملصق)",
    width: "38mm",
    height: "25mm",
    isLabel: true,
    icon: Sticker,
  },
  roll_50: {
    name: "رول باركود (متصل)",
    width: "50mm",
    height: "auto",
    isRoll: true,
    isLabel: true,
    icon: ScrollText,
  },
  custom: {
    name: "مقاس مخصص...",
    width: "0",
    height: "0",
    isLabel: true,
    icon: Settings2,
  },
};

const compileAllParentStyles = (): string => {
  let cssText = "";
  try {
    // 1. Copy text of existing <style> tags (such as Google fonts, custom inline styles, tailwind injected styles)
    Array.from(document.querySelectorAll("style")).forEach((el) => {
      if (el.id === "dynamic-print-settings" || el.id === "compiled-parent-styles" || el.id === "parent-compiled-css") return;
      cssText += el.textContent + "\n";
    });
  } catch (err) {
    console.warn("Error reading style elements:", err);
  }

  // 2. Read compiled CSS rules from document.styleSheets (captures Tailwind, built classes, etc.)
  try {
    for (let i = 0; i < document.styleSheets.length; i++) {
      const sheet = document.styleSheets[i];
      try {
        const rules = sheet.cssRules || sheet.rules;
        if (rules) {
          for (let j = 0; j < rules.length; j++) {
            cssText += rules[j].cssText + "\n";
          }
        }
      } catch (err) {
        // Ignored cross-origin security restriction
      }
    }
  } catch (err) {
    console.warn("Error reading document styleSheets rules:", err);
  }
  return cssText;
};

interface PrintPreviewModalProps {
  isOpen: boolean;
  onClose: () => void;
  htmlContent: string;
  title: string;
  defaultFormat?: PaperSize;
  onConfirmPrint?: (content: string, paperSize?: PaperSize) => void;
  customActions?: ReactNode;
  category?: "barcode" | "thermal" | "document" | "a4a5";
  windowContext?: string;
}

const PrintPreviewModal: React.FC<PrintPreviewModalProps> = ({
  isOpen,
  onClose,
  htmlContent,
  title,
  defaultFormat,
  onConfirmPrint,
  customActions,
  category,
  windowContext,
}) => {
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(1);
  const [rotation, setRotation] = useState(0);
  const initialResolved = resolvePrintWindowContext(
    windowContext,
    title,
    htmlContent,
    defaultFormat
  );
  const initialWinConfig = getWindowPrintConfig(
    initialResolved.contextKey,
    initialResolved.category,
    defaultFormat
  );

  const [paperSize, setPaperSize] = useState<string>(initialWinConfig.paperSize);
  const [saveSuccessToast, setSaveSuccessToast] = useState<string | null>(null);

  // Per-window margin & auto-cut controls
  const [marginTopMm, setMarginTopMm] = useState<number>(initialWinConfig.marginTopMm);
  const [marginBottomMm, setMarginBottomMm] = useState<number>(initialWinConfig.marginBottomMm);
  const [autoCut, setAutoCut] = useState<boolean>(initialWinConfig.autoCut);
  const [showMarginControls, setShowMarginControls] = useState<boolean>(false);
  const appSettings = useAppStore((state) => state.settings);
  const [separateLabels, setSeparateLabels] = useState<boolean>(() => {
    const saved = localStorage.getItem("andrew_barcode_separate_labels");
    if (saved !== null) return saved === "true";
    return appSettings?.barcodeSeparateLabels !== false;
  });
  const handleSeparateLabelsToggle = (enabled: boolean) => {
    setSeparateLabels(enabled);
    try {
      localStorage.setItem("andrew_barcode_separate_labels", String(enabled));
    } catch {}
    const store = useAppStore.getState();
    if (store.updateSettings && store.settings) {
      store.updateSettings({ ...store.settings, barcodeSeparateLabels: enabled });
    }
  };

  const handleResetZoomAndPan = () => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
    setRotation(0);
  };
  const [printers, setPrinters] = useState<
    { name: string; displayName: string }[]
  >([]);
  const [selectedPrinter, setSelectedPrinter] = useState<string>(() => {
    return (
      appSettings?.selectedPrinter ||
      appSettings?.printerMacAddress ||
      appSettings?.thermalMacAddress ||
      (typeof localStorage !== "undefined" && localStorage.getItem("andrew_selected_printer")) ||
      (typeof localStorage !== "undefined" && localStorage.getItem("andrew_bluetooth_device_name")) ||
      (typeof localStorage !== "undefined" && localStorage.getItem("andrew_printer_mac")) ||
      ""
    );
  });

  const [customW, setCustomW] = useState(initialWinConfig.customW || "50");
  const [customH, setCustomH] = useState(initialWinConfig.customH || "30");

  const [isSavingImage, setIsSavingImage] = useState(false);
  const [isSharingImage, setIsSharingImage] = useState(false);
  const [isPrinting, setIsPrinting] = useState(false);
  const [isSavedSuccess, setIsSavedSuccess] = useState(false);

  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [initialDist, setInitialDist] = useState<number | null>(null);
  const [initialZoom, setInitialZoom] = useState(1);
  const isDragging = useRef(false);
  const lastMousePos = useRef({ x: 0, y: 0 });
  const lastTapRef = useRef<number>(0);

  const handleDoubleTapOrClick = () => {
    const now = Date.now();
    const DOUBLE_TAP_DELAY = 300; // ms
    if (now - lastTapRef.current < DOUBLE_TAP_DELAY) {
      handleResetZoomAndPan();
      lastTapRef.current = 0;
    } else {
      lastTapRef.current = now;
    }
  };

  const lastContentRef = useRef<string | null>(null);
  const showDialog = useAppStore((state) => state.showDialog);
  const settings = useAppStore((state) => state.settings);

  // Categorize document into barcode label, thermal receipt, or standard document
  const getDocumentCategory = (): "barcode" | "thermal" | "document" => {
    if (category) {
      if (category === "barcode") return "barcode";
      if (category === "thermal") return "thermal";
      return "document";
    }

    const t = (title || "").toLowerCase();
    const c = (htmlContent || "").toLowerCase();
    const df = (defaultFormat || "").toLowerCase();

    // 1. Check for barcode / label
    if (
      df === "50x30" ||
      df === "40x25" ||
      df === "38x25" ||
      df === "roll_50" ||
      t.includes("باركود") ||
      t.includes("ملصق") ||
      t.includes("barcode") ||
      t.includes("label") ||
      c.includes("barcode") ||
      c.includes("label-card") ||
      c.includes("tspl")
    ) {
      return "barcode";
    }

    // 2. Check for thermal receipt / POS
    if (
      df === "80mm" ||
      df === "58mm" ||
      t.includes("حرارية") ||
      t.includes("حراري") ||
      t.includes("بون") ||
      t.includes("إيصال") ||
      t.includes("ايصال") ||
      t.includes("كاشير") ||
      t.includes("receipt") ||
      t.includes("thermal") ||
      c.includes("net-box") ||
      c.includes("thermal-receipt") ||
      c.includes("escpos")
    ) {
      return "thermal";
    }

    // 3. Document (A4 / A5 / reports / invoices)
    return "document";
  };

  const getPrintCategoryInfo = () => {
    const docCat = getDocumentCategory();
    if (docCat === "barcode") {
      return {
        label: "ملصق باركود",
        subLabel: "المقاس الافتراضي للملصقات",
        type: "barcode" as const,
        bg: "bg-purple-500/20 text-purple-300 border-purple-500/30",
      };
    }
    if (docCat === "thermal") {
      return {
        label: "إيصال حراري",
        subLabel: "المقاس الافتراضي للفواتير الحرارية",
        type: "thermal" as const,
        bg: "bg-blue-500/20 text-blue-300 border-blue-500/30",
      };
    }
    return {
      label: "مستندات وتقارير",
      subLabel: "المقاس الافتراضي للمستندات",
      type: "a4a5" as const,
      bg: "bg-emerald-500/20 text-emerald-300 border-emerald-500/30",
    };
  };

  const categoryInfo = getPrintCategoryInfo();
  const resolvedContext = resolvePrintWindowContext(windowContext, title, htmlContent, defaultFormat);
  const isDirectPrintMode = 
    isOpen && 
    Boolean(settings?.skipPreviewForBarcodeAndThermal);

  // Handle changing paper size and saving it permanently for this specific window
  const handlePaperSizeChange = (newSize: string) => {
    setPaperSize(newSize);
    const resolved = resolvePrintWindowContext(windowContext, title, htmlContent, defaultFormat);

    savePaperSize(resolved.contextKey, resolved.category, newSize as any, customW, customH);
    saveWindowPrintConfig(resolved.contextKey, resolved.category, {
      paperSize: newSize as any,
      customW,
      customH,
      marginTopMm,
      marginBottomMm,
      autoCut,
    });

    const docCat = getDocumentCategory();
    if (docCat === "barcode") {
      localStorage.setItem("andrew_default_paper_barcode", newSize);
      const curSettings = useAppStore.getState().settings;
      if (useAppStore.getState().updateSettings) {
        useAppStore.getState().updateSettings({
          ...curSettings,
          customBarcodePaperSize: (newSize === "50x30" || newSize === "40x25" || newSize === "38x25" || newSize === "80mm" || newSize === "58mm") ? (newSize as any) : curSettings.customBarcodePaperSize,
          defaultBarcodePaperSize: newSize,
        });
      }
      setSaveSuccessToast(`تم حفظ (${PAPER_CONFIG[newSize]?.name || newSize}) كافتراضي للنافذة`);
    } else if (docCat === "thermal") {
      localStorage.setItem("andrew_default_paper_thermal", newSize);
      const curSettings = useAppStore.getState().settings;
      if (useAppStore.getState().updateSettings) {
        useAppStore.getState().updateSettings({
          ...curSettings,
          defaultPaperSize: (newSize === "80mm" || newSize === "58mm") ? (newSize as any) : curSettings.defaultPaperSize,
          defaultThermalPaperSize: newSize,
        });
      }
      setSaveSuccessToast(`تم حفظ (${PAPER_CONFIG[newSize]?.name || newSize}) كافتراضي للنافذة`);
    } else {
      localStorage.setItem("andrew_default_paper_document", newSize);
      const curSettings = useAppStore.getState().settings;
      if (useAppStore.getState().updateSettings) {
        useAppStore.getState().updateSettings({
          ...curSettings,
          defaultDocumentPaperSize: newSize,
        });
      }
      setSaveSuccessToast(`تم حفظ (${PAPER_CONFIG[newSize]?.name || newSize}) كافتراضي للنافذة`);
    }

    localStorage.setItem("andrew_print_last_format", newSize);

    setTimeout(() => {
      setSaveSuccessToast(null);
    }, 3200);

    const config = PAPER_CONFIG[newSize];
    const isMobile = window.innerWidth < 768;
    if (config?.isLabel) setZoom(isMobile ? 1.8 : 3.0);
    else if (config?.isRoll) setZoom(1.0);
    else if (newSize === "A4") setZoom(isMobile ? 0.45 : 0.7);
    else setZoom(0.8);
  };

  const handleMarginTopChange = (val: number) => {
    const clamped = Math.max(0, Math.min(50, Math.round(val * 10) / 10));
    setMarginTopMm(clamped);
    const resolved = resolvePrintWindowContext(windowContext, title, htmlContent, defaultFormat);
    saveWindowPrintConfig(resolved.contextKey, resolved.category, { marginTopMm: clamped });
  };

  const handleMarginBottomChange = (val: number) => {
    const clamped = Math.max(0, Math.min(50, Math.round(val * 10) / 10));
    setMarginBottomMm(clamped);
    const resolved = resolvePrintWindowContext(windowContext, title, htmlContent, defaultFormat);
    saveWindowPrintConfig(resolved.contextKey, resolved.category, { marginBottomMm: clamped });
  };

  const handleAutoCutToggle = (enabled: boolean) => {
    setAutoCut(enabled);
    const resolved = resolvePrintWindowContext(windowContext, title, htmlContent, defaultFormat);
    saveWindowPrintConfig(resolved.contextKey, resolved.category, { autoCut: enabled });
  };

  const handleCustomDimensionChange = (dimension: "w" | "h", value: string) => {
    const docCat = getDocumentCategory();
    if (dimension === "w") {
      setCustomW(value);
      localStorage.setItem(`andrew_print_custom_w_${docCat}`, value);
      localStorage.setItem("andrew_print_custom_w", value);
    } else {
      setCustomH(value);
      localStorage.setItem(`andrew_print_custom_h_${docCat}`, value);
      localStorage.setItem("andrew_print_custom_h", value);
    }
  };

  // طريقة الطباعة المفضلة: افتراضياً التعريف الأنسب حسب المنصة (طابعة النظام على الكمبيوتر، وRawBT حراري على أندرويد)
  const isMobilePlatform =
    /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) ||
    Capacitor.isNativePlatform();

  const [mobilePrintMethod, setMobilePrintMethod] = useState<
    "rawbt" | "system"
  >(() => {
    const saved = localStorage.getItem("andrew_mobile_print_method");
    if (saved === "rawbt" || saved === "system") {
      if (!isMobilePlatform && saved === "rawbt") return "system";
      return saved;
    }
    return isMobilePlatform ? "rawbt" : "system";
  });

  useBackButton(onClose, isOpen);

  const handlePrint = async () => {
    setIsPrinting(true);
    try {
      const config = PAPER_CONFIG[paperSize];
      const resolved = resolvePrintWindowContext(windowContext, title, htmlContent, defaultFormat);

      const previewDoc = iframeRef.current?.contentDocument;
      const previewLabelCount = previewDoc?.querySelectorAll(".label-card").length || 0;
      const isBarcodeJob = getDocumentCategory() === "barcode" || previewLabelCount > 0;
      const resolvedDims = resolveLabelDimensions(
        paperSize,
        customW,
        customH,
        appSettings,
        marginTopMm,
        marginBottomMm
      );
      const serializedContent =
        previewDoc?.documentElement?.outerHTML || htmlContent;

      // توليد صورة/صور معايرة بدقة المليمتر لكل ملصق باركود منعاً لتداخل أسماء الأصناف بين الملصقات
      let imageUrl: string | undefined;
      let imageUrls: string[] | undefined;
      try {
        if (isBarcodeJob && !resolvedDims.isSheet && previewLabelCount > 1) {
          const cards = await renderBarcodeCardsIndividually(serializedContent, resolvedDims);
          if (cards.length > 1) {
            imageUrls = cards;
            const PX_PER_MM_3X = 3.7795275591 * 3;
            const rawGapMm =
              typeof appSettings?.tsplBarcodeGap === "number"
                ? Math.max(0, appSettings.tsplBarcodeGap)
                : 2;
            const gapMm = resolvedDims.isContinuousRoll ? Math.max(1.5, rawGapMm) : rawGapMm;
            imageUrl =
              (await compositeStackedLabelImages(
                cards,
                Math.round(gapMm * PX_PER_MM_3X),
                resolvedDims.isContinuousRoll
              )) || undefined;
          }
        }
        if (!imageUrl) {
          imageUrl = (await generateImage()) || undefined;
        }
      } catch (err) {
        console.warn("Could not generate raster image for print, fallback to HTML:", err);
      }

      const isDocSheetJob = paperSize === "A4" || paperSize === "A5";
      const isThermalReceiptJob = !isDocSheetJob && !isBarcodeJob;
      const barcodeHasOwnPort =
        isBarcodeJob &&
        appSettings?.barcodeConnectionMode &&
        appSettings.barcodeConnectionMode !== "inherit";
      const categoryPort = barcodeHasOwnPort
        ? appSettings!.barcodeConnectionMode!
        : (isThermalReceiptJob || isBarcodeJob) &&
            appSettings?.thermalConnectionMode &&
            appSettings.thermalConnectionMode !== "inherit"
          ? appSettings!.thermalConnectionMode!
          : appSettings?.directPortType;

      const isWiredOrNetworkDirect =
        !isDocSheetJob &&
        (categoryPort === "web_usb" ||
          categoryPort === "web_serial" ||
          categoryPort === "network_ip");
      const localExplicitPort =
        typeof localStorage !== "undefined"
          ? localStorage.getItem("andrew_direct_port_type")
          : null;
      const isStaleSystemCategoryPort =
        categoryPort === "system" &&
        !isBarcodeJob &&
        appSettings?.thermalConnectionMode !== "system" &&
        localExplicitPort !== "system" &&
        (localExplicitPort === "web_bluetooth" ||
          appSettings?.printerConnectionType === "bluetooth");

      const isBluetoothTarget =
        !isDocSheetJob &&
        !isWiredOrNetworkDirect &&
        (categoryPort !== "system" || isStaleSystemCategoryPort) &&
        categoryPort !== "rawbt" &&
        (selectedPrinter?.includes("بلوتوث") ||
          categoryPort === "web_bluetooth" ||
          appSettings?.printerConnectionType === "bluetooth" ||
          Boolean(appSettings?.printerMacAddress) ||
          Boolean(appSettings?.thermalMacAddress) ||
          (typeof localStorage !== "undefined" &&
            (!!localStorage.getItem("andrew_bluetooth_device_id") ||
              !!localStorage.getItem("andrew_bluetooth_device_name") ||
              !!localStorage.getItem("andrew_printer_mac") ||
              localExplicitPort === "web_bluetooth")));

      const effectiveMethod: "rawbt" | "system" | "web_bluetooth" = isDocSheetJob
        ? "system"
        : isBluetoothTarget
          ? "web_bluetooth"
          : isWiredOrNetworkDirect
            ? "system"
            : categoryPort === "rawbt"
              ? "rawbt"
              : mobilePrintMethod;

      const printWidth = isBarcodeJob && !resolvedDims.isSheet
        ? `${resolvedDims.widthMm}mm`
        : paperSize === "custom"
          ? `${customW}mm`
          : config.width;
      const printHeightArg = isBarcodeJob && !resolvedDims.isSheet
        ? `${resolvedDims.labelHeightMm}mm`
        : paperSize === "custom"
          ? `${customH}mm`
          : config.height;

      const categoryPrinterName =
        selectedPrinter ||
        (barcodeHasOwnPort ? appSettings?.barcodePrinterName : undefined) ||
        (isThermalReceiptJob || isBarcodeJob ? appSettings?.thermalPrinterName : undefined) ||
        (isDocSheetJob ? appSettings?.documentPrinterName : undefined);

      await printDocument({
        title: title,
        content: serializedContent,
        imageUrl: imageUrl,
        imageUrls: imageUrls,
        paperSize: paperSize as any,
        width: printWidth,
        height: printHeightArg,
        printerName: categoryPrinterName,
        silent: true,
        printMethod: effectiveMethod,
        windowContext: resolved.contextKey,
        feedMarginTopMm: marginTopMm,
        feedMarginBottomMm: marginBottomMm,
        autoCut: autoCut,
        bypassSystemDialog: isBluetoothTarget || effectiveMethod === "rawbt",
        separateLabels: isBarcodeJob ? separateLabels : false,
      });

      // Persist chosen settings for this window
      saveWindowPrintConfig(resolved.contextKey, resolved.category, {
        paperSize: paperSize as any,
        customW,
        customH,
        marginTopMm,
        marginBottomMm,
        autoCut,
      });

      if (onConfirmPrint) {
        try {
          onConfirmPrint(
            iframeRef.current?.contentDocument?.documentElement.outerHTML || htmlContent,
            paperSize as any,
          );
        } catch (_) {}
      }

      // Close the modal cleanly upon sending the print job
      onClose();

      // Show info message about print command status
      const isBluetooth = isBluetoothTarget || mobilePrintMethod === "rawbt";
      showDialog({
        title: "تم إرسال الطلب",
        message: Capacitor.isNativePlatform()
          ? mobilePrintMethod === "rawbt"
            ? "تم إرسال البيانات لتطبيق RawBT لإتمام الطباعة على طابعة البلوتوث."
            : isWiredOrNetworkDirect
              ? "تم إرسال أمر الطباعة المباشر عبر الكابل/الشبكة بنجاح."
              : "تم إرسال أمر الطباعة إلى نظام التشغيل بنجاح."
          : isBluetooth
            ? "تم إرسال أمر الطباعة بنجاح إلى طابعة البلوتوث."
            : isWiredOrNetworkDirect
              ? "تم إرسال أمر الطباعة المباشر إلى الطابعة المتصلة."
              : "تم فتح نافذة الطباعة. يرجى اختيار الطابعة والضغط على طباعة.",
        variant: "info",
      });
    } catch (e) {
      console.error(e);
      showPrintErrorDialog(e, "حدث خطأ غير متوقع أثناء محاولة الطباعة.");
    } finally {
      setIsPrinting(false);
    }
  };

  const handlePrintRef = useRef(handlePrint);
  handlePrintRef.current = handlePrint;

  const convertToBlackLogo = async (doc: Document): Promise<void> => {
    try {
      const logoImgs = doc.querySelectorAll(
        'img.logo, img.app-logo, img.app-logo-footer, img.shop-logo, img.company-logo, img.print-logo, img[alt="Logo"], img[alt="logo"], img[alt="شعار"], .logo img, .logo-box img, .logo-wrap img, .custom-linear-logo-left img, .custom-barcode-normal-logo img'
      );
      await Promise.all(
        Array.from(logoImgs).map(async (imgEl) => {
          const img = imgEl as HTMLImageElement;
          if (!img.src || img.src.startsWith("data:image/svg+xml")) return;
          try {
            const processed = await generatePrintBlackLogoDataUrl(img.src, 640);
            if (processed) {
              img.src = processed;
              img.style.background = "transparent";
              img.style.backgroundColor = "transparent";
              img.style.filter = "none";
              (img.style as any)["-webkit-filter"] = "none";
              img.style.opacity = "1";
            }
          } catch (e) {
            console.warn("Failed to convert logo to black:", e);
          }
        })
      );
    } catch (e) {
      console.warn("convertToBlackLogo error:", e);
    }
  };

  const generateImage = async (): Promise<string | null> => {
    if (!iframeRef.current?.contentDocument) return null;
    const doc = iframeRef.current.contentDocument;
    try {
      const body = doc.body;
      const html = doc.documentElement;

      if (!body) return null;

      // Ensure logos are converted to solid black pixels before rendering canvas
      await convertToBlackLogo(doc);

      // 1. Ensure all custom typography fonts are completely loaded (bounded so offline PWA never stalls)
      await Promise.race([
        Promise.all([
          doc.fonts?.ready?.catch(() => {}),
          document.fonts?.ready?.catch(() => {}),
        ]),
        new Promise((resolve) => setTimeout(resolve, 1200)),
      ]);

      // 2. Wait for any embedded images or SVG logos/barcodes to be fully loaded (bounded 2s)
      const images = Array.from(doc.images);
      if (images.length > 0) {
        await Promise.race([
          Promise.all(
            images.map((img) => {
              if (img.complete) return Promise.resolve();
              return new Promise((resolve) => {
                img.onload = () => resolve(true);
                img.onerror = () => resolve(true);
              });
            })
          ),
          new Promise((resolve) => setTimeout(resolve, 2000)),
        ]);
      }
      await new Promise((resolve) => setTimeout(resolve, 180));

      const mmToPx = (mmVal: string | number) => {
        const num = typeof mmVal === "number" ? mmVal : parseFloat(mmVal);
        return isNaN(num) ? 0 : num * 3.7795275591;
      };

      const config = PAPER_CONFIG[paperSize];
      const labelCount = doc.querySelectorAll(".label-card").length;
      const isBarcodeDoc = getDocumentCategory() === "barcode" || labelCount > 0;
      const dims = resolveLabelDimensions(
        paperSize,
        customW,
        customH,
        appSettings,
        marginTopMm,
        marginBottomMm
      );

      // For multi-label non-sheet thermal rolls, rasterize each sticker cleanly and composite with calibrated millimeter gap
      if (isBarcodeDoc && !dims.isSheet && labelCount > 1) {
        fitBarcodeCardsInDocument(doc, dims);
        const cards = await renderBarcodeCardsIndividually(
          doc.documentElement.outerHTML,
          dims
        );
        if (cards.length > 1) {
          const PX_PER_MM_3X = 3.7795275591 * 3;
          const rawGapMm =
            typeof appSettings?.tsplBarcodeGap === "number"
              ? Math.max(0, appSettings.tsplBarcodeGap)
              : 2;
          const gapMm = dims.isContinuousRoll ? Math.max(1.5, rawGapMm) : rawGapMm;
          const composite = await compositeStackedLabelImages(
            cards,
            Math.round(gapMm * PX_PER_MM_3X),
            dims.isContinuousRoll
          );
          if (composite) return composite;
        }
      }

      if (isBarcodeDoc) {
        wrapBarcodeWordSpacingInDocument(doc);
        fitBarcodeCardsInDocument(doc, dims);
      }
      applyDigitShapingToDocument(doc, getActiveDigitStyle(appSettings?.numberFormatStyle));

      html?.setAttribute("data-capture-mode", "true");

      const targetWidthMm = isBarcodeDoc
        ? dims.widthMm
        : paperSize === "custom"
        ? parseFloat(customW) || 50
        : parseFloat(config?.width?.replace("mm", "") || "80") || 80;
      const targetWidthPx = Math.round(mmToPx(targetWidthMm));

      // Calculate the true actual preview dimensions
      const previewWidthPx = iframeRef.current.clientWidth || targetWidthPx;
      const widthPx = targetWidthPx > 0 ? targetWidthPx : (previewWidthPx || 320);

      // Determine target height precisely for single fixed label stickers
      const targetHeightMm = isBarcodeDoc
        ? dims.labelHeightMm
        : paperSize === "custom"
        ? parseFloat(customH) || 30
        : parseFloat(config?.height?.replace("mm", "") || "30") || 30;
      const targetHeightPx = Math.round(mmToPx(targetHeightMm));

      // Lock height ONLY for single non-sheet label sticker
      const isSingleFixedLabel =
        isBarcodeDoc &&
        !dims.isSheet &&
        labelCount <= 1;

      const measuredHeight = Math.max(
        body.scrollHeight || 0,
        body.offsetHeight || 0,
        html.scrollHeight || 0,
        html.offsetHeight || 0,
        100
      );

      const totalHeightPx =
        isSingleFixedLabel && targetHeightPx > 0
          ? targetHeightPx
          : measuredHeight;

      const canvas = await html2canvas(body, {
        scale: isBarcodeDoc ? 4 : 3, // Ultra-sharp resolution for razor-sharp barcodes, QR codes, and Arabic typography
        useCORS: true,
        logging: false,
        backgroundColor: "#ffffff",
        width: widthPx,
        height: totalHeightPx,
        windowWidth: widthPx,
        windowHeight: totalHeightPx,
        scrollX: 0,
        scrollY: 0,
        onclone: (clonedDoc) => {
          // 1. Ensure cloned documentElement matches the preview iframe 1:1 (RTL, classes, styles, CSS variables)
          if (clonedDoc.documentElement && html) {
            clonedDoc.documentElement.dir = html.dir || "rtl";
            clonedDoc.documentElement.lang = html.lang || "ar";
            clonedDoc.documentElement.className = html.className;
            clonedDoc.documentElement.setAttribute("data-capture-mode", "true");
            const htmlStyle = html.getAttribute("style");
            if (htmlStyle) {
              clonedDoc.documentElement.setAttribute("style", htmlStyle);
            }
            clonedDoc.documentElement.style.width = `${widthPx}px`;
            clonedDoc.documentElement.style.backgroundColor = "#ffffff";
            clonedDoc.documentElement.style.overflow = "visible";
            if (isSingleFixedLabel) {
              clonedDoc.documentElement.style.height = `${totalHeightPx}px`;
              clonedDoc.documentElement.style.maxHeight = `${totalHeightPx}px`;
              clonedDoc.documentElement.style.minHeight = `${totalHeightPx}px`;
            } else {
              clonedDoc.documentElement.style.height = "auto";
              clonedDoc.documentElement.style.maxHeight = "none";
            }
          }

          // 2. Lock cloned body attributes and dimensions to match the exact preview container width & height
          const clonedBody = clonedDoc.body;
          if (clonedBody && body) {
            clonedBody.className = body.className;
            clonedBody.dir = body.dir || "rtl";
            const bodyStyle = body.getAttribute("style");
            if (bodyStyle) {
              clonedBody.setAttribute("style", bodyStyle);
            }
            clonedBody.style.width = `${widthPx}px`;
            clonedBody.style.maxWidth = `${widthPx}px`;
            clonedBody.style.minWidth = `${widthPx}px`;
            clonedBody.style.backgroundColor = "#ffffff";
            clonedBody.style.overflow = "visible";
            clonedBody.style.margin = "0";
            clonedBody.style.padding = body.style.padding || "0";
            if (isSingleFixedLabel) {
              clonedBody.style.height = `${totalHeightPx}px`;
              clonedBody.style.maxHeight = `${totalHeightPx}px`;
              clonedBody.style.minHeight = `${totalHeightPx}px`;
            } else {
              clonedBody.style.height = "auto";
              clonedBody.style.maxHeight = "none";
            }
          }

          // Ensure label-card containers match exact physical label height without clipping text
          if (isBarcodeDoc) {
            const perCardPx = Math.round(mmToPx(dims.labelHeightMm));
            clonedDoc.querySelectorAll(".label-card, .barcode-printing-container, .label-container, .label-layout").forEach((el: any) => {
              el.style.setProperty("width", `${dims.printableWidthMm}mm`, "important");
              el.style.setProperty("height", `${perCardPx}px`, "important");
              el.style.setProperty("min-height", `${perCardPx}px`, "important");
              el.style.setProperty("max-height", `${perCardPx}px`, "important");
              el.style.setProperty("margin-bottom", "0px", "important");
              el.style.setProperty("border-bottom", "none", "important");
              el.style.setProperty("overflow", "visible", "important");
              el.style.setProperty("overflow-x", "visible", "important");
              el.style.setProperty("overflow-y", "visible", "important");
              el.style.boxSizing = "border-box";
            });
          }

          // 3. Inject parent compiled styling FIRST so template & dynamic-print-settings styles take precedence
          if (clonedDoc.head) {
            try {
              const compiledStyleNode = clonedDoc.createElement("style");
              compiledStyleNode.id = "cloned-parent-compiled-css";
              compiledStyleNode.textContent = compileAllParentStyles();
              clonedDoc.head.appendChild(compiledStyleNode);
            } catch (e) {
              console.warn("Could not copy style from parent to clone:", e);
            }
          }

          // 4. CRITICAL: Copy ALL <style> and <link> elements from the PREVIEW IFRAME head (doc.head) AFTER parent styles
          if (doc.head && clonedDoc.head) {
            Array.from(doc.head.querySelectorAll("style, link")).forEach((el) => {
              if ((el as HTMLElement).id === "parent-compiled-css") return;
              try {
                clonedDoc.head.appendChild(el.cloneNode(true));
              } catch (e) {
                console.warn("Could not copy style from preview iframe head to clone:", e);
              }
            });
          }

          // 5. Ensure all SVG elements (barcodes, QR codes, icons) have explicit pixel width/height for sharp rasterization
          const svgs = clonedDoc.querySelectorAll("svg");
          svgs.forEach((svg) => {
            const rect = svg.getBoundingClientRect();
            if (rect.width && !svg.getAttribute("width")) {
              svg.setAttribute("width", `${Math.round(rect.width)}`);
            }
            if (rect.height && !svg.getAttribute("height")) {
              svg.setAttribute("height", `${Math.round(rect.height)}`);
            }
          });

          // 6. Enforce overflow: visible & text-overflow: clip across all text and container nodes in clone
          clonedDoc.querySelectorAll("p, span, td, th, div, pre, a, label, h1, h2, h3, h4, h5, h6, .label-card, .container, .print-page, .receipt-container, .thermal-receipt, .doc-container").forEach((el: any) => {
            el.style.setProperty("overflow", "visible", "important");
            el.style.setProperty("overflow-x", "visible", "important");
            el.style.setProperty("overflow-y", "visible", "important");
            el.style.setProperty("text-overflow", "clip", "important");
          });

          // 7. Guarantee crisp word spacing between Arabic names inside html2canvas v1.4.1
          if (isBarcodeDoc) {
            wrapBarcodeWordSpacingInDocument(clonedDoc);
          }
          applyDigitShapingToDocument(clonedDoc, getActiveDigitStyle(appSettings?.numberFormatStyle));
        },
      });

      const isContinuousThermalRoll =
        !isBarcodeDoc &&
        (paperSize === "80mm" || paperSize === "58mm" || paperSize === "roll_50");
      let finalCanvas = isContinuousThermalRoll ? trimCanvasVerticalWhitespace(canvas) : canvas;

      if (isSingleFixedLabel && targetWidthPx > 0 && targetHeightPx > 0) {
        const exactW = targetWidthPx * 3;
        const exactH = targetHeightPx * 3;
        const normalized = document.createElement("canvas");
        normalized.width = exactW;
        normalized.height = exactH;
        const nCtx = normalized.getContext("2d");
        if (nCtx) {
          nCtx.fillStyle = "#ffffff";
          nCtx.fillRect(0, 0, exactW, exactH);
          const fitScale = Math.min(1, exactW / finalCanvas.width, exactH / finalCanvas.height);
          const drawW = Math.round(finalCanvas.width * fitScale);
          const drawH = Math.round(finalCanvas.height * fitScale);
          const drawX = Math.max(0, Math.round((exactW - drawW) / 2));
          const drawY = Math.max(0, Math.round((exactH - drawH) / 2));
          nCtx.drawImage(finalCanvas, drawX, drawY, drawW, drawH);
          finalCanvas = normalized;
        }
      }

      return finalCanvas.toDataURL("image/png");
    } catch (e) {
      console.error("Image generation failed", e);
      return null;
    } finally {
      doc.documentElement?.removeAttribute("data-capture-mode");
    }
  };

  const handleDownloadImage = async () => {
    setIsSavingImage(true);
    try {
      const dataUrl = await generateImage();
      if (!dataUrl) throw new Error("Failed to generate image");

      const fileName = `Andrew_Labels_${Date.now()}.png`;

      if (Capacitor.isNativePlatform()) {
        const base64Data = dataUrl.split(",")[1];
        await Filesystem.writeFile({
          path: `Andrew_Media/${fileName}`,
          data: base64Data,
          directory: Directory.Documents,
          recursive: true,
        });

        showDialog({
          title: "تم الحفظ",
          message: `تم حفظ الصورة التي تحتوي على جميع الباركودات بنجاح في مجلد المستندات.`,
          variant: "success",
        });
      } else {
        const link = document.createElement("a");
        link.download = fileName;
        link.href = dataUrl;
        link.click();
      }

      setIsSavedSuccess(true);
      setTimeout(() => setIsSavedSuccess(false), 2000);
    } catch (e: any) {
      console.error("Save Image Error:", e);
      showDialog({
        title: "خطأ",
        message: "فشل تحويل الملف إلى صورة.",
        variant: "danger",
      });
    } finally {
      setIsSavingImage(false);
    }
  };

  const handleShareImage = async () => {
    setIsSharingImage(true);
    try {
      const dataUrl = await generateImage();
      if (!dataUrl) throw new Error("Failed to generate image");

      const fileName = `Andrew_Share_${Date.now()}.png`;

      if (Capacitor.isNativePlatform()) {
        const base64Data = dataUrl.split(",")[1];
        const result = await Filesystem.writeFile({
          path: fileName,
          data: base64Data,
          directory: Directory.Cache,
        });

        await Share.share({
          title: title,
          url: result.uri,
          dialogTitle: "مشاركة الباركودات",
        });
      } else {
        let shared = false;
        if (navigator.share) {
          try {
            const blob = await (await fetch(dataUrl)).blob();
            const file = new File([blob], fileName, { type: "image/png" });
            if (navigator.canShare ? navigator.canShare({ files: [file] }) : true) {
              await navigator.share({
                files: [file],
                title: title,
              });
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
          a.href = dataUrl;
          a.download = fileName;
          document.body.appendChild(a);
          a.click();
          document.body.removeChild(a);
          showDialog({
            title: "تم التحميل",
            message: "تم تحميل الصورة بنجاح على جهازك.",
            variant: "success",
          });
        }
      }
    } catch (e: any) {
      if (
        e.name !== "AbortError" &&
        e.name !== "NotAllowedError" &&
        e.message !== "Share canceled" &&
        !e.message?.includes("canceled") &&
        !e.message?.includes("gesture") &&
        !e.message?.includes("user gesture")
      ) {
        console.error("Share Error:", e);
        showDialog({
          title: "خطأ",
          message: "فشل مشاركة الصورة.",
          variant: "danger",
        });
      }
    } finally {
      setIsSharingImage(false);
    }
  };

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Enter") {
        const target = e.target as HTMLElement | null;
        if (
          target instanceof HTMLInputElement ||
          target instanceof HTMLSelectElement ||
          target instanceof HTMLTextAreaElement ||
          target?.isContentEditable
        ) {
          return;
        }
        e.preventDefault();
        void handlePrintRef.current();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen]);

  const handlePrinterSelect = (printerName: string) => {
    setSelectedPrinter(printerName);
    const IGNORED_BT_LABELS = new Set([
      "SYSTEM_DEFAULT",
      "PDF_EXPORT",
      "POS_THERMAL_80MM",
      "POS_THERMAL_58MM",
      "TSPL_BARCODE_50X30",
      "RAWBT_DIRECT",
      "طابعة بلوتوث حرارية",
      "جهاز بلوتوث",
      "طابعة بلوتوث",
    ]);
    try {
      localStorage.setItem("andrew_selected_printer", printerName);
      if (
        !IGNORED_BT_LABELS.has(printerName.trim()) &&
        (printerName.includes("بلوتوث") ||
          printerName.startsWith("BT_") ||
          appSettings?.directPortType === "web_bluetooth")
      ) {
        localStorage.setItem("andrew_printer_mac", printerName);
        localStorage.setItem("andrew_bluetooth_device_name", printerName);
        localStorage.setItem("andrew_direct_port_type", "web_bluetooth");
      }
    } catch {}
    useAppStore.getState().updateSettings({
      selectedPrinter: printerName,
    });
  };

  useEffect(() => {
    const loadPrinters = async () => {
      await hydrateSavedBluetoothPrinterFromNative().catch(() => null);
      const list = await getPrinters();
      setPrinters(list);

      const saved =
        appSettings?.selectedPrinter ||
        appSettings?.printerMacAddress ||
        appSettings?.thermalMacAddress ||
        (typeof localStorage !== "undefined" ? localStorage.getItem("andrew_selected_printer") : "") ||
        (typeof localStorage !== "undefined" ? localStorage.getItem("andrew_bluetooth_device_name") : "") ||
        (typeof localStorage !== "undefined" ? localStorage.getItem("andrew_printer_mac") : "");

      setSelectedPrinter((prev) => {
        if (prev && list.some((p) => p.name === prev)) return prev;
        if (saved && list.some((p) => p.name === saved)) return saved;
        if (saved) return saved;
        if (list.length > 0) return list[0].name;
        return "";
      });
    };
    loadPrinters();
  }, [appSettings?.selectedPrinter, appSettings?.printerMacAddress, appSettings?.thermalMacAddress, isOpen]);

  useEffect(() => {
    if (isOpen) {
      const resolved = resolvePrintWindowContext(
        windowContext,
        title,
        htmlContent,
        defaultFormat
      );
      const winConfig = getWindowPrintConfig(
        resolved.contextKey,
        resolved.category,
        defaultFormat
      );

      setPaperSize(winConfig.paperSize);
      setCustomW(winConfig.customW);
      setCustomH(winConfig.customH);
      setMarginTopMm(winConfig.marginTopMm);
      setMarginBottomMm(winConfig.marginBottomMm);
      setAutoCut(winConfig.autoCut);

      setPan({ x: 0, y: 0 });

      const config = PAPER_CONFIG[winConfig.paperSize];
      const isMobile = window.innerWidth < 768;

      if (config?.isLabel) setZoom(isMobile ? 1.8 : 3.0);
      else if (config?.isRoll) setZoom(1.0);
      else if (winConfig.paperSize === "A4") setZoom(isMobile ? 0.45 : 0.7);
      else setZoom(0.8);
    } else {
      lastContentRef.current = null;
      setShowMarginControls(false);
    }
  }, [isOpen]);

  useEffect(() => {
    if (iframeRef.current && isOpen) {
      const doc = iframeRef.current.contentDocument;
      if (doc) {
        // Force writing the iframe content to guarantee all charts, barcodes, SVGs, and responsive structures re-render completely from scratch for the chosen paper size.
        doc.open();
        doc.write(htmlContent);
        doc.close();
        lastContentRef.current = htmlContent;

        // Convert any logo images in the preview to solid black pixels
        convertToBlackLogo(doc);

        // Copy all style sheets from the parent window FIRST in head so template & dynamic-print-settings styles keep precedence
        if (doc.head) {
          try {
            const compiledStyleNode = doc.createElement("style");
            compiledStyleNode.id = "parent-compiled-css";
            compiledStyleNode.textContent = compileAllParentStyles();
            doc.head.insertBefore(compiledStyleNode, doc.head.firstChild);
          } catch (e) {
            console.warn("Could not copy style element to preview iframe:", e);
          }
        }

        const config = PAPER_CONFIG[paperSize];
        
        // Inject format-specific class names on the preview HTML element
        const htmlEl = doc.documentElement;
        if (htmlEl) {
          // Remove legacy size/format classes
          const classesToRemove = Array.from(htmlEl.classList).filter(
            (cls) => cls.startsWith("format-") || cls.startsWith("paper-size-")
          );
          classesToRemove.forEach((cls) => htmlEl.classList.remove(cls));

          // Set current paper size classes
          const cleanSizeClass = paperSize.toLowerCase().replace(/[^a-z0-9]/g, "-");
          htmlEl.classList.add(`format-${cleanSizeClass}`);
          htmlEl.classList.add(`paper-size-${cleanSizeClass}`);
          
          if (config?.isRoll) {
            htmlEl.classList.add("format-roll-universal");
          } else if (config?.isLabel) {
            htmlEl.classList.add("format-label-universal");
          } else if (paperSize === "A4") {
            htmlEl.classList.add("format-a4-universal");
          } else if (paperSize === "A5") {
            htmlEl.classList.add("format-a5-universal");
          }
        }

        // Inject Google Fonts only when online so offline PWA print previews & rasterization never stall
        const isOnlineForFonts = typeof navigator === "undefined" || navigator.onLine !== false;
        if (isOnlineForFonts) {
          if (!doc.getElementById("google-fonts-preconnect-1")) {
            const preconnect1 = doc.createElement("link");
            preconnect1.id = "google-fonts-preconnect-1";
            preconnect1.rel = "preconnect";
            preconnect1.href = "https://fonts.googleapis.com";
            doc.head.appendChild(preconnect1);
          }
          if (!doc.getElementById("google-fonts-preconnect-2")) {
            const preconnect2 = doc.createElement("link");
            preconnect2.id = "google-fonts-preconnect-2";
            preconnect2.rel = "preconnect";
            preconnect2.href = "https://fonts.gstatic.com";
            preconnect2.setAttribute("crossorigin", "anonymous");
            doc.head.appendChild(preconnect2);
          }
          if (!doc.getElementById("google-fonts-link")) {
            const fontsLink = doc.createElement("link");
            fontsLink.id = "google-fonts-link";
            fontsLink.rel = "stylesheet";
            fontsLink.href = "https://fonts.googleapis.com/css2?family=Alexandria:wght@400;600;700;800;900&family=Almarai:wght@400;700;800&family=Amiri:wght@400;700&family=Cairo:wght@400;500;600;700;800;900&family=Tajawal:wght@400;500;700;800;900&display=swap";
            doc.head.appendChild(fontsLink);
          }
        }

        let baseStyle = doc.getElementById("print-base-reset");
        if (!baseStyle) {
          baseStyle = doc.createElement("style");
          baseStyle.id = "print-base-reset";
          baseStyle.textContent = `
                    html, body { 
                        margin: 0 !important; 
                        padding: 0 !important; 
                        display: block; 
                        background-color: #ffffff;
                        height: auto !important;
                        overflow: visible !important;
                    }
                    * { 
                        box-sizing: border-box !important; 
                    }
                `;
          doc.head.appendChild(baseStyle);
        }

        let styleEl = doc.getElementById("dynamic-print-settings");
        if (!styleEl) {
          styleEl = doc.createElement("style");
          styleEl.id = "dynamic-print-settings";
          doc.head.appendChild(styleEl);
        }

        const docCat = getDocumentCategory();
        const labelCount = doc.querySelectorAll(".label-card").length;
        const isBarcodeDoc = docCat === "barcode" || labelCount > 0;
        const appSettings = useAppStore.getState().settings;
        const dims = resolveLabelDimensions(
          paperSize,
          customW,
          customH,
          appSettings,
          marginTopMm,
          marginBottomMm
        );

        let width, height;

        if (isBarcodeDoc) {
          width = `${dims.widthMm}mm`;
          height = dims.isContinuousRoll ? "auto" : `${dims.heightMm}mm`;
        } else if (paperSize === "custom") {
          width = `${customW}mm`;
          height = `${customH}mm`;
        } else {
          width = config.width;
          height = config.height;
        }

        // Calculate scale factor for responsive font adjustment
        const getFormatWidth = (formatName: string) => {
          if (isBarcodeDoc) return dims.widthMm;
          const cfg = PAPER_CONFIG[formatName];
          if (!cfg) return 78;
          if (formatName === "custom") {
            return parseFloat(customW) || 50;
          }
          return parseFloat(cfg.width.replace("mm", "")) || 78;
        };

        const curWidthNum = getFormatWidth(paperSize);
        const refWidthNum = getFormatWidth(defaultFormat || "80mm");
        const scaleFactor = refWidthNum > 0 ? curWidthNum / refWidthNum : 1;

        const isRoll = config?.isRoll || dims.isContinuousRoll || labelCount > 1;

        // Custom Font Family - Resolve correct custom font style for each specific paper size format
        let fontStyle = "";
        let ff = "cairo";
        if (config?.isLabel || isBarcodeDoc) {
          ff = appSettings?.barcodeFontFamily || "cairo";
        } else if (config?.isRoll || paperSize === "80mm" || paperSize === "58mm") {
          ff = appSettings?.thermalFontFamily || "cairo";
        } else {
          ff = appSettings?.a4a5FontFamily || appSettings?.printFontFamily || "cairo";
        }

        if (ff) {
          const familyMap: Record<string, string> = {
            cairo: "'Cairo', 'Almarai', 'Tajawal', 'Noto Sans Arabic', Tahoma, 'Segoe UI', Arial, sans-serif",
            tajawal: "'Tajawal', 'Cairo', 'Almarai', 'Noto Sans Arabic', 'Segoe UI', Tahoma, sans-serif",
            almarai: "'Almarai', 'Cairo', 'Tajawal', 'Noto Sans Arabic', 'Segoe UI', Tahoma, sans-serif",
            alexandria: "'Alexandria', 'Cairo', 'Tajawal', 'Noto Sans Arabic', 'Segoe UI', Tahoma, sans-serif",
            amiri: "'Amiri', 'Cairo', 'Tajawal', 'Noto Sans Arabic', serif",
            arial: "Arial, 'Cairo', 'Tajawal', 'Noto Sans Arabic', 'Helvetica Neue', sans-serif",
            courier: "'Cairo', 'Almarai', 'Tajawal', 'Noto Sans Arabic', Tahoma, Arial, sans-serif",
            monospace: "'Cairo', 'Almarai', 'Tajawal', 'Noto Sans Arabic', Tahoma, Arial, sans-serif"
          };
          fontStyle += `body, p, span, td, th, div, pre, a, h1, h2, h3, h4, h5, h6, input, button, select, label { font-family: ${familyMap[ff] || "'Cairo', 'Almarai', 'Tajawal', 'Noto Sans Arabic', Tahoma, sans-serif"} !important; }`;
        }

        // Custom Font Size (Only for documents/invoices, not compact barcode stickers)
        if (appSettings?.printFontSize && !config?.isLabel && !isBarcodeDoc) {
          const fs = appSettings.printFontSize;
          const sizeMap: Record<string, string> = {
            small_10: "10px",
            small_12: "12px",
            medium_14: "14px",
            large_16: "16px"
          };
          fontStyle += `body, p, span, td, th, div, pre { font-size: ${sizeMap[fs] || "14px"} !important; }`;
        }

        // Custom Font Weight
        if (appSettings?.printFontWeight && !config?.isLabel && !isBarcodeDoc) {
          const fw = appSettings.printFontWeight;
          fontStyle += `strong, b, th, .font-bold { font-weight: ${fw} !important; }`;
        }

        // Calculate dynamic print margins and padding based on paper format to prevent text clipping & overlapping
        let dynamicMargin = "0mm";
        let bodyPadding = "clamp(2px, 1.8%, 8px)";

        if (isBarcodeDoc) {
          dynamicMargin = "0mm";
          bodyPadding = dims.isSheet ? "6mm" : "0mm";
        } else if (paperSize === "A4") {
          dynamicMargin = "12mm";
          bodyPadding = "16px";
        } else if (paperSize === "A5") {
          dynamicMargin = "8mm";
          bodyPadding = "12px";
        } else if (paperSize === "80mm" || paperSize === "roll_50" || paperSize === "58mm") {
          dynamicMargin = "0mm";
          bodyPadding = "0mm";
        } else if (paperSize === "50x30" || paperSize === "40x25" || paperSize === "38x25" || config?.isLabel) {
          dynamicMargin = "0mm";
          bodyPadding = "0mm";
        } else {
          // Custom or other sizes
          const widthVal = curWidthNum;
          if (widthVal > 150) {
            dynamicMargin = "10mm";
            bodyPadding = "14px";
          } else {
            dynamicMargin = "0mm";
            bodyPadding = "0mm";
          }
        }

        const isLabelPaper = paperSize === "50x30" || paperSize === "40x25" || paperSize === "38x25" || config?.isLabel || isBarcodeDoc;
        const isRollThermal = paperSize === "80mm" || paperSize === "58mm" || paperSize === "roll_50" || config?.isRoll;
        const printMargin = (isLabelPaper || isRollThermal) ? "0mm" : (appSettings?.printMargins && appSettings.printMargins !== "0mm"
          ? appSettings.printMargins
          : dynamicMargin);

        const barcodeGap = typeof appSettings?.tsplBarcodeGap === "number" ? appSettings.tsplBarcodeGap : 2;
        const sideMargins = appSettings?.barcodeSideMargins || "1mm";

        let calculatedHeightMm = 180; // fallback height for roll printouts
        if ((isRoll || isBarcodeDoc) && doc.body) {
          const body = doc.body;
          const html = doc.documentElement;
          const originalStyle = body.style.height;
          body.style.height = "auto";
          const scrollHeight = Math.max(
            body.scrollHeight,
            body.offsetHeight,
            html.scrollHeight,
            html.offsetHeight
          );
          calculatedHeightMm = Math.ceil(scrollHeight * 0.264583) + 2;
          body.style.height = originalStyle;
        }

        const printHeight = (isBarcodeDoc && !dims.isSheet)
          ? `${dims.labelHeightMm}mm`
          : (config?.isRoll || dims.isContinuousRoll)
            ? `${calculatedHeightMm}mm`
            : height;

        const dynamicBarcodeCssBlock = isBarcodeDoc
          ? getBarcodeDynamicCss(appSettings, paperSize, {
              customW,
              customH,
              isMultiLabel: labelCount > 1,
              marginTopOverride: marginTopMm,
              marginBottomOverride: marginBottomMm,
            })
          : "";

        styleEl.textContent = `
                :root {
                  --paper-width-mm: ${curWidthNum};
                  --paper-scale: ${scaleFactor};
                }
                @page { 
                    size: ${width} ${printHeight}; 
                    margin: ${printMargin}; 
                }
                ${dynamicBarcodeCssBlock}
                ${getPaperAdaptiveStyles(paperSize, customW, customH, appSettings, marginTopMm, marginBottomMm)}
                html {
                    width: 100% !important;
                    height: auto !important;
                    min-height: 0 !important;
                    margin: 0 !important;
                    padding: 0 !important;
                    box-sizing: border-box !important;
                    overflow: visible !important;
                    overflow-x: visible !important;
                    overflow-y: visible !important;
                    background: #ffffff !important;
                }
                body { 
                    width: 100% !important; 
                    max-width: 100% !important;
                    height: auto !important;
                    min-height: 0 !important;
                    margin: 0 !important;
                    padding: ${bodyPadding} !important;
                    box-sizing: border-box !important;
                    overflow: visible !important;
                    overflow-x: visible !important;
                    overflow-y: visible !important;
                    background: #ffffff !important;
                    -webkit-print-color-adjust: exact !important;
                    print-color-adjust: exact !important;
                }
                *, *::before, *::after {
                    box-sizing: border-box !important;
                    letter-spacing: normal !important;
                    font-variant-ligatures: normal !important;
                    text-rendering: auto !important;
                    -webkit-font-smoothing: auto !important;
                }
                html, body {
                    letter-spacing: normal !important;
                    word-spacing: normal !important;
                    direction: rtl !important;
                }
                p, span, td, th, div, pre, a, label, strong, b, em, small, li, ul, ol, h1, h2, h3, h4, h5, h6 {
                    letter-spacing: normal !important;
                    font-variant-ligatures: normal !important;
                    text-rendering: auto !important;
                    overflow: visible !important;
                    overflow-x: visible !important;
                    overflow-y: visible !important;
                    text-overflow: clip !important;
                }
                .field-value, .notes-value, .qr-name, .name-text {
                    white-space: pre-wrap !important;
                    letter-spacing: normal !important;
                    word-spacing: 0.18em !important;
                }
                ${!isBarcodeDoc ? `
                .container, .print-page, .label-layout, .label-wrapper, .label-card, .label-container, .qr-container {
                    width: 100% !important;
                    max-width: 100% !important;
                    margin: 0 auto !important;
                    box-sizing: border-box !important;
                    overflow: visible !important;
                    overflow-x: visible !important;
                    overflow-y: visible !important;
                }
                ` : ""}
                .logo, .app-logo, .app-logo-footer, .logo-wrap img, .logo-box img, .company-logo, .custom-linear-logo-left img, img.logo, img[alt="Logo"], img[alt="logo"], img[alt="شعار"], .shop-logo {
                    background-color: transparent !important;
                    background: transparent !important;
                    mask-image: none !important;
                    -webkit-mask-image: none !important;
                    object-fit: contain !important;
                    opacity: 1 !important;
                }
                .field-value, .item-name, .title, .order-title {
                    line-height: 1.3 !important;
                    padding-top: 0px !important;
                    padding-bottom: 0px !important;
                    margin-top: 0px !important;
                    margin-bottom: 2px !important;
                    overflow: visible !important;
                    text-overflow: clip !important;
                    vertical-align: top !important;
                }
                ${!config?.isLabel ? (
                  paperSize === "A4" || paperSize === "A5" ? `
                  /* Stable absolute font sizes for standard documents (A4/A5) */
                  h1 { font-size: 22px !important; line-height: 1.25 !important; padding-top: 0px !important; }
                  h2 { font-size: 18px !important; line-height: 1.25 !important; padding-top: 0px !important; }
                  h3 { font-size: 15px !important; line-height: 1.25 !important; padding-top: 0px !important; }
                  .text-xs { font-size: 11px !important; }
                  .text-sm { font-size: 12px !important; }
                  .text-base { font-size: 14px !important; }
                  .text-lg { font-size: 16px !important; }
                  .text-xl { font-size: 19px !important; }
                  ` : paperSize === "80mm" || paperSize === "roll_50" ? `
                  /* Stable absolute font sizes for standard roll papers (80mm) */
                  h1 { font-size: 16px !important; line-height: 1.25 !important; padding-top: 0px !important; }
                  h2 { font-size: 14px !important; line-height: 1.25 !important; padding-top: 0px !important; }
                  h3 { font-size: 12px !important; line-height: 1.25 !important; padding-top: 0px !important; }
                  .text-xs { font-size: 9px !important; }
                  .text-sm { font-size: 10px !important; }
                  .text-base { font-size: 11px !important; }
                  .text-lg { font-size: 13px !important; }
                  .text-xl { font-size: 15px !important; }
                  ` : paperSize === "58mm" ? `
                  /* Stable absolute font sizes for compact roll papers (58mm) */
                  h1 { font-size: 13px !important; line-height: 1.25 !important; padding-top: 0px !important; }
                  h2 { font-size: 11px !important; line-height: 1.25 !important; padding-top: 0px !important; }
                  h3 { font-size: 10px !important; line-height: 1.25 !important; padding-top: 0px !important; }
                  .text-xs { font-size: 8px !important; }
                  .text-sm { font-size: 9px !important; }
                  .text-base { font-size: 10px !important; }
                  .text-lg { font-size: 11px !important; }
                  .text-xl { font-size: 12px !important; }
                  ` : `
                  /* Proportional scaling based on custom dimensions */
                  h1 { font-size: ${Math.max(12, Math.round(18 * scaleFactor))}px !important; line-height: 1.25 !important; padding-top: 0px !important; }
                  h2 { font-size: ${Math.max(11, Math.round(15 * scaleFactor))}px !important; line-height: 1.25 !important; padding-top: 0px !important; }
                  h3 { font-size: ${Math.max(10, Math.round(13 * scaleFactor))}px !important; line-height: 1.25 !important; padding-top: 0px !important; }
                  .text-xs { font-size: ${Math.max(8, Math.round(9 * scaleFactor))}px !important; }
                  .text-sm { font-size: ${Math.max(9, Math.round(10 * scaleFactor))}px !important; }
                  .text-base { font-size: ${Math.max(10, Math.round(11 * scaleFactor))}px !important; }
                  .text-lg { font-size: ${Math.max(11, Math.round(13 * scaleFactor))}px !important; }
                  .text-xl { font-size: ${Math.max(12, Math.round(15 * scaleFactor))}px !important; }
                  `
                ) : ""}
                ${fontStyle}

                /* ========================================================== */
                /*  DYNAMIC RESPONSIVE ADJUSTMENTS & ANTI-OVERLAP LOGIC       */
                /* ========================================================== */
                
                /* Ensure absolute fluid layouts on all devices & prevent clipping */
                p, span, td, th, div, pre, a, label, h1, h2, h3, h4, h5, h6 {
                    word-wrap: break-word !important;
                    overflow-wrap: break-word !important;
                    word-break: break-word !important;
                    overflow: visible !important;
                    overflow-x: visible !important;
                    overflow-y: visible !important;
                    text-overflow: clip !important;
                }
                
                /* Ensure no layout structures block height calculations or clip text */
                .container, .print-page, .doc-container, .receipt-container, .thermal-receipt, body, html {
                    overflow: visible !important;
                    overflow-x: visible !important;
                    overflow-y: visible !important;
                }
                
                 /* 1. Overrides for narrow ROLL formats (80mm, 58mm, roll_50) */
                .format-roll-universal body,
                .paper-size-80mm body,
                .paper-size-58mm body {
                    width: 100% !important;
                    max-width: 100% !important;
                    height: auto !important;
                    min-height: 0 !important;
                    max-height: none !important;
                    padding: ${bodyPadding} !important;
                    margin: 0 !important;
                    overflow: visible !important;
                }
                
                .format-roll-universal .container,
                .format-roll-universal .print-page,
                .paper-size-80mm .container,
                .paper-size-80mm .print-page,
                .paper-size-58mm .container,
                .paper-size-58mm .print-page,
                .receipt-container,
                .thermal-receipt {
                    width: 100% !important;
                    max-width: 100% !important;
                    height: auto !important;
                    min-height: 0 !important;
                    max-height: none !important;
                    padding: 0 !important;
                    margin: 0 !important;
                    border: none !important; /* Borders limit printable area on small roll papers */
                    box-shadow: none !important;
                    overflow: visible !important;
                }
                
                /* Auto-reduce wide grids on standard roll layouts (80mm) */
                .format-roll-universal .measurements-grid,
                .format-roll-universal .m-grid,
                .format-roll-universal .grid,
                .format-roll-universal [style*="grid-template-columns"] {
                    grid-template-columns: repeat(2, 1fr) !important; /* Drop to 2 columns to prevent overlapping text */
                    gap: 1.5mm !important;
                }
                
                /* On super compact roll (58mm), collapse grids into 1 single stacked column to avoid overlaps */
                .paper-size-58mm .measurements-grid,
                .paper-size-58mm .m-grid,
                .paper-size-58mm .grid,
                .paper-size-58mm [style*="grid-template-columns"] {
                    grid-template-columns: 1fr !important;
                    gap: 1.2mm !important;
                }
                
                /* Adapt grid cards sizes and margins to roll formats */
                .format-roll-universal .m-item, 
                .format-roll-universal .m-card {
                    padding: 3px !important;
                    margin: 0 !important;
                    border-radius: 4px !important;
                    border: 1px solid #ddd !important;
                    height: auto !important;
                    min-height: 0 !important;
                }
                
                .format-roll-universal .m-label, 
                .format-roll-universal .m-lbl {
                    font-size: 9px !important;
                    background: #f7f7f7 !important;
                    padding: 2px !important;
                    border-radius: 2px;
                    line-height: 1.2 !important;
                    display: block !important;
                }
                
                .format-roll-universal .m-val, 
                .format-roll-universal .m-num {
                    font-size: 12px !important;
                    font-weight: 900 !important;
                    margin-top: 2px !important;
                    display: block !important;
                }
                
                /* Stack order card / thermal header on roll formats if cramped */
                .format-roll-universal .header {
                    display: flex !important;
                    flex-direction: row !important;
                    justify-content: space-between !important;
                    align-items: center !important;
                    gap: 6px !important;
                    width: 100% !important;
                }
                
                .paper-size-58mm .header {
                    flex-direction: column !important; /* Stack vertically on very narrow 58mm rolls */
                    align-items: center !important;
                    text-align: center !important;
                    gap: 4px !important;
                }
                
                .paper-size-58mm .shop-info {
                    align-items: center !important;
                    text-align: center !important;
                    padding-left: 0 !important;
                }
                
                .paper-size-58mm .logo-wrap {
                    justify-content: center !important;
                    margin: 4px 0 !important;
                }
                
                /* Ensure tables auto-adjust width and prevent columns from overflowing the roll paper boundary */
                .format-roll-universal table {
                    width: 100% !important;
                    table-layout: fixed !important;
                    border-collapse: collapse !important;
                }
                
                .format-roll-universal th, 
                .format-roll-universal td {
                    font-size: 10px !important;
                    padding: 3px 2px !important;
                    overflow: visible !important;
                    text-overflow: clip !important;
                }
                
                .paper-size-58mm th, 
                .paper-size-58mm td {
                    font-size: 8px !important;
                    padding: 2px 1px !important;
                }
                
                /* Stable absolute font sizes on thermal roll formats to prevent oversized headings wrapping excessively */
                .format-roll-universal h1 { font-size: 15px !important; }
                .format-roll-universal h2 { font-size: 13px !important; }
                .format-roll-universal h3 { font-size: 11px !important; }
                
                .paper-size-58mm h1 { font-size: 12px !important; }
                .paper-size-58mm h2 { font-size: 10px !important; }
                .paper-size-58mm h3 { font-size: 9px !important; }
                
                /* Control size of QR codes and barcode images on roll papers to keep them within boundaries */
                .format-roll-universal .qr-img,
                .format-roll-universal .qr-box img,
                .format-roll-universal .qr-box {
                    max-width: 75px !important;
                    max-height: 75px !important;
                    margin: 4px auto !important;
                }
                
                .paper-size-58mm .qr-img,
                .paper-size-58mm .qr-box img,
                .paper-size-58mm .qr-box {
                    max-width: 60px !important;
                    max-height: 60px !important;
                }
                
                .format-roll-universal img,
                .format-roll-universal .img-box,
                .format-roll-universal .img-box img {
                    max-width: 100% !important;
                    height: auto !important;
                    object-fit: contain !important;
                }
                
                .format-roll-universal .img-box {
                    height: auto !important;
                    min-height: 0 !important;
                    border: 1px solid #ddd !important;
                }

                /* 2. Overrides for A5 Format (148mm) */
                .format-a5-universal body {
                    width: 100% !important;
                    max-width: 100% !important;
                    height: auto !important;
                    min-height: 0 !important;
                    overflow: visible !important;
                }
                
                .format-a5-universal .container,
                .format-a5-universal .print-page {
                    width: 100% !important;
                    height: auto !important;
                    max-width: 100% !important;
                    max-height: none !important;
                    overflow: visible !important;
                }
                
                .format-a5-universal .measurements-grid,
                .format-a5-universal .m-grid {
                    grid-template-columns: repeat(3, 1fr) !important; /* Standard robust 3 columns */
                    gap: 2mm !important;
                }
                
                /* 3. Overrides for A4 Format (210mm) */
                .format-a4-universal body {
                    width: 100% !important;
                    max-width: 100% !important;
                    height: auto !important;
                    min-height: 0 !important;
                    overflow: visible !important;
                }
                
                .format-a4-universal .container,
                .format-a4-universal .print-page {
                    width: 100% !important;
                    height: auto !important;
                    max-width: 100% !important;
                    max-height: none !important;
                    overflow: visible !important;
                }
                
                .format-a4-universal .measurements-grid,
                .format-a4-universal .m-grid {
                    grid-template-columns: repeat(4, 1fr) !important; /* Spread elegantly into 4 spacious columns */
                    gap: 3mm !important;
                }
                
                .format-a4-universal .m-val,
                .format-a4-universal .m-num {
                    font-size: 16px !important;
                    font-weight: 900 !important;
                }
                
                .format-a4-universal .m-label,
                .format-a4-universal .m-lbl {
                    font-size: 11px !important;
                    padding: 3px !important;
                }
                
                .format-a4-universal .qr-img,
                .format-a4-universal .qr-box img {
                    max-width: 100px !important;
                    max-height: 100px !important;
                }

                 /* 3. Overrides for compact LABEL formats (never lock max-height or clip text) */
                ${isBarcodeDoc ? `
                .format-label-universal body,
                .paper-size-50x30 body,
                .paper-size-40x25 body,
                .paper-size-38x25 body {
                    width: 100% !important;
                    height: auto !important;
                    max-height: none !important;
                    padding: ${dims.isSheet ? "6mm" : "0"} !important;
                    margin: 0 !important;
                    overflow: visible !important;
                }
                ` : `
                .format-label-universal body,
                .paper-size-50x30 body,
                .paper-size-40x25 body,
                .paper-size-38x25 body {
                    width: 100% !important;
                    height: auto !important;
                    max-height: none !important;
                    padding: 0 !important;
                    margin: 0 !important;
                    overflow: visible !important;
                }
                .format-label-universal .label-card,
                .format-label-universal .label-container,
                .format-label-universal .label-layout,
                .format-label-universal .barcode-printing-container,
                .format-label-universal .container,
                .paper-size-50x30 .label-card,
                .paper-size-40x25 .label-card,
                .paper-size-38x25 .label-card,
                .paper-size-roll-50 .label-card,
                .paper-size-roll_50 .label-card {
                    width: 100% !important;
                    height: auto !important;
                    max-height: none !important;
                    padding-top: ${barcodeGap}mm !important;
                    padding-bottom: max(5px, ${dims.padBottomMm}mm) !important;
                    padding-left: ${sideMargins} !important;
                    padding-right: ${sideMargins} !important;
                    margin: 0 !important;
                    box-sizing: border-box !important;
                    overflow: visible !important;
                }
                .barcode-wrap, .custom-linear-barcode-mid {
                    padding-bottom: 1px !important;
                }
                `}

                @media print {
                    html, body, p, span, td, th, div, pre, a, label, strong, b, em, small, li, ul, ol,
                    h1, h2, h3, h4, h5, h6, table, thead, tbody, tr,
                    .field-value, .amount-value, .notes-value, .code-text,
                    .shop-title, .shop-name, .shop-desc, .shop-info,
                    .doc-title, .title, .order-title, .item-name,
                    .row, .t-row, .total-row, .footer-text, .linear-meta,
                    .m-label, .m-lbl, .m-val, .m-num, .m-value,
                    .label-card, .container, .print-page, .receipt-container, .thermal-receipt, .doc-container {
                        overflow: visible !important;
                        overflow-x: visible !important;
                        overflow-y: visible !important;
                        text-overflow: clip !important;
                    }
                    ${!isBarcodeDoc ? `
                    html {
                        margin: 0mm !important;
                        padding: 0mm !important;
                        height: auto !important;
                    }
                    body {
                        margin-top: ${marginTopMm}mm !important;
                        padding-top: 0mm !important;
                        margin-bottom: ${marginBottomMm}mm !important;
                        padding-bottom: ${bodyPadding} !important;
                        height: auto !important;
                    }
                    .format-roll-universal .container,
                    .format-roll-universal .print-page,
                    .paper-size-80mm .container,
                    .paper-size-80mm .print-page,
                    .paper-size-58mm .container,
                    .paper-size-58mm .print-page,
                    .receipt-container,
                    .thermal-receipt {
                        margin-top: 0mm !important;
                        padding-top: 0mm !important;
                        margin-bottom: 0mm !important;
                        padding-bottom: 0mm !important;
                    }
                    ` : `
                    html, body {
                        margin: 0mm !important;
                        padding: ${dims.isSheet ? "6mm" : "0mm"} !important;
                        height: auto !important;
                        max-height: none !important;
                    }
                    `}
                }
            `;

        if (isBarcodeDoc) {
          wrapBarcodeWordSpacingInDocument(doc);
          fitBarcodeCardsInDocument(doc, dims);
        }
        applyDigitShapingToDocument(doc, getActiveDigitStyle(appSettings?.numberFormatStyle));

        let resizeTimer: ReturnType<typeof setTimeout> | undefined;
        if (isRoll || isBarcodeDoc) {
          resizeTimer = setTimeout(() => {
            if (iframeRef.current && iframeRef.current.contentDocument) {
              const liveDoc = iframeRef.current.contentDocument;
              if (isBarcodeDoc) {
                wrapBarcodeWordSpacingInDocument(liveDoc);
                fitBarcodeCardsInDocument(liveDoc, dims);
              }
              applyDigitShapingToDocument(liveDoc, getActiveDigitStyle(appSettings?.numberFormatStyle));
              const body = liveDoc.body;
              const minSinglePx = isBarcodeDoc ? Math.ceil(dims.labelHeightMm * 3.7795275591) : 120;
              iframeRef.current.style.height = Math.max(minSinglePx, body.scrollHeight + 8) + "px";
            }
          }, 180);
        } else {
          iframeRef.current.style.height = "100%";
        }
        return () => {
          if (resizeTimer) clearTimeout(resizeTimer);
        };
      }
    }
  }, [isOpen, htmlContent, paperSize, customW, customH, marginTopMm, marginBottomMm, autoCut, appSettings?.numberFormatStyle]);

  // Direct printing effect
  useEffect(() => {
    if (isOpen && isDirectPrintMode && iframeRef.current) {
      const timer = setTimeout(async () => {
        try {
          await handlePrintRef.current();
        } catch (err) {
          console.error("Auto direct print failed:", err);
          onClose();
        }
      }, 500); // 500ms gives ample time for QR/JsBarcode & windowConfig state sync in the iframe
      return () => clearTimeout(timer);
    }
  }, [isOpen, isDirectPrintMode, htmlContent, windowContext]);

  const handlePointerDown = (e: any) => {
    if (e.touches && e.touches.length === 2) {
      isDragging.current = false;
      const dist = Math.hypot(
        e.touches[0].clientX - e.touches[1].clientX,
        e.touches[0].clientY - e.touches[1].clientY,
      );
      setInitialDist(dist);
      setInitialZoom(zoom);
      return;
    }
    isDragging.current = true;
    lastMousePos.current = {
      x: e.clientX || e.touches?.[0].clientX,
      y: e.clientY || e.touches?.[0].clientY,
    };
    if (containerRef.current) containerRef.current.style.cursor = "grabbing";
  };

  const clampPan = (newX: number, newY: number, currentZoom: number) => {
    if (!containerRef.current) return { x: newX, y: newY };
    const container = containerRef.current;
    const content = container.children[0] as HTMLElement;
    if (!content) return { x: newX, y: newY };

    const containerW = container.clientWidth;
    const containerH = container.clientHeight;

    // content dimensions
    const contentW = content.offsetWidth * currentZoom;
    const contentH = content.offsetHeight * currentZoom;

    let allowedX = 0;
    let allowedY = 0;

    if (contentW > containerW) {
      const maxX = (contentW - containerW) / 2;
      allowedX = Math.max(-maxX, Math.min(maxX, newX));
    }

    if (contentH > containerH) {
      const maxY = (contentH - containerH) / 2;
      allowedY = Math.max(-maxY, Math.min(maxY, newY));
    }

    return { x: allowedX, y: allowedY };
  };

  const handlePointerMove = (e: any) => {
    if (e.touches && e.touches.length === 2 && initialDist !== null) {
      const dist = Math.hypot(
        e.touches[0].clientX - e.touches[1].clientX,
        e.touches[0].clientY - e.touches[1].clientY,
      );
      const zoomFactor = dist / initialDist;
      const newZoom = Math.min(10, Math.max(0.1, initialZoom * zoomFactor));
      setZoom(newZoom);

      // Also allow panning while pinching
      if (lastMousePos.current.x !== 0) {
        const centerX = (e.touches[0].clientX + e.touches[1].clientX) / 2;
        const centerY = (e.touches[0].clientY + e.touches[1].clientY) / 2;
        const deltaX = centerX - lastMousePos.current.x;
        const deltaY = centerY - lastMousePos.current.y;
        setPan((prev) => clampPan(prev.x + deltaX, prev.y + deltaY, newZoom));
        lastMousePos.current = { x: centerX, y: centerY };
      } else {
        lastMousePos.current = {
          x: (e.touches[0].clientX + e.touches[1].clientX) / 2,
          y: (e.touches[0].clientY + e.touches[1].clientY) / 2,
        };
      }
      return;
    }

    if (!isDragging.current) return;
    const clientX = e.clientX || e.touches?.[0].clientX;
    const clientY = e.clientY || e.touches?.[0].clientY;
    const deltaX = clientX - lastMousePos.current.x;
    const deltaY = clientY - lastMousePos.current.y;
    setPan((prev) => clampPan(prev.x + deltaX, prev.y + deltaY, zoom));
    lastMousePos.current = { x: clientX, y: clientY };
  };

  const handlePointerUp = () => {
    isDragging.current = false;
    setInitialDist(null);
    lastMousePos.current = { x: 0, y: 0 };
    if (containerRef.current) containerRef.current.style.cursor = "grab";
  };

  const getContainerStyle = () => {
    const config = PAPER_CONFIG[paperSize] || PAPER_CONFIG["A4"];
    const labelCount = (htmlContent?.match(/class=["'][^"']*label-card/gi) || []).length;
    const isBarcodeDoc = getDocumentCategory() === "barcode" || labelCount > 0;
    const dims = resolveLabelDimensions(paperSize, customW, customH, appSettings, marginTopMm, marginBottomMm);
    const width = isBarcodeDoc
      ? `${dims.widthMm}mm`
      : paperSize === "custom"
      ? `${customW}mm`
      : config.width;
    let height = isBarcodeDoc
      ? `${dims.labelHeightMm}mm`
      : paperSize === "custom"
      ? `${customH}mm`
      : config.height;
    const isFlexible = Boolean(config.isRoll || dims.isContinuousRoll || labelCount > 1 || paperSize === "custom");
    if (isFlexible) height = "auto";
    return { width, height, isFlexible };
  };

  if (!isOpen) return null;
  const containerStyle = getContainerStyle();

  const modalNode = (
    <div 
      className={
        isDirectPrintMode
          ? "fixed inset-0 z-[-9999] bg-transparent pointer-events-none opacity-0 overflow-hidden"
          : "fixed inset-0 z-[100] bg-slate-900/95 backdrop-blur-md flex flex-col animate-fade-in"
      }
      style={isDirectPrintMode ? { left: "-99999px", top: "-99999px", width: "100vw", height: "100vh" } : undefined}
    >
      <div 
        className="bg-slate-900 border-b border-slate-700 px-2 sm:px-3 py-2 pt-[calc(0.5rem+env(safe-area-inset-top))] text-white shadow-xl z-20 shrink-0"
        title={title}
      >
        <div className="w-full flex items-center justify-between gap-1.5 sm:gap-2 overflow-x-auto no-scrollbar">
          {/* الجانب الأيمن: زر الإغلاق، الإجراءات المخصصة، مقاس الورق (أيقونة فقط)، وأدوات العرض (أيقونات فقط) */}
          <div className="flex items-center gap-1.5 sm:gap-2 flex-shrink-0">
            <button
              onClick={onClose}
              className="w-10 h-10 text-slate-300 hover:text-white hover:bg-slate-800 rounded-lg flex items-center justify-center transition active:scale-95 shrink-0"
              title="إغلاق المعاينة"
            >
              <X size={20} />
            </button>

            {customActions}

            {/* مقاس الورق - أيقونة فقط مع حفظ تلقائي كافتراضي */}
            <div className="relative flex items-center">
              <div
                className="w-10 h-10 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-600 hover:border-amber-500/50 text-amber-400 flex items-center justify-center transition active:scale-95 cursor-pointer shrink-0 shadow-xs relative"
                title={`مقاس الورق: ${PAPER_CONFIG[paperSize]?.name || paperSize} (انقر للتغيير)`}
              >
                {PAPER_CONFIG[paperSize]?.icon ? (
                  React.createElement(PAPER_CONFIG[paperSize].icon, {
                    size: 18,
                    className: "text-amber-400 shrink-0",
                  })
                ) : (
                  <FileText size={18} className="text-amber-400 shrink-0" />
                )}

                <select
                  value={paperSize}
                  onChange={(e) => handlePaperSizeChange(e.target.value)}
                  className="absolute inset-0 opacity-0 w-full h-full cursor-pointer z-10"
                  title={`مقاس الورق: ${PAPER_CONFIG[paperSize]?.name || paperSize}`}
                >
                  {Object.keys(PAPER_CONFIG).map((s) => (
                    <option key={s} value={s} className="bg-slate-800 text-white text-xs">
                      {PAPER_CONFIG[s].name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {paperSize === "custom" && (
              <div className="flex items-center gap-1 bg-slate-800 p-1 rounded-lg border border-slate-600">
                <input
                  type="number"
                  value={customW}
                  onChange={(e) => handleCustomDimensionChange("w", e.target.value)}
                  className="w-10 bg-slate-700/60 rounded text-center text-xs text-white outline-none font-bold py-0.5"
                  placeholder="W"
                  title="العرض بالمليمتر"
                />
                <span className="text-slate-400 text-[10px]">x</span>
                <input
                  type="number"
                  value={customH}
                  onChange={(e) => handleCustomDimensionChange("h", e.target.value)}
                  className="w-10 bg-slate-700/60 rounded text-center text-xs text-white outline-none font-bold py-0.5"
                  placeholder="H"
                  title="الارتفاع بالمليمتر"
                />
                <span className="text-slate-400 text-[10px] pr-1">mm</span>
              </div>
            )}

            {/* زر إعدادات وهوامش الطباعة المخصصة لهذه النافذة */}
            <button
              onClick={() => setShowMarginControls((prev) => !prev)}
              className={`w-10 h-10 rounded-lg flex items-center justify-center transition active:scale-95 shrink-0 ${
                showMarginControls
                  ? "bg-amber-600 text-white shadow-md shadow-amber-600/30"
                  : "bg-slate-800 hover:bg-slate-700 border border-slate-600 text-amber-400"
              }`}
              title="ضبط هوامش بداية ونهاية الورقة وقطع الورق لهذه النافذة"
            >
              <SlidersHorizontal size={18} />
            </button>

            {/* أدوات التكبير والتصغير والتدوير - أيقونات فقط بدون كلمة تدوير وبدون 100% */}
            <div className="flex bg-slate-800 rounded-lg p-0.5 border border-slate-700 items-center h-10">
              <button
                onClick={() => {
                  const newZoom = Math.max(0.3, zoom - 0.2);
                  setZoom(newZoom);
                  setPan((prev) => clampPan(prev.x, prev.y, newZoom));
                }}
                className="w-8 h-8 flex items-center justify-center hover:bg-slate-700 text-slate-300 rounded transition"
                title="تصغير"
              >
                <ZoomOut size={16} />
              </button>
              <button
                onClick={() => {
                  const newZoom = Math.min(4, zoom + 0.2);
                  setZoom(newZoom);
                  setPan((prev) => clampPan(prev.x, prev.y, newZoom));
                }}
                className="w-8 h-8 flex items-center justify-center hover:bg-slate-700 text-slate-300 rounded transition"
                title="تكبير"
              >
                <ZoomIn size={16} />
              </button>
              <button
                onClick={handleResetZoomAndPan}
                className="w-8 h-8 flex items-center justify-center hover:bg-slate-700 text-amber-400 hover:text-white rounded transition border-r border-l border-slate-700 mx-0.5"
                title="إعادة ضبط الملاءمة والتكبير 100%"
              >
                <Maximize size={16} />
              </button>
              <button
                onClick={() => setRotation((prev) => (prev + 90) % 360)}
                className="w-8 h-8 flex items-center justify-center hover:bg-slate-700 text-slate-300 hover:text-white rounded transition"
                title={`تدوير الاتجاه 90 درجة ${rotation > 0 ? `(${rotation}°)` : ''}`}
              >
                <RotateCw size={16} />
              </button>
            </div>
          </div>

          {/* الجانب الأيسر: الحفظ والمشاركة والطباعة - أيقونات فقط */}
          <div className="flex items-center gap-1.5 sm:gap-2 flex-shrink-0">
            <button
              onClick={handleDownloadImage}
              disabled={isSavingImage}
              className={`w-10 h-10 rounded-lg shadow-md flex items-center justify-center transition active:scale-95 shrink-0 ${isSavedSuccess ? "bg-green-600 text-white" : "bg-slate-800 hover:bg-slate-700 border border-slate-600 text-white"}`}
              title="حفظ الصورة"
            >
              {isSavingImage ? (
                <Loader2 size={18} className="animate-spin" />
              ) : isSavedSuccess ? (
                <Check size={18} />
              ) : (
                <Download size={18} />
              )}
            </button>
            <button
              onClick={handleShareImage}
              disabled={isSharingImage}
              className="bg-blue-600 hover:bg-blue-700 text-white w-10 h-10 rounded-lg shadow-md flex items-center justify-center transition active:scale-95 disabled:opacity-50 shrink-0"
              title="مشاركة الصورة"
            >
              {isSharingImage ? (
                <Loader2 size={18} className="animate-spin" />
              ) : (
                <Share2 size={18} />
              )}
            </button>
            <button
              onClick={handlePrint}
              disabled={isPrinting}
              className="bg-amber-600 hover:bg-amber-700 text-white w-10 h-10 rounded-lg shadow-md flex items-center justify-center transition active:scale-95 disabled:opacity-75 shrink-0"
              title="طباعة"
            >
              {isPrinting ? (
                <Loader2 size={20} className="animate-spin" />
              ) : Capacitor.isNativePlatform() &&
                mobilePrintMethod === "rawbt" ? (
                <Bluetooth size={20} />
              ) : (
                <Printer size={20} />
              )}
            </button>
          </div>
        </div>
      </div>

      {/* شريط ضبط هوامش البداية والنهاية والقطع للنافذة المفتوحة */}
      {showMarginControls && (
        <div className="bg-slate-800/95 border-b border-slate-700 px-3 py-2 text-white flex flex-wrap items-center justify-between gap-2.5 text-xs backdrop-blur-md z-30 animate-fade-in shadow-lg">
          <div className="flex items-center gap-2">
            <span className="font-bold text-amber-400">
              إعدادات ({resolvedContext.categoryLabel}):
            </span>
            <span className="text-[11px] text-slate-300 font-mono bg-slate-900/70 px-2 py-0.5 rounded border border-slate-700">
              {resolvedContext.contextKey}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {/* هامش البداية */}
            <div className="flex items-center gap-1.5 bg-slate-900/80 px-2.5 py-1 rounded-lg border border-slate-700">
              <span className="text-slate-300 font-medium">هامش البداية:</span>
              <button
                type="button"
                onClick={() => handleMarginTopChange(marginTopMm - 1)}
                className="w-5 h-5 flex items-center justify-center bg-slate-800 hover:bg-slate-700 rounded text-slate-200 font-bold"
                title="إنقاص هامش البداية"
              >
                -
              </button>
              <span className="font-mono font-bold text-amber-300 min-w-[28px] text-center">
                {marginTopMm}mm
              </span>
              <button
                type="button"
                onClick={() => handleMarginTopChange(marginTopMm + 1)}
                className="w-5 h-5 flex items-center justify-center bg-slate-800 hover:bg-slate-700 rounded text-slate-200 font-bold"
                title="زيادة هامش البداية"
              >
                +
              </button>
            </div>

            {/* هامش النهاية / الفاصل */}
            <div className="flex items-center gap-1.5 bg-slate-900/80 px-2.5 py-1 rounded-lg border border-slate-700">
              <span className="text-slate-300 font-medium">
                {resolvedContext.category === "barcode" ? "فاصل الملصق:" : "تغذية النهاية:"}
              </span>
              <button
                type="button"
                onClick={() => handleMarginBottomChange(marginBottomMm - 1)}
                className="w-5 h-5 flex items-center justify-center bg-slate-800 hover:bg-slate-700 rounded text-slate-200 font-bold"
                title="إنقاص هامش النهاية"
              >
                -
              </button>
              <span className="font-mono font-bold text-amber-300 min-w-[28px] text-center">
                {marginBottomMm}mm
              </span>
              <button
                type="button"
                onClick={() => handleMarginBottomChange(marginBottomMm + 1)}
                className="w-5 h-5 flex items-center justify-center bg-slate-800 hover:bg-slate-700 rounded text-slate-200 font-bold"
                title="زيادة هامش النهاية"
              >
                +
              </button>
            </div>

            {/* قطع الورق */}
            {(resolvedContext.category === "invoice_thermal" || PAPER_CONFIG[paperSize]?.isRoll) && (
              <button
                type="button"
                onClick={() => handleAutoCutToggle(!autoCut)}
                className={`flex items-center gap-1 px-2.5 py-1 rounded-lg border transition cursor-pointer ${
                  autoCut
                    ? "bg-emerald-600/30 text-emerald-300 border-emerald-500/50"
                    : "bg-slate-900 text-slate-400 border-slate-700"
                }`}
                title="تفعيل/تعطيل قطع الورق التلقائي بعد انتهاء الطباعة"
              >
                <Scissors size={13} className={autoCut ? "text-emerald-400" : "text-slate-500"} />
                <span>قطع الورق: {autoCut ? "مفعّل" : "معطّل"}</span>
              </button>
            )}

            {/* طباعة كل ملصق باركود منفصل (كل ورقة لوحدها) */}
            {resolvedContext.category === "barcode" && (
              <button
                type="button"
                onClick={() => handleSeparateLabelsToggle(!separateLabels)}
                className={`flex items-center gap-1 px-2.5 py-1 rounded-lg border transition cursor-pointer ${
                  separateLabels
                    ? "bg-emerald-600/30 text-emerald-300 border-emerald-500/50"
                    : "bg-slate-900 text-slate-400 border-slate-700"
                }`}
                title="طباعة كل ملصق باركود كصفحة/ورقة مستقلة لمنع تداخل الأوراق على الرول الحراري"
              >
                <Sticker size={13} className={separateLabels ? "text-emerald-400" : "text-slate-500"} />
                <span>كل ملصق منفصل: {separateLabels ? "مفعّل" : "معطّل"}</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* Toast confirmation when default paper size is saved */}
      {saveSuccessToast && (
        <div className="absolute top-28 left-1/2 -translate-x-1/2 z-50 bg-emerald-600/95 text-white px-4 py-2.5 rounded-2xl shadow-2xl text-xs sm:text-sm font-black flex items-center gap-2 border border-emerald-400/50 backdrop-blur-md animate-fade-in pointer-events-none transition-all">
          <Check size={18} className="text-emerald-200 shrink-0" />
          <span>{saveSuccessToast}</span>
        </div>
      )}
      <div
        ref={containerRef}
        className="flex-1 overflow-hidden bg-slate-950 relative cursor-grab touch-none flex items-center justify-center"
        onMouseDown={handlePointerDown}
        onMouseMove={handlePointerMove}
        onMouseUp={handlePointerUp}
        onMouseLeave={handlePointerUp}
        onTouchStart={(e) => {
          handleDoubleTapOrClick();
          handlePointerDown(e);
        }}
        onTouchMove={handlePointerMove}
        onTouchEnd={handlePointerUp}
        onDoubleClick={handleResetZoomAndPan}
      >
        <div
          className="bg-white shadow-2xl transition-transform duration-75 select-none origin-center"
          style={{
            width: containerStyle.width,
            height: containerStyle.isFlexible ? "auto" : containerStyle.height,
            minHeight: containerStyle.isFlexible
              ? "50px"
              : containerStyle.height,
            minWidth: containerStyle.width,
            transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom}) rotate(${rotation}deg)`,
            overflow: "visible",
          }}
        >
          <iframe
            ref={iframeRef}
            className="w-full h-full border-0 block pointer-events-none"
            style={{ minHeight: "100%" }}
            title="Print Preview"
          />
        </div>
      </div>
    </div>
  );

  if (typeof document !== "undefined" && document.body) {
    return createPortal(modalNode, document.body);
  }

  return modalNode;
};

export default PrintPreviewModal;
