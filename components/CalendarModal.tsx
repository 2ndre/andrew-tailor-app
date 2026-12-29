import React, { useState, useEffect, useMemo, useRef, useCallback } from "react";
import {
  Order,
  OrderStatus,
  Note,
  Employee,
  formatDigits,
} from "../types";
import {
  X,
  ChevronLeft,
  ChevronRight,
  Calendar as CalendarIcon,
  Clock,
  Search,
  Plus,
  Printer,
  Download,
  CheckCircle2,
  AlertTriangle,
  Flame,
  Package,
  StickyNote,
  Users,
  Phone,
  MessageCircle,
  Edit3,
  CalendarPlus,
  CalendarClock,
  SlidersHorizontal,
  ArrowUpRight,
  Eye,
  EyeOff,
  Check,
  Bell,
} from "lucide-react";
import { Capacitor } from "@capacitor/core";
import { Filesystem, Directory, Encoding } from "@capacitor/filesystem";
import { Share } from "@capacitor/share";
import { useAppStore } from "../store/useAppStore";
import { useBackButton } from "../hooks/useBackButton";
import { useHorizontalSwipe } from "../hooks/useHorizontalSwipe";
import { playClick, playSuccess } from "../services/audioService";
import { hapticImpactLight, hapticSelectionChanged } from "../services/hapticsService";
import { formatLocalYMD } from "../services/notificationSchedulerService";
import { escapeHtml } from "../services/inventoryPosService";
import {
  isElectron,
  getIpcRenderer,
  openExternalUrl,
} from "../services/platformService";
import { openWhatsAppChat } from "../services/whatsappService";
import PrintPreviewModal from "./PrintPreviewModal";

type CalendarViewMode = "month" | "week" | "agenda";
type CalendarFilterType =
  | "all"
  | "deliveries"
  | "urgent_late"
  | "received"
  | "notes"
  | "absences";

interface CalendarModalProps {
  isOpen: boolean;
  onClose: () => void;
  orders: Order[];
  notes?: Note[];
  employees?: Employee[];
  onOpenOrder?: (order: Order) => void;
  onCreateOrderForDate?: (dateYmd: string, appointmentTime?: string) => void;
  onQuickStatusChange?: (orderId: string, status: OrderStatus) => void;
  onQuickRescheduleOrder?: (
    orderId: string,
    newDeliveryDate: string,
    newAppointmentTime?: string
  ) => void;
  onOpenNote?: (noteId: string) => void;
  onOpenEmployees?: () => void;
  onOpenAlertsSettings?: () => void;
}

const TIME_SLOT_OPTIONS = Array.from({ length: 13 }, (_, i) => {
  const hour = i + 10;
  const displayHour = hour > 12 ? hour - 12 : hour;
  const suffix = hour >= 12 ? "م" : "ص";
  return {
    id: `${hour}:00`,
    label: `${displayHour}:00 ${suffix}`,
  };
});

const WEEKDAY_NAMES = [
  "الأحد",
  "الاثنين",
  "الثلاثاء",
  "الأربعاء",
  "الخميس",
  "الجمعة",
  "السبت",
];

const parseYmdParts = (
  ymd?: string
): { year: number; month: number; day: number } | null => {
  if (!ymd) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(ymd).trim());
  if (!m) return null;
  return {
    year: Number(m[1]),
    month: Number(m[2]) - 1,
    day: Number(m[3]),
  };
};

const ymdToLocalDate = (ymd: string): Date => {
  const parts = parseYmdParts(ymd);
  if (!parts) return new Date(ymd);
  return new Date(parts.year, parts.month, parts.day, 12, 0, 0, 0);
};

const extractLocalYmdFromAny = (raw?: string): string => {
  if (!raw) return "";
  const trimmed = String(raw).trim();
  const direct = /^(\d{4}-\d{2}-\d{2})$/.exec(trimmed);
  if (direct) return direct[1];
  const parsed = new Date(trimmed);
  if (isNaN(parsed.getTime())) return "";
  return formatLocalYMD(parsed);
};

const addDaysToYmd = (ymd: string, delta: number): string => {
  const d = ymdToLocalDate(ymd);
  d.setDate(d.getDate() + delta);
  return formatLocalYMD(d);
};

const formatTimeSlotLabel = (slot?: string): string => {
  if (!slot) return "";
  const found = TIME_SLOT_OPTIONS.find((t) => t.id === slot);
  if (found) return found.label;
  const m = /^(\d{1,2}):(\d{2})$/.exec(slot.trim());
  if (!m) return slot;
  const h = Number(m[1]);
  const min = m[2];
  const period = h >= 12 ? "م" : "ص";
  const dh = h === 0 ? 12 : h > 12 ? h - 12 : h;
  return `${dh}:${min} ${period}`;
};

const parseSlotSortMinutes = (slot?: string): number => {
  if (!slot) return 9999;
  const m = /^(\d{1,2}):(\d{2})/.exec(slot.trim());
  if (!m) return 9998;
  return Number(m[1]) * 60 + Number(m[2]);
};

const getOrderRemaining = (o: Order): number => {
  const price = parseFloat(o.price) || 0;
  const discount = parseFloat(o.discount || "0") || 0;
  const deposit = parseFloat(o.deposit) || 0;
  return Math.max(0, price - discount - deposit);
};

const formatPhoneForWhatsapp = (raw?: string): string => {
  let clean = String(raw || "").replace(/\D/g, "");
  if (clean.length === 11 && clean.startsWith("01")) clean = "2" + clean;
  else if (clean.length === 10) clean = "20" + clean;
  return clean;
};

const SwipeableCalendarStrip: React.FC<{
  children: React.ReactNode;
  className?: string;
}> = ({ children, className = "" }) => {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [canScrollStart, setCanScrollStart] = useState(false);
  const [canScrollEnd, setCanScrollEnd] = useState(false);

  const updateScrollEdges = () => {
    const el = scrollRef.current;
    if (!el) return;
    const maxScroll = Math.max(0, el.scrollWidth - el.clientWidth);
    const pos = Math.abs(el.scrollLeft);
    setCanScrollStart(pos > 6);
    setCanScrollEnd(maxScroll - pos > 6);
  };

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const raf = requestAnimationFrame(updateScrollEdges);
    const ro =
      typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(() => updateScrollEdges())
        : null;
    ro?.observe(el);
    window.addEventListener("resize", updateScrollEdges);
    return () => {
      cancelAnimationFrame(raf);
      ro?.disconnect();
      window.removeEventListener("resize", updateScrollEdges);
    };
  }, [children]);

  const stepScroll = (direction: "start" | "end") => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollBy({ left: direction === "end" ? -180 : 180, behavior: "smooth" });
  };

  return (
    <div
      className="relative flex items-center w-full min-w-0 max-w-full"
      onTouchStart={(e) => e.stopPropagation()}
      onTouchMove={(e) => e.stopPropagation()}
      onTouchEnd={(e) => e.stopPropagation()}
      data-no-swipe="true"
    >
      {canScrollStart && (
        <button
          type="button"
          onClick={() => stepScroll("start")}
          aria-label="التمرير لبداية الشريط"
          className="hidden sm:flex items-center justify-center w-7 h-9 shrink-0 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-amber-50 dark:hover:bg-amber-900/20 hover:text-amber-600 ml-1 transition"
        >
          <ChevronRight size={15} />
        </button>
      )}
      <div
        ref={scrollRef}
        onScroll={updateScrollEdges}
        style={{ touchAction: "pan-x", WebkitOverflowScrolling: "touch" }}
        className={`flex-1 min-w-0 overflow-x-auto no-scrollbar select-none overscroll-x-contain ${className}`}
      >
        {children}
      </div>
      {canScrollEnd && (
        <button
          type="button"
          onClick={() => stepScroll("end")}
          aria-label="التمرير لنهاية الشريط"
          className="hidden sm:flex items-center justify-center w-7 h-9 shrink-0 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-amber-50 dark:hover:bg-amber-900/20 hover:text-amber-600 mr-1 transition"
        >
          <ChevronLeft size={15} />
        </button>
      )}
    </div>
  );
};

