import React, { useState, useEffect } from "react";
import {
  X,
  Wallet,
  NotebookPen,
  Check,
  Sparkles,
  Pin,
  Clock,
} from "lucide-react";
import { Expense, ExpenseCategory, Note } from "../types";
import { useBackButton } from "../hooks/useBackButton";

interface QuickMiniEntryModalProps {
  isOpen: boolean;
  initialMode: "expense" | "note";
  onClose: () => void;
  onSaveQuickExpense: (expense: Expense) => Promise<void> | void;
  onSaveQuickNote: (note: Note) => Promise<void> | void;
  onOpenFullSection: (mode: "expense" | "note") => void;
}

const EXPENSE_CATEGORIES: { id: ExpenseCategory; label: string }[] = [
  { id: "materials", label: "خامات / أدوات" },
  { id: "rent", label: "إيجار" },
  { id: "electricity", label: "كهرباء / مياه" },
  { id: "maintenance", label: "صيانة" },
  { id: "hospitality", label: "ضيافة" },
  { id: "other", label: "نثريات" },
];

const toLocalDatetimeInput = (isoOrDate: string | Date): string => {
  const date = isoOrDate instanceof Date ? isoOrDate : new Date(isoOrDate);
  if (isNaN(date.getTime())) return "";
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  const hours = String(date.getHours()).padStart(2, "0");
  const minutes = String(date.getMinutes()).padStart(2, "0");
  return `${year}-${month}-${day}T${hours}:${minutes}`;
};

