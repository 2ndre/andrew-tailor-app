import { useAppStore } from "../store/useAppStore";

export type PaperSize =
  | "A4"
  | "A5"
  | "80mm"
  | "58mm"
  | "50x30"
  | "40x25"
  | "38x25"
  | "roll_50"
  | "custom";

export type PaperCategory = "barcode" | "invoice_thermal" | "invoice_sheet" | "document";

export interface ResolvedPrintContext {
  contextKey: string;
  category: PaperCategory;
  categoryLabel: string;
}

const VALID_PAPER_SIZES: PaperSize[] = [
  "A4",
  "A5",
  "80mm",
  "58mm",
  "50x30",
  "40x25",
  "38x25",
  "roll_50",
  "custom",
];

export const isValidPaperSize = (size?: string | null): size is PaperSize => {
  return typeof size === "string" && (VALID_PAPER_SIZES as string[]).includes(size);
};

/**
 * Resolves window context and category from explicit context, title, content, or default format
 */
export const resolvePrintWindowContext = (
  windowContext?: string,
  title: string = "",
  htmlContent: string = "",
  defaultFormat?: string
): ResolvedPrintContext => {
  const t = title.toLowerCase();
  const c = htmlContent.toLowerCase();

  if (windowContext) {
    const cleanKey = windowContext.toLowerCase().replace(/[^a-z0-9_]/g, "_");
    let category: PaperCategory = "document";
    let categoryLabel = "مستند";

    if (cleanKey.includes("barcode") || cleanKey.includes("label") || cleanKey.includes("sticker")) {
      category = "barcode";
      categoryLabel = "ملصق باركود";
    } else if (cleanKey.includes("thermal") || cleanKey.includes("receipt") || cleanKey.includes("bon") || cleanKey.includes("cutter")) {
      category = "invoice_thermal";
      categoryLabel = "فاتورة حرارية";
    } else if (cleanKey.includes("invoice") || cleanKey.includes("bill")) {
      category = "invoice_sheet";
      categoryLabel = "فاتورة مستند";
    }

    return { contextKey: cleanKey, category, categoryLabel };
  }

  // 1. Barcode check
  if (
    t.includes("باركود") ||
    t.includes("ملصق") ||
    c.includes("label-card") ||
    c.includes("barcode-printing-container") ||
    c.includes("custom-linear-layout") ||
    c.includes("qr-layout") ||
    defaultFormat === "50x30" ||
    defaultFormat === "40x25" ||
    defaultFormat === "38x25" ||
    defaultFormat === "roll_50"
  ) {
    let key = "order_barcode";
    if (t.includes("مخصص")) key = "custom_barcode";
    else if (t.includes("مخزن") || t.includes("صنف") || t.includes("أصناف")) key = "inventory_barcode";
    return { contextKey: key, category: "barcode", categoryLabel: "ملصق باركود" };
  }

  // 2. Thermal Invoice / Receipt check
  if (
    t.includes("حراري") ||
    t.includes("حرارية") ||
    t.includes("بون") ||
    t.includes("إيصال") ||
    c.includes("thermal-receipt") ||
    c.includes("net-box") ||
    defaultFormat === "80mm" ||
    defaultFormat === "58mm"
  ) {
    let key = "order_thermal";
    if (t.includes("مشير") || t.includes("قصاص") || t.includes("تفصيل")) key = "cutter_thermal";
    else if (t.includes("مخزن") || t.includes("مبيعات") || t.includes("استلام")) key = "inventory_receipt";
    return { contextKey: key, category: "invoice_thermal", categoryLabel: "فاتورة حرارية" };
  }

  // 3. Sheet Invoice check (A5 / A4)
  if (
    t.includes("فاتورة") ||
    c.includes("meta-table") ||
    c.includes("a4-invoice-container") ||
    defaultFormat === "A5"
  ) {
    const key = t.includes("a5") || defaultFormat === "A5" ? "order_a5_invoice" : "order_a4_invoice";
    return { contextKey: key, category: "invoice_sheet", categoryLabel: "فاتورة مستند" };
  }

  // 4. Reports and Documents
  let docKey = "document_general";
  if (t.includes("ملاحظ") || c.includes("note")) docKey = "notes_document";
  else if (t.includes("تقرير") || t.includes("إحصائيات") || c.includes("stats")) docKey = "stats_report";
  else if (t.includes("مخزن")) docKey = "inventory_report";

  return { contextKey: docKey, category: "document", categoryLabel: "مستند / تقرير" };
};

/**
 * Gets saved paper size for a specific window or category with smart fallback
 */
