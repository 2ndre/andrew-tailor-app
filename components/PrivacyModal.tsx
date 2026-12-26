import React, { useEffect } from "react";
import {
  X,
  Mail,
  Lock,
  ShieldCheck,
  Info,
  Cloud,
  Activity,
  BellRing,
  ExternalLink,
} from "lucide-react";
import { useAppStore } from "../store/useAppStore";
import { playCancel } from "../services/audioService";
import { useBackButton } from "../hooks/useBackButton";
import {
  fetchMultiPlatformVersions,
  getEffectiveAppVersion,
  subscribeToAppVersionChange,
} from "../services/otaUpdateService";

const PrivacyModal: React.FC = () => {
  const isOpen = useAppStore((state) => state.privacyOpen);
  const setOpen = useAppStore((state) => state.setPrivacyOpen);
  const appSettings = useAppStore((state) => state.settings);
  const appName = appSettings.appName?.trim() || "أندرو";
  const [currentVersion, setCurrentVersion] = React.useState(() => getEffectiveAppVersion());

  useEffect(() => {
    return subscribeToAppVersionChange((ver) => setCurrentVersion(ver));
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    setCurrentVersion(getEffectiveAppVersion());
    void fetchMultiPlatformVersions().then(() => {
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
        <div className="bg-gradient-to-r from-amber-600 to-amber-700 p-5 pt-[calc(1.25rem+env(safe-area-inset-top))] sm:p-6 text-white relative shrink-0">
          <div className="flex items-center justify-between gap-4 relative z-10">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 bg-white/10 rounded-2xl flex items-center justify-center text-xl backdrop-blur-sm shadow-sm select-none">
                <ShieldCheck size={24} />
              </div>
              <div>
                <h1 className="text-lg font-black tracking-tight font-sans">
                  سياسة الخصوصية وأمان البيانات — {appName}
                </h1>
                <p className="text-xs text-amber-50 opacity-90">
                  دليل حماية البيانات، المنصات المعتمدة، وتفاصيل Google API (ديسمبر 2026)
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
          {/* 1. Definition */}
          <section className="space-y-2 pb-4 border-b border-slate-100 dark:border-slate-800">
            <h3 className="text-base font-black text-slate-800 dark:text-white flex items-center gap-2">
              <Info className="text-amber-500" size={18} /> 1. التعريف بالتطبيق والمنصات
            </h3>
            <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed text-justify">
              تطبيق <strong className="text-amber-600 dark:text-amber-500">{appName}</strong> (Andrew v{currentVersion}) هو نظام متكامل لإدارة محلات ومشاغل الخياطة وتفصيل الملابس عبر الويب (PWA)، أندرويد (<span className="font-mono text-xs" dir="ltr">com.andrew.tailorapp</span>)، آيفون وآيباد (iOS)، وويندوز. يعمل محلياً بالكامل لتسجيل المقاسات والطلبات والمخزون والكاشير والموظفين والمصروفات دون اشتراط تسجيل الدخول.
            </p>
          </section>

          {/* 2. Google API Scopes & Limited Use */}
          <section className="space-y-3 pb-4 border-b border-slate-100 dark:border-slate-800">
            <h3 className="text-base font-black text-slate-800 dark:text-white flex items-center gap-2">
              <Cloud className="text-amber-500" size={18} /> 2. صلاحيات Google الاختيارية وسياسة الاستخدام المحدود
            </h3>
            <div className="p-4 sm:p-5 bg-amber-50/80 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-900/40 rounded-2xl text-slate-700 dark:text-slate-300 space-y-3">
              <p className="text-xs sm:text-sm font-semibold leading-relaxed text-slate-800 dark:text-slate-100">
                يخضع استخدام تطبيق «{appName}» ونقله لأي معلومات من واجهات برمجة تطبيقات Google لـ{" "}
                <a
                  href="https://developers.google.com/terms/api-services-user-data-policy"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-amber-700 dark:text-amber-400 underline font-bold"
                >
                  سياسة بيانات مستخدم خدمات Google API (Limited Use)
                </a>
                . لا نبيع أو نؤجر بياناتك ولا نستخدمها للإعلانات أو لتدريب نماذج الذكاء الاصطناعي.
              </p>
              <div className="space-y-2 text-xs">
                <div className="bg-white dark:bg-slate-950 p-3 rounded-xl border border-amber-100 dark:border-amber-900/30">
                  <div className="font-mono font-bold text-amber-700 dark:text-amber-400" dir="ltr">
                    https://www.googleapis.com/auth/drive.file
                  </div>
                  <p className="mt-1 text-slate-600 dark:text-slate-400">
                    إنشاء واستعادة ملف النسخة الاحتياطية (<span className="font-mono">Andrew_System_Database.json</span>) وحزم التحديث السحابي الخاصة بالتطبيق (<span className="font-mono">Andrew_App_Update_Package.zip</span>) فقط دون الوصول لأي ملفات شخصية أخرى في Google Drive.
                  </p>
                </div>
                <div className="bg-white dark:bg-slate-950 p-3 rounded-xl border border-amber-100 dark:border-amber-900/30">
                  <div className="font-mono font-bold text-amber-700 dark:text-amber-400" dir="ltr">
                    https://www.googleapis.com/auth/gmail.send
                  </div>
                  <p className="mt-1 text-slate-600 dark:text-slate-400">
                    إرسال رسائل استعادة الرمز السري PIN أو الفواتير الصادرة بناءً على طلبك فقط دون قراءة أو فحص رسائل صندوق الوارد.
                  </p>
                </div>
                <div className="bg-white dark:bg-slate-950 p-3 rounded-xl border border-amber-100 dark:border-amber-900/30">
                  <div className="font-mono font-bold text-amber-700 dark:text-amber-400" dir="ltr">
                    openid · profile · email
                  </div>
                  <p className="mt-1 text-slate-600 dark:text-slate-400">
                    التحقق من الهوية وعرض الاسم والبريد الإلكتروني للحساب المتصل في إعدادات المزامنة.
                  </p>
                </div>
              </div>
            </div>
          </section>

          {/* 3. Local Data & Device Permissions */}
          <section className="space-y-2 pb-4 border-b border-slate-100 dark:border-slate-800">
            <h3 className="text-base font-black text-slate-800 dark:text-white flex items-center gap-2">
              <Activity className="text-amber-500" size={18} /> 3. البيانات المحفوظة محلياً وأذونات الجهاز
            </h3>
            <ul className="list-disc list-inside space-y-1.5 text-sm text-slate-600 dark:text-slate-400">
              <li>سجلات العملاء والقياسات، الطلبات والفواتير، مبيعات الكاشير والمخزون، شؤون الموظفين، المصروفات، وتقويم العمل تُحفظ محلياً في جهازك (<span className="font-mono text-xs" dir="ltr">IndexedDB / LocalStorage</span>).</li>
              <li>أداة عزل خلفيات صور الموديلات تعمل محلياً على جهازك بالكامل ولا ترفع صور العملاء إلى خوادم خارجية.</li>
              <li>أذونات الكاميرا والميكروفون والبلوتوث والبصمة تُستخدم محلياً فقط لتشغيل الماسح الضوئي والملاحظات الصوتية والطابعات الحرارية (مع حفظ معرف الطابعة للاتصال التلقائي) وقفل التطبيق.</li>
            </ul>
          </section>

          {/* 4. Notifications & Optional Cloud Build */}
          <section className="space-y-2 pb-4 border-b border-slate-100 dark:border-slate-800">
            <h3 className="text-base font-black text-slate-800 dark:text-white flex items-center gap-2">
              <BellRing className="text-amber-500" size={18} /> 4. الإشعارات بالخلفية (Web Push) والبناء السحابي
            </h3>
            <ul className="list-disc list-inside space-y-1.5 text-sm text-slate-600 dark:text-slate-400">
              <li>عند تفعيل التنبيهات المجدولة وإشعارات الدفع (<span className="font-mono text-xs" dir="ltr">Web Push</span>)، تُستخدم بيانات الاشتراك حصراً لإيصال تنبيهات التسليم والمخزون والملاحظات حتى عند إغلاق التطبيق.</li>
              <li>إذا أدخلت رمز وصول GitHub (<span className="font-mono text-xs" dir="ltr">PAT</span>) اختيارياً في تبويبة التحديثات والبناء لبناء نسخ APK أو EXE أو IPA، يُحفظ محلياً ويُمرَّر عبر HTTPS إلى GitHub API فقط عند بدء البناء أو التنزيل بطلبك.</li>
            </ul>
          </section>

          {/* 5. Deletion & Revocation */}
          <section className="space-y-2">
            <h3 className="text-base font-black text-slate-800 dark:text-white flex items-center gap-2">
              <Lock className="text-amber-500" size={18} /> 5. الحماية وحق حذف البيانات وإلغاء الربط
            </h3>
            <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed text-justify">
              تنتقل البيانات مباشرة عبر HTTPS/TLS مع دعم التشفير الاختياري بكلمة مرور (<span className="font-mono text-xs" dir="ltr">AES-256-GCM</span>). يمكنك مسح البيانات المحلية في أي وقت من الإعدادات، أو فصل حساب Google وإلغاء الصلاحيات فوراً من صفحة أمان حسابك:
              {" "}
              <a
                href="https://myaccount.google.com/permissions"
                target="_blank"
                rel="noopener noreferrer"
                className="text-amber-600 dark:text-amber-400 underline font-bold"
                dir="ltr"
              >
                myaccount.google.com/permissions
              </a>
              .
            </p>
          </section>

          {/* Support section */}
          <div className="bg-slate-50 dark:bg-slate-900/60 p-4 rounded-2xl border border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 text-xs">
            <div className="space-y-1">
              <div className="text-slate-500 dark:text-slate-400 font-sans text-[11px] font-semibold">
                البريد الإلكتروني المعتمد للمطور والخصوصية
              </div>
              <div className="text-sm font-bold text-amber-600 dark:text-amber-500 font-mono select-all flex items-center gap-1.5" dir="ltr">
                <Mail size={14} className="shrink-0 text-slate-400" />
                ndrew7533@gmail.com
              </div>
            </div>
            <a
              href="/privacy"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 text-amber-600 dark:text-amber-400 font-bold hover:underline"
            >
              <ExternalLink size={14} />
              فتح الوثيقة الكاملة عبر الويب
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

export default PrivacyModal;
