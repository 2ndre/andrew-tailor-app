import React, { useEffect, useState } from "react";
import {
  Check,
  ImagePlus,
  Layers,
  Loader2,
  RotateCcw,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { playClick } from "../../services/audioService";
import { hapticSelectionChanged } from "../../services/hapticsService";
import {
  DEFAULT_GALLERY_BACKDROP_FALLBACK,
  DEFAULT_GALLERY_BACKDROP_PRIMARY,
  DEFAULT_GALLERY_STUDIO_OPTIONS,
  renderStudioBackdropDataUrl,
} from "../../services/galleryStudioService";
import {
  GalleryBackdropPreference,
  SavedGalleryBackdrop,
} from "../../services/galleryBackdropService";
import {
  BACKDROP_GRAPHIC_COLOR_PRESETS,
  BACKDROP_THEMES,
  GALLERY_LOGO_COLOR_PRESETS,
  getBackdropPreviewBgHex,
} from "./galleryConstants";

interface GalleryBackdropManagerModalProps {
  isOpen: boolean;
  onClose: () => void;
  draft: GalleryBackdropPreference;
  onChangeDraft: React.Dispatch<React.SetStateAction<GalleryBackdropPreference>>;
  savedBackdrops: SavedGalleryBackdrop[];
  onTriggerUploadBackdrop: () => void;
  onDeleteBackdrop: (id: string) => void;
  onResetAttachedDefault: () => void;
  onApplyToExistingModels: (pref: GalleryBackdropPreference) => void;
  onPinAsDefault: (pref: GalleryBackdropPreference) => void;
  isApplyingBackdrops: boolean;
}

export const GalleryBackdropManagerModal: React.FC<
  GalleryBackdropManagerModalProps
> = ({
  isOpen,
  onClose,
  draft,
  onChangeDraft,
  savedBackdrops,
  onTriggerUploadBackdrop,
  onDeleteBackdrop,
  onResetAttachedDefault,
  onApplyToExistingModels,
  onPinAsDefault,
  isApplyingBackdrops,
}) => {
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    renderStudioBackdropDataUrl(
      {
        ...DEFAULT_GALLERY_STUDIO_OPTIONS,
        backdropTheme: draft.backdropTheme || "ivory",
        customBackdropColor: draft.customBackdropColor,
        backdropGraphicColor: draft.backdropGraphicColor || "original",
        backdropOpacity: draft.backdropOpacity ?? 0.68,
        vignette: draft.vignette ?? 12,
        customBackdropImage: draft.customBackdropImage,
      },
      900,
      1125
    )
      .then((res) => {
        if (!cancelled) setPreviewUrl(res.dataUrl);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [isOpen, draft]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-[135] bg-slate-950/80 backdrop-blur-sm flex items-center justify-center md:p-4 animate-fade-in"
      onClick={onClose}
    >
      <div
        className="bg-white dark:bg-slate-900 w-full h-full md:max-w-4xl md:h-auto md:max-h-[90vh] md:rounded-3xl border border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-4 md:px-6 pt-[calc(0.9rem+env(safe-area-inset-top))] md:pt-4 pb-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5">
            <Layers className="w-5 h-5 text-amber-500 shrink-0" />
            <div>
              <h3 className="font-black text-base md:text-lg text-slate-900 dark:text-white">
                إدارة خلفيات الموديلات والألوان
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                اختر الخلفية الافتراضية أو عدّل ألوانها أو ارفع خلفية جديدة وبدّل بين الخلفيات المحفوظة
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق"
            className="min-w-[44px] min-h-[44px] rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center justify-center shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 md:p-6 grid grid-cols-1 lg:grid-cols-12 gap-5 custom-scrollbar">
          {/* Live Preview Stage */}
          <div className="lg:col-span-5 flex flex-col items-center justify-center bg-slate-100 dark:bg-slate-950 rounded-2xl p-4 border border-slate-200 dark:border-slate-800">
            <div className="w-full max-w-[260px] aspect-[4/5] rounded-2xl overflow-hidden shadow-xl border border-slate-300/70 dark:border-slate-700 bg-slate-200 dark:bg-slate-900">
              {previewUrl ? (
                <img
                  src={previewUrl}
                  alt="معاينة الخلفية"
                  className="w-full h-full object-cover"
                />
              ) : (
                <div className="w-full h-full flex items-center justify-center text-slate-400">
                  <Loader2 className="w-6 h-6 animate-spin" />
                </div>
              )}
            </div>
            <p className="text-[11px] font-bold text-slate-500 dark:text-slate-400 mt-3 text-center">
              معاينة حية للخلفية خلف الموديل بعد حذف خلفيته
            </p>
          </div>

          {/* Controls */}
          <div className="lg:col-span-7 space-y-4">
            {/* Saved Backdrops Switcher */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-black text-slate-800 dark:text-white tabular-nums">
                  الخلفيات المحفوظة ({savedBackdrops.length + 1})
                </span>
                <button
                  type="button"
                  onClick={() => {
                    playClick();
                    onTriggerUploadBackdrop();
                  }}
                  className="min-h-[40px] px-3 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 text-xs font-bold flex items-center gap-1.5 shadow-sm whitespace-nowrap shrink-0"
                >
                  <ImagePlus className="w-4 h-4" />
                  <span>رفع خلفية جديدة</span>
                </button>
              </div>

              <div className="flex items-stretch gap-2.5 overflow-x-auto pb-1 custom-scrollbar">
                {/* Attached Default */}
                <button
                  type="button"
                  onClick={() => {
                    playClick();
                    hapticSelectionChanged();
                    onChangeDraft((p) => ({
                      ...p,
                      customBackdropImage: undefined,
                      savedBackdropId: undefined,
                      backdropOpacity: p.customBackdropImage
                        ? DEFAULT_GALLERY_STUDIO_OPTIONS.backdropOpacity
                        : p.backdropOpacity,
                    }));
                  }}
                  className={`shrink-0 w-24 rounded-xl overflow-hidden border-2 transition ${
                    !draft.customBackdropImage
                      ? "border-amber-500 ring-2 ring-amber-500/30"
                      : "border-slate-200 dark:border-slate-700 opacity-85 hover:opacity-100"
                  }`}
                >
                  <div
                    className="w-full h-16 flex items-center justify-center p-1"
                    style={{
                      backgroundColor: getBackdropPreviewBgHex(
                        draft.backdropTheme,
                        draft.customBackdropColor
                      ),
                    }}
                  >
                    <img
                      src={DEFAULT_GALLERY_BACKDROP_PRIMARY}
                      onError={(ev) => {
                        if (
                          ev.currentTarget.src !==
                          window.location.origin + DEFAULT_GALLERY_BACKDROP_FALLBACK
                        ) {
                          ev.currentTarget.src = DEFAULT_GALLERY_BACKDROP_FALLBACK;
                        }
                      }}
                      alt="المرفقة الافتراضية"
                      className="w-full h-full object-contain"
                    />
                  </div>
                  <div className="px-1.5 py-1 bg-white dark:bg-slate-900 text-[10px] font-black text-slate-800 dark:text-white truncate text-center">
                    المرفقة الافتراضية
                  </div>
                </button>

                {savedBackdrops.map((bg) => {
                  const active = draft.customBackdropImage === bg.dataUrl;
                  return (
                    <div
                      key={bg.id}
                      className={`relative shrink-0 w-24 rounded-xl overflow-hidden border-2 transition ${
                        active
                          ? "border-amber-500 ring-2 ring-amber-500/30"
                          : "border-slate-200 dark:border-slate-700"
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          playClick();
                          hapticSelectionChanged();
                          onChangeDraft((p) => ({
                            ...p,
                            customBackdropImage: bg.dataUrl,
                            savedBackdropId: bg.id,
                            backdropOpacity: Math.max(p.backdropOpacity ?? 0.9, 0.88),
                          }));
                        }}
                        className="w-full block text-right"
                      >
                        <img
                          src={bg.dataUrl}
                          alt={bg.name}
                          className="w-full h-16 object-cover bg-slate-200 dark:bg-slate-800"
                        />
                        <div className="px-1.5 py-1 bg-white dark:bg-slate-900 text-[10px] font-bold text-slate-700 dark:text-slate-200 truncate text-center">
                          {bg.name}
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={(ev) => {
                          ev.stopPropagation();
                          onDeleteBackdrop(bg.id);
                        }}
                        title="حذف الخلفية"
                        className="absolute top-1 left-1 w-6 h-6 rounded-full bg-rose-600/90 hover:bg-rose-600 text-white flex items-center justify-center shadow"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Base Canvas Color */}
            <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-black text-slate-800 dark:text-white">
                  لون أرضية الخلفية
                </span>
                <label className="flex items-center gap-1.5 text-xs font-bold text-slate-600 dark:text-slate-300 cursor-pointer">
                  <span>لون مخصص</span>
                  <input
                    type="color"
                    value={getBackdropPreviewBgHex(
                      draft.backdropTheme,
                      draft.customBackdropColor
                    )}
                    onChange={(e) =>
                      onChangeDraft((p) => ({
                        ...p,
                        customBackdropColor: e.target.value,
                      }))
                    }
                    className="w-7 h-7 rounded-lg border border-slate-300 dark:border-slate-600 cursor-pointer bg-transparent p-0.5"
                  />
                </label>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                {BACKDROP_THEMES.map((th) => {
                  const active =
                    !draft.customBackdropColor &&
                    (draft.backdropTheme || "ivory") === th.id;
                  return (
                    <button
                      key={th.id}
                      type="button"
                      onClick={() =>
                        onChangeDraft((p) => ({
                          ...p,
                          backdropTheme: th.id,
                          customBackdropColor: undefined,
                        }))
                      }
                      className={`min-h-[38px] p-2 rounded-xl border text-[11px] font-bold flex items-center gap-1.5 transition ${
                        active
                          ? "border-amber-500 bg-amber-500/15 text-slate-900 dark:text-white"
                          : "border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300"
                      }`}
                    >
                      <span
                        className={`w-3.5 h-3.5 rounded-full border shrink-0 ${th.swatch}`}
                      />
                      <span className="truncate">{th.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Graphic / Tint Color & Sliders */}
            <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-black text-slate-800 dark:text-white">
                  {draft.customBackdropImage
                    ? "درجة تلوين الخلفية المختارة"
                    : "لون الصورة المرفقة (الشعار والزخارف)"}
                </span>
                <label className="flex items-center gap-1.5 text-xs font-bold text-slate-600 dark:text-slate-300 cursor-pointer">
                  <span>لون حر</span>
                  <input
                    type="color"
                    value={
                      draft.backdropGraphicColor?.startsWith("#")
                        ? draft.backdropGraphicColor
                        : BACKDROP_GRAPHIC_COLOR_PRESETS.find(
                            (g) => g.id === (draft.backdropGraphicColor || "original")
                          )?.hex || "#d4af37"
                    }
                    onChange={(e) =>
                      onChangeDraft((p) => ({
                        ...p,
                        backdropGraphicColor: e.target.value,
                      }))
                    }
                    className="w-7 h-7 rounded-lg border border-slate-300 dark:border-slate-600 cursor-pointer bg-transparent p-0.5"
                  />
                </label>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {BACKDROP_GRAPHIC_COLOR_PRESETS.map((gc) => {
                  const active =
                    (draft.backdropGraphicColor || "original") === gc.id;
                  return (
                    <button
                      key={gc.id}
                      type="button"
                      onClick={() =>
                        onChangeDraft((p) => ({
                          ...p,
                          backdropGraphicColor: gc.id,
                        }))
                      }
                      className={`min-h-[36px] px-2.5 py-1 rounded-lg border text-[11px] font-bold flex items-center gap-1.5 transition ${
                        active
                          ? "border-amber-500 bg-amber-500/15 text-slate-900 dark:text-white"
                          : "border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300"
                      }`}
                    >
                      <span
                        className="w-3 h-3 rounded-full border border-black/15 shrink-0"
                        style={{ backgroundColor: gc.hex }}
                      />
                      <span>{gc.label}</span>
                    </button>
                  );
                })}
              </div>

              {/* Bottom-Right App Logo Color */}
              <div className="pt-2.5 border-t border-slate-200 dark:border-slate-700 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-black text-slate-800 dark:text-white">
                    لون شعار التطبيق (أسفل اليمين)
                  </span>
                  <label className="flex items-center gap-1.5 text-xs font-bold text-slate-600 dark:text-slate-300 cursor-pointer">
                    <span>لون حر</span>
                    <input
                      type="color"
                      value={
                        draft.logoColor?.startsWith("#")
                          ? draft.logoColor
                          : GALLERY_LOGO_COLOR_PRESETS.find(
                              (g) => g.id === (draft.logoColor || "black")
                            )?.hex || "#000000"
                      }
                      onChange={(e) =>
                        onChangeDraft((p) => ({
                          ...p,
                          logoColor: e.target.value,
                        }))
                      }
                      className="w-7 h-7 rounded-lg border border-slate-300 dark:border-slate-600 cursor-pointer bg-transparent p-0.5"
                    />
                  </label>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {GALLERY_LOGO_COLOR_PRESETS.map((lc) => {
                    const active = (draft.logoColor || "black") === lc.id;
                    return (
                      <button
                        key={lc.id}
                        type="button"
                        onClick={() => {
                          playClick();
                          onChangeDraft((p) => ({
                            ...p,
                            logoColor: lc.id,
                          }));
                        }}
                        className={`min-h-[34px] px-2.5 py-1 rounded-lg border text-[11px] font-bold flex items-center gap-1.5 transition ${
                          active
                            ? "border-amber-500 bg-amber-500/15 text-slate-900 dark:text-white"
                            : "border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300"
                        }`}
                      >
                        <span
                          className="w-3 h-3 rounded-full border border-black/15 shrink-0"
                          style={{ backgroundColor: lc.hex }}
                        />
                        <span>{lc.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <div>
                  <div className="flex justify-between text-[11px] font-bold text-slate-500 dark:text-slate-400 mb-1">
                    <span>وضوح الخلفية</span>
                    <span className="tabular-nums">
                      {Math.round((draft.backdropOpacity ?? 0.68) * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={10}
                    max={100}
                    value={Math.round((draft.backdropOpacity ?? 0.68) * 100)}
                    onChange={(e) =>
                      onChangeDraft((p) => ({
                        ...p,
                        backdropOpacity: Number(e.target.value) / 100,
                      }))
                    }
                    className="w-full accent-amber-500"
                  />
                </div>
                <div>
                  <div className="flex justify-between text-[11px] font-bold text-slate-500 dark:text-slate-400 mb-1">
                    <span>إطار التعتيم (Vignette)</span>
                    <span className="tabular-nums">{draft.vignette ?? 12}%</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={55}
                    value={draft.vignette ?? 12}
                    onChange={(e) =>
                      onChangeDraft((p) => ({
                        ...p,
                        vignette: Number(e.target.value),
                      }))
                    }
                    className="w-full accent-amber-500"
                  />
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="px-4 md:px-6 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/90 flex flex-wrap items-center justify-between gap-2.5 shrink-0">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onResetAttachedDefault}
              className="min-h-[44px] px-3.5 py-2 rounded-xl bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-bold text-xs flex items-center gap-1.5 whitespace-nowrap"
            >
              <RotateCcw className="w-4 h-4" />
              <span>استعادة المرفقة افتراضياً</span>
            </button>
            <button
              type="button"
              disabled={isApplyingBackdrops}
              onClick={() => onApplyToExistingModels(draft)}
              className="min-h-[44px] px-3.5 py-2 rounded-xl bg-slate-800 dark:bg-slate-700 hover:bg-slate-700 disabled:opacity-50 text-white font-bold text-xs flex items-center gap-1.5 whitespace-nowrap"
            >
              {isApplyingBackdrops ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Sparkles className="w-4 h-4 text-amber-400" />
              )}
              <span>تطبيق على الموديلات الحالية</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => {
              onPinAsDefault(draft);
              onClose();
            }}
            className="min-h-[44px] px-5 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 font-black text-sm flex items-center gap-2 shadow-sm whitespace-nowrap"
          >
            <Check className="w-4 h-4" />
            <span>اعتماد كخلفية افتراضية للرفع</span>
          </button>
        </div>
      </div>
    </div>
  );
};
