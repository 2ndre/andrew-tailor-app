import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Bell,
  Box,
  CalendarDays,
  ChevronLeft,
  Cloud,
  CloudOff,
  Download,
  History,
  Images,
  LayoutGrid,
  Loader2,
  Lock,
  MessageCircle,
  NotebookPen,
  QrCode,
  RefreshCw,
  Rocket,
  RotateCcw,
  Scissors,
  Search,
  Settings,
  ShieldCheck,
  ShoppingCart,
  TrendingUp,
  Upload,
  User,
  Users,
  Wallet,
  X,
  type LucideIcon,
} from "lucide-react";
import { PWAInstallButton } from "./PWAInstallButton";
import { isAiStudioBuildEnvironment } from "../services/platformService";

export type DriveSaveStatus =
  | "idle"
  | "syncing"
  | "saved"
  | "error"
  | "not-connected"
  | "offline"
  | "pending";

type ToneKey =
  | "red"
  | "amber"
  | "emerald"
  | "green"
  | "rose"
  | "orange"
  | "indigo"
  | "purple"
  | "pink"
  | "blue"
  | "cyan"
  | "teal"
  | "violet"
  | "sky"
  | "slate";

const TONE_CLASSES: Record<ToneKey, string> = {
  red: "bg-red-100 text-red-700 dark:bg-red-950/50 dark:text-red-400",
  amber: "bg-amber-100 text-amber-700 dark:bg-amber-950/50 dark:text-amber-400",
  emerald: "bg-emerald-100 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-400",
  green: "bg-green-100 text-green-700 dark:bg-green-950/50 dark:text-green-400",
  rose: "bg-rose-100 text-rose-700 dark:bg-rose-950/50 dark:text-rose-400",
  orange: "bg-orange-100 text-orange-700 dark:bg-orange-950/50 dark:text-orange-400",
  indigo: "bg-indigo-100 text-indigo-700 dark:bg-indigo-950/50 dark:text-indigo-400",
  purple: "bg-purple-100 text-purple-700 dark:bg-purple-950/50 dark:text-purple-400",
  pink: "bg-pink-100 text-pink-700 dark:bg-pink-950/50 dark:text-pink-400",
  blue: "bg-blue-100 text-blue-700 dark:bg-blue-950/50 dark:text-blue-400",
  cyan: "bg-cyan-100 text-cyan-700 dark:bg-cyan-950/50 dark:text-cyan-400",
  teal: "bg-teal-100 text-teal-700 dark:bg-teal-950/50 dark:text-teal-400",
  violet: "bg-violet-100 text-violet-700 dark:bg-violet-950/50 dark:text-violet-400",
  sky: "bg-sky-100 text-sky-700 dark:bg-sky-950/50 dark:text-sky-400",
  slate: "bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300",
};

interface MenuActionItem {
  id: string;
  label: string;
  desc: string;
  keywords: string;
  icon: LucideIcon;
  tone: ToneKey;
  onClick: () => void;
  disabled?: boolean;
  badge?: number;
  requiresPin?: boolean;
  statusLabel?: string;
  statusTone?: "syncing" | "connected" | "offline" | "disconnected";
}

interface MenuSection {
  id: string;
  title: string;
  accentClass: string;
  items: MenuActionItem[];
}

export interface MoreMenuSharedProps {
  isOpen: boolean;
  onClose: () => void;
  unreadCount: number;
  hasData: boolean;
  hasPin: boolean;
  isOnline: boolean;
  isDriveConnected: boolean;
  driveSaveStatus: DriveSaveStatus;
  connectedEmail?: string;
  onOpenNotifications: () => void;
  onOpenPos: () => void;
  onOpenInventory: () => void;
  onOpenSalesHistory: () => void;
  onOpenQuickReturn: () => void;
  onOpenNotes: () => void;
  onOpenCustomers: () => void;
  onOpenEmployees: () => void;
  onOpenExpenses: () => void;
  onOpenStats: () => void;
  onOpenGallery: () => void;
  onOpenBulkMessage: () => void;
  onOpenCalendar: () => void;
  onOpenCalculator: () => void;
  onOpenBarcode: () => void;
  onOpenCloudHub: () => void;
  onOpenPermissions: () => void;
  onExportBackup: () => Promise<void> | void;
  onImportBackup: () => void;
  onOpenUpdates?: () => void;
  hasOtaUpdateAvailable?: boolean;
  onOpenSettings: () => void;
  onLockApp: () => void;
  onQuickRefresh?: () => void;
  playClick?: () => void;
  hapticLight?: () => void;
}

