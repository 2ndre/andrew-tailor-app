import React, { useState, useEffect, useRef } from "react";
import {
  Shield,
  Camera,
  Bell,
  Mic,
  Clipboard,
  HardDrive,
  Sun,
  CheckCircle2,
  XCircle,
  RefreshCw,
  Sparkles,
  Smartphone,
  Laptop,
  Apple,
  Globe,
  X,
  Bluetooth,
  Plug,
  ScanFace,
  Fingerprint,
  Send,
  BatteryCharging,
  Clock,
  Layers,
  Power,
  Printer,
  ExternalLink,
  Info,
  UploadCloud,
  Image as ImageIcon,
  Usb,
  ScanBarcode,
  Users,
  PhoneCall,
} from "lucide-react";
import {
  getAllPermissionsList,
  requestPermission,
  requestAllEssentialPermissions,
  getPlatformInfo,
  PermissionItem,
  PermissionType,
  PlatformTarget,
} from "../services/permissionService";
import { testExternalNotification } from "../services/notificationSchedulerService";
import { useBackButton } from "../hooks/useBackButton";
import { useHorizontalSwipe } from "../hooks/useHorizontalSwipe";
import { playClick, playSuccess, playError } from "../services/audioService";
import {
  hapticImpactMedium,
  hapticNotificationSuccess,
  hapticNotificationWarning,
  hapticSelectionChanged,
} from "../services/hapticsService";

const PLATFORM_TAB_ORDER: PlatformTarget[] = [
  "all",
  "android",
  "windows",
  "web",
  "ios",
];

interface PermissionsModalProps {
  isOpen: boolean;
  onClose: () => void;
  defaultPlatform?: PlatformTarget;
  onOpenSequential?: () => void;
}

