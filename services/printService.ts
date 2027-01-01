import { Capacitor } from "@capacitor/core";
import { Filesystem, Directory, Encoding } from "@capacitor/filesystem";
import { Share } from "@capacitor/share";
import html2canvas from "html2canvas";
import printJS from "print-js";
import { useAppStore } from "../store/useAppStore";
import {
  sendRawBytesToPrinter,
  convertDataUrlToEscPosBuffer,
  convertDataUrlToTsplBuffer,
  convertDataUrlToCpclBuffer,
  convertDataUrlToStarBuffer,
  isBluetoothConnected,
  getRememberedBluetoothPrinterName,
  hydrateSavedBluetoothPrinterFromNative,
  isKnownEscPosReceiptPrinterName,
  isKnownTsplLabelPrinterName,
} from "./directPrinterService";
import {
  isElectron,
  getIpcRenderer,
  utf8ToBase64,
  getNativeBackgroundNotificationsPlugin,
  getNativeIosBridgePlugin,
} from "./platformService";
import { formatArabicError } from "./errorHelper";
import { generatePrintBlackLogoDataUrl } from "./logoMaskService";
import { resolveLabelDimensions, ResolvedLabelDimensions, fitBarcodeCardsInDocument } from "./printPaperSizeService";
import {
  PRINT_GOOGLE_FONTS_URL,
  resolveFontFamily,
  wrapBarcodeWordSpacingInDocument,
  wrapBarcodeWordSpacingInHtml,
} from "./printStylesHelper";
import {
  applyDigitShapingToDocument,
  applyDigitShapingToHtml,
  getActiveDigitStyle,
} from "./digitShapingService";

export interface PrintOptions {
  title: string;
  content: string; // HTML content
  imageUrl?: string; // Optional image version for better thermal compatibility
  imageUrls?: string[]; // Optional per-sticker raster images for multi-label rolls
  paperSize?: "A4" | "A5" | "80mm" | "58mm" | "50x30" | "40x25" | "38x25" | "roll_50" | "custom" | string;
  width?: string; // e.g. "50mm"
  height?: string; // e.g. "30mm"
  printerName?: string;
  silent?: boolean;
  printMethod?: "system" | "rawbt" | "web_bluetooth"; // 'rawbt' للطابعات الحرارية و 'system' لطباعة النظام
  windowContext?: string;
  feedMarginTopMm?: number; // هامش بداية الورقة
  feedMarginBottomMm?: number; // هامش نهاية الورقة والتغذية
  autoCut?: boolean;
  bypassSystemDialog?: boolean; // تجاوز نافذة طباعة النظام تماماً
  separateLabels?: boolean; // طباعة كل ملصق باركود كصفحة/أمر مستقل لمنع تداخل الأوراق
}

export interface DetailedPrintError {
  type: "bluetooth_disconnected" | "printer_disconnected" | "paper_out_or_jam" | "user_cancelled" | "general_failure";
  title: string;
  message: string;
  suggestion: string;
  rawError?: string;
}

export const classifyPrintError = (err: any, defaultContext?: string): DetailedPrintError => {
  const rawMessage = String(err?.message || err?.error || err || "").trim();
  const errStr = rawMessage.toLowerCase();
  const errName = String(err?.name || "").toLowerCase();

  // 1. User cancelled action
  if (
    errStr.includes("cancelled") ||
    errStr.includes("canceled") ||
    errStr.includes("notfounderror") ||
    errStr === "cancelled" ||
    errStr.includes("تم إلغاء الاتصال") ||
    errStr.includes("تم إلغاء اختيار") ||
    errStr.includes("تم إلغاء إعادة الاتصال") ||
    errStr.includes("لم يتم اختيار أي جهاز") ||
    err?.code === 8
  ) {
    return {
      type: "user_cancelled",
      title: "إلغاء عملية الطباعة",
      message: "تم إلغاء اختيار جهاز البلوتوث أو شاشة الطباعة بواسطة المستخدم.",
      suggestion: "يمكنك إعادة محاولة الطباعة واختيار الجهاز المطلوب في أي وقت.",
      rawError: errStr,
    };
  }

  // 2. Bluetooth disconnection / Bluetooth off / Missing pairing / Permissions
  if (
    errStr.includes("bluetooth") ||
    errStr.includes("gatt") ||
    errStr.includes("disconnected") ||
    errStr.includes("connection lost") ||
    errStr.includes("out of range") ||
    errStr.includes("service unavailable") ||
    errStr.includes("بلوتوث") ||
    errStr.includes("اقتران") ||
    errStr.includes("مقترنة") ||
    errName.includes("networkerror")
  ) {
    const hasSpecificArabicReason = /[\u0600-\u06FF]/.test(rawMessage) &&
      (errStr.includes("صلاحية") ||
        errStr.includes("تفعيل البلوتوث") ||
        errStr.includes("مقترنة") ||
        errStr.includes("غير مدعوم"));

    return {
      type: "bluetooth_disconnected",
      title: "تنبيه اتصال طابعة البلوتوث",
      message: hasSpecificArabicReason
        ? rawMessage
        : "تعذر التواصل مع طابعة البلوتوث بسبب إيقاف البلوتوث أو إغلاق الطابعة أو خروجها عن المدى.",
      suggestion:
        "1. تأكد من تشغيل البلوتوث على الجهاز وتشغيل الطابعة وقربها.\n2. تأكد من إقران الطابعة ومنح صلاحية البلوتوث للتطبيق، ثم أعد المحاولة مباشرة دون الحاجة لإلغاء الحفظ.",
      rawError: errStr,
    };
  }

  // 3. Printer / USB / Network Disconnection
  if (
    errStr.includes("usb") ||
    errStr.includes("serial") ||
    errStr.includes("port") ||
    errStr.includes("cable") ||
    errStr.includes("network") ||
    errStr.includes("ip") ||
    errStr.includes("unreachable") ||
    errStr.includes("offline") ||
    errStr.includes("timeout") ||
    errStr.includes("failed to fetch") ||
    errStr.includes("طابعة غير متصلة") ||
    errStr.includes("منفذ") ||
    errStr.includes("طابعة الشبكة") ||
    errStr.includes("مهلة الاتصال")
  ) {
    const hasSpecificArabicReason = /[\u0600-\u06FF]/.test(rawMessage) &&
      (errStr.includes("نافذة المعاينة") ||
        errStr.includes("مشغول حالياً") ||
        errStr.includes("غير مدعوم") ||
        errStr.includes("عنوان"));

    return {
      type: "printer_disconnected",
      title: "الطابعة غير متصلة أو متوقفة",
      message: hasSpecificArabicReason
        ? rawMessage
        : "تعذر الوصول إلى الطابعة المطلوبة عبر منفذ USB أو عنوان IP الشبكي.",
      suggestion:
        "1. تأكد من تشغيل الطابعة وتوصيل كابل USB بإحكام.\n2. في طابعات الشبكة، افحص عنوان الـ IP والتأكد من الاتصال بنفس شبكة الـ Wi-Fi.",
      rawError: errStr,
    };
  }

  // 4. Paper out or Jam
  if (
    errStr.includes("paper") ||
    errStr.includes("jam") ||
    errStr.includes("cover") ||
    errStr.includes("busy") ||
    errStr.includes("الورق") ||
    errStr.includes("غطاء")
  ) {
    return {
      type: "paper_out_or_jam",
      title: "تنبيه ورق الطابعة / انحشار الورق",
      message: "الرجاء التأكد من وجود رول الورق/الباركود وعدم فتح غطاء الطابعة.",
      suggestion: "افحص درج الورق بالكامل، تأكد من غلق الباب بإحكام ثم أعد المحاولة.",
      rawError: errStr,
    };
  }

  // 5. General failure (never leak raw English DOMException text to users)
  const translatedMessage = formatArabicError(
    rawMessage,
    "فشل الاتصال بالطابعة أو معالجة المستند."
  );

  return {
    type: "general_failure",
    title: "فشل إرسال أمر الطباعة",
    message: defaultContext || translatedMessage,
    suggestion: "أعد تشغيل الطابعة، وتأكد من صلاحيات الطباعة وتطبيق الخدمة (مثل RawBT أو طابعة النظام).",
    rawError: errStr,
  };
};

export const showPrintErrorDialog = (err: any, fallbackMessage?: string) => {
  const classified = classifyPrintError(err, fallbackMessage);

  // Skip showing full red dialogs on simple user cancellations
  if (classified.type === "user_cancelled") return;

  useAppStore.getState().showDialog({
    title: classified.title,
    message: `${classified.message}\n\n💡 الحل المقترح:\n${classified.suggestion}`,
    variant: "danger",
  });
};


