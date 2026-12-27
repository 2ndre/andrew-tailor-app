import React, { useMemo, useRef, useState, useEffect, useCallback } from "react";
import {
  Check,
  Contact,
  Download,
  FileUp,
  ImageOff,
  Loader2,
  MessageCircle,
  PhoneCall,
  Search,
  Send,
  Share2,
  Users,
  X,
} from "lucide-react";
import { AppSettings, GalleryItem } from "../../types";
import { playClick, playError, playSuccess } from "../../services/audioService";
import {
  hapticNotificationSuccess,
  hapticSelectionChanged,
} from "../../services/hapticsService";
import { requestPermission } from "../../services/permissionService";
import {
  WhatsAppRecipientEntry,
  downloadGalleryImagesBatch,
  getGalleryItemImages,
  loadCallLogRecipients,
  loadPhoneContactsRecipients,
  parseVcfContacts,
  pickWebDeviceContacts,
  sendGalleryImagesToWhatsApp,
  shareGalleryImagesBatchNativeOrWeb,
} from "../../services/galleryStudioService";

import {
  getWhatsAppEnvironment,
  getWhatsAppEnvironmentLabel,
} from "../../services/whatsappService";

interface GalleryWhatsAppModalProps {
  target: GalleryItem | null;
  targets?: GalleryItem[];
  initialOnlySlideId?: string | null;
  settings: AppSettings;
  databaseRecipients: WhatsAppRecipientEntry[];
  onClose: () => void;
  onAttachCustomer: (itemIds: string[], name: string, phone: string) => void;
  onToast: (text: string, tone?: "success" | "info" | "error") => void;
}

