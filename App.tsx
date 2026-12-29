import React, {
  useState,
  useEffect,
  useMemo,
  useRef,
  useCallback,
  Suspense,
  lazy,
} from "react";
import {
  Plus,
  Search,
  Cloud,
  AlertTriangle,
  CheckCircle2,
  Scissors,
  Bell,
  X,
  LogIn,
  Loader2,
  Save,
  Lock,
  CalendarDays,
  Home,
  MoreHorizontal,
  ChevronUp,
  RefreshCw,
  Sun,
  Moon,
  Sunrise,
  Clock,
  AlertCircle,
  NotebookPen,
  Smartphone,
  QrCode,
  HardDrive,
  Link as LinkIcon,
  Share,
  Check,
  TrendingUp,
  Database,
  WifiOff,
  Keyboard,
  ClipboardPaste,
  Filter,
  CloudOff,
  Flame,
  ExternalLink,
  Box,
  Wallet,
  Grid,
  ShoppingCart,
  FileText,
  Pin,
  ShieldCheck,
  ScrollText,
  Bluetooth,
  Printer,
  Info,
} from "lucide-react";
import { Capacitor } from "@capacitor/core";
import { StatusBar, Style } from "@capacitor/status-bar";
import { LocalNotifications } from "@capacitor/local-notifications";
import { Clipboard } from "@capacitor/clipboard";
import { App as CapacitorApp } from "@capacitor/app";
import { Browser } from "@capacitor/browser";

// Store & Types
import { useAppStore } from "./store/useAppStore";
import {
  Order,
  OrderItem,
  OrderStatus,
  AppSettings,
  Note,
  Employee,
  InventoryItem,
  Expense,
  SalesRecord,
  Customer,
  InventoryInstance,
  InventoryMovement,
  AppNotification,
  OrderType,
  HeldOrder,
  GalleryItem,
  Measurements,
} from "./types";
import { db } from "./db/db";

// Components (always-needed / lightweight kept static; heavy modals lazy-loaded)
import { DesktopMoreMenu, MobileMoreMenu } from "./components/MoreMenu";
import OrderCard from "./components/OrderCard";
import ConfirmModal from "./components/ConfirmModal";
import LockScreen from "./components/LockScreen";
import NotificationCenterModal from "./components/NotificationCenterModal";
import PrivacyModal from "./components/PrivacyModal";
import TermsModal from "./components/TermsModal";
import AboutModal from "./components/AboutModal";
import { ExitAppToast } from "./components/ExitAppToast";
import { Logo } from "./components/Logo";
import { SecurityPinModal } from "./components/SecurityPinModal";
import AppUpdateProgressModal from "./components/AppUpdateProgressModal";
import {
  getSequentialInstallPermissionQueue,
  SEQUENTIAL_PERMISSIONS_COMPLETED_KEY,
} from "./services/permissionService";

// Services & Hooks
import * as storage from "./services/storageService";
import * as googleDrive from "./services/googleDriveService";
import * as liveBackup from "./services/liveBackupService";
import * as backgroundSync from "./services/backgroundSyncService";
import {
  computeSyncContentHash,
  stripHeavyImagesForDataSaver,
} from "./services/cloudMergeService";
import {
  checkGithubForAppUpdate,
  clearAutoNativeUpgradeAttemptedKey,
  clearPendingNativeAutoUpgradeKey,
  downloadAndInstallGithubUpdate,
  downloadCloudReleaseAsset,
  emitAutoUpdateState,
  emitOtaAvailabilityChange,
  fetchMultiPlatformVersions,
  getAutoNativeUpgradeAttemptedKey,
  getEffectiveAppVersion,
  getLastAutoUpdateCheckAtMs,
  getNativeSystemAppInfo,
  getPendingNativeAutoUpgradeKey,
  getRuntimePlatform,
  reloadAppIntoNewVersion,
  setAutoNativeUpgradeAttemptedKey,
  setLastAutoUpdateCheckAtMs,
  setPendingNativeAutoUpgradeKey,
  subscribeOtaAvailabilityChange,
  subscribeToAppVersionChange,
} from "./services/otaUpdateService";
import {
  encryptData,
  decryptData,
  normalizeSecurityDigits,
} from "./services/cryptoService";
import { migrateLocalImagesToBase64 } from "./services/imageService";
import { initBackButton, useBackButton } from "./hooks/useBackButton";
import { useHorizontalSwipe } from "./hooks/useHorizontalSwipe";
import { useBarcodeScanner } from "./hooks/useBarcodeScanner";
import { usePWAInstall } from "./hooks/usePWAInstall";
import { normalizeScannedBarcode } from "./services/barcodeHardwareService";
import {
  applyAppearanceBrandStyles,
  applyThemeAndDensity,
  subscribeSystemThemeChanges,
} from "./services/appearanceService";
import { applyGlobalDigitStyle } from "./services/digitShapingService";
import { playClick, playSuccess, playError } from "./services/audioService";
import {
  hapticImpactLight,
  hapticNotificationSuccess,
  hapticNotificationError,
  hapticSelectionChanged,
} from "./services/hapticsService";
import {
  initNotificationScheduler,
  syncAllScheduledNotifications,
  updateSchedulerFrequency,
  consumeAndApplyPendingAndroidActions,
  getDynamicNotificationActions,
  recordSnoozeUntil,
  formatLocalYMD,
  clearAlertCooldownsForTarget,
  INTERNAL_ALERT_EVENT,
  checkAndTriggerWebNotifications,
} from "./services/notificationSchedulerService";
import { syncBrandLogoAcrossPlatforms } from "./services/dynamicIconService";
import {
  autoConnectBluetoothPrinter,
  autoConnectWebUsbPrinter,
  hydrateSavedBluetoothPrinterFromNative,
  isBluetoothConnected,
} from "./services/directPrinterService";
import {
  isElectron,
  getIpcRenderer,
  getNativeBackgroundNotificationsPlugin,
  getNativeIosBridgePlugin,
  reportSyncProgressOS,
} from "./services/platformService";
import { openWhatsAppChat } from "./services/whatsappService";
import { formatArabicError } from "./services/errorHelper";
import {
  parseSharedContentToOrderDraft,
  consumePendingAndroidShortcut,
  consumePendingAndroidQuickEntries,
  consumePendingAndroidShareTarget,
  updateAndroidWidgetStats,
  syncAndroidDynamicShortcuts,
} from "./services/androidShortcutsService";

const OrderForm = lazy(() => import("./components/OrderForm"));
const SettingsModal = lazy(() => import("./components/SettingsModal"));
const WelcomeModal = lazy(() => import("./components/WelcomeModal"));
const NotesModal = lazy(() => import("./components/NotesModal"));
const EmployeesModal = lazy(() => import("./components/EmployeesModal"));
const InventoryModal = lazy(() => import("./components/InventoryModal"));
const ExpensesModal = lazy(() => import("./components/ExpensesModal"));
const CalendarModal = lazy(() => import("./components/CalendarModal"));
const FabricCalculatorModal = lazy(() => import("./components/FabricCalculatorModal"));
const QRScannerModal = lazy(() => import("./components/QRScannerModal"));
const StatsDashboard = lazy(() => import("./components/StatsDashboard"));
const CustomersModal = lazy(() => import("./components/CustomersModal"));
const BulkMessageModal = lazy(() => import("./components/BulkMessageModal"));
const CustomBarcodeModal = lazy(() => import("./components/CustomBarcodeModal"));
const QuickMiniEntryModal = lazy(() => import("./components/QuickMiniEntryModal"));
const GalleryModal = lazy(() => import("./components/GalleryModal"));
const QuickReturnModal = lazy(() => import("./components/QuickReturnModal"));
const AndroidAuthModal = lazy(() =>
  import("./components/AndroidAuthModal").then((m) => ({ default: m.AndroidAuthModal }))
);
const PermissionsModal = lazy(() =>
  import("./components/PermissionsModal").then((m) => ({ default: m.PermissionsModal }))
);
const SequentialPermissionsModal = lazy(() =>
  import("./components/SequentialPermissionsModal").then((m) => ({
    default: m.SequentialPermissionsModal,
  }))
);
const CloudSyncHubModal = lazy(() =>
  import("./components/CloudSyncHubModal").then((m) => ({ default: m.CloudSyncHubModal }))
);

const ModalLoadingFallback: React.FC = () => {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setVisible(true), 150);
    return () => clearTimeout(t);
  }, []);
  if (!visible) return null;
  return (
    <div className="fixed inset-0 z-[9990] flex items-center justify-center bg-slate-950/35 pointer-events-none">
      <div className="flex items-center gap-2.5 rounded-2xl bg-slate-900/95 border border-slate-700/80 px-5 py-3 shadow-2xl text-slate-100 text-sm font-bold">
        <Loader2 className="w-4 h-4 animate-spin text-amber-400" />
        <span>جاري الفتح...</span>
      </div>
    </div>
  );
};

const normalizeSearchDigits = (value: string): string =>
  (value || "")
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .toLowerCase();

const safeTimestampMs = (value?: string): number => {
  if (!value) return 0;
  const ms = new Date(value).getTime();
  return Number.isFinite(ms) ? ms : 0;
};

const parseDateStartOfDayMs = (dateStr?: string): number | null => {
  if (!dateStr) return null;
  const trimmed = dateStr.trim();
  const ymdMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (ymdMatch) {
    const dt = new Date(Number(ymdMatch[1]), Number(ymdMatch[2]) - 1, Number(ymdMatch[3]));
    return Number.isFinite(dt.getTime()) ? dt.getTime() : null;
  }
  const dt = new Date(trimmed);
  if (!Number.isFinite(dt.getTime())) return null;
  dt.setHours(0, 0, 0, 0);
  return dt.getTime();
};

// Greeting Component
const Greeting: React.FC = () => {
  const [currentTime, setCurrentTime] = useState(() => new Date());
  useEffect(() => {
    const syncClock = () => setCurrentTime(new Date());
    const timer = setInterval(syncClock, 15000);
    const onVis = () => {
      if (document.visibilityState === "visible") syncClock();
    };
    document.addEventListener("visibilitychange", onVis);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, []);
  const h = currentTime.getHours();
  let text = "أهلاً بك",
    Icon = Sun,
    color = "text-amber-500";
  if (h >= 5 && h < 12) {
    text = "صباح الخير";
    Icon = Sunrise;
    color = "text-orange-500";
  } else if (h >= 17 || h < 5) {
    text = "مساء الخير";
    Icon = Moon;
    color = "text-indigo-400";
  }
  return (
    <div className="bg-white dark:bg-slate-800 py-2 px-3 md:py-3 md:px-6 rounded-2xl shadow-sm border border-slate-100 dark:border-slate-700 mb-6 flex items-center justify-between">
      <div className="flex items-center gap-2 md:gap-4">
        <div
          className={`w-10 h-10 min-w-[40px] min-h-[40px] flex items-center justify-center rounded-full bg-slate-50 dark:bg-slate-700/50 ${color} md:w-[52px] md:h-[52px] md:min-w-[52px] md:min-h-[52px]`}
        >
          <Icon size={20} className="md:size-[28px]" />
        </div>
        <div>
          <h2 className="font-bold text-sm md:text-lg text-slate-800 dark:text-slate-100">
            {text}
          </h2>
          <p className="text-[10px] md:text-sm text-slate-500 dark:text-slate-400">
            نتمنى لك يوماً مثمراً
          </p>
        </div>
      </div>
      <div className="text-left flex flex-col items-end">
        <div
          className="text-lg md:text-2xl font-bold text-slate-800 dark:text-slate-100 font-mono tracking-wider"
          dir="ltr"
        >
          {currentTime.toLocaleTimeString("ar-EG", {
            hour: "2-digit",
            minute: "2-digit",
          })}
        </div>
        <div className="text-[10px] md:text-xs font-bold text-slate-400">
          {currentTime.toLocaleDateString("ar-EG", {
            weekday: "long",
            day: "numeric",
            month: "long",
          })}
        </div>
      </div>
    </div>
  );
};

const NOTE_COLORS: Record<string, string> = {
  white: "bg-white border-slate-200",
  amber: "bg-amber-50 border-amber-200",
  orange: "bg-orange-50 border-orange-200",
  blue: "bg-blue-50 border-blue-200",
  green: "bg-green-50 border-green-200",
  purple: "bg-purple-50 border-purple-200",
  red: "bg-red-50 border-red-200",
  slate: "bg-slate-100 border-slate-300",
};

const SwipeableNotification = ({ note, onClick, onDismiss }: any) => {
  const [startX, setStartX] = useState(0);
  const [offsetX, setOffsetX] = useState(0);
  const [isDragging, setIsDragging] = useState(false);

  const handleTouchStart = (e: React.TouchEvent) => {
    setStartX(e.touches[0].clientX);
    setIsDragging(true);
  };
  const handleTouchMove = (e: React.TouchEvent) => {
    if (!isDragging) return;
    setOffsetX(e.touches[0].clientX - startX);
  };
  const handleTouchEnd = () => {
    setIsDragging(false);
    if (Math.abs(offsetX) > 100) onDismiss();
    else setOffsetX(0);
  };

  const isUrgent = note.subType === "urgent" || note.subType === "late" || note.subType === "low_stock";
  const TypeIcon =
    note.type === "inventory"
      ? Box
      : note.type === "note"
        ? NotebookPen
        : note.type === "order"
          ? Scissors
          : Bell;

  return (
    <div
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
      onClick={onClick}
      style={{
        transform: `translateX(${offsetX}px)`,
        opacity: 1 - Math.abs(offsetX) / 200,
        transition: isDragging ? "none" : "all 0.3s ease",
      }}
      className={`pointer-events-auto w-full bg-white dark:bg-slate-800 rounded-2xl shadow-xl border p-3 flex gap-3 items-start relative group cursor-pointer hover:scale-[1.01] touch-pan-y ${
        isUrgent
          ? "border-red-300 dark:border-red-800/60 shadow-red-500/10"
          : "border-amber-300 dark:border-amber-800/60 shadow-amber-500/10"
      } ${
        note.isAutoDismissing ? "animate-slide-out-right" : "animate-fade-in"
      }`}
    >
      <div
        className={`w-11 h-11 rounded-xl shrink-0 overflow-hidden border flex items-center justify-center ${
          isUrgent
            ? "bg-red-50 dark:bg-red-900/20 border-red-200 dark:border-red-800/40 text-red-600 dark:text-red-400"
            : "bg-amber-50 dark:bg-amber-900/20 border-amber-200 dark:border-amber-800/40 text-amber-600 dark:text-amber-400"
        }`}
      >
        {note.image ? (
          <img
            src={note.image}
            className="w-full h-full object-cover"
            alt="notify"
          />
        ) : (
          <TypeIcon size={20} />
        )}
      </div>
      <div className="flex-1 min-w-0">
        <h4 className="font-bold text-sm text-slate-800 dark:text-white truncate flex items-center gap-1">
          {note.title}
        </h4>
        <p className="text-xs text-slate-500 dark:text-slate-400 line-clamp-2 leading-relaxed mt-0.5">
          {note.message}
        </p>
      </div>
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onDismiss();
        }}
        className="text-slate-400 hover:text-red-500 p-1.5 rounded-full hover:bg-slate-100 dark:hover:bg-slate-700 transition"
      >
        <X size={16} />
      </button>
    </div>
  );
};

