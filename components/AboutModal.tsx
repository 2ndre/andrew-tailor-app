import React, { useEffect } from "react";
import {
  X,
  Mail,
  Info,
  Smartphone,
  Monitor,
  Globe,
  Cloud,
  Printer,
  BellRing,
  Scissors,
  ShieldCheck,
  ScrollText,
  ExternalLink,
} from "lucide-react";
import { useAppStore } from "../store/useAppStore";
import { playCancel } from "../services/audioService";
import { useBackButton } from "../hooks/useBackButton";
import {
  fetchMultiPlatformVersions,
  getEffectiveAppVersion,
  getNativeSystemAppInfo,
  subscribeToAppVersionChange,
} from "../services/otaUpdateService";

const AboutModal: React.FC = () => {
  const isOpen = useAppStore((state) => state.aboutOpen);
  const setOpen = useAppStore((state) => state.setAboutOpen);
  const setPrivacyOpen = useAppStore((state) => state.setPrivacyOpen);
  const setTermsOpen = useAppStore((state) => state.setTermsOpen);
  const appSettings = useAppStore((state) => state.settings);
  const appName = appSettings.appName?.trim() || "أندرو";
  const [currentVersion, setCurrentVersion] = React.useState(() => getEffectiveAppVersion());

  useEffect(() => {
    const unsub = subscribeToAppVersionChange((ver) => setCurrentVersion(ver));
    return unsub;
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    setCurrentVersion(getEffectiveAppVersion());
    void Promise.all([
      getNativeSystemAppInfo(true).catch(() => null),
      fetchMultiPlatformVersions().catch(() => null),
    ]).then(() => {
      setCurrentVersion(getEffectiveAppVersion());
    });
  }, [isOpen]);

  const handleClose = () => {
    playCancel();
    setOpen(false);
  };

  useBackButton(handleClose, isOpen);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && isOpen) {
        handleClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-[999999] flex items-center justify-center p-4 sm:p-6 animate-fade-in"
      dir="rtl"
    >
      <div
        onClick={handleClose}
        className="absolute inset-0 bg-slate-900/60 backdrop-blur-md transition-opacity"
      />

      <div className="relative w-full h-full flex flex-col bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl overflow-hidden focus:outline-none animate-scale-up">
        {/* Header */}
        <div className="bg-gradient-to-r from-slate-900 via-slate-800 to-amber-900 p-5 pt-[calc(1.25rem+env(safe-area-inset-top))] sm:p-6 text-white relative shrink-0">
          <div className="flex items-center justify-between gap-4 relative z-10">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 bg-amber-500/20 border border-amber-400/30 rounded-2xl flex items-center justify-center text-amber-300 backdrop-blur-sm shadow-sm select-none">
                <Info size={24} />
              </div>
              <div>
                <h1 className="text-lg font-black tracking-tight font-sans">
                  عن التطبيق — {appName} (Andrew)
                </h1>
                <p className="text-xs text-amber-100/90">
                  الإصدار {currentVersion} · نظام إدارة محلات ومشاغل الخياطة وتفصيل الملابس
                </p>
              </div>
            </div>
            <button
              onClick={handleClose}
              className="shrink-0 w-10 h-10 bg-white/15 hover:bg-white/25 active:scale-95 rounded-xl flex items-center justify-center transition-all cursor-pointer border-none outline-none text-white shadow-sm"
              title="إغلاق النافذة"
              aria-label="إغلاق النافذة"
            >
              <X size={18} />
            </button>
          </div>
        </div>

        {/* Content Area */}
        <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-6 custom-scrollbar bg-white dark:bg-slate-900">
          <section className="space-y-2 pb-4 border-b border-slate-100 dark:border-slate-800">
            <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed text-justify">
              <strong className="text-amber-600 dark:text-amber-500">{appName} (Andrew)</strong> هو نظام رقمي متكامل لإدارة وتسيير أعمال مشاغل الخياطة وأتيليهات الأزياء. يعمل محلياً بالكامل دون اتصال إنترنت ودون اشتراط تسجيل دخول، مع دعم اختياري للنسخ الاحتياطي والتحديثات الفورية عبر Google Drive وبيئة البناء السحابي بدون حاسوب.
            </p>
            <p dir="ltr" className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
              <strong>Andrew ({appName}) v{currentVersion}</strong> is an offline-first tailoring atelier, POS, inventory, and measurement management platform with optional Google Drive encrypted backups, OTA web updates, and Web Push reminders.
            </p>
          </section>

          {/* Supported Platforms */}
          <section className="space-y-3 pb-4 border-b border-slate-100 dark:border-slate-800">
            <h3 className="text-sm font-black text-slate-800 dark:text-white">
              المنصات المدعومة (4 بيئات تشغيل متكاملة)
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 flex items-start gap-2.5">
                <Globe size={18} className="text-amber-500 shrink-0 mt-0.5" />
                <div>
                  <div className="font-bold text-slate-800 dark:text-white">الويب وتطبيق المتصفح (PWA)</div>
                  <div className="text-slate-500 dark:text-slate-400 mt-0.5">تثبيت فوري من المتصفح وعمل كامل دون اتصال.</div>
                </div>
              </div>
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 flex items-start gap-2.5">
                <Smartphone size={18} className="text-emerald-500 shrink-0 mt-0.5" />
                <div>
                  <div className="font-bold text-slate-800 dark:text-white">أندرويد (Android APK)</div>
                  <div className="text-slate-500 dark:text-slate-400 mt-0.5">تطبيق أصلي بالبصمة والإشعارات والطابعات الحرارية.</div>
                </div>
              </div>
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 flex items-start gap-2.5">
                <Smartphone size={18} className="text-sky-500 shrink-0 mt-0.5" />
                <div>
                  <div className="font-bold text-slate-800 dark:text-white">آيفون وآيباد (iOS / IPA)</div>
                  <div className="text-slate-500 dark:text-slate-400 mt-0.5">متوافق مع iOS وشاشات الآيفون وتطبيق Safari PWA.</div>
                </div>
              </div>
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 flex items-start gap-2.5">
                <Monitor size={18} className="text-indigo-500 shrink-0 mt-0.5" />
                <div>
                  <div className="font-bold text-slate-800 dark:text-white">ويندوز المكتبي (Windows EXE)</div>
                  <div className="text-slate-500 dark:text-slate-400 mt-0.5">تجربة سطح مكتب سريعة للكاشير والطباعة الحرارية.</div>
                </div>
              </div>
            </div>
          </section>

          {/* Core Modules */}
          <section className="space-y-3 pb-4 border-b border-slate-100 dark:border-slate-800">
            <h3 className="text-sm font-black text-slate-800 dark:text-white">
              أبرز الإمكانات والمزايا
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <div className="p-3 rounded-xl bg-amber-50/70 dark:bg-amber-950/20 border border-amber-200/80 dark:border-amber-900/40">
                <Scissors size={16} className="text-amber-600 dark:text-amber-400 mb-1.5" />
                <div className="font-bold text-slate-800 dark:text-slate-100">المقاسات والطلبات والأولوية</div>
                <div className="text-slate-600 dark:text-slate-400 mt-0.5">عزل خلفيات الصور محلياً، الملاحظات الصوتية، والترتيب الذكي للتسليم.</div>
              </div>
              <div className="p-3 rounded-xl bg-amber-50/70 dark:bg-amber-950/20 border border-amber-200/80 dark:border-amber-900/40">
                <Printer size={16} className="text-amber-600 dark:text-amber-400 mb-1.5" />
                <div className="font-bold text-slate-800 dark:text-slate-100">الطباعة والكاشير والمخزون</div>
                <div className="text-slate-600 dark:text-slate-400 mt-0.5">حفظ طابعة البلوتوث المختارة تلقائياً، الباركود، والمبيعات والمرتجعات.</div>
              </div>
              <div className="p-3 rounded-xl bg-amber-50/70 dark:bg-amber-950/20 border border-amber-200/80 dark:border-amber-900/40">
                <BellRing size={16} className="text-amber-600 dark:text-amber-400 mb-1.5" />
                <div className="font-bold text-slate-800 dark:text-slate-100">تنبيهات مجدولة وDrive OTA</div>
                <div className="text-slate-600 dark:text-slate-400 mt-0.5">إشعارات بالخلفية عند الإغلاق، تحديث من Drive، وبناء سحابي بدون حاسوب.</div>
              </div>
            </div>
          </section>

          {/* Google Limited Use + Quick Nav */}
          <section className="space-y-3">
            <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 text-xs text-slate-600 dark:text-slate-300 flex items-start gap-2.5">
              <Cloud size={18} className="text-amber-500 shrink-0 mt-0.5" />
              <div>
                تستخدم صلاحيات Google اختيارياً (<span className="font-mono" dir="ltr">drive.file</span> و<span className="font-mono" dir="ltr">gmail.send</span>) وفق التزام صارم بسياسة بيانات مستخدم خدمات Google API (Limited Use).
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  setPrivacyOpen(true);
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/50 text-amber-700 dark:text-amber-400 text-xs font-bold cursor-pointer hover:bg-amber-100 dark:hover:bg-amber-900/40 transition"
              >
                <ShieldCheck size={14} />
                سياسة الخصوصية · Privacy Policy
              </button>
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  setTermsOpen(true);
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold cursor-pointer hover:bg-slate-200 dark:hover:bg-slate-700 transition"
              >
                <ScrollText size={14} />
                شروط الخدمة · Terms of Service
              </button>
            </div>
          </section>

          {/* Support section */}
          <div className="bg-slate-50 dark:bg-slate-900/60 p-4 rounded-2xl border border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 text-xs">
            <div className="space-y-1">
              <div className="text-slate-500 dark:text-slate-400 font-sans text-[11px] font-semibold">
                البريد الإلكتروني المعتمد للمطور والدعم
              </div>
              <div className="text-sm font-bold text-amber-600 dark:text-amber-500 font-mono select-all flex items-center gap-1.5" dir="ltr">
                <Mail size={14} className="shrink-0 text-slate-400" />
                ndrew7533@gmail.com
              </div>
            </div>
            <a
              href="/about"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 text-amber-600 dark:text-amber-400 font-bold hover:underline"
            >
              <ExternalLink size={14} />
              فتح صفحة عن التطبيق عبر الويب
            </a>
          </div>
        </div>

        {/* Footer controls */}
        <div className="p-4 sm:p-5 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/30 flex justify-between items-center gap-3 shrink-0">
          <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400 select-none">
            برنامج {appName} · v{currentVersion} · December 2026
          </div>
          <button
            onClick={handleClose}
            className="px-6 py-2.5 bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold rounded-xl transition shadow-sm cursor-pointer active:scale-95"
          >
            العودة للتطبيق
          </button>
        </div>
      </div>
    </div>
  );
};

export default AboutModal;
