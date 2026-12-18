import React, { useState, useEffect, useRef } from "react";
import {
  Lock,
  ArrowRight,
  HelpCircle,
  Fingerprint,
  Mail,
  ShieldQuestion,
  ChevronLeft,
  ScanFace,
  RefreshCw,
  ShieldCheck,
  ScrollText,
  CheckCircle2,
  Info,
} from "lucide-react";
import { Logo } from "./Logo";
import { useBackButton } from "../hooks/useBackButton";
import { Capacitor } from "@capacitor/core";
import { LocalNotifications } from "@capacitor/local-notifications";
import { useAppStore } from "../store/useAppStore";
import { playError, playSuccess, playClick } from "../services/audioService";
import {
  hapticNotificationError,
  hapticNotificationSuccess,
  hapticImpactMedium,
  hapticImpactLight,
} from "../services/hapticsService";
import {
  isBiometricSupported,
  authenticateBiometric,
  authenticateWithFace,
  authenticateWithFingerprint,
  getBiometricInfo,
  BiometricInfo,
} from "../services/biometricService";
import * as googleDrive from "../services/googleDriveService";
import * as storage from "../services/storageService";
import { normalizeSecurityDigits } from "../services/cryptoService";
import { isElectron, getIpcRenderer, openExternalUrl } from "../services/platformService";
import { formatArabicError } from "../services/errorHelper";

interface LockScreenProps {
  pin: string;
  onUnlock: () => void;
  logo?: string;
  appName?: string;
  userName?: string;
}

type ScreenMode =
  | "pin"
  | "recovery_select"
  | "recovery_question"
  | "reveal_pin";
type BioStatus = "idle" | "checking" | "scanning" | "failed" | "success";

