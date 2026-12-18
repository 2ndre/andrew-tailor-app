import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  BarChart3,
  Calendar,
  CalendarCheck2,
  Check,
  CreditCard,
  Home,
  Keyboard,
  LayoutGrid,
  Loader2,
  LucideIcon,
  UploadCloud,
  Lock,
  MessageCircle,
  Monitor,
  Package,
  PauseCircle,
  Plus,
  Receipt,
  RotateCcw,
  Save,
  ScanLine,
  Search,
  Settings,
  ShoppingCart,
  Smartphone,
  Sparkles,
  StickyNote,
  UserCheck,
  Users,
  Wallet,
  X,
  XCircle,
} from "lucide-react";
import { AppSettings } from "../types";
import { useAppStore } from "../store/useAppStore";
import { useBackButton } from "../hooks/useBackButton";
import {
  ANDROID_SHORTCUT_CATALOG,
  AndroidShortcutDefinition,
  pinAndroidShortcutToHomeScreen,
} from "../services/androidShortcutsService";
import { getPlatformInfo } from "../services/permissionService";
import { playClick, playError, playSuccess } from "../services/audioService";
import {
  hapticImpactLight,
  hapticNotificationError,
  hapticNotificationSuccess,
} from "../services/hapticsService";

interface ShortcutsSettingsTabProps {
  formData: AppSettings;
  setFormData: React.Dispatch<React.SetStateAction<AppSettings>>;
  onLiveSettingsChange?: (settings: Partial<AppSettings>) => void;
  onRecordingStateChange?: (isRecording: boolean) => void;
}

interface KeyboardShortcutDef {
  id: string;
  label: string;
  category: "general" | "security" | "forms" | "pos";
  default: string;
}

const DESKTOP_SHORTCUT_DEFS: ReadonlyArray<KeyboardShortcutDef> = [
  { id: "new_order", label: "طلب جديد", category: "general", default: "Alt+N" },
  { id: "search", label: "بحث عام", category: "general", default: "Alt+F" },
  { id: "inventory", label: "فتح المخزن", category: "general", default: "Alt+I" },
  { id: "settings", label: "الإعدادات", category: "general", default: "Alt+S" },
  { id: "barcode", label: "طباعة الباركود", category: "general", default: "Alt+B" },
  { id: "calendar", label: "تقويم العمل", category: "general", default: "Alt+C" },
  { id: "employees", label: "الموظفين والرواتب", category: "general", default: "Alt+E" },
  { id: "expenses", label: "المصروفات والخزينة", category: "general", default: "Alt+X" },
  { id: "stats", label: "مركز التقارير الموحد", category: "general", default: "Alt+R" },
  { id: "lock", label: "قفل التطبيق", category: "security", default: "Alt+L" },
  { id: "save", label: "حفظ (في النماذج)", category: "forms", default: "Ctrl+Enter" },
  { id: "close", label: "إغلاق / إلغاء", category: "forms", default: "Escape" },
  { id: "pos_pay", label: "إتمام الدفع (كاشير)", category: "pos", default: "F9" },
  { id: "pos_search", label: "بحث منتج (كاشير)", category: "pos", default: "F10" },
  { id: "pos_scan", label: "وضع المسح (كاشير)", category: "pos", default: "F8" },
  { id: "pos_hold", label: "تعليق الفاتورة", category: "pos", default: "F4" },
  { id: "pos_cancel", label: "إلغاء الفاتورة", category: "pos", default: "Escape" },
];

const CATEGORY_LABELS: Record<KeyboardShortcutDef["category"], string> = {
  general: "عام",
  security: "الأمان",
  forms: "النماذج",
  pos: "نقطة البيع (POS)",
};

const DEFAULT_LAUNCHER_SHORTCUT_IDS = [
  "new_order",
  "pos",
  "deliveries_today",
  "quick_note",
];

const ACTION_ICON_META: Record<
  string,
  { Icon: LucideIcon; iconClass: string; bgClass: string }
