import JsBarcode from "jsbarcode";
import { AppSettings } from "../types";
import { resolveLabelDimensions } from "./printPaperSizeService";

export interface BarcodeTextRun {
  isLtr: boolean;
  words: string[];
}

const ARABIC_CHAR_REGEX = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/;
const LATIN_CHAR_REGEX = /[A-Za-z]/;

const escapeBarcodeHtml = (txt: string): string =>
  txt
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

/**
 * Splits a single line into RTL/Arabic and LTR/Latin word runs so explicit DOM margins
 * can separate words reliably in html2canvas v1.4.1, Android WebView, and browser print
 * without breaking Arabic cursive joining or reversing multi-word English phrases.
 */
export const splitBarcodeWordsIntoRuns = (rawLine: string): BarcodeTextRun[] => {
  const words = (rawLine || "")
    .split(/[ \t\u00A0\u2000-\u200B\u202F\u205F\u3000\u000B\u000C\u2028\u2029]+/)
    .map((w) => w.trim())
    .filter(Boolean);

  if (words.length === 0) return [];

  const runs: BarcodeTextRun[] = [];
  for (const word of words) {
    const isLtr = LATIN_CHAR_REGEX.test(word) && !ARABIC_CHAR_REGEX.test(word);
    const prev = runs[runs.length - 1];
    if (isLtr && prev && prev.isLtr) {
      prev.words.push(word);
    } else if (isLtr) {
      runs.push({ isLtr: true, words: [word] });
    } else {
      runs.push({ isLtr: false, words: [word] });
    }
  }
  return runs;
};

/**
 * Extra explicit margin added alongside real ASCII space (" ") separators so barcode
 * label words keep a crisp ~0.40–0.44em gap across all Arabic fonts, Android WebView,
 * html2canvas v1.4.1, and 203 DPI thermal printers — even if either spaces OR margins drop.
 */
export const BARCODE_WORD_GAP_EM = "0.20em";

/**
 * Converts plain label text into HTML with explicit word-level spans separated by BOTH
 * a real ASCII space (" ") AND longhand box-model margins (margin-left in RTL, margin-right
 * in LTR) so spaces between Arabic and mixed names NEVER collapse on Android WebView,
 * html2canvas v1.4.1, RawBT, or 203 DPI thermal/vector print.
 */
export const formatBarcodeTextHtml = (rawText: string): string => {
  if (!rawText) return "";
  const lines = String(rawText).replace(/\r\n/g, "\n").split("\n");
  return lines
    .map((line) => {
      const runs = splitBarcodeWordsIntoRuns(line);
      if (runs.length === 0) return "";
      return runs
        .map((run, rIdx) => {
          const isLastRun = rIdx === runs.length - 1;
          const rtlMarginStyle = isLastRun
            ? "margin-top:0 !important;margin-bottom:0 !important;margin-right:0 !important;margin-left:0 !important;"
            : `margin-top:0 !important;margin-bottom:0 !important;margin-right:0 !important;margin-left:${BARCODE_WORD_GAP_EM} !important;`;
          if (run.isLtr && run.words.length > 1) {
            const inner = run.words
              .map((w, wIdx) => {
                const isLastWord = wIdx === run.words.length - 1;
                const isLong = w.length > 18;
                const longCls = isLong ? " barcode-word-long" : "";
                const lastCls = isLastWord ? " barcode-word-last" : "";
                const ltrMarginStyle = isLastWord
                  ? "margin-top:0 !important;margin-bottom:0 !important;margin-left:0 !important;margin-right:0 !important;"
                  : `margin-top:0 !important;margin-bottom:0 !important;margin-left:0 !important;margin-right:${BARCODE_WORD_GAP_EM} !important;`;
                const displayStyle = isLong
                  ? "display:inline !important;white-space:normal !important;"
                  : "display:inline-block !important;white-space:nowrap !important;";
                return `<span class="barcode-word-ltr${longCls}${lastCls}" style="${displayStyle}${ltrMarginStyle}padding:0 !important;vertical-align:baseline !important;">${escapeBarcodeHtml(w)}</span>`;
              })
              .join(" ");
            return `<span class="barcode-ltr-run${isLastRun ? " barcode-word-last" : ""}" dir="ltr" style="display:inline-block !important;direction:ltr !important;unicode-bidi:isolate !important;${rtlMarginStyle}padding:0 !important;vertical-align:baseline !important;">${inner}</span>`;
          }
          const word = run.words[0];
          const isLong = word.length > 18;
          const longCls = isLong ? " barcode-word-long" : "";
          const lastCls = isLastRun ? " barcode-word-last" : "";
          const dirAttr = run.isLtr ? ' dir="ltr"' : "";
          const displayStyle = isLong
            ? "display:inline !important;white-space:normal !important;"
            : "display:inline-block !important;white-space:nowrap !important;";
          return `<span class="barcode-word${longCls}${lastCls}"${dirAttr} style="${displayStyle}${rtlMarginStyle}padding:0 !important;vertical-align:baseline !important;">${escapeBarcodeHtml(word)}</span>`;
        })
        .join(" ");
    })
    .join("<br />");
};