export const GalleryWhatsAppModal: React.FC<GalleryWhatsAppModalProps> = ({
  target,
  targets,
  initialOnlySlideId,
  settings,
  databaseRecipients,
  onClose,
  onAttachCustomer,
  onToast,
}) => {
  const effectiveTargets = useMemo(() => {
    if (Array.isArray(targets) && targets.length > 0) return targets;
    return target ? [target] : [];
  }, [targets, target]);

  const isOpen = effectiveTargets.length > 0;
  const primaryItem = effectiveTargets[0] || null;

  const allSlides = useMemo(() => {
    const out: Array<{
      id: string;
      itemId: string;
      title: string;
      imageSrc: string;
    }> = [];
    for (const item of effectiveTargets) {
      const slides = getGalleryItemImages(item);
      for (const s of slides) {
        out.push({
          id: s.id,
          itemId: item.id,
          title: s.title,
          imageSrc: s.displayImage,
        });
      }
    }
    return out;
  }, [effectiveTargets]);

  const [excludedSlideIds, setExcludedSlideIds] = useState<Set<string>>(
    () => new Set()
  );
  const [waSourceTab, setWaSourceTab] = useState<
    "database" | "call_log" | "contacts" | "manual"
  >("database");
  const [waSearch, setWaSearch] = useState("");
  const [waCaption, setWaCaption] = useState("");
  const [manualName, setManualName] = useState("");
  const [manualPhone, setManualPhone] = useState("");
  const [isSending, setIsSending] = useState(false);

  const [callLogState, setCallLogState] = useState<{
    loading: boolean;
    granted: boolean;
    isNativeAndroid: boolean;
    entries: WhatsAppRecipientEntry[];
  }>({ loading: false, granted: true, isNativeAndroid: false, entries: [] });

  const [contactsState, setContactsState] = useState<{
    loading: boolean;
    granted: boolean;
    isNativeAndroid: boolean;
    supportsWebPicker: boolean;
    entries: WhatsAppRecipientEntry[];
  }>({
    loading: false,
    granted: true,
    isNativeAndroid: false,
    supportsWebPicker: false,
    entries: [],
  });

  const vcfInputRef = useRef<HTMLInputElement | null>(null);

  const activeSlides = useMemo(
    () => allSlides.filter((s) => !excludedSlideIds.has(s.id)),
    [allSlides, excludedSlideIds]
  );

  const refreshCallLogs = useCallback(async () => {
    setCallLogState((p) => ({ ...p, loading: true }));
    const res = await loadCallLogRecipients();
    setCallLogState({
      loading: false,
      granted: res.granted,
      isNativeAndroid: res.isNativeAndroid,
      entries: res.entries,
    });
  }, []);

  const refreshPhoneContacts = useCallback(async () => {
    setContactsState((p) => ({ ...p, loading: true }));
    const res = await loadPhoneContactsRecipients();
    setContactsState((prev) => ({
      loading: false,
      granted: res.granted,
      isNativeAndroid: res.isNativeAndroid,
      supportsWebPicker: res.supportsWebPicker,
      entries: res.entries.length > 0 ? res.entries : prev.entries,
    }));
  }, []);

  const targetsKey = useMemo(
    () =>
      `${effectiveTargets.map((t) => `${t.id}:${t.extraImages?.length || 0}`).join(",")}|${initialOnlySlideId || ""}`,
    [effectiveTargets, initialOnlySlideId]
  );

  const waEnv = useMemo(() => getWhatsAppEnvironment(), []);
  const waEnvLabel = useMemo(() => getWhatsAppEnvironmentLabel(waEnv), [waEnv]);

  useEffect(() => {
    if (!isOpen || !primaryItem) return;
    if (
      initialOnlySlideId &&
      allSlides.some((s) => s.id === initialOnlySlideId)
    ) {
      setExcludedSlideIds(
        new Set(
          allSlides
            .filter((s) => s.id !== initialOnlySlideId)
            .map((s) => s.id)
        )
      );
    } else {
      setExcludedSlideIds(new Set());
    }
    const shopLabel = settings?.appName?.trim() || "أندرو";
    const initialCount =
      initialOnlySlideId && allSlides.some((s) => s.id === initialOnlySlideId)
        ? 1
        : allSlides.length;
    if (effectiveTargets.length > 1 && initialCount > 1) {
      setWaCaption(
        `مرحباً {name}، نشاركك مجموعة صور (${initialCount} صور من ${effectiveTargets.length} موديلات) من ${shopLabel}.`
      );
    } else if (initialCount > 1) {
      setWaCaption(
        `مرحباً {name}، نشاركك مجموعة صور (${initialCount} صور) لموديل (${primaryItem.title || "عمل تفصيل"}) من ${shopLabel}.`
      );
    } else {
      setWaCaption(
        `مرحباً {name}، نشاركك صورة (${primaryItem.title || "عمل تفصيل"}) من ${shopLabel}.`
      );
    }
    setWaSearch("");
    setWaSourceTab("database");
    void refreshCallLogs();
    void refreshPhoneContacts();
  }, [
    isOpen,
    targetsKey,
    initialOnlySlideId,
    settings?.appName,
    refreshCallLogs,
    refreshPhoneContacts,
  ]);

  const linkedCustomer = useMemo(() => {
    const withPhone = effectiveTargets.find((it) => Boolean(it.customerPhone?.trim()));
    return withPhone
      ? {
          name: withPhone.customerName || withPhone.customerPhone || "العميل",
          phone: withPhone.customerPhone || "",
        }
      : null;
  }, [effectiveTargets]);

  const visibleRecipients = useMemo(() => {
    const baseList =
      waSourceTab === "database"
        ? databaseRecipients
        : waSourceTab === "call_log"
        ? callLogState.entries
        : contactsState.entries;
    const q = waSearch.trim().toLowerCase();
    if (!q) return baseList;
    const qDigits = q.replace(/\D/g, "");
    return baseList.filter(
      (r) =>
        r.name.toLowerCase().includes(q) ||
        r.phone.toLowerCase().includes(q) ||
        (qDigits && r.normalizedPhone.includes(qDigits))
    );
  }, [
    waSourceTab,
    databaseRecipients,
    callLogState.entries,
    contactsState.entries,
    waSearch,
  ]);

  if (!isOpen || !primaryItem) return null;

  const toggleSlideIncluded = (slideId: string) => {
    hapticSelectionChanged();
    setExcludedSlideIds((prev) => {
      const next = new Set(prev);
      if (next.has(slideId)) next.delete(slideId);
      else next.add(slideId);
      return next;
    });
  };

  const handleRequestCallLogPerm = async () => {
    playClick();
    await requestPermission("call_log");
    await refreshCallLogs();
  };

  const handleRequestContactsPerm = async () => {
    playClick();
    await requestPermission("contacts");
    await refreshPhoneContacts();
  };

  const handlePickWebContacts = async () => {
    playClick();
    const picked = await pickWebDeviceContacts();
    if (picked.length > 0) {
      setContactsState((prev) => {
        const merged = new Map<string, WhatsAppRecipientEntry>();
        for (const x of [...picked, ...prev.entries]) {
          if (!merged.has(x.normalizedPhone)) merged.set(x.normalizedPhone, x);
        }
        return {
          ...prev,
          granted: true,
          entries: Array.from(merged.values()),
        };
      });
    }
  };

  const handleVcfUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      const txt = await file.text();
      const parsed = parseVcfContacts(txt);
      if (parsed.length === 0) {
        onToast("لم يتم العثور على أرقام هواتف صالحة في الملف.", "info");
        return;
      }
      setContactsState((prev) => {
        const merged = new Map<string, WhatsAppRecipientEntry>();
        for (const x of [...parsed, ...prev.entries]) {
          if (!merged.has(x.normalizedPhone)) merged.set(x.normalizedPhone, x);
        }
        return {
          ...prev,
          granted: true,
          entries: Array.from(merged.values()),
        };
      });
      onToast(`تم استيراد ${parsed.length} جهة اتصال من الملف.`, "success");
    } catch {
      onToast("تعذر قراءة ملف جهات الاتصال.", "error");
    }
  };

  const handleSendToRecipient = async (name: string, phone: string) => {
    if (isSending) return;
    if (activeSlides.length === 0) {
      playError();
      onToast("اختر صورة واحدة على الأقل للإرسال.", "error");
      return;
    }
    playClick();
    setIsSending(true);
    try {
      const cleanName = name.trim() || "عميلنا العزيز";
      const personalized = waCaption
        .replace(/{name}/g, cleanName)
        .replace(/\s+/g, " ")
        .trim();
      const res = await sendGalleryImagesToWhatsApp(
        activeSlides,
        phone,
        cleanName,
        personalized
      );
      if (res.cancelled) {
        onToast(res.infoMessage || "تم إلغاء المشاركة.", "info");
      } else if (res.success) {
        const unlinkedIds = effectiveTargets
          .filter((it) => !it.customerPhone && !it.customerName)
          .map((it) => it.id);
        if (unlinkedIds.length > 0 && phone.trim()) {
          onAttachCustomer(unlinkedIds, cleanName, phone);
        }
        playSuccess();
        hapticNotificationSuccess();
        onToast(res.infoMessage, "success");
        onClose();
      } else {
        playError();
        onToast(res.infoMessage, "error");
      }
    } finally {
      setIsSending(false);
    }
  };

  const handleDirectWhatsAppNoPhone = async () => {
    if (activeSlides.length === 0 || isSending) return;
    playClick();
    setIsSending(true);
    try {
      const personalized = waCaption
        .replace(/{name}/g, "عميلنا العزيز")
        .replace(/\s+/g, " ")
        .trim();
      const res = await sendGalleryImagesToWhatsApp(
        activeSlides,
        "",
        "",
        personalized,
        { allowWithoutPhone: true }
      );
      if (res.cancelled) {
        onToast(res.infoMessage || "تم إلغاء المشاركة.", "info");
      } else if (res.success) {
        playSuccess();
        hapticNotificationSuccess();
        onToast(res.infoMessage, "success");
        onClose();
      } else {
        playError();
        onToast(res.infoMessage, "error");
      }
    } finally {
      setIsSending(false);
    }
  };

  const handleShareBatch = async () => {
    if (activeSlides.length === 0 || isSending) return;
    playClick();
    setIsSending(true);
    try {
      const ok = await shareGalleryImagesBatchNativeOrWeb(
        activeSlides,
        effectiveTargets.length > 1
          ? `مجموعة أعمال (${effectiveTargets.length} موديلات)`
          : primaryItem.title,
        waCaption.replace(/{name}/g, "عميلنا العزيز").trim()
      );
      if (ok) {
        playSuccess();
        onToast(
          activeSlides.length > 1
            ? `تم تجهيز ${activeSlides.length} صور للمشاركة دفعة واحدة.`
            : "تم تجهيز الصورة للمشاركة.",
          "success"
        );
      } else {
        playError();
        onToast("تعذر مشاركة الصور حالياً.", "error");
      }
    } finally {
      setIsSending(false);
    }
  };

  const handleDownloadBatch = async () => {
    if (activeSlides.length === 0 || isSending) return;
    playClick();
    setIsSending(true);
    try {
      const res = await downloadGalleryImagesBatch(activeSlides);
      onToast(res.message, res.savedCount > 0 ? "success" : "error");
    } finally {
      setIsSending(false);
    }
  };

  const sendModeLabel =
    effectiveTargets.length > 1
      ? `تحديد متعدد (${effectiveTargets.length} موديلات)`
      : allSlides.length > 1 && activeSlides.length > 1
      ? "إرسال صور المجموعة دفعة واحدة"
      : "صورة منفردة";

  const headerTitle =
    activeSlides.length > 1
      ? `إرسال ${activeSlides.length} صور دفعة واحدة عبر واتساب`
      : "إرسال صورة عبر واتساب";

  const headerSubtitle =
    effectiveTargets.length > 1
      ? `${effectiveTargets.length} موديلات مختارة · ${activeSlides.length} / ${allSlides.length} صورة · ${waEnvLabel}`
      : `${primaryItem.title}${allSlides.length > 1 ? ` · ${activeSlides.length} / ${allSlides.length} صورة` : ""} · ${waEnvLabel}`;

  return (
    <div
      className="fixed inset-0 z-[140] bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-3 md:p-6 animate-fade-in"
      onClick={onClose}
    >
      <input
        ref={vcfInputRef}
        type="file"
        accept=".vcf,text/vcard"
        className="hidden"
        onChange={handleVcfUpload}
      />
      <div
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Picker Header */}
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            {activeSlides[0]?.imageSrc || allSlides[0]?.imageSrc ? (
              <img
                src={activeSlides[0]?.imageSrc || allSlides[0]?.imageSrc}
                alt={primaryItem.title}
                referrerPolicy="no-referrer"
                className="w-12 h-14 rounded-xl object-cover border border-slate-200 dark:border-slate-700 shrink-0"
              />
            ) : (
              <div className="w-12 h-14 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 flex items-center justify-center text-slate-400 shrink-0">
                <ImageOff className="w-5 h-5" />
              </div>
            )}
            <div className="min-w-0">
              <h3 className="font-black text-sm md:text-base text-slate-900 dark:text-white flex items-center gap-2">
                <MessageCircle className="w-4 h-4 text-emerald-500 shrink-0" />
                <span className="truncate">{headerTitle}</span>
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate tabular-nums">
                {headerSubtitle}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              disabled={isSending || activeSlides.length === 0}
              onClick={() => void handleDirectWhatsAppNoPhone()}
              title="فتح واتساب لاختيار المحادثة مباشرة بدون رقم محفوظ"
              className="min-h-[40px] px-2.5 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 disabled:opacity-40 text-emerald-700 dark:text-emerald-300 text-[11px] font-black flex items-center gap-1.5 whitespace-nowrap transition"
            >
              <MessageCircle className="w-4 h-4 shrink-0" />
              <span className="hidden sm:inline">اختيار من واتساب</span>
            </button>
            <button
              type="button"
              disabled={isSending || activeSlides.length === 0}
              onClick={() => void handleShareBatch()}
              title={
                activeSlides.length > 1
                  ? "مشاركة الصور دفعة واحدة"
                  : "مشاركة الصورة"
              }
              className="min-w-[40px] min-h-[40px] rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-40 text-slate-700 dark:text-slate-200 flex items-center justify-center transition"
            >
              <Share2 className="w-4 h-4" />
            </button>
            {allSlides.length > 1 && (
              <button
                type="button"
                disabled={isSending || activeSlides.length === 0}
                onClick={() => void handleDownloadBatch()}
                title="تنزيل كل الصور"
                className="hidden sm:flex min-w-[40px] min-h-[40px] rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-40 text-slate-700 dark:text-slate-200 items-center justify-center transition"
              >
                <Download className="w-4 h-4" />
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="إغلاق"
              className="min-w-[44px] min-h-[44px] rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center justify-center shrink-0"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Multi-Image Batch Preview Strip */}
        {allSlides.length > 1 && (
          <div className="px-5 py-2.5 bg-slate-50/80 dark:bg-slate-950/70 border-b border-slate-200 dark:border-slate-800 shrink-0">
            <div className="flex items-center justify-between text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-2">
              <span className="tabular-nums">
                {sendModeLabel} · ({activeSlides.length} من {allSlides.length}) — اضغط لاستبعاد أو تضمين أي صورة
              </span>
              {excludedSlideIds.size > 0 && (
                <button
                  type="button"
                  onClick={() => setExcludedSlideIds(new Set())}
                  className="text-emerald-600 dark:text-emerald-400 hover:underline whitespace-nowrap"
                >
                  تحديد الكل
                </button>
              )}
            </div>
            <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1 touch-pan-x">
              {allSlides.map((slide, idx) => {
                const included = !excludedSlideIds.has(slide.id);
                return (
                  <button
                    key={slide.id}
                    type="button"
                    onClick={() => toggleSlideIncluded(slide.id)}
                    title={slide.title}
                    className={`relative w-14 h-16 rounded-xl overflow-hidden border-2 shrink-0 transition ${
                      included
                        ? "border-emerald-500 shadow-sm opacity-100"
                        : "border-slate-300 dark:border-slate-700 opacity-40 grayscale"
                    }`}
                  >
                    <img
                      src={slide.imageSrc}
                      alt={slide.title}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                    <span
                      className={`absolute top-1 right-1 w-4 h-4 rounded-md flex items-center justify-center text-[9px] font-black shadow ${
                        included
                          ? "bg-emerald-500 text-white"
                          : "bg-slate-900/80 text-white"
                      }`}
                    >
                      {included ? <Check className="w-3 h-3" /> : idx + 1}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Editable Caption & Linked Client Quick Send */}
        <div className="px-5 py-3 bg-slate-50 dark:bg-slate-950/50 border-b border-slate-200 dark:border-slate-800 space-y-2.5 shrink-0">
          {linkedCustomer && (
            <div className="p-2.5 rounded-2xl bg-emerald-500/10 border border-emerald-500/25 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-xs font-black text-emerald-800 dark:text-emerald-300 truncate">
                  العميل المرتبط: {linkedCustomer.name}
                </p>
                <p
                  className="text-[11px] text-emerald-700/80 dark:text-emerald-400/80 font-mono"
                  dir="ltr"
                >
                  {linkedCustomer.phone}
                </p>
              </div>
              <button
                type="button"
                disabled={isSending || activeSlides.length === 0}
                onClick={() =>
                  handleSendToRecipient(linkedCustomer.name, linkedCustomer.phone)
                }
                className="min-h-[40px] px-3.5 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-600 disabled:opacity-50 text-white text-xs font-black flex items-center gap-1.5 shrink-0 whitespace-nowrap"
              >
                {isSending ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Send className="w-3.5 h-3.5" />
                )}
                <span>
                  {activeSlides.length > 1
                    ? `إرسال الكل (${activeSlides.length})`
                    : "إرسال مباشر"}
                </span>
              </button>
            </div>
          )}

          <div>
            <div className="flex items-center justify-between text-[11px] font-bold text-slate-500 dark:text-slate-400 mb-1">
              <span>
                {activeSlides.length > 1
                  ? "نص الرسالة المرفقة مع المجموعة"
                  : "نص الرسالة المرفقة مع الصورة"}
              </span>
              <span>يدعم استبدال {"{name}"} باسم العميل</span>
            </div>
            <input
              type="text"
              value={waCaption}
              onChange={(e) => setWaCaption(e.target.value)}
              className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs md:text-sm text-slate-900 dark:text-white"
            />
          </div>
        </div>

        {/* Source Tabs */}
        <div className="px-5 pt-3 pb-2 border-b border-slate-200 dark:border-slate-800 flex items-center gap-1.5 overflow-x-auto no-scrollbar shrink-0">
          <button
            type="button"
            onClick={() => setWaSourceTab("database")}
            className={`min-h-[40px] px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition ${
              waSourceTab === "database"
                ? "bg-emerald-500 text-white"
                : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300"
            }`}
          >
            <Users className="w-3.5 h-3.5" />
            <span className="tabular-nums">قاعدة العملاء ({databaseRecipients.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setWaSourceTab("call_log")}
            className={`min-h-[40px] px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition ${
              waSourceTab === "call_log"
                ? "bg-emerald-500 text-white"
                : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300"
            }`}
          >
            <PhoneCall className="w-3.5 h-3.5" />
            <span className="tabular-nums">سجل المكالمات ({callLogState.entries.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setWaSourceTab("contacts")}
            className={`min-h-[40px] px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition ${
              waSourceTab === "contacts"
                ? "bg-emerald-500 text-white"
                : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300"
            }`}
          >
            <Contact className="w-3.5 h-3.5" />
            <span className="tabular-nums">سجل الهاتف ({contactsState.entries.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setWaSourceTab("manual")}
            className={`min-h-[40px] px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition ${
              waSourceTab === "manual"
                ? "bg-emerald-500 text-white"
                : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300"
            }`}
          >
            <Send className="w-3.5 h-3.5" />
            <span>رقم مباشر</span>
          </button>
        </div>

        {/* Tab Content */}
        <div className="flex-1 overflow-y-auto p-4 md:p-5 space-y-3 custom-scrollbar">
          {waSourceTab === "manual" ? (
            <div className="space-y-3 max-w-md mx-auto py-3">
              <div>
                <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                  اسم العميل (اختياري)
                </label>
                <input
                  type="text"
                  value={manualName}
                  onChange={(e) => setManualName(e.target.value)}
                  placeholder="أدخل اسم العميل"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                  رقم الواتساب / الهاتف
                </label>
                <input
                  type="tel"
                  dir="ltr"
                  value={manualPhone}
                  onChange={(e) => setManualPhone(e.target.value)}
                  placeholder="01012345678"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white tabular-nums"
                />
              </div>
              <button
                type="button"
                disabled={isSending || !manualPhone.trim() || activeSlides.length === 0}
                onClick={() =>
                  handleSendToRecipient(
                    manualName.trim() || manualPhone.trim(),
                    manualPhone.trim()
                  )
                }
                className="w-full min-h-[46px] rounded-xl bg-emerald-500 hover:bg-emerald-600 disabled:opacity-50 text-white font-black text-sm flex items-center justify-center gap-2"
              >
                {isSending ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Send className="w-4 h-4" />
                )}
                <span>
                  {activeSlides.length > 1
                    ? `إرسال ${activeSlides.length} صور دفعة واحدة عبر واتساب`
                    : "إرسال الصورة الآن عبر واتساب"}
                </span>
              </button>
            </div>
          ) : (
            <>
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={waSearch}
                  onChange={(e) => setWaSearch(e.target.value)}
                  placeholder="ابحث بالاسم أو رقم الهاتف..."
                  className="w-full pr-10 pl-3 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white"
                />
              </div>

              {waSourceTab === "call_log" &&
                callLogState.isNativeAndroid &&
                !callLogState.granted && (
                  <div className="p-3.5 rounded-2xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs font-bold text-amber-800 dark:text-amber-200">
                      لعرض سجل المكالمات الفعلي من الهاتف، يلزم منح إذن سجل المكالمات.
                    </p>
                    <button
                      type="button"
                      onClick={handleRequestCallLogPerm}
                      className="min-h-[40px] px-3.5 py-1.5 rounded-xl bg-amber-500 text-slate-950 font-bold text-xs whitespace-nowrap"
                    >
                      منح إذن سجل المكالمات
                    </button>
                  </div>
                )}

              {waSourceTab === "contacts" && (
                <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700">
                  {contactsState.isNativeAndroid && !contactsState.granted ? (
                    <button
                      type="button"
                      onClick={handleRequestContactsPerm}
                      className="min-h-[40px] px-3.5 py-1.5 rounded-xl bg-amber-500 text-slate-950 font-bold text-xs flex items-center gap-1.5 whitespace-nowrap"
                    >
                      <Contact className="w-4 h-4" />
                      <span>منح إذن جهات الاتصال</span>
                    </button>
                  ) : contactsState.supportsWebPicker ? (
                    <button
                      type="button"
                      onClick={handlePickWebContacts}
                      className="min-h-[40px] px-3.5 py-1.5 rounded-xl bg-emerald-500 text-white font-bold text-xs flex items-center gap-1.5 whitespace-nowrap"
                    >
                      <Contact className="w-4 h-4" />
                      <span>استعراض جهات اتصال الجهاز</span>
                    </button>
                  ) : (
                    <span className="text-xs text-slate-500 dark:text-slate-400">
                      {contactsState.isNativeAndroid
                        ? "جهات اتصال الهاتف متصلة وجاهزة"
                        : "استورد ملف جهات اتصال (.vcf) للوصول لأرقام جهازك"}
                    </span>
                  )}

                  <button
                    type="button"
                    onClick={() => vcfInputRef.current?.click()}
                    className="min-h-[40px] px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 font-bold text-xs flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <FileUp className="w-3.5 h-3.5" />
                    <span>استيراد ملف VCF</span>
                  </button>
                </div>
              )}

              {(waSourceTab === "call_log" && callLogState.loading) ||
              (waSourceTab === "contacts" && contactsState.loading) ? (
                <div className="py-10 flex flex-col items-center justify-center text-slate-500 gap-2">
                  <Loader2 className="w-6 h-6 animate-spin text-emerald-500" />
                  <span className="text-xs font-bold">جاري التحميل...</span>
                </div>
              ) : visibleRecipients.length === 0 ? (
                <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
                  {waSourceTab === "call_log"
                    ? "لا توجد مكالمات مسجلة حالياً. يمكنك استخدام تبويبة قاعدة العملاء أو رقم مباشر."
                    : waSourceTab === "contacts"
                    ? "لا توجد جهات اتصال محمّلة بعد. استخدم زر جهات الاتصال أو استورد ملف VCF."
                    : "لا يوجد عملاء مطابقون للبحث في قاعدة العملاء."}
                </div>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
                  {visibleRecipients.slice(0, 120).map((entry) => (
                    <div
                      key={entry.id}
                      className="p-3 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800/70 flex items-center justify-between gap-3 transition"
                    >
                      <div className="min-w-0">
                        <p className="font-bold text-sm text-slate-900 dark:text-white truncate">
                          {entry.name}
                        </p>
                        <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums truncate">
                          <span dir="ltr">{entry.phone}</span>
                          {entry.meta ? ` · ${entry.meta}` : ""}
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={isSending || activeSlides.length === 0}
                        onClick={() =>
                          handleSendToRecipient(entry.name, entry.phone)
                        }
                        className="min-h-[40px] px-3.5 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-600 disabled:opacity-50 text-white text-xs font-bold flex items-center gap-1.5 shrink-0 whitespace-nowrap"
                      >
                        <Send className="w-3.5 h-3.5" />
                        <span>
                          {activeSlides.length > 1
                            ? `إرسال (${activeSlides.length})`
                            : "إرسال"}
                        </span>
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