> = {
  barcode: { Icon: ScanLine, iconClass: "text-amber-400", bgClass: "bg-slate-900 border-amber-500/40" },
  quick_expense: { Icon: Wallet, iconClass: "text-rose-400", bgClass: "bg-slate-900 border-rose-500/40" },
  quick_note: { Icon: StickyNote, iconClass: "text-violet-400", bgClass: "bg-slate-900 border-violet-500/40" },
  new_order: { Icon: Plus, iconClass: "text-emerald-400", bgClass: "bg-slate-900 border-emerald-500/40" },
  pos: { Icon: ShoppingCart, iconClass: "text-sky-400", bgClass: "bg-slate-900 border-sky-500/40" },
  deliveries_today: { Icon: CalendarCheck2, iconClass: "text-teal-400", bgClass: "bg-slate-900 border-teal-500/40" },
  calendar: { Icon: Calendar, iconClass: "text-indigo-400", bgClass: "bg-slate-900 border-indigo-500/40" },
  employees: { Icon: Users, iconClass: "text-purple-400", bgClass: "bg-slate-900 border-purple-500/40" },
  expenses: { Icon: Receipt, iconClass: "text-orange-400", bgClass: "bg-slate-900 border-orange-500/40" },
  stats: { Icon: BarChart3, iconClass: "text-cyan-400", bgClass: "bg-slate-900 border-cyan-500/40" },
  inventory: { Icon: Package, iconClass: "text-green-400", bgClass: "bg-slate-900 border-green-500/40" },
  customers: { Icon: UserCheck, iconClass: "text-blue-400", bgClass: "bg-slate-900 border-blue-500/40" },
  search: { Icon: Search, iconClass: "text-amber-300", bgClass: "bg-slate-900 border-amber-400/40" },
  cloud_sync: { Icon: UploadCloud, iconClass: "text-sky-400", bgClass: "bg-slate-900 border-sky-400/40" },
  settings: { Icon: Settings, iconClass: "text-slate-300", bgClass: "bg-slate-900 border-slate-600/50" },
  lock: { Icon: Lock, iconClass: "text-rose-400", bgClass: "bg-slate-900 border-rose-500/40" },
  save: { Icon: Save, iconClass: "text-emerald-400", bgClass: "bg-slate-900 border-emerald-500/40" },
  close: { Icon: XCircle, iconClass: "text-slate-300", bgClass: "bg-slate-900 border-slate-600/50" },
  pos_pay: { Icon: CreditCard, iconClass: "text-emerald-400", bgClass: "bg-slate-900 border-emerald-500/40" },
  pos_search: { Icon: Search, iconClass: "text-sky-400", bgClass: "bg-slate-900 border-sky-500/40" },
  pos_scan: { Icon: ScanLine, iconClass: "text-amber-400", bgClass: "bg-slate-900 border-amber-500/40" },
  pos_hold: { Icon: PauseCircle, iconClass: "text-orange-400", bgClass: "bg-slate-900 border-orange-500/40" },
  pos_cancel: { Icon: XCircle, iconClass: "text-rose-400", bgClass: "bg-slate-900 border-rose-500/40" },
};

