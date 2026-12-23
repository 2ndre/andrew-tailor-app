import React, { useEffect, useRef, useState, useCallback } from "react";
import { createPortal } from "react-dom";
import {
  Shield,
  CheckCircle2,
  XCircle,
  Clock,
  Sparkles,
  RefreshCw,
  ArrowLeft,
  SkipForward,
  X,
  Bell,
  Camera,
  Mic,
  Image as ImageIcon,
  HardDrive,
  Bluetooth,
  Usb,
  BatteryCharging,
  Clipboard,
  Sun,
  Globe,
  Smartphone,
  Apple,
  Laptop,
  Printer,
  ScanBarcode,
} from "lucide-react";
import {
  PermissionItem,
  PermissionType,
  SEQUENTIAL_PERMISSIONS_COMPLETED_KEY,
  checkPermission,
  getPlatformInfo,
  getSequentialInstallPermissionQueue,
  requestPermission,
  requestSequentialPermissionsFlow,
} from "../services/permissionService";
import { useBackButton } from "../hooks/useBackButton";
import { playClick, playSuccess, playError } from "../services/audioService";
import {
  hapticImpactMedium,
  hapticNotificationSuccess,
} from "../services/hapticsService";

interface SequentialPermissionsModalProps {
  isOpen: boolean;
  onClose: () => void;
  autoStart?: boolean;
  title?: string;
}

type StepState = "pending" | "active" | "granted" | "skipped";

export const SequentialPermissionsModal: React.FC<
  SequentialPermissionsModalProps