export const getSavedPaperSize = (
  contextKey: string,
  category: PaperCategory,
  fallback?: PaperSize
): PaperSize => {
  try {
    // 1. Window-specific setting has highest priority ("كل نافذة مختصة بذاتها")
    const winSaved = localStorage.getItem(`andrew_paper_size_win_${contextKey}`);
    if (isValidPaperSize(winSaved)) {
      return winSaved;
    }

    // 2. Category-level setting
    const catSaved = localStorage.getItem(`andrew_paper_size_cat_${category}`);
    if (isValidPaperSize(catSaved)) {
      return catSaved;
    }

    // 3. App store settings & Settings-tab defaults check
    const storeSettings = useAppStore.getState().settings;
    if (category === "barcode") {
      const barcodeSetting =
        storeSettings?.defaultBarcodePaperSize ||
        localStorage.getItem("andrew_default_paper_barcode") ||
        storeSettings?.customBarcodePaperSize ||
        (storeSettings as any)?.barcodePaperSize;
      if (isValidPaperSize(barcodeSetting)) return barcodeSetting;
    } else if (category === "invoice_thermal") {
      const thermalSetting =
        storeSettings?.defaultThermalPaperSize ||
        localStorage.getItem("andrew_default_paper_thermal") ||
        (storeSettings as any)?.thermalPaperSize ||
        (storeSettings?.defaultPaperSize === "58mm" || storeSettings?.defaultPaperSize === "80mm"
          ? storeSettings.defaultPaperSize
          : undefined);
      if (isValidPaperSize(thermalSetting)) return thermalSetting;
    } else if (category === "document" || category === "invoice_sheet") {
      const docSetting =
        storeSettings?.defaultDocumentPaperSize ||
        localStorage.getItem("andrew_default_paper_document");
      if (isValidPaperSize(docSetting)) return docSetting;
    }

    // 4. Caller provided default fallback if valid
    if (isValidPaperSize(fallback)) {
      return fallback;
    }

    // 5. Sensible defaults per category
    if (category === "barcode") return "50x30";
    if (category === "invoice_thermal") return "58mm";
    if (category === "invoice_sheet") return "A5";
    return "A4";
  } catch (err) {
    console.warn("Error reading saved paper size:", err);
    return fallback && isValidPaperSize(fallback) ? fallback : "A4";
  }
};

/**
 * Saves chosen paper size per window and per category
 */
export const savePaperSize = (
  contextKey: string,
  category: PaperCategory,
  paperSize: PaperSize,
  customW?: string,
  customH?: string
): void => {
  try {
    // 1. Save specifically for this window ("كل نافذة مختصة بذاتها")
    localStorage.setItem(`andrew_paper_size_win_${contextKey}`, paperSize);

    // 2. Save for this category so new windows of same type start with the user's preference
    localStorage.setItem(`andrew_paper_size_cat_${category}`, paperSize);

    // 3. Save global last format
    localStorage.setItem("andrew_print_last_format", paperSize);

    // 4. Save custom width/height if applicable
    if (paperSize === "custom" && customW && customH) {
      localStorage.setItem(`andrew_custom_w_win_${contextKey}`, customW);
      localStorage.setItem(`andrew_custom_h_win_${contextKey}`, customH);
      localStorage.setItem(`andrew_custom_w_cat_${category}`, customW);
      localStorage.setItem(`andrew_custom_h_cat_${category}`, customH);
      localStorage.setItem("andrew_print_custom_w", customW);
      localStorage.setItem("andrew_print_custom_h", customH);
    }

    // 5. Sync with global app settings for barcodes and printers
    const appStore = useAppStore.getState();
    if (category === "barcode" && appStore.updateSettings && appStore.settings) {
      appStore.updateSettings({
        ...appStore.settings,
        customBarcodePaperSize: paperSize as any,
      });
    }
  } catch (err) {
    console.warn("Error saving paper size:", err);
  }
};

export interface WindowPrintConfig {
  contextKey: string;
  category: PaperCategory;
  paperSize: PaperSize;
  customW: string;
  customH: string;
  marginTopMm: number; // Start margin / feed
  marginBottomMm: number; // End margin / feed
  autoCut: boolean;
  printMethod: "web_bluetooth" | "rawbt" | "system";
}

/**
 * Gets fully persistent print settings for this specific window/modal
 */
export const getWindowPrintConfig = (
  contextKey: string,
  category: PaperCategory,
  defaultFormat?: PaperSize
): WindowPrintConfig => {
  const paperSize = getSavedPaperSize(contextKey, category, defaultFormat);
  const dims = getSavedCustomDimensions(contextKey, category);

  // Default initial start/end margins (0mm top so documents/receipts start cleanly without unwanted downward shift)
  const defaultTop = 0;
  const defaultBottom = category === "barcode" ? 2 : category === "invoice_thermal" ? 3 : 8;

  const savedTop = localStorage.getItem(`andrew_margin_top_win_${contextKey}`);
  const savedBottom = localStorage.getItem(`andrew_margin_bottom_win_${contextKey}`);
  const savedAutoCut = localStorage.getItem(`andrew_autocut_win_${contextKey}`);
  const savedMethod = localStorage.getItem(`andrew_print_method_win_${contextKey}`);

  const marginTopMm = savedTop !== null ? parseFloat(savedTop) : defaultTop;
  const marginBottomMm = savedBottom !== null ? parseFloat(savedBottom) : defaultBottom;
  const autoCut = savedAutoCut !== null ? savedAutoCut === "true" : true;
  const printMethod = (savedMethod as any) || "system";

  return {
    contextKey,
    category,
    paperSize,
    customW: dims.width,
    customH: dims.height,
    marginTopMm: isNaN(marginTopMm) ? defaultTop : marginTopMm,
    marginBottomMm: isNaN(marginBottomMm) ? defaultBottom : marginBottomMm,
    autoCut,
    printMethod,
  };
};

