import React, { useState, useEffect, useCallback, useRef } from "react";
import { Fingerprint, ScanFace, Loader2, AlertCircle, Settings } from "lucide-react";
import { Capacitor } from "@capacitor/core";
import {
  authenticateBiometricDetailed,
  getBiometricInfo,
  openBiometricSettings,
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
  const storeEnableBiometric = useAppStore((s) => s.settings?.enableBiometric);
  const effectiveMode = biometricMode || storeBiometricMode || "both";
  const [isSupported, setIsSupported] = useState<boolean | null>(null);
  const [bioInfo, setBioInfo] = useState<BiometricInfo | null>(null);
  const [activeLoadingMode, setActiveLoadingMode] = useState<
    "face" | "fingerprint" | "both" | null
  >(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isNotEnrolled, setIsNotEnrolled] = useState<boolean>(false);
  const isRunningRef = useRef(false);
  const autoPromptedRef = useRef(false);
  const mountedRef = useRef(true);

  const isLoading = activeLoadingMode !== null;

  useEffect(() => {
    mountedRef.current = true;
    (async () => {
      try {
        const info = await getBiometricInfo();
        if (!mountedRef.current) return;
        setBioInfo(info);
        setIsSupported(info.isAvailable);
        setIsNotEnrolled(!!info.notEnrolled);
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

  const handleBiometricAuth = useCallback(
    async (requestedMode: "face" | "fingerprint" | "both") => {
      if (disabled || isRunningRef.current) return;
      isRunningRef.current = true;
      try {
        setActiveLoadingMode(requestedMode);
        setErrorMessage(null);
        hapticImpactMedium();

        const reason =
          requestedMode === "face"
            ? `التحقق من بصمة الوجه - ${appName}`
            : requestedMode === "fingerprint"
            ? `التحقق من بصمة الإصبع - ${appName}`
            : `التحقق من الهوية - ${appName}`;

        const res = await authenticateBiometricDetailed(
          requestedMode,
          appName,
          reason
        );
        if (!mountedRef.current) return;

        if (res.success) {
          setIsNotEnrolled(false);
          hapticNotificationSuccess();
          playSuccess();
          onSuccess();
        } else {
          setIsNotEnrolled(!!res.notEnrolled);
          if (!res.cancelled) {
            hapticNotificationError();
            playError();
          }
          setErrorMessage(
            res.message ||
              (res.cancelled
                ? "تم إلغاء التحقق الحيوي. يمكنك المحاولة مرة أخرى أو إدخال الرمز."
                : "تعذر التحقق من البصمة. يرجى المحاولة ثانية أو إدخال الرمز.")
          );
          if (onError) onError(res);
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
          setActiveLoadingMode(null);
        }
      }
    },
    [disabled, appName, onSuccess, onError]
  );

  useEffect(() => {
    if (
      autoPrompt &&
      !disabled &&
      isSupported === true &&
      !autoPromptedRef.current &&
      !isRunningRef.current
    ) {
      autoPromptedRef.current = true;
      handleBiometricAuth(effectiveMode);
    }
  }, [autoPrompt, disabled, isSupported, effectiveMode, handleBiometricAuth]);

  // Respect explicit disable from settings if no mode override provided
  if (storeEnableBiometric === false && !biometricMode) {
    return null;
  }

  // If biometrics not supported and not merely unenrolled, render nothing
  if (isSupported === false && !isNotEnrolled) {
    return null;
  }

  const canShowFace = bioInfo?.hasFace ?? effectiveMode !== "fingerprint";
  const canShowFingerprint = bioInfo?.hasFingerprint ?? effectiveMode !== "face";
  const showDualButtons =
    effectiveMode === "both" && canShowFace && canShowFingerprint && isSupported !== false;

  const isSingleFace =
    effectiveMode === "face" ||
    (effectiveMode === "both" && canShowFace && !canShowFingerprint);
  const SingleIcon = isSingleFace ? ScanFace : Fingerprint;
  const singleTargetMode: "face" | "fingerprint" | "both" =
    effectiveMode === "face"
      ? "face"
      : effectiveMode === "fingerprint"
      ? "fingerprint"
      : canShowFace && !canShowFingerprint
      ? "face"
      : !canShowFace && canShowFingerprint
      ? "fingerprint"
      : "both";
  const defaultSingleLabel =
    singleTargetMode === "face"
      ? "الدخول ببصمة الوجه"
      : singleTargetMode === "fingerprint"
      ? "الدخول ببصمة الإصبع"
      : "الدخول ببصمة الوجه أو الإصبع";

  return (
    <div className={`w-full ${className}`}>
      <div className="flex flex-col items-center">
        {isSupported === false && isNotEnrolled ? (
          <div className="w-full p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/70 text-[11px] font-bold text-amber-700 dark:text-amber-300 flex items-center justify-between gap-2">
            <span>لم يتم تسجيل بصمة وجه أو إصبع في الجهاز</span>
            {Capacitor.isNativePlatform() && (
              <button
                type="button"
                onClick={() => openBiometricSettings()}
                className="px-2 py-1 rounded-lg bg-amber-500 text-white hover:bg-amber-600 transition flex items-center gap-1 shrink-0"
              >
                <Settings size={12} />
                <span>الإعدادات</span>
              </button>
            )}
          </div>
        ) : showDualButtons ? (
          <div className="grid grid-cols-2 gap-2 w-full">
            <button
              type="button"
              onClick={() => handleBiometricAuth("face")}
              disabled={disabled || isLoading || isSupported === null}
              aria-busy={activeLoadingMode === "face"}
              className={`w-full flex items-center justify-center gap-1.5 rounded-2xl font-black transition active:scale-95 shadow-xs border ${
                compact
                  ? "py-2.5 px-2 text-xs bg-amber-500 hover:bg-amber-600 text-white border-amber-600"
                  : "py-3 px-2.5 text-xs bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-600 hover:to-amber-700 text-white border-amber-600/80 shadow-md hover:shadow-lg"
              } disabled:opacity-55 disabled:cursor-not-allowed disabled:active:scale-100`}
            >
              {activeLoadingMode === "face" ? (
                <Loader2 size={16} className="animate-spin shrink-0" />
              ) : (
                <ScanFace size={18} className="shrink-0" />
              )}
              <span>بصمة الوجه</span>
            </button>
            <button
              type="button"
              onClick={() => handleBiometricAuth("fingerprint")}
              disabled={disabled || isLoading || isSupported === null}
              aria-busy={activeLoadingMode === "fingerprint"}
              className={`w-full flex items-center justify-center gap-1.5 rounded-2xl font-black transition active:scale-95 shadow-xs border ${
                compact
                  ? "py-2.5 px-2 text-xs bg-slate-800 hover:bg-slate-900 dark:bg-slate-700 dark:hover:bg-slate-600 text-white border-slate-700"
                  : "py-3 px-2.5 text-xs bg-slate-800 hover:bg-slate-900 dark:bg-slate-700 dark:hover:bg-slate-600 text-white border-slate-700/80 shadow-md hover:shadow-lg"
              } disabled:opacity-55 disabled:cursor-not-allowed disabled:active:scale-100`}
            >
              {activeLoadingMode === "fingerprint" ? (
                <Loader2 size={16} className="animate-spin shrink-0" />
              ) : (
                <Fingerprint size={18} className="shrink-0" />
              )}
              <span>بصمة الإصبع</span>
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => handleBiometricAuth(singleTargetMode)}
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
                <span>
                  {activeLoadingMode === "face"
                    ? "جاري فحص بصمة الوجه..."
                    : "جاري التحقق من البصمة..."}
                </span>
              </>
            ) : (
              <>
                <SingleIcon size={compact ? 18 : 20} className="shrink-0" />
                <span>{buttonText || defaultSingleLabel}</span>
              </>
            )}
          </button>
        )}

        {errorMessage && !disabled && (
          <div className="flex items-center justify-between gap-1.5 mt-2 text-[11px] font-bold text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/40 p-2 rounded-xl border border-amber-200 dark:border-amber-900 w-full">
            <div className="flex items-center gap-1.5 min-w-0">
              <AlertCircle size={14} className="shrink-0" />
              <span>{errorMessage}</span>
            </div>
            {isNotEnrolled && Capacitor.isNativePlatform() && (
              <button
                type="button"
                onClick={() => openBiometricSettings()}
                className="px-2 py-1 rounded-lg bg-amber-500 text-white hover:bg-amber-600 transition shrink-0 text-[10px]"
              >
                الإعدادات
              </button>
            )}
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