const BARCODE_WORD_SPACING_CSS = `
  .barcode-word {
    display: inline-block !important;
    white-space: nowrap !important;
    letter-spacing: normal !important;
    word-spacing: normal !important;
    margin-top: 0 !important;
    margin-bottom: 0 !important;
    padding: 0 !important;
    max-width: 100% !important;
    vertical-align: baseline !important;
  }
  .barcode-word:not(.barcode-word-last) {
    margin-left: ${BARCODE_WORD_GAP_EM} !important;
    margin-right: 0 !important;
  }
  .barcode-word.barcode-word-long,
  .barcode-word-ltr.barcode-word-long {
    display: inline !important;
    white-space: normal !important;
    word-break: break-word !important;
  }
  .barcode-word-gap {
    display: none !important;
    width: 0 !important;
    margin: 0 !important;
    padding: 0 !important;
  }
  .barcode-ltr-run {
    display: inline-block !important;
    direction: ltr !important;
    unicode-bidi: isolate !important;
    margin-top: 0 !important;
    margin-bottom: 0 !important;
    padding: 0 !important;
    max-width: 100% !important;
    vertical-align: baseline !important;
    word-spacing: 0.06em !important;
  }
  .barcode-ltr-run:not(.barcode-word-last) {
    margin-left: ${BARCODE_WORD_GAP_EM} !important;
    margin-right: 0 !important;
  }
  .barcode-word-ltr {
    display: inline-block !important;
    white-space: nowrap !important;
    letter-spacing: normal !important;
    word-spacing: normal !important;
    margin-top: 0 !important;
    margin-bottom: 0 !important;
    padding: 0 !important;
    max-width: 100% !important;
    vertical-align: baseline !important;
  }
  .barcode-word-ltr:not(.barcode-word-last) {
    margin-right: ${BARCODE_WORD_GAP_EM} !important;
    margin-left: 0 !important;
  }
  .barcode-word-last {
    margin-left: 0 !important;
    margin-right: 0 !important;
  }
`;

const applyExplicitWordMargins = (
  parent: Element,
  selector: string,
  isLtrGroup: boolean
): void => {
  // Remove legacy .barcode-word-gap and <wbr> spacer nodes so browser & html2canvas use pure margins
  parent.querySelectorAll(":scope > .barcode-word-gap, :scope > wbr").forEach((n) => n.remove());

  const children = Array.from(parent.children).filter((child) => child.matches(selector));
  if (children.length === 0) return;

  // Group runs per visual line separated by <br>
  const groups: Element[][] = [[]];
  let cursor = parent.firstElementChild;
  while (cursor) {
    if (cursor.tagName.toLowerCase() === "br") {
      if (groups[groups.length - 1].length > 0) groups.push([]);
    } else if (cursor.matches(selector)) {
      groups[groups.length - 1].push(cursor);
    }
    cursor = cursor.nextElementSibling;
  }

  for (const group of groups) {
    group.forEach((child, idx) => {
      const el = child as HTMLElement;
      const isLast = idx === group.length - 1;
      el.classList.toggle("barcode-word-last", isLast);
      el.style.setProperty("margin-top", "0", "important");
      el.style.setProperty("margin-bottom", "0", "important");
      if (isLast) {
        el.style.setProperty("margin-left", "0", "important");
        el.style.setProperty("margin-right", "0", "important");
      } else if (isLtrGroup) {
        el.style.setProperty("margin-left", "0", "important");
        el.style.setProperty("margin-right", BARCODE_WORD_GAP_EM, "important");
      } else {
        el.style.setProperty("margin-left", BARCODE_WORD_GAP_EM, "important");
        el.style.setProperty("margin-right", "0", "important");
      }
      el.style.setProperty("padding", "0", "important");
      el.style.setProperty("vertical-align", "baseline", "important");
      if (el.classList.contains("barcode-word-long")) {
        el.style.setProperty("display", "inline", "important");
        el.style.setProperty("white-space", "normal", "important");
      } else {
        el.style.setProperty("display", "inline-block", "important");
        if (!el.classList.contains("barcode-ltr-run")) {
          el.style.setProperty("white-space", "nowrap", "important");
        }
      }
      // Guarantee a real ASCII space text node between consecutive word spans so
      // Android WebView, copy/paste, RawBT HTML, and font fallbacks never merge words.
      if (!isLast) {
        const next = el.nextSibling;
        if (!next || next.nodeType !== Node.TEXT_NODE || !/^\s+$/.test(next.nodeValue || "")) {
          const ownerDoc = el.ownerDocument;
          if (ownerDoc && el.parentNode) {
            el.parentNode.insertBefore(ownerDoc.createTextNode(" "), el.nextSibling);
          }
        }
      }
    });
  }
};

/**
 * Ensures every barcode label text element inside a DOM document (including cloned docs
 * right before html2canvas rasterization) uses explicit word spans with real space text
 * nodes AND box-model margins so spaces between Arabic words never disappear during thermal or image printing.
 */
export const wrapBarcodeWordSpacingInDocument = (doc: Document): void => {
  try {
    if (!doc) return;
    if (doc.head) {
      let styleEl = doc.getElementById("andrew-barcode-word-spacing-style") as HTMLStyleElement | null;
      if (!styleEl) {
        styleEl = doc.createElement("style");
        styleEl.id = "andrew-barcode-word-spacing-style";
        doc.head.appendChild(styleEl);
      }
      styleEl.textContent = `
        .label-card .field-value,
        .label-card .notes-value,
        .label-card .qr-name,
        .label-card .name-text {
          letter-spacing: normal !important;
          word-spacing: 0.06em !important;
          white-space: normal !important;
        }
        .label-card .amount-value,
        .label-card .qr-price,
        .label-card .price-text {
          letter-spacing: normal !important;
          word-spacing: 0.16em !important;
        }
        ${BARCODE_WORD_SPACING_CSS}
      `;
    }

    const targets = doc.querySelectorAll(
      ".label-card .field-value, .label-card .notes-value, .label-card .qr-name, .label-card .name-text"
    );
    targets.forEach((el) => {
      if (el.querySelector(".barcode-word, .barcode-ltr-run, .barcode-word-ltr")) {
        applyExplicitWordMargins(el, ".barcode-word, .barcode-ltr-run", false);
        el.querySelectorAll(".barcode-ltr-run").forEach((runEl) => {
          applyExplicitWordMargins(runEl, ".barcode-word-ltr", true);
        });
        return;
      }
      const rawText = el.textContent || "";
      if (!rawText.trim() || !/[ \t\u00A0\u2000-\u200B\u202F\u205F\u3000]/.test(rawText.trim())) {
        return;
      }
      // Preserve simple elements that only contain text and <br> nodes
      const hasComplexChildren = Array.from(el.children).some(
        (child) => child.tagName.toLowerCase() !== "br"
      );
      if (hasComplexChildren) return;

      const htmlWithBreaks = el.innerHTML
        .replace(/<br\s*\/?>/gi, "\n")
        .replace(/&nbsp;/gi, " ")
        .replace(/&amp;/gi, "&")
        .replace(/&lt;/gi, "<")
        .replace(/&gt;/gi, ">")
        .replace(/&quot;/gi, '"');
      el.innerHTML = formatBarcodeTextHtml(htmlWithBreaks);
    });
  } catch (err) {
    console.warn("wrapBarcodeWordSpacingInDocument warning:", err);
  }
};

