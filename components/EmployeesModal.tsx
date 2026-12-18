import React, { useState, useEffect, useMemo, useRef } from "react";
import {
  Employee,
  FinancialTransaction,
  TransactionType,
  PayrollRecord,
  Order,
  OrderStatus,
  formatDigits,
} from "../types";
import {
  X,
  Plus,
  Trash2,
  Wallet,
  User,
  DollarSign,
  RefreshCcw,
  Save,
  Search,
  TrendingUp,
  TrendingDown,
  Star,
  Calendar,
  Archive,
  AlertCircle,
  Phone,
  ArrowRight,
  UserPlus,
  Briefcase,
  Scissors,
  Percent,
  Award,
  CheckCircle2,
  Clock,
  UserX,
  Printer,
  Download,
  MessageCircle,
  ChevronRight,
  ChevronLeft,
  Eye,
  EyeOff,
  BarChart3,
  CalendarDays,
  Copy,
  Check,
  ArrowUpDown,
} from "lucide-react";
import { Capacitor } from "@capacitor/core";
import { Filesystem, Directory, Encoding } from "@capacitor/filesystem";
import { Share } from "@capacitor/share";
import { Clipboard } from "@capacitor/clipboard";
import ConfirmModal from "./ConfirmModal";
import PrintPreviewModal from "./PrintPreviewModal";
import { useBackButton } from "../hooks/useBackButton";
import { useAppStore } from "../store/useAppStore";
import { formatLocalYMD } from "../services/notificationSchedulerService";
import {
  isElectron,
  getIpcRenderer,
  openExternalUrl,
} from "../services/platformService";
import { convertLogoToBlackDataUrl } from "../services/printService";
import { playClick, playSuccess } from "../services/audioService";
import {
  hapticImpactLight,
  hapticSelectionChanged,
} from "../services/hapticsService";
import {
  EmployeeListFilter,
  EmployeeSortMode,
  ProductionStatusFilter,
  TRANSACTION_META,
  WEEKDAY_SHORT,
  buildActiveOrderCountsByEmp,
  buildArchivedPayrollReceiptHtml,
  buildEmployeeStatementHtml,
  buildEmployeeSummaryText,
  buildEmployeesCsv,
  buildTeamPayrollHtml,
  calculateEmployeeFinancialStats,
  calculateEmployeeProductionStats,
  calculateTeamSummary,
  filterAndSortEmployees,
  formatEmployeeNumber,
  normalizePhoneForWa,
} from "../services/employeesService";

interface EmployeesModalProps {
  isOpen: boolean;
  onClose: () => void;
  employees: Employee[];
  onSaveEmployees: (employees: Employee[]) => void;
  orders: Order[];
  onOpenCalendar?: () => void;
  onOpenStats?: () => void;
}

const SwipeableEmpStrip: React.FC<{
  children: React.ReactNode;
  className?: string;
}> = ({ children, className = "" }) => {
  const ref = useRef<HTMLDivElement | null>(null);
  return (
    <div
      ref={ref}
      onTouchStart={(e) => e.stopPropagation()}
      onTouchMove={(e) => e.stopPropagation()}
      onTouchEnd={(e) => e.stopPropagation()}
      style={{
        touchAction: "pan-x",
        WebkitOverflowScrolling: "touch",
      }}
      className={`overflow-x-auto no-scrollbar ${className}`}
    >
      {children}
    </div>
  );
};

