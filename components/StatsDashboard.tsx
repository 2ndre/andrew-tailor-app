import React, { useMemo, useState, useRef, useEffect } from "react";
import {
  Order,
  OrderStatus,
  SalesRecord,
  Expense,
  Employee,
  InventoryItem,
  Note,
  formatDigits,
} from "../types";
import {
  X,
  TrendingUp,
  Users,
  Wallet,
  ArrowUpRight,
  TrendingDown,
  Box,
  AlertTriangle,
  CreditCard,
  PieChart,
  Activity,
  Clock,
  Banknote,
  Landmark,
  Target,
  CheckCircle2,
  Scissors,
  ShoppingBag,
  Truck,
  LayoutGrid,
  Printer,
  MessageCircle,
  Search,
  PlusCircle,
  ArrowUpCircle,
  ArrowDownCircle,
  RotateCcw,
  ChevronRight,
  ChevronLeft,
  ClipboardList,
  Sliders,
  ShieldCheck,
  RefreshCw,
  ShoppingCart,
  Percent,
  Layers,
  Check,
  CalendarDays,
  UserX,
  ArrowRightLeft,
} from "lucide-react";
import { useAppStore } from "../store/useAppStore";
import { useBackButton } from "../hooks/useBackButton";
import { useHorizontalSwipe } from "../hooks/useHorizontalSwipe";
import { playClick } from "../services/audioService";
import { hapticSelectionChanged } from "../services/hapticsService";
import PrintPreviewModal from "./PrintPreviewModal";
import { printDocument, convertLogoToBlackDataUrl } from "../services/printService";
import { openExternalUrl } from "../services/platformService";
import { formatLocalYMD } from "../services/notificationSchedulerService";
import { ExpenseCategory, PosShiftRecord } from "../types";
import {
  loadActiveShift,
  loadShiftHistory,
  computeShiftLiveStats,
  loadStocktakingDraft,
  paymentMethodLabel,
  escapeHtml,
  StocktakingDraft,
} from "../services/inventoryPosService";
import {
  checkPosHardwarePermissionsSummary,
  requestPermission,
  PosHardwarePermissionEntry,
  PermissionType,
  getPlatformInfo,
} from "../services/permissionService";

const STATS_TAB_ORDER: Array<
  "overview" | "finance" | "pos" | "inventory" | "tailoring"
> = ["overview", "finance", "pos", "inventory", "tailoring"];

const SwipeableStatsStrip: React.FC<{
  children: React.ReactNode;
  className?: string;
  scrollStep?: number;
}> = ({ children, className = "", scrollStep = 180 }) => {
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
    const delta = direction === "end" ? -scrollStep : scrollStep;
    el.scrollBy({ left: delta, behavior: "smooth" });
  };

  return (
    <div
      className="relative flex items-center w-full min-w-0 max-w-full"
      onTouchStart={(e) => e.stopPropagation()}
      onTouchMove={(e) => e.stopPropagation()}
      onTouchEnd={(e) => e.stopPropagation()}
    >
      {canScrollStart && (
        <button
          type="button"
          onClick={() => stepScroll("start")}
          aria-label="التمرير لبداية القائمة"
          className="hidden sm:flex items-center justify-center w-8 h-9 shrink-0 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-amber-50 dark:hover:bg-amber-900/20 hover:text-amber-600 ml-1 transition"
        >
          <ChevronRight size={16} />
        </button>
      )}
      <div
        ref={scrollRef}
        onScroll={updateScrollEdges}
        style={{
          touchAction: "pan-x",
          WebkitOverflowScrolling: "touch",
        }}
        className={`flex-1 min-w-0 overflow-x-auto no-scrollbar select-none overscroll-x-contain ${className}`}
      >
        {children}
      </div>
      {canScrollEnd && (
        <button
          type="button"
          onClick={() => stepScroll("end")}
          aria-label="التمرير لنهاية القائمة"
          className="hidden sm:flex items-center justify-center w-8 h-9 shrink-0 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-amber-50 dark:hover:bg-amber-900/20 hover:text-amber-600 mr-1 transition"
        >
          <ChevronLeft size={16} />
        </button>
      )}
    </div>
  );
};

interface StatsDashboardProps {
  isOpen: boolean;
  onClose: () => void;
  orders: Order[];
  sales?: SalesRecord[];
  expenses?: Expense[];
  employees?: Employee[];
  inventory?: InventoryItem[];
  notes?: Note[];
  onUpdateExpenses?: (expenses: Expense[]) => void;
  onOpenInventory?: (view?: "list" | "pos" | "sales" | "stocktaking") => void;
  onOpenPosSettings?: () => void;
  onOpenPermissions?: () => void;
  onOpenCalendar?: () => void;
  onOpenEmployees?: () => void;
  onOpenExpenses?: () => void;
}