const CalendarModal: React.FC<CalendarModalProps> = ({
  isOpen,
  onClose,
  orders,
  notes: notesProp,
  employees: employeesProp,
  onOpenOrder,
  onCreateOrderForDate,
  onQuickStatusChange,
  onQuickRescheduleOrder,
  onOpenNote,
  onOpenEmployees,
  onOpenAlertsSettings,
}) => {
  const settings = useAppStore((s) => s.settings);
  const storeNotes = useAppStore((s) => s.notes);
  const storeEmployees = useAppStore((s) => s.employees);
  const showDialog = useAppStore((s) => s.showDialog);

  const notes = notesProp ?? storeNotes;
  const employees = employeesProp ?? storeEmployees;
  const numStyle = settings.numberFormatStyle || "western";
  const privacyMode = Boolean(settings.enablePrivacyMode);

  const todayYmd = formatLocalYMD(new Date());
  const [currentDate, setCurrentDate] = useState<Date>(() => new Date());
  const [selectedYmd, setSelectedYmd] = useState<string>(todayYmd);
  const [viewMode, setViewMode] = useState<CalendarViewMode>("month");
  const [filterType, setFilterType] = useState<CalendarFilterType>("all");
  const [searchTerm, setSearchTerm] = useState("");
  const [assigneeFilter, setAssigneeFilter] = useState<string>("all");
  const [showDelivered, setShowDelivered] = useState<boolean>(true);
  const [isMobileDaySheetOpen, setIsMobileDaySheetOpen] = useState(false);

  // Inline rescheduler state for a specific order inside selected-day panel
  const [rescheduleTargetId, setRescheduleTargetId] = useState<string | null>(null);
  const [rescheduleDateInput, setRescheduleDateInput] = useState<string>("");
  const [rescheduleTimeInput, setRescheduleTimeInput] = useState<string>("");

  // Print preview state
  const [printPreviewState, setPrintPreviewState] = useState<{
    isOpen: boolean;
    html: string;
    title: string;
  }>({ isOpen: false, html: "", title: "" });

  const [isExportingIcs, setIsExportingIcs] = useState(false);
  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isOpen) {
      const today = formatLocalYMD(new Date());
      setSelectedYmd((prev) => prev || today);
      setIsMobileDaySheetOpen(false);
      setRescheduleTargetId(null);
    }
  }, [isOpen]);

  // Layered Android hardware back support
  useBackButton(
    () => {
      if (printPreviewState.isOpen) {
        setPrintPreviewState((p) => ({ ...p, isOpen: false }));
        return;
      }
      if (isMobileDaySheetOpen) {
        setIsMobileDaySheetOpen(false);
        return;
      }
      onClose();
    },
    isOpen
  );

  const employeeNameMap = useMemo(() => {
    const map = new Map<string, string>();
    employees
      .filter((e) => !e.isDeleted)
      .forEach((e) => map.set(e.id, e.name));
    return map;
  }, [employees]);

  const activeEmployees = useMemo(
    () => employees.filter((e) => !e.isDeleted),
    [employees]
  );

  const activeOrders = useMemo(
    () => orders.filter((o) => !o.isDeleted),
    [orders]
  );

  const activeNotesWithReminders = useMemo(
    () =>
      notes
        .filter((n) => !n.isDeleted && Boolean(n.reminderDate))
        .map((n) => ({
          ...n,
          reminderYmd: extractLocalYmdFromAny(n.reminderDate),
        }))
        .filter((n) => Boolean(n.reminderYmd)),
    [notes]
  );

  const matchesSearchAndAssignee = useCallback(
    (order: Order) => {
      if (!showDelivered && order.status === OrderStatus.DELIVERED) return false;
      if (assigneeFilter !== "all") {
        if (assigneeFilter === "unassigned") {
          if (order.assigneeId) return false;
        } else if (order.assigneeId !== assigneeFilter) {
          return false;
        }
      }
      const q = searchTerm.trim().toLowerCase();
      if (!q) return true;
      const empName = order.assigneeId
        ? employeeNameMap.get(order.assigneeId) || ""
        : "";
      return (
        order.customerName.toLowerCase().includes(q) ||
        (order.phone || "").toLowerCase().includes(q) ||
        order.orderType.toLowerCase().includes(q) ||
        order.id.toLowerCase().includes(q) ||
        empName.toLowerCase().includes(q)
      );
    },
    [showDelivered, assigneeFilter, searchTerm, employeeNameMap]
  );

  const matchesNoteSearch = useCallback(
    (note: Note) => {
      const q = searchTerm.trim().toLowerCase();
      if (!q) return true;
      return (
        (note.title || "").toLowerCase().includes(q) ||
        (note.content || "").toLowerCase().includes(q)
      );
    },
    [searchTerm]
  );

  const matchesAbsenceSearch = useCallback(
    (emp: Employee) => {
      if (
        assigneeFilter !== "all" &&
        assigneeFilter !== "unassigned" &&
        emp.id !== assigneeFilter
      ) {
        return false;
      }
      const q = searchTerm.trim().toLowerCase();
      if (!q) return true;
      return emp.name.toLowerCase().includes(q);
    },
    [assigneeFilter, searchTerm]
  );

  // Pre-indexed map by YMD for instant rendering across month/week/agenda
  const calendarDayIndex = useMemo(() => {
    const map = new Map<
      string,
      {
        deliveries: Order[];
        received: Order[];
        notes: Array<Note & { reminderYmd: string }>;
        absences: Employee[];
        overdueCount: number;
        urgentCount: number;
        readyCount: number;
      }
    >();

    const ensureDay = (ymd: string) => {
      let bucket = map.get(ymd);
      if (!bucket) {
        bucket = {
          deliveries: [],
          received: [],
          notes: [],
          absences: [],
          overdueCount: 0,
          urgentCount: 0,
          readyCount: 0,
        };
        map.set(ymd, bucket);
      }
      return bucket;
    };

    const includeDeliveries =
      filterType === "all" ||
      filterType === "deliveries" ||
      filterType === "urgent_late";
    const includeReceived = filterType === "all" || filterType === "received";
    const includeNotes = filterType === "all" || filterType === "notes";
    const includeAbsences = filterType === "all" || filterType === "absences";

    activeOrders.forEach((order) => {
      if (!matchesSearchAndAssignee(order)) return;

      const isOverdue =
        Boolean(order.deliveryDate) &&
        order.deliveryDate < todayYmd &&
        order.status !== OrderStatus.DELIVERED &&
        order.status !== OrderStatus.COMPLETED;
      const isUrgentActive =
        Boolean(order.isUrgent) && order.status !== OrderStatus.DELIVERED;

      if (includeDeliveries && order.deliveryDate) {
        if (filterType !== "urgent_late" || isOverdue || isUrgentActive) {
          const d = ensureDay(order.deliveryDate);
          d.deliveries.push(order);
          if (isOverdue) d.overdueCount += 1;
          if (isUrgentActive) d.urgentCount += 1;
          if (order.status === OrderStatus.COMPLETED) d.readyCount += 1;
        }
      }

      if (includeReceived && order.receivedDate) {
        const r = ensureDay(order.receivedDate);
        r.received.push(order);
      }
    });

    // Sort deliveries per day cleanly: pending/in_progress overdue/urgent first, then appointmentTime
    map.forEach((bucket) => {
      bucket.deliveries.sort((a, b) => {
        const aDone = a.status === OrderStatus.DELIVERED ? 1 : 0;
        const bDone = b.status === OrderStatus.DELIVERED ? 1 : 0;
        if (aDone !== bDone) return aDone - bDone;
        const tA = parseSlotSortMinutes(a.appointmentTime);
        const tB = parseSlotSortMinutes(b.appointmentTime);
        if (tA !== tB) return tA - tB;
        return (b.isUrgent ? 1 : 0) - (a.isUrgent ? 1 : 0);
      });
    });

    if (includeNotes) {
      activeNotesWithReminders.forEach((note) => {
        if (!matchesNoteSearch(note)) return;
        ensureDay(note.reminderYmd).notes.push(note);
      });
    }

    if (includeAbsences) {
      activeEmployees.forEach((emp) => {
        if (!matchesAbsenceSearch(emp)) return;
        (emp.absenceDates || []).forEach((dateStr) => {
          const ymd = extractLocalYmdFromAny(dateStr);
          if (ymd) ensureDay(ymd).absences.push(emp);
        });
      });
    }

    return map;
  }, [
    activeOrders,
    activeNotesWithReminders,
    activeEmployees,
    filterType,
    todayYmd,
    matchesSearchAndAssignee,
    matchesNoteSearch,
    matchesAbsenceSearch,
  ]);

  const monthKeyPrefix = `${currentDate.getFullYear()}-${String(
    currentDate.getMonth() + 1
  ).padStart(2, "0")}`;

  // Global & Monthly KPI summary stats
  const summaryStats = useMemo(() => {
    const todayDeliveries = activeOrders.filter(
      (o) => o.deliveryDate === todayYmd && o.status !== OrderStatus.DELIVERED
    ).length;

    const overdueOrders = activeOrders.filter(
      (o) =>
        o.deliveryDate &&
        o.deliveryDate < todayYmd &&
        o.status !== OrderStatus.DELIVERED &&
        o.status !== OrderStatus.COMPLETED
    );

    const urgentPending = activeOrders.filter(
      (o) => o.isUrgent && o.status !== OrderStatus.DELIVERED
    );

    const readyOrders = activeOrders.filter(
      (o) => o.status === OrderStatus.COMPLETED
    );

    const monthDeliveries = activeOrders.filter((o) =>
      (o.deliveryDate || "").startsWith(monthKeyPrefix)
    );

    const monthReminders = activeNotesWithReminders.filter((n) =>
      n.reminderYmd.startsWith(monthKeyPrefix)
    ).length;

    const monthAbsences = activeEmployees.reduce(
      (sum, emp) =>
        sum +
        (emp.absenceDates || []).filter((d) =>
          extractLocalYmdFromAny(d).startsWith(monthKeyPrefix)
        ).length,
      0
    );

    return {
      todayDeliveries,
      overdueCount: overdueOrders.length,
      urgentCount: urgentPending.length,
      overdueOrders,
      readyCount: readyOrders.length,
      monthDeliveriesCount: monthDeliveries.length,
      monthActiveDeliveriesCount: monthDeliveries.filter(
        (o) => o.status !== OrderStatus.DELIVERED
      ).length,
      monthNotesAndAbsences: monthReminders + monthAbsences,
    };
  }, [
    activeOrders,
    activeNotesWithReminders,
    activeEmployees,
    todayYmd,
    monthKeyPrefix,
  ]);

  // Period Navigation
  const navigatePeriod = useCallback(
    (delta: 1 | -1) => {
      playClick();
      hapticSelectionChanged();
      if (viewMode === "week") {
        const nextYmd = addDaysToYmd(selectedYmd, delta * 7);
        setSelectedYmd(nextYmd);
        const parts = parseYmdParts(nextYmd);
        if (parts) {
          setCurrentDate(new Date(parts.year, parts.month, 1));
        }
      } else {
        setCurrentDate(
          (prev) => new Date(prev.getFullYear(), prev.getMonth() + delta, 1)
        );
      }
    },
    [viewMode, selectedYmd]
  );

  const jumpToToday = useCallback(() => {
    playClick();
    hapticSelectionChanged();
    const now = new Date();
    const today = formatLocalYMD(now);
    setCurrentDate(new Date(now.getFullYear(), now.getMonth(), 1));
    setSelectedYmd(today);
  }, []);

  // Keyboard shortcuts inside CalendarModal
  useEffect(() => {
    if (!isOpen) return;
    const handleGlobalKeys = (e: KeyboardEvent) => {
      if (printPreviewState.isOpen) return;
      const target = e.target as HTMLElement | null;
      const isTyping =
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        target instanceof HTMLSelectElement;

      if (e.key === "Escape") {
        if (isTyping) {
          target.blur();
          return;
        }
        if (isMobileDaySheetOpen) {
          setIsMobileDaySheetOpen(false);
          return;
        }
        onClose();
        return;
      }

      if (isTyping) return;

      if (e.key === "ArrowRight") {
        navigatePeriod(-1); // In RTL right-arrow steps backward cleanly with the ChevronRight button
      } else if (e.key === "ArrowLeft") {
        navigatePeriod(1);
      } else if (e.key === "Home") {
        e.preventDefault();
        jumpToToday();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "f") {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    window.addEventListener("keydown", handleGlobalKeys);
    return () => window.removeEventListener("keydown", handleGlobalKeys);
  }, [
    isOpen,
    onClose,
    printPreviewState.isOpen,
    isMobileDaySheetOpen,
    navigatePeriod,
    jumpToToday,
  ]);

  const swipeHandlers = useHorizontalSwipe({
    onNext: () => navigatePeriod(1),
    onPrev: () => navigatePeriod(-1),
    enabled: isOpen && !printPreviewState.isOpen && !isMobileDaySheetOpen,
    isRtl: true,
    minDistance: 65,
  });

  // Week days surrounding selectedYmd (Sunday -> Saturday)
  const weekDaysYmd = useMemo(() => {
    const anchor = ymdToLocalDate(selectedYmd);
    const dayOfWeek = anchor.getDay(); // 0 = Sun
    const sunday = new Date(anchor);
    sunday.setDate(anchor.getDate() - dayOfWeek);
    return Array.from({ length: 7 }, (_, i) => {
      const d = new Date(sunday);
      d.setDate(sunday.getDate() + i);
      return formatLocalYMD(d);
    });
  }, [selectedYmd]);

  // Month grid math
  const year = currentDate.getFullYear();
  const month = currentDate.getMonth();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const firstDayOfMonth = new Date(year, month, 1).getDay();

  // Agenda timeline groups
  const agendaGroups = useMemo(() => {
    const overdueList: Order[] = [];
    const todayDeliveries: Order[] = [];
    const upcomingDeliveries: Order[] = [];

    const allDaysSorted = Array.from(calendarDayIndex.keys()).sort();
    allDaysSorted.forEach((ymd) => {
      const bucket = calendarDayIndex.get(ymd);
      if (!bucket) return;
      bucket.deliveries.forEach((ord) => {
        if (
          ymd < todayYmd &&
          ord.status !== OrderStatus.DELIVERED &&
          ord.status !== OrderStatus.COMPLETED
        ) {
          overdueList.push(ord);
        } else if (ymd === todayYmd) {
          todayDeliveries.push(ord);
        } else if (ymd > todayYmd && ymd.startsWith(monthKeyPrefix)) {
          upcomingDeliveries.push(ord);
        }
      });
    });

    const monthEventsByDay = allDaysSorted
      .filter((ymd) => ymd.startsWith(monthKeyPrefix))
      .map((ymd) => ({
        ymd,
        bucket: calendarDayIndex.get(ymd)!,
      }))
      .filter(
        ({ bucket }) =>
          bucket.deliveries.length > 0 ||
          bucket.received.length > 0 ||
          bucket.notes.length > 0 ||
          bucket.absences.length > 0
      );

    return {
      overdueList,
      todayDeliveries,
      upcomingDeliveries,
      monthEventsByDay,
    };
  }, [calendarDayIndex, todayYmd, monthKeyPrefix]);

  const selectedDayBucket = calendarDayIndex.get(selectedYmd) || {
    deliveries: [],
    received: [],
    notes: [],
    absences: [],
    overdueCount: 0,
    urgentCount: 0,
    readyCount: 0,
  };

  const selectedDateHuman = useMemo(() => {
    const d = ymdToLocalDate(selectedYmd);
    if (isNaN(d.getTime())) return selectedYmd;
    return d.toLocaleDateString("ar-EG", {
      weekday: "long",
      day: "numeric",
      month: "long",
      year: "numeric",
    });
  }, [selectedYmd]);

  const periodHeadingLabel = useMemo(() => {
    if (viewMode === "week") {
      const start = ymdToLocalDate(weekDaysYmd[0]);
      const end = ymdToLocalDate(weekDaysYmd[6]);
      return `${start.toLocaleDateString("ar-EG", {
        day: "numeric",
        month: "short",
      })} — ${end.toLocaleDateString("ar-EG", {
        day: "numeric",
        month: "short",
        year: "numeric",
      })}`;
    }
    return currentDate.toLocaleDateString("ar-EG", {
      month: "long",
      year: "numeric",
    });
  }, [viewMode, weekDaysYmd, currentDate]);

  // Actions
  const handleSelectDay = (ymd: string, openMobileSheet = true) => {
    playClick();
    hapticSelectionChanged();
    setSelectedYmd(ymd);
    setRescheduleTargetId(null);
    if (openMobileSheet && window.innerWidth < 1024) {
      setIsMobileDaySheetOpen(true);
    }
  };

  const handleOpenWhatsAppOrder = (order: Order) => {
    const cleanPhone = formatPhoneForWhatsapp(order.phone);
    if (!cleanPhone) {
      showDialog({
        title: "لا يوجد رقم هاتف",
        message: "لم يتم تسجيل رقم هاتف لهذا العميل.",
        variant: "info",
      });
      return;
    }
    const shopName = settings.appName || "أندرو";
    const rem = getOrderRemaining(order);
    const timePart = order.appointmentTime
      ? ` الساعة ${formatTimeSlotLabel(order.appointmentTime)}`
      : "";
    let msg = "";
    if (order.status === OrderStatus.COMPLETED) {
      msg = `مرحباً ${order.customerName}،\nطلبك (${order.orderType}) جاهز للاستلام في ${shopName}${
        !privacyMode && rem > 0 ? `\nالمبلغ المتبقي: ${rem} ج.م` : ""
      }.\nنتشرف بزيارتكم.`;
    } else {
      msg = `مرحباً ${order.customerName}،\nتذكير من ${shopName} بموعد تسليم طلبك (${order.orderType}) يوم ${order.deliveryDate}${timePart}.`;
    }
    void openWhatsAppChat({ phone: cleanPhone, text: msg });
  };

  const handleCallOrder = (order: Order) => {
    if (!order.phone?.trim()) return;
    const clean = order.phone.replace(/[^\d+]/g, "");
    if (!clean) return;
    void openExternalUrl(`tel:${clean}`);
  };

  const startReschedule = (order: Order) => {
    playClick();
    setRescheduleTargetId(order.id);
    setRescheduleDateInput(order.deliveryDate || selectedYmd);
    setRescheduleTimeInput(order.appointmentTime || "");
  };

  const commitReschedule = (orderId: string) => {
    if (!rescheduleDateInput || !onQuickRescheduleOrder) return;
    playSuccess();
    hapticImpactLight();
    onQuickRescheduleOrder(orderId, rescheduleDateInput, rescheduleTimeInput);
    setRescheduleTargetId(null);
    setSelectedYmd(rescheduleDateInput);
    const parts = parseYmdParts(rescheduleDateInput);
    if (parts) {
      setCurrentDate(new Date(parts.year, parts.month, 1));
    }
  };

  // Print Unified Schedule Report (A4 with overflow: visible !important)
  const handlePrintSchedule = (scope: "day" | "month") => {
    playClick();
    const shopName = escapeHtml(settings.appName || "أندرو");
    const targetDays =
      scope === "day"
        ? [selectedYmd]
        : Array.from({ length: daysInMonth }, (_, idx) =>
            formatLocalYMD(new Date(year, month, idx + 1))
          );

    const rowsHtml = targetDays
      .map((ymd) => {
        const b = calendarDayIndex.get(ymd);
        if (
          !b ||
          (b.deliveries.length === 0 &&
            b.received.length === 0 &&
            b.notes.length === 0 &&
            b.absences.length === 0)
        ) {
          return "";
        }
        const dayFormatted = escapeHtml(
          ymdToLocalDate(ymd).toLocaleDateString("ar-EG", {
            weekday: "short",
            day: "numeric",
            month: "short",
          })
        );
        const delivItems = b.deliveries
          .map((o) => {
            const rem = getOrderRemaining(o);
            const emp = o.assigneeId ? employeeNameMap.get(o.assigneeId) : "";
            return `<tr>
              <td class="mono">${escapeHtml(ymd)}<br><span style="color:#64748b;font-size:10px">${dayFormatted}</span></td>
              <td><strong>${escapeHtml(o.customerName)}</strong>${
              o.isUrgent ? ' <span style="color:#dc2626">[عاجل]</span>' : ""
            }<br><span style="color:#64748b;font-size:10px">${escapeHtml(
              o.phone || "-"
            )}</span></td>
              <td>${escapeHtml(o.orderType)}${
              emp ? ` · ${escapeHtml(emp)}` : ""
            }</td>
              <td class="mono">${
                o.appointmentTime
                  ? escapeHtml(formatTimeSlotLabel(o.appointmentTime))
                  : "—"
              }</td>
              <td>${escapeHtml(o.status)}</td>
              <td class="mono">${
                privacyMode ? "••••" : `${rem.toLocaleString("en-US")} ج.م`
              }</td>
            </tr>`;
          })
          .join("");

        const extras: string[] = [];
        if (b.received.length > 0) {
          extras.push(
            `استلامات جديدة: ${b.received
              .map((r) => escapeHtml(r.customerName))
              .join("، ")}`
          );
        }
        if (b.notes.length > 0) {
          extras.push(
            `ملاحظات: ${b.notes
              .map((n) => escapeHtml(n.title || "ملاحظة"))
              .join("، ")}`
          );
        }
        if (b.absences.length > 0) {
          extras.push(
            `غياب موظفين: ${b.absences
              .map((e) => escapeHtml(e.name))
              .join("، ")}`
          );
        }

        const extraRow =
          extras.length > 0
            ? `<tr style="background:#f8fafc"><td colspan="6" style="font-size:11px;color:#475569">${dayFormatted}: ${extras.join(
                " · "
              )}</td></tr>`
            : "";

        return delivItems + extraRow;
      })
      .filter(Boolean)
      .join("");

    const title =
      scope === "day"
        ? `جدول عمل يوم ${selectedYmd}`
        : `جدول عمل ${periodHeadingLabel}`;

    const html = `<!DOCTYPE html>
<html dir="rtl" lang="ar">
<head>
<meta charset="UTF-8" />
<style>
  @page { size: A4; margin: 12mm; }
  html, body {
    font-family: 'Cairo', 'Tajawal', sans-serif;
    direction: rtl;
    color: #0f172a;
    background: #ffffff;
    margin: 0;
    padding: 0;
    overflow: visible !important;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }
  *, div, p, span, td, th, h1, h2 {
    overflow: visible !important;
    text-overflow: clip !important;
    box-sizing: border-box;
  }
  @media print {
    html, body, * {
      overflow: visible !important;
      text-overflow: clip !important;
    }
  }
  .header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    border-bottom: 2px solid #0f172a;
    padding-bottom: 10px;
    margin-bottom: 14px;
  }
  .title { font-size: 18px; font-weight: 800; color: #0f172a; }
  .sub { font-size: 11px; color: #475569; margin-top: 2px; }
  .summary-grid {
    display: grid;
    grid-template-columns: repeat(4, 1fr);
    gap: 8px;
    margin-bottom: 14px;
  }
  .sum-box {
    border: 1px solid #cbd5e1;
    border-radius: 6px;
    padding: 8px;
    text-align: center;
  }
  .sum-val { font-size: 15px; font-weight: 800; font-family: monospace; }
  .sum-lbl { font-size: 10px; color: #64748b; }
  table {
    width: 100%;
    border-collapse: collapse;
    font-size: 11.5px;
  }
  th {
    background: #0f172a;
    color: #ffffff;
    padding: 7px 8px;
    text-align: right;
    font-weight: 700;
  }
  td {
    padding: 7px 8px;
    border-bottom: 1px solid #e2e8f0;
    vertical-align: top;
  }
  .mono { font-family: monospace; font-variant-numeric: tabular-nums; }
  .empty {
    text-align: center;
    padding: 28px;
    color: #64748b;
    border: 1px dashed #cbd5e1;
    border-radius: 8px;
  }
</style>
</head>
<body>
  <div class="header">
    <div>
      <div class="title">${shopName} — ${escapeHtml(title)}</div>
      <div class="sub">جدول المواعيد والتسليمات والتشغيل · تاريخ الطباعة: ${escapeHtml(
        new Date().toLocaleDateString("ar-EG")
      )}</div>
    </div>
    <div style="font-size:11px;color:#475569;font-family:monospace">${escapeHtml(
      todayYmd
    )}</div>
  </div>
  <div class="summary-grid">
    <div class="sum-box"><div class="sum-val">${summaryStats.todayDeliveries}</div><div class="sum-lbl">تسليمات اليوم</div></div>
    <div class="sum-box"><div class="sum-val">${summaryStats.overdueCount}</div><div class="sum-lbl">طلبات متأخرة</div></div>
    <div class="sum-box"><div class="sum-val">${summaryStats.readyCount}</div><div class="sum-lbl">جاهز للتسليم</div></div>
    <div class="sum-box"><div class="sum-val">${summaryStats.monthDeliveriesCount}</div><div class="sum-lbl">تسليمات الشهر</div></div>
  </div>
  ${
    rowsHtml
      ? `<table>
          <thead>
            <tr>
              <th>التاريخ</th>
              <th>العميل / الهاتف</th>
              <th>النوع / المكلف</th>
              <th>الموعد</th>
              <th>الحالة</th>
              <th>المتبقي</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>`
      : `<div class="empty">لا توجد مواعيد أو تسليمات مطابقة للعرض في هذا النطاق.</div>`
  }
</body>
</html>`;

    setPrintPreviewState({ isOpen: true, html, title });
  };

  // Cross-platform .ics export (Android / Electron Desktop / Web & PWA)
  const handleExportIcs = async () => {
    if (isExportingIcs) return;
    playClick();
    setIsExportingIcs(true);

    try {
      const targetOrders = activeOrders.filter(
        (o) =>
          o.deliveryDate &&
          o.status !== OrderStatus.DELIVERED &&
          matchesSearchAndAssignee(o)
      );
      const targetNotes = activeNotesWithReminders.filter(matchesNoteSearch);

      if (targetOrders.length === 0 && targetNotes.length === 0) {
        showDialog({
          title: "لا توجد مواعيد للتصدير",
          message: "لا توجد طلبات قيد التنفيذ أو تذكيرات نشطة لتصديرها إلى ملف تقويم.",
          variant: "info",
        });
        return;
      }

      const formatIcsStamp = (d: Date) =>
        d.toISOString().replace(/[-:]/g, "").split(".")[0] + "Z";
      const escapeIcsText = (txt: string) =>
        String(txt || "")
          .replace(/\\/g, "\\\\")
          .replace(/\n/g, "\\n")
          .replace(/,/g, "\\,")
          .replace(/;/g, "\\;");

      const events: string[] = [];
      const nowStamp = formatIcsStamp(new Date());

      targetOrders.forEach((o) => {
        const parts = parseYmdParts(o.deliveryDate);
        if (!parts) return;
        const yStr = String(parts.year);
        const mStr = String(parts.month + 1).padStart(2, "0");
        const dStr = String(parts.day).padStart(2, "0");

        let dtStartLine = `DTSTART;VALUE=DATE:${yStr}${mStr}${dStr}`;
        let dtEndLine = `DTEND;VALUE=DATE:${addDaysToYmd(o.deliveryDate, 1).replace(/-/g, "")}`;

        if (o.appointmentTime) {
          const tm = /^(\d{1,2}):(\d{2})$/.exec(o.appointmentTime.trim());
          if (tm) {
            const hh = String(Number(tm[1])).padStart(2, "0");
            const mm = tm[2];
            const endHour = String((Number(tm[1]) + 1) % 24).padStart(2, "0");
            dtStartLine = `DTSTART:${yStr}${mStr}${dStr}T${hh}${mm}00`;
            dtEndLine = `DTEND:${yStr}${mStr}${dStr}T${endHour}${mm}00`;
          }
        }

        const emp = o.assigneeId ? employeeNameMap.get(o.assigneeId) : "";
        const summary = `${o.isUrgent ? "⚡ عاجل: " : ""}تسليم ${o.customerName} (${o.orderType})`;
        const desc = [
          `الحالة: ${o.status}`,
          o.phone ? `الهاتف: ${o.phone}` : "",
          emp ? `المسؤول: ${emp}` : "",
          !privacyMode ? `المتبقي: ${getOrderRemaining(o)} ج.م` : "",
        ]
          .filter(Boolean)
          .join(" | ");

        events.push(
          [
            "BEGIN:VEVENT",
            `UID:order-${o.id}@andrew.tailor`,
            `DTSTAMP:${nowStamp}`,
            dtStartLine,
            dtEndLine,
            `SUMMARY:${escapeIcsText(summary)}`,
            `DESCRIPTION:${escapeIcsText(desc)}`,
            "END:VEVENT",
          ].join("\r\n")
        );
      });

      targetNotes.forEach((n) => {
        const cleanYmd = n.reminderYmd.replace(/-/g, "");
        const nextYmd = addDaysToYmd(n.reminderYmd, 1).replace(/-/g, "");
        events.push(
          [
            "BEGIN:VEVENT",
            `UID:note-${n.id}@andrew.tailor`,
            `DTSTAMP:${nowStamp}`,
            `DTSTART;VALUE=DATE:${cleanYmd}`,
            `DTEND;VALUE=DATE:${nextYmd}`,
            `SUMMARY:${escapeIcsText(`تذكير: ${n.title || "ملاحظة"}`)}`,
            `DESCRIPTION:${escapeIcsText(n.content || "")}`,
            "END:VEVENT",
          ].join("\r\n")
        );
      });

      const icsContent = [
        "BEGIN:VCALENDAR",
        "VERSION:2.0",
        "PRODID:-//Andrew System//Work Calendar//AR",
        "CALSCALE:GREGORIAN",
        ...events,
        "END:VCALENDAR",
      ].join("\r\n");

      const fileName = `work-calendar-${todayYmd}.ics`;

      if (isElectron()) {
        const ipc = getIpcRenderer();
        if (ipc) {
          const savedPath = await ipc.invoke("save-file-disk", {
            data: icsContent,
            name: fileName,
            extensions: ["ics"],
            description: "ملف تقويم iCalendar (.ics)",
          });
          if (savedPath) {
            playSuccess();
            showDialog({
              title: "تم تصدير التقويم بنجاح",
              message: `تم حفظ ملف المواعيد (.ics) ويمكنك فتحه عبر تقويم ويندوز أو Outlook أو استيراده في Google Calendar:\n${savedPath}`,
              variant: "success",
            });
          }
          return;
        }
      }

      if (Capacitor.isNativePlatform()) {
        await Filesystem.writeFile({
          path: fileName,
          data: icsContent,
          directory: Directory.Cache,
          encoding: Encoding.UTF8,
        });
        const { uri } = await Filesystem.getUri({
          path: fileName,
          directory: Directory.Cache,
        });
        playSuccess();
        await Share.share({
          title: "تقويم العمل — أندرو",
          text: `تصدير مواعيد العمل (${targetOrders.length} طلب، ${targetNotes.length} تذكير)`,
          url: uri,
          dialogTitle: "مشاركة أو فتح في تطبيق التقويم",
        });
        return;
      }

      // Web / PWA download
      const blob = new Blob([icsContent], { type: "text/calendar;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      playSuccess();
      showDialog({
        title: "تم تصدير ملف التقويم",
        message: "تم تحميل ملف المواعيد (.ics) بنجاح — يمكنك استيراده مباشرة في تقويم Google أو Apple أو Outlook.",
        variant: "success",
      });
    } catch (e: any) {
      if (e?.name === "AbortError" || e?.message?.includes("cancel")) return;
      showDialog({
        title: "تعذر التصدير",
        message: "حدث خطأ أثناء إنشاء ملف التقويم. يرجى المحاولة مرة أخرى.",
        variant: "danger",
      });
    } finally {
      setIsExportingIcs(false);
    }
  };

  if (!isOpen) return null;

  // Render Month Cells
  const renderMonthCells = () => {
    const cells: React.ReactNode[] = [];

    for (let i = 0; i < firstDayOfMonth; i++) {
      cells.push(
        <div
          key={`empty-${i}`}
          className="min-h-[84px] md:min-h-[112px] bg-slate-50/70 dark:bg-slate-950/60"
        />
      );
    }

    for (let day = 1; day <= daysInMonth; day++) {
      const ymd = formatLocalYMD(new Date(year, month, day));
      const bucket = calendarDayIndex.get(ymd);
      const isToday = ymd === todayYmd;
      const isSelected = ymd === selectedYmd;

      const deliveries = bucket?.deliveries || [];
      const received = bucket?.received || [];
      const dayNotes = bucket?.notes || [];
      const absences = bucket?.absences || [];
      const hasOverdue = (bucket?.overdueCount || 0) > 0;
      const hasUrgent = (bucket?.urgentCount || 0) > 0;
      const totalItems =
        deliveries.length + received.length + dayNotes.length + absences.length;

      // Capacity gauge (warn if >= 4 active deliveries or staff absent with deliveries)
      const activeDelivCount = deliveries.filter(
        (d) => d.status !== OrderStatus.DELIVERED
      ).length;
      const capacityPct = Math.min(100, activeDelivCount * 20);
      const capacityColor =
        hasOverdue || activeDelivCount >= 5
          ? "bg-rose-500"
          : activeDelivCount >= 3 || (absences.length > 0 && activeDelivCount > 0)
            ? "bg-amber-500"
            : "bg-emerald-500";

      // Compact items to display inside cell (max 3 rows on desktop, 2 on mobile)
      const cellPreviewItems: Array<{
        key: string;
        label: string;
        time?: string;
        tone: string;
      }> = [];

      deliveries.slice(0, 3).forEach((ord) => {
        const isLate =
          ord.deliveryDate < todayYmd &&
          ord.status !== OrderStatus.DELIVERED &&
          ord.status !== OrderStatus.COMPLETED;
        const isDone = ord.status === OrderStatus.DELIVERED;
        const isReady = ord.status === OrderStatus.COMPLETED;
        const tone = isDone
          ? "bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400 line-through"
          : isLate
            ? "bg-rose-100 text-rose-800 dark:bg-rose-950/70 dark:text-rose-200"
            : isReady
              ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-200"
              : ord.isUrgent
                ? "bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-200"
                : "bg-rose-50 text-rose-700 dark:bg-rose-900/30 dark:text-rose-300";

        cellPreviewItems.push({
          key: `del-${ord.id}`,
          label: ord.customerName,
          time: ord.appointmentTime ? formatTimeSlotLabel(ord.appointmentTime) : undefined,
          tone,
        });
      });

      if (cellPreviewItems.length < 3 && received.length > 0) {
        cellPreviewItems.push({
          key: `rec-summary-${ymd}`,
          label:
            received.length === 1
              ? `استلام: ${received[0].customerName}`
              : `+${formatDigits(received.length, numStyle)} استلام طلبات`,
          tone: "bg-sky-50 text-sky-700 dark:bg-sky-950/60 dark:text-sky-300",
        });
      }

      if (cellPreviewItems.length < 3 && dayNotes.length > 0) {
        cellPreviewItems.push({
          key: `note-summary-${ymd}`,
          label: `ملاحظة: ${dayNotes[0].title || "تذكير"}`,
          tone: "bg-violet-50 text-violet-700 dark:bg-violet-950/60 dark:text-violet-300",
        });
      }

      if (cellPreviewItems.length < 3 && absences.length > 0) {
        cellPreviewItems.push({
          key: `abs-summary-${ymd}`,
          label: `غياب: ${absences.map((a) => a.name).join("، ")}`,
          tone: "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300",
        });
      }

      const hiddenMoreCount = Math.max(0, totalItems - cellPreviewItems.length);

      cells.push(
        <button
          key={ymd}
          type="button"
          onClick={() => handleSelectDay(ymd, true)}
          className={`min-h-[84px] md:min-h-[112px] p-1.5 flex flex-col justify-between text-right transition-colors relative focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 ${
            isSelected
              ? "bg-amber-50/90 dark:bg-amber-950/30 ring-2 ring-inset ring-amber-500 z-10"
              : isToday
                ? "bg-amber-50/40 dark:bg-amber-900/10 hover:bg-amber-50/80 dark:hover:bg-slate-800/80"
                : "bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800/80"
          }`}
        >
          <div className="w-full">
            <div className="flex items-center justify-between gap-1 mb-1">
              <span
                className={`text-xs font-bold tabular-nums w-6 h-6 leading-6 text-center rounded-md shrink-0 ${
                  isToday
                    ? "bg-amber-500 text-white"
                    : isSelected
                      ? "bg-slate-900 text-white dark:bg-white dark:text-slate-900"
                      : "text-slate-700 dark:text-slate-300"
                }`}
              >
                {formatDigits(day, numStyle)}
              </span>
              <div className="flex items-center gap-1 min-w-0">
                {hasOverdue && (
                  <AlertTriangle
                    size={12}
                    className="text-rose-600 dark:text-rose-400 shrink-0"
                    aria-label="متأخر"
                  />
                )}
                {hasUrgent && (
                  <Flame
                    size={12}
                    className="text-amber-600 dark:text-amber-400 shrink-0"
                    aria-label="عاجل"
                  />
                )}
                {totalItems > 0 && (
                  <span className="text-[10px] font-bold text-slate-400 dark:text-slate-500 tabular-nums">
                    {formatDigits(totalItems, numStyle)}
                  </span>
                )}
              </div>
            </div>

            <div className="space-y-0.5 w-full">
              {cellPreviewItems.map((item) => (
                <div
                  key={item.key}
                  className={`text-[9px] md:text-[10px] px-1 py-0.5 rounded font-bold flex items-center justify-between gap-1 min-w-0 ${item.tone}`}
                >
                  <span className="truncate">{item.label}</span>
                  {item.time && (
                    <span className="hidden md:inline font-mono text-[9px] opacity-80 shrink-0 tabular-nums">
                      {item.time}
                    </span>
                  )}
                </div>
              ))}
              {hiddenMoreCount > 0 && (
                <div className="text-[9px] font-bold text-slate-500 dark:text-slate-400 px-1 tabular-nums">
                  +{formatDigits(hiddenMoreCount, numStyle)} أخرى
                </div>
              )}
            </div>
          </div>

          {activeDelivCount > 0 && (
            <div className="w-full h-1 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden mt-1">
              <div
                className={`h-full ${capacityColor}`}
                style={{ width: `${capacityPct}%` }}
              />
            </div>
          )}
        </button>
      );
    }

    return cells;
  };

  // Selected Day Workbench JSX (reused on Desktop right split AND Mobile/Tablet slide-up sheet)
  const renderSelectedDayWorkbench = (isSheet = false) => {
    const { deliveries, received, notes: dayNotes, absences } = selectedDayBucket;
    const isSelectedPast = selectedYmd < todayYmd;

    return (
      <div className="flex flex-col h-full bg-white dark:bg-slate-900">
        {/* Workbench Header */}
        <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex items-start justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
              <span>{selectedYmd === todayYmd ? "جدول اليوم" : "تفاصيل اليوم"}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">{selectedYmd}</span>
            </div>
            <h3 className="font-bold text-base text-slate-900 dark:text-white mt-0.5 truncate">
              {selectedDateHuman}
            </h3>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400 mt-1 tabular-nums">
              <span>{formatDigits(deliveries.length, numStyle)} تسليم</span>
              <span aria-hidden="true">·</span>
              <span>{formatDigits(received.length, numStyle)} استلام</span>
              <span aria-hidden="true">·</span>
              <span>{formatDigits(dayNotes.length, numStyle)} تذكير</span>
              {absences.length > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-rose-600 dark:text-rose-400 font-semibold">
                    {formatDigits(absences.length, numStyle)} غياب موظف
                  </span>
                </>
              )}
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => handlePrintSchedule("day")}
              title="طباعة جدول هذا اليوم"
              className="p-2.5 min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
            >
              <Printer size={16} />
            </button>
            {isSheet && (
              <button
                type="button"
                onClick={() => setIsMobileDaySheetOpen(false)}
                className="p-2.5 min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300"
                aria-label="إغلاق تفاصيل اليوم"
              >
                <X size={18} />
              </button>
            )}
          </div>
        </div>

        {/* Primary CTA to add an order scheduled for selectedYmd */}
        {onCreateOrderForDate && (
          <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-800 shrink-0 bg-slate-50/70 dark:bg-slate-950/40">
            <button
              type="button"
              onClick={() => {
                playClick();
                hapticImpactLight();
                onCreateOrderForDate(selectedYmd);
              }}
              className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-bold text-sm flex items-center justify-center gap-2 transition whitespace-nowrap"
            >
              <CalendarPlus size={17} />
              <span>إضافة طلب لموعد {selectedYmd}</span>
            </button>
          </div>
        )}

        {/* Day Items Scroll Area */}
        <div className="flex-1 overflow-y-auto p-4 space-y-5">
          {/* Employee Absence Capacity Alert */}
          {absences.length > 0 && (
            <div className="p-3 rounded-xl border border-amber-200 dark:border-amber-800/60 bg-amber-50/70 dark:bg-amber-950/20">
              <div className="flex items-center justify-between gap-2 mb-1">
                <span className="text-xs font-bold text-amber-800 dark:text-amber-300 flex items-center gap-1.5">
                  <Users size={14} />
                  غياب مسجل في هذا اليوم
                </span>
                {onOpenEmployees && (
                  <button
                    type="button"
                    onClick={onOpenEmployees}
                    className="text-[11px] font-bold text-amber-700 dark:text-amber-400 hover:underline whitespace-nowrap"
                  >
                    إدارة الموظفين
                  </button>
                )}
              </div>
              <p className="text-xs text-slate-700 dark:text-slate-300">
                {absences.map((a) => a.name).join(" · ")}
              </p>
            </div>
          )}

          {/* Deliveries Section */}
          <section>
            <div className="flex items-center justify-between mb-2.5">
              <h4 className="text-xs font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                <CalendarClock size={14} className="text-rose-500" />
                <span>مواعيد التسليم ({formatDigits(deliveries.length, numStyle)})</span>
              </h4>
            </div>

            {deliveries.length === 0 ? (
              <div className="p-4 rounded-xl border border-dashed border-slate-200 dark:border-slate-800 text-center text-xs text-slate-500 dark:text-slate-400">
                لا توجد تسليمات مجدولة في هذا اليوم.
              </div>
            ) : (
              <div className="space-y-2.5">
                {deliveries.map((order) => {
                  const rem = getOrderRemaining(order);
                  const empName = order.assigneeId
                    ? employeeNameMap.get(order.assigneeId)
                    : undefined;
                  const isLate =
                    isSelectedPast &&
                    order.status !== OrderStatus.DELIVERED &&
                    order.status !== OrderStatus.COMPLETED;
                  const isDelivered = order.status === OrderStatus.DELIVERED;
                  const isReady = order.status === OrderStatus.COMPLETED;
                  const isRescheduling = rescheduleTargetId === order.id;

                  return (
                    <div
                      key={order.id}
                      className={`p-3 rounded-xl border transition ${
                        isLate
                          ? "border-rose-300 dark:border-rose-800 bg-rose-50/50 dark:bg-rose-950/20"
                          : isReady
                            ? "border-emerald-200 dark:border-emerald-800 bg-emerald-50/40 dark:bg-emerald-950/15"
                            : "border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900"
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            {onOpenOrder ? (
                              <button
                                type="button"
                                onClick={() => {
                                  playClick();
                                  onOpenOrder(order);
                                }}
                                className="font-bold text-sm text-slate-900 dark:text-white hover:text-amber-600 dark:hover:text-amber-400 truncate text-right flex items-center gap-1"
                              >
                                <span className="truncate">{order.customerName}</span>
                                <ArrowUpRight size={13} className="shrink-0 opacity-70" />
                              </button>
                            ) : (
                              <span className="font-bold text-sm text-slate-900 dark:text-white truncate">
                                {order.customerName}
                              </span>
                            )}
                            {order.isUrgent && !isDelivered && (
                              <span title="طلب عاجل" className="shrink-0 inline-flex">
                                <Flame
                                  size={14}
                                  className="text-amber-500"
                                />
                              </span>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-500 dark:text-slate-400 mt-1 tabular-nums">
                            <span>{order.orderType}</span>
                            <span aria-hidden="true">·</span>
                            <span
                              className={
                                isLate
                                  ? "text-rose-600 dark:text-rose-400 font-bold"
                                  : isReady
                                    ? "text-emerald-600 dark:text-emerald-400 font-bold"
                                    : ""
                              }
                            >
                              {isLate ? `متأخر (${order.status})` : order.status}
                            </span>
                            {order.appointmentTime && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="font-mono font-bold text-slate-700 dark:text-slate-200">
                                  {formatTimeSlotLabel(order.appointmentTime)}
                                </span>
                              </>
                            )}
                            {empName && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span>{empName}</span>
                              </>
                            )}
                          </div>

                          {!privacyMode && rem > 0 && (
                            <div className="text-[11px] font-bold text-slate-700 dark:text-slate-300 mt-1 tabular-nums">
                              المتبقي: {formatDigits(rem.toLocaleString("en-US"), numStyle)} ج.م
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Inline Reschedule Editor */}
                      {isRescheduling ? (
                        <div className="mt-3 pt-3 border-t border-slate-200 dark:border-slate-700 space-y-2">
                          <div className="grid grid-cols-2 gap-2">
                            <div>
                              <label className="block text-[10px] font-bold text-slate-500 mb-1">
                                التاريخ الجديد
                              </label>
                              <input
                                type="date"
                                value={rescheduleDateInput}
                                onChange={(e) => setRescheduleDateInput(e.target.value)}
                                className="w-full px-2 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
                              />
                            </div>
                            <div>
                              <label className="block text-[10px] font-bold text-slate-500 mb-1">
                                وقت الموعد
                              </label>
                              <select
                                value={rescheduleTimeInput}
                                onChange={(e) => setRescheduleTimeInput(e.target.value)}
                                className="w-full px-2 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
                              >
                                <option value="">غير محدد</option>
                                {TIME_SLOT_OPTIONS.map((t) => (
                                  <option key={t.id} value={t.id}>
                                    {t.label}
                                  </option>
                                ))}
                              </select>
                            </div>
                          </div>
                          <div className="flex items-center justify-between gap-2">
                            <button
                              type="button"
                              onClick={() =>
                                setRescheduleDateInput(
                                  addDaysToYmd(order.deliveryDate || todayYmd, 2)
                                )
                              }
                              className="px-2.5 py-1.5 rounded-lg text-[11px] font-bold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700 whitespace-nowrap"
                            >
                              + يومين
                            </button>
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => setRescheduleTargetId(null)}
                                className="px-3 py-1.5 rounded-lg text-xs font-bold text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                              >
                                إلغاء
                              </button>
                              <button
                                type="button"
                                onClick={() => commitReschedule(order.id)}
                                className="px-3 py-1.5 rounded-lg text-xs font-bold bg-amber-600 hover:bg-amber-700 text-white flex items-center gap-1"
                              >
                                <Check size={13} /> حفظ
                              </button>
                            </div>
                          </div>
                        </div>
                      ) : (
                        <div className="mt-2.5 pt-2 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center gap-1.5">
                          {onQuickStatusChange && !isDelivered && (
                            <button
                              type="button"
                              onClick={() => {
                                playSuccess();
                                hapticImpactLight();
                                onQuickStatusChange(
                                  order.id,
                                  isReady ? OrderStatus.DELIVERED : OrderStatus.COMPLETED
                                );
                              }}
                              className={`min-h-[36px] px-2.5 py-1 rounded-lg text-[11px] font-bold flex items-center gap-1 transition whitespace-nowrap ${
                                isReady
                                  ? "bg-emerald-600 hover:bg-emerald-700 text-white"
                                  : "bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100"
                              }`}
                            >
                              <CheckCircle2 size={13} />
                              <span>{isReady ? "تسليم الآن" : "تجهيز (مكتمل)"}</span>
                            </button>
                          )}

                          {onQuickRescheduleOrder && !isDelivered && (
                            <button
                              type="button"
                              onClick={() => startReschedule(order)}
                              className="min-h-[36px] px-2.5 py-1 rounded-lg text-[11px] font-bold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700 flex items-center gap-1 transition whitespace-nowrap"
                            >
                              <Clock size={13} />
                              <span>تعديل الموعد</span>
                            </button>
                          )}

                          {order.phone && (
                            <>
                              <button
                                type="button"
                                onClick={() => handleOpenWhatsAppOrder(order)}
                                className="min-h-[36px] px-2.5 py-1 rounded-lg text-[11px] font-bold bg-teal-50 dark:bg-teal-950/40 text-teal-700 dark:text-teal-300 hover:bg-teal-100 flex items-center gap-1 transition whitespace-nowrap"
                                title="مراسلة واتساب"
                              >
                                <MessageCircle size={13} />
                                <span>واتساب</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => handleCallOrder(order)}
                                className="min-h-[36px] px-2 py-1 rounded-lg text-[11px] font-bold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 flex items-center justify-center transition"
                                title="اتصال هاتفي"
                              >
                                <Phone size={13} />
                              </button>
                            </>
                          )}

                          {onOpenOrder && (
                            <button
                              type="button"
                              onClick={() => onOpenOrder(order)}
                              className="min-h-[36px] px-2 py-1 rounded-lg text-[11px] font-bold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 flex items-center justify-center mr-auto transition"
                              title="تعديل الطلب"
                            >
                              <Edit3 size={13} />
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Received Intakes Section */}
          {received.length > 0 && (
            <section>
              <h4 className="text-xs font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1.5 mb-2">
                <Package size={14} className="text-sky-500" />
                <span>طلبات مستلمة هذا اليوم ({formatDigits(received.length, numStyle)})</span>
              </h4>
              <div className="space-y-1.5">
                {received.map((ord) => (
                  <button
                    key={`rec-${ord.id}`}
                    type="button"
                    onClick={() => onOpenOrder?.(ord)}
                    className="w-full text-right p-2.5 rounded-xl border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/60 flex items-center justify-between gap-2 transition"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-slate-800 dark:text-slate-100 truncate">
                        {ord.customerName}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        {ord.orderType} · تسليم {ord.deliveryDate || "غير محدد"}
                      </div>
                    </div>
                    <span className="text-[11px] font-semibold text-sky-600 dark:text-sky-400 shrink-0">
                      {ord.status}
                    </span>
                  </button>
                ))}
              </div>
            </section>
          )}

          {/* Note Reminders Section */}
          {dayNotes.length > 0 && (
            <section>
              <h4 className="text-xs font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1.5 mb-2">
                <StickyNote size={14} className="text-violet-500" />
                <span>تذكيرات الملاحظات ({formatDigits(dayNotes.length, numStyle)})</span>
              </h4>
              <div className="space-y-1.5">
                {dayNotes.map((note) => (
                  <button
                    key={`note-${note.id}`}
                    type="button"
                    onClick={() => {
                      playClick();
                      onOpenNote?.(note.id);
                    }}
                    className="w-full text-right p-2.5 rounded-xl border border-violet-200 dark:border-violet-800/50 bg-violet-50/40 dark:bg-violet-950/20 hover:bg-violet-50 dark:hover:bg-violet-950/40 transition"
                  >
                    <div className="text-xs font-bold text-slate-800 dark:text-white truncate">
                      {note.title || "ملاحظة بدون عنوان"}
                    </div>
                    {note.content && (
                      <p className="text-[11px] text-slate-600 dark:text-slate-400 line-clamp-2 mt-0.5">
                        {note.content}
                      </p>
                    )}
                  </button>
                ))}
              </div>
            </section>
          )}
        </div>
      </div>
    );
  };

  // Render Week View
  const renderWeekView = () => (
    <div className="flex-1 overflow-auto p-3 md:p-4">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-7 gap-2.5 min-h-full">
        {weekDaysYmd.map((ymd, idx) => {
          const bucket = calendarDayIndex.get(ymd);
          const deliveries = bucket?.deliveries || [];
          const received = bucket?.received || [];
          const dayNotes = bucket?.notes || [];
          const absences = bucket?.absences || [];
          const isToday = ymd === todayYmd;
          const isSelected = ymd === selectedYmd;
          const parts = parseYmdParts(ymd);

          return (
            <div
              key={ymd}
              className={`rounded-2xl border flex flex-col min-h-[260px] transition ${
                isSelected
                  ? "border-amber-500 bg-amber-50/30 dark:bg-amber-950/15"
                  : isToday
                    ? "border-amber-300 dark:border-amber-700 bg-white dark:bg-slate-900"
                    : "border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900"
              }`}
            >
              <button
                type="button"
                onClick={() => handleSelectDay(ymd, true)}
                className="p-3 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2 text-right hover:bg-slate-50 dark:hover:bg-slate-800/50 rounded-t-2xl transition"
              >
                <div>
                  <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                    {WEEKDAY_NAMES[idx]}
                  </div>
                  <div className="text-sm font-black text-slate-900 dark:text-white tabular-nums">
                    {parts ? `${formatDigits(parts.day, numStyle)}/${formatDigits(parts.month + 1, numStyle)}` : ymd}
                  </div>
                </div>
                {isToday && (
                  <span className="text-[10px] font-bold text-amber-600 dark:text-amber-400">
                    اليوم
                  </span>
                )}
              </button>

              <div className="flex-1 p-2 space-y-1.5 overflow-y-auto">
                {deliveries.map((ord) => {
                  const isLate =
                    ymd < todayYmd &&
                    ord.status !== OrderStatus.DELIVERED &&
                    ord.status !== OrderStatus.COMPLETED;
                  return (
                    <button
                      key={`wk-${ord.id}`}
                      type="button"
                      onClick={() => {
                        setSelectedYmd(ymd);
                        if (onOpenOrder) onOpenOrder(ord);
                        else handleSelectDay(ymd, true);
                      }}
                      className={`w-full text-right p-2 rounded-xl border text-xs transition ${
                        ord.status === OrderStatus.DELIVERED
                          ? "border-slate-200 dark:border-slate-800 opacity-60"
                          : isLate
                            ? "border-rose-300 dark:border-rose-800 bg-rose-50/70 dark:bg-rose-950/30"
                            : "border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-800/50 hover:border-amber-400"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1 font-bold text-slate-900 dark:text-white">
                        <span className="truncate">{ord.customerName}</span>
                        {ord.appointmentTime && (
                          <span className="text-[10px] font-mono text-amber-600 dark:text-amber-400 shrink-0 tabular-nums">
                            {formatTimeSlotLabel(ord.appointmentTime)}
                          </span>
                        )}
                      </div>
                      <div className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                        {ord.orderType} · {ord.status}
                      </div>
                    </button>
                  );
                })}

                {received.length > 0 && (
                  <div className="text-[11px] px-2 py-1 rounded-lg bg-sky-50 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300 font-semibold">
                    +{formatDigits(received.length, numStyle)} استلام طلبات
                  </div>
                )}

                {dayNotes.map((n) => (
                  <button
                    key={`wk-n-${n.id}`}
                    type="button"
                    onClick={() => onOpenNote?.(n.id)}
                    className="w-full text-right text-[11px] px-2 py-1.5 rounded-lg bg-violet-50 dark:bg-violet-950/40 text-violet-700 dark:text-violet-300 font-semibold truncate block"
                  >
                    تذكير: {n.title || "ملاحظة"}
                  </button>
                ))}

                {absences.length > 0 && (
                  <div className="text-[11px] px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                    غياب: {absences.map((a) => a.name).join("، ")}
                  </div>
                )}

                {deliveries.length === 0 &&
                  received.length === 0 &&
                  dayNotes.length === 0 &&
                  absences.length === 0 && (
                    <div className="text-[11px] text-slate-400 text-center py-6">
                      يوم متاح
                    </div>
                  )}
              </div>

              {onCreateOrderForDate && (
                <button
                  type="button"
                  onClick={() => {
                    playClick();
                    onCreateOrderForDate(ymd);
                  }}
                  className="m-2 py-1.5 rounded-lg border border-dashed border-slate-300 dark:border-slate-700 text-[11px] font-bold text-slate-600 dark:text-slate-300 hover:border-amber-500 hover:text-amber-600 flex items-center justify-center gap-1 transition"
                >
                  <Plus size={12} /> إضافة
                </button>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );

  // Render Agenda View
  const renderAgendaView = () => {
    const renderAgendaOrderRow = (order: Order, badgeText?: string, isLateRow = false) => {
      const rem = getOrderRemaining(order);
      const emp = order.assigneeId ? employeeNameMap.get(order.assigneeId) : "";
      return (
        <div
          key={`ag-${order.id}`}
          className={`p-3 md:p-3.5 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
            isLateRow
              ? "border-rose-300 dark:border-rose-800 bg-rose-50/40 dark:bg-rose-950/20"
              : "border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900"
          }`}
        >
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => onOpenOrder?.(order)}
                className="font-bold text-sm text-slate-900 dark:text-white hover:text-amber-600 dark:hover:text-amber-400 truncate text-right"
              >
                {order.customerName}
              </button>
              {order.isUrgent && order.status !== OrderStatus.DELIVERED && (
                <Flame size={14} className="text-amber-500 shrink-0" />
              )}
            </div>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400 mt-1 tabular-nums">
              <span className="font-mono">{order.deliveryDate}</span>
              {order.appointmentTime && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono font-bold text-slate-700 dark:text-slate-200">
                    {formatTimeSlotLabel(order.appointmentTime)}
                  </span>
                </>
              )}
              <span aria-hidden="true">·</span>
              <span>{order.orderType}</span>
              <span aria-hidden="true">·</span>
              <span className={isLateRow ? "text-rose-600 dark:text-rose-400 font-bold" : ""}>
                {badgeText || order.status}
              </span>
              {emp && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{emp}</span>
                </>
              )}
              {!privacyMode && rem > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-semibold text-slate-700 dark:text-slate-300">
                    متبقي {formatDigits(rem.toLocaleString("en-US"), numStyle)} ج.م
                  </span>
                </>
              )}
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                setSelectedYmd(order.deliveryDate || todayYmd);
                handleSelectDay(order.deliveryDate || todayYmd, true);
              }}
              className="min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-bold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700 whitespace-nowrap"
            >
              عرض اليوم
            </button>
            {onQuickStatusChange && order.status !== OrderStatus.DELIVERED && (
              <button
                type="button"
                onClick={() =>
                  onQuickStatusChange(
                    order.id,
                    order.status === OrderStatus.COMPLETED
                      ? OrderStatus.DELIVERED
                      : OrderStatus.COMPLETED
                  )
                }
                className="min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white whitespace-nowrap"
              >
                {order.status === OrderStatus.COMPLETED ? "تسليم" : "تجهيز"}
              </button>
            )}
            {order.phone && (
              <button
                type="button"
                onClick={() => handleOpenWhatsAppOrder(order)}
                className="min-h-[38px] px-2.5 py-1.5 rounded-lg text-xs font-bold bg-teal-50 dark:bg-teal-950/50 text-teal-700 dark:text-teal-300"
                title="واتساب"
              >
                <MessageCircle size={14} />
              </button>
            )}
          </div>
        </div>
      );
    };

    const hasAnyAgenda =
      agendaGroups.overdueList.length > 0 ||
      agendaGroups.todayDeliveries.length > 0 ||
      agendaGroups.upcomingDeliveries.length > 0 ||
      agendaGroups.monthEventsByDay.length > 0;

    return (
      <div className="flex-1 overflow-y-auto p-4 md:p-5 space-y-6">
        {!hasAnyAgenda ? (
          <div className="p-10 rounded-2xl border border-dashed border-slate-200 dark:border-slate-800 text-center space-y-3 bg-white dark:bg-slate-900">
            <CalendarIcon size={32} className="mx-auto text-slate-400" />
            <p className="text-sm font-bold text-slate-700 dark:text-slate-200">
              لا توجد مواعيد أو أحداث مطابقة لبحثك في هذه الفترة
            </p>
            {onCreateOrderForDate && (
              <button
                type="button"
                onClick={() => onCreateOrderForDate(todayYmd)}
                className="px-4 py-2 rounded-xl bg-amber-600 text-white text-xs font-bold inline-flex items-center gap-1.5"
              >
                <Plus size={14} /> إضافة طلب جديد
              </button>
            )}
          </div>
        ) : (
          <>
            {agendaGroups.overdueList.length > 0 && (
              <section className="space-y-2.5">
                <h4 className="text-xs font-bold text-rose-600 dark:text-rose-400 flex items-center gap-1.5">
                  <AlertTriangle size={15} />
                  <span>
                    تسليمات متأخرة تحتاج متابعة ({formatDigits(agendaGroups.overdueList.length, numStyle)})
                  </span>
                </h4>
                <div className="space-y-2">
                  {agendaGroups.overdueList.map((o) =>
                    renderAgendaOrderRow(o, `متأخر · ${o.status}`, true)
                  )}
                </div>
              </section>
            )}

            {agendaGroups.todayDeliveries.length > 0 && (
              <section className="space-y-2.5">
                <h4 className="text-xs font-bold text-amber-700 dark:text-amber-400 flex items-center gap-1.5">
                  <CalendarClock size={15} />
                  <span>
                    مواعيد تسليم اليوم ({formatDigits(agendaGroups.todayDeliveries.length, numStyle)})
                  </span>
                </h4>
                <div className="space-y-2">
                  {agendaGroups.todayDeliveries.map((o) => renderAgendaOrderRow(o))}
                </div>
              </section>
            )}

            {agendaGroups.upcomingDeliveries.length > 0 && (
              <section className="space-y-2.5">
                <h4 className="text-xs font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                  <CalendarIcon size={15} className="text-slate-500" />
                  <span>
                    القادمة في {periodHeadingLabel} ({formatDigits(agendaGroups.upcomingDeliveries.length, numStyle)})
                  </span>
                </h4>
                <div className="space-y-2">
                  {agendaGroups.upcomingDeliveries.map((o) =>
                    renderAgendaOrderRow(o)
                  )}
                </div>
              </section>
            )}

            {/* Notes & Absences timeline summary for active month */}
            {agendaGroups.monthEventsByDay.some(
              (d) => d.bucket.notes.length > 0 || d.bucket.absences.length > 0
            ) && (
              <section className="space-y-2.5">
                <h4 className="text-xs font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                  <StickyNote size={15} className="text-violet-500" />
                  <span>تذكيرات الملاحظات وغيابات الموظفين في الشهر</span>
                </h4>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                  {agendaGroups.monthEventsByDay.map(({ ymd, bucket }) => {
                    if (
                      bucket.notes.length === 0 &&
                      bucket.absences.length === 0
                    ) {
                      return null;
                    }
                    return (
                      <div
                        key={`ag-extra-${ymd}`}
                        className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-1.5"
                      >
                        <div className="text-[11px] font-bold font-mono text-slate-500 dark:text-slate-400">
                          {ymd}
                        </div>
                        {bucket.notes.map((n) => (
                          <button
                            key={`ag-n-${n.id}`}
                            type="button"
                            onClick={() => onOpenNote?.(n.id)}
                            className="block text-right text-xs font-bold text-violet-700 dark:text-violet-300 hover:underline truncate w-full"
                          >
                            ملاحظة: {n.title || "بدون عنوان"}
                          </button>
                        ))}
                        {bucket.absences.length > 0 && (
                          <div className="text-xs text-slate-600 dark:text-slate-300">
                            غياب: {bucket.absences.map((e) => e.name).join("، ")}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </section>
            )}
          </>
        )}
      </div>
    );
  };

  return (
    <div className="fixed inset-0 bg-black/65 backdrop-blur-sm flex items-center justify-center z-[80] md:p-4 lg:p-6 animate-fade-in">
      <div
        role="dialog"
        aria-modal="true"
        aria-label="تقويم العمل الذكي"
        className="bg-white dark:bg-slate-900 w-full h-full md:h-[94vh] md:max-w-[1360px] md:rounded-2xl shadow-2xl overflow-hidden flex flex-col relative border border-slate-200 dark:border-slate-800"
      >
        {/* Top Bar (Clean 3-Zone Contract) */}
        <header className="bg-slate-900 px-4 py-3 pt-[calc(0.75rem+env(safe-area-inset-top))] md:pt-3 flex items-center justify-between gap-4 text-white shrink-0 border-b border-slate-800 z-20">
          <div className="flex items-center gap-3 min-w-0">
            <div className="bg-slate-800 p-2 rounded-xl text-amber-400 shrink-0 border border-slate-700">
              <CalendarIcon size={21} />
            </div>
            <div className="min-w-0">
              <h2 className="font-bold text-base md:text-lg whitespace-nowrap truncate">
                تقويم العمل والمواعيد
              </h2>
              <p className="text-[11px] text-slate-400 hidden sm:block truncate">
                تسليمات العملاء · تذكيرات الملاحظات · دوام وغيابات الورشة
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => handlePrintSchedule("month")}
              className="min-h-[40px] px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-bold flex items-center gap-1.5 transition whitespace-nowrap shrink-0"
              title="طباعة جدول العمل"
            >
              <Printer size={15} />
              <span className="hidden sm:inline">طباعة الجدول</span>
            </button>
            <button
              type="button"
              onClick={handleExportIcs}
              disabled={isExportingIcs}
              className="min-h-[40px] px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-bold flex items-center gap-1.5 transition whitespace-nowrap shrink-0 disabled:opacity-50"
              title="تصدير ملف تقويم (.ics)"
            >
              <Download size={15} />
              <span className="hidden sm:inline">تصدير .ics</span>
            </button>
            {onOpenAlertsSettings && (
              <button
                type="button"
                onClick={() => {
                  playClick();
                  onOpenAlertsSettings();
                }}
                className="min-h-[40px] px-2.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-300 hover:text-white transition hidden md:flex items-center justify-center shrink-0"
                title="إعدادات التنبيهات وأيام التذكير المسبق"
              >
                <Bell size={16} />
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="min-h-[40px] min-w-[40px] hover:bg-white/10 p-2 rounded-xl transition text-slate-300 hover:text-white flex items-center justify-center shrink-0"
              aria-label="إغلاق تقويم العمل"
            >
              <X size={21} />
            </button>
          </div>
        </header>

        {/* Compact KPI Strip */}
        <div className="px-3 md:px-4 py-2 bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 shrink-0">
          <SwipeableCalendarStrip className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                jumpToToday();
                setFilterType("deliveries");
              }}
              className="min-h-[40px] px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex items-center gap-2 text-xs shrink-0 hover:border-amber-400 transition whitespace-nowrap"
            >
              <span className="text-slate-500 dark:text-slate-400">اليوم:</span>
              <span className="font-black text-amber-600 dark:text-amber-400 tabular-nums">
                {formatDigits(summaryStats.todayDeliveries, numStyle)}
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                playClick();
                setFilterType("urgent_late");
                setViewMode("agenda");
              }}
              className={`min-h-[40px] px-3 py-1.5 rounded-xl border flex items-center gap-2 text-xs shrink-0 transition whitespace-nowrap ${
                summaryStats.overdueCount > 0
                  ? "bg-rose-50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300"
                  : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300"
              }`}
            >
              <span>متأخر وعاجل:</span>
              <span className="font-black tabular-nums">
                {formatDigits(
                  summaryStats.overdueCount + summaryStats.urgentCount,
                  numStyle
                )}
              </span>
            </button>

            <div className="min-h-[40px] px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex items-center gap-2 text-xs shrink-0 whitespace-nowrap">
              <span className="text-slate-500 dark:text-slate-400">جاهز للتسليم:</span>
              <span className="font-black text-emerald-600 dark:text-emerald-400 tabular-nums">
                {formatDigits(summaryStats.readyCount, numStyle)}
              </span>
            </div>

            <div className="min-h-[40px] px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex items-center gap-2 text-xs shrink-0 whitespace-nowrap">
              <span className="text-slate-500 dark:text-slate-400">تسليمات الشهر:</span>
              <span className="font-black text-slate-900 dark:text-white tabular-nums">
                {formatDigits(summaryStats.monthActiveDeliveriesCount, numStyle)}
              </span>
              <span className="text-slate-400 text-[11px] tabular-nums">
                / {formatDigits(summaryStats.monthDeliveriesCount, numStyle)}
              </span>
            </div>

            <div className="min-h-[40px] px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex items-center gap-2 text-xs shrink-0 whitespace-nowrap">
              <span className="text-slate-500 dark:text-slate-400">تذكيرات وغياب:</span>
              <span className="font-black text-violet-600 dark:text-violet-400 tabular-nums">
                {formatDigits(summaryStats.monthNotesAndAbsences, numStyle)}
              </span>
            </div>
          </SwipeableCalendarStrip>
        </div>

        {/* Navigation, View Switcher & Touch-Scroll Filters Toolbar */}
        <div className="px-3 md:px-4 py-2.5 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 space-y-2.5 shrink-0 z-10">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            {/* Period Stepper */}
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => navigatePeriod(-1)}
                className="min-h-[40px] min-w-[40px] flex items-center justify-center bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-xl border border-slate-200 dark:border-slate-700 transition"
                aria-label="الفترة السابقة"
              >
                <ChevronRight size={19} />
              </button>
              <h3 className="font-bold text-sm md:text-base text-slate-900 dark:text-white px-2 text-center min-w-[140px] tabular-nums">
                {periodHeadingLabel}
              </h3>
              <button
                type="button"
                onClick={() => navigatePeriod(1)}
                className="min-h-[40px] min-w-[40px] flex items-center justify-center bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-xl border border-slate-200 dark:border-slate-700 transition"
                aria-label="الفترة التالية"
              >
                <ChevronLeft size={19} />
              </button>
              <button
                type="button"
                onClick={jumpToToday}
                className="min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-amber-50 dark:hover:bg-amber-950/30 text-xs font-bold text-slate-700 dark:text-slate-200 transition whitespace-nowrap"
              >
                اليوم
              </button>
            </div>

            {/* View Switcher + Search */}
            <div className="flex items-center gap-2 flex-1 justify-end min-w-[240px]">
              <div className="relative flex-1 max-w-xs">
                <Search
                  size={15}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
                />
                <input
                  ref={searchInputRef}
                  type="text"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="بحث عميل، هاتف، ملاحظة..."
                  className="w-full min-h-[40px] pr-9 pl-8 py-1.5 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white focus:border-amber-500 outline-none"
                />
                {searchTerm && (
                  <button
                    type="button"
                    onClick={() => setSearchTerm("")}
                    className="absolute left-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-rose-500 p-1"
                    aria-label="مسح البحث"
                  >
                    <X size={14} />
                  </button>
                )}
              </div>

              <div className="flex items-center p-1 bg-slate-100 dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 shrink-0">
                {(
                  [
                    { id: "month", label: "شهري" },
                    { id: "week", label: "أسبوعي" },
                    { id: "agenda", label: "الأجندة" },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => {
                      playClick();
                      setViewMode(tab.id);
                    }}
                    className={`min-h-[34px] px-3 py-1 rounded-lg text-xs font-bold transition whitespace-nowrap ${
                      viewMode === tab.id
                        ? "bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm"
                        : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Horizontal Tablet-Friendly Touch-Scroll Filters */}
          <SwipeableCalendarStrip className="flex items-center gap-1.5 pb-0.5">
            {(
              [
                { id: "all", label: "الكل" },
                { id: "deliveries", label: "مواعيد التسليم" },
                { id: "urgent_late", label: "متأخرة وعاجلة" },
                { id: "received", label: "استلام الطلبات" },
                { id: "notes", label: "تذكيرات الملاحظات" },
                { id: "absences", label: "غياب الموظفين" },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => {
                  playClick();
                  hapticSelectionChanged();
                  setFilterType(f.id);
                }}
                className={`min-h-[40px] md:min-h-[42px] px-3.5 py-1.5 rounded-xl text-xs font-bold border transition whitespace-nowrap shrink-0 ${
                  filterType === f.id
                    ? "bg-amber-600 border-amber-600 text-white"
                    : "bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-amber-400"
                }`}
              >
                {f.label}
              </button>
            ))}

            {activeEmployees.length > 0 && (
              <div className="flex items-center gap-1.5 shrink-0 pr-1">
                <SlidersHorizontal size={13} className="text-slate-400 shrink-0" />
                <select
                  value={assigneeFilter}
                  onChange={(e) => setAssigneeFilter(e.target.value)}
                  className="min-h-[40px] px-2.5 py-1.5 rounded-xl text-xs font-bold border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 outline-none shrink-0"
                  aria-label="تصفية حسب الموظف"
                >
                  <option value="all">كل الموظفين</option>
                  <option value="unassigned">غير معين</option>
                  {activeEmployees.map((emp) => (
                    <option key={emp.id} value={emp.id}>
                      {emp.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <button
              type="button"
              onClick={() => {
                playClick();
                setShowDelivered((v) => !v);
              }}
              className={`min-h-[40px] md:min-h-[42px] px-3 py-1.5 rounded-xl text-xs font-bold border flex items-center gap-1.5 transition whitespace-nowrap shrink-0 ${
                showDelivered
                  ? "bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300"
                  : "bg-slate-900 dark:bg-white border-slate-900 dark:border-white text-white dark:text-slate-900"
              }`}
            >
              {showDelivered ? <Eye size={14} /> : <EyeOff size={14} />}
              <span>{showDelivered ? "المسلمة ظاهرة" : "إخفاء المسلمة"}</span>
            </button>
          </SwipeableCalendarStrip>
        </div>

        {/* Main Workspace Viewport */}
        <div
          {...swipeHandlers}
          className="flex-1 overflow-hidden flex flex-col lg:flex-row bg-slate-50 dark:bg-slate-950 relative"
        >
          {/* Left / Main Calendar Surface */}
          <div className="flex-1 overflow-hidden flex flex-col min-w-0">
            {viewMode === "month" && (
              <>
                <div className="grid grid-cols-7 text-center py-2 bg-white dark:bg-slate-900 text-[10px] md:text-xs font-bold text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800 shrink-0">
                  {WEEKDAY_NAMES.map((d) => (
                    <div key={d} className="truncate px-1">
                      {d}
                    </div>
                  ))}
                </div>
                <div className="grid grid-cols-7 flex-1 auto-rows-fr overflow-y-auto bg-slate-200 dark:bg-slate-800 gap-[1px]">
                  {renderMonthCells()}
                </div>

                {/* Compact Legend Footer (Zero-Pill Clean Typographic Strip) */}
                <div className="px-4 py-2 bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600 dark:text-slate-400 shrink-0">
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                    <span className="flex items-center gap-1.5">
                      <span className="w-2 h-2 rounded-sm bg-rose-500 inline-block" />
                      تسليم / متأخر
                    </span>
                    <span className="flex items-center gap-1.5">
                      <span className="w-2 h-2 rounded-sm bg-emerald-500 inline-block" />
                      جاهز للاستلام
                    </span>
                    <span className="flex items-center gap-1.5">
                      <span className="w-2 h-2 rounded-sm bg-sky-500 inline-block" />
                      استلام طلب
                    </span>
                    <span className="flex items-center gap-1.5">
                      <span className="w-2 h-2 rounded-sm bg-violet-500 inline-block" />
                      ملاحظة
                    </span>
                  </div>

                  {/* Mobile quick trigger for selected day details */}
                  <button
                    type="button"
                    onClick={() => setIsMobileDaySheetOpen(true)}
                    className="lg:hidden px-3 py-1 rounded-lg bg-amber-600 text-white font-bold text-xs whitespace-nowrap"
                  >
                    عرض تفاصيل {selectedYmd}
                  </button>
                </div>
              </>
            )}

            {viewMode === "week" && renderWeekView()}
            {viewMode === "agenda" && renderAgendaView()}
          </div>

          {/* Desktop Split Right Workbench */}
          <aside className="hidden lg:flex w-[370px] xl:w-[410px] border-r border-slate-200 dark:border-slate-800 flex-col shrink-0 overflow-hidden">
            {renderSelectedDayWorkbench(false)}
          </aside>

          {/* Mobile & Tablet Slide-Up Day Workbench */}
          {isMobileDaySheetOpen && (
            <div className="lg:hidden fixed inset-0 z-[90] bg-black/50 backdrop-blur-[1px] flex flex-col justify-end">
              <div className="bg-white dark:bg-slate-900 rounded-t-3xl h-[82vh] flex flex-col overflow-hidden shadow-2xl border-t border-slate-200 dark:border-slate-800 animate-fade-in">
                {renderSelectedDayWorkbench(true)}
              </div>
            </div>
          )}
        </div>
      </div>

      {printPreviewState.isOpen && (
        <PrintPreviewModal
          isOpen={printPreviewState.isOpen}
          onClose={() =>
            setPrintPreviewState((prev) => ({ ...prev, isOpen: false }))
          }
          title={printPreviewState.title}
          htmlContent={printPreviewState.html}
          category="document"
          windowContext="calendar_schedule"
        />
      )}
    </div>
  );
};

export default CalendarModal;
