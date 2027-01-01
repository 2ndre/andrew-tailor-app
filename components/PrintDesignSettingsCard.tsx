import React, { useState, useEffect, useMemo } from "react";
import QRCode from "qrcode";
import {
  Type,
  Maximize2,
  Sliders,
  Layers,
  Image as ImageIcon,
  CheckCircle2,
  Sparkles,
  QrCode,
  FileText,
  Palette,
  Scissors,
  SlidersHorizontal,
  Scan,
  Keyboard,
  Cpu,
  Ruler,
  Tag,
  Receipt,
  Usb,
  Unplug,
  Barcode,
  RotateCcw,
  Link as LinkIcon,
  Eraser,
  Bluetooth,
  Camera,
} from "lucide-react";
import { AppSettings } from "../types";
import { playClick } from "../services/audioService";
import {
  hapticImpactLight,
  hapticSelectionChanged,
} from "../services/hapticsService";
import { useHorizontalSwipe } from "../hooks/useHorizontalSwipe";
import {
  BARCODE_WORD_GAP_EM,
  resolveFontFamily,
  resolveFontWeight,
  generateLinearBarcodeDataUrl,
  resolveLinearBarcodePayload,
  splitBarcodeWordsIntoRuns,
} from "../services/printStylesHelper";
import {
  getActiveDigitStyle,
  shapeDigitsText,
} from "../services/digitShapingService";
import { savePaperSize, saveWindowPrintConfig } from "../services/printPaperSizeService";
import { Logo } from "./Logo";
import { useBarcodeScanner } from "../hooks/useBarcodeScanner";
import {
  connectDirectSerialScanner,
  connectDirectHidScanner,
  connectDirectBleScanner,
  disconnectHardwareScanners,
  getHardwareScannerStatus,
  HardwareScannerStatus,
  isBleScannerSupported,
  normalizeScannedBarcode,
} from "../services/barcodeHardwareService";

interface PrintDesignSettingsCardProps {
  formData: AppSettings;
  setFormData: React.Dispatch<React.SetStateAction<AppSettings>>;
  onLiveSettingsChange?: (settings: Partial<AppSettings>) => void;
}

const PRINT_SUBTAB_ORDER: Array<"barcode" | "thermal" | "a4a5" | "scanners"> = [
  "barcode",
  "thermal",
  "a4a5",
  "scanners",
];

const FONT_OPTIONS = [
  { id: "cairo", name: "خط كايرو القياسي (Cairo - الافتراضي الأوضح للعربية)", family: "'Cairo', sans-serif" },
  { id: "tahoma", name: "خط تاهوما القياسي (Tahoma - دقة ممتازة وبدون تداخل)", family: "Tahoma, sans-serif" },
  { id: "tajawal", name: "خط تجوال الحديث (Tajawal)", family: "'Tajawal', sans-serif" },
  { id: "almarai", name: "خط المراعي الواضح (Almarai)", family: "'Almarai', sans-serif" },
  { id: "alexandria", name: "خط الإسكندرية (Alexandria)", family: "'Alexandria', sans-serif" },
  { id: "amiri", name: "خط أميري التقليدي (Amiri)", family: "'Amiri', serif" },
  { id: "arial", name: "خط أريال القياسي (Arial)", family: "Arial, sans-serif" },
  { id: "monospace", name: "Cairo للعربي + خط متساوي للأكواد", family: "'Cairo', 'Courier New', monospace" },
] as const;

interface StepperPreset {
  val: number;
  label: string;
}

interface StepperSliderProps {
  label: string;
  description?: string;
  icon?: React.ReactNode;
  valueLabel: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (nextVal: number) => void;
  presets: StepperPreset[];
  tolerance?: number;
  minHint?: string;
  maxHint?: string;
  decrementTitle?: string;
  incrementTitle?: string;
}

const StepperSlider: React.FC<StepperSliderProps> = ({
  label,
  description,
  icon,
  valueLabel,
  value,
  min,
  max,
  step,
  onChange,
  presets,
  tolerance = 0.05,
  minHint,
  maxHint,
  decrementTitle = "إنقاص",
  incrementTitle = "زيادة",
}) => {
  const clampVal = (v: number) => {
    const clamped = Math.min(max, Math.max(min, v));
    return step < 1 ? Number(clamped.toFixed(2)) : Math.round(clamped);
  };

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label className="text-xs font-black text-slate-800 dark:text-white flex items-center gap-1.5">
          {icon}
          <span>{label}</span>
        </label>
        <span className="text-xs font-black text-amber-700 dark:text-amber-300 bg-amber-100 dark:bg-amber-950/60 px-2.5 py-0.5 rounded-lg border border-amber-300 dark:border-amber-800 tabular-nums">
          {valueLabel}
        </span>
      </div>

      {description && (
        <p className="text-[10.5px] text-slate-500 dark:text-slate-400 font-medium leading-relaxed">
          {description}
        </p>
      )}

      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={() => {
            playClick();
            hapticImpactLight();
            onChange(clampVal(value - step));
          }}
          className="w-8 h-8 rounded-xl bg-amber-100 dark:bg-amber-950 hover:bg-amber-500 hover:text-white text-amber-900 dark:text-amber-100 font-black text-base flex items-center justify-center transition active:scale-95 shrink-0"
          title={decrementTitle}
        >
          -
        </button>

        <input
          type="range"
          min={min}
          max={max}
          step={step}
          value={clampVal(value)}
          onChange={(e) => {
            const parsed = parseFloat(e.target.value);
            if (!Number.isNaN(parsed)) onChange(clampVal(parsed));
          }}
          className="flex-1 accent-amber-500 cursor-pointer h-2 bg-slate-200 dark:bg-slate-700 rounded-lg"
        />

        <button
          type="button"
          onClick={() => {
            playClick();
            hapticImpactLight();
            onChange(clampVal(value + step));
          }}
          className="w-8 h-8 rounded-xl bg-amber-100 dark:bg-amber-950 hover:bg-amber-500 hover:text-white text-amber-900 dark:text-amber-100 font-black text-base flex items-center justify-center transition active:scale-95 shrink-0"
          title={incrementTitle}
        >
          +
        </button>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-400 font-bold">
        {minHint ? <span>{minHint}</span> : null}
        <div className="flex flex-wrap gap-1.5">
          {presets.map((preset) => {
            const active = Math.abs(value - preset.val) <= tolerance;
            return (
              <button
                key={preset.label}
                type="button"
                onClick={() => {
                  playClick();
                  hapticImpactLight();
                  onChange(preset.val);
                }}
                className={`px-2 py-0.5 rounded-md border text-[10px] font-bold transition active:scale-95 tabular-nums ${
                  active
                    ? "bg-amber-500 text-white border-amber-500"
                    : "bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-amber-50"
                }`}
              >
                {preset.label}
              </button>
            );
          })}
        </div>
        {maxHint ? <span>{maxHint}</span> : null}
      </div>
    </div>
  );
};

interface TypographyStyleSectionProps {
  fontFamilyLabel: string;
  fontFamily: string;
  onFontFamilyChange: (val: string) => void;
  fontSizeLabel: string;
  fontSize: string;
  fontSizeOptions: Array<{ id: string; label: string }>;
  onFontSizeChange: (val: string) => void;
  fontWeightLabel: string;
  fontWeight: string;
  fontWeightOptions: Array<{ id: string; label: string; weightClass?: string }>;
  onFontWeightChange: (val: string) => void;
  marginLabel: string;
  marginValue: string;
  marginOptions: Array<{ id: string; label: string }>;
  onMarginChange: (val: string) => void;
}

const TypographyStyleSection: React.FC<TypographyStyleSectionProps> = ({
  fontFamilyLabel,
  fontFamily,
  onFontFamilyChange,
  fontSizeLabel,
  fontSize,
  fontSizeOptions,
  onFontSizeChange,
  fontWeightLabel,
  fontWeight,
  fontWeightOptions,
  onFontWeightChange,
  marginLabel,
  marginValue,
  marginOptions,
  onMarginChange,
}) => (
  <>
    <div>
      <label className="text-xs font-black text-slate-700 dark:text-slate-300 block mb-1.5 flex items-center gap-1.5">
        <Type size={14} className="text-amber-500" />
        <span>{fontFamilyLabel}</span>
      </label>
      <select
        value={fontFamily}
        onChange={(e) => onFontFamilyChange(e.target.value)}
        className="w-full p-2.5 bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 font-bold text-xs focus:border-amber-500 outline-none text-slate-900 dark:text-white"
      >
        {FONT_OPTIONS.map((f) => (
          <option key={f.id} value={f.id} style={{ fontFamily: f.family }}>
            {f.name}
          </option>
        ))}
      </select>
    </div>

    <div>
      <label className="text-xs font-black text-slate-700 dark:text-slate-300 block mb-1.5 flex items-center gap-1.5">
        <Maximize2 size={14} className="text-amber-500" />
        <span>{fontSizeLabel}</span>
      </label>
      <div className="grid grid-cols-4 gap-1.5">
        {fontSizeOptions.map((s) => (
          <button
            key={s.id}
            type="button"
            onClick={() => {
              playClick();
              hapticImpactLight();
              onFontSizeChange(s.id);
            }}
            className={`py-2 px-1 rounded-xl text-[11px] font-bold border transition text-center ${
              fontSize === s.id
                ? "bg-amber-500 text-white border-amber-500 shadow-2xs font-black"
                : "bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300"
            }`}
          >
            {s.label}
          </button>
        ))}
      </div>
    </div>

    <div>
      <label className="text-xs font-black text-slate-700 dark:text-slate-300 block mb-1.5 flex items-center gap-1.5">
        <Sliders size={14} className="text-amber-500" />
        <span>{fontWeightLabel}</span>
      </label>
      <div className="grid grid-cols-3 gap-2">
        {fontWeightOptions.map((w) => (
          <button
            key={w.id}
            type="button"
            onClick={() => {
              playClick();
              hapticImpactLight();
              onFontWeightChange(w.id);
            }}
            className={`py-2 px-2 rounded-xl text-xs border transition ${
              fontWeight === w.id
                ? "bg-amber-500 text-white border-amber-500 shadow-2xs font-black"
                : "bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 font-bold"
            } ${w.weightClass || ""}`}
          >
            {w.label}
          </button>
        ))}
      </div>
    </div>

    <div>
      <label className="text-xs font-black text-slate-700 dark:text-slate-300 block mb-1.5 flex items-center gap-1.5">
        <Layers size={14} className="text-amber-500" />
        <span>{marginLabel}</span>
      </label>
      <div
        className={`grid gap-1.5 ${
          marginOptions.length === 4 ? "grid-cols-2 sm:grid-cols-4" : "grid-cols-5"
        }`}
      >
        {marginOptions.map((m) => (
          <button
            key={m.id}
            type="button"
            onClick={() => {
              playClick();
              hapticImpactLight();
              onMarginChange(m.id);
            }}
            className={`py-2 rounded-xl text-xs border transition text-center cursor-pointer ${
              marginValue === m.id
                ? "bg-amber-500 text-white border-amber-500 shadow-2xs font-black"
                : "bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 font-bold hover:border-amber-400"
            }`}
          >
            {m.label}
          </button>
        ))}
      </div>
    </div>
  </>
);

