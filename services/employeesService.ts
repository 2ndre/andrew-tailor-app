import {
  Employee,
  Order,
  OrderStatus,
  PayrollRecord,
  TransactionType,
  formatDigits,
} from "../types";
import { formatLocalYMD } from "./notificationSchedulerService";
import { escapeHtml } from "./inventoryPosService";

export type NumberFormatStyle = "western" | "eastern";

export type EmployeeListFilter =
  | "all"
  | "active_orders"
  | "absent_today"
  | "with_balance";

export type EmployeeSortMode =
  | "default"
  | "net_desc"
  | "active_orders_desc"
  | "name_asc";

export type ProductionStatusFilter = "all" | "active" | "done";

export interface EmployeeFinancialStats {
  totalAdditions: number;
  totalDeductions: number;
  withdrawalsTotal: number;
  penaltiesTotal: number;
  commissionsTotal: number;
  bonusesTotal: number;
  netSalary: number;
}

export interface EmployeeOrderCounts {
  total: number;
  active: number;
}

export interface TeamPayrollSummary {
  count: number;
  totalBase: number;
  totalNet: number;
  totalAdditions: number;
  totalDeductions: number;
  absentTodayCount: number;
}

export interface EmployeeProductionStats {
  totalOrders: number;
  completedOrders: number;
  activeOrders: number;
  totalValue: number;
  ordersList: Order[];
}

export const TRANSACTION_META: Record<
  TransactionType,
  { label: string; isAddition: boolean; chipClass: string; iconColor: string }
> = {
  withdrawal: {
    label: "سحب / سلفة",
    isAddition: false,
    chipClass:
      "bg-rose-50 text-rose-700 dark:bg-rose-900/30 dark:text-rose-300",
    iconColor: "text-rose-600 dark:text-rose-400",
  },
  penalty: {
    label: "خصم / جزاء",
    isAddition: false,
    chipClass:
      "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300",
    iconColor: "text-slate-600 dark:text-slate-300",
  },
  bonus: {
    label: "مكافأة",
    isAddition: true,
    chipClass:
      "bg-emerald-50 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300",
    iconColor: "text-emerald-600 dark:text-emerald-400",
  },
  commission: {
    label: "عمولة إنتاج",
    isAddition: true,
    chipClass:
      "bg-blue-50 text-blue-700 dark:bg-blue-900/30 dark:text-blue-300",
    iconColor: "text-blue-600 dark:text-blue-400",
  },
};

export const WEEKDAY_SHORT = ["ح", "ن", "ث", "ر", "خ", "ج", "س"];

export const roundCurrency = (value: number): number =>
  Math.round((Number(value) || 0) * 100) / 100;

export const formatEmployeeNumber = (
  val: number | string,
  numStyle: NumberFormatStyle = "western"
): string => {
  const formatted =
    typeof val === "number"
      ? roundCurrency(val).toLocaleString("en-US")
      : String(val);
  return formatDigits(formatted, numStyle);
};

export const normalizePhoneForWa = (phone?: string): string => {
  const digits = (phone || "").replace(/[^0-9]/g, "");
  if (!digits) return "";
  if (digits.startsWith("01") && digits.length === 11) return `2${digits}`;
  if (digits.startsWith("00")) return digits.slice(2);
  return digits;
};

export function calculateEmployeeFinancialStats(
  emp: Employee
): EmployeeFinancialStats {
  let totalAdditions = 0;
  let totalDeductions = 0;
  let withdrawalsTotal = 0;
  let penaltiesTotal = 0;
  let commissionsTotal = 0;
  let bonusesTotal = 0;

  (emp.transactions || []).forEach((t) => {
    const amt = Number(t.amount) || 0;
    if (t.type === "bonus" || t.type === "commission") {
      totalAdditions += amt;
      if (t.type === "commission") commissionsTotal += amt;
      else bonusesTotal += amt;
    } else {
      totalDeductions += amt;
      if (t.type === "withdrawal") withdrawalsTotal += amt;
      else penaltiesTotal += amt;
    }
  });

  const baseSalary = Number(emp.salary) || 0;
  return {
    totalAdditions: roundCurrency(totalAdditions),
    totalDeductions: roundCurrency(totalDeductions),
    withdrawalsTotal: roundCurrency(withdrawalsTotal),
    penaltiesTotal: roundCurrency(penaltiesTotal),
    commissionsTotal: roundCurrency(commissionsTotal),
    bonusesTotal: roundCurrency(bonusesTotal),
    netSalary: roundCurrency(baseSalary + totalAdditions - totalDeductions),
  };
}