const buildMenuSections = (props: MoreMenuSharedProps): MenuSection[] => {
  const {
    onClose,
    unreadCount,
    hasData,
    hasPin,
    isOnline,
    isDriveConnected,
    driveSaveStatus,
    connectedEmail,
    onOpenNotifications,
    onOpenPos,
    onOpenInventory,
    onOpenSalesHistory,
    onOpenQuickReturn,
    onOpenNotes,
    onOpenCustomers,
    onOpenEmployees,
    onOpenExpenses,
    onOpenStats,
    onOpenGallery,
    onOpenBulkMessage,
    onOpenCalendar,
    onOpenCalculator,
    onOpenBarcode,
    onOpenCloudHub,
    onOpenPermissions,
    onExportBackup,
    onImportBackup,
    onOpenUpdates,
    hasOtaUpdateAvailable,
    onOpenSettings,
    onLockApp,
    playClick,
    hapticLight,
  } = props;

  const trigger = (action: () => void | Promise<void>) => {
    playClick?.();
    hapticLight?.();
    void action();
  };

  const cloudStatusLabel =
    driveSaveStatus === "syncing"
      ? "تتم المزامنة"
      : driveSaveStatus === "pending"
      ? "قيد الانتظار"
      : isDriveConnected
      ? isOnline
        ? "متصل"
        : "أوفلاين"
      : "غير مرتبط";

  const cloudStatusTone: MenuActionItem["statusTone"] =
    driveSaveStatus === "syncing"
      ? "syncing"
      : driveSaveStatus === "pending"
      ? "offline"
      : isDriveConnected
      ? isOnline
        ? "connected"
        : "offline"
      : "disconnected";

  const cloudDesc =
    driveSaveStatus === "syncing"
      ? "جاري المزامنة السحابية الآن..."
      : driveSaveStatus === "pending"
      ? "يوجد تغييرات في انتظار المزامنة..."
      : isDriveConnected
      ? connectedEmail || "مزامنة Google Drive نشطة ومؤمنة"
      : "ربط وإدارة السحابة والأذونات";

  const systemItems: MenuActionItem[] = [
    {
      id: "cloud",
      label: "الربط السحابي",
      desc: cloudDesc,
      keywords: "سحابة جوجل درايف مزامنة نسخ cloud drive sync",
      icon: isDriveConnected ? Cloud : CloudOff,
      tone: isDriveConnected ? "amber" : "slate",
      statusLabel: cloudStatusLabel,
      statusTone: cloudStatusTone,
      onClick: () =>
        trigger(() => {
          onClose();
          onOpenCloudHub();
        }),
    },
    {
      id: "permissions",
      label: "صلاحيات النظام",
      desc: "أذونات الكاميرا والإشعارات والطباعة",
      keywords: "صلاحيات اذونات كاميرا بلوتوث اشعارات permissions",
      icon: ShieldCheck,
      tone: "emerald",
      onClick: () =>
        trigger(() => {
          onClose();
          onOpenPermissions();
        }),
    },
    {
      id: "export",
      label: "تصدير بيانات",
      desc: hasData ? "حفظ نسخة احتياطية محلية" : "لا توجد بيانات للتصدير",
      keywords: "تصدير حفظ نسخة احتياطية باك اب export backup",
      icon: Download,
      tone: "sky",
      disabled: !hasData,
      onClick: () =>
        trigger(async () => {
          await onExportBackup();
          onClose();
        }),
    },
    {
      id: "import",
      label: "استيراد بيانات",
      desc: "استرجاع نسخة احتياطية من ملف",
      keywords: "استيراد استرجاع ملف نسخة import restore",
      icon: Upload,
      tone: "green",
      onClick: () =>
        trigger(() => {
          onClose();
          onImportBackup();
        }),
    },
    ...(onOpenUpdates
      ? [
          {
            id: "updates",
            label: isAiStudioBuildEnvironment() ? "التحديثات والبناء" : "التحديثات",
            desc: hasOtaUpdateAvailable
              ? "يتوفر تحديث سحابي جديد!"
              : isAiStudioBuildEnvironment()
                ? "التحديث السحابي وتحويل المنصات (APK / EXE / iOS)"
                : "فحص وتثبيت أحدث تحديثات التطبيق",
            keywords: isAiStudioBuildEnvironment()
              ? "تحديث تحديثات بناء تحويل منصات اندرويد ويندوز ايفون apk exe ios ota drive"
              : "تحديث تحديثات إصدار فحص ota",
            icon: Rocket,
            tone: (hasOtaUpdateAvailable ? "emerald" : "indigo") as ToneKey,
            requiresPin: true,
            statusLabel: hasOtaUpdateAvailable ? "تحديث متاح" : undefined,
            statusTone: hasOtaUpdateAvailable ? ("connected" as const) : undefined,
            onClick: () =>
              trigger(() => {
                onOpenUpdates();
                onClose();
              }),
          },
        ]
      : []),
    {
      id: "settings",
      label: "الإعدادات",
      desc: "تخصيص التطبيق والطباعة والمظهر",
      keywords: "اعدادات تخصيص مظهر طباعة اختصارات settings",
      icon: Settings,
      tone: "slate",
      requiresPin: true,
      onClick: () =>
        trigger(() => {
          onOpenSettings();
          onClose();
        }),
    },
  ];

  if (hasPin) {
    systemItems.push({
      id: "lock",
      label: "قفل التطبيق",
      desc: "تأمين الشاشة برمز الحماية",
      keywords: "قفل حماية رمز بن امان lock pin",
      icon: Lock,
      tone: "amber",
      onClick: () =>
        trigger(() => {
          onClose();
          onLockApp();
        }),
    });
  }

  return [
    {
      id: "daily",
      title: "العمليات اليومية",
      accentClass: "text-amber-600 dark:text-amber-400",
      items: [
        {
          id: "notifications",
          label: "مركز الإشعارات",
          desc: "التنبيهات والمواعيد العاجلة",
          keywords: "اشعارات تنبيهات مواعيد notifications",
          icon: Bell,
          tone: "red",
          badge: unreadCount,
          onClick: () =>
            trigger(() => {
              onOpenNotifications();
              onClose();
            }),
        },
        {
          id: "pos",
          label: "بيع سريع (كاشير)",
          desc: "فاتورة مبيعات مباشرة",
          keywords: "بيع كاشير نقطة فاتورة pos",
          icon: ShoppingCart,
          tone: "emerald",
          onClick: () =>
            trigger(() => {
              onOpenPos();
              onClose();
            }),
        },
        {
          id: "inventory",
          label: "المخزن والجرد",
          desc: "إدارة المنتجات والكميات",
          keywords: "مخزن جرد منتجات اصناف بضاعة inventory",
          icon: Box,
          tone: "amber",
          requiresPin: true,
          onClick: () =>
            trigger(() => {
              onOpenInventory();
              onClose();
            }),
        },
        {
          id: "sales-history",
          label: "سجل الفواتير",
          desc: "مراجعة فواتير المبيعات",
          keywords: "فواتير مبيعات سجل تاريخ sales history",
          icon: History,
          tone: "green",
          onClick: () =>
            trigger(() => {
              onOpenSalesHistory();
              onClose();
            }),
        },
        {
          id: "quick-return",
          label: "مرتجع سريع",
          desc: "استرجاع بالباركود أو الفاتورة وتعديل الرصيد",
          keywords: "مرتجع مراجع استرجاع ارجاع باركود فواتير return",
          icon: RotateCcw,
          tone: "rose",
          onClick: () =>
            trigger(() => {
              onOpenQuickReturn();
              onClose();
            }),
        },
        {
          id: "notes",
          label: "الملاحظات السريعة",
          desc: "تدوين ملاحظات ومقاسات سريعة",
          keywords: "ملاحظات تدوين نوت notes",
          icon: NotebookPen,
          tone: "orange",
          onClick: () =>
            trigger(() => {
              onOpenNotes();
              onClose();
            }),
        },
      ],
    },
    {
      id: "management",
      title: "الإدارة والتقارير",
      accentClass: "text-blue-600 dark:text-blue-400",
      items: [
        {
          id: "customers",
          label: "دليل العملاء",
          desc: "قاعدة البيانات وسجل الطلبات",
          keywords: "عملاء زبائن دليل ارقام customers",
          icon: User,
          tone: "indigo",
          requiresPin: true,
          onClick: () =>
            trigger(() => {
              onOpenCustomers();
              onClose();
            }),
        },
        {
          id: "employees",
          label: "شؤون الموظفين",
          desc: "الرواتب والحضور والغياب",
          keywords: "موظفين رواتب حضور عمال employees",
          icon: Users,
          tone: "purple",
          requiresPin: true,
          onClick: () =>
            trigger(() => {
              onOpenEmployees();
              onClose();
            }),
        },
        {
          id: "expenses",
          label: "سجل المصروفات",
          desc: "تسجيل ومتابعة النفقات",
          keywords: "مصروفات نفقات فواتير صرف expenses",
          icon: Wallet,
          tone: "pink",
          requiresPin: true,
          onClick: () =>
            trigger(() => {
              onOpenExpenses();
              onClose();
            }),
        },
        {
          id: "stats",
          label: "لوحة الإحصائيات",
          desc: "التقارير والأرباح والأداء",
          keywords: "احصائيات تقارير ارباح رسوم stats",
          icon: TrendingUp,
          tone: "blue",
          requiresPin: true,
          onClick: () =>
            trigger(() => {
              onOpenStats();
              onClose();
            }),
        },
      ],
    },
    {
      id: "tools",
      title: "الأدوات والتواصل",
      accentClass: "text-teal-600 dark:text-teal-400",
      items: [
        {
          id: "gallery",
          label: "معرض الصور",
          desc: "تصوير الأعمال وإرسالها بالشعار",
          keywords: "صور معرض كاميرا تصميم موديل gallery",
          icon: Images,
          tone: "amber",
          onClick: () =>
            trigger(() => {
              onOpenGallery();
              onClose();
            }),
        },
        {
          id: "bulk-msg",
          label: "رسائل جماعية",
          desc: "حملات واتساب وتنبيهات العملاء",
          keywords: "رسائل واتساب تسويق جماعية whatsapp bulk",
          icon: MessageCircle,
          tone: "teal",
          onClick: () =>
            trigger(() => {
              onOpenBulkMessage();
              onClose();
            }),
        },
        {
          id: "calendar",
          label: "تقويم العمل",
          desc: "نظرة شهرية لمواعيد التسليم",
          keywords: "تقويم مواعيد تسليم اجندة calendar",
          icon: CalendarDays,
          tone: "cyan",
          onClick: () =>
            trigger(() => {
              onOpenCalendar();
              onClose();
            }),
        },
        {
          id: "calculator",
          label: "حاسبة القماش",
          desc: "تقدير كمية القماش المطلوبة",
          keywords: "حاسبة قماش تفصيل امتار calculator",
          icon: Scissors,
          tone: "orange",
          onClick: () =>
            trigger(() => {
              onOpenCalculator();
              onClose();
            }),
        },
        {
          id: "barcode",
          label: "طباعة باركود",
          desc: "تصميم وطباعة ملصقات QR وباركود",
          keywords: "باركود ملصق كيو ار طباعة barcode qr",
          icon: QrCode,
          tone: "violet",
          onClick: () =>
            trigger(() => {
              onOpenBarcode();
              onClose();
            }),
        },
      ],
    },
    {
      id: "system",
      title: "النظام والبيانات",
      accentClass: "text-slate-500 dark:text-slate-400",
      items: systemItems,
    },
  ];
};

