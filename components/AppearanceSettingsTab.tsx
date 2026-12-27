import React, { useEffect, useRef, useState } from "react";
import {
  CheckCircle2,
  Globe,
  Image as ImageIcon,
  Loader2,
  Maximize2,
  Minimize2,
  Monitor,
  Moon,
  Palette,
  Shield,
  Smartphone,
  Sun,
  Trash2,
  Upload,
} from "lucide-react";
import { AppSettings } from "../types";
import { useAppStore } from "../store/useAppStore";
import { Logo } from "./Logo";
import {
  applyAppearanceBrandStyles,
  clampDepositPercent,
  LOGO_BG_PRESETS,
  LOGO_MASK_PRESETS,
  processUploadedLogoFile,
  resolveLogoMaskCssBackground,
  SPLASH_BG_PRESETS,
  ThemeMode,
} from "../services/appearanceService";
import { applyGlobalDigitStyle } from "../services/digitShapingService";
import {
  BrandingEnvironmentStatus,
  getBrandingEnvironmentStatus,
  installOrUpdateScreenAppIcon,
  syncBrandLogoAcrossPlatforms,
} from "../services/dynamicIconService";
import { requestPermission } from "../services/permissionService";
import {
  invalidateLogoMaskCache,
  saveBootMaskedLogoCache,
} from "../services/logoMaskService";
import { playClick, playError, playSuccess } from "../services/audioService";
import {
  hapticImpactLight,
  hapticNotificationError,
  hapticNotificationSuccess,
} from "../services/hapticsService";

interface AppearanceSettingsTabProps {
  formData: AppSettings;
  setFormData: React.Dispatch<React.SetStateAction<AppSettings>>;
  isProcessing: boolean;
  setIsProcessing: React.Dispatch<React.SetStateAction<boolean>>;
  onLiveSettingsChange?: (settings: Partial<AppSettings>) => void;
  onOpenPermissions?: () => void;
}

const THEME_OPTIONS: ReadonlyArray<{
  id: ThemeMode;
  l: string;
  i: typeof Sun;
}> = [
  { id: "light", l: "فاتح", i: Sun },
  { id: "dark", l: "داكن", i: Moon },
  { id: "system", l: "تلقائي", i: Monitor },
];

const DEPOSIT_PRESETS: ReadonlyArray<{ val: number; label: string }> = [
  { val: 0, label: "بدون" },
  { val: 25, label: "ربع" },
  { val: 50, label: "نصف" },
  { val: 100, label: "كامل" },
];

const MEASUREMENT_UNITS: ReadonlyArray<{
  id: "cm" | "inch";
  label: string;
}> = [
  { id: "cm", label: "السنتمتر (cm)" },
  { id: "inch", label: "الإنش (inch)" },
];

const NUMBER_FORMAT_OPTIONS: ReadonlyArray<{
  id: "western" | "eastern";
  label: string;
}> = [
  { id: "western", label: "123 (القياسية)" },
  { id: "eastern", label: "١٢٣ (مشرقية/هندية)" },
];

function isLightHexColor(hexColor: string): boolean {
  const clean = (hexColor || "").trim().replace("#", "");
  if (!/^[0-9a-f]{6}$/i.test(clean)) return false;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return 0.299 * r + 0.587 * g + 0.114 * b > 170;
}