const compileStylesToString = (): string => {
  let cssText = "";
  try {
    // 1. Copy text of existing <style> tags (such as Google fonts, custom inline styles, tailwind injected styles)
    Array.from(document.querySelectorAll("style")).forEach((el) => {
      if (el.id === "dynamic-print-settings" || el.id === "compiled-parent-styles" || el.id === "parent-compiled-css" || el.id === "cloned-parent-compiled-css") return;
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

const escapeRegExp = (str: string) => {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
};

/**
 * دالة لتحويل الروابط المحلية الخاصة بـ Capacitor أو الصور الافتراضية
 * في كود الـ HTML إلى صيغة Base64 أو SVG لضمان طباعتها بشكل صحيح في كل المنصات.
 */
const replaceLocalPathsWithBase64 = async (html: string): Promise<string> => {
  if (!html) return html;
  let processedHtml = html;

  // 1. البحث عن مسارات صور الملابس المحلية وملفات الـ Capacitor
  // واستبدالها بالـ Base64 الفعلي من نظام الملفات
  const matches: { fullUrl: string; relativePath: string }[] = [];
  const localMatchRegex = /src=["']((?:_capacitor_file_|file|cdvfile):\/\/\/.*?(Andrew_Media\/IMG_[a-zA-Z0-9_\-]+\.jpg)|Andrew_Media\/IMG_[a-zA-Z0-9_\-]+\.jpg)["']/gi;
  
  let match;
  while ((match = localMatchRegex.exec(html)) !== null) {
    const fullUrl = match[1];
    const pathMatch = fullUrl.match(/(Andrew_Media\/IMG_[a-zA-Z0-9_\-]+\.jpg)/i);
    const relativePath = pathMatch ? pathMatch[1] : fullUrl;
    if (relativePath.startsWith("Andrew_Media/")) {
      matches.push({ fullUrl, relativePath });
    }
  }

  // معالجة كل المسارات المكتشفة وتضمينها
  for (const item of matches) {
    try {
      if (Capacitor.isNativePlatform()) {
        const result = await Filesystem.readFile({
          path: item.relativePath,
          directory: Directory.Documents,
        });
        const base64Data = typeof result.data === "string" ? result.data : "";
        if (base64Data) {
          const mimeType = "image/jpeg";
          const base64Url = base64Data.startsWith("data:") ? base64Data : `data:${mimeType};base64,${base64Data}`;
          processedHtml = processedHtml.replace(new RegExp(escapeRegExp(item.fullUrl), "g"), base64Url);
        }
      } else if (isElectron()) {
        const ipcRenderer = getIpcRenderer();
        if (ipcRenderer) {
          const fileName = item.relativePath.replace("Andrew_Media/", "");
          const base64Data = await ipcRenderer.invoke("read-image-base64", { name: fileName });
          if (base64Data) {
            const base64Url = `data:image/jpeg;base64,${base64Data}`;
            processedHtml = processedHtml.replace(new RegExp(escapeRegExp(item.fullUrl), "g"), base64Url);
          }
        }
      }
    } catch (err) {
      console.error("Failed to inline local image path to print HTML:", err);
    }
  }

  return processedHtml;
};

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

/**
 * Trims excess blank/white space from top and bottom of a canvas.
 * Prevents thermal and label printers from feeding/wasting blank paper before or after printing.
 */
export const trimCanvasVerticalWhitespace = (canvas: HTMLCanvasElement): HTMLCanvasElement => {
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return canvas;

  const width = canvas.width;
  const height = canvas.height;
  if (width <= 0 || height <= 0) return canvas;

  try {
    const imgData = ctx.getImageData(0, 0, width, height);
    const data = imgData.data;

    // Scan from top to find first row with ink/pixels
    let firstRow = 0;
    let foundFirst = false;

    for (let y = 0; y < height; y++) {
      const rowOffset = y * width * 4;
      for (let x = 0; x < width; x++) {
        const idx = rowOffset + x * 4;
        const a = data[idx + 3];
        // If not transparent and not white (luminance < 240)
        if (a > 20) {
          const r = data[idx];
          const g = data[idx + 1];
          const b = data[idx + 2];
          if (r < 240 || g < 240 || b < 240) {
            firstRow = y;
            foundFirst = true;
            break;
          }
        }
      }
      if (foundFirst) break;
    }

    // If completely blank, return original
    if (!foundFirst) return canvas;

    // Scan from bottom to find last row with ink/pixels
    let lastRow = height - 1;
    let foundLast = false;

    for (let y = height - 1; y >= firstRow; y--) {
      const rowOffset = y * width * 4;
      for (let x = 0; x < width; x++) {
        const idx = rowOffset + x * 4;
        const a = data[idx + 3];
        if (a > 20) {
          const r = data[idx];
          const g = data[idx + 1];
          const b = data[idx + 2];
          if (r < 240 || g < 240 || b < 240) {
            lastRow = y;
            foundLast = true;
            break;
          }
        }
      }
      if (foundLast) break;
    }

    // Only crop if there is blank space at top (> 2px) or bottom
    if (firstRow > 2 || lastRow < height - 4) {
      // Keep a tiny 2px top padding so text doesn't touch the blade
      const cropY = Math.max(0, firstRow - 2);
      const cropH = Math.min(height - cropY, (lastRow - cropY) + 4);

      const trimmedCanvas = document.createElement("canvas");
      trimmedCanvas.width = width;
      trimmedCanvas.height = cropH;
      const trimmedCtx = trimmedCanvas.getContext("2d");
      if (trimmedCtx) {
        trimmedCtx.fillStyle = "#ffffff";
        trimmedCtx.fillRect(0, 0, width, cropH);
        trimmedCtx.drawImage(
          canvas,
          0, cropY, width, cropH,
          0, 0, width, cropH
        );
        return trimmedCanvas;
      }
    }
  } catch (err) {
    console.warn("Could not trim canvas whitespace:", err);
  }

  return canvas;
};

/**
 * دالة مساعدة لتحويل الـ HTML إلى صورة عالية الدقة
 * تستخدم خصيصاً عند الطباعة الحرارية المباشرة لضمان عدم طباعة نصوص أو رموز مشوهة
 */
export const renderHtmlToImage = async (
  html: string,
  width = "80mm",
  fixedHeightMm?: number,
  labelDimsForFit?: ResolvedLabelDimensions
): Promise<string | null> => {
  try {
    if (typeof document === "undefined") return null;

    const iframe = document.createElement("iframe");
    iframe.style.position = "fixed";
    iframe.style.top = "0";
    iframe.style.left = "0";
    let mmWidth = labelDimsForFit?.widthMm || 80; // default
    if (!labelDimsForFit) {
      if (width.includes("mm")) {
        mmWidth = parseFloat(width);
      } else if (width.includes("x")) {
        mmWidth = parseFloat(width.split("x")[0]);
      } else if (!isNaN(parseFloat(width))) {
        mmWidth = parseFloat(width);
      }
    }
    const widthPx = Math.max(80, Math.round(mmWidth * 3.7795275591));
    const fixedHeightPx =
      typeof fixedHeightMm === "number" && fixedHeightMm > 0
        ? Math.round(fixedHeightMm * 3.7795275591)
        : 0;
    iframe.style.width = `${widthPx}px`;
    iframe.style.height = fixedHeightPx > 0 ? `${fixedHeightPx}px` : "5000px";
    iframe.style.opacity = "0.01";
    iframe.style.pointerEvents = "none";
    iframe.style.zIndex = "-999999";
    document.body.appendChild(iframe);

    const doc = iframe.contentDocument || iframe.contentWindow?.document;
    if (!doc) {
      document.body.removeChild(iframe);
      return null;
    }

    doc.open();
    doc.write(html);
    doc.close();
    if (doc.documentElement) {
      doc.documentElement.setAttribute("data-capture-mode", "true");
    }

    // Convert any logo images in the document to solid black pixels
    await convertToBlackLogo(doc);

    // Copy all styles and stylesheets from the parent window BEFORE template styles so print templates retain priority
    if (doc.head) {
      try {
        const compiledStyleNode = doc.createElement("style");
        compiledStyleNode.id = "parent-compiled-css";
        compiledStyleNode.textContent = compileStylesToString();
        doc.head.insertBefore(compiledStyleNode, doc.head.firstChild);
      } catch (e) {
        console.warn("Could not copy style element to print iframe:", e);
      }
    }

    // Inject base font and rendering CSS (only import remote Google Fonts when online so offline Android WebView never stalls or swaps mid-capture)
    const isOnlineForFonts = typeof navigator === "undefined" || navigator.onLine !== false;
    const fontStyleEl = doc.createElement("style");
    fontStyleEl.textContent = `
      ${isOnlineForFonts ? `@import url('${PRINT_GOOGLE_FONTS_URL}');` : ""}
      
      *, *::before, *::after {
        letter-spacing: normal !important;
        font-variant-ligatures: normal !important;
        text-rendering: auto !important;
        box-sizing: border-box !important;
      }
      html, body {
        letter-spacing: normal !important;
        word-spacing: normal !important;
        margin: 0 !important;
        padding: 0 !important;
        height: auto !important;
        overflow: visible !important;
        overflow-x: visible !important;
        overflow-y: visible !important;
        background: #ffffff !important;
        direction: rtl !important;
      }
      .label-card .field-value, .label-card .notes-value, .label-card .qr-name, .label-card .name-text {
        white-space: normal !important;
        letter-spacing: normal !important;
        word-spacing: 0.06em !important;
      }
      .label-card .amount-value, .label-card .qr-price, .label-card .price-text {
        letter-spacing: normal !important;
        word-spacing: 0.16em !important;
      }
      .field-value:not(.label-card .field-value),
      .notes-value:not(.label-card .notes-value),
      .qr-name:not(.label-card .qr-name),
      .name-text:not(.label-card .name-text) {
        white-space: pre-wrap !important;
        letter-spacing: normal !important;
        word-spacing: 0.14em !important;
      }
      p, span, td, th, div, pre, a, label, strong, b, em, small, li, ul, ol,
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
      body > div[style*="visibility: hidden"] img,
      body > div[style*="visibility:hidden"] img {
        display: inline !important;
      }
      img, svg, canvas {
        max-width: 100% !important;
      }
    `;
    if (doc.head) {
      doc.head.appendChild(fontStyleEl);
    }

    if (doc.fonts?.ready) {
      await Promise.race([
        doc.fonts.ready.catch(() => {}),
        new Promise((r) => setTimeout(r, 1200)),
      ]);
    }

    // Wait for any images inside the iframe to load (with 2s timeout so offline PWA never stalls)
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
        new Promise((r) => setTimeout(r, 2000)),
      ]);
    }
    await new Promise((r) => setTimeout(r, 160));

    const body = doc.body;
    body.style.width = `${widthPx}px`;
    body.style.maxWidth = `${widthPx}px`;
    body.style.margin = "0";
    body.style.padding = "0";
    body.dir = body.dir || "rtl";
    doc.documentElement.dir = doc.documentElement.dir || "rtl";
    doc.documentElement.setAttribute("data-capture-mode", "true");

    // Ensure barcode words have explicit spacing before measuring card fit and rasterizing
    if (doc.querySelector(".label-card, .barcode-printing-container")) {
      wrapBarcodeWordSpacingInDocument(doc);
    }

    // Apply active numeral shaping across all printed text while preserving barcodes/QR/URLs
    applyDigitShapingToDocument(doc, getActiveDigitStyle());

    // Fit barcode cards inside exact sticker height before capture (never hides overflowing text)
    if (labelDimsForFit && doc.querySelector(".label-card, .barcode-printing-container")) {
      fitBarcodeCardsInDocument(doc, labelDimsForFit);
    }

    const measuredHeight = Math.max(
      body.scrollHeight || 0,
      body.offsetHeight || 0,
      doc.documentElement.scrollHeight || 0,
      doc.documentElement.offsetHeight || 0,
      100
    );
    const contentHeight = fixedHeightPx > 0 ? fixedHeightPx : measuredHeight;
    iframe.style.height = `${contentHeight}px`;

    const isFixedLabelPre =
      fixedHeightPx > 0 ||
      width.includes("x") ||
      width === "50x30" ||
      width === "40x25" ||
      width === "38x25" ||
      html.includes("label-card");
    const captureScale = isFixedLabelPre ? 4 : 3;

    const canvas = await html2canvas(body, {
      scale: captureScale,
      useCORS: true,
      logging: false,
      backgroundColor: "#ffffff",
      width: widthPx,
      height: contentHeight,
      windowWidth: widthPx,
      windowHeight: contentHeight,
      scrollX: 0,
      scrollY: 0,
      onclone: (clonedDoc) => {
        if (clonedDoc.documentElement) {
          clonedDoc.documentElement.dir = doc.documentElement.dir || "rtl";
          clonedDoc.documentElement.lang = doc.documentElement.lang || "ar";
          clonedDoc.documentElement.className = doc.documentElement.className;
          clonedDoc.documentElement.setAttribute("data-capture-mode", "true");
          const htmlStyle = doc.documentElement.getAttribute("style");
          if (htmlStyle) {
            clonedDoc.documentElement.setAttribute("style", htmlStyle);
          }
          clonedDoc.documentElement.style.width = `${widthPx}px`;
          clonedDoc.documentElement.style.backgroundColor = "#ffffff";
          clonedDoc.documentElement.style.overflow = "visible";
          if (fixedHeightPx > 0) {
            clonedDoc.documentElement.style.height = `${fixedHeightPx}px`;
            clonedDoc.documentElement.style.maxHeight = `${fixedHeightPx}px`;
          }
        }

        if (clonedDoc.body) {
          clonedDoc.body.className = body.className;
          clonedDoc.body.dir = body.dir || "rtl";
          const bodyStyle = body.getAttribute("style");
          if (bodyStyle) {
            clonedDoc.body.setAttribute("style", bodyStyle);
          }
          clonedDoc.body.style.width = `${widthPx}px`;
          clonedDoc.body.style.maxWidth = `${widthPx}px`;
          clonedDoc.body.style.minWidth = `${widthPx}px`;
          clonedDoc.body.style.margin = "0";
          clonedDoc.body.style.backgroundColor = "#ffffff";
          clonedDoc.body.style.overflow = "visible";
          if (fixedHeightPx > 0) {
            clonedDoc.body.style.height = `${fixedHeightPx}px`;
            clonedDoc.body.style.maxHeight = `${fixedHeightPx}px`;
          }
        }

        // Inject parent compiled styles FIRST so template styles and dynamic print rules always take precedence
        if (clonedDoc.head) {
          try {
            const compiledStyleNode = clonedDoc.createElement("style");
            compiledStyleNode.id = "cloned-parent-compiled-css";
            compiledStyleNode.textContent = compileStylesToString();
            clonedDoc.head.appendChild(compiledStyleNode);
          } catch (e) {
            console.warn("Could not copy parent style element to print clone:", e);
          }
        }

        // Copy ALL style and link elements from the document head AFTER parent styles
        if (doc.head && clonedDoc.head) {
          Array.from(doc.head.querySelectorAll("style, link")).forEach((el) => {
            if ((el as HTMLElement).id === "parent-compiled-css") return;
            try {
              clonedDoc.head.appendChild(el.cloneNode(true));
            } catch (e) {
              console.warn("Could not copy style element to print iframe clone:", e);
            }
          });
        }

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

        // Lock single label-card height if rendering an isolated sticker while preserving overflow visible on all text
        if (fixedHeightPx > 0) {
          clonedDoc.querySelectorAll(".label-card").forEach((el: any) => {
            el.style.setProperty("height", `${fixedHeightPx}px`, "important");
            el.style.setProperty("min-height", `${fixedHeightPx}px`, "important");
            el.style.setProperty("max-height", `${fixedHeightPx}px`, "important");
            el.style.setProperty("margin-bottom", "0px", "important");
            el.style.setProperty("border-bottom", "none", "important");
          });
        }

        // Ensure no element clips or overflows text inside the rasterized clone
        clonedDoc.querySelectorAll("p, span, td, th, div, pre, a, label, h1, h2, h3, h4, h5, h6, .label-card, .container, .print-page, .receipt-container, .thermal-receipt, .doc-container").forEach((el: any) => {
          el.style.setProperty("overflow", "visible", "important");
          el.style.setProperty("overflow-x", "visible", "important");
          el.style.setProperty("overflow-y", "visible", "important");
          el.style.setProperty("text-overflow", "clip", "important");
        });

        // Guarantee visible word spacing between Arabic names inside html2canvas v1.4.1
        wrapBarcodeWordSpacingInDocument(clonedDoc);
        // Apply active numeral shaping to cloned raster document
        applyDigitShapingToDocument(clonedDoc, getActiveDigitStyle());
      },
    });

    const isFixedLabel =
      fixedHeightPx > 0 ||
      width.includes("x") ||
      width === "50x30" ||
      width === "40x25" ||
      width === "38x25" ||
      html.includes("label-card");
    const isContinuousThermalRoll =
      !isFixedLabel &&
      (width.includes("80") ||
        width.includes("58") ||
        width.includes("roll")) &&
      !/A4|A5/i.test(width);

    let finalCanvas = isContinuousThermalRoll ? trimCanvasVerticalWhitespace(canvas) : canvas;

    // Normalize isolated sticker canvas to exact millimeter 3x pixel bounds so multi-label thermal rolls never accumulate 1px vertical drift
    if (fixedHeightPx > 0 && typeof fixedHeightMm === "number" && fixedHeightMm > 0) {
      const exactW = Math.max(80, Math.round(mmWidth * 3.7795275591 * 3));
      const exactH = Math.max(40, Math.round(fixedHeightMm * 3.7795275591 * 3));
      const normalized = document.createElement("canvas");
      normalized.width = exactW;
      normalized.height = exactH;
      const nCtx = normalized.getContext("2d");
      if (nCtx) {
        nCtx.fillStyle = "#ffffff";
        nCtx.fillRect(0, 0, exactW, exactH);
        nCtx.imageSmoothingEnabled = true;
        nCtx.imageSmoothingQuality = "high";
        const fitScale = Math.min(1, exactW / finalCanvas.width, exactH / finalCanvas.height);
        const drawW = Math.round(finalCanvas.width * fitScale);
        const drawH = Math.round(finalCanvas.height * fitScale);
        const drawX = Math.max(0, Math.round((exactW - drawW) / 2));
        const drawY = Math.max(0, Math.round((exactH - drawH) / 2));
        nCtx.drawImage(finalCanvas, drawX, drawY, drawW, drawH);
        finalCanvas = normalized;
      }
    }

    const dataUrl = finalCanvas.toDataURL("image/png");
    if (document.body.contains(iframe)) {
      document.body.removeChild(iframe);
    }
    return dataUrl;
  } catch (err) {
    console.error("renderHtmlToImage failed:", err);
    return null;
  }
};

export const renderBarcodeCardsIndividually = async (
  htmlContent: string,
  dims: ResolvedLabelDimensions
): Promise<string[]> => {
  if (typeof DOMParser === "undefined" || dims.isSheet) return [];
  try {
    const parsedDoc = new DOMParser().parseFromString(htmlContent, "text/html");
    const cardNodes = Array.from(parsedDoc.querySelectorAll(".label-card"));
    if (cardNodes.length <= 1) return [];

    const headHtml = parsedDoc.head?.innerHTML || "";
    const htmlClass = parsedDoc.documentElement?.className || "";
    const htmlDir = parsedDoc.documentElement?.getAttribute("dir") || "rtl";
    const bodyClass = parsedDoc.body?.className || "";
    const cardImages: string[] = [];

    for (const cardNode of cardNodes) {
      const singleCardHtml = `<!DOCTYPE html><html lang="ar" dir="${htmlDir}" data-capture-mode="true" class="${htmlClass}"><head>${headHtml}<style>html,body{margin:0!important;padding:0!important;width:${dims.widthMm}mm!important;min-height:${dims.labelHeightMm}mm!important;height:${dims.labelHeightMm}mm!important;}.label-card{margin:0 auto!important;border-bottom:none!important;}</style></head><body class="${bodyClass}">${cardNode.outerHTML}</body></html>`;
      const cardImg = await renderHtmlToImage(
        singleCardHtml,
        `${dims.widthMm}x${dims.labelHeightMm}`,
        dims.labelHeightMm,
        dims
      );
      if (cardImg) {
        cardImages.push(cardImg);
      }
    }
    return cardImages;
  } catch (err) {
    console.warn("renderBarcodeCardsIndividually failed:", err);
    return [];
  }
};

export const compositeStackedLabelImages = async (
  cardImages: string[],
  gapPx = 22,
  drawCutLine = false
): Promise<string | null> => {
  if (cardImages.length === 0) return null;
  if (cardImages.length === 1) return cardImages[0];
  try {
    const loadedImgs = await Promise.all(
      cardImages.map(
        (src) =>
          new Promise<HTMLImageElement>((resolve, reject) => {
            const im = new Image();
            im.onload = () => resolve(im);
            im.onerror = reject;
            im.src = src;
          })
      )
    );
    const maxW = Math.max(...loadedImgs.map((i) => i.naturalWidth || i.width || 300));
    const totalH =
      loadedImgs.reduce((sum, i) => sum + (i.naturalHeight || i.height || 120), 0) +
      Math.max(0, loadedImgs.length - 1) * gapPx;

    const canvas = document.createElement("canvas");
    canvas.width = maxW;
    canvas.height = totalH;
    const ctx = canvas.getContext("2d");
    if (!ctx) return cardImages[0];

    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, maxW, totalH);

    let y = 0;
    loadedImgs.forEach((im, idx) => {
      const w = im.naturalWidth || im.width;
      const h = im.naturalHeight || im.height;
      const x = Math.max(0, Math.round((maxW - w) / 2));
      ctx.drawImage(im, x, y, w, h);
      y += h;
      if (idx < loadedImgs.length - 1) {
        if (drawCutLine) {
          ctx.save();
          ctx.strokeStyle = "#94a3b8";
          ctx.lineWidth = 2;
          ctx.setLineDash([10, 8]);
          const lineY = Math.round(y + gapPx / 2);
          ctx.beginPath();
          ctx.moveTo(8, lineY);
          ctx.lineTo(maxW - 8, lineY);
          ctx.stroke();
          ctx.restore();
        }
        y += gapPx;
      }
    });

    return canvas.toDataURL("image/png");
  } catch (err) {
    console.warn("compositeStackedLabelImages failed:", err);
    return cardImages[0];
  }
};

const buildPaginatedLabelPagesHtml = (
  cardImages: string[],
  widthMm: number,
  heightMm: number,
  title?: string
): string => {
  const safeTitle = (title || "طباعة ملصقات").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const pages = cardImages
    .map(
      (imgSrc, idx) =>
        `<div class="label-page" style="${
          idx < cardImages.length - 1
            ? "page-break-after:always;break-after:page;"
            : "page-break-after:auto;break-after:auto;"
        }"><img src="${imgSrc}" alt="label-${idx + 1}" /></div>`
    )
    .join("");
  return `<!DOCTYPE html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><title>${safeTitle}</title><style>
    @page { size: ${widthMm}mm ${heightMm}mm; margin: 0mm !important; }
    @media print {
      @page { size: ${widthMm}mm ${heightMm}mm; margin: 0mm !important; }
      html, body { margin: 0 !important; padding: 0 !important; width: ${widthMm}mm !important; height: auto !important; background: #fff !important; }
    }
    * { box-sizing: border-box !important; margin: 0; padding: 0; }
    html, body { margin: 0 !important; padding: 0 !important; width: ${widthMm}mm !important; background: #fff !important; }
    .label-page {
      width: ${widthMm}mm !important;
      height: ${heightMm}mm !important;
      margin: 0 !important;
      padding: 0 !important;
      overflow: hidden !important;
      display: flex !important;
      align-items: center !important;
      justify-content: center !important;
      page-break-inside: avoid !important;
      break-inside: avoid !important;
    }
    .label-page img {
      width: 100% !important;
      height: 100% !important;
      max-width: 100% !important;
      max-height: 100% !important;
      object-fit: contain !important;
      display: block !important;
      image-rendering: -webkit-optimize-contrast !important;
      image-rendering: crisp-edges !important;
    }
  </style></head><body>${pages}</body></html>`;
};

let printQueue: (() => Promise<void>)[] = [];
let isPrintingQueueActive = false;

const processPrintQueue = async () => {
  if (isPrintingQueueActive || printQueue.length === 0) return;
  isPrintingQueueActive = true;
  const nextJob = printQueue.shift();
  if (nextJob) {
    try {
      await nextJob();
    } catch (err) {
      console.error("Print Queue Job Error:", err);
    }
  }
  // Wait 800ms between print jobs to ensure browser print dialogs, printJS iframes, and printer buffers don't collide
  await new Promise((r) => setTimeout(r, 800));
  isPrintingQueueActive = false;
  processPrintQueue();
};

let lastPrintJobTimestamp = 0;
let lastPrintJobKey = "";

export const printDocument = async (options: PrintOptions): Promise<void> => {
  const now = Date.now();
  const jobKey = (options.title || "") + "_" + (options.paperSize || "") + "_" + (options.content?.slice(0, 80) || "");
  
  // Prevent duplicate accidental print invocations within 1500ms with identical content
  if (lastPrintJobKey && lastPrintJobKey === jobKey && now - lastPrintJobTimestamp < 1500) {
    console.warn("Prevented duplicate print execution for:", options.title);
    return;
  }
  lastPrintJobTimestamp = now;
  lastPrintJobKey = jobKey;

  return new Promise((resolve, reject) => {
    printQueue.push(async () => {
      try {
        await executePrintDocument(options);
        resolve();
      } catch (err) {
        reject(err);
      }
    });
    processPrintQueue();
  });
};

const executePrintDocument = async (options: PrintOptions) => {
  console.log("Printing...", options.paperSize);

  const initialPaper = options.paperSize || useAppStore.getState().settings?.defaultPaperSize || "58mm";
  if (initialPaper !== "A4" && initialPaper !== "A5") {
    const localPort =
      typeof localStorage !== "undefined" ? localStorage.getItem("andrew_direct_port_type") : null;
    const hasLocalBt =
      typeof localStorage !== "undefined" &&
      Boolean(
        localStorage.getItem("andrew_bluetooth_device_name") ||
          localStorage.getItem("andrew_bluetooth_device_id") ||
          localStorage.getItem("andrew_printer_mac")
      );
    if (!hasLocalBt && (!localPort || localPort === "web_bluetooth")) {
      await hydrateSavedBluetoothPrinterFromNative().catch(() => null);
    }
  }

  const settings = useAppStore.getState().settings;
  const isAndroid =
    /Android/i.test(navigator.userAgent) ||
    (Capacitor.isNativePlatform() && Capacitor.getPlatform() === "android");

  // Detect document category upfront so dedicated printer profiles (Barcode / Thermal Receipt / A4-A5 Document) apply cleanly
  const preliminaryPaper = options.paperSize || settings?.defaultPaperSize || "58mm";
  const preliminaryHasLabelCards = /class=["'][^"']*label-card/i.test(options.content || "");
  const isBarcodePaperSize =
    preliminaryPaper === "50x30" ||
    preliminaryPaper === "40x25" ||
    preliminaryPaper === "38x25" ||
    preliminaryPaper === "roll_50" ||
    preliminaryPaper === "custom" ||
    /\d+\s*x\s*\d+/i.test(preliminaryPaper);
  const isPreliminaryDocSheet = preliminaryPaper === "A4" || preliminaryPaper === "A5";
  const isPreliminaryBarcodeJob =
    (!isPreliminaryDocSheet && (isBarcodePaperSize || preliminaryHasLabelCards)) ||
    Boolean(options.windowContext?.includes("barcode"));
  const isPreliminaryThermalReceipt =
    !isPreliminaryDocSheet &&
    !isPreliminaryBarcodeJob &&
    (preliminaryPaper === "80mm" || preliminaryPaper === "58mm");

  // Resolve active connection & driver profile by job type (cascade barcode -> thermal -> global when 'inherit')
  const useBarcodeConnection =
    isPreliminaryBarcodeJob &&
    settings?.barcodeConnectionMode &&
    settings.barcodeConnectionMode !== "inherit";
  const barcodeInheritsThermal =
    isPreliminaryBarcodeJob && !useBarcodeConnection;
  const useThermalConnection =
    (isPreliminaryThermalReceipt || barcodeInheritsThermal) &&
    settings?.thermalConnectionMode &&
    settings.thermalConnectionMode !== "inherit";

  const resolvedPortType = useBarcodeConnection
    ? settings!.barcodeConnectionMode!
    : useThermalConnection
      ? settings!.thermalConnectionMode!
      : settings?.directPortType;

  const resolvedPrinterName =
    options.printerName ||
    (useBarcodeConnection ? settings?.barcodePrinterName : undefined) ||
    (useThermalConnection || barcodeInheritsThermal ? settings?.thermalPrinterName : undefined) ||
    (isPreliminaryDocSheet ? settings?.documentPrinterName : undefined) ||
    settings?.selectedPrinter;

  const resolvedIpAddress = useBarcodeConnection
    ? settings?.barcodeIpAddress || settings?.thermalIpAddress || settings?.printerIpAddress
    : useThermalConnection
      ? settings?.thermalIpAddress || settings?.printerIpAddress
      : settings?.printerIpAddress;

  const resolvedPortNumber = useBarcodeConnection
    ? settings?.barcodePortNumber || settings?.thermalPortNumber || settings?.printerPortNumber
    : useThermalConnection
      ? settings?.thermalPortNumber || settings?.printerPortNumber
      : settings?.printerPortNumber;

  const resolvedBaudRate = useBarcodeConnection
    ? Number(settings?.barcodeBaudRate) || Number(settings?.thermalBaudRate) || Number(settings?.printerPortNumber) || 9600
    : useThermalConnection
      ? Number(settings?.thermalBaudRate) || Number(settings?.printerPortNumber) || 9600
      : Number(settings?.printerPortNumber) || 9600;

  const resolvedMacAddress = useBarcodeConnection
    ? settings?.barcodeMacAddress || settings?.thermalMacAddress || settings?.printerMacAddress
    : useThermalConnection
      ? settings?.thermalMacAddress || settings?.printerMacAddress
      : settings?.printerMacAddress;

  // Always honor category driver selection regardless of 'inherit' connection mode
  const rememberedBtName = getRememberedBluetoothPrinterName();
  const effectiveHardwareName =
    resolvedPrinterName || resolvedMacAddress || rememberedBtName;

  let resolvedDriver: "escpos" | "tspl" | "cpcl" | "star" = isPreliminaryBarcodeJob
    ? settings?.barcodeDriverType ||
      settings?.thermalDriverType ||
      settings?.printerDriverType ||
      "escpos"
    : isPreliminaryThermalReceipt
      ? settings?.thermalDriverType || settings?.printerDriverType || "escpos"
      : settings?.printerDriverType || "escpos";

  // Safety guard: prevent raw TSPL ("SIZE / GAP / BITMAP ...") commands from printing garbage text/symbols on ESC/POS receipt printers
  if (
    resolvedDriver === "tspl" &&
    !isKnownTsplLabelPrinterName(effectiveHardwareName) &&
    isKnownEscPosReceiptPrinterName(effectiveHardwareName)
  ) {
    console.warn(
      `[PrintService] Auto-switching TSPL -> ESC/POS for receipt printer "${effectiveHardwareName}".`
    );
    resolvedDriver = "escpos";
  }

  const explicitDirectPort = resolvedPortType;
  const localExplicitPort =
    typeof localStorage !== "undefined"
      ? localStorage.getItem("andrew_direct_port_type")
      : null;
  const isStaleSystemDefault =
    explicitDirectPort === "system" &&
    !useBarcodeConnection &&
    !(useThermalConnection && settings?.thermalConnectionMode === "system") &&
    localExplicitPort !== "system" &&
    (localExplicitPort === "web_bluetooth" ||
      settings?.printerConnectionType === "bluetooth");

  const hasExplicitNonBluetoothPort =
    (!isStaleSystemDefault && explicitDirectPort === "system") ||
    explicitDirectPort === "web_serial" ||
    explicitDirectPort === "web_usb" ||
    explicitDirectPort === "network_ip" ||
    explicitDirectPort === "rawbt";

  // Check if a Bluetooth printer has been saved / paired before (unless active printer profile explicitly chose wired/network/system)
  const hasSavedBluetoothPrinter =
    !hasExplicitNonBluetoothPort &&
    !isPreliminaryDocSheet &&
    !!(
      explicitDirectPort === "web_bluetooth" ||
      settings?.printerConnectionType === "bluetooth" ||
      Boolean(resolvedMacAddress) ||
      (typeof localStorage !== "undefined" &&
        (localStorage.getItem("andrew_bluetooth_device_id") ||
          localStorage.getItem("andrew_bluetooth_device_name") ||
          localStorage.getItem("andrew_printer_mac") ||
          localExplicitPort === "web_bluetooth"))
    );

  // تحديد أسلوب الطباعة بدقة: احترام الطابعة المقترنة واختيار المستخدم الصريح
  let printMethod: "system" | "rawbt" | "web_bluetooth" = "system";
  if (isPreliminaryDocSheet) {
    printMethod = "system";
  } else if (options.printMethod === "web_bluetooth") {
    printMethod = "web_bluetooth";
  } else if (options.printMethod === "rawbt") {
    printMethod = "rawbt";
  } else if (explicitDirectPort === "rawbt") {
    printMethod = "rawbt";
  } else if (hasSavedBluetoothPrinter && options.printMethod !== "system") {
    printMethod = "web_bluetooth";
  } else if (options.printMethod) {
    printMethod = options.printMethod;
  } else if (hasExplicitNonBluetoothPort) {
    printMethod = "system";
  } else if (
    isAndroid &&
    (settings?.printerConnectionType === "bluetooth" ||
      settings?.printerConnectionType === "usb")
  ) {
    printMethod = "rawbt";
  } else {
    printMethod = "system";
  }

  // إذا كنا على جهاز كمبيوتر مكتبي (Desktop/Browser) وليس أندرويد، نضمن عدم استخدام RawBT لأن RawBT تطبيق أندرويد فقط
  if (!isAndroid && printMethod === "rawbt") {
    printMethod = hasSavedBluetoothPrinter ? "web_bluetooth" : "system";
  }

  // تجهيز ومعالجة الـ HTML لتضمين كافة الصور كـ Base64 أو فكتور SVG لمنع ظهور صور مكسورة أو أكواد غريبة
  const rawHtmlContent = await replaceLocalPathsWithBase64(options.content);

  // Compile and inject parent styles at the start of <head> so template-specific print rules keep precedence
  const parentStylesText = compileStylesToString();
  let finalHtmlContent = rawHtmlContent;
  if (parentStylesText) {
    const styleTag = `<style id="injected-parent-compiled-styles">${parentStylesText}</style>`;
    if (/<head[^>]*>/i.test(finalHtmlContent)) {
      finalHtmlContent = finalHtmlContent.replace(/<head([^>]*)>/i, `<head$1>${styleTag}`);
    } else {
      finalHtmlContent = `<head>${styleTag}</head>${finalHtmlContent}`;
    }
  }

  // Ensure all direct HTML/A4/vector barcode label prints also receive crisp Arabic word spacing
  if (preliminaryHasLabelCards) {
    finalHtmlContent = wrapBarcodeWordSpacingInHtml(finalHtmlContent);
  }

  // Apply active numeral shaping (western 0-9 / eastern ٠-٩) across all print outputs & platforms
  finalHtmlContent = applyDigitShapingToHtml(
    finalHtmlContent,
    getActiveDigitStyle(settings?.numberFormatStyle)
  );

  // الكشف التلقائي عن مقاسات الورق الحراري لضمان رندرة وتوليد الصورة مسبقاً لمنع طباعة رموز غريبة أو نصوص مشوهة
  const paper = options.paperSize || settings?.defaultPaperSize || "58mm";
  const isThermalSize =
    paper === "80mm" ||
    paper === "58mm" ||
    paper === "50x30" ||
    paper === "40x25" ||
    paper === "38x25" ||
    /\d+\s*x\s*\d+/i.test(paper) ||
    paper.includes("roll") ||
    paper === "custom";

  const labelDims = resolveLabelDimensions(
    paper,
    options.width?.replace(/mm/i, "") || "50",
    options.height?.replace(/mm/i, "") || "30",
    settings,
    options.feedMarginTopMm,
    options.feedMarginBottomMm
  );
  const labelCardMatches = finalHtmlContent.match(/class=["'][^"']*label-card/gi) || [];
  const isMultiLabelThermalJob = !labelDims.isSheet && isThermalSize && labelCardMatches.length > 1;

  let cardImages: string[] = Array.isArray(options.imageUrls) ? [...options.imageUrls] : [];
  if (cardImages.length === 0 && isMultiLabelThermalJob) {
    try {
      cardImages = await renderBarcodeCardsIndividually(finalHtmlContent, labelDims);
    } catch (err) {
      console.warn("Could not rasterize individual barcode cards:", err);
    }
  }

  const PX_PER_MM_3X = 3.7795275591 * 3;
  const configuredBarcodeGapMm =
    typeof settings?.tsplBarcodeGap === "number"
      ? Math.max(0, settings.tsplBarcodeGap)
      : 2;

  let finalImageUrl = options.imageUrl;
  if (cardImages.length > 1) {
    const compositeGapMm = labelDims.isContinuousRoll
      ? Math.max(1.5, configuredBarcodeGapMm)
      : configuredBarcodeGapMm;
    finalImageUrl =
      (await compositeStackedLabelImages(
        cardImages,
        Math.round(compositeGapMm * PX_PER_MM_3X),
        labelDims.isContinuousRoll
      )) || finalImageUrl;
  } else if (!finalImageUrl && isThermalSize) {
    try {
      const isSingleCard = labelCardMatches.length === 1 && !labelDims.isSheet;
      finalImageUrl =
        (await renderHtmlToImage(
          finalHtmlContent,
          isSingleCard ? `${labelDims.widthMm}x${labelDims.labelHeightMm}` : (options.width || paper),
          isSingleCard ? labelDims.labelHeightMm : undefined,
          isSingleCard ? labelDims : undefined
        )) || undefined;
    } catch (err) {
      console.warn("Could not auto-generate raster image inside printDocument:", err);
    }
  }

  // --- STRATEGY 0: DIRECT WEB PRINTING (Web Bluetooth, WebSerial, WebUSB/OTG, Network IP) ---
  // Only intercept thermal receipts & labels (or explicit web_bluetooth). Standard A4/A5 reports route to System/OS printer.
  const directPort = resolvedPortType;
  const isBluetoothDirectActive =
    printMethod === "web_bluetooth" ||
    directPort === "web_bluetooth" ||
    (isBluetoothConnected() && !hasExplicitNonBluetoothPort) ||
    (hasSavedBluetoothPrinter && printMethod !== "rawbt" && options.printMethod !== "system");
  const isDirectPortTarget =
    options.printMethod !== "system" &&
    (isBluetoothDirectActive ||
      directPort === "web_serial" ||
      directPort === "web_usb" ||
      directPort === "network_ip");

  const separateLabels =
    options.separateLabels !== undefined
      ? options.separateLabels
      : settings?.barcodeSeparateLabels !== false;

  if (
    isDirectPortTarget &&
    (isThermalSize || options.printMethod === "web_bluetooth")
  ) {
    try {
      if (!finalImageUrl && cardImages.length === 0) {
        finalImageUrl = (await renderHtmlToImage(finalHtmlContent, options.width || paper)) || undefined;
      }
      if (finalImageUrl || cardImages.length > 0) {
        const driver = resolvedDriver;
        const autoCutVal =
          options.autoCut !== undefined
            ? options.autoCut
            : (settings?.rawbtPaperCutOnPdf !== false && settings?.autoCutPaper !== false);
        const feedBottomVal =
          typeof options.feedMarginBottomMm === "number"
            ? options.feedMarginBottomMm
            : (typeof settings?.escposFeedMargin === "number" ? settings.escposFeedMargin : 3);
        const feedTopVal = typeof options.feedMarginTopMm === "number" ? options.feedMarginTopMm : 0;

        const sendOpts = {
          portType: (isBluetoothDirectActive ? "web_bluetooth" : directPort) as
            | "system"
            | "web_bluetooth"
            | "web_serial"
            | "web_usb"
            | "network_ip"
            | "rawbt"
            | undefined,
          ipAddress: resolvedIpAddress,
          portNumber: resolvedPortNumber,
          baudRate: resolvedBaudRate,
          macAddress: resolvedMacAddress,
        };

        const sendChunksPerLabel = cardImages.length > 1 && separateLabels;
        const labelChunks: Uint8Array[] = [];

        if (driver === "tspl" || driver === "cpcl") {
          const wMm = Number(labelDims.widthMm.toFixed(1));
          const hMm = Number(labelDims.labelHeightMm.toFixed(1));
          // Ensure die-cut label rolls keep TSPL gap sensor active (>= 1mm, honoring configured gap)
          const gapMm =
            !labelDims.isContinuousRoll && !labelDims.isSheet
              ? Math.max(1, configuredBarcodeGapMm)
              : configuredBarcodeGapMm;
          const offsetMm = feedTopVal;
          const hwOpts = {
            speed: settings?.printerPrintSpeed,
            density: settings?.printerDensity,
          };

          if (cardImages.length > 1) {
            for (const cardImg of cardImages) {
              const chunk = driver === "cpcl"
                ? await convertDataUrlToCpclBuffer(cardImg, wMm, hMm, hwOpts)
                : await convertDataUrlToTsplBuffer(cardImg, wMm, hMm, gapMm, offsetMm, hwOpts);
              labelChunks.push(chunk);
            }
          } else {
            const singleImg = cardImages[0] || finalImageUrl!;
            labelChunks.push(
              driver === "cpcl"
                ? await convertDataUrlToCpclBuffer(singleImg, wMm, hMm, hwOpts)
                : await convertDataUrlToTsplBuffer(singleImg, wMm, hMm, gapMm, offsetMm, hwOpts)
            );
          }
        } else if (driver === "star") {
          if (cardImages.length > 1) {
            for (let idx = 0; idx < cardImages.length; idx++) {
              const isLast = idx === cardImages.length - 1;
              const chunk = await convertDataUrlToStarBuffer(cardImages[idx], {
                paperWidthMm: `${labelDims.printableWidthMm}x${labelDims.labelHeightMm}`,
                autoCut: isLast ? autoCutVal : ((paper === "58mm" || paper === "80mm") && autoCutVal),
                feedMarginMm: isLast ? feedBottomVal : Math.max(2, configuredBarcodeGapMm),
              });
              labelChunks.push(chunk);
            }
          } else {
            labelChunks.push(
              await convertDataUrlToStarBuffer((cardImages[0] || finalImageUrl)!, {
                paperWidthMm: isMultiLabelThermalJob ? `${labelDims.printableWidthMm}x${labelDims.labelHeightMm}` : (options.paperSize || settings?.defaultPaperSize || "80mm"),
                autoCut: autoCutVal,
                feedMarginMm: feedBottomVal,
              })
            );
          }
        } else {
          if (cardImages.length > 1) {
            for (let idx = 0; idx < cardImages.length; idx++) {
              const isFirst = idx === 0;
              const isLast = idx === cardImages.length - 1;
              const chunk = await convertDataUrlToEscPosBuffer(cardImages[idx], {
                paperWidthMm: `${labelDims.printableWidthMm}x${labelDims.labelHeightMm}`,
                autoCut: isLast ? autoCutVal : ((paper === "58mm" || paper === "80mm") && autoCutVal),
                openDrawer: false,
                feedMarginTopMm: isFirst ? feedTopVal : 0,
                feedMarginMm: isLast ? feedBottomVal : configuredBarcodeGapMm,
                exactFeed: true,
                cutTop: isFirst && settings?.rawbtPaperCutOnFirstPageTop === true,
                trimHeaderFooter: settings?.rawbtPaperTrimHeaderFooter !== false,
                ditheringMode: settings?.rawbtImageDithering,
                graphicsMode: settings?.rawbtGraphicsMode,
              });
              labelChunks.push(chunk);
            }
          } else {
            labelChunks.push(
              await convertDataUrlToEscPosBuffer((cardImages[0] || finalImageUrl)!, {
                paperWidthMm: labelCardMatches.length > 0 ? `${labelDims.printableWidthMm}x${labelDims.labelHeightMm}` : (options.paperSize || settings?.defaultPaperSize || "58mm"),
                autoCut: autoCutVal,
                openDrawer: labelCardMatches.length === 0 && settings?.openCashDrawer !== false,
                feedMarginTopMm: feedTopVal,
                feedMarginMm: feedBottomVal,
                cutTop: settings?.rawbtPaperCutOnFirstPageTop === true,
                trimHeaderFooter: settings?.rawbtPaperTrimHeaderFooter !== false,
                ditheringMode: settings?.rawbtImageDithering,
                graphicsMode: settings?.rawbtGraphicsMode,
              })
            );
          }
        }

        if (sendChunksPerLabel && labelChunks.length > 1) {
          for (let idx = 0; idx < labelChunks.length; idx++) {
            const chunkRes = await sendRawBytesToPrinter(labelChunks[idx], sendOpts);
            if (!chunkRes.success) {
              console.warn("Direct web per-label printing error:", chunkRes.error);
              showPrintErrorDialog(chunkRes.error || "فشل الاتصال المباشر بالطابعة.");
              throw new Error(chunkRes.error || "فشل الاتصال المباشر بالطابعة.");
            }
            if (idx < labelChunks.length - 1) {
              await new Promise((r) => setTimeout(r, 140));
            }
          }
          return;
        } else {
          const totalLen = labelChunks.reduce((sum, c) => sum + c.length, 0);
          const rawBytes = new Uint8Array(totalLen);
          let cursor = 0;
          for (const chunk of labelChunks) {
            rawBytes.set(chunk, cursor);
            cursor += chunk.length;
          }

          const result = await sendRawBytesToPrinter(rawBytes, sendOpts);
          if (result.success) {
            return;
          } else {
            console.warn("Direct web printing error:", result.error);
            showPrintErrorDialog(result.error || "فشل الاتصال المباشر بالطابعة.");
            throw new Error(result.error || "فشل الاتصال المباشر بالطابعة.");
          }
        }
      }
    } catch (err) {
      console.error("Direct Web Printing Error:", err);
      showPrintErrorDialog(err, "فشل الاتصال بالطابعة عبر البلوتوث أو المنافذ المباشرة.");
      throw err;
    }
  }

  // --- STRATEGY 1: ELECTRON (WINDOWS/DESKTOP) ---
  if (isElectron()) {
    try {
      const ipcRenderer = getIpcRenderer();
      if (!ipcRenderer) throw new Error("IPC Renderer not found");

      const targetPrinter =
        !isThermalSize && settings?.documentConnectionMode === "pdf"
          ? "Microsoft Print to PDF"
          : resolvedPrinterName;
      const isSilent =
        Boolean(settings?.enableSilentPrint || settings?.windowsSilentPrint || options.silent);
      const isDocJob = !isThermalSize;
      const docCopies = isDocJob
        ? Math.max(1, Number(settings?.documentCopiesCount ?? settings?.receiptCopiesCount ?? 1))
        : Math.max(1, Number(settings?.receiptCopiesCount ?? 1));
      const electronDuplex =
        settings?.documentDuplexMode === "long_edge"
          ? "longEdge"
          : settings?.documentDuplexMode === "short_edge"
            ? "shortEdge"
            : "simplex";

      const electronPrintRes = await ipcRenderer.invoke("print-html", {
        htmlContent: finalHtmlContent,
        imageUrl: finalImageUrl,
        imageUrls: cardImages.length > 1 ? cardImages : undefined,
        printerName: targetPrinter,
        width: (cardImages.length > 1 || (labelCardMatches.length > 0 && !labelDims.isSheet))
          ? `${labelDims.widthMm}mm`
          : options.width,
        height: (cardImages.length > 1 || (labelCardMatches.length > 0 && !labelDims.isSheet))
          ? `${labelDims.labelHeightMm}mm`
          : options.height,
        silent: isSilent,
        copies: docCopies,
        landscape: isDocJob && settings?.documentOrientation === "landscape",
        color: !isDocJob || settings?.documentColorMode !== "grayscale",
        duplexMode: isDocJob ? electronDuplex : "simplex",
      });
      if (electronPrintRes && electronPrintRes.success === false) {
        throw new Error(electronPrintRes.error || "فشل أمر الطباعة عبر نظام ويندوز.");
      }
      return;
    } catch (e) {
      console.error("Electron Print Error", e);
      showPrintErrorDialog(e, "فشل الاتصال بالطابعة في نسخة الكمبيوتر.");
      throw e;
    }
  }

  // --- STRATEGY 2: RAWBT / DIRECT BLUETOOTH THERMAL PRINTING (Android Thermal Only) ---
  if (printMethod === "rawbt" && (isThermalSize || options.printMethod === "rawbt")) {
    try {
      const targetPrinterId =
        options.printerName ||
        resolvedMacAddress ||
        resolvedPrinterName ||
        settings?.printerMacAddress ||
        settings?.selectedPrinter ||
        (typeof localStorage !== "undefined" ? localStorage.getItem("andrew_printer_mac") : "") ||
        "";

      const printerParam = targetPrinterId
        ? `;S.printer=${encodeURIComponent(targetPrinterId)};S.printer_mac=${encodeURIComponent(targetPrinterId)};S.mac=${encodeURIComponent(targetPrinterId)}`
        : "";
      const schemePrinterParam = targetPrinterId
        ? `&printer=${encodeURIComponent(targetPrinterId)}`
        : "";

      const noAsk = (settings?.rawbtNoAskOpenUrl !== false) || !!targetPrinterId;
      const extraIntentFlags = `${printerParam}${noAsk ? ";S.open=1;B.noask=true;B.autoopen=true" : ""}`;
      const schemeQuery = `?${[
        noAsk ? "noask=1&autoopen=1" : "",
        schemePrinterParam ? schemePrinterParam.replace("&", "") : ""
      ].filter(Boolean).join("&")}`;

      const labelsToSend =
        cardImages.length > 1 && separateLabels
          ? cardImages
          : finalImageUrl
            ? [finalImageUrl]
            : [];

      if (labelsToSend.length > 0) {
        for (let i = 0; i < labelsToSend.length; i++) {
          const cleanPngBase64 = labelsToSend[i].replace(
            /^data:image\/[a-z]+;base64,/,
            "",
          );

          const intentUrl = `intent:data:image/png;base64,${cleanPngBase64}#Intent;scheme=rawbt:data;package=ru.a402d.rawbtprinter${extraIntentFlags};end;`;
          const rawbtSchemeUrl = `rawbt:data:image/png;base64,${cleanPngBase64}${schemeQuery}`;

          const targetUrl = isAndroid ? intentUrl : rawbtSchemeUrl;

          const link = document.createElement("a");
          link.href = targetUrl;
          link.style.display = "none";
          document.body.appendChild(link);
          link.click();

          setTimeout(() => {
            if (document.body.contains(link)) {
              document.body.removeChild(link);
            }
          }, 1000);

          if (isAndroid && labelsToSend.length === 1) {
            setTimeout(() => {
              try {
                window.location.href = rawbtSchemeUrl;
              } catch (err) {
                console.warn("RawBT direct redirect fallback:", err);
              }
            }, 350);
          }

          if (i < labelsToSend.length - 1) {
            await new Promise((r) => setTimeout(r, 950));
          }
        }
        return;
      } else {
        const printAsPrn = settings?.rawbtPrintTxtAsPrn === true;
        let payLoadText = finalHtmlContent;
        if (printAsPrn) {
          const parsedDoc = new DOMParser().parseFromString(finalHtmlContent, "text/html");
          parsedDoc
            .querySelectorAll(".barcode-word, .barcode-ltr-run, .barcode-word-ltr")
            .forEach((spanEl) => {
              if (!spanEl.classList.contains("barcode-word-last")) {
                const next = spanEl.nextSibling;
                if (!next || next.nodeType !== Node.TEXT_NODE || !/^\s+$/.test(next.nodeValue || "")) {
                  spanEl.after(parsedDoc.createTextNode(" "));
                }
              }
            });
          payLoadText = parsedDoc.body?.textContent || finalHtmlContent;
        }

        const base64Data = utf8ToBase64(payLoadText);
        const noAskTxt = settings?.rawbtNoAskOpenUrl === true;
        const extraTxtFlags = noAskTxt ? ";S.open=1;B.noask=true;B.autoopen=true" : "";
        const schemeTxtQuery = noAskTxt ? "?noask=1&autoopen=1" : "";

        const mimeType = printAsPrn ? "text/plain" : "text/html";
        const intentHtmlUrl = `intent:data:${mimeType};base64,${base64Data}#Intent;scheme=rawbt;type=${mimeType};package=ru.a402d.rawbtprinter${extraTxtFlags};end;`;
        const rawbtHtmlUrl = `rawbt:data:${mimeType};base64,${base64Data}${schemeTxtQuery}`;
        const targetUrl = isAndroid ? intentHtmlUrl : rawbtHtmlUrl;

        const link = document.createElement("a");
        link.href = targetUrl;
        link.style.display = "none";
        document.body.appendChild(link);
        link.click();

        setTimeout(() => {
          if (document.body.contains(link)) {
            document.body.removeChild(link);
          }
        }, 1000);
        return;
      }
    } catch (err) {
      console.error("RawBT execution failed:", err);
      showPrintErrorDialog(err, "فشل الاتصال بتطبيق الطباعة RawBT.");
      throw err;
    }
  }

  // --- STRATEGY 3: ANDROID NATIVE PRINT SERVICE & iOS AIRPRINT ---
  if (Capacitor.isNativePlatform()) {
    try {
      if (printMethod === "system" || !isThermalSize) {
        const buildSystemHtml = () => {
          if (cardImages.length > 1) {
            return buildPaginatedLabelPagesHtml(
              cardImages,
              labelDims.widthMm,
              labelDims.labelHeightMm,
              options.title
            );
          }
          if (finalImageUrl) {
            return `<!DOCTYPE html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><style>html, body { margin: 0; padding: 0; background: #fff; width: 100%; height: auto; text-align: center; } img { width: 100%; max-width: 100%; height: auto; display: block; margin: 0 auto; image-rendering: -webkit-optimize-contrast; image-rendering: crisp-edges; }</style></head><body><img src="${finalImageUrl}" /></body></html>`;
          }
          return finalHtmlContent;
        };

        if (Capacitor.getPlatform() === "android" && (window as any).AndroidPrinter) {
          const systemPrintContent = buildSystemHtml();
          const nativePaperSize =
            isMultiLabelThermalJob || (labelCardMatches.length > 0 && !labelDims.isSheet)
              ? `${labelDims.widthMm}x${labelDims.labelHeightMm}`
              : paper;
          (window as any).AndroidPrinter.printHTML(systemPrintContent, options.title, nativePaperSize);
          return;
        }

        if (Capacitor.getPlatform() === "ios") {
          const iosBridge = getNativeIosBridgePlugin();
          if (iosBridge?.printHTML) {
            const systemPrintContent = buildSystemHtml();
            const nativePaperSize =
              isMultiLabelThermalJob || (labelCardMatches.length > 0 && !labelDims.isSheet)
                ? `${labelDims.widthMm}x${labelDims.labelHeightMm}`
                : paper;
            const airPrintRes = await iosBridge.printHTML({
              html: systemPrintContent,
              title: options.title,
              paperSize: nativePaperSize,
            });
            if (airPrintRes?.printed !== undefined) {
              return;
            }
          }
        }
      } else {
        if (
          finalImageUrl &&
          (options.paperSize === "80mm" ||
            options.paperSize === "58mm" ||
            options.paperSize?.includes("x") ||
            options.paperSize === "roll_50" ||
            options.paperSize === "custom")
        ) {
          const base64Data = finalImageUrl.split(",")[1];
          const fileName = `print_img_${Date.now()}.png`;

          const result = await Filesystem.writeFile({
            path: `Andrew_Media/${fileName}`,
            data: base64Data,
            directory: Directory.Documents,
            recursive: true,
          });

          await Share.share({
            title: options.title,
            url: result.uri,
            dialogTitle: "طباعة عبر بلوتوث (صور حرارية)",
          });
          return;
        }

        const fileName = `print_${Date.now()}.html`;
        const result = await Filesystem.writeFile({
          path: `Andrew_Media/${fileName}`,
          data: finalHtmlContent,
          directory: Directory.Documents,
          encoding: Encoding.UTF8,
          recursive: true,
        });

        await Share.share({
          title: options.title,
          url: result.uri,
          dialogTitle: "طريقة الطباعة (HTML / PDF)",
        });
        return;
      }
    } catch (e) {
      console.error("Mobile Print Error", e);
      showPrintErrorDialog(e, "فشل في إرسال أمر الطباعة. يرجى التأكد من صلاحيات الطباعة والتوصيل.");
      return;
    }
  }

  // Only bypass system dialog if explicitly requested for an unhandled direct/RawBT thermal job
  if (options.bypassSystemDialog && printMethod === "rawbt") {
    return;
  }

  // --- STRATEGY 4: WEB BROWSER & iOS SAFARI / PWA AIRPRINT ---
  try {
    const isBarcodeCards = labelCardMatches.length > 0 && !labelDims.isSheet;
    const width = isBarcodeCards
      ? `${labelDims.widthMm}mm`
      : (options.width || (paper === "A4" ? "210mm" : paper === "A5" ? "148mm" : "58mm"));
    const height = isBarcodeCards ? `${labelDims.labelHeightMm}mm` : options.height;
    const isRollPaper =
      !isBarcodeCards &&
      (!height ||
        height === "auto" ||
        options.paperSize === "80mm" ||
        options.paperSize === "58mm" ||
        options.paperSize === "roll");
    const pageSizeRule = isRollPaper
      ? `size: ${width};`
      : `size: ${width} ${height};`;
    const printMargin = (isRollPaper || isThermalSize) ? "0mm" : (settings?.printMargins || "0mm");

    const imagePrintCss = `
      @page {
        ${pageSizeRule}
        margin: ${printMargin};
        margin-top: 0mm !important;
      }
      @media print {
        @page {
          ${pageSizeRule}
          margin: ${printMargin};
          margin-top: 0mm !important;
        }
        html, body {
          margin: 0 !important;
          padding: 0 !important;
          margin-top: 0mm !important;
          padding-top: 0mm !important;
          width: 100% !important;
          height: auto !important;
          overflow: visible !important;
          overflow-x: visible !important;
          overflow-y: visible !important;
          background: #ffffff !important;
          -webkit-print-color-adjust: exact !important;
          print-color-adjust: exact !important;
        }
      }
      img {
        width: 100% !important;
        max-width: 100% !important;
        height: auto !important;
        display: block !important;
        margin: 0 auto !important;
        image-rendering: -webkit-optimize-contrast !important;
        image-rendering: crisp-edges !important;
      }
    `;

    const docOrientationRule =
      !isThermalSize && settings?.documentOrientation === "landscape"
        ? "landscape"
        : !isThermalSize && settings?.documentOrientation === "portrait"
          ? "portrait"
          : "";
    const docGrayscaleCss =
      !isThermalSize && settings?.documentColorMode === "grayscale"
        ? "body, body * { filter: grayscale(100%) !important; }"
        : "";

    const htmlPrintCss = `
      @import url('${PRINT_GOOGLE_FONTS_URL}');
      
      @page {
        ${docOrientationRule ? `size: ${paper === "A5" ? "A5" : "A4"} ${docOrientationRule};` : pageSizeRule}
        margin: ${printMargin};
      }
      @media print {
        @page {
          ${docOrientationRule ? `size: ${paper === "A5" ? "A5" : "A4"} ${docOrientationRule};` : pageSizeRule}
          margin: ${printMargin};
        }
        ${docGrayscaleCss}
        html, body {
          margin: 0 !important;
          padding: 0 !important;
          top: 0 !important;
          width: 100% !important;
          height: auto !important;
          overflow: visible !important;
          overflow-x: visible !important;
          overflow-y: visible !important;
          background: #ffffff !important;
          -webkit-print-color-adjust: exact !important;
          print-color-adjust: exact !important;
        }
        p, span, td, th, div, pre, a, label, strong, b, em, small, li, ul, ol,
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
      }
      *, *::before, *::after {
        letter-spacing: normal !important;
        font-variant-ligatures: normal !important;
        text-rendering: auto !important;
        box-sizing: border-box !important;
        -webkit-print-color-adjust: exact !important;
        print-color-adjust: exact !important;
      }
      html, body {
        letter-spacing: normal !important;
        word-spacing: normal !important;
        margin: 0 !important;
        padding: 0 !important;
        top: 0 !important;
        height: auto !important;
        overflow: visible !important;
        overflow-x: visible !important;
        overflow-y: visible !important;
        line-height: 1.35 !important;
        vertical-align: top !important;
        font-family: ${resolveFontFamily(
          labelCardMatches.length > 0
            ? settings?.barcodeFontFamily
            : isThermalSize
              ? settings?.thermalFontFamily
              : settings?.a4a5FontFamily
        )} !important;
        background: #ffffff !important;
        color: #000000 !important;
        direction: rtl !important;
      }
      .label-card .field-value, .label-card .notes-value, .label-card .qr-name, .label-card .name-text {
        white-space: normal !important;
        letter-spacing: normal !important;
        word-spacing: 0.06em !important;
      }
      .label-card .amount-value, .label-card .qr-price, .label-card .price-text {
        letter-spacing: normal !important;
        word-spacing: 0.16em !important;
      }
      .field-value:not(.label-card .field-value),
      .notes-value:not(.label-card .notes-value),
      .qr-name:not(.label-card .qr-name),
      .name-text:not(.label-card .name-text) {
        white-space: pre-wrap !important;
        letter-spacing: normal !important;
        word-spacing: 0.14em !important;
      }
      p, span, td, th, div, pre, a, label, strong, b, em, small, li, ul, ol,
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
      body {
        margin-top: 0 !important;
        padding-top: 0 !important;
      }
      img, svg, canvas {
        max-width: 100% !important;
        page-break-inside: avoid !important;
      }
    `;

    const useImageEngine =
      settings?.webPrintEngine === "image" ||
      (settings?.webPrintEngine !== "vector" && !!finalImageUrl) ||
      isThermalSize;

    const paginatedCardsHtml =
      cardImages.length > 1
        ? buildPaginatedLabelPagesHtml(
            cardImages,
            labelDims.widthMm,
            labelDims.labelHeightMm,
            options.title
          )
        : null;

    const isIosOrSafari =
      /iPhone|iPad|iPod/i.test(navigator.userAgent) ||
      (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1) ||
      (/Safari/i.test(navigator.userAgent) && !/Chrome|Chromium|Edg|Firefox/i.test(navigator.userAgent));

    // Dedicated iOS Safari / AirPrint PWA hidden iframe engine (avoids Print.js blank-page race on iOS)
    if (isIosOrSafari) {
      const iframe = document.createElement("iframe");
      iframe.style.position = "fixed";
      iframe.style.right = "0";
      iframe.style.bottom = "0";
      iframe.style.width = "1px";
      iframe.style.height = "1px";
      iframe.style.border = "0";
      iframe.style.opacity = "0";
      iframe.setAttribute("aria-hidden", "true");
      document.body.appendChild(iframe);

      const pDoc = iframe.contentDocument || iframe.contentWindow?.document;
      if (pDoc && iframe.contentWindow) {
        const docPayload =
          paginatedCardsHtml
            ? paginatedCardsHtml
            : useImageEngine && finalImageUrl
              ? `<!DOCTYPE html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><title>${options.title || "طباعة"}</title><style>${imagePrintCss}</style></head><body><img id="ios-print-img" src="${finalImageUrl}" /></body></html>`
              : `${finalHtmlContent}<style>${htmlPrintCss}</style>`;

        pDoc.open();
        pDoc.write(docPayload);
        pDoc.close();

        if (pDoc.fonts?.ready) {
          await Promise.race([
            pDoc.fonts.ready.catch(() => {}),
            new Promise((r) => setTimeout(r, 900)),
          ]);
        }
        const imgs = Array.from(pDoc.images);
        if (imgs.length > 0) {
          await Promise.race([
            Promise.all(
              imgs.map(async (im) => {
                if (typeof im.decode === "function") {
                  await im.decode().catch(() => {});
                } else if (!im.complete) {
                  await new Promise((r) => {
                    im.onload = () => r(true);
                    im.onerror = () => r(true);
                  });
                }
              }),
            ),
            new Promise((r) => setTimeout(r, 1500)),
          ]);
        }

        const cleanup = () => {
          setTimeout(() => {
            if (document.body.contains(iframe)) {
              document.body.removeChild(iframe);
            }
          }, 500);
        };
        iframe.contentWindow.addEventListener("afterprint", cleanup, { once: true });
        setTimeout(cleanup, 60000);

        iframe.contentWindow.focus();
        iframe.contentWindow.print();
        return;
      }
    }

    if (paginatedCardsHtml) {
      printJS({
        printable: paginatedCardsHtml,
        type: "raw-html",
        scanStyles: false,
        documentTitle: options.title || "طباعة",
      });
    } else if (useImageEngine && finalImageUrl) {
      printJS({
        printable: finalImageUrl,
        type: "image",
        style: imagePrintCss,
        scanStyles: false,
        documentTitle: options.title || "طباعة",
        header: null,
      });
    } else {
      printJS({
        printable: finalHtmlContent,
        type: "raw-html",
        style: htmlPrintCss,
        scanStyles: true,
        documentTitle: options.title || "طباعة",
      });
    }
  } catch (e) {
    console.error("Web Print Error", e);
    useAppStore.getState().showDialog({
      title: "خطأ",
      message: "فشل في تشغيل أمر الطباعة في المتصفح. يرجى المحاولة مرة أخرى.",
      variant: "danger",
    });
  }
};

export const getPrinters = async (): Promise<
  { name: string; displayName: string }[]
> => {
  const printers: { name: string; displayName: string }[] = [];

  // 0. Saved Bluetooth printer (Prioritized at top of list)
  try {
    const IGNORED_PRINTER_NAMES = new Set([
      "SYSTEM_DEFAULT",
      "PDF_EXPORT",
      "POS_THERMAL_80MM",
      "POS_THERMAL_58MM",
      "TSPL_BARCODE_50X30",
      "RAWBT_DIRECT",
      "BT_THERMAL",
      "BLUETOOTH_PRINTER",
      "طابعة بلوتوث حرارية",
      "جهاز بلوتوث",
      "طابعة بلوتوث",
      "طابعة حرارية",
    ]);
    const btCandidates = [
      typeof localStorage !== "undefined" ? localStorage.getItem("andrew_bluetooth_device_name") : "",
      typeof localStorage !== "undefined" ? localStorage.getItem("andrew_printer_mac") : "",
      typeof localStorage !== "undefined" ? localStorage.getItem("andrew_selected_printer") : "",
    ];
    const savedPrinter =
      btCandidates
        .map((s) => (s || "").trim())
        .find(
          (s) =>
            s &&
            !IGNORED_PRINTER_NAMES.has(s) &&
            !s.startsWith("★") &&
            !s.startsWith("طابعة البلوتوث المحفوظة")
        ) || "";
    if (savedPrinter) {
      printers.push({
        name: savedPrinter,
        displayName: `★ طابعة البلوتوث المحفوظة (${savedPrinter})`,
      });
    }
  } catch {}

  // 1. Electron / Desktop native OS printer detection
  if (isElectron()) {
    try {
      const ipcRenderer = getIpcRenderer();
      if (ipcRenderer) {
        const electronPrinters = await ipcRenderer.invoke("get-printers");
        if (Array.isArray(electronPrinters) && electronPrinters.length > 0) {
          electronPrinters.forEach((ep) => {
            if (!printers.some((p) => p.name === ep.name)) {
              printers.push(ep);
            }
          });
          return printers;
        }
      }
    } catch (e) {
      console.warn("Electron get-printers error:", e);
    }
  }

  // 2. Web Bluetooth Paired Devices Check (Chrome/Edge/Android)
  if (typeof navigator !== "undefined" && (navigator as any).bluetooth?.getDevices) {
    try {
      const btDevices = await (navigator as any).bluetooth.getDevices();
      if (Array.isArray(btDevices)) {
        for (const dev of btDevices) {
          if (dev.name && !printers.some((p) => p.name === dev.name)) {
            printers.push({
              name: dev.name,
              displayName: `طابعة بلوتوث: ${dev.name}`,
            });
          }
        }
      }
    } catch (e) {
      console.warn("Bluetooth getDevices check:", e);
    }
  }

  // 3. Web Serial Ports Check (USB thermal printers)
  if (typeof navigator !== "undefined" && (navigator as any).serial?.getPorts) {
    try {
      const ports = await (navigator as any).serial.getPorts();
      if (Array.isArray(ports) && ports.length > 0) {
        ports.forEach((_, idx) => {
          printers.push({
            name: `USB_SERIAL_${idx + 1}`,
            displayName: `منفذ تسلسلي USB #${idx + 1}`,
          });
        });
      }
    } catch (e) {
      console.warn("Serial getPorts check:", e);
    }
  }

  // 4. Web USB & Android OTG USB Devices Check
  if (Capacitor.isNativePlatform() && Capacitor.getPlatform() === "android") {
    try {
      const plugin = getNativeBackgroundNotificationsPlugin();
      if (plugin && typeof plugin.listUsbPrinters === "function") {
        const res = await plugin.listUsbPrinters();
        if (Array.isArray(res?.devices)) {
          for (const d of res.devices) {
            const label = d.productName || d.deviceName || "طابعة USB OTG";
            if (!printers.some((p) => p.name === label)) {
              printers.push({
                name: label,
                displayName: `كابل USB OTG: ${label}`,
              });
            }
          }
        }
      }
    } catch {}
  }

  if (typeof navigator !== "undefined" && (navigator as any).usb?.getDevices) {
    try {
      const usbDevices = await (navigator as any).usb.getDevices();
      if (Array.isArray(usbDevices)) {
        for (const u of usbDevices) {
          const uName = u.productName || `USB Printer (${u.vendorId?.toString(16) || "ID"})`;
          if (!printers.some((p) => p.name === uName)) {
            printers.push({
              name: uName,
              displayName: `طابعة USB: ${uName}`,
            });
          }
        }
      }
    } catch (e) {
      console.warn("USB getDevices check:", e);
    }
  }

  // 5. Stored configured printers in localStorage (e.g. from previous pairings)
  try {
    const savedPrinter = localStorage.getItem("andrew_selected_printer");
    if (savedPrinter && !printers.some((p) => p.name === savedPrinter)) {
      printers.push({
        name: savedPrinter,
        displayName: `طابعة محفوظة: ${savedPrinter}`,
      });
    }
    const mac = localStorage.getItem("andrew_printer_mac");
    if (mac && !printers.some((p) => p.name === mac)) {
      printers.push({
        name: mac,
        displayName: `جهاز بلوتوث مقترن: ${mac}`,
      });
    }
  } catch {}

  // 6. Comprehensive System and Virtual Printer drivers (AirPrint / PrintManager / PDF / Thermal / Label)
  const systemOptions: { name: string; displayName: string }[] = [
    {
      name: "SYSTEM_DEFAULT",
      displayName: "حوار طابعة النظام الافتراضية (System Print / AirPrint)",
    },
    {
      name: "PDF_EXPORT",
      displayName: "حفظ كملف PDF رقمي (Microsoft Print to PDF)",
    },
    {
      name: "POS_THERMAL_80MM",
      displayName: "طابعة فواتير حرارية افتراضية (ESC/POS 80mm)",
    },
    {
      name: "POS_THERMAL_58MM",
      displayName: "طابعة فواتير محمولة (ESC/POS 58mm)",
    },
    {
      name: "TSPL_BARCODE_50X30",
      displayName: "طابعة ملصقات الباركود (TSPL Label 50x30mm)",
    },
    {
      name: "RAWBT_DIRECT",
      displayName: "خدمة الطباعة الفورية RawBT (Android Service)",
    },
  ];

  for (const opt of systemOptions) {
    if (!printers.some((p) => p.name === opt.name)) {
      printers.push(opt);
    }
  }

  return printers;
};

/**
 * دالة معالجة شعار المتجر وضمان إتاحته للطباعة بشكل نقي وبخلفية شفافة وبأعلى درجات السواد الداكن النقي
 * مع الاحتفاظ بملامح الشعار وتفاصيله الدقيقة (Scissors, Needle, Text, Ring) دون أي تخريب
 */
export const convertLogoToBlackDataUrl = async (rawLogo: string): Promise<string> => {
  if (!rawLogo) return "";
  if (typeof document === "undefined") return rawLogo;
  return generatePrintBlackLogoDataUrl(rawLogo, 640);
};

