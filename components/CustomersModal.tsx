import React, { useState, useMemo, useEffect, useRef, useCallback } from "react";
import { GalleryItem, Order, OrderStatus, SalesRecord, Customer } from "../types";
import {
  X,
  Search,
  User,
  Phone,
  Edit,
  History,
  TrendingUp,
  MessageCircle,
  Calendar,
  ShoppingBag,
  Scissors,
  ArrowRight,
  LayoutGrid,
  Users,
  UserPlus,
  Save,
  Trash2,
  Check,
  Camera,
  ScanLine,
  QrCode,
  Printer,
  Usb,
  Bluetooth,
  Keyboard,
  Image as ImageIcon,
  Loader2,
  CheckCircle2,
  Cpu,
  PenTool,
  Copy,
  Truck,
  ArrowUpDown,
} from "lucide-react";
import { Capacitor } from "@capacitor/core";
import {
  Camera as CapacitorCamera,
  CameraResultType,
  CameraSource,
} from "@capacitor/camera";
import { Clipboard } from "@capacitor/clipboard";
import { useBarcodeScanner } from "../hooks/useBarcodeScanner";
import { useBackButton } from "../hooks/useBackButton";
import ConfirmModal from "./ConfirmModal";
import QRScannerModal from "./QRScannerModal";
import PrintPreviewModal, { PaperSize } from "./PrintPreviewModal";
import SketchPad from "./SketchPad";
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
} from "../services/hapticsService";
import { openExternalUrl } from "../services/platformService";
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
import { getSavedPaperSize } from "../services/printPaperSizeService";
import { normalizeSecurityDigits } from "../services/cryptoService";
import { sendGalleryImageToWhatsApp } from "../services/galleryStudioService";
import {
  aggregateCustomers,
  buildCustomerCardPrintHtml,
  buildCustomerStatementPrintHtml,
  CustomerSortMode,
  CustomerTierFilter,
  filterAndSortCustomers,
  getCustomerDirectorySummary,
  getCustomerLevel,
  matchCustomerByCode,
  matchGalleryPhotosForCustomer,
  MergedCustomer,
  normalizeCustomerPhone,
} from "../services/customerDirectoryService";
import { useAppStore } from "../store/useAppStore";

interface CustomersModalProps {
  isOpen: boolean;
  onClose: () => void;
  orders: Order[];
  sales?: SalesRecord[];
  manualCustomers?: Customer[];
  onUpdateCustomer: (
    oldName: string,
    newData: {
      name: string;
      phone: string;
      notes?: string;
      barcode?: string;
      photo?: string;
      sketches?: string[];
    }
  ) => void;
  onAddCustomer?: (customer: Customer) => void;
  onDeleteCustomer?: (id: string) => void;
  onUpdateOrder?: (updatedOrder: Order) => void;
  enableWhatsApp?: boolean;
  initialSearchTerm?: string;
  onOpenGalleryForCustomer?: (customer: { name: string; phone: string }) => void;
}

const TIER_FILTERS: ReadonlyArray<{ id: CustomerTierFilter; label: string }> = [
  { id: "all", label: "الكل" },
  { id: "vip", label: "VIP" },
  { id: "gold", label: "ذهبي" },
  { id: "pending", label: "قيد التنفيذ" },
  { id: "manual", label: "مسجل يدوياً" },
];

const SORT_OPTIONS: ReadonlyArray<{ id: CustomerSortMode; label: string }> = [
  { id: "recent", label: "الأحدث زيارة" },
  { id: "spent_desc", label: "الأعلى إنفاقاً" },
  { id: "visits_desc", label: "الأكثر زيارات" },
  { id: "name_asc", label: "أبجدياً" },
];

