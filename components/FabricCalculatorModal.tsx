import React, { useState, useMemo, useEffect } from "react";
import {
  X,
  Scissors,
  Ruler,
  Copy,
  Check,
  Printer,
  Plus,
  Trash2,
  ListOrdered,
  ShoppingBag,
  AlertCircle,
  Shirt,
  Briefcase,
  Layers,
  Shield,
  Bookmark,
  Share2,
  RotateCcw,
  Sparkles,
  ArrowLeft,
} from "lucide-react";
import { useBackButton } from "../hooks/useBackButton";
import { useAppStore } from "../store/useAppStore";
import { formatDigits, OrderType, OrderItem, Measurements } from "../types";
import { playClick, playSuccess, playConfirm } from "../services/audioService";
import {
  hapticImpactLight,
  hapticSelectionChanged,
  hapticNotificationSuccess,
} from "../services/hapticsService";
import {
  GarmentType,
  MeasurementUnit,
  PatternMatching,
  GARMENT_CONFIGS,
  BOLT_OPTIONS,
  calculateFabricRequirement,
  generateFabricSummaryText,
  generateCutListSummaryText,
  buildFabricEstimatePrintHtml,
  CutListItem,
  cmToInch,
  inchToCm,
} from "../services/fabricCalculatorService";
import PrintPreviewModal from "./PrintPreviewModal";

interface FabricCalculatorModalProps {
  isOpen: boolean;
  onClose: () => void;
  onCreateOrderFromCalculator?: (draft: {
    orderType: OrderType;
    piecesCount: number;
    measurementsNotes: string;
    measurements?: Partial<Measurements>;
    attachedItems?: OrderItem[];
    customerNotes?: string;
  }) => void;
}

const STORAGE_CUTLIST_KEY = "andrew_fabric_cut_list_v2";

