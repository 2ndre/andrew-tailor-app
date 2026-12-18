import React, { useState, useEffect } from "react";
import { LogOut } from "lucide-react";
import { subscribeToExitPrompt } from "../hooks/useBackButton";

export const ExitAppToast: React.FC = () => {
  const [isVisible, setIsVisible] = useState(false);

  useEffect(() => {
    const unsubscribe = subscribeToExitPrompt((show) => {
      setIsVisible(show);
    });
    return unsubscribe;
  }, []);

  if (!isVisible) return null;

  return (
    <div
      className="fixed bottom-[calc(7.25rem+env(safe-area-inset-bottom))] sm:bottom-24 left-0 right-0 z-[9999] flex justify-center pointer-events-none select-none px-4 animate-fade-in"
      role="status"
      aria-live="polite"
    >
      <div className="bg-slate-900/92 dark:bg-slate-900/95 backdrop-blur-md border border-slate-700/80 dark:border-amber-500/35 rounded-full px-5 py-2.5 shadow-2xl shadow-black/40 flex items-center gap-2.5">
        <LogOut className="w-4 h-4 text-amber-400 shrink-0" />
        <span className="text-xs sm:text-sm font-black text-white dark:text-slate-100 tracking-wide text-center">
          اضغط مرة أخرى للخروج من التطبيق
        </span>
      </div>
    </div>
  );
};
