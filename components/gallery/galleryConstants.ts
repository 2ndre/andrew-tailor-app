import {
  GalleryAspectRatio,
  GalleryBackdropTheme,
  GalleryBgEngine,
  GalleryBgRemovalMode,
  GalleryFilterPreset,
} from "../../types";

export const CATEGORIES = [
  "الكل",
  "بدلة",
  "قميص",
  "بنطلون",
  "قماش",
  "تفصيل خاص",
  "أخرى",
];

export const EDITABLE_CATEGORIES = CATEGORIES.filter((c) => c !== "الكل");

export const PRESET_LABELS: Array<{ id: GalleryFilterPreset; label: string }> = [
  { id: "auto", label: "تحسين تلقائي ذكي" },
  { id: "studio_bright", label: "إضاءة استوديو" },
  { id: "warm_gold", label: "دافئ ذهبي" },
  { id: "crisp_fabric", label: "تفاصيل القماش" },
  { id: "original", label: "الأصل بدون فلتر" },
];

export const BG_ENGINES: Array<{
  id: GalleryBgEngine;
  label: string;
  hint: string;
}> = [
  {
    id: "ai_ultra",
    label: "فائق الدقة (AI HD)",
    hint: "نموذج IS-Net FP16 لعزل الشعر والتفاصيل الدقيقة",
  },
  {
    id: "ai_fast",
    label: "ذكي سريع (AI)",
    hint: "توازن ممتاز وسريع بين الدقة والحجم",
  },
  {
    id: "local_instant",
    label: "محلي فوري",
    hint: "يعمل بدون إنترنت وبسرعة فورية",
  },
];

export const BG_REMOVAL_MODES: Array<{ id: GalleryBgRemovalMode; label: string }> = [
  { id: "smart", label: "عزل ذكي متوازن" },
  { id: "studio_cut", label: "عزل حاد للاستوديو" },
  { id: "soft_preserve", label: "حفظ ناعم للحواف" },
];

export const ASPECT_RATIO_OPTIONS: Array<{ id: GalleryAspectRatio; label: string }> = [
  { id: "auto", label: "تلقائي" },
  { id: "4:5", label: "4:5 بورتريه" },
  { id: "1:1", label: "1:1 مربع" },
  { id: "9:16", label: "9:16 ستوري" },
];

export const RIM_COLOR_OPTIONS: Array<{
  id: "studio_white" | "gold" | "warm_amber" | "neutral";
  label: string;
  hex: string;
}> = [
  { id: "studio_white", label: "أبيض نقي", hex: "#ffffff" },
  { id: "gold", label: "ذهبي ملكي", hex: "#ffd26e" },
  { id: "warm_amber", label: "عنبر دافئ", hex: "#f5a848" },
  { id: "neutral", label: "محايد ناعم", hex: "#e2e8f0" },
];

export const BACKDROP_THEMES: Array<{
  id: GalleryBackdropTheme;
  label: string;
  swatch: string;
  hex: string;
}> = [
  { id: "ivory", label: "عاجي فاخر", swatch: "bg-[#f4ede0] border-amber-300", hex: "#f4ede0" },
  { id: "snow", label: "أبيض ناصع", swatch: "bg-white border-slate-300", hex: "#ffffff" },
  { id: "champagne", label: "شمبانيا ذهبي", swatch: "bg-[#f2dec0] border-amber-400", hex: "#f2dec0" },
  { id: "warm_linen", label: "كتان دافئ", swatch: "bg-[#e4d5be] border-amber-500/50", hex: "#e4d5be" },
  { id: "emerald_velvet", label: "زمردي ملكي", swatch: "bg-[#052d22] border-emerald-400", hex: "#052d22" },
  { id: "royal_navy", label: "أزرق ليلي", swatch: "bg-[#172554] border-sky-400", hex: "#172554" },
  { id: "charcoal", label: "داكن ملكي", swatch: "bg-slate-900 border-amber-500", hex: "#0f172a" },
];

export const BACKDROP_GRAPHIC_COLOR_PRESETS: Array<{
  id: string;
  label: string;
  hex: string;
}> = [
  { id: "original", label: "ذهبي أصلي", hex: "#d4af37" },
  { id: "silver", label: "فضي", hex: "#cbd5e1" },
  { id: "rose_gold", label: "ذهبي وردي", hex: "#e5a393" },
  { id: "bronze", label: "برونزي", hex: "#b87333" },
  { id: "white", label: "أبيض", hex: "#ffffff" },
  { id: "black", label: "أسود", hex: "#111827" },
  { id: "emerald", label: "زمردي", hex: "#10b981" },
  { id: "royal_blue", label: "أزرق", hex: "#3b82f6" },
  { id: "crimson", label: "عنابي", hex: "#e11d48" },
];

export const GALLERY_LOGO_COLOR_PRESETS: Array<{
  id: string;
  label: string;
  hex: string;
}> = [
  { id: "black", label: "أسود", hex: "#000000" },
  { id: "gold", label: "ذهبي ملكي", hex: "#d4af37" },
  { id: "white", label: "أبيض", hex: "#ffffff" },
  { id: "silver", label: "فضي", hex: "#cbd5e1" },
  { id: "bronze", label: "برونزي", hex: "#b87333" },
  { id: "rose_gold", label: "ذهبي وردي", hex: "#e11d48" },
  { id: "emerald", label: "زمردي", hex: "#10b981" },
  { id: "royal_blue", label: "أزرق", hex: "#2563eb" },
  { id: "crimson", label: "عنابي", hex: "#9f1239" },
];

export type GallerySortOption = "newest" | "oldest" | "title" | "favorites";

export const getBackdropPreviewBgHex = (
  theme?: GalleryBackdropTheme,
  customHex?: string
): string => {
  if (customHex) return customHex;
  return BACKDROP_THEMES.find((t) => t.id === theme)?.hex || "#f4ede0";
};

export const readFileAsDataUrl = (file: File): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("تعذر قراءة ملف الصورة"));
    reader.readAsDataURL(file);
  });
