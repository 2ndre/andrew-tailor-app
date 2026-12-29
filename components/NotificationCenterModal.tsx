import React, { useMemo, useState, useRef, useEffect } from "react";
import {
  X,
  Bell,
  CheckCheck,
  Trash2,
  Clock,
  AlertTriangle,
  StickyNote,
  Info,
  Package,
  BellOff,
  Filter,
  Flame,
  ShoppingBag,
  Calendar,
  CheckSquare,
  EyeOff,
  MessageCircle,
  Search,
  RefreshCw,
  Settings,
  Check,
} from "lucide-react";
import { useAppStore } from "../store/useAppStore";
import { AppNotification } from "../types";
import { useBackButton } from "../hooks/useBackButton";
import { useHorizontalSwipe } from "../hooks/useHorizontalSwipe";
import ConfirmModal from "./ConfirmModal";
import { playClick, playSuccess } from "../services/audioService";
import {
  hapticImpactLight,
  hapticSelectionChanged,
} from "../services/hapticsService";
import {
  checkAndTriggerWebNotifications,
  clearAlertCooldownsForTarget,
  syncAllScheduledNotifications,
} from "../services/notificationSchedulerService";

interface NotificationCenterModalProps {
  isOpen: boolean;
  onClose: () => void;
  onNotificationClick: (notification: AppNotification) => void;
  onAction: (
    notification: AppNotification,
    action: "done" | "snooze" | "postpone" | "disable" | "mark_read",
  ) => void;
  onUpdateNotifications?: (notifications: AppNotification[]) => void;
  onOpenSettings?: () => void;
  isDropdown?: boolean;
}

type FilterType = "ALL" | "URGENT" | "ORDERS" | "INVENTORY" | "NOTES";

const NOTIFICATION_FILTER_ORDER: FilterType[] = [
  "ALL",
  "URGENT",
  "ORDERS",
  "NOTES",
  "INVENTORY",
];

const formatRelativeArabicTime = (isoDate: string): string => {
  const ts = new Date(isoDate).getTime();
  if (isNaN(ts)) return "";
  const diffMin = Math.floor((Date.now() - ts) / 60000);
  if (diffMin < 1) return "الآن";
  if (diffMin < 60) return `منذ ${diffMin} د`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `منذ ${diffHr} س`;
  const diffDays = Math.floor(diffHr / 24);
  if (diffDays === 1) return "أمس";
  return `منذ ${diffDays} يوم`;
};

