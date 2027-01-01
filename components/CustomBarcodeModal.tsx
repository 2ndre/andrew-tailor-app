import React, { useState, useEffect, useRef, useMemo, useCallback } from "react";
import {
  X,
  QrCode,
  Printer,
  FileText,
  User,
  DollarSign,
  Barcode,
  Download,
  Eraser,
  Eye,
} from "lucide-react";
import { Capacitor } from "@capacitor/core";
import { Filesystem, Directory } from "@capacitor/filesystem";
import { Share } from "@capacitor/share";
import html2canvas from "html2canvas";
import * as QRCode from "qrcode";
import { useBackButton } from "../hooks/useBackButton";
import { useAppStore } from "../store/useAppStore";
import { printDocument, showPrintErrorDialog } from "../services/printService";
import {
  BARCODE_WORD_GAP_EM,
  formatBarcodeTextHtml,
  generateLinearBarcodeDataUrl,
  getBarcodeDynamicCss,
  getPrintFontsLink,
  resolveFontFamily,
  resolveFontWeight,
  resolveLinearBarcodePayload,
  splitBarcodeWordsIntoRuns,
  wrapBarcodeWordSpacingInDocument,
} from "../services/printStylesHelper";
import {
  getWindowPrintConfig,
  resolveLabelDimensions,
} from "../services/printPaperSizeService";
import {
  applyDigitShapingToDocument,
  applyDigitShapingToHtml,
  getActiveDigitStyle,
  shapeDigitsText,
} from "../services/digitShapingService";
import { formatDigits } from "../types";
import { playClick, playSuccess } from "../services/audioService";
import { hapticImpact, hapticImpactLight } from "../services/hapticsService";
import { generatePrintBlackLogoDataUrl } from "../services/logoMaskService";
import PrintPreviewModal from "./PrintPreviewModal";
import { Logo } from "./Logo";

interface CustomBarcodeModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const DEFAULT_FALLBACK_QR_LINK = "https://maps.app.goo.gl/9yCx9W8xrk3FXAXX7";

const safeEscapeHtml = (txt: string): string => {
  if (!txt) return "";
  return txt
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
};

const renderSpacedPreviewText = (
  rawText: string,
  digitStyle: "western" | "eastern" = "western"
): React.ReactNode => {
  const lines = String(rawText || "").replace(/\r\n/g, "\n").split("\n");
  return lines.map((line, lineIdx) => {
    const runs = splitBarcodeWordsIntoRuns(line);
    const hasTrailingSpace = /[ \t\u00A0]$/.test(line);
    return (
      <React.Fragment key={`line-${lineIdx}`}>
        {lineIdx > 0 && <br />}
        {runs.map((run, rIdx) => {
          const isLastRun = rIdx === runs.length - 1;
          const rtlMarginStyle: React.CSSProperties =
            isLastRun && !hasTrailingSpace
              ? { marginLeft: 0, marginRight: 0 }
              : { marginLeft: BARCODE_WORD_GAP_EM, marginRight: 0 };

          if (run.isLtr && run.words.length > 1) {
            return (
              <React.Fragment key={`run-${rIdx}`}>
                <span
                  dir="ltr"
                  className="inline-block align-baseline max-w-full"
                  style={{ unicodeBidi: "isolate", ...rtlMarginStyle }}
                >
                  {run.words.map((w, wIdx) => {
                    const isLastWord = wIdx === run.words.length - 1;
                    const longClass =
                      w.length > 18
                        ? "inline whitespace-normal break-words"
                        : "inline-block whitespace-nowrap";
                    return (
                      <React.Fragment key={`w-${wIdx}`}>
                        <span
                          className={`${longClass} align-baseline max-w-full`}
                          style={{
                            marginLeft: 0,
                            marginRight: isLastWord ? 0 : BARCODE_WORD_GAP_EM,
                          }}
                        >
                          {shapeDigitsText(w, digitStyle)}
                        </span>
                        {!isLastWord && " "}
                      </React.Fragment>
                    );
                  })}
                </span>
                {(!isLastRun || hasTrailingSpace) && " "}
              </React.Fragment>
            );
          }

          const word = run.words[0];
          const longClass =
            word.length > 18
              ? "inline whitespace-normal break-words"
              : "inline-block whitespace-nowrap";
          return (
            <React.Fragment key={`run-${rIdx}`}>
              <span
                dir={run.isLtr ? "ltr" : undefined}
                className={`${longClass} align-baseline max-w-full`}
                style={rtlMarginStyle}
              >
                {shapeDigitsText(word, digitStyle)}
              </span>
              {(!isLastRun || hasTrailingSpace) && " "}
            </React.Fragment>
          );
        })}
      </React.Fragment>
    );
  });
};

