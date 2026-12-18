import React, { useEffect, useState } from "react";
import {
  CheckCircle2,
  AlertTriangle,
  Loader2,
  Rocket,
  Minimize2,
  Maximize2,
  X,
  Check,
} from "lucide-react";
import { formatDigits } from "../types";
import {
  AppUpdateProgressState,
  clearAppUpdateProgress,
  subscribeAppUpdateProgress,
} from "../services/otaUpdateService";

interface AppUpdateProgressModalProps {
  digitStyle?: "western" | "eastern";
}

const MODE_STEPS: Record<AppUpdateProgressState["mode"], string[]> = {
  install: [
    "تنزيل حزمة التحديث من السحابة",
    "فك الضغط والتحقق من الملفات",
    "تثبيت النسخة وترقية البيئة",
    "تفعيل الإصدار الجديد وتشغيله",
  ],
  publish: [
    "ترقية الإصدار في البيئات والبناء",
    "رفع حزمة التحديث إلى Google Drive",
    "تحديث سجل الإصدارات السحابي",
    "اكتمال النشر لجميع الأجهزة",
  ],
  build: [
    "ترقية أرقام الإصدار في البيئات",
    "تجميع وبناء حزمة التطبيق",
    "مزامنة مشاريع الأندرويد والآيفون",
    "جاهزية الملفات والإصدار الجديد",
  ],
  sw: [
    "رصد نسخة جديدة من التطبيق",
    "تنزيل الملفات المحدثة في الخلفية",
    "تفعيل النسخة الجديدة وتحديث الكاش",
    "إعادة تشغيل التطبيق بالإصدار الأحدث",
  ],
};