/**
 * Persists chosen print settings specifically for this window/modal
 */
export const saveWindowPrintConfig = (
  contextKey: string,
  category: PaperCategory,
  config: Partial<WindowPrintConfig>
): void => {
  try {
    if (config.paperSize) {
      savePaperSize(contextKey, category, config.paperSize, config.customW, config.customH);
    }
    if (config.marginTopMm !== undefined) {
      localStorage.setItem(`andrew_margin_top_win_${contextKey}`, String(config.marginTopMm));
    }
    if (config.marginBottomMm !== undefined) {
      localStorage.setItem(`andrew_margin_bottom_win_${contextKey}`, String(config.marginBottomMm));
    }
    if (config.autoCut !== undefined) {
      localStorage.setItem(`andrew_autocut_win_${contextKey}`, String(config.autoCut));
    }
    if (config.printMethod) {
      localStorage.setItem(`andrew_print_method_win_${contextKey}`, config.printMethod);
    }
  } catch (err) {
    console.warn("Failed to save window print config:", err);
  }
};

export interface ResolvedLabelDimensions {
  paperKey: string;
  widthMm: number;
  heightMm: number;
  printableWidthMm: number;
  labelHeightMm: number;
  isContinuousRoll: boolean;
  isSheet: boolean;
  isCustom: boolean;
  padXmm: number;
  padTopMm: number;
  padBottomMm: number;
  barcodeWidthMm: number;
  barcodeHeightMm: number;
  qrSizeMm: number;
  logoSizeMm: number;
  namePt: number;
  pricePt: number;
  notesPt: number;
  codePt: number;
  metaPt: number;
}

/**
 * Computes exact physical label/roll dimensions (width, height, printable area, typography & barcode sizes)
 * for all supported formats so multi-label batches and single stickers never spill outside label bounds.
 */
