import React, { useState, useMemo, useRef, useEffect } from "react";
import { Expense, ExpenseCategory, formatDigits } from "../types";
import {
  X,
  Plus,
  Wallet,
  Trash2,
  TrendingDown,
  DollarSign,
  Camera,
  FileText,
  Image as ImageIcon,
  Tag,
  Search,
  Edit3,
  Printer,
  Download,
  BarChart3,
  Eye,
  EyeOff,
  Banknote,
  Landmark,
  ArrowRightLeft,
  Calendar,
  Check,
  RotateCcw,
} from "lucide-react";
import ConfirmModal from "./ConfirmModal";
import PrintPreviewModal from "./PrintPreviewModal";
import ImageViewerModal from "./ImageViewerModal";
import { saveImage } from "../services/imageService";
import { useBackButton } from "../hooks/useBackButton";
import { useAppStore } from "../store/useAppStore";
import { Capacitor } from "@capacitor/core";
import { Camera as CapCamera, CameraResultType, CameraSource } from "@capacitor/camera";
import { Filesystem, Directory, Encoding } from "@capacitor/filesystem";
import { Share } from "@capacitor/share";
import { formatLocalYMD } from "../services/notificationSchedulerService";
import { isElectron, getIpcRenderer } from "../services/platformService";
import { convertLogoToBlackDataUrl } from "../services/printService";
import { escapeHtml } from "../services/inventoryPosService";
import { playClick, playSuccess } from "../services/audioService";

interface ExpensesModalProps {
  isOpen: boolean;
  onClose: () => void;
  expenses: Expense[];
  onSaveExpenses: (expenses: Expense[]) => void;
  onOpenStats?: () => void;
}

