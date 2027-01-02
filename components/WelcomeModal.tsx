import React from "react";
import { ArrowRight } from "lucide-react";
import { Capacitor } from "@capacitor/core";
import { Logo } from "./Logo";
import { useBackButton } from "../hooks/useBackButton";
import { isElectron } from "../services/platformService";

interface WelcomeModalProps {
  isOpen: boolean;
  onClose: () => void;
  logo?: string;
  appName?: string;
  appDescription?: string;
  onOpenPrivacy?: () => void;
  onOpenTerms?: () => void;
  onOpenAbout?: () => void;
}

const WelcomeModal: React.FC<WelcomeModalProps> = ({
  isOpen,
  onClose,
  logo,
  appName,
  appDescription,
  onOpenPrivacy,
  onOpenTerms,
  onOpenAbout,
}) => {
  // Register Back Button
  useBackButton(onClose, isOpen);

  if (!isOpen) return null;

  const displayName = appName?.trim() || "أندرو";

  return (
    <div className="fixed inset-0 z-[80] bg-slate-900/75 flex items-center justify-center p-4 animate-fade-in">
      <div className="bg-white dark:bg-slate-800 rounded-3xl w-full max-w-md shadow-2xl p-7 text-center relative overflow-hidden">
        <div className="relative mb-4 mt-1 flex justify-center">
          <Logo className="w-20 h-20 object-contain" src={logo} />
        </div>

        <h2 className="text-2xl font-bold text-slate-800 dark:text-white mb-2">
          {displayName}
        </h2>
        <p className="text-slate-700 dark:text-slate-200 font-semibold mb-2 leading-relaxed text-sm">
          {appDescription || "لا ندعي التميز بل نصنعه"}
        </p>
        <p className="text-slate-600 dark:text-slate-300 mb-3 leading-relaxed text-xs">
          إدارة مقاسات العملاء، تتبع الطلبات، المخزون والمبيعات، والموظفين والمصروفات محلياً عبر الويب وأندرويد وآيفون وويندوز، مع تنبيهات مجدولة بالخلفية ومزامنة وتحديث اختياري عبر Google Drive وGmail.
        </p>
        <p dir="ltr" className="text-slate-500 dark:text-slate-400 mb-3 leading-relaxed text-xs">
          <strong>{displayName} (Andrew)</strong> works offline-first across Web/PWA, Android, iOS, and Windows—with customer measurements, orders, POS inventory, Web Push alerts, and optional Google Drive backup &amp; OTA updates.
        </p>
        <p className="text-[11px] text-slate-500 dark:text-slate-400 mb-5 leading-relaxed">
          لا يستخدم التطبيق أي واجهات ذكاء اصطناعي من Google ولا ينشئ أو يولّد صوراً · Does not use Google AI APIs or generate images (no AI NCII).
        </p>

        <div className="bg-amber-50 dark:bg-amber-900/20 p-4 rounded-xl mb-5 text-right border border-amber-100 dark:border-amber-800/30">
          <h3 className="font-bold text-amber-800 dark:text-amber-200 text-sm mb-2 flex items-center justify-start gap-2">
            صلاحيات الجهاز الاختيارية
          </h3>
          <ul className="text-xs text-amber-700 dark:text-amber-300 space-y-1.5 list-disc list-inside">
            <li>الكاميرا (لمسح الباركود وتصوير النماذج)</li>
            <li>الإشعارات (لتنبيهات مواعيد تسليم الطلبات)</li>
            <li>الميكروفون (لتسجيل الملاحظات الصوتية للخياطة)</li>
            <li>الموقع الجغرافي / البلوتوث (لاكتشاف طابعات الفواتير)</li>
            <li>التخزين الدائم (لحفظ وتأمين بيانات وفواتير المشغل محلياً)</li>
          </ul>
          <p className="text-[11px] text-amber-700/80 dark:text-amber-300/80 mt-2.5 font-medium">
            بالنقر على "ابدأ الآن"، يمكنك استخدام التطبيق فوراً أو تفعيل هذه الأذونات حسب حاجتك.
          </p>
        </div>

        <button
          onClick={onClose}
          className="w-full py-3.5 bg-amber-600 hover:bg-amber-700 text-white rounded-xl font-bold text-base shadow-lg shadow-amber-600/25 transition flex items-center justify-center gap-2 group"
        >
          ابدأ الآن
          <ArrowRight
            className="group-hover:translate-x-[-4px] transition-transform"
            size={20}
          />
        </button>

        <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-700 flex flex-wrap items-center justify-center gap-3 text-xs font-semibold text-slate-500 dark:text-slate-400">
          <a
            href="/privacy"
            onClick={(e) => {
              if ((Capacitor.isNativePlatform() || isElectron()) && onOpenPrivacy) {
                e.preventDefault();
                onOpenPrivacy();
              }
            }}
            className="text-amber-600 dark:text-amber-400 hover:underline"
          >
            سياسة الخصوصية · Privacy Policy
          </a>
          <span aria-hidden="true">·</span>
          <a
            href="/terms"
            onClick={(e) => {
              if ((Capacitor.isNativePlatform() || isElectron()) && onOpenTerms) {
                e.preventDefault();
                onOpenTerms();
              }
            }}
            className="hover:text-slate-800 dark:hover:text-slate-200 hover:underline"
          >
            شروط الخدمة · Terms
          </a>
          <span aria-hidden="true">·</span>
          <a
            href="/about"
            onClick={(e) => {
              if ((Capacitor.isNativePlatform() || isElectron()) && onOpenAbout) {
                e.preventDefault();
                onOpenAbout();
              }
            }}
            className="hover:text-slate-800 dark:hover:text-slate-200 hover:underline"
          >
            عن التطبيق · About
          </a>
        </div>
      </div>
    </div>
  );
};

export default WelcomeModal;