export const resolveLabelDimensions = (
  paperSize: string = "50x30",
  customW: string = "50",
  customH: string = "30",
  settings?: any,
  marginTopOverride?: number,
  marginBottomOverride?: number
): ResolvedLabelDimensions => {
  const effectiveSettings = settings || useAppStore.getState().settings;
  const rawKey = (paperSize || "50x30").trim();
  const normalizedKey = rawKey.toLowerCase();

  let widthMm = 50;
  let heightMm = 30;
  let printableWidthMm = 47;
  let labelHeightMm = 29;
  let isContinuousRoll = false;
  let isSheet = false;
  let isCustom = false;

  if (normalizedKey === "50x30") {
    widthMm = 50;
    heightMm = 30;
    printableWidthMm = 50;
    labelHeightMm = 30;
  } else if (normalizedKey === "40x25") {
    widthMm = 40;
    heightMm = 25;
    printableWidthMm = 40;
    labelHeightMm = 25;
  } else if (normalizedKey === "38x25") {
    widthMm = 38;
    heightMm = 25;
    printableWidthMm = 38;
    labelHeightMm = 25;
  } else if (normalizedKey === "roll_50") {
    const rw = parseFloat(String(effectiveSettings?.barcodeRollWidth || ""));
    const rh = parseFloat(String(effectiveSettings?.barcodeRollHeight || ""));
    widthMm = !isNaN(rw) && rw >= 15 ? Math.min(210, rw) : 50;
    heightMm = !isNaN(rh) && rh >= 12 ? Math.min(297, rh) : 30;
    printableWidthMm = widthMm;
    labelHeightMm = heightMm;
    isContinuousRoll = true;
  } else if (normalizedKey === "58mm") {
    widthMm = 56;
    heightMm = 32;
    printableWidthMm = 52;
    labelHeightMm = 32;
    isContinuousRoll = true;
  } else if (normalizedKey === "80mm") {
    widthMm = 78;
    heightMm = 38;
    printableWidthMm = 72;
    labelHeightMm = 38;
    isContinuousRoll = true;
  } else if (normalizedKey === "a4") {
    widthMm = 210;
    heightMm = 297;
    printableWidthMm = 50;
    labelHeightMm = 30;
    isSheet = true;
  } else if (normalizedKey === "a5") {
    widthMm = 148;
    heightMm = 210;
    printableWidthMm = 45;
    labelHeightMm = 28;
    isSheet = true;
  } else if (normalizedKey === "custom") {
    isCustom = true;
    const w = parseFloat(customW);
    const h = parseFloat(customH);
    widthMm = !isNaN(w) && w > 0 ? Math.max(15, Math.min(210, w)) : 50;
    heightMm = !isNaN(h) && h > 0 ? Math.max(12, Math.min(297, h)) : 30;
    printableWidthMm = widthMm;
    labelHeightMm = heightMm;
  } else if (normalizedKey.includes("x")) {
    const parts = normalizedKey.split("x");
    const w = parseFloat(parts[0]);
    const h = parseFloat(parts[1]);
    widthMm = !isNaN(w) && w > 0 ? Math.max(15, Math.min(210, w)) : 50;
    heightMm = !isNaN(h) && h > 0 ? Math.max(12, Math.min(297, h)) : 30;
    printableWidthMm = widthMm;
    labelHeightMm = heightMm;
  }

  let fontScale = 1.0;
  switch (effectiveSettings?.barcodeFontSize) {
    case "small":
      fontScale = 0.88;
      break;
    case "large":
      fontScale = 1.12;
      break;
    case "xlarge":
      fontScale = 1.24;
      break;
    case "medium":
    default:
      fontScale = 1.0;
      break;
  }

  // Reference card dimensions (default 50x30mm sticker, even on A4/A5 sheets)
  const cardW = printableWidthMm;
  const cardH = labelHeightMm;
  const wRatio = cardW / 50;
  const hRatio = cardH / 30;
  const scale = Math.max(0.68, Math.min(1.45, Math.min(wRatio * 0.95 + 0.05, hRatio * 0.95 + 0.05)));

  const parsedSideMargin = parseFloat(String(effectiveSettings?.barcodeSideMargins || "1.2"));
  const defaultPadX = Math.max(0, Math.min(5, isNaN(parsedSideMargin) ? 1.2 : parsedSideMargin));
  const padXmm = Math.max(0, Math.min(5, defaultPadX * Math.min(1.4, wRatio)));

  // Do NOT reuse tsplBarcodeGap (physical gap BETWEEN stickers) as top padding INSIDE the label,
  // otherwise text & barcode are pushed down toward the bottom edge and code-text gets clipped.
  const rawTopPad =
    typeof marginTopOverride === "number"
      ? marginTopOverride
      : typeof effectiveSettings?.barcodeTopMarginMm === "number"
      ? effectiveSettings.barcodeTopMarginMm
      : 0.7;
  const padTopMm = Math.max(0, Math.min(Math.max(4.0, cardH * 0.14), rawTopPad));

  const rawBottomPad =
    typeof marginBottomOverride === "number"
      ? marginBottomOverride
      : typeof effectiveSettings?.barcodeBottomMarginMm === "number"
      ? effectiveSettings.barcodeBottomMarginMm
      : 1.35;
  const padBottomMm = Math.max(0, Math.min(Math.max(4.0, cardH * 0.15), rawBottomPad));

  const innerW = Math.max(12, cardW - padXmm * 2);
  const innerH = Math.max(10, cardH - padTopMm - padBottomMm);

  const namePt = Number(Math.max(7.0, Math.min(13.2, 8.8 * scale * fontScale)).toFixed(1));
  const pricePt = Number(Math.max(7.2, Math.min(14.5, 9.6 * scale * fontScale)).toFixed(1));
  const notesPt = Number(Math.max(6.0, Math.min(10.5, 7.4 * scale * fontScale)).toFixed(1));
  const codePt = Number(Math.max(5.8, Math.min(10.0, 7.0 * scale * fontScale)).toFixed(1));
  const metaPt = Number(Math.max(6.0, Math.min(9.8, 7.0 * scale * fontScale)).toFixed(1));

  // Reserve vertical space for item name, price, and code text so linear barcode never pushes code-text off the sticker
  const ptToMm = 0.352778;
  const reservedTextMm = (namePt * 1.28 * 1.35 + pricePt * 1.25 + codePt * 1.2) * ptToMm + 1.8;
  const remainingBarSpaceMm = Math.max(6.0, innerH - reservedTextMm);

  const requestedBarHeightMm =
    typeof effectiveSettings?.barcodeElementHeightMm === "number"
      ? effectiveSettings.barcodeElementHeightMm
      : 10;
  const maxSafeBarHeightMm = Math.max(6.0, Math.min(innerH * 0.52, remainingBarSpaceMm));
  const barcodeHeightMm = Number(
    Math.max(6.0, Math.min(maxSafeBarHeightMm, Math.max(6.0, requestedBarHeightMm) * Math.min(1.25, hRatio))).toFixed(2)
  );
  const barcodeWidthMm = Number(Math.max(14, innerW * 0.98).toFixed(2));

  const qrScale =
    effectiveSettings?.barcodeQrSize === "compact"
      ? 0.82
      : effectiveSettings?.barcodeQrSize === "large"
      ? 1.18
      : 1.0;
  const qrSizeMm = Number(
    Math.max(8.5, Math.min(innerH * 0.86, innerW * 0.42, 28, Math.min(innerH * 0.72, 22) * qrScale)).toFixed(2)
  );
  const logoSizeMm = Number(
    Math.max(4.2, Math.min(8.5, 6.5 * scale)).toFixed(2)
  );

  return {
    paperKey: normalizedKey,
    widthMm,
    heightMm,
    printableWidthMm,
    labelHeightMm,
    isContinuousRoll,
    isSheet,
    isCustom,
    padXmm: Number(padXmm.toFixed(2)),
    padTopMm: Number(padTopMm.toFixed(2)),
    padBottomMm: Number(padBottomMm.toFixed(2)),
    barcodeWidthMm,
    barcodeHeightMm,
    qrSizeMm,
    logoSizeMm,
    namePt,
    pricePt,
    notesPt,
    codePt,
    metaPt,
  };
};