export function buildActiveOrderCountsByEmp(
  orders: Order[]
): Map<string, EmployeeOrderCounts> {
  const map = new Map<string, EmployeeOrderCounts>();
  orders.forEach((o) => {
    if (o.isDeleted || !o.assigneeId) return;
    const cur = map.get(o.assigneeId) || { total: 0, active: 0 };
    cur.total += 1;
    if (
      o.status === OrderStatus.PENDING ||
      o.status === OrderStatus.IN_PROGRESS
    ) {
      cur.active += 1;
    }
    map.set(o.assigneeId, cur);
  });
  return map;
}

export function calculateTeamSummary(
  employees: Employee[],
  todayYmd: string
): TeamPayrollSummary {
  let totalBase = 0;
  let totalNet = 0;
  let totalAdditions = 0;
  let totalDeductions = 0;
  let absentTodayCount = 0;

  employees.forEach((emp) => {
    const st = calculateEmployeeFinancialStats(emp);
    totalBase += Number(emp.salary) || 0;
    totalNet += st.netSalary;
    totalAdditions += st.totalAdditions;
    totalDeductions += st.totalDeductions;
    if ((emp.absenceDates || []).includes(todayYmd)) {
      absentTodayCount += 1;
    }
  });

  return {
    count: employees.length,
    totalBase: roundCurrency(totalBase),
    totalNet: roundCurrency(totalNet),
    totalAdditions: roundCurrency(totalAdditions),
    totalDeductions: roundCurrency(totalDeductions),
    absentTodayCount,
  };
}

export function filterAndSortEmployees(
  employees: Employee[],
  search: string,
  listFilter: EmployeeListFilter,
  sortMode: EmployeeSortMode,
  activeOrderCountsByEmp: Map<string, EmployeeOrderCounts>,
  todayYmd: string
): Employee[] {
  const q = search.trim().toLowerCase();
  const filtered = employees.filter((emp) => {
    const matchesSearch =
      !q ||
      emp.name.toLowerCase().includes(q) ||
      (emp.phone || "").toLowerCase().includes(q);
    if (!matchesSearch) return false;
    if (listFilter === "active_orders") {
      return (activeOrderCountsByEmp.get(emp.id)?.active || 0) > 0;
    }
    if (listFilter === "absent_today") {
      return (emp.absenceDates || []).includes(todayYmd);
    }
    if (listFilter === "with_balance") {
      return calculateEmployeeFinancialStats(emp).netSalary > 0;
    }
    return true;
  });

  if (sortMode === "default") return filtered;

  return [...filtered].sort((a, b) => {
    if (sortMode === "net_desc") {
      return (
        calculateEmployeeFinancialStats(b).netSalary -
        calculateEmployeeFinancialStats(a).netSalary
      );
    }
    if (sortMode === "active_orders_desc") {
      const activeB = activeOrderCountsByEmp.get(b.id)?.active || 0;
      const activeA = activeOrderCountsByEmp.get(a.id)?.active || 0;
      if (activeB !== activeA) return activeB - activeA;
      return (
        (activeOrderCountsByEmp.get(b.id)?.total || 0) -
        (activeOrderCountsByEmp.get(a.id)?.total || 0)
      );
    }
    return a.name.localeCompare(b.name, "ar");
  });
}

