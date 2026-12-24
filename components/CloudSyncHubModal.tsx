import React, { useState, useEffect } from "react";
import {
  Cloud,
  CheckCircle2,
  X,
  UploadCloud,
  DownloadCloud,
  RefreshCw,
  Settings,
  LogOut,
  Loader2,
  AlertTriangle,
  AtSign,
  Calendar,
  ArrowLeft,
} from "lucide-react";
import { useBackButton } from "../hooks/useBackButton";
import {
  getSessionHealth,
  getUserInfo,
  hasToken,
  CloudSessionHealth,
} from "../services/googleDriveService";
import {
  getBackgroundSyncDiagnostics,
  BackgroundSyncDiagnostics,
  verifyOnlineConnectivity,
} from "../services/backgroundSyncService";
import { playClick, playSuccess, playError } from "../services/audioService";
import {
  hapticImpactMedium,
  hapticNotificationSuccess,
  hapticNotificationError,
} from "../services/hapticsService";
import { formatArabicError } from "../services/errorHelper";

interface CloudSyncHubModalProps {
  isOpen: boolean;
  onClose: () => void;
  isConnected: boolean;
  userInfo: any;
  appName?: string;
  onConnect: () => Promise<"connected" | "interactive" | "offline" | "cancelled" | void>;
  onDisconnect: () => Promise<void>;
  onSyncNow: () => Promise<void>;
  onPullNow: () => Promise<boolean | void>;
  onOpenSettingsCloudTab: () => void;
  onOpenPermissions?: () => void;
  cloudFilesCount?: number;
  lastSyncTime?: string | null;
}

