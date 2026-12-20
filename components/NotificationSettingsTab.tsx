import React, { useState } from "react";
import { Capacitor } from "@capacitor/core";
import {
  AlertTriangle,
  Bell,
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  History,
  Moon,
  PackageMinus,
  RefreshCw,
  Send,
  Shield,
  ShieldCheck,
} from "lucide-react";
import { AppSettings } from "../types";
import { syncAllScheduledNotifications } from "../services/notificationSchedulerService";
import { playClick, playSuccess } from "../services/audioService";
import { hapticImpactLight } from "../services/hapticsService";

interface AlertPermEntry {
  id: string;
  label: string;
  status: string;
}

interface NotificationSettingsTabProps {
  formData: AppSettings;
  setFormData: React.Dispatch<React.SetStateAction<AppSettings>>;
  onLiveSettingsChange?: (settings: Partial<AppSettings>) => void;
  permissionStatus: NotificationPermission | string;
  onRequestWebPermission: () => Promise<void>;
  activeInternalAlertsStats: { unread: number; total: number };
  handleManualAlertScan: () => void;
  isScanningAlerts: boolean;
  scanAlertsMsg: { success: boolean; text: string } | null;
  setScanAlertsMsg: (v: { success: boolean; text: string } | null) => void;
  handleUpdateRepeatInterval: (hours: number, immediate?: boolean) => void;
  isSyncingRepeat: boolean;
  scheduledRepeatCount: number | null;
  setScheduledRepeatCount: React.Dispatch<React.SetStateAction<number | null>>;
  bgNotifPermReady: boolean | null;
  alertPermEntries: AlertPermEntry[];
  requestingAlertPerm: string | null;
  setRequestingAlertPerm: React.Dispatch<React.SetStateAction<string | null>>;
  requestPermission: (id: any) => Promise<any>;
  refreshAlertPermissions: () => Promise<void>;
  platformInfo: {
    name: string;
    isNative: boolean;
    isAndroid: boolean;
    isIos: boolean;
    isElectron: boolean;
  };
  handleTestInternalAlertNotification: () => void;
  isTestingInternalAlert: boolean;
  handleTestAlertNotification: () => void;
  isTestingAlert: boolean;
  alertTestMsg: { success: boolean; text: string } | null;
  setAlertTestMsg: (v: { success: boolean; text: string } | null) => void;
  onOpenPermissions?: () => void;
}

