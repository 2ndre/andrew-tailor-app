import React, { useState, useRef, useEffect, useMemo, useCallback } from "react";
import { Note, ChecklistItem } from "../types";
import {
  X,
  Plus,
  Save,
  Trash2,
  Printer,
  Image as ImageIcon,
  Camera,
  Search,
  Pin,
  Palette,
  PenTool,
  Mic,
  ListChecks,
  Bell,
  Clock,
  MicOff,
  Play,
  Pause,
  CheckSquare,
  Square,
  FileInput,
  StickyNote,
  Lightbulb,
  ArrowRight,
  Hash,
  Loader2,
  Sparkles,
  Check,
  CalendarClock,
  Ruler,
  ShoppingBag,
  Volume2,
} from "lucide-react";
import { Capacitor } from "@capacitor/core";
import { Camera as CapCamera, CameraResultType, CameraSource } from "@capacitor/camera";
import { Filesystem, Directory } from "@capacitor/filesystem";
import { Share } from "@capacitor/share";
import ConfirmModal from "./ConfirmModal";
import PrintPreviewModal from "./PrintPreviewModal";
import ImageViewerModal from "./ImageViewerModal";
import SketchPad from "./SketchPad";
import { saveImage } from "../services/imageService";
import { checkPermission, requestPermission } from "../services/permissionService";
import { useBackButton } from "../hooks/useBackButton";
import { useAppStore } from "../store/useAppStore";
import { convertLogoToBlackDataUrl } from "../services/printService";
import { playClick, playSuccess, playError } from "../services/audioService";
import {
  hapticImpactLight,
  hapticNotificationSuccess,
  hapticSelectionChanged,
} from "../services/hapticsService";
import {
  clearAlertCooldownsForTarget,
  syncAllScheduledNotifications,
} from "../services/notificationSchedulerService";

const escapeHtml = (unsafe: string | number | undefined | null): string => {
  if (unsafe === undefined || unsafe === null) return "";
  return String(unsafe)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
};

interface NotesModalProps {
  isOpen: boolean;
  onClose: () => void;
  notes: Note[];
  onSaveNote: (note: Note) => void;
  onDeleteNote: (id: string) => void;
  onEditingChange?: (isEditing: boolean) => void;
  onConvertToOrder?: (note: Note) => void;
  highlightId?: string | null;
}