/**
 * Ensures every barcode label card fits inside its physical millimeter labelHeightMm
 * WITHOUT ever adding overflow:hidden on text (strictly preserves overflow:visible).
 * Shrinks typography and barcode/QR heights proportionally only when natural content exceeds sticker height.
 */
export const fitBarcodeCardsInDocument = (
  doc: Document,
  dims: ResolvedLabelDimensions
): void => {
  try {
    const PX_PER_MM = 3.7795275591;
    const targetCardPx = Math.max(24, Math.floor(dims.labelHeightMm * PX_PER_MM));
    const cards = Array.from(
      doc.querySelectorAll(".label-card, .barcode-printing-container")
    ) as HTMLElement[];
    if (cards.length === 0) return;

    const shrinkSteps = [0.92, 0.85, 0.78, 0.71, 0.64, 0.58, 0.52];

    cards.forEach((card) => {
      // Reset any previous dynamic fitting overrides before re-measuring
      const nameEls = Array.from(
        card.querySelectorAll(".field-value, .qr-name, .name-text")
      ) as HTMLElement[];
      const priceEls = Array.from(
        card.querySelectorAll(".amount-value, .qr-price, .price-text")
      ) as HTMLElement[];
      const noteEls = Array.from(
        card.querySelectorAll(".notes-value, .linear-meta")
      ) as HTMLElement[];
      const codeEls = Array.from(card.querySelectorAll(".code-text")) as HTMLElement[];
      const wrapEls = Array.from(
        card.querySelectorAll(".barcode-wrap, .custom-linear-barcode-mid")
      ) as HTMLElement[];
      const barImgEls = Array.from(
        card.querySelectorAll(".linear-barcode-img, .barcode-wrap img, .custom-linear-barcode-mid img")
      ) as HTMLElement[];
      const qrBoxEls = Array.from(
        card.querySelectorAll(".qr-img-box, .barcode-side")
      ) as HTMLElement[];

      [...nameEls, ...priceEls, ...noteEls, ...codeEls].forEach((el) => {
        el.style.removeProperty("font-size");
        el.style.removeProperty("line-height");
        el.style.setProperty("overflow", "visible", "important");
        el.style.setProperty("text-overflow", "clip", "important");
      });
      [...wrapEls, ...barImgEls, ...qrBoxEls].forEach((el) => {
        el.style.removeProperty("max-height");
        el.style.removeProperty("height");
        el.style.removeProperty("width");
        el.style.removeProperty("min-height");
      });
      card.style.removeProperty("gap");
      card.style.removeProperty("padding-top");
      card.style.removeProperty("padding-bottom");

      // Measure natural unclipped height
      card.style.setProperty("height", "auto", "important");
      card.style.setProperty("min-height", "0px", "important");
      card.style.setProperty("max-height", "none", "important");
      card.style.setProperty("overflow", "visible", "important");

      let naturalH = Math.max(card.scrollHeight || 0, Math.ceil(card.getBoundingClientRect().height || 0));

      if (naturalH > targetCardPx) {
        for (const step of shrinkSteps) {
          nameEls.forEach((el) => {
            el.style.setProperty("font-size", `${Math.max(6.0, Number((dims.namePt * step).toFixed(1)))}pt`, "important");
            el.style.setProperty("line-height", "1.22", "important");
          });
          priceEls.forEach((el) => {
            el.style.setProperty("font-size", `${Math.max(6.2, Number((dims.pricePt * step).toFixed(1)))}pt`, "important");
            el.style.setProperty("line-height", "1.2", "important");
          });
          noteEls.forEach((el) => {
            el.style.setProperty("font-size", `${Math.max(5.5, Number((dims.notesPt * step).toFixed(1)))}pt`, "important");
            el.style.setProperty("line-height", "1.18", "important");
          });
          codeEls.forEach((el) => {
            el.style.setProperty("font-size", `${Math.max(5.2, Number((dims.codePt * step).toFixed(1)))}pt`, "important");
            el.style.setProperty("line-height", "1.12", "important");
          });
          const nextBarH = Math.max(5.0, Number((dims.barcodeHeightMm * Math.min(1, step + 0.04)).toFixed(2)));
          wrapEls.forEach((el) => {
            el.style.setProperty("min-height", `${Math.min(5.0, nextBarH)}mm`, "important");
            el.style.setProperty("height", `${nextBarH}mm`, "important");
            el.style.setProperty("max-height", `${nextBarH}mm`, "important");
            el.style.setProperty("padding-bottom", "0px", "important");
          });
          barImgEls.forEach((el) => {
            el.style.setProperty("height", `${nextBarH}mm`, "important");
            el.style.setProperty("max-height", `${nextBarH}mm`, "important");
          });
          const nextQr = Math.max(7.5, Number((dims.qrSizeMm * Math.min(1, step + 0.08)).toFixed(2)));
          qrBoxEls.forEach((el) => {
            el.style.setProperty("width", `${nextQr}mm`, "important");
            el.style.setProperty("height", `${nextQr}mm`, "important");
            el.style.setProperty("max-width", `${nextQr}mm`, "important");
            el.style.setProperty("max-height", `${nextQr}mm`, "important");
          });
          card.style.setProperty("gap", "0.2mm", "important");
          card.style.setProperty("padding-top", `${Math.max(0.3, Number((dims.padTopMm * step).toFixed(2)))}mm`, "important");
          card.style.setProperty("padding-bottom", `${Math.max(0.5, Number((dims.padBottomMm * step).toFixed(2)))}mm`, "important");

          naturalH = Math.max(card.scrollHeight || 0, Math.ceil(card.getBoundingClientRect().height || 0));
          if (naturalH <= targetCardPx) break;
        }
      }

      // Lock physical millimeter card dimensions cleanly (still keeping overflow: visible)
      card.style.setProperty("height", `${dims.labelHeightMm}mm`, "important");
      card.style.setProperty("min-height", `${dims.labelHeightMm}mm`, "important");
      card.style.setProperty("max-height", `${dims.labelHeightMm}mm`, "important");
      card.style.setProperty("overflow", "visible", "important");
    });
  } catch (err) {
    console.warn("fitBarcodeCardsInDocument warning:", err);
  }
};