const SwitchToggle: React.FC<{
  checked: boolean;
  onChange: () => void;
  disabled?: boolean;
  label: string;
}> = ({ checked, onChange, disabled, label }) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    aria-label={label}
    disabled={disabled}
    onClick={onChange}
    className={`relative inline-flex h-7 w-12 shrink-0 cursor-pointer items-center rounded-full transition-colors duration-200 focus:outline-none disabled:opacity-40 disabled:cursor-not-allowed ${
      checked ? "bg-amber-500" : "bg-slate-300 dark:bg-slate-600"
    }`}
  >
    <span
      className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform duration-200 ${
        checked ? "-translate-x-6" : "-translate-x-1"
      }`}
    />
  </button>
);

const LockScreenMockup: React.FC<{ active: boolean }> = ({ active }) => (
  <svg viewBox="0 0 64 112" className="w-16 h-28 mx-auto drop-shadow-sm" aria-hidden="true">
    <rect
      x="6"
      y="4"
      width="52"
      height="104"
      rx="10"
      fill={active ? "#F59E0B" : "#64748B"}
      fillOpacity={active ? "0.88" : "0.35"}
      stroke={active ? "#FCD34D" : "#475569"}
      strokeWidth="2.5"
    />
    <rect x="24" y="8" width="16" height="3" rx="1.5" fill="#0F172A" fillOpacity="0.45" />
    <text
      x="32"
      y="28"
      textAnchor="middle"
      fill="#0F172A"
      fillOpacity={active ? "0.85" : "0.4"}
      fontSize="11"
      fontWeight="700"
      fontFamily="sans-serif"
    >
      19:30
    </text>
    <rect x="12" y="38" width="40" height="10" rx="3" fill="#0F172A" fillOpacity={active ? "0.48" : "0.22"} />
    <rect x="12" y="52" width="40" height="10" rx="3" fill="#0F172A" fillOpacity={active ? "0.48" : "0.22"} />
    <rect x="12" y="66" width="40" height="10" rx="3" fill="#0F172A" fillOpacity={active ? "0.32" : "0.14"} />
  </svg>
);

const BannerMockup: React.FC<{ active: boolean }> = ({ active }) => (
  <svg viewBox="0 0 64 112" className="w-16 h-28 mx-auto drop-shadow-sm" aria-hidden="true">
    <rect
      x="6"
      y="4"
      width="52"
      height="104"
      rx="10"
      fill={active ? "#F59E0B" : "#64748B"}
      fillOpacity={active ? "0.88" : "0.35"}
      stroke={active ? "#FCD34D" : "#475569"}
      strokeWidth="2.5"
    />
    <rect x="24" y="8" width="16" height="3" rx="1.5" fill="#0F172A" fillOpacity="0.45" />
    <rect
      x="10"
      y="16"
      width="44"
      height="14"
      rx="4"
      fill={active ? "#FEF3C7" : "#94A3B8"}
      fillOpacity={active ? "0.96" : "0.5"}
    />
    <rect x="15" y="21" width="24" height="4" rx="2" fill="#0F172A" fillOpacity="0.45" />
    <circle cx="17" cy="94" r="3.5" fill="#FEF3C7" fillOpacity="0.78" />
    <circle cx="27" cy="94" r="3.5" fill="#FEF3C7" fillOpacity="0.78" />
    <circle cx="37" cy="94" r="3.5" fill="#FEF3C7" fillOpacity="0.78" />
    <circle cx="47" cy="94" r="3.5" fill="#FEF3C7" fillOpacity="0.78" />
  </svg>
);

const BadgesMockup: React.FC<{ active: boolean }> = ({ active }) => (
  <svg viewBox="0 0 64 112" className="w-16 h-28 mx-auto drop-shadow-sm" aria-hidden="true">
    <rect
      x="6"
      y="4"
      width="52"
      height="104"
      rx="10"
      fill={active ? "#F59E0B" : "#64748B"}
      fillOpacity={active ? "0.88" : "0.35"}
      stroke={active ? "#FCD34D" : "#475569"}
      strokeWidth="2.5"
    />
    <rect x="24" y="8" width="16" height="3" rx="1.5" fill="#0F172A" fillOpacity="0.45" />
    <circle cx="17" cy="94" r="4" fill="#FEF3C7" fillOpacity="0.82" />
    <circle cx="27" cy="94" r="4" fill="#FEF3C7" fillOpacity="0.82" />
    <circle cx="37" cy="94" r="4" fill="#FEF3C7" fillOpacity="0.82" />
    <circle cx="47" cy="94" r="4" fill="#FEF3C7" fillOpacity="0.82" />
    {active && (
      <>
        <circle cx="20.5" cy="90.5" r="2.2" fill="#EF4444" />
        <circle cx="40.5" cy="90.5" r="2.2" fill="#0F172A" />
      </>
    )}
  </svg>
);

const formatHourLabel = (h: number, m = 0) => {
  let period = "صباحاً";
  let displayHour = h;
  if (h === 0) {
    displayHour = 12;
    period = "منتصف الليل";
  } else if (h === 12) {
    period = "ظهراً";
  } else if (h > 12) {
    displayHour = h - 12;
    period = "مساءً";
  }
  return `${displayHour}:${String(m).padStart(2, "0")} ${period}`;
};

const NotificationSettingsTab: React.FC<NotificationSettingsTabProps> = ({
  formData,
  setFormData,
  onLiveSettingsChange,
  permissionStatus,
  onRequestWebPermission,
  activeInternalAlertsStats,
  handleManualAlertScan,
  isScanningAlerts,
  scanAlertsMsg,
  setScanAlertsMsg,
  handleUpdateRepeatInterval,
  isSyncingRepeat,
  scheduledRepeatCount,
  setScheduledRepeatCount,
  bgNotifPermReady,
  alertPermEntries,
  requestingAlertPerm,
  setRequestingAlertPerm,
  requestPermission,
  refreshAlertPermissions,
  platformInfo,
  handleTestInternalAlertNotification,
  isTestingInternalAlert,
  handleTestAlertNotification,
  isTestingAlert,
  alertTestMsg,
  setAlertTestMsg,
  onOpenPermissions,
}) => {
  const [scheduleExpanded, setScheduleExpanded] = useState(true);

  const masterEnabled = formData.enableNotifications !== false;
  const silentMode = Boolean(formData.notificationSilentMode);
  const showLockScreen = formData.notificationShowLockScreen !== false;
  const showBanner = formData.notificationShowBanner !== false;
  const showBadges = formData.notificationShowBadges !== false;
  const hideLockDetails = Boolean(formData.notificationHideLockDetails);
  const bubblesEnabled = Boolean(formData.notificationBubbles);
  const ringEnabled =
    formData.notificationRingSound !== false && formData.enableNotificationSounds !== false;
  const vibrateEnabled = formData.notificationVibrate !== false;
  const allowDnd = Boolean(formData.notificationAllowDnd);
  const quietHoursEnabled = Boolean(formData.notificationQuietHoursEnabled);
  const quietStart = formData.notificationQuietStartHour ?? 23;
  const quietEnd = formData.notificationQuietEndHour ?? 7;

  const commitPatch = (patch: Partial<AppSettings>, resync = false) => {
    setFormData((prev) => ({ ...prev, ...patch }));
    onLiveSettingsChange?.(patch);
    if (resync) {
      void syncAllScheduledNotifications()
        .then((res) => setScheduledRepeatCount(res.scheduledCount))
        .catch(() => {});
    }
  };

  const currentLeadDays = Math.max(1, Math.min(14, formData.orderLeadDays || 1));
  const leadPercent = ((currentLeadDays - 1) / 13) * 100;
  const currentHour = Math.max(0, Math.min(23, formData.notificationHour ?? 9));
  const currentMinute = formData.notificationMinute ?? 0;
  const hourPercent = (currentHour / 23) * 100;
  const currentRepeatHours = Math.max(
    1,
    Math.min(48, formData.repeatIntervalHours || formData.reminderInterval || 4)
  );
  const repeatPercent = ((currentRepeatHours - 1) / 47) * 100;
  const repeatText =
    currentRepeatHours === 1
      ? "كل ساعة (تنبيه مستمر)"
      : currentRepeatHours === 2
        ? "كل ساعتين"
        : currentRepeatHours === 24
          ? "مرة يومياً (كل 24 ساعة)"
          : currentRepeatHours === 48
            ? "كل يومين (48 ساعة)"
            : `كل ${currentRepeatHours} ساعات`;

  return (
    <div className="space-y-4">
      {/* Web / PWA Notification Permission Card */}
      {Capacitor.getPlatform() === "web" &&
        typeof window !== "undefined" &&
        "Notification" in window &&
        permissionStatus !== "granted" && (
          <div className="bg-white dark:bg-slate-800/90 p-4 rounded-3xl border border-amber-300/60 dark:border-amber-500/30 shadow-sm flex flex-col sm:flex-row items-center justify-between gap-3">
            <div className="text-right">
              <div className="flex items-center gap-2 mb-0.5">
                <span
                  className={`w-2.5 h-2.5 rounded-full ${
                    permissionStatus === "denied"
                      ? "bg-rose-500"
                      : "bg-amber-500 animate-pulse"
                  }`}
                />
                <h4 className="font-bold text-slate-800 dark:text-white text-sm">
                  إشعارات المتصفح والـ PWA
                </h4>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {permissionStatus === "denied"
                  ? "تم حظر الإشعارات من المتصفح. فعّلها من إعدادات الموقع لاستقبال التنبيهات."
                  : "فعّل إذن الإشعارات لتصلك تنبيهات الطلبات والمخزون والمواعيد فوراً."}
              </p>
            </div>
            {permissionStatus === "default" && (
              <button
                type="button"
                onClick={onRequestWebPermission}
                className="px-4 py-2 bg-amber-500 hover:bg-amber-600 text-slate-950 font-bold rounded-xl text-xs transition shrink-0"
              >
                تمكين الإشعارات الآن
              </button>
            )}
          </div>
        )}

      {/* 1. Master Allow Notifications Card */}
      <div className="bg-white dark:bg-slate-900/90 rounded-3xl border border-slate-200 dark:border-slate-800 px-5 py-4 flex items-center justify-between gap-4 shadow-sm">
        <div className="text-right">
          <div className="font-bold text-base text-slate-900 dark:text-white">
            السماح بالإشعارات
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
            {activeInternalAlertsStats.unread} غير مقروء من أصل {activeInternalAlertsStats.total}
            {scheduledRepeatCount !== null ? ` • ${scheduledRepeatCount} إشعار مجدول` : ""}
          </div>
        </div>
        <SwitchToggle
          label="السماح بالإشعارات"
          checked={masterEnabled}
          onChange={() => {
            playClick();
            hapticImpactLight();
            commitPatch({ enableNotifications: !masterEnabled }, true);
          }}
        />
      </div>

      {/* Content fades softly when master toggle is off */}
      <div className={`space-y-4 transition-opacity ${masterEnabled ? "opacity-100" : "opacity-55"}`}>
        {/* 2. Set as Silent Card */}
        <div className="bg-white dark:bg-slate-900/90 rounded-3xl border border-slate-200 dark:border-slate-800 px-5 py-4 flex items-center justify-between gap-4 shadow-sm">
          <div className="text-right">
            <div className="font-bold text-sm text-slate-900 dark:text-white">
              تعيين كصامت
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              لا صوت أو اهتزاز للإشعارات
            </div>
          </div>
          <SwitchToggle
            label="تعيين كصامت"
            checked={silentMode}
            disabled={!masterEnabled}
            onChange={() => {
              playClick();
              hapticImpactLight();
              commitPatch({ notificationSilentMode: !silentMode }, true);
            }}
          />
        </div>

        {/* 3. Visual 3-Column Display Placement Card */}
        <div className="bg-white dark:bg-slate-900/90 rounded-3xl border border-slate-200 dark:border-slate-800 px-4 py-5 shadow-sm">
          <div className="grid grid-cols-3 gap-2 sm:gap-4 text-center">
            {[
              {
                key: "lock" as const,
                label: "شاشة التأمين",
                active: showLockScreen,
                mockup: <LockScreenMockup active={showLockScreen && masterEnabled} />,
                toggle: () => commitPatch({ notificationShowLockScreen: !showLockScreen }),
              },
              {
                key: "banner" as const,
                label: "شعار",
                active: showBanner,
                mockup: <BannerMockup active={showBanner && masterEnabled} />,
                toggle: () => commitPatch({ notificationShowBanner: !showBanner }),
              },
              {
                key: "badge" as const,
                label: "شارات أيقونات التطبيقات",
                active: showBadges,
                mockup: <BadgesMockup active={showBadges && masterEnabled} />,
                toggle: () => commitPatch({ notificationShowBadges: !showBadges }),
              },
            ].map((item) => (
              <button
                key={item.key}
                type="button"
                disabled={!masterEnabled}
                onClick={() => {
                  playClick();
                  hapticImpactLight();
                  item.toggle();
                }}
                className="flex flex-col items-center gap-2.5 group focus:outline-none disabled:cursor-not-allowed"
              >
                <div className="transition-transform group-active:scale-95">{item.mockup}</div>
                <span
                  className={`text-xs font-bold leading-snug min-h-[2rem] flex items-center justify-center ${
                    item.active && masterEnabled
                      ? "text-amber-600 dark:text-amber-400"
                      : "text-slate-500 dark:text-slate-400"
                  }`}
                >
                  {item.label}
                </span>
                <span
                  className={`w-5 h-5 rounded-md border-2 flex items-center justify-center transition-colors ${
                    item.active && masterEnabled
                      ? "bg-amber-500 border-amber-500 text-slate-950"
                      : "bg-transparent border-slate-400 dark:border-slate-500"
                  }`}
                >
                  {item.active && masterEnabled && <Check size={13} strokeWidth={3} />}
                </span>
              </button>
            ))}
          </div>
        </div>

        {/* 4. Privacy & Floating Bubbles Card */}
        <div className="bg-white dark:bg-slate-900/90 rounded-3xl border border-slate-200 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800 shadow-sm overflow-hidden">
          <div className="px-5 py-4 flex items-center justify-between gap-4">
            <div className="text-right">
              <div className="font-bold text-sm text-slate-900 dark:text-white">
                إخفاء تفاصيل الإشعار على شاشة التأمين
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                إظهار تنبيه عام بدون عرض اسم العميل أو المبلغ قبل فتح القفل
              </div>
            </div>
            <SwitchToggle
              label="إخفاء تفاصيل الإشعار على شاشة التأمين"
              checked={hideLockDetails}
              disabled={!masterEnabled}
              onChange={() => {
                playClick();
                hapticImpactLight();
                commitPatch({ notificationHideLockDetails: !hideLockDetails });
              }}
            />
          </div>

          <div className="px-5 py-4 flex items-center justify-between gap-4">
            <div className="text-right">
              <div className="font-bold text-sm text-slate-900 dark:text-white">
                فقاعات
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed">
                السماح للتطبيق بعرض التنبيهات والمهام السريعة في شكل أيقونات عائمة فوق التطبيقات الأخرى.
              </div>
            </div>
            <SwitchToggle
              label="فقاعات"
              checked={bubblesEnabled}
              disabled={!masterEnabled}
              onChange={() => {
                playClick();
                hapticImpactLight();
                commitPatch({ notificationBubbles: !bubblesEnabled });
              }}
            />
          </div>
        </div>

        {/* 5. Ring Sound, Vibration & Do Not Disturb Card */}
        <div className="bg-white dark:bg-slate-900/90 rounded-3xl border border-slate-200 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800 shadow-sm overflow-hidden">
          <div className="px-5 py-4 flex items-center justify-between gap-4">
            <div className="text-right">
              <div className="font-bold text-sm text-slate-900 dark:text-white">
                نغمة رنين
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                تشغيل صوت تنبيه عند وصول إشعار جديد
              </div>
            </div>
            <SwitchToggle
              label="نغمة رنين"
              checked={ringEnabled && !silentMode}
              disabled={!masterEnabled || silentMode}
              onChange={() => {
                const next = !ringEnabled;
                commitPatch(
                  { notificationRingSound: next, enableNotificationSounds: next },
                  true
                );
                if (next) playSuccess();
              }}
            />
          </div>

          <div className="px-5 py-4 flex items-center justify-between gap-4">
            <div className="text-right">
              <div className="font-bold text-sm text-slate-900 dark:text-white">
                اهتزاز
              </div>
            </div>
            <SwitchToggle
              label="اهتزاز"
              checked={vibrateEnabled && !silentMode}
              disabled={!masterEnabled || silentMode}
              onChange={() => {
                playClick();
                hapticImpactLight();
                commitPatch({ notificationVibrate: !vibrateEnabled });
              }}
            />
          </div>

          <div className="px-5 py-4 flex items-center justify-between gap-4">
            <div className="text-right">
              <div className="font-bold text-sm text-slate-900 dark:text-white">
                السماح في وضع عدم الإزعاج
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                السماح بالإشعارات حتى عند تشغيل وضع عدم الإزعاج أو ساعات الهدوء.
              </div>
            </div>
            <SwitchToggle
              label="السماح في وضع عدم الإزعاج"
              checked={allowDnd}
              disabled={!masterEnabled}
              onChange={() => {
                playClick();
                hapticImpactLight();
                commitPatch({ notificationAllowDnd: !allowDnd }, true);
              }}
            />
          </div>
        </div>

        {/* 6. Scheduling & Quiet Hours Section */}
        <div className="pt-2 space-y-2">
          <div className="flex items-center justify-between px-2">
            <h4 className="text-xs font-bold text-slate-500 dark:text-slate-400">
              جدولة الإشعارات وساعات الهدوء
            </h4>
            <button
              type="button"
              onClick={() => {
                playClick();
                setScheduleExpanded((v) => !v);
              }}
              className="text-[11px] font-bold text-amber-600 dark:text-amber-400 hover:underline"
            >
              {scheduleExpanded ? "إخفاء التفاصيل" : "عرض الجدولة"}
            </button>
          </div>

          {scheduleExpanded && (
            <div className="bg-white dark:bg-slate-900/90 rounded-3xl border border-slate-200 dark:border-slate-800 p-5 shadow-sm space-y-5">
              {/* Top Scan Action */}
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
                <div className="text-xs text-slate-600 dark:text-slate-300 font-bold flex items-center gap-2">
                  <RefreshCw
                    size={14}
                    className={
                      isScanningAlerts || isSyncingRepeat
                        ? "animate-spin text-amber-500"
                        : "text-emerald-500"
                    }
                  />
                  <span>
                    {repeatText} • البدء {String(currentHour).padStart(2, "0")}:
                    {String(currentMinute).padStart(2, "0")} • قبل الموعد بـ {currentLeadDays}{" "}
                    {currentLeadDays === 1 ? "يوم" : "أيام"}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={handleManualAlertScan}
                  disabled={isScanningAlerts}
                  className="px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 active:scale-95 text-slate-950 font-bold text-xs transition flex items-center gap-1.5 disabled:opacity-50"
                >
                  <RefreshCw size={13} className={isScanningAlerts ? "animate-spin" : ""} />
                  <span>{isScanningAlerts ? "جاري الفحص..." : "فحص وتحديث الآن"}</span>
                </button>
              </div>

              {scanAlertsMsg && (
                <div
                  className={`p-3 rounded-xl text-xs font-bold flex items-center justify-between gap-2 border ${
                    scanAlertsMsg.success
                      ? "bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800/50"
                      : "bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800/50"
                  }`}
                >
                  <span className="flex items-center gap-2">
                    {scanAlertsMsg.success ? (
                      <CheckCircle2 size={15} />
                    ) : (
                      <AlertTriangle size={15} />
                    )}
                    {scanAlertsMsg.text}
                  </span>
                  <button
                    type="button"
                    onClick={() => setScanAlertsMsg(null)}
                    className="opacity-70 hover:opacity-100"
                  >
                    ✕
                  </button>
                </div>
              )}

              {/* Lead Days */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-xs text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
                    <Calendar size={15} className="text-amber-500" />
                    <span>التنبيه قبل موعد التسليم (أيام)</span>
                  </span>
                  <span className="text-sm font-black text-amber-600 dark:text-amber-400 tabular-nums">
                    {currentLeadDays} {currentLeadDays === 1 ? "يوم" : "أيام"}
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {[1, 2, 3, 7, 14].map((d) => (
                    <button
                      key={d}
                      type="button"
                      onClick={() => {
                        playClick();
                        hapticImpactLight();
                        commitPatch({ orderLeadDays: d, urgentThreshold: d }, true);
                      }}
                      className={`px-3 py-1 rounded-xl text-[11px] font-bold border transition tabular-nums ${
                        currentLeadDays === d
                          ? "bg-amber-500 text-slate-950 border-amber-500"
                          : "bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700"
                      }`}
                    >
                      {d === 1 ? "يوم واحد" : d === 2 ? "يومان" : `${d} أيام`}
                    </button>
                  ))}
                </div>
                <div className="relative flex items-center h-7" dir="rtl">
                  <div className="absolute inset-x-0 h-2 bg-slate-200 dark:bg-slate-700 rounded-full overflow-hidden pointer-events-none">
                    <div
                      className="absolute inset-y-0 right-0 bg-amber-500 rounded-full"
                      style={{ width: `${leadPercent}%` }}
                    />
                  </div>
                  <input
                    type="range"
                    dir="rtl"
                    min="1"
                    max="14"
                    value={currentLeadDays}
                    aria-label="عدد الأيام قبل موعد التسليم"
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      setFormData((prev) => ({
                        ...prev,
                        orderLeadDays: val,
                        urgentThreshold: val,
                      }));
                    }}
                    onPointerUp={(e) => {
                      const val = Number((e.target as HTMLInputElement).value);
                      commitPatch({ orderLeadDays: val, urgentThreshold: val }, true);
                    }}
                    onMouseUp={(e) => {
                      const val = Number((e.target as HTMLInputElement).value);
                      commitPatch({ orderLeadDays: val, urgentThreshold: val }, true);
                    }}
                    onTouchEnd={(e) => {
                      const val = Number((e.target as HTMLInputElement).value);
                      commitPatch({ orderLeadDays: val, urgentThreshold: val }, true);
                    }}
                    onKeyUp={(e) => {
                      const val = Number((e.target as HTMLInputElement).value);
                      commitPatch({ orderLeadDays: val, urgentThreshold: val }, true);
                    }}
                    className="range-transparent-track relative z-10 w-full h-7 bg-transparent appearance-none cursor-pointer"
                  />
                </div>
              </div>

              {/* Start Time */}
              <div className="space-y-2.5 pt-3 border-t border-slate-100 dark:border-slate-800">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-xs text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
                    <Clock size={15} className="text-amber-500" />
                    <span>توقيت بدء التنبيهات اليومي</span>
                  </span>
                  <span className="text-sm font-black text-amber-600 dark:text-amber-400 tabular-nums">
                    {formatHourLabel(currentHour, currentMinute)}
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {[8, 9, 10, 12, 16, 20].map((hr) => (
                    <button
                      key={hr}
                      type="button"
                      onClick={() => {
                        playClick();
                        hapticImpactLight();
                        commitPatch({ notificationHour: hr }, true);
                      }}
                      className={`px-2.5 py-1 rounded-xl text-[11px] font-bold border transition tabular-nums ${
                        currentHour === hr
                          ? "bg-amber-500 text-slate-950 border-amber-500"
                          : "bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700"
                      }`}
                    >
                      {hr === 12 ? "12 ظ" : hr > 12 ? `${hr - 12} م` : `${hr} ص`}
                    </button>
                  ))}
                  <span className="w-px h-5 bg-slate-200 dark:bg-slate-700 self-center mx-0.5" />
                  {[0, 15, 30, 45].map((mins) => (
                    <button
                      key={mins}
                      type="button"
                      onClick={() => {
                        playClick();
                        hapticImpactLight();
                        commitPatch({ notificationMinute: mins }, true);
                      }}
                      className={`px-2 py-1 rounded-xl text-[11px] font-bold border transition tabular-nums ${
                        currentMinute === mins
                          ? "bg-amber-500 text-slate-950 border-amber-500"
                          : "bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700"
                      }`}
                    >
                      :{String(mins).padStart(2, "0")}
                    </button>
                  ))}
                </div>
                <div className="relative flex items-center h-7" dir="rtl">
                  <div className="absolute inset-x-0 h-2 bg-slate-200 dark:bg-slate-700 rounded-full overflow-hidden pointer-events-none">
                    <div
                      className="absolute inset-y-0 right-0 bg-amber-500 rounded-full"
                      style={{ width: `${hourPercent}%` }}
                    />
                  </div>
                  <input
                    type="range"
                    dir="rtl"
                    min="0"
                    max="23"
                    value={currentHour}
                    aria-label="ساعة بدء التنبيهات اليومية"
                    onChange={(e) =>
                      setFormData((prev) => ({
                        ...prev,
                        notificationHour: Number(e.target.value),
                      }))
                    }
                    onPointerUp={(e) =>
                      commitPatch(
                        { notificationHour: Number((e.target as HTMLInputElement).value) },
                        true
                      )
                    }
                    onMouseUp={(e) =>
                      commitPatch(
                        { notificationHour: Number((e.target as HTMLInputElement).value) },
                        true
                      )
                    }
                    onTouchEnd={(e) =>
                      commitPatch(
                        { notificationHour: Number((e.target as HTMLInputElement).value) },
                        true
                      )
                    }
                    onKeyUp={(e) =>
                      commitPatch(
                        { notificationHour: Number((e.target as HTMLInputElement).value) },
                        true
                      )
                    }
                    className="range-transparent-track relative z-10 w-full h-7 bg-transparent appearance-none cursor-pointer"
                  />
                </div>
              </div>

              {/* Repeat Interval */}
              <div className="space-y-2.5 pt-3 border-t border-slate-100 dark:border-slate-800">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-xs text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
                    <History size={15} className="text-amber-500" />
                    <span>تكرار التنبيه (ساعات)</span>
                  </span>
                  <span className="text-sm font-black text-amber-600 dark:text-amber-400 tabular-nums">
                    {repeatText}
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {[1, 2, 4, 8, 12, 24].map((hours) => (
                    <button
                      key={hours}
                      type="button"
                      onClick={() => {
                        playClick();
                        hapticImpactLight();
                        handleUpdateRepeatInterval(hours, true);
                      }}
                      className={`px-2.5 py-1 rounded-xl text-[11px] font-bold border transition tabular-nums ${
                        currentRepeatHours === hours
                          ? "bg-amber-500 text-slate-950 border-amber-500"
                          : "bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700"
                      }`}
                    >
                      {hours === 1 ? "كل ساعة" : hours === 2 ? "كل ساعتين" : `كل ${hours} س`}
                    </button>
                  ))}
                </div>
                <div className="relative flex items-center h-7" dir="rtl">
                  <div className="absolute inset-x-0 h-2 bg-slate-200 dark:bg-slate-700 rounded-full overflow-hidden pointer-events-none">
                    <div
                      className="absolute inset-y-0 right-0 bg-amber-500 rounded-full"
                      style={{ width: `${repeatPercent}%` }}
                    />
                  </div>
                  <input
                    type="range"
                    dir="rtl"
                    min="1"
                    max="48"
                    value={currentRepeatHours}
                    aria-label="تكرار الإشعارات بالساعات"
                    onChange={(e) => handleUpdateRepeatInterval(Number(e.target.value), false)}
                    onPointerUp={(e) =>
                      handleUpdateRepeatInterval(Number((e.target as HTMLInputElement).value), true)
                    }
                    onMouseUp={(e) =>
                      handleUpdateRepeatInterval(Number((e.target as HTMLInputElement).value), true)
                    }
                    onTouchEnd={(e) =>
                      handleUpdateRepeatInterval(Number((e.target as HTMLInputElement).value), true)
                    }
                    onKeyUp={(e) =>
                      handleUpdateRepeatInterval(Number((e.target as HTMLInputElement).value), true)
                    }
                    className="range-transparent-track relative z-10 w-full h-7 bg-transparent appearance-none cursor-pointer"
                  />
                </div>
              </div>

              {/* Low Stock & Quiet Hours Row */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-3 border-t border-slate-100 dark:border-slate-800">
                <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200/80 dark:border-slate-700 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <PackageMinus size={16} className="text-amber-500 shrink-0" />
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-slate-800 dark:text-white truncate">
                        نواقص المخزون
                      </div>
                      {formData.lowStockAlerts !== false && (
                        <div className="flex items-center gap-1 mt-0.5">
                          <span className="text-[10px] text-slate-500">الحد:</span>
                          <input
                            type="number"
                            min="1"
                            max="1000"
                            value={formData.lowStockThreshold || 5}
                            onChange={(e) => {
                              const val = Math.max(1, parseInt(e.target.value, 10) || 5);
                              commitPatch({ lowStockThreshold: val }, true);
                            }}
                            className="w-12 px-1 py-0.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded text-[11px] font-bold text-center text-slate-900 dark:text-white tabular-nums"
                          />
                        </div>
                      )}
                    </div>
                  </div>
                  <SwitchToggle
                    label="تفعيل تنبيهات نواقص المخزون"
                    checked={formData.lowStockAlerts !== false}
                    onChange={() => {
                      playClick();
                      commitPatch({ lowStockAlerts: !(formData.lowStockAlerts !== false) }, true);
                    }}
                  />
                </div>

                <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200/80 dark:border-slate-700 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <Moon size={16} className="text-amber-500 shrink-0" />
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-slate-800 dark:text-white truncate">
                        ساعات الهدوء الليلية
                      </div>
                      {quietHoursEnabled && (
                        <div className="flex items-center gap-1 mt-0.5 text-[10px] text-slate-500 tabular-nums">
                          <select
                            value={quietStart}
                            onChange={(e) =>
                              commitPatch({ notificationQuietStartHour: Number(e.target.value) })
                            }
                            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded px-1 py-0.5 text-[10px] font-bold text-slate-800 dark:text-white"
                          >
                            {Array.from({ length: 24 }, (_, h) => (
                              <option key={h} value={h}>
                                {String(h).padStart(2, "0")}:00
                              </option>
                            ))}
                          </select>
                          <span>←</span>
                          <select
                            value={quietEnd}
                            onChange={(e) =>
                              commitPatch({ notificationQuietEndHour: Number(e.target.value) })
                            }
                            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded px-1 py-0.5 text-[10px] font-bold text-slate-800 dark:text-white"
                          >
                            {Array.from({ length: 24 }, (_, h) => (
                              <option key={h} value={h}>
                                {String(h).padStart(2, "0")}:00
                              </option>
                            ))}
                          </select>
                        </div>
                      )}
                    </div>
                  </div>
                  <SwitchToggle
                    label="تفعيل ساعات الهدوء"
                    checked={quietHoursEnabled}
                    onChange={() => {
                      playClick();
                      commitPatch({ notificationQuietHoursEnabled: !quietHoursEnabled });
                    }}
                  />
                </div>
              </div>

              {/* Background Permissions Strip */}
              {alertPermEntries.length > 0 && (
                <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700 space-y-2 text-right">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                      <ShieldCheck
                        size={14}
                        className={bgNotifPermReady ? "text-emerald-500" : "text-amber-500"}
                      />
                      <span>صلاحيات الإشعارات بالخلفية ({platformInfo.name})</span>
                    </span>
                    {alertPermEntries.some((entry) => entry.status !== "granted") && (
                      <button
                        type="button"
                        disabled={requestingAlertPerm !== null}
                        onClick={async () => {
                          setRequestingAlertPerm("all");
                          try {
                            for (const entry of alertPermEntries) {
                              if (entry.status !== "granted") {
                                await requestPermission(entry.id);
                              }
                            }
                            await refreshAlertPermissions();
                            const res = await syncAllScheduledNotifications();
                            setScheduledRepeatCount(res.scheduledCount);
                          } finally {
                            setRequestingAlertPerm(null);
                          }
                        }}
                        className="px-2.5 py-1 bg-amber-500 hover:bg-amber-600 text-slate-950 rounded-lg text-[10px] font-black transition disabled:opacity-60"
                      >
                        {requestingAlertPerm === "all" ? "جاري التفعيل..." : "تفعيل الكل"}
                      </button>
                    )}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                    {alertPermEntries.map((entry) => {
                      const isGranted = entry.status === "granted";
                      const isUnsupported = entry.status === "unsupported";
                      return (
                        <div
                          key={entry.id}
                          className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl bg-white dark:bg-slate-900/60 border border-slate-200/70 dark:border-slate-700/70"
                        >
                          <span className="text-[10px] font-bold text-slate-700 dark:text-slate-300 truncate">
                            {isGranted ? "✅" : isUnsupported ? "ℹ️" : "⚠️"} {entry.label}
                          </span>
                          {!isGranted && !isUnsupported && (
                            <button
                              type="button"
                              disabled={requestingAlertPerm !== null}
                              onClick={async () => {
                                setRequestingAlertPerm(entry.id);
                                try {
                                  await requestPermission(entry.id);
                                  await refreshAlertPermissions();
                                  const res = await syncAllScheduledNotifications();
                                  setScheduledRepeatCount(res.scheduledCount);
                                } finally {
                                  setRequestingAlertPerm(null);
                                }
                              }}
                              className="shrink-0 px-2 py-0.5 bg-amber-500 hover:bg-amber-600 text-slate-950 rounded text-[9.5px] font-black transition disabled:opacity-60"
                            >
                              {requestingAlertPerm === entry.id ? "..." : "تفعيل"}
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Quick Test Buttons */}
              <div className="flex flex-col sm:flex-row flex-wrap gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={handleTestInternalAlertNotification}
                  disabled={isTestingInternalAlert}
                  className="px-3.5 py-2 bg-slate-900 dark:bg-slate-700 hover:bg-slate-800 text-amber-400 font-bold rounded-xl text-xs transition flex items-center justify-center gap-1.5 disabled:opacity-50"
                >
                  <Bell size={13} className={isTestingInternalAlert ? "animate-bounce" : ""} />
                  <span>تجربة إشعار داخلي</span>
                </button>
                <button
                  type="button"
                  onClick={handleTestAlertNotification}
                  disabled={isTestingAlert}
                  className="px-3.5 py-2 bg-amber-500 hover:bg-amber-600 text-slate-950 font-bold rounded-xl text-xs transition flex items-center justify-center gap-1.5 disabled:opacity-50"
                >
                  <Send size={13} className={isTestingAlert ? "animate-spin" : ""} />
                  <span>تجربة إشعار خارجي</span>
                </button>
                {onOpenPermissions && (
                  <button
                    type="button"
                    onClick={() => {
                      playClick();
                      onOpenPermissions();
                    }}
                    className="px-3.5 py-2 bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-bold rounded-xl text-xs border border-slate-200 dark:border-slate-700 flex items-center justify-center gap-1.5"
                  >
                    <Shield size={13} className="text-amber-500" />
                    <span>صلاحيات الأجهزة</span>
                  </button>
                )}
              </div>

              {alertTestMsg && (
                <div
                  className={`p-3 rounded-xl text-xs font-bold flex items-center justify-between gap-2 border ${
                    alertTestMsg.success
                      ? "bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800/50"
                      : "bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800/50"
                  }`}
                >
                  <span className="flex items-center gap-2">
                    {alertTestMsg.success ? (
                      <CheckCircle2 size={15} />
                    ) : (
                      <AlertTriangle size={15} />
                    )}
                    {alertTestMsg.text}
                  </span>
                  <button
                    type="button"
                    onClick={() => setAlertTestMsg(null)}
                    className="opacity-70 hover:opacity-100"
                  >
                    ✕
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default NotificationSettingsTab;
