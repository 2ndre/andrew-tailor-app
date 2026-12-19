import React, { useState, useEffect, useCallback, useRef } from "react";
import { Fingerprint, ScanFace, Loader2, AlertCircle } from "lucide-react";
import {
  isBiometricSupported,
  authenticateBiometric,
  authenticateWithFace,
  authenticateWithFingerprint,
  getBiometricInfo,
  BiometricInfo,
} from "../services/biometricService";
import {
  hapticNotificationSuccess,
  hapticNotificationError,
  hapticImpactMedium,
} from "../services/hapticsService";
import { playSuccess, playError } from "../services/audioService";
import { useAppStore } from "../store/useAppStore";

export interface BiometricPromptSectionProps {
  onSuccess: () => void;
  onError?: (error?: unknown) => void;
  appName?: string;
  compact?: boolean;
  showDivider?: boolean;
  dividerText?: string;
  className?: string;
  buttonText?: string;
  autoPrompt?: boolean;
  disabled?: boolean;
  biometricMode?: "face" | "fingerprint" | "both";
}

export const BiometricPromptSection: React.FC<BiometricPromptSectionProps> = ({
  onSuccess,
  onError,
  appName = "أندرو",
  compact = false,
  showDivider = false,
  dividerText = "أو استخدام رمز PIN",
  className = "",
  buttonText,
  autoPrompt = false,
  disabled = false,
  biometricMode,
}) => {
  const storeBiometricMode = useAppStore((s) => s.settings?.biometricMode);
  const effectiveMode = biometricMode || storeBiometricMode || "both";
  const [isSupported, setIsSupported] = useState<boolean | null>(null);
  const [bioInfo, setBioInfo] = useState<BiometricInfo | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const isRunningRef = useRef(false);
  const autoPromptedRef = useRef(false);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    (async () => {
      try {
        const supported = await isBiometricSupported();
        if (!mountedRef.current) return;
        setIsSupported(supported);
        if (supported) {
          const info = await getBiometricInfo();
          if (mountedRef.current) {
            setBioInfo(info);
          }
        }
      } catch {
        if (mountedRef.current) {
          setIsSupported(false);
        }
      }
    })();
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (disabled && errorMessage) {
      setErrorMessage(null);
    }
  }, [disabled, errorMessage]);

  const handleBiometricAuth = useCallback(async () => {
    if (disabled || isLoading || isRunningRef.current) return;
    isRunningRef.current = true;
    try {
      setIsLoading(true);
      setErrorMessage(null);
      hapticImpactMedium();

      const success =
        effectiveMode === "face"
          ? await authenticateWithFace(appName, `التحقق من الهوية - ${appName}`)
          : effectiveMode === "fingerprint"
          ? await authenticateWithFingerprint(appName, `التحقق من الهوية - ${appName}`)
          : await authenticateBiometric(appName);
      if (!mountedRef.current) return;
      if (success) {
        hapticNotificationSuccess();
        playSuccess();
        onSuccess();
      } else {
        hapticNotificationError();
        playError();
        setErrorMessage("تعذر التحقق من البصمة. يرجى المحاولة ثانية أو إدخال الرمز.");
        if (onError) onError();
      }
    } catch (err: unknown) {
      if (!mountedRef.current) return;
      hapticNotificationError();
      playError();
      setErrorMessage("حدث خطأ أثناء المصادقة الحيوية.");
      if (onError) onError(err);
    } finally {
      isRunningRef.current = false;
      if (mountedRef.current) {
        setIsLoading(false);
      }
    }
  }, [disabled, isLoading, appName, effectiveMode, onSuccess, onError]);

  useEffect(() => {
    if (
      autoPrompt &&
      !disabled &&
      isSupported === true &&
      !autoPromptedRef.current &&
      !isRunningRef.current
    ) {
      autoPromptedRef.current = true;
      handleBiometricAuth();
    }
  }, [autoPrompt, disabled, isSupported, handleBiometricAuth]);

  // If biometrics not supported on this device/browser, render nothing
  if (isSupported === false) {
    return null;
  }

  const isFace =
    effectiveMode === "face" ||
    (effectiveMode !== "fingerprint" &&
      (bioInfo?.hasFace || bioInfo?.authType === "face"));
  const IconComponent = isFace ? ScanFace : Fingerprint;
  const defaultLabel = isFace
    ? "الدخول ببصمة الوجه (Face ID)"
    : "الدخول ببصمة الإصبع (Biometric)";

  return (
    <div className={`w-full ${className}`}>
      <div className="flex flex-col items-center">
        <button
          type="button"
          onClick={handleBiometricAuth}
          disabled={disabled || isLoading || isSupported === null}
          aria-busy={isLoading}
          className={`w-full flex items-center justify-center gap-2.5 rounded-2xl font-black transition active:scale-95 shadow-xs border ${
            compact
              ? "py-2.5 px-3 text-xs bg-amber-500 hover:bg-amber-600 text-white border-amber-600"
              : "py-3 px-4 text-sm bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-600 hover:to-amber-700 text-white border-amber-600/80 shadow-md hover:shadow-lg"
          } disabled:opacity-55 disabled:cursor-not-allowed disabled:active:scale-100`}
        >
          {isLoading ? (
            <>
              <Loader2 size={compact ? 16 : 18} className="animate-spin shrink-0" />
              <span>جاري التحقق من البصمة...</span>
            </>
          ) : (
            <>
              <IconComponent size={compact ? 18 : 20} className="shrink-0" />
              <span>{buttonText || defaultLabel}</span>
            </>
          )}
        </button>

        {errorMessage && !disabled && (
          <div className="flex items-center gap-1.5 mt-2 text-[11px] font-bold text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/40 p-2 rounded-xl border border-amber-200 dark:border-amber-900 w-full animate-shake">
            <AlertCircle size={14} className="shrink-0" />
            <span>{errorMessage}</span>
          </div>
        )}
      </div>

      {showDivider && (
        <div className="relative flex py-3 items-center w-full">
          <div className="grow border-t border-slate-200 dark:border-slate-700"></div>
          <span className="shrink-0 mx-3 text-[11px] font-bold text-slate-400 dark:text-slate-500">
            {dividerText}
          </span>
          <div className="grow border-t border-slate-200 dark:border-slate-700"></div>
        </div>
      )}
    </div>
  );
};
