import React, { useState, useEffect, useRef, useMemo, useCallback } from "react";
import {
  ShoppingCart,
  Store,
  X,
  Save,
  Settings,
  MessageCircle,
  Lock,
  Unlock,
  Mail,
  Eye,
  EyeOff,
  Upload,
  Trash2,
  Loader2,
  Type,
  Shield,
  ShieldOff,
  Bell,
  Smartphone,
  Palette,
  Cloud,
  Clock,
  ExternalLink,
  HelpCircle,
  CheckCircle2,
  Monitor,
  ToggleLeft,
  ToggleRight,
  Link as LinkIcon,
  ClipboardPaste,
  Copy,
  AlertTriangle,
  QrCode,
  Printer,
  Fingerprint,
  ScanFace,
  Command,
  Star,
  Receipt,
  Percent,
  HardDrive,
  Database,
  Archive,
  FileWarning,
  History,
  Check,
  Globe,
  Ruler,
  Scissors,
  FileText,
  Wifi,
  Bluetooth,
  ShieldCheck,
  Activity,
  KeyRound,
  DownloadCloud,
  UploadCloud,
  CalendarDays,
  RefreshCw,
  Home,
  User,
  Plus,
  Trash,
  ChevronDown,
  CloudOff,
  Volume2,
  Sparkles,
  Zap,
  LogOut,
  ChevronUp,
  UserCircle,
  AtSign,
  PieChart,
  Eraser,
  Layers,
  Gauge,
  PackageMinus,
  Wand2,
  Send,
  Play,
  Sliders,
  FileImage,
  Tag,
  Users,
  ScrollText,
  MoreVertical,
  LayoutGrid,
  CornerDownLeft,
  RotateCcw,
  Calendar,
  Search,
  ScanLine as Scan,
  Lightbulb,
  Rocket,
  Cpu,
  XCircle,
  Info,
  Plug,
  MessageSquare,
  Banknote,
  ClipboardList,
  Camera,
  Apple,
} from "lucide-react";
import {
  AppSettings,
  InventoryItem,
  Order,
  SalesRecord,
  OrderStatus,
  AuditLogEntry,
  DriveFile,
  Note,
  Employee,
  Expense,
  Customer,
  AppNotification,
  HeldOrder,
  PaymentMethod,
} from "../types";
import AppearanceSettingsTab from "./AppearanceSettingsTab";
import SoundsSettingsTab from "./SoundsSettingsTab";
import ShortcutsSettingsTab from "./ShortcutsSettingsTab";
import PrintPreviewModal from "./PrintPreviewModal";
import PrintingAndScanningSettings from "./PrintingAndScanningSettings";
import StorageSettingsTab, {
  computeAppStorageStats,
} from "./StorageSettingsTab";
import PlatformUpdatesSettingsTab from "./PlatformUpdatesSettingsTab";
import { BiometricPromptSection } from "./BiometricPromptSection";
import { printDocument, renderHtmlToImage, getPrinters } from "../services/printService";
import {
  isElectron,
  openExternalUrl,
  getNativeBackgroundNotificationsPlugin,
} from "../services/platformService";
import {
  connectWebBluetooth,
  connectWebSerial,
  disconnectDirectPrinter,
  isWebBluetoothSupported,
  isWebSerialSupported,
} from "../services/directPrinterService";
import * as googleDrive from "../services/googleDriveService";
import * as storage from "../services/storageService";
import {
  getBackgroundSyncDiagnostics,
  registerBackgroundSync,
  triggerBackgroundSyncWorkerNow,
  BackgroundSyncDiagnostics,
} from "../services/backgroundSyncService";
import {
  encryptData,
  decryptData,
  normalizeSecurityDigits,
  evaluatePinStrength,
  evaluatePasswordStrength,
  verifyEncryptionRoundTrip,
} from "../services/cryptoService";
import { Clipboard } from "@capacitor/clipboard";
import { Capacitor } from "@capacitor/core";
import { Browser } from "@capacitor/browser";
import { useAppStore } from "../store/useAppStore";
import { db } from "../db/db";
import { formatArabicError } from "../services/errorHelper";
import { useBackButton } from "../hooks/useBackButton";
import { useHorizontalSwipe } from "../hooks/useHorizontalSwipe";
import {
  enrollBiometric,
  unenrollBiometric,
  isBiometricSupported,
  getBiometricInfo,
  authenticateWithFace,
  authenticateWithFingerprint,
  BiometricInfo,
} from "../services/biometricService";
import {
  playSuccess,
  playClick,
  playError,
  playConfirm,
} from "../services/audioService";
import {
  hapticImpact,
  hapticNotificationSuccess,
  hapticNotificationError,
  hapticImpactLight,
  hapticImpactMedium,
  hapticSelectionChanged,
} from "../services/hapticsService";
import * as QRCode from "qrcode";
import {
  testExternalNotification,
  testInternalNotification,
  updateSchedulerFrequency,
  syncAllScheduledNotifications,
  checkAndTriggerWebNotifications,
} from "../services/notificationSchedulerService";
import {
  getPlatformInfo,
  checkPermission,
  requestPermission,
  checkPosHardwarePermissionsSummary,
  PosHardwarePermissionEntry,
  PermissionType,
  PermissionStatusValue,
} from "../services/permissionService";
import {
  applyThemeAndDensity,
  subscribeSystemThemeChanges,
} from "../services/appearanceService";

interface SettingsModalProps {
  isOpen: boolean;
  settings: AppSettings;
  onSave: (settings: AppSettings) => void;
  onInstantSave?: (settings: AppSettings) => void;
  onClose: () => void;
  onCloudStatusChange?: (isConnected: boolean) => void;
  onForceCloudPush: (destructiveOverwrite?: boolean) => void;
  initialTab?: TabType;
  autoExpandManualCloud?: boolean;
  onLiveSettingsChange?: (settings: Partial<AppSettings>) => void;
  onOpenPermissions?: () => void;
  onConnectCloud?: () => Promise<"connected" | "interactive" | "offline" | "cancelled" | void>;
  onOpenCloudHub?: () => void;
}

type TabType =
  | "app"
  | "alerts"
  | "security"
  | "cloud"
  | "shortcuts"
  | "printing"
  | "storage"
  | "sounds"
  | "measurements"
  | "updates"
  | "pos";

const SETTINGS_TAB_ORDER: TabType[] = [
  "app",
  "sounds",
  "printing",
  "storage",
  "shortcuts",
  "alerts",
  "security",
  "cloud",
  "updates",
  "pos",
];

// Define Paper Config for Test Print
const PAPER_CONFIG: Record<
  string,
  { width: string; height: string; isRoll?: boolean }
> = {
  A4: { width: "210mm", height: "297mm" },
  A5: { width: "148mm", height: "210mm" },
  "80mm": { width: "78mm", height: "auto", isRoll: true },
  "58mm": { width: "56mm", height: "auto", isRoll: true },
  "50x30": { width: "50mm", height: "30mm" },
  "40x25": { width: "40mm", height: "25mm" },
  "38x25": { width: "38mm", height: "25mm" },
};

