import React, { useState, useEffect, useRef, useId, useCallback } from "react";
import {
  ShieldCheck,
  AlertTriangle,
  Eye,
  EyeOff,
  Delete,
  X,
  Lock,
  Grid3X3,
  Clock,
} from "lucide-react";
import { BiometricPromptSection } from "./BiometricPromptSection";
import {
  verifySecurityPin,
  getSecurityLockoutState,
  recordSecurityFailure,
  clearSecurityLockout,
  SecurityLockScope,
  SecurityLockoutState,
} from "../services/cryptoService";
import {
  playSuccess,
  playError,
  playClick,
} from "../services/audioService";
import {
  hapticNotificationSuccess,
  hapticNotificationError,
  hapticImpactLight,
} from "../services/hapticsService";
import * as storage from "../services/storageService";
import { useAppStore } from "../store/useAppStore";

export interface SecurityPinModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
  expectedPin: string;
  appName?: string;
  title?: string;
  subtitle?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  variant?: "amber" | "danger";
  lockScope?: SecurityLockScope;
  zIndexClass?: string;
  positioning?: "fixed" | "absolute";
  allowBiometric?: boolean;
  logLabel?: string;
}

const KEYPAD_DIGITS = ["1", "2", "3", "4", "5", "6", "7", "8", "9"];