export const PrintDesignSettingsCard: React.FC<PrintDesignSettingsCardProps> = ({
  formData,
  setFormData,
  onLiveSettingsChange,
}) => {
  const [activeTab, setActiveTab] = useState<"barcode" | "thermal" | "a4a5" | "scanners">("barcode");

  const switchSubTab = (step: 1 | -1) => {
    const idx = PRINT_SUBTAB_ORDER.indexOf(activeTab);
    if (idx === -1) return false;
    const nextIdx = idx + step;
    if (nextIdx < 0 || nextIdx >= PRINT_SUBTAB_ORDER.length) return false;
    playClick();
    hapticSelectionChanged();
    setActiveTab(PRINT_SUBTAB_ORDER[nextIdx]);
    return true;
  };

  const printSubTabSwipeHandlers = useHorizontalSwipe({
    onNext: () => switchSubTab(1),
    onPrev: () => switchSubTab(-1),
    enabled: true,
    isRtl: true,
    stopPropagationOnHandled: true,
  });

  // Scanner testing & live direct scanner hardware status
  const [testBarcodeScanInput, setTestBarcodeScanInput] = useState("");
  const [lastScannedCode, setLastScannedCode] = useState<string | null>(null);
  const [scanTestSuccess, setScanTestSuccess] = useState(false);
  const [hwStatus, setHwStatus] = useState<HardwareScannerStatus>(() =>
    getHardwareScannerStatus()
  );
  const [hwFeedback, setHwFeedback] = useState<string>("");

  const serialApiSupported = typeof navigator !== "undefined" && "serial" in navigator;
  const hidApiSupported = typeof navigator !== "undefined" && "hid" in navigator;
  const bleScannerSupported = isBleScannerSupported();

  useEffect(() => {
    setHwStatus(getHardwareScannerStatus());
    const onHwStatus = (e: Event) => {
      const detail = (e as CustomEvent).detail as HardwareScannerStatus;
      if (detail) setHwStatus(detail);
    };
    window.addEventListener("hardware-scanner-status", onHwStatus);
    return () => window.removeEventListener("hardware-scanner-status", onHwStatus);
  }, []);

  useBarcodeScanner(
    (code) => {
      const clean = normalizeScannedBarcode(code) || code.trim();
      if (!clean) return;
      setLastScannedCode(clean);
      setTestBarcodeScanInput(clean);
      setScanTestSuccess(true);
      playClick();
      setTimeout(() => setScanTestSuccess(false), 3500);
    },
    activeTab === "scanners",
    { priority: 30, allowInsideInput: true }
  );

  const handleScannerTestSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const normalized =
      normalizeScannedBarcode(testBarcodeScanInput) || testBarcodeScanInput.trim();
    if (!normalized) return;
    setLastScannedCode(normalized);
    setScanTestSuccess(true);
    playClick();
    setTestBarcodeScanInput("");
    setTimeout(() => setScanTestSuccess(false), 3500);
  };

  // Persist helper so every control saves immediately
  const applyPatch = (patch: Partial<AppSettings>) => {
    setFormData((prev) => ({ ...prev, ...patch }));
    onLiveSettingsChange?.(patch);
  };

  // --- Barcode State ---
  const barcodeFont = formData.barcodeFontFamily || "cairo";
  const barcodeSize = formData.barcodeFontSize || "medium";
  const barcodeWeight = formData.barcodeFontWeight || "bold";
  const barcodeMargin = formData.barcodeSideMargins || "1mm";
  const barcodeBorder = formData.barcodeBorderThickness || "none";
  const barcodeContrast = formData.barcodeGraphicsContrast || "high_black";
  const barcodeShowLogo =
    formData.customBarcodeShowLogo !== false && formData.barcodeShowLogo !== false;
  const barcodeShowAmount =
    formData.customBarcodeShowAmount !== false && formData.barcodeShowAmount !== false;
  const barcodeShowNotes =
    formData.customBarcodeShowNotes !== false && formData.barcodeShowNotes !== false;
  const barcodeHeightMm =
    typeof formData.barcodeElementHeightMm === "number"
      ? formData.barcodeElementHeightMm
      : 10;
  const barcodeWidthScale =
    typeof formData.barcodeElementWidthScale === "number"
      ? formData.barcodeElementWidthScale
      : 1.0;
  const barcodeQrSize = formData.barcodeQrSize || "standard";
  const barcodeTopMm =
    typeof formData.barcodeTopMarginMm === "number"
      ? formData.barcodeTopMarginMm
      : 0.7;
  const barcodeTopPx = Math.max(0, Math.round(barcodeTopMm * 3.7795));
  const barcodeBottomMm =
    typeof formData.barcodeBottomMarginMm === "number"
      ? formData.barcodeBottomMarginMm
      : 1.35;
  const barcodeBottomPx = Math.max(0, Math.round(barcodeBottomMm * 3.7795));
  const separateLabels =
    formData.barcodeSeparateLabels !== undefined
      ? formData.barcodeSeparateLabels !== false
      : (() => {
          try {
            return localStorage.getItem("andrew_barcode_separate_labels") !== "false";
          } catch {
            return true;
          }
        })();

  // Custom roll/sheet dimensions for Thermal & Documents
  const [customThermalW, setCustomThermalW] = useState<string>(() => {
    try {
      return localStorage.getItem("andrew_custom_w_cat_invoice_thermal") || "72";
    } catch {
      return "72";
    }
  });
  const [customDocW, setCustomDocW] = useState<string>(() => {
    try {
      return localStorage.getItem("andrew_custom_w_cat_document") || "210";
    } catch {
      return "210";
    }
  });
  const [customDocH, setCustomDocH] = useState<string>(() => {
    try {
      return localStorage.getItem("andrew_custom_h_cat_document") || "297";
    } catch {
      return "297";
    }
  });

  useEffect(() => {
    try {
      const tw = localStorage.getItem("andrew_custom_w_cat_invoice_thermal");
      if (tw && tw !== customThermalW) setCustomThermalW(tw);
      const dw = localStorage.getItem("andrew_custom_w_cat_document");
      if (dw && dw !== customDocW) setCustomDocW(dw);
      const dh = localStorage.getItem("andrew_custom_h_cat_document");
      if (dh && dh !== customDocH) setCustomDocH(dh);
    } catch {}
  }, [formData.defaultThermalPaperSize, formData.defaultDocumentPaperSize]);

  // --- Thermal State ---
  const thermalFont = formData.thermalFontFamily || "cairo";
  const thermalSize = formData.thermalFontSize || "standard";
  const thermalWeight = formData.thermalFontWeight || "bold";
  const thermalMargin = formData.thermalSideMargins || "2mm";
  const thermalDivider = formData.thermalDividerThickness || "1px_dashed";
  const thermalContrast = formData.thermalLogoContrast || "high_contrast";
  const thermalShowQr = formData.thermalShowQr !== false;

  // --- A4 / A5 State ---
  const a4a5Font = formData.a4a5FontFamily || "cairo";
  const a4a5Size = formData.a4a5FontSize || "medium";
  const a4a5Weight = formData.a4a5FontWeight || "bold";
  const a4a5Margin = formData.a4a5SideMargins || "10mm";
  const a4a5Border = formData.a4a5BorderThickness || "thin_1px";

  // Effective regular & linear barcode values (Linear inherits from regular barcode when empty)
  const explicitLinearInput = (formData.customBarcodeLinearCode || "").trim();
  const effectiveRegularBarcode =
    (formData.customBarcodeQrLink || "").trim() ||
    (formData.receiptQrLink || "").trim() ||
    "";
  const linearCodePreviewValue = useMemo(
    () => resolveLinearBarcodePayload(formData),
    [formData.customBarcodeLinearCode, formData.customBarcodeQrLink, formData.receiptQrLink]
  );

  const liveLinearBarcodeUrl = useMemo(
    () =>
      generateLinearBarcodeDataUrl(linearCodePreviewValue, {
        barWidth: 2,
        height: Math.max(60, Math.min(110, Math.round(barcodeHeightMm * 6.5))),
        margin: 10,
        displayValue: true,
        fontSize: 15,
        textMargin: 2,
      }),
    [linearCodePreviewValue, barcodeHeightMm]
  );

  const [liveThermalQrUrl, setLiveThermalQrUrl] = useState<string>("");
  useEffect(() => {
    if (!thermalShowQr) {
      setLiveThermalQrUrl("");
      return;
    }
    let cancelled = false;
    const link = formData.receiptQrLink || "https://maps.app.goo.gl/9yCx9W8xrk3FXAXX7";
    QRCode.toDataURL(link, {
      width: 96,
      margin: 1,
      color: { dark: "#000000", light: "#ffffff" },
      errorCorrectionLevel: "M",
    })
      .then((url) => {
        if (!cancelled) setLiveThermalQrUrl(url);
      })
      .catch(() => {
        if (!cancelled) setLiveThermalQrUrl("");
      });
    return () => {
      cancelled = true;
    };
  }, [thermalShowQr, formData.receiptQrLink]);

  return (
    <div
      onTouchStart={printSubTabSwipeHandlers.onTouchStart}
      onTouchMove={printSubTabSwipeHandlers.onTouchMove}
      onTouchEnd={printSubTabSwipeHandlers.onTouchEnd}
      className="bg-white dark:bg-slate-800 p-3.5 sm:p-5 rounded-3xl border border-slate-200 dark:border-slate-700 shadow-sm space-y-4 sm:space-y-6 touch-pan-y"
    >
      {/* Card Header & Sub-Tabs Navigation */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100 dark:border-slate-700">
        <div className="flex items-center gap-2.5">
          <div className="p-2 bg-amber-500/10 text-amber-600 dark:text-amber-400 rounded-xl shrink-0">
            <Palette size={20} />
          </div>
          <div>
            <h4 className="font-black text-slate-800 dark:text-white text-sm sm:text-base">
              3. قياسات الورق والخطوط وتنسيق المستندات والماسح الضوئي
            </h4>
            <p className="text-[11px] sm:text-xs text-slate-400 font-medium">
              التحكم في مقاسات الرول والورق، الخطوط، الهوامش، والماسح الضوئي
            </p>
          </div>
        </div>

        {/* Sub-Tab Switcher */}
        <div className="grid grid-cols-2 md:grid-cols-4 bg-slate-100 dark:bg-slate-900 p-1 rounded-2xl gap-1 w-full sm:w-auto shrink-0">
          {[
            { id: "barcode" as const, label: "ملصق الباركود", icon: Tag },
            { id: "thermal" as const, label: "الفواتير الحرارية", icon: Receipt },
            { id: "a4a5" as const, label: "مستندات", icon: FileText },
            { id: "scanners" as const, label: "الماسح وقارئ الباركود", icon: Scan },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  playClick();
                  setActiveTab(tab.id);
                }}
                className={`px-2.5 sm:px-3 py-2 sm:py-1.5 rounded-xl text-[11px] sm:text-xs font-black transition-all flex items-center justify-center gap-1.5 text-center ${
                  active
                    ? "bg-amber-500 text-white shadow-xs"
                    : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
                }`}
              >
                <Icon size={13} className="shrink-0" />
                <span className="truncate">{tab.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* ===================================================================== */}
      {/* TAB 1: BARCODE LABELS                                                 */}
      {/* ===================================================================== */}
      {activeTab === "barcode" && (
        <div className="space-y-6 animate-fade-in">
          {/* 1.1 Barcode Paper Sizes & Calibration */}
          <div className="p-4 bg-amber-50/50 dark:bg-amber-950/20 rounded-2xl border border-amber-200/80 dark:border-amber-900/50 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2.5 border-b border-amber-200/70 dark:border-amber-800/50">
              <div className="flex items-center gap-2">
                <div className="p-1.5 bg-amber-500 text-white rounded-lg shadow-2xs">
                  <Ruler size={16} />
                </div>
                <div>
                  <h5 className="text-xs font-black text-slate-800 dark:text-white">
                    قياسات وأبعاد ورقة ملصق الباركود (Barcode Paper Size)
                  </h5>
                  <p className="text-[10px] text-slate-500 dark:text-slate-400">
                    حدد المقاس الافتراضي لرول ملصقات الباركود أو أدخل أبعاد المقاس المخصص
                  </p>
                </div>
              </div>
              <span className="text-[11px] font-black text-amber-700 dark:text-amber-400 self-start sm:self-auto">
                المقاس المعتمد:{" "}
                {formData.defaultBarcodePaperSize ||
                  localStorage.getItem("andrew_default_paper_barcode") ||
                  "50x30"}
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2">
              {[
                { id: "50x30", label: "50x30 مم", desc: "ملصق قياسي" },
                { id: "40x25", label: "40x25 مم", desc: "ملصق صغير" },
                { id: "38x25", label: "38x25 مم", desc: "ملصق ملابس" },
                { id: "roll_50", label: "رول 50 مم", desc: "رول متصل" },
                { id: "80mm", label: "80 مم حراري", desc: "ورق كاشير" },
                { id: "58mm", label: "58 مم حراري", desc: "رول صغير" },
                { id: "A4", label: "ورق A4", desc: "صفحة كاملة" },
                { id: "A5", label: "ورق A5", desc: "نصف صفحة" },
                { id: "custom", label: "مقاس مخصص", desc: "أبعاد حرة" },
              ].map((paper) => {
                const current =
                  formData.defaultBarcodePaperSize ||
                  localStorage.getItem("andrew_default_paper_barcode") ||
                  "50x30";
                const isSelected = current === paper.id;
                return (
                  <button
                    key={paper.id}
                    type="button"
                    onClick={() => {
                      hapticImpactLight();
                      playClick();
                      try {
                        localStorage.setItem("andrew_default_paper_barcode", paper.id);
                        localStorage.setItem("andrew_paper_size_cat_barcode", paper.id);
                      } catch {}
                      savePaperSize(
                        "settings_default_barcode",
                        "barcode",
                        paper.id as any,
                        String(formData.barcodeRollWidth ?? 50),
                        String(formData.barcodeRollHeight ?? 30)
                      );
                      saveWindowPrintConfig("custom_barcode", "barcode", {
                        paperSize: paper.id as any,
                      });
                      applyPatch({
                        defaultBarcodePaperSize: paper.id,
                        customBarcodePaperSize: paper.id as any,
                      });
                    }}
                    className={`p-2.5 rounded-xl border text-right transition active:scale-95 ${
                      isSelected
                        ? "bg-amber-500 text-white border-amber-500 font-black shadow-xs ring-2 ring-amber-300 dark:ring-amber-900"
                        : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 font-bold hover:border-amber-400"
                    }`}
                  >
                    <div className="text-xs font-black">{paper.label}</div>
                    <div
                      className={`text-[9.5px] ${
                        isSelected ? "text-amber-100" : "text-slate-400"
                      }`}
                    >
                      {paper.desc}
                    </div>
                  </button>
                );
              })}
            </div>

            {(formData.defaultBarcodePaperSize === "custom" ||
              localStorage.getItem("andrew_default_paper_barcode") === "custom") && (
              <div className="grid grid-cols-2 gap-2.5 pt-2 border-t border-amber-200/70 dark:border-amber-800/50 bg-white/70 dark:bg-slate-900/60 p-3 rounded-xl">
                <div>
                  <label className="text-[11px] font-bold text-slate-700 dark:text-slate-300 block mb-1">
                    عرض ملصق الباركود (مم):
                  </label>
                  <input
                    type="number"
                    min="20"
                    max="120"
                    value={formData.barcodeRollWidth ?? 50}
                    onChange={(e) => {
                      const val = parseInt(e.target.value, 10);
                      const safeVal = isNaN(val) ? 50 : val;
                      const hStr = String(formData.barcodeRollHeight ?? 30);
                      try {
                        localStorage.setItem("andrew_custom_w_cat_barcode", String(safeVal));
                      } catch {}
                      savePaperSize("custom_barcode", "barcode", "custom", String(safeVal), hStr);
                      savePaperSize("settings_default_barcode", "barcode", "custom", String(safeVal), hStr);
                      applyPatch({ barcodeRollWidth: safeVal });
                    }}
                    className="w-full p-2 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl text-xs font-bold focus:border-amber-500 outline-none"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-bold text-slate-700 dark:text-slate-300 block mb-1">
                    ارتفاع ملصق الباركود (مم):
                  </label>
                  <input
                    type="number"
                    min="15"
                    max="150"
                    value={formData.barcodeRollHeight ?? 30}
                    onChange={(e) => {
                      const val = parseInt(e.target.value, 10);
                      const safeVal = isNaN(val) ? 30 : val;
                      const wStr = String(formData.barcodeRollWidth ?? 50);
                      try {
                        localStorage.setItem("andrew_custom_h_cat_barcode", String(safeVal));
                      } catch {}
                      savePaperSize("custom_barcode", "barcode", "custom", wStr, String(safeVal));
                      savePaperSize("settings_default_barcode", "barcode", "custom", wStr, String(safeVal));
                      applyPatch({ barcodeRollHeight: safeVal });
                    }}
                    className="w-full p-2 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl text-xs font-bold focus:border-amber-500 outline-none"
                  />
                </div>
              </div>
            )}

            {/* Top GAP & Bottom Cushion */}
            <div className="p-3 bg-white dark:bg-slate-900 rounded-xl border border-amber-200/80 dark:border-slate-800 space-y-4">
              <StepperSlider
                label="فاصل الورق بين ملصقات الباركود (TSPL GAP mm):"
                description="المسافة الفيزيائية الفارغة بين كل ملصق والذي يليه على الرول (لا تغيّر موضع النص داخل الملصق)."
                icon={<SlidersHorizontal size={14} className="text-amber-500 shrink-0" />}
                valueLabel={`${Number(formData.tsplBarcodeGap ?? 2)} مم`}
                value={Number(formData.tsplBarcodeGap ?? 2)}
                min={0}
                max={10}
                step={0.5}
                onChange={(next) => applyPatch({ tsplBarcodeGap: next })}
                presets={[0, 1, 2, 3, 4, 5].map((n) => ({ val: n, label: `${n} مم` }))}
                minHint="0 مم (ملصق متصل)"
                maxHint="10 مم"
                decrementTitle="إنقاص الفاصل 1 مم"
                incrementTitle="زيادة الفاصل 1 مم"
              />

              <div className="pt-3 border-t border-amber-100 dark:border-slate-800">
                <StepperSlider
                  label="الحشو العلوي داخل الملصق (Top Cushion):"
                  description="يتحكم بالمسافة الداخلية أعلى النص داخل الملصق نفسه لمنع اقتراب الكلام من الحافة العلوية."
                  icon={<SlidersHorizontal size={14} className="text-amber-500 shrink-0" />}
                  valueLabel={`${barcodeTopPx}px (${barcodeTopMm.toFixed(2)} مم)`}
                  value={barcodeTopMm}
                  min={0}
                  max={4}
                  step={0.15}
                  tolerance={0.14}
                  onChange={(next) => applyPatch({ barcodeTopMarginMm: next })}
                  presets={[
                    { val: 0, label: "0px" },
                    { val: 0.7, label: "3px (افتراضي)" },
                    { val: 1.35, label: "5px" },
                    { val: 2.1, label: "8px" },
                    { val: 3.2, label: "12px" },
                  ]}
                  minHint="0px"
                  maxHint="15px"
                  decrementTitle="إنقاص الحشو العلوي"
                  incrementTitle="زيادة الحشو العلوي"
                />
              </div>

              <div className="pt-3 border-t border-amber-100 dark:border-slate-800">
                <StepperSlider
                  label="الحشو السفلي أسفل الباركود (Bottom Cushion):"
                  description="يضيف مساحة أمان أسفل كود الباركود لمنع قص الأرقام عند الحافة السفلية."
                  icon={<SlidersHorizontal size={14} className="text-amber-500 shrink-0" />}
                  valueLabel={`${barcodeBottomPx}px (${barcodeBottomMm.toFixed(2)} مم)`}
                  value={barcodeBottomMm}
                  min={0}
                  max={4}
                  step={0.15}
                  tolerance={0.14}
                  onChange={(next) => applyPatch({ barcodeBottomMarginMm: next })}
                  presets={[
                    { val: 0, label: "0px" },
                    { val: 0.8, label: "3px" },
                    { val: 1.35, label: "5px (افتراضي)" },
                    { val: 2.1, label: "8px" },
                    { val: 3.2, label: "12px" },
                  ]}
                  minHint="0px"
                  maxHint="15px"
                  decrementTitle="إنقاص الحشو السفلي"
                  incrementTitle="زيادة الحشو السفلي"
                />
              </div>

              <label className="flex items-start gap-2.5 p-3 bg-amber-50/70 dark:bg-amber-950/20 rounded-xl border border-amber-200/80 dark:border-amber-800/60 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={separateLabels}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    playClick();
                    hapticImpactLight();
                    try {
                      localStorage.setItem(
                        "andrew_barcode_separate_labels",
                        checked ? "true" : "false"
                      );
                    } catch {}
                    applyPatch({ barcodeSeparateLabels: checked });
                  }}
                  className="w-4 h-4 mt-0.5 text-amber-500 rounded border-slate-300 focus:ring-amber-400 shrink-0"
                />
                <div>
                  <div className="text-xs font-black text-slate-800 dark:text-slate-100">
                    طباعة كل ملصق باركود منفصل (كل ورقة لوحدها)
                  </div>
                  <div className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5">
                    يرسل كل ملصق كأمر طباعة وتغذية مستقل لمنع تداخل الأوراق في رول الباركود.
                  </div>
                </div>
              </label>

              {/* Live Interactive Barcode Sticker Preview */}
              {(() => {
                const previewTopPaddingPx = Math.min(18, Math.max(0, barcodeTopPx));
                const previewBottomPaddingPx = Math.min(18, Math.max(0, barcodeBottomPx));
                const previewContrastFilter =
                  barcodeContrast === "ultra_sharp"
                    ? "contrast(160%)"
                    : barcodeContrast === "high_black"
                    ? "contrast(125%)"
                    : "none";
                const previewSideMarginPx =
                  barcodeMargin === "0mm"
                    ? 0
                    : barcodeMargin === "1mm"
                    ? 4
                    : barcodeMargin === "2mm"
                    ? 8
                    : barcodeMargin === "3mm"
                    ? 12
                    : barcodeMargin === "4mm"
                    ? 15
                    : 18;
                return (
                  <div className="p-3.5 bg-gradient-to-br from-amber-500/10 via-amber-500/5 to-transparent dark:bg-slate-800/90 rounded-2xl border border-amber-300 dark:border-amber-800/80 shadow-2xs space-y-3">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1.5">
                      <div>
                        <div className="text-xs font-black text-amber-800 dark:text-amber-300 flex items-center gap-1.5">
                          <Sparkles size={14} className="text-amber-500 shrink-0" />
                          <span>المعاينة الحية لملصق الباركود (Live Preview):</span>
                        </div>
                        <div className="text-[10px] text-slate-500 dark:text-slate-400">
                          حشو علوي {barcodeTopPx}px · حشو سفلي{" "}
                          {barcodeBottomPx}px · هامش جانبي{" "}
                          {barcodeMargin === "0mm" ? "بدون" : barcodeMargin} ·{" "}
                          {separateLabels ? "فصل كل ملصق" : "طباعة مجمعة"}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center justify-center p-3 sm:p-4 bg-slate-100 dark:bg-slate-950 rounded-xl border border-slate-200 dark:border-slate-800 relative min-h-[116px]">
                      <div
                        className="w-64 bg-white text-slate-900 shadow-md transition-all duration-200 flex flex-col justify-between relative overflow-visible text-right select-none"
                        style={{
                          paddingTop: `${previewTopPaddingPx}px`,
                          paddingLeft: `${previewSideMarginPx}px`,
                          paddingRight: `${previewSideMarginPx}px`,
                          paddingBottom: `${Math.max(4, previewBottomPaddingPx)}px`,
                          fontFamily: resolveFontFamily(barcodeFont),
                          fontWeight: resolveFontWeight(barcodeWeight),
                          border:
                            barcodeBorder === "thin"
                              ? "1px solid #000"
                              : barcodeBorder === "medium"
                              ? "2px solid #000"
                              : barcodeBorder === "thick"
                              ? "3px solid #000"
                              : barcodeBorder === "dashed"
                              ? "1px dashed #000"
                              : "1px solid #cbd5e1",
                          borderRadius: barcodeBorder === "none" ? "6px" : "0px",
                          minHeight: "92px",
                        }}
                      >
                        {previewTopPaddingPx > 0 && (
                          <div
                            className="absolute left-0 right-0 top-0 bg-amber-400/20 border-b border-dashed border-amber-500/70 pointer-events-none flex items-center justify-center"
                            style={{ height: `${previewTopPaddingPx}px` }}
                          >
                            {previewTopPaddingPx >= 5 && (
                              <span className="text-[7px] font-black text-amber-900 bg-amber-200/90 px-1 rounded opacity-85 leading-none">
                                ↑ حشو علوي {barcodeTopPx}px
                              </span>
                            )}
                          </div>
                        )}

                        {previewBottomPaddingPx > 0 && (
                          <div
                            className="absolute left-0 right-0 bottom-0 bg-emerald-400/20 border-t border-dashed border-emerald-500/70 pointer-events-none flex items-center justify-center"
                            style={{ height: `${previewBottomPaddingPx}px` }}
                          >
                            {previewBottomPaddingPx >= 5 && (
                              <span className="text-[7px] font-black text-emerald-900 bg-emerald-200/90 px-1 rounded opacity-85 leading-none">
                                ↓ حشو سفلي {barcodeBottomPx}px
                              </span>
                            )}
                          </div>
                        )}

                        {previewSideMarginPx > 0 && (
                          <>
                            <div
                              className="absolute top-0 bottom-0 left-0 bg-amber-400/20 border-r border-dashed border-amber-500/70 pointer-events-none"
                              style={{ width: `${previewSideMarginPx}px` }}
                            />
                            <div
                              className="absolute top-0 bottom-0 right-0 bg-amber-400/20 border-l border-dashed border-amber-500/70 pointer-events-none"
                              style={{ width: `${previewSideMarginPx}px` }}
                            />
                          </>
                        )}

                        <div className="flex items-center justify-between gap-1 w-full relative z-1">
                          <div className="flex-1 text-right min-w-0">
                            <div
                              className="break-words overflow-visible font-bold leading-snug"
                              style={{
                                fontSize:
                                  barcodeSize === "small"
                                    ? "10px"
                                    : barcodeSize === "large"
                                    ? "13px"
                                    : barcodeSize === "xlarge"
                                    ? "15px"
                                    : "12px",
                                fontFamily: resolveFontFamily(barcodeFont),
                                fontWeight: resolveFontWeight(barcodeWeight),
                              }}
                            >
                              {(() => {
                                const digitStyle = getActiveDigitStyle(formData.numberFormatStyle);
                                const txt = formData.customBarcodeDefaultName?.trim() || "فستان سهرة راقي - أسود";
                                const runs = splitBarcodeWordsIntoRuns(txt);
                                return runs.map((run, rIdx) => {
                                  const isLastRun = rIdx === runs.length - 1;
                                  const rtlMarginStyle: React.CSSProperties = isLastRun
                                    ? { marginLeft: 0, marginRight: 0 }
                                    : { marginLeft: BARCODE_WORD_GAP_EM, marginRight: 0 };
                                  if (run.isLtr && run.words.length > 1) {
                                    return (
                                      <React.Fragment key={`b-run-${rIdx}`}>
                                        <span
                                          dir="ltr"
                                          className="inline-block align-baseline max-w-full"
                                          style={{ unicodeBidi: "isolate", ...rtlMarginStyle }}
                                        >
                                          {run.words.map((w, wIdx) => (
                                            <React.Fragment key={`b-w-${wIdx}`}>
                                              <span
                                                className="inline-block whitespace-nowrap align-baseline"
                                                style={{
                                                  marginLeft: 0,
                                                  marginRight: wIdx === run.words.length - 1 ? 0 : BARCODE_WORD_GAP_EM,
                                                }}
                                              >
                                                {shapeDigitsText(w, digitStyle)}
                                              </span>
                                              {wIdx < run.words.length - 1 && " "}
                                            </React.Fragment>
                                          ))}
                                        </span>
                                        {!isLastRun && " "}
                                      </React.Fragment>
                                    );
                                  }
                                  return (
                                    <React.Fragment key={`b-run-${rIdx}`}>
                                      <span
                                        dir={run.isLtr ? "ltr" : undefined}
                                        className="inline-block whitespace-nowrap align-baseline"
                                        style={rtlMarginStyle}
                                      >
                                        {shapeDigitsText(run.words[0], digitStyle)}
                                      </span>
                                      {!isLastRun && " "}
                                    </React.Fragment>
                                  );
                                });
                              })()}
                            </div>
                            {barcodeShowAmount && (
                              <div className="font-black text-amber-700 text-[11px] leading-tight mt-0.5 tabular-nums">
                                {shapeDigitsText(
                                  formData.customBarcodeDefaultAmount?.trim()
                                    ? `${formData.customBarcodeDefaultAmount} ج.م`
                                    : "450.00 ج.م",
                                  getActiveDigitStyle(formData.numberFormatStyle)
                                )}
                              </div>
                            )}
                            {barcodeShowNotes && (
                              <div className="text-[9px] text-slate-500 break-words overflow-visible leading-snug mt-0.5">
                                {shapeDigitsText(
                                  formData.customBarcodeDefaultNotes?.trim() || "مقاس M • قماش حرير",
                                  getActiveDigitStyle(formData.numberFormatStyle)
                                )}
                              </div>
                            )}
                          </div>

                          {barcodeShowLogo && (
                            <div className="w-8 h-8 shrink-0 flex items-center justify-center p-0.5 bg-transparent">
                              <Logo src={formData.logo} variant="print" className="w-full h-full object-contain" />
                            </div>
                          )}
                        </div>

                        <div className="w-full mt-2 pt-1 border-t border-slate-100 flex flex-col items-center justify-center relative z-1 bg-white">
                          {liveLinearBarcodeUrl ? (
                            <img
                              src={liveLinearBarcodeUrl}
                              alt={linearCodePreviewValue}
                              className="object-contain transition-all"
                              style={{
                                imageRendering: "pixelated",
                                height: `${Math.max(24, Math.min(48, Math.round(barcodeHeightMm * 3.1)))}px`,
                                width: `${Math.min(100, Math.max(60, Math.round(barcodeWidthScale * 76)))}%`,
                                filter: previewContrastFilter,
                              }}
                            />
                          ) : null}
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })()}
            </div>
          </div>

          {/* 1.2 Barcode Fonts, Margins, Borders, Contrast & Dimensions */}
          <div className="p-4 bg-slate-50 dark:bg-slate-900/60 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-4">
            <div className="flex items-center gap-2 pb-2.5 border-b border-slate-200/80 dark:border-slate-800">
              <div className="p-1.5 bg-amber-500/10 text-amber-600 dark:text-amber-400 rounded-lg">
                <Sliders size={16} />
              </div>
              <div>
                <h5 className="text-xs font-black text-slate-800 dark:text-white">
                  تخصيص الخطوط والهوامش وإطار ملصق الباركود
                </h5>
                <p className="text-[10px] text-slate-400">
                  التحكم في نوع الخط، الحجم، السُمك، الهوامش الجانبية، وأبعاد أشرطة الباركود
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <TypographyStyleSection
                fontFamilyLabel="نوع خط نصوص الملصق:"
                fontFamily={barcodeFont}
                onFontFamilyChange={(val) => applyPatch({ barcodeFontFamily: val as any })}
                fontSizeLabel="حجم خط الاسم والعناصر:"
                fontSize={barcodeSize}
                fontSizeOptions={[
                  { id: "small", label: "صغير (10px)" },
                  { id: "medium", label: "قياسي (12px)" },
                  { id: "large", label: "كبير (13px)" },
                  { id: "xlarge", label: "ضخم (15px)" },
                ]}
                onFontSizeChange={(val) => applyPatch({ barcodeFontSize: val as any })}
                fontWeightLabel="سُمك الخط:"
                fontWeight={barcodeWeight}
                fontWeightOptions={[
                  { id: "normal", label: "عادي (500)", weightClass: "font-normal" },
                  { id: "bold", label: "عريض (700)", weightClass: "font-bold" },
                  { id: "black", label: "فائق العرض (900)", weightClass: "font-black" },
                ]}
                onFontWeightChange={(val) => applyPatch({ barcodeFontWeight: val as any })}
                marginLabel="الهوامش الجانبية للملصق:"
                marginValue={barcodeMargin}
                marginOptions={["0mm", "1mm", "2mm", "3mm", "5mm"].map((m) => ({
                  id: m,
                  label: m === "0mm" ? "بدون هامش" : m,
                }))}
                onMarginChange={(val) => applyPatch({ barcodeSideMargins: val as any })}
              />

              <div>
                <label className="text-xs font-black text-slate-700 dark:text-slate-300 block mb-1.5">
                  سمك ونمط إطار الملصق الخارجي:
                </label>
                <select
                  value={barcodeBorder}
                  onChange={(e) => applyPatch({ barcodeBorderThickness: e.target.value as any })}
                  className="w-full p-2.5 bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 font-bold text-xs focus:border-amber-500 outline-none text-slate-900 dark:text-white"
                >
                  <option value="none">بدون إطار (افتراضي لملصقات الرول)</option>
                  <option value="thin">إطار رفيع أنيق (1px Solid)</option>
                  <option value="medium">إطار متوسط واضح (2px Solid)</option>
                  <option value="thick">إطار سميك بارز (3px Solid)</option>
                  <option value="dashed">إطار منقط (Dashed Outline)</option>
                </select>
              </div>

              <div>
                <label className="text-xs font-black text-slate-700 dark:text-slate-300 block mb-1.5 flex items-center gap-1.5">
                  <ImageIcon size={14} className="text-amber-500" />
                  <span>معالجة تباين الرسومات والباركود:</span>
                </label>
                <select
                  value={barcodeContrast}
                  onChange={(e) => applyPatch({ barcodeGraphicsContrast: e.target.value as any })}
                  className="w-full p-2.5 bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 font-bold text-xs focus:border-amber-500 outline-none text-slate-900 dark:text-white"
                >
                  <option value="high_black">أسود نقي عالي التباين (أفضل نتيجة للحراري)</option>
                  <option value="ultra_sharp">حواف فائقة الحدة والوضوح (Ultra Sharp)</option>
                  <option value="normal">طبيعي قياسي بدون معالجة</option>
                </select>
              </div>

              {/* Linear Height + Width Scale */}
              <div className="p-3 bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 space-y-3">
                <div className="flex items-center justify-between text-xs font-black text-slate-700 dark:text-slate-200">
                  <span>ارتفاع أشرطة الباركود (مم):</span>
                  <span className="text-amber-600 dark:text-amber-400 tabular-nums">
                    {barcodeHeightMm} مم
                  </span>
                </div>
                <input
                  type="range"
                  min="6"
                  max="16"
                  step="1"
                  value={barcodeHeightMm}
                  onChange={(e) => {
                    const val = parseInt(e.target.value, 10);
                    applyPatch({ barcodeElementHeightMm: Number.isNaN(val) ? 10 : val });
                  }}
                  className="w-full accent-amber-500 cursor-pointer h-2 bg-slate-200 dark:bg-slate-700 rounded-lg"
                />

                <div className="pt-2 border-t border-slate-100 dark:border-slate-700/60">
                  <StepperSlider
                    label="امتداد عرض الباركود الخطي:"
                    valueLabel={`${barcodeWidthScale.toFixed(1)}x (${Math.round(barcodeWidthScale * 100)}%)`}
                    value={barcodeWidthScale}
                    min={0.7}
                    max={1.5}
                    step={0.1}
                    tolerance={0.04}
                    onChange={(next) => applyPatch({ barcodeElementWidthScale: next })}
                    presets={[
                      { val: 0.8, label: "مضغوط 0.8" },
                      { val: 1.0, label: "قياسي 1.0" },
                      { val: 1.2, label: "متوسط 1.2" },
                      { val: 1.4, label: "عريض 1.4" },
                    ]}
                    decrementTitle="تصغير عرض الباركود"
                    incrementTitle="تكبير عرض الباركود"
                  />
                </div>
              </div>

              {/* QR Size */}
              <div className="p-3 bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 space-y-2 flex flex-col justify-between">
                <label className="text-xs font-black text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                  <QrCode size={14} className="text-amber-500" />
                  <span>حجم رمز QR في ملصق الباركود:</span>
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {[
                    { id: "compact", label: "صغير (مدمج)" },
                    { id: "standard", label: "قياسي (افتراضي)" },
                    { id: "large", label: "كبير واضح" },
                  ].map((q) => (
                    <button
                      key={q.id}
                      type="button"
                      onClick={() => {
                        playClick();
                        hapticImpactLight();
                        applyPatch({ barcodeQrSize: q.id as any });
                      }}
                      className={`py-2 px-1.5 rounded-xl text-[11px] border transition ${
                        barcodeQrSize === q.id
                          ? "bg-amber-500 text-white border-amber-500 font-black shadow-2xs"
                          : "bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 font-bold"
                      }`}
                    >
                      {q.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Barcode Visibility Toggles */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 p-3 bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700">
              {[
                {
                  checked: barcodeShowLogo,
                  label: "إظهار شعار المحل",
                  onToggle: (val: boolean) =>
                    applyPatch({ customBarcodeShowLogo: val, barcodeShowLogo: val }),
                },
                {
                  checked: barcodeShowAmount,
                  label: "إظهار السعر / المبلغ",
                  onToggle: (val: boolean) =>
                    applyPatch({ customBarcodeShowAmount: val, barcodeShowAmount: val }),
                },
                {
                  checked: barcodeShowNotes,
                  label: "إظهار الملاحظات",
                  onToggle: (val: boolean) =>
                    applyPatch({ customBarcodeShowNotes: val, barcodeShowNotes: val }),
                },
              ].map((t) => (
                <label key={t.label} className="flex items-center gap-2 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={t.checked}
                    onChange={(e) => {
                      playClick();
                      t.onToggle(e.target.checked);
                    }}
                    className="w-4 h-4 text-amber-500 rounded border-slate-300 focus:ring-amber-400"
                  />
                  <span className="text-xs font-bold text-slate-800 dark:text-slate-200">
                    {t.label}
                  </span>
                </label>
              ))}
            </div>
          </div>

          {/* 1.3 Barcode Content Values (No fake default on Linear; inherits from Regular Barcode) */}
          <div className="p-4 bg-slate-50 dark:bg-slate-900/60 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2.5 border-b border-slate-200/80 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <div className="p-1.5 bg-amber-500/10 text-amber-600 dark:text-amber-400 rounded-lg">
                  <QrCode size={16} />
                </div>
                <div>
                  <h5 className="text-xs font-black text-slate-800 dark:text-white">
                    بيانات وقيم نافذة الباركود المخصص
                  </h5>
                  <p className="text-[10px] text-slate-400">
                    حدد النوع والرابط والبيانات التي تفتح تلقائياً داخل نافذة الباركود
                  </p>
                </div>
              </div>
              {(formData.customBarcodeDefaultName ||
                formData.customBarcodeDefaultAmount ||
                formData.customBarcodeDefaultNotes ||
                explicitLinearInput) && (
                <button
                  type="button"
                  onClick={() => {
                    playClick();
                    hapticImpactLight();
                    applyPatch({
                      customBarcodeDefaultName: "",
                      customBarcodeDefaultAmount: "",
                      customBarcodeDefaultNotes: "",
                      customBarcodeLinearCode: "",
                    });
                  }}
                  className="px-2.5 py-1.5 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-rose-600 dark:text-rose-400 text-[11px] font-bold flex items-center gap-1 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition self-start sm:self-auto"
                >
                  <RotateCcw size={12} />
                  <span>تفريغ الحقول</span>
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* Default Barcode Type */}
              <div>
                <label className="text-xs font-black text-slate-700 dark:text-slate-300 block mb-1.5">
                  نوع الباركود الافتراضي عند الفتح:
                </label>
                <div className="grid grid-cols-2 gap-2">
                  {[
                    { id: "qr" as const, label: "رمز QR", icon: QrCode },
                    { id: "linear" as const, label: "خطي CODE128", icon: Barcode },
                  ].map((opt) => {
                    const Icon = opt.icon;
                    const active = (formData.customBarcodeDefaultType || "qr") === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => {
                          playClick();
                          hapticImpactLight();
                          applyPatch({ customBarcodeDefaultType: opt.id });
                        }}
                        className={`py-2.5 px-3 rounded-xl text-xs font-bold border flex items-center justify-center gap-1.5 transition ${
                          active
                            ? "bg-amber-500 text-white border-amber-500 font-black shadow-2xs"
                            : "bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-amber-400"
                        }`}
                      >
                        <Icon size={14} />
                        <span>{opt.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Regular Barcode / QR Link */}
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-xs font-black text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                    <LinkIcon size={13} className="text-amber-500" />
                    <span>قيمة الباركود العادي (QR / الكود الأساسي):</span>
                  </label>
                  {formData.receiptQrLink &&
                    formData.customBarcodeQrLink !== formData.receiptQrLink && (
                      <button
                        type="button"
                        onClick={() => {
                          playClick();
                          applyPatch({ customBarcodeQrLink: formData.receiptQrLink || "" });
                        }}
                        className="text-[10px] font-bold text-amber-600 dark:text-amber-400 hover:underline"
                      >
                        نسخ من رابط الفاتورة
                      </button>
                    )}
                </div>
                <input
                  type="text"
                  dir="ltr"
                  value={formData.customBarcodeQrLink ?? formData.receiptQrLink ?? ""}
                  onChange={(e) => applyPatch({ customBarcodeQrLink: e.target.value })}
                  placeholder="https://maps.app.goo.gl/... أو كود"
                  className="w-full p-2.5 bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 font-bold text-xs focus:border-amber-500 outline-none text-slate-900 dark:text-white"
                />
              </div>

              {/* Linear Barcode Input (NO hardcoded default; takes automatically from regular barcode when blank) */}
              <div className="md:col-span-2">
                <div className="flex items-center justify-between mb-1.5 gap-2">
                  <label className="text-xs font-black text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                    <Barcode size={13} className="text-amber-500" />
                    <span>قيمة الباركود الخطي (CODE128) — اختياري:</span>
                  </label>
                  {explicitLinearInput ? (
                    <button
                      type="button"
                      onClick={() => {
                        playClick();
                        applyPatch({ customBarcodeLinearCode: "" });
                      }}
                      className="text-[10px] font-bold text-rose-600 dark:text-rose-400 hover:underline flex items-center gap-1"
                    >
                      <Eraser size={11} />
                      <span>مسح والاعتماد على الباركود العادي</span>
                    </button>
                  ) : (
                    <span className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400">
                      مرتبط تلقائياً بالباركود العادي
                    </span>
                  )}
                </div>
                <input
                  type="text"
                  dir="ltr"
                  value={formData.customBarcodeLinearCode ?? ""}
                  onChange={(e) => applyPatch({ customBarcodeLinearCode: e.target.value })}
                  placeholder={
                    effectiveRegularBarcode
                      ? `تلقائي من الباركود العادي: ${effectiveRegularBarcode}`
                      : "اتركه فارغاً ليؤخذ من الباركود العادي تلقائياً"
                  }
                  className="w-full p-2.5 bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 font-mono font-bold text-xs focus:border-amber-500 outline-none text-slate-900 dark:text-white"
                />
                <p className="text-[10px] text-slate-500 dark:text-slate-400 mt-1 flex flex-wrap items-center gap-1">
                  <span>القيمة الفعلية المستخدمة حالياً في الباركود الخطي:</span>
                  <span
                    dir="ltr"
                    className="font-mono font-bold text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 px-1.5 py-0.5 rounded"
                  >
                    {linearCodePreviewValue}
                  </span>
                </p>
              </div>

              {/* Default Label Name */}
              <div>
                <label className="text-xs font-black text-slate-700 dark:text-slate-300 block mb-1.5">
                  الاسم / البيان الافتراضي:
                </label>
                <input
                  type="text"
                  value={formData.customBarcodeDefaultName || ""}
                  onChange={(e) => applyPatch({ customBarcodeDefaultName: e.target.value })}
                  placeholder="اتركه فارغاً للإدخال اليدوي عند كل طباعة"
                  className="w-full p-2.5 bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 font-bold text-xs focus:border-amber-500 outline-none text-slate-900 dark:text-white"
                />
              </div>

              {/* Default Amount */}
              <div>
                <label className="text-xs font-black text-slate-700 dark:text-slate-300 block mb-1.5">
                  المبلغ الافتراضي (اختياري):
                </label>
                <input
                  type="number"
                  step="any"
                  value={formData.customBarcodeDefaultAmount || ""}
                  onChange={(e) => applyPatch({ customBarcodeDefaultAmount: e.target.value })}
                  placeholder="0.00"
                  className="w-full p-2.5 bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 font-bold text-xs focus:border-amber-500 outline-none text-slate-900 dark:text-white tabular-nums"
                />
              </div>

              {/* Default Notes */}
              <div className="md:col-span-2">
                <label className="text-xs font-black text-slate-700 dark:text-slate-300 block mb-1.5">
                  الملاحظات الافتراضية على الملصق:
                </label>
                <input
                  type="text"
                  value={formData.customBarcodeDefaultNotes || ""}
                  onChange={(e) => applyPatch({ customBarcodeDefaultNotes: e.target.value })}
                  placeholder="مثال: السعر شامل الضريبة • لا يُسترد بعد القص"
                  className="w-full p-2.5 bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 font-bold text-xs focus:border-amber-500 outline-none text-slate-900 dark:text-white"
                />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* TAB 2: THERMAL RECEIPTS                                               */}
      {/* ===================================================================== */}
      {activeTab === "thermal" && (
        <div className="space-y-6 animate-fade-in">
          <div className="p-4 bg-amber-50/50 dark:bg-amber-950/20 rounded-2xl border border-amber-200/80 dark:border-amber-900/50 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2.5 border-b border-amber-200/70 dark:border-amber-800/50">
              <div className="flex items-center gap-2">
                <div className="p-1.5 bg-amber-500 text-white rounded-lg shadow-2xs">
                  <Ruler size={16} />
                </div>
                <div>
                  <h5 className="text-xs font-black text-slate-800 dark:text-white">
                    قياسات ورول الفواتير الحرارية (Thermal Paper Size)
                  </h5>
                  <p className="text-[10px] text-slate-500 dark:text-slate-400">
                    اختر مقاس الرول الافتراضي لفواتير الكاشير وبون المشير
                  </p>
                </div>
              </div>
              <span className="text-[11px] font-black text-amber-700 dark:text-amber-400 self-start sm:self-auto">
                المقاس المعتمد:{" "}
                {formData.defaultThermalPaperSize ||
                  formData.defaultPaperSize ||
                  localStorage.getItem("andrew_default_paper_thermal") ||
                  "58mm"}
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {[
                { id: "80mm", label: "80mm حراري", desc: "رول الفواتير العريض (POS)" },
                { id: "58mm", label: "58mm حراري", desc: "رول صغير / محمول بلوتوث" },
                { id: "custom", label: "مقاس مخصص", desc: "أبعاد حرة للرول الحراري" },
              ].map((paper) => {
                const current =
                  formData.defaultThermalPaperSize ||
                  formData.defaultPaperSize ||
                  localStorage.getItem("andrew_default_paper_thermal") ||
                  "58mm";
                const isSelected = current === paper.id;
                return (
                  <button
                    key={paper.id}
                    type="button"
                    onClick={() => {
                      hapticImpactLight();
                      playClick();
                      try {
                        localStorage.setItem("andrew_default_paper_thermal", paper.id);
                        localStorage.setItem("andrew_paper_size_cat_invoice_thermal", paper.id);
                      } catch {}
                      savePaperSize(
                        "settings_default_thermal",
                        "invoice_thermal",
                        paper.id as any,
                        customThermalW,
                        "auto"
                      );
                      const nextDefaultPaper =
                        paper.id === "80mm" || paper.id === "58mm"
                          ? (paper.id as any)
                          : formData.defaultPaperSize;
                      applyPatch({
                        defaultThermalPaperSize: paper.id,
                        defaultPaperSize: nextDefaultPaper,
                      });
                    }}
                    className={`p-2.5 rounded-xl border text-right transition active:scale-95 ${
                      isSelected
                        ? "bg-amber-500 text-white border-amber-500 font-black shadow-xs ring-2 ring-amber-300 dark:ring-amber-900"
                        : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 font-bold hover:border-amber-400"
                    }`}
                  >
                    <div className="text-xs font-black">{paper.label}</div>
                    <div
                      className={`text-[9.5px] ${
                        isSelected ? "text-amber-100" : "text-slate-400"
                      }`}
                    >
                      {paper.desc}
                    </div>
                  </button>
                );
              })}
            </div>

            {(formData.defaultThermalPaperSize === "custom" ||
              localStorage.getItem("andrew_default_paper_thermal") === "custom") && (
              <div className="pt-2 border-t border-amber-200/70 dark:border-amber-800/50 bg-white/70 dark:bg-slate-900/60 p-3 rounded-xl">
                <label className="text-[11px] font-bold text-slate-700 dark:text-slate-300 block mb-1">
                  عرض رول الفاتورة الحرارية المخصص (مم):
                </label>
                <input
                  type="number"
                  min="40"
                  max="120"
                  value={customThermalW}
                  onChange={(e) => {
                    const val = e.target.value;
                    setCustomThermalW(val);
                    const safeW = val || "72";
                    try {
                      localStorage.setItem("andrew_custom_w_cat_invoice_thermal", safeW);
                      localStorage.setItem("andrew_print_custom_w", safeW);
                    } catch {}
                    savePaperSize("settings_default_thermal", "invoice_thermal", "custom", safeW, "auto");
                  }}
                  className="w-full sm:w-56 p-2 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl text-xs font-bold focus:border-amber-500 outline-none"
                />
              </div>
            )}

            {/* Feed margin slider */}
            <div className="p-3 bg-white dark:bg-slate-900 rounded-xl border border-amber-200/80 dark:border-slate-800">
              <StepperSlider
                label="الهامش السفلي وتغذية الورقة قبل القص (Bottom Feed Margin):"
                description="تحديد المسافة الإضافية لتغذية الورق بعد نهاية الفاتورة وقبل نزول سكين القص الآلي لمنع قص رمز QR."
                icon={<Scissors size={14} className="text-amber-500 shrink-0" />}
                valueLabel={`${Number(formData.escposFeedMargin ?? 3)} مم`}
                value={Number(formData.escposFeedMargin ?? 3)}
                min={0}
                max={15}
                step={1}
                onChange={(next) => applyPatch({ escposFeedMargin: next })}
                presets={[0, 1, 2, 3, 5, 8, 10].map((n) => ({ val: n, label: `${n} مم` }))}
                minHint="0 مم (بدون تغذية)"
                maxHint="15 مم"
                decrementTitle="إنقاص الهامش السفلي 1 مم"
                incrementTitle="زيادة الهامش السفلي 1 مم"
              />
            </div>

            {/* Hardware Cut & Drawer */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <label className="flex items-center gap-2.5 p-3 bg-white dark:bg-slate-900 rounded-xl border border-amber-200/80 dark:border-slate-800 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={formData.autoCutPaper !== false}
                  onChange={(e) => applyPatch({ autoCutPaper: e.target.checked })}
                  className="w-4 h-4 text-amber-500 rounded border-slate-300 focus:ring-amber-400"
                />
                <div>
                  <div className="text-xs font-bold text-slate-800 dark:text-slate-200">
                    إرسال إشارة القص الآلي للورقة (Auto Cut)
                  </div>
                  <div className="text-[9.5px] text-slate-400">
                    تفعيل سكين القص التلقائي للطابعة الحرارية
                  </div>
                </div>
              </label>

              <label className="flex items-center gap-2.5 p-3 bg-white dark:bg-slate-900 rounded-xl border border-amber-200/80 dark:border-slate-800 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={formData.openCashDrawer !== false}
                  onChange={(e) => applyPatch({ openCashDrawer: e.target.checked })}
                  className="w-4 h-4 text-amber-500 rounded border-slate-300 focus:ring-amber-400"
                />
                <div>
                  <div className="text-xs font-bold text-slate-800 dark:text-slate-200">
                    فتح درج النقدية الكهرومغناطيسي
                  </div>
                  <div className="text-[9.5px] text-slate-400">
                    إرسال نبضة كهربائية لفتح درج الكاشير بعد الطباعة
                  </div>
                </div>
              </label>
            </div>
          </div>

          {/* 2.2 Thermal Styling & Live Preview */}
          <div className="p-4 bg-slate-50 dark:bg-slate-900/60 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-4">
            <div className="flex items-center gap-2 pb-2.5 border-b border-slate-200/80 dark:border-slate-800">
              <div className="p-1.5 bg-amber-500/10 text-amber-600 dark:text-amber-400 rounded-lg">
                <Sliders size={16} />
              </div>
              <div>
                <h5 className="text-xs font-black text-slate-800 dark:text-white">
                  تخصيص الخطوط والهوامش وفواصل الفاتورة الحرارية
                </h5>
                <p className="text-[10px] text-slate-400">
                  التحكم في نوع الخط، حجم النصوص، سمك الفواصل، ومعالجة الشعار ورمز QR
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <TypographyStyleSection
                fontFamilyLabel="نوع خط الفاتورة الحرارية:"
                fontFamily={thermalFont}
                onFontFamilyChange={(val) => applyPatch({ thermalFontFamily: val as any })}
                fontSizeLabel="حجم الخط الكلي للفاتورة:"
                fontSize={thermalSize}
                fontSizeOptions={[
                  { id: "compact", label: "مدمج (11px)" },
                  { id: "standard", label: "قياسي (13px)" },
                  { id: "large", label: "كبير (15px)" },
                  { id: "xlarge", label: "ضخم (17px)" },
                ]}
                onFontSizeChange={(val) => applyPatch({ thermalFontSize: val as any })}
                fontWeightLabel="سمك خطوط الفاتورة:"
                fontWeight={thermalWeight}
                fontWeightOptions={[
                  { id: "normal", label: "عادي (500)" },
                  { id: "bold", label: "عريض (700)" },
                  { id: "bolder", label: "فائق العرض (900)" },
                ]}
                onFontWeightChange={(val) => applyPatch({ thermalFontWeight: val as any })}
                marginLabel="الهوامش الجانبية لرول الفاتورة:"
                marginValue={thermalMargin}
                marginOptions={["0mm", "2mm", "4mm", "6mm", "8mm"].map((m) => ({
                  id: m,
                  label: m === "0mm" ? "بدون هامش" : m,
                }))}
                onMarginChange={(val) => applyPatch({ thermalSideMargins: val as any })}
              />

              <div>
                <label className="text-xs font-black text-slate-700 dark:text-slate-300 block mb-1.5">
                  سمك ونمط خطوط الفواصل:
                </label>
                <select
                  value={thermalDivider}
                  onChange={(e) => applyPatch({ thermalDividerThickness: e.target.value as any })}
                  className="w-full p-2.5 bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 font-bold text-xs focus:border-amber-500 outline-none text-slate-900 dark:text-white"
                >
                  <option value="1px_dashed">خط منقط رفيع (1px Dashed)</option>
                  <option value="1px_solid">خط متصل رفيع (1px Solid)</option>
                  <option value="2px_dashed">خط منقط عريض (2px Dashed)</option>
                  <option value="2px_solid">خط متصل عريض (2px Solid)</option>
                  <option value="3px_solid">خط سميك فاخر (3px Solid)</option>
                </select>
              </div>

              <div>
                <label className="text-xs font-black text-slate-700 dark:text-slate-300 block mb-1.5 flex items-center gap-1.5">
                  <ImageIcon size={14} className="text-amber-500" />
                  <span>معالجة شعار المحل بالفاتورة:</span>
                </label>
                <select
                  value={thermalContrast}
                  onChange={(e) => applyPatch({ thermalLogoContrast: e.target.value as any })}
                  className="w-full p-2.5 bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 font-bold text-xs focus:border-amber-500 outline-none text-slate-900 dark:text-white"
                >
                  <option value="high_contrast">أبيض وأسود عالي التباين (أفضل نقاء للحراري)</option>
                  <option value="grayscale">تدرج رمادي ناعم (Grayscale)</option>
                  <option value="standard">الألوان الأصلية</option>
                </select>
              </div>

              <div className="md:col-span-2">
                <label className="w-full flex items-center gap-2.5 p-2.5 bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={thermalShowQr}
                    onChange={(e) => {
                      playClick();
                      hapticImpactLight();
                      applyPatch({ thermalShowQr: e.target.checked });
                    }}
                    className="w-4 h-4 text-amber-500 rounded border-slate-300 focus:ring-amber-400 shrink-0"
                  />
                  <QrCode size={15} className="text-amber-500 shrink-0" />
                  <span className="text-xs font-bold text-slate-800 dark:text-slate-200">
                    إظهار رمز QR أسفل الفاتورة الحرارية وبون المشير
                  </span>
                </label>
              </div>
            </div>

            {/* Live Thermal Preview */}
            <div className="p-3.5 bg-gradient-to-br from-amber-500/10 via-amber-500/5 to-transparent dark:bg-slate-800/90 rounded-2xl border border-amber-300 dark:border-amber-800/80 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-black text-amber-800 dark:text-amber-300 flex items-center gap-1.5">
                  <Sparkles size={14} className="text-amber-500 shrink-0" />
                  <span>معاينة حية للفاتورة الحرارية (Thermal Preview)</span>
                </div>
                <div className="text-[10px] text-slate-500 dark:text-slate-400">
                  هامش جانبي {thermalMargin === "0mm" ? "بدون" : thermalMargin} · تغذية سفلية{" "}
                  {Number(formData.escposFeedMargin ?? 3)} مم
                </div>
              </div>

              <div className="flex items-center justify-center p-3 bg-slate-100 dark:bg-slate-950 rounded-xl border border-slate-200 dark:border-slate-800">
                <div
                  className="bg-white text-slate-900 shadow-md rounded-md text-right transition-all duration-200"
                  style={{
                    width:
                      (formData.defaultThermalPaperSize || formData.defaultPaperSize) === "80mm"
                        ? "260px"
                        : "212px",
                    paddingLeft: `${parseInt(thermalMargin, 10) * 2.2 || 0}px`,
                    paddingRight: `${parseInt(thermalMargin, 10) * 2.2 || 0}px`,
                    paddingTop: "10px",
                    paddingBottom: `${Math.max(8, Number(formData.escposFeedMargin ?? 3) * 1.5)}px`,
                    fontFamily: resolveFontFamily(thermalFont),
                    fontWeight: resolveFontWeight(thermalWeight),
                    fontSize:
                      thermalSize === "compact"
                        ? "11px"
                        : thermalSize === "large"
                        ? "15px"
                        : thermalSize === "xlarge"
                        ? "17px"
                        : "13px",
                  }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <div className="font-black text-[1.15em]">
                        {formData.printHeader || formData.appName || "أتيليه أندرو"}
                      </div>
                      <div className="text-[0.8em] text-slate-500" dir="ltr">
                        {shapeDigitsText(
                          formData.shopPhone || "01000000000",
                          getActiveDigitStyle(formData.numberFormatStyle)
                        )}
                      </div>
                    </div>
                    <div
                      className="w-7 h-7 shrink-0"
                      style={{
                        filter:
                          thermalContrast === "high_contrast"
                            ? "contrast(130%)"
                            : thermalContrast === "grayscale"
                            ? "grayscale(100%) contrast(110%)"
                            : "none",
                      }}
                    >
                      <Logo src={formData.logo} variant="print" className="w-full h-full object-contain" />
                    </div>
                  </div>
                  <div
                    className="my-2 w-full"
                    style={{
                      borderTop:
                        thermalDivider === "1px_solid"
                          ? "1px solid #000"
                          : thermalDivider === "2px_dashed"
                          ? "2px dashed #000"
                          : thermalDivider === "2px_solid"
                          ? "2px solid #000"
                          : thermalDivider === "3px_solid"
                          ? "3px solid #000"
                          : "1px dashed #000",
                    }}
                  />
                  <div className="space-y-1.5">
                    <div className="flex justify-between">
                      <span>تفصيل بدلة كاملة</span>
                      <span>
                        {shapeDigitsText("1,400", getActiveDigitStyle(formData.numberFormatStyle))} ج.م
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span>تعديل مقاس بنطلون</span>
                      <span>
                        {shapeDigitsText("150", getActiveDigitStyle(formData.numberFormatStyle))} ج.م
                      </span>
                    </div>
                  </div>
                  <div
                    className="my-2 w-full"
                    style={{
                      borderTop:
                        thermalDivider === "1px_solid"
                          ? "1px solid #000"
                          : thermalDivider === "2px_dashed"
                          ? "2px dashed #000"
                          : thermalDivider === "2px_solid"
                          ? "2px solid #000"
                          : thermalDivider === "3px_solid"
                          ? "3px solid #000"
                          : "1px dashed #000",
                    }}
                  />
                  <div className="flex justify-between font-black text-[1.08em]">
                    <span>الإجمالي:</span>
                    <span>
                      {shapeDigitsText("1,550", getActiveDigitStyle(formData.numberFormatStyle))} ج.م
                    </span>
                  </div>
                  {thermalShowQr && (
                    <div className="mt-2 pt-1 flex flex-col items-center justify-center">
                      {liveThermalQrUrl ? (
                        <img
                          src={liveThermalQrUrl}
                          alt="QR"
                          className="w-11 h-11 object-contain bg-white"
                        />
                      ) : (
                        <div className="w-10 h-10 border border-slate-300 rounded flex items-center justify-center bg-white">
                          <QrCode size={24} className="text-slate-900" />
                        </div>
                      )}
                    </div>
                  )}
                  <div className="text-center text-[0.78em] text-slate-600 mt-1.5">
                    {formData.printFooter || "شكراً لتعاملكم معنا"}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* TAB 3: A4 / A5 DOCUMENTS (Only real active CSS controls)              */}
      {/* ===================================================================== */}
      {activeTab === "a4a5" && (
        <div className="space-y-6 animate-fade-in">
          <div className="p-4 bg-amber-50/50 dark:bg-amber-950/20 rounded-2xl border border-amber-200/80 dark:border-amber-900/50 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2.5 border-b border-amber-200/70 dark:border-amber-800/50">
              <div className="flex items-center gap-2">
                <div className="p-1.5 bg-amber-500 text-white rounded-lg shadow-2xs">
                  <Ruler size={16} />
                </div>
                <div>
                  <h5 className="text-xs font-black text-slate-800 dark:text-white">
                    قياسات ورق المستندات والتقارير (Document Paper Size)
                  </h5>
                  <p className="text-[10px] text-slate-500 dark:text-slate-400">
                    المقاس الافتراضي لنافذة التقارير، كروت المقاسات، وأوامر الشغل
                  </p>
                </div>
              </div>
              <span className="text-[11px] font-black text-amber-700 dark:text-amber-400 self-start sm:self-auto">
                المقاس المعتمد:{" "}
                {formData.defaultDocumentPaperSize ||
                  localStorage.getItem("andrew_default_paper_document") ||
                  "A4"}
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {[
                { id: "A4", label: "A4 (ورق قياسي)", desc: "كارت المقاسات والتقارير" },
                { id: "A5", label: "A5 (نصف صفحة)", desc: "أمر تشغيل / إيصال معمل" },
                { id: "custom", label: "مقاس مخصص", desc: "أبعاد حرة للورق" },
              ].map((paper) => {
                const current =
                  formData.defaultDocumentPaperSize ||
                  localStorage.getItem("andrew_default_paper_document") ||
                  "A4";
                const isSelected = current === paper.id;
                return (
                  <button
                    key={paper.id}
                    type="button"
                    onClick={() => {
                      hapticImpactLight();
                      playClick();
                      try {
                        localStorage.setItem("andrew_default_paper_document", paper.id);
                        localStorage.setItem("andrew_paper_size_cat_document", paper.id);
                        localStorage.setItem("andrew_paper_size_cat_invoice_sheet", paper.id);
                      } catch {}
                      savePaperSize("settings_default_doc", "document", paper.id as any, customDocW, customDocH);
                      applyPatch({ defaultDocumentPaperSize: paper.id });
                    }}
                    className={`p-2.5 rounded-xl border text-right transition active:scale-95 ${
                      isSelected
                        ? "bg-amber-500 text-white border-amber-500 font-black shadow-xs ring-2 ring-amber-300 dark:ring-amber-900"
                        : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 font-bold hover:border-amber-400"
                    }`}
                  >
                    <div className="text-xs font-black">{paper.label}</div>
                    <div
                      className={`text-[9.5px] ${
                        isSelected ? "text-amber-100" : "text-slate-400"
                      }`}
                    >
                      {paper.desc}
                    </div>
                  </button>
                );
              })}
            </div>

            {(formData.defaultDocumentPaperSize === "custom" ||
              localStorage.getItem("andrew_default_paper_document") === "custom") && (
              <div className="grid grid-cols-2 gap-2.5 pt-2 border-t border-amber-200/70 dark:border-amber-800/50 bg-white/70 dark:bg-slate-900/60 p-3 rounded-xl">
                <div>
                  <label className="text-[11px] font-bold text-slate-700 dark:text-slate-300 block mb-1">
                    عرض المستند (مم):
                  </label>
                  <input
                    type="number"
                    min="80"
                    max="300"
                    value={customDocW}
                    onChange={(e) => {
                      const val = e.target.value;
                      setCustomDocW(val);
                      const safeW = val || "210";
                      try {
                        localStorage.setItem("andrew_custom_w_cat_document", safeW);
                        localStorage.setItem("andrew_custom_w_cat_invoice_sheet", safeW);
                      } catch {}
                      savePaperSize("settings_default_doc", "document", "custom", safeW, customDocH || "297");
                    }}
                    className="w-full p-2 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl text-xs font-bold focus:border-amber-500 outline-none"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-bold text-slate-700 dark:text-slate-300 block mb-1">
                    ارتفاع المستند (مم):
                  </label>
                  <input
                    type="number"
                    min="100"
                    max="420"
                    value={customDocH}
                    onChange={(e) => {
                      const val = e.target.value;
                      setCustomDocH(val);
                      const safeH = val || "297";
                      try {
                        localStorage.setItem("andrew_custom_h_cat_document", safeH);
                        localStorage.setItem("andrew_custom_h_cat_invoice_sheet", safeH);
                      } catch {}
                      savePaperSize("settings_default_doc", "document", "custom", customDocW || "210", safeH);
                    }}
                    className="w-full p-2 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl text-xs font-bold focus:border-amber-500 outline-none"
                  />
                </div>
              </div>
            )}
          </div>

          <div className="p-4 bg-slate-50 dark:bg-slate-900/60 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-4">
            <div className="flex items-center gap-2 pb-2.5 border-b border-slate-200/80 dark:border-slate-800">
              <div className="p-1.5 bg-amber-500/10 text-amber-600 dark:text-amber-400 rounded-lg">
                <Sliders size={16} />
              </div>
              <div>
                <h5 className="text-xs font-black text-slate-800 dark:text-white">
                  تخصيص الخطوط والهوامش وحدود جداول المستندات
                </h5>
                <p className="text-[10px] text-slate-400">
                  تنسيق فعلي يطبّق مباشرة على تقارير A4 و A5 وكروت المقاسات عند الطباعة
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <TypographyStyleSection
                fontFamilyLabel="نوع خط مستندات A4 و A5:"
                fontFamily={a4a5Font}
                onFontFamilyChange={(val) => applyPatch({ a4a5FontFamily: val as any })}
                fontSizeLabel="حجم نصوص الجداول والمحتوى:"
                fontSize={a4a5Size}
                fontSizeOptions={[
                  { id: "small", label: "صغير (11.5px)" },
                  { id: "medium", label: "قياسي (13px)" },
                  { id: "large", label: "كبير (15px)" },
                  { id: "xlarge", label: "ضخم (17px)" },
                ]}
                onFontSizeChange={(val) => applyPatch({ a4a5FontSize: val as any })}
                fontWeightLabel="سمك الخط العام:"
                fontWeight={a4a5Weight}
                fontWeightOptions={[
                  { id: "normal", label: "عادي (500)" },
                  { id: "bold", label: "عريض (700)" },
                  { id: "black", label: "فائق العرض (900)" },
                ]}
                onFontWeightChange={(val) => applyPatch({ a4a5FontWeight: val as any })}
                marginLabel="هوامش صفحات المستندات (Page Margins):"
                marginValue={a4a5Margin}
                marginOptions={[
                  { id: "0mm", label: "بدون (0 مم)" },
                  { id: "5mm", label: "ضيقة (5 مم)" },
                  { id: "10mm", label: "قياسية (10 مم)" },
                  { id: "15mm", label: "واسعة (15 مم)" },
                  { id: "20mm", label: "عريضة (20 مم)" },
                ]}
                onMarginChange={(val) => applyPatch({ a4a5SideMargins: val as any })}
              />

              <div className="md:col-span-2">
                <label className="text-xs font-black text-slate-700 dark:text-slate-300 block mb-1.5">
                  سمك ونمط خطوط الجداول (Table Borders):
                </label>
                <select
                  value={a4a5Border}
                  onChange={(e) => applyPatch({ a4a5BorderThickness: e.target.value as any })}
                  className="w-full p-2.5 bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 font-bold text-xs focus:border-amber-500 outline-none text-slate-900 dark:text-white"
                >
                  <option value="thin_1px">خطوط رفيعة كلاسيكية (1px Grid)</option>
                  <option value="medium_2px">خطوط متوسطة بارزة (2px Solid)</option>
                  <option value="thick_3px">خطوط سميكة واضحة (3px Solid)</option>
                  <option value="borderless">تصميم نظيف بدون خطوط خارجية</option>
                </select>
              </div>
            </div>

            {/* Live A4/A5 Document Preview (1:1 with real CSS) */}
            <div className="p-3.5 bg-gradient-to-br from-amber-500/10 via-amber-500/5 to-transparent dark:bg-slate-800/90 rounded-2xl border border-amber-300 dark:border-amber-800/80 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-black text-amber-800 dark:text-amber-300 flex items-center gap-1.5">
                  <Sparkles size={14} className="text-amber-500 shrink-0" />
                  <span>معاينة حية لتنسيق المستند ({formData.defaultDocumentPaperSize || "A4"})</span>
                </div>
                <div className="text-[10px] text-slate-500 dark:text-slate-400">
                  هامش الصفحة {a4a5Margin}
                </div>
              </div>

              <div className="flex items-center justify-center p-3 bg-slate-100 dark:bg-slate-950 rounded-xl border border-slate-200 dark:border-slate-800">
                <div
                  className="relative w-full max-w-sm bg-white text-slate-900 shadow-md rounded-md text-right overflow-hidden transition-all duration-200"
                  style={{
                    padding: `${(() => {
                      const parsed = parseInt(a4a5Margin, 10);
                      return Number.isNaN(parsed) ? 10 : Math.max(0, parsed);
                    })()}px`,
                    fontFamily: resolveFontFamily(a4a5Font),
                    fontWeight: resolveFontWeight(a4a5Weight),
                    fontSize:
                      a4a5Size === "small"
                        ? "11.5px"
                        : a4a5Size === "large"
                        ? "15px"
                        : a4a5Size === "xlarge"
                        ? "17px"
                        : "13px",
                  }}
                >
                  <div className="flex items-center justify-between pb-2 mb-2 border-b-2 border-slate-800">
                    <div>
                      <div className="font-black text-[1.15em]">
                        {formData.printHeader || formData.appName || "أتيليه أندرو"}
                      </div>
                      <div className="text-[0.8em] text-slate-500">كارت مقاسات وأمر شغل</div>
                    </div>
                    <div className="w-7 h-7 shrink-0">
                      <Logo src={formData.logo} variant="print" className="w-full h-full object-contain" />
                    </div>
                  </div>

                  <table
                    className="w-full border-collapse text-[0.92em]"
                    style={{
                      border:
                        a4a5Border === "borderless"
                          ? "none"
                          : a4a5Border === "thick_3px"
                          ? "3px solid #000"
                          : a4a5Border === "medium_2px"
                          ? "2px solid #000"
                          : "1px solid #000",
                    }}
                  >
                    <thead>
                      <tr className="bg-slate-100">
                        <th
                          className={`p-1.5 text-right ${
                            a4a5Border === "borderless"
                              ? "border-b border-slate-800"
                              : "border border-slate-400"
                          }`}
                        >
                          البند
                        </th>
                        <th
                          className={`p-1.5 text-right ${
                            a4a5Border === "borderless"
                              ? "border-b border-slate-800"
                              : "border border-slate-400"
                          }`}
                        >
                          المقاس / القيمة
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr>
                        <td
                          className={`p-1.5 ${
                            a4a5Border === "borderless"
                              ? "border-b border-slate-800"
                              : "border border-slate-300"
                          }`}
                        >
                          طول الصدر / الكتف
                        </td>
                        <td
                          className={`p-1.5 ${
                            a4a5Border === "borderless"
                              ? "border-b border-slate-800"
                              : "border border-slate-300"
                          }`}
                        >
                          {shapeDigitsText("48 سم", getActiveDigitStyle(formData.numberFormatStyle))}
                        </td>
                      </tr>
                      <tr>
                        <td
                          className={`p-1.5 ${
                            a4a5Border === "borderless"
                              ? "border-b border-slate-800"
                              : "border border-slate-300"
                          }`}
                        >
                          محيط الوسط
                        </td>
                        <td
                          className={`p-1.5 ${
                            a4a5Border === "borderless"
                              ? "border-b border-slate-800"
                              : "border border-slate-300"
                          }`}
                        >
                          {shapeDigitsText("82 سم", getActiveDigitStyle(formData.numberFormatStyle))}
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* TAB 4: BARCODE SCANNERS & HARDWARE                                    */}
      {/* ===================================================================== */}
      {activeTab === "scanners" && (
        <div className="space-y-6 animate-fade-in">
          <div className="p-4 bg-amber-50/50 dark:bg-amber-950/10 border border-amber-200/40 dark:border-amber-800/30 rounded-2xl">
            <h5 className="font-black text-xs text-amber-800 dark:text-amber-400 flex items-center gap-1.5 mb-1">
              <Scan size={14} />
              <span>إعدادات أجهزة مسح الباركود (السلكية واللاسلكية والكاميرا)</span>
            </h5>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
              تهيئة ماسحات الباركود السلكية (USB HID, RS232/COM, OTG) واللاسلكية (Bluetooth HID/BLE, 2.4GHz RF) وكاميرا الجهاز مع المعايرة المباشرة.
            </p>
          </div>

          {/* Wired & Wireless Connection Profile */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div>
              <label className="text-xs font-black text-slate-700 dark:text-slate-300 block mb-1.5 flex items-center gap-1.5">
                <Scan size={14} className="text-amber-500" />
                <span>فئة توصيل الماسح (سلكي/لاسلكي):</span>
              </label>
              <select
                value={formData.scannerConnectionProfile || "all"}
                onChange={(e) => {
                  const profile = e.target.value as NonNullable<AppSettings["scannerConnectionProfile"]>;
                  const mappedMode: AppSettings["barcodeScannerType"] =
                    profile === "camera_wireless"
                      ? "camera"
                      : profile === "usb_serial_wired" || profile === "bt_ble_wireless"
                        ? "direct"
                        : "all";
                  applyPatch({
                    scannerConnectionProfile: profile,
                    barcodeScannerType: mappedMode,
                  });
                }}
                className="w-full p-2.5 bg-slate-50 dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700 font-bold text-xs focus:border-amber-500 outline-none text-slate-900 dark:text-white"
              >
                <option value="all">الكل (سلكي + لاسلكي + كاميرا)</option>
                <option value="usb_hid_wired">سلكي USB (HID / لوحة مفاتيح)</option>
                <option value="usb_serial_wired">سلكي RS232 / USB-Serial (COM)</option>
                <option value="rf_24g_wireless">لاسلكي 2.4GHz (USB Dongle)</option>
                <option value="bt_hid_wireless">بلوتوث لاسلكي (Bluetooth HID)</option>
                <option value="bt_ble_wireless">بلوتوث لاسلكي مباشر (BLE GATT)</option>
                <option value="camera_wireless">كاميرا الهاتف / الويب فقط</option>
              </select>
            </div>

            <div>
              <label className="text-xs font-black text-slate-700 dark:text-slate-300 block mb-1.5 flex items-center gap-1.5">
                <Cpu size={14} className="text-amber-500" />
                <span>وضع استقبال القراءة:</span>
              </label>
              <select
                value={formData.barcodeScannerType || "all"}
                onChange={(e) => applyPatch({ barcodeScannerType: e.target.value as any })}
                className="w-full p-2.5 bg-slate-50 dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700 font-bold text-xs focus:border-amber-500 outline-none text-slate-900 dark:text-white"
              >
                <option value="all">شامل (USB / بلوتوث / COM + كاميرا)</option>
                <option value="keyboard">لوحة مفاتيح (Keyboard Wedge)</option>
                <option value="direct">منفذ مباشر (COM / WebHID / BLE)</option>
                <option value="camera">كاميرا الجهاز فقط (Camera Scan)</option>
              </select>
            </div>

            <div>
              <label className="text-xs font-black text-slate-700 dark:text-slate-300 block mb-1.5 flex items-center gap-1.5">
                <Type size={14} className="text-amber-500" />
                <span>بادئة الكود (Scanner Prefix):</span>
              </label>
              <input
                type="text"
                dir="ltr"
                value={formData.barcodeScannerPrefix || ""}
                onChange={(e) => applyPatch({ barcodeScannerPrefix: e.target.value })}
                placeholder="اختياري (مثال: #)"
                className="w-full p-2.5 bg-slate-50 dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700 font-bold text-xs focus:border-amber-500 outline-none text-slate-900 dark:text-white"
              />
            </div>

            <div>
              <label className="text-xs font-black text-slate-700 dark:text-slate-300 block mb-1.5 flex items-center gap-1.5">
                <SlidersHorizontal size={14} className="text-amber-500" />
                <span>لاحقة ختام المسح (Suffix):</span>
              </label>
              <select
                value={formData.barcodeScannerSuffix || "Enter"}
                onChange={(e) => applyPatch({ barcodeScannerSuffix: e.target.value })}
                className="w-full p-2.5 bg-slate-50 dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700 font-bold text-xs focus:border-amber-500 outline-none text-slate-900 dark:text-white"
              >
                <option value="Enter">مفتاح إدخال تلقائي (Enter Key)</option>
                <option value="Tab">مفتاح الانتقال (Tab Key)</option>
                <option value="None">بدون لاحقة (None)</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
            <label className="flex items-center gap-2.5 p-3.5 bg-slate-50 dark:bg-slate-900/60 rounded-2xl border border-slate-200 dark:border-slate-800 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={formData.barcodeArabicNormalization !== false}
                onChange={(e) => {
                  playClick();
                  applyPatch({ barcodeArabicNormalization: e.target.checked });
                }}
                className="w-4 h-4 text-amber-500 rounded border-slate-300 focus:ring-amber-400 shrink-0"
              />
              <div>
                <div className="text-xs font-bold text-slate-800 dark:text-slate-200">
                  تطبيع الأرقام ولوحة المفاتيح العربية تلقائياً عند المسح
                </div>
                <div className="text-[10px] text-slate-400">
                  يصحّح قراءة الماسح تلقائياً حتى لو كانت لغة النظام عربية (يحول ٠-٩ والحروف للوضع القياسي).
                </div>
              </div>
            </label>

            {/* Direct Wired (COM/HID) & Wireless (BLE GATT / 2.4GHz RF) Scanner Pairing */}
            <div className="p-3.5 bg-slate-50 dark:bg-slate-900/60 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-black text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                  <Usb size={14} className="text-amber-500" />
                  <span>ربط مباشر (سلكي COM/USB HID أو لاسلكي BLE/2.4GHz):</span>
                </span>
                <span
                  className={`text-[10px] font-bold px-2 py-0.5 rounded-lg ${
                    hwStatus.serialConnected || hwStatus.hidConnected || hwStatus.bleConnected
                      ? "bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300"
                      : "bg-slate-200 dark:bg-slate-800 text-slate-500"
                  }`}
                >
                  {hwStatus.bleConnected
                    ? hwStatus.bleDeviceName || "BLE متصل"
                    : hwStatus.serialConnected
                      ? "Serial COM متصل"
                      : hwStatus.hidConnected
                        ? hwStatus.hidDeviceName || "USB HID متصل"
                        : formData.barcodeScannerBleName
                          ? `محفوظ: ${formData.barcodeScannerBleName}`
                          : "وضع لوحة المفاتيح نشط"}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="flex items-center gap-1.5">
                  <span className="text-[10px] font-bold text-slate-500">COM Baud:</span>
                  <select
                    value={String(formData.barcodeScannerBaudRate || 9600)}
                    onChange={(e) =>
                      applyPatch({ barcodeScannerBaudRate: Number(e.target.value) || 9600 })
                    }
                    className="px-2 py-1 bg-white dark:bg-slate-800 rounded-lg border border-slate-200 dark:border-slate-700 font-mono text-[11px] font-bold text-slate-800 dark:text-white outline-none"
                  >
                    {[9600, 19200, 38400, 57600, 115200].map((rate) => (
                      <option key={rate} value={rate}>
                        {rate}
                      </option>
                    ))}
                  </select>
                </div>

                <button
                  type="button"
                  disabled={!serialApiSupported}
                  onClick={async () => {
                    playClick();
                    const res = await connectDirectSerialScanner(
                      formData.barcodeScannerBaudRate || 9600
                    );
                    if (res.success) {
                      setHwFeedback("تم الاتصال بقارئ الباركود عبر منفذ Serial / COM.");
                    } else if (res.error !== "CANCELLED") {
                      setHwFeedback(res.error || "تعذر الاتصال بمنفذ Serial.");
                    }
                  }}
                  className="px-2.5 py-1.5 bg-amber-500 hover:bg-amber-600 disabled:opacity-50 text-white rounded-xl text-[11px] font-bold transition whitespace-nowrap"
                >
                  {serialApiSupported ? "ربط COM / Serial" : "Serial غير مدعوم"}
                </button>

                <button
                  type="button"
                  disabled={!hidApiSupported}
                  onClick={async () => {
                    playClick();
                    const res = await connectDirectHidScanner();
                    if (res.success) {
                      setHwFeedback(`تم الاتصال بقارئ USB HID / 2.4GHz (${res.deviceName || "POS"}).`);
                    } else if (res.error !== "CANCELLED") {
                      setHwFeedback(res.error || "تعذر الاتصال بقارئ USB HID.");
                    }
                  }}
                  className="px-2.5 py-1.5 bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-white rounded-xl text-[11px] font-bold transition whitespace-nowrap"
                >
                  {hidApiSupported ? "ربط USB HID / 2.4GHz" : "HID غير مدعوم"}
                </button>

                <button
                  type="button"
                  disabled={!bleScannerSupported}
                  onClick={async () => {
                    playClick();
                    const res = await connectDirectBleScanner();
                    if (res.success) {
                      applyPatch({ barcodeScannerBleName: res.deviceName || "قارئ BLE" });
                      setHwFeedback(`تم ربط الماسح اللاسلكي عبر بلوتوث (${res.deviceName || "BLE"}).`);
                    } else if (res.error !== "CANCELLED") {
                      setHwFeedback(res.error || "تعذر الاتصال بماسح البلوتوث BLE.");
                    }
                  }}
                  className="px-2.5 py-1.5 bg-amber-100 hover:bg-amber-200 dark:bg-amber-950/50 dark:hover:bg-amber-900/60 disabled:opacity-50 text-amber-900 dark:text-amber-300 border border-amber-300 dark:border-amber-800 rounded-xl text-[11px] font-bold transition flex items-center gap-1 whitespace-nowrap"
                >
                  <Bluetooth size={12} />
                  <span>{bleScannerSupported ? "ربط بلوتوث BLE" : "BLE غير مدعوم"}</span>
                </button>

                {(hwStatus.serialConnected || hwStatus.hidConnected || hwStatus.bleConnected) && (
                  <button
                    type="button"
                    onClick={async () => {
                      playClick();
                      await disconnectHardwareScanners();
                      setHwFeedback("تم قطع الاتصال بالمنفذ المباشر.");
                    }}
                    className="px-2.5 py-1.5 bg-rose-100 hover:bg-rose-200 text-rose-700 rounded-xl text-[11px] font-bold transition flex items-center gap-1 whitespace-nowrap"
                  >
                    <Unplug size={12} />
                    <span>قطع الكل</span>
                  </button>
                )}
              </div>

              {hwFeedback && (
                <div className="text-[10px] font-bold text-amber-700 dark:text-amber-300">
                  {hwFeedback}
                </div>
              )}
            </div>
          </div>

          {/* Built-in Camera Scanner Settings */}
          <div className="p-4 bg-slate-50 dark:bg-slate-900/60 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-3">
            <h5 className="text-xs font-black text-slate-800 dark:text-white flex items-center gap-1.5">
              <Camera size={14} className="text-amber-500" />
              <span>إعدادات المسح الضوئي عبر كاميرا الجهاز:</span>
            </h5>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="text-[10.5px] font-bold text-slate-600 dark:text-slate-300 block mb-1">
                  العدسة المفضلة (Camera Lens):
                </label>
                <select
                  value={formData.cameraPreferredFacing || "environment"}
                  onChange={(e) => applyPatch({ cameraPreferredFacing: e.target.value as any })}
                  className="w-full p-2 bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-900 dark:text-white outline-none focus:border-amber-500"
                >
                  <option value="environment">الكاميرا الخلفية (موصى به)</option>
                  <option value="user">الكاميرا الأمامية</option>
                </select>
              </div>

              <div>
                <label className="text-[10.5px] font-bold text-slate-600 dark:text-slate-300 block mb-1">
                  فلتر نوع الأكواد المقروءة:
                </label>
                <select
                  value={formData.cameraBarcodeFormatFilter || "all"}
                  onChange={(e) => applyPatch({ cameraBarcodeFormatFilter: e.target.value as any })}
                  className="w-full p-2 bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-900 dark:text-white outline-none focus:border-amber-500"
                >
                  <option value="all">الكل (QR + باركود خطي 1D)</option>
                  <option value="linear">باركود خطي فقط (Code128 / EAN)</option>
                  <option value="qr">رموز QR فقط</option>
                </select>
              </div>

              <div>
                <label className="text-[10.5px] font-bold text-slate-600 dark:text-slate-300 block mb-1">
                  التركيز التلقائي للعدسة (Autofocus):
                </label>
                <select
                  value={formData.cameraAutofocusMode || "continuous"}
                  onChange={(e) => applyPatch({ cameraAutofocusMode: e.target.value as any })}
                  className="w-full p-2 bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-900 dark:text-white outline-none focus:border-amber-500"
                >
                  <option value="continuous">تركيز مستمر تلقائي (Continuous)</option>
                  <option value="single">تركيز عند الفتح فقط</option>
                  <option value="manual">يدوي</option>
                </select>
              </div>
            </div>

            <div className="flex flex-wrap gap-3 pt-1">
              <label className="flex items-center gap-2 cursor-pointer select-none text-xs font-bold text-slate-700 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={formData.cameraAutoTorch === true}
                  onChange={(e) => applyPatch({ cameraAutoTorch: e.target.checked })}
                  className="w-4 h-4 text-amber-500 rounded border-slate-300"
                />
                <span>تشغيل الفلاش تلقائياً عند فتح الماسح</span>
              </label>

              <label className="flex items-center gap-2 cursor-pointer select-none text-xs font-bold text-slate-700 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={formData.cameraContinuousScan === true}
                  onChange={(e) => applyPatch({ cameraContinuousScan: e.target.checked })}
                  className="w-4 h-4 text-amber-500 rounded border-slate-300"
                />
                <span>وضع المسح المتواصل السريع</span>
              </label>
            </div>
          </div>

          {/* Real Scanner Test Input Box */}
          <div className="bg-slate-50 dark:bg-slate-900/60 p-4 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-3">
            <div>
              <h5 className="text-xs font-black text-slate-800 dark:text-white flex items-center gap-1.5">
                <Keyboard size={14} className="text-amber-500" />
                <span>صندوق اختبار قراءة الماسح الضوئي (Scanner Calibration):</span>
              </h5>
              <p className="text-[10px] text-slate-400 font-medium mt-0.5">
                ضع المؤشر هنا ثم امسح أي ملصق باركود بجهاز المسح للتحقق من سرعة الاستجابة والتطبيع التلقائي:
              </p>
            </div>

            <form onSubmit={handleScannerTestSubmit} className="flex gap-2">
              <input
                type="text"
                value={testBarcodeScanInput}
                onChange={(e) => setTestBarcodeScanInput(e.target.value)}
                placeholder="اضغط هنا ثم امسح الكود بالماسح الضوئي..."
                className="flex-1 p-2.5 bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold focus:border-amber-500 focus:ring-1 focus:ring-amber-500 outline-none text-slate-900 dark:text-white"
              />
              <button
                type="submit"
                className="px-4 py-2 bg-amber-500 hover:bg-amber-600 text-white rounded-xl text-xs font-black transition active:scale-95 shadow-2xs"
              >
                فحص القراءة
              </button>
            </form>

            {scanTestSuccess && lastScannedCode && (
              <div className="p-3 bg-amber-500/10 text-amber-700 dark:text-amber-400 rounded-xl border border-amber-500/20 text-xs font-black flex items-center gap-2 animate-bounce-short">
                <CheckCircle2 size={15} />
                <span>تم الكشف عن قراءة صحيحة: [ {lastScannedCode} ]</span>
              </div>
            )}

            {!scanTestSuccess && lastScannedCode && (
              <div className="p-2 text-[11px] text-slate-500 dark:text-slate-400 font-medium flex items-center gap-1.5">
                <span>آخر كود تم مسحه بنجاح: </span>
                <span className="font-bold text-slate-700 dark:text-slate-200 bg-slate-200 dark:bg-slate-800 px-2 py-0.5 rounded-md font-mono">
                  {lastScannedCode}
                </span>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default PrintDesignSettingsCard;