const CustomBarcodeModal: React.FC<CustomBarcodeModalProps> = ({
  isOpen,
  onClose,
}) => {
  const settings = useAppStore((state) => state.settings);
  const showDialog = useAppStore((state) => state.showDialog);

  const [name, setName] = useState("");
  const [amount, setAmount] = useState("");
  const [notes, setNotes] = useState("");
  const [barcodeType, setBarcodeType] = useState<"qr" | "linear">("qr");

  const [qrCodeUrl, setQrCodeUrl] = useState<string>("");
  const [linearBarcodeUrl, setLinearBarcodeUrl] = useState<string>("");
  const [blackLogoUrl, setBlackLogoUrl] = useState<string>("");
  const [isExportingPng, setIsExportingPng] = useState(false);
  const [isPrintingDirect, setIsPrintingDirect] = useState(false);

  const [isPreviewOpen, setIsPreviewOpen] = useState(false);
  const [previewContent, setPreviewContent] = useState("");
  const [previewTitle, setPreviewTitle] = useState("");

  const previewStageRef = useRef<HTMLDivElement | null>(null);

  // Centralized settings synced from Printing Tab
  const showLogo =
    settings?.customBarcodeShowLogo !== false && settings?.barcodeShowLogo !== false;
  const showAmount =
    settings?.customBarcodeShowAmount !== false && settings?.barcodeShowAmount !== false;
  const showNotes =
    settings?.customBarcodeShowNotes !== false && settings?.barcodeShowNotes !== false;

  const linearWidthScale = useMemo(() => {
    const raw = Number(settings?.barcodeElementWidthScale ?? 1.0);
    if (Number.isNaN(raw)) return 1.0;
    return Math.min(1.5, Math.max(0.7, Number(raw.toFixed(1))));
  }, [settings?.barcodeElementWidthScale]);

  const linearHeightPx = useMemo(() => {
    const mm = Number(settings?.barcodeElementHeightMm ?? 10);
    if (Number.isNaN(mm)) return 72;
    return Math.min(120, Math.max(58, Math.round(mm * 7.2)));
  }, [settings?.barcodeElementHeightMm]);

  const defaultPaper =
    settings?.defaultBarcodePaperSize ||
    settings?.customBarcodePaperSize ||
    "50x30";

  const winConfig = useMemo(() => {
    return getWindowPrintConfig("custom_barcode", "barcode", defaultPaper as any);
  }, [defaultPaper, isOpen]);

  const paperFormat = useMemo(() => {
    try {
      return (
        settings?.defaultBarcodePaperSize ||
        localStorage.getItem("andrew_default_paper_barcode") ||
        winConfig.paperSize ||
        "50x30"
      );
    } catch {
      return winConfig.paperSize || "50x30";
    }
  }, [settings?.defaultBarcodePaperSize, winConfig.paperSize]);

  const labelDims = useMemo(() => {
    return resolveLabelDimensions(
      paperFormat,
      String(settings?.barcodeRollWidth || winConfig.customW || "50"),
      String(settings?.barcodeRollHeight || winConfig.customH || "30"),
      settings,
      winConfig.marginTopMm,
      winConfig.marginBottomMm
    );
  }, [
    paperFormat,
    settings,
    winConfig.customW,
    winConfig.customH,
    winConfig.marginTopMm,
    winConfig.marginBottomMm,
  ]);

  const configuredQrLink =
    settings?.customBarcodeQrLink?.trim() ||
    settings?.receiptQrLink?.trim() ||
    DEFAULT_FALLBACK_QR_LINK;

  const effectiveQrValue = configuredQrLink;
  const effectiveLinearValue = resolveLinearBarcodePayload(
    {
      ...settings,
      customBarcodeQrLink: configuredQrLink,
    },
    name
  );

  // Sync defaults cleanly every time modal opens
  useEffect(() => {
    if (!isOpen) return;
    setName(settings?.customBarcodeDefaultName || "");
    setAmount(settings?.customBarcodeDefaultAmount || "");
    setNotes(settings?.customBarcodeDefaultNotes || "");
    setBarcodeType(
      settings?.customBarcodeDefaultType === "linear" ? "linear" : "qr"
    );
  }, [
    isOpen,
    settings?.customBarcodeDefaultName,
    settings?.customBarcodeDefaultAmount,
    settings?.customBarcodeDefaultNotes,
    settings?.customBarcodeDefaultType,
  ]);

  // Process high-contrast black logo for thermal printing
  useEffect(() => {
    let active = true;
    const rawLogo = settings?.logo || "./logo.png";
    generatePrintBlackLogoDataUrl(rawLogo, 512)
      .then((processed) => {
        if (active) setBlackLogoUrl(processed);
      })
      .catch(() => {
        if (active) setBlackLogoUrl("");
      });
    return () => {
      active = false;
    };
  }, [settings?.logo]);

  // Generate QR + CODE128 images whenever inputs/settings change
  useEffect(() => {
    if (!isOpen) return;
    let active = true;

    const generateCodes = async () => {
      try {
        const toDataURL = QRCode.toDataURL || (QRCode as any).default?.toDataURL;
        if (toDataURL) {
          const qrUrl = await toDataURL(effectiveQrValue, {
            width: 240,
            margin: 1,
            errorCorrectionLevel: "M",
            color: { dark: "#000000", light: "#ffffff" },
          });
          if (active) setQrCodeUrl(qrUrl);
        }
      } catch (err) {
        console.warn("QR code generation error:", err);
      }

      try {
        const linearUrl = generateLinearBarcodeDataUrl(effectiveLinearValue, {
          barWidth: 2,
          height: linearHeightPx,
          margin: 10,
          displayValue: false,
        });
        if (active && linearUrl) setLinearBarcodeUrl(linearUrl);
      } catch (err) {
        console.warn("Linear barcode generation error:", err);
      }
    };

    generateCodes();
    return () => {
      active = false;
    };
  }, [isOpen, effectiveQrValue, effectiveLinearValue, linearHeightPx]);

  const buildBarcodeHtml = useCallback(
    async (type: "qr" | "linear") => {
      if (!name.trim()) return "";

      const logoSrc = settings?.logo || "./logo.png";
      const effectiveLogo =
        blackLogoUrl || (await generatePrintBlackLogoDataUrl(logoSrc, 512).catch(() => ""));

      const effectiveSettings = {
        ...settings,
        barcodeElementWidthScale: linearWidthScale,
      };

      const commonStyle = getBarcodeDynamicCss(effectiveSettings, paperFormat, {
        customW: String(settings?.barcodeRollWidth || winConfig.customW || 50),
        customH: String(settings?.barcodeRollHeight || winConfig.customH || 30),
        isMultiLabel: false,
      });
      const fontsLink = getPrintFontsLink();

      const activeDigitStyle = getActiveDigitStyle(settings?.numberFormatStyle);
      const parsedAmount = parseFloat(amount);
      const formattedAmount =
        showAmount && amount.trim() !== "" && !Number.isNaN(parsedAmount)
          ? `${formatDigits(parsedAmount.toLocaleString("en-US"), activeDigitStyle)} ج.م`
          : "";
      const notesMarkup =
        showNotes && notes.trim() ? `<div class="notes-value">${formatBarcodeTextHtml(notes.trim())}</div>` : "";
      const logoMarkup =
        showLogo && effectiveLogo
          ? `<div class="logo-wrap"><img src="${effectiveLogo}" class="app-logo-footer" style="width:24px;height:24px;object-fit:contain;background:transparent !important;opacity:1 !important;" alt="Logo" /></div>`
          : "";

      let singleCardHtml = "";

      if (type === "qr") {
        let qrImg = qrCodeUrl;
        if (!qrImg) {
          const toDataURL = QRCode.toDataURL || (QRCode as any).default?.toDataURL;
          if (toDataURL) {
            try {
              qrImg = await toDataURL(effectiveQrValue, {
                width: 280,
                margin: 0,
                errorCorrectionLevel: "M",
                color: { dark: "#000000", light: "#ffffff" },
              });
            } catch {}
          }
        }

        singleCardHtml = `
          <div class="label-card qr-layout custom-barcode-normal-card">
            <div class="data-side qr-info">
              <div class="field-value">${formatBarcodeTextHtml(name.trim())}</div>
              ${formattedAmount ? `<div class="amount-value">${formattedAmount}</div>` : ""}
              ${notesMarkup}
              ${logoMarkup}
            </div>
            <div class="barcode-side qr-img-box">
              <img src="${qrImg}" class="qr-img" alt="QR" />
            </div>
          </div>
        `;
      } else {
        let linearImgUrl = linearBarcodeUrl;
        if (!linearImgUrl) {
          linearImgUrl = generateLinearBarcodeDataUrl(effectiveLinearValue, {
            barWidth: 2,
            height: linearHeightPx,
            margin: 10,
            displayValue: false,
          });
        }

        const displayCodeText =
          effectiveLinearValue.length <= 28
            ? effectiveLinearValue
            : `${effectiveLinearValue.slice(0, 26)}…`;

        singleCardHtml = `
          <div class="label-card custom-linear-layout">
            <div class="custom-linear-top">
              <div class="custom-linear-info-right">
                <div class="field-value">${formatBarcodeTextHtml(name.trim())}</div>
                ${formattedAmount ? `<div class="amount-value">${formattedAmount}</div>` : ""}
              </div>
              ${
                showLogo && effectiveLogo
                  ? `<div class="custom-linear-logo-left"><img src="${effectiveLogo}" style="width:24px;height:24px;object-fit:contain;background:transparent !important;opacity:1 !important;" alt="Logo" /></div>`
                  : ""
              }
            </div>
            <div class="custom-linear-barcode-mid">
              <img src="${linearImgUrl}" class="linear-barcode-img" alt="Barcode" />
            </div>
            <div class="code-text" dir="ltr">${safeEscapeHtml(displayCodeText)}</div>
            ${notesMarkup ? `<div class="custom-linear-notes-bottom">${notesMarkup}</div>` : ""}
          </div>
        `;
      }

      const sheetGridStyle = labelDims.isSheet
        ? `.sheet-labels-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(46mm,1fr));gap:3mm;width:100%;padding:4mm;box-sizing:border-box;}.sheet-labels-grid .label-card{border:1px dashed #cbd5e1 !important;page-break-inside:avoid;}`
        : "";
      const bodyMarkup = labelDims.isSheet
        ? `<div class="sheet-labels-grid">${singleCardHtml}</div>`
        : singleCardHtml;

      const rawDocHtml = `<!DOCTYPE html>
        <html lang="ar" dir="rtl">
        <head>
          <meta charset="UTF-8">
          <title>ملصق باركود - ${safeEscapeHtml(name)}</title>
          ${fontsLink}
          <style>${commonStyle}${sheetGridStyle}</style>
        </head>
        <body>
          ${bodyMarkup}
        </body>
        </html>`;
      return applyDigitShapingToHtml(
        rawDocHtml,
        getActiveDigitStyle(settings?.numberFormatStyle)
      );
    },
    [
      name,
      amount,
      notes,
      settings,
      blackLogoUrl,
      linearWidthScale,
      linearHeightPx,
      paperFormat,
      winConfig.customW,
      winConfig.customH,
      showAmount,
      showNotes,
      showLogo,
      qrCodeUrl,
      linearBarcodeUrl,
      effectiveQrValue,
      effectiveLinearValue,
      labelDims.isSheet,
    ]
  );

  // Refresh HTML preview automatically when switching barcodeType inside PrintPreviewModal
  useEffect(() => {
    if (!isPreviewOpen || !name.trim()) return;
    let active = true;
    buildBarcodeHtml(barcodeType).then((html) => {
      if (active && html) setPreviewContent(html);
    });
    return () => {
      active = false;
    };
  }, [barcodeType, isPreviewOpen, name, buildBarcodeHtml]);

  const handleClearFields = useCallback(() => {
    playClick();
    hapticImpactLight();
    setName("");
    setAmount("");
    setNotes("");
  }, []);

  const handleExportPng = useCallback(async () => {
    if (!previewStageRef.current) return;
    playClick();
    hapticImpactLight();
    setIsExportingPng(true);
    try {
      if (document.fonts?.ready) {
        await Promise.race([
          document.fonts.ready.catch(() => {}),
          new Promise((r) => setTimeout(r, 800)),
        ]);
      }
      const canvas = await html2canvas(previewStageRef.current, {
        scale: 3,
        backgroundColor: "#ffffff",
        useCORS: true,
        logging: false,
        onclone: (clonedDoc) => {
          wrapBarcodeWordSpacingInDocument(clonedDoc);
          applyDigitShapingToDocument(
            clonedDoc,
            getActiveDigitStyle(settings?.numberFormatStyle)
          );
        },
      });
      const dataUrl = canvas.toDataURL("image/png");
      const safeFileBase = (name.trim() || "barcode-label")
        .replace(/[^\w\u0600-\u06FF-]+/g, "_")
        .slice(0, 32);
      const fileName = `${safeFileBase}_${Date.now()}.png`;

      if (Capacitor.isNativePlatform()) {
        const base64Data = dataUrl.split(",")[1];
        const saved = await Filesystem.writeFile({
          path: fileName,
          data: base64Data,
          directory: Directory.Cache,
        });
        await Share.share({
          title: "مشاركة ملصق الباركود",
          url: saved.uri,
        });
      } else {
        const a = document.createElement("a");
        a.href = dataUrl;
        a.download = fileName;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
      }
      playSuccess();
    } catch (err) {
      showPrintErrorDialog(err, "تعذر حفظ صورة ملصق الباركود.");
    } finally {
      setIsExportingPng(false);
    }
  }, [name]);

  const handleDirectPrint = useCallback(async () => {
    if (!name.trim()) {
      showDialog({
        title: "تنبيه",
        message: "يرجى إدخال الاسم أو البيان قبل الطباعة.",
        variant: "info",
      });
      return;
    }

    playClick();
    hapticImpact();
    setIsPrintingDirect(true);
    try {
      const html = await buildBarcodeHtml(barcodeType);
      if (!html) return;
      const separateLabels =
        settings?.barcodeSeparateLabels !== undefined
          ? settings.barcodeSeparateLabels !== false
          : localStorage.getItem("andrew_barcode_separate_labels") !== "false";

      await printDocument({
        title: `ملصق باركود - ${name.trim()}`,
        content: html,
        paperSize: paperFormat,
        width: `${labelDims.widthMm}mm`,
        height: `${labelDims.heightMm}mm`,
        printerName: settings?.selectedPrinter,
        windowContext: "custom_barcode",
        feedMarginTopMm: winConfig.marginTopMm,
        feedMarginBottomMm: winConfig.marginBottomMm,
        autoCut: winConfig.autoCut,
        silent: Boolean(settings?.selectedPrinter),
        bypassSystemDialog: true,
        separateLabels,
      });
      playSuccess();
    } catch (err) {
      showPrintErrorDialog(err, "تعذر إرسال ملصق الباركود للطابعة.");
    } finally {
      setIsPrintingDirect(false);
    }
  }, [
    name,
    barcodeType,
    buildBarcodeHtml,
    paperFormat,
    labelDims.widthMm,
    labelDims.heightMm,
    settings?.selectedPrinter,
    winConfig.marginTopMm,
    winConfig.marginBottomMm,
    winConfig.autoCut,
    showDialog,
  ]);

  const handleOpenPreview = useCallback(async () => {
    if (!name.trim()) {
      showDialog({
        title: "تنبيه",
        message: "يرجى إدخال الاسم أو البيان للمعاينة والطباعة.",
        variant: "info",
      });
      return;
    }

    playClick();
    hapticImpact();
    const html = await buildBarcodeHtml(barcodeType);
    if (!html) return;
    setPreviewContent(html);
    setPreviewTitle(`ملصق باركود - ${name.trim()}`);
    setIsPreviewOpen(true);
  }, [name, barcodeType, buildBarcodeHtml, showDialog]);

  const handleSubmit = useCallback(
    async (e: React.FormEvent) => {
      e.preventDefault();
      if (settings?.skipPreviewForBarcodeAndThermal) {
        await handleDirectPrint();
      } else {
        await handleOpenPreview();
      }
    },
    [settings?.skipPreviewForBarcodeAndThermal, handleDirectPrint, handleOpenPreview]
  );

  // Back button hook MUST remain unconditional above early return
  useBackButton(onClose, isOpen);

  if (!isOpen) return null;

  const fontFamily = resolveFontFamily(settings?.barcodeFontFamily);
  const fontWeight = resolveFontWeight(settings?.barcodeFontWeight);
  const notesFontWeight = fontWeight <= 500 ? 500 : fontWeight >= 900 ? 800 : 600;
  const amountFontWeight = Math.max(700, fontWeight);
  const previewNameFontSize =
    settings?.barcodeFontSize === "small"
      ? "11px"
      : settings?.barcodeFontSize === "large"
      ? "14px"
      : settings?.barcodeFontSize === "xlarge"
      ? "16px"
      : "12.5px";
  const previewAmountFontSize =
    settings?.barcodeFontSize === "small"
      ? "10.5px"
      : settings?.barcodeFontSize === "large"
      ? "13px"
      : settings?.barcodeFontSize === "xlarge"
      ? "14.5px"
      : "12px";
  const previewNotesFontSize =
    settings?.barcodeFontSize === "small"
      ? "9.5px"
      : settings?.barcodeFontSize === "large"
      ? "11.5px"
      : settings?.barcodeFontSize === "xlarge"
      ? "12.5px"
      : "10.5px";
  const previewBorderCss =
    settings?.barcodeBorderThickness === "thin"
      ? "1px solid #000000"
      : settings?.barcodeBorderThickness === "medium"
      ? "2px solid #000000"
      : settings?.barcodeBorderThickness === "thick"
      ? "3px solid #000000"
      : settings?.barcodeBorderThickness === "dashed"
      ? "1px dashed #000000"
      : "1px solid #cbd5e1";
  const previewQrContrast =
    settings?.barcodeGraphicsContrast === "ultra_sharp"
      ? "contrast(140%)"
      : settings?.barcodeGraphicsContrast === "high_black"
      ? "contrast(115%)"
      : "none";
  const previewLinearContrast =
    settings?.barcodeGraphicsContrast === "ultra_sharp"
      ? "contrast(160%)"
      : settings?.barcodeGraphicsContrast === "high_black"
      ? "contrast(125%)"
      : "none";
  const previewPadX = `${Math.max(4, Math.min(20, Math.round(labelDims.padXmm * 3.78)))}px`;
  const previewPadTop = `${Math.max(4, Math.min(20, Math.round(labelDims.padTopMm * 3.78)))}px`;
  const previewPadBottom = `${Math.max(4, Math.min(20, Math.round(labelDims.padBottomMm * 3.78)))}px`;
  const parsedPreviewAmount = parseFloat(amount);
  const hasPreviewAmount =
    showAmount && amount.trim() !== "" && !Number.isNaN(parsedPreviewAmount);
  const hasAnyFormValue = Boolean(
    name.trim() || amount.trim() || notes.trim()
  );

  return (
    <>
      <div
        className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-[80] p-3 sm:p-5 animate-fade-in"
        onClick={(e) => {
          if (e.target === e.currentTarget) onClose();
        }}
      >
        <div className="bg-white dark:bg-slate-900 w-full max-w-xl rounded-2xl sm:rounded-3xl shadow-2xl overflow-hidden flex flex-col border border-slate-200 dark:border-slate-800 max-h-[92vh]">
          {/* Modal Header */}
          <div className="bg-slate-900 px-4 py-3.5 sm:px-5 sm:py-4 flex items-center justify-between text-white shrink-0 border-b border-slate-800">
            <div className="flex items-center gap-3 min-w-0">
              <div className="p-2 bg-amber-500/15 text-amber-400 rounded-xl border border-amber-500/25 shrink-0">
                <QrCode size={22} />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <h2 className="font-black text-base sm:text-lg truncate">
                    طباعة باركود مخصص
                  </h2>
                  <span className="text-[11px] font-bold text-amber-300 bg-slate-800 px-2 py-0.5 rounded-md border border-slate-700 tabular-nums shrink-0">
                    {paperFormat}
                  </span>
                </div>
                <p className="text-[11px] text-slate-400 truncate">
                  ملصق جاهز وفق إعدادات تبويبة الطباعة
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="إغلاق"
              className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-slate-300 hover:text-white hover:bg-white/10 transition cursor-pointer shrink-0"
            >
              <X size={22} />
            </button>
          </div>

          {/* Scrollable Body */}
          <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4 bg-slate-50 dark:bg-slate-950">
            {/* Barcode Type Switcher + PNG Export */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex bg-slate-200/80 dark:bg-slate-800 p-1 rounded-xl border border-slate-200 dark:border-slate-700">
                <button
                  type="button"
                  onClick={() => {
                    playClick();
                    hapticImpactLight();
                    setBarcodeType("qr");
                  }}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition cursor-pointer ${
                    barcodeType === "qr"
                      ? "bg-white dark:bg-slate-700 text-amber-600 dark:text-amber-400 shadow-xs font-black"
                      : "text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
                  }`}
                >
                  <QrCode size={14} />
                  <span>رمز QR</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    playClick();
                    hapticImpactLight();
                    setBarcodeType("linear");
                  }}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition cursor-pointer ${
                    barcodeType === "linear"
                      ? "bg-white dark:bg-slate-700 text-amber-600 dark:text-amber-400 shadow-xs font-black"
                      : "text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
                  }`}
                >
                  <Barcode size={14} />
                  <span>خطي CODE128</span>
                </button>
              </div>

              <button
                type="button"
                onClick={handleExportPng}
                disabled={isExportingPng}
                className="px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-amber-400 text-xs font-bold flex items-center gap-1.5 transition active:scale-95 disabled:opacity-50 cursor-pointer"
                title="حفظ صورة الملصق بصيغة PNG"
              >
                <Download size={14} className="text-amber-500" />
                <span>{isExportingPng ? "جاري التصدير..." : "حفظ PNG"}</span>
              </button>
            </div>

            {/* Proportional Live Preview Stage */}
            <div className="bg-slate-200/60 dark:bg-slate-900/80 border border-slate-200 dark:border-slate-800 rounded-2xl p-3 sm:p-4 flex flex-col items-center gap-2">
              <div
                ref={previewStageRef}
                className="w-full max-w-[340px] bg-white text-slate-950 rounded-xl shadow-sm transition-all select-none overflow-hidden"
                style={{
                  fontFamily,
                  fontWeight,
                  border: previewBorderCss,
                  paddingTop: previewPadTop,
                  paddingBottom: previewPadBottom,
                  paddingLeft: previewPadX,
                  paddingRight: previewPadX,
                }}
              >
                {barcodeType === "qr" ? (
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex-1 min-w-0 text-right space-y-1">
                      <div
                        className="text-slate-950 break-words leading-snug whitespace-normal"
                        style={{
                          fontSize: previewNameFontSize,
                          fontWeight,
                        }}
                      >
                        {name.trim() ? (
                          renderSpacedPreviewText(
                            name,
                            getActiveDigitStyle(settings?.numberFormatStyle)
                          )
                        ) : (
                          <span className="text-slate-300 font-semibold">
                            اكتب اسم الصنف أو البيان
                          </span>
                        )}
                      </div>
                      {hasPreviewAmount && (
                        <div
                          className="text-amber-700 tabular-nums"
                          style={{
                            fontSize: previewAmountFontSize,
                            fontWeight: amountFontWeight,
                          }}
                        >
                          {formatDigits(
                            parsedPreviewAmount.toLocaleString("en-US"),
                            getActiveDigitStyle(settings?.numberFormatStyle)
                          )}{" "}
                          ج.م
                        </div>
                      )}
                      {showNotes && notes.trim() && (
                        <div
                          className="text-slate-600 break-words leading-tight whitespace-normal"
                          style={{
                            fontSize: previewNotesFontSize,
                            fontWeight: notesFontWeight,
                          }}
                        >
                          {renderSpacedPreviewText(
                            notes,
                            getActiveDigitStyle(settings?.numberFormatStyle)
                          )}
                        </div>
                      )}
                      {showLogo && (
                        <div className="pt-2 flex justify-start">
                          <Logo
                            src={settings?.logo}
                            variant="print"
                            className="w-8 h-8 object-contain"
                          />
                        </div>
                      )}
                    </div>

                    <div className="shrink-0 flex items-center justify-center bg-white p-1 rounded-lg border border-slate-100">
                      {qrCodeUrl ? (
                        <img
                          src={qrCodeUrl}
                          alt="QR Preview"
                          className="w-24 h-24 sm:w-28 sm:h-28 object-contain"
                          style={{ filter: previewQrContrast }}
                          referrerPolicy="no-referrer"
                        />
                      ) : (
                        <div className="w-24 h-24 sm:w-28 sm:h-28 bg-slate-100 rounded flex items-center justify-center">
                          <QrCode size={32} className="text-slate-400 animate-pulse" />
                        </div>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-col gap-1.5 text-right">
                    <div className="flex items-start justify-between gap-2 border-b border-slate-100 pb-1.5">
                      <div className="flex-1 min-w-0">
                        <div
                          className="text-slate-950 break-words leading-snug whitespace-normal"
                          style={{
                            fontSize: previewNameFontSize,
                            fontWeight,
                          }}
                        >
                          {name.trim() ? (
                            renderSpacedPreviewText(
                              name,
                              getActiveDigitStyle(settings?.numberFormatStyle)
                            )
                          ) : (
                            <span className="text-slate-300 font-semibold">
                              اكتب اسم الصنف أو البيان
                            </span>
                          )}
                        </div>
                        {hasPreviewAmount && (
                          <div
                            className="text-amber-700 mt-0.5 tabular-nums"
                            style={{
                              fontSize: previewAmountFontSize,
                              fontWeight: amountFontWeight,
                            }}
                          >
                            {formatDigits(
                              parsedPreviewAmount.toLocaleString("en-US"),
                              getActiveDigitStyle(settings?.numberFormatStyle)
                            )}{" "}
                            ج.م
                          </div>
                        )}
                      </div>
                      {showLogo && (
                        <Logo
                          src={settings?.logo}
                          variant="print"
                          className="w-8 h-8 object-contain shrink-0"
                        />
                      )}
                    </div>

                    <div className="w-full flex flex-col items-center justify-center py-0.5 bg-white">
                      {linearBarcodeUrl ? (
                        <>
                          <img
                            src={linearBarcodeUrl}
                            alt="Barcode Preview"
                            className="w-full h-14 sm:h-16 max-w-full object-contain"
                            style={{
                              imageRendering: "pixelated",
                              filter: previewLinearContrast,
                            }}
                            referrerPolicy="no-referrer"
                          />
                          <div
                            dir="ltr"
                            data-no-digit-shape="true"
                            className="text-[10px] font-mono font-bold text-slate-900 mt-0.5 truncate max-w-full"
                          >
                            {effectiveLinearValue}
                          </div>
                        </>
                      ) : (
                        <div className="h-14 w-full bg-slate-100 rounded flex items-center justify-center">
                          <Barcode size={24} className="text-slate-400 animate-pulse" />
                        </div>
                      )}
                    </div>

                    {showNotes && notes.trim() && (
                      <div
                        className="text-slate-600 break-words leading-tight whitespace-normal border-t border-slate-100 pt-1"
                        style={{
                          fontSize: previewNotesFontSize,
                          fontWeight: notesFontWeight,
                        }}
                      >
                        {renderSpacedPreviewText(
                          notes,
                          getActiveDigitStyle(settings?.numberFormatStyle)
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-[11px] font-bold text-slate-500 dark:text-slate-400 tabular-nums">
                <span>
                  المقاس: {labelDims.widthMm}×{labelDims.heightMm} مم
                </span>
                {(!showAmount || !showNotes || !showLogo) && (
                  <>
                    <span>·</span>
                    <span className="text-amber-600 dark:text-amber-400">
                      مخفي من الإعدادات:{" "}
                      {[
                        !showLogo ? "الشعار" : "",
                        !showAmount ? "المبلغ" : "",
                        !showNotes ? "الملاحظات" : "",
                      ]
                        .filter(Boolean)
                        .join("، ")}
                    </span>
                  </>
                )}
              </div>
            </div>

            {/* Simplified Label Entry Form */}
            <form onSubmit={handleSubmit} className="space-y-3.5">
              {/* Name Input */}
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                    الاسم / البيان <span className="text-rose-500">*</span>
                  </label>
                  {hasAnyFormValue && (
                    <button
                      type="button"
                      onClick={handleClearFields}
                      className="text-[11px] font-bold text-slate-500 hover:text-rose-600 dark:text-slate-400 dark:hover:text-rose-400 flex items-center gap-1 transition cursor-pointer"
                    >
                      <Eraser size={12} />
                      <span>تفريغ الحقول</span>
                    </button>
                  )}
                </div>
                <div className="relative">
                  <span className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none">
                    <User size={17} />
                  </span>
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="أدخل اسم الصنف أو البيان المطلوب..."
                    className="w-full p-3 pr-10 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 outline-none focus:ring-2 focus:ring-amber-500 text-sm text-slate-900 dark:text-white font-bold transition"
                  />
                </div>
              </div>

              {/* Amount Input */}
              <div>
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300 mb-1 block">
                  السعر / المبلغ (اختياري)
                </label>
                <div className="relative">
                  <span className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none">
                    <DollarSign size={17} />
                  </span>
                  <input
                    type="number"
                    step="any"
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    placeholder="0.00"
                    className="w-full p-3 pr-10 pl-11 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 outline-none focus:ring-2 focus:ring-amber-500 text-sm text-slate-900 dark:text-white font-black tabular-nums transition"
                  />
                  <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-400 pointer-events-none">
                    ج.م
                  </span>
                </div>
              </div>

              {/* Notes Input */}
              <div>
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300 mb-1 block">
                  ملاحظات إضافية (اختياري)
                </label>
                <div className="relative">
                  <span className="absolute right-3 top-3 text-slate-400 pointer-events-none">
                    <FileText size={17} />
                  </span>
                  <textarea
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="اكتب أي تفاصيل أو مقاس أو وصف إضافي..."
                    rows={2}
                    className="w-full p-3 pr-10 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 outline-none focus:ring-2 focus:ring-amber-500 text-sm text-slate-900 dark:text-white font-bold transition resize-none"
                  />
                </div>
              </div>

              {/* Action Buttons */}
              {settings?.skipPreviewForBarcodeAndThermal ? (
                <div className="pt-2">
                  <button
                    type="submit"
                    disabled={isPrintingDirect}
                    className="w-full py-3.5 px-4 bg-amber-500 hover:bg-amber-600 disabled:opacity-60 active:scale-[0.98] text-white rounded-2xl font-black text-sm transition flex items-center justify-center gap-2 shadow-md shadow-amber-500/20 cursor-pointer min-h-[48px]"
                  >
                    <Printer size={18} />
                    <span>{isPrintingDirect ? "جاري الطباعة..." : "طباعة مباشرة"}</span>
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-2.5 pt-2">
                  <button
                    type="submit"
                    className="py-3.5 px-4 bg-amber-500 hover:bg-amber-600 active:scale-[0.98] text-white rounded-2xl font-black text-sm transition flex items-center justify-center gap-2 shadow-md shadow-amber-500/20 cursor-pointer min-h-[48px]"
                  >
                    <Eye size={18} />
                    <span>معاينة</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleDirectPrint}
                    disabled={isPrintingDirect}
                    className="py-3.5 px-4 bg-white dark:bg-slate-900 hover:bg-amber-50 dark:hover:bg-slate-800 text-amber-700 dark:text-amber-400 border border-amber-300 dark:border-amber-800 disabled:opacity-60 active:scale-[0.98] rounded-2xl font-bold text-sm transition flex items-center justify-center gap-2 cursor-pointer min-h-[48px]"
                  >
                    <Printer size={18} />
                    <span>{isPrintingDirect ? "جاري الطباعة..." : "طباعة"}</span>
                  </button>
                </div>
              )}
            </form>
          </div>
        </div>
      </div>

      {/* Print Preview Modal Integration */}
      <PrintPreviewModal
        isOpen={isPreviewOpen}
        onClose={() => setIsPreviewOpen(false)}
        htmlContent={previewContent}
        title={previewTitle}
        category="barcode"
        windowContext="custom_barcode"
        defaultFormat={paperFormat as any}
        customActions={
          <button
            type="button"
            onClick={() => {
              playClick();
              setBarcodeType((prev) => (prev === "qr" ? "linear" : "qr"));
            }}
            className="p-2 text-amber-400 hover:bg-slate-700 hover:text-white rounded-lg transition border border-transparent hover:border-slate-600 flex items-center gap-1.5 cursor-pointer"
            title={
              barcodeType === "qr"
                ? "تحويل لباركود خطي"
                : "تحويل لرمز QR"
            }
          >
            {barcodeType === "qr" ? <Barcode size={18} /> : <QrCode size={18} />}
          </button>
        }
        onConfirmPrint={() => {
          setIsPreviewOpen(false);
          playSuccess();
        }}
      />
    </>
  );
};

export default CustomBarcodeModal;