const QuickMiniEntryModal: React.FC<QuickMiniEntryModalProps> = ({
  isOpen,
  initialMode,
  onClose,
  onSaveQuickExpense,
  onSaveQuickNote,
  onOpenFullSection,
}) => {
  const [mode, setMode] = useState<"expense" | "note">(initialMode);
  const [amount, setAmount] = useState("");
  const [noteTitle, setNoteTitle] = useState("");
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState<ExpenseCategory>("materials");
  const [isPinned, setIsPinned] = useState(false);
  const [reminderDate, setReminderDate] = useState("");
  const [saving, setSaving] = useState(false);

  useBackButton(onClose, isOpen);

  useEffect(() => {
    if (isOpen) {
      setMode(initialMode);
      setAmount("");
      setNoteTitle("");
      setTitle("");
      setCategory("materials");
      setIsPinned(false);
      setReminderDate("");
      setSaving(false);
    }
  }, [isOpen, initialMode]);

  if (!isOpen) return null;

  const applyReminderPreset = (preset: "1h" | "tomorrow_9" | "clear") => {
    if (preset === "clear") {
      setReminderDate("");
      return;
    }
    const d = new Date();
    if (preset === "1h") {
      d.setHours(d.getHours() + 1);
    } else {
      d.setDate(d.getDate() + 1);
      d.setHours(9, 0, 0, 0);
    }
    d.setSeconds(0, 0);
    setReminderDate(d.toISOString());
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;

    const nowIso = new Date().toISOString();
    if (mode === "expense") {
      const num = parseFloat(amount.replace(",", "."));
      if (!num || num <= 0) return;
      const catLabel =
        EXPENSE_CATEGORIES.find((c) => c.id === category)?.label || "مصروف سريع";
      setSaving(true);
      try {
        await onSaveQuickExpense({
          id: `quick-exp-${Date.now()}`,
          title: title.trim() || catLabel,
          amount: num,
          category,
          date: nowIso,
          paymentMethod: "cash",
          lastModified: nowIso,
          isDeleted: false,
        });
        onClose();
      } finally {
        setSaving(false);
      }
    } else {
      if (!title.trim() && !noteTitle.trim()) return;
      setSaving(true);
      try {
        await onSaveQuickNote({
          id: `quick-note-${Date.now()}`,
          title: noteTitle.trim() || "ملاحظة سريعة",
          content: title.trim(),
          images: [],
          reminderDate,
          createdAt: nowIso,
          color: "amber",
          isPinned,
          tags: ["اختصار_سريع"],
          lastModified: nowIso,
          isDeleted: false,
        });
        onClose();
      } finally {
        setSaving(false);
      }
    }
  };

  return (
    <div className="fixed inset-0 z-[120] flex items-center justify-center p-3 sm:p-4 bg-slate-950/75 backdrop-blur-sm animate-fade-in">
      <div className="w-full max-w-md bg-slate-900 text-white rounded-3xl border border-amber-500/35 shadow-2xl overflow-hidden text-right">
        <div className="p-4 bg-slate-950/75 border-b border-slate-800 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-amber-500/15 text-amber-400 flex items-center justify-center shrink-0">
              {mode === "expense" ? (
                <Wallet size={20} />
              ) : (
                <NotebookPen size={20} />
              )}
            </div>
            <div className="min-w-0">
              <h3 className="font-bold text-sm truncate">
                {mode === "expense" ? "تسجيل مصروف سريع" : "إنشاء ملاحظة سريعة"}
              </h3>
              <p className="text-[11px] text-slate-400 flex items-center gap-1 truncate">
                <Sparkles size={11} className="text-amber-400 shrink-0" /> إدخال فوري بدون مغادرة شاشتك
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() =>
                setMode((m) => (m === "expense" ? "note" : "expense"))
              }
              className="min-h-[38px] px-2.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-[11px] font-bold text-slate-200 transition whitespace-nowrap"
            >
              {mode === "expense" ? "تحويل لملاحظة" : "تحويل لمصروف"}
            </button>
            <button
              type="button"
              onClick={onClose}
              className="min-w-[38px] min-h-[38px] p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 transition flex items-center justify-center"
              aria-label="إغلاق"
            >
              <X size={16} />
            </button>
          </div>
        </div>

        <form onSubmit={handleSave} className="p-4 space-y-3">
          {mode === "expense" ? (
            <>
              <div>
                <label className="block text-xs text-slate-300 mb-1 font-semibold">
                  المبلغ (ج.م)
                </label>
                <input
                  type="number"
                  step="0.5"
                  autoFocus
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  placeholder="0.00"
                  className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-slate-800 border border-slate-700 focus:border-amber-500 outline-none text-lg font-bold text-white tabular-nums"
                  required
                />
              </div>

              <div className="flex flex-wrap gap-1.5">
                {EXPENSE_CATEGORIES.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setCategory(c.id)}
                    className={`min-h-[34px] px-2.5 py-1 rounded-xl text-xs font-bold border transition ${
                      category === c.id
                        ? "bg-amber-500 text-slate-950 border-amber-400"
                        : "bg-slate-800 text-slate-300 border-slate-700 hover:border-slate-500"
                    }`}
                  >
                    {c.label}
                  </button>
                ))}
              </div>
            </>
          ) : (
            <div className="flex items-center gap-2">
              <input
                type="text"
                autoFocus
                value={noteTitle}
                onChange={(e) => setNoteTitle(e.target.value)}
                placeholder="عنوان الملاحظة (اختياري)..."
                className="flex-1 min-h-[44px] px-3.5 py-2 rounded-xl bg-slate-800 border border-slate-700 focus:border-amber-500 outline-none text-sm font-bold text-white"
              />
              <button
                type="button"
                onClick={() => setIsPinned((p) => !p)}
                title={isPinned ? "إلغاء التثبيت" : "تثبيت الملاحظة"}
                className={`min-w-[44px] min-h-[44px] rounded-xl border flex items-center justify-center transition ${
                  isPinned
                    ? "bg-amber-500/20 border-amber-500 text-amber-400"
                    : "bg-slate-800 border-slate-700 text-slate-400 hover:text-white"
                }`}
              >
                <Pin size={18} />
              </button>
            </div>
          )}

          <div>
            <label className="block text-xs text-slate-300 mb-1 font-semibold">
              {mode === "expense" ? "البيان / الوصف" : "نص الملاحظة أو التذكير"}
            </label>
            <textarea
              rows={mode === "note" ? 3 : 2}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={
                mode === "expense"
                  ? "مثال: بكرة خيوط، أزرار، فاتورة كهرباء..."
                  : "اكتب الملاحظة أو تفاصيل البروفة هنا..."
              }
              className="w-full px-3.5 py-2.5 rounded-xl bg-slate-800 border border-slate-700 focus:border-amber-500 outline-none text-sm text-white resize-none"
              required={mode === "note" && !noteTitle.trim()}
            />
          </div>

          {mode === "note" && (
            <div className="space-y-2 pt-0.5">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] text-slate-400 font-bold flex items-center gap-1">
                  <Clock size={12} /> تذكير:
                </span>
                <button
                  type="button"
                  onClick={() => applyReminderPreset("1h")}
                  className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[11px] font-bold text-slate-200 transition"
                >
                  بعد ساعة
                </button>
                <button
                  type="button"
                  onClick={() => applyReminderPreset("tomorrow_9")}
                  className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[11px] font-bold text-slate-200 transition"
                >
                  غداً ٩ ص
                </button>
                {reminderDate && (
                  <button
                    type="button"
                    onClick={() => applyReminderPreset("clear")}
                    className="px-2 py-1 rounded-lg bg-rose-500/15 text-rose-300 text-[11px] font-bold"
                  >
                    إزالة
                  </button>
                )}
              </div>
              <input
                type="datetime-local"
                value={reminderDate ? toLocalDatetimeInput(reminderDate) : ""}
                onChange={(e) => {
                  const v = e.target.value;
                  if (!v) {
                    setReminderDate("");
                    return;
                  }
                  const d = new Date(v);
                  if (!isNaN(d.getTime())) setReminderDate(d.toISOString());
                }}
                dir="ltr"
                className="w-full min-h-[38px] px-3 py-1.5 rounded-xl bg-slate-800 border border-slate-700 text-xs font-bold text-slate-200 outline-none focus:border-amber-500"
              />
            </div>
          )}

          <div className="flex items-center gap-2 pt-1">
            <button
              type="submit"
              disabled={saving}
              className="flex-1 min-h-[44px] flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-sm transition disabled:opacity-50"
            >
              <Check size={16} />
              <span>{saving ? "جاري الحفظ..." : "حفظ وإغلاق"}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenFullSection(mode);
              }}
              className="min-h-[44px] py-2.5 px-3.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold transition whitespace-nowrap"
            >
              فتح القسم
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

export default QuickMiniEntryModal;
