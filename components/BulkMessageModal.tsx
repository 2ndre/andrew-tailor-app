import React, { useState, useMemo, useEffect, useRef, useCallback } from "react";
import {
  X,
  MessageCircle,
  Copy,
  Check,
  Search,
  Users,
  Sparkles,
  Wand2,
  Star,
  Clock,
  Zap,
  Crown,
  RefreshCw,
  Smartphone,
  AlertCircle,
  ChevronRight,
  History as HistoryIcon,
  CheckCircle2,
  User,
  ArrowRight,
  UserPlus,
  Camera,
  ScanLine,
  QrCode,
  Printer,
  Usb,
  Bluetooth,
  Keyboard,
  Cpu,
  Image as ImageIcon,
  Share2,
  Trash2,
  Loader2,
  Send,
  CheckSquare,
  Square,
} from "lucide-react";
import * as QRCode from "qrcode";
import { generateLinearBarcodeDataUrl } from "../services/printStylesHelper";
import { Order, SalesRecord, Employee, Customer } from "../types";
import { Clipboard } from "@capacitor/clipboard";
import { Capacitor } from "@capacitor/core";
import {
  Camera as CapacitorCamera,
  CameraResultType,
  CameraSource,
} from "@capacitor/camera";
import { Filesystem, Directory } from "@capacitor/filesystem";
import { Share } from "@capacitor/share";
import { useBackButton } from "../hooks/useBackButton";
import { useHorizontalSwipe } from "../hooks/useHorizontalSwipe";
import { useBarcodeScanner } from "../hooks/useBarcodeScanner";
import { useAppStore } from "../store/useAppStore";
import { openExternalUrl } from "../services/platformService";
import {
  playClick,
  playSuccess,
  playScanSuccess,
  playError,
} from "../services/audioService";
import {
  hapticImpactLight,
  hapticNotificationSuccess,
  hapticNotificationError,
  hapticSelectionChanged,
} from "../services/hapticsService";
import {
  normalizeScannedBarcode,
  getHardwareScannerStatus,
  connectDirectSerialScanner,
  connectDirectHidScanner,
  disconnectHardwareScanners,
  HardwareScannerStatus,
} from "../services/barcodeHardwareService";
import {
  isBluetoothConnected,
  getActiveBluetoothDeviceName,
  connectWebBluetooth,
  connectWebSerial,
  connectWebUsb,
  isWebBluetoothSupported,
  isWebSerialSupported,
  isWebUsbSupported,
} from "../services/directPrinterService";
import { getPlatformInfo } from "../services/permissionService";
import { saveImage } from "../services/imageService";
import { isValidPaperSize } from "../services/printPaperSizeService";
import QRScannerModal from "./QRScannerModal";
import PrintPreviewModal, { PaperSize } from "./PrintPreviewModal";

interface BulkMessageModalProps {
  isOpen: boolean;
  onClose: () => void;
  orders: Order[];
  sales?: SalesRecord[];
  employees?: Employee[];
  manualCustomers?: Customer[]; // Potential & manual customers
  appName?: string;
}

interface RecipientItem {
  id: string;
  name: string;
  phone: string;
  totalSpent: number;
  debt: number;
  lastOrder: string;
  orderCount: number;
  isPotential: boolean;
  barcode?: string;
  photo?: string;
  role?: string;
  orderRefs?: string[];
}

// قوالب الرسائل الجاهزة
const CUSTOMER_TEMPLATES = [
  {
    id: "ready",
    label: "الطلب جاهز",
    icon: Check,
    color: "bg-green-100 text-green-700 border-green-200",
    text: "مرحباً {name} 👋\nيسعدنا إبلاغك أن طلبك جاهز للاستلام. ✅\nبانتظار تشريفك لنا في {appName}.",
  },
  {
    id: "debt",
    label: "تذكير رصيد",
    icon: Clock,
    color: "bg-red-100 text-red-700 border-red-200",
    text: "مرحباً {name}،\nتذكير ودي بوجود مبلغ متبقي ({remaining} ج.م) على حسابكم.\nنقدر لكم سدادكم في أقرب وقت. 🙏",
  },
  {
    id: "eid",
    label: "تهنئة عيد",
    icon: Sparkles,
    color: "bg-purple-100 text-purple-700 border-purple-200",
    text: "كل عام وأنتم بخير بمناسبة العيد! 🎉\nنتمنى لكم أوقاتاً سعيدة، ويسعدنا خدمتكم دائماً في {appName}.",
  },
  {
    id: "sale",
    label: "عروض جديدة",
    icon: Zap,
    color: "bg-amber-100 text-amber-700 border-amber-200",
    text: "يا هلا {name} 🌟\nوصلت تشكيلة جديدة ومميزة! لا تفوت العروض الحصرية لعملاء {appName} المميزين.",
  },
  {
    id: "welcome",
    label: "ترحيب جديد",
    icon: UserPlus,
    color: "bg-blue-100 text-blue-700 border-blue-200",
    text: "مرحباً {name} 👋\nسعدنا بتواصلك معنا. نحن في {appName} جاهزون لتفصيل أرقى الأزياء التي تناسب ذوقك الرفيع.",
  },
];

const EMPLOYEE_TEMPLATES = [
  {
    id: "salary",
    label: "صرف راتب",
    icon: Check,
    color: "bg-green-100 text-green-700",
    text: "مرحباً {name}،\nتم تحويل الراتب للشهر الحالي. شكراً لجهودك. 💰",
  },
  {
    id: "meeting",
    label: "اجتماع",
    icon: Users,
    color: "bg-blue-100 text-blue-700",
    text: "تنبيه: يوجد اجتماع للموظفين اليوم في الساعة ___.\nيرجى الحضور.",
  },
  {
    id: "bonus",
    label: "مكافأة",
    icon: Star,
    color: "bg-amber-100 text-amber-700",
    text: "مبروك {name}! 🌟\nتم صرف مكافأة لك تقديراً لجهودك المتميزة.",
  },
];

const BULK_DRAFT_CUSTOMERS_KEY = "andrew_bulk_draft_CUSTOMERS";
const BULK_DRAFT_EMPLOYEES_KEY = "andrew_bulk_draft_EMPLOYEES";
const BULK_SENT_IDS_KEY = "andrew_bulk_sent_ids";
const BULK_SELECTED_IDS_KEY = "andrew_bulk_selected_ids";

const loadStoredSet = (key: string): Set<string> => {
  try {
    const raw = localStorage.getItem(key);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? new Set(parsed.map(String)) : new Set();
  } catch {
    return new Set();
  }
};

const loadStoredDraft = (key: string): string => {
  try {
    return localStorage.getItem(key) || "";
  } catch {
    return "";
  }
};

const escapePrintHtml = (str: string): string =>
  String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

const isValidWhatsAppPhone = (cleanPhone: string): boolean => {
  const digits = String(cleanPhone || "").replace(/\D/g, "");
  return digits.length >= 10 && digits.length <= 15 && !digits.startsWith("0");
};