const AppearanceSettingsTab: React.FC<AppearanceSettingsTabProps> = ({
  formData,
  setFormData,
  isProcessing,
  setIsProcessing,
  onLiveSettingsChange,
  onOpenPermissions,
}) => {
  const showDialog = useAppStore((s) => s.showDialog);
  const logoInputRef = useRef<HTMLInputElement | null>(null);
  const formDataRef = useRef<AppSettings>(formData);
  const [isApplyingScreenIcon, setIsApplyingScreenIcon] = useState(false);
  const [brandingStatus, setBrandingStatus] =
    useState<BrandingEnvironmentStatus | null>(null);
  const [isGrantingBrandingPerm, setIsGrantingBrandingPerm] = useState(false);

  const refreshBrandingStatus = async () => {
    try {
      const status = await getBrandingEnvironmentStatus();
      setBrandingStatus(status);
    } catch {}
  };

  useEffect(() => {
    refreshBrandingStatus();
  }, []);

  useEffect(() => {
    formDataRef.current = formData;
  }, [formData]);

  const effectiveLogoBg = formData.logoBgColor || "transparent";
  const effectiveSplashBg = formData.splashBgColor || "#0f172a";
  const effectiveMaskColor = formData.logoMaskColor || "gold";
  const effectiveIconTileBg =
    effectiveLogoBg !== "transparent" ? effectiveLogoBg : effectiveSplashBg;
  const isLightSplash = isLightHexColor(effectiveSplashBg);

  const handleBrandColorUpdate = (patch: Partial<AppSettings>, silent = false) => {
    const latest = formDataRef.current;
    if (!silent) {
      playClick(latest);
      hapticImpactLight();
    }
    const merged = { ...latest, ...patch };
    setFormData((prev) => ({ ...prev, ...patch }));
    applyAppearanceBrandStyles(merged);
    onLiveSettingsChange?.(patch);
  };

  const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const inputEl = e.currentTarget;
    const file = inputEl.files?.[0];
    if (!file || isProcessing) {
      inputEl.value = "";
      return;
    }

    setIsProcessing(true);
    try {
      const processedLogo = await processUploadedLogoFile(file);
      const latest = formDataRef.current;
      setFormData((prev) => ({ ...prev, logo: processedLogo }));
      onLiveSettingsChange?.({ logo: processedLogo });

      await syncBrandLogoAcrossPlatforms({
        logo: processedLogo,
        dynamicAppIcon: latest.dynamicAppIcon,
        appName: latest.appName,
        appDescription: latest.appDescription,
        theme: latest.theme,
        logoBgColor: latest.logoBgColor,
        splashBgColor: latest.splashBgColor,
        logoMaskColor: latest.logoMaskColor,
      });

      playSuccess(latest);
      hapticNotificationSuccess();
      showDialog({
        title: "نجاح",
        message:
          "تم اعتماد الشعار المرفق للإشعارات الخارجية وأيقونة التطبيق تلقائياً. لا تنس حفظ الإعدادات.",
        variant: "success",
      });
    } catch (error: any) {
      playError(formDataRef.current);
      hapticNotificationError();
      showDialog({
        title: "خطأ",
        message: error?.message || "حدث خطأ أثناء معالجة الصورة.",
        variant: "danger",
      });
    } finally {
      inputEl.value = "";
      if (logoInputRef.current) {
        logoInputRef.current.value = "";
      }
      setIsProcessing(false);
    }
  };

  const handleDeleteLogo = async () => {
    if (isProcessing || isApplyingScreenIcon) return;
    const latest = formDataRef.current;
    playClick(latest);
    hapticImpactLight();
    setIsProcessing(true);
    try {
      saveBootMaskedLogoCache("");
      invalidateLogoMaskCache();

      setFormData((prev) => ({
        ...prev,
        logo: undefined,
        dynamicAppIcon: undefined,
      }));
      onLiveSettingsChange?.({
        logo: undefined,
        dynamicAppIcon: undefined,
      });

      await syncBrandLogoAcrossPlatforms({
        logo: undefined,
        dynamicAppIcon: undefined,
        appName: latest.appName,
        appDescription: latest.appDescription,
        theme: latest.theme,
        logoBgColor: latest.logoBgColor,
        splashBgColor: latest.splashBgColor,
        logoMaskColor: latest.logoMaskColor,
      });
    } finally {
      if (logoInputRef.current) {
        logoInputRef.current.value = "";
      }
      setIsProcessing(false);
    }
  };

  const handleApplyScreenIcon = async () => {
    if (isApplyingScreenIcon || isProcessing) return;
    const latest = formDataRef.current;
    playClick(latest);
    hapticImpactLight();
    setIsApplyingScreenIcon(true);
    try {
      const res = await installOrUpdateScreenAppIcon({
        logo: latest.logo,
        appName: latest.appName,
        appDescription: latest.appDescription,
        theme: latest.theme,
        logoBgColor: latest.logoBgColor,
        splashBgColor: latest.splashBgColor,
        logoMaskColor: latest.logoMaskColor,
      });
      if (res.success) {
        playSuccess(latest);
        hapticNotificationSuccess();
      } else {
        playError(latest);
        hapticNotificationError();
      }
      showDialog({
        title: res.success ? "تم تطبيق الشعار والألوان" : "تنبيه الأيقونة",
        message: res.message,
        variant: res.success ? "success" : "info",
      });
      await refreshBrandingStatus();
    } catch (err: any) {
      playError(latest);
      hapticNotificationError();
      showDialog({
        title: "تنبيه الأيقونة",
        message: err?.message || "تعذر تحديث أيقونة التطبيق على الجهاز.",
        variant: "danger",
      });
    } finally {
      setIsApplyingScreenIcon(false);
    }
  };

  const handleGrantBrandingPermission = async () => {
    if (!brandingStatus || isGrantingBrandingPerm || isApplyingScreenIcon) return;
    const latest = formDataRef.current;
    playClick(latest);
    hapticImpactLight();
    setIsGrantingBrandingPerm(true);
    try {
      const granted = await requestPermission(brandingStatus.permissionId);
      await refreshBrandingStatus();
      if (granted) {
        playSuccess(latest);
        hapticNotificationSuccess();
      } else {
        playError(latest);
        hapticNotificationError();
      }
      showDialog({
        title: granted ? "تم تفعيل صلاحية الأيقونة" : "تحتاج إجراء إضافي",
        message: granted
          ? `تم منح صلاحيات الأيقونة الرئيسية وألوان الشاشة الافتتاحية على بيئة ${brandingStatus.label} بنجاح.`
          : `تعذر التفعيل التلقائي على بيئة ${brandingStatus.label}. يمكنك فتح صفحة الصلاحيات للمراجعة اليدوية.`,
        variant: granted ? "success" : "info",
      });
    } catch (err: any) {
      playError(latest);
      hapticNotificationError();
      showDialog({
        title: "تنبيه الصلاحيات",
        message: err?.message || "تعذر منح صلاحيات الأيقونة والشاشة الافتتاحية.",
        variant: "danger",
      });
    } finally {
      setIsGrantingBrandingPerm(false);
    }
  };

  return (
    <div className="animate-fade-in max-w-3xl mx-auto space-y-6">
      {/* 1. Branding Card */}
      <div className="bg-white dark:bg-slate-800 p-5 rounded-3xl border border-slate-200 dark:border-slate-700 shadow-sm">
        <div className="flex items-center gap-2 mb-4 pb-2 border-b border-slate-100 dark:border-slate-700">
          <ImageIcon
            size={22}
            className="text-amber-600 dark:text-amber-500 shrink-0"
          />
          <h3 className="font-bold text-slate-800 dark:text-white text-sm">
            الهوية البصرية
          </h3>
        </div>

        <div className="flex items-start gap-4 mb-6">
          <div className="relative group shrink-0">
            <div className="w-24 h-24 bg-transparent rounded-2xl border-2 border-dashed border-amber-500/40 flex items-center justify-center overflow-hidden transition-colors hover:border-amber-400">
              {isProcessing ? (
                <Loader2 className="animate-spin text-amber-500" />
              ) : (
                <Logo
                  src={formData.logo}
                  variant="appearance"
                  logoBgColor={effectiveLogoBg}
                  logoMaskColor={effectiveMaskColor}
                  className="w-full h-full object-contain p-2 drop-shadow-sm"
                />
              )}
            </div>
            <label className="absolute inset-0 cursor-pointer flex flex-col items-center justify-center opacity-0 group-hover:opacity-100 bg-black/50 rounded-2xl transition-opacity">
              <Upload size={24} className="text-white mb-1" />
              <span className="text-[10px] text-white font-bold">
                تغيير
              </span>
              <input
                ref={logoInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={handleLogoUpload}
                disabled={isProcessing}
              />
            </label>
          </div>

          <div className="flex-1 space-y-3">
            <div>
              <label className="text-[10px] font-bold text-slate-500 uppercase mb-1 block">
                اسم التطبيق
              </label>
              <input
                type="text"
                value={formData.appName}
                onChange={(e) => {
                  const newName = e.target.value;
                  setFormData((prev) => ({
                    ...prev,
                    appName: newName,
                  }));
                  onLiveSettingsChange?.({ appName: newName });
                }}
                className="w-full p-2.5 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-sm font-bold text-slate-900 dark:text-white focus:border-amber-500 outline-none"
                placeholder="أندرو"
              />
              <span className="text-[10px] text-slate-400 dark:text-slate-500 block mt-1">
                سيتم اعتماد هذا الاسم ديناميكياً في شريط العنوان، الواجهات، الفواتير، الإيصالات، شاشة القفل، وكافة أقسام التطبيق.
              </span>
            </div>
            <div>
              <label className="text-[10px] font-bold text-slate-500 uppercase mb-1 block">
                الوصف المختصر
              </label>
              <input
                type="text"
                value={formData.appDescription}
                onChange={(e) => {
                  const newDesc = e.target.value;
                  setFormData((prev) => ({
                    ...prev,
                    appDescription: newDesc,
                  }));
                  onLiveSettingsChange?.({ appDescription: newDesc });
                }}
                className="w-full p-2.5 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-white focus:border-amber-500 outline-none"
                placeholder="لا ندعي التميز بل نصنعه"
              />
            </div>
          </div>
        </div>

        {/* Brand Icon Background, Splash Screen Background & Logo Mask Controls */}
        <div className="mb-5 pt-4 border-t border-slate-100 dark:border-slate-700/70 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="text-xs font-bold text-slate-800 dark:text-white">
                ألوان الشعار والأيقونة والشاشة الافتتاحية (الهاتف والكمبيوتر)
              </h4>
              <p className="text-[10px] text-slate-400 dark:text-slate-500 mt-0.5">
                تُطبَّق مباشرة على الأيقونة الرئيسية للتطبيق، الشاشة الافتتاحية، الويدجت، والإشعارات الخارجية دون إنشاء اختصارات مكررة
              </p>
            </div>
            <button
              type="button"
              onClick={() =>
                handleBrandColorUpdate({
                  logoBgColor: "transparent",
                  splashBgColor: "#0f172a",
                  logoMaskColor: "gold",
                })
              }
              className="text-[11px] font-bold text-amber-600 dark:text-amber-400 hover:underline"
            >
              استعادة الافتراضي
            </button>
          </div>

          {/* Live Preview: Installed App Icon & Splash Screen */}
          <div className="grid grid-cols-2 gap-3">
            <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-700/80 flex flex-col items-center justify-center gap-2">
              <span className="text-[10px] font-bold text-slate-500 dark:text-slate-400">
                معاينة أيقونة التثبيت (الهاتف / الكمبيوتر)
              </span>
              <div
                className="w-16 h-16 rounded-2xl p-2 flex items-center justify-center shadow-md border border-black/10 dark:border-white/10 transition-colors"
                style={{ backgroundColor: effectiveIconTileBg }}
              >
                <Logo
                  src={formData.logo}
                  variant="appearance"
                  logoBgColor="transparent"
                  logoMaskColor={effectiveMaskColor}
                  className="w-full h-full object-contain"
                />
              </div>
              <span className="text-[10px] font-bold text-slate-700 dark:text-slate-200 truncate max-w-full">
                {formData.appName || "أندرو"}
              </span>
            </div>

            <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-700/80 flex flex-col items-center justify-center gap-2">
              <span className="text-[10px] font-bold text-slate-500 dark:text-slate-400">
                معاينة الشاشة الافتتاحية
              </span>
              <div
                className="w-full h-24 rounded-xl flex flex-col items-center justify-center gap-1.5 shadow-inner border border-black/10 dark:border-white/10 transition-colors px-2"
                style={{ backgroundColor: effectiveSplashBg }}
              >
                <Logo
                  src={formData.logo}
                  variant="appearance"
                  logoBgColor={effectiveLogoBg}
                  logoMaskColor={effectiveMaskColor}
                  className="w-11 h-11 object-contain"
                />
                <span
                  className={`text-[10px] font-extrabold truncate max-w-full ${
                    isLightSplash ? "text-slate-800" : "text-amber-400"
                  }`}
                >
                  {formData.appName || "أندرو"}
                </span>
              </div>
            </div>
          </div>

          {/* 1. Logo Background Color */}
          <div className="space-y-1.5">
            <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block">
              لون خلفية الشعار
            </label>
            <div className="flex flex-wrap items-center gap-2">
              {LOGO_BG_PRESETS.map((preset) => {
                const isSelected = effectiveLogoBg === preset.value;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() =>
                      handleBrandColorUpdate({ logoBgColor: preset.value })
                    }
                    title={preset.label}
                    className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-[11px] font-bold transition ${
                      isSelected
                        ? "border-amber-500 bg-amber-500/10 text-amber-700 dark:text-amber-300 shadow-sm"
                        : "border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/60 text-slate-600 dark:text-slate-300 hover:border-amber-400/60"
                    }`}
                  >
                    <span
                      className="w-4 h-4 rounded-full border border-slate-300 dark:border-slate-600 shrink-0"
                      style={
                        preset.value === "transparent"
                          ? {
                              backgroundImage:
                                "linear-gradient(45deg, #cbd5e1 25%, transparent 25%), linear-gradient(-45deg, #cbd5e1 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #cbd5e1 75%), linear-gradient(-45deg, transparent 75%, #cbd5e1 75%)",
                              backgroundSize: "8px 8px",
                              backgroundPosition: "0 0, 0 4px, 4px -4px, -4px 0",
                            }
                          : { backgroundColor: preset.value }
                      }
                    />
                    <span>{preset.label}</span>
                  </button>
                );
              })}
              <label className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/60 text-[11px] font-bold text-slate-600 dark:text-slate-300 cursor-pointer hover:border-amber-400/60">
                <input
                  type="color"
                  value={
                    /^#[0-9a-f]{6}$/i.test(effectiveLogoBg)
                      ? effectiveLogoBg
                      : "#0f172a"
                  }
                  onChange={(e) =>
                    handleBrandColorUpdate({ logoBgColor: e.target.value }, true)
                  }
                  className="w-4 h-4 rounded border-0 bg-transparent p-0 cursor-pointer"
                />
                <span>لون مخصص</span>
              </label>
            </div>
          </div>

          {/* 2. Splash Screen Background Color */}
          <div className="space-y-1.5">
            <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block">
              لون خلفية الشاشة الافتتاحية للتطبيق
            </label>
            <div className="flex flex-wrap items-center gap-2">
              {SPLASH_BG_PRESETS.map((preset) => {
                const isSelected = effectiveSplashBg.toLowerCase() === preset.value.toLowerCase();
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() =>
                      handleBrandColorUpdate({ splashBgColor: preset.value })
                    }
                    title={preset.label}
                    className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-[11px] font-bold transition ${
                      isSelected
                        ? "border-amber-500 bg-amber-500/10 text-amber-700 dark:text-amber-300 shadow-sm"
                        : "border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/60 text-slate-600 dark:text-slate-300 hover:border-amber-400/60"
                    }`}
                  >
                    <span
                      className="w-4 h-4 rounded-full border border-slate-300 dark:border-slate-600 shrink-0"
                      style={{ backgroundColor: preset.value }}
                    />
                    <span>{preset.label}</span>
                  </button>
                );
              })}
              <label className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/60 text-[11px] font-bold text-slate-600 dark:text-slate-300 cursor-pointer hover:border-amber-400/60">
                <input
                  type="color"
                  value={
                    /^#[0-9a-f]{6}$/i.test(effectiveSplashBg)
                      ? effectiveSplashBg
                      : "#0f172a"
                  }
                  onChange={(e) =>
                    handleBrandColorUpdate({ splashBgColor: e.target.value }, true)
                  }
                  className="w-4 h-4 rounded border-0 bg-transparent p-0 cursor-pointer"
                />
                <span>لون مخصص</span>
              </label>
            </div>
          </div>

          {/* 3. Logo Mask Color / Gradient */}
          <div className="space-y-1.5">
            <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block">
              لون ماسك الشعار (داخل التطبيق وعند التثبيت)
            </label>
            <div className="flex flex-wrap items-center gap-2">
              {LOGO_MASK_PRESETS.map((preset) => {
                const isSelected = effectiveMaskColor === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() =>
                      handleBrandColorUpdate({ logoMaskColor: preset.id })
                    }
                    title={preset.label}
                    className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-[11px] font-bold transition ${
                      isSelected
                        ? "border-amber-500 bg-amber-500/10 text-amber-700 dark:text-amber-300 shadow-sm"
                        : "border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/60 text-slate-600 dark:text-slate-300 hover:border-amber-400/60"
                    }`}
                  >
                    <span
                      className="w-4 h-4 rounded-full border border-slate-300 dark:border-slate-600 shrink-0"
                      style={{ background: resolveLogoMaskCssBackground(preset.id) }}
                    />
                    <span>{preset.label}</span>
                  </button>
                );
              })}
              <label className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/60 text-[11px] font-bold text-slate-600 dark:text-slate-300 cursor-pointer hover:border-amber-400/60">
                <input
                  type="color"
                  value={
                    /^#[0-9a-f]{6}$/i.test(effectiveMaskColor)
                      ? effectiveMaskColor
                      : "#fbbf24"
                  }
                  onChange={(e) =>
                    handleBrandColorUpdate({ logoMaskColor: e.target.value }, true)
                  }
                  className="w-4 h-4 rounded border-0 bg-transparent p-0 cursor-pointer"
                />
                <span>لون مخصص</span>
              </label>
            </div>
          </div>
        </div>

        <div className="pt-3 border-t border-slate-100 dark:border-slate-700/70 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
              <CheckCircle2 size={14} className="text-emerald-500 shrink-0" />
              يُستخدم الشعار المرفق وألوانه تلقائياً جوار الإشعارات الخارجية وعلى شاشة الهاتف والكمبيوتر
            </span>
            {formData.logo && (
              <button
                type="button"
                onClick={handleDeleteLogo}
                disabled={isProcessing || isApplyingScreenIcon}
                className="text-xs text-red-500 hover:text-red-600 font-bold flex items-center gap-1 transition"
              >
                <Trash2 size={12} /> حذف الشعار واستخدام الافتراضي
              </button>
            )}
          </div>

          {brandingStatus && (
            <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-700/80 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold">
                  <span className="text-slate-700 dark:text-slate-200 flex items-center gap-1">
                    <Globe size={13} className="text-amber-500 shrink-0" />
                    البيئة النشطة: {brandingStatus.label}
                  </span>
                  <span className="text-slate-400">•</span>
                  <span
                    className={
                      brandingStatus.permissionsGranted
                        ? "text-emerald-600 dark:text-emerald-400"
                        : "text-amber-600 dark:text-amber-400"
                    }
                  >
                    {brandingStatus.permissionsGranted
                      ? "الصلاحية ممنوحة"
                      : "بانتظار التفعيل"}
                  </span>
                </div>
                <span className="text-[10px] font-bold text-slate-500 dark:text-slate-400">
                  الأيقونة: {brandingStatus.activeIcon}
                </span>
              </div>
              <p className="text-[10px] text-slate-500 dark:text-slate-400 leading-relaxed">
                {brandingStatus.details}
              </p>
              <div className="flex flex-wrap items-center gap-3 text-[10px] font-bold text-slate-600 dark:text-slate-300">
                <span className="flex items-center gap-1">
                  <CheckCircle2
                    size={12}
                    className={
                      brandingStatus.supportsDynamicIcon
                        ? "text-emerald-500"
                        : "text-slate-400"
                    }
                  />
                  تبديل الأيقونة الرئيسية:{" "}
                  {brandingStatus.supportsDynamicIcon ? "مفعّل" : "غير مدعوم"}
                </span>
                <span className="flex items-center gap-1">
                  <CheckCircle2
                    size={12}
                    className={
                      brandingStatus.supportsSplashColor
                        ? "text-emerald-500"
                        : "text-slate-400"
                    }
                  />
                  التحكم بلون الشاشة الافتتاحية:{" "}
                  {brandingStatus.supportsSplashColor ? "مفعّل" : "غير مدعوم"}
                </span>
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleApplyScreenIcon}
              disabled={isApplyingScreenIcon || isProcessing}
              className="px-3 py-2 rounded-xl bg-amber-500/10 hover:bg-amber-500/20 text-amber-700 dark:text-amber-300 border border-amber-500/30 text-xs font-bold flex items-center gap-1.5 transition active:scale-95"
            >
              {isApplyingScreenIcon ? (
                <Loader2 size={14} className="animate-spin" />
              ) : (
                <Smartphone size={14} />
              )}
              تطبيق الشعار والألوان على الأيقونة الرئيسية
            </button>

            {brandingStatus && !brandingStatus.permissionsGranted && (
              <button
                type="button"
                onClick={handleGrantBrandingPermission}
                disabled={isGrantingBrandingPerm || isApplyingScreenIcon}
                className="px-3 py-2 rounded-xl bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 text-xs font-bold flex items-center gap-1.5 transition active:scale-95"
              >
                {isGrantingBrandingPerm ? (
                  <Loader2 size={14} className="animate-spin" />
                ) : (
                  <Shield size={14} />
                )}
                منح وتفعيل صلاحية الأيقونة والشاشة
              </button>
            )}

            {onOpenPermissions && (
              <button
                type="button"
                onClick={() => {
                  playClick(formData);
                  hapticImpactLight();
                  onOpenPermissions();
                }}
                className="px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-700/60 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold flex items-center gap-1.5 transition active:scale-95"
              >
                <Shield size={14} />
                صلاحيات الشعار والأيقونة والشاشة الافتتاحية
              </button>
            )}
          </div>
        </div>
      </div>

      {/* 2. Theme & Interface Card */}
      <div className="bg-white dark:bg-slate-800 p-5 rounded-3xl border border-slate-200 dark:border-slate-700 shadow-sm">
        <div className="flex items-center gap-2 mb-4 pb-2 border-b border-slate-100 dark:border-slate-700">
          <Palette
            size={22}
            className="text-amber-600 dark:text-amber-500 shrink-0"
          />
          <h3 className="font-bold text-slate-800 dark:text-white text-sm">
            المظهر والواجهة
          </h3>
        </div>

        <div className="space-y-4">
          <div>
            <label className="text-xs font-bold text-slate-500 mb-2 block">
              النمط اللوني
            </label>
            <div className="grid grid-cols-3 gap-2">
              {THEME_OPTIONS.map((opt) => (
                <button
                  type="button"
                  key={opt.id}
                  onClick={() => {
                    playClick(formData);
                    hapticImpactLight();
                    setFormData((prev) => ({ ...prev, theme: opt.id }));
                  }}
                  className={`flex flex-col items-center justify-center gap-2 py-3 rounded-xl border-2 transition-all ${
                    formData.theme === opt.id
                      ? "border-amber-500 bg-amber-50 dark:bg-amber-900/20 text-amber-700 dark:text-amber-300 shadow-sm"
                      : "border-slate-100 dark:border-slate-800 text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800"
                  }`}
                >
                  <opt.i size={20} />{" "}
                  <span className="text-[10px] font-bold">{opt.l}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center justify-between p-3 bg-slate-50 dark:bg-slate-900 rounded-xl border border-slate-100 dark:border-slate-800">
            <div>
              <span className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-0.5">
                كثافة الواجهة
              </span>
              <span className="text-[10px] text-slate-400">
                تحكم في حجم العناصر
              </span>
            </div>
            <div className="flex bg-white dark:bg-slate-800 p-1 rounded-lg border border-slate-200 dark:border-slate-700">
              <button
                type="button"
                onClick={() => {
                  playClick(formData);
                  hapticImpactLight();
                  setFormData((prev) => ({
                    ...prev,
                    uiDensity: "comfortable",
                  }));
                }}
                className={`p-1.5 rounded-md transition ${
                  formData.uiDensity === "comfortable"
                    ? "bg-slate-100 dark:bg-slate-700 text-slate-900 dark:text-white shadow-sm"
                    : "text-slate-400"
                }`}
                title="مريح (Comfortable)"
              >
                <Maximize2 size={16} />
              </button>
              <button
                type="button"
                onClick={() => {
                  playClick(formData);
                  hapticImpactLight();
                  setFormData((prev) => ({ ...prev, uiDensity: "compact" }));
                }}
                className={`p-1.5 rounded-md transition ${
                  !formData.uiDensity || formData.uiDensity === "compact"
                    ? "bg-slate-100 dark:bg-slate-700 text-slate-900 dark:text-white shadow-sm"
                    : "text-slate-400"
                }`}
                title="مكثف (Compact)"
              >
                <Minimize2 size={16} />
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* 3. Numbers & Formats */}
      <div className="bg-white dark:bg-slate-800 p-5 rounded-3xl border border-slate-200 dark:border-slate-700 shadow-sm">
        <div className="flex items-center gap-2 mb-4 pb-2 border-b border-slate-100 dark:border-slate-700">
          <Globe
            size={22}
            className="text-amber-600 dark:text-amber-500 shrink-0"
          />
          <h3 className="font-bold text-slate-800 dark:text-white text-sm">
            الأرقام والتنسيقات
          </h3>
        </div>

        <div className="space-y-6">
          {/* Line 2: Deposit selection */}
          <div>
            <div className="mb-2">
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                العربون الافتراضي تلقائياً
              </label>
            </div>
            <div className="flex items-center gap-3">
              <div className="flex-[2] flex gap-1.5 p-1 bg-slate-50 dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700">
                {DEPOSIT_PRESETS.map((item) => {
                  const isSelected =
                    (formData.defaultDepositPercent || 0) === item.val;
                  return (
                    <button
                      type="button"
                      key={item.val}
                      onClick={() => {
                        playClick(formData);
                        hapticImpactLight();
                        setFormData((prev) => ({
                          ...prev,
                          defaultDepositPercent: item.val,
                        }));
                      }}
                      className={`flex-1 py-1.5 px-2 rounded-lg text-xs font-bold transition-all ${
                        isSelected
                          ? "bg-amber-500 text-white shadow-sm"
                          : "text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                      }`}
                    >
                      {item.label}
                    </button>
                  );
                })}
              </div>
              <div className="w-24 shrink-0 flex items-center bg-slate-50 dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700 px-3 h-9">
                <input
                  type="number"
                  min="0"
                  max="100"
                  value={formData.defaultDepositPercent || 0}
                  onChange={(e) => {
                    const nextDeposit = clampDepositPercent(e.target.value);
                    setFormData((prev) => ({
                      ...prev,
                      defaultDepositPercent: nextDeposit,
                    }));
                  }}
                  placeholder="أخرى"
                  className="w-full bg-transparent text-xs font-bold text-center text-slate-900 dark:text-white outline-none"
                />
                <span className="text-xs font-bold text-slate-400 shrink-0 select-none">
                  %
                </span>
              </div>
            </div>
          </div>

          {/* Units & Numerals */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300 mb-2 block">
                وحدة القياس
              </label>
              <div className="flex gap-1.5 p-1 bg-slate-50 dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700">
                {MEASUREMENT_UNITS.map((unit) => {
                  const isSelected =
                    (formData.measurementUnit || "cm") === unit.id;
                  return (
                    <button
                      type="button"
                      key={unit.id}
                      onClick={() => {
                        playClick(formData);
                        hapticImpactLight();
                        setFormData((prev) => ({
                          ...prev,
                          measurementUnit: unit.id,
                        }));
                      }}
                      className={`flex-1 py-1.5 rounded-lg text-xs font-bold transition-all ${
                        isSelected
                          ? "bg-amber-500 text-white shadow-sm"
                          : "text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                      }`}
                    >
                      {unit.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300 mb-2 block">
                رسم شكل الأرقام (تنسيق الترقيم)
              </label>
              <div className="flex gap-1.5 p-1 bg-slate-50 dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700">
                {NUMBER_FORMAT_OPTIONS.map((fmt) => {
                  const isSelected =
                    (formData.numberFormatStyle || "western") === fmt.id;
                  return (
                    <button
                      type="button"
                      key={fmt.id}
                      data-no-digit-shape="true"
                      onClick={() => {
                        playClick(formData);
                        hapticImpactLight();
                        setFormData((prev) => ({
                          ...prev,
                          numberFormatStyle: fmt.id,
                        }));
                        applyGlobalDigitStyle(fmt.id);
                        onLiveSettingsChange?.({ numberFormatStyle: fmt.id });
                      }}
                      className={`flex-1 py-1.5 rounded-lg text-xs font-bold transition-all ${
                        isSelected
                          ? "bg-amber-500 text-white shadow-sm"
                          : "text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                      }`}
                    >
                      {fmt.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default AppearanceSettingsTab;