const SwipeableExpStrip: React.FC<{
  children: React.ReactNode;
  className?: string;
}> = ({ children, className = "" }) => {
  return (
    <div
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

const CATEGORY_OPTIONS: { id: ExpenseCategory; label: string; isTreasury?: boolean }[] = [
  { id: "materials", label: "خامات/أدوات" },
  { id: "rent", label: "إيجار" },
  { id: "electricity", label: "كهرباء/مياه" },
  { id: "maintenance", label: "صيانة" },
  { id: "hospitality", label: "ضيافة" },
  { id: "other", label: "نثريات أخرى" },
  { id: "deposit", label: "إيداع عهدة (+)", isTreasury: true },
  { id: "withdrawal", label: "مسحوبات شركاء (-)", isTreasury: true },
];

const PAYMENT_OPTIONS: {
  id: "cash" | "visa" | "transfer";
  label: string;
  short: string;
}[] = [
  { id: "cash", label: "خزينة كاش", short: "كاش" },
  { id: "visa", label: "بطاقة / فيزا", short: "فيزا" },
  { id: "transfer", label: "تحويل بنكي", short: "تحويل" },
];

const QUICK_PRESETS: { title: string; category: ExpenseCategory }[] = [
  { title: "فاتورة كهرباء / مياه", category: "electricity" },
  { title: "خيط ولوازم تفصيل", category: "materials" },
  { title: "إيجار المشغل", category: "rent" },
  { title: "صيانة ماكينات ومكواة", category: "maintenance" },
  { title: "ضيافة وقهوة", category: "hospitality" },
];

const getCategoryLabel = (c: ExpenseCategory | string): string => {
  if (c === "transfer") return "تحويل أرصدة";
  const found = CATEGORY_OPTIONS.find((cat) => cat.id === c);
  return found ? found.label : String(c || "أخرى");
};

const getPaymentLabel = (pm?: "cash" | "visa" | "transfer"): string => {
  if (pm === "visa") return "بنك / فيزا";
  if (pm === "transfer") return "تحويل بنكي";
  return "خزينة كاش";
};

const getCategoryBarColor = (c: ExpenseCategory): string => {
  const colors: Record<string, string> = {
    rent: "bg-purple-500",
    electricity: "bg-amber-500",
    maintenance: "bg-blue-500",
    materials: "bg-emerald-500",
    hospitality: "bg-orange-500",
    deposit: "bg-teal-500",
    withdrawal: "bg-rose-500",
    other: "bg-slate-500",
  };
  return colors[c] || "bg-slate-500";
};

const ExpensesModal: React.FC<ExpensesModalProps> = ({
  isOpen,
  onClose,
  expenses,
  onSaveExpenses,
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

  const todayYmd = formatLocalYMD(new Date());

  // Form State
  const [editingId, setEditingId] = useState<string | null>(null);
  const [amount, setAmount] = useState("");
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState<ExpenseCategory>("materials");
  const [paymentMethod, setPaymentMethod] = useState<
    "cash" | "visa" | "transfer"
  >("cash");
  const [expenseDate, setExpenseDate] = useState<string>(todayYmd);

  // Filters State
  const [searchQuery, setSearchQuery] = useState("");
  const [periodFilter, setPeriodFilter] = useState<"MONTH" | "TODAY" | "ALL">(
    "MONTH"
  );
  const [accountFilter, setAccountFilter] = useState<
    "all" | "cash" | "visa" | "transfer"
  >("all");
  const [categoryFilter, setCategoryFilter] = useState<
    "all" | "operational" | ExpenseCategory
  >("all");

  // Receipt & Print & Delete State
  const [receiptImage, setReceiptImage] = useState<string | null>(null);
  const [isProcessingImage, setIsProcessingImage] = useState(false);
  const [previewImage, setPreviewImage] = useState<string | null>(null);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [printPreview, setPrintPreview] = useState<{
    isOpen: boolean;
    title: string;
    html: string;
  }>({ isOpen: false, title: "", html: "" });
  const [isExporting, setIsExporting] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  // Back Button Logic (ImageViewerModal, ConfirmModal, PrintPreviewModal manage themselves)
  useBackButton(
    onClose,
    isOpen && !previewImage && !deleteId && !printPreview.isOpen
  );

  const fmtNum = (val: number | string) =>
    formatDigits(
      typeof val === "number" ? val.toLocaleString("en-US") : val,
      numStyle
    );

  const maskMoney = (amt: number, showUnit = true) => {
    if (privacyHidden) return "••••";
    const s = fmtNum(Math.round(amt * 100) / 100);
    return showUnit ? `${s} ج.م` : s;
  };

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
        if (previewImage) {
          setPreviewImage(null);
        } else if (deleteId) {
          setDeleteId(null);
        } else if (editingId) {
          resetForm();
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
  }, [isOpen, previewImage, deleteId, editingId, printPreview.isOpen, onClose]);

  const visibleExpenses = useMemo(
    () =>
      expenses
        .filter((e) => !e.isDeleted)
        .sort(
          (a, b) =>
            (new Date(b.date).getTime() || 0) -
            (new Date(a.date).getTime() || 0)
        ),
    [expenses]
  );

  const filteredExpenses = useMemo(() => {
    const now = new Date();
    const curM = now.getMonth();
    const curY = now.getFullYear();
    const q = searchQuery.trim().toLowerCase();

    return visibleExpenses.filter((e) => {
      const d = new Date(e.date);
      const localDay = !Number.isNaN(d.getTime())
        ? formatLocalYMD(d)
        : String(e.date || "").slice(0, 10);

      if (periodFilter === "TODAY" && localDay !== todayYmd) return false;
      if (
        periodFilter === "MONTH" &&
        (d.getMonth() !== curM || d.getFullYear() !== curY)
      ) {
        return false;
      }

      const method = e.paymentMethod || "cash";
      if (accountFilter !== "all" && method !== accountFilter) return false;

      if (categoryFilter === "operational") {
        if (
          e.category === "deposit" ||
          e.category === "withdrawal" ||
          e.category === "transfer"
        ) {
          return false;
        }
      } else if (categoryFilter !== "all" && e.category !== categoryFilter) {
        return false;
      }

      if (q) {
        const catLabel = getCategoryLabel(e.category).toLowerCase();
        const payLabel = getPaymentLabel(method).toLowerCase();
        return (
          e.title.toLowerCase().includes(q) ||
          catLabel.includes(q) ||
          payLabel.includes(q)
        );
      }
      return true;
    });
  }, [
    visibleExpenses,
    periodFilter,
    accountFilter,
    categoryFilter,
    searchQuery,
    todayYmd,
  ]);

  const stats = useMemo(() => {
    let operationalTotal = 0;
    let depositsTotal = 0;
    let partnerWithdrawalsTotal = 0;
    let cashTotal = 0;
    let bankTotal = 0;
    const breakdown: Record<string, number> = {};

    filteredExpenses.forEach((e) => {
      const method = e.paymentMethod || "cash";
      if (e.category === "deposit") {
        depositsTotal += e.amount;
        return;
      }
      if (e.category === "withdrawal" || e.category === "transfer") {
        partnerWithdrawalsTotal += e.amount;
        return;
      }

      operationalTotal += e.amount;
      if (method === "cash") cashTotal += e.amount;
      else bankTotal += e.amount;

      breakdown[e.category] = (breakdown[e.category] || 0) + e.amount;
    });

    const sortedCategories = Object.entries(breakdown)
      .sort(([, a], [, b]) => b - a)
      .map(([cat, amt]) => ({
        category: cat as ExpenseCategory,
        amount: amt,
        percent: operationalTotal > 0 ? (amt / operationalTotal) * 100 : 0,
      }));

    return {
      operationalTotal,
      depositsTotal,
      partnerWithdrawalsTotal,
      cashTotal,
      bankTotal,
      count: filteredExpenses.length,
      topCategories: sortedCategories.slice(0, 4),
    };
  }, [filteredExpenses]);

  const handleDownloadImage = async (src: string) => {
    const fileName = `expense_img_${Date.now()}.jpg`;
    if (Capacitor.isNativePlatform()) {
      try {
        await Filesystem.requestPermissions();
        let base64Data = src;
        if (src.includes(",")) base64Data = src.split(",")[1];
        await Filesystem.writeFile({
          path: `Andrew_Media/${fileName}`,
          data: base64Data,
          directory: Directory.Documents,
          recursive: true,
        });
        showDialog({
          title: "تم الحفظ",
          message: "تم حفظ صورة الفاتورة في المستندات.",
          variant: "success",
        });
      } catch {
        showDialog({
          title: "خطأ",
          message: "فشل حفظ الصورة",
          variant: "danger",
        });
      }
    } else {
      const link = document.createElement("a");
      link.href = src;
      link.download = fileName;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    }
  };

  const handleShareImage = async (src: string) => {
    if (Capacitor.isNativePlatform()) {
      try {
        let base64Data = src;
        if (src.includes(",")) base64Data = src.split(",")[1];
        const result = await Filesystem.writeFile({
          path: `share_${Date.now()}.jpg`,
          data: base64Data,
          directory: Directory.Cache,
        });
        await Share.share({ title: "مشاركة فاتورة", url: result.uri });
      } catch (e: any) {
        if (
          e.name !== "AbortError" &&
          e.message !== "Share canceled" &&
          !e.message?.includes("canceled")
        ) {
          showDialog({
            title: "خطأ",
            message: "فشل مشاركة الصورة",
            variant: "danger",
          });
        }
      }
    } else {
      try {
        if (navigator.share) {
          const res = await fetch(src);
          const blob = await res.blob();
          const file = new File([blob], "receipt.jpg", { type: "image/jpeg" });
          if (navigator.canShare ? navigator.canShare({ files: [file] }) : true) {
            await navigator.share({ files: [file] });
            return;
          }
        }
        const a = document.createElement("a");
        a.href = src;
        a.download = "receipt.jpg";
        a.target = "_blank";
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
      } catch {}
    }
  };

  if (!isOpen) return null;

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      setIsProcessingImage(true);
      try {
        const path = await saveImage(e.target.files[0]);
        setReceiptImage(path);
      } catch {
        showDialog({
          title: "خطأ",
          message: "فشل رفع الصورة",
          variant: "danger",
        });
      } finally {
        setIsProcessingImage(false);
        e.target.value = "";
      }
    }
  };

  const handleNativeCameraCapture = async () => {
    if (!Capacitor.isNativePlatform()) {
      fileInputRef.current?.click();
      return;
    }
    setIsProcessingImage(true);
    try {
      const photo = await CapCamera.getPhoto({
        source: CameraSource.Camera,
        resultType: CameraResultType.DataUrl,
        quality: 75,
        width: 1200,
      });
      if (photo.dataUrl) {
        const res = await fetch(photo.dataUrl);
        const blob = await res.blob();
        const file = new File([blob], `receipt_${Date.now()}.jpg`, {
          type: blob.type || "image/jpeg",
        });
        const saved = await saveImage(file);
        setReceiptImage(saved);
      }
    } catch (err: any) {
      if (!String(err?.message || "").toLowerCase().includes("cancel")) {
        fileInputRef.current?.click();
      }
    } finally {
      setIsProcessingImage(false);
    }
  };

  const resetForm = () => {
    setEditingId(null);
    setAmount("");
    setTitle("");
    setCategory("materials");
    setPaymentMethod("cash");
    setExpenseDate(todayYmd);
    setReceiptImage(null);
  };

  const handleStartEdit = (exp: Expense) => {
    playClick();
    setEditingId(exp.id);
    setTitle(exp.title);
    setAmount(String(exp.amount));
    setCategory(exp.category);
    setPaymentMethod(exp.paymentMethod || "cash");
    const parsed = new Date(exp.date);
    setExpenseDate(
      !Number.isNaN(parsed.getTime()) ? formatLocalYMD(parsed) : todayYmd
    );
    setReceiptImage(exp.receiptImage || null);
  };

  const buildIsoFromYmd = (ymd: string): string => {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd);
    if (!m) return new Date().toISOString();
    const now = new Date();
    const localDt = new Date(
      Number(m[1]),
      Number(m[2]) - 1,
      Number(m[3]),
      now.getHours(),
      now.getMinutes(),
      now.getSeconds()
    );
    return localDt.toISOString();
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const parsedAmt = parseFloat(amount);
    if (!title.trim() || Number.isNaN(parsedAmt) || parsedAmt <= 0) return;

    const nowIso = new Date().toISOString();
    if (editingId) {
      const updated = expenses.map((ex) =>
        ex.id === editingId
          ? {
              ...ex,
              title: title.trim(),
              amount: parsedAmt,
              category,
              paymentMethod,
              date: buildIsoFromYmd(expenseDate),
              receiptImage: receiptImage || undefined,
              lastModified: nowIso,
            }
          : ex
      );
      onSaveExpenses(updated);
      playSuccess();
      resetForm();
      return;
    }

    const newExpense: Expense = {
      id: Date.now().toString(),
      title: title.trim(),
      amount: parsedAmt,
      category,
      paymentMethod,
      date: buildIsoFromYmd(expenseDate),
      receiptImage: receiptImage || undefined,
      lastModified: nowIso,
    };

    onSaveExpenses([newExpense, ...expenses]);
    playSuccess();
    resetForm();
  };

  const handleDelete = () => {
    if (deleteId) {
      const newExpenses = expenses.map((e) =>
        e.id === deleteId
          ? { ...e, isDeleted: true, lastModified: new Date().toISOString() }
          : e
      );
      onSaveExpenses(newExpenses);
      if (editingId === deleteId) resetForm();
      setDeleteId(null);
    }
  };

  // --- Print A4 Statement ---
  const handlePrintExpensesReport = async () => {
    playClick();
    const appName = settings.appName || "أندرو";
    const blackLogo = await convertLogoToBlackDataUrl(
      settings.logo || "./logo.png"
    );
    const periodLabel =
      periodFilter === "TODAY"
        ? "اليوم"
        : periodFilter === "MONTH"
          ? "الشهر الحالي"
          : "كل الفترات";

    const rowsHtml = filteredExpenses
      .slice(0, 200)
      .map(
        (exp, idx) => `
          <tr>
            <td class="num">${idx + 1}</td>
            <td class="num">${new Date(exp.date).toLocaleDateString("ar-EG")}</td>
            <td style="font-weight:700;">${escapeHtml(exp.title)}</td>
            <td>${escapeHtml(getCategoryLabel(exp.category))}</td>
            <td>${escapeHtml(getPaymentLabel(exp.paymentMethod || "cash"))}</td>
            <td class="num" style="font-weight:800; color:${exp.category === "deposit" ? "#15803d" : "#be123c"};">${exp.category === "deposit" ? "+" : "-"}${exp.amount.toLocaleString()} ج.م</td>
          </tr>
        `
      )
      .join("");

    const html = `
      <!DOCTYPE html>
      <html lang="ar" dir="rtl">
      <head>
        <meta charset="UTF-8">
        <title>كشف المصروفات وحركات الخزينة</title>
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
            <div style="font-size:13px; font-weight:700; color:#334155; margin-top:3px;">كشف المصروفات وحركة الخزينة (${periodLabel})</div>
            <div class="num" style="font-size:10px; color:#64748b; margin-top:2px;">تاريخ الاستخراج: ${new Date().toLocaleString("ar-EG")}</div>
          </div>
          ${blackLogo ? `<img src="${blackLogo}" style="width:62px; height:62px; object-fit:contain;" alt="Logo" />` : ""}
        </div>

        <div class="grid">
          <div class="card"><div class="card-label">مصاريف التشغيل</div><div class="card-val num" style="color:#be123c;">${stats.operationalTotal.toLocaleString()} ج.م</div></div>
          <div class="card"><div class="card-label">منصرف كاش</div><div class="card-val num">${stats.cashTotal.toLocaleString()} ج.م</div></div>
          <div class="card"><div class="card-label">منصرف بنك/فيزا</div><div class="card-val num">${stats.bankTotal.toLocaleString()} ج.م</div></div>
          <div class="card"><div class="card-label">عدد البنود</div><div class="card-val num">${filteredExpenses.length}</div></div>
        </div>

        <table>
          <thead><tr><th>#</th><th>التاريخ</th><th>البيان</th><th>التصنيف</th><th>الحساب</th><th>المبلغ</th></tr></thead>
          <tbody>${rowsHtml || '<tr><td colspan="6" style="text-align:center;">لا توجد مصروفات مطابقة</td></tr>'}</tbody>
        </table>

        <div class="ftr">تم إصدار التقرير من نظام ${escapeHtml(appName)} الموحد © ${new Date().getFullYear()}</div>
      </body>
      </html>
    `;

    setPrintPreview({
      isOpen: true,
      title: `كشف المصروفات (${periodLabel})`,
      html,
    });
  };

  // --- Cross-Platform CSV Export ---
  const handleExportCsv = async () => {
    if (isExporting) return;
    setIsExporting(true);
    playClick();
    try {
      const csvEscape = (v: unknown) =>
        `"${String(v ?? "").replace(/"/g, '""')}"`;
      const headers = ["التاريخ", "البيان", "التصنيف", "وسيلة الدفع", "المبلغ"];
      const lines = [
        headers.map(csvEscape).join(","),
        ...filteredExpenses.map((e) =>
          [
            formatLocalYMD(new Date(e.date)),
            e.title,
            getCategoryLabel(e.category),
            getPaymentLabel(e.paymentMethod || "cash"),
            e.category === "deposit" ? e.amount : -e.amount,
          ]
            .map(csvEscape)
            .join(",")
        ),
      ];
      const csvContent = "\uFEFF" + lines.join("\r\n");
      const fileName = `expenses-${todayYmd}.csv`;

      if (isElectron()) {
        const ipc = getIpcRenderer();
        if (ipc) {
          const savedPath = await ipc.invoke("save-file-disk", {
            data: csvContent,
            name: fileName,
            extensions: ["csv"],
            description: "ملف جدول مصروفات CSV",
          });
          if (savedPath) {
            playSuccess();
            showDialog({
              title: "تم التصدير بنجاح",
              message: `تم حفظ سجل المصروفات في:\n${savedPath}`,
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
          title: "سجل المصروفات والخزينة",
          url: uri,
          dialogTitle: "مشاركة أو حفظ ملف المصروفات",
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
        message: "تم تحميل ملف المصروفات (CSV).",
        variant: "success",
      });
    } catch (e: any) {
      if (e?.name === "AbortError" || e?.message?.includes("cancel")) return;
      showDialog({
        title: "تعذر التصدير",
        message: "حدث خطأ أثناء تصدير المصروفات.",
        variant: "danger",
      });
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/70 backdrop-blur-sm flex items-center justify-center z-[80] md:p-6 animate-fade-in">
      <div className="bg-white dark:bg-slate-900 w-full h-full md:h-[88vh] md:max-w-5xl md:rounded-3xl shadow-2xl overflow-hidden flex flex-col relative border border-slate-200/80 dark:border-slate-800">
        {/* Header */}
        <div className="bg-slate-900 p-4 pt-[calc(1rem+env(safe-area-inset-top))] md:pt-4 flex justify-between items-center text-white shrink-0 border-b border-slate-800 z-20 gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="p-2.5 bg-slate-800 rounded-xl text-amber-400 border border-slate-700 shrink-0">
              <Wallet size={22} />
            </div>
            <div className="min-w-0">
              <h2 className="font-bold text-base md:text-lg truncate">
                المصروفات وحركة الخزينة
              </h2>
              <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-400 tabular-nums">
                <span>مصاريف التشغيل: {maskMoney(stats.operationalTotal)}</span>
                <span aria-hidden="true">·</span>
                <span>{fmtNum(stats.count)} حركة</span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setPrivacyHidden((p) => !p)}
              title={privacyHidden ? "إظهار الأرقام" : "إخفاء الأرقام"}
              className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 transition"
            >
              {privacyHidden ? <EyeOff size={18} /> : <Eye size={18} />}
            </button>
            <button
              type="button"
              onClick={() => void handlePrintExpensesReport()}
              title="طباعة كشف المصروفات A4"
              className="min-h-[40px] px-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-bold flex items-center gap-1.5 transition"
            >
              <Printer size={16} />
              <span className="hidden sm:inline">طباعة</span>
            </button>
            <button
              type="button"
              onClick={() => void handleExportCsv()}
              disabled={isExporting || filteredExpenses.length === 0}
              title="تصدير CSV"
              className="min-h-[40px] px-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-bold flex items-center gap-1.5 transition disabled:opacity-50"
            >
              <Download size={16} />
              <span className="hidden lg:inline">CSV</span>
            </button>
            {onOpenStats && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenStats();
                }}
                className="min-h-[40px] px-3 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/30 text-xs font-bold flex items-center gap-1.5 transition"
              >
                <BarChart3 size={15} />
                <span className="hidden sm:inline">كشف الخزينة والتقارير</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="إغلاق"
              className="hover:bg-white/10 p-2 rounded-full transition text-slate-300 hover:text-white"
            >
              <X size={22} />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-4 md:p-6 bg-slate-50 dark:bg-slate-950 custom-scrollbar">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 max-w-6xl mx-auto">
            {/* LEFT / TOP COLUMN: ADD OR EDIT FORM */}
            <div className="lg:col-span-5 space-y-4">
              <form
                onSubmit={handleSubmit}
                className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-4 shadow-sm"
              >
                <div className="flex items-center justify-between pb-2 border-b border-slate-100 dark:border-slate-800">
                  <h3 className="font-bold text-sm text-slate-800 dark:text-white flex items-center gap-2">
                    {editingId ? (
                      <>
                        <Edit3 size={16} className="text-amber-500" /> تعديل حركة مصروف
                      </>
                    ) : (
                      <>
                        <Plus size={16} className="text-amber-500" /> تسجيل مصروف / حركة خزينة
                      </>
                    )}
                  </h3>
                  {editingId && (
                    <button
                      type="button"
                      onClick={resetForm}
                      className="text-xs font-bold text-slate-500 hover:text-slate-700 dark:text-slate-400 flex items-center gap-1"
                    >
                      <RotateCcw size={13} /> إلغاء التعديل
                    </button>
                  )}
                </div>

                {/* Quick Presets */}
                {!editingId && (
                  <SwipeableExpStrip className="flex items-center gap-1.5">
                    {QUICK_PRESETS.map((p) => (
                      <button
                        key={p.title}
                        type="button"
                        onClick={() => {
                          playClick();
                          setTitle(p.title);
                          setCategory(p.category);
                        }}
                        className="min-h-[36px] shrink-0 px-2.5 py-1 rounded-lg bg-slate-50 dark:bg-slate-800 hover:bg-amber-50 dark:hover:bg-amber-900/20 border border-slate-200 dark:border-slate-700 text-[11px] font-bold text-slate-600 dark:text-slate-300 whitespace-nowrap transition"
                      >
                        {p.title}
                      </button>
                    ))}
                  </SwipeableExpStrip>
                )}

                <div className="flex gap-3">
                  <div className="flex-1">
                    <label className="text-[11px] font-bold text-slate-500 dark:text-slate-400 mb-1.5 block">
                      البند / البيان
                    </label>
                    <input
                      type="text"
                      required
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      placeholder="مثال: فاتورة كهرباء أو شراء خيوط"
                      className="w-full min-h-[46px] p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 outline-none focus:ring-2 focus:ring-amber-500 text-sm text-slate-900 dark:text-white font-bold"
                    />
                  </div>
                  <div className="w-1/3">
                    <label className="text-[11px] font-bold text-slate-500 dark:text-slate-400 mb-1.5 block">
                      المبلغ
                    </label>
                    <div className="relative">
                      <input
                        type="number"
                        min="0.5"
                        step="any"
                        required
                        value={amount}
                        onChange={(e) => setAmount(e.target.value)}
                        placeholder="0"
                        className="w-full min-h-[46px] p-3 pl-9 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 outline-none focus:ring-2 focus:ring-amber-500 text-sm font-black text-slate-900 dark:text-white text-center tabular-nums"
                      />
                      <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[10px] font-bold text-slate-400 pointer-events-none">
                        ج.م
                      </span>
                    </div>
                  </div>
                </div>

                {/* Payment Method & Date */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="text-[11px] font-bold text-slate-500 dark:text-slate-400 mb-1.5 block">
                      حساب الدفع / الخزينة
                    </label>
                    <div className="grid grid-cols-3 gap-1.5">
                      {PAYMENT_OPTIONS.map((pm) => (
                        <button
                          key={pm.id}
                          type="button"
                          onClick={() => setPaymentMethod(pm.id)}
                          className={`min-h-[42px] px-2 py-1.5 rounded-xl text-xs font-bold border transition flex items-center justify-center gap-1 ${
                            paymentMethod === pm.id
                              ? "bg-amber-600 text-white border-amber-700"
                              : "bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700"
                          }`}
                        >
                          {pm.id === "cash" ? (
                            <Banknote size={13} />
                          ) : pm.id === "visa" ? (
                            <Landmark size={13} />
                          ) : (
                            <ArrowRightLeft size={13} />
                          )}
                          <span>{pm.short}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                  <div>
                    <label className="text-[11px] font-bold text-slate-500 dark:text-slate-400 mb-1.5 block">
                      تاريخ المصروف
                    </label>
                    <div className="relative">
                      <input
                        type="date"
                        value={expenseDate}
                        onChange={(e) => setExpenseDate(e.target.value)}
                        className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-bold text-slate-800 dark:text-white outline-none focus:ring-2 focus:ring-amber-500 tabular-nums"
                      />
                    </div>
                  </div>
                </div>

                {/* Categories */}
                <div>
                  <label className="text-[11px] font-bold text-slate-500 dark:text-slate-400 mb-2 flex items-center gap-1">
                    <Tag size={12} /> التصنيف والتوجيه المحاسبي
                  </label>
                  <div className="grid grid-cols-2 sm:grid-cols-2 gap-1.5">
                    {CATEGORY_OPTIONS.map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setCategory(opt.id)}
                        className={`min-h-[42px] py-2 px-2.5 rounded-xl text-xs font-bold transition border ${
                          category === opt.id
                            ? opt.id === "deposit"
                              ? "bg-emerald-600 text-white border-emerald-700"
                              : opt.id === "withdrawal"
                                ? "bg-rose-600 text-white border-rose-700"
                                : "bg-amber-600 text-white border-amber-700"
                            : "bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-amber-300"
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Receipt Upload / Native Camera */}
                <div>
                  <label className="text-[11px] font-bold text-slate-500 dark:text-slate-400 mb-1.5 block">
                    صورة الإيصال / الفاتورة (اختياري)
                  </label>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        Capacitor.isNativePlatform()
                          ? void handleNativeCameraCapture()
                          : fileInputRef.current?.click()
                      }
                      disabled={isProcessingImage}
                      className={`flex-1 min-h-[44px] p-2.5 rounded-xl border border-dashed flex items-center justify-center gap-2 text-xs font-bold transition ${
                        receiptImage
                          ? "bg-emerald-50 border-emerald-300 text-emerald-700 dark:bg-emerald-900/20 dark:text-emerald-300 dark:border-emerald-800"
                          : "bg-slate-50 dark:bg-slate-800 border-slate-300 dark:border-slate-600 text-slate-600 dark:text-slate-300 hover:bg-slate-100"
                      }`}
                    >
                      {isProcessingImage ? (
                        <span>جاري معالجة الصورة...</span>
                      ) : receiptImage ? (
                        <>
                          <FileText size={16} /> تم إرفاق الإيصال
                        </>
                      ) : (
                        <>
                          <Camera size={16} /> التقاط / إرفاق صورة
                        </>
                      )}
                    </button>
                    {Capacitor.isNativePlatform() && (
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        disabled={isProcessingImage}
                        title="اختيار من المعرض"
                        className="min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-xs font-bold flex items-center gap-1"
                      >
                        <ImageIcon size={16} /> المعرض
                      </button>
                    )}
                    {receiptImage && (
                      <button
                        type="button"
                        onClick={() => setReceiptImage(null)}
                        title="إزالة الصورة"
                        className="min-h-[44px] px-3 rounded-xl border border-rose-200 dark:border-rose-900/40 text-rose-600 dark:text-rose-400 text-xs font-bold"
                      >
                        <Trash2 size={15} />
                      </button>
                    )}
                  </div>
                  <input
                    type="file"
                    ref={fileInputRef}
                    accept="image/*"
                    className="hidden"
                    onChange={handleImageUpload}
                  />
                </div>

                <button
                  type="submit"
                  disabled={isProcessingImage}
                  className="w-full min-h-[48px] bg-amber-600 hover:bg-amber-700 disabled:opacity-60 text-white py-3 rounded-xl font-bold text-sm flex items-center justify-center gap-2 transition"
                >
                  {editingId ? <Check size={18} /> : <Plus size={18} />}
                  <span>
                    {editingId ? "حفظ تعديل المصروف" : "تسجيل في الخزينة"}
                  </span>
                </button>
              </form>
            </div>

            {/* RIGHT COLUMN: STATS + FILTERS + LIST */}
            <div className="lg:col-span-7 space-y-4">
              {/* Summary & Category Breakdown Card */}
              <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <span className="text-xs font-bold text-slate-500 dark:text-slate-400 block mb-1">
                      إجمالي مصروفات التشغيل (
                      {periodFilter === "TODAY"
                        ? "اليوم"
                        : periodFilter === "MONTH"
                          ? "الشهر الحالي"
                          : "كل الفترات"}
                      )
                    </span>
                    <div className="text-3xl font-black text-rose-600 dark:text-rose-400 tabular-nums">
                      {maskMoney(stats.operationalTotal)}
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2 text-xs font-bold tabular-nums">
                    <div className="px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                      <span className="text-slate-400 block text-[10px]">
                        منصرف كاش
                      </span>
                      <span className="text-slate-800 dark:text-white">
                        {maskMoney(stats.cashTotal)}
                      </span>
                    </div>
                    <div className="px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                      <span className="text-slate-400 block text-[10px]">
                        بنك / فيزا / تحويل
                      </span>
                      <span className="text-blue-600 dark:text-blue-400">
                        {maskMoney(stats.bankTotal)}
                      </span>
                    </div>
                  </div>
                </div>

                {(stats.depositsTotal > 0 || stats.partnerWithdrawalsTotal > 0) && (
                  <div className="flex flex-wrap items-center gap-3 text-xs font-bold pt-2 border-t border-slate-100 dark:border-slate-800 tabular-nums">
                    {stats.depositsTotal > 0 && (
                      <span className="text-emerald-600 dark:text-emerald-400">
                        إيداعات رأس مال: +{maskMoney(stats.depositsTotal)}
                      </span>
                    )}
                    {stats.partnerWithdrawalsTotal > 0 && (
                      <span className="text-amber-600 dark:text-amber-400">
                        مسحوبات شركاء: -{maskMoney(stats.partnerWithdrawalsTotal)}
                      </span>
                    )}
                  </div>
                )}

                {stats.topCategories.length > 0 && (
                  <div className="space-y-2.5 pt-2 border-t border-slate-100 dark:border-slate-800">
                    {stats.topCategories.map((cat) => (
                      <div key={cat.category}>
                        <div className="flex justify-between text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1 tabular-nums">
                          <span>{getCategoryLabel(cat.category)}</span>
                          <span>
                            {maskMoney(cat.amount)} ({fmtNum(cat.percent.toFixed(0))}%)
                          </span>
                        </div>
                        <div className="h-2 w-full bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                          <div
                            className={`h-full rounded-full ${getCategoryBarColor(cat.category)}`}
                            style={{ width: `${cat.percent}%` }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Search & Tablet Touch-Scroll Filters */}
              <div className="bg-white dark:bg-slate-900 p-3.5 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-2.5">
                <div className="relative">
                  <Search
                    size={16}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400"
                  />
                  <input
                    ref={searchInputRef}
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="بحث في المصروفات أو التصنيف أو الحساب..."
                    className="w-full min-h-[44px] pr-9 pl-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-bold text-slate-800 dark:text-white outline-none focus:ring-2 focus:ring-amber-500"
                  />
                </div>

                {/* Period & Account Filters (Horizontal Tablet Touch Scroll) */}
                <SwipeableExpStrip className="flex items-center gap-2">
                  <div className="flex bg-slate-100 dark:bg-slate-800 p-1 rounded-xl gap-1 shrink-0">
                    {[
                      { id: "TODAY", l: "اليوم" },
                      { id: "MONTH", l: "الشهر الحالي" },
                      { id: "ALL", l: "الكل" },
                    ].map((pf) => (
                      <button
                        key={pf.id}
                        type="button"
                        onClick={() => setPeriodFilter(pf.id as any)}
                        className={`min-h-[38px] px-3 py-1 rounded-lg text-xs font-bold whitespace-nowrap transition ${
                          periodFilter === pf.id
                            ? "bg-white dark:bg-slate-700 text-slate-800 dark:text-white shadow-sm"
                            : "text-slate-500 dark:text-slate-400"
                        }`}
                      >
                        {pf.l}
                      </button>
                    ))}
                  </div>

                  <div className="flex bg-slate-100 dark:bg-slate-800 p-1 rounded-xl gap-1 shrink-0">
                    {[
                      { id: "all", l: "كل الحسابات" },
                      { id: "cash", l: "كاش" },
                      { id: "visa", l: "فيزا" },
                      { id: "transfer", l: "تحويل" },
                    ].map((af) => (
                      <button
                        key={af.id}
                        type="button"
                        onClick={() => setAccountFilter(af.id as any)}
                        className={`min-h-[38px] px-3 py-1 rounded-lg text-xs font-bold whitespace-nowrap transition ${
                          accountFilter === af.id
                            ? "bg-white dark:bg-slate-700 text-slate-800 dark:text-white shadow-sm"
                            : "text-slate-500 dark:text-slate-400"
                        }`}
                      >
                        {af.l}
                      </button>
                    ))}
                  </div>
                </SwipeableExpStrip>

                {/* Category Filter Strip */}
                <SwipeableExpStrip className="flex items-center gap-1.5">
                  {[
                    { id: "all", label: "كل البنود" },
                    { id: "operational", label: "مصروفات تشغيل فقط" },
                    ...CATEGORY_OPTIONS,
                  ].map((cf) => (
                    <button
                      key={cf.id}
                      type="button"
                      onClick={() => setCategoryFilter(cf.id as any)}
                      className={`min-h-[38px] shrink-0 px-3 py-1 rounded-xl text-xs font-bold border transition whitespace-nowrap ${
                        categoryFilter === cf.id
                          ? "bg-amber-50 dark:bg-amber-900/20 text-amber-700 dark:text-amber-300 border-amber-300 dark:border-amber-700"
                          : "bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700"
                      }`}
                    >
                      {cf.label}
                    </button>
                  ))}
                </SwipeableExpStrip>
              </div>

              {/* Expenses List */}
              <div className="space-y-2">
                {filteredExpenses.length > 0 ? (
                  filteredExpenses.map((expense) => {
                    const isDeposit = expense.category === "deposit";
                    return (
                      <div
                        key={expense.id}
                        className={`bg-white dark:bg-slate-900 p-4 rounded-xl border transition flex justify-between items-center gap-3 ${
                          editingId === expense.id
                            ? "border-amber-500 ring-1 ring-amber-500/25"
                            : "border-slate-200 dark:border-slate-800 hover:border-amber-400"
                        }`}
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <div
                            className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                              isDeposit
                                ? "bg-emerald-50 text-emerald-600 dark:bg-emerald-900/30 dark:text-emerald-400"
                                : "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300"
                            }`}
                          >
                            <DollarSign size={18} />
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="font-bold text-slate-800 dark:text-white text-sm truncate">
                                {expense.title}
                              </span>
                              {expense.receiptImage && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setPreviewImage(expense.receiptImage!)
                                  }
                                  className="text-[11px] bg-slate-100 dark:bg-slate-800 px-2 py-0.5 rounded-lg text-slate-600 dark:text-slate-300 hover:text-amber-600 flex items-center gap-1 transition"
                                >
                                  <ImageIcon size={11} /> إيصال
                                </button>
                              )}
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 font-medium mt-0.5 flex flex-wrap items-center gap-1.5 tabular-nums">
                              <span>{getCategoryLabel(expense.category)}</span>
                              <span aria-hidden="true">·</span>
                              <span>
                                {getPaymentLabel(
                                  expense.paymentMethod || "cash"
                                )}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span>
                                {new Date(expense.date).toLocaleDateString(
                                  "ar-EG"
                                )}
                              </span>
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <span
                            className={`font-black text-base tabular-nums ml-1 ${
                              isDeposit
                                ? "text-emerald-600 dark:text-emerald-400"
                                : "text-slate-800 dark:text-white"
                            }`}
                          >
                            {isDeposit ? "+" : "-"}
                            {maskMoney(expense.amount, false)}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleStartEdit(expense)}
                            aria-label="تعديل المصروف"
                            className="min-h-[40px] min-w-[40px] flex items-center justify-center text-slate-400 hover:text-amber-600 hover:bg-amber-50 dark:hover:bg-amber-900/20 rounded-xl transition"
                          >
                            <Edit3 size={16} />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteId(expense.id)}
                            aria-label="حذف المصروف"
                            className="min-h-[40px] min-w-[40px] flex items-center justify-center text-slate-400 hover:text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-900/20 rounded-xl transition"
                          >
                            <Trash2 size={16} />
                          </button>
                        </div>
                      </div>
                    );
                  })
                ) : (
                  <div className="flex flex-col items-center justify-center py-12 text-slate-400 dark:text-slate-500 bg-white dark:bg-slate-900 rounded-2xl border border-dashed border-slate-200 dark:border-slate-800">
                    <Wallet
                      size={36}
                      className="opacity-40 mb-3"
                      strokeWidth={1.5}
                    />
                    <h3 className="font-bold text-sm mb-1 text-slate-600 dark:text-slate-300">
                      لا توجد مصروفات مطابقة
                    </h3>
                    <p className="text-xs opacity-75">
                      سجل مصروفاتك وحركات الخزينة هنا لتنعكس تلقائياً في التقارير الموحدة.
                    </p>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>

      {previewImage && (
        <ImageViewerModal
          images={[previewImage]}
          initialIndex={0}
          onClose={() => setPreviewImage(null)}
          onDownload={handleDownloadImage}
          onShare={handleShareImage}
        />
      )}

      <PrintPreviewModal
        isOpen={printPreview.isOpen}
        onClose={() => setPrintPreview({ isOpen: false, title: "", html: "" })}
        htmlContent={printPreview.html}
        title={printPreview.title || "طباعة كشف المصروفات"}
        category="document"
        windowContext="expenses_report"
        defaultFormat={
          (localStorage.getItem("andrew_default_paper_document") || "A4") as any
        }
        onConfirmPrint={() =>
          setPrintPreview({ isOpen: false, title: "", html: "" })
        }
      />

      <ConfirmModal
        isOpen={!!deleteId}
        title="حذف مصروف"
        message="هل أنت متأكد من حذف هذا البند؟ سيتم تحديث أرصدة الخزينة والتقارير الموحدة تلقائياً."
        onConfirm={handleDelete}
        onCancel={() => setDeleteId(null)}
        zIndex={90}
      />
    </div>
  );
};

export default ExpensesModal;
