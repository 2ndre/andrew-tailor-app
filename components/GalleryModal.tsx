import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  AlertCircle,
  Camera,
  Check,
  CheckSquare,
  Download,
  ImageOff,
  ImagePlus,
  Layers,
  LayoutGrid,
  Loader2,
  MessageCircle,
  RefreshCw,
  Search,
  Share2,
  SlidersHorizontal,
  Sparkles,
  Square,
  Star,
  Trash2,
  Upload,
  Users,
  X,
} from "lucide-react";
import {
  Camera as CapCamera,
  CameraResultType,
  CameraSource,
} from "@capacitor/camera";
import { Capacitor } from "@capacitor/core";
import {
  AppSettings,
  Customer,
  GalleryItem,
  GalleryStudioOptions,
  GallerySubImage,
  Order,
  SalesRecord,
} from "../types";
import ConfirmModal from "./ConfirmModal";
import { useBackButton } from "../hooks/useBackButton";
import { playClick, playError, playSuccess } from "../services/audioService";
import {
  hapticImpactLight,
  hapticImpactMedium,
  hapticNotificationSuccess,
  hapticNotificationWarning,
  hapticSelectionChanged,
} from "../services/hapticsService";
import {
  DEFAULT_GALLERY_STUDIO_OPTIONS,
  composeStudioImage,
  downloadGalleryImage,
  getAppCustomerRecipients,
  getDefaultStudioOptionsWithSavedPref,
  getGalleryItemImageCount,
  getGalleryItemImages,
  isValidGalleryImageSrc,
  resolveGalleryItemImage,
  shareGalleryImagesBatchNativeOrWeb,
} from "../services/galleryStudioService";
import {
  GalleryBackdropPreference,
  SavedGalleryBackdrop,
  clearDefaultGalleryBackdropPref,
  compressBackdropImageFile,
  deleteSavedBackdrop,
  loadDefaultGalleryBackdropPref,
  loadSavedBackdrops,
  saveCustomBackdrop,
  saveDefaultGalleryBackdropPref,
} from "../services/galleryBackdropService";
import {
  CATEGORIES,
  EDITABLE_CATEGORIES,
  GallerySortOption,
  readFileAsDataUrl,
} from "./gallery/galleryConstants";
import { GalleryLightbox } from "./gallery/GalleryLightbox";
import { GalleryWhatsAppModal } from "./gallery/GalleryWhatsAppModal";
import { GalleryBackdropManagerModal } from "./gallery/GalleryBackdropManagerModal";
import {
  ComposerState,
  GalleryStudioComposer,
} from "./gallery/GalleryStudioComposer";

interface GalleryModalProps {
  isOpen: boolean;
  onClose: () => void;
  items: GalleryItem[];
  onSaveItems: (nextItems: GalleryItem[]) => void | Promise<void>;
  settings: AppSettings;
  orders: Order[];
  sales: SalesRecord[];
  manualCustomers: Customer[];
  initialCustomer?: { name: string; phone: string } | null;
  onClearInitialCustomer?: () => void;
}

const EMPTY_COMPOSER_STATE: ComposerState = {
  isOpen: false,
  editingId: null,
  editingSubImageId: null,
  targetGroupId: null,
  title: "",
  category: "بدلة",
  notes: "",
  customerName: "",
  customerPhone: "",
  originalImage: "",
  processedImage: "",
  options: { ...DEFAULT_GALLERY_STUDIO_OPTIONS },
  isProcessing: false,
  showOriginalCompare: false,
  eyedropperActive: false,
};