/**
 * Generates comprehensive CSS that adjusts elements inside the paper (typography, tables, logos, margins)
 * and specifically scales Barcode and QR code width and height dynamically to fit the chosen paper size.
 */
export const getPaperAdaptiveStyles = (
  paperSize: string,
  customW: string = "50",
  customH: string = "30",
  settings?: any,
  marginTopOverride?: number,
  marginBottomOverride?: number
): string => {
  const effectiveSettings = settings || useAppStore.getState().settings;
  const dims = resolveLabelDimensions(
    paperSize,
    customW,
    customH,
    effectiveSettings,
    marginTopOverride,
    marginBottomOverride
  );

  const elemWidthScale =
    typeof effectiveSettings?.barcodeElementWidthScale === "number"
      ? Math.max(0.7, Math.min(1.5, effectiveSettings.barcodeElementWidthScale))
      : 1.0;

  const isDieCutLabel = !dims.isContinuousRoll && !dims.isSheet;
  const labelSeparatorCss = dims.isContinuousRoll
    ? `
      @media screen {
        html:not([data-capture-mode="true"]) .label-card:not(:last-child) {
          border-bottom: 1px dashed #94a3b8 !important;
          margin-bottom: 1.5mm !important;
        }
        html[data-capture-mode="true"] .label-card {
          border-bottom: none !important;
          margin-bottom: 0mm !important;
        }
      }
      @media print {
        .label-card {
          border-bottom: none !important;
          margin-bottom: 0mm !important;
        }
        .label-card:not(:last-child) {
          page-break-after: always !important;
          break-after: page !important;
        }
        .label-card:last-child {
          page-break-after: auto !important;
          break-after: auto !important;
        }
      }
    `
    : dims.isSheet
    ? `
      .label-card {
        border: 1px dashed #cbd5e1 !important;
        margin: 0 !important;
        page-break-after: auto !important;
        break-after: auto !important;
      }
    `
    : `
      .label-card {
        margin-bottom: 0mm !important;
      }
      .label-card:not(:last-child) {
        page-break-after: always !important;
        break-after: page !important;
      }
      .label-card:last-child {
        page-break-after: auto !important;
        break-after: auto !important;
      }
    `;

  return `
    /* ========================================================== */
    /*   UNIFIED DYNAMIC LABEL & RECEIPT SIZING PER PAPER SIZE    */
    /* ========================================================== */

    * {
      box-sizing: border-box !important;
    }

    /* Base label card bounds: exact calculated millimeter box so multi-label rolls never spill outside stickers */
    .format-label-universal .label-card,
    .paper-size-50x30 .label-card,
    .paper-size-40x25 .label-card,
    .paper-size-38x25 .label-card,
    .paper-size-custom .label-card,
    .paper-size-roll-50 .label-card,
    .paper-size-roll_50 .label-card,
    .format-roll-universal .label-card,
    .paper-size-58mm .label-card,
    .paper-size-80mm .label-card,
    .label-card {
      width: ${dims.printableWidthMm}mm !important;
      max-width: ${dims.printableWidthMm}mm !important;
      height: ${dims.labelHeightMm}mm !important;
      max-height: ${dims.labelHeightMm}mm !important;
      min-height: ${dims.labelHeightMm}mm !important;
      padding-top: ${dims.padTopMm}mm !important;
      padding-bottom: max(5px, ${dims.padBottomMm}mm) !important;
      padding-left: ${dims.padXmm}mm !important;
      padding-right: ${dims.padXmm}mm !important;
      margin-top: 0mm !important;
      margin-left: auto !important;
      margin-right: auto !important;
      overflow: visible !important;
      page-break-inside: avoid !important;
      break-inside: avoid !important;
      flex-shrink: 0 !important;
    }

    ${labelSeparatorCss}

    ${dims.isSheet ? `
      .format-a4-universal body,
      .format-a5-universal body,
      .paper-size-a4 body,
      .paper-size-a5 body {
        display: flex !important;
        flex-direction: row !important;
        flex-wrap: wrap !important;
        align-content: flex-start !important;
        justify-content: flex-start !important;
        gap: 3mm !important;
        padding: 6mm !important;
        height: auto !important;
      }
      .format-a4-universal .label-card,
      .format-a5-universal .label-card,
      .paper-size-a4 .label-card,
      .paper-size-a5 .label-card {
        margin: 0 !important;
      }
    ` : ""}

    ${isDieCutLabel ? `
      .format-label-universal body,
      .paper-size-50x30 body,
      .paper-size-40x25 body,
      .paper-size-38x25 body,
      .paper-size-custom body {
        display: flex !important;
        flex-direction: column !important;
        align-items: center !important;
        justify-content: flex-start !important;
        height: auto !important;
        max-height: none !important;
      }
    ` : ""}

    /* Dynamic Linear Barcode Sizing (preserves tall scannable bars without clipping text) */
    .barcode-wrap,
    .custom-linear-barcode-mid {
      width: ${dims.barcodeWidthMm}mm !important;
      max-width: 100% !important;
      flex: 1 1 auto !important;
      min-height: 8mm !important;
      height: ${dims.barcodeHeightMm}mm !important;
      max-height: ${dims.barcodeHeightMm}mm !important;
      display: flex !important;
      align-items: center !important;
      justify-content: center !important;
      padding-bottom: 1px !important;
      margin: 0 auto !important;
      overflow: visible !important;
    }

    .barcode-wrap img,
    .custom-linear-barcode-mid img,
    .linear-barcode-img,
    svg.barcode-svg {
      width: ${Math.min(100, Math.round(92 + (elemWidthScale - 0.7) * 10))}% !important;
      max-width: 100% !important;
      height: ${dims.barcodeHeightMm}mm !important;
      max-height: ${dims.barcodeHeightMm}mm !important;
      aspect-ratio: auto !important;
      object-fit: contain !important;
      image-rendering: -webkit-optimize-contrast !important;
      image-rendering: crisp-edges !important;
      image-rendering: pixelated !important;
      background: #ffffff !important;
      display: block !important;
      margin: 0 auto !important;
    }

    /* Dynamic QR Box Sizing */
    .barcode-side,
    .qr-img-box {
      flex: 0 0 ${dims.qrSizeMm}mm !important;
      width: ${dims.qrSizeMm}mm !important;
      height: ${dims.qrSizeMm}mm !important;
      max-width: ${dims.qrSizeMm}mm !important;
      max-height: ${dims.qrSizeMm}mm !important;
      display: flex !important;
      align-items: center !important;
      justify-content: center !important;
      overflow: visible !important;
    }

    .qr-img,
    .qr-img-box img,
    canvas.qr-canvas {
      width: 100% !important;
      height: 100% !important;
      max-width: ${dims.qrSizeMm}mm !important;
      max-height: ${dims.qrSizeMm}mm !important;
      aspect-ratio: 1 / 1 !important;
      object-fit: contain !important;
    }

    /* Typography scaled to label box (explicit span margins handle Arabic word spacing) */
    .label-card .field-value {
      font-size: ${dims.namePt}pt !important;
      font-weight: ${(() => {
        const fw = effectiveSettings?.barcodeFontWeight;
        return fw === "normal" ? 500 : fw === "bolder" || fw === "black" ? 900 : 700;
      })()} !important;
      color: #000000 !important;
      line-height: 1.3 !important;
      letter-spacing: normal !important;
      word-spacing: normal !important;
      white-space: normal !important;
      max-height: none !important;
      overflow: visible !important;
      text-overflow: clip !important;
      text-rendering: auto !important;
    }
    .label-card .amount-value {
      font-size: ${dims.pricePt}pt !important;
      font-weight: ${(() => {
        const fw = effectiveSettings?.barcodeFontWeight;
        return fw === "bolder" || fw === "black" ? 900 : 700;
      })()} !important;
      color: #000000 !important;
      line-height: 1.28 !important;
      letter-spacing: normal !important;
      word-spacing: normal !important;
      white-space: nowrap !important;
      overflow: visible !important;
      text-overflow: clip !important;
      text-rendering: auto !important;
    }
    .label-card .notes-value,
    .label-card .linear-meta {
      font-size: ${dims.notesPt}pt !important;
      font-weight: ${(() => {
        const fw = effectiveSettings?.barcodeFontWeight;
        return fw === "normal" ? 500 : fw === "bolder" || fw === "black" ? 800 : 600;
      })()} !important;
      color: #000000 !important;
      line-height: 1.28 !important;
      letter-spacing: normal !important;
      word-spacing: normal !important;
      white-space: normal !important;
      overflow: visible !important;
      text-overflow: clip !important;
      text-rendering: auto !important;
    }
    .label-card .code-text {
      font-size: ${dims.codePt}pt !important;
      color: #000000 !important;
      line-height: 1.2 !important;
      overflow: visible !important;
      text-overflow: clip !important;
    }

    /* Logos inside labels */
    .label-card .custom-linear-logo-left,
    .label-card .logo-wrap {
      flex: 0 0 ${dims.logoSizeMm}mm !important;
      width: ${dims.logoSizeMm}mm !important;
      height: ${dims.logoSizeMm}mm !important;
      max-width: ${dims.logoSizeMm}mm !important;
      max-height: ${dims.logoSizeMm}mm !important;
      background: transparent !important;
    }
    .label-card .custom-linear-logo-left img,
    .label-card .logo-wrap img,
    .label-card .app-logo-footer {
      width: 100% !important;
      height: 100% !important;
      object-fit: contain !important;
      background: transparent !important;
    }

    /* ---- THERMAL RECEIPT ADAPTIVE RULES (non-label receipts on 80mm / 58mm) ---- */
    .paper-size-80mm .shop-name {
      font-size: 17px !important;
    }
    .paper-size-80mm table th,
    .paper-size-80mm table td {
      font-size: 10.5px !important;
      padding: 3px 2px !important;
    }
    .paper-size-80mm .header {
      display: flex !important;
      flex-direction: row !important;
      justify-content: space-between !important;
      align-items: center !important;
      gap: 6px !important;
    }

    .paper-size-58mm .header {
      flex-direction: column !important;
      align-items: center !important;
      text-align: center !important;
      gap: 3px !important;
    }
    .paper-size-58mm .shop-info {
      align-items: center !important;
      text-align: center !important;
      padding-left: 0 !important;
    }
    .paper-size-58mm .shop-name {
      font-size: 14px !important;
    }
    .paper-size-58mm .shop-desc {
      font-size: 10px !important;
    }
    .paper-size-58mm table th,
    .paper-size-58mm table td {
      font-size: 8.5px !important;
      padding: 2px 1px !important;
    }
    .paper-size-58mm .row,
    .paper-size-58mm .t-row {
      font-size: 11px !important;
    }
    .paper-size-58mm .net-box {
      font-size: 14px !important;
      padding: 5px !important;
    }
  `;
};