/**
 * Transforms an HTML string containing barcode `.label-card` nodes so direct A4/A5/vector
 * print paths also keep crisp Arabic word spacing without relying solely on html2canvas.
 */
export const wrapBarcodeWordSpacingInHtml = (rawHtml: string): string => {
  if (!rawHtml || typeof DOMParser === "undefined") return rawHtml;
  if (!/class=["'][^"']*label-card/i.test(rawHtml)) return rawHtml;
  try {
    const parsed = new DOMParser().parseFromString(rawHtml, "text/html");
    wrapBarcodeWordSpacingInDocument(parsed);
    return `<!DOCTYPE html>${parsed.documentElement.outerHTML}`;
  } catch {
    return rawHtml;
  }
};

/**
 * Resolves the effective linear barcode (CODE128) value:
 * 1) Uses explicit `customBarcodeLinearCode` if provided by the user.
 * 2) Otherwise inherits directly from the regular barcode (`customBarcodeQrLink` or `receiptQrLink`).
 * 3) Falls back to labelName / emergency safe code only if all barcode settings are empty.
 */
export const resolveLinearBarcodePayload = (
  settings?: Partial<AppSettings>,
  fallbackLabelName?: string
): string => {
  const toAscii = (str: string) => str.replace(/[^\x20-\x7E]/g, "").trim();

  const explicitLinear = toAscii(settings?.customBarcodeLinearCode || "");
  if (explicitLinear) {
    return explicitLinear.slice(0, 48);
  }

  const regularBarcode =
    toAscii(settings?.customBarcodeQrLink || "") ||
    toAscii(settings?.receiptQrLink || "");
  if (regularBarcode) {
    return regularBarcode.slice(0, 48);
  }

  const cleanLabel = toAscii(fallbackLabelName || "");
  if (cleanLabel) {
    return cleanLabel.slice(0, 24);
  }

  return "000000";
};

/**
 * Generates a razor-sharp, scanner-ready CODE128 PNG data URL.
 * Uses integer module width and mandatory quiet zones so laser, CCD, and camera scanners read reliably.
 */
export const generateLinearBarcodeDataUrl = (
  value: string,
  options?: {
    height?: number;
    barWidth?: number;
    margin?: number;
    displayValue?: boolean;
    fontSize?: number;
    textMargin?: number;
  }
): string => {
  const clean = (value || "").replace(/[^\x20-\x7E]/g, "").trim() || "000000";
  const canvas = document.createElement("canvas");
  const baseHeight = options?.height ?? 78;
  // Scale bar height proportionally for longer payloads so the bars stay tall and scannable on narrow labels
  const lengthBoost = clean.length > 10 ? Math.min(60, Math.round((clean.length - 10) * 1.9)) : 0;
  const effectiveHeight = Math.max(58, Math.min(148, baseHeight + lengthBoost));
  const quietX = options?.margin ?? 10;
  const cfg = {
    format: "CODE128",
    width: options?.barWidth ?? 2,
    height: effectiveHeight,
    margin: 0,
    marginLeft: quietX,
    marginRight: quietX,
    marginTop: 2,
    marginBottom: options?.displayValue ? 3 : 2,
    displayValue: options?.displayValue ?? false,
    fontOptions: "bold",
    font: "monospace",
    fontSize: options?.fontSize ?? 16,
    textMargin: options?.textMargin ?? 3,
    background: "#ffffff",
    lineColor: "#000000",
  };
  try {
    JsBarcode(canvas, clean, cfg);
  } catch {
    try {
      JsBarcode(canvas, "000000", cfg);
    } catch {
      return "";
    }
  }
  return canvas.toDataURL("image/png");
};

export const PRINT_GOOGLE_FONTS_URL =
  "https://fonts.googleapis.com/css2?family=Alexandria:wght@400;600;700;800;900&family=Almarai:wght@400;700;800&family=Amiri:wght@400;700&family=Cairo:wght@400;500;600;700;800;900&family=IBM+Plex+Sans+Arabic:wght@400;500;600;700&family=Tajawal:wght@400;500;700;800;900&display=swap";

/**
 * Returns the Google Fonts `<link>` tag to embed all supported Arabic and English fonts.
 */
export const getPrintFontsLink = (): string => {
  return `<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="${PRINT_GOOGLE_FONTS_URL}" rel="stylesheet">`;
};

/**
 * Maps font key to actual CSS font-family string.
 */
export const resolveFontFamily = (key?: string): string => {
  switch (key) {
    case "tahoma":
      return "Tahoma, 'Cairo', 'Tajawal', 'Noto Sans Arabic', 'Segoe UI', Arial, sans-serif";
    case "tajawal":
      return "'Tajawal', 'Cairo', 'Almarai', 'Noto Sans Arabic', 'Segoe UI', Tahoma, sans-serif";
    case "almarai":
      return "'Almarai', 'Cairo', 'Tajawal', 'Noto Sans Arabic', 'Segoe UI', Tahoma, sans-serif";
    case "alexandria":
      return "'Alexandria', 'Cairo', 'Tajawal', 'Noto Sans Arabic', 'Segoe UI', Tahoma, sans-serif";
    case "amiri":
      return "'Amiri', 'Cairo', 'Tajawal', 'Noto Sans Arabic', serif";
    case "arial":
      return "Arial, 'Cairo', 'Tajawal', 'Noto Sans Arabic', 'Segoe UI', sans-serif";
    case "monospace":
    case "courier":
      return "'Cairo', 'Courier New', Courier, monospace";
    case "cairo":
    default:
      return "'Cairo', 'Almarai', 'Tajawal', 'Noto Sans Arabic', Tahoma, 'Segoe UI', Arial, sans-serif";
  }
};

/**
 * Resolves font weight number from key.
 */
export const resolveFontWeight = (key?: string): number => {
  switch (key) {
    case "normal":
      return 500;
    case "bold":
      return 700;
    case "bolder":
    case "black":
      return 900;
    default:
      return 700;
  }
};

/**
 * Generates dynamic CSS rules for Barcode Labels (50x30, 40x25, 38x25, roll_50, 58mm, 80mm, A4, A5, Custom).
 */
export const getBarcodeDynamicCss = (
  settings?: Partial<AppSettings>,
  paperSize: string = "50x30",
  options?: { customW?: string; customH?: string; isMultiLabel?: boolean; marginTopOverride?: number; marginBottomOverride?: number }
): string => {
  const fontFamily = resolveFontFamily(settings?.barcodeFontFamily);
  const fontWeight = resolveFontWeight(settings?.barcodeFontWeight);
  const dims = resolveLabelDimensions(
    paperSize,
    options?.customW || "50",
    options?.customH || "30",
    settings,
    options?.marginTopOverride,
    options?.marginBottomOverride
  );

  const elemWidthScale =
    typeof settings?.barcodeElementWidthScale === "number"
      ? Math.max(0.7, Math.min(1.5, settings.barcodeElementWidthScale))
      : 1.0;

  let borderStyle = "none";
  switch (settings?.barcodeBorderThickness) {
    case "thin":
      borderStyle = "1px solid #000000";
      break;
    case "medium":
      borderStyle = "1.5px solid #000000";
      break;
    case "thick":
      borderStyle = "2.5px solid #000000";
      break;
    case "dashed":
      borderStyle = "1px dashed #000000";
      break;
    case "none":
    default:
      borderStyle = "none";
      break;
  }

  const notesWeight = fontWeight <= 500 ? 500 : fontWeight >= 900 ? 800 : 600;
  const amountWeight = Math.max(700, fontWeight);

  const contrastFilter =
    settings?.barcodeGraphicsContrast === "ultra_sharp"
      ? "contrast(140%)"
      : settings?.barcodeGraphicsContrast === "high_black"
      ? "contrast(115%)"
      : "none";

  const linearContrastFilter =
    settings?.barcodeGraphicsContrast === "ultra_sharp"
      ? "contrast(160%)"
      : settings?.barcodeGraphicsContrast === "high_black"
      ? "contrast(125%)"
      : "none";

  const isDieCutLabel = !dims.isContinuousRoll && !dims.isSheet;
  const pageSizeRule = dims.isSheet
    ? `size: ${dims.widthMm}mm ${dims.heightMm}mm;`
    : `size: ${dims.widthMm}mm ${dims.labelHeightMm}mm;`;

  const labelFlowCss = dims.isContinuousRoll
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
    @page {
      ${pageSizeRule}
      margin: 0mm !important;
    }
    * {
      box-sizing: border-box !important;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
      margin: 0;
      padding: 0;
      line-height: 1.2 !important;
    }
    html, body {
      width: ${dims.widthMm}mm !important;
      max-width: ${dims.widthMm}mm !important;
      height: auto !important;
      min-height: ${dims.labelHeightMm}mm !important;
      max-height: none !important;
      margin: 0 !important;
      padding: ${dims.isSheet ? "6mm" : "0"} !important;
      overflow: visible !important;
      background: #ffffff !important;
      font-family: ${fontFamily} !important;
      direction: rtl !important;
      -webkit-text-size-adjust: 100% !important;
    }
    body {
      display: flex !important;
      flex-direction: ${dims.isSheet ? "row" : "column"} !important;
      ${dims.isSheet ? "flex-wrap: wrap !important; gap: 3mm !important; align-content: flex-start !important;" : ""}
      align-items: ${dims.isSheet ? "flex-start" : "center"} !important;
      justify-content: flex-start !important;
      box-sizing: border-box !important;
      background: #ffffff !important;
      overflow: visible !important;
    }

    /* Base Label Card with Exact Calculated Dimensions */
    .barcode-printing-container, .label-card, .label-container, .label-layout {
      width: ${dims.printableWidthMm}mm !important;
      height: ${dims.labelHeightMm}mm !important;
      max-width: ${dims.printableWidthMm}mm !important;
      max-height: ${dims.labelHeightMm}mm !important;
      min-height: ${dims.labelHeightMm}mm !important;
      box-sizing: border-box !important;
      padding-top: ${dims.padTopMm}mm !important;
      padding-left: ${dims.padXmm}mm !important;
      padding-right: ${dims.padXmm}mm !important;
      padding-bottom: ${dims.padBottomMm}mm !important;
      margin: 0 !important;
      background: #ffffff !important;
      border: ${borderStyle} !important;
      overflow: visible !important;
      position: relative !important;
      display: flex !important;
      flex-direction: column !important;
      justify-content: space-between !important;
      align-items: stretch !important;
      page-break-inside: avoid !important;
      break-inside: avoid !important;
      flex-shrink: 0 !important;
    }

    ${labelFlowCss}

    .barcode-printing-container img,
    .barcode-printing-container .app-logo-footer,
    .barcode-printing-container .qr-img,
    .barcode-printing-container .linear-barcode-img {
      max-width: 100% !important;
      object-fit: contain !important;
    }
    .barcode-printing-container .logo-wrap img {
      object-fit: contain !important;
    }
    .barcode-printing-container .qr-img-box img {
      aspect-ratio: 1/1 !important;
      object-fit: contain !important;
    }

    /* === 1. QR Code Layout (Right Info, Left QR Code) === */
    .label-card.qr-layout, .qr-layout {
      flex-direction: row !important;
      align-items: center !important;
      justify-content: space-between !important;
      gap: 1.5mm !important;
    }
    .data-side, .qr-info {
      flex: 1 1 auto !important;
      min-width: 0 !important;
      height: 100% !important;
      display: flex !important;
      flex-direction: column !important;
      justify-content: center !important;
      align-items: flex-start !important;
      gap: 0.6mm !important;
      text-align: right !important;
      overflow: visible !important;
    }
    .field-value, .qr-name, .name-text {
      font-family: ${fontFamily} !important;
      font-size: ${dims.namePt}pt !important;
      font-weight: ${fontWeight} !important;
      color: #000000 !important;
      line-height: 1.3 !important;
      letter-spacing: normal !important;
      word-spacing: 0.06em !important;
      padding: 0 !important;
      margin: 0 !important;
      text-align: right !important;
      direction: rtl !important;
      width: 100% !important;
      display: block !important;
      white-space: normal !important;
      word-break: break-word !important;
      overflow: visible !important;
      text-overflow: clip !important;
      text-rendering: auto !important;
    }
    ${BARCODE_WORD_SPACING_CSS}
    .amount-value, .qr-price, .price-text {
      font-family: ${fontFamily} !important;
      font-size: ${dims.pricePt}pt !important;
      font-weight: ${amountWeight} !important;
      color: #000000 !important;
      line-height: 1.28 !important;
      letter-spacing: normal !important;
      word-spacing: 0.16em !important;
      padding: 0 !important;
      margin: 0 !important;
      text-align: right !important;
      direction: rtl !important;
      white-space: nowrap !important;
      overflow: visible !important;
      text-overflow: clip !important;
      width: 100% !important;
      text-rendering: auto !important;
    }
    .notes-value {
      font-family: ${fontFamily} !important;
      font-size: ${dims.notesPt}pt !important;
      font-weight: ${notesWeight} !important;
      color: #000000 !important;
      line-height: 1.28 !important;
      letter-spacing: normal !important;
      word-spacing: 0.06em !important;
      padding: 0 !important;
      margin: 0 !important;
      text-align: right !important;
      direction: rtl !important;
      white-space: normal !important;
      word-break: break-word !important;
      overflow: visible !important;
      text-overflow: clip !important;
      width: 100% !important;
      text-rendering: auto !important;
    }

    /* Fixed QR Code on the Left */
    .barcode-side, .qr-img-box {
      flex: 0 0 ${dims.qrSizeMm}mm !important;
      width: ${dims.qrSizeMm}mm !important;
      height: ${dims.qrSizeMm}mm !important;
      max-width: ${dims.qrSizeMm}mm !important;
      max-height: ${dims.qrSizeMm}mm !important;
      display: flex !important;
      align-items: center !important;
      justify-content: center !important;
      background: #ffffff !important;
      overflow: visible !important;
    }
    .qr-img, .qr-img-box img {
      width: 100% !important;
      height: 100% !important;
      object-fit: contain !important;
      aspect-ratio: 1/1 !important;
      filter: ${contrastFilter} !important;
    }

    /* === 2. Linear Barcode Layout (Vertical Stacking) === */
    .label-card.linear-layout, .linear-layout {
      flex-direction: column !important;
      align-items: center !important;
      justify-content: center !important;
      gap: 0.45mm !important;
    }
    .linear-text-top {
      width: 100% !important;
      display: flex !important;
      flex-direction: column !important;
      align-items: center !important;
      justify-content: center !important;
      gap: 0.3mm !important;
      text-align: center !important;
      overflow: visible !important;
      flex-shrink: 0 !important;
    }
    .linear-layout .field-value {
      text-align: center !important;
      font-size: ${dims.namePt}pt !important;
      white-space: normal !important;
      word-break: break-word !important;
      overflow: visible !important;
      text-overflow: clip !important;
      letter-spacing: normal !important;
      word-spacing: 0.06em !important;
    }
    .linear-layout .amount-value {
      text-align: center !important;
      font-size: ${dims.pricePt}pt !important;
    }
    .linear-meta {
      display: flex !important;
      justify-content: space-between !important;
      align-items: center !important;
      width: 100% !important;
      font-size: ${dims.metaPt}pt !important;
      font-weight: 800 !important;
      color: #000000 !important;
      overflow: visible !important;
      white-space: nowrap !important;
      gap: 2mm !important;
    }

    /* Dynamic Linear Barcode Wrap (preserves quiet zones & tall crisp bar ratios) */
    .barcode-wrap {
      width: 100% !important;
      max-width: ${dims.barcodeWidthMm}mm !important;
      flex: 0 1 auto !important;
      min-height: 5mm !important;
      height: ${dims.barcodeHeightMm}mm !important;
      max-height: ${dims.barcodeHeightMm}mm !important;
      display: flex !important;
      align-items: center !important;
      justify-content: center !important;
      overflow: visible !important;
      background: #ffffff !important;
      padding-bottom: 0px !important;
      margin: 0 auto !important;
    }
    .barcode-wrap img, .linear-barcode-img {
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
      filter: ${linearContrastFilter} !important;
    }
    .code-text {
      font-family: monospace, 'Courier New', Courier, sans-serif !important;
      font-size: ${dims.codePt}pt !important;
      font-weight: 800 !important;
      color: #000000 !important;
      direction: ltr !important;
      text-align: center !important;
      width: 100% !important;
      overflow: visible !important;
      text-overflow: clip !important;
      white-space: nowrap !important;
      flex-shrink: 0 !important;
      line-height: 1.2 !important;
    }

    /* === 3. Custom Linear Layout === */
    .label-card.custom-linear-layout, .custom-linear-layout {
      flex-direction: column !important;
      justify-content: space-between !important;
      align-items: stretch !important;
      gap: 0.4mm !important;
    }
    .custom-linear-top {
      display: flex !important;
      flex-direction: row !important;
      justify-content: space-between !important;
      align-items: center !important;
      width: 100% !important;
      overflow: visible !important;
      gap: 1.5mm !important;
      flex-shrink: 0 !important;
    }
    .custom-linear-info-right {
      display: flex !important;
      flex-direction: column !important;
      align-items: flex-start !important;
      justify-content: center !important;
      text-align: right !important;
      flex: 1 1 auto !important;
      min-width: 0 !important;
      overflow: visible !important;
      gap: 0.4mm !important;
    }
    .custom-linear-info-right .field-value {
      font-family: ${fontFamily} !important;
      font-size: ${dims.namePt}pt !important;
      font-weight: ${fontWeight} !important;
      color: #000000 !important;
      text-align: right !important;
      direction: rtl !important;
      width: 100% !important;
      white-space: normal !important;
      word-break: break-word !important;
      overflow: visible !important;
      text-overflow: clip !important;
      letter-spacing: normal !important;
      word-spacing: 0.06em !important;
      text-rendering: auto !important;
    }
    .custom-linear-info-right .amount-value {
      font-family: ${fontFamily} !important;
      font-size: ${dims.pricePt}pt !important;
      font-weight: ${amountWeight} !important;
      color: #000000 !important;
      text-align: right !important;
      direction: rtl !important;
      white-space: nowrap !important;
      overflow: visible !important;
      text-overflow: clip !important;
      width: 100% !important;
      letter-spacing: normal !important;
      word-spacing: 0.16em !important;
    }
    .custom-linear-logo-left {
      flex: 0 0 ${dims.logoSizeMm}mm !important;
      width: ${dims.logoSizeMm}mm !important;
      height: ${dims.logoSizeMm}mm !important;
      max-width: ${dims.logoSizeMm}mm !important;
      max-height: ${dims.logoSizeMm}mm !important;
      display: flex !important;
      align-items: center !important;
      justify-content: center !important;
      overflow: visible !important;
      background: transparent !important;
    }
    .custom-linear-logo-left img {
      width: 100% !important;
      height: 100% !important;
      object-fit: contain !important;
      background: transparent !important;
      opacity: 1 !important;
    }
    .custom-linear-barcode-mid {
      width: 100% !important;
      max-width: ${dims.barcodeWidthMm}mm !important;
      flex: 1 1 auto !important;
      min-height: 8mm !important;
      height: ${dims.barcodeHeightMm}mm !important;
      max-height: ${dims.barcodeHeightMm}mm !important;
      display: flex !important;
      flex-direction: column !important;
      align-items: center !important;
      justify-content: center !important;
      overflow: visible !important;
      background: #ffffff !important;
      padding-bottom: 1px !important;
      margin: 0 auto !important;
    }
    .custom-linear-barcode-mid img, .custom-linear-barcode-mid .linear-barcode-img {
      width: ${Math.min(100, Math.round(92 + (elemWidthScale - 0.7) * 10))}% !important;
      max-width: 100% !important;
      height: ${dims.barcodeHeightMm}mm !important;
      max-height: ${dims.barcodeHeightMm}mm !important;
      object-fit: contain !important;
      aspect-ratio: auto !important;
      image-rendering: -webkit-optimize-contrast !important;
      image-rendering: crisp-edges !important;
      image-rendering: pixelated !important;
      background: #ffffff !important;
      filter: ${linearContrastFilter} !important;
    }
    .custom-linear-notes-bottom {
      width: 100% !important;
      text-align: center !important;
      overflow: visible !important;
      flex-shrink: 0 !important;
      display: flex !important;
      align-items: center !important;
      justify-content: center !important;
    }
    .custom-linear-notes-bottom .notes-value {
      font-family: ${fontFamily} !important;
      font-size: ${dims.notesPt}pt !important;
      font-weight: ${notesWeight} !important;
      color: #000000 !important;
      text-align: center !important;
      direction: rtl !important;
      white-space: normal !important;
      word-break: break-word !important;
      overflow: visible !important;
      text-overflow: clip !important;
      width: 100% !important;
      letter-spacing: normal !important;
      word-spacing: 0.06em !important;
      text-rendering: auto !important;
    }

    .logo-wrap {
      width: ${dims.logoSizeMm}mm !important;
      height: ${dims.logoSizeMm}mm !important;
      display: flex !important;
      align-items: center !important;
      justify-content: center !important;
      overflow: visible !important;
      background: transparent !important;
    }
    .app-logo-footer, .logo-wrap img, .custom-linear-logo-left img {
      width: 100% !important;
      height: 100% !important;
      object-fit: contain !important;
      opacity: 1 !important;
      background: transparent !important;
    }

    @media print {
      html, body {
        margin: 0mm !important;
        padding: ${dims.isSheet ? "6mm" : "0mm"} !important;
        height: auto !important;
        max-height: none !important;
        overflow: visible !important;
      }
      .label-card, .label-container, .label-layout,
      .field-value, .amount-value, .notes-value, .code-text, .linear-meta,
      p, span, div {
        overflow: visible !important;
        text-overflow: clip !important;
      }
      .label-card, .label-container, .label-layout {
        ${isDieCutLabel ? "margin-bottom: 0mm !important;" : ""}
      }
    }
  `;
};


/**
 * Generates dynamic CSS rules for Thermal Invoices (80mm & 58mm).
 */
export const getThermalDynamicCss = (settings?: Partial<AppSettings>): string => {
  const fontFamily = resolveFontFamily(settings?.thermalFontFamily);
  const fontWeight = resolveFontWeight(settings?.thermalFontWeight);
  
  // Paper Trim Engine Settings
  const trimHeaderFooter = settings?.rawbtPaperTrimHeaderFooter !== false;
  const trimOuterBorder = settings?.rawbtPaperTrimOuterBorder === true;
  const trimBetweenPages = settings?.rawbtPaperTrimBetweenPages !== false;

  const sideMargins = trimOuterBorder ? "0mm" : (settings?.thermalSideMargins || "2mm");

  let baseFontSize = "13px";
  let titleFontSize = "16px";
  let smallFontSize = "11px";
  switch (settings?.thermalFontSize) {
    case "compact":
      baseFontSize = "11px";
      titleFontSize = "14px";
      smallFontSize = "9.5px";
      break;
    case "large":
      baseFontSize = "15px";
      titleFontSize = "18px";
      smallFontSize = "12px";
      break;
    case "xlarge":
      baseFontSize = "17px";
      titleFontSize = "21px";
      smallFontSize = "13.5px";
      break;
    case "standard":
    default:
      baseFontSize = "13px";
      titleFontSize = "16px";
      smallFontSize = "11px";
      break;
  }

  let dividerCss = "border-top: 1.5px dashed #000000;";
  switch (settings?.thermalDividerThickness) {
    case "1px_solid":
      dividerCss = "border-top: 1px solid #000000;";
      break;
    case "1px_dashed":
      dividerCss = "border-top: 1px dashed #000000;";
      break;
    case "2px_solid":
      dividerCss = "border-top: 2px solid #000000;";
      break;
    case "2px_dashed":
      dividerCss = "border-top: 2px dashed #000000;";
      break;
    case "3px_solid":
      dividerCss = "border-top: 3px solid #000000;";
      break;
    default:
      dividerCss = "border-top: 1.5px dashed #000000;";
      break;
  }

  const logoFilter =
    settings?.thermalLogoContrast === "high_contrast"
      ? "contrast(130%)"
      : settings?.thermalLogoContrast === "grayscale"
      ? "grayscale(100%) contrast(110%)"
      : "none";

  const rawFeedMargin =
    typeof settings?.escposFeedMargin === "number"
      ? settings.escposFeedMargin
      : 3;
  const thermalFeedMargin = trimHeaderFooter ? Math.min(rawFeedMargin, 2) : rawFeedMargin;

  const dividerMargin = trimHeaderFooter ? "margin: 3px 0 !important;" : "margin: 5px 0;";
  const rowMargin = trimHeaderFooter ? "margin-top: 1.5px !important; margin-bottom: 1.5px !important;" : "margin-top: 2px; margin-bottom: 2px;";
  const headerMargin = "margin-top: 0mm !important; margin-bottom: 2px !important; padding-top: 0mm !important;";
  const qrMargin = trimHeaderFooter ? "margin: 2px 0 2px 0 !important;" : "margin: 4px 0 3px 0;";
  const footerMargin = trimHeaderFooter ? "margin-top: 2px !important; margin-bottom: 0mm !important; padding-bottom: 0mm !important;" : "margin-top: 4px; margin-bottom: 2px;";

  return `
    @page {
      size: auto;
      margin: 0 !important;
      margin-top: 0mm !important;
      margin-bottom: 0mm !important;
    }
    @media print {
      @page {
        size: auto;
        margin: 0 !important;
        margin-top: 0mm !important;
        margin-bottom: 0mm !important;
      }
    }
    * {
      box-sizing: border-box !important;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
      line-height: 1.35 !important;
    }
    html, body {
      width: 100%;
      margin: 0 !important;
      padding: 0 !important;
      top: 0 !important;
      background: #ffffff;
      font-family: ${fontFamily};
      font-size: ${baseFontSize};
      font-weight: ${fontWeight};
      color: #000000;
      direction: rtl;
      overflow: visible !important;
      vertical-align: top !important;
      line-height: 1.35 !important;
    }
    body {
      margin-top: 0 !important;
      padding-top: 0 !important;
      padding-left: ${sideMargins};
      padding-right: ${sideMargins};
      overflow: visible !important;
    }
    .receipt-container, .container, .print-page, .thermal-receipt {
      width: 100%;
      max-width: 100%;
      margin-top: 0 !important;
      padding-top: 0 !important;
      padding-left: ${sideMargins} !important;
      padding-right: ${sideMargins} !important;
      overflow: visible !important;
    }
    .header {
      display: flex;
      flex-direction: row;
      justify-content: space-between;
      align-items: center;
      ${headerMargin}
    }
    .shop-title {
      font-size: ${titleFontSize};
      font-weight: 900;
      margin: 0;
      padding: 0 !important;
      line-height: 1.3 !important;
    }
    .shop-info {
      font-size: ${smallFontSize};
      line-height: 1.3 !important;
      padding: 0 !important;
      margin-bottom: 2px;
    }
    .logo {
      width: 44px;
      height: 44px;
      object-fit: contain;
      filter: ${logoFilter};
      -webkit-filter: ${logoFilter};
      background: transparent !important;
    }
    .divider, hr {
      border: none;
      ${dividerCss}
      ${dividerMargin}
      width: 100%;
    }
    .row, .t-row {
      display: flex;
      justify-content: space-between;
      align-items: center;
      ${rowMargin}
      padding-top: 0 !important;
      padding-bottom: 0 !important;
      font-size: ${baseFontSize};
      word-break: break-word;
      line-height: 1.3 !important;
    }
    .t-row.bold, .total-row {
      font-weight: 900;
      font-size: calc(${baseFontSize} * 1.15);
      padding-top: 0 !important;
      padding-bottom: 2px !important;
      line-height: 1.35 !important;
    }
    .qr-container {
      text-align: center;
      ${qrMargin}
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
    }
    .qr-container img {
      width: 110px;
      height: 110px;
      object-fit: contain;
    }
    .footer-text {
      text-align: center;
      font-size: ${smallFontSize};
      ${footerMargin}
      padding-top: 0 !important;
      font-weight: bold;
      line-height: 1.3 !important;
    }

    ${trimBetweenPages ? `.page-break, .receipt-page-break { page-break-after: always !important; break-after: page !important; }` : ``}

    @media print {
      body {
        margin-bottom: ${thermalFeedMargin}mm !important;
        padding-bottom: 0 !important;
        overflow: visible !important;
      }
      .receipt-container, .container, .print-page, .invoice-box, .thermal-receipt {
        margin-bottom: ${thermalFeedMargin}mm !important;
        padding-bottom: 0 !important;
        overflow: visible !important;
      }
      p, span, td, th, div, h1, h2, h3, h4, h5, h6, .row, .t-row, .total-row, .shop-title, .shop-info, .footer-text {
        overflow: visible !important;
        text-overflow: clip !important;
      }
    }
  `;
};

/**
 * Generates dynamic CSS rules for A4 & A5 Standard Invoices & Reports.
 */
export const getA4A5DynamicCss = (settings?: Partial<AppSettings>): string => {
  const fontFamily = resolveFontFamily(settings?.a4a5FontFamily);
  const fontWeight = resolveFontWeight(settings?.a4a5FontWeight);
  const sideMargins = settings?.a4a5SideMargins || "10mm";

  let baseFontSize = "13px";
  let titleFontSize = "22px";
  switch (settings?.a4a5FontSize) {
    case "small":
      baseFontSize = "11.5px";
      titleFontSize = "19px";
      break;
    case "large":
      baseFontSize = "15px";
      titleFontSize = "25px";
      break;
    case "xlarge":
      baseFontSize = "17px";
      titleFontSize = "28px";
      break;
    case "medium":
    default:
      baseFontSize = "13px";
      titleFontSize = "22px";
      break;
  }

  let tableBorderCss = "border: 1.5px solid #000000;";
  let cellBorderCss = "border: 1px solid #000000;";
  switch (settings?.a4a5BorderThickness) {
    case "thin_1px":
      tableBorderCss = "border: 1.5px solid #000000;";
      cellBorderCss = "border: 1px solid #000000;";
      break;
    case "medium_2px":
      tableBorderCss = "border: 2px solid #000000;";
      cellBorderCss = "border: 1.5px solid #000000;";
      break;
    case "thick_3px":
      tableBorderCss = "border: 3px solid #000000;";
      cellBorderCss = "border: 2px solid #000000;";
      break;
    case "borderless":
      tableBorderCss = "border: none;";
      cellBorderCss = "border-bottom: 1.5px solid #000000;";
      break;
  }

  const orientation = settings?.documentOrientation === "landscape" ? "landscape" : "portrait";
  const docPaper = settings?.defaultDocumentPaperSize || "A4";
  const pageSizeDirective =
    docPaper === "A4" || docPaper === "A5"
      ? `size: ${docPaper} ${orientation};`
      : `size: auto ${orientation};`;
  const colorFilterCss =
    settings?.documentColorMode === "grayscale" ? "filter: grayscale(100%);" : "";

  return `
    * {
      box-sizing: border-box !important;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
      line-height: 1.35 !important;
    }
    @page {
      ${pageSizeDirective}
      margin: ${sideMargins};
    }
    html, body {
      width: 100%;
      height: auto !important;
      min-height: 0 !important;
      margin: 0;
      padding: 0;
      background: #ffffff;
      font-family: ${fontFamily};
      font-size: ${baseFontSize};
      font-weight: ${fontWeight};
      color: #0f172a;
      direction: rtl;
      line-height: 1.35 !important;
      overflow: visible !important;
      ${colorFilterCss}
    }
    body {
      padding: ${sideMargins};
    }
    .doc-container, .doc-header, .doc-title, th, td, p, span, div, h1, h2, h3, h4, h5, h6 {
      overflow: visible !important;
      text-overflow: clip !important;
    }
    .doc-container {
      width: 100%;
      max-width: 100%;
      margin: 0 auto;
    }
    .doc-header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      border-bottom: 2px solid #0f172a;
      padding-bottom: 8px;
      margin-bottom: 12px;
    }
    .doc-title {
      font-size: ${titleFontSize};
      font-weight: 900;
      margin: 0;
      padding: 0;
      color: #0f172a;
      line-height: 1.2 !important;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      margin: 8px 0;
      ${tableBorderCss}
    }
    th, td {
      padding: 8px 10px;
      text-align: right;
      ${cellBorderCss}
      line-height: 1.3 !important;
      vertical-align: middle !important;
    }
    th {
      background-color: #f8fafc;
      font-weight: 900;
      color: #1e293b;
    }
    .stamp-box {
      width: 150px;
      height: 80px;
      border: 1.5px dashed #64748b;
      border-radius: 8px;
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 11px;
      color: #64748b;
      font-weight: bold;
      margin-top: 16px;
    }
  `;
};
