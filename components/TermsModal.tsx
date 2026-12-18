import React, { useEffect } from "react";
import {
  X,
  Mail,
  ScrollText,
  CheckCircle2,
  HardDrive,
  ShieldOff,
  Cloud,
  Cpu,
  ExternalLink,
} from "lucide-react";
import { useAppStore } from "../store/useAppStore";
import { playCancel } from "../services/audioService";
import { useBackButton } from "../hooks/useBackButton";
import { getEffectiveAppVersion } from "../services/otaUpdateService";

const TermsModal: React.FC = () => {
  const isOpen = useAppStore((state) => state.termsOpen);
  const setOpen = useAppStore((state) => state.setTermsOpen);
  const appSettings = useAppStore((state) => state.settings);
  const appName = appSettings.appName?.trim() || "أندرو";
  const currentVersion = getEffectiveAppVersion();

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
        <div className="bg-gradient-to-r from-slate-800 to-slate-900 p-5 pt-[calc(1.25rem+env(safe-area-inset-top))] sm:p-6 text-white relative shrink-0">
          <div className="flex items-center justify-between gap-4 relative z-10">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 bg-white/10 rounded-2xl flex items-center justify-center text-xl backdrop-blur-sm shadow-sm select-none">
                <ScrollText size={24} />
              </div>
              <div>
                <h1 className="text-lg font-black tracking-tight font-sans">
                  شروط الاستخدام والخدمة — {appName}
                </h1>
                <p className="text-xs text-slate-200 opacity-90">
                  اتفاقية استخدام نظام {appName} لإدارة محلات ومشاغل الخياطة (ديسمبر 2026)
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
            <h3 className="text-base font-black text-slate-800 dark:text-white flex items-center gap-2">
              <CheckCircle2 size={18} className="text-amber-500" /> 1. قبول الشروط والغرض من التطبيق
            </h3>
            <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed text-justify">
              باستخدامك لتطبيق <strong className="text-amber-600 dark:text-amber-500">{appName}</strong> (Andrew v{currentVersion}) عبر الويب (PWA)، أندرويد، آيفون وآيباد (iOS)، أو ويندوز، فإنك توافق على هذه الشروط وعلى سياسة الخصوصية. يهدف التطبيق إلى إدارة مشاغل الخياطة وتفصيل الملابس، المقاسات، الطلبات، الطباعة الحرارية، المخزون، المبيعات، الموظفين، والمصروفات.
            </p>
          </section>

          <section className="space-y-2 pb-4 border-b border-slate-100 dark:border-slate-800">
            <h3 className="text-base font-black text-slate-800 dark:text-white flex items-center gap-2">
              <Cloud size={18} className="text-amber-500" /> 2. التكامل الاختياري مع خدمات Google
            </h3>
            <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed text-justify">
              الربط بحساب Google اختياري بالكامل ولا يشترطه التطبيق للعمل المحلي. عند تفعيله يدوياً، تُستخدم صلاحية <code className="font-mono text-xs px-1 bg-slate-100 dark:bg-slate-800 rounded">drive.file</code> للنسخ الاحتياطي وتحديثات التطبيق الخاصة بك على Drive فقط، وصلاحية <code className="font-mono text-xs px-1 bg-slate-100 dark:bg-slate-800 rounded">gmail.send</code> لإرسال الرسائل التي تطلبها فقط، وفقاً لسياسة بيانات مستخدم خدمات Google API.
            </p>
          </section>

          <section className="space-y-2 pb-4 border-b border-slate-100 dark:border-slate-800">
            <h3 className="text-base font-black text-slate-800 dark:text-white flex items-center gap-2">
              <Cpu size={18} className="text-amber-500" /> 3. التحديثات السحابية (OTA) وبيئة البناء بدون حاسوب
            </h3>
            <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed text-justify">
              يتحمل المستخدم مسؤولية مصدر حزم التحديث المرفوعة على حسابه الشخصي في Google Drive أو المطبّقة على جهازه، وكذلك أمان وصلاحية رمز GitHub الشخصي ومستودع العمل عند تشغيل مهام البناء السحابي (APK / EXE / IPA). يمكن الرجوع للنسخة الافتراضية في أي وقت من تبويبة التحديثات والبناء.
            </p>
          </section>

          <section className="space-y-2 pb-4 border-b border-slate-100 dark:border-slate-800">
            <h3 className="text-base font-black text-slate-800 dark:text-white flex items-center gap-2">
              <HardDrive size={18} className="text-slate-600 dark:text-slate-400" /> 4. مسؤولية الحفظ والبيانات والأمان والتنبيهات
            </h3>
            <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed text-justify">
              تُحفظ قواعد البيانات محلياً على جهاز المستخدم، وتقع مسؤولية تأمين الجهاز، الرمز السري PIN، وكلمة مرور تشفير النسخ الاحتياطية على عاتق المستخدم. كما يعتمد انتظام التنبيهات بالخلفية (<span className="font-mono text-xs" dir="ltr">Web Push</span>) والاتصال بطابعات البلوتوث على أذونات وإعدادات توفير الطاقة في نظام التشغيل.
            </p>
          </section>

          <section className="space-y-2">
            <h3 className="text-base font-black text-slate-800 dark:text-white flex items-center gap-2">
              <ShieldOff size={18} className="text-slate-600 dark:text-slate-400" /> 5. إخلاء المسؤولية والملكية الفكرية
            </h3>
            <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed text-justify">
              يُقدَّم التطبيق «كما هو» لدعم إدارة المشاغل، وتعود جميع حقوق العلامة التجارية والبرمجة للنظام لمطور تطبيق «{appName}».
            </p>
          </section>

          {/* Support section */}
          <div className="bg-slate-50 dark:bg-slate-900/60 p-4 rounded-2xl border border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 text-xs">
            <div className="space-y-1">
              <div className="text-slate-500 dark:text-slate-400 font-sans text-[11px] font-semibold">
                البريد الإلكتروني المعتمد للمطور
              </div>
              <div className="text-sm font-bold text-amber-600 dark:text-amber-500 font-mono select-all flex items-center gap-1.5" dir="ltr">
                <Mail size={14} className="shrink-0 text-slate-400" />
                ndrew7533@gmail.com
              </div>
            </div>
            <a
              href="/terms"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 text-amber-600 dark:text-amber-400 font-bold hover:underline"
            >
              <ExternalLink size={14} />
              فتح الشروط عبر الويب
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
            className="px-6 py-2.5 bg-slate-800 hover:bg-slate-900 text-white text-xs font-bold rounded-xl transition shadow-sm cursor-pointer active:scale-95 font-sans"
          >
            العودة للتطبيق
          </button>
        </div>
      </div>
    </div>
  );
};

export default TermsModal;
