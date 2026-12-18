import React, { Component, ErrorInfo, ReactNode } from "react";
import { AlertTriangle, RefreshCw, Home } from "lucide-react";
import { formatArabicError } from "../services/errorHelper";

interface Props {
  children?: ReactNode;
}

interface State {
  hasError: boolean;
  error: Error | null;
}

export class ErrorBoundary extends Component<Props, State> {
  public state: State = {
    hasError: false,
    error: null,
  };

  public static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error("ErrorBoundary caught an error:", error, errorInfo);
  }

  public handleReload = () => {
    window.location.reload();
  };

  public handleReset = () => {
    try {
      localStorage.removeItem("andrew_last_interaction");
      localStorage.setItem("andrew_app_is_locked", "false");
    } catch {
      // Ignore storage access errors during recovery reset
    }
    window.location.reload();
  };

  public render() {
    if (this.state.hasError) {
      return (
        <div
          dir="rtl"
          className="min-h-screen bg-slate-900 text-slate-100 flex items-center justify-center p-4 select-none font-['Cairo',sans-serif]"
        >
          <div className="max-w-md w-full bg-slate-800 border border-slate-700 rounded-3xl p-6 shadow-2xl text-center">
            <div className="w-16 h-16 bg-amber-500/10 text-amber-500 rounded-2xl flex items-center justify-center mx-auto mb-4 border border-amber-500/20">
              <AlertTriangle size={32} />
            </div>
            <h2 className="text-xl font-black mb-2 text-white">
              عذراً، حدث خطأ غير متوقع
            </h2>
            <p className="text-sm text-slate-400 mb-6 leading-relaxed">
              واجه التطبيق خطأً أثناء التشغيل، يرجى النقر على زر إعادة المحاولة للمتابعة.
            </p>

            {this.state.error && (
              <div className="mb-6 space-y-2 text-right">
                <div className="bg-amber-500/10 border border-amber-500/20 text-amber-200 text-xs font-bold p-3 rounded-xl leading-relaxed">
                  {formatArabicError(
                    this.state.error,
                    "حدث خطأ غير متوقع في واجهة التطبيق."
                  )}
                </div>
                {this.state.error.message && (
                  <div
                    dir="ltr"
                    className="bg-slate-950/80 p-2.5 rounded-xl border border-slate-700/60 text-left text-[11px] font-mono text-red-400 max-h-24 overflow-y-auto"
                  >
                    {this.state.error.message}
                  </div>
                )}
              </div>
            )}

            <div className="flex flex-col gap-2">
              <button
                onClick={this.handleReload}
                className="w-full py-3 px-4 bg-amber-500 hover:bg-amber-600 active:scale-[0.98] text-slate-950 font-bold rounded-xl flex items-center justify-center gap-2 transition"
              >
                <RefreshCw size={18} />
                <span>إعادة تحميل التطبيق</span>
              </button>

              <button
                onClick={this.handleReset}
                className="w-full py-2.5 px-4 bg-slate-700 hover:bg-slate-600 active:scale-[0.98] text-slate-300 hover:text-white font-medium text-xs rounded-xl flex items-center justify-center gap-2 transition"
              >
                <Home size={16} />
                <span>إعادة ضبط الجلسة والبدء من جديد</span>
              </button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

export default ErrorBoundary;