const LockScreen: React.FC<LockScreenProps> = ({
  pin,
  onUnlock,
  logo,
  appName,
  userName,
}) => {
  const [input, setInput] = useState("");
  const [error, setError] = useState(false);
  const [showInfo, setShowInfo] = useState(false);
  const [mode, setMode] = useState<ScreenMode>("pin");
  const [answerInput, setAnswerInput] = useState("");
  const [revealedPin, setRevealedPin] = useState("");
  const [isSendingEmail, setIsSendingEmail] = useState(false);
  const [failedAttempts, setFailedAttempts] = useState(0);
  const [cooldownSeconds, setCooldownSeconds] = useState(0);

  // Biometric State
  const [bioStatus, setBioStatus] = useState<BioStatus>("idle");
  const [bioAvailable, setBioAvailable] = useState(false);
  const [bioInfo, setBioInfo] = useState<BiometricInfo | null>(null);
  const [activeBioMode, setActiveBioMode] = useState<"face" | "fingerprint" | "auto">("auto");
  const bioAvailableRef = useRef(false);
  const autoAuthTriggeredRef = useRef(false);

  const { showDialog, settings, setPrivacyOpen, setTermsOpen, setAboutOpen, updateSettings } = useAppStore();

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Enter") {
        // Form submission handles it, but let's be explicit if not in a form
      } else if (e.key === "Escape") {
        if (mode !== "pin") {
          setMode("pin");
          setAnswerInput("");
          setRevealedPin("");
          setInput("");
          setIsSendingEmail(false);
        }
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [mode]);

  useBackButton(() => {
    setMode("pin");
    setAnswerInput("");
    setRevealedPin("");
    setIsSendingEmail(false);
  }, mode !== "pin");

  // Check Biometric Availability & Auto-Trigger on Mount
  useEffect(() => {
    let isMounted = true;
    const checkAndTriggerBiometric = async () => {
      if (settings.enableBiometric && mode === "pin") {
        try {
          setBioStatus("checking");
          const supported = await isBiometricSupported();
          if (!isMounted) return;

          if (supported) {
            const info = await getBiometricInfo();
            if (!isMounted) return;
            setBioInfo(info);
            bioAvailableRef.current = true;
            setBioAvailable(true);

            // Auto-trigger Face ID / Fingerprint prompt immediately when app opens
            if (!autoAuthTriggeredRef.current) {
              autoAuthTriggeredRef.current = true;
              setTimeout(() => {
                if (isMounted) {
                  performBiometricAuth("auto", true);
                }
              }, 250);
            }
          } else {
            setBioStatus("idle");
          }
        } catch (e) {
          console.error("Biometric availability error", e);
          if (isMounted) setBioStatus("idle");
        }
      }
    };

    checkAndTriggerBiometric();

    return () => {
      isMounted = false;
    };
  }, [settings.enableBiometric, mode]);

  useEffect(() => {
    if (cooldownSeconds <= 0) return;
    const t = setInterval(() => {
      setCooldownSeconds((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => clearInterval(t);
  }, [cooldownSeconds]);

  const performBiometricAuth = async (
    targetMode: "face" | "fingerprint" | "auto" = "auto",
    force: boolean = false
  ) => {
    if (!force && !bioAvailableRef.current && !bioAvailable) return;

    setActiveBioMode(targetMode);
    setBioStatus("scanning");
    try {
      let verified = false;
      const targetApp = appName || "أندرو";

      if (targetMode === "face") {
        verified = await authenticateWithFace(targetApp, "التحقق من بصمة الوجه لفتح النظام");
      } else if (targetMode === "fingerprint") {
        verified = await authenticateWithFingerprint(targetApp, "التحقق من بصمة الإصبع لفتح النظام");
      } else {
        verified = await authenticateBiometric(targetApp, "تأكيد بصمة الوجه أو الإصبع لفتح النظام");
      }

      if (verified) {
        setBioStatus("success");
        setFailedAttempts(0);
        setCooldownSeconds(0);
        playSuccess();
        hapticNotificationSuccess();
        storage.logActivity("SECURITY", "فتح قفل التطبيق عبر المصادقة الحيوية");

        // Brief delay for visual confirmation before unlocking
        setTimeout(() => {
          onUnlock();
        }, 250);
      } else {
        setBioStatus("failed");
        hapticNotificationError();
      }
    } catch (e: any) {
      console.warn("Biometric authentication error:", e);
      setBioStatus("failed");
      hapticNotificationError();
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (cooldownSeconds > 0) {
      playError();
      return;
    }

    const normalizedInput = normalizeSecurityDigits(input);
    const normalizedPin = normalizeSecurityDigits(pin);

    if (normalizedInput && normalizedInput === normalizedPin) {
      setError(false);
      setFailedAttempts(0);
      setCooldownSeconds(0);
      playSuccess();
      hapticNotificationSuccess();
      storage.logActivity("SECURITY", "تم فتح قفل التطبيق بنجاح");
      onUnlock();
    } else {
      const nextAttempts = failedAttempts + 1;
      setFailedAttempts(nextAttempts);
      setError(true);
      playError();
      hapticNotificationError();
      setInput("");
      if (nextAttempts >= 5) {
        setCooldownSeconds(15);
        setFailedAttempts(0);
        storage.logActivity(
          "SECURITY",
          "تنبيه: 5 محاولات إدخال كلمة مرور خاطئة متتالية على شاشة القفل"
        );
      }
      setTimeout(() => setError(false), 500);
    }
  };

  // --- Recovery Actions ---

  const handleSendPasswordEmail = async () => {
    if (isSendingEmail) return;
    playClick();

    setIsSendingEmail(true);

    let email = settings.googleDriveConnectedUser?.email || "";

    // 1. Try to get user info silently
    try {
      const info = await googleDrive.getUserInfo();
      if (info && info.email) {
        email = info.email;
        // Merge with existing settings
        updateSettings({
          ...settings,
          googleDriveConnectedUser: {
            name: info.name || "",
            email: info.email,
            picture: info.picture || "",
            connectedAt: new Date().toISOString(),
          }
        });
      }
    } catch (e) {
      console.warn("Silent user info fetch failed", e);
    }

    // 2. If we still don't have an email, or if token is expired/missing on web,
    // let's prompt the Google login flow right here to authenticate!
    if (!email) {
      try {
        showDialog({
          title: "تأكيد الهوية عبر جوجل",
          message: "لتتمكن من استعادة كلمة المرور تلقائياً، يرجى تسجيل الدخول بحساب جوجل المرتبط لتأكيد هويتك وتجديد الاتصال السحابي.",
          variant: "info",
        });

        await googleDrive.handleAuthClick();
        const authUser = await googleDrive.getUserInfo();
        if (authUser && authUser.email) {
          const preConnectedEmail = settings.googleDriveConnectedUser?.email;
          if (preConnectedEmail && preConnectedEmail.toLowerCase() !== authUser.email.toLowerCase()) {
            setIsSendingEmail(false);
            showDialog({
              title: "الحساب غير متطابق",
              message: `تم تسجيل الدخول باستخدام الحساب (${authUser.email}) وهو غير متطابق مع الحساب المرتبط بالتطبيق مسبقاً (${preConnectedEmail}).`,
              variant: "danger",
            });
            return;
          }

          email = authUser.email;
          updateSettings({
            ...settings,
            googleDriveConnectedUser: {
              name: authUser.name || "",
              email: authUser.email,
              picture: authUser.picture || "",
              connectedAt: new Date().toISOString(),
            }
          });
        }
      } catch (err: any) {
        console.error("Google Auth on lockscreen failed", err);
        setIsSendingEmail(false);
        showDialog({
          title: "فشل التحقق",
          message: `${formatArabicError(err, "تعذر الاتصال بحساب جوجل.")} تأكد من إعدادات جهازك وحاول مرة أخرى.`,
          variant: "danger",
        });
        return;
      }
    }

    if (!email) {
      setIsSendingEmail(false);
      showDialog({
        title: "حساب غير مرتبط",
        message:
          "لم يتم العثور على بريد إلكتروني مرتبط بحساب جوجل. يرجى ربط حساب جوجل الخاص بك من الإعدادات أولاً لتتمكن من استعادة كلمة السر تلقائياً.",
        variant: "danger",
      });
      return;
    }

    try {
      const displayAppName = appName || "أندرو";
      const subject = `استعادة كلمة المرور - تطبيق ${displayAppName}`;
      const displayName = userName || "مستخدم أندرو";
      
      const body = `
        <div dir="rtl" style="font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; background-color: #fffaf5; padding: 40px 20px; text-align: center;">
          <div style="max-width: 480px; margin: 0 auto; background-color: #ffffff; padding: 50px 30px; border-radius: 24px; box-shadow: 0 10px 30px rgba(217, 119, 6, 0.08); border: 1px solid #ffedd5;">
            
            <h1 style="color: #1e293b; font-size: 22px; font-weight: 800; margin-bottom: 25px; margin-top: 0;">مرحباً يا ${displayName} !</h1>
            
            <p style="color: #475569; font-size: 16px; line-height: 1.7; margin-bottom: 35px;">
              يجب عليك تأكيد هويتك لاستعادة كلمة المرور الخاصة بك لتطبيق <strong style="color: #d97706;">${displayAppName}</strong>.<br />
              الرجاء استخدام الرمز التالي في التطبيق:
            </p>
            
            <div style="background-color: #f59e0b; color: #ffffff; font-size: 36px; font-weight: 900; padding: 15px 30px; border-radius: 16px; margin-bottom: 35px; display: inline-block; min-width: 140px; letter-spacing: 6px; box-shadow: 0 8px 20px rgba(245, 158, 11, 0.25);">
              ${pin}
            </div>
            
            <p style="color: #64748b; font-size: 14px; line-height: 1.6; margin-bottom: 0; padding-top: 20px; border-top: 1px dashed #fed7aa;">
              يرجى تجاهل هذا البريد الإلكتروني إذا لم تكن قد طلبت استعادة كلمة المرور.
            </p>
          </div>
          
          <div style="margin-top: 25px; color: #94a3b8; font-size: 11px;">
            نظام ${displayAppName} الذكي &copy; ${new Date().getFullYear()}
          </div>
        </div>
      `;

      let sent = false;
      try {
        sent = await googleDrive.sendEmailViaGmail(email, subject, body);
      } catch (gmailErr) {
        console.warn("Gmail API sending failed, trying secure server SMTP fallback...", gmailErr);
        sent = await googleDrive.sendEmailViaServer(email, subject, body);
      }

      if (!sent) {
        try {
          const mailtoLink = `mailto:${email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent("كلمة المرور الخاصة بك هي: " + pin + "\n\nنظام " + displayAppName + " الذكي")}`;
          await openExternalUrl(mailtoLink);
        } catch (e) {
          console.warn("Mailto fallback failed", e);
        }

        if (Capacitor.isNativePlatform()) {
          try {
            await LocalNotifications.requestPermissions();
            await LocalNotifications.schedule({
              notifications: [
                {
                  title: "استعادة كلمة المرور",
                  body: `كلمة المرور الخاصة بك هي: ${pin}`,
                  id: Math.floor(Math.random() * 100000),
                  schedule: { at: new Date(Date.now() + 1000 * 2) },
                },
              ],
            });
            showDialog({
              title: "إشعار محلي",
              message: "تعذر إرسال البريد عبر الخوادم. تم إرسال كلمة المرور كإشعار محلي على هاتفك (تأكد من تفعيل إشعارات التطبيق).",
              variant: "info",
            });
            setMode("pin");
            return;
          } catch (notifErr) {
            console.error("Local notification fallback failed", notifErr);
            throw new Error("فشل إرسال البريد والإشعار المحلي");
          }
        } else if (isElectron()) {
          const ipc = getIpcRenderer();
          if (ipc) {
            try {
              await ipc.invoke("schedule-notifications", {
                notifications: [
                  {
                    title: "استعادة كلمة المرور",
                    body: `كلمة المرور الخاصة بك هي: ${pin}`,
                    id: Math.floor(Math.random() * 100000),
                    schedule: { at: new Date(Date.now() + 1000 * 2) },
                  },
                ]
              });
            showDialog({
              title: "إشعار محلي",
              message: "تعذر إرسال البريد عبر الخوادم. تم إرسال كلمة المرور كإشعار محلي على جهازك.",
              variant: "info",
            });
            setMode("pin");
            return;
            } catch (notifErr) {
              console.error("Electron notification fallback failed", notifErr);
              throw new Error("فشل إرسال البريد والإشعار المحلي");
            }
          }
        } else if ("Notification" in window) {
          try {
            if (Notification.permission !== "granted") {
              await Notification.requestPermission();
            }
            if (Notification.permission === "granted") {
              new Notification("استعادة كلمة المرور", {
                body: `كلمة المرور الخاصة بك هي: ${pin}`,
              });
              showDialog({
                title: "إشعار محلي",
                message: "تعذر إرسال البريد عبر الخوادم. تم إرسال كلمة المرور كإشعار محلي على جهازك.",
                variant: "info",
              });
              setMode("pin");
              return;
            } else {
              throw new Error("صلاحية الإشعارات غير ممنوحة");
            }
          } catch (notifErr) {
            console.error("Web notification fallback failed", notifErr);
            throw new Error("فشل إرسال البريد والإشعار المحلي");
          }
        } else {
          throw new Error("فشل إرسال البريد عبر واجهة جوجل البرمجية وكذلك خادم SMTP ولا توجد إشعارات مدعومة");
        }
      }

      showDialog({
        title: "تم الإرسال تلقائياً",
        message: `تم إرسال كلمة المرور بنجاح إلى بريدك الإلكتروني: ${email}. تفقد صندوق الوارد الآن.`,
        variant: "success",
      });
      setMode("pin");
    } catch (e: any) {
      console.error("Failed to send background email", e);

      showDialog({
        title: "فشل الإرسال",
        message: formatArabicError(
          e,
          "حدث خطأ أثناء محاولة إرسال البريد الإلكتروني أو الإشعار. يرجى التأكد من اتصالك بالإنترنت ومنح صلاحية الإشعارات للتطبيق."
        ),
        variant: "danger",
      });
    } finally {
      setIsSendingEmail(false);
    }
  };

  const handleSecurityQuestion = () => {
    playClick();
    if (!settings.securityQuestion || !settings.securityAnswer) {
      showDialog({
        title: "غير مفعل",
        message: "لم يتم إعداد سؤال الأمان في الإعدادات مسبقاً.",
        variant: "info",
      });
      return;
    }
    setMode("recovery_question");
  };

  const verifyAnswer = (e: React.FormEvent) => {
    e.preventDefault();
    if (
      answerInput.trim().toLowerCase() ===
      settings.securityAnswer?.trim().toLowerCase()
    ) {
      playSuccess();
      hapticNotificationSuccess();
      setRevealedPin(pin);
      setMode("reveal_pin");
    } else {
      playError();
      hapticNotificationError();
      showDialog({
        title: "خطأ",
        message: "الإجابة غير صحيحة",
        variant: "danger",
      });
    }
  };

  // --- Renders ---

  const renderBiometricSection = () => {
    if (!settings.enableBiometric) return null;

    const hasFace = bioInfo?.hasFace ?? true;
    const hasFingerprint = bioInfo?.hasFingerprint ?? true;
    const showBoth = hasFace && hasFingerprint;

    return (
      <div className="mb-5 flex flex-col items-center justify-center min-h-[90px] animate-fade-in">
        {bioStatus === "scanning" && (
          <div className="flex flex-col items-center">
            <div className="relative">
              <div className="absolute inset-0 bg-amber-500 rounded-full blur-xl opacity-30 animate-ping"></div>
              <div className="w-16 h-16 rounded-2xl bg-amber-500/10 dark:bg-amber-500/20 flex items-center justify-center border-2 border-amber-500 text-amber-500 relative z-10 shadow-lg shadow-amber-500/20">
                {activeBioMode === "face" ? (
                  <ScanFace size={34} className="animate-pulse" />
                ) : activeBioMode === "fingerprint" ? (
                  <Fingerprint size={34} className="animate-pulse" />
                ) : (
                  <div className="flex items-center gap-1">
                    <ScanFace size={24} className="animate-pulse" />
                    <Fingerprint size={24} className="animate-pulse" />
                  </div>
                )}
              </div>
            </div>
            <span className="text-xs font-black text-amber-500 mt-3 animate-pulse">
              {activeBioMode === "face"
                ? "جاري فحص بصمة الوجه (Face ID) تلقائياً..."
                : activeBioMode === "fingerprint"
                ? "جاري فحص بصمة الإصبع (Fingerprint)..."
                : "جاري فحص بصمة الوجه أو الإصبع تلقائياً..."}
            </span>
          </div>
        )}

        {bioStatus === "success" && (
          <div className="flex flex-col items-center animate-scale-up">
            <div className="w-16 h-16 rounded-2xl bg-emerald-500/15 dark:bg-emerald-500/25 flex items-center justify-center border-2 border-emerald-500 text-emerald-500 shadow-lg shadow-emerald-500/20">
              <CheckCircle2 size={34} className="animate-bounce" />
            </div>
            <span className="text-xs font-black text-emerald-500 mt-2.5">
              تم التعرف بنجاح! جاري الدخول...
            </span>
          </div>
        )}

        {bioStatus === "failed" && (
          <div className="flex flex-col items-center gap-2">
            <div className="flex items-center gap-2">
              {hasFace && (
                <button
                  type="button"
                  onClick={() => {
                    hapticImpactMedium();
                    performBiometricAuth("face", true);
                  }}
                  className="px-3.5 py-2 rounded-xl bg-red-500/10 dark:bg-red-900/20 border border-red-400 text-red-500 hover:bg-red-500 hover:text-white transition flex items-center gap-1.5 text-xs font-bold active:scale-95 cursor-pointer"
                >
                  <ScanFace size={16} />
                  <span>إعادة ببصمة الوجه</span>
                </button>
              )}
              {hasFingerprint && (
                <button
                  type="button"
                  onClick={() => {
                    hapticImpactMedium();
                    performBiometricAuth("fingerprint", true);
                  }}
                  className="px-3.5 py-2 rounded-xl bg-red-500/10 dark:bg-red-900/20 border border-red-400 text-red-500 hover:bg-red-500 hover:text-white transition flex items-center gap-1.5 text-xs font-bold active:scale-95 cursor-pointer"
                >
                  <Fingerprint size={16} />
                  <span>إعادة ببصمة الإصبع</span>
                </button>
              )}
            </div>
            <span className="text-[10px] font-bold text-red-400">
              فشل التحقق، اختر وسيلة لإعادة المحاولة
            </span>
          </div>
        )}

        {(bioStatus === "idle" || bioStatus === "checking") && bioAvailable && (
          <div className="flex flex-col items-center">
            {showBoth ? (
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => {
                    hapticImpactMedium();
                    performBiometricAuth("face", true);
                  }}
                  className="flex items-center gap-2 px-3.5 py-2.5 rounded-2xl bg-slate-100 dark:bg-slate-800 border-2 border-amber-500/40 hover:border-amber-500 hover:bg-amber-500/10 text-amber-500 transition shadow-sm group active:scale-95 cursor-pointer"
                  title="فتح ببصمة الوجه"
                >
                  <ScanFace size={24} className="group-hover:scale-110 transition-transform" />
                  <div className="text-right">
                    <span className="text-xs font-black block text-slate-800 dark:text-slate-100 group-hover:text-amber-500">
                      بصمة الوجه
                    </span>
                    <span className="text-[9px] text-slate-400 block -mt-0.5">Face ID</span>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    hapticImpactMedium();
                    performBiometricAuth("fingerprint", true);
                  }}
                  className="flex items-center gap-2 px-3.5 py-2.5 rounded-2xl bg-slate-100 dark:bg-slate-800 border-2 border-amber-500/40 hover:border-amber-500 hover:bg-amber-500/10 text-amber-500 transition shadow-sm group active:scale-95 cursor-pointer"
                  title="فتح ببصمة الإصبع"
                >
                  <Fingerprint size={24} className="group-hover:scale-110 transition-transform" />
                  <div className="text-right">
                    <span className="text-xs font-black block text-slate-800 dark:text-slate-100 group-hover:text-amber-500">
                      بصمة الإصبع
                    </span>
                    <span className="text-[9px] text-slate-400 block -mt-0.5">Touch ID</span>
                  </div>
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => {
                  hapticImpactMedium();
                  performBiometricAuth("auto", true);
                }}
                className="flex flex-col items-center group cursor-pointer transition-all hover:scale-105 active:scale-95"
              >
                <div className="relative">
                  <div className="absolute inset-0 bg-amber-500/20 rounded-2xl blur-md group-hover:opacity-100 opacity-60 transition"></div>
                  <div className="w-16 h-16 rounded-2xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center border-2 border-amber-500/50 text-amber-500 hover:border-amber-500 hover:bg-amber-500/10 transition shadow-md relative z-10">
                    <div className="flex items-center gap-1.5">
                      <ScanFace size={24} />
                      <Fingerprint size={24} />
                    </div>
                  </div>
                </div>
                <span className="text-xs font-black text-slate-700 dark:text-slate-200 mt-2 group-hover:text-amber-500 transition-colors">
                  {bioInfo?.label || "دخول سريع ببصمة الوجه أو الإصبع"}
                </span>
              </button>
            )}
          </div>
        )}
      </div>
    );
  };

  const renderPinInput = () => (
    <div className="animate-fade-in w-full">
      {renderBiometricSection()}

      {settings.enableBiometric && (
        <div className="relative my-3 flex items-center justify-center">
          <div className="border-t border-slate-200 dark:border-slate-700 w-full"></div>
          <span className="bg-white dark:bg-slate-800 px-3 text-[11px] font-bold text-slate-400 shrink-0">
            أو استخدام رمز PIN
          </span>
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="relative group">
          <input
            type="password"
            inputMode="numeric"
            dir="ltr"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            className={`w-full p-4 text-center text-3xl font-black tracking-[0.5em] border-2 rounded-2xl outline-none transition-all duration-300 text-slate-900 dark:text-white h-16 ${
              error
                ? "border-red-500 bg-red-50 dark:bg-red-900/20 animate-shake placeholder-red-300"
                : "border-slate-200 dark:border-slate-600 bg-slate-50 dark:bg-slate-900 focus:border-amber-500 focus:bg-white dark:focus:bg-slate-800 focus:ring-4 focus:ring-amber-500/10"
            }`}
            placeholder="••••"
            autoFocus
          />
          <Lock
            className={`absolute left-5 top-1/2 -translate-y-1/2 transition-colors ${error ? "text-red-400" : "text-slate-400 group-focus-within:text-amber-500"}`}
            size={22}
          />
        </div>

        <button
          type="submit"
          disabled={cooldownSeconds > 0}
          className="w-full py-3.5 bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-600 hover:to-amber-700 disabled:opacity-50 disabled:cursor-not-allowed text-white rounded-2xl font-bold text-base transition-all flex items-center justify-center gap-2 shadow-lg shadow-amber-500/30 transform active:scale-95"
        >
          {cooldownSeconds > 0
            ? `يرجى الانتظار ${cooldownSeconds} ثانية...`
            : (
              <>
                دخول النظام <ArrowRight size={18} />
              </>
            )}
        </button>
      </form>

      <div className="flex flex-col gap-1 mt-4">
        <button
          onClick={() => {
            playClick();
            setMode("recovery_select");
          }}
          className="text-xs text-slate-500 dark:text-slate-400 hover:text-amber-600 dark:hover:text-amber-500 transition flex items-center justify-center gap-1 mx-auto font-medium py-1.5 px-4 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
        >
          <HelpCircle size={14} /> نسيت كلمة المرور؟
        </button>
      </div>
    </div>
  );

  const renderRecoverySelect = () => (
    <div className="animate-slide-up w-full">
      <div className="flex items-center gap-2 mb-6">
        <button
          onClick={() => setMode("pin")}
          className="p-2 bg-slate-100 dark:bg-slate-800 rounded-full hover:bg-slate-200 dark:hover:bg-slate-700 transition"
        >
          <ChevronLeft
            size={20}
            className="text-slate-600 dark:text-slate-300"
          />
        </button>
        <h3 className="text-lg font-bold text-slate-800 dark:text-white">
          خيارات الاستعادة
        </h3>
      </div>

      <div className="space-y-3">
        <button
          onClick={handleSendPasswordEmail}
          disabled={isSendingEmail}
          className={`w-full p-4 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl flex items-center gap-4 hover:border-amber-500 transition shadow-sm group text-right disabled:opacity-70 disabled:cursor-not-allowed`}
        >
          <div
            className={`w-12 h-12 bg-blue-50 dark:bg-blue-900/20 rounded-full flex items-center justify-center text-blue-600 ${isSendingEmail ? "animate-spin" : "group-hover:scale-110 transition-transform"}`}
          >
            {isSendingEmail ? <RefreshCw size={24} /> : <Mail size={24} />}
          </div>
          <div className="flex-1">
            <div className="font-bold text-slate-800 dark:text-white">
              {isSendingEmail ? "جاري الإرسال..." : "إرسال كلمة السر للبريد"}
            </div>
            <div className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5 font-mono truncate">
              {isSendingEmail
                ? "يرجى الانتظار، يتم الإرسال في الخلفية..."
                : settings.googleDriveConnectedUser?.email || "البريد الإلكتروني المرتبط"}
            </div>
            <div className="text-[9px] text-amber-600 dark:text-amber-500 mt-1 font-bold">
              {!isSendingEmail && "استلام فوري وآمن (تلقائي)"}
            </div>
          </div>
        </button>

        <button
          onClick={handleSecurityQuestion}
          className="w-full p-4 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl flex items-center gap-4 hover:border-amber-500 transition shadow-sm group text-right"
        >
          <div className="w-12 h-12 bg-purple-50 dark:bg-purple-900/20 rounded-full flex items-center justify-center text-purple-600 group-hover:scale-110 transition-transform">
            <ShieldQuestion size={24} />
          </div>
          <div>
            <div className="font-bold text-slate-800 dark:text-white">
              سؤال الأمان
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              استعادة فورية عبر الإجابة السرية
            </div>
          </div>
        </button>
      </div>
    </div>
  );

  const renderQuestion = () => (
    <div className="animate-slide-up w-full">
      <div className="flex items-center gap-2 mb-6">
        <button
          onClick={() => setMode("recovery_select")}
          className="p-2 bg-slate-100 dark:bg-slate-800 rounded-full hover:bg-slate-200 dark:hover:bg-slate-700 transition"
        >
          <ChevronLeft
            size={20}
            className="text-slate-600 dark:text-slate-300"
          />
        </button>
        <h3 className="text-lg font-bold text-slate-800 dark:text-white">
          سؤال الأمان
        </h3>
      </div>

      <div className="bg-amber-50 dark:bg-amber-900/10 p-4 rounded-xl border border-amber-100 dark:border-amber-900/30 mb-6">
        <span className="text-xs font-bold text-amber-600 dark:text-amber-500 block mb-1">
          السؤال:
        </span>
        <p className="font-bold text-slate-800 dark:text-white text-lg">
          {settings.securityQuestion}
        </p>
      </div>

      <form onSubmit={verifyAnswer}>
        <div className="mb-6">
          <label className="block text-sm font-bold text-slate-500 dark:text-slate-400 mb-2">
            الإجابة
          </label>
          <input
            type="text"
            value={answerInput}
            onChange={(e) => setAnswerInput(e.target.value)}
            className="w-full p-4 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl outline-none focus:border-amber-500 font-bold text-slate-800 dark:text-white text-center"
            placeholder="اكتب إجابتك هنا"
            autoFocus
          />
        </div>
        <button
          type="submit"
          className="w-full py-4 bg-slate-800 hover:bg-slate-700 text-white rounded-xl font-bold transition shadow-lg"
        >
          تحقق وكشف الرمز
        </button>
      </form>
    </div>
  );

  const renderReveal = () => (
    <div className="animate-fade-in w-full text-center">
      <div className="w-20 h-20 bg-green-100 dark:bg-green-900/20 rounded-full flex items-center justify-center mx-auto mb-6">
        <RefreshCw size={40} className="text-green-600 dark:text-green-400" />
      </div>
      <h3 className="text-xl font-black text-slate-800 dark:text-white mb-2">
        تم التحقق بنجاح
      </h3>
      <p className="text-slate-500 text-sm mb-6">كلمة المرور الحالية هي:</p>

      <div className="bg-slate-100 dark:bg-slate-900 p-6 rounded-2xl border-2 border-dashed border-slate-300 dark:border-slate-700 mb-8">
        <span className="text-4xl font-black tracking-[0.2em] text-slate-800 dark:text-white">
          {revealedPin}
        </span>
      </div>

      <button
        onClick={() => {
          setMode("pin");
          setRevealedPin("");
          setAnswerInput("");
        }}
        className="w-full py-4 bg-amber-600 text-white rounded-xl font-bold transition shadow-lg"
      >
        العودة لتسجيل الدخول
      </button>
    </div>
  );

  return (
    <div className="fixed inset-0 z-[50] bg-slate-900/95 backdrop-blur-sm flex flex-col items-center justify-start p-4 overflow-y-auto pt-[calc(3rem+env(safe-area-inset-top))] pb-16">
      <div className="w-full max-w-sm bg-white dark:bg-slate-800 rounded-3xl shadow-2xl p-8 text-center border border-slate-200 dark:border-slate-700 transition-all relative overflow-hidden my-4 shrink-0">
        {/* Background Pattern */}
        <div className="absolute top-0 left-0 w-full h-2 bg-gradient-to-r from-amber-400 to-amber-600"></div>

        {mode === "pin" && (
          <div className="flex flex-col items-center justify-center mb-4">
            <Logo className="w-24 h-24 object-contain mb-2" src={logo} />
            <h1 className="text-2xl font-black text-amber-500 tracking-wide mt-1">
              أندرو
            </h1>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 font-semibold mt-1.5 leading-relaxed max-w-[280px]">
              نظام إدارة وتسيير مشاغل الخياطة والتفصيل السحابي | أندرو Tailor System
            </p>
          </div>
        )}

        {mode === "pin" && renderPinInput()}
        {mode === "recovery_select" && renderRecoverySelect()}
        {mode === "recovery_question" && renderQuestion()}
        {mode === "reveal_pin" && renderReveal()}

        <div className="mt-8 text-[10px] font-bold text-slate-300 dark:text-slate-600 uppercase tracking-widest flex items-center justify-center gap-2">
          <Lock size={10} /> SECURED BY{" "}
          <a href="https://maps.app.goo.gl/9yCx9W8xrk3FXAXX7" target="_blank">
            {appName || "ANDREW"}
          </a>
        </div>
      </div>

      {/* Google OAuth Verification Info Card: App Details & Purpose */}
      <div className="text-center text-slate-500 dark:text-slate-400 text-[10px] max-w-sm mt-2 px-4 leading-relaxed font-medium">
        تطبيق {appName || "أندرو"} هو نظام متكامل ومخصص لإدارة مشاغل الخياطة
        ونقاط البيع الخاصة بها. يتيح لك تتبع الطلبات، تسجيل مقاسات العملاء،
        إدارة المخزون، والنسخ الاحتياطي السحابي بأمان باستخدام Google Drive
        لحماية بياناتك.
        <br />
        <span dir="ltr" className="block mt-2">
          The application <strong>{appName || "أندرو"}</strong> is a cloud-based management system specifically designed for tailoring shops and fashion boutiques. It helps manage customer measurements, track orders, handle billing, and securely backup data to Google Drive.
        </span>
      </div>
      <div className="flex flex-wrap justify-center gap-3 sm:gap-4 text-xs font-bold pt-2 border-slate-700/40 pb-6 px-3">
        <a
          href="/privacy"
          onClick={(e) => {
            if (Capacitor.isNativePlatform() || isElectron()) {
              e.preventDefault();
              setPrivacyOpen(true);
            }
          }}
          className="text-amber-500 hover:text-amber-400 transition-colors cursor-pointer font-bold no-underline flex items-center gap-1.5"
        >
          <ShieldCheck size={14} /> سياسة الخصوصية Privacy Policy
        </a>
        <span className="text-slate-600">|</span>
        <a
          href="/terms"
          onClick={(e) => {
            if (Capacitor.isNativePlatform() || isElectron()) {
              e.preventDefault();
              setTermsOpen(true);
            }
          }}
          className="text-amber-500 hover:text-amber-400 transition-colors cursor-pointer font-bold no-underline flex items-center gap-1.5"
        >
          <ScrollText size={14} /> شروط الخدمة Terms of Service
        </a>
        <span className="text-slate-600">|</span>
        <a
          href="/about"
          onClick={(e) => {
            if (Capacitor.isNativePlatform() || isElectron()) {
              e.preventDefault();
              setAboutOpen(true);
            }
          }}
          className="text-amber-500 hover:text-amber-400 transition-colors cursor-pointer font-bold no-underline flex items-center gap-1.5"
        >
          <Info size={14} /> عن التطبيق About
        </a>
      </div>
    </div>
  );
};

export default LockScreen;
