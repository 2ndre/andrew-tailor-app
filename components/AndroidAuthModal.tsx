import React, { useState, useEffect, useRef } from "react";
import {
  Cloud,
  CheckCircle2,
  ExternalLink,
  Copy,
  ArrowRight,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Loader2,
  Key,
  Mail,
  HardDrive,
  Info,
  X,
  RefreshCw,
  Zap,
  AlertTriangle,
  ChevronDown,
} from "lucide-react";
import { Capacitor } from "@capacitor/core";
import { Browser } from "@capacitor/browser";
import { Clipboard } from "@capacitor/clipboard";
import { App as CapacitorApp } from "@capacitor/app";
import * as googleDrive from "../services/googleDriveService";
import { useBackButton } from "../hooks/useBackButton";
import { formatArabicError } from "../services/errorHelper";

interface AndroidAuthModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (info?: any) => void;
  clientId: string;
  clientSecret?: string;
  redirectUri?: string;
}

export const AndroidAuthModal: React.FC<AndroidAuthModalProps> = ({
  isOpen,
  onClose,
  onSuccess,
  clientId,
  clientSecret,
  redirectUri,
}) => {
  useBackButton(onClose, isOpen);
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [authUrl, setAuthUrl] = useState("");
  const [pastedCodeOrUrl, setPastedCodeOrUrl] = useState("");
  const [isVerifying, setIsVerifying] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [clipboardDetected, setClipboardDetected] = useState(false);
  const [copiedFeedback, setCopiedFeedback] = useState(false);
  const verifyingRef = useRef(false);
  const closingRef = useRef(false);
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showSuccessAndAutoClose = (delayMs = 850) => {
    if (closingRef.current) return;
    closingRef.current = true;
    setErrorMsg("");
    setIsVerifying(false);
    setStep(3);
    if (closeTimerRef.current) clearTimeout(closeTimerRef.current);
    closeTimerRef.current = setTimeout(() => {
      onClose();
    }, delayMs);
  };

  useEffect(() => {
    return () => {
      if (closeTimerRef.current) clearTimeout(closeTimerRef.current);
    };
  }, []);

  // Generate OAuth URL based on parameters
  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    closingRef.current = false;
    verifyingRef.current = false;
    if (closeTimerRef.current) {
      clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }

    setErrorMsg("");
    setIsVerifying(false);
    setPastedCodeOrUrl("");
    setClipboardDetected(false);
    setCopiedFeedback(false);
    setStep(1);

    // Check if already authenticated or can restore silently
    googleDrive.restoreSession().then(async (restored) => {
      if (cancelled) return;
      if (restored && googleDrive.hasToken()) {
        try {
          const info = await googleDrive.getUserInfo();
          if (cancelled) return;
          onSuccess(info);
        } catch {
          if (cancelled) return;
          onSuccess();
        }
        onClose();
      }
    }).catch(() => {});

    if (googleDrive.hasToken()) {
      googleDrive.getUserInfo().then((info) => {
        if (cancelled) return;
        onSuccess(info);
        onClose();
      }).catch(() => {
        if (cancelled) return;
        onSuccess();
        onClose();
      });
      return () => {
        cancelled = true;
      };
    }

    // Map legacy IDs to normalized platform Web Client ID for browser authorization flow
    const effectiveClientId = googleDrive.normalizeClientIdForPlatform(
      clientId,
      Capacitor.getPlatform() === "ios" ? "ios" : "web"
    );

    const effectiveRedirect = redirectUri || "https://localhost";
    Promise.all([
      googleDrive.getLastConnectedEmail().catch(() => null),
      googleDrive.hasClientSecretAvailable(undefined, clientSecret).catch(() => false),
      googleDrive.preparePkcePair().catch(() => null),
      googleDrive.hasRefreshToken().catch(() => false),
    ])
      .then(([lastEmail, hasSecret, pkce, hasRf]) => {
        if (cancelled) return;
        const url = googleDrive.buildGoogleOAuthUrl({
          clientId: effectiveClientId,
          redirectUri: effectiveRedirect,
          loginHint: lastEmail,
          forceConsent: Boolean(hasSecret && !hasRf),
          responseType: hasSecret ? "code" : "token",
          codeChallenge: hasSecret ? pkce?.challenge : undefined,
        });
        setAuthUrl(url);
      })
      .catch(() => {
        if (cancelled) return;
        setAuthUrl(
          googleDrive.buildGoogleOAuthUrl({
            clientId: effectiveClientId,
            redirectUri: effectiveRedirect,
            forceConsent: Boolean(clientSecret?.trim()),
            responseType: clientSecret?.trim() ? "code" : "token",
          })
        );
      });

    // Auto check clipboard immediately
    checkClipboardForAuthCode();

    return () => {
      cancelled = true;
    };
  }, [isOpen, clientId, clientSecret, redirectUri]);

  // Listen for successful OAuth deep link / global auth success and close modal automatically
  useEffect(() => {
    if (!isOpen) return;

    const handleGlobalAuthSuccess = () => {
      showSuccessAndAutoClose(750);
    };

    const handleResume = () => {
      if (googleDrive.hasToken()) {
        showSuccessAndAutoClose(650);
        return;
      }
      checkClipboardForAuthCode(true);
    };

    window.addEventListener("google-auth-success", handleGlobalAuthSuccess);
    window.addEventListener("focus", handleResume);

    let appStateHandle: any = null;
    if (Capacitor.isNativePlatform()) {
      appStateHandle = CapacitorApp.addListener("appStateChange", (state) => {
        if (state.isActive) {
          handleResume();
        }
      });
    }

    return () => {
      window.removeEventListener("google-auth-success", handleGlobalAuthSuccess);
      window.removeEventListener("focus", handleResume);
      if (appStateHandle && typeof appStateHandle.then === "function") {
        appStateHandle.then((h: any) => h.remove?.());
      }
    };
  }, [isOpen]);

  const checkClipboardForAuthCode = async (autoSubmitIfFound = false) => {
    if (closingRef.current || googleDrive.hasToken()) {
      if (googleDrive.hasToken()) showSuccessAndAutoClose(650);
      return;
    }
    try {
      let text = "";
      if (Capacitor.isNativePlatform()) {
        const { value } = await Clipboard.read();
        text = value || "";
      } else if (navigator.clipboard) {
        text = await navigator.clipboard.readText().catch(() => "");
      }

      if (
        text &&
        (text.includes("access_token=") ||
          text.includes("code=") ||
          text.includes("localhost") ||
          text.includes("127.0.0.1") ||
          text.includes("andrew://") ||
          text.includes("andrewtailor://") ||
          text.startsWith("4/") ||
          text.startsWith("ya29."))
      ) {
        setPastedCodeOrUrl(text);
        setClipboardDetected(true);
        setStep(2);

        if (autoSubmitIfFound && !verifyingRef.current && !closingRef.current) {
          void handleVerify(text);
        }
      }
    } catch {
      // Clipboard read may be blocked
    }
  };

  const handleOpenBrowser = async () => {
    setErrorMsg("");
    if (!authUrl) {
      setErrorMsg("رابط المصادقة غير جاهز بعد، يرجى الانتظار لحظة والمحاولة مجدداً.");
      return;
    }
    setStep(2);
    try {
      if (Capacitor.isNativePlatform()) {
        await Browser.open({ url: authUrl });
      } else {
        const link = document.createElement("a");
        link.href = authUrl;
        link.target = "_blank";
        link.rel = "noopener noreferrer";
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
      }
    } catch (e: any) {
      setErrorMsg("تعذر فتح المتصفح تلقائياً. يمكنك نسخ الرابط بالأسفل وفتحه يدوياً.");
    }
  };

  const handleCopyAuthUrl = async () => {
    try {
      if (Capacitor.isNativePlatform()) {
        await Clipboard.write({ string: authUrl });
      } else if (navigator.clipboard) {
        await navigator.clipboard.writeText(authUrl);
      }
      setCopiedFeedback(true);
      setTimeout(() => setCopiedFeedback(false), 3500);
    } catch {
      setErrorMsg("تعذر نسخ الرابط تلقائياً. يرجى استخدام زر فتح المتصفح مباشرة.");
    }
  };

  const handleVerify = async (textToVerify?: string) => {
    if (verifyingRef.current || closingRef.current) return;
    const input = (textToVerify || pastedCodeOrUrl).trim();
    if (!input) {
      setErrorMsg("يرجى لصق الرابط أو رمز التحقق أولاً");
      return;
    }

    verifyingRef.current = true;
    setIsVerifying(true);
    setErrorMsg("");

    try {
      const success = await googleDrive.handleManualUrlToken(input);
      if (success) {
        const userInfo = await googleDrive.getUserInfo().catch(() => null);
        if (!closingRef.current) {
          closingRef.current = true;
          setStep(3);
          closeTimerRef.current = setTimeout(() => {
            onSuccess(userInfo);
            onClose();
          }, 900);
        }
      } else {
        if (googleDrive.hasToken()) {
          showSuccessAndAutoClose(750);
          return;
        }
        const reason = googleDrive.getLastAuthError();
        setErrorMsg(
          reason
            ? formatArabicError(reason, "تعذر التحقق من الرمز أو الرابط. يرجى التأكد من نسخه بالكامل والمحاولة مجدداً.")
            : "تعذر التحقق من الرمز أو الرابط. يرجى التأكد من نسخه بالكامل والمحاولة مجدداً."
        );
      }
    } catch (e: any) {
      setErrorMsg(formatArabicError(e, "حدث خطأ أثناء الاتصال بجوجل"));
    } finally {
      verifyingRef.current = false;
      setIsVerifying(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-[100] bg-slate-900/80 backdrop-blur-md flex items-center justify-center p-4 overflow-y-auto animate-fade-in"
      dir="rtl"
    >
      <div className="w-full max-w-lg bg-white dark:bg-slate-900 rounded-[2rem] shadow-2xl border border-slate-200 dark:border-slate-800 overflow-hidden relative my-auto">
        {/* Header Decor */}
        <div className="bg-gradient-to-l from-amber-500 via-amber-400 to-amber-600 p-6 text-white relative">
          <button
            onClick={onClose}
            className="absolute top-5 left-5 w-8 h-8 rounded-full bg-black/20 hover:bg-black/30 flex items-center justify-center text-white transition-colors"
          >
            <X size={18} />
          </button>
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-2xl bg-white/20 backdrop-blur-sm flex items-center justify-center text-white shadow-inner">
              <Cloud size={28} />
            </div>
            <div>
              <h3 className="text-xl font-black">الربط السحابي الذكي (الجوال والويب)</h3>
              <p className="text-xs text-amber-100 font-medium mt-0.5">
                مزامنة تلقائية دائمة مع Google Drive & Gmail
              </p>
            </div>
          </div>
        </div>

        {/* Stepper Indicator */}
        <div className="px-6 pt-5 pb-2 bg-slate-50 dark:bg-slate-850/50 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between text-xs font-bold">
          <div className={`flex items-center gap-2 ${step >= 1 ? "text-amber-600 dark:text-amber-400" : "text-slate-400"}`}>
            <span className={`w-6 h-6 rounded-full flex items-center justify-center text-xs ${step >= 1 ? "bg-amber-500 text-white shadow-sm" : "bg-slate-200 dark:bg-slate-700"}`}>
              1
            </span>
            <span>الموافقة بجوجل</span>
          </div>
          <div className="h-0.5 w-10 bg-slate-200 dark:bg-slate-700"></div>
          <div className={`flex items-center gap-2 ${step >= 2 ? "text-amber-600 dark:text-amber-400" : "text-slate-400"}`}>
            <span className={`w-6 h-6 rounded-full flex items-center justify-center text-xs ${step >= 2 ? "bg-amber-500 text-white shadow-sm" : "bg-slate-200 dark:bg-slate-700"}`}>
              2
            </span>
            <span>التقاط الرمز</span>
          </div>
          <div className="h-0.5 w-10 bg-slate-200 dark:bg-slate-700"></div>
          <div className={`flex items-center gap-2 ${step === 3 ? "text-emerald-600 dark:text-emerald-400" : "text-slate-400"}`}>
            <span className={`w-6 h-6 rounded-full flex items-center justify-center text-xs ${step === 3 ? "bg-emerald-500 text-white shadow-sm" : "bg-slate-200 dark:bg-slate-700"}`}>
              ✓
            </span>
            <span>اكتمال الربط</span>
          </div>
        </div>

        {/* Content Body */}
        <div className="p-6 space-y-5">
          {step === 1 && (
            <div className="space-y-4">
              <div className="bg-amber-50 dark:bg-amber-950/30 p-4 rounded-2xl border border-amber-200 dark:border-amber-900/40 space-y-3">
                <div className="flex items-center gap-2 text-amber-800 dark:text-amber-300 font-bold text-sm">
                  <ShieldCheck size={18} className="text-amber-600 shrink-0" />
                  <span>الصلاحيات الآمنة المطلوبة للتطبيق:</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                  <div className="flex items-center gap-2 bg-white dark:bg-slate-800 p-2.5 rounded-xl border border-amber-100 dark:border-slate-700 text-slate-700 dark:text-slate-200">
                    <HardDrive size={16} className="text-amber-500 shrink-0" />
                    <span><b>Google Drive:</b> حفظ النسخ واستعادتها</span>
                  </div>
                  <div className="flex items-center gap-2 bg-white dark:bg-slate-800 p-2.5 rounded-xl border border-amber-100 dark:border-slate-700 text-slate-700 dark:text-slate-200">
                    <Mail size={16} className="text-blue-500 shrink-0" />
                    <span><b>Gmail:</b> إرسال الفواتير والتقارير</span>
                  </div>
                </div>
              </div>

              {/* حل وتخطي شاشة تحذير جوجل المطابقة للصور المرفقة */}
              <div className="bg-slate-50 dark:bg-slate-800/90 p-4 rounded-2xl border-2 border-amber-300 dark:border-amber-500/40 space-y-3 shadow-md">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-500/10 text-amber-700 dark:text-amber-300 font-extrabold text-xs">
                    <AlertTriangle size={15} className="text-amber-600 dark:text-amber-400" />
                    حل مشكلة شاشة أمان جوجل (كما في الصور)
                  </span>
                  <span className="text-[10px] text-slate-400 font-mono">تظهر لأول مرة فقط</span>
                </div>

                {/* محاكاة بصرية تفاعلية لشاشة التحذير */}
                <div className="bg-white dark:bg-slate-950 p-3.5 rounded-xl border border-slate-200 dark:border-slate-700/80 space-y-2.5 text-right">
                  <div className="flex items-center gap-2 text-red-600 dark:text-red-400 font-bold text-xs">
                    <div className="w-5 h-5 rounded-full bg-red-100 dark:bg-red-950 flex items-center justify-center shrink-0">
                      ⚠️
                    </div>
                    <span>لم تثبت شركة Google ملكية هذا التطبيق</span>
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                    هذا التنبيه يظهر لأن التطبيق خاص بورشتك لضمان عدم مشاركة البيانات مع أي طرف ثالث. لتجاوزه بأمان:
                  </p>
                  
                  <div className="space-y-2 pt-1 border-t border-slate-100 dark:border-slate-800 text-[11px]">
                    <div className="flex items-center gap-2 p-2 rounded-lg bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-900/50">
                      <span className="w-5 h-5 rounded-full bg-blue-600 text-white flex items-center justify-center text-[10px] font-bold shrink-0">1</span>
                      <span className="text-slate-700 dark:text-slate-200">
                        اضغط على زر <b>"الخيارات المتقدمة" (Advanced)</b> بالأسفل.
                      </span>
                    </div>

                    <div className="flex items-center gap-2 p-2 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900/50">
                      <span className="w-5 h-5 rounded-full bg-emerald-600 text-white flex items-center justify-center text-[10px] font-bold shrink-0">2</span>
                      <span className="text-slate-700 dark:text-slate-200">
                        اضغط على الرابط بالأسفل <b>"الانتقال إلى التطبيق (غير آمن)"</b>.
                      </span>
                    </div>

                    <div className="flex items-center gap-2 p-2 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900/50">
                      <span className="w-5 h-5 rounded-full bg-amber-600 text-white flex items-center justify-center text-[10px] font-bold shrink-0">3</span>
                      <span className="text-slate-700 dark:text-slate-200">
                        وافق على الصلاحيات وانسخ الرابط النهائي بالكامل أو ارجع للتطبيق وسيتم الربط فوراً!
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              <div className="pt-2 flex flex-col gap-2">
                <button
                  type="button"
                  onClick={handleOpenBrowser}
                  className="w-full py-3.5 px-5 bg-gradient-to-r from-amber-500 via-amber-500 to-amber-600 hover:from-amber-600 hover:to-amber-700 text-white rounded-2xl font-black text-sm shadow-lg shadow-amber-500/25 flex items-center justify-center gap-2 transition-all active:scale-[0.98]"
                >
                  <ExternalLink size={18} />
                  <span>فتح متصفح جوجل والموافقة على الأذونات 🚀</span>
                </button>
                <button
                  type="button"
                  onClick={handleCopyAuthUrl}
                  className="w-full py-2.5 px-4 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-750 text-slate-700 dark:text-slate-300 rounded-xl font-bold text-xs flex items-center justify-center gap-2 transition-colors"
                >
                  {copiedFeedback ? (
                    <>
                      <CheckCircle2 size={15} className="text-emerald-600" />
                      <span className="text-emerald-700 dark:text-emerald-400">
                        تم نسخ رابط التفويض! افتحه في أي متصفح وسجل دخولك
                      </span>
                    </>
                  ) : (
                    <>
                      <Copy size={15} />
                      <span>نسخ رابط التفويض المباشر يدوياً</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-700 dark:text-slate-300">
                  الصق رابط التحويل أو رمز التفويض:
                </span>
                <button
                  type="button"
                  onClick={() => checkClipboardForAuthCode(false)}
                  className="text-xs text-amber-600 hover:text-amber-700 font-bold flex items-center gap-1"
                >
                  <RefreshCw size={13} /> فحص الحافظة تلقائياً
                </button>
              </div>

              <div className="relative">
                <textarea
                  rows={3}
                  value={pastedCodeOrUrl}
                  onChange={(e) => setPastedCodeOrUrl(e.target.value)}
                  placeholder="https://localhost/?code=4/0A... أو andrew://oauth2redirect?code=..."
                  className="w-full p-3.5 bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-2xl font-mono text-xs text-slate-800 dark:text-white outline-none focus:ring-2 focus:ring-amber-500 transition-all text-left"
                  dir="ltr"
                />
              </div>

              {clipboardDetected && (
                <div className="p-3 bg-emerald-50 dark:bg-emerald-950/30 rounded-xl border border-emerald-200 dark:border-emerald-900/40 text-emerald-800 dark:text-emerald-300 text-xs flex items-center gap-2">
                  <Sparkles size={16} className="text-emerald-500 shrink-0" />
                  <span>تم التقاط رمز التحقق من الحافظة تلقائياً! اضغط على تأكيد الربط.</span>
                </div>
              )}

              {errorMsg && (
                <div className="p-3 bg-rose-50 dark:bg-rose-950/30 rounded-xl border border-rose-200 dark:border-rose-900/40 text-rose-700 dark:text-rose-300 text-xs">
                  {errorMsg}
                </div>
              )}

              <div className="flex gap-3 pt-2">
                <button
                  type="button"
                  disabled={isVerifying || !pastedCodeOrUrl.trim()}
                  onClick={() => handleVerify()}
                  className="flex-1 py-3.5 px-5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-2xl font-black text-sm shadow-lg shadow-emerald-600/25 flex items-center justify-center gap-2 transition-all disabled:opacity-50 active:scale-[0.98]"
                >
                  {isVerifying ? (
                    <>
                      <Loader2 size={18} className="animate-spin" />
                      <span>جاري تأكيد وحفظ الجلسة...</span>
                    </>
                  ) : (
                    <>
                      <CheckCircle2 size={18} />
                      <span>تأكيد وحفظ الربط السحابي الدائم</span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setStep(1)}
                  className="py-3.5 px-4 bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 rounded-2xl font-bold text-xs hover:bg-slate-200 dark:hover:bg-slate-750 transition-colors"
                >
                  السابق
                </button>
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="py-8 flex flex-col items-center justify-center text-center space-y-3 animate-fade-in">
              <div className="w-16 h-16 rounded-full bg-emerald-100 dark:bg-emerald-900/40 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shadow-xl">
                <CheckCircle2 size={36} />
              </div>
              <h4 className="text-lg font-black text-slate-800 dark:text-white">
                تم الربط السحابي الدائم بنجاح!
              </h4>
              <p className="text-xs text-slate-500 dark:text-slate-400 max-w-xs">
                تم حفظ الجلسة وتفعيل المزامنة على Google Drive و Gmail بنجاح، ولن تحتاج لإعادة طلب الصلاحيات مجدداً.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