export function calculateEmployeeProductionStats(
  employeeId: string | null,
  orders: Order[],
  statusFilter: ProductionStatusFilter
): EmployeeProductionStats | null {
  if (!employeeId) return null;

  const empOrders = orders
    .filter((o) => !o.isDeleted && o.assigneeId === employeeId)
    .sort((a, b) => {
      const timeB = new Date(b.receivedDate || b.deliveryDate || 0).getTime();
      const timeA = new Date(a.receivedDate || a.deliveryDate || 0).getTime();
      return timeB - timeA;
    });

  const totalOrders = empOrders.length;
  const completedOrders = empOrders.filter(
    (o) =>
      o.status === OrderStatus.COMPLETED ||
      o.status === OrderStatus.DELIVERED
  ).length;
  const activeOrders = empOrders.filter(
    (o) =>
      o.status === OrderStatus.IN_PROGRESS ||
      o.status === OrderStatus.PENDING
  ).length;

  const totalValue = roundCurrency(
    empOrders
      .filter(
        (o) =>
          o.status === OrderStatus.COMPLETED ||
          o.status === OrderStatus.DELIVERED
      )
      .reduce((sum, o) => sum + (parseFloat(o.price) || 0), 0)
  );

  const ordersList = empOrders.filter((o) => {
    if (statusFilter === "active") {
      return (
        o.status === OrderStatus.PENDING ||
        o.status === OrderStatus.IN_PROGRESS
      );
    }
    if (statusFilter === "done") {
      return (
        o.status === OrderStatus.COMPLETED ||
        o.status === OrderStatus.DELIVERED
      );
    }
    return true;
  });

  return {
    totalOrders,
    completedOrders,
    activeOrders,
    totalValue,
    ordersList,
  };
}

export function buildEmployeeSummaryText(
  emp: Employee,
  stats: EmployeeFinancialStats,
  appName: string,
  numStyle: NumberFormatStyle
): string {
  const fmt = (n: number) => formatEmployeeNumber(n, numStyle);
  const absencesCount = (emp.absenceDates || []).length;
  return [
    `مرحباً ${emp.name}، ملخص حسابك في ${appName || "المشغل"}:`,
    `• الراتب الأساسي: ${fmt(emp.salary || 0)} ج.م`,
    `• الإضافي والعمولات: +${fmt(stats.totalAdditions)} ج.م`,
    `• السحب والخصم: -${fmt(stats.totalDeductions)} ج.م`,
    `• أيام الغياب المسجلة: ${fmt(absencesCount)} يوم`,
    `• الصافي المستحق: ${fmt(stats.netSalary)} ج.م`,
  ].join("\n");
}

