import React, { useState } from "react";
import { Capacitor } from "@capacitor/core";
import {
  Download,
  Monitor,
  Smartphone,
  X,
  Check,
  Copy,
  Share,
  ExternalLink,
} from "lucide-react";
import { usePWAInstall } from "../hooks/usePWAInstall";
import { useBackButton } from "../hooks/useBackButton";
import { isElectron } from "../services/platformService";

interface PWAInstallButtonProps {
  variant?: "default" | "compact";
  className?: string;
  onActionComplete?: () => void;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  variant = "default",
  className = "",
  onActionComplete,
}) => {
  const {
    isInstallable,
    isInstalled,
    isPrompting,
    isIOS,
    isMacOSSafari,
    isDesktop,
    isInAppBrowser,
    install,
  } = usePWAInstall();
  const [showGuideModal, setShowGuideModal] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);

  useBackButton(() => setShowGuideModal(false), showGuideModal, 40);

  // Never show browser install controls when already running inside standalone PWA, Capacitor native, or Electron
  if (isInstalled || Capacitor.isNativePlatform() || isElectron()) {
    return null;
  }

  const handleDirectInstall = async () => {
    const accepted = await install();
    if (accepted) {
      onActionComplete?.();
    }
  };

  const handleCopyLink = async () => {
    if (typeof window === "undefined") return;
    try {
      await navigator.clipboard.writeText(window.location.origin);
      setCopiedUrl(true);
      setTimeout(() => setCopiedUrl(false), 2500);
    } catch {}
  };

  // Direct one-click Chromium browser install (Desktop Chrome/Edge + Android Chrome/Samsung)
  if (isInstallable) {
    return (
      <button
        type="button"
        disabled={isPrompting}
        onClick={() => void handleDirectInstall()}
        className={`flex items-center justify-center gap-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-900 font-bold shadow-lg shadow-amber-500/20 transition-all duration-200 hover:scale-[1.02] active:scale-95 whitespace-nowrap shrink-0 disabled:opacity-60 ${
          variant === "compact" ? "min-h-[40px] px-3.5 py-2 text-xs" : "min-h-[44px] px-4 py-2.5 text-xs"
        } ${className}`}
      >
        {isDesktop ? <Monitor size={15} /> : <Download size={15} />}
        <span>
          {isPrompting
            ? "جاري التثبيت..."
            : isDesktop
            ? "تثبيت التطبيق على الكمبيوتر"
            : "تثبيت التطبيق على الجهاز"}
        </span>
      </button>
    );
  }

  // Platform-specific guided install button (iOS Safari, macOS Safari, In-App WebView, or Firefox/pre-prompt browsers)
  const guideLabel = isInAppBrowser
    ? "افتح في المتصفح للتثبيت"
    : isIOS
    ? "تثبيت على الآيفون (iOS)"
    : isMacOSSafari
    ? "تثبيت على Mac (Safari)"
    : isDesktop
    ? "تثبيت التطبيق من المتصفح"
    : "تثبيت التطبيق على الهاتف";

  const guideTitle = isInAppBrowser
    ? "تثبيت التطبيق عبر المتصفح الأساسي"
    : isIOS
    ? "تثبيت التطبيق على آيفون / آيباد"
    : isMacOSSafari
    ? "تثبيت التطبيق على جهاز Mac"
    : "تثبيت تطبيق أندرو من المتصفح";

  return (
    <>
      <button
        type="button"
        onClick={() => setShowGuideModal(true)}
        className={`flex items-center justify-center gap-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 font-bold transition-all duration-200 hover:scale-[1.02] active:scale-95 whitespace-nowrap shrink-0 ${
          variant === "compact" ? "min-h-[40px] px-3.5 py-2 text-xs" : "min-h-[44px] px-4 py-2.5 text-xs"
        } ${className}`}
      >
        {isDesktop ? (
          <Monitor size={15} className="text-amber-500 shrink-0" />
        ) : (
          <Smartphone size={15} className="text-amber-500 shrink-0" />
        )}
        <span>{guideLabel}</span>
      </button>

      {showGuideModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={guideTitle}
          className="fixed inset-0 z-[1000] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 animate-fade-in"
          dir="rtl"
          onClick={() => setShowGuideModal(false)}
        >
          <div
            className="w-full max-w-sm rounded-2xl bg-white dark:bg-slate-900 p-6 shadow-2xl border border-slate-200 dark:border-slate-800 animate-scale-up text-right"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex justify-between items-center mb-4 pb-3 border-b border-slate-100 dark:border-slate-800">
              <h3 className="text-sm font-black text-slate-800 dark:text-slate-100 flex items-center gap-2">
                {isDesktop ? (
                  <Monitor className="text-amber-500 shrink-0" size={18} />
                ) : (
                  <Smartphone className="text-amber-500 shrink-0" size={18} />
                )}
                <span>{guideTitle}</span>
              </h3>
              <button
                type="button"
                onClick={() => setShowGuideModal(false)}
                className="hover:bg-slate-100 dark:hover:bg-slate-800 p-1.5 rounded-full transition text-slate-400 hover:text-slate-600 dark:hover:text-slate-300"
                aria-label="إغلاق"
              >
                <X size={18} />
              </button>
            </div>

            {isInAppBrowser ? (
              <div className="space-y-3 text-xs text-slate-600 dark:text-slate-300 leading-relaxed font-medium">
                <p className="flex items-start gap-2">
                  <ExternalLink size={15} className="text-amber-500 shrink-0 mt-0.5" />
                  <span>
                    أنت تفتح التطبيق حالياً داخل متصفح تطبيق آخر. لتثبيت التطبيق كتطبيق مستقل يعمل بدون إنترنت:
                  </span>
                </p>
                <p>1. اضغط على قائمة الخيارات (⋮ أو زر المشاركة) واختر <strong>فتح في المتصفح (Open in Chrome / Safari)</strong>.</p>
                <p>2. بعدها اضغط على <strong>تثبيت التطبيق</strong> أو <strong>إضافة إلى الشاشة الرئيسية</strong>.</p>
              </div>
            ) : isIOS ? (
              <div className="space-y-2.5 text-xs text-slate-600 dark:text-slate-300 leading-relaxed font-medium">
                <p className="flex items-center gap-1.5">
                  <span>1. اضغط على زر</span>
                  <strong className="inline-flex items-center gap-1 text-slate-900 dark:text-white">
                    <Share size={13} className="text-amber-500" />
                    المشاركة (Share)
                  </strong>
                  <span>في شريط Safari.</span>
                </p>
                <p>2. مرر لأسفل القائمة واختر <strong>إضافة إلى الصفحة الرئيسية (Add to Home Screen)</strong>.</p>
                <p>3. اضغط على <strong>إضافة (Add)</strong> لتثبيت أندرو بأيقونة مستقلة على شاشتك.</p>
              </div>
            ) : isMacOSSafari ? (
              <div className="space-y-2.5 text-xs text-slate-600 dark:text-slate-300 leading-relaxed font-medium">
                <p>1. من شريط قوائم Safari العلوي افتح قائمة <strong>ملف (File)</strong>.</p>
                <p>2. اختر <strong>إضافة إلى شريط Dock (Add to Dock)</strong>.</p>
                <p>3. اضغط <strong>إضافة (Add)</strong> لتشغيل أندرو كبرنامج مستقل على Mac.</p>
              </div>
            ) : isDesktop ? (
              <div className="space-y-2.5 text-xs text-slate-600 dark:text-slate-300 leading-relaxed font-medium">
                <p>1. في متصفح <strong>Chrome</strong> أو <strong>Edge</strong> اضغط على أيقونة التثبيت (⊕ / شاشة بسهم) الموجودة في شريط العنوان بالأعلى.</p>
                <p>2. أو افتح قائمة المتصفح (⋮) ← <strong>البث والحفظ والمشاركة</strong> ← <strong>تثبيت التطبيق (Install)</strong>.</p>
                <p>3. سيظهر التطبيق كبرنامج مستقل على سطح المكتب ويعمل بدون إنترنت.</p>
              </div>
            ) : (
              <div className="space-y-2.5 text-xs text-slate-600 dark:text-slate-300 leading-relaxed font-medium">
                <p>1. افتح التطبيق في متصفح <strong>Google Chrome</strong> أو <strong>Edge</strong>.</p>
                <p>2. اضغط على قائمة المتصفح (⋮) في الأعلى ثم اختر <strong>تثبيت التطبيق</strong> أو <strong>الإضافة إلى الشاشة الرئيسية</strong>.</p>
              </div>
            )}

            <div className="mt-5 flex items-center gap-2">
              <button
                type="button"
                onClick={() => void handleCopyLink()}
                className="flex-1 min-h-[40px] rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 py-2 px-3 text-xs font-bold transition flex items-center justify-center gap-1.5"
              >
                {copiedUrl ? <Check size={14} className="text-emerald-500" /> : <Copy size={14} />}
                <span>{copiedUrl ? "تم نسخ الرابط" : "نسخ الرابط"}</span>
              </button>
              <button
                type="button"
                onClick={() => setShowGuideModal(false)}
                className="flex-1 min-h-[40px] rounded-xl bg-amber-500 py-2 px-3 text-xs font-bold text-slate-900 hover:bg-amber-600 transition"
              >
                حسناً
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