const filterSections = (sections: MenuSection[], query: string): MenuSection[] => {
  const normalized = query.trim().toLowerCase();
  if (!normalized) return sections;
  return sections
    .map((section) => ({
      ...section,
      items: section.items.filter((item) => {
        const haystack = `${item.label} ${item.desc} ${item.keywords}`.toLowerCase();
        return haystack.includes(normalized);
      }),
    }))
    .filter((section) => section.items.length > 0);
};

const StatusMeta: React.FC<{
  statusLabel?: string;
  statusTone?: MenuActionItem["statusTone"];
}> = ({ statusLabel, statusTone }) => {
  if (!statusLabel) return null;

  const textColor =
    statusTone === "syncing"
      ? "text-sky-600 dark:text-sky-400"
      : statusTone === "connected"
      ? "text-emerald-600 dark:text-emerald-400"
      : statusTone === "offline"
      ? "text-amber-600 dark:text-amber-400"
      : "text-slate-500 dark:text-slate-400";

  const dotColor =
    statusTone === "connected"
      ? "bg-emerald-500"
      : statusTone === "offline"
      ? "bg-amber-500"
      : "bg-slate-400";

  return (
    <span className={`inline-flex items-center gap-1 text-[11px] font-bold shrink-0 ${textColor}`}>
      {statusTone === "syncing" ? (
        <Loader2 size={11} className="animate-spin shrink-0" />
      ) : statusTone ? (
        <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${dotColor}`} aria-hidden="true" />
      ) : null}
      <span>{statusLabel}</span>
    </span>
  );
};

const DesktopMenuRow: React.FC<{ item: MenuActionItem; hasPin: boolean }> = ({
  item,
  hasPin,
}) => {
  const Icon = item.icon;
  const badgeCount = item.badge || 0;

  return (
    <button
      type="button"
      onClick={item.onClick}
      disabled={item.disabled}
      className={`text-right p-2.5 flex items-center gap-3 transition-colors group rounded-xl w-full border border-transparent ${
        item.disabled
          ? "opacity-45 cursor-not-allowed grayscale"
          : "hover:bg-slate-100/90 dark:hover:bg-slate-700/70 hover:border-slate-200/70 dark:hover:border-slate-600/60 active:scale-[0.99]"
      }`}
    >
      <div
        className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 relative transition-transform group-hover:scale-105 ${
          TONE_CLASSES[item.tone]
        }`}
      >
        <Icon size={21} />
        {badgeCount > 0 && (
          <span className="absolute -top-1.5 -right-1.5 min-w-5 h-5 px-1 bg-red-600 text-white text-[10px] font-black tabular-nums flex items-center justify-center rounded-full border-2 border-white dark:border-slate-800">
            {badgeCount > 99 ? "99+" : badgeCount}
          </span>
        )}
      </div>
      <div className="flex flex-col items-start min-w-0 flex-1">
        <div className="flex items-center gap-1.5 w-full min-w-0">
          <span
            className={`font-black text-sm truncate ${
              item.disabled ? "text-slate-400" : "text-slate-800 dark:text-slate-100"
            }`}
          >
            {item.label}
          </span>
          {item.requiresPin && hasPin && (
            <Lock
              size={11}
              className="text-amber-500/80 shrink-0"
              aria-label="محمي برمز PIN"
            />
          )}
          {item.statusLabel && (
            <>
              <span className="text-slate-300 dark:text-slate-600 text-xs" aria-hidden="true">
                ·
              </span>
              <StatusMeta statusLabel={item.statusLabel} statusTone={item.statusTone} />
            </>
          )}
        </div>
        <span className="text-[11px] text-slate-500 dark:text-slate-400 font-medium truncate max-w-full">
          {item.desc}
        </span>
      </div>
    </button>
  );
};

const MobileMenuRow: React.FC<{ item: MenuActionItem; hasPin: boolean }> = ({
  item,
  hasPin,
}) => {
  const Icon = item.icon;
  const badgeCount = item.badge || 0;

  return (
    <button
      type="button"
      onClick={item.onClick}
      disabled={item.disabled}
      className={`flex items-center gap-3.5 p-3.5 min-h-[60px] rounded-2xl w-full text-right transition-all border ${
        item.disabled
          ? "opacity-45 cursor-not-allowed grayscale border-transparent bg-slate-50 dark:bg-slate-800/30"
          : "border-slate-100 dark:border-slate-800 bg-slate-50/75 dark:bg-slate-800/55 hover:bg-slate-100 dark:hover:bg-slate-800 active:scale-[0.98]"
      }`}
    >
      <div
        className={`w-12 h-12 rounded-xl flex items-center justify-center shrink-0 relative ${
          TONE_CLASSES[item.tone]
        }`}
      >
        <Icon size={22} strokeWidth={2} />
        {badgeCount > 0 && (
          <span className="absolute -top-1.5 -right-1.5 min-w-5 h-5 px-1 bg-red-600 text-white text-[10px] font-black tabular-nums flex items-center justify-center rounded-full border-2 border-white dark:border-slate-900">
            {badgeCount > 99 ? "99+" : badgeCount}
          </span>
        )}
      </div>
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-1.5 flex-wrap">
          <span className="font-bold text-sm text-slate-800 dark:text-slate-100">
            {item.label}
          </span>
          {item.requiresPin && hasPin && (
            <Lock
              size={12}
              className="text-amber-500/80 shrink-0"
              aria-label="محمي برمز PIN"
            />
          )}
          {item.statusLabel && (
            <>
              <span className="text-slate-300 dark:text-slate-600 text-xs" aria-hidden="true">
                ·
              </span>
              <StatusMeta statusLabel={item.statusLabel} statusTone={item.statusTone} />
            </>
          )}
        </div>
        <span className="text-xs text-slate-500 dark:text-slate-400 block truncate mt-0.5">
          {item.desc}
        </span>
      </div>
      <ChevronLeft size={18} className="text-slate-400 shrink-0" />
    </button>
  );
};

export const DesktopMoreMenu: React.FC<MoreMenuSharedProps> = (props) => {
  const { isOpen, onClose, hasPin, isOnline, isDriveConnected, driveSaveStatus, onQuickRefresh } =
    props;
  const [searchQuery, setSearchQuery] = useState("");
  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!isOpen) {
      setSearchQuery("");
      return;
    }

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        if (searchQuery) {
          setSearchQuery("");
        } else {
          onClose();
        }
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, onClose, searchQuery]);

  const sections = useMemo(() => buildMenuSections(props), [props]);
  const visibleSections = useMemo(
    () => filterSections(sections, searchQuery),
    [sections, searchQuery]
  );
  const totalItems = useMemo(
    () => sections.reduce((sum, s) => sum + s.items.length, 0),
    [sections]
  );

  if (!isOpen) return null;

  return (
    <>
      <div className="fixed inset-0 z-40" onClick={onClose} aria-hidden="true" />
      <div
        role="dialog"
        aria-label="لوحة التحكم الكاملة"
        dir="rtl"
        className="absolute top-full end-0 mt-2.5 w-[min(620px,calc(100vw-2rem))] bg-white dark:bg-slate-800 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-700 z-50 flex flex-col max-h-[82vh] animate-fade-in origin-top overflow-hidden"
      >
        <div className="p-3.5 bg-slate-50 dark:bg-slate-900 border-b border-slate-200 dark:border-slate-700 shrink-0 space-y-2.5">
          <div className="flex justify-between items-center gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-lg bg-amber-500/15 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
                <LayoutGrid size={17} />
              </div>
              <div className="min-w-0">
                <h2 className="text-sm font-black text-slate-800 dark:text-slate-100 leading-tight">
                  لوحة التحكم الكاملة
                </h2>
                <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  <span className="tabular-nums">{totalItems} أداة وقسم</span>
                  <span aria-hidden="true">·</span>
                  <span className={isOnline ? "text-emerald-600 dark:text-emerald-400" : "text-amber-600 dark:text-amber-400"}>
                    {isOnline ? "متصل بالإنترنت" : "وضع أوفلاين"}
                  </span>
                  {isDriveConnected && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="text-sky-600 dark:text-sky-400">
                        {driveSaveStatus === "syncing" ? "تتم المزامنة..." : "السحابة جاهزة"}
                      </span>
                    </>
                  )}
                </div>
              </div>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {onQuickRefresh && (
                <button
                  type="button"
                  onClick={() => {
                    onQuickRefresh();
                    onClose();
                  }}
                  className="px-2.5 py-1.5 rounded-lg text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-200/80 dark:hover:bg-slate-800 transition flex items-center gap-1.5 whitespace-nowrap shrink-0"
                  title="تحديث ومزامنة البيانات"
                >
                  <RefreshCw size={13} />
                  <span>تحديث</span>
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                className="p-1.5 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 transition"
                aria-label="إغلاق القائمة"
              >
                <X size={16} />
              </button>
            </div>
          </div>

          <div className="relative">
            <Search
              size={15}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
            />
            <input
              ref={searchInputRef}
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="بحث سريع في الأدوات والأقسام..."
              className="w-full pr-9 pl-8 py-1.5 text-xs font-medium bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 placeholder:text-slate-400 border border-slate-200 dark:border-slate-700 rounded-xl focus:outline-none focus:ring-2 focus:ring-amber-500/40 focus:border-amber-500 transition"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery("");
                  searchInputRef.current?.focus();
                }}
                className="absolute left-2 top-1/2 -translate-y-1/2 p-0.5 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                aria-label="مسح البحث"
              >
                <X size={14} />
              </button>
            )}
          </div>
        </div>

        <div className="p-4 space-y-4 overflow-y-auto custom-scrollbar flex-1">
          {visibleSections.length === 0 ? (
            <div className="py-10 text-center space-y-2">
              <p className="text-sm font-bold text-slate-600 dark:text-slate-300">
                لا توجد نتائج مطابقة لـ "{searchQuery}"
              </p>
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                className="text-xs font-bold text-amber-600 dark:text-amber-400 hover:underline"
              >
                عرض جميع الأدوات
              </button>
            </div>
          ) : (
            visibleSections.map((section, idx) => (
              <section
                key={section.id}
                className={
                  idx > 0
                    ? "pt-3 border-t border-slate-100 dark:border-slate-700/80"
                    : undefined
                }
              >
                <h3 className={`px-2 mb-2 text-xs font-extrabold ${section.accentClass}`}>
                  {section.title}
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                  {section.items.map((item) => (
                    <DesktopMenuRow key={item.id} item={item} hasPin={hasPin} />
                  ))}
                </div>
              </section>
            ))
          )}
          <div className="pt-3 border-t border-slate-100 dark:border-slate-700/80 flex justify-center">
            <PWAInstallButton variant="compact" onActionComplete={onClose} />
          </div>
        </div>
      </div>
    </>
  );
};