export const PermissionsModal: React.FC<PermissionsModalProps> = ({
  isOpen,
  onClose,
  defaultPlatform = "all",
  onOpenSequential,
}) => {
  useBackButton(onClose, isOpen);
  const platformInfo = getPlatformInfo();
  const [activeTab, setActiveTab] = useState<PlatformTarget>(
    defaultPlatform === "all" ? platformInfo.currentPlatformId : defaultPlatform
  );
  const tabBtnRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const listScrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    tabBtnRefs.current[activeTab]?.scrollIntoView({
      behavior: "smooth",
      inline: "center",
      block: "nearest",
    });
  }, [activeTab, isOpen]);

  const switchPlatformTab = (step: 1 | -1) => {
    const idx = PLATFORM_TAB_ORDER.indexOf(activeTab);
    if (idx === -1) return false;
    const nextIdx = idx + step;
    if (nextIdx < 0 || nextIdx >= PLATFORM_TAB_ORDER.length) return false;
    playClick();
    hapticSelectionChanged();
    setActiveTab(PLATFORM_TAB_ORDER[nextIdx]);
    setTimeout(() => {
      listScrollRef.current?.scrollTo({ top: 0, behavior: "smooth" });
    }, 10);
    return true;
  };

  const permSwipeHandlers = useHorizontalSwipe({
    onNext: () => switchPlatformTab(1),
    onPrev: () => switchPlatformTab(-1),
    enabled: isOpen,
    isRtl: true,
  });
  const [permissions, setPermissions] = useState<PermissionItem[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [requestingId, setRequestingId] = useState<PermissionType | null>(null);
  const [testStatus, setTestStatus] = useState<{
    running: boolean;
    message: string | null;
    success?: boolean;
  }>({
    running: false,
    message: null,
  });

  const loadPermissions = async (platformFilter: PlatformTarget = activeTab) => {
    setIsLoading(true);
    try {
      const list = await getAllPermissionsList(platformFilter);
      setPermissions(list);
    } catch (e) {
      console.warn("Failed to load permissions list:", e);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    if (!isOpen) return;
    loadPermissions(activeTab);
    const onFocusOrVisible = () => {
      if (document.visibilityState === "visible") {
        loadPermissions(activeTab);
      }
    };
    window.addEventListener("focus", onFocusOrVisible);
    document.addEventListener("visibilitychange", onFocusOrVisible);
    return () => {
      window.removeEventListener("focus", onFocusOrVisible);
      document.removeEventListener("visibilitychange", onFocusOrVisible);
    };
  }, [isOpen, activeTab]);

  if (!isOpen) return null;

  const handleRequestSingle = async (item: PermissionItem) => {
    playClick();
    setRequestingId(item.id);
    try {
      await requestPermission(item.id);
      await loadPermissions(activeTab);
      playSuccess();
      hapticNotificationSuccess();
    } catch (e) {
      console.warn("Error requesting permission:", e);
      playError();
    } finally {
      setRequestingId(null);
    }
  };

  const handleGrantAll = async () => {
    playClick();
    if (onOpenSequential) {
      onClose();
      onOpenSequential();
      return;
    }
    setIsLoading(true);
    try {
      await requestAllEssentialPermissions(({ item, phase }) => {
        if (phase === "start") {
          setRequestingId(item.id);
        } else {
          setRequestingId(null);
        }
      });
      await loadPermissions(activeTab);
      playSuccess();
      hapticNotificationSuccess();
    } catch (e) {
      console.warn("Error granting all permissions:", e);
      playError();
    } finally {
      setRequestingId(null);
      setIsLoading(false);
    }
  };

  const handleTestNotification = async () => {
    playClick();
    setTestStatus({
      running: true,
      message: "جاري إرسال إشعار تجريبي لاختبار التنبيهات الخارجية...",
    });
    try {
      const res = await testExternalNotification();
      setTestStatus({
        running: false,
        message: res.message,
        success: res.success,
      });
      if (res.success) {
        playSuccess();
        hapticNotificationSuccess();
      } else {
        playError();
        hapticNotificationWarning();
      }
      await loadPermissions(activeTab);
    } catch (err: any) {
      setTestStatus({
        running: false,
        message: `تعذر الاختبار: ${err?.message || err}`,
        success: false,
      });
      playError();
    }
  };

  const getIcon = (iconName: string) => {
    switch (iconName) {
      case "ScanFace":
        return <ScanFace className="w-5 h-5 text-amber-500 animate-pulse" />;
      case "Fingerprint":
        return <Fingerprint className="w-5 h-5 text-amber-500" />;
      case "Camera":
        return <Camera className="w-5 h-5 text-amber-500" />;
      case "Bell":
        return <Bell className="w-5 h-5 text-sky-500" />;
      case "Mic":
        return <Mic className="w-5 h-5 text-rose-500" />;
      case "Clipboard":
        return <Clipboard className="w-5 h-5 text-indigo-500" />;
      case "HardDrive":
        return <HardDrive className="w-5 h-5 text-emerald-500" />;
      case "Sun":
        return <Sun className="w-5 h-5 text-amber-400" />;
      case "Bluetooth":
        return <Bluetooth className="w-5 h-5 text-blue-500" />;
      case "Plug":
      case "Printer":
        return <Printer className="w-5 h-5 text-emerald-500" />;
      case "BatteryCharging":
        return <BatteryCharging className="w-5 h-5 text-emerald-400" />;
      case "Clock":
        return <Clock className="w-5 h-5 text-sky-400" />;
      case "Laptop":
        return <Laptop className="w-5 h-5 text-indigo-400" />;
      case "Apple":
        return <Apple className="w-5 h-5 text-slate-300" />;
      case "Layers":
        return <Layers className="w-5 h-5 text-amber-400" />;
      case "Power":
        return <Power className="w-5 h-5 text-green-400" />;
      case "CloudUpload":
        return <UploadCloud className="w-5 h-5 text-sky-500" />;
      case "RefreshCw":
        return <RefreshCw className="w-5 h-5 text-emerald-500" />;
      case "Globe":
        return <Globe className="w-5 h-5 text-sky-500" />;
      case "Sparkles":
        return <Sparkles className="w-5 h-5 text-amber-500" />;
      case "Image":
        return <ImageIcon className="w-5 h-5 text-purple-500" />;
      case "Usb":
        return <Usb className="w-5 h-5 text-cyan-500" />;
      case "ScanBarcode":
        return <ScanBarcode className="w-5 h-5 text-amber-500" />;
      case "Users":
        return <Users className="w-5 h-5 text-indigo-500" />;
      case "PhoneCall":
        return <PhoneCall className="w-5 h-5 text-emerald-500" />;
      default:
        return <Shield className="w-5 h-5 text-slate-500" />;
    }
  };

  const getPlatformIcon = (platform: PlatformTarget) => {
    switch (platform) {
      case "android":
        return <Smartphone className="w-4 h-4 text-emerald-400" />;
      case "windows":
        return <Laptop className="w-4 h-4 text-indigo-400" />;
      case "ios":
        return <Apple className="w-4 h-4 text-slate-200" />;
      case "web":
        return <Globe className="w-4 h-4 text-sky-400" />;
      default:
        return <Shield className="w-4 h-4 text-amber-400" />;
    }
  };

  return (
    <div className="fixed inset-0 z-[120] bg-slate-950/85 backdrop-blur-md flex items-center justify-center p-3 sm:p-6 animate-fade-in">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl w-full max-w-3xl max-h-[92vh] flex flex-col shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="bg-gradient-to-r from-slate-900 via-slate-850 to-slate-900 p-5 text-white flex items-center justify-between border-b border-amber-500/20 shrink-0">
          <div className="flex items-center gap-3">
            <div className="p-2.5 bg-amber-500/20 text-amber-400 rounded-2xl border border-amber-500/30">
              <Shield className="w-6 h-6" />
            </div>
            <div>
              <h3 className="font-black text-lg text-white flex items-center gap-2">
                صلاحيات الأجهزة والإشعارات
                <span className="text-[10px] px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 font-bold border border-amber-500/30">
                  Android • Windows • Web • iPhone
                </span>
              </h3>
              <p className="text-xs text-slate-400 mt-0.5">
                تفعيل الإشعارات الخارجية، أيقونة التطبيق والشعار المرفق، والوصول للكاميرا والعتاد
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 text-slate-400 hover:text-white hover:bg-slate-800 rounded-xl transition"
          >
            <X size={20} />
          </button>
        </div>

        {/* Current Active Platform Banner */}
        <div className="bg-amber-50/70 dark:bg-amber-950/20 px-5 py-3 border-b border-amber-100 dark:border-amber-900/30 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 text-xs text-slate-800 dark:text-slate-200 font-bold">
            <div className="p-1.5 rounded-lg bg-amber-500 text-slate-950 font-black">
              {getPlatformIcon(platformInfo.currentPlatformId)}
            </div>
            <span>الجهاز المتصل حالياً:</span>
            <span className="text-amber-600 dark:text-amber-400 font-black text-sm">
              {platformInfo.name}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={handleTestNotification}
              disabled={testStatus.running}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-amber-500 hover:bg-amber-600 active:scale-95 text-slate-950 font-black rounded-xl text-xs transition shadow-sm disabled:opacity-50"
            >
              <Send size={13} className={testStatus.running ? "animate-spin" : ""} />
              <span>تجربة إشعار خارجي فوري 🔔</span>
            </button>
            <button
              onClick={() => loadPermissions(activeTab)}
              disabled={isLoading}
              className="flex items-center gap-1 text-xs text-slate-500 hover:text-amber-500 transition px-2 py-1 rounded-lg hover:bg-white/50 dark:hover:bg-slate-800 disabled:opacity-50"
              title="إعادة فحص الصلاحيات"
            >
              <RefreshCw size={13} className={isLoading ? "animate-spin" : ""} />
            </button>
          </div>
        </div>

        {/* Test Result Toast Banner */}
        {testStatus.message && (
          <div
            className={`px-5 py-2.5 text-xs font-bold flex items-center justify-between gap-2 shrink-0 animate-slide-up ${
              testStatus.success
                ? "bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-b border-emerald-200 dark:border-emerald-800/40"
                : "bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border-b border-rose-200 dark:border-rose-800/40"
            }`}
          >
            <div className="flex items-center gap-2">
              {testStatus.success ? <CheckCircle2 size={16} /> : <Info size={16} />}
              <span>{testStatus.message}</span>
            </div>
            <button
              onClick={() => setTestStatus({ running: false, message: null })}
              className="opacity-70 hover:opacity-100 text-xs px-2 py-0.5 rounded"
            >
              إغلاق
            </button>
          </div>
        )}

        {/* Platform Selector Tabs */}
        <div className="bg-slate-100 dark:bg-slate-850 px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 flex gap-1.5 overflow-x-auto no-scrollbar shrink-0">
          {[
            { id: "all", label: "كافة الأجهزة", icon: Shield },
            { id: "android", label: "أندرويد (Android)", icon: Smartphone },
            { id: "windows", label: "ويندوز (Windows)", icon: Laptop },
            { id: "web", label: "الويب والـ PWA", icon: Globe },
            { id: "ios", label: "آيفون (iPhone / iOS)", icon: Apple },
          ].map((tab) => {
            const isActive = activeTab === tab.id;
            const isCurrentDevice = platformInfo.currentPlatformId === tab.id;
            const Icon = tab.icon;

            return (
              <button
                key={tab.id}
                ref={(el) => {
                  tabBtnRefs.current[tab.id] = el;
                }}
                onClick={() => {
                  playClick();
                  setActiveTab(tab.id as PlatformTarget);
                }}
                className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold transition whitespace-nowrap border relative ${
                  isActive
                    ? "bg-amber-500 text-slate-950 border-amber-500 shadow-md scale-[1.02]"
                    : "bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-amber-400"
                }`}
              >
                <Icon size={14} />
                <span>{tab.label}</span>
                {isCurrentDevice && (
                  <span
                    className={`w-2 h-2 rounded-full ${
                      isActive ? "bg-slate-950" : "bg-emerald-500 animate-pulse"
                    }`}
                    title="جهازك الحالي"
                  />
                )}
              </button>
            );
          })}
        </div>

        {/* Platform Helpful Instructions Card */}
        {activeTab === "ios" && (
          <div className="bg-blue-50 dark:bg-blue-950/20 border-b border-blue-100 dark:border-blue-900/30 p-4 shrink-0 text-xs text-blue-900 dark:text-blue-200">
            <h5 className="font-black flex items-center gap-1.5 mb-1 text-blue-700 dark:text-blue-400">
              <Apple size={15} /> إرشادات الإشعارات والطباعة والباركود بالخلفية في آيفون (iOS 16.4+):
            </h5>
            <p className="leading-relaxed">
              تتطلب شركة آبل إضافة التطبيق للشاشة الرئيسية لتفعيل الإشعارات الخارجية وتكرار التنبيهات (حسب{" "}
              <span className="font-bold underline">إعدادات التنبيهات الداخلية</span>)، ثم تفعيل{" "}
              <span className="font-bold underline">تحديث التطبيقات بالخلفية (Background App Refresh)</span> وصلاحيات الشبكة المحلية للطابعات وأجهزة الباركود السلكية. في نسخة Xcode يُفعّل{" "}
              <span className="font-bold">UIBackgroundModes</span> وملحقات <span className="font-bold">Info.plist</span> لضمان تطابق الصلاحيات مع أندرويد.
            </p>
          </div>
        )}

        {activeTab === "android" && (
          <div className="bg-emerald-50 dark:bg-emerald-950/20 border-b border-emerald-100 dark:border-emerald-900/30 p-4 shrink-0 text-xs text-emerald-900 dark:text-emerald-200">
            <h5 className="font-black flex items-center gap-1.5 mb-1 text-emerald-700 dark:text-emerald-400">
              <Smartphone size={15} /> إرشادات الإشعارات والمزامنة بالخلفية في أندرويد (Android):
            </h5>
            <p className="leading-relaxed">
              تعمل الإشعارات الخارجية بشعار أندرو وفق توقيت وتكرار{" "}
              <span className="font-bold underline">إعدادات التنبيهات الداخلية</span> حتى عند إغلاق التطبيق نهائياً أو إعادة تشغيل الهاتف. فعّل{" "}
              <span className="font-bold underline">التنبيهات الدقيقة</span> واستثناء البطارية{" "}
              <span className="font-bold underline">غير مقيد (Unrestricted)</span> وصلاحية USB OTG للطابعات وقارئات الباركود السلكية.
            </p>
          </div>
        )}

        {activeTab === "windows" && (
          <div className="bg-indigo-50 dark:bg-indigo-950/20 border-b border-indigo-100 dark:border-indigo-900/30 p-4 shrink-0 text-xs text-indigo-900 dark:text-indigo-200">
            <h5 className="font-black flex items-center gap-1.5 mb-1 text-indigo-700 dark:text-indigo-400">
              <Laptop size={15} /> إرشادات الصلاحيات والطباعة المباشرة والباركود في ويندوز (Windows):
            </h5>
            <p className="leading-relaxed">
              تدعم نسخة الكمبيوتر جميع صلاحيات أندرويد بالكامل: إشعارات Toast بشعار أندرو وأزرار التفاعل عبر صينية النظام، جدولة واستعادة المنبهات بعد السكون، الطباعة الصامتة المباشرة للطابعات السلكية (USB / COM / LAN)، وأجهزة مسح الباركود السلكية (USB / HID / Serial / Keyboard-Wedge).
            </p>
          </div>
        )}

        {activeTab === "web" && (
          <div className="bg-sky-50 dark:bg-sky-950/20 border-b border-sky-100 dark:border-sky-900/30 p-4 shrink-0 text-xs text-sky-900 dark:text-sky-200">
            <h5 className="font-black flex items-center gap-1.5 mb-1 text-sky-700 dark:text-sky-400">
              <Globe size={15} /> إرشادات الإشعارات الخلفية في الويب والـ PWA:
            </h5>
            <p className="leading-relaxed">
              قم بتثبيت التطبيق (Install PWA) وتفعيل <span className="font-bold underline">الإشعارات</span> و{" "}
              <span className="font-bold underline">الفحص الدوري بالخلفية</span> و{" "}
              <span className="font-bold underline">التخزين الدائم</span> ليقرأ Service Worker إعدادات التنبيهات الداخلية ويطلق الإشعارات الخارجية حتى بعد إغلاق التطبيق.
            </p>
          </div>
        )}

        {/* Permissions List */}
        <div
          ref={listScrollRef}
          onTouchStart={permSwipeHandlers.onTouchStart}
          onTouchMove={permSwipeHandlers.onTouchMove}
          onTouchEnd={permSwipeHandlers.onTouchEnd}
          className="p-4 sm:p-6 overflow-y-auto space-y-3 flex-1 custom-scrollbar touch-pan-y"
        >
          {permissions.map((item) => {
            const isGranted = item.status === "granted";
            const isDenied = item.status === "denied";
            const isUnsupported = item.status === "unsupported";
            const isCurrentRequesting = requestingId === item.id;

            return (
              <div
                key={item.id}
                className="bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/70 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:border-amber-500/40 transition"
              >
                <div className="flex items-start gap-3.5 flex-1 min-w-0">
                  <div className="p-2.5 bg-white dark:bg-slate-700/80 rounded-xl shadow-sm border border-slate-100 dark:border-slate-600/50 shrink-0 mt-0.5">
                    {getIcon(item.iconName)}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2 mb-1">
                      <h4 className="font-bold text-sm text-slate-800 dark:text-white">
                        {item.title}
                      </h4>
                      <span className="text-[10px] px-2 py-0.5 rounded-md bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300 font-bold">
                        {item.platformBadge}
                      </span>
                      {item.isEssential && (
                        <span className="text-[10px] px-2 py-0.5 rounded-md bg-amber-500/10 text-amber-600 dark:text-amber-400 font-bold border border-amber-500/20">
                          أساسي
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                      {item.description}
                    </p>
                    {item.guideAction && (
                      <p className="text-[11px] text-amber-700 dark:text-amber-400 mt-1 font-semibold flex items-center gap-1">
                        <span>💡</span>
                        <span>{item.guideAction}</span>
                      </p>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
                  {isGranted ? (
                    <div className="flex items-center gap-1.5 px-3 py-1.5 bg-emerald-500/10 border border-emerald-500/20 text-emerald-600 dark:text-emerald-400 rounded-xl text-xs font-bold">
                      <CheckCircle2 size={15} />
                      <span>مفعلة ✓</span>
                    </div>
                  ) : isDenied ? (
                    <div className="flex items-center gap-1.5 px-3 py-1.5 bg-rose-500/10 border border-rose-500/20 text-rose-600 dark:text-rose-400 rounded-xl text-xs font-bold">
                      <XCircle size={15} />
                      <span>مرفوضة من الإعدادات</span>
                    </div>
                  ) : isUnsupported ? (
                    <div className="flex items-center gap-1.5 px-3 py-1.5 bg-slate-500/10 text-slate-400 rounded-xl text-xs font-bold">
                      <span>غير متاح بهذا الجهاز</span>
                    </div>
                  ) : (
                    <button
                      onClick={() => handleRequestSingle(item)}
                      disabled={isCurrentRequesting}
                      className="px-3.5 py-1.5 bg-amber-500 hover:bg-amber-600 active:scale-95 text-slate-900 font-bold rounded-xl text-xs transition shadow-sm disabled:opacity-50 flex items-center gap-1.5 whitespace-nowrap"
                    >
                      {isCurrentRequesting ? (
                        <RefreshCw size={13} className="animate-spin" />
                      ) : (
                        <Sparkles size={13} />
                      )}
                      <span>منح الصلاحية</span>
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {/* Footer Actions */}
        <div className="p-4 bg-slate-50 dark:bg-slate-850 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <button
            onClick={handleGrantAll}
            disabled={isLoading}
            className="flex-1 min-w-[220px] py-3 px-4 bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-600 hover:to-amber-700 text-slate-900 font-black rounded-2xl shadow-lg shadow-amber-500/20 active:scale-98 transition flex items-center justify-center gap-2 text-sm disabled:opacity-50"
          >
            <Sparkles size={16} />
            <span>طلب الموافقة على الصلاحيات واحدة تلو الأخرى</span>
          </button>
          <button
            onClick={onClose}
            className="py-3 px-6 bg-slate-200 dark:bg-slate-800 hover:bg-slate-300 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 font-bold rounded-2xl transition text-sm"
          >
            تم وحفظ
          </button>
        </div>
      </div>
    </div>
  );
};
export default PermissionsModal;
