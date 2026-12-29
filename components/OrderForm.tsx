import React, {
  useState,
  useEffect,
  useMemo,
  useRef,
  useCallback,
} from "react";
import {
  Order,
  OrderStatus,
  Measurements,
  OrderType,
  InventoryItem,
  InventoryInstance,
  OrderItem,
  Employee,
  GalleryItem,
} from "../types";
import {
  Save,
  X,
  Trash2,
  Loader2,
  Plus,
  History,
  RotateCcw,
  Link as LinkIcon,
  Flame,
  Camera,
  Shirt,
  Scissors,
  User,
  Box,
  Scan,
  UserCheck,
  Activity,
  PenTool,
  CalendarClock,
  Clock,
  ArrowRight,
  PackageOpen,
  Wallet,
  Check,
  Search,
  Image as ImageIcon,
  Eraser,
  AlertCircle,
  QrCode,
  SwitchCamera,
} from "lucide-react";
import ConfirmModal from "./ConfirmModal";
import QRScannerModal from "./QRScannerModal";
import SketchPad from "./SketchPad";
import ImageViewerModal from "./ImageViewerModal";
import { Capacitor } from "@capacitor/core";
import { Filesystem, Directory } from "@capacitor/filesystem";
import { Camera as CapCamera, CameraResultType, CameraSource } from "@capacitor/camera";
import { saveImage } from "../services/imageService";
import { Share } from "@capacitor/share";
import { useBackButton } from "../hooks/useBackButton";
import { useHorizontalSwipe } from "../hooks/useHorizontalSwipe";
import { useAppStore } from "../store/useAppStore";
import {
  hapticSelectionChanged,
  hapticImpact,
  hapticNotificationSuccess,
  hapticNotificationError,
} from "../services/hapticsService";
import {
  playScanSuccess,
  playSuccess,
  playError,
  playClick,
} from "../services/audioService";
import {
  normalizeScannedBarcode,
  registerBarcodeConsumer,
} from "../services/barcodeHardwareService";

const ORDER_TYPE_TABS: OrderType[] = [
  OrderType.TROUSERS,
  OrderType.SHIRT,
  OrderType.SUIT,
];

interface OrderFormProps {
  initialData?: Order | null;
  prefillDraft?: {
    customerName?: string;
    phone?: string;
    notes?: string;
    images?: string[];
    isUrgent?: boolean;
    deliveryDate?: string;
    appointmentTime?: string;
    orderType?: OrderType;
    piecesCount?: number;
    measurements?: Partial<Measurements>;
    attachedItems?: OrderItem[];
  } | null;
  existingOrders?: Order[];
  inventory?: InventoryItem[];
  employees?: Employee[];
  onSave: (order: Order) => void;
  onCancel: () => void;
}

const emptyMeasurements: Measurements = {
  waist: "",
  chest: "",
  shirtLength: "",
  sleeve: "",
  shoulder: "",
  back: "",
  neck: "",
  cuff: "",
  trousersLength: "",
  hips: "",
  legOpening: "",
  crotch: "",
  knee: "",
  thigh: "",
  notes: "",
};

const MEASUREMENT_LABELS: Record<keyof Measurements, string> = {
  waist: "الوسط",
  chest: "الصدر",
  shirtLength: "طول القميص",
  sleeve: "الكم",
  shoulder: "الكتف",
  back: "الظهر",
  neck: "الرقبة",
  cuff: "الأساور",
  hips: "الهانش",
  trousersLength: "طول البنطلون",
  legOpening: "رجل البنطلون",
  crotch: "الحجر",
  knee: "الركبة",
  thigh: "الفخد",
  notes: "ملاحظات",
};

const CATEGORY_LABELS: Record<string, string> = {
  fabric: "قماش",
  accessory: "إكسسوار",
  consumable: "مستلزمات",
  general: "عام",
  service: "خدمة",
};

const getLocalDate = (offsetDays = 0): string => {
  const now = new Date();
  if (offsetDays !== 0) now.setDate(now.getDate() + offsetDays);
  const offset = now.getTimezoneOffset() * 60000;
  return new Date(now.getTime() - offset).toISOString().split("T")[0];
};

const addDaysToYmd = (ymd: string, delta: number): string => {
  const parts = ymd.split("-");
  if (parts.length === 3) {
    const y = parseInt(parts[0], 10);
    const m = parseInt(parts[1], 10) - 1;
    const d = parseInt(parts[2], 10);
    const date = new Date(y, m, d + delta);
    const yr = date.getFullYear();
    const mo = String(date.getMonth() + 1).padStart(2, "0");
    const da = String(date.getDate()).padStart(2, "0");
    return `${yr}-${mo}-${da}`;
  }
  const date = new Date(ymd);
  if (isNaN(date.getTime())) return ymd;
  date.setDate(date.getDate() + delta);
  const yr = date.getFullYear();
  const mo = String(date.getMonth() + 1).padStart(2, "0");
  const da = String(date.getDate()).padStart(2, "0");
  return `${yr}-${mo}-${da}`;
};

const normalizeDigits = (val: string): string =>
  val.replace(/[٠-٩۰-۹]/g, (d) => {
    const map: Record<string, string> = {
      "٠": "0",
      "١": "1",
      "٢": "2",
      "٣": "3",
      "٤": "4",
      "٥": "5",
      "٦": "6",
      "٧": "7",
      "٨": "8",
      "٩": "9",
      "۰": "0",
      "۱": "1",
      "۲": "2",
      "۳": "3",
      "۴": "4",
      "۵": "5",
      "۶": "6",
      "۷": "7",
      "۸": "8",
      "۹": "9",
    };
    return map[d] || d;
  });

const normalizePhone = (raw?: string): string => {
  if (!raw) return "";
  let digits = normalizeDigits(raw).replace(/\D/g, "");
  if (digits.startsWith("0020") && digits.length >= 12) {
    digits = "0" + digits.slice(4);
  } else if (digits.startsWith("20") && digits.length === 12) {
    digits = "0" + digits.slice(2);
  }
  return digits;
};

const hasAnyMeasurementValue = (m?: Measurements | null): boolean => {
  if (!m) return false;
  return Object.entries(m).some(
    ([k, v]) => k !== "notes" && typeof v === "string" && v.trim() !== "",
  );
};

// Time Slots Generator (10 AM to 10 PM)
const TIME_SLOTS = Array.from({ length: 13 }, (_, i) => {
  const hour = i + 10;
  const period = hour >= 12 ? "PM" : "AM";
  const displayHour = hour > 12 ? hour - 12 : hour;
  return {
    id: `${hour}:00`,
    label: `${displayHour}:00 ${period === "AM" ? "ص" : "م"}`,
  };
});

interface UnifiedCustomerMatch {
  key: string;
  name: string;
  phone: string;
  barcode?: string;
  notes?: string;
  ordersCount: number;
  debt: number;
  isRegistered: boolean;
  latestOrder?: Order;
  sameTypeOrder?: Order;
}