export const AppUpdateProgressModal: React.FC<AppUpdateProgressModalProps> = ({
  digitStyle = "western",
}) => {
  const [state, setState] = useState<AppUpdateProgressState | null>(null);
  const [swState, setSwState] = useState<AppUpdateProgressState | null>(null);
  const [minimized, setMinimized] = useState(false);

  useEffect(() => {
    const unsub = subscribeAppUpdateProgress((next) => {
      setState(next);
      if (next && next.stage !== "done" && next.percent <= 15) {
        setMinimized(false);
      }
    });

    const onSwEvent = (ev: Event) => {
      const detail = (ev as CustomEvent<AppUpdateProgressState | null>).detail;
      setSwState(detail || null);
    };
    window.addEventListener("andrew-sw-update-progress", onSwEvent as EventListener);

    return () => {
      unsub();
      window.removeEventListener("andrew-sw-update-progress", onSwEvent as EventListener);
    };
  }, []);

  const activeState = state?.active ? state : swState?.active ? swState : null;
  if (!activeState) return null;

  const pct = Math.max(0, Math.min(100, Math.round(activeState.percent || 0)));
  const isError = activeState.stage === "error";
  const isDone = activeState.stage === "done" || activeState.stage === "restarting";
  const steps = MODE_STEPS[activeState.mode] || MODE_STEPS.install;
  const activeStepIdx = Math.max(1, Math.min(steps.length, activeState.stepIndex || 1));

  const dismiss = () => {
    clearAppUpdateProgress();
    setSwState(null);
    setMinimized(false);
  };

  if (minimized && !isError) {
    return (
      <div
        dir="rtl"
        className="fixed bottom-[calc(5.25rem+env(safe-area-inset-bottom))] md:bottom-5 left-4 z-[999990] w-72 max-w-[calc(100vw-2rem)] bg-slate-900 dark:bg-slate-800 text-white rounded-2xl border border-amber-500/40 shadow-2xl p-3.5 space-y-2 animate-slide-up"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            {isDone ? (
              <CheckCircle2 size={16} className="text-emerald-400 shrink-0" />
            ) : (
              <Loader2 size={16} className="animate-spin text-amber-400 shrink-0" />
            )}
            <span className="text-xs font-bold truncate">{activeState.title}</span>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <span className="text-xs font-black text-amber-400 tabular-nums">
              {formatDigits(pct, digitStyle)}%
            </span>
            <button
              type="button"
              onClick={() => setMinimized(false)}
              className="p-1 rounded-lg hover:bg-white/10 text-slate-300 hover:text-white transition"
              title="تكبير نافذة التحديث"
            >
              <Maximize2 size={14} />
            </button>
          </div>
        </div>
        <div className="w-full h-2 bg-slate-700 rounded-full overflow-hidden">
          <div
            className={`h-full transition-all duration-300 ${
              isDone ? "bg-emerald-500" : "bg-amber-500"
            }`}
            style={{ width: `${Math.max(4, pct)}%` }}
          />
        </div>
        <div className="text-[11px] text-slate-300 truncate">{activeState.message}</div>
      </div>
    );
  }

  return (
    <div
      dir="rtl"
      className="fixed inset-0 z-[1000000] flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-sm animate-fade-in"
    >
      <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl shadow-2xl overflow-hidden animate-scale-up">
        {/* Header */}
        <div
          className={`p-4 sm:p-5 flex items-center justify-between gap-3 text-white ${
            isError
              ? "bg-gradient-to-r from-red-600 to-rose-700"
              : isDone
                ? "bg-gradient-to-r from-emerald-600 to-teal-700"
                : "bg-gradient-to-r from-slate-900 via-slate-800 to-amber-800"
          }`}
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
              {isError ? (
                <AlertTriangle size={20} />
              ) : isDone ? (
                <CheckCircle2 size={20} />
              ) : (
                <Rocket size={20} className="animate-pulse" />
              )}
            </div>
            <div className="min-w-0">
              <div className="text-sm sm:text-base font-black truncate">{activeState.title}</div>
              <div className="text-[11px] text-white/85 flex items-center gap-2 tabular-nums">
                <span>
                  الخطوة {formatDigits(activeStepIdx, digitStyle)} من{" "}
                  {formatDigits(steps.length, digitStyle)}
                </span>
                {activeState.targetVersion && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span dir="ltr" className="font-mono font-bold">
                      v{formatDigits(activeState.targetVersion, digitStyle)}
                    </span>
                  </>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {activeState.canMinimize && !isError && !isDone && (
              <button
                type="button"
                onClick={() => setMinimized(true)}
                className="w-8 h-8 rounded-lg bg-white/15 hover:bg-white/25 flex items-center justify-center transition"
                title="تصغير في الخلفية"
              >
                <Minimize2 size={15} />
              </button>
            )}
            {(isError || isDone) && (
              <button
                type="button"
                onClick={dismiss}
                className="w-8 h-8 rounded-lg bg-white/15 hover:bg-white/25 flex items-center justify-center transition"
                title="إغلاق"
              >
                <X size={16} />
              </button>
            )}
          </div>
        </div>

        {/* Body */}
        <div className="p-5 space-y-5">
          {/* Progress Bar + Percentage */}
          <div className="space-y-2">
            <div className="flex items-start justify-between gap-2 text-xs font-bold">
              <span className="text-slate-700 dark:text-slate-200 flex items-start gap-1.5 min-w-0 flex-1">
                {!isError && !isDone && (
                  <Loader2 size={14} className="animate-spin text-amber-600 shrink-0 mt-0.5" />
                )}
                <span className={isError ? "whitespace-normal break-words leading-relaxed" : "truncate"}>
                  {activeState.message}
                </span>
              </span>
              <span
                className={`text-sm font-black tabular-nums shrink-0 ${
                  isError
                    ? "text-red-600 dark:text-red-400"
                    : isDone
                      ? "text-emerald-600 dark:text-emerald-400"
                      : "text-amber-600 dark:text-amber-400"
                }`}
              >
                {formatDigits(pct, digitStyle)}%
              </span>
            </div>

            <div className="w-full h-3 bg-slate-200 dark:bg-slate-800 rounded-full overflow-hidden">
              <div
                className={`h-full transition-all duration-300 rounded-full ${
                  isError
                    ? "bg-red-500"
                    : isDone
                      ? "bg-emerald-500"
                      : "bg-gradient-to-r from-amber-500 to-amber-600"
                }`}
                style={{ width: `${isError ? 100 : Math.max(4, pct)}%` }}
              />
            </div>
          </div>

          {/* 4-Stage Visual Checklist */}
          <div className="space-y-2 bg-slate-50 dark:bg-slate-800/50 rounded-xl p-3.5 border border-slate-200 dark:border-slate-700/80">
            {steps.map((label, idx) => {
              const num = idx + 1;
              const completed = !isError && (isDone || num < activeStepIdx);
              const current = !isError && !isDone && num === activeStepIdx;
              const failedStep = isError && num === activeStepIdx;

              return (
                <div
                  key={label}
                  className={`flex items-center gap-2.5 text-xs transition ${
                    completed
                      ? "text-emerald-700 dark:text-emerald-400 font-bold"
                      : current
                        ? "text-slate-900 dark:text-white font-black"
                        : failedStep
                          ? "text-red-600 dark:text-red-400 font-bold"
                          : "text-slate-400 dark:text-slate-500 font-medium"
                  }`}
                >
                  <div
                    className={`w-5 h-5 rounded-full flex items-center justify-center shrink-0 text-[10px] font-bold ${
                      completed
                        ? "bg-emerald-500 text-white"
                        : current
                          ? "bg-amber-500 text-white"
                          : failedStep
                            ? "bg-red-500 text-white"
                            : "bg-slate-200 dark:bg-slate-700 text-slate-500 dark:text-slate-400"
                    }`}
                  >
                    {completed ? (
                      <Check size={12} strokeWidth={3} />
                    ) : current ? (
                      <Loader2 size={11} className="animate-spin" />
                    ) : failedStep ? (
                      <X size={11} />
                    ) : (
                      formatDigits(num, digitStyle)
                    )}
                  </div>
                  <span className="truncate">{label}</span>
                </div>
              );
            })}
          </div>

          {isError && (
            <button
              type="button"
              onClick={dismiss}
              className="w-full py-2.5 bg-red-600 hover:bg-red-700 text-white font-bold text-xs rounded-xl transition cursor-pointer"
            >
              إغلاق المحاولة
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

export default AppUpdateProgressModal;