const ShortcutsSettingsTab: React.FC<ShortcutsSettingsTabProps> = ({
  formData,
  setFormData,
  onLiveSettingsChange,
  onRecordingStateChange,
}) => {
  const showDialog = useAppStore((s) => s.showDialog);
  const formDataRef = useRef<AppSettings>(formData);
  useEffect(() => {
    formDataRef.current = formData;
  }, [formData]);

  const [viewportWidth, setViewportWidth] = useState<number>(() =>
    typeof window !== "undefined" ? window.innerWidth : 1024
  );
  const [recordingId, setRecordingId] = useState<string | null>(null);
  const [shortcutSearch, setShortcutSearch] = useState("");
  const [pinningId, setPinningId] = useState<string | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const onResize = () => setViewportWidth(window.innerWidth);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  const platformInfo = useMemo(() => getPlatformInfo(), []);

  // Strictly hide all computer/keyboard shortcuts on mobile devices (Android, iOS, Native Mobile, or narrow non-Electron viewports)
  const isMobileDevice = useMemo(() => {
    if (platformInfo.isAndroid || platformInfo.isIos) return true;
    if (platformInfo.isNative && !platformInfo.isElectron) return true;
    if (!platformInfo.isElectron && viewportWidth < 768) return true;
    return false;
  }, [platformInfo, viewportWidth]);

  useEffect(() => {
    if (isMobileDevice && recordingId) {
      setRecordingId(null);
    }
  }, [isMobileDevice, recordingId]);

  useEffect(() => {
    onRecordingStateChange?.(Boolean(recordingId));
    return () => onRecordingStateChange?.(false);
  }, [recordingId, onRecordingStateChange]);

  useBackButton(() => setRecordingId(null), Boolean(recordingId), 55);

  // Capture-phase keyboard shortcut recorder (Desktop only)
  useEffect(() => {
    if (!recordingId || isMobileDevice) return;

    const handleRecordKeyDown = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (typeof e.stopImmediatePropagation === "function") {
        e.stopImmediatePropagation();
      }

      if (
        e.key === "Escape" &&
        !e.ctrlKey &&
        !e.altKey &&
        !e.shiftKey &&
        !e.metaKey
      ) {
        setRecordingId(null);
        return;
      }

      if (["Control", "Alt", "Shift", "Meta"].includes(e.key)) return;

      const keys: string[] = [];
      if (e.ctrlKey) keys.push("Ctrl");
      if (e.altKey) keys.push("Alt");
      if (e.shiftKey) keys.push("Shift");
      if (e.metaKey) keys.push("Meta");

      let key = e.key;
      if (key === " ") key = "Space";
      if (key.length === 1) key = key.toUpperCase();

      keys.push(key);
      const shortcutString = keys.join("+");

      const currentMap = formDataRef.current.shortcuts || {};
      const conflictingDef = DESKTOP_SHORTCUT_DEFS.find((def) => {
        if (def.id === recordingId) return false;
        const effectiveKey = currentMap[def.id] || def.default;
        return effectiveKey.toLowerCase() === shortcutString.toLowerCase();
      });

      if (conflictingDef) {
        playError(formDataRef.current);
        hapticNotificationError(formDataRef.current);
        showDialog({
          title: "تعارض في الاختصار",
          message: `هذا الاختصار (${shortcutString}) مستخدم بالفعل للأمر "${conflictingDef.label}".`,
          variant: "danger",
        });
        return;
      }

      const nextShortcuts = {
        ...currentMap,
        [recordingId]: shortcutString,
      };
      setFormData((prev) => ({ ...prev, shortcuts: nextShortcuts }));
      onLiveSettingsChange?.({ shortcuts: nextShortcuts });
      playSuccess(formDataRef.current);
      setRecordingId(null);
    };

    window.addEventListener("keydown", handleRecordKeyDown, { capture: true });
    return () =>
      window.removeEventListener("keydown", handleRecordKeyDown, { capture: true });
  }, [recordingId, isMobileDevice, onLiveSettingsChange, setFormData, showDialog]);

  const selectedQuickIds =
    formData.androidLauncherShortcuts && formData.androidLauncherShortcuts.length > 0
      ? formData.androidLauncherShortcuts
      : DEFAULT_LAUNCHER_SHORTCUT_IDS;

  const dynamicShortcutsEnabled = formData.enableDynamicShortcuts !== false;

  const handleToggleDynamicShortcuts = () => {
    const nextVal = !dynamicShortcutsEnabled;
    playClick(formDataRef.current);
    hapticImpactLight(formDataRef.current);
    setFormData((prev) => ({ ...prev, enableDynamicShortcuts: nextVal }));
    onLiveSettingsChange?.({ enableDynamicShortcuts: nextVal });
  };

  const handleToggleQuickSlot = (item: AndroidShortcutDefinition, isSelected: boolean) => {
    playClick(formDataRef.current);
    hapticImpactLight(formDataRef.current);
    const next = isSelected
      ? selectedQuickIds.filter((id) => id !== item.id)
      : [...selectedQuickIds.slice(0, 3), item.id];
    setFormData((prev) => ({ ...prev, androidLauncherShortcuts: next }));
    onLiveSettingsChange?.({ androidLauncherShortcuts: next });
  };

  const handlePinShortcut = async (item: AndroidShortcutDefinition) => {
    if (pinningId) return;
    playClick(formDataRef.current);
    setPinningId(item.id);
    try {
      const res = await pinAndroidShortcutToHomeScreen(item);
      if (res.pinned) {
        playSuccess(formDataRef.current);
        hapticNotificationSuccess(formDataRef.current);
        showDialog({
          title: "تم التثبيت بنجاح",
          message:
            res.message ||
            `تم إرسال اختصار «${item.shortLabel}» إلى الشاشة الرئيسية بنجاح.`,
          variant: "success",
        });
      } else {
        showDialog({
          title: `تثبيت اختصار «${item.shortLabel}»`,
          message:
            res.message ||
            "يمكنك استخدام الضغط المطوّل على أيقونة التطبيق أو نسخ رابط الاختصار المباشر.",
          variant: "info",
          ...(res.shortcutUrl
            ? {
                confirmText: "نسخ رابط الاختصار",
                onConfirm: async () => {
                  try {
                    await navigator.clipboard?.writeText?.(res.shortcutUrl!);
                  } catch {}
                },
              }
            : {}),
        });
      }
    } finally {
      setPinningId(null);
    }
  };

  const filteredDesktopShortcuts = useMemo(() => {
    const q = shortcutSearch.trim().toLowerCase();
    if (!q) return DESKTOP_SHORTCUT_DEFS;
    return DESKTOP_SHORTCUT_DEFS.filter((def) => {
      const activeKey = (formData.shortcuts?.[def.id] || def.default).toLowerCase();
      return def.label.toLowerCase().includes(q) || activeKey.includes(q);
    });
  }, [shortcutSearch, formData.shortcuts]);

  const pinButtonLabel = platformInfo.isElectron
    ? "تثبيت بسطح المكتب"
    : "تثبيت بالشاشة";

  return (
    <div className="animate-fade-in max-w-3xl mx-auto space-y-6 pb-20">
      {/* Cross-Platform Quick Access & Launcher Shortcuts Card */}
      <div className="bg-white dark:bg-slate-800 p-5 rounded-3xl border border-slate-200 dark:border-slate-700 shadow-sm relative overflow-hidden space-y-4">
        <div className="absolute top-0 left-0 w-1 h-full bg-amber-500" />
        <div className="flex flex-wrap justify-between items-start gap-3">
          <div>
            <h3 className="font-bold text-slate-800 dark:text-white text-lg flex items-center gap-2">
              {isMobileDevice ? (
                <Smartphone size={20} className="text-amber-500 shrink-0" />
              ) : (
                <Monitor size={20} className="text-amber-500 shrink-0" />
              )}
              <span>الاختصارات السريعة والوصول الفوري</span>
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
              {isMobileDevice ? (
                platformInfo.isIos ? (
                  "أضف اختصارات الشاشة الرئيسية وافتح الماسح أو الطلب الجديد أو شاشات العمل مباشرة عبر روابط الوصول السريع وتطبيق Safari."
                ) : (
                  "تظهر هذه الاختصارات عند الضغط المطوّل على أيقونة التطبيق في الشاشة الرئيسية أو داخل أداة الشاشة (Widget)، مع دعم التثبيت المباشر على هاتفك."
                )
              ) : (
                <>
                  تتوفر هذه الاختصارات عبر أيقونة سطح المكتب، وقائمة شريط المهام (Jump List)، وصينية النظام (Tray)، واختصاري{" "}
                  <span dir="ltr" className="font-mono font-bold">
                    Ctrl+Shift+B
                  </span>{" "}
                  (باركود) و
                  <span dir="ltr" className="font-mono font-bold">
                    Ctrl+Shift+E
                  </span>{" "}
                  (مصروف سريع).
                </>
              )}
            </p>
          </div>

          <button
            type="button"
            onClick={handleToggleDynamicShortcuts}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition flex items-center gap-1.5 ${
              dynamicShortcutsEnabled
                ? "bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/40"
                : "bg-slate-100 dark:bg-slate-700 text-slate-500 border-slate-200 dark:border-slate-600"
            }`}
          >
            <Sparkles size={14} />
            <span>
              {dynamicShortcutsEnabled
                ? "الاختصارات الذكية: مفعّلة"
                : "الاختصارات الذكية: متوقفة"}
            </span>
          </button>
        </div>

        {/* Platform Capabilities Summary */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
          <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-700">
            <div className="font-bold text-slate-800 dark:text-white mb-0.5 flex items-center gap-1.5">
              <ScanLine size={14} className="text-amber-500 shrink-0" />
              <span>{isMobileDevice ? "ماسح فوري بالكاميرا" : "وصول فوري للمهام"}</span>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {isMobileDevice
                ? "يفتح الكاميرا مباشرة ويوجهك للطلب أو الصنف أو العميل بنقرة واحدة."
                : "افتح شاشة الباركود أو نقطة البيع أو المصروفات مباشرة عبر اختصارات سطح المكتب."}
            </p>
          </div>

          <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-700">
            <div className="font-bold text-slate-800 dark:text-white mb-0.5 flex items-center gap-1.5">
              <LayoutGrid size={14} className="text-emerald-500 shrink-0" />
              <span>
                {isMobileDevice ? "أداة الشاشة الرئيسية" : "قائمة التطبيق السريعة"}
              </span>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {isMobileDevice
                ? "متابعة تسليمات اليوم والمستعجل مع 4 اختصارات مباشرة من شاشة الهاتف."
                : "تخصيص حتى 4 اختصارات رئيسية للوصول السريع من قائمة النظام والـ PWA."}
            </p>
          </div>

          <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-700">
            <div className="font-bold text-slate-800 dark:text-white mb-0.5 flex items-center gap-1.5">
              <MessageCircle size={14} className="text-sky-500 shrink-0" />
              <span>
                {isMobileDevice ? "استيراد سريع من واتساب" : "تثبيت اختصارات مستقلة"}
              </span>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {isMobileDevice
                ? "شارك أي صورة موديل أو رسالة مقاسات من واتساب إلى «أندرو» لإنشاء طلب فوراً."
                : "أنشئ أيقونة مباشرة لأي قسم على سطح المكتب أو شريط التطبيقات بضغطة واحدة."}
            </p>
          </div>
        </div>

        {/* Customizable Quick Access Slots & Pinning */}
        <div className="divide-y divide-slate-100 dark:divide-slate-700 rounded-2xl border border-slate-200 dark:border-slate-700 overflow-hidden">
          {ANDROID_SHORTCUT_CATALOG.map((item) => {
            const isSelected = selectedQuickIds.includes(item.id);
            const isPinnedCore = item.id === "barcode" || item.id === "quick_expense";
            const isPinning = pinningId === item.id;

            return (
              <div
                key={item.id}
                className="p-3.5 bg-white dark:bg-slate-800/80 flex flex-wrap items-center justify-between gap-3"
              >
                <div className="min-w-0 flex-1 flex items-center gap-3">
                  {(() => {
                    const meta = ACTION_ICON_META[item.action] || ACTION_ICON_META.new_order;
                    const IconComp = meta.Icon;
                    return (
                      <div
                        className={`w-10 h-10 rounded-full border shrink-0 flex items-center justify-center shadow-sm ${meta.bgClass}`}
                        aria-hidden="true"
                      >
                        <IconComp size={19} className={meta.iconClass} />
                      </div>
                    );
                  })()}
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-sm text-slate-800 dark:text-white">
                        {item.shortLabel}
                      </span>
                      {isPinnedCore && (
                        <span className="px-2 py-0.5 rounded-lg text-[10px] font-bold bg-amber-500/15 text-amber-600 dark:text-amber-400">
                          ثابت فوري
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                      {item.description}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {!isPinnedCore && (
                    <button
                      type="button"
                      onClick={() => handleToggleQuickSlot(item, isSelected)}
                      className={`px-2.5 py-1.5 rounded-xl text-xs font-bold border transition flex items-center gap-1 ${
                        isSelected
                          ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30"
                          : "bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-600"
                      }`}
                    >
                      {isSelected && <Check size={12} />}
                      <span>{isSelected ? "ظاهر بالقائمة" : "إظهار بالقائمة"}</span>
                    </button>
                  )}

                  <button
                    type="button"
                    disabled={Boolean(pinningId)}
                    onClick={() => void handlePinShortcut(item)}
                    className="px-2.5 py-1.5 rounded-xl text-xs font-bold bg-amber-500 hover:bg-amber-400 disabled:opacity-60 text-slate-950 transition flex items-center gap-1"
                  >
                    {isPinning ? (
                      <Loader2 size={13} className="animate-spin" />
                    ) : (
                      <Home size={13} />
                    )}
                    <span>{pinButtonLabel}</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Desktop / Computer Keyboard Shortcuts ONLY (Completely hidden on Mobile devices) */}
      {!isMobileDevice && (
        <div className="space-y-4">
          <div className="bg-white dark:bg-slate-800 p-5 rounded-3xl border border-slate-200 dark:border-slate-700 shadow-sm relative overflow-hidden space-y-4">
            <div className="absolute top-0 left-0 w-1 h-full bg-amber-500" />
            <div className="flex flex-wrap justify-between items-start gap-3">
              <div>
                <h3 className="font-bold text-slate-800 dark:text-white text-lg flex items-center gap-2">
                  <Keyboard size={20} className="text-amber-500" />
                  <span>اختصارات لوحة المفاتيح (الكمبيوتر)</span>
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-md leading-relaxed">
                  يمكنك تخصيص أزرار لوحة المفاتيح لتسريع العمل على الكمبيوتر. اضغط على أي اختصار لتغييره، ثم اضغط الزر الجديد.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  playClick(formDataRef.current);
                  setRecordingId(null);
                  setFormData((prev) => ({ ...prev, shortcuts: {} }));
                  onLiveSettingsChange?.({ shortcuts: {} });
                }}
                className="text-xs bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-200 hover:text-rose-500 px-3 py-1.5 rounded-xl font-bold transition flex items-center gap-1.5"
              >
                <RotateCcw size={13} />
                <span>استعادة الافتراضي</span>
              </button>
            </div>

            {/* Search Filter for Keyboard Shortcuts */}
            <div className="relative">
              <Search
                size={15}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
              />
              <input
                type="text"
                value={shortcutSearch}
                onChange={(e) => setShortcutSearch(e.target.value)}
                placeholder="ابحث عن اختصار أو مفتاح (مثال: F9، كاشير، طلب)..."
                className="w-full pr-9 pl-8 py-2 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs text-slate-800 dark:text-white outline-none focus:border-amber-500"
              />
              {shortcutSearch && (
                <button
                  type="button"
                  onClick={() => setShortcutSearch("")}
                  aria-label="مسح البحث"
                  className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                >
                  <X size={14} />
                </button>
              )}
            </div>
          </div>

          {/* Grouped Computer Shortcuts */}
          {(Object.keys(CATEGORY_LABELS) as Array<KeyboardShortcutDef["category"]>).map(
            (cat) => {
              const catItems = filteredDesktopShortcuts.filter((d) => d.category === cat);
              if (catItems.length === 0) return null;

              return (
                <div key={cat} className="space-y-3">
                  <h4 className="text-xs font-bold text-slate-400 uppercase tracking-wider px-2">
                    {CATEGORY_LABELS[cat]}
                  </h4>
                  <div className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 overflow-hidden divide-y divide-slate-100 dark:divide-slate-800">
                    {catItems.map((def) => {
                      const currentKey = formData.shortcuts?.[def.id] || def.default;
                      const isRecording = recordingId === def.id;
                      const isCustomized =
                        Boolean(formData.shortcuts?.[def.id]) &&
                        formData.shortcuts?.[def.id] !== def.default;

                      return (
                        <div
                          key={def.id}
                          role="button"
                          tabIndex={0}
                          onClick={() => {
                            playClick(formDataRef.current);
                            setRecordingId((prev) => (prev === def.id ? null : def.id));
                          }}
                          onKeyDown={(e) => {
                            if (e.key === "Enter" || e.key === " ") {
                              e.preventDefault();
                              setRecordingId((prev) => (prev === def.id ? null : def.id));
                            }
                          }}
                          className={`p-4 flex justify-between items-center cursor-pointer transition-all ${
                            isRecording
                              ? "bg-amber-50 dark:bg-amber-900/20"
                              : "hover:bg-slate-50 dark:hover:bg-slate-800/50"
                          }`}
                        >
                          <div className="flex items-center gap-2.5">
                            {(() => {
                              const meta = ACTION_ICON_META[def.id] || ACTION_ICON_META.new_order;
                              const IconComp = meta.Icon;
                              return (
                                <div
                                  className={`w-8 h-8 rounded-full border shrink-0 flex items-center justify-center ${meta.bgClass}`}
                                  aria-hidden="true"
                                >
                                  <IconComp size={15} className={meta.iconClass} />
                                </div>
                              );
                            })()}
                            <span className="font-bold text-sm text-slate-700 dark:text-slate-200">
                              {def.label}
                            </span>
                          </div>

                          <div className="flex items-center gap-2">
                            {isRecording ? (
                              <div className="flex items-center gap-2 text-amber-600 dark:text-amber-400 font-bold text-xs">
                                <span className="flex items-center gap-1.5 animate-pulse">
                                  <span className="w-2 h-2 rounded-full bg-amber-500" />
                                  <span>بانتظار الضغط على الزر...</span>
                                </span>
                                <button
                                  type="button"
                                  onClick={(ev) => {
                                    ev.stopPropagation();
                                    setRecordingId(null);
                                  }}
                                  className="px-2 py-0.5 rounded-lg bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200 text-[11px]"
                                >
                                  إلغاء
                                </button>
                              </div>
                            ) : (
                              <div className="flex gap-1" dir="ltr">
                                {currentKey.split("+").map((k, i) => (
                                  <span
                                    key={i}
                                    className="px-2 py-1 bg-slate-100 dark:bg-slate-700 border-b-2 border-slate-300 dark:border-slate-600 rounded-md text-xs font-mono font-bold text-slate-600 dark:text-slate-300 min-w-[24px] text-center"
                                  >
                                    {k}
                                  </span>
                                ))}
                              </div>
                            )}

                            {isCustomized && !isRecording && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  playClick(formDataRef.current);
                                  const nextShortcuts = { ...(formData.shortcuts || {}) };
                                  delete nextShortcuts[def.id];
                                  setFormData((prev) => ({
                                    ...prev,
                                    shortcuts: nextShortcuts,
                                  }));
                                  onLiveSettingsChange?.({ shortcuts: nextShortcuts });
                                }}
                                className="p-1 text-slate-400 hover:text-rose-500 transition"
                                title="استعادة هذا الاختصار"
                              >
                                <RotateCcw size={14} />
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            }
          )}
        </div>
      )}
    </div>
  );
};

export default ShortcutsSettingsTab;