const OrderForm: React.FC<OrderFormProps> = ({
  initialData,
  prefillDraft,
  existingOrders = [],
  inventory = [],
  employees = [],
  onSave,
  onCancel,
}) => {
  const settings = useAppStore((s) => s.settings);
  const showDialog = useAppStore((s) => s.showDialog);
  const customers = useAppStore((s) => s.customers);
  const galleryItems = useAppStore((s) => s.galleryItems);
  const buildOrderDirtySignature = useCallback((order: Order): string => {
    const imageSig = (order.images || []).map((img) =>
      typeof img === "string" && img.length > 120
        ? `b64:${img.length}:${img.slice(0, 20)}:${img.slice(-16)}`
        : img
    );
    return JSON.stringify({ ...order, images: imageSig });
  }, []);
  const defaultDepositPercent = Number(settings.defaultDepositPercent) || 0;
  const measurementUnitLabel = settings.measurementUnit === "inch" ? "بوصة" : "سم";
  const defaultOrderDeliveryDays = 5;

  const [formData, setFormData] = useState<Order>(() => ({
    id: Date.now().toString(),
    orderType: OrderType.TROUSERS,
    customerName: "",
    phone: "",
    measurements: { ...emptyMeasurements },
    receivedDate: getLocalDate(0),
    deliveryDate: getLocalDate(defaultOrderDeliveryDays),
    appointmentTime: "",
    status: OrderStatus.PENDING,
    price: "",
    deposit: "",
    discount: "",
    images: [],
    piecesCount: 1,
    history: [],
    isUrgent: false,
    attachedItems: [],
    assigneeId: undefined,
  }));

  const [isProcessingImage, setIsProcessingImage] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [showBodyStats, setShowBodyStats] = useState(false);
  const [showCustomerSuggestions, setShowCustomerSuggestions] = useState(false);

  const [showProductSelector, setShowProductSelector] = useState(false);
  const [productSearch, setProductSearch] = useState("");
  const [productQtyInput, setProductQtyInput] = useState<string>("1");

  const [showGalleryPicker, setShowGalleryPicker] = useState(false);
  const [gallerySearch, setGallerySearch] = useState("");
  const [liveCameraOpen, setLiveCameraOpen] = useState(false);
  const [cameraFacing, setCameraFacing] = useState<"environment" | "user">("environment");
  const [cameraError, setCameraError] = useState<string | null>(null);

  const [showScanner, setShowScanner] = useState(false);
  const [scannerMode, setScannerMode] = useState<"product" | "customer">("product");
  const [showSketchpad, setShowSketchpad] = useState(false);

  const [previewImageIndex, setPreviewImageIndex] = useState<number | null>(null);
  const [imageToDeleteIndex, setImageToDeleteIndex] = useState<number | null>(null);

  const [startStateJson, setStartStateJson] = useState("");
  const [showExitConfirm, setShowExitConfirm] = useState(false);
  const [inlineToast, setInlineToast] = useState<{
    text: string;
    type: "success" | "info" | "error";
  } | null>(null);

  const depositManuallyEditedRef = useRef<boolean>(Boolean(initialData));
  const customerBoxRef = useRef<HTMLDivElement>(null);
  const nameInputRef = useRef<HTMLInputElement>(null);
  const notesTextareaRef = useRef<HTMLTextAreaElement>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const triggerToast = useCallback(
    (text: string, type: "success" | "info" | "error" = "info") => {
      setInlineToast({ text, type });
      setTimeout(() => {
        setInlineToast((prev) => (prev?.text === text ? null : prev));
      }, 3200);
    },
    [],
  );

  // Initialize form from initialData or prefillDraft
  useEffect(() => {
    if (initialData) {
      depositManuallyEditedRef.current = true;
      const cloned: Order = {
        ...initialData,
        measurements: { ...emptyMeasurements, ...(initialData.measurements || {}) },
        images: [...(initialData.images || [])],
        attachedItems: [...(initialData.attachedItems || [])],
        piecesCount: initialData.piecesCount || 1,
      };
      setFormData(cloned);
      setStartStateJson(buildOrderDirtySignature(cloned));
    } else if (prefillDraft) {
      depositManuallyEditedRef.current = false;
      setFormData((prev) => {
        const next: Order = {
          ...prev,
          orderType: prefillDraft.orderType || prev.orderType,
          piecesCount: prefillDraft.piecesCount || prev.piecesCount,
          attachedItems:
            prefillDraft.attachedItems && prefillDraft.attachedItems.length > 0
              ? [...prefillDraft.attachedItems]
              : prev.attachedItems,
          customerName: prefillDraft.customerName || prev.customerName,
          phone: prefillDraft.phone || prev.phone,
          deliveryDate: prefillDraft.deliveryDate || prev.deliveryDate,
          appointmentTime:
            prefillDraft.appointmentTime !== undefined
              ? prefillDraft.appointmentTime
              : prev.appointmentTime,
          isUrgent:
            typeof prefillDraft.isUrgent === "boolean"
              ? prefillDraft.isUrgent
              : prev.isUrgent,
          images:
            prefillDraft.images && prefillDraft.images.length > 0
              ? [...prefillDraft.images]
              : prev.images,
          measurements: {
            ...prev.measurements,
            ...(prefillDraft.measurements || {}),
            notes: prefillDraft.notes
              ? prev.measurements.notes
                ? `${prev.measurements.notes}\n${prefillDraft.notes}`
                : prefillDraft.notes
              : prev.measurements.notes,
          },
        };
        setStartStateJson(buildOrderDirtySignature(next));
        return next;
      });
    } else {
      depositManuallyEditedRef.current = false;
      setStartStateJson(buildOrderDirtySignature(formData));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialData, prefillDraft]);

  // Close customer suggestions on outside pointer interaction (touch & mouse)
  useEffect(() => {
    const handleOutsidePointer = (e: PointerEvent) => {
      if (
        customerBoxRef.current &&
        !customerBoxRef.current.contains(e.target as Node)
      ) {
        setShowCustomerSuggestions(false);
      }
    };
    document.addEventListener("pointerdown", handleOutsidePointer);
    return () => document.removeEventListener("pointerdown", handleOutsidePointer);
  }, []);

  // Build Unified Customer Directory (Manual Customers + Existing Orders)
  const customerDirectory = useMemo<UnifiedCustomerMatch[]>(() => {
    const map = new Map<string, UnifiedCustomerMatch>();

    const findExistingKey = (phoneNorm: string, nameLower: string): string | null => {
      if (phoneNorm) {
        for (const [k, v] of map.entries()) {
          if (normalizePhone(v.phone) === phoneNorm) return k;
        }
      }
      if (nameLower) {
        for (const [k, v] of map.entries()) {
          if (v.name.trim().toLowerCase() === nameLower) return k;
        }
      }
      return null;
    };

    // 1. Registered / Manual Customers
    customers
      .filter((c) => !c.isDeleted && (c.name?.trim() || c.phone?.trim()))
      .forEach((c) => {
        const pNorm = normalizePhone(c.phone);
        const nLower = c.name.trim().toLowerCase();
        const key = pNorm || `name:${nLower}`;
        map.set(key, {
          key,
          name: c.name.trim(),
          phone: c.phone?.trim() || "",
          barcode: c.barcode?.trim() || c.id,
          notes: c.notes,
          ordersCount: 0,
          debt: 0,
          isRegistered: true,
        });
      });

    // 2. Existing Orders (sorted newest first)
    const sortedOrders = existingOrders
      .filter((o) => !o.isDeleted && (o.customerName?.trim() || o.phone?.trim()))
      .slice()
      .sort(
        (a, b) =>
          new Date(b.receivedDate || 0).getTime() -
          new Date(a.receivedDate || 0).getTime(),
      );

    sortedOrders.forEach((o) => {
      const pNorm = normalizePhone(o.phone);
      const nLower = o.customerName.trim().toLowerCase();
      let key = findExistingKey(pNorm, nLower);
      if (!key) {
        key = pNorm || `name:${nLower}`;
        map.set(key, {
          key,
          name: o.customerName.trim(),
          phone: o.phone?.trim() || "",
          ordersCount: 0,
          debt: 0,
          isRegistered: false,
        });
      }

      const entry = map.get(key)!;
      if (!entry.phone && o.phone?.trim()) entry.phone = o.phone.trim();
      entry.ordersCount += 1;

      if (o.id !== formData.id) {
        const p = parseFloat(o.price || "0") || 0;
        const d = parseFloat(o.deposit || "0") || 0;
        const disc = parseFloat(o.discount || "0") || 0;
        entry.debt += Math.max(0, p - disc - d);

        if (hasAnyMeasurementValue(o.measurements)) {
          if (!entry.latestOrder) entry.latestOrder = o;
          if (!entry.sameTypeOrder && o.orderType === formData.orderType) {
            entry.sameTypeOrder = o;
          }
        }
      }
    });

    return Array.from(map.values()).sort(
      (a, b) => b.ordersCount - a.ordersCount || a.name.localeCompare(b.name, "ar"),
    );
  }, [customers, existingOrders, formData.id, formData.orderType]);

  // Matched active customer & previous orders
  const matchedCustomer = useMemo<UnifiedCustomerMatch | null>(() => {
    const nameLower = formData.customerName.trim().toLowerCase();
    const phoneNorm = normalizePhone(formData.phone);
    if (!nameLower && !phoneNorm) return null;

    if (phoneNorm.length >= 6) {
      const byPhone = customerDirectory.find(
        (c) => normalizePhone(c.phone) === phoneNorm,
      );
      if (byPhone) return byPhone;
    }
    if (nameLower.length >= 2) {
      const exactName = customerDirectory.find(
        (c) => c.name.trim().toLowerCase() === nameLower,
      );
      if (exactName) return exactName;
    }
    return null;
  }, [customerDirectory, formData.customerName, formData.phone]);

  const customerHistoryOrders = useMemo(() => {
    const nameLower = formData.customerName.trim().toLowerCase();
    const phoneNorm = normalizePhone(formData.phone);
    if (!nameLower && !phoneNorm) return [];

    return existingOrders
      .filter((o) => {
        if (o.isDeleted || o.id === formData.id) return false;
        const oPhone = normalizePhone(o.phone);
        const oName = o.customerName.trim().toLowerCase();
        if (phoneNorm.length >= 6 && oPhone === phoneNorm) return true;
        if (nameLower && oName === nameLower) return true;
        return false;
      })
      .sort(
        (a, b) =>
          new Date(b.receivedDate || 0).getTime() -
          new Date(a.receivedDate || 0).getTime(),
      );
  }, [existingOrders, formData.customerName, formData.phone, formData.id]);

  const foundPreviousOrder = useMemo(() => {
    if (initialData) return null;
    return (
      matchedCustomer?.sameTypeOrder ||
      matchedCustomer?.latestOrder ||
      customerHistoryOrders.find((o) => hasAnyMeasurementValue(o.measurements)) ||
      null
    );
  }, [initialData, matchedCustomer, customerHistoryOrders]);

  const customerDebt = matchedCustomer?.debt || 0;

  // Filtered Customer Autocomplete Suggestions
  const customerSuggestions = useMemo(() => {
    const nameQuery = formData.customerName.trim().toLowerCase();
    const phoneQuery = normalizePhone(formData.phone);
    const query = nameQuery || phoneQuery;
    if (!query) return customerDirectory.slice(0, 8);
    return customerDirectory
      .filter((c) => {
        const cName = c.name.toLowerCase();
        const cPhone = normalizePhone(c.phone);
        const cBarcode = (c.barcode || "").toLowerCase();
        return (
          (nameQuery && cName.includes(nameQuery)) ||
          (phoneQuery && cPhone.includes(phoneQuery)) ||
          cBarcode.includes(query)
        );
      })
      .slice(0, 8);
  }, [customerDirectory, formData.customerName, formData.phone]);

  const selectCustomerFromDirectory = useCallback(
    (entry: UnifiedCustomerMatch) => {
      playClick();
      hapticSelectionChanged();
      setFormData((prev) => ({
        ...prev,
        customerName: entry.name,
        phone: entry.phone || prev.phone,
      }));
      setShowCustomerSuggestions(false);
      if (entry.sameTypeOrder || entry.latestOrder) {
        triggerToast(`تم اختيار ${entry.name} (يوجد مقاس سابق جاهز للنسخ)`, "info");
      }
    },
    [triggerToast],
  );

  // Auto-recalculate deposit when price/discount changes (unless manually edited)
  useEffect(() => {
    const depositPercent = Number(settings.defaultDepositPercent) || 0;
    if (depositPercent > 0 && !initialData && !depositManuallyEditedRef.current) {
      if (!formData.price) {
        setFormData((prev) => (prev.deposit ? { ...prev, deposit: "" } : prev));
      } else {
        const p = parseFloat(formData.price) || 0;
        const disc = parseFloat(formData.discount || "0") || 0;
        const net = Math.max(0, p - disc);
        const d = Math.round(net * (depositPercent / 100));
        setFormData((prev) => ({
          ...prev,
          deposit: d > 0 ? d.toString() : "",
        }));
      }
    }
  }, [formData.price, formData.discount, settings.defaultDepositPercent, initialData]);

  // Pricing & Balance Calculations
  const priceNum = Math.max(0, parseFloat(formData.price) || 0);
  const discountNum = Math.max(0, parseFloat(formData.discount || "0") || 0);
  const depositNum = Math.max(0, parseFloat(formData.deposit) || 0);
  const attachedItemsTotal = useMemo(
    () =>
      (formData.attachedItems || []).reduce(
        (sum, item) => sum + item.price * item.quantity,
        0,
      ),
    [formData.attachedItems],
  );
  const netAfterDiscount = Math.max(0, priceNum - discountNum);
  const remainingAmount = netAfterDiscount - depositNum;

  const isDirty = useMemo(
    () =>
      Boolean(
        startStateJson &&
          buildOrderDirtySignature(formData) !== startStateJson,
      ),
    [formData, startStateJson, buildOrderDirtySignature],
  );

  const handleAttemptClose = useCallback(() => {
    if (isDirty) {
      setShowExitConfirm(true);
    } else {
      onCancel();
    }
  }, [isDirty, onCancel]);

  const stopCameraStream = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      stopCameraStream();
    };
  }, [stopCameraStream]);

  // Strict LIFO Back Button registration (base priority 0 so child modals always close first)
  useBackButton(handleAttemptClose, true, 0);
  useBackButton(() => setShowHistory(false), showHistory, 25);
  useBackButton(() => setShowBodyStats(false), showBodyStats, 25);
  useBackButton(() => setShowProductSelector(false), showProductSelector, 30);
  useBackButton(() => setShowGalleryPicker(false), showGalleryPicker, 30);
  useBackButton(
    () => {
      stopCameraStream();
      setLiveCameraOpen(false);
    },
    liveCameraOpen,
    35,
  );

  const handleSubmit = useCallback(
    (e?: React.FormEvent | React.MouseEvent) => {
      if (e) e.preventDefault();

      const nameStr = formData.customerName?.trim();
      if (!nameStr) {
        playError();
        hapticNotificationError();
        showDialog({
          title: "بيانات ناقصة",
          message: "يرجى إدخال اسم العميل أولاً لحفظ الطلب.",
          variant: "info",
        });
        nameInputRef.current?.focus();
        return;
      }

      if (discountNum > priceNum && priceNum > 0) {
        playError();
        showDialog({
          title: "مراجعة الخصم",
          message: "قيمة الخصم أكبر من السعر الكلي للطلب. يرجى تعديل القيمة.",
          variant: "info",
        });
        return;
      }

      if (
        formData.receivedDate &&
        formData.deliveryDate &&
        formData.deliveryDate < formData.receivedDate
      ) {
        playError();
        showDialog({
          title: "تاريخ التسليم غير منطقي",
          message: "تاريخ التسليم المحدد أقدم من تاريخ الاستلام. يرجى تصحيح التاريخ.",
          variant: "info",
        });
        return;
      }

      const hasAnyMeasurement = hasAnyMeasurementValue(formData.measurements);
      const hasNotes = Boolean(formData.measurements.notes?.trim());
      const hasPrice = Boolean(formData.price?.trim() && parseFloat(formData.price) > 0);
      const hasAttachedItems = Boolean(
        formData.attachedItems && formData.attachedItems.length > 0,
      );
      const hasPhone = Boolean(formData.phone?.trim());
      const hasImages = Boolean(formData.images && formData.images.length > 0);

      if (
        !hasAnyMeasurement &&
        !hasNotes &&
        !hasPrice &&
        !hasAttachedItems &&
        !hasPhone &&
        !hasImages
      ) {
        playError();
        hapticNotificationError();
        showDialog({
          title: "طلب فارغ",
          message:
            "لا يمكن حفظ الطلب فارغاً بدون قياسات أو أسعار أو رقم هاتف أو صور.",
          variant: "danger",
        });
        return;
      }

      const cleanedOrder: Order = {
        ...formData,
        customerName: nameStr,
        phone: normalizeDigits(formData.phone).trim(),
        price: formData.price ? normalizeDigits(formData.price).trim() : "",
        deposit: formData.deposit ? normalizeDigits(formData.deposit).trim() : "",
        discount: formData.discount
          ? normalizeDigits(formData.discount).trim()
          : "",
        piecesCount: Math.max(1, formData.piecesCount || 1),
      };

      playSuccess();
      hapticNotificationSuccess();
      onSave(cleanedOrder);
    },
    [formData, discountNum, priceNum, onSave, showDialog],
  );

  // Global Save Shortcut (Ctrl+S / app-shortcut)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const isOverlayOpen =
        showProductSelector ||
        showGalleryPicker ||
        liveCameraOpen ||
        showScanner ||
        showSketchpad ||
        previewImageIndex !== null ||
        showExitConfirm ||
        showHistory ||
        showBodyStats;

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        if (!isOverlayOpen) {
          e.preventDefault();
          handleSubmit();
        }
      }
    };

    const handleShortcut = (e: Event) => {
      const customEvent = e as CustomEvent;
      if (customEvent.detail?.action === "save") {
        handleSubmit();
      } else if (customEvent.detail?.action === "close") {
        handleAttemptClose();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("app-shortcut", handleShortcut);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("app-shortcut", handleShortcut);
    };
  }, [
    handleSubmit,
    handleAttemptClose,
    showProductSelector,
    showGalleryPicker,
    liveCameraOpen,
    showScanner,
    showSketchpad,
    previewImageIndex,
    showExitConfirm,
    showHistory,
    showBodyStats,
  ]);

  const handleChange = (field: keyof Order, value: any) => {
    setFormData((prev) => {
      const next = { ...prev, [field]: value };
      if (field === "receivedDate" && value && !initialData) {
        next.deliveryDate = addDaysToYmd(value, defaultOrderDeliveryDays);
      }
      return next;
    });
  };

  const handleNameChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value;
    setShowCustomerSuggestions(true);
    setFormData((prev) => {
      const match = customerDirectory.find(
        (c) => c.name.trim().toLowerCase() === val.trim().toLowerCase(),
      );
      const newPhone = match && match.phone && !prev.phone ? match.phone : prev.phone;
      return { ...prev, customerName: val, phone: newPhone };
    });
  };

  const handlePhoneChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = normalizeDigits(e.target.value);
    const valNorm = normalizePhone(val);
    setFormData((prev) => {
      const match =
        valNorm.length >= 6
          ? customerDirectory.find((c) => normalizePhone(c.phone) === valNorm)
          : undefined;
      const newName =
        match && match.name && !prev.customerName ? match.name : prev.customerName;
      return { ...prev, phone: val, customerName: newName };
    });
  };

  const handleMeasurementChange = (field: keyof Measurements, value: string) => {
    const normalized = field === "notes" ? value : normalizeDigits(value);
    setFormData((prev) => ({
      ...prev,
      measurements: { ...prev.measurements, [field]: normalized },
    }));
  };

  // Measurement fields filtered by order type
  const fields = useMemo(() => {
    const custom = settings?.customMeasurementLabels || {};
    const common = [{ l: custom.waist || "الوسط", k: "waist" }];
    const trousers = [
      { l: custom.hips || "الهانش", k: "hips" },
      { l: custom.trousersLength || "طول البنطلون", k: "trousersLength" },
      { l: custom.legOpening || "رجل البنطلون", k: "legOpening" },
      { l: custom.crotch || "الحجر", k: "crotch" },
      { l: custom.knee || "الركبة", k: "knee" },
      { l: custom.thigh || "الفخد", k: "thigh" },
    ];
    const shirt = [
      { l: custom.chest || "الصدر", k: "chest" },
      { l: custom.shirtLength || "طول القميص", k: "shirtLength" },
      { l: custom.sleeve || "الكم", k: "sleeve" },
      { l: custom.shoulder || "الكتف", k: "shoulder" },
      { l: custom.back || "الظهر", k: "back" },
      { l: custom.neck || "الرقبة", k: "neck" },
      { l: custom.cuff || "الأساور", k: "cuff" },
    ];
    if (formData.orderType === OrderType.TROUSERS) return [...common, ...trousers];
    if (formData.orderType === OrderType.SHIRT) return [...common, ...shirt];
    return [...common, ...trousers, ...shirt];
  }, [formData.orderType, settings?.customMeasurementLabels]);

  const filledMeasurementCount = useMemo(
    () =>
      fields.filter((f) => {
        const val = formData.measurements[f.k as keyof Measurements];
        return typeof val === "string" && val.trim() !== "";
      }).length,
    [fields, formData.measurements],
  );

  // Move focus smoothly to next measurement input on Enter
  const handleMeasurementKeyDown = (
    e: React.KeyboardEvent<HTMLInputElement>,
    idx: number,
  ) => {
    if (e.key === "Enter") {
      e.preventDefault();
      const nextField = fields[idx + 1];
      if (nextField) {
        const nextEl = document.getElementById(`measure-${nextField.k}`);
        nextEl?.focus();
      } else {
        notesTextareaRef.current?.focus();
      }
    }
  };

  const applyMeasurementsFromOrder = (sourceOrder: Order) => {
    playClick();
    hapticImpact();
    setFormData((prev) => ({
      ...prev,
      measurements: {
        ...emptyMeasurements,
        ...sourceOrder.measurements,
        notes: prev.measurements.notes?.trim()
          ? prev.measurements.notes
          : sourceOrder.measurements.notes || "",
      },
    }));
    triggerToast(
      `تم نسخ مقاسات ${sourceOrder.customerName} (${sourceOrder.receivedDate})`,
      "success",
    );
  };

  const handleClearMeasurements = () => {
    playClick();
    hapticImpact();
    setFormData((prev) => ({
      ...prev,
      measurements: {
        ...emptyMeasurements,
        notes: prev.measurements.notes,
      },
    }));
    triggerToast("تم تصفير حقول المقاسات", "info");
  };

  // Track already-used barcodes inside current order to avoid duplicate allocation
  const usedBarcodesInOrder = useMemo(() => {
    const set = new Set<string>();
    (formData.attachedItems || []).forEach((oi) => {
      if (oi.instanceBarcodes && oi.instanceBarcodes.length > 0) {
        oi.instanceBarcodes.forEach((b) => set.add(b));
      } else if (oi.instanceBarcode && oi.instanceBarcode !== "SERVICE") {
        set.add(oi.instanceBarcode);
      }
    });
    return set;
  }, [formData.attachedItems]);

  const getAvailableInstancesForOrder = useCallback(
    (item: InventoryItem): InventoryInstance[] => {
      return (item.instances || [])
        .filter((inst) => {
          const isHeldByThisOrder =
            inst.status === "sold" && inst.soldToOrderId === formData.id;
          const usable = inst.status === "available" || isHeldByThisOrder;
          return usable && !usedBarcodesInOrder.has(inst.barcode);
        })
        .sort((a, b) => a.serial - b.serial);
    },
    [formData.id, usedBarcodesInOrder],
  );

  const handleAddProduct = useCallback(
    (item: InventoryItem, specificInstance?: InventoryInstance, explicitQty?: number) => {
      const parsedQty =
        explicitQty ??
        parseFloat(normalizeDigits(productQtyInput).replace(",", "."));
      const qty = Number.isFinite(parsedQty) && parsedQty > 0 ? parsedQty : 1;

      const availableInstances = getAvailableInstancesForOrder(item);

      if (!item.isService) {
        if (specificInstance) {
          if (usedBarcodesInOrder.has(specificInstance.barcode)) {
            playError();
            triggerToast("هذه القطعة مضافة بالفعل لهذا الطلب", "error");
            return;
          }
        } else {
          const requiredUnits =
            item.category === "fabric"
              ? 1
              : Number.isInteger(qty)
                ? qty
                : Math.ceil(qty);
          if (availableInstances.length < requiredUnits) {
            playError();
            showDialog({
              title: "رصيد غير كافٍ",
              message:
                availableInstances.length === 0
                  ? `لا توجد قطع متاحة من "${item.name}".`
                  : `المتاح حالياً من "${item.name}" هو ${availableInstances.length} فقط.`,
              variant: "info",
            });
            return;
          }
        }
      }

      let primaryBarcode = "SERVICE";
      let instanceBarcodes: string[] | undefined = undefined;

      if (!item.isService) {
        if (specificInstance) {
          primaryBarcode = specificInstance.barcode;
          instanceBarcodes = [specificInstance.barcode];
        } else if (item.category === "fabric") {
          primaryBarcode = availableInstances[0].barcode;
          instanceBarcodes = [availableInstances[0].barcode];
        } else {
          const count = Math.max(1, Math.round(qty));
          const chosen = availableInstances.slice(0, count);
          primaryBarcode = chosen[0].barcode;
          instanceBarcodes = chosen.map((c) => c.barcode);
        }
      }

      const newItem: OrderItem = {
        itemId: item.id,
        itemName: item.name,
        instanceBarcode: primaryBarcode,
        instanceBarcodes,
        price: item.sellingPrice,
        quantity: qty,
      };

      setFormData((prev) => {
        const newItems = [...(prev.attachedItems || []), newItem];
        const currentPrice = parseFloat(prev.price) || 0;
        const nextPrice = Math.round((currentPrice + item.sellingPrice * qty) * 100) / 100;
        return {
          ...prev,
          attachedItems: newItems,
          price: nextPrice > 0 ? nextPrice.toString() : prev.price,
        };
      });

      playScanSuccess();
      hapticSelectionChanged();
      setShowProductSelector(false);
      setProductQtyInput("1");
      setProductSearch("");
      triggerToast(`تم إرفاق "${item.name}" بالطلب`, "success");
    },
    [
      productQtyInput,
      getAvailableInstancesForOrder,
      usedBarcodesInOrder,
      showDialog,
      triggerToast,
    ],
  );

  const handleRemoveProduct = (index: number) => {
    playClick();
    hapticImpact();
    setFormData((prev) => {
      const items = prev.attachedItems || [];
      const itemToRemove = items[index];
      if (!itemToRemove) return prev;
      const newItems = items.filter((_, i) => i !== index);
      const currentPrice = parseFloat(prev.price) || 0;
      const deducted =
        Math.round(
          Math.max(0, currentPrice - itemToRemove.price * itemToRemove.quantity) *
            100,
        ) / 100;
      return {
        ...prev,
        attachedItems: newItems,
        price: deducted > 0 ? deducted.toString() : "",
      };
    });
  };

  // Unified Scan Handler (supports both Customer Cards and Inventory Items)
  const handleScan = useCallback(
    (rawCode: string, modeOverride?: "product" | "customer") => {
      const code = normalizeScannedBarcode(rawCode);
      if (!code) return;
      const cleanToken = code.replace(/^CUST:/i, "").trim();
      const lower = cleanToken.toLowerCase();
      const mode = modeOverride || scannerMode;

      // 1. Check Customer Card if in customer mode OR code starts with CUST:
      if (mode === "customer" || /^CUST:/i.test(code)) {
        const custMatch = customerDirectory.find((c) => {
          const bc = (c.barcode || "").toLowerCase();
          const ph = normalizePhone(c.phone);
          return (
            (bc && bc === lower) ||
            (ph && ph === normalizePhone(cleanToken)) ||
            c.name.trim().toLowerCase() === lower
          );
        });
        if (custMatch) {
          selectCustomerFromDirectory(custMatch);
          setShowScanner(false);
          playScanSuccess();
          hapticNotificationSuccess();
          return;
        }
        if (mode === "customer") {
          playError();
          hapticNotificationError();
          showDialog({
            title: "كارت العميل غير مسجل",
            message: `لم يتم العثور على عميل مسجل بالكود "${cleanToken}".`,
            variant: "info",
          });
          return;
        }
      }

      // 2. Match exact available/held inventory instance barcode
      const activeInventory = inventory.filter(
        (i) => !i.isDeleted && !i.isDisabled,
      );
      for (const invItem of activeInventory) {
        const instMatch = invItem.instances.find(
          (inst) =>
            inst.barcode.toLowerCase() === lower &&
            (inst.status === "available" ||
              (inst.status === "sold" && inst.soldToOrderId === formData.id)),
        );
        if (instMatch) {
          handleAddProduct(invItem, instMatch, 1);
          setShowScanner(false);
          return;
        }
      }

      // 3. Match inventory item base prefix or ID
      const prefixItem = activeInventory.find(
        (invItem) =>
          (invItem.baseBarcodePrefix &&
            invItem.baseBarcodePrefix.toLowerCase() === lower) ||
          invItem.id.toLowerCase() === lower,
      );
      if (prefixItem) {
        handleAddProduct(prefixItem, undefined, 1);
        setShowScanner(false);
        return;
      }

      // 4. Fallback: check customer card even in product mode
      const fallbackCust = customerDirectory.find(
        (c) => (c.barcode || "").toLowerCase() === lower,
      );
      if (fallbackCust) {
        selectCustomerFromDirectory(fallbackCust);
        setShowScanner(false);
        playScanSuccess();
        return;
      }

      playError();
      hapticNotificationError();
      showDialog({
        title: "الباركود غير متاح",
        message: "الصنف غير موجود بالمخزن أو القطعة مباعة بالفعل.",
        variant: "danger",
      });
    },
    [
      scannerMode,
      customerDirectory,
      selectCustomerFromDirectory,
      inventory,
      formData.id,
      handleAddProduct,
      showDialog,
    ],
  );

  // Register Hardware Barcode Scanner while OrderForm is open (yields to child overlays)
  useEffect(() => {
    const isChildScannerBlocking =
      showScanner ||
      showProductSelector ||
      showGalleryPicker ||
      liveCameraOpen ||
      showSketchpad ||
      showHistory ||
      showBodyStats ||
      previewImageIndex !== null ||
      showExitConfirm;
    if (isChildScannerBlocking) return;

    return registerBarcodeConsumer(
      (scannedCode) => {
        handleScan(scannedCode);
      },
      { priority: 35, allowInsideInput: false },
    );
  }, [
    handleScan,
    showScanner,
    showProductSelector,
    showGalleryPicker,
    liveCameraOpen,
    showSketchpad,
    showHistory,
    showBodyStats,
    previewImageIndex,
    showExitConfirm,
  ]);

  // Suggested Delivery Date Calculation (respecting lead days, active load & Friday off)
  const ordersOnSelectedDate = useMemo(
    () =>
      existingOrders.filter(
        (o) =>
          !o.isDeleted &&
          o.id !== formData.id &&
          o.deliveryDate === formData.deliveryDate,
      ).length,
    [existingOrders, formData.id, formData.deliveryDate],
  );

  const suggestDate = () => {
    playClick();
    hapticImpact();
    const activeOrdersCount = existingOrders.filter(
      (o) =>
        !o.isDeleted &&
        (o.status === OrderStatus.IN_PROGRESS || o.status === OrderStatus.PENDING),
    ).length;
    const baseDays = Math.max(2, defaultOrderDeliveryDays);
    const daysToAdd = baseDays + Math.floor(activeOrdersCount / 4);
    const date = new Date();
    date.setDate(date.getDate() + daysToAdd);

    // Skip Friday (day 5)
    if (date.getDay() === 5) date.setDate(date.getDate() + 1);

    const offset = date.getTimezoneOffset() * 60000;
    const localDate = new Date(date.getTime() - offset)
      .toISOString()
      .split("T")[0];

    setFormData((prev) => ({ ...prev, deliveryDate: localDate }));
    triggerToast(`تم اقتراح موعد التسليم: ${localDate}`, "info");
  };

  // Occupied Time Slots on selected date
  const occupiedSlots = useMemo(() => {
    const map = new Map<string, string>();
    if (!formData.deliveryDate) return map;
    existingOrders.forEach((o) => {
      if (
        !o.isDeleted &&
        o.id !== formData.id &&
        o.deliveryDate === formData.deliveryDate &&
        o.appointmentTime
      ) {
        map.set(o.appointmentTime, o.customerName);
      }
    });
    return map;
  }, [formData.deliveryDate, formData.id, existingOrders]);

  // Image Handlers (Multi-file, Native Camera, SketchPad, Gallery Import)
  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files;
    if (!fileList?.length) return;
    const files = Array.from(fileList);
    e.target.value = "";
    setIsProcessingImage(true);
    try {
      const newImages: string[] = [];
      for (const file of files) {
        const path = await saveImage(file);
        newImages.push(path);
      }
      setFormData((prev) => ({
        ...prev,
        images: [...prev.images, ...newImages],
      }));
      playSuccess();
    } catch (err) {
      console.error(err);
      showDialog({
        title: "خطأ",
        message: "فشل حفظ الصورة",
        variant: "danger",
      });
    } finally {
      setIsProcessingImage(false);
    }
  };

  const startWebCameraStream = useCallback(
    async (facing: "environment" | "user") => {
      stopCameraStream();
      setCameraError(null);
      if (
        typeof navigator === "undefined" ||
        !navigator.mediaDevices ||
        !navigator.mediaDevices.getUserMedia
      ) {
        setCameraError(
          "المتصفح لا يدعم تشغيل الكاميرا المباشرة هنا. يمكنك اختيار صورة من الملفات.",
        );
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: facing },
            width: { ideal: 1600 },
            height: { ideal: 1200 },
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
          "تعذر الوصول للكاميرا. تأكد من منح إذن الكاميرا أو اختر صورة من الجهاز.",
        );
      }
    },
    [stopCameraStream],
  );

  const handleCaptureFrameFromWebCamera = async () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) return;
    playClick();
    hapticImpact();
    setIsProcessingImage(true);
    try {
      const canvas = document.createElement("canvas");
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, "image/jpeg", 0.9),
      );
      if (blob) {
        const file = new File([blob], `order-cam-${Date.now()}.jpg`, {
          type: "image/jpeg",
        });
        const savedPath = await saveImage(file);
        setFormData((prev) => ({
          ...prev,
          images: [...prev.images, savedPath],
        }));
        playSuccess();
      }
    } finally {
      setIsProcessingImage(false);
      stopCameraStream();
      setLiveCameraOpen(false);
    }
  };

  const handleNativeOrQuickCamera = async () => {
    playClick();
    hapticImpact();
    if (Capacitor.isNativePlatform()) {
      try {
        const perm = await CapCamera.checkPermissions().catch(() => null);
        if (perm && perm.camera !== "granted") {
          const req = await CapCamera.requestPermissions({
            permissions: ["camera"],
          }).catch(() => null);
          if (req && req.camera === "denied") {
            showDialog({
              title: "إذن الكاميرا مطلوب",
              message: "يرجى تفعيل إذن الكاميرا للتطبيق من إعدادات الهاتف للتصوير.",
              variant: "info",
            });
            return;
          }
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
          const res = await fetch(photo.dataUrl);
          const blob = await res.blob();
          const file = new File([blob], `order-cam-${Date.now()}.jpg`, {
            type: "image/jpeg",
          });
          const savedPath = await saveImage(file);
          setFormData((prev) => ({
            ...prev,
            images: [...prev.images, savedPath],
          }));
          playSuccess();
        }
      } catch (err: any) {
        const msg = String(err?.message || "").toLowerCase();
        if (!msg.includes("cancel")) {
          document.getElementById("order-camera-input")?.click();
        }
      } finally {
        setIsProcessingImage(false);
      }
      return;
    }

    // Web / PWA / Electron Desktop: Live Webcam Capture modal with file-input fallback
    if (
      typeof navigator !== "undefined" &&
      typeof navigator.mediaDevices?.getUserMedia === "function"
    ) {
      setLiveCameraOpen(true);
      setTimeout(() => {
        void startWebCameraStream(cameraFacing);
      }, 60);
    } else {
      document.getElementById("order-camera-input")?.click();
    }
  };

  const handleSketchSave = (imagePath: string) => {
    setFormData((prev) => ({ ...prev, images: [...prev.images, imagePath] }));
    playSuccess();
  };

  const handleAttachGalleryPhoto = (item: GalleryItem) => {
    const img = item.processedImage || item.originalImage;
    if (!img) return;
    setFormData((prev) => {
      if (prev.images.includes(img)) return prev;
      return { ...prev, images: [...prev.images, img] };
    });
    playSuccess();
    hapticSelectionChanged();
    setShowGalleryPicker(false);
    triggerToast(`تم إرفاق "${item.title}" من معرض الأعمال`, "success");
  };

  const confirmDeleteImage = () => {
    if (imageToDeleteIndex !== null) {
      setFormData((prev) => {
        const nextImages = prev.images.filter((_, i) => i !== imageToDeleteIndex);
        if (nextImages.length === 0) {
          setPreviewImageIndex(null);
        } else if (
          previewImageIndex !== null &&
          previewImageIndex >= nextImages.length
        ) {
          setPreviewImageIndex(nextImages.length - 1);
        }
        return { ...prev, images: nextImages };
      });
      setImageToDeleteIndex(null);
    }
  };

  const restoreVersion = (snapshot: Order) => {
    playClick();
    hapticImpact();
    setFormData((prev) => ({
      ...snapshot,
      history: prev.history,
      id: prev.id,
    }));
    setShowHistory(false);
    triggerToast("تمت استعادة النسخة السابقة للطلب", "info");
  };

  const handleDownloadImage = async (src: string) => {
    const fileName = `order-image-${Date.now()}.jpg`;
    if (Capacitor.isNativePlatform()) {
      try {
        await Filesystem.requestPermissions().catch(() => {});
        const base64Data = src.includes(",") ? src.split(",")[1] : src;
        await Filesystem.writeFile({
          path: `Andrew_Media/${fileName}`,
          data: base64Data,
          directory: Directory.Documents,
          recursive: true,
        });
        showDialog({
          title: "تم الحفظ",
          message: "تم حفظ الصورة في مجلد المستندات.",
          variant: "success",
        });
      } catch (e) {
        console.error(e);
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
        const fileName = `share-image-${Date.now()}.jpg`;
        const result = await Filesystem.writeFile({
          path: fileName,
          data: base64Data,
          directory: Directory.Cache,
        });
        await Share.share({
          title: `صورة طلب - ${formData.customerName || "عميل"}`,
          url: result.uri,
        });
      } catch (e: any) {
        if (!String(e?.message || "").toLowerCase().includes("cancel") && e?.name !== "AbortError") {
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
          const file = new File([blob], "order-photo.jpg", { type: "image/jpeg" });
          if (navigator.canShare ? navigator.canShare({ files: [file] }) : true) {
            await navigator.share({ files: [file] });
            return;
          }
        }
        await handleDownloadImage(src);
      } catch (e: any) {
        if (e?.name !== "AbortError" && !String(e?.message || "").toLowerCase().includes("cancel")) {
          console.error(e);
        }
      }
    }
  };

  const switchOrderTypeByStep = useCallback((step: 1 | -1) => {
    setFormData((prev) => {
      const idx = ORDER_TYPE_TABS.indexOf(prev.orderType);
      if (idx === -1) return prev;
      const nextIdx = idx + step;
      if (nextIdx < 0 || nextIdx >= ORDER_TYPE_TABS.length) return prev;
      hapticSelectionChanged();
      return { ...prev, orderType: ORDER_TYPE_TABS[nextIdx] };
    });
  }, []);

  const orderTypeSwipeHandlers = useHorizontalSwipe({
    onNext: () => switchOrderTypeByStep(1),
    onPrev: () => switchOrderTypeByStep(-1),
    enabled:
      !showProductSelector &&
      !showGalleryPicker &&
      !liveCameraOpen &&
      !showScanner &&
      !showSketchpad &&
      !showHistory &&
      !showBodyStats &&
      previewImageIndex === null,
    isRtl: true,
  });

  const activeInventoryList = useMemo(
    () =>
      inventory.filter(
        (i) =>
          !i.isDeleted &&
          !i.isDisabled &&
          (i.name.toLowerCase().includes(productSearch.toLowerCase()) ||
            (i.baseBarcodePrefix || "")
              .toLowerCase()
              .includes(productSearch.toLowerCase())),
      ),
    [inventory, productSearch],
  );

  const activeGalleryList = useMemo(
    () =>
      (galleryItems || []).filter((g) => {
        if (g.isDeleted) return false;
        const q = gallerySearch.trim().toLowerCase();
        if (!q) return true;
        return (
          (g.title || "").toLowerCase().includes(q) ||
          (g.customerName || "").toLowerCase().includes(q) ||
          (g.category || "").toLowerCase().includes(q)
        );
      }),
    [galleryItems, gallerySearch],
  );

  const inputBaseClass =
    "w-full min-h-[44px] px-3.5 py-2.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl text-slate-900 dark:text-slate-100 placeholder-slate-400 focus:outline-none focus:border-amber-500 focus:ring-2 focus:ring-amber-500/20 transition-all font-medium text-base";
  const measurementInputClass =
    "w-full min-h-[46px] px-2 py-2 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl text-center text-slate-900 dark:text-slate-100 font-bold tabular-nums focus:outline-none focus:border-amber-500 focus:ring-2 focus:ring-amber-500/20 transition-all text-lg";
  const labelClass =
    "text-xs font-bold text-slate-600 dark:text-slate-400 mb-1.5 block";
  const isUrgentDisabled =
    formData.status === OrderStatus.COMPLETED ||
    formData.status === OrderStatus.DELIVERED;

  return (
    <div className="fixed inset-0 bg-black/65 backdrop-blur-sm flex items-center justify-center z-50 md:p-4 lg:p-6 animate-fade-in">
      <div className="bg-white dark:bg-slate-900 w-full h-full md:h-[92vh] md:rounded-3xl md:max-w-5xl shadow-2xl border border-slate-200 dark:border-slate-800 overflow-hidden flex flex-col relative">
        {/* Compact Top App Header */}
        <div className="bg-slate-900 px-4 py-3 pt-[calc(0.75rem+env(safe-area-inset-top))] md:pt-3.5 flex justify-between items-center text-white shrink-0 gap-3 border-b border-slate-800">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-amber-500/15 border border-amber-500/30 text-amber-400 flex items-center justify-center shrink-0">
              <Scissors size={18} />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 className="font-bold text-base md:text-lg truncate">
                  {initialData ? "تعديل الطلب" : "إضافة طلب جديد"}
                </h2>
                {initialData && (
                  <span className="text-xs font-mono text-slate-400 tabular-nums shrink-0">
                    #{formData.id.slice(-4)}
                  </span>
                )}
              </div>
              <p className="text-[11px] text-slate-400 truncate hidden sm:block">
                اسحب للتبديل بين أنواع التفصيل · اضغط Enter للانتقال بين المقاسات
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {formData.history && formData.history.length > 0 && (
              <button
                type="button"
                onClick={() => setShowHistory(!showHistory)}
                className={`min-h-[40px] flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition whitespace-nowrap shrink-0 ${
                  showHistory
                    ? "bg-amber-500 text-slate-950"
                    : "bg-slate-800 text-slate-200 hover:bg-slate-700"
                }`}
              >
                <History size={15} />
                <span className="hidden sm:inline">سجل التعديلات</span>
                <span className="tabular-nums opacity-80">({formData.history.length})</span>
              </button>
            )}
            <button
              type="button"
              onClick={handleAttemptClose}
              className="min-w-[44px] min-h-[44px] flex items-center justify-center hover:bg-slate-800 rounded-xl transition text-slate-300 hover:text-white shrink-0"
              aria-label="إغلاق"
            >
              <X size={22} />
            </button>
          </div>
        </div>

        {/* Inline Feedback Toast */}
        {inlineToast && (
          <div className="px-4 py-2 bg-slate-950/95 border-b border-slate-800 flex items-center justify-between text-xs font-bold animate-fade-in shrink-0">
            <span
              className={`flex items-center gap-2 ${
                inlineToast.type === "success"
                  ? "text-emerald-400"
                  : inlineToast.type === "error"
                    ? "text-rose-400"
                    : "text-amber-300"
              }`}
            >
              {inlineToast.type === "error" ? (
                <AlertCircle size={15} />
              ) : (
                <Check size={15} />
              )}
              {inlineToast.text}
            </span>
          </div>
        )}

        {/* Revision History Overlay */}
        {showHistory && formData.history && (
          <div className="absolute inset-0 bg-white dark:bg-slate-900 z-40 flex flex-col animate-fade-in">
            <div className="bg-slate-900 p-4 pt-[calc(1rem+env(safe-area-inset-top))] md:pt-4 flex items-center justify-between text-white shrink-0 border-b border-slate-800">
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setShowHistory(false)}
                  className="min-w-[44px] min-h-[44px] flex items-center justify-center bg-slate-800 rounded-xl hover:bg-slate-700 transition"
                >
                  <ArrowRight size={20} />
                </button>
                <h3 className="font-bold text-base md:text-lg flex items-center gap-2">
                  <History size={20} className="text-amber-400" /> تاريخ تعديلات الطلب
                </h3>
              </div>
            </div>
            <div className="p-4 md:p-6 overflow-y-auto flex-1 space-y-3">
              {formData.history.map((entry, idx) => (
                <div
                  key={idx}
                  className="flex items-center justify-between gap-3 p-4 bg-slate-50 dark:bg-slate-800/70 rounded-2xl border border-slate-200 dark:border-slate-700"
                >
                  <div className="min-w-0">
                    <div
                      className="text-sm font-bold text-slate-800 dark:text-slate-100 tabular-nums"
                      dir="ltr"
                    >
                      {new Date(entry.timestamp).toLocaleDateString("ar-EG")} ·{" "}
                      {new Date(entry.timestamp).toLocaleTimeString("ar-EG", {
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                      {entry.data.orderType} · {entry.data.customerName} ·{" "}
                      {entry.data.price || 0} ج.م
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => restoreVersion(entry.data)}
                    className="min-h-[44px] flex items-center gap-1.5 text-xs bg-white dark:bg-slate-700 border border-slate-200 dark:border-slate-600 px-3.5 py-2 rounded-xl hover:border-amber-500 text-amber-600 dark:text-amber-400 font-bold transition whitespace-nowrap shrink-0"
                  >
                    <RotateCcw size={14} /> استعادة
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Body Stats / Full Measurements Archive Overlay */}
        {showBodyStats && formData.customerName && (
          <div className="absolute inset-0 bg-white dark:bg-slate-900 z-40 flex flex-col animate-fade-in">
            <div className="bg-slate-900 p-4 pt-[calc(1rem+env(safe-area-inset-top))] md:pt-4 flex items-center justify-between text-white shrink-0 border-b border-slate-800">
              <div className="flex items-center gap-3 min-w-0">
                <button
                  type="button"
                  onClick={() => setShowBodyStats(false)}
                  className="min-w-[44px] min-h-[44px] flex items-center justify-center bg-slate-800 rounded-xl hover:bg-slate-700 transition shrink-0"
                >
                  <ArrowRight size={20} />
                </button>
                <div className="min-w-0">
                  <h3 className="font-bold text-base md:text-lg flex items-center gap-2 truncate">
                    <Activity size={18} className="text-amber-400 shrink-0" />
                    أرشيف مقاسات: {formData.customerName}
                  </h3>
                  <p className="text-xs text-slate-400 tabular-nums">
                    {customerHistoryOrders.length} طلبات مسجلة سابقاً
                  </p>
                </div>
              </div>
            </div>

            <div className="p-4 md:p-6 overflow-y-auto flex-1 space-y-3">
              {customerHistoryOrders.length === 0 ? (
                <div className="text-center py-12 text-slate-400 text-sm">
                  لا توجد طلبات سابقة مسجلة لهذا العميل.
                </div>
              ) : (
                customerHistoryOrders.map((histOrder) => {
                  const filledPairs = Object.entries(histOrder.measurements || {}).filter(
                    ([k, v]) => k !== "notes" && typeof v === "string" && v.trim() !== "",
                  );
                  return (
                    <div
                      key={histOrder.id}
                      className="p-4 bg-slate-50 dark:bg-slate-800/60 rounded-2xl border border-slate-200 dark:border-slate-700 space-y-3"
                    >
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <div className="text-xs font-bold text-slate-700 dark:text-slate-200 tabular-nums">
                          {histOrder.receivedDate} · {histOrder.orderType} ·{" "}
                          <span className="text-amber-600 dark:text-amber-400">
                            {histOrder.status}
                          </span>
                        </div>
                        {filledPairs.length > 0 && (
                          <button
                            type="button"
                            onClick={() => {
                              applyMeasurementsFromOrder(histOrder);
                              setShowBodyStats(false);
                            }}
                            className="min-h-[38px] px-3 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold flex items-center gap-1.5 transition whitespace-nowrap shrink-0"
                          >
                            <LinkIcon size={13} /> تطبيق هذا المقاس
                          </button>
                        )}
                      </div>

                      {filledPairs.length > 0 ? (
                        <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
                          {filledPairs.map(([key, val]) => (
                            <div
                              key={key}
                              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl p-2 text-center"
                            >
                              <div className="text-[10px] text-slate-400 truncate">
                                {settings?.customMeasurementLabels?.[key] ||
                                  MEASUREMENT_LABELS[key as keyof Measurements] ||
                                  key}
                              </div>
                              <div className="text-sm font-bold text-slate-800 dark:text-white tabular-nums mt-0.5">
                                {val}
                              </div>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <div className="text-xs text-slate-400">
                          لا توجد قياسات مسجلة في هذا الطلب
                        </div>
                      )}

                      {histOrder.measurements?.notes && (
                        <div className="text-xs text-slate-600 dark:text-slate-300 bg-white dark:bg-slate-900/70 p-2.5 rounded-xl border border-slate-200/70 dark:border-slate-700/70">
                          ملاحظة: {histOrder.measurements.notes}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        )}

        <SketchPad
          isOpen={showSketchpad}
          onClose={() => setShowSketchpad(false)}
          onSave={handleSketchSave}
        />

        {/* Scrollable Main Form Content */}
        <form
          onSubmit={handleSubmit}
          onTouchStart={orderTypeSwipeHandlers.onTouchStart}
          onTouchMove={orderTypeSwipeHandlers.onTouchMove}
          onTouchEnd={orderTypeSwipeHandlers.onTouchEnd}
          className="p-4 sm:p-6 overflow-y-auto flex-1 touch-pan-y bg-slate-50/40 dark:bg-slate-950/30"
        >
          {/* Top Bar: Order Type + Pieces Count + Urgent + (Status in Edit Mode) */}
          <div className="flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-3 mb-6">
            <div className="bg-slate-100 dark:bg-slate-800/80 p-1.5 rounded-2xl grid grid-cols-3 gap-1.5 border border-slate-200 dark:border-slate-700 flex-1">
              {[
                { t: OrderType.TROUSERS, l: "بنطلون", icon: Scissors },
                { t: OrderType.SHIRT, l: "قميص", icon: Shirt },
                { t: OrderType.SUIT, l: "طقم كامل", icon: User },
              ].map((x) => {
                const active = formData.orderType === x.t;
                return (
                  <button
                    key={x.t}
                    type="button"
                    onClick={() => {
                      handleChange("orderType", x.t);
                      hapticSelectionChanged();
                    }}
                    className={`min-h-[44px] px-3 py-2 rounded-xl text-xs sm:text-sm font-bold flex items-center justify-center gap-2 transition-all whitespace-nowrap ${
                      active
                        ? "bg-white dark:bg-slate-900 text-amber-600 dark:text-amber-400 shadow-sm border border-amber-500/30"
                        : "text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200"
                    }`}
                  >
                    <x.icon size={16} />
                    <span>{x.l}</span>
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-2.5 flex-wrap sm:flex-nowrap">
              {/* Pieces Count */}
              <div className="flex items-center gap-2 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 px-3 rounded-xl min-h-[46px] flex-1 sm:flex-none justify-between">
                <span className="text-xs font-bold text-slate-500 dark:text-slate-400 whitespace-nowrap">
                  القطع:
                </span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => {
                      const current = formData.piecesCount || 1;
                      if (current > 1) {
                        handleChange("piecesCount", current - 1);
                        hapticImpact();
                      }
                    }}
                    className="w-8 h-8 flex items-center justify-center bg-slate-100 dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-lg hover:border-amber-500 text-slate-700 dark:text-slate-200 font-bold transition"
                  >
                    -
                  </button>
                  <input
                    type="number"
                    min="1"
                    value={formData.piecesCount ?? 1}
                    onChange={(e) => {
                      const val = parseInt(normalizeDigits(e.target.value), 10);
                      handleChange("piecesCount", isNaN(val) || val < 1 ? 1 : val);
                    }}
                    className="w-10 text-center bg-transparent border-0 font-bold tabular-nums text-slate-900 dark:text-white focus:outline-none p-0 text-sm [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const current = formData.piecesCount || 1;
                      handleChange("piecesCount", current + 1);
                      hapticImpact();
                    }}
                    className="w-8 h-8 flex items-center justify-center bg-slate-100 dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-lg hover:border-amber-500 text-slate-700 dark:text-slate-200 font-bold transition"
                  >
                    +
                  </button>
                </div>
              </div>

              {/* Urgent Toggle */}
              <button
                type="button"
                onClick={() => {
                  if (isUrgentDisabled) return;
                  setFormData((prev) => ({ ...prev, isUrgent: !prev.isUrgent }));
                  hapticImpact();
                }}
                disabled={isUrgentDisabled}
                className={`min-h-[46px] flex-1 sm:flex-none flex items-center justify-center gap-2 px-4 py-2 rounded-xl border transition-all whitespace-nowrap shrink-0 ${
                  isUrgentDisabled
                    ? "opacity-50 cursor-not-allowed bg-slate-100 border-slate-200 text-slate-400 dark:bg-slate-800 dark:border-slate-700"
                    : formData.isUrgent
                      ? "bg-rose-50 border-rose-300 text-rose-700 dark:bg-rose-950/40 dark:border-rose-700 dark:text-rose-300 font-bold"
                      : "bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-300 hover:border-slate-400"
                }`}
              >
                <Flame size={17} />
                <span className="text-sm font-bold">مستعجل</span>
              </button>

              {initialData && (
                <select
                  value={formData.status}
                  onChange={(e) =>
                    handleChange("status", e.target.value as OrderStatus)
                  }
                  aria-label="حالة الطلب"
                  className="min-h-[46px] px-3 py-2 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-800 dark:text-slate-100 focus:outline-none focus:border-amber-500"
                >
                  {Object.values(OrderStatus).map((st) => (
                    <option key={st} value={st}>
                      {st}
                    </option>
                  ))}
                </select>
              )}
            </div>
          </div>

          {/* Main 2-Column Responsive Layout */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Right/Primary Column (RTL): Customer + Measurements + Tailor */}
            <div className="lg:col-span-7 space-y-6">
              {/* Customer Intelligence Card */}
              <div
                ref={customerBoxRef}
                className="bg-white dark:bg-slate-900 p-4 sm:p-5 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-4"
              >
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-bold text-slate-800 dark:text-slate-100 flex items-center gap-2">
                    <User size={16} className="text-amber-500" />
                    بيانات العميل
                  </h3>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setScannerMode("customer");
                        setShowScanner(true);
                      }}
                      className="min-h-[36px] px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold flex items-center gap-1.5 transition whitespace-nowrap shrink-0"
                      title="مسح كارت العميل بالباركود أو QR"
                    >
                      <QrCode size={14} className="text-amber-500" />
                      <span>مسح كارت</span>
                    </button>
                    {customerHistoryOrders.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setShowBodyStats(true)}
                        className="min-h-[36px] px-2.5 py-1.5 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 text-amber-700 dark:text-amber-300 text-xs font-bold flex items-center gap-1.5 transition whitespace-nowrap shrink-0"
                      >
                        <Activity size={14} />
                        <span className="tabular-nums">
                          الأرشيف ({customerHistoryOrders.length})
                        </span>
                      </button>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 relative">
                  <div className="relative">
                    <label className={labelClass}>اسم العميل *</label>
                    <div className="relative">
                      <input
                        ref={nameInputRef}
                        type="text"
                        value={formData.customerName}
                        onFocus={() => setShowCustomerSuggestions(true)}
                        onChange={handleNameChange}
                        className={inputBaseClass}
                        placeholder="ابحث بالاسم أو اكتب عميل جديد..."
                        autoComplete="off"
                        required
                      />
                    </div>

                    {/* Smart Unified Customer Dropdown */}
                    {showCustomerSuggestions && customerSuggestions.length > 0 && (
                      <div className="absolute right-0 left-0 top-full mt-1.5 z-30 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl shadow-xl max-h-60 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                        {customerSuggestions.map((entry) => (
                          <button
                            key={entry.key}
                            type="button"
                            onPointerDown={(e) => {
                              e.preventDefault();
                              selectCustomerFromDirectory(entry);
                            }}
                            className="w-full text-right px-3.5 py-2.5 hover:bg-amber-50 dark:hover:bg-slate-800 flex items-center justify-between gap-2 transition"
                          >
                            <div className="min-w-0">
                              <div className="text-sm font-bold text-slate-800 dark:text-slate-100 truncate">
                                {entry.name}
                              </div>
                              <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums truncate">
                                {entry.phone || "بدون هاتف"} ·{" "}
                                {entry.ordersCount > 0
                                  ? `${entry.ordersCount} طلبات`
                                  : "مسجل بقاعدة العملاء"}
                              </div>
                            </div>
                            {entry.debt > 0 && (
                              <span className="text-[11px] font-bold text-rose-600 dark:text-rose-400 tabular-nums shrink-0">
                                متبقي {entry.debt.toFixed(0)} ج.م
                              </span>
                            )}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  <div>
                    <label className={labelClass}>رقم الهاتف</label>
                    <input
                      type="tel"
                      value={formData.phone}
                      onChange={handlePhoneChange}
                      className={`${inputBaseClass} font-mono text-left tabular-nums`}
                      dir="ltr"
                      placeholder="01xxxxxxxxx"
                    />
                  </div>
                </div>

                {/* Contextual Customer Intelligence Strip */}
                {(customerDebt > 0 || foundPreviousOrder || matchedCustomer) && (
                  <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2 flex-wrap text-xs">
                    <div className="flex items-center gap-3 flex-wrap">
                      {matchedCustomer && (
                        <span className="text-slate-600 dark:text-slate-300 font-semibold tabular-nums">
                          {matchedCustomer.ordersCount > 0
                            ? `${matchedCustomer.ordersCount} طلبات سابقة`
                            : "عميل مسجل"}
                        </span>
                      )}
                      {customerDebt > 0 && (
                        <span className="text-rose-600 dark:text-rose-400 font-bold flex items-center gap-1 tabular-nums">
                          <Wallet size={13} />
                          مديونية سابقة: {customerDebt.toFixed(0)} ج.م
                        </span>
                      )}
                    </div>

                    {foundPreviousOrder && (
                      <button
                        type="button"
                        onClick={() => applyMeasurementsFromOrder(foundPreviousOrder)}
                        className="min-h-[36px] px-3 py-1.5 rounded-xl bg-amber-100 dark:bg-amber-900/40 text-amber-800 dark:text-amber-200 hover:bg-amber-200 dark:hover:bg-amber-900/60 font-bold flex items-center gap-1.5 transition whitespace-nowrap shrink-0"
                      >
                        <LinkIcon size={13} />
                        نسخ مقاس {foundPreviousOrder.orderType} ({foundPreviousOrder.receivedDate})
                      </button>
                    )}
                  </div>
                )}
              </div>

              {/* Measurements Card */}
              <div className="bg-white dark:bg-slate-900 p-4 sm:p-5 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-4">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-2">
                    <h3 className="text-sm font-bold text-slate-800 dark:text-slate-100">
                      المقاسات ({measurementUnitLabel})
                    </h3>
                    <span className="text-xs text-slate-400 font-bold tabular-nums">
                      · {filledMeasurementCount} / {fields.length}
                    </span>
                  </div>

                  {filledMeasurementCount > 0 && (
                    <button
                      type="button"
                      onClick={handleClearMeasurements}
                      className="min-h-[36px] px-2.5 py-1 rounded-lg text-xs font-bold text-slate-500 hover:text-rose-600 dark:text-slate-400 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 flex items-center gap-1 transition whitespace-nowrap shrink-0"
                    >
                      <Eraser size={13} /> تصفير المقاسات
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-3 sm:grid-cols-4 gap-3">
                  {fields.map((field, idx) => (
                    <div key={field.k}>
                      <label
                        htmlFor={`measure-${field.k}`}
                        className="text-xs text-center block text-slate-600 dark:text-slate-400 font-semibold mb-1 truncate"
                      >
                        {field.l}
                      </label>
                      <input
                        id={`measure-${field.k}`}
                        type="text"
                        inputMode="decimal"
                        enterKeyHint={idx === fields.length - 1 ? "done" : "next"}
                        value={formData.measurements[field.k as keyof Measurements]}
                        onChange={(e) =>
                          handleMeasurementChange(
                            field.k as keyof Measurements,
                            e.target.value,
                          )
                        }
                        onKeyDown={(e) => handleMeasurementKeyDown(e, idx)}
                        placeholder="—"
                        className={measurementInputClass}
                      />
                    </div>
                  ))}
                </div>

                <div>
                  <label className={labelClass}>ملاحظات المقاس والتفصيل</label>
                  <textarea
                    ref={notesTextareaRef}
                    value={formData.measurements.notes}
                    onChange={(e) =>
                      handleMeasurementChange("notes", e.target.value)
                    }
                    className={`${inputBaseClass} min-h-[84px] resize-y`}
                    placeholder="تفاصيل القصة، الجيوب، الحشو، الياقة..."
                  />
                </div>
              </div>

              {/* Tailor Assignment */}
              {employees.filter((e) => !e.isDeleted).length > 0 && (
                <div className="bg-white dark:bg-slate-900 p-4 sm:p-5 rounded-2xl border border-slate-200 dark:border-slate-800">
                  <label className={labelClass}>الموظف المسؤول (الخياط)</label>
                  <div className="relative">
                    <select
                      value={formData.assigneeId || ""}
                      onChange={(e) =>
                        handleChange("assigneeId", e.target.value || undefined)
                      }
                      className={inputBaseClass}
                    >
                      <option value="">-- بدون تعيين محدد --</option>
                      {employees
                        .filter((e) => !e.isDeleted)
                        .map((emp) => (
                          <option key={emp.id} value={emp.id}>
                            {emp.name}
                          </option>
                        ))}
                    </select>
                    <UserCheck
                      size={18}
                      className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
                    />
                  </div>
                </div>
              )}
            </div>

            {/* Left/Secondary Column (RTL): Dates + Attached Products + Pricing + Media */}
            <div className="lg:col-span-5 space-y-6">
              {/* Dates & Appointment Slot */}
              <div className="bg-white dark:bg-slate-900 p-4 sm:p-5 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2 gap-3.5">
                  <div>
                    <label className={labelClass}>تاريخ الاستلام</label>
                    <input
                      type="date"
                      required
                      value={formData.receivedDate}
                      onChange={(e) => handleChange("receivedDate", e.target.value)}
                      className={`${inputBaseClass} tabular-nums`}
                    />
                  </div>
                  <div>
                    <div className="flex justify-between items-center mb-1.5">
                      <label className="text-xs font-bold text-slate-600 dark:text-slate-400">
                        تاريخ التسليم
                      </label>
                      <button
                        type="button"
                        onClick={suggestDate}
                        className="text-xs text-amber-600 dark:text-amber-400 hover:underline font-bold flex items-center gap-1"
                      >
                        <CalendarClock size={13} /> اقتراح ذكي
                      </button>
                    </div>
                    <input
                      type="date"
                      required
                      value={formData.deliveryDate}
                      onChange={(e) => handleChange("deliveryDate", e.target.value)}
                      className={`${inputBaseClass} tabular-nums`}
                    />
                    {formData.deliveryDate && (
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 tabular-nums">
                        {ordersOnSelectedDate === 0
                          ? "اليوم متاح بالكامل للتسليم"
                          : `مواعيد مسجلة في هذا اليوم: ${ordersOnSelectedDate}`}
                      </div>
                    )}
                  </div>
                </div>

                {/* Time Slot Picker */}
                <div>
                  <label className={`${labelClass} flex items-center gap-1.5`}>
                    <Clock size={13} className="text-amber-500" /> موعد البروفة / التسليم (اختياري)
                  </label>
                  <div className="flex gap-2 overflow-x-auto no-scrollbar pb-1">
                    {TIME_SLOTS.map((slot) => {
                      const bookedBy = occupiedSlots.get(slot.id);
                      const isBusy = Boolean(bookedBy);
                      const isSelected = formData.appointmentTime === slot.id;
                      return (
                        <button
                          key={slot.id}
                          type="button"
                          onClick={() => {
                            setFormData((prev) => ({
                              ...prev,
                              appointmentTime: isSelected ? "" : slot.id,
                            }));
                            hapticSelectionChanged();
                          }}
                          disabled={isBusy && !isSelected}
                          className={`min-h-[40px] flex-shrink-0 px-3 py-1.5 rounded-xl text-xs font-bold border transition whitespace-nowrap ${
                            isSelected
                              ? "bg-amber-600 text-white border-amber-600"
                              : isBusy
                                ? "bg-slate-100 dark:bg-slate-800 text-slate-400 border-transparent cursor-not-allowed opacity-55"
                                : "bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-amber-400"
                          }`}
                          title={isBusy ? `محجوز لـ ${bookedBy}` : "متاح للحجز"}
                        >
                          {slot.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Financial Breakdown & Calculator */}
              <div className="bg-white dark:bg-slate-900 p-4 sm:p-5 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-bold text-slate-800 dark:text-slate-100 flex items-center gap-2">
                    <Wallet size={16} className="text-amber-500" />
                    الحساب والمدفوعات
                  </h3>
                  {priceNum > 0 && (
                    <div className="flex items-center gap-1">
                      {[25, 50, 100].map((pct) => (
                        <button
                          key={pct}
                          type="button"
                          onClick={() => {
                            depositManuallyEditedRef.current = true;
                            const val = Math.round(netAfterDiscount * (pct / 100));
                            handleChange("deposit", val > 0 ? val.toString() : "");
                            hapticSelectionChanged();
                          }}
                          className="px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-amber-100 dark:hover:bg-amber-900/40 text-[11px] font-bold text-slate-700 dark:text-slate-200 tabular-nums transition"
                        >
                          {pct === 100 ? "كامل" : `${pct}%`}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-3 gap-2.5">
                  <div>
                    <label className={labelClass}>السعر الكلي</label>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={formData.price}
                      onChange={(e) =>
                        handleChange("price", normalizeDigits(e.target.value))
                      }
                      className={`${inputBaseClass} tabular-nums text-center font-bold`}
                      placeholder="0"
                    />
                  </div>
                  <div>
                    <label className={labelClass}>الخصم</label>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={formData.discount || ""}
                      onChange={(e) =>
                        handleChange("discount", normalizeDigits(e.target.value))
                      }
                      className={`${inputBaseClass} tabular-nums text-center font-bold text-rose-600 dark:text-rose-400`}
                      placeholder="0"
                    />
                  </div>
                  <div>
                    <label className={labelClass}>
                      العربون{" "}
                      {defaultDepositPercent > 0 && !initialData && (
                        <span className="text-[10px] text-emerald-600 dark:text-emerald-400 tabular-nums">
                          ({defaultDepositPercent}%)
                        </span>
                      )}
                    </label>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={formData.deposit}
                      onChange={(e) => {
                        const raw = normalizeDigits(e.target.value);
                        depositManuallyEditedRef.current = raw.trim() !== "";
                        handleChange("deposit", raw);
                      }}
                      className={`${inputBaseClass} tabular-nums text-center font-bold text-emerald-700 dark:text-emerald-400`}
                      placeholder="0"
                    />
                  </div>
                </div>

                {attachedItemsTotal > 0 && (
                  <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center justify-between pt-1 tabular-nums">
                    <span>خامات ومرفقات المخزن: {attachedItemsTotal.toFixed(0)} ج.م</span>
                    <span>
                      صافي التفصيل:{" "}
                      {Math.max(0, netAfterDiscount - attachedItemsTotal).toFixed(0)} ج.م
                    </span>
                  </div>
                )}

                <div className="bg-slate-50 dark:bg-slate-800/80 p-3.5 rounded-xl border border-slate-200 dark:border-slate-700 flex justify-between items-center">
                  <span className="text-sm font-bold text-slate-600 dark:text-slate-300">
                    المتبقي عند الاستلام
                  </span>
                  <span
                    className={`text-xl font-black tabular-nums ${
                      remainingAmount > 0
                        ? "text-rose-600 dark:text-rose-400"
                        : "text-emerald-600 dark:text-emerald-400"
                    }`}
                  >
                    {remainingAmount.toFixed(0)}{" "}
                    <span className="text-xs font-bold">ج.م</span>
                  </span>
                </div>
              </div>

              {/* Attached Inventory Products */}
              <div className="bg-white dark:bg-slate-900 p-4 sm:p-5 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-3">
                <div className="flex justify-between items-center gap-2 flex-wrap">
                  <h3 className="text-sm font-bold text-slate-800 dark:text-slate-100 flex items-center gap-2">
                    <Box size={16} className="text-amber-500" />
                    مرفقات المخزن (قماش / إكسسوار)
                  </h3>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setScannerMode("product");
                        setShowScanner(true);
                      }}
                      className="min-h-[38px] text-xs bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 px-3 py-1.5 rounded-xl font-bold flex items-center gap-1.5 transition whitespace-nowrap shrink-0"
                    >
                      <Scan size={14} /> باركود
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowProductSelector(true)}
                      className="min-h-[38px] text-xs bg-amber-100 dark:bg-amber-900/40 text-amber-800 dark:text-amber-200 px-3 py-1.5 rounded-xl font-bold flex items-center gap-1.5 hover:bg-amber-200 dark:hover:bg-amber-900/60 transition whitespace-nowrap shrink-0"
                    >
                      <Plus size={14} /> إضافة صنف
                    </button>
                  </div>
                </div>

                {formData.attachedItems && formData.attachedItems.length > 0 ? (
                  <div className="space-y-2">
                    {formData.attachedItems.map((item, idx) => (
                      <div
                        key={`${item.itemId}-${item.instanceBarcode}-${idx}`}
                        className="flex justify-between items-center gap-2 bg-slate-50 dark:bg-slate-800/70 p-2.5 rounded-xl border border-slate-200 dark:border-slate-700"
                      >
                        <div className="min-w-0">
                          <div className="font-bold text-sm text-slate-800 dark:text-slate-100 truncate">
                            {item.itemName}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums truncate">
                            {item.instanceBarcode} · ×{item.quantity}
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="font-bold text-slate-800 dark:text-slate-100 text-sm tabular-nums">
                            {(item.price * item.quantity).toFixed(1)} ج.م
                          </span>
                          <button
                            type="button"
                            onClick={() => handleRemoveProduct(idx)}
                            className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition"
                            aria-label="إزالة الصنف"
                          >
                            <Trash2 size={16} />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="text-center text-xs text-slate-400 py-3 border border-dashed border-slate-200 dark:border-slate-700 rounded-xl">
                    لا توجد أقمشة أو إكسسوارات مرفقة من المخزن
                  </div>
                )}
              </div>

              {/* Photos, Camera, SketchPad & Gallery Import */}
              <div className="bg-white dark:bg-slate-900 p-4 sm:p-5 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-bold text-slate-800 dark:text-slate-100 flex items-center gap-2">
                    <Camera size={16} className="text-amber-500" />
                    صور الموديل والقماش
                  </h3>
                  {formData.images.length > 0 && (
                    <span className="text-xs text-slate-400 font-bold tabular-nums">
                      {formData.images.length} صور
                    </span>
                  )}
                </div>

                {/* Action buttons grid */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  <button
                    type="button"
                    onClick={handleNativeOrQuickCamera}
                    disabled={isProcessingImage}
                    className="min-h-[44px] px-2.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:border-amber-500 text-xs font-bold text-slate-700 dark:text-slate-200 flex items-center justify-center gap-1.5 transition"
                  >
                    <Camera size={15} className="text-amber-500" />
                    <span>كاميرا</span>
                  </button>

                  <label
                    className={`min-h-[44px] px-2.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:border-amber-500 text-xs font-bold text-slate-700 dark:text-slate-200 flex items-center justify-center gap-1.5 cursor-pointer transition ${
                      isProcessingImage ? "opacity-50 pointer-events-none" : ""
                    }`}
                  >
                    {isProcessingImage ? (
                      <Loader2 size={15} className="animate-spin text-amber-500" />
                    ) : (
                      <Plus size={15} className="text-amber-500" />
                    )}
                    <span>من الجهاز</span>
                    <input
                      type="file"
                      multiple
                      accept="image/*"
                      onChange={handleImageUpload}
                      className="hidden"
                      disabled={isProcessingImage}
                    />
                  </label>

                  <button
                    type="button"
                    onClick={() => setShowSketchpad(true)}
                    disabled={isProcessingImage}
                    className="min-h-[44px] px-2.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:border-amber-500 text-xs font-bold text-slate-700 dark:text-slate-200 flex items-center justify-center gap-1.5 transition"
                  >
                    <PenTool size={15} className="text-amber-500" />
                    <span>رسم</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setShowGalleryPicker(true)}
                    disabled={isProcessingImage}
                    className="min-h-[44px] px-2.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:border-amber-500 text-xs font-bold text-slate-700 dark:text-slate-200 flex items-center justify-center gap-1.5 transition"
                  >
                    <ImageIcon size={15} className="text-amber-500" />
                    <span>المعرض</span>
                  </button>
                </div>

                {/* Hidden direct camera capture fallback input */}
                <input
                  id="order-camera-input"
                  type="file"
                  accept="image/*"
                  capture="environment"
                  onChange={handleImageUpload}
                  className="hidden"
                  disabled={isProcessingImage}
                />

                {formData.images.length > 0 && (
                  <div className="grid grid-cols-4 sm:grid-cols-5 gap-2.5 pt-1">
                    {formData.images.map((img, idx) => (
                      <div
                        key={idx}
                        className="relative aspect-square rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700 group cursor-pointer hover:border-amber-500 transition"
                        onClick={() => setPreviewImageIndex(idx)}
                      >
                        <img
                          src={img}
                          className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
                          alt={`صورة ${idx + 1}`}
                        />
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setImageToDeleteIndex(idx);
                          }}
                          className="absolute top-1 left-1 w-6 h-6 rounded-lg bg-black/65 text-white flex items-center justify-center opacity-90 sm:opacity-0 sm:group-hover:opacity-100 transition"
                          aria-label="حذف الصورة"
                        >
                          <X size={13} />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </form>

        {/* Sticky Bottom CTA Bar */}
        <div className="bg-white dark:bg-slate-900 px-4 py-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] border-t border-slate-200 dark:border-slate-800 flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={handleAttemptClose}
            className="min-h-[48px] px-5 bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 rounded-xl font-bold hover:bg-slate-200 dark:hover:bg-slate-700 transition whitespace-nowrap shrink-0"
          >
            إلغاء
          </button>
          <button
            type="button"
            onClick={handleSubmit}
            disabled={isProcessingImage}
            className="min-h-[48px] flex-1 bg-amber-600 text-white rounded-xl font-bold hover:bg-amber-700 active:scale-[0.99] transition shadow-lg shadow-amber-600/20 flex items-center justify-center gap-2 whitespace-nowrap disabled:opacity-60"
          >
            <Save size={19} />
            <span>{initialData ? "حفظ التعديلات" : "حفظ وإضافة الطلب"}</span>
            {priceNum > 0 && (
              <span className="hidden sm:inline text-xs font-bold opacity-90 tabular-nums">
                · المتبقي {remainingAmount.toFixed(0)} ج.م
              </span>
            )}
          </button>
        </div>

        {/* Product Selector Overlay */}
        {showProductSelector && (
          <div className="absolute inset-0 bg-white dark:bg-slate-900 z-40 flex flex-col animate-fade-in">
            <div className="bg-slate-900 p-4 pt-[calc(1rem+env(safe-area-inset-top))] md:pt-4 flex justify-between items-center text-white shrink-0 border-b border-slate-800">
              <div className="flex items-center gap-3">
                <div className="bg-slate-800 p-2 rounded-xl text-amber-400">
                  <Box size={22} />
                </div>
                <div>
                  <h2 className="font-bold text-base md:text-lg">إضافة منتجات من المخزن</h2>
                  <p className="text-xs text-slate-400">
                    حدد الكمية أو الأمتار ثم اختر الصنف لإرفاقه بالطلب
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowProductSelector(false)}
                className="min-w-[44px] min-h-[44px] flex items-center justify-center hover:bg-slate-800 rounded-xl transition text-slate-300 hover:text-white"
              >
                <X size={22} />
              </button>
            </div>

            <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex items-center gap-2.5 bg-white dark:bg-slate-900 shrink-0">
              <div className="relative flex-1">
                <Search
                  size={16}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
                />
                <input
                  autoFocus
                  type="text"
                  placeholder="ابحث بالاسم أو رمز الباركود..."
                  value={productSearch}
                  onChange={(e) => setProductSearch(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      if (activeInventoryList.length > 0) {
                        const first = activeInventoryList[0];
                        const avail = first.isService
                          ? 9999
                          : getAvailableInstancesForOrder(first).length;
                        if (avail > 0) handleAddProduct(first);
                      }
                    }
                  }}
                  className="w-full min-h-[44px] pr-9 pl-3 py-2 bg-slate-100 dark:bg-slate-800 rounded-xl outline-none text-sm text-slate-900 dark:text-white font-bold focus:ring-2 focus:ring-amber-500"
                />
              </div>
              <div className="w-24">
                <input
                  type="text"
                  inputMode="decimal"
                  placeholder="الكمية"
                  value={productQtyInput}
                  onChange={(e) => setProductQtyInput(normalizeDigits(e.target.value))}
                  className="w-full min-h-[44px] px-2 py-2 bg-slate-100 dark:bg-slate-800 rounded-xl outline-none text-sm text-center text-slate-900 dark:text-white font-bold tabular-nums focus:ring-2 focus:ring-amber-500"
                />
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-3 space-y-2 bg-slate-50 dark:bg-slate-950">
              {activeInventoryList.length === 0 ? (
                <div className="flex flex-col items-center justify-center h-full text-slate-400 dark:text-slate-600 pb-12">
                  <div className="w-20 h-20 bg-slate-200 dark:bg-slate-800 rounded-2xl flex items-center justify-center mb-4">
                    <PackageOpen size={40} className="opacity-50" strokeWidth={1.5} />
                  </div>
                  <h3 className="font-bold text-base mb-1 text-slate-600 dark:text-slate-400">
                    {productSearch ? "لا توجد نتائج مطابقة" : "لا توجد أصناف نشطة في المخزن"}
                  </h3>
                  <p className="text-xs opacity-75 text-center max-w-[260px]">
                    تأكد من أن الصنف مفعّل ويحتوي على كمية متاحة.
                  </p>
                </div>
              ) : (
                activeInventoryList.map((item) => {
                  const available = item.isService
                    ? 9999
                    : getAvailableInstancesForOrder(item).length;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => handleAddProduct(item)}
                      disabled={available === 0}
                      className="w-full flex items-center justify-between gap-3 p-3.5 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 disabled:opacity-45 text-right hover:border-amber-500 transition"
                    >
                      <div className="min-w-0">
                        <div className="font-bold text-sm text-slate-900 dark:text-white truncate">
                          {item.name}
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                          {CATEGORY_LABELS[item.category] || item.category} · متاح:{" "}
                          {item.isService ? "∞" : available}
                          {item.baseBarcodePrefix ? ` · ${item.baseBarcodePrefix}` : ""}
                        </div>
                      </div>
                      <div className="font-bold text-amber-600 dark:text-amber-400 text-sm tabular-nums whitespace-nowrap shrink-0">
                        {item.sellingPrice} ج.م
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>
        )}

        {/* Gallery Photo Picker Overlay */}
        {showGalleryPicker && (
          <div className="absolute inset-0 bg-white dark:bg-slate-900 z-40 flex flex-col animate-fade-in">
            <div className="bg-slate-900 p-4 pt-[calc(1rem+env(safe-area-inset-top))] md:pt-4 flex justify-between items-center text-white shrink-0 border-b border-slate-800">
              <div className="flex items-center gap-3">
                <div className="bg-slate-800 p-2 rounded-xl text-amber-400">
                  <ImageIcon size={22} />
                </div>
                <div>
                  <h2 className="font-bold text-base md:text-lg">اختيار من معرض الأعمال</h2>
                  <p className="text-xs text-slate-400">
                    أرفق صورة موديل أو قماش من المعرض مباشرة
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowGalleryPicker(false)}
                className="min-w-[44px] min-h-[44px] flex items-center justify-center hover:bg-slate-800 rounded-xl transition text-slate-300 hover:text-white"
              >
                <X size={22} />
              </button>
            </div>

            <div className="p-4 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shrink-0">
              <div className="relative">
                <Search
                  size={16}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
                />
                <input
                  autoFocus
                  type="text"
                  placeholder="ابحث بالعنوان أو اسم العميل..."
                  value={gallerySearch}
                  onChange={(e) => setGallerySearch(e.target.value)}
                  className="w-full min-h-[44px] pr-9 pl-3 py-2 bg-slate-100 dark:bg-slate-800 rounded-xl outline-none text-sm text-slate-900 dark:text-white font-bold focus:ring-2 focus:ring-amber-500"
                />
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-4 bg-slate-50 dark:bg-slate-950">
              {activeGalleryList.length === 0 ? (
                <div className="text-center py-16 text-slate-400 text-sm">
                  لا توجد صور محفوظة في معرض الأعمال حالياً.
                </div>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
                  {activeGalleryList.map((gItem) => {
                    const src = gItem.processedImage || gItem.originalImage;
                    return (
                      <button
                        key={gItem.id}
                        type="button"
                        onClick={() => handleAttachGalleryPhoto(gItem)}
                        className="group text-right bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden hover:border-amber-500 transition flex flex-col"
                      >
                        <div className="aspect-square w-full overflow-hidden bg-slate-100 dark:bg-slate-800">
                          <img
                            src={src}
                            alt={gItem.title}
                            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                          />
                        </div>
                        <div className="p-2.5 min-w-0">
                          <div className="text-xs font-bold text-slate-800 dark:text-slate-100 truncate">
                            {gItem.title}
                          </div>
                          {gItem.customerName && (
                            <div className="text-[11px] text-slate-400 truncate mt-0.5">
                              {gItem.customerName}
                            </div>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}
        {/* Live Web/Desktop Camera Modal */}
        {liveCameraOpen && (
          <div className="absolute inset-0 bg-slate-950 z-40 flex flex-col animate-fade-in text-white">
            <div className="p-4 pt-[calc(1rem+env(safe-area-inset-top))] md:pt-4 flex justify-between items-center border-b border-slate-800 shrink-0">
              <div className="flex items-center gap-2.5">
                <Camera size={20} className="text-amber-400" />
                <span className="font-bold text-sm md:text-base">تصوير صورة للطلب</span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const next = cameraFacing === "environment" ? "user" : "environment";
                    setCameraFacing(next);
                    void startWebCameraStream(next);
                  }}
                  className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl bg-slate-800 hover:bg-slate-700 transition"
                  title="تبديل الكاميرا"
                >
                  <SwitchCamera size={18} />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    stopCameraStream();
                    setLiveCameraOpen(false);
                  }}
                  className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl bg-slate-800 hover:bg-slate-700 transition"
                >
                  <X size={20} />
                </button>
              </div>
            </div>

            <div className="flex-1 flex flex-col items-center justify-center p-4 overflow-hidden">
              {cameraError ? (
                <div className="text-center space-y-4 max-w-sm">
                  <p className="text-sm text-rose-300 leading-relaxed">{cameraError}</p>
                  <button
                    type="button"
                    onClick={() => {
                      stopCameraStream();
                      setLiveCameraOpen(false);
                      document.getElementById("order-camera-input")?.click();
                    }}
                    className="min-h-[44px] px-5 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-bold text-sm"
                  >
                    اختيار صورة من الجهاز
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
                  className="max-w-full max-h-full rounded-2xl border border-slate-800 bg-black object-contain"
                />
              )}
            </div>

            {!cameraError && (
              <div className="p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] border-t border-slate-800 flex items-center justify-center gap-4 shrink-0">
                <button
                  type="button"
                  onClick={handleCaptureFrameFromWebCamera}
                  disabled={isProcessingImage}
                  className="min-h-[48px] px-8 py-3 rounded-2xl bg-amber-600 hover:bg-amber-700 text-white font-bold text-sm flex items-center gap-2 shadow-lg"
                >
                  <Camera size={18} />
                  <span>التقاط الصورة</span>
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Full Zoomable Image Lightbox */}
      {previewImageIndex !== null && formData.images.length > 0 && (
        <ImageViewerModal
          images={formData.images}
          initialIndex={previewImageIndex}
          onClose={() => setPreviewImageIndex(null)}
          onDownload={handleDownloadImage}
          onShare={handleShareImage}
          onDelete={(idx) => setImageToDeleteIndex(idx)}
        />
      )}

      <ConfirmModal
        isOpen={imageToDeleteIndex !== null}
        title="حذف الصورة"
        message="هل أنت متأكد من حذف هذه الصورة من الطلب؟"
        confirmText="حذف"
        variant="danger"
        onConfirm={confirmDeleteImage}
        onCancel={() => setImageToDeleteIndex(null)}
        zIndex={120}
      />

      <ConfirmModal
        isOpen={showExitConfirm}
        title="تغييرات غير محفوظة"
        message="هل أنت متأكد من الخروج دون حفظ التعديلات؟"
        confirmText="نعم، خروج"
        variant="danger"
        onConfirm={() => {
          setShowExitConfirm(false);
          onCancel();
        }}
        onCancel={() => setShowExitConfirm(false)}
        zIndex={120}
      />

      <QRScannerModal
        isOpen={showScanner}
        onClose={() => setShowScanner(false)}
        onScan={(code) => handleScan(code)}
      />
    </div>
  );
};

export default OrderForm;