export const MobileMoreMenu: React.FC<MoreMenuSharedProps> = (props) => {
  const { isOpen, onClose, hasPin, isOnline, isDriveConnected, driveSaveStatus, onQuickRefresh } =
    props;
  const [searchQuery, setSearchQuery] = useState("");
  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!isOpen) {
      setSearchQuery("");
      return;
    }

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        if (searchQuery) {
          setSearchQuery("");
        } else {
          onClose();
        }
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOpen, onClose, searchQuery]);

  const sections = useMemo(() => buildMenuSections(props), [props]);
  const visibleSections = useMemo(
    () => filterSections(sections, searchQuery),
    [sections, searchQuery]
  );

  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="القائمة الكاملة"
      dir="rtl"
      className="fixed inset-0 z-[100] bg-slate-900/80 backdrop-blur-sm animate-fade-in flex flex-col"
      onClick={onClose}
    >
      <div
        className="bg-white dark:bg-slate-900 shadow-2xl flex flex-col h-full w-full"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="bg-slate-900 px-4 pb-3 pt-[calc(0.75rem+env(safe-area-inset-top))] text-white shrink-0 border-b border-slate-800 space-y-2.5">
          <div className="flex justify-between items-center gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="bg-slate-800 w-10 h-10 rounded-xl text-amber-500 flex items-center justify-center shrink-0">
                <LayoutGrid size={22} />
              </div>
              <div className="min-w-0">
                <h2 className="font-bold text-base leading-tight">القائمة الكاملة</h2>
                <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
                  <span className={isOnline ? "text-emerald-400" : "text-amber-400"}>
                    {isOnline ? "متصل" : "أوفلاين"}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>
                    {driveSaveStatus === "syncing"
                      ? "جاري المزامنة..."
                      : isDriveConnected
                      ? "Google Drive مرتبط"
                      : "حفظ محلي"}
                  </span>
                </div>
              </div>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              {onQuickRefresh && (
                <button
                  type="button"
                  onClick={() => {
                    onQuickRefresh();
                    onClose();
                  }}
                  className="min-w-[44px] min-h-[44px] px-2.5 rounded-xl hover:bg-white/10 active:bg-white/15 transition text-slate-300 hover:text-white flex items-center justify-center gap-1.5 text-xs font-bold whitespace-nowrap"
                  aria-label="تحديث ومزامنة"
                >
                  <RefreshCw size={16} />
                  <span>تحديث</span>
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                className="min-w-[44px] min-h-[44px] hover:bg-white/10 active:bg-white/15 rounded-full transition text-slate-300 hover:text-white flex items-center justify-center"
                aria-label="إغلاق القائمة"
              >
                <X size={22} />
              </button>
            </div>
          </div>

          <div className="relative">
            <Search
              size={16}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
            />
            <input
              ref={searchInputRef}
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="ابحث عن قسم أو أداة..."
              className="w-full min-h-[44px] pr-10 pl-10 py-2 text-sm bg-slate-800/90 text-white placeholder:text-slate-400 border border-slate-700 rounded-xl focus:outline-none focus:ring-2 focus:ring-amber-500/50 focus:border-amber-500 transition"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery("");
                  searchInputRef.current?.focus();
                }}
                className="absolute left-2 top-1/2 -translate-y-1/2 w-8 h-8 rounded-lg text-slate-400 hover:text-white flex items-center justify-center"
                aria-label="مسح البحث"
              >
                <X size={16} />
              </button>
            )}
          </div>
        </div>

        <div className="flex-1 space-y-5 p-4 overflow-y-auto pb-[calc(1.5rem+env(safe-area-inset-bottom))]">
          {visibleSections.length === 0 ? (
            <div className="py-12 text-center space-y-3">
              <p className="text-sm font-bold text-slate-600 dark:text-slate-300">
                لا توجد نتائج مطابقة لـ "{searchQuery}"
              </p>
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                className="min-h-[44px] px-4 rounded-xl bg-amber-500/15 text-amber-600 dark:text-amber-400 text-xs font-bold"
              >
                عرض جميع الأقسام
              </button>
            </div>
          ) : (
            visibleSections.map((section) => (
              <section key={section.id}>
                <h3 className={`text-xs font-extrabold mb-2.5 px-1 ${section.accentClass}`}>
                  {section.title}
                </h3>
                <div className="space-y-2">
                  {section.items.map((item) => (
                    <MobileMenuRow key={item.id} item={item} hasPin={hasPin} />
                  ))}
                </div>
              </section>
            ))
          )}

          <div className="pt-3 px-1 border-t border-slate-100 dark:border-slate-800 flex justify-center">
            <PWAInstallButton />
          </div>
        </div>
      </div>
    </div>
  );
};