const EmployeesModal: React.FC<EmployeesModalProps> = ({
  isOpen,
  onClose,
  employees,
  onSaveEmployees,
  orders,
  onOpenCalendar,
  onOpenStats,
}) => {
  const showDialog = useAppStore((state) => state.showDialog);
  const settings = useAppStore((state) => state.settings);
  const numStyle = settings.numberFormatStyle || "western";

  const [privacyHidden, setPrivacyHidden] = useState<boolean>(
    Boolean(settings.enablePrivacyMode)
  );
  useEffect(() => {
    if (isOpen) {
      setPrivacyHidden(Boolean(settings.enablePrivacyMode));
    }
  }, [isOpen, settings.enablePrivacyMode]);

  const [selectedEmployeeId, setSelectedEmployeeId] = useState<string | null>(
    null
  );
  const [detailsTab, setDetailsTab] = useState<
    "financial" | "attendance" | "production" | "archive"
  >("financial");
  const [search, setSearch] = useState("");
  const [listFilter, setListFilter] = useState<EmployeeListFilter>("all");
  const [sortMode, setSortMode] = useState<EmployeeSortMode>("default");

  const [isMobileViewDetails, setIsMobileViewDetails] = useState(false);
  const [isAddingNew, setIsAddingNew] = useState(false);

  const [newEmployeeName, setNewEmployeeName] = useState("");
  const [newEmployeePhone, setNewEmployeePhone] = useState("");
  const [newEmployeeSalary, setNewEmployeeSalary] = useState("");

  const [editName, setEditName] = useState("");
  const [editPhone, setEditPhone] = useState("");
  const [editSalary, setEditSalary] = useState("");
  const syncedEmpRef = useRef<{
    id: string | null;
    name: string;
    phone: string;
    salary: string;
  }>({ id: null, name: "", phone: "", salary: "" });

  const [transAmount, setTransAmount] = useState("");
  const [transNote, setTransNote] = useState("");
  const [transType, setTransType] = useState<TransactionType>("withdrawal");
  const [transFilter, setTransFilter] = useState<"all" | TransactionType>("all");

  const [attendanceCursor, setAttendanceCursor] = useState<{
    year: number;
    month: number;
  }>(() => {
    const now = new Date();
    return { year: now.getFullYear(), month: now.getMonth() };
  });

  const [commissionRate, setCommissionRate] = useState<string>("10");
  const [productionStatusFilter, setProductionStatusFilter] =
    useState<ProductionStatusFilter>("all");

  const [copiedId, setCopiedId] = useState<string | null>(null);

  const [printPreview, setPrintPreview] = useState<{
    isOpen: boolean;
    title: string;
    html: string;
  }>({ isOpen: false, title: "", html: "" });
  const [isExporting, setIsExporting] = useState(false);

  const [deleteModal, setDeleteModal] = useState<{
    isOpen: boolean;
    type: "employee" | "closeMonth" | "transaction";
    id: string | null;
  }>({
    isOpen: false,
    type: "employee",
    id: null,
  });

  const searchInputRef = useRef<HTMLInputElement | null>(null);

  useBackButton(onClose, isOpen && !printPreview.isOpen && !deleteModal.isOpen);
  useBackButton(
    () => setIsMobileViewDetails(false),
    isOpen && isMobileViewDetails && !printPreview.isOpen && !deleteModal.isOpen
  );
  useBackButton(
    () => setIsAddingNew(false),
    isOpen && isAddingNew && !printPreview.isOpen && !deleteModal.isOpen
  );

  const fmtNum = (val: number | string) => formatEmployeeNumber(val, numStyle);

  const maskMoney = (amount: number, showUnit = true) => {
    if (privacyHidden) return "••••";
    const formatted = fmtNum(amount);
    return showUnit ? `${formatted} ج.م` : formatted;
  };

  const todayYmd = formatLocalYMD(new Date());
  const nowDate = new Date();
  const isCurrentAttendanceMonth =
    attendanceCursor.year === nowDate.getFullYear() &&
    attendanceCursor.month === nowDate.getMonth();

  useEffect(() => {
    if (!isOpen) return;
    const handleKeys = (e: KeyboardEvent) => {
      if (printPreview.isOpen) return;
      const target = e.target as HTMLElement | null;
      const isInput =
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        target instanceof HTMLSelectElement;

      if (e.key === "Escape") {
        if (isInput) {
          target.blur();
          return;
        }
        if (deleteModal.isOpen) {
          setDeleteModal({ isOpen: false, type: "employee", id: null });
        } else if (isAddingNew) {
          setIsAddingNew(false);
        } else if (isMobileViewDetails) {
          setIsMobileViewDetails(false);
        } else {
          onClose();
        }
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "f") {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    window.addEventListener("keydown", handleKeys);
    return () => window.removeEventListener("keydown", handleKeys);
  }, [
    isOpen,
    printPreview.isOpen,
    isAddingNew,
    isMobileViewDetails,
    deleteModal.isOpen,
    onClose,
  ]);

  // Preserve unsaved local edits if external sync refreshes employees array
  useEffect(() => {
    if (!selectedEmployeeId) {
      syncedEmpRef.current = { id: null, name: "", phone: "", salary: "" };
      return;
    }
    const emp = employees.find(
      (e) => !e.isDeleted && e.id === selectedEmployeeId
    );
    if (!emp) return;

    const nextName = emp.name;
    const nextPhone = emp.phone || "";
    const nextSalary = String(emp.salary ?? 0);

    const prev = syncedEmpRef.current;
    const switchedEmployee = prev.id !== emp.id;
    const isDirty =
      prev.id === emp.id &&
      (editName !== prev.name ||
        editPhone !== prev.phone ||
        editSalary !== prev.salary);

    if (switchedEmployee || !isDirty) {
      setEditName(nextName);
      setEditPhone(nextPhone);
      setEditSalary(nextSalary);
      syncedEmpRef.current = {
        id: emp.id,
        name: nextName,
        phone: nextPhone,
        salary: nextSalary,
      };
    }
  }, [selectedEmployeeId, employees]);

  const visibleEmployees = useMemo(
    () => employees.filter((e) => !e.isDeleted),
    [employees]
  );

  const teamSummary = useMemo(
    () => calculateTeamSummary(visibleEmployees, todayYmd),
    [visibleEmployees, todayYmd]
  );

  const activeOrderCountsByEmp = useMemo(
    () => buildActiveOrderCountsByEmp(orders),
    [orders]
  );

  const filteredEmployees = useMemo(
    () =>
      filterAndSortEmployees(
        visibleEmployees,
        search,
        listFilter,
        sortMode,
        activeOrderCountsByEmp,
        todayYmd
      ),
    [visibleEmployees, search, listFilter, sortMode, activeOrderCountsByEmp, todayYmd]
  );

  const employeeStats = useMemo(
    () =>
      calculateEmployeeProductionStats(
        selectedEmployeeId,
        orders,
        productionStatusFilter
      ),
    [selectedEmployeeId, orders, productionStatusFilter]
  );

  if (!isOpen) return null;

  const selectedEmployee = employees.find(
    (e) => !e.isDeleted && e.id === selectedEmployeeId
  );

  const selectedFinancialStats = selectedEmployee
    ? calculateEmployeeFinancialStats(selectedEmployee)
    : null;

  const hasUnsavedEmployeeChanges = Boolean(
    selectedEmployee &&
      (editName.trim() !== selectedEmployee.name ||
        editPhone.trim() !== (selectedEmployee.phone || "") ||
        (parseFloat(editSalary || "0") || 0) !== selectedEmployee.salary)
  );

  const copyWithFeedback = async (text: string, idKey: string) => {
    try {
      if (Capacitor.isNativePlatform()) {
        await Clipboard.write({ string: text });
      } else if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
      }
      playClick();
      hapticImpactLight();
      setCopiedId(idKey);
      setTimeout(() => {
        setCopiedId((cur) => (cur === idKey ? null : cur));
      }, 1800);
    } catch {}
  };

  const handleAddEmployee = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newEmployeeName.trim() || newEmployeeSalary === "") return;

    const parsedSalary = parseFloat(newEmployeeSalary);
    if (Number.isNaN(parsedSalary) || parsedSalary < 0) return;

    const newEmployee: Employee = {
      id: Date.now().toString(),
      name: newEmployeeName.trim(),
      phone: newEmployeePhone.trim(),
      salary: parsedSalary,
      transactions: [],
      payrollHistory: [],
      absenceDates: [],
      joinDate: new Date().toISOString(),
      lastModified: new Date().toISOString(),
      isDeleted: false,
    };

    onSaveEmployees([...employees, newEmployee]);
    setSelectedEmployeeId(newEmployee.id);
    setNewEmployeeName("");
    setNewEmployeePhone("");
    setNewEmployeeSalary("");
    setIsAddingNew(false);
    setIsMobileViewDetails(true);
    playSuccess();
  };

  const handleSaveSettings = () => {
    if (!selectedEmployeeId || !editName.trim() || editSalary === "") return;
    const parsedSalary = parseFloat(editSalary);
    if (Number.isNaN(parsedSalary) || parsedSalary < 0) return;

    const trimmedName = editName.trim();
    const trimmedPhone = editPhone.trim();

    const updatedEmployees = employees.map((emp) =>
      emp.id === selectedEmployeeId
        ? {
            ...emp,
            name: trimmedName,
            phone: trimmedPhone,
            salary: parsedSalary,
            lastModified: new Date().toISOString(),
          }
        : emp
    );
    syncedEmpRef.current = {
      id: selectedEmployeeId,
      name: trimmedName,
      phone: trimmedPhone,
      salary: String(parsedSalary),
    };
    onSaveEmployees(updatedEmployees);
    playSuccess();
    showDialog({
      title: "تم التحديث",
      message: "تم حفظ بيانات الموظف والراتب الأساسي ومزامنتها.",
      variant: "success",
    });
  };

  const handleResetEmployeeEdits = () => {
    if (!selectedEmployee) return;
    playClick();
    setEditName(selectedEmployee.name);
    setEditPhone(selectedEmployee.phone || "");
    setEditSalary(String(selectedEmployee.salary ?? 0));
  };

  const handleEditKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter") {
      e.preventDefault();
      handleSaveSettings();
    }
  };

  const handleAddTransaction = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedEmployee || !transAmount) return;
    const parsedAmt = parseFloat(transAmount);
    if (Number.isNaN(parsedAmt) || parsedAmt <= 0) return;

    const newTrans: FinancialTransaction = {
      id: Date.now().toString(),
      amount: parsedAmt,
      date: new Date().toISOString(),
      note: transNote.trim(),
      type: transType,
    };

    const updatedEmployees = employees.map((emp) =>
      emp.id === selectedEmployee.id
        ? {
            ...emp,
            transactions: [newTrans, ...(emp.transactions || [])],
            lastModified: new Date().toISOString(),
          }
        : emp
    );

    onSaveEmployees(updatedEmployees);
    if (transFilter !== "all" && transFilter !== transType) {
      setTransFilter("all");
    }
    setTransAmount("");
    setTransNote("");
    playSuccess();
  };

  const handleApplyCalculatedCommission = () => {
    if (!selectedEmployee || !employeeStats) return;
    const rate = parseFloat(commissionRate || "0");
    if (Number.isNaN(rate) || rate <= 0 || employeeStats.totalValue <= 0) {
      return;
    }
    const calcAmt = Math.round(employeeStats.totalValue * (rate / 100));
    if (calcAmt <= 0) return;

    const newTrans: FinancialTransaction = {
      id: Date.now().toString(),
      amount: calcAmt,
      date: new Date().toISOString(),
      note: `عمولة إنتاج ${rate}% (${employeeStats.completedOrders} طلب منجز)`,
      type: "commission",
    };

    const updatedEmployees = employees.map((emp) =>
      emp.id === selectedEmployee.id
        ? {
            ...emp,
            transactions: [newTrans, ...(emp.transactions || [])],
            lastModified: new Date().toISOString(),
          }
        : emp
    );
    onSaveEmployees(updatedEmployees);
    playSuccess();
    setTransFilter("all");
    setDetailsTab("financial");
    showDialog({
      title: "تمت إضافة العمولة",
      message: `تمت إضافة عمولة بقيمة ${fmtNum(calcAmt)} ج.م إلى مستحقات ${selectedEmployee.name}.`,
      variant: "success",
    });
  };

  const handleDeleteEmployee = () => {
    if (deleteModal.id) {
      const updatedEmployees = employees.map((e) =>
        e.id === deleteModal.id
          ? { ...e, isDeleted: true, lastModified: new Date().toISOString() }
          : e
      );

      onSaveEmployees(updatedEmployees);
      setDeleteModal({ isOpen: false, type: "employee", id: null });

      if (selectedEmployeeId === deleteModal.id) {
        setIsMobileViewDetails(false);
        setSelectedEmployeeId(null);
      }
    }
  };

  const handleCloseMonth = () => {
    if (selectedEmployeeId) {
      const emp = employees.find((e) => e.id === selectedEmployeeId);
      if (!emp) return;

      const stats = calculateEmployeeFinancialStats(emp);
      const currentMonthName = new Date().toLocaleString("ar-EG", {
        month: "long",
        year: "numeric",
      });

      const record: PayrollRecord = {
        id: Date.now().toString(),
        month: currentMonthName,
        baseSalary: emp.salary,
        totalAdditions: stats.totalAdditions,
        totalDeductions: stats.totalDeductions,
        netSalary: stats.netSalary,
        closedDate: new Date().toISOString(),
      };

      const updatedEmployees = employees.map((e) =>
        e.id === selectedEmployeeId
          ? {
              ...e,
              payrollHistory: [record, ...(e.payrollHistory || [])],
              transactions: [],
              absenceDates: [],
              lastModified: new Date().toISOString(),
            }
          : e
      );
      onSaveEmployees(updatedEmployees);
      setDeleteModal({ isOpen: false, type: "closeMonth", id: null });
      playSuccess();
      showDialog({
        title: "تم إغلاق الشهر وترحيل الراتب",
        message: `تم ترحيل راتب ${emp.name} (${fmtNum(stats.netSalary)} ج.م) للأرشيف وتصفير حركات الشهر الجديد.`,
        variant: "success",
      });
    }
  };

  const handleDeleteTransaction = () => {
    if (selectedEmployeeId && deleteModal.id) {
      const updatedEmployees = employees.map((emp) =>
        emp.id === selectedEmployeeId
          ? {
              ...emp,
              transactions: (emp.transactions || []).filter(
                (t) => t.id !== deleteModal.id
              ),
              lastModified: new Date().toISOString(),
            }
          : emp
      );
      onSaveEmployees(updatedEmployees);
      setDeleteModal({ isOpen: false, type: "transaction", id: null });
    }
  };

  const toggleAbsenceDate = (dateStr: string) => {
    if (!selectedEmployee) return;
    playClick();
    hapticSelectionChanged();

    const existingAbsences = selectedEmployee.absenceDates || [];
    const isAbsent = existingAbsences.includes(dateStr);
    const nextAbsences = isAbsent
      ? existingAbsences.filter((d) => d !== dateStr)
      : Array.from(new Set([...existingAbsences, dateStr])).sort();

    const updatedEmployees = employees.map((e) =>
      e.id === selectedEmployee.id
        ? {
            ...e,
            absenceDates: nextAbsences,
            lastModified: new Date().toISOString(),
          }
        : e
    );
    onSaveEmployees(updatedEmployees);
  };

  const toggleAttendanceDay = (day: number) => {
    const dateStr = formatLocalYMD(
      new Date(attendanceCursor.year, attendanceCursor.month, day, 12, 0, 0)
    );
    toggleAbsenceDate(dateStr);
  };

  const stepAttendanceMonth = (delta: number) => {
    playClick();
    hapticImpactLight();
    setAttendanceCursor((prev) => {
      const nextDate = new Date(prev.year, prev.month + delta, 1);
      return { year: nextDate.getFullYear(), month: nextDate.getMonth() };
    });
  };

  const jumpToCurrentAttendanceMonth = () => {
    playClick();
    hapticImpactLight();
    const now = new Date();
    setAttendanceCursor({ year: now.getFullYear(), month: now.getMonth() });
  };

  const attendanceMonthDays = new Date(
    attendanceCursor.year,
    attendanceCursor.month + 1,
    0
  ).getDate();
  const attendanceFirstWeekday = new Date(
    attendanceCursor.year,
    attendanceCursor.month,
    1
  ).getDay();
  const attendanceMonthPrefix = `${attendanceCursor.year}-${String(
    attendanceCursor.month + 1
  ).padStart(2, "0")}`;
  const attendanceMonthLabel = new Date(
    attendanceCursor.year,
    attendanceCursor.month,
    1
  ).toLocaleDateString("ar-EG", { month: "long", year: "numeric" });

  const handlePrintPayroll = async (
    mode: "employee" | "team" | "archiveRecord",
    archiveRecord?: PayrollRecord
  ) => {
    playClick();
    const appName = settings.appName || "أندرو";
    const blackLogo = await convertLogoToBlackDataUrl(
      settings.logo || "./logo.png"
    );

    let result: { title: string; html: string };
    if (mode === "archiveRecord" && selectedEmployee && archiveRecord) {
      result = buildArchivedPayrollReceiptHtml({
        employee: selectedEmployee,
        record: archiveRecord,
        appName,
        blackLogo,
        numStyle,
      });
    } else if (mode === "employee" && selectedEmployee) {
      result = buildEmployeeStatementHtml({
        employee: selectedEmployee,
        completedOrders: employeeStats?.completedOrders || 0,
        appName,
        blackLogo,
        numStyle,
      });
    } else {
      result = buildTeamPayrollHtml({
        employees: visibleEmployees,
        teamSummary,
        activeOrderCountsByEmp,
        appName,
        blackLogo,
        numStyle,
      });
    }

    setPrintPreview({ isOpen: true, title: result.title, html: result.html });
  };

  const handleExportCsv = async () => {
    if (isExporting) return;
    setIsExporting(true);
    playClick();
    try {
      const csvContent = buildEmployeesCsv(visibleEmployees, todayYmd);
      const fileName = `employees-payroll-${todayYmd}.csv`;

      if (isElectron()) {
        const ipc = getIpcRenderer();
        if (ipc) {
          const savedPath = await ipc.invoke("save-file-disk", {
            data: csvContent,
            name: fileName,
            extensions: ["csv"],
            description: "ملف جدول رواتب CSV",
          });
          if (savedPath) {
            playSuccess();
            showDialog({
              title: "تم التصدير بنجاح",
              message: `تم حفظ كشف رواتب الموظفين في:\n${savedPath}`,
              variant: "success",
            });
          }
          return;
        }
      }

      if (Capacitor.isNativePlatform()) {
        await Filesystem.writeFile({
          path: fileName,
          data: csvContent,
          directory: Directory.Cache,
          encoding: Encoding.UTF8,
        });
        const { uri } = await Filesystem.getUri({
          path: fileName,
          directory: Directory.Cache,
        });
        playSuccess();
        await Share.share({
          title: "مسير رواتب الموظفين",
          url: uri,
          dialogTitle: "مشاركة أو حفظ ملف الرواتب",
        });
        return;
      }

      const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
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
        title: "تم التصدير بنجاح",
        message: "تم تحميل ملف جدول رواتب الموظفين (CSV).",
        variant: "success",
      });
    } catch (e: any) {
      if (e?.name === "AbortError" || e?.message?.includes("cancel")) return;
      showDialog({
        title: "تعذر التصدير",
        message: "حدث خطأ أثناء تصدير بيانات الموظفين.",
        variant: "danger",
      });
    } finally {
      setIsExporting(false);
    }
  };

  const isSelectedAbsentToday = Boolean(
    selectedEmployee && (selectedEmployee.absenceDates || []).includes(todayYmd)
  );

  const filteredTransactions = selectedEmployee
    ? (selectedEmployee.transactions || []).filter(
        (t) => transFilter === "all" || t.type === transFilter
      )
    : [];

  return (
    <div
      className="fixed inset-0 bg-black/75 backdrop-blur-sm flex items-center justify-center z-[80] md:p-6 animate-fade-in"
      onClick={onClose}
    >
      <div
        className="bg-white dark:bg-slate-900 w-full h-full md:h-[88vh] md:max-w-6xl md:rounded-3xl shadow-2xl overflow-hidden flex flex-col relative border border-slate-200/80 dark:border-slate-800"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Main Header - Hidden on mobile if in sub-view */}
        <div
          className={`bg-slate-900 p-4 pt-[calc(1rem+env(safe-area-inset-top))] md:pt-4 justify-between items-center text-white shrink-0 border-b border-slate-800 z-20 gap-3 ${
            isMobileViewDetails || isAddingNew ? "hidden md:flex" : "flex"
          }`}
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="bg-slate-800 p-2.5 rounded-xl text-amber-400 border border-slate-700 shrink-0">
              <Briefcase size={22} />
            </div>
            <div className="min-w-0">
              <h2 className="font-bold text-base md:text-lg truncate">
                إدارة الموظفين والرواتب
              </h2>
              <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-400 tabular-nums">
                <span>{fmtNum(teamSummary.count)} موظف</span>
                <span aria-hidden="true">·</span>
                <span className="text-amber-300 font-bold">
                  صافي مستحق: {maskMoney(teamSummary.totalNet)}
                </span>
                {teamSummary.absentTodayCount > 0 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="text-rose-400 font-bold">
                      غياب اليوم: {fmtNum(teamSummary.absentTodayCount)}
                    </span>
                  </>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setPrivacyHidden((p) => !p)}
              title={privacyHidden ? "إظهار الأرقام المالية" : "وضع الخصوصية"}
              aria-label={privacyHidden ? "إظهار الأرقام المالية" : "إخفاء الأرقام المالية"}
              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white border border-slate-700 transition"
            >
              {privacyHidden ? <EyeOff size={18} /> : <Eye size={18} />}
            </button>
            <button
              type="button"
              onClick={() => void handlePrintPayroll("team")}
              title="طباعة كشف رواتب الفريق A4"
              className="min-h-[44px] px-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-bold flex items-center gap-1.5 transition whitespace-nowrap shrink-0"
            >
              <Printer size={16} />
              <span className="hidden sm:inline">طباعة الكشف</span>
            </button>
            <button
              type="button"
              onClick={() => void handleExportCsv()}
              disabled={isExporting || visibleEmployees.length === 0}
              title="تصدير CSV"
              className="min-h-[44px] px-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-bold flex items-center gap-1.5 transition disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Download size={16} />
              <span className="hidden lg:inline">CSV</span>
            </button>
            {onOpenCalendar && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenCalendar();
                }}
                title="تقويم العمل والغياب"
                className="hidden sm:flex min-h-[44px] px-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-bold items-center gap-1.5 transition whitespace-nowrap shrink-0"
              >
                <CalendarDays size={15} />
                <span className="hidden lg:inline">التقويم</span>
              </button>
            )}
            {onOpenStats && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenStats();
                }}
                title="مركز التقارير الموحد"
                className="hidden sm:flex min-h-[44px] px-3 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/30 text-xs font-bold items-center gap-1.5 transition whitespace-nowrap shrink-0"
              >
                <BarChart3 size={15} />
                <span className="hidden lg:inline">التقارير</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="إغلاق"
              className="min-h-[44px] min-w-[44px] hover:bg-white/10 rounded-full transition text-slate-300 hover:text-white flex items-center justify-center"
            >
              <X size={22} />
            </button>
          </div>
        </div>

        <div className="flex-1 flex overflow-hidden relative">
          {/* LEFT PANEL: EMPLOYEES LIST */}
          <div
            className={`w-full md:w-[34%] bg-slate-50 dark:bg-slate-950 border-l border-slate-200 dark:border-slate-800 flex flex-col transition-transform duration-300 absolute md:relative inset-0 z-10 md:z-0 ${
              isMobileViewDetails || isAddingNew
                ? "-translate-x-full md:translate-x-0"
                : "translate-x-0"
            }`}
          >
            <div className="p-3.5 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-2.5">
              <div className="flex gap-2">
                <div className="relative flex-1 group">
                  <Search
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 group-focus-within:text-amber-500 transition-colors pointer-events-none"
                    size={17}
                  />
                  <input
                    ref={searchInputRef}
                    type="text"
                    placeholder="بحث بالاسم أو الهاتف..."
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    className="w-full min-h-[44px] pr-10 pl-9 py-2 bg-slate-100 dark:bg-slate-800 border border-transparent focus:border-amber-500 rounded-xl outline-none text-slate-800 dark:text-white text-sm font-bold transition-all"
                  />
                  {search && (
                    <button
                      type="button"
                      onClick={() => {
                        setSearch("");
                        searchInputRef.current?.focus();
                      }}
                      aria-label="مسح البحث"
                      className="absolute left-2 top-1/2 -translate-y-1/2 p-1 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                    >
                      <X size={15} />
                    </button>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    playClick();
                    setIsAddingNew(true);
                  }}
                  title="إضافة موظف جديد"
                  className="min-h-[44px] px-3.5 bg-amber-600 hover:bg-amber-700 text-white rounded-xl transition font-bold text-xs flex items-center gap-1.5 shrink-0 whitespace-nowrap"
                >
                  <UserPlus size={18} />
                  <span className="hidden sm:inline md:hidden lg:inline">
                    موظف جديد
                  </span>
                </button>
              </div>

              <div className="flex items-center justify-between gap-2">
                <SwipeableEmpStrip className="flex items-center gap-1.5 flex-1">
                  {[
                    { id: "all", label: `الكل (${fmtNum(visibleEmployees.length)})` },
                    { id: "active_orders", label: "لديهم أعمال جارية" },
                    {
                      id: "absent_today",
                      label: `غياب اليوم (${fmtNum(teamSummary.absentTodayCount)})`,
                    },
                    { id: "with_balance", label: "لهم مستحقات" },
                  ].map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => {
                        playClick();
                        setListFilter(f.id as EmployeeListFilter);
                      }}
                      className={`min-h-[38px] shrink-0 px-3 py-1.5 rounded-xl text-xs font-bold border transition whitespace-nowrap ${
                        listFilter === f.id
                          ? "bg-amber-50 dark:bg-amber-900/20 text-amber-700 dark:text-amber-300 border-amber-300 dark:border-amber-700"
                          : "bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700"
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </SwipeableEmpStrip>

                <div className="relative shrink-0">
                  <ArrowUpDown
                    size={13}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
                  />
                  <select
                    value={sortMode}
                    onChange={(e) => setSortMode(e.target.value as EmployeeSortMode)}
                    aria-label="ترتيب الموظفين"
                    className="min-h-[38px] pr-7 pl-2 py-1 text-[11px] font-bold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 rounded-xl outline-none cursor-pointer"
                  >
                    <option value="default">الترتيب الافتراضي</option>
                    <option value="net_desc">الأعلى مستحقاً</option>
                    <option value="active_orders_desc">الأكثر أعمالاً</option>
                    <option value="name_asc">أبجدياً</option>
                  </select>
                </div>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-2.5 space-y-2 custom-scrollbar pb-[calc(1rem+env(safe-area-inset-bottom))]">
              {filteredEmployees.map((emp) => {
                const stats = calculateEmployeeFinancialStats(emp);
                const ordInfo = activeOrderCountsByEmp.get(emp.id) || {
                  total: 0,
                  active: 0,
                };
                const isAbsentToday = (emp.absenceDates || []).includes(
                  todayYmd
                );
                const isSelected = selectedEmployeeId === emp.id;

                return (
                  <button
                    key={emp.id}
                    type="button"
                    onClick={() => {
                      playClick();
                      setSelectedEmployeeId(emp.id);
                      setIsAddingNew(false);
                      setIsMobileViewDetails(true);
                    }}
                    className={`w-full text-right p-3.5 rounded-xl transition-all border ${
                      isSelected
                        ? "bg-white dark:bg-slate-800 border-amber-500 ring-1 ring-amber-500/25 shadow-sm"
                        : "bg-white dark:bg-slate-900 border-slate-200/80 dark:border-slate-800 hover:border-amber-300 dark:hover:border-slate-700"
                    }`}
                  >
                    <div className="flex justify-between items-center gap-2 mb-1.5">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div
                          className={`w-9 h-9 rounded-xl flex items-center justify-center text-sm font-black shrink-0 ${
                            isSelected
                              ? "bg-amber-500 text-white"
                              : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300"
                          }`}
                        >
                          {emp.name.charAt(0)}
                        </div>
                        <div className="min-w-0">
                          <div className="font-bold text-sm text-slate-800 dark:text-white truncate">
                            {emp.name}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums truncate">
                            {emp.phone || "بدون هاتف"}
                            {ordInfo.active > 0
                              ? ` · ${fmtNum(ordInfo.active)} طلب جاري`
                              : ""}
                          </div>
                        </div>
                      </div>
                      <div className="text-left shrink-0">
                        <div className="text-sm font-black text-amber-600 dark:text-amber-400 tabular-nums">
                          {maskMoney(stats.netSalary, false)}
                        </div>
                        <div className="text-[10px] text-slate-400">
                          {privacyHidden ? "" : "ج.م صافي"}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center justify-between text-[11px] font-bold pt-1.5 border-t border-slate-100 dark:border-slate-800 tabular-nums">
                      <div className="flex items-center gap-2">
                        <span className="text-rose-600 dark:text-rose-400 flex items-center gap-0.5">
                          <TrendingDown size={11} />{" "}
                          {maskMoney(stats.totalDeductions, false)}
                        </span>
                        <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
                          ·
                        </span>
                        <span className="text-emerald-600 dark:text-emerald-400 flex items-center gap-0.5">
                          <TrendingUp size={11} /> +
                          {maskMoney(stats.totalAdditions, false)}
                        </span>
                      </div>
                      <span
                        className={
                          isAbsentToday
                            ? "text-rose-600 dark:text-rose-400"
                            : "text-slate-400"
                        }
                      >
                        {isAbsentToday
                          ? "غائب اليوم"
                          : `غياب: ${fmtNum((emp.absenceDates || []).length)}`}
                      </span>
                    </div>
                  </button>
                );
              })}

              {filteredEmployees.length === 0 && (
                <div className="flex flex-col items-center justify-center py-16 text-slate-400 dark:text-slate-600">
                  <div className="w-20 h-20 bg-slate-100 dark:bg-slate-800 rounded-full flex items-center justify-center mb-4">
                    <UserX size={36} className="opacity-40" strokeWidth={1.5} />
                  </div>
                  <h3 className="font-bold text-base mb-1 text-slate-600 dark:text-slate-300">
                    لا يوجد موظفون مطابقون
                  </h3>
                  <p className="text-xs opacity-75 text-center max-w-[220px] leading-relaxed">
                    أضف موظفاً جديداً أو غيّر كلمة البحث والفلاتر لعرض فريق العمل.
                  </p>
                </div>
              )}
            </div>
          </div>

          {/* RIGHT PANEL */}
          <div
            className={`w-full md:w-[66%] bg-white dark:bg-slate-900 flex flex-col absolute md:relative inset-0 z-20 md:z-0 transition-transform duration-300 ${
              isMobileViewDetails || isAddingNew
                ? "translate-x-0"
                : "translate-x-full md:translate-x-0"
            }`}
          >
            {/* Add New Employee View */}
            {isAddingNew && (
              <div className="flex flex-col h-full animate-fade-in bg-white dark:bg-slate-900">
                <div className="p-4 pt-[calc(1rem+env(safe-area-inset-top))] md:pt-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => setIsAddingNew(false)}
                      aria-label="رجوع"
                      className="min-h-[44px] min-w-[44px] flex items-center justify-center bg-slate-100 dark:bg-slate-800 rounded-xl text-slate-600 dark:text-slate-300"
                    >
                      <ArrowRight size={20} />
                    </button>
                    <h3 className="font-bold text-lg text-slate-800 dark:text-white">
                      إضافة موظف جديد
                    </h3>
                  </div>
                </div>
                <div className="p-6 md:p-10 flex-1 overflow-y-auto pb-[calc(1.5rem+env(safe-area-inset-bottom))]">
                  <form
                    onSubmit={handleAddEmployee}
                    className="max-w-md mx-auto space-y-5"
                  >
                    <div>
                      <label className="block text-xs font-bold text-slate-500 dark:text-slate-400 mb-2">
                        اسم الموظف
                      </label>
                      <input
                        type="text"
                        required
                        value={newEmployeeName}
                        onChange={(e) => setNewEmployeeName(e.target.value)}
                        className="w-full min-h-[48px] p-3.5 bg-slate-50 dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 focus:border-amber-500 outline-none font-bold text-base text-slate-800 dark:text-white"
                        placeholder="الاسم الكامل"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-500 dark:text-slate-400 mb-2">
                        رقم الهاتف
                      </label>
                      <input
                        type="tel"
                        dir="ltr"
                        value={newEmployeePhone}
                        onChange={(e) => setNewEmployeePhone(e.target.value)}
                        className="w-full min-h-[48px] p-3.5 bg-slate-50 dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 focus:border-amber-500 outline-none font-mono text-base text-slate-800 dark:text-white text-right"
                        placeholder="01xxxxxxxxx"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-500 dark:text-slate-400 mb-2">
                        الراتب الأساسي الشهري
                      </label>
                      <div className="relative">
                        <input
                          type="number"
                          min="0"
                          step="any"
                          required
                          value={newEmployeeSalary}
                          onChange={(e) => setNewEmployeeSalary(e.target.value)}
                          className="w-full min-h-[48px] p-3.5 pl-12 bg-slate-50 dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 focus:border-amber-500 outline-none font-bold text-lg text-slate-800 dark:text-white tabular-nums"
                          placeholder="0"
                        />
                        <span className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400 font-bold text-xs">
                          ج.م
                        </span>
                      </div>
                    </div>
                    <div className="flex gap-3 pt-4">
                      <button
                        type="button"
                        onClick={() => setIsAddingNew(false)}
                        className="flex-1 min-h-[48px] py-3 bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 rounded-xl font-bold"
                      >
                        إلغاء
                      </button>
                      <button
                        type="submit"
                        className="flex-[2] min-h-[48px] py-3 bg-amber-600 hover:bg-amber-700 text-white rounded-xl font-bold transition"
                      >
                        حفظ الموظف
                      </button>
                    </div>
                  </form>
                </div>
              </div>
            )}

            {/* Selected Employee Details View */}
            {!isAddingNew && selectedEmployee && selectedFinancialStats && (
              <div className="flex flex-col h-full bg-slate-50 dark:bg-slate-900">
                <div className="md:hidden bg-slate-900 p-3 pt-[calc(0.75rem+env(safe-area-inset-top))] border-b border-slate-800 flex items-center justify-between gap-2 shrink-0 z-30 text-white">
                  <div className="flex items-center gap-2 min-w-0">
                    <button
                      type="button"
                      onClick={() => setIsMobileViewDetails(false)}
                      aria-label="رجوع للقائمة"
                      className="min-h-[44px] min-w-[44px] flex items-center justify-center bg-white/10 rounded-xl text-white shrink-0"
                    >
                      <ArrowRight size={20} />
                    </button>
                    <span className="font-bold truncate">
                      {selectedEmployee.name}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => toggleAbsenceDate(todayYmd)}
                      className={`min-h-[44px] px-2.5 rounded-xl text-xs font-bold flex items-center gap-1 whitespace-nowrap ${
                        isSelectedAbsentToday
                          ? "bg-rose-500/20 text-rose-200 border border-rose-500/40"
                          : "bg-slate-800 text-slate-200"
                      }`}
                    >
                      <Calendar size={14} />
                      <span>{isSelectedAbsentToday ? "غائب اليوم" : "غياب اليوم"}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handlePrintPayroll("employee")}
                      className="min-h-[44px] px-3 rounded-xl bg-slate-800 text-slate-200 text-xs font-bold flex items-center gap-1 whitespace-nowrap"
                    >
                      <Printer size={16} /> كشف
                    </button>
                  </div>
                </div>

                <div className="flex-1 overflow-y-auto custom-scrollbar pb-[calc(1rem+env(safe-area-inset-bottom))]">
                  {/* Profile Header */}
                  <div className="relative bg-white dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700 overflow-hidden">
                    <div className="h-24 bg-gradient-to-l from-slate-900 via-slate-800 to-slate-900 relative flex items-start justify-end p-3">
                      <div className="flex flex-wrap items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => toggleAbsenceDate(todayYmd)}
                          title="تسجيل أو إلغاء غياب اليوم"
                          className={`hidden md:flex min-h-[38px] px-3 rounded-xl text-xs font-bold items-center gap-1.5 transition whitespace-nowrap ${
                            isSelectedAbsentToday
                              ? "bg-rose-500/25 hover:bg-rose-500/35 text-rose-200 border border-rose-400/40"
                              : "bg-white/10 hover:bg-white/20 text-white"
                          }`}
                        >
                          <Calendar size={14} />
                          <span>{isSelectedAbsentToday ? "غائب اليوم" : "تسجيل غياب اليوم"}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            void copyWithFeedback(
                              buildEmployeeSummaryText(
                                selectedEmployee,
                                selectedFinancialStats,
                                settings.appName || "المشغل",
                                numStyle
                              ),
                              `summary-${selectedEmployee.id}`
                            )
                          }
                          title="نسخ ملخص حساب الموظف"
                          className="min-h-[38px] px-3 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-bold flex items-center gap-1.5 transition whitespace-nowrap"
                        >
                          {copiedId === `summary-${selectedEmployee.id}` ? (
                            <Check size={14} className="text-emerald-400" />
                          ) : (
                            <Copy size={14} />
                          )}
                          <span className="hidden sm:inline">
                            {copiedId === `summary-${selectedEmployee.id}`
                              ? "تم النسخ"
                              : "نسخ الملخص"}
                          </span>
                        </button>
                        {selectedEmployee.phone && (
                          <>
                            <button
                              type="button"
                              onClick={() =>
                                void openExternalUrl(
                                  `tel:${selectedEmployee.phone}`
                                )
                              }
                              title="اتصال هاتفي"
                              className="min-h-[38px] px-3 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-bold flex items-center gap-1.5 transition whitespace-nowrap"
                            >
                              <Phone size={14} />
                              <span className="hidden sm:inline">اتصال</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                const waPhone = normalizePhoneForWa(
                                  selectedEmployee.phone
                                );
                                const msg = buildEmployeeSummaryText(
                                  selectedEmployee,
                                  selectedFinancialStats,
                                  settings.appName || "المشغل",
                                  numStyle
                                );
                                if (waPhone) {
                                  void openExternalUrl(
                                    `https://wa.me/${waPhone}?text=${encodeURIComponent(
                                      msg
                                    )}`
                                  );
                                }
                              }}
                              title="إرسال بيان الراتب واتساب"
                              className="min-h-[38px] px-3 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 border border-emerald-500/30 text-xs font-bold flex items-center gap-1.5 transition whitespace-nowrap"
                            >
                              <MessageCircle size={14} />
                              <span className="hidden sm:inline">واتساب</span>
                            </button>
                          </>
                        )}
                        <button
                          type="button"
                          onClick={() => void handlePrintPayroll("employee")}
                          className="hidden md:flex min-h-[38px] px-3 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-bold items-center gap-1.5 transition whitespace-nowrap"
                        >
                          <Printer size={14} />
                          <span>طباعة كشف الموظف</span>
                        </button>
                      </div>
                    </div>

                    <div className="px-5 pb-5 relative">
                      <div className="flex flex-col md:flex-row items-center md:items-end gap-4 -mt-9">
                        <div className="w-20 h-20 rounded-2xl bg-amber-500 flex items-center justify-center text-3xl text-white font-black shadow-lg border-4 border-white dark:border-slate-800 relative z-10 shrink-0">
                          {selectedEmployee.name.charAt(0)}
                        </div>
                        <div className="flex-1 text-center md:text-right w-full md:w-auto min-w-0">
                          <input
                            value={editName}
                            onChange={(e) => setEditName(e.target.value)}
                            onKeyDown={handleEditKeyDown}
                            aria-label="اسم الموظف"
                            className="bg-transparent border-b-2 border-transparent hover:border-amber-200 focus:border-amber-500 w-full text-xl md:text-2xl font-black outline-none transition text-slate-800 dark:text-white text-center md:text-right"
                          />
                          <div className="flex flex-wrap items-center justify-center md:justify-start gap-2 mt-1 text-slate-500 dark:text-slate-400">
                            <Phone size={13} />
                            <input
                              value={editPhone}
                              onChange={(e) => setEditPhone(e.target.value)}
                              onKeyDown={handleEditKeyDown}
                              aria-label="رقم هاتف الموظف"
                              className="bg-transparent border-b border-transparent hover:border-slate-300 focus:border-amber-500 w-36 text-sm font-mono outline-none text-center md:text-right text-slate-700 dark:text-slate-200"
                              placeholder="رقم الهاتف"
                            />
                            {selectedEmployee.phone && (
                              <button
                                type="button"
                                onClick={() =>
                                  void copyWithFeedback(
                                    selectedEmployee.phone || "",
                                    `phone-${selectedEmployee.id}`
                                  )
                                }
                                title="نسخ رقم الهاتف"
                                className="text-slate-400 hover:text-amber-500 transition p-1"
                              >
                                {copiedId === `phone-${selectedEmployee.id}` ? (
                                  <Check size={13} className="text-emerald-500" />
                                ) : (
                                  <Copy size={13} />
                                )}
                              </button>
                            )}
                            {selectedEmployee.joinDate && (
                              <span className="text-xs text-slate-400 tabular-nums">
                                · انضم:{" "}
                                {formatDigits(
                                  new Date(
                                    selectedEmployee.joinDate
                                  ).toLocaleDateString("ar-EG"),
                                  numStyle
                                )}
                              </span>
                            )}
                          </div>
                          {hasUnsavedEmployeeChanges && (
                            <div className="mt-2 flex items-center justify-center md:justify-start gap-2">
                              <button
                                type="button"
                                onClick={handleSaveSettings}
                                className="min-h-[38px] text-xs bg-amber-600 hover:bg-amber-700 text-white px-4 py-1.5 rounded-xl font-bold inline-flex items-center gap-1.5 transition"
                              >
                                <Save size={14} /> حفظ تعديلات الموظف
                              </button>
                              <button
                                type="button"
                                onClick={handleResetEmployeeEdits}
                                className="min-h-[38px] text-xs bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-200 px-3 py-1.5 rounded-xl font-bold transition"
                              >
                                تراجع
                              </button>
                            </div>
                          )}
                        </div>

                        <div className="flex items-center gap-2 bg-slate-50 dark:bg-slate-900 p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 min-w-[165px]">
                          <div className="p-2 bg-emerald-100 dark:bg-emerald-900/30 text-emerald-600 dark:text-emerald-400 rounded-lg">
                            <DollarSign size={16} />
                          </div>
                          <div className="min-w-0">
                            <span className="text-[10px] text-slate-500 dark:text-slate-400 font-bold block">
                              الراتب الأساسي
                            </span>
                            {privacyHidden ? (
                              <button
                                type="button"
                                onClick={() => setPrivacyHidden(false)}
                                className="font-black text-base text-slate-700 dark:text-slate-200 tabular-nums flex items-center gap-1.5"
                                title="اضغط لإظهار وتعديل الراتب"
                              >
                                <span>••••</span>
                                <Eye size={13} className="text-slate-400" />
                              </button>
                            ) : (
                              <input
                                type="number"
                                min="0"
                                step="any"
                                value={editSalary}
                                onChange={(e) => setEditSalary(e.target.value)}
                                onKeyDown={handleEditKeyDown}
                                aria-label="الراتب الأساسي"
                                className="bg-transparent w-24 font-black text-base outline-none text-slate-800 dark:text-white tabular-nums"
                              />
                            )}
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Quick Stats Grid */}
                  <div className="grid grid-cols-3 gap-3 p-4">
                    <div className="bg-white dark:bg-slate-800 p-3.5 rounded-xl border border-slate-200 dark:border-slate-700 text-center">
                      <div className="text-xs text-rose-600 dark:text-rose-400 font-bold mb-1 flex items-center justify-center gap-1">
                        <TrendingDown size={13} /> السحب والخصم
                      </div>
                      <div className="text-lg font-black text-slate-800 dark:text-white tabular-nums">
                        {maskMoney(selectedFinancialStats.totalDeductions, false)}
                      </div>
                    </div>
                    <div className="bg-white dark:bg-slate-800 p-3.5 rounded-xl border border-slate-200 dark:border-slate-700 text-center">
                      <div className="text-xs text-emerald-600 dark:text-emerald-400 font-bold mb-1 flex items-center justify-center gap-1">
                        <TrendingUp size={13} /> إضافي وعمولات
                      </div>
                      <div className="text-lg font-black text-slate-800 dark:text-white tabular-nums">
                        {privacyHidden
                          ? "••••"
                          : `+${fmtNum(selectedFinancialStats.totalAdditions)}`}
                      </div>
                    </div>
                    <div className="bg-amber-50 dark:bg-amber-900/15 p-3.5 rounded-xl border border-amber-200 dark:border-amber-800/40 text-center">
                      <div className="text-xs text-amber-700 dark:text-amber-300 font-bold mb-1">
                        الصافي المستحق
                      </div>
                      <div className="text-xl font-black text-amber-600 dark:text-amber-400 tabular-nums">
                        {maskMoney(selectedFinancialStats.netSalary)}
                      </div>
                    </div>
                  </div>

                  {/* Sticky Tablet Touch-Scroll Tabs */}
                  <div className="sticky top-0 z-20 bg-slate-50 dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800">
                    <SwipeableEmpStrip className="flex px-4 gap-2 pt-2">
                      {[
                        {
                          id: "financial",
                          label: `المالية (${fmtNum(
                            (selectedEmployee.transactions || []).length
                          )})`,
                          icon: Wallet,
                        },
                        {
                          id: "production",
                          label: `الإنتاجية (${fmtNum(
                            employeeStats?.totalOrders || 0
                          )})`,
                          icon: Scissors,
                        },
                        {
                          id: "attendance",
                          label: `الحضور (${fmtNum(
                            (selectedEmployee.absenceDates || []).length
                          )} غياب)`,
                          icon: Calendar,
                        },
                        {
                          id: "archive",
                          label: `الأرشيف (${fmtNum(
                            (selectedEmployee.payrollHistory || []).length
                          )})`,
                          icon: Archive,
                        },
                      ].map((tab) => (
                        <button
                          key={tab.id}
                          type="button"
                          onClick={() => {
                            playClick();
                            setDetailsTab(tab.id as any);
                          }}
                          className={`min-h-[44px] shrink-0 py-2.5 px-4 text-xs font-bold transition rounded-t-xl flex items-center gap-2 border-b-2 whitespace-nowrap ${
                            detailsTab === tab.id
                              ? "border-amber-500 text-amber-600 dark:text-amber-400 bg-white dark:bg-slate-800"
                              : "border-transparent text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                          }`}
                        >
                          <tab.icon size={15} /> {tab.label}
                        </button>
                      ))}
                    </SwipeableEmpStrip>
                  </div>

                  {/* Tab Content */}
                  <div className="p-4 md:p-6 bg-slate-50/50 dark:bg-slate-900 min-h-[320px]">
                    {/* TAB 1: FINANCIAL */}
                    {detailsTab === "financial" && (
                      <div className="space-y-6 max-w-2xl mx-auto animate-fade-in">
                        <div className="bg-white dark:bg-slate-800 p-5 rounded-2xl border border-slate-200 dark:border-slate-700 space-y-4">
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-bold text-slate-500 dark:text-slate-400">
                              إضافة حركة مالية (تُحسب تلقائياً بالخزينة والتقارير الموحدة)
                            </span>
                          </div>
                          <SwipeableEmpStrip className="flex gap-1.5 bg-slate-100 dark:bg-slate-900 p-1 rounded-xl">
                            {(
                              [
                                "withdrawal",
                                "penalty",
                                "bonus",
                                "commission",
                              ] as TransactionType[]
                            ).map((typeId) => {
                              const meta = TRANSACTION_META[typeId];
                              return (
                                <button
                                  key={typeId}
                                  type="button"
                                  onClick={() => setTransType(typeId)}
                                  className={`min-h-[44px] flex-1 shrink-0 px-3 py-2 rounded-lg text-xs font-bold transition whitespace-nowrap ${
                                    transType === typeId
                                      ? `bg-white dark:bg-slate-800 shadow-sm ${meta.iconColor}`
                                      : "text-slate-500 dark:text-slate-400"
                                  }`}
                                >
                                  {meta.label}
                                </button>
                              );
                            })}
                          </SwipeableEmpStrip>

                          <form
                            onSubmit={handleAddTransaction}
                            className="space-y-3"
                          >
                            <div className="flex flex-col sm:flex-row gap-3">
                              <div className="sm:w-1/3 relative">
                                <input
                                  type="number"
                                  min="0.01"
                                  step="any"
                                  required
                                  value={transAmount}
                                  onChange={(e) =>
                                    setTransAmount(e.target.value)
                                  }
                                  className="w-full min-h-[46px] p-3 pl-10 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 outline-none font-bold text-center text-slate-800 dark:text-white focus:border-amber-500 tabular-nums"
                                  placeholder="المبلغ"
                                />
                                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-400">
                                  ج.م
                                </span>
                              </div>
                              <div className="flex-1">
                                <input
                                  type="text"
                                  value={transNote}
                                  onChange={(e) => setTransNote(e.target.value)}
                                  className="w-full min-h-[46px] p-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 outline-none text-sm text-slate-800 dark:text-white focus:border-amber-500 transition"
                                  placeholder="السبب أو الملاحظة (اختياري)..."
                                />
                              </div>
                            </div>
                            <button
                              type="submit"
                              className="w-full min-h-[46px] py-3 bg-amber-600 hover:bg-amber-700 text-white rounded-xl transition font-bold flex items-center justify-center gap-2 text-sm"
                            >
                              <Plus size={18} /> تسجيل{" "}
                              {TRANSACTION_META[transType].label}
                            </button>
                          </form>
                        </div>

                        <div>
                          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                            <h4 className="text-xs font-bold text-slate-500 dark:text-slate-400">
                              سجل حركات الدورة الحالية (
                              {fmtNum(filteredTransactions.length)})
                            </h4>
                            <SwipeableEmpStrip className="flex gap-1">
                              {[
                                { id: "all", l: "الكل" },
                                { id: "withdrawal", l: "سلف" },
                                { id: "penalty", l: "خصم" },
                                { id: "bonus", l: "مكافأة" },
                                { id: "commission", l: "عمولة" },
                              ].map((f) => (
                                <button
                                  key={f.id}
                                  type="button"
                                  onClick={() => setTransFilter(f.id as any)}
                                  className={`min-h-[36px] px-2.5 py-1 rounded-lg text-[11px] font-bold border transition whitespace-nowrap ${
                                    transFilter === f.id
                                      ? "bg-amber-50 dark:bg-amber-900/20 text-amber-700 dark:text-amber-300 border-amber-300 dark:border-amber-700"
                                      : "bg-white dark:bg-slate-800 text-slate-500 dark:text-slate-400 border-slate-200 dark:border-slate-700"
                                  }`}
                                >
                                  {f.l}
                                </button>
                              ))}
                            </SwipeableEmpStrip>
                          </div>

                          <div className="space-y-2">
                            {filteredTransactions.map((t) => {
                              const meta = TRANSACTION_META[t.type];
                              return (
                                <div
                                  key={t.id}
                                  className="bg-white dark:bg-slate-800 p-3.5 rounded-xl border border-slate-200 dark:border-slate-700 flex justify-between items-center gap-3"
                                >
                                  <div className="flex items-center gap-3 min-w-0">
                                    <div
                                      className={`p-2.5 rounded-xl shrink-0 ${meta.chipClass}`}
                                    >
                                      {t.type === "withdrawal" ? (
                                        <Wallet size={17} />
                                      ) : t.type === "penalty" ? (
                                        <AlertCircle size={17} />
                                      ) : t.type === "bonus" ? (
                                        <Star size={17} />
                                      ) : (
                                        <DollarSign size={17} />
                                      )}
                                    </div>
                                    <div className="min-w-0">
                                      <div className="font-bold text-sm text-slate-800 dark:text-white tabular-nums">
                                        {meta.isAddition ? "+" : "-"}
                                        {maskMoney(t.amount)}
                                      </div>
                                      <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate tabular-nums">
                                        {meta.label} ·{" "}
                                        {t.note || "بدون ملاحظات"} ·{" "}
                                        {formatDigits(
                                          new Date(t.date).toLocaleDateString(
                                            "ar-EG"
                                          ),
                                          numStyle
                                        )}
                                      </div>
                                    </div>
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setDeleteModal({
                                        isOpen: true,
                                        type: "transaction",
                                        id: t.id,
                                      })
                                    }
                                    aria-label="حذف المعاملة"
                                    className="min-h-[44px] min-w-[44px] flex items-center justify-center text-slate-400 hover:text-rose-500 rounded-xl hover:bg-rose-50 dark:hover:bg-rose-900/20 transition shrink-0"
                                  >
                                    <Trash2 size={16} />
                                  </button>
                                </div>
                              );
                            })}
                            {filteredTransactions.length === 0 && (
                              <div className="flex flex-col items-center justify-center py-8 text-slate-400 dark:text-slate-500 bg-white dark:bg-slate-800 rounded-2xl border border-dashed border-slate-200 dark:border-slate-700">
                                <Wallet
                                  size={28}
                                  className="opacity-40 mb-2"
                                  strokeWidth={1.5}
                                />
                                <span className="text-xs font-bold">
                                  لا توجد معاملات مطابقة في الدورة الحالية
                                </span>
                              </div>
                            )}
                          </div>
                        </div>

                        <div className="pt-2 flex flex-col sm:flex-row gap-3">
                          <button
                            type="button"
                            onClick={() =>
                              setDeleteModal({
                                isOpen: true,
                                type: "closeMonth",
                                id: selectedEmployee.id,
                              })
                            }
                            className="flex-1 min-h-[48px] py-3 bg-slate-800 hover:bg-slate-700 text-white rounded-xl font-bold text-sm flex items-center justify-center gap-2 transition"
                          >
                            <RefreshCcw size={17} /> إغلاق الشهر وترحيل الراتب
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setDeleteModal({
                                isOpen: true,
                                type: "employee",
                                id: selectedEmployee.id,
                              })
                            }
                            className="min-h-[48px] px-5 py-3 text-rose-600 dark:text-rose-400 border border-rose-200 dark:border-rose-900/40 hover:bg-rose-50 dark:hover:bg-rose-900/20 rounded-xl font-bold text-sm flex items-center justify-center gap-2 transition"
                          >
                            <Trash2 size={16} /> حذف الموظف
                          </button>
                        </div>
                      </div>
                    )}

                    {/* TAB 2: PRODUCTION */}
                    {detailsTab === "production" && employeeStats && (
                      <div className="space-y-6 max-w-2xl mx-auto animate-fade-in">
                        <div className="grid grid-cols-3 gap-3">
                          <div className="bg-white dark:bg-slate-800 p-4 rounded-2xl border border-slate-200 dark:border-slate-700 text-center">
                            <Award
                              size={24}
                              className="text-amber-500 mx-auto mb-1.5"
                            />
                            <div className="text-2xl font-black text-slate-800 dark:text-white tabular-nums">
                              {fmtNum(employeeStats.completedOrders)}
                            </div>
                            <div className="text-xs text-slate-500 dark:text-slate-400 font-bold mt-0.5">
                              طلبات منجزة
                            </div>
                          </div>
                          <div className="bg-white dark:bg-slate-800 p-4 rounded-2xl border border-slate-200 dark:border-slate-700 text-center">
                            <Scissors
                              size={24}
                              className="text-blue-500 mx-auto mb-1.5"
                            />
                            <div className="text-2xl font-black text-slate-800 dark:text-white tabular-nums">
                              {fmtNum(employeeStats.activeOrders)}
                            </div>
                            <div className="text-xs text-slate-500 dark:text-slate-400 font-bold mt-0.5">
                              قيد التنفيذ
                            </div>
                          </div>
                          <div className="bg-white dark:bg-slate-800 p-4 rounded-2xl border border-slate-200 dark:border-slate-700 text-center">
                            <TrendingUp
                              size={24}
                              className="text-emerald-500 mx-auto mb-1.5"
                            />
                            <div className="text-xl font-black text-emerald-600 dark:text-emerald-400 tabular-nums">
                              {maskMoney(employeeStats.totalValue, false)}
                            </div>
                            <div className="text-xs text-slate-500 dark:text-slate-400 font-bold mt-0.5">
                              قيمة المنجز
                            </div>
                          </div>
                        </div>

                        <div className="bg-indigo-50/70 dark:bg-indigo-950/20 p-5 rounded-2xl border border-indigo-200 dark:border-indigo-900/40 space-y-3">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <h4 className="font-bold text-indigo-800 dark:text-indigo-300 flex items-center gap-2 text-sm">
                              <Percent size={17} /> حاسبة واعتماد عمولة الإنتاج
                            </h4>
                            {selectedFinancialStats.commissionsTotal > 0 && (
                              <span className="text-[11px] font-bold text-indigo-700 dark:text-indigo-300 tabular-nums">
                                عمولات مسجلة بالدورة:{" "}
                                {maskMoney(selectedFinancialStats.commissionsTotal)}
                              </span>
                            )}
                          </div>
                          <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-end">
                            <div className="flex-1">
                              <label className="text-[11px] text-indigo-700 dark:text-indigo-300 font-bold block mb-1.5">
                                نسبة العمولة (%)
                              </label>
                              <input
                                type="number"
                                min="0"
                                max="100"
                                step="any"
                                value={commissionRate}
                                onChange={(e) =>
                                  setCommissionRate(e.target.value)
                                }
                                className="w-full min-h-[46px] p-2.5 rounded-xl border border-indigo-200 dark:border-indigo-800 bg-white dark:bg-slate-900 text-center font-black text-lg outline-none focus:ring-2 focus:ring-indigo-500 text-indigo-900 dark:text-white tabular-nums"
                              />
                            </div>
                            <div className="flex-1">
                              <label className="text-[11px] text-indigo-700 dark:text-indigo-300 font-bold block mb-1.5">
                                العمولة المستحقة
                              </label>
                              <div className="w-full min-h-[46px] p-2.5 bg-indigo-100 dark:bg-indigo-900/50 rounded-xl flex items-center justify-center font-black text-indigo-700 dark:text-indigo-200 text-lg tabular-nums">
                                {maskMoney(
                                  employeeStats.totalValue *
                                    ((parseFloat(commissionRate) || 0) / 100)
                                )}
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={handleApplyCalculatedCommission}
                              disabled={
                                employeeStats.totalValue <= 0 ||
                                (parseFloat(commissionRate) || 0) <= 0
                              }
                              className="min-h-[46px] px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-45 text-white text-xs font-bold whitespace-nowrap transition shrink-0"
                            >
                              اعتماد وإضافة للراتب
                            </button>
                          </div>
                        </div>

                        <div className="space-y-3">
                          <div className="flex items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 pb-2">
                            <h4 className="font-bold text-slate-700 dark:text-slate-300 text-xs">
                              سجل الأعمال المسندة (
                              {fmtNum(employeeStats.ordersList.length)})
                            </h4>
                            <div className="flex gap-1">
                              {[
                                { id: "all", l: "الكل" },
                                { id: "active", l: "الجارية" },
                                { id: "done", l: "المنجزة" },
                              ].map((pf) => (
                                <button
                                  key={pf.id}
                                  type="button"
                                  onClick={() =>
                                    setProductionStatusFilter(
                                      pf.id as ProductionStatusFilter
                                    )
                                  }
                                  className={`min-h-[36px] px-2.5 py-1 rounded-lg text-[11px] font-bold border transition whitespace-nowrap ${
                                    productionStatusFilter === pf.id
                                      ? "bg-amber-50 dark:bg-amber-900/20 text-amber-700 dark:text-amber-300 border-amber-300 dark:border-amber-700"
                                      : "bg-white dark:bg-slate-800 text-slate-500 dark:text-slate-400 border-slate-200 dark:border-slate-700"
                                  }`}
                                >
                                  {pf.l}
                                </button>
                              ))}
                            </div>
                          </div>

                          {employeeStats.ordersList.length > 0 ? (
                            employeeStats.ordersList.map((order) => (
                              <div
                                key={order.id}
                                className="flex justify-between items-center bg-white dark:bg-slate-800 p-3.5 rounded-xl border border-slate-200 dark:border-slate-700 gap-3"
                              >
                                <div className="min-w-0">
                                  <div className="font-bold text-sm text-slate-800 dark:text-white flex items-center gap-2 truncate">
                                    {order.customerName}
                                    {order.status === OrderStatus.COMPLETED ||
                                    order.status === OrderStatus.DELIVERED ? (
                                      <CheckCircle2
                                        size={14}
                                        className="text-emerald-500 shrink-0"
                                      />
                                    ) : (
                                      <Clock
                                        size={14}
                                        className="text-amber-500 shrink-0"
                                      />
                                    )}
                                  </div>
                                  <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                                    {order.orderType} ·{" "}
                                    <span className="font-bold text-slate-700 dark:text-slate-300">
                                      {privacyHidden
                                        ? "••••"
                                        : `${fmtNum(order.price)} ج.م`}
                                    </span>
                                    {order.deliveryDate
                                      ? ` · تسليم ${formatDigits(
                                          order.deliveryDate,
                                          numStyle
                                        )}`
                                      : ""}
                                  </div>
                                </div>
                                <span
                                  className={`text-xs font-bold shrink-0 ${
                                    order.status === OrderStatus.IN_PROGRESS ||
                                    order.status === OrderStatus.PENDING
                                      ? "text-amber-600 dark:text-amber-400"
                                      : "text-emerald-600 dark:text-emerald-400"
                                  }`}
                                >
                                  {order.status}
                                </span>
                              </div>
                            ))
                          ) : (
                            <div className="flex flex-col items-center justify-center py-10 text-slate-400 dark:text-slate-500 bg-white dark:bg-slate-800 rounded-xl border border-dashed border-slate-200 dark:border-slate-700">
                              <Scissors
                                size={26}
                                className="opacity-40 mb-2"
                                strokeWidth={1.5}
                              />
                              <span className="text-xs font-bold">
                                لا توجد طلبات مطابقة مسندة لهذا الموظف
                              </span>
                            </div>
                          )}
                        </div>
                      </div>
                    )}

                    {/* TAB 3: ATTENDANCE */}
                    {detailsTab === "attendance" && (
                      <div className="max-w-xl mx-auto animate-fade-in">
                        <div className="bg-white dark:bg-slate-800 p-5 md:p-6 rounded-2xl border border-slate-200 dark:border-slate-700 space-y-5">
                          <div className="flex flex-wrap justify-between items-center gap-3">
                            <div>
                              <h4 className="font-bold text-slate-800 dark:text-white text-sm">
                                سجل الحضور والغياب الشهري
                              </h4>
                              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                                اضغط على أي يوم لتسجيل الغياب أو إلغائه (متزامن مع تقويم العمل)
                              </p>
                            </div>
                            <div className="flex items-center gap-1.5">
                              {!isCurrentAttendanceMonth && (
                                <button
                                  type="button"
                                  onClick={jumpToCurrentAttendanceMonth}
                                  className="min-h-[38px] px-2.5 rounded-xl bg-amber-50 dark:bg-amber-900/20 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800 text-xs font-bold whitespace-nowrap"
                                >
                                  الشهر الحالي
                                </button>
                              )}
                              <div className="flex items-center gap-1.5 bg-slate-100 dark:bg-slate-900 p-1 rounded-xl border border-slate-200 dark:border-slate-700">
                                <button
                                  type="button"
                                  onClick={() => stepAttendanceMonth(-1)}
                                  aria-label="الشهر السابق"
                                  className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg hover:bg-white dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300"
                                >
                                  <ChevronRight size={17} />
                                </button>
                                <span className="px-2 text-xs font-bold text-slate-700 dark:text-slate-200 whitespace-nowrap">
                                  {attendanceMonthLabel}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => stepAttendanceMonth(1)}
                                  aria-label="الشهر التالي"
                                  className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg hover:bg-white dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300"
                                >
                                  <ChevronLeft size={17} />
                                </button>
                              </div>
                            </div>
                          </div>

                          <div className="grid grid-cols-7 gap-2 mb-1">
                            {WEEKDAY_SHORT.map((d) => (
                              <div
                                key={d}
                                className="text-center text-xs font-bold text-slate-400"
                              >
                                {d}
                              </div>
                            ))}
                          </div>

                          <div className="grid grid-cols-7 gap-2">
                            {Array.from({ length: attendanceFirstWeekday }).map(
                              (_, padIdx) => (
                                <div key={`pad-${padIdx}`} />
                              )
                            )}
                            {Array.from(
                              { length: attendanceMonthDays },
                              (_, i) => i + 1
                            ).map((day) => {
                              const dateStr = formatLocalYMD(
                                new Date(
                                  attendanceCursor.year,
                                  attendanceCursor.month,
                                  day,
                                  12,
                                  0,
                                  0
                                )
                              );
                              const isAbsent = (
                                selectedEmployee.absenceDates || []
                              ).includes(dateStr);
                              const isToday = dateStr === todayYmd;

                              return (
                                <button
                                  key={day}
                                  type="button"
                                  onClick={() => toggleAttendanceDay(day)}
                                  className={`min-h-[44px] aspect-square rounded-xl flex items-center justify-center text-sm font-bold transition border tabular-nums ${
                                    isAbsent
                                      ? "bg-rose-600 text-white border-rose-700 shadow-sm"
                                      : isToday
                                      ? "bg-amber-50 dark:bg-amber-900/20 border-amber-400 text-amber-700 dark:text-amber-300"
                                      : "bg-slate-50 dark:bg-slate-900 border-slate-200/70 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-amber-400"
                                  }`}
                                >
                                  {fmtNum(day)}
                                </button>
                              );
                            })}
                          </div>

                          <div className="pt-3 border-t border-slate-100 dark:border-slate-700 flex flex-wrap items-center justify-between gap-3">
                            <div className="flex items-center gap-3 text-xs font-bold tabular-nums">
                              <span className="text-rose-600 dark:text-rose-400 flex items-center gap-1.5">
                                <AlertCircle size={15} /> غياب الشهر:{" "}
                                {fmtNum(
                                  (selectedEmployee.absenceDates || []).filter(
                                    (d) => d.startsWith(attendanceMonthPrefix)
                                  ).length
                                )}{" "}
                                أيام
                              </span>
                              <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">
                                ·
                              </span>
                              <span className="text-slate-500 dark:text-slate-400">
                                إجمالي الدورة:{" "}
                                {fmtNum(
                                  (selectedEmployee.absenceDates || []).length
                                )}{" "}
                                يوم
                              </span>
                            </div>
                            {onOpenCalendar && (
                              <button
                                type="button"
                                onClick={() => {
                                  onClose();
                                  onOpenCalendar();
                                }}
                                className="min-h-[40px] px-3 py-1.5 rounded-xl bg-amber-50 dark:bg-amber-900/20 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800 text-xs font-bold flex items-center gap-1.5 whitespace-nowrap"
                              >
                                <CalendarDays size={14} /> عرض في تقويم العمل
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    )}

                    {/* TAB 4: ARCHIVE */}
                    {detailsTab === "archive" && (
                      <div className="space-y-4 max-w-2xl mx-auto animate-fade-in">
                        {(selectedEmployee.payrollHistory || []).length > 0 ? (
                          selectedEmployee.payrollHistory.map((record) => (
                            <div
                              key={record.id}
                              className="bg-white dark:bg-slate-800 p-5 rounded-2xl border border-slate-200 dark:border-slate-700"
                            >
                              <div className="flex justify-between items-center gap-2 mb-4">
                                <div>
                                  <h4 className="font-black text-slate-800 dark:text-white text-base">
                                    {record.month}
                                  </h4>
                                  <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                                    تاريخ الإغلاق:{" "}
                                    {formatDigits(
                                      new Date(
                                        record.closedDate
                                      ).toLocaleDateString("ar-EG"),
                                      numStyle
                                    )}
                                  </span>
                                </div>
                                <button
                                  type="button"
                                  onClick={() =>
                                    void handlePrintPayroll(
                                      "archiveRecord",
                                      record
                                    )
                                  }
                                  className="min-h-[38px] px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-900 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition"
                                >
                                  <Printer size={14} />
                                  <span>طباعة إيصال</span>
                                </button>
                              </div>
                              <div className="grid grid-cols-3 gap-3 text-center">
                                <div className="bg-slate-50 dark:bg-slate-900 p-2.5 rounded-xl border border-slate-200/70 dark:border-slate-700">
                                  <span className="block text-[10px] text-slate-500 dark:text-slate-400 mb-1 font-bold">
                                    الأساسي
                                  </span>
                                  <span className="font-bold text-sm text-slate-800 dark:text-slate-200 tabular-nums">
                                    {maskMoney(record.baseSalary, false)}
                                  </span>
                                </div>
                                <div className="bg-emerald-50/70 dark:bg-emerald-900/15 p-2.5 rounded-xl border border-emerald-200/70 dark:border-emerald-900/30">
                                  <span className="block text-[10px] text-emerald-700 dark:text-emerald-400 mb-1 font-bold">
                                    إضافي
                                  </span>
                                  <span className="font-bold text-sm text-emerald-700 dark:text-emerald-300 tabular-nums">
                                    {privacyHidden
                                      ? "••••"
                                      : `+${fmtNum(record.totalAdditions)}`}
                                  </span>
                                </div>
                                <div className="bg-rose-50/70 dark:bg-rose-900/15 p-2.5 rounded-xl border border-rose-200/70 dark:border-rose-900/30">
                                  <span className="block text-[10px] text-rose-700 dark:text-rose-400 mb-1 font-bold">
                                    سحب / خصم
                                  </span>
                                  <span className="font-bold text-sm text-rose-700 dark:text-rose-300 tabular-nums">
                                    {privacyHidden
                                      ? "••••"
                                      : `-${fmtNum(record.totalDeductions)}`}
                                  </span>
                                </div>
                              </div>
                              <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-700 flex justify-between items-center">
                                <span className="text-xs font-bold text-slate-500 dark:text-slate-400">
                                  صافي المقبوض
                                </span>
                                <span className="text-xl font-black text-amber-600 dark:text-amber-400 tabular-nums">
                                  {maskMoney(record.netSalary)}
                                </span>
                              </div>
                            </div>
                          ))
                        ) : (
                          <div className="flex flex-col items-center justify-center py-16 text-slate-400 dark:text-slate-500 bg-white dark:bg-slate-800 rounded-2xl border border-dashed border-slate-200 dark:border-slate-700">
                            <Archive
                              size={34}
                              className="opacity-40 mb-3"
                              strokeWidth={1.5}
                            />
                            <p className="font-bold text-sm">الأرشيف فارغ</p>
                            <p className="text-xs mt-1 opacity-75">
                              قم بإغلاق الشهر لحفظ سجلات الرواتب هنا.
                            </p>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* Empty State */}
            {!isAddingNew && !selectedEmployee && (
              <div className="hidden md:flex flex-col items-center justify-center h-full text-slate-400 dark:text-slate-500 p-6 bg-slate-50 dark:bg-slate-950 animate-fade-in">
                <div className="w-24 h-24 bg-slate-200 dark:bg-slate-800 rounded-full flex items-center justify-center mb-5">
                  <User size={44} className="opacity-40" strokeWidth={1.5} />
                </div>
                <h3 className="text-lg font-bold text-slate-600 dark:text-slate-300 mb-1.5">
                  اختر موظفاً من القائمة
                </h3>
                <p className="text-xs font-medium text-center max-w-[260px] leading-relaxed mb-4">
                  لعرض تفاصيل الراتب، السلف والمكافآت، سجل الغياب، وحساب العمولات.
                </p>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setIsAddingNew(true)}
                    className="min-h-[44px] px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <UserPlus size={16} /> إضافة موظف
                  </button>
                  <button
                    type="button"
                    onClick={() => void handlePrintPayroll("team")}
                    className="min-h-[44px] px-4 py-2 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <Printer size={16} /> طباعة مسير الرواتب
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      <PrintPreviewModal
        isOpen={printPreview.isOpen}
        onClose={() => setPrintPreview({ isOpen: false, title: "", html: "" })}
        htmlContent={printPreview.html}
        title={printPreview.title || "طباعة كشف الرواتب"}
        category="document"
        windowContext="employees_payroll"
        defaultFormat={
          (localStorage.getItem("andrew_default_paper_document") || "A4") as any
        }
        onConfirmPrint={() =>
          setPrintPreview({ isOpen: false, title: "", html: "" })
        }
      />

      <ConfirmModal
        isOpen={deleteModal.isOpen}
        title={
          deleteModal.type === "employee"
            ? "حذف موظف"
            : deleteModal.type === "closeMonth"
              ? "إغلاق الشهر وترحيل الراتب"
              : "حذف معاملة مالية"
        }
        message={
          deleteModal.type === "employee"
            ? "هل أنت متأكد من حذف هذا الموظف وجميع بياناته؟"
            : deleteModal.type === "closeMonth"
              ? "سيتم ترحيل الراتب الحالي إلى الأرشيف وتصفير سلف وغيابات الشهر لبدء دورة جديدة. هل أنت متأكد؟"
              : "هل أنت متأكد من حذف هذه المعاملة؟ سيتم إعادة حساب صافي الراتب."
        }
        confirmText={
          deleteModal.type === "employee"
            ? "حذف نهائي"
            : deleteModal.type === "closeMonth"
              ? "إغلاق وترحيل"
              : "حذف"
        }
        variant={deleteModal.type === "closeMonth" ? "success" : "danger"}
        onConfirm={
          deleteModal.type === "employee"
            ? handleDeleteEmployee
            : deleteModal.type === "closeMonth"
              ? handleCloseMonth
              : handleDeleteTransaction
        }
        onCancel={() =>
          setDeleteModal({ isOpen: false, type: "employee", id: null })
        }
        zIndex={90}
      />
    </div>
  );
};

export default EmployeesModal;
