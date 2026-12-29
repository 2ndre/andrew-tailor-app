import React, { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  Trash2,
  X,
  CheckCircle,
  HelpCircle,
} from "lucide-react";
import { useAppStore } from "../store/useAppStore";
import { useBackButton } from "../hooks/useBackButton";
import { BiometricPromptSection } from "./BiometricPromptSection";
import {
  playConfirm,
  playSuccess,
  playError,
  playCancel,
} from "../services/audioService";
import {
  hapticNotificationWarning,
  hapticNotificationSuccess,
  hapticImpactMedium,
  hapticNotificationError,
} from "../services/hapticsService";

interface ConfirmModalProps {
  isOpen?: boolean;
  title?: string;
  message?: string;
  onConfirm?: (inputValue?: string) => void;
  confirmText?: string;
  onCancel?: () => void;
  cancelText?: string;
  onNeutral?: () => void;
  neutralText?: string;
  variant?: "danger" | "success" | "info";
  inputType?: "text" | "password" | "number";
  inputPlaceholder?: string;
  inputLabel?: string;
  zIndex?: number;
  showCancel?: boolean;
}

const ConfirmModal: React.FC<ConfirmModalProps> = (props) => {
  // Determine if we are using local props or global store state
  const isLocal = props.isOpen !== undefined;
  const dialog = useAppStore((s) => s.dialog);
  const hideDialog = useAppStore((s) => s.hideDialog);
  const settings = useAppStore((s) => s.settings);
  const [inputValue, setInputValue] = useState("");
  const confirmButtonRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const isOpen = isLocal ? props.isOpen : dialog.isOpen;
  const title = isLocal ? props.title : dialog.title;
  const message = isLocal ? props.message : dialog.message;
  const variant = isLocal ? props.variant || "info" : dialog.variant;
  const inputType = isLocal ? props.inputType : dialog.inputType;
  const inputPlaceholder = isLocal
    ? props.inputPlaceholder
    : dialog.inputPlaceholder;
  const inputLabel = isLocal ? props.inputLabel : dialog.inputLabel;
  const zIndex = isLocal ? props.zIndex || 200 : 200;

  // Logic to determine if we should show the cancel button
  const onConfirmProp = isLocal ? props.onConfirm : dialog.onConfirm;
  const onCancelProp = isLocal ? props.onCancel : dialog.onCancel;
  const cancelTextProp = isLocal ? props.cancelText : dialog.cancelText;
  const confirmTextProp = isLocal ? props.confirmText : dialog.confirmText;
  const explicitShowCancel = isLocal ? props.showCancel : dialog.showCancel;

  const onNeutralProp = isLocal ? props.onNeutral : dialog.onNeutral;
  const neutralTextProp = isLocal ? props.neutralText : dialog.neutralText;

  const showCancel =
    explicitShowCancel !== undefined
      ? explicitShowCancel
      : !!onCancelProp || !!cancelTextProp || !!inputType || !!onConfirmProp;

  const defaultConfirmText = showCancel ? "تأكيد" : "موافق";
  const confirmText = confirmTextProp || defaultConfirmText;
  const cancelText = cancelTextProp || "إلغاء";

  const handleCancel = React.useCallback(() => {
    playCancel();
    if (isLocal) {
      props.onCancel?.();
    } else {
      const currentCancel = useAppStore.getState().dialog.onCancel;
      hideDialog();
      currentCancel?.();
    }
  }, [isLocal, props.onCancel, hideDialog]);

  const handleNeutral = React.useCallback(() => {
    playConfirm();
    if (isLocal) {
      props.onNeutral?.();
    } else {
      const currentNeutral = useAppStore.getState().dialog.onNeutral;
      hideDialog();
      currentNeutral?.();
    }
  }, [isLocal, props.onNeutral, hideDialog]);

  const handleConfirm = React.useCallback(() => {
    if (variant === "danger") {
      playError();
      hapticNotificationError();
    } else {
      playSuccess();
      hapticNotificationSuccess();
    }
    if (isLocal) {
      props.onConfirm?.(inputValue);
    } else {
      const onConfirmFunc = useAppStore.getState().dialog.onConfirm;
      hideDialog();
      setTimeout(() => {
        onConfirmFunc?.(inputValue);
      }, 50);
    }
  }, [
    variant,
    isLocal,
    props.onConfirm,
    hideDialog,
    inputValue,
  ]);

  const handleBiometricSuccess = React.useCallback(() => {
    playSuccess();
    hapticNotificationSuccess();
    const pinToPass = settings?.pin || inputValue || "verified";
    setInputValue(pinToPass);
    if (isLocal) {
      props.onConfirm?.(pinToPass);
    } else {
      const onConfirmFunc = useAppStore.getState().dialog.onConfirm;
      hideDialog();
      setTimeout(() => {
        onConfirmFunc?.(pinToPass);
      }, 50);
    }
  }, [isLocal, props.onConfirm, hideDialog, settings?.pin, inputValue]);

  useBackButton(handleCancel, !!isOpen, 50);

  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Enter") {
        // Respect focused Cancel / Neutral buttons so pressing Enter on Cancel never accidentally confirms
        if (document.activeElement instanceof HTMLButtonElement) {
          return;
        }
        e.preventDefault();
        e.stopPropagation();
        handleConfirm();
      } else if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        handleCancel();
      }
    };

    window.addEventListener("keydown", handleKeyDown, { capture: true });
    return () =>
      window.removeEventListener("keydown", handleKeyDown, { capture: true });
  }, [isOpen, handleConfirm, handleCancel]);

  useEffect(() => {
    if (!isOpen) return;

    // Play sound and haptics on open
    switch (variant) {
      case "danger":
        hapticNotificationWarning();
        break;
      case "success":
        hapticNotificationSuccess();
        break;
      default:
        hapticImpactMedium();
        break;
    }

    playConfirm();

    setInputValue(""); // Reset input on open

    const focusTimer = setTimeout(() => {
      if (inputType) {
        inputRef.current?.focus();
      } else {
        confirmButtonRef.current?.focus();
      }
    }, 50);

    return () => clearTimeout(focusTimer);
  }, [isOpen, inputType]);

  if (!isOpen) return null;

  const getIcon = () => {
    if (variant === "danger")
      return (
        <AlertTriangle className="text-red-600 dark:text-red-400" size={32} />
      );
    if (variant === "success")
      return (
        <CheckCircle className="text-green-600 dark:text-green-400" size={32} />
      );
    return (
      <HelpCircle className="text-blue-600 dark:text-blue-400" size={32} />
    );
  };

  const getBgColor = () => {
    if (variant === "danger") return "bg-red-100 dark:bg-red-900/30";
    if (variant === "success") return "bg-green-100 dark:bg-green-900/30";
    return "bg-blue-100 dark:bg-blue-900/30";
  };

  const getBtnColor = () => {
    if (variant === "danger")
      return "bg-red-600 hover:bg-red-700 shadow-red-600/30";
    if (variant === "success")
      return "bg-green-600 hover:bg-green-700 shadow-green-600/30";
    return "bg-blue-600 hover:bg-blue-700 shadow-blue-600/30";
  };

  return (
    <div
      className="fixed inset-0 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 animate-fade-in"
      style={{ zIndex: zIndex }}
      onClick={(e) => e.stopPropagation()}
    >
      <div className="bg-white dark:bg-slate-900 rounded-3xl w-full max-w-sm shadow-2xl overflow-hidden transform transition-all scale-100 border border-slate-200 dark:border-slate-800">
        <div className="p-6 text-center">
          <div
            className={`w-20 h-20 rounded-full flex items-center justify-center mx-auto mb-6 ${getBgColor()}`}
          >
            {getIcon()}
          </div>

          <h3 className="text-xl font-black text-slate-800 dark:text-white mb-3">
            {title}
          </h3>
          <p className="text-slate-500 dark:text-slate-400 mb-6 text-sm leading-relaxed font-medium whitespace-pre-wrap">
            {message}
          </p>

          {inputType === "password" &&
            !String(title || "").includes("تشفير") &&
            !String(message || "").includes("فك التشفير") &&
            !String(message || "").includes("التشفير") && (
              <BiometricPromptSection
                onSuccess={handleBiometricSuccess}
                compact
                showDivider
                dividerText="أو كتابة كلمة المرور / رمز PIN"
              />
            )}

          {inputType && (
            <div className="mb-6">
              {inputLabel && (
                <label className="block text-xs font-bold text-slate-500 mb-2">
                  {inputLabel}
                </label>
              )}
              <input
                ref={inputRef}
                type={inputType}
                value={inputValue}
                onChange={(e) => setInputValue(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    e.stopPropagation();
                    handleConfirm();
                  }
                }}
                placeholder={inputPlaceholder || ""}
                className="w-full p-3 bg-slate-100 dark:bg-slate-800 border-2 border-slate-200 dark:border-slate-700 rounded-xl outline-none focus:border-amber-500 transition text-center font-bold"
              />
            </div>
          )}

          <div className="flex flex-col gap-2 mt-4 w-full">
            {neutralTextProp ? (
              <>
                <button
                  ref={confirmButtonRef}
                  onClick={handleConfirm}
                  className={`w-full px-3 py-2.5 rounded-xl text-white shadow-lg text-xs font-bold transition flex items-center justify-center gap-1 ${getBtnColor()}`}
                >
                  {variant === "danger" &&
                    (/حذف|مسح|تصفير/.test(confirmText) ? (
                      <Trash2 size={14} />
                    ) : (
                      <AlertTriangle size={14} />
                    ))}
                  {variant === "success" && <CheckCircle size={14} />}
                  <span>{confirmText}</span>
                </button>

                <button
                  onClick={handleNeutral}
                  className="w-full px-3 py-2.5 rounded-xl bg-blue-50 dark:bg-blue-950/40 text-blue-600 dark:text-blue-400 hover:bg-blue-100 dark:hover:bg-blue-900/40 text-xs font-bold transition flex items-center justify-center gap-1 border border-blue-200 dark:border-blue-800"
                >
                  <CheckCircle size={14} />
                  <span>{neutralTextProp}</span>
                </button>

                <button
                  onClick={handleCancel}
                  className="w-full px-3 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700 text-xs font-bold transition flex items-center justify-center gap-1 border border-slate-200 dark:border-slate-700"
                >
                  <X size={14} />
                  <span>{cancelText}</span>
                </button>
              </>
            ) : showCancel ? (
              <div className="flex flex-row gap-2.5 justify-center w-full">
                <button
                  ref={confirmButtonRef}
                  onClick={handleConfirm}
                  className={`flex-1 px-3 py-2.5 rounded-xl text-white shadow-lg text-xs font-bold transition flex items-center justify-center gap-1 ${getBtnColor()}`}
                >
                  {variant === "danger" &&
                    (/حذف|مسح|تصفير/.test(confirmText) ? (
                      <Trash2 size={14} />
                    ) : (
                      <AlertTriangle size={14} />
                    ))}
                  {variant === "success" && <CheckCircle size={14} />}
                  <span>{confirmText}</span>
                </button>

                <button
                  onClick={handleCancel}
                  className="flex-1 px-3 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700 text-xs font-bold transition flex items-center justify-center gap-1 border border-slate-200 dark:border-slate-700"
                >
                  <X size={14} />
                  <span>{cancelText}</span>
                </button>
              </div>
            ) : (
              <button
                ref={confirmButtonRef}
                onClick={handleConfirm}
                className={`w-auto min-w-[110px] max-w-[150px] mx-auto px-5 py-2.5 rounded-xl text-white shadow-lg text-xs font-bold transition flex items-center justify-center gap-1 ${getBtnColor()}`}
              >
                {variant === "success" && <CheckCircle size={14} />}
                <span>{confirmText}</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export default ConfirmModal;