/**
 * Gets saved custom dimensions
 */
export const getSavedCustomDimensions = (
  contextKey: string,
  category: PaperCategory
): { width: string; height: string } => {
  try {
    const storeSettings = useAppStore.getState().settings;
    const defaultW =
      category === "barcode" && storeSettings?.barcodeRollWidth
        ? String(storeSettings.barcodeRollWidth)
        : category === "invoice_thermal"
        ? "58"
        : category === "document" || category === "invoice_sheet"
        ? "210"
        : "50";
    const defaultH =
      category === "barcode" && storeSettings?.barcodeRollHeight
        ? String(storeSettings.barcodeRollHeight)
        : category === "document" || category === "invoice_sheet"
        ? "297"
        : "30";
    const w =
      localStorage.getItem(`andrew_custom_w_win_${contextKey}`) ||
      localStorage.getItem(`andrew_custom_w_cat_${category}`) ||
      localStorage.getItem("andrew_print_custom_w") ||
      defaultW;
    const h =
      localStorage.getItem(`andrew_custom_h_win_${contextKey}`) ||
      localStorage.getItem(`andrew_custom_h_cat_${category}`) ||
      localStorage.getItem("andrew_print_custom_h") ||
      defaultH;
    return { width: w, height: h };
  } catch {
    return { width: "50", height: "30" };
  }
};