const App: React.FC = () => {
  // Global State from Zustand
  const {
    orders,
    notes,
    employees,
    inventory,
    expenses,
    sales,
    customers,
    settings,
    notifications,
    heldOrders,
    galleryItems,
    isLoading,
    loadAllData,
    isLocked,
    setLocked,
    showDialog,
    addNotification,
    markNotificationAsRead,
    updateSettings,
    deleteNotification,
    setPrivacyOpen,
    setTermsOpen,
    setAboutOpen,
    privacyOpen,
    termsOpen,
    aboutOpen,
  } = useAppStore();
  const isDialogOpen = useAppStore((s) => Boolean(s.dialog?.isOpen));

  useEffect(() => {
    const path = window.location.pathname.toLowerCase();
    if (path === "/privacy" || path === "/privacy-policy" || path === "/privacy.html") {
      setPrivacyOpen(true);
    } else if (path === "/terms" || path === "/terms-of-service" || path === "/terms.html") {
      setTermsOpen(true);
    } else if (path === "/about" || path === "/about.html") {
      setAboutOpen(true);
    }
  }, [setPrivacyOpen, setTermsOpen, setAboutOpen]);

  const [isFormOpen, setIsFormOpen] = useState(false);
  const [isNotesOpen, setIsNotesOpen] = useState(false);
  const [isEmployeesOpen, setIsEmployeesOpen] = useState(false);
  const [isCustomBarcodeOpen, setIsCustomBarcodeOpen] = useState(false);
  const [isInventoryOpen, setIsInventoryOpen] = useState(false);
  const [inventoryInitialView, setInventoryInitialView] = useState<
    "list" | "pos" | "sales" | "stocktaking"
  >("list");
  const [inventoryInitialShowReturn, setInventoryInitialShowReturn] =
    useState(false);
  const [isInventoryPosOnly, setIsInventoryPosOnly] = useState(false);
  const [isQuickReturnOpen, setIsQuickReturnOpen] = useState(false);
  const [isExpensesOpen, setIsExpensesOpen] = useState(false);
  const [isCalendarOpen, setIsCalendarOpen] = useState(false);
  const [isCalculatorOpen, setIsCalculatorOpen] = useState(false);
  const [isStatsOpen, setIsStatsOpen] = useState(false);
  const [isCustomersOpen, setIsCustomersOpen] = useState(false);
  const [isBulkMsgOpen, setIsBulkMsgOpen] = useState(false);
  const [isGalleryOpen, setIsGalleryOpen] = useState(false);
  const [galleryPreselectedCustomer, setGalleryPreselectedCustomer] = useState<{
    name: string;
    phone: string;
  } | null>(null);
  const [isAndroidAuthOpen, setIsAndroidAuthOpen] = useState(false);
  const [isPermissionsOpen, setIsPermissionsOpen] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [settingsInitialTab, setSettingsInitialTab] = useState<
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
    | "pos"
  >("app");
  const [settingsAutoExpandManual, setSettingsAutoExpandManual] =
    useState(false);
  const [isNotificationCenterOpen, setIsNotificationCenterOpen] =
    useState(false);
  const [customerToView, setCustomerToView] = useState("");

  const [editingOrder, setEditingOrder] = useState<Order | null>(null);
  const [orderPrefillDraft, setOrderPrefillDraft] = useState<{
    customerName?: string;
    phone?: string;
    notes?: string;
    images?: string[];
    isUrgent?: boolean;
    deliveryDate?: string;
    appointmentTime?: string;
    orderType?: OrderType;
    piecesCount?: number;
    measurements?: Partial<Measurements>;
    attachedItems?: OrderItem[];
  } | null>(null);
  const [quickMiniEntry, setQuickMiniEntry] = useState<{
    isOpen: boolean;
    mode: "expense" | "note";
  }>({ isOpen: false, mode: "expense" });
  const [bluetoothPickerState, setBluetoothPickerState] = useState<{
    isOpen: boolean;
    source: "electron" | "android";
    devices: Array<{ id: string; name: string; isLikelyPrinter?: boolean }>;
    onSelectAndroid?: (dev: { name: string; address: string } | null) => void;
  }>({ isOpen: false, source: "electron", devices: [] });
  const [searchTerm, setSearchTerm] = useState("");
  const [filter, setFilter] = useState<OrderStatus | "ALL" | "ATTENTION">(
    "ALL"
  );
  const filterButtonRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  useEffect(() => {
    filterButtonRefs.current[filter]?.scrollIntoView({
      behavior: "smooth",
      inline: "center",
      block: "nearest",
    });
  }, [filter]);
  const [highlightOrderId, setHighlightOrderId] = useState<string | null>(null);
  const [highlightNoteId, setHighlightNoteId] = useState<string | null>(null);
  const [highlightInventoryId, setHighlightInventoryId] = useState<
    string | null
  >(null);

  const [ephemeralNotifications, setEphemeralNotifications] = useState<
    (AppNotification & { isAutoDismissing?: boolean })[]
  >([]);
  const [liveFileConnected, setLiveFileConnected] = useState(false);
  const [liveFileName, setLiveFileName] = useState<string | null>(null);
  const [isDriveConfigured, setIsDriveConfigured] = useState(false);
  const [isDriveConnected, setIsDriveConnected] = useState(false);
  const [driveSaveStatus, setDriveSaveStatus] = useState<
    | "idle"
    | "syncing"
    | "saved"
    | "error"
    | "offline"
    | "not-connected"
    | "pending"
  >("idle");
  const [isWaitingForMobileAuth, setIsWaitingForMobileAuth] = useState(false);
  const [saveStatus, setSaveStatus] = useState<
    "idle" | "saving" | "saved" | "error" | "permission"
  >("idle");
  const [showWelcome, setShowWelcome] = useState(
    localStorage.getItem("hasVisitedBefore") !== "true"
  );
  const [showMobileMenu, setShowMobileMenu] = useState(false);
  const [showDesktopMenu, setShowDesktopMenu] = useState(false);
  const [isCloudHubOpen, setIsCloudHubOpen] = useState(false);
  const [cloudFiles, setCloudFiles] = useState<any[]>([]);
  const [lastCloudSyncAt, setLastCloudSyncAt] = useState<string | null>(() => {
    try {
      return localStorage.getItem("last_auto_sync");
    } catch {
      return null;
    }
  });

  const [sequentialPermsState, setSequentialPermsState] = useState<{
    isOpen: boolean;
    autoStart: boolean;
  }>({ isOpen: false, autoStart: false });
  const sequentialPermsOpenRef = useRef(false);
  useEffect(() => {
    sequentialPermsOpenRef.current = sequentialPermsState.isOpen;
  }, [sequentialPermsState.isOpen]);

  const handleCloseWelcome = () => {
    localStorage.setItem("hasVisitedBefore", "true");
    setShowWelcome(false);
    // Start sequential one-by-one permission flow immediately using this user click gesture
    sequentialPermsOpenRef.current = true;
    setSequentialPermsState({ isOpen: true, autoStart: true });
  };

  // Detect Mobile including landscape mode (small height)
  const [isMobile, setIsMobile] = useState(
    window.innerWidth < 768 || window.innerHeight < 600
  );

  const searchInputRef = useRef<HTMLInputElement>(null);
  const importInputRef = useRef<HTMLInputElement>(null);
  const [showScanner, setShowScanner] = useState(false);
  const [isOnline, setIsOnline] = useState(navigator.onLine);
  const pwaInstall = usePWAInstall();
  const [installBannerDismissed, setInstallBannerDismissed] = useState<boolean>(() => {
    try {
      return localStorage.getItem("install_banner_dismissed") === "true";
    } catch {
      return false;
    }
  });
  const [appSettings, setAppSettings] = useState<AppSettings>(settings);
  const [liveAppVersion, setLiveAppVersion] = useState<string>(() => getEffectiveAppVersion());

  useEffect(() => {
    const unsub = subscribeToAppVersionChange((ver) => setLiveAppVersion(ver));
    const refreshLive = () => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
      void fetchMultiPlatformVersions().then((snap) => {
        if (snap?.version) setLiveAppVersion(getEffectiveAppVersion());
      });
    };
    refreshLive();
    window.addEventListener("focus", refreshLive);
    document.addEventListener("visibilitychange", refreshLive);
    return () => {
      unsub();
      window.removeEventListener("focus", refreshLive);
      document.removeEventListener("visibilitychange", refreshLive);
    };
  }, []);
  const [pinVerifyModal, setPinVerifyModal] = useState<{
    isOpen: boolean;
    onSuccess: () => void;
    title?: string;
    subtitle?: string;
  }>({ isOpen: false, onSuccess: () => {} });
  const touchStartY = useRef(0);
  const touchGestureRef = useRef<{
    startX: number;
    startY: number;
    axis: "none" | "horizontal" | "vertical" | "blocked_pull";
    startedAtTop: boolean;
    blocked: boolean;
  }>({
    startX: 0,
    startY: 0,
    axis: "none",
    startedAtTop: false,
    blocked: false,
  });
  const mainPullContainerRef = useRef<HTMLDivElement | null>(null);
  const [pullProgress, setPullProgress] = useState(0);
  const [showImportAlert, setShowImportAlert] = useState(false);
  const [isEditingNote, setIsEditingNote] = useState(false);
  const [deleteOrderConfirm, setDeleteOrderConfirm] = useState<{
    isOpen: boolean;
    id: string | null;
  }>({ isOpen: false, id: null });

  const lastInteractionRef = useRef<number>(
    Number(localStorage.getItem("andrew_last_interaction")) || Date.now()
  );
  const [showSyncStatus, setShowSyncStatus] = useState(false);
  const [syncProgressState, setSyncProgressState] = useState<{
    progress: number;
    message: string;
  }>({ progress: 0, message: "" });
  const syncStatusTimeoutRef = useRef<any>(null);
  const driveStatusTimerRef = useRef<any>(null);
  const syncTimeoutRef = useRef<any>(null);
  const syncingRef = useRef(false);
  const queuedSyncRef = useRef(false);
  const queuedSyncSilentRef = useRef(true);
  const startupSyncEvaluatedRef = useRef(false);
  const inFlightSyncPromiseRef = useRef<Promise<boolean> | null>(null);
  const queuedSyncWaitersRef = useRef<Array<(ok: boolean) => void>>([]);

  const setTransientDriveStatus = useCallback(
    (
      status:
        | "idle"
        | "syncing"
        | "saved"
        | "error"
        | "offline"
        | "not-connected"
        | "pending",
      autoHideMs?: number
    ) => {
      if (driveStatusTimerRef.current) {
        clearTimeout(driveStatusTimerRef.current);
        driveStatusTimerRef.current = null;
      }
      setDriveSaveStatus(status);
      if (autoHideMs && autoHideMs > 0 && status !== "idle") {
        driveStatusTimerRef.current = setTimeout(() => {
          setDriveSaveStatus((curr) => (curr === status ? "idle" : curr));
          driveStatusTimerRef.current = null;
        }, autoHideMs);
      }
    },
    []
  );
  const handleShortcutActionRef = useRef<(action: string | null, extraCode?: string) => void>(() => {});
  const handleSmartBarcodeLookupRef = useRef<(rawCode: string) => void>(() => {});
  const lastShortcutExecRef = useRef<{ key: string; ts: number }>({ key: "", ts: 0 });

  useEffect(() => {
    initBackButton();
    googleDrive.setupAppUrlListener();

    // Safe initialization of Notification Scheduler inside React mounting lifecycle
    initNotificationScheduler()
      .then(() => {
        syncAllScheduledNotifications();
      })
      .catch((e) => console.error(e));

    // Apply any cloud snapshot synced natively/via SW while app was completely closed
    backgroundSync.consumeSyncedCloudPayloadInIDB().then(async (synced) => {
      if (!synced?.json) return;
      try {
        const parsed = JSON.parse(synced.json);
        await useAppStore.getState().loadAllData(true);
        const cur = useAppStore.getState();
        const merged = storage.mergeDatasets(
          cur.orders,
          cur.notes,
          cur.employees,
          parsed,
          cur.inventory,
          cur.expenses,
          cur.sales,
          cur.customers,
          cur.notifications,
          cur.heldOrders,
          cur.settings,
          cur.galleryItems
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
          setAppSettings(merged.settings);
          storage.saveSettings(merged.settings);
          await db.settings.put(merged.settings, 1).catch(() => {});
        }
      } catch (e) {
        console.warn("Could not reconcile background synced snapshot:", e);
      }
    }).catch(() => {});

    googleDrive.startConnectionKeepAlive();
    const unsubscribeDriveConn = googleDrive.subscribeConnectionState((connected) => {
      setIsDriveConnected(connected);
    });

    void getNativeSystemAppInfo(true);

    // Run GitHub update check independently from Google Drive so it works in every environment
    const hasPendingNativeUpgrade = Boolean(getPendingNativeAutoUpgradeKey());
    const otaStartupTimer = setTimeout(() => {
      void runAutomaticDriveOtaCheckRef.current?.(hasPendingNativeUpgrade);
    }, hasPendingNativeUpgrade ? 1200 : 4500);

    // Optimistically reflect locally persisted cloud session on mount.
    // The configured network restoreSession() runs inside loadAllData() right after googleDrive.setConfig().
    googleDrive
      .hasPersistentSession()
      .then((persisted) => {
        if (persisted) {
          setIsDriveConnected(true);
        }
      })
      .catch(() => {});

    return () => {
      clearTimeout(otaStartupTimer);
      unsubscribeDriveConn();
    };
  }, []);

  const [hasAvailableDriveUpdate, setHasAvailableDriveUpdate] = useState(false);
  const otaPromptedBuildRef = useRef<string | null>(null);
  const otaLastCheckAtRef = useRef<number>(getLastAutoUpdateCheckAtMs());
  const otaCheckInFlightRef = useRef<boolean>(false);
  const nativeUpgradeInFlightRef = useRef<boolean>(false);

  useEffect(() => {
    return subscribeOtaAvailabilityChange((hasUpdate) => {
      setHasAvailableDriveUpdate(hasUpdate);
    });
  }, []);

  const runAutomaticDriveOtaCheck = useCallback(async (force = false) => {
    if (otaCheckInFlightRef.current) return;
    try {
      const freshSettings = useAppStore.getState().settings;
      const pendingNativeKey = getPendingNativeAutoUpgradeKey();
      const bypassForPendingNative = Boolean(pendingNativeKey);
      if (!force && !bypassForPendingNative && freshSettings?.autoCheckUpdates === false) return;
      if (typeof navigator !== "undefined" && navigator.onLine === false) return;
      const now = Date.now();
      const persistedLast = Math.max(otaLastCheckAtRef.current, getLastAutoUpdateCheckAtMs());
      const COOLDOWN_MS = 20 * 60 * 1000;
      if (
        !force &&
        !bypassForPendingNative &&
        persistedLast > 0 &&
        now - persistedLast < COOLDOWN_MS
      ) {
        return;
      }

      otaCheckInFlightRef.current = true;
      emitAutoUpdateState({ checking: true, lastError: null });

      // Check GitHub Releases / Cloud Builds for newer updates automatically
      const ghCheck = await checkGithubForAppUpdate({
        token: freshSettings?.githubWorkflowToken || "",
        repoSlug: freshSettings?.githubRepoSlug || "",
      }).catch((err: any) => {
        emitAutoUpdateState({
          checking: false,
          lastError: err?.message || "تعذر فحص تحديثات GitHub تلقائياً.",
        });
        return null;
      });
      if (!ghCheck) return;

      const checkedAtIso = new Date().toISOString();
      const checkedAtMs = Date.now();
      otaLastCheckAtRef.current = checkedAtMs;
      setLastAutoUpdateCheckAtMs(checkedAtMs);
      emitAutoUpdateState({
        checking: false,
        lastCheckAt: checkedAtIso,
        lastResult: ghCheck,
        lastError: null,
      });
      void updateSettings({ lastUpdateCheckAt: checkedAtIso });

      if (!ghCheck.hasUpdate) {
        setHasAvailableDriveUpdate(false);
        emitOtaAvailabilityChange(false);
      }

      if (ghCheck.hasUpdate && (ghCheck.otaReleaseAsset || ghCheck.otaArtifact) && ghCheck.remoteMeta) {
        setHasAvailableDriveUpdate(true);
        emitOtaAvailabilityChange(true);
        const allowSilentInstall = Boolean(freshSettings?.autoInstallCloudUpdates);
        if (!force && !allowSilentInstall && otaPromptedBuildRef.current === ghCheck.remoteMeta.buildId) {
          return;
        }
        otaPromptedBuildRef.current = ghCheck.remoteMeta.buildId;

        if (allowSilentInstall) {
          emitAutoUpdateState({
            installing: true,
            progressPct: 8,
            progressText: `جاري تنزيل الإصدار v${ghCheck.remoteMeta.appVersion} بصمت في الخلفية...`,
            lastError: null,
          });
          try {
            const res = await downloadAndInstallGithubUpdate({
              token: freshSettings?.githubWorkflowToken || "",
              repoSlug: ghCheck.repoSlug,
              releaseAsset: ghCheck.otaReleaseAsset,
              artifact: ghCheck.otaArtifact,
              remoteMeta: ghCheck.remoteMeta,
              onProgress: (pct, msg) => {
                emitAutoUpdateState({
                  installing: true,
                  progressPct: pct,
                  progressText: msg,
                });
              },
            });
            if (res.installed) {
              const runtimePlatAfterOta = getRuntimePlatform();
              const shouldChainNativeUpgrade = Boolean(
                ghCheck.hasNativeSystemUpgrade &&
                  ghCheck.nativeInstallerAsset &&
                  (runtimePlatAfterOta === "android" || runtimePlatAfterOta === "electron")
              );
              if (shouldChainNativeUpgrade && ghCheck.nativeInstallerAsset) {
                const nextUpgradeVer =
                  ghCheck.nativeUpgradeVersion || ghCheck.latestVersion || "";
                setPendingNativeAutoUpgradeKey(
                  `${ghCheck.nativeInstallerAsset.id}:${nextUpgradeVer}`
                );
              }
              setHasAvailableDriveUpdate(false);
              emitAutoUpdateState({
                installing: false,
                progressPct: 100,
                progressText: `تم تجهيز الإصدار v${res.record.appVersion} — جاري التفعيل تلقائياً...`,
                preparedVersion: res.record.appVersion,
                preparedBuildId: res.record.buildId,
                lastError: null,
              });
              await updateSettings({
                installedOtaBuildId: res.record.buildId,
                installedOtaVersion: res.record.appVersion,
                lastUpdateCheckAt: new Date().toISOString(),
              });
              await new Promise((resolve) => setTimeout(resolve, 900));
              await reloadAppIntoNewVersion();
            }
          } catch (installErr: any) {
            emitAutoUpdateState({
              installing: false,
              progressPct: 0,
              progressText: "",
              lastError: installErr?.message || "تعذر التثبيت التلقائي الصامت للتحديث.",
            });
          }
          return;
        }

        showDialog({
          title: "يتوفر تحديث جديد للتطبيق من GitHub",
          message: `تم العثور على إصدار أحدث من التطبيق (v${ghCheck.remoteMeta.appVersion}): ${ghCheck.remoteMeta.releaseNotes || "تحديث سحابي مباشر"}. هل تريد التنزيل والتحديث الآن؟`,
          variant: "info",
          confirmText: "تحديث الآن من GitHub",
          cancelText: "لاحقاً",
          onConfirm: async () => {
            try {
              const applied = await downloadAndInstallGithubUpdate({
                token: freshSettings?.githubWorkflowToken || "",
                repoSlug: ghCheck.repoSlug,
                releaseAsset: ghCheck.otaReleaseAsset,
                artifact: ghCheck.otaArtifact,
                remoteMeta: ghCheck.remoteMeta,
              });
              if (applied.installed) {
                const runtimePlatAfterOta = getRuntimePlatform();
                const shouldChainNativeUpgrade = Boolean(
                  ghCheck.hasNativeSystemUpgrade &&
                    ghCheck.nativeInstallerAsset &&
                    (runtimePlatAfterOta === "android" || runtimePlatAfterOta === "electron")
                );
                if (shouldChainNativeUpgrade && ghCheck.nativeInstallerAsset) {
                  const nextUpgradeVer =
                    ghCheck.nativeUpgradeVersion || ghCheck.latestVersion || "";
                  clearAutoNativeUpgradeAttemptedKey();
                  setPendingNativeAutoUpgradeKey(
                    `${ghCheck.nativeInstallerAsset.id}:${nextUpgradeVer}`
                  );
                }
                setHasAvailableDriveUpdate(false);
                await updateSettings({
                  installedOtaBuildId: applied.record.buildId,
                  installedOtaVersion: applied.record.appVersion,
                  lastUpdateCheckAt: new Date().toISOString(),
                });
                await reloadAppIntoNewVersion();
              }
            } catch (err: any) {
              showDialog({
                title: "تعذر تثبيت التحديث من GitHub",
                message: err?.message || "حدث خطأ أثناء تنزيل أو تثبيت ملفات التحديث.",
                variant: "danger",
                showCancel: false,
                onConfirm: () => {},
              });
            }
          },
        });
        return;
      }

      const runtimePlat = getRuntimePlatform();
      if (
        ghCheck?.hasNativeSystemUpgrade &&
        ghCheck.nativeInstallerAsset &&
        (runtimePlat === "android" || runtimePlat === "electron")
      ) {
        const upgradeVer = ghCheck.nativeUpgradeVersion || ghCheck.latestVersion || "";
        const sysVer = ghCheck.nativeSystemVersion || "";
        const upgradeKey = `${ghCheck.nativeInstallerAsset.id}:${upgradeVer}`;
        const isAndroid = runtimePlat === "android";
        const wasPendingAfterOta = Boolean(getPendingNativeAutoUpgradeKey());
        const allowSilentNativeUpgrade =
          Boolean(freshSettings?.autoInstallCloudUpdates) || wasPendingAfterOta;
        if (wasPendingAfterOta) {
          clearPendingNativeAutoUpgradeKey();
        }

        if (allowSilentNativeUpgrade) {
          const alreadyAttempted =
            !wasPendingAfterOta && getAutoNativeUpgradeAttemptedKey() === upgradeKey;
          if (!alreadyAttempted && !nativeUpgradeInFlightRef.current) {
            nativeUpgradeInFlightRef.current = true;
            setAutoNativeUpgradeAttemptedKey(upgradeKey);
            emitAutoUpdateState({
              installing: true,
              progressPct: 35,
              progressText: isAndroid
                ? `جاري تنزيل ترقية النظام (APK v${upgradeVer}) وتشغيل المثبّت تلقائياً...`
                : `جاري تنزيل ترقية ويندوز (EXE v${upgradeVer}) وتشغيل المثبّت تلقائياً...`,
              lastError: null,
            });
            try {
              const res = await downloadCloudReleaseAsset({
                token: freshSettings?.githubWorkflowToken || "",
                repoSlug: ghCheck.repoSlug,
                assetId: ghCheck.nativeInstallerAsset.id,
                fallbackFilename: ghCheck.nativeInstallerAsset.name,
                apiUrl: ghCheck.nativeInstallerAsset.apiUrl,
                browserDownloadUrl: ghCheck.nativeInstallerAsset.browserDownloadUrl,
              });
              if (res.needsInstallPermission) {
                emitAutoUpdateState({
                  installing: false,
                  progressPct: 0,
                  progressText: "",
                  lastError: "فعّل خيار «السماح بتثبيت التطبيقات من هذا المصدر» لإتمام الترقية التلقائية.",
                });
                showDialog({
                  title: "مطلوب السماح بالتثبيت من هذا المصدر",
                  message:
                    "تم فتح إعدادات أندرويد. فعّل خيار «السماح بتثبيت التطبيقات من هذا المصدر» ثم اضغط زر تحديث نسخة النظام (APK) مرة واحدة لإكمال التثبيت.",
                  variant: "info",
                  showCancel: false,
                  onConfirm: () => {},
                });
              } else {
                emitAutoUpdateState({
                  installing: false,
                  progressPct: 100,
                  progressText: isAndroid
                    ? `تم فتح مثبّت نظام أندرويد لترقية التطبيق إلى v${upgradeVer}`
                    : `تم تشغيل مثبّت ويندوز لترقية التطبيق إلى v${upgradeVer}`,
                  lastError: null,
                });
              }
            } catch (err: any) {
              clearAutoNativeUpgradeAttemptedKey();
              emitAutoUpdateState({
                installing: false,
                progressPct: 0,
                progressText: "",
                lastError: err?.message || "تعذر تنزيل حزمة ترقية النظام تلقائياً.",
              });
            } finally {
              nativeUpgradeInFlightRef.current = false;
            }
          }
          return;
        }

        let alreadyPrompted = false;
        try {
          alreadyPrompted =
            localStorage.getItem("andrew_prompted_native_upgrade_v1") === upgradeKey;
        } catch {}
        if (force || !alreadyPrompted) {
          try {
            localStorage.setItem("andrew_prompted_native_upgrade_v1", upgradeKey);
          } catch {}
          showDialog({
            title: isAndroid
              ? "تحديث نسخة النظام للتطبيق (APK)"
              : "تحديث برنامج ويندوز المثبّت (EXE)",
            message: isAndroid
              ? `واجهة التطبيق محدّثة، لكن نسخة النظام المثبّتة على الهاتف ما زالت (v${sysVer}) بينما يتوفر ملف APK أحدث (v${upgradeVer}) يحدّث رقم الإصدار في إعدادات الهاتف والصلاحيات الأصلية. هل تريد التنزيل والترقية الآن؟`
              : `يتوفر ملف تثبيت أحدث لنظام ويندوز (v${upgradeVer} مقارنة بالنسخة المثبّتة v${sysVer}). هل تريد تنزيله وتشغيل المثبّت الآن؟`,
            variant: "info",
            confirmText: isAndroid ? "ترقية نسخة الهاتف الآن" : "تحديث البرنامج الآن",
            cancelText: "لاحقاً",
            onConfirm: async () => {
              try {
                const res = await downloadCloudReleaseAsset({
                  token: freshSettings?.githubWorkflowToken || "",
                  repoSlug: ghCheck.repoSlug,
                  assetId: ghCheck.nativeInstallerAsset!.id,
                  fallbackFilename: ghCheck.nativeInstallerAsset!.name,
                  apiUrl: ghCheck.nativeInstallerAsset!.apiUrl,
                  browserDownloadUrl: ghCheck.nativeInstallerAsset!.browserDownloadUrl,
                });
                if (res.needsInstallPermission) {
                  showDialog({
                    title: "مطلوب السماح بالتثبيت من هذا المصدر",
                    message:
                      "تم فتح إعدادات أندرويد. فعّل خيار «السماح بتثبيت التطبيقات من هذا المصدر» ثم افتح تبويب التحديثات والبناء واضغط زر تحديث نسخة النظام (APK) لإكمال التثبيت.",
                    variant: "info",
                    showCancel: false,
                    onConfirm: () => {},
                  });
                }
              } catch (err: any) {
                showDialog({
                  title: "تعذر تنزيل حزمة ترقية النظام",
                  message: err?.message || "حدث خطأ أثناء تنزيل ملف الترقية من GitHub.",
                  variant: "danger",
                  showCancel: false,
                  onConfirm: () => {},
                });
              }
            },
          });
        }
      } else if (getPendingNativeAutoUpgradeKey()) {
        clearPendingNativeAutoUpgradeKey();
      }
    } catch {
      // Silent background check failure should not disturb user workflow
      emitAutoUpdateState({ checking: false, installing: false });
    } finally {
      otaCheckInFlightRef.current = false;
    }
  }, [showDialog, updateSettings]);

  const runAutomaticDriveOtaCheckRef = useRef(runAutomaticDriveOtaCheck);
  useEffect(() => {
    runAutomaticDriveOtaCheckRef.current = runAutomaticDriveOtaCheck;
  }, [runAutomaticDriveOtaCheck]);

  useEffect(() => {
    const onResumeCheckUpdates = () => {
      if (document.visibilityState === "visible" && navigator.onLine) {
        void runAutomaticDriveOtaCheck();
      }
    };
    const onOnlineCheckUpdates = () => {
      void runAutomaticDriveOtaCheck();
    };
    const periodicTimer = setInterval(() => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
      if (typeof navigator !== "undefined" && navigator.onLine === false) return;
      void runAutomaticDriveOtaCheck();
    }, 25 * 60 * 1000);

    let capAppStateHandle: { remove: () => Promise<void> } | null = null;
    if (Capacitor.isNativePlatform()) {
      void CapacitorApp.addListener("appStateChange", (state) => {
        if (state.isActive && (typeof navigator === "undefined" || navigator.onLine !== false)) {
          void runAutomaticDriveOtaCheck();
        }
      })
        .then((h) => {
          capAppStateHandle = h;
        })
        .catch(() => {});
    }

    document.addEventListener("visibilitychange", onResumeCheckUpdates);
    window.addEventListener("online", onOnlineCheckUpdates);
    return () => {
      clearInterval(periodicTimer);
      document.removeEventListener("visibilitychange", onResumeCheckUpdates);
      window.removeEventListener("online", onOnlineCheckUpdates);
      if (capAppStateHandle) {
        void capAppStateHandle.remove().catch(() => {});
      }
    };
  }, [runAutomaticDriveOtaCheck]);
  useEffect(() => {
    const hO = async () => {
      setIsOnline(true);
      setDriveSaveStatus((curr) => (curr === "offline" ? "idle" : curr));
      void backgroundSync.dismissSyncProgressNotifications();
      try {
        const fresh = useAppStore.getState();
        const s = fresh.settings;
        const freq = s.syncFrequency || "realtime";
        if (freq === "manual") return;
        if (!backgroundSync.isWifiConnectionSatisfied(s.wifiOnlySync)) return;

        const connected =
          googleDrive.hasToken() ||
          (await googleDrive.restoreSession()) ||
          (await googleDrive.hasPersistentSession());
        if (!connected) return;
        setIsDriveConnected(true);

        const [hasPending, bgDiag] = await Promise.all([
          backgroundSync.hasPendingSyncFlag(),
          backgroundSync.getBackgroundSyncDiagnostics().catch(() => null),
        ]);
        const wasDeferred = Boolean(bgDiag?.deferredSyncDue);
        const effectiveLastSync = backgroundSync.getEffectiveLastAutoSync(bgDiag?.lastAutoSync);
        const shouldRun = backgroundSync.isCloudSyncScheduleDue({
          syncFrequency: freq,
          trigger: "online",
          hasPending,
          deferredSyncDue: wasDeferred,
          lastAutoSync: effectiveLastSync,
        });

        if (shouldRun) {
          setTimeout(() => {
            const latest = useAppStore.getState();
            void performCloudSync(
              latest.orders,
              latest.notes,
              latest.employees,
              latest.inventory,
              latest.expenses,
              latest.sales,
              latest.customers,
              latest.notifications,
              latest.heldOrders,
              latest.settings,
              "merge",
              wasDeferred || (freq === "realtime" && hasPending),
              true
            );
          }, 700);
        }
      } catch {}
    };
    const hF = async () => {
      const actuallyOnline = await backgroundSync.verifyOnlineConnectivity(2000);
      if (actuallyOnline) {
        setIsOnline(true);
        return;
      }
      setIsOnline(false);
      setTransientDriveStatus("offline", 3500);
      try {
        const fresh = useAppStore.getState();
        const s = fresh.settings;
        const freq = s.syncFrequency || "realtime";
        if (freq === "realtime") {
          const hasPending = await backgroundSync.hasPendingSyncFlag();
          if (hasPending) {
            await backgroundSync.markSyncDeferredInIDB("offline");
          }
        }
      } catch {}
    };
    window.addEventListener("online", hO);
    window.addEventListener("offline", hF);
    return () => {
      window.removeEventListener("online", hO);
      window.removeEventListener("offline", hF);
    };
  }, []);
  useEffect(() => {
    if (isLocked && !appSettings.pin) {
      setLocked(false);
    }
  }, [isLocked, appSettings.pin, setLocked]);
  useEffect(() => {
    setAppSettings(settings);
  }, [settings]);

  // --- AUTOMATIC PRINTER RECONNECTION (BLUETOOTH & USB/OTG ON LAUNCH, RESUME, FOCUS, VISIBILITY) ---
  useEffect(() => {
    const isWebUsbPort =
      settings?.directPortType === "web_usb" ||
      settings?.thermalConnectionMode === "web_usb";
    const localDirectPort =
      typeof localStorage !== "undefined"
        ? localStorage.getItem("andrew_direct_port_type")
        : null;
    const isBtConfigured =
      localDirectPort === "web_bluetooth" ||
      settings?.directPortType === "web_bluetooth" ||
      settings?.printerConnectionType === "bluetooth" ||
      settings?.thermalConnectionMode === "web_bluetooth" ||
      settings?.barcodeConnectionMode === "web_bluetooth";
    const explicitNonBt =
      (settings?.directPortType === "system" &&
        !isBtConfigured &&
        localDirectPort === "system") ||
      settings?.directPortType === "web_serial" ||
      isWebUsbPort ||
      settings?.directPortType === "network_ip" ||
      settings?.directPortType === "rawbt";

    if (isWebUsbPort) {
      const usbTimer = setTimeout(() => {
        void autoConnectWebUsbPrinter().catch(() => {});
      }, 1000);
      const onUsbFocus = () => {
        if (document.visibilityState !== "hidden") {
          void autoConnectWebUsbPrinter().catch(() => {});
        }
      };
      document.addEventListener("visibilitychange", onUsbFocus);
      window.addEventListener("focus", onUsbFocus);
      return () => {
        clearTimeout(usbTimer);
        document.removeEventListener("visibilitychange", onUsbFocus);
        window.removeEventListener("focus", onUsbFocus);
      };
    }

    if (settings?.bluetoothAutoReconnect === false || explicitNonBt) return;

    let cancelled = false;
    let launchTimer: ReturnType<typeof setTimeout> | null = null;
    let lastAttemptAt = 0;
    let resolvedBtTarget =
      settings?.printerMacAddress ||
      settings?.thermalMacAddress ||
      settings?.barcodeMacAddress ||
      undefined;

    const trySilentReconnect = (delayMs = 0) => {
      if (cancelled) return;
      const now = Date.now();
      if (isBluetoothConnected()) return;
      if (now - lastAttemptAt < 2500) return;
      lastAttemptAt = now;

      setTimeout(() => {
        if (cancelled || isBluetoothConnected()) return;
        const targetHint =
          resolvedBtTarget ||
          settings?.printerMacAddress ||
          settings?.thermalMacAddress ||
          settings?.barcodeMacAddress ||
          (typeof localStorage !== "undefined"
            ? localStorage.getItem("andrew_bluetooth_device_name") ||
              localStorage.getItem("andrew_printer_mac") ||
              undefined
            : undefined);
        autoConnectBluetoothPrinter(targetHint)
          .then((res) => {
            if (res.isConnected) {
              console.log(
                "[App] Auto-connected to Bluetooth printer successfully:",
                res.deviceName
              );
            }
          })
          .catch(() => {});
      }, delayMs);
    };

    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        trySilentReconnect(300);
      }
    };
    const onFocus = () => trySilentReconnect(300);

    let capListenerHandle: { remove: () => Promise<void> } | null = null;
    let electronResumeCleanup: (() => void) | null = null;
    let listenersAttached = false;

    const initReconnectListeners = () => {
      if (cancelled || listenersAttached) return;
      listenersAttached = true;

      launchTimer = setTimeout(() => trySilentReconnect(0), 600);
      document.addEventListener("visibilitychange", onVisibility);
      window.addEventListener("focus", onFocus);

      if (Capacitor.isNativePlatform()) {
        CapacitorApp.addListener("appStateChange", (state) => {
          if (state.isActive) {
            trySilentReconnect(400);
          }
        })
          .then((handle) => {
            if (cancelled) {
              handle.remove().catch(() => {});
            } else {
              capListenerHandle = handle;
            }
          })
          .catch(() => {});
      }

      if (isElectron()) {
        const ipc = getIpcRenderer();
        if (ipc && typeof ipc.on === "function") {
          const onBtResume = () => {
            trySilentReconnect(800);
          };
          ipc.on("system-resume", onBtResume);
          electronResumeCleanup = () => {
            ipc.removeListener?.("system-resume", onBtResume);
          };
        }
      }
    };

    void (async () => {
      const hydrated = await hydrateSavedBluetoothPrinterFromNative().catch(() => null);
      if (cancelled) return;
      if (hydrated?.name || hydrated?.id) {
        resolvedBtTarget = resolvedBtTarget || hydrated.name || hydrated.id;
      }

      const hasPairedPrinter =
        isBtConfigured ||
        Boolean(hydrated?.hasPrinter) ||
        Boolean(settings?.printerMacAddress) ||
        Boolean(settings?.thermalMacAddress) ||
        Boolean(settings?.barcodeMacAddress) ||
        (typeof localStorage !== "undefined" &&
          (!!localStorage.getItem("andrew_printer_mac") ||
            !!localStorage.getItem("andrew_bluetooth_device_name") ||
            !!localStorage.getItem("andrew_bluetooth_device_id")));

      if (!hasPairedPrinter) return;
      initReconnectListeners();
    })();

    return () => {
      cancelled = true;
      if (launchTimer) clearTimeout(launchTimer);
      if (listenersAttached) {
        document.removeEventListener("visibilitychange", onVisibility);
        window.removeEventListener("focus", onFocus);
        capListenerHandle?.remove().catch(() => {});
        electronResumeCleanup?.();
      }
    };
  }, [
    settings?.bluetoothAutoReconnect,
    settings?.printerMacAddress,
    settings?.thermalMacAddress,
    settings?.barcodeMacAddress,
    settings?.directPortType,
    settings?.thermalConnectionMode,
    settings?.barcodeConnectionMode,
    settings?.printerConnectionType,
  ]);

  // --- GLOBAL BLUETOOTH DEVICE PICKER (ELECTRON WINDOWS & NATIVE ANDROID) ---
  useEffect(() => {
    const onAndroidPicker = (e: Event) => {
      const detail = (e as CustomEvent).detail;
      if (!detail || !Array.isArray(detail.devices)) return;
      setBluetoothPickerState({
        isOpen: true,
        source: "android",
        devices: detail.devices.map((d: any) => ({
          id: d.address,
          name: d.name || d.address,
          isLikelyPrinter: Boolean(d.isLikelyPrinter),
        })),
        onSelectAndroid: detail.onSelect,
      });
    };
    window.addEventListener("andrew-android-bluetooth-picker", onAndroidPicker);

    let electronBtCleanup: (() => void) | null = null;
    if (isElectron()) {
      const ipc = getIpcRenderer();
      if (ipc && typeof ipc.on === "function") {
        const onElectronDevices = (_event: any, payload: any) => {
          if (payload?.done) {
            setBluetoothPickerState((prev) =>
              prev.source === "electron" ? { ...prev, isOpen: false } : prev
            );
            return;
          }
          const list = Array.isArray(payload?.devices) ? payload.devices : [];
          setBluetoothPickerState({
            isOpen: true,
            source: "electron",
            devices: list.map((d: any) => ({
              id: d.deviceId,
              name: d.deviceName || d.deviceId,
            })),
          });
        };
        ipc.on("electron-bluetooth-devices", onElectronDevices);
        electronBtCleanup = () => {
          ipc.removeListener?.("electron-bluetooth-devices", onElectronDevices);
        };
      }
    }

    return () => {
      window.removeEventListener("andrew-android-bluetooth-picker", onAndroidPicker);
      electronBtCleanup?.();
    };
  }, []);

  // --- GLOBAL HARDWARE BARCODE SCANNER HANDLER (USB HID / Bluetooth / Serial COM / WebHID) ---
  const isGlobalHardwareScannerActive =
    !isLocked &&
    !isFormOpen &&
    !isNotesOpen &&
    !isEmployeesOpen &&
    !isCustomBarcodeOpen &&
    !isInventoryOpen &&
    !isExpensesOpen &&
    !isCalendarOpen &&
    !isCalculatorOpen &&
    !isStatsOpen &&
    !isCustomersOpen &&
    !isBulkMsgOpen &&
    !isGalleryOpen &&
    !isSettingsOpen &&
    !showScanner &&
    !isCloudHubOpen &&
    !isPermissionsOpen &&
    !sequentialPermsState.isOpen &&
    !quickMiniEntry.isOpen;

  useBarcodeScanner(
    (rawCode) => {
      const barcodeVal = normalizeScannedBarcode(rawCode);
      if (barcodeVal.length < 2) return;

      const lower = barcodeVal.toLowerCase();
      // 1. Search orders
      const foundOrder = orders.find(
        (o) =>
          !o.isDeleted &&
          (o.id === barcodeVal ||
            o.id.toLowerCase() === lower ||
            o.id.slice(-4).toLowerCase() === lower ||
            (o.phone && o.phone.replace(/\s+/g, "") === barcodeVal.replace(/\s+/g, "")))
      );

      if (foundOrder) {
        setSearchTerm(foundOrder.id);
        setHighlightOrderId(foundOrder.id);
        playSuccess();
        hapticNotificationSuccess();

        showDialog({
          title: "تم قراءة الباركود",
          message: `تم العثور على الطلب رقم #${foundOrder.id.slice(-4)} للعميل: ${foundOrder.customerName}. تم تصفية القائمة وعرض الطلب بالقمة.`,
          variant: "success",
        });

        addNotification({
          id: "scan_" + Date.now(),
          type: "order",
          subType: "info",
          title: "تم العثور على طلب بالباركود",
          message: `العميل: ${foundOrder.customerName} | رقم الطلب: #${foundOrder.id.slice(-4)}`,
          isRead: false,
          createdAt: new Date().toISOString(),
        });
        return;
      }

      // 2. Search inventory items by instance barcode or prefix
      let foundItem: InventoryItem | null = null;
      for (const item of inventory) {
        if (item.isDeleted) continue;
        const inst = item.instances?.find(
          (i) => i.barcode && i.barcode.toLowerCase() === lower
        );
        if (inst || (item.baseBarcodePrefix && item.baseBarcodePrefix.toLowerCase() === lower)) {
          foundItem = item;
          break;
        }
      }

      if (foundItem) {
        const availableQty =
          foundItem.instances?.filter((i) => i.status === "available").length || 0;
        playSuccess();
        hapticNotificationSuccess();
        showDialog({
          title: "تم قراءة باركود منتج",
          message: `المنتج: ${foundItem.name} | الكمية الحالية: ${availableQty} | السعر: ${foundItem.sellingPrice} ج.م.`,
          variant: "success",
        });

        addNotification({
          id: "scan_" + Date.now(),
          type: "inventory",
          subType: "info",
          title: "تم قراءة باركود منتج",
          message: `المنتج: ${foundItem.name} | الكمية: ${availableQty}`,
          isRead: false,
          createdAt: new Date().toISOString(),
        });
        return;
      }

      // 3. Fallback to customer phone / barcode lookup
      const matchedCustomer = customers.find(
        (c) =>
          !c.isDeleted &&
          (c.id.toLowerCase() === lower ||
            (c.phone && c.phone.replace(/\s+/g, "") === barcodeVal.replace(/\s+/g, "")))
      );
      if (matchedCustomer) {
        playSuccess();
        hapticNotificationSuccess();
        setCustomerToView(matchedCustomer.name || matchedCustomer.phone);
        setIsCustomersOpen(true);
      }
    },
    isGlobalHardwareScannerActive,
    { priority: 1 },
  );

  // Apply Theme, Density & Global Digit Shaping across Web, PWA, Electron, Android & iOS
  useEffect(() => {
    const syncAppearance = () => {
      applyThemeAndDensity(
        appSettings.theme || "light",
        appSettings.uiDensity
      );
      applyGlobalDigitStyle(appSettings.numberFormatStyle || "western");
    };

    syncAppearance();
    return subscribeSystemThemeChanges(appSettings.theme, syncAppearance);
  }, [appSettings.theme, appSettings.uiDensity, appSettings.numberFormatStyle]);

  // Update isMobile on resize
  useEffect(() => {
    const handleResize = () => {
      setIsMobile(window.innerWidth < 768 || window.innerHeight < 600);
    };
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, []);

  // Smoothly fade out and remove the custom themed HTML splash screen once React mounts
  // (Nested modal scrollbars are managed centrally by modalScrollManager.ts)
  useEffect(() => {
    const splash = document.getElementById("app-splash-screen");
    if (!splash) return;
    let removeTimer: ReturnType<typeof setTimeout> | undefined;
    const fadeTimer = setTimeout(() => {
      splash.style.opacity = "0";
      removeTimer = setTimeout(() => {
        splash.remove();
      }, 500);
    }, 600);
    return () => {
      clearTimeout(fadeTimer);
      if (removeTimer) clearTimeout(removeTimer);
    };
  }, []);

  // Wake Lock Logic (Keep Screen On)
  useEffect(() => {
    let wakeLock: any = null;
    const requestWakeLock = async () => {
      try {
        if ("wakeLock" in navigator) {
          wakeLock = await (navigator as any).wakeLock.request("screen");
        }
      } catch (err) {
        console.warn("Wake Lock failed", err);
      }
    };

    requestWakeLock();

    const handleVisibilityChange = async () => {
      if (wakeLock !== null && document.visibilityState === "visible") {
        await requestWakeLock();
      }
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      if (wakeLock && typeof wakeLock.release === "function") {
        void wakeLock.release().catch(() => {});
      }
    };
  }, []);

  useEffect(() => {
    const updateMetaThemeColor = () => {
      const isDark = document.documentElement.classList.contains("dark");
      const metaThemeColor = document.querySelector("meta[name=theme-color]");
      if (metaThemeColor) {
        const splashBg = (appSettings.splashBgColor || "").trim();
        metaThemeColor.setAttribute(
          "content",
          splashBg || (isDark ? "#0f172a" : "#ffffff")
        );
      }
      applyAppearanceBrandStyles(appSettings);
    };
    updateMetaThemeColor();
    const observer = new MutationObserver(updateMetaThemeColor);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class"],
    });
    return () => observer.disconnect();
  }, [
    appSettings.theme,
    appSettings.splashBgColor,
    appSettings.logoBgColor,
    appSettings.logoMaskColor,
  ]);

  // Dynamically synchronize brand logo (Appearance tab highest priority), app title, notifications & screen icons across all platforms
  useEffect(() => {
    const runLogoSync = () => {
      void syncBrandLogoAcrossPlatforms({
        logo: appSettings.logo,
        dynamicAppIcon: appSettings.dynamicAppIcon,
        appName: appSettings.appName,
        appDescription: appSettings.appDescription,
        theme: appSettings.theme,
        logoBgColor: appSettings.logoBgColor,
        splashBgColor: appSettings.splashBgColor,
        logoMaskColor: appSettings.logoMaskColor,
      });
    };
    const timer = setTimeout(runLogoSync, 600);
    return () => clearTimeout(timer);
  }, [
    appSettings.appName,
    appSettings.appDescription,
    appSettings.logo,
    appSettings.theme,
    appSettings.dynamicAppIcon,
    appSettings.logoBgColor,
    appSettings.splashBgColor,
    appSettings.logoMaskColor,
  ]);

  useEffect(() => {
    let lastPersistedAt = 0;
    const persistInteraction = (now: number) => {
      lastPersistedAt = now;
      try {
        localStorage.setItem("andrew_last_interaction", String(now));
      } catch {}
    };
    const updateActivity = () => {
      const now = Date.now();
      lastInteractionRef.current = now;
      // Throttle synchronous localStorage writes to at most once every 15s (prevents scroll/mousemove jank)
      if (now - lastPersistedAt >= 15000) {
        persistInteraction(now);
      }
    };
    const passiveOpts: AddEventListenerOptions = { passive: true };
    window.addEventListener("mousemove", updateActivity, passiveOpts);
    window.addEventListener("mousedown", updateActivity, passiveOpts);
    window.addEventListener("keydown", updateActivity, passiveOpts);
    window.addEventListener("touchstart", updateActivity, passiveOpts);
    window.addEventListener("scroll", updateActivity, passiveOpts);
    const checkInterval = setInterval(() => {
      if (appSettings.autoLockTimeout > 0 && !isLocked && appSettings.pin) {
        const now = Date.now();
        const timeoutMs = appSettings.autoLockTimeout * 60 * 1000;
        if (now - lastInteractionRef.current > timeoutMs) {
          setLocked(true);
        }
      }
    }, 10000);

    const onVisibilityLock = () => {
      if (document.visibilityState === "hidden") {
        persistInteraction(lastInteractionRef.current || Date.now());
        if (appSettings.lockOnBackground && appSettings.pin && !isLocked) {
          setLocked(true);
        }
      }
    };
    document.addEventListener("visibilitychange", onVisibilityLock);

    return () => {
      window.removeEventListener("mousemove", updateActivity, passiveOpts);
      window.removeEventListener("mousedown", updateActivity, passiveOpts);
      window.removeEventListener("keydown", updateActivity, passiveOpts);
      window.removeEventListener("touchstart", updateActivity, passiveOpts);
      window.removeEventListener("scroll", updateActivity, passiveOpts);
      document.removeEventListener("visibilitychange", onVisibilityLock);
      clearInterval(checkInterval);
    };
  }, [
    appSettings.autoLockTimeout,
    appSettings.lockOnBackground,
    appSettings.pin,
    isLocked,
    setLocked,
  ]);

  useBackButton(() => setShowMobileMenu(false), showMobileMenu);
  useBackButton(() => setShowDesktopMenu(false), showDesktopMenu);
  useBackButton(() => setIsWaitingForMobileAuth(false), isWaitingForMobileAuth, 40);
  useBackButton(() => setIsPermissionsOpen(false), isPermissionsOpen);
  useBackButton(
    () => {
      setPinVerifyModal({ isOpen: false, onSuccess: () => {} });
    },
    pinVerifyModal.isOpen,
    40
  );
  useBackButton(
    () => setIsNotificationCenterOpen(false),
    isNotificationCenterOpen
  );
  useBackButton(
    () => {
      if (bluetoothPickerState.source === "electron") {
        getIpcRenderer()?.invoke("select-electron-bluetooth-device", {
          deviceId: "",
        });
      } else {
        bluetoothPickerState.onSelectAndroid?.(null);
      }
      setBluetoothPickerState((prev) => ({ ...prev, isOpen: false }));
    },
    bluetoothPickerState.isOpen,
    40
  );

  // Global Keyboard Shortcuts
  useEffect(() => {
    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      if (isLocked) return;

      // Don't trigger shortcuts if user is typing in an input, unless it's Escape
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement
      ) {
        if (e.key !== "Escape") return;
      }

      const shortcuts = appSettings.shortcuts || {};
      const getShortcutKey = (id: string, defaultKey: string) =>
        shortcuts[id] || defaultKey;

      const keyCombo = [
        e.ctrlKey ? "Ctrl" : "",
        e.altKey ? "Alt" : "",
        e.shiftKey ? "Shift" : "",
        e.key.length === 1
          ? e.key.toUpperCase()
          : e.key === "Escape"
          ? "Escape"
          : e.key,
      ]
        .filter(Boolean)
        .join("+");

      if (keyCombo === getShortcutKey("new_order", "Alt+N")) {
        e.preventDefault();
        handleShortcutActionRef.current("new_order");
      } else if (keyCombo === getShortcutKey("search", "Alt+F")) {
        e.preventDefault();
        handleShortcutActionRef.current("search");
      } else if (keyCombo === getShortcutKey("inventory", "Alt+I")) {
        e.preventDefault();
        handleShortcutActionRef.current("inventory");
      } else if (keyCombo === getShortcutKey("settings", "Alt+S")) {
        e.preventDefault();
        handleShortcutActionRef.current("settings");
      } else if (keyCombo === getShortcutKey("lock", "Alt+L")) {
        e.preventDefault();
        handleManualLock();
      } else if (keyCombo === getShortcutKey("barcode", "Alt+B")) {
        e.preventDefault();
        handleShortcutActionRef.current("custom_barcode");
      } else if (keyCombo === getShortcutKey("calendar", "Alt+C")) {
        e.preventDefault();
        handleShortcutActionRef.current("calendar");
      } else if (keyCombo === getShortcutKey("employees", "Alt+E")) {
        e.preventDefault();
        handleShortcutActionRef.current("employees");
      } else if (keyCombo === getShortcutKey("expenses", "Alt+X")) {
        e.preventDefault();
        handleShortcutActionRef.current("expenses");
      } else if (keyCombo === getShortcutKey("stats", "Alt+R")) {
        e.preventDefault();
        handleShortcutActionRef.current("stats");
      } else {
        const defaults: Record<string, string> = {
          save: "Ctrl+Enter",
          close: "Escape",
          pos_pay: "F9",
          pos_search: "F10",
          pos_scan: "F8",
          pos_hold: "F4",
          pos_cancel: "Escape",
        };
        for (const [id, defaultKey] of Object.entries(defaults)) {
          if (keyCombo === getShortcutKey(id, defaultKey)) {
            e.preventDefault();
            window.dispatchEvent(
              new CustomEvent("app-shortcut", { detail: { action: id } })
            );
            break;
          }
        }
      }
    };

    window.addEventListener("keydown", handleGlobalKeyDown);
    return () => window.removeEventListener("keydown", handleGlobalKeyDown);
  }, [appSettings.shortcuts, appSettings.pin, isLocked]);

  useEffect(() => {
    if (driveSaveStatus === "saved") {
      playSuccess();
      hapticNotificationSuccess();
    } else if (
      driveSaveStatus === "error" ||
      driveSaveStatus === "not-connected"
    ) {
      playError();
      hapticNotificationError();
    }
  }, [driveSaveStatus]);

  const triggerSyncStatusDisplay = () => {
    setShowSyncStatus(true);
    if (syncStatusTimeoutRef.current)
      clearTimeout(syncStatusTimeoutRef.current);
    syncStatusTimeoutRef.current = setTimeout(() => {
      setShowSyncStatus(false);
    }, 8000);
  };

  // Background Sync Interval for Scheduled Cloud Sync (Hourly, Daily, Realtime, and resolving Startup/Deferred backlogs)
  useEffect(() => {
    const freq = appSettings.syncFrequency || "realtime";
    if (freq === "manual") return;

    const intervalMs =
      freq === "hourly"
        ? 60 * 60 * 1000
        : freq === "daily"
        ? 24 * 60 * 60 * 1000
        : 15 * 60 * 1000;
    let lastDeferredAlertAt = 0;

    const checkScheduledCloudSync = async () => {
      if (syncingRef.current) return;
      const state = useAppStore.getState();
      const activeFreq = state.settings.syncFrequency || "realtime";
      if (activeFreq === "manual") return;
      if (activeFreq === "realtime" && syncTimeoutRef.current) return;

      const [hasPersistent, hasToken] = await Promise.all([
        googleDrive.hasPersistentSession(),
        googleDrive.hasToken(),
      ]);
      const connected = isDriveConnected || hasToken || hasPersistent;
      if (!connected) return;

      const [diag, hasPending] = await Promise.all([
        backgroundSync.getBackgroundSyncDiagnostics().catch(() => null),
        backgroundSync.hasPendingSyncFlag().catch(() => false),
      ]);
      const wasDeferred = Boolean(diag?.deferredSyncDue);
      const effectiveLastSync = backgroundSync.getEffectiveLastAutoSync(diag?.lastAutoSync);

      const isDue = backgroundSync.isCloudSyncScheduleDue({
        syncFrequency: activeFreq,
        trigger: "interval",
        hasPending,
        deferredSyncDue: wasDeferred,
        lastAutoSync: effectiveLastSync,
      });
      if (!isDue) return;

      const wifiOk = backgroundSync.isWifiConnectionSatisfied(state.settings.wifiOnlySync);
      const onlineOk = await backgroundSync.verifyOnlineConnectivity(2500);
      if (onlineOk) {
        setIsOnline(true);
      }

      if (!onlineOk || !wifiOk) {
        const snapshotJson = JSON.stringify({
          orders: state.orders,
          notes: state.notes,
          employees: state.employees,
          inventory: state.inventory,
          expenses: state.expenses,
          sales: state.sales,
          customers: state.customers,
          notifications: state.notifications,
          heldOrders: state.heldOrders,
          galleryItems: state.galleryItems,
          settings: state.settings,
          version: 4,
          timestamp: new Date().toISOString(),
        });
        await backgroundSync.savePendingPayloadToIDB(snapshotJson, activeFreq === "realtime");
        await backgroundSync.markSyncDeferredInIDB(!onlineOk ? "offline" : "waiting-wifi");
        if (
          state.settings.showSyncProgressNotification !== false &&
          Date.now() - lastDeferredAlertAt >= 15 * 60 * 1000
        ) {
          lastDeferredAlertAt = Date.now();
          void reportSyncProgressOS({
            progress: 0,
            title: "⏳ أندرو • المزامنة المجدولة مؤجلة",
            message: !onlineOk
              ? "حان موعد المزامنة المجدولة ولا يوجد إنترنت — ستُنفذ تلقائياً فور عودة الشبكة."
              : "حان موعد المزامنة المجدولة وبانتظار اتصال الواي فاي — ستُنفذ تلقائياً عند توفره.",
            ongoing: false,
            isDeferred: true,
            showOsNotification: true,
          });
        }
        return;
      }

      void backgroundSync.dismissSyncProgressNotifications();
      void performCloudSync(
        state.orders,
        state.notes,
        state.employees,
        state.inventory,
        state.expenses,
        state.sales,
        state.customers,
        state.notifications,
        state.heldOrders,
        state.settings,
        "merge",
        wasDeferred || (activeFreq === "realtime" && hasPending),
        true
      );
    };

    const intervalId = setInterval(() => {
      void checkScheduledCloudSync();
    }, 35 * 1000);

    const initialTimer = setTimeout(() => {
      void checkScheduledCloudSync();
    }, 1800);

    const onVis = () => {
      if (document.visibilityState === "visible") {
        void checkScheduledCloudSync();
      }
    };
    const onFocusOrOnline = () => {
      void checkScheduledCloudSync();
    };
    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("focus", onFocusOrOnline);
    window.addEventListener("online", onFocusOrOnline);

    return () => {
      clearInterval(intervalId);
      clearTimeout(initialTimer);
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("focus", onFocusOrOnline);
      window.removeEventListener("online", onFocusOrOnline);
    };
  }, [appSettings.syncFrequency, appSettings.wifiOnlySync, isDriveConnected]);

  useEffect(() => {
    if (ephemeralNotifications.length > 0) {
      const timer = setTimeout(() => {
        setEphemeralNotifications((prev) => {
          if (prev.length === 0) return prev;
          const newNotifs = [...prev];
          const lastIdx = newNotifs.length - 1;
          newNotifs[lastIdx] = {
            ...newNotifs[lastIdx],
            isAutoDismissing: true,
          };
          return newNotifs;
        });
        setTimeout(() => {
          setEphemeralNotifications((prev) => prev.slice(0, -1));
        }, 500);
      }, 20000);
      return () => clearTimeout(timer);
    }
  }, [
    ephemeralNotifications.length,
    ephemeralNotifications[0]?.id,
    ephemeralNotifications[0]?.createdAt,
  ]);

  const handleNotificationActionRequest = useCallback(
    async (
      actionId: string,
      type: string,
      targetId: string,
      extra?: { phone?: string; customerName?: string; repeatHours?: number }
    ) => {
      if (!actionId || actionId === "tap" || actionId === "dismiss") return;

      const storeState = useAppStore.getState();
      const currentOrders =
        storeState.orders.length > 0
          ? storeState.orders
          : await db.orders.toArray();
      const currentNotes =
        storeState.notes.length > 0
          ? storeState.notes
          : await db.notes.toArray();
      const currentInventory =
        storeState.inventory.length > 0
          ? storeState.inventory
          : await db.inventory.toArray();
      const currentNotifications =
        storeState.notifications.length > 0
          ? storeState.notifications
          : await db.notifications.toArray();
      const currentSettings = storeState.settings || appSettings;
      const repeatHours = Math.max(
        1,
        extra?.repeatHours ||
          currentSettings.repeatIntervalHours ||
          currentSettings.reminderInterval ||
          4
      );
      const nowIso = new Date().toISOString();

      if (actionId === "whatsapp_order" && extra?.phone) {
        const msg = `مرحباً ${extra.customerName || ""}،\nنعتذر عن التأخير. تم تأجيل موعد تسليم طلبك يومين لظروف العمل. شكراً لتفهمكم. 🙏`;
        void openWhatsAppChat({ phone: extra.phone, text: msg });
        return;
      }

      if (actionId === "complete_order" && type === "order") {
        const order = currentOrders.find((o) => o.id === targetId);
        if (order) {
          const updatedOrder = {
            ...order,
            status: OrderStatus.DELIVERED,
            lastModified: nowIso,
          };
          await db.orders.put(updatedOrder);
          for (const n of currentNotifications) {
            if (n.targetId === targetId) {
              await db.notifications.put({
                ...n,
                isRead: true,
                lastModified: nowIso,
              });
            }
          }
          await db.notifications.put({
            id: `sys-${Date.now()}`,
            type: "system" as const,
            subType: "info" as const,
            title: "تم التحديث",
            message: `تم تسليم طلب ${order.customerName} (عبر الإشعار).`,
            isRead: true,
            createdAt: nowIso,
            lastModified: nowIso,
            isDeleted: false,
            targetId: order.id,
          });
          await loadAllData(true);
        }
      } else if (actionId === "postpone_order" && type === "order") {
        // Postpone silently in background WITHOUT forcing WhatsApp or app open
        const order = currentOrders.find((o) => o.id === targetId);
        if (order) {
          const newDate = new Date();
          newDate.setDate(newDate.getDate() + 2);
          const newDateStr = formatLocalYMD(newDate);
          const updatedOrder = {
            ...order,
            deliveryDate: newDateStr,
            lastModified: nowIso,
          };
          await db.orders.put(updatedOrder);
          for (const n of currentNotifications) {
            if (n.targetId === targetId) {
              await db.notifications.put({
                ...n,
                isRead: true,
                isDeleted: true,
                lastModified: nowIso,
              });
            }
          }
          await clearAlertCooldownsForTarget("order", targetId);
          await loadAllData(true);
        }
      } else if (actionId === "snooze_note" && type === "note") {
        const note = currentNotes.find((n) => n.id === targetId);
        if (note) {
          const newTime = new Date(Date.now() + 60 * 60 * 1000).toISOString();
          await db.notes.put({
            ...note,
            reminderDate: newTime,
            lastModified: nowIso,
          });
          for (const n of currentNotifications) {
            if (n.targetId === targetId) {
              await db.notifications.put({
                ...n,
                isRead: true,
                isDeleted: true,
                lastModified: nowIso,
              });
            }
          }
          await loadAllData(true);
        }
      } else if (
        (actionId === "done_note" || actionId === "dismiss_note") &&
        type === "note"
      ) {
        const note = currentNotes.find((n) => n.id === targetId);
        if (note) {
          await db.notes.put({
            ...note,
            reminderDate: "",
            lastModified: nowIso,
          });
          for (const n of currentNotifications) {
            if (n.targetId === targetId) {
              await db.notifications.put({
                ...n,
                isRead: true,
                isDeleted: true,
                lastModified: nowIso,
              });
            }
          }
          await loadAllData(true);
        }
      } else if (actionId === "disable_item" && type === "inventory") {
        const item = currentInventory.find((i) => i.id === targetId);
        if (item) {
          await db.inventory.put({
            ...item,
            isDisabled: true,
            lastModified: nowIso,
          });
          for (const n of currentNotifications) {
            if (n.targetId === targetId) {
              await db.notifications.put({
                ...n,
                isRead: true,
                isDeleted: true,
                lastModified: nowIso,
              });
            }
          }
          await db.notifications.put({
            id: `sys-${Date.now()}`,
            type: "system" as const,
            subType: "info" as const,
            title: "تم التعطيل",
            message: `تم إيقاف تنبيهات الصنف ${item.name} بنجاح.`,
            isRead: true,
            createdAt: nowIso,
            lastModified: nowIso,
            isDeleted: false,
            targetId: item.id,
          });
          await loadAllData(true);
        }
      } else if (actionId === "snooze_inventory" && type === "inventory") {
        recordSnoozeUntil(
          `inventory_${targetId}`,
          Date.now() + repeatHours * 60 * 60 * 1000
        );
        for (const n of currentNotifications) {
          if (n.targetId === targetId) {
            await db.notifications.put({
              ...n,
              isRead: true,
              lastModified: nowIso,
            });
          }
        }
        await loadAllData(true);
      } else if (actionId === "mark_read") {
        if (targetId) {
          for (const n of currentNotifications) {
            if (n.id === targetId || n.targetId === targetId) {
              await db.notifications.put({
                ...n,
                isRead: true,
                lastModified: nowIso,
              });
            }
          }
          await loadAllData(true);
        }
      } else if (actionId === "snooze_test") {
        const testId = `test-snoozed-${Date.now()}`;
        const testTitle = "⏱ تذكير الإشعار التجريبي";
        const testBody =
          "تم تنفيذ التأجيل لمدة دقيقة بنجاح بالخلفية بدون فتح التطبيق!";
        if (Capacitor.isNativePlatform() && Capacitor.getPlatform() === "android") {
          const plugin = getNativeBackgroundNotificationsPlugin();
          if (plugin?.scheduleWithActions) {
            await plugin.scheduleWithActions({
              notifications: [
                {
                  id: Math.floor(Math.random() * 900000) + 10000,
                  title: testTitle,
                  body: testBody,
                  at: Date.now() + 60 * 1000,
                  extra: { type: "test", subType: "test", targetId: testId },
                  actions: getDynamicNotificationActions("test", "test"),
                },
              ],
            });
          }
        } else if (Capacitor.isNativePlatform() && Capacitor.getPlatform() === "ios") {
          await LocalNotifications.schedule({
            notifications: [
              {
                id: Math.floor(Math.random() * 900000) + 10000,
                title: testTitle,
                body: testBody,
                schedule: { at: new Date(Date.now() + 60 * 1000) },
                actionTypeId: "TEST_ACTIONS",
                extra: { type: "test", subType: "test", targetId: testId },
              },
            ],
          }).catch(() => {});
        } else if (isElectron()) {
          const ipc = getIpcRenderer();
          if (ipc) {
            const dynActions = getDynamicNotificationActions("test", "test");
            await ipc
              .invoke("schedule-notifications", {
                notifications: [
                  {
                    id: Math.floor(Math.random() * 900000) + 10000,
                    title: testTitle,
                    body: testBody,
                    schedule: { at: new Date(Date.now() + 60 * 1000) },
                    actions: dynActions.map((a) => ({
                      id: a.id,
                      text: a.title,
                      type: "button",
                    })),
                    data: {
                      type: "test",
                      subType: "test",
                      targetId: testId,
                      actionMap: dynActions.map((a) => a.id),
                    },
                  },
                ],
              })
              .catch(() => {});
          }
        }
      }
      await syncAllScheduledNotifications();
    },
    [appSettings, loadAllData]
  );

  const handleNotificationActionRequestRef = useRef(
    handleNotificationActionRequest
  );
  useEffect(() => {
    handleNotificationActionRequestRef.current = handleNotificationActionRequest;
  }, [handleNotificationActionRequest]);

  useEffect(() => {
    let androidActionListenerHandle: { remove: () => Promise<void> } | null =
      null;
    let appStateListenerHandle: { remove: () => Promise<void> } | null = null;
    let localTapListenerHandle: { remove: () => Promise<void> } | null = null;

    const initAppServices = async () => {
      if (Capacitor.isNativePlatform()) {
        // Consume any notification actions queued while Android app was closed
        void consumeAndApplyPendingAndroidActions((act) =>
          handleNotificationActionRequestRef.current(
            act.actionId,
            act.type,
            act.targetId,
            { phone: act.phone, customerName: act.customerName }
          )
        );

        // Listen to live Android BroadcastReceiver notification button actions (WITHOUT opening UI)
        const androidPlugin =
          Capacitor.getPlatform() === "android"
            ? getNativeBackgroundNotificationsPlugin()
            : null;
        if (androidPlugin?.addListener) {
          try {
            androidActionListenerHandle = await androidPlugin.addListener(
              "backgroundNotificationAction",
              (payload: any) => {
                if (!payload || !payload.actionId) return;
                void handleNotificationActionRequestRef.current(
                  String(payload.actionId),
                  String(payload.type || "system"),
                  String(payload.targetId || payload.id || ""),
                  {
                    phone: payload.phone,
                    customerName: payload.customerName,
                  }
                );
              }
            );
          } catch {}
        }

        // 1. State Change Handlers (Clipboard OAuth & Resume Auto-Sync & Pending Actions)
        appStateListenerHandle = await CapacitorApp.addListener(
          "appStateChange",
          async (state) => {
            if (state.isActive) {
              try {
                await consumeAndApplyPendingAndroidActions((act) =>
                  handleNotificationActionRequestRef.current(
                    act.actionId,
                    act.type,
                    act.targetId,
                    { phone: act.phone, customerName: act.customerName }
                  )
                );
                void syncAllScheduledNotifications();

                const { value } = await Clipboard.read();
                if (
                  value &&
                  (value.includes("access_token=") || value.includes("code="))
                ) {
                  const success = await googleDrive.handleManualUrlToken(value);
                  if (success) {
                    setIsDriveConnected(true);
                    const freshStore = useAppStore.getState();
                    let updatedSettings = freshStore.settings;
                    try {
                      const info = await googleDrive.getUserInfo();
                      if (info) {
                        updatedSettings = {
                          ...updatedSettings,
                          googleDriveConnectedUser: {
                            name: info.name,
                            email: info.email,
                            picture: info.picture,
                            connectedAt: new Date().toISOString(),
                          },
                        };
                        await updateSettings(updatedSettings, { preserveLastModified: true });
                        const finalSettings = useAppStore.getState().settings;
                        setAppSettings(finalSettings);
                        updatedSettings = finalSettings;
                      }
                    } catch (e) {}
                    const latestStore = useAppStore.getState();
                    await performCloudSync(
                      latestStore.orders,
                      latestStore.notes,
                      latestStore.employees,
                      latestStore.inventory,
                      latestStore.expenses,
                      latestStore.sales,
                      latestStore.customers,
                      latestStore.notifications,
                      latestStore.heldOrders,
                      updatedSettings,
                      "merge",
                      true,
                      false
                    );
                    showDialog({
                      title: "تم الربط السحابي التلقائي",
                      message:
                        "تم الكشف تلقائياً عن رابط تفويض جوجل في حافظة جهازك وتم ربطه بنجاح دون الحاجة للمجهود اليدوي!",
                      variant: "success",
                    });
                    await Clipboard.write({ string: "" }).catch(() => {});
                  }
                }

                // Consume any cloud snapshot synced natively while app was completely closed
                try {
                  const bgSynced = await backgroundSync.consumeSyncedCloudPayloadInIDB();
                  if (bgSynced && bgSynced.json) {
                    const parsedBg = JSON.parse(bgSynced.json);
                    if (parsedBg && typeof parsedBg === "object") {
                      const stNow = useAppStore.getState();
                      const merged = storage.mergeDatasets(
                        stNow.orders,
                        stNow.notes,
                        stNow.employees,
                        parsedBg,
                        stNow.inventory,
                        stNow.expenses,
                        stNow.sales,
                        stNow.customers,
                        stNow.notifications,
                        stNow.heldOrders,
                        stNow.settings,
                        stNow.galleryItems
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
                    }
                  }
                } catch {}

                // Handle auto-sync frequencies & pending offline writes strictly on schedule when app resumes
                const currentSettings = useAppStore.getState().settings;
                const freq = currentSettings.syncFrequency || "realtime";
                if (
                  freq !== "manual" &&
                  (googleDrive.hasToken() || (await googleDrive.restoreSession())) &&
                  navigator.onLine &&
                  backgroundSync.isWifiConnectionSatisfied(currentSettings.wifiOnlySync)
                ) {
                  const [hasPending, diag] = await Promise.all([
                    backgroundSync.hasPendingSyncFlag().catch(() => false),
                    backgroundSync.getBackgroundSyncDiagnostics().catch(() => null),
                  ]);
                  const effectiveLastSync = backgroundSync.getEffectiveLastAutoSync(diag?.lastAutoSync);
                  const shouldSync = backgroundSync.isCloudSyncScheduleDue({
                    syncFrequency: freq,
                    trigger: "resume",
                    hasPending,
                    deferredSyncDue: Boolean(diag?.deferredSyncDue),
                    lastAutoSync: effectiveLastSync,
                  });

                  if (shouldSync) {
                    const stNow = useAppStore.getState();
                    void performCloudSync(
                      stNow.orders,
                      stNow.notes,
                      stNow.employees,
                      stNow.inventory,
                      stNow.expenses,
                      stNow.sales,
                      stNow.customers,
                      stNow.notifications,
                      stNow.heldOrders,
                      currentSettings,
                      "merge",
                      Boolean(diag?.deferredSyncDue) || (freq === "realtime" && hasPending),
                      true
                    );
                  }
                }
              } catch (e) {}
            }
          }
        );

        // 2. Notification Channels and Action Types (foreground: false so actions execute without opening app)
        try {
          await LocalNotifications.registerActionTypes({
            types: [
              {
                id: "ORDER_ACTIONS",
                actions: [
                  {
                    id: "complete_order",
                    title: "✓ تسليم",
                    foreground: false,
                  },
                  {
                    id: "postpone_order",
                    title: "↻ تأجيل يومين",
                    foreground: false,
                  },
                ],
              },
              {
                id: "NOTE_ACTIONS",
                actions: [
                  { id: "done_note", title: "✓ إنجاز", foreground: false },
                  {
                    id: "snooze_note",
                    title: "⏱ تأجيل ساعة",
                    foreground: false,
                  },
                ],
              },
              {
                id: "INVENTORY_ACTIONS",
                actions: [
                  {
                    id: "disable_item",
                    title: "⊘ تعطيل الصنف",
                    foreground: false,
                  },
                  {
                    id: "snooze_inventory",
                    title: "⏱ تذكير لاحقاً",
                    foreground: false,
                  },
                ],
              },
              {
                id: "TEST_ACTIONS",
                actions: [
                  {
                    id: "mark_read",
                    title: "✓ تأكيد القراءة",
                    foreground: false,
                  },
                  {
                    id: "snooze_test",
                    title: "⏱ تذكير بعد دقيقة",
                    foreground: false,
                  },
                ],
              },
            ],
          });

          await LocalNotifications.requestPermissions();
          if (Capacitor.getPlatform() === "android") {
            await LocalNotifications.createChannel({
              id: "urgent_alerts",
              name: "تنبيهات هامة",
              description: "تنبيهات المواعيد والطلبات المستعجلة",
              importance: 5,
              visibility: 1,
              sound: "beep.wav",
              vibration: true,
            });
          }

          // 3. Listener for notification body tap (action buttons are handled by BroadcastReceiver on Android and notificationSchedulerService on iOS)
          localTapListenerHandle = await LocalNotifications.addListener(
            "localNotificationActionPerformed",
            (notification) => {
              const data = notification.notification.extra || {};
              const actionId = notification.actionId;
              if (actionId === "tap") {
                handleNotificationClick({
                  id: notification.notification.id.toString(),
                  type: data.type,
                  targetId: data.targetId || data.id,
                  title: notification.notification.title,
                  message: notification.notification.body,
                  subType: "info",
                  isRead: true,
                  createdAt: "",
                });
              }
            }
          );
        } catch (e) {
          console.error("Notification Setup Error", e);
        }
      }

      // Electron desktop IPC shortcuts & notifications
      const ipc = getIpcRenderer();
      if (ipc && isElectron()) {
        const onShortcut = (_: any, action: string) =>
          handleShortcutActionRef.current(action);
        const onDeepLink = (_: any, data: any) => handleNotificationClick(data);
        const onAction = (_: any, data: any) =>
          void handleNotificationActionRequestRef.current(
            data.actionId,
            data.type,
            data.targetId || data.id,
            { phone: data.phone, customerName: data.customerName }
          );
        const onTraySync = () => {
          const fresh = useAppStore.getState();
          void performCloudSync(
            fresh.orders,
            fresh.notes,
            fresh.employees,
            fresh.inventory,
            fresh.expenses,
            fresh.sales,
            fresh.customers,
            fresh.notifications,
            fresh.heldOrders,
            fresh.settings,
            "merge",
            true,
            false
          );
        };
        const onBackgroundSyncTick = async () => {
          try {
            const fresh = useAppStore.getState();
            const freq = fresh.settings.syncFrequency || "realtime";
            if (freq === "manual" || freq === "startup") return;
            const connected =
              googleDrive.hasToken() || (await googleDrive.hasPersistentSession());
            if (!connected) return;

            const [hasPending, diag] = await Promise.all([
              backgroundSync.hasPendingSyncFlag(),
              backgroundSync.getBackgroundSyncDiagnostics().catch(() => null),
            ]);
            const effectiveLastSync = backgroundSync.getEffectiveLastAutoSync(diag?.lastAutoSync);
            const scheduleDue = backgroundSync.isCloudSyncScheduleDue({
              syncFrequency: freq,
              trigger: "interval",
              hasPending,
              deferredSyncDue: Boolean(diag?.deferredSyncDue),
              lastAutoSync: effectiveLastSync,
            });

            if (!scheduleDue) return;

            const wifiOk = backgroundSync.isWifiConnectionSatisfied(
              fresh.settings.wifiOnlySync
            );
            if (!navigator.onLine || !wifiOk) {
              await backgroundSync.markSyncDeferredInIDB(
                !navigator.onLine ? "offline" : "waiting-wifi"
              );
              if (fresh.settings.showSyncProgressNotification !== false) {
                void reportSyncProgressOS({
                  progress: 0,
                  title: "⏳ أندرو • المزامنة المجدولة مؤجلة",
                  message: !navigator.onLine
                    ? "التطبيق بالخلفية بانتظار عودة الإنترنت لإكمال المزامنة المجدولة."
                    : "التطبيق بالخلفية بانتظار شبكة واي فاي لإكمال المزامنة المجدولة.",
                  ongoing: false,
                  isDeferred: true,
                  showOsNotification: true,
                });
              }
              return;
            }

            void performCloudSync(
              fresh.orders,
              fresh.notes,
              fresh.employees,
              fresh.inventory,
              fresh.expenses,
              fresh.sales,
              fresh.customers,
              fresh.notifications,
              fresh.heldOrders,
              fresh.settings,
              "merge",
              Boolean(diag?.deferredSyncDue) || (freq === "realtime" && hasPending),
              true
            );
          } catch {}
        };
        const onSystemResumeCloudSync = () => {
          void checkAndTriggerWebNotifications();
          setTimeout(() => {
            void onBackgroundSyncTick();
          }, 1200);
        };
        const onDesktopNotificationFired = () => {
          void checkAndTriggerWebNotifications();
        };
        ipc.on?.("electron-shortcut", onShortcut);
        ipc.on?.("deep-link-action", onDeepLink);
        ipc.on?.("electron-notification-action", onAction);
        ipc.on?.("trigger-tray-sync", onTraySync);
        ipc.on?.("trigger-background-sync-tick", onBackgroundSyncTick);
        ipc.on?.("system-resume", onSystemResumeCloudSync);
        ipc.on?.("desktop-notification-fired", onDesktopNotificationFired);

        ipc
          .invoke("consume-pending-desktop-event")
          .then((pendingEv: any) => {
            if (!pendingEv?.channel) return;
            if (pendingEv.channel === "electron-shortcut" && pendingEv.payload) {
              onShortcut(null, pendingEv.payload);
            } else if (pendingEv.channel === "deep-link-action" && pendingEv.payload) {
              onDeepLink(null, pendingEv.payload);
            } else if (
              pendingEv.channel === "electron-notification-action" &&
              pendingEv.payload
            ) {
              onAction(null, pendingEv.payload);
            }
          })
          .catch(() => {});

        return () => {
          ipc.removeAllListeners?.("electron-shortcut");
          ipc.removeAllListeners?.("deep-link-action");
          ipc.removeAllListeners?.("electron-notification-action");
          ipc.removeAllListeners?.("trigger-tray-sync");
          ipc.removeAllListeners?.("trigger-background-sync-tick");
          ipc.removeListener?.("system-resume", onSystemResumeCloudSync);
          ipc.removeListener?.("desktop-notification-fired", onDesktopNotificationFired);
        };
      }
      return undefined;
    };

    let cleanupServices: (() => void) | undefined;
    initAppServices().then((fn) => {
      if (typeof fn === "function") cleanupServices = fn;
    });
    return () => {
      cleanupServices?.();
      void androidActionListenerHandle?.remove().catch(() => {});
      void appStateListenerHandle?.remove().catch(() => {});
      void localTapListenerHandle?.remove().catch(() => {});
    };
  }, []);

  const handleElectronAction = (data: {
    actionId: string;
    type: string;
    targetId: string;
  }) => {
    void handleNotificationActionRequest(
      data.actionId,
      data.type,
      data.targetId || (data as any).id
    );
  };

  const isAnyModalOpen =
    isFormOpen ||
    isNotesOpen ||
    isEmployeesOpen ||
    isCustomBarcodeOpen ||
    isInventoryOpen ||
    isExpensesOpen ||
    isCalendarOpen ||
    isCalculatorOpen ||
    isStatsOpen ||
    isCustomersOpen ||
    isBulkMsgOpen ||
    isGalleryOpen ||
    isSettingsOpen ||
    isNotificationCenterOpen ||
    showScanner ||
    showMobileMenu ||
    showDesktopMenu ||
    isCloudHubOpen ||
    isAndroidAuthOpen ||
    isPermissionsOpen ||
    sequentialPermsState.isOpen ||
    quickMiniEntry.isOpen ||
    deleteOrderConfirm.isOpen ||
    bluetoothPickerState.isOpen ||
    pinVerifyModal.isOpen ||
    isWaitingForMobileAuth ||
    privacyOpen ||
    termsOpen ||
    aboutOpen ||
    isDialogOpen ||
    showWelcome ||
    isLocked;

  useEffect(() => {
    if (isAnyModalOpen) {
      setPullProgress(0);
      touchStartY.current = 0;
      touchGestureRef.current.blocked = true;
      touchGestureRef.current.axis = "none";
    }
  }, [isAnyModalOpen]);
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
  const unreadCount = useMemo(
    () => notifications.filter((n) => !n.isRead && !n.isDeleted).length,
    [notifications]
  );

  useEffect(() => {
    const iosBridge = getNativeIosBridgePlugin();
    if (iosBridge?.setBadgeCount) {
      void iosBridge.setBadgeCount({ count: unreadCount }).catch(() => {});
    }
  }, [unreadCount]);

  const handleNotificationClick = useCallback(
    (payload: AppNotification) => {
      if (!payload) return;
      window.focus();
      const targetId = payload.targetId || payload.id;
      const matchedNotification =
        notifications.find((n) => n.id === payload.id) ||
        notifications.find(
          (n) => n.targetId === targetId && n.type === payload.type && !n.isRead
        );
      if (matchedNotification) {
        markNotificationAsRead(matchedNotification.id);
      } else if (payload.id && !String(payload.id).includes("mobile")) {
        markNotificationAsRead(payload.id);
      }
      setEphemeralNotifications((prev) =>
        prev.filter(
          (p) => p.id !== payload.id && (!targetId || p.targetId !== targetId)
        )
      );
      if (payload.type === "inventory") {
        const openInventory = () => {
          closeAllModals();
          setInventoryInitialView("list");
          setIsInventoryPosOnly(false);
          setIsInventoryOpen(true);
          const searchId = payload.targetId
            ? payload.targetId
            : targetId.replace("inv-", "").split("-")[0];
          setSearchTerm(searchId);
          setHighlightInventoryId(searchId);
        };
        if (appSettings.pin) {
          setPinVerifyModal({ isOpen: true, onSuccess: openInventory });
        } else {
          openInventory();
        }
      } else if (payload.type === "note") {
        closeAllModals();
        setIsNotesOpen(true);
        setHighlightNoteId(payload.targetId || targetId);
      } else if (payload.type === "order") {
        closeAllModals();
        setSearchTerm("");
        setFilter("ALL");
        const orderId = payload.targetId
          ? payload.targetId
          : targetId.replace(/ord-(urg|late|soon)-/, "").split("-")[0];
        setHighlightOrderId(orderId);
        setTimeout(() => {
          const el = document.getElementById(`order-${orderId}`);
          if (el) {
            el.scrollIntoView({ behavior: "smooth", block: "center" });
            el.classList.add("highlight-pulse");
            setTimeout(() => el.classList.remove("highlight-pulse"), 3000);
          }
        }, 500);
      }
      setIsNotificationCenterOpen(false);
    },
    [appSettings.pin, notifications, markNotificationAsRead]
  );

  // Synchronize Future Local Notifications via Single Unified Scheduler (prevents cancel/schedule races)
  useEffect(() => {
    void syncAllScheduledNotifications();
  }, [
    orders,
    notes,
    inventory,
    appSettings.orderLeadDays,
    appSettings.urgentThreshold,
    appSettings.repeatIntervalHours,
    appSettings.reminderInterval,
    appSettings.notificationHour,
    appSettings.notificationMinute,
    appSettings.lowStockAlerts,
    appSettings.lowStockThreshold,
    appSettings.enableSounds,
    appSettings.enableNotificationSounds,
  ]);

  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      if (event.data && event.data.action === "DEEP_LINK") {
        handleNotificationClick(event.data.payload);
        return;
      }

      if (
        event.data &&
        (event.data.type === "TRIGGER_BACKGROUND_CLOUD_SYNC" ||
          event.data.type === "TRIGGER_PERIODIC_CLOUD_SYNC")
      ) {
        void (async () => {
          const freshState = useAppStore.getState();
          const freq = freshState.settings.syncFrequency || "realtime";
          if (
            freq === "manual" ||
            !backgroundSync.isWifiConnectionSatisfied(freshState.settings.wifiOnlySync)
          ) {
            return;
          }
          const [hasPending, diag] = await Promise.all([
            backgroundSync.hasPendingSyncFlag().catch(() => false),
            backgroundSync.getBackgroundSyncDiagnostics().catch(() => null),
          ]);
          const effectiveLastSync = backgroundSync.getEffectiveLastAutoSync(diag?.lastAutoSync);
          const isDue = backgroundSync.isCloudSyncScheduleDue({
            syncFrequency: freq,
            trigger: "sw_trigger",
            hasPending,
            deferredSyncDue: Boolean(diag?.deferredSyncDue),
            lastAutoSync: effectiveLastSync,
          });
          if (!isDue) return;
          const onlineOk = await backgroundSync.verifyOnlineConnectivity(2500);
          if (!onlineOk) return;
          setIsOnline(true);
          void performCloudSync(
            freshState.orders,
            freshState.notes,
            freshState.employees,
            freshState.inventory,
            freshState.expenses,
            freshState.sales,
            freshState.customers,
            freshState.notifications,
            freshState.heldOrders,
            freshState.settings,
            "merge",
            false,
            true
          );
        })();
        return;
      }

      if (event.data && event.data.type === "BACKGROUND_SYNC_COMPLETED" && event.data.timestamp) {
        try {
          const ts = String(event.data.timestamp);
          window.localStorage.setItem("last_auto_sync", ts);
          setLastCloudSyncAt(ts);
        } catch {}
        void (async () => {
          try {
            const synced = await backgroundSync.consumeSyncedCloudPayloadInIDB();
            if (synced?.json) {
              const parsed = JSON.parse(synced.json);
              const cur = useAppStore.getState();
              const merged = storage.mergeDatasets(
                cur.orders,
                cur.notes,
                cur.employees,
                parsed,
                cur.inventory,
                cur.expenses,
                cur.sales,
                cur.customers,
                cur.notifications,
                cur.heldOrders,
                cur.settings,
                cur.galleryItems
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
                setAppSettings(merged.settings);
                storage.saveSettings(merged.settings);
                await db.settings.put(merged.settings, 1).catch(() => {});
              }
              return;
            }
          } catch (e) {
            console.warn("Could not apply background synced payload immediately:", e);
          }
          await loadAllData(true);
          setAppSettings(useAppStore.getState().settings);
        })();
        return;
      }

      if (event.data && event.data.type === "BACKGROUND_SYNC_PROGRESS") {
        const pct = Math.max(0, Math.min(100, Math.round(Number(event.data.progress) || 0)));
        const msg = String(event.data.message || "");
        if (event.data.isManualTest) {
          setSyncProgressState({ progress: pct, message: msg });
          if (event.data.isError) {
            setTransientDriveStatus("error", 3200);
          } else if (!event.data.ongoing && pct >= 100) {
            setTransientDriveStatus("saved", 3000);
          } else if (event.data.ongoing) {
            setTransientDriveStatus("syncing");
          }
        }
        return;
      }

      if (event.data && event.data.type === "SW_NOTIFICATION_ACTION_APPLIED") {
        void loadAllData(true);
        void syncAllScheduledNotifications();
      }
    };

    const handleGoogleAuthSuccess = async () => {
      setIsDriveConnected(true);
      setTimeout(() => {
        setIsAndroidAuthOpen(false);
      }, 1050);
      const freshState = useAppStore.getState();
      let updatedSettings = freshState.settings;
      try {
        const info = await googleDrive.getUserInfo();
        if (info && info.email) {
          updatedSettings = {
            ...freshState.settings,
            googleDriveConnectedUser: {
              name: info.name || "",
              email: info.email,
              picture: info.picture || "",
              connectedAt: new Date().toISOString(),
            },
          };
          await updateSettings(updatedSettings, { preserveLastModified: true });
          setAppSettings(useAppStore.getState().settings);
        }
      } catch {}

      await backgroundSync.registerBackgroundSync(
        updatedSettings.syncFrequency || "realtime",
        Boolean(updatedSettings.wifiOnlySync),
        updatedSettings.showSyncProgressNotification !== false
      );

      const latestBeforeSync = useAppStore.getState();
      void performCloudSync(
        latestBeforeSync.orders,
        latestBeforeSync.notes,
        latestBeforeSync.employees,
        latestBeforeSync.inventory,
        latestBeforeSync.expenses,
        latestBeforeSync.sales,
        latestBeforeSync.customers,
        latestBeforeSync.notifications,
        latestBeforeSync.heldOrders,
        latestBeforeSync.settings,
        "merge",
        true,
        false
      );
      setTimeout(() => {
        void runAutomaticDriveOtaCheckRef.current?.(true);
      }, 1500);
    };

    const flushPendingSyncOnBackground = (isTeardownEvent = false) => {
      const hasInFlightSync = Boolean(syncingRef.current);
      const hasDebouncedEdit = Boolean(syncTimeoutRef.current);
      if (document.visibilityState === "hidden" || hasDebouncedEdit || hasInFlightSync || isTeardownEvent) {
        const freshState = useAppStore.getState();
        const freq = freshState.settings.syncFrequency || "realtime";
        const showOsNotif = freshState.settings.showSyncProgressNotification !== false;
        const wifiOnly = Boolean(freshState.settings.wifiOnlySync);

        if (hasInFlightSync || freq !== "manual") {
          const snapshotJson = JSON.stringify({
            orders: freshState.orders,
            notes: freshState.notes,
            employees: freshState.employees,
            inventory: freshState.inventory,
            expenses: freshState.expenses,
            sales: freshState.sales,
            customers: freshState.customers,
            notifications: freshState.notifications,
            heldOrders: freshState.heldOrders,
            galleryItems: freshState.galleryItems,
            settings: freshState.settings,
            version: 4,
            timestamp: new Date().toISOString(),
          });

          const hasRealtimePendingEdit = freq === "realtime" && hasDebouncedEdit;
          const shouldTakeoverActiveSync =
            hasInFlightSync &&
            (isTeardownEvent || (!Capacitor.isNativePlatform() && !isElectron() && document.visibilityState === "hidden"));

          if (shouldTakeoverActiveSync) {
            void backgroundSync.takeoverActiveSyncOnClose(snapshotJson, wifiOnly, showOsNotif);
            return;
          }

          void backgroundSync.savePendingPayloadToIDB(
            snapshotJson,
            hasRealtimePendingEdit || hasInFlightSync,
            freq,
            false
          );

          if (
            navigator.onLine &&
            backgroundSync.isWifiConnectionSatisfied(wifiOnly)
          ) {
            if (hasRealtimePendingEdit) {
              if (Capacitor.isNativePlatform()) {
                void backgroundSync.triggerBackgroundSyncWorkerNow(snapshotJson, wifiOnly, showOsNotif);
              } else {
                void backgroundSync.triggerServiceWorkerSilentSync(false, snapshotJson);
              }
            } else {
              void backgroundSync.getBackgroundSyncDiagnostics().then((diag) => {
                if (diag?.deferredSyncDue) {
                  if (Capacitor.isNativePlatform()) {
                    void backgroundSync.triggerBackgroundSyncWorkerNow(snapshotJson, wifiOnly, showOsNotif);
                  } else {
                    void backgroundSync.triggerServiceWorkerSilentSync(false, snapshotJson);
                  }
                }
              }).catch(() => {});
            }
          } else if (hasRealtimePendingEdit) {
            void backgroundSync.markSyncDeferredInIDB(
              !navigator.onLine ? "offline" : "waiting-wifi"
            );
          }
        }
      }
    };

    const onVisibilityFlush = () => flushPendingSyncOnBackground(false);
    const onTeardownFlush = () => flushPendingSyncOnBackground(true);

    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.addEventListener("message", handleMessage);
    }
    window.addEventListener("google-auth-success", handleGoogleAuthSuccess);
    window.addEventListener("pagehide", onTeardownFlush);
    window.addEventListener("beforeunload", onTeardownFlush);
    document.addEventListener("visibilitychange", onVisibilityFlush);

    return () => {
      if ("serviceWorker" in navigator) {
        navigator.serviceWorker.removeEventListener("message", handleMessage);
      }
      window.removeEventListener("google-auth-success", handleGoogleAuthSuccess);
      window.removeEventListener("pagehide", onTeardownFlush);
      window.removeEventListener("beforeunload", onTeardownFlush);
      document.removeEventListener("visibilitychange", onVisibilityFlush);
    };
  }, [handleNotificationClick]);

  useEffect(() => {
    const handleInternalAlert = (event: Event) => {
      const alert = (event as CustomEvent<AppNotification>).detail;
      if (!alert || alert.isDeleted || alert.isRead) return;
      setEphemeralNotifications((prev) => {
        const filtered = prev.filter(
          (p) =>
            p.id !== alert.id &&
            !(
              alert.targetId &&
              p.targetId === alert.targetId &&
              p.type === alert.type
            )
        );
        return [alert, ...filtered].slice(0, 5);
      });
    };
    window.addEventListener(INTERNAL_ALERT_EVENT, handleInternalAlert);
    return () =>
      window.removeEventListener(INTERNAL_ALERT_EVENT, handleInternalAlert);
  }, []);

  const generateInAppAlerts = useCallback(
    async (
      ordersList: Order[],
      inventoryList: InventoryItem[],
      notesList: Note[]
    ) => {
      await checkAndTriggerWebNotifications({
        orders: ordersList,
        inventory: inventoryList,
        notes: notesList,
      });
    },
    []
  );

  useEffect(() => {
    generateInAppAlerts(orders, inventory, notes);
    const intervalId = setInterval(() => {
      generateInAppAlerts(orders, inventory, notes);
    }, 60000);
    return () => clearInterval(intervalId);
  }, [orders, inventory, notes, generateInAppAlerts]);

  const performCloudSync = useCallback(
    async (
      currentOrders: Order[],
      currentNotes: Note[],
      currentEmployees: Employee[],
      currentInventory: InventoryItem[],
      currentExpenses: Expense[],
      currentSales: SalesRecord[],
      currentCustomers: Customer[],
      currentNotifications: AppNotification[],
      currentHeldOrders: HeldOrder[],
      currentSettings: AppSettings,
      syncMode: "merge" | "push" = "merge",
      forceRun = false,
      silent = false // NEW PARAMETER
    ) : Promise<boolean> => {
      if (syncingRef.current) {
        if (forceRun) {
          console.log("Cloud sync already in progress; queued manual user sync request.");
          queuedSyncRef.current = true;
          if (!silent) {
            queuedSyncSilentRef.current = false;
            setTransientDriveStatus("syncing");
            triggerSyncStatusDisplay();
          }
          return await new Promise<boolean>((resolve) => {
            queuedSyncWaitersRef.current.push(resolve);
          });
        } else {
          console.log("Cloud sync already in progress, sharing in-flight sync result.");
          return inFlightSyncPromiseRef.current
            ? await inFlightSyncPromiseRef.current
            : false;
        }
      }

      const runSync = async (): Promise<boolean> => {
      const currentGalleryItems = useAppStore.getState().galleryItems;
      const showOsNotif = currentSettings.showSyncProgressNotification !== false;
      const verifiedOnline = await backgroundSync.verifyOnlineConnectivity(2500);
      if (verifiedOnline) {
        setIsOnline(true);
      }
      if (!verifiedOnline) {
        if ((currentSettings.syncFrequency || "realtime") !== "manual") {
          let snapshotJson = JSON.stringify({
            orders: currentOrders,
            notes: currentNotes,
            employees: currentEmployees,
            inventory: currentInventory,
            expenses: currentExpenses,
            sales: currentSales,
            customers: currentCustomers,
            notifications: currentNotifications,
            heldOrders: currentHeldOrders,
            galleryItems: currentGalleryItems,
            settings: currentSettings,
            version: 4,
            timestamp: new Date().toISOString(),
          });
          if (
            currentSettings.enableBackupEncryption &&
            currentSettings.backupEncryptionKey?.trim()
          ) {
            try {
              snapshotJson = await encryptData(
                snapshotJson,
                currentSettings.backupEncryptionKey
              );
            } catch {}
          }
          await backgroundSync.savePendingPayloadToIDB(snapshotJson, true);
          await backgroundSync.markSyncDeferredInIDB("offline");
          if (showOsNotif) {
            void reportSyncProgressOS({
              progress: 0,
              title: "⏳ أندرو • المزامنة السحابية مؤجلة",
              message: "لا يوجد اتصال بالإنترنت — ستبدأ المزامنة تلقائياً فور عودة الشبكة.",
              ongoing: false,
              isDeferred: true,
              showOsNotification: true,
            });
          }
        }
        setSyncProgressState({ progress: 0, message: "" });
        if (!silent) {
          setTransientDriveStatus("offline", 3200);
        } else {
          setDriveSaveStatus((curr) => (curr === "syncing" ? "idle" : curr));
        }
        return false;
      }

      syncingRef.current = true;
      if (!showOsNotif) {
        void backgroundSync.dismissSyncProgressNotifications();
      }
      const pushProgress = (
        progress: number,
        msg: string,
        ongoing = true,
        isError = false,
        isDeferred = false
      ) => {
        const normalized = Math.max(0, Math.min(100, Math.round(progress)));
        setSyncProgressState({ progress: normalized, message: msg });
        if (typeof window !== "undefined") {
          window.dispatchEvent(
            new CustomEvent("andrew-cloud-transfer-progress", {
              detail: {
                active: ongoing,
                progress: normalized,
                message: msg,
                isError,
                isDeferred,
              },
            })
          );
        }
        if (showOsNotif) {
          void reportSyncProgressOS({
            progress: normalized,
            title: isDeferred
              ? "⏳ أندرو • المزامنة السحابية مؤجلة"
              : isError
              ? "⚠️ تعذرت المزامنة السحابية"
              : !ongoing && normalized >= 100
              ? "✨ أندرو • اكتملت المزامنة السحابية"
              : "أندرو • المزامنة السحابية الذكية",
            message: msg,
            ongoing,
            isError,
            isDeferred,
            showOsNotification: true,
          });
        }
      };

      if (!googleDrive.hasToken()) {
        const restored = await Promise.race([
          googleDrive.restoreSession(true),
          new Promise<boolean>((resolve) => setTimeout(() => resolve(false), 12000)),
        ]);
        if (!restored || !googleDrive.hasToken()) {
          const [hasRefreshToken, persistent] = await Promise.all([
            googleDrive.hasRefreshToken(),
            googleDrive.hasPersistentSession(),
          ]);
          if (!hasRefreshToken && !persistent) {
            setIsDriveConnected(false);
            if (!silent) {
              setTransientDriveStatus("not-connected", 3200);
              pushProgress(0, "انتهت صلاحية الجلسة، يرجى إعادة ربط الحساب السحابي.", false, true);
            } else {
              setDriveSaveStatus((curr) => (curr === "syncing" ? "idle" : curr));
              setSyncProgressState({ progress: 0, message: "" });
            }
          } else {
            await backgroundSync.markSyncDeferredInIDB("token_retry");
            if (!silent) {
              setTransientDriveStatus("not-connected", 3500);
              pushProgress(0, "يرجى فتح مركز السحابة لتأكيد تصريح المزامنة.", false, true);
            } else {
              setDriveSaveStatus((curr) => (curr === "syncing" ? "idle" : curr));
              setSyncProgressState({ progress: 0, message: "" });
            }
          }
          syncingRef.current = false;
          return false;
        }
        setIsDriveConnected(true);
      } else {
        setIsDriveConnected(true);
      }

      let didSucceed = false;
      try {
        const SYNC_META_KEY = "andrew_cloud_sync_meta_v1";
        interface CachedCloudSyncMeta {
          fileId?: string;
          modifiedTime?: string;
          size?: string;
          md5Checksum?: string;
          localHash?: string;
          encrypted?: boolean;
          dataSaver?: boolean;
          syncedAt?: number;
        }
        const readSyncMeta = (): CachedCloudSyncMeta | null => {
          try {
            const raw = window.localStorage.getItem(SYNC_META_KEY);
            return raw ? (JSON.parse(raw) as CachedCloudSyncMeta) : null;
          } catch {
            return null;
          }
        };
        const writeSyncMeta = (meta: CachedCloudSyncMeta) => {
          try {
            window.localStorage.setItem(SYNC_META_KEY, JSON.stringify(meta));
          } catch {}
        };

        const latestBeforeCheck = useAppStore.getState();
        const preOrders = latestBeforeCheck.orders.length > 0 || currentOrders.length === 0 ? latestBeforeCheck.orders : currentOrders;
        const preNotes = latestBeforeCheck.notes.length > 0 || currentNotes.length === 0 ? latestBeforeCheck.notes : currentNotes;
        const preEmployees = latestBeforeCheck.employees.length > 0 || currentEmployees.length === 0 ? latestBeforeCheck.employees : currentEmployees;
        const preInventory = latestBeforeCheck.inventory.length > 0 || currentInventory.length === 0 ? latestBeforeCheck.inventory : currentInventory;
        const preExpenses = latestBeforeCheck.expenses.length > 0 || currentExpenses.length === 0 ? latestBeforeCheck.expenses : currentExpenses;
        const preSales = latestBeforeCheck.sales.length > 0 || currentSales.length === 0 ? latestBeforeCheck.sales : currentSales;
        const preCustomers = latestBeforeCheck.customers.length > 0 || currentCustomers.length === 0 ? latestBeforeCheck.customers : currentCustomers;
        const preNotifications = latestBeforeCheck.notifications.length > 0 || currentNotifications.length === 0 ? latestBeforeCheck.notifications : currentNotifications;
        const preHeldOrders = latestBeforeCheck.heldOrders.length > 0 || currentHeldOrders.length === 0 ? latestBeforeCheck.heldOrders : currentHeldOrders;
        const preGalleryItems = latestBeforeCheck.galleryItems.length > 0 || currentGalleryItems.length === 0 ? latestBeforeCheck.galleryItems : currentGalleryItems;
        const preSettings = latestBeforeCheck.settings || currentSettings;

        const isEncryptedNow = Boolean(
          preSettings.enableBackupEncryption && preSettings.backupEncryptionKey?.trim()
        );
        const isDataSaverNow = Boolean(preSettings.enableDataSaver);

        const liveSnapshotBase = {
          orders: preOrders,
          notes: preNotes,
          employees: preEmployees,
          inventory: preInventory,
          expenses: preExpenses,
          sales: preSales,
          customers: preCustomers,
          notifications: preNotifications,
          heldOrders: preHeldOrders,
          galleryItems: preGalleryItems,
          settings: preSettings,
        };
        const liveUploadBase = isDataSaverNow
          ? stripHeavyImagesForDataSaver(liveSnapshotBase)
          : liveSnapshotBase;
        const liveHash = computeSyncContentHash(liveUploadBase);
        const lastMeta = readSyncMeta();

        if (!silent) setTransientDriveStatus("syncing");
        pushProgress(12, "جاري التحقق السريع من وجود تحديثات على السحابة...");
        const remoteMeta = await googleDrive.getBackupFileMeta().catch((err) => {
          if (err?.message === "Token expired") throw err;
          return null;
        });

        const cloudUnchanged = Boolean(
          remoteMeta &&
            lastMeta &&
            remoteMeta.id === lastMeta.fileId &&
            ((remoteMeta.md5Checksum &&
              lastMeta.md5Checksum &&
              remoteMeta.md5Checksum === lastMeta.md5Checksum) ||
              (remoteMeta.modifiedTime &&
                lastMeta.modifiedTime &&
                remoteMeta.modifiedTime === lastMeta.modifiedTime &&
                remoteMeta.size === lastMeta.size))
        );
        const modeFlagsUnchanged = Boolean(
          lastMeta &&
            Boolean(lastMeta.encrypted) === isEncryptedNow &&
            Boolean(lastMeta.dataSaver) === isDataSaverNow
        );
        const localUnchanged = Boolean(lastMeta && liveHash === lastMeta.localHash);

        // Fast path 1: Neither cloud nor local changed -> finish in < 300ms using ~150 bytes!
        if (
          !forceRun &&
          syncMode !== "push" &&
          cloudUnchanged &&
          localUnchanged &&
          modeFlagsUnchanged
        ) {
          const syncNow = Date.now();
          await backgroundSync.markSyncCompletedInIDB(syncNow);
          await backgroundSync.clearSyncDeferredInIDB();
          try {
            const syncNowStr = String(syncNow);
            window.localStorage.setItem("last_auto_sync", syncNowStr);
            setLastCloudSyncAt(syncNowStr);
          } catch {}
          pushProgress(100, "بياناتك محدّثة بالكامل — لا توجد تغييرات لنقلها.", false, false);
          didSucceed = true;
          if (!silent) setTransientDriveStatus("saved", 2200);
          return true;
        }

        let cloudData: any = {};
        let cloudCanonicalHash: string | null = null;
        const canSkipDownload =
          (syncMode === "push" && forceRun) ||
          (cloudUnchanged && modeFlagsUnchanged && syncMode === "merge");

        if (!canSkipDownload) {
          pushProgress(18, "جاري تحميل التحديثات من Google Drive...");
          const cloudDataStr = await googleDrive.getFileFromDrive((pct, stageMsg) => {
            const mapped = Math.max(18, Math.min(48, Math.round(18 + pct * 0.3)));
            pushProgress(mapped, stageMsg || "جاري تحميل النسخة السحابية...");
          }, remoteMeta?.id || null);
          pushProgress(52, "جاري مقارنة ودمج البيانات ثنائياً لحفظ جميع التعديلات...");
          if (cloudDataStr) {
            const trimmedCloudStr = cloudDataStr.trim();
            if (trimmedCloudStr.startsWith("ENC:")) {
              const key = currentSettings.backupEncryptionKey?.trim();
              if (!key) {
                pushProgress(
                  0,
                  "النسخة السحابية مشفرة ولم يتم إدخال مفتاح التشفير في الإعدادات.",
                  false,
                  true
                );
                if (!silent) setDriveSaveStatus("error");
                syncingRef.current = false;
                return false;
              }
              try {
                const decrypted = await decryptData(trimmedCloudStr, key);
                cloudData = JSON.parse(decrypted);
              } catch (e) {
                console.error("Failed to decrypt encrypted cloud backup", e);
                pushProgress(
                  0,
                  "تعذر فك تشفير النسخة السحابية بمفتاح التشفير الحالي.",
                  false,
                  true
                );
                if (!silent) setDriveSaveStatus("error");
                syncingRef.current = false;
                return false;
              }
            } else {
              try {
                cloudData = JSON.parse(trimmedCloudStr);
                cloudCanonicalHash = computeSyncContentHash(cloudData);
              } catch (e) {
                console.error("Error parsing cloud data", e);
              }
            }
          }
        } else {
          pushProgress(52, "السحابة مطابقة لآخر نسخة — جاري رفع تعديلاتك الجديدة فقط...");
        }

        const latestStore = useAppStore.getState();
        const liveOrders = latestStore.orders.length > 0 || currentOrders.length === 0 ? latestStore.orders : currentOrders;
        const liveNotes = latestStore.notes.length > 0 || currentNotes.length === 0 ? latestStore.notes : currentNotes;
        const liveEmployees = latestStore.employees.length > 0 || currentEmployees.length === 0 ? latestStore.employees : currentEmployees;
        const liveInventory = latestStore.inventory.length > 0 || currentInventory.length === 0 ? latestStore.inventory : currentInventory;
        const liveExpenses = latestStore.expenses.length > 0 || currentExpenses.length === 0 ? latestStore.expenses : currentExpenses;
        const liveSales = latestStore.sales.length > 0 || currentSales.length === 0 ? latestStore.sales : currentSales;
        const liveCustomers = latestStore.customers.length > 0 || currentCustomers.length === 0 ? latestStore.customers : currentCustomers;
        const liveNotifications = latestStore.notifications.length > 0 || currentNotifications.length === 0 ? latestStore.notifications : currentNotifications;
        const liveHeldOrders = latestStore.heldOrders.length > 0 || currentHeldOrders.length === 0 ? latestStore.heldOrders : currentHeldOrders;
        const liveGalleryItems = latestStore.galleryItems.length > 0 || currentGalleryItems.length === 0 ? latestStore.galleryItems : currentGalleryItems;
        const liveSettings = latestStore.settings || currentSettings;

        const merged = canSkipDownload
          ? {
              orders: liveOrders,
              notes: liveNotes,
              employees: liveEmployees,
              inventory: liveInventory,
              expenses: liveExpenses,
              sales: liveSales,
              customers: liveCustomers,
              notifications: liveNotifications,
              heldOrders: liveHeldOrders,
              galleryItems: liveGalleryItems,
              settings: liveSettings,
            }
          : storage.mergeDatasets(
              liveOrders,
              liveNotes,
              liveEmployees,
              cloudData,
              liveInventory,
              liveExpenses,
              liveSales,
              liveCustomers,
              liveNotifications,
              liveHeldOrders,
              liveSettings,
              liveGalleryItems
            );

        const rawMergedHash = computeSyncContentHash(merged);
        const rawLiveHash = computeSyncContentHash({
          orders: liveOrders,
          notes: liveNotes,
          employees: liveEmployees,
          inventory: liveInventory,
          expenses: liveExpenses,
          sales: liveSales,
          customers: liveCustomers,
          notifications: liveNotifications,
          heldOrders: liveHeldOrders,
          galleryItems: liveGalleryItems,
          settings: liveSettings,
        });
        const isDifferent = !canSkipDownload && rawMergedHash !== rawLiveHash;

        if (isDifferent) {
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
          ]);
          if (merged.settings) {
            setAppSettings(merged.settings);
            storage.saveSettings(merged.settings);
            await db.settings.put(merged.settings, 1).catch(() => {});
          }
          generateInAppAlerts(merged.orders, merged.inventory, merged.notes);
        }

        const effectiveUploadObj = isDataSaverNow
          ? stripHeavyImagesForDataSaver(merged)
          : merged;
        const uploadCanonicalHash = isDataSaverNow
          ? computeSyncContentHash(effectiveUploadObj)
          : rawMergedHash;

        // Fast path 2: Cloud was already identical to the merged result (pull-only update) -> skip re-upload!
        if (
          !forceRun &&
          syncMode !== "push" &&
          !canSkipDownload &&
          cloudCanonicalHash !== null &&
          cloudCanonicalHash === uploadCanonicalHash &&
          remoteMeta &&
          modeFlagsUnchanged
        ) {
          const syncNow = Date.now();
          writeSyncMeta({
            fileId: remoteMeta.id,
            modifiedTime: remoteMeta.modifiedTime,
            size: remoteMeta.size,
            md5Checksum: remoteMeta.md5Checksum,
            localHash: uploadCanonicalHash,
            encrypted: isEncryptedNow,
            dataSaver: isDataSaverNow,
            syncedAt: syncNow,
          });
          await backgroundSync.markSyncCompletedInIDB(syncNow);
          await backgroundSync.clearSyncDeferredInIDB();
          try {
            const syncNowStr = String(syncNow);
            window.localStorage.setItem("last_auto_sync", syncNowStr);
            setLastCloudSyncAt(syncNowStr);
          } catch {}
          pushProgress(100, "تم استلام أحدث البيانات بنجاح بدون إعادة رفع.", false, false);
          didSucceed = true;
          if (!silent) setTransientDriveStatus("saved", 2500);
          return true;
        }

        const fullData = JSON.stringify({
          ...effectiveUploadObj,
          version: 4,
          timestamp: new Date(),
        });
        const uploadPayload = isEncryptedNow
          ? await encryptData(fullData, currentSettings.backupEncryptionKey!)
          : fullData;

        if (navigator.onLine) {
          const kbSize = Math.max(1, Math.round(uploadPayload.length / 1024));
          pushProgress(
            64,
            `جاري رفع التحديثات إلى Google Drive (${kbSize >= 1024 ? (kbSize / 1024).toFixed(1) + " MB" : kbSize + " KB"})...`
          );
          const uploadedFileId = await googleDrive.uploadFileToDrive(
            uploadPayload,
            undefined,
            (pct, stageMsg) => {
              const mapped = Math.max(64, Math.min(98, Math.round(64 + pct * 0.34)));
              pushProgress(mapped, stageMsg || "جاري رفع النسخة السحابية...");
            },
            remoteMeta?.id || lastMeta?.fileId || null
          );
          const syncNow = Date.now();
          const freshMeta = await googleDrive.getBackupFileMeta().catch(() => null);
          writeSyncMeta({
            fileId: freshMeta?.id || uploadedFileId || remoteMeta?.id || lastMeta?.fileId,
            modifiedTime: freshMeta?.modifiedTime,
            size: freshMeta?.size,
            md5Checksum: freshMeta?.md5Checksum,
            localHash: uploadCanonicalHash,
            encrypted: isEncryptedNow,
            dataSaver: isDataSaverNow,
            syncedAt: syncNow,
          });
          await backgroundSync.markSyncCompletedInIDB(syncNow, uploadPayload);
          await backgroundSync.clearSyncDeferredInIDB();
          try {
            const syncNowStr = String(syncNow);
            window.localStorage.setItem("last_auto_sync", syncNowStr);
            setLastCloudSyncAt(syncNowStr);
          } catch {}
          if (!silent) {
            googleDrive
              .listBackups()
              .then((files) => setCloudFiles(files || []))
              .catch(() => {});
          }
          pushProgress(100, "تمت مزامنة وحفظ جميع بياناتك بنجاح.", false, false);
          didSucceed = true;
          if (!silent) {
            setTransientDriveStatus("saved", 3000);
          }
        } else {
          await backgroundSync.savePendingPayloadToIDB(uploadPayload, true);
          await backgroundSync.markSyncDeferredInIDB("offline");
          pushProgress(
            0,
            "تم تأجيل الرفع بسبب انقطاع الشبكة — سيتم الاستكمال تلقائياً عند عودة الإنترنت.",
            false,
            false,
            true
          );
          if (!silent) setTransientDriveStatus("offline", 3200);
        }
      } catch (e: any) {
        const errMsgLower = String(e?.message || "").toLowerCase();
        const isFetchError =
          !navigator.onLine ||
          e?.message === "Failed to fetch" ||
          e?.name === "TypeError" ||
          e?.name === "AbortError" ||
          errMsgLower.includes("network") ||
          errMsgLower.includes("timeout") ||
          errMsgLower.includes("aborted");
        const isAuthError =
          e?.message === "Token expired" ||
          e?.message === "AUTH_REQUIRED" ||
          errMsgLower.includes("no access token") ||
          errMsgLower.includes("unauthorized") ||
          errMsgLower.includes("invalid_grant");

        if (!isAuthError && !isFetchError) {
          console.error("Cloud Sync Error", e);
        }

        if (isFetchError) {
          const pendingJson = JSON.stringify({
            orders: currentOrders,
            notes: currentNotes,
            employees: currentEmployees,
            inventory: currentInventory,
            expenses: currentExpenses,
            sales: currentSales,
            customers: currentCustomers,
            notifications: currentNotifications,
            heldOrders: currentHeldOrders,
            galleryItems: currentGalleryItems,
            settings: currentSettings,
            version: 4,
            timestamp: new Date().toISOString(),
          });
          await backgroundSync.savePendingPayloadToIDB(pendingJson, true);
          await backgroundSync.markSyncDeferredInIDB(
            !navigator.onLine ? "offline" : "network-retry"
          );
          pushProgress(
            0,
            !navigator.onLine
              ? "انقطع الإنترنت أثناء المزامنة — تم تأجيلها وستكتمل تلقائياً فور عودة الشبكة."
              : "الشبكة ضعيفة أو بطيئة — تم حفظ التغييرات في طابور الاستئناف لإعادة المحاولة تلقائياً.",
            false,
            false,
            true
          );
          if (!silent) {
            if (!navigator.onLine) {
              setTransientDriveStatus("offline", 3200);
            } else {
              setTransientDriveStatus("idle");
            }
          }
        } else if (isAuthError) {
          const [hasRefreshToken, persistent] = await Promise.all([
            googleDrive.hasRefreshToken(),
            googleDrive.hasPersistentSession(),
          ]);
          if (!hasRefreshToken && !persistent) {
            setIsDriveConnected(false);
            if (!silent) setTransientDriveStatus("not-connected", 3200);
            pushProgress(0, "انتهت صلاحية الجلسة، يرجى إعادة ربط الحساب السحابي.", false, true);
          } else {
            await backgroundSync.markSyncDeferredInIDB("token-refresh");
            pushProgress(
              0,
              "جاري تجديد تصريح الجلسة بصمت — ستُستكمل المزامنة تلقائياً.",
              false,
              false,
              true
            );
            if (!silent) setTransientDriveStatus("idle");
          }
        } else {
          if (!silent) setTransientDriveStatus("error", 3200);
          pushProgress(0, "حدث خطأ مؤقت أثناء المزامنة مع السحابة.", false, true);
        }
      } finally {
        syncingRef.current = false;
        inFlightSyncPromiseRef.current = null;
        if (!didSucceed) {
          setSyncProgressState({ progress: 0, message: "" });
          setDriveSaveStatus((curr) => (curr === "syncing" || curr === "pending" ? "idle" : curr));
        }
        if (queuedSyncRef.current) {
          queuedSyncRef.current = false;
          const queuedSilent = queuedSyncSilentRef.current;
          queuedSyncSilentRef.current = true;
          const waiters = queuedSyncWaitersRef.current.splice(0);
          setTimeout(() => {
            const freshState = useAppStore.getState();
            void performCloudSync(
              freshState.orders,
              freshState.notes,
              freshState.employees,
              freshState.inventory,
              freshState.expenses,
              freshState.sales,
              freshState.customers,
              freshState.notifications,
              freshState.heldOrders,
              freshState.settings,
              "merge",
              true,
              queuedSilent
            ).then((res) => {
              waiters.forEach((resolve) => resolve(res));
            });
          }, 80);
        }
      }
      return didSucceed;
      };

      const p = runSync();
      inFlightSyncPromiseRef.current = p;
      return await p;
    },
    []
  );

  const handleDataChange = useCallback(
    async (
      newOrders: Order[],
      newNotes: Note[],
      newEmployees: Employee[],
      newInventory: InventoryItem[] = inventory,
      newExpenses: Expense[] = expenses,
      newSales: SalesRecord[] = sales,
      newCustomers: Customer[] = customers,
      newNotifications: AppNotification[] = notifications,
      newHeldOrders: HeldOrder[] = heldOrders,
      newSettings: AppSettings = settings,
      skipCloud = false,
      newGalleryItems: GalleryItem[] = galleryItems
    ) => {
      const prevState = useAppStore.getState();

      // Prevent overwriting fresh background-generated notifications with closure-stale notifications array
      const finalNotifications =
        newNotifications === notifications
          ? prevState.notifications
          : newNotifications;

      const finalGalleryItems =
        newGalleryItems === galleryItems
          ? prevState.galleryItems
          : newGalleryItems;

      useAppStore.setState({
        orders: newOrders,
        notes: newNotes,
        employees: newEmployees,
        inventory: newInventory,
        expenses: newExpenses,
        sales: newSales,
        customers: newCustomers,
        notifications: finalNotifications,
        heldOrders: newHeldOrders,
        settings: newSettings,
        galleryItems: finalGalleryItems,
      });

      // Only wipe & rewrite IndexedDB tables whose array reference actually changed
      const saveTasks: Promise<any>[] = [];
      if (newOrders !== prevState.orders) saveTasks.push(storage.saveOrders(newOrders));
      if (newNotes !== prevState.notes) saveTasks.push(storage.saveNotes(newNotes));
      if (newEmployees !== prevState.employees) saveTasks.push(storage.saveEmployees(newEmployees));
      if (newInventory !== prevState.inventory) saveTasks.push(storage.saveInventory(newInventory));
      if (newExpenses !== prevState.expenses) saveTasks.push(storage.saveExpenses(newExpenses));
      if (newSales !== prevState.sales) saveTasks.push(storage.saveSales(newSales));
      if (newCustomers !== prevState.customers) saveTasks.push(storage.saveCustomers(newCustomers));
      if (finalNotifications !== prevState.notifications) {
        saveTasks.push(storage.saveNotifications(finalNotifications));
      }
      if (newHeldOrders !== prevState.heldOrders) saveTasks.push(storage.saveHeldOrders(newHeldOrders));
      if (finalGalleryItems !== prevState.galleryItems) {
        saveTasks.push(storage.saveGalleryItems(finalGalleryItems));
      }
      if (newSettings !== prevState.settings) {
        saveTasks.push(Promise.resolve(storage.saveSettings(newSettings)));
      }
      if (saveTasks.length > 0) {
        await Promise.all(saveTasks);
      }

      generateInAppAlerts(newOrders, newInventory, newNotes);
      if (liveFileConnected)
        liveBackup.saveToLiveFile(
          newOrders,
          newNotes,
          newEmployees,
          newInventory,
          finalGalleryItems
        );

      if (isDriveConnected && !skipCloud) {
        const freq = newSettings.syncFrequency || 'realtime';
        const showProgressNotif = newSettings.showSyncProgressNotification !== false;
        const persistSnapshot = () => {
          const basePayload = {
            orders: newOrders,
            notes: newNotes,
            employees: newEmployees,
            inventory: newInventory,
            expenses: newExpenses,
            sales: newSales,
            customers: newCustomers,
            notifications: finalNotifications,
            heldOrders: newHeldOrders,
            galleryItems: finalGalleryItems,
            settings: newSettings,
          };
          const compactPayload = newSettings.enableDataSaver
            ? stripHeavyImagesForDataSaver(basePayload)
            : basePayload;
          const snapshotJson = JSON.stringify({
            ...compactPayload,
            version: 4,
            timestamp: new Date().toISOString(),
          });
          const shouldMarkPending = freq === 'realtime';
          void backgroundSync.savePendingPayloadToIDB(snapshotJson, shouldMarkPending, freq);
        };

        if (isOnline && freq === 'realtime' && backgroundSync.isWifiConnectionSatisfied(newSettings.wifiOnlySync)) {
          if (syncTimeoutRef.current) {
            clearTimeout(syncTimeoutRef.current);
          }
          syncTimeoutRef.current = setTimeout(() => {
            persistSnapshot();
            void backgroundSync.registerBackgroundSync(freq, Boolean(newSettings.wifiOnlySync), showProgressNotif);
            performCloudSync(
              newOrders,
              newNotes,
              newEmployees,
              newInventory,
              newExpenses,
              newSales,
              newCustomers,
              finalNotifications,
              newHeldOrders,
              newSettings,
              "merge",
              false,
              true
            );
          }, 12000);
        } else if (freq !== 'manual') {
          setTimeout(() => {
            persistSnapshot();
            void backgroundSync.registerBackgroundSync(freq, Boolean(newSettings.wifiOnlySync), showProgressNotif);
          }, 80);
        }
      }

      // Sync OS level background local notifications when data changes
      syncAllScheduledNotifications();
    },
    [
      liveFileConnected,
      isDriveConnected,
      isOnline,
      inventory,
      expenses,
      sales,
      customers,
      notifications,
      heldOrders,
      settings,
      galleryItems,
      generateInAppAlerts,
    ]
  );

  // Trigger sequential one-by-one permissions wizard when installed on Android, iOS, or Web PWA
  useEffect(() => {
    const onAppInstalled = () => {
      try {
        localStorage.removeItem(SEQUENTIAL_PERMISSIONS_COMPLETED_KEY);
      } catch {}
      setTimeout(() => {
        setSequentialPermsState({ isOpen: true, autoStart: false });
      }, 400);
    };
    window.addEventListener("appinstalled", onAppInstalled);
    return () => window.removeEventListener("appinstalled", onAppInstalled);
  }, []);

  useEffect(() => {
    if (showWelcome || isLocked || sequentialPermsOpenRef.current) return;
    const isStandaloneOrNative =
      Capacitor.isNativePlatform() ||
      window.matchMedia("(display-mode: standalone)").matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true;
    if (!isStandaloneOrNative) return;
    if (localStorage.getItem(SEQUENTIAL_PERMISSIONS_COMPLETED_KEY) === "true") {
      return;
    }

    let cancelled = false;
    const timer = setTimeout(async () => {
      if (cancelled || sequentialPermsOpenRef.current) return;
      const pending = await getSequentialInstallPermissionQueue({
        includeAlreadyGranted: false,
        includeHardwarePickers: false,
      }).catch(() => []);
      if (
        cancelled ||
        sequentialPermsOpenRef.current ||
        localStorage.getItem(SEQUENTIAL_PERMISSIONS_COMPLETED_KEY) === "true"
      ) {
        return;
      }
      if (pending.length > 0) {
        // On Native APK we can auto-advance immediately; on iOS/Web standalone PWA, present 1-tap start
        // so Safari/Chrome honors user gesture activation for Notification & Camera prompts.
        setSequentialPermsState((prev) =>
          prev.isOpen
            ? prev
            : {
                isOpen: true,
                autoStart: Capacitor.isNativePlatform(),
              }
        );
      } else {
        try {
          localStorage.setItem(SEQUENTIAL_PERMISSIONS_COMPLETED_KEY, "true");
        } catch {}
      }
    }, 900);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [showWelcome, isLocked]);

  useEffect(() => {
    const initApp = async () => {
      try {
        if ("wakeLock" in navigator) {
          try {
            let wakeLock: any = null;
            const requestWakeLock = async () => {
              try {
                wakeLock = await (navigator as any).wakeLock.request("screen");
                console.log("App Wake Lock is active");
              } catch (err) {
                console.warn("Wake Lock failed", err);
              }
            };

            await requestWakeLock();

            document.addEventListener("visibilitychange", async () => {
              if (wakeLock !== null && document.visibilityState === "visible") {
                await requestWakeLock();
              }
            });
          } catch (err) {
            console.warn("Wake Lock not supported or failed", err);
          }
        }
      } catch (e) {
        console.warn("Initial WakeLock setup notice", e);
      }

      await loadAllData();

      // Auto convert old native image URLs to portable base64 strings so they can sync to Computer
      if (Capacitor.isNativePlatform()) {
        const state = useAppStore.getState();
        migrateLocalImagesToBase64(
          state.orders,
          state.notes,
          state.expenses,
          (updated) => {
            handleDataChange(
              updated.orders || state.orders,
              updated.notes || state.notes,
              state.employees,
              state.inventory,
              updated.expenses || state.expenses,
              state.sales,
              state.customers,
              state.notifications
            );
          }
        ).catch((err) =>
          console.error("Historical local image migration failed", err)
        );
      }

      const {
        orders,
        inventory,
        notes,
        employees,
        expenses,
        sales,
        customers,
        notifications,
        heldOrders: loadedHeldOrders,
        settings: loadedSettings,
      } = useAppStore.getState();
      let finalSettings = loadedSettings;
      if (typeof window !== "undefined" && window.location.origin) {
        const origin = window.location.origin;
        if (
          origin.startsWith("http") &&
          !origin.includes("localhost") &&
          !finalSettings.googleDriveProxyUrl
        ) {
          finalSettings = { ...finalSettings, googleDriveProxyUrl: origin };
          await updateSettings(finalSettings, { preserveLastModified: true });
          finalSettings = useAppStore.getState().settings;
        }
      }
      setAppSettings(finalSettings);
      generateInAppAlerts(orders, inventory, notes);
      googleDrive.setConfig(
        finalSettings.googleDriveClientId || "",
        finalSettings.googleDriveApiKey || "",
        finalSettings.googleDriveClientSecret || "",
        finalSettings.googleDriveRedirectUri || "",
        finalSettings.googleDriveProxyUrl || ""
      );

      let finalConnected = false;
      const currentUrl = window.location.href;
      if (
        currentUrl.includes("code=") ||
        currentUrl.includes("access_token=")
      ) {
        console.log(
          "Detected OAuth redirect params in URL on startup. Handling automatically."
        );
        const exchangeSuccess = await googleDrive.handleManualUrlToken(
          currentUrl
        );
        if (exchangeSuccess) {
          finalConnected = true;
          setIsDriveConnected(true);
          try {
            window.history.replaceState(
              {},
              document.title,
              window.location.pathname
            );
          } catch (e) {}
          const stAtOAuth = useAppStore.getState();
          await performCloudSync(
            stAtOAuth.orders,
            stAtOAuth.notes,
            stAtOAuth.employees,
            stAtOAuth.inventory,
            stAtOAuth.expenses,
            stAtOAuth.sales,
            stAtOAuth.customers,
            stAtOAuth.notifications,
            stAtOAuth.heldOrders,
            stAtOAuth.settings,
            "merge",
            true,
            false
          );
          showDialog({
            title: "نجاح الربط السحابي",
            message:
              `تطبيق ${appSettings.appName || "أندرو"} متصل سحابياً بـ Google Drive الآن! تم مزامنة البيانات تلقائياً بنجاح.`,
            variant: "success",
          });
        }
      }

      const hasTokenAvailable =
        finalConnected || (await googleDrive.restoreSession());
      if (hasTokenAvailable) {
        setIsDriveConnected(true);
        if (typeof navigator === "undefined" || navigator.onLine !== false) {
          googleDrive
            .listBackups()
            .then((files) => setCloudFiles(files || []))
            .catch(() => {});
        }
        let settingsToSync = useAppStore.getState().settings;
        if (!settingsToSync.googleDriveConnectedUser?.email) {
          try {
            const info = await googleDrive.getUserInfo();
            if (info && info.email) {
              const updated = {
                ...settingsToSync,
                googleDriveConnectedUser: {
                  name: info.name || "",
                  email: info.email,
                  picture: info.picture || "",
                  connectedAt: new Date().toISOString(),
                },
              };
              await updateSettings(updated, { preserveLastModified: true });
              const latestSet = useAppStore.getState().settings;
              setAppSettings(latestSet);
              settingsToSync = latestSet;
            }
          } catch (e) {
            console.error("Auto-fetch user info failed", e);
          }
        }
        await backgroundSync.registerBackgroundSync(
          settingsToSync.syncFrequency || "realtime",
          Boolean(settingsToSync.wifiOnlySync),
          settingsToSync.showSyncProgressNotification !== false
        );

        const stBeforeSync = useAppStore.getState();
        const startupSnapshotJson = JSON.stringify({
          orders: stBeforeSync.orders,
          notes: stBeforeSync.notes,
          employees: stBeforeSync.employees,
          inventory: stBeforeSync.inventory,
          expenses: stBeforeSync.expenses,
          sales: stBeforeSync.sales,
          customers: stBeforeSync.customers,
          notifications: stBeforeSync.notifications,
          heldOrders: stBeforeSync.heldOrders ?? loadedHeldOrders,
          galleryItems: stBeforeSync.galleryItems,
          settings: settingsToSync,
          version: 4,
          timestamp: new Date().toISOString(),
        });
        void backgroundSync.savePendingPayloadToIDB(startupSnapshotJson, false);

        const startupFreq = settingsToSync.syncFrequency || "realtime";
        if (!finalConnected && !startupSyncEvaluatedRef.current && startupFreq !== "manual") {
          startupSyncEvaluatedRef.current = true;
          const [hasPending, diag] = await Promise.all([
            backgroundSync.hasPendingSyncFlag().catch(() => false),
            backgroundSync.getBackgroundSyncDiagnostics().catch(() => null),
          ]);
          const wasDeferred = Boolean(diag?.deferredSyncDue);
          const effectiveLastSync = backgroundSync.getEffectiveLastAutoSync(diag?.lastAutoSync);
          const shouldLaunchSync = backgroundSync.isCloudSyncScheduleDue({
            syncFrequency: startupFreq,
            trigger: "startup",
            hasPending,
            deferredSyncDue: wasDeferred,
            lastAutoSync: effectiveLastSync,
          });

          if (shouldLaunchSync) {
            const wifiOk = backgroundSync.isWifiConnectionSatisfied(settingsToSync.wifiOnlySync);
            const onlineOk = await backgroundSync.verifyOnlineConnectivity(2500);
            if (onlineOk) {
              setIsOnline(true);
            }
            if (onlineOk && wifiOk) {
              performCloudSync(
                stBeforeSync.orders,
                stBeforeSync.notes,
                stBeforeSync.employees,
                stBeforeSync.inventory,
                stBeforeSync.expenses,
                stBeforeSync.sales,
                stBeforeSync.customers,
                stBeforeSync.notifications,
                stBeforeSync.heldOrders ?? loadedHeldOrders,
                settingsToSync,
                "merge",
                wasDeferred || (startupFreq === "realtime" && hasPending),
                true
              );
            } else {
              await backgroundSync.markSyncDeferredInIDB(!onlineOk ? "offline" : "waiting-wifi");
            }
          }
        }
      } else {
        const health = await googleDrive.getSessionHealth().catch(() => null);
        if (health?.connected || health?.hasRefreshToken) {
          setIsDriveConnected(true);
        } else if (health?.needsReconnect || health?.sessionState === "disconnected") {
          setIsDriveConnected(false);
        }
      }
      if (Capacitor.isNativePlatform()) {
        try {
          await StatusBar.setStyle({ style: Style.Dark });
          // Enable immersive fullscreen webview stretching under the status bar
          await StatusBar.setOverlaysWebView({ overlay: true });
          if (Capacitor.getPlatform() === "android") {
            await StatusBar.setBackgroundColor({ color: "#00000000" });
          }
        } catch (statusError) {
          console.warn("Could not set status bar styling:", statusError);
          if (Capacitor.getPlatform() === "android") {
            try {
              await StatusBar.setBackgroundColor({ color: "#0f172a" });
            } catch (_) {}
          }
        }
      }
    };
    initApp();
  }, []);


  // Keep document title and dynamic branding in sync with appName
  useEffect(() => {
    const currentName = appSettings.appName?.trim() || "أندرو";
    document.title = currentName;
  }, [appSettings.appName]);

  const handleInventoryChange = (newInventory: InventoryItem[]) => {
    const deletedItemIds = newInventory
      .filter(ni => ni.isDeleted && !inventory.find(i => i.id === ni.id)?.isDeleted)
      .map(ni => ni.id);

    let updatedNotifications = notifications;
    if (deletedItemIds.length > 0) {
      updatedNotifications = notifications.map(n => 
        (n.targetId && deletedItemIds.includes(n.targetId)) ? { ...n, isDeleted: true, lastModified: new Date().toISOString() } : n
      );
    }

    handleDataChange(
      orders,
      notes,
      employees,
      newInventory,
      expenses,
      sales,
      customers,
      updatedNotifications
    );
  };
  const handleSaveHeldOrders = (newHeldOrders: HeldOrder[]) =>
    handleDataChange(
      orders,
      notes,
      employees,
      inventory,
      expenses,
      sales,
      customers,
      notifications,
      newHeldOrders
    );
  const handleExpensesChange = (newExpenses: Expense[]) =>
    handleDataChange(
      orders,
      notes,
      employees,
      inventory,
      newExpenses,
      sales,
      customers,
      notifications
    );
  const handleSalesChange = (newSales: SalesRecord[]) =>
    handleDataChange(
      orders,
      notes,
      employees,
      inventory,
      expenses,
      newSales,
      customers,
      notifications
    );
  const handleTransaction = (
    newInventory: InventoryItem[],
    newSales: SalesRecord[]
  ) =>
    handleDataChange(
      orders,
      notes,
      employees,
      newInventory,
      expenses,
      newSales,
      customers,
      notifications
    );
  const handleSaveSettings = async (newSettings: AppSettings) => {
    await updateSettings(newSettings);
    const settingsWithTime = useAppStore.getState().settings;
    setAppSettings(settingsWithTime);
    googleDrive.setConfig(
      settingsWithTime.googleDriveClientId || "",
      settingsWithTime.googleDriveApiKey || "",
      settingsWithTime.googleDriveClientSecret || "",
      settingsWithTime.googleDriveRedirectUri || "",
      settingsWithTime.googleDriveProxyUrl || ""
    );
    handleDataChange(
      orders,
      notes,
      employees,
      inventory,
      expenses,
      sales,
      customers,
      notifications,
      heldOrders,
      settingsWithTime
    );
    void backgroundSync.registerBackgroundSync(
      settingsWithTime.syncFrequency || "realtime",
      Boolean(settingsWithTime.wifiOnlySync),
      settingsWithTime.showSyncProgressNotification !== false
    );
    setIsSettingsOpen(false);
    generateInAppAlerts(orders, inventory, notes);
    await syncAllScheduledNotifications();
  };
  const handleInstantSaveSettings = async (newSettings: AppSettings) => {
    await updateSettings(newSettings);
    const settingsWithTime = useAppStore.getState().settings;
    setAppSettings(settingsWithTime);
    googleDrive.setConfig(
      settingsWithTime.googleDriveClientId || "",
      settingsWithTime.googleDriveApiKey || "",
      settingsWithTime.googleDriveClientSecret || "",
      settingsWithTime.googleDriveRedirectUri || "",
      settingsWithTime.googleDriveProxyUrl || ""
    );
    handleDataChange(
      orders,
      notes,
      employees,
      inventory,
      expenses,
      sales,
      customers,
      notifications,
      heldOrders,
      settingsWithTime
    );
    void backgroundSync.registerBackgroundSync(
      settingsWithTime.syncFrequency || "realtime",
      Boolean(settingsWithTime.wifiOnlySync),
      settingsWithTime.showSyncProgressNotification !== false
    );
    generateInAppAlerts(orders, inventory, notes);
    void syncAllScheduledNotifications();
  };
  const handleSaveNote = (note: Note) => {
    const normalizedNote: Note = {
      ...note,
      lastModified: note.lastModified || new Date().toISOString(),
      isDeleted: note.isDeleted ?? false,
    };
    let newNotes = [...notes];
    const index = newNotes.findIndex((n) => n.id === normalizedNote.id);
    if (index >= 0) newNotes[index] = normalizedNote;
    else newNotes = [normalizedNote, ...newNotes];
    const prevNote = index >= 0 ? notes[index] : undefined;
    const reminderChanged =
      !normalizedNote.reminderDate ||
      (prevNote && prevNote.reminderDate !== normalizedNote.reminderDate);
    let nextNotifications = notifications;
    if (reminderChanged) {
      nextNotifications = notifications.map((n) =>
        n.type === "note" && n.targetId === normalizedNote.id && !n.isDeleted
          ? { ...n, isRead: true, isDeleted: true, lastModified: normalizedNote.lastModified }
          : n
      );
    }
    handleDataChange(
      orders,
      newNotes,
      employees,
      inventory,
      expenses,
      sales,
      customers,
      nextNotifications
    );
    if (reminderChanged) {
      void clearAlertCooldownsForTarget("note", normalizedNote.id).then(() =>
        syncAllScheduledNotifications()
      );
    } else {
      void syncAllScheduledNotifications();
    }
  };
  const handleDeleteNote = (id: string) => {
    const nowIso = new Date().toISOString();
    const newNotes = notes.map((n) =>
      n.id === id
        ? { ...n, isDeleted: true, lastModified: nowIso }
        : n
    );
    const updatedNotifications = notifications.map((n) =>
      n.targetId === id
        ? { ...n, isDeleted: true, lastModified: nowIso }
        : n
    );
    handleDataChange(
      orders,
      newNotes,
      employees,
      inventory,
      expenses,
      sales,
      customers,
      updatedNotifications
    );
    void clearAlertCooldownsForTarget("note", id).then(() =>
      syncAllScheduledNotifications()
    );
  };
  const handleSaveEmployees = (newEmployees: Employee[]) => {
    handleDataChange(
      orders,
      notes,
      newEmployees,
      inventory,
      expenses,
      sales,
      customers,
      notifications
    );
  };
  const handleAddCustomer = (newCustomer: Customer) => {
    handleDataChange(
      orders,
      notes,
      employees,
      inventory,
      expenses,
      sales,
      [newCustomer, ...customers],
      notifications
    );
    showDialog({
      title: "تم",
      message: "تم إضافة العميل بنجاح.",
      variant: "success",
    });
  };
  const handleDeleteCustomer = (id: string) => {
    const customerToDelete = customers.find((c) => c.id === id);
    if (!customerToDelete) return;
    const updatedCustomers = customers.map((c) =>
      c.id === id
        ? { ...c, isDeleted: true, lastModified: new Date().toISOString() }
        : c
    );
    const customerOrderIds = new Set<string>();
    const updatedOrders = orders.map((o) => {
      const phoneMatch =
        customerToDelete.phone && o.phone === customerToDelete.phone;
      const nameMatch = o.customerName === customerToDelete.name;
      if (phoneMatch || nameMatch) {
        customerOrderIds.add(o.id);
        return {
          ...o,
          isDeleted: true,
          lastModified: new Date().toISOString(),
        };
      }
      return o;
    });
    const updatedSales = sales.map((s) => {
      const phoneMatch =
        customerToDelete.phone && s.customerPhone === customerToDelete.phone;
      const nameMatch = s.customerName === customerToDelete.name;
      if (phoneMatch || nameMatch)
        return {
          ...s,
          isDeleted: true,
          lastModified: new Date().toISOString(),
        };
      return s;
    });
    const idsToDelete = new Set(Array.from(customerOrderIds));
    idsToDelete.add(id);
    const updatedNotifications = notifications.map((n) =>
      n.targetId && idsToDelete.has(n.targetId)
        ? { ...n, isDeleted: true, lastModified: new Date().toISOString() }
        : n
    );
    const updatedNotes = notes.map((n) =>
      n.title === customerToDelete.name
        ? { ...n, isDeleted: true, lastModified: new Date().toISOString() }
        : n
    );
    handleDataChange(
      updatedOrders,
      updatedNotes,
      employees,
      inventory,
      expenses,
      updatedSales,
      updatedCustomers,
      updatedNotifications
    );
  };
  const confirmDelete = (orderId: string) => {
    const nowIso = new Date().toISOString();
    const orderToDelete = orders.find((o) => o.id === orderId);
    let updatedInventory = [...inventory];
    if (
      orderToDelete &&
      orderToDelete.attachedItems &&
      orderToDelete.attachedItems.length > 0
    ) {
      const attachedIds = new Set(orderToDelete.attachedItems.map((a) => a.itemId));
      updatedInventory = updatedInventory.map((item) => {
        if (!attachedIds.has(item.id) && !item.instances.some((inst) => inst.soldToOrderId === orderId)) {
          return item;
        }
        let restoredCount = 0;
        const newInstances = item.instances.map((inst) => {
          if (inst.status === "sold" && inst.soldToOrderId === orderId) {
            restoredCount += 1;
            return {
              ...inst,
              status: "available" as const,
              soldDate: undefined,
              soldToOrderId: undefined,
            };
          }
          return inst;
        });
        if (restoredCount > 0) {
          return {
            ...item,
            instances: newInstances,
            lastModified: nowIso,
            movements: [
              ...(item.movements || []),
              {
                id: `${Date.now()}-${Math.random()}`,
                type: "return" as const,
                quantity: restoredCount,
                date: nowIso,
                description: `استرجاع من حذف الطلب: ${orderToDelete.customerName}`,
              },
            ],
          };
        }
        if (item.isService) {
          const serviceQty = orderToDelete.attachedItems!
            .filter((a) => a.itemId === item.id)
            .reduce((s, a) => s + (a.quantity || 1), 0);
          return {
            ...item,
            lastModified: nowIso,
            movements: [
              ...(item.movements || []),
              {
                id: `${Date.now()}-${Math.random()}`,
                type: "return" as const,
                quantity: serviceQty || 1,
                date: nowIso,
                description: `استرجاع خدمة من حذف الطلب: ${orderToDelete.customerName}`,
              },
            ],
          };
        }
        return item;
      });
    }
    const saleId = `SALE-ORDER-${orderId}`;
    const updatedSales = sales.map((s) =>
      s.id === saleId
        ? { ...s, isDeleted: true, lastModified: nowIso }
        : s
    );
    const updatedNotifications = notifications.map((n) =>
      n.targetId === orderId
        ? { ...n, isDeleted: true, lastModified: nowIso }
        : n
    );
    const newOrders = orders.map((o) =>
      o.id === orderId
        ? { ...o, isDeleted: true, lastModified: nowIso }
        : o
    );
    handleDataChange(
      newOrders,
      notes,
      employees,
      updatedInventory,
      expenses,
      updatedSales,
      customers,
      updatedNotifications
    );
    if (editingOrder?.id === orderId) {
      setIsFormOpen(false);
      setEditingOrder(null);
    }
  };
  const confirmPayment = useCallback(
    (orderId: string, amount: number) => {
      if (orderId && amount) {
        const state = useAppStore.getState();
        const newOrders = state.orders.map((o) => {
          if (o.id === orderId) {
            const currentDeposit = parseFloat(o.deposit) || 0;
            const newDeposit = currentDeposit + amount;
            return {
              ...o,
              deposit: newDeposit.toString(),
              lastModified: new Date().toISOString(),
            };
          }
          return o;
        });
        handleDataChange(
          newOrders,
          state.notes,
          state.employees,
          state.inventory,
          state.expenses,
          state.sales,
          state.customers,
          state.notifications
        );
      }
    },
    [handleDataChange]
  );
  const handleDeleteRequest = useCallback(
    (id: string) => {
      const performDeleteConfirmation = () => {
        setDeleteOrderConfirm({ isOpen: true, id: id });
      };
      if (appSettings.strictDeleteMode && appSettings.pin) {
        showDialog({
          title: "التحقق الأمني للحذف",
          message: "يرجى إدخال رمز PIN لتأكيد الحذف.",
          inputType: "password",
          confirmText: "تأكيد",
          onConfirm: (pin) => {
            if (
              normalizeSecurityDigits(pin || "") ===
              normalizeSecurityDigits(appSettings.pin)
            ) {
              performDeleteConfirmation();
            } else {
              storage.logActivity(
                "SECURITY",
                `محاولة حذف طلب رقم ${id} برمز مرور خاطئ`
              );
              showDialog({
                title: "خطأ",
                message: "رمز PIN غير صحيح.",
                variant: "danger",
              });
            }
          },
        });
      } else {
        performDeleteConfirmation();
      }
    },
    [appSettings.strictDeleteMode, appSettings.pin, showDialog]
  );
  const handlePayRemainingRequest = useCallback(
    (id: string, amount: number) => {
      showDialog({
        title: "تأكيد الدفع",
        message: `هل تريد تسجيل دفع المبلغ المتبقي (${amount} ج.م)؟`,
        variant: "success",
        confirmText: "نعم، تم الدفع",
        onConfirm: () => confirmPayment(id, amount),
      });
    },
    [showDialog, confirmPayment]
  );
  const handleSaveOrder = (order: Order) => {
    const nowIso = new Date().toISOString();
    let newOrders = [...orders];
    const index = newOrders.findIndex((o) => o.id === order.id);
    const attached = order.attachedItems || [];

    // Reconcile desired barcodes per inventory item for this order
    const desiredBarcodesByItem = new Map<string, Set<string>>();
    const attachedByItem = new Map<string, OrderItem[]>();
    attached.forEach((oi) => {
      const list = attachedByItem.get(oi.itemId) || [];
      list.push(oi);
      attachedByItem.set(oi.itemId, list);

      const set = desiredBarcodesByItem.get(oi.itemId) || new Set<string>();
      if (oi.instanceBarcodes && oi.instanceBarcodes.length > 0) {
        oi.instanceBarcodes.forEach((bc) => {
          if (bc && bc !== "SERVICE") set.add(bc);
        });
      } else if (oi.instanceBarcode && oi.instanceBarcode !== "SERVICE") {
        set.add(oi.instanceBarcode);
      }
      desiredBarcodesByItem.set(oi.itemId, set);
    });

    // Reconcile inventory: restore removed/unlinked instances & deduct newly attached ones
    const updatedInventory = inventory.map((invItem) => {
      const desiredSet = desiredBarcodesByItem.get(invItem.id) || new Set<string>();
      const itemAttachments = attachedByItem.get(invItem.id) || [];
      const hadSoldForOrder = invItem.instances.some(
        (inst) => inst.status === "sold" && inst.soldToOrderId === order.id
      );

      if (!hadSoldForOrder && itemAttachments.length === 0) {
        return invItem;
      }

      let newInstances = [...invItem.instances];
      let newMovements = [...(invItem.movements || [])];
      let hasChanges = false;
      let restoredCount = 0;

      // 1) Restore any instance previously sold to this order that is no longer in desiredSet
      if (hadSoldForOrder) {
        newInstances = newInstances.map((inst) => {
          if (
            inst.status === "sold" &&
            inst.soldToOrderId === order.id &&
            !desiredSet.has(inst.barcode)
          ) {
            hasChanges = true;
            restoredCount += 1;
            return {
              ...inst,
              status: "available" as const,
              soldDate: undefined,
              soldToOrderId: undefined,
            };
          }
          return inst;
        });
        if (restoredCount > 0) {
          newMovements.push({
            id: `${Date.now()}-${Math.random()}`,
            type: "return" as const,
            quantity: restoredCount,
            date: nowIso,
            description: `استرجاع تعديل الطلب: ${order.customerName}`,
          });
        }
      }

      // 2) Deduct newly attached instances or record service usage
      itemAttachments.forEach((oi) => {
        if (invItem.isService) {
          const alreadyLogged = newMovements.some(
            (m) =>
              m.type === "usage" &&
              m.description === `خدمة للطلب #${order.id.slice(-4)}: ${order.customerName}`
          );
          if (!alreadyLogged) {
            hasChanges = true;
            newMovements.push({
              id: `${Date.now()}-${Math.random()}`,
              type: "usage" as const,
              quantity: oi.quantity,
              date: nowIso,
              description: `خدمة للطلب #${order.id.slice(-4)}: ${order.customerName}`,
            });
          }
          return;
        }

        const barcodesToSell =
          oi.instanceBarcodes && oi.instanceBarcodes.length > 0
            ? oi.instanceBarcodes
            : oi.instanceBarcode && oi.instanceBarcode !== "SERVICE"
              ? [oi.instanceBarcode]
              : [];

        let soldNowCount = 0;
        barcodesToSell.forEach((bc) => {
          const instIdx = newInstances.findIndex(
            (inst) => inst.barcode === bc && inst.status === "available"
          );
          if (instIdx >= 0) {
            newInstances[instIdx] = {
              ...newInstances[instIdx],
              status: "sold",
              soldDate: nowIso,
              soldToOrderId: order.id,
            };
            soldNowCount += 1;
            hasChanges = true;
          }
        });

        // Fallback for multi-unit integer quantities without pre-expanded instanceBarcodes
        const targetCount =
          invItem.category !== "fabric" && Number.isInteger(oi.quantity) && oi.quantity > 1
            ? oi.quantity
            : barcodesToSell.length;
        const alreadyHeldByOrder = newInstances.filter(
          (inst) =>
            inst.status === "sold" &&
            inst.soldToOrderId === order.id &&
            barcodesToSell.includes(inst.barcode)
        ).length;
        const remainingNeeded = Math.max(0, targetCount - alreadyHeldByOrder);
        if (remainingNeeded > 0) {
          for (let r = 0; r < remainingNeeded; r++) {
            const availIdx = newInstances.findIndex((inst) => inst.status === "available");
            if (availIdx >= 0) {
              newInstances[availIdx] = {
                ...newInstances[availIdx],
                status: "sold",
                soldDate: nowIso,
                soldToOrderId: order.id,
              };
              soldNowCount += 1;
              hasChanges = true;
            }
          }
        }

        if (soldNowCount > 0) {
          newMovements.push({
            id: `${Date.now()}-${Math.random()}`,
            type: "usage" as const,
            quantity: invItem.category === "fabric" ? oi.quantity : soldNowCount,
            date: nowIso,
            description: `صرف للطلب: ${order.customerName}`,
          });
        }
      });

      return hasChanges
        ? {
            ...invItem,
            instances: newInstances,
            movements: newMovements,
            lastModified: nowIso,
          }
        : invItem;
    });

    // Reconcile POS sales record linked to this order
    let updatedSales = [...sales];
    const saleId = `SALE-ORDER-${order.id}`;
    const existingSaleIndex = updatedSales.findIndex((s) => s.id === saleId);
    if (attached.length > 0) {
      const totalMaterialCost = attached.reduce(
        (sum, item) => sum + item.price * item.quantity,
        0
      );
      const totalCost = attached.reduce((sum, item) => {
        const originalItem = inventory.find((i) => i.id === item.itemId);
        return sum + (originalItem?.purchasePrice || 0) * item.quantity;
      }, 0);
      const newSaleRecord: SalesRecord = {
        id: saleId,
        date: nowIso,
        customerName: order.customerName,
        customerPhone: order.phone,
        items: attached.map((ai) => ({
          itemId: ai.itemId,
          itemName: ai.itemName,
          barcode: ai.instanceBarcode,
          price: ai.price,
          quantity: ai.quantity,
          purchasePrice: inventory.find((i) => i.id === ai.itemId)?.purchasePrice,
        })),
        totalAmount: totalMaterialCost,
        discount: 0,
        netAmount: totalMaterialCost,
        payments: [{ method: "cash", amount: totalMaterialCost }],
        totalCost,
        profit: totalMaterialCost - totalCost,
        auditLog: ["تم إنشاء/تحديث الفاتورة تلقائياً من طلب الخياطة"],
        isDeleted: false,
        lastModified: nowIso,
      };
      if (existingSaleIndex >= 0) {
        updatedSales[existingSaleIndex] = newSaleRecord;
      } else {
        updatedSales = [newSaleRecord, ...updatedSales];
      }
    } else if (existingSaleIndex >= 0 && !updatedSales[existingSaleIndex].isDeleted) {
      updatedSales[existingSaleIndex] = {
        ...updatedSales[existingSaleIndex],
        isDeleted: true,
        lastModified: nowIso,
      };
    }

    // Update customer phone if an existing manual customer matched by name lacked a phone
    let updatedCustomers = customers;
    const trimmedName = order.customerName.trim().toLowerCase();
    const trimmedPhone = order.phone.trim();
    if (trimmedName && trimmedPhone) {
      let customerUpdated = false;
      updatedCustomers = customers.map((c) => {
        if (
          !c.isDeleted &&
          c.name.trim().toLowerCase() === trimmedName &&
          !c.phone?.trim()
        ) {
          customerUpdated = true;
          return { ...c, phone: trimmedPhone, lastModified: nowIso };
        }
        return c;
      });
      if (!customerUpdated) {
        updatedCustomers = customers;
      }
    }

    if (index >= 0) {
      const oldOrder = newOrders[index];
      const historyEntry = {
        timestamp: nowIso,
        data: oldOrder,
      };
      const newHistory = [historyEntry, ...(order.history || [])].slice(0, 10);
      newOrders[index] = {
        ...order,
        history: newHistory,
        isDeleted: false,
        lastModified: nowIso,
      };
    } else {
      newOrders = [
        {
          ...order,
          isDeleted: false,
          lastModified: nowIso,
        },
        ...newOrders,
      ];
    }

    const prevOrder = index >= 0 ? orders[index] : undefined;
    const scheduleChanged =
      prevOrder &&
      (prevOrder.deliveryDate !== order.deliveryDate ||
        prevOrder.appointmentTime !== order.appointmentTime ||
        Boolean(prevOrder.isUrgent) !== Boolean(order.isUrgent) ||
        prevOrder.status !== order.status);
    let nextNotifications = notifications;
    if (scheduleChanged) {
      nextNotifications = notifications.map((n) =>
        n.type === "order" && n.targetId === order.id && !n.isDeleted
          ? { ...n, isRead: true, isDeleted: true, lastModified: nowIso }
          : n
      );
    }

    handleDataChange(
      newOrders,
      notes,
      employees,
      updatedInventory,
      expenses,
      updatedSales,
      updatedCustomers,
      nextNotifications
    );
    if (scheduleChanged) {
      void clearAlertCooldownsForTarget("order", order.id).then(() =>
        syncAllScheduledNotifications()
      );
    } else {
      void syncAllScheduledNotifications();
    }
    setIsFormOpen(false);
    setEditingOrder(null);
    setOrderPrefillDraft(null);
    if (order.id && order.customerName) {
      const activePatch = {
        lastActiveOrderId: order.id,
        lastActiveCustomerName: order.customerName,
      };
      void updateSettings(activePatch, { preserveLastModified: true });
      setAppSettings((prev) => ({ ...prev, ...activePatch }));
    }
  };

  const handleStatusChangeRequest = useCallback(
    (id: string, newStatus: OrderStatus) => {
      const state = useAppStore.getState();
      const nowIso = new Date().toISOString();
      const updatedOrders = state.orders.map((o) => {
        if (o.id === id) {
          const updatedOrder = {
            ...o,
            status: newStatus,
            lastModified: nowIso,
          };
          if (newStatus === OrderStatus.COMPLETED) updatedOrder.isUrgent = false;
          return updatedOrder;
        }
        return o;
      });

      let updatedNotifications = state.notifications;
      if (
        newStatus === OrderStatus.COMPLETED ||
        newStatus === OrderStatus.DELIVERED
      ) {
        updatedNotifications = state.notifications.map((n) =>
          n.targetId === id && ["late", "urgent", "reminder"].includes(n.subType)
            ? { ...n, isDeleted: true, isRead: true, lastModified: nowIso }
            : n
        );
      }

      handleDataChange(
        updatedOrders,
        state.notes,
        state.employees,
        state.inventory,
        state.expenses,
        state.sales,
        state.customers,
        updatedNotifications
      );

      if (newStatus === OrderStatus.DELIVERED && state.settings?.enableWhatsApp) {
        const deliveredOrder = updatedOrders.find((o) => o.id === id);
        if (deliveredOrder) {
          handleSendWhatsApp(deliveredOrder);
        }
      }
    },
    [handleDataChange]
  );

  const handleUpdateCustomer = (
    oldName: string,
    newDetails: {
      name: string;
      phone: string;
      notes?: string;
      barcode?: string;
      photo?: string;
      sketches?: string[];
    }
  ) => {
    const nowIso = new Date().toISOString();
    const updatedOrders = orders.map((o) => {
      if (o.customerName === oldName)
        return {
          ...o,
          customerName: newDetails.name,
          phone: newDetails.phone,
          lastModified: nowIso,
        };
      return o;
    });
    const updatedSales = sales.map((s) => {
      if (s.customerName === oldName)
        return {
          ...s,
          customerName: newDetails.name,
          customerPhone: newDetails.phone,
          lastModified: nowIso,
        };
      return s;
    });

    let matchedExisting = false;
    const updatedCustomers = customers.map((c) => {
      if (!c.isDeleted && c.name === oldName) {
        matchedExisting = true;
        return {
          ...c,
          name: newDetails.name,
          phone: newDetails.phone,
          notes: newDetails.notes !== undefined ? newDetails.notes : c.notes,
          barcode: newDetails.barcode !== undefined ? newDetails.barcode : c.barcode,
          photo: newDetails.photo !== undefined ? newDetails.photo : c.photo,
          sketches: newDetails.sketches !== undefined ? newDetails.sketches : c.sketches,
          lastModified: nowIso,
        };
      }
      return c;
    });

    if (!matchedExisting) {
      updatedCustomers.unshift({
        id: `cust_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        name: newDetails.name,
        phone: newDetails.phone,
        notes: newDetails.notes,
        barcode: newDetails.barcode,
        photo: newDetails.photo,
        sketches: newDetails.sketches,
        createdAt: nowIso,
        lastModified: nowIso,
      });
    }

    const updatedGalleryItems = galleryItems.map((g) => {
      if (g.customerName === oldName) {
        return {
          ...g,
          customerName: newDetails.name,
          customerPhone: newDetails.phone,
          lastModified: nowIso,
        };
      }
      return g;
    });
    handleDataChange(
      updatedOrders,
      notes,
      employees,
      inventory,
      expenses,
      updatedSales,
      updatedCustomers,
      notifications,
      heldOrders,
      settings,
      false,
      updatedGalleryItems
    );
    showDialog({
      title: "تم",
      message: "تم تحديث بيانات العميل بنجاح.",
      variant: "success",
    });
  };
  const handleUpdateOrderFromCustomers = (updatedOrder: Order) => {
    const newOrders = orders.map((o) =>
      o.id === updatedOrder.id
        ? { ...updatedOrder, lastModified: new Date().toISOString() }
        : o
    );
    handleDataChange(
      newOrders,
      notes,
      employees,
      inventory,
      expenses,
      sales,
      customers,
      notifications
    );
  };
  const handleSaveGalleryItems = useCallback(
    async (nextGalleryItems: GalleryItem[]) => {
      await handleDataChange(
        orders,
        notes,
        employees,
        inventory,
        expenses,
        sales,
        customers,
        notifications,
        heldOrders,
        settings,
        false,
        nextGalleryItems
      );
    },
    [
      handleDataChange,
      orders,
      notes,
      employees,
      inventory,
      expenses,
      sales,
      customers,
      notifications,
      heldOrders,
      settings,
    ]
  );
  const handleManualLock = () => setLocked(true);
  const handleUnlock = () => {
    setLocked(false);
  };
  const handleManualSyncTrigger = (isConnected: boolean) => {
    setIsDriveConnected(isConnected);
    if (isConnected)
      performCloudSync(
        orders,
        notes,
        employees,
        inventory,
        expenses,
        sales,
        customers,
        notifications,
        heldOrders,
        settings,
        "merge",
        true,
        false
      );
  };
  const handleScanResult = (code: string) => {
    handleSmartBarcodeLookupRef.current(code);
  };
  const MAIN_FILTER_ORDER: Array<OrderStatus | "ALL" | "ATTENTION"> = [
    "ALL",
    OrderStatus.PENDING,
    OrderStatus.IN_PROGRESS,
    OrderStatus.COMPLETED,
    OrderStatus.DELIVERED,
    "ATTENTION",
  ];

  const switchMainFilterByStep = useCallback((step: 1 | -1) => {
    setFilter((prev) => {
      const idx = MAIN_FILTER_ORDER.indexOf(prev);
      if (idx === -1) return prev;
      const nextIdx = idx + step;
      if (nextIdx < 0 || nextIdx >= MAIN_FILTER_ORDER.length) return prev;
      playClick();
      hapticSelectionChanged();
      return MAIN_FILTER_ORDER[nextIdx];
    });
  }, []);

  const mainFilterSwipeHandlers = useHorizontalSwipe({
    onNext: () => switchMainFilterByStep(1),
    onPrev: () => switchMainFilterByStep(-1),
    enabled:
      !isAnyModalOpen &&
      !isLocked &&
      !showWelcome &&
      !pinVerifyModal.isOpen &&
      !isWaitingForMobileAuth,
    isRtl: true,
  });

  const hasActiveBlockingOverlay = useCallback(
    (target: EventTarget | null): boolean => {
      if (isAnyModalOpen) return true;
      const targetEl = target instanceof Element ? target : null;
      if (
        targetEl?.closest(
          '[role="dialog"], [aria-modal="true"], [role="menu"], [data-no-pull-refresh="true"]'
        )
      ) {
        return true;
      }
      if (typeof document !== "undefined") {
        const overlays = document.querySelectorAll(
          '[role="dialog"], [aria-modal="true"], .fixed.inset-0'
        );
        for (let i = 0; i < overlays.length; i++) {
          const el = overlays[i] as HTMLElement;
          if (
            el.classList.contains("pointer-events-none") ||
            el.classList.contains("opacity-0")
          ) {
            continue;
          }
          try {
            const style = window.getComputedStyle(el);
            if (
              style.display !== "none" &&
              style.visibility !== "hidden" &&
              style.pointerEvents !== "none" &&
              parseFloat(style.opacity || "1") > 0
            ) {
              return true;
            }
          } catch {}
        }
      }
      return false;
    },
    [isAnyModalOpen]
  );

  const isTouchInsideHorizontalScroller = (target: EventTarget | null): boolean => {
    if (!(target instanceof HTMLElement)) return false;
    let el: HTMLElement | null = target;
    while (el && el !== document.body) {
      const tag = el.tagName;
      if (
        tag === "INPUT" ||
        tag === "TEXTAREA" ||
        tag === "SELECT" ||
        el.isContentEditable ||
        el.getAttribute("role") === "slider"
      ) {
        return true;
      }
      if (el.scrollWidth > el.clientWidth + 6) {
        try {
          const ox = window.getComputedStyle(el).overflowX;
          if (ox === "auto" || ox === "scroll") return true;
        } catch {}
      }
      el = el.parentElement;
    }
    return false;
  };

  const isTouchInsideScrolledVerticalContainer = useCallback(
    (target: EventTarget | null): boolean => {
      if (!(target instanceof HTMLElement)) return false;
      let el: HTMLElement | null = target;
      while (el && el !== document.body && el !== document.documentElement) {
        if (el.scrollHeight > el.clientHeight + 4 && el.scrollTop > 2) {
          try {
            const oy = window.getComputedStyle(el).overflowY;
            if (oy === "auto" || oy === "scroll") return true;
          } catch {}
        }
        el = el.parentElement;
      }
      return false;
    },
    []
  );

  useEffect(() => {
    const container = mainPullContainerRef.current;
    if (!container) return;

    const handleNativeTouchMove = (e: TouchEvent) => {
      const gesture = touchGestureRef.current;
      if (
        gesture.blocked ||
        !gesture.startedAtTop ||
        gesture.axis === "horizontal" ||
        gesture.axis === "blocked_pull" ||
        e.touches.length !== 1 ||
        hasActiveBlockingOverlay(e.target)
      ) {
        return;
      }

      const touch = e.touches[0];
      const dx = touch.clientX - gesture.startX;
      const dy = touch.clientY - gesture.startY;
      const scrollTop =
        window.scrollY ||
        document.documentElement.scrollTop ||
        document.body.scrollTop ||
        0;

      if (scrollTop <= 2 && dy > 4 && dy > Math.abs(dx) * 1.15) {
        if (e.cancelable) {
          e.preventDefault();
        }
      }
    };

    container.addEventListener("touchmove", handleNativeTouchMove, { passive: false });
    return () => {
      container.removeEventListener("touchmove", handleNativeTouchMove);
    };
  }, [hasActiveBlockingOverlay]);

  const handleTouchStart = (e: React.TouchEvent) => {
    if (e.touches.length !== 1 || hasActiveBlockingOverlay(e.target)) {
      touchGestureRef.current = {
        startX: 0,
        startY: 0,
        axis: "none",
        startedAtTop: false,
        blocked: true,
      };
      touchStartY.current = 0;
      setPullProgress(0);
      return;
    }
    mainFilterSwipeHandlers.onTouchStart(e);
    const touch = e.touches[0];
    const scrollTop =
      window.scrollY ||
      document.documentElement.scrollTop ||
      document.body.scrollTop ||
      0;
    const insideHorizontalScroll = isTouchInsideHorizontalScroller(e.target);
    const insideScrolledVertical = isTouchInsideScrolledVerticalContainer(e.target);
    const atTop = scrollTop <= 2 && !insideScrolledVertical;
    touchGestureRef.current = {
      startX: touch.clientX,
      startY: touch.clientY,
      axis: insideHorizontalScroll ? "blocked_pull" : "none",
      startedAtTop: atTop,
      blocked: false,
    };
    touchStartY.current = atTop && !insideHorizontalScroll ? touch.clientY : 0;
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    const gesture = touchGestureRef.current;
    if (gesture.blocked || e.touches.length !== 1 || hasActiveBlockingOverlay(e.target)) {
      if (pullProgress > 0) setPullProgress(0);
      return;
    }

    const touch = e.touches[0];
    const dx = touch.clientX - gesture.startX;
    const dy = touch.clientY - gesture.startY;
    const absX = Math.abs(dx);
    const absY = Math.abs(dy);

    if (gesture.axis === "none") {
      // Wait for an explicit directional threshold before choosing horizontal vs vertical
      if (absX < 10 && absY < 10) {
        mainFilterSwipeHandlers.onTouchMove(e);
        return;
      }
      if (absX >= absY * 0.85) {
        gesture.axis = "horizontal";
        touchStartY.current = 0;
        if (pullProgress > 0) setPullProgress(0);
        mainFilterSwipeHandlers.onTouchMove(e);
        return;
      }
      if (dy > 16 && dy > absX * 1.7 && gesture.startedAtTop) {
        const currentScrollTop = window.scrollY || document.documentElement.scrollTop || 0;
        if (currentScrollTop <= 2) {
          gesture.axis = "vertical";
        } else {
          gesture.axis = "blocked_pull";
        }
      } else {
        gesture.axis = "blocked_pull";
      }
    }

    if (gesture.axis === "horizontal" || gesture.axis === "blocked_pull") {
      if (pullProgress > 0) setPullProgress(0);
      if (gesture.axis === "horizontal") {
        mainFilterSwipeHandlers.onTouchMove(e);
      }
      return;
    }

    if (gesture.axis === "vertical") {
      mainFilterSwipeHandlers.onTouchMove(e);
      if (gesture.startedAtTop && dy > 24) {
        setPullProgress(Math.min((dy - 24) / 145, 1));
      } else if (pullProgress > 0) {
        setPullProgress(0);
      }
    }
  };

  const handleTouchEnd = async (e: React.TouchEvent) => {
    const gesture = touchGestureRef.current;
    const shouldRefresh =
      !gesture.blocked &&
      gesture.axis === "vertical" &&
      pullProgress >= 0.8 &&
      !hasActiveBlockingOverlay(e.target);

    if (!gesture.blocked && gesture.axis !== "vertical" && !hasActiveBlockingOverlay(e.target)) {
      mainFilterSwipeHandlers.onTouchEnd(e);
    }

    touchGestureRef.current = {
      startX: 0,
      startY: 0,
      axis: "none",
      startedAtTop: false,
      blocked: false,
    };
    setPullProgress(0);
    touchStartY.current = 0;

    if (shouldRefresh) {
      handleFullRefresh();
    }
  };

  const handleFullRefresh = async () => {
    try {
      playClick();
      hapticImpactLight();
    } catch (e) {}

    setFilter("ALL");
    window.scrollTo({ top: 0, behavior: "smooth" });
    triggerSyncStatusDisplay();

    const onlineNow = await backgroundSync.verifyOnlineConnectivity(2500);
    if (!onlineNow) {
      setIsOnline(false);
      await loadAllData(true);
      setTransientDriveStatus("offline", 3200);
      return;
    }
    setIsOnline(true);
    void backgroundSync.dismissSyncProgressNotifications();

    setTransientDriveStatus("syncing");
    setSyncProgressState({ progress: 8, message: "جاري الاتصال..." });

    try {
      let connected = isDriveConnected || googleDrive.hasToken();
      if (connected && appSettings.showSyncProgressNotification !== false) {
        void reportSyncProgressOS({
          progress: 8,
          title: "أندرو يعمل في الخلفية • المزامنة السحابية",
          message: "جاري الاتصال بالسحابة...",
          ongoing: true,
          showOsNotification: true,
        });
      }
      if (!connected) {
        const restored = await Promise.race([
          googleDrive.restoreSession(true),
          new Promise<boolean>((resolve) => setTimeout(() => resolve(false), 12000)),
        ]);
        if (restored && googleDrive.hasToken()) {
          connected = true;
          setIsDriveConnected(true);
        }
      }

      if (!connected) {
        const hasRefresh = await googleDrive.hasRefreshToken();
        if (hasRefresh) {
          const restored = await Promise.race([
            googleDrive.restoreSession(true),
            new Promise<boolean>((resolve) => setTimeout(() => resolve(false), 12000)),
          ]);
          if (restored && googleDrive.hasToken()) {
            connected = true;
            setIsDriveConnected(true);
          }
        }
      }

      if (!connected && !googleDrive.hasToken()) {
        setSyncProgressState({ progress: 0, message: "" });
        setTransientDriveStatus("not-connected", 3200);
        return;
      }

      setIsDriveConnected(true);

      const freshState = useAppStore.getState();
      await performCloudSync(
        freshState.orders,
        freshState.notes,
        freshState.employees,
        freshState.inventory,
        freshState.expenses,
        freshState.sales,
        freshState.customers,
        freshState.notifications,
        freshState.heldOrders,
        freshState.settings,
        "merge",
        true,
        false
      );
    } finally {
      setSyncProgressState({ progress: 0, message: "" });
      setDriveSaveStatus((curr) => (curr === "syncing" || curr === "pending" ? "idle" : curr));
    }
  };
  const manualCheckClipboard = async () => {
    triggerSyncStatusDisplay();
    try {
      let text = "";
      if (Capacitor.isNativePlatform()) {
        const { value } = await Clipboard.read();
        text = value || "";
      } else text = await navigator.clipboard.readText();
      const trimmed = (text || "").trim();
      if (
        trimmed &&
        (trimmed.includes("access_token") ||
          trimmed.includes("localhost") ||
          trimmed.includes("127.0.0.1") ||
          trimmed.includes("andrew://") ||
          trimmed.includes("andrewtailor://") ||
          trimmed.includes("code=") ||
          trimmed.startsWith("4/") ||
          trimmed.startsWith("ya29."))
      ) {
        const success = await googleDrive.handleManualUrlToken(trimmed);
        if (success) {
          setIsDriveConnected(true);
          setIsWaitingForMobileAuth(false);
          setDriveSaveStatus("syncing");
          const freshClip = useAppStore.getState();
          await performCloudSync(
            freshClip.orders,
            freshClip.notes,
            freshClip.employees,
            freshClip.inventory,
            freshClip.expenses,
            freshClip.sales,
            freshClip.customers,
            freshClip.notifications,
            freshClip.heldOrders,
            freshClip.settings,
            "merge",
            true,
            false
          );
          showDialog({
            title: "نجاح",
            message: "تم الربط بنجاح!",
            variant: "success",
          });
        } else {
          const authReason = googleDrive.getLastAuthError();
          showDialog({
            title: "تعذر إتمام الربط",
            message: authReason
              ? formatArabicError(authReason, "تم العثور على رابط أو رمز في الحافظة لكن تعذر التحقق منه. يرجى التأكد من نسخه بالكامل والمحاولة مرة أخرى.")
              : "تم العثور على رابط أو رمز في الحافظة لكن تعذر التحقق منه. يرجى التأكد من نسخه بالكامل والمحاولة مرة أخرى.",
            variant: "danger",
          });
        }
      } else
        showDialog({
          title: "خطأ",
          message: "لم يتم العثور على رابط أو رمز تحقق صالح في الحافظة.",
          variant: "danger",
        });
    } catch (err) {
      showDialog({
        title: "خطأ",
        message: "لا يمكن الوصول للحافظة تلقائياً.",
        variant: "danger",
      });
    }
  };
  const dismissInstallBanner = () => {
    setInstallBannerDismissed(true);
    try {
      localStorage.setItem("install_banner_dismissed", "true");
    } catch {}
  };
  const handleInstallClick = async () => {
    const accepted = await pwaInstall.install();
    if (accepted) {
      setInstallBannerDismissed(true);
    }
  };
  const verifyPinAndAction = (
    action: () => void,
    options?: { title?: string; subtitle?: string }
  ) => {
    if (appSettings.pin) {
      setPinVerifyModal({
        isOpen: true,
        onSuccess: action,
        title: options?.title,
        subtitle: options?.subtitle,
      });
    } else {
      action();
    }
  };
  const handleConnectCloud = async (): Promise<"connected" | "interactive" | "offline" | "cancelled"> => {
    const freshStore = useAppStore.getState();
    const activeSettings = freshStore.settings;

    // 1. If already marked connected, verify token / restore and sync directly
    if (isDriveConnected || googleDrive.hasToken()) {
      const restored = googleDrive.hasToken() || (await googleDrive.restoreSession());
      if (restored && googleDrive.hasToken()) {
        setIsDriveConnected(true);
        triggerSyncStatusDisplay();
        await performCloudSync(
          freshStore.orders,
          freshStore.notes,
          freshStore.employees,
          freshStore.inventory,
          freshStore.expenses,
          freshStore.sales,
          freshStore.customers,
          freshStore.notifications,
          freshStore.heldOrders,
          activeSettings,
          "merge",
          true,
          false
        );
        showDialog({
          title: "السحابة متصلة ونشطة بنجاح",
          message: "أنت متصل بالفعل بسحابة Google Drive و Gmail! تم التحقق من الجلسة وتحديث المزامنة السحابية فوراً دون الحاجة لإعادة طلب الأذونات.",
          variant: "success",
        });
        return "connected";
      }
    }

    // 2. Check if a persistent session exists and can be restored without showing any consent popup
    let hasToken = googleDrive.hasToken();
    if (!hasToken) {
      const restored = await googleDrive.restoreSession();
      if (restored) {
        hasToken = true;
      }
    }

    if (hasToken) {
      setIsDriveConnected(true);
      triggerSyncStatusDisplay();

      let latestSettings = activeSettings;
      try {
        const info = await googleDrive.getUserInfo();
        if (info && info.email) {
          latestSettings = {
            ...activeSettings,
            googleDriveConnectedUser: {
              name: info.name,
              email: info.email,
              picture: info.picture,
              connectedAt: new Date().toISOString(),
            },
          };
          await updateSettings(latestSettings, { preserveLastModified: true });
          const mergedSet = useAppStore.getState().settings;
          setAppSettings(mergedSet);
          latestSettings = mergedSet;
        }
      } catch {}

      await performCloudSync(
        freshStore.orders,
        freshStore.notes,
        freshStore.employees,
        freshStore.inventory,
        freshStore.expenses,
        freshStore.sales,
        freshStore.customers,
        freshStore.notifications,
        freshStore.heldOrders,
        latestSettings,
        "merge",
        true,
        false
      );

      showDialog({
        title: "السحابة متصلة ونشطة",
        message: "تم استعادة الجلسة السحابية بنجاح ومزامنة بياناتك مع Google Drive دون الحاجة لإعادة طلب الصلاحيات!",
        variant: "success",
      });
      setTimeout(() => {
        void runAutomaticDriveOtaCheckRef.current?.(true);
      }, 1200);
      return "connected";
    }

    triggerSyncStatusDisplay();
    const verifiedOnline = await backgroundSync.verifyOnlineConnectivity(2200);
    if (!isOnline && !verifiedOnline) {
      showDialog({
        title: "غير متصل",
        message: "لا يوجد اتصال بالإنترنت للربط بالسحابة.",
        variant: "info",
      });
      return "offline";
    }
    if (verifiedOnline && !isOnline) {
      setIsOnline(true);
    }

    // Auto-detect optimal platform credentials & migrate any legacy client IDs
    const platformConfig = googleDrive.getPlatformDefaultConfig();
    const clientIdToUse = googleDrive.normalizeClientIdForPlatform(
      activeSettings.googleDriveClientId,
      platformConfig.platform
    );
    const secretToUse = activeSettings.googleDriveClientSecret?.trim() || platformConfig.clientSecret;
    const redirectUriToUse = activeSettings.googleDriveRedirectUri?.trim() || platformConfig.redirectUri;

    googleDrive.setConfig(
      clientIdToUse,
      activeSettings.googleDriveApiKey || "",
      secretToUse,
      redirectUriToUse,
      activeSettings.googleDriveProxyUrl
    );

    // Trigger native automatic Google Sign-In on Android/iOS (or official Google Identity / Electron flow on Web/Desktop)
    // and fall back to the interactive browser modal only if native auth is unavailable or fails.
    try {
      const authUser = await googleDrive.handleAuthClick(activeSettings.googleDriveConnectedUser?.email);
      setIsDriveConnected(true);
      let updatedSettings = activeSettings;
      try {
        const info = (await googleDrive.getUserInfo()) || authUser;
        if (info && info.email) {
          updatedSettings = {
            ...activeSettings,
            googleDriveConnectedUser: {
              name: info.name,
              email: info.email,
              picture: info.picture,
              connectedAt: new Date().toISOString(),
            },
          };
          await updateSettings(updatedSettings, { preserveLastModified: true });
          const finalSettings = useAppStore.getState().settings;
          setAppSettings(finalSettings);
          updatedSettings = finalSettings;
        }
      } catch (userInfoError) {
        console.error("Failed to fetch user info", userInfoError);
      }
      await backgroundSync.registerBackgroundSync(
        updatedSettings.syncFrequency || "realtime",
        Boolean(updatedSettings.wifiOnlySync),
        updatedSettings.showSyncProgressNotification !== false
      );
      if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("google-auth-success"));
      }
      const latestAfter = useAppStore.getState();
      await performCloudSync(
        latestAfter.orders,
        latestAfter.notes,
        latestAfter.employees,
        latestAfter.inventory,
        latestAfter.expenses,
        latestAfter.sales,
        latestAfter.customers,
        latestAfter.notifications,
        latestAfter.heldOrders,
        updatedSettings,
        "merge",
        true,
        false
      );
      showDialog({
        title: "تم الربط السحابي",
        message: "تم الاتصال بـ Google Drive بنجاح ومزامنة بياناتك سحابياً!",
        variant: "success",
      });
      return "connected";
    } catch (err: any) {
      const errMsg = String(err?.message || err || "").toLowerCase();
      if (
        err?.message === "USER_CANCELLED" ||
        errMsg.includes("12501") ||
        errMsg.includes("user_cancelled") ||
        errMsg.includes("sign_in_cancelled")
      ) {
        return "cancelled";
      }
      console.warn("Primary Google auth failed, opening interactive auth modal fallback", err);
      setIsAndroidAuthOpen(true);
      return "interactive";
    }
  };

  const handleDisconnectCloud = async () => {
    showDialog({
      title: "تأكيد الفصل السحابي",
      message:
        "هل تريد بالتأكيد فصل حسابك في Google Drive؟ سيؤدي ذلك إلى تعطيل المزامنة التلقائية حتى تقوم بالربط مرة أخرى.",
      variant: "danger",
      confirmText: "فصل الحساب",
      onConfirm: async () => {
        try {
          await googleDrive.signOut();
          setIsDriveConnected(false);
          setCloudFiles([]);
          setLastCloudSyncAt(null);
          try {
            window.localStorage.removeItem("last_auto_sync");
          } catch {}
          const activeSettings = useAppStore.getState().settings;
          const updated = {
            ...activeSettings,
            googleDriveConnectedUser: undefined,
          };
          await updateSettings(updated);
          setAppSettings(updated);
          showDialog({
            title: "تم الفصل بنجاح",
            message: "تم فصل الحساب السحابي بنجاح.",
            variant: "success",
          });
        } catch (e: any) {
          showDialog({
            title: "خطأ",
            message: formatArabicError(e, "فشل فصل الحساب السحابي. يرجى المحاولة مرة أخرى."),
            variant: "danger",
          });
        }
      },
    });
  };

  const handlePullFromCloud = async (): Promise<boolean> => {
    return await new Promise<boolean>((resolve) => {
      showDialog({
        title: "استيراد وتحديث من السحاب",
        message:
          "سيتم تحميل أحدث نسخة سحابية من Google Drive ومطابقتها مع بيانات جهازك الحالية. هل ترغب بالمتابعة؟",
        variant: "info",
        confirmText: "بدء الاستيراد",
        onCancel: () => resolve(false),
        onConfirm: async () => {
          try {
            const content = await googleDrive.getFileFromDrive();
            if (!content) {
              showDialog({
                title: "لا توجد نسخة",
                message: "لم يتم العثور على أي ملف نسخة احتياطية في حسابك السحابي.",
                variant: "info",
              });
              resolve(false);
              return;
            }
            if (content.startsWith("ENC:")) {
              showDialog({
                title: "النسخة السحابية مشفرة",
                message: "أدخل كلمة مرور فك التشفير للنسخة السحابية:",
                inputType: "password",
                confirmText: "فك التشفير والمتابعة",
                onCancel: () => resolve(false),
                onConfirm: async (password) => {
                  if (!password) {
                    resolve(false);
                    return;
                  }
                  try {
                    const decrypted = await decryptData(content, password);
                    const parsed = JSON.parse(decrypted);
                    applyCloudDataset(parsed);
                    resolve(true);
                  } catch {
                    showDialog({
                      title: "فشل فك التشفير",
                      message: "كلمة المرور غير صحيحة.",
                      variant: "danger",
                    });
                    resolve(false);
                  }
                },
              });
            } else {
              const parsed = JSON.parse(content);
              applyCloudDataset(parsed);
              resolve(true);
            }
          } catch (err: any) {
            showDialog({
              title: "خطأ في الاستيراد",
              message: formatArabicError(err, "فشل تحميل البيانات من Google Drive."),
              variant: "danger",
            });
            resolve(false);
          }
        },
      });
    });
  };

  const applyCloudDataset = (parsed: any) => {
    const cur = useAppStore.getState();
    const merged = storage.mergeDatasets(
      cur.orders,
      cur.notes,
      cur.employees,
      parsed,
      cur.inventory,
      cur.expenses,
      cur.sales,
      cur.customers,
      cur.notifications,
      cur.heldOrders,
      cur.settings,
      cur.galleryItems
    );
    const nextSettings = merged.settings || cur.settings;
    if (merged.settings) {
      setAppSettings(merged.settings);
      void db.settings.put(merged.settings, 1).catch(() => {});
    }
    handleDataChange(
      merged.orders,
      merged.notes,
      merged.employees,
      merged.inventory,
      merged.expenses,
      merged.sales,
      merged.customers,
      merged.notifications,
      merged.heldOrders,
      nextSettings,
      false,
      merged.galleryItems
    );
    showDialog({
      title: "تم الاستيراد والمزامنة بنجاح",
      message: "تم دمج وتحديث بياناتك بنجاح مع أحدث نسخة على Google Drive!",
      variant: "success",
    });
  };
  const handleImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    try {
      playClick();
      hapticImpactLight();
      const imported = await storage.importData(file);

      const hasOrders = imported.orders.length > 0;
      const hasNotes = imported.notes.length > 0;
      const hasEmployees = imported.employees.length > 0;
      const hasInventory = imported.inventory.length > 0;
      const hasExpenses = imported.expenses.length > 0;
      const hasSales = imported.sales.length > 0;
      const hasCustomers = imported.customers.length > 0;
      const hasGallery = imported.galleryItems.length > 0;

      const nonZeroCollections = [
        hasOrders,
        hasNotes,
        hasEmployees,
        hasInventory,
        hasExpenses,
        hasSales,
        hasCustomers,
        hasGallery,
      ].filter(Boolean).length;

      const sourceLabel =
        imported.summary?.source === "encrypted"
          ? "ملف مشفر"
          : imported.summary?.source === "csv"
          ? "ملف CSV"
          : "ملف JSON";

      if (nonZeroCollections === 0) {
        if (imported.settings) {
          showDialog({
            title: "استيراد الإعدادات فقط",
            message: `تم فحص الملف "${file.name}" (${sourceLabel}). يحتوي الملف على إعدادات التطبيق فقط دون سجلات بيانات.\n\nهل ترغب في تطبيق الإعدادات المستوردة؟`,
            confirmText: "تطبيق الإعدادات",
            showCancel: true,
            cancelText: "إلغاء",
            variant: "info",
            onConfirm: () => {
              handleDataChange(
                orders,
                notes,
                employees,
                inventory,
                expenses,
                sales,
                customers,
                notifications,
                heldOrders,
                { ...settings, ...imported.settings },
                false,
                galleryItems
              );
              storage.logActivity("IMPORT", `استعادة الإعدادات من ملف ${file.name}`);
              playSuccess();
              hapticNotificationSuccess();
              showDialog({
                title: "تم تحديث الإعدادات",
                message: "تم تطبيق الإعدادات بنجاح دون المساس بباقي البيانات.",
                variant: "success",
              });
            },
          });
        } else {
          showDialog({
            title: "ملف بدون سجلات",
            message: `الملف "${file.name}" لا يحتوي على أي سجلات قابلة للاستيراد.`,
            variant: "info",
          });
        }
        return;
      }

      const isSingleCollection = nonZeroCollections === 1;
      const typeLabel =
        imported.summary?.detectedType ||
        (isSingleCollection ? "مجموعة بيانات فردية" : "نسخة احتياطية كاملة");

      const parts: string[] = [];
      if (hasOrders) parts.push(`• الطلبات: ${imported.orders.length}`);
      if (hasSales) parts.push(`• المبيعات: ${imported.sales.length}`);
      if (hasInventory) parts.push(`• المخزون والأصناف: ${imported.inventory.length}`);
      if (hasCustomers) parts.push(`• العملاء: ${imported.customers.length}`);
      if (hasExpenses) parts.push(`• المصروفات: ${imported.expenses.length}`);
      if (hasEmployees) parts.push(`• الموظفين: ${imported.employees.length}`);
      if (hasNotes) parts.push(`• الملاحظات: ${imported.notes.length}`);
      if (hasGallery) parts.push(`• معرض الصور: ${imported.galleryItems.length}`);
      if (imported.settings) parts.push("• يتضمن إعدادات التطبيق");

      const summaryText = parts.join("\n");

      if (isSingleCollection) {
        showDialog({
          title: `استيراد: ${typeLabel}`,
          message: `تم فحص الملف "${file.name}" بنجاح (${sourceLabel}).\n\n${summaryText}\n\nكيف ترغب في إضافة هذه البيانات لقاعدة البيانات الحالية؟`,
          confirmText: "دمج مع البيانات الحالية (الموصى به)",
          neutralText: "استبدال هذا القسم فقط",
          showCancel: true,
          cancelText: "إلغاء",
          variant: "info",
          onConfirm: () => {
            const merged = storage.mergeDatasets(
              orders,
              notes,
              employees,
              imported,
              inventory,
              expenses,
              sales,
              customers,
              notifications,
              heldOrders,
              settings,
              galleryItems
            );
            handleDataChange(
              merged.orders,
              merged.notes,
              merged.employees,
              merged.inventory,
              merged.expenses,
              merged.sales,
              merged.customers,
              merged.notifications,
              merged.heldOrders,
              merged.settings || settings,
              false,
              merged.galleryItems
            );
            storage.logActivity("IMPORT", `دمج ${typeLabel} من ملف ${file.name}`);
            playSuccess();
            hapticNotificationSuccess();
            showDialog({
              title: "تم الاستيراد بنجاح",
              message: `تم دمج بيانات ${typeLabel} بنجاح مع تخطي العناصر المتطابقة مسبقاً.`,
              variant: "success",
            });
          },
          onNeutral: () => {
            handleDataChange(
              hasOrders ? imported.orders : orders,
              hasNotes ? imported.notes : notes,
              hasEmployees ? imported.employees : employees,
              hasInventory ? imported.inventory : inventory,
              hasExpenses ? imported.expenses : expenses,
              hasSales ? imported.sales : sales,
              hasCustomers ? imported.customers : customers,
              notifications,
              heldOrders,
              settings,
              false,
              hasGallery ? imported.galleryItems : galleryItems
            );
            storage.logActivity("IMPORT", `استبدال ${typeLabel} من ملف ${file.name}`);
            playSuccess();
            hapticNotificationSuccess();
            showDialog({
              title: "تم الاستبدال بنجاح",
              message: `تم تحديث قسم ${typeLabel} بالكامل من الملف مع الحفاظ على باقي الأقسام دون مساس.`,
              variant: "success",
            });
          },
        });
      } else {
        showDialog({
          title: "استيراد نسخة احتياطية كاملة",
          message: `تم فحص ملف النسخة الاحتياطية "${file.name}" بنجاح (${sourceLabel}).\n\n${summaryText}\n\nكيف ترغب في تطبيق النسخة الاحتياطية؟`,
          confirmText: "دمج البيانات (الموصى به)",
          neutralText: "استبدال شامل لكافة الأقسام",
          showCancel: true,
          cancelText: "إلغاء",
          variant: "info",
          onConfirm: () => {
            const merged = storage.mergeDatasets(
              orders,
              notes,
              employees,
              imported,
              inventory,
              expenses,
              sales,
              customers,
              notifications,
              heldOrders,
              settings,
              galleryItems
            );
            handleDataChange(
              merged.orders,
              merged.notes,
              merged.employees,
              merged.inventory,
              merged.expenses,
              merged.sales,
              merged.customers,
              merged.notifications,
              merged.heldOrders,
              merged.settings || settings,
              false,
              merged.galleryItems
            );
            storage.logActivity("IMPORT", `دمج شامل لنسخة احتياطية: ${file.name}`);
            playSuccess();
            hapticNotificationSuccess();
            showDialog({
              title: "تم دمج النسخة الاحتياطية",
              message: "تم دمج وتحديث كافة السجلات بنجاح مع تخطي أي سجلات متطابقة.",
              variant: "success",
            });
          },
          onNeutral: () => {
            handleDataChange(
              imported.orders,
              imported.notes,
              imported.employees,
              imported.inventory,
              imported.expenses,
              imported.sales,
              imported.customers,
              imported.notifications,
              imported.heldOrders,
              imported.settings ? { ...settings, ...imported.settings } : settings,
              false,
              imported.galleryItems
            );
            storage.logActivity("IMPORT", `استبدال شامل من نسخة احتياطية: ${file.name}`);
            playSuccess();
            hapticNotificationSuccess();
            showDialog({
              title: "تمت الاستعادة بنجاح",
              message: "تمت استعادة قاعدة البيانات بالكامل من ملف النسخة الاحتياطية.",
              variant: "success",
            });
          },
        });
      }
    } catch (err: any) {
      playError();
      hapticNotificationError();
      showDialog({
        title: "فشل قراءة الملف",
        message: formatArabicError(
          err,
          "فشل في قراءة أو تحليل ملف البيانات. تأكد من اختيار ملف JSON أو CSV أو ملف مشفر صالح."
        ),
        variant: "danger",
      });
    }
  };
  const handleSendWhatsApp = useCallback((order: Order) => {
    if (!order.phone) return;
    const latestSettings = useAppStore.getState().settings;
    const template =
      latestSettings?.whatsappTemplate || "مرحباً {name}،\nطلبك جاهز.";
    const msg = template
      .replace(/{name}/g, order.customerName || "")
      .replace(/{id}/g, (order.id || "").slice(-4))
      .replace(/{type}/g, order.orderType || "")
      .replace(/{appName}/g, latestSettings?.appName || "أندرو");
    void openWhatsAppChat({ phone: order.phone, text: msg });
  }, []);
  const closeAllModals = useCallback(() => {
    setIsFormOpen(false);
    setIsSettingsOpen(false);
    setIsNotesOpen(false);
    setHighlightNoteId(null);
    setIsEmployeesOpen(false);
    setIsInventoryOpen(false);
    setIsExpensesOpen(false);
    setIsCalendarOpen(false);
    setIsCalculatorOpen(false);
    setIsStatsOpen(false);
    setIsCustomersOpen(false);
    setIsBulkMsgOpen(false);
    setIsGalleryOpen(false);
    setIsCustomBarcodeOpen(false);
    setIsNotificationCenterOpen(false);
    setShowScanner(false);
    setEditingOrder(null);
    setOrderPrefillDraft(null);
    setQuickMiniEntry((prev) => (prev.isOpen ? { ...prev, isOpen: false } : prev));
    setShowMobileMenu(false);
    setShowDesktopMenu(false);
  }, []);

  const handleSmartBarcodeLookup = useCallback(
    (rawCode: string) => {
      const code = (rawCode || "").trim();
      if (!code) return;
      const lower = code.toLowerCase();
      const state = useAppStore.getState();

      // 1. Search orders (ID, last 4 chars, phone, or attached item barcode)
      const matchedOrder = state.orders.find((o) => {
        if (o.isDeleted) return false;
        if (o.id.toLowerCase() === lower || o.id.slice(-4).toLowerCase() === lower) {
          return true;
        }
        if (o.phone && o.phone.replace(/\s+/g, "") === code.replace(/\s+/g, "")) {
          return true;
        }
        return Boolean(
          o.attachedItems?.some(
            (ai) => ai.instanceBarcode && ai.instanceBarcode.toLowerCase() === lower
          )
        );
      });

      if (matchedOrder) {
        setShowScanner(false);
        setFilter("ALL");
        setSearchTerm(matchedOrder.id);
        setHighlightOrderId(matchedOrder.id);
        playSuccess();
        hapticNotificationSuccess();
        setTimeout(() => {
          const el = document.getElementById(`order-${matchedOrder.id}`);
          if (el) {
            el.scrollIntoView({ behavior: "smooth", block: "center" });
            el.classList.add("highlight-pulse");
            setTimeout(() => el.classList.remove("highlight-pulse"), 3000);
          }
        }, 250);
        showDialog({
          title: "تم العثور على الطلب",
          message: `العميل: ${matchedOrder.customerName} | رقم #${matchedOrder.id.slice(-4)} (${matchedOrder.status})`,
          variant: "success",
          confirmText: "فتح الطلب للتعديل",
          onConfirm: () => {
            setEditingOrder(matchedOrder);
            setIsFormOpen(true);
          },
        });
        return;
      }

      // 2. Search inventory items (instance barcode, prefix, ID, or exact name)
      const matchedItem = state.inventory.find((item) => {
        if (item.isDeleted) return false;
        if (
          item.id.toLowerCase() === lower ||
          (item.baseBarcodePrefix && item.baseBarcodePrefix.toLowerCase() === lower) ||
          item.name.trim().toLowerCase() === lower
        ) {
          return true;
        }
        return Boolean(
          item.instances?.some((inst) => inst.barcode && inst.barcode.toLowerCase() === lower)
        );
      });

      if (matchedItem) {
        const availableQty =
          matchedItem.instances?.filter((i) => i.status === "available").length || 0;
        setShowScanner(false);
        setHighlightInventoryId(matchedItem.id);
        setInventoryInitialView("list");
        setIsInventoryPosOnly(false);
        setIsInventoryOpen(true);
        playSuccess();
        hapticNotificationSuccess();
        showDialog({
          title: "تم العثور على الصنف",
          message: `${matchedItem.name} | المتاح: ${availableQty} | السعر: ${matchedItem.sellingPrice} ج.م`,
          variant: "success",
        });
        return;
      }

      // 3. Search customers by ID, phone, or exact name
      const matchedCustomer = state.customers.find((c) => {
        if (c.isDeleted) return false;
        if (c.id.toLowerCase() === lower || c.name.trim().toLowerCase() === lower) {
          return true;
        }
        return Boolean(c.phone && c.phone.replace(/\s+/g, "") === code.replace(/\s+/g, ""));
      });

      if (matchedCustomer) {
        setShowScanner(false);
        setCustomerToView(matchedCustomer.name || matchedCustomer.phone);
        setIsCustomersOpen(true);
        playSuccess();
        hapticNotificationSuccess();
        return;
      }

      // 4. Fallback: filter main list and offer new order creation
      setShowScanner(false);
      setFilter("ALL");
      setSearchTerm(code);
      playError();
      hapticNotificationError();
      showDialog({
        title: "لم يُعثر على سجل مطابق",
        message: `الكود "${code}" غير مسجل في الطلبات أو المخزون أو العملاء. هل تريد إنشاء طلب جديد به؟`,
        variant: "info",
        confirmText: "إنشاء طلب جديد",
        onConfirm: () => {
          setEditingOrder(null);
          setOrderPrefillDraft({ notes: `باركود: ${code}` });
          setIsFormOpen(true);
        },
      });
    },
    [showDialog]
  );

  useEffect(() => {
    handleSmartBarcodeLookupRef.current = handleSmartBarcodeLookup;
  }, [handleSmartBarcodeLookup]);

  const flushPendingQuickEntries = useCallback(async () => {
    const entries = await consumePendingAndroidQuickEntries();
    if (!entries || entries.length === 0) return;

    const state = useAppStore.getState();
    const existingExpIds = new Set(state.expenses.map((e) => e.id));
    const existingNoteIds = new Set(state.notes.map((n) => n.id));
    const newExpenses: Expense[] = [];
    const newNotes: Note[] = [];

    for (const entry of entries) {
      const nowIso = entry.createdAt || new Date().toISOString();
      if (entry.kind === "expense" && !existingExpIds.has(entry.id)) {
        newExpenses.push({
          id: entry.id,
          title: entry.title || "مصروف سريع",
          amount: Number(entry.amount) || 0,
          category: (entry.category as any) || "other",
          date: nowIso,
          paymentMethod: "cash",
          lastModified: nowIso,
          isDeleted: false,
        });
      } else if (entry.kind === "note" && !existingNoteIds.has(entry.id)) {
        newNotes.push({
          id: entry.id,
          title: entry.title || "ملاحظة سريعة",
          content: entry.content || entry.title || "",
          images: [],
          reminderDate: "",
          createdAt: nowIso,
          color: "amber",
          isPinned: false,
          tags: ["اختصار_سريع"],
          lastModified: nowIso,
          isDeleted: false,
        });
      }
    }

    if (newExpenses.length === 0 && newNotes.length === 0) return;

    await handleDataChange(
      state.orders,
      [...newNotes, ...state.notes],
      state.employees,
      state.inventory,
      [...newExpenses, ...state.expenses],
      state.sales,
      state.customers,
      state.notifications
    );
    playSuccess();
    hapticNotificationSuccess();
  }, [handleDataChange]);

  const flushPendingShareTargets = useCallback(async () => {
    let rawShare: {
      text?: string;
      subject?: string;
      images?: string[];
    } | null = null;

    if (Capacitor.isNativePlatform()) {
      rawShare = await consumePendingAndroidShareTarget();
    } else {
      rawShare = await backgroundSync.consumePendingWebShareTarget();
    }

    if (!rawShare) return;
    const draft = parseSharedContentToOrderDraft(
      rawShare.text,
      rawShare.subject,
      rawShare.images || []
    );
    closeAllModals();
    setEditingOrder(null);
    setOrderPrefillDraft(draft);
    setIsFormOpen(true);
    playSuccess();
  }, [closeAllModals]);

  const handleShortcutAction = useCallback(
    (action: string | null, extraCode?: string) => {
      if (!action) return;
      const dedupKey = `${action}::${extraCode || ""}`;
      const now = Date.now();
      if (
        lastShortcutExecRef.current.key === dedupKey &&
        now - lastShortcutExecRef.current.ts < 1200
      ) {
        return;
      }
      lastShortcutExecRef.current = { key: dedupKey, ts: now };
      closeAllModals();
      switch (action) {
        case "barcode":
          setShowScanner(true);
          break;
        case "scan_lookup":
          if (extraCode) {
            handleSmartBarcodeLookup(extraCode);
          } else {
            setShowScanner(true);
          }
          break;
        case "custom_barcode":
          setIsCustomBarcodeOpen(true);
          break;
        case "quick_expense":
          setQuickMiniEntry({ isOpen: true, mode: "expense" });
          break;
        case "quick_note":
          setQuickMiniEntry({ isOpen: true, mode: "note" });
          break;
        case "new_order":
          setOrderPrefillDraft(null);
          setEditingOrder(null);
          setIsFormOpen(true);
          break;
        case "pos":
          setInventoryInitialView("pos");
          setIsInventoryPosOnly(true);
          setIsInventoryOpen(true);
          break;
        case "deliveries_today":
          setSearchTerm("");
          setFilter("ATTENTION");
          window.scrollTo({ top: 0, behavior: "smooth" });
          break;
        case "calendar":
          setIsCalendarOpen(true);
          break;
        case "employees":
          if (appSettings.pin) {
            setPinVerifyModal({
              isOpen: true,
              onSuccess: () => setIsEmployeesOpen(true),
            });
          } else {
            setIsEmployeesOpen(true);
          }
          break;
        case "expenses":
          if (appSettings.pin) {
            setPinVerifyModal({
              isOpen: true,
              onSuccess: () => setIsExpensesOpen(true),
            });
          } else {
            setIsExpensesOpen(true);
          }
          break;
        case "stats":
          if (appSettings.pin) {
            setPinVerifyModal({
              isOpen: true,
              onSuccess: () => setIsStatsOpen(true),
            });
          } else {
            setIsStatsOpen(true);
          }
          break;
        case "customers":
          setCustomerToView("");
          setIsCustomersOpen(true);
          break;
        case "open_order": {
          const targetId = (extraCode || "").trim();
          const state = useAppStore.getState();
          const targetOrder = targetId
            ? state.orders.find((o) => !o.isDeleted && o.id === targetId)
            : undefined;
          if (targetOrder) {
            setFilter("ALL");
            setHighlightOrderId(targetOrder.id);
            setEditingOrder(targetOrder);
            setIsFormOpen(true);
          }
          break;
        }
        case "cloud_sync":
          void handleFullRefresh();
          break;
        case "share_import":
          void flushPendingShareTargets();
          break;
        case "search":
          setTimeout(() => searchInputRef.current?.focus(), 300);
          break;
        case "inventory":
          if (appSettings.pin) {
            setPinVerifyModal({
              isOpen: true,
              onSuccess: () => {
                setInventoryInitialView("list");
                setIsInventoryPosOnly(false);
                setIsInventoryOpen(true);
              },
            });
          } else {
            setInventoryInitialView("list");
            setIsInventoryPosOnly(false);
            setIsInventoryOpen(true);
          }
          break;
        case "settings":
          setSettingsInitialTab("app");
          setSettingsAutoExpandManual(false);
          setIsSettingsOpen(true);
          break;
      }
    },
    [
      appSettings.pin,
      closeAllModals,
      flushPendingShareTargets,
      handleSmartBarcodeLookup,
    ]
  );

  useEffect(() => {
    handleShortcutActionRef.current = handleShortcutAction;
  }, [handleShortcutAction]);

  const flushPendingQuickEntriesRef = useRef(flushPendingQuickEntries);
  useEffect(() => {
    flushPendingQuickEntriesRef.current = flushPendingQuickEntries;
  }, [flushPendingQuickEntries]);

  const flushPendingShareTargetsRef = useRef(flushPendingShareTargets);
  useEffect(() => {
    flushPendingShareTargetsRef.current = flushPendingShareTargets;
  }, [flushPendingShareTargets]);

  const handledInitialLaunchRef = useRef(false);

  // Consume initial URL shortcut, pending native shortcuts/entries/shares once store data finishes loading
  useEffect(() => {
    if (isLoading) return;

    const runPendingFlows = async () => {
      if (!handledInitialLaunchRef.current) {
        handledInitialLaunchRef.current = true;
        try {
          const url = new URL(window.location.href);
          const sc = url.searchParams.get("shortcut");
          const codeParam = url.searchParams.get("code") || undefined;
          if (sc) {
            url.searchParams.delete("shortcut");
            url.searchParams.delete("code");
            window.history.replaceState(
              window.history.state || { isAppRootAnchor: true, trapDepth: 0 },
              "",
              url.pathname + url.search + url.hash
            );
            handleShortcutActionRef.current(sc, codeParam);
          }
        } catch {}
      }

      if (Capacitor.isNativePlatform()) {
        const pendingSc = await consumePendingAndroidShortcut();
        if (pendingSc?.action) {
          handleShortcutActionRef.current(pendingSc.action, pendingSc.code);
        }
        await flushPendingQuickEntriesRef.current();
      }
      await flushPendingShareTargetsRef.current();
    };

    void runPendingFlows();
  }, [isLoading]);

  // Register live cross-platform shortcut/share/quick-entry listeners once
  useEffect(() => {
    const onAndroidShortcut = (e: Event) => {
      const detail = (e as CustomEvent<string>).detail;
      if (detail) handleShortcutActionRef.current(detail);
    };
    const onAndroidShortcutPayload = (e: Event) => {
      const detail = (e as CustomEvent<{ action?: string; code?: string }>).detail;
      if (detail?.action) {
        handleShortcutActionRef.current(detail.action, detail.code);
      }
    };

    window.addEventListener("android-shortcut", onAndroidShortcut);
    window.addEventListener("android-shortcut-payload", onAndroidShortcutPayload);
    window.addEventListener("ios-shortcut-payload", onAndroidShortcutPayload);

    let capAppUrlHandle: { remove: () => Promise<void> } | null = null;
    let capStateHandle: { remove: () => Promise<void> } | null = null;
    let quickEntryListener: { remove: () => Promise<void> } | null = null;
    let shareListener: { remove: () => Promise<void> } | null = null;

    if (Capacitor.isNativePlatform()) {
      CapacitorApp.addListener("appUrlOpen", (data) => {
        try {
          if (
            data.url &&
            (data.url.includes("access_token=") ||
              data.url.includes("code=") ||
              data.url.includes("oauth2redirect")) &&
            !data.url.includes("shortcut=")
          ) {
            return;
          }
          const parsed = new URL(data.url);
          const sc = parsed.searchParams.get("shortcut");
          const codeParam = parsed.searchParams.get("code") || undefined;
          if (sc && !useAppStore.getState().isLoading) {
            handleShortcutActionRef.current(sc, codeParam);
          }
        } catch {}
      })
        .then((h) => {
          capAppUrlHandle = h;
        })
        .catch(() => {});

      CapacitorApp.addListener("appStateChange", async (state) => {
        if (state.isActive && !useAppStore.getState().isLoading) {
          const pendingSc = await consumePendingAndroidShortcut();
          if (pendingSc?.action) {
            handleShortcutActionRef.current(pendingSc.action, pendingSc.code);
          }
          await flushPendingQuickEntriesRef.current();
          await flushPendingShareTargetsRef.current();
        }
      })
        .then((h) => {
          capStateHandle = h;
        })
        .catch(() => {});

      const plugin = getNativeBackgroundNotificationsPlugin();
      if (plugin?.addListener) {
        plugin
          .addListener("quickEntriesQueued", () => {
            if (!useAppStore.getState().isLoading) {
              void flushPendingQuickEntriesRef.current();
            }
          })
          .then((h) => {
            quickEntryListener = h;
          })
          .catch(() => {});
        plugin
          .addListener("shareTargetReceived", () => {
            if (!useAppStore.getState().isLoading) {
              void flushPendingShareTargetsRef.current();
            }
          })
          .then((h) => {
            shareListener = h;
          })
          .catch(() => {});
      }
    }

    return () => {
      window.removeEventListener("android-shortcut", onAndroidShortcut);
      window.removeEventListener("android-shortcut-payload", onAndroidShortcutPayload);
      window.removeEventListener("ios-shortcut-payload", onAndroidShortcutPayload);
      capAppUrlHandle?.remove().catch(() => {});
      capStateHandle?.remove().catch(() => {});
      quickEntryListener?.remove().catch(() => {});
      shareListener?.remove().catch(() => {});
    };
  }, []);

  // Keep Android Home Screen Widget & Dynamic Launcher Shortcuts synchronized
  useEffect(() => {
    if (isLoading) return;
    void updateAndroidWidgetStats(orders, sales, appSettings);
    void syncAndroidDynamicShortcuts(orders, appSettings);
  }, [isLoading, orders, sales, appSettings]);
  const orderStats = useMemo(() => {
    let total = 0;
    let pending = 0;
    let inProgress = 0;
    let completed = 0;
    let delivered = 0;
    let urgent = 0;

    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const todayMs = today.getTime();
    const threshold = Math.max(0, Number(appSettings.urgentThreshold ?? 3));
    const msInDay = 86400000;

    for (let i = 0; i < orders.length; i++) {
      const o = orders[i];
      if (o.isDeleted) continue;
      total++;
      if (o.status === OrderStatus.PENDING) pending++;
      else if (o.status === OrderStatus.IN_PROGRESS) inProgress++;
      else if (o.status === OrderStatus.COMPLETED) completed++;
      else if (o.status === OrderStatus.DELIVERED) delivered++;

      if (
        o.status !== OrderStatus.COMPLETED &&
        o.status !== OrderStatus.DELIVERED
      ) {
        if (o.isUrgent) {
          urgent++;
        } else {
          const dueMs = parseDateStartOfDayMs(o.deliveryDate);
          if (dueMs !== null) {
            const diff = Math.round((dueMs - todayMs) / msInDay);
            if (diff <= threshold) {
              urgent++;
            }
          }
        }
      }
    }

    return {
      total,
      pending,
      inProgress,
      completed,
      delivered,
      urgentCount: urgent,
    };
  }, [orders, appSettings.urgentThreshold]);
  const urgentCount = orderStats.urgentCount;
  const pinnedNotes = useMemo(
    () => notes.filter((n) => n.isPinned && !n.isDeleted),
    [notes]
  );
  const handleNavigateFromSales = (
    target: "orders" | "customers",
    customerIdentifier: string
  ) => {
    setIsInventoryOpen(false);
    setTimeout(() => {
      if (target === "orders") {
        setSearchTerm(customerIdentifier);
        setFilter("ALL");
      } else {
        setCustomerToView(customerIdentifier);
        setIsCustomersOpen(true);
      }
    }, 300);
  };
  const sortedNotes = useMemo(() => {
    const nowMs = Date.now();
    return [...notes].sort((a, b) => {
      // 1. Pins always at top
      if (a.isPinned && !b.isPinned) return -1;
      if (!a.isPinned && b.isPinned) return 1;

      // 2. Priority scoring
      const getNoteScore = (n: Note) => {
        if (n.isDeleted) return 10;
        if (!n.reminderDate) return 4; // Done or general note

        const dueMs = safeTimestampMs(n.reminderDate);
        if (dueMs > 0 && dueMs < nowMs) return 1; // "المتاخر اعلي"

        // "معادها لسه مجاش اعلي"
        return 2;
      };

      const scoreA = getNoteScore(a);
      const scoreB = getNoteScore(b);

      if (scoreA !== scoreB) return scoreA - scoreB;

      // Secondary sort: earliest reminder first for active ones
      if (scoreA === 1 || scoreA === 2) {
        return (
          safeTimestampMs(a.reminderDate) -
          safeTimestampMs(b.reminderDate)
        );
      }

      // Latest created at top for others
      return safeTimestampMs(b.createdAt) - safeTimestampMs(a.createdAt);
    });
  }, [notes]);

  const filteredOrders = useMemo(() => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const todayMs = today.getTime();
    const threshold = Math.max(0, Number(appSettings.urgentThreshold ?? 3));
    const cleanSearch = normalizeSearchDigits(searchTerm.trim());
    const cleanSearchCompact = cleanSearch.replace(/\s+/g, "");

    const filtered = orders.filter((order) => {
      if (order.isDeleted) return false;
      if (filter === "ATTENTION") {
        if (
          order.status === OrderStatus.COMPLETED ||
          order.status === OrderStatus.DELIVERED
        )
          return false;
        if (order.isUrgent) return true;
        const dueMs = parseDateStartOfDayMs(order.deliveryDate);
        if (dueMs !== null) {
          const diffDays = Math.round((dueMs - todayMs) / 86400000);
          if (diffDays <= threshold) return true;
        }
        return false;
      }
      if (filter !== "ALL" && order.status !== filter) return false;
      if (!cleanSearch) return true;
      const normalizedName = normalizeSearchDigits(order.customerName || "");
      const normalizedPhone = normalizeSearchDigits(order.phone || "").replace(/\s+/g, "");
      const normalizedId = normalizeSearchDigits(order.id || "");
      return (
        normalizedName.includes(cleanSearch) ||
        (cleanSearchCompact.length > 0 && normalizedPhone.includes(cleanSearchCompact)) ||
        normalizedId.includes(cleanSearch)
      );
    });

    const normalizeAppointmentKey = (val?: string): string => {
      const normalized = normalizeSearchDigits((val || "").trim());
      return normalized;
    };

    return filtered.sort((a, b) => {
      if (highlightOrderId) {
        if (a.id === highlightOrderId) return -1;
        if (b.id === highlightOrderId) return 1;
      }
      const getScore = (o: Order) => {
        if (o.status === OrderStatus.DELIVERED) return 10;
        if (o.status === OrderStatus.COMPLETED) return 6;
        let diff = 999;
        const dueMs = parseDateStartOfDayMs(o.deliveryDate);
        if (dueMs !== null) {
          diff = Math.round((dueMs - todayMs) / 86400000);
        }
        if (o.isUrgent) return 0;
        if (diff < 0) return 1;
        if (diff === 0) return 2;
        if (diff <= threshold) return 3;
        if (o.status === OrderStatus.IN_PROGRESS) return 4;
        return 5;
      };
      const scoreA = getScore(a);
      const scoreB = getScore(b);
      if (scoreA !== scoreB) return scoreA - scoreB;

      const dateA = parseDateStartOfDayMs(a.deliveryDate) ?? 0;
      const dateB = parseDateStartOfDayMs(b.deliveryDate) ?? 0;
      if (dateA !== dateB) {
        if (dateA === 0) return 1;
        if (dateB === 0) return -1;
        return scoreA === 10 ? dateB - dateA : dateA - dateB;
      }

      if (scoreA < 10) {
        const apptA = normalizeAppointmentKey(a.appointmentTime);
        const apptB = normalizeAppointmentKey(b.appointmentTime);
        if (apptA !== apptB) {
          if (!apptA) return 1;
          if (!apptB) return -1;
          return apptA.localeCompare(apptB);
        }
        const statusRank = (s: OrderStatus) =>
          s === OrderStatus.IN_PROGRESS ? 0 : s === OrderStatus.PENDING ? 1 : 2;
        const rankDiff = statusRank(a.status) - statusRank(b.status);
        if (rankDiff !== 0) return rankDiff;
      }

      return (
        safeTimestampMs(b.receivedDate) - safeTimestampMs(a.receivedDate)
      );
    });
  }, [
    orders,
    filter,
    searchTerm,
    appSettings.urgentThreshold,
    highlightOrderId,
  ]);

  // Pre-compute customer loyalty points once (O(N)) instead of scanning all orders inside every OrderCard (O(N^2))
  const loyaltyPointsByCustomer = useMemo(() => {
    const totals = new Map<string, number>();
    for (let i = 0; i < orders.length; i++) {
      const o = orders[i];
      const name = o.customerName;
      if (!name) continue;
      totals.set(name, (totals.get(name) || 0) + (parseFloat(o.deposit) || 0));
    }
    const points = new Map<string, number>();
    totals.forEach((total, name) => {
      points.set(name, Math.floor(total / 100));
    });
    return points;
  }, [orders]);

  // Progressive rendering cap so large shops never mount hundreds of heavy cards simultaneously
  const [visibleOrdersCount, setVisibleOrdersCount] = useState(40);
  useEffect(() => {
    setVisibleOrdersCount(40);
  }, [filter, searchTerm]);
  const visibleOrders = useMemo(
    () =>
      filteredOrders.length > visibleOrdersCount
        ? filteredOrders.slice(0, visibleOrdersCount)
        : filteredOrders,
    [filteredOrders, visibleOrdersCount]
  );

  const handleConvertNoteToOrder = (note: Note) => {
    const noteBody =
      note.content?.trim() ||
      (note.isChecklist && note.checklistItems?.length
        ? note.checklistItems
            .map((i) => `${i.isChecked ? "✓ " : ""}${i.text}`)
            .join("\n")
        : "");
    setEditingOrder(null);
    setOrderPrefillDraft({
      customerName: note.title || "",
      notes: noteBody,
      images: [...(note.images || [])],
      isUrgent: Boolean(note.isPinned),
    });
    setIsFormOpen(true);
    setIsNotesOpen(false);
  };
  const handleEditOrder = useCallback(
    (o: Order) => {
      setEditingOrder(o);
      setOrderPrefillDraft(null);
      setIsFormOpen(true);
      if (o.id && o.customerName) {
        const activePatch = {
          lastActiveOrderId: o.id,
          lastActiveCustomerName: o.customerName,
        };
        void updateSettings(activePatch, { preserveLastModified: true });
        setAppSettings((prev) => ({ ...prev, ...activePatch }));
      }
    },
    [updateSettings]
  );
  const handleQuickBackup = async () => {
    if (!hasData) {
      showDialog({
        title: "لا توجد بيانات",
        message: "لا توجد بيانات مسجلة لتصديرها حالياً.",
        variant: "info",
      });
      return;
    }
    playClick();
    hapticImpactLight();
    try {
      const exported = await storage.exportData(
        orders,
        notes,
        employees,
        inventory,
        expenses,
        sales,
        customers,
        notifications,
        heldOrders,
        appSettings,
        galleryItems
      );
      if (exported) {
        storage.logActivity("BACKUP", "تصدير نسخة احتياطية محلية سريعة");
        playSuccess();
        hapticNotificationSuccess();
      }
    } catch (err: any) {
      playError();
      hapticNotificationError();
      showDialog({
        title: "خطأ في التصدير",
        message: formatArabicError(err, "تعذر تصدير ملف النسخة الاحتياطية."),
        variant: "danger",
      });
    }
  };

  const handleNotificationAction = (
    notification: AppNotification,
    action: "done" | "snooze" | "postpone" | "disable" | "mark_read"
  ) => {
    const targetId = notification.targetId;
    const nowIso = new Date().toISOString();
    const repeatHours = Math.max(
      1,
      appSettings.repeatIntervalHours || appSettings.reminderInterval || 4
    );

    if (action === "mark_read") {
      playClick();
      hapticImpactLight();
      const updatedNotifications = notifications.map((n) =>
        n.id === notification.id ||
        (targetId && n.targetId === targetId && n.type === notification.type)
          ? { ...n, isRead: true, lastModified: nowIso }
          : n
      );
      if (targetId) {
        void clearAlertCooldownsForTarget(notification.type, targetId);
      }
      setEphemeralNotifications((prev) =>
        prev.filter((p) => p.id !== notification.id && p.targetId !== targetId)
      );
      handleDataChange(
        orders,
        notes,
        employees,
        inventory,
        expenses,
        sales,
        customers,
        updatedNotifications
      );
      void syncAllScheduledNotifications();
      return;
    }

    if (!targetId) return;

    let updatedOrders = [...orders];
    let updatedNotes = [...notes];
    let updatedInventory = [...inventory];
    let notificationHandled = false;

    if (action === "done") {
      if (notification.type === "order") {
        const orderIndex = updatedOrders.findIndex((o) => o.id === targetId);
        if (orderIndex > -1) {
          updatedOrders[orderIndex] = {
            ...updatedOrders[orderIndex],
            status: OrderStatus.DELIVERED,
            lastModified: nowIso,
          };
          notificationHandled = true;
        }
      } else if (notification.type === "note") {
        const noteIndex = updatedNotes.findIndex((n) => n.id === targetId);
        if (noteIndex > -1) {
          updatedNotes[noteIndex] = {
            ...updatedNotes[noteIndex],
            reminderDate: "",
            lastModified: nowIso,
          };
          notificationHandled = true;
        }
      }
    } else if (action === "snooze" && notification.type === "note") {
      const noteIndex = updatedNotes.findIndex((n) => n.id === targetId);
      if (noteIndex > -1) {
        const newTime = new Date(Date.now() + 60 * 60 * 1000).toISOString();
        updatedNotes[noteIndex] = {
          ...updatedNotes[noteIndex],
          reminderDate: newTime,
          lastModified: nowIso,
        };
        recordSnoozeUntil(`note_${targetId}`, Date.now() + 60 * 60 * 1000);
        notificationHandled = true;
      }
    } else if (action === "snooze" && notification.type === "inventory") {
      recordSnoozeUntil(
        `inventory_${targetId}`,
        Date.now() + repeatHours * 60 * 60 * 1000
      );
      notificationHandled = true;
    } else if (action === "postpone" && notification.type === "order") {
      const orderIndex = updatedOrders.findIndex((o) => o.id === targetId);
      if (orderIndex > -1) {
        const order = updatedOrders[orderIndex];
        const newDate = new Date();
        newDate.setDate(newDate.getDate() + 2);
        const newDateStr = formatLocalYMD(newDate);
        updatedOrders[orderIndex] = {
          ...updatedOrders[orderIndex],
          deliveryDate: newDateStr,
          lastModified: nowIso,
        };
        notificationHandled = true;

        // Trigger WhatsApp contact and postponement notification to the customer
        if (order.phone) {
          const msg = `مرحباً ${
            order.customerName
          }،\nنعتذر عن التأخير. تم تأجيل موعد تسليم طلبك (${
            order.orderType
          }) إلى يوم ${newDate.toLocaleDateString("ar-EG", {
            weekday: "long",
            day: "numeric",
            month: "long",
          })} لظروف العمل. شكراً لتفهمكم. 🙏`;
          void openWhatsAppChat({ phone: order.phone, text: msg });
        }
      }
    } else if (action === "disable" && notification.type === "inventory") {
      const itemIndex = updatedInventory.findIndex((i) => i.id === targetId);
      if (itemIndex > -1) {
        updatedInventory[itemIndex] = {
          ...updatedInventory[itemIndex],
          isDisabled: true,
          lastModified: nowIso,
        };
        notificationHandled = true;
      }
    }

    if (notificationHandled) {
      playSuccess();
      hapticNotificationSuccess();
      const shouldOnlyMarkRead =
        action === "snooze" && notification.type === "inventory";
      const updatedNotifications = notifications.map((n) =>
        n.id === notification.id ||
        (n.targetId === targetId && n.type === notification.type)
          ? {
              ...n,
              isRead: true,
              isDeleted: shouldOnlyMarkRead ? Boolean(n.isDeleted) : true,
              lastModified: nowIso,
            }
          : n
      );
      void clearAlertCooldownsForTarget(notification.type, targetId);
      setEphemeralNotifications((prev) =>
        prev.filter((p) => p.id !== notification.id && p.targetId !== targetId)
      );
      handleDataChange(
        updatedOrders,
        updatedNotes,
        employees,
        updatedInventory,
        expenses,
        sales,
        customers,
        updatedNotifications
      );
      void syncAllScheduledNotifications();
    }
  };

  if (isLoading) {
    const splashBg = (appSettings.splashBgColor || "").trim() || "#0f172a";
    const isLightSplash = /^#([0-9a-f]{6})$/i.test(splashBg) && (() => {
      const h = splashBg.slice(1);
      const lum = 0.299 * parseInt(h.slice(0, 2), 16) + 0.587 * parseInt(h.slice(2, 4), 16) + 0.114 * parseInt(h.slice(4, 6), 16);
      return lum > 170;
    })();
    return (
      <div
        className={`fixed inset-0 z-[2000] flex flex-col items-center justify-center p-4 pt-[calc(1rem+env(safe-area-inset-top))] pb-[env(safe-area-inset-bottom)] ${
          isLightSplash ? "text-slate-900" : "text-white"
        }`}
        style={{ backgroundColor: splashBg }}
      >
        <div className="text-center max-w-sm w-full space-y-4">
          <Logo
            src={appSettings.logo}
            logoBgColor={appSettings.logoBgColor}
            logoMaskColor={appSettings.logoMaskColor}
            className="w-32 h-32 mx-auto mb-4 object-contain animate-pulse"
          />
          <h2
            className={`font-bold text-lg ${
              isLightSplash ? "text-slate-800" : "text-slate-200"
            }`}
          >
            جاري التحميل . . .
          </h2>
        </div>
        <ExitAppToast />
      </div>
    );
  }

  return (
    <>
      <PrivacyModal />
      <TermsModal />
      <AboutModal />
      <input
        ref={importInputRef}
        type="file"
        className="hidden"
        accept=".json,.txt,.csv,application/json,text/plain,text/csv"
        onChange={handleImport}
      />
      <Suspense fallback={<ModalLoadingFallback />}>
      {showWelcome && (
        <WelcomeModal
          isOpen={showWelcome}
          onClose={handleCloseWelcome}
          logo={appSettings.logo}
          appName={appSettings.appName}
          appDescription={appSettings.appDescription}
          onOpenPrivacy={() => setPrivacyOpen(true)}
          onOpenTerms={() => setTermsOpen(true)}
          onOpenAbout={() => setAboutOpen(true)}
        />
      )}
      {isLocked && (
        <LockScreen
          pin={appSettings.pin}
          onUnlock={handleUnlock}
          logo={appSettings.logo}
          appName={appSettings.appName}
          userName={appSettings.googleDriveConnectedUser?.name}
        />
      )}
      {showScanner && (
        <QRScannerModal
          isOpen={showScanner}
          onClose={() => setShowScanner(false)}
          onScan={handleScanResult}
        />
      )}
      {isStatsOpen && (
        <StatsDashboard
          isOpen={isStatsOpen}
          onClose={() => setIsStatsOpen(false)}
          orders={orders}
          sales={sales}
          expenses={expenses}
          employees={employees}
          inventory={inventory}
          notes={sortedNotes}
          onUpdateExpenses={handleExpensesChange}
          onOpenInventory={(targetView = "list") => {
            setIsStatsOpen(false);
            setIsInventoryPosOnly(targetView === "pos");
            setInventoryInitialShowReturn(false);
            setInventoryInitialView(targetView);
            setIsInventoryOpen(true);
          }}
          onOpenPosSettings={() => {
            setIsStatsOpen(false);
            setSettingsInitialTab("pos");
            setIsSettingsOpen(true);
          }}
          onOpenPermissions={() => {
            setIsStatsOpen(false);
            setIsPermissionsOpen(true);
          }}
          onOpenCalendar={() => {
            setIsStatsOpen(false);
            setIsCalendarOpen(true);
          }}
          onOpenEmployees={() => {
            setIsStatsOpen(false);
            verifyPinAndAction(() => setIsEmployeesOpen(true));
          }}
          onOpenExpenses={() => {
            setIsStatsOpen(false);
            verifyPinAndAction(() => setIsExpensesOpen(true));
          }}
        />
      )}
      {quickMiniEntry.isOpen && (
        <QuickMiniEntryModal
          isOpen={quickMiniEntry.isOpen}
          initialMode={quickMiniEntry.mode}
          onClose={() => setQuickMiniEntry((prev) => ({ ...prev, isOpen: false }))}
          onSaveQuickExpense={async (expense) => {
            handleExpensesChange([expense, ...useAppStore.getState().expenses]);
            playSuccess();
            hapticNotificationSuccess();
          }}
          onSaveQuickNote={async (note) => {
            handleSaveNote(note);
            playSuccess();
            hapticNotificationSuccess();
          }}
          onOpenFullSection={(mode) => {
            if (mode === "expense") {
              setIsExpensesOpen(true);
            } else {
              setIsNotesOpen(true);
            }
          }}
        />
      )}
      </Suspense>
      <ConfirmModal
        isOpen={deleteOrderConfirm.isOpen}
        title="حذف الطلب"
        message="هل أنت متأكد من حذف هذا الطلب نهائياً؟\nسيتم إعادة أي مواد مصروفة للمخزن."
        variant="danger"
        confirmText="نعم، حذف"
        onConfirm={() => {
          if (deleteOrderConfirm.id) confirmDelete(deleteOrderConfirm.id);
          setDeleteOrderConfirm({ isOpen: false, id: null });
        }}
        onCancel={() => setDeleteOrderConfirm({ isOpen: false, id: null })}
        zIndex={200}
      />
      <ConfirmModal />
      <AppUpdateProgressModal digitStyle={appSettings.numberFormatStyle} />
      {driveSaveStatus !== "idle" && (
        <div className="fixed top-[calc(0.85rem+env(safe-area-inset-top))] left-0 right-0 z-[2000] flex justify-center pointer-events-none px-4">
          <div
            className={`animate-slide-down rounded-full shadow-2xl backdrop-blur-md transition-all duration-300 border ${
              driveSaveStatus === "offline"
                ? "bg-slate-800/95 text-white border-slate-700/80 shadow-slate-950/50 px-6 py-2.5"
                : driveSaveStatus === "saved"
                ? "bg-white/95 dark:bg-slate-800/95 text-emerald-600 dark:text-emerald-400 border-emerald-200/70 dark:border-emerald-800/60 shadow-slate-950/20 px-6 pt-2.5 pb-2 min-w-[205px] max-w-[300px]"
                : driveSaveStatus === "error" ||
                  driveSaveStatus === "not-connected"
                ? "bg-white/95 dark:bg-slate-800/95 text-red-600 dark:text-red-400 border-red-100 dark:border-red-900/60 shadow-slate-950/20 px-6 py-2.5"
                : "bg-white/95 dark:bg-slate-800/95 text-amber-600 dark:text-amber-400 border-amber-200/70 dark:border-amber-800/60 shadow-slate-950/20 px-6 pt-2.5 pb-2 min-w-[205px] max-w-[300px]"
            }`}
          >
            <div className="flex items-center justify-center gap-2.5">
              {driveSaveStatus === "offline" && (
                <WifiOff size={18} className="shrink-0 text-white" />
              )}
              {(driveSaveStatus === "syncing" || driveSaveStatus === "pending") && (
                <RefreshCw size={18} className="animate-spin shrink-0" />
              )}
              {driveSaveStatus === "saved" && (
                <CheckCircle2 size={18} className="shrink-0" />
              )}
              {(driveSaveStatus === "error" ||
                driveSaveStatus === "not-connected") && (
                <CloudOff size={18} className="shrink-0" />
              )}

              <span className="text-sm font-black whitespace-nowrap">
                {driveSaveStatus === "offline" && "لا يوجد إنترنت"}
                {driveSaveStatus === "syncing" &&
                  (syncProgressState.progress > 0 && syncProgressState.progress <= 15
                    ? "جاري الاتصال..."
                    : "جاري المزامنة...")}
                {driveSaveStatus === "saved" && "اكتملت المزامنة"}
                {driveSaveStatus === "not-connected" && "غير متصل بالسحابة"}
                {driveSaveStatus === "error" && "تعذرت المزامنة السحابية"}
                {driveSaveStatus === "pending" && "جاري التجهيز للمزامنة..."}
              </span>
            </div>

            {(driveSaveStatus === "syncing" ||
              driveSaveStatus === "pending" ||
              driveSaveStatus === "saved") && (
              <div className="w-full mt-1.5 flex items-center gap-2">
                <div
                  className={`flex-1 h-1.5 rounded-full overflow-hidden ${
                    driveSaveStatus === "saved"
                      ? "bg-emerald-100 dark:bg-emerald-950/60"
                      : "bg-amber-100 dark:bg-amber-950/60"
                  }`}
                >
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${
                      driveSaveStatus === "saved"
                        ? "bg-emerald-600 dark:bg-emerald-400"
                        : "bg-amber-600 dark:bg-amber-400"
                    }`}
                    style={{
                      width: `${
                        driveSaveStatus === "saved"
                          ? 100
                          : Math.max(6, Math.min(100, syncProgressState.progress || 8))
                      }%`,
                    }}
                  />
                </div>
                <span
                  className={`text-[10px] font-black font-mono tabular-nums shrink-0 ${
                    driveSaveStatus === "saved"
                      ? "text-emerald-600 dark:text-emerald-400"
                      : "text-amber-600 dark:text-amber-400"
                  }`}
                >
                  {driveSaveStatus === "saved"
                    ? 100
                    : Math.max(0, Math.min(100, Math.round(syncProgressState.progress || 0)))}
                  %
                </span>
              </div>
            )}
          </div>
        </div>
      )}
      <div className="fixed top-0 left-0 right-0 z-[1500] p-4 pointer-events-none flex flex-col gap-2 items-center sm:items-end sm:right-4 sm:left-auto sm:max-w-md pt-12 overflow-hidden">
        {ephemeralNotifications.map((note) => (
          <SwipeableNotification
            key={note.id}
            note={note}
            onClick={() => handleNotificationClick(note)}
            onDismiss={() =>
              setEphemeralNotifications((prev) =>
                prev.filter((n) => n.id !== note.id)
              )
            }
          />
        ))}
      </div>
      {isWaitingForMobileAuth && (
        <div className="fixed inset-0 z-[200] bg-black/80 flex items-center justify-center p-6 text-center animate-fade-in">
          <div className="bg-white dark:bg-slate-900 p-6 rounded-2xl max-w-sm w-full shadow-2xl border border-slate-200 dark:border-slate-700">
            <div className="flex justify-center mb-4">
              <Logo
                src={appSettings.logo}
                className="w-32 h-32 object-contain animate-pulse"
              />
            </div>
            <h3 className="font-bold text-lg mb-2 text-slate-800 dark:text-white">
              جاري انتظار الربط...
            </h3>
            <div className="flex flex-col gap-3">
              <button
                onClick={manualCheckClipboard}
                className="bg-amber-600 text-white py-3 rounded-xl font-bold flex items-center justify-center gap-2 hover:bg-amber-700 transition"
              >
                <ClipboardPaste size={18} />
                فحص الحافظة يدوياً
              </button>
              <button
                onClick={() => setIsWaitingForMobileAuth(false)}
                className="text-red-500 font-bold text-sm py-2 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-lg transition"
              >
                إلغاء
              </button>
            </div>
          </div>
        </div>
      )}
      <SecurityPinModal
        isOpen={pinVerifyModal.isOpen}
        onClose={() => setPinVerifyModal({ isOpen: false, onSuccess: () => {} })}
        onSuccess={() => {
          const action = pinVerifyModal.onSuccess;
          setPinVerifyModal({ isOpen: false, onSuccess: () => {} });
          action();
        }}
        expectedPin={appSettings.pin || ""}
        appName={appSettings.appName || "أندرو"}
        title={pinVerifyModal.title || "التحقق من الهوية"}
        subtitle={
          pinVerifyModal.subtitle ||
          "هذا القسم مؤمن. يمكنك الدخول ببصمة الوجه أو الإصبع أو إدخال رمز PIN:"
        }
        confirmLabel="تأكيد الدخول"
        cancelLabel="إلغاء"
        variant="amber"
        lockScope="window_pin"
        zIndexClass="z-[110]"
        positioning="fixed"
      />
        <div
          ref={mainPullContainerRef}
          className={`min-h-screen pb-[calc(6rem+env(safe-area-inset-bottom))] md:pb-10 bg-slate-50/50 dark:bg-slate-900 transition-colors ${
            isLocked ? "blur-sm fixed w-full pointer-events-none select-none" : ""
          }`}
          onTouchStart={handleTouchStart}
          onTouchMove={handleTouchMove}
          onTouchEnd={handleTouchEnd}
        >
          {pullProgress > 0 && !isAnyModalOpen && (
            <div
              className="fixed top-0 left-0 right-0 z-[1000] flex justify-center pt-6 pointer-events-none transition-transform duration-100"
              style={{ transform: `translateY(${Math.round(pullProgress * 56)}px)` }}
            >
              <div
                className={`p-3 rounded-full shadow-2xl border border-slate-100 dark:border-slate-700 transition-all ${
                  pullProgress >= 0.8
                    ? "bg-amber-500 text-white animate-spin scale-110"
                    : "bg-white dark:bg-slate-800 text-slate-500 dark:text-slate-400"
                }`}
              >
                <RefreshCw
                  size={24}
                  style={
                    pullProgress >= 0.8
                      ? undefined
                      : { transform: `rotate(${Math.round(pullProgress * 225)}deg)` }
                  }
                />
              </div>
            </div>
          )}
          <header
            className={`bg-gradient-to-r from-slate-900 via-slate-850 to-slate-900 text-white shadow-xl shadow-slate-950/20 z-30 sticky top-0 pt-[calc(0.2rem+env(safe-area-inset-top))] border-b border-amber-500/25`}
          >
            <div className="container mx-auto px-3 py-2 flex justify-between items-center">
              <div
                className="flex items-center gap-4 cursor-pointer hover:opacity-95 transition group select-none active:scale-[0.98]"
                onClick={handleFullRefresh}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    handleFullRefresh();
                  }
                }}
                title="اضغط للتحديث والصعود للأعلى والمزامنة اليدوية الفورية"
              >
                <div className="w-[59px] h-[59px] sm:w-[67px] sm:h-[67px] md:w-[83px] md:h-[83px] lg:w-32 lg:h-32 flex items-center justify-center shrink-0 transition-transform group-hover:scale-105">
                  <Logo
                    key={appSettings.logo}
                    src={appSettings.logo}
                    variant="header"
                    className="w-full h-full object-contain drop-shadow-lg"
                  />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h1 className="font-black text-2xl bg-gradient-to-r from-amber-400 via-amber-300 to-amber-500 bg-clip-text text-transparent tracking-wide drop-shadow-sm">
                      {appSettings.appName || "أندرو"}
                    </h1>
                  </div>
                  <p className="text-xs text-amber-200/80 font-medium">
                    {appSettings.appDescription || "لا ندعي التميز بل نصنعه"}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <div className="hidden sm:flex desktop-header-extras hide-on-mobile-landscape items-center gap-2 mr-2 border-l border-slate-700 pl-2">
                  <button
                    onClick={() => {
                      playClick();
                      hapticImpactLight();
                      setIsCustomBarcodeOpen(true);
                    }}
                    className="p-2 text-slate-400 hover:text-white hover:bg-slate-800 rounded-lg"
                    title="طباعة الباركود والملصقات"
                  >
                    <QrCode size={20} />
                  </button>
                  <button
                    onClick={() => {
                      playClick();
                      hapticImpactLight();
                      setIsCalculatorOpen(true);
                    }}
                    className="p-2 text-slate-400 hover:text-white hover:bg-slate-800 rounded-lg"
                    title="حاسبة القماش"
                  >
                    <Scissors size={20} />
                  </button>
                  <button
                    onClick={() => {
                      playClick();
                      hapticImpactLight();
                      setIsCalendarOpen(true);
                    }}
                    className="p-2 text-slate-400 hover:text-white hover:bg-slate-800 rounded-lg"
                    title="تقويم العمل"
                  >
                    <CalendarDays size={20} />
                  </button>
                  <button
                    onClick={() => {
                      playClick();
                      hapticImpactLight();
                      verifyPinAndAction(() => setIsExpensesOpen(true));
                    }}
                    className="p-2 text-slate-400 hover:text-white hover:bg-slate-800 rounded-lg"
                    title="المصروفات"
                  >
                    <Wallet size={20} />
                  </button>
                  <button
                    onClick={() => {
                      playClick();
                      hapticImpactLight();
                      setIsPermissionsOpen(true);
                    }}
                    className="p-2 text-slate-400 hover:text-white hover:bg-slate-800 rounded-lg"
                    title="صلاحيات وأذونات النظام"
                  >
                    <ShieldCheck size={20} />
                  </button>
                </div>
                <div className="relative flex items-center">
                  <button
                    onClick={() => {
                      playClick();
                      hapticImpactLight();
                      setIsNotificationCenterOpen(!isNotificationCenterOpen);
                    }}
                    className="p-2 flex items-center justify-center shrink-0 bg-slate-800 hover:bg-slate-700 rounded-xl text-slate-300 transition-colors border border-slate-700 relative"
                    title="الإشعارات"
                  >
                    <Bell size={20} />
                    {unreadCount > 0 && (
                      <span className="absolute -top-1 -right-1 bg-red-500 text-white text-[9px] font-bold px-1.5 py-0.5 rounded-full border-2 border-slate-900 animate-pulse">
                        {unreadCount}
                      </span>
                    )}
                  </button>
                  <NotificationCenterModal
                    isOpen={isNotificationCenterOpen}
                    onClose={() => setIsNotificationCenterOpen(false)}
                    onNotificationClick={handleNotificationClick}
                    onAction={handleNotificationAction}
                    onOpenSettings={() => {
                      setIsNotificationCenterOpen(false);
                      verifyPinAndAction(() => {
                        setSettingsInitialTab("alerts");
                        setIsSettingsOpen(true);
                      });
                    }}
                    isDropdown={!isMobile}
                    onUpdateNotifications={(newNotifs) =>
                      handleDataChange(
                        orders,
                        notes,
                        employees,
                        inventory,
                        expenses,
                        sales,
                        customers,
                        newNotifs
                      )
                    }
                  />
                </div>
                <button
                  onClick={() => {
                    playClick();
                    hapticImpactLight();
                    setInventoryInitialView("pos");
                    setIsInventoryPosOnly(true);
                    setIsInventoryOpen(true);
                  }}
                  className="p-2 flex items-center justify-center shrink-0 bg-slate-800 hover:bg-slate-700 rounded-xl text-green-500 transition-colors border border-slate-700"
                  title="بيع سريع / كاشير"
                >
                  <ShoppingCart size={20} />
                </button>
                <button
                  onClick={() => {
                    playClick();
                    hapticImpactLight();
                    setIsNotesOpen(true);
                  }}
                  className="p-2 flex items-center justify-center shrink-0 bg-slate-800 hover:bg-slate-700 rounded-xl text-amber-500 transition-colors border border-slate-700"
                  title="الملاحظات"
                >
                  <NotebookPen size={20} />
                </button>
                <div className="hidden sm:flex desktop-header-extras hide-on-mobile-landscape gap-2 items-center">
                  <div className="relative">
                    <button
                      type="button"
                      onClick={() => {
                        playClick();
                        hapticImpactLight();
                        setShowDesktopMenu(!showDesktopMenu);
                      }}
                      aria-expanded={showDesktopMenu}
                      aria-haspopup="dialog"
                      className={`p-2 rounded-lg transition relative ${
                        showDesktopMenu
                          ? "bg-slate-800 text-white"
                          : "text-slate-400 hover:bg-slate-800 hover:text-white"
                      }`}
                      title="المزيد من الخيارات"
                    >
                      <MoreHorizontal size={20} />
                      {unreadCount > 0 && (
                        <span
                          className="absolute top-1 right-1 w-2 h-2 bg-red-500 rounded-full ring-2 ring-slate-900"
                          aria-hidden="true"
                        />
                      )}
                    </button>
                    <DesktopMoreMenu
                      isOpen={showDesktopMenu}
                      onClose={() => setShowDesktopMenu(false)}
                      unreadCount={unreadCount}
                      hasData={hasData}
                      hasPin={Boolean(appSettings.pin)}
                      isOnline={isOnline}
                      isDriveConnected={isDriveConnected}
                      driveSaveStatus={driveSaveStatus}
                      connectedEmail={appSettings.googleDriveConnectedUser?.email}
                      onOpenNotifications={() => setIsNotificationCenterOpen(true)}
                      onOpenPos={() => {
                        setInventoryInitialView("pos");
                        setIsInventoryPosOnly(true);
                        setIsInventoryOpen(true);
                      }}
                      onOpenInventory={() =>
                        verifyPinAndAction(() => {
                          setInventoryInitialView("list");
                          setIsInventoryPosOnly(false);
                          setIsInventoryOpen(true);
                        })
                      }
                      onOpenSalesHistory={() => {
                        setInventoryInitialView("sales");
                        setIsInventoryPosOnly(true);
                        setIsInventoryOpen(true);
                      }}
                      onOpenQuickReturn={() => setIsQuickReturnOpen(true)}
                      onOpenNotes={() => setIsNotesOpen(true)}
                      onOpenCustomers={() =>
                        verifyPinAndAction(() => setIsCustomersOpen(true))
                      }
                      onOpenEmployees={() =>
                        verifyPinAndAction(() => setIsEmployeesOpen(true))
                      }
                      onOpenExpenses={() =>
                        verifyPinAndAction(() => setIsExpensesOpen(true))
                      }
                      onOpenStats={() =>
                        verifyPinAndAction(() => setIsStatsOpen(true))
                      }
                      onOpenGallery={() => setIsGalleryOpen(true)}
                      onOpenBulkMessage={() => setIsBulkMsgOpen(true)}
                      onOpenCalendar={() => setIsCalendarOpen(true)}
                      onOpenCalculator={() => setIsCalculatorOpen(true)}
                      onOpenBarcode={() => setIsCustomBarcodeOpen(true)}
                      onOpenCloudHub={() => {
                        setIsCloudHubOpen(true);
                        if (isDriveConnected && navigator.onLine) {
                          googleDrive
                            .listBackups()
                            .then((files) => setCloudFiles(files || []))
                            .catch(() => {});
                        }
                      }}
                      onOpenPermissions={() => setIsPermissionsOpen(true)}
                      onExportBackup={handleQuickBackup}
                      onImportBackup={() => importInputRef.current?.click()}
                      hasOtaUpdateAvailable={hasAvailableDriveUpdate}
                      onOpenUpdates={() =>
                        verifyPinAndAction(() => {
                          setSettingsInitialTab("updates");
                          setSettingsAutoExpandManual(false);
                          setIsSettingsOpen(true);
                        })
                      }
                      onOpenSettings={() =>
                        verifyPinAndAction(() => {
                          setSettingsInitialTab("app");
                          setSettingsAutoExpandManual(false);
                          setIsSettingsOpen(true);
                        })
                      }
                      onLockApp={handleManualLock}
                      onQuickRefresh={handleFullRefresh}
                      playClick={playClick}
                      hapticLight={hapticImpactLight}
                    />
                  </div>
                  <button
                    onClick={() => {
                      playClick();
                      hapticImpactLight();
                      setIsFormOpen(true);
                      setEditingOrder(null);
                    }}
                    className="bg-gradient-to-r from-amber-500 via-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 text-white shadow-lg shadow-amber-500/25 hover:shadow-amber-500/40 px-4 py-2 rounded-xl font-bold flex items-center gap-2 text-sm transition-all hover:scale-[1.02] active:scale-[0.98]"
                    title="Alt+N"
                  >
                    <Plus size={18} /> طلب جديد
                  </button>
                </div>
              </div>
            </div>
          </header>

          <main className="container mx-auto px-4 py-6 mobile-landscape-padding-fix">
            <div className="flex flex-col md:flex-row gap-4 mb-6">
              <div className="relative flex-1 group">
                <div className="absolute right-0 top-0 h-full w-12 flex items-center justify-center pointer-events-none text-slate-400">
                  <Search size={18} />
                </div>
                 {searchTerm && (
                  <button
                    onClick={() => {
                      setSearchTerm("");
                      setFilter("ALL");
                      searchInputRef.current?.focus();
                    }}
                    className="absolute left-10 top-2 p-1 text-slate-400 hover:text-red-500 transition-colors rounded-lg hover:bg-slate-100 dark:hover:bg-slate-700 z-10"
                    title="مسح النص"
                  >
                    <X size={20} />
                  </button>
                )}
                <button
                  onClick={() => {
                    playClick();
                    hapticImpactLight();
                    setShowScanner(true);
                  }}
                  className="absolute left-2 top-2 p-1 text-slate-400 hover:text-amber-500 transition-colors rounded-lg hover:bg-slate-100 dark:hover:bg-slate-700"
                  title="مسح كود QR"
                >
                  <QrCode size={20} />
                </button>
                <input
                  ref={searchInputRef}
                  data-barcode-input="true"
                  type="text"
                  autoFocus={!isMobile && !Capacitor.isNativePlatform()}
                  placeholder={
                    isMobile
                      ? "بحث (اسم، هاتف، أو باركود)"
                      : "بحث (اسم، هاتف، أو امسح باركود) [Alt+F]"
                  }
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      const normalized = normalizeScannedBarcode(searchTerm);
                      if (normalized && normalized !== searchTerm) {
                        setSearchTerm(normalized);
                      }
                      (e.target as HTMLInputElement).blur();
                    }
                  }}
                  className="w-full pr-12 pl-20 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 dark:text-white focus:ring-2 focus:ring-amber-500 focus:border-amber-500 shadow-sm outline-none transition"
                />
              </div>
              <div className="flex gap-2 overflow-x-auto pb-2 no-scrollbar">
                {[
                  "ALL",
                  OrderStatus.PENDING,
                  OrderStatus.IN_PROGRESS,
                  OrderStatus.COMPLETED,
                  OrderStatus.DELIVERED,
                  "ATTENTION",
                ].map((s) => (
                  <button
                    key={s}
                    ref={(el) => {
                      filterButtonRefs.current[s] = el;
                    }}
                    onClick={() => {
                      playClick();
                      hapticImpactLight();
                      setFilter(s as any);
                    }}
                    className={`px-3.5 py-1.5 rounded-xl text-sm whitespace-nowrap flex items-center gap-2 font-bold transition-all shadow-sm ${
                      filter === s
                        ? "bg-gradient-to-r from-amber-500 to-amber-600 text-white shadow-md shadow-amber-500/25 scale-[1.02]"
                        : "bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-amber-400 dark:hover:border-amber-500/50 hover:text-amber-600 dark:hover:text-amber-400"
                    }`}
                  >
                    {s === "ATTENTION" ? (
                      <>
                        <AlertTriangle size={14} className="text-rose-500" /> تنبيهات
                      </>
                    ) : s === "ALL" ? (
                      "الكل"
                    ) : (
                      s
                    )}
                  </button>
                ))}
              </div>
            </div>
            <Greeting />
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-lg font-bold text-slate-700 dark:text-slate-200">
                الإحصائيات السريعة
              </h2>
              <button
                onClick={() => {
                  playClick();
                  hapticImpactLight();
                  verifyPinAndAction(() => setIsStatsOpen(true));
                }}
                className="text-sm text-amber-600 dark:text-amber-500 font-bold hover:underline flex items-center gap-1"
              >
                <TrendingUp size={16} /> تفاصيل أكثر
              </button>
            </div>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-6">
              <div
                onClick={() => {
                  playClick();
                  hapticImpactLight();
                  setFilter("ALL");
                }}
                className="bg-gradient-to-br from-white via-white to-blue-50/80 dark:from-slate-800 dark:to-blue-950/30 p-4 rounded-xl border border-blue-200/80 dark:border-blue-900/40 shadow-sm hover:shadow-md transition-all flex flex-col justify-between relative overflow-hidden group h-32 shrink-0 cursor-pointer hover:scale-[1.01] active:scale-[0.99]"
              >
                <div className="absolute top-0 left-0 w-16 h-16 pointer-events-none">
                  <div className="w-full h-full bg-blue-100/60 dark:bg-blue-900/20 rounded-br-full transition-transform group-hover:scale-110"></div>
                </div>
                <div className="text-xs text-blue-700 dark:text-blue-400 font-bold z-10 relative">
                  العدد الكلي
                </div>
                <div className="text-3xl font-black text-blue-950 dark:text-blue-100 z-10 relative mt-2">
                  {orderStats.total}
                </div>
              </div>
              <div
                onClick={() => {
                  playClick();
                  hapticImpactLight();
                  setFilter(OrderStatus.IN_PROGRESS);
                }}
                className="bg-gradient-to-br from-white via-white to-amber-50/80 dark:from-slate-800 dark:to-amber-950/30 p-4 rounded-xl border border-amber-200/80 dark:border-amber-900/40 shadow-sm hover:shadow-md transition-all flex flex-col justify-between relative overflow-hidden group h-32 shrink-0 cursor-pointer hover:scale-[1.01] active:scale-[0.99]"
              >
                <div className="absolute top-0 left-0 w-16 h-16 pointer-events-none">
                  <div className="w-full h-full bg-amber-100/60 dark:bg-amber-900/20 rounded-br-full transition-transform group-hover:scale-110"></div>
                </div>
                <div className="text-xs text-amber-700 dark:text-amber-400 font-bold z-10 relative">
                  قيد العمل
                </div>
                <div className="text-3xl font-black text-amber-600 dark:text-amber-400 z-10 relative mt-2">
                  {orderStats.inProgress}
                </div>
              </div>
              <div
                onClick={() => {
                  playClick();
                  hapticImpactLight();
                  setFilter(OrderStatus.COMPLETED);
                }}
                className="bg-gradient-to-br from-white via-white to-emerald-50/80 dark:from-slate-800 dark:to-emerald-950/30 p-4 rounded-xl border border-emerald-200/80 dark:border-emerald-900/40 shadow-sm hover:shadow-md transition-all flex flex-col justify-between relative overflow-hidden group h-32 shrink-0 cursor-pointer hover:scale-[1.01] active:scale-[0.99]"
              >
                <div className="absolute top-0 left-0 w-16 h-16 pointer-events-none">
                  <div className="w-full h-full bg-emerald-100/60 dark:bg-emerald-900/20 rounded-br-full transition-transform group-hover:scale-110"></div>
                </div>
                <div className="text-xs text-emerald-700 dark:text-emerald-400 font-bold z-10 relative">
                  جاهز
                </div>
                <div className="text-3xl font-black text-emerald-600 dark:text-emerald-400 z-10 relative mt-2">
                  {orderStats.completed}
                </div>
              </div>
              <div
                onClick={() => {
                  playClick();
                  hapticImpactLight();
                  setFilter("ATTENTION");
                }}
                className="bg-gradient-to-br from-rose-500 via-rose-500 to-rose-600 text-white p-4 rounded-xl shadow-lg shadow-rose-500/30 hover:shadow-rose-500/45 flex flex-col justify-between relative overflow-hidden h-32 shrink-0 cursor-pointer hover:scale-[1.02] transition-all"
              >
                <div className="absolute -left-4 -top-4 w-20 h-20 bg-white/10 rounded-full blur-xl pointer-events-none"></div>
                <div className="text-xs text-white/90 font-bold z-10 relative flex items-center justify-between">
                  تنبيهات العملاء <Bell size={14} className="opacity-80" />
                </div>
                <div className="text-3xl font-black z-10 relative mt-2">
                  {urgentCount}
                </div>
                {urgentCount > 0 && (
                  <div className="text-[9px] bg-white/20 px-2 py-0.5 rounded-full w-fit mt-1">
                    اضغط لعرضها
                  </div>
                )}
              </div>
            </div>
            {pinnedNotes.length > 0 && (
              <div className="mb-6 animate-fade-in">
                <div className="flex items-center gap-2 mb-3">
                  <Pin size={16} className="text-amber-500 fill-amber-500" />
                  <h3 className="text-sm font-bold text-slate-600 dark:text-slate-300">
                    ملاحظات مثبتة
                  </h3>
                </div>
                <div className="flex gap-3 overflow-x-auto pb-2 no-scrollbar">
                  {pinnedNotes.map((note) => (
                    <div
                      key={note.id}
                      onClick={() => {
                        playClick();
                        hapticImpactLight();
                        setIsNotesOpen(true);
                        setHighlightNoteId(note.id);
                      }}
                      className={`min-w-[160px] w-[160px] p-3 rounded-xl border border-b-4 cursor-pointer transition-all hover:-translate-y-1 active:scale-95 shadow-sm ${
                        NOTE_COLORS[note.color || "white"] ||
                        NOTE_COLORS["white"]
                      } dark:bg-slate-800 dark:border-slate-700`}
                    >
                      <h4 className="font-bold text-xs text-slate-800 dark:text-slate-200 line-clamp-1 mb-1">
                        {note.title || "بدون عنوان"}
                      </h4>
                      <p className="text-[10px] text-slate-600 dark:text-slate-400 line-clamp-3 leading-relaxed font-medium">
                        {note.content ||
                          (note.isChecklist ? "قائمة مهام..." : "")}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            )}
            {filteredOrders.length === 0 ? (
              <div className="col-span-full flex flex-col items-center justify-center py-16 px-6 rounded-3xl border-2 border-dashed border-slate-300 dark:border-slate-700 bg-white/50 dark:bg-slate-800/30 animate-fade-in group">
                <div className="w-24 h-24 bg-slate-100 dark:bg-slate-700 rounded-full flex items-center justify-center mb-6 group-hover:scale-110 transition-transform duration-300">
                  <Scissors
                    size={48}
                    className="text-slate-400 dark:text-slate-500 group-hover:text-amber-500 transition-colors"
                    strokeWidth={1.5}
                  />
                </div>
                <h3 className="text-xl font-bold text-slate-700 dark:text-slate-200 mb-2">
                  لا توجد طلبات
                </h3>
              </div>
            ) : (
              <>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 force-mobile-grid">
                  {visibleOrders.map((order) => (
                    <div
                      id={`order-${order.id}`}
                      key={order.id}
                      className="transition-all duration-300"
                    >
                      <OrderCard
                        order={order}
                        urgentThreshold={appSettings.urgentThreshold}
                        logo={appSettings.logo}
                        appName={appSettings.appName}
                        appDescription={appSettings.appDescription}
                        loyaltyPoints={loyaltyPointsByCustomer.get(order.customerName) || 0}
                        onEdit={handleEditOrder}
                        onDelete={handleDeleteRequest}
                        onStatusChange={handleStatusChangeRequest}
                        onPayRemaining={handlePayRemainingRequest}
                        onSendWhatsApp={handleSendWhatsApp}
                        enableWhatsApp={appSettings.enableWhatsApp}
                      />
                    </div>
                  ))}
                </div>
                {filteredOrders.length > visibleOrdersCount && (
                  <div className="mt-5 flex justify-center">
                    <button
                      type="button"
                      onClick={() => setVisibleOrdersCount((prev) => prev + 40)}
                      className="px-6 py-2.5 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 font-bold text-sm shadow-sm hover:border-amber-400 hover:text-amber-600 dark:hover:text-amber-400 transition"
                    >
                      عرض المزيد ({filteredOrders.length - visibleOrdersCount} متبقي)
                    </button>
                  </div>
                )}
              </>
            )}

            {/* Visible Footer containing Privacy Policy, Terms of Service, About link, and bilingual App Purpose */}
            <footer className="mt-4 mb-6 py-5 px-4 rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-white/70 dark:bg-slate-900/50 flex flex-col gap-3 text-[11px] text-slate-600 dark:text-slate-400">
              <div className="flex flex-col md:flex-row items-center justify-between gap-2 text-center md:text-right">
                <p className="font-bold text-slate-800 dark:text-slate-200 m-0">
                  {appSettings.appName || "أندرو"} — نظام إدارة محلات ومشاغل الخياطة وتفصيل الملابس (الويب، أندرويد، آيفون، ويندوز) مع المزامنة والتحديث الاختياري عبر Google Drive.
                </p>
                <p dir="ltr" className="text-[10.5px] text-slate-500 dark:text-slate-400 m-0">
                  <strong>{appSettings.appName || "أندرو"} (Andrew) v{liveAppVersion}</strong> Tailoring System · Offline-first across Web, Android, iOS &amp; Windows · Optional Google Drive &amp; Gmail sync.
                </p>
              </div>
              <div className="pt-3 border-t border-slate-200/70 dark:border-slate-800 flex flex-col md:flex-row items-center justify-between gap-3">
                <nav aria-label="Public Policies and Info" className="flex flex-wrap items-center justify-center gap-3 sm:gap-5">
                  <a
                    href="/privacy"
                    onClick={(e) => {
                      if (Capacitor.isNativePlatform() || isElectron()) {
                        e.preventDefault();
                        setPrivacyOpen(true);
                      }
                    }}
                    className="hover:text-amber-500 hover:underline transition font-bold font-sans flex items-center gap-1.5 bg-transparent border-none p-0 cursor-pointer text-slate-600 dark:text-slate-300 no-underline"
                  >
                    <ShieldCheck size={14} className="text-amber-500" />
                    سياسة الخصوصية · Privacy Policy
                  </a>
                  <span className="text-slate-300 dark:text-slate-700">|</span>
                  <a
                    href="/terms"
                    onClick={(e) => {
                      if (Capacitor.isNativePlatform() || isElectron()) {
                        e.preventDefault();
                        setTermsOpen(true);
                      }
                    }}
                    className="hover:text-amber-500 hover:underline transition font-bold font-sans flex items-center gap-1.5 bg-transparent border-none p-0 cursor-pointer text-slate-600 dark:text-slate-300 no-underline"
                  >
                    <ScrollText size={14} className="text-slate-400" />
                    شروط الخدمة · Terms of Service
                  </a>
                  <span className="text-slate-300 dark:text-slate-700">|</span>
                  <a
                    href="/about"
                    onClick={(e) => {
                      if (Capacitor.isNativePlatform() || isElectron()) {
                        e.preventDefault();
                        setAboutOpen(true);
                      }
                    }}
                    className="hover:text-amber-500 hover:underline transition font-bold font-sans flex items-center gap-1.5 bg-transparent border-none p-0 cursor-pointer text-slate-600 dark:text-slate-300 no-underline"
                  >
                    <Info size={14} className="text-slate-400" />
                    عن التطبيق · About
                  </a>
                </nav>
                <div className="font-sans text-[10px] text-slate-500 dark:text-slate-400 flex flex-wrap items-center justify-center gap-2">
                  <span>© 2026 {appSettings.appName || "أندرو"} (Andrew)</span>
                  <span aria-hidden="true">·</span>
                  <a href="mailto:ndrew7533@gmail.com" className="hover:text-amber-500 underline" dir="ltr">
                    ndrew7533@gmail.com
                  </a>
                </div>
              </div>
            </footer>
          </main>
          <MobileMoreMenu
            isOpen={showMobileMenu}
            onClose={() => setShowMobileMenu(false)}
            unreadCount={unreadCount}
            hasData={hasData}
            hasPin={Boolean(appSettings.pin)}
            isOnline={isOnline}
            isDriveConnected={isDriveConnected}
            driveSaveStatus={driveSaveStatus}
            connectedEmail={appSettings.googleDriveConnectedUser?.email}
            onOpenNotifications={() => setIsNotificationCenterOpen(true)}
            onOpenPos={() => {
              setInventoryInitialView("pos");
              setIsInventoryPosOnly(true);
              setIsInventoryOpen(true);
            }}
            onOpenInventory={() =>
              verifyPinAndAction(() => {
                setInventoryInitialView("list");
                setIsInventoryPosOnly(false);
                setIsInventoryOpen(true);
              })
            }
            onOpenSalesHistory={() => {
              setInventoryInitialView("sales");
              setIsInventoryPosOnly(true);
              setIsInventoryOpen(true);
            }}
            onOpenQuickReturn={() => setIsQuickReturnOpen(true)}
            onOpenNotes={() => setIsNotesOpen(true)}
            onOpenCustomers={() =>
              verifyPinAndAction(() => setIsCustomersOpen(true))
            }
            onOpenEmployees={() =>
              verifyPinAndAction(() => setIsEmployeesOpen(true))
            }
            onOpenExpenses={() =>
              verifyPinAndAction(() => setIsExpensesOpen(true))
            }
            onOpenStats={() =>
              verifyPinAndAction(() => setIsStatsOpen(true))
            }
            onOpenGallery={() => setIsGalleryOpen(true)}
            onOpenBulkMessage={() => setIsBulkMsgOpen(true)}
            onOpenCalendar={() => setIsCalendarOpen(true)}
            onOpenCalculator={() => setIsCalculatorOpen(true)}
            onOpenBarcode={() => setIsCustomBarcodeOpen(true)}
            onOpenCloudHub={() => {
              setIsCloudHubOpen(true);
              if (isDriveConnected && navigator.onLine) {
                googleDrive
                  .listBackups()
                  .then((files) => setCloudFiles(files || []))
                  .catch(() => {});
              }
            }}
            onOpenPermissions={() => setIsPermissionsOpen(true)}
            onExportBackup={handleQuickBackup}
            onImportBackup={() => importInputRef.current?.click()}
            hasOtaUpdateAvailable={hasAvailableDriveUpdate}
            onOpenUpdates={() =>
              verifyPinAndAction(() => {
                setSettingsInitialTab("updates");
                setSettingsAutoExpandManual(false);
                setIsSettingsOpen(true);
              })
            }
            onOpenSettings={() =>
              verifyPinAndAction(() => {
                setSettingsInitialTab("app");
                setSettingsAutoExpandManual(false);
                setIsSettingsOpen(true);
              })
            }
            onLockApp={handleManualLock}
            onQuickRefresh={handleFullRefresh}
            playClick={playClick}
            hapticLight={hapticImpactLight}
          />
          <Suspense fallback={<ModalLoadingFallback />}>
          {isSettingsOpen && (
            <SettingsModal
              isOpen={isSettingsOpen}
              settings={appSettings}
              initialTab={settingsInitialTab}
              onSave={handleSaveSettings}
              onInstantSave={handleInstantSaveSettings}
              onOpenPermissions={() => setIsPermissionsOpen(true)}
              onLiveSettingsChange={(updatedSettings) => {
                setAppSettings((prev) => ({ ...prev, ...updatedSettings }));
                // Merge onto current store state without overwriting from stale closure
                void updateSettings(updatedSettings);
                if (
                  updatedSettings.repeatIntervalHours !== undefined ||
                  updatedSettings.reminderInterval !== undefined
                ) {
                  updateSchedulerFrequency(
                    updatedSettings.repeatIntervalHours ?? updatedSettings.reminderInterval
                  );
                }
                if (
                  updatedSettings.repeatIntervalHours !== undefined ||
                  updatedSettings.reminderInterval !== undefined ||
                  updatedSettings.orderLeadDays !== undefined ||
                  updatedSettings.urgentThreshold !== undefined ||
                  updatedSettings.notificationHour !== undefined ||
                  updatedSettings.notificationMinute !== undefined ||
                  updatedSettings.lowStockAlerts !== undefined ||
                  updatedSettings.lowStockThreshold !== undefined ||
                  updatedSettings.enableSounds !== undefined ||
                  updatedSettings.enableNotificationSounds !== undefined
                ) {
                  void syncAllScheduledNotifications(
                    updatedSettings.repeatIntervalHours ?? updatedSettings.reminderInterval
                  );
                }
                if (updatedSettings.autoCheckUpdates === false) {
                  emitAutoUpdateState({ checking: false });
                }
                if (
                  updatedSettings.autoCheckUpdates === true ||
                  updatedSettings.autoInstallCloudUpdates === true
                ) {
                  setTimeout(() => {
                    void runAutomaticDriveOtaCheckRef.current?.(true);
                  }, 120);
                }
              }}
              onClose={() => {
                setIsSettingsOpen(false);
                setSettingsInitialTab("app");
              }}
              onCloudStatusChange={handleManualSyncTrigger}
              onConnectCloud={handleConnectCloud}
              onOpenCloudHub={() => {
                setIsSettingsOpen(false);
                setIsCloudHubOpen(true);
                if (isDriveConnected && navigator.onLine) {
                  googleDrive
                    .listBackups()
                    .then((files) => setCloudFiles(files || []))
                    .catch(() => {});
                }
              }}
              onForceCloudPush={(destructiveOverwrite = false) => {
                const state = useAppStore.getState();
                performCloudSync(
                  state.orders,
                  state.notes,
                  state.employees,
                  state.inventory,
                  state.expenses,
                  state.sales,
                  state.customers,
                  state.notifications,
                  state.heldOrders,
                  state.settings,
                  destructiveOverwrite ? "push" : "merge",
                  true,
                  !destructiveOverwrite
                );
              }}
              autoExpandManualCloud={settingsAutoExpandManual}
            />
          )}
          {isNotesOpen && (
            <NotesModal
              isOpen={isNotesOpen}
              notes={sortedNotes}
              onClose={() => {
                setIsNotesOpen(false);
                setHighlightNoteId(null);
              }}
              onSaveNote={handleSaveNote}
              onDeleteNote={handleDeleteNote}
              onEditingChange={setIsEditingNote}
              highlightId={highlightNoteId}
              onConvertToOrder={handleConvertNoteToOrder}
            />
          )}
          {isEmployeesOpen && (
            <EmployeesModal
              isOpen={isEmployeesOpen}
              employees={employees}
              onClose={() => setIsEmployeesOpen(false)}
              onSaveEmployees={handleSaveEmployees}
              orders={orders}
              onOpenCalendar={() => {
                setIsEmployeesOpen(false);
                setIsCalendarOpen(true);
              }}
              onOpenStats={() => {
                setIsEmployeesOpen(false);
                verifyPinAndAction(() => setIsStatsOpen(true));
              }}
            />
          )}
          {isCustomBarcodeOpen && (
            <CustomBarcodeModal
              isOpen={isCustomBarcodeOpen}
              onClose={() => setIsCustomBarcodeOpen(false)}
            />
          )}
          {isInventoryOpen && (
            <InventoryModal
              isOpen={isInventoryOpen}
              inventory={inventory}
              orders={orders}
              initialView={inventoryInitialView}
              initialShowReturn={inventoryInitialShowReturn}
              onClose={() => {
                setIsInventoryOpen(false);
                setInventoryInitialShowReturn(false);
              }}
              onSaveInventory={handleInventoryChange}
              sales={sales}
              onSaveSales={handleSalesChange}
              isRestrictedView={isInventoryPosOnly}
              onTransaction={handleTransaction}
              onSaveHeldOrders={handleSaveHeldOrders}
              initialSearchTerm={highlightInventoryId || searchTerm}
              onNavigate={handleNavigateFromSales}
            />
          )}
          {isQuickReturnOpen && (
            <QuickReturnModal
              isOpen={isQuickReturnOpen}
              onClose={() => setIsQuickReturnOpen(false)}
              inventory={inventory}
              sales={sales}
              onTransaction={handleTransaction}
            />
          )}
          {isExpensesOpen && (
            <ExpensesModal
              isOpen={isExpensesOpen}
              expenses={expenses}
              onClose={() => setIsExpensesOpen(false)}
              onSaveExpenses={handleExpensesChange}
              onOpenStats={() => {
                setIsExpensesOpen(false);
                verifyPinAndAction(() => setIsStatsOpen(true));
              }}
            />
          )}
          {isCalendarOpen && (
            <CalendarModal
              isOpen={isCalendarOpen}
              onClose={() => setIsCalendarOpen(false)}
              orders={orders}
              notes={sortedNotes}
              employees={employees}
              onOpenOrder={(order) => {
                setIsCalendarOpen(false);
                setOrderPrefillDraft(null);
                setEditingOrder(order);
                setIsFormOpen(true);
              }}
              onCreateOrderForDate={(dateYmd, appointmentTime) => {
                setIsCalendarOpen(false);
                setEditingOrder(null);
                setOrderPrefillDraft({
                  deliveryDate: dateYmd,
                  appointmentTime: appointmentTime || "",
                });
                setIsFormOpen(true);
              }}
              onQuickStatusChange={(orderId, status) => {
                handleStatusChangeRequest(orderId, status);
              }}
              onQuickRescheduleOrder={(orderId, newDeliveryDate, newAppointmentTime) => {
                const nowIso = new Date().toISOString();
                const updatedOrders = orders.map((o) =>
                  o.id === orderId
                    ? {
                        ...o,
                        deliveryDate: newDeliveryDate,
                        appointmentTime:
                          newAppointmentTime !== undefined
                            ? newAppointmentTime
                            : o.appointmentTime,
                        lastModified: nowIso,
                      }
                    : o
                );
                handleDataChange(
                  updatedOrders,
                  notes,
                  employees,
                  inventory,
                  expenses,
                  sales,
                  customers,
                  notifications
                );
                void clearAlertCooldownsForTarget("order", orderId);
              }}
              onOpenNote={(noteId) => {
                setIsCalendarOpen(false);
                setHighlightNoteId(noteId);
                setIsNotesOpen(true);
              }}
              onOpenEmployees={() => {
                setIsCalendarOpen(false);
                verifyPinAndAction(() => setIsEmployeesOpen(true));
              }}
              onOpenAlertsSettings={() => {
                setIsCalendarOpen(false);
                verifyPinAndAction(() => {
                  setSettingsInitialTab("alerts");
                  setIsSettingsOpen(true);
                });
              }}
            />
          )}
          {isCalculatorOpen && (
            <FabricCalculatorModal
              isOpen={isCalculatorOpen}
              onClose={() => setIsCalculatorOpen(false)}
              onCreateOrderFromCalculator={(draft) => {
                setIsCalculatorOpen(false);
                setEditingOrder(null);
                setOrderPrefillDraft({
                  orderType: draft.orderType,
                  piecesCount: draft.piecesCount,
                  measurements: draft.measurements,
                  notes: draft.measurementsNotes,
                  attachedItems: draft.attachedItems,
                });
                setIsFormOpen(true);
              }}
            />
          )}
          {isCustomersOpen && (
            <CustomersModal
              isOpen={isCustomersOpen}
              onClose={() => {
                setIsCustomersOpen(false);
                setCustomerToView("");
              }}
              orders={orders}
              sales={sales}
              onUpdateCustomer={handleUpdateCustomer}
              enableWhatsApp={appSettings.enableWhatsApp}
              onAddCustomer={handleAddCustomer}
              manualCustomers={customers}
              initialSearchTerm={customerToView}
              onDeleteCustomer={handleDeleteCustomer}
              onUpdateOrder={handleUpdateOrderFromCustomers}
              onOpenGalleryForCustomer={(cust) => {
                setGalleryPreselectedCustomer(cust);
                setIsCustomersOpen(false);
                setIsGalleryOpen(true);
              }}
            />
          )}
          {isBulkMsgOpen && (
            <BulkMessageModal
              isOpen={isBulkMsgOpen}
              onClose={() => setIsBulkMsgOpen(false)}
              orders={orders}
              sales={sales}
              employees={employees}
              manualCustomers={customers}
              appName={appSettings.appName}
            />
          )}
          {isGalleryOpen && (
            <GalleryModal
              isOpen={isGalleryOpen}
              onClose={() => {
                setIsGalleryOpen(false);
                setGalleryPreselectedCustomer(null);
              }}
              items={galleryItems}
              onSaveItems={handleSaveGalleryItems}
              settings={appSettings}
              orders={orders}
              sales={sales}
              manualCustomers={customers}
              initialCustomer={galleryPreselectedCustomer}
              onClearInitialCustomer={() => setGalleryPreselectedCustomer(null)}
            />
          )}
          {isAndroidAuthOpen && (
            <AndroidAuthModal
              isOpen={isAndroidAuthOpen}
              onClose={() => setIsAndroidAuthOpen(false)}
              onSuccess={async (info) => {
                setIsDriveConnected(true);
                const activeSettings = useAppStore.getState().settings;
                let updatedSettings = activeSettings;
                if (info && info.email) {
                  updatedSettings = {
                    ...activeSettings,
                    googleDriveConnectedUser: {
                      name: info.name,
                      email: info.email,
                      picture: info.picture,
                      connectedAt: new Date().toISOString(),
                    },
                  };
                  await updateSettings(updatedSettings, { preserveLastModified: true });
                  setAppSettings(useAppStore.getState().settings);
                }
                await backgroundSync.registerBackgroundSync(
                  updatedSettings.syncFrequency || "realtime",
                  Boolean(updatedSettings.wifiOnlySync),
                  updatedSettings.showSyncProgressNotification !== false
                );
                const freshAfterAuth = useAppStore.getState();
                await performCloudSync(
                  freshAfterAuth.orders,
                  freshAfterAuth.notes,
                  freshAfterAuth.employees,
                  freshAfterAuth.inventory,
                  freshAfterAuth.expenses,
                  freshAfterAuth.sales,
                  freshAfterAuth.customers,
                  freshAfterAuth.notifications,
                  freshAfterAuth.heldOrders,
                  freshAfterAuth.settings,
                  "merge",
                  true,
                  false
                );
                if (typeof window !== "undefined") {
                  window.dispatchEvent(new CustomEvent("google-auth-success"));
                }
                showDialog({
                  title: "تم الربط السحابي بنجاح",
                  message: "تم ربط حسابك السحابي بنجاح وتفعيل المزامنة التلقائية لبياناتك!",
                  variant: "success",
                });
                setTimeout(() => {
                  void runAutomaticDriveOtaCheckRef.current?.(true);
                }, 1200);
              }}
              clientId={appSettings.googleDriveClientId?.trim() || googleDrive.getPlatformDefaultConfig().clientId}
              clientSecret={appSettings.googleDriveClientSecret?.trim() || ""}
              redirectUri={appSettings.googleDriveRedirectUri?.trim() || googleDrive.getPlatformDefaultConfig().redirectUri}
            />
          )}
          {isPermissionsOpen && (
            <PermissionsModal
              isOpen={isPermissionsOpen}
              onClose={() => setIsPermissionsOpen(false)}
              onOpenSequential={() => {
                sequentialPermsOpenRef.current = true;
                setSequentialPermsState({ isOpen: true, autoStart: true });
              }}
            />
          )}
          {sequentialPermsState.isOpen && (
            <SequentialPermissionsModal
              isOpen={sequentialPermsState.isOpen}
              autoStart={sequentialPermsState.autoStart}
              onClose={() =>
                setSequentialPermsState({ isOpen: false, autoStart: false })
              }
            />
          )}
          {isCloudHubOpen && (
            <CloudSyncHubModal
              isOpen={isCloudHubOpen}
              onClose={() => setIsCloudHubOpen(false)}
              isConnected={isDriveConnected}
              userInfo={appSettings.googleDriveConnectedUser}
              appName={appSettings.appName}
              onConnect={handleConnectCloud}
              onDisconnect={handleDisconnectCloud}
              onSyncNow={async () => {
                const fresh = useAppStore.getState();
                const synced = await performCloudSync(
                  fresh.orders,
                  fresh.notes,
                  fresh.employees,
                  fresh.inventory,
                  fresh.expenses,
                  fresh.sales,
                  fresh.customers,
                  fresh.notifications,
                  fresh.heldOrders,
                  fresh.settings,
                  "merge",
                  true,
                  false
                );
                if (!synced) {
                  throw new Error("تعذر إتمام المزامنة السحابية حالياً. يرجى التأكد من الاتصال بالإنترنت وصلاحية الجلسة.");
                }
                showDialog({
                  title: "تمت المزامنة بنجاح",
                  message: "تم رفع وتحديث بياناتك بنجاح على Google Drive!",
                  variant: "success",
                });
              }}
              onPullNow={handlePullFromCloud}
              onOpenSettingsCloudTab={() => {
                setSettingsInitialTab("cloud");
                setIsSettingsOpen(true);
              }}
              onOpenPermissions={() => {
                setIsCloudHubOpen(false);
                setIsPermissionsOpen(true);
              }}
              cloudFilesCount={cloudFiles.length}
              lastSyncTime={lastCloudSyncAt || appSettings.googleDriveConnectedUser?.connectedAt}
            />
          )}
          <ExitAppToast />
          {isFormOpen && (
            <OrderForm
              initialData={editingOrder}
              prefillDraft={orderPrefillDraft}
              existingOrders={orders}
              inventory={inventory}
              employees={employees}
              onSave={handleSaveOrder}
              onCancel={() => {
                setIsFormOpen(false);
                setEditingOrder(null);
                setOrderPrefillDraft(null);
              }}
            />
          )}
          </Suspense>
          <div className="sm:hidden force-mobile-bottom-nav fixed bottom-0 w-full z-40 h-[70px] min-h-[70px] bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 shadow-[0_-4px_6px_-1px_rgba(0,0,0,0.1)]">
            <div className="grid grid-cols-5 h-full items-stretch pb-[env(safe-area-inset-bottom)]">
              <button
                onClick={() => {
                  playClick();
                  hapticImpactLight();
                  handleFullRefresh();
                }}
                className="flex flex-col items-center justify-center gap-1 p-1 text-slate-500 dark:text-slate-400 hover:text-amber-600 dark:hover:text-amber-500 transition w-full h-full"
              >
                <Home size={20} />
                <span className="text-[10px] font-bold whitespace-nowrap">
                  الرئيسية
                </span>
              </button>
              <button
                onClick={() => {
                  playClick();
                  hapticImpactLight();
                  setIsCalendarOpen(true);
                }}
                className="flex flex-col items-center justify-center gap-1 p-1 text-slate-500 dark:text-slate-400 hover:text-amber-600 dark:hover:text-amber-500 transition w-full h-full"
              >
                <CalendarDays size={20} />
                <span className="text-[10px] font-bold whitespace-nowrap">
                  تقويم العمل
                </span>
              </button>
              <div className="relative -top-6 flex justify-center w-full pointer-events-none h-full items-center">
                <button
                  onClick={() => {
                    playClick();
                    hapticImpactLight();
                    setIsFormOpen(true);
                    setEditingOrder(null);
                  }}
                  className="bg-gradient-to-tr from-amber-600 via-amber-500 to-amber-400 text-white p-4 rounded-full shadow-xl shadow-amber-500/40 hover:shadow-amber-500/60 hover:scale-110 active:scale-95 transition-all border-4 border-white dark:border-slate-900 pointer-events-auto"
                >
                  <Plus size={24} />
                </button>
              </div>
              <button
                onClick={() => {
                  playClick();
                  hapticImpactLight();
                  setIsCustomBarcodeOpen(true);
                }}
                className="flex flex-col items-center justify-center gap-1 p-1 text-slate-500 dark:text-slate-400 hover:text-amber-600 dark:hover:text-amber-500 transition w-full h-full"
              >
                <QrCode size={20} />
                <span className="text-[10px] font-bold whitespace-nowrap">
                  طباعة باركود
                </span>
              </button>
              <button
                type="button"
                onClick={() => {
                  playClick();
                  hapticImpactLight();
                  setShowMobileMenu(!showMobileMenu);
                }}
                aria-expanded={showMobileMenu}
                aria-haspopup="dialog"
                className="flex flex-col items-center justify-center gap-1 p-1 text-slate-500 dark:text-slate-400 hover:text-amber-600 dark:hover:text-amber-500 transition w-full h-full relative"
              >
                <Grid size={20} />
                {unreadCount > 0 && (
                  <span
                    className="absolute top-2 right-2 w-2 h-2 bg-red-500 rounded-full"
                    aria-hidden="true"
                  />
                )}
                <span className="text-[10px] font-bold whitespace-nowrap">
                  القائمة
                </span>
              </button>
            </div>
          </div>
        </div>

      {bluetoothPickerState.isOpen && (
        <div
          className="fixed inset-0 z-[120] bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 animate-fade-in"
          dir="rtl"
        >
          <div className="bg-white dark:bg-slate-900 text-slate-900 dark:text-white w-full max-w-md rounded-3xl p-5 border border-slate-200 dark:border-slate-700 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-amber-500/15 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
                  <Bluetooth size={18} />
                </div>
                <div>
                  <h3 className="font-black text-sm sm:text-base">
                    اختيار طابعة البلوتوث
                  </h3>
                  <p className="text-[11px] text-slate-400 font-medium">
                    اختر الطابعة مرة واحدة وسيتذكرها التطبيق تلقائياً
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  if (bluetoothPickerState.source === "electron") {
                    getIpcRenderer()?.invoke("select-electron-bluetooth-device", {
                      deviceId: "",
                    });
                  } else {
                    bluetoothPickerState.onSelectAndroid?.(null);
                  }
                  setBluetoothPickerState((prev) => ({ ...prev, isOpen: false }));
                }}
                className="p-1.5 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400 hover:text-slate-700 dark:hover:text-white transition"
              >
                <X size={18} />
              </button>
            </div>

            <div className="space-y-2 max-h-72 overflow-y-auto">
              {bluetoothPickerState.devices.length === 0 ? (
                <div className="py-8 text-center text-xs text-slate-500 dark:text-slate-400 flex flex-col items-center gap-2">
                  <Loader2 size={22} className="animate-spin text-amber-500" />
                  <span>جاري البحث عن أجهزة وطابعات البلوتوث القريبة...</span>
                </div>
              ) : (
                bluetoothPickerState.devices.map((dev) => (
                  <button
                    key={dev.id}
                    type="button"
                    onClick={() => {
                      playClick();
                      if (bluetoothPickerState.source === "electron") {
                        getIpcRenderer()?.invoke("select-electron-bluetooth-device", {
                          deviceId: dev.id,
                        });
                      } else {
                        bluetoothPickerState.onSelectAndroid?.({
                          name: dev.name,
                          address: dev.id,
                        });
                      }
                      setBluetoothPickerState((prev) => ({ ...prev, isOpen: false }));
                    }}
                    className="w-full p-3 rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 hover:border-amber-500 hover:bg-amber-50/70 dark:hover:bg-amber-950/30 transition flex items-center justify-between gap-3 text-right"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <Printer size={16} className="text-amber-500 shrink-0" />
                      <div className="min-w-0">
                        <div className="text-xs font-black truncate">{dev.name}</div>
                        <div className="text-[10px] text-slate-400 font-mono truncate">
                          {dev.id}
                        </div>
                      </div>
                    </div>
                    {dev.isLikelyPrinter && (
                      <span className="px-2 py-0.5 rounded-lg bg-amber-500/15 text-amber-700 dark:text-amber-300 text-[10px] font-bold shrink-0">
                        طابعة
                      </span>
                    )}
                  </button>
                ))
              )}
            </div>

            <button
              type="button"
              onClick={() => {
                if (bluetoothPickerState.source === "electron") {
                  getIpcRenderer()?.invoke("select-electron-bluetooth-device", {
                    deviceId: "",
                  });
                } else {
                  bluetoothPickerState.onSelectAndroid?.(null);
                }
                setBluetoothPickerState((prev) => ({ ...prev, isOpen: false }));
              }}
              className="w-full py-2.5 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold text-xs rounded-xl transition"
            >
              إلغاء
            </button>
          </div>
        </div>
      )}
      {!Capacitor.isNativePlatform() &&
        !isElectron() &&
        !pwaInstall.isInstalled &&
        pwaInstall.isInstallable &&
        !installBannerDismissed &&
        !showWelcome &&
        !isLocked &&
        !isAnyModalOpen && (
          <div
            dir="rtl"
            className="fixed bottom-[calc(5.25rem+env(safe-area-inset-bottom))] md:bottom-5 left-4 right-4 md:left-5 md:right-auto z-[90] md:max-w-sm pointer-events-auto animate-slide-up"
          >
            <div className="bg-slate-900/95 dark:bg-slate-800/95 text-white border border-amber-500/40 rounded-2xl shadow-2xl shadow-slate-950/40 backdrop-blur-md px-3.5 py-2.5 flex items-center justify-between gap-2.5">
              <div className="flex items-center gap-2.5 min-w-0">
                <img
                  src="/pwa-192x192.png"
                  alt={appSettings.appName || "أندرو"}
                  className="w-9 h-9 rounded-xl bg-slate-800 p-1 shrink-0 object-contain"
                />
                <div className="min-w-0">
                  <div className="text-xs font-black text-amber-400 truncate">
                    تثبيت {appSettings.appName || "أندرو"} كبرنامج مستقل
                  </div>
                  <div className="text-[10px] text-slate-300 truncate">
                    وصول فوري وعمل كامل بدون إنترنت
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  disabled={pwaInstall.isPrompting}
                  onClick={() => void handleInstallClick()}
                  className="min-h-[34px] px-3 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-900 font-black text-xs transition active:scale-95 whitespace-nowrap disabled:opacity-60"
                >
                  {pwaInstall.isPrompting ? "..." : "تثبيت"}
                </button>
                <button
                  type="button"
                  onClick={dismissInstallBanner}
                  className="w-7 h-7 rounded-lg hover:bg-white/10 text-slate-400 hover:text-white flex items-center justify-center transition"
                  aria-label="إخفاء إشعار التثبيت"
                >
                  <X size={15} />
                </button>
              </div>
            </div>
          </div>
        )}
    </>
  );
};

export default App;