const BulkMessageModal: React.FC<BulkMessageModalProps> = ({
  isOpen,
  onClose,
  orders,
  sales = [],
  employees = [],
  manualCustomers = [],
  appName,
}) => {
  const [targetAudience, setTargetAudience] = useState<
    "CUSTOMERS" | "EMPLOYEES"
  >("CUSTOMERS");
  const [message, setMessage] = useState<string>(() =>
    loadStoredDraft(BULK_DRAFT_CUSTOMERS_KEY),
  );
  const [searchTerm, setSearchTerm] = useState("");
  const [filterType, setFilterType] = useState<
    "ALL" | "UNSENT" | "VIP" | "DEBT" | "RECENT" | "POTENTIAL" | "SELECTED"
  >("ALL");
  const [viewMode, setViewMode] = useState<"editor" | "list">("editor");
  const showDialog = useAppStore((state) => state.showDialog);
  const settings = useAppStore((state) => state.settings);

  // Campaign tracking & selection state (persisted across modal closes & WhatsApp app switching)
  const [sentSet, setSentSet] = useState<Set<string>>(() =>
    loadStoredSet(BULK_SENT_IDS_KEY),
  );
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() =>
    loadStoredSet(BULK_SELECTED_IDS_KEY),
  );
  const [previewItem, setPreviewItem] = useState<RecipientItem | null>(null);
  const [copied, setCopied] = useState(false);
  const [isMobileDevice, setIsMobileDevice] = useState(false);

  // Camera & External Hardware State (Android, iOS, Windows, Web)
  const [showScanner, setShowScanner] = useState(false);
  const [showHardwareDrawer, setShowHardwareDrawer] = useState(false);
  const [scannerStatus, setScannerStatus] = useState<HardwareScannerStatus>(() =>
    getHardwareScannerStatus(),
  );
  const [btPrinterName, setBtPrinterName] = useState<string | undefined>(() =>
    isBluetoothConnected() ? getActiveBluetoothDeviceName() : undefined,
  );
  const [isConnectingHardware, setIsConnectingHardware] = useState(false);
  const [hardwareNotice, setHardwareNotice] = useState<{
    text: string;
    type: "success" | "info" | "error";
    matchedItem?: RecipientItem;
  } | null>(null);

  // Campaign Camera Image Attachment
  const [campaignImage, setCampaignImage] = useState<string>("");
  const [isCapturingPhoto, setIsCapturingPhoto] = useState(false);
  const photoInputRef = useRef<HTMLInputElement>(null);

  // Print Preview State (Thermal Report & QR Promo Card)
  const [showPrintPreview, setShowPrintPreview] = useState(false);
  const [printContent, setPrintContent] = useState("");
  const [printTitle, setPrintTitle] = useState("");
  const [printCategory, setPrintCategory] = useState<"barcode" | "thermal">(
    "thermal",
  );
  const [printWindowContext, setPrintWindowContext] = useState<string>(
    "bulk_campaign_thermal",
  );
  const [printFormat, setPrintFormat] = useState<PaperSize>("80mm");

  const platformInfo = useMemo(() => getPlatformInfo(), []);

  // --- Back Button Logic (LIFO order: child modals manage themselves) ---
  useBackButton(onClose, isOpen && !showScanner && !showPrintPreview);
  useBackButton(
    () => setViewMode("editor"),
    isOpen && isMobileDevice && viewMode === "list" && !showScanner && !showPrintPreview,
  );

  const bulkSwipeHandlers = useHorizontalSwipe({
    onNext: () => {
      if (isMobileDevice && viewMode === "editor" && (message.trim() || campaignImage)) {
        playClick();
        hapticSelectionChanged();
        setViewMode("list");
        return true;
      }
      return false;
    },
    onPrev: () => {
      if (isMobileDevice && viewMode === "list") {
        playClick();
        hapticSelectionChanged();
        setViewMode("editor");
        return true;
      }
      return false;
    },
    enabled:
      isOpen &&
      isMobileDevice &&
      !showScanner &&
      !showPrintPreview &&
      !showHardwareDrawer,
    isRtl: true,
  });

  const showQuickNotice = useCallback(
    (
      text: string,
      type: "success" | "info" | "error" = "info",
      matchedItem?: RecipientItem,
    ) => {
      setHardwareNotice({ text, type, matchedItem });
    },
    [],
  );

  useEffect(() => {
    if (!hardwareNotice) return;
    const t = setTimeout(() => setHardwareNotice(null), 5000);
    return () => clearTimeout(t);
  }, [hardwareNotice]);

  useEffect(() => {
    const checkMobile =
      /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(
        navigator.userAgent,
      );
    setIsMobileDevice(checkMobile);
    if (checkMobile) setViewMode("editor");
  }, []);

  useEffect(() => {
    try {
      const key =
        targetAudience === "CUSTOMERS"
          ? BULK_DRAFT_CUSTOMERS_KEY
          : BULK_DRAFT_EMPLOYEES_KEY;
      localStorage.setItem(key, message);
    } catch {}
  }, [message, targetAudience]);

  useEffect(() => {
    try {
      localStorage.setItem(BULK_SENT_IDS_KEY, JSON.stringify(Array.from(sentSet)));
    } catch {}
  }, [sentSet]);

  useEffect(() => {
    try {
      localStorage.setItem(
        BULK_SELECTED_IDS_KEY,
        JSON.stringify(Array.from(selectedIds)),
      );
    } catch {}
  }, [selectedIds]);

  useEffect(() => {
    if (isOpen) {
      setScannerStatus(getHardwareScannerStatus());
      setBtPrinterName(
        isBluetoothConnected() ? getActiveBluetoothDeviceName() : undefined,
      );
    } else {
      setShowHardwareDrawer(false);
      setHardwareNotice(null);
    }
  }, [isOpen]);

  // Listen for live external hardware status updates
  useEffect(() => {
    if (!isOpen) return;
    const handleStatusUpdate = (ev: any) => {
      if (ev?.detail) setScannerStatus(ev.detail);
      else setScannerStatus(getHardwareScannerStatus());
    };
    window.addEventListener("hardware-scanner-status", handleStatusUpdate);
    return () => {
      window.removeEventListener("hardware-scanner-status", handleStatusUpdate);
    };
  }, [isOpen]);

  // Helper to normalize phone digits across Egyptian, Gulf, and international formats
  const normalizePhone = useCallback((p: string) => {
    let clean = String(p || "").replace(/\D/g, "");
    if (clean.startsWith("00")) clean = clean.slice(2);
    if (clean.length === 11 && clean.startsWith("01")) clean = "2" + clean;
    else if (clean.length === 10 && clean.startsWith("1")) clean = "20" + clean;
    else if (clean.length === 10 && clean.startsWith("05")) clean = "966" + clean.slice(1);
    return clean;
  }, []);

  // Data Logic (Customers & Employees with barcode/photo/orderRefs preserved)
  const customersList = useMemo<RecipientItem[]>(() => {
    const map = new Map<string, RecipientItem>();

    // 1. Manual / Potential Customers
    manualCustomers.forEach((c) => {
      if (c.isDeleted || !c.phone || c.phone.length < 8) return;
      const cleanPhone = normalizePhone(c.phone);
      map.set(cleanPhone, {
        id: cleanPhone,
        name: c.name,
        phone: cleanPhone,
        totalSpent: 0,
        debt: 0,
        lastOrder: c.createdAt || new Date().toISOString(),
        orderCount: 0,
        isPotential: true,
        barcode: c.barcode,
        photo: c.photo,
        orderRefs: [c.id],
      });
    });

    // 2. Orders
    orders.forEach((o) => {
      if (o.isDeleted) return;
      if (o.customerName && o.phone && o.phone.length > 8) {
        const cleanPhone = normalizePhone(o.phone);
        const price = parseFloat(o.price || "0");
        const deposit = parseFloat(o.deposit || "0");
        const discount = parseFloat(o.discount || "0");
        const remaining = Math.max(0, price - discount - deposit);

        if (!map.has(cleanPhone)) {
          map.set(cleanPhone, {
            id: cleanPhone,
            name: o.customerName,
            phone: cleanPhone,
            totalSpent: 0,
            debt: 0,
            lastOrder: o.receivedDate,
            orderCount: 0,
            isPotential: false,
            orderRefs: [],
          });
        }

        const current = map.get(cleanPhone)!;
        current.isPotential = false;
        current.totalSpent += price;
        current.debt += remaining;
        current.orderCount += 1;
        const refs = new Set(current.orderRefs || []);
        refs.add(o.id);
        refs.add(o.id.slice(-4));
        o.attachedItems?.forEach((ai) => {
          if (ai.instanceBarcode) refs.add(ai.instanceBarcode);
        });
        current.orderRefs = Array.from(refs);
        if (new Date(o.receivedDate) > new Date(current.lastOrder)) {
          current.lastOrder = o.receivedDate;
        }
      }
    });

    // 3. Sales
    sales.forEach((s) => {
      if (!s.customerPhone || s.customerPhone.length < 8) return;
      const cleanPhone = normalizePhone(s.customerPhone);
      const name = s.customerName || "عميل كاشير";
      const amount = s.netAmount;
      const dateStr = s.date.split("T")[0];

      if (!map.has(cleanPhone)) {
        map.set(cleanPhone, {
          id: cleanPhone,
          name: name,
          phone: cleanPhone,
          totalSpent: 0,
          debt: 0,
          lastOrder: dateStr,
          orderCount: 0,
          isPotential: false,
          orderRefs: [s.id],
        });
      }

      const current = map.get(cleanPhone)!;
      if (current.name === "عميل كاشير" && name !== "عميل كاشير") {
        current.name = name;
      }
      current.isPotential = false;
      current.totalSpent += amount;
      current.orderCount += 1;
      const refs = new Set(current.orderRefs || []);
      refs.add(s.id);
      current.orderRefs = Array.from(refs);
      if (new Date(dateStr) > new Date(current.lastOrder)) {
        current.lastOrder = dateStr;
      }
    });

    return Array.from(map.values());
  }, [orders, sales, manualCustomers, normalizePhone]);

  const employeesList = useMemo<RecipientItem[]>(() => {
    return employees
      .filter((emp) => !emp.isDeleted)
      .map((emp) => {
        const cleanPhone = emp.phone ? normalizePhone(emp.phone) : "";
        return {
          id: emp.id,
          name: emp.name,
          phone: cleanPhone,
          totalSpent: emp.salary || 0,
          debt: 0,
          lastOrder: emp.joinDate,
          orderCount: 1,
          isPotential: false,
          role: "موظف",
          orderRefs: [emp.id],
        };
      })
      .filter((e) => e.phone.length > 5);
  }, [employees, normalizePhone]);

  const filteredList = useMemo(() => {
    let result: RecipientItem[] = [];

    if (targetAudience === "EMPLOYEES") {
      result = employeesList;
      if (filterType === "UNSENT") {
        result = result.filter((e) => !sentSet.has(e.id));
      } else if (filterType === "SELECTED") {
        result = result.filter((e) => selectedIds.has(e.id));
      }
      if (searchTerm) {
        const lowerTerm = normalizeScannedBarcode(searchTerm)
          .replace(/^EMP:/i, "")
          .toLowerCase();
        result = result.filter(
          (e) =>
            e.name.toLowerCase().includes(lowerTerm) ||
            e.phone.includes(lowerTerm) ||
            e.id.toLowerCase().includes(lowerTerm),
        );
      }
      return result;
    }

    // Customer Filtering
    result = customersList;

    if (filterType === "UNSENT") {
      result = result.filter((c) => !sentSet.has(c.id));
    } else if (filterType === "VIP") {
      result = result.filter((c) => c.totalSpent > 3000 || c.orderCount >= 3);
    } else if (filterType === "DEBT") {
      result = result.filter((c) => c.debt > 0);
    } else if (filterType === "RECENT") {
      const threeMonthsAgo = new Date();
      threeMonthsAgo.setMonth(threeMonthsAgo.getMonth() - 3);
      result = result.filter((c) => new Date(c.lastOrder) > threeMonthsAgo);
    } else if (filterType === "POTENTIAL") {
      result = result.filter((c) => c.isPotential);
    } else if (filterType === "SELECTED") {
      result = result.filter((c) => selectedIds.has(c.id));
    }

    if (searchTerm) {
      const cleanTerm = normalizeScannedBarcode(searchTerm)
        .replace(/^(CUST|ORD):/i, "")
        .toLowerCase();
      result = result.filter(
        (c) =>
          c.name.toLowerCase().includes(cleanTerm) ||
          c.phone.includes(cleanTerm) ||
          (c.barcode || "").toLowerCase().includes(cleanTerm) ||
          c.id.toLowerCase().includes(cleanTerm) ||
          c.orderRefs?.some((r) => r.toLowerCase().includes(cleanTerm)),
      );
    }

    return [...result].sort((a, b) => {
      if (filterType === "DEBT") return b.debt - a.debt;
      if (filterType === "POTENTIAL") {
        return (
          new Date(b.lastOrder).getTime() - new Date(a.lastOrder).getTime()
        );
      }
      return b.totalSpent - a.totalSpent;
    });
  }, [
    customersList,
    employeesList,
    targetAudience,
    filterType,
    searchTerm,
    selectedIds,
    sentSet,
  ]);

  useEffect(() => {
    if (isOpen && filteredList.length > 0 && !previewItem) {
      setPreviewItem(filteredList[0]);
    }
  }, [filteredList, isOpen, previewItem]);

  // --- Camera & External Barcode Scanner Recipient Lookup ---
  const handleBarcodeMatch = useCallback(
    (rawCode: string) => {
      const normalized = normalizeScannedBarcode(rawCode);
      if (!normalized) return;

      const cleanCode = normalized.replace(/^(CUST|ORD|EMP):/i, "").trim();
      const lower = cleanCode.toLowerCase();
      const cleanDigits = normalizePhone(cleanCode);

      const findInCustomers = () =>
        customersList.find(
          (c) =>
            c.id.toLowerCase() === lower ||
            (cleanDigits && c.phone === cleanDigits) ||
            (c.barcode && c.barcode.toLowerCase() === lower) ||
            c.name.trim().toLowerCase() === lower ||
            c.orderRefs?.some((r) => r.toLowerCase() === lower),
        );

      const findInEmployees = () =>
        employeesList.find(
          (e) =>
            e.id.toLowerCase() === lower ||
            (cleanDigits && e.phone === cleanDigits) ||
            e.name.trim().toLowerCase() === lower,
        );

      const preferEmployees =
        /^EMP:/i.test(normalized) || targetAudience === "EMPLOYEES";

      let matchedCustomer = preferEmployees ? undefined : findInCustomers();
      let matchedEmployee = preferEmployees ? findInEmployees() : undefined;

      if (!matchedCustomer && !matchedEmployee) {
        matchedCustomer = findInCustomers();
        matchedEmployee = findInEmployees();
      }

      if (matchedCustomer) {
        setTargetAudience("CUSTOMERS");
        setFilterType("ALL");
        setSearchTerm(matchedCustomer.phone || cleanCode);
        setPreviewItem(matchedCustomer);
        setSelectedIds((prev) => {
          const next = new Set(prev);
          next.add(matchedCustomer!.id);
          return next;
        });
        if (isMobileDevice) setViewMode("list");
        playScanSuccess();
        hapticNotificationSuccess();
        showQuickNotice(
          `تم تحديد العميل: ${matchedCustomer.name} وإضافته للقائمة`,
          "success",
          matchedCustomer,
        );
        return;
      }

      if (matchedEmployee) {
        setTargetAudience("EMPLOYEES");
        setSearchTerm(matchedEmployee.name);
        setPreviewItem(matchedEmployee);
        setSelectedIds((prev) => {
          const next = new Set(prev);
          next.add(matchedEmployee!.id);
          return next;
        });
        if (isMobileDevice) setViewMode("list");
        playScanSuccess();
        hapticNotificationSuccess();
        showQuickNotice(
          `تم تحديد الموظف: ${matchedEmployee.name} وإضافته للقائمة`,
          "success",
          matchedEmployee,
        );
        return;
      }

      setSearchTerm(cleanCode);
      if (isMobileDevice) setViewMode("list");
      playError();
      hapticNotificationError();
      showQuickNotice(`لم يُعثر على مستلم مطابق للكود "${cleanCode}"`, "error");
    },
    [
      customersList,
      employeesList,
      targetAudience,
      isMobileDevice,
      normalizePhone,
      showQuickNotice,
    ],
  );

  // External Barcode Scanners (USB HID, COM/Serial, Bluetooth HID, Keyboard Wedge)
  useBarcodeScanner(
    (code) => {
      handleBarcodeMatch(code);
    },
    isOpen && !showScanner && !showPrintPreview,
    { priority: 20 },
  );

  // --- Camera Photo Capture for Promotional Campaigns (Android, iOS, Windows, Web) ---
  const processCapturedCampaignPhoto = async (dataUrl: string) => {
    try {
      const res = await fetch(dataUrl);
      const blob = await res.blob();
      const file = new File([blob], `campaign_${Date.now()}.jpg`, {
        type: blob.type || "image/jpeg",
      });
      const saved = await saveImage(file);
      setCampaignImage(saved);
      playSuccess();
      hapticNotificationSuccess();
      showQuickNotice("تم إرفاق صورة الحملة الترويجية بنجاح", "success");
    } catch {
      setCampaignImage(dataUrl);
      playSuccess();
    }
  };

  const handleCaptureCampaignPhoto = async () => {
    playClick();
    hapticImpactLight();

    if (Capacitor.isNativePlatform()) {
      try {
        setIsCapturingPhoto(true);
        const photo = await CapacitorCamera.getPhoto({
          quality: 80,
          allowEditing: false,
          resultType: CameraResultType.DataUrl,
          source: CameraSource.Prompt,
          promptLabelHeader: "صورة الحملة الترويجية",
          promptLabelPhoto: "اختيار من المعرض",
          promptLabelPicture: "التقاط بالكاميرا",
          promptLabelCancel: "إلغاء",
        });
        if (photo?.dataUrl) {
          await processCapturedCampaignPhoto(photo.dataUrl);
          return;
        }
      } catch (err: any) {
        const msg = String(err?.message || "").toLowerCase();
        if (msg.includes("cancel") || msg.includes("user cancelled")) {
          return;
        }
      } finally {
        setIsCapturingPhoto(false);
      }
    }

    photoInputRef.current?.click();
  };

  const handlePhotoFileChange = async (
    e: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      setIsCapturingPhoto(true);
      const saved = await saveImage(file);
      setCampaignImage(saved);
      playSuccess();
      hapticNotificationSuccess();
      showQuickNotice("تم إرفاق صورة الحملة الترويجية بنجاح", "success");
    } catch {
      playError();
      hapticNotificationError();
    } finally {
      setIsCapturingPhoto(false);
    }
  };

  // --- External Hardware Connect Handlers ---
  const handleConnectSerialScanner = async () => {
    playClick();
    setIsConnectingHardware(true);
    try {
      const res = await connectDirectSerialScanner();
      if (res.success) {
        playSuccess();
        hapticNotificationSuccess();
        const st = getHardwareScannerStatus();
        showQuickNotice(
          `تم ربط قارئ الباركود السلكي (${st.serialPortName || "Serial"})`,
          "success",
        );
      } else if (res.error && res.error !== "CANCELLED") {
        playError();
        showQuickNotice(res.error, "error");
      }
    } finally {
      setIsConnectingHardware(false);
      setScannerStatus(getHardwareScannerStatus());
    }
  };

  const handleConnectHidScanner = async () => {
    playClick();
    setIsConnectingHardware(true);
    try {
      const res = await connectDirectHidScanner();
      if (res.success) {
        playSuccess();
        hapticNotificationSuccess();
        showQuickNotice(
          `تم ربط قارئ USB HID (${res.deviceName || "HID"})`,
          "success",
        );
      } else if (res.error && res.error !== "CANCELLED") {
        playError();
        showQuickNotice(res.error, "error");
      }
    } finally {
      setIsConnectingHardware(false);
      setScannerStatus(getHardwareScannerStatus());
    }
  };

  const handleConnectBluetoothPrinter = async () => {
    playClick();
    setIsConnectingHardware(true);
    try {
      const res = await connectWebBluetooth({ forcePrompt: true });
      if (res.isConnected) {
        setBtPrinterName(
          res.deviceName || getActiveBluetoothDeviceName() || "طابعة بلوتوث",
        );
        playSuccess();
        hapticNotificationSuccess();
        showQuickNotice(
          `تم الاتصال بالطابعة: ${res.deviceName || "بلوتوث"}`,
          "success",
        );
      } else if (res.error && !res.error.includes("إلغاء")) {
        playError();
        showQuickNotice(res.error, "error");
      }
    } finally {
      setIsConnectingHardware(false);
    }
  };

  const handleConnectUsbOrSerialPrinter = async () => {
    playClick();
    setIsConnectingHardware(true);
    try {
      const res = isWebUsbSupported()
        ? await connectWebUsb()
        : await connectWebSerial();
      if (res.isConnected) {
        playSuccess();
        hapticNotificationSuccess();
        showQuickNotice(
          `تم ربط الطابعة السلكية: ${res.deviceName || "USB/Serial"}`,
          "success",
        );
      } else if (res.error && !res.error.includes("إلغاء")) {
        playError();
        showQuickNotice(res.error, "error");
      }
    } finally {
      setIsConnectingHardware(false);
    }
  };

  const handleCopyNumbers = async () => {
    const selectedList =
      selectedIds.size > 0
        ? filteredList.filter((c) => selectedIds.has(c.id))
        : filteredList;
    if (selectedList.length === 0) return;
    const numbers = selectedList.map((c) => c.phone).join("\n");
    try {
      if (Capacitor.isNativePlatform()) {
        await Clipboard.write({ string: numbers });
      } else {
        await navigator.clipboard.writeText(numbers);
      }
      setCopied(true);
      playSuccess();
      setTimeout(() => setCopied(false), 2000);
    } catch {
      showDialog({
        title: "خطأ",
        message: "فشل النسخ. يرجى التحقق من الصلاحيات.",
        variant: "danger",
      });
    }
  };

  const insertVariable = (variable: string) => {
    setMessage((prev) => prev + variable);
  };

  const applyTemplate = (text: string) => {
    setMessage(text.replace(/{appName}/g, appName || settings.appName || "المحل"));
  };

  const getProcessedMessage = (item: RecipientItem) => {
    if (!message) return "";
    let finalMsg = message;
    const trimmedName = item.name.trim();
    const firstName = trimmedName.split(/\s+/)[0] || trimmedName;
    const storeName = appName || settings.appName || "المحل";
    finalMsg = finalMsg.replace(/{name}/g, firstName);
    finalMsg = finalMsg.replace(/{fullName}/g, trimmedName);
    finalMsg = finalMsg.replace(/{phone}/g, item.phone || "");
    finalMsg = finalMsg.replace(/{appName}/g, storeName);
    finalMsg = finalMsg.replace(/{barcode}/g, item.barcode || "");

    if (targetAudience === "CUSTOMERS") {
      finalMsg = finalMsg.replace(
        /{remaining}/g,
        item.debt ? item.debt.toString() : "0",
      );
      finalMsg = finalMsg.replace(
        /{totalSpent}/g,
        item.totalSpent ? item.totalSpent.toString() : "0",
      );
      finalMsg = finalMsg.replace(
        /{orderCount}/g,
        item.orderCount ? item.orderCount.toString() : "0",
      );
    } else {
      finalMsg = finalMsg.replace(
        /{salary}/g,
        item.totalSpent ? item.totalSpent.toString() : "0",
      );
    }
    return finalMsg;
  };

  const sendToItem = async (item: RecipientItem) => {
    const finalMsg = getProcessedMessage(item);
    if (!finalMsg.trim() && !campaignImage) {
      showDialog({
        title: "تنبيه",
        message: "الرجاء كتابة نص الرسالة أو إرفاق صورة أولاً",
        variant: "info",
      });
      return;
    }
    if (!isValidWhatsAppPhone(item.phone)) {
      playError();
      hapticNotificationError();
      showQuickNotice(
        `رقم الهاتف (${item.phone}) للعميل "${item.name}" غير مكتمل أو غير صالح لواتساب`,
        "error",
      );
      return;
    }

    playClick();
    hapticImpactLight();
    setSentSet((prev) => new Set(prev).add(item.id));
    setPreviewItem(item);

    const baseUrl = isMobileDevice
      ? "https://api.whatsapp.com/send"
      : "https://web.whatsapp.com/send";
    void openExternalUrl(
      `${baseUrl}?phone=${item.phone}&text=${encodeURIComponent(finalMsg)}`,
    );
  };

  const sendSmsToItem = async (item: RecipientItem) => {
    const finalMsg = getProcessedMessage(item);
    if (!finalMsg.trim()) {
      showQuickNotice("يرجى كتابة نص الرسالة قبل إرسال SMS", "error");
      return;
    }
    const cleanPhone = String(item.phone || "").replace(/\D/g, "");
    if (!cleanPhone || cleanPhone.length < 7) {
      showQuickNotice(`رقم الهاتف غير صالح لرسائل SMS: ${item.name}`, "error");
      return;
    }
    playClick();
    hapticImpactLight();
    setSentSet((prev) => new Set(prev).add(item.id));
    setPreviewItem(item);
    const sep = /iPhone|iPad|iPod/i.test(navigator.userAgent) ? "&" : "?";
    void openExternalUrl(
      `sms:+${cleanPhone}${sep}body=${encodeURIComponent(finalMsg)}`,
    );
  };

  const shareImageWithMessage = async (item: RecipientItem) => {
    const finalMsg = getProcessedMessage(item);
    if (!campaignImage) {
      await sendToItem(item);
      return;
    }
    playClick();
    hapticImpactLight();
    setSentSet((prev) => new Set(prev).add(item.id));
    setPreviewItem(item);

    try {
      if (Capacitor.isNativePlatform()) {
        const base64Data = campaignImage.includes(",")
          ? campaignImage.split(",")[1]
          : campaignImage;
        const result = await Filesystem.writeFile({
          path: `campaign_${Date.now()}.jpg`,
          data: base64Data,
          directory: Directory.Cache,
        });
        await Share.share({
          title: `رسالة إلى ${item.name}`,
          text: finalMsg,
          url: result.uri,
        });
        return;
      }

      if (navigator.share) {
        const res = await fetch(campaignImage);
        const blob = await res.blob();
        const file = new File([blob], "campaign.jpg", {
          type: blob.type || "image/jpeg",
        });
        const shareData: ShareData = {
          text: finalMsg,
          files: [file],
        };
        if (!navigator.canShare || navigator.canShare(shareData)) {
          await navigator.share(shareData);
          return;
        }
      }

      // Fallback on desktop Web/Windows if Web Share doesn't support files: copy text & open WhatsApp
      await navigator.clipboard.writeText(finalMsg).catch(() => {});
      showQuickNotice(
        "تم نسخ النص وفتح واتساب — الصق الصورة المرفقة داخل المحادثة",
        "info",
      );
      const baseUrl = isMobileDevice
        ? "https://api.whatsapp.com/send"
        : "https://web.whatsapp.com/send";
      void openExternalUrl(
        `${baseUrl}?phone=${item.phone}&text=${encodeURIComponent(finalMsg)}`,
      );
    } catch (err: any) {
      const msg = String(err?.message || "").toLowerCase();
      if (!msg.includes("cancel") && err?.name !== "AbortError") {
        showQuickNotice("تعذرت المشاركة المباشرة، جاري فتح واتساب", "info");
        await sendToItem(item);
      }
    }
  };

  const handleSendNextUnsent = () => {
    const activePool =
      selectedIds.size > 0
        ? filteredList.filter((i) => selectedIds.has(i.id))
        : filteredList;
    const nextTarget = activePool.find(
      (i) => !sentSet.has(i.id) && isValidWhatsAppPhone(i.phone),
    );
    if (!nextTarget) {
      const hasInvalidOnly = activePool.some((i) => !sentSet.has(i.id));
      if (hasInvalidOnly) {
        playError();
        showQuickNotice("المتبقون في القائمة لديهم أرقام غير صالحة لواتساب", "error");
        return;
      }
      playSuccess();
      hapticNotificationSuccess();
      showQuickNotice("تم إرسال الحملة لجميع المستلمين في القائمة الحالية!", "success");
      return;
    }
    void sendToItem(nextTarget);
  };

  const handleResetCampaignProgress = () => {
    playClick();
    hapticImpactLight();
    setSentSet(new Set());
    try {
      localStorage.removeItem(BULK_SENT_IDS_KEY);
    } catch {}
    showQuickNotice("تم تصفير سجل الإرسال لبدء حملة جديدة", "info");
  };

  const toggleSelectItem = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleToggleSelectAll = () => {
    playClick();
    if (
      filteredList.length > 0 &&
      filteredList.every((i) => selectedIds.has(i.id))
    ) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(filteredList.map((i) => i.id)));
    }
  };

  // --- Printing: Campaign Report & Promo QR Card ---
  const handlePrintCampaignReport = () => {
    playClick();
    hapticImpactLight();
    const activePool =
      selectedIds.size > 0
        ? filteredList.filter((i) => selectedIds.has(i.id))
        : filteredList;
    const titleApp = appName || settings.appName || "أندرو";

    const rowsHtml = activePool
      .slice(0, 60)
      .map(
        (item, idx) => `
          <tr>
            <td style="padding:4px 3px;border-bottom:1px dashed #ccc;font-size:11px;">${idx + 1}</td>
            <td style="padding:4px 3px;border-bottom:1px dashed #ccc;font-size:11px;font-weight:700;">${escapePrintHtml(item.name)}</td>
            <td style="padding:4px 3px;border-bottom:1px dashed #ccc;font-size:10px;font-family:monospace;" dir="ltr">${escapePrintHtml(item.phone)}</td>
            <td style="padding:4px 3px;border-bottom:1px dashed #ccc;font-size:10px;text-align:left;">${sentSet.has(item.id) ? "تم ✓" : item.debt > 0 ? `-${item.debt}` : "قيد الإرسال"}</td>
          </tr>
        `,
      )
      .join("");

    const html = `
      <div class="thermal-receipt" dir="rtl" style="font-family:'Cairo',sans-serif;padding:4mm;color:#000;background:#fff;overflow:visible !important;height:auto !important;">
        <div style="text-align:center;border-bottom:2px solid #000;padding-bottom:6px;margin-bottom:8px;overflow:visible !important;">
          <div style="font-size:15px;font-weight:900;line-height:1.25;">${escapePrintHtml(titleApp)}</div>
          <div style="font-size:12px;font-weight:800;line-height:1.25;">كشف حملة الرسائل الجماعية</div>
          <div style="font-size:10px;color:#444;line-height:1.25;">${escapePrintHtml(new Date().toLocaleString("ar-EG"))}</div>
        </div>
        <div style="font-size:11px;margin-bottom:8px;line-height:1.45;overflow:visible !important;">
          <div><strong>الفئة:</strong> ${targetAudience === "CUSTOMERS" ? "العملاء" : "الموظفين"}</div>
          <div><strong>المستهدفون:</strong> ${activePool.length} | <strong>المُرسل:</strong> ${activePool.filter((i) => sentSet.has(i.id)).length}</div>
          ${message.trim() ? `<div style="margin-top:4px;padding:4px;border:1px dashed #666;border-radius:4px;font-size:10px;white-space:pre-wrap;overflow:visible !important;">${escapePrintHtml(message)}</div>` : ""}
        </div>
        <table style="width:100%;border-collapse:collapse;">
          <thead>
            <tr style="border-bottom:1.5px solid #000;font-size:10px;">
              <th style="text-align:right;padding:3px;">#</th>
              <th style="text-align:right;padding:3px;">الاسم</th>
              <th style="text-align:right;padding:3px;">الهاتف</th>
              <th style="text-align:left;padding:3px;">الحالة</th>
            </tr>
          </thead>
          <tbody>
            ${rowsHtml || `<tr><td colspan="4" style="text-align:center;padding:8px;font-size:11px;">لا يوجد مستلمون</td></tr>`}
          </tbody>
        </table>
      </div>
    `;

    setPrintTitle("كشف حملة الرسائل الجماعية");
    setPrintContent(html);
    setPrintCategory("thermal");
    setPrintWindowContext("bulk_campaign_thermal");
    setPrintFormat(
      isValidPaperSize(settings.defaultThermalPaperSize)
        ? settings.defaultThermalPaperSize
        : "80mm",
    );
    setShowPrintPreview(true);
  };

  const handlePrintCampaignQrCard = async () => {
    playClick();
    hapticImpactLight();
    const targetItem = previewItem || filteredList[0];
    const titleApp = appName || settings.appName || "أندرو";
    const promoText = message.trim()
      ? targetItem
        ? getProcessedMessage(targetItem)
        : message.trim()
      : `مرحباً بكم في ${titleApp}`;

    const codeValue = targetItem
      ? targetItem.barcode || targetItem.phone || targetItem.id
      : titleApp;
    const qrPayload = targetItem
      ? `https://wa.me/${targetItem.phone}?text=${encodeURIComponent(promoText)}`
      : `CUST:${codeValue}`;

    let qrDataUrl = "";
    try {
      qrDataUrl = await QRCode.toDataURL(qrPayload, {
        width: 220,
        margin: 1,
        errorCorrectionLevel: "M",
      });
    } catch {}

    const barcodeDataUrl = targetItem
      ? generateLinearBarcodeDataUrl(codeValue, {
          barWidth: 2,
          height: 76,
          margin: 10,
          displayValue: true,
          fontSize: 15,
          textMargin: 2,
        })
      : "";

    const html = `
      <div class="label-card" dir="rtl" style="font-family:'Cairo',sans-serif;text-align:center;padding:1.5mm 2mm;border:1px solid #000;border-radius:4px;background:#fff;color:#000;box-sizing:border-box;overflow:visible !important;height:auto !important;">
        <div style="font-size:9px;font-weight:800;border-bottom:1px dashed #000;padding-bottom:1px;margin-bottom:2px;line-height:1.2;overflow:visible !important;">
          ${escapePrintHtml(titleApp)} • بطاقة تواصل QR
        </div>
        ${targetItem ? `<div style="font-size:11px;font-weight:900;margin-bottom:1px;line-height:1.2;white-space:pre-wrap;letter-spacing:normal;word-spacing:normal;overflow:visible !important;">${escapePrintHtml(targetItem.name)}</div>` : ""}
        <div style="display:flex;align-items:center;justify-content:center;gap:4px;overflow:visible !important;">
          ${qrDataUrl ? `<img src="${qrDataUrl}" style="width:14mm;height:14mm;object-fit:contain;image-rendering:pixelated;" />` : ""}
        </div>
        ${barcodeDataUrl ? `<div style="margin-top:2px;background:#fff;overflow:visible !important;"><img src="${barcodeDataUrl}" style="width:100%;max-width:100%;height:12mm;object-fit:contain;image-rendering:pixelated;" /></div>` : ""}
      </div>
    `;

    setPrintTitle(
      targetItem ? `ملصق QR - ${targetItem.name}` : "بطاقة تواصل QR للحملة",
    );
    setPrintContent(html);
    setPrintCategory("barcode");
    setPrintWindowContext("bulk_campaign_barcode");
    setPrintFormat(
      isValidPaperSize(settings.defaultBarcodePaperSize)
        ? settings.defaultBarcodePaperSize
        : "50x30",
    );
    setShowPrintPreview(true);
  };

  const progress = useMemo(() => {
    const total = filteredList.length;
    const sent = filteredList.filter((c) => sentSet.has(c.id)).length;
    const percent = total > 0 ? (sent / total) * 100 : 0;
    return { sent, total, percent };
  }, [filteredList, sentSet]);

  const activeTemplates =
    targetAudience === "CUSTOMERS" ? CUSTOMER_TEMPLATES : EMPLOYEE_TEMPLATES;

  const hasAnyExternalScanner =
    scannerStatus.serialConnected ||
    scannerStatus.hidConnected ||
    settings.barcodeScannerType !== "camera";

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-[100] bg-black/80 backdrop-blur-md flex items-center justify-center p-0 md:p-6 animate-fade-in">
      <div className="bg-white dark:bg-slate-900 w-full h-full md:rounded-3xl md:h-[92vh] md:max-w-6xl shadow-2xl overflow-hidden flex flex-col relative">
        {/* Hidden Cross-Platform Campaign Photo Input */}
        <input
          ref={photoInputRef}
          type="file"
          accept="image/*"
          capture="environment"
          onChange={handlePhotoFileChange}
          className="hidden"
        />

        {/* Main Header - Hidden on mobile if in list view */}
        <div
          className={`bg-slate-900 p-4 pt-[calc(1rem+env(safe-area-inset-top))] md:pt-4 justify-between items-center text-white shrink-0 ${isMobileDevice && viewMode === "list" ? "hidden md:flex" : "flex"}`}
        >
          <div className="flex items-center gap-3">
            <div className="bg-slate-800 p-2 rounded-xl text-amber-500">
              <MessageCircle size={24} />
            </div>
            <div>
              <h2 className="font-bold text-lg">رسائل جماعية</h2>
              <p className="text-xs text-slate-400">
                حملات واتساب • المسح بالكاميرا والأجهزة الخارجية
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                playClick();
                setShowHardwareDrawer((prev) => !prev);
              }}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border transition ${
                showHardwareDrawer ||
                scannerStatus.serialConnected ||
                scannerStatus.hidConnected ||
                btPrinterName
                  ? "bg-amber-500/20 text-amber-300 border-amber-500/40"
                  : "bg-slate-800 text-slate-300 border-slate-700 hover:text-white"
              }`}
              title="الأجهزة الخارجية (قارئ الباركود والطابعة)"
            >
              <Cpu size={15} />
              <span className="hidden sm:inline">الأجهزة الخارجية</span>
              {(scannerStatus.serialConnected ||
                scannerStatus.hidConnected ||
                btPrinterName) && (
                <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
              )}
            </button>

            <button
              type="button"
              onClick={() => {
                playClick();
                setShowScanner(true);
              }}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-amber-500 hover:bg-amber-600 text-slate-950 rounded-xl text-xs font-black transition shadow-sm active:scale-95"
              title="مسح باركود عميل أو طلب بالكاميرا"
            >
              <Camera size={15} />
              <span className="hidden sm:inline">مسح بالكاميرا</span>
            </button>

            <button
              type="button"
              onClick={handlePrintCampaignReport}
              className="hidden sm:flex items-center gap-1.5 px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-xl text-xs font-bold border border-slate-700 transition"
              title="طباعة تقرير الحملة"
            >
              <Printer size={15} className="text-emerald-400" />
              <span>طباعة التقرير</span>
            </button>

            <button
              onClick={onClose}
              className="hover:bg-white/10 p-2 rounded-full transition text-slate-400 hover:text-white"
            >
              <X size={24} />
            </button>
          </div>
        </div>

        {/* External Hardware Bar (Android, iOS, Windows, Web) */}
        {showHardwareDrawer && (
          <div className="bg-slate-800 text-white px-4 py-3 border-b border-slate-700 flex flex-wrap items-center justify-between gap-2 text-xs shrink-0 animate-fade-in z-20">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-900 text-emerald-400 font-bold border border-slate-700">
                <Keyboard size={13} />
                <span>
                  {scannerStatus.serialConnected
                    ? `متصل: ${scannerStatus.serialPortName}`
                    : scannerStatus.hidConnected
                      ? `متصل: ${scannerStatus.hidDeviceName}`
                      : hasAnyExternalScanner
                        ? `قارئ USB / بلوتوث HID جاهز (${platformInfo.currentPlatformId})`
                        : "وضع الكاميرا فقط"}
                </span>
              </span>

              {btPrinterName && (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-blue-950/60 text-blue-300 font-bold border border-blue-700/40">
                  <Bluetooth size={13} />
                  <span>{btPrinterName}</span>
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {isWebSerialSupported() && (
                <button
                  type="button"
                  disabled={isConnectingHardware}
                  onClick={handleConnectSerialScanner}
                  className="px-2.5 py-1.5 bg-slate-700 hover:bg-slate-600 rounded-lg font-bold flex items-center gap-1 transition disabled:opacity-50"
                >
                  <Usb size={13} className="text-amber-400" />
                  <span>قارئ COM / Serial</span>
                </button>
              )}
              {"hid" in navigator && (
                <button
                  type="button"
                  disabled={isConnectingHardware}
                  onClick={handleConnectHidScanner}
                  className="px-2.5 py-1.5 bg-slate-700 hover:bg-slate-600 rounded-lg font-bold flex items-center gap-1 transition disabled:opacity-50"
                >
                  <ScanLine size={13} className="text-emerald-400" />
                  <span>قارئ USB HID</span>
                </button>
              )}
              {(isWebBluetoothSupported() || Capacitor.isNativePlatform()) && (
                <button
                  type="button"
                  disabled={isConnectingHardware}
                  onClick={handleConnectBluetoothPrinter}
                  className="px-2.5 py-1.5 bg-blue-600/80 hover:bg-blue-600 rounded-lg font-bold flex items-center gap-1 transition disabled:opacity-50"
                >
                  <Bluetooth size={13} />
                  <span>ربط طابعة بلوتوث</span>
                </button>
              )}
              {(isWebUsbSupported() || isWebSerialSupported()) && (
                <button
                  type="button"
                  disabled={isConnectingHardware}
                  onClick={handleConnectUsbOrSerialPrinter}
                  className="px-2.5 py-1.5 bg-emerald-600/80 hover:bg-emerald-600 rounded-lg font-bold flex items-center gap-1 transition disabled:opacity-50"
                >
                  <Printer size={13} />
                  <span>طابعة سلكية USB</span>
                </button>
              )}
              {(scannerStatus.serialConnected || scannerStatus.hidConnected) && (
                <button
                  type="button"
                  onClick={async () => {
                    await disconnectHardwareScanners();
                    setScannerStatus(getHardwareScannerStatus());
                    showQuickNotice("تم فصل القارئ السلكي المباشر", "info");
                  }}
                  className="px-2.5 py-1.5 bg-rose-600/80 hover:bg-rose-600 rounded-lg font-bold transition"
                >
                  فصل القارئ
                </button>
              )}
            </div>
          </div>
        )}

        {/* Quick Hardware / Scan Feedback Toast */}
        {hardwareNotice && (
          <div
            className={`px-4 py-2 text-xs font-bold flex items-center justify-between gap-2 shrink-0 z-20 ${
              hardwareNotice.type === "success"
                ? "bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-b border-emerald-200 dark:border-emerald-800"
                : hardwareNotice.type === "error"
                  ? "bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 border-b border-rose-200 dark:border-rose-800"
                  : "bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border-b border-amber-200 dark:border-amber-800"
            }`}
          >
            <span className="flex items-center gap-1.5">
              <CheckCircle2 size={14} />
              <span>{hardwareNotice.text}</span>
            </span>
            {hardwareNotice.matchedItem && (
              <button
                type="button"
                onClick={() => void sendToItem(hardwareNotice.matchedItem!)}
                className="px-2.5 py-1 bg-emerald-600 text-white rounded-lg font-black text-[11px] hover:bg-emerald-700 transition shrink-0 flex items-center gap-1"
              >
                <Send size={12} />
                <span>إرسال واتساب الآن</span>
              </button>
            )}
          </div>
        )}

        {/* Content Body */}
        <div
          onTouchStart={bulkSwipeHandlers.onTouchStart}
          onTouchMove={bulkSwipeHandlers.onTouchMove}
          onTouchEnd={bulkSwipeHandlers.onTouchEnd}
          className="flex-1 flex flex-col md:flex-row overflow-hidden relative touch-pan-y"
        >
          {/* LEFT PANEL: EDITOR */}
          <div
            className={`w-full md:w-[440px] bg-slate-50 dark:bg-slate-950 flex flex-col border-b md:border-b-0 md:border-l border-slate-200 dark:border-slate-800 shrink-0 transition-transform duration-300 ${isMobileDevice && viewMode === "list" ? "hidden" : "flex h-full"}`}
          >
            <div className="p-4 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
              {/* Audience Switch (preserves each audience draft in localStorage) */}
              <div className="flex bg-slate-100 dark:bg-slate-800 p-1 rounded-xl">
                <button
                  onClick={() => {
                    setTargetAudience("CUSTOMERS");
                    setMessage(loadStoredDraft(BULK_DRAFT_CUSTOMERS_KEY));
                    setFilterType("ALL");
                    setPreviewItem(null);
                  }}
                  className={`flex-1 py-2 rounded-lg text-xs font-bold transition flex items-center justify-center gap-2 ${targetAudience === "CUSTOMERS" ? "bg-white dark:bg-slate-700 shadow text-amber-600" : "text-slate-500"}`}
                >
                  <Users size={16} /> العملاء ({customersList.length})
                </button>
                <button
                  onClick={() => {
                    setTargetAudience("EMPLOYEES");
                    setMessage(loadStoredDraft(BULK_DRAFT_EMPLOYEES_KEY));
                    setFilterType("ALL");
                    setPreviewItem(null);
                  }}
                  className={`flex-1 py-2 rounded-lg text-xs font-bold transition flex items-center justify-center gap-2 ${targetAudience === "EMPLOYEES" ? "bg-white dark:bg-slate-700 shadow text-blue-600" : "text-slate-500"}`}
                >
                  <User size={16} /> الموظفين ({employeesList.length})
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-5 custom-scrollbar bg-slate-50/50 dark:bg-slate-950">
              <label className="text-xs font-bold text-slate-500 mb-3 block uppercase tracking-wider">
                اختر قالباً جاهزاً
              </label>
              <div className="grid grid-cols-2 gap-2.5 mb-5">
                {activeTemplates.map((t) => (
                  <button
                    key={t.id}
                    onClick={() => applyTemplate(t.text)}
                    className={`flex flex-col items-center justify-center p-3 rounded-xl border transition-all hover:shadow-md hover:scale-[1.02] active:scale-95 group bg-white dark:bg-slate-900 ${t.color.replace("bg-", "hover:bg-opacity-80 ")}`}
                  >
                    <div className={`p-2 rounded-full mb-1.5 ${t.color}`}>
                      <t.icon size={16} />
                    </div>
                    <span className="text-xs font-bold text-slate-700 dark:text-slate-300">
                      {t.label}
                    </span>
                  </button>
                ))}
              </div>

              <div className="space-y-2">
                <div className="flex flex-wrap justify-between items-center gap-1.5">
                  <label className="text-xs font-bold text-slate-500">
                    نص الرسالة
                  </label>
                  <div className="flex flex-wrap gap-1">
                    <button
                      onClick={() => insertVariable("{name}")}
                      className="text-[10px] bg-indigo-100 dark:bg-indigo-900/30 text-indigo-700 dark:text-indigo-300 px-2 py-1 rounded-md font-bold hover:bg-indigo-200 transition flex items-center gap-1"
                    >
                      <Wand2 size={10} /> الاسم
                    </button>
                    <button
                      onClick={() => insertVariable("{appName}")}
                      className="text-[10px] bg-amber-100 dark:bg-amber-900/30 text-amber-700 dark:text-amber-300 px-2 py-1 rounded-md font-bold hover:bg-amber-200 transition"
                    >
                      المحل
                    </button>
                    {targetAudience === "CUSTOMERS" ? (
                      <>
                        <button
                          onClick={() => insertVariable("{remaining}")}
                          className="text-[10px] bg-red-100 dark:bg-red-900/30 text-red-700 dark:text-red-300 px-2 py-1 rounded-md font-bold hover:bg-red-200 transition flex items-center gap-1"
                        >
                          <Clock size={10} /> المتبقي
                        </button>
                        <button
                          onClick={() => insertVariable("{orderCount}")}
                          className="text-[10px] bg-emerald-100 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-300 px-2 py-1 rounded-md font-bold hover:bg-emerald-200 transition"
                        >
                          الطلبات
                        </button>
                      </>
                    ) : (
                      <button
                        onClick={() => insertVariable("{salary}")}
                        className="text-[10px] bg-emerald-100 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-300 px-2 py-1 rounded-md font-bold hover:bg-emerald-200 transition"
                      >
                        الراتب
                      </button>
                    )}
                  </div>
                </div>
                <div className="relative group">
                  <textarea
                    value={message}
                    onChange={(e) => setMessage(e.target.value)}
                    className="w-full p-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl min-h-[115px] outline-none font-medium text-slate-800 dark:text-white resize-none text-sm leading-relaxed shadow-sm focus:ring-2 focus:ring-amber-500/50 transition-all"
                    placeholder="اكتب رسالتك هنا... يمكنك استخدام {name} و {appName} و {remaining}"
                  />
                  {message && (
                    <button
                      onClick={() => setMessage("")}
                      className="absolute bottom-3 left-3 p-1.5 text-slate-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-full transition"
                      title="مسح النص"
                    >
                      <RefreshCw size={14} />
                    </button>
                  )}
                </div>
              </div>

              {/* Camera Photo Attachment for Campaigns */}
              <div className="mt-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-3 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  {campaignImage ? (
                    <img
                      src={campaignImage}
                      alt="صورة الحملة"
                      className="w-12 h-12 rounded-xl object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                    />
                  ) : (
                    <div className="w-12 h-12 rounded-xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-400 shrink-0">
                      <ImageIcon size={20} />
                    </div>
                  )}
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-slate-700 dark:text-slate-200 truncate">
                      {campaignImage ? "صورة ترويجية مرفقة" : "إرفاق صورة بالكاميرا / المعرض"}
                    </div>
                    <div className="text-[10px] text-slate-400 truncate">
                      تُشارك مع النص في الحملات والعروض
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    disabled={isCapturingPhoto}
                    onClick={handleCaptureCampaignPhoto}
                    className="px-3 py-1.5 bg-amber-500/15 text-amber-600 dark:text-amber-400 hover:bg-amber-500/25 rounded-xl text-xs font-bold flex items-center gap-1 transition disabled:opacity-50"
                  >
                    {isCapturingPhoto ? (
                      <Loader2 size={14} className="animate-spin" />
                    ) : (
                      <Camera size={14} />
                    )}
                    <span>{campaignImage ? "تغيير" : "التقاط"}</span>
                  </button>
                  {campaignImage && (
                    <button
                      type="button"
                      onClick={() => setCampaignImage("")}
                      className="p-1.5 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-900/20 rounded-xl transition"
                      title="إزالة الصورة"
                    >
                      <Trash2 size={15} />
                    </button>
                  )}
                </div>
              </div>

              <div className="mt-5">
                <label className="text-xs font-bold text-slate-400 mb-2 flex items-center gap-2">
                  <Smartphone size={14} /> معاينة حية (شكل واتساب)
                </label>
                <div className="bg-[#e5ddd5] dark:bg-[#0b141a] p-4 rounded-xl border border-slate-200 dark:border-slate-800 relative overflow-hidden shadow-inner min-h-[100px]">
                  <div
                    className="absolute inset-0 opacity-10 pointer-events-none"
                    style={{
                      backgroundImage:
                        'url("https://user-images.githubusercontent.com/15075759/28719144-86dc0f70-73b1-11e7-911d-60d70fcded21.png")',
                    }}
                  ></div>
                  {previewItem ? (
                    <div className="bg-white dark:bg-[#202c33] p-3 rounded-lg rounded-tr-none shadow-sm relative max-w-[90%] float-right mb-2 animate-slide-up">
                      {campaignImage && (
                        <img
                          src={campaignImage}
                          alt="معاينة المرفق"
                          className="w-full max-h-36 object-cover rounded-md mb-2"
                        />
                      )}
                      <p className="text-sm text-slate-800 dark:text-slate-100 whitespace-pre-wrap leading-relaxed dir-rtl">
                        {getProcessedMessage(previewItem) || (
                          <span className="opacity-40 italic">
                            ...نص الرسالة سيظهر هنا
                          </span>
                        )}
                      </p>
                      <div className="text-[9px] text-slate-400 text-left mt-1 flex justify-end gap-1 items-end">
                        <span>
                          {new Date().toLocaleTimeString([], {
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                        </span>
                        <Check size={14} className="text-blue-400" />
                      </div>
                    </div>
                  ) : (
                    <div className="flex items-center justify-center h-20 text-slate-500 text-xs opacity-70">
                      اختر شخصاً للمعاينة
                    </div>
                  )}
                </div>
              </div>

              {/* Mobile Proceed Button */}
              <div className="md:hidden mt-6 pb-6">
                <button
                  onClick={() => setViewMode("list")}
                  disabled={!message.trim() && !campaignImage}
                  className="w-full py-4 bg-slate-900 text-white rounded-xl font-bold flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed shadow-lg"
                >
                  اختيار المستلمين{" "}
                  <ChevronRight size={18} className="rotate-180" />
                </button>
              </div>
            </div>
          </div>

          {/* RIGHT PANEL: LIST */}
          <div
            className={`flex-1 flex flex-col bg-white dark:bg-slate-900 overflow-hidden transition-all duration-300 ${isMobileDevice && viewMode === "editor" ? "hidden" : "flex"}`}
          >
            {/* Mobile Top Header */}
            <div className="md:hidden bg-white dark:bg-slate-800 p-3 border-b border-slate-200 dark:border-slate-700 flex items-center justify-between gap-2 sticky top-0 z-20">
              <div className="flex items-center gap-2">
                <button
                  onClick={() => setViewMode("editor")}
                  className="p-2 bg-slate-100 dark:bg-slate-700 rounded-full text-slate-600 dark:text-slate-300"
                >
                  <ArrowRight size={20} />
                </button>
                <span className="font-bold text-slate-800 dark:text-white">
                  قائمة المستلمين
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setShowScanner(true)}
                  className="p-2 bg-amber-500 text-slate-950 rounded-xl font-bold"
                  title="مسح بالكاميرا"
                >
                  <Camera size={17} />
                </button>
                <button
                  type="button"
                  onClick={handlePrintCampaignReport}
                  className="p-2 bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-xl"
                  title="طباعة"
                >
                  <Printer size={17} />
                </button>
              </div>
            </div>

            <div className="p-4 border-b border-slate-100 dark:border-slate-800 flex flex-col gap-3 shadow-sm z-10 bg-white dark:bg-slate-900 pt-4">
              <div className="flex gap-2">
                <div className="relative flex-1 group">
                  <Search
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 group-focus-within:text-amber-500 transition-colors"
                    size={16}
                  />
                  <input
                    type="text"
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    placeholder="بحث بالاسم، الهاتف، أو باركود العميل/الطلب..."
                    className="w-full pr-9 pl-3 py-2.5 bg-slate-100 dark:bg-slate-800 rounded-xl text-xs font-bold outline-none focus:ring-2 focus:ring-amber-500 transition-all text-slate-800 dark:text-white"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => {
                    playClick();
                    setShowScanner(true);
                  }}
                  className="bg-amber-500 hover:bg-amber-600 text-slate-950 px-3 rounded-xl transition flex items-center justify-center shadow-sm"
                  title="مسح باركود المستلم بالكاميرا"
                >
                  <ScanLine size={18} />
                </button>
                <button
                  type="button"
                  onClick={handleToggleSelectAll}
                  className="bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 px-3 rounded-xl hover:bg-slate-200 dark:hover:bg-slate-700 transition flex items-center justify-center"
                  title="تحديد / إلغاء تحديد الكل"
                >
                  {filteredList.length > 0 &&
                  filteredList.every((i) => selectedIds.has(i.id)) ? (
                    <CheckSquare size={18} className="text-amber-500" />
                  ) : (
                    <Square size={18} />
                  )}
                </button>
                <button
                  onClick={handleCopyNumbers}
                  className="bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 px-3 rounded-xl hover:bg-slate-200 dark:hover:bg-slate-700 transition flex items-center justify-center"
                  title="نسخ أرقام الهواتف"
                >
                  {copied ? (
                    <Check size={18} className="text-green-500" />
                  ) : (
                    <Copy size={18} />
                  )}
                </button>
              </div>

              <div className="flex gap-2 overflow-x-auto no-scrollbar pb-1">
                {(targetAudience === "CUSTOMERS"
                  ? [
                      { id: "ALL", label: "الكل", icon: Users },
                      { id: "UNSENT", label: "لم يُرسل لهم", icon: Clock },
                      { id: "VIP", label: "كبار العملاء", icon: Crown },
                      { id: "DEBT", label: "عليهم ديون", icon: AlertCircle },
                      { id: "POTENTIAL", label: "عملاء محتملين", icon: UserPlus },
                      { id: "RECENT", label: "نشط مؤخراً", icon: HistoryIcon },
                      ...(selectedIds.size > 0
                        ? [
                            {
                              id: "SELECTED",
                              label: `المحدد (${selectedIds.size})`,
                              icon: CheckCircle2,
                            },
                          ]
                        : []),
                    ]
                  : [
                      { id: "ALL", label: "الكل", icon: Users },
                      { id: "UNSENT", label: "لم يُرسل لهم", icon: Clock },
                      ...(selectedIds.size > 0
                        ? [
                            {
                              id: "SELECTED",
                              label: `المحدد (${selectedIds.size})`,
                              icon: CheckCircle2,
                            },
                          ]
                        : []),
                    ]
                ).map((f) => (
                  <button
                    key={f.id}
                    onClick={() => setFilterType(f.id as any)}
                    className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[10px] font-bold transition whitespace-nowrap border ${
                      filterType === f.id
                        ? "bg-slate-800 text-white border-slate-800 shadow-md"
                        : "bg-white dark:bg-slate-800 text-slate-500 dark:text-slate-400 border-slate-200 dark:border-slate-700 hover:border-slate-300"
                    }`}
                  >
                    <f.icon size={12} /> {f.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-3 space-y-2 custom-scrollbar bg-slate-50/50 dark:bg-slate-900">
              {filteredList.length > 0 ? (
                filteredList.map((item) => {
                  const isSent = sentSet.has(item.id);
                  const isPreviewing = previewItem?.id === item.id;
                  const isSelected = selectedIds.has(item.id);

                  return (
                    <div
                      key={item.id}
                      onClick={() => setPreviewItem(item)}
                      className={`flex justify-between items-center p-3 rounded-xl border transition-all duration-200 cursor-pointer group ${
                        isPreviewing
                          ? "bg-white dark:bg-slate-800 border-amber-500 shadow-md ring-1 ring-amber-500/20"
                          : isSent
                            ? "bg-green-50/50 dark:bg-green-900/10 border-green-200 dark:border-green-900/30 opacity-75"
                            : "bg-white dark:bg-slate-800 border-transparent hover:border-slate-200 dark:hover:border-slate-700 hover:shadow-sm"
                      }`}
                    >
                      <div className="flex items-center gap-2.5 overflow-hidden">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleSelectItem(item.id);
                          }}
                          className="p-1 text-slate-400 hover:text-amber-500 shrink-0"
                          title="تحديد في الحملة"
                        >
                          {isSelected ? (
                            <CheckSquare size={17} className="text-amber-500" />
                          ) : (
                            <Square size={17} />
                          )}
                        </button>

                        {item.photo ? (
                          <img
                            src={item.photo}
                            alt={item.name}
                            className="w-10 h-10 rounded-full object-cover shrink-0 border border-slate-200 dark:border-slate-700"
                          />
                        ) : (
                          <div
                            className={`w-10 h-10 rounded-full flex items-center justify-center font-bold text-xs shrink-0 ${isSent ? "bg-green-100 text-green-700" : "bg-slate-100 dark:bg-slate-700 text-slate-500 dark:text-slate-300"}`}
                          >
                            {isSent ? (
                              <CheckCircle2 size={16} />
                            ) : (
                              item.name.charAt(0)
                            )}
                          </div>
                        )}

                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span
                              className={`font-bold text-sm truncate ${isSent ? "text-green-700 dark:text-green-400" : "text-slate-800 dark:text-slate-200"}`}
                            >
                              {item.name}
                            </span>
                            {item.totalSpent > 3000 && (
                              <Crown
                                size={12}
                                className="text-amber-500 fill-amber-500"
                              />
                            )}
                            {item.isPotential && (
                              <div
                                className="w-1.5 h-1.5 rounded-full bg-blue-500"
                                title="عميل محتمل"
                              ></div>
                            )}
                          </div>
                          <div className="flex items-center gap-2 mt-0.5 flex-wrap">
                            <span
                              className={`text-[10px] font-mono px-1.5 rounded ${
                                isValidWhatsAppPhone(item.phone)
                                  ? "text-slate-400 bg-slate-50 dark:bg-slate-800"
                                  : "text-rose-600 bg-rose-50 dark:bg-rose-900/20 font-bold"
                              }`}
                              dir="ltr"
                            >
                              {item.phone}
                            </span>
                            {!isValidWhatsAppPhone(item.phone) && (
                              <span className="text-[9px] text-rose-600 bg-rose-50 dark:bg-rose-900/20 px-1.5 py-0.5 rounded-full font-bold">
                                رقم غير مكتمل
                              </span>
                            )}
                            {item.barcode && (
                              <span className="text-[9px] text-amber-600 dark:text-amber-400 bg-amber-50 dark:bg-amber-900/20 px-1.5 py-0.5 rounded font-mono">
                                {item.barcode}
                              </span>
                            )}
                            {item.debt > 0 && (
                              <span className="text-[9px] text-red-600 bg-red-50 dark:bg-red-900/20 px-1.5 py-0.5 rounded-full font-bold">
                                -{item.debt}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {campaignImage && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              void shareImageWithMessage(item);
                            }}
                            title="مشاركة الصورة والنص"
                            className="p-2 rounded-xl bg-blue-50 dark:bg-blue-900/20 text-blue-600 dark:text-blue-400 hover:bg-blue-100 transition"
                          >
                            <Share2 size={14} />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            void sendSmsToItem(item);
                          }}
                          disabled={!message.trim()}
                          title="إرسال عبر رسالة نصية SMS"
                          className="p-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-40 transition"
                        >
                          <Smartphone size={14} />
                        </button>
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            void sendToItem(item);
                          }}
                          disabled={(!message.trim() && !campaignImage) || !isValidWhatsAppPhone(item.phone)}
                          title="إرسال عبر واتساب"
                          className={`px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1 transition-all active:scale-95 ${
                            (!message.trim() && !campaignImage) || !isValidWhatsAppPhone(item.phone)
                              ? "bg-slate-100 text-slate-400 cursor-not-allowed shadow-none"
                              : isSent
                                ? "bg-white border border-green-200 text-green-600"
                                : "bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm"
                          }`}
                        >
                          <span>واتساب</span>
                        </button>
                      </div>
                    </div>
                  );
                })
              ) : (
                <div className="h-full flex flex-col items-center justify-center text-slate-400 space-y-4">
                  <div className="w-24 h-24 bg-slate-200 dark:bg-slate-800 rounded-full flex items-center justify-center mb-2 shadow-inner">
                    <Users size={48} className="opacity-20" strokeWidth={1.5} />
                  </div>
                  <h3 className="font-bold text-lg text-slate-500 dark:text-slate-400">
                    لا توجد نتائج
                  </h3>
                  <p className="text-sm font-medium opacity-70 text-center px-4">
                    لم يتم العثور على مستلمين يطابقون البحث أو الباركود.
                  </p>
                </div>
              )}
            </div>

            {/* Footer: Progress + Print & Next Unsent Quick Controls */}
            <div className="p-3 bg-white dark:bg-slate-900 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={handlePrintCampaignQrCard}
                    className="px-2.5 py-1.5 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-xl text-[11px] font-bold flex items-center gap-1 transition"
                  >
                    <QrCode size={14} className="text-amber-500" />
                    <span>بطاقة QR</span>
                  </button>
                  <button
                    type="button"
                    onClick={handlePrintCampaignReport}
                    className="px-2.5 py-1.5 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-xl text-[11px] font-bold flex items-center gap-1 transition"
                  >
                    <Printer size={14} className="text-emerald-500" />
                    <span>تقرير الحملة</span>
                  </button>
                  {sentSet.size > 0 && (
                    <button
                      type="button"
                      onClick={handleResetCampaignProgress}
                      className="px-2.5 py-1.5 bg-amber-50 dark:bg-amber-900/20 hover:bg-amber-100 text-amber-700 dark:text-amber-400 rounded-xl text-[11px] font-bold flex items-center gap-1 transition"
                      title="تصفير حالة الإرسال لبدء حملة جديدة"
                    >
                      <RefreshCw size={13} />
                      <span>حملة جديدة</span>
                    </button>
                  )}
                </div>

                <button
                  type="button"
                  disabled={(!message.trim() && !campaignImage) || filteredList.length === 0}
                  onClick={handleSendNextUnsent}
                  className="px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 shadow-sm transition active:scale-95"
                >
                  <Send size={13} />
                  <span>إرسال للتالي</span>
                </button>
              </div>

              <div>
                <div className="flex justify-between text-xs font-bold text-slate-500 mb-1.5 px-1">
                  <span>حالة الحملة</span>
                  <span
                    className={
                      progress.percent === 100
                        ? "text-green-600"
                        : "text-slate-700 dark:text-slate-300"
                    }
                  >
                    {progress.sent} من {progress.total} مكتمل
                  </span>
                </div>
                <div className="h-2 w-full bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden shadow-inner">
                  <div
                    className={`h-full transition-all duration-500 ease-out ${progress.percent === 100 ? "bg-green-500" : "bg-gradient-to-r from-amber-500 to-orange-500"}`}
                    style={{ width: `${progress.percent}%` }}
                  ></div>
                </div>
              </div>
            </div>
          </div>
        </div>

        <QRScannerModal
          isOpen={showScanner}
          onClose={() => setShowScanner(false)}
          onScan={(code) => {
            setShowScanner(false);
            handleBarcodeMatch(code);
          }}
        />

        <PrintPreviewModal
          isOpen={showPrintPreview}
          onClose={() => setShowPrintPreview(false)}
          htmlContent={printContent}
          title={printTitle}
          category={printCategory}
          windowContext={printWindowContext}
          defaultFormat={printFormat}
          onConfirmPrint={() => setShowPrintPreview(false)}
        />
      </div>
    </div>
  );
};

export default BulkMessageModal;