const SettingsModal: React.FC<SettingsModalProps> = ({
  isOpen,
  settings,
  onSave,
  onInstantSave,
  onClose,
  onCloudStatusChange,
  onForceCloudPush,
  initialTab,
  autoExpandManualCloud,
  onLiveSettingsChange,
  onOpenPermissions,
  onConnectCloud,
  onOpenCloudHub,
}) => {
  const [formData, setFormData] = useState<AppSettings>(settings);

  const [showPin, setShowPin] = useState(false);
  const [showBackupKey, setShowBackupKey] = useState(false);
  const [showSecurityAnswer, setShowSecurityAnswer] = useState(false);
  const [deviceBioInfo, setDeviceBioInfo] = useState<BiometricInfo | null>(null);
  const [isTestingCrypto, setIsTestingCrypto] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [activeTab, setActiveTab] = useState<TabType>("app");
  const tabButtonRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  useEffect(() => {
    if (!isOpen) return;
    tabButtonRefs.current[activeTab]?.scrollIntoView({
      behavior: "smooth",
      inline: "center",
      block: "nearest",
    });
  }, [activeTab, isOpen]);

  // Cloud UI States
  const [showManual, setShowManual] = useState(false);
  const [showDevOptions, setShowDevOptions] = useState(false);
  const [isConnected, setIsConnected] = useState(googleDrive.hasToken());
  const [userInfo, setUserInfo] = useState<{
    name?: string;
    email?: string;
    picture?: string;
  } | null>(null);
  const [manualLink, setManualLink] = useState("");
  const [forceGoogleConsent, setForceGoogleConsent] = useState(false);
  const [bgSyncDiagnostics, setBgSyncDiagnostics] = useState<BackgroundSyncDiagnostics | null>(null);
  const [serverHasOAuthSecret, setServerHasOAuthSecret] = useState<boolean>(false);
  const [sessionHealth, setSessionHealth] = useState<googleDrive.CloudSessionHealth | null>(null);
  const [isCloudConnecting, setIsCloudConnecting] = useState(false);
  const [isTestingCloudConn, setIsTestingCloudConn] = useState(false);
  const [isRefreshingSession, setIsRefreshingSession] = useState(false);
  const [selectedCloudPlatform, setSelectedCloudPlatform] = useState<googleDrive.SupportedPlatform>(() =>
    googleDrive.getPlatformDefaultConfig().platform
  );
  const [cloudDiagnosticsResult, setCloudDiagnosticsResult] = useState<any>(null);
  const [cloudTransferProgress, setCloudTransferProgress] = useState<{
    active: boolean;
    progress: number;
    message: string;
    mode: "push" | "pull";
  } | null>(null);
  const [androidBgPerms, setAndroidBgPerms] = useState<{
    batteryOptimizationIgnored: boolean;
    exactAlarmAllowed: boolean;
    notificationsGranted: boolean;
  } | null>(null);
  const [cloudPermEntries, setCloudPermEntries] = useState<
    Array<{ id: PermissionType; label: string; status: PermissionStatusValue }>
  >([]);
  const [requestingCloudPerm, setRequestingCloudPerm] = useState<string | null>(null);
  const [alertPermEntries, setAlertPermEntries] = useState<
    Array<{ id: PermissionType; label: string; status: PermissionStatusValue }>
  >([]);
  const [requestingAlertPerm, setRequestingAlertPerm] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const isDesktopId =
      formData.googleDriveClientId ===
        "1093799974528-9fqdjinp0nm8vdkkm3at3pmetfa39176.apps.googleusercontent.com" ||
      formData.googleDriveClientId ===
        "1024613520156-u8co9qakhv1usca7ab4n24sjo1ckvpsi.apps.googleusercontent.com";
    googleDrive
      .hasClientSecretAvailable(isDesktopId ? "desktop" : "web", formData.googleDriveClientSecret)
      .then(setServerHasOAuthSecret)
      .catch(() => setServerHasOAuthSecret(false));
  }, [isOpen, formData.googleDriveClientId, formData.googleDriveClientSecret]);

  // Cloud UI States

  const [permissionStatus, setPermissionStatus] = useState<string>(() => {
    if (typeof window !== "undefined" && "Notification" in window) {
      return Notification.permission;
    }
    return "default";
  });

  const requestWebNotificationPermission = async () => {
    if (typeof window !== "undefined" && "Notification" in window) {
      try {
        const res = await Notification.requestPermission();
        setPermissionStatus(res);
        return res;
      } catch (err) {
        console.error("Error requesting notification permission:", err);
      }
    }
    return "denied";
  };

  const platformInfo = getPlatformInfo();
  const [alertTestMsg, setAlertTestMsg] = useState<{
    text: string;
    success: boolean;
  } | null>(null);
  const [isTestingAlert, setIsTestingAlert] = useState(false);
  const [isTestingInternalAlert, setIsTestingInternalAlert] = useState(false);

  const handleTestAlertNotification = async () => {
    setIsTestingAlert(true);
    setAlertTestMsg(null);
    playClick();
    try {
      const res = await testExternalNotification();
      setAlertTestMsg({ text: res.message, success: res.success });
      if (res.success) {
        playSuccess();
        hapticNotificationSuccess();
      } else {
        playError();
        hapticNotificationError();
      }
      if (typeof Notification !== "undefined") {
        setPermissionStatus(Notification.permission);
      }
    } catch (e: any) {
      setAlertTestMsg({
        text: `فشل الاختبار: ${e?.message || e}`,
        success: false,
      });
      playError();
      hapticNotificationError();
    } finally {
      setIsTestingAlert(false);
    }
  };

  const handleTestInternalAlertNotification = async () => {
    setIsTestingInternalAlert(true);
    setAlertTestMsg(null);
    playClick();
    hapticImpactLight();
    try {
      const res = await testInternalNotification();
      setAlertTestMsg({ text: res.message, success: res.success });
      if (res.success) {
        hapticNotificationSuccess();
      } else {
        playError();
        hapticNotificationError();
      }
    } catch (e: any) {
      setAlertTestMsg({
        text: `فشل اختبار الإشعار الداخلي: ${e?.message || e}`,
        success: false,
      });
      playError();
      hapticNotificationError();
    } finally {
      setIsTestingInternalAlert(false);
    }
  };

  const repeatUpdateTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [scheduledRepeatCount, setScheduledRepeatCount] = useState<number | null>(null);
  const [isSyncingRepeat, setIsSyncingRepeat] = useState(false);
  const [isScanningAlerts, setIsScanningAlerts] = useState(false);
  const [scanAlertsMsg, setScanAlertsMsg] = useState<{
    text: string;
    success: boolean;
  } | null>(null);
  const [isTestingBgSync, setIsTestingBgSync] = useState(false);
  const [bgNotifPermReady, setBgNotifPermReady] = useState<boolean | null>(null);
  const internalNotifications = useAppStore((s) => s.notifications);

  const activeInternalAlertsStats = useMemo(() => {
    const active = internalNotifications.filter((n) => !n.isDeleted);
    const unread = active.filter((n) => !n.isRead);
    return { total: active.length, unread: unread.length };
  }, [internalNotifications]);

  const handleManualAlertScan = async () => {
    if (isScanningAlerts) return;
    setIsScanningAlerts(true);
    setScanAlertsMsg(null);
    playClick();
    hapticImpactLight();
    try {
      await checkAndTriggerWebNotifications();
      const res = await syncAllScheduledNotifications();
      setScheduledRepeatCount(res.scheduledCount);
      const currentUnread = useAppStore
        .getState()
        .notifications.filter((n) => !n.isDeleted && !n.isRead).length;
      setScanAlertsMsg({
        text: `تم فحص وتحديث التنبيهات بنجاح (${currentUnread} غير مقروء • ${res.scheduledCount} إشعار مجدول)`,
        success: true,
      });
      playSuccess();
      hapticNotificationSuccess();
    } catch (e: any) {
      setScanAlertsMsg({
        text: `تعذر تحديث التنبيهات: ${e?.message || e}`,
        success: false,
      });
      playError();
      hapticNotificationError();
    } finally {
      setIsScanningAlerts(false);
    }
  };

  useEffect(() => {
    return () => {
      if (repeatUpdateTimeoutRef.current) {
        clearTimeout(repeatUpdateTimeoutRef.current);
      }
    };
  }, []);

  const refreshAlertPermissions = useCallback(async () => {
    try {
      const pInfo = getPlatformInfo();
      const targets: Array<{ id: PermissionType; label: string; requiredForReady?: boolean }> =
        pInfo.isNative && pInfo.isAndroid
          ? [
              { id: "android_notifications", label: "إشعارات النظام (POST_NOTIFICATIONS)", requiredForReady: true },
              { id: "android_alarms", label: "المنبه الدقيق للجدولة (Exact Alarms)", requiredForReady: true },
              { id: "android_battery", label: "استثناء توفير البطارية (Unrestricted)", requiredForReady: true },
            ]
          : pInfo.isElectron
          ? [
              { id: "windows_notifications", label: "إشعارات ويندوز (Toast)", requiredForReady: true },
              { id: "windows_background", label: "العمل بصينية النظام عند الإغلاق", requiredForReady: true },
              { id: "windows_alarms_resume", label: "استعادة التنبيهات بعد السكون", requiredForReady: true },
              { id: "windows_autostart", label: "التشغيل التلقائي مع ويندوز", requiredForReady: false },
            ]
          : pInfo.isIos
          ? [
              { id: "ios_pwa_install", label: "تثبيت التطبيق على الشاشة الرئيسية", requiredForReady: true },
              { id: "ios_notifications", label: "إشعارات نظام iOS", requiredForReady: true },
              { id: "ios_background_sync", label: "تحديث الخلفية (Background Modes)", requiredForReady: true },
              { id: "persistent_storage", label: "التخزين الدائم للإعدادات", requiredForReady: false },
            ]
          : [
              { id: "web_notifications", label: "إشعارات المتصفح الفورية", requiredForReady: true },
              { id: "web_periodic_notifications", label: "المزامنة الدورية بالخلفية (PWA)", requiredForReady: true },
              { id: "persistent_storage", label: "التخزين الدائم (Storage Persist)", requiredForReady: false },
            ];

      const resolved = await Promise.all(
        targets.map(async (t) => ({
          id: t.id,
          label: t.label,
          status: await checkPermission(t.id),
          requiredForReady: t.requiredForReady !== false,
        }))
      );
      setAlertPermEntries(resolved.map(({ id, label, status }) => ({ id, label, status })));
      setBgNotifPermReady(
        resolved
          .filter((r) => r.requiredForReady)
          .every((r) => r.status === "granted")
      );
    } catch {
      setBgNotifPermReady(null);
    }
  }, []);

  useEffect(() => {
    if (isOpen && activeTab === "alerts") {
      syncAllScheduledNotifications()
        .then((res) => setScheduledRepeatCount(res.scheduledCount))
        .catch(() => {});

      void refreshAlertPermissions();

      const onAlertTabFocus = () => {
        if (document.visibilityState === "visible") {
          void refreshAlertPermissions();
        }
      };
      window.addEventListener("focus", onAlertTabFocus);
      document.addEventListener("visibilitychange", onAlertTabFocus);
      return () => {
        window.removeEventListener("focus", onAlertTabFocus);
        document.removeEventListener("visibilitychange", onAlertTabFocus);
      };
    }
    if (isOpen && activeTab === "pos") {
      void checkPosHardwarePermissionsSummary()
        .then((summary) => setPosPermEntries(summary.entries))
        .catch(() => {});
    }
  }, [isOpen, activeTab, refreshAlertPermissions]);

  const [posPermEntries, setPosPermEntries] = useState<PosHardwarePermissionEntry[]>([]);
  const [requestingPosPerm, setRequestingPosPerm] = useState<string | null>(null);

  const commitRepeatInterval = async (val: number) => {
    setIsSyncingRepeat(true);
    try {
      updateSchedulerFrequency(val);
      if (onLiveSettingsChange) {
        onLiveSettingsChange({
          reminderInterval: val,
          repeatIntervalHours: val,
        });
      }
      const res = await syncAllScheduledNotifications(val);
      setScheduledRepeatCount(res.scheduledCount);
    } finally {
      setIsSyncingRepeat(false);
    }
  };

  const handleUpdateRepeatInterval = (hours: number, immediate = false) => {
    const val = Math.max(1, Math.min(48, Math.round(hours)));
    setFormData((prev) => ({
      ...prev,
      reminderInterval: val,
      repeatIntervalHours: val,
    }));

    if (repeatUpdateTimeoutRef.current) {
      clearTimeout(repeatUpdateTimeoutRef.current);
      repeatUpdateTimeoutRef.current = null;
    }

    if (immediate) {
      void commitRepeatInterval(val);
    } else {
      repeatUpdateTimeoutRef.current = setTimeout(() => {
        repeatUpdateTimeoutRef.current = null;
        void commitRepeatInterval(val);
      }, 150);
    }
  };

  const handleTestBackgroundSilentSync = async () => {
    if (!isConnected) {
      showDialog({
        title: "الحساب السحابي غير مرتبط",
        message: "يرجى ربط حساب Google Drive أولاً لتجربة المزامنة الصامتة في الخلفية مع شريط التحميل.",
        variant: "info",
      });
      return;
    }
    setIsTestingBgSync(true);
    playClick(formData);
    hapticImpactLight();
    try {
      if (
        Capacitor.getPlatform() === "web" &&
        !isElectron() &&
        typeof window !== "undefined" &&
        "Notification" in window &&
        Notification.permission === "default"
      ) {
        await requestWebNotificationPermission();
      }

      const updatedSettings = {
        ...formData,
        showSyncProgressNotification: true,
      };
      if (formData.showSyncProgressNotification === false) {
        setFormData(updatedSettings);
        onInstantSave?.(updatedSettings);
      }

      const st = useAppStore.getState();
      const snapshotJson = JSON.stringify({
        orders: st.orders,
        notes: st.notes,
        employees: st.employees,
        inventory: st.inventory,
        expenses: st.expenses,
        sales: st.sales,
        customers: st.customers,
        notifications: st.notifications,
        heldOrders: st.heldOrders,
        galleryItems: st.galleryItems,
        settings: updatedSettings,
        lastUpdated: new Date().toISOString(),
      });

      let triggered = false;
      if (!isElectron()) {
        triggered = await triggerBackgroundSyncWorkerNow(snapshotJson, false, true);
      }

      if (!triggered) {
        onForceCloudPush(false);
      }

      getBackgroundSyncDiagnostics()
        .then((diag) => setBgSyncDiagnostics(diag))
        .catch(() => {});

      playSuccess(updatedSettings);
      hapticNotificationSuccess();
      showDialog({
        title: "بدأت المزامنة الصامتة في الخلفية 🔄",
        message: isElectron()
          ? "بدأت المزامنة الصامتة الآن! سيظهر شريط التحميل على أيقونة التطبيق في شريط مهام ويندوز وإشعار بالنتيجة في إشعارات النظام."
          : Capacitor.isNativePlatform()
          ? "تم إرسال مهمة المزامنة الصامتة الفورية لنظام أندرويد! سيظهر إشعار مع شريط تحميل حي (15% ← 100%) في شريط الإشعارات حتى لو أغلقت التطبيق الآن."
          : "تم إرسال مهمة المزامنة الصامتة لخدمة الخلفية (Service Worker)! سيظهر إشعار مع شريط تحميل متجدد في النظام بمجرد تنفيذ المهمة حتى عند إغلاق الصفحة.",
        variant: "success",
      });
    } catch (err: any) {
      playError(formData);
      showDialog({
        title: "تعذر تشغيل المزامنة الصامتة",
        message: err?.message || "حدث خطأ أثناء جدولة مهمة المزامنة بالخلفية.",
        variant: "danger",
      });
    } finally {
      setIsTestingBgSync(false);
    }
  };

  // System & Available Printers
  const [systemPrinters, setSystemPrinters] = useState<{ name: string; displayName: string }[]>([]);
  const [isLoadingPrinters, setIsLoadingPrinters] = useState(false);

  const fetchPrinters = async () => {
    setIsLoadingPrinters(true);
    try {
      const list = await getPrinters();
      setSystemPrinters(list || []);
    } catch (e) {
      console.error("Failed to fetch system printers:", e);
    } finally {
      setIsLoadingPrinters(false);
    }
  };

  // Auto-detect printers when entering printing tab, and biometric info when entering security tab
  useEffect(() => {
    if (isOpen && activeTab === "printing" && systemPrinters.length === 0) {
      getPrinters().then((list) => {
        if (list && list.length > 0) {
          setSystemPrinters(list);
        }
      }).catch(() => {});
    }
    if (isOpen && activeTab === "security") {
      getBiometricInfo().then(setDeviceBioInfo).catch(() => {});
    }
  }, [isOpen, activeTab, systemPrinters.length]);

  // Auto-check and restore cloud session when modal opens
  useEffect(() => {
    if (isOpen) {
      if (!googleDrive.hasToken()) {
        googleDrive.restoreSession().then((restored) => {
          if (restored) {
            setIsConnected(true);
            onCloudStatusChange?.(true);
          }
        }).catch(() => {});
      } else {
        setIsConnected(true);
      }
    }
  }, [isOpen, onCloudStatusChange]);

  // Handle active tab and manual cloud expansion from parent props
  useEffect(() => {
    if (isOpen) {
      if (initialTab) {
        setActiveTab(initialTab);
      } else {
        setActiveTab("app");
      }
      
      if (autoExpandManualCloud) {
        setShowManual(true);
      }
    }
  }, [isOpen, initialTab, autoExpandManualCloud]);

  useEffect(() => {
    const handleAuthSuccess = async () => {
      setIsConnected(true);
      onCloudStatusChange?.(true);
      try {
        const info = await googleDrive.getUserInfo();
        if (info) {
          setUserInfo(info);
          setFormData((prev) => {
            const updated = {
              ...prev,
              googleDriveConnectedUser: {
                name: info.name,
                email: info.email,
                picture: info.picture,
                connectedAt: new Date().toISOString(),
              },
            };
            onInstantSave?.(updated);
            return updated;
          });
        }
      } catch (err) {
        console.error("Could not fetch user info after deep link auth", err);
      }
      getBackgroundSyncDiagnostics()
        .then((diag) => setBgSyncDiagnostics(diag))
        .catch(() => {});
    };

    const refreshCloudTabState = async () => {
      if (activeTab !== "cloud") return;
      getBackgroundSyncDiagnostics()
        .then((diag) => setBgSyncDiagnostics(diag))
        .catch(() => {});
      googleDrive
        .getSessionHealth()
        .then((h) => setSessionHealth(h))
        .catch(() => {});
      const nativeBg = getNativeBackgroundNotificationsPlugin();
      if (nativeBg?.checkBackgroundPermissions) {
        nativeBg
          .checkBackgroundPermissions()
          .then((perms) => setAndroidBgPerms(perms))
          .catch(() => {});
      }
      if (typeof window !== "undefined" && "Notification" in window) {
        setPermissionStatus(Notification.permission);
      }

      const pInfo = getPlatformInfo();
      const targets: Array<{ id: PermissionType; label: string }> =
        pInfo.isNative && pInfo.isAndroid
          ? [
              { id: "android_notifications", label: "إشعارات النظام (POST_NOTIFICATIONS)" },
              { id: "android_battery", label: "استثناء البطارية للخلفية" },
              { id: "android_alarms", label: "المنبه الدقيق للجدولة" },
              { id: "cloud_sync", label: "حزمة المزامنة الدائمة" },
            ]
          : pInfo.isElectron
          ? [
              { id: "windows_notifications", label: "إشعارات ويندوز (Toast)" },
              { id: "windows_background", label: "العمل بصينية النظام عند الإغلاق" },
              { id: "windows_alarms_resume", label: "استئناف المزامنة بعد السكون" },
              { id: "windows_autostart", label: "بدء التشغيل التلقائي" },
            ]
          : pInfo.isIos
          ? [
              { id: "ios_notifications", label: "إشعارات نظام iOS" },
              { id: "ios_background_sync", label: "تحديث الخلفية (Background Modes)" },
              { id: "persistent_storage", label: "التخزين الدائم" },
              { id: "cloud_sync", label: "المزامنة السحابية عند الإغلاق" },
            ]
          : [
              { id: "web_notifications", label: "إشعارات المتصفح لشريط التقدم" },
              { id: "persistent_storage", label: "التخزين الدائم (Storage Persist)" },
              { id: "web_periodic_notifications", label: "المزامنة الدورية بالخلفية" },
              { id: "cloud_sync", label: "المزامنة الحية وعامل الخدمة" },
            ];

      try {
        const resolved = await Promise.all(
          targets.map(async (t) => ({
            ...t,
            status: await checkPermission(t.id),
          }))
        );
        setCloudPermEntries(resolved);
      } catch {}
    };

    if (activeTab === "cloud") {
      void refreshCloudTabState();
    }

    const onCloudTabFocus = () => {
      if (activeTab === "cloud" && document.visibilityState === "visible") {
        void refreshCloudTabState();
      }
    };

    const unsubConn = googleDrive.subscribeConnectionState((connected) => {
      setIsConnected(connected);
    });
    const onSwMessage = (ev: MessageEvent) => {
      if (
        ev.data?.type === "BACKGROUND_SYNC_PROGRESS" ||
        ev.data?.type === "BACKGROUND_CLOUD_SYNC_DONE"
      ) {
        getBackgroundSyncDiagnostics()
          .then((diag) => setBgSyncDiagnostics(diag))
          .catch(() => {});
      }
    };
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.addEventListener("message", onSwMessage);
    }

    window.addEventListener("focus", onCloudTabFocus);
    document.addEventListener("visibilitychange", onCloudTabFocus);
    window.addEventListener('google-auth-success', handleAuthSuccess);
    return () => {
      unsubConn();
      if ("serviceWorker" in navigator) {
        navigator.serviceWorker.removeEventListener("message", onSwMessage);
      }
      window.removeEventListener("focus", onCloudTabFocus);
      document.removeEventListener("visibilitychange", onCloudTabFocus);
      window.removeEventListener('google-auth-success', handleAuthSuccess);
    };
  }, [onCloudStatusChange, onInstantSave, activeTab]);

  const [searchInv, setSearchInv] = useState("");

  // Audit Log State
  const [showAuditLogs, setShowAuditLogs] = useState(false);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);

  // Snapshot State
  const [isCreatingSnapshot, setIsCreatingSnapshot] = useState(false);
  const [isPushing, setIsPushing] = useState(false);
  const [isPulling, setIsPulling] = useState(false);

  // Cloud Browser State
  const [showCloudBrowser, setShowCloudBrowser] = useState(false);
  const [cloudFiles, setCloudFiles] = useState<DriveFile[]>([]);
  const [isLoadingFiles, setIsLoadingFiles] = useState(false);

  // Cloud Browser Delete State
  const [isDeletingFileId, setIsDeletingFileId] = useState<string | null>(null);

  // New state for local PIN verification modal
  const [verifyPinForReset, setVerifyPinForReset] = useState(false);
  const [pinInput, setPinInput] = useState("");
  const [pinError, setPinError] = useState(false);

  // Print Preview States
  const [showPrintPreview, setShowPrintPreview] = useState(false);
  const [printContent, setPrintContent] = useState("");
  const [printTitle, setPrintTitle] = useState("");
  const [printFormat, setPrintFormat] = useState<any>("58mm");

  // Barcode & Scanner Live Test State
  const [testBarcodeScanInput, setTestBarcodeScanInput] = useState("");
  const [lastScannedCode, setLastScannedCode] = useState<string | null>(null);
  const [scanTestSuccess, setScanTestSuccess] = useState(false);

  // Printer List
  const [printers, setPrinters] = useState<
    { name: string; displayName: string }[]
  >([]);

  // Shortcuts Recording State (managed inside ShortcutsSettingsTab)
  const [isRecordingShortcut, setIsRecordingShortcut] = useState(false);

  const {
    inventory,
    updateInventory,
    orders,
    sales,
    customers,
    notes,
    employees,
    expenses,
    notifications,
    heldOrders,
    galleryItems,
    loadAllData,
    showDialog,
    hideDialog,
    addOrder,
    updateOrder,
  } = useAppStore();

  const hasData = useMemo(() => {
    return (
      orders.length > 0 ||
      inventory.length > 0 ||
      sales.length > 0 ||
      employees.length > 0 ||
      customers.length > 0 ||
      notes.length > 0 ||
      expenses.length > 0 ||
      galleryItems.length > 0
    );
  }, [orders, inventory, sales, employees, customers, notes, expenses, galleryItems]);

  const handleMeasurementLabelChange = (key: string, label: string) => {
    setFormData((prev) => ({
      ...prev,
      customMeasurementLabels: {
        ...(prev.customMeasurementLabels || {}),
        [key]: label,
      },
    }));
  };

  // --- Auto-Paste & Connect Logic ---
  useEffect(() => {
    const checkClipboardOnFocus = async () => {
      // Only run if manual link section is visible
      if (!showManual || !isOpen || activeTab !== "cloud") return;

      try {
        let text = "";
        if (Capacitor.isNativePlatform()) {
          const { value } = await Clipboard.read();
          text = value || "";
        } else {
          try {
            text = await navigator.clipboard.readText();
          } catch (e) {}
        }

        // Check if clipboard contains a valid Google Auth indicator
        if (
          text &&
          (text.includes("code=") || text.includes("access_token="))
        ) {
          // Prevent loop if already pasted
          if (text === manualLink) return;

          setManualLink(text);

          // Auto-Trigger Connection
          setIsProcessing(true);
          const success = await googleDrive.handleManualUrlToken(text);
          setIsProcessing(false);

          if (success) {
            setIsConnected(true);
            setManualLink("");
            const info = await googleDrive.getUserInfo().catch(() => null);
            if (info) {
              setUserInfo(info);
              setFormData((prev) => {
                const updated = {
                  ...prev,
                  googleDriveConnectedUser: {
                    name: info.name,
                    email: info.email,
                    picture: info.picture,
                    connectedAt: new Date().toISOString(),
                  },
                };
                onInstantSave?.(updated);
                return updated;
              });
            }
            googleDrive.getSessionHealth().then(setSessionHealth).catch(() => {});
            getBackgroundSyncDiagnostics().then(setBgSyncDiagnostics).catch(() => {});
            if (navigator.onLine) {
              googleDrive.listBackups().then(setCloudFiles).catch(() => {});
            }
            window.dispatchEvent(new CustomEvent("google-auth-success"));
            onCloudStatusChange?.(true);
            showDialog({
              title: "تم الربط تلقائياً",
              message: "تم اكتشاف الرابط في الحافظة والربط بنجاح!",
              variant: "success",
            });
            setShowManual(false); // Close wizard
          }
        }
      } catch (e) {
        console.error("Auto-paste failed", e);
      }
    };

    window.addEventListener("focus", checkClipboardOnFocus);
    const handleVisibility = () => {
      if (document.visibilityState === "visible") checkClipboardOnFocus();
    };
    document.addEventListener("visibilitychange", handleVisibility);

    return () => {
      window.removeEventListener("focus", checkClipboardOnFocus);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, [
    showManual,
    isOpen,
    activeTab,
    manualLink,
    onCloudStatusChange,
    onInstantSave,
    showDialog,
  ]);

  useEffect(() => {
    if (isOpen && (activeTab === "cloud" || activeTab === "updates")) {
      const initCloudTab = async () => {
        let connected = googleDrive.hasToken();
        if (!connected) {
          const restored = await googleDrive.restoreSession();
          connected = restored || (await googleDrive.hasPersistentSession());
        }
        setIsConnected(connected);
        googleDrive.getSessionHealth().then(setSessionHealth).catch(() => {});

        if (connected && activeTab === "cloud") {
          if (navigator.onLine) {
            googleDrive
              .getUserInfo()
              .then((info) => {
                setUserInfo(info);
                if (info) {
                  setFormData((prev) => {
                    if (
                      prev.googleDriveConnectedUser &&
                      prev.googleDriveConnectedUser.email === info.email &&
                      prev.googleDriveConnectedUser.name === info.name
                    ) {
                      return prev;
                    }
                    const updated = {
                      ...prev,
                      googleDriveConnectedUser: {
                        name: info.name,
                        email: info.email,
                        picture: info.picture,
                        connectedAt:
                          prev.googleDriveConnectedUser?.connectedAt ||
                          new Date().toISOString(),
                      },
                    };
                    onInstantSave?.(updated);
                    return updated;
                  });
                }
              })
              .catch(async (err) => {
                if (err && err.message === "Token expired") {
                  console.warn("Skipped getting user info: Token expired");
                } else {
                  console.error("Error getting user info:", err);
                }
                const [hasRf, persistent] = await Promise.all([
                  googleDrive.hasRefreshToken(),
                  googleDrive.hasPersistentSession(),
                ]);
                if (!googleDrive.hasToken() && !hasRf && !persistent) {
                  setIsConnected(false);
                  onCloudStatusChange?.(false);
                }
              });

            // Auto-load cloud backups in the background for instant display
            setIsLoadingFiles(true);
            googleDrive
              .listBackups()
              .then(setCloudFiles)
              .catch(async (err) => {
                if (err && err.message === "Token expired") {
                  console.warn("Skipped auto-loading backups list: Token expired");
                } else {
                  console.error("Error auto-loading backups list:", err);
                }
                const [hasRf, persistent] = await Promise.all([
                  googleDrive.hasRefreshToken(),
                  googleDrive.hasPersistentSession(),
                ]);
                if (!googleDrive.hasToken() && !hasRf && !persistent) {
                  setIsConnected(false);
                  onCloudStatusChange?.(false);
                }
              })
              .finally(() => setIsLoadingFiles(false));
          } else {
            setIsLoadingFiles(false);
          }
        } else if (!connected) {
          setUserInfo(null);
          setCloudFiles([]);
        }
      };

      initCloudTab();
    }
  }, [isOpen, activeTab, isConnected, onCloudStatusChange, onInstantSave]);

  // Load Printers
  useEffect(() => {
    getPrinters().then(setPrinters);
  }, []);

  // --- Back Button Logic (strict LIFO order: base -> sub-tab -> overlays -> PIN dialog) ---
  const isSettingsSubTab = activeTab !== (initialTab || "app");

  const handleClose = () => {
    // Revert unsaved theme or density preview changes
    if (
      formData.theme !== settings.theme ||
      formData.uiDensity !== settings.uiDensity
    ) {
      applyThemeAndDensity(settings.theme, settings.uiDensity);
    }
    onClose();
  };

  useBackButton(handleClose, isOpen);
  useBackButton(() => {
    setActiveTab(initialTab || "app");
  }, isOpen && isSettingsSubTab && !isRecordingShortcut);
  useBackButton(() => setShowManual(false), isOpen && showManual);
  useBackButton(() => setShowAuditLogs(false), isOpen && showAuditLogs);
  useBackButton(() => setShowCloudBrowser(false), isOpen && showCloudBrowser);
  useBackButton(
    () => {
      setVerifyPinForReset(false);
      setPinInput("");
      setPinError(false);
    },
    isOpen && verifyPinForReset,
    40
  );

  useEffect(() => {
    if (!isOpen) return;
    const handleGlobalKeys = (e: KeyboardEvent) => {
      const isDialogOpen = useAppStore.getState().dialog.isOpen;
      if (isDialogOpen || isRecordingShortcut) return;

      if (e.key === "Escape") {
        if (verifyPinForReset) {
          setVerifyPinForReset(false);
          setPinInput("");
          setPinError(false);
        } else if (showCloudBrowser) {
          setShowCloudBrowser(false);
        } else if (showAuditLogs) {
          setShowAuditLogs(false);
        } else if (showManual) {
          setShowManual(false);
        } else if (isSettingsSubTab) {
          setActiveTab(initialTab || "app");
        } else {
          if (
            formData.theme !== settings.theme ||
            formData.uiDensity !== settings.uiDensity
          ) {
            applyThemeAndDensity(settings.theme, settings.uiDensity);
          }
          onClose();
        }
      } else if (e.key === "Enter" && !e.shiftKey) {
        const target = e.target as HTMLElement;
        if (target.tagName !== "TEXTAREA") {
          e.preventDefault();
          onSave(formData);
          onClose();
        }
      }
    };
    window.addEventListener("keydown", handleGlobalKeys);
    return () => window.removeEventListener("keydown", handleGlobalKeys);
  }, [
    isOpen,
    formData,
    isRecordingShortcut,
    verifyPinForReset,
    showCloudBrowser,
    showAuditLogs,
    showManual,
    isSettingsSubTab,
    initialTab,
    settings.theme,
    settings.uiDensity,
    onClose,
    onSave
  ]);

  const handleInputKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter") {
      e.preventDefault();
      onSave(formData);
    }
  };

  useEffect(() => {
    if (isOpen) {
      setFormData(settings);
      // Do not override activeTab here; it's handled in the top useEffect
      document.getElementById("settings-scroll-area")?.scrollTo(0, 0);
    }
  }, [isOpen]); // Only reload settings when modal opens to prevent overwriting mid-edit

  useEffect(() => {
    if (!isOpen) return;
    applyThemeAndDensity(formData.theme, formData.uiDensity);
    return subscribeSystemThemeChanges(formData.theme, () => {
      applyThemeAndDensity(formData.theme, formData.uiDensity);
    });
  }, [isOpen, formData.theme, formData.uiDensity]);

  const handlePasteLink = async () => {
    try {
      const text = Capacitor.isNativePlatform()
        ? (await Clipboard.read()).value || ""
        : await navigator.clipboard.readText();
      if (text) setManualLink(text);
      else
        showDialog({
          title: "فارغ",
          message: "الحافظة فارغة.",
          variant: "info",
        });
    } catch (err) {
      showDialog({
        title: "خطأ",
        message: "لم يتمكن التطبيق من الوصول للحافظة تلقائياً.",
        variant: "danger",
      });
    }
  };

  const handleManualConnect = async () => {
    if (!manualLink.trim())
      return showDialog({
        title: "تنبيه",
        message: "الرجاء إدخال الرابط أو الرمز أولاً.",
        variant: "info",
      });
    setIsProcessing(true);
    const success = await googleDrive.handleManualUrlToken(manualLink);
    setIsProcessing(false);
    if (success) {
      setIsConnected(true);
      setManualLink("");
      onCloudStatusChange?.(true);
      try {
        const info = await googleDrive.getUserInfo();
        if (info) {
          setUserInfo(info);
          setFormData((prev) => {
            const updatedFormData = {
              ...prev,
              googleDriveConnectedUser: {
                name: info.name,
                email: info.email,
                picture: info.picture,
                connectedAt: new Date().toISOString(),
              },
            };
            onInstantSave?.(updatedFormData);
            return updatedFormData;
          });
        }
      } catch (err: any) {
        if (err && err.message === "Token expired") {
          console.warn("Could not fetch user info: Token expired");
        } else {
          console.error("Could not fetch user info", err);
        }
      }
      googleDrive.getSessionHealth().then(setSessionHealth).catch(() => {});
      getBackgroundSyncDiagnostics().then(setBgSyncDiagnostics).catch(() => {});
      if (navigator.onLine) {
        googleDrive.listBackups().then(setCloudFiles).catch(() => {});
      }
      window.dispatchEvent(new CustomEvent("google-auth-success"));
      playSuccess();
      hapticNotificationSuccess();
      showDialog({
        title: "نجاح",
        message: "تم الربط بنجاح ومزامنة بياناتك سحابياً!",
        variant: "success",
      });
      setShowManual(false);
    } else {
      const reason = googleDrive.getLastAuthError();
      showDialog({
        title: "خطأ",
        message: reason
          ? formatArabicError(reason, "الرابط غير صالح.")
          : "الرابط غير صالح أو انتهت صلاحية الرمز.",
        variant: "danger",
      });
    }
  };

  // --- Accurate Storage Stats (shared by Storage & Cloud tabs; zero image double-counting) ---
  const localStorageStats = useMemo(
    () =>
      computeAppStorageStats({
        orders,
        sales,
        inventory,
        customers,
        notes,
        expenses,
        employees,
        notifications,
        heldOrders,
        galleryItems,
        settings,
      }),
    [
      orders,
      sales,
      inventory,
      customers,
      notes,
      expenses,
      employees,
      notifications,
      heldOrders,
      galleryItems,
      settings,
    ]
  );

  const handleQuickCloudConnect = async () => {
    if (isCloudConnecting || isProcessing) return;
    playClick(formData);
    hapticImpactLight();

    if (!navigator.onLine) {
      showDialog({
        title: "لا يوجد اتصال بالإنترنت",
        message: "يرجى التحقق من اتصال الشبكة قبل محاولة ربط حساب Google Drive.",
        variant: "info",
      });
      return;
    }

    setIsCloudConnecting(true);
    try {
      if (onConnectCloud) {
        const status = await onConnectCloud();
        if (status === "offline") {
          showDialog({
            title: "تعذر الاتصال",
            message: "لا يتوفر اتصال بالإنترنت حالياً لإتمام الربط.",
            variant: "info",
          });
          return;
        }
        if (status === "interactive") {
          setShowManual(true);
          setTimeout(() => {
            document
              .getElementById("manual-connection-wizard")
              ?.scrollIntoView({ behavior: "smooth", block: "center" });
          }, 120);
          return;
        }
        if (status === "connected" || googleDrive.hasToken()) {
          setIsConnected(true);
          googleDrive.getUserInfo().then((info) => {
            if (info) setUserInfo(info);
          }).catch(() => {});
          googleDrive.getSessionHealth().then(setSessionHealth).catch(() => {});
          getBackgroundSyncDiagnostics().then(setBgSyncDiagnostics).catch(() => {});
          googleDrive.listBackups().then(setCloudFiles).catch(() => {});
          return;
        }
      } else {
        googleDrive.setConfig(
          formData.googleDriveClientId || "",
          "",
          formData.googleDriveClientSecret || "",
          formData.googleDriveRedirectUri || "",
          formData.googleDriveProxyUrl || ""
        );
        try {
          await googleDrive.handleAuthClick(
            formData.googleDriveConnectedUser?.email || undefined,
            { forceConsent: true }
          );
          if (googleDrive.hasToken()) {
            setIsConnected(true);
            onCloudStatusChange?.(true);
            window.dispatchEvent(new CustomEvent("google-auth-success"));
            const info = await googleDrive.getUserInfo().catch(() => null);
            if (info) {
              setUserInfo(info);
              setFormData((prev) => {
                const updated = {
                  ...prev,
                  googleDriveConnectedUser: {
                    name: info.name,
                    email: info.email,
                    picture: info.picture,
                    connectedAt: new Date().toISOString(),
                  },
                };
                onInstantSave?.(updated);
                return updated;
              });
            }
            googleDrive.getSessionHealth().then(setSessionHealth).catch(() => {});
            getBackgroundSyncDiagnostics().then(setBgSyncDiagnostics).catch(() => {});
            googleDrive.listBackups().then(setCloudFiles).catch(() => {});
            playSuccess();
            hapticNotificationSuccess();
            showDialog({
              title: "تم الربط السحابي بنجاح ✨",
              message: "تم ربط حسابك في Google Drive وتفعيل المزامنة التلقائية.",
              variant: "success",
            });
            return;
          }
        } catch (authErr: any) {
          if (
            authErr === "INTERACTIVE_SYSTEM_BROWSER" ||
            authErr === "Bypass_Native_For_Custom_Dynamic_Flow" ||
            authErr?.message === "INTERACTIVE_SYSTEM_BROWSER"
          ) {
            setShowManual(true);
            setTimeout(() => {
              document
                .getElementById("manual-connection-wizard")
                ?.scrollIntoView({ behavior: "smooth", block: "center" });
            }, 120);
            return;
          }
          throw authErr;
        }
      }

      // Fallback prompt to open manual wizard if popup blocked or cancelled
      setShowManual(true);
      setTimeout(() => {
        document
          .getElementById("manual-connection-wizard")
          ?.scrollIntoView({ behavior: "smooth", block: "center" });
      }, 120);
    } catch (e: any) {
      playError();
      showDialog({
        title: "تعذر إكمال الربط المباشر",
        message: formatArabicError(e, "يمكنك استخدام خيار الربط اليدوي بالرمز أدناه كبديل مضمون."),
        variant: "danger",
      });
      setShowManual(true);
    } finally {
      setIsCloudConnecting(false);
    }
  };

  const handleQuickTestCloud = async () => {
    if (isTestingCloudConn) return;
    setIsTestingCloudConn(true);
    playClick(formData);
    try {
      const res = await googleDrive.testCloudConnection();
      setCloudDiagnosticsResult(res);
      if (res.connected) {
        setIsConnected(true);
        if (res.user) setUserInfo(res.user);
        googleDrive.getSessionHealth().then(setSessionHealth).catch(() => {});
        hapticNotificationSuccess();
      } else {
        hapticNotificationError();
      }
      showDialog({
        title: res.connected ? "فحص السحابة: متصل بنجاح" : "فحص السحابة: غير متصل",
        message: `• حالة الاتصال: ${res.connected ? "✅ نشط ومعتمد" : "❌ غير متصل"}\n• صلاحية Google Drive: ${res.driveAccess ? "✅ جاهزة ومفعلة" : "⚠️ لم يتم التحقق"}\n• صلاحية Gmail: ${res.gmailAccess ? "✅ جاهزة ومفعلة" : "⚠️ بحاجة لربط"}\n• المستخدم: ${res.user?.email || userInfo?.email || formData.googleDriveConnectedUser?.email || "غير مسجل"}`,
        variant: res.connected ? "success" : "info",
      });
    } catch (err: any) {
      setCloudDiagnosticsResult({
        connected: false,
        error: formatArabicError(err, "تعذر إجراء فحص الاتصال بالسحابة."),
      });
      showDialog({
        title: "خطأ في الفحص",
        message: formatArabicError(err, "تعذر إجراء فحص الاتصال بالسحابة."),
        variant: "danger",
      });
    } finally {
      setIsTestingCloudConn(false);
    }
  };

  const handleRefreshCloudSession = async () => {
    if (isRefreshingSession) return;
    setIsRefreshingSession(true);
    playClick(formData);
    try {
      await googleDrive.restoreSession(true);
      const [health, diag, info] = await Promise.all([
        googleDrive.getSessionHealth().catch(() => null),
        getBackgroundSyncDiagnostics().catch(() => null),
        googleDrive.hasToken() ? googleDrive.getUserInfo().catch(() => null) : Promise.resolve(null),
      ]);
      if (health) setSessionHealth(health);
      if (diag) setBgSyncDiagnostics(diag);
      if (info?.email) setUserInfo(info);
      if (health?.hasAccessToken) {
        setIsConnected(true);
        playSuccess();
        hapticNotificationSuccess();
      }
      showDialog({
        title: health?.hasAccessToken ? "تم تحديث الجلسة السحابية" : "فحص حالة الجلسة",
        message: health?.hasAccessToken
          ? "تم التحقق وتجديد صلاحية الجلسة السحابية بنجاح."
          : "تعذر تجديد الجلسة تلقائياً. إذا استمر التعذر يرجى إعادة ربط الحساب.",
        variant: health?.hasAccessToken ? "success" : "info",
      });
    } catch (err: any) {
      showDialog({
        title: "تعذر تحديث الجلسة",
        message: formatArabicError(err, "حدث خطأ أثناء محاولة تحديث الجلسة السحابية."),
        variant: "danger",
      });
    } finally {
      setIsRefreshingSession(false);
    }
  };

  const handleDisconnect = async () => {
    showDialog({
      title: "تأكيد الفصل",
      message:
        "هل تريد بالتأكيد فصل حسابك في Google Drive؟ سيؤدي ذلك إلى تعطيل المزامنة حتى تقوم بالربط مرة أخرى.",
      variant: "danger",
      confirmText: "فصل",
      onConfirm: async () => {
        setIsProcessing(true);
        try {
          await googleDrive.signOut();
          setIsConnected(false);
          setUserInfo(null);
          setCloudFiles([]);
          setSessionHealth(null);
          try {
            localStorage.removeItem("last_auto_sync");
          } catch {}
          setFormData((prev) => {
            const updatedFormData = {
              ...prev,
              googleDriveConnectedUser: undefined,
            };
            onInstantSave?.(updatedFormData);
            return updatedFormData;
          });
          onCloudStatusChange?.(false);
          getBackgroundSyncDiagnostics().then(setBgSyncDiagnostics).catch(() => {});
          showDialog({
            title: "تم الفصل",
            message: "تم فصل الحساب بنجاح.",
            variant: "success",
          });
        } catch (e: any) {
          showDialog({
            title: "تعذر فصل الحساب",
            message: formatArabicError(e, "فشل فصل الحساب السحابي. يرجى المحاولة مرة أخرى."),
            variant: "danger",
          });
        } finally {
          setIsProcessing(false);
        }
      },
    });
  };

  const handleFactoryReset = async () => {
    setVerifyPinForReset(true);
  };

  const proceedWithFactoryResetConfirmation = () => {
    setVerifyPinForReset(false);
    setPinInput("");
    setPinError(false);
    showDialog({
      title: "تأكيد نهائي",
      message:
        "هل أنت متأكد من حذف جميع البيانات والذاكرة المؤقتة؟\nلا يمكن التراجع عن هذا الإجراء!",
      variant: "danger",
      confirmText: "نعم، حذف الكل",
      onConfirm: async () => {
        setIsProcessing(true);
        try {
          await Promise.all([
            db.orders.clear(),
            db.notes.clear(),
            db.employees.clear(),
            db.inventory.clear(),
            db.expenses.clear(),
            db.sales.clear(),
            db.heldOrders.clear(),
            db.customers.clear(),
            db.notifications.clear(),
            db.galleryItems.clear(),
            db.settings.clear(),
          ]);
          localStorage.clear();
          if (typeof caches !== "undefined" && typeof caches.keys === "function") {
            const keys = await caches.keys();
            await Promise.all(keys.map((k) => caches.delete(k).catch(() => false)));
          }
          showDialog({
            title: "نجاح",
            message:
              "تم إعادة ضبط المصنع بنجاح.\nسيتم إعادة تشغيل التطبيق الآن...",
            variant: "success",
            showCancel: false,
            onConfirm: () => {
              document.body.style.pointerEvents = "none";
              setTimeout(() => {
                window.location.reload();
              }, 400);
            },
          });
        } catch {
          showDialog({
            title: "خطأ",
            message: "حدث خطأ أثناء عملية المسح.",
            variant: "danger",
          });
        } finally {
          setIsProcessing(false);
        }
      },
    });
  };

  const handleBiometricResetSuccess = () => {
    playSuccess();
    hapticNotificationSuccess();
    proceedWithFactoryResetConfirmation();
  };

  const handlePinForResetSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (
      normalizeSecurityDigits(pinInput) ===
      normalizeSecurityDigits(settings.pin)
    ) {
      playSuccess();
      hapticNotificationSuccess();
      proceedWithFactoryResetConfirmation();
    } else {
      playError();
      hapticNotificationError();
      setPinError(true);
      setPinInput("");
      setTimeout(() => setPinError(false), 500);
    }
  };

  const handleOpenAuditLog = () => {
    setAuditLogs(storage.getAuditLogs());
    setShowAuditLogs(true);
  };

  const handleDeleteBackup = async (fileId: string, filename: string) => {
    playConfirm();
    showDialog({
      title: "حذف نسخة احتياطية من السحابة",
      message: `هل أنت متأكد من رغبتك في حذف النسخة الاحتياطية "${filename}" نهائياً من حساب Google Drive الخاص بك؟ لا يمكن التراجع عن هذا الإجراء.`,
      variant: "danger",
      confirmText: "حذف نهائي",
      onConfirm: async () => {
        setIsDeletingFileId(fileId);
        try {
          const success = await googleDrive.deleteBackup(fileId);
          if (success) {
            playSuccess();
            hapticNotificationSuccess();
            showDialog({
              title: "تم الحذف",
              message: "تم حذف الملف الاحتياطي بنجاح من جذوره السحابية.",
              variant: "success",
            });
            setCloudFiles((prev) => prev.filter((f) => f.id !== fileId));
            storage.logActivity("BACKUP", `حذف نسخة سحابية: ${filename}`);
          } else {
            throw new Error("فشل الرد من الخادم");
          }
        } catch (e: any) {
          playError();
          hapticNotificationError();
          showDialog({
            title: "فشل الحذف",
            message: formatArabicError(e, "تعذر إكمال عملية حذف الملف السحابي."),
            variant: "danger",
          });
        } finally {
          setIsDeletingFileId(null);
        }
      },
    });
  };

  const handleCreateSnapshot = async () => {
    playConfirm();
    hapticImpactLight();
    showDialog({
      title: "إنشاء نقطة استعادة جديدة",
      message:
        "سيتم إنشاء نقطة استعادة مستقلة مؤرخة ومحفوظة بالساعة والتاريخ في Google Drive كملف احتياطي فريد.",
      variant: "info",
      confirmText: "إنشاء الآن",
      onConfirm: async () => {
        setIsCreatingSnapshot(true);
        try {
          const rawData = JSON.stringify({
            version: 4,
            orders,
            notes,
            employees,
            inventory,
            expenses,
            sales,
            customers,
            notifications,
            heldOrders,
            galleryItems,
            settings: formData,
            timestamp: new Date(),
          });
          let finalData = rawData;
          const currentPrefix = (formData.appName?.trim() || "Andrew").replace(/[^\w\u0600-\u06FF\s-]/g, '_').trim() || "Andrew";
          let filename = `${currentPrefix}_Backup_${
            new Date().toISOString().split("T")[0]
          }_${Date.now().toString().slice(-6)}.json`;
          if (formData.enableBackupEncryption && formData.backupEncryptionKey) {
            finalData = await encryptData(
              rawData,
              formData.backupEncryptionKey
            );
            filename = `${currentPrefix}_Backup_Encrypted_${
              new Date().toISOString().split("T")[0]
            }_${Date.now().toString().slice(-6)}.txt`;
          }
          await googleDrive.uploadFileToDrive(finalData, filename);
          playSuccess();
          hapticNotificationSuccess();
          showDialog({
            title: "تم الحفظ بنجاح",
            message: `تم تسجيل وحفظ نقطة استعادة سحابية جديدة باسم: ${filename}`,
            variant: "success",
          });
          storage.logActivity(
            "BACKUP",
            `إنشاء نقطة استعادة سحابية: ${filename}`
          );
          // Refresh list of files
          try {
            const files = await googleDrive.listBackups();
            setCloudFiles(files);
          } catch (e) {}
        } catch (e: any) {
          playError();
          hapticNotificationError();
          showDialog({
            title: "فشل حفظ النسخة",
            message: formatArabicError(e, "فشل إنشاء نقطة الاستعادة السحابية."),
            variant: "danger",
          });
        } finally {
          setIsCreatingSnapshot(false);
        }
      },
    });
  };

  const handleListBackups = async () => {
    playClick();
    setIsLoadingFiles(true);
    setShowCloudBrowser(true);
    try {
      const files = await googleDrive.listBackups();
      setCloudFiles(files);
      playSuccess();
    } catch (e: any) {
      playError();
      showDialog({
        title: "فشل الاتصال بالسحابة",
        message: formatArabicError(e, "فشل الاتصال بـ Google Drive وجلب النسخ الاحتياطية."),
        variant: "danger",
      });
      setShowCloudBrowser(false);
    } finally {
      setIsLoadingFiles(false);
    }
  };

  const mergeAndRestore = async (parsedData: any, fileId: string) => {
    const cur = useAppStore.getState();
    const merged = storage.mergeDatasets(
      cur.orders,
      cur.notes,
      cur.employees,
      parsedData,
      cur.inventory,
      cur.expenses,
      cur.sales,
      cur.customers,
      cur.notifications,
      cur.heldOrders,
      cur.settings,
      cur.galleryItems
    );

    const stateUpdate: any = { ...merged };
    if (!stateUpdate.settings) delete stateUpdate.settings;
    useAppStore.setState(stateUpdate);

    await Promise.all([
      storage.saveOrders(merged.orders),
      storage.saveNotes(merged.notes),
      storage.saveEmployees(merged.employees),
      storage.saveInventory(merged.inventory),
      storage.saveExpenses(merged.expenses),
      storage.saveSales(merged.sales),
      storage.saveCustomers(merged.customers),
      storage.saveNotifications(merged.notifications),
      storage.saveHeldOrders(merged.heldOrders),
      storage.saveGalleryItems(merged.galleryItems),
      merged.settings
        ? Promise.all([
            storage.saveSettings(merged.settings),
            db.settings.put(merged.settings, 1).catch(() => {}),
          ])
        : Promise.resolve(),
    ]);

    if (merged.settings) {
      setFormData(merged.settings);
    }
    try {
      localStorage.setItem("last_auto_sync", String(Date.now()));
    } catch {}

    storage.logActivity(
      "RESTORE",
      `استعادة نسخة احتياطية من السحابة: ${fileId}`
    );
    playSuccess();
    hapticNotificationSuccess();
    showDialog({
      title: "نجاح",
      message: "تمت استعادة البيانات بنجاح بنظام الدمج الذكي!",
      variant: "success",
    });
    setShowCloudBrowser(false);
  };

  const handleRestoreFile = async (file: DriveFile) => {
    playConfirm();
    showDialog({
      title: "استعادة نسخة",
      message: `كيف ترغب في استعادة النسخة "${file.name}"؟\n\n1. استبدال بالكامل: مسح بيانات الجهاز الحالية وتنزيل النسخة بالكامل.\n2. دمج: إضافة البيانات الجديدة فقط دون مسح الحالي.`,
      variant: "info",
      confirmText: "استبدال بالكامل",
      neutralText: "دمج البيانات",
      onConfirm: () => executeRestore(false),
      onNeutral: () => executeRestore(true),
    });

    const executeRestore = async (isMerge: boolean) => {
      try {
        showDialog({
          title: "جاري التحميل...",
          message: "يرجى الانتظار...",
          variant: "info",
          showCancel: false,
        });
        const content = await googleDrive.downloadFile(file.id);
        hideDialog();
        let parsedData;
        if (content.startsWith("ENC:") || file.name.includes("Encrypted")) {
          showDialog({
            title: "النسخة مشفرة",
            message: "يرجى إدخال كلمة مرور فك التشفير:",
            inputType: "password",
            confirmText: "فك التشفير",
            onConfirm: async (password) => {
              if (!password) return;
              try {
                const decrypted = await decryptData(content, password);
                parsedData = JSON.parse(decrypted);
                if (isMerge) {
                  await mergeAndRestore(parsedData, file.id);
                } else {
                  await overwriteLocalData(parsedData);
                }
              } catch (e: any) {
                showDialog({
                  title: "فشل فك التشفير",
                  message: formatArabicError(e, "كلمة مرور فك التشفير غير صحيحة أو الملف تالف."),
                  variant: "danger",
                });
              }
            },
          });
        } else {
          parsedData = JSON.parse(content);
          if (isMerge) {
            await mergeAndRestore(parsedData, file.id);
          } else {
            await overwriteLocalData(parsedData);
          }
        }
      } catch (e: any) {
        showDialog({
          title: "فشل الاستعادة",
          message: formatArabicError(e, "فشل استعادة النسخة الاحتياطية."),
          variant: "danger",
        });
      }
    };
  };

  const executePush = async (destructiveOverwrite: boolean) => {
    setIsPushing(true);
    setIsProcessing(true);
    setCloudTransferProgress({
      active: true,
      progress: 8,
      message: destructiveOverwrite
        ? "جاري تجهيز النسخة المحلية للاستبدال الكامل..."
        : "جاري قراءة السحابة ودمج البيانات ثنائياً (حماية بيانات الإصدار القديم)...",
      mode: "push",
    });
    try {
      const curState = useAppStore.getState();
      const baseSettings = curState.settings || formData;
      let dataToExport: any = {
        version: 4,
        orders: curState.orders,
        notes: curState.notes,
        employees: curState.employees,
        inventory: curState.inventory,
        expenses: curState.expenses,
        sales: curState.sales,
        customers: curState.customers,
        notifications: curState.notifications,
        heldOrders: curState.heldOrders,
        galleryItems: curState.galleryItems,
        settings: baseSettings,
        timestamp: new Date(),
      };

      if (!destructiveOverwrite) {
        const cloudStr = await googleDrive.getFileFromDrive((pct, msg) => {
          setCloudTransferProgress({
            active: true,
            progress: Math.max(10, Math.min(45, Math.round(10 + pct * 0.35))),
            message: msg || "جاري تحميل نسخة السحابة للمقارنة والدمج...",
            mode: "push",
          });
        });

        let cloudData: any = {};
        if (cloudStr) {
          const trimmed = cloudStr.trim();
          if (trimmed.startsWith("ENC:")) {
            const key = (formData.backupEncryptionKey || baseSettings.backupEncryptionKey)?.trim();
            if (!key) {
              throw new Error("النسخة السحابية مشفرة؛ أدخل مفتاح التشفير أولاً ليتم الدمج دون فقدان البيانات.");
            }
            const dec = await decryptData(trimmed, key);
            cloudData = JSON.parse(dec);
          } else {
            cloudData = JSON.parse(trimmed);
          }
        }

        const liveNow = useAppStore.getState();
        const merged = storage.mergeDatasets(
          liveNow.orders,
          liveNow.notes,
          liveNow.employees,
          cloudData,
          liveNow.inventory,
          liveNow.expenses,
          liveNow.sales,
          liveNow.customers,
          liveNow.notifications,
          liveNow.heldOrders,
          liveNow.settings || baseSettings,
          liveNow.galleryItems
        );

        useAppStore.setState({
          orders: merged.orders,
          notes: merged.notes,
          employees: merged.employees,
          inventory: merged.inventory,
          expenses: merged.expenses,
          sales: merged.sales,
          customers: merged.customers,
          notifications: merged.notifications,
          heldOrders: merged.heldOrders,
          galleryItems: merged.galleryItems,
          ...(merged.settings ? { settings: merged.settings } : {}),
        });
        await Promise.all([
          storage.saveOrders(merged.orders),
          storage.saveNotes(merged.notes),
          storage.saveEmployees(merged.employees),
          storage.saveInventory(merged.inventory),
          storage.saveExpenses(merged.expenses),
          storage.saveSales(merged.sales),
          storage.saveCustomers(merged.customers),
          storage.saveNotifications(merged.notifications),
          storage.saveHeldOrders(merged.heldOrders),
          storage.saveGalleryItems(merged.galleryItems),
        ]);
        if (merged.settings) {
          storage.saveSettings(merged.settings);
          await db.settings.put(merged.settings, 1).catch(() => {});
          setFormData(merged.settings);
        }

        dataToExport = {
          version: 4,
          ...merged,
          timestamp: new Date(),
        };
      }

      const rawData = JSON.stringify(dataToExport);
      let finalData = rawData;
      if (formData.enableBackupEncryption && formData.backupEncryptionKey) {
        finalData = await encryptData(
          rawData,
          formData.backupEncryptionKey
        );
      }

      await googleDrive.uploadFileToDrive(finalData, undefined, (pct, msg) => {
        const mapped = destructiveOverwrite
          ? Math.max(15, Math.min(98, Math.round(pct)))
          : Math.max(50, Math.min(98, Math.round(50 + pct * 0.48)));
        setCloudTransferProgress({
          active: true,
          progress: mapped,
          message: msg || "جاري رفع النسخة على دفعات ذكية (مقاومة لبطء الشبكة)...",
          mode: "push",
        });
      });
      setCloudTransferProgress({
        active: true,
        progress: 100,
        message: "اكتملت المزامنة وحفظ البيانات على Google Drive!",
        mode: "push",
      });
      try {
        localStorage.setItem("last_auto_sync", String(Date.now()));
      } catch {}
      playSuccess();
      hapticNotificationSuccess();
      showDialog({
        title: "تمت المزامنة بنجاح ✨",
        message: destructiveOverwrite
          ? "تم استبدال النسخة الرئيسية على سحابة Google Drive بنجاح."
          : "تم دمج بيانات هذا الجهاز مع نسخة السحابة وحفظ تعديلات الإصدارين بنجاح دون حذف أي بيانات!",
        variant: "success",
      });
      try {
        const files = await googleDrive.listBackups();
        setCloudFiles(files);
      } catch (e) {}
    } catch (e: any) {
      playError();
      hapticNotificationError();
      showDialog({
        title: "فشل التحديث السحابي",
        message: formatArabicError(e, "فشل رفع البيانات إلى السحابة."),
        variant: "danger",
      });
    } finally {
      setIsPushing(false);
      setIsProcessing(false);
      setTimeout(() => setCloudTransferProgress(null), 900);
    }
  };

  const handleForcePush = async () => {
    playConfirm();
    hapticImpactMedium();
    if (!hasData) {
      await executePush(false);
      return;
    }
    showDialog({
      title: "مزامنة ودفع البيانات للسحاب",
      message:
        "اختر طريقة الرفع إلى Google Drive:\n\n1. دمج ذكي ورفع (الموصى به): يحافظ على الطلبات والبيانات الجديدة المضافة من الإصدار القديم ويدمجها مع هذا الجهاز بأمان.\n2. استبدال قسري كامل: يمسح بيانات السحابة ويستبدلها ببيانات هذا الجهاز فقط.",
      variant: "info",
      confirmText: "دمج ذكي ورفع للسحاب",
      neutralText: "استبدال قسري كامل",
      onConfirm: () => executePush(false),
      onNeutral: () => executePush(true),
    });
  };

  const handleForcePull = async () => {
    playConfirm();
    hapticImpactMedium();
    showDialog({
      title: "استيراد البيانات السحابية",
      message:
        "سيتم سحب بيانات النسخة الرئيسية من السحابة. كيف ترغب في تطبيقها على الجهاز الحالي؟\n\n1. دمج ذكي (الموصى به): يحافظ على بيانات جهازك ويضيف ويحدث البيانات السحابية والإصدار القديم دون مسح.\n2. استبدال بالكامل: مسح بيانات الجهاز الحالية وتنزيل بيانات السحابة.",
      variant: "info",
      confirmText: "دمج ذكي للبيانات",
      neutralText: "استبدال بالكامل",
      onConfirm: () => executePull(true),
      onNeutral: () => executePull(false),
    });

    const executePull = async (isMerge: boolean) => {
      setIsPulling(true);
      setIsProcessing(true);
      setCloudTransferProgress({
        active: true,
        progress: 10,
        message: "جاري الاتصال وسحب البيانات من Google Drive (دفعات مجزأة للشبكات البطيئة)...",
        mode: "pull",
      });
      let isEncrypted = false;
      try {
        const content = await googleDrive.getFileFromDrive((pct, msg) => {
          setCloudTransferProgress({
            active: true,
            progress: Math.max(12, Math.min(92, Math.round(12 + pct * 0.8))),
            message: msg || "جاري استلام حزم النسخة السحابية...",
            mode: "pull",
          });
        });
        if (!content)
          throw new Error(
            "لم يتم العثور على أي نسخة احتياطية في حسابك السحابي"
          );
        let parsedData;
        if (content.startsWith("ENC:")) {
          isEncrypted = true;
          showDialog({
            title: "النسخة مشفرة بسريّة",
            message: "أدخل كلمة مرور فك التشفير للنسخة السحابية المحددة:",
            inputType: "password",
            confirmText: "فك التشفير والمتابعة",
            onConfirm: async (password) => {
              if (!password) {
                setIsPulling(false);
                setIsProcessing(false);
                setCloudTransferProgress(null);
                return;
              }
              try {
                const decrypted = await decryptData(content, password);
                parsedData = JSON.parse(decrypted);
                setCloudTransferProgress({
                  active: true,
                  progress: 96,
                  message: isMerge ? "جاري دمج البيانات..." : "جاري الاستعادة...",
                  mode: "pull",
                });
                if (isMerge) {
                  await mergeAndRestore(parsedData, "CloudSync");
                } else {
                  await overwriteLocalData(parsedData);
                }
              } catch (e: any) {
                playError();
                hapticNotificationError();
                showDialog({
                  title: "خطأ فك التشفير",
                  message: formatArabicError(e, "فشل فك تشفير النسخة. تأكد من صحة كلمة المرور."),
                  variant: "danger",
                });
              } finally {
                setIsPulling(false);
                setIsProcessing(false);
                setTimeout(() => setCloudTransferProgress(null), 800);
              }
            },
            onCancel: () => {
              setIsPulling(false);
              setIsProcessing(false);
              setCloudTransferProgress(null);
            },
          });
        } else {
          parsedData = JSON.parse(content);
          setCloudTransferProgress({
            active: true,
            progress: 96,
            message: isMerge ? "جاري دمج البيانات مع الجهاز..." : "جاري تطبيق النسخة السحابية...",
            mode: "pull",
          });
          if (isMerge) {
            await mergeAndRestore(parsedData, "CloudSync");
          } else {
            await overwriteLocalData(parsedData);
          }
        }
      } catch (e: any) {
        playError();
        hapticNotificationError();
        showDialog({
          title: "فشل التحميل السحابي",
          message: formatArabicError(e, "فشل سحب النسخة السحابية."),
          variant: "danger",
        });
      } finally {
        if (!isEncrypted) {
          setIsPulling(false);
          setIsProcessing(false);
          setTimeout(() => setCloudTransferProgress(null), 800);
        }
      }
    };
  };

  const overwriteLocalData = async (parsedData: any) => {
    const sanitized = storage.sanitizeDataset(parsedData);
    await Promise.all([
      storage.saveOrders(sanitized.orders),
      storage.saveNotes(sanitized.notes),
      storage.saveEmployees(sanitized.employees),
      storage.saveInventory(sanitized.inventory),
      storage.saveExpenses(sanitized.expenses),
      storage.saveSales(sanitized.sales),
      storage.saveCustomers(sanitized.customers),
      storage.saveNotifications(sanitized.notifications),
      storage.saveHeldOrders(sanitized.heldOrders),
      storage.saveGalleryItems(sanitized.galleryItems),
    ]);
    let nextSettings: AppSettings | null = null;
    if (sanitized.settings) {
      const curSettings = useAppStore.getState().settings || formData;
      nextSettings = {
        ...curSettings,
        ...sanitized.settings,
        ...(curSettings.googleDriveConnectedUser && !sanitized.settings.googleDriveConnectedUser
          ? { googleDriveConnectedUser: curSettings.googleDriveConnectedUser }
          : {}),
      };
      storage.saveSettings(nextSettings);
      await db.settings.put(nextSettings, 1).catch(() => {});
      setFormData(nextSettings);
    }
    useAppStore.setState({
      orders: sanitized.orders,
      notes: sanitized.notes,
      employees: sanitized.employees,
      inventory: sanitized.inventory,
      expenses: sanitized.expenses,
      sales: sanitized.sales,
      customers: sanitized.customers,
      notifications: sanitized.notifications,
      heldOrders: sanitized.heldOrders,
      galleryItems: sanitized.galleryItems,
      ...(nextSettings ? { settings: nextSettings } : {}),
    });
    try {
      localStorage.setItem("last_auto_sync", String(Date.now()));
    } catch {}
    await loadAllData(true);
    storage.logActivity("RESTORE", "استعادة نسخة احتياطية واستبدال البيانات المحلية بالكامل");
    playSuccess(formData);
    hapticNotificationSuccess();
    showDialog({
      title: "نجاح",
      message: "تم سحب البيانات واستبدال المحلي بنجاح.",
      variant: "success",
      showCancel: false,
      onConfirm: () => {
        hideDialog();
      },
    });
  };

  const switchSettingsTabByStep = (step: 1 | -1) => {
    const idx = SETTINGS_TAB_ORDER.indexOf(activeTab);
    if (idx === -1) return;
    const nextIdx = idx + step;
    if (nextIdx < 0 || nextIdx >= SETTINGS_TAB_ORDER.length) return;
    const nextTab = SETTINGS_TAB_ORDER[nextIdx];
    playClick(formData);
    hapticSelectionChanged();
    setActiveTab(nextTab);
    setTimeout(() => {
      document
        .getElementById("settings-scroll-area")
        ?.scrollTo({ top: 0, behavior: "smooth" });
    }, 10);
  };

  const settingsSwipeHandlers = useHorizontalSwipe({
    onNext: () => switchSettingsTabByStep(1),
    onPrev: () => switchSettingsTabByStep(-1),
    enabled:
      isOpen &&
      !verifyPinForReset &&
      !showCloudBrowser &&
      !showAuditLogs &&
      !showPrintPreview,
    isRtl: true,
  });

  if (!isOpen) return null;

  const tabs = [
    { id: "app", label: "المظهر", icon: Palette },
    { id: "sounds", label: "الأصوات", icon: Volume2 },
    { id: "printing", label: "الطباعة", icon: Printer },
    { id: "storage", label: "التخزين", icon: HardDrive },
    { id: "shortcuts", label: "الاختصارات", icon: Zap },
    { id: "alerts", label: "التنبيهات", icon: Bell },
    { id: "security", label: "الأمان", icon: Shield },
    { id: "cloud", label: "السحاب", icon: Cloud },
    { id: "updates", label: "التحديثات والبناء", icon: Rocket },
    { id: "pos", label: "المخزن والكاشير", icon: Store },
  ];

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center md:p-6 bg-black/60 backdrop-blur-sm animate-fade-in">
      <div className="w-full h-full md:h-[85vh] md:max-w-6xl bg-white dark:bg-slate-900 flex flex-col overflow-hidden shadow-2xl relative md:rounded-3xl">
        {/* Unified Header */}
        <div className="bg-slate-900 text-white p-4 pt-[calc(1rem+env(safe-area-inset-top))] md:pt-4 flex justify-between items-center shrink-0">
          <div className="flex items-center gap-3">
            <div className="p-2 bg-slate-800 rounded-xl text-amber-500">
              <Settings size={24} />
            </div>
            <div>
              <h2 className="font-bold text-lg">إعدادات التطبيق</h2>
              <p className="text-xs text-slate-400">
                تخصيص النظام، الأمان، والنسخ الاحتياطي
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {onOpenPermissions && (
              <button
                type="button"
                onClick={() => {
                  playClick(formData);
                  hapticImpactLight();
                  onOpenPermissions();
                }}
                className="flex items-center gap-1.5 px-3 py-1.5 bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 rounded-xl text-xs font-bold transition border border-amber-500/30 shadow-xs active:scale-95"
                title="صلاحيات وأذونات النظام (الكاميرا، الإشعارات، البلوتوث، التخزين)"
              >
                <ShieldCheck size={16} className="text-amber-400" />
                <span className="hidden sm:inline">أذونات النظام</span>
              </button>
            )}
            <button
              onClick={handleClose}
              className="p-2 hover:bg-white/10 rounded-full transition text-slate-300 hover:text-white"
            >
              <X size={24} />
            </button>
          </div>
        </div>

        {/* Layout Wrapper */}
        <div className="flex-1 flex flex-col md:flex-row overflow-hidden">
          {/* Sidebar (Tabs) */}
          <div className="bg-slate-50 dark:bg-slate-950 border-b md:border-b-0 md:border-l border-slate-200 dark:border-slate-800 md:w-64 shrink-0 flex flex-col justify-between">
            {/* Tabs List */}
            <div className="overflow-x-auto md:overflow-y-auto max-md:no-scrollbar md:custom-scrollbar flex-1 w-full">
              <div className="flex md:flex-col w-full p-1 md:p-0">
                {tabs.map((tab) => {
                  const isActive = activeTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      ref={(el) => {
                        tabButtonRefs.current[tab.id] = el;
                      }}
                      onClick={() => {
                        playClick();
                        setActiveTab(tab.id as TabType);
                        setTimeout(
                          () =>
                            document
                              .getElementById("settings-scroll-area")
                              ?.scrollTo({ top: 0, behavior: "smooth" }),
                          10
                        );
                      }}
                      className={`
                                flex-1 md:flex-none flex items-center gap-3 py-3 px-4 md:py-4 md:px-6 text-sm font-bold transition-all whitespace-nowrap md:justify-start
                                ${
                                  isActive
                                    ? "bg-white dark:bg-slate-900 text-amber-600 dark:text-amber-500 shadow-sm md:shadow-none md:border-r-4 md:border-amber-500"
                                    : "text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-900"
                                }
                            `}
                    >
                      <tab.icon size={18} />
                      <span>{tab.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Desktop Save Button (Moved from footer) */}
            <div className="hidden md:block p-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 shrink-0">
              <button
                onClick={() => onSave(formData)}
                disabled={isProcessing}
                className="w-full py-3 bg-amber-600 hover:bg-amber-700 text-white rounded-xl font-bold text-sm shadow-lg shadow-amber-600/20 transition flex items-center justify-center gap-2 active:scale-95 disabled:opacity-70 disabled:cursor-not-allowed"
              >
                {isProcessing ? (
                  <Loader2 className="animate-spin" size={18} />
                ) : (
                  <Save size={18} />
                )}
                {isProcessing ? "جاري.." : "حفظ التعديلات"}
              </button>
            </div>
          </div>

          {/* Main Content Area */}
          <div
            id="settings-scroll-area"
            onTouchStart={settingsSwipeHandlers.onTouchStart}
            onTouchMove={settingsSwipeHandlers.onTouchMove}
            onTouchEnd={settingsSwipeHandlers.onTouchEnd}
            className="flex-1 overflow-y-auto p-4 md:p-8 bg-slate-50/50 dark:bg-slate-900 relative touch-pan-y"
          >
            {/* RE-DESIGNED APP APPEARANCE TAB */}
            {activeTab === "app" && (
              <AppearanceSettingsTab
                formData={formData}
                setFormData={setFormData}
                isProcessing={isProcessing}
                setIsProcessing={setIsProcessing}
                onLiveSettingsChange={onLiveSettingsChange}
                onOpenPermissions={onOpenPermissions}
              />
            )}

            {/* SOUNDS & HAPTICS TAB */}
            {activeTab === "sounds" && (
              <SoundsSettingsTab
                formData={formData}
                setFormData={setFormData}
                onLiveSettingsChange={onLiveSettingsChange}
              />
            )}

            {activeTab === "printing" && (
              <PrintingAndScanningSettings
                formData={formData}
                setFormData={setFormData}
                onLiveSettingsChange={onLiveSettingsChange}
                systemPrinters={systemPrinters}
                isLoadingPrinters={isLoadingPrinters}
                fetchPrinters={fetchPrinters}
              />
            )}

            {activeTab === "storage" && (
              <StorageSettingsTab
                formData={formData}
                setFormData={setFormData}
                localStorageStats={localStorageStats}
                hasData={hasData}
                onLiveSettingsChange={onLiveSettingsChange}
                onInstantSave={onInstantSave}
                onForceCloudPush={onForceCloudPush}
                onFactoryReset={handleFactoryReset}
                mergeAndRestore={mergeAndRestore}
                overwriteLocalData={overwriteLocalData}
              />
            )}

            {/* SHORTCUTS TAB (Cross-platform Quick Shortcuts; Computer Keyboard Shortcuts hidden on Mobile) */}
            {activeTab === "shortcuts" && (
              <ShortcutsSettingsTab
                formData={formData}
                setFormData={setFormData}
                onLiveSettingsChange={onLiveSettingsChange}
                onRecordingStateChange={setIsRecordingShortcut}
              />
            )}

            {/* ... [SOUNDS TAB Logic - Unchanged] ... */}
            {activeTab === "alerts" && (
              <div className="space-y-6 animate-fade-in max-w-3xl mx-auto">
                {/* --- SECTION 1: WHATSAPP INTEGRATION --- */}
                <div className="bg-white dark:bg-slate-800 rounded-3xl border border-slate-200 dark:border-slate-700 shadow-sm overflow-hidden">
                  <div className="p-5 bg-amber-50 dark:bg-amber-900/10 border-b border-amber-100 dark:border-amber-900/30">
                    <div className="flex justify-between items-center">
                      <div className="flex items-center gap-3">
                        <MessageCircle
                          size={24}
                          className="text-amber-600 dark:text-amber-500 shrink-0"
                        />
                        <div>
                          <h3 className="font-bold text-lg text-slate-800 dark:text-white">
                            التواصل التلقائي (واتساب)
                          </h3>
                          <p className="text-xs text-slate-500 dark:text-slate-400">
                            إرسال رسائل جاهزة للعملاء عند تغيير حالة الطلب
                          </p>
                        </div>
                      </div>
                      <button
                        onClick={() =>
                          setFormData({
                            ...formData,
                            enableWhatsApp: !formData.enableWhatsApp,
                          })
                        }
                        className={`flex items-center gap-2 px-4 py-2 rounded-full text-xs font-bold transition-all shadow-sm ${
                          formData.enableWhatsApp
                            ? "bg-amber-500 text-white"
                            : "bg-slate-200 dark:bg-slate-700 text-slate-500"
                        }`}
                      >
                        {formData.enableWhatsApp ? (
                          <ToggleRight size={20} />
                        ) : (
                          <ToggleLeft size={20} />
                        )}
                        {formData.enableWhatsApp ? "مفعل" : "معطل"}
                      </button>
                    </div>
                  </div>

                  {formData.enableWhatsApp && (
                    <div className="p-6 space-y-6 animate-slide-down">
                      {/* Template Editor */}
                      <div>
                        <label className="text-xs font-bold text-slate-500 dark:text-slate-400 mb-2 flex items-center gap-2">
                          <Wand2 size={14} className="text-amber-500" /> قالب
                          الرسالة (عند الإنتهاء)
                        </label>
                        <div className="relative group">
                          <textarea
                            rows={4}
                            value={formData.whatsappTemplate}
                            onChange={(e) =>
                              setFormData({
                                ...formData,
                                whatsappTemplate: e.target.value,
                              })
                            }
                            className="w-full p-4 bg-slate-50 dark:bg-slate-900 border-2 border-slate-200 dark:border-slate-800 rounded-2xl outline-none focus:border-amber-500 focus:bg-white dark:focus:bg-slate-800 transition-all text-sm leading-relaxed text-slate-800 dark:text-white resize-none"
                            placeholder="نص الرسالة التلقائية..."
                          />
                          <div className="absolute bottom-3 left-3 flex gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                            <button
                              onClick={() => {
                                setFormData({
                                  ...formData,
                                  whatsappTemplate: "",
                                });
                              }}
                              className="p-1.5 bg-slate-200 dark:bg-slate-700 hover:bg-red-100 hover:text-red-500 rounded-lg text-xs"
                              title="مسح"
                            >
                              <Trash2 size={12} />
                            </button>
                          </div>
                        </div>

                        {/* Variable Chips */}
                        <div className="flex flex-wrap gap-2 mt-3">
                          {[
                            { label: "اسم العميل", var: "{name}" },
                            { label: "رقم الطلب", var: "{id}" },
                            { label: "نوع الطلب", var: "{type}" },
                            { label: "اسم المحل", var: "{appName}" },
                          ].map((chip) => (
                            <button
                              key={chip.var}
                              onClick={() =>
                                setFormData({
                                  ...formData,
                                  whatsappTemplate:
                                    (formData.whatsappTemplate || "") +
                                    " " +
                                    chip.var,
                                })
                              }
                              className="px-3 py-1.5 bg-amber-50 dark:bg-amber-900/20 text-amber-700 dark:text-amber-400 border border-amber-200 dark:border-amber-800 rounded-lg text-[10px] font-bold hover:bg-amber-100 transition active:scale-95"
                            >
                              {chip.label}{" "}
                              <span className="opacity-50 font-mono ml-1">
                                {chip.var}
                              </span>
                            </button>
                          ))}
                        </div>
                      </div>

                      {/* Test Button */}
                      <button
                        onClick={() => {
                          const text = formData.whatsappTemplate
                            ? formData.whatsappTemplate
                                .replace(/{name}/g, "تجربة")
                                .replace(/{id}/g, "0000")
                                .replace(/{type}/g, "تجربة")
                                .replace(
                                  /{appName}/g,
                                  formData.appName || "أندرو"
                                )
                            : "";
                          const url = `https://wa.me/?text=${encodeURIComponent(
                            text
                          )}`;
                          void openExternalUrl(url);
                        }}
                        className="w-full py-3 bg-slate-100 dark:bg-slate-800 hover:bg-amber-50 dark:hover:bg-amber-900/20 text-slate-600 hover:text-amber-600 dark:text-slate-300 dark:hover:text-amber-400 rounded-xl font-bold text-sm flex items-center justify-center gap-2 transition border border-dashed border-slate-300 dark:border-slate-700 hover:border-amber-400"
                      >
                        <Send size={16} /> تجربة الإرسال
                      </button>
                    </div>
                  )}
                </div>

                {/* Web/PWA Notification Permission Requester */}
                {Capacitor.getPlatform() === "web" && typeof window !== "undefined" && "Notification" in window && (
                  <div className="bg-white dark:bg-slate-800 p-5 rounded-3xl border border-slate-200 dark:border-slate-700 shadow-sm flex flex-col sm:flex-row items-center justify-between gap-4 animate-fade-in">
                    <div className="text-right">
                      <div className="flex items-center gap-2 mb-1">
                        <span className={`w-2.5 h-2.5 rounded-full ${permissionStatus === "granted" ? "bg-green-500 animate-pulse" : permissionStatus === "denied" ? "bg-red-500" : "bg-amber-500 animate-pulse"}`} />
                        <h4 className="font-bold text-slate-800 dark:text-white text-sm">
                          إشعارات المتصفح والـ PWA
                        </h4>
                      </div>
                      <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed font-medium">
                        {permissionStatus === "granted" 
                          ? "الإشعارات مفعلة ونشطة بالكامل على جهازك لتنبيهك فوراً!" 
                          : permissionStatus === "denied" 
                          ? "تنبيه: قمت بحظر الإشعارات من متصفحك. يرجى تفعيلها من إعدادات الموقع لتلقي التنبيهات." 
                          : "قم بتمكين إشعارات المتصفح لتلقي تنبيهات ومواعيد العمل ونواقص المواد مباشرة على هاتفك أو حاسوبك."}
                      </p>
                    </div>
                    {permissionStatus === "default" && (
                      <button
                        onClick={async () => {
                          playClick();
                          hapticImpactLight();
                          const granted = await requestWebNotificationPermission();
                          setPermissionStatus(Notification.permission);
                        }}
                        className="px-5 py-2.5 bg-amber-500 hover:bg-amber-600 text-slate-900 font-bold rounded-xl text-xs transition duration-300 hover:scale-[1.03] shrink-0 whitespace-nowrap"
                      >
                        تمكين الإشعارات الآن
                      </button>
                    )}
                  </div>
                )}

                {/* --- SECTION 2: SYSTEM ALERTS --- */}
                <div className="bg-white dark:bg-slate-800 rounded-3xl border border-slate-200 dark:border-slate-700 shadow-sm overflow-hidden">
                  <div className="p-5 bg-amber-50 dark:bg-amber-900/10 border-b border-amber-100 dark:border-amber-900/30 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <div className="p-1 text-amber-600 dark:text-amber-500">
                        <Bell size={24} />
                      </div>
                      <div>
                        <h3 className="font-bold text-lg text-slate-800 dark:text-white">
                          إعدادات التنبيهات (الداخلية والخارجية)
                        </h3>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          التحكم الموحد في أيام التذكير، وتوقيت البدء، وتكرار الإشعارات الداخلية والخارجية •{" "}
                          <span className="font-bold text-amber-700 dark:text-amber-400 tabular-nums">
                            {activeInternalAlertsStats.unread} غير مقروء
                          </span>{" "}
                          من أصل{" "}
                          <span className="tabular-nums">
                            {activeInternalAlertsStats.total}
                          </span>
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={handleManualAlertScan}
                      disabled={isScanningAlerts}
                      className="px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 active:scale-95 text-slate-950 font-black text-xs transition shadow-sm flex items-center justify-center gap-2 disabled:opacity-50 self-start sm:self-auto"
                    >
                      <RefreshCw
                        size={14}
                        className={isScanningAlerts ? "animate-spin" : ""}
                      />
                      <span>
                        {isScanningAlerts
                          ? "جاري الفحص..."
                          : "فحص وتحديث التنبيهات الآن"}
                      </span>
                    </button>
                  </div>

                  <div className="p-6 space-y-6">
                    {scanAlertsMsg && (
                      <div
                        className={`p-3 rounded-xl text-xs font-bold flex items-center justify-between gap-2 animate-fade-in border ${
                          scanAlertsMsg.success
                            ? "bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800/50"
                            : "bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800/50"
                        }`}
                      >
                        <div className="flex items-center gap-2">
                          {scanAlertsMsg.success ? (
                            <CheckCircle2 size={16} />
                          ) : (
                            <AlertTriangle size={16} />
                          )}
                          <span>{scanAlertsMsg.text}</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => setScanAlertsMsg(null)}
                          className="opacity-70 hover:opacity-100 text-[10px]"
                        >
                          ✕
                        </button>
                      </div>
                    )}

                    {/* Single Alert Days Slider */}
                    {(() => {
                      const currentLeadDays = Math.max(
                        1,
                        Math.min(14, formData.orderLeadDays || 1)
                      );
                      const leadPercent = ((currentLeadDays - 1) / 13) * 100;
                      const commitLeadDays = (val: number) => {
                        const clamped = Math.max(1, Math.min(14, Math.round(val)));
                        setFormData((prev) => ({
                          ...prev,
                          orderLeadDays: clamped,
                          urgentThreshold: clamped,
                        }));
                        if (onLiveSettingsChange) {
                          onLiveSettingsChange({
                            orderLeadDays: clamped,
                            urgentThreshold: clamped,
                          });
                        }
                        void syncAllScheduledNotifications()
                          .then((res) => setScheduledRepeatCount(res.scheduledCount))
                          .catch(() => {});
                      };

                      return (
                        <div className="bg-slate-50 dark:bg-slate-850 p-5 rounded-2xl border border-slate-200 dark:border-slate-700/80 space-y-4">
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                            <div>
                              <label className="font-bold text-slate-800 dark:text-slate-100 flex items-center gap-2 text-sm">
                                <Calendar size={17} className="text-amber-500" />{" "}
                                التنبيه وإرسال الإشعارات الداخلية والخارجية قبل الموعد (أيام)
                              </label>
                              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
                                تحديد عدد الأيام لبدء الإشعارات الداخلية والخارجية قبل موعد التسليم، ومتابعة الطلبات المتأخرة تلقائياً.
                              </p>
                            </div>
                            <div className="flex items-center gap-1.5 self-start sm:self-auto shrink-0">
                              <span className="text-2xl font-black text-amber-600 dark:text-amber-500 bg-amber-500/10 dark:bg-amber-500/20 px-3.5 py-1 rounded-xl border border-amber-500/30 tabular-nums">
                                {currentLeadDays}
                              </span>
                              <span className="text-xs font-bold text-slate-400">
                                {currentLeadDays === 1 ? "يوم" : "أيام"}
                              </span>
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-2 pt-1">
                            <span className="text-[11px] font-bold text-slate-400 ml-1">
                              خيارات سريعة:
                            </span>
                            {[1, 2, 3, 7, 14].map((days) => {
                              const isSelected = currentLeadDays === days;
                              return (
                                <button
                                  key={days}
                                  type="button"
                                  onClick={() => {
                                    playClick();
                                    hapticImpactLight();
                                    commitLeadDays(days);
                                  }}
                                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition border tabular-nums ${
                                    isSelected
                                      ? "bg-amber-500 text-slate-950 border-amber-500 shadow-sm font-black scale-105"
                                      : "bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-amber-400"
                                  }`}
                                >
                                  {days === 1 ? "يوم واحد" : days === 2 ? "يومان" : `${days} أيام`}
                                </button>
                              );
                            })}
                          </div>

                          <div className="pt-1 space-y-2">
                            <div className="flex items-center gap-3">
                              <button
                                type="button"
                                onClick={() => {
                                  playClick();
                                  hapticImpactLight();
                                  commitLeadDays(currentLeadDays - 1);
                                }}
                                disabled={currentLeadDays <= 1}
                                className="w-8 h-8 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 font-black text-base flex items-center justify-center hover:bg-amber-500 hover:text-slate-950 hover:border-amber-500 transition active:scale-95 disabled:opacity-40 disabled:pointer-events-none shrink-0"
                                aria-label="تقليل عدد الأيام"
                              >
                                -
                              </button>

                              <div className="relative flex-1 flex items-center h-9" dir="rtl">
                                <div className="absolute inset-x-0 h-2.5 bg-slate-200 dark:bg-slate-700 rounded-full overflow-hidden pointer-events-none">
                                  <div
                                    className="absolute inset-y-0 right-0 bg-gradient-to-l from-amber-400 to-amber-500 rounded-full transition-[width] duration-75"
                                    style={{ width: `${leadPercent}%` }}
                                  />
                                </div>
                                <input
                                  type="range"
                                  dir="rtl"
                                  min="1"
                                  max="14"
                                  step="1"
                                  value={currentLeadDays}
                                  aria-label="عدد الأيام قبل موعد التسليم"
                                  onInput={(e) => {
                                    const val = Number((e.target as HTMLInputElement).value);
                                    setFormData((prev) => ({
                                      ...prev,
                                      orderLeadDays: val,
                                      urgentThreshold: val,
                                    }));
                                  }}
                                  onChange={(e) => {
                                    const val = Number(e.target.value);
                                    hapticImpactLight();
                                    setFormData((prev) => ({
                                      ...prev,
                                      orderLeadDays: val,
                                      urgentThreshold: val,
                                    }));
                                  }}
                                  onPointerUp={(e) => commitLeadDays(Number((e.target as HTMLInputElement).value))}
                                  onMouseUp={(e) => commitLeadDays(Number((e.target as HTMLInputElement).value))}
                                  onTouchEnd={(e) => commitLeadDays(Number((e.target as HTMLInputElement).value))}
                                  onKeyUp={(e) => commitLeadDays(Number((e.target as HTMLInputElement).value))}
                                  className="range-transparent-track relative z-10 w-full h-9 bg-transparent rounded-lg appearance-none cursor-pointer"
                                />
                              </div>

                              <button
                                type="button"
                                onClick={() => {
                                  playClick();
                                  hapticImpactLight();
                                  commitLeadDays(currentLeadDays + 1);
                                }}
                                disabled={currentLeadDays >= 14}
                                className="w-8 h-8 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 font-black text-base flex items-center justify-center hover:bg-amber-500 hover:text-slate-950 hover:border-amber-500 transition active:scale-95 disabled:opacity-40 disabled:pointer-events-none shrink-0"
                                aria-label="زيادة عدد الأيام"
                              >
                                +
                              </button>
                            </div>
                            <div className="flex justify-between text-[11px] text-slate-400 font-bold px-11 tabular-nums">
                              <span>1 يوم قبل الموعد</span>
                              <span>7 أيام</span>
                              <span>14 يوم</span>
                            </div>
                          </div>
                        </div>
                      );
                    })()}

                    {/* Daily Notifications Start Time */}
                    {(() => {
                      const currentHour = Math.max(
                        0,
                        Math.min(23, formData.notificationHour ?? 9)
                      );
                      const currentMinute = formData.notificationMinute ?? 0;
                      const hourPercent = (currentHour / 23) * 100;
                      const formatHourLabel = (h: number, m: number) => {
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

                      const commitStartHour = (val: number) => {
                        const clamped = Math.max(0, Math.min(23, Math.round(val)));
                        setFormData((prev) => ({
                          ...prev,
                          notificationHour: clamped,
                        }));
                        if (onLiveSettingsChange) {
                          onLiveSettingsChange({
                            notificationHour: clamped,
                          });
                        }
                        void syncAllScheduledNotifications()
                          .then((res) => setScheduledRepeatCount(res.scheduledCount))
                          .catch(() => {});
                      };

                      return (
                        <div className="bg-slate-50 dark:bg-slate-850 p-5 rounded-2xl border border-slate-200 dark:border-slate-700/80 space-y-4">
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                            <div>
                              <label className="font-bold text-slate-800 dark:text-slate-100 flex items-center gap-2 text-sm">
                                <Clock size={17} className="text-amber-500" /> توقيت بدء التنبيهات اليومي (الداخلية والخارجية)
                              </label>
                              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
                                تحديد الوقت اليومي لبدء فحص وإصدار الإشعارات الداخلية والخارجية للطلبات ونواقص المخزون والملاحظات.
                              </p>
                            </div>
                            <span className="text-xl font-black text-amber-600 dark:text-amber-500 bg-amber-500/10 dark:bg-amber-500/20 px-3.5 py-1.5 rounded-xl border border-amber-500/30 tabular-nums self-start sm:self-auto shrink-0">
                              {formatHourLabel(currentHour, currentMinute)}
                            </span>
                          </div>

                          <div className="flex flex-wrap items-center gap-2 pt-1">
                            <span className="text-[11px] font-bold text-slate-400 ml-1">
                              أوقات شائعة:
                            </span>
                            {[8, 9, 10, 12, 16, 20].map((hr) => {
                              const isSelectedHr = currentHour === hr;
                              return (
                                <button
                                  key={hr}
                                  type="button"
                                  onClick={() => {
                                    playClick();
                                    hapticImpactLight();
                                    commitStartHour(hr);
                                  }}
                                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition border tabular-nums ${
                                    isSelectedHr
                                      ? "bg-amber-500 text-slate-950 border-amber-500 shadow-sm font-black scale-105"
                                      : "bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-amber-400"
                                  }`}
                                >
                                  {hr === 12
                                    ? "12 ظ"
                                    : hr > 12
                                      ? `${hr - 12} م`
                                      : `${hr} ص`}
                                </button>
                              );
                            })}
                          </div>

                          <div className="pt-1 space-y-2">
                            <div className="flex items-center gap-3">
                              <button
                                type="button"
                                onClick={() => {
                                  playClick();
                                  hapticImpactLight();
                                  commitStartHour(currentHour - 1);
                                }}
                                disabled={currentHour <= 0}
                                className="w-8 h-8 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 font-black text-base flex items-center justify-center hover:bg-amber-500 hover:text-slate-950 hover:border-amber-500 transition active:scale-95 disabled:opacity-40 disabled:pointer-events-none shrink-0"
                                aria-label="تقليل ساعة البدء"
                              >
                                -
                              </button>

                              <div className="relative flex-1 flex items-center h-9" dir="rtl">
                                <div className="absolute inset-x-0 h-2.5 bg-slate-200 dark:bg-slate-700 rounded-full overflow-hidden pointer-events-none">
                                  <div
                                    className="absolute inset-y-0 right-0 bg-gradient-to-l from-amber-400 to-amber-500 rounded-full transition-[width] duration-75"
                                    style={{ width: `${hourPercent}%` }}
                                  />
                                </div>
                                <input
                                  type="range"
                                  dir="rtl"
                                  min="0"
                                  max="23"
                                  step="1"
                                  value={currentHour}
                                  aria-label="ساعة بدء التنبيهات اليومية"
                                  onInput={(e) => {
                                    const val = Number((e.target as HTMLInputElement).value);
                                    setFormData((prev) => ({
                                      ...prev,
                                      notificationHour: val,
                                    }));
                                  }}
                                  onChange={(e) => {
                                    const val = Number(e.target.value);
                                    hapticImpactLight();
                                    setFormData((prev) => ({
                                      ...prev,
                                      notificationHour: val,
                                    }));
                                  }}
                                  onPointerUp={(e) => commitStartHour(Number((e.target as HTMLInputElement).value))}
                                  onMouseUp={(e) => commitStartHour(Number((e.target as HTMLInputElement).value))}
                                  onTouchEnd={(e) => commitStartHour(Number((e.target as HTMLInputElement).value))}
                                  onKeyUp={(e) => commitStartHour(Number((e.target as HTMLInputElement).value))}
                                  className="range-transparent-track relative z-10 w-full h-9 bg-transparent rounded-lg appearance-none cursor-pointer"
                                />
                              </div>

                              <button
                                type="button"
                                onClick={() => {
                                  playClick();
                                  hapticImpactLight();
                                  commitStartHour(currentHour + 1);
                                }}
                                disabled={currentHour >= 23}
                                className="w-8 h-8 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 font-black text-base flex items-center justify-center hover:bg-amber-500 hover:text-slate-950 hover:border-amber-500 transition active:scale-95 disabled:opacity-40 disabled:pointer-events-none shrink-0"
                                aria-label="زيادة ساعة البدء"
                              >
                                +
                              </button>
                            </div>

                            <div className="flex justify-between text-[11px] text-slate-400 font-bold px-11 tabular-nums">
                              <span>12:00 ص</span>
                              <span>12:00 ظ</span>
                              <span>11:00 م</span>
                            </div>
                          </div>

                          {/* Quick Minute Selector */}
                          <div className="flex flex-wrap items-center gap-2 pt-1">
                            <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                              الدقائق:
                            </span>
                            {[0, 15, 30, 45].map((mins) => {
                              const isSelectedMin = currentMinute === mins;
                              return (
                                <button
                                  key={mins}
                                  type="button"
                                  onClick={() => {
                                    playClick();
                                    hapticImpactLight();
                                    setFormData((prev) => ({
                                      ...prev,
                                      notificationMinute: mins,
                                    }));
                                    if (onLiveSettingsChange) {
                                      onLiveSettingsChange({
                                        notificationMinute: mins,
                                      });
                                    }
                                    void syncAllScheduledNotifications()
                                      .then((res) => setScheduledRepeatCount(res.scheduledCount))
                                      .catch(() => {});
                                  }}
                                  className={`px-3 py-1 rounded-xl text-xs font-bold transition border tabular-nums ${
                                    isSelectedMin
                                      ? "bg-amber-500 text-slate-950 border-amber-500 shadow-sm font-black"
                                      : "bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-amber-400"
                                  }`}
                                >
                                  :{String(mins).padStart(2, "0")}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })()}

                    {/* Low Stock Alerts Synced Toggle inside Alerts Tab */}
                    <div className="bg-slate-50 dark:bg-slate-850 p-4 rounded-2xl border border-slate-200 dark:border-slate-700/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="flex items-start gap-3">
                        <div className="p-2 rounded-xl bg-amber-500/10 text-amber-600 dark:text-amber-400 shrink-0">
                          <PackageMinus size={18} />
                        </div>
                        <div>
                          <span className="font-bold text-slate-800 dark:text-slate-100 text-sm block">
                            إشعارات نواقص المخزون (الداخلية والخارجية)
                          </span>
                          <span className="text-[11px] text-slate-500 dark:text-slate-400">
                            فحص وإصدار إشعار داخلي وخارجي عند انخفاض رصيد أي صنف عن الحد الأدنى المحدد
                          </span>
                        </div>
                      </div>
                      <div className="flex items-center gap-3 self-end sm:self-center shrink-0">
                        {formData.lowStockAlerts !== false && (
                          <div className="flex items-center gap-1.5">
                            <span className="text-[10px] font-bold text-slate-500">
                              الحد:
                            </span>
                            <input
                              type="number"
                              min="1"
                              max="1000"
                              value={formData.lowStockThreshold || 5}
                              onChange={(e) => {
                                const val = Math.max(1, parseInt(e.target.value) || 5);
                                setFormData((prev) => ({
                                  ...prev,
                                  lowStockThreshold: val,
                                }));
                                if (onLiveSettingsChange) {
                                  onLiveSettingsChange({ lowStockThreshold: val });
                                }
                                void syncAllScheduledNotifications()
                                  .then((res) => setScheduledRepeatCount(res.scheduledCount))
                                  .catch(() => {});
                              }}
                              className="w-16 p-1.5 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-xs text-center font-bold text-slate-900 dark:text-white focus:border-amber-500 outline-none tabular-nums"
                            />
                          </div>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            const newVal = !(formData.lowStockAlerts !== false);
                            playClick();
                            hapticImpactLight();
                            setFormData((prev) => ({
                              ...prev,
                              lowStockAlerts: newVal,
                            }));
                            if (onLiveSettingsChange) {
                              onLiveSettingsChange({ lowStockAlerts: newVal });
                            }
                            void syncAllScheduledNotifications()
                              .then((res) => setScheduledRepeatCount(res.scheduledCount))
                              .catch(() => {});
                          }}
                          className={`relative w-10 h-6 rounded-full transition-colors ${
                            formData.lowStockAlerts !== false
                              ? "bg-amber-500"
                              : "bg-slate-300 dark:bg-slate-700"
                          }`}
                        >
                          <span
                            className={`absolute top-1 left-1 bg-white w-4 h-4 rounded-full shadow-sm transition-transform ${
                              formData.lowStockAlerts !== false
                                ? "translate-x-4"
                                : "translate-x-0"
                            }`}
                          />
                        </button>
                      </div>
                    </div>

                    {/* Recurring Alert Hours (شريط تكرار التنبيه) */}
                    {(() => {
                      const currentRepeatHours = Math.max(
                        1,
                        Math.min(
                          48,
                          formData.repeatIntervalHours ||
                            formData.reminderInterval ||
                            4
                        )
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
                        <div className="bg-slate-50 dark:bg-slate-850 p-5 rounded-2xl border border-slate-200 dark:border-slate-700/80 space-y-4">
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                            <div>
                              <label className="font-bold text-slate-800 dark:text-slate-100 flex items-center gap-2 text-sm">
                                <History size={17} className="text-amber-500" />{" "}
                                تكرار التنبيه والإشعارات الداخلية والخارجية (ساعات)
                              </label>
                              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
                                يحدد وتيرة إعادة إصدار الإشعارات الداخلية والتنبيهات الخارجية للطلبات والنواقص والملاحظات غير المقروءة.
                              </p>
                            </div>
                            <div className="flex items-center gap-1.5 self-start sm:self-auto shrink-0">
                              <span className="text-2xl font-black text-amber-600 dark:text-amber-500 bg-amber-500/10 dark:bg-amber-500/20 px-3.5 py-1 rounded-xl border border-amber-500/30 tabular-nums">
                                {currentRepeatHours}
                              </span>
                              <span className="text-xs font-bold text-slate-400">ساعة</span>
                            </div>
                          </div>

                          {/* Quick Presets */}
                          <div className="flex flex-wrap items-center gap-2 pt-1">
                            <span className="text-[11px] font-bold text-slate-400 ml-1">خيارات سريعة:</span>
                            {[1, 2, 4, 8, 12, 24].map((hours) => {
                              const isSelected = currentRepeatHours === hours;
                              return (
                                <button
                                  key={hours}
                                  type="button"
                                  onClick={() => {
                                    playClick();
                                    hapticImpactLight();
                                    handleUpdateRepeatInterval(hours, true);
                                  }}
                                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition border ${
                                    isSelected
                                      ? "bg-amber-500 text-slate-950 border-amber-500 shadow-sm font-black scale-105"
                                      : "bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-amber-400"
                                  }`}
                                >
                                  {hours === 1 ? "كل ساعة" : hours === 2 ? "كل ساعتين" : `كل ${hours} ساعات`}
                                </button>
                              );
                            })}
                          </div>

                          {/* Range Slider with RTL Active Track & Stepper Controls */}
                          <div className="pt-2 space-y-2">
                            <div className="flex items-center gap-3">
                              <button
                                type="button"
                                onClick={() => {
                                  playClick();
                                  hapticImpactLight();
                                  handleUpdateRepeatInterval(currentRepeatHours - 1, true);
                                }}
                                disabled={currentRepeatHours <= 1}
                                className="w-8 h-8 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 font-black text-base flex items-center justify-center hover:bg-amber-500 hover:text-slate-950 hover:border-amber-500 transition active:scale-95 disabled:opacity-40 disabled:pointer-events-none shrink-0"
                                title="تقليل ساعة"
                                aria-label="تقليل تكرار الإشعارات ساعة"
                              >
                                -
                              </button>

                              <div className="relative flex-1 flex items-center h-9" dir="rtl">
                                {/* Track background + RTL fill bar anchored to RIGHT edge (1h -> 48h RTL) */}
                                <div className="absolute inset-x-0 h-2.5 bg-slate-200 dark:bg-slate-700 rounded-full overflow-hidden pointer-events-none">
                                  <div
                                    className="absolute inset-y-0 right-0 bg-gradient-to-l from-amber-400 to-amber-500 rounded-full transition-[width] duration-75"
                                    style={{ width: `${repeatPercent}%` }}
                                  />
                                </div>
                                <input
                                  type="range"
                                  dir="rtl"
                                  min="1"
                                  max="48"
                                  step="1"
                                  value={currentRepeatHours}
                                  aria-label="شريط تمرير تكرار الإشعارات بالساعات"
                                  onInput={(e) => {
                                    const val = Number((e.target as HTMLInputElement).value);
                                    handleUpdateRepeatInterval(val, false);
                                  }}
                                  onChange={(e) => {
                                    const val = Number(e.target.value);
                                    hapticImpactLight();
                                    handleUpdateRepeatInterval(val, false);
                                  }}
                                  onPointerUp={(e) => {
                                    const val = Number((e.target as HTMLInputElement).value);
                                    handleUpdateRepeatInterval(val, true);
                                  }}
                                  onMouseUp={(e) => {
                                    const val = Number((e.target as HTMLInputElement).value);
                                    handleUpdateRepeatInterval(val, true);
                                  }}
                                  onTouchEnd={(e) => {
                                    const val = Number((e.target as HTMLInputElement).value);
                                    handleUpdateRepeatInterval(val, true);
                                  }}
                                  onKeyUp={(e) => {
                                    const val = Number((e.target as HTMLInputElement).value);
                                    handleUpdateRepeatInterval(val, true);
                                  }}
                                  className="range-transparent-track relative z-10 w-full h-9 bg-transparent rounded-lg appearance-none cursor-pointer"
                                />
                              </div>

                              <button
                                type="button"
                                onClick={() => {
                                  playClick();
                                  hapticImpactLight();
                                  handleUpdateRepeatInterval(currentRepeatHours + 1, true);
                                }}
                                disabled={currentRepeatHours >= 48}
                                className="w-8 h-8 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 font-black text-base flex items-center justify-center hover:bg-amber-500 hover:text-slate-950 hover:border-amber-500 transition active:scale-95 disabled:opacity-40 disabled:pointer-events-none shrink-0"
                                title="زيادة ساعة"
                                aria-label="زيادة تكرار الإشعارات ساعة"
                              >
                                +
                              </button>
                            </div>

                            <div className="flex justify-between text-[11px] text-slate-400 font-bold px-11">
                              <span>1 ساعة</span>
                              <span>12 ساعة</span>
                              <span>24 ساعة</span>
                              <span>48 ساعة</span>
                            </div>

                            <div className="flex flex-col gap-1.5 text-[11px] bg-white dark:bg-slate-800/80 border border-slate-200/80 dark:border-slate-700/60 rounded-xl px-3 py-2.5 text-slate-600 dark:text-slate-300 font-bold">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="flex items-center gap-1.5">
                                  <RefreshCw
                                    size={13}
                                    className={`${isSyncingRepeat ? "animate-spin text-amber-500" : "text-emerald-600 dark:text-emerald-400"}`}
                                  />
                                  الجدولة الموحدة (داخلي وخارجي):
                                  <strong className="text-amber-600 dark:text-amber-400 font-black mr-1">
                                    {repeatText}
                                  </strong>
                                </span>
                                <span className="text-[11px] font-black text-emerald-700 dark:text-emerald-400 tabular-nums">
                                  {isSyncingRepeat
                                    ? "جاري إعادة الجدولة..."
                                    : scheduledRepeatCount !== null
                                      ? `${scheduledRepeatCount} إشعار مفعّل ومجدول`
                                      : "مجدول تلقائياً"}
                                </span>
                              </div>
                              <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                                البدء اليومي:{" "}
                                {String(formData.notificationHour ?? 9).padStart(2, "0")}:
                                {String(formData.notificationMinute ?? 0).padStart(2, "0")}{" "}
                                • التذكير قبل الموعد بـ{" "}
                                {Math.max(1, Math.min(14, formData.orderLeadDays || 1))}{" "}
                                {(formData.orderLeadDays || 1) === 1 ? "يوم" : "أيام"}
                              </div>
                            </div>
                          </div>

                      {/* Background Permissions Status Strip & Interactive Closed-App Permissions Card */}
                      {bgNotifPermReady !== null && (
                        <div
                          className={`px-3 py-2 rounded-xl text-[11px] font-bold flex items-center justify-between gap-2 border ${
                            bgNotifPermReady
                              ? "bg-emerald-50/80 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800/40"
                              : "bg-amber-50/80 dark:bg-amber-950/30 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800/40"
                          }`}
                        >
                          <span className="flex items-center gap-1.5">
                            {bgNotifPermReady ? (
                              <CheckCircle2 size={14} className="shrink-0" />
                            ) : (
                              <AlertTriangle size={14} className="shrink-0" />
                            )}
                            <span>
                              {bgNotifPermReady
                                ? `صلاحيات الإشعارات بالخلفية مفعلة على (${platformInfo.name})`
                                : `يرجى إكمال منح صلاحيات الخلفية على (${platformInfo.name}) لاستمرار الإشعارات بعد الإغلاق`}
                            </span>
                          </span>
                        </div>
                      )}

                      {alertPermEntries.length > 0 && (
                        <div className="p-3 rounded-xl bg-white dark:bg-slate-800/80 border border-slate-200/80 dark:border-slate-700 space-y-2 text-right">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[11px] font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                              <ShieldCheck size={14} className="text-emerald-500" />
                              <span>صلاحيات الإشعارات المجدولة عند الإغلاق ({platformInfo.name})</span>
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
                                className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-[10px] font-black transition disabled:opacity-60"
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
                                  className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-900/60 border border-slate-200/60 dark:border-slate-700/70"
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
                          <p className="text-[10px] text-slate-500 dark:text-slate-400 leading-relaxed">
                            {platformInfo.isNative && platformInfo.isAndroid
                              ? "على أندرويد: تُرسل الإشعارات المجدولة في مواعيدها حتى مع الإغلاق النهائي للتطبيق أو إعادة تشغيل الهاتف عند تفعيل الصلاحيات أعلاه."
                              : platformInfo.isElectron
                              ? "على ويندوز: تُرسل الإشعارات في موعدها عند إغلاق النافذة (X) مع بقاء التطبيق في صينية النظام؛ أما عند إنهاء العملية كلياً فتُرسل الإشعارات الفائتة فور تشغيل الجهاز مع تفعيل التشغيل التلقائي."
                              : platformInfo.isIos
                              ? "على آيفون (PWA): يتطلب إضافة التطبيق للشاشة الرئيسية ومنح الإشعارات؛ إغلاق التطبيق نهائياً يوقف المؤقتات المحلية في Safari حتى إعادة الفتح ما لم يُثبّت كتطبيق أصلي."
                              : "على الويب/PWA: يعتمد الإرسال عند إغلاق التبويب على تثبيت التطبيق كـ PWA وموافقة المتصفح على المزامنة الدورية بالخلفية (التوقيت يحدده المتصفح)."}
                          </p>
                        </div>
                      )}

                      {/* Interactive Test and Permissions Row */}
                      <div className="pt-3 border-t border-slate-200 dark:border-slate-700/60 flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center justify-between gap-2.5">
                        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                          <button
                            type="button"
                            onClick={handleTestInternalAlertNotification}
                            disabled={isTestingInternalAlert}
                            className="px-4 py-2.5 bg-slate-900 dark:bg-slate-700 hover:bg-slate-800 dark:hover:bg-slate-600 active:scale-95 text-amber-400 font-bold rounded-xl text-xs transition shadow-sm flex items-center justify-center gap-2 disabled:opacity-50"
                          >
                            <Bell size={14} className={isTestingInternalAlert ? "animate-bounce" : ""} />
                            <span>تجربة إشعار داخلي فوري</span>
                          </button>

                          <button
                            type="button"
                            onClick={handleTestAlertNotification}
                            disabled={isTestingAlert}
                            className="px-4 py-2.5 bg-amber-500 hover:bg-amber-600 active:scale-95 text-slate-950 font-bold rounded-xl text-xs transition shadow-sm flex items-center justify-center gap-2 disabled:opacity-50"
                          >
                            <Send size={14} className={isTestingAlert ? "animate-spin" : ""} />
                            <span>تجربة إرسال إشعار خارجي فوري 🔔</span>
                          </button>
                        </div>

                        {onOpenPermissions && (
                          <button
                            type="button"
                            onClick={() => {
                              playClick();
                              onOpenPermissions();
                            }}
                            className="px-4 py-2.5 bg-slate-200 dark:bg-slate-800 hover:bg-amber-500/20 hover:text-amber-600 dark:hover:text-amber-400 text-slate-700 dark:text-slate-300 font-bold rounded-xl text-xs transition border border-slate-300 dark:border-slate-700 flex items-center justify-center gap-1.5"
                          >
                            <Shield size={14} className="text-amber-500" />
                            <span>صلاحيات الأجهزة (أندرويد • ويندوز • ويب • آيفون)</span>
                          </button>
                        )}
                      </div>

                      {/* Test feedback toast */}
                      {alertTestMsg && (
                        <div
                          className={`p-3 rounded-xl text-xs font-bold flex items-center justify-between gap-2 animate-fade-in ${
                            alertTestMsg.success
                              ? "bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/50"
                              : "bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800/50"
                          }`}
                        >
                          <div className="flex items-center gap-2">
                            {alertTestMsg.success ? <CheckCircle2 size={16} /> : <AlertTriangle size={16} />}
                            <span>{alertTestMsg.text}</span>
                          </div>
                          <button
                            type="button"
                            onClick={() => setAlertTestMsg(null)}
                            className="opacity-70 hover:opacity-100 text-[10px]"
                          >
                            ✕
                          </button>
                        </div>
                      )}
                        </div>
                      );
                    })()}
                  </div>
                </div>

                {/* --- SECTION 3: SENSORY FEEDBACK --- */}
                <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-4 flex justify-between items-center">
                  <div className="flex items-center gap-3">
                    <div
                      className={`p-2 rounded-lg ${
                        formData.enableNotificationSounds !== false
                          ? "bg-amber-100 text-amber-600"
                          : "bg-slate-100 text-slate-400"
                      }`}
                    >
                      <Volume2 size={20} />
                    </div>
                    <div>
                      <span className="font-bold text-slate-800 dark:text-white text-sm block">
                        صوت التنبيهات
                      </span>
                      <span className="text-xs text-slate-500">
                        تشغيل نغمة عند وصول إشعار
                      </span>
                    </div>
                  </div>
                  <button
                    onClick={() => {
                      const newVal = !(
                        formData.enableNotificationSounds !== false
                      );
                      setFormData({
                        ...formData,
                        enableNotificationSounds: newVal,
                      });
                      if (onLiveSettingsChange) {
                        onLiveSettingsChange({
                          enableNotificationSounds: newVal,
                        });
                      }
                      if (newVal) playSuccess();
                    }}
                    className={`relative w-10 h-6 rounded-full transition-colors ${
                      formData.enableNotificationSounds !== false
                        ? "bg-amber-500"
                        : "bg-slate-300 dark:bg-slate-700"
                    }`}
                  >
                    <span
                      className={`absolute top-1 left-1 bg-white w-4 h-4 rounded-full shadow-sm transition-transform ${
                        formData.enableNotificationSounds !== false
                          ? "translate-x-4"
                          : "translate-x-0"
                      }`}
                    ></span>
                  </button>
                </div>



              </div>
            )}

            {/* ... [SECURITY & CLOUD TABS - Unchanged] ... */}
            {activeTab === "security" && (() => {
              const pinStrength = formData.pin ? evaluatePinStrength(formData.pin) : null;
              const backupKeyStrength = formData.backupEncryptionKey
                ? evaluatePasswordStrength(formData.backupEncryptionKey)
                : null;
              const hasRecoveryQuestion = Boolean(
                formData.securityQuestion?.trim() && formData.securityAnswer?.trim(),
              );
              const securityChecklist = [
                Boolean(formData.pin && normalizeSecurityDigits(formData.pin).length >= 4),
                Boolean(formData.enableBiometric && formData.pin),
                Boolean(formData.autoLockTimeout > 0 && formData.pin),
                Boolean(formData.strictDeleteMode && formData.pin),
                Boolean(formData.enableBackupEncryption && formData.backupEncryptionKey),
                hasRecoveryQuestion || isConnected,
              ];
              const activeProtections = securityChecklist.filter(Boolean).length;
              const securityPercent = Math.round(
                (activeProtections / securityChecklist.length) * 100,
              );

              return (
              <div className="space-y-6 animate-fade-in max-w-3xl mx-auto pb-10">
                {/* Security Health Summary */}
                <div className="bg-slate-900 text-white rounded-3xl p-5 border border-slate-800 shadow-lg flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="flex items-center gap-3.5">
                    <div
                      className={`p-3 rounded-2xl border ${
                        securityPercent >= 75
                          ? "bg-emerald-500/20 border-emerald-500/40 text-emerald-400"
                          : securityPercent >= 40
                            ? "bg-amber-500/20 border-amber-500/40 text-amber-400"
                            : "bg-rose-500/20 border-rose-500/40 text-rose-400"
                      }`}
                    >
                      <ShieldCheck size={24} />
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <h3 className="font-black text-base">مستوى أمان التطبيق</h3>
                        <span
                          className={`text-[10px] font-black px-2 py-0.5 rounded-full ${
                            securityPercent >= 75
                              ? "bg-emerald-500/20 text-emerald-300"
                              : securityPercent >= 40
                                ? "bg-amber-500/20 text-amber-300"
                                : "bg-rose-500/20 text-rose-300"
                          }`}
                        >
                          {securityPercent}% ({activeProtections}/{securityChecklist.length})
                        </span>
                      </div>
                      <p className="text-xs text-slate-400 mt-0.5">
                        {securityPercent >= 75
                          ? "حماية قوية مفعلة لبيانات المشغل والنسخ الاحتياطي."
                          : "فعّل رمز القفل والبصمة وتشفير النسخ لرفع مستوى الأمان."}
                      </p>
                    </div>
                  </div>
                  {formData.pin && normalizeSecurityDigits(formData.pin).length >= 4 && (
                    <button
                      type="button"
                      onClick={() => {
                        playClick();
                        if (onInstantSave) onInstantSave(formData);
                        else onSave(formData);
                        onClose();
                        setTimeout(() => {
                          useAppStore.getState().setLocked(true);
                        }, 120);
                      }}
                      className="px-4 py-2.5 bg-amber-500 hover:bg-amber-600 text-slate-950 font-black text-xs rounded-2xl transition flex items-center justify-center gap-2 shrink-0 shadow-md"
                    >
                      <Lock size={15} />
                      <span>قفل التطبيق الآن</span>
                    </button>
                  )}
                </div>

                {/* Master App Lock Toggle */}
                <div className="bg-white dark:bg-slate-800 rounded-3xl border border-slate-200 dark:border-slate-700 overflow-hidden shadow-sm">
                  <div
                    className={`p-5 flex items-center justify-between transition-all duration-300 ${
                      formData.pin
                        ? "bg-amber-50 dark:bg-amber-900/10"
                        : "bg-slate-50 dark:bg-slate-900/50"
                    }`}
                  >
                    <div className="flex items-center gap-4">
                      <div
                        className={`p-3 rounded-2xl transition-all duration-500 ${
                          formData.pin
                            ? "bg-amber-500 text-white shadow-lg shadow-amber-500/30 rotate-0"
                            : "bg-slate-200 dark:bg-slate-700 text-slate-500 rotate-12"
                        }`}
                      >
                        {formData.pin ? (
                          <Shield size={24} />
                        ) : (
                          <ShieldOff size={24} />
                        )}
                      </div>
                      <div>
                        <h3 className="font-bold text-lg text-slate-800 dark:text-white">
                          نظام قفل التطبيق والحماية
                        </h3>
                        <p
                          className={`text-xs font-medium transition-colors ${
                            formData.pin
                              ? "text-amber-600 dark:text-amber-400"
                              : "text-slate-500"
                          }`}
                        >
                          {formData.pin
                            ? "نظام الحماية مفعل وبانتظار كلمة المرور عند الدخول"
                            : "التطبيق مفتوح حالياً وبدون كلمة مرور"}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        if (formData.pin) {
                          // Disable Lock System
                          showDialog({
                            title: "تأكيد إلغاء القفل",
                            message:
                              "هل تريد حقاً إلغاء حماية التطبيق بكلمة مرور؟ سيتمكن أي شخص يفتح التطبيق من الوصول لبياناتك.",
                            variant: "danger",
                            confirmText: "إلغاء القفل",
                            onConfirm: () => {
                              unenrollBiometric();
                              const updated = {
                                ...formData,
                                pin: "",
                                autoLockTimeout: 0,
                                lockOnBackground: false,
                                enableBiometric: false,
                                strictDeleteMode: false,
                              };
                              setFormData(updated);
                              if (onInstantSave) onInstantSave(updated);
                              storage.logActivity("SECURITY", "تم تعطيل قفل التطبيق وكلمة المرور");
                              playConfirm();
                            },
                          });
                        } else {
                          // Enable - Prompt for new PIN
                          showDialog({
                            title: "تفعيل نظام القفل",
                            message:
                              "يرجى إدخال كلمة مرور جديدة (PIN) لحماية تطبيقك:",
                            inputType: "password",
                            inputPlaceholder: "أدخل 4 أرقام أو أكثر...",
                            inputLabel: "كلمة المرور الجديدة",
                            confirmText: "تفعيل الحماية",
                            onConfirm: (rawNewPin) => {
                              const newPin = normalizeSecurityDigits(rawNewPin || "");
                              if (!newPin || newPin.length < 4) {
                                showDialog({
                                  title: "خطأ",
                                  message:
                                    "يرجى إدخال كلمة مرور قوية مكونة من 4 أرقام على الأقل.",
                                  variant: "danger",
                                });
                                return;
                              }
                              const updated = {
                                ...formData,
                                pin: newPin,
                                autoLockTimeout: formData.autoLockTimeout || 5,
                              };
                              setFormData(updated);
                              if (onInstantSave) onInstantSave(updated);
                              storage.logActivity("SECURITY", "تم تفعيل قفل التطبيق برمز مرور جديد");
                              playSuccess();
                            },
                          });
                        }
                      }}
                      className={`group flex items-center gap-2 px-6 py-3 rounded-2xl font-black text-sm transition-all active:scale-95 shadow-lg ${
                        formData.pin
                          ? "bg-red-500 hover:bg-red-600 text-white shadow-red-500/20"
                          : "bg-amber-500 hover:bg-amber-600 text-white shadow-amber-500/20"
                      }`}
                    >
                      {formData.pin ? (
                        <>
                          <Unlock
                            size={18}
                            className="group-hover:-rotate-12 transition-transform"
                          />
                          إلغاء تفعيل القفل
                        </>
                      ) : (
                        <>
                          <Lock
                            size={18}
                            className="group-hover:scale-110 transition-transform"
                          />
                          تفعيل نظام القفل
                        </>
                      )}
                    </button>
                  </div>
                </div>

                {/* Section 1: Access Control */}
                {formData.pin && (
                  <div className="bg-white dark:bg-slate-800 rounded-3xl border border-slate-200 dark:border-slate-700 overflow-hidden shadow-sm animate-slide-up">
                    <div className="bg-slate-50 dark:bg-slate-900/50 p-4 border-b border-slate-100 dark:border-slate-800 flex items-center gap-3">
                      <KeyRound
                        size={24}
                        className="text-amber-600 dark:text-amber-500 shrink-0"
                      />
                      <div>
                        <h3 className="font-bold text-slate-800 dark:text-white">
                          الوصول والهوية
                        </h3>
                        <p className="text-xs text-slate-500">
                          حماية الدخول للتطبيق
                        </p>
                      </div>
                    </div>

                    <div className="p-6 space-y-6">
                      {/* PIN Input */}
                      <div>
                        <label className="text-xs font-bold text-slate-500 mb-2 block uppercase tracking-wider">
                          كلمة مرور التطبيق (PIN)
                        </label>
                        <div className="relative group max-w-xs mx-auto">
                          <input
                            type={showPin ? "text" : "password"}
                            inputMode="numeric"
                            dir="ltr"
                            value={formData.pin}
                            onChange={(e) => {
                              const cleaned = normalizeSecurityDigits(e.target.value);
                              setFormData({ ...formData, pin: cleaned });
                            }}
                            className="w-full p-4 text-center text-3xl font-black tracking-[0.5em] bg-slate-50 dark:bg-slate-900 border-2 border-slate-200 dark:border-slate-700 rounded-2xl focus:border-amber-500 outline-none transition text-slate-800 dark:text-white"
                            placeholder="••••"
                          />
                          <button
                            type="button"
                            onClick={() => setShowPin(!showPin)}
                            className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400 hover:text-amber-500 transition"
                            aria-label="إظهار أو إخفاء الرمز"
                          >
                            {showPin ? <EyeOff /> : <Eye />}
                          </button>
                        </div>
                        {pinStrength && (
                          <div className="max-w-xs mx-auto mt-2.5 text-center space-y-1">
                            <span
                              className={`inline-block px-2.5 py-0.5 rounded-full text-[10px] font-black ${
                                pinStrength.level === "strong"
                                  ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                                  : pinStrength.level === "medium"
                                    ? "bg-amber-500/15 text-amber-600 dark:text-amber-400"
                                    : "bg-rose-500/15 text-rose-600 dark:text-rose-400"
                              }`}
                            >
                              قوة الرمز: {pinStrength.label}
                            </span>
                            <p className="text-[10px] text-slate-400">
                              {pinStrength.hint}
                            </p>
                          </div>
                        )}
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-slate-100 dark:border-slate-800">
                        {/* Biometric Toggle: Face ID & Fingerprint */}
                        <div className="flex flex-col justify-between p-3.5 bg-slate-50 dark:bg-slate-900 rounded-xl border border-slate-100 dark:border-slate-800 gap-3">
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-3 min-w-0">
                              <div className="flex items-center gap-1 shrink-0">
                                <ScanFace
                                  size={22}
                                  className={
                                    formData.enableBiometric
                                      ? "text-amber-500 animate-pulse"
                                      : "text-slate-400"
                                  }
                                />
                                <Fingerprint
                                  size={22}
                                  className={
                                    formData.enableBiometric
                                      ? "text-amber-600 dark:text-amber-500"
                                      : "text-slate-400"
                                  }
                                />
                              </div>
                              <div className="min-w-0">
                                <span className="text-sm font-bold block text-slate-700 dark:text-slate-200">
                                  المصادقة بالبصمة الحيوية
                                </span>
                                <span className="text-[10px] text-slate-400 block truncate">
                                  {deviceBioInfo?.label ||
                                    "Face ID • Touch ID • Windows Hello • WebAuthn"}
                                </span>
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={async () => {
                                try {
                                  const supported = await isBiometricSupported();
                                  if (!supported && !formData.enableBiometric) {
                                    showDialog({
                                      title: "المصادقة الحيوية غير متاحة حالياً",
                                      message:
                                        deviceBioInfo?.sublabel ||
                                        "تتطلب المصادقة بالبصمة (Face ID / Fingerprint / Windows Hello) تفعيل قفل الجهاز وفتح التطبيق في نافذة مستقلة أو كتطبيق مثبت (PWA / Android / iOS).",
                                      variant: "info",
                                    });
                                    return;
                                  }

                                  if (formData.enableBiometric) {
                                    unenrollBiometric();
                                    const updated = {
                                      ...formData,
                                      enableBiometric: false,
                                    };
                                    setFormData(updated);
                                    if (onLiveSettingsChange) {
                                      onLiveSettingsChange({ enableBiometric: false });
                                    }
                                    storage.logActivity("SECURITY", "تم تعطيل المصادقة الحيوية (البصمة)");
                                    playClick();
                                  } else {
                                    const mode = formData.biometricMode || "both";
                                    const enrolled = await enrollBiometric(
                                      formData.appName,
                                      mode === "both" ? "any" : mode,
                                    );
                                    if (enrolled) {
                                      const updated = {
                                        ...formData,
                                        enableBiometric: true,
                                      };
                                      setFormData(updated);
                                      if (onLiveSettingsChange) {
                                        onLiveSettingsChange({ enableBiometric: true });
                                      }
                                      storage.logActivity("SECURITY", "تم تفعيل المصادقة بالبصمة الحيوية");
                                      playSuccess();
                                      hapticNotificationSuccess();
                                      showDialog({
                                        title: "تم التفعيل بنجاح",
                                        message: "تم تفعيل المصادقة بالبصمة الحيوية والدخول السريع بنجاح!",
                                        variant: "success",
                                      });
                                    } else {
                                      playError();
                                      hapticNotificationError();
                                      showDialog({
                                        title: "لم تكتمل العملية",
                                        message:
                                          "تم إلغاء التحقق من البصمة أو لم يتمكن النظام من إنشاء مفتاح مصادقة لهذا الجهاز.",
                                        variant: "info",
                                      });
                                    }
                                  }
                                } catch (err: any) {
                                  console.warn("Biometric setup warning:", err?.message || err);
                                  playError();
                                  hapticNotificationError();
                                  showDialog({
                                    title: "تنبيه المصادقة الحيوية",
                                    message:
                                      err?.message ||
                                      "حدث خطأ أثناء الاتصال بمستشعر البصمة أو كاميرا الوجه بالجهاز.",
                                    variant: "info",
                                  });
                                }
                              }}
                              className={`relative w-10 h-6 rounded-full transition-colors cursor-pointer shrink-0 ${
                                formData.enableBiometric
                                  ? "bg-amber-500"
                                  : "bg-slate-300 dark:bg-slate-700"
                              }`}
                            >
                              <span
                                className={`absolute top-1 left-1 bg-white w-4 h-4 rounded-full shadow-sm transition-transform ${
                                  formData.enableBiometric
                                    ? "translate-x-4"
                                    : "translate-x-0"
                                }`}
                              ></span>
                            </button>
                          </div>

                          {/* Mode Selector & Quick Test Buttons */}
                          {formData.enableBiometric && (
                            <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                              <span className="text-[10.5px] font-bold text-slate-500 dark:text-slate-400 block">
                                اختر وسيلة المصادقة المفضل استخدامها بالهاتف والكمبيوتر:
                              </span>
                              <div className="grid grid-cols-3 gap-1.5 p-1 bg-slate-200/70 dark:bg-slate-800 rounded-xl text-[10.5px] font-bold">
                                <button
                                  type="button"
                                  onClick={() => {
                                    playClick();
                                    setFormData({ ...formData, biometricMode: "face" });
                                    onLiveSettingsChange?.({ biometricMode: "face" });
                                  }}
                                  className={`py-1.5 px-2 rounded-lg transition flex items-center justify-center gap-1 cursor-pointer ${
                                    (formData.biometricMode || "both") === "face"
                                      ? "bg-amber-500 text-white shadow-xs font-black"
                                      : "text-slate-600 dark:text-slate-300 hover:bg-slate-300/50 dark:hover:bg-slate-700"
                                  }`}
                                >
                                  <ScanFace size={13} />
                                  <span>بصمة الوجه</span>
                                </button>

                                <button
                                  type="button"
                                  onClick={() => {
                                    playClick();
                                    setFormData({ ...formData, biometricMode: "fingerprint" });
                                    onLiveSettingsChange?.({ biometricMode: "fingerprint" });
                                  }}
                                  className={`py-1.5 px-2 rounded-lg transition flex items-center justify-center gap-1 cursor-pointer ${
                                    formData.biometricMode === "fingerprint"
                                      ? "bg-amber-500 text-white shadow-xs font-black"
                                      : "text-slate-600 dark:text-slate-300 hover:bg-slate-300/50 dark:hover:bg-slate-700"
                                  }`}
                                >
                                  <Fingerprint size={13} />
                                  <span>بصمة الإصبع</span>
                                </button>

                                <button
                                  type="button"
                                  onClick={() => {
                                    playClick();
                                    setFormData({ ...formData, biometricMode: "both" });
                                    onLiveSettingsChange?.({ biometricMode: "both" });
                                  }}
                                  className={`py-1.5 px-2 rounded-lg transition flex items-center justify-center gap-1 cursor-pointer ${
                                    (formData.biometricMode || "both") === "both"
                                      ? "bg-amber-500 text-white shadow-xs font-black"
                                      : "text-slate-600 dark:text-slate-300 hover:bg-slate-300/50 dark:hover:bg-slate-700"
                                  }`}
                                >
                                  <Sparkles size={13} />
                                  <span>كلاهما معاً</span>
                                </button>
                              </div>

                              <div className="flex items-center gap-2 pt-1">
                                <button
                                  type="button"
                                  onClick={async () => {
                                    playClick();
                                    const ok = await authenticateWithFace(formData.appName, "اختبار بصمة الوجه (Face ID)");
                                    if (ok) {
                                      playSuccess();
                                      hapticNotificationSuccess();
                                      showDialog({
                                        title: "نجاح التحقق من بصمة الوجه",
                                        message: "تم التعرف على بصمة الوجه بنجاح عبر المستشعر المحلي!",
                                        variant: "success",
                                      });
                                    } else {
                                      playError();
                                      hapticNotificationError();
                                      showDialog({
                                        title: "تعذر التحقق",
                                        message: "لم تكتمل مصادقة بصمة الوجه أو تم إلغاؤها من النظام.",
                                        variant: "info",
                                      });
                                    }
                                  }}
                                  className="flex-1 py-1.5 px-2 bg-amber-50 dark:bg-amber-950/30 hover:bg-amber-100 dark:hover:bg-amber-900/40 text-amber-600 dark:text-amber-400 border border-amber-200 dark:border-amber-800 rounded-lg text-[10.5px] font-bold flex items-center justify-center gap-1.5 transition active:scale-95 cursor-pointer"
                                >
                                  <ScanFace size={13} />
                                  <span>اختبار بصمة الوجه</span>
                                </button>

                                <button
                                  type="button"
                                  onClick={async () => {
                                    playClick();
                                    const ok = await authenticateWithFingerprint(formData.appName, "اختبار بصمة الإصبع");
                                    if (ok) {
                                      playSuccess();
                                      hapticNotificationSuccess();
                                      showDialog({
                                        title: "نجاح التحقق من بصمة الإصبع",
                                        message: "تم التعرف على بصمة الإصبع بنجاح عبر المستشعر المباشر!",
                                        variant: "success",
                                      });
                                    } else {
                                      playError();
                                      hapticNotificationError();
                                      showDialog({
                                        title: "تعذر التحقق",
                                        message: "لم تكتمل مصادقة بصمة الإصبع أو تم إلغاؤها من النظام.",
                                        variant: "info",
                                      });
                                    }
                                  }}
                                  className="flex-1 py-1.5 px-2 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 rounded-lg text-[10.5px] font-bold flex items-center justify-center gap-1.5 transition active:scale-95 cursor-pointer"
                                >
                                  <Fingerprint size={13} />
                                  <span>اختبار بصمة الإصبع</span>
                                </button>
                              </div>
                            </div>
                          )}
                        </div>

                        {/* Auto Lock & Background Lock */}
                        <div className="flex flex-col justify-between p-3.5 bg-slate-50 dark:bg-slate-900 rounded-xl border border-slate-100 dark:border-slate-800 gap-3">
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-3">
                              <Clock
                                size={22}
                                className="text-amber-600 dark:text-amber-500 shrink-0"
                              />
                              <div>
                                <span className="text-sm font-bold block text-slate-700 dark:text-slate-200">
                                  قفل تلقائي بعد الخمول
                                </span>
                                <span className="text-[10px] text-slate-400">
                                  {formData.autoLockTimeout > 0
                                    ? `يقفل تلقائياً بعد ${formData.autoLockTimeout} دقيقة`
                                    : "القفل التلقائي بالمدة معطل"}
                                </span>
                              </div>
                            </div>
                            <input
                              type="range"
                              min="0"
                              max="60"
                              value={formData.autoLockTimeout || 0}
                              onChange={(e) => {
                                const val = Number(e.target.value);
                                setFormData({
                                  ...formData,
                                  autoLockTimeout: val,
                                });
                                onLiveSettingsChange?.({ autoLockTimeout: val });
                              }}
                              className="w-24 h-2 bg-slate-200 dark:bg-slate-700 rounded-lg appearance-none cursor-pointer accent-amber-500"
                            />
                          </div>

                          <div className="flex flex-wrap gap-1.5">
                            {[0, 1, 5, 15, 30, 60].map((mins) => (
                              <button
                                key={mins}
                                type="button"
                                onClick={() => {
                                  playClick();
                                  setFormData({ ...formData, autoLockTimeout: mins });
                                  onLiveSettingsChange?.({ autoLockTimeout: mins });
                                }}
                                className={`px-2 py-1 rounded-lg text-[10px] font-bold transition ${
                                  (formData.autoLockTimeout || 0) === mins
                                    ? "bg-amber-500 text-slate-950"
                                    : "bg-slate-200/70 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-300/60"
                                }`}
                              >
                                {mins === 0 ? "معطل" : `${mins} د`}
                              </button>
                            ))}
                          </div>

                          <div className="flex items-center justify-between pt-2 border-t border-slate-200 dark:border-slate-800">
                            <div>
                              <span className="text-xs font-bold block text-slate-700 dark:text-slate-200">
                                قفل فوري عند تصغير أو مغادرة التطبيق
                              </span>
                              <span className="text-[10px] text-slate-400">
                                يطلب الرمز فوراً عند العودة من الخلفية
                              </span>
                            </div>
                            <button
                              type="button"
                              onClick={() => {
                                const next = !formData.lockOnBackground;
                                playClick();
                                setFormData({ ...formData, lockOnBackground: next });
                                onLiveSettingsChange?.({ lockOnBackground: next });
                              }}
                              className={`relative w-10 h-6 rounded-full transition-colors shrink-0 ${
                                formData.lockOnBackground
                                  ? "bg-amber-500"
                                  : "bg-slate-300 dark:bg-slate-700"
                              }`}
                            >
                              <span
                                className={`absolute top-1 left-1 bg-white w-4 h-4 rounded-full shadow-sm transition-transform ${
                                  formData.lockOnBackground
                                    ? "translate-x-4"
                                    : "translate-x-0"
                                }`}
                              />
                            </button>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {/* Section 2: Operational Security */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {/* Strict Delete Card */}
                  <div className="bg-white dark:bg-slate-800 p-5 rounded-3xl border border-slate-200 dark:border-slate-700 shadow-sm flex flex-col justify-between">
                    <div>
                      <div className="flex justify-between items-start mb-3">
                        <Trash2
                          size={24}
                          className="text-red-500 dark:text-red-400 shrink-0"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            const newValue = !formData.strictDeleteMode;
                            if (
                              newValue &&
                              (!formData.pin || normalizeSecurityDigits(formData.pin).length < 4)
                            ) {
                              showDialog({
                                title: "تنبيه",
                                message:
                                  "يرجى تعيين كلمة مرور (PIN) للتطبيق أولاً.",
                                variant: "info",
                              });
                              return;
                            }
                            setFormData({
                              ...formData,
                              strictDeleteMode: newValue,
                            });
                            storage.logActivity(
                              "SECURITY",
                              newValue ? "تفعيل وضع الحذف الصارم" : "تعطيل وضع الحذف الصارم",
                            );
                          }}
                          className={`relative w-12 h-7 rounded-full transition-colors duration-300 ${
                            formData.strictDeleteMode
                              ? "bg-red-500"
                              : "bg-slate-300 dark:bg-slate-700"
                          }`}
                        >
                          <span
                            className={`absolute top-1 left-1 bg-white w-5 h-5 rounded-full shadow-sm transition-transform duration-300 ${
                              formData.strictDeleteMode
                                ? "translate-x-5"
                                : "translate-x-0"
                            }`}
                          ></span>
                        </button>
                      </div>
                      <h4 className="font-bold text-slate-800 dark:text-white mb-1">
                        الحذف الصارم
                      </h4>
                      <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                        طلب كلمة المرور عند محاولة حذف أي طلب أو منتج لمنع الخطأ
                        أو التلاعب.
                      </p>
                    </div>
                  </div>

                  {/* Privacy Mode Card */}
                  <div className="bg-white dark:bg-slate-800 p-5 rounded-3xl border border-slate-200 dark:border-slate-700 shadow-sm flex flex-col justify-between">
                    <div>
                      <div className="flex justify-between items-start mb-3">
                        <EyeOff
                          size={24}
                          className="text-amber-600 dark:text-amber-500 shrink-0"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            const next = !formData.enablePrivacyMode;
                            setFormData({
                              ...formData,
                              enablePrivacyMode: next,
                            });
                            onLiveSettingsChange?.({ enablePrivacyMode: next });
                          }}
                          className={`relative w-12 h-7 rounded-full transition-colors duration-300 ${
                            formData.enablePrivacyMode
                              ? "bg-amber-500"
                              : "bg-slate-300 dark:bg-slate-700"
                          }`}
                        >
                          <span
                            className={`absolute top-1 left-1 bg-white w-5 h-5 rounded-full shadow-sm transition-transform duration-300 ${
                              formData.enablePrivacyMode
                                ? "translate-x-5"
                                : "translate-x-0"
                            }`}
                          ></span>
                        </button>
                      </div>
                      <h4 className="font-bold text-slate-800 dark:text-white mb-1">
                        وضع الخصوصية
                      </h4>
                      <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                        إخفاء الأرقام المالية (الأرباح، الرواتب) من الشاشة
                        الرئيسية للحفاظ على السرية.
                      </p>
                    </div>
                  </div>
                </div>

                {/* Section 3: Data Encryption */}
                <div className="bg-white dark:bg-slate-800 rounded-3xl border border-slate-200 dark:border-slate-700 overflow-hidden shadow-sm">
                  <div className="bg-slate-50 dark:bg-slate-900/50 p-4 border-b border-slate-100 dark:border-slate-800 flex justify-between items-center">
                    <div className="flex items-center gap-3">
                      <Lock
                        size={24}
                        className="text-amber-600 dark:text-amber-500 shrink-0"
                      />
                      <div>
                        <h3 className="font-bold text-slate-800 dark:text-white">
                          تشفير النسخ الاحتياطية (AES-256-GCM)
                        </h3>
                        <p className="text-xs text-slate-500">
                          حماية الملفات المحلية والسحابية بكلمة مرور إضافية مشفرة
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setFormData({
                          ...formData,
                          enableBackupEncryption:
                            !formData.enableBackupEncryption,
                        })
                      }
                      className={`relative w-12 h-7 rounded-full transition-colors duration-300 ${
                        formData.enableBackupEncryption
                          ? "bg-amber-500"
                          : "bg-slate-300 dark:bg-slate-700"
                      }`}
                    >
                      <span
                        className={`absolute top-1 left-1 bg-white w-5 h-5 rounded-full shadow-sm transition-transform duration-300 ${
                          formData.enableBackupEncryption
                            ? "translate-x-5"
                            : "translate-x-0"
                        }`}
                      ></span>
                    </button>
                  </div>

                  {formData.enableBackupEncryption && (
                    <div className="p-6 bg-amber-50 dark:bg-amber-900/10 animate-slide-down space-y-4">
                      <div className="flex items-start gap-3">
                        <AlertTriangle
                          size={18}
                          className="text-amber-600 mt-0.5 shrink-0"
                        />
                        <p className="text-xs text-amber-800 dark:text-amber-300 leading-relaxed font-medium">
                          تنبيه هام: إذا نسيت كلمة مرور التشفير، لن تتمكن من
                          استعادة بياناتك من النسخ الاحتياطية المشفرة أبداً. احفظها في
                          مكان آمن.
                        </p>
                      </div>
                      <div>
                        <label className="text-xs font-bold text-slate-500 mb-2 block uppercase tracking-wider">
                          كلمة مرور التشفير
                        </label>
                        <div className="relative">
                          <input
                            type={showBackupKey ? "text" : "password"}
                            value={formData.backupEncryptionKey || ""}
                            onChange={(e) =>
                              setFormData({
                                ...formData,
                                backupEncryptionKey: e.target.value,
                              })
                            }
                            className="w-full p-3 pl-20 pr-4 bg-white dark:bg-slate-900 border-2 border-amber-200 dark:border-amber-800 rounded-xl outline-none focus:border-amber-500 text-sm font-mono text-slate-800 dark:text-white"
                            placeholder="اكتب كلمة مرور قوية..."
                          />
                          <div className="absolute left-3 top-1/2 -translate-y-1/2 flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => setShowBackupKey(!showBackupKey)}
                              className="text-slate-400 hover:text-amber-500 transition"
                              aria-label="إظهار أو إخفاء كلمة مرور التشفير"
                            >
                              {showBackupKey ? <EyeOff size={16} /> : <Eye size={16} />}
                            </button>
                            <KeyRound size={16} className="text-slate-400" />
                          </div>
                        </div>
                        {backupKeyStrength && (
                          <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <span
                                className={`text-[10px] font-black px-2 py-0.5 rounded-full ${
                                  backupKeyStrength.level === "strong"
                                    ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                                    : backupKeyStrength.level === "medium"
                                      ? "bg-amber-500/15 text-amber-600 dark:text-amber-400"
                                      : "bg-rose-500/15 text-rose-600 dark:text-rose-400"
                                }`}
                              >
                                قوة كلمة التشفير: {backupKeyStrength.label}
                              </span>
                              <span className="text-[10px] text-slate-500 dark:text-slate-400">
                                {backupKeyStrength.hint}
                              </span>
                            </div>
                            <button
                              type="button"
                              disabled={isTestingCrypto || !formData.backupEncryptionKey}
                              onClick={async () => {
                                playClick();
                                setIsTestingCrypto(true);
                                try {
                                  const ok = await verifyEncryptionRoundTrip(
                                    formData.backupEncryptionKey || "",
                                  );
                                  if (ok) {
                                    playSuccess();
                                    showDialog({
                                      title: "نجاح اختبار التشفير",
                                      message:
                                        "تم تشفير وفك تشفير بيانات تجريبية بنجاح عبر خوارزمية AES-256-GCM.",
                                      variant: "success",
                                    });
                                  } else {
                                    throw new Error("فشل التحقق المتبادل للتشفير");
                                  }
                                } catch (err: any) {
                                  playError();
                                  showDialog({
                                    title: "تنبيه التشفير",
                                    message: err?.message || "تعذر إجراء اختبار التشفير.",
                                    variant: "danger",
                                  });
                                } finally {
                                  setIsTestingCrypto(false);
                                }
                              }}
                              className="px-3 py-1 bg-amber-500/15 hover:bg-amber-500/25 text-amber-700 dark:text-amber-300 font-bold text-[11px] rounded-lg transition disabled:opacity-50"
                            >
                              {isTestingCrypto ? "جاري الاختبار..." : "اختبار التشفير الآن"}
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </div>

                {/* Section 4: Account Recovery */}
                <div className="bg-white dark:bg-slate-800 rounded-3xl border border-slate-200 dark:border-slate-700 overflow-hidden shadow-sm">
                  <div className="bg-slate-50 dark:bg-slate-900/50 p-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <ShieldCheck
                        size={24}
                        className="text-amber-600 dark:text-amber-500 shrink-0"
                      />
                      <div>
                        <h3 className="font-bold text-slate-800 dark:text-white">
                          استعادة الحساب
                        </h3>
                        <p className="text-xs text-slate-500">
                          لإعادة تعيين كلمة المرور عند النسيان
                        </p>
                      </div>
                    </div>
                    <span
                      className={`text-[10px] font-black px-2.5 py-1 rounded-full ${
                        hasRecoveryQuestion
                          ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                          : "bg-slate-200 dark:bg-slate-700 text-slate-500 dark:text-slate-300"
                      }`}
                    >
                      {hasRecoveryQuestion ? "مجهز ✓" : "غير مكتمل"}
                    </span>
                  </div>

                  <div className="p-6 space-y-4">
                    <div>
                      <label className="text-xs font-bold text-slate-500 mb-1.5 block">
                        سؤال الأمان
                      </label>
                      <input
                        type="text"
                        value={formData.securityQuestion || ""}
                        onChange={(e) =>
                          setFormData({
                            ...formData,
                            securityQuestion: e.target.value,
                          })
                        }
                        className="w-full p-3 bg-slate-50 dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700 outline-none focus:ring-2 focus:ring-amber-500 text-sm font-bold text-slate-800 dark:text-white transition-all focus:bg-white dark:focus:bg-slate-850"
                        placeholder="مثال: ما هو اسم أول مدرسة؟"
                      />
                    </div>
                    <div>
                      <label className="text-xs font-bold text-slate-500 mb-1.5 block">
                        الإجابة السرية
                      </label>
                      <div className="relative group">
                        <input
                          type={showSecurityAnswer ? "text" : "password"}
                          value={formData.securityAnswer || ""}
                          onChange={(e) =>
                            setFormData({
                              ...formData,
                              securityAnswer: e.target.value,
                            })
                          }
                          className="w-full p-3 pl-16 bg-slate-50 dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700 outline-none focus:ring-2 focus:ring-amber-500 text-sm font-bold text-slate-800 dark:text-white transition-all focus:bg-white dark:focus:bg-slate-850"
                          placeholder="الإجابة..."
                        />
                        <div className="absolute left-3 top-1/2 -translate-y-1/2 flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setShowSecurityAnswer(!showSecurityAnswer)}
                            className="text-slate-400 hover:text-amber-500 transition"
                            aria-label="إظهار أو إخفاء الإجابة السرية"
                          >
                            {showSecurityAnswer ? <EyeOff size={16} /> : <Eye size={16} />}
                          </button>
                          <Unlock
                            size={16}
                            className="text-slate-400 group-focus-within:text-amber-500 transition-colors"
                          />
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                <div className="text-center pt-4 space-y-4">
                  {/* Password Recovery Info */}
                  <div className="bg-amber-50 dark:bg-amber-950/20 p-4 rounded-2xl border border-amber-100 dark:border-amber-900/30 text-right">
                    <div className="flex items-center gap-2 text-amber-600 dark:text-amber-400 mb-1">
                      <Mail size={16} />
                      <span className="font-bold text-xs">استعادة كلمة المرور تلقائياً</span>
                    </div>
                    <p className="text-[10px] text-amber-800 dark:text-amber-300 leading-relaxed">
                      عند نسيانك لكلمة المرور، يمكنك طلب إرسالها إلى بريدك الإلكتروني المسجل في "تبويبة السحاب" (Google Drive). 
                      اجعل حسابك مرتبطاً دائماً لضمان عدم فقدان الوصول للنظام.
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={handleOpenAuditLog}
                    className="text-xs font-bold text-slate-400 hover:text-slate-600 dark:hover:text-slate-300 flex items-center justify-center gap-1 transition mx-auto"
                  >
                    <Activity size={14} /> عرض سجل النشاطات الأمنية (Audit Log)
                  </button>
                </div>
              </div>
              );
            })()}

            {activeTab === "cloud" && (
              <div className="space-y-6 animate-fade-in max-w-2xl mx-auto text-sm">
                {/* Connection Status Dashboard */}
                <div
                  className={`p-5 rounded-3xl border transition-all duration-300 ${
                    isConnected
                      ? "bg-gradient-to-br from-amber-50 to-amber-50/30 dark:from-amber-950/20 dark:to-transparent border-amber-100 dark:border-amber-900/30 shadow-md shadow-amber-500/5"
                      : "bg-slate-50 dark:bg-slate-900/40 border-slate-200 dark:border-slate-800"
                  }`}
                >
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-4">
                      <div
                        className={`w-14 h-14 rounded-full flex items-center justify-center border-4 transition-all duration-300 shrink-0 ${
                          isConnected
                            ? "bg-amber-100 border-white text-amber-600 dark:bg-amber-900/50 dark:border-amber-950 dark:text-amber-400 shadow-md shadow-amber-500/20"
                            : "bg-slate-200 border-white text-slate-400 dark:bg-slate-800 dark:border-slate-800"
                        }`}
                      >
                        {isConnected ? (
                          <Cloud size={28} />
                        ) : (
                          <CloudOff size={28} />
                        )}
                      </div>
                      <div>
                        <h3
                          className={`text-lg font-black ${
                            isConnected
                              ? "text-amber-700 dark:text-amber-300"
                              : "text-slate-600 dark:text-slate-300"
                          }`}
                        >
                          {isConnected
                            ? "متصل بالسحابة الذكية"
                            : "غير متصل بالسحاب"}
                        </h3>
                        <p className="text-xs text-slate-500 dark:text-slate-400 font-medium mt-0.5">
                          {isConnected
                            ? navigator.onLine
                              ? "المزامنة التلقائية مفعلة وجاهزة"
                              : "الجلسة محفوظة (وضع عدم الاتصال)"
                            : "البيانات مسجلة محلياً فقط على هذا الجهاز"}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      {onOpenCloudHub && (
                        <button
                          type="button"
                          onClick={() => {
                            playClick(formData);
                            onOpenCloudHub();
                          }}
                          className="px-3 py-1.5 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[11px] font-bold text-slate-700 dark:text-slate-200 hover:border-amber-400 transition flex items-center gap-1.5 shadow-sm"
                          title="فتح مركز الربط السحابي"
                        >
                          <Cloud size={14} className="text-amber-500" />
                          <span className="hidden sm:inline">مركز السحابة</span>
                        </button>
                      )}
                      {isConnected && (
                        <div className="text-right hidden sm:block">
                          <div className="text-[10px] text-slate-400 font-bold uppercase tracking-wider mb-1">
                            حالة الاتصال
                          </div>
                          <div className="flex items-center gap-1.5 justify-end">
                            <span
                              className={`w-2.5 h-2.5 rounded-full ${
                                navigator.onLine ? "bg-emerald-500" : "bg-amber-500"
                              }`}
                            />
                            <span
                              className={`text-xs font-bold font-mono ${
                                navigator.onLine
                                  ? "text-emerald-600 dark:text-emerald-400"
                                  : "text-amber-600 dark:text-amber-400"
                              }`}
                            >
                              {navigator.onLine ? "نشط" : "أوفلاين"}
                            </span>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>

                  {!isConnected && (
                    <div className="mt-4 pt-4 border-t border-slate-200/80 dark:border-slate-800 flex flex-wrap items-center gap-2.5">
                      <button
                        type="button"
                        onClick={handleQuickCloudConnect}
                        disabled={isCloudConnecting || isProcessing}
                        className="flex-1 min-w-[200px] py-3 px-5 bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-600 hover:to-amber-700 text-slate-950 font-black text-xs rounded-2xl shadow-md transition active:scale-[0.98] flex items-center justify-center gap-2.5 disabled:opacity-60"
                      >
                        {isCloudConnecting ? (
                          <Loader2 size={17} className="animate-spin" />
                        ) : (
                          <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                            <path fill="#1e293b" d="M21.35 11.1h-9.17v2.73h6.51c-.33 3.81-3.5 5.44-6.5 5.44C8.36 19.27 5 16.25 5 12c0-4.1 3.2-7.27 7.2-7.27 3.09 0 4.9 1.97 4.9 1.97L19 4.72S16.56 2 12.1 2C6.42 2 2.03 6.8 2.03 12c0 5.05 4.13 10 10.22 10 5.35 0 9.25-3.67 9.25-9.09 0-1.15-.15-1.81-.15-1.81z" />
                          </svg>
                        )}
                        <span>
                          {isCloudConnecting
                            ? "جاري فتح بوابة الربط..."
                            : "ربط حساب Google Drive الآن"}
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setShowManual(true);
                          setTimeout(() => {
                            document
                              .getElementById("manual-connection-wizard")
                              ?.scrollIntoView({ behavior: "smooth", block: "center" });
                          }, 80);
                          playClick(formData);
                        }}
                        className="py-3 px-4 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:border-amber-400 text-slate-700 dark:text-slate-200 font-bold text-xs rounded-2xl transition flex items-center justify-center gap-2 shadow-sm"
                      >
                        <LinkIcon size={15} className="text-amber-500" />
                        <span>الربط اليدوي بالرمز</span>
                      </button>
                    </div>
                  )}

                  {isConnected && (() => {
                    const effectiveName =
                      userInfo?.name ||
                      formData.googleDriveConnectedUser?.name ||
                      "حساب Google المعتمد";
                    const effectiveEmail =
                      userInfo?.email ||
                      formData.googleDriveConnectedUser?.email ||
                      sessionHealth?.email ||
                      (navigator.onLine ? "جاري التحقق من البريد..." : "متصل في وضع عدم الاتصال");
                    const effectivePicture =
                      userInfo?.picture || formData.googleDriveConnectedUser?.picture;
                    const lastSyncRaw = (() => {
                      try {
                        return localStorage.getItem("last_auto_sync") || bgSyncDiagnostics?.lastAutoSync || null;
                      } catch {
                        return bgSyncDiagnostics?.lastAutoSync || null;
                      }
                    })();

                    return (
                      <div className="mt-4 pt-6 border-t border-amber-200/50 dark:border-amber-800/30">
                        <div className="bg-gradient-to-b from-slate-50/80 to-white dark:from-slate-900/60 dark:to-slate-900/40 rounded-[2.5rem] p-6 border border-slate-100 dark:border-slate-800 shadow-sm relative overflow-hidden">
                          {/* Decorative Pattern */}
                          <div className="absolute top-0 left-0 w-full h-24 bg-gradient-to-b from-amber-500/5 to-transparent pointer-events-none"></div>

                          <div className="flex flex-col items-center text-center relative z-10">
                            {/* Profile Image with Status Ring */}
                            <div className="relative mb-5">
                              <div className="absolute inset-0 bg-amber-500/20 rounded-full blur-xl"></div>
                              {effectivePicture ? (
                                <img
                                  src={effectivePicture}
                                  referrerPolicy="no-referrer"
                                  alt="Profile"
                                  className="w-24 h-24 rounded-full border-4 border-white dark:border-slate-800 shadow-2xl relative z-10 object-cover"
                                />
                              ) : (
                                <div className="w-24 h-24 rounded-full bg-gradient-to-br from-amber-100 to-amber-200 dark:from-amber-900/40 dark:to-amber-800/20 flex items-center justify-center text-amber-600 dark:text-amber-400 border-4 border-white dark:border-slate-800 shadow-xl relative z-10">
                                  <UserCircle size={56} />
                                </div>
                              )}
                              <div
                                className={`absolute bottom-1 right-1 w-6 h-6 rounded-full border-[3px] border-white dark:border-slate-900 shadow-lg z-20 ${
                                  navigator.onLine ? "bg-emerald-500" : "bg-amber-500"
                                }`}
                              />
                            </div>

                            {/* Identity Info */}
                            <div className="space-y-1.5 mb-5">
                              <h4 className="text-xl font-black text-slate-800 dark:text-white tracking-tight">
                                {effectiveName}
                              </h4>
                              <div className="flex items-center justify-center gap-1.5 py-1 px-3 bg-slate-100/70 dark:bg-slate-800/60 rounded-full border border-slate-200/70 dark:border-slate-700/50">
                                <AtSign size={13} className="text-amber-500 shrink-0" />
                                <span className="text-xs font-bold text-slate-600 dark:text-slate-300 font-mono truncate max-w-[230px]">
                                  {effectiveEmail}
                                </span>
                              </div>
                            </div>

                            {/* Status Badges */}
                            <div className="flex flex-wrap items-center justify-center gap-2 mb-6">
                              <div className="px-3.5 py-2 bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-100 dark:border-emerald-900/50 rounded-2xl text-emerald-700 dark:text-emerald-400 text-[10px] font-black tracking-wide flex items-center gap-1.5">
                                <div className="w-2 h-2 rounded-full bg-emerald-500"></div>
                                {sessionHealth?.permanentlyConnected ? "اتصال دائم ومستمر" : "مفعّل ومرتبط"}
                              </div>
                              <div className="px-3.5 py-2 bg-sky-50 dark:bg-sky-950/30 border border-sky-100 dark:border-sky-900/50 rounded-2xl text-sky-700 dark:text-sky-400 text-[10px] font-black flex items-center gap-1.5">
                                <Database size={12} />
                                {cloudFiles.length} نسخة بالسحابة
                              </div>
                              <div className="px-3.5 py-2 bg-amber-50 dark:bg-amber-950/20 border border-amber-100 dark:border-amber-900/30 rounded-2xl text-amber-700 dark:text-amber-400 text-[10px] font-black flex items-center gap-1.5">
                                <Calendar size={12} />
                                {lastSyncRaw
                                  ? `آخر مزامنة: ${new Date(lastSyncRaw).toLocaleTimeString("ar-EG", { hour: "2-digit", minute: "2-digit" })}`
                                  : `منذ: ${new Date(formData.googleDriveConnectedUser?.connectedAt || Date.now()).toLocaleDateString("ar-SA")}`}
                              </div>
                            </div>

                            {/* Quick Connected Actions */}
                            <div className="w-full pt-5 border-t border-slate-100 dark:border-slate-800/80 grid grid-cols-2 sm:grid-cols-5 gap-2">
                              <button
                                type="button"
                                onClick={handleForcePush}
                                disabled={isPushing || isProcessing}
                                className="flex items-center justify-center gap-1.5 px-3 py-2.5 bg-emerald-500 hover:bg-emerald-600 text-white rounded-2xl transition font-bold text-xs shadow-sm disabled:opacity-50"
                              >
                                {isPushing ? <Loader2 size={15} className="animate-spin" /> : <UploadCloud size={15} />}
                                <span>مزامنة الآن</span>
                              </button>
                              <button
                                type="button"
                                onClick={handleForcePull}
                                disabled={isPulling || isProcessing}
                                className="flex items-center justify-center gap-1.5 px-3 py-2.5 bg-sky-50 dark:bg-sky-950/40 hover:bg-sky-100 dark:hover:bg-sky-900/50 text-sky-700 dark:text-sky-300 border border-sky-200 dark:border-sky-800/60 rounded-2xl transition font-bold text-xs disabled:opacity-50"
                              >
                                {isPulling ? <Loader2 size={15} className="animate-spin" /> : <DownloadCloud size={15} />}
                                <span>استيراد</span>
                              </button>
                              <button
                                type="button"
                                onClick={handleQuickTestCloud}
                                disabled={isTestingCloudConn}
                                className="flex items-center justify-center gap-1.5 px-3 py-2.5 bg-white dark:bg-slate-800 hover:border-amber-400 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 rounded-2xl transition font-bold text-xs disabled:opacity-50"
                              >
                                {isTestingCloudConn ? <Loader2 size={15} className="animate-spin" /> : <ShieldCheck size={15} className="text-amber-500" />}
                                <span>فحص الاتصال</span>
                              </button>
                              <button
                                type="button"
                                onClick={handleRefreshCloudSession}
                                disabled={isRefreshingSession || isProcessing}
                                className="flex items-center justify-center gap-1.5 px-3 py-2.5 bg-white dark:bg-slate-800 hover:border-sky-400 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 rounded-2xl transition font-bold text-xs disabled:opacity-50"
                              >
                                {isRefreshingSession ? <Loader2 size={15} className="animate-spin" /> : <RefreshCw size={15} className="text-sky-500" />}
                                <span>تحديث الجلسة</span>
                              </button>
                              <button
                                type="button"
                                onClick={handleDisconnect}
                                disabled={isProcessing}
                                className="col-span-2 sm:col-span-1 flex items-center justify-center gap-1.5 px-3 py-2.5 bg-red-50 text-red-600 hover:bg-red-600 hover:text-white dark:bg-red-950/30 dark:text-red-400 dark:hover:bg-red-600 dark:hover:text-white rounded-2xl transition font-bold text-xs disabled:opacity-50"
                              >
                                {isProcessing ? <Loader2 size={15} className="animate-spin" /> : <LogOut size={15} />}
                                <span>فصل الحساب</span>
                              </button>
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })()}
                </div>

                {/* Smart Recommendation Board */}
                {(() => {
                  if (!isConnected) {
                    return (
                      <div className="bg-amber-500/10 border border-amber-500/20 text-amber-800 dark:text-amber-400 p-4 rounded-2xl flex items-start gap-3">
                        <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5 text-amber-500 animate-bounce" />
                        <div className="space-y-1">
                          <div className="font-bold text-xs">
                            توصية أمنية للمحافظة على أعمالك
                          </div>
                          <p className="text-[11px] leading-relaxed opacity-95">
                            بيانات الملابس، الملاحظات، معلومات العملاء،
                            والعمليات المالية مسجلة محلياً في متصفحك فحسب. يرجى
                            المزامنة والربط بـ Google Drive الآن لضمان رجوعها في
                            أي وقت ومن أي هاتف آخر.
                          </p>
                        </div>
                      </div>
                    );
                  }

                  if (cloudFiles.length === 0) {
                    return (
                      <div className="bg-amber-500/10 border border-amber-500/20 text-amber-800 dark:text-amber-400 p-4 rounded-2xl flex items-start gap-3">
                        <Sparkles className="w-5 h-5 shrink-0 mt-0.5 text-amber-500 animate-pulse" />
                        <div className="space-y-1">
                          <div className="font-bold text-xs">
                            نظام {formData.appName || "أندرو"} الذكي: الحساب متصل ولكن لا تتوفر أي نسخة
                            بالسحاب بعد!
                          </div>
                          <p className="text-[11px] leading-relaxed opacity-95">
                            لم نجد أي نسخ سحابية مخزنة على الحساب الحالي بعد.
                            ننصحك بالضغط على زر{" "}
                            <strong>دفع البيانات للسحاب</strong> الآن لرفع نسختك
                            الأولى وتأمينها.
                          </p>
                        </div>
                      </div>
                    );
                  }

                  const latestFile = cloudFiles[0];
                  const latestFileDate = new Date(
                    latestFile.modifiedTime || latestFile.createdTime
                  );
                  const hoursAgo = Math.max(
                    0,
                    (Date.now() - latestFileDate.getTime()) / (1000 * 60 * 60)
                  );

                  if (hoursAgo > 24) {
                    return (
                      <div className="bg-amber-500/10 border border-amber-500/20 text-amber-800 dark:text-amber-400 p-4 rounded-2xl flex items-start gap-3">
                        <Clock className="w-5 h-5 shrink-0 mt-0.5 text-amber-500 animate-pulse" />
                        <div className="space-y-1">
                          <div className="font-bold text-xs">
                            مضى أكثر من {Math.floor(hoursAgo)} ساعة على آخر نسخة
                            احتياطية سحابية!
                          </div>
                          <p className="text-[11px] leading-relaxed opacity-95">
                            تعديلاتك الحالية وتحديثات العملاء لم ترفع بعد للنسخة
                            المشتركة بالسحابة. يُستحسن الضغط على{" "}
                            <strong>دفع البيانات للسحاب</strong> الآن للتأكد من
                            شمولها الحفظ التام.
                          </p>
                        </div>
                      </div>
                    );
                  }

                  return (
                    <div className="bg-emerald-500/10 border border-emerald-500/20 text-emerald-800 dark:text-emerald-400 p-4 rounded-2xl flex items-start gap-3">
                      <CheckCircle2 className="w-5 h-5 shrink-0 mt-0.5 text-emerald-500 animate-pulse" />
                      <div className="space-y-1">
                        <div className="font-bold text-xs">
                          نظام الأمان الذكي: بياناتك مؤمنة بالكامل على سحابتك!
                        </div>
                        <p className="text-[11px] leading-relaxed opacity-95">
                          تم تسجيل ومطابقة سلامة البيانات السحابية (آخر رصد: منذ{" "}
                          {hoursAgo < 1
                            ? "أقل من ساعة"
                            : `${Math.floor(hoursAgo)} ساعات`}
                          ). نظام المزامنة الذاتية مستمر بحماية وريادة عملك على
                          {" "}{formData.appName || "أندرو"}.
                        </p>
                      </div>
                    </div>
                  );
                })()}

                {/* Storage Analytics Bar */}
                <div className="bg-white dark:bg-slate-800 p-5 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-sm">
                  <div className="flex justify-between items-center mb-3">
                    <h4 className="font-bold text-slate-700 dark:text-white text-sm flex items-center gap-2">
                      <PieChart size={16} /> تحليل تخزين التطبيق
                    </h4>
                    <span className="text-xs font-bold text-slate-500 font-mono">
                      {localStorageStats.totalMB} MB مستخدم
                    </span>
                  </div>
                  <div className="h-4 w-full bg-slate-100 dark:bg-slate-900 rounded-full overflow-hidden flex">
                    <div
                      className="h-full bg-amber-500 transition-all duration-500"
                      style={{
                        width: `${localStorageStats.percentages.data}%`,
                      }}
                      title={`بيانات نصية: ${localStorageStats.textMB} MB`}
                    ></div>
                    <div
                      className="h-full bg-sky-500 transition-all duration-500"
                      style={{
                        width: `${localStorageStats.percentages.images}%`,
                      }}
                      title={`صور: ${localStorageStats.imageMB} MB`}
                    ></div>
                  </div>
                  <div className="flex gap-4 mt-3">
                    <div className="flex items-center gap-2 text-xs font-bold text-slate-600 dark:text-slate-400">
                      <div className="w-3 h-3 rounded-full bg-amber-500"></div>
                      <span>بيانات نصية ({localStorageStats.textMB} MB)</span>
                    </div>
                    <div className="flex items-center gap-2 text-xs font-bold text-slate-600 dark:text-slate-400">
                      <div className="w-3 h-3 rounded-full bg-sky-500"></div>
                      <span>
                        صور وفهارس ({localStorageStats.breakdown.images.count}{" "}
                        صورة)
                      </span>
                    </div>
                  </div>
                </div>

                {/* Auto Sync Settings */}
                <div className="bg-white dark:bg-slate-800 p-6 rounded-3xl border border-slate-200 dark:border-slate-700 shadow-sm space-y-6">
                  <div className="flex items-center gap-3">
                    <div className="p-2.5 bg-amber-500/10 rounded-xl">
                      <RefreshCw size={22} className="text-amber-500 animate-spin-slow" />
                    </div>
                    <div>
                      <h4 className="font-bold text-slate-800 dark:text-white text-base">المزامنة الذكية والصامتة 🔄</h4>
                      <p className="text-[10px] text-slate-500 dark:text-slate-400">تحكم في وتيرة حفظ بياناتك تلقائياً على السحابة</p>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-3 font-sans">
                    {[
                      { id: 'realtime', label: 'مزامنة فورية', desc: 'يتم الرفع فوراً عند أي تعديل (الأكثر أماناً)', icon: RefreshCw },
                      { id: 'hourly', label: 'كل ساعة', desc: 'يتم الرفع تلقائياً كل 60 دقيقة في الخلفية', icon: Clock },
                      { id: 'daily', label: 'يومياً', desc: 'نسخة احتياطية واحدة شاملة كل 24 ساعة', icon: CalendarDays },
                      { id: 'startup', label: 'عند الفتح', desc: 'يتم الفحص والمزامنة فور تشغيل التطبيق', icon: Home },
                      { id: 'manual', label: 'يدوي فقط', desc: 'أنت من يقرر متى يتم الرفع (توفير للبيانات)', icon: Lock },
                    ].map((mode) => {
                      const isActive = (!formData.syncFrequency && mode.id === 'realtime') || formData.syncFrequency === mode.id;
                      const Icon = mode.icon;
                      
                      // Dynamic styling based on the active mode ID to make them incredibly interactive and fun
                      const styleMap: Record<string, { card: string; icon: string; dot: string; text: string }> = {
                        realtime: {
                          card: "bg-amber-500/5 border-amber-500/80 dark:bg-amber-500/10 dark:border-amber-500 shadow-[0_4px_20px_rgba(245,158,11,0.06)] hover:scale-[1.015] active:scale-[0.985] duration-200",
                          icon: "bg-amber-500 text-white shadow-md shadow-amber-500/30",
                          dot: "bg-amber-500 shadow-[0_0_8px_rgba(245,158,11,0.7)] animate-pulse",
                          text: "text-amber-800 dark:text-amber-400 font-black",
                        },
                        hourly: {
                          card: "bg-blue-500/5 border-blue-500/80 dark:bg-blue-500/10 dark:border-blue-500 shadow-[0_4px_20px_rgba(59,130,246,0.06)] hover:scale-[1.015] active:scale-[0.985] duration-200",
                          icon: "bg-blue-500 text-white shadow-md shadow-blue-500/30",
                          dot: "bg-blue-500 shadow-[0_0_8px_rgba(59,130,246,0.7)] animate-pulse",
                          text: "text-blue-800 dark:text-blue-400 font-black",
                        },
                        daily: {
                          card: "bg-indigo-500/5 border-indigo-500/80 dark:bg-indigo-500/10 dark:border-indigo-500 shadow-[0_4px_20px_rgba(99,102,241,0.06)] hover:scale-[1.015] active:scale-[0.985] duration-200",
                          icon: "bg-indigo-500 text-white shadow-md shadow-indigo-500/30",
                          dot: "bg-indigo-500 shadow-[0_0_8px_rgba(99,102,241,0.7)] animate-pulse",
                          text: "text-indigo-800 dark:text-indigo-400 font-black",
                        },
                        startup: {
                          card: "bg-emerald-500/5 border-emerald-500/80 dark:bg-emerald-500/10 dark:border-emerald-500 shadow-[0_4px_20px_rgba(16,185,129,0.06)] hover:scale-[1.015] active:scale-[0.985] duration-200",
                          icon: "bg-emerald-500 text-white shadow-md shadow-emerald-500/30",
                          dot: "bg-emerald-500 shadow-[0_0_8px_rgba(16,185,129,0.7)] animate-pulse",
                          text: "text-emerald-800 dark:text-emerald-400 font-black",
                        },
                        manual: {
                          card: "bg-slate-500/5 border-slate-500/80 dark:bg-slate-500/10 dark:border-slate-500 shadow-[0_4px_20px_rgba(100,116,139,0.06)] hover:scale-[1.015] active:scale-[0.985] duration-200",
                          icon: "bg-slate-500 text-white shadow-md shadow-slate-500/30",
                          dot: "bg-slate-500 shadow-[0_0_8px_rgba(100,116,139,0.7)] animate-pulse",
                          text: "text-slate-800 dark:text-slate-300 font-black",
                        }
                      };

                      const currentStyles = isActive ? styleMap[mode.id] : {
                        card: "bg-slate-50/80 border-slate-100 dark:bg-slate-900/30 hover:bg-slate-100 dark:hover:bg-slate-900/50 hover:scale-[1.01] hover:border-slate-200 dark:hover:border-slate-800 active:scale-[0.99] duration-200",
                        icon: "bg-slate-200/80 dark:bg-slate-800 text-slate-500 dark:text-slate-400 group-hover:text-slate-700 dark:group-hover:text-slate-300",
                        dot: "",
                        text: "text-slate-700 dark:text-slate-300 font-bold",
                      };

                      return (
                        <button
                          key={mode.id}
                          type="button"
                          onClick={async () => {
                            const updated = { ...formData, syncFrequency: mode.id as any };
                            setFormData(updated);
                            if (onInstantSave) onInstantSave(updated);
                            if (mode.id !== "manual" && updated.showSyncProgressNotification !== false) {
                              if (
                                Capacitor.getPlatform() === "web" &&
                                !isElectron() &&
                                typeof window !== "undefined" &&
                                "Notification" in window &&
                                Notification.permission === "default"
                              ) {
                                await requestWebNotificationPermission();
                              } else if (Capacitor.getPlatform() === "android") {
                                try {
                                  const nativeBg = getNativeBackgroundNotificationsPlugin();
                                  const perms = await nativeBg?.checkBackgroundPermissions?.();
                                  if (perms && perms.notificationsGranted === false) {
                                    await nativeBg?.requestNotificationPermissionNative?.({ promptOnly: false });
                                  }
                                } catch {}
                              }
                            }
                            void registerBackgroundSync(
                              updated.syncFrequency || "realtime",
                              Boolean(updated.wifiOnlySync),
                              updated.showSyncProgressNotification !== false
                            ).then(() => getBackgroundSyncDiagnostics().then(setBgSyncDiagnostics).catch(() => {}));
                            playClick(formData);
                            hapticImpactLight();

                            // Show nice interactive confirmation
                            if (mode.id === 'realtime') {
                              showDialog({
                                title: "تم تفعيل المزامنة الفورية ⚡",
                                message: `رائع! تم ضبط النظام على وضع الحفظ الآمن واللحظي. سيقوم ${formData.appName || "أندرو"} برصد أي تحديث للبيانات وصور القياسات ورفعها فوراً وصامتاً إلى سحابتك دون أي تدخل منك.`,
                                variant: "success"
                              });
                            } else if (mode.id === 'hourly') {
                              showDialog({
                                title: "تم تفعيل المزامنة كل ساعة 🕒",
                                message: "ممتاز! تم جدولة المزامنة التلقائية لتعمل كل 60 دقيقة في الخلفية بهدوء تام، لتوفير استهلاك الطاقة والإنترنت مع ضمان حماية بياناتك.",
                                variant: "success"
                              });
                            } else if (mode.id === 'daily') {
                              showDialog({
                                title: "تم تفعيل المزامنة اليومية 📅",
                                message: "تم الضبط! سيقوم النظام بحفظ نسخة أمنية شاملة لجميع بياناتك مرة واحدة كل 24 ساعة في الخلفية بشكل آمن وصامت.",
                                variant: "success"
                              });
                            } else if (mode.id === 'startup') {
                              showDialog({
                                title: "تم تفعيل المزامنة عند الفتح 🚀",
                                message: `مكتمل! سيقوم ${formData.appName || "أندرو"} بفحص السحابة ومزامنة آخر تعديلاتك فور تشغيل التطبيق لتضمن البدء دائماً بأحدث نسخة لبياناتك.`,
                                variant: "success"
                              });
                            } else {
                              showDialog({
                                title: "تم تفعيل المزامنة اليدوية 🔒",
                                message: "تنبيه: تم إيقاف المزامنة التلقائية لتوفير استهلاك البيانات. يرجى تذكر الضغط على 'مزامنة ودفع للسحاب' لحفظ وتأمين بياناتك يدوياً عند الحاجة.",
                                variant: "info"
                              });
                            }
                          }}
                          className={`group relative p-4 rounded-2xl border-2 transition-all flex items-center gap-4 text-right cursor-pointer ${currentStyles.card}`}
                        >
                          <div className={`p-2.5 rounded-xl transition-all duration-250 flex items-center justify-center ${currentStyles.icon}`}>
                            <Icon size={20} className={isActive && mode.id === 'realtime' ? "animate-spin-slow" : ""} />
                          </div>
                          
                          <div className="flex-1">
                            <div className="flex items-center justify-between font-sans">
                              <span className={`text-sm transition-colors duration-200 ${currentStyles.text}`}>
                                {mode.label}
                              </span>
                              {isActive && (
                                <div className={`w-2.5 h-2.5 rounded-full ${currentStyles.dot}`} />
                              )}
                            </div>
                            <p className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5 font-sans leading-normal">
                              {mode.desc}
                            </p>
                          </div>
                        </button>
                      );
                    })}
                  </div>

                  {/* Live Status Simulation / Indicator Dashboard */}
                  <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-900/50 border border-slate-100 dark:border-slate-800 space-y-3 font-sans">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-widest">مراقب المزامنة الحيّ والفعال</span>
                      <span className="flex items-center gap-1.5">
                        <span className={`w-2 h-2 rounded-full ${isConnected ? "bg-emerald-500 animate-ping" : "bg-amber-500 animate-pulse"}`} />
                        <span className={`text-[10px] font-black ${isConnected ? "text-emerald-600 dark:text-emerald-400" : "text-amber-600 dark:text-amber-400"}`}>
                          {isConnected ? "مفعل ومراقب نشط" : "غير مرتبط بالكامل"}
                        </span>
                      </span>
                    </div>

                    {!isConnected ? (
                      <div className="text-right space-y-2">
                        <p className="text-[11px] text-amber-700 dark:text-amber-400 leading-relaxed font-bold">
                          ⚠️ وضع المزامنة ({!formData.syncFrequency ? "المزامنة الفورية" : formData.syncFrequency === 'hourly' ? "المزامنة كل ساعة" : formData.syncFrequency === 'daily' ? "المزامنة اليومية" : formData.syncFrequency === 'startup' ? "المزامنة عند الفتح" : "المزامنة اليدوية"}) معطل مؤقتاً!
                        </p>
                        <p className="text-[10px] text-slate-500 dark:text-slate-400 leading-relaxed">
                          مزامنتك الذكية لن تعمل تلقائياً في الخلفية حتى ترتبط بحساب Google Drive. اضغط على الزر بالأسفل لبدء الربط فوراً وتأمين بيانات عملك.
                        </p>
                        <button
                          type="button"
                          onClick={handleQuickCloudConnect}
                          disabled={isCloudConnecting}
                          className="w-full mt-2 py-2 bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-600 hover:to-amber-700 text-slate-950 font-black text-[11px] rounded-xl transition shadow-md flex items-center justify-center gap-1.5 active:scale-[0.98] disabled:opacity-60"
                        >
                          {isCloudConnecting ? <Loader2 size={14} className="animate-spin" /> : <LinkIcon size={14} />}
                          <span>اربط حسابك السحابي لتفعيل المزامنة الآن</span>
                        </button>
                      </div>
                    ) : (() => {
                      const freq = formData.syncFrequency || 'realtime';
                      if (freq === 'realtime') {
                        return (
                          <div className="space-y-1 text-right">
                            <div className="text-xs font-bold text-emerald-600 dark:text-emerald-400 flex items-center gap-1.5 justify-end">
                              <CheckCircle2 size={14} className="text-emerald-500 animate-pulse" />
                              <span>وضع الأمان اللحظي الشامل</span>
                            </div>
                            <p className="text-[10px] text-slate-500 dark:text-slate-400 leading-relaxed">
                              النظام يراقب كل إشعار، طلب، مصروف، صنف، أو حركة خياطة نقوم بها، وسيقوم بتحديث ورفع التعديل فوراً لضمان حماية بياناتك وصورك ضد أي تلف أو فقدان محتمل للهاتف.
                            </p>
                          </div>
                        );
                      }
                      if (freq === 'hourly') {
                        return (
                          <div className="space-y-1 text-right">
                            <div className="text-xs font-bold text-blue-600 dark:text-blue-400 flex items-center gap-1.5 justify-end">
                              <Clock size={14} className="text-blue-500 animate-spin-slow" />
                              <span>المزامنة التلقائية الدورية (كل 60 دقيقة)</span>
                            </div>
                            <p className="text-[10px] text-slate-500 dark:text-slate-400 leading-relaxed">
                              سيتم مراجعة الفوارق والرفع تلقائياً كل ساعة في الخلفية بشكل صامت دون التأثير على سرعة استخدامك للتطبيق، مما يوفر طاقة جهازك وباقة البيانات بامتياز.
                            </p>
                          </div>
                        );
                      }
                      if (freq === 'daily') {
                        return (
                          <div className="space-y-1 text-right">
                            <div className="text-xs font-bold text-amber-600 dark:text-amber-400 flex items-center gap-1.5 justify-end">
                              <CalendarDays size={14} className="text-amber-500" />
                              <span>مجدولة يومياً (كل 24 ساعة)</span>
                            </div>
                            <p className="text-[10px] text-slate-500 dark:text-slate-400 leading-relaxed">
                              مؤقت الحفظ التلقائي مضبوط لرفع وحفظ البيانات سحابياً مرة واحدة يومياً، وهو ما يحافظ على استهلاك باقة الإنترنت مع الحفاظ على الحماية الأساسية.
                            </p>
                          </div>
                        );
                      }
                      if (freq === 'startup') {
                        return (
                          <div className="space-y-1 text-right">
                            <div className="text-xs font-bold text-purple-600 dark:text-purple-400 flex items-center gap-1.5 justify-end">
                              <Home size={14} className="text-purple-500" />
                              <span>المطابقة التلقائية الفورية عند الفتح</span>
                            </div>
                            <p className="text-[10px] text-slate-500 dark:text-slate-400 leading-relaxed">
                              عند فتح التطبيق مجدداً على أي جهاز، سيقوم {formData.appName || "أندرو"} بفحص السحابة وتحميل آخر الإحصائيات والمعلومات لتبدأ عملك بأعلى مستوى حماية وتكامل ممكن.
                            </p>
                          </div>
                        );
                      }
                      return (
                        <div className="space-y-1 text-right">
                          <div className="text-xs font-bold text-slate-600 dark:text-slate-400 flex items-center gap-1.5 justify-end">
                              <Lock size={14} className="text-slate-500" />
                              <span>المزامنة اليدوية فقط نشطة</span>
                          </div>
                          <p className="text-[10px] text-slate-500 dark:text-slate-400 leading-relaxed">
                              المزامنة الصامتة والتلقائية معطلة تماماً لتوفير استهلاك باقات البيانات والشبكة بالكامل. يرجى تذكر الضغط على "مزامنة ودفع للسحاب" لحفظ وتحديث نسخة هاتفك.
                          </p>
                        </div>
                      );
                    })()}
                  </div>

                  {/* Wi-Fi Only + Progress Notification Toggles + Closed-App Sync Diagnostics */}
                  <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-800 space-y-4">
                    {/* Toggle 1: Show Sync Progress Bar Notification */}
                    <div className="flex items-center justify-between gap-3">
                      <div className="text-right">
                        <div className="text-xs font-bold text-slate-800 dark:text-white flex items-center gap-1.5">
                          <Bell size={15} className="text-amber-500" />
                          <span>إشعار المزامنة مع شريط تحميل حي (حتى عند الإغلاق)</span>
                        </div>
                        <p className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed">
                          إظهار إشعار نظام بشريط تقدم من 0% إلى 100% أثناء عمل المزامنة الصامتة في الخلفية وعلى شريط مهام ويندوز
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={async () => {
                          const nextVal = !(formData.showSyncProgressNotification !== false);
                          if (nextVal) {
                            if (
                              Capacitor.getPlatform() === "web" &&
                              !isElectron() &&
                              typeof window !== "undefined" &&
                              "Notification" in window &&
                              Notification.permission === "default"
                            ) {
                              await requestWebNotificationPermission();
                            } else if (Capacitor.getPlatform() === "android") {
                              try {
                                const nativeBg = getNativeBackgroundNotificationsPlugin();
                                const perms = await nativeBg?.checkBackgroundPermissions?.();
                                if (perms && perms.notificationsGranted === false) {
                                  await nativeBg?.requestNotificationPermissionNative?.({ promptOnly: false });
                                }
                              } catch {}
                            }
                          }
                          const updated = { ...formData, showSyncProgressNotification: nextVal };
                          setFormData(updated);
                          if (onInstantSave) onInstantSave(updated);
                          void registerBackgroundSync(
                            updated.syncFrequency || "realtime",
                            Boolean(updated.wifiOnlySync),
                            nextVal
                          ).then(() => getBackgroundSyncDiagnostics().then(setBgSyncDiagnostics).catch(() => {}));
                          playClick(formData);
                          hapticImpactLight();
                        }}
                        className={`p-1 rounded-full transition-colors ${
                          formData.showSyncProgressNotification !== false ? "text-emerald-500" : "text-slate-400"
                        }`}
                        title="تفعيل/تعطيل إشعار شريط التحميل"
                      >
                        {formData.showSyncProgressNotification !== false ? <ToggleRight size={30} /> : <ToggleLeft size={30} />}
                      </button>
                    </div>

                    <div className="border-t border-slate-200/70 dark:border-slate-800" />

                    {/* Toggle 2: Wi-Fi Only */}
                    <div className="flex items-center justify-between gap-3">
                      <div className="text-right">
                        <div className="text-xs font-bold text-slate-800 dark:text-white flex items-center gap-1.5">
                          <Wifi size={15} className="text-amber-500" />
                          <span>المزامنة عبر شبكة الواي فاي فقط (Wi-Fi Only)</span>
                        </div>
                        <p className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5">
                          تقييد المزامنة الدائمة في الخلفية بشبكات الواي فاي لحفظ باقة بيانات الجوال
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          const updated = { ...formData, wifiOnlySync: !formData.wifiOnlySync };
                          setFormData(updated);
                          if (onInstantSave) onInstantSave(updated);
                          void registerBackgroundSync(
                            updated.syncFrequency || "realtime",
                            Boolean(updated.wifiOnlySync),
                            updated.showSyncProgressNotification !== false
                          ).then(() => getBackgroundSyncDiagnostics().then(setBgSyncDiagnostics).catch(() => {}));
                          playClick(formData);
                          hapticImpactLight();
                        }}
                        className={`p-1 rounded-full transition-colors ${
                          formData.wifiOnlySync ? "text-emerald-500" : "text-slate-400"
                        }`}
                        title="تبديل وضع الواي فاي فقط"
                      >
                        {formData.wifiOnlySync ? <ToggleRight size={30} /> : <ToggleLeft size={30} />}
                      </button>
                    </div>

                    {/* Test Closed-App Silent Background Sync & Progress Notification Button */}
                    <div className="pt-2 flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                      <button
                        type="button"
                        onClick={handleTestBackgroundSilentSync}
                        disabled={isTestingBgSync}
                        className="flex-1 py-2.5 px-4 bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-600 hover:to-amber-700 text-slate-950 font-black rounded-xl text-xs transition shadow-sm active:scale-[0.98] flex items-center justify-center gap-2 disabled:opacity-60"
                      >
                        <RefreshCw size={14} className={isTestingBgSync ? "animate-spin" : ""} />
                        <span>تجربة المزامنة الصامتة بالخلفية وشريط التحميل الآن 🔔</span>
                      </button>
                    </div>

                    {bgSyncDiagnostics && (
                      <div className="pt-3 border-t border-slate-200/80 dark:border-slate-800 space-y-2.5">
                        <div className="grid grid-cols-2 gap-2 text-[10px] text-right">
                          <div className="p-2.5 rounded-xl bg-white dark:bg-slate-800 border border-slate-200/70 dark:border-slate-700">
                            <span className="text-slate-400 block">الربط الدائم (تجديد صامت)</span>
                            <span className={`font-bold ${bgSyncDiagnostics.hasRefreshTokenInIDB || sessionHealth?.permanentlyConnected ? "text-emerald-600 dark:text-emerald-400" : "text-amber-600 dark:text-amber-400"}`}>
                              {bgSyncDiagnostics.hasRefreshTokenInIDB
                                ? "✅ اتصال دائم بالخلفية (Token)"
                                : sessionHealth?.permanentlyConnected
                                ? "✅ اتصال مستمر (تجديد صامت)"
                                : "⚠️ يتطلب ربط الحساب"}
                            </span>
                          </div>
                          <div className="p-2.5 rounded-xl bg-white dark:bg-slate-800 border border-slate-200/70 dark:border-slate-700">
                            <span className="text-slate-400 block">الجدولة عند إغلاق التطبيق</span>
                            <span className={`font-bold ${bgSyncDiagnostics.swActive || Capacitor.isNativePlatform() || isElectron() ? "text-emerald-600 dark:text-emerald-400" : "text-amber-600 dark:text-amber-400"}`}>
                              {Capacitor.isNativePlatform()
                                ? "✅ منبه وجدولة أندرويد"
                                : isElectron()
                                ? "✅ نشطة في صينية ويندوز"
                                : bgSyncDiagnostics.swActive
                                ? "✅ نشطة عند إغلاق المتصفح"
                                : "⏳ قيد التفعيل"}
                            </span>
                          </div>
                          <div className="p-2.5 rounded-xl bg-white dark:bg-slate-800 border border-slate-200/70 dark:border-slate-700">
                            <span className="text-slate-400 block">إشعار شريط التحميل العصري</span>
                            <span className={`font-bold ${formData.showSyncProgressNotification !== false && (Capacitor.isNativePlatform() || isElectron() || permissionStatus === "granted") ? "text-emerald-600 dark:text-emerald-400" : "text-amber-600 dark:text-amber-400"}`}>
                              {formData.showSyncProgressNotification === false
                                ? "🔕 معطل من الإعدادات"
                                : Capacitor.isNativePlatform() || isElectron() || permissionStatus === "granted"
                                ? "✅ يظهر حتى عند الإغلاق"
                                : "⚠️ فعّل إذن الإشعارات"}
                            </span>
                          </div>
                          <div className="p-2.5 rounded-xl bg-white dark:bg-slate-800 border border-slate-200/70 dark:border-slate-700">
                            <span className="text-slate-400 block">طابور التحديثات والمؤجلات</span>
                            <span className={`font-bold ${bgSyncDiagnostics.deferredSyncDue ? "text-amber-600 dark:text-amber-400" : "text-slate-700 dark:text-slate-200"}`}>
                              {bgSyncDiagnostics.deferredSyncDue
                                ? bgSyncDiagnostics.deferredReason === "waiting-wifi"
                                  ? "⏳ مؤجلة بانتظار الواي فاي"
                                  : "⏳ مؤجلة بانتظار عودة الإنترنت"
                                : bgSyncDiagnostics.pendingSync
                                ? "⏳ بانتظار الرفع التلقائي"
                                : "✅ متطابق مع السحابة"}
                            </span>
                          </div>
                        </div>

                        {Capacitor.isNativePlatform() && androidBgPerms && (!androidBgPerms.notificationsGranted || !androidBgPerms.batteryOptimizationIgnored || !androidBgPerms.exactAlarmAllowed) && (
                          <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 space-y-2 text-right">
                            <p className="text-[10.5px] font-bold text-amber-800 dark:text-amber-300">
                              ⚡ لضمان عمل الجدولة وإشعار المزامنة عند إغلاق التطبيق تماماً على أندرويد:
                            </p>
                            <div className="flex flex-wrap gap-2">
                              {!androidBgPerms.notificationsGranted && (
                                <button
                                  type="button"
                                  onClick={async () => {
                                    await requestPermission("android_notifications");
                                    const p = getNativeBackgroundNotificationsPlugin();
                                    setTimeout(() => {
                                      p?.checkBackgroundPermissions?.().then(setAndroidBgPerms).catch(() => {});
                                    }, 1200);
                                  }}
                                  className="px-3 py-1.5 bg-sky-500 text-white font-black rounded-lg text-[10px] hover:bg-sky-600 transition"
                                >
                                  تفعيل إذن الإشعارات الخارجية
                                </button>
                              )}
                              {!androidBgPerms.batteryOptimizationIgnored && (
                                <button
                                  type="button"
                                  onClick={async () => {
                                    const p = getNativeBackgroundNotificationsPlugin();
                                    if (p?.requestBatteryOptimizationExemption) {
                                      await p.requestBatteryOptimizationExemption();
                                      setTimeout(() => {
                                        p.checkBackgroundPermissions?.().then(setAndroidBgPerms).catch(() => {});
                                      }, 1200);
                                    }
                                  }}
                                  className="px-3 py-1.5 bg-amber-500 text-slate-950 font-black rounded-lg text-[10px] hover:bg-amber-600 transition"
                                >
                                  استثناء تحسين البطارية للخلفية
                                </button>
                              )}
                              {!androidBgPerms.exactAlarmAllowed && (
                                <button
                                  type="button"
                                  onClick={async () => {
                                    const p = getNativeBackgroundNotificationsPlugin();
                                    if (p?.requestExactAlarmPermission) {
                                      await p.requestExactAlarmPermission();
                                      setTimeout(() => {
                                        p.checkBackgroundPermissions?.().then(setAndroidBgPerms).catch(() => {});
                                      }, 1200);
                                    }
                                  }}
                                  className="px-3 py-1.5 bg-emerald-600 text-white font-black rounded-lg text-[10px] hover:bg-emerald-700 transition"
                                >
                                  تفعيل المنبه الدقيق للجدولة
                                </button>
                              )}
                            </div>
                          </div>
                        )}

                        {cloudPermEntries.length > 0 && (
                          <div className="p-3 rounded-xl bg-white dark:bg-slate-800/80 border border-slate-200/80 dark:border-slate-700 space-y-2 text-right">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[11px] font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                                <ShieldCheck size={14} className="text-emerald-500" />
                                <span>صلاحيات المزامنة عند الإغلاق ({platformInfo.name})</span>
                              </span>
                              {cloudPermEntries.some((entry) => entry.status !== "granted") && (
                                <button
                                  type="button"
                                  disabled={requestingCloudPerm !== null}
                                  onClick={async () => {
                                    setRequestingCloudPerm("all");
                                    try {
                                      for (const entry of cloudPermEntries) {
                                        if (entry.status !== "granted") {
                                          await requestPermission(entry.id);
                                        }
                                      }
                                      const refreshed = await Promise.all(
                                        cloudPermEntries.map(async (t) => ({
                                          ...t,
                                          status: await checkPermission(t.id),
                                        }))
                                      );
                                      setCloudPermEntries(refreshed);
                                      const p = getNativeBackgroundNotificationsPlugin();
                                      p?.checkBackgroundPermissions?.().then(setAndroidBgPerms).catch(() => {});
                                      if (typeof window !== "undefined" && "Notification" in window) {
                                        setPermissionStatus(Notification.permission);
                                      }
                                      await getBackgroundSyncDiagnostics().then(setBgSyncDiagnostics).catch(() => {});
                                    } finally {
                                      setRequestingCloudPerm(null);
                                    }
                                  }}
                                  className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-[10px] font-black transition disabled:opacity-60"
                                >
                                  {requestingCloudPerm === "all" ? "جاري التفعيل..." : "تفعيل الكل"}
                                </button>
                              )}
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                              {cloudPermEntries.map((entry) => {
                                const isGranted = entry.status === "granted";
                                return (
                                  <div
                                    key={entry.id}
                                    className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-900/60 border border-slate-200/60 dark:border-slate-700/70"
                                  >
                                    <span className="text-[10px] font-bold text-slate-700 dark:text-slate-300 truncate">
                                      {isGranted ? "✅" : "⚠️"} {entry.label}
                                    </span>
                                    {!isGranted && (
                                      <button
                                        type="button"
                                        disabled={requestingCloudPerm !== null}
                                        onClick={async () => {
                                          setRequestingCloudPerm(entry.id);
                                          try {
                                            await requestPermission(entry.id);
                                            const updatedStatus = await checkPermission(entry.id);
                                            setCloudPermEntries((prev) =>
                                              prev.map((x) =>
                                                x.id === entry.id ? { ...x, status: updatedStatus } : x
                                              )
                                            );
                                            const p = getNativeBackgroundNotificationsPlugin();
                                            p?.checkBackgroundPermissions?.().then(setAndroidBgPerms).catch(() => {});
                                            if (typeof window !== "undefined" && "Notification" in window) {
                                              setPermissionStatus(Notification.permission);
                                            }
                                            await getBackgroundSyncDiagnostics().then(setBgSyncDiagnostics).catch(() => {});
                                          } finally {
                                            setRequestingCloudPerm(null);
                                          }
                                        }}
                                        className="shrink-0 px-2 py-0.5 bg-amber-500 hover:bg-amber-600 text-slate-950 rounded text-[9.5px] font-black transition disabled:opacity-60"
                                      >
                                        {requestingCloudPerm === entry.id ? "..." : "تفعيل"}
                                      </button>
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="p-3 bg-blue-50/50 dark:bg-blue-900/10 rounded-xl border border-blue-100 dark:border-blue-900/30 flex items-start gap-3">
                    <div className="p-1.5 bg-blue-500/10 rounded-lg mt-0.5">
                      <Zap size={14} className="text-blue-500" />
                    </div>
                    <p className="text-[10px] text-blue-700 dark:text-blue-400 leading-relaxed text-right">
                      <b>نصيحة:</b> المزامنة الفورية تضمن لك استرجاع بياناتك بدقة حتى لو فقدت هاتفك الآن، بينما المزامنة اليدوية توفر في استهلاك باقة الإنترنت.
                    </p>
                  </div>
                </div>

                {/* Manual Connection Wizard (Only if Disconnected) */}
                {!isConnected && (
                  <div id="manual-connection-wizard" className="bg-white dark:bg-slate-800 p-5 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-sm overflow-hidden scroll-to-manual-gdrive">
                    <button
                      onClick={() => setShowManual(!showManual)}
                      className="w-full flex items-center justify-between text-left"
                    >
                      <div className="flex items-center gap-3">
                        <div className="bg-slate-100 dark:bg-slate-700 p-2 rounded-lg text-slate-600 dark:text-slate-300">
                          <LinkIcon size={20} />
                        </div>
                        <div>
                          <h4 className="font-bold text-slate-800 dark:text-white">
                            ربط الحساب يدوياً
                          </h4>
                          <p className="text-xs text-slate-500">
                            استخدم هذه الطريقة إذا فشل الربط التلقائي
                          </p>
                        </div>
                      </div>
                      {showManual ? (
                        <ChevronUp size={20} className="text-slate-400" />
                      ) : (
                        <ChevronDown size={20} className="text-slate-400" />
                      )}
                    </button>

                    {showManual && (
                      <div className="mt-4 pt-4 border-t border-slate-100 dark:border-slate-800 space-y-4 animate-slide-down text-right">
                        <div className="flex items-start gap-3">
                          <div className="w-6 h-6 rounded-full bg-amber-200 dark:bg-amber-800/60 text-amber-800 dark:text-amber-200 flex items-center justify-center text-xs font-bold shrink-0 mt-0.5">
                            1
                          </div>
                          <div className="flex-1">
                            <p className="text-xs font-bold text-slate-700 dark:text-slate-300 mb-2">
                              اختر طريقة الربط التي تناسبك وسجل دخولك لجوجل:
                            </p>
                            {(() => {
                              const isDesktopId =
                                formData.googleDriveClientId ===
                                  "1093799974528-9fqdjinp0nm8vdkkm3at3pmetfa39176.apps.googleusercontent.com" ||
                                formData.googleDriveClientId ===
                                  "1024613520156-u8co9qakhv1usca7ab4n24sjo1ckvpsi.apps.googleusercontent.com";

                              const manualRedirectUri = isDesktopId
                                ? "http://localhost"
                                : "https://localhost";
                              const authClientId =
                                formData.googleDriveClientId ||
                                "1024613520156-6ovigofm95r79b0ukf600gvla08loqdf.apps.googleusercontent.com";

                              const directAuthLink = googleDrive.buildGoogleOAuthUrl({
                                clientId: authClientId,
                                redirectUri: manualRedirectUri,
                                loginHint: formData.googleDriveConnectedUser?.email || null,
                                forceConsent: forceGoogleConsent,
                                responseType: serverHasOAuthSecret ? "code" : "token",
                              });

                              return (
                                <div className="space-y-4 text-right">
                                  <div className="flex flex-col gap-4">
                                    {/* Direct Code Auth Flow */}
                                    <div className="p-4 rounded-2xl border border-emerald-200 dark:border-emerald-900/40 bg-emerald-500/5 hover:bg-emerald-500/10 transition-all duration-200 text-right">
                                      <div className="flex items-center justify-between mb-2">
                                        <label className="flex items-center gap-1.5 cursor-pointer text-[10px] text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 select-none">
                                          <input
                                            type="checkbox"
                                            checked={forceGoogleConsent}
                                            onChange={(e) => setForceGoogleConsent(e.target.checked)}
                                            className="rounded text-emerald-600 focus:ring-emerald-500 w-3.5 h-3.5"
                                          />
                                          <span>إعادة طلب شاشة الموافقة من جوجل</span>
                                        </label>
                                        <h5 className="font-bold text-xs text-emerald-700 dark:text-emerald-400 flex items-center gap-1.5 justify-end font-sans">
                                          رابط التفويض المباشر (رمز التحقق الرسمي) <Rocket size={14} />
                                        </h5>
                                      </div>
                                      <p className="text-[10px] text-slate-500 dark:text-slate-400 mb-2">
                                        {forceGoogleConsent
                                          ? "⚠️ سيتم إجبار جوجل على إظهار شاشة الموافقة والأذونات حتى لو وافقت عليها مسبقاً."
                                          : "✓ تخطي شاشة موافقة جوجل تلقائياً وتفويض الحساب مباشرةً طالما وافقت مسبقاً."}
                                      </p>
                                      <input
                                        readOnly
                                        value={directAuthLink}
                                        onClick={(e) => e.currentTarget.select()}
                                        className="w-full mb-3 p-2.5 bg-white dark:bg-slate-900 border border-emerald-200 dark:border-emerald-800 rounded-xl text-[10px] font-mono text-left select-all text-slate-700 dark:text-slate-200 outline-none focus:ring-2 focus:ring-emerald-500 shadow-sm"
                                        dir="ltr"
                                        title="انقر لتحديد الرابط ونسخه يدوياً"
                                      />
                                      <div className="flex gap-2 justify-end">
                                        <button
                                          type="button"
                                          onClick={async () => {
                                            let targetUrl = directAuthLink;
                                            if (serverHasOAuthSecret) {
                                              const pkce = await googleDrive.preparePkcePair();
                                              if (pkce) {
                                                targetUrl = googleDrive.buildGoogleOAuthUrl({
                                                  clientId: authClientId,
                                                  redirectUri: manualRedirectUri,
                                                  loginHint: formData.googleDriveConnectedUser?.email || null,
                                                  forceConsent: forceGoogleConsent,
                                                  responseType: "code",
                                                  codeChallenge: pkce.challenge,
                                                });
                                              }
                                            }
                                            void openExternalUrl(targetUrl);
                                          }}
                                          className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all duration-150 shadow grow justify-center"
                                        >
                                          <ExternalLink size={14} /> فتح الرابط بالمتصفح
                                        </button>
                                        <button
                                          type="button"
                                          onClick={async () => {
                                            let targetUrl = directAuthLink;
                                            if (serverHasOAuthSecret) {
                                              const pkce = await googleDrive.preparePkcePair();
                                              if (pkce) {
                                                targetUrl = googleDrive.buildGoogleOAuthUrl({
                                                  clientId: authClientId,
                                                  redirectUri: manualRedirectUri,
                                                  loginHint: formData.googleDriveConnectedUser?.email || null,
                                                  forceConsent: forceGoogleConsent,
                                                  responseType: "code",
                                                  codeChallenge: pkce.challenge,
                                                });
                                              }
                                            }
                                            let copied = false;
                                            try {
                                              if (Capacitor.isNativePlatform()) {
                                                await Clipboard.write({
                                                  string: targetUrl,
                                                });
                                                copied = true;
                                              } else {
                                                await navigator.clipboard.writeText(targetUrl);
                                                copied = true;
                                              }
                                            } catch (e) {}
                                            showDialog({
                                              title: copied ? "تم النسخ" : "خطأ",
                                              message: copied
                                                ? "تم نسخ الرابط بنجاح! الصقه وافتحه في متصفح خارجي ثم سجل دخولك، وعند تحويلك لصفحة localhost انسخ الرابط بالكامل واصقه في الخطوة رقم 2."
                                                : "تعذر النسخ التلقائي.",
                                              variant: copied ? "success" : "danger",
                                            });
                                          }}
                                          className="p-2 bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-xl transition-all duration-150 border border-slate-300 dark:border-slate-600 shadow-sm"
                                        >
                                          <Copy size={16} />
                                        </button>
                                      </div>
                                    </div>
                                  </div>

                                  <p className="text-[10px] text-slate-500 dark:text-slate-400 bg-slate-100/50 dark:bg-slate-900/40 p-2.5 rounded-xl leading-relaxed">
                                    <strong>ملاحظة للمصادقة المعتمدة:</strong>{" "}
                                    بعد الضغط على فتح الرابط لإحدى الطريقتين
                                    والموافقة على الأذونات في جوجل، ستتحول
                                    الصفحة إلى رابط غير موجود أو فارغ يبدأ بـ{" "}
                                    <code>https://localhost/...</code> (هذا
                                    طبيعي ومؤشر نجاح!)، يرجى{" "}
                                    <strong>نسخ عنوان الصفحة بالكامل</strong> من
                                    متصفحك وصقه بالأسفل في الخطوة رقم 2.
                                  </p>
                                </div>
                              );
                            })()}
                          </div>
                        </div>

                        <div className="flex items-start gap-3">
                          <div className="w-6 h-6 rounded-full bg-slate-200 dark:bg-slate-700 flex items-center justify-center text-xs font-bold shrink-0 mt-0.5">
                            2
                          </div>
                          <div className="flex-1">
                            <p className="text-xs font-bold text-slate-700 dark:text-slate-300 mb-2">
                              ألصق رابط التوجيه كاملاً (أو رمز التحقق/المفتاح)
                              الناتج هنا:
                            </p>
                            <div className="flex gap-2">
                              <input
                                type="text"
                                value={manualLink}
                                onChange={(e) => {
                                  setManualLink(e.target.value);
                                  playClick(formData);
                                }}
                                placeholder="https://localhost/?code=... أو رمز المفتاح"
                                className="flex-1 p-2.5 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg text-xs outline-none focus:border-amber-500 font-mono text-left"
                                dir="ltr"
                              />
                              <button
                                onClick={handlePasteLink}
                                className="p-2.5 bg-slate-200 dark:bg-slate-700 rounded-lg hover:bg-slate-300 dark:hover:bg-slate-600 text-slate-600 dark:text-slate-300 transition"
                                title="لصق"
                              >
                                <ClipboardPaste size={16} />
                              </button>
                            </div>

                            {/* Live Clipboard/Link analyzer */}
                            {manualLink && (() => {
                              const isToken =
                                manualLink.includes("access_token=") ||
                                manualLink.startsWith("ya29.");
                              const isCode =
                                manualLink.includes("code=") ||
                                (manualLink.startsWith("4/") && !isToken);
                              const isError = manualLink.includes("error=");
                              return (
                                <div className="mt-2.5 p-3 rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/40 flex flex-col gap-1.5 text-right font-sans">
                                  <span className="text-[11px] font-extrabold text-slate-800 dark:text-white flex items-center gap-1 justify-end">
                                    💡 تحليل الرمز المكتشف تلقائياً:
                                  </span>
                                  {isToken && (
                                    <span className="text-[10px] text-emerald-600 dark:text-emerald-400 font-bold flex items-center gap-1 justify-end">
                                      ⚡ تم اكتشاف رمز وصول مباشر سريع (Direct
                                      Token/Implicit) - سيتم تفعيل الربط السحابي
                                      فوراً!
                                    </span>
                                  )}
                                  {isCode && (
                                    <span className="text-[10px] text-amber-600 dark:text-amber-400 font-bold flex items-center gap-1 justify-end">
                                      🔄 تم اكتشاف كود معرّف تبادل (Authorization
                                      Code) - ممتاز لإنشاء اتصال دائم بالخلفية!
                                    </span>
                                  )}
                                  {isError && (
                                    <span className="text-[10px] text-rose-600 dark:text-rose-400 font-bold flex items-center gap-1 justify-end">
                                      ⚠️ تم الكشف عن خطأ مصادقة جوجل. أعد فتح
                                      الرابط وتأكد من تخطي حماية كونسول جوجل.
                                    </span>
                                  )}
                                  {!isToken && !isCode && !isError && (
                                    <span className="text-[10px] text-slate-500 dark:text-slate-400 flex items-center gap-1 justify-end text-justify leading-relaxed">
                                      📝 رمز مخصص أو رابط توجيه غير مباشر - يقوم
                                      المعالج الذكي بتحليله وموازنة الاتصال
                                      بأمان في الخلفية.
                                    </span>
                                  )}
                                </div>
                              );
                            })()}
                          </div>
                        </div>

                        <div className="flex items-start gap-3">
                          <div className="w-6 h-6 rounded-full bg-slate-200 dark:bg-slate-700 flex items-center justify-center text-xs font-bold shrink-0 mt-0.5">
                            3
                          </div>
                          <div className="flex-1">
                            <button
                              onClick={handleManualConnect}
                              disabled={isProcessing || !manualLink}
                              className="w-full py-3 bg-gradient-to-r from-green-600 to-emerald-600 hover:from-green-700 hover:to-emerald-700 disabled:opacity-50 disabled:cursor-not-allowed text-white rounded-xl font-bold flex items-center justify-center gap-2 transition shadow-md"
                            >
                              {isProcessing ? (
                                <Loader2 size={16} className="animate-spin" />
                              ) : (
                                <Check size={16} />
                              )}{" "}
                              إكمال الربط السحابي الذكي الآمن
                            </button>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* Dynamic Cloud Actions Panel */}
                <div className="bg-white dark:bg-slate-800 p-6 rounded-3xl border border-slate-200 dark:border-slate-700 shadow-sm space-y-6">
                  <div className="flex items-center gap-3">
                    <div className="p-2.5 bg-amber-500/10 rounded-xl">
                      <Settings size={22} className="text-amber-500" />
                    </div>
                    <div>
                      <h4 className="font-bold text-slate-800 dark:text-white text-base">أدوات التحكم الديناميكية بالسحابة ⚙️</h4>
                      <p className="text-[10px] text-slate-500 dark:text-slate-400">إجراءات متقدمة لإدارة نسخك الاحتياطية يدوياً</p>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-3">
                    {/* Create Snapshot */}
                    <button
                      type="button"
                      onClick={handleCreateSnapshot}
                      disabled={isCreatingSnapshot || !hasData || !isConnected}
                      className={`group relative p-4 rounded-2xl border-2 transition-all flex items-center gap-4 text-right disabled:opacity-40 disabled:cursor-not-allowed ${
                        isCreatingSnapshot
                          ? "bg-amber-50 border-amber-500 dark:bg-amber-900/10 dark:border-amber-500 animate-pulse"
                          : "bg-slate-50 border-transparent dark:bg-slate-900/40 hover:bg-slate-100 dark:hover:bg-slate-900/60"
                      }`}
                    >
                      <div className={`p-2.5 rounded-xl transition-colors ${
                        isCreatingSnapshot 
                          ? "bg-amber-500 text-white" 
                          : "bg-slate-200 dark:bg-slate-800 text-slate-500 dark:text-slate-400 group-hover:bg-slate-300"
                      }`}>
                        {isCreatingSnapshot ? <Loader2 size={20} className="animate-spin" /> : <DownloadCloud size={20} />}
                      </div>
                      <div className="flex-1">
                        <span className={`text-sm font-bold ${isCreatingSnapshot ? "text-amber-700 dark:text-amber-400" : "text-slate-700 dark:text-slate-300"}`}>
                          {isCreatingSnapshot ? "جاري الحفظ والإنشاء..." : "حفظ نسخة مخصصة"}
                        </span>
                        <p className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5">إنشاء لقطة فورية لبياناتك الحالية وحفظها</p>
                      </div>
                    </button>

                    {/* List Backups */}
                    <button
                      type="button"
                      onClick={handleListBackups}
                      disabled={!isConnected || isLoadingFiles}
                      className={`group relative p-4 rounded-2xl border-2 transition-all flex items-center gap-4 text-right disabled:opacity-40 disabled:cursor-not-allowed ${
                        isLoadingFiles
                          ? "bg-amber-50 border-amber-500 dark:bg-amber-900/10 dark:border-amber-500 animate-pulse"
                          : "bg-slate-50 border-transparent dark:bg-slate-900/40 hover:bg-slate-100 dark:hover:bg-slate-900/60"
                      }`}
                    >
                      <div className={`p-2.5 rounded-xl transition-colors ${
                        isLoadingFiles 
                          ? "bg-amber-500 text-white" 
                          : "bg-slate-200 dark:bg-slate-800 text-slate-500 dark:text-slate-400 group-hover:bg-slate-300"
                      }`}>
                        {isLoadingFiles ? <Loader2 size={20} className="animate-spin" /> : <History size={20} />}
                      </div>
                      <div className="flex-1">
                        <span className={`text-sm font-bold ${isLoadingFiles ? "text-amber-700 dark:text-amber-400" : "text-slate-700 dark:text-slate-300"}`}>
                          {isLoadingFiles ? "جاري استيراد السجل..." : "متصفح النسخ بالدرايف"}
                        </span>
                        <p className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5">استعراض وإدارة جميع النسخ المخزنة في سحابتك</p>
                      </div>
                    </button>

                    {/* Live Chunked Transfer Progress Card */}
                    {cloudTransferProgress?.active && (
                      <div className="p-4 rounded-2xl bg-gradient-to-br from-slate-900 to-slate-800 dark:from-slate-950 dark:to-slate-900 text-white border border-amber-500/40 shadow-lg space-y-2.5 animate-fade-in">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 text-xs font-black">
                            <Loader2 size={15} className="animate-spin text-amber-400 shrink-0" />
                            <span>
                              {cloudTransferProgress.mode === "push"
                                ? "الدمج والرفع الآمن إلى السحابة"
                                : "الاستيراد المجزأ من السحابة"}
                            </span>
                          </div>
                          <span className="px-2.5 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/40 font-mono text-[11px] font-black">
                            {cloudTransferProgress.progress}%
                          </span>
                        </div>
                        <div className="h-2.5 w-full bg-slate-700/80 rounded-full overflow-hidden">
                          <div
                            className="h-full bg-gradient-to-r from-amber-500 via-amber-400 to-emerald-400 transition-all duration-300 rounded-full"
                            style={{ width: `${Math.max(4, Math.min(100, cloudTransferProgress.progress))}%` }}
                          />
                        </div>
                        <p className="text-[10.5px] text-slate-300 font-medium">
                          {cloudTransferProgress.message}
                        </p>
                      </div>
                    )}

                    {/* Force Push (Smart Merge Default) */}
                    <button
                      type="button"
                      onClick={handleForcePush}
                      disabled={isPushing || isProcessing || !isConnected}
                      className={`group relative p-4 rounded-2xl border-2 transition-all flex items-center gap-4 text-right disabled:opacity-40 disabled:cursor-not-allowed ${
                        isPushing
                          ? "bg-emerald-50 border-emerald-500 dark:bg-emerald-900/10 dark:border-emerald-500 animate-pulse"
                          : "bg-slate-50 border-transparent dark:bg-slate-900/40 hover:bg-slate-100 dark:hover:bg-slate-900/60"
                      }`}
                    >
                      <div className={`p-2.5 rounded-xl transition-colors ${
                        isPushing 
                          ? "bg-emerald-500 text-white" 
                          : "bg-slate-200 dark:bg-slate-800 text-slate-500 dark:text-slate-400 group-hover:bg-emerald-100 dark:group-hover:bg-emerald-900/20"
                      }`}>
                        {isPushing ? <Loader2 size={20} className="animate-spin" /> : <UploadCloud size={20} />}
                      </div>
                      <div className="flex-1">
                        <span className={`text-sm font-bold ${isPushing ? "text-emerald-700 dark:text-emerald-400" : "text-slate-700 dark:text-slate-300"}`}>
                          {isPushing ? "جاري الدمج والرفع على دفعات..." : "مزامنة ذكية ثنائية ودفع للسحاب"}
                        </span>
                        <p className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5">يدمج بيانات الهاتف مع السحابة ويحفظ تعديلات الإصدار القديم مع دعم الشبكات البطيئة</p>
                      </div>
                    </button>

                    {/* Force Pull */}
                    <button
                      type="button"
                      onClick={handleForcePull}
                      disabled={isPulling || isProcessing || !isConnected}
                      className={`group relative p-4 rounded-2xl border-2 transition-all flex items-center gap-4 text-right disabled:opacity-40 disabled:cursor-not-allowed ${
                        isPulling
                          ? "bg-sky-50 border-sky-500 dark:bg-sky-900/10 dark:border-sky-500 animate-pulse"
                          : "bg-slate-50 border-transparent dark:bg-slate-900/40 hover:bg-slate-100 dark:hover:bg-slate-900/60"
                      }`}
                    >
                      <div className={`p-2.5 rounded-xl transition-colors ${
                        isPulling 
                          ? "bg-sky-500 text-white" 
                          : "bg-slate-200 dark:bg-slate-800 text-slate-500 dark:text-slate-400 group-hover:bg-sky-100 dark:group-hover:bg-sky-900/20"
                      }`}>
                        {isPulling ? <Loader2 size={20} className="animate-spin" /> : <DownloadCloud size={20} />}
                      </div>
                      <div className="flex-1">
                        <span className={`text-sm font-bold ${isPulling ? "text-sky-700 dark:text-sky-400" : "text-slate-700 dark:text-slate-300"}`}>
                          {isPulling ? "جاري الاستيراد..." : "استيراد من السحاب"}
                        </span>
                        <p className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5">تحميل النسخة السحابية على دفعات مع خيار الدمج الذكي أو الاستبدال الكامل</p>
                      </div>
                    </button>
                  </div>
                </div>

                {/* Live Cloud Backup Timeline */}
                {isConnected && (
                  <div className="bg-white dark:bg-slate-800 p-5 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-sm space-y-4">
                    <div className="flex justify-between items-center pb-2 border-b border-slate-100 dark:border-slate-700">
                      <h4 className="font-bold text-slate-800 dark:text-white text-xs flex items-center gap-2">
                        <History size={16} className="text-amber-500" />
                        نقاط الاستعادة المتاحة بالسحابة
                      </h4>
                      <button
                        type="button"
                        onClick={async () => {
                          setIsLoadingFiles(true);
                          try {
                            const files = await googleDrive.listBackups();
                            setCloudFiles(files);
                          } catch (e) {}
                          setIsLoadingFiles(false);
                        }}
                        className="text-xs text-amber-600 hover:text-amber-700 font-bold flex items-center gap-1"
                        disabled={isLoadingFiles}
                      >
                        {isLoadingFiles ? (
                          <Loader2 size={12} className="animate-spin" />
                        ) : null}{" "}
                        تحديث القائمة
                      </button>
                    </div>

                    {isLoadingFiles ? (
                      <div className="flex flex-col items-center justify-center py-6">
                        <Loader2
                          size={24}
                          className="animate-spin text-amber-500 mb-2"
                        />
                        <p className="text-xs text-slate-500">
                          جاري تحميل نقاط الاستعادة...
                        </p>
                      </div>
                    ) : cloudFiles.length === 0 ? (
                      <p className="text-xs text-slate-400 dark:text-slate-500 text-center py-4">
                        لا توجد نقاط استعادة مخزنة حالياً في السحابة.
                      </p>
                    ) : (
                      <div className="space-y-2 max-h-48 overflow-y-auto custom-scrollbar pr-1">
                        {cloudFiles.slice(0, 3).map((file) => (
                          <div
                            key={file.id}
                            className="bg-slate-50 dark:bg-slate-900/50 p-2.5 rounded-lg border border-slate-100 dark:border-slate-800 flex justify-between items-center gap-2 text-xs"
                          >
                            <div className="min-w-0">
                              <div
                                className="font-semibold text-slate-700 dark:text-slate-300 truncate max-w-[180px] sm:max-w-xs"
                                title={file.name}
                              >
                                {file.name}
                              </div>
                              <div className="text-[10px] text-slate-400 mt-0.5">
                                {new Date(
                                  file.modifiedTime || file.createdTime
                                ).toLocaleString("ar-EG")}
                              </div>
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                onClick={() => handleRestoreFile(file)}
                                className="px-2.5 py-1 bg-amber-50 dark:bg-amber-900/40 text-amber-600 dark:text-amber-400 rounded-md font-bold hover:bg-amber-100 dark:hover:bg-amber-900/20 transition text-[10px]"
                              >
                                استعادة
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteBackup(file.id, file.name)}
                                disabled={isDeletingFileId === file.id}
                                className="p-1.5 bg-red-50 dark:bg-red-950/40 text-red-500 hover:bg-red-100 dark:hover:bg-red-900/40 rounded-md transition disabled:opacity-50"
                                title="حذف النسخة من السحابة"
                              >
                                {isDeletingFileId === file.id ? (
                                  <Loader2 size={12} className="animate-spin" />
                                ) : (
                                  <Trash2 size={12} />
                                )}
                              </button>
                            </div>
                          </div>
                        ))}
                        {cloudFiles.length > 3 && (
                          <button
                            type="button"
                            onClick={handleListBackups}
                            className="w-full text-center text-xs text-amber-600 hover:text-amber-700 font-bold pt-2 mt-2 border-t border-slate-100 dark:border-slate-800 block"
                          >
                            عرض كافة النسخ في السحابة ({cloudFiles.length}) ←
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {/* Platform Permissions & Scopes Matrix (Moved from Cloud Sync Hub Modal) */}
                {(() => {
                  const activePreset =
                    googleDrive.PLATFORM_PRESETS.find((p) => p.id === selectedCloudPlatform) ||
                    googleDrive.PLATFORM_PRESETS[0];
                  const detectedPlatform = googleDrive.getPlatformDefaultConfig();

                  return (
                    <div className="bg-white dark:bg-slate-800 p-5 rounded-3xl border border-slate-200 dark:border-slate-700 shadow-sm space-y-4">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-700">
                        <div className="flex items-center gap-2.5">
                          <div className="p-2 bg-amber-500/10 text-amber-600 dark:text-amber-400 rounded-xl shrink-0">
                            <ShieldCheck size={18} />
                          </div>
                          <div>
                            <h4 className="font-black text-slate-800 dark:text-white text-sm">
                              الصلاحيات وإعدادات الربط حسب المنصة
                            </h4>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400">
                              المكتشف تلقائياً لهذا الجهاز: {detectedPlatform.platformName}
                            </p>
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={handleQuickTestCloud}
                          disabled={isTestingCloudConn}
                          className="px-3 py-2 bg-slate-100 dark:bg-slate-900 hover:border-amber-400 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition shrink-0 disabled:opacity-50"
                        >
                          {isTestingCloudConn ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} className="text-amber-500" />}
                          <span>فحص وتدقيق الصلاحيات السحابية</span>
                        </button>
                      </div>

                      {cloudDiagnosticsResult && (
                        <div className="p-3.5 bg-slate-50 dark:bg-slate-900/60 rounded-2xl border border-slate-200 dark:border-slate-700 space-y-1.5 text-right animate-fade-in">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-black text-xs text-slate-800 dark:text-white">
                              {cloudDiagnosticsResult.connected
                                ? "الجلسة السحابية نشطة ومعتمدة"
                                : "لا توجد جلسة نشطة مسجلة حالياً"}
                            </span>
                            <span
                              className={`text-[11px] font-bold ${
                                cloudDiagnosticsResult.connected
                                  ? "text-emerald-600 dark:text-emerald-400"
                                  : "text-amber-600 dark:text-amber-400"
                              }`}
                            >
                              {cloudDiagnosticsResult.connected ? "متصل" : "غير متصل"}
                            </span>
                          </div>
                          {cloudDiagnosticsResult.error && (
                            <p className="text-[11px] text-amber-700 dark:text-amber-400">
                              {cloudDiagnosticsResult.error}
                            </p>
                          )}
                          {cloudDiagnosticsResult.connected && (
                            <div className="text-[11px] text-slate-600 dark:text-slate-300 space-y-0.5">
                              <div>
                                • وصول Google Drive:{" "}
                                {cloudDiagnosticsResult.driveAccess ? "مفعّل" : "بحاجة لتحديث"}
                              </div>
                              <div>
                                • إرسال بريد Gmail:{" "}
                                {cloudDiagnosticsResult.gmailAccess ? "مفعّل" : "بحاجة لتحديث"}
                              </div>
                              <div>
                                • الحساب:{" "}
                                {cloudDiagnosticsResult.user?.email || "غير محدد"}
                              </div>
                            </div>
                          )}
                        </div>
                      )}

                      {/* Platform Selector Tabs */}
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                        {googleDrive.PLATFORM_PRESETS.map((preset) => {
                          const isSelected = selectedCloudPlatform === preset.id;
                          const IconComp =
                            preset.iconType === "smartphone"
                              ? Smartphone
                              : preset.iconType === "monitor"
                              ? Monitor
                              : preset.iconType === "globe"
                              ? Globe
                              : Apple;

                          return (
                            <button
                              key={preset.id}
                              type="button"
                              onClick={() => {
                                playClick(formData);
                                hapticImpactLight();
                                setSelectedCloudPlatform(preset.id);
                              }}
                              className={`p-3 rounded-2xl border text-right transition-all flex flex-col gap-1 cursor-pointer ${
                                isSelected
                                  ? "bg-amber-500 text-white border-amber-600 shadow-sm"
                                  : "bg-slate-50 dark:bg-slate-900/50 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-amber-400"
                              }`}
                            >
                              <div className="flex items-center justify-between gap-1">
                                <IconComp
                                  size={16}
                                  className={isSelected ? "text-white" : "text-amber-500"}
                                />
                                <span
                                  className={`text-[10px] font-bold ${
                                    isSelected ? "text-amber-100" : "text-slate-400"
                                  }`}
                                >
                                  {preset.shortName}
                                </span>
                              </div>
                              <span className="font-black text-xs truncate">{preset.name}</span>
                            </button>
                          );
                        })}
                      </div>

                      {/* Selected Platform Details, Scopes & Apply Action */}
                      <div className="p-4 bg-slate-50 dark:bg-slate-900/50 rounded-2xl border border-slate-200 dark:border-slate-700 space-y-3 text-right">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                          <div>
                            <h5 className="font-black text-xs text-slate-800 dark:text-white flex items-center gap-1.5">
                              <span>إعدادات المنصة:</span>
                              <span className="text-amber-600 dark:text-amber-400">
                                {activePreset.name}
                              </span>
                            </h5>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                              {activePreset.desc}
                            </p>
                          </div>

                          <button
                            type="button"
                            onClick={() => {
                              playClick(formData);
                              hapticImpactLight();
                              const updated = {
                                ...formData,
                                googleDriveClientId: activePreset.clientId,
                                googleDriveClientSecret: activePreset.clientSecret,
                                googleDriveRedirectUri: activePreset.redirectUri,
                              };
                              googleDrive.updateCredentials(
                                updated.googleDriveClientId,
                                updated.googleDriveClientSecret,
                                updated.googleDriveRedirectUri
                              );
                              setFormData(updated);
                              if (onInstantSave) onInstantSave(updated);
                              showDialog({
                                title: `تفعيل إعدادات ${activePreset.shortName}`,
                                message: `تم تطبيق وحفظ إعدادات (${activePreset.name}) بنجاح.`,
                                variant: "success",
                              });
                            }}
                            className="px-3.5 py-2 bg-amber-500 hover:bg-amber-600 text-white text-xs font-bold rounded-xl shadow-xs flex items-center justify-center gap-1.5 transition shrink-0"
                          >
                            <Zap size={14} />
                            <span>تطبيق إعدادات هذا النظام</span>
                          </button>
                        </div>

                        <div className="space-y-1.5 pt-2.5 border-t border-slate-200/70 dark:border-slate-700">
                          <span className="text-[10.5px] font-bold text-slate-400 block">
                            صلاحيات Google OAuth المطلوبة والمعتمدة:
                          </span>
                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                            {activePreset.scopes.map((s, idx) => (
                              <div
                                key={idx}
                                className="p-2.5 bg-white dark:bg-slate-800 rounded-xl border border-slate-200/70 dark:border-slate-700 space-y-1"
                              >
                                <span
                                  className="font-mono font-bold text-amber-700 dark:text-amber-400 text-[10px] block truncate"
                                  title={s.name}
                                >
                                  {s.name.replace("https://www.googleapis.com/auth/", "")}
                                </span>
                                <span className="text-[10px] text-slate-500 dark:text-slate-400 leading-tight block">
                                  {s.desc}
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>

                        <div className="pt-2 border-t border-slate-200/70 dark:border-slate-700">
                          <span className="text-[10.5px] font-bold text-slate-400 block mb-1">
                            مميزات النظام المعتمدة:
                          </span>
                          <ul className="text-[11px] text-slate-600 dark:text-slate-300 space-y-1 list-disc list-inside">
                            {activePreset.features.map((feat, idx) => (
                              <li key={idx}>{feat}</li>
                            ))}
                          </ul>
                        </div>
                      </div>
                    </div>
                  );
                })()}

                {/* Developer Zone (Collapsed) */}
                <div className="bg-slate-50 dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setShowDevOptions(!showDevOptions)}
                    className="w-full flex justify-between items-center p-4 text-xs font-bold text-slate-500 hover:text-slate-700 dark:hover:text-slate-300"
                  >
                    <span className="flex items-center gap-2">
                      <Settings size={14} /> إعدادات المطورين المتقدمة (API Keys & Redirects)
                    </span>
                    {showDevOptions ? (
                      <ChevronUp size={16} />
                    ) : (
                      <ChevronDown size={16} />
                    )}
                  </button>

                  {showDevOptions && (
                    <div className="p-4 pt-2 space-y-3 animate-slide-down border-t border-slate-200 dark:border-slate-800">
                      <div className="p-3 bg-amber-50 dark:bg-amber-900/15 rounded-lg text-[10px] text-amber-700 dark:text-amber-400 mb-2 flex gap-2">
                        <div className="shrink-0 pt-0.5">
                          <AlertTriangle size={14} className="text-amber-500" />
                        </div>
                        تغيير هذه القيم قد يؤدي لفقدان الاتصال. لا تعدلها إلا
                        إذا كنت تعرف ما تفعل.
                      </div>

                      <div className="p-3 bg-emerald-50 dark:bg-emerald-900/15 rounded-lg text-[10.5px] text-emerald-800 dark:text-emerald-400 mb-2 flex flex-col gap-1.5 border border-emerald-100 dark:border-emerald-800">
                        <div className="flex items-center gap-1.5 font-bold">
                          <CheckCircle2 size={14} /> دعم التدفق السحابي الديناميكي
                        </div>
                        <p className="opacity-90">
                          بفضل ميزة <b>التدفق السحابي المتصفحي</b> (Custom Tab)، إذا قمت بإدخال <b>Web Client ID</b> خاص بك في هذه الحقول، <b>فأنت لا تحتاج إطلاقاً إلى إدخال بصمة SHA-1 أو إعادة بناء التطبيق.</b>
                          <br/><br/>
                          سيتجاوز التطبيق الإعدادات الأصلية القديمة (strings.xml) ويفتح متصفح آمن مباشرة، مما يجعل الربط يعمل بشكل ديناميكي وفعال 100%!
                        </p>
                      </div>
                      <input
                        type="text"
                        placeholder="Client ID (يفضل وضع Web Client ID)"
                        value={formData.googleDriveClientId}
                        onChange={(e) =>
                          setFormData({
                            ...formData,
                            googleDriveClientId: e.target.value,
                          })
                        }
                        className="w-full p-3 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl outline-none font-mono text-xs text-slate-800 dark:text-white"
                      />
                      <input
                        type="text"
                        placeholder="Client Secret"
                        value={formData.googleDriveClientSecret}
                        onChange={(e) =>
                          setFormData({
                            ...formData,
                            googleDriveClientSecret: e.target.value,
                          })
                        }
                        className="w-full p-3 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl outline-none font-mono text-xs text-slate-800 dark:text-white"
                      />
                      <input
                        type="text"
                        placeholder={`Redirect URI (تلقائي: ${window.location.origin}/)`}
                        value={formData.googleDriveRedirectUri}
                        onChange={(e) =>
                          setFormData({
                            ...formData,
                            googleDriveRedirectUri: e.target.value,
                          })
                        }
                        className="w-full p-3 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl outline-none font-mono text-xs text-slate-800 dark:text-white"
                      />
                      <input
                        type="text"
                        placeholder={`رابط سيرفر ${formData.appName || "أندرو"} السحابي (Proxy URL)`}
                        value={formData.googleDriveProxyUrl || ""}
                        onChange={(e) =>
                          setFormData({
                            ...formData,
                            googleDriveProxyUrl: e.target.value,
                          })
                        }
                        className="w-full p-3 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl outline-none font-mono text-xs text-slate-800 dark:text-white"
                      />
                    </div>
                  )}
                </div>

                {/* Danger Zone: Logout */}
              </div>
            )}

            {/* LIVE UPDATES & MULTI-PLATFORM BUILDER TAB */}
            {activeTab === "updates" && (
              <PlatformUpdatesSettingsTab
                formData={formData}
                setFormData={setFormData}
                isConnected={isConnected}
                onLiveSettingsChange={onLiveSettingsChange}
                onConnectCloud={onConnectCloud}
              />
            )}

            {/* POS & SYSTEM TABS */}
            {activeTab === "pos" && (
              <div className="space-y-6 animate-fade-in max-w-3xl mx-auto pb-8 p-2">
                {/* Section 1: Shifts & Drawer */}
                <div className="bg-white dark:bg-slate-800 p-5 rounded-3xl border border-slate-200 dark:border-slate-700 shadow-sm space-y-4">
                  <div className="flex items-center justify-between pb-2 border-b border-slate-100 dark:border-slate-700">
                    <div className="flex items-center gap-2">
                      <Clock
                        size={22}
                        className="text-amber-600 dark:text-amber-500 shrink-0"
                      />
                      <h3 className="font-bold text-slate-800 dark:text-white text-sm">
                        نظام الورديات وإدارة الدرج (Shifts & Z-Report)
                      </h3>
                    </div>
                    <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-amber-50 dark:bg-amber-900/30 text-amber-700 dark:text-amber-400">
                      تقفيل يومي
                    </span>
                  </div>

                  <label className="flex items-center justify-between cursor-pointer group">
                    <div className="flex items-center gap-3">
                      <div
                        className={`relative w-10 h-6 shrink-0 rounded-full transition-colors ${
                          formData.enableShifts
                            ? "bg-amber-500"
                            : "bg-slate-300 dark:bg-slate-700"
                        }`}
                      >
                        <div
                          className={`absolute top-1 right-1 bg-white w-4 h-4 rounded-full shadow-sm transition-transform ${
                            formData.enableShifts
                              ? "-translate-x-4"
                              : "translate-x-0"
                          }`}
                        ></div>
                      </div>
                      <div>
                        <span className="font-bold text-slate-800 dark:text-white text-sm block">
                          تفعيل نظام الورديات والـ Z-Report
                        </span>
                        <p className="text-xs text-slate-500">
                          إلزامية فتح وردية برصيد افتتاحي، وحساب العجز والزيادة عند إغلاق اليومية
                        </p>
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      checked={!!formData.enableShifts}
                      onChange={(e) =>
                        setFormData({
                          ...formData,
                          enableShifts: e.target.checked,
                        })
                      }
                      className="hidden"
                    />
                  </label>
                </div>

                {/* Section 2: POS Mode & Cashier Behavior */}
                <div className="bg-white dark:bg-slate-800 p-5 rounded-3xl border border-slate-200 dark:border-slate-700 shadow-sm space-y-4">
                  <div className="flex items-center gap-2 mb-2 pb-2 border-b border-slate-100 dark:border-slate-700">
                    <Store
                      size={22}
                      className="text-amber-600 dark:text-amber-500 shrink-0"
                    />
                    <h3 className="font-bold text-slate-800 dark:text-white text-sm">
                      سلوك الكاشير وواجهة نقطة البيع
                    </h3>
                  </div>

                  <div>
                    <label className="text-xs font-bold text-slate-500 mb-2 block">
                      واجهة الكاشير (POS Mode)
                    </label>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          setFormData({ ...formData, posMode: "retail" })
                        }
                        className={`flex-1 p-3 rounded-xl border text-sm font-bold flex flex-col items-center gap-1 transition ${
                          formData.posMode !== "boutique"
                            ? "border-amber-500 bg-amber-500 text-white shadow-lg shadow-amber-500/20"
                            : "border-slate-200 text-slate-500 bg-white dark:bg-slate-800 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700"
                        }`}
                      >
                        <Scan size={20} />
                        سوبر ماركت (Retail)
                        <span className="text-[9px] font-normal opacity-90">
                          تركيز على الباركود وسرعة الإدخال
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setFormData({ ...formData, posMode: "boutique" })
                        }
                        className={`flex-1 p-3 rounded-xl border text-sm font-bold flex flex-col items-center gap-1 transition ${
                          formData.posMode === "boutique"
                            ? "border-amber-500 bg-amber-500 text-white shadow-lg shadow-amber-500/20"
                            : "border-slate-200 text-slate-500 bg-white dark:bg-slate-800 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700"
                        }`}
                      >
                        <LayoutGrid size={20} />
                        بوتيك (Boutique)
                        <span className="text-[9px] font-normal opacity-90">
                          تركيز على الأقسام وصور المنتجات
                        </span>
                      </button>
                    </div>
                  </div>

                  <div className="pt-2 border-t border-slate-100 dark:border-slate-700/50">
                    <label className="text-xs font-bold text-slate-500 mb-2 block">
                      طريقة الدفع الافتراضية
                    </label>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      {(
                        [
                          { id: "cash", label: "💵 كاش" },
                          { id: "visa", label: "💳 شبكة" },
                          { id: "transfer", label: "🏦 تحويل" },
                          { id: "credit", label: "📒 آجل" },
                        ] as { id: PaymentMethod; label: string }[]
                      ).map((pm) => {
                        const active =
                          (formData.posDefaultPayment || "cash") === pm.id;
                        return (
                          <button
                            key={pm.id}
                            type="button"
                            onClick={() =>
                              setFormData({
                                ...formData,
                                posDefaultPayment: pm.id,
                              })
                            }
                            className={`py-2.5 px-3 rounded-xl text-xs font-bold border transition ${
                              active
                                ? "bg-amber-500 text-white border-amber-500 shadow-md shadow-amber-500/20"
                                : "bg-slate-50 dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700"
                            }`}
                          >
                            {pm.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="pt-2 border-t border-slate-100 dark:border-slate-700/50">
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-xs font-bold text-slate-500 flex items-center gap-1.5">
                        <Banknote size={14} className="text-emerald-500" />
                        أزرار الدفع السريع (Quick Cash)
                      </label>
                      <div className="flex gap-1">
                        {["20,50,100,200", "50,100,200,500", "100,200,500,1000"].map(
                          (preset) => (
                            <button
                              key={preset}
                              type="button"
                              onClick={() =>
                                setFormData({
                                  ...formData,
                                  posQuickCashList: preset,
                                })
                              }
                              className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300 hover:bg-amber-100 hover:text-amber-700"
                            >
                              {preset}
                            </button>
                          ),
                        )}
                      </div>
                    </div>
                    <input
                      type="text"
                      value={formData.posQuickCashList || "50,100,200,500"}
                      onChange={(e) =>
                        setFormData({
                          ...formData,
                          posQuickCashList: e.target.value,
                        })
                      }
                      className="w-full p-3 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-sm font-bold text-slate-900 dark:text-white focus:border-amber-500 outline-none"
                      placeholder="مثال: 50,100,200,500"
                      dir="ltr"
                    />
                  </div>

                  {[
                    {
                      key: "posAutoFocusScanner" as const,
                      title: "تركيز تلقائي على حقل الباركود",
                      desc: "إرجاع المؤشر تلقائياً لحقل المسح بعد كل إضافة في وضع البيع",
                      checked: formData.posAutoFocusScanner !== false,
                    },
                    {
                      key: "posAllowPriceEdit" as const,
                      title: "تعديل سعر القطعة داخل السلة",
                      desc: "السماح للكاشير بتعديل سعر بيع الوحدة مباشرة داخل الفاتورة",
                      checked: formData.posAllowPriceEdit !== false,
                    },
                    {
                      key: "posShowProfitInCart" as const,
                      title: "عرض صافي الربح التقديري في السلة",
                      desc: "إظهار هامش الربح المتوقع للفاتورة (يختفي تلقائياً عند تفعيل وضع الخصوصية)",
                      checked: !!formData.posShowProfitInCart,
                    },
                    {
                      key: "posRequireCustomer" as const,
                      title: "إلزامية اختيار العميل",
                      desc: "لا يمكن إتمام البيع بدون كتابة أو اختيار العميل ورقم هاتفه",
                      checked: !!formData.posRequireCustomer,
                    },
                  ].map((item) => (
                    <label
                      key={item.key}
                      className="flex items-center justify-between cursor-pointer group pt-2 border-t border-slate-100 dark:border-slate-700/50"
                    >
                      <div className="flex items-center gap-3">
                        <div
                          className={`relative w-10 h-6 shrink-0 rounded-full transition-colors ${
                            item.checked
                              ? "bg-amber-500"
                              : "bg-slate-300 dark:bg-slate-700"
                          }`}
                        >
                          <div
                            className={`absolute top-1 right-1 bg-white w-4 h-4 rounded-full shadow-sm transition-transform ${
                              item.checked ? "-translate-x-4" : "translate-x-0"
                            }`}
                          ></div>
                        </div>
                        <div>
                          <span className="font-bold text-slate-800 dark:text-white text-sm block">
                            {item.title}
                          </span>
                          <p className="text-xs text-slate-500">{item.desc}</p>
                        </div>
                      </div>
                      <input
                        type="checkbox"
                        checked={item.checked}
                        onChange={(e) =>
                          setFormData({
                            ...formData,
                            [item.key]: e.target.checked,
                          })
                        }
                        className="hidden"
                      />
                    </label>
                  ))}
                </div>

                {/* Section 3: Discounts, Tax & Smart Rounding */}
                <div className="bg-white dark:bg-slate-800 p-5 rounded-3xl border border-slate-200 dark:border-slate-700 shadow-sm space-y-4">
                  <div className="flex items-center gap-2 mb-2 pb-2 border-b border-slate-100 dark:border-slate-700">
                    <Percent
                      size={22}
                      className="text-amber-600 dark:text-amber-500 shrink-0"
                    />
                    <h3 className="font-bold text-slate-800 dark:text-white text-sm">
                      الخصومات والضرائب والتقريب الذكي
                    </h3>
                  </div>

                  <label className="flex items-center justify-between cursor-pointer group">
                    <div className="flex items-center gap-3">
                      <div
                        className={`relative w-10 h-6 shrink-0 rounded-full transition-colors ${
                          formData.posEnableDiscounts !== false
                            ? "bg-amber-500"
                            : "bg-slate-300 dark:bg-slate-700"
                        }`}
                      >
                        <div
                          className={`absolute top-1 right-1 bg-white w-4 h-4 rounded-full shadow-sm transition-transform ${
                            formData.posEnableDiscounts !== false
                              ? "-translate-x-4"
                              : "translate-x-0"
                          }`}
                        ></div>
                      </div>
                      <div>
                        <span className="font-bold text-slate-800 dark:text-white text-sm block">
                          تفعيل الخصومات للكاشير
                        </span>
                        <p className="text-xs text-slate-500">
                          السماح بتطبيق خصم بنسبة مئوية % أو مبلغ ثابت ج.م
                        </p>
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      checked={formData.posEnableDiscounts !== false}
                      onChange={(e) =>
                        setFormData({
                          ...formData,
                          posEnableDiscounts: e.target.checked,
                        })
                      }
                      className="hidden"
                    />
                  </label>

                  {formData.posEnableDiscounts !== false && (
                    <div className="space-y-3 pt-2 border-t border-slate-100 dark:border-slate-700/50 animate-fade-in">
                      <div className="px-3 py-2 rounded-xl bg-amber-50 dark:bg-amber-900/20 border border-amber-200/70 dark:border-amber-700/40 text-[11px] font-bold text-amber-800 dark:text-amber-200">
                        تُدار قيمة ونسبة الخصم من هنا وتُطبّق تلقائياً داخل نافذة الكاشير دون الحاجة لزر خصم مباشر أثناء البيع.
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <div>
                          <label className="text-[11px] font-bold text-slate-500 mb-1.5 block">
                            نوع الخصم الافتراضي
                          </label>
                          <div className="flex gap-2">
                            <button
                              type="button"
                              onClick={() =>
                                setFormData({
                                  ...formData,
                                  posDefaultDiscountType: "fixed",
                                })
                              }
                              className={`flex-1 py-2 rounded-xl text-xs font-bold border transition ${
                                (formData.posDefaultDiscountType || "fixed") ===
                                "fixed"
                                  ? "bg-amber-500 text-white border-amber-500"
                                  : "bg-slate-50 dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700"
                              }`}
                            >
                              مبلغ (ج.م)
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setFormData({
                                  ...formData,
                                  posDefaultDiscountType: "percent",
                                })
                              }
                              className={`flex-1 py-2 rounded-xl text-xs font-bold border transition ${
                                formData.posDefaultDiscountType === "percent"
                                  ? "bg-amber-500 text-white border-amber-500"
                                  : "bg-slate-50 dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700"
                              }`}
                            >
                              نسبة (%)
                            </button>
                          </div>
                        </div>

                        <div>
                          <div className="flex items-center justify-between mb-1.5">
                            <label className="text-[11px] font-bold text-slate-500">
                              قيمة الخصم التلقائي (
                              {formData.posDefaultDiscountType === "percent"
                                ? "%"
                                : "ج.م"}
                              )
                            </label>
                            <div className="flex gap-1">
                              {[0, 5, 10, 15, 20].map((v) => (
                                <button
                                  key={v}
                                  type="button"
                                  onClick={() =>
                                    setFormData({
                                      ...formData,
                                      posDefaultDiscountValue: v,
                                    })
                                  }
                                  className={`text-[10px] font-bold px-1.5 py-0.5 rounded transition ${
                                    (formData.posDefaultDiscountValue || 0) === v
                                      ? "bg-amber-500 text-white"
                                      : "bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300"
                                  }`}
                                >
                                  {v}
                                </button>
                              ))}
                            </div>
                          </div>
                          <input
                            type="number"
                            min="0"
                            step="0.5"
                            value={formData.posDefaultDiscountValue ?? 0}
                            onChange={(e) =>
                              setFormData({
                                ...formData,
                                posDefaultDiscountValue: Math.max(
                                  0,
                                  parseFloat(e.target.value) || 0,
                                ),
                              })
                            }
                            className="w-full p-2.5 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-sm font-bold text-center text-slate-900 dark:text-white focus:border-amber-500 outline-none"
                          />
                        </div>

                        <div>
                          <label className="text-[11px] font-bold text-slate-500 mb-1.5 block">
                            الحد الأقصى للخصم المسموح (%)
                          </label>
                          <input
                            type="number"
                            min="0"
                            max="100"
                            value={
                              formData.posMaxDiscountPercent !== undefined
                                ? formData.posMaxDiscountPercent
                                : 100
                            }
                            onChange={(e) =>
                              setFormData({
                                ...formData,
                                posMaxDiscountPercent: Math.max(
                                  0,
                                  Math.min(100, parseFloat(e.target.value) || 0),
                                ),
                              })
                            }
                            className="w-full p-2.5 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-sm font-bold text-center text-slate-900 dark:text-white focus:border-amber-500 outline-none"
                          />
                        </div>
                      </div>
                    </div>
                  )}

                  <div className="pt-2 border-t border-slate-100 dark:border-slate-700/50 space-y-3">
                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label className="text-xs font-bold text-slate-500">
                          نسبة ضريبة القيمة المضافة % (VAT)
                        </label>
                        <div className="flex gap-1">
                          {[0, 5, 14, 15].map((pct) => (
                            <button
                              key={pct}
                              type="button"
                              onClick={() =>
                                setFormData({ ...formData, taxRate: pct })
                              }
                              className={`text-[10px] font-bold px-2 py-0.5 rounded-md transition ${
                                (formData.taxRate || 0) === pct
                                  ? "bg-amber-500 text-white"
                                  : "bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300"
                              }`}
                            >
                              {pct}%
                            </button>
                          ))}
                        </div>
                      </div>
                      <input
                        type="number"
                        min="0"
                        max="100"
                        value={formData.taxRate || 0}
                        onChange={(e) =>
                          setFormData({
                            ...formData,
                            taxRate: Math.max(
                              0,
                              Math.min(100, parseFloat(e.target.value) || 0),
                            ),
                          })
                        }
                        className="w-full p-3 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-sm font-bold text-slate-900 dark:text-white focus:border-amber-500 outline-none"
                        placeholder="0"
                      />
                    </div>

                    <label className="flex items-center justify-between cursor-pointer group">
                      <div className="flex items-center gap-3">
                        <div
                          className={`relative w-10 h-6 shrink-0 rounded-full transition-colors ${
                            formData.taxInclusive
                              ? "bg-amber-500"
                              : "bg-slate-300 dark:bg-slate-700"
                          }`}
                        >
                          <div
                            className={`absolute top-1 right-1 bg-white w-4 h-4 rounded-full shadow-sm transition-transform ${
                              formData.taxInclusive
                                ? "-translate-x-4"
                                : "translate-x-0"
                            }`}
                          ></div>
                        </div>
                        <div>
                          <span className="font-bold text-slate-800 dark:text-white text-sm block">
                            الأسعار شاملة الضريبة
                          </span>
                          <p className="text-[10px] text-slate-500">
                            عند التفعيل تُستخرج الضريبة من داخل السعر؛ وعند الإيقاف تُضاف فوق الصافي.
                          </p>
                        </div>
                      </div>
                      <input
                        type="checkbox"
                        checked={!!formData.taxInclusive}
                        onChange={(e) =>
                          setFormData({
                            ...formData,
                            taxInclusive: e.target.checked,
                          })
                        }
                        className="hidden"
                      />
                    </label>

                    <div className="pt-2 border-t border-slate-100 dark:border-slate-700/50">
                      <label className="text-xs font-bold text-slate-500 mb-2 block">
                        تقريب صافي الفاتورة تلقائياً
                      </label>
                      <div className="grid grid-cols-3 gap-2">
                        {[
                          { id: "none", label: "بدون تقريب" },
                          { id: "nearest_1", label: "لأقرب 1 ج.م" },
                          { id: "nearest_5", label: "لأقرب 5 ج.م" },
                        ].map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() =>
                              setFormData({
                                ...formData,
                                posRoundingMode: opt.id as
                                  | "none"
                                  | "nearest_1"
                                  | "nearest_5",
                              })
                            }
                            className={`py-2 px-2 rounded-xl text-xs font-bold border transition ${
                              (formData.posRoundingMode || "none") === opt.id
                                ? "bg-amber-500 text-white border-amber-500 shadow-sm"
                                : "bg-slate-50 dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700"
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Section 4: Inventory & Smart Stocktaking */}
                <div className="bg-white dark:bg-slate-800 p-5 rounded-3xl border border-slate-200 dark:border-slate-700 shadow-sm space-y-4">
                  <div className="flex items-center gap-2 mb-2 pb-2 border-b border-slate-100 dark:border-slate-700">
                    <PackageMinus
                      size={22}
                      className="text-amber-600 dark:text-amber-500 shrink-0"
                    />
                    <h3 className="font-bold text-slate-800 dark:text-white text-sm">
                      قواعد المخزون والجرد الذكي
                    </h3>
                  </div>

                  <label className="flex items-center justify-between cursor-pointer group">
                    <div className="flex items-center gap-3">
                      <div
                        className={`relative w-10 h-6 shrink-0 rounded-full transition-colors ${
                          formData.preventNegativeStock
                            ? "bg-amber-500"
                            : "bg-slate-300 dark:bg-slate-700"
                        }`}
                      >
                        <div
                          className={`absolute top-1 right-1 bg-white w-4 h-4 rounded-full shadow-sm transition-transform ${
                            formData.preventNegativeStock
                              ? "-translate-x-4"
                              : "translate-x-0"
                          }`}
                        ></div>
                      </div>
                      <div>
                        <span className="font-bold text-slate-800 dark:text-white text-sm block">
                          منع البيع بالسالب (Negative Stock)
                        </span>
                        <p className="text-xs text-slate-500">
                          منع إضافة أو بيع أي منتج رصيده المتاح صفر
                        </p>
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      checked={!!formData.preventNegativeStock}
                      onChange={(e) =>
                        setFormData({
                          ...formData,
                          preventNegativeStock: e.target.checked,
                        })
                      }
                      className="hidden"
                    />
                  </label>

                  <label className="flex items-center justify-between cursor-pointer group pt-2 border-t border-slate-100 dark:border-slate-700/50">
                    <div className="flex items-center gap-3">
                      <div
                        className={`relative w-10 h-6 shrink-0 rounded-full transition-colors ${
                          formData.lowStockAlerts !== false
                            ? "bg-amber-500"
                            : "bg-slate-300 dark:bg-slate-700"
                        }`}
                      >
                        <div
                          className={`absolute top-1 right-1 bg-white w-4 h-4 rounded-full shadow-sm transition-transform ${
                            formData.lowStockAlerts !== false
                              ? "-translate-x-4"
                              : "translate-x-0"
                          }`}
                        ></div>
                      </div>
                      <div>
                        <span className="font-bold text-slate-800 dark:text-white text-sm block">
                          تنبيهات نواقص المخزون
                        </span>
                        <p className="text-xs text-slate-500">
                          إرسال تنبيه عندما يقل الرصيد عن الحد المسموح
                        </p>
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      checked={formData.lowStockAlerts !== false}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        setFormData({
                          ...formData,
                          lowStockAlerts: checked,
                        });
                        if (onLiveSettingsChange) {
                          onLiveSettingsChange({ lowStockAlerts: checked });
                        }
                      }}
                      className="hidden"
                    />
                  </label>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-slate-100 dark:border-slate-700/50">
                    {formData.lowStockAlerts !== false && (
                      <div>
                        <label className="text-[11px] font-bold text-slate-500 mb-1 block">
                          حد تنبيه النواقص العام
                        </label>
                        <input
                          type="number"
                          min="1"
                          max="1000"
                          value={formData.lowStockThreshold || 5}
                          onChange={(e) => {
                            const val = Math.max(
                              1,
                              parseInt(e.target.value) || 5,
                            );
                            setFormData({
                              ...formData,
                              lowStockThreshold: val,
                            });
                            if (onLiveSettingsChange) {
                              onLiveSettingsChange({ lowStockThreshold: val });
                            }
                          }}
                          className="w-full p-2.5 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-sm text-center font-bold text-slate-900 dark:text-white focus:border-amber-500 outline-none"
                        />
                      </div>
                    )}
                    <div>
                      <label className="text-[11px] font-bold text-slate-500 mb-1 block">
                        الحد الافتراضي للأصناف الجديدة
                      </label>
                      <input
                        type="number"
                        min="0"
                        max="1000"
                        value={
                          formData.defaultMinStockLevel !== undefined
                            ? formData.defaultMinStockLevel
                            : 3
                        }
                        onChange={(e) =>
                          setFormData({
                            ...formData,
                            defaultMinStockLevel: Math.max(
                              0,
                              parseInt(e.target.value) || 0,
                            ),
                          })
                        }
                      className="w-full p-2.5 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-sm text-center font-bold text-slate-900 dark:text-white focus:border-amber-500 outline-none tabular-nums"
                      />
                    </div>

                    <div className="sm:col-span-2 pt-2 border-t border-slate-100 dark:border-slate-700/50 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <label className="text-[11px] font-bold text-slate-500 block">
                            أفق رادار إعادة الطلب الذكي (أيام التغطية المستهدفة)
                          </label>
                          <p className="text-[10px] text-slate-400">
                            حساب الكمية المقترحة للطلب تلقائياً حسب معدل السحب اليومي خلال آخر 30 يوماً
                          </p>
                        </div>
                        <div className="flex items-center gap-1.5">
                          {[7, 14, 30].map((days) => (
                            <button
                              key={days}
                              type="button"
                              onClick={() =>
                                setFormData({
                                  ...formData,
                                  inventoryReorderDays: days,
                                })
                              }
                              className={`min-h-[38px] px-2.5 py-1 rounded-xl text-xs font-bold border transition tabular-nums ${
                                (formData.inventoryReorderDays ?? 14) === days
                                  ? "bg-amber-500 text-white border-amber-500 shadow-sm"
                                  : "bg-slate-50 dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700"
                              }`}
                            >
                              {days} يوم
                            </button>
                          ))}
                          <input
                            type="number"
                            min="1"
                            max="180"
                            value={formData.inventoryReorderDays ?? 14}
                            onChange={(e) =>
                              setFormData({
                                ...formData,
                                inventoryReorderDays: Math.max(
                                  1,
                                  Math.min(180, parseInt(e.target.value) || 14),
                                ),
                              })
                            }
                            className="w-16 p-2 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-bold text-center text-slate-900 dark:text-white focus:border-amber-500 outline-none tabular-nums"
                          />
                        </div>
                      </div>

                      <label className="flex items-center justify-between cursor-pointer group pt-2 border-t border-slate-100 dark:border-slate-700/50">
                        <div className="flex items-center gap-3">
                          <div
                            className={`relative w-10 h-6 shrink-0 rounded-full transition-colors ${
                              formData.inventoryShowCostInList !== false
                                ? "bg-amber-500"
                                : "bg-slate-300 dark:bg-slate-700"
                            }`}
                          >
                            <div
                              className={`absolute top-1 right-1 bg-white w-4 h-4 rounded-full shadow-sm transition-transform ${
                                formData.inventoryShowCostInList !== false
                                  ? "-translate-x-4"
                                  : "translate-x-0"
                              }`}
                            ></div>
                          </div>
                          <div>
                            <span className="font-bold text-slate-800 dark:text-white text-sm block">
                              عرض التكلفة وهامش الربح في بطاقات المخزن
                            </span>
                            <p className="text-xs text-slate-500">
                              إظهار سعر التكلفة ونسبة الربح بكل صنف (يختفي تلقائياً عند تفعيل وضع الخصوصية)
                            </p>
                          </div>
                        </div>
                        <input
                          type="checkbox"
                          checked={formData.inventoryShowCostInList !== false}
                          onChange={(e) =>
                            setFormData({
                              ...formData,
                              inventoryShowCostInList: e.target.checked,
                            })
                          }
                          className="hidden"
                        />
                      </label>

                      <label className="flex items-center justify-between cursor-pointer group pt-2 border-t border-slate-100 dark:border-slate-700/50">
                        <div className="flex items-center gap-3">
                          <div
                            className={`relative w-10 h-6 shrink-0 rounded-full transition-colors ${
                              formData.inventoryAutoGenerateSku !== false
                                ? "bg-amber-500"
                                : "bg-slate-300 dark:bg-slate-700"
                            }`}
                          >
                            <div
                              className={`absolute top-1 right-1 bg-white w-4 h-4 rounded-full shadow-sm transition-transform ${
                                formData.inventoryAutoGenerateSku !== false
                                  ? "-translate-x-4"
                                  : "translate-x-0"
                              }`}
                            ></div>
                          </div>
                          <div>
                            <span className="font-bold text-slate-800 dark:text-white text-sm block">
                              توليد باركود SKU تلقائي عند إضافة صنف جديد
                            </span>
                            <p className="text-xs text-slate-500">
                              إنشاء كود SKU تلقائي بالبادئة المحددة إذا تم ترك حقل الباركود فارغاً
                            </p>
                          </div>
                        </div>
                        <input
                          type="checkbox"
                          checked={formData.inventoryAutoGenerateSku !== false}
                          onChange={(e) =>
                            setFormData({
                              ...formData,
                              inventoryAutoGenerateSku: e.target.checked,
                            })
                          }
                          className="hidden"
                        />
                      </label>
                    </div>
                  </div>

                  <div className="pt-2 border-t border-slate-100 dark:border-slate-700/50 space-y-3">
                    <div>
                      <label className="text-xs font-bold text-slate-500 mb-2 flex items-center gap-1.5">
                        <ClipboardList size={14} className="text-amber-500" />
                        نمط شاشة الجرد الافتراضي
                      </label>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            setFormData({ ...formData, stocktakingMode: "all" })
                          }
                          className={`flex-1 py-2.5 px-3 rounded-xl text-xs font-bold border transition ${
                            (formData.stocktakingMode || "all") === "all"
                              ? "bg-amber-500 text-white border-amber-500 shadow-sm"
                              : "bg-slate-50 dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700"
                          }`}
                        >
                          عرض جميع الأصناف للمطابقة
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setFormData({
                              ...formData,
                              stocktakingMode: "scan_only",
                            })
                          }
                          className={`flex-1 py-2.5 px-3 rounded-xl text-xs font-bold border transition ${
                            formData.stocktakingMode === "scan_only"
                              ? "bg-amber-500 text-white border-amber-500 shadow-sm"
                              : "bg-slate-50 dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700"
                          }`}
                        >
                          جرد بالمسح التراكمي فقط
                        </button>
                      </div>
                    </div>

                    <label className="flex items-center justify-between cursor-pointer group">
                      <div className="flex items-center gap-3">
                        <div
                          className={`relative w-10 h-6 shrink-0 rounded-full transition-colors ${
                            formData.stocktakingDedupSerials !== false
                              ? "bg-amber-500"
                              : "bg-slate-300 dark:bg-slate-700"
                          }`}
                        >
                          <div
                            className={`absolute top-1 right-1 bg-white w-4 h-4 rounded-full shadow-sm transition-transform ${
                              formData.stocktakingDedupSerials !== false
                                ? "-translate-x-4"
                                : "translate-x-0"
                            }`}
                          ></div>
                        </div>
                        <div>
                          <span className="font-bold text-slate-800 dark:text-white text-sm block">
                            منع تكرار مسح نفس السيريال في الجرد
                          </span>
                          <p className="text-xs text-slate-500">
                            تنبيه ذكي عند مسح نفس باركود القطعة المسلسلة مرتين بالخطأ
                          </p>
                        </div>
                      </div>
                      <input
                        type="checkbox"
                        checked={formData.stocktakingDedupSerials !== false}
                        onChange={(e) =>
                          setFormData({
                            ...formData,
                            stocktakingDedupSerials: e.target.checked,
                          })
                        }
                        className="hidden"
                      />
                    </label>

                    <label className="flex items-center justify-between cursor-pointer group pt-2 border-t border-slate-100 dark:border-slate-700/50">
                      <div className="flex items-center gap-3">
                        <div
                          className={`relative w-10 h-6 shrink-0 rounded-full transition-colors ${
                            formData.stocktakingBlindCount
                              ? "bg-amber-500"
                              : "bg-slate-300 dark:bg-slate-700"
                          }`}
                        >
                          <div
                            className={`absolute top-1 right-1 bg-white w-4 h-4 rounded-full shadow-sm transition-transform ${
                              formData.stocktakingBlindCount
                                ? "-translate-x-4"
                                : "translate-x-0"
                            }`}
                          ></div>
                        </div>
                        <div>
                          <span className="font-bold text-slate-800 dark:text-white text-sm block">
                            الجرد الأعمى (Blind Stocktake)
                          </span>
                          <p className="text-xs text-slate-500">
                            إخفاء الرصيد الدفتري وفروق الجرد أثناء العد لضمان دقة المطابقة
                          </p>
                        </div>
                      </div>
                      <input
                        type="checkbox"
                        checked={!!formData.stocktakingBlindCount}
                        onChange={(e) =>
                          setFormData({
                            ...formData,
                            stocktakingBlindCount: e.target.checked,
                          })
                        }
                        className="hidden"
                      />
                    </label>

                    <label className="flex items-center justify-between cursor-pointer group pt-2 border-t border-slate-100 dark:border-slate-700/50">
                      <div className="flex items-center gap-3">
                        <div
                          className={`relative w-10 h-6 shrink-0 rounded-full transition-colors ${
                            formData.stocktakingAutoSaveDraft !== false
                              ? "bg-amber-500"
                              : "bg-slate-300 dark:bg-slate-700"
                          }`}
                        >
                          <div
                            className={`absolute top-1 right-1 bg-white w-4 h-4 rounded-full shadow-sm transition-transform ${
                              formData.stocktakingAutoSaveDraft !== false
                                ? "-translate-x-4"
                                : "translate-x-0"
                            }`}
                          ></div>
                        </div>
                        <div>
                          <span className="font-bold text-slate-800 dark:text-white text-sm block">
                            حفظ مسودة الجرد تلقائياً
                          </span>
                          <p className="text-xs text-slate-500">
                            الاحتفاظ بالكميات المجرودة محلياً عند إغلاق الشاشة واستئنافها لاحقاً
                          </p>
                        </div>
                      </div>
                      <input
                        type="checkbox"
                        checked={formData.stocktakingAutoSaveDraft !== false}
                        onChange={(e) =>
                          setFormData({
                            ...formData,
                            stocktakingAutoSaveDraft: e.target.checked,
                          })
                        }
                      className="hidden"
                    />
                  </label>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-slate-100 dark:border-slate-700/50">
                    <div>
                      <label className="text-[11px] font-bold text-slate-500 mb-1.5 block">
                        خطوة العد السريعة باللمس في شاشة الجرد
                      </label>
                      <div className="flex gap-1.5">
                        {([1, 5, 10] as const).map((step) => (
                          <button
                            key={step}
                            type="button"
                            onClick={() =>
                              setFormData({
                                ...formData,
                                stocktakingDefaultStep: step,
                              })
                            }
                            className={`flex-1 min-h-[44px] py-2 rounded-xl text-xs font-black border transition tabular-nums ${
                              (formData.stocktakingDefaultStep || 1) === step
                                ? "bg-amber-500 text-white border-amber-500 shadow-sm"
                                : "bg-slate-50 dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700"
                            }`}
                          >
                            +{step} / -{step}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div>
                      <div className="flex items-center justify-between mb-1.5">
                        <label className="text-[11px] font-bold text-slate-500">
                          حد تنبيه الفروقات الحرجة في الجرد (%)
                        </label>
                        <div className="flex gap-1">
                          {[5, 10, 20].map((pct) => (
                            <button
                              key={pct}
                              type="button"
                              onClick={() =>
                                setFormData({
                                  ...formData,
                                  stocktakingVarianceWarningPct: pct,
                                })
                              }
                              className={`text-[10px] font-bold px-1.5 py-0.5 rounded transition tabular-nums ${
                                (formData.stocktakingVarianceWarningPct ?? 10) ===
                                pct
                                  ? "bg-amber-500 text-white"
                                  : "bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300"
                              }`}
                            >
                              {pct}%
                            </button>
                          ))}
                        </div>
                      </div>
                      <input
                        type="number"
                        min="1"
                        max="100"
                        value={formData.stocktakingVarianceWarningPct ?? 10}
                        onChange={(e) =>
                          setFormData({
                            ...formData,
                            stocktakingVarianceWarningPct: Math.max(
                              1,
                              Math.min(100, parseFloat(e.target.value) || 10),
                            ),
                          })
                        }
                        className="w-full min-h-[44px] p-2.5 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-sm font-bold text-center text-slate-900 dark:text-white focus:border-amber-500 outline-none tabular-nums"
                      />
                    </div>
                  </div>

                  <div className="pt-2 border-t border-slate-100 dark:border-slate-700/50 space-y-3">
                    <div>
                      <label className="text-[11px] font-bold text-slate-500 mb-1.5 block">
                        معالجة الأصناف غير المجرودة عند اعتماد التسوية
                      </label>
                      <div className="flex gap-2">
                        {[
                          {
                            id: "ignore",
                            label: "إبقاء الرصيد الدفتري كما هو",
                          },
                          {
                            id: "zero",
                            label: "تصفير غير المجرود تلقائياً (جرد شامل)",
                          },
                        ].map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() =>
                              setFormData({
                                ...formData,
                                stocktakingUncountedAction: opt.id as
                                  | "ignore"
                                  | "zero",
                              })
                            }
                            className={`flex-1 min-h-[44px] py-2 px-3 rounded-xl text-xs font-bold border transition ${
                              (formData.stocktakingUncountedAction || "ignore") ===
                              opt.id
                                ? "bg-amber-500 text-white border-amber-500 shadow-sm"
                                : "bg-slate-50 dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700"
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <label className="flex items-center justify-between cursor-pointer group pt-2 border-t border-slate-100 dark:border-slate-700/50">
                      <div className="flex items-center gap-3">
                        <div
                          className={`relative w-10 h-6 shrink-0 rounded-full transition-colors ${
                            formData.stocktakingRequireNoteOnVariance
                              ? "bg-amber-500"
                              : "bg-slate-300 dark:bg-slate-700"
                          }`}
                        >
                          <div
                            className={`absolute top-1 right-1 bg-white w-4 h-4 rounded-full shadow-sm transition-transform ${
                              formData.stocktakingRequireNoteOnVariance
                                ? "-translate-x-4"
                                : "translate-x-0"
                            }`}
                          ></div>
                        </div>
                        <div>
                          <span className="font-bold text-slate-800 dark:text-white text-sm block">
                            إلزام كتابة سبب عند وجود فروقات جرد
                          </span>
                          <p className="text-xs text-slate-500">
                            طلب توثيق ملاحظة في سجل الجرد قبل اعتماد أي تسوية تتضمن عجزاً أو زيادة
                          </p>
                        </div>
                      </div>
                      <input
                        type="checkbox"
                        checked={!!formData.stocktakingRequireNoteOnVariance}
                        onChange={(e) =>
                          setFormData({
                            ...formData,
                            stocktakingRequireNoteOnVariance: e.target.checked,
                          })
                        }
                        className="hidden"
                      />
                    </label>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-slate-100 dark:border-slate-700/50">
                      <div>
                        <label className="text-[11px] font-bold text-slate-500 mb-1.5 block">
                          نوع باركود الأصناف الافتراضي
                        </label>
                        <div className="flex gap-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              setFormData({
                                ...formData,
                                inventoryDefaultBarcodeType: "linear",
                              })
                            }
                            className={`flex-1 py-2 rounded-xl text-xs font-bold border transition ${
                              (formData.inventoryDefaultBarcodeType ||
                                "linear") === "linear"
                                ? "bg-amber-500 text-white border-amber-500"
                                : "bg-slate-50 dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700"
                            }`}
                          >
                            شريطي (1D)
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setFormData({
                                ...formData,
                                inventoryDefaultBarcodeType: "qr",
                              })
                            }
                            className={`flex-1 py-2 rounded-xl text-xs font-bold border transition ${
                              formData.inventoryDefaultBarcodeType === "qr"
                                ? "bg-amber-500 text-white border-amber-500"
                                : "bg-slate-50 dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700"
                            }`}
                          >
                            QR مربع
                          </button>
                        </div>
                      </div>

                      <div>
                        <label className="text-[11px] font-bold text-slate-500 mb-1.5 block">
                          بادئة توليد الباركود التلقائي
                        </label>
                        <input
                          type="text"
                          value={formData.inventoryBarcodePrefix || ""}
                          onChange={(e) =>
                            setFormData({
                              ...formData,
                              inventoryBarcodePrefix: e.target.value
                                .toUpperCase()
                                .slice(0, 6),
                            })
                          }
                          placeholder="مثال: AT-"
                          dir="ltr"
                          className="w-full p-2.5 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-sm font-bold text-center text-slate-900 dark:text-white focus:border-amber-500 outline-none"
                        />
                      </div>

                      <div>
                        <div className="flex items-center justify-between mb-1.5">
                          <label className="text-[11px] font-bold text-slate-500">
                            هامش الربح الافتراضي (%)
                          </label>
                          <div className="flex gap-1">
                            {[20, 30, 50].map((m) => (
                              <button
                                key={m}
                                type="button"
                                onClick={() =>
                                  setFormData({
                                    ...formData,
                                    inventoryDefaultProfitMargin: m,
                                  })
                                }
                                className={`text-[10px] font-bold px-1.5 py-0.5 rounded transition ${
                                  (formData.inventoryDefaultProfitMargin ??
                                    30) === m
                                    ? "bg-amber-500 text-white"
                                    : "bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300"
                                }`}
                              >
                                {m}%
                              </button>
                            ))}
                          </div>
                        </div>
                        <input
                          type="number"
                          min="0"
                          max="500"
                          value={formData.inventoryDefaultProfitMargin ?? 30}
                          onChange={(e) =>
                            setFormData({
                              ...formData,
                              inventoryDefaultProfitMargin: Math.max(
                                0,
                                parseFloat(e.target.value) || 0,
                              ),
                            })
                          }
                          className="w-full p-2.5 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-sm font-bold text-center text-slate-900 dark:text-white focus:border-amber-500 outline-none"
                        />
                      </div>
                    </div>

                    <label className="flex items-center justify-between cursor-pointer group pt-2 border-t border-slate-100 dark:border-slate-700/50">
                      <div className="flex items-center gap-3">
                        <div
                          className={`relative w-10 h-6 shrink-0 rounded-full transition-colors ${
                            formData.inventoryLowPriceGuard !== false
                              ? "bg-amber-500"
                              : "bg-slate-300 dark:bg-slate-700"
                          }`}
                        >
                          <div
                            className={`absolute top-1 right-1 bg-white w-4 h-4 rounded-full shadow-sm transition-transform ${
                              formData.inventoryLowPriceGuard !== false
                                ? "-translate-x-4"
                                : "translate-x-0"
                            }`}
                          ></div>
                        </div>
                        <div>
                          <span className="font-bold text-slate-800 dark:text-white text-sm block">
                            حماية هامش الربح (تحذير البيع تحت التكلفة)
                          </span>
                          <p className="text-xs text-slate-500">
                            تنبيه عند إدخال أو تعديل سعر بيع أقل من سعر التكلفة
                          </p>
                        </div>
                      </div>
                      <input
                        type="checkbox"
                        checked={formData.inventoryLowPriceGuard !== false}
                        onChange={(e) =>
                          setFormData({
                            ...formData,
                            inventoryLowPriceGuard: e.target.checked,
                          })
                        }
                        className="hidden"
                      />
                    </label>
                  </div>
                </div>

                {/* Section 4B: Camera & Live Barcode Scanner Settings */}
                <div className="bg-white dark:bg-slate-800 p-5 rounded-3xl border border-slate-200 dark:border-slate-700 shadow-sm space-y-4">
                  <div className="flex items-center justify-between pb-2 border-b border-slate-100 dark:border-slate-700">
                    <div className="flex items-center gap-2">
                      <Camera
                        size={22}
                        className="text-amber-600 dark:text-amber-500 shrink-0"
                      />
                      <h3 className="font-bold text-slate-800 dark:text-white text-sm">
                        إعدادات الكاميرا والماسح الضوئي للكاشير والجرد
                      </h3>
                    </div>
                    <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-400">
                      كاميرا + قارئ USB/Bluetooth
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="text-[11px] font-bold text-slate-500 mb-1.5 block">
                        عدسة الكاميرا الافتراضية
                      </label>
                      <div className="flex gap-2">
                        {[
                          { id: "environment", label: "الخلفية (الأساسية)" },
                          { id: "user", label: "الأمامية (سيلفي)" },
                        ].map((cam) => (
                          <button
                            key={cam.id}
                            type="button"
                            onClick={() =>
                              setFormData({
                                ...formData,
                                cameraPreferredFacing: cam.id as
                                  | "environment"
                                  | "user",
                              })
                            }
                            className={`flex-1 py-2 px-2 rounded-xl text-xs font-bold border transition ${
                              (formData.cameraPreferredFacing ||
                                "environment") === cam.id
                                ? "bg-amber-500 text-white border-amber-500 shadow-sm"
                                : "bg-slate-50 dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700"
                            }`}
                          >
                            {cam.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div>
                      <label className="text-[11px] font-bold text-slate-500 mb-1.5 block">
                        التقريب الافتراضي للكاميرا (Zoom)
                      </label>
                      <div className="flex gap-2">
                        {[1, 1.5, 2].map((z) => (
                          <button
                            key={z}
                            type="button"
                            onClick={() =>
                              setFormData({
                                ...formData,
                                cameraDefaultZoom: z,
                              })
                            }
                            className={`flex-1 py-2 rounded-xl text-xs font-bold border transition ${
                              (formData.cameraDefaultZoom || 1) === z
                                ? "bg-amber-500 text-white border-amber-500 shadow-sm"
                                : "bg-slate-50 dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700"
                            }`}
                          >
                            {z}x
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  <div className="pt-2 border-t border-slate-100 dark:border-slate-700/50">
                    <div>
                      <label className="text-[11px] font-bold text-slate-500 mb-1.5 block">
                        مهلة التكرار في المسح المتتابع بالكاميرا
                      </label>
                      <div className="flex gap-1.5">
                        {[
                          { ms: 700, label: "سريع (0.7ث)" },
                          { ms: 1200, label: "متوازن (1.2ث)" },
                          { ms: 2000, label: "آمن (2ث)" },
                        ].map((cd) => (
                          <button
                            key={cd.ms}
                            type="button"
                            onClick={() =>
                              setFormData({
                                ...formData,
                                cameraScanCooldownMs: cd.ms,
                              })
                            }
                            className={`flex-1 py-2 px-1.5 rounded-xl text-[11px] font-bold border transition ${
                              (formData.cameraScanCooldownMs || 1200) === cd.ms
                                ? "bg-amber-500 text-white border-amber-500"
                                : "bg-slate-50 dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700"
                            }`}
                          >
                            {cd.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-slate-100 dark:border-slate-700/50">
                    <div>
                      <label className="text-[11px] font-bold text-slate-500 mb-1.5 block">
                        جودة ودقة بث الكاميرا
                      </label>
                      <div className="flex flex-col gap-1.5">
                        {[
                          { id: "fhd", label: "فائقة 1080p (أدق للملصقات الصغيرة)" },
                          { id: "hd", label: "متوازنة 720p" },
                          { id: "balanced", label: "سريعة للأجهزة المتوسطة" },
                        ].map((res) => (
                          <button
                            key={res.id}
                            type="button"
                            onClick={() =>
                              setFormData({
                                ...formData,
                                cameraResolution: res.id as
                                  | "fhd"
                                  | "hd"
                                  | "balanced",
                              })
                            }
                            className={`py-2 px-2.5 rounded-xl text-[11px] font-bold border transition text-right ${
                              (formData.cameraResolution || "fhd") === res.id
                                ? "bg-amber-500 text-white border-amber-500 shadow-sm"
                                : "bg-slate-50 dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700"
                            }`}
                          >
                            {res.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div>
                      <label className="text-[11px] font-bold text-slate-500 mb-1.5 block">
                        تنسيقات الأكواد المستهدفة
                      </label>
                      <div className="flex flex-col gap-1.5">
                        {[
                          { id: "all", label: "الكل (QR + باركود شريطي)" },
                          { id: "1d_only", label: "باركود شريطي 1D فقط (أسرع)" },
                          { id: "qr_only", label: "أكواد QR / ثنائية الأبعاد فقط" },
                        ].map((fmt) => (
                          <button
                            key={fmt.id}
                            type="button"
                            onClick={() =>
                              setFormData({
                                ...formData,
                                cameraBarcodeFormatFilter: fmt.id as
                                  | "all"
                                  | "1d_only"
                                  | "qr_only",
                              })
                            }
                            className={`py-2 px-2.5 rounded-xl text-[11px] font-bold border transition text-right ${
                              (formData.cameraBarcodeFormatFilter || "all") ===
                              fmt.id
                                ? "bg-amber-500 text-white border-amber-500 shadow-sm"
                                : "bg-slate-50 dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700"
                            }`}
                          >
                            {fmt.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div>
                      <label className="text-[11px] font-bold text-slate-500 mb-1.5 block">
                        وضع التركيز التلقائي للكاميرا
                      </label>
                      <div className="flex flex-col gap-1.5">
                        {[
                          { id: "continuous", label: "مستمر تلقائي (Continuous)" },
                          {
                            id: "macro_tap",
                            label: "تركيز دقيق باللمس (Macro Tap)",
                          },
                        ].map((af) => (
                          <button
                            key={af.id}
                            type="button"
                            onClick={() =>
                              setFormData({
                                ...formData,
                                cameraAutofocusMode: af.id as
                                  | "continuous"
                                  | "macro_tap",
                              })
                            }
                            className={`py-2 px-2.5 rounded-xl text-[11px] font-bold border transition text-right ${
                              (formData.cameraAutofocusMode || "continuous") ===
                              af.id
                                ? "bg-amber-500 text-white border-amber-500 shadow-sm"
                                : "bg-slate-50 dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700"
                            }`}
                          >
                            {af.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  {[
                    {
                      key: "cameraContinuousScan" as const,
                      title: "المسح المتتابع السريع (Continuous Scan)",
                      desc: "إبقاء نافذة الكاميرا مفتوحة لإضافة عدة أصناف للكاشير أو الجرد دون إعادة فتح الكاميرا",
                      checked: !!formData.cameraContinuousScan,
                    },
                    {
                      key: "cameraAutoTorch" as const,
                      title: "تشغيل الفلاش تلقائياً عند فتح الكاميرا",
                      desc: "مفيد في الإضاءة المنخفضة داخل المخزن (في الأجهزة الداعمة للفلاش)",
                      checked: !!formData.cameraAutoTorch,
                    },
                    {
                      key: "cameraHighContrastEnhance" as const,
                      title: "معالجة التباين العالي للباركود الباهت",
                      desc: "تحسين قراءة ملصقات الباركود الحرارية الخفيفة أو اللامعة عبر الكاميرا",
                      checked: formData.cameraHighContrastEnhance !== false,
                    },
                    {
                      key: "cameraScanFeedback" as const,
                      title: "تنبيه صوتي واهتزاز فوري عند المسح",
                      desc: "إصدار نغمة تأكيد واهتزاز خفيف عند نجاح قراءة الباركود",
                      checked: formData.cameraScanFeedback !== false,
                    },
                  ].map((item) => (
                    <label
                      key={item.key}
                      className="flex items-center justify-between cursor-pointer group pt-2 border-t border-slate-100 dark:border-slate-700/50"
                    >
                      <div className="flex items-center gap-3">
                        <div
                          className={`relative w-10 h-6 shrink-0 rounded-full transition-colors ${
                            item.checked
                              ? "bg-amber-500"
                              : "bg-slate-300 dark:bg-slate-700"
                          }`}
                        >
                          <div
                            className={`absolute top-1 right-1 bg-white w-4 h-4 rounded-full shadow-sm transition-transform ${
                              item.checked ? "-translate-x-4" : "translate-x-0"
                            }`}
                          ></div>
                        </div>
                        <div>
                          <span className="font-bold text-slate-800 dark:text-white text-sm block">
                            {item.title}
                          </span>
                          <p className="text-xs text-slate-500">{item.desc}</p>
                        </div>
                      </div>
                      <input
                        type="checkbox"
                        checked={item.checked}
                        onChange={(e) =>
                          setFormData({
                            ...formData,
                            [item.key]: e.target.checked,
                          })
                        }
                        className="hidden"
                      />
                    </label>
                  ))}

                  {/* Direct shortcut to centralized Printing & Scanner Calibration Tab */}
                  <div className="pt-3 border-t border-slate-100 dark:border-slate-700/60 flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                      إعدادات مقاسات ملصقات الباركود، الفاصل (GAP)، وقارئات USB/Serial موحدة في تبويبة الطباعة.
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        playClick();
                        setActiveTab("printing");
                      }}
                      className="px-3 py-1.5 bg-amber-500/15 hover:bg-amber-500/25 text-amber-700 dark:text-amber-300 border border-amber-500/30 rounded-xl text-xs font-black transition cursor-pointer"
                    >
                      فتح تبويبة الطباعة والماسح
                    </button>
                  </div>
                </div>

                {/* Section 5: Receipts & Auto-Print */}
                <div className="bg-white dark:bg-slate-800 p-5 rounded-3xl border border-slate-200 dark:border-slate-700 shadow-sm space-y-4">
                  <div className="flex items-center gap-2 mb-2 pb-2 border-b border-slate-100 dark:border-slate-700">
                    <Receipt
                      size={22}
                      className="text-amber-600 dark:text-amber-500 shrink-0"
                    />
                    <h3 className="font-bold text-slate-800 dark:text-white text-sm">
                      إيصال الكاشير والطباعة
                    </h3>
                  </div>

                  <label className="flex items-center justify-between cursor-pointer group">
                    <div className="flex items-center gap-3">
                      <div
                        className={`relative w-10 h-6 shrink-0 rounded-full transition-colors ${
                          formData.posAutoPrint
                            ? "bg-amber-500"
                            : "bg-slate-300 dark:bg-slate-700"
                        }`}
                      >
                        <div
                          className={`absolute top-1 right-1 bg-white w-4 h-4 rounded-full shadow-sm transition-transform ${
                            formData.posAutoPrint
                              ? "-translate-x-4"
                              : "translate-x-0"
                          }`}
                        ></div>
                      </div>
                      <div>
                        <span className="font-bold text-slate-800 dark:text-white text-sm block">
                          الطباعة التلقائية في الكاشير
                        </span>
                        <p className="text-xs text-slate-500">
                          طباعة الإيصال تلقائياً فور إتمام الدفع
                        </p>
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      checked={!!formData.posAutoPrint}
                      onChange={(e) =>
                        setFormData({
                          ...formData,
                          posAutoPrint: e.target.checked,
                        })
                      }
                      className="hidden"
                    />
                  </label>

                  <div className="pt-2 border-t border-slate-100 dark:border-slate-700/50">
                    <label className="text-xs font-bold text-slate-500 mb-2 block">
                      عدد نسخ الإيصال عند الطباعة
                    </label>
                    <div className="flex gap-2">
                      {[1, 2, 3].map((cnt) => (
                        <button
                          key={cnt}
                          type="button"
                          onClick={() =>
                            setFormData({ ...formData, receiptCopiesCount: cnt })
                          }
                          className={`flex-1 py-2 rounded-xl text-xs font-bold border transition ${
                            (formData.receiptCopiesCount || 1) === cnt
                              ? "bg-amber-500 text-white border-amber-500 shadow-sm"
                              : "bg-slate-50 dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700"
                          }`}
                        >
                          {cnt === 1 ? "نسخة واحدة" : `${cnt} نسخ`}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="pt-2 border-t border-slate-100 dark:border-slate-700/50">
                    <label className="text-xs font-bold text-slate-500 mb-1 block">
                      تذييل إيصال الكاشير
                    </label>
                    <input
                      type="text"
                      value={formData.posReceiptFooter || "شكراً لزيارتكم!"}
                      onChange={(e) =>
                        setFormData({
                          ...formData,
                          posReceiptFooter: e.target.value,
                        })
                      }
                      className="w-full p-3 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-sm font-bold text-slate-900 dark:text-white focus:border-amber-500 outline-none"
                      placeholder="شكراً لزيارتكم!"
                    />
                  </div>
                </div>

                {/* Section 6: Cross-Environment POS & Hardware Permissions */}
                <div className="bg-white dark:bg-slate-800 p-5 rounded-3xl border border-slate-200 dark:border-slate-700 shadow-sm space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100 dark:border-slate-700">
                    <div className="flex items-center gap-2">
                      <ShieldCheck
                        size={22}
                        className="text-emerald-600 dark:text-emerald-400 shrink-0"
                      />
                      <div>
                        <h3 className="font-bold text-slate-800 dark:text-white text-sm">
                          صلاحيات العتاد والطابعات والباركود ({getPlatformInfo().name})
                        </h3>
                        <p className="text-[11px] text-slate-500">
                          فحص وتفعيل جاهزية الكاميرا والطابعات الحرارية وقارئات الباركود على بيئة التشغيل الحالية
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={async () => {
                          const summary = await checkPosHardwarePermissionsSummary();
                          setPosPermEntries(summary.entries);
                        }}
                        className="px-2.5 py-1.5 bg-slate-100 hover:bg-slate-200 dark:bg-slate-700 dark:hover:bg-slate-600 text-slate-700 dark:text-slate-200 rounded-xl text-xs font-bold transition flex items-center gap-1"
                      >
                        <RefreshCw size={13} />
                        تحديث الفحص
                      </button>
                      {onOpenPermissions && (
                        <button
                          type="button"
                          onClick={() => onOpenPermissions()}
                          className="px-3 py-1.5 bg-amber-500/15 hover:bg-amber-500/25 text-amber-700 dark:text-amber-300 border border-amber-500/30 rounded-xl text-xs font-black transition"
                        >
                          مركز الصلاحيات الشامل
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {posPermEntries.map((entry) => {
                      const isGranted = entry.status === "granted";
                      const isUnsupported = entry.status === "unsupported";
                      const isDenied = entry.status === "denied";
                      return (
                        <div
                          key={entry.id}
                          className="flex items-center justify-between gap-2 p-3 rounded-2xl bg-slate-50 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700"
                        >
                          <div className="min-w-0">
                            <div className="text-xs font-bold text-slate-800 dark:text-white truncate">
                              {entry.label}
                            </div>
                            <div
                              className={`text-[10px] font-bold mt-0.5 ${
                                isGranted
                                  ? "text-emerald-600 dark:text-emerald-400"
                                  : isDenied
                                    ? "text-rose-500"
                                    : isUnsupported
                                      ? "text-slate-400"
                                      : "text-amber-600 dark:text-amber-400"
                              }`}
                            >
                              {isGranted
                                ? "مفعلة وجاهزة ✓"
                                : isDenied
                                  ? "مرفوضة من النظام"
                                  : isUnsupported
                                    ? "غير مدعومة بهذا المتصفح"
                                    : "تتطلب موافقة / ربط"}
                            </div>
                          </div>
                          {!isGranted && !isUnsupported && (
                            <button
                              type="button"
                              disabled={requestingPosPerm === entry.id}
                              onClick={async () => {
                                setRequestingPosPerm(entry.id);
                                try {
                                  await requestPermission(entry.id);
                                  const summary = await checkPosHardwarePermissionsSummary();
                                  setPosPermEntries(summary.entries);
                                } finally {
                                  setRequestingPosPerm(null);
                                }
                              }}
                              className={`px-2.5 py-1.5 rounded-xl text-[11px] font-black transition shrink-0 disabled:opacity-50 ${
                                isDenied
                                  ? "bg-rose-500/15 hover:bg-rose-500/25 text-rose-600 dark:text-rose-400 border border-rose-500/30"
                                  : "bg-amber-500 hover:bg-amber-600 text-slate-950"
                              }`}
                            >
                              {requestingPosPerm === entry.id
                                ? "جاري..."
                                : isDenied
                                  ? "فتح الإعدادات"
                                  : "تفعيل"}
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Footer Actions */}
          <div className="md:hidden p-4 bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 shrink-0">
            <button
              onClick={() => onSave(formData)}
              disabled={isProcessing}
              className="w-full py-4 bg-amber-600 hover:bg-amber-700 text-white rounded-xl font-bold text-lg shadow-lg shadow-amber-600/20 transition flex items-center justify-center gap-2 active:scale-95 disabled:opacity-70 disabled:cursor-not-allowed"
            >
              {isProcessing ? (
                <Loader2 className="animate-spin" />
              ) : (
                <Save size={20} />
              )}
              {isProcessing ? "جاري الحفظ..." : "حفظ الإعدادات"}
            </button>
          </div>
        </div>
      </div>

      {/* Local PIN Verification Modal for Reset */}
      {verifyPinForReset && (
        <div className="absolute inset-0 z-[120] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 animate-fade-in">
          <form
            onSubmit={handlePinForResetSubmit}
            className="bg-white dark:bg-slate-900 rounded-3xl p-8 w-full max-w-sm text-center shadow-2xl border border-slate-200 dark:border-slate-700"
          >
            <div className="mb-6 flex justify-center">
              <div className="w-16 h-16 bg-red-100 dark:bg-red-900/20 rounded-full flex items-center justify-center">
                <AlertTriangle size={32} className="text-red-500" />
              </div>
            </div>
            <h3 className="text-xl font-bold text-slate-800 dark:text-white mb-2">
              تأكيد إعادة الضبط
            </h3>
            <p className="text-sm text-slate-500 dark:text-slate-400 mb-4">
              هذا إجراء خطير. يمكنك التحقق ببصمة الوجه أو الإصبع، أو إدخال كلمة مرور التطبيق (PIN) للمتابعة.
            </p>

            <BiometricPromptSection
              onSuccess={handleBiometricResetSuccess}
              appName={settings.appName || "أندرو"}
              compact={false}
              showDivider={true}
              dividerText="أو استخدام رمز PIN"
            />

            <input
              type="password"
              inputMode="numeric"
              autoFocus
              value={pinInput}
              onChange={(e) => setPinInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  e.preventDefault();
                  setVerifyPinForReset(false);
                  setPinInput("");
                  setPinError(false);
                } else if (e.key === "Enter") {
                  e.preventDefault();
                  handlePinForResetSubmit(e as any);
                }
              }}
              className={`w-full p-4 text-center text-2xl font-bold tracking-[0.5em] border-2 rounded-xl outline-none transition-all mb-6 ${
                pinError
                  ? "border-red-500 bg-red-50 dark:bg-red-900/20 animate-shake text-red-800"
                  : "border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-800 dark:text-white focus:border-amber-500"
              }`}
              placeholder="••••"
            />
            <div className="flex gap-3">
              <button
                type="button"
                onClick={() => {
                  setVerifyPinForReset(false);
                  setPinInput("");
                  setPinError(false);
                }}
                className="flex-1 py-3 bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 rounded-xl font-bold"
              >
                إلغاء
              </button>
              <button
                type="submit"
                className="flex-[2] py-3 bg-red-600 text-white rounded-xl font-bold hover:bg-red-700 shadow-lg"
              >
                تأكيد
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Cloud Browser Overlay */}
      {showCloudBrowser && (
        <div className="fixed inset-0 z-[120] bg-white dark:bg-slate-900 flex flex-col animate-fade-in">
          <div className="bg-slate-900 p-4 flex justify-between items-center text-white shrink-0 shadow-md z-20">
            <div className="flex items-center gap-3">
              <div className="bg-slate-800 p-2 rounded-xl text-amber-500">
                <Cloud size={24} />
              </div>
              <div>
                <h2 className="font-bold text-lg">سجل النسخ الاحتياطية</h2>
                <p className="text-xs text-slate-400">
                  استعادة البيانات من السحابة
                </p>
              </div>
            </div>
            <button
              onClick={() => setShowCloudBrowser(false)}
              className="hover:bg-white/10 p-2 rounded-full transition text-slate-300 hover:text-white"
            >
              <X size={24} />
            </button>
          </div>
          <div className="flex-1 overflow-y-auto p-4 custom-scrollbar">
            {isLoadingFiles ? (
              <div className="flex flex-col items-center justify-center h-64">
                <Loader2
                  size={40}
                  className="animate-spin text-amber-500 mb-4"
                />
                <p className="text-slate-500">
                  جاري تحميل القائمة من Google Drive...
                </p>
              </div>
            ) : cloudFiles.length === 0 ? (
              <div className="flex flex-col items-center justify-center h-full text-slate-400 dark:text-slate-600 pb-20">
                <div className="w-20 h-20 bg-slate-100 dark:bg-slate-800 rounded-full flex items-center justify-center mb-4 shadow-inner">
                  <CloudOff
                    size={40}
                    className="opacity-40"
                    strokeWidth={1.5}
                  />
                </div>
                <h3 className="font-bold text-lg text-slate-500 dark:text-slate-400">
                  لا توجد نسخ احتياطية
                </h3>
                <p className="text-xs opacity-70">
                  لم يتم العثور على ملفات نسخ احتياطي في السحابة.
                </p>
              </div>
            ) : (
              <div className="space-y-3 max-w-3xl mx-auto">
                {cloudFiles.map((file) => (
                  <div
                    key={file.id}
                    className="bg-slate-50 dark:bg-slate-800 p-4 rounded-xl border border-slate-200 dark:border-slate-700 flex justify-between items-center gap-3 group hover:border-amber-500 transition-colors"
                  >
                    <div className="min-w-0">
                      <div className="font-bold text-sm text-slate-800 dark:text-white flex items-center gap-2 truncate">
                        <HardDrive size={16} className="text-slate-400 shrink-0" />
                        <span className="truncate">{file.name}</span>
                      </div>
                      <div className="text-xs text-slate-500 mt-1 flex gap-3">
                        <span>
                          {new Date(
                            file.modifiedTime || file.createdTime
                          ).toLocaleString("ar-EG")}
                        </span>
                        {file.size && (
                          <span>
                            ({(parseInt(file.size) / 1024).toFixed(1)} KB)
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleRestoreFile(file)}
                        className="px-4 py-2 bg-amber-50 dark:bg-amber-900/20 text-amber-600 dark:text-amber-400 rounded-lg text-xs font-bold hover:bg-amber-100 transition"
                      >
                        استعادة
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteBackup(file.id, file.name)}
                        disabled={isDeletingFileId === file.id}
                        className="p-2 bg-red-50 dark:bg-red-950/40 text-red-500 hover:bg-red-100 dark:hover:bg-red-900/40 rounded-lg transition disabled:opacity-50"
                        title="حذف النسخة من السحابة"
                      >
                        {isDeletingFileId === file.id ? (
                          <Loader2 size={16} className="animate-spin" />
                        ) : (
                          <Trash2 size={16} />
                        )}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Audit Log Modal Overlay */}
      {showAuditLogs && (
        <div className="fixed inset-0 z-[120] bg-white dark:bg-slate-900 flex flex-col animate-fade-in">
          <div className="bg-slate-900 p-4 flex justify-between items-center text-white shrink-0 shadow-md z-20">
            <div className="flex items-center gap-3">
              <div className="bg-slate-800 p-2 rounded-xl text-red-500">
                <Activity size={24} />
              </div>
              <div>
                <h2 className="font-bold text-lg">سجل النشاطات</h2>
                <p className="text-xs text-slate-400">تتبع العمليات الحساسة</p>
              </div>
            </div>
            <button
              onClick={() => setShowAuditLogs(false)}
              className="hover:bg-white/10 p-2 rounded-full transition text-slate-300 hover:text-white"
            >
              <X size={24} />
            </button>
          </div>
          <div className="flex-1 overflow-y-auto p-4 custom-scrollbar">
            {auditLogs.length === 0 ? (
              <div className="flex flex-col items-center justify-center h-full text-slate-400 dark:text-slate-600 pb-20">
                <div className="w-20 h-20 bg-slate-100 dark:bg-slate-800 rounded-full flex items-center justify-center mb-4 shadow-inner">
                  <Activity
                    size={40}
                    className="opacity-40"
                    strokeWidth={1.5}
                  />
                </div>
                <h3 className="font-bold text-lg text-slate-500 dark:text-slate-400">
                  سجل فارغ
                </h3>
                <p className="text-xs opacity-70">
                  لم يتم تسجيل أي نشاطات حساسة بعد.
                </p>
              </div>
            ) : (
              <div className="space-y-2 max-w-3xl mx-auto">
                {auditLogs.map((log, i) => (
                  <div
                    key={i}
                    className="bg-slate-50 dark:bg-slate-800 p-3 rounded-lg border border-slate-200 dark:border-slate-700 flex justify-between items-start"
                  >
                    <div>
                      <div className="font-bold text-sm text-slate-800 dark:text-white flex items-center gap-2">
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] ${
                            log.action === "DELETE"
                              ? "bg-red-100 text-red-600"
                              : "bg-amber-100 text-amber-600"
                          }`}
                        >
                          {log.action}
                        </span>
                        {log.user}
                      </div>
                      <p className="text-xs text-slate-500 mt-1">
                        {log.details}
                      </p>
                    </div>
                    <span className="text-[10px] text-slate-400 font-mono">
                      {new Date(log.timestamp).toLocaleString("ar-EG")}
                    </span>
                  </div>
                ))}
              </div>
            )}
            <div className="text-center mt-8">
              <button
                onClick={() => {
                  storage.clearAuditLogs();
                  setAuditLogs([]);
                }}
                className="text-red-500 text-xs font-bold hover:underline"
              >
                مسح السجل
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Print Preview Modal Overlay */}
      <PrintPreviewModal
        isOpen={showPrintPreview}
        onClose={() => setShowPrintPreview(false)}
        title={printTitle}
        htmlContent={printContent}
        defaultFormat={printFormat}
        onConfirmPrint={() => {}}
      />
    </div>
  );
};

// Mock Plus Icon for Preview
const PlusIconMock = () => (
  <svg
    width="24"
    height="24"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <line x1="12" y1="5" x2="12" y2="19"></line>
    <line x1="5" y1="12" x2="19" y2="12"></line>
  </svg>
);

export default SettingsModal;