> = ({ isOpen, onClose, autoStart = false, title }) => {
  const [queue, setQueue] = useState<PermissionItem[]>([]);
  const [stepStates, setStepStates] = useState<Record<string, StepState>>({});
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const [pausedIndex, setPausedIndex] = useState<number | null>(null);
  const [isLoadingQueue, setIsLoadingQueue] = useState(true);
  const [isRunning, setIsRunning] = useState(false);
  const [isFinished, setIsFinished] = useState(false);

  const [showStallFallback, setShowStallFallback] = useState(false);

  const abortRef = useRef<AbortController | null>(null);
  const autoStartedRef = useRef(false);
  const autoStartRef = useRef(autoStart);
  autoStartRef.current = autoStart;

  const platformInfo = getPlatformInfo();

  const handleCloseClean = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    try {
      localStorage.setItem(SEQUENTIAL_PERMISSIONS_COMPLETED_KEY, "true");
    } catch {}
    onClose();
  }, [onClose]);

  useBackButton(handleCloseClean, isOpen, 55);

  // If a browser/OS permission dialog stalls for >4s without resolving, reveal a direct-tap recovery option
  useEffect(() => {
    if (!isRunning || activeIndex === null) {
      setShowStallFallback(false);
      return;
    }
    setShowStallFallback(false);
    const timer = setTimeout(() => {
      setShowStallFallback(true);
    }, 3500);
    return () => clearTimeout(timer);
  }, [isRunning, activeIndex]);

  const runSequenceFrom = useCallback(
    async (items: PermissionItem[], startIndex: number) => {
      if (items.length === 0) {
        setIsRunning(false);
        setActiveIndex(null);
        setIsFinished(true);
        return;
      }
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      setIsRunning(true);
      setPausedIndex(null);
      setIsFinished(false);
      setShowStallFallback(false);

      let res: {
        total: number;
        completedCount: number;
        grantedCount: number;
        pausedAtIndex: number | null;
      } | null = null;

      try {
        res = await requestSequentialPermissionsFlow({
          items,
          startIndex,
          signal: controller.signal,
          onStepStart: ({ index, item }) => {
            if (abortRef.current !== controller) return;
            setActiveIndex(index);
            setStepStates((prev) => ({ ...prev, [item.id]: "active" }));
          },
          onStepResult: ({ item, granted }) => {
            if (abortRef.current !== controller) return;
            setStepStates((prev) => ({
              ...prev,
              [item.id]: granted ? "granted" : "skipped",
            }));
            if (granted) {
              hapticImpactMedium();
            }
          },
        });
      } catch (err) {
        console.warn("Sequential permissions flow error:", err);
        if (abortRef.current === controller) {
          setIsRunning(false);
          setActiveIndex(null);
          setPausedIndex(startIndex);
        }
        return;
      }

      if (abortRef.current !== controller) return;

      setIsRunning(false);
      setActiveIndex(null);
      setShowStallFallback(false);

      if (controller.signal.aborted) {
        return;
      }

      if (res && res.pausedAtIndex !== null && res.pausedAtIndex < items.length) {
        setPausedIndex(res.pausedAtIndex);
        const pausedItem = items[res.pausedAtIndex];
        setStepStates((prev) => ({ ...prev, [pausedItem.id]: "pending" }));
      } else {
        setIsFinished(true);
        try {
          localStorage.setItem(SEQUENTIAL_PERMISSIONS_COMPLETED_KEY, "true");
        } catch {}
        playSuccess();
        hapticNotificationSuccess();
      }
    },
    [],
  );

  useEffect(() => {
    if (!isOpen) {
      abortRef.current?.abort();
      abortRef.current = null;
      autoStartedRef.current = false;
      setIsRunning(false);
      setActiveIndex(null);
      setPausedIndex(null);
      setIsFinished(false);
      setShowStallFallback(false);
      return;
    }

    let cancelled = false;
    setIsLoadingQueue(true);

    (async () => {
      const items = await getSequentialInstallPermissionQueue({
        includeAlreadyGranted: false,
        includeHardwarePickers: false,
      });
      if (cancelled) return;

      setQueue(items);
      const initialStates: Record<string, StepState> = {};
      for (const item of items) {
        initialStates[item.id] = "pending";
      }
      setStepStates(initialStates);
      setIsLoadingQueue(false);

      if (items.length === 0) {
        setIsFinished(true);
        try {
          localStorage.setItem(SEQUENTIAL_PERMISSIONS_COMPLETED_KEY, "true");
        } catch {}
        return;
      }

      if (autoStartRef.current && !autoStartedRef.current) {
        autoStartedRef.current = true;
        void runSequenceFrom(items, 0);
      }
    })();

    return () => {
      cancelled = true;
      abortRef.current?.abort();
      abortRef.current = null;
    };
  }, [isOpen, runSequenceFrom]);

  const handleResumeStep = async (index: number) => {
    if (!queue[index]) return;
    playClick();
    abortRef.current?.abort();
    const stepController = new AbortController();
    abortRef.current = stepController;

    const item = queue[index];
    setPausedIndex(null);
    setActiveIndex(index);
    setIsRunning(true);
    setShowStallFallback(false);
    setStepStates((prev) => ({ ...prev, [item.id]: "active" }));

    let granted = false;
    try {
      granted = await requestPermission(item.id);
    } catch {
      granted = false;
    }

    if (abortRef.current !== stepController || stepController.signal.aborted) {
      return;
    }

    const refreshed = await checkPermission(item.id).catch(
      () => (granted ? "granted" : "prompt"),
    );

    if (abortRef.current !== stepController || stepController.signal.aborted) {
      return;
    }

    const ok = granted || refreshed === "granted";
    setStepStates((prev) => ({
      ...prev,
      [item.id]: ok ? "granted" : "skipped",
    }));
    if (ok) {
      playSuccess();
    } else {
      playError();
    }

    if (index + 1 < queue.length) {
      await new Promise((r) => setTimeout(r, 380));
      if (abortRef.current !== stepController || stepController.signal.aborted) {
        return;
      }
      await runSequenceFrom(queue, index + 1);
    } else {
      setIsRunning(false);
      setActiveIndex(null);
      setShowStallFallback(false);
      setIsFinished(true);
      try {
        localStorage.setItem(SEQUENTIAL_PERMISSIONS_COMPLETED_KEY, "true");
      } catch {}
    }
  };

  const handleSkipStep = async (index: number) => {
    if (!queue[index]) return;
    playClick();
    abortRef.current?.abort();
    abortRef.current = null;
    const item = queue[index];
    setPausedIndex(null);
    setIsRunning(false);
    setActiveIndex(null);
    setShowStallFallback(false);
    setStepStates((prev) => ({ ...prev, [item.id]: "skipped" }));
    if (index + 1 < queue.length) {
      await runSequenceFrom(queue, index + 1);
    } else {
      setIsFinished(true);
      try {
        localStorage.setItem(SEQUENTIAL_PERMISSIONS_COMPLETED_KEY, "true");
      } catch {}
    }
  };

  const getItemIcon = (iconName: string) => {
    switch (iconName) {
      case "Bell":
        return <Bell className="w-4 h-4 text-sky-500" />;
      case "Camera":
        return <Camera className="w-4 h-4 text-amber-500" />;
      case "Mic":
        return <Mic className="w-4 h-4 text-rose-500" />;
      case "Image":
        return <ImageIcon className="w-4 h-4 text-purple-500" />;
      case "HardDrive":
        return <HardDrive className="w-4 h-4 text-emerald-500" />;
      case "Bluetooth":
        return <Bluetooth className="w-4 h-4 text-blue-500" />;
      case "Usb":
        return <Usb className="w-4 h-4 text-cyan-500" />;
      case "BatteryCharging":
        return <BatteryCharging className="w-4 h-4 text-emerald-500" />;
      case "Clock":
        return <Clock className="w-4 h-4 text-sky-500" />;
      case "Clipboard":
        return <Clipboard className="w-4 h-4 text-indigo-500" />;
      case "Sun":
        return <Sun className="w-4 h-4 text-amber-500" />;
      case "Printer":
        return <Printer className="w-4 h-4 text-emerald-500" />;
      case "ScanBarcode":
        return <ScanBarcode className="w-4 h-4 text-amber-500" />;
      case "Globe":
      case "RefreshCw":
        return <Globe className="w-4 h-4 text-sky-500" />;
      default:
        return <Shield className="w-4 h-4 text-amber-500" />;
    }
  };

  const getPlatformBadgeIcon = () => {
    switch (platformInfo.currentPlatformId) {
      case "android":
        return <Smartphone className="w-4 h-4 text-emerald-400" />;
      case "ios":
        return <Apple className="w-4 h-4 text-slate-200" />;
      case "windows":
        return <Laptop className="w-4 h-4 text-indigo-400" />;
      default:
        return <Globe className="w-4 h-4 text-sky-400" />;
    }
  };

  if (!isOpen) return null;

  const total = queue.length;
  const completedCount = queue.filter(
    (q) => stepStates[q.id] === "granted" || stepStates[q.id] === "skipped",
  ).length;
  const grantedCount = queue.filter(
    (q) => stepStates[q.id] === "granted",
  ).length;
  const progressPct =
    total > 0 ? Math.round((completedCount / total) * 100) : 100;

  const pausedItem: PermissionItem | null =
    pausedIndex !== null ? queue[pausedIndex] || null : null;

  return createPortal(
    <div
      className="fixed inset-0 z-[140] bg-slate-950/85 backdrop-blur-md flex items-center justify-center p-3 sm:p-5 animate-fade-in"
      dir="rtl"
    >
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl w-full max-w-xl max-h-[90vh] flex flex-col shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="bg-gradient-to-l from-slate-900 via-slate-800 to-slate-900 p-5 text-white flex items-center justify-between border-b border-amber-500/20 shrink-0">
          <div className="flex items-center gap-3">
            <div className="p-2.5 bg-amber-500/20 text-amber-400 rounded-2xl border border-amber-500/30">
              <Shield className="w-6 h-6" />
            </div>
            <div>
              <h3 className="font-black text-base sm:text-lg text-white">
                {title || "تفعيل صلاحيات التطبيق (واحدة تلو الأخرى)"}
              </h3>
              <p className="text-xs text-slate-300 mt-0.5 flex items-center gap-1.5">
                {getPlatformBadgeIcon()}
                <span>{platformInfo.name}</span>
              </p>
            </div>
          </div>
          <button
            onClick={handleCloseClean}
            className="p-2 text-slate-400 hover:text-white hover:bg-slate-800 rounded-xl transition"
            aria-label="إغلاق"
          >
            <X size={20} />
          </button>
        </div>

        {/* Progress Bar */}
        {!isLoadingQueue && total > 0 && (
          <div className="px-5 py-3 bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 shrink-0">
            <div className="flex items-center justify-between text-xs font-bold mb-1.5">
              <span className="text-slate-700 dark:text-slate-200">
                {isRunning && activeIndex !== null
                  ? `جاري طلب الصلاحية ${activeIndex + 1} من ${total}...`
                  : isFinished
                    ? `اكتمل الفحص: تم تفعيل ${grantedCount} من ${total}`
                    : `الخطوات المتبقية: ${total - completedCount} من ${total}`}
              </span>
              <span className="text-amber-600 dark:text-amber-400">
                {progressPct}%
              </span>
            </div>
            <div className="w-full h-2 rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-amber-500 to-emerald-500 transition-all duration-300"
                style={{ width: `${progressPct}%` }}
              />
            </div>
          </div>
        )}

        {/* Paused Gesture Card (iOS / Web when browser needs a direct tap) */}
        {pausedItem && pausedIndex !== null && (
          <div className="mx-4 mt-4 p-4 rounded-2xl bg-amber-50 dark:bg-amber-950/30 border-2 border-amber-400 dark:border-amber-600 shrink-0 animate-fade-in">
            <div className="flex items-start gap-3">
              <div className="p-2 rounded-xl bg-white dark:bg-slate-800 shadow-sm shrink-0">
                {getItemIcon(pausedItem.iconName)}
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-[11px] font-bold text-amber-700 dark:text-amber-400">
                  الصلاحية {pausedIndex + 1} من {total} — تتطلب موافقة مباشرة
                </p>
                <h4 className="font-black text-sm text-slate-900 dark:text-white mt-0.5">
                  {pausedItem.title}
                </h4>
                <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">
                  {pausedItem.description}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 mt-3">
              <button
                onClick={() => void handleResumeStep(pausedIndex)}
                className="flex-1 min-w-[170px] py-2.5 px-4 bg-amber-500 hover:bg-amber-600 text-slate-950 font-black rounded-xl text-xs transition flex items-center justify-center gap-1.5 shadow-sm"
              >
                <Sparkles size={14} />
                <span>الموافقة والمتابعة للتالية</span>
                <ArrowLeft size={14} />
              </button>
              <button
                onClick={() => void handleSkipStep(pausedIndex)}
                className="py-2.5 px-3.5 bg-slate-200 dark:bg-slate-700 hover:bg-slate-300 dark:hover:bg-slate-600 text-slate-700 dark:text-slate-200 font-bold rounded-xl text-xs transition flex items-center gap-1"
              >
                <SkipForward size={13} />
                <span>تخطي</span>
              </button>
            </div>
          </div>
        )}

        {/* Queue List */}
        <div className="p-4 sm:p-5 overflow-y-auto space-y-2.5 flex-1">
          {isLoadingQueue ? (
            <div className="py-10 flex flex-col items-center justify-center text-slate-500 dark:text-slate-400 gap-3">
              <RefreshCw className="w-7 h-7 animate-spin text-amber-500" />
              <p className="text-xs font-bold">
                جاري فحص الصلاحيات المطلوبة لجهازك...
              </p>
            </div>
          ) : total === 0 ? (
            <div className="py-10 flex flex-col items-center justify-center text-center gap-3">
              <CheckCircle2 className="w-12 h-12 text-emerald-500" />
              <h4 className="font-black text-base text-slate-800 dark:text-white">
                جميع صلاحيات جهازك مفعلة بالفعل!
              </h4>
              <p className="text-xs text-slate-500 dark:text-slate-400 max-w-sm">
                التطبيق جاهز للعمل بكامل طاقته على {platformInfo.name}.
              </p>
            </div>
          ) : (
            queue.map((item, idx) => {
              const state = stepStates[item.id] || "pending";
              const isCurrent = state === "active" || pausedIndex === idx;
              return (
                <div
                  key={item.id}
                  className={`rounded-2xl p-3.5 border transition flex items-center justify-between gap-3 ${
                    isCurrent
                      ? "bg-amber-50/80 dark:bg-amber-950/20 border-amber-400 dark:border-amber-500/60 shadow-sm"
                      : state === "granted"
                        ? "bg-emerald-50/50 dark:bg-emerald-950/15 border-emerald-200 dark:border-emerald-800/40"
                        : "bg-slate-50 dark:bg-slate-800/50 border-slate-200 dark:border-slate-700/70"
                  }`}
                >
                  <div className="flex items-start gap-3 min-w-0 flex-1">
                    <div className="w-6 h-6 rounded-full bg-slate-200 dark:bg-slate-700 text-[11px] font-black flex items-center justify-center text-slate-700 dark:text-slate-200 shrink-0 mt-0.5">
                      {idx + 1}
                    </div>
                    <div className="p-2 rounded-xl bg-white dark:bg-slate-800 border border-slate-100 dark:border-slate-700 shrink-0">
                      {getItemIcon(item.iconName)}
                    </div>
                    <div className="min-w-0 flex-1">
                      <h5 className="font-bold text-xs sm:text-sm text-slate-800 dark:text-white truncate">
                        {item.title}
                      </h5>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-2 mt-0.5">
                        {item.description}
                      </p>
                    </div>
                  </div>

                  <div className="shrink-0">
                    {state === "active" ? (
                      showStallFallback ? (
                        <button
                          onClick={() => void handleSkipStep(idx)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 text-amber-700 dark:text-amber-300 text-[11px] font-bold transition"
                        >
                          <SkipForward size={12} />
                          <span>تخطي</span>
                        </button>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-amber-500/15 text-amber-700 dark:text-amber-300 text-[11px] font-bold">
                          <RefreshCw size={12} className="animate-spin" />
                          <span>جاري الطلب...</span>
                        </span>
                      )
                    ) : state === "granted" ? (
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 text-[11px] font-bold">
                        <CheckCircle2 size={13} />
                        <span>مفعلة</span>
                      </span>
                    ) : state === "skipped" ? (
                      <button
                        onClick={() => void handleResumeStep(idx)}
                        disabled={isRunning}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-slate-200 dark:bg-slate-700 hover:bg-amber-500/20 text-slate-600 dark:text-slate-300 text-[11px] font-bold transition disabled:opacity-50"
                        title="إعادة طلب هذه الصلاحية"
                      >
                        <XCircle size={13} className="text-rose-500" />
                        <span>إعادة الطلب</span>
                      </button>
                    ) : (
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-slate-200/70 dark:bg-slate-700/70 text-slate-500 dark:text-slate-300 text-[11px] font-bold">
                        <Clock size={12} />
                        <span>بالانتظار</span>
                      </span>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Footer */}
        <div className="p-4 bg-slate-50 dark:bg-slate-800/70 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2.5 shrink-0">
          {!isRunning && !isFinished && total > 0 && pausedIndex === null && (
            <button
              onClick={() => {
                playClick();
                void runSequenceFrom(queue, 0);
              }}
              className="flex-1 min-w-[210px] py-3 px-4 bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-600 hover:to-amber-700 text-slate-950 font-black rounded-2xl shadow-lg shadow-amber-500/20 transition flex items-center justify-center gap-2 text-sm"
            >
              <Sparkles size={16} />
              <span>بدء الموافقة على الصلاحيات واحد تلو الآخر</span>
            </button>
          )}
          {isRunning && showStallFallback && activeIndex !== null ? (
            (() => {
              const targetIdx = (() => {
                const nextIdx = queue.findIndex(
                  (q, idx) =>
                    idx >= activeIndex &&
                    stepStates[q.id] !== "granted" &&
                    stepStates[q.id] !== "skipped",
                );
                return nextIdx !== -1 ? nextIdx : activeIndex;
              })();
              return (
                <div className="flex-1 min-w-[210px] flex flex-wrap items-center gap-2">
                  <button
                    onClick={() => void handleResumeStep(targetIdx)}
                    className="flex-1 min-w-[150px] py-3 px-4 bg-amber-500 hover:bg-amber-600 text-slate-950 font-black rounded-2xl text-xs sm:text-sm transition flex items-center justify-center gap-1.5 shadow-sm"
                  >
                    <Sparkles size={15} />
                    <span>الموافقة والمتابعة للتالية</span>
                  </button>
                  <button
                    onClick={() => void handleSkipStep(targetIdx)}
                    className="py-3 px-3.5 bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/30 text-amber-700 dark:text-amber-300 font-bold rounded-2xl text-xs transition flex items-center gap-1"
                  >
                    <SkipForward size={13} />
                    <span>تخطي</span>
                  </button>
                </div>
              );
            })()
          ) : isRunning ? (
            <div className="flex-1 min-w-[210px] py-3 px-4 bg-amber-500/15 border border-amber-500/30 text-amber-700 dark:text-amber-300 font-bold rounded-2xl flex items-center justify-center gap-2 text-xs sm:text-sm">
              <RefreshCw size={15} className="animate-spin" />
              <span>يُرجى الموافقة في النوافذ المنبثقة تباعاً...</span>
            </div>
          ) : null}
          <button
            onClick={handleCloseClean}
            className={`py-3 px-5 font-bold rounded-2xl transition text-sm ${
              isFinished || total === 0
                ? "flex-1 bg-emerald-600 hover:bg-emerald-700 text-white shadow-md"
                : "bg-slate-200 dark:bg-slate-700 hover:bg-slate-300 dark:hover:bg-slate-600 text-slate-700 dark:text-slate-200"
            }`}
          >
            {isFinished || total === 0 ? "تم وحفظ والمتابعة للتطبيق" : "لاحقاً"}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
};

export default SequentialPermissionsModal;