const StatsDashboard: React.FC<StatsDashboardProps> = ({
  isOpen,
  onClose,
  orders,
  sales = [],
  expenses = [],
  employees = [],
  inventory = [],
  notes = [],
  onUpdateExpenses,
  onOpenInventory,
  onOpenPosSettings,
  onOpenPermissions,
  onOpenCalendar,
  onOpenEmployees,
  onOpenExpenses,
}) => {
  const [activeTab, setActiveTab] = useState<
    "overview" | "finance" | "pos" | "inventory" | "tailoring"
  >("overview");
  const [timeFilter, setTimeFilter] = useState<"ALL" | "MONTH">("MONTH"); // Default to current month for focus
  const [showPrintPreview, setShowPrintPreview] = useState(false);
  const [printContent, setPrintContent] = useState("");
  const settings = useAppStore((state) => state.settings);

  // Connected POS Shifts, Stocktaking Draft & Cross-Platform Hardware Permissions
  const [activeShift, setActiveShift] = useState<PosShiftRecord | null>(null);
  const [shiftHistory, setShiftHistory] = useState<PosShiftRecord[]>([]);
  const [stocktakingDraft, setStocktakingDraft] =
    useState<StocktakingDraft | null>(null);
  const [posPermSummary, setPosPermSummary] = useState<{
    platformName: string;
    entries: PosHardwarePermissionEntry[];
    grantedCount: number;
    applicableCount: number;
  }>({
    platformName: getPlatformInfo().name,
    entries: [],
    grantedCount: 0,
    applicableCount: 0,
  });
  const [requestingPosPerm, setRequestingPosPerm] =
    useState<PermissionType | null>(null);

  const refreshPosOperationalState = async () => {
    setActiveShift(loadActiveShift());
    setShiftHistory(loadShiftHistory());
    setStocktakingDraft(loadStocktakingDraft());
    try {
      const summary = await checkPosHardwarePermissionsSummary();
      setPosPermSummary({
        platformName: summary.platform.name,
        entries: summary.entries,
        grantedCount: summary.grantedCount,
        applicableCount: summary.applicableCount,
      });
    } catch {
      // ignore check error
    }
  };

  useEffect(() => {
    if (!isOpen) return;
    void refreshPosOperationalState();
  }, [isOpen, sales.length, inventory.length]);

  // Treasury States
  const [ledgerSearch, setLedgerSearch] = useState("");
  const [ledgerAccountFilter, setLedgerAccountFilter] = useState<
    "all" | "cash" | "bank"
  >("all");
  const [ledgerTypeFilter, setLedgerTypeFilter] = useState<
    "all" | "inflow" | "outflow"
  >("all");

  // Quick Entry Box States
  const [manualTitle, setManualTitle] = useState("");
  const [manualAmount, setManualAmount] = useState("");
  const [manualCategory, setManualCategory] =
    useState<ExpenseCategory>("deposit");
  const [manualAccount, setManualAccount] = useState<"cash" | "visa" | "transfer">("cash");

  // Smart Back Button (PrintPreviewModal manages itself)
  useBackButton(onClose, isOpen);
  useBackButton(() => setActiveTab("overview"), isOpen && activeTab !== "overview");

  const statsScrollRef = useRef<HTMLDivElement | null>(null);
  const tabButtonRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  useEffect(() => {
    if (!isOpen) return;
    tabButtonRefs.current[activeTab]?.scrollIntoView({
      behavior: "smooth",
      inline: "center",
      block: "nearest",
    });
  }, [activeTab, isOpen]);

  const switchStatsTab = (step: 1 | -1) => {
    const idx = STATS_TAB_ORDER.indexOf(activeTab);
    if (idx === -1) return false;
    const nextIdx = idx + step;
    if (nextIdx < 0 || nextIdx >= STATS_TAB_ORDER.length) return false;
    playClick();
    hapticSelectionChanged();
    setActiveTab(STATS_TAB_ORDER[nextIdx]);
    setTimeout(() => {
      statsScrollRef.current?.scrollTo({ top: 0, behavior: "smooth" });
    }, 10);
    return true;
  };

  const statsSwipeHandlers = useHorizontalSwipe({
    onNext: () => switchStatsTab(1),
    onPrev: () => switchStatsTab(-1),
    enabled: isOpen && !showPrintPreview,
    isRtl: true,
  });

  const getCategoryLabel = (c: string) => {
    switch (c) {
      case "materials":
        return "خامات/أدوات";
      case "rent":
        return "إيجار";
      case "electricity":
        return "كهرباء/مياه";
      case "maintenance":
        return "صيانة";
      case "hospitality":
        return "ضيافة";
      case "deposit":
        return "إيداع نقدي / تمويل عهدة";
      case "withdrawal":
        return "مسحوبات شركاء / شخصية";
      case "transfer":
        return "تحويل أرصدة";
      default:
        return c || "نثريات أخرى";
    }
  };

  const handleAddManualTransaction = (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualAmount || !manualTitle || !onUpdateExpenses) return;

    const newTx: Expense = {
      id: Date.now().toString(),
      title: manualTitle,
      amount: parseFloat(manualAmount),
      category: manualCategory,
      date: new Date().toISOString(),
      paymentMethod: manualAccount,
      lastModified: new Date().toISOString(),
    };

    onUpdateExpenses([newTx, ...(expenses || [])]);
    setManualTitle("");
    setManualAmount("");

    useAppStore.getState().showDialog({
      title: "تم تسجيل الحركة المالية",
      message: `تم تسجيل حركة "${manualTitle}" بنجاح بقيمة ${newTx.amount.toLocaleString()} ج.م في سجل المعاملات الحسابية!`,
      variant: "success",
    });
  };

  const handlePrintReport = async (type: string, title: string) => {
    const reportData = filteredLedgerAll.slice(0, 150);
    const totalInflows = reportData
      .filter((i) => i.type === "inflow")
      .reduce((acc, curr) => acc + curr.amount, 0);
    const totalOutflows = reportData
      .filter((i) => i.type === "outflow")
      .reduce((acc, curr) => acc + curr.amount, 0);
    const netMovement = totalInflows - totalOutflows;
    const blackLogo = await convertLogoToBlackDataUrl(settings?.logo || "./logo.png");
    const appName = settings.appName || "أندرو";

    const content = `
      <!DOCTYPE html>
      <html lang="ar" dir="rtl">
      <head>
        <meta charset="UTF-8">
        <title>${title}</title>
        <link href="https://fonts.googleapis.com/css2?family=Cairo:wght@400;600;700;800&display=swap" rel="stylesheet">
        <style>
          @page { size: A4; margin: 14mm; }
          html, body { font-family: 'Cairo', sans-serif; direction: rtl; color: #0f172a; margin: 0; padding: 12px; background: #fff; height: auto; overflow: visible !important; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
          *, p, span, div, td, th, h1 { overflow: visible !important; text-overflow: clip !important; }
          @media print { html, body, * { overflow: visible !important; text-overflow: clip !important; } }
          .num { font-variant-numeric: tabular-nums; }
          table { width: 100%; border-collapse: collapse; margin-bottom: 18px; }
          th, td { border: 1px solid #cbd5e1; padding: 7px 9px; text-align: right; font-size: 11px; line-height: 1.25; }
          th { background-color: #f1f5f9; font-weight: 800; color: #334155; }
        </style>
      </head>
      <body>
        <div style="display: flex; justify-content: space-between; align-items: center; border-bottom: 2px dashed #cbd5e1; padding-bottom: 14px; margin-bottom: 18px;">
          <div style="text-align: right;">
            <h1 style="margin: 0; font-size: 20px; font-weight: 800;">${appName}</h1>
            <p style="margin: 4px 0; font-size: 14px; font-weight: 700; color: #334155;">${title}</p>
            <p style="margin: 0; font-size: 11px; color: #64748b;" class="num">تاريخ الاستخراج: ${new Date().toLocaleString("ar-EG")}</p>
          </div>
          ${blackLogo ? `<img src="${blackLogo}" class="logo" style="width: 68px; height: 68px; object-fit: contain; background: transparent;" alt="Logo" />` : ""}
        </div>

        <div style="display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; margin-bottom: 18px;">
          <div style="border: 1px solid #bbf7d0; background: #f0fdf4; border-radius: 8px; padding: 10px; text-align: center;">
            <div style="font-size: 10px; color: #166534; font-weight: 700;">إجمالي الوارد (+)</div>
            <div style="font-size: 15px; font-weight: 800; color: #15803d;" class="num">${totalInflows.toLocaleString()} ج.م</div>
          </div>
          <div style="border: 1px solid #fecdd3; background: #fff1f2; border-radius: 8px; padding: 10px; text-align: center;">
            <div style="font-size: 10px; color: #9f1239; font-weight: 700;">إجمالي الصادر (-)</div>
            <div style="font-size: 15px; font-weight: 800; color: #be123c;" class="num">${totalOutflows.toLocaleString()} ج.م</div>
          </div>
          <div style="border: 1px solid #cbd5e1; background: #f8fafc; border-radius: 8px; padding: 10px; text-align: center;">
            <div style="font-size: 10px; color: #334155; font-weight: 700;">صافي الحركة (للبنود المعروضة)</div>
            <div style="font-size: 15px; font-weight: 800; color: ${netMovement >= 0 ? "#15803d" : "#be123c"};" class="num">${netMovement >= 0 ? "+" : ""}${netMovement.toLocaleString()} ج.م</div>
          </div>
        </div>

        <table>
          <thead>
            <tr>
              <th>التاريخ</th>
              <th>البيان / الحركة</th>
              <th>التصنيف</th>
              <th>الحساب</th>
              <th>المبلغ</th>
            </tr>
          </thead>
          <tbody>
            ${reportData
              .map(
                (item) => `
              <tr>
                <td class="num">${new Date(item.date).toLocaleDateString("ar-EG")}</td>
                <td>${item.title}</td>
                <td>${item.category}</td>
                <td>${item.account === "cash" ? "كاش" : "بنك/فيزا"}</td>
                <td class="num" style="font-weight: 800; color: ${item.type === "inflow" ? "#15803d" : "#be123c"};">${item.type === "inflow" ? "+" : "-"}${item.amount.toLocaleString()} ج.م</td>
              </tr>
            `,
              )
              .join("")}
          </tbody>
        </table>

        <div style="display: flex; justify-content: space-between; border-top: 2px solid #0f172a; padding-top: 10px; font-size: 12px; font-weight: 700;">
          <div class="num">عدد العمليات المعروضة: ${reportData.length}${filteredLedgerAll.length > reportData.length ? ` من ${filteredLedgerAll.length}` : ""}</div>
          <div class="num">صافي الرصيد الكلي بالخزينة: ${treasuryBalances.total.toLocaleString()} ج.م (كاش: ${treasuryBalances.cash.toLocaleString()} | بنك: ${treasuryBalances.bank.toLocaleString()})</div>
        </div>

        <div style="margin-top: 32px; text-align: center; font-size: 10px; color: #64748b; border-top: 1px dashed #cbd5e1; padding-top: 10px;">
          تم إصدار كشف الحساب إلكترونياً من نظام ${appName} الموحد © ${new Date().getFullYear()}
        </div>
      </body>
      </html>
    `;
    setPrintContent(content);
    setShowPrintPreview(true);
  };

  const treasuryBalances = useMemo(() => {
    let cash = 0;
    let bank = 0;
    let debts = 0;

    // 1. Order Deposits and Delivered remaining balances
    orders.forEach((o) => {
      if (o.isDeleted) return;

      const deposit = parseFloat(o.deposit || "0");
      const price = parseFloat(o.price || "0");
      const discount = parseFloat(o.discount || "0");
      const remaining = Math.max(0, price - discount - deposit);

      let method: "cash" | "visa" | "transfer" = "cash";
      if ((o as any).paymentMethod === "visa") method = "visa";
      else if ((o as any).paymentMethod === "transfer") method = "transfer";

      // Deposits are always paid
      if (method === "cash") cash += deposit;
      else bank += deposit;

      // Delivered orders pay the remaining too
      if (o.status === OrderStatus.DELIVERED) {
        if (method === "cash") cash += remaining;
        else bank += remaining;
      } else {
        // Active unpaid orders are receivables
        debts += remaining;
      }
    });

    // 2. POS sales invoices
    sales.forEach((s) => {
      if (s.isDeleted) return;
      s.payments.forEach((p) => {
        if (p.method === "cash") cash += p.amount;
        else if (p.method === "visa" || p.method === "transfer")
          bank += p.amount;
      });
    });

    // 3. Expenses & Manual Safe actions
    expenses.forEach((e) => {
      if (e.isDeleted) return;

      const method = e.paymentMethod || "cash";
      const isCash = method === "cash";

      if (e.category === "deposit") {
        if (isCash) cash += e.amount;
        else bank += e.amount;
      } else if (e.category === "withdrawal") {
        if (isCash) cash -= e.amount;
        else bank -= e.amount;
      } else {
        if (isCash) cash -= e.amount;
        else bank -= e.amount;
      }
    });

    // 4. Employee Transactions (withdrawals deduct cash)
    employees.forEach((emp) => {
      if (emp.isDeleted) return;
      emp.transactions.forEach((t) => {
        if (t.type === "withdrawal") {
          cash -= t.amount;
        }
      });
      emp.payrollHistory.forEach((p) => {
        cash -= p.netSalary;
      });
    });

    return { cash, bank, debts, total: cash + bank };
  }, [orders, sales, expenses, employees]);

  const ledgerEntries = useMemo(() => {
    const entries: {
      id: string;
      date: string;
      title: string;
      type: "inflow" | "outflow";
      category: string;
      account: "cash" | "bank";
      amount: number;
    }[] = [];

    // 1. Orders
    orders.forEach((o) => {
      if (o.isDeleted) return;
      const deposit = parseFloat(o.deposit || "0");
      const price = parseFloat(o.price || "0");
      const discount = parseFloat(o.discount || "0");
      const remaining = Math.max(0, price - discount - deposit);

      let account: "cash" | "bank" = "cash";
      if (
        (o as any).paymentMethod === "visa" ||
        (o as any).paymentMethod === "transfer"
      )
        account = "bank";

      if (deposit > 0) {
        entries.push({
          id: `${o.id}-dep`,
          date: o.receivedDate,
          title: `عربون تفصيل: ${o.customerName} (${o.orderType})`,
          type: "inflow",
          category: "خياطة وتفصيل",
          account,
          amount: deposit,
        });
      }

      if (o.status === OrderStatus.DELIVERED && remaining > 0) {
        entries.push({
          id: `${o.id}-rem`,
          date: o.deliveryDate || o.receivedDate,
          title: `متبقي تفصيل مسلم: ${o.customerName} (${o.orderType})`,
          type: "inflow",
          category: "خياطة وتفصيل",
          account,
          amount: remaining,
        });
      }
    });

    // 2. POS Sales
    sales.forEach((s) => {
      if (s.isDeleted) return;
      s.payments.forEach((p, idx) => {
        if (p.amount > 0) {
          entries.push({
            id: `${s.id}-pos-${idx}`,
            date: s.date,
            title: `مبيعات كاشير: فاتورة رقم ${s.id.slice(-4)}`,
            type: "inflow",
            category: "مبيعات الكاشير",
            account:
              p.method === "visa" || p.method === "transfer" ? "bank" : "cash",
            amount: p.amount,
          });
        }
      });
    });

    // 3. Expenses & Manual Transactions
    expenses.forEach((e) => {
      if (e.isDeleted) return;
      const isDeposit = e.category === "deposit";
      const isWithdrawal = e.category === "withdrawal";

      let catLabel = "مصروف تشغيل";
      if (isDeposit) catLabel = "إيداع رأس مال";
      else if (isWithdrawal) catLabel = "مسحوبات شركاء";
      else catLabel = `مصروف (${getCategoryLabel(e.category)})`;

      entries.push({
        id: e.id,
        date: e.date,
        title: e.title,
        type: isDeposit ? "inflow" : "outflow",
        category: catLabel,
        account:
          e.paymentMethod === "visa" || e.paymentMethod === "transfer"
            ? "bank"
            : "cash",
        amount: e.amount,
      });
    });

    // 4. Employee Salary Transactions
    employees.forEach((emp) => {
      if (emp.isDeleted) return;
      emp.transactions.forEach((t) => {
        if (t.type === "withdrawal") {
          entries.push({
            id: t.id,
            date: t.date,
            title: `سلفة رواتب: ${emp.name}`,
            type: "outflow",
            category: "سلف ورواتب",
            account: "cash",
            amount: t.amount,
          });
        }
      });
      emp.payrollHistory.forEach((ph) => {
        entries.push({
          id: ph.id,
          date: ph.closedDate,
          title: `تسوية راتب شهري: ${emp.name}`,
          type: "outflow",
          category: "سلف ورواتب",
          account: "cash",
          amount: ph.netSalary,
        });
      });
    });

    entries.sort((a, b) => {
      const timeB = new Date(b.date).getTime() || 0;
      const timeA = new Date(a.date).getTime() || 0;
      return timeB - timeA;
    });

    return entries;
  }, [orders, sales, expenses, employees]);

  const filteredLedgerAll = useMemo(() => {
    const q = ledgerSearch.trim().toLowerCase();
    return ledgerEntries.filter((entry) => {
      const matchesSearch =
        !q ||
        entry.title.toLowerCase().includes(q) ||
        entry.category.toLowerCase().includes(q);
      const matchesAccount =
        ledgerAccountFilter === "all" || entry.account === ledgerAccountFilter;
      const matchesType =
        ledgerTypeFilter === "all" || entry.type === ledgerTypeFilter;
      return matchesSearch && matchesAccount && matchesType;
    });
  }, [ledgerEntries, ledgerSearch, ledgerAccountFilter, ledgerTypeFilter]);

  const filteredLedger = useMemo(
    () => filteredLedgerAll.slice(0, 80),
    [filteredLedgerAll],
  );

  // --- Unified Analytics Logic ---
  const analytics = useMemo(() => {
    const now = new Date();
    const currentMonth = now.getMonth();
    const currentYear = now.getFullYear();

    const isWithinTime = (dateStr: string) => {
      if (timeFilter === "ALL") return true;
      const d = new Date(dateStr);
      return d.getMonth() === currentMonth && d.getFullYear() === currentYear;
    };

    // 1. Tailoring Financials (Revenue)
    let tailoringRevenue = 0;
    let tailoringDebt = 0;
    let tailoringCount = 0;
    let tailoringActive = 0;

    orders.forEach((o) => {
      if (o.isDeleted) return;
      if (!isWithinTime(o.receivedDate)) return; // Filter logic

      const deposit = parseFloat(o.deposit || "0");
      const price = parseFloat(o.price || "0");
      const discount = parseFloat(o.discount || "0");
      const remaining = Math.max(0, price - discount - deposit);

      tailoringRevenue += deposit;
      tailoringDebt += remaining;
      tailoringCount++;
      if (
        o.status === OrderStatus.IN_PROGRESS ||
        o.status === OrderStatus.PENDING
      )
        tailoringActive++;
    });

    // 2. POS Sales (Revenue, Cost, Profit, Discounts, Tax, Returns, Payment Methods, Top Items)
    let salesRevenue = 0;
    let salesCostOfGoods = 0;
    let salesGrossProfit = 0;
    let salesCount = 0;
    let posGrossSales = 0;
    let posTotalDiscounts = 0;
    let posDiscountsCount = 0;
    let posTotalTax = 0;
    let posReturnsCount = 0;
    let posReturnsAmount = 0;
    const posPaymentBreakdown = {
      cash: 0,
      card: 0,
      transfer: 0,
      credit: 0,
    };
    const topPosItemsMap = new Map<
      string,
      {
        itemId: string;
        name: string;
        qtySold: number;
        revenue: number;
        cost: number;
        profit: number;
      }
    >();

    sales.forEach((s) => {
      if (s.isDeleted) return;
      if (!isWithinTime(s.date)) return;

      if (s.isReturn) {
        const retAmt = Math.abs(s.netAmount || 0);
        salesRevenue -= retAmt;
        posReturnsCount += 1;
        posReturnsAmount += retAmt;
        posTotalTax -= Math.abs(s.taxAmount || 0);
        const retCost =
          s.totalCost ??
          s.items.reduce((acc, i) => {
            const itemRef = inventory.find((inv) => inv.id === i.itemId);
            return acc + (i.purchasePrice || (itemRef ? itemRef.purchasePrice : 0)) * i.quantity;
          }, 0);
        const retProfit = s.profit !== undefined ? s.profit : retAmt - retCost;
        salesCostOfGoods -= Math.abs(retCost);
        salesGrossProfit -= Math.abs(retProfit);
        return;
      }

      salesRevenue += s.netAmount;
      salesCount++;
      posGrossSales += s.subtotal ?? s.totalAmount ?? s.netAmount;
      if ((s.discount || 0) > 0) {
        posTotalDiscounts += s.discount || 0;
        posDiscountsCount += 1;
      }
      posTotalTax += s.taxAmount || 0;

      if (s.payments && s.payments.length > 0) {
        s.payments.forEach((p) => {
          const amt = p.amount || 0;
          if (p.method === "cash") posPaymentBreakdown.cash += amt;
          else if (p.method === "visa" || p.method === "card")
            posPaymentBreakdown.card += amt;
          else if (p.method === "transfer") posPaymentBreakdown.transfer += amt;
          else if (p.method === "credit") posPaymentBreakdown.credit += amt;
        });
      } else {
        posPaymentBreakdown.cash += s.netAmount || 0;
      }

      // Calculate Real Profit based on snapshot purchase price & recorded profit (excl. tax)
      let cost = 0;
      if (s.totalCost !== undefined) {
        cost = s.totalCost;
      } else {
        s.items.forEach((i) => {
          const itemRef = inventory.find((inv) => inv.id === i.itemId);
          cost +=
            (i.purchasePrice || (itemRef ? itemRef.purchasePrice : 0)) *
            i.quantity;
        });
      }
      salesCostOfGoods += cost;
      salesGrossProfit += s.profit !== undefined ? s.profit : s.netAmount - cost;

      s.items.forEach((it) => {
        const itemRef = inventory.find((inv) => inv.id === it.itemId);
        const unitCost = it.purchasePrice ?? itemRef?.purchasePrice ?? 0;
        const qty = it.quantity || 1;
        const lineRev = (it.price || 0) * qty;
        const lineCost = unitCost * qty;
        const prev = topPosItemsMap.get(it.itemId) || {
          itemId: it.itemId,
          name: it.itemName || itemRef?.name || "صنف",
          qtySold: 0,
          revenue: 0,
          cost: 0,
          profit: 0,
        };
        prev.qtySold += qty;
        prev.revenue += lineRev;
        prev.cost += lineCost;
        prev.profit += lineRev - lineCost;
        topPosItemsMap.set(it.itemId, prev);
      });
    });

    const topSellingItems = Array.from(topPosItemsMap.values())
      .sort((a, b) => b.revenue - a.revenue)
      .slice(0, 12);
    const posAvgBasket = salesCount > 0 ? salesRevenue / salesCount : 0;
    const posProfitMarginPct =
      salesRevenue > 0 ? (salesGrossProfit / salesRevenue) * 100 : 0;

    // 3. Expenses, Treasury Breakdown & Payroll
    let totalOperationalExpenses = 0;
    let operationalExpensesCount = 0;
    let capitalDepositsTotal = 0;
    let partnerWithdrawalsTotal = 0;
    const expensesByCategory: Record<string, number> = {};
    const expensesByPaymentMethod = { cash: 0, visa: 0, transfer: 0 };

    expenses.forEach((e) => {
      if (e.isDeleted) return;
      if (!isWithinTime(e.date)) return;
      if (e.category === "deposit") {
        capitalDepositsTotal += e.amount;
        return;
      }
      if (e.category === "withdrawal") {
        partnerWithdrawalsTotal += e.amount;
        return;
      }
      if (e.category === "transfer") {
        return;
      }
      totalOperationalExpenses += e.amount;
      operationalExpensesCount += 1;
      expensesByCategory[e.category] =
        (expensesByCategory[e.category] || 0) + e.amount;
      const pm = e.paymentMethod || "cash";
      if (pm === "visa") expensesByPaymentMethod.visa += e.amount;
      else if (pm === "transfer") expensesByPaymentMethod.transfer += e.amount;
      else expensesByPaymentMethod.cash += e.amount;
    });

    const activeEmployeesList = employees.filter((e) => !e.isDeleted);
    const currentMonthPrefix = `${currentYear}-${String(currentMonth + 1).padStart(2, "0")}`;
    const todayYmdLocal = formatLocalYMD(now);
    const plus7Date = new Date(now);
    plus7Date.setDate(plus7Date.getDate() + 7);
    const plus7YmdLocal = formatLocalYMD(plus7Date);

    let currentBaseSalaries = 0;
    let currentAdditionsTotal = 0;
    let currentWithdrawalsTotal = 0;
    let currentPenaltiesTotal = 0;
    let currentNetPayableTotal = 0;
    let closedPayrollTotal = 0;
    let closedPayrollCount = 0;
    let totalAbsencesCount = 0;
    let totalSalariesPaid = 0;

    const employeePerformance = activeEmployeesList.map((emp) => {
      let additions = 0;
      let withdrawals = 0;
      let penalties = 0;
      (emp.transactions || []).forEach((t) => {
        if (t.type === "bonus" || t.type === "commission") {
          additions += t.amount;
        } else if (t.type === "withdrawal") {
          withdrawals += t.amount;
        } else {
          penalties += t.amount;
        }
      });

      const netPayable = (emp.salary || 0) + additions - withdrawals - penalties;
      const accruedCost = Math.max(0, (emp.salary || 0) + additions - penalties);

      const empHistory = (emp.payrollHistory || []).filter((ph) =>
        timeFilter === "ALL" ? true : isWithinTime(ph.closedDate),
      );
      const empClosedSum = empHistory.reduce((s, r) => s + (r.netSalary || 0), 0);

      const absencesInPeriod = (emp.absenceDates || []).filter((d: string) =>
        timeFilter === "ALL" ? true : d.startsWith(currentMonthPrefix),
      ).length;

      const assignedOrders = orders.filter(
        (o) => !o.isDeleted && o.assigneeId === emp.id && isWithinTime(o.receivedDate),
      );
      const completedOrdersCount = assignedOrders.filter(
        (o) => o.status === OrderStatus.COMPLETED || o.status === OrderStatus.DELIVERED,
      ).length;
      const productionValue = assignedOrders.reduce((sum, o) => {
        const net = Math.max(
          0,
          (parseFloat(o.price || "0") || 0) - (parseFloat(o.discount || "0") || 0),
        );
        return sum + net;
      }, 0);

      currentBaseSalaries += emp.salary || 0;
      currentAdditionsTotal += additions;
      currentWithdrawalsTotal += withdrawals;
      currentPenaltiesTotal += penalties;
      currentNetPayableTotal += netPayable;
      closedPayrollTotal += empClosedSum;
      closedPayrollCount += empHistory.length;
      totalAbsencesCount += absencesInPeriod;
      totalSalariesPaid += accruedCost + empClosedSum;

      return {
        id: emp.id,
        name: emp.name,
        phone: emp.phone,
        joinDate: emp.joinDate,
        salary: emp.salary || 0,
        additions,
        withdrawals,
        penalties,
        netPayable,
        absencesInPeriod,
        isAbsentToday: (emp.absenceDates || []).includes(todayYmdLocal),
        assignedOrdersCount: assignedOrders.length,
        completedOrdersCount,
        productionValue,
      };
    });

    // Work Calendar Operational Summary (always live/forward-looking)
    let todayDeliveriesCount = 0;
    let overdueDeliveriesCount = 0;
    let upcoming7DaysCount = 0;
    let urgentActiveCount = 0;

    orders.forEach((o) => {
      if (o.isDeleted) return;
      if (o.status === OrderStatus.DELIVERED) return;
      if (o.isUrgent) urgentActiveCount += 1;
      const d = (o.deliveryDate || "").slice(0, 10);
      if (!d) return;
      if (d === todayYmdLocal) todayDeliveriesCount += 1;
      else if (d < todayYmdLocal) overdueDeliveriesCount += 1;
      else if (d > todayYmdLocal && d <= plus7YmdLocal) upcoming7DaysCount += 1;
    });

    let todayRemindersCount = 0;
    let upcoming7RemindersCount = 0;
    notes.forEach((n) => {
      if (n.isDeleted || !n.reminderDate) return;
      const parsed = new Date(n.reminderDate);
      const ymd = !Number.isNaN(parsed.getTime())
        ? formatLocalYMD(parsed)
        : n.reminderDate.slice(0, 10);
      if (ymd === todayYmdLocal) todayRemindersCount += 1;
      else if (ymd > todayYmdLocal && ymd <= plus7YmdLocal) upcoming7RemindersCount += 1;
    });

    const absentTodayEmployees = activeEmployeesList.filter((emp) =>
      (emp.absenceDates || []).includes(todayYmdLocal),
    );

    // 4. Net Profit Calculation
    const totalRevenue = tailoringRevenue + salesRevenue;
    const totalCosts =
      salesCostOfGoods + totalOperationalExpenses + totalSalariesPaid;
    const netProfit = totalRevenue - totalCosts;

    // 5. Suppliers (Merchants) Analysis
    const suppliersMap = new Map<
      string,
      { name: string; stockValue: number; itemsCount: number }
    >();
    inventory.forEach((item) => {
      if (item.isDeleted) return;
      const supplierName = item.supplier?.trim() || "مورد عام";
      if (!suppliersMap.has(supplierName)) {
        suppliersMap.set(supplierName, {
          name: supplierName,
          stockValue: 0,
          itemsCount: 0,
        });
      }
      const entry = suppliersMap.get(supplierName)!;
      const stockQty = item.isService
        ? 0
        : item.instances.filter((i) => i.status === "available").length;
      entry.itemsCount += stockQty;
      entry.stockValue += stockQty * item.purchasePrice;
    });
    const topSuppliers = Array.from(suppliersMap.values()).sort(
      (a, b) => b.stockValue - a.stockValue,
    );

    // 6. Inventory Valuation & Smart 30-Day Reorder Radar
    const activeInventory = inventory.filter((i) => !i.isDeleted);
    const inventoryCostValue = activeInventory.reduce(
      (sum, i) =>
        sum +
        i.purchasePrice *
          (i.isService
            ? 0
            : i.instances.filter((x) => x.status === "available").length),
      0,
    );
    const inventorySellValue = activeInventory.reduce(
      (sum, i) =>
        sum +
        i.sellingPrice *
          (i.isService
            ? 0
            : i.instances.filter((x) => x.status === "available").length),
      0,
    );

    const thirtyDaysAgoMs = Date.now() - 30 * 24 * 60 * 60 * 1000;
    const sold30dMap = new Map<string, number>();
    sales.forEach((s) => {
      if (s.isDeleted || s.isReturn) return;
      const saleTs = new Date(s.date).getTime();
      if (!Number.isNaN(saleTs) && saleTs >= thirtyDaysAgoMs) {
        s.items.forEach((it) => {
          sold30dMap.set(
            it.itemId,
            (sold30dMap.get(it.itemId) || 0) + (it.quantity || 1),
          );
        });
      }
    });

    const reorderHorizonDays = Math.max(1, settings?.inventoryReorderDays ?? 14);
    const fallbackMinStock = settings?.defaultMinStockLevel ?? 3;
    const defaultThreshold = settings?.lowStockThreshold ?? 5;

    const reorderItems = activeInventory
      .filter((item) => !item.isDisabled && !item.isService)
      .map((item) => {
        const available = item.instances
          ? item.instances.filter((i) => i.status === "available").length
          : 0;
        const sold30d = sold30dMap.get(item.id) || 0;
        const dailyRate = sold30d / 30;
        const daysRemaining =
          dailyRate > 0 ? Math.floor(available / dailyRate) : null;
        const minLevel =
          item.minStockLevel !== undefined ? item.minStockLevel : fallbackMinStock;
        const needsReorder =
          (daysRemaining !== null && daysRemaining <= reorderHorizonDays) ||
          available <= minLevel;
        const suggestedOrderQty =
          dailyRate > 0
            ? Math.max(
                1,
                Math.ceil(dailyRate * Math.max(reorderHorizonDays, 14) - available),
              )
            : Math.max(1, minLevel * 2 - available);
        const estimatedReorderCost = suggestedOrderQty * (item.purchasePrice || 0);
        return {
          id: item.id,
          name: item.name,
          supplier: item.supplier?.trim() || "مورد عام",
          available,
          minLevel,
          sold30d,
          dailyRate,
          daysRemaining,
          needsReorder,
          suggestedOrderQty,
          estimatedReorderCost,
        };
      })
      .filter((x) => x.needsReorder)
      .sort((a, b) => {
        if (a.available === 0 && b.available > 0) return -1;
        if (b.available === 0 && a.available > 0) return 1;
        if (a.daysRemaining !== null && b.daysRemaining !== null) {
          return a.daysRemaining - b.daysRemaining;
        }
        if (a.daysRemaining !== null) return -1;
        if (b.daysRemaining !== null) return 1;
        return a.available - b.available;
      });

    const totalEstimatedReorderBudget = reorderItems.reduce(
      (sum, item) => sum + item.estimatedReorderCost,
      0,
    );

    // 7. Stocktaking Adjustments Log from inventory movements
    const stocktakingAdjustments: Array<{
      id: string;
      itemId: string;
      itemName: string;
      barcode: string;
      quantity: number;
      date: string;
      description: string;
      costImpact: number;
    }> = [];

    activeInventory.forEach((item) => {
      (item.movements || []).forEach((mv) => {
        if (mv.type !== "adjustment") return;
        if (!isWithinTime(mv.date)) return;
        stocktakingAdjustments.push({
          id: mv.id,
          itemId: item.id,
          itemName: item.name,
          barcode: item.baseBarcodePrefix || "-",
          quantity: mv.quantity,
          date: mv.date,
          description: mv.description || "تسوية جرد مخزني",
          costImpact: mv.quantity * (item.purchasePrice || 0),
        });
      });
    });

    stocktakingAdjustments.sort(
      (a, b) => (new Date(b.date).getTime() || 0) - (new Date(a.date).getTime() || 0),
    );
    const stocktakingNetQtyDiff = stocktakingAdjustments.reduce(
      (sum, a) => sum + a.quantity,
      0,
    );
    const stocktakingNetCostImpact = stocktakingAdjustments.reduce(
      (sum, a) => sum + a.costImpact,
      0,
    );

    // 8. POS Shifts Analysis
    const activeShiftLive = activeShift
      ? computeShiftLiveStats(activeShift, sales)
      : null;
    const filteredClosedShifts = shiftHistory.filter((sh) =>
      isWithinTime(sh.closedAt || sh.openedAt),
    );
    const shiftsTotalVariance = filteredClosedShifts.reduce(
      (sum, sh) => sum + (sh.variance || 0),
      0,
    );

    // 9. Active Debtors
    const debtorOrders = orders
      .filter((o) => {
        if (o.isDeleted) return false;
        if (!isWithinTime(o.receivedDate)) return false;
        const deposit = parseFloat(o.deposit || "0");
        const price = parseFloat(o.price || "0");
        const discount = parseFloat(o.discount || "0");
        const remaining = price - discount - deposit;
        return remaining > 0;
      })
      .sort((a, b) => {
        const balA =
          parseFloat(a.price || "0") -
          parseFloat(a.discount || "0") -
          parseFloat(a.deposit || "0");
        const balB =
          parseFloat(b.price || "0") -
          parseFloat(b.discount || "0") -
          parseFloat(b.deposit || "0");
        return balB - balA;
      });

    // 10. Low Stock Items & Active Employees
    const lowStockItems = activeInventory
      .filter((item) => !item.isDisabled && !item.isService)
      .map((item) => {
        const availableCount = item.instances
          ? item.instances.filter((i) => i.status === "available").length
          : 0;
        const minLevel =
          item.minStockLevel !== undefined ? item.minStockLevel : defaultThreshold;
        return {
          id: item.id,
          name: item.name,
          availableCount,
          minLevel,
          supplier: item.supplier?.trim() || "مورد عام",
        };
      })
      .filter((x) => x.availableCount <= x.minLevel)
      .sort((a, b) => a.availableCount - b.availableCount);

    return {
      totalRevenue,
      tailoringRevenue,
      salesRevenue,
      salesGrossProfit,
      totalCosts,
      salesCostOfGoods,
      totalOperationalExpenses,
      operationalExpensesCount,
      capitalDepositsTotal,
      partnerWithdrawalsTotal,
      expensesByPaymentMethod,
      totalSalariesPaid,
      currentBaseSalaries,
      currentAdditionsTotal,
      currentWithdrawalsTotal,
      currentPenaltiesTotal,
      currentNetPayableTotal,
      closedPayrollTotal,
      closedPayrollCount,
      totalAbsencesCount,
      employeePerformance,
      todayDeliveriesCount,
      overdueDeliveriesCount,
      upcoming7DaysCount,
      urgentActiveCount,
      todayRemindersCount,
      upcoming7RemindersCount,
      absentTodayEmployees,
      netProfit,
      tailoringDebt,
      tailoringCount,
      tailoringActive,
      salesCount,
      posGrossSales,
      posTotalDiscounts,
      posDiscountsCount,
      posTotalTax,
      posReturnsCount,
      posReturnsAmount,
      posAvgBasket,
      posProfitMarginPct,
      posPaymentBreakdown,
      topSellingItems,
      inventoryCostValue,
      inventorySellValue,
      topSuppliers,
      reorderHorizonDays,
      reorderItems,
      totalEstimatedReorderBudget,
      stocktakingAdjustments,
      stocktakingNetQtyDiff,
      stocktakingNetCostImpact,
      activeShiftLive,
      filteredClosedShifts,
      shiftsTotalVariance,
      expensesByCategory,
      debtorOrders,
      lowStockItems,
      activeEmployeesList,
    };
  }, [
    orders,
    sales,
    expenses,
    inventory,
    employees,
    notes,
    timeFilter,
    settings?.lowStockThreshold,
    settings?.defaultMinStockLevel,
    settings?.inventoryReorderDays,
    activeShift,
    shiftHistory,
  ]);

  const todayStats = useMemo(() => {
    const todayLocal = formatLocalYMD(new Date());
    const isSameLocalDay = (dateStr?: string) => {
      if (!dateStr) return false;
      const parsed = new Date(dateStr);
      if (!Number.isNaN(parsed.getTime())) {
        return formatLocalYMD(parsed) === todayLocal;
      }
      return dateStr.startsWith(todayLocal);
    };

    const todaySales = sales.filter((s) => !s.isDeleted && isSameLocalDay(s.date));
    const totalAmount = todaySales.reduce(
      (sum, s) => sum + (s.isReturn ? -Math.abs(s.netAmount || 0) : s.netAmount),
      0,
    );
    const totalProfit = todaySales.reduce((sum, s) => sum + (s.profit || 0), 0);
    const count = todaySales.length;

    const todayOrders = orders.filter(
      (o) => !o.isDeleted && isSameLocalDay(o.receivedDate),
    );
    const todayOrdersCount = todayOrders.length;
    const todayOrdersDeposits = todayOrders.reduce(
      (sum, o) => sum + (parseFloat(o.deposit || "0") || 0),
      0,
    );

    return {
      totalAmount,
      totalProfit,
      count,
      todayOrdersCount,
      todayOrdersDeposits,
    };
  }, [sales, orders]);

  const handlePrintClick = async () => {
    const appName = settings.appName || "أندرو";
    const blackLogo = await convertLogoToBlackDataUrl(
      settings?.logo || "./logo.png",
    );
    const reportTitle =
      activeTab === "overview"
        ? "تقرير الأداء ومؤشرات العمل الموحدة"
        : activeTab === "finance"
          ? "التحليلات والتقارير المالية التفصيلية"
          : activeTab === "pos"
            ? "تقرير الكاشير والورديات وتسويات الجرد"
            : activeTab === "inventory"
              ? "تقرير حركة المخزون والموردين وإعادة الطلب"
              : "تقرير إنتاجية الخياطة وشؤون الموظفين";

    const isMonth = timeFilter === "MONTH";
    const periodStr = isMonth ? "الشهر الحالي" : "كل الفترات";

    let expensesRows = "";
    Object.entries(analytics.expensesByCategory)
      .sort((a, b) => b[1] - a[1])
      .forEach(([cat, amount]) => {
        expensesRows += `
           <tr>
             <td>${escapeHtml(getCategoryLabel(cat))}</td>
             <td class="num">${amount.toLocaleString()} ج.م</td>
             <td class="num">${analytics.totalOperationalExpenses > 0 ? ((amount / analytics.totalOperationalExpenses) * 100).toFixed(1) : 0}%</td>
           </tr>
         `;
      });

    let suppliersRows = "";
    analytics.topSuppliers.slice(0, 12).forEach((sup, idx) => {
      suppliersRows += `
         <tr>
           <td class="num">${idx + 1}</td>
           <td>${escapeHtml(sup.name)}</td>
           <td class="num">${sup.itemsCount} قطعة</td>
           <td class="num">${sup.stockValue.toLocaleString()} ج.م</td>
         </tr>
       `;
    });

    let reorderRows = "";
    analytics.reorderItems.slice(0, 20).forEach((item, idx) => {
      reorderRows += `
         <tr>
           <td class="num">${idx + 1}</td>
           <td>${escapeHtml(item.name)}</td>
           <td>${escapeHtml(item.supplier)}</td>
           <td class="num">${item.available}</td>
           <td class="num">${item.sold30d}</td>
           <td class="num">${item.daysRemaining !== null ? `${item.daysRemaining} يوم` : "وصل للحد الأدنى"}</td>
           <td class="num" style="color: #d97706; font-weight: 800;">+${item.suggestedOrderQty}</td>
           <td class="num">${Math.round(item.estimatedReorderCost).toLocaleString()} ج.م</td>
         </tr>
       `;
    });

    let lowStockRows = "";
    analytics.lowStockItems.slice(0, 15).forEach((item, idx) => {
      lowStockRows += `
         <tr>
           <td class="num">${idx + 1}</td>
           <td>${escapeHtml(item.name)}</td>
           <td>${escapeHtml(item.supplier)}</td>
           <td class="num" style="color: #dc2626; font-weight: 800;">${item.availableCount}</td>
           <td class="num">${item.minLevel}</td>
         </tr>
       `;
    });

    let topPosItemsRows = "";
    analytics.topSellingItems.slice(0, 12).forEach((it, idx) => {
      topPosItemsRows += `
        <tr>
          <td class="num">${idx + 1}</td>
          <td>${escapeHtml(it.name)}</td>
          <td class="num">${it.qtySold}</td>
          <td class="num">${it.revenue.toLocaleString()} ج.م</td>
          <td class="num" style="color: ${it.profit >= 0 ? "#16a34a" : "#dc2626"}; font-weight: 700;">${it.profit.toLocaleString()} ج.م</td>
        </tr>
      `;
    });

    let shiftsRows = "";
    analytics.filteredClosedShifts.slice(0, 15).forEach((sh) => {
      const variance = sh.variance || 0;
      shiftsRows += `
        <tr>
          <td class="num">${new Date(sh.openedAt).toLocaleDateString("ar-EG")}</td>
          <td class="num">${sh.salesCount}</td>
          <td class="num">${(sh.expectedCash || 0).toLocaleString()} ج.م</td>
          <td class="num">${(sh.actualCash ?? sh.expectedCash ?? 0).toLocaleString()} ج.م</td>
          <td class="num" style="color: ${variance === 0 ? "#16a34a" : variance > 0 ? "#2563eb" : "#dc2626"}; font-weight: 800;">${variance > 0 ? "+" : ""}${variance.toLocaleString()} ج.م</td>
          <td>${escapeHtml(sh.notes || "-")}</td>
        </tr>
      `;
    });

    let stocktakingAdjRows = "";
    analytics.stocktakingAdjustments.slice(0, 25).forEach((adj) => {
      stocktakingAdjRows += `
        <tr>
          <td class="num">${new Date(adj.date).toLocaleDateString("ar-EG")}</td>
          <td>${escapeHtml(adj.itemName)}</td>
          <td class="num" dir="ltr" style="text-align: right;">${escapeHtml(adj.barcode)}</td>
          <td class="num" style="color: ${adj.quantity >= 0 ? "#16a34a" : "#dc2626"}; font-weight: 800;">${adj.quantity > 0 ? "+" : ""}${adj.quantity}</td>
          <td class="num">${adj.costImpact > 0 ? "+" : ""}${Math.round(adj.costImpact).toLocaleString()} ج.م</td>
          <td>${escapeHtml(adj.description)}</td>
        </tr>
      `;
    });

    let debtorsRows = "";
    analytics.debtorOrders.slice(0, 15).forEach((o) => {
      const remaining = Math.max(
        0,
        parseFloat(o.price || "0") -
          parseFloat(o.discount || "0") -
          parseFloat(o.deposit || "0"),
      );
      debtorsRows += `
         <tr>
           <td>${escapeHtml(o.customerName)}</td>
           <td dir="ltr" class="num" style="text-align: right;">${escapeHtml(o.phone || "-")}</td>
           <td>${escapeHtml(o.orderType)}</td>
           <td class="num" style="color:#dc2626; font-weight:bold;">${remaining.toLocaleString()} ج.م</td>
         </tr>
       `;
    });

    let employeesRows = "";
    analytics.employeePerformance.slice(0, 25).forEach((emp, idx) => {
      employeesRows += `
        <tr>
          <td class="num">${idx + 1}</td>
          <td>${escapeHtml(emp.name)}</td>
          <td class="num">${emp.salary.toLocaleString()} ج.م</td>
          <td class="num" style="color:#16a34a;">+${emp.additions.toLocaleString()}</td>
          <td class="num" style="color:#dc2626;">-${(emp.withdrawals + emp.penalties).toLocaleString()}</td>
          <td class="num" style="font-weight: 800;">${emp.netPayable.toLocaleString()} ج.م</td>
          <td class="num">${emp.absencesInPeriod} يوم</td>
          <td class="num">${emp.completedOrdersCount} / ${emp.assignedOrdersCount}</td>
        </tr>
      `;
    });

    let tabSpecificContent = "";

    if (activeTab === "overview" || activeTab === "finance") {
      tabSpecificContent = `
        ${
          activeTab === "finance"
            ? `
          <div class="section-title">أرصدة الخزينة والحسابات الجارية</div>
          <div class="grid">
            <div class="card">
              <div class="card-title">صندوق النقدية (كاش)</div>
              <div class="card-value num" style="color: ${treasuryBalances.cash >= 0 ? "#16a34a" : "#dc2626"};">${treasuryBalances.cash.toLocaleString()} ج.م</div>
            </div>
            <div class="card">
              <div class="card-title">رصيد البنك والفيزا</div>
              <div class="card-value num" style="color: #2563eb;">${treasuryBalances.bank.toLocaleString()} ج.م</div>
            </div>
            <div class="card">
              <div class="card-title">مستحقات وديون العملاء</div>
              <div class="card-value num" style="color: #d97706;">${treasuryBalances.debts.toLocaleString()} ج.م</div>
            </div>
            <div class="card">
              <div class="card-title">إجمالي السيولة الفعلية</div>
              <div class="card-value num">${treasuryBalances.total.toLocaleString()} ج.م</div>
            </div>
          </div>
        `
            : ""
        }
        <div class="section-title">بنود الدخل والتكاليف ومؤشرات الكاشير (${periodStr})</div>
        <table>
          <thead>
            <tr>
              <th>البند والبيان المالي</th>
              <th>القيمة الإجمالية</th>
              <th>النسبة / الملاحظة</th>
            </tr>
          </thead>
          <tbody>
            <tr style="background-color: #f0fdf4; font-weight: bold; color: #166534;">
              <td>إجمالي الإيرادات والدخل</td>
              <td class="num">${analytics.totalRevenue.toLocaleString()} ج.م</td>
              <td class="num">100%</td>
            </tr>
            <tr>
              <td style="padding-right: 20px;">• إيراد قسم الخياطة والتفصيل</td>
              <td class="num">${analytics.tailoringRevenue.toLocaleString()} ج.م</td>
              <td class="num">${analytics.totalRevenue > 0 ? ((analytics.tailoringRevenue / analytics.totalRevenue) * 100).toFixed(1) : 0}%</td>
            </tr>
            <tr>
              <td style="padding-right: 20px;">• صافي مبيعات قسم الكاشير (${analytics.salesCount} فاتورة)</td>
              <td class="num">${analytics.salesRevenue.toLocaleString()} ج.م</td>
              <td class="num">${analytics.totalRevenue > 0 ? ((analytics.salesRevenue / analytics.totalRevenue) * 100).toFixed(1) : 0}%</td>
            </tr>
            <tr>
              <td style="padding-right: 20px;">• خصومات الكاشير المطبقة (${analytics.posDiscountsCount} فاتورة)</td>
              <td class="num" style="color: #d97706;">-${analytics.posTotalDiscounts.toLocaleString()} ج.م</td>
              <td class="num">من إجمالي ${analytics.posGrossSales.toLocaleString()} ج.م</td>
            </tr>
            <tr>
              <td style="padding-right: 20px;">• ضريبة القيمة المضافة المحصلة (VAT)</td>
              <td class="num" style="color: #2563eb;">${analytics.posTotalTax.toLocaleString()} ج.م</td>
              <td class="num">${settings.taxInclusive ? "شاملة داخل السعر" : "مضافة فوق الصافي"}</td>
            </tr>
            <tr>
              <td style="padding-right: 20px;">• مرتجعات الكاشير (${analytics.posReturnsCount} حركة)</td>
              <td class="num" style="color: #dc2626;">-${analytics.posReturnsAmount.toLocaleString()} ج.م</td>
              <td class="num">مخصومة من المبيعات</td>
            </tr>
            <tr style="background-color: #fef2f2; font-weight: bold; color: #991b1b;">
              <td>إجمالي التكاليف والمصروفات</td>
              <td class="num">${analytics.totalCosts.toLocaleString()} ج.م</td>
              <td class="num">${analytics.totalRevenue > 0 ? ((analytics.totalCosts / analytics.totalRevenue) * 100).toFixed(1) : 0}%</td>
            </tr>
            <tr>
              <td style="padding-right: 20px;">• تكلفة البضائع المبيعة (COGS)</td>
              <td class="num">${analytics.salesCostOfGoods.toLocaleString()} ج.م</td>
              <td class="num">${analytics.totalRevenue > 0 ? ((analytics.salesCostOfGoods / analytics.totalRevenue) * 100).toFixed(1) : 0}%</td>
            </tr>
            <tr>
              <td style="padding-right: 20px;">• مصاريف التشغيل والفواتير والصيانة</td>
              <td class="num">${analytics.totalOperationalExpenses.toLocaleString()} ج.م</td>
              <td class="num">${analytics.totalRevenue > 0 ? ((analytics.totalOperationalExpenses / analytics.totalRevenue) * 100).toFixed(1) : 0}%</td>
            </tr>
            <tr>
              <td style="padding-right: 20px;">• رواتب ومستحقات الموظفين</td>
              <td class="num">${analytics.totalSalariesPaid.toLocaleString()} ج.م</td>
              <td class="num">${analytics.totalRevenue > 0 ? ((analytics.totalSalariesPaid / analytics.totalRevenue) * 100).toFixed(1) : 0}%</td>
            </tr>
            <tr style="background-color: #fef3c7; font-weight: 800; color: #92400e; font-size: 13px;">
              <td>صافي الربح النهائي</td>
              <td class="num">${analytics.netProfit.toLocaleString()} ج.م</td>
              <td class="num">${analytics.totalRevenue > 0 ? ((analytics.netProfit / analytics.totalRevenue) * 100).toFixed(1) : 0}%</td>
            </tr>
          </tbody>
        </table>
      `;

      if (expensesRows || analytics.totalOperationalExpenses > 0) {
        tabSpecificContent += `
          <div class="section-title">تفصيل المصروفات والتشغيل وحسابات الصرف (${analytics.operationalExpensesCount} بند)</div>
          <div class="grid">
            <div class="card">
              <div class="card-title">مصروفات الكاش</div>
              <div class="card-value num">${analytics.expensesByPaymentMethod.cash.toLocaleString()} ج.م</div>
            </div>
            <div class="card">
              <div class="card-title">مصروفات الفيزا / البطاقة</div>
              <div class="card-value num" style="color:#2563eb;">${analytics.expensesByPaymentMethod.visa.toLocaleString()} ج.م</div>
            </div>
            <div class="card">
              <div class="card-title">تحويلات بنكية</div>
              <div class="card-value num" style="color:#d97706;">${analytics.expensesByPaymentMethod.transfer.toLocaleString()} ج.م</div>
            </div>
            <div class="card">
              <div class="card-title">تمويل (+) / مسحوبات (-)</div>
              <div class="card-value num" style="font-size:13px;">+${analytics.capitalDepositsTotal.toLocaleString()} / -${analytics.partnerWithdrawalsTotal.toLocaleString()}</div>
            </div>
          </div>
          ${
            expensesRows
              ? `<table>
            <thead>
              <tr>
                <th>القسم / البند</th>
                <th>القيمة المنصرفة</th>
                <th>النسبة من إجمالي المصروفات</th>
              </tr>
            </thead>
            <tbody>
              ${expensesRows}
            </tbody>
          </table>`
              : ""
          }
        `;
      }

      if (activeTab === "overview") {
        tabSpecificContent += `
          <div class="section-title">حالة تقويم العمل وشؤون الموظفين اليومية</div>
          <div class="grid">
            <div class="card">
              <div class="card-title">تسليمات اليوم / متأخرة</div>
              <div class="card-value num">${analytics.todayDeliveriesCount} / <span style="color:#dc2626;">${analytics.overdueDeliveriesCount}</span></div>
            </div>
            <div class="card">
              <div class="card-title">تسليمات 7 أيام وتذكيرات</div>
              <div class="card-value num">${analytics.upcoming7DaysCount} طلب · ${analytics.todayRemindersCount + analytics.upcoming7RemindersCount} تذكير</div>
            </div>
            <div class="card">
              <div class="card-title">صافي مستحقات الموظفين</div>
              <div class="card-value num" style="color:#2563eb;">${analytics.currentNetPayableTotal.toLocaleString()} ج.م</div>
            </div>
            <div class="card">
              <div class="card-title">غياب اليوم / الشهر</div>
              <div class="card-value num">${analytics.absentTodayEmployees.length} اليوم · ${analytics.totalAbsencesCount} بالفترة</div>
            </div>
          </div>
        `;
      }
    } else if (activeTab === "pos") {
      tabSpecificContent = `
        <div class="section-title">ملخص أداء الكاشير والضرائب والخصومات</div>
        <div class="grid">
          <div class="card">
            <div class="card-title">صافي مبيعات الكاشير (${analytics.salesCount} فاتورة)</div>
            <div class="card-value num" style="color: #2563eb;">${analytics.salesRevenue.toLocaleString()} ج.م</div>
          </div>
          <div class="card">
            <div class="card-title">صافي ربح الكاشير (${analytics.posProfitMarginPct.toFixed(1)}%)</div>
            <div class="card-value num" style="color: #16a34a;">${analytics.salesGrossProfit.toLocaleString()} ج.م</div>
          </div>
          <div class="card">
            <div class="card-title">إجمالي الخصومات الممنوحة</div>
            <div class="card-value num" style="color: #d97706;">${analytics.posTotalDiscounts.toLocaleString()} ج.م</div>
          </div>
          <div class="card">
            <div class="card-title">الضرائب / المرتجعات</div>
            <div class="card-value num" style="color: #dc2626;">+${analytics.posTotalTax.toLocaleString()} / -${analytics.posReturnsAmount.toLocaleString()}</div>
          </div>
        </div>

        <div class="section-title">أكثر الأصناف مبيعاً في الكاشير</div>
        <table>
          <thead>
            <tr>
              <th style="width: 45px;">#</th>
              <th>اسم الصنف</th>
              <th>الكمية</th>
              <th>إجمالي المبيعات</th>
              <th>صافي الربح</th>
            </tr>
          </thead>
          <tbody>
            ${topPosItemsRows || '<tr><td colspan="5" style="text-align:center;">لا توجد مبيعات كاشير خلال هذه الفترة</td></tr>'}
          </tbody>
        </table>

        <div class="section-title">سجل الورديات ومطابقة درج النقدية (${analytics.filteredClosedShifts.length} وردية مغلقة)</div>
        <table>
          <thead>
            <tr>
              <th>التاريخ</th>
              <th>عدد الفواتير</th>
              <th>المتوقع بالدرج</th>
              <th>الفعلي عند الإغلاق</th>
              <th>الفرق (عجز/زيادة)</th>
              <th>ملاحظات</th>
            </tr>
          </thead>
          <tbody>
            ${shiftsRows || '<tr><td colspan="6" style="text-align:center;">لا توجد ورديات مغلقة مسجلة في هذه الفترة</td></tr>'}
          </tbody>
        </table>

        <div class="section-title">سجل تسويات الجرد والتعديلات المخزنية (${analytics.stocktakingAdjustments.length})</div>
        <table>
          <thead>
            <tr>
              <th>التاريخ</th>
              <th>الصنف</th>
              <th>الباركود</th>
              <th>فرق الكمية</th>
              <th>الأثر المالي (بالتكلفة)</th>
              <th>الوصف / سبب التسوية</th>
            </tr>
          </thead>
          <tbody>
            ${stocktakingAdjRows || '<tr><td colspan="6" style="text-align:center;">لا توجد تسويات جرد مسجلة في هذه الفترة</td></tr>'}
          </tbody>
        </table>
      `;
    } else if (activeTab === "inventory") {
      tabSpecificContent = `
        <div class="section-title">إحصاءات قيمة البضاعة والربحية</div>
        <div class="grid">
          <div class="card">
            <div class="card-title">قيمة المخزون بسعر الشراء</div>
            <div class="card-value num">${analytics.inventoryCostValue.toLocaleString()} ج.م</div>
          </div>
          <div class="card">
            <div class="card-title" style="color: #16a34a;">المخزون بسعر البيع المتوقع</div>
            <div class="card-value num" style="color: #16a34a;">${analytics.inventorySellValue.toLocaleString()} ج.م</div>
          </div>
          <div class="card">
            <div class="card-title" style="color: #2563eb;">هامش الأرباح الكامن</div>
            <div class="card-value num" style="color: #2563eb;">${(analytics.inventorySellValue - analytics.inventoryCostValue).toLocaleString()} ج.م</div>
          </div>
          <div class="card">
            <div class="card-title">تكلفة إعادة الطلب العاجلة</div>
            <div class="card-value num" style="color: #d97706;">${Math.round(analytics.totalEstimatedReorderBudget).toLocaleString()} ج.م</div>
          </div>
        </div>

        <div class="section-title">رادار إعادة الطلب الذكي (أفق تغطية ${analytics.reorderHorizonDays} يوم — ${analytics.reorderItems.length} صنف)</div>
        <table>
          <thead>
            <tr>
              <th style="width: 45px;">#</th>
              <th>اسم الصنف</th>
              <th>المورد</th>
              <th>المتاح</th>
              <th>سحب 30 يوم</th>
              <th>الرصيد يكفي</th>
              <th>المقترح للطلب</th>
              <th>التكلفة التقديرية</th>
            </tr>
          </thead>
          <tbody>
            ${reorderRows || '<tr><td colspan="8" style="text-align:center; color:#16a34a; font-weight:bold;">جميع الأصناف تغطي أفق الأيام المستهدف</td></tr>'}
          </tbody>
        </table>

        <div class="section-title">كبار موردي مشغل ${escapeHtml(appName)}</div>
        <table>
          <thead>
            <tr>
              <th style="width: 50px;">#</th>
              <th>المورد</th>
              <th>القطع المتوفرة بالمخزن</th>
              <th>قيمة بضاعة المورد الكلية</th>
            </tr>
          </thead>
          <tbody>
            ${suppliersRows || '<tr><td colspan="4" style="text-align:center;">لا توجد سجلات مورّدين نشطة حالياً</td></tr>'}
          </tbody>
        </table>

        <div class="section-title">تنبيهات نواقص المخزون (${analytics.lowStockItems.length} صنف)</div>
        <table>
          <thead>
            <tr>
              <th style="width: 50px;">#</th>
              <th>اسم الصنف</th>
              <th>المورد</th>
              <th>المتوفر حالياً</th>
              <th>الحد الأدنى</th>
            </tr>
          </thead>
          <tbody>
            ${lowStockRows || '<tr><td colspan="5" style="text-align:center; color:#16a34a; font-weight:bold;">جميع الأصناف فوق الحد الأدنى للمخزون</td></tr>'}
          </tbody>
        </table>
      `;
    } else if (activeTab === "tailoring") {
      tabSpecificContent = `
        <div class="section-title">مؤشرات تقويم العمل وإنتاجية قسم الخياطة</div>
        <div class="grid">
          <div class="card">
            <div class="card-title">طلبات الفترة / النشطة</div>
            <div class="card-value num">${analytics.tailoringCount} / <span style="color:#2563eb;">${analytics.tailoringActive}</span></div>
          </div>
          <div class="card">
            <div class="card-title" style="color:#d97706">تسليمات اليوم / متأخرة</div>
            <div class="card-value num">${analytics.todayDeliveriesCount} / <span style="color:#dc2626;">${analytics.overdueDeliveriesCount}</span></div>
          </div>
          <div class="card">
            <div class="card-title" style="color:#dc2626">ديون معلقة بذمة العملاء</div>
            <div class="card-value num" style="color:#dc2626">${analytics.tailoringDebt.toLocaleString()} ج.م</div>
          </div>
          <div class="card">
            <div class="card-title">تكلفة الرواتب / صافي المتبقي</div>
            <div class="card-value num" style="font-size:13px;">${analytics.totalSalariesPaid.toLocaleString()} / ${analytics.currentNetPayableTotal.toLocaleString()} ج.م</div>
          </div>
        </div>

        <div class="section-title">أهم حسابات مديونية العملاء المعلقة</div>
        <table>
          <thead>
            <tr>
              <th>اسم العميل</th>
              <th style="text-align: right;">الهاتف</th>
              <th>نوع التفصيل والطلب</th>
              <th>المبلغ المعلق المتبقي</th>
            </tr>
          </thead>
          <tbody>
            ${debtorsRows || '<tr><td colspan="4" style="text-align:center; color:#16a34a; font-weight:bold;">جميع حسابات العملاء مستوفية الدفع بالكامل</td></tr>'}
          </tbody>
        </table>

        <div class="section-title">بيان الموظفين والرواتب والغياب والإنتاج (${analytics.employeePerformance.length})</div>
        <table>
          <thead>
            <tr>
              <th style="width: 40px;">#</th>
              <th>اسم الموظف</th>
              <th>الأساسي</th>
              <th>حوافز وعمولات</th>
              <th>سلف وخصومات</th>
              <th>صافي المستحق</th>
              <th>الغياب</th>
              <th>الإنجاز (جاهز/مسند)</th>
            </tr>
          </thead>
          <tbody>
            ${employeesRows || '<tr><td colspan="8" style="text-align:center;">لا توجد سجلات موظفين نشطة حالياً</td></tr>'}
          </tbody>
        </table>
      `;
    }

    const htmlContent = `
    <!DOCTYPE html>
    <html lang="ar" dir="rtl">
    <head>
      <meta charset="UTF-8">
      <title>${reportTitle}</title>
      <link href="https://fonts.googleapis.com/css2?family=Cairo:wght@400;600;700;800&display=swap" rel="stylesheet">
      <style>
        @page { size: A4; margin: 14mm; }
        html, body {
          width: 100%;
          height: auto;
          margin: 0;
          padding: 0;
          background: #fff;
          font-family: 'Cairo', sans-serif;
          direction: rtl;
          color: #1e293b;
          overflow: visible !important;
          -webkit-print-color-adjust: exact;
          print-color-adjust: exact;
        }
        *, p, span, div, td, th, h1 {
          overflow: visible !important;
          text-overflow: clip !important;
        }
        @media print {
          html, body, *, .container {
            overflow: visible !important;
            text-overflow: clip !important;
          }
        }
        .num { font-variant-numeric: tabular-nums; }
        .container {
          padding: 10px;
          box-sizing: border-box;
          overflow: visible !important;
        }
        .header {
          display: flex;
          justify-content: space-between;
          align-items: center;
          border-bottom: 2px dashed #cbd5e1;
          padding-bottom: 16px;
          margin-bottom: 22px;
          gap: 16px;
        }
        .header-brand {
          display: flex;
          align-items: center;
          gap: 12px;
        }
        .shop-info h1 {
          font-size: 20px;
          font-weight: 800;
          color: #0f172a;
          margin: 0;
        }
        .shop-info .subtitle {
          font-size: 11px;
          color: #475569;
          margin-top: 4px;
          font-weight: bold;
        }
        .report-meta {
          text-align: left;
          font-size: 11px;
          color: #475569;
          font-weight: 600;
          line-height: 1.6;
        }
        .badge {
          display: inline-block;
          background-color: #d97706;
          color: #fff;
          padding: 3px 8px;
          border-radius: 4px;
          font-weight: 700;
          font-size: 10px;
        }
        .grid {
          display: grid;
          grid-template-columns: repeat(4, 1fr);
          gap: 12px;
          margin-bottom: 22px;
        }
        .card {
          border: 1px solid #e2e8f0;
          border-radius: 8px;
          padding: 12px;
          background-color: #f8fafc;
          text-align: center;
        }
        .card-title {
          font-size: 10px;
          font-weight: bold;
          color: #64748b;
          margin-bottom: 4px;
        }
        .card-value {
          font-size: 16px;
          font-weight: 800;
          color: #0f172a;
        }
        .section-title {
          font-size: 13px;
          font-weight: 800;
          color: #0f172a;
          border-right: 3px solid #d97706;
          padding-right: 8px;
          margin-top: 20px;
          margin-bottom: 10px;
        }
        table {
          width: 100%;
          border-collapse: collapse;
          margin-bottom: 18px;
          font-size: 11px;
        }
        th {
          background-color: #f1f5f9;
          color: #334155;
          text-align: right;
          padding: 8px 10px;
          font-weight: bold;
          border-bottom: 2px solid #cbd5e1;
        }
        td {
          padding: 8px 10px;
          border-bottom: 1px solid #e2e8f0;
        }
        .footer {
          margin-top: 36px;
          border-top: 1px dashed #cbd5e1;
          padding-top: 12px;
          text-align: center;
          font-size: 10px;
          color: #64748b;
          font-weight: bold;
        }
      </style>
    </head>
    <body>
      <div class="container">
        <div class="header">
          <div class="header-brand">
            ${blackLogo ? `<img src="${blackLogo}" class="logo" style="width: 64px; height: 64px; object-fit: contain; background: transparent;" alt="Logo" />` : ""}
            <div class="shop-info">
              <h1>مشغل ${appName}</h1>
              <div class="subtitle">نظام إعداد التقارير الموحد والتحليلات الإدارية</div>
              <div style="margin-top:6px;"><span class="badge">الفترة: ${periodStr}</span></div>
            </div>
          </div>
          <div class="report-meta">
            <div>نوع التقرير: ${reportTitle}</div>
            <div class="num">تاريخ الاستخراج: ${new Date().toLocaleDateString("ar-EG")}</div>
            <div class="num">وقت الاستخراج: ${new Date().toLocaleTimeString("ar-EG", { hour: "2-digit", minute: "2-digit" })}</div>
          </div>
        </div>

        <div class="section-title">الملخص العام للمؤشرات والأرقام الرئيسية</div>
        <div class="grid">
          <div class="card">
            <div class="card-title">صافي الأرباح</div>
            <div class="card-value num" style="color: ${analytics.netProfit >= 0 ? "#16a34a" : "#dc2626"};">
              ${analytics.netProfit.toLocaleString()} ج.م
            </div>
          </div>
          <div class="card">
            <div class="card-title">إجمالي الإيرادات</div>
            <div class="card-value num" style="color: #2563eb;">${analytics.totalRevenue.toLocaleString()} ج.م</div>
          </div>
          <div class="card">
            <div class="card-title">إجمالي التكاليف والمصاريف</div>
            <div class="card-value num" style="color: #d97706;">${analytics.totalCosts.toLocaleString()} ج.م</div>
          </div>
          <div class="card">
            <div class="card-title">المخزون المتوفر (بسعر البيع)</div>
            <div class="card-value num" style="color: #7c3aed;">${analytics.inventorySellValue.toLocaleString()} ج.م</div>
          </div>
        </div>

        ${tabSpecificContent}

        <div class="footer">
          تم إصدار التقرير إلكترونياً من نظام ${appName} الموحد © ${new Date().getFullYear()}
        </div>
      </div>
    </body>
    </html>
    `;

    setPrintContent(htmlContent);
    setShowPrintPreview(true);
  };

  if (!isOpen) return null;

  const StatCard = ({
    title,
    value,
    subValue,
    icon: Icon,
    colorClass,
    delay = 0,
  }: any) => (
    <div
      className={`bg-white dark:bg-slate-800 p-5 rounded-2xl border border-slate-100 dark:border-slate-700 shadow-sm relative overflow-hidden group animate-slide-up`}
      style={{ animationDelay: `${delay}ms` }}
    >
      <div
        className={`absolute top-0 right-0 p-4 opacity-10 transform translate-x-2 -translate-y-2 group-hover:scale-110 transition-transform ${colorClass.replace("bg-", "text-")}`}
      >
        <Icon size={64} />
      </div>
      <div className="relative z-10">
        <div className="text-xs font-bold text-slate-400 mb-1 uppercase tracking-wider">
          {title}
        </div>
        <div
          className={`text-2xl lg:text-3xl font-black tabular-nums ${colorClass.includes("text-") ? colorClass.split(" ")[1] : "text-slate-800 dark:text-white"}`}
        >
          {value.toLocaleString()}{" "}
          <span className="text-xs font-normal opacity-70">ج.م</span>
        </div>
        {subValue && (
          <div className="mt-2 text-xs font-medium text-slate-500 dark:text-slate-400 flex items-center gap-1 tabular-nums">
            {subValue}
          </div>
        )}
      </div>
    </div>
  );

  return (
    <div className="fixed inset-0 bg-black/80 backdrop-blur-md flex items-center justify-center z-[90] p-0 md:p-6 animate-fade-in">
      <div className="bg-slate-50 dark:bg-slate-900 w-full h-full md:rounded-3xl md:h-[90vh] md:max-w-7xl shadow-2xl overflow-hidden flex flex-col relative">
        {/* Header */}
        <div className="bg-slate-900 p-2 pt-[calc(0.2rem+env(safe-area-inset-top))] md:pt-2 flex flex-col md:flex-row justify-between items-start md:items-center text-white shrink-0 gap-4">
          <div className="flex justify-between items-center w-full md:w-auto">
            <div className="flex items-center gap-3">
              <div className="bg-gradient-to-br from-amber-500 to-orange-600 p-2.5 rounded-xl text-white shadow-lg">
                <LayoutGrid size={24} />
              </div>
              <div>
                <h2 className="font-bold text-lg md:text-xl">
                  مركز التقارير الموحد
                </h2>
                <p className="text-xs text-slate-300 opacity-80">
                  نظام {settings.appName || "أندرو"} المالي والإداري
                </p>
              </div>
            </div>
            <button
              onClick={onClose}
              className="md:hidden hover:bg-white/10 p-2 rounded-full transition text-slate-400 hover:text-white"
            >
              <X size={24} />
            </button>
          </div>

          <div className="flex items-center justify-between md:justify-end gap-3 w-full md:w-auto overflow-x-auto no-scrollbar pb-1 md:pb-0">
            <div className="bg-slate-800 p-1 rounded-xl flex border border-slate-700 min-w-max">
              <button
                onClick={() => setTimeFilter("MONTH")}
                className={`px-4 py-1.5 rounded-lg text-xs font-bold transition ${timeFilter === "MONTH" ? "bg-amber-500 text-white shadow" : "text-slate-400 hover:text-white"}`}
              >
                الشهر الحالي
              </button>
              <button
                onClick={() => setTimeFilter("ALL")}
                className={`px-4 py-1.5 rounded-lg text-xs font-bold transition ${timeFilter === "ALL" ? "bg-amber-500 text-white shadow" : "text-slate-400 hover:text-white"}`}
              >
                كل الفترات
              </button>
            </div>

            <button
              onClick={handlePrintClick}
              className="flex items-center gap-2 bg-slate-800 hover:bg-slate-700 border border-slate-700 px-3.5 py-1.5 rounded-xl text-xs font-bold transition min-w-max text-slate-200 hover:text-white"
              title={settings?.skipPreviewForBarcodeAndThermal ? "الطباعة" : "معاينة الطباعة"}
            >
              <Printer size={16} />
              <span>
                {settings?.skipPreviewForBarcodeAndThermal ? "طباعة" : "معاينة / طباعة"}
              </span>
            </button>

            <button
              onClick={onClose}
              className="hidden md:flex hover:bg-white/10 p-2 rounded-full transition text-slate-400 hover:text-white"
            >
              <X size={24} />
            </button>
          </div>
        </div>

        {/* Sidebar + Content Layout */}
        <div className="flex-1 flex flex-col md:flex-row overflow-hidden">
          {/* Navigation (Sidebar Desktop / Swipeable Tablet-Mobile Strip) */}
          <div className="bg-white dark:bg-slate-900 border-b md:border-b-0 md:border-l border-slate-200 dark:border-slate-800 md:w-64 shrink-0 flex flex-col">
            <div className="p-2 md:hidden">
              <SwipeableStatsStrip className="flex items-center gap-1.5">
                {[
                  {
                    id: "overview",
                    label: "نظرة عامة",
                    icon: Activity,
                  },
                  {
                    id: "finance",
                    label: "الماليات",
                    icon: Wallet,
                  },
                  {
                    id: "pos",
                    label: "الكاشير والجرد",
                    icon: ShoppingCart,
                  },
                  {
                    id: "inventory",
                    label: "المخزون والتجار",
                    icon: Box,
                  },
                  {
                    id: "tailoring",
                    label: "الخياطة والموظفين",
                    icon: Scissors,
                  },
                ].map((tab) => (
                  <button
                    key={tab.id}
                    ref={(el) => {
                      tabButtonRefs.current[tab.id] = el;
                    }}
                    onClick={() => setActiveTab(tab.id as any)}
                    className={`min-h-[44px] shrink-0 flex items-center gap-2 px-3.5 py-2.5 rounded-xl text-xs font-bold transition-all whitespace-nowrap ${
                      activeTab === tab.id
                        ? "bg-amber-50 dark:bg-amber-900/15 text-amber-600 dark:text-amber-400 border border-amber-200 dark:border-amber-800 shadow-sm"
                        : "text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-800/70 border border-slate-200/60 dark:border-slate-800"
                    }`}
                  >
                    <tab.icon size={16} />
                    <span>{tab.label}</span>
                  </button>
                ))}
              </SwipeableStatsStrip>
            </div>
            <div className="hidden md:flex p-2 flex-col gap-1">
              {[
                {
                  id: "overview",
                  label: "نظرة عامة",
                  icon: Activity,
                  desc: "ملخص شامل",
                },
                {
                  id: "finance",
                  label: "الماليات",
                  icon: Wallet,
                  desc: "أرباح ومصروفات",
                },
                {
                  id: "pos",
                  label: "الكاشير والجرد",
                  icon: ShoppingCart,
                  desc: "ورديات وتسويات وعتاد",
                },
                {
                  id: "inventory",
                  label: "المخزون والتجار",
                  icon: Box,
                  desc: "رادار الطلب والموردين",
                },
                {
                  id: "tailoring",
                  label: "الخياطة والموظفين",
                  icon: Scissors,
                  desc: "إنتاجية ورواتب",
                },
              ].map((tab) => (
                <button
                  key={tab.id}
                  ref={(el) => {
                    tabButtonRefs.current[tab.id] = el;
                  }}
                  onClick={() => setActiveTab(tab.id as any)}
                  className={`flex items-center gap-3 px-4 py-3.5 rounded-xl text-sm font-bold transition-all whitespace-nowrap justify-start ${
                    activeTab === tab.id
                      ? "bg-amber-50 dark:bg-amber-900/10 text-amber-600 dark:text-amber-500 border border-amber-200 dark:border-amber-800 shadow-sm"
                      : "text-slate-500 hover:bg-slate-50 dark:hover:bg-slate-800 border border-transparent"
                  }`}
                >
                  <div
                    className={`p-1.5 rounded-lg ${activeTab === tab.id ? "bg-amber-200 dark:bg-amber-800 text-amber-700 dark:text-amber-300" : "bg-slate-100 dark:bg-slate-800"}`}
                  >
                    <tab.icon size={18} />
                  </div>
                  <div className="flex flex-col items-start">
                    <span>{tab.label}</span>
                    <span className="text-[10px] font-normal opacity-60">
                      {tab.desc}
                    </span>
                  </div>
                </button>
              ))}
            </div>
          </div>

          {/* Main View Area */}
          <div
            ref={statsScrollRef}
            onTouchStart={statsSwipeHandlers.onTouchStart}
            onTouchMove={statsSwipeHandlers.onTouchMove}
            onTouchEnd={statsSwipeHandlers.onTouchEnd}
            className="flex-1 overflow-y-auto p-4 md:p-8 custom-scrollbar bg-slate-50/50 dark:bg-slate-950 touch-pan-y"
          >
            {/* 1. OVERVIEW TAB */}
            {activeTab === "overview" && (
              <div className="space-y-6 max-w-6xl mx-auto">
                <div className="flex items-center gap-2 mb-2">
                  <Activity size={20} className="text-amber-500" />
                  <h3 className="font-bold text-slate-700 dark:text-white">
                    الملخص التنفيذي (
                    {timeFilter === "MONTH" ? "الشهر الحالي" : "كل الفترات"})
                  </h3>
                </div>

                {/* TODAY REAL-TIME SALES & TAILORING HUD */}
                <div className="bg-gradient-to-br from-amber-500/5 to-orange-500/5 dark:from-slate-900/60 dark:to-orange-950/10 p-5 rounded-2xl border border-amber-100/60 dark:border-amber-950/20">
                  <div className="flex items-center justify-between mb-3">
                    <div className="flex items-center gap-2">
                      <Activity size={16} className="text-amber-600 dark:text-amber-400" />
                      <h4 className="font-black text-xs text-amber-800 dark:text-amber-400">
                        حركة اليوم — الكاشير والتفصيل
                      </h4>
                    </div>
                    <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 tabular-nums">
                      {new Date().toLocaleDateString("ar-EG", {
                        weekday: "long",
                        day: "numeric",
                        month: "short",
                      })}
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                    <div className="bg-white dark:bg-slate-850 p-4 rounded-xl border border-slate-100 dark:border-slate-800 shadow-sm flex items-center justify-between">
                      <div>
                        <div className="text-[10px] font-extrabold text-slate-400 mb-1">
                          مبيعات الكاشير اليوم
                        </div>
                        <div className="text-xl font-black text-amber-600 leading-none tabular-nums">
                          {todayStats.totalAmount.toLocaleString()}{" "}
                          <span className="text-xs font-normal">ج.م</span>
                        </div>
                      </div>
                      <div className="p-2.5 bg-amber-500/10 text-amber-600 rounded-lg">
                        <TrendingUp size={18} />
                      </div>
                    </div>

                    <div className="bg-white dark:bg-slate-850 p-4 rounded-xl border border-slate-100 dark:border-slate-800 shadow-sm flex items-center justify-between">
                      <div>
                        <div className="text-[10px] font-extrabold text-slate-400 mb-1">
                          فواتير الكاشير اليوم
                        </div>
                        <div className="text-xl font-black text-slate-700 dark:text-slate-300 leading-none tabular-nums">
                          {todayStats.count}{" "}
                          <span className="text-xs font-normal text-slate-400">
                            فاتورة
                          </span>
                        </div>
                      </div>
                      <div className="p-2.5 bg-blue-500/10 text-blue-600 rounded-lg">
                        <ShoppingBag size={18} />
                      </div>
                    </div>

                    <div className="bg-white dark:bg-slate-850 p-4 rounded-xl border border-slate-100 dark:border-slate-800 shadow-sm flex items-center justify-between">
                      <div>
                        <div className="text-[10px] font-extrabold text-slate-400 mb-1">
                          أرباح مبيعات اليوم
                        </div>
                        <div className="text-xl font-black text-emerald-600 leading-none tabular-nums">
                          {todayStats.totalProfit.toLocaleString()}{" "}
                          <span className="text-xs font-normal">ج.م</span>
                        </div>
                      </div>
                      <div className="p-2.5 bg-emerald-500/10 text-emerald-600 rounded-lg">
                        <Wallet size={18} />
                      </div>
                    </div>

                    <div className="bg-white dark:bg-slate-850 p-4 rounded-xl border border-slate-100 dark:border-slate-800 shadow-sm flex items-center justify-between">
                      <div>
                        <div className="text-[10px] font-extrabold text-slate-400 mb-1">
                          طلبات التفصيل اليوم
                        </div>
                        <div className="text-xl font-black text-purple-600 dark:text-purple-400 leading-none tabular-nums">
                          {todayStats.todayOrdersCount}{" "}
                          <span className="text-xs font-normal text-slate-400">
                            ({todayStats.todayOrdersDeposits.toLocaleString()} ج.م)
                          </span>
                        </div>
                      </div>
                      <div className="p-2.5 bg-purple-500/10 text-purple-600 rounded-lg">
                        <Scissors size={18} />
                      </div>
                    </div>
                  </div>
                </div>

                {/* Top Hero Cards */}
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
                  <StatCard
                    title="صافي الربح (Net Profit)"
                    value={analytics.netProfit}
                    subValue="الدخل - (بضاعة + مصاريف + رواتب)"
                    icon={Target}
                    colorClass={
                      analytics.netProfit >= 0
                        ? "bg-emerald-50 text-emerald-600"
                        : "bg-red-50 text-red-600"
                    }
                    delay={0}
                  />
                  <StatCard
                    title="إجمالي الإيرادات"
                    value={analytics.totalRevenue}
                    subValue={`${analytics.tailoringRevenue.toLocaleString()} خياطة + ${analytics.salesRevenue.toLocaleString()} مبيعات`}
                    icon={TrendingUp}
                    colorClass="bg-blue-50 text-blue-600"
                    delay={100}
                  />
                  <StatCard
                    title="إجمالي التكاليف"
                    value={analytics.totalCosts}
                    subValue="شراء بضاعة + تشغيل + رواتب"
                    icon={TrendingDown}
                    colorClass="bg-rose-50 text-rose-600"
                    delay={200}
                  />
                  <StatCard
                    title="قيمة المخزون (بيع)"
                    value={analytics.inventorySellValue}
                    subValue="قيمة البضاعة المتوفرة حالياً"
                    icon={Box}
                    colorClass="bg-amber-50 text-amber-600"
                    delay={300}
                  />
                </div>

                {/* Quick Insights Grid */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  <div className="bg-white dark:bg-slate-800 p-6 rounded-2xl border border-slate-200 dark:border-slate-700">
                    <h4 className="font-bold text-slate-800 dark:text-white mb-4 flex items-center gap-2">
                      <PieChart size={18} className="text-purple-500" /> توزيع
                      الدخل
                    </h4>
                    <div className="space-y-4">
                      <div>
                        <div className="flex justify-between text-xs font-bold mb-1 dark:text-slate-300">
                          <span>تفصيل وخياطة</span>
                          <span>
                            {analytics.totalRevenue > 0
                              ? (
                                  (analytics.tailoringRevenue /
                                    analytics.totalRevenue) *
                                  100
                                ).toFixed(1)
                              : 0}
                            %
                          </span>
                        </div>
                        <div className="h-2.5 bg-slate-100 dark:bg-slate-900 rounded-full overflow-hidden">
                          <div
                            className="h-full bg-purple-500 rounded-full"
                            style={{
                              width: `${analytics.totalRevenue > 0 ? (analytics.tailoringRevenue / analytics.totalRevenue) * 100 : 0}%`,
                            }}
                          ></div>
                        </div>
                        <div className="text-right text-xs font-bold text-slate-500 mt-1">
                          {analytics.tailoringRevenue.toLocaleString()} ج.م
                        </div>
                      </div>
                      <div>
                        <div className="flex justify-between text-xs font-bold mb-1 dark:text-slate-300">
                          <span>مبيعات تجزئة (كاشير)</span>
                          <span>
                            {analytics.totalRevenue > 0
                              ? (
                                  (analytics.salesRevenue /
                                    analytics.totalRevenue) *
                                  100
                                ).toFixed(1)
                              : 0}
                            %
                          </span>
                        </div>
                        <div className="h-2.5 bg-slate-100 dark:bg-slate-900 rounded-full overflow-hidden">
                          <div
                            className="h-full bg-blue-500 rounded-full"
                            style={{
                              width: `${analytics.totalRevenue > 0 ? (analytics.salesRevenue / analytics.totalRevenue) * 100 : 0}%`,
                            }}
                          ></div>
                        </div>
                        <div className="text-right text-xs font-bold text-slate-500 mt-1">
                          {analytics.salesRevenue.toLocaleString()} ج.م
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="bg-white dark:bg-slate-800 p-6 rounded-2xl border border-slate-200 dark:border-slate-700">
                    <h4 className="font-bold text-slate-800 dark:text-white mb-4 flex items-center gap-2">
                      <Wallet size={18} className="text-red-500" /> أين تذهب
                      الأموال؟
                    </h4>
                    <div className="space-y-3">
                      <div className="flex justify-between items-center p-3 bg-red-50 dark:bg-red-900/10 rounded-xl border border-red-100 dark:border-red-900/20">
                        <span className="text-xs font-bold text-red-700 dark:text-red-400">
                          تكلفة البضاعة المباعة
                        </span>
                        <span className="font-black text-red-800 dark:text-red-300">
                          {analytics.salesCostOfGoods.toLocaleString()}
                        </span>
                      </div>
                      <div className="flex justify-between items-center p-3 bg-orange-50 dark:bg-orange-900/10 rounded-xl border border-orange-100 dark:border-orange-900/20">
                        <span className="text-xs font-bold text-orange-700 dark:text-orange-400">
                          مصاريف تشغيل (فواتير/صيانة)
                        </span>
                        <span className="font-black text-orange-800 dark:text-orange-300">
                          {analytics.totalOperationalExpenses.toLocaleString()}
                        </span>
                      </div>
                      <div className="flex justify-between items-center p-3 bg-blue-50 dark:bg-blue-900/10 rounded-xl border border-blue-100 dark:border-blue-900/20">
                        <span className="text-xs font-bold text-blue-700 dark:text-blue-400">
                          رواتب ومكافآت الموظفين
                        </span>
                        <span className="font-black text-blue-800 dark:text-blue-300 tabular-nums">
                          {analytics.totalSalariesPaid.toLocaleString()}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Connected System Pulse: POS Rules, Smart Reorder, Stocktaking & Hardware Permissions */}
                <div className="bg-white dark:bg-slate-800 p-5 rounded-2xl border border-slate-200 dark:border-slate-700 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100 dark:border-slate-700">
                    <div>
                      <h4 className="font-bold text-slate-800 dark:text-white text-sm flex items-center gap-2">
                        <Layers size={18} className="text-amber-500" />
                        ترابط المنظومة الذكية (الكاشير · الجرد · التموين · الصلاحيات)
                      </h4>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        ملخص حي مرتبط بإعدادات الكاشير، حركة المخزون، وجاهزية البيئة الحالية
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {onOpenInventory && (
                        <button
                          type="button"
                          onClick={() => onOpenInventory("pos")}
                          className="min-h-[40px] px-3 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-xs font-bold transition whitespace-nowrap"
                        >
                          فتح الكاشير
                        </button>
                      )}
                      {onOpenPosSettings && (
                        <button
                          type="button"
                          onClick={onOpenPosSettings}
                          className="min-h-[40px] px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-700 hover:bg-slate-200 dark:hover:bg-slate-600 text-slate-700 dark:text-slate-200 text-xs font-bold transition whitespace-nowrap"
                        >
                          إعدادات الكاشير
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                    <button
                      type="button"
                      onClick={() => setActiveTab("pos")}
                      className="text-right p-4 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700 hover:border-amber-400 transition"
                    >
                      <div className="text-xs font-bold text-slate-500 dark:text-slate-400 mb-1">
                        خصومات وضرائب الكاشير
                      </div>
                      <div className="text-lg font-black text-slate-800 dark:text-white tabular-nums">
                        -{analytics.posTotalDiscounts.toLocaleString()} / +{analytics.posTotalTax.toLocaleString()}{" "}
                        <span className="text-xs font-normal text-slate-400">ج.م</span>
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                        {settings.posEnableDiscounts !== false &&
                        (settings.posDefaultDiscountValue || 0) > 0
                          ? `الخصم التلقائي: ${settings.posDefaultDiscountValue}${settings.posDefaultDiscountType === "percent" ? "%" : " ج.م"}`
                          : "الضبط التلقائي من الإعدادات"}
                        {" · "}
                        {analytics.posReturnsCount} مرتجع
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => setActiveTab("inventory")}
                      className="text-right p-4 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700 hover:border-amber-400 transition"
                    >
                      <div className="text-xs font-bold text-slate-500 dark:text-slate-400 mb-1">
                        رادار إعادة الطلب ({analytics.reorderHorizonDays} يوم)
                      </div>
                      <div className="text-lg font-black text-orange-600 dark:text-orange-400 tabular-nums">
                        {analytics.reorderItems.length} صنف عاجل
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 tabular-nums">
                        ميزانية التوريد: {Math.round(analytics.totalEstimatedReorderBudget).toLocaleString()} ج.م
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => setActiveTab("pos")}
                      className="text-right p-4 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700 hover:border-amber-400 transition"
                    >
                      <div className="text-xs font-bold text-slate-500 dark:text-slate-400 mb-1">
                        تسويات الجرد والورديات
                      </div>
                      <div className="text-lg font-black text-slate-800 dark:text-white tabular-nums">
                        {analytics.stocktakingAdjustments.length} تسوية
                        {" · "}
                        {analytics.activeShiftLive ? "وردية مفتوحة" : `${analytics.filteredClosedShifts.length} مغلقة`}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 tabular-nums">
                        {stocktakingDraft && Object.keys(stocktakingDraft.counts).length > 0
                          ? `مسودة جرد محفوظة (${Object.keys(stocktakingDraft.counts).length} صنف)`
                          : `فرق الورديات: ${analytics.shiftsTotalVariance > 0 ? "+" : ""}${analytics.shiftsTotalVariance.toLocaleString()} ج.م`}
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => setActiveTab("pos")}
                      className="text-right p-4 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700 hover:border-amber-400 transition"
                    >
                      <div className="text-xs font-bold text-slate-500 dark:text-slate-400 mb-1">
                        جاهزية العتاد ({posPermSummary.platformName})
                      </div>
                      <div
                        className={`text-lg font-black tabular-nums ${
                          posPermSummary.applicableCount > 0 &&
                          posPermSummary.grantedCount >= posPermSummary.applicableCount
                            ? "text-emerald-600 dark:text-emerald-400"
                            : "text-amber-600 dark:text-amber-400"
                        }`}
                      >
                        {posPermSummary.grantedCount} / {posPermSummary.applicableCount} مفعلة
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                        رول الباركود: {settings.defaultBarcodePaperSize || "50x30"} · GAP {settings.tsplBarcodeGap ?? 2} مم
                      </div>
                    </button>
                  </div>
                </div>

                {/* Connected Operational Pulse: Work Calendar, Employees & Expenses */}
                <div className="bg-white dark:bg-slate-800 p-5 rounded-2xl border border-slate-200 dark:border-slate-700 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100 dark:border-slate-700">
                    <div>
                      <h4 className="font-bold text-slate-800 dark:text-white text-sm flex items-center gap-2">
                        <CalendarDays size={18} className="text-amber-500" />
                        ترابط التشغيل اليومي (تقويم العمل · الموظفين · المصروفات)
                      </h4>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        مؤشرات حية للمواعيد والتسليمات، شؤون الرواتب والغياب، وحسابات صرف المصروفات
                      </p>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    {/* Work Calendar Card */}
                    <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700 flex flex-col justify-between gap-3">
                      <div>
                        <div className="flex items-center justify-between text-xs font-bold text-slate-500 dark:text-slate-400 mb-1">
                          <span>تقويم العمل والتسليمات</span>
                          <CalendarDays size={15} className="text-amber-500" />
                        </div>
                        <div className="text-lg font-black text-slate-800 dark:text-white tabular-nums">
                          {formatDigits(analytics.todayDeliveriesCount, settings.numberFormatStyle)} تسليم اليوم
                          {analytics.overdueDeliveriesCount > 0 && (
                            <span className="text-rose-600 dark:text-rose-400 text-xs font-extrabold mr-1.5">
                              · {formatDigits(analytics.overdueDeliveriesCount, settings.numberFormatStyle)} متأخر
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 tabular-nums">
                          الـ 7 أيام القادمة: {formatDigits(analytics.upcoming7DaysCount, settings.numberFormatStyle)} طلب · {formatDigits(analytics.todayRemindersCount + analytics.upcoming7RemindersCount, settings.numberFormatStyle)} تذكير · {formatDigits(analytics.urgentActiveCount, settings.numberFormatStyle)} مستعجل
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setActiveTab("tailoring")}
                          className="min-h-[44px] flex-1 px-3 py-2 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold hover:border-amber-400 transition"
                        >
                          تفاصيل التشغيل
                        </button>
                        {onOpenCalendar && (
                          <button
                            type="button"
                            onClick={onOpenCalendar}
                            className="min-h-[44px] px-3 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-xs font-bold transition whitespace-nowrap"
                          >
                            فتح التقويم
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Employees & Payroll Card */}
                    <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700 flex flex-col justify-between gap-3">
                      <div>
                        <div className="flex items-center justify-between text-xs font-bold text-slate-500 dark:text-slate-400 mb-1">
                          <span>فريق العمل والرواتب</span>
                          <Users size={15} className="text-blue-500" />
                        </div>
                        <div className="text-lg font-black text-blue-600 dark:text-blue-400 tabular-nums">
                          {formatDigits(analytics.currentNetPayableTotal.toLocaleString("en-US"), settings.numberFormatStyle)}{" "}
                          <span className="text-xs font-normal text-slate-400">ج.م متبقي مستحق</span>
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 tabular-nums">
                          {formatDigits(analytics.activeEmployeesList.length, settings.numberFormatStyle)} موظف · غياب اليوم: {formatDigits(analytics.absentTodayEmployees.length, settings.numberFormatStyle)} · سلف: {formatDigits(analytics.currentWithdrawalsTotal.toLocaleString("en-US"), settings.numberFormatStyle)}
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setActiveTab("tailoring")}
                          className="min-h-[44px] flex-1 px-3 py-2 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold hover:border-blue-400 transition"
                        >
                          كشف الرواتب
                        </button>
                        {onOpenEmployees && (
                          <button
                            type="button"
                            onClick={onOpenEmployees}
                            className="min-h-[44px] px-3 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold transition whitespace-nowrap"
                          >
                            إدارة الموظفين
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Expenses & Treasury Accounts Card */}
                    <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700 flex flex-col justify-between gap-3">
                      <div>
                        <div className="flex items-center justify-between text-xs font-bold text-slate-500 dark:text-slate-400 mb-1">
                          <span>المصروفات وحسابات الدفع</span>
                          <Wallet size={15} className="text-rose-500" />
                        </div>
                        <div className="text-lg font-black text-rose-600 dark:text-rose-400 tabular-nums">
                          {formatDigits(analytics.totalOperationalExpenses.toLocaleString("en-US"), settings.numberFormatStyle)}{" "}
                          <span className="text-xs font-normal text-slate-400">ج.م ({formatDigits(analytics.operationalExpensesCount, settings.numberFormatStyle)} بند)</span>
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 tabular-nums">
                          كاش: {formatDigits(analytics.expensesByPaymentMethod.cash.toLocaleString("en-US"), settings.numberFormatStyle)} · فيزا/بنك: {formatDigits((analytics.expensesByPaymentMethod.visa + analytics.expensesByPaymentMethod.transfer).toLocaleString("en-US"), settings.numberFormatStyle)}
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setActiveTab("finance")}
                          className="min-h-[44px] flex-1 px-3 py-2 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold hover:border-rose-400 transition"
                        >
                          التحليل المالي
                        </button>
                        {onOpenExpenses && (
                          <button
                            type="button"
                            onClick={onOpenExpenses}
                            className="min-h-[44px] px-3 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold transition whitespace-nowrap"
                          >
                            سجل المصروفات
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* 2. FINANCE TAB */}
            {activeTab === "finance" && (
              <div
                className="space-y-6 max-w-6xl mx-auto animate-fade-in text-right"
                dir="rtl"
              >
                {/* Treasury & Safe Accounts Grid */}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  {/* Cash Balance */}
                  <div className="bg-gradient-to-br from-emerald-500 to-emerald-600 dark:from-emerald-600 dark:to-emerald-700 text-white p-6 rounded-2xl shadow-md border border-emerald-400/20 relative overflow-hidden group">
                    <div className="absolute top-0 left-0 w-24 h-24 bg-white/5 rounded-br-full -ml-4 -mt-4 pointer-events-none transition-transform group-hover:scale-110"></div>
                    <div className="flex justify-between items-start">
                      <div>
                        <span className="text-xs font-bold text-emerald-100 block mb-1">
                          صندوق النقدية (الخزينة كاش)
                        </span>
                        <span className="text-3xl font-black tracking-tight block tabular-nums">
                          {treasuryBalances.cash.toLocaleString()}{" "}
                          <span className="text-xs font-normal">ج.م</span>
                        </span>
                      </div>
                      <div className="w-12 h-12 bg-white/20 rounded-xl flex items-center justify-center shadow-inner">
                        <Wallet size={24} />
                      </div>
                    </div>
                    <div className="mt-4 pt-3 border-t border-white/20 text-[10px] text-emerald-100 font-bold flex justify-between">
                      <span>السيولة النقدية المتوفرة حالياً</span>
                      <span>{treasuryBalances.cash >= 0 ? "إيجابي" : "عجز نقدي"}</span>
                    </div>
                  </div>

                  {/* Bank balance */}
                  <div className="bg-gradient-to-br from-blue-500 to-blue-600 dark:from-blue-600 dark:to-blue-700 text-white p-6 rounded-2xl shadow-md border border-blue-400/20 relative overflow-hidden group">
                    <div className="absolute top-0 left-0 w-24 h-24 bg-white/5 rounded-br-full -ml-4 -mt-4 pointer-events-none transition-transform group-hover:scale-110"></div>
                    <div className="flex justify-between items-start">
                      <div>
                        <span className="text-xs font-bold text-blue-100 block mb-1">
                          رصيد البنك والفيزا
                        </span>
                        <span className="text-3xl font-black tracking-tight block tabular-nums">
                          {treasuryBalances.bank.toLocaleString()}{" "}
                          <span className="text-xs font-normal">ج.م</span>
                        </span>
                      </div>
                      <div className="w-12 h-12 bg-white/20 rounded-xl flex items-center justify-center shadow-inner">
                        <Landmark size={24} />
                      </div>
                    </div>
                    <div className="mt-4 pt-3 border-t border-white/20 text-[10px] text-blue-100 font-bold flex justify-between">
                      <span>مبيعات الشبكة والتحويلات البنكية</span>
                      <span>{treasuryBalances.bank >= 0 ? "نشط" : "مكشوف"}</span>
                    </div>
                  </div>

                  {/* Client Dues / Debts */}
                  <div className="bg-gradient-to-br from-amber-500 to-amber-600 dark:from-amber-600 dark:to-amber-700 text-white p-6 rounded-2xl shadow-md border border-amber-400/20 relative overflow-hidden group">
                    <div className="absolute top-0 left-0 w-24 h-24 bg-white/5 rounded-br-full -ml-4 -mt-4 pointer-events-none transition-transform group-hover:scale-110"></div>
                    <div className="flex justify-between items-start">
                      <div>
                        <span className="text-xs font-bold text-amber-100 block mb-1">
                          ديون العملاء المعلقة (آجل)
                        </span>
                        <span className="text-3xl font-black tracking-tight block tabular-nums">
                          {treasuryBalances.debts.toLocaleString()}{" "}
                          <span className="text-xs font-normal">ج.م</span>
                        </span>
                      </div>
                      <div className="w-12 h-12 bg-white/20 rounded-xl flex items-center justify-center shadow-inner">
                        <Clock size={24} />
                      </div>
                    </div>
                    <div className="mt-4 pt-3 border-t border-white/20 text-[10px] text-amber-100 font-bold flex justify-between">
                      <span>مستحقات الخياطة قيد الدفع</span>
                      <span>{treasuryBalances.debts > 0 ? "تحت الاستلام" : "لا توجد مستحقات"}</span>
                    </div>
                  </div>
                </div>

                {/* Interactive Treasury Statement & Fast Transaction Box */}
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                  {/* Treasury ledger table */}
                  <div className="lg:col-span-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-5 shadow-sm space-y-4">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100 dark:border-slate-800">
                      <div>
                        <h4 className="font-bold text-slate-800 dark:text-white text-base flex items-center gap-2">
                          <Banknote size={20} className="text-amber-500" /> كشف
                          حساب الصندوق الإرشادي
                        </h4>
                        <p className="text-[10px] text-slate-400">
                          تتبع التدفقات النقدية الداخلة والخارجة من المحل
                        </p>
                      </div>

                      <div className="flex items-center gap-2">
                        {(ledgerSearch || ledgerAccountFilter !== "all" || ledgerTypeFilter !== "all") && (
                          <button
                            type="button"
                            onClick={() => {
                              setLedgerSearch("");
                              setLedgerAccountFilter("all");
                              setLedgerTypeFilter("all");
                            }}
                            className="text-xs font-bold text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200 flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 transition-colors"
                          >
                            <RotateCcw size={13} /> مسح الفلاتر
                          </button>
                        )}
                        <button
                          onClick={() =>
                            handlePrintReport(
                              "finance",
                              "كشف حساب ومطابقة الخزينة التفصيلي",
                            )
                          }
                          className="text-xs font-bold text-amber-600 hover:text-amber-700 flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
                        >
                          <Printer size={14} /> طباعة كشف الحساب
                        </button>
                      </div>
                    </div>

                    {/* Filters Row (Tablet Touch Scrollable) */}
                    <div className="space-y-2">
                      {/* Search input */}
                      <div className="relative">
                        <input
                          type="text"
                          placeholder="ابحث بالبيان أو القسم..."
                          value={ledgerSearch}
                          onChange={(e) => setLedgerSearch(e.target.value)}
                          className="w-full min-h-[44px] pr-9 pl-3 py-2 text-xs font-bold rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 outline-none focus:ring-2 focus:ring-amber-500 dark:text-white"
                        />
                        <Search
                          size={15}
                          className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400"
                        />
                      </div>

                      <SwipeableStatsStrip className="flex items-center gap-2 pb-0.5">
                        {/* Account Filter */}
                        <div className="flex bg-slate-100 dark:bg-slate-800 p-1 rounded-xl gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => setLedgerAccountFilter("all")}
                            className={`min-h-[38px] px-3 py-1 text-xs font-bold rounded-lg whitespace-nowrap transition-all ${ledgerAccountFilter === "all" ? "bg-white dark:bg-slate-700 shadow-sm text-slate-800 dark:text-white" : "text-slate-500 dark:text-slate-400 hover:text-slate-700"}`}
                          >
                            كل الحسابات
                          </button>
                          <button
                            type="button"
                            onClick={() => setLedgerAccountFilter("cash")}
                            className={`min-h-[38px] px-3 py-1 text-xs font-bold rounded-lg whitespace-nowrap transition-all ${ledgerAccountFilter === "cash" ? "bg-white dark:bg-slate-700 shadow-sm text-slate-800 dark:text-white" : "text-slate-500 dark:text-slate-400 hover:text-slate-700"}`}
                          >
                            كاش
                          </button>
                          <button
                            type="button"
                            onClick={() => setLedgerAccountFilter("bank")}
                            className={`min-h-[38px] px-3 py-1 text-xs font-bold rounded-lg whitespace-nowrap transition-all ${ledgerAccountFilter === "bank" ? "bg-white dark:bg-slate-700 shadow-sm text-slate-800 dark:text-white" : "text-slate-500 dark:text-slate-400 hover:text-slate-700"}`}
                          >
                            البنك والفيزا
                          </button>
                        </div>

                        {/* Type Filter */}
                        <div className="flex bg-slate-100 dark:bg-slate-800 p-1 rounded-xl gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => setLedgerTypeFilter("all")}
                            className={`min-h-[38px] px-3 py-1 text-xs font-bold rounded-lg whitespace-nowrap transition-all ${ledgerTypeFilter === "all" ? "bg-white dark:bg-slate-700 shadow-sm text-slate-800 dark:text-white" : "text-slate-500 dark:text-slate-400 hover:text-slate-700"}`}
                          >
                            كل الحركات
                          </button>
                          <button
                            type="button"
                            onClick={() => setLedgerTypeFilter("inflow")}
                            className={`min-h-[38px] px-3 py-1 text-xs font-bold rounded-lg whitespace-nowrap transition-all ${ledgerTypeFilter === "inflow" ? "bg-emerald-500 text-white shadow-sm" : "text-slate-500 dark:text-slate-400 hover:text-slate-700"}`}
                          >
                            وارد (+)
                          </button>
                          <button
                            type="button"
                            onClick={() => setLedgerTypeFilter("outflow")}
                            className={`min-h-[38px] px-3 py-1 text-xs font-bold rounded-lg whitespace-nowrap transition-all ${ledgerTypeFilter === "outflow" ? "bg-rose-500 text-white shadow-sm" : "text-slate-500 dark:text-slate-400 hover:text-slate-700"}`}
                          >
                            صادر (-)
                          </button>
                        </div>
                      </SwipeableStatsStrip>
                    </div>

                    {/* Ledger Transactions list */}
                    <div className="max-h-[350px] overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 custom-scrollbar pr-1">
                      {filteredLedger.length > 0 ? (
                        filteredLedger.map((entry) => (
                          <div
                            key={entry.id}
                            className="py-3 flex items-center justify-between gap-3 text-xs"
                          >
                            <div className="flex items-center gap-3">
                              {/* Inflow vs Outflow Visual tag */}
                              <div
                                className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 ${entry.type === "inflow" ? "bg-emerald-50 text-emerald-600 dark:bg-emerald-950/30" : "bg-rose-50 text-rose-600 dark:bg-rose-950/30"}`}
                              >
                                {entry.type === "inflow" ? (
                                  <ArrowUpCircle size={16} />
                                ) : (
                                  <ArrowDownCircle size={16} />
                                )}
                              </div>
                              <div>
                                <div className="font-bold text-slate-800 dark:text-white">
                                  {entry.title}
                                </div>
                                <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 font-medium">
                                  <span>{entry.category}</span>
                                  <span aria-hidden="true">·</span>
                                  <span>
                                    {entry.account === "cash"
                                      ? "خزينة كاش"
                                      : "بنك/فيزا"}
                                  </span>
                                  <span aria-hidden="true">·</span>
                                  <span className="tabular-nums">
                                    {new Date(entry.date).toLocaleDateString(
                                      "ar-EG",
                                    )}
                                  </span>
                                </div>
                              </div>
                            </div>
                            <div
                              className={`font-black text-sm text-left tabular-nums shrink-0 ${entry.type === "inflow" ? "text-emerald-600" : "text-rose-600"}`}
                            >
                              {entry.type === "inflow" ? "+" : "-"}
                              {entry.amount.toLocaleString()}
                            </div>
                          </div>
                        ))
                      ) : (
                        <div className="text-center py-12 text-slate-400 font-bold text-xs select-none">
                          لا توجد حركات مالية مطابقة للبحث أو الفلتر المختار.
                        </div>
                      )}
                    </div>
                    {filteredLedgerAll.length > filteredLedger.length && (
                      <div className="text-[11px] font-bold text-slate-400 text-center pt-1 tabular-nums">
                        يتم عرض أحدث {filteredLedger.length} حركة من أصل{" "}
                        {filteredLedgerAll.length} حركة
                      </div>
                    )}
                  </div>

                  {/* Column 2: Fast Manual Entry form */}
                  <div className="lg:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-5 shadow-sm space-y-4">
                    <div className="pb-2 border-b border-slate-100 dark:border-slate-800">
                      <h4 className="font-bold text-slate-800 dark:text-white text-base">
                        حركة تسوية خزينة يدوية
                      </h4>
                      <p className="text-[10px] text-slate-400">
                        إضافة أو سحب تمويل رأسمالي من الصندوق
                      </p>
                    </div>

                    {onUpdateExpenses ? (
                      <form
                        onSubmit={handleAddManualTransaction}
                        className="space-y-4"
                      >
                        {/* Amount */}
                        <div>
                          <label className="text-[10px] font-bold text-slate-400 mb-1 block">
                            المبلغ المالي
                          </label>
                          <div className="relative">
                            <input
                              type="number"
                              placeholder="0"
                              value={manualAmount}
                              onChange={(e) => setManualAmount(e.target.value)}
                              required
                              className="w-full text-center p-3 font-black text-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl outline-none focus:ring-2 focus:ring-amber-500 dark:text-white"
                            />
                            <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-400">
                              ج.م
                            </span>
                          </div>
                        </div>

                        {/* Description */}
                        <div>
                          <label className="text-[10px] font-bold text-slate-400 mb-1 block">
                            البيان / الوصف
                          </label>
                          <input
                            type="text"
                            placeholder="مثال: إيداع عهدة إضافية، سحب أرباح"
                            value={manualTitle}
                            onChange={(e) => setManualTitle(e.target.value)}
                            required
                            className="w-full p-3 font-bold text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl outline-none focus:ring-2 focus:ring-amber-500 dark:text-white"
                          />
                        </div>

                        {/* Category toggle button */}
                        <div>
                          <label className="text-[10px] font-bold text-slate-400 mb-1.5 block">
                            النوع (التوجيه المالي)
                          </label>
                          <div className="grid grid-cols-2 gap-2">
                            <button
                              type="button"
                              onClick={() => setManualCategory("deposit")}
                              className={`py-2 px-1.5 rounded-xl text-xs font-bold border transition ${manualCategory === "deposit" ? "bg-emerald-500 text-white border-emerald-600" : "bg-slate-50 dark:bg-slate-800 text-slate-500 dark:text-slate-400 border-slate-200 dark:border-slate-700"}`}
                            >
                              (+) إيداع عهدة/تمويل
                            </button>
                            <button
                              type="button"
                              onClick={() => setManualCategory("withdrawal")}
                              className={`py-2 px-1.5 rounded-xl text-xs font-bold border transition ${manualCategory === "withdrawal" ? "bg-rose-500 text-white border-rose-600" : "bg-slate-50 dark:bg-slate-800 text-slate-500 dark:text-slate-400 border-slate-200 dark:border-slate-700"}`}
                            >
                              (-) مسحوبات شركاء
                            </button>
                          </div>
                        </div>

                        {/* Target safe account toggle */}
                        <div>
                          <label className="text-[10px] font-bold text-slate-400 mb-1.5 block font-bold">
                            الحساب المستهدف
                          </label>
                          <div className="grid grid-cols-3 gap-2">
                            <button
                              type="button"
                              onClick={() => setManualAccount("cash")}
                              className={`min-h-[44px] py-2 px-2 rounded-xl text-xs font-bold border transition ${manualAccount === "cash" ? "bg-amber-500 border-amber-600 text-white shadow-md" : "bg-slate-50 dark:bg-slate-800 text-slate-500 dark:text-slate-400 border-slate-200 dark:border-slate-700"}`}
                            >
                              خزينة كاش
                            </button>
                            <button
                              type="button"
                              onClick={() => setManualAccount("visa")}
                              className={`min-h-[44px] py-2 px-2 rounded-xl text-xs font-bold border transition ${manualAccount === "visa" ? "bg-amber-500 border-amber-600 text-white shadow-md" : "bg-slate-50 dark:bg-slate-800 text-slate-500 dark:text-slate-400 border-slate-200 dark:border-slate-700"}`}
                            >
                              فيزا / بطاقة
                            </button>
                            <button
                              type="button"
                              onClick={() => setManualAccount("transfer")}
                              className={`min-h-[44px] py-2 px-2 rounded-xl text-xs font-bold border transition ${manualAccount === "transfer" ? "bg-amber-500 border-amber-600 text-white shadow-md" : "bg-slate-50 dark:bg-slate-800 text-slate-500 dark:text-slate-400 border-slate-200 dark:border-slate-700"}`}
                            >
                              تحويل بنكي
                            </button>
                          </div>
                        </div>

                        {/* Submit buttons */}
                        <button
                          type="submit"
                          className="w-full min-h-[44px] bg-amber-600 hover:bg-amber-700 text-white font-bold p-3 rounded-xl text-xs flex items-center justify-center gap-1.5 shadow-md active:scale-95 transition-all"
                        >
                          <PlusCircle size={16} /> تسجيل المعاملة في الخزينة
                        </button>
                      </form>
                    ) : (
                      <div className="p-4 text-center border border-dashed border-slate-200 dark:border-slate-800 rounded-2xl text-[10px] text-slate-400 font-bold leading-normal">
                        يرجى فتح التطبيق من الواجهة الرئيسية لتسجيل ومعالجة
                        الحركات النقدية اليدوية بنجاح.
                      </div>
                    )}
                  </div>
                </div>

                {/* Expenses Breakdown by Category & Payment Account */}
                <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 p-5 shadow-sm space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100 dark:border-slate-800">
                    <div>
                      <h4 className="font-bold text-slate-800 dark:text-white text-base flex items-center gap-2">
                        <TrendingDown size={18} className="text-rose-500" />
                        تحليل المصروفات وحسابات الخزينة ({timeFilter === "MONTH" ? "الشهر الحالي" : "كل الفترات"})
                      </h4>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        توزيع المصروفات التشغيلية حسب التصنيف وطريقة السداد (كاش / فيزا / تحويل بنكي)
                      </p>
                    </div>
                    {onOpenExpenses && (
                      <button
                        type="button"
                        onClick={onOpenExpenses}
                        className="min-h-[44px] px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold transition whitespace-nowrap"
                      >
                        فتح سجل المصروفات
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                    <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200/80 dark:border-slate-700">
                      <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                        <Banknote size={13} className="text-emerald-600" /> منصرف من الكاش
                      </div>
                      <div className="text-lg font-black text-slate-800 dark:text-white mt-1 tabular-nums">
                        {formatDigits(analytics.expensesByPaymentMethod.cash.toLocaleString("en-US"), settings.numberFormatStyle)} ج.م
                      </div>
                    </div>
                    <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200/80 dark:border-slate-700">
                      <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                        <CreditCard size={13} className="text-blue-600" /> منصرف من الفيزا
                      </div>
                      <div className="text-lg font-black text-blue-600 dark:text-blue-400 mt-1 tabular-nums">
                        {formatDigits(analytics.expensesByPaymentMethod.visa.toLocaleString("en-US"), settings.numberFormatStyle)} ج.م
                      </div>
                    </div>
                    <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200/80 dark:border-slate-700">
                      <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                        <ArrowRightLeft size={13} className="text-amber-600" /> تحويلات بنكية
                      </div>
                      <div className="text-lg font-black text-amber-600 dark:text-amber-400 mt-1 tabular-nums">
                        {formatDigits(analytics.expensesByPaymentMethod.transfer.toLocaleString("en-US"), settings.numberFormatStyle)} ج.م
                      </div>
                    </div>
                    <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200/80 dark:border-slate-700">
                      <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                        تمويل (+) / مسحوبات (-)
                      </div>
                      <div className="text-sm font-black mt-1.5 tabular-nums flex items-center gap-2">
                        <span className="text-emerald-600 dark:text-emerald-400">
                          +{formatDigits(analytics.capitalDepositsTotal.toLocaleString("en-US"), settings.numberFormatStyle)}
                        </span>
                        <span className="text-slate-300">/</span>
                        <span className="text-rose-600 dark:text-rose-400">
                          -{formatDigits(analytics.partnerWithdrawalsTotal.toLocaleString("en-US"), settings.numberFormatStyle)}
                        </span>
                      </div>
                    </div>
                  </div>

                  {Object.keys(analytics.expensesByCategory).length > 0 ? (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
                      {Object.entries(analytics.expensesByCategory)
                        .sort((a, b) => b[1] - a[1])
                        .map(([cat, amt]) => {
                          const pct =
                            analytics.totalOperationalExpenses > 0
                              ? (amt / analytics.totalOperationalExpenses) * 100
                              : 0;
                          return (
                            <div
                              key={cat}
                              className="p-3 rounded-xl bg-slate-50/70 dark:bg-slate-800/40 border border-slate-100 dark:border-slate-800"
                            >
                              <div className="flex justify-between text-xs font-bold text-slate-700 dark:text-slate-200 mb-1.5 tabular-nums">
                                <span>{getCategoryLabel(cat)}</span>
                                <span>
                                  {formatDigits(amt.toLocaleString("en-US"), settings.numberFormatStyle)} ج.م ({pct.toFixed(1)}%)
                                </span>
                              </div>
                              <div className="h-2 bg-slate-200 dark:bg-slate-800 rounded-full overflow-hidden">
                                <div
                                  className="h-full bg-rose-500 rounded-full"
                                  style={{ width: `${Math.min(100, pct)}%` }}
                                />
                              </div>
                            </div>
                          );
                        })}
                    </div>
                  ) : (
                    <div className="text-center py-4 text-xs font-bold text-slate-400">
                      لا توجد مصروفات تشغيلية مسجلة في الفترة المختارة
                    </div>
                  )}
                </div>

                {/* Static Profit & Loss Details Table */}
                <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 overflow-hidden shadow-sm">
                  <div className="p-4 border-b border-slate-100 dark:border-slate-800 flex justify-between items-center">
                    <h4 className="font-bold text-slate-800 dark:text-white text-base">
                      جدول الأرباح والخسائر وحساب النتائج
                    </h4>
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400">
                      ملخص الفترة الحالية
                    </span>
                  </div>
                  <table className="w-full text-sm text-right">
                    <thead className="bg-slate-50 dark:bg-slate-800/50 text-slate-500 border-b border-slate-200 dark:border-slate-800 font-bold uppercase text-[10px] tracking-wider">
                      <tr>
                        <th className="p-4">أبواب وبنود التدفق والنتائج</th>
                        <th className="p-4">القيمة المالية</th>
                        <th className="p-4 hidden sm:table-cell">
                          النسبة المئوية للاستهلاك من الإيراد
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-bold text-xs tabular-nums">
                      <tr className="bg-emerald-500/5 dark:bg-emerald-950/10 text-emerald-800 dark:text-emerald-400">
                        <td className="p-4 flex items-center gap-2">
                          <ArrowUpRight size={16} /> إجمالي الإيرادات والدخل
                        </td>
                        <td className="p-4">
                          {analytics.totalRevenue.toLocaleString()} ج.م
                        </td>
                        <td className="p-4 hidden sm:table-cell">100%</td>
                      </tr>
                      <tr className="text-slate-600 dark:text-slate-300">
                        <td className="p-4 pl-8">
                          - تكلفة خامات السلع والمنتجات المبيعة (COGS)
                        </td>
                        <td className="p-4">
                          {analytics.salesCostOfGoods.toLocaleString()} ج.م
                        </td>
                        <td className="p-4 hidden sm:table-cell font-normal text-slate-400">
                          {(
                            (analytics.salesCostOfGoods /
                              (analytics.totalRevenue || 1)) *
                            100
                          ).toFixed(1)}
                          %
                        </td>
                      </tr>
                      <tr className="bg-slate-50 dark:bg-slate-800/80 text-slate-800 dark:text-slate-200">
                        <td className="p-4">
                          = مجمل الربح من عمليات المحل (Gross Profit)
                        </td>
                        <td className="p-4">
                          {(
                            analytics.totalRevenue - analytics.salesCostOfGoods
                          ).toLocaleString()}{" "}
                          ج.م
                        </td>
                        <td className="p-4 hidden sm:table-cell text-slate-400">
                          -
                        </td>
                      </tr>
                      <tr className="text-slate-600 dark:text-slate-300">
                        <td className="p-4 pl-8">
                          - المصروفات والتشغيل النثرية والفواتير
                        </td>
                        <td className="p-4 text-rose-500">
                          {analytics.totalOperationalExpenses.toLocaleString()}{" "}
                          ج.م
                        </td>
                        <td className="p-4 hidden sm:table-cell font-normal text-slate-400">
                          {(
                            (analytics.totalOperationalExpenses /
                              (analytics.totalRevenue || 1)) *
                            100
                          ).toFixed(1)}
                          %
                        </td>
                      </tr>
                      <tr className="text-slate-600 dark:text-slate-300">
                        <td className="p-4 pl-8">
                          - الرواتب والسلف المدفوعة للموظفين
                        </td>
                        <td className="p-4 text-rose-500">
                          {analytics.totalSalariesPaid.toLocaleString()} ج.م
                        </td>
                        <td className="p-4 hidden sm:table-cell font-normal text-slate-400">
                          {(
                            (analytics.totalSalariesPaid /
                              (analytics.totalRevenue || 1)) *
                            100
                          ).toFixed(1)}
                          %
                        </td>
                      </tr>
                      <tr className="text-slate-600 dark:text-slate-300 bg-slate-50/50 dark:bg-slate-800/30">
                        <td className="p-4 pl-8">
                          • خصومات ومرتجعات وضرائب الكاشير
                        </td>
                        <td className="p-4 text-amber-600 dark:text-amber-400">
                          خصم -{analytics.posTotalDiscounts.toLocaleString()} · مرتجع -
                          {analytics.posReturnsAmount.toLocaleString()} ج.م
                        </td>
                        <td className="p-4 hidden sm:table-cell font-normal text-slate-500 dark:text-slate-400">
                          ضريبة: {analytics.posTotalTax.toLocaleString()} ج.م
                        </td>
                      </tr>
                      <tr className="bg-amber-500/10 dark:bg-amber-950/20 text-amber-800 dark:text-amber-400 text-sm">
                        <td className="p-4 flex items-center gap-2">
                          <Target size={16} /> صافي الربح الفعلي بعد الخصومات
                          (Net Profit)
                        </td>
                        <td className="p-4 font-black">
                          {analytics.netProfit.toLocaleString()} ج.م
                        </td>
                        <td className="p-4 hidden sm:table-cell font-bold text-amber-600">
                          {analytics.totalRevenue > 0
                            ? (
                                (analytics.netProfit / analytics.totalRevenue) *
                                100
                              ).toFixed(1)
                            : 0}
                          %
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* 2B. POS, SHIFTS, STOCKTAKING & HARDWARE READINESS TAB */}
            {activeTab === "pos" && (
              <div className="space-y-6 max-w-6xl mx-auto animate-fade-in">
                {/* Action Header & Active Settings Snapshot */}
                <div className="bg-white dark:bg-slate-800 p-5 rounded-2xl border border-slate-200 dark:border-slate-700 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                  <div className="space-y-1">
                    <h3 className="font-bold text-base text-slate-800 dark:text-white flex items-center gap-2">
                      <ShoppingCart size={20} className="text-amber-500" />
                      تقارير الكاشير والورديات وتسويات الجرد
                    </h3>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                      <span>
                        الدفع الافتراضي: {paymentMethodLabel(settings.posDefaultPayment || "cash")}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>
                        الخصم:{" "}
                        {settings.posEnableDiscounts !== false
                          ? (settings.posDefaultDiscountValue || 0) > 0
                            ? `تلقائي ${settings.posDefaultDiscountValue}${settings.posDefaultDiscountType === "percent" ? "%" : " ج.م"} (سقف ${settings.posMaxDiscountPercent ?? 100}%)`
                            : `مفعل من الإعدادات (0)`
                          : "معطل"}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">
                        الضريبة: {settings.taxRate || 0}% (
                        {settings.taxInclusive ? "شاملة" : "مضافة"})
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">
                        رول الباركود: {settings.defaultBarcodePaperSize || "50x30"} · GAP{" "}
                        {settings.tsplBarcodeGap ?? 2} مم
                      </span>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {onOpenInventory && (
                      <button
                        type="button"
                        onClick={() => onOpenInventory("pos")}
                        className="min-h-[44px] px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-xs font-bold transition whitespace-nowrap"
                      >
                        فتح نافذة الكاشير
                      </button>
                    )}
                    {onOpenInventory && (
                      <button
                        type="button"
                        onClick={() => onOpenInventory("stocktaking")}
                        className="min-h-[44px] px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-700 hover:bg-slate-200 dark:hover:bg-slate-600 text-slate-700 dark:text-slate-200 text-xs font-bold transition whitespace-nowrap"
                      >
                        فتح الجرد الذكي
                      </button>
                    )}
                    {onOpenPosSettings && (
                      <button
                        type="button"
                        onClick={onOpenPosSettings}
                        className="min-h-[44px] px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-700 hover:bg-slate-200 dark:hover:bg-slate-600 text-slate-700 dark:text-slate-200 text-xs font-bold transition flex items-center gap-1.5 whitespace-nowrap"
                      >
                        <Sliders size={14} /> إعدادات الكاشير
                      </button>
                    )}
                  </div>
                </div>

                {/* 4 POS KPI Cards */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                  <div className="bg-white dark:bg-slate-800 p-5 rounded-2xl border border-slate-200 dark:border-slate-700">
                    <div className="text-xs font-bold text-slate-500 dark:text-slate-400 mb-1">
                      صافي مبيعات الكاشير
                    </div>
                    <div className="text-2xl font-black text-blue-600 dark:text-blue-400 tabular-nums">
                      {analytics.salesRevenue.toLocaleString()}{" "}
                      <span className="text-xs font-normal text-slate-400">ج.م</span>
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 mt-1 tabular-nums">
                      {analytics.salesCount} فاتورة · متوسط {Math.round(analytics.posAvgBasket).toLocaleString()} ج.م
                    </div>
                  </div>

                  <div className="bg-white dark:bg-slate-800 p-5 rounded-2xl border border-slate-200 dark:border-slate-700">
                    <div className="text-xs font-bold text-slate-500 dark:text-slate-400 mb-1">
                      صافي ربح الكاشير
                    </div>
                    <div className="text-2xl font-black text-emerald-600 dark:text-emerald-400 tabular-nums">
                      {analytics.salesGrossProfit.toLocaleString()}{" "}
                      <span className="text-xs font-normal text-slate-400">ج.م</span>
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 mt-1 tabular-nums">
                      هامش الربح: {analytics.posProfitMarginPct.toFixed(1)}%
                    </div>
                  </div>

                  <div className="bg-white dark:bg-slate-800 p-5 rounded-2xl border border-slate-200 dark:border-slate-700">
                    <div className="text-xs font-bold text-slate-500 dark:text-slate-400 mb-1">
                      الخصومات والضرائب (VAT)
                    </div>
                    <div className="text-2xl font-black text-amber-600 dark:text-amber-400 tabular-nums">
                      -{analytics.posTotalDiscounts.toLocaleString()}{" "}
                      <span className="text-xs font-normal text-slate-400">خصم</span>
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 mt-1 tabular-nums">
                      ضريبة محصلة: {analytics.posTotalTax.toLocaleString()} ج.م · {analytics.posDiscountsCount} فاتورة بخصم
                    </div>
                  </div>

                  <div className="bg-white dark:bg-slate-800 p-5 rounded-2xl border border-slate-200 dark:border-slate-700">
                    <div className="text-xs font-bold text-slate-500 dark:text-slate-400 mb-1">
                      مرتجعات الكاشير
                    </div>
                    <div className="text-2xl font-black text-rose-600 dark:text-rose-400 tabular-nums">
                      {analytics.posReturnsAmount.toLocaleString()}{" "}
                      <span className="text-xs font-normal text-slate-400">ج.م</span>
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 mt-1 tabular-nums">
                      عدد حركات الاسترجاع: {analytics.posReturnsCount}
                    </div>
                  </div>
                </div>

                {/* Payment Methods & Top Selling POS Items */}
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                  <div className="bg-white dark:bg-slate-800 p-6 rounded-2xl border border-slate-200 dark:border-slate-700">
                    <h4 className="font-bold text-slate-800 dark:text-white mb-4 flex items-center gap-2 text-sm">
                      <CreditCard size={18} className="text-blue-500" />
                      توزيع وسائل الدفع في الكاشير
                    </h4>
                    <div className="space-y-3.5">
                      {[
                        {
                          label: "نقدي (كاش)",
                          value: analytics.posPaymentBreakdown.cash,
                          barClass: "bg-emerald-500",
                        },
                        {
                          label: "شبكة / فيزا / بطاقة",
                          value: analytics.posPaymentBreakdown.card,
                          barClass: "bg-blue-500",
                        },
                        {
                          label: "تحويل بنكي",
                          value: analytics.posPaymentBreakdown.transfer,
                          barClass: "bg-amber-500",
                        },
                        {
                          label: "آجل (ذمم عملاء)",
                          value: analytics.posPaymentBreakdown.credit,
                          barClass: "bg-rose-500",
                        },
                      ].map((pm) => {
                        const totalPayments =
                          analytics.posPaymentBreakdown.cash +
                          analytics.posPaymentBreakdown.card +
                          analytics.posPaymentBreakdown.transfer +
                          analytics.posPaymentBreakdown.credit;
                        const pct =
                          totalPayments > 0 ? (pm.value / totalPayments) * 100 : 0;
                        return (
                          <div key={pm.label}>
                            <div className="flex justify-between text-xs font-bold text-slate-700 dark:text-slate-300 mb-1 tabular-nums">
                              <span>{pm.label}</span>
                              <span>
                                {pm.value.toLocaleString()} ج.م ({pct.toFixed(1)}%)
                              </span>
                            </div>
                            <div className="h-2 bg-slate-100 dark:bg-slate-900 rounded-full overflow-hidden">
                              <div
                                className={`h-full rounded-full ${pm.barClass}`}
                                style={{ width: `${Math.min(100, pct)}%` }}
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  <div className="bg-white dark:bg-slate-800 p-6 rounded-2xl border border-slate-200 dark:border-slate-700 flex flex-col">
                    <h4 className="font-bold text-slate-800 dark:text-white mb-4 flex items-center gap-2 text-sm">
                      <Percent size={18} className="text-amber-500" />
                      الأصناف الأعلى مبيعاً في الكاشير
                    </h4>
                    {analytics.topSellingItems.length > 0 ? (
                      <div className="overflow-x-auto max-h-60 overflow-y-auto custom-scrollbar">
                        <table className="w-full text-xs text-right">
                          <thead className="bg-slate-50 dark:bg-slate-900 text-slate-500 border-b border-slate-200 dark:border-slate-700">
                            <tr>
                              <th className="p-2.5">الصنف</th>
                              <th className="p-2.5">الكمية</th>
                              <th className="p-2.5">الإيراد</th>
                              <th className="p-2.5">الربح</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 dark:divide-slate-700 tabular-nums">
                            {analytics.topSellingItems.map((it) => (
                              <tr key={it.itemId}>
                                <td className="p-2.5 font-bold text-slate-800 dark:text-slate-100">
                                  {it.name}
                                </td>
                                <td className="p-2.5 font-bold">{it.qtySold}</td>
                                <td className="p-2.5 font-bold text-blue-600 dark:text-blue-400">
                                  {it.revenue.toLocaleString()} ج.م
                                </td>
                                <td
                                  className={`p-2.5 font-bold ${
                                    it.profit >= 0
                                      ? "text-emerald-600 dark:text-emerald-400"
                                      : "text-rose-600 dark:text-rose-400"
                                  }`}
                                >
                                  {it.profit.toLocaleString()} ج.م
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    ) : (
                      <div className="flex-1 flex flex-col items-center justify-center py-6 text-center gap-2">
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          لا توجد مبيعات كاشير مسجلة خلال الفترة المختارة.
                        </p>
                        {onOpenInventory && (
                          <button
                            type="button"
                            onClick={() => onOpenInventory("pos")}
                            className="min-h-[40px] px-4 py-2 rounded-xl bg-amber-500 text-white text-xs font-bold"
                          >
                            بدء فاتورة كاشير
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </div>

                {/* Shifts Audit & Stocktaking Adjustments */}
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                  {/* POS Shifts */}
                  <div className="bg-white dark:bg-slate-800 p-6 rounded-2xl border border-slate-200 dark:border-slate-700 space-y-4">
                    <div className="flex items-center justify-between">
                      <h4 className="font-bold text-slate-800 dark:text-white text-sm flex items-center gap-2">
                        <Clock size={18} className="text-emerald-500" />
                        ورديات الكاشير ومطابقة الدرج
                      </h4>
                      <span className="text-xs font-bold text-slate-500 dark:text-slate-400 tabular-nums">
                        {analytics.filteredClosedShifts.length} وردية مغلقة
                      </span>
                    </div>

                    {activeShift && analytics.activeShiftLive && (
                      <div className="p-4 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/20 border border-emerald-200 dark:border-emerald-800/50 space-y-1">
                        <div className="flex items-center justify-between text-xs font-black text-emerald-700 dark:text-emerald-300">
                          <span>وردية نشطة مفتوحة الآن</span>
                          <span className="tabular-nums">
                            منذ{" "}
                            {new Date(activeShift.openedAt).toLocaleTimeString(
                              "ar-EG",
                              { hour: "2-digit", minute: "2-digit" },
                            )}
                          </span>
                        </div>
                        <div className="flex flex-wrap gap-3 text-xs text-slate-700 dark:text-slate-300 tabular-nums pt-1">
                          <span>افتتاح: {activeShift.openingCash.toLocaleString()} ج.م</span>
                          <span>·</span>
                          <span>كاش الوردية: {analytics.activeShiftLive.cashSalesTotal.toLocaleString()} ج.م</span>
                          <span>·</span>
                          <span className="font-black text-emerald-700 dark:text-emerald-300">
                            المتوقع بالدرج: {analytics.activeShiftLive.expectedCash.toLocaleString()} ج.م
                          </span>
                        </div>
                      </div>
                    )}

                    {analytics.filteredClosedShifts.length > 0 ? (
                      <div className="overflow-x-auto max-h-60 overflow-y-auto custom-scrollbar">
                        <table className="w-full text-xs text-right">
                          <thead className="bg-slate-50 dark:bg-slate-900 text-slate-500 border-b border-slate-200 dark:border-slate-700">
                            <tr>
                              <th className="p-2.5">التاريخ</th>
                              <th className="p-2.5">المتوقع</th>
                              <th className="p-2.5">الفعلي</th>
                              <th className="p-2.5">الفرق</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 dark:divide-slate-700 tabular-nums">
                            {analytics.filteredClosedShifts.map((sh) => {
                              const variance = sh.variance || 0;
                              return (
                                <tr key={sh.id}>
                                  <td className="p-2.5">
                                    <div className="font-bold text-slate-800 dark:text-slate-200">
                                      {new Date(sh.openedAt).toLocaleDateString("ar-EG")}
                                    </div>
                                    <div className="text-[11px] text-slate-400">
                                      {sh.salesCount} فاتورة
                                      {sh.notes ? ` · ${sh.notes}` : ""}
                                    </div>
                                  </td>
                                  <td className="p-2.5 font-bold">
                                    {(sh.expectedCash || 0).toLocaleString()} ج.م
                                  </td>
                                  <td className="p-2.5 font-bold">
                                    {(sh.actualCash ?? sh.expectedCash ?? 0).toLocaleString()} ج.م
                                  </td>
                                  <td
                                    className={`p-2.5 font-black ${
                                      variance === 0
                                        ? "text-emerald-600 dark:text-emerald-400"
                                        : variance > 0
                                          ? "text-blue-600 dark:text-blue-400"
                                          : "text-rose-600 dark:text-rose-400"
                                    }`}
                                  >
                                    {variance > 0 ? "+" : ""}
                                    {variance.toLocaleString()} ج.م
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    ) : (
                      <div className="text-center py-6 text-xs text-slate-500 dark:text-slate-400">
                        لا توجد ورديات مغلقة خلال الفترة المختارة.
                      </div>
                    )}
                  </div>

                  {/* Stocktaking Draft & Adjustment Audit */}
                  <div className="bg-white dark:bg-slate-800 p-6 rounded-2xl border border-slate-200 dark:border-slate-700 space-y-4">
                    <div className="flex items-center justify-between gap-2">
                      <h4 className="font-bold text-slate-800 dark:text-white text-sm flex items-center gap-2">
                        <ClipboardList size={18} className="text-amber-500" />
                        حركة وتسويات الجرد المخزني
                      </h4>
                      <div className="text-xs font-bold text-slate-500 dark:text-slate-400 tabular-nums">
                        {analytics.stocktakingAdjustments.length} حركة · أثر:{" "}
                        <span
                          className={
                            analytics.stocktakingNetCostImpact >= 0
                              ? "text-emerald-600 dark:text-emerald-400"
                              : "text-rose-600 dark:text-rose-400"
                          }
                        >
                          {analytics.stocktakingNetCostImpact > 0 ? "+" : ""}
                          {Math.round(analytics.stocktakingNetCostImpact).toLocaleString()} ج.م
                        </span>
                      </div>
                    </div>

                    {stocktakingDraft &&
                      Object.keys(stocktakingDraft.counts).length > 0 && (
                        <div className="p-3.5 rounded-xl bg-amber-50/70 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-800/50 flex flex-wrap items-center justify-between gap-2">
                          <div className="text-xs">
                            <span className="font-black text-amber-800 dark:text-amber-300 block">
                              توجد مسودة جرد قيد التنفيذ ({Object.keys(stocktakingDraft.counts).length} صنف · {stocktakingDraft.scannedSerials.length} سيريال)
                            </span>
                            <span className="text-[11px] text-amber-700/80 dark:text-amber-400/80 tabular-nums">
                              آخر تحديث:{" "}
                              {new Date(stocktakingDraft.updatedAt).toLocaleString("ar-EG")}
                            </span>
                          </div>
                          {onOpenInventory && (
                            <button
                              type="button"
                              onClick={() => onOpenInventory("stocktaking")}
                              className="min-h-[38px] px-3 py-1.5 rounded-lg bg-amber-500 text-white text-xs font-bold"
                            >
                              استكمال الجرد
                            </button>
                          )}
                        </div>
                      )}

                    {analytics.stocktakingAdjustments.length > 0 ? (
                      <div className="overflow-x-auto max-h-60 overflow-y-auto custom-scrollbar">
                        <table className="w-full text-xs text-right">
                          <thead className="bg-slate-50 dark:bg-slate-900 text-slate-500 border-b border-slate-200 dark:border-slate-700">
                            <tr>
                              <th className="p-2.5">الصنف والملاحظة</th>
                              <th className="p-2.5">الفرق</th>
                              <th className="p-2.5">الأثر بالتكلفة</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 dark:divide-slate-700 tabular-nums">
                            {analytics.stocktakingAdjustments.map((adj) => (
                              <tr key={adj.id}>
                                <td className="p-2.5">
                                  <div className="font-bold text-slate-800 dark:text-slate-100">
                                    {adj.itemName}
                                  </div>
                                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                                    {new Date(adj.date).toLocaleDateString("ar-EG")} ·{" "}
                                    {adj.description}
                                  </div>
                                </td>
                                <td
                                  className={`p-2.5 font-black ${
                                    adj.quantity >= 0
                                      ? "text-emerald-600 dark:text-emerald-400"
                                      : "text-rose-600 dark:text-rose-400"
                                  }`}
                                >
                                  {adj.quantity > 0 ? "+" : ""}
                                  {adj.quantity}
                                </td>
                                <td className="p-2.5 font-bold text-slate-700 dark:text-slate-300">
                                  {adj.costImpact > 0 ? "+" : ""}
                                  {Math.round(adj.costImpact).toLocaleString()} ج.م
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    ) : (
                      <div className="text-center py-6 text-xs text-slate-500 dark:text-slate-400 space-y-2">
                        <p>لا توجد تسويات جرد معتمدة خلال الفترة المختارة.</p>
                        {onOpenInventory && (
                          <button
                            type="button"
                            onClick={() => onOpenInventory("stocktaking")}
                            className="min-h-[40px] px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold"
                          >
                            بدء جرد مخزون الآن
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </div>

                {/* Live Cross-Platform Hardware & POS Permissions Card */}
                <div className="bg-white dark:bg-slate-800 p-6 rounded-2xl border border-slate-200 dark:border-slate-700 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100 dark:border-slate-700">
                    <div className="flex items-center gap-2">
                      <ShieldCheck size={20} className="text-emerald-600 dark:text-emerald-400" />
                      <div>
                        <h4 className="font-bold text-slate-800 dark:text-white text-sm">
                          صلاحيات العتاد والطابعات والباركود ({posPermSummary.platformName})
                        </h4>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          حالة جاهزية الكاميرا والطابعات الحرارية وماسحات الباركود عبر بيئة التشغيل الحالية
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void refreshPosOperationalState()}
                        className="min-h-[40px] px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-700 hover:bg-slate-200 dark:hover:bg-slate-600 text-slate-700 dark:text-slate-200 text-xs font-bold flex items-center gap-1.5 transition"
                      >
                        <RefreshCw size={13} /> تحديث
                      </button>
                      {onOpenPermissions && (
                        <button
                          type="button"
                          onClick={onOpenPermissions}
                          className="min-h-[40px] px-3 py-1.5 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 text-amber-700 dark:text-amber-300 border border-amber-500/30 text-xs font-bold transition"
                        >
                          مركز الصلاحيات الشامل
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                    {posPermSummary.entries.map((entry) => {
                      const isGranted = entry.status === "granted";
                      const isUnsupported = entry.status === "unsupported";
                      const isDenied = entry.status === "denied";
                      return (
                        <div
                          key={entry.id}
                          className="flex items-center justify-between gap-2 p-3.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700"
                        >
                          <div className="min-w-0">
                            <div className="text-xs font-bold text-slate-800 dark:text-white truncate">
                              {entry.label}
                            </div>
                            <div
                              className={`text-[11px] font-bold mt-0.5 flex items-center gap-1 ${
                                isGranted
                                  ? "text-emerald-600 dark:text-emerald-400"
                                  : isDenied
                                    ? "text-rose-500"
                                    : isUnsupported
                                      ? "text-slate-400"
                                      : "text-amber-600 dark:text-amber-400"
                              }`}
                            >
                              {isGranted && <Check size={12} />}
                              {isGranted
                                ? "مفعلة وجاهزة"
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
                                  await refreshPosOperationalState();
                                } finally {
                                  setRequestingPosPerm(null);
                                }
                              }}
                              className={`min-h-[38px] px-3 py-1.5 rounded-xl text-xs font-bold transition shrink-0 disabled:opacity-50 ${
                                isDenied
                                  ? "bg-rose-500/15 hover:bg-rose-500/25 text-rose-600 dark:text-rose-400 border border-rose-500/30"
                                  : "bg-amber-500 hover:bg-amber-600 text-white"
                              }`}
                            >
                              {requestingPosPerm === entry.id
                                ? "جاري..."
                                : isDenied
                                  ? "الإعدادات"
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

            {/* 3. INVENTORY & MERCHANTS TAB */}
            {activeTab === "inventory" && (
              <div className="space-y-6 max-w-6xl mx-auto animate-fade-in">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="bg-white dark:bg-slate-800 p-6 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-sm flex flex-col justify-between">
                    <div>
                      <h4 className="text-sm font-bold text-slate-500 mb-2 flex items-center gap-2">
                        <Box size={16} /> قيمة المخزون (سعر الشراء)
                      </h4>
                      <div className="text-3xl font-black text-slate-800 dark:text-white tabular-nums">
                        {analytics.inventoryCostValue.toLocaleString()}{" "}
                        <span className="text-sm font-normal text-slate-400">
                          ج.م
                        </span>
                      </div>
                    </div>
                    <div className="mt-4 pt-4 border-t border-slate-100 dark:border-slate-700 space-y-2">
                      <div className="flex justify-between items-center text-xs font-bold text-slate-500">
                        <span>قيمة البيع المتوقعة</span>
                        <span className="text-blue-600 dark:text-blue-400 tabular-nums">
                          {analytics.inventorySellValue.toLocaleString()} ج.م
                        </span>
                      </div>
                      <div className="flex justify-between items-center text-xs font-bold text-slate-500">
                        <span>هامش ربح المخزون المتوقع</span>
                        <span className="text-green-600 tabular-nums">
                          {(
                            analytics.inventorySellValue -
                            analytics.inventoryCostValue
                          ).toLocaleString()}{" "}
                          ج.م
                        </span>
                      </div>
                    </div>
                  </div>
                  <div className="bg-white dark:bg-slate-800 p-6 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-sm">
                    <h4 className="text-sm font-bold text-slate-500 mb-4 flex items-center gap-2">
                      <Truck size={16} /> كبار الموردين (التجار)
                    </h4>
                    <div className="space-y-3 max-h-48 overflow-y-auto custom-scrollbar">
                      {analytics.topSuppliers.length > 0 ? (
                        analytics.topSuppliers.slice(0, 8).map((sup, idx) => (
                          <div
                            key={idx}
                            className="flex justify-between items-center p-2 rounded-lg bg-slate-50 dark:bg-slate-900"
                          >
                            <div className="flex items-center gap-3">
                              <div className="w-6 h-6 rounded-full bg-slate-200 dark:bg-slate-800 flex items-center justify-center text-xs font-bold text-slate-500 tabular-nums">
                                {idx + 1}
                              </div>
                              <div>
                                <div className="font-bold text-slate-800 dark:text-slate-200 text-sm">
                                  {sup.name}
                                </div>
                                <div className="text-[10px] text-slate-400 tabular-nums">
                                  {sup.itemsCount} قطعة
                                </div>
                              </div>
                            </div>
                            <div className="font-bold text-slate-600 dark:text-slate-400 text-sm tabular-nums">
                              {sup.stockValue.toLocaleString()} ج.م
                            </div>
                          </div>
                        ))
                      ) : (
                        <div className="text-center text-slate-400 text-xs py-4">
                          لا توجد بيانات موردين
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                {/* Low Stock Alerts Card */}
                <div className="bg-white dark:bg-slate-800 p-6 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-sm">
                  <div className="flex items-center justify-between mb-4">
                    <h4 className="text-sm font-bold text-slate-700 dark:text-slate-200 flex items-center gap-2">
                      <AlertTriangle size={16} className="text-amber-500" /> تنبيهات نواقص المخزون
                    </h4>
                    <span className="text-xs font-bold text-slate-500 dark:text-slate-400 tabular-nums">
                      {analytics.lowStockItems.length} صنف
                    </span>
                  </div>
                  {analytics.lowStockItems.length > 0 ? (
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 max-h-64 overflow-y-auto custom-scrollbar">
                      {analytics.lowStockItems.map((item) => (
                        <div
                          key={item.id}
                          className="p-3 rounded-xl bg-rose-50/70 dark:bg-rose-950/20 border border-rose-200/70 dark:border-rose-900/40 flex items-center justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <div className="font-bold text-xs text-slate-800 dark:text-slate-100 truncate">
                              {item.name}
                            </div>
                            <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                              {item.supplier} • الحد الأدنى: {item.minLevel}
                            </div>
                          </div>
                          <div className="text-sm font-black text-rose-600 dark:text-rose-400 shrink-0 tabular-nums">
                            {item.availableCount} متاح
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="text-center text-emerald-600 dark:text-emerald-400 text-xs font-bold py-4">
                      جميع أصناف المخزون فوق الحد الأدنى المحدد
                    </div>
                  )}
                </div>

                {/* Smart Reorder Radar (Synced with settings.inventoryReorderDays) */}
                <div className="bg-white dark:bg-slate-800 p-6 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-sm space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100 dark:border-slate-700">
                    <div>
                      <h4 className="text-sm font-bold text-slate-800 dark:text-white flex items-center gap-2">
                        <TrendingUp size={16} className="text-orange-500" />
                        رادار إعادة الطلب الذكي (تغطية {analytics.reorderHorizonDays} يوم)
                      </h4>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        تحليل معدل البيع خلال آخر 30 يوماً واقتراح كميات الشراء حسب إعدادات المخزون
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-bold text-orange-600 dark:text-orange-400 tabular-nums">
                        {analytics.reorderItems.length} صنف · ميزانية مقترحة:{" "}
                        {Math.round(analytics.totalEstimatedReorderBudget).toLocaleString()} ج.م
                      </span>
                      {onOpenInventory && (
                        <button
                          type="button"
                          onClick={() => onOpenInventory("list")}
                          className="min-h-[38px] px-3 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-xs font-bold transition whitespace-nowrap"
                        >
                          فتح المخزن
                        </button>
                      )}
                    </div>
                  </div>

                  {analytics.reorderItems.length > 0 ? (
                    <div className="overflow-x-auto max-h-72 overflow-y-auto custom-scrollbar">
                      <table className="w-full text-xs text-right">
                        <thead className="bg-slate-50 dark:bg-slate-900 text-slate-500 border-b border-slate-200 dark:border-slate-700">
                          <tr>
                            <th className="p-2.5">الصنف والمورد</th>
                            <th className="p-2.5">المتاح</th>
                            <th className="p-2.5">مبيعات 30 يوم</th>
                            <th className="p-2.5">يكفي لمدة</th>
                            <th className="p-2.5">اطلب (+)</th>
                            <th className="p-2.5">التكلفة التقديرية</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-700 tabular-nums">
                          {analytics.reorderItems.map((item) => (
                            <tr key={item.id}>
                              <td className="p-2.5">
                                <div className="font-bold text-slate-800 dark:text-slate-100">
                                  {item.name}
                                </div>
                                <div className="text-[11px] text-slate-400">
                                  {item.supplier}
                                </div>
                              </td>
                              <td
                                className={`p-2.5 font-black ${
                                  item.available === 0
                                    ? "text-rose-600 dark:text-rose-400"
                                    : "text-slate-700 dark:text-slate-200"
                                }`}
                              >
                                {item.available}
                              </td>
                              <td className="p-2.5 text-slate-600 dark:text-slate-300">
                                {item.sold30d}
                              </td>
                              <td className="p-2.5 text-slate-600 dark:text-slate-300">
                                {item.daysRemaining !== null
                                  ? `${item.daysRemaining} يوم`
                                  : `≤ الحد (${item.minLevel})`}
                              </td>
                              <td className="p-2.5 font-black text-orange-600 dark:text-orange-400">
                                +{item.suggestedOrderQty}
                              </td>
                              <td className="p-2.5 font-bold text-slate-700 dark:text-slate-200">
                                {Math.round(item.estimatedReorderCost).toLocaleString()} ج.م
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    <div className="text-center text-emerald-600 dark:text-emerald-400 text-xs font-bold py-4">
                      جميع الأصناف تغطي فترة {analytics.reorderHorizonDays} يوم القادمة بأمان
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* 4. TAILORING, CALENDAR & EMPLOYEES TAB */}
            {activeTab === "tailoring" && (
              <div className="space-y-6 max-w-6xl mx-auto animate-fade-in">
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div className="bg-white dark:bg-slate-800 p-5 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-sm text-center">
                    <div className="text-amber-500 flex justify-center mb-2">
                      <Scissors size={28} />
                    </div>
                    <div className="text-2xl font-black text-slate-800 dark:text-white tabular-nums">
                      {analytics.tailoringCount}
                    </div>
                    <div className="text-xs font-bold text-slate-500">
                      طلبات {timeFilter === "MONTH" ? "الشهر" : "الكل"}
                    </div>
                  </div>
                  <div className="bg-white dark:bg-slate-800 p-5 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-sm text-center">
                    <div className="text-blue-500 flex justify-center mb-2">
                      <Clock size={28} />
                    </div>
                    <div className="text-2xl font-black text-slate-800 dark:text-white tabular-nums">
                      {analytics.tailoringActive}
                    </div>
                    <div className="text-xs font-bold text-slate-500">
                      طلبات جارية
                    </div>
                  </div>
                  <div className="bg-white dark:bg-slate-800 p-5 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-sm text-center">
                    <div className="text-red-500 flex justify-center mb-2">
                      <AlertTriangle size={28} />
                    </div>
                    <div className="text-2xl font-black text-red-600 dark:text-red-400 tabular-nums">
                      {analytics.tailoringDebt.toLocaleString()}
                    </div>
                    <div className="text-xs font-bold text-slate-500">
                      ديون العملاء (باقي الحساب)
                    </div>
                  </div>
                </div>

                {/* Work Calendar Schedule & Attendance Pulse */}
                <div className="bg-white dark:bg-slate-800 p-5 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-sm space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100 dark:border-slate-700">
                    <div>
                      <h4 className="font-bold text-slate-800 dark:text-white text-sm flex items-center gap-2">
                        <CalendarDays size={18} className="text-amber-500" />
                        حالة تقويم العمل والمواعيد والحضور اليومي
                      </h4>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        متابعة مواعيد التسليم الحرجة والتذكيرات وغياب الفريق المتزامن مع التقويم
                      </p>
                    </div>
                    {onOpenCalendar && (
                      <button
                        type="button"
                        onClick={onOpenCalendar}
                        className="min-h-[44px] px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-xs font-bold transition whitespace-nowrap"
                      >
                        فتح تقويم العمل
                      </button>
                    )}
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200/70 dark:border-slate-700">
                      <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                        تسليمات اليوم
                      </div>
                      <div className="text-xl font-black text-amber-600 dark:text-amber-400 mt-1 tabular-nums">
                        {formatDigits(analytics.todayDeliveriesCount, settings.numberFormatStyle)}
                      </div>
                    </div>
                    <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200/70 dark:border-slate-700">
                      <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                        تسليمات متأخرة
                      </div>
                      <div className={`text-xl font-black mt-1 tabular-nums ${analytics.overdueDeliveriesCount > 0 ? "text-rose-600 dark:text-rose-400" : "text-emerald-600 dark:text-emerald-400"}`}>
                        {formatDigits(analytics.overdueDeliveriesCount, settings.numberFormatStyle)}
                      </div>
                    </div>
                    <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200/70 dark:border-slate-700">
                      <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                        الـ 7 أيام وتذكيرات
                      </div>
                      <div className="text-xl font-black text-blue-600 dark:text-blue-400 mt-1 tabular-nums">
                        {formatDigits(analytics.upcoming7DaysCount, settings.numberFormatStyle)} · {formatDigits(analytics.todayRemindersCount + analytics.upcoming7RemindersCount, settings.numberFormatStyle)}
                      </div>
                    </div>
                    <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200/70 dark:border-slate-700">
                      <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400 flex items-center gap-1">
                        <UserX size={13} className="text-rose-500" /> غياب اليوم / الفترة
                      </div>
                      <div className="text-xl font-black text-slate-800 dark:text-white mt-1 tabular-nums">
                        {formatDigits(analytics.absentTodayEmployees.length, settings.numberFormatStyle)} / {formatDigits(analytics.totalAbsencesCount, settings.numberFormatStyle)}
                      </div>
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                  <div className="bg-white dark:bg-slate-800 p-6 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-sm flex flex-col min-h-[380px]">
                    <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
                      <h4 className="font-bold text-slate-800 dark:text-white flex items-center gap-2">
                        <Users size={18} className="text-blue-500" /> رواتب وإنتاجية الموظفين ({analytics.employeePerformance.length})
                      </h4>
                      {onOpenEmployees && (
                        <button
                          type="button"
                          onClick={onOpenEmployees}
                          className="min-h-[40px] px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold transition whitespace-nowrap"
                        >
                          إدارة الموظفين
                        </button>
                      )}
                    </div>
                    <div className="flex flex-col gap-3 flex-1 min-h-0">
                      <div className="bg-blue-50 dark:bg-blue-900/10 p-3.5 rounded-xl border border-blue-100 dark:border-blue-900/20 shrink-0 space-y-2">
                        <div className="flex justify-between items-center">
                          <div>
                            <div className="font-bold text-blue-800 dark:text-blue-300 text-sm">
                              صافي المتبقي المستحق للفريق
                            </div>
                            <div className="text-[10px] text-blue-600 dark:text-blue-400 opacity-80">
                              تكلفة الفترة الموثقة: {analytics.totalSalariesPaid.toLocaleString()} ج.م
                            </div>
                          </div>
                          <div className="text-2xl font-black text-blue-700 dark:text-blue-400 tabular-nums">
                            {analytics.currentNetPayableTotal.toLocaleString()}{" "}
                            <span className="text-sm font-normal">ج.م</span>
                          </div>
                        </div>
                        <div className="grid grid-cols-3 gap-2 pt-2 border-t border-blue-200/60 dark:border-blue-800/40 text-[11px] font-bold tabular-nums">
                          <div className="text-slate-600 dark:text-slate-300">
                            أساسي: {analytics.currentBaseSalaries.toLocaleString()}
                          </div>
                          <div className="text-emerald-600 dark:text-emerald-400 text-center">
                            حوافز: +{analytics.currentAdditionsTotal.toLocaleString()}
                          </div>
                          <div className="text-rose-600 dark:text-rose-400 text-left">
                            سلف/خصم: -{(analytics.currentWithdrawalsTotal + analytics.currentPenaltiesTotal).toLocaleString()}
                          </div>
                        </div>
                      </div>
                      <div className="flex-1 max-h-64 overflow-y-auto custom-scrollbar pr-1 space-y-2">
                        {analytics.employeePerformance.length > 0 ? (
                          analytics.employeePerformance.map((emp) => (
                            <div
                              key={emp.id}
                              className="flex justify-between items-center p-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-100 dark:border-slate-800 text-xs gap-2"
                            >
                              <div className="min-w-0">
                                <div className="font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                                  <span className="truncate">{emp.name}</span>
                                  {emp.isAbsentToday && (
                                    <span className="text-[10px] font-extrabold text-rose-600 dark:text-rose-400 shrink-0">
                                      · غائب اليوم
                                    </span>
                                  )}
                                </div>
                                <div className="text-[10px] text-slate-400 tabular-nums mt-0.5">
                                  أساسي {emp.salary.toLocaleString()} · حوافز +{emp.additions.toLocaleString()} · خصم -{(emp.withdrawals + emp.penalties).toLocaleString()} · غياب {emp.absencesInPeriod} · إنجاز {emp.completedOrdersCount}/{emp.assignedOrdersCount}
                                </div>
                              </div>
                              <div className="text-left shrink-0">
                                <div className="font-black text-blue-600 dark:text-blue-400 tabular-nums">
                                  {emp.netPayable.toLocaleString()} ج.م
                                </div>
                                <div className="text-[10px] text-slate-400">صافي مستحق</div>
                              </div>
                            </div>
                          ))
                        ) : (
                          <div className="text-xs text-slate-400 p-4 text-center">
                            لا يوجد موظفون مسجلون حالياً
                          </div>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="bg-white dark:bg-slate-800 p-6 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-sm flex flex-col min-h-[380px]">
                    <h4 className="font-bold text-slate-800 dark:text-white mb-4 flex items-center gap-2">
                      <CreditCard size={18} className="text-red-500" /> حسابات
                      معلقة (الديون)
                    </h4>
                    <div className="flex-1 overflow-y-auto custom-scrollbar pr-2 space-y-3">
                      {analytics.debtorOrders.length > 0 ? (
                        analytics.debtorOrders.map((o, idx) => {
                          const remaining = Math.max(
                            0,
                            parseFloat(o.price || "0") -
                              parseFloat(o.discount || "0") -
                              parseFloat(o.deposit || "0"),
                          );
                          return (
                            <div
                              key={idx}
                              className="flex justify-between items-center p-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-100 dark:border-slate-800"
                            >
                              <div>
                                <div className="font-bold text-slate-800 dark:text-slate-200 text-sm">
                                  {o.customerName}
                                </div>
                                <div className="text-[10px] text-slate-400 mt-0.5">
                                  {o.phone || "بدون رقم"}
                                </div>
                              </div>
                              <div className="flex items-center gap-3">
                                <div className="text-right">
                                  <div className="font-black text-red-600 dark:text-red-400 tabular-nums">
                                    {remaining.toLocaleString()}
                                  </div>
                                  <div className="text-[9px] text-slate-400 font-medium">
                                    متبقي ج.م
                                  </div>
                                </div>
                                {o.phone && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const cleanDigits = o.phone.replace(/[^0-9]/g, "");
                                      const normalizedPhone = cleanDigits.startsWith("01")
                                        ? `2${cleanDigits}`
                                        : cleanDigits;
                                      const msg = `السلام عليكم يا أستاذ ${o.customerName}، تذكير ودي من مشغل ${settings.appName || "أندرو"} لوجود حساب معلق بقيمة ${remaining.toLocaleString()} ج.م على طلبك. شكراً لثقتكم.`;
                                      void openExternalUrl(
                                        `https://wa.me/${normalizedPhone}?text=${encodeURIComponent(msg)}`,
                                      );
                                    }}
                                    title="إرسال تذكير واتساب"
                                    aria-label={`إرسال تذكير واتساب إلى ${o.customerName}`}
                                    className="p-2 bg-emerald-100 hover:bg-emerald-200 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-400 rounded-lg transition"
                                  >
                                    <MessageCircle size={16} />
                                  </button>
                                )}
                              </div>
                            </div>
                          );
                        })
                      ) : (
                        <div className="text-center text-slate-400 text-xs py-8 h-full flex flex-col justify-center gap-2">
                          <CheckCircle2
                            size={32}
                            className="mx-auto text-green-500 opacity-50"
                          />
                          جميع الحسابات مكتملة الدفع
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
      <PrintPreviewModal
        isOpen={showPrintPreview}
        onClose={() => setShowPrintPreview(false)}
        htmlContent={printContent}
        title={settings?.skipPreviewForBarcodeAndThermal ? "طباعة التقرير الموحد" : "معاينة طباعة التقرير الموحد"}
        category="document"
        windowContext="stats_report"
        defaultFormat={(localStorage.getItem("andrew_default_paper_document") || "A4") as any}
        onConfirmPrint={() => {
          setShowPrintPreview(false);
        }}
      />
    </div>
  );
};

export default StatsDashboard;