export const FabricCalculatorModal: React.FC<FabricCalculatorModalProps> = ({
  isOpen,
  onClose,
  onCreateOrderFromCalculator,
}) => {
  const settings = useAppStore((state) => state.settings);
  const inventory = useAppStore((state) => state.inventory);
  const showDialog = useAppStore((state) => state.showDialog);
  const numStyle = settings.numberFormatStyle || "western";

  // State
  const [garmentType, setGarmentType] = useState<GarmentType>("trousers");
  const [unit, setUnit] = useState<MeasurementUnit>(
    settings.measurementUnit === "inch" ? "inch" : "cm"
  );
  const [lengthInput, setLengthInput] = useState<string>(() =>
    settings.measurementUnit === "inch" ? String(cmToInch(104)) : "104"
  );
  const [widthInput, setWidthInput] = useState<string>(() =>
    settings.measurementUnit === "inch" ? String(cmToInch(112)) : "112"
  );
  const [sleeveInput, setSleeveInput] = useState<string>("");
  const [quantity, setQuantity] = useState<number>(1);
  const [rollWidthCm, setRollWidthCm] = useState<number>(150);
  const [extraAllowanceCm, setExtraAllowanceCm] = useState<number>(15);
  const [patternMatching, setPatternMatching] = useState<PatternMatching>("none");
  const [shrinkagePercent, setShrinkagePercent] = useState<number>(0);
  const [includeLining, setIncludeLining] = useState<boolean>(false);
  const [manualPricePerMeter, setManualPricePerMeter] = useState<string>("");
  const [selectedInventoryId, setSelectedInventoryId] = useState<string>("");
  const [selectedPreset, setSelectedPreset] = useState<"M" | "L" | "XL" | "XXL" | "">("L");

  // Cut List & Batch state
  const [cutList, setCutList] = useState<CutListItem[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_CUTLIST_KEY);
      if (saved) return JSON.parse(saved);
    } catch {}
    return [];
  });
  const [activeTab, setActiveTab] = useState<"calculator" | "cutList">("calculator");
  const [copiedQuote, setCopiedQuote] = useState(false);
  const [copiedCutList, setCopiedCutList] = useState(false);
  const [printPreview, setPrintPreview] = useState<{
    isOpen: boolean;
    title: string;
    html: string;
  }>({ isOpen: false, title: "", html: "" });

  useBackButton(onClose, isOpen);

  // Sync cutlist to localStorage
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_CUTLIST_KEY, JSON.stringify(cutList));
    } catch {}
  }, [cutList]);

  // Available shop fabrics from inventory
  const fabricInventory = useMemo(() => {
    return (inventory || []).filter(
      (item) => !item.isDeleted && !item.isDisabled && item.category === "fabric"
    );
  }, [inventory]);

  const selectedInventoryItem = useMemo(() => {
    if (!selectedInventoryId) return null;
    return fabricInventory.find((item) => item.id === selectedInventoryId) || null;
  }, [fabricInventory, selectedInventoryId]);

  const gConfig = GARMENT_CONFIGS[garmentType];

  useEffect(() => {
    if (selectedInventoryItem) {
      setManualPricePerMeter(String(selectedInventoryItem.sellingPrice || 0));
    }
  }, [selectedInventoryItem]);

  // Handle switching units (auto convert numeric values)
  const handleUnitToggle = (newUnit: MeasurementUnit) => {
    if (newUnit === unit) return;
    playClick();
    hapticSelectionChanged();
    const l = parseFloat(lengthInput) || 0;
    const w = parseFloat(widthInput) || 0;
    const s = parseFloat(sleeveInput) || 0;

    if (newUnit === "inch") {
      if (l) setLengthInput(String(cmToInch(l)));
      if (w) setWidthInput(String(cmToInch(w)));
      if (s) setSleeveInput(String(cmToInch(s)));
    } else {
      if (l) setLengthInput(String(inchToCm(l)));
      if (w) setWidthInput(String(inchToCm(w)));
      if (s) setSleeveInput(String(inchToCm(s)));
    }
    setUnit(newUnit);
  };

  // Handle garment type switch
  const handleGarmentChange = (type: GarmentType) => {
    playClick();
    hapticSelectionChanged();
    setGarmentType(type);
    const targetConfig = GARMENT_CONFIGS[type];
    setExtraAllowanceCm(targetConfig.defaultExtraCm);
    setIncludeLining(targetConfig.hasLining);
    setSelectedPreset("L");

    const presetL = targetConfig.presets.L;
    if (unit === "inch") {
      setLengthInput(String(cmToInch(presetL.lengthCm)));
      setWidthInput(String(cmToInch(presetL.widthCm)));
      setSleeveInput(presetL.sleeveCm ? String(cmToInch(presetL.sleeveCm)) : "");
    } else {
      setLengthInput(String(presetL.lengthCm));
      setWidthInput(String(presetL.widthCm));
      setSleeveInput(presetL.sleeveCm ? String(presetL.sleeveCm) : "");
    }
  };

  // Apply Quick Preset (M, L, XL, XXL)
  const handleApplyPreset = (sizeKey: "M" | "L" | "XL" | "XXL") => {
    playClick();
    hapticImpactLight();
    setSelectedPreset(sizeKey);
    const preset = gConfig.presets[sizeKey];
    if (!preset) return;

    if (unit === "inch") {
      setLengthInput(String(cmToInch(preset.lengthCm)));
      setWidthInput(String(cmToInch(preset.widthCm)));
      setSleeveInput(preset.sleeveCm ? String(cmToInch(preset.sleeveCm)) : "");
    } else {
      setLengthInput(String(preset.lengthCm));
      setWidthInput(String(preset.widthCm));
      setSleeveInput(preset.sleeveCm ? String(preset.sleeveCm) : "");
    }
  };

  // Reset Calculator
  const handleReset = () => {
    playConfirm();
    hapticImpactLight();
    const targetConfig = GARMENT_CONFIGS[garmentType];
    const presetL = targetConfig.presets.L;
    setSelectedPreset("L");
    setQuantity(1);
    setRollWidthCm(150);
    setExtraAllowanceCm(targetConfig.defaultExtraCm);
    setPatternMatching("none");
    setShrinkagePercent(0);
    setIncludeLining(targetConfig.hasLining);
    setSelectedInventoryId("");
    setManualPricePerMeter("");
    if (unit === "inch") {
      setLengthInput(String(cmToInch(presetL.lengthCm)));
      setWidthInput(String(cmToInch(presetL.widthCm)));
      setSleeveInput(presetL.sleeveCm ? String(cmToInch(presetL.sleeveCm)) : "");
    } else {
      setLengthInput(String(presetL.lengthCm));
      setWidthInput(String(presetL.widthCm));
      setSleeveInput(presetL.sleeveCm ? String(presetL.sleeveCm) : "");
    }
  };

  // Live calculation
  const parsedLength = parseFloat(lengthInput) || 0;
  const parsedWidth = parseFloat(widthInput) || 0;
  const parsedSleeve = parseFloat(sleeveInput) || 0;
  const parsedPrice = parseFloat(manualPricePerMeter) || 0;

  const calculationResult = useMemo(() => {
    return calculateFabricRequirement({
      garmentType,
      unit,
      length: parsedLength,
      width: parsedWidth,
      sleeve: parsedSleeve,
      quantity,
      rollWidthCm,
      extraAllowanceCm,
      patternMatching,
      shrinkagePercent,
      includeLining,
      pricePerMeter: parsedPrice,
      fabricName: selectedInventoryItem?.name,
    });
  }, [
    garmentType,
    unit,
    parsedLength,
    parsedWidth,
    parsedSleeve,
    quantity,
    rollWidthCm,
    extraAllowanceCm,
    patternMatching,
    shrinkagePercent,
    includeLining,
    parsedPrice,
    selectedInventoryItem,
  ]);

  // Inventory availability validation
  const inventoryStockWarning = useMemo(() => {
    if (!selectedInventoryItem || !calculationResult.isValidDimensions) return null;
    const availableMeters = (selectedInventoryItem.instances || []).filter(
      (inst) => inst.status === "available"
    ).length;
    if (availableMeters > 0 && calculationResult.recommendedMeters > availableMeters) {
      return `تنبيه: الرصيد المتوفر بالمخزن (${formatDigits(availableMeters, numStyle)} متر) أقل من المطلوب (${formatDigits(calculationResult.recommendedMeters, numStyle)} متر)`;
    }
    return null;
  }, [selectedInventoryItem, calculationResult.recommendedMeters, calculationResult.isValidDimensions, numStyle]);

  // Add current to cut list
  const handleAddToCutList = () => {
    if (!calculationResult.isValidDimensions) {
      showDialog({
        title: "بيانات ناقصة",
        message: "يرجى إدخال الطول والعرض للقطعة قبل الإضافة لقائمة القص.",
        variant: "info",
      });
      return;
    }

    playSuccess();
    hapticNotificationSuccess();
    const unitLabel = unit === "inch" ? "بوصة" : "سم";
    const dimSummary = `${gConfig.lengthLabel}: ${formatDigits(parsedLength, numStyle)} ${unitLabel} · ${gConfig.widthLabel}: ${formatDigits(parsedWidth, numStyle)} ${unitLabel}${parsedSleeve ? ` · الكم: ${formatDigits(parsedSleeve, numStyle)} ${unitLabel}` : ""}`;

    const newItem: CutListItem = {
      id: `cut_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      name: `${gConfig.shortName} (${formatDigits(quantity, numStyle)} قطع)`,
      garmentType,
      quantity,
      dimensionsSummary: dimSummary,
      recommendedMeters: calculationResult.recommendedMeters,
      yards: calculationResult.yards,
      liningMeters: calculationResult.liningMeters,
      pricePerMeter: parsedPrice,
      totalCost: calculationResult.estimatedCost,
      fabricName: selectedInventoryItem?.name,
      rollWidthCm,
      createdAt: new Date().toISOString(),
    };

    setCutList((prev) => [newItem, ...prev]);
    showDialog({
      title: "تمت الإضافة",
      message: `تمت إضافة (${newItem.name}) بإجمالي ${formatDigits(newItem.recommendedMeters.toFixed(2), numStyle)} متر لقائمة القص.`,
      variant: "success",
    });
  };

  const handleRemoveCutItem = (id: string) => {
    playConfirm();
    hapticImpactLight();
    setCutList((prev) => prev.filter((item) => item.id !== id));
  };

  const handleClearCutList = () => {
    if (cutList.length === 0) return;
    playConfirm();
    hapticImpactLight();
    setCutList([]);
  };

  // Copy Quote / WhatsApp Text
  const handleCopyQuote = async () => {
    if (!calculationResult.isValidDimensions) {
      showDialog({
        title: "بيانات ناقصة",
        message: "يرجى إدخال الطول والعرض أولاً لحساب النتيجة قبل النسخ.",
        variant: "info",
      });
      return;
    }

    playClick();
    const text = generateFabricSummaryText(
      {
        garmentType,
        unit,
        length: parsedLength,
        width: parsedWidth,
        sleeve: parsedSleeve,
        quantity,
        rollWidthCm,
        extraAllowanceCm,
        patternMatching,
        shrinkagePercent,
        includeLining,
        pricePerMeter: parsedPrice,
        fabricName: selectedInventoryItem?.name,
      },
      calculationResult,
      numStyle,
      settings.appName || "مشغل الترزي"
    );

    try {
      await navigator.clipboard.writeText(text);
      setCopiedQuote(true);
      playSuccess();
      hapticNotificationSuccess();
      setTimeout(() => setCopiedQuote(false), 2400);
      showDialog({
        title: "تم النسخ",
        message: "تم نسخ ملخص أمتار القماش وتفاصيل الفصال للحافظة بنجاح.",
        variant: "success",
      });
    } catch {
      showDialog({
        title: "خطأ",
        message: "تعذر نسخ النص تلقائياً، يرجى المحاولة مرة أخرى.",
        variant: "danger",
      });
    }
  };

  // Share Quote (Web Share / Fallback Clipboard)
  const handleShareQuote = async () => {
    if (!calculationResult.isValidDimensions) {
      showDialog({
        title: "بيانات ناقصة",
        message: "يرجى إدخال الطول والعرض أولاً للمشاركة.",
        variant: "info",
      });
      return;
    }

    playClick();
    const text = generateFabricSummaryText(
      {
        garmentType,
        unit,
        length: parsedLength,
        width: parsedWidth,
        sleeve: parsedSleeve,
        quantity,
        rollWidthCm,
        extraAllowanceCm,
        patternMatching,
        shrinkagePercent,
        includeLining,
        pricePerMeter: parsedPrice,
        fabricName: selectedInventoryItem?.name,
      },
      calculationResult,
      numStyle,
      settings.appName || "مشغل الترزي"
    );

    if (typeof navigator !== "undefined" && navigator.share) {
      try {
        await navigator.share({
          title: `تقدير قماش - ${gConfig.shortName}`,
          text,
        });
        return;
      } catch (err: unknown) {
        const e = err as { name?: string };
        if (e?.name === "AbortError") return;
      }
    }

    await handleCopyQuote();
  };

  // Copy Batch Cut List Summary
  const handleCopyCutList = async () => {
    if (cutList.length === 0) return;
    playClick();
    const text = generateCutListSummaryText(
      cutList,
      numStyle,
      settings.appName || "مشغل الترزي"
    );
    try {
      await navigator.clipboard.writeText(text);
      setCopiedCutList(true);
      playSuccess();
      hapticNotificationSuccess();
      setTimeout(() => setCopiedCutList(false), 2400);
      showDialog({
        title: "تم نسخ الدفعة",
        message: "تم نسخ قائمة قطع القص وإجمالي الأمتار للحافظة.",
        variant: "success",
      });
    } catch {
      showDialog({
        title: "خطأ",
        message: "تعذر نسخ قائمة القص تلقائياً.",
        variant: "danger",
      });
    }
  };

  // Print Slip
  const handlePrintSlip = () => {
    playClick();
    const html = buildFabricEstimatePrintHtml(
      {
        garmentType,
        unit,
        length: parsedLength,
        width: parsedWidth,
        sleeve: parsedSleeve,
        quantity,
        rollWidthCm,
        extraAllowanceCm,
        patternMatching,
        shrinkagePercent,
        includeLining,
        pricePerMeter: parsedPrice,
        fabricName: selectedInventoryItem?.name,
      },
      calculationResult,
      cutList,
      settings.appName || "مشغل الترزي",
      settings.shopPhone || "",
      numStyle
    );

    setPrintPreview({
      isOpen: true,
      title: `كشف قص قماش - ${gConfig.shortName}`,
      html,
    });
  };

  // Direct conversion to new Order
  const handleCreateOrder = () => {
    if (!onCreateOrderFromCalculator) return;
    if (!calculationResult.isValidDimensions) {
      showDialog({
        title: "بيانات ناقصة",
        message: "يرجى إدخال الطول والعرض أولاً قبل إنشاء الطلب.",
        variant: "info",
      });
      return;
    }

    playClick();
    hapticImpactLight();

    // Map garment to OrderType
    let targetOrderType: OrderType = OrderType.TROUSERS;
    if (garmentType === "shirt" || garmentType === "thobe") {
      targetOrderType = OrderType.SHIRT;
    } else if (garmentType === "suit" || garmentType === "jacket" || garmentType === "vest") {
      targetOrderType = OrderType.SUIT;
    }

    // Match store measurementUnit when prefilling numerical fields
    const targetIsInch = settings.measurementUnit === "inch";
    const convertForOrder = (val: number): string => {
      if (!val || val <= 0) return "";
      if (unit === "cm" && targetIsInch) return String(cmToInch(val));
      if (unit === "inch" && !targetIsInch) return String(inchToCm(val));
      return String(val);
    };

    const measurements: Partial<Measurements> = {};
    if (garmentType === "trousers") {
      measurements.trousersLength = convertForOrder(parsedLength);
      measurements.hips = convertForOrder(parsedWidth);
    } else if (garmentType === "shirt" || garmentType === "thobe" || garmentType === "jacket" || garmentType === "vest") {
      measurements.shirtLength = convertForOrder(parsedLength);
      measurements.chest = convertForOrder(parsedWidth);
      if (parsedSleeve > 0) measurements.sleeve = convertForOrder(parsedSleeve);
    } else if (garmentType === "suit") {
      measurements.shirtLength = convertForOrder(parsedLength);
      measurements.chest = convertForOrder(parsedWidth);
      if (parsedSleeve > 0) measurements.sleeve = convertForOrder(parsedSleeve);
    }

    const unitLabel = unit === "inch" ? "بوصة" : "سم";
    const notesSummary = `[تم الاحتساب عبر حاسبة القماش]
القطعة: ${gConfig.name} (${formatDigits(quantity, numStyle)} قطع)
الأمتار المقدرة: ${formatDigits(calculationResult.recommendedMeters.toFixed(2), numStyle)} متر (${formatDigits(calculationResult.yards.toFixed(2), numStyle)} ياردة)
عرض التوب: ${formatDigits(rollWidthCm, numStyle)} سم · الطول: ${formatDigits(parsedLength, numStyle)} ${unitLabel} · العرض: ${formatDigits(parsedWidth, numStyle)} ${unitLabel}${parsedSleeve ? ` · الكم: ${formatDigits(parsedSleeve, numStyle)} ${unitLabel}` : ""}
${calculationResult.liningMeters > 0 ? `بطانة: ${formatDigits(calculationResult.liningMeters.toFixed(2), numStyle)} م\n` : ""}${selectedInventoryItem ? `القماش: ${selectedInventoryItem.name}\n` : ""}${calculationResult.boltFitNote}`;

    const attachedItems: OrderItem[] = [];
    if (selectedInventoryItem) {
      const firstBarcode =
        selectedInventoryItem.instances?.find((i) => i.status === "available")
          ?.barcode ||
        selectedInventoryItem.baseBarcodePrefix ||
        selectedInventoryItem.id;

      attachedItems.push({
        itemId: selectedInventoryItem.id,
        itemName: selectedInventoryItem.name,
        instanceBarcode: firstBarcode,
        price: selectedInventoryItem.sellingPrice || parsedPrice || 0,
        quantity: calculationResult.recommendedMeters,
      });
    }

    onClose();
    onCreateOrderFromCalculator({
      orderType: targetOrderType,
      piecesCount: quantity,
      measurementsNotes: notesSummary,
      measurements,
      attachedItems: attachedItems.length > 0 ? attachedItems : undefined,
      customerNotes: `تفصيل ${gConfig.shortName} - كمية قماش ${formatDigits(calculationResult.recommendedMeters.toFixed(2), numStyle)} م`,
    });
  };

  if (!isOpen) return null;

  const totalCutListMeters = cutList.reduce((acc, c) => acc + c.recommendedMeters, 0);
  const totalCutListCost = cutList.reduce((acc, c) => acc + c.totalCost, 0);

  return (
    <div className="fixed inset-0 bg-black/70 backdrop-blur-sm flex items-center justify-center z-[80] md:p-4 lg:p-6 animate-fade-in">
      <div className="bg-white dark:bg-slate-900 w-full h-full md:h-[90vh] md:max-w-5xl md:rounded-3xl shadow-2xl overflow-hidden flex flex-col relative border border-slate-200 dark:border-slate-800">
        {/* Header */}
        <header className="bg-slate-900 px-4 py-3.5 pt-[calc(0.875rem+env(safe-area-inset-top))] md:pt-3.5 flex justify-between items-center text-white shrink-0 border-b border-slate-800 z-20 gap-2">
          <div className="flex items-center gap-3 min-w-0">
            <div className="p-2.5 bg-amber-500/10 border border-amber-500/20 rounded-2xl text-amber-400 shrink-0">
              <Scissors size={22} />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 className="font-bold text-base md:text-lg truncate">حاسبة أمتار القماش وتخطيط التوب</h2>
                <span className="text-xs text-slate-400 hidden sm:inline shrink-0">
                  · دقة الخياطة والتفصيل
                </span>
              </div>
              <p className="text-xs text-slate-400 truncate">
                تقدير الأمتار حسب المقاسات وعرض التوب والنقشة
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {/* Reset */}
            <button
              onClick={handleReset}
              className="min-h-[44px] min-w-[44px] flex items-center justify-center bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white rounded-xl transition"
              title="إعادة ضبط القيم"
              aria-label="إعادة ضبط"
            >
              <RotateCcw size={17} />
            </button>

            {/* Cut List Toggle */}
            <button
              onClick={() => {
                playClick();
                setActiveTab(activeTab === "calculator" ? "cutList" : "calculator");
              }}
              className={`min-h-[44px] px-3 rounded-xl text-xs font-bold flex items-center gap-2 transition-all whitespace-nowrap ${
                activeTab === "cutList"
                  ? "bg-amber-500 text-slate-950 shadow-md shadow-amber-500/20"
                  : "bg-slate-800 text-slate-300 hover:text-white hover:bg-slate-700"
              }`}
              aria-label="قائمة قطع القص"
            >
              <ListOrdered size={16} />
              <span className="hidden sm:inline">قائمة القص</span>
              {cutList.length > 0 && (
                <span className="px-1.5 py-0.5 rounded-md text-[11px] font-bold tabular-nums bg-slate-950 text-amber-400 border border-amber-500/30">
                  {formatDigits(cutList.length, numStyle)}
                </span>
              )}
            </button>

            {/* Unit Switcher */}
            <div className="flex bg-slate-800 p-0.5 rounded-xl border border-slate-700">
              <button
                onClick={() => handleUnitToggle("cm")}
                className={`min-h-[40px] px-2.5 rounded-lg text-xs font-bold transition-all whitespace-nowrap ${
                  unit === "cm"
                    ? "bg-amber-500 text-slate-950 shadow-sm"
                    : "text-slate-400 hover:text-white"
                }`}
              >
                سم
              </button>
              <button
                onClick={() => handleUnitToggle("inch")}
                className={`min-h-[40px] px-2.5 rounded-lg text-xs font-bold transition-all whitespace-nowrap ${
                  unit === "inch"
                    ? "bg-amber-500 text-slate-950 shadow-sm"
                    : "text-slate-400 hover:text-white"
                }`}
              >
                بوصة
              </button>
            </div>

            {/* Close Button */}
            <button
              onClick={() => {
                playClick();
                onClose();
              }}
              className="min-h-[44px] min-w-[44px] flex items-center justify-center hover:bg-white/10 rounded-xl transition text-slate-400 hover:text-white"
              aria-label="إغلاق"
            >
              <X size={20} />
            </button>
          </div>
        </header>

        {/* Modal Body */}
        <div className="flex-1 overflow-y-auto bg-slate-50 dark:bg-slate-950">
          {activeTab === "cutList" ? (
            /* Cut List Batch View */
            <div className="p-4 md:p-6 max-w-4xl mx-auto space-y-6 animate-fade-in">
              <div className="flex flex-wrap items-center justify-between gap-4 bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm">
                <div>
                  <h3 className="font-bold text-slate-900 dark:text-white text-base">
                    دفعة قطع القص المجمعة ({formatDigits(cutList.length, numStyle)} قطعة)
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    إجمالي الأمتار المطلوبة لشراء القماش والبدء بالفصال
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    onClick={handleCopyCutList}
                    disabled={cutList.length === 0}
                    className="min-h-[44px] px-3.5 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 disabled:opacity-40 text-slate-800 dark:text-slate-200 rounded-xl text-xs font-bold flex items-center gap-1.5 transition whitespace-nowrap"
                  >
                    {copiedCutList ? <Check size={15} className="text-emerald-500" /> : <Copy size={15} />}
                    {copiedCutList ? "تم النسخ" : "نسخ الدفعة"}
                  </button>
                  <button
                    onClick={handlePrintSlip}
                    disabled={cutList.length === 0}
                    className="min-h-[44px] px-4 bg-slate-900 hover:bg-slate-800 dark:bg-white dark:hover:bg-slate-100 dark:text-slate-900 disabled:opacity-40 text-white rounded-xl text-xs font-bold flex items-center gap-2 transition whitespace-nowrap"
                  >
                    <Printer size={16} /> طباعة الكشف
                  </button>
                  <button
                    onClick={handleClearCutList}
                    disabled={cutList.length === 0}
                    className="min-h-[44px] px-3.5 bg-red-500/10 hover:bg-red-500/20 disabled:opacity-40 text-red-600 dark:text-red-400 rounded-xl text-xs font-bold flex items-center gap-1.5 transition whitespace-nowrap"
                  >
                    <Trash2 size={15} /> إفراغ الدفعة
                  </button>
                </div>
              </div>

              {/* Aggregation Summary Cards */}
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm">
                  <span className="text-xs text-slate-500 dark:text-slate-400 block font-medium">
                    إجمالي الأمتار
                  </span>
                  <div className="text-2xl font-black text-emerald-600 dark:text-emerald-400 mt-1 tabular-nums">
                    {formatDigits(totalCutListMeters.toFixed(2), numStyle)}
                    <span className="text-xs font-bold text-slate-500 mr-1">م</span>
                  </div>
                </div>

                <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm">
                  <span className="text-xs text-slate-500 dark:text-slate-400 block font-medium">
                    المعادل بالياردة
                  </span>
                  <div className="text-2xl font-black text-blue-600 dark:text-blue-400 mt-1 tabular-nums">
                    {formatDigits((totalCutListMeters * 1.09361).toFixed(2), numStyle)}
                    <span className="text-xs font-bold text-slate-500 mr-1">ياردة</span>
                  </div>
                </div>

                <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm">
                  <span className="text-xs text-slate-500 dark:text-slate-400 block font-medium">
                    عدد البنود
                  </span>
                  <div className="text-2xl font-black text-slate-900 dark:text-white mt-1 tabular-nums">
                    {formatDigits(cutList.length, numStyle)}
                  </div>
                </div>

                <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm">
                  <span className="text-xs text-slate-500 dark:text-slate-400 block font-medium">
                    التكلفة التقديرية
                  </span>
                  <div className="text-2xl font-black text-amber-600 dark:text-amber-400 mt-1 tabular-nums">
                    {totalCutListCost > 0
                      ? `${formatDigits(totalCutListCost.toFixed(0), numStyle)} ج.م`
                      : "—"}
                  </div>
                </div>
              </div>

              {/* Items List */}
              {cutList.length === 0 ? (
                <div className="bg-white dark:bg-slate-900 p-12 rounded-2xl border border-dashed border-slate-300 dark:border-slate-800 text-center">
                  <Scissors className="mx-auto text-slate-400 mb-3" size={36} />
                  <h4 className="font-bold text-slate-800 dark:text-slate-200 text-sm">
                    قائمة القص فارغة حالياً
                  </h4>
                  <p className="text-xs text-slate-500 mt-1 max-w-sm mx-auto">
                    قم بإدخال مقاسات القطعة واضغط على &ldquo;إضافة لقائمة القص&rdquo; لتجميع أمتار طلبات
                    الزبائن والبدء في تجهيز القماش.
                  </p>
                  <button
                    onClick={() => {
                      playClick();
                      setActiveTab("calculator");
                    }}
                    className="mt-4 min-h-[44px] px-5 bg-amber-500 hover:bg-amber-600 text-slate-950 font-bold rounded-xl text-xs inline-flex items-center gap-2 transition"
                  >
                    <Plus size={16} /> بدء الحساب الآن
                  </button>
                </div>
              ) : (
                <div className="space-y-3">
                  {cutList.map((item, idx) => (
                    <div
                      key={item.id}
                      className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-4 shadow-sm hover:border-slate-300 dark:hover:border-slate-700 transition"
                    >
                      <div className="flex items-start gap-3">
                        <span className="w-8 h-8 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-bold text-xs flex items-center justify-center shrink-0 tabular-nums">
                          {formatDigits(idx + 1, numStyle)}
                        </span>
                        <div>
                          <div className="flex items-center gap-2 flex-wrap">
                            <h4 className="font-bold text-sm text-slate-900 dark:text-white">
                              {item.name}
                            </h4>
                            <span className="text-xs text-slate-500 dark:text-slate-400">
                              · عرض التوب {formatDigits(item.rollWidthCm, numStyle)} سم
                            </span>
                          </div>
                          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                            {item.dimensionsSummary}
                          </p>
                          {item.fabricName && (
                            <div className="text-xs text-amber-600 dark:text-amber-400 font-medium mt-1">
                              قماش: {item.fabricName}
                            </div>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-4">
                        <div className="text-left">
                          <div className="text-lg font-black text-emerald-600 dark:text-emerald-400 tabular-nums">
                            {formatDigits(item.recommendedMeters.toFixed(2), numStyle)}{" "}
                            <span className="text-xs font-bold">متر</span>
                          </div>
                          <div className="text-xs text-slate-400 tabular-nums">
                            {formatDigits(item.yards.toFixed(2), numStyle)} ياردة
                            {item.totalCost > 0 && ` · ${formatDigits(item.totalCost.toFixed(0), numStyle)} ج.م`}
                          </div>
                        </div>

                        <button
                          onClick={() => handleRemoveCutItem(item.id)}
                          className="min-h-[44px] min-w-[44px] flex items-center justify-center text-slate-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-950/30 rounded-xl transition"
                          aria-label="حذف القطعة"
                        >
                          <Trash2 size={17} />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : (
            /* Main Calculator 2-Column Responsive Workspace */
            <div className="p-4 md:p-6 grid grid-cols-1 lg:grid-cols-12 gap-6 max-w-7xl mx-auto">
              {/* Left Column: Garment Type & Input Parameters (7 cols) */}
              <div className="lg:col-span-7 space-y-5">
                {/* Garment Selector */}
                <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm">
                  <div className="flex items-center justify-between mb-3 gap-2">
                    <label className="text-xs font-bold text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
                      <Scissors size={15} className="text-amber-500" />
                      اختر نوع القطعة المراد تفصيلها
                    </label>
                    <span className="text-xs text-slate-400">
                      {unit === "inch" ? "وحدة القياس: بوصة" : "وحدة القياس: سنتيمتر"}
                    </span>
                  </div>

                  <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
                    {(
                      [
                        { id: "trousers", icon: Scissors },
                        { id: "shirt", icon: Shirt },
                        { id: "suit", icon: Briefcase },
                        { id: "thobe", icon: Layers },
                        { id: "jacket", icon: Shield },
                        { id: "vest", icon: Bookmark },
                      ] as const
                    ).map(({ id, icon: IconComponent }) => {
                      const isSelected = garmentType === id;
                      return (
                        <button
                          key={id}
                          onClick={() => handleGarmentChange(id)}
                          className={`min-h-[58px] p-2 rounded-xl text-center flex flex-col items-center justify-center gap-1 transition-all border ${
                            isSelected
                              ? "bg-amber-500/10 border-amber-500 text-amber-700 dark:text-amber-400 font-bold shadow-sm"
                              : "bg-slate-50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700/60 text-slate-600 dark:text-slate-400 hover:border-slate-300 dark:hover:border-slate-600"
                          }`}
                        >
                          <IconComponent size={18} />
                          <span className="text-xs whitespace-nowrap">
                            {GARMENT_CONFIGS[id].shortName}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  {/* Body Size Presets */}
                  <div className="mt-3.5 pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs text-slate-500 dark:text-slate-400 font-medium flex items-center gap-1">
                      <Sparkles size={13} className="text-amber-500" /> قياس تقريبي سريع:
                    </span>
                    <div className="flex items-center gap-1.5">
                      {(["M", "L", "XL", "XXL"] as const).map((sizeKey) => (
                        <button
                          key={sizeKey}
                          onClick={() => handleApplyPreset(sizeKey)}
                          className={`min-h-[40px] min-w-[44px] px-3 rounded-lg text-xs font-bold transition whitespace-nowrap ${
                            selectedPreset === sizeKey
                              ? "bg-slate-900 text-white dark:bg-white dark:text-slate-900 shadow-sm"
                              : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-700"
                          }`}
                        >
                          {sizeKey}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Measurements Form */}
                <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm">
                  <h3 className="text-xs font-bold text-slate-600 dark:text-slate-300 mb-3 flex items-center gap-1.5">
                    <Ruler size={15} className="text-amber-500" />
                    المقاسات وعدد القطع ({unit === "inch" ? "بالبوصة" : "بالسنتيمتر"})
                  </h3>

                  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
                    {/* Garment Length */}
                    <div>
                      <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1.5">
                        {gConfig.lengthLabel} ({unit === "inch" ? "بوصة" : "سم"})
                      </label>
                      <input
                        type="number"
                        step="any"
                        min="0"
                        value={lengthInput}
                        onChange={(e) => {
                          setLengthInput(e.target.value);
                          setSelectedPreset("");
                        }}
                        className="w-full min-h-[46px] px-3.5 border rounded-xl bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white outline-none focus:border-amber-500 focus:ring-2 focus:ring-amber-500/20 font-bold text-base tabular-nums transition"
                        placeholder="0"
                      />
                    </div>

                    {/* Width / Circumference */}
                    <div>
                      <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1.5">
                        {gConfig.widthLabel} ({unit === "inch" ? "بوصة" : "سم"})
                      </label>
                      <input
                        type="number"
                        step="any"
                        min="0"
                        value={widthInput}
                        onChange={(e) => {
                          setWidthInput(e.target.value);
                          setSelectedPreset("");
                        }}
                        className="w-full min-h-[46px] px-3.5 border rounded-xl bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white outline-none focus:border-amber-500 focus:ring-2 focus:ring-amber-500/20 font-bold text-base tabular-nums transition"
                        placeholder="0"
                      />
                    </div>

                    {/* Sleeve Length (when applicable) OR Extra Hem Allowance */}
                    {gConfig.hasSleeve ? (
                      <div>
                        <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1.5">
                          طول الكم ({unit === "inch" ? "بوصة" : "سم"})
                        </label>
                        <input
                          type="number"
                          step="any"
                          min="0"
                          value={sleeveInput}
                          onChange={(e) => {
                            setSleeveInput(e.target.value);
                            setSelectedPreset("");
                          }}
                          className="w-full min-h-[46px] px-3.5 border rounded-xl bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white outline-none focus:border-amber-500 focus:ring-2 focus:ring-amber-500/20 font-bold text-base tabular-nums transition"
                          placeholder={unit === "inch" ? "25" : "65"}
                        />
                      </div>
                    ) : (
                      <div>
                        <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1.5">
                          سماحية الخياطة والثنيات (سم)
                        </label>
                        <input
                          type="number"
                          step="1"
                          min="0"
                          value={extraAllowanceCm}
                          onChange={(e) => setExtraAllowanceCm(Math.max(0, parseFloat(e.target.value) || 0))}
                          className="w-full min-h-[46px] px-3.5 border rounded-xl bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white outline-none focus:border-amber-500 focus:ring-2 focus:ring-amber-500/20 font-bold text-base tabular-nums transition"
                        />
                      </div>
                    )}
                  </div>

                  {/* Quantity Stepper */}
                  <div className="mt-3 pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3">
                    <div>
                      <span className="text-xs font-bold text-slate-700 dark:text-slate-300 block">
                        عدد القطع المراد قصها
                      </span>
                      <span className="text-xs text-slate-500 dark:text-slate-400">
                        مضاعفة الأمتار بنفس مقاسات الباترون
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5 bg-slate-100 dark:bg-slate-800 p-1 rounded-xl shrink-0">
                      <button
                        onClick={() => {
                          playClick();
                          hapticImpactLight();
                          setQuantity((prev) => Math.max(1, prev - 1));
                        }}
                        className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg bg-white dark:bg-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-600 font-black text-lg transition"
                        aria-label="إنقاص الكمية"
                      >
                        -
                      </button>
                      <span className="w-12 text-center font-black text-base tabular-nums text-slate-900 dark:text-white">
                        {formatDigits(quantity, numStyle)}
                      </span>
                      <button
                        onClick={() => {
                          playClick();
                          hapticImpactLight();
                          setQuantity((prev) => prev + 1);
                        }}
                        className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg bg-white dark:bg-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-600 font-black text-lg transition"
                        aria-label="زيادة الكمية"
                      >
                        +
                      </button>
                    </div>
                  </div>
                </div>

                {/* Fabric Bolt Width & Allowances */}
                <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
                  {/* Bolt Width */}
                  <div>
                    <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-2">
                      عرض التوب / طاقة القماش
                    </label>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      {BOLT_OPTIONS.map((bolt) => {
                        const isSelected = rollWidthCm === bolt.widthCm;
                        return (
                          <button
                            key={bolt.widthCm}
                            onClick={() => {
                              playClick();
                              hapticSelectionChanged();
                              setRollWidthCm(bolt.widthCm);
                            }}
                            className={`min-h-[50px] p-2.5 rounded-xl text-right transition border ${
                              isSelected
                                ? "bg-amber-500/10 border-amber-500 text-amber-800 dark:text-amber-400 shadow-sm"
                                : "bg-slate-50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:border-slate-300 dark:hover:border-slate-600"
                            }`}
                          >
                            <span className="block font-bold text-xs tabular-nums">
                              {formatDigits(bolt.widthCm, numStyle)} سم
                            </span>
                            <span className="block text-[11px] text-slate-500 dark:text-slate-400 truncate">
                              {bolt.widthCm >= 140 ? "عرضين" : "عرض مفرد"}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Pattern & Shrinkage & Allowance & Lining */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3 pt-2">
                    {/* Pattern Matching */}
                    <div>
                      <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1.5">
                        نقشة القماش
                      </label>
                      <select
                        value={patternMatching}
                        onChange={(e) => {
                          playClick();
                          setPatternMatching(e.target.value as PatternMatching);
                        }}
                        className="w-full min-h-[44px] px-3 border rounded-xl bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-900 dark:text-white outline-none focus:border-amber-500"
                      >
                        <option value="none">سادة / بدون مطابقة (0%)</option>
                        <option value="stripe">مقلم طولي / عرضي (+8%)</option>
                        <option value="plaid">كاروهات ومربعات (+15%)</option>
                      </select>
                    </div>

                    {/* Shrinkage */}
                    <div>
                      <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1.5">
                        أمان كرمشة الغسيل
                      </label>
                      <select
                        value={shrinkagePercent}
                        onChange={(e) => {
                          playClick();
                          setShrinkagePercent(parseFloat(e.target.value) || 0);
                        }}
                        className="w-full min-h-[44px] px-3 border rounded-xl bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-900 dark:text-white outline-none focus:border-amber-500"
                      >
                        <option value={0}>بدون انكماش (0%)</option>
                        <option value={3}>انكماش خفيف (3%)</option>
                        <option value={5}>قطن عادي (5%)</option>
                        <option value={8}>كتان طبيعي (8%)</option>
                        <option value={10}>أقطان عالية الكرمشة (10%)</option>
                      </select>
                    </div>

                    {/* Lining Toggle */}
                    <div>
                      <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1.5">
                        البطانة الداخلية
                      </label>
                      <button
                        type="button"
                        onClick={() => {
                          playClick();
                          setIncludeLining(!includeLining);
                        }}
                        className={`w-full min-h-[44px] px-3 rounded-xl border text-xs font-bold flex items-center justify-between transition ${
                          includeLining
                            ? "bg-amber-500/10 border-amber-500 text-amber-700 dark:text-amber-400"
                            : "bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400"
                        }`}
                      >
                        <span>حساب بطانة</span>
                        <span>{includeLining ? "نعم" : "لا"}</span>
                      </button>
                    </div>
                  </div>

                  {/* Extra hem/seam allowance when garment has sleeve */}
                  {gConfig.hasSleeve && (
                    <div className="pt-1 flex items-center justify-between gap-3">
                      <label className="text-xs font-semibold text-slate-600 dark:text-slate-400">
                        سماحية الخياطة والثنيات (سم)
                      </label>
                      <input
                        type="number"
                        step="1"
                        min="0"
                        value={extraAllowanceCm}
                        onChange={(e) =>
                          setExtraAllowanceCm(Math.max(0, parseFloat(e.target.value) || 0))
                        }
                        className="w-28 min-h-[42px] px-3 border rounded-xl bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white outline-none focus:border-amber-500 font-bold text-sm text-center tabular-nums"
                      />
                    </div>
                  )}

                  {/* Shop Inventory Fabric Integration */}
                  <div className="pt-2 border-t border-slate-100 dark:border-slate-800">
                    <div className="text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1.5 flex items-center justify-between">
                      <span className="flex items-center gap-1">
                        <ShoppingBag size={14} className="text-amber-500" />
                        ربط بقماش من المخزن أو تحديد سعر المتر
                      </span>
                      {selectedInventoryItem && (
                        <button
                          onClick={() => {
                            playClick();
                            setSelectedInventoryId("");
                            setManualPricePerMeter("");
                          }}
                          className="text-xs text-slate-400 hover:text-red-500 min-h-[32px] px-2"
                        >
                          إلغاء الربط
                        </button>
                      )}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <select
                          value={selectedInventoryId}
                          onChange={(e) => {
                            playClick();
                            setSelectedInventoryId(e.target.value);
                          }}
                          className="w-full min-h-[44px] px-3 border rounded-xl bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-900 dark:text-white outline-none focus:border-amber-500"
                        >
                          <option value="">-- قماش يدوي / غير مسجل بالمخزن --</option>
                          {fabricInventory.map((item) => (
                            <option key={item.id} value={item.id}>
                              {item.name} ({formatDigits(item.sellingPrice || 0, numStyle)} ج.م/م)
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <input
                          type="number"
                          step="any"
                          min="0"
                          value={manualPricePerMeter}
                          onChange={(e) => setManualPricePerMeter(e.target.value)}
                          placeholder="سعر المتر بالجنيه (ج.م)"
                          className="w-full min-h-[44px] px-3.5 border rounded-xl bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-900 dark:text-white outline-none focus:border-amber-500 tabular-nums"
                        />
                      </div>
                    </div>

                    {inventoryStockWarning && (
                      <div className="mt-2.5 p-2.5 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 rounded-xl flex items-center gap-2 text-xs text-amber-800 dark:text-amber-300">
                        <AlertCircle size={15} className="shrink-0 text-amber-600" />
                        <span>{inventoryStockWarning}</span>
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* Right Column: Hero Live Calculation & Bolt Visualizer & Actions (5 cols) */}
              <div className="lg:col-span-5 space-y-5">
                {/* Hero Result Card */}
                <div className="bg-gradient-to-br from-emerald-500/10 via-emerald-600/5 to-teal-500/10 border border-emerald-500/30 dark:border-emerald-500/20 p-5 rounded-3xl shadow-sm text-center relative overflow-hidden">
                  <span className="text-xs font-bold text-emerald-800 dark:text-emerald-300 block mb-1">
                    الكمية المقترحة للقص بأمان
                  </span>

                  {calculationResult.isValidDimensions ? (
                    <>
                      <div className="flex items-baseline justify-center gap-1.5 my-2">
                        <span className="text-5xl font-black text-emerald-700 dark:text-emerald-400 tracking-tight tabular-nums">
                          {formatDigits(calculationResult.recommendedMeters.toFixed(2), numStyle)}
                        </span>
                        <span className="text-base font-bold text-emerald-600 dark:text-emerald-500">
                          متر
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-xs text-slate-600 dark:text-slate-400 font-medium tabular-nums">
                        <span>
                          المعادل: {formatDigits(calculationResult.yards.toFixed(2), numStyle)} ياردة
                        </span>
                        <span>·</span>
                        <span>
                          الحساب الدقيق: {formatDigits(calculationResult.exactMeters.toFixed(2), numStyle)} م
                        </span>
                      </div>

                      {calculationResult.liningMeters > 0 && (
                        <div className="mt-3 pt-2.5 border-t border-emerald-500/20 text-xs text-emerald-800 dark:text-emerald-300 font-semibold flex items-center justify-center gap-1 tabular-nums">
                          <Bookmark size={13} />
                          بطانة مقترحة: {formatDigits(calculationResult.liningMeters.toFixed(2), numStyle)} متر
                        </div>
                      )}

                      {calculationResult.estimatedCost > 0 && (
                        <div className="mt-2.5 text-xs text-slate-700 dark:text-slate-300 font-bold bg-white/70 dark:bg-slate-900/70 py-1.5 px-3 rounded-xl border border-emerald-500/20 inline-block tabular-nums">
                          التكلفة التقديرية للقماش:{" "}
                          {formatDigits(calculationResult.estimatedCost.toFixed(2), numStyle)} ج.م
                          <span className="text-[11px] text-slate-500 dark:text-slate-400 mr-1">
                            (@ {formatDigits(calculationResult.unitCost.toFixed(2), numStyle)}/م)
                          </span>
                        </div>
                      )}
                    </>
                  ) : (
                    <div className="py-5 text-slate-500 dark:text-slate-400 text-sm font-bold">
                      أدخل الطول والعرض لحساب الأمتار المطلوبة
                    </div>
                  )}
                </div>

                {/* Fabric Bolt Layout Visualizer */}
                <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm">
                  <div className="flex flex-wrap items-center justify-between gap-1 mb-2.5">
                    <h4 className="text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                      <Layers size={14} className="text-amber-500" />
                      توزيع الباترون على التوب (عرض {formatDigits(rollWidthCm, numStyle)} سم)
                    </h4>
                    <span className="text-[11px] text-slate-400">
                      {calculationResult.panelsLayoutDescription}
                    </span>
                  </div>

                  {/* Bolt Container */}
                  <div className="bg-slate-100 dark:bg-slate-950 p-3 rounded-xl border border-slate-200 dark:border-slate-800">
                    <div className="relative w-full h-44 bg-white dark:bg-slate-900 rounded-lg border-2 border-dashed border-slate-300 dark:border-slate-700 overflow-hidden">
                      {/* Selvedge markings */}
                      <div
                        className="absolute top-0 right-0 bottom-0 w-2 bg-amber-500/20 border-l border-amber-500/30"
                        title="برسل القماش (حاشية)"
                      />
                      <div
                        className="absolute top-0 left-0 bottom-0 w-2 bg-amber-500/20 border-r border-amber-500/30"
                        title="برسل القماش (حاشية)"
                      />

                      {/* Pattern Pieces */}
                      {calculationResult.diagramPieces.map((piece, i) => (
                        <div
                          key={i}
                          style={{
                            width: `${piece.widthPercent}%`,
                            height: `${piece.lengthPercent}%`,
                            left: `${piece.xPercent}%`,
                            top: `${piece.yPercent}%`,
                            backgroundColor: piece.color,
                          }}
                          className="absolute rounded-md opacity-85 border border-white/40 flex items-center justify-center p-1 text-center transition-all shadow-sm"
                        >
                          <span className="text-[10px] font-bold text-white drop-shadow-sm truncate">
                            {piece.name}
                          </span>
                        </div>
                      ))}
                    </div>

                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-2 leading-relaxed">
                      💡 {calculationResult.boltFitNote}
                    </p>
                  </div>
                </div>

                {/* Primary Action Buttons */}
                <div className="space-y-2.5">
                  <button
                    onClick={handleAddToCutList}
                    disabled={!calculationResult.isValidDimensions}
                    className="w-full min-h-[46px] bg-amber-500 hover:bg-amber-600 disabled:opacity-50 text-slate-950 rounded-xl font-bold text-xs flex items-center justify-center gap-2 shadow-sm transition active:scale-[0.98]"
                  >
                    <Plus size={16} /> إضافة هذه القطعة لقائمة القص المجمعة
                  </button>

                  <div className="grid grid-cols-3 gap-2">
                    <button
                      onClick={handleCopyQuote}
                      disabled={!calculationResult.isValidDimensions}
                      className="min-h-[44px] px-2.5 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 disabled:opacity-50 text-slate-800 dark:text-slate-200 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition whitespace-nowrap"
                    >
                      {copiedQuote ? <Check size={15} className="text-emerald-500" /> : <Copy size={15} />}
                      {copiedQuote ? "تم النسخ" : "نسخ"}
                    </button>

                    <button
                      onClick={handleShareQuote}
                      disabled={!calculationResult.isValidDimensions}
                      className="min-h-[44px] px-2.5 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 disabled:opacity-50 text-slate-800 dark:text-slate-200 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition whitespace-nowrap"
                    >
                      <Share2 size={15} /> مشاركة
                    </button>

                    <button
                      onClick={handlePrintSlip}
                      disabled={!calculationResult.isValidDimensions && cutList.length === 0}
                      className="min-h-[44px] px-2.5 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 disabled:opacity-50 text-slate-800 dark:text-slate-200 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition whitespace-nowrap"
                    >
                      <Printer size={15} /> طباعة
                    </button>
                  </div>

                  {onCreateOrderFromCalculator && (
                    <button
                      onClick={handleCreateOrder}
                      disabled={!calculationResult.isValidDimensions}
                      className="w-full min-h-[46px] bg-slate-900 hover:bg-slate-800 dark:bg-white dark:hover:bg-slate-100 disabled:opacity-50 text-white dark:text-slate-900 rounded-xl font-bold text-xs flex items-center justify-center gap-2 shadow-sm transition active:scale-[0.98]"
                    >
                      <span>إنشاء طلب تفصيل جديد بهذه الحسبة</span>
                      <ArrowLeft size={15} />
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Print Preview Modal */}
        <PrintPreviewModal
          isOpen={printPreview.isOpen}
          onClose={() => setPrintPreview({ isOpen: false, title: "", html: "" })}
          htmlContent={printPreview.html}
          title={printPreview.title || "طباعة كشف قص القماش"}
          category="document"
          windowContext="fabric_calculator"
          defaultFormat={
            (localStorage.getItem("andrew_default_paper_document") || "A4") as any
          }
          onConfirmPrint={() =>
            setPrintPreview({ isOpen: false, title: "", html: "" })
          }
        />
      </div>
    </div>
  );
};

export default FabricCalculatorModal;