const GalleryModal: React.FC<GalleryModalProps> = ({
  isOpen,
  onClose,
  items,
  onSaveItems,
  settings,
  orders,
  sales,
  manualCustomers,
  initialCustomer = null,
  onClearInitialCustomer,
}) => {
  // Filtering, Sorting & Grid Preferences
  const [searchTerm, setSearchTerm] = useState("");
  const [selectedCategory, setSelectedCategory] = useState("الكل");
  const [sortBy, setSortBy] = useState<GallerySortOption>("newest");
  const [onlyFavorites, setOnlyFavorites] = useState(false);
  const [compactGrid, setCompactGrid] = useState(true);
  const [customerFilter, setCustomerFilter] = useState<{
    name: string;
    phone: string;
  } | null>(null);

  // Batch Multi-Select Mode
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [batchCategoryTarget, setBatchCategoryTarget] = useState<string>("بدلة");
  const [confirmBatchDeleteOpen, setConfirmBatchDeleteOpen] = useState(false);

  const [batchProgress, setBatchProgress] = useState<{
    active: boolean;
    done: number;
    total: number;
    label?: string;
  }>({ active: false, done: 0, total: 0 });

  const [toastMsg, setToastMsg] = useState<{
    text: string;
    tone: "success" | "info" | "error";
  } | null>(null);

  // Live Camera Overlay
  const [liveCameraOpen, setLiveCameraOpen] = useState(false);
  const [cameraFacing, setCameraFacing] = useState<"environment" | "user">(
    "environment"
  );
  const [cameraError, setCameraError] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fallbackCameraInputRef = useRef<HTMLInputElement | null>(null);
  const uploadInputRef = useRef<HTMLInputElement | null>(null);
  const addToModelInputRef = useRef<HTMLInputElement | null>(null);
  const addToModelTargetIdRef = useRef<string | null>(null);
  const backdropUploadRef = useRef<HTMLInputElement | null>(null);

  // Batch upload mode chooser (group selected images as one model vs separate)
  const [pendingBatchUpload, setPendingBatchUpload] = useState<{
    files: File[];
    previews: string[];
    title: string;
    category: string;
    targetGroupId: string;
  } | null>(null);

  // Sub-Modal States
  const [composerState, setComposerState] =
    useState<ComposerState>(EMPTY_COMPOSER_STATE);
  const [savedBackdrops, setSavedBackdrops] = useState<SavedGalleryBackdrop[]>(
    []
  );
  const [defaultBackdropPref, setDefaultBackdropPref] =
    useState<GalleryBackdropPreference | null>(() =>
      loadDefaultGalleryBackdropPref()
    );
  const [backdropManagerOpen, setBackdropManagerOpen] = useState(false);
  const [managerBackdropDraft, setManagerBackdropDraft] =
    useState<GalleryBackdropPreference>(() => ({
      backdropTheme: DEFAULT_GALLERY_STUDIO_OPTIONS.backdropTheme,
      backdropOpacity: DEFAULT_GALLERY_STUDIO_OPTIONS.backdropOpacity,
      backdropGraphicColor: "original",
      logoColor: "black",
      vignette: DEFAULT_GALLERY_STUDIO_OPTIONS.vignette,
    }));
  const [isApplyingBackdrops, setIsApplyingBackdrops] = useState(false);
  const [viewerIndex, setViewerIndex] = useState<number | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<GalleryItem | null>(null);
  const [deleteSubTarget, setDeleteSubTarget] = useState<{
    item: GalleryItem;
    subImageId: string;
  } | null>(null);
  const [whatsAppTargets, setWhatsAppTargets] = useState<GalleryItem[]>([]);
  const [whatsAppOnlySlideId, setWhatsAppOnlySlideId] = useState<string | null>(
    null
  );

  // Track broken images per card safely
  const [failedCardIds, setFailedCardIds] = useState<Record<string, boolean>>(
    {}
  );

  const showToast = useCallback(
    (text: string, tone: "success" | "info" | "error" = "info") => {
      setToastMsg({ text, tone });
    },
    []
  );

  useEffect(() => {
    if (!toastMsg) return;
    const t = setTimeout(() => setToastMsg(null), 4200);
    return () => clearTimeout(t);
  }, [toastMsg]);

  const stopCameraStream = useCallback(() => {
    if (streamRef.current) {
      try {
        streamRef.current.getTracks().forEach((tr) => tr.stop());
      } catch {}
      streamRef.current = null;
    }
  }, []);

  const closePendingBatchUpload = useCallback(() => {
    setPendingBatchUpload((prev) => {
      if (prev) {
        prev.previews.forEach((url) => {
          try {
            URL.revokeObjectURL(url);
          } catch {}
        });
      }
      return null;
    });
  }, []);

  useEffect(() => {
    if (isOpen) {
      setCustomerFilter(initialCustomer || null);
      setDefaultBackdropPref(loadDefaultGalleryBackdropPref());
      loadSavedBackdrops()
        .then((list) => setSavedBackdrops(list))
        .catch(() => {});
    } else {
      setCustomerFilter(null);
      stopCameraStream();
      setLiveCameraOpen(false);
      setBackdropManagerOpen(false);
      setViewerIndex(null);
      setWhatsAppTargets([]);
      setWhatsAppOnlySlideId(null);
      setDeleteTarget(null);
      setDeleteSubTarget(null);
      closePendingBatchUpload();
      setConfirmBatchDeleteOpen(false);
      setSelectionMode(false);
      setSelectedIds(new Set());
      setComposerState((p) => (p.isOpen ? { ...p, isOpen: false } : p));
    }
  }, [isOpen, initialCustomer, stopCameraStream, closePendingBatchUpload]);

  // Back button / Escape LIFO hierarchy
  const handleBackAction = useCallback(() => {
    if (confirmBatchDeleteOpen) {
      setConfirmBatchDeleteOpen(false);
      return;
    }
    if (deleteSubTarget) {
      setDeleteSubTarget(null);
      return;
    }
    if (deleteTarget) {
      setDeleteTarget(null);
      return;
    }
    if (whatsAppTargets.length > 0) {
      setWhatsAppTargets([]);
      setWhatsAppOnlySlideId(null);
      return;
    }
    if (pendingBatchUpload) {
      closePendingBatchUpload();
      return;
    }
    if (backdropManagerOpen) {
      setBackdropManagerOpen(false);
      return;
    }
    if (composerState.isOpen) {
      setComposerState((p) => ({ ...p, isOpen: false }));
      return;
    }
    if (viewerIndex !== null) {
      setViewerIndex(null);
      return;
    }
    if (liveCameraOpen) {
      stopCameraStream();
      setLiveCameraOpen(false);
      return;
    }
    if (selectionMode) {
      setSelectionMode(false);
      setSelectedIds(new Set());
      return;
    }
    onClose();
  }, [
    confirmBatchDeleteOpen,
    deleteSubTarget,
    deleteTarget,
    whatsAppTargets.length,
    pendingBatchUpload,
    closePendingBatchUpload,
    backdropManagerOpen,
    composerState.isOpen,
    viewerIndex,
    liveCameraOpen,
    selectionMode,
    stopCameraStream,
    onClose,
  ]);

  useBackButton(handleBackAction, isOpen);

  const databaseRecipients = useMemo(
    () => getAppCustomerRecipients(orders, sales, manualCustomers),
    [orders, sales, manualCustomers]
  );

  const activeItems = useMemo(() => {
    return (items || []).filter((it) => !it.isDeleted);
  }, [items]);

  const favoritesCount = useMemo(
    () => activeItems.filter((it) => Boolean(it.isFavorite)).length,
    [activeItems]
  );

  const totalPhotosCount = useMemo(
    () =>
      activeItems.reduce((sum, it) => sum + Math.max(1, getGalleryItemImageCount(it)), 0),
    [activeItems]
  );

  const filteredItems = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    const filterName = customerFilter?.name.trim().toLowerCase() || "";
    const filterDigits = (customerFilter?.phone || "").replace(/\D/g, "");
    const filterTail =
      filterDigits.length > 8 ? filterDigits.slice(-9) : filterDigits;

    const matched = activeItems.filter((item) => {
      if (onlyFavorites && !item.isFavorite) return false;
      if (customerFilter) {
        const itemDigits = (item.customerPhone || "").replace(/\D/g, "");
        const itemTail =
          itemDigits.length > 8 ? itemDigits.slice(-9) : itemDigits;
        const phoneMatched = Boolean(
          filterTail &&
            itemTail &&
            (itemTail === filterTail ||
              itemTail.endsWith(filterTail) ||
              filterTail.endsWith(itemTail))
        );
        const nameMatched = Boolean(
          filterName &&
            (item.customerName || "").trim().toLowerCase() === filterName
        );
        if (!phoneMatched && !nameMatched) return false;
      }
      if (selectedCategory !== "الكل" && item.category !== selectedCategory) {
        return false;
      }
      if (!q) return true;
      return (
        (item.title || "").toLowerCase().includes(q) ||
        (item.category || "").toLowerCase().includes(q) ||
        (item.notes || "").toLowerCase().includes(q) ||
        (item.customerName || "").toLowerCase().includes(q) ||
        (item.customerPhone || "").toLowerCase().includes(q)
      );
    });

    return [...matched].sort((a, b) => {
      if (sortBy === "favorites") {
        const fa = a.isFavorite ? 1 : 0;
        const fb = b.isFavorite ? 1 : 0;
        if (fa !== fb) return fb - fa;
      }
      if (sortBy === "title") {
        return (a.title || "").localeCompare(b.title || "", "ar");
      }
      const ta = new Date(a.createdAt || 0).getTime();
      const tb = new Date(b.createdAt || 0).getTime();
      return sortBy === "oldest" ? ta - tb : tb - ta;
    });
  }, [
    activeItems,
    searchTerm,
    selectedCategory,
    customerFilter,
    onlyFavorites,
    sortBy,
  ]);

  // Keep viewerIndex valid
  useEffect(() => {
    if (viewerIndex === null) return;
    if (filteredItems.length === 0) {
      setViewerIndex(null);
      return;
    }
    if (viewerIndex >= filteredItems.length) {
      setViewerIndex(filteredItems.length - 1);
    }
  }, [viewerIndex, filteredItems.length]);

  // Lightbox keyboard navigation (Escape + RTL Arrows)
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        handleBackAction();
        return;
      }
      if (
        viewerIndex === null ||
        whatsAppTargets.length > 0 ||
        deleteTarget ||
        deleteSubTarget ||
        pendingBatchUpload ||
        composerState.isOpen
      ) {
        return;
      }
      if (e.key === "ArrowRight") {
        e.preventDefault();
        setViewerIndex((idx) => (idx === null ? null : Math.max(0, idx - 1)));
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        setViewerIndex((idx) =>
          idx === null ? null : Math.min(filteredItems.length - 1, idx + 1)
        );
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    isOpen,
    viewerIndex,
    whatsAppTargets.length,
    deleteTarget,
    deleteSubTarget,
    pendingBatchUpload,
    composerState.isOpen,
    filteredItems.length,
    handleBackAction,
  ]);

  // Composer Openers
  const openComposerWithOriginal = useCallback(
    (dataUrl: string, defaultTitle = "عمل تفصيل جديد") => {
      setComposerState({
        isOpen: true,
        editingId: null,
        title: defaultTitle,
        category: selectedCategory !== "الكل" ? selectedCategory : "بدلة",
        notes: "",
        customerName: customerFilter?.name || "",
        customerPhone: customerFilter?.phone || "",
        originalImage: dataUrl,
        processedImage: dataUrl,
        options: getDefaultStudioOptionsWithSavedPref(),
        isProcessing: true,
        showOriginalCompare: false,
        eyedropperActive: false,
      });
    },
    [selectedCategory, customerFilter]
  );

  const handleOpenEditInComposer = (
    item: GalleryItem,
    subImageId?: string | null
  ) => {
    playClick();
    const subMatch = subImageId
      ? (item.extraImages || []).find((s) => s.id === subImageId)
      : null;
    const targetOrig = subMatch ? subMatch.originalImage : item.originalImage;
    const targetProc = subMatch ? subMatch.processedImage : item.processedImage;
    const targetOpts = subMatch?.studioOptions || item.studioOptions;

    const safeOriginal = isValidGalleryImageSrc(targetOrig)
      ? targetOrig
      : isValidGalleryImageSrc(targetProc)
      ? targetProc
      : "";
    const safeProcessed = isValidGalleryImageSrc(targetProc)
      ? targetProc
      : safeOriginal;
    if (!safeOriginal) {
      playError();
      showToast(
        "تعذر فتح الصورة للتعديل لأن النسخة الأصلية غير متوفرة حالياً (وضع توفير البيانات).",
        "error"
      );
      return;
    }
    setComposerState({
      isOpen: true,
      editingId: item.id,
      editingSubImageId: subMatch ? subMatch.id : null,
      title: item.title,
      category: item.category || "بدلة",
      notes: item.notes || "",
      customerName: item.customerName || "",
      customerPhone: item.customerPhone || "",
      originalImage: safeOriginal,
      processedImage: safeProcessed,
      options: {
        ...DEFAULT_GALLERY_STUDIO_OPTIONS,
        ...(targetOpts || {}),
      },
      isProcessing: false,
      showOriginalCompare: false,
      eyedropperActive: false,
    });
  };

  // Save Composer result
  const handleSaveComposerFinal = async (finalProcessedDataUrl: string) => {
    const nowIso = new Date().toISOString();
    const finalTitle = composerState.title.trim() || "عمل تفصيل مميز";

    if (composerState.editingId) {
      const updated = items.map((it) => {
        if (it.id !== composerState.editingId) return it;
        if (composerState.editingSubImageId) {
          const nextExtras = (it.extraImages || []).map((sub) =>
            sub.id === composerState.editingSubImageId
              ? {
                  ...sub,
                  processedImage: finalProcessedDataUrl,
                  studioOptions: { ...composerState.options },
                }
              : sub
          );
          return {
            ...it,
            title: finalTitle,
            category: composerState.category,
            notes: composerState.notes.trim(),
            customerName: composerState.customerName.trim() || undefined,
            customerPhone: composerState.customerPhone.trim() || undefined,
            extraImages: nextExtras,
            lastModified: nowIso,
          };
        }
        return {
          ...it,
          title: finalTitle,
          category: composerState.category,
          notes: composerState.notes.trim(),
          customerName: composerState.customerName.trim() || undefined,
          customerPhone: composerState.customerPhone.trim() || undefined,
          processedImage: finalProcessedDataUrl,
          studioOptions: { ...composerState.options },
          lastModified: nowIso,
        };
      });
      await onSaveItems(updated);
      setFailedCardIds((prev) => {
        const next = { ...prev };
        delete next[composerState.editingId!];
        return next;
      });
      showToast("تم تحديث تصميم الصورة وحفظها في المعرض.", "success");
    } else if (composerState.targetGroupId) {
      const targetModel = items.find(
        (it) => it.id === composerState.targetGroupId && !it.isDeleted
      );
      if (targetModel) {
        const newSub: GallerySubImage = {
          id: `sub_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          originalImage: composerState.originalImage,
          processedImage: finalProcessedDataUrl,
          studioOptions: { ...composerState.options },
          createdAt: nowIso,
        };
        const updated = items.map((it) =>
          it.id === targetModel.id
            ? {
                ...it,
                extraImages: [...(it.extraImages || []), newSub],
                lastModified: nowIso,
              }
            : it
        );
        await onSaveItems(updated);
        showToast(
          `تمت إضافة الصورة إلى مجموعة "${targetModel.title}" بنجاح.`,
          "success"
        );
      } else {
        const newEntry: GalleryItem = {
          id: `gal_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          title: finalTitle,
          category: composerState.category,
          notes: composerState.notes.trim(),
          customerName: composerState.customerName.trim() || undefined,
          customerPhone: composerState.customerPhone.trim() || undefined,
          originalImage: composerState.originalImage,
          processedImage: finalProcessedDataUrl,
          studioOptions: { ...composerState.options },
          createdAt: nowIso,
          lastModified: nowIso,
        };
        await onSaveItems([newEntry, ...items]);
        showToast("تم حفظ الصورة الجديدة في المعرض بنجاح.", "success");
      }
    } else {
      const newEntry: GalleryItem = {
        id: `gal_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        title: finalTitle,
        category: composerState.category,
        notes: composerState.notes.trim(),
        customerName: composerState.customerName.trim() || undefined,
        customerPhone: composerState.customerPhone.trim() || undefined,
        originalImage: composerState.originalImage,
        processedImage: finalProcessedDataUrl,
        studioOptions: { ...composerState.options },
        createdAt: nowIso,
        lastModified: nowIso,
      };
      await onSaveItems([newEntry, ...items]);
      showToast("تم حفظ الصورة الجديدة في المعرض بنجاح.", "success");
    }

    playSuccess();
    hapticNotificationSuccess();
    setComposerState((prev) => ({
      ...prev,
      isOpen: false,
      editingSubImageId: null,
      targetGroupId: null,
    }));
  };

  // Camera Launch (Capacitor or Live Web Stream)
  const startWebCameraStream = useCallback(
    async (facing: "environment" | "user") => {
      stopCameraStream();
      setCameraError(null);
      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraError(
          "المتصفح لا يدعم الكاميرا المباشرة. يمكنك التقاط صورة عبر مستعرض الملفات."
        );
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: facing },
            width: { ideal: 1920 },
            height: { ideal: 1080 },
          },
          audio: false,
        });
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
        }
      } catch {
        setCameraError(
          "تعذر تشغيل الكاميرا. تأكد من منح إذن الكاميرا أو التقط الصورة من الملفات."
        );
      }
    },
    [stopCameraStream]
  );

  const handleCameraCaptureClick = async () => {
    playClick();
    hapticImpactLight();
    if (Capacitor.isNativePlatform()) {
      try {
        const photo = await CapCamera.getPhoto({
          quality: 90,
          allowEditing: false,
          resultType: CameraResultType.DataUrl,
          source: CameraSource.Camera,
          width: 1600,
          correctOrientation: true,
        });
        if (photo.dataUrl) {
          openComposerWithOriginal(photo.dataUrl, "تصوير عمل جديد");
        }
        return;
      } catch (err: any) {
        const msg = String(err?.message || "").toLowerCase();
        if (msg.includes("cancel")) return;
      }
    }

    setLiveCameraOpen(true);
    setTimeout(() => {
      void startWebCameraStream(cameraFacing);
    }, 60);
  };

  const handleCaptureFrameFromWebCamera = () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) return;
    playClick();
    hapticImpactMedium();
    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL("image/jpeg", 0.92);
    stopCameraStream();
    setLiveCameraOpen(false);
    openComposerWithOriginal(dataUrl, "تصوير عمل جديد");
  };

  const processBatchAsSeparateModels = async (files: File[]) => {
    setBatchProgress({
      active: true,
      done: 0,
      total: files.length,
      label: "جاري تجهيز الصور وإزالة الخلفية وإضافة الباركود والشعار",
    });
    const newItems: GalleryItem[] = [];
    const defaultCategory =
      selectedCategory !== "الكل" ? selectedCategory : "بدلة";
    const batchStudioOptions = getDefaultStudioOptionsWithSavedPref();

    for (let i = 0; i < files.length; i++) {
      try {
        const rawUrl = await readFileAsDataUrl(files[i]);
        const composed = await composeStudioImage(
          rawUrl,
          batchStudioOptions,
          settings
        );
        const nowIso = new Date().toISOString();
        newItems.push({
          id: `gal_${Date.now()}_${i}_${Math.random().toString(36).slice(2, 6)}`,
          title:
            files[i].name.replace(/\.[^/.]+$/, "").trim() ||
            `صورة عمل ${i + 1}`,
          category: defaultCategory,
          customerName: customerFilter?.name || undefined,
          customerPhone: customerFilter?.phone || undefined,
          originalImage: rawUrl,
          processedImage: composed.processedDataUrl,
          studioOptions: { ...batchStudioOptions },
          createdAt: nowIso,
          lastModified: nowIso,
        });
      } catch (err) {
        console.warn("Skipped failed batch gallery image", err);
      }
      setBatchProgress((prev) => ({
        ...prev,
        active: true,
        done: i + 1,
        total: files.length,
      }));
    }

    setBatchProgress({ active: false, done: 0, total: 0 });
    if (newItems.length > 0) {
      await onSaveItems([...newItems, ...items]);
      playSuccess();
      hapticNotificationSuccess();
      showToast(
        `تم تجهيز وإضافة ${newItems.length} موديلات منفصلة بنجاح.`,
        "success"
      );
    }
  };

  const processBatchAsOneModel = async (
    files: File[],
    modelTitle: string,
    modelCategory: string
  ) => {
    setBatchProgress({
      active: true,
      done: 0,
      total: files.length,
      label: `جاري تجهيز مجموعة صور "${modelTitle}"`,
    });
    const prepared: GallerySubImage[] = [];
    const batchStudioOptions = getDefaultStudioOptionsWithSavedPref();

    for (let i = 0; i < files.length; i++) {
      try {
        const rawUrl = await readFileAsDataUrl(files[i]);
        const composed = await composeStudioImage(
          rawUrl,
          batchStudioOptions,
          settings
        );
        prepared.push({
          id: `sub_${Date.now()}_${i}_${Math.random().toString(36).slice(2, 6)}`,
          originalImage: rawUrl,
          processedImage: composed.processedDataUrl,
          studioOptions: { ...batchStudioOptions },
          createdAt: new Date().toISOString(),
        });
      } catch (err) {
        console.warn("Skipped failed grouped gallery image", err);
      }
      setBatchProgress((prev) => ({
        ...prev,
        active: true,
        done: i + 1,
        total: files.length,
      }));
    }

    setBatchProgress({ active: false, done: 0, total: 0 });
    if (prepared.length === 0) {
      playError();
      showToast("تعذر معالجة الصور المختارة.", "error");
      return;
    }

    const [cover, ...extras] = prepared;
    const nowIso = new Date().toISOString();
    const groupedItem: GalleryItem = {
      id: `gal_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      title: modelTitle.trim() || "موديل تفصيل جديد",
      category: modelCategory || "بدلة",
      customerName: customerFilter?.name || undefined,
      customerPhone: customerFilter?.phone || undefined,
      originalImage: cover.originalImage,
      processedImage: cover.processedImage,
      studioOptions: cover.studioOptions,
      extraImages: extras.length > 0 ? extras : undefined,
      createdAt: nowIso,
      lastModified: nowIso,
    };

    await onSaveItems([groupedItem, ...items]);
    playSuccess();
    hapticNotificationSuccess();
    showToast(
      `تم إضافة موديل "${groupedItem.title}" مع ${prepared.length} صور معاً بنجاح.`,
      "success"
    );
  };

  const triggerAddPhotosToModel = (item: GalleryItem) => {
    playClick();
    addToModelTargetIdRef.current = item.id;
    addToModelInputRef.current?.click();
  };

  const processBatchToExistingModel = async (
    files: File[],
    targetId: string
  ) => {
    const targetItem = items.find((it) => it.id === targetId && !it.isDeleted);
    if (!targetItem || files.length === 0) return;

    setBatchProgress({
      active: true,
      done: 0,
      total: files.length,
      label: `جاري إضافة صور لموديل "${targetItem.title}"`,
    });

    const addedSubs: GallerySubImage[] = [];
    const batchStudioOptions = targetItem.studioOptions
      ? { ...DEFAULT_GALLERY_STUDIO_OPTIONS, ...targetItem.studioOptions }
      : getDefaultStudioOptionsWithSavedPref();

    for (let i = 0; i < files.length; i++) {
      try {
        const rawUrl = await readFileAsDataUrl(files[i]);
        const composed = await composeStudioImage(
          rawUrl,
          batchStudioOptions,
          settings
        );
        addedSubs.push({
          id: `sub_${Date.now()}_${i}_${Math.random().toString(36).slice(2, 6)}`,
          originalImage: rawUrl,
          processedImage: composed.processedDataUrl,
          studioOptions: { ...batchStudioOptions },
          createdAt: new Date().toISOString(),
        });
      } catch (err) {
        console.warn("Skipped failed add-to-model image", err);
      }
      setBatchProgress((prev) => ({
        ...prev,
        active: true,
        done: i + 1,
        total: files.length,
      }));
    }

    setBatchProgress({ active: false, done: 0, total: 0 });
    if (addedSubs.length === 0) {
      playError();
      showToast("تعذر معالجة الصور المضافة.", "error");
      return;
    }

    const nowIso = new Date().toISOString();
    const updated = items.map((it) =>
      it.id === targetItem.id
        ? {
            ...it,
            extraImages: [...(it.extraImages || []), ...addedSubs],
            lastModified: nowIso,
          }
        : it
    );
    await onSaveItems(updated);
    playSuccess();
    hapticNotificationSuccess();
    showToast(
      `تمت إضافة ${addedSubs.length} صور إلى موديل "${targetItem.title}" — جاهزة للإرسال دفعة واحدة.`,
      "success"
    );
  };

  const handleAddPhotosToExistingModel = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const fileList = e.target.files;
    const targetId = addToModelTargetIdRef.current;
    addToModelTargetIdRef.current = null;
    e.target.value = "";
    if (!fileList || fileList.length === 0 || !targetId) return;
    await processBatchToExistingModel(Array.from(fileList), targetId);
  };

  // Multi-file Upload
  const handleFilesSelected = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const fileList = e.target.files;
    if (!fileList || fileList.length === 0) return;
    const files = Array.from(fileList);
    e.target.value = "";

    if (files.length === 1) {
      try {
        const dataUrl = await readFileAsDataUrl(files[0]);
        const cleanTitle =
          files[0].name.replace(/\.[^/.]+$/, "").trim() || "عمل تفصيل جديد";
        openComposerWithOriginal(dataUrl, cleanTitle);
      } catch {
        playError();
        showToast("تعذر قراءة الصورة المختارة.", "error");
      }
      return;
    }

    const previews = files.slice(0, 12).map((f) => URL.createObjectURL(f));
    const guessedTitle =
      files[0].name
        .replace(/\.[^/.]+$/, "")
        .replace(/[\s_-]*\d+$/, "")
        .trim() || "موديل تفصيل جديد";
    setPendingBatchUpload({
      files,
      previews,
      title: guessedTitle,
      category: selectedCategory !== "الكل" ? selectedCategory : "بدلة",
      targetGroupId: "",
    });
  };

  // Backdrops Handlers
  const handleCustomBackdropFileChange = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      const compressedUrl = await compressBackdropImageFile(file);
      const cleanName =
        file.name.replace(/\.[^/.]+$/, "").trim() || "خلفية مخصصة";
      const saved = await saveCustomBackdrop(compressedUrl, cleanName);
      const nextList = await loadSavedBackdrops();
      setSavedBackdrops(nextList);

      if (composerState.isOpen) {
        setComposerState((prev) => ({
          ...prev,
          showOriginalCompare: false,
          options: {
            ...prev.options,
            customBackdropImage: saved.dataUrl,
            savedBackdropId: saved.id,
            backdropOpacity: Math.max(prev.options.backdropOpacity ?? 0.9, 0.88),
          },
        }));
      }
      if (backdropManagerOpen) {
        setManagerBackdropDraft((prev) => ({
          ...prev,
          customBackdropImage: saved.dataUrl,
          savedBackdropId: saved.id,
          backdropOpacity: Math.max(prev.backdropOpacity ?? 0.9, 0.88),
        }));
      }

      playSuccess();
      hapticNotificationSuccess();
      showToast(
        `تم رفع وحفظ الخلفية "${saved.name}" وتفعيلها للموديلات.`,
        "success"
      );
    } catch {
      playError();
      showToast("تعذر تحميل صورة الخلفية المختارة.", "error");
    }
  };

  const handlePinAsDefaultBackdrop = (
    sourcePref?: GalleryBackdropPreference
  ) => {
    playClick();
    const pref: GalleryBackdropPreference = sourcePref || {
      customBackdropImage: composerState.options.customBackdropImage,
      savedBackdropId: composerState.options.savedBackdropId,
      backdropTheme: composerState.options.backdropTheme || "ivory",
      customBackdropColor: composerState.options.customBackdropColor,
      backdropGraphicColor:
        composerState.options.backdropGraphicColor || "original",
      logoColor: composerState.options.logoColor || "black",
      backdropOpacity: composerState.options.backdropOpacity ?? 0.68,
      vignette: composerState.options.vignette ?? 12,
    };
    saveDefaultGalleryBackdropPref(pref);
    setDefaultBackdropPref(pref);
    playSuccess();
    hapticNotificationSuccess();
    showToast(
      "تم اعتماد هذه الخلفية وألوانها وشعارها كافتراضي لجميع صور الموديلات الجديدة.",
      "success"
    );
  };

  const handleResetDefaultBackdropToAttached = () => {
    playClick();
    clearDefaultGalleryBackdropPref();
    setDefaultBackdropPref(null);
    if (composerState.isOpen) {
      setComposerState((prev) => ({
        ...prev,
        options: {
          ...prev.options,
          customBackdropImage: undefined,
          savedBackdropId: undefined,
          backdropTheme: "ivory",
          customBackdropColor: undefined,
          backdropGraphicColor: "original",
          logoColor: "black",
          backdropOpacity: DEFAULT_GALLERY_STUDIO_OPTIONS.backdropOpacity,
        },
      }));
    }
    if (backdropManagerOpen) {
      setManagerBackdropDraft({
        customBackdropImage: undefined,
        savedBackdropId: undefined,
        backdropTheme: "ivory",
        customBackdropColor: undefined,
        backdropGraphicColor: "original",
        logoColor: "black",
        backdropOpacity: DEFAULT_GALLERY_STUDIO_OPTIONS.backdropOpacity,
        vignette: DEFAULT_GALLERY_STUDIO_OPTIONS.vignette,
      });
    }
    hapticSelectionChanged();
    showToast("تمت استعادة الخلفية المرفقة الافتراضية وألوانها الأصلية.", "info");
  };

  const handleDeleteSavedBackdrop = async (targetId: string) => {
    playClick();
    const matchToDelete = savedBackdrops.find((b) => b.id === targetId);
    if (!matchToDelete) return;

    await deleteSavedBackdrop(matchToDelete.id);
    const next = await loadSavedBackdrops();
    setSavedBackdrops(next);

    if (
      defaultBackdropPref &&
      (defaultBackdropPref.savedBackdropId === matchToDelete.id ||
        defaultBackdropPref.customBackdropImage === matchToDelete.dataUrl)
    ) {
      clearDefaultGalleryBackdropPref();
      setDefaultBackdropPref(null);
    }

    if (composerState.options.customBackdropImage === matchToDelete.dataUrl) {
      setComposerState((prev) => ({
        ...prev,
        options: {
          ...prev.options,
          customBackdropImage: undefined,
          savedBackdropId: undefined,
          backdropOpacity: DEFAULT_GALLERY_STUDIO_OPTIONS.backdropOpacity,
        },
      }));
    }

    setManagerBackdropDraft((prev) =>
      prev.customBackdropImage === matchToDelete.dataUrl
        ? {
            ...prev,
            customBackdropImage: undefined,
            savedBackdropId: undefined,
            backdropOpacity: DEFAULT_GALLERY_STUDIO_OPTIONS.backdropOpacity,
          }
        : prev
    );

    hapticNotificationWarning();
    showToast("تم حذف الخلفية والعودة إلى الخلفية المرفقة الافتراضية.", "info");
  };

  const reApplyBackdropToItems = async (
    candidates: GalleryItem[],
    targetPref: GalleryBackdropPreference
  ) => {
    const valid = candidates.filter(
      (it) =>
        isValidGalleryImageSrc(it.originalImage) &&
        it.studioOptions?.removeBackground !== false
    );
    if (valid.length === 0) {
      showToast(
        "لا توجد صور موديلات معزولة متاحة حالياً لتحديث خلفيتها.",
        "info"
      );
      return;
    }

    playClick();
    setIsApplyingBackdrops(true);
    setBatchProgress({
      active: true,
      done: 0,
      total: valid.length,
      label: "جاري تحديث خلفية وألوان الصور المختارة",
    });
    const updatedMap = new Map<string, GalleryItem>();

    for (let i = 0; i < valid.length; i++) {
      const it = valid[i];
      try {
        const nextOpts: GalleryStudioOptions = {
          ...DEFAULT_GALLERY_STUDIO_OPTIONS,
          ...(it.studioOptions || {}),
          backdropTheme: targetPref.backdropTheme || "ivory",
          customBackdropColor: targetPref.customBackdropColor,
          backdropGraphicColor: targetPref.backdropGraphicColor || "original",
          logoColor: targetPref.logoColor || it.studioOptions?.logoColor || "black",
          backdropOpacity: targetPref.backdropOpacity ?? 0.68,
          vignette: targetPref.vignette ?? 12,
          customBackdropImage: targetPref.customBackdropImage,
          savedBackdropId: targetPref.savedBackdropId,
        };
        const composed = await composeStudioImage(
          it.originalImage,
          nextOpts,
          settings
        );
        let nextExtras = it.extraImages;
        if (Array.isArray(it.extraImages) && it.extraImages.length > 0) {
          const rebuilt: GallerySubImage[] = [];
          for (const sub of it.extraImages) {
            if (!sub || !isValidGalleryImageSrc(sub.originalImage)) {
              rebuilt.push(sub);
              continue;
            }
            try {
              const subOpts: GalleryStudioOptions = {
                ...DEFAULT_GALLERY_STUDIO_OPTIONS,
                ...(sub.studioOptions || it.studioOptions || {}),
                backdropTheme: targetPref.backdropTheme || "ivory",
                customBackdropColor: targetPref.customBackdropColor,
                backdropGraphicColor: targetPref.backdropGraphicColor || "original",
                logoColor: targetPref.logoColor || sub.studioOptions?.logoColor || "black",
                backdropOpacity: targetPref.backdropOpacity ?? 0.68,
                vignette: targetPref.vignette ?? 12,
                customBackdropImage: targetPref.customBackdropImage,
                savedBackdropId: targetPref.savedBackdropId,
              };
              const subComposed = await composeStudioImage(
                sub.originalImage,
                subOpts,
                settings
              );
              rebuilt.push({
                ...sub,
                processedImage: subComposed.processedDataUrl,
                studioOptions: subOpts,
              });
            } catch {
              rebuilt.push(sub);
            }
          }
          nextExtras = rebuilt;
        }
        updatedMap.set(it.id, {
          ...it,
          processedImage: composed.processedDataUrl,
          studioOptions: nextOpts,
          extraImages: nextExtras,
          lastModified: new Date().toISOString(),
        });
      } catch (err) {
        console.warn("Skipped model re-backdrop:", err);
      }
      setBatchProgress((prev) => ({
        ...prev,
        active: true,
        done: i + 1,
        total: valid.length,
      }));
    }

    const nextItems = items.map((it) => updatedMap.get(it.id) || it);
    await onSaveItems(nextItems);
    setBatchProgress({ active: false, done: 0, total: 0 });
    setIsApplyingBackdrops(false);
    playSuccess();
    hapticNotificationSuccess();
    showToast(
      `تم تحديث خلفية وألوان ${updatedMap.size} من الصور بنجاح.`,
      "success"
    );
  };

  // Single Item Actions
  const handleToggleFavorite = (item: GalleryItem) => {
    const nowIso = new Date().toISOString();
    const next = items.map((it) =>
      it.id === item.id
        ? { ...it, isFavorite: !it.isFavorite, lastModified: nowIso }
        : it
    );
    void onSaveItems(next);
    showToast(
      item.isFavorite ? "تمت الإزالة من المفضلة." : "تمت إضافة الصورة للمفضلة.",
      "info"
    );
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    const nowIso = new Date().toISOString();
    const next = items.map((it) =>
      it.id === deleteTarget.id
        ? { ...it, isDeleted: true, lastModified: nowIso }
        : it
    );
    await onSaveItems(next);
    playError();
    hapticNotificationWarning();
    setDeleteTarget(null);
    showToast("تم حذف الصورة من المعرض.", "info");
  };

  const handleConfirmDeleteSubImage = async () => {
    if (!deleteSubTarget) return;
    const nowIso = new Date().toISOString();
    const updated = items.map((it) => {
      if (it.id !== deleteSubTarget.item.id) return it;
      const remaining = (it.extraImages || []).filter(
        (s) => s.id !== deleteSubTarget.subImageId
      );
      return {
        ...it,
        extraImages: remaining.length > 0 ? remaining : undefined,
        lastModified: nowIso,
      };
    });
    await onSaveItems(updated);
    playError();
    hapticNotificationWarning();
    setDeleteSubTarget(null);
    showToast("تم حذف الصورة الفرعية من الموديل.", "info");
  };

  const handleSetPrimarySubImage = async (
    item: GalleryItem,
    subImageId: string
  ) => {
    const targetSub = (item.extraImages || []).find((s) => s.id === subImageId);
    if (!targetSub) return;
    const nowIso = new Date().toISOString();
    const oldCoverSub: GallerySubImage = {
      id: `sub_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      originalImage: item.originalImage,
      processedImage: item.processedImage,
      studioOptions: item.studioOptions,
      createdAt: item.createdAt,
    };
    const restSubs = (item.extraImages || []).filter((s) => s.id !== subImageId);
    const updated = items.map((it) =>
      it.id === item.id
        ? {
            ...it,
            originalImage: targetSub.originalImage,
            processedImage: targetSub.processedImage,
            studioOptions: targetSub.studioOptions || it.studioOptions,
            extraImages: [oldCoverSub, ...restSubs],
            lastModified: nowIso,
          }
        : it
    );
    await onSaveItems(updated);
    playSuccess();
    showToast("تم تعيين الصورة كغلاف رئيسي للموديل.", "success");
  };

  // Batch Multi-Select Handlers
  const toggleSelectItem = (id: string) => {
    hapticSelectionChanged();
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleBatchCategoryUpdate = async (newCat: string) => {
    if (selectedIds.size === 0) return;
    playClick();
    const nowIso = new Date().toISOString();
    const next = items.map((it) =>
      selectedIds.has(it.id)
        ? { ...it, category: newCat, lastModified: nowIso }
        : it
    );
    await onSaveItems(next);
    playSuccess();
    showToast(`تم تغيير تصنيف ${selectedIds.size} موديلات إلى "${newCat}".`, "success");
    setSelectionMode(false);
    setSelectedIds(new Set());
  };

  const handleMergeSelectedIntoOneModel = async () => {
    const selected = filteredItems.filter((it) => selectedIds.has(it.id));
    if (selected.length < 2) return;
    playClick();
    const [primary, ...others] = selected;
    const mergedExtras: GallerySubImage[] = [...(primary.extraImages || [])];
    for (const o of others) {
      mergedExtras.push({
        id: `sub_${Date.now()}_${o.id.slice(-5)}_${Math.random().toString(36).slice(2, 5)}`,
        originalImage: o.originalImage,
        processedImage: o.processedImage,
        studioOptions: o.studioOptions,
        createdAt: o.createdAt,
      });
      if (Array.isArray(o.extraImages)) {
        mergedExtras.push(...o.extraImages);
      }
    }
    const mergedIdsToRemove = new Set(others.map((o) => o.id));
    const nowIso = new Date().toISOString();
    const next = items.map((it) => {
      if (it.id === primary.id) {
        return {
          ...it,
          extraImages: mergedExtras,
          lastModified: nowIso,
        };
      }
      if (mergedIdsToRemove.has(it.id)) {
        return { ...it, isDeleted: true, lastModified: nowIso };
      }
      return it;
    });
    await onSaveItems(next);
    playSuccess();
    hapticNotificationSuccess();
    showToast(
      `تم دمج ${selected.length} موديلات في "${primary.title}" (${1 + mergedExtras.length} صور).`,
      "success"
    );
    setSelectionMode(false);
    setSelectedIds(new Set());
  };

  const handleShareSelectedBatch = async () => {
    const selected = filteredItems.filter((it) => selectedIds.has(it.id));
    if (selected.length === 0) return;
    playClick();
    const slides = selected.flatMap((it) =>
      getGalleryItemImages(it).map((s) => ({
        id: s.id,
        title: s.title,
        imageSrc: s.displayImage,
      }))
    );
    const ok = await shareGalleryImagesBatchNativeOrWeb(
      slides,
      selected.length === 1 ? selected[0].title : `مجموعة أعمال (${selected.length} موديلات)`,
      `${slides.length} صور من معرض الأعمال`
    );
    if (ok) {
      showToast(`تم تجهيز ${slides.length} صور للمشاركة دفعة واحدة.`, "success");
    } else {
      showToast("تعذر مشاركة الصور المحددة.", "error");
    }
  };

  const handleBatchDeleteConfirm = async () => {
    if (selectedIds.size === 0) return;
    const count = selectedIds.size;
    const nowIso = new Date().toISOString();
    const next = items.map((it) =>
      selectedIds.has(it.id) ? { ...it, isDeleted: true, lastModified: nowIso } : it
    );
    await onSaveItems(next);
    playError();
    hapticNotificationWarning();
    setConfirmBatchDeleteOpen(false);
    setSelectionMode(false);
    setSelectedIds(new Set());
    showToast(`تم حذف ${count} موديلات من المعرض.`, "info");
  };

  if (!isOpen) return null;

  const selectedItemsList = filteredItems.filter((it) => selectedIds.has(it.id));
  const selectedPhotosTotal = selectedItemsList.reduce(
    (sum, it) => sum + Math.max(1, getGalleryItemImageCount(it)),
    0
  );

  return (
    <div className="fixed inset-0 z-[105] bg-slate-950/75 backdrop-blur-sm flex items-center justify-center md:p-4 animate-fade-in">
      <div
        className="bg-slate-50 dark:bg-slate-950 w-full h-full md:max-w-6xl md:h-[92vh] md:rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-800 flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Unified Header */}
        <div className="bg-slate-900 p-4 pt-[calc(1rem+env(safe-area-inset-top))] md:pt-4 flex justify-between items-center text-white shrink-0 shadow-md z-20 gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="bg-slate-800 p-2 rounded-xl text-amber-500 shrink-0">
              <Sparkles size={22} />
            </div>
            <div className="min-w-0">
              <h2 className="font-bold text-base md:text-lg truncate">
                معرض الصور والأعمال
              </h2>
              <p className="text-xs text-slate-400 tabular-nums truncate">
                {activeItems.length} موديل · {totalPhotosCount} صورة · {favoritesCount} مفضلة
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                playClick();
                setSelectionMode((v) => {
                  const next = !v;
                  if (!next) setSelectedIds(new Set());
                  return next;
                });
              }}
              className={`min-h-[40px] px-3 rounded-xl text-xs font-bold flex items-center gap-1.5 transition whitespace-nowrap ${
                selectionMode
                  ? "bg-amber-500 text-slate-950"
                  : "bg-slate-800 hover:bg-slate-700 text-slate-200"
              }`}
            >
              <CheckSquare className="w-4 h-4 shrink-0" />
              <span className="hidden sm:inline">
                {selectionMode ? "إنهاء التحديد" : "تحديد متعدد"}
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                playClick();
                setCompactGrid((v) => !v);
              }}
              title={compactGrid ? "عرض بطاقات كبيرة" : "عرض شبكة مدمجة"}
              className="min-w-[40px] min-h-[40px] rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 flex items-center justify-center transition"
            >
              <LayoutGrid className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={() => {
                playClick();
                onClose();
              }}
              aria-label="إغلاق المعرض"
              className="min-w-[44px] min-h-[44px] hover:bg-white/10 rounded-full transition text-slate-300 hover:text-white flex items-center justify-center"
            >
              <X size={22} />
            </button>
          </div>
        </div>

        {/* Hidden Inputs */}
        <input
          ref={uploadInputRef}
          type="file"
          accept="image/*"
          multiple
          className="hidden"
          onChange={handleFilesSelected}
        />
        <input
          ref={addToModelInputRef}
          type="file"
          accept="image/*"
          multiple
          className="hidden"
          onChange={handleAddPhotosToExistingModel}
        />
        <input
          ref={fallbackCameraInputRef}
          type="file"
          accept="image/*"
          capture="environment"
          className="hidden"
          onChange={handleFilesSelected}
        />
        <input
          ref={backdropUploadRef}
          type="file"
          accept="image/*"
          onChange={handleCustomBackdropFileChange}
          className="hidden"
        />

        {/* Search, Actions & Filters */}
        <div className="bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-4 md:px-6 py-3 space-y-2.5 shrink-0">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[160px]">
              <Search className="w-4 h-4 text-slate-400 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="بحث باسم الموديل أو الملاحظات أو العميل..."
                className="w-full pr-10 pl-9 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-amber-500/40"
              />
              {searchTerm && (
                <button
                  type="button"
                  onClick={() => setSearchTerm("")}
                  title="مسح البحث"
                  className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 p-1 rounded-lg"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={handleCameraCaptureClick}
              className="min-h-[44px] px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 font-bold text-xs flex items-center gap-1.5 shrink-0 shadow-sm transition active:scale-[0.98] whitespace-nowrap"
            >
              <Camera className="w-4 h-4 shrink-0" />
              <span className="hidden sm:inline">تصوير العمل</span>
            </button>

            <button
              type="button"
              onClick={() => {
                playClick();
                uploadInputRef.current?.click();
              }}
              className="min-h-[44px] px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-white font-bold text-xs flex items-center gap-1.5 shrink-0 border border-slate-700 transition active:scale-[0.98] whitespace-nowrap"
            >
              <Upload className="w-4 h-4 shrink-0" />
              <span className="hidden sm:inline">رفع صور</span>
            </button>

            <button
              type="button"
              onClick={() => {
                playClick();
                const currentDefault = loadDefaultGalleryBackdropPref();
                setDefaultBackdropPref(currentDefault);
                setManagerBackdropDraft({
                  backdropTheme: currentDefault?.backdropTheme || "ivory",
                  customBackdropColor: currentDefault?.customBackdropColor,
                  backdropGraphicColor:
                    currentDefault?.backdropGraphicColor || "original",
                  logoColor: currentDefault?.logoColor || "black",
                  backdropOpacity:
                    currentDefault?.backdropOpacity ??
                    DEFAULT_GALLERY_STUDIO_OPTIONS.backdropOpacity,
                  vignette: currentDefault?.vignette ?? 12,
                  customBackdropImage: currentDefault?.customBackdropImage,
                  savedBackdropId: currentDefault?.savedBackdropId,
                });
                setBackdropManagerOpen(true);
              }}
              className="min-h-[44px] px-3 py-2 rounded-xl bg-amber-500/10 hover:bg-amber-500/20 text-amber-800 dark:text-amber-300 font-bold text-xs flex items-center gap-1.5 shrink-0 border border-amber-500/30 transition active:scale-[0.98] whitespace-nowrap"
            >
              <Layers className="w-4 h-4 shrink-0" />
              <span className="hidden md:inline">خلفيات الموديلات</span>
            </button>
          </div>

          {/* Categories + Favorites + Sort Row */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5 touch-pan-x max-w-full">
              <button
                type="button"
                onClick={() => {
                  playClick();
                  hapticSelectionChanged();
                  setOnlyFavorites((v) => !v);
                }}
                className={`min-h-[38px] px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition border ${
                  onlyFavorites
                    ? "bg-amber-500 text-slate-950 border-amber-500 shadow-sm"
                    : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700"
                }`}
              >
                <Star
                  className={`w-3.5 h-3.5 ${
                    onlyFavorites ? "fill-slate-950" : "text-amber-500"
                  }`}
                />
                <span>المفضلة</span>
              </button>

              {CATEGORIES.map((cat) => {
                const active = selectedCategory === cat;
                return (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => {
                      playClick();
                      hapticSelectionChanged();
                      setSelectedCategory(cat);
                    }}
                    className={`min-h-[38px] px-3.5 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap shrink-0 transition border ${
                      active
                        ? "bg-slate-900 dark:bg-amber-500 text-white dark:text-slate-950 border-slate-900 dark:border-amber-500 shadow-sm"
                        : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-200 dark:hover:bg-slate-700"
                    }`}
                  >
                    {cat}
                  </button>
                );
              })}
            </div>

            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as GallerySortOption)}
              aria-label="ترتيب الصور"
              className="min-h-[38px] px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 shrink-0"
            >
              <option value="newest">الأحدث أولاً</option>
              <option value="oldest">الأقدم أولاً</option>
              <option value="favorites">المفضلة أولاً</option>
              <option value="title">ترتيب أبجدي</option>
            </select>
          </div>
        </div>

        {/* Active Customer Filter Banner */}
        {customerFilter && (
          <div className="bg-amber-50 dark:bg-amber-950/30 border-b border-amber-200 dark:border-amber-800/50 px-4 md:px-6 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs shrink-0">
            <div className="flex items-center gap-2 font-bold text-amber-900 dark:text-amber-200">
              <Users className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
              <span>
                ألبوم العميل: {customerFilter.name}
                {customerFilter.phone ? ` · ${customerFilter.phone}` : ""}
              </span>
            </div>
            <button
              type="button"
              onClick={() => {
                playClick();
                setCustomerFilter(null);
                onClearInitialCustomer?.();
              }}
              className="px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-700 text-amber-800 dark:text-amber-300 font-bold hover:bg-amber-100 dark:hover:bg-slate-800 transition"
            >
              عرض كل الصور
            </button>
          </div>
        )}

        {/* Batch Multi-Select Action Bar */}
        {selectionMode && (
          <div className="bg-slate-900 text-white border-b border-slate-800 px-4 md:px-6 py-2.5 flex flex-wrap items-center justify-between gap-2.5 text-xs shrink-0">
            <div className="flex items-center gap-2">
              <span className="font-black text-amber-400 tabular-nums">
                محدد: {selectedIds.size} / {filteredItems.length}
              </span>
              <button
                type="button"
                onClick={() => {
                  if (selectedIds.size === filteredItems.length) {
                    setSelectedIds(new Set());
                  } else {
                    setSelectedIds(new Set(filteredItems.map((it) => it.id)));
                  }
                }}
                className="px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 font-bold"
              >
                {selectedIds.size === filteredItems.length
                  ? "إلغاء تحديد الكل"
                  : "تحديد الكل"}
              </button>
            </div>

            {selectedIds.size > 0 && (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    playClick();
                    setWhatsAppOnlySlideId(null);
                    setWhatsAppTargets(selectedItemsList);
                  }}
                  className="h-9 px-3 rounded-lg bg-emerald-500 hover:bg-emerald-600 text-white font-black flex items-center gap-1.5 whitespace-nowrap tabular-nums"
                >
                  <MessageCircle className="w-3.5 h-3.5" />
                  <span>إرسال واتساب ({selectedPhotosTotal})</span>
                </button>

                <button
                  type="button"
                  onClick={() => void handleShareSelectedBatch()}
                  className="h-9 px-3 rounded-lg bg-sky-500/85 hover:bg-sky-500 text-white font-bold flex items-center gap-1.5 whitespace-nowrap tabular-nums"
                >
                  <Share2 className="w-3.5 h-3.5" />
                  <span>مشاركة ({selectedPhotosTotal})</span>
                </button>

                {selectedIds.size >= 2 && (
                  <button
                    type="button"
                    onClick={() => void handleMergeSelectedIntoOneModel()}
                    className="h-9 px-3 rounded-lg bg-amber-500/20 hover:bg-amber-500/35 border border-amber-400/40 text-amber-200 font-bold flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <Layers className="w-3.5 h-3.5" />
                    <span>دمج في موديل واحد</span>
                  </button>
                )}

                <div className="flex items-center gap-1">
                  <select
                    value={batchCategoryTarget}
                    onChange={(e) => setBatchCategoryTarget(e.target.value)}
                    className="h-9 px-2.5 rounded-lg bg-slate-800 border border-slate-700 text-white text-xs font-bold"
                  >
                    {EDITABLE_CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => void handleBatchCategoryUpdate(batchCategoryTarget)}
                    className="h-9 px-3 rounded-lg bg-white/15 hover:bg-white/25 font-bold whitespace-nowrap"
                  >
                    تغيير التصنيف
                  </button>
                </div>

                <button
                  type="button"
                  disabled={isApplyingBackdrops}
                  onClick={() =>
                    void reApplyBackdropToItems(
                      selectedItemsList,
                      defaultBackdropPref || {
                        backdropTheme:
                          DEFAULT_GALLERY_STUDIO_OPTIONS.backdropTheme,
                        backdropOpacity:
                          DEFAULT_GALLERY_STUDIO_OPTIONS.backdropOpacity,
                        backdropGraphicColor: "original",
                        vignette: DEFAULT_GALLERY_STUDIO_OPTIONS.vignette,
                      }
                    )
                  }
                  className="h-9 px-3 rounded-lg bg-amber-500 hover:bg-amber-600 disabled:opacity-50 text-slate-950 font-black flex items-center gap-1.5 whitespace-nowrap"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>تحديث الخلفية</span>
                </button>

                <button
                  type="button"
                  onClick={() => setConfirmBatchDeleteOpen(true)}
                  className="h-9 px-3 rounded-lg bg-rose-500/85 hover:bg-rose-500 text-white font-bold flex items-center gap-1.5 whitespace-nowrap"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>حذف المحدد</span>
                </button>
              </div>
            )}
          </div>
        )}

        {/* Batch Processing Progress Banner */}
        {batchProgress.active && (
          <div className="bg-amber-50 dark:bg-amber-950/30 border-b border-amber-200 dark:border-amber-800/50 px-4 md:px-6 py-2.5 flex items-center gap-3 text-xs font-bold text-amber-800 dark:text-amber-300 shrink-0">
            <Loader2 className="w-4 h-4 animate-spin shrink-0" />
            <span className="tabular-nums">
              {batchProgress.label || "جاري المعالجة"} ({batchProgress.done} /{" "}
              {batchProgress.total})...
            </span>
          </div>
        )}

        {/* Toast Banner */}
        {toastMsg && (
          <div
            className={`px-4 md:px-6 py-2.5 text-xs md:text-sm font-bold flex items-center justify-between gap-2 border-b shrink-0 ${
              toastMsg.tone === "success"
                ? "bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800"
                : toastMsg.tone === "error"
                ? "bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800"
                : "bg-sky-50 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300 border-sky-200 dark:border-sky-800"
            }`}
          >
            <span>{toastMsg.text}</span>
            <button
              type="button"
              onClick={() => setToastMsg(null)}
              className="p-1 rounded-lg hover:bg-black/5 dark:hover:bg-white/5"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Main Photography Grid */}
        <div className="flex-1 overflow-y-auto p-3.5 md:p-6 custom-scrollbar">
          {filteredItems.length === 0 ? (
            <div className="h-full min-h-[340px] flex flex-col items-center justify-center text-center max-w-md mx-auto py-10">
              <div className="w-20 h-20 rounded-3xl bg-amber-500/10 border border-amber-500/20 flex items-center justify-center text-amber-600 dark:text-amber-400 mb-4">
                <ImagePlus className="w-9 h-9" />
              </div>
              <h3 className="text-lg font-black text-slate-900 dark:text-white mb-2">
                {activeItems.length === 0
                  ? "معرض أعمالك جاهز للبدء"
                  : onlyFavorites
                  ? "لا توجد صور مميزة في المفضلة بعد"
                  : "لا توجد صور مطابقة للبحث"}
              </h3>
              <p className="text-sm text-slate-500 dark:text-slate-400 leading-relaxed mb-6">
                {activeItems.length === 0
                  ? "التقط صورة بالكاميرا أو ارفع صور الملابس من جهازك؛ سيقوم المعرض تلقائياً بتحسين الألوان، عزل الخلفية، وإضافة الباركود والشعار الذهبي."
                  : "جرّب البحث بكلمة أخرى أو تغيير التصنيف المحدد."}
              </p>
              {activeItems.length === 0 && (
                <div className="flex flex-wrap items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={handleCameraCaptureClick}
                    className="min-h-[44px] px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 font-black text-xs flex items-center gap-1.5 shadow-sm"
                  >
                    <Camera className="w-4 h-4" />
                    <span>تصوير عمل الآن</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => uploadInputRef.current?.click()}
                    className="min-h-[44px] px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-white font-bold text-xs flex items-center gap-1.5"
                  >
                    <Upload className="w-4 h-4" />
                    <span>رفع صور من الجهاز</span>
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div
              className={
                compactGrid
                  ? "grid grid-cols-2 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-3 sm:gap-4"
                  : "grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5"
              }
            >
              {filteredItems.map((item, idx) => {
                const dateLabel = new Date(item.createdAt).toLocaleDateString(
                  "ar-EG",
                  {
                    month: "short",
                    day: "numeric",
                    year: "numeric",
                  }
                );
                const isSelected = selectedIds.has(item.id);
                const displaySrc = resolveGalleryItemImage(item);
                const isBroken = !displaySrc || failedCardIds[item.id];
                const photoCount = Math.max(1, getGalleryItemImageCount(item));

                return (
                  <article
                    key={item.id}
                    className={`group min-w-0 bg-white dark:bg-slate-900 rounded-2xl border overflow-hidden shadow-sm hover:shadow-md transition flex flex-col ${
                      isSelected
                        ? "border-amber-500 ring-2 ring-amber-500/40"
                        : "border-slate-200 dark:border-slate-800"
                    }`}
                  >
                    {/* Clean Photography Frame */}
                    <button
                      type="button"
                      onClick={() => {
                        playClick();
                        if (selectionMode) {
                          toggleSelectItem(item.id);
                        } else {
                          // Opening photo in viewer does not trigger vibration
                          setViewerIndex(idx);
                        }
                      }}
                      className="relative aspect-[4/5] w-full bg-slate-100 dark:bg-slate-950 overflow-hidden text-start focus:outline-none"
                    >
                      {!isBroken ? (
                        <img
                          src={displaySrc}
                          alt={item.title}
                          loading="lazy"
                          decoding="async"
                          referrerPolicy="no-referrer"
                          onError={() =>
                            setFailedCardIds((prev) => ({
                              ...prev,
                              [item.id]: true,
                            }))
                          }
                          className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-300"
                        />
                      ) : (
                        <div className="w-full h-full flex flex-col items-center justify-center p-4 text-center gap-2 bg-slate-100 dark:bg-slate-900 text-slate-400">
                          <ImageOff className="w-7 h-7 text-slate-400/70" />
                          <span className="text-xs font-bold text-slate-600 dark:text-slate-300 line-clamp-2">
                            {item.title}
                          </span>
                        </div>
                      )}

                      {photoCount > 1 && (
                        <span className="absolute top-2.5 left-2.5 px-2 py-1 rounded-lg bg-slate-950/85 border border-white/15 text-white text-[10px] font-black flex items-center gap-1 shadow-md tabular-nums">
                          <Layers className="w-3 h-3 text-amber-400" />
                          <span>{photoCount} صور</span>
                        </span>
                      )}

                      {selectionMode && (
                        <span
                          className={`absolute top-2.5 right-2.5 w-7 h-7 rounded-lg border-2 flex items-center justify-center shadow-md transition ${
                            isSelected
                              ? "bg-amber-500 border-amber-500 text-slate-950"
                              : "bg-slate-950/60 border-white/80 text-white"
                          }`}
                        >
                          {isSelected ? (
                            <Check className="w-4 h-4" />
                          ) : (
                            <Square className="w-3.5 h-3.5 opacity-60" />
                          )}
                        </span>
                      )}
                    </button>

                    {/* Clean Unboxed Metadata + Actions */}
                    <div className="p-3 sm:p-3.5 flex flex-col gap-2 min-w-0">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <h4 className="font-bold text-xs sm:text-sm text-slate-900 dark:text-white truncate">
                            {item.title}
                          </h4>
                          <p className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 tabular-nums truncate mt-0.5">
                            {item.category || "عمل تفصيل"} · {dateLabel}
                            {item.customerName ? ` · ${item.customerName}` : ""}
                          </p>
                        </div>

                        <button
                          type="button"
                          onClick={() => {
                            playClick();
                            hapticImpactLight();
                            handleToggleFavorite(item);
                          }}
                          title={
                            item.isFavorite
                              ? "إزالة من المفضلة"
                              : "تمييز كمفضلة"
                          }
                          className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 transition ${
                            item.isFavorite
                              ? "text-amber-500 bg-amber-500/10"
                              : "text-slate-400 hover:text-amber-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                          }`}
                        >
                          <Star
                            className={`w-4 h-4 ${
                              item.isFavorite ? "fill-amber-500" : ""
                            }`}
                          />
                        </button>
                      </div>

                      {!selectionMode && (
                        <div className="flex items-center flex-nowrap gap-1.5 pt-2 pb-1.5 border-t border-slate-100 dark:border-slate-800 overflow-x-auto touch-pan-x overscroll-x-contain gallery-scrollbar-subtle">
                          <button
                            type="button"
                            onClick={() => {
                              playClick();
                              setWhatsAppOnlySlideId(null);
                              setWhatsAppTargets([item]);
                            }}
                            title={
                              photoCount > 1
                                ? `إرسال ${photoCount} صور دفعة واحدة عبر واتساب`
                                : "إرسال عبر واتساب"
                            }
                            className="shrink-0 min-h-[38px] px-2.5 rounded-xl bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-700 dark:text-emerald-400 text-[11px] sm:text-xs font-bold flex items-center justify-center gap-1 transition whitespace-nowrap tabular-nums"
                          >
                            <MessageCircle className="w-3.5 h-3.5 shrink-0" />
                            <span>
                              {photoCount > 1 ? `واتساب (${photoCount})` : "واتساب"}
                            </span>
                          </button>

                          <button
                            type="button"
                            onClick={() => triggerAddPhotosToModel(item)}
                            title="إضافة صور أخرى لنفس الموديل"
                            className="shrink-0 min-w-[38px] min-h-[38px] rounded-xl bg-amber-500/10 hover:bg-amber-500/20 text-amber-700 dark:text-amber-400 flex items-center justify-center transition"
                          >
                            <ImagePlus className="w-3.5 h-3.5" />
                          </button>

                          <button
                            type="button"
                            onClick={() => handleOpenEditInComposer(item)}
                            title="تعديل الاستوديو والفلتر"
                            className="shrink-0 min-w-[38px] min-h-[38px] rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 flex items-center justify-center transition"
                          >
                            <SlidersHorizontal className="w-3.5 h-3.5" />
                          </button>

                          <button
                            type="button"
                            onClick={async () => {
                              playClick();
                              const res = await downloadGalleryImage(item);
                              if (res.message) {
                                showToast(
                                  res.message,
                                  res.saved ? "success" : "error"
                                );
                              }
                            }}
                            title="تنزيل الصورة"
                            className="shrink-0 flex min-w-[38px] min-h-[38px] rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 items-center justify-center transition"
                          >
                            <Download className="w-3.5 h-3.5" />
                          </button>

                          <button
                            type="button"
                            onClick={async () => {
                              playClick();
                              const slides = getGalleryItemImages(item).map((s) => ({
                                id: s.id,
                                title: s.title,
                                imageSrc: s.displayImage,
                              }));
                              const ok = await shareGalleryImagesBatchNativeOrWeb(
                                slides,
                                item.title,
                                photoCount > 1
                                  ? `${item.title} (${photoCount} صور)`
                                  : item.title
                              );
                              if (!ok) {
                                showToast("تعذر مشاركة الصور.", "error");
                              }
                            }}
                            title={
                              photoCount > 1
                                ? `مشاركة كل صور الموديل (${photoCount})`
                                : "مشاركة"
                            }
                            className="shrink-0 min-w-[38px] min-h-[38px] rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 flex items-center justify-center transition"
                          >
                            <Share2 className="w-3.5 h-3.5" />
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              playClick();
                              hapticImpactLight();
                              setDeleteTarget(item);
                            }}
                            title="حذف الموديل"
                            className="shrink-0 min-w-[38px] min-h-[38px] rounded-xl bg-rose-500/10 hover:bg-rose-500/20 text-rose-600 dark:text-rose-400 flex items-center justify-center transition"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Live Web / Desktop Camera Overlay */}
      {liveCameraOpen && (
        <div
          className="fixed inset-0 z-[120] bg-slate-950/95 flex flex-col items-center justify-between p-4"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="w-full max-w-3xl flex items-center justify-between text-white">
            <div className="flex items-center gap-2">
              <Camera className="w-5 h-5 text-amber-400" />
              <span className="font-bold text-sm md:text-base">
                تصوير العمل مباشرة للاستوديو
              </span>
            </div>
            <button
              type="button"
              onClick={() => {
                stopCameraStream();
                setLiveCameraOpen(false);
              }}
              className="min-w-[44px] min-h-[44px] rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="w-full max-w-3xl flex-1 my-4 rounded-3xl bg-black border border-slate-800 overflow-hidden flex items-center justify-center relative">
            {cameraError ? (
              <div className="p-6 text-center max-w-sm">
                <AlertCircle className="w-10 h-10 text-amber-400 mx-auto mb-3" />
                <p className="text-sm text-slate-200 mb-4">{cameraError}</p>
                <button
                  type="button"
                  onClick={() => {
                    stopCameraStream();
                    setLiveCameraOpen(false);
                    fallbackCameraInputRef.current?.click();
                  }}
                  className="min-h-[44px] px-4 py-2 rounded-xl bg-amber-500 text-slate-950 font-bold text-sm"
                >
                  فتح كاميرا الجهاز / اختيار صورة
                </button>
              </div>
            ) : (
              <video
                ref={videoRef}
                poster="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7"
                controls={false}
                disablePictureInPicture
                autoPlay
                playsInline
                muted
                className="w-full h-full object-contain"
              />
            )}
          </div>

          <div className="w-full max-w-3xl flex items-center justify-center gap-4 pb-2">
            <button
              type="button"
              onClick={() => {
                const next =
                  cameraFacing === "environment" ? "user" : "environment";
                setCameraFacing(next);
                void startWebCameraStream(next);
              }}
              className="min-h-[44px] px-4 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-bold flex items-center gap-2"
            >
              <RefreshCw className="w-4 h-4" />
              <span>تبديل الكاميرا</span>
            </button>

            <button
              type="button"
              onClick={handleCaptureFrameFromWebCamera}
              disabled={Boolean(cameraError)}
              className="w-16 h-16 rounded-full bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-slate-950 flex items-center justify-center shadow-lg border-4 border-white"
              aria-label="التقاط صورة"
            >
              <Camera className="w-7 h-7" />
            </button>

            <button
              type="button"
              onClick={() => {
                stopCameraStream();
                setLiveCameraOpen(false);
                fallbackCameraInputRef.current?.click();
              }}
              className="min-h-[44px] px-4 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-bold flex items-center gap-2"
            >
              <Upload className="w-4 h-4" />
              <span>ملف / كاميرا النظام</span>
            </button>
          </div>
        </div>
      )}

      {/* Modular Subcomponents */}
      <GalleryStudioComposer
        state={composerState}
        setState={setComposerState}
        settings={settings}
        databaseRecipients={databaseRecipients}
        existingModels={activeItems.map((it) => ({
          id: it.id,
          title: it.title || "عمل تفصيل",
          count: getGalleryItemImageCount(it),
          category: it.category,
        }))}
        savedBackdrops={savedBackdrops}
        defaultBackdropPref={defaultBackdropPref}
        onTriggerUploadBackdrop={() => backdropUploadRef.current?.click()}
        onPinAsDefaultBackdrop={handlePinAsDefaultBackdrop}
        onResetDefaultBackdrop={handleResetDefaultBackdropToAttached}
        onDeleteBackdrop={(id) => void handleDeleteSavedBackdrop(id)}
        onSaveFinal={handleSaveComposerFinal}
        onToast={showToast}
      />

      <GalleryLightbox
        items={filteredItems}
        viewerIndex={viewerIndex}
        onChangeIndex={setViewerIndex}
        onEdit={handleOpenEditInComposer}
        onDelete={(item) => setDeleteTarget(item)}
        onAddPhotosToModel={triggerAddPhotosToModel}
        onDeleteSubImage={(item, subImageId) =>
          setDeleteSubTarget({ item, subImageId })
        }
        onSetPrimarySubImage={(item, subImageId) =>
          void handleSetPrimarySubImage(item, subImageId)
        }
        onWhatsApp={(item, onlySlideId) => {
          playClick();
          setWhatsAppOnlySlideId(onlySlideId || null);
          setWhatsAppTargets([item]);
        }}
        onToggleFavorite={handleToggleFavorite}
        onToast={showToast}
      />

      <GalleryWhatsAppModal
        target={whatsAppTargets.length === 1 ? whatsAppTargets[0] : null}
        targets={whatsAppTargets}
        initialOnlySlideId={whatsAppOnlySlideId}
        settings={settings}
        databaseRecipients={databaseRecipients}
        onClose={() => {
          setWhatsAppTargets([]);
          setWhatsAppOnlySlideId(null);
        }}
        onAttachCustomer={(itemIds, name, phone) => {
          const idSet = new Set(itemIds);
          const nowIso = new Date().toISOString();
          const updated = items.map((it) =>
            idSet.has(it.id)
              ? {
                  ...it,
                  customerName: name,
                  customerPhone: phone,
                  lastModified: nowIso,
                }
              : it
          );
          void onSaveItems(updated);
        }}
        onToast={showToast}
      />

      {/* Multi-Photo Upload Mode Modal */}
      {pendingBatchUpload && (
        <div
          className="fixed inset-0 z-[145] bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4 animate-fade-in"
          onClick={closePendingBatchUpload}
        >
          <div
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl w-full max-w-lg overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-amber-500/15 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
                  <Layers className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <h3 className="font-black text-sm sm:text-base text-slate-900 dark:text-white truncate">
                    إضافة {pendingBatchUpload.files.length} صور إلى المعرض
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    اختر حفظها كمجموعة صور لنفس الموديل أو منفصلة
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={closePendingBatchUpload}
                className="min-w-[40px] min-h-[40px] rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
                {pendingBatchUpload.previews.map((src, i) => (
                  <img
                    key={i}
                    src={src}
                    alt={`preview-${i + 1}`}
                    className="w-16 h-20 rounded-xl object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                  />
                ))}
                {pendingBatchUpload.files.length > pendingBatchUpload.previews.length && (
                  <div className="w-16 h-20 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 flex items-center justify-center text-xs font-black text-slate-600 dark:text-slate-300 shrink-0 tabular-nums">
                    +{pendingBatchUpload.files.length - pendingBatchUpload.previews.length}
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                    اسم الموديل (للمجموعة)
                  </label>
                  <input
                    type="text"
                    value={pendingBatchUpload.title}
                    onChange={(e) =>
                      setPendingBatchUpload((p) =>
                        p ? { ...p, title: e.target.value } : null
                      )
                    }
                    placeholder="مثال: بدلة كحلي سليم"
                    className="w-full px-3 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                    التصنيف
                  </label>
                  <select
                    value={pendingBatchUpload.category}
                    onChange={(e) =>
                      setPendingBatchUpload((p) =>
                        p ? { ...p, category: e.target.value } : null
                      )
                    }
                    className="w-full px-3 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm font-bold text-slate-900 dark:text-white"
                  >
                    {EDITABLE_CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Add Directly Into An Existing Group */}
              {activeItems.length > 0 && (
                <div className="p-3 rounded-2xl bg-emerald-500/10 border border-emerald-500/25 space-y-2">
                  <label className="text-xs font-black text-emerald-800 dark:text-emerald-300 flex items-center gap-1.5">
                    <ImagePlus className="w-3.5 h-3.5 shrink-0" />
                    <span>وضع الصور داخل مجموعة / موديل موجود</span>
                  </label>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <select
                      value={pendingBatchUpload.targetGroupId}
                      onChange={(e) =>
                        setPendingBatchUpload((p) =>
                          p ? { ...p, targetGroupId: e.target.value } : null
                        )
                      }
                      className="flex-1 min-w-0 px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-emerald-500/35 text-xs font-bold text-slate-900 dark:text-white"
                    >
                      <option value="">اختر المجموعة / الموديل...</option>
                      {activeItems.map((it) => (
                        <option key={it.id} value={it.id}>
                          {it.title} ({getGalleryItemImageCount(it)} صور)
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      disabled={!pendingBatchUpload.targetGroupId}
                      onClick={() => {
                        if (!pendingBatchUpload.targetGroupId) return;
                        playClick();
                        const { files, targetGroupId } = pendingBatchUpload;
                        closePendingBatchUpload();
                        void processBatchToExistingModel(files, targetGroupId);
                      }}
                      className="min-h-[40px] px-4 rounded-xl bg-emerald-500 hover:bg-emerald-600 disabled:opacity-40 text-white font-black text-xs whitespace-nowrap shrink-0 flex items-center justify-center gap-1.5"
                    >
                      <ImagePlus className="w-3.5 h-3.5" />
                      <span>إضافة للمجموعة</span>
                    </button>
                  </div>
                </div>
              )}

              <div className="flex flex-col gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    playClick();
                    const { files, title, category } = pendingBatchUpload;
                    closePendingBatchUpload();
                    void processBatchAsOneModel(files, title, category);
                  }}
                  className="w-full min-h-[46px] px-4 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 font-black text-sm flex items-center justify-center gap-2 shadow-sm"
                >
                  <Layers className="w-4 h-4" />
                  <span>
                    إضافة كمجموعة لموديل واحد ({pendingBatchUpload.files.length} صور)
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    playClick();
                    const { files } = pendingBatchUpload;
                    closePendingBatchUpload();
                    void processBatchAsSeparateModels(files);
                  }}
                  className="w-full min-h-[42px] px-4 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold text-xs flex items-center justify-center gap-2"
                >
                  <Upload className="w-4 h-4" />
                  <span>إضافة كل صورة كموديل منفصل</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      <GalleryBackdropManagerModal
        isOpen={backdropManagerOpen}
        onClose={() => setBackdropManagerOpen(false)}
        draft={managerBackdropDraft}
        onChangeDraft={setManagerBackdropDraft}
        savedBackdrops={savedBackdrops}
        onTriggerUploadBackdrop={() => backdropUploadRef.current?.click()}
        onDeleteBackdrop={(id) => void handleDeleteSavedBackdrop(id)}
        onResetAttachedDefault={handleResetDefaultBackdropToAttached}
        onApplyToExistingModels={(pref) =>
          void reApplyBackdropToItems(activeItems, pref)
        }
        onPinAsDefault={handlePinAsDefaultBackdrop}
        isApplyingBackdrops={isApplyingBackdrops}
      />

      {/* Delete Single Item Confirmation */}
      <ConfirmModal
        isOpen={Boolean(deleteTarget)}
        title="تحذير: حذف الموديل نهائياً"
        message={
          deleteTarget
            ? `هل أنت متأكد من رغبتك في حذف "${deleteTarget.title}" من معرض الأعمال؟\n\nتحذير: لا يمكن التراجع عن الحذف بعد التأكيد، وسيتم إزالة جميع صور هذا الموديل وتعديلات الاستوديو الخاصة بها.`
            : ""
        }
        confirmText="نعم، احذف الموديل"
        cancelText="تراجع"
        variant="danger"
        zIndex={200}
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />

      {/* Delete Single Sub-Image Confirmation */}
      <ConfirmModal
        isOpen={Boolean(deleteSubTarget)}
        title="حذف الصورة الفرعية"
        message={
          deleteSubTarget
            ? `هل تريد حذف هذه الصورة فقط من موديل "${deleteSubTarget.item.title}"؟ ستظل باقي صور الموديل محفوظة.`
            : ""
        }
        confirmText="حذف هذه الصورة"
        cancelText="تراجع"
        variant="danger"
        zIndex={200}
        onConfirm={handleConfirmDeleteSubImage}
        onCancel={() => setDeleteSubTarget(null)}
      />

      {/* Batch Delete Confirmation */}
      <ConfirmModal
        isOpen={confirmBatchDeleteOpen}
        title="تحذير: حذف الموديلات المحددة"
        message={`هل أنت متأكد من رغبتك في حذف ${selectedIds.size} موديلات محددة من معرض الأعمال؟`}
        confirmText="نعم، احذف المحدد"
        cancelText="تراجع"
        variant="danger"
        zIndex={200}
        onConfirm={handleBatchDeleteConfirm}
        onCancel={() => setConfirmBatchDeleteOpen(false)}
      />
    </div>
  );
};

export default GalleryModal;