const CustomersModal: React.FC<CustomersModalProps> = ({
  isOpen,
  onClose,
  orders,
  sales = [],
  manualCustomers = [],
  onUpdateCustomer,
  onAddCustomer,
  onDeleteCustomer,
  onUpdateOrder,
  enableWhatsApp,
  initialSearchTerm,
  onOpenGalleryForCustomer,
}) => {
  const settings = useAppStore((s) => s.settings);
  const showDialog = useAppStore((s) => s.showDialog);
  const galleryItems = useAppStore((s) => s.galleryItems);

  const [search, setSearch] = useState("");
  const [tierFilter, setTierFilter] = useState<CustomerTierFilter>("all");
  const [sortMode, setSortMode] = useState<CustomerSortMode>("recent");
  const [selectedCustomerId, setSelectedCustomerId] = useState<string | null>(
    null
  );
  const pendingSelectionRef = useRef<{
    name?: string;
    phone?: string;
  } | null>(null);

  const [editingCustomer, setEditingCustomer] = useState<{
    originalName: string;
    name: string;
    phone: string;
    notes: string;
    barcode: string;
    photo: string;
  } | null>(null);
  const [isMobileViewDetails, setIsMobileViewDetails] = useState(false);
  const [isAddingNew, setIsAddingNew] = useState(false);

  // New Customer State
  const [newName, setNewName] = useState("");
  const [newPhone, setNewPhone] = useState("");
  const [newBarcode, setNewBarcode] = useState("");
  const [newNotes, setNewNotes] = useState("");
  const [newPhoto, setNewPhoto] = useState("");
  const [newSketches, setNewSketches] = useState<string[]>([]);

  // Delete State
  const [deleteId, setDeleteId] = useState<string | null>(null);

  // Order Dates Editing State
  const [editingOrderDatesId, setEditingOrderDatesId] = useState<string | null>(
    null
  );
  const [tempReceivedDate, setTempReceivedDate] = useState<string>("");
  const [tempDeliveryDate, setTempDeliveryDate] = useState<string>("");

  // Camera & External Hardware State
  const [showScanner, setShowScanner] = useState(false);
  const [scanTargetMode, setScanTargetMode] = useState<
    "search" | "add_barcode" | "edit_barcode"
  >("search");
  const [showHardwareDrawer, setShowHardwareDrawer] = useState(false);
  const [scannerStatus, setScannerStatus] = useState<HardwareScannerStatus>(
    () => getHardwareScannerStatus()
  );
  const [btPrinterName, setBtPrinterName] = useState<string | undefined>(() =>
    isBluetoothConnected() ? getActiveBluetoothDeviceName() : undefined
  );
  const [isConnectingHardware, setIsConnectingHardware] = useState(false);
  const [isCapturingPhoto, setIsCapturingPhoto] = useState(false);
  const [hardwareNotice, setHardwareNotice] = useState<{
    text: string;
    type: "success" | "info" | "error";
  } | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Print Preview State
  const [showPrintPreview, setShowPrintPreview] = useState(false);
  const [printContent, setPrintContent] = useState("");
  const [printTitle, setPrintTitle] = useState("");
  const [printCategory, setPrintCategory] = useState<"barcode" | "thermal">(
    "barcode"
  );
  const [printWindowContext, setPrintWindowContext] =
    useState<string>("customer_barcode");
  const [printFormat, setPrintFormat] = useState<PaperSize>("50x30");

  const photoInputRef = useRef<HTMLInputElement>(null);
  const photoTargetRef = useRef<"add" | "edit">("add");
  const platformInfo = useMemo(() => getPlatformInfo(), []);
  const [previewGalleryItem, setPreviewGalleryItem] =
    useState<GalleryItem | null>(null);
  const [sendingGalleryId, setSendingGalleryId] = useState<string | null>(null);

  // SketchPad state
  const [showSketchpad, setShowSketchpad] = useState(false);
  const [sketchContext, setSketchContext] = useState<{
    mode:
      | "add_photo"
      | "add_sketch"
      | "edit_photo"
      | "customer_new_sketch"
      | "customer_edit_sketch";
    index?: number;
    initialImage?: string | null;
    title?: string;
  }>({ mode: "customer_new_sketch" });
  const [previewSketchUrl, setPreviewSketchUrl] = useState<string | null>(null);

  const noticeTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (noticeTimeoutRef.current) clearTimeout(noticeTimeoutRef.current);
    };
  }, []);

  // --- Back Button Logic (LIFO order) ---
  useBackButton(
    () => setPreviewSketchUrl(null),
    isOpen && Boolean(previewSketchUrl)
  );
  useBackButton(
    () => setPreviewGalleryItem(null),
    isOpen && Boolean(previewGalleryItem)
  );
  useBackButton(
    onClose,
    isOpen &&
      !showScanner &&
      !showPrintPreview &&
      !deleteId &&
      !previewGalleryItem &&
      !showSketchpad &&
      !previewSketchUrl
  );
  useBackButton(
    () => setIsMobileViewDetails(false),
    isOpen &&
      isMobileViewDetails &&
      !showScanner &&
      !showPrintPreview &&
      !deleteId &&
      !showSketchpad &&
      !previewSketchUrl
  );
  useBackButton(
    () => setEditingCustomer(null),
    isOpen &&
      !!editingCustomer &&
      !showScanner &&
      !showPrintPreview &&
      !deleteId &&
      !showSketchpad &&
      !previewSketchUrl
  );
  useBackButton(
    () => setIsAddingNew(false),
    isOpen &&
      isAddingNew &&
      !showScanner &&
      !showPrintPreview &&
      !deleteId &&
      !showSketchpad &&
      !previewSketchUrl
  );

  useEffect(() => {
    if (!isOpen) return;
    setScannerStatus(getHardwareScannerStatus());
    setBtPrinterName(
      isBluetoothConnected() ? getActiveBluetoothDeviceName() : undefined
    );

    const handleStatusUpdate = (ev: CustomEvent<HardwareScannerStatus>) => {
      if (ev?.detail) setScannerStatus(ev.detail);
      else setScannerStatus(getHardwareScannerStatus());
    };
    window.addEventListener(
      "hardware-scanner-status",
      handleStatusUpdate as EventListener
    );
    return () =>
      window.removeEventListener(
        "hardware-scanner-status",
        handleStatusUpdate as EventListener
      );
  }, [isOpen]);

  const showQuickNotice = useCallback(
    (text: string, type: "success" | "info" | "error" = "info") => {
      setHardwareNotice({ text, type });
      if (noticeTimeoutRef.current) clearTimeout(noticeTimeoutRef.current);
      noticeTimeoutRef.current = setTimeout(() => {
        setHardwareNotice((prev) => (prev?.text === text ? null : prev));
      }, 4000);
    },
    []
  );

  // --- Data Aggregation & Filtering ---
  const customers = useMemo(
    () => aggregateCustomers(orders, sales, manualCustomers),
    [orders, sales, manualCustomers]
  );

  const summary = useMemo(
    () => getCustomerDirectorySummary(customers),
    [customers]
  );

  const filteredCustomers = useMemo(
    () => filterAndSortCustomers(customers, { search, tierFilter, sortMode }),
    [customers, search, tierFilter, sortMode]
  );

  // Preserve customer selection smoothly if ID changed (e.g. after editing an order-derived customer into a manual record)
  useEffect(() => {
    if (!pendingSelectionRef.current) return;
    const pending = pendingSelectionRef.current;
    const targetDigits = normalizeCustomerPhone(pending.phone);
    const targetName = (pending.name || "").trim().toLowerCase();
    const match = customers.find((c) => {
      if (targetDigits && normalizeCustomerPhone(c.phone) === targetDigits) {
        return true;
      }
      if (targetName && c.name.trim().toLowerCase() === targetName) {
        return true;
      }
      return false;
    });
    if (match) {
      setSelectedCustomerId(match.id);
      pendingSelectionRef.current = null;
    }
  }, [customers]);

  const selectedCustomer = useMemo(
    () => customers.find((c) => c.id === selectedCustomerId) || null,
    [customers, selectedCustomerId]
  );

  const selectedCustomerPhotos = useMemo(
    () =>
      selectedCustomer
        ? matchGalleryPhotosForCustomer(galleryItems, selectedCustomer)
        : [],
    [galleryItems, selectedCustomer]
  );

  // --- Actions & Handlers ---
  const handleCopyText = useCallback(
    async (value: string, key: string) => {
      if (!value) return;
      playClick(settings);
      try {
        if (Capacitor.isNativePlatform()) {
          await Clipboard.write({ string: value });
        } else if (navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(value);
        }
        setCopiedKey(key);
        setTimeout(() => {
          setCopiedKey((prev) => (prev === key ? null : prev));
        }, 1800);
      } catch {
        showQuickNotice("تعذر النسخ إلى الحافظة", "error");
      }
    },
    [settings, showQuickNotice]
  );

  const handleSaveEdit = useCallback(() => {
    if (!editingCustomer || !editingCustomer.name.trim()) return;
    const cleanName = editingCustomer.name.trim();
    const cleanPhone = editingCustomer.phone.trim();
    pendingSelectionRef.current = { name: cleanName, phone: cleanPhone };
    onUpdateCustomer(editingCustomer.originalName, {
      name: cleanName,
      phone: cleanPhone,
      notes: editingCustomer.notes.trim(),
      barcode: editingCustomer.barcode.trim(),
      photo: editingCustomer.photo || undefined,
      sketches: selectedCustomer?.sketches,
    });
    setEditingCustomer(null);
    playSuccess(settings);
    hapticNotificationSuccess();
  }, [editingCustomer, onUpdateCustomer, selectedCustomer, settings]);

  const submitNewCustomer = useCallback(() => {
    const cleanName = newName.trim();
    if (!cleanName || !onAddCustomer) return;

    const newCustomer: Customer = {
      id: `cust_${Date.now()}`,
      name: cleanName,
      phone: newPhone.trim(),
      barcode: newBarcode.trim() || undefined,
      photo: newPhoto || undefined,
      sketches: newSketches.length > 0 ? newSketches : undefined,
      notes: newNotes.trim(),
      createdAt: new Date().toISOString(),
      lastModified: new Date().toISOString(),
    };

    pendingSelectionRef.current = {
      name: newCustomer.name,
      phone: newCustomer.phone,
    };
    onAddCustomer(newCustomer);
    setSelectedCustomerId(newCustomer.id);
    setNewName("");
    setNewPhone("");
    setNewBarcode("");
    setNewNotes("");
    setNewPhoto("");
    setNewSketches([]);
    setIsAddingNew(false);
    setIsMobileViewDetails(true);
    playSuccess(settings);
    hapticNotificationSuccess();
  }, [
    newName,
    newPhone,
    newBarcode,
    newPhoto,
    newSketches,
    newNotes,
    onAddCustomer,
    settings,
  ]);

  const handleAddNew = (e: React.FormEvent) => {
    e.preventDefault();
    submitNewCustomer();
  };

  // Fresh refs for keyboard handler
  const keyboardHandlersRef = useRef({
    handleSaveEdit,
    submitNewCustomer,
  });
  keyboardHandlersRef.current = {
    handleSaveEdit,
    submitNewCustomer,
  };

  useEffect(() => {
    if (!isOpen) return;
    const handleKeys = (e: KeyboardEvent) => {
      if (
        showScanner ||
        showPrintPreview ||
        deleteId ||
        showSketchpad ||
        previewSketchUrl ||
        previewGalleryItem
      ) {
        return;
      }
      if (e.key === "Escape") {
        if (isAddingNew) {
          setIsAddingNew(false);
        } else if (editingCustomer) {
          setEditingCustomer(null);
        } else if (isMobileViewDetails) {
          setIsMobileViewDetails(false);
        } else {
          onClose();
        }
      } else if (e.key === "Enter" && !e.shiftKey) {
        const target = e.target as HTMLElement;
        if (target.tagName !== "TEXTAREA") {
          if (isAddingNew && newName.trim()) {
            e.preventDefault();
            keyboardHandlersRef.current.submitNewCustomer();
          } else if (editingCustomer && editingCustomer.name.trim()) {
            e.preventDefault();
            keyboardHandlersRef.current.handleSaveEdit();
          }
        }
      }
    };
    window.addEventListener("keydown", handleKeys);
    return () => window.removeEventListener("keydown", handleKeys);
  }, [
    isOpen,
    isAddingNew,
    editingCustomer,
    deleteId,
    newName,
    showScanner,
    showPrintPreview,
    showSketchpad,
    previewSketchUrl,
    previewGalleryItem,
    isMobileViewDetails,
    onClose,
  ]);

  // --- Unified Scan Handler ---
  const handleCustomerCodeScan = useCallback(
    (
      rawCode: string,
      explicitTarget?: "search" | "add_barcode" | "edit_barcode"
    ) => {
      const normalized = normalizeScannedBarcode(rawCode);
      if (!normalized) return;

      const target =
        explicitTarget ||
        (isAddingNew ? "add_barcode" : editingCustomer ? "edit_barcode" : "search");
      const cleanToken = normalized.replace(/^CUST:/i, "").trim();

      if (target === "add_barcode" && isAddingNew) {
        setNewBarcode(cleanToken);
        if (!newPhone && /^0?\d{8,15}$/.test(cleanToken)) {
          setNewPhone(cleanToken);
        }
        playScanSuccess();
        hapticNotificationSuccess();
        showQuickNotice(`تم التقاط كود العميل: ${cleanToken}`, "success");
        return;
      }

      if (target === "edit_barcode" && editingCustomer) {
        setEditingCustomer({
          ...editingCustomer,
          barcode: cleanToken,
        });
        playScanSuccess();
        hapticNotificationSuccess();
        showQuickNotice(`تم ربط الباركود بالعميل: ${cleanToken}`, "success");
        return;
      }

      const { matchedCustomer } = matchCustomerByCode(customers, orders, rawCode);
      setSearch(cleanToken);
      setTierFilter("all");
      if (matchedCustomer) {
        setSelectedCustomerId(matchedCustomer.id);
        setIsMobileViewDetails(true);
        setIsAddingNew(false);
        playScanSuccess();
        hapticNotificationSuccess();
        showQuickNotice(`تم فتح ملف العميل: ${matchedCustomer.name}`, "success");
      } else {
        playError(settings);
        hapticNotificationError();
        showQuickNotice(
          `لم يُعثر على عميل للكود "${cleanToken}" — يمكنك إضافته فوراً`,
          "error"
        );
      }
    },
    [
      customers,
      orders,
      isAddingNew,
      editingCustomer,
      newPhone,
      settings,
      showQuickNotice,
    ]
  );

  useBarcodeScanner(
    (code) => handleCustomerCodeScan(code),
    isOpen &&
      !showScanner &&
      !showPrintPreview &&
      !deleteId &&
      !showSketchpad &&
      !previewSketchUrl,
    { priority: 20 }
  );

  useEffect(() => {
    if (isOpen) {
      if (initialSearchTerm) {
        const { cleanToken, matchedCustomer } = matchCustomerByCode(
          customers,
          orders,
          initialSearchTerm
        );
        setSearch(cleanToken);
        if (matchedCustomer) {
          setSelectedCustomerId(matchedCustomer.id);
          setIsMobileViewDetails(true);
        }
      }
    } else {
      setSearch("");
      setShowHardwareDrawer(false);
      setEditingCustomer(null);
      setEditingOrderDatesId(null);
    }
  }, [isOpen, initialSearchTerm, customers, orders]);

  // --- Camera Photo Capture ---
  const processCapturedDataUrl = async (
    dataUrl: string,
    target: "add" | "edit"
  ) => {
    try {
      const res = await fetch(dataUrl);
      const blob = await res.blob();
      const file = new File([blob], `customer_${Date.now()}.jpg`, {
        type: blob.type || "image/jpeg",
      });
      const saved = await saveImage(file);
      if (target === "add") {
        setNewPhoto(saved);
      } else {
        setEditingCustomer((prev) => (prev ? { ...prev, photo: saved } : prev));
      }
      playSuccess(settings);
      hapticNotificationSuccess();
    } catch {
      if (target === "add") setNewPhoto(dataUrl);
      else
        setEditingCustomer((prev) =>
          prev ? { ...prev, photo: dataUrl } : prev
        );
    }
  };

  const handleTriggerPhotoCapture = async (target: "add" | "edit") => {
    photoTargetRef.current = target;
    playClick(settings);
    hapticImpactLight();

    if (Capacitor.isNativePlatform()) {
      try {
        setIsCapturingPhoto(true);
        const photo = await CapacitorCamera.getPhoto({
          quality: 80,
          allowEditing: false,
          resultType: CameraResultType.DataUrl,
          source: CameraSource.Prompt,
          promptLabelHeader: "صورة العميل",
          promptLabelPhoto: "اختيار من المعرض",
          promptLabelPicture: "التقاط بالكاميرا",
          promptLabelCancel: "إلغاء",
        });
        if (photo?.dataUrl) {
          await processCapturedDataUrl(photo.dataUrl, target);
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
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      setIsCapturingPhoto(true);
      const saved = await saveImage(file);
      if (photoTargetRef.current === "add") {
        setNewPhoto(saved);
      } else {
        setEditingCustomer((prev) => (prev ? { ...prev, photo: saved } : prev));
      }
      playSuccess(settings);
      hapticNotificationSuccess();
    } catch {
      playError(settings);
      hapticNotificationError();
    } finally {
      setIsCapturingPhoto(false);
    }
  };

  // --- External Hardware Connections ---
  const handleConnectSerialScanner = async () => {
    playClick(settings);
    setIsConnectingHardware(true);
    try {
      const res = await connectDirectSerialScanner();
      if (res.success) {
        playSuccess(settings);
        hapticNotificationSuccess();
        const st = getHardwareScannerStatus();
        showQuickNotice(
          `تم ربط قارئ الباركود السلكي (${st.serialPortName || "Serial"})`,
          "success"
        );
      } else if (res.error && res.error !== "CANCELLED") {
        playError(settings);
        showQuickNotice(res.error, "error");
      }
    } finally {
      setIsConnectingHardware(false);
      setScannerStatus(getHardwareScannerStatus());
    }
  };

  const handleConnectHidScanner = async () => {
    playClick(settings);
    setIsConnectingHardware(true);
    try {
      const res = await connectDirectHidScanner();
      if (res.success) {
        playSuccess(settings);
        hapticNotificationSuccess();
        showQuickNotice(
          `تم ربط قارئ USB HID (${res.deviceName || "HID"})`,
          "success"
        );
      } else if (res.error && res.error !== "CANCELLED") {
        playError(settings);
        showQuickNotice(res.error, "error");
      }
    } finally {
      setIsConnectingHardware(false);
      setScannerStatus(getHardwareScannerStatus());
    }
  };

  const handleConnectBluetoothPrinter = async () => {
    playClick(settings);
    setIsConnectingHardware(true);
    try {
      const res = await connectWebBluetooth({ forcePrompt: true });
      if (res.isConnected) {
        setBtPrinterName(
          res.deviceName || getActiveBluetoothDeviceName() || "طابعة بلوتوث"
        );
        playSuccess(settings);
        hapticNotificationSuccess();
        showQuickNotice(
          `تم الاتصال بالطابعة: ${res.deviceName || "بلوتوث"}`,
          "success"
        );
      } else if (res.error && !res.error.includes("إلغاء")) {
        playError(settings);
        showQuickNotice(res.error, "error");
      }
    } finally {
      setIsConnectingHardware(false);
    }
  };

  const handleConnectUsbOrSerialPrinter = async () => {
    playClick(settings);
    setIsConnectingHardware(true);
    try {
      const res = isWebUsbSupported()
        ? await connectWebUsb()
        : await connectWebSerial();
      if (res.isConnected) {
        playSuccess(settings);
        hapticNotificationSuccess();
        showQuickNotice(
          `تم ربط الطابعة السلكية: ${res.deviceName || "USB/Serial"}`,
          "success"
        );
      } else if (res.error && !res.error.includes("إلغاء")) {
        playError(settings);
        showQuickNotice(res.error, "error");
      }
    } finally {
      setIsConnectingHardware(false);
    }
  };

  // --- Printing: Customer Card & Statement ---
  const handlePrintCustomerCard = async (customer: MergedCustomer) => {
    playClick(settings);
    hapticImpactLight();
    const customerBarcodeFormat = getSavedPaperSize("customer_barcode", "barcode", "50x30");
    const html = await buildCustomerCardPrintHtml(
      customer,
      settings.appName || "أندرو",
      settings,
      customerBarcodeFormat
    );
    setPrintTitle(`بطاقة عميل - ${customer.name}`);
    setPrintContent(html);
    setPrintCategory("barcode");
    setPrintWindowContext("customer_barcode");
    setPrintFormat(customerBarcodeFormat);
    setShowPrintPreview(true);
  };

  const handlePrintCustomerStatement = (customer: MergedCustomer) => {
    playClick(settings);
    hapticImpactLight();
    const html = buildCustomerStatementPrintHtml(customer, {
      appName: settings.appName,
      printFooter: settings.printFooter,
    });
    setPrintTitle(`كشف حساب - ${customer.name}`);
    setPrintContent(html);
    setPrintCategory("thermal");
    setPrintWindowContext("customer_thermal");
    setPrintFormat(
      getSavedPaperSize("customer_thermal", "invoice_thermal", "58mm")
    );
    setShowPrintPreview(true);
  };

  // --- SketchPad handlers ---
  const handleSketchSaveForCustomer = (imagePath: string) => {
    if (sketchContext.mode === "add_photo") {
      setNewPhoto(imagePath);
      return;
    }
    if (sketchContext.mode === "add_sketch") {
      setNewSketches((prev) => [...prev, imagePath]);
      return;
    }
    if (sketchContext.mode === "edit_photo") {
      setEditingCustomer((prev) => (prev ? { ...prev, photo: imagePath } : prev));
      return;
    }
    if (!selectedCustomer) return;

    const currentSketches = Array.isArray(selectedCustomer.sketches)
      ? [...selectedCustomer.sketches]
      : [];

    if (
      sketchContext.mode === "customer_edit_sketch" &&
      typeof sketchContext.index === "number" &&
      currentSketches[sketchContext.index]
    ) {
      currentSketches[sketchContext.index] = imagePath;
    } else {
      currentSketches.unshift(imagePath);
    }

    pendingSelectionRef.current = {
      name: selectedCustomer.name,
      phone: selectedCustomer.phone,
    };
    onUpdateCustomer(selectedCustomer.name, {
      name: selectedCustomer.name,
      phone: selectedCustomer.phone,
      notes: selectedCustomer.notes,
      barcode: selectedCustomer.barcode,
      photo: selectedCustomer.photo,
      sketches: currentSketches,
    });
  };

  const handleDeleteCustomerSketch = (index: number) => {
    if (!selectedCustomer) return;
    playClick(settings);
    const currentSketches = Array.isArray(selectedCustomer.sketches)
      ? selectedCustomer.sketches.filter((_, i) => i !== index)
      : [];
    pendingSelectionRef.current = {
      name: selectedCustomer.name,
      phone: selectedCustomer.phone,
    };
    onUpdateCustomer(selectedCustomer.name, {
      name: selectedCustomer.name,
      phone: selectedCustomer.phone,
      notes: selectedCustomer.notes,
      barcode: selectedCustomer.barcode,
      photo: selectedCustomer.photo,
      sketches: currentSketches,
    });
  };

  // --- Delete Customer ---
  const requestDeleteWithStrictPin = (id: string) => {
    if (settings.strictDeleteMode && settings.pin) {
      showDialog({
        title: "التحقق الأمني للحذف",
        message: "إجراء الحذف محمي. أدخل رمز PIN لتأكيد حذف العميل:",
        inputType: "password",
        confirmText: "تأكيد",
        onConfirm: (enteredPin) => {
          if (
            normalizeSecurityDigits(enteredPin || "") ===
            normalizeSecurityDigits(settings.pin)
          ) {
            setDeleteId(id);
          } else {
            playError(settings);
            hapticNotificationError();
            showDialog({
              title: "خطأ",
              message: "رمز PIN غير صحيح.",
              variant: "danger",
            });
          }
        },
      });
    } else {
      setDeleteId(id);
    }
  };

  const confirmDelete = () => {
    if (deleteId && onDeleteCustomer) {
      onDeleteCustomer(deleteId);
      setDeleteId(null);
      if (selectedCustomerId === deleteId) {
        setIsMobileViewDetails(false);
        setSelectedCustomerId(null);
      }
    }
  };

  const openWhatsApp = (phone: string) => {
    if (!phone) return;
    let p = phone.replace(/\D/g, "");
    if (p.startsWith("0")) p = "2" + p;
    void openExternalUrl(`https://api.whatsapp.com/send?phone=${p}`);
  };

  if (!isOpen) return null;

  const hasHardwareConnected = Boolean(
    scannerStatus.serialConnected ||
      scannerStatus.hidConnected ||
      btPrinterName ||
      settings.barcodeScannerType !== "camera"
  );

  return (
    <div className="fixed inset-0 bg-black/80 backdrop-blur-md flex items-center justify-center z-[80] p-0 md:p-6 animate-fade-in">
      <div className="bg-white dark:bg-slate-900 w-full h-full md:rounded-3xl md:h-[90vh] md:max-w-6xl shadow-2xl overflow-hidden flex flex-col relative border border-slate-200 dark:border-slate-800">
        {/* Hidden Cross-Platform Photo Input */}
        <input
          ref={photoInputRef}
          type="file"
          accept="image/*"
          onChange={handlePhotoFileChange}
          className="hidden"
        />

        {/* Main Header */}
        <div
          className={`bg-slate-900 text-white px-4 py-3.5 pt-[calc(0.875rem+env(safe-area-inset-top))] md:pt-3.5 justify-between items-center shrink-0 border-b border-slate-800 z-20 ${
            isMobileViewDetails || isAddingNew ? "hidden md:flex" : "flex"
          }`}
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="bg-slate-800 p-2 rounded-xl text-amber-500 shrink-0">
              <Users size={22} />
            </div>
            <div className="min-w-0">
              <h2 className="font-bold text-lg text-white truncate">
                دليل العملاء
              </h2>
              <div className="flex items-center gap-2 text-xs text-slate-400 tabular-nums truncate">
                <span>{summary.totalCount} عميل</span>
                <span aria-hidden="true">·</span>
                <span>{summary.vipCount} VIP</span>
                <span aria-hidden="true">·</span>
                <span>{summary.totalRevenue.toLocaleString()} ج.م</span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                playClick(settings);
                setShowHardwareDrawer((prev) => !prev);
              }}
              className={`flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold border transition whitespace-nowrap shrink-0 ${
                showHardwareDrawer || hasHardwareConnected
                  ? "bg-amber-500/15 text-amber-300 border-amber-500/40"
                  : "bg-slate-800 text-slate-300 border-slate-700 hover:text-white"
              }`}
              title="الأجهزة الخارجية (قارئ الباركود والطابعة)"
            >
              <Cpu size={15} />
              <span className="hidden sm:inline">الأجهزة الخارجية</span>
            </button>
            <button
              type="button"
              onClick={() => {
                playClick(settings);
                setScanTargetMode("search");
                setShowScanner(true);
              }}
              className="flex items-center gap-1.5 px-3 py-2 bg-amber-500 hover:bg-amber-600 text-slate-950 rounded-xl text-xs font-black transition shadow-sm active:scale-95 whitespace-nowrap shrink-0"
              title="مسح باركود / QR بالكاميرا"
            >
              <Camera size={15} />
              <span className="hidden sm:inline">مسح بالكاميرا</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="hover:bg-white/10 p-2 rounded-xl transition text-slate-400 hover:text-white shrink-0"
              aria-label="إغلاق"
            >
              <X size={22} />
            </button>
          </div>
        </div>

        {/* External Hardware Drawer */}
        {showHardwareDrawer && (
          <div className="bg-slate-800 text-white px-4 py-3 border-b border-slate-700 flex flex-wrap items-center justify-between gap-2 text-xs shrink-0 animate-fade-in z-20">
            <div className="flex flex-wrap items-center gap-3">
              <span className="inline-flex items-center gap-1.5 text-emerald-400 font-bold">
                <Keyboard size={14} />
                <span>
                  {scannerStatus.serialConnected
                    ? `متصل: ${scannerStatus.serialPortName}`
                    : scannerStatus.hidConnected
                      ? `متصل: ${scannerStatus.hidDeviceName}`
                      : settings.barcodeScannerType !== "camera"
                        ? `قارئ USB / بلوتوث HID جاهز (${platformInfo.currentPlatformId})`
                        : "وضع الكاميرا فقط"}
                </span>
              </span>

              {btPrinterName && (
                <>
                  <span aria-hidden="true" className="text-slate-600">
                    ·
                  </span>
                  <span className="inline-flex items-center gap-1.5 text-blue-300 font-bold">
                    <Bluetooth size={14} />
                    <span>{btPrinterName}</span>
                  </span>
                </>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {isWebSerialSupported() && (
                <button
                  type="button"
                  disabled={isConnectingHardware}
                  onClick={handleConnectSerialScanner}
                  className="px-3 py-1.5 bg-slate-700 hover:bg-slate-600 rounded-lg font-bold flex items-center gap-1.5 transition disabled:opacity-50 whitespace-nowrap"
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
                  className="px-3 py-1.5 bg-slate-700 hover:bg-slate-600 rounded-lg font-bold flex items-center gap-1.5 transition disabled:opacity-50 whitespace-nowrap"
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
                  className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 rounded-lg font-bold flex items-center gap-1.5 transition disabled:opacity-50 whitespace-nowrap"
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
                  className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 rounded-lg font-bold flex items-center gap-1.5 transition disabled:opacity-50 whitespace-nowrap"
                >
                  <Printer size={13} />
                  <span>طابعة سلكية USB</span>
                </button>
              )}
              {(scannerStatus.serialConnected ||
                scannerStatus.hidConnected) && (
                <button
                  type="button"
                  onClick={async () => {
                    await disconnectHardwareScanners();
                    setScannerStatus(getHardwareScannerStatus());
                    showQuickNotice("تم فصل القارئ السلكي المباشر", "info");
                  }}
                  className="px-3 py-1.5 bg-rose-600 hover:bg-rose-700 rounded-lg font-bold transition whitespace-nowrap"
                >
                  فصل القارئ
                </button>
              )}
            </div>
          </div>
        )}

        {/* Quick Hardware / Scan Notice */}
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
            {hardwareNotice.type === "error" && search.trim() && (
              <button
                type="button"
                onClick={() => {
                  const clean = search.trim();
                  setNewBarcode(clean);
                  if (/^0?\d{8,15}$/.test(clean)) {
                    setNewPhone(clean);
                  }
                  setIsAddingNew(true);
                  setHardwareNotice(null);
                }}
                className="px-3 py-1 bg-amber-500 text-slate-950 rounded-lg font-black text-[11px] hover:bg-amber-600 transition shrink-0 whitespace-nowrap"
              >
                + إضافة عميل جديد بهذا الكود
              </button>
            )}
          </div>
        )}

        {/* Main Master-Detail Content */}
        <div className="flex-1 flex flex-col md:flex-row overflow-hidden relative">
          {/* LEFT PANEL: CUSTOMERS LIST */}
          <div
            className={`w-full md:w-1/3 bg-slate-50 dark:bg-slate-950 border-l border-slate-200 dark:border-slate-800 flex flex-col transition-transform duration-200 absolute md:relative inset-0 z-10 md:z-0 ${
              isMobileViewDetails || isAddingNew
                ? "-translate-x-full md:translate-x-0"
                : "translate-x-0"
            }`}
          >
            {/* Search, Filter & Sort Controls */}
            <div className="p-3.5 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-2.5">
              <div className="flex gap-2">
                <div className="relative flex-1">
                  <Search
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
                    size={17}
                  />
                  <input
                    type="text"
                    placeholder="بحث (اسم، هاتف، باركود، ملاحظات)..."
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    className="w-full pr-9 pl-8 py-2.5 bg-slate-100 dark:bg-slate-800 border border-transparent focus:border-amber-500/60 rounded-xl outline-none text-slate-800 dark:text-white font-bold transition text-sm"
                  />
                  {search && (
                    <button
                      type="button"
                      onClick={() => setSearch("")}
                      className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-white p-1"
                      aria-label="مسح البحث"
                    >
                      <X size={14} />
                    </button>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    playClick(settings);
                    setScanTargetMode("search");
                    setShowScanner(true);
                  }}
                  className="bg-amber-500 hover:bg-amber-600 text-slate-950 p-2.5 rounded-xl transition shadow-sm shrink-0"
                  title="مسح باركود العميل بالكاميرا"
                >
                  <ScanLine size={20} />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    playClick(settings);
                    setIsAddingNew(true);
                  }}
                  className="bg-slate-800 hover:bg-slate-700 text-white p-2.5 rounded-xl transition shrink-0"
                  title="إضافة عميل جديد"
                >
                  <UserPlus size={20} />
                </button>
              </div>

              {/* Filter Tabs */}
              <div className="flex items-center gap-1 overflow-x-auto pb-0.5 custom-scrollbar">
                {TIER_FILTERS.map((f) => {
                  const active = tierFilter === f.id;
                  return (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => {
                        playClick(settings);
                        setTierFilter(f.id);
                      }}
                      className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold transition whitespace-nowrap shrink-0 ${
                        active
                          ? "bg-amber-500 text-slate-950 shadow-xs"
                          : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700"
                      }`}
                    >
                      {f.label}
                    </button>
                  );
                })}
              </div>

              {/* Count & Sort Row */}
              <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                <span className="font-bold tabular-nums">
                  النتائج: {filteredCustomers.length} من {customers.length}
                </span>
                <label className="flex items-center gap-1 font-bold">
                  <ArrowUpDown size={12} className="text-slate-400" />
                  <select
                    value={sortMode}
                    onChange={(e) =>
                      setSortMode(e.target.value as CustomerSortMode)
                    }
                    className="bg-transparent text-slate-700 dark:text-slate-300 font-bold outline-none cursor-pointer"
                  >
                    {SORT_OPTIONS.map((opt) => (
                      <option
                        key={opt.id}
                        value={opt.id}
                        className="bg-white dark:bg-slate-900"
                      >
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            </div>

            {/* Customers List */}
            <div className="flex-1 overflow-y-auto p-2 space-y-1.5 custom-scrollbar">
              {filteredCustomers.length === 0 ? (
                <div className="flex flex-col items-center justify-center h-full text-slate-400 dark:text-slate-500 pb-16 px-4 animate-fade-in">
                  <div className="w-20 h-20 bg-slate-200 dark:bg-slate-800 rounded-full flex items-center justify-center mb-4">
                    <Search size={36} className="opacity-45" strokeWidth={1.5} />
                  </div>
                  <h3 className="font-bold text-base mb-1.5 text-slate-600 dark:text-slate-300">
                    لا توجد نتائج مطابقة
                  </h3>
                  <p className="text-xs text-center max-w-[230px] leading-relaxed mb-4">
                    جرّب البحث بالاسم أو رقم الهاتف أو امسح بطاقة العميل بالكاميرا أو قارئ الباركود.
                  </p>
                  {onAddCustomer && (
                    <button
                      type="button"
                      onClick={() => {
                        playClick(settings);
                        if (search.trim()) {
                          const clean = search.trim();
                          if (/^0?\d{8,15}$/.test(clean)) setNewPhone(clean);
                          else setNewName(clean);
                        }
                        setIsAddingNew(true);
                      }}
                      className="px-4 py-2 bg-amber-500 hover:bg-amber-600 text-slate-950 rounded-xl text-xs font-black flex items-center gap-1.5 transition"
                    >
                      <UserPlus size={15} />
                      <span>إضافة عميل جديد</span>
                    </button>
                  )}
                </div>
              ) : (
                filteredCustomers.map((customer) => {
                  const level = getCustomerLevel(customer.totalSpent);
                  const isSelected =
                    selectedCustomerId === customer.id && !isAddingNew;
                  return (
                    <div
                      key={customer.id}
                      onClick={() => {
                        setSelectedCustomerId(customer.id);
                        setIsMobileViewDetails(true);
                        setIsAddingNew(false);
                        setEditingCustomer(null);
                      }}
                      className={`p-3 rounded-xl cursor-pointer transition border ${
                        isSelected
                          ? "bg-white dark:bg-slate-800 border-amber-500 shadow-sm ring-1 ring-amber-500/20"
                          : "bg-transparent border-transparent hover:bg-white dark:hover:bg-slate-900 hover:border-slate-200 dark:hover:border-slate-800"
                      }`}
                    >
                      <div className="flex justify-between items-center gap-2.5">
                        <div className="flex items-center gap-3 min-w-0">
                          {customer.photo ? (
                            <img
                              src={customer.photo}
                              alt={customer.name}
                              className="w-11 h-11 rounded-full object-cover shrink-0 border border-amber-400/50"
                            />
                          ) : (
                            <div
                              className={`w-11 h-11 rounded-full flex items-center justify-center font-bold text-base shrink-0 ${level.avatarBgClass}`}
                            >
                              {customer.name.charAt(0)}
                            </div>
                          )}
                          <div className="min-w-0">
                            <h4 className="font-bold text-slate-800 dark:text-slate-100 text-sm truncate flex items-center gap-1.5">
                              <span className="truncate">{customer.name}</span>
                              {customer.barcode && (
                                <QrCode
                                  size={12}
                                  className="text-amber-500 shrink-0"
                                />
                              )}
                            </h4>
                            <div className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                              <span className="font-mono tabular-nums" dir="ltr">
                                {customer.phone || "بدون هاتف"}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span className="tabular-nums font-bold text-slate-600 dark:text-slate-300">
                                {customer.totalSpent.toLocaleString()} ج.م
                              </span>
                            </div>
                          </div>
                        </div>

                        <div className="flex flex-col items-end shrink-0 gap-1">
                          <span className="text-[10px] text-slate-400 tabular-nums">
                            {customer.lastVisitDate || "-"}
                          </span>
                          <div className="flex items-center gap-1.5">
                            {customer.totalSpent > 2000 && (
                              <span
                                className={`text-[10px] font-black ${level.badgeTextClass}`}
                              >
                                {level.label}
                              </span>
                            )}
                            {customer.isManual && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  requestDeleteWithStrictPin(customer.id);
                                }}
                                className="p-1.5 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-lg text-slate-400 hover:text-red-500 transition"
                                title="حذف العميل"
                              >
                                <Trash2 size={14} />
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* RIGHT PANEL: DETAILS or ADD */}
          <div
            className={`w-full md:w-2/3 bg-white dark:bg-slate-900 flex flex-col absolute md:relative inset-0 z-20 md:z-0 transition-transform duration-200 ${
              isMobileViewDetails || isAddingNew
                ? "translate-x-0"
                : "translate-x-full md:translate-x-0"
            }`}
          >
            {/* ADD MODE */}
            {isAddingNew ? (
              <div className="flex flex-col h-full bg-slate-50 dark:bg-slate-900 animate-fade-in">
                <div className="p-4 pt-[calc(1rem+env(safe-area-inset-top))] md:pt-4 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => setIsAddingNew(false)}
                    className="p-2 bg-slate-100 dark:bg-slate-800 rounded-xl md:hidden text-slate-600 dark:text-slate-300"
                  >
                    <ArrowRight size={20} />
                  </button>
                  <h3 className="font-bold text-lg text-slate-800 dark:text-white">
                    إضافة عميل جديد
                  </h3>
                </div>
                <div className="p-5 md:p-8 flex-1 overflow-y-auto custom-scrollbar">
                  <form
                    onSubmit={handleAddNew}
                    className="max-w-lg mx-auto space-y-5"
                  >
                    {/* Customer Photo */}
                    <div className="flex items-center gap-4 bg-white dark:bg-slate-800 p-4 rounded-2xl border border-slate-200 dark:border-slate-700">
                      {newPhoto ? (
                        <img
                          src={newPhoto}
                          alt="صورة العميل"
                          className="w-16 h-16 rounded-2xl object-cover border border-amber-400 shrink-0"
                        />
                      ) : (
                        <div className="w-16 h-16 rounded-2xl bg-slate-100 dark:bg-slate-900 flex items-center justify-center text-slate-400 shrink-0">
                          <ImageIcon size={24} />
                        </div>
                      )}
                      <div className="flex-1 space-y-2">
                        <div className="text-xs font-bold text-slate-700 dark:text-slate-200">
                          صورة العميل / البطاقة (اختياري)
                        </div>
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            disabled={isCapturingPhoto}
                            onClick={() => handleTriggerPhotoCapture("add")}
                            className="px-3 py-1.5 bg-amber-500 hover:bg-amber-600 text-slate-950 rounded-xl text-xs font-black flex items-center gap-1.5 transition"
                          >
                            {isCapturingPhoto ? (
                              <Loader2 size={13} className="animate-spin" />
                            ) : (
                              <Camera size={13} />
                            )}
                            <span>التقاط / اختيار صورة</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              playClick(settings);
                              setSketchContext({
                                mode: "add_photo",
                                initialImage: newPhoto || null,
                                title: "رسم صورة للعميل الجديد",
                              });
                              setShowSketchpad(true);
                            }}
                            className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 transition"
                          >
                            <PenTool size={13} />
                            <span>رسم</span>
                          </button>
                          {newPhoto && (
                            <button
                              type="button"
                              onClick={() => setNewPhoto("")}
                              className="px-2.5 py-1.5 bg-rose-50 dark:bg-rose-900/20 text-rose-600 dark:text-rose-400 rounded-xl text-xs font-bold"
                            >
                              حذف
                            </button>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* New Customer Sketches */}
                    <div className="bg-white dark:bg-slate-800 p-4 rounded-2xl border border-slate-200 dark:border-slate-700 space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                          <PenTool size={14} className="text-amber-500" />
                          <span>رسومات ومخططات العميل ({newSketches.length})</span>
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            playClick(settings);
                            setSketchContext({
                              mode: "add_sketch",
                              initialImage: null,
                              title: "رسم مخطط / موديل للعميل",
                            });
                            setShowSketchpad(true);
                          }}
                          className="px-3 py-1.5 bg-amber-500/15 hover:bg-amber-500/25 text-amber-700 dark:text-amber-300 rounded-xl text-xs font-bold flex items-center gap-1.5 transition"
                        >
                          <PenTool size={13} />
                          <span>رسم جديد</span>
                        </button>
                      </div>
                      {newSketches.length > 0 && (
                        <div className="grid grid-cols-3 gap-2">
                          {newSketches.map((sk, idx) => (
                            <div
                              key={idx}
                              className="relative aspect-[4/3] rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700 bg-white"
                            >
                              <img
                                src={sk}
                                alt={`رسم ${idx + 1}`}
                                className="w-full h-full object-cover"
                              />
                              <button
                                type="button"
                                onClick={() =>
                                  setNewSketches((prev) =>
                                    prev.filter((_, i) => i !== idx)
                                  )
                                }
                                className="absolute top-1 left-1 w-6 h-6 rounded-full bg-slate-950/75 text-white flex items-center justify-center hover:bg-rose-600"
                              >
                                <X size={12} />
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-slate-500 dark:text-slate-400 mb-1.5">
                        اسم العميل
                      </label>
                      <input
                        type="text"
                        required
                        value={newName}
                        onChange={(e) => setNewName(e.target.value)}
                        className="w-full p-3.5 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl outline-none font-bold text-base text-slate-800 dark:text-white focus:border-amber-500 transition"
                        placeholder="الاسم الكامل"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-500 dark:text-slate-400 mb-1.5">
                        رقم الهاتف
                      </label>
                      <input
                        type="tel"
                        dir="ltr"
                        value={newPhone}
                        onChange={(e) => setNewPhone(e.target.value)}
                        className="w-full p-3.5 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl outline-none font-mono tabular-nums font-bold text-slate-800 dark:text-white focus:border-amber-500 transition text-right"
                        placeholder="01xxxxxxxxx"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-500 dark:text-slate-400 mb-1.5">
                        باركود / رمز بطاقة العميل (اختياري)
                      </label>
                      <div className="flex gap-2">
                        <input
                          type="text"
                          dir="ltr"
                          value={newBarcode}
                          onChange={(e) => setNewBarcode(e.target.value)}
                          className="flex-1 p-3.5 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl outline-none font-mono font-bold text-slate-800 dark:text-white focus:border-amber-500 transition text-right"
                          placeholder="امسح بالكاميرا أو القارئ السلكي..."
                        />
                        <button
                          type="button"
                          onClick={() => {
                            playClick(settings);
                            setScanTargetMode("add_barcode");
                            setShowScanner(true);
                          }}
                          className="px-4 bg-amber-500 hover:bg-amber-600 text-slate-950 rounded-xl font-bold flex items-center gap-1.5 transition shrink-0"
                          title="مسح بالكاميرا"
                        >
                          <Camera size={18} />
                        </button>
                      </div>
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-500 dark:text-slate-400 mb-1.5">
                        ملاحظات
                      </label>
                      <textarea
                        value={newNotes}
                        onChange={(e) => setNewNotes(e.target.value)}
                        className="w-full p-3 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl outline-none text-sm text-slate-800 dark:text-white focus:border-amber-500 transition resize-none h-24"
                        placeholder="أي تفاصيل أو تفضيلات خاصة بالعميل..."
                      />
                    </div>

                    <div className="flex gap-3 pt-2">
                      <button
                        type="button"
                        onClick={() => setIsAddingNew(false)}
                        className="flex-1 py-3 bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-200 rounded-xl font-bold hover:bg-slate-300 dark:hover:bg-slate-700 transition"
                      >
                        إلغاء
                      </button>
                      <button
                        type="submit"
                        className="flex-[2] py-3 bg-amber-500 hover:bg-amber-600 text-slate-950 rounded-xl font-black shadow-md transition flex items-center justify-center gap-2"
                      >
                        <Save size={18} /> حفظ العميل
                      </button>
                    </div>
                  </form>
                </div>
              </div>
            ) : selectedCustomer ? (
              <>
                {/* Mobile Sub-View Top Bar */}
                <div className="md:hidden bg-white dark:bg-slate-900 p-3 pt-[calc(0.75rem+env(safe-area-inset-top))] border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 sticky top-0 z-20">
                  <div className="flex items-center gap-2 min-w-0">
                    <button
                      type="button"
                      onClick={() => setIsMobileViewDetails(false)}
                      className="p-2 bg-slate-100 dark:bg-slate-800 rounded-xl text-slate-600 dark:text-slate-300 shrink-0"
                    >
                      <ArrowRight size={20} />
                    </button>
                    <span className="font-bold text-slate-800 dark:text-white truncate">
                      {selectedCustomer.name}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        playClick(settings);
                        setSketchContext({
                          mode: "customer_new_sketch",
                          initialImage: null,
                          title: `لوحة رسم العميل — ${selectedCustomer.name}`,
                        });
                        setShowSketchpad(true);
                      }}
                      className="p-2 bg-amber-500 text-slate-950 rounded-xl"
                      title="رسم مخطط للعميل"
                    >
                      <PenTool size={18} />
                    </button>
                    <button
                      type="button"
                      onClick={() => handlePrintCustomerCard(selectedCustomer)}
                      className="p-2 bg-amber-500/15 text-amber-600 dark:text-amber-400 rounded-xl"
                      title="طباعة بطاقة QR"
                    >
                      <QrCode size={18} />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        handlePrintCustomerStatement(selectedCustomer)
                      }
                      className="p-2 bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 rounded-xl"
                      title="طباعة كشف الحساب"
                    >
                      <Printer size={18} />
                    </button>
                  </div>
                </div>

                {/* Customer Profile Header */}
                <div className="px-6 py-5 bg-slate-50/70 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800">
                  <div className="flex flex-col md:flex-row items-center md:items-start gap-5">
                    {selectedCustomer.photo ? (
                      <img
                        src={selectedCustomer.photo}
                        alt={selectedCustomer.name}
                        className="w-20 h-20 md:w-24 md:h-24 rounded-2xl object-cover shadow-md border border-slate-200 dark:border-slate-700 shrink-0"
                      />
                    ) : (
                      <div
                        className={`w-20 h-20 md:w-24 md:h-24 rounded-2xl flex items-center justify-center text-3xl font-black shadow-md shrink-0 ${getCustomerLevel(selectedCustomer.totalSpent).avatarBgClass}`}
                      >
                        {selectedCustomer.name.charAt(0)}
                      </div>
                    )}

                    <div className="flex-1 min-w-0 text-center md:text-right w-full">
                      {editingCustomer?.originalName === selectedCustomer.name ? (
                        <div className="flex flex-col gap-2.5 animate-fade-in bg-white dark:bg-slate-800 p-4 rounded-2xl border border-slate-200 dark:border-slate-700 max-w-lg mx-auto md:mx-0">
                          <input
                            value={editingCustomer.name}
                            onChange={(e) =>
                              setEditingCustomer({
                                ...editingCustomer,
                                name: e.target.value,
                              })
                            }
                            className="border border-slate-200 dark:border-slate-700 p-2.5 rounded-xl text-sm font-bold bg-slate-50 dark:bg-slate-900 dark:text-white text-slate-900 outline-none focus:border-amber-500"
                            placeholder="اسم العميل"
                            autoFocus
                          />
                          <input
                            value={editingCustomer.phone}
                            onChange={(e) =>
                              setEditingCustomer({
                                ...editingCustomer,
                                phone: e.target.value,
                              })
                            }
                            className="border border-slate-200 dark:border-slate-700 p-2.5 rounded-xl text-sm font-mono tabular-nums bg-slate-50 dark:bg-slate-900 dark:text-white text-slate-900 outline-none focus:border-amber-500 text-right"
                            placeholder="رقم الهاتف"
                            dir="ltr"
                          />
                          <div className="flex gap-1.5">
                            <input
                              value={editingCustomer.barcode}
                              onChange={(e) =>
                                setEditingCustomer({
                                  ...editingCustomer,
                                  barcode: e.target.value,
                                })
                              }
                              className="flex-1 border border-slate-200 dark:border-slate-700 p-2.5 rounded-xl text-xs font-mono bg-slate-50 dark:bg-slate-900 dark:text-white text-slate-900 outline-none focus:border-amber-500 text-right"
                              placeholder="باركود العميل (اختياري)"
                              dir="ltr"
                            />
                            <button
                              type="button"
                              onClick={() => {
                                playClick(settings);
                                setScanTargetMode("edit_barcode");
                                setShowScanner(true);
                              }}
                              className="px-3 bg-amber-500 hover:bg-amber-600 text-slate-950 rounded-xl font-bold shrink-0"
                              title="مسح بالكاميرا"
                            >
                              <Camera size={15} />
                            </button>
                          </div>
                          <textarea
                            value={editingCustomer.notes}
                            onChange={(e) =>
                              setEditingCustomer({
                                ...editingCustomer,
                                notes: e.target.value,
                              })
                            }
                            className="border border-slate-200 dark:border-slate-700 p-2.5 rounded-xl text-xs bg-slate-50 dark:bg-slate-900 dark:text-white text-slate-900 outline-none focus:border-amber-500 resize-none h-20"
                            placeholder="ملاحظات العميل..."
                          />
                          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => handleTriggerPhotoCapture("edit")}
                                className="text-xs bg-amber-50 dark:bg-amber-900/20 text-amber-700 dark:text-amber-300 px-3 py-1.5 rounded-xl font-bold flex items-center gap-1"
                              >
                                <Camera size={13} />
                                <span>تغيير الصورة</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  playClick(settings);
                                  setSketchContext({
                                    mode: "edit_photo",
                                    initialImage: editingCustomer.photo || null,
                                    title: `رسم صورة العميل — ${editingCustomer.name}`,
                                  });
                                  setShowSketchpad(true);
                                }}
                                className="text-xs bg-slate-800 text-white px-3 py-1.5 rounded-xl font-bold flex items-center gap-1"
                              >
                                <PenTool size={13} />
                                <span>رسم</span>
                              </button>
                            </div>
                            <div className="flex gap-2">
                              <button
                                type="button"
                                onClick={() => setEditingCustomer(null)}
                                className="text-xs bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200 px-3.5 py-1.5 rounded-xl font-bold"
                              >
                                إلغاء
                              </button>
                              <button
                                type="button"
                                onClick={handleSaveEdit}
                                className="text-xs bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-1.5 rounded-xl font-bold"
                              >
                                حفظ التعديلات
                              </button>
                            </div>
                          </div>
                        </div>
                      ) : (
                        <>
                          <div className="flex items-center justify-center md:justify-start gap-2 flex-wrap">
                            <h1 className="text-2xl font-black text-slate-800 dark:text-white truncate">
                              {selectedCustomer.name}
                            </h1>
                            <button
                              type="button"
                              onClick={() =>
                                setEditingCustomer({
                                  originalName: selectedCustomer.name,
                                  name: selectedCustomer.name,
                                  phone: selectedCustomer.phone,
                                  notes: selectedCustomer.notes || "",
                                  barcode: selectedCustomer.barcode || "",
                                  photo: selectedCustomer.photo || "",
                                })
                              }
                              className="text-slate-400 hover:text-amber-500 transition p-1.5 rounded-lg hover:bg-slate-200/60 dark:hover:bg-slate-800"
                              title="تعديل بيانات العميل"
                            >
                              <Edit size={16} />
                            </button>
                          </div>

                          {/* Clean unboxed metadata with separators */}
                          <div className="flex flex-wrap items-center justify-center md:justify-start gap-x-3 gap-y-1 mt-1.5 text-xs text-slate-500 dark:text-slate-400 font-bold">
                            {selectedCustomer.phone ? (
                              <span className="inline-flex items-center gap-1.5">
                                <a
                                  href={`tel:${selectedCustomer.phone}`}
                                  className="inline-flex items-center gap-1 font-mono tabular-nums text-slate-700 dark:text-slate-200 hover:text-amber-600 dark:hover:text-amber-400"
                                  dir="ltr"
                                >
                                  <Phone size={13} />
                                  {selectedCustomer.phone}
                                </a>
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleCopyText(
                                      selectedCustomer.phone,
                                      "phone"
                                    )
                                  }
                                  className="text-slate-400 hover:text-amber-500 p-0.5"
                                  title="نسخ رقم الهاتف"
                                >
                                  {copiedKey === "phone" ? (
                                    <Check
                                      size={12}
                                      className="text-emerald-500"
                                    />
                                  ) : (
                                    <Copy size={12} />
                                  )}
                                </button>
                              </span>
                            ) : (
                              <span>بدون رقم هاتف</span>
                            )}

                            {selectedCustomer.barcode && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="inline-flex items-center gap-1 font-mono text-amber-600 dark:text-amber-400">
                                  <QrCode size={12} />
                                  <span>{selectedCustomer.barcode}</span>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handleCopyText(
                                        selectedCustomer.barcode || "",
                                        "barcode"
                                      )
                                    }
                                    className="text-slate-400 hover:text-amber-500 p-0.5"
                                    title="نسخ الباركود"
                                  >
                                    {copiedKey === "barcode" ? (
                                      <Check
                                        size={12}
                                        className="text-emerald-500"
                                      />
                                    ) : (
                                      <Copy size={12} />
                                    )}
                                  </button>
                                </span>
                              </>
                            )}

                            <span aria-hidden="true">·</span>
                            <span
                              className={
                                getCustomerLevel(selectedCustomer.totalSpent)
                                  .badgeTextClass
                              }
                            >
                              {
                                getCustomerLevel(selectedCustomer.totalSpent)
                                  .label
                              }
                            </span>

                            {selectedCustomer.isManual && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="text-blue-600 dark:text-blue-400">
                                  ملف يدوي
                                </span>
                              </>
                            )}
                          </div>

                          {selectedCustomer.notes && (
                            <p className="text-xs text-slate-600 dark:text-slate-300 mt-2.5 bg-white dark:bg-slate-900 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 inline-block max-w-full">
                              {selectedCustomer.notes}
                            </p>
                          )}

                          {/* Action Buttons Bar */}
                          <div className="flex flex-wrap items-center justify-center md:justify-start gap-2 mt-4">
                            <button
                              type="button"
                              onClick={() => {
                                playClick(settings);
                                setSketchContext({
                                  mode: "customer_new_sketch",
                                  initialImage: null,
                                  title: `لوحة رسم العميل — ${selectedCustomer.name}`,
                                });
                                setShowSketchpad(true);
                              }}
                              className="bg-amber-600 hover:bg-amber-700 text-white px-3.5 py-2 rounded-xl font-bold text-xs flex items-center gap-1.5 transition whitespace-nowrap shrink-0"
                            >
                              <PenTool size={15} />
                              <span>لوحة الرسم</span>
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                handlePrintCustomerCard(selectedCustomer)
                              }
                              className="bg-amber-500 hover:bg-amber-600 text-slate-950 px-3.5 py-2 rounded-xl font-black text-xs flex items-center gap-1.5 transition whitespace-nowrap shrink-0"
                            >
                              <QrCode size={15} />
                              <span>بطاقة QR</span>
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                handlePrintCustomerStatement(selectedCustomer)
                              }
                              className="bg-slate-800 hover:bg-slate-700 text-white px-3.5 py-2 rounded-xl font-bold text-xs flex items-center gap-1.5 transition whitespace-nowrap shrink-0"
                            >
                              <Printer size={15} />
                              <span>كشف حساب</span>
                            </button>
                            {enableWhatsApp && selectedCustomer.phone && (
                              <button
                                type="button"
                                onClick={() =>
                                  openWhatsApp(selectedCustomer.phone)
                                }
                                className="bg-emerald-600 hover:bg-emerald-700 text-white px-3.5 py-2 rounded-xl font-bold text-xs flex items-center gap-1.5 transition whitespace-nowrap shrink-0"
                              >
                                <MessageCircle size={15} />
                                <span>واتساب</span>
                              </button>
                            )}
                            {selectedCustomer.isManual && (
                              <button
                                type="button"
                                onClick={() =>
                                  requestDeleteWithStrictPin(
                                    selectedCustomer.id
                                  )
                                }
                                className="bg-red-50 dark:bg-red-900/20 hover:bg-red-100 dark:hover:bg-red-900/40 text-red-600 dark:text-red-400 px-3.5 py-2 rounded-xl font-bold text-xs flex items-center gap-1.5 transition whitespace-nowrap shrink-0"
                              >
                                <Trash2 size={15} />
                                <span>حذف</span>
                              </button>
                            )}
                          </div>
                        </>
                      )}
                    </div>
                  </div>
                </div>

                {/* Customer Content Area */}
                <div className="p-5 md:p-6 overflow-y-auto flex-1 custom-scrollbar space-y-8">
                  {/* KPI Grid */}
                  <div className="grid grid-cols-3 gap-3">
                    <div className="bg-slate-50 dark:bg-slate-800/70 p-4 rounded-2xl border border-slate-200 dark:border-slate-800 text-center">
                      <div className="flex justify-center text-amber-500 mb-1.5">
                        <TrendingUp size={18} />
                      </div>
                      <div className="text-lg md:text-xl font-black text-slate-800 dark:text-white tabular-nums">
                        {selectedCustomer.totalSpent.toLocaleString()} ج.م
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 font-bold mt-0.5">
                        إجمالي الإنفاق
                      </div>
                    </div>

                    <div className="bg-slate-50 dark:bg-slate-800/70 p-4 rounded-2xl border border-slate-200 dark:border-slate-800 text-center">
                      <div className="flex justify-center text-blue-500 mb-1.5">
                        <History size={18} />
                      </div>
                      <div className="text-lg md:text-xl font-black text-slate-800 dark:text-white tabular-nums">
                        {selectedCustomer.visitCount}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 font-bold mt-0.5">
                        {selectedCustomer.ordersCount} تفصيل ·{" "}
                        {selectedCustomer.salesCount} كاشير
                      </div>
                    </div>

                    <div className="bg-slate-50 dark:bg-slate-800/70 p-4 rounded-2xl border border-slate-200 dark:border-slate-800 text-center">
                      <div className="flex justify-center text-purple-500 mb-1.5">
                        <Calendar size={18} />
                      </div>
                      <div className="text-sm md:text-base font-black text-slate-800 dark:text-white mt-1 tabular-nums">
                        {selectedCustomer.lastVisitDate || "-"}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 font-bold mt-1">
                        آخر زيارة
                      </div>
                    </div>
                  </div>

                  {/* Customer Sketches Section */}
                  <div>
                    <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                      <h3 className="font-bold text-base text-slate-800 dark:text-slate-200 flex items-center gap-2">
                        <PenTool size={18} className="text-amber-500" />
                        <span>
                          رسومات ومخططات العميل (
                          {selectedCustomer.sketches?.length || 0})
                        </span>
                      </h3>
                      <button
                        type="button"
                        onClick={() => {
                          playClick(settings);
                          setSketchContext({
                            mode: "customer_new_sketch",
                            initialImage: null,
                            title: `لوحة رسم العميل — ${selectedCustomer.name}`,
                          });
                          setShowSketchpad(true);
                        }}
                        className="px-3 py-1.5 bg-amber-500 hover:bg-amber-600 text-slate-950 rounded-xl font-black text-xs flex items-center gap-1.5 transition"
                      >
                        <PenTool size={14} />
                        <span>رسم جديد للعميل</span>
                      </button>
                    </div>

                    {selectedCustomer.sketches &&
                    selectedCustomer.sketches.length > 0 ? (
                      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
                        {selectedCustomer.sketches.map((sketchUrl, idx) => (
                          <div
                            key={idx}
                            className="bg-slate-50 dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 overflow-hidden flex flex-col"
                          >
                            <button
                              type="button"
                              onClick={() => {
                                playClick(settings);
                                setPreviewSketchUrl(sketchUrl);
                              }}
                              className="aspect-[4/3] w-full overflow-hidden bg-white dark:bg-slate-900"
                            >
                              <img
                                src={sketchUrl}
                                alt={`مخطط العميل ${idx + 1}`}
                                className="w-full h-full object-cover hover:scale-105 transition-transform duration-200"
                              />
                            </button>
                            <div className="p-2 flex items-center justify-between gap-1.5">
                              <span className="text-[11px] font-bold text-slate-700 dark:text-slate-200 truncate">
                                رسم #{idx + 1}
                              </span>
                              <div className="flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => {
                                    playClick(settings);
                                    setSketchContext({
                                      mode: "customer_edit_sketch",
                                      index: idx,
                                      initialImage: sketchUrl,
                                      title: `تعديل رسم العميل — ${selectedCustomer.name}`,
                                    });
                                    setShowSketchpad(true);
                                  }}
                                  className="p-1.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 text-amber-600 dark:text-amber-400"
                                  title="تعديل الرسم"
                                >
                                  <PenTool size={13} />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDeleteCustomerSketch(idx)}
                                  className="p-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-rose-600 dark:text-rose-400"
                                  title="حذف الرسم"
                                >
                                  <Trash2 size={13} />
                                </button>
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/40 border border-dashed border-slate-200 dark:border-slate-700 text-center text-xs text-slate-500 dark:text-slate-400">
                        لا توجد رسومات أو مخططات تفصيل محفوظة لهذا العميل بعد.
                      </div>
                    )}
                  </div>

                  {/* Customer Work Photo Album */}
                  <div>
                    <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                      <h3 className="font-bold text-base text-slate-800 dark:text-slate-200 flex items-center gap-2">
                        <ImageIcon size={18} className="text-amber-500" />
                        <span>
                          ألبوم صور أعمال العميل ({selectedCustomerPhotos.length}
                          )
                        </span>
                      </h3>
                      {onOpenGalleryForCustomer && (
                        <button
                          type="button"
                          onClick={() => {
                            playClick(settings);
                            onOpenGalleryForCustomer({
                              name: selectedCustomer.name,
                              phone: selectedCustomer.phone || "",
                            });
                          }}
                          className="px-3 py-1.5 bg-amber-500 hover:bg-amber-600 text-slate-950 rounded-xl font-black text-xs flex items-center gap-1.5 transition"
                        >
                          <Camera size={14} />
                          <span>تصوير / فتح في المعرض</span>
                        </button>
                      )}
                    </div>

                    {selectedCustomerPhotos.length === 0 ? (
                      <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/40 border border-dashed border-slate-200 dark:border-slate-700 text-center text-xs text-slate-500 dark:text-slate-400">
                        لا توجد صور أعمال مرتبطة بهذا العميل حتى الآن.
                      </div>
                    ) : (
                      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
                        {selectedCustomerPhotos.map((photo) => (
                          <div
                            key={photo.id}
                            className="bg-slate-50 dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 overflow-hidden flex flex-col"
                          >
                            <button
                              type="button"
                              onClick={() => {
                                playClick(settings);
                                setPreviewGalleryItem(photo);
                              }}
                              className="aspect-[4/5] w-full overflow-hidden bg-slate-200 dark:bg-slate-900"
                            >
                              <img
                                src={photo.processedImage}
                                alt={photo.title}
                                className="w-full h-full object-cover hover:scale-105 transition-transform duration-200"
                              />
                            </button>
                            <div className="p-2 flex items-center justify-between gap-1.5">
                              <span className="text-[11px] font-bold text-slate-800 dark:text-white truncate">
                                {photo.title}
                              </span>
                              {enableWhatsApp && selectedCustomer.phone && (
                                <button
                                  type="button"
                                  disabled={sendingGalleryId === photo.id}
                                  onClick={async () => {
                                    playClick(settings);
                                    setSendingGalleryId(photo.id);
                                    try {
                                      const res =
                                        await sendGalleryImageToWhatsApp(
                                          photo,
                                          selectedCustomer.phone,
                                          selectedCustomer.name,
                                          `مرحباً ${selectedCustomer.name}، نشاركك صورة (${photo.title}) من ${settings?.appName || "أندرو"}.`
                                        );
                                      if (res.success) {
                                        playSuccess(settings);
                                        hapticNotificationSuccess();
                                        showQuickNotice(
                                          res.infoMessage,
                                          "success"
                                        );
                                      } else {
                                        playError(settings);
                                        showQuickNotice(
                                          res.infoMessage,
                                          "error"
                                        );
                                      }
                                    } finally {
                                      setSendingGalleryId(null);
                                    }
                                  }}
                                  title="إرسال الصورة للعميل عبر واتساب"
                                  className="p-1.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-600 dark:text-emerald-400 shrink-0"
                                >
                                  {sendingGalleryId === photo.id ? (
                                    <Loader2 size={13} className="animate-spin" />
                                  ) : (
                                    <MessageCircle size={13} />
                                  )}
                                </button>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* History Timeline */}
                  <div>
                    <h3 className="font-bold text-base text-slate-800 dark:text-slate-200 mb-4 flex items-center gap-2">
                      <LayoutGrid size={18} className="text-slate-400" />
                      <span>سجل التعاملات ({selectedCustomer.history.length})</span>
                    </h3>

                    <div className="space-y-4 relative before:absolute before:right-[19px] before:top-2 before:bottom-0 before:w-0.5 before:bg-slate-200 dark:before:bg-slate-800">
                      {selectedCustomer.history.length > 0 ? (
                        selectedCustomer.history.map((item) => {
                          const orderItem =
                            item.type === "order"
                              ? orders.find((o) => o.id === item.id)
                              : null;
                          return (
                            <div
                              key={`${item.type}-${item.id}`}
                              className="relative pr-12"
                            >
                              <div
                                className={`absolute right-0 top-0 w-10 h-10 rounded-full border-4 border-white dark:border-slate-900 z-10 flex items-center justify-center ${
                                  item.type === "order"
                                    ? "bg-amber-100 dark:bg-amber-900/40 text-amber-600 dark:text-amber-400"
                                    : "bg-blue-100 dark:bg-blue-900/40 text-blue-600 dark:text-blue-400"
                                }`}
                              >
                                {item.type === "order" ? (
                                  <Scissors size={16} />
                                ) : (
                                  <ShoppingBag size={16} />
                                )}
                              </div>

                              <div className="bg-white dark:bg-slate-800/80 p-4 rounded-2xl border border-slate-200 dark:border-slate-700">
                                <div className="flex justify-between items-start gap-2 mb-2">
                                  <div>
                                    <div className="font-bold text-slate-800 dark:text-white text-sm">
                                      {item.type === "order"
                                        ? "طلب خياطة"
                                        : "فاتورة كاشير"}
                                    </div>
                                    <div className="text-xs text-slate-500 dark:text-slate-400 font-mono mt-0.5 tabular-nums">
                                      #{item.id.slice(-6)}
                                    </div>
                                  </div>
                                  <div className="text-left">
                                    <div className="font-black text-slate-800 dark:text-white tabular-nums">
                                      {item.amount.toLocaleString()} ج.م
                                    </div>
                                    <div className="text-[11px] text-slate-400 tabular-nums">
                                      {item.date || "-"}
                                    </div>
                                  </div>
                                </div>

                                <div className="flex items-center justify-between gap-2 mt-2 pt-2 border-t border-slate-100 dark:border-slate-700/70 text-xs">
                                  <span className="font-bold text-slate-600 dark:text-slate-300">
                                    {item.details}
                                  </span>
                                  {item.status && (
                                    <span
                                      className={`font-bold ${
                                        item.status === OrderStatus.COMPLETED ||
                                        item.status === OrderStatus.DELIVERED
                                          ? "text-emerald-600 dark:text-emerald-400"
                                          : "text-amber-600 dark:text-amber-400"
                                      }`}
                                    >
                                      {item.status}
                                    </span>
                                  )}
                                </div>

                                {item.type === "order" && orderItem && (
                                  <div className="mt-3 pt-3 border-t border-slate-100 dark:border-slate-700/70">
                                    {editingOrderDatesId === orderItem.id ? (
                                      <div className="space-y-3 bg-amber-50/40 dark:bg-amber-950/20 p-3 rounded-xl border border-amber-200/60 dark:border-amber-900/30 animate-fade-in">
                                        <div className="font-bold text-amber-800 dark:text-amber-400 text-[11px] flex items-center gap-1.5">
                                          <Calendar size={13} />
                                          <span>تعديل مواعيد الطلب</span>
                                        </div>
                                        <div className="grid grid-cols-2 gap-2.5">
                                          <div>
                                            <label className="block text-[10px] font-bold text-slate-500 dark:text-slate-400 mb-1">
                                              تاريخ الاستلام
                                            </label>
                                            <input
                                              type="date"
                                              value={tempReceivedDate}
                                              onChange={(e) =>
                                                setTempReceivedDate(
                                                  e.target.value
                                                )
                                              }
                                              className="w-full px-2 py-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg outline-none font-bold text-xs text-slate-800 dark:text-white focus:border-amber-500"
                                            />
                                          </div>
                                          <div>
                                            <label className="block text-[10px] font-bold text-slate-500 dark:text-slate-400 mb-1">
                                              تاريخ التسليم
                                            </label>
                                            <input
                                              type="date"
                                              value={tempDeliveryDate}
                                              onChange={(e) =>
                                                setTempDeliveryDate(
                                                  e.target.value
                                                )
                                              }
                                              className="w-full px-2 py-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg outline-none font-bold text-xs text-slate-800 dark:text-white focus:border-amber-500"
                                            />
                                          </div>
                                        </div>
                                        <div className="flex justify-end gap-2">
                                          <button
                                            type="button"
                                            onClick={() =>
                                              setEditingOrderDatesId(null)
                                            }
                                            className="px-3 py-1 bg-slate-200 dark:bg-slate-700 rounded-lg font-bold text-[11px] text-slate-700 dark:text-slate-200"
                                          >
                                            إلغاء
                                          </button>
                                          <button
                                            type="button"
                                            onClick={() => {
                                              if (onUpdateOrder) {
                                                onUpdateOrder({
                                                  ...orderItem,
                                                  receivedDate:
                                                    tempReceivedDate,
                                                  deliveryDate:
                                                    tempDeliveryDate,
                                                  lastModified:
                                                    new Date().toISOString(),
                                                });
                                                setEditingOrderDatesId(null);
                                                playSuccess(settings);
                                              }
                                            }}
                                            className="px-3 py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg font-bold text-[11px] flex items-center gap-1"
                                          >
                                            <Check size={11} />
                                            <span>حفظ التعديل</span>
                                          </button>
                                        </div>
                                      </div>
                                    ) : (
                                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400 font-bold bg-slate-50 dark:bg-slate-900/50 p-2.5 rounded-xl border border-slate-200/70 dark:border-slate-800">
                                        <div className="flex flex-wrap gap-x-4 gap-y-1">
                                          <span className="inline-flex items-center gap-1">
                                            <Calendar
                                              size={12}
                                              className="text-emerald-600 dark:text-emerald-400"
                                            />
                                            <span>الاستلام:</span>
                                            <span className="font-mono tabular-nums text-slate-700 dark:text-slate-200">
                                              {orderItem.receivedDate || "-"}
                                            </span>
                                          </span>
                                          <span className="inline-flex items-center gap-1">
                                            <Truck
                                              size={12}
                                              className="text-rose-600 dark:text-rose-400"
                                            />
                                            <span>التسليم:</span>
                                            <span className="font-mono tabular-nums text-slate-700 dark:text-slate-200">
                                              {orderItem.deliveryDate ||
                                                "غير محدد"}
                                            </span>
                                          </span>
                                        </div>
                                        {onUpdateOrder && (
                                          <button
                                            type="button"
                                            onClick={() => {
                                              setEditingOrderDatesId(
                                                orderItem.id
                                              );
                                              setTempReceivedDate(
                                                orderItem.receivedDate || ""
                                              );
                                              setTempDeliveryDate(
                                                orderItem.deliveryDate || ""
                                              );
                                            }}
                                            className="text-amber-600 dark:text-amber-400 hover:underline flex items-center gap-1 bg-white dark:bg-slate-800 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 transition shrink-0"
                                          >
                                            <Edit size={11} />
                                            <span>تعديل التواريخ</span>
                                          </button>
                                        )}
                                      </div>
                                    )}
                                  </div>
                                )}
                              </div>
                            </div>
                          );
                        })
                      ) : (
                        <div className="flex flex-col items-center justify-center py-10 text-slate-400 dark:text-slate-500">
                          <div className="w-14 h-14 bg-slate-100 dark:bg-slate-800 rounded-full flex items-center justify-center mb-3">
                            <History
                              size={28}
                              className="opacity-40"
                              strokeWidth={1.5}
                            />
                          </div>
                          <p className="text-xs">
                            لم يتم تسجيل أي تعاملات لهذا العميل بعد.
                          </p>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </>
            ) : (
              <div className="hidden md:flex flex-col items-center justify-center h-full text-slate-400 dark:text-slate-500 p-6 bg-slate-50 dark:bg-slate-950 animate-fade-in">
                <div className="w-24 h-24 bg-slate-200 dark:bg-slate-800 rounded-full flex items-center justify-center mb-5">
                  <User size={44} className="opacity-40" strokeWidth={1.5} />
                </div>
                <h3 className="font-bold text-xl text-slate-600 dark:text-slate-300 mb-2">
                  لم يتم تحديد عميل
                </h3>
                <p className="text-sm opacity-75 text-center max-w-[280px] leading-relaxed mb-5">
                  اختر عميلاً من القائمة، أو امسح بطاقته بالكاميرا أو قارئ الباركود الخارجي لعرض التفاصيل والطباعة.
                </p>
                <div className="flex flex-wrap items-center justify-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      playClick(settings);
                      setScanTargetMode("search");
                      setShowScanner(true);
                    }}
                    className="px-4 py-2.5 bg-amber-500 hover:bg-amber-600 text-slate-950 rounded-xl font-black text-xs flex items-center gap-2 shadow-sm transition active:scale-95"
                  >
                    <Camera size={16} />
                    <span>مسح باركود عميل</span>
                  </button>
                  {onAddCustomer && (
                    <button
                      type="button"
                      onClick={() => {
                        playClick(settings);
                        setIsAddingNew(true);
                      }}
                      className="px-4 py-2.5 bg-slate-800 hover:bg-slate-700 text-white rounded-xl font-bold text-xs flex items-center gap-2 transition active:scale-95"
                    >
                      <UserPlus size={16} />
                      <span>إضافة عميل جديد</span>
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>

        <QRScannerModal
          isOpen={showScanner}
          onClose={() => setShowScanner(false)}
          onScan={(code) => {
            setShowScanner(false);
            handleCustomerCodeScan(code, scanTargetMode);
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

        <ConfirmModal
          isOpen={!!deleteId}
          title="حذف العميل"
          message="هل أنت متأكد من حذف هذا العميل؟ سيتم أرشفة البيانات."
          confirmText="حذف نهائي"
          variant="danger"
          onConfirm={confirmDelete}
          onCancel={() => setDeleteId(null)}
          zIndex={90}
        />

        {previewGalleryItem && (
          <div
            className="fixed inset-0 z-[95] bg-slate-950/90 backdrop-blur-sm flex flex-col items-center justify-center p-4 animate-fade-in"
            onClick={() => setPreviewGalleryItem(null)}
          >
            <div
              className="max-w-3xl w-full flex items-center justify-between text-white mb-3"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="min-w-0">
                <h4 className="font-bold text-sm truncate">
                  {previewGalleryItem.title}
                </h4>
                <p className="text-xs text-slate-400">
                  {previewGalleryItem.category}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPreviewGalleryItem(null)}
                className="w-10 h-10 rounded-xl bg-white/10 hover:bg-white/20 flex items-center justify-center"
              >
                <X size={18} />
              </button>
            </div>
            <img
              src={previewGalleryItem.processedImage}
              alt={previewGalleryItem.title}
              onClick={(e) => e.stopPropagation()}
              className="max-w-full max-h-[80vh] object-contain rounded-2xl shadow-2xl"
            />
          </div>
        )}

        {previewSketchUrl && (
          <div
            className="fixed inset-0 z-[96] bg-slate-950/90 backdrop-blur-sm flex flex-col items-center justify-center p-4 animate-fade-in"
            onClick={() => setPreviewSketchUrl(null)}
          >
            <div
              className="max-w-3xl w-full flex items-center justify-between text-white mb-3"
              onClick={(e) => e.stopPropagation()}
            >
              <h4 className="font-bold text-sm truncate">
                معاينة رسم العميل{" "}
                {selectedCustomer ? `— ${selectedCustomer.name}` : ""}
              </h4>
              <button
                type="button"
                onClick={() => setPreviewSketchUrl(null)}
                className="w-10 h-10 rounded-xl bg-white/10 hover:bg-white/20 flex items-center justify-center"
              >
                <X size={18} />
              </button>
            </div>
            <img
              src={previewSketchUrl}
              alt="معاينة الرسم"
              onClick={(e) => e.stopPropagation()}
              className="max-w-full max-h-[80vh] object-contain rounded-2xl shadow-2xl bg-white"
            />
          </div>
        )}

        <SketchPad
          isOpen={showSketchpad}
          onClose={() => setShowSketchpad(false)}
          onSave={handleSketchSaveForCustomer}
          title={sketchContext.title || "لوحة الرسم — العملاء"}
          initialImage={sketchContext.initialImage || null}
          defaultTemplate={
            sketchContext.mode === "add_photo" ||
            sketchContext.mode === "edit_photo"
              ? "plain"
              : "garment"
          }
        />
      </div>
    </div>
  );
};

export default CustomersModal;