export const SecurityPinModal: React.FC<SecurityPinModalProps> = ({
  isOpen,
  onClose,
  onSuccess,
  expectedPin,
  appName = "أندرو",
  title = "التحقق من الهوية",
  subtitle = "هذا القسم مؤمن. يمكنك الدخول ببصمة الوجه أو الإصبع أو إدخال رمز PIN:",
  confirmLabel = "تأكيد الدخول",
  cancelLabel = "إلغاء",
  variant = "amber",
  lockScope = "window_pin",
  zIndexClass = "z-[110]",
  positioning = "fixed",
  allowBiometric = true,
  logLabel,
}) => {
  const enableBiometric = useAppStore((s) => s.settings?.enableBiometric);
  const titleId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const isUnlockingRef = useRef(false);

  const [pinInput, setPinInput] = useState("");
  const [showPin, setShowPin] = useState(false);
  const [showKeypad, setShowKeypad] = useState(false);
  const [pinError, setPinError] = useState(false);
  const [errorText, setErrorText] = useState<string | null>(null);
  const [lockState, setLockState] = useState<SecurityLockoutState>(() =>
    getSecurityLockoutState(lockScope),
  );

  const resetFormState = useCallback(() => {
    setPinInput("");
    setShowPin(false);
    setPinError(false);
    setErrorText(null);
    isUnlockingRef.current = false;
  }, []);

  useEffect(() => {
    if (!isOpen) {
      resetFormState();
      return;
    }
    const fresh = getSecurityLockoutState(lockScope);
    setLockState(fresh);
    isUnlockingRef.current = false;
    setPinInput("");
    setShowPin(false);
    setPinError(false);
    setErrorText(null);

    const timer = setTimeout(() => {
      if (!fresh.isLockedOut) {
        inputRef.current?.focus();
      }
    }, 60);
    return () => clearTimeout(timer);
  }, [isOpen, lockScope, resetFormState]);

  useEffect(() => {
    if (!isOpen || lockState.remainingSeconds <= 0) return;
    const interval = setInterval(() => {
      setLockState(getSecurityLockoutState(lockScope));
    }, 500);
    return () => clearInterval(interval);
  }, [isOpen, lockScope, lockState.remainingSeconds]);

  const handleClose = useCallback(() => {
    if (isUnlockingRef.current) return;
    resetFormState();
    onClose();
  }, [onClose, resetFormState]);

  useEffect(() => {
    if (!isOpen) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        handleClose();
      }
    };
    window.addEventListener("keydown", handleEsc);
    return () => window.removeEventListener("keydown", handleEsc);
  }, [isOpen, handleClose]);

  const triggerSuccess = useCallback(
    (method: "PIN" | "BIOMETRIC") => {
      if (isUnlockingRef.current) return;
      isUnlockingRef.current = true;
      clearSecurityLockout(lockScope);
      if (method === "PIN") {
        playSuccess();
        hapticNotificationSuccess();
      }
      const target = logLabel || title;
      storage.logActivity(
        "SECURITY",
        method === "BIOMETRIC"
          ? `تم فتح (${target}) عبر المصادقة الحيوية`
          : `تم فتح (${target}) عبر رمز PIN`,
      );
      resetFormState();
      onSuccess();
    },
    [lockScope, logLabel, title, resetFormState, onSuccess],
  );

  const handleSubmit = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (isUnlockingRef.current) return;

    const currentLock = getSecurityLockoutState(lockScope);
    if (currentLock.isLockedOut) {
      setLockState(currentLock);
      playError();
      hapticNotificationError();
      return;
    }

    if (verifySecurityPin(pinInput, expectedPin)) {
      triggerSuccess("PIN");
      return;
    }

    const updated = recordSecurityFailure(lockScope);
    setLockState(updated);
    setPinError(true);
    setPinInput("");
    playError();
    hapticNotificationError();

    if (updated.isLockedOut) {
      setErrorText(
        `تم إيقاف المحاولات مؤقتاً لمدة ${updated.remainingSeconds} ثانية لحماية القسم.`,
      );
      storage.logActivity(
        "SECURITY",
        `تنبيه: تم إيقاف التحقق مؤقتاً لـ (${logLabel || title}) بعد ${updated.maxAttempts} محاولات خاطئة`,
      );
    } else {
      setErrorText(
        `رمز PIN غير صحيح — تبقى ${updated.remainingAttempts} من ${updated.maxAttempts} محاولات`,
      );
    }

    setTimeout(() => setPinError(false), 500);
    setTimeout(() => {
      if (!updated.isLockedOut) {
        inputRef.current?.focus();
      }
    }, 60);
  };

  const handleKeypadDigit = (digit: string) => {
    if (lockState.isLockedOut || isUnlockingRef.current) return;
    if (pinInput.length >= 12) return;
    hapticImpactLight();
    playClick();
    setPinInput((prev) => prev + digit);
    if (errorText) setErrorText(null);
  };

  const handleKeypadBackspace = () => {
    if (lockState.isLockedOut || isUnlockingRef.current) return;
    hapticImpactLight();
    setPinInput((prev) => prev.slice(0, -1));
  };

  const handleKeypadClear = () => {
    if (lockState.isLockedOut || isUnlockingRef.current) return;
    hapticImpactLight();
    setPinInput("");
    setErrorText(null);
  };

  if (!isOpen) return null;

  const isDanger = variant === "danger";
  const showBiometric = allowBiometric && enableBiometric !== false;
  const maxDotCount = Math.max(4, Math.min(8, expectedPin?.length || 4));
  const accentStrip = isDanger
    ? "from-red-500 via-rose-500 to-red-600"
    : "from-amber-400 via-amber-500 to-orange-500";
  const iconBox = isDanger
    ? "bg-red-500/10 dark:bg-red-500/20 border-red-500/40 text-red-500 shadow-red-500/15"
    : "bg-amber-500/10 dark:bg-amber-500/20 border-amber-500/40 text-amber-500 shadow-amber-500/15";
  const submitBtn = isDanger
    ? "bg-gradient-to-r from-red-600 to-rose-600 hover:from-red-700 hover:to-rose-700 shadow-red-600/30"
    : "bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-600 hover:to-amber-700 shadow-amber-500/30";
  const dotActive = isDanger ? "bg-red-500 scale-110" : "bg-amber-500 scale-110";
  const inputFocus = isDanger
    ? "focus:border-red-500 focus:ring-red-500/15"
    : "focus:border-amber-500 focus:ring-amber-500/15";

  return (
    <div
      className={`${positioning} inset-0 ${zIndexClass} bg-slate-950/75 backdrop-blur-md flex items-center justify-center p-4 animate-fade-in overflow-y-auto`}
      onClick={handleClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
    >
      <div
        className="relative bg-white dark:bg-slate-900 rounded-3xl p-6 sm:p-7 w-full max-w-sm text-center shadow-2xl border border-slate-200/80 dark:border-slate-700/80 overflow-hidden my-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className={`absolute top-0 left-0 right-0 h-1.5 bg-gradient-to-r ${accentStrip}`}
        />

        <button
          type="button"
          onClick={handleClose}
          aria-label="إغلاق نافذة التحقق"
          className="absolute top-4 left-4 p-1.5 rounded-full text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
        >
          <X size={18} />
        </button>

        <div className="mb-3.5 mt-1 flex justify-center">
          <div
            className={`w-16 h-16 border-2 rounded-2xl flex items-center justify-center shadow-lg ${iconBox}`}
          >
            {isDanger ? <AlertTriangle size={30} /> : <ShieldCheck size={30} />}
          </div>
        </div>

        <h3
          id={titleId}
          className="text-xl font-black text-slate-800 dark:text-white mb-1"
        >
          {title}
        </h3>
        <p className="text-xs text-slate-500 dark:text-slate-400 mb-4 font-medium leading-relaxed">
          {subtitle}
        </p>

        {lockState.isLockedOut && (
          <div className="mb-4 p-3 rounded-2xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/70 flex items-center justify-center gap-2 text-red-600 dark:text-red-400 text-xs font-black">
            <Clock size={16} className="shrink-0 animate-pulse" />
            <span>
              التحقق متوقف مؤقتاً — يرجى الانتظار {lockState.remainingSeconds} ثانية
            </span>
          </div>
        )}

        {showBiometric && (
          <BiometricPromptSection
            onSuccess={() => triggerSuccess("BIOMETRIC")}
            appName={appName}
            compact={false}
            disabled={lockState.isLockedOut}
            showDivider={true}
            dividerText="أو استخدام رمز PIN"
          />
        )}

        <form onSubmit={handleSubmit} className="space-y-3">
          {/* PIN dots indicator */}
          <div
            className="flex items-center justify-center gap-2 py-1"
            aria-hidden="true"
          >
            {Array.from({ length: maxDotCount }).map((_, idx) => {
              const filled = idx < pinInput.length;
              return (
                <span
                  key={idx}
                  className={`w-2.5 h-2.5 rounded-full transition-all duration-150 ${
                    filled
                      ? dotActive
                      : "bg-slate-200 dark:bg-slate-700"
                  }`}
                />
              );
            })}
            {pinInput.length > maxDotCount && (
              <span className="text-[10px] font-black text-slate-400 mr-1">
                +{pinInput.length - maxDotCount}
              </span>
            )}
          </div>

          <div className="relative">
            <Lock
              size={18}
              className={`absolute right-4 top-1/2 -translate-y-1/2 pointer-events-none transition-colors ${
                pinError
                  ? "text-red-500"
                  : isDanger
                  ? "text-red-400/70"
                  : "text-slate-400"
              }`}
            />
            <input
              ref={inputRef}
              type={showPin ? "text" : "password"}
              inputMode="numeric"
              dir="ltr"
              autoComplete="off"
              spellCheck={false}
              disabled={lockState.isLockedOut}
              aria-label="رمز PIN"
              aria-invalid={pinError || lockState.isLockedOut}
              value={pinInput}
              onChange={(e) => {
                setPinInput(e.target.value);
                if (errorText) setErrorText(null);
              }}
              className={`w-full py-3.5 px-12 text-center text-2xl font-black tracking-[0.45em] border-2 rounded-2xl outline-none transition-all disabled:opacity-50 disabled:cursor-not-allowed ${
                pinError
                  ? "border-red-500 bg-red-50 dark:bg-red-900/20 animate-shake text-red-700 dark:text-red-300"
                  : `border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 text-slate-900 dark:text-white focus:ring-4 ${inputFocus}`
              }`}
              placeholder="••••"
            />
            <button
              type="button"
              onClick={() => setShowPin((v) => !v)}
              disabled={lockState.isLockedOut}
              aria-label={showPin ? "إخفاء الرمز" : "إظهار الرمز"}
              className="absolute left-3.5 top-1/2 -translate-y-1/2 p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 transition disabled:opacity-40"
            >
              {showPin ? <EyeOff size={18} /> : <Eye size={18} />}
            </button>
          </div>

          {errorText && !lockState.isLockedOut && (
            <p className="text-[11px] font-bold text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-950/30 border border-red-200/70 dark:border-red-900/50 rounded-xl px-3 py-1.5">
              {errorText}
            </p>
          )}

          {/* Toggleable touch keypad */}
          <div className="flex items-center justify-center">
            <button
              type="button"
              onClick={() => {
                hapticImpactLight();
                setShowKeypad((v) => !v);
              }}
              className="inline-flex items-center gap-1.5 text-[11px] font-bold text-slate-500 dark:text-slate-400 hover:text-amber-600 dark:hover:text-amber-400 py-1 px-2.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition"
            >
              <Grid3X3 size={13} />
              <span>{showKeypad ? "إخفاء لوحة الأرقام" : "لوحة أرقام لمسية"}</span>
            </button>
          </div>

          {showKeypad && (
            <div
              dir="ltr"
              className="grid grid-cols-3 gap-2 pt-1 animate-fade-in"
            >
              {KEYPAD_DIGITS.map((digit) => (
                <button
                  key={digit}
                  type="button"
                  disabled={lockState.isLockedOut}
                  onClick={() => handleKeypadDigit(digit)}
                  className="h-11 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-amber-50 dark:hover:bg-slate-700 active:scale-95 text-slate-800 dark:text-white font-black text-lg border border-slate-200/80 dark:border-slate-700 transition disabled:opacity-40"
                >
                  {digit}
                </button>
              ))}
              <button
                type="button"
                disabled={lockState.isLockedOut}
                onClick={handleKeypadClear}
                className="h-11 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-red-50 dark:hover:bg-red-900/20 active:scale-95 text-slate-500 dark:text-slate-400 hover:text-red-500 font-bold text-xs border border-slate-200/80 dark:border-slate-700 transition disabled:opacity-40"
              >
                مسح
              </button>
              <button
                type="button"
                disabled={lockState.isLockedOut}
                onClick={() => handleKeypadDigit("0")}
                className="h-11 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-amber-50 dark:hover:bg-slate-700 active:scale-95 text-slate-800 dark:text-white font-black text-lg border border-slate-200/80 dark:border-slate-700 transition disabled:opacity-40"
              >
                0
              </button>
              <button
                type="button"
                disabled={lockState.isLockedOut}
                onClick={handleKeypadBackspace}
                aria-label="حذف آخر رقم"
                className="h-11 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-amber-50 dark:hover:bg-slate-700 active:scale-95 text-slate-600 dark:text-slate-300 flex items-center justify-center border border-slate-200/80 dark:border-slate-700 transition disabled:opacity-40"
              >
                <Delete size={18} />
              </button>
            </div>
          )}

          <div className="flex gap-2.5 pt-2">
            <button
              type="button"
              onClick={handleClose}
              className="flex-1 py-3 bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 rounded-2xl font-bold text-sm hover:bg-slate-200 dark:hover:bg-slate-700 transition"
            >
              {cancelLabel}
            </button>
            <button
              type="submit"
              disabled={lockState.isLockedOut || !pinInput.trim()}
              className={`flex-[2] py-3 text-white rounded-2xl font-bold text-sm shadow-lg transition transform active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed disabled:active:scale-100 ${submitBtn}`}
            >
              {lockState.isLockedOut
                ? `انتظر (${lockState.remainingSeconds}ث)`
                : confirmLabel}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

export default SecurityPinModal;
