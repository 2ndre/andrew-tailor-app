import React, { useState, useEffect, useRef } from "react";
import { Payment, PaymentMethod } from "../types";
import {
  X,
  CheckCircle2,
  CreditCard,
  Banknote,
  Landmark,
  Wallet,
  Coins,
  Plus,
  Calculator,
} from "lucide-react";
import { useBackButton } from "../hooks/useBackButton";
import { useAppStore } from "../store/useAppStore";
import { hapticPatternSuccess, hapticImpact } from "../services/hapticsService"; // Updated Import
import { playClick } from "../services/audioService";

interface PaymentModalProps {
  isOpen: boolean;
  onClose: () => void;
  totalAmount: number;
  hasCustomerInfo?: boolean;
  onConfirm: (payments: Payment[]) => void;
}

const normalizePaymentMethod = (m?: PaymentMethod): PaymentMethod => {
  if (!m) return "cash";
  if (m === "card") return "visa";
  return m;
};

const PaymentModal: React.FC<PaymentModalProps> = ({
  isOpen,
  onClose,
  totalAmount,
  hasCustomerInfo = true,
  onConfirm,
}) => {
  const showDialog = useAppStore((state) => state.showDialog);
  const settings = useAppStore((state) => state.settings);
  const defaultMethod = normalizePaymentMethod(settings.posDefaultPayment);
  const [payments, setPayments] = useState<Payment[]>([
    { method: defaultMethod, amount: totalAmount },
  ]);
  const [remaining, setRemaining] = useState(0);
  const [changeDue, setChangeDue] = useState(0); // الباقي للعميل
  const containerRef = useRef<HTMLDivElement>(null);

  useBackButton(onClose, isOpen);

  useEffect(() => {
    if (isOpen) {
      setPayments([
        {
          method: normalizePaymentMethod(settings.posDefaultPayment),
          amount: Math.round(totalAmount * 100) / 100,
        },
      ]);
      setRemaining(0);
      setChangeDue(0);
      setTimeout(() => containerRef.current?.focus(), 100);
    }
  }, [isOpen, totalAmount, settings.posDefaultPayment]);

  useEffect(() => {
    const currentTotal = payments.reduce((sum, p) => sum + (p.amount || 0), 0);
    const diff = parseFloat((totalAmount - currentTotal).toFixed(2));

    if (diff > 0) {
      setRemaining(diff);
      setChangeDue(0);
    } else {
      setRemaining(0);
      setChangeDue(Math.abs(diff));
    }
  }, [payments, totalAmount]);

  // Keyboard Handler
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Enter") {
        // Allow confirmation if fully paid or overpaid (change due)
        if (remaining <= 0.1) {
          handleConfirm();
        }
      } else if (e.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, remaining, payments, totalAmount]);

  if (!isOpen) return null;

  const handleMethodChange = (index: number, method: PaymentMethod) => {
    hapticImpact(); // Feedback on change
    const newPayments = [...payments];
    newPayments[index].method = method;
    setPayments(newPayments);
  };

  const handleAmountChange = (index: number, amount: string) => {
    const val = parseFloat(amount) || 0;
    const newPayments = [...payments];
    newPayments[index].amount = val;
    setPayments(newPayments);
  };

  const addSplit = () => {
    if (remaining > 0) {
      hapticImpact();
      setPayments([...payments, { method: "visa", amount: remaining }]);
    } else if (payments.length === 1 && totalAmount > 0) {
      hapticImpact();
      const half = Math.round((totalAmount / 2) * 100) / 100;
      const rest = Math.round((totalAmount - half) * 100) / 100;
      setPayments([
        { method: payments[0].method, amount: half },
        { method: payments[0].method === "cash" ? "visa" : "cash", amount: rest },
      ]);
    }
  };

  const removeSplit = (index: number) => {
    hapticImpact();
    const newPayments = payments.filter((_, i) => i !== index);
    setPayments(newPayments);
  };

  const handleConfirm = () => {
    // Normalize payments to match total amount exactly for records
    const finalPayments = payments.map((p) => ({ ...p }));

    if (changeDue > 0) {
      // Find the cash payment and reduce it by changeDue for the record
      const cashIndex = finalPayments.findIndex((p) => p.method === "cash");
      if (cashIndex >= 0) {
        const adjustedAmount = finalPayments[cashIndex].amount - changeDue;
        // Fix floating point precision
        finalPayments[cashIndex].amount =
          Math.max(0, Math.round(adjustedAmount * 100) / 100);
      }
    }

    const currentTotal = finalPayments.reduce((sum, p) => sum + p.amount, 0);

    // Floating point tolerance check (allowing very small diff < 0.1)
    if (Math.abs(currentTotal - totalAmount) > 0.1) {
      showDialog({
        title: "خطأ في المبلغ",
        message: `المبلغ المدفوع (بعد خصم الباقي) لا يساوي الإجمالي!`,
        variant: "danger",
      });
      return;
    }

    hapticPatternSuccess(); // Play rhythmic success vibration
    onConfirm(finalPayments);
  };

  // Quick Cash Helpers
  const setAmount = (idx: number, val: number) => {
    playClick();
    hapticImpact();
    const newPayments = [...payments];
    newPayments[idx].amount = val;
    setPayments(newPayments);
  };

  const getIcon = (m: PaymentMethod) => {
    switch (m) {
      case "cash":
        return <Banknote size={16} />;
      case "visa":
      case "card":
        return <CreditCard size={16} />;
      case "transfer":
        return <Landmark size={16} />;
      case "credit":
        return <Wallet size={16} />;
    }
  };

  const quickCashValues = (
    settings.posQuickCashList
      ? settings.posQuickCashList.split(",")
      : ["50", "100", "200", "500"]
  )
    .map((v) => parseFloat(v.trim()))
    .filter((v) => !isNaN(v) && v > 0)
    .slice(0, 5);

  const hasCreditWithoutCustomer =
    !hasCustomerInfo && payments.some((p) => p.method === "credit" && p.amount > 0);

  return (
    <div
      className="fixed inset-0 z-[110] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 animate-fade-in"
      ref={containerRef}
      tabIndex={-1}
    >
      <div className="bg-white dark:bg-slate-900 w-full max-w-lg rounded-3xl shadow-2xl overflow-hidden flex flex-col border border-slate-200 dark:border-slate-800">
        {/* Unified Header */}
        <div className="bg-slate-900 p-5 flex justify-between items-center text-white shrink-0 shadow-md z-20">
          <div className="flex items-center gap-3">
            <div className="bg-slate-800 p-2 rounded-xl text-amber-500">
              <Coins size={24} />
            </div>
            <div>
              <h3 className="font-bold text-lg">إتمام الدفع</h3>
              <p className="text-xs text-slate-400">
                تأكيد طريقة الدفع والمبلغ
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="hover:bg-white/10 p-2 rounded-full transition text-slate-300 hover:text-white"
          >
            <X size={24} />
          </button>
        </div>

        <div className="p-6">
          <div className="bg-slate-50 dark:bg-slate-800 rounded-2xl p-5 text-center mb-5 border border-slate-100 dark:border-slate-700 relative overflow-hidden">
            <span className="text-slate-500 dark:text-slate-400 text-sm font-bold block mb-1">
              المبلغ الإجمالي المستحق
            </span>
            <div className="text-4xl sm:text-5xl font-black text-slate-900 dark:text-white tracking-tight">
              {totalAmount.toLocaleString()}{" "}
              <span className="text-sm text-slate-400 font-medium">ج.م</span>
            </div>
          </div>

          {hasCreditWithoutCustomer && (
            <div className="mb-4 p-3 rounded-xl bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-300 text-xs font-bold">
              تنبيه: اخترت الدفع الآجل بدون ربط عميل محدد، يُفضّل كتابة اسم العميل وهاتفه لمتابعة المديونية.
            </div>
          )}

          <div className="space-y-3 mb-6 max-h-[300px] overflow-y-auto custom-scrollbar pr-1">
            {payments.map((p, idx) => (
              <div
                key={idx}
                className="flex gap-2 items-start animate-slide-up flex-wrap sm:flex-nowrap"
              >
                <div className="relative flex-1 min-w-[140px]">
                  <select
                    value={normalizePaymentMethod(p.method)}
                    onChange={(e) =>
                      handleMethodChange(idx, e.target.value as PaymentMethod)
                    }
                    className="w-full appearance-none bg-white dark:bg-slate-800 border-2 border-slate-200 dark:border-slate-700 rounded-xl p-3 pl-10 font-bold outline-none focus:border-amber-500 text-slate-800 dark:text-white transition-colors"
                  >
                    <option value="cash">💵 كاش</option>
                    <option value="visa">💳 شبكة</option>
                    <option value="transfer">🏦 تحويل</option>
                    <option value="credit">📒 آجل (دين)</option>
                  </select>
                  <div className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none">
                    {getIcon(p.method)}
                  </div>
                </div>

                <div className="relative w-full sm:w-48">
                  <input
                    type="number"
                    value={isNaN(p.amount) ? "" : p.amount}
                    onChange={(e) => handleAmountChange(idx, e.target.value)}
                    onFocus={(e) => e.target.select()}
                    className="w-full p-3 bg-white dark:bg-slate-800 border-2 border-slate-200 dark:border-slate-700 rounded-xl font-black text-center outline-none focus:border-amber-500 text-slate-900 dark:text-white text-lg transition-colors"
                  />
                  {/* Quick Cash Suggestions */}
                  {p.method === "cash" && payments.length === 1 && (
                    <div className="flex gap-1 mt-2 justify-center flex-wrap">
                      <button
                        type="button"
                        onClick={() => setAmount(idx, Math.round(totalAmount * 100) / 100)}
                        className="bg-emerald-50 dark:bg-emerald-900/30 text-[11px] px-2.5 py-1.5 rounded-lg font-black hover:bg-emerald-100 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-700 active:scale-95 transition"
                      >
                        مطابق
                      </button>
                      {quickCashValues.map((val) => (
                        <button
                          type="button"
                          key={val}
                          onClick={() => setAmount(idx, val)}
                          className="min-w-[40px] bg-slate-100 dark:bg-slate-700 text-xs px-2 py-1.5 rounded-lg font-bold hover:bg-amber-100 hover:text-amber-700 dark:hover:bg-amber-900/50 dark:hover:text-amber-400 transition text-slate-700 dark:text-slate-300 shadow-sm border border-slate-200 dark:border-slate-600 active:scale-95"
                        >
                          {val}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {payments.length > 1 && (
                  <button
                    onClick={() => removeSplit(idx)}
                    className="p-3 text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-xl transition"
                  >
                    <X size={20} />
                  </button>
                )}
              </div>
            ))}
          </div>

          <div className="flex justify-between items-center mb-6 pt-4 border-t border-slate-100 dark:border-slate-700">
            <button
              onClick={addSplit}
              className="text-xs font-bold text-blue-600 dark:text-blue-400 bg-blue-50 dark:bg-blue-900/20 px-3 py-2 rounded-lg hover:bg-blue-100 dark:hover:bg-blue-900/40 transition flex items-center gap-1"
            >
              <Plus size={14} /> تقسيم الدفع
            </button>

            <div
              className={`text-lg font-black flex items-center gap-2 ${remaining > 0 ? "text-red-500" : "text-green-600 dark:text-green-400"}`}
            >
              {remaining > 0 ? (
                <span>متبقي: {remaining.toFixed(2)}</span>
              ) : (
                <span className="flex items-center gap-2 bg-green-50 dark:bg-green-900/20 px-3 py-1 rounded-lg">
                  <Calculator size={18} /> الباقي: {changeDue.toFixed(2)}
                </span>
              )}
            </div>
          </div>

          <button
            onClick={handleConfirm}
            disabled={remaining > 0.1}
            className="w-full py-4 bg-amber-500 hover:bg-amber-600 disabled:bg-slate-300 dark:disabled:bg-slate-700 disabled:cursor-not-allowed text-white rounded-xl font-black shadow-lg shadow-amber-500/30 text-lg flex items-center justify-center gap-2 transition transform active:scale-95 group"
          >
            <CheckCircle2
              size={24}
              className="group-hover:scale-110 transition-transform"
            />
            {remaining > 0.1 ? "يرجى استيفاء المبلغ" : "تأكيد وإصدار الفاتورة"}
            <span className="hidden sm:inline text-xs font-normal opacity-80">
              (Enter)
            </span>
          </button>
        </div>
      </div>
    </div>
  );
};

export default PaymentModal;