const COLORS = [
  {
    id: "white",
    label: "أبيض",
    swatchClass: "bg-white dark:bg-slate-800 border-slate-300 dark:border-slate-600",
    cardClass: "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800",
    editBgClass: "bg-white dark:bg-slate-950",
  },
  {
    id: "amber",
    label: "ذهبي",
    swatchClass: "bg-amber-100 dark:bg-amber-900/60 border-amber-300 dark:border-amber-700",
    cardClass: "bg-amber-50/90 dark:bg-amber-950/30 border-amber-200 dark:border-amber-800/60",
    editBgClass: "bg-amber-50/60 dark:bg-amber-950/20",
  },
  {
    id: "orange",
    label: "برتقالي",
    swatchClass: "bg-orange-100 dark:bg-orange-900/60 border-orange-300 dark:border-orange-700",
    cardClass: "bg-orange-50/90 dark:bg-orange-950/30 border-orange-200 dark:border-orange-800/60",
    editBgClass: "bg-orange-50/60 dark:bg-orange-950/20",
  },
  {
    id: "blue",
    label: "أزرق",
    swatchClass: "bg-blue-100 dark:bg-blue-900/60 border-blue-300 dark:border-blue-700",
    cardClass: "bg-blue-50/90 dark:bg-blue-950/30 border-blue-200 dark:border-blue-800/60",
    editBgClass: "bg-blue-50/60 dark:bg-blue-950/20",
  },
  {
    id: "green",
    label: "أخضر",
    swatchClass: "bg-green-100 dark:bg-green-900/60 border-green-300 dark:border-green-700",
    cardClass: "bg-green-50/90 dark:bg-green-950/30 border-green-200 dark:border-green-800/60",
    editBgClass: "bg-green-50/60 dark:bg-green-950/20",
  },
  {
    id: "purple",
    label: "بنفسجي",
    swatchClass: "bg-purple-100 dark:bg-purple-900/60 border-purple-300 dark:border-purple-700",
    cardClass: "bg-purple-50/90 dark:bg-purple-950/30 border-purple-200 dark:border-purple-800/60",
    editBgClass: "bg-purple-50/60 dark:bg-purple-950/20",
  },
  {
    id: "red",
    label: "أحمر",
    swatchClass: "bg-red-100 dark:bg-red-900/60 border-red-300 dark:border-red-700",
    cardClass: "bg-red-50/90 dark:bg-red-950/30 border-red-200 dark:border-red-800/60",
    editBgClass: "bg-red-50/60 dark:bg-red-950/20",
  },
  {
    id: "slate",
    label: "رمادي",
    swatchClass: "bg-slate-200 dark:bg-slate-700 border-slate-400 dark:border-slate-500",
    cardClass: "bg-slate-100 dark:bg-slate-800/90 border-slate-300 dark:border-slate-700",
    editBgClass: "bg-slate-100 dark:bg-slate-900",
  },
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

const createEmptyNote = (): Note => {
  const nowIso = new Date().toISOString();
  return {
    id: `note_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    title: "",
    content: "",
    images: [],
    reminderDate: "",
    createdAt: nowIso,
    lastModified: nowIso,
    color: "white",
    isPinned: false,
    tags: [],
    isChecklist: false,
    checklistItems: [],
    audioRecordings: [],
    isDeleted: false,
  };
};

const serializeNoteSnapshot = (note: Note | null): string => {
  if (!note) return "";
  return JSON.stringify({
    title: note.title || "",
    content: note.content || "",
    images: note.images || [],
    reminderDate: note.reminderDate || "",
    color: note.color || "white",
    isPinned: Boolean(note.isPinned),
    tags: note.tags || [],
    isChecklist: Boolean(note.isChecklist),
    checklistItems: (note.checklistItems || []).map((i) => ({
      text: i.text,
      isChecked: i.isChecked,
    })),
    audioRecordings: note.audioRecordings || [],
  });
};

const NotesModal: React.FC<NotesModalProps> = ({
  isOpen,
  onClose,
  notes,
  onSaveNote,
  onDeleteNote,
  onEditingChange,
  onConvertToOrder,
  highlightId,
}) => {
  const [view, setView] = useState<"list" | "edit">("list");
  const [currentNote, setCurrentNote] = useState<Note | null>(null);
  const [isCreatingNew, setIsCreatingNew] = useState(false);
  const [initialSnapshot, setInitialSnapshot] = useState("");

  // List filters
  const [search, setSearch] = useState("");
  const [filterType, setFilterType] = useState<
    "all" | "pinned" | "reminder" | "checklist"
  >("all");
  const [selectedTag, setSelectedTag] = useState<string | null>(null);

  // Edit UI states
  const [tagInput, setTagInput] = useState("");
  const [newChecklistText, setNewChecklistText] = useState("");
  const [showColorPicker, setShowColorPicker] = useState(false);
  const [showReminderPicker, setShowReminderPicker] = useState(false);
  const [isProcessingImage, setIsProcessingImage] = useState(false);
  const [discardConfirmOpen, setDiscardConfirmOpen] = useState(false);

  // Audio recording & playback
  const [isRecording, setIsRecording] = useState(false);
  const [recordingTime, setRecordingTime] = useState(0);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const recordingIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const [playingAudioIndex, setPlayingAudioIndex] = useState<number | null>(null);
  const [audioProgressMap, setAudioProgressMap] = useState<Record<number, number>>({});
  const [audioDurationMap, setAudioDurationMap] = useState<Record<number, number>>({});
  const audioRefs = useRef<(HTMLAudioElement | null)[]>([]);
  const checklistInputRefs = useRef<(HTMLInputElement | null)[]>([]);

  // Speech-to-text dictation
  const [isDictating, setIsDictating] = useState(false);
  const [interimTranscript, setInterimTranscript] = useState("");
  const recognitionRef = useRef<any>(null);

  // Child Modals
  const [showSketchpad, setShowSketchpad] = useState(false);
  const [editingSketchIndex, setEditingSketchIndex] = useState<number | null>(null);
  const [showPrintPreview, setShowPrintPreview] = useState(false);
  const [printContent, setPrintContent] = useState("");
  const [printTitle, setPrintTitle] = useState("طباعة ملاحظة");
  const [convertNoteId, setConvertNoteId] = useState<string | null>(null);
  const [completeReminderId, setCompleteReminderId] = useState<string | null>(null);
  const [previewImageIndex, setPreviewImageIndex] = useState<number | null>(null);

  const showDialog = useAppStore((state) => state.showDialog);
  const settings = useAppStore((state) => state.settings);

  // Refs
  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraFallbackInputRef = useRef<HTMLInputElement>(null);
  const titleInputRef = useRef<HTMLInputElement>(null);
  const contentInputRef = useRef<HTMLTextAreaElement>(null);
  const newCheckInputRef = useRef<HTMLInputElement>(null);

  const stopAllMedia = useCallback(() => {
    audioRefs.current.forEach((a) => {
      if (a) {
        a.pause();
        a.currentTime = 0;
      }
    });
    setPlayingAudioIndex(null);
    setAudioProgressMap({});

    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive") {
      try {
        mediaRecorderRef.current.stop();
      } catch {
        // ignore
      }
    }
    mediaRecorderRef.current = null;
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      mediaStreamRef.current = null;
    }
    setIsRecording(false);
    if (recordingIntervalRef.current) {
      clearInterval(recordingIntervalRef.current);
      recordingIntervalRef.current = null;
    }

    if (recognitionRef.current) {
      try {
        recognitionRef.current.onresult = null;
        recognitionRef.current.onerror = null;
        recognitionRef.current.onend = null;
        recognitionRef.current.stop();
      } catch {
        // ignore
      }
      recognitionRef.current = null;
    }
    setIsDictating(false);
    setInterimTranscript("");
  }, []);

  useEffect(() => {
    return () => {
      stopAllMedia();
    };
  }, [stopAllMedia]);

  // Auto-resize content textarea cleanly
  useEffect(() => {
    const el = contentInputRef.current;
    if (!el || view !== "edit" || currentNote?.isChecklist) return;
    el.style.height = "auto";
    el.style.height = `${Math.max(200, el.scrollHeight)}px`;
  }, [currentNote?.content, view, currentNote?.isChecklist]);

  // Reset state when closed
  useEffect(() => {
    if (!isOpen) {
      stopAllMedia();
      setView("list");
      setCurrentNote(null);
      setIsCreatingNew(false);
      setInitialSnapshot("");
      setSearch("");
      setFilterType("all");
      setSelectedTag(null);
      setTagInput("");
      setNewChecklistText("");
      setShowColorPicker(false);
      setShowReminderPicker(false);
      setPreviewImageIndex(null);
      setDiscardConfirmOpen(false);
      setAudioDurationMap({});
      onEditingChange?.(false);
    }
  }, [isOpen, stopAllMedia, onEditingChange]);

  const isDirty = useMemo(() => {
    if (view !== "edit" || !currentNote) return false;
    const baseChanged = serializeNoteSnapshot(currentNote) !== initialSnapshot;
    const pendingInput = Boolean(tagInput.trim() || newChecklistText.trim());
    return baseChanged || pendingInput;
  }, [view, currentNote, initialSnapshot, tagInput, newChecklistText]);

  const noteHasAnyContent = useMemo(() => {
    if (!currentNote) return false;
    return Boolean(
      currentNote.title.trim() ||
        currentNote.content.trim() ||
        currentNote.images.length > 0 ||
        (currentNote.checklistItems || []).some((i) => i.text.trim()) ||
        newChecklistText.trim() ||
        tagInput.trim() ||
        (currentNote.audioRecordings || []).length > 0 ||
        currentNote.reminderDate,
    );
  }, [currentNote, newChecklistText, tagInput]);

  const closeEditorDirectly = useCallback(() => {
    stopAllMedia();
    setNewChecklistText("");
    setTagInput("");
    setShowColorPicker(false);
    setShowReminderPicker(false);
    setDiscardConfirmOpen(false);
    setView("list");
    setCurrentNote(null);
    setIsCreatingNew(false);
    setInitialSnapshot("");
    onEditingChange?.(false);
  }, [stopAllMedia, onEditingChange]);

  const handleRequestCancelEdit = useCallback(() => {
    if (isDirty && noteHasAnyContent) {
      setDiscardConfirmOpen(true);
      return;
    }
    closeEditorDirectly();
  }, [isDirty, noteHasAnyContent, closeEditorDirectly]);

  const hasChildOverlayOpen =
    showSketchpad ||
    showPrintPreview ||
    previewImageIndex !== null ||
    Boolean(convertNoteId) ||
    Boolean(completeReminderId) ||
    discardConfirmOpen;

  // Unified LIFO Back Button registration (edit view takes priority 10 over list view 0)
  useBackButton(
    onClose,
    isOpen && view === "list" && !hasChildOverlayOpen,
    0,
  );
  useBackButton(
    handleRequestCancelEdit,
    isOpen && view === "edit" && !hasChildOverlayOpen,
    10,
  );

  // Build normalized note ready for persistence
  const buildFinalNote = useCallback((): Note | null => {
    if (!currentNote) return null;
    const nowIso = new Date().toISOString();
    const finalNote: Note = {
      ...currentNote,
      title: currentNote.title.trim(),
      tags: [...(currentNote.tags || [])],
      checklistItems: currentNote.checklistItems
        ? currentNote.checklistItems.map((item) => ({ ...item }))
        : [],
      lastModified: nowIso,
      isDeleted: false,
    };

    const pendingTag = tagInput.replace(/^#+/, "").trim();
    if (pendingTag && !finalNote.tags!.includes(pendingTag)) {
      finalNote.tags = [...finalNote.tags!, pendingTag];
    }

    if (finalNote.isChecklist) {
      const pendingItem = newChecklistText.trim();
      if (pendingItem) {
        finalNote.checklistItems = [
          ...(finalNote.checklistItems || []),
          {
            id: `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            text: pendingItem,
            isChecked: false,
          },
        ];
      }
      finalNote.checklistItems = (finalNote.checklistItems || []).filter((i) =>
        i.text.trim(),
      );
      finalNote.content = finalNote.checklistItems
        .map((i) => `${i.isChecked ? "✓ " : ""}${i.text}`)
        .join("\n");
    }

    return finalNote;
  }, [currentNote, tagInput, newChecklistText]);

  const handleSave = useCallback(() => {
    const finalNote = buildFinalNote();
    if (!finalNote) {
      closeEditorDirectly();
      return;
    }

    const hasContent = Boolean(
      finalNote.title.trim() ||
        finalNote.content.trim() ||
        finalNote.images.length > 0 ||
        finalNote.checklistItems?.length ||
        finalNote.audioRecordings?.length ||
        finalNote.reminderDate,
    );

    if (!hasContent) {
      if (isCreatingNew) {
        showDialog({
          title: "ملاحظة فارغة",
          message: "أضف عنواناً أو نصاً أو صورة أو تسجيلاً قبل الحفظ.",
          variant: "info",
        });
        return;
      }
      closeEditorDirectly();
      return;
    }

    onSaveNote(finalNote);
    playSuccess();
    hapticNotificationSuccess();

    if (!finalNote.reminderDate) {
      void clearAlertCooldownsForTarget("note", finalNote.id).then(() =>
        syncAllScheduledNotifications(),
      );
    } else {
      void syncAllScheduledNotifications();
    }

    closeEditorDirectly();
  }, [buildFinalNote, isCreatingNew, onSaveNote, showDialog, closeEditorDirectly]);

  // Keyboard shortcuts (Ctrl/Cmd + Enter or Ctrl/Cmd + S to save)
  useEffect(() => {
    if (!isOpen || view !== "edit") return;
    const handleEditShortcuts = (e: KeyboardEvent) => {
      if (hasChildOverlayOpen) return;
      if (
        (e.ctrlKey || e.metaKey) &&
        (e.key === "Enter" || e.key.toLowerCase() === "s")
      ) {
        e.preventDefault();
        handleSave();
      }
    };
    window.addEventListener("keydown", handleEditShortcuts);
    return () => window.removeEventListener("keydown", handleEditShortcuts);
  }, [isOpen, view, hasChildOverlayOpen, handleSave]);

  const handleEdit = useCallback(
    (note?: Note) => {
      playClick();
      hapticImpactLight();
      const freshNote: Note = note
        ? {
            ...note,
            images: [...(note.images || [])],
            tags: [...(note.tags || [])],
            checklistItems: note.checklistItems?.map((item) => ({ ...item })) || [],
            audioRecordings: [...(note.audioRecordings || [])],
          }
        : createEmptyNote();

      setIsCreatingNew(!note);
      setCurrentNote(freshNote);
      setInitialSnapshot(serializeNoteSnapshot(freshNote));
      setView("edit");
      onEditingChange?.(true);
      setTagInput("");
      setNewChecklistText("");
      setShowColorPicker(false);
      setShowReminderPicker(Boolean(!note && false));

      if (!note) {
        setTimeout(() => {
          titleInputRef.current?.focus();
        }, 120);
      }
    },
    [onEditingChange],
  );

  // Highlight specific note if opened from notification/calendar
  useEffect(() => {
    if (isOpen && highlightId && view === "list") {
      const target = notes.find((n) => n.id === highlightId);
      if (target) {
        handleEdit(target);
      }
    }
  }, [isOpen, highlightId, view, notes, handleEdit]);

  // Apply quick starter templates when creating a new note
  const applyQuickStarter = (
    starter: "text" | "checklist" | "reminder" | "measurements",
  ) => {
    if (!currentNote) return;
    playClick();
    hapticSelectionChanged();

    if (starter === "text") {
      setCurrentNote({ ...currentNote, isChecklist: false });
      setTimeout(() => contentInputRef.current?.focus(), 60);
      return;
    }

    if (starter === "checklist") {
      setCurrentNote((prev) =>
        prev
          ? {
              ...prev,
              isChecklist: true,
              title: prev.title || "قائمة مشتريات / مهام",
              checklistItems: prev.checklistItems?.length
                ? prev.checklistItems
                : [{ id: `${Date.now()}_1`, text: "", isChecked: false }],
            }
          : null,
      );
      setTimeout(() => {
        if (checklistInputRefs.current[0]) {
          checklistInputRefs.current[0].focus();
        } else {
          newCheckInputRef.current?.focus();
        }
      }, 60);
      return;
    }

    if (starter === "reminder") {
      const defaultReminder = new Date(Date.now() + 60 * 60 * 1000);
      defaultReminder.setSeconds(0, 0);
      setCurrentNote((prev) =>
        prev
          ? {
              ...prev,
              title: prev.title || "تذكير موعد",
              reminderDate: prev.reminderDate || defaultReminder.toISOString(),
            }
          : null,
      );
      setShowReminderPicker(true);
      return;
    }

    if (starter === "measurements") {
      setCurrentNote((prev) =>
        prev
          ? {
              ...prev,
              title: prev.title || "ملاحظة مقاسات وتعديل",
              color: prev.color === "white" ? "amber" : prev.color,
              tags: prev.tags?.includes("مقاسات")
                ? prev.tags
                : [...(prev.tags || []), "مقاسات"],
              content:
                prev.content ||
                "اسم العميل:\nالقطعة:\nالتعديل المطلوب:\nموعد التسليم:",
            }
          : null,
      );
      setTimeout(() => contentInputRef.current?.focus(), 60);
    }
  };

  // Speech-to-text dictation
  const toggleDictation = () => {
    if (isDictating) {
      try {
        recognitionRef.current?.stop();
      } catch {}
      setIsDictating(false);
      setInterimTranscript("");
      return;
    }

    const SpeechRecognition =
      (window as any).webkitSpeechRecognition ||
      (window as any).SpeechRecognition;
    if (!SpeechRecognition) {
      showDialog({
        title: "غير مدعوم",
        message: "هذا المتصفح لا يدعم الإملاء الصوتي المباشر. يمكنك استخدام التسجيل الصوتي بدلاً منه.",
        variant: "info",
      });
      return;
    }

    const recognition = new SpeechRecognition();
    recognition.lang = "ar-EG";
    recognition.continuous = true;
    recognition.interimResults = true;

    recognition.onresult = (event: any) => {
      let interim = "";
      let finalChunk = "";
      for (let i = event.resultIndex; i < event.results.length; ++i) {
        const transcript = event.results[i][0]?.transcript || "";
        if (event.results[i].isFinal) {
          finalChunk += " " + transcript;
        } else {
          interim += transcript;
        }
      }

      setInterimTranscript(interim.trim());

      const cleanFinal = finalChunk.trim();
      if (cleanFinal) {
        setCurrentNote((prev) => {
          if (!prev) return null;
          if (prev.isChecklist) {
            return {
              ...prev,
              checklistItems: [
                ...(prev.checklistItems || []),
                {
                  id: `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                  text: cleanFinal,
                  isChecked: false,
                },
              ],
            };
          }
          const sep = prev.content && !prev.content.endsWith(" ") && !prev.content.endsWith("\n") ? " " : "";
          return {
            ...prev,
            content: prev.content + sep + cleanFinal,
          };
        });
      }
    };

    recognition.onerror = (event: any) => {
      console.warn("Speech error", event?.error);
      setIsDictating(false);
      setInterimTranscript("");
      if (event?.error === "not-allowed" || event?.error === "service-not-allowed") {
        showDialog({
          title: "صلاحية الميكروفون",
          message: "يرجى السماح بالوصول إلى الميكروفون لاستخدام الإملاء الصوتي.",
          variant: "info",
        });
      }
    };

    recognition.onend = () => {
      setIsDictating(false);
      setInterimTranscript("");
    };

    try {
      recognition.start();
      recognitionRef.current = recognition;
      setIsDictating(true);
    } catch {
      setIsDictating(false);
      setInterimTranscript("");
      showDialog({
        title: "خطأ",
        message: "تعذر بدء الإملاء الصوتي.",
        variant: "danger",
      });
    }
  };

  // Multi-image upload handler
  const processSelectedFiles = async (files: FileList | File[] | null) => {
    if (!files || files.length === 0 || !currentNote) return;
    setIsProcessingImage(true);
    try {
      const savedPaths: string[] = [];
      for (const file of Array.from(files)) {
        try {
          const path = await saveImage(file);
          if (path) savedPaths.push(path);
        } catch (err) {
          console.warn("Failed saving note image", err);
        }
      }
      if (savedPaths.length > 0) {
        setCurrentNote((prev) =>
          prev ? { ...prev, images: [...prev.images, ...savedPaths] } : null,
        );
        playSuccess();
      } else {
        showDialog({
          title: "تعذر إضافة الصورة",
          message: "لم نتمكن من قراءة أو معالجة الصورة المختارة.",
          variant: "danger",
        });
      }
    } finally {
      setIsProcessingImage(false);
    }
  };

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files;
    if (!fileList || fileList.length === 0) return;
    const filesCopy = Array.from(fileList);
    e.target.value = "";
    await processSelectedFiles(filesCopy);
  };

  const handleCameraCapture = async () => {
    if (!currentNote || isProcessingImage) return;
    playClick();
    hapticImpactLight();

    if (Capacitor.isNativePlatform()) {
      try {
        const perm = await checkPermission("camera");
        if (perm !== "granted") {
          await requestPermission("camera");
        }
        const photo = await CapCamera.getPhoto({
          quality: 85,
          allowEditing: false,
          resultType: CameraResultType.DataUrl,
          source: CameraSource.Camera,
          width: 1400,
          correctOrientation: true,
        });
        if (photo.dataUrl) {
          setIsProcessingImage(true);
          try {
            const res = await fetch(photo.dataUrl);
            const blob = await res.blob();
            const file = new File([blob], `note_cam_${Date.now()}.jpg`, {
              type: blob.type || "image/jpeg",
            });
            const savedPath = await saveImage(file);
            setCurrentNote((prev) =>
              prev ? { ...prev, images: [...prev.images, savedPath] } : null,
            );
            playSuccess();
          } finally {
            setIsProcessingImage(false);
          }
        }
        return;
      } catch (err: any) {
        const msg = String(err?.message || "").toLowerCase();
        if (msg.includes("cancel")) return;
        // Fallback to web input capture below
      }
    }

    cameraFallbackInputRef.current?.click();
  };

  const handleOpenGalleryPicker = async () => {
    if (Capacitor.isNativePlatform()) {
      try {
        const perm = await checkPermission("media_photos");
        if (perm !== "granted") {
          await requestPermission("media_photos");
        }
      } catch {}
    }
    fileInputRef.current?.click();
  };

  const confirmDelete = (noteId: string) => {
    onDeleteNote(noteId);
    void clearAlertCooldownsForTarget("note", noteId).then(() =>
      syncAllScheduledNotifications(),
    );
    if (view === "edit") closeEditorDirectly();
  };

  const handleDeleteRequest = (noteId: string) => {
    showDialog({
      title: "حذف ملاحظة",
      message: "هل أنت متأكد؟ لا يمكن التراجع عن هذا الإجراء.",
      variant: "danger",
      onConfirm: () => confirmDelete(noteId),
    });
  };

  const togglePin = () => {
    if (!currentNote) return;
    playClick();
    hapticImpactLight();
    setCurrentNote({ ...currentNote, isPinned: !currentNote.isPinned });
  };

  const toggleChecklist = () => {
    if (!currentNote) return;
    playClick();
    hapticImpactLight();
    if (currentNote.isChecklist) {
      const text =
        currentNote.checklistItems
          ?.map((i) => `${i.isChecked ? "✓ " : ""}${i.text}`)
          .join("\n") || "";
      setCurrentNote({
        ...currentNote,
        isChecklist: false,
        content: text,
        checklistItems: [],
      });
      setNewChecklistText("");
    } else {
      const items = currentNote.content
        .split("\n")
        .filter((l) => l.trim())
        .map((l) => ({
          id: `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          text: l.replace(/^[✓☑•-]\s*/, ""),
          isChecked: l.trim().startsWith("✓") || l.trim().startsWith("☑"),
        }));
      setCurrentNote({
        ...currentNote,
        isChecklist: true,
        checklistItems: items,
        content: "",
      });
      setNewChecklistText("");
    }
  };

  const handleCheckItem = (idx: number) => {
    if (!currentNote?.checklistItems) return;
    playClick();
    hapticSelectionChanged();
    const newItems = currentNote.checklistItems.map((item, i) =>
      i === idx ? { ...item, isChecked: !item.isChecked } : item,
    );
    setCurrentNote({ ...currentNote, checklistItems: newItems });
  };

  const handleAddCheckItem = (text: string) => {
    if (!currentNote) return;
    const clean = text.trim();
    if (!clean) return;
    playClick();
    const newItem: ChecklistItem = {
      id: `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      text: clean,
      isChecked: false,
    };
    setCurrentNote((prev) =>
      prev
        ? {
            ...prev,
            checklistItems: [...(prev.checklistItems || []), newItem],
          }
        : null,
    );
    setNewChecklistText("");
    setTimeout(() => newCheckInputRef.current?.focus(), 20);
  };

  const handleInsertCheckItemAfter = (afterIndex: number) => {
    if (!currentNote) return;
    const newItem: ChecklistItem = {
      id: `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      text: "",
      isChecked: false,
    };
    setCurrentNote((prev) => {
      if (!prev) return null;
      const items = [...(prev.checklistItems || [])];
      items.splice(afterIndex + 1, 0, newItem);
      return { ...prev, checklistItems: items };
    });
    setTimeout(() => {
      checklistInputRefs.current[afterIndex + 1]?.focus();
    }, 20);
  };

  const handleClearCompletedChecklist = () => {
    if (!currentNote?.checklistItems?.length) return;
    playClick();
    setCurrentNote((prev) =>
      prev
        ? {
            ...prev,
            checklistItems: (prev.checklistItems || []).filter((i) => !i.isChecked),
          }
        : null,
    );
  };

  // Audio recording
  const stopRecording = useCallback(() => {
    try {
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive") {
        mediaRecorderRef.current.stop();
      }
    } catch {
      // ignore
    }
    setIsRecording(false);
    if (recordingIntervalRef.current) {
      clearInterval(recordingIntervalRef.current);
      recordingIntervalRef.current = null;
    }
  }, []);

  const startRecording = async () => {
    if (isRecording) {
      stopRecording();
      return;
    }

    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      showDialog({
        title: "غير مدعوم",
        message: "التسجيل الصوتي غير مدعوم على هذا الجهاز أو المتصفح.",
        variant: "info",
      });
      return;
    }

    try {
      if (Capacitor.isNativePlatform()) {
        const micPerm = await checkPermission("microphone");
        if (micPerm !== "granted") {
          await requestPermission("microphone");
        }
      }
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;

      const preferredMime =
        typeof MediaRecorder.isTypeSupported === "function"
          ? [
              "audio/webm;codecs=opus",
              "audio/webm",
              "audio/mp4",
              "audio/ogg",
            ].find((m) => MediaRecorder.isTypeSupported(m))
          : undefined;

      const recorder = preferredMime
        ? new MediaRecorder(stream, { mimeType: preferredMime })
        : new MediaRecorder(stream);

      const chunks: Blob[] = [];
      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) chunks.push(e.data);
      };
      recorder.onstop = () => {
        const blobType = recorder.mimeType || preferredMime || "audio/webm";
        const blob = new Blob(chunks, { type: blobType });
        if (blob.size > 0) {
          const reader = new FileReader();
          reader.readAsDataURL(blob);
          reader.onloadend = () => {
            if (typeof reader.result === "string") {
              setCurrentNote((prev) =>
                prev
                  ? {
                      ...prev,
                      audioRecordings: [
                        ...(prev.audioRecordings || []),
                        reader.result as string,
                      ],
                    }
                  : null,
              );
            }
          };
        }
        stream.getTracks().forEach((t) => t.stop());
        if (mediaStreamRef.current === stream) {
          mediaStreamRef.current = null;
        }
        mediaRecorderRef.current = null;
      };

      recorder.start();
      mediaRecorderRef.current = recorder;
      setIsRecording(true);
      setRecordingTime(0);
      if (recordingIntervalRef.current) clearInterval(recordingIntervalRef.current);
      recordingIntervalRef.current = setInterval(() => {
        setRecordingTime((prev) => prev + 1);
      }, 1000);
    } catch {
      showDialog({
        title: "صلاحية الميكروفون",
        message: "تعذر الوصول للميكروفون. يرجى منح إذن الميكروفون من إعدادات التطبيق أو المتصفح.",
        variant: "danger",
      });
    }
  };

  const togglePlayAudio = (index: number) => {
    const audio = audioRefs.current[index];
    if (!audio) return;
    if (playingAudioIndex === index) {
      audio.pause();
      setPlayingAudioIndex(null);
    } else {
      audioRefs.current.forEach((a, i) => {
        if (i !== index) a?.pause();
      });
      audio.play().catch(() => {});
      setPlayingAudioIndex(index);
    }
  };

  const handleSketchSave = (imagePath: string) => {
    if (!currentNote) return;
    setCurrentNote((prev) => {
      if (!prev) return null;
      if (editingSketchIndex !== null && prev.images[editingSketchIndex]) {
        const nextImages = [...prev.images];
        nextImages[editingSketchIndex] = imagePath;
        return { ...prev, images: nextImages };
      }
      return { ...prev, images: [...prev.images, imagePath] };
    });
    setEditingSketchIndex(null);
  };

  const handleAddTag = (overrideText?: string) => {
    const raw = (overrideText !== undefined ? overrideText : tagInput)
      .replace(/^#+/, "")
      .replace(/,/g, "")
      .trim();
    if (raw && currentNote) {
      const existing = currentNote.tags || [];
      if (!existing.includes(raw)) {
        setCurrentNote({ ...currentNote, tags: [...existing, raw] });
      }
      if (overrideText === undefined) setTagInput("");
    }
  };

  // Reminder Presets & Picker
  const setReminderPreset = (
    preset: "1h" | "tonight" | "tomorrow_9" | "next_week" | "clear",
  ) => {
    if (!currentNote) return;
    playClick();
    hapticSelectionChanged();
    if (preset === "clear") {
      setCurrentNote({ ...currentNote, reminderDate: "" });
      setShowReminderPicker(false);
      return;
    }
    const target = new Date();
    if (preset === "1h") {
      target.setHours(target.getHours() + 1);
    } else if (preset === "tonight") {
      target.setHours(20, 0, 0, 0);
      if (target.getTime() <= Date.now()) {
        target.setDate(target.getDate() + 1);
      }
    } else if (preset === "tomorrow_9") {
      target.setDate(target.getDate() + 1);
      target.setHours(9, 0, 0, 0);
    } else if (preset === "next_week") {
      target.setDate(target.getDate() + 7);
      target.setHours(10, 0, 0, 0);
    }
    target.setSeconds(0, 0);
    setCurrentNote({ ...currentNote, reminderDate: target.toISOString() });
  };

  const handleDateChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value;
    if (val && currentNote) {
      const dateObj = new Date(val);
      if (!isNaN(dateObj.getTime())) {
        setCurrentNote({ ...currentNote, reminderDate: dateObj.toISOString() });
      }
    } else if (currentNote) {
      setCurrentNote({ ...currentNote, reminderDate: "" });
    }
  };

  // Print HTML Generator
  const handlePrint = async (noteToPrint: Note | null = currentNote) => {
    if (!noteToPrint) return;
    const safeTitle = escapeHtml(noteToPrint.title || "ملاحظة بدون عنوان");
    const safeContent = escapeHtml(noteToPrint.content || "");
    const safeTagsHtml =
      noteToPrint.tags && noteToPrint.tags.length > 0
        ? `<div class="tags">${noteToPrint.tags
            .map((tag) => `<span class="tag">#${escapeHtml(tag)}</span>`)
            .join(" ")}</div>`
        : "";
    const checklistHtml = noteToPrint.isChecklist
      ? (noteToPrint.checklistItems || [])
          .map(
            (i) =>
              `<div class="check-row">${i.isChecked ? "☑" : "☐"} ${escapeHtml(i.text)}</div>`,
          )
          .join("")
      : "";
    const imagesHtml = (noteToPrint.images || [])
      .map(
        (img) =>
          `<img src="${escapeHtml(img)}" style="max-width:100%; margin: 10px 0; border-radius: 8px;" alt="attachment" />`,
      )
      .join("");
    const appSettings = useAppStore.getState().settings;
    const blackLogo = await convertLogoToBlackDataUrl(
      appSettings?.logo || "./logo.png",
    );
    const safeDate = noteToPrint.createdAt
      ? escapeHtml(new Date(noteToPrint.createdAt).toLocaleString("ar-EG"))
      : "";
    const reminderLine =
      noteToPrint.reminderDate && !isNaN(new Date(noteToPrint.reminderDate).getTime())
        ? `<div style="margin-top:4px;font-size:12px;color:#b45309;font-weight:bold;">تذكير: ${escapeHtml(new Date(noteToPrint.reminderDate).toLocaleString("ar-EG"))}</div>`
        : "";
    const htmlContent = `<!DOCTYPE html><html lang="ar" dir="rtl"><head><meta charset="UTF-8"><title>${safeTitle}</title><style>html, body { font-family: 'Cairo', 'Tahoma', system-ui, -apple-system, sans-serif; padding: 20px; background: #fff; color: #0f172a; height: auto; overflow: visible !important; margin: 0; } *, p, span, div, h1 { overflow: visible !important; text-overflow: clip !important; } @media print { html, body, * { overflow: visible !important; text-overflow: clip !important; } } h1 { margin: 0; line-height: 1.25; } .meta { color: #64748b; font-size: 12px; margin-bottom: 20px; } .tags { margin: 8px 0 14px; display: flex; flex-wrap: wrap; gap: 6px; } .tag { background: #f1f5f9; border: 1px solid #cbd5e1; border-radius: 999px; padding: 2px 8px; font-size: 11px; font-weight: bold; } .content { white-space: pre-wrap; font-size: 14px; line-height: 1.6; } .checklist { margin-top: 10px; } .check-row { margin-bottom: 6px; font-size: 14px; line-height: 1.4; } .images { margin-top: 20px; text-align: center; } </style></head><body><div style="display: flex; justify-content: space-between; align-items: center; border-bottom: 2px solid #eee; padding-bottom: 10px; margin-bottom: 15px;"><div><h1 style="font-size: 20px;">${safeTitle}</h1><div class="meta" style="margin-bottom: 0; margin-top: 4px;">تاريخ الإنشاء: ${safeDate}</div>${reminderLine}</div>${blackLogo ? `<img src="${blackLogo}" class="logo" style="width: 56px; height: 56px; object-fit: contain; background: transparent;" alt="Logo" />` : ""}</div>${safeTagsHtml}${!noteToPrint.isChecklist ? `<div class="content">${safeContent}</div>` : ""}<div class="checklist">${checklistHtml}</div><div class="images">${imagesHtml}</div></body></html>`;
    setPrintContent(htmlContent);
    setPrintTitle(
      noteToPrint.title?.trim()
        ? `طباعة ملاحظة - ${noteToPrint.title.trim()}`
        : "طباعة ملاحظة",
    );
    setShowPrintPreview(true);
  };

  // Image Download, Share & Delete
  const handleDownloadImage = async (src: string) => {
    const fileName = `note_img_${Date.now()}.jpg`;
    if (Capacitor.isNativePlatform()) {
      try {
        await Filesystem.requestPermissions();
        const base64Data = src.includes(",") ? src.split(",")[1] : src;
        await Filesystem.writeFile({
          path: `Andrew_Media/${fileName}`,
          data: base64Data,
          directory: Directory.Documents,
          recursive: true,
        });
        showDialog({
          title: "تم الحفظ",
          message: "تم حفظ الصورة بنجاح",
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
        const base64Data = src.includes(",") ? src.split(",")[1] : src;
        const result = await Filesystem.writeFile({
          path: `share_${Date.now()}.jpg`,
          data: base64Data,
          directory: Directory.Cache,
        });
        await Share.share({ title: "مشاركة صورة", url: result.uri });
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
        let shared = false;
        if (navigator.share) {
          try {
            const res = await fetch(src);
            const blob = await res.blob();
            const file = new File([blob], "share.jpg", { type: "image/jpeg" });
            if (navigator.canShare ? navigator.canShare({ files: [file] }) : true) {
              await navigator.share({ files: [file] });
              shared = true;
            }
          } catch (shareErr: any) {
            if (
              shareErr.name === "AbortError" ||
              shareErr.message?.includes("canceled") ||
              shareErr.message?.includes("Share canceled")
            ) {
              return;
            }
          }
        }
        if (!shared) {
          const a = document.createElement("a");
          a.href = src;
          a.download = "share.jpg";
          a.target = "_blank";
          document.body.appendChild(a);
          a.click();
          document.body.removeChild(a);
        }
      } catch {}
    }
  };

  const handleDeleteImage = (index: number) => {
    if (!currentNote) return;
    playClick();
    const newImages = currentNote.images.filter((_, i) => i !== index);
    setCurrentNote({ ...currentNote, images: newImages });
    if (newImages.length === 0) {
      setPreviewImageIndex(null);
    } else if (previewImageIndex !== null && index >= newImages.length) {
      setPreviewImageIndex(newImages.length - 1);
    }
  };

  const handleConvertConfirm = () => {
    if (!onConvertToOrder) return;
    if (convertNoteId === "CURRENT_EDIT_DRAFT") {
      const built = buildFinalNote();
      if (built) onConvertToOrder(built);
      setConvertNoteId(null);
      return;
    }
    if (convertNoteId) {
      const note = notes.find((n) => n.id === convertNoteId);
      if (note) onConvertToOrder(note);
      setConvertNoteId(null);
    }
  };

  const confirmCompleteReminder = () => {
    if (!completeReminderId) return;
    const note = notes.find((n) => n.id === completeReminderId);
    if (note) {
      onSaveNote({
        ...note,
        reminderDate: "",
        lastModified: new Date().toISOString(),
      });
      playSuccess();
      hapticNotificationSuccess();
      void clearAlertCooldownsForTarget("note", note.id).then(() =>
        syncAllScheduledNotifications(),
      );
    }
    setCompleteReminderId(null);
  };

  const visibleNotes = useMemo(() => {
    const nowMs = Date.now();
    const getPriority = (n: Note) => {
      if (!n.reminderDate) return 3;
      const dueMs = new Date(n.reminderDate).getTime();
      if (isNaN(dueMs)) return 3;
      return dueMs < nowMs ? 1 : 2;
    };
    return notes
      .filter((n) => !n.isDeleted)
      .sort((a, b) => {
        if (Boolean(a.isPinned) !== Boolean(b.isPinned)) {
          return a.isPinned ? -1 : 1;
        }
        const pA = getPriority(a);
        const pB = getPriority(b);
        if (pA !== pB) return pA - pB;
        if (pA === 1 || pA === 2) {
          return (
            new Date(a.reminderDate).getTime() -
            new Date(b.reminderDate).getTime()
          );
        }
        const tA = new Date(a.lastModified || a.createdAt).getTime() || 0;
        const tB = new Date(b.lastModified || b.createdAt).getTime() || 0;
        return tB - tA;
      });
  }, [notes]);

  const availableTags = useMemo(() => {
    const tagSet = new Set<string>();
    visibleNotes.forEach((n) => {
      n.tags?.forEach((t) => {
        if (t.trim()) tagSet.add(t.trim());
      });
    });
    return Array.from(tagSet);
  }, [visibleNotes]);

  const filteredNotes = useMemo(() => {
    const q = search.trim().toLowerCase();
    return visibleNotes.filter((n) => {
      if (filterType === "pinned" && !n.isPinned) return false;
      if (filterType === "reminder" && !n.reminderDate) return false;
      if (filterType === "checklist" && !n.isChecklist) return false;
      if (selectedTag && !(n.tags || []).includes(selectedTag)) return false;
      if (!q) return true;
      const matchTitle = (n.title || "").toLowerCase().includes(q);
      const matchContent = (n.content || "").toLowerCase().includes(q);
      const matchTags = (n.tags || []).some((t) => t.toLowerCase().includes(q));
      const matchChecklist = (n.checklistItems || []).some((ci) =>
        (ci.text || "").toLowerCase().includes(q),
      );
      return matchTitle || matchContent || matchTags || matchChecklist;
    });
  }, [visibleNotes, filterType, selectedTag, search]);

  const pinnedCount = useMemo(
    () => visibleNotes.filter((n) => n.isPinned).length,
    [visibleNotes],
  );

  const checklistStats = useMemo(() => {
    const items = currentNote?.checklistItems || [];
    const total = items.filter((i) => i.text.trim()).length;
    const done = items.filter((i) => i.text.trim() && i.isChecked).length;
    return {
      total,
      done,
      pct: total > 0 ? Math.round((done / total) * 100) : 0,
    };
  }, [currentNote?.checklistItems]);

  if (!isOpen) return null;

  const activeColorConfig =
    COLORS.find((c) => c.id === currentNote?.color) || COLORS[0];
  const hasReminder = Boolean(
    currentNote?.reminderDate &&
      !isNaN(new Date(currentNote.reminderDate).getTime()),
  );

  return (
    <div className="fixed inset-0 bg-slate-950/75 backdrop-blur-sm flex items-center justify-center z-[80] md:p-4 lg:p-6 animate-fade-in">
      <div className="bg-slate-50 dark:bg-slate-950 w-full h-full md:h-[90vh] md:max-w-6xl md:rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-800 overflow-hidden flex flex-col relative">
        {/* Unified Dark Header */}
        <header className="bg-slate-900 px-3.5 sm:px-5 py-3.5 pt-[calc(0.9rem+env(safe-area-inset-top))] md:pt-4 flex justify-between items-center gap-2 text-white shrink-0 shadow-md z-20">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            {view === "edit" && (
              <button
                type="button"
                onClick={handleRequestCancelEdit}
                aria-label="العودة لقائمة الملاحظات"
                className="min-w-[44px] min-h-[44px] hover:bg-white/10 p-2 rounded-full transition text-slate-300 hover:text-white flex items-center justify-center shrink-0"
              >
                <ArrowRight className="w-5 h-5" />
              </button>
            )}
            <div className="bg-slate-800 p-2 rounded-xl text-amber-500 shrink-0">
              <StickyNote className="w-5 h-5 sm:w-6 sm:h-6" />
            </div>
            <div className="min-w-0">
              <h2 className="font-bold text-base sm:text-lg truncate">
                {view === "list"
                  ? "الملاحظات والمهام"
                  : currentNote?.title?.trim() ||
                    (isCreatingNew ? "إنشاء ملاحظة جديدة" : "تعديل الملاحظة")}
              </h2>
              <p className="text-[11px] sm:text-xs text-slate-400 truncate tabular-nums">
                {view === "list"
                  ? `${visibleNotes.length} ملاحظة · ${pinnedCount} مثبتة`
                  : `${currentNote?.isChecklist ? "قائمة مهام" : "ملاحظة نصية"}${isDirty ? " · تعديلات غير محفوظة" : ""}`}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {view === "list" && (
              <button
                type="button"
                onClick={() => handleEdit()}
                className="hidden sm:flex min-h-[40px] px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 font-bold text-xs items-center gap-1.5 transition shadow-sm whitespace-nowrap shrink-0"
              >
                <Plus className="w-4 h-4 shrink-0" />
                <span>إنشاء ملاحظة</span>
              </button>
            )}

            {view === "edit" && currentNote && (
              <>
                <button
                  type="button"
                  onClick={togglePin}
                  aria-label={currentNote.isPinned ? "إلغاء التثبيت" : "تثبيت الملاحظة"}
                  title={currentNote.isPinned ? "إلغاء التثبيت" : "تثبيت الملاحظة"}
                  className={`min-w-[44px] min-h-[44px] p-2 rounded-xl transition flex items-center justify-center ${
                    currentNote.isPinned
                      ? "bg-amber-500/20 text-amber-400"
                      : "hover:bg-white/10 text-slate-300 hover:text-white"
                  }`}
                >
                  <Pin className="w-5 h-5" />
                </button>
                {!isCreatingNew && (
                  <button
                    type="button"
                    onClick={() => handleDeleteRequest(currentNote.id)}
                    aria-label="حذف الملاحظة"
                    title="حذف الملاحظة"
                    className="min-w-[44px] min-h-[44px] p-2 rounded-xl hover:bg-rose-500/20 text-slate-300 hover:text-rose-400 transition flex items-center justify-center"
                  >
                    <Trash2 className="w-5 h-5" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleSave}
                  className="hidden sm:flex min-h-[40px] px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 font-bold text-xs items-center gap-1.5 transition shadow-sm whitespace-nowrap shrink-0"
                >
                  <Save className="w-4 h-4 shrink-0" />
                  <span>حفظ</span>
                </button>
              </>
            )}

            <button
              type="button"
              onClick={() => {
                if (view === "edit" && isDirty && noteHasAnyContent) {
                  handleRequestCancelEdit();
                } else {
                  onClose();
                }
              }}
              aria-label="إغلاق الملاحظات"
              className="min-w-[44px] min-h-[44px] hover:bg-white/10 p-2 rounded-full transition text-slate-300 hover:text-white flex items-center justify-center"
            >
              <X className="w-5 h-5 sm:w-6 sm:h-6" />
            </button>
          </div>
        </header>

        {/* Main Workspace */}
        <div className="flex-1 overflow-hidden relative bg-slate-50 dark:bg-slate-950">
          {/* VIEW: LIST */}
          {view === "list" && (
            <div className="h-full flex flex-col">
              {/* Search & Touch-Scrollable Filters */}
              <div className="px-3 sm:px-4 md:px-6 py-3 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 flex flex-col lg:flex-row lg:items-center gap-2.5 sm:gap-3 shrink-0">
                <div className="flex items-center gap-2 flex-1 lg:max-w-xl">
                  <div className="relative flex-1 min-w-0">
                    <Search className="w-4 h-4 text-slate-400 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      placeholder="بحث في الملاحظات والوسوم والمهام..."
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      className="w-full min-h-[44px] pr-10 pl-9 py-2 bg-slate-100 dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 focus:border-amber-500 focus:ring-2 focus:ring-amber-500/20 outline-none text-sm text-slate-900 dark:text-white font-semibold transition"
                    />
                    {search && (
                      <button
                        type="button"
                        onClick={() => setSearch("")}
                        aria-label="مسح البحث"
                        className="absolute left-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-white p-1.5"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => handleEdit()}
                    className="sm:hidden min-h-[44px] px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 font-bold text-xs flex items-center gap-1.5 shrink-0 shadow-sm active:scale-[0.98]"
                  >
                    <Plus className="w-4 h-4 shrink-0" />
                    <span>جديدة</span>
                  </button>
                </div>

                {visibleNotes.length > 0 && (
                  <div
                    className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5 touch-pan-x overscroll-x-contain select-none cursor-grab active:cursor-grabbing"
                    onMouseDown={(e) => {
                      const el = e.currentTarget;
                      el.dataset.dragging = "true";
                      el.dataset.startX = String(e.clientX);
                      el.dataset.scrollLeft = String(el.scrollLeft);
                    }}
                    onMouseMove={(e) => {
                      const el = e.currentTarget;
                      if (el.dataset.dragging !== "true") return;
                      e.preventDefault();
                      const walk = (e.clientX - Number(el.dataset.startX || 0)) * 1.5;
                      el.scrollLeft = Number(el.dataset.scrollLeft || 0) - walk;
                    }}
                    onMouseUp={(e) => {
                      e.currentTarget.dataset.dragging = "false";
                    }}
                    onMouseLeave={(e) => {
                      e.currentTarget.dataset.dragging = "false";
                    }}
                  >
                    {[
                      { id: "all", label: `الكل (${visibleNotes.length})` },
                      { id: "pinned", label: `مثبتة (${pinnedCount})` },
                      {
                        id: "reminder",
                        label: `تذكيرات (${visibleNotes.filter((n) => Boolean(n.reminderDate)).length})`,
                      },
                      {
                        id: "checklist",
                        label: `قوائم مهام (${visibleNotes.filter((n) => Boolean(n.isChecklist)).length})`,
                      },
                    ].map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => {
                          playClick();
                          hapticSelectionChanged();
                          setFilterType(f.id as any);
                        }}
                        className={`min-h-[38px] px-3.5 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap shrink-0 transition border tabular-nums ${
                          filterType === f.id
                            ? "bg-amber-500 text-white border-amber-500 shadow-sm"
                            : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-200 dark:hover:bg-slate-700"
                        }`}
                      >
                        {f.label}
                      </button>
                    ))}
                    {availableTags.map((tag) => (
                      <button
                        key={tag}
                        type="button"
                        onClick={() => {
                          playClick();
                          hapticSelectionChanged();
                          setSelectedTag((prev) => (prev === tag ? null : tag));
                        }}
                        className={`min-h-[38px] px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap shrink-0 transition border ${
                          selectedTag === tag
                            ? "bg-slate-900 dark:bg-white text-white dark:text-slate-900 border-slate-900 dark:border-white"
                            : "bg-amber-50/70 dark:bg-amber-900/20 text-amber-700 dark:text-amber-300 border-amber-200/70 dark:border-amber-800/40"
                        }`}
                      >
                        #{tag}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Notes Grid */}
              <div className="flex-1 overflow-y-auto p-3 sm:p-4 md:p-6 pb-[calc(5.5rem+env(safe-area-inset-bottom))] custom-scrollbar touch-pan-y overscroll-contain">
                {visibleNotes.length === 0 ? (
                  <div className="flex flex-col items-center justify-center h-full min-h-[320px] text-center max-w-sm mx-auto animate-fade-in">
                    <div className="w-20 h-20 bg-amber-500/10 border border-amber-500/20 rounded-3xl flex items-center justify-center mb-5 text-amber-600 dark:text-amber-400">
                      <Lightbulb size={40} strokeWidth={1.6} />
                    </div>
                    <h3 className="font-black text-lg mb-2 text-slate-800 dark:text-slate-100">
                      مساحتك جاهزة للتدوين
                    </h3>
                    <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 leading-relaxed mb-6">
                      دوّن أفكار الموديلات، قوائم المشتريات، التذكيرات الصوتية، والرسومات السريعة في مكان واحد.
                    </p>
                    <button
                      type="button"
                      onClick={() => handleEdit()}
                      className="min-h-[48px] px-6 py-3 rounded-2xl bg-amber-500 hover:bg-amber-600 text-slate-950 font-bold text-sm flex items-center gap-2 shadow-lg shadow-amber-500/25 transition active:scale-[0.98]"
                    >
                      <Plus className="w-5 h-5" />
                      <span>إنشاء أول ملاحظة</span>
                    </button>
                  </div>
                ) : filteredNotes.length === 0 ? (
                  <div className="flex flex-col items-center justify-center h-full min-h-[280px] text-center animate-fade-in">
                    <div className="w-16 h-16 bg-slate-200 dark:bg-slate-800 rounded-2xl flex items-center justify-center mb-4 text-slate-400">
                      <Search size={30} />
                    </div>
                    <h3 className="font-bold text-base mb-2 text-slate-700 dark:text-slate-200">
                      لا توجد ملاحظات مطابقة
                    </h3>
                    <button
                      type="button"
                      onClick={() => {
                        setSearch("");
                        setFilterType("all");
                        setSelectedTag(null);
                      }}
                      className="mt-2 min-h-[40px] px-4 py-2 rounded-xl bg-amber-500 text-slate-950 text-xs font-bold hover:bg-amber-600 transition"
                    >
                      إعادة ضبط الفلتر
                    </button>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3.5 sm:gap-4 items-stretch">
                    {filteredNotes.map((note) => {
                      const cardPalette =
                        COLORS.find((c) => c.id === note.color) || COLORS[0];
                      const validReminder =
                        note.reminderDate &&
                        !isNaN(new Date(note.reminderDate).getTime());
                      const isOverdue =
                        validReminder &&
                        new Date(note.reminderDate).getTime() < Date.now();
                      const noteDateLabel = new Date(
                        note.lastModified || note.createdAt,
                      ).toLocaleDateString("ar-EG", {
                        month: "short",
                        day: "numeric",
                      });

                      return (
                        <article
                          key={note.id}
                          onClick={() => handleEdit(note)}
                          className={`group rounded-2xl cursor-pointer transition-all duration-200 hover:shadow-lg border hover:border-amber-500/80 ${cardPalette.cardClass} ${
                            note.isPinned ? "ring-1 ring-amber-500/60" : ""
                          } flex flex-col justify-between overflow-hidden`}
                        >
                          <div className="p-4 flex-1 flex flex-col gap-2">
                            {/* Clean Unboxed Status Kicker */}
                            {(note.isPinned || validReminder) && (
                              <div className="flex items-center justify-between gap-2 text-[11px] font-bold">
                                <div className="flex items-center gap-1.5 text-slate-500 dark:text-slate-400 truncate">
                                  {note.isPinned && (
                                    <span className="text-amber-600 dark:text-amber-400 inline-flex items-center gap-1">
                                      <Pin className="w-3 h-3" /> مثبتة
                                    </span>
                                  )}
                                  {note.isPinned && validReminder && (
                                    <span aria-hidden="true">·</span>
                                  )}
                                  {validReminder && (
                                    <span
                                      className={`inline-flex items-center gap-1 truncate tabular-nums ${
                                        isOverdue
                                          ? "text-rose-600 dark:text-rose-400"
                                          : "text-emerald-600 dark:text-emerald-400"
                                      }`}
                                    >
                                      <Clock className="w-3 h-3 shrink-0" />
                                      <span>
                                        {new Date(note.reminderDate).toLocaleDateString("ar-EG", {
                                          weekday: "short",
                                          day: "numeric",
                                          month: "short",
                                        })}{" "}
                                        {new Date(note.reminderDate).toLocaleTimeString("ar-EG", {
                                          hour: "2-digit",
                                          minute: "2-digit",
                                        })}
                                      </span>
                                    </span>
                                  )}
                                </div>
                                {validReminder && (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setCompleteReminderId(note.id);
                                    }}
                                    className="text-[11px] font-bold text-rose-600 dark:text-rose-400 hover:underline whitespace-nowrap shrink-0"
                                    title="تأكيد إنجاز التذكير"
                                  >
                                    إتمام
                                  </button>
                                )}
                              </div>
                            )}

                            <h3 className="font-extrabold text-base sm:text-lg text-slate-900 dark:text-slate-100 leading-snug line-clamp-1">
                              {note.title || "ملاحظة بدون عنوان"}
                            </h3>

                            {note.isChecklist ? (
                              <div className="space-y-1.5 flex-1">
                                {note.checklistItems?.slice(0, 4).map((item) => (
                                  <div
                                    key={item.id}
                                    className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 font-medium"
                                  >
                                    <span
                                      className={`w-3.5 h-3.5 rounded border flex items-center justify-center shrink-0 ${
                                        item.isChecked
                                          ? "bg-amber-500 border-amber-500 text-white"
                                          : "border-slate-400 dark:border-slate-600"
                                      }`}
                                    >
                                      {item.isChecked && <Check className="w-2.5 h-2.5" />}
                                    </span>
                                    <span
                                      className={`truncate ${
                                        item.isChecked ? "line-through opacity-55" : ""
                                      }`}
                                    >
                                      {item.text}
                                    </span>
                                  </div>
                                ))}
                                {(note.checklistItems?.length || 0) > 4 && (
                                  <p className="text-[11px] text-amber-600 dark:text-amber-400 font-bold tabular-nums pt-0.5">
                                    +{note.checklistItems!.length - 4} عناصر أخرى
                                  </p>
                                )}
                              </div>
                            ) : (
                              <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 line-clamp-3 leading-relaxed whitespace-pre-wrap flex-1">
                                {note.content || (note.images.length > 0 ? "ملاحظة مصورة" : "—")}
                              </p>
                            )}

                            {/* Thumbnail preview strip */}
                            {note.images.length > 0 && (
                              <div className="flex items-center gap-1.5 pt-1">
                                {note.images.slice(0, 3).map((img, i) => (
                                  <div
                                    key={i}
                                    className="w-12 h-12 rounded-lg overflow-hidden border border-black/10 dark:border-white/10 bg-slate-100 dark:bg-slate-800 shrink-0"
                                  >
                                    <img
                                      src={img}
                                      alt="مرفق"
                                      className="w-full h-full object-cover"
                                    />
                                  </div>
                                ))}
                                {note.images.length > 3 && (
                                  <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 tabular-nums px-1.5">
                                    +{note.images.length - 3}
                                  </span>
                                )}
                              </div>
                            )}

                            {note.tags && note.tags.length > 0 && (
                              <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400 truncate">
                                {note.tags.slice(0, 3).map((t) => `#${t}`).join(" · ")}
                              </div>
                            )}
                          </div>

                          {/* Card Footer */}
                          <div className="px-3.5 py-2.5 flex items-center justify-between border-t border-black/5 dark:border-white/10 bg-white/50 dark:bg-slate-900/50">
                            <div className="flex items-center gap-2 text-[11px] text-slate-400 tabular-nums">
                              <span>{noteDateLabel}</span>
                              {note.images.length > 0 && (
                                <span className="inline-flex items-center gap-0.5 text-amber-600 dark:text-amber-400 font-bold">
                                  <ImageIcon className="w-3.5 h-3.5" />
                                  {note.images.length}
                                </span>
                              )}
                              {(note.audioRecordings?.length || 0) > 0 && (
                                <span className="inline-flex items-center gap-0.5 text-emerald-600 dark:text-emerald-400 font-bold">
                                  <Volume2 className="w-3.5 h-3.5" />
                                  {note.audioRecordings!.length}
                                </span>
                              )}
                            </div>

                            <div className="flex items-center gap-1 text-slate-400">
                              {onConvertToOrder && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setConvertNoteId(note.id);
                                  }}
                                  className="min-w-[34px] min-h-[34px] rounded-lg hover:bg-blue-500/10 hover:text-blue-600 dark:hover:text-blue-400 flex items-center justify-center transition"
                                  title="نقل البيانات لطلب"
                                >
                                  <FileInput className="w-4 h-4" />
                                </button>
                              )}

                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  playClick();
                                  hapticImpactLight();
                                  onSaveNote({
                                    ...note,
                                    isPinned: !note.isPinned,
                                    lastModified: new Date().toISOString(),
                                  });
                                }}
                                className={`min-w-[34px] min-h-[34px] rounded-lg hover:bg-amber-500/10 hover:text-amber-500 flex items-center justify-center transition ${
                                  note.isPinned ? "text-amber-500" : ""
                                }`}
                                title={note.isPinned ? "إلغاء التثبيت" : "تثبيت"}
                              >
                                <Pin className="w-4 h-4" />
                              </button>

                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  void handlePrint(note);
                                }}
                                className="min-w-[34px] min-h-[34px] rounded-lg hover:bg-sky-500/10 hover:text-sky-500 flex items-center justify-center transition"
                                title={
                                  settings?.skipPreviewForBarcodeAndThermal
                                    ? "طباعة"
                                    : "معاينة الطباعة"
                                }
                              >
                                <Printer className="w-4 h-4" />
                              </button>

                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleDeleteRequest(note.id);
                                }}
                                className="min-w-[34px] min-h-[34px] rounded-lg hover:bg-rose-500/10 hover:text-rose-500 flex items-center justify-center transition"
                                title="حذف"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Mobile Floating Create Button */}
              <button
                type="button"
                onClick={() => handleEdit()}
                aria-label="إنشاء ملاحظة جديدة"
                className="sm:hidden absolute bottom-[calc(1.25rem+env(safe-area-inset-bottom))] left-5 w-14 h-14 bg-amber-500 hover:bg-amber-600 text-slate-950 rounded-2xl shadow-xl shadow-amber-500/35 flex items-center justify-center transition-transform active:scale-95 z-30 ring-4 ring-white dark:ring-slate-900"
              >
                <Plus className="w-7 h-7" />
              </button>
            </div>
          )}

          {/* VIEW: CREATE / EDIT */}
          {view === "edit" && currentNote && (
            <div
              className={`h-full flex flex-col ${activeColorConfig.editBgClass} transition-colors duration-200`}
            >
              {/* Hidden File & Camera Inputs */}
              <input
                type="file"
                ref={fileInputRef}
                className="hidden"
                accept="image/*"
                multiple
                onChange={handleImageUpload}
              />
              <input
                type="file"
                ref={cameraFallbackInputRef}
                className="hidden"
                accept="image/*"
                capture="environment"
                onChange={handleImageUpload}
              />

              {/* Rich Editor Action Toolbar */}
              <div className="px-2.5 sm:px-4 py-2 border-b border-black/5 dark:border-white/10 bg-white/80 dark:bg-slate-900/80 backdrop-blur-md shrink-0 relative z-20 flex items-center gap-1.5 overflow-x-auto no-scrollbar touch-pan-x">
                <button
                  type="button"
                  onClick={toggleDictation}
                  className={`min-h-[42px] px-3 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition ${
                    isDictating
                      ? "bg-rose-500 text-white animate-pulse shadow-sm"
                      : "hover:bg-black/5 dark:hover:bg-white/10 text-slate-700 dark:text-slate-200"
                  }`}
                  title="كتابة بالصوت (إملاء)"
                >
                  {isDictating ? (
                    <MicOff className="w-4 h-4 shrink-0" />
                  ) : (
                    <Sparkles className="w-4 h-4 shrink-0 text-amber-500" />
                  )}
                  <span>{isDictating ? "إيقاف الإملاء" : "إملاء صوتي"}</span>
                </button>

                <button
                  type="button"
                  onClick={startRecording}
                  className={`min-h-[42px] px-3 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition ${
                    isRecording
                      ? "bg-rose-600 text-white animate-pulse"
                      : "hover:bg-black/5 dark:hover:bg-white/10 text-slate-700 dark:text-slate-200"
                  }`}
                  title="تسجيل صوتي"
                >
                  <Mic className="w-4 h-4 shrink-0" />
                  <span className="hidden md:inline">تسجيل صوتي</span>
                </button>

                <button
                  type="button"
                  onClick={handleCameraCapture}
                  disabled={isProcessingImage}
                  className="min-h-[42px] px-3 py-2 hover:bg-black/5 dark:hover:bg-white/10 rounded-xl text-xs font-bold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition text-slate-700 dark:text-slate-200 disabled:opacity-50"
                  title="التقاط صورة بالكاميرا"
                >
                  <Camera className="w-4 h-4 shrink-0" />
                  <span className="hidden md:inline">كاميرا</span>
                </button>

                <button
                  type="button"
                  onClick={handleOpenGalleryPicker}
                  disabled={isProcessingImage}
                  className="min-h-[42px] px-3 py-2 hover:bg-black/5 dark:hover:bg-white/10 rounded-xl text-xs font-bold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition text-slate-700 dark:text-slate-200 disabled:opacity-50"
                  title="إضافة صور من الجهاز"
                >
                  {isProcessingImage ? (
                    <Loader2 className="w-4 h-4 shrink-0 animate-spin text-amber-500" />
                  ) : (
                    <ImageIcon className="w-4 h-4 shrink-0" />
                  )}
                  <span className="hidden md:inline">صور</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    playClick();
                    setEditingSketchIndex(null);
                    setShowSketchpad(true);
                  }}
                  className="min-h-[42px] px-3 py-2 hover:bg-black/5 dark:hover:bg-white/10 rounded-xl text-xs font-bold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition text-slate-700 dark:text-slate-200"
                  title="لوحة رسم حر"
                >
                  <PenTool className="w-4 h-4 shrink-0" />
                  <span className="hidden md:inline">رسم</span>
                </button>

                <button
                  type="button"
                  onClick={toggleChecklist}
                  className={`min-h-[42px] px-3 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition ${
                    currentNote.isChecklist
                      ? "text-amber-700 dark:text-amber-300 bg-amber-500/15 border border-amber-500/30"
                      : "text-slate-700 dark:text-slate-200 hover:bg-black/5 dark:hover:bg-white/10"
                  }`}
                  title="تحويل إلى قائمة مهام"
                >
                  <ListChecks className="w-4 h-4 shrink-0" />
                  <span className="hidden md:inline">مهام</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    playClick();
                    setShowReminderPicker((v) => !v);
                    setShowColorPicker(false);
                  }}
                  className={`min-h-[42px] px-3 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition ${
                    hasReminder || showReminderPicker
                      ? "text-emerald-700 dark:text-emerald-300 bg-emerald-500/15 border border-emerald-500/30"
                      : "text-slate-700 dark:text-slate-200 hover:bg-black/5 dark:hover:bg-white/10"
                  }`}
                  title="تعيين تذكير بموعد"
                >
                  <Bell className="w-4 h-4 shrink-0" />
                  <span className="hidden md:inline">تذكير</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    playClick();
                    setShowColorPicker((v) => !v);
                    setShowReminderPicker(false);
                  }}
                  className={`min-h-[42px] px-3 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition ${
                    showColorPicker
                      ? "bg-slate-200 dark:bg-slate-800 text-slate-900 dark:text-white"
                      : "hover:bg-black/5 dark:hover:bg-white/10 text-slate-700 dark:text-slate-200"
                  }`}
                  title="لون البطاقة"
                >
                  <Palette className="w-4 h-4 shrink-0" />
                  <span className="hidden lg:inline">اللون</span>
                </button>

                <button
                  type="button"
                  onClick={() => void handlePrint(currentNote)}
                  className="min-h-[42px] px-3 py-2 hover:bg-black/5 dark:hover:bg-white/10 rounded-xl text-xs font-bold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition text-slate-700 dark:text-slate-200"
                  title="طباعة الملاحظة"
                >
                  <Printer className="w-4 h-4 shrink-0" />
                  <span className="hidden lg:inline">طباعة</span>
                </button>
              </div>

              {/* Bounded Color Swatches Tray (never overflows viewport) */}
              {showColorPicker && (
                <div className="px-3.5 sm:px-6 py-2.5 bg-white/95 dark:bg-slate-900/95 border-b border-slate-200 dark:border-slate-800 flex items-center gap-2.5 overflow-x-auto no-scrollbar shrink-0 animate-fade-in">
                  <span className="text-xs font-bold text-slate-500 dark:text-slate-400 shrink-0">
                    لون الملاحظة:
                  </span>
                  {COLORS.map((c) => {
                    const isSelected = (currentNote.color || "white") === c.id;
                    return (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => {
                          playClick();
                          hapticSelectionChanged();
                          setCurrentNote({ ...currentNote, color: c.id });
                          setShowColorPicker(false);
                        }}
                        title={c.label}
                        aria-label={c.label}
                        className={`w-8 h-8 rounded-full border shrink-0 flex items-center justify-center transition ${c.swatchClass} ${
                          isSelected
                            ? "ring-2 ring-amber-500 ring-offset-2 dark:ring-offset-slate-900 scale-110"
                            : "hover:scale-105"
                        }`}
                      >
                        {isSelected && (
                          <Check className="w-3.5 h-3.5 text-amber-600 dark:text-amber-300" />
                        )}
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Interactive Reminder Drawer (Quick Presets + Reliable Datetime Input) */}
              {showReminderPicker && (
                <div className="px-3.5 sm:px-6 py-3 bg-emerald-50/90 dark:bg-emerald-950/30 border-b border-emerald-200 dark:border-emerald-800/50 space-y-2.5 shrink-0 animate-fade-in">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-bold text-emerald-800 dark:text-emerald-300 flex items-center gap-1.5">
                      <CalendarClock className="w-4 h-4 shrink-0" />
                      ضبط موعد التذكير والتنبيه الخارجي
                    </span>
                    {hasReminder && (
                      <button
                        type="button"
                        onClick={() => setReminderPreset("clear")}
                        className="text-xs font-bold text-rose-600 dark:text-rose-400 hover:underline"
                      >
                        إزالة التذكير
                      </button>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {[
                      { id: "1h", label: "بعد ساعة" },
                      { id: "tonight", label: "اليوم ٨:٠٠ م" },
                      { id: "tomorrow_9", label: "غداً ٩:٠٠ ص" },
                      { id: "next_week", label: "الأسبوع القادم" },
                    ].map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => setReminderPreset(p.id as any)}
                        className="min-h-[36px] px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-emerald-300/70 dark:border-emerald-700/60 text-xs font-bold text-emerald-800 dark:text-emerald-200 hover:bg-emerald-100 dark:hover:bg-emerald-900/40 transition"
                      >
                        {p.label}
                      </button>
                    ))}
                    <input
                      type="datetime-local"
                      value={
                        currentNote.reminderDate
                          ? toLocalDatetimeInput(currentNote.reminderDate)
                          : ""
                      }
                      onChange={handleDateChange}
                      className="min-h-[38px] px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-emerald-300 dark:border-emerald-700 text-xs font-bold text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-emerald-500/30"
                      dir="ltr"
                    />
                  </div>
                </div>
              )}

              {/* Scrollable Editor Surface */}
              <div className="flex-1 overflow-y-auto p-4 sm:p-6 md:p-8 custom-scrollbar touch-pan-y overscroll-contain">
                <div className="max-w-4xl mx-auto space-y-5">
                  {/* Quick Starter Modes (shown cleanly only on empty new note) */}
                  {isCreatingNew && !noteHasAnyContent && (
                    <div className="flex flex-wrap items-center gap-2 pb-2 border-b border-black/5 dark:border-white/10">
                      <span className="text-[11px] font-bold text-slate-400">
                        بدء سريع:
                      </span>
                      <button
                        type="button"
                        onClick={() => applyQuickStarter("checklist")}
                        className="min-h-[34px] px-3 py-1 rounded-xl bg-white/80 dark:bg-slate-900/80 border border-slate-200 dark:border-slate-800 text-xs font-bold text-slate-700 dark:text-slate-200 hover:border-amber-500 flex items-center gap-1.5 transition"
                      >
                        <ListChecks className="w-3.5 h-3.5 text-amber-500" />
                        قائمة مهام
                      </button>
                      <button
                        type="button"
                        onClick={() => applyQuickStarter("reminder")}
                        className="min-h-[34px] px-3 py-1 rounded-xl bg-white/80 dark:bg-slate-900/80 border border-slate-200 dark:border-slate-800 text-xs font-bold text-slate-700 dark:text-slate-200 hover:border-emerald-500 flex items-center gap-1.5 transition"
                      >
                        <Clock className="w-3.5 h-3.5 text-emerald-500" />
                        تذكير بموعد
                      </button>
                      <button
                        type="button"
                        onClick={() => applyQuickStarter("measurements")}
                        className="min-h-[34px] px-3 py-1 rounded-xl bg-white/80 dark:bg-slate-900/80 border border-slate-200 dark:border-slate-800 text-xs font-bold text-slate-700 dark:text-slate-200 hover:border-amber-500 flex items-center gap-1.5 transition"
                      >
                        <Ruler className="w-3.5 h-3.5 text-amber-600" />
                        مقاسات / تعديل
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (!currentNote) return;
                          setCurrentNote({
                            ...currentNote,
                            isChecklist: true,
                            title: "مستلزمات وخامات",
                            tags: ["مشتريات"],
                            checklistItems: [
                              { id: `${Date.now()}_a`, text: "خيوط / أزرار", isChecked: false },
                              { id: `${Date.now()}_b`, text: "بطانة / فازلين", isChecked: false },
                            ],
                          });
                        }}
                        className="min-h-[34px] px-3 py-1 rounded-xl bg-white/80 dark:bg-slate-900/80 border border-slate-200 dark:border-slate-800 text-xs font-bold text-slate-700 dark:text-slate-200 hover:border-amber-500 flex items-center gap-1.5 transition"
                      >
                        <ShoppingBag className="w-3.5 h-3.5 text-sky-500" />
                        قائمة خامات
                      </button>
                    </div>
                  )}

                  {/* Title Input */}
                  <input
                    ref={titleInputRef}
                    type="text"
                    placeholder="عنوان الملاحظة..."
                    value={currentNote.title}
                    onChange={(e) =>
                      setCurrentNote({ ...currentNote, title: e.target.value })
                    }
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        if (currentNote.isChecklist) {
                          newCheckInputRef.current?.focus();
                        } else {
                          contentInputRef.current?.focus();
                        }
                      }
                    }}
                    className="w-full text-2xl sm:text-3xl font-black bg-transparent border-none outline-none placeholder-slate-400 dark:placeholder-slate-600 text-slate-900 dark:text-white leading-tight focus:ring-0"
                  />

                  {/* Live Speech-to-Text Interim Strip */}
                  {isDictating && (
                    <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 flex items-center justify-between gap-2 text-xs font-bold text-amber-800 dark:text-amber-200">
                      <span className="truncate">
                        {interimTranscript
                          ? `جاري الاستماع: "${interimTranscript}"`
                          : "تحدث الآن باللغة العربية لإضافتها تلقائياً..."}
                      </span>
                      <button
                        type="button"
                        onClick={toggleDictation}
                        className="px-2.5 py-1 rounded-lg bg-amber-500 text-slate-950 shrink-0"
                      >
                        إيقاف
                      </button>
                    </div>
                  )}

                  {/* Active Reminder Summary Chip */}
                  {hasReminder && (
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-bold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200/80 dark:border-emerald-800/50 px-3.5 py-2 rounded-xl">
                      <button
                        type="button"
                        onClick={() => setShowReminderPicker(true)}
                        className="flex items-center gap-2 hover:underline text-start"
                      >
                        <Clock className="w-4 h-4 shrink-0" />
                        <span className="tabular-nums">
                          موعد التذكير:{" "}
                          {new Date(currentNote.reminderDate).toLocaleString("ar-EG", {
                            weekday: "long",
                            day: "numeric",
                            month: "short",
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setReminderPreset("clear")}
                        aria-label="إزالة التذكير"
                        className="p-1 rounded-lg hover:bg-rose-500/10 text-slate-500 hover:text-rose-500 transition"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  )}

                  {/* Tags Row */}
                  <div className="flex flex-wrap gap-2 items-center">
                    {currentNote.tags?.map((tag) => (
                      <span
                        key={tag}
                        className="px-2.5 py-1 bg-black/5 dark:bg-white/10 rounded-lg text-xs font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1.5"
                      >
                        <span>#{tag}</span>
                        <button
                          type="button"
                          onClick={() =>
                            setCurrentNote({
                              ...currentNote,
                              tags: currentNote.tags?.filter((t) => t !== tag),
                            })
                          }
                          aria-label={`حذف وسم ${tag}`}
                          className="hover:text-rose-500"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </span>
                    ))}
                    <div className="flex items-center bg-black/5 dark:bg-white/5 rounded-lg px-2.5 py-1.5 gap-1">
                      <Hash className="w-3.5 h-3.5 text-slate-400" />
                      <input
                        type="text"
                        placeholder="أضف وسم..."
                        value={tagInput}
                        onChange={(e) => setTagInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === ",") {
                            e.preventDefault();
                            handleAddTag();
                          }
                        }}
                        onBlur={() => handleAddTag()}
                        className="bg-transparent text-xs font-bold outline-none text-slate-700 dark:text-slate-200 placeholder-slate-400 w-24 focus:ring-0 border-none p-0"
                      />
                    </div>
                    {availableTags
                      .filter((t) => !(currentNote.tags || []).includes(t))
                      .slice(0, 4)
                      .map((suggested) => (
                        <button
                          key={suggested}
                          type="button"
                          onClick={() => handleAddTag(suggested)}
                          className="text-[11px] font-semibold text-slate-400 hover:text-amber-600 dark:hover:text-amber-400 transition px-1.5 py-1"
                        >
                          +{suggested}
                        </button>
                      ))}
                  </div>

                  {/* Checklist OR Auto-Growing Textarea */}
                  {currentNote.isChecklist ? (
                    <div className="space-y-3">
                      {checklistStats.total > 0 && (
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between text-xs font-bold text-slate-500 dark:text-slate-400 tabular-nums">
                            <span>
                              تم إنجاز {checklistStats.done} من {checklistStats.total} ({checklistStats.pct}%)
                            </span>
                            {checklistStats.done > 0 && (
                              <button
                                type="button"
                                onClick={handleClearCompletedChecklist}
                                className="text-rose-600 dark:text-rose-400 hover:underline"
                              >
                                حذف المنجز
                              </button>
                            )}
                          </div>
                          <div className="h-1.5 w-full bg-black/10 dark:bg-white/10 rounded-full overflow-hidden">
                            <div
                              className="h-full bg-amber-500 transition-all duration-200"
                              style={{ width: `${checklistStats.pct}%` }}
                            />
                          </div>
                        </div>
                      )}

                      <div className="space-y-2">
                        {currentNote.checklistItems?.map((item, idx) => (
                          <div
                            key={item.id}
                            className="flex items-center gap-2.5 group bg-white/60 dark:bg-slate-900/50 border border-black/5 dark:border-white/5 px-3 py-2 rounded-xl"
                          >
                            <button
                              type="button"
                              onClick={() => handleCheckItem(idx)}
                              aria-label={item.isChecked ? "إلغاء التحديد" : "تحديد كمنجز"}
                              className={`w-6 h-6 rounded-lg transition flex items-center justify-center shrink-0 ${
                                item.isChecked
                                  ? "bg-amber-500 text-white"
                                  : "text-slate-400 hover:text-amber-500"
                              }`}
                            >
                              {item.isChecked ? (
                                <CheckSquare className="w-5 h-5" />
                              ) : (
                                <Square className="w-5 h-5" />
                              )}
                            </button>
                            <input
                              ref={(el) => {
                                checklistInputRefs.current[idx] = el;
                              }}
                              type="text"
                              placeholder="اكتب المهمة..."
                              value={item.text}
                              onChange={(e) => {
                                const val = e.target.value;
                                setCurrentNote((prev) =>
                                  prev
                                    ? {
                                        ...prev,
                                        checklistItems: (prev.checklistItems || []).map(
                                          (ci, i) =>
                                            i === idx ? { ...ci, text: val } : ci,
                                        ),
                                      }
                                    : null,
                                );
                              }}
                              onKeyDown={(e) => {
                                if (e.key === "Enter") {
                                  e.preventDefault();
                                  handleInsertCheckItemAfter(idx);
                                } else if (
                                  e.key === "Backspace" &&
                                  !item.text &&
                                  (currentNote.checklistItems?.length || 0) > 1
                                ) {
                                  e.preventDefault();
                                  setCurrentNote((prev) =>
                                    prev
                                      ? {
                                          ...prev,
                                          checklistItems: (
                                            prev.checklistItems || []
                                          ).filter((_, i) => i !== idx),
                                        }
                                      : null,
                                  );
                                  setTimeout(() => {
                                    checklistInputRefs.current[Math.max(0, idx - 1)]?.focus();
                                  }, 20);
                                }
                              }}
                              className={`flex-1 bg-transparent outline-none font-semibold text-base sm:text-lg focus:ring-0 text-slate-900 dark:text-white ${
                                item.isChecked ? "line-through text-slate-400 dark:text-slate-500" : ""
                              }`}
                            />
                            <button
                              type="button"
                              onClick={() =>
                                setCurrentNote((prev) =>
                                  prev
                                    ? {
                                        ...prev,
                                        checklistItems: (prev.checklistItems || []).filter(
                                          (_, i) => i !== idx,
                                        ),
                                      }
                                    : null,
                                )
                              }
                              className="text-slate-400 hover:text-rose-500 p-1.5 transition"
                              title="حذف العنصر"
                            >
                              <X className="w-4 h-4" />
                            </button>
                          </div>
                        ))}

                        <div className="flex items-center gap-2.5 mt-3 bg-white/80 dark:bg-slate-900/70 px-3 py-2.5 rounded-xl border border-dashed border-amber-500/50">
                          <button
                            type="button"
                            onClick={() => handleAddCheckItem(newChecklistText)}
                            className="p-1.5 rounded-lg bg-amber-500 hover:bg-amber-600 text-slate-950 transition active:scale-95 shrink-0"
                            title="إضافة عنصر"
                          >
                            <Plus className="w-4 h-4" />
                          </button>
                          <input
                            ref={newCheckInputRef}
                            type="text"
                            placeholder="إضافة عنصر جديد واضغط Enter..."
                            value={newChecklistText}
                            onChange={(e) => setNewChecklistText(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") {
                                e.preventDefault();
                                handleAddCheckItem(newChecklistText);
                              }
                            }}
                            className="bg-transparent outline-none w-full text-base sm:text-lg font-medium focus:ring-0 text-slate-900 dark:text-white placeholder-slate-400"
                          />
                        </div>
                      </div>
                    </div>
                  ) : (
                    <textarea
                      ref={contentInputRef}
                      placeholder="ابدأ بكتابة تفاصيل الملاحظة هنا..."
                      value={currentNote.content}
                      onChange={(e) =>
                        setCurrentNote({
                          ...currentNote,
                          content: e.target.value,
                        })
                      }
                      className="w-full min-h-[220px] bg-transparent resize-none outline-none text-base sm:text-lg leading-relaxed text-slate-800 dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-600 focus:ring-0 overflow-hidden"
                    />
                  )}

                  {/* Image Attachments Grid */}
                  {currentNote.images.length > 0 && (
                    <div className="pt-4 border-t border-black/5 dark:border-white/10">
                      <h4 className="text-xs font-bold text-slate-500 dark:text-slate-400 mb-3 flex items-center gap-2 tabular-nums">
                        <ImageIcon className="w-4 h-4" />
                        <span>الصور والمرفقات ({currentNote.images.length})</span>
                      </h4>
                      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
                        {currentNote.images.map((img, i) => (
                          <div
                            key={i}
                            className="relative group rounded-2xl overflow-hidden shadow-sm aspect-[4/3] cursor-pointer border border-black/10 dark:border-white/10 bg-slate-100 dark:bg-slate-900"
                            onClick={() => setPreviewImageIndex(i)}
                          >
                            <img
                              src={img}
                              className="w-full h-full object-cover transition-transform group-hover:scale-105"
                              alt={`مرفق ${i + 1}`}
                            />
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                playClick();
                                setEditingSketchIndex(i);
                                setShowSketchpad(true);
                              }}
                              aria-label="تعديل بالرسم"
                              title="تعديل / رسم فوق الصورة"
                              className="absolute top-2 right-2 w-7 h-7 rounded-full bg-amber-500 text-slate-950 hover:bg-amber-400 flex items-center justify-center transition shadow"
                            >
                              <PenTool className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleDeleteImage(i);
                              }}
                              aria-label="حذف الصورة"
                              className="absolute top-2 left-2 w-7 h-7 rounded-full bg-slate-950/75 text-white hover:bg-rose-600 flex items-center justify-center transition shadow"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Audio Recordings */}
                  {currentNote.audioRecordings &&
                    currentNote.audioRecordings.length > 0 && (
                      <div className="pt-4 space-y-2.5 border-t border-black/5 dark:border-white/10">
                        <h4 className="text-xs font-bold text-slate-500 dark:text-slate-400 flex items-center gap-2 tabular-nums">
                          <Volume2 className="w-4 h-4" />
                          <span>التسجيلات الصوتية ({currentNote.audioRecordings.length})</span>
                        </h4>
                        {currentNote.audioRecordings.map((rec, i) => {
                          const progressPct = audioProgressMap[i] || 0;
                          const durationSec = audioDurationMap[i] || 0;
                          const formattedDuration =
                            durationSec > 0
                              ? `${Math.floor(durationSec / 60)
                                  .toString()
                                  .padStart(2, "0")}:${Math.floor(durationSec % 60)
                                  .toString()
                                  .padStart(2, "0")}`
                              : "00:00";
                          return (
                            <div
                              key={i}
                              className="flex items-center gap-3 bg-white/80 dark:bg-slate-900/70 p-3 rounded-xl border border-black/5 dark:border-white/10"
                            >
                              <audio
                                ref={(el) => {
                                  audioRefs.current[i] = el;
                                }}
                                src={rec}
                                preload="metadata"
                                onLoadedMetadata={(e) => {
                                  const dur = e.currentTarget.duration;
                                  if (isFinite(dur) && dur > 0) {
                                    setAudioDurationMap((prev) => ({
                                      ...prev,
                                      [i]: dur,
                                    }));
                                  }
                                }}
                                onTimeUpdate={(e) => {
                                  const el = e.currentTarget;
                                  if (el.duration > 0 && isFinite(el.duration)) {
                                    setAudioProgressMap((prev) => ({
                                      ...prev,
                                      [i]: Math.min(
                                        100,
                                        (el.currentTime / el.duration) * 100,
                                      ),
                                    }));
                                  }
                                }}
                                onEnded={() => {
                                  setPlayingAudioIndex(null);
                                  setAudioProgressMap((prev) => ({
                                    ...prev,
                                    [i]: 0,
                                  }));
                                }}
                                className="hidden"
                              />
                              <button
                                type="button"
                                onClick={() => togglePlayAudio(i)}
                                aria-label={
                                  playingAudioIndex === i ? "إيقاف مؤقت" : "تشغيل"
                                }
                                className="w-10 h-10 bg-amber-500 hover:bg-amber-600 text-slate-950 rounded-full shadow-sm transition flex items-center justify-center shrink-0"
                              >
                                {playingAudioIndex === i ? (
                                  <Pause className="w-4 h-4" />
                                ) : (
                                  <Play className="w-4 h-4 ml-0.5" />
                                )}
                              </button>
                              <div className="flex-1 flex flex-col gap-1.5 min-w-0">
                                <div className="h-2 w-full bg-slate-200 dark:bg-slate-700 rounded-full overflow-hidden">
                                  <div
                                    className="h-full bg-amber-500 transition-all duration-150"
                                    style={{ width: `${progressPct}%` }}
                                  />
                                </div>
                                <div className="flex justify-between text-[11px] font-bold tabular-nums text-slate-500 dark:text-slate-400">
                                  <span>تسجيل صوتي #{i + 1}</span>
                                  <span>{formattedDuration}</span>
                                </div>
                              </div>
                              <button
                                type="button"
                                onClick={() => {
                                  audioRefs.current.forEach((a) => a?.pause());
                                  audioRefs.current = [];
                                  setPlayingAudioIndex(null);
                                  setAudioProgressMap({});
                                  setAudioDurationMap({});
                                  setCurrentNote((prev) =>
                                    prev
                                      ? {
                                          ...prev,
                                          audioRecordings: (
                                            prev.audioRecordings || []
                                          ).filter((_, idx) => idx !== i),
                                        }
                                      : null,
                                  );
                                }}
                                aria-label="حذف التسجيل الصوتي"
                                className="text-slate-400 hover:text-rose-500 p-2 shrink-0 transition"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    )}
                </div>
              </div>

              {/* Sticky Thumb-Friendly Bottom Save Bar */}
              <div className="px-3.5 sm:px-6 py-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] border-t border-black/5 dark:border-white/10 flex items-center gap-2.5 bg-white/90 dark:bg-slate-900/90 backdrop-blur-md shrink-0">
                <button
                  type="button"
                  onClick={handleRequestCancelEdit}
                  className="min-h-[48px] px-4 sm:px-6 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-bold text-sm hover:bg-slate-200 dark:hover:bg-slate-700 transition shrink-0"
                >
                  إلغاء
                </button>
                {onConvertToOrder && noteHasAnyContent && (
                  <button
                    type="button"
                    onClick={() => setConvertNoteId("CURRENT_EDIT_DRAFT")}
                    className="min-h-[48px] px-3.5 sm:px-4 rounded-xl bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 text-blue-700 dark:text-blue-300 font-bold text-xs sm:text-sm hover:bg-blue-100 dark:hover:bg-blue-900/50 transition flex items-center gap-1.5 shrink-0"
                  >
                    <FileInput className="w-4 h-4 shrink-0" />
                    <span className="hidden sm:inline">تحويل لطلب</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleSave}
                  className="flex-1 min-h-[48px] px-5 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 font-black text-sm shadow-lg shadow-amber-500/25 transition active:scale-[0.99] flex items-center justify-center gap-2"
                >
                  <Save className="w-5 h-5 shrink-0" />
                  <span>{isCreatingNew ? "حفظ الملاحظة" : "حفظ التعديلات"}</span>
                </button>
              </div>
            </div>
          )}

          {/* SketchPad Overlay */}
          <SketchPad
            isOpen={showSketchpad}
            onClose={() => {
              setShowSketchpad(false);
              setEditingSketchIndex(null);
            }}
            onSave={handleSketchSave}
            title={
              editingSketchIndex !== null
                ? "تعديل الرسم والملاحظة المصورة"
                : "لوحة الرسم — الملاحظات"
            }
            initialImage={
              editingSketchIndex !== null && currentNote?.images?.[editingSketchIndex]
                ? currentNote.images[editingSketchIndex]
                : null
            }
            defaultTemplate="ruled"
          />

          {/* Audio Recording Overlay */}
          {isRecording && (
            <div className="absolute inset-0 z-[60] bg-slate-950/90 backdrop-blur-md flex flex-col items-center justify-center text-white animate-fade-in p-6">
              <div className="w-28 h-28 rounded-full bg-rose-500/20 flex items-center justify-center mb-6 animate-pulse relative">
                <div className="absolute inset-0 rounded-full border-4 border-rose-500/50 animate-ping" />
                <Mic className="w-12 h-12 text-rose-500" />
              </div>
              <p className="text-sm font-bold text-slate-300 mb-2">
                جاري تسجيل الملاحظة الصوتية...
              </p>
              <div className="text-5xl font-mono font-black mb-10 tracking-wider tabular-nums">
                {Math.floor(recordingTime / 60)
                  .toString()
                  .padStart(2, "0")}
                :{(recordingTime % 60).toString().padStart(2, "0")}
              </div>
              <button
                type="button"
                onClick={stopRecording}
                className="min-h-[52px] px-8 py-3.5 bg-rose-600 hover:bg-rose-700 rounded-2xl font-bold text-base shadow-lg transition active:scale-95 flex items-center gap-3"
              >
                <span className="w-3.5 h-3.5 bg-white rounded-sm" />
                <span>إيقاف وحفظ التسجيل</span>
              </button>
            </div>
          )}
        </div>
      </div>

      {previewImageIndex !== null &&
        currentNote?.images &&
        currentNote.images.length > 0 && (
          <ImageViewerModal
            images={currentNote.images}
            initialIndex={previewImageIndex}
            onClose={() => setPreviewImageIndex(null)}
            onDownload={handleDownloadImage}
            onShare={handleShareImage}
            onDelete={handleDeleteImage}
          />
        )}

      <PrintPreviewModal
        isOpen={showPrintPreview}
        onClose={() => setShowPrintPreview(false)}
        htmlContent={printContent}
        title={printTitle}
        category="document"
        windowContext="notes_document"
        defaultFormat={
          (localStorage.getItem("andrew_default_paper_document") || "A4") as any
        }
        onConfirmPrint={() => {
          setShowPrintPreview(false);
        }}
      />

      <ConfirmModal
        isOpen={!!convertNoteId}
        title="تحويل إلى طلب"
        message="هل أنت متأكد من تحويل بيانات هذه الملاحظة إلى طلب جديد؟ سيتم نسخ العنوان والمحتوى والصور."
        confirmText="تحويل"
        variant="info"
        onConfirm={handleConvertConfirm}
        onCancel={() => setConvertNoteId(null)}
        zIndex={90}
      />

      <ConfirmModal
        isOpen={!!completeReminderId}
        title="إتمام الملاحظة"
        message="هل تم إنجاز هذه الملاحظة؟ سيتم إزالة التذكير."
        confirmText="نعم، تمت"
        variant="success"
        onConfirm={confirmCompleteReminder}
        onCancel={() => setCompleteReminderId(null)}
        zIndex={90}
      />

      <ConfirmModal
        isOpen={discardConfirmOpen}
        title="تعديلات غير محفوظة"
        message="هل تريد حفظ الملاحظة قبل الرجوع أم تجاهل التعديلات؟"
        confirmText="تجاهل والرجوع"
        neutralText="حفظ الملاحظة"
        cancelText="متابعة التعديل"
        variant="danger"
        onConfirm={closeEditorDirectly}
        onNeutral={handleSave}
        onCancel={() => setDiscardConfirmOpen(false)}
        zIndex={95}
      />
    </div>
  );
};

export default NotesModal;