export const CloudSyncHubModal: React.FC<CloudSyncHubModalProps> = ({
  isOpen,
  onClose,
  isConnected,
  userInfo,
  appName = "أندرو",
  onConnect,
  onDisconnect,
  onSyncNow,
  onPullNow,
  onOpenSettingsCloudTab,
  cloudFilesCount = 0,
  lastSyncTime,
}) => {
  useBackButton(onClose, isOpen);

  const [isBusy, setIsBusy] = useState(false);
  const [busyAction, setBusyAction] = useState<string>("");
  const [statusMessage, setStatusMessage] = useState<{
    text: string;
    type: "success" | "error";
  } | null>(null);
  const [sessionHealth, setSessionHealth] = useState<CloudSessionHealth | null>(null);
  const [bgDiagnostics, setBgDiagnostics] = useState<BackgroundSyncDiagnostics | null>(null);
  const [verifiedOnline, setVerifiedOnline] = useState<boolean>(() =>
    typeof navigator !== "undefined" ? navigator.onLine !== false : true
  );
  const [transferProgress, setTransferProgress] = useState<{
    active: boolean;
    progress: number;
    message: string;
  } | null>(null);
  const [fetchedUserInfo, setFetchedUserInfo] = useState<any>(null);

  useEffect(() => {
    if (!isOpen) {
      setFetchedUserInfo(null);
      setStatusMessage(null);
      return;
    }

    let isMounted = true;
    const refreshStatus = () => {
      if (!isMounted) return;
      getSessionHealth()
        .then((h) => isMounted && setSessionHealth(h))
        .catch(() => {});
      getBackgroundSyncDiagnostics()
        .then((d) => isMounted && setBgDiagnostics(d))
        .catch(() => {});
      void verifyOnlineConnectivity(2200).then((ok) => {
        if (isMounted) setVerifiedOnline(ok);
      });
    };

    refreshStatus();
    if (isConnected && !userInfo?.email && navigator.onLine && hasToken()) {
      getUserInfo()
        .then((info) => {
          if (isMounted && info?.email) setFetchedUserInfo(info);
        })
        .catch(() => {});
    }

    const timer = setInterval(refreshStatus, 6000);
    const onProgress = (ev: Event) => {
      const detail = (ev as CustomEvent<any>).detail;
      if (!detail) return;
      setTransferProgress({
        active: Boolean(detail.active),
        progress: Number(detail.progress || 0),
        message: String(detail.message || ""),
      });
      if (!detail.active) {
        setTimeout(refreshStatus, 400);
      }
    };
    window.addEventListener("andrew-cloud-transfer-progress", onProgress);

    return () => {
      isMounted = false;
      clearInterval(timer);
      window.removeEventListener("andrew-cloud-transfer-progress", onProgress);
    };
  }, [isOpen, isConnected, userInfo?.email]);

  if (!isOpen) return null;

  const effectiveUserInfo = fetchedUserInfo || userInfo || null;

  const formattedLastSync = (() => {
    const candidate =
      lastSyncTime || (bgDiagnostics?.lastAutoSync ? String(bgDiagnostics.lastAutoSync) : "");
    if (!candidate) return null;
    const raw = String(candidate).trim();
    const ts = /^\d+$/.test(raw) ? Number(raw) : Date.parse(raw);
    if (!Number.isFinite(ts) || ts <= 1000) return null;
    const d = new Date(ts);
    if (isNaN(d.getTime())) return null;
    return `${d.toLocaleDateString("ar-EG")} · ${d.toLocaleTimeString("ar-EG", {
      hour: "2-digit",
      minute: "2-digit",
    })}`;
  })();

  const handleOpenCloudSettings = () => {
    playClick();
    onClose();
    onOpenSettingsCloudTab();
  };

  const handleDirectConnect = async () => {
    if (isBusy) return;
    try {
      setIsBusy(true);
      setStatusMessage(null);
      setBusyAction("جاري الاتصال بحساب Google...");
      playClick();
      hapticImpactMedium();
      const result = await onConnect();
      if (result === "connected" || result === undefined) {
        playSuccess();
        hapticNotificationSuccess();
      } else if (result === "cancelled") {
        setStatusMessage({
          text: "تم إلغاء نافذة تسجيل الدخول. يمكنك المحاولة مجدداً أو فتح تبويبة السحابة للربط اليدوي.",
          type: "error",
        });
      } else if (result === "offline") {
        playError();
        hapticNotificationError();
      }
    } catch (e: any) {
      playError();
      hapticNotificationError();
      setStatusMessage({
        text: formatArabicError(e, "تعذر الاتصال بحساب Google Drive. حاول مجدداً."),
        type: "error",
      });
    } finally {
      setIsBusy(false);
      setBusyAction("");
    }
  };

  const handleDirectSync = async () => {
    if (isBusy) return;
    try {
      setIsBusy(true);
      setStatusMessage(null);
      setBusyAction("جاري رفع ومزامنة البيانات مع Google Drive...");
      playClick();
      hapticImpactMedium();
      await onSyncNow();
      playSuccess();
      hapticNotificationSuccess();
      const [freshDiag, freshHealth] = await Promise.all([
        getBackgroundSyncDiagnostics().catch(() => null),
        getSessionHealth().catch(() => null),
      ]);
      if (freshDiag) setBgDiagnostics(freshDiag);
      if (freshHealth) setSessionHealth(freshHealth);
    } catch (e: any) {
      playError();
      hapticNotificationError();
      setStatusMessage({
        text: formatArabicError(e, "تعذر رفع ومزامنة البيانات مع Google Drive."),
        type: "error",
      });
    } finally {
      setIsBusy(false);
      setBusyAction("");
      setTimeout(() => setTransferProgress(null), 900);
    }
  };

  const handleDirectPull = async () => {
    if (isBusy) return;
    try {
      setIsBusy(true);
      setStatusMessage(null);
      setBusyAction("جاري الاستيراد والتحديث من السحاب...");
      playClick();
      hapticImpactMedium();
      const result = await onPullNow();
      if (result === false) return;
      playSuccess();
      hapticNotificationSuccess();
      const [freshDiag, freshHealth] = await Promise.all([
        getBackgroundSyncDiagnostics().catch(() => null),
        getSessionHealth().catch(() => null),
      ]);
      if (freshDiag) setBgDiagnostics(freshDiag);
      if (freshHealth) setSessionHealth(freshHealth);
    } catch (e: any) {
      playError();
      hapticNotificationError();
      setStatusMessage({
        text: formatArabicError(e, "تعذر استيراد البيانات من Google Drive."),
        type: "error",
      });
    } finally {
      setIsBusy(false);
      setBusyAction("");
      setTimeout(() => setTransferProgress(null), 900);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-black/60 backdrop-blur-sm animate-fade-in"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bg-white dark:bg-slate-900 w-full max-w-lg rounded-2xl sm:rounded-3xl border border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col max-h-[90vh] overflow-hidden text-right select-none">
        {/* Top Bar */}
        <div className="px-4 py-3.5 sm:px-5 sm:py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 bg-white dark:bg-slate-900 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20 flex items-center justify-center shrink-0">
              <Cloud size={20} />
            </div>
            <div className="min-w-0">
              <h3 className="text-base font-black text-slate-900 dark:text-white truncate">
                الربط السحابي
              </h3>
              <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                <span
                  className={
                    sessionHealth?.needsReconnect
                      ? "text-amber-600 dark:text-amber-400 font-bold"
                      : isConnected
                      ? "text-emerald-600 dark:text-emerald-400 font-bold"
                      : "text-slate-500 dark:text-slate-400"
                  }
                >
                  {sessionHealth?.needsReconnect
                    ? "تحتاج إعادة ربط"
                    : isConnected
                    ? "متصل"
                    : "غير مرتبط"}
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  {sessionHealth?.needsReconnect
                    ? "انتهت صلاحية الجلسة"
                    : isConnected
                    ? verifiedOnline
                      ? "متصل بالإنترنت"
                      : "وضع أوفلاين"
                    : "Google Drive و Gmail"}
                </span>
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              playClick();
              onClose();
            }}
            aria-label="إغلاق"
            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer shrink-0"
          >
            <X size={20} />
          </button>
        </div>

        {/* Modal Body */}
        <div className="p-4 sm:p-5 overflow-y-auto space-y-4 custom-scrollbar text-xs bg-slate-50/70 dark:bg-slate-950/60">
          {/* Status Alert */}
          {statusMessage && (
            <div
              className={`p-3 rounded-xl font-bold text-xs flex items-center gap-2 border ${
                statusMessage.type === "error"
                  ? "bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-300"
                  : "bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-300"
              }`}
            >
              {statusMessage.type === "error" ? (
                <AlertTriangle size={16} className="text-rose-600 dark:text-rose-400 shrink-0" />
              ) : (
                <CheckCircle2 size={16} className="text-amber-600 shrink-0" />
              )}
              <span>{statusMessage.text}</span>
            </div>
          )}

          {/* Transfer Progress */}
          {(isBusy || transferProgress?.active) && (
            <div className="p-3.5 bg-slate-900 text-white border border-slate-700 rounded-xl space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <Loader2 size={16} className="animate-spin text-amber-400 shrink-0" />
                  <span className="font-bold text-xs truncate">
                    {transferProgress?.message || busyAction || "جاري المزامنة السحابية..."}
                  </span>
                </div>
                {typeof transferProgress?.progress === "number" && (
                  <span className="font-mono text-xs font-black text-amber-400 tabular-nums shrink-0">
                    {transferProgress.progress}%
                  </span>
                )}
              </div>
              {typeof transferProgress?.progress === "number" && (
                <div className="h-1.5 w-full bg-slate-800 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-amber-500 transition-all duration-300 rounded-full"
                    style={{
                      width: `${Math.max(5, Math.min(100, transferProgress.progress))}%`,
                    }}
                  />
                </div>
              )}
            </div>
          )}

          {/* Deferred Background Sync Notice */}
          {bgDiagnostics?.deferredSyncDue && !isBusy && (
            <div className="p-3 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-amber-900 dark:text-amber-200 text-xs font-bold">
              <div className="flex items-center gap-2">
                <RefreshCw size={15} className="text-amber-500 shrink-0" />
                <span>
                  {bgDiagnostics.deferredReason === "waiting-wifi"
                    ? "توجد مزامنة مجدولة مؤجلة بانتظار شبكة الواي فاي."
                    : verifiedOnline
                    ? "توجد مزامنة مجدولة مؤجلة وجاهزة للرفع الآن."
                    : "توجد مزامنة مجدولة مؤجلة بانتظار توفر الإنترنت."}
                </span>
              </div>
              {verifiedOnline && (
                <button
                  type="button"
                  onClick={handleDirectSync}
                  className="px-3 py-2 bg-amber-500 hover:bg-amber-600 text-white font-bold rounded-xl text-xs flex items-center justify-center gap-1.5 shrink-0 transition active:scale-95 cursor-pointer"
                >
                  <UploadCloud size={14} />
                  <span>مزامنة الآن</span>
                </button>
              )}
            </div>
          )}

          {isConnected ? (
            <div className="space-y-4">
              {/* Connected Account Card */}
              <div className="p-4 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-4">
                <div className="flex items-center gap-3.5">
                  {effectiveUserInfo?.picture ? (
                    <img
                      src={effectiveUserInfo.picture}
                      referrerPolicy="no-referrer"
                      alt="حساب Google"
                      className="w-12 h-12 rounded-xl border border-slate-200 dark:border-slate-700 object-cover shrink-0"
                    />
                  ) : (
                    <div className="w-12 h-12 rounded-xl bg-amber-500 text-white flex items-center justify-center font-black text-lg shrink-0">
                      {effectiveUserInfo?.name?.charAt(0) ||
                        sessionHealth?.email?.charAt(0)?.toUpperCase() ||
                        "G"}
                    </div>
                  )}

                  <div className="flex-1 min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <h4 className="text-sm font-black text-slate-900 dark:text-white truncate">
                        {effectiveUserInfo?.name || "حساب Google المعتمد"}
                      </h4>
                      {sessionHealth?.permanentlyConnected && (
                        <span className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400">
                          · اتصال دائم
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5 text-slate-500 dark:text-slate-400 font-mono text-[11px] truncate">
                      <AtSign size={12} className="text-amber-500 shrink-0" />
                      <span className="truncate">
                        {effectiveUserInfo?.email ||
                          sessionHealth?.email ||
                          (verifiedOnline ? "جاري تحميل البريد..." : "متصل محلياً")}
                      </span>
                    </div>

                    {formattedLastSync && (
                      <div className="text-[11px] text-slate-400 flex items-center gap-1 pt-0.5 tabular-nums">
                        <Calendar size={12} className="shrink-0" />
                        <span>آخر مزامنة: {formattedLastSync}</span>
                      </div>
                    )}
                  </div>
                </div>

                {/* Clean Key Metadata Strip */}
                <div className="grid grid-cols-3 divide-x divide-x-reverse divide-slate-200 dark:divide-slate-800 pt-3 border-t border-slate-100 dark:border-slate-800 text-center">
                  <div className="px-2">
                    <span className="text-[10px] text-slate-400 font-bold block">التخزين</span>
                    <span className="font-black text-slate-800 dark:text-slate-200 text-xs">
                      Google Drive
                    </span>
                  </div>
                  <div className="px-2">
                    <span className="text-[10px] text-slate-400 font-bold block">البريد</span>
                    <span className="font-black text-slate-800 dark:text-slate-200 text-xs">
                      Gmail مفعّل
                    </span>
                  </div>
                  <div className="px-2">
                    <span className="text-[10px] text-slate-400 font-bold block">النسخ السحابية</span>
                    <span className="font-black text-amber-600 dark:text-amber-400 text-xs tabular-nums">
                      {cloudFilesCount} نسخة
                    </span>
                  </div>
                </div>
              </div>

              {/* Primary Sync Actions */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={handleDirectSync}
                  disabled={isBusy}
                  className="min-h-[48px] px-4 py-3 bg-amber-500 hover:bg-amber-600 text-white rounded-xl font-black text-xs flex items-center justify-center gap-2 transition active:scale-[0.98] shadow-sm disabled:opacity-50 cursor-pointer"
                >
                  <UploadCloud size={17} />
                  <span>مزامنة ودفع للسحاب</span>
                </button>

                <button
                  type="button"
                  onClick={handleDirectPull}
                  disabled={isBusy}
                  className="min-h-[48px] px-4 py-3 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-800 dark:text-white border border-slate-200 dark:border-slate-700 rounded-xl font-black text-xs flex items-center justify-center gap-2 transition active:scale-[0.98] disabled:opacity-50 cursor-pointer"
                >
                  <DownloadCloud size={17} className="text-sky-500" />
                  <span>استيراد وتحديث من السحاب</span>
                </button>
              </div>

              {/* Secondary Account Actions */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={handleOpenCloudSettings}
                  className="px-3 py-2 text-slate-700 dark:text-slate-300 hover:text-amber-600 dark:hover:text-amber-400 font-bold flex items-center gap-1.5 transition cursor-pointer"
                >
                  <Settings size={15} className="text-amber-500" />
                  <span>إعدادات السحابة والصلاحيات</span>
                </button>

                <button
                  type="button"
                  onClick={async () => {
                    playClick();
                    hapticImpactMedium();
                    await onDisconnect();
                  }}
                  className="px-3 py-2 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 rounded-xl font-bold flex items-center gap-1.5 transition cursor-pointer"
                >
                  <LogOut size={15} />
                  <span>فصل / تبديل الحساب</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              {/* Simple Connect Card */}
              <div className="p-5 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 text-center space-y-4">
                <div className="w-12 h-12 rounded-2xl bg-amber-500 text-white flex items-center justify-center mx-auto shadow-sm">
                  <Cloud size={24} />
                </div>

                <div className="space-y-1.5">
                  <h4 className="text-base font-black text-slate-900 dark:text-white">
                    ربط {appName} بسحابة Google Drive
                  </h4>
                  <p className="text-xs text-slate-500 dark:text-slate-400 max-w-sm mx-auto leading-relaxed">
                    احفظ الطلبات والمقاسات والمخزون والفواتير في حسابك السحابي لاسترجاعها ومزامنتها من أي جهاز.
                  </p>
                </div>

                <button
                  type="button"
                  onClick={handleDirectConnect}
                  disabled={isBusy}
                  className="w-full sm:w-auto min-h-[48px] px-7 py-3 bg-white hover:bg-slate-50 text-slate-800 dark:bg-slate-800 dark:text-white dark:hover:bg-slate-700 rounded-xl font-black text-sm border border-slate-300 dark:border-slate-700 shadow-sm transition active:scale-[0.98] flex items-center justify-center gap-3 mx-auto disabled:opacity-50 cursor-pointer"
                >
                  <svg className="w-5 h-5 shrink-0" viewBox="0 0 48 48" aria-hidden="true">
                    <path
                      fill="#EA4335"
                      d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                    />
                    <path
                      fill="#4285F4"
                      d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                    />
                    <path
                      fill="#FBBC05"
                      d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                    />
                    <path
                      fill="#34A853"
                      d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                    />
                    <path fill="none" d="M0 0h48v48H0z" />
                  </svg>
                  <span>تسجيل الدخول وربط الحساب عبر Google</span>
                </button>
              </div>

              {/* Clean link to Cloud Tab in Settings for all advanced setup */}
              <button
                type="button"
                onClick={handleOpenCloudSettings}
                className="w-full p-3.5 bg-white dark:bg-slate-900 hover:border-amber-400 border border-slate-200 dark:border-slate-800 rounded-xl flex items-center justify-between gap-2 text-xs font-bold text-slate-700 dark:text-slate-200 transition cursor-pointer"
              >
                <span className="flex items-center gap-2">
                  <Settings size={15} className="text-amber-500 shrink-0" />
                  <span>إعدادات المنصات والربط اليدوي وفحص الصلاحيات في تبويبة السحابة</span>
                </span>
                <ArrowLeft size={15} className="text-slate-400 shrink-0" />
              </button>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-4 py-3 sm:px-5 bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs shrink-0">
          <button
            type="button"
            onClick={handleOpenCloudSettings}
            className="text-amber-600 dark:text-amber-400 hover:underline font-bold flex items-center gap-1.5 cursor-pointer"
          >
            <Settings size={14} />
            <span>تبويبة السحابة الكاملة</span>
          </button>

          <button
            type="button"
            onClick={() => {
              playClick();
              onClose();
            }}
            className="px-4 py-2 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-xl font-bold transition cursor-pointer"
          >
            إغلاق
          </button>
        </div>
      </div>
    </div>
  );
};
