import React, { useState, useEffect, useRef } from "react";
import { LogOut } from "lucide-react";
import { subscribeToExitPrompt } from "../hooks/useBackButton";

const EXIT_ANIMATION_MS = 190;

export const ExitAppToast: React.FC = () => {
  const [shouldRender, setShouldRender] = useState(false);
  const [isShown, setIsShown] = useState(false);
  const [promptSeq, setPromptSeq] = useState(0);
  const hideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const enterFrameRef = useRef<number | null>(null);

  useEffect(() => {
    const clearPending = () => {
      if (hideTimerRef.current) {
        clearTimeout(hideTimerRef.current);
        hideTimerRef.current = null;
      }
      if (enterFrameRef.current !== null) {
        cancelAnimationFrame(enterFrameRef.current);
        enterFrameRef.current = null;
      }
    };

    const unsubscribe = subscribeToExitPrompt((show) => {
      clearPending();
      if (show) {
        setPromptSeq((seq) => seq + 1);
        setShouldRender(true);
        enterFrameRef.current = requestAnimationFrame(() => {
          enterFrameRef.current = requestAnimationFrame(() => {
            setIsShown(true);
            enterFrameRef.current = null;
          });
        });
      } else {
        setIsShown(false);
        hideTimerRef.current = setTimeout(() => {
          setShouldRender(false);
          hideTimerRef.current = null;
        }, EXIT_ANIMATION_MS);
      }
    });

    return () => {
      clearPending();
      unsubscribe();
    };
  }, []);

  if (!shouldRender) return null;

  return (
    <div
      className="fixed bottom-[calc(7rem+env(safe-area-inset-bottom))] sm:bottom-8 left-0 right-0 z-[9999] flex justify-center pointer-events-none select-none px-4"
      role="status"
      aria-live="polite"
      dir="rtl"
    >
      <div
        className={`w-full max-w-[332px] sm:w-auto sm:min-w-[292px] rounded-2xl overflow-hidden backdrop-blur-md border transition-all duration-200 ease-out transform-gpu bg-white/95 dark:bg-slate-800/95 border-slate-200 dark:border-slate-700 shadow-[0_14px_34px_-10px_rgba(15,24,41,0.28)] dark:shadow-[0_18px_42px_-8px_rgba(0,0,0,0.68)] ${
          isShown
            ? "opacity-100 translate-y-0 scale-100"
            : "opacity-0 translate-y-3 scale-[0.97]"
        }`}
      >
        <div className="px-4 py-3 flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-amber-50 dark:bg-amber-500/15 border border-amber-200/80 dark:border-amber-500/30 flex items-center justify-center shrink-0">
            <LogOut
              className="w-[18px] h-[18px] text-amber-600 dark:text-amber-400 -scale-x-100"
              strokeWidth={2.2}
            />
          </div>
          <div className="min-w-0 flex-1 text-right">
            <p className="text-[13px] sm:text-sm font-bold text-slate-900 dark:text-white leading-snug whitespace-nowrap truncate">
              اضغط رجوع مرة أخرى للخروج
            </p>
            <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400 leading-tight mt-0.5">
              خلال ثانيتين لإغلاق التطبيق
            </p>
          </div>
        </div>
        <div className="h-[3px] w-full bg-slate-100 dark:bg-slate-700/70 overflow-hidden">
          <div
            key={promptSeq}
            className="h-full w-full bg-gradient-to-l from-amber-500 to-amber-400 origin-right exit-toast-timer"
          />
        </div>
      </div>
    </div>
  );
};