const NotificationCenterModal: React.FC<NotificationCenterModalProps> = ({
  isOpen,
  onClose,
  onNotificationClick,
  onAction,
  onOpenSettings,
  isDropdown = false,
  onUpdateNotifications,
}) => {
  const notifications = useAppStore((s) => s.notifications);
  const storeMarkAllAsRead = useAppStore((s) => s.markAllNotificationsAsRead);
  const storeClearAll = useAppStore((s) => s.clearAllNotifications);
  const deleteNotification = useAppStore((s) => s.deleteNotification);

  const [filter, setFilter] = useState<FilterType>("ALL");
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [isRefreshing, setIsRefreshing] = useState(false);
  const filterBtnRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const listScrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    filterBtnRefs.current[filter]?.scrollIntoView({
      behavior: "smooth",
      inline: "center",
      block: "nearest",
    });
  }, [filter, isOpen]);

  const [confirmConfig, setConfirmConfig] = useState<{
    isOpen: boolean;
    title: string;
    message: string;
    onConfirm: () => void;
    confirmText: string;
  }>({
    isOpen: false,
    title: "",
    message: "",
    onConfirm: () => {},
    confirmText: "",
  });

  useBackButton(onClose, isOpen);

  const switchFilterByStep = (step: 1 | -1) => {
    const idx = NOTIFICATION_FILTER_ORDER.indexOf(filter);
    if (idx === -1) return false;
    const nextIdx = idx + step;
    if (nextIdx < 0 || nextIdx >= NOTIFICATION_FILTER_ORDER.length) return false;
    playClick();
    hapticSelectionChanged();
    setFilter(NOTIFICATION_FILTER_ORDER[nextIdx]);
    setTimeout(() => {
      listScrollRef.current?.scrollTo({ top: 0, behavior: "smooth" });
    }, 10);
    return true;
  };

  const notifSwipeHandlers = useHorizontalSwipe({
    onNext: () => switchFilterByStep(1),
    onPrev: () => switchFilterByStep(-1),
    enabled: isOpen && !confirmConfig.isOpen,
    isRtl: true,
  });

  React.useEffect(() => {
    if (!isOpen) return;
    const handleGlobalKeys = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (confirmConfig.isOpen) {
          setConfirmConfig({ ...confirmConfig, isOpen: false });
        } else {
          onClose();
        }
      } else if (e.key === "Enter" && !e.shiftKey) {
        if (confirmConfig.isOpen) {
          e.preventDefault();
          confirmConfig.onConfirm();
          setConfirmConfig({ ...confirmConfig, isOpen: false });
        }
      }
    };
    window.addEventListener("keydown", handleGlobalKeys);
    return () => window.removeEventListener("keydown", handleGlobalKeys);
  }, [isOpen, confirmConfig, onClose]);

  const activeNotifications = useMemo(
    () => notifications.filter((n) => !n.isDeleted),
    [notifications],
  );

  // --- Smart Statistics & Category Counts ---
  const stats = useMemo(() => {
    const unread = activeNotifications.filter((n) => !n.isRead).length;
    const urgent = activeNotifications.filter((n) =>
      ["urgent", "late", "low_stock"].includes(n.subType),
    ).length;
    const ordersCount = activeNotifications.filter(
      (n) => n.type === "order",
    ).length;
    const notesCount = activeNotifications.filter(
      (n) => n.type === "note",
    ).length;
    const inventoryCount = activeNotifications.filter(
      (n) => n.type === "inventory",
    ).length;

    return {
      total: activeNotifications.length,
      unread,
      urgent,
      ordersCount,
      notesCount,
      inventoryCount,
    };
  }, [activeNotifications]);

  // --- Filtering & Sorting ---
  const filteredNotifications = useMemo(() => {
    let filtered = activeNotifications;

    switch (filter) {
      case "URGENT":
        filtered = filtered.filter((n) =>
          ["urgent", "late", "low_stock"].includes(n.subType),
        );
        break;
      case "ORDERS":
        filtered = filtered.filter((n) => n.type === "order");
        break;
      case "INVENTORY":
        filtered = filtered.filter((n) => n.type === "inventory");
        break;
      case "NOTES":
        filtered = filtered.filter((n) => n.type === "note");
        break;
    }

    if (unreadOnly) {
      filtered = filtered.filter((n) => !n.isRead);
    }

    const q = searchQuery.trim().toLowerCase();
    if (q) {
      filtered = filtered.filter(
        (n) =>
          n.title.toLowerCase().includes(q) ||
          n.message.toLowerCase().includes(q),
      );
    }

    // Sort: Unread first, then Urgent/Late priority, then Newest
    return [...filtered].sort((a, b) => {
      if (a.isRead !== b.isRead) return a.isRead ? 1 : -1;
      const score = (type: string) => {
        if (["late", "urgent", "low_stock"].includes(type)) return 2;
        if (["reminder"].includes(type)) return 1;
        return 0;
      };
      const scoreA = score(a.subType);
      const scoreB = score(b.subType);
      if (scoreA !== scoreB) return scoreB - scoreA;
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    });
  }, [activeNotifications, filter, unreadOnly, searchQuery]);

  // --- Grouping Logic ---
  const groupedNotifications = useMemo(() => {
    const groups: Record<string, AppNotification[]> = {};

    const now = new Date();
    const today = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate(),
    ).getTime();
    const yesterday = new Date(today - 86400000).getTime();

    filteredNotifications.forEach((note) => {
      const noteDate = new Date(note.createdAt);
      const noteTime = new Date(
        noteDate.getFullYear(),
        noteDate.getMonth(),
        noteDate.getDate(),
      ).getTime();

      let key = "الأقدم";
      if (noteTime === today) key = "اليوم";
      else if (noteTime === yesterday) key = "الأمس";

      if (!groups[key]) groups[key] = [];
      groups[key].push(note);
    });

    const orderedKeys = ["اليوم", "الأمس", "الأقدم"].filter(
      (k) => groups[k]?.length > 0,
    );
    return orderedKeys.map((key) => ({ title: key, items: groups[key] }));
  }, [filteredNotifications]);

  // --- Actions ---
  const handleManualScan = async () => {
    if (isRefreshing) return;
    setIsRefreshing(true);
    playClick();
    hapticImpactLight();
    try {
      await checkAndTriggerWebNotifications();
      await syncAllScheduledNotifications();
      playSuccess();
    } finally {
      setTimeout(() => setIsRefreshing(false), 350);
    }
  };

  const handleMarkAllAsRead = async () => {
    playClick();
    hapticImpactLight();
    const lastModified = new Date().toISOString();
    const updated = notifications.map((n) =>
      n.isDeleted || n.isRead ? n : { ...n, isRead: true, lastModified },
    );
    await storeMarkAllAsRead();
    for (const n of notifications) {
      if (!n.isDeleted && !n.isRead && n.targetId) {
        await clearAlertCooldownsForTarget(n.type, n.targetId);
      }
    }
    if (onUpdateNotifications) onUpdateNotifications(updated);
    void syncAllScheduledNotifications();
  };

  const handleClearAll = () => {
    if (activeNotifications.length === 0) return;
    playClick();
    hapticImpactLight();
    setConfirmConfig({
      isOpen: true,
      title: "مسح سجل الإشعارات",
      message: "هل أنت متأكد من مسح جميع الإشعارات الداخلية نهائياً؟",
      confirmText: "نعم، مسح الكل",
      onConfirm: async () => {
        const lastModified = new Date().toISOString();
        const updated = notifications.map((n) => ({
          ...n,
          isRead: true,
          isDeleted: true,
          lastModified,
        }));
        await storeClearAll();
        for (const n of activeNotifications) {
          if (n.targetId) {
            await clearAlertCooldownsForTarget(n.type, n.targetId);
          }
        }
        if (onUpdateNotifications) onUpdateNotifications(updated);
        void syncAllScheduledNotifications();
        setConfirmConfig((prev) => ({ ...prev, isOpen: false }));
      },
    });
  };

  const getCardStyle = (type: string, subType: string) => {
    const base =
      "relative p-3.5 sm:p-4 rounded-2xl border transition-all duration-200 hover:shadow-md group overflow-hidden cursor-pointer";

    if (["late", "urgent", "low_stock"].includes(subType)) {
      return {
        container: `${base} bg-white dark:bg-slate-900 border-red-200/90 dark:border-red-900/40`,
        iconBg:
          "bg-red-50 dark:bg-red-900/20 text-red-600 dark:text-red-400 border border-red-100 dark:border-red-800/40",
        Icon: subType === "low_stock" ? Package : Flame,
        typeLabel:
          subType === "low_stock"
            ? "نواقص مخزون"
            : subType === "late"
              ? "طلب متأخر"
              : "عاجل",
        color: "text-red-600 dark:text-red-400",
      };
    }
    if (type === "order")
      return {
        container: `${base} bg-white dark:bg-slate-900 border-blue-200/90 dark:border-blue-900/40`,
        iconBg:
          "bg-blue-50 dark:bg-blue-900/20 text-blue-600 dark:text-blue-400 border border-blue-100 dark:border-blue-800/40",
        Icon: ShoppingBag,
        typeLabel: "طلبات التفصيل",
        color: "text-blue-600 dark:text-blue-400",
      };
    if (type === "note")
      return {
        container: `${base} bg-white dark:bg-slate-900 border-amber-200/90 dark:border-amber-900/40`,
        iconBg:
          "bg-amber-50 dark:bg-amber-900/20 text-amber-600 dark:text-amber-400 border border-amber-100 dark:border-amber-800/40",
        Icon: StickyNote,
        typeLabel: "الملاحظات",
        color: "text-amber-600 dark:text-amber-400",
      };
    return {
      container: `${base} bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800`,
      iconBg:
        "bg-slate-50 dark:bg-slate-800 text-slate-500 border border-slate-100 dark:border-slate-700/50",
      Icon: Info,
      typeLabel: "إشعار نظام",
      color: "text-slate-500 dark:text-slate-400",
    };
  };

  if (!isOpen) return null;

  const wrapperClass = isDropdown
    ? "absolute top-full end-0 mt-3 w-[max(340px,min(480px,100vw-2rem))] h-[580px] max-h-[82vh] bg-white dark:bg-slate-900 rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-800 z-50 overflow-hidden flex flex-col animate-fade-in origin-top-right ring-1 ring-black/5"
    : "fixed inset-0 bg-black/70 backdrop-blur-sm flex items-center justify-center z-[150] md:p-6 animate-fade-in";

  const innerClass = isDropdown
    ? "flex flex-col h-full overflow-hidden"
    : "bg-white dark:bg-slate-900 w-full h-full md:h-[86vh] md:max-w-xl md:rounded-3xl shadow-2xl flex flex-col animate-fade-in overflow-hidden relative";

  const backdrop = isDropdown ? (
    <div className="fixed inset-0 z-40" onClick={onClose} />
  ) : null;

  const filterTabs = [
    { id: "ALL" as FilterType, label: "الكل", count: stats.total, icon: Filter },
    { id: "URGENT" as FilterType, label: "عاجل", count: stats.urgent, icon: Flame },
    { id: "ORDERS" as FilterType, label: "طلبات", count: stats.ordersCount, icon: ShoppingBag },
    { id: "NOTES" as FilterType, label: "ملاحظات", count: stats.notesCount, icon: StickyNote },
    { id: "INVENTORY" as FilterType, label: "مخزن", count: stats.inventoryCount, icon: Package },
  ];

  const content = (
    <div className={innerClass} onClick={(e) => e.stopPropagation()}>
      {!isDropdown && (
        <div className="sm:hidden w-12 h-1.5 bg-slate-400/30 rounded-full mx-auto mt-2.5 absolute top-0 left-1/2 -translate-x-1/2 z-30" />
      )}

      {/* Header */}
      <div className="bg-slate-900 p-4 pt-[calc(1rem+env(safe-area-inset-top))] flex justify-between items-center text-white shrink-0 shadow-md z-20">
        <div className="flex items-center gap-3 min-w-0">
          <div className="relative shrink-0">
            <div className="bg-slate-800 p-2 rounded-xl text-amber-500 font-bold border border-slate-700/80">
              <Bell size={22} />
            </div>
            {stats.unread > 0 && (
              <span className="absolute -top-1.5 -right-1.5 flex h-5 min-w-[20px] px-1 items-center justify-center rounded-full bg-red-600 text-[10px] font-black text-white ring-2 ring-slate-900 tabular-nums">
                {stats.unread}
              </span>
            )}
          </div>
          <div className="text-right min-w-0">
            <h2 className="font-bold text-base sm:text-lg text-white truncate">
              الإشعارات الداخلية
            </h2>
            <p className="text-xs text-slate-300 tabular-nums">
              {stats.unread > 0
                ? `${stats.unread} غير مقروء من أصل ${stats.total}`
                : stats.total > 0
                  ? `جميع الإشعارات مقروءة (${stats.total})`
                  : "لا توجد تنبيهات نشطة"}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={handleManualScan}
            disabled={isRefreshing}
            className="hover:bg-white/10 p-2 rounded-xl transition text-slate-300 hover:text-amber-400 disabled:opacity-50"
            title="فحص وتحديث التنبيهات الآن"
          >
            <RefreshCw size={18} className={isRefreshing ? "animate-spin" : ""} />
          </button>
          {onOpenSettings && (
            <button
              type="button"
              onClick={() => {
                playClick();
                onOpenSettings();
              }}
              className="hover:bg-white/10 p-2 rounded-xl transition text-slate-300 hover:text-amber-400"
              title="إعدادات التنبيهات الداخلية"
            >
              <Settings size={18} />
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="hover:bg-white/10 p-2 rounded-xl transition text-slate-300 hover:text-white"
            aria-label="إغلاق"
          >
            <X size={22} />
          </button>
        </div>
      </div>

      {/* Urgent Banner (Contextual) */}
      {stats.urgent > 0 && filter !== "URGENT" && (
        <div className="bg-gradient-to-l from-red-600 to-rose-600 text-white px-3.5 py-2.5 shrink-0 flex items-center justify-between shadow-sm mx-4 mt-3 rounded-xl">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="bg-white/20 p-1.5 rounded-lg shrink-0">
              <AlertTriangle size={16} />
            </div>
            <div className="min-w-0">
              <div className="font-bold text-xs sm:text-sm tabular-nums truncate">
                تنبيهات عاجلة وهامة ({stats.urgent})
              </div>
              <div className="text-[10px] text-white/90 truncate">
                يوجد طلبات متأخرة أو نواقص مخزون تتطلب متابعة.
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              playClick();
              setFilter("URGENT");
            }}
            className="bg-white/20 hover:bg-white/30 text-white px-3 py-1.5 rounded-lg text-xs font-bold transition whitespace-nowrap shrink-0"
          >
            عرض العاجل
          </button>
        </div>
      )}

      {/* Filter Tabs + Search & Unread Bar */}
      <div className="px-4 pt-3 pb-2.5 bg-white dark:bg-slate-900 border-b border-slate-100 dark:border-slate-800 shrink-0 space-y-2.5">
        <div className="flex gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
          {filterTabs.map((f) => (
            <button
              key={f.id}
              type="button"
              ref={(el) => {
                filterBtnRefs.current[f.id] = el;
              }}
              onClick={() => {
                playClick();
                hapticSelectionChanged();
                setFilter(f.id);
              }}
              className={`flex items-center gap-1.5 px-3 py-2 rounded-xl text-[11px] font-bold transition whitespace-nowrap shrink-0 border ${
                filter === f.id
                  ? "bg-amber-600 text-white border-amber-600 shadow-sm"
                  : "bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:border-slate-300 hover:text-amber-600 dark:hover:text-amber-400"
              }`}
            >
              <f.icon size={13} />
              <span>{f.label}</span>
              {f.count > 0 && (
                <span
                  className={`text-[10px] font-black tabular-nums ${
                    filter === f.id ? "text-amber-100" : "text-slate-400"
                  }`}
                >
                  ({f.count})
                </span>
              )}
            </button>
          ))}
        </div>

        {activeNotifications.length > 0 && (
          <div className="flex items-center gap-2">
            <div className="relative flex-1">
              <Search
                size={13}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
              />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="بحث في الإشعارات..."
                className="w-full pr-8 pl-7 py-1.5 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl outline-none focus:border-amber-500 text-slate-800 dark:text-white"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery("")}
                  className="absolute left-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                >
                  <X size={12} />
                </button>
              )}
            </div>
            <button
              type="button"
              onClick={() => {
                playClick();
                setUnreadOnly((v) => !v);
              }}
              className={`px-2.5 py-1.5 rounded-xl text-[11px] font-bold border transition whitespace-nowrap shrink-0 ${
                unreadOnly
                  ? "bg-amber-50 dark:bg-amber-900/25 text-amber-700 dark:text-amber-400 border-amber-300 dark:border-amber-700"
                  : "bg-slate-50 dark:bg-slate-800 text-slate-500 dark:text-slate-400 border-slate-200 dark:border-slate-700"
              }`}
            >
              غير المقروء ({stats.unread})
            </button>
          </div>
        )}
      </div>

      {/* Notifications List */}
      <div
        ref={listScrollRef}
        onTouchStart={notifSwipeHandlers.onTouchStart}
        onTouchMove={notifSwipeHandlers.onTouchMove}
        onTouchEnd={notifSwipeHandlers.onTouchEnd}
        className={`flex-1 overflow-y-auto custom-scrollbar px-4 py-3 space-y-5 touch-pan-y ${
          isDropdown
            ? "bg-slate-50/40 dark:bg-slate-900"
            : "bg-slate-50 dark:bg-slate-950"
        }`}
      >
        {groupedNotifications.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-slate-400 dark:text-slate-500 animate-fade-in py-12 text-center">
            <div className="w-16 h-16 bg-slate-200/80 dark:bg-slate-800 rounded-full flex items-center justify-center mb-3">
              <BellOff size={30} className="opacity-50" strokeWidth={1.6} />
            </div>
            <h3 className="font-bold text-base mb-1 text-slate-600 dark:text-slate-300">
              {unreadOnly
                ? "لا توجد إشعارات غير مقروءة"
                : searchQuery
                  ? "لا توجد نتائج مطابقة للبحث"
                  : "لا توجد إشعارات حالياً"}
            </h3>
            <p className="text-xs opacity-80">
              {unreadOnly || searchQuery
                ? "جرّب إزالة الفلتر لعرض كافة التنبيهات."
                : "أنت على اطلاع كامل بجميع الطلبات والمواعيد."}
            </p>
            {(unreadOnly || searchQuery || filter !== "ALL") && (
              <button
                type="button"
                onClick={() => {
                  setUnreadOnly(false);
                  setSearchQuery("");
                  setFilter("ALL");
                }}
                className="mt-3 px-3.5 py-1.5 rounded-xl text-xs font-bold bg-amber-500/15 text-amber-700 dark:text-amber-400 hover:bg-amber-500/25 transition"
              >
                عرض الكل
              </button>
            )}
          </div>
        ) : (
          groupedNotifications.map((group) => (
            <div key={group.title} className="space-y-2.5 animate-slide-up">
              <div className="text-[11px] font-bold text-slate-400 flex items-center justify-between sticky top-0 bg-slate-50/95 dark:bg-slate-950/95 py-1 z-10 backdrop-blur-sm">
                <span className="flex items-center gap-1.5">
                  <Calendar size={12} /> {group.title}
                </span>
                <span className="tabular-nums opacity-75">
                  {group.items.length}
                </span>
              </div>
              {group.items.map((note) => {
                const style = getCardStyle(note.type, note.subType);
                const relTime = formatRelativeArabicTime(note.createdAt);
                const exactTime = new Date(note.createdAt).toLocaleTimeString(
                  "ar-EG",
                  {
                    hour: "2-digit",
                    minute: "2-digit",
                  },
                );
                return (
                  <div
                    key={note.id}
                    onClick={() => onNotificationClick(note)}
                    className={`${style.container} ${
                      !note.isRead
                        ? "shadow-sm ring-1 ring-amber-400/35 dark:ring-amber-500/25"
                        : "opacity-80 hover:opacity-100"
                    }`}
                  >
                    <div className="flex gap-3">
                      <div
                        className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${style.iconBg}`}
                      >
                        <style.Icon size={19} />
                      </div>

                      <div className="flex-1 min-w-0">
                        <div className="flex justify-between items-start gap-2 mb-1">
                          <h4
                            className={`text-sm font-bold truncate ${
                              !note.isRead
                                ? "text-slate-900 dark:text-white"
                                : "text-slate-600 dark:text-slate-400"
                            }`}
                          >
                            {note.title}
                          </h4>
                          <span className="text-[10px] text-slate-400 whitespace-nowrap tabular-nums shrink-0">
                            {relTime ? `${relTime} · ${exactTime}` : exactTime}
                          </span>
                        </div>

                        <div className="flex items-center gap-1.5 text-[10px] font-bold text-slate-400 mb-1.5">
                          <span className={style.color}>{style.typeLabel}</span>
                          {!note.isRead && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="text-amber-600 dark:text-amber-400">
                                جديد
                              </span>
                            </>
                          )}
                        </div>

                        <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed mb-3 line-clamp-2">
                          {note.message}
                        </p>

                        {/* Action Toolbar */}
                        <div
                          className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <div className="flex flex-wrap items-center gap-1.5">
                            {(note.type === "note" || note.type === "order") && (
                              <button
                                type="button"
                                onClick={() => onAction(note, "done")}
                                className="flex items-center gap-1 px-2.5 py-1.5 min-h-[32px] bg-green-50 dark:bg-green-900/20 hover:bg-green-100 dark:hover:bg-green-900/40 text-green-700 dark:text-green-400 rounded-lg text-[11px] font-bold transition whitespace-nowrap"
                              >
                                <CheckSquare size={12} />
                                {note.type === "order" ? "تسليم" : "إنجاز"}
                              </button>
                            )}

                            {note.type === "order" &&
                              (note.subType === "late" ||
                                note.subType === "urgent") && (
                                <button
                                  type="button"
                                  onClick={() => onAction(note, "postpone")}
                                  className="flex items-center gap-1 px-2.5 py-1.5 min-h-[32px] bg-amber-50 dark:bg-amber-900/20 hover:bg-amber-100 dark:hover:bg-amber-900/40 text-amber-700 dark:text-amber-400 rounded-lg text-[11px] font-bold transition whitespace-nowrap"
                                >
                                  <MessageCircle size={12} /> تأجيل ومراسلة
                                </button>
                              )}

                            {note.type === "note" && (
                              <button
                                type="button"
                                onClick={() => onAction(note, "snooze")}
                                className="flex items-center gap-1 px-2.5 py-1.5 min-h-[32px] bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 rounded-lg text-[11px] font-bold transition whitespace-nowrap"
                              >
                                <Clock size={12} /> تأجيل ساعة
                              </button>
                            )}

                            {note.type === "inventory" &&
                              note.subType === "low_stock" && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => onAction(note, "disable")}
                                    className="flex items-center gap-1 px-2.5 py-1.5 min-h-[32px] bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 rounded-lg text-[11px] font-bold transition whitespace-nowrap"
                                  >
                                    <EyeOff size={12} /> تعطيل الصنف
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => onAction(note, "snooze")}
                                    className="flex items-center gap-1 px-2.5 py-1.5 min-h-[32px] bg-amber-50 dark:bg-amber-900/20 hover:bg-amber-100 dark:hover:bg-amber-900/40 text-amber-700 dark:text-amber-400 rounded-lg text-[11px] font-bold transition whitespace-nowrap"
                                  >
                                    <Clock size={12} /> تذكير لاحقاً
                                  </button>
                                </>
                              )}

                            {!note.isRead && (
                              <button
                                type="button"
                                onClick={() => onAction(note, "mark_read")}
                                className="flex items-center gap-1 px-2.5 py-1.5 min-h-[32px] bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 rounded-lg text-[11px] font-bold transition whitespace-nowrap"
                              >
                                <Check size={12} /> تم القراءة
                              </button>
                            )}
                          </div>

                          <button
                            type="button"
                            onClick={async (e) => {
                              e.stopPropagation();
                              playClick();
                              hapticImpactLight();
                              setConfirmConfig({
                                isOpen: true,
                                title: "حذف الإشعار",
                                message:
                                  "هل أنت متأكد من حذف هذا الإشعار بشكل نهائي من السجلات والسحابة؟",
                                confirmText: "حذف الإشعار",
                                onConfirm: async () => {
                                  setConfirmConfig((prev) => ({
                                    ...prev,
                                    isOpen: false,
                                  }));
                                  await deleteNotification(note.id);
                                  if (note.targetId) {
                                    await clearAlertCooldownsForTarget(
                                      note.type,
                                      note.targetId,
                                    );
                                  }
                                  void syncAllScheduledNotifications();
                                },
                              });
                            }}
                            className="p-2 text-slate-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-lg transition-colors shrink-0"
                            title="حذف الإشعار"
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          ))
        )}
      </div>

      {/* Footer Actions */}
      <div className="p-3.5 sm:p-4 bg-white dark:bg-slate-900 border-t border-slate-100 dark:border-slate-800 flex justify-between items-center shrink-0 shadow-[0_-4px_6px_-1px_rgba(0,0,0,0.05)] z-20">
        <button
          type="button"
          onClick={handleMarkAllAsRead}
          disabled={stats.unread === 0}
          className="text-xs font-bold text-amber-600 dark:text-amber-500 flex items-center gap-1.5 hover:bg-amber-50 dark:hover:bg-amber-900/20 px-3 py-2 rounded-xl transition disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap"
        >
          <CheckCheck size={16} /> قراءة الكل
        </button>
        <button
          type="button"
          onClick={handleClearAll}
          disabled={activeNotifications.length === 0}
          className="text-xs font-bold text-red-600 dark:text-red-400 flex items-center gap-1.5 hover:bg-red-50 dark:hover:bg-red-900/20 px-3 py-2 rounded-xl transition disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap"
        >
          <Trash2 size={16} /> مسح السجل
        </button>
      </div>
    </div>
  );

  if (isDropdown) {
    return (
      <>
        {backdrop}
        <div className={wrapperClass}>{content}</div>
        <ConfirmModal
          isOpen={confirmConfig.isOpen}
          title={confirmConfig.title}
          message={confirmConfig.message}
          onConfirm={confirmConfig.onConfirm}
          onCancel={() =>
            setConfirmConfig((prev) => ({ ...prev, isOpen: false }))
          }
          confirmText={confirmConfig.confirmText}
          variant="danger"
          zIndex={200}
        />
      </>
    );
  }

  return (
    <>
      {backdrop}
      <div className={wrapperClass} onClick={isDropdown ? undefined : onClose}>
        {content}
        <ConfirmModal
          isOpen={confirmConfig.isOpen}
          title={confirmConfig.title}
          message={confirmConfig.message}
          onConfirm={confirmConfig.onConfirm}
          onCancel={() =>
            setConfirmConfig((prev) => ({ ...prev, isOpen: false }))
          }
          confirmText={confirmConfig.confirmText}
          variant="danger"
          zIndex={200}
        />
      </div>
    </>
  );
};

export default NotificationCenterModal;