export function buildEmployeesCsv(
  employees: Employee[],
  todayYmd: string
): string {
  const headers = [
    "الاسم",
    "الهاتف",
    "الراتب الأساسي",
    "إضافي ومكافآت",
    "سلف وخصومات",
    "الصافي المستحق",
    "أيام الغياب",
    "تاريخ الانضمام",
  ];
  const csvEscape = (v: unknown) => {
    const s = String(v ?? "").replace(/"/g, '""');
    return `"${s}"`;
  };
  const lines = [
    headers.map(csvEscape).join(","),
    ...employees.map((emp) => {
      const st = calculateEmployeeFinancialStats(emp);
      return [
        emp.name,
        emp.phone || "",
        roundCurrency(emp.salary || 0),
        st.totalAdditions,
        st.totalDeductions,
        st.netSalary,
        (emp.absenceDates || []).length,
        emp.joinDate ? formatLocalYMD(new Date(emp.joinDate)) : "",
      ]
        .map(csvEscape)
        .join(",");
    }),
  ];
  return `\uFEFF${lines.join("\r\n")}` || todayYmd;
}

const wrapPayrollDocumentHtml = (
  appName: string,
  reportTitle: string,
  blackLogo: string,
  bodyHtml: string,
  numStyle: NumberFormatStyle
): string => {
  const issuedAt = formatDigits(new Date().toLocaleString("ar-EG"), numStyle);
  const copyrightYear = formatDigits(String(new Date().getFullYear()), numStyle);
  return `
    <!DOCTYPE html>
    <html lang="ar" dir="rtl">
    <head>
      <meta charset="UTF-8">
      <title>${escapeHtml(reportTitle)}</title>
      <link href="https://fonts.googleapis.com/css2?family=Cairo:wght@400;600;700;800&display=swap" rel="stylesheet">
      <style>
        @page { size: A4; margin: 14mm; }
        html, body { width: 100%; height: auto; margin: 0; padding: 10px; background: #fff; color: #0f172a; font-family: 'Cairo', sans-serif; direction: rtl; overflow: visible !important; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
        *, p, span, div, td, th, h1 { overflow: visible !important; text-overflow: clip !important; }
        @media print { html, body, * { overflow: visible !important; text-overflow: clip !important; } }
        .num { font-variant-numeric: tabular-nums; }
        .hdr { display: flex; justify-content: space-between; align-items: center; border-bottom: 2px dashed #cbd5e1; padding-bottom: 12px; margin-bottom: 16px; }
        .grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; margin-bottom: 16px; }
        .card { border: 1px solid #cbd5e1; background: #f8fafc; border-radius: 8px; padding: 10px; text-align: center; }
        .card-label { font-size: 10px; font-weight: 700; color: #64748b; margin-bottom: 4px; }
        .card-val { font-size: 15px; font-weight: 800; }
        .sec-title { font-size: 12px; font-weight: 800; border-right: 3px solid #d97706; padding-right: 8px; margin: 14px 0 8px; }
        table { width: 100%; border-collapse: collapse; margin-bottom: 14px; font-size: 11px; }
        th, td { border: 1px solid #cbd5e1; padding: 6px 8px; text-align: right; }
        th { background: #f1f5f9; font-weight: 800; color: #334155; }
        .ftr { margin-top: 22px; border-top: 1px dashed #cbd5e1; padding-top: 10px; text-align: center; font-size: 10px; color: #64748b; }
      </style>
    </head>
    <body>
      <div class="hdr">
        <div>
          <h1 style="margin:0; font-size:19px; font-weight:800;">${escapeHtml(appName)}</h1>
          <div style="font-size:13px; font-weight:700; color:#334155; margin-top:3px;">${escapeHtml(reportTitle)}</div>
          <div class="num" style="font-size:10px; color:#64748b; margin-top:2px;">تاريخ الإصدار: ${escapeHtml(issuedAt)}</div>
        </div>
        ${blackLogo ? `<img src="${blackLogo}" style="width:62px; height:62px; object-fit:contain;" alt="Logo" />` : ""}
      </div>
      ${bodyHtml}
      <div class="ftr">تم إصدار الكشف من نظام ${escapeHtml(appName)} لإدارة فريق العمل والرواتب © ${escapeHtml(copyrightYear)}</div>
    </body>
    </html>
  `;
};

export function buildEmployeeStatementHtml(params: {
  employee: Employee;
  completedOrders: number;
  appName: string;
  blackLogo: string;
  numStyle: NumberFormatStyle;
}): { title: string; html: string } {
  const { employee, completedOrders, appName, blackLogo, numStyle } = params;
  const fmt = (n: number) => formatEmployeeNumber(n, numStyle);
  const st = calculateEmployeeFinancialStats(employee);
  const reportTitle = `كشف راتب ومستحقات: ${employee.name}`;

  const txRows = (employee.transactions || [])
    .map((t) => {
      const meta = TRANSACTION_META[t.type];
      const dateStr = formatDigits(
        new Date(t.date).toLocaleDateString("ar-EG"),
        numStyle
      );
      return `
        <tr>
          <td class="num">${escapeHtml(dateStr)}</td>
          <td>${escapeHtml(meta.label)}</td>
          <td>${escapeHtml(t.note || "-")}</td>
          <td class="num" style="font-weight:700; color:${meta.isAddition ? "#15803d" : "#be123c"};">${meta.isAddition ? "+" : "-"}${escapeHtml(fmt(t.amount))} ج.م</td>
        </tr>
      `;
    })
    .join("");

  const archiveRows = (employee.payrollHistory || [])
    .slice(0, 12)
    .map(
      (r) => `
        <tr>
          <td>${escapeHtml(r.month)}</td>
          <td class="num">${escapeHtml(fmt(r.baseSalary))} ج.م</td>
          <td class="num" style="color:#15803d;">+${escapeHtml(fmt(r.totalAdditions))}</td>
          <td class="num" style="color:#be123c;">-${escapeHtml(fmt(r.totalDeductions))}</td>
          <td class="num" style="font-weight:800;">${escapeHtml(fmt(r.netSalary))} ج.م</td>
        </tr>
      `
    )
    .join("");

  const absentDates = (employee.absenceDates || []).slice().sort();
  const absentSummary =
    absentDates.length > 0
      ? ` (${absentDates.map((d) => escapeHtml(formatDigits(d, numStyle))).join("، ")})`
      : "";

  const bodyHtml = `
    <div class="grid">
      <div class="card"><div class="card-label">الراتب الأساسي</div><div class="card-val num">${escapeHtml(fmt(employee.salary || 0))} ج.م</div></div>
      <div class="card"><div class="card-label">إجمالي الإضافي</div><div class="card-val num" style="color:#15803d;">+${escapeHtml(fmt(st.totalAdditions))} ج.م</div></div>
      <div class="card"><div class="card-label">إجمالي السحب والخصم</div><div class="card-val num" style="color:#be123c;">-${escapeHtml(fmt(st.totalDeductions))} ج.م</div></div>
      <div class="card"><div class="card-label">الصافي المستحق الآن</div><div class="card-val num" style="color:#b45309;">${escapeHtml(fmt(st.netSalary))} ج.م</div></div>
    </div>
    <div style="font-size:11px; color:#475569; margin-bottom:14px; line-height:1.7;">
      الهاتف: <span class="num" dir="ltr">${escapeHtml(employee.phone || "-")}</span> · أيام الغياب المسجلة: <span class="num">${escapeHtml(fmt(absentDates.length))}</span> يوم${absentSummary} · الطلبات المنجزة: <span class="num">${escapeHtml(fmt(completedOrders))}</span>
    </div>
    <div class="sec-title">حركات الشهر الحالي (${escapeHtml(fmt((employee.transactions || []).length))})</div>
    <table>
      <thead><tr><th>التاريخ</th><th>النوع</th><th>البيان</th><th>المبلغ</th></tr></thead>
      <tbody>${txRows || '<tr><td colspan="4" style="text-align:center;">لا توجد حركات مسجلة في الدورة الحالية</td></tr>'}</tbody>
    </table>
    <div class="sec-title">أرشيف الرواتب المغلقة (${escapeHtml(fmt((employee.payrollHistory || []).length))})</div>
    <table>
      <thead><tr><th>الشهر</th><th>الأساسي</th><th>إضافي</th><th>خصم/سحب</th><th>صافي المقبوض</th></tr></thead>
      <tbody>${archiveRows || '<tr><td colspan="5" style="text-align:center;">لا يوجد سجل أرشيف حتى الآن</td></tr>'}</tbody>
    </table>
  `;

  return {
    title: reportTitle,
    html: wrapPayrollDocumentHtml(
      appName,
      reportTitle,
      blackLogo,
      bodyHtml,
      numStyle
    ),
  };
}

export function buildTeamPayrollHtml(params: {
  employees: Employee[];
  teamSummary: TeamPayrollSummary;
  activeOrderCountsByEmp: Map<string, EmployeeOrderCounts>;
  appName: string;
  blackLogo: string;
  numStyle: NumberFormatStyle;
}): { title: string; html: string } {
  const {
    employees,
    teamSummary,
    activeOrderCountsByEmp,
    appName,
    blackLogo,
    numStyle,
  } = params;
  const fmt = (n: number) => formatEmployeeNumber(n, numStyle);
  const reportTitle = "كشف مسير رواتب وحضور فريق العمل";

  const rows = employees
    .map((emp, idx) => {
      const st = calculateEmployeeFinancialStats(emp);
      const ordInfo = activeOrderCountsByEmp.get(emp.id) || {
        total: 0,
        active: 0,
      };
      return `
        <tr>
          <td class="num">${escapeHtml(fmt(idx + 1))}</td>
          <td style="font-weight:700;">${escapeHtml(emp.name)}</td>
          <td class="num" dir="ltr">${escapeHtml(emp.phone || "-")}</td>
          <td class="num">${escapeHtml(fmt(emp.salary || 0))}</td>
          <td class="num" style="color:#15803d;">+${escapeHtml(fmt(st.totalAdditions))}</td>
          <td class="num" style="color:#be123c;">-${escapeHtml(fmt(st.totalDeductions))}</td>
          <td class="num" style="font-weight:800; color:#b45309;">${escapeHtml(fmt(st.netSalary))} ج.م</td>
          <td class="num">${escapeHtml(fmt((emp.absenceDates || []).length))} يوم</td>
          <td class="num">${escapeHtml(fmt(ordInfo.active))} جاري / ${escapeHtml(fmt(ordInfo.total))} إجمالي</td>
        </tr>
      `;
    })
    .join("");

  const bodyHtml = `
    <div class="grid">
      <div class="card"><div class="card-label">عدد الموظفين</div><div class="card-val num">${escapeHtml(fmt(teamSummary.count))}</div></div>
      <div class="card"><div class="card-label">إجمالي الأساسي</div><div class="card-val num">${escapeHtml(fmt(teamSummary.totalBase))} ج.م</div></div>
      <div class="card"><div class="card-label">إضافي / خصومات</div><div class="card-val num">+${escapeHtml(fmt(teamSummary.totalAdditions))} / -${escapeHtml(fmt(teamSummary.totalDeductions))}</div></div>
      <div class="card"><div class="card-label">صافي الرواتب المستحقة</div><div class="card-val num" style="color:#b45309;">${escapeHtml(fmt(teamSummary.totalNet))} ج.م</div></div>
    </div>
    <div class="sec-title">جدول الرواتب والحضور (${escapeHtml(fmt(employees.length))})</div>
    <table>
      <thead><tr><th>#</th><th>الموظف</th><th>الهاتف</th><th>الأساسي</th><th>إضافي</th><th>سحب/خصم</th><th>الصافي</th><th>الغياب</th><th>الطلبات</th></tr></thead>
      <tbody>${rows || '<tr><td colspan="9" style="text-align:center;">لا يوجد موظفون</td></tr>'}</tbody>
    </table>
  `;

  return {
    title: reportTitle,
    html: wrapPayrollDocumentHtml(
      appName,
      reportTitle,
      blackLogo,
      bodyHtml,
      numStyle
    ),
  };
}

export function buildArchivedPayrollReceiptHtml(params: {
  employee: Employee;
  record: PayrollRecord;
  appName: string;
  blackLogo: string;
  numStyle: NumberFormatStyle;
}): { title: string; html: string } {
  const { employee, record, appName, blackLogo, numStyle } = params;
  const fmt = (n: number) => formatEmployeeNumber(n, numStyle);
  const reportTitle = `إيصال راتب (${record.month}): ${employee.name}`;
  const closedDateStr = formatDigits(
    new Date(record.closedDate).toLocaleDateString("ar-EG"),
    numStyle
  );

  const bodyHtml = `
    <div style="font-size:12px; color:#334155; margin-bottom:14px;">
      الموظف: <strong>${escapeHtml(employee.name)}</strong> · الهاتف: <span class="num" dir="ltr">${escapeHtml(employee.phone || "-")}</span> · تاريخ الإغلاق: <span class="num">${escapeHtml(closedDateStr)}</span>
    </div>
    <div class="grid">
      <div class="card"><div class="card-label">الراتب الأساسي</div><div class="card-val num">${escapeHtml(fmt(record.baseSalary))} ج.م</div></div>
      <div class="card"><div class="card-label">إجمالي الإضافي</div><div class="card-val num" style="color:#15803d;">+${escapeHtml(fmt(record.totalAdditions))} ج.م</div></div>
      <div class="card"><div class="card-label">إجمالي السحب والخصم</div><div class="card-val num" style="color:#be123c;">-${escapeHtml(fmt(record.totalDeductions))} ج.م</div></div>
      <div class="card"><div class="card-label">صافي المقبوض</div><div class="card-val num" style="color:#b45309;">${escapeHtml(fmt(record.netSalary))} ج.م</div></div>
    </div>
  `;

  return {
    title: reportTitle,
    html: wrapPayrollDocumentHtml(
      appName,
      reportTitle,
      blackLogo,
      bodyHtml,
      numStyle
    ),
  };
}
