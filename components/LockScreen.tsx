import React, { useState, useEffect, useRef, useCallback } from "react";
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
  Eye,
  EyeOff,
  Delete,
  Grid3X3,
  Clock,
  Copy,
  Check,
  AlertCircle,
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
  authenticateBiometricDetailed,
  getBiometricInfo,
  openBiometricSettings,
  BiometricInfo,
} from "../services/biometricService";
import * as googleDrive from "../services/googleDriveService";
import * as storage from "../services/storageService";
import {
  verifySecurityPin,
  normalizeSecurityAnswer,
  timingSafeEqualStrings,
  getSecurityLockoutState,
  recordSecurityFailure,
  clearSecurityLockout,
  SecurityLockoutState,
} from "../services/cryptoService";
import { escapeHtml } from "../services/inventoryPosService";
import {
  isElectron,
  getIpcRenderer,
  openExternalUrl,
} from "../services/platformService";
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

const KEYPAD_DIGITS = ["1", "2", "3", "4", "5", "6", "7", "8", "9"];

const LockScreen: React.FC<LockScreenProps> = ({
  pin,
  onUnlock,
  logo,
  appName,
  userName,
}) => {
  const [input, setInput] = useState("");
  const [showPin, setShowPin] = useState(false);
  const [showKeypad, setShowKeypad] = useState(false);
  const [error, setError] = useState(false);
  const [errorText, setErrorText] = useState<string | null>(null);
  const [mode, setMode] = useState<ScreenMode>("pin");
  const [answerInput, setAnswerInput] = useState("");
  const [answerError, setAnswerError] = useState(false);
  const [answerErrorText, setAnswerErrorText] = useState<string | null>(null);
  const [revealedPin, setRevealedPin] = useState("");
  const [copiedPin, setCopiedPin] = useState(false);
  const [isSendingEmail, setIsSendingEmail] = useState(false);

  // Persistent progressive lockout state
  const [pinLockState, setPinLockState] = useState<SecurityLockoutState>(() =>
    getSecurityLockoutState("lock_screen"),
  );
  const [questionLockState, setQuestionLockState] =
    useState<SecurityLockoutState>(() =>
      getSecurityLockoutState("recovery_question"),
    );

  // Biometric State
  const [bioStatus, setBioStatus] = useState<BioStatus>("idle");
  const [bioAvailable, setBioAvailable] = useState(false);
  const [bioInfo, setBioInfo] = useState<BiometricInfo | null>(null);
  const [bioErrorMessage, setBioErrorMessage] = useState<string | null>(null);
  const [bioNotEnrolled, setBioNotEnrolled] = useState(false);
  const [activeBioMode, setActiveBioMode] = useState<
    "face" | "fingerprint" | "auto"
  >("auto");

  const bioAvailableRef = useRef(false);
  const autoAuthTriggeredRef = useRef(false);
  const isUnlockingRef = useRef(false);
  const isBioBusyRef = useRef(false);
  const mountedRef = useRef(true);
  const pinInputRef = useRef<HTMLInputElement>(null);

  const showDialog = useAppStore((s) => s.showDialog);
  const settings = useAppStore((s) => s.settings);
  const setPrivacyOpen = useAppStore((s) => s.setPrivacyOpen);
  const setTermsOpen = useAppStore((s) => s.setTermsOpen);
  const setAboutOpen = useAppStore((s) => s.setAboutOpen);
  const updateSettings = useAppStore((s) => s.updateSettings);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const resetToPinMode = useCallback(() => {
    setMode("pin");
    setAnswerInput("");
    setAnswerError(false);
    setAnswerErrorText(null);
    setRevealedPin("");
    setCopiedPin(false);
    setShowPin(false);
    setErrorText(null);
    setIsSendingEmail(false);
    setPinLockState(getSecurityLockoutState("lock_screen"));
  }, []);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && mode !== "pin") {
        e.preventDefault();
        resetToPinMode();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [mode, resetToPinMode]);

  useBackButton(resetToPinMode, mode !== "pin");

  // Keep persisted lockout countdowns synced accurately
  useEffect(() => {
    if (pinLockState.remainingSeconds <= 0) return;
    const t = setInterval(() => {
      setPinLockState(getSecurityLockoutState("lock_screen"));
    }, 500);
    return () => clearInterval(t);
  }, [pinLockState.remainingSeconds]);

  useEffect(() => {
    if (questionLockState.remainingSeconds <= 0) return;
    const t = setInterval(() => {
      setQuestionLockState(getSecurityLockoutState("recovery_question"));
    }, 500);
    return () => clearInterval(t);
  }, [questionLockState.remainingSeconds]);

  const finishUnlock = useCallback(
    (method: "PIN" | "BIOMETRIC", delayMs: number = 0) => {
      if (isUnlockingRef.current) return;
      isUnlockingRef.current = true;
      clearSecurityLockout("lock_screen");
      clearSecurityLockout("recovery_question");
      setPinLockState(getSecurityLockoutState("lock_screen"));
      setQuestionLockState(getSecurityLockoutState("recovery_question"));
      setInput("");
      setShowPin(false);
      setError(false);
      setErrorText(null);

      if (method === "BIOMETRIC") {
        storage.logActivity("SECURITY", "فتح قفل التطبيق عبر المصادقة الحيوية");
      } else {
        storage.logActivity("SECURITY", "تم فتح قفل التطبيق بنجاح");
      }

      if (delayMs > 0) {
        setTimeout(() => {
          if (mountedRef.current) onUnlock();
        }, delayMs);
      } else {
        onUnlock();
      }
    },
    [onUnlock],
  );

  const performBiometricAuth = useCallback(
    async (
      targetMode: "face" | "fingerprint" | "auto" = "auto",
      force: boolean = false,
    ) => {
      if (isUnlockingRef.current || isBioBusyRef.current) return;
      const freshLock = getSecurityLockoutState("lock_screen");
      if (freshLock.isLockedOut) {
        setPinLockState(freshLock);
        playError();
        hapticNotificationError();
        return;
      }
      if (!force && !bioAvailableRef.current) return;

      isBioBusyRef.current = true;
      setActiveBioMode(targetMode);
      setBioErrorMessage(null);
      setBioStatus("scanning");
      try {
        const targetApp = appName || "أندرو";
        const resolvedMode: "face" | "fingerprint" | "both" =
          targetMode === "auto" ? "both" : targetMode;
        const reason =
          resolvedMode === "face"
            ? "يرجى النظر إلى الشاشة للتحقق من بصمة الوجه لفتح النظام"
            : resolvedMode === "fingerprint"
            ? "يرجى لمس مستشعر البصمة لفتح النظام"
            : "تأكيد بصمة الوجه أو الإصبع لفتح النظام";

        const res = await authenticateBiometricDetailed(
          resolvedMode,
          targetApp,
          reason,
        );

        if (!mountedRef.current) return;

        if (res.success) {
          setBioNotEnrolled(false);
          setBioErrorMessage(null);
          setBioStatus("success");
          playSuccess();
          hapticNotificationSuccess();
          finishUnlock("BIOMETRIC", 220);
        } else {
          setBioNotEnrolled(!!res.notEnrolled);
          setBioErrorMessage(res.message || null);
          setBioStatus("failed");
          if (!res.cancelled) {
            hapticNotificationError();
          }
        }
      } catch (e) {
        console.warn("Biometric authentication error:", e);
        if (mountedRef.current) {
          setBioErrorMessage("حدث خطأ أثناء تشغيل المصادقة الحيوية.");
          setBioStatus("failed");
          hapticNotificationError();
        }
      } finally {
        isBioBusyRef.current = false;
      }
    },
    [appName, finishUnlock],
  );

  // Check Biometric Availability & Auto-Trigger on Mount (honoring settings.biometricMode)
  useEffect(() => {
    let active = true;
    const checkAndTriggerBiometric = async () => {
      if (!settings.enableBiometric || mode !== "pin") return;
      try {
        setBioStatus("checking");
        const info = await getBiometricInfo();
        if (!active || !mountedRef.current) return;

        setBioInfo(info);
        setBioNotEnrolled(!!info.notEnrolled);

        if (info.isAvailable) {
          bioAvailableRef.current = true;
          setBioAvailable(true);

          const freshLock = getSecurityLockoutState("lock_screen");
          setPinLockState(freshLock);
          if (!autoAuthTriggeredRef.current && !freshLock.isLockedOut) {
            autoAuthTriggeredRef.current = true;
            const preferredMode: "face" | "fingerprint" | "auto" =
              settings.biometricMode === "face"
                ? info.hasFace
                  ? "face"
                  : "auto"
                : settings.biometricMode === "fingerprint"
                ? info.hasFingerprint
                  ? "fingerprint"
                  : "auto"
                : "auto";
            setTimeout(() => {
              if (active && mountedRef.current && !isUnlockingRef.current) {
                performBiometricAuth(preferredMode, true);
              }
            }, 250);
          } else {
            setBioStatus("idle");
          }
        } else {
          bioAvailableRef.current = false;
          setBioAvailable(false);
          if (info.notEnrolled) {
            setBioErrorMessage(info.sublabel || "لم يتم تسجيل بصمة وجه أو إصبع في إعدادات الجهاز.");
          }
          setBioStatus("idle");
        }
      } catch (e) {
        console.error("Biometric availability error", e);
        if (active && mountedRef.current) setBioStatus("idle");
      }
    };

    checkAndTriggerBiometric();

    return () => {
      active = false;
    };
  }, [settings.enableBiometric, settings.biometricMode, mode, performBiometricAuth]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (isUnlockingRef.current) return;

    const currentLock = getSecurityLockoutState("lock_screen");
    if (currentLock.isLockedOut) {
      setPinLockState(currentLock);
      playError();
      hapticNotificationError();
      return;
    }

    if (verifySecurityPin(input, pin)) {
      playSuccess();
      hapticNotificationSuccess();
      finishUnlock("PIN");
      return;
    }

    const updated = recordSecurityFailure("lock_screen");
    setPinLockState(updated);
    setError(true);
    playError();
    hapticNotificationError();
    setInput("");

    if (updated.isLockedOut) {
      setErrorText(
        `تم إيقاف المحاولات مؤقتاً لمدة ${updated.remainingSeconds} ثانية لحماية التطبيق.`,
      );
      storage.logActivity(
        "SECURITY",
        `تنبيه: ${updated.maxAttempts} محاولات إدخال كلمة مرور خاطئة متتالية على شاشة القفل (إيقاف ${updated.remainingSeconds}ث)`,
      );
    } else {
      setErrorText(
        `رمز PIN غير صحيح — تبقى ${updated.remainingAttempts} من ${updated.maxAttempts} محاولات`,
      );
    }

    setTimeout(() => setError(false), 500);
    setTimeout(() => {
      if (!updated.isLockedOut) {
        pinInputRef.current?.focus();
      }
    }, 60);
  };

  const handleKeypadDigit = (digit: string) => {
    if (pinLockState.isLockedOut || isUnlockingRef.current) return;
    if (input.length >= 12) return;
    hapticImpactLight();
    playClick();
    setInput((prev) => prev + digit);
    if (errorText) setErrorText(null);
  };

  const handleKeypadBackspace = () => {
    if (pinLockState.isLockedOut || isUnlockingRef.current) return;
    hapticImpactLight();
    setInput((prev) => prev.slice(0, -1));
  };

  const handleKeypadClear = () => {
    if (pinLockState.isLockedOut || isUnlockingRef.current) return;
    hapticImpactLight();
    setInput("");
    setErrorText(null);
  };

  // --- Recovery Actions ---

  const handleSendPasswordEmail = async () => {
    if (isSendingEmail) return;
    playClick();
    setIsSendingEmail(true);

    let email = settings.googleDriveConnectedUser?.email || "";

    try {
      const info = await googleDrive.getUserInfo();
      if (info && info.email) {
        email = info.email;
        updateSettings({
          ...settings,
          googleDriveConnectedUser: {
            name: info.name || "",
            email: info.email,
            picture: info.picture || "",
            connectedAt: new Date().toISOString(),
          },
        });
      }
    } catch (e) {
      console.warn("Silent user info fetch failed", e);
    }

    if (!email) {
      try {
        showDialog({
          title: "تأكيد الهوية عبر جوجل",
          message:
            "لتتمكن من استعادة كلمة المرور تلقائياً، يرجى تسجيل الدخول بحساب جوجل المرتبط لتأكيد هويتك وتجديد الاتصال السحابي.",
          variant: "info",
        });

        await googleDrive.handleAuthClick();
        const authUser = await googleDrive.getUserInfo();
        if (authUser && authUser.email) {
          const preConnectedEmail = settings.googleDriveConnectedUser?.email;
          if (
            preConnectedEmail &&
            preConnectedEmail.toLowerCase() !== authUser.email.toLowerCase()
          ) {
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
            },
          });
        }
      } catch (err: unknown) {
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
      const displayName = userName || "مستخدم أندرو";
      const safeAppName = escapeHtml(displayAppName);
      const safeDisplayName = escapeHtml(displayName);
      const safePin = escapeHtml(pin);
      const subject = `استعادة كلمة المرور - تطبيق ${displayAppName}`;

      const body = `
        <div dir="rtl" style="font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; background-color: #fffaf5; padding: 40px 20px; text-align: center;">
          <div style="max-width: 480px; margin: 0 auto; background-color: #ffffff; padding: 50px 30px; border-radius: 24px; box-shadow: 0 10px 30px rgba(217, 119, 6, 0.08); border: 1px solid #ffedd5;">
            <h1 style="color: #1e293b; font-size: 22px; font-weight: 800; margin-bottom: 25px; margin-top: 0;">مرحباً يا ${safeDisplayName} !</h1>
            <p style="color: #475569; font-size: 16px; line-height: 1.7; margin-bottom: 35px;">
              يجب عليك تأكيد هويتك لاستعادة كلمة المرور الخاصة بك لتطبيق <strong style="color: #d97706;">${safeAppName}</strong>.<br />
              الرجاء استخدام الرمز التالي في التطبيق:
            </p>
            <div style="background-color: #f59e0b; color: #ffffff; font-size: 36px; font-weight: 900; padding: 15px 30px; border-radius: 16px; margin-bottom: 35px; display: inline-block; min-width: 140px; letter-spacing: 6px; box-shadow: 0 8px 20px rgba(245, 158, 11, 0.25);">
              ${safePin}
            </div>
            <p style="color: #64748b; font-size: 14px; line-height: 1.6; margin-bottom: 0; padding-top: 20px; border-top: 1px dashed #fed7aa;">
              يرجى تجاهل هذا البريد الإلكتروني إذا لم تكن قد طلبت استعادة كلمة المرور.
            </p>
          </div>
          <div style="margin-top: 25px; color: #94a3b8; font-size: 11px;">
            نظام ${safeAppName} الذكي &copy; ${new Date().getFullYear()}
          </div>
        </div>
      `;

      let sent = false;
      try {
        sent = await googleDrive.sendEmailViaGmail(email, subject, body);
      } catch (gmailErr) {
        console.warn(
          "Gmail API sending failed, trying secure server SMTP fallback...",
          gmailErr,
        );
        sent = await googleDrive.sendEmailViaServer(email, subject, body);
      }

      if (!sent) {
        try {
          const mailtoLink = `mailto:${encodeURIComponent(email)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent("كلمة المرور الخاصة بك هي: " + pin + "\n\nنظام " + displayAppName + " الذكي")}`;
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
              message:
                "تعذر إرسال البريد عبر الخوادم. تم إرسال كلمة المرور كإشعار محلي على هاتفك (تأكد من تفعيل إشعارات التطبيق).",
              variant: "info",
            });
            resetToPinMode();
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
                ],
              });
              showDialog({
                title: "إشعار محلي",
                message:
                  "تعذر إرسال البريد عبر الخوادم. تم إرسال كلمة المرور كإشعار محلي على جهازك.",
                variant: "info",
              });
              resetToPinMode();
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
                message:
                  "تعذر إرسال البريد عبر الخوادم. تم إرسال كلمة المرور كإشعار محلي على جهازك.",
                variant: "info",
              });
              resetToPinMode();
              return;
            } else {
              throw new Error("صلاحية الإشعارات غير ممنوحة");
            }
          } catch (notifErr) {
            console.error("Web notification fallback failed", notifErr);
            throw new Error("فشل إرسال البريد والإشعار المحلي");
          }
        } else {
          throw new Error(
            "فشل إرسال البريد عبر واجهة جوجل البرمجية وكذلك خادم SMTP ولا توجد إشعارات مدعومة",
          );
        }
      }

      storage.logActivity(
        "SECURITY",
        "تم طلب استعادة رمز PIN عبر البريد الإلكتروني المرتبط",
      );
      showDialog({
        title: "تم الإرسال تلقائياً",
        message: `تم إرسال كلمة المرور بنجاح إلى بريدك الإلكتروني: ${email}. تفقد صندوق الوارد الآن.`,
        variant: "success",
      });
      resetToPinMode();
    } catch (e: unknown) {
      console.error("Failed to send background email", e);
      showDialog({
        title: "فشل الإرسال",
        message: formatArabicError(
          e,
          "حدث خطأ أثناء محاولة إرسال البريد الإلكتروني أو الإشعار. يرجى التأكد من اتصالك بالإنترنت ومنح صلاحية الإشعارات للتطبيق.",
        ),
        variant: "danger",
      });
    } finally {
      if (mountedRef.current) setIsSendingEmail(false);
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
    setQuestionLockState(getSecurityLockoutState("recovery_question"));
    setAnswerError(false);
    setAnswerErrorText(null);
    setAnswerInput("");
    setMode("recovery_question");
  };

  const verifyAnswer = (e: React.FormEvent) => {
    e.preventDefault();
    const freshLock = getSecurityLockoutState("recovery_question");
    if (freshLock.isLockedOut) {
      setQuestionLockState(freshLock);
      playError();
      hapticNotificationError();
      return;
    }

    const normalizedUser = normalizeSecurityAnswer(answerInput);
    const normalizedExpected = normalizeSecurityAnswer(
      settings.securityAnswer || "",
    );

    if (
      normalizedUser &&
      normalizedExpected &&
      timingSafeEqualStrings(normalizedUser, normalizedExpected)
    ) {
      clearSecurityLockout("recovery_question");
      setQuestionLockState(getSecurityLockoutState("recovery_question"));
      setAnswerError(false);
      setAnswerErrorText(null);
      playSuccess();
      hapticNotificationSuccess();
      storage.logActivity(
        "SECURITY",
        "تم التحقق من سؤال الأمان واستعادة رمز الدخول",
      );
      setRevealedPin(pin);
      setMode("reveal_pin");
    } else {
      const updated = recordSecurityFailure("recovery_question");
      setQuestionLockState(updated);
      setAnswerError(true);
      setAnswerInput("");
      playError();
      hapticNotificationError();
      if (updated.isLockedOut) {
        setAnswerErrorText(
          `تم إيقاف المحاولات مؤقتاً لمدة ${updated.remainingSeconds} ثانية لحماية حسابك.`,
        );
        storage.logActivity(
          "SECURITY",
          "تنبيه: محاولات إجابة خاطئة متتالية على سؤال الأمان",
        );
      } else {
        setAnswerErrorText(
          `الإجابة غير صحيحة — تبقى ${updated.remainingAttempts} من ${updated.maxAttempts} محاولات`,
        );
      }
      setTimeout(() => setAnswerError(false), 500);
    }
  };

  const handleCopyRevealedPin = async () => {
    try {
      await navigator.clipboard.writeText(revealedPin);
      setCopiedPin(true);
      hapticNotificationSuccess();
      setTimeout(() => setCopiedPin(false), 1800);
    } catch {
      // Clipboard may be restricted in some environments
    }
  };

  // --- Renders ---

  const renderBiometricSection = () => {
    if (!settings.enableBiometric) return null;

    const preferredMode = settings.biometricMode || "both";
    const hwFace = bioInfo?.hasFace ?? true;
    const hwFingerprint = bioInfo?.hasFingerprint ?? true;

    const hasFace =
      preferredMode === "face"
        ? true
        : preferredMode === "fingerprint"
        ? false
        : hwFace;
    const hasFingerprint =
      preferredMode === "fingerprint"
        ? true
        : preferredMode === "face"
        ? !hwFace && hwFingerprint
        : hwFingerprint;

    const showBoth = hasFace && hasFingerprint;
    const singleMode: "face" | "fingerprint" | "auto" =
      preferredMode === "face"
        ? "face"
        : preferredMode === "fingerprint"
        ? "fingerprint"
        : hasFace && !hasFingerprint
        ? "face"
        : !hasFace && hasFingerprint
        ? "fingerprint"
        : "auto";
    const isBioDisabled = pinLockState.isLockedOut || bioStatus === "scanning";

    return (
      <div className="mb-4 flex flex-col items-center justify-center min-h-[84px] animate-fade-in">
        {bioStatus === "scanning" && (
          <div className="flex flex-col items-center">
            <div className="relative">
              <div className="absolute inset-0 bg-amber-500 rounded-2xl blur-xl opacity-30 animate-ping" />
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
                ? "جاري فحص بصمة الوجه (Face ID / Face Unlock)..."
                : activeBioMode === "fingerprint"
                ? "جاري فحص بصمة الإصبع (Fingerprint)..."
                : "جاري التحقق من المصادقة الحيوية..."}
            </span>
          </div>
        )}

        {bioStatus === "success" && (
          <div className="flex flex-col items-center animate-scale-up">
            <div className="w-16 h-16 rounded-2xl bg-emerald-500/15 dark:bg-emerald-500/25 flex items-center justify-center border-2 border-emerald-500 text-emerald-500 shadow-lg shadow-emerald-500/20">
              <CheckCircle2 size={34} />
            </div>
            <span className="text-xs font-black text-emerald-500 mt-2.5">
              تم التعرف بنجاح! جاري فتح النظام...
            </span>
          </div>
        )}

        {bioStatus === "failed" && (
          <div className="flex flex-col items-center gap-2">
            <div className="flex items-center gap-2 flex-wrap justify-center">
              {hasFace && (
                <button
                  type="button"
                  disabled={isBioDisabled}
                  onClick={() => {
                    hapticImpactMedium();
                    performBiometricAuth("face", true);
                  }}
                  className="px-3.5 py-2 rounded-xl bg-red-500/10 dark:bg-red-900/20 border border-red-400/80 text-red-600 dark:text-red-400 hover:bg-red-500 hover:text-white transition flex items-center gap-1.5 text-xs font-bold active:scale-95 disabled:opacity-45 disabled:cursor-not-allowed"
                >
                  <ScanFace size={16} />
                  <span>بصمة الوجه</span>
                </button>
              )}
              {hasFingerprint && (
                <button
                  type="button"
                  disabled={isBioDisabled}
                  onClick={() => {
                    hapticImpactMedium();
                    performBiometricAuth("fingerprint", true);
                  }}
                  className="px-3.5 py-2 rounded-xl bg-red-500/10 dark:bg-red-900/20 border border-red-400/80 text-red-600 dark:text-red-400 hover:bg-red-500 hover:text-white transition flex items-center gap-1.5 text-xs font-bold active:scale-95 disabled:opacity-45 disabled:cursor-not-allowed"
                >
                  <Fingerprint size={16} />
                  <span>بصمة الإصبع</span>
                </button>
              )}
            </div>
            <span className="text-[11px] font-bold text-red-500/85 text-center max-w-[260px]">
              {pinLockState.isLockedOut
                ? "تم إيقاف التحقق مؤقتاً حتى انتهاء المهلة"
                : bioErrorMessage || "تعذر التحقق الحيوي — أعد المحاولة أو أدخل الرمز"}
            </span>
            {bioNotEnrolled && Capacitor.isNativePlatform() && (
              <button
                type="button"
                onClick={() => openBiometricSettings()}
                className="px-3 py-1 rounded-lg bg-amber-500 text-white hover:bg-amber-600 text-[11px] font-bold transition"
              >
                فتح إعدادات الأمان في الجهاز
              </button>
            )}
          </div>
        )}

        {(bioStatus === "idle" || bioStatus === "checking") && !bioAvailable && bioNotEnrolled && (
          <div className="flex flex-col items-center gap-2 p-2.5 rounded-2xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/70 max-w-[280px]">
            <span className="text-[11px] font-bold text-amber-700 dark:text-amber-300 text-center">
              {bioErrorMessage || "لم يتم تسجيل بصمة وجه أو إصبع في إعدادات الجهاز بعد"}
            </span>
            {Capacitor.isNativePlatform() && (
              <button
                type="button"
                onClick={() => openBiometricSettings()}
                className="px-3 py-1 rounded-lg bg-amber-500 text-white hover:bg-amber-600 text-[11px] font-bold transition"
              >
                فتح إعدادات البصمة
              </button>
            )}
          </div>
        )}

        {(bioStatus === "idle" || bioStatus === "checking") && bioAvailable && (
          <div className="flex flex-col items-center">
            {showBoth ? (
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  disabled={isBioDisabled}
                  onClick={() => {
                    hapticImpactMedium();
                    performBiometricAuth("face", true);
                  }}
                  className="flex items-center gap-2 px-3.5 py-2.5 rounded-2xl bg-slate-100 dark:bg-slate-800/90 border-2 border-amber-500/35 hover:border-amber-500 hover:bg-amber-500/10 text-amber-500 transition shadow-sm group active:scale-95 disabled:opacity-45 disabled:cursor-not-allowed"
                  title="فتح ببصمة الوجه"
                >
                  <ScanFace
                    size={22}
                    className="group-hover:scale-110 transition-transform"
                  />
                  <div className="text-right">
                    <span className="text-xs font-black block text-slate-800 dark:text-slate-100 group-hover:text-amber-500">
                      بصمة الوجه
                    </span>
                    <span className="text-[9px] text-slate-400 block -mt-0.5">
                      Face ID
                    </span>
                  </div>
                </button>

                <button
                  type="button"
                  disabled={isBioDisabled}
                  onClick={() => {
                    hapticImpactMedium();
                    performBiometricAuth("fingerprint", true);
                  }}
                  className="flex items-center gap-2 px-3.5 py-2.5 rounded-2xl bg-slate-100 dark:bg-slate-800/90 border-2 border-amber-500/35 hover:border-amber-500 hover:bg-amber-500/10 text-amber-500 transition shadow-sm group active:scale-95 disabled:opacity-45 disabled:cursor-not-allowed"
                  title="فتح ببصمة الإصبع"
                >
                  <Fingerprint
                    size={22}
                    className="group-hover:scale-110 transition-transform"
                  />
                  <div className="text-right">
                    <span className="text-xs font-black block text-slate-800 dark:text-slate-100 group-hover:text-amber-500">
                      بصمة الإصبع
                    </span>
                    <span className="text-[9px] text-slate-400 block -mt-0.5">
                      Touch ID
                    </span>
                  </div>
                </button>
              </div>
            ) : (
              <button
                type="button"
                disabled={isBioDisabled}
                onClick={() => {
                  hapticImpactMedium();
                  performBiometricAuth(singleMode, true);
                }}
                className="flex flex-col items-center group transition-all hover:scale-105 active:scale-95 disabled:opacity-45 disabled:cursor-not-allowed disabled:hover:scale-100"
              >
                <div className="relative">
                  <div className="absolute inset-0 bg-amber-500/20 rounded-2xl blur-md group-hover:opacity-100 opacity-60 transition" />
                  <div className="w-16 h-16 rounded-2xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center border-2 border-amber-500/50 text-amber-500 hover:border-amber-500 hover:bg-amber-500/10 transition shadow-md relative z-10">
                    {singleMode === "face" ? (
                      <ScanFace size={32} />
                    ) : singleMode === "fingerprint" ? (
                      <Fingerprint size={32} />
                    ) : (
                      <div className="flex items-center gap-1.5">
                        <ScanFace size={24} />
                        <Fingerprint size={24} />
                      </div>
                    )}
                  </div>
                </div>
                <span className="text-xs font-black text-slate-700 dark:text-slate-200 mt-2 group-hover:text-amber-500 transition-colors">
                  {singleMode === "face"
                    ? "دخول سريع ببصمة الوجه"
                    : singleMode === "fingerprint"
                    ? "دخول سريع ببصمة الإصبع"
                    : bioInfo?.label || "دخول سريع ببصمة الوجه أو الإصبع"}
                </span>
              </button>
            )}
          </div>
        )}
      </div>
    );
  };

  const renderPinInput = () => {
    const maxDotCount = Math.max(4, Math.min(8, pin?.length || 4));
    return (
      <div className="animate-fade-in w-full">
        {renderBiometricSection()}

        {settings.enableBiometric && bioAvailable && (
          <div className="relative my-3 flex items-center justify-center">
            <div className="border-t border-slate-200 dark:border-slate-700 w-full" />
            <span className="bg-white dark:bg-slate-800 px-3 text-[11px] font-bold text-slate-400 shrink-0">
              أو استخدام رمز PIN
            </span>
          </div>
        )}

        {pinLockState.isLockedOut && (
          <div className="mb-3.5 p-3 rounded-2xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/70 flex items-center justify-center gap-2 text-red-600 dark:text-red-400 text-xs font-black">
            <Clock size={16} className="shrink-0 animate-pulse" />
            <span>
              تم إيقاف المحاولات مؤقتاً — انتظر {pinLockState.remainingSeconds} ثانية
            </span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3">
          {/* PIN dots indicator */}
          <div
            className="flex items-center justify-center gap-2 py-0.5"
            aria-hidden="true"
          >
            {Array.from({ length: maxDotCount }).map((_, idx) => {
              const filled = idx < input.length;
              return (
                <span
                  key={idx}
                  className={`w-2.5 h-2.5 rounded-full transition-all duration-150 ${
                    filled
                      ? "bg-amber-500 scale-110 shadow-xs shadow-amber-500/40"
                      : "bg-slate-200 dark:bg-slate-700"
                  }`}
                />
              );
            })}
            {input.length > maxDotCount && (
              <span className="text-[10px] font-black text-slate-400 mr-1">
                +{input.length - maxDotCount}
              </span>
            )}
          </div>

          <div className="relative group">
            <Lock
              className={`absolute right-4 top-1/2 -translate-y-1/2 transition-colors pointer-events-none ${
                error
                  ? "text-red-500"
                  : "text-slate-400 group-focus-within:text-amber-500"
              }`}
              size={20}
            />
            <input
              ref={pinInputRef}
              type={showPin ? "text" : "password"}
              inputMode="numeric"
              dir="ltr"
              autoComplete="off"
              spellCheck={false}
              disabled={pinLockState.isLockedOut}
              aria-label="رمز PIN للدخول"
              aria-invalid={error || pinLockState.isLockedOut}
              value={input}
              onChange={(e) => {
                setInput(e.target.value);
                if (errorText) setErrorText(null);
              }}
              className={`w-full px-12 text-center text-3xl font-black tracking-[0.45em] border-2 rounded-2xl outline-none transition-all duration-200 text-slate-900 dark:text-white h-16 disabled:opacity-50 disabled:cursor-not-allowed ${
                error
                  ? "border-red-500 bg-red-50 dark:bg-red-900/20 animate-shake placeholder-red-300"
                  : "border-slate-200 dark:border-slate-600 bg-slate-50 dark:bg-slate-900 focus:border-amber-500 focus:bg-white dark:focus:bg-slate-800 focus:ring-4 focus:ring-amber-500/15"
              }`}
              placeholder="••••"
              autoFocus
            />
            <button
              type="button"
              onClick={() => setShowPin((v) => !v)}
              disabled={pinLockState.isLockedOut}
              aria-label={showPin ? "إخفاء الرمز" : "إظهار الرمز"}
              className="absolute left-3.5 top-1/2 -translate-y-1/2 p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 transition disabled:opacity-40"
            >
              {showPin ? <EyeOff size={18} /> : <Eye size={18} />}
            </button>
          </div>

          {errorText && !pinLockState.isLockedOut && (
            <div className="flex items-center justify-center gap-1.5 text-[11px] font-bold text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-950/30 border border-red-200/70 dark:border-red-900/50 rounded-xl px-3 py-1.5">
              <AlertCircle size={13} className="shrink-0" />
              <span>{errorText}</span>
            </div>
          )}

          {/* Toggleable touch keypad */}
          <div className="flex items-center justify-center">
            <button
              type="button"
              onClick={() => {
                hapticImpactLight();
                setShowKeypad((v) => !v);
              }}
              className="inline-flex items-center gap-1.5 text-[11px] font-bold text-slate-500 dark:text-slate-400 hover:text-amber-600 dark:hover:text-amber-400 py-1 px-2.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-700/50 transition"
            >
              <Grid3X3 size={13} />
              <span>{showKeypad ? "إخفاء لوحة الأرقام" : "لوحة أرقام لمسية"}</span>
            </button>
          </div>

          {showKeypad && (
            <div
              dir="ltr"
              className="grid grid-cols-3 gap-2 pt-0.5 pb-1 animate-fade-in"
            >
              {KEYPAD_DIGITS.map((digit) => (
                <button
                  key={digit}
                  type="button"
                  disabled={pinLockState.isLockedOut}
                  onClick={() => handleKeypadDigit(digit)}
                  className="h-12 rounded-xl bg-slate-100 dark:bg-slate-900/80 hover:bg-amber-50 dark:hover:bg-slate-700 active:scale-95 text-slate-800 dark:text-white font-black text-xl border border-slate-200/80 dark:border-slate-700 transition disabled:opacity-40"
                >
                  {digit}
                </button>
              ))}
              <button
                type="button"
                disabled={pinLockState.isLockedOut}
                onClick={handleKeypadClear}
                className="h-12 rounded-xl bg-slate-100 dark:bg-slate-900/80 hover:bg-red-50 dark:hover:bg-red-900/20 active:scale-95 text-slate-500 dark:text-slate-400 hover:text-red-500 font-bold text-xs border border-slate-200/80 dark:border-slate-700 transition disabled:opacity-40"
              >
                مسح
              </button>
              <button
                type="button"
                disabled={pinLockState.isLockedOut}
                onClick={() => handleKeypadDigit("0")}
                className="h-12 rounded-xl bg-slate-100 dark:bg-slate-900/80 hover:bg-amber-50 dark:hover:bg-slate-700 active:scale-95 text-slate-800 dark:text-white font-black text-xl border border-slate-200/80 dark:border-slate-700 transition disabled:opacity-40"
              >
                0
              </button>
              <button
                type="button"
                disabled={pinLockState.isLockedOut}
                onClick={handleKeypadBackspace}
                aria-label="حذف آخر رقم"
                className="h-12 rounded-xl bg-slate-100 dark:bg-slate-900/80 hover:bg-amber-50 dark:hover:bg-slate-700 active:scale-95 text-slate-600 dark:text-slate-300 flex items-center justify-center border border-slate-200/80 dark:border-slate-700 transition disabled:opacity-40"
              >
                <Delete size={19} />
              </button>
            </div>
          )}

          <button
            type="submit"
            disabled={pinLockState.isLockedOut || !input.trim()}
            className="w-full py-3.5 bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-600 hover:to-amber-700 disabled:opacity-50 disabled:cursor-not-allowed text-white rounded-2xl font-bold text-base transition-all flex items-center justify-center gap-2 shadow-lg shadow-amber-500/30 transform active:scale-95 disabled:active:scale-100"
          >
            {pinLockState.isLockedOut ? (
              `يرجى الانتظار ${pinLockState.remainingSeconds} ثانية...`
            ) : (
              <>
                دخول النظام <ArrowRight size={18} />
              </>
            )}
          </button>
        </form>

        <div className="flex flex-col gap-1 mt-3.5">
          <button
            type="button"
            onClick={() => {
              playClick();
              setMode("recovery_select");
            }}
            className="text-xs text-slate-500 dark:text-slate-400 hover:text-amber-600 dark:hover:text-amber-500 transition flex items-center justify-center gap-1 mx-auto font-medium py-1.5 px-4 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-700/50"
          >
            <HelpCircle size={14} /> نسيت كلمة المرور؟
          </button>
        </div>
      </div>
    );
  };

  const renderRecoverySelect = () => (
    <div className="animate-slide-up w-full">
      <div className="flex items-center gap-2 mb-6">
        <button
          type="button"
          onClick={resetToPinMode}
          aria-label="العودة إلى إدخال الرمز"
          className="p-2 bg-slate-100 dark:bg-slate-700 rounded-full hover:bg-slate-200 dark:hover:bg-slate-600 transition"
        >
          <ChevronLeft
            size={20}
            className="text-slate-600 dark:text-slate-200"
          />
        </button>
        <h3 className="text-lg font-bold text-slate-800 dark:text-white">
          خيارات الاستعادة
        </h3>
      </div>

      <div className="space-y-3">
        <button
          type="button"
          onClick={handleSendPasswordEmail}
          disabled={isSendingEmail}
          className="w-full p-4 bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-700 rounded-2xl flex items-center gap-4 hover:border-amber-500 transition shadow-sm group text-right disabled:opacity-70 disabled:cursor-not-allowed"
        >
          <div
            className={`w-12 h-12 bg-blue-50 dark:bg-blue-900/20 rounded-xl flex items-center justify-center text-blue-600 dark:text-blue-400 shrink-0 ${
              isSendingEmail
                ? "animate-spin"
                : "group-hover:scale-110 transition-transform"
            }`}
          >
            {isSendingEmail ? <RefreshCw size={24} /> : <Mail size={24} />}
          </div>
          <div className="flex-1 min-w-0">
            <div className="font-bold text-slate-800 dark:text-white">
              {isSendingEmail ? "جاري الإرسال..." : "إرسال كلمة السر للبريد"}
            </div>
            <div className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5 font-mono truncate">
              {isSendingEmail
                ? "يرجى الانتظار، يتم الإرسال في الخلفية..."
                : settings.googleDriveConnectedUser?.email ||
                  "البريد الإلكتروني المرتبط"}
            </div>
            <div className="text-[9px] text-amber-600 dark:text-amber-500 mt-1 font-bold">
              {!isSendingEmail && "استلام فوري وآمن (تلقائي)"}
            </div>
          </div>
        </button>

        <button
          type="button"
          onClick={handleSecurityQuestion}
          className="w-full p-4 bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-700 rounded-2xl flex items-center gap-4 hover:border-amber-500 transition shadow-sm group text-right"
        >
          <div className="w-12 h-12 bg-purple-50 dark:bg-purple-900/20 rounded-xl flex items-center justify-center text-purple-600 dark:text-purple-400 shrink-0 group-hover:scale-110 transition-transform">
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
      <div className="flex items-center gap-2 mb-5">
        <button
          type="button"
          onClick={() => setMode("recovery_select")}
          aria-label="العودة إلى خيارات الاستعادة"
          className="p-2 bg-slate-100 dark:bg-slate-700 rounded-full hover:bg-slate-200 dark:hover:bg-slate-600 transition"
        >
          <ChevronLeft
            size={20}
            className="text-slate-600 dark:text-slate-200"
          />
        </button>
        <h3 className="text-lg font-bold text-slate-800 dark:text-white">
          سؤال الأمان
        </h3>
      </div>

      <div className="bg-amber-50 dark:bg-amber-900/15 p-4 rounded-2xl border border-amber-200/80 dark:border-amber-800/40 mb-5">
        <span className="text-xs font-bold text-amber-600 dark:text-amber-500 block mb-1">
          السؤال:
        </span>
        <p className="font-bold text-slate-800 dark:text-white text-base">
          {settings.securityQuestion}
        </p>
      </div>

      {questionLockState.isLockedOut && (
        <div className="mb-4 p-3 rounded-2xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/70 flex items-center justify-center gap-2 text-red-600 dark:text-red-400 text-xs font-black">
          <Clock size={16} className="shrink-0 animate-pulse" />
          <span>
            انتظر {questionLockState.remainingSeconds} ثانية قبل المحاولة مجدداً
          </span>
        </div>
      )}

      <form onSubmit={verifyAnswer} className="space-y-4">
        <div>
          <label className="block text-sm font-bold text-slate-500 dark:text-slate-400 mb-2">
            الإجابة
          </label>
          <input
            type="text"
            autoComplete="off"
            disabled={questionLockState.isLockedOut}
            value={answerInput}
            onChange={(e) => {
              setAnswerInput(e.target.value);
              if (answerErrorText) setAnswerErrorText(null);
            }}
            className={`w-full p-4 bg-slate-50 dark:bg-slate-900 border-2 rounded-2xl outline-none font-bold text-slate-800 dark:text-white text-center transition disabled:opacity-50 disabled:cursor-not-allowed ${
              answerError
                ? "border-red-500 animate-shake"
                : "border-slate-200 dark:border-slate-700 focus:border-amber-500"
            }`}
            placeholder="اكتب إجابتك هنا"
            autoFocus
          />
          {answerErrorText && !questionLockState.isLockedOut && (
            <p className="mt-2 text-[11px] font-bold text-red-600 dark:text-red-400">
              {answerErrorText}
            </p>
          )}
        </div>
        <button
          type="submit"
          disabled={questionLockState.isLockedOut || !answerInput.trim()}
          className="w-full py-3.5 bg-slate-800 hover:bg-slate-700 dark:bg-amber-600 dark:hover:bg-amber-700 disabled:opacity-50 disabled:cursor-not-allowed text-white rounded-2xl font-bold transition shadow-lg"
        >
          {questionLockState.isLockedOut
            ? `يرجى الانتظار ${questionLockState.remainingSeconds}ث`
            : "تحقق وكشف الرمز"}
        </button>
      </form>
    </div>
  );

  const renderReveal = () => (
    <div className="animate-fade-in w-full text-center">
      <div className="w-20 h-20 bg-emerald-100 dark:bg-emerald-900/25 rounded-2xl flex items-center justify-center mx-auto mb-5 border border-emerald-200 dark:border-emerald-800/50">
        <CheckCircle2
          size={40}
          className="text-emerald-600 dark:text-emerald-400"
        />
      </div>
      <h3 className="text-xl font-black text-slate-800 dark:text-white mb-1.5">
        تم التحقق بنجاح
      </h3>
      <p className="text-slate-500 dark:text-slate-400 text-sm mb-5">
        كلمة المرور الحالية هي:
      </p>

      <div className="bg-slate-100 dark:bg-slate-900 p-5 rounded-2xl border-2 border-dashed border-amber-300 dark:border-amber-700/60 mb-5 flex items-center justify-center gap-3">
        <span
          dir="ltr"
          className="text-4xl font-black tracking-[0.25em] text-slate-800 dark:text-white"
        >
          {revealedPin}
        </span>
        <button
          type="button"
          onClick={handleCopyRevealedPin}
          aria-label="نسخ رمز الدخول"
          className="p-2 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-amber-600 transition"
        >
          {copiedPin ? (
            <Check size={18} className="text-emerald-500" />
          ) : (
            <Copy size={18} />
          )}
        </button>
      </div>

      <p className="text-[11px] font-medium text-slate-400 mb-5">
        ننصح بتحديث رمز PIN من الإعدادات إذا كنت تعتقد أن أحداً قد اطلع عليه.
      </p>

      <button
        type="button"
        onClick={resetToPinMode}
        className="w-full py-3.5 bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-600 hover:to-amber-700 text-white rounded-2xl font-bold transition shadow-lg shadow-amber-500/25"
      >
        العودة لتسجيل الدخول
      </button>
    </div>
  );

  return (
    <div
      className="fixed inset-0 z-[50] bg-slate-950/95 backdrop-blur-md flex flex-col items-center justify-start p-4 overflow-y-auto pt-[calc(2.5rem+env(safe-area-inset-top))] pb-16"
      role="dialog"
      aria-modal="true"
      aria-label={`شاشة قفل تطبيق ${appName || "أندرو"}`}
    >
      <div className="w-full max-w-sm bg-white dark:bg-slate-800 rounded-3xl shadow-2xl p-6 sm:p-7 text-center border border-slate-200/80 dark:border-slate-700/80 transition-all relative overflow-hidden my-3 shrink-0">
        {/* Accent top bar */}
        <div className="absolute top-0 left-0 w-full h-1.5 bg-gradient-to-r from-amber-400 via-amber-500 to-orange-500" />

        {mode === "pin" && (
          <div className="flex flex-col items-center justify-center mb-4">
            <Logo className="w-22 h-22 object-contain mb-2" src={logo} />
            <h1 className="text-2xl font-black text-amber-500 tracking-wide mt-0.5">
              {appName || "أندرو"}
            </h1>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 font-semibold mt-1 leading-relaxed max-w-[280px]">
              نظام إدارة وتسيير مشاغل الخياطة والتفصيل السحابي | أندرو Tailor
              System
            </p>
          </div>
        )}

        {mode === "pin" && renderPinInput()}
        {mode === "recovery_select" && renderRecoverySelect()}
        {mode === "recovery_question" && renderQuestion()}
        {mode === "reveal_pin" && renderReveal()}

        <div className="mt-7 text-[10px] font-bold text-slate-300 dark:text-slate-600 uppercase tracking-widest flex items-center justify-center gap-1.5">
          <Lock size={10} /> SECURED BY{" "}
          <a
            href="https://maps.app.goo.gl/9yCx9W8xrk3FXAXX7"
            target="_blank"
            rel="noopener noreferrer"
            className="hover:text-amber-500 transition-colors"
          >
            {appName || "ANDREW"}
          </a>
        </div>
      </div>

      {/* Google OAuth Verification Info Card: App Details & Purpose */}
      <div className="text-center text-slate-400 text-[10px] max-w-sm mt-2 px-4 leading-relaxed font-medium">
        تطبيق {appName || "أندرو"} هو نظام متكامل ومخصص لإدارة مشاغل الخياطة
        ونقاط البيع الخاصة بها. يتيح لك تتبع الطلبات، تسجيل مقاسات العملاء،
        إدارة المخزون، والنسخ الاحتياطي السحابي بأمان باستخدام Google Drive
        لحماية بياناتك.
        <br />
        <span dir="ltr" className="block mt-2">
          The application <strong>{appName || "أندرو"}</strong> is a cloud-based
          management system specifically designed for tailoring shops and
          fashion boutiques. It helps manage customer measurements, track
          orders, handle billing, and securely backup data to Google Drive.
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
