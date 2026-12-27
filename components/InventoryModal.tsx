import React, { useState, useEffect, useMemo, useRef } from "react";
import {
  InventoryItem,
  InventoryCategory,
  InventoryInstance,
  SalesRecord,
  HeldOrder,
  Payment,
  Order,
  PosShiftRecord,
} from "../types";
import {
  X,
  Search,
  Plus,
  Box,
  ShoppingCart,
  Trash2,
  Save,
  Scan,
  ScanLine,
  Minus,
  User,
  List,
  Printer,
  RotateCcw,
  ArrowLeft,
  QrCode,
  Tag,
  Wallet,
  ArrowRight,
  Phone,
  PackagePlus,
  PauseCircle,
  PlayCircle,
  CheckCircle2,
  Scissors,
  ClipboardList,
  Barcode,
  History,
  AlertCircle,
  Check,
  RefreshCw,
  Sparkles,
  Filter,
  EyeOff,
  Eye,
  Calculator,
  Truck,
  ToggleLeft,
  ToggleRight,
  ClipboardX,
  Clock,
  Package,
  Star,
  Edit3,
  FileText,
  TrendingUp,
  ArrowUpDown,
  Download,
  MessageCircle,
  Receipt,
  ChevronLeft,
  ChevronRight,
  AlertTriangle,
} from "lucide-react";
import ConfirmModal from "./ConfirmModal";
import QRScannerModal, { type QRScanFeedback } from "./QRScannerModal";
import PrintPreviewModal from "./PrintPreviewModal";
import QuickReturnModal from "./QuickReturnModal";
import { normalizeSecurityDigits } from "../services/cryptoService";
import {
  generateLinearBarcodeDataUrl,
  getBarcodeDynamicCss,
  getPrintFontsLink,
} from "../services/printStylesHelper";
import { getWindowPrintConfig } from "../services/printPaperSizeService";
import PaymentModal from "./PaymentModal";
import { loadSettings } from "../services/settingsService";
import * as QRCode from "qrcode";
import { useBarcodeScanner } from "../hooks/useBarcodeScanner";
import { normalizeScannedBarcode } from "../services/barcodeHardwareService";
import { useAppStore } from "../store/useAppStore";
import { useBackButton } from "../hooks/useBackButton";
import { useHorizontalSwipe } from "../hooks/useHorizontalSwipe";
import {
  calculatePosTotals,
  loadActiveShift,
  saveActiveShift,
  loadShiftHistory,
  saveShiftToHistory,
  computeShiftLiveStats,
  loadStocktakingDraft,
  saveStocktakingDraft,
  clearStocktakingDraft,
  buildPosThermalReceiptHtml,
  buildShiftZReportHtml,
  buildStocktakingReportHtml,
  paymentMethodLabel,
  escapeHtml,
  getReturnedOriginalSaleIds,
  getSaleReturnedQtyMap,
  executeFullSaleReturn,
  executeUnitReturn,
} from "../services/inventoryPosService";
import {
  playScanSuccess,
  playError,
  playClick,
} from "../services/audioService";
import {
  hapticImpactLight,
  hapticSelectionChanged,
} from "../services/hapticsService";
import { exportSalesToCSV } from "../services/exportService";
import { openExternalUrl } from "../services/platformService";

const INVENTORY_VIEW_ORDER: Array<"pos" | "list" | "sales"> = [
  "pos",
  "list",
  "sales",
];

interface InventoryModalProps {
  isOpen: boolean;
  onClose: () => void;
  inventory: InventoryItem[];
  orders: Order[];
  initialView?: "list" | "pos" | "sales" | "stocktaking";
  initialShowReturn?: boolean;
  onSaveInventory: (items: InventoryItem[]) => void;
  sales: SalesRecord[];
  onSaveSales: (sales: SalesRecord[]) => void;
  isRestrictedView?: boolean;
  onTransaction?: (
    newInventory: InventoryItem[],
    newSales: SalesRecord[],
  ) => void;
  onSaveHeldOrders?: (items: HeldOrder[]) => void;
  initialSearchTerm?: string;
  onNavigate: (
    target: "orders" | "customers",
    customerIdentifier: string,
  ) => void;
}

interface StocktakingItem {
  itemId: string;
  code: string;
  itemName: string;
  category: string;
  unitCost: number;
  systemQty: number;
  scannedQty: number | null;
  status: "uncounted" | "exact" | "excess" | "deficit";
}

const CATEGORIES: { id: InventoryCategory; label: string; color: string }[] = [
  {
    id: "fabric",
    label: "أقمشة",
    color: "bg-indigo-100 text-indigo-700 border-indigo-200",
  },
  {
    id: "accessory",
    label: "إكسسوار",
    color: "bg-pink-100 text-pink-700 border-pink-200",
  },
  {
    id: "consumable",
    label: "مستهلكات",
    color: "bg-orange-100 text-orange-700 border-orange-200",
  },
  {
    id: "general",
    label: "عام",
    color: "bg-slate-100 text-slate-700 border-slate-200",
  },
  {
    id: "service",
    label: "خدمات",
    color: "bg-blue-100 text-blue-700 border-blue-200",
  },
];

const SwipeableFilterStrip: React.FC<{
  children: React.ReactNode;
  className?: string;
}> = ({ children, className = "" }) => {
  const stripRef = useRef<HTMLDivElement>(null);
  const [hasOverflow, setHasOverflow] = useState(false);
  const dragStateRef = useRef<{
    isDown: boolean;
    startX: number;
    startScrollLeft: number;
    moved: boolean;
  }>({ isDown: false, startX: 0, startScrollLeft: 0, moved: false });
  const suppressClickRef = useRef(false);

  useEffect(() => {
    const el = stripRef.current;
    if (!el) return;
    const measure = () => {
      setHasOverflow(el.scrollWidth > el.clientWidth + 8);
    };
    measure();
    const ro =
      typeof ResizeObserver !== "undefined" ? new ResizeObserver(measure) : null;
    ro?.observe(el);
    window.addEventListener("resize", measure);
    return () => {
      ro?.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [children]);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    if (e.pointerType === "touch") return;
    const el = stripRef.current;
    if (!el || e.button !== 0) return;
    dragStateRef.current = {
      isDown: true,
      startX: e.clientX,
      startScrollLeft: el.scrollLeft,
      moved: false,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const st = dragStateRef.current;
    const el = stripRef.current;
    if (!st.isDown || !el) return;
    const dx = e.clientX - st.startX;
    if (Math.abs(dx) > 5) {
      st.moved = true;
      suppressClickRef.current = true;
      el.scrollLeft = st.startScrollLeft - dx;
    }
  };

  const handlePointerEnd = () => {
    const wasMoved = dragStateRef.current.moved;
    dragStateRef.current.isDown = false;
    dragStateRef.current.moved = false;
    if (wasMoved) {
      window.setTimeout(() => {
        suppressClickRef.current = false;
      }, 60);
    }
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    const el = stripRef.current;
    if (!el || el.scrollWidth <= el.clientWidth + 4) return;
    if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
      el.scrollLeft += e.deltaY;
    }
  };

  const scrollStripBy = (delta: number) => {
    const el = stripRef.current;
    if (!el) return;
    el.scrollBy({ left: delta, behavior: "smooth" });
  };

  return (
    <div
      data-no-swipe="true"
      onTouchStart={(e) => e.stopPropagation()}
      onTouchMove={(e) => e.stopPropagation()}
      onTouchEnd={(e) => e.stopPropagation()}
      className="relative flex items-center gap-1 w-full min-w-0 max-w-full"
    >
      {hasOverflow && (
        <button
          type="button"
          onClick={() => scrollStripBy(180)}
          className="hidden sm:flex shrink-0 w-7 h-8 items-center justify-center rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-amber-600 transition"
          title="تمرير لليمين"
          aria-label="تمرير الفلاتر لليمين"
        >
          <ChevronRight size={15} />
        </button>
      )}
      <div
        ref={stripRef}
        data-no-swipe="true"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerEnd}
        onPointerCancel={handlePointerEnd}
        onPointerLeave={handlePointerEnd}
        onClickCapture={(e) => {
          if (suppressClickRef.current) {
            e.preventDefault();
            e.stopPropagation();
            suppressClickRef.current = false;
          }
        }}
        onTouchStart={(e) => e.stopPropagation()}
        onTouchMove={(e) => e.stopPropagation()}
        onTouchEnd={(e) => e.stopPropagation()}
        onWheel={handleWheel}
        style={{ touchAction: "pan-x", WebkitOverflowScrolling: "touch" }}
        className={`flex-1 min-w-0 flex flex-nowrap items-center overflow-x-auto no-scrollbar overscroll-x-contain select-none cursor-grab active:cursor-grabbing ${className}`}
      >
        {children}
      </div>
      {hasOverflow && (
        <button
          type="button"
          onClick={() => scrollStripBy(-180)}
          className="hidden sm:flex shrink-0 w-7 h-8 items-center justify-center rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-amber-600 transition"
          title="تمرير لليسار"
          aria-label="تمرير الفلاتر لليسار"
        >
          <ChevronLeft size={15} />
        </button>
      )}
    </div>
  );
};

const InventoryModal: React.FC<InventoryModalProps> = ({
  isOpen,
  onClose,
  inventory,
  orders,
  onNavigate,
  initialView = "list",
  initialShowReturn = false,
  onSaveInventory,
  sales,
  isRestrictedView,
  onTransaction,
  initialSearchTerm,
  onSaveHeldOrders,
}) => {
  const {
    heldOrders,
    customers,
    holdOrder: storeHoldOrder,
    retrieveOrder: storeRetrieveOrder,
    deleteHeldOrder: storeDeleteHeldOrder,
    showDialog,
    settings,
    updateSettings,
  } = useAppStore();

  const [view, setView] = useState<
    "list" | "pos" | "sales" | "edit" | "history" | "stocktaking"
  >("list");
  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState<
    InventoryCategory | "ALL" | "FAV" | "TOP"
  >("ALL");
  const [supplierFilter, setSupplierFilter] = useState<string>("ALL");
  const [mobilePosTab, setMobilePosTab] = useState<"products" | "cart">(
    "products",
  );
  const [cart, setCart] = useState<
    {
      item: InventoryItem;
      instance?: InventoryInstance;
      price: number;
      qty: number;
    }[]
  >([]);
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [showCustomerSuggestions, setShowCustomerSuggestions] = useState(false);
  const [editingCartPriceIdx, setEditingCartPriceIdx] = useState<number | null>(
    null,
  );
  const [showExternalItem, setShowExternalItem] = useState(false);
  const [extItemName, setExtItemName] = useState("");
  const [extItemPrice, setExtItemPrice] = useState("");
  const [extItemType, setExtItemType] = useState<"general" | "service">(
    "general",
  );
  const [salesSearch, setSalesSearch] = useState("");
  const [salesDateFilter, setSalesDateFilter] = useState<
    "ALL" | "TODAY" | "WEEK" | "MONTH"
  >("ALL");
  const [salesPaymentFilter, setSalesPaymentFilter] = useState<
    "all" | "cash" | "visa" | "transfer" | "credit"
  >("all");
  const [salesStatusFilter, setSalesStatusFilter] = useState<
    "all" | "active" | "returns" | "credit" | "discounted"
  >("all");
  const [selectedSaleForDetail, setSelectedSaleForDetail] =
    useState<SalesRecord | null>(null);
  const [stockFilter, setStockFilter] = useState<
    "ALL" | "FAV" | "OUT" | "BELOW_COST" | "DISABLED"
  >("ALL");
  const [inventorySort, setInventorySort] = useState<
    "default" | "low_first" | "high_value" | "alpha"
  >("default");
  const [editingItem, setEditingItem] = useState<Partial<InventoryItem>>({});
  const [itemInstancesCount, setItemInstancesCount] = useState(1);
  const [addQty, setAddQty] = useState<number>(0);
  const [historyItem, setHistoryItem] = useState<InventoryItem | null>(null);

  // Quick Stock Adjustment Modal State
  const [quickAdjustItem, setQuickAdjustItem] = useState<InventoryItem | null>(
    null,
  );
  const [quickAdjustMode, setQuickAdjustMode] = useState<
    "add" | "remove" | "scrap"
  >("add");
  const [quickAdjustQty, setQuickAdjustQty] = useState("1");
  const [quickAdjustNote, setQuickAdjustNote] = useState("");

  // Smart Stocktaking State (initialized from saved draft when auto-save is enabled)
  const [stocktakingData, setStocktakingData] = useState<Map<string, number>>(
    () => {
      if (settings.stocktakingAutoSaveDraft === false) return new Map<string, number>();
      const draft = loadStocktakingDraft();
      const map = new Map<string, number>();
      if (draft) {
        Object.entries(draft.counts).forEach(([k, v]) => {
          if (typeof v === "number" && !isNaN(v)) map.set(k, v);
        });
      }
      return map;
    },
  );
  const [scannedSerials, setScannedSerials] = useState<Set<string>>(() => {
    if (settings.stocktakingAutoSaveDraft === false) return new Set<string>();
    const draft = loadStocktakingDraft();
    return new Set(draft?.scannedSerials || []);
  });
  const [stocktakingSearch, setStocktakingSearch] = useState("");
  const [stocktakingCategory, setStocktakingCategory] = useState<
    InventoryCategory | "ALL"
  >("ALL");
  const [stocktakingFilter, setStocktakingFilter] = useState<
    "all" | "uncounted" | "discrepancies" | "exact" | "excess" | "deficit"
  >("all");
  const [stocktakingShowAll, setStocktakingShowAll] = useState<boolean>(
    () => (settings.stocktakingMode || "all") === "all",
  );
  const [revealBlindCounts, setRevealBlindCounts] = useState(false);
  const [stocktakingNotice, setStocktakingNotice] = useState<string | null>(
    null,
  );
  const [stocktakingStep, setStocktakingStep] = useState<number>(
    () => settings.stocktakingDefaultStep || 1,
  );
  const [stocktakingAuditNote, setStocktakingAuditNote] = useState("");
  const [showCommitStockModal, setShowCommitStockModal] = useState(false);

  const [showPrintPreview, setShowPrintPreview] = useState(false);
  const [printContent, setPrintContent] = useState("");
  const [printTitle, setPrintTitle] = useState("");
  const [printFormat, setPrintFormat] = useState<any>("58mm");
  const [barcodeType, setBarcodeType] = useState<"linear" | "qr">(
    () => settings.inventoryDefaultBarcodeType || "linear",
  );
  const [selectedItemForPrint, setSelectedItemForPrint] =
    useState<InventoryItem | null>(null);
  const [printItemsBatch, setPrintItemsBatch] = useState<InventoryItem[]>([]);
  const [isBulkPrintMode, setIsBulkPrintMode] = useState(false);
  const [selectedBulkIds, setSelectedBulkIds] = useState<string[]>([]);
  const [bulkQtyMode, setBulkQtyMode] = useState<"single" | "available">(
    "single",
  );
  const [showScanner, setShowScanner] = useState(false);
  const [showReturnModal, setShowReturnModal] = useState(false);

  const switchInventoryView = (step: 1 | -1) => {
    if (
      view === "pos" &&
      mobilePosTab === "cart" &&
      step === -1 &&
      window.innerWidth < 768
    ) {
      playClick();
      hapticSelectionChanged();
      setMobilePosTab("products");
      return true;
    }
    const idx = INVENTORY_VIEW_ORDER.indexOf(view as "pos" | "list" | "sales");
    if (idx === -1) return false;
    const nextIdx = idx + step;
    if (nextIdx < 0 || nextIdx >= INVENTORY_VIEW_ORDER.length) return false;
    playClick();
    hapticSelectionChanged();
    setView(INVENTORY_VIEW_ORDER[nextIdx]);
    return true;
  };

  const inventorySwipeHandlers = useHorizontalSwipe({
    onNext: () => switchInventoryView(1),
    onPrev: () => switchInventoryView(-1),
    enabled:
      isOpen &&
      !isRestrictedView &&
      (view === "pos" || view === "list" || view === "sales") &&
      !showScanner &&
      !showPrintPreview &&
      !showReturnModal &&
      !selectedSaleForDetail,
    isRtl: true,
  });
  const [confirmModalState, setConfirmModalState] = useState<{
    isOpen: boolean;
    type:
      | "item"
      | "sale"
      | "cartItem"
      | "clearCart"
      | "returnInstance"
      | "checkoutPrint"
      | "commitStock";
    id: string | null;
    extraData?: any;
  }>({ isOpen: false, type: "item", id: null });
  const [showPaymentModal, setShowPaymentModal] = useState(false);
  const [showHeldOrders, setShowHeldOrders] = useState(false);

  // Persistent POS Shift State
  const [currentShift, setCurrentShift] = useState<PosShiftRecord | null>(() =>
    loadActiveShift(),
  );
  const [shiftHistory, setShiftHistory] = useState<PosShiftRecord[]>(() =>
    loadShiftHistory(),
  );
  const [shiftStartingCash, setShiftStartingCash] = useState(() => {
    const history = loadShiftHistory();
    if (history.length > 0 && history[0].actualCash !== undefined) {
      return String(history[0].actualCash);
    }
    return "0";
  });
  const [showCloseShiftModal, setShowCloseShiftModal] = useState(false);
  const [closeShiftActualCash, setCloseShiftActualCash] = useState("");
  const [closeShiftNotes, setCloseShiftNotes] = useState("");
  const [showShiftHistoryModal, setShowShiftHistoryModal] = useState(false);

  const searchInputRef = useRef<HTMLInputElement>(null);
  const stockInputRef = useRef<HTMLInputElement>(null);

  // Smart Known Customers Directory (combines CRM customers, recent orders & sales)
  const knownCustomers = useMemo(() => {
    const map = new Map<
      string,
      { name: string; phone: string; visitsCount: number }
    >();
    const upsert = (name?: string, phone?: string) => {
      const n = (name || "").trim();
      const p = (phone || "").trim();
      if (!n || n === "عميل نقدي") return;
      const key = p || n.toLowerCase();
      const existing = map.get(key);
      if (existing) {
        existing.visitsCount += 1;
        if (!existing.phone && p) existing.phone = p;
      } else {
        map.set(key, { name: n, phone: p, visitsCount: 1 });
      }
    };
    customers.filter((c) => !c.isDeleted).forEach((c) => upsert(c.name, c.phone));
    orders.filter((o) => !o.isDeleted).forEach((o) => upsert(o.customerName, o.phone));
    sales.filter((s) => !s.isDeleted).forEach((s) => upsert(s.customerName, s.customerPhone));
    return Array.from(map.values()).sort(
      (a, b) => b.visitsCount - a.visitsCount,
    );
  }, [customers, orders, sales]);

  const customerSuggestions = useMemo(() => {
    const q = (customerName || customerPhone).trim().toLowerCase();
    if (!q) return knownCustomers.slice(0, 6);
    return knownCustomers
      .filter(
        (c) =>
          c.name.toLowerCase().includes(q) ||
          c.phone.toLowerCase().includes(q),
      )
      .slice(0, 6);
  }, [knownCustomers, customerName, customerPhone]);

  // Live Shift Stats
  const activeShiftStats = useMemo(
    () => (currentShift ? computeShiftLiveStats(currentShift, sales) : null),
    [currentShift, sales],
  );

  // Auto-save stocktaking draft only when enabled in Cashier/Stocktaking Settings
  useEffect(() => {
    if (settings.stocktakingAutoSaveDraft !== false) {
      saveStocktakingDraft(stocktakingData, scannedSerials);
    } else {
      clearStocktakingDraft();
    }
  }, [stocktakingData, scannedSerials, settings.stocktakingAutoSaveDraft]);

  // Derived sales frequency per item for smart POS Best-Sellers filter
  const salesVelocityMap = useMemo(() => {
    const counts = new Map<string, number>();
    sales.forEach((s) => {
      if (s.isDeleted || s.isReturn) return;
      s.items.forEach((it) => {
        counts.set(it.itemId, (counts.get(it.itemId) || 0) + (it.quantity || 1));
      });
    });
    return counts;
  }, [sales]);

  // Derived state for suppliers list
  const uniqueSuppliers = useMemo(() => {
    const suppliers = new Set<string>();
    inventory.forEach((i) => {
      if (!i.isDeleted && i.supplier) suppliers.add(i.supplier);
    });
    return Array.from(suppliers);
  }, [inventory]);

  // Derived state for Profit Calculation
  const profitStats = useMemo(() => {
    const buy = editingItem.purchasePrice || 0;
    const sell = editingItem.sellingPrice || 0;
    const profit = sell - buy;
    const margin = sell > 0 ? (profit / sell) * 100 : 0;
    return { profit, margin };
  }, [editingItem.purchasePrice, editingItem.sellingPrice]);

  useEffect(() => {
    if (isOpen) {
      setView(initialView);
      setMobilePosTab("products");
      setCart([]);
      setCustomerName("");
      setCustomerPhone("");
      setShowCustomerSuggestions(false);
      setEditingCartPriceIdx(null);
      setAddQty(0);
      setSupplierFilter("ALL");
      setStocktakingCategory("ALL");
      setRevealBlindCounts(false);
      setIsBulkPrintMode(false);
      setSelectedBulkIds([]);
      setBarcodeType(settings.inventoryDefaultBarcodeType || "linear");
      setStocktakingShowAll((settings.stocktakingMode || "all") === "all");
      setStocktakingStep(settings.stocktakingDefaultStep || 1);
      setStocktakingAuditNote("");
      setShowCommitStockModal(false);
      if (initialSearchTerm) setSearch(initialSearchTerm);
      else setSearch("");
      setSalesSearch("");
      if (initialShowReturn) setShowReturnModal(true);
      else setShowReturnModal(false);
      if (initialView === "pos")
        setTimeout(() => searchInputRef.current?.focus(), 100);
    }
  }, [
    isOpen,
    initialView,
    initialSearchTerm,
    initialShowReturn,
    settings.inventoryDefaultBarcodeType,
    settings.stocktakingMode,
    settings.stocktakingDefaultStep,
  ]);

  useEffect(() => {
    if (
      showPrintPreview &&
      (printTitle.includes("باركود") || printTitle.includes("ملصق"))
    ) {
      if (printItemsBatch.length > 0) {
        generateBarcodesHtml(printItemsBatch, barcodeType, bulkQtyMode);
      } else if (selectedItemForPrint) {
        generateBarcodesHtml([selectedItemForPrint], barcodeType, "available");
      }
    }
  }, [barcodeType]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeys = (e: KeyboardEvent) => {
      // Priority: ESC to close whatever is open
      if (e.key === "Escape") {
        if (showExternalItem) {
          setShowExternalItem(false);
          return;
        }
        if (showReturnModal) {
          setShowReturnModal(false);
          if (initialShowReturn) onClose();
          return;
        }
        if (showHeldOrders) {
          setShowHeldOrders(false);
          return;
        }
        if (showPaymentModal) {
          setShowPaymentModal(false);
          return;
        }
        if (showScanner) {
          setShowScanner(false);
          return;
        }
        if (confirmModalState.isOpen) {
          setConfirmModalState({ ...confirmModalState, isOpen: false });
          return;
        }
        if (showPrintPreview) {
          setShowPrintPreview(false);
          return;
        }
        if (selectedSaleForDetail) {
          setSelectedSaleForDetail(null);
          return;
        }

        if (search) {
          setSearch("");
          return;
        }
        if (view !== "list") {
          if (view === initialView) onClose();
          else setView("list");
        } else {
          onClose();
        }
        return;
      }

      // POS View Shortcuts
      if (view === "pos") {
        if (e.key === "F2") {
          e.preventDefault();
          searchInputRef.current?.focus();
        }
        if (e.key === "F4" || (e.key === "Enter" && e.ctrlKey)) {
          e.preventDefault();
          if (cart.length > 0) prepareCheckout();
        }
        if (e.key === "F6") {
          e.preventDefault();
          if (cart.length > 0) handleHoldOrder();
        }
        if (e.key === "F7") {
          e.preventDefault();
          setShowHeldOrders(true);
        }
        if (e.key === "F8") {
          e.preventDefault();
          if (cart.length > 0) {
            setConfirmModalState({ isOpen: true, type: "clearCart", id: null });
          }
        }

        // If an input is focused and enter is pressed, it might be a search or quantity change
        if (e.key === "Enter") {
          // Logic for Enter handled by specific inputs usually
        }
      }

      // General Form Submit (Enter)
      if (e.key === "Enter" && !e.shiftKey) {
        const target = e.target as HTMLElement;
        if (target.tagName !== "TEXTAREA") {
          if (view === "edit") {
            e.preventDefault();
            handleSaveItem();
          }
          if (showExternalItem && extItemName && extItemPrice) {
            e.preventDefault();
            handleAddExternalItem(e as any);
          }
        }
      }
    };
    window.addEventListener("keydown", handleKeys);
    return () => window.removeEventListener("keydown", handleKeys);
  }, [
    isOpen,
    view,
    cart.length,
    search,
    showExternalItem,
    showReturnModal,
    showHeldOrders,
    showPaymentModal,
    showScanner,
    confirmModalState,
    showPrintPreview,
    selectedSaleForDetail,
    initialView,
    extItemName,
    extItemPrice,
  ]);

  useEffect(() => {
    if (!isOpen) return;
    const handleShortcut = (e: Event) => {
      const customEvent = e as CustomEvent;
      const action = customEvent.detail.action;
      if (action === "pos_pay" && view === "pos") {
        if (cart.length > 0) prepareCheckout();
      } else if (action === "pos_search" && view === "pos") {
        searchInputRef.current?.focus();
      } else if (action === "pos_scan" && view === "pos") {
        setShowScanner(true);
      } else if (action === "pos_hold" && view === "pos") {
        if (cart.length > 0) handleHoldOrder();
      } else if (action === "pos_cancel" && view === "pos") {
        if (cart.length > 0) setCart([]);
      } else if (action === "close") {
        onClose();
      }
    };
    window.addEventListener("app-shortcut", handleShortcut);
    return () => window.removeEventListener("app-shortcut", handleShortcut);
  }, [isOpen, view, cart, customerName, customerPhone]);

  // Strict LIFO Back Button stack (PaymentModal, QRScannerModal, ConfirmModal, PrintPreviewModal manage themselves)
  const isAtSubView = !isRestrictedView && view !== "list" && view !== initialView;

  useBackButton(() => {
    onClose();
  }, isOpen);
  useBackButton(() => {
    setView("list");
  }, isOpen && isAtSubView);
  useBackButton(() => setShowHeldOrders(false), isOpen && showHeldOrders);
  useBackButton(() => setShowExternalItem(false), isOpen && showExternalItem);
  useBackButton(
    () => setShowCloseShiftModal(false),
    isOpen && showCloseShiftModal,
  );
  useBackButton(
    () => setShowShiftHistoryModal(false),
    isOpen && showShiftHistoryModal,
  );
  useBackButton(() => setQuickAdjustItem(null), isOpen && !!quickAdjustItem);
  useBackButton(
    () => setShowCommitStockModal(false),
    isOpen && showCommitStockModal,
  );
  useBackButton(
    () => setSelectedSaleForDetail(null),
    isOpen && !!selectedSaleForDetail,
  );
  useBackButton(() => {
    setShowReturnModal(false);
    if (initialShowReturn) onClose();
  }, isOpen && showReturnModal);

  useBarcodeScanner(
    (rawCode) => {
      const code = normalizeScannedBarcode(rawCode) || rawCode.trim();
      if (!code) return;
      if (view === "pos") processBarcode(code);
      else if (view === "stocktaking") handleStocktakingScan(code);
      else if (view === "edit")
        setEditingItem((prev) => ({ ...prev, baseBarcodePrefix: code }));
      else if (view === "list") setSearch(code);
    },
    isOpen &&
      !showReturnModal &&
      !showScanner &&
      !showPaymentModal &&
      !confirmModalState.isOpen &&
      !showCloseShiftModal &&
      !quickAdjustItem &&
      !selectedSaleForDetail,
    { priority: 20 },
  );

  const handleCustomerClick = (sale: SalesRecord) => {
    if (!sale.customerName || sale.customerName === "عميل نقدي") return;
    const customerIdentifier = sale.customerPhone || sale.customerName;
    onNavigate("customers", customerIdentifier);
  };

  const focusPosSearchIfEnabled = () => {
    if (
      settings.posAutoFocusScanner !== false &&
      settings.posMode !== "boutique" &&
      view === "pos"
    ) {
      setTimeout(() => {
        searchInputRef.current?.focus();
      }, 60);
    }
  };

  const getCartUsedBarcodesForItem = (
    targetCart: typeof cart,
    itemId: string,
  ): Set<string> => {
    const used = new Set<string>();
    targetCart.forEach((c) => {
      if (c.item.id === itemId && c.instance?.barcode) {
        used.add(c.instance.barcode);
      }
    });
    return used;
  };

  const getCartTotalQtyForItem = (
    targetCart: typeof cart,
    itemId: string,
  ): number =>
    targetCart.reduce((sum, c) => (c.item.id === itemId ? sum + c.qty : sum), 0);

  const getNextAvailableInstance = (
    item: InventoryItem,
    targetCart: typeof cart,
  ): InventoryInstance | undefined => {
    if (item.isService) return undefined;
    const used = getCartUsedBarcodesForItem(targetCart, item.id);
    const available = item.instances
      .filter((i) => i.status === "available" && !used.has(i.barcode))
      .sort((a, b) => a.serial - b.serial);
    return available[0];
  };

  const addToCart = (item: InventoryItem) => {
    const availableInstances = item.isService
      ? []
      : item.instances
          .filter((i) => i.status === "available")
          .sort((a, b) => a.serial - b.serial);
    const stockCount = item.isService ? 9999 : availableInstances.length;
    if (settings.preventNegativeStock && stockCount <= 0 && !item.isService) {
      showDialog({
        title: "نقص في الكمية",
        message:
          "هذا المنتج غير متوفر في المخزون حالياً ولا يمكن البيع بالسالب حسب الإعدادات.",
        variant: "info",
      });
      return;
    }
    if (item.isDisabled) {
      showDialog({
        title: "صنف معطل",
        message: "هذا الصنف غير مفعل حالياً.",
        variant: "info",
      });
      return;
    }

    const totalInCart = getCartTotalQtyForItem(cart, item.id);
    const hasInstanceInCart = cart.some(
      (c) => c.item.id === item.id && Boolean(c.instance?.barcode),
    );

    if (hasInstanceInCart && !item.isService) {
      if (totalInCart >= stockCount) {
        playError();
        showDialog({
          title: "باركود مكرر",
          message:
            "تمت إضافة جميع القطع المتاحة لهذا الصنف بالفعل في السلة ولا يمكن تكرار نفس الباركود.",
          variant: "info",
        });
        return;
      }
      const nextInstance = getNextAvailableInstance(item, cart);
      if (!nextInstance) {
        playError();
        showDialog({
          title: "باركود مكرر",
          message:
            "لا توجد قطع أخرى بباركود مختلف متاحة لهذا الصنف في المخزون.",
          variant: "info",
        });
        return;
      }
      setCart((prev) => {
        const used = getCartUsedBarcodesForItem(prev, item.id);
        if (used.has(nextInstance.barcode)) return prev;
        if (getCartTotalQtyForItem(prev, item.id) >= stockCount) return prev;
        return [
          ...prev,
          { item, instance: nextInstance, price: item.sellingPrice, qty: 1 },
        ];
      });
      playScanSuccess();
      focusPosSearchIfEnabled();
      return;
    }

    if (
      settings.preventNegativeStock &&
      !item.isService &&
      totalInCart >= stockCount
    ) {
      playError();
      showDialog({
        title: "كمية غير كافية",
        message: "الكمية المطلوبة أكبر من المتاح في المخزون.",
        variant: "info",
      });
      return;
    }

    setCart((prev) => {
      if (
        settings.preventNegativeStock &&
        !item.isService &&
        getCartTotalQtyForItem(prev, item.id) >= stockCount
      ) {
        return prev;
      }
      const existingIdx = prev.findIndex(
        (c) => c.item.id === item.id && !c.instance,
      );
      if (existingIdx >= 0) {
        const newCart = [...prev];
        newCart[existingIdx] = {
          ...newCart[existingIdx],
          qty: newCart[existingIdx].qty + 1,
        };
        return newCart;
      }
      return [...prev, { item, price: item.sellingPrice, qty: 1 }];
    });
    playScanSuccess();
    focusPosSearchIfEnabled();
  };

  const toggleItemStatus = (item: InventoryItem) => {
    playClick();
    const newInventory = inventory.map((i) =>
      i.id === item.id
        ? {
            ...i,
            isDisabled: !i.isDisabled,
            lastModified: new Date().toISOString(),
          }
        : i,
    );
    onSaveInventory(newInventory);
    showDialog({
      title: !item.isDisabled ? "تم إيقاف الصنف" : "تم تفعيل الصنف",
      message: !item.isDisabled
        ? "لن يظهر الصنف في الكاشير."
        : "سيعود الصنف للظهور في الكاشير.",
      variant: "info",
    });
  };

  const toggleItemFavorite = (item: InventoryItem) => {
    playClick();
    hapticImpactLight();
    const newInventory = inventory.map((i) =>
      i.id === item.id
        ? {
            ...i,
            isFavorite: !i.isFavorite,
            lastModified: new Date().toISOString(),
          }
        : i,
    );
    onSaveInventory(newInventory);
  };

  const handleQuickStockAdjustSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickAdjustItem) return;
    const qty = Math.max(1, parseInt(quickAdjustQty) || 0);
    if (!qty) return;

    const now = new Date().toISOString();
    const updated = inventory.map((item) => {
      if (item.id !== quickAdjustItem.id) return item;
      let newInstances = [...item.instances];
      const available = newInstances.filter((i) => i.status === "available");

      if (quickAdjustMode === "add") {
        const maxSerial =
          newInstances.length > 0
            ? Math.max(...newInstances.map((i) => i.serial))
            : 0;
        for (let k = 1; k <= qty; k++) {
          const s = maxSerial + k;
          newInstances.push({
            serial: s,
            barcode: `${item.baseBarcodePrefix}-${s}`,
            status: "available",
          });
        }
      } else {
        let toRemove = Math.min(qty, available.length);
        if (toRemove <= 0) return item;
        newInstances = newInstances.map((inst) => {
          if (inst.status === "available" && toRemove > 0) {
            toRemove--;
            return {
              ...inst,
              status: "sold" as const,
              soldDate: now,
              soldToOrderId:
                quickAdjustMode === "scrap" ? "SCRAP-LOSS" : "MANUAL-ADJUST",
            };
          }
          return inst;
        });
      }

      const defaultDesc =
        quickAdjustMode === "add"
          ? `توريد سريع (+${qty})`
          : quickAdjustMode === "scrap"
            ? `تالف / هالك (-${Math.min(qty, available.length)})`
            : `خصم مخزني يدوي (-${Math.min(qty, available.length)})`;

      const movement = {
        id: `${Date.now()}-${Math.random()}`,
        type:
          quickAdjustMode === "add"
            ? ("purchase" as const)
            : quickAdjustMode === "scrap"
              ? ("scrap" as const)
              : ("adjustment" as const),
        quantity:
          quickAdjustMode === "add"
            ? qty
            : -Math.min(qty, available.length),
        date: now,
        description: quickAdjustNote.trim()
          ? `${defaultDesc} — ${quickAdjustNote.trim()}`
          : defaultDesc,
      };

      return {
        ...item,
        instances: newInstances,
        movements: [...(item.movements || []), movement],
        lastModified: now,
      };
    });

    onSaveInventory(updated);
    playScanSuccess();
    setQuickAdjustItem(null);
    setQuickAdjustQty("1");
    setQuickAdjustNote("");
  };

  const updateCartQty = (idx: number, newQty: number) => {
    if (isNaN(newQty) || newQty <= 0) {
      confirmRemoveFromCart(idx);
      return;
    }
    const cartItem = cart[idx];
    if (!cartItem) return;
    if (cartItem.instance?.barcode && newQty > 1) {
      playError();
      showDialog({
        title: "باركود فريد",
        message:
          "هذا السطر مرتبط بقطعة محددة برقم باركود فريد ولا يمكن تكرار نفس الباركود.",
        variant: "info",
      });
      return;
    }
    const stockCount = cartItem.item.isService
      ? 9999
      : cartItem.item.instances.filter((i) => i.status === "available").length;
    const otherQtyInCart = cart.reduce(
      (sum, c, i) =>
        i !== idx && c.item.id === cartItem.item.id ? sum + c.qty : sum,
      0,
    );
    if (
      settings.preventNegativeStock &&
      !cartItem.item.isService &&
      otherQtyInCart + newQty > stockCount
    ) {
      showDialog({
        title: "كمية غير كافية",
        message: "الكمية المطلوبة أكبر من المتاح في المخزون.",
        variant: "info",
      });
      return;
    }
    setCart((prev) =>
      prev.map((item, i) => (i === idx ? { ...item, qty: newQty } : item)),
    );
  };

  const updateCartPrice = (idx: number, newPrice: number) => {
    if (isNaN(newPrice) || newPrice < 0) return;
    setCart((prev) =>
      prev.map((c, i) => (i === idx ? { ...c, price: newPrice } : c)),
    );
  };

  const confirmRemoveFromCart = (idx: number) => {
    setConfirmModalState({
      isOpen: true,
      type: "cartItem",
      id: idx.toString(),
    });
  };

  const handleAddExternalItem = (e: React.FormEvent) => {
    e.preventDefault();
    if (!extItemName || !extItemPrice) return;
    const tempItem: InventoryItem = {
      id: `ext-${Date.now()}`,
      name: extItemName,
      category: extItemType === "service" ? "service" : "general",
      purchasePrice: 0,
      sellingPrice: parseFloat(extItemPrice),
      minStockLevel: 0,
      baseBarcodePrefix: "",
      instances: [],
      isService: true,
    };
    setCart((prev) => [
      ...prev,
      { item: tempItem, price: tempItem.sellingPrice, qty: 1 },
    ]);
    setExtItemName("");
    setExtItemPrice("");
    setShowExternalItem(false);
  };

  const handleHoldOrder = async () => {
    if (cart.length === 0) return;
    const newOrder: HeldOrder = {
      id: Date.now().toString(),
      date: new Date().toISOString(),
      customerName: customerName || "عميل نقدي",
      customerPhone: customerPhone || undefined,
      items: [...cart],
      note: "تم تعليق الفاتورة",
      lastModified: new Date().toISOString(),
      isDeleted: false,
    };
    await storeHoldOrder(newOrder);
    if (onSaveHeldOrders) {
      onSaveHeldOrders([newOrder, ...heldOrders]);
    }
    setCart([]);
    setCustomerName("");
    setCustomerPhone("");
    showDialog({
      title: "نجاح",
      message: "تم تعليق الفاتورة بنجاح.",
      variant: "success",
    });
  };

  const handleRetrieveOrder = async (order: HeldOrder) => {
    const seenBarcodes = new Set<string>();
    const dedupedItems = order.items.filter((c) => {
      const bc = c.instance?.barcode?.trim().toLowerCase();
      if (!bc) return true;
      if (seenBarcodes.has(bc)) return false;
      seenBarcodes.add(bc);
      return true;
    });
    setCart(dedupedItems);
    setCustomerName(order.customerName === "عميل نقدي" ? "" : order.customerName || "");
    setCustomerPhone(order.customerPhone || "");
    const updated = {
      ...order,
      isDeleted: true,
      lastModified: new Date().toISOString(),
    };
    await storeRetrieveOrder(order.id);
    if (onSaveHeldOrders) {
      onSaveHeldOrders(
        heldOrders.map((h) => (h.id === order.id ? updated : h)),
      );
    }
    setShowHeldOrders(false);
  };

  const handleDeleteHeldOrder = async (id: string) => {
    const item = heldOrders.find((h) => h.id === id);
    if (item) {
      const updated = {
        ...item,
        isDeleted: true,
        lastModified: new Date().toISOString(),
      };
      await storeDeleteHeldOrder(id);
      if (onSaveHeldOrders) {
        onSaveHeldOrders(heldOrders.map((h) => (h.id === id ? updated : h)));
      }
    }
  };

  // Current Cart Totals Engine (consistent across UI, PaymentModal, Checkout & Receipt)
  const cartTotalPieces = useMemo(
    () => cart.reduce((s, i) => s + (Number(i.qty) || 0), 0),
    [cart],
  );
  const cartQtyByItemId = useMemo(() => {
    const map = new Map<string, number>();
    cart.forEach((c) => {
      map.set(c.item.id, (map.get(c.item.id) || 0) + (Number(c.qty) || 0));
    });
    return map;
  }, [cart]);
  const currentCartSubtotal = useMemo(
    () => cart.reduce((s, i) => s + i.price * i.qty, 0),
    [cart],
  );
  const currentCartCost = useMemo(
    () => cart.reduce((s, i) => s + (i.item.purchasePrice || 0) * i.qty, 0),
    [cart],
  );
  const configuredDiscountType = settings.posDefaultDiscountType || "fixed";
  const configuredDiscountInput =
    settings.posEnableDiscounts !== false
      ? Math.max(0, settings.posDefaultDiscountValue || 0)
      : 0;

  const posTotals = useMemo(
    () =>
      calculatePosTotals({
        subtotal: currentCartSubtotal,
        totalCost: currentCartCost,
        discountInput: configuredDiscountInput,
        discountType: configuredDiscountType,
        maxDiscountPercent: settings.posMaxDiscountPercent,
        taxRate: settings.taxRate || 0,
        taxInclusive: !!settings.taxInclusive,
        roundingMode: settings.posRoundingMode || "none",
        discountsEnabled: settings.posEnableDiscounts !== false,
      }),
    [
      currentCartSubtotal,
      currentCartCost,
      configuredDiscountInput,
      configuredDiscountType,
      settings.posMaxDiscountPercent,
      settings.taxRate,
      settings.taxInclusive,
      settings.posRoundingMode,
      settings.posEnableDiscounts,
    ],
  );

  const prepareCheckout = () => {
    if (settings.posRequireCustomer && (!customerName.trim() || !customerPhone.trim())) {
      showDialog({
        title: "بيانات العميل مطلوبة",
        message:
          "يرجى إدخال اسم العميل ورقم هاتفه لإتمام عملية البيع حسب الإعدادات.",
        variant: "info",
      });
      return;
    }
    setShowPaymentModal(true);
  };

  const handleConfirmPayment = (payments: Payment[]) => {
    const now = new Date().toISOString();
    const rawDiscountInput = configuredDiscountInput;
    const discountDetails =
      posTotals.discountAmount > 0
        ? configuredDiscountType === "percent"
          ? `${Math.min(100, rawDiscountInput)}%`
          : `${posTotals.discountAmount.toFixed(2)} ج.م`
        : undefined;

    const sale: SalesRecord = {
      id: Date.now().toString(),
      date: now,
      customerName: customerName.trim() || undefined,
      customerPhone: customerPhone.trim() || undefined,
      items: cart.map((c) => ({
        itemId: c.item.id,
        itemName: c.item.name,
        barcode: c.instance?.barcode || c.item.baseBarcodePrefix,
        price: c.price,
        quantity: c.qty,
        purchasePrice: c.item.purchasePrice,
      })),
      subtotal: posTotals.subtotal,
      totalAmount: posTotals.subtotal,
      discount: posTotals.discountAmount,
      discountType: configuredDiscountType,
      discountValue: rawDiscountInput,
      discountDetails,
      taxAmount: posTotals.taxAmount,
      taxRateApplied: posTotals.taxRate,
      taxInclusiveApplied: posTotals.taxInclusive,
      roundingAdjustment: posTotals.roundingAdjustment,
      netAmount: posTotals.finalNet,
      totalCost: posTotals.totalCost,
      profit: posTotals.estimatedProfit,
      payments,
      shiftId: currentShift?.id,
      lastModified: now,
      isDeleted: false,
    };

    const updatedInventory = [...inventory];
    const claimedBarcodesByItem = new Map<string, Set<string>>();

    // Reserve explicit scanned instance barcodes first so generic rows never duplicate them
    cart.forEach((c) => {
      if (c.instance?.barcode) {
        if (!claimedBarcodesByItem.has(c.item.id)) {
          claimedBarcodesByItem.set(c.item.id, new Set());
        }
        claimedBarcodesByItem.get(c.item.id)!.add(c.instance.barcode);
      }
    });

    const assignedBarcodesByItem = new Map<string, Set<string>>();

    cart.forEach((c) => {
      if (!c.item.isService && !c.item.id.startsWith("ext-")) {
        const itemIndex = updatedInventory.findIndex((i) => i.id === c.item.id);
        if (itemIndex >= 0) {
          const item = updatedInventory[itemIndex];
          const explicitClaimed =
            claimedBarcodesByItem.get(c.item.id) || new Set<string>();
          if (!assignedBarcodesByItem.has(c.item.id)) {
            assignedBarcodesByItem.set(c.item.id, new Set<string>());
          }
          const alreadyAssigned = assignedBarcodesByItem.get(c.item.id)!;

          const availableInstances = item.instances
            .filter(
              (i) => i.status === "available" && !alreadyAssigned.has(i.barcode),
            )
            .sort((a, b) => a.serial - b.serial);
          const instancesToSell = c.instance
            ? availableInstances.filter((i) => i.barcode === c.instance?.barcode)
            : availableInstances
                .filter((i) => !explicitClaimed.has(i.barcode))
                .slice(0, c.qty);
          const soldInstanceBarcodes = new Set(
            instancesToSell.map((i) => i.barcode),
          );
          soldInstanceBarcodes.forEach((bc) => alreadyAssigned.add(bc));

          const newInstances = item.instances.map((inst) => {
            if (soldInstanceBarcodes.has(inst.barcode)) {
              return {
                ...inst,
                status: "sold" as const,
                soldDate: now,
                soldToOrderId: sale.id,
              };
            }
            return inst;
          });

          const newMovements = [
            ...(item.movements || []),
            {
              id: `${Date.now()}-${Math.random()}`,
              type: "sale" as const,
              quantity: c.qty,
              date: now,
              description: `مبيعات فاتورة #${sale.id.slice(-4)}`,
            },
          ];
          updatedInventory[itemIndex] = {
            ...item,
            instances: newInstances,
            movements: newMovements,
            lastModified: now,
          };
        }
      }
    });

    onTransaction?.(updatedInventory, [sale, ...sales]);
    setCart([]);
    setCustomerName("");
    setCustomerPhone("");
    setShowCustomerSuggestions(false);
    setEditingCartPriceIdx(null);
    setShowPaymentModal(false);

    if (settings.posAutoPrint) {
      handlePrintInvoice(sale);
    } else {
      setConfirmModalState({
        isOpen: true,
        type: "checkoutPrint",
        id: null,
        extraData: sale,
      });
    }
    focusPosSearchIfEnabled();
  };

  // Shift Handlers
  const handleOpenShift = () => {
    const openingCash = Math.max(0, parseFloat(shiftStartingCash) || 0);
    const newShift: PosShiftRecord = {
      id: `SHIFT-${Date.now()}`,
      openedAt: new Date().toISOString(),
      status: "open",
      openingCash,
      cashSalesTotal: 0,
      cardSalesTotal: 0,
      transferSalesTotal: 0,
      creditSalesTotal: 0,
      returnsTotal: 0,
      salesCount: 0,
      saleIds: [],
      expectedCash: openingCash,
    };
    saveActiveShift(newShift);
    setCurrentShift(newShift);
    playClick();
    hapticImpactLight();
    focusPosSearchIfEnabled();
  };

  const handleOpenCloseShiftModal = () => {
    if (!currentShift || !activeShiftStats) return;
    setCloseShiftActualCash(activeShiftStats.expectedCash.toFixed(2));
    setCloseShiftNotes("");
    setShowCloseShiftModal(true);
  };

  const handleCloseShift = (shouldPrintReport: boolean) => {
    if (!currentShift || !activeShiftStats) return;
    const actualCash = Math.max(0, parseFloat(closeShiftActualCash) || 0);
    const variance =
      Math.round((actualCash - activeShiftStats.expectedCash) * 100) / 100;
    const closedShift: PosShiftRecord = {
      ...currentShift,
      closedAt: new Date().toISOString(),
      status: "closed",
      cashSalesTotal: activeShiftStats.cashSalesTotal,
      cardSalesTotal: activeShiftStats.cardSalesTotal,
      transferSalesTotal: activeShiftStats.transferSalesTotal,
      creditSalesTotal: activeShiftStats.creditSalesTotal,
      returnsTotal: activeShiftStats.returnsTotal,
      salesCount: activeShiftStats.salesCount,
      saleIds: activeShiftStats.saleIds,
      expectedCash: activeShiftStats.expectedCash,
      actualCash,
      variance,
      notes: closeShiftNotes.trim() || undefined,
    };

    const updatedHistory = saveShiftToHistory(closedShift);
    setShiftHistory(updatedHistory);
    saveActiveShift(null);
    setCurrentShift(null);
    setShiftStartingCash(String(actualCash));
    setShowCloseShiftModal(false);

    if (shouldPrintReport) {
      handlePrintShiftZReport(closedShift, activeShiftStats);
    } else {
      showDialog({
        title: "تم إغلاق الوردية",
        message: `تم حفظ تقرير الوردية بنجاح. صافي المبيعات: ${activeShiftStats.grossSalesTotal.toFixed(2)} ج.م.`,
        variant: "success",
      });
    }
  };

  const handlePrintShiftZReport = (
    shift: PosShiftRecord,
    statsOverride?: ReturnType<typeof computeShiftLiveStats>,
  ) => {
    const stats = statsOverride || computeShiftLiveStats(shift, sales);
    const html = buildShiftZReportHtml(shift, stats, settings);
    const defaultThermalFormat =
      localStorage.getItem("andrew_default_paper_thermal") ||
      settings?.defaultThermalPaperSize ||
      settings?.defaultPaperSize ||
      "58mm";
    setSelectedItemForPrint(null);
    setPrintItemsBatch([]);
    setPrintContent(html);
    setPrintTitle(`تقرير وردية Z-Report #${shift.id.slice(-6)}`);
    setPrintFormat(defaultThermalFormat);
    setShowPrintPreview(true);
  };

  const processBarcode = (
    rawCode: string,
    opts?: { continuous?: boolean },
  ): QRScanFeedback => {
    const isContinuous = Boolean(opts?.continuous);
    const code = normalizeScannedBarcode(rawCode) || rawCode.trim();
    if (!code) return { status: "error", message: "باركود فارغ" };
    let foundItem: InventoryItem | undefined;
    let foundInstance: InventoryInstance | undefined;

    const codeLower = code.toLowerCase();
    foundItem = inventory.find(
      (i) =>
        !i.isDeleted &&
        !i.isDisabled &&
        i.instances.some(
          (inst) =>
            inst.barcode.trim().toLowerCase() === codeLower &&
            inst.status === "available",
        ),
    );
    if (foundItem) {
      foundInstance = foundItem.instances.find(
        (inst) =>
          inst.barcode.trim().toLowerCase() === codeLower &&
          inst.status === "available",
      );
    } else {
      foundItem = inventory.find(
        (i) =>
          !i.isDeleted &&
          !i.isDisabled &&
          (i.baseBarcodePrefix.trim().toLowerCase() === codeLower ||
            i.name.trim().toLowerCase() === codeLower),
      );
    }

    if (foundItem) {
      const stockCount = foundItem.isService
        ? 9999
        : foundItem.instances.filter((i) => i.status === "available").length;

      // Stock Check for non-instance barcodes
      if (
        !foundInstance &&
        settings.preventNegativeStock &&
        stockCount <= 0 &&
        !foundItem.isService
      ) {
        if (!isContinuous) {
          playError();
          showDialog({
            title: "نفاد المخزون",
            message: `المنتج "${foundItem.name}" غير متوفر حالياً ولا يمكن البيع بالسالب.`,
            variant: "danger",
          });
        }
        return {
          status: "error",
          message: `نفاد المخزون: ${foundItem.name}`,
        };
      }

      const totalInCart = getCartTotalQtyForItem(cart, foundItem.id);
      const hasInstanceInCart = cart.some(
        (c) => c.item.id === foundItem!.id && Boolean(c.instance?.barcode),
      );

      if (foundInstance) {
        if (cart.some((c) => c.instance?.barcode === foundInstance?.barcode)) {
          if (!isContinuous) {
            showDialog({
              title: "مكرر",
              message: "هذه القطعة موجودة بالفعل في السلة.",
              variant: "info",
            });
          }
          return {
            status: "duplicate",
            message: `موجودة بالفعل: ${foundItem.name}`,
          };
        }
        if (!foundItem.isService && totalInCart >= stockCount) {
          if (!isContinuous) {
            playError();
            showDialog({
              title: "باركود مكرر",
              message:
                "هذا الصنف مضاف بالفعل في السلة بكامل الكمية المتاحة ولا يمكن تكرار نفس الباركود.",
              variant: "info",
            });
          }
          return {
            status: "duplicate",
            message: `مضاف بالفعل: ${foundItem.name}`,
          };
        }
        setCart((prev) => {
          if (
            prev.some((c) => c.instance?.barcode === foundInstance?.barcode)
          ) {
            return prev;
          }
          if (
            !foundItem!.isService &&
            getCartTotalQtyForItem(prev, foundItem!.id) >= stockCount
          ) {
            return prev;
          }
          return [
            ...prev,
            {
              item: foundItem!,
              instance: foundInstance,
              price: foundItem!.sellingPrice,
              qty: 1,
            },
          ];
        });
      } else if (hasInstanceInCart && !foundItem.isService) {
        if (totalInCart >= stockCount) {
          if (!isContinuous) {
            playError();
            showDialog({
              title: "باركود مكرر",
              message:
                "تمت إضافة جميع القطع المتاحة لهذا الصنف بالفعل في السلة ولا يمكن تكرار نفس الباركود.",
              variant: "info",
            });
          }
          return {
            status: "duplicate",
            message: `مضاف بالفعل: ${foundItem.name}`,
          };
        }
        const nextInstance = getNextAvailableInstance(foundItem, cart);
        if (!nextInstance) {
          if (!isContinuous) {
            playError();
            showDialog({
              title: "باركود مكرر",
              message:
                "لا توجد قطع أخرى بباركود مختلف متاحة لهذا الصنف في المخزون.",
              variant: "info",
            });
          }
          return {
            status: "duplicate",
            message: `لا توجد قطع إضافية: ${foundItem.name}`,
          };
        }
        setCart((prev) => {
          const used = getCartUsedBarcodesForItem(prev, foundItem!.id);
          if (used.has(nextInstance.barcode)) return prev;
          if (getCartTotalQtyForItem(prev, foundItem!.id) >= stockCount) {
            return prev;
          }
          return [
            ...prev,
            {
              item: foundItem!,
              instance: nextInstance,
              price: foundItem!.sellingPrice,
              qty: 1,
            },
          ];
        });
      } else {
        if (
          settings.preventNegativeStock &&
          !foundItem.isService &&
          totalInCart >= stockCount
        ) {
          if (!isContinuous) {
            showDialog({
              title: "كمية غير كافية",
              message: "لا يوجد رصيد إضافي لهذا الصنف في المخزن.",
              variant: "info",
            });
          }
          return {
            status: "error",
            message: `لا يوجد رصيد إضافي: ${foundItem.name}`,
          };
        }

        setCart((prev) => {
          if (
            settings.preventNegativeStock &&
            !foundItem!.isService &&
            getCartTotalQtyForItem(prev, foundItem!.id) >= stockCount
          ) {
            return prev;
          }
          const prevIdx = prev.findIndex(
            (c) => c.item.id === foundItem!.id && !c.instance,
          );
          if (prevIdx >= 0) {
            const newCart = [...prev];
            newCart[prevIdx] = {
              ...newCart[prevIdx],
              qty: newCart[prevIdx].qty + 1,
            };
            return newCart;
          }
          return [
            ...prev,
            { item: foundItem!, price: foundItem!.sellingPrice, qty: 1 },
          ];
        });
      }

      if (!isContinuous) {
        playScanSuccess();
      }
      setSearch("");
      return {
        status: "ok",
        message: foundItem.name,
      };
    } else {
      if (!isContinuous) {
        playError();
        showDialog({
          title: "خطأ",
          message: "المنتج غير موجود أو معطل أو تم بيعه.",
          variant: "danger",
        });
      }
      return {
        status: "error",
        message: "المنتج غير موجود",
      };
    }
  };

  const handleDeleteRequest = (id: string) => {
    if (settings.strictDeleteMode && settings.pin) {
      showDialog({
        title: "قيد أمني",
        message: "إجراء الحذف محمي. أدخل كلمة مرور التطبيق للمتابعة:",
        inputType: "password",
        confirmText: "تأكيد",
        onConfirm: (pin) => {
          if (
            normalizeSecurityDigits(pin || "") ===
            normalizeSecurityDigits(settings.pin)
          ) {
            setConfirmModalState({ isOpen: true, type: "item", id: id });
          } else {
            showDialog({
              title: "خطأ",
              message: "كلمة المرور غير صحيحة",
              variant: "danger",
            });
          }
        },
      });
    } else {
      setConfirmModalState({ isOpen: true, type: "item", id: id });
    }
  };

  const handleDeleteItem = () => {
    if (!confirmModalState.id) return;
    const newInventory = inventory.map((i) =>
      i.id === confirmModalState.id
        ? { ...i, isDeleted: true, lastModified: new Date().toISOString() }
        : i,
    );
    onSaveInventory(newInventory);
    setConfirmModalState({ isOpen: false, type: "item", id: null });
    showDialog({
      title: "نجاح",
      message: "تم حذف الصنف بنجاح.",
      variant: "success",
    });
  };

  const handlePrintClick = (item: InventoryItem) => {
    setSelectedItemForPrint(item);
    setPrintItemsBatch([]);
    generateBarcodesHtml([item], barcodeType, "available");
  };

  const handleBulkPrintClick = () => {
    const selectedItems = inventory.filter(
      (i) => !i.isDeleted && selectedBulkIds.includes(i.id),
    );
    if (selectedItems.length === 0) {
      showDialog({
        title: "تنبيه",
        message: "يرجى تحديد صنف واحد على الأقل للطباعة.",
        variant: "info",
      });
      return;
    }
    setSelectedItemForPrint(null);
    setPrintItemsBatch(selectedItems);
    generateBarcodesHtml(selectedItems, barcodeType, bulkQtyMode);
  };

  const toggleBulkItemSelection = (id: string) => {
    playClick();
    hapticSelectionChanged();
    setSelectedBulkIds((prev) =>
      prev.includes(id) ? prev.filter((itemId) => itemId !== id) : [...prev, id],
    );
  };

  const generateBarcodesHtml = async (
    items: InventoryItem[],
    type: "linear" | "qr",
    qtyMode: "available" | "single" = "available",
  ) => {
    try {
      const entries: { item: InventoryItem; code: string }[] = [];
      items.forEach((item) => {
        const available = (item.instances || []).filter(
          (i) => i.status === "available",
        );
        if (qtyMode === "single" || item.isService || !item.instances || item.instances.length === 0) {
          entries.push({
            item,
            code: available[0]?.barcode || item.baseBarcodePrefix || item.id.slice(-6),
          });
        } else if (available.length > 0) {
          available.forEach((inst) => entries.push({ item, code: inst.barcode }));
        } else {
          entries.push({
            item,
            code: item.baseBarcodePrefix || item.id.slice(-6),
          });
        }
      });

      if (entries.length === 0) return;

      const currentSettings = loadSettings();
      const winBarcodeConfig = getWindowPrintConfig("inventory_barcode", "barcode", "50x30");
      const defaultBarcodeFormat =
        winBarcodeConfig.paperSize ||
        localStorage.getItem("andrew_default_paper_barcode") ||
        currentSettings?.defaultBarcodePaperSize ||
        currentSettings?.customBarcodePaperSize ||
        "50x30";
      const customW = String(
        currentSettings?.barcodeRollWidth ||
          winBarcodeConfig.customW ||
          localStorage.getItem("andrew_custom_w_win_inventory_barcode") ||
          50
      );
      const customH = String(
        currentSettings?.barcodeRollHeight ||
          winBarcodeConfig.customH ||
          localStorage.getItem("andrew_custom_h_win_inventory_barcode") ||
          30
      );

      const commonStyles = getBarcodeDynamicCss(currentSettings, defaultBarcodeFormat, {
        customW,
        customH,
        isMultiLabel: entries.length > 1,
        marginTopOverride: winBarcodeConfig.marginTopMm,
        marginBottomOverride: winBarcodeConfig.marginBottomMm,
      });
      const fontsLink = getPrintFontsLink();

      const htmlParts = await Promise.all(
        entries.map(async ({ item, code }) => {
          const safeName = escapeHtml(item.name);
          const safePrice = escapeHtml(item.sellingPrice);
          const cleanCode = (code || "").replace(/[^\x00-\x7F]/g, "") || "12345678";
          const safeCode = escapeHtml(cleanCode);
          const safeQrCode = escapeHtml(code || cleanCode);

          if (type === "linear") {
            const imgDataUrl = generateLinearBarcodeDataUrl(cleanCode, {
              barWidth: 2,
              height: 84,
              margin: 10,
              displayValue: false,
            });
            return `
              <div class="label-card linear-layout">
                <div class="linear-text-top">
                  <div class="field-value">${safeName}</div>
                  <div class="amount-value">${safePrice} ج.م</div>
                </div>
                <div class="barcode-wrap">
                  <img src="${imgDataUrl}" class="linear-barcode-img" alt="barcode" />
                </div>
                <div class="code-text" dir="ltr">${safeCode}</div>
              </div>
            `;
          } else {
            const imgDataUrl = await QRCode.toDataURL(code || cleanCode, {
              width: 300,
              margin: 1,
              errorCorrectionLevel: "M",
              color: { dark: "#000000", light: "#ffffff" },
            });
            return `
              <div class="label-card qr-layout">
                <div class="data-side qr-info">
                  <div class="field-value">${safeName}</div>
                  <div class="amount-value">${safePrice} ج.م</div>
                  <div class="code-text" dir="ltr">${safeQrCode}</div>
                </div>
                <div class="barcode-side qr-img-box">
                  <img src="${imgDataUrl}" class="qr-img" alt="qr" />
                </div>
              </div>
            `;
          }
        }),
      );

      const fullHtml = `<!DOCTYPE html><html lang="ar" dir="rtl"><head><meta charset="UTF-8">${fontsLink}<style>${commonStyles}</style></head><body>${htmlParts.join("")}</body></html>`;
      setPrintContent(fullHtml);
      setPrintTitle(
        items.length === 1
          ? `باركود - ${items[0].name} (${entries.length})`
          : `باركود مجموعة أصناف (${items.length} صنف - ${entries.length} ملصق)`,
      );
      setPrintFormat(defaultBarcodeFormat);
      setShowPrintPreview(true);
    } catch (e) {
      console.error("Barcode Generation Failed", e);
    }
  };

  const commitSaveItem = () => {
    if (!editingItem.name?.trim() || editingItem.sellingPrice === undefined || editingItem.sellingPrice === null || isNaN(editingItem.sellingPrice)) {
      return;
    }

    const now = new Date().toISOString();
    const isNew = !editingItem.id;
    const rawPrefix = (editingItem.baseBarcodePrefix || "").trim();
    const itemId = editingItem.id || Date.now().toString();
    const configuredPrefix = (settings.inventoryBarcodePrefix || "").trim();
    const resolvedPrefix =
      !rawPrefix || rawPrefix === "AUTO"
        ? `${configuredPrefix}${itemId.slice(-6)}`
        : rawPrefix;

    // Duplicate barcode prefix guard
    const duplicate = inventory.find(
      (i) =>
        !i.isDeleted &&
        i.id !== itemId &&
        i.baseBarcodePrefix.trim().toLowerCase() ===
          resolvedPrefix.toLowerCase(),
    );
    if (duplicate) {
      showDialog({
        title: "باركود مكرر",
        message: `الباركود "${resolvedPrefix}" مستخدم بالفعل في الصنف "${duplicate.name}". يرجى اختيار باركود مختلف لتجنب التداخل في الكاشير والجرد.`,
        variant: "danger",
      });
      return;
    }

    let newInventory = [...inventory];
    const newItem: InventoryItem = {
      id: itemId,
      name: editingItem.name.trim(),
      category: editingItem.category || "general",
      baseBarcodePrefix: resolvedPrefix,
      purchasePrice: editingItem.purchasePrice || 0,
      sellingPrice: editingItem.sellingPrice,
      minStockLevel: editingItem.minStockLevel ?? Math.max(1, settings.lowStockThreshold ?? 5),
      supplier: (editingItem.supplier || "").trim(),
      instances: editingItem.instances || [],
      isService: editingItem.isService,
      isDisabled: editingItem.isDisabled || false,
      movements: editingItem.movements || [],
      isFavorite: editingItem.isFavorite,
      lastModified: now,
    };

    if (isNew) {
      const instances: InventoryInstance[] = [];
      if (!newItem.isService) {
        for (let i = 1; i <= itemInstancesCount; i++) {
          instances.push({
            serial: i,
            barcode: `${resolvedPrefix}-${i}`,
            status: "available",
          });
        }
      }
      newItem.instances = instances;
      newItem.movements = [
        {
          id: Date.now().toString(),
          type: "purchase",
          quantity: newItem.isService ? 0 : itemInstancesCount,
          date: now,
          description: "إضافة أولية للمخزون",
        },
      ];
      newInventory = [newItem, ...inventory];
    } else {
      // Append newly added stock instances cleanly
      if (addQty > 0 && !newItem.isService) {
        const currentInstances = newItem.instances || [];
        const maxSerial =
          currentInstances.length > 0
            ? Math.max(...currentInstances.map((i) => i.serial))
            : 0;
        const newInstances: InventoryInstance[] = [];

        for (let i = 1; i <= addQty; i++) {
          const newSerial = maxSerial + i;
          newInstances.push({
            serial: newSerial,
            barcode: `${newItem.baseBarcodePrefix}-${newSerial}`,
            status: "available",
          });
        }

        newItem.instances = [...currentInstances, ...newInstances];
        newItem.movements = [
          ...(newItem.movements || []),
          {
            id: `${Date.now()}-${Math.random()}`,
            type: "purchase",
            quantity: addQty,
            date: now,
            description: `توريد إضافي (+${addQty})`,
          },
        ];
      }

      newInventory = inventory.map((i) =>
        i.id === newItem.id ? { ...i, ...newItem } : i,
      );
    }

    onSaveInventory(newInventory);
    setEditingItem({});
    setItemInstancesCount(1);
    setAddQty(0);
    setView("list");
  };

  const handleSaveItem = () => {
    if (!editingItem.name?.trim() || editingItem.sellingPrice === undefined || editingItem.sellingPrice === null || isNaN(editingItem.sellingPrice)) {
      showDialog({
        title: "بيانات ناقصة",
        message: "يرجى إدخال اسم المنتج وسعر البيع على الأقل.",
        variant: "info",
      });
      return;
    }

    const buyPrice = editingItem.purchasePrice || 0;
    if (
      settings.inventoryLowPriceGuard !== false &&
      buyPrice > 0 &&
      editingItem.sellingPrice < buyPrice
    ) {
      showDialog({
        title: "تحذير: سعر البيع أقل من التكلفة",
        message: `سعر البيع (${editingItem.sellingPrice} ج.م) أقل من تكلفة الشراء (${buyPrice} ج.م). هل تريد المتابعة وحفظ الصنف بخسارة؟`,
        variant: "danger",
        confirmText: "حفظ رغم ذلك",
        showCancel: true,
        onConfirm: () => commitSaveItem(),
      });
      return;
    }

    commitSaveItem();
  };

  const generateRandomBarcode = () => {
    const prefix = (settings.inventoryBarcodePrefix || "").trim();
    const existing = new Set(
      inventory
        .filter((i) => !i.isDeleted)
        .map((i) => i.baseBarcodePrefix.trim().toLowerCase()),
    );
    let randomCode = "";
    for (let attempt = 0; attempt < 25; attempt++) {
      const candidate = `${prefix}${Math.floor(
        10000000 + Math.random() * 90000000,
      ).toString()}`;
      if (!existing.has(candidate.toLowerCase())) {
        randomCode = candidate;
        break;
      }
    }
    if (!randomCode) {
      randomCode = `${prefix}${Date.now().toString().slice(-8)}`;
    }
    setEditingItem((prev) => ({ ...prev, baseBarcodePrefix: randomCode }));
    playClick();
  };

  const returnedOriginalIds = useMemo(
    () => getReturnedOriginalSaleIds(sales),
    [sales],
  );

  const handleReturnFullInvoice = () => {
    if (confirmModalState.type !== "sale" || !confirmModalState.id) return;
    const saleToRemove = sales.find((s) => s.id === confirmModalState.id);
    if (!saleToRemove) return;
    const result = executeFullSaleReturn({
      inventory,
      sales,
      sale: saleToRemove,
      activeShiftId: currentShift?.id,
    });
    if (!result) {
      setConfirmModalState({ isOpen: false, type: "sale", id: null });
      showDialog({
        title: "تم الاسترجاع مسبقاً",
        message: "هذه الفاتورة مسترجعة بالفعل ولا يمكن استرجاعها مرتين.",
        variant: "info",
      });
      return;
    }

    onTransaction?.(result.updatedInventory, result.updatedSales);
    if (selectedSaleForDetail?.id === saleToRemove.id) {
      const refreshedOriginal =
        result.updatedSales.find((s) => s.id === saleToRemove.id) || null;
      setSelectedSaleForDetail(refreshedOriginal);
    }
    setConfirmModalState({ isOpen: false, type: "sale", id: null });
    showDialog({
      title: "نجاح الاسترجاع",
      message: `تم إصدار إشعار مرتجع (#${result.creditMemo?.id.slice(-6) || ""}) وإعادة المنتجات للمخزون وتحديث الوردية.`,
      variant: "success",
    });
  };

  const handleSingleInstanceReturn = () => {
    if (
      confirmModalState.type !== "returnInstance" ||
      !confirmModalState.extraData
    )
      return;
    const { itemId, instance } = confirmModalState.extraData;
    const result = executeUnitReturn({
      inventory,
      sales,
      itemId,
      barcode: instance.barcode,
      activeShiftId: currentShift?.id,
    });

    onTransaction?.(result.updatedInventory, result.updatedSales);
    setConfirmModalState({ isOpen: false, type: "returnInstance", id: null });

    if (result.linkedSaleFound) {
      showDialog({
        title: "نجاح",
        message: "تم استرجاع القطعة، وإصدار إشعار المرتجع وتحديث المخزون والوردية بنجاح.",
        variant: "success",
      });
    } else {
      showDialog({
        title: "تنبيه",
        message:
          "تمت إعادة القطعة للمخزون، ولكن لم يتم العثور على الفاتورة المرتبطة لتعديلها.",
        variant: "info",
      });
    }
  };

  const handleReturnSaleItem = (sale: SalesRecord, itemIndex: number) => {
    if (sale.isReturn || returnedOriginalIds.has(sale.id)) return;
    const soldItem = sale.items[itemIndex];
    if (!soldItem) return;

    const returnedMap = getSaleReturnedQtyMap(sale.id, sales);
    const remainingUnitsBefore = sale.items.reduce(
      (sum, it) => sum + Math.max(0, it.quantity - (returnedMap.get(it.itemId) || 0)),
      0,
    );
    if (remainingUnitsBefore <= 1) {
      setConfirmModalState({
        isOpen: true,
        type: "sale",
        id: sale.id,
      });
      return;
    }

    const result = executeUnitReturn({
      inventory,
      sales,
      itemId: soldItem.itemId,
      sale,
      activeShiftId: currentShift?.id,
    });

    onTransaction?.(result.updatedInventory, result.updatedSales);
    const refreshedOriginal =
      result.updatedSales.find((s) => s.id === sale.id) || sale;
    setSelectedSaleForDetail(refreshedOriginal);
    playScanSuccess();
  };

  const handleShareSaleWhatsApp = (sale: SalesRecord) => {
    const shopName = settings.appName || "أندرو";
    const itemsLines = sale.items
      .map(
        (it) =>
          `• ${it.itemName}${it.quantity > 1 ? ` ×${it.quantity}` : ""} = ${(it.price * it.quantity).toFixed(2)} ج.م`,
      )
      .join("\n");
    const statusLine = sale.isReturn
      ? "⚠️ إشعار مرتجع مبيعات"
      : returnedOriginalIds.has(sale.id)
        ? "⚠️ فاتورة مسترجعة بالكامل"
        : "✅ فاتورة بيع";
    const msg = [
      `🧾 *${shopName}*`,
      `${statusLine} #${sale.id.slice(-6)}`,
      `📅 ${new Date(sale.date).toLocaleString("ar-EG")}`,
      `👤 العميل: ${sale.customerName || "عميل نقدي"}`,
      "",
      "*الأصناف:*",
      itemsLines,
      "",
      sale.discount > 0 ? `🏷️ الخصم: ${sale.discount.toFixed(2)} ج.م` : null,
      (sale.taxAmount || 0) > 0
        ? `📊 الضريبة (${sale.taxRateApplied || 0}%): ${(sale.taxAmount || 0).toFixed(2)} ج.م`
        : null,
      `💰 *الإجمالي الصافي: ${sale.netAmount.toFixed(2)} ج.م*`,
      settings.posReceiptFooter ? `\n${settings.posReceiptFooter}` : null,
    ]
      .filter(Boolean)
      .join("\n");

    let phone = String(sale.customerPhone || "").replace(/\D/g, "");
    if (phone.length === 11 && phone.startsWith("01")) phone = "2" + phone;
    else if (phone.length === 10 && phone.startsWith("1")) phone = "20" + phone;

    const isMobileDevice =
      typeof navigator !== "undefined" &&
      /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(
        navigator.userAgent,
      );
    const baseUrl = isMobileDevice
      ? "https://api.whatsapp.com/send"
      : "https://web.whatsapp.com/send";
    const url = phone
      ? `${baseUrl}?phone=${phone}&text=${encodeURIComponent(msg)}`
      : `${baseUrl}?text=${encodeURIComponent(msg)}`;
    void openExternalUrl(url);
  };

  const showTempStocktakingNotice = (msg: string) => {
    setStocktakingNotice(msg);
    setTimeout(() => {
      setStocktakingNotice((prev) => (prev === msg ? null : prev));
    }, 3000);
  };

  const handleStocktakingScan = (
    rawCode: string,
    opts?: { continuous?: boolean },
  ): QRScanFeedback => {
    const isContinuous = Boolean(opts?.continuous);
    const code = normalizeScannedBarcode(rawCode) || rawCode.trim();
    if (!code) return { status: "error", message: "باركود فارغ" };
    setStocktakingSearch("");

    const codeLower = code.toLowerCase();
    const matchedByInstance = inventory.find(
      (i) =>
        !i.isDeleted &&
        !i.isService &&
        i.instances.some((inst) => inst.barcode.trim().toLowerCase() === codeLower),
    );
    const matchedInstanceObj = matchedByInstance?.instances.find(
      (inst) => inst.barcode.trim().toLowerCase() === codeLower,
    );
    const item =
      matchedByInstance ||
      inventory.find(
        (i) =>
          !i.isDeleted &&
          !i.isService &&
          (i.baseBarcodePrefix.trim().toLowerCase() === codeLower ||
            i.name.trim().toLowerCase() === codeLower),
      );

    if (!item) {
      if (!isContinuous) playError();
      showTempStocktakingNotice(`لم يتم العثور على صنف بالباركود: ${code}`);
      return { status: "error", message: "صنف غير موجود" };
    }

    // Deduplicate specific serialized piece barcode scans if enabled
    const canonicalSerial = matchedInstanceObj?.barcode || code;
    if (
      matchedByInstance &&
      canonicalSerial.toLowerCase() !== item.baseBarcodePrefix.trim().toLowerCase() &&
      settings.stocktakingDedupSerials !== false
    ) {
      if (scannedSerials.has(canonicalSerial)) {
        if (!isContinuous) playError();
        showTempStocktakingNotice(`تم مسح القطعة (${canonicalSerial}) مسبقاً في هذا الجرد`);
        return { status: "duplicate", message: `تم جردها مسبقاً: ${item.name}` };
      }
      setScannedSerials((prev) => {
        const next = new Set(prev);
        next.add(canonicalSerial);
        return next;
      });
    }

    setStocktakingData((prev) => {
      const newMap = new Map(prev);
      const current = newMap.get(item.baseBarcodePrefix) || 0;
      newMap.set(item.baseBarcodePrefix, current + 1);
      return newMap;
    });
    if (!isContinuous) playScanSuccess();
    return { status: "ok", message: item.name };
  };

  const setStocktakingQtyDirect = (code: string, qty: number | null) => {
    setStocktakingData((prev) => {
      const newMap = new Map(prev);
      if (qty === null || isNaN(qty)) {
        newMap.delete(code);
      } else {
        newMap.set(code, Math.max(0, Math.floor(qty)));
      }
      return newMap;
    });
  };

  const updateStocktakingQty = (code: string, delta: number) => {
    setStocktakingData((prev) => {
      const newMap = new Map(prev);
      const hasValue = newMap.has(code);
      const current = hasValue ? (newMap.get(code) as number) : 0;
      const newVal = Math.max(0, current + delta);
      newMap.set(code, newVal);
      return newMap;
    });
  };

  const handlePrintAfterCheckout = () => {
    if (confirmModalState.extraData) {
      handlePrintInvoice(confirmModalState.extraData as SalesRecord);
    }
    setConfirmModalState({ isOpen: false, type: "checkoutPrint", id: null });
  };

  const handlePrintInvoice = async (sale: SalesRecord) => {
    try {
      const currentSettings = loadSettings();
      const htmlContent = await buildPosThermalReceiptHtml(
        sale,
        currentSettings,
      );
      const defaultThermalFormat =
        localStorage.getItem("andrew_default_paper_thermal") ||
        currentSettings?.defaultThermalPaperSize ||
        currentSettings?.defaultPaperSize ||
        "58mm";
      setSelectedItemForPrint(null);
      setPrintItemsBatch([]);
      setPrintContent(htmlContent);
      setPrintTitle(`فاتورة #${sale.id.slice(-4)}`);
      setPrintFormat(defaultThermalFormat);
      setShowPrintPreview(true);
    } catch (e) {
      console.error("Print invoice error", e);
      showDialog({
        title: "خطأ",
        message: settings?.skipPreviewForBarcodeAndThermal
          ? "حدث خطأ أثناء طباعة الفاتورة."
          : "حدث خطأ أثناء معاينة الفاتورة.",
        variant: "danger",
      });
    }
  };

  const handleEditKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter") {
      e.preventDefault();
      handleSaveItem();
    }
  };

  const handleScanResult = (
    result: string,
    meta?: { continuous?: boolean },
  ): QRScanFeedback | void => {
    let feedback: QRScanFeedback | undefined;
    if (view === "stocktaking") {
      feedback = handleStocktakingScan(result, meta);
    } else if (view === "pos") {
      feedback = processBarcode(result, meta);
    } else if (view === "edit") {
      setEditingItem((prev) => ({ ...prev, baseBarcodePrefix: result }));
    } else if (view === "list") {
      setSearch(result);
    }
    if (!meta?.continuous) {
      setShowScanner(false);
    }
    return feedback;
  };

  const commitStocktaking = (auditNote?: string) => {
    const cleanNote = (auditNote ?? stocktakingAuditNote).trim();
    if (
      settings.stocktakingRequireNoteOnVariance &&
      stocktakingStats.discrepancyItems > 0 &&
      !cleanNote
    ) {
      showDialog({
        title: "ملاحظة مطلوبة",
        message: "يرجى كتابة سبب أو ملاحظة الفروقات قبل اعتماد الجرد حسب إعدادات الكاشير.",
        variant: "info",
      });
      return;
    }

    const now = new Date().toISOString();
    const updatedInventory = [...inventory];
    let changesCount = 0;
    const processedItemIds = new Set<string>();

    stocktakingData.forEach((scannedQty, code) => {
      const itemIndex = updatedInventory.findIndex(
        (i) => !i.isDeleted && i.baseBarcodePrefix === code,
      );
      if (itemIndex > -1) {
        const item = updatedInventory[itemIndex];
        processedItemIds.add(item.id);
        const activeInstances = item.instances.filter(
          (i) => i.status === "available",
        );
        const systemQty = item.isService ? 0 : activeInstances.length;
        if (!item.isService && scannedQty !== systemQty) {
          const diff = scannedQty - systemQty;
          let newInstances = [...item.instances];
          const newMovements = [...(item.movements || [])];
          const noteSuffix = cleanNote ? ` — ${cleanNote}` : "";
          if (diff > 0) {
            const maxSerial =
              item.instances.length > 0
                ? Math.max(...item.instances.map((i) => i.serial))
                : 0;
            for (let k = 1; k <= diff; k++) {
              newInstances.push({
                serial: maxSerial + k,
                barcode: `${item.baseBarcodePrefix}-${maxSerial + k}`,
                status: "available",
              });
            }
            newMovements.push({
              id: `${Date.now()}-${Math.random()}`,
              type: "adjustment",
              quantity: diff,
              date: now,
              description: `تسوية جرد (زيادة +${diff})${noteSuffix}`,
            });
          } else {
            let remainingToRemove = Math.abs(diff);
            newInstances = newInstances.map((inst) => {
              if (inst.status === "available" && remainingToRemove > 0) {
                remainingToRemove--;
                return {
                  ...inst,
                  status: "sold" as const,
                  soldDate: now,
                  soldToOrderId: "STOCK-TAKING-ADJUSTMENT",
                };
              }
              return inst;
            });
            newMovements.push({
              id: `${Date.now()}-${Math.random()}`,
              type: "adjustment",
              quantity: diff,
              date: now,
              description: `تسوية جرد (عجز ${diff})${noteSuffix}`,
            });
          }
          updatedInventory[itemIndex] = {
            ...item,
            instances: newInstances,
            movements: newMovements,
            lastModified: now,
          };
          changesCount++;
        }
      }
    });

    if (settings.stocktakingUncountedAction === "zero") {
      const zeroNoteSuffix = cleanNote ? ` — ${cleanNote}` : "";
      for (let idx = 0; idx < updatedInventory.length; idx++) {
        const item = updatedInventory[idx];
        if (
          item.isDeleted ||
          item.isDisabled ||
          item.isService ||
          processedItemIds.has(item.id)
        ) {
          continue;
        }
        const availableCount = item.instances.filter(
          (i) => i.status === "available",
        ).length;
        if (availableCount > 0) {
          const zeroedInstances = item.instances.map((inst) =>
            inst.status === "available"
              ? {
                  ...inst,
                  status: "sold" as const,
                  soldDate: now,
                  soldToOrderId: "STOCK-TAKING-ZERO",
                }
              : inst,
          );
          updatedInventory[idx] = {
            ...item,
            instances: zeroedInstances,
            movements: [
              ...(item.movements || []),
              {
                id: `${Date.now()}-${Math.random()}`,
                type: "adjustment",
                quantity: -availableCount,
                date: now,
                description: `تصفير غير المجرود تلقائياً (-${availableCount})${zeroNoteSuffix}`,
              },
            ],
            lastModified: now,
          };
          changesCount++;
        }
      }
    }

    if (changesCount > 0) {
      onSaveInventory(updatedInventory);
      showDialog({
        title: "تم الاعتماد",
        message: `تم تحديث ${changesCount} صنف بنجاح بناءً على الجرد الفعلي.`,
        variant: "success",
      });
    } else {
      showDialog({
        title: "متطابق",
        message: "المخزون مطابق تماماً للجرد. لم يتم إجراء تغييرات.",
        variant: "success",
      });
    }
    setStocktakingData(new Map());
    setScannedSerials(new Set());
    setStocktakingAuditNote("");
    clearStocktakingDraft();
    setShowCommitStockModal(false);
    setConfirmModalState({ isOpen: false, type: "commitStock", id: null });
  };

  const handleResetStocktaking = () => {
    showDialog({
      title: "تصفير الجرد",
      message:
        "هل أنت متأكد من مسح جميع البيانات الممسوحة للجرد الحالي؟ لا يمكن التراجع.",
      variant: "danger",
      confirmText: "نعم، تصفير",
      onConfirm: () => {
        setStocktakingData(new Map());
        setScannedSerials(new Set());
        setStocktakingAuditNote("");
        clearStocktakingDraft();
        playClick();
      },
    });
  };

  const handlePrintStocktakingReport = () => {
    const varianceThreshold = settings.stocktakingVarianceWarningPct ?? 10;
    const reportRows = stocktakingStats.allRows.map((r) => {
      const diff = r.scannedQty === null ? 0 : r.scannedQty - r.systemQty;
      const variancePct =
        r.scannedQty === null
          ? 0
          : r.systemQty > 0
            ? (Math.abs(diff) / r.systemQty) * 100
            : diff !== 0
              ? 100
              : 0;
      return {
        code: r.code,
        itemName: r.itemName,
        category: r.category,
        systemQty: r.systemQty,
        scannedQty: r.scannedQty,
        diff,
        unitCost: r.unitCost,
        costVariance: r.scannedQty === null ? 0 : diff * r.unitCost,
        variancePct,
        highVariance:
          r.scannedQty !== null && diff !== 0 && variancePct >= varianceThreshold,
      };
    });
    const html = buildStocktakingReportHtml(
      reportRows,
      {
        totalItems: stocktakingStats.totalTrackable,
        countedItems: stocktakingStats.countedCount,
        matchedItems: stocktakingStats.matchedItems,
        excessItems: stocktakingStats.excessItems,
        deficitItems: stocktakingStats.deficitItems,
        uncountedItems: stocktakingStats.uncountedItems,
        netCostVariance: stocktakingStats.netCostVariance,
        auditNote: stocktakingAuditNote.trim() || undefined,
        varianceWarningPct: varianceThreshold,
      },
      settings,
    );
    setSelectedItemForPrint(null);
    setPrintItemsBatch([]);
    setPrintContent(html);
    setPrintTitle("تقرير جرد المخزون");
    setPrintFormat("A4");
    setShowPrintPreview(true);
  };

  const handleConvertToRemnant = (item: InventoryItem, _qty: number) => {
    showDialog({
      title: "تحويل لفضلة",
      message: `هل أنت متأكد من إخراج قطعة واحدة من "${item.name}" واعتبارها فضلة/استهلاك؟`,
      variant: "info",
      confirmText: "نعم، تحويل",
      showCancel: true,
      onConfirm: () => {
        const now = new Date().toISOString();
        const idx = inventory.findIndex((i) => i.id === item.id);
        if (idx > -1) {
          const targetItem = inventory[idx];
          const instance = targetItem.instances.find(
            (i) => i.status === "available",
          );
          if (instance) {
            const newInstances = targetItem.instances.map((i) =>
              i.barcode === instance.barcode
                ? {
                    ...i,
                    status: "sold" as const,
                    soldDate: now,
                    soldToOrderId: "REMNANT",
                  }
                : i,
            );
            const newMovements = [
              ...(targetItem.movements || []),
              {
                id: `${Date.now()}-${Math.random()}`,
                type: "scrap" as const,
                quantity: 1,
                date: now,
                description: `تحويل لفضلة (${instance.barcode})`,
              },
            ];
            const newInv = [...inventory];
            newInv[idx] = {
              ...targetItem,
              instances: newInstances,
              movements: newMovements,
              lastModified: now,
            };
            onSaveInventory(newInv);
            if (historyItem && historyItem.id === item.id) {
              setHistoryItem(newInv[idx]);
            }
            showDialog({
              title: "تم التحويل",
              message: "تم تسجيل القطعة كفضلة.",
              variant: "success",
            });
          } else {
            showDialog({
              title: "خطأ",
              message: "لا توجد قطع متاحة.",
              variant: "danger",
            });
          }
        }
      },
    });
  };

  const executeConfirmAction = () => {
    switch (confirmModalState.type) {
      case "item":
        handleDeleteItem();
        break;
      case "sale":
        handleReturnFullInvoice();
        break;
      case "cartItem":
        setCart(cart.filter((_, i) => i !== parseInt(confirmModalState.id!)));
        setConfirmModalState({ isOpen: false, type: "item", id: null });
        break;
      case "clearCart":
        setCart([]);
        setCustomerName("");
        setCustomerPhone("");
        setConfirmModalState({ isOpen: false, type: "item", id: null });
        break;
      case "checkoutPrint":
        handlePrintAfterCheckout();
        break;
      case "commitStock":
        commitStocktaking();
        break;
      case "returnInstance":
        handleSingleInstanceReturn();
        break;
    }
  };

  const filteredInventory = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = inventory.filter((i) => {
      if (i.isDeleted) return false;

      const matchesSearch =
        !q ||
        i.name.toLowerCase().includes(q) ||
        i.baseBarcodePrefix.toLowerCase().includes(q) ||
        (i.supplier || "").toLowerCase().includes(q) ||
        i.id.toLowerCase() === q ||
        i.instances.some((inst) => inst.barcode.toLowerCase().includes(q));
      if (!matchesSearch) return false;

      if (categoryFilter === "FAV" && !i.isFavorite) return false;
      const matchesCategory =
        categoryFilter === "ALL" ||
        categoryFilter === "FAV" ||
        categoryFilter === "TOP" ||
        i.category === categoryFilter;
      if (!matchesCategory) return false;

      if (supplierFilter !== "ALL" && (i.supplier || "") !== supplierFilter) {
        return false;
      }

      const available = i.instances.filter(
        (ins) => ins.status === "available",
      ).length;
      if (stockFilter === "FAV") return !!i.isFavorite;
      if (stockFilter === "OUT")
        return !i.isService && available <= 0 && !i.isDisabled;
      if (stockFilter === "BELOW_COST")
        return !i.isDisabled && (i.purchasePrice || 0) > 0 && i.sellingPrice < i.purchasePrice;
      if (stockFilter === "DISABLED") return !!i.isDisabled;

      return true;
    });

    if (inventorySort === "low_first") {
      return [...list].sort((a, b) => {
        const qa = a.isService
          ? 999999
          : a.instances.filter((i) => i.status === "available").length;
        const qb = b.isService
          ? 999999
          : b.instances.filter((i) => i.status === "available").length;
        return qa - qb;
      });
    }
    if (inventorySort === "high_value") {
      return [...list].sort((a, b) => {
        const va =
          a.sellingPrice *
          (a.isService
            ? 1
            : a.instances.filter((i) => i.status === "available").length);
        const vb =
          b.sellingPrice *
          (b.isService
            ? 1
            : b.instances.filter((i) => i.status === "available").length);
        return vb - va;
      });
    }
    if (inventorySort === "alpha") {
      return [...list].sort((a, b) => a.name.localeCompare(b.name, "ar"));
    }
    return list;
  }, [inventory, search, categoryFilter, supplierFilter, stockFilter, inventorySort]);

  const posAvailableInventory = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = inventory.filter((i) => {
      if (i.isDeleted || i.isDisabled) return false;

      const availableCount = i.isService
        ? 999
        : i.instances.filter((ins) => ins.status === "available").length;
      const matchesSearch =
        q.length > 0 &&
        (i.name.toLowerCase().includes(q) ||
          i.baseBarcodePrefix.toLowerCase().includes(q) ||
          (i.supplier || "").toLowerCase().includes(q) ||
          i.id.toLowerCase() === q ||
          i.instances.some((inst) => inst.barcode.toLowerCase().includes(q)));

      if (q.length > 0 && !matchesSearch) return false;

      if (categoryFilter === "FAV" && !i.isFavorite) return false;
      if (categoryFilter === "TOP" && (salesVelocityMap.get(i.id) || 0) <= 0)
        return false;
      if (
        categoryFilter !== "ALL" &&
        categoryFilter !== "FAV" &&
        categoryFilter !== "TOP" &&
        i.category !== categoryFilter
      )
        return false;

      if (matchesSearch) return true;
      if (availableCount > 0) return true;
      if (settings.posMode === "boutique") return true;
      if (!settings.preventNegativeStock) return true;

      return false;
    });

    if (categoryFilter === "TOP") {
      return [...list].sort(
        (a, b) => (salesVelocityMap.get(b.id) || 0) - (salesVelocityMap.get(a.id) || 0),
      );
    }

    // Favorites appear first in POS for faster access
    return [...list].sort((a, b) => {
      if (a.isFavorite && !b.isFavorite) return -1;
      if (!a.isFavorite && b.isFavorite) return 1;
      return (salesVelocityMap.get(b.id) || 0) - (salesVelocityMap.get(a.id) || 0);
    });
  }, [
    inventory,
    categoryFilter,
    search,
    settings.posMode,
    settings.preventNegativeStock,
    salesVelocityMap,
  ]);

  const filteredSales = useMemo(() => {
    const q = salesSearch.trim().toLowerCase();
    const now = new Date();
    const sevenDaysAgoMs = now.getTime() - 7 * 24 * 60 * 60 * 1000;

    return sales
      .filter((s) => {
        if (s.isDeleted) return false;

        const matchesSearch =
          !q ||
          (s.customerName || "").toLowerCase().includes(q) ||
          (s.customerPhone || "").toLowerCase().includes(q) ||
          s.id.toLowerCase().includes(q) ||
          (s.shiftId || "").toLowerCase().includes(q) ||
          s.items.some(
            (it) =>
              it.itemName.toLowerCase().includes(q) ||
              (it.barcode || "").toLowerCase().includes(q),
          );

        if (!matchesSearch) return false;

        if (salesPaymentFilter !== "all") {
          const hasPayment = (s.payments || []).some((p) => {
            if (salesPaymentFilter === "visa") {
              return p.method === "visa" || p.method === "card";
            }
            return p.method === salesPaymentFilter;
          });
          if (!hasPayment) return false;
        }

        if (salesStatusFilter === "active") {
          if (s.isReturn || returnedOriginalIds.has(s.id)) return false;
        } else if (salesStatusFilter === "returns") {
          if (!s.isReturn && !returnedOriginalIds.has(s.id)) return false;
        } else if (salesStatusFilter === "credit") {
          if (!(s.payments || []).some((p) => p.method === "credit"))
            return false;
        } else if (salesStatusFilter === "discounted") {
          if ((s.discount || 0) <= 0) return false;
        }

        if (salesDateFilter === "ALL") return true;

        const saleDate = new Date(s.date);
        if (salesDateFilter === "TODAY") {
          return saleDate.toDateString() === now.toDateString();
        }
        if (salesDateFilter === "WEEK") {
          return saleDate.getTime() >= sevenDaysAgoMs;
        }
        if (salesDateFilter === "MONTH") {
          return (
            saleDate.getMonth() === now.getMonth() &&
            saleDate.getFullYear() === now.getFullYear()
          );
        }
        return true;
      })
      .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
  }, [
    sales,
    salesSearch,
    salesDateFilter,
    salesPaymentFilter,
    salesStatusFilter,
    returnedOriginalIds,
  ]);

  const salesSummaryStats = useMemo(() => {
    let totalRevenue = 0;
    let totalProfit = 0;
    let returnsCount = 0;
    let returnsValue = 0;
    filteredSales.forEach((s) => {
      const cost =
        s.totalCost ??
        s.items.reduce(
          (sum, i) => sum + (i.purchasePrice || 0) * i.quantity,
          0,
        );
      if (s.isReturn) {
        returnsCount++;
        const retVal = Math.abs(s.netAmount || 0);
        returnsValue += retVal;
        totalRevenue -= retVal;
        const retProfit = s.profit !== undefined ? s.profit : retVal - cost;
        totalProfit -= Math.abs(retProfit);
      } else {
        totalRevenue += s.netAmount || 0;
        totalProfit +=
          s.profit !== undefined ? s.profit : (s.netAmount || 0) - cost;
      }
    });
    return {
      count: filteredSales.length,
      totalRevenue: Math.round(totalRevenue * 100) / 100,
      totalProfit: Math.round(totalProfit * 100) / 100,
      returnsCount,
      returnsValue: Math.round(returnsValue * 100) / 100,
    };
  }, [filteredSales]);

  // Accurate inventory financial KPIs (available stock only!)
  const inventoryStats = useMemo(() => {
    let costValue = 0;
    let retailValue = 0;
    let totalUnits = 0;
    let outOfStockCount = 0;
    let activeCount = 0;

    inventory.forEach((item) => {
      if (item.isDeleted) return;
      activeCount++;
      if (item.isService) return;
      const available = item.instances.filter(
        (ins) => ins.status === "available",
      ).length;
      costValue += (item.purchasePrice || 0) * available;
      retailValue += (item.sellingPrice || 0) * available;
      totalUnits += available;
      if (!item.isDisabled && available <= 0) {
        outOfStockCount++;
      }
    });

    return {
      activeCount,
      costValue,
      retailValue,
      expectedProfit: retailValue - costValue,
      totalUnits,
      outOfStockCount,
    };
  }, [inventory]);

  const stocktakingStats = useMemo(() => {
    const trackableItems = inventory.filter(
      (i) => !i.isDeleted && !i.isService && !i.isDisabled,
    );
    const allRows: StocktakingItem[] = [];
    let totalScannedUnits = 0;
    let countedCount = 0;
    let matchedItems = 0;
    let excessItems = 0;
    let deficitItems = 0;
    let uncountedItems = 0;
    let criticalVarianceCount = 0;
    let netCostVariance = 0;
    const varianceWarningPct = settings.stocktakingVarianceWarningPct ?? 10;

    trackableItems.forEach((item) => {
      const code = item.baseBarcodePrefix;
      const systemQty = item.instances.filter(
        (i) => i.status === "available",
      ).length;
      const hasScanned = stocktakingData.has(code);
      const scannedQty = hasScanned ? (stocktakingData.get(code) as number) : null;

      let status: StocktakingItem["status"] = "uncounted";
      if (scannedQty !== null) {
        countedCount++;
        totalScannedUnits += scannedQty;
        const diff = scannedQty - systemQty;
        netCostVariance += diff * (item.purchasePrice || 0);
        if (diff === 0) {
          status = "exact";
          matchedItems++;
        } else {
          const pct =
            systemQty > 0 ? (Math.abs(diff) / systemQty) * 100 : 100;
          if (pct >= varianceWarningPct) {
            criticalVarianceCount++;
          }
          if (diff > 0) {
            status = "excess";
            excessItems++;
          } else {
            status = "deficit";
            deficitItems++;
          }
        }
      } else {
        uncountedItems++;
      }

      if (stocktakingShowAll || scannedQty !== null) {
        allRows.push({
          itemId: item.id,
          code,
          itemName: item.name,
          category:
            CATEGORIES.find((c) => c.id === item.category)?.label || "عام",
          unitCost: item.purchasePrice || 0,
          systemQty,
          scannedQty,
          status,
        });
      }
    });

    const q = stocktakingSearch.trim().toLowerCase();
    const filteredList = allRows.filter((row) => {
      if (stocktakingCategory !== "ALL") {
        const srcItem = inventory.find((it) => it.id === row.itemId);
        if ((srcItem?.category || "general") !== stocktakingCategory) {
          return false;
        }
      }
      if (
        q &&
        !row.itemName.toLowerCase().includes(q) &&
        !row.code.toLowerCase().includes(q)
      ) {
        return false;
      }
      if (stocktakingFilter === "uncounted") return row.status === "uncounted";
      if (stocktakingFilter === "exact") return row.status === "exact";
      if (stocktakingFilter === "excess") return row.status === "excess";
      if (stocktakingFilter === "deficit") return row.status === "deficit";
      if (stocktakingFilter === "discrepancies")
        return row.status === "excess" || row.status === "deficit";
      return true;
    });

    return {
      allRows,
      itemsList: filteredList,
      totalTrackable: trackableItems.length,
      countedCount,
      totalScanned: totalScannedUnits,
      matchedItems,
      excessItems,
      deficitItems,
      discrepancyItems: excessItems + deficitItems,
      criticalVarianceCount,
      uncountedItems,
      netCostVariance: Math.round(netCostVariance * 100) / 100,
    };
  }, [
    stocktakingData,
    inventory,
    stocktakingShowAll,
    stocktakingCategory,
    stocktakingFilter,
    stocktakingSearch,
    settings.stocktakingVarianceWarningPct,
  ]);

  if (!isOpen) return null;

  return (
    <div
      className={`fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-[80] animate-fade-in ${isRestrictedView && view === "pos" ? "p-0" : "md:p-6"}`}
    >
      <div
        className={`bg-white dark:bg-slate-900 w-full h-full shadow-2xl overflow-hidden flex flex-col relative ${isRestrictedView && view === "pos" ? "rounded-none max-w-full" : "md:rounded-3xl md:max-w-7xl"}`}
      >
        <div
          className={`bg-slate-900 p-4 pt-[calc(1rem+env(safe-area-inset-top))] md:pt-4 justify-between items-center text-white shrink-0 gap-4 md:gap-0 shadow-md z-20 ${view === "stocktaking" || view === "edit" ? "hidden" : view !== "list" ? "hidden md:flex" : "flex flex-col md:flex-row"}`}
        >
          <div className="flex items-center gap-3 w-full md:w-auto">
            {!isRestrictedView && view !== "list" && (
              <button
                onClick={() =>
                  initialView === view ? onClose() : setView("list")
                }
                className="hover:bg-white/10 p-2 rounded-full transition text-slate-300 hover:text-white"
              >
                <ArrowRight size={22} />
              </button>
            )}
            <div className="p-2 bg-slate-800 rounded-xl text-amber-500">
              {view === "pos" ? <ShoppingCart size={24} /> : <Box size={24} />}
            </div>
            <div className="flex-1 md:flex-none">
              <h2 className="font-bold text-lg tracking-tight">
                {view === "pos"
                  ? "نقطة البيع (POS)"
                  : view === "sales"
                    ? "سجل العمليات"
                    : view === "history"
                      ? "تاريخ الصنف"
                      : "المخزن الرئيسي"}
              </h2>
              {view === "list" && (
                <p className="text-[11px] text-slate-400 hidden md:block">
                  {inventoryStats.activeCount} صنف • {inventoryStats.totalUnits} قطعة
                  {!settings.enablePrivacyMode
                    ? ` • التكلفة: ${inventoryStats.costValue.toLocaleString()} ج.م`
                    : ""}
                </p>
              )}
            </div>
            <button
              onClick={onClose}
              className="md:hidden hover:bg-white/10 p-2 rounded-full transition text-slate-300 hover:text-white"
            >
              <X size={24} />
            </button>
          </div>

          <div className="flex items-center gap-2 w-full md:w-auto justify-center md:justify-end">
            {!isRestrictedView && (
              <div className="bg-slate-800 p-1 rounded-xl flex w-full md:w-auto">
                <button
                  onClick={() => {
                    playClick();
                    hapticImpactLight();
                    setView("pos");
                  }}
                  className={`flex-1 md:flex-none px-4 py-2 rounded-lg text-xs font-bold transition flex items-center justify-center gap-2 ${view === "pos" ? "bg-amber-500 text-white shadow-md" : "text-slate-400 hover:text-white"}`}
                >
                  <ShoppingCart size={16} /> بيع
                </button>
                <button
                  onClick={() => {
                    playClick();
                    hapticImpactLight();
                    setView("list");
                  }}
                  className={`flex-1 md:flex-none px-4 py-2 rounded-lg text-xs font-bold transition flex items-center justify-center gap-2 ${view === "list" ? "bg-amber-500 text-white shadow-md" : "text-slate-400 hover:text-white"}`}
                >
                  <Box size={16} /> مخزن
                </button>
                <button
                  onClick={() => {
                    playClick();
                    hapticImpactLight();
                    setView("sales");
                  }}
                  className={`flex-1 md:flex-none px-4 py-2 rounded-lg text-xs font-bold transition flex items-center justify-center gap-2 ${view === "sales" ? "bg-amber-500 text-white shadow-md" : "text-slate-400 hover:text-white"}`}
                >
                  <History size={16} /> سجل
                </button>
              </div>
            )}
            <button
              onClick={onClose}
              className="hidden md:block hover:bg-white/10 p-2 rounded-full transition text-slate-300 hover:text-white"
            >
              <X size={24} />
            </button>
          </div>
        </div>

        <div
          onTouchStart={inventorySwipeHandlers.onTouchStart}
          onTouchMove={inventorySwipeHandlers.onTouchMove}
          onTouchEnd={inventorySwipeHandlers.onTouchEnd}
          className="flex-1 overflow-hidden flex flex-col md:flex-row bg-slate-50 dark:bg-slate-950 relative touch-pan-y"
        >
          {view === "list" && (
            <div className="flex-1 flex flex-col h-full overflow-hidden animate-fade-in">
              <div className="p-4 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 shrink-0">
                {/* Inventory KPI Strip */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mb-3 tabular-nums">
                  <div className="bg-slate-50 dark:bg-slate-800/70 border border-slate-200/70 dark:border-slate-700/70 rounded-xl px-3 py-2 flex items-center justify-between">
                    <div>
                      <div className="text-[10px] font-bold text-slate-400">الأصناف / القطع</div>
                      <div className="text-sm font-black text-slate-800 dark:text-white">
                        {inventoryStats.activeCount} <span className="text-xs font-bold text-slate-400">({inventoryStats.totalUnits})</span>
                      </div>
                    </div>
                    <Box size={18} className="text-amber-500 opacity-80" />
                  </div>
                  <div className="bg-slate-50 dark:bg-slate-800/70 border border-slate-200/70 dark:border-slate-700/70 rounded-xl px-3 py-2 flex items-center justify-between">
                    <div>
                      <div className="text-[10px] font-bold text-slate-400">قيمة المخزون (تكلفة)</div>
                      <div className="text-sm font-black text-slate-800 dark:text-white">
                        {settings.enablePrivacyMode ? "••••" : `${inventoryStats.costValue.toLocaleString()} ج.م`}
                      </div>
                    </div>
                    <Wallet size={18} className="text-blue-500 opacity-80" />
                  </div>
                  <div className="bg-emerald-50/70 dark:bg-emerald-950/20 border border-emerald-200/70 dark:border-emerald-900/40 rounded-xl px-3 py-2 flex items-center justify-between">
                    <div>
                      <div className="text-[10px] font-bold text-emerald-700 dark:text-emerald-400">الربح المتوقع</div>
                      <div className="text-sm font-black text-emerald-700 dark:text-emerald-300">
                        {settings.enablePrivacyMode ? "••••" : `${inventoryStats.expectedProfit.toLocaleString()} ج.م`}
                      </div>
                    </div>
                    <TrendingUp size={18} className="text-emerald-500 opacity-80" />
                  </div>
                  <div className="bg-red-50/70 dark:bg-red-950/20 border border-red-200/70 dark:border-red-900/40 rounded-xl px-3 py-2 flex items-center justify-between">
                    <div>
                      <div className="text-[10px] font-bold text-red-600 dark:text-red-400">نفد من المخزون</div>
                      <div className="text-sm font-black text-red-600 dark:text-red-300">
                        {inventoryStats.outOfStockCount}
                      </div>
                    </div>
                    <AlertCircle size={18} className="text-red-500 opacity-80" />
                  </div>
                </div>

                <div className="flex flex-col md:flex-row gap-3 items-center justify-between mb-3">
                  <div className="flex w-full md:flex-1 gap-2">
                    <div className="relative flex-1 group">
                      <Search
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 group-focus-within:text-amber-500 transition-colors"
                        size={20}
                      />
                      <input
                        type="text"
                        placeholder="بحث (اسم، باركود، مورد)..."
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") e.preventDefault();
                        }}
                        className="w-full pr-10 pl-4 py-2.5 bg-slate-100 dark:bg-slate-800 rounded-xl border-none outline-none focus:ring-2 focus:ring-amber-500 font-bold transition-all text-slate-800 dark:text-white"
                      />
                    </div>
                    <button
                      onClick={() => {
                        playClick();
                        hapticImpactLight();
                        setShowScanner(true);
                      }}
                      className="p-2.5 bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 rounded-xl hover:bg-slate-200 dark:hover:bg-slate-700 transition"
                      title="مسح بالكاميرا"
                    >
                      <Scan size={20} />
                    </button>
                    <div className="relative flex items-center bg-slate-100 dark:bg-slate-800 rounded-xl px-2.5 border border-transparent focus-within:border-amber-500">
                      <ArrowUpDown size={15} className="text-slate-400 ml-1 shrink-0" />
                      <select
                        value={inventorySort}
                        onChange={(e) => setInventorySort(e.target.value as any)}
                        className="bg-transparent py-2.5 text-xs font-bold text-slate-700 dark:text-slate-200 outline-none cursor-pointer"
                        title="ترتيب الأصناف"
                      >
                        <option value="default">الافتراضي</option>
                        <option value="low_first">الأقل كمية أولاً</option>
                        <option value="high_value">الأعلى قيمة</option>
                        <option value="alpha">أبجدي (أ - ي)</option>
                      </select>
                    </div>
                  </div>

                  <div className="flex gap-2 w-full md:w-auto flex-wrap">
                    <button
                      onClick={() => {
                        playClick();
                        hapticImpactLight();
                        setIsBulkPrintMode((prev) => {
                          if (prev) setSelectedBulkIds([]);
                          return !prev;
                        });
                      }}
                      className={`flex-1 md:flex-none flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-xl text-sm font-bold transition whitespace-nowrap border shadow-sm active:scale-95 ${isBulkPrintMode ? "bg-indigo-600 text-white border-indigo-600 shadow-indigo-500/20" : "bg-indigo-50 dark:bg-indigo-900/20 text-indigo-700 dark:text-indigo-300 border-indigo-100 dark:border-indigo-900/30 hover:bg-indigo-100"}`}
                      title="تحديد مجموعة أصناف لطباعة ملصقاتها دفعة واحدة"
                    >
                      <Printer size={18} />
                      <span className="hidden sm:inline">طباعة مجموعة</span>
                    </button>
                    <button
                      onClick={() => {
                        playClick();
                        hapticImpactLight();
                        setView("stocktaking");
                      }}
                      className="flex-1 md:flex-none flex items-center justify-center gap-2 px-4 py-2.5 bg-amber-50 dark:bg-amber-900/20 text-amber-700 dark:text-amber-400 rounded-xl text-sm font-bold hover:bg-amber-100 transition whitespace-nowrap border border-amber-100 dark:border-amber-900/10 shadow-sm"
                    >
                      <ClipboardList size={18} />{" "}
                      <span className="hidden sm:inline">جرد</span>
                    </button>
                    <button
                      onClick={() => {
                        playClick();
                        hapticImpactLight();
                        setEditingItem({
                          name: "",
                          category: "general",
                          baseBarcodePrefix: "",
                          purchasePrice: 0,
                          sellingPrice: 0,
                          minStockLevel: Math.max(1, settings.lowStockThreshold ?? 5),
                          supplier: "",
                          instances: [],
                          isService: false,
                          isFavorite: false,
                          movements: [],
                        });
                        setItemInstancesCount(1);
                        setAddQty(0);
                        setView("edit");
                      }}
                      className="flex-1 md:flex-none flex items-center justify-center gap-2 px-6 py-2.5 bg-amber-500 hover:bg-amber-600 text-white rounded-xl text-sm font-bold shadow-lg shadow-amber-500/20 transition whitespace-nowrap active:scale-95"
                    >
                      <Plus size={18} />{" "}
                      <span className="hidden sm:inline">إضافة صنف</span>
                    </button>
                  </div>
                </div>

                {isBulkPrintMode && (
                  <div className="mb-3 p-3 rounded-2xl bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800/60 flex flex-wrap items-center justify-between gap-2 animate-fade-in">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-xs font-black text-indigo-800 dark:text-indigo-200 bg-white dark:bg-slate-800 px-2.5 py-1 rounded-lg border border-indigo-200/60 dark:border-indigo-700">
                        المحدد: {selectedBulkIds.length}
                      </span>
                      <button
                        onClick={() => {
                          playClick();
                          const visibleIds = filteredInventory.map((i) => i.id);
                          const allSelected =
                            visibleIds.length > 0 &&
                            visibleIds.every((id) => selectedBulkIds.includes(id));
                          setSelectedBulkIds(allSelected ? [] : visibleIds);
                        }}
                        className="px-3 py-1.5 rounded-lg text-xs font-bold bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 hover:bg-slate-100"
                      >
                        {filteredInventory.length > 0 &&
                        filteredInventory.every((i) => selectedBulkIds.includes(i.id))
                          ? "إلغاء تحديد الكل"
                          : "تحديد الكل"}
                      </button>
                      <div className="flex bg-white dark:bg-slate-800 p-0.5 rounded-lg border border-slate-200 dark:border-slate-700 text-[11px] font-bold">
                        <button
                          onClick={() => setBulkQtyMode("single")}
                          className={`px-2.5 py-1 rounded-md transition ${bulkQtyMode === "single" ? "bg-indigo-600 text-white" : "text-slate-500 dark:text-slate-400"}`}
                        >
                          ملصق لكل صنف
                        </button>
                        <button
                          onClick={() => setBulkQtyMode("available")}
                          className={`px-2.5 py-1 rounded-md transition ${bulkQtyMode === "available" ? "bg-indigo-600 text-white" : "text-slate-500 dark:text-slate-400"}`}
                        >
                          حسب الكمية
                        </button>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        onClick={() => {
                          setIsBulkPrintMode(false);
                          setSelectedBulkIds([]);
                        }}
                        className="px-3 py-1.5 rounded-xl text-xs font-bold text-slate-600 dark:text-slate-300 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
                      >
                        إلغاء
                      </button>
                      <button
                        onClick={handleBulkPrintClick}
                        disabled={selectedBulkIds.length === 0}
                        className="flex items-center gap-1.5 px-4 py-1.5 rounded-xl text-xs font-black bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white shadow-md shadow-indigo-500/20 transition"
                      >
                        <Printer size={15} />
                        معاينة وطباعة ({selectedBulkIds.length})
                      </button>
                    </div>
                  </div>
                )}

                <SwipeableFilterStrip className="gap-2 pb-1 border-b border-slate-100 dark:border-slate-800/50 mb-2">
                  <button
                    onClick={() => {
                      playClick();
                      hapticImpactLight();
                      setStockFilter("ALL");
                    }}
                    className={`shrink-0 px-4 py-2 rounded-xl text-xs font-black whitespace-nowrap transition-all ${stockFilter === "ALL" ? "bg-slate-800 text-white shadow-md" : "text-slate-400 hover:text-slate-600"}`}
                  >
                    الكل ({inventoryStats.activeCount})
                  </button>
                  <button
                    onClick={() => {
                      playClick();
                      hapticImpactLight();
                      setStockFilter("FAV");
                    }}
                    className={`shrink-0 px-4 py-2 rounded-xl text-xs font-black whitespace-nowrap transition-all border flex items-center gap-1 ${stockFilter === "FAV" ? "bg-amber-500 text-white border-amber-600 shadow-md" : "bg-white dark:bg-slate-800 text-amber-600 border-amber-100 dark:border-amber-900/30"}`}
                  >
                    <Star size={12} className={stockFilter === "FAV" ? "fill-white" : "fill-amber-400"} />
                    المفضلة ({inventory.filter((i) => !i.isDeleted && i.isFavorite).length})
                  </button>
                  <button
                    onClick={() => {
                      playClick();
                      hapticImpactLight();
                      setStockFilter("OUT");
                    }}
                    className={`shrink-0 px-4 py-2 rounded-xl text-xs font-black whitespace-nowrap transition-all border ${stockFilter === "OUT" ? "bg-slate-900 text-white border-slate-950 shadow-md" : "bg-white dark:bg-slate-800 text-slate-500 border-slate-200 dark:border-slate-700"}`}
                  >
                    نفد ({inventoryStats.outOfStockCount})
                  </button>
                  <button
                    onClick={() => {
                      playClick();
                      hapticImpactLight();
                      setStockFilter("BELOW_COST");
                    }}
                    className={`shrink-0 px-4 py-2 rounded-xl text-xs font-black whitespace-nowrap transition-all border ${stockFilter === "BELOW_COST" ? "bg-rose-600 text-white border-rose-700 shadow-md" : "bg-white dark:bg-slate-800 text-rose-600 border-rose-100 dark:border-rose-900/30"}`}
                  >
                    أقل من التكلفة ({inventory.filter((i) => !i.isDeleted && !i.isDisabled && (i.purchasePrice || 0) > 0 && i.sellingPrice < i.purchasePrice).length})
                  </button>
                  <button
                    onClick={() => {
                      playClick();
                      hapticImpactLight();
                      setStockFilter("DISABLED");
                    }}
                    className={`shrink-0 px-4 py-2 rounded-xl text-xs font-black whitespace-nowrap transition-all border ${stockFilter === "DISABLED" ? "bg-slate-600 text-white border-slate-700 shadow-md" : "bg-white dark:bg-slate-800 text-slate-400 border-slate-200 dark:border-slate-700"}`}
                  >
                    معطل ({inventory.filter((i) => !i.isDeleted && i.isDisabled).length})
                  </button>
                </SwipeableFilterStrip>

                <SwipeableFilterStrip className="gap-2 pb-1">
                  <button
                    onClick={() => {
                      playClick();
                      hapticImpactLight();
                      setCategoryFilter("ALL");
                    }}
                    className={`shrink-0 px-4 py-2 rounded-xl text-sm font-bold whitespace-nowrap transition active:scale-95 ${categoryFilter === "ALL" ? "bg-amber-500 text-white shadow-lg" : "bg-slate-100 dark:bg-slate-800 text-slate-500 hover:bg-slate-200"}`}
                  >
                    الكل
                  </button>
                  {CATEGORIES.map((c) => (
                    <button
                      key={c.id}
                      onClick={() => {
                        playClick();
                        hapticImpactLight();
                        setCategoryFilter(c.id);
                      }}
                      className={`shrink-0 px-4 py-2 rounded-xl text-sm font-bold whitespace-nowrap transition active:scale-95 ${categoryFilter === c.id ? "bg-amber-500 text-white shadow-lg" : "bg-slate-100 dark:bg-slate-800 text-slate-500 hover:bg-slate-200"}`}
                    >
                      {c.label}
                    </button>
                  ))}
                  {uniqueSuppliers.length > 0 && (
                    <div className="w-px h-6 bg-slate-200 dark:bg-slate-700 shrink-0 mx-1" />
                  )}
                  {uniqueSuppliers.map((sup) => (
                    <button
                      key={sup}
                      onClick={() => {
                        playClick();
                        hapticImpactLight();
                        setSupplierFilter((prev) => (prev === sup ? "ALL" : sup));
                      }}
                      className={`shrink-0 px-3 py-2 rounded-xl text-xs font-bold whitespace-nowrap transition flex items-center gap-1 border ${supplierFilter === sup ? "bg-indigo-600 text-white border-indigo-600 shadow-md" : "bg-slate-50 dark:bg-slate-800/80 text-slate-500 border-slate-200 dark:border-slate-700"}`}
                    >
                      <Truck size={12} /> {sup}
                    </button>
                  ))}
                </SwipeableFilterStrip>
              </div>

              <div className="flex-1 overflow-y-auto p-4 custom-scrollbar">
                {filteredInventory.length === 0 ? (
                  <div className="flex flex-col items-center justify-center h-full text-slate-400 dark:text-slate-600 pb-20 animate-fade-in">
                    <div className="w-24 h-24 bg-slate-200 dark:bg-slate-800 rounded-full flex items-center justify-center mb-6 shadow-inner">
                      <Box size={48} className="opacity-40" strokeWidth={1.5} />
                    </div>
                    <h3 className="font-bold text-lg mb-2 text-slate-500 dark:text-slate-400">
                      {search ? "لا توجد نتائج" : "المخزن فارغ"}
                    </h3>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4 pb-20">
                    {filteredInventory.map((item) => {
                      const availableCount = item.instances.filter(
                        (i) => i.status === "available",
                      ).length;
                      const isOutOfStock =
                        !item.isDisabled &&
                        !item.isService &&
                        availableCount <= 0;

                      const unitProfit = (item.sellingPrice || 0) - (item.purchasePrice || 0);
                      const unitMarginPct =
                        (item.sellingPrice || 0) > 0
                          ? Math.round((unitProfit / item.sellingPrice) * 100)
                          : 0;
                      const isBulkSelected =
                        isBulkPrintMode && selectedBulkIds.includes(item.id);

                      return (
                        <div
                          key={item.id}
                          onClick={
                            isBulkPrintMode
                              ? () => toggleBulkItemSelection(item.id)
                              : undefined
                          }
                          className={`bg-white dark:bg-slate-800 p-4 rounded-2xl border transition group relative overflow-hidden flex flex-col justify-between min-h-[140px] ${
                            isBulkPrintMode ? "cursor-pointer" : ""
                          } ${
                            isBulkSelected
                              ? "border-indigo-500 ring-2 ring-indigo-500/30 shadow-md"
                              : item.isDisabled
                                ? "opacity-60 grayscale border-slate-200 dark:border-slate-700"
                                : isOutOfStock
                                  ? "border-red-200 dark:border-red-900/50 shadow-red-100/50"
                                  : "border-slate-100 dark:border-slate-800 shadow-sm hover:shadow-md"
                          }`}
                        >
                          {isOutOfStock && (
                            <div className="absolute top-0 left-0 w-1.5 h-full bg-red-500"></div>
                          )}
                          {item.isDisabled && (
                            <div className="absolute top-0 left-0 w-1.5 h-full bg-slate-400"></div>
                          )}

                          <div className="flex justify-between items-start mb-3 pl-2">
                            <div>
                              <div className="flex items-center flex-wrap gap-1.5 mb-1">
                                <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider bg-slate-50 dark:bg-slate-700/50 px-2 py-0.5 rounded-md">
                                  {
                                    CATEGORIES.find(
                                      (c) => c.id === item.category,
                                    )?.label
                                  }
                                </span>
                                {item.isService && (
                                  <span className="text-[10px] font-bold text-blue-500 bg-blue-50 dark:bg-blue-900/20 px-2 py-0.5 rounded-md flex items-center gap-1">
                                    <Sparkles size={8} />{" "}
                                    خدمة
                                  </span>
                                )}
                                {item.isDisabled && (
                                  <span className="text-[10px] font-bold text-slate-500 bg-slate-100 dark:bg-slate-800 px-2 py-0.5 rounded-md flex items-center gap-1">
                                    معطل
                                  </span>
                                )}
                              </div>
                              <h3
                                className="font-bold text-slate-800 dark:text-white text-base line-clamp-1 group-hover:text-amber-600 transition-colors"
                                title={item.name}
                              >
                                {item.name}
                              </h3>
                            </div>
                            {isBulkPrintMode ? (
                              <div
                                className={`w-6 h-6 rounded-lg border-2 flex items-center justify-center shrink-0 transition ${isBulkSelected ? "bg-indigo-600 border-indigo-600 text-white" : "border-slate-300 dark:border-slate-600 bg-slate-50 dark:bg-slate-900"}`}
                              >
                                {isBulkSelected && <Check size={14} />}
                              </div>
                            ) : (
                              <div className="flex gap-1">
                                <button
                                  onClick={() => toggleItemFavorite(item)}
                                  className={`p-1.5 rounded-lg transition ${item.isFavorite ? "text-amber-500 bg-amber-50 dark:bg-amber-900/20" : "text-slate-300 hover:text-amber-500 hover:bg-slate-100 dark:hover:bg-slate-700"}`}
                                  title={item.isFavorite ? "إزالة من المفضلة" : "تثبيت في المفضلة"}
                                >
                                  <Star size={17} className={item.isFavorite ? "fill-amber-500" : ""} />
                                </button>
                                <button
                                  onClick={() => toggleItemStatus(item)}
                                  className={`p-1.5 rounded-lg transition ${item.isDisabled ? "text-amber-500 bg-amber-50 dark:bg-amber-900/20" : "text-slate-300 hover:text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-700"}`}
                                  title={
                                    item.isDisabled ? "تفعيل" : "إيقاف الصنف"
                                  }
                                >
                                  {item.isDisabled ? (
                                    <Eye size={17} />
                                  ) : (
                                    <EyeOff size={17} />
                                  )}
                                </button>
                                <button
                                  onClick={() => {
                                    playClick();
                                    hapticImpactLight();
                                    setHistoryItem(item);
                                    setView("history");
                                  }}
                                  className="text-slate-300 hover:text-blue-500 transition p-1.5 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-lg"
                                  title="سجل الحركات"
                                >
                                  <History size={17} />
                                </button>
                              </div>
                            )}
                          </div>

                          <div className="flex justify-between items-end mt-auto mb-2 tabular-nums">
                            <div>
                              <div className="text-xs text-slate-400 mb-0.5">
                                سعر البيع
                              </div>
                              <div className="font-black text-amber-600 text-lg flex items-baseline gap-1">
                                {item.sellingPrice}{" "}
                                <span className="text-[10px] font-normal text-slate-400">
                                  ج.م
                                </span>
                              </div>
                              {settings.inventoryShowCostInList !== false &&
                                !settings.enablePrivacyMode &&
                                (item.purchasePrice || 0) > 0 && (
                                  <div className="text-[10px] font-bold text-slate-500 dark:text-slate-400 mt-0.5">
                                    تكلفة: {item.purchasePrice} •{" "}
                                    <span className={unitProfit < 0 ? "text-rose-600" : "text-emerald-600 dark:text-emerald-400"}>
                                      ربح: {unitMarginPct}%
                                    </span>
                                  </div>
                                )}
                            </div>
                            <div className="text-right">
                              <div className="text-xs text-slate-400 mb-0.5">
                                الكمية {item.baseBarcodePrefix ? `• ${item.baseBarcodePrefix}` : ""}
                              </div>
                              <div
                                className={`font-bold text-lg ${item.isDisabled ? "text-slate-400" : item.isService ? "text-blue-500" : isOutOfStock ? "text-red-500" : "text-slate-700 dark:text-slate-200"}`}
                              >
                                {item.isService ? "∞" : availableCount}
                              </div>
                            </div>
                          </div>

                          {!isBulkPrintMode && (
                            <div className="pt-2 border-t border-slate-100 dark:border-slate-700/70 flex justify-between items-center gap-1">
                              <button
                                onClick={() => {
                                  playClick();
                                  hapticImpactLight();
                                  handlePrintClick(item);
                                }}
                                className="p-1.5 text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-700 rounded-lg transition active:scale-90"
                                title={settings?.skipPreviewForBarcodeAndThermal ? "الطباعة" : "معاينة وطباعة باركود"}
                              >
                                <Printer size={17} />
                              </button>
                              {!item.isService && (
                                <button
                                  onClick={() => {
                                    playClick();
                                    hapticImpactLight();
                                    setQuickAdjustItem(item);
                                    setQuickAdjustMode("add");
                                    setQuickAdjustQty("1");
                                    setQuickAdjustNote("");
                                  }}
                                  className="px-2 py-1 text-[11px] font-bold text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-900/20 hover:bg-emerald-100 dark:hover:bg-emerald-900/40 rounded-lg transition active:scale-95 flex items-center gap-1"
                                  title="توريد أو تسوية كمية سريعة"
                                >
                                  <Plus size={13} /> تسوية
                                </button>
                              )}
                              <button
                                onClick={() => {
                                  playClick();
                                  hapticImpactLight();
                                  setEditingItem(item);
                                  setAddQty(0);
                                  setView("edit");
                                }}
                                className="p-1.5 text-blue-500 hover:text-blue-700 hover:bg-blue-50 dark:hover:bg-blue-900/20 rounded-lg transition active:scale-90"
                                title="تعديل"
                              >
                                <Edit3 size={17} />
                              </button>
                              <button
                                onClick={() => {
                                  playClick();
                                  hapticImpactLight();
                                  handleDeleteRequest(item.id);
                                }}
                                className="p-1.5 text-red-500 hover:text-red-700 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-lg transition active:scale-90"
                                title="حذف"
                              >
                                <Trash2 size={17} />
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}

          {view === "pos" && (
            <>
              {settings.enableShifts && !currentShift ? (
                <div className="absolute inset-0 z-50 bg-slate-50 dark:bg-slate-900 flex flex-col items-center justify-center p-6 animate-fade-in">
                  <div className="w-full max-w-sm bg-white dark:bg-slate-800 p-8 rounded-3xl shadow-2xl border border-slate-100 dark:border-slate-700 text-center">
                    <div className="w-20 h-20 bg-amber-100 dark:bg-amber-900/30 text-amber-500 rounded-full flex items-center justify-center mx-auto mb-6">
                      <Clock size={40} />
                    </div>
                    <h2 className="text-2xl font-black text-slate-800 dark:text-white mb-2">
                      بدء وردية جديدة
                    </h2>
                    <p className="text-slate-500 text-sm mb-8 leading-relaxed">
                      قم بإدخال النقدية الافتتاحية في الدرج لبدء الوردية
                      واستقبال المبيعات ومتابعة تقرير الإغلاق (Z-Report).
                    </p>

                    <div className="space-y-4">
                      <div className="relative">
                        <input
                          type="number"
                          value={shiftStartingCash}
                          onChange={(e) => setShiftStartingCash(e.target.value)}
                          placeholder="النقدية الافتتاحية"
                          className="w-full text-center text-xl font-black pr-10 pl-4 py-4 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl outline-none focus:border-amber-500 text-slate-900 dark:text-white"
                          autoFocus
                        />
                        <span className="absolute right-4 top-1/2 -translate-y-1/2 text-slate-400 font-bold">
                          ج.م
                        </span>
                      </div>

                      <button
                        onClick={handleOpenShift}
                        className="w-full py-4 bg-amber-500 hover:bg-amber-600 text-white rounded-2xl font-black text-lg transition active:scale-95 shadow-lg shadow-amber-500/20"
                      >
                        فتح الوردية
                      </button>

                      {shiftHistory.length > 0 && (
                        <button
                          onClick={() => setShowShiftHistoryModal(true)}
                          className="w-full py-3 bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold rounded-xl transition hover:bg-slate-200 dark:hover:bg-slate-600 flex items-center justify-center gap-2 text-sm"
                        >
                          <History size={16} /> سجل الورديات السابقة ({shiftHistory.length})
                        </button>
                      )}

                      {!isRestrictedView && (
                        <button
                          onClick={() => setView("list")}
                          className="w-full py-3 text-slate-500 font-bold hover:bg-slate-100 dark:hover:bg-slate-700 rounded-xl transition"
                        >
                          عودة للمخزن
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              ) : (
                <>
                  <div className="md:hidden bg-slate-900 p-4 pt-[calc(1rem+env(safe-area-inset-top))] border-b border-slate-800 flex justify-between items-center text-white shrink-0 z-20 absolute top-0 left-0 right-0">
                    <div className="flex items-center gap-3">
                      {!isRestrictedView && (
                        <button
                          onClick={() => setView("list")}
                          className="p-2 bg-white/10 rounded-full text-slate-300 hover:text-white"
                        >
                          <ArrowRight size={20} />
                        </button>
                      )}
                      <span className="font-bold text-lg">نقطة البيع</span>
                    </div>
                    <div className="flex items-center gap-2">
                      {settings.enableShifts && currentShift && (
                        <button
                          onClick={handleOpenCloseShiftModal}
                          className="px-2.5 py-1.5 bg-red-500/20 text-red-300 rounded-xl text-xs font-bold border border-red-500/30"
                        >
                          إغلاق الوردية
                        </button>
                      )}
                      <button
                        onClick={onClose}
                        className="p-2 bg-white/10 rounded-full text-slate-300 hover:text-white"
                      >
                        <X size={20} />
                      </button>
                    </div>
                  </div>

                  <div
                    className={`flex-1 flex flex-col overflow-hidden border-l border-slate-200 dark:border-slate-800 order-2 md:order-1 pt-[calc(72px+env(safe-area-inset-top))] md:pt-0 ${mobilePosTab === "cart" ? "hidden md:flex" : "flex"}`}
                  >
                    <div className="p-4 bg-white dark:bg-slate-900 border-b border-slate-100 dark:border-slate-800">
                      {settings.enableShifts && currentShift && activeShiftStats && (
                        <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5 bg-emerald-50/70 dark:bg-emerald-950/20 border border-emerald-200/70 dark:border-emerald-900/40 rounded-xl px-3 py-2">
                          <div className="flex items-center gap-2 text-xs font-black text-emerald-700 dark:text-emerald-400">
                            <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span>
                            <span>
                              وردية نشطة • {activeShiftStats.salesCount} فاتورة • المتوقع بالدرج:{" "}
                              {settings.enablePrivacyMode ? "••••" : `${activeShiftStats.expectedCash.toFixed(0)} ج.م`}
                            </span>
                          </div>
                          <div className="flex items-center gap-1.5">
                            {shiftHistory.length > 0 && (
                              <button
                                onClick={() => setShowShiftHistoryModal(true)}
                                className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 text-[11px] font-bold hover:bg-slate-50"
                              >
                                السجل ({shiftHistory.length})
                              </button>
                            )}
                            <button
                              onClick={handleOpenCloseShiftModal}
                              className="px-2.5 py-1 rounded-lg bg-red-500 hover:bg-red-600 text-white text-[11px] font-bold transition shadow-sm"
                            >
                              تقرير وإغلاق (Z)
                            </button>
                          </div>
                        </div>
                      )}
                      <div className="flex gap-3 mb-1">
                        <div className="relative flex-1 group">
                          <Search
                            className="absolute right-4 top-1/2 -translate-y-1/2 text-slate-400 group-focus-within:text-amber-500 transition-colors"
                            size={20}
                          />
                          <input
                            ref={searchInputRef}
                            data-barcode-input="true"
                            disabled={
                              showScanner ||
                              (settings.enableShifts && !currentShift)
                            }
                            type="text"
                            placeholder="بحث باركود (Scan) أو اسم... (F2)"
                            value={search}
                            onChange={(e) => setSearch(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") {
                                e.preventDefault();
                                processBarcode(search);
                              }
                            }}
                            className="w-full pr-12 pl-10 py-3 bg-slate-100 dark:bg-slate-800 rounded-2xl outline-none focus:ring-2 focus:ring-amber-500 font-bold text-slate-800 dark:text-white transition-all disabled:opacity-50"
                            autoFocus
                          />
                          {search.trim().length > 0 && (
                            <button
                              type="button"
                              onClick={() => {
                                setSearch("");
                                searchInputRef.current?.focus();
                              }}
                              className="absolute left-3 top-1/2 -translate-y-1/2 p-1 rounded-full text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-700 transition"
                              title="مسح البحث"
                            >
                              <X size={16} />
                            </button>
                          )}
                        </div>
                        <button
                          onClick={() => {
                            playClick();
                            hapticImpactLight();
                            setShowScanner(true);
                          }}
                          className="px-3.5 py-3 bg-slate-800 text-white rounded-2xl hover:bg-slate-700 shadow-lg active:scale-95 transition-transform flex items-center gap-2 font-bold text-xs whitespace-nowrap"
                          title="مسح باركود بالكاميرا"
                        >
                          <Scan size={22} />
                          <span className="hidden sm:inline">مسح</span>
                        </button>
                        {settings.posMode === "retail" && (
                          <button
                            onClick={() => {
                              playClick();
                              hapticImpactLight();
                              setShowExternalItem(true);
                            }}
                            className="p-3 bg-indigo-600 text-white rounded-2xl hover:bg-indigo-700 transition shadow-lg active:scale-95 transition-transform"
                            title="إضافة خدمة / صنف خارجي"
                          >
                            <PackagePlus size={24} />
                          </button>
                        )}
                      </div>
                      <SwipeableFilterStrip className="gap-2 pb-1 mt-2 bg-slate-50 dark:bg-slate-800/30 p-2 rounded-xl border border-slate-100 dark:border-slate-800/50">
                        <button
                          onClick={() => setCategoryFilter("ALL")}
                          className={`shrink-0 px-4 py-2 rounded-xl text-xs font-black whitespace-nowrap transition active:scale-95 border ${categoryFilter === "ALL" ? "bg-amber-500 text-white border-amber-600 shadow-md" : "bg-white dark:bg-slate-800 text-slate-500 border-slate-100 dark:border-slate-700 hover:bg-slate-50"}`}
                        >
                          الكل
                        </button>
                        <button
                          onClick={() => setCategoryFilter("TOP")}
                          className={`shrink-0 px-4 py-2 rounded-xl text-xs font-black whitespace-nowrap transition active:scale-95 border flex items-center gap-1 ${categoryFilter === "TOP" ? "bg-emerald-600 text-white border-emerald-700 shadow-md" : "bg-white dark:bg-slate-800 text-emerald-600 border-slate-100 dark:border-slate-700 hover:bg-emerald-50"}`}
                        >
                          <TrendingUp size={12} />
                          الأكثر مبيعاً
                        </button>
                        <button
                          onClick={() => setCategoryFilter("FAV")}
                          className={`shrink-0 px-4 py-2 rounded-xl text-xs font-black whitespace-nowrap transition active:scale-95 border flex items-center gap-1 ${categoryFilter === "FAV" ? "bg-amber-500 text-white border-amber-600 shadow-md" : "bg-white dark:bg-slate-800 text-amber-600 border-slate-100 dark:border-slate-700 hover:bg-amber-50"}`}
                        >
                          <Star size={12} className={categoryFilter === "FAV" ? "fill-white" : "fill-amber-400"} />
                          المفضلة
                        </button>
                        {CATEGORIES.map((c) => (
                          <button
                            key={c.id}
                            onClick={() => setCategoryFilter(c.id)}
                            className={`shrink-0 px-4 py-2 rounded-xl text-xs font-black whitespace-nowrap transition active:scale-95 border ${categoryFilter === c.id ? `bg-white dark:bg-slate-800 shadow-md ${c.color} ring-1 ring-opacity-50` : "bg-white dark:bg-slate-800 text-slate-500 border-slate-100 dark:border-slate-700"}`}
                          >
                            {c.label}
                          </button>
                        ))}
                        <div className="w-px h-5 bg-slate-300 dark:bg-slate-700 mx-1 shrink-0"></div>
                        <button
                          onClick={() => setShowExternalItem(true)}
                          className="shrink-0 px-4 py-2 rounded-xl text-xs font-black whitespace-nowrap bg-indigo-50 dark:bg-indigo-900/20 text-indigo-700 dark:text-indigo-400 hover:bg-indigo-100 transition flex items-center gap-1 active:scale-95 border border-indigo-100 dark:border-indigo-900/30"
                        >
                          <PackagePlus size={16} /> خدمة/خارجي
                        </button>
                      </SwipeableFilterStrip>
                    </div>
                    <div className="flex-1 overflow-y-auto p-4 custom-scrollbar pb-24 md:pb-4">
                      {posAvailableInventory.length === 0 ? (
                        <div className="h-full min-h-[240px] flex flex-col items-center justify-center text-center p-6 bg-slate-50/70 dark:bg-slate-800/30 rounded-3xl border border-dashed border-slate-200 dark:border-slate-700">
                          <div className="w-14 h-14 rounded-2xl bg-white dark:bg-slate-800 shadow-sm border border-slate-100 dark:border-slate-700 flex items-center justify-center text-slate-400 mb-3">
                            <Search size={26} />
                          </div>
                          <p className="font-black text-slate-700 dark:text-slate-200 text-sm mb-1">
                            لا توجد أصناف مطابقة
                          </p>
                          <p className="text-xs text-slate-400 mb-4">
                            جرّب تعديل كلمة البحث أو اختيار تصنيف آخر.
                          </p>
                          {(search.trim() || categoryFilter !== "ALL") && (
                            <button
                              type="button"
                              onClick={() => {
                                setSearch("");
                                setCategoryFilter("ALL");
                                searchInputRef.current?.focus();
                              }}
                              className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-xs font-black transition shadow-sm active:scale-95"
                            >
                              مسح البحث وإظهار الكل
                            </button>
                          )}
                        </div>
                      ) : (
                      <div
                        className={`grid gap-3 transition-all duration-300 ${settings.posMode === "boutique" ? "grid-cols-2 sm:grid-cols-3 lg:grid-cols-4" : "grid-cols-3 sm:grid-cols-4 lg:grid-cols-6"}`}
                      >
                        {posAvailableInventory.map((item) => {
                          const numericStock = item.isService
                            ? 9999
                            : item.instances.filter(
                                (i) => i.status === "available",
                              ).length;
                          const inCartQty = cartQtyByItemId.get(item.id) || 0;
                          const remainingStock = item.isService
                            ? 9999
                            : Math.max(0, numericStock - inCartQty);
                          const stockCount = item.isService ? "∞" : remainingStock;
                          const isBoutique = settings.posMode === "boutique";
                          const isOut =
                            !item.isService && numericStock <= 0;

                          return (
                            <button
                              key={item.id}
                              onClick={() => {
                                playClick();
                                hapticImpactLight();
                                addToCart(item);
                              }}
                              className={`bg-white dark:bg-slate-800 rounded-2xl border shadow-sm hover:shadow-lg transition text-right group flex flex-col relative overflow-hidden active:scale-95 ${
                                inCartQty > 0
                                  ? "border-amber-500 ring-2 ring-amber-500/20"
                                  : isOut
                                    ? "border-red-200/70 dark:border-red-900/40 opacity-75"
                                    : "border-slate-100 dark:border-slate-800 hover:border-amber-500"
                              } ${isBoutique ? "p-0 pb-3" : "p-3 items-center justify-center text-center"}`}
                            >
                              {inCartQty > 0 && (
                                <div className="absolute top-1.5 right-1.5 z-20 min-w-[24px] h-6 px-1.5 rounded-full bg-amber-500 text-white text-[11px] font-black flex items-center justify-center shadow-md ring-2 ring-white dark:ring-slate-900">
                                  ×{inCartQty}
                                </div>
                              )}
                              {item.isFavorite && inCartQty === 0 && (
                                <div className="absolute top-1.5 right-1.5 z-10 text-amber-500">
                                  <Star size={12} className="fill-amber-400" />
                                </div>
                              )}
                              {isBoutique && (
                                <div className="w-full aspect-square bg-slate-100 dark:bg-slate-900 overflow-hidden mb-2 relative">
                                  {item.image ? (
                                    <img
                                      src={item.image}
                                      alt={item.name}
                                      className="w-full h-full object-cover group-hover:scale-110 transition-transform duration-500"
                                    />
                                  ) : (
                                    <div className="w-full h-full flex items-center justify-center text-slate-300 dark:text-slate-700">
                                      <Package size={40} />
                                    </div>
                                  )}
                                  <div className={`absolute top-2 left-2 backdrop-blur-md text-white text-[10px] font-bold px-2 py-1 rounded-full ${isOut ? "bg-red-600/85" : !item.isService && remainingStock === 0 ? "bg-amber-600/85" : "bg-black/50"}`}>
                                    {isOut ? "نفذ" : stockCount}
                                  </div>
                                </div>
                              )}

                              {!isBoutique && (
                                <div className={`absolute top-0 left-0 w-1 h-full transition-colors ${inCartQty > 0 ? "bg-amber-500" : isOut ? "bg-red-400" : "bg-slate-200 dark:bg-slate-700 group-hover:bg-amber-500"}`}></div>
                              )}

                              <div className={isBoutique ? "px-3" : ""}>
                                <div className="text-[10px] uppercase font-bold text-slate-400 mb-1 tracking-wider">
                                  {
                                    CATEGORIES.find(
                                      (c) => c.id === item.category,
                                    )?.label
                                  }
                                </div>
                                <div
                                  className={`font-bold text-slate-800 dark:text-white leading-tight ${isBoutique ? "text-sm line-clamp-1 h-5" : "text-xs line-clamp-2 h-8"}`}
                                >
                                  {item.name}
                                </div>
                              </div>

                              <div
                                className={`flex justify-between items-end mt-2 w-full ${isBoutique ? "px-3" : "justify-center gap-1"}`}
                              >
                                <div className="font-black text-amber-600 text-sm tabular-nums">
                                  {item.sellingPrice}{" "}
                                  <span className="text-[9px] text-slate-400 font-normal">
                                    ج.م
                                  </span>
                                </div>
                                {!isBoutique && (
                                  <div
                                    className={`text-[9px] font-bold px-1.5 py-0.5 rounded-md ${isOut ? "bg-red-50 dark:bg-red-950/30 text-red-600" : !item.isService && remainingStock === 0 ? "bg-amber-50 dark:bg-amber-950/30 text-amber-700" : "bg-slate-100 dark:bg-slate-900 text-slate-500"}`}
                                  >
                                    {isOut ? "نفذ" : `${stockCount} متاح`}
                                  </div>
                                )}
                              </div>
                            </button>
                          );
                        })}
                      </div>
                      )}
                    </div>
                    <div className="md:hidden absolute bottom-0 left-0 right-0 bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] shadow-[0_-4px_20px_rgba(0,0,0,0.1)] flex items-center justify-between z-20">
                      <div>
                        <div className="text-xs text-slate-500 font-bold mb-1">
                          {cart.length} أصناف{cartTotalPieces > cart.length ? ` • ${cartTotalPieces} قطعة` : ""}
                        </div>
                        <div className="text-xl font-black text-slate-800 dark:text-white tabular-nums">
                          {posTotals.finalNet.toFixed(2)}{" "}
                          <span className="text-sm text-slate-400">ج.م</span>
                        </div>
                      </div>
                      <button
                        onClick={() => {
                          playClick();
                          hapticImpactLight();
                          setMobilePosTab("cart");
                        }}
                        className="bg-amber-500 text-white px-6 py-3 rounded-xl font-bold flex items-center gap-2 shadow-lg shadow-amber-500/20 hover:bg-amber-600 transition active:scale-95"
                      >
                        معاينة السلة <ArrowLeft size={18} />
                      </button>
                    </div>
                  </div>
                  <div
                    className={`w-full ${settings.posMode === "retail" ? "md:w-1/2 lg:w-[500px]" : "md:w-[400px]"} bg-white dark:bg-slate-900 flex flex-col shadow-2xl z-20 relative order-1 md:order-2 border-b md:border-b-0 md:border-l border-slate-200 dark:border-slate-800 ${mobilePosTab === "products" ? "hidden md:flex" : "flex h-full absolute inset-0 md:relative md:h-auto"}`}
                  >
                    <div className="p-3 pt-[calc(1rem+env(safe-area-inset-top))] md:p-5 bg-slate-50 dark:bg-slate-800 border-b border-slate-100 dark:border-slate-700 flex justify-between items-center">
                      <div className="flex items-center gap-2">
                        <button
                          onClick={() => {
                            playClick();
                            hapticImpactLight();
                            setMobilePosTab("products");
                          }}
                          className="md:hidden p-2 bg-white dark:bg-slate-700 rounded-full shadow-sm text-slate-600 dark:text-slate-300"
                        >
                          <ArrowRight size={20} />
                        </button>
                        <h3 className="font-black text-lg md:text-xl text-slate-800 dark:text-white flex items-center gap-2">
                          سلة المشتريات{" "}
                          <span className="bg-amber-500 text-white px-2 py-0.5 rounded-full text-xs">
                            {cartTotalPieces}
                          </span>
                        </h3>
                      </div>
                      <div className="flex gap-2">
                        <button
                          onClick={() => {
                            playClick();
                            hapticImpactLight();
                            setShowHeldOrders(true);
                          }}
                          className="text-xs text-blue-600 font-bold hover:bg-blue-50 dark:hover:bg-blue-900/20 px-2 py-1 rounded-lg transition flex items-center gap-1"
                          title="استرجاع فاتورة معلقة (F7)"
                        >
                          <List size={14} /> {heldOrders.filter((h) => !h.isDeleted).length}
                        </button>
                        <button
                          onClick={() => {
                            playClick();
                            hapticImpactLight();
                            handleHoldOrder();
                          }}
                          disabled={cart.length === 0}
                          className="text-xs text-slate-500 font-bold hover:bg-slate-200 dark:hover:bg-slate-700 px-2 py-1 rounded-lg transition disabled:opacity-50"
                          title="تعليق الفاتورة (F6)"
                        >
                          <PauseCircle size={16} />
                        </button>
                        <button
                          onClick={() => {
                            playClick();
                            hapticImpactLight();
                            setConfirmModalState({
                              isOpen: true,
                              type: "clearCart",
                              id: null,
                            });
                          }}
                          disabled={cart.length === 0}
                          className="text-xs text-red-500 font-bold hover:bg-red-100 dark:hover:bg-red-900/20 px-2 py-1 rounded-lg transition disabled:opacity-50"
                          title="تفريغ السلة (F8)"
                        >
                          <Trash2 size={16} />
                        </button>
                      </div>
                    </div>
                    <div className="flex-1 overflow-y-auto p-3 md:p-4 space-y-3 custom-scrollbar bg-slate-50/50 dark:bg-slate-900">
                      {cart.length === 0 && (
                        <div className="h-full min-h-[180px] flex flex-col items-center justify-center text-center px-4 py-8 text-slate-400">
                          <div className="w-16 h-16 rounded-2xl bg-white dark:bg-slate-800 border border-slate-100 dark:border-slate-700 shadow-sm flex items-center justify-center mb-3 text-slate-300 dark:text-slate-600">
                            <ShoppingCart size={30} />
                          </div>
                          <p className="font-black text-sm text-slate-600 dark:text-slate-300 mb-1">
                            السلة فارغة حالياً
                          </p>
                          <p className="text-xs text-slate-400 max-w-[220px] leading-relaxed">
                            امسح الباركود أو اضغط على أي صنف من القائمة لإضافته فوراً.
                          </p>
                        </div>
                      )}
                      {cart.map((c, idx) => (
                        <div
                          key={idx}
                          className="flex justify-between items-center bg-white dark:bg-slate-800 p-3 rounded-xl border border-slate-100 dark:border-slate-700 shadow-sm animate-slide-up"
                        >
                          <div className="flex-1 min-w-0">
                            <div className="font-bold text-sm text-slate-800 dark:text-white truncate">
                              {c.item.name}
                            </div>
                            <div className="text-[10px] text-slate-400 font-mono flex items-center gap-2 mt-0.5 flex-wrap">
                              <span className="flex items-center gap-1">
                                <Barcode size={10} />{" "}
                                {c.instance?.barcode ||
                                  (c.item.isService
                                    ? "خدمة"
                                    : c.item.baseBarcodePrefix || "عام")}
                              </span>
                              {settings.posAllowPriceEdit !== false && (
                                editingCartPriceIdx === idx ? (
                                  <input
                                    type="number"
                                    autoFocus
                                    value={c.price}
                                    onChange={(e) => updateCartPrice(idx, parseFloat(e.target.value) || 0)}
                                    onBlur={() => setEditingCartPriceIdx(null)}
                                    onKeyDown={(e) => {
                                      if (e.key === "Enter") setEditingCartPriceIdx(null);
                                    }}
                                    className="w-16 px-1.5 py-0.5 rounded border border-amber-500 bg-white dark:bg-slate-900 text-slate-900 dark:text-white font-bold text-[11px] outline-none"
                                  />
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => setEditingCartPriceIdx(idx)}
                                    className="text-amber-600 hover:underline flex items-center gap-0.5 font-sans font-bold"
                                    title="تعديل سعر الوحدة"
                                  >
                                    {c.price} ج.م <Edit3 size={9} />
                                  </button>
                                )
                              )}
                              {settings.inventoryLowPriceGuard !== false &&
                                (c.item.purchasePrice || 0) > 0 &&
                                c.price < (c.item.purchasePrice || 0) && (
                                  <span className="text-[9px] font-sans font-black px-1.5 py-0.5 rounded bg-rose-100 text-rose-700 dark:bg-rose-900/30 dark:text-rose-300">
                                    أقل من التكلفة
                                  </span>
                                )}
                            </div>
                          </div>
                          <div className="flex items-center gap-2 ml-2">
                            {!c.instance ? (
                              <div className="flex flex-col items-center gap-1">
                                <div className="flex items-center bg-slate-100 dark:bg-slate-700 rounded-lg p-1 scale-90 origin-right">
                                  <button
                                    onClick={() => {
                                      playClick();
                                      hapticImpactLight();
                                      updateCartQty(idx, c.qty - 1);
                                    }}
                                    className="w-6 h-6 flex items-center justify-center text-slate-600 hover:bg-white rounded transition shadow-sm border border-transparent hover:border-slate-200"
                                  >
                                    <Minus size={14} />
                                  </button>
                                  <input
                                    type="number"
                                    value={isNaN(c.qty) ? "" : c.qty}
                                    onChange={(e) => {
                                      const val = parseFloat(e.target.value);
                                      if (!isNaN(val)) {
                                        updateCartQty(idx, val);
                                      }
                                    }}
                                    className="w-10 text-center bg-transparent text-xs font-black outline-none"
                                  />
                                  <button
                                    onClick={() => {
                                      playClick();
                                      hapticImpactLight();
                                      updateCartQty(idx, c.qty + 1);
                                    }}
                                    className="w-6 h-6 flex items-center justify-center text-slate-600 hover:bg-white rounded transition shadow-sm border border-transparent hover:border-slate-200"
                                  >
                                    <Plus size={14} />
                                  </button>
                                </div>
                                <div className="flex gap-1">
                                  {[5, 10].map((val) => (
                                    <button
                                      key={val}
                                      onClick={() => {
                                        playClick();
                                        hapticImpactLight();
                                        updateCartQty(idx, c.qty + val);
                                      }}
                                      className="px-1.5 py-0.5 text-[8px] font-black bg-slate-200 dark:bg-slate-800 text-slate-500 rounded hover:bg-amber-100 hover:text-amber-600 transition"
                                    >
                                      +{val}
                                    </button>
                                  ))}
                                </div>
                              </div>
                            ) : (
                              <div className="text-[10px] bg-slate-100 dark:bg-slate-800 px-1.5 py-1 rounded-md text-slate-500 font-black">
                                قطعة واحدة
                              </div>
                            )}
                            <div className="font-black text-slate-700 dark:text-slate-200 text-sm whitespace-nowrap min-w-[50px] text-left">
                              {(c.price * c.qty).toFixed(1)}
                            </div>
                            <button
                              onClick={() => {
                                playClick();
                                hapticImpactLight();
                                confirmRemoveFromCart(idx);
                              }}
                              className="text-slate-300 hover:text-red-500 transition p-1 shrink-0"
                            >
                              <Trash2 size={16} />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                    <div className="p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] md:p-5 bg-white dark:bg-slate-800 border-t border-slate-100 dark:border-slate-800 shadow-[0_-4px_20px_rgba(0,0,0,0.05)] space-y-3">
                      <div className="grid grid-cols-1 gap-2 relative">
                        <div className="relative">
                          <input
                            type="text"
                            placeholder={
                              settings.posRequireCustomer
                                ? "اسم العميل (مطلوب)"
                                : "اسم العميل (اختياري)"
                            }
                            value={customerName}
                            onFocus={() => setShowCustomerSuggestions(true)}
                            onBlur={() => setTimeout(() => setShowCustomerSuggestions(false), 180)}
                            onChange={(e) => {
                              setCustomerName(e.target.value);
                              setShowCustomerSuggestions(true);
                            }}
                            className="w-full p-2.5 pl-8 bg-white border border-slate-200 dark:bg-slate-900 dark:border-slate-700 rounded-xl text-sm font-black focus:ring-2 focus:ring-amber-500 outline-none text-slate-900 dark:text-white placeholder-slate-400"
                          />
                          <User
                            size={14}
                            className={`absolute left-3 top-1/2 -translate-y-1/2 ${settings.posRequireCustomer && !customerName ? "text-red-400" : "text-slate-400"}`}
                          />
                        </div>
                        <div className="relative">
                          <input
                            type="tel"
                            dir="ltr"
                            placeholder={
                              settings.posRequireCustomer
                                ? "رقم الهاتف (مطلوب)"
                                : "رقم الهاتف (اختياري)"
                            }
                            value={customerPhone}
                            onFocus={() => setShowCustomerSuggestions(true)}
                            onBlur={() => setTimeout(() => setShowCustomerSuggestions(false), 180)}
                            onChange={(e) => {
                              setCustomerPhone(e.target.value);
                              setShowCustomerSuggestions(true);
                            }}
                            className="w-full p-2.5 pl-14 text-right bg-white border border-slate-200 dark:bg-slate-900 dark:border-slate-700 rounded-xl text-sm font-black focus:ring-2 focus:ring-amber-500 outline-none text-slate-900 dark:text-white placeholder-slate-400"
                          />
                          {(customerName || customerPhone) && (
                            <button
                              type="button"
                              onClick={() => {
                                setCustomerName("");
                                setCustomerPhone("");
                              }}
                              className="absolute left-8 top-1/2 -translate-y-1/2 p-0.5 rounded-full text-slate-400 hover:text-red-500 transition"
                              title="مسح بيانات العميل"
                            >
                              <X size={13} />
                            </button>
                          )}
                          <Phone
                            size={14}
                            className={`absolute left-3 top-1/2 -translate-y-1/2 ${settings.posRequireCustomer && !customerPhone ? "text-red-400" : "text-slate-400"}`}
                          />
                        </div>
                        {showCustomerSuggestions && customerSuggestions.length > 0 && (
                          <div className="absolute bottom-full mb-1 inset-x-0 z-30 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl shadow-xl max-h-40 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                            {customerSuggestions.map((cust, ci) => (
                              <button
                                key={`${cust.name}-${cust.phone}-${ci}`}
                                type="button"
                                onMouseDown={(e) => {
                                  e.preventDefault();
                                  setCustomerName(cust.name);
                                  setCustomerPhone(cust.phone);
                                  setShowCustomerSuggestions(false);
                                }}
                                className="w-full text-right px-3 py-2 hover:bg-amber-50 dark:hover:bg-amber-900/20 flex items-center justify-between text-xs"
                              >
                                <span className="font-bold text-slate-800 dark:text-white">{cust.name}</span>
                                <span className="font-mono text-slate-400" dir="ltr">{cust.phone}</span>
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                      <div className="space-y-2 text-sm tabular-nums">
                        <div className="flex justify-between text-slate-500">
                          <span>المجموع الفرعي</span>
                          <span className="font-bold text-slate-800 dark:text-white">
                            {posTotals.subtotal.toFixed(2)} ج.م
                          </span>
                        </div>
                        {posTotals.discountAmount > 0 && (
                          <div>
                            <div className="flex justify-between items-center text-slate-500">
                              <span className="flex items-center gap-1.5 flex-wrap">
                                الخصم التلقائي
                                <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-50 dark:bg-amber-900/20 text-amber-700 dark:text-amber-300">
                                  {configuredDiscountType === "percent"
                                    ? `${Math.min(100, configuredDiscountInput)}% • من إعدادات الكاشير`
                                    : `${configuredDiscountInput} ج.م • من إعدادات الكاشير`}
                                </span>
                              </span>
                              <span className="font-black text-red-600 dark:text-red-400">
                                -{posTotals.discountAmount.toFixed(2)} ج.م
                              </span>
                            </div>
                            {posTotals.discountClamped && (
                              <div className="text-[10px] text-amber-600 font-bold text-left mt-0.5">
                                تم تطبيق الحد الأقصى للخصم ({settings.posMaxDiscountPercent ?? 100}%)
                              </div>
                            )}
                          </div>
                        )}
                        {(settings.taxRate || 0) > 0 && (
                          <div className="flex justify-between items-center text-slate-500">
                            <span>
                              ضريبة القيمة المضافة ({settings.taxRate || 0}%)
                              {settings.taxInclusive ? " (شاملة)" : ""}
                            </span>
                            <span className="font-bold text-slate-800 dark:text-white">
                              {settings.taxInclusive
                                ? `${posTotals.taxAmount.toFixed(2)} ج.م (ضمني)`
                                : `+${posTotals.taxAmount.toFixed(2)} ج.م`}
                            </span>
                          </div>
                        )}
                        {posTotals.roundingAdjustment !== 0 && (
                          <div className="flex justify-between items-center text-xs text-slate-400">
                            <span>تسوية التقريب</span>
                            <span dir="ltr">
                              {posTotals.roundingAdjustment > 0 ? "+" : ""}
                              {posTotals.roundingAdjustment.toFixed(2)} ج.م
                            </span>
                          </div>
                        )}
                        <div className="h-px bg-slate-100 dark:bg-slate-700 my-2"></div>
                        <div className="flex justify-between items-center text-lg">
                          <span className="font-black text-slate-800 dark:text-white">
                            الإجمالي
                          </span>
                          <div className="text-left">
                            <span className="font-black text-amber-600">
                              {posTotals.finalNet.toFixed(2)} ج.م
                            </span>
                            {settings.posShowProfitInCart &&
                              !settings.enablePrivacyMode &&
                              cart.length > 0 && (
                                <div className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400">
                                  ربح متوقع: {posTotals.estimatedProfit.toFixed(1)} ج.م ({posTotals.profitMarginPercent.toFixed(0)}%)
                                </div>
                              )}
                          </div>
                        </div>
                      </div>
                      <button
                        onClick={() => {
                          playClick();
                          hapticImpactLight();
                          prepareCheckout();
                        }}
                        disabled={cart.length === 0}
                        className={`w-full py-3 md:py-4 bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-600 hover:to-amber-700 disabled:opacity-50 disabled:cursor-not-allowed text-white rounded-2xl font-black text-lg flex items-center justify-center gap-2 shadow-lg shadow-amber-500/20 active:scale-95 transition-transform ${settings.posRequireCustomer && (!customerName || !customerPhone) ? "ring-2 ring-red-400 ring-offset-2" : ""}`}
                      >
                        <CheckCircle2 size={24} />{" "}
                        {settings.posRequireCustomer &&
                        (!customerName || !customerPhone)
                          ? "بيانات العميل مطلوبة"
                          : "دفع وإصدار فاتورة"}
                      </button>
                      <div className="hidden md:flex items-center justify-center gap-2 text-[10px] font-bold text-slate-400 pt-0.5">
                        <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-900 text-slate-500">F2 بحث</span>
                        <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-900 text-slate-500">F4 دفع</span>
                        <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-900 text-slate-500">F6 تعليق</span>
                        <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-900 text-slate-500">F7 المعلّقة</span>
                        <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-900 text-slate-500">F8 تفريغ</span>
                      </div>
                    </div>
                  </div>
                </>
              )}
            </>
          )}

          {view === "sales" && (
            <div className="flex-1 flex flex-col h-full overflow-hidden bg-slate-50 dark:bg-slate-950 absolute inset-0 z-50 animate-fade-in md:relative">
              <div className="md:hidden bg-slate-900 p-4 pt-[calc(1rem+env(safe-area-inset-top))] border-b border-slate-800 flex justify-between items-center text-white shrink-0 z-20 sticky top-0">
                <div className="flex items-center gap-3">
                  {!isRestrictedView && (
                    <button
                      onClick={() =>
                        initialView === "sales" ? onClose() : setView("list")
                      }
                      className="p-2 bg-white/10 rounded-full text-slate-300 hover:text-white"
                    >
                      <ArrowRight size={22} />
                    </button>
                  )}
                  <span className="font-bold text-lg">سجل العمليات</span>
                </div>
                <button
                  onClick={onClose}
                  className="p-2 bg-white/10 rounded-full text-slate-300 hover:text-white"
                >
                  <X size={20} />
                </button>
              </div>
              <div className="p-4 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 sticky top-0 z-10 space-y-3">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 max-w-3xl mx-auto">
                  <div className="bg-slate-50 dark:bg-slate-800/70 rounded-xl px-3 py-2 border border-slate-200/70 dark:border-slate-700">
                    <div className="text-[10px] font-bold text-slate-400">الفواتير</div>
                    <div className="text-sm font-black text-slate-800 dark:text-white">{salesSummaryStats.count}</div>
                  </div>
                  <div className="bg-amber-50/70 dark:bg-amber-950/20 rounded-xl px-3 py-2 border border-amber-200/70 dark:border-amber-900/40">
                    <div className="text-[10px] font-bold text-amber-700 dark:text-amber-400">صافي المبيعات</div>
                    <div className="text-sm font-black text-amber-700 dark:text-amber-300">
                      {settings.enablePrivacyMode ? "••••" : `${salesSummaryStats.totalRevenue.toLocaleString()} ج.م`}
                    </div>
                  </div>
                  <div className="bg-emerald-50/70 dark:bg-emerald-950/20 rounded-xl px-3 py-2 border border-emerald-200/70 dark:border-emerald-900/40">
                    <div className="text-[10px] font-bold text-emerald-700 dark:text-emerald-400">صافي الربح</div>
                    <div className="text-sm font-black text-emerald-700 dark:text-emerald-300">
                      {settings.enablePrivacyMode ? "••••" : `${salesSummaryStats.totalProfit.toLocaleString()} ج.م`}
                    </div>
                  </div>
                  <div className="bg-red-50/70 dark:bg-red-950/20 rounded-xl px-3 py-2 border border-red-200/70 dark:border-red-900/40">
                    <div className="text-[10px] font-bold text-red-600 dark:text-red-400">مرتجعات ({salesSummaryStats.returnsCount})</div>
                    <div className="text-sm font-black text-red-600 dark:text-red-300">
                      {settings.enablePrivacyMode ? "••••" : `${salesSummaryStats.returnsValue.toLocaleString()} ج.م`}
                    </div>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2 max-w-3xl mx-auto">
                  <div className="relative flex-1 min-w-[200px] group">
                    <Search
                      className="absolute right-4 top-1/2 -translate-y-1/2 text-slate-400 group-focus-within:text-amber-500 transition-colors"
                      size={20}
                    />
                    <input
                      type="text"
                      placeholder="بحث باسم العميل، الهاتف، الصنف، أو رقم الفاتورة..."
                      value={salesSearch}
                      onChange={(e) => setSalesSearch(e.target.value)}
                      className="w-full pr-12 pl-4 py-2.5 bg-slate-100 dark:bg-slate-800 rounded-2xl shadow-sm outline-none focus:ring-2 focus:ring-amber-500 font-bold transition-all text-slate-800 dark:text-white"
                    />
                  </div>
                  <button
                    onClick={() => setShowReturnModal(true)}
                    className="px-3.5 py-2.5 bg-red-50 dark:bg-red-900/20 text-red-600 dark:text-red-400 border border-red-200 dark:border-red-900/40 rounded-2xl font-bold text-xs flex items-center gap-1.5 hover:bg-red-100 whitespace-nowrap"
                  >
                    <RotateCcw size={15} /> مرتجع بالباركود
                  </button>
                  <button
                    onClick={() => void exportSalesToCSV(filteredSales)}
                    className="px-3.5 py-2.5 bg-emerald-50 dark:bg-emerald-900/20 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-900/40 rounded-2xl font-bold text-xs flex items-center gap-1.5 hover:bg-emerald-100 whitespace-nowrap"
                    title="تصدير الفواتير المعروضة إلى ملف CSV"
                  >
                    <Download size={15} /> تصدير CSV
                  </button>
                </div>

                {/* Date & Status Filters (Swipeable on Tablets) */}
                <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center gap-2 max-w-3xl mx-auto min-w-0">
                  <div className="flex-1 min-w-0 w-full">
                    <SwipeableFilterStrip className="gap-1.5 pb-0.5">
                      {(
                        [
                          { id: "ALL", label: "كل الفترات", activeCls: "bg-amber-500 text-white border-amber-600 shadow-sm" },
                          { id: "TODAY", label: "اليوم", activeCls: "bg-emerald-500 text-white border-emerald-600 shadow-sm" },
                          { id: "WEEK", label: "آخر 7 أيام", activeCls: "bg-indigo-500 text-white border-indigo-600 shadow-sm" },
                          { id: "MONTH", label: "الشهر الحالي", activeCls: "bg-blue-500 text-white border-blue-600 shadow-sm" },
                        ] as const
                      ).map((df) => (
                        <button
                          key={df.id}
                          onClick={() => setSalesDateFilter(df.id)}
                          className={`shrink-0 px-3 py-2 rounded-xl text-xs font-black transition-all border whitespace-nowrap ${
                            salesDateFilter === df.id
                              ? df.activeCls
                              : "bg-white dark:bg-slate-800 text-slate-500 border-slate-200 dark:border-slate-700"
                          }`}
                        >
                          {df.label}
                        </button>
                      ))}
                    </SwipeableFilterStrip>
                  </div>

                  <div className="flex-1 min-w-0 w-full">
                    <SwipeableFilterStrip className="gap-1.5 pb-0.5">
                      {(
                        [
                          { id: "all", label: "كل الحالات" },
                          { id: "active", label: "صالحة" },
                          { id: "returns", label: "مرتجعات" },
                          { id: "credit", label: "آجل" },
                          { id: "discounted", label: "بخصم" },
                        ] as const
                      ).map((sf) => (
                        <button
                          key={sf.id}
                          onClick={() => setSalesStatusFilter(sf.id)}
                          className={`shrink-0 px-3 py-2 rounded-xl text-[11px] font-bold transition border whitespace-nowrap ${
                            salesStatusFilter === sf.id
                              ? "bg-slate-800 dark:bg-slate-200 text-white dark:text-slate-900 border-slate-800"
                              : "bg-slate-50 dark:bg-slate-800/60 text-slate-500 border-slate-200 dark:border-slate-700"
                          }`}
                        >
                          {sf.label}
                        </button>
                      ))}
                    </SwipeableFilterStrip>
                  </div>
                </div>

                {/* Payment Method Filters */}
                <SwipeableFilterStrip className="gap-1.5 max-w-3xl mx-auto pb-0.5">
                  {(
                    [
                      { id: "all", label: "كل طرق الدفع" },
                      { id: "cash", label: "💵 كاش" },
                      { id: "visa", label: "💳 شبكة/فيزا" },
                      { id: "transfer", label: "🏦 تحويل" },
                      { id: "credit", label: "📒 آجل" },
                    ] as const
                  ).map((pf) => (
                    <button
                      key={pf.id}
                      onClick={() => setSalesPaymentFilter(pf.id)}
                      className={`shrink-0 px-3 py-1 rounded-xl text-[11px] font-bold transition border whitespace-nowrap ${
                        salesPaymentFilter === pf.id
                          ? "bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/40"
                          : "bg-white dark:bg-slate-800 text-slate-500 border-slate-200 dark:border-slate-700"
                      }`}
                    >
                      {pf.label}
                    </button>
                  ))}
                </SwipeableFilterStrip>
              </div>
              <div className="flex-1 overflow-y-auto p-4 md:p-6 custom-scrollbar">
                {filteredSales.length === 0 ? (
                  <div className="flex flex-col items-center justify-center h-full text-slate-400 dark:text-slate-600 pb-20 animate-fade-in">
                    <div className="w-24 h-24 bg-slate-200 dark:bg-slate-800 rounded-full flex items-center justify-center mb-6 shadow-inner">
                      <History
                        size={48}
                        className="opacity-40"
                        strokeWidth={1.5}
                      />
                    </div>
                    <h3 className="font-bold text-lg mb-2 text-slate-500 dark:text-slate-400">
                      {salesSearch || salesPaymentFilter !== "all" || salesStatusFilter !== "all"
                        ? "لا توجد نتائج مطابقة للفلتر"
                        : "السجل فارغ"}
                    </h3>
                  </div>
                ) : (
                  <div className="space-y-4 max-w-3xl mx-auto pb-20">
                    {filteredSales.map((sale) => {
                      const isAlreadyReturned = returnedOriginalIds.has(sale.id);
                      const isReturnMemo = Boolean(sale.isReturn);
                      return (
                        <div
                          key={sale.id}
                          className={`bg-white dark:bg-slate-900 rounded-2xl border shadow-sm hover:shadow-md transition-all duration-300 group overflow-hidden relative ${
                            isReturnMemo
                              ? "border-red-200 dark:border-red-900/50 bg-red-50/10"
                              : isAlreadyReturned
                                ? "border-amber-200 dark:border-amber-900/40 opacity-90"
                                : "border-slate-200 dark:border-slate-800 hover:border-amber-500 dark:hover:border-amber-500/50"
                          }`}
                        >
                          <div className="p-5">
                            <div className="flex justify-between items-start mb-4">
                              <div className="flex-1">
                                <button
                                  onClick={() => handleCustomerClick(sale)}
                                  disabled={
                                    !sale.customerName ||
                                    sale.customerName === "عميل نقدي"
                                  }
                                  className="text-right disabled:cursor-default group/btn flex flex-wrap items-center gap-2 mb-1"
                                >
                                  <User
                                    size={18}
                                    className="text-slate-400 group-hover/btn:text-amber-500 transition-colors"
                                  />
                                  <span className="font-black text-slate-800 dark:text-white text-lg group-hover/btn:text-amber-600 dark:group-hover/btn:text-amber-500 transition-colors">
                                    {sale.customerName || "عميل نقدي"}
                                  </span>
                                  {isReturnMemo && (
                                    <span className="text-[10px] font-black bg-red-100 dark:bg-red-900/40 text-red-600 dark:text-red-300 px-2 py-0.5 rounded-full">
                                      إشعار مرتجع
                                    </span>
                                  )}
                                  {!isReturnMemo && isAlreadyReturned && (
                                    <span className="text-[10px] font-black bg-amber-100 dark:bg-amber-900/40 text-amber-700 dark:text-amber-300 px-2 py-0.5 rounded-full">
                                      مسترجعة بالكامل
                                    </span>
                                  )}
                                </button>
                                <div className="flex flex-wrap items-center gap-2 text-[10px] text-slate-400 font-bold uppercase tracking-wider">
                                  <span className="font-mono">
                                    #{sale.id.slice(-6)}
                                  </span>
                                  <span>•</span>
                                  <span dir="ltr">
                                    {new Date(sale.date).toLocaleString("ar-EG")}
                                  </span>
                                  {sale.shiftId && (
                                    <span className="bg-amber-50 dark:bg-amber-900/20 text-amber-700 dark:text-amber-400 px-1.5 py-0.5 rounded">
                                      وردية #{sale.shiftId.slice(-4)}
                                    </span>
                                  )}
                                  {sale.id.includes("SALE-ORDER") && (
                                    <span className="bg-blue-100 text-blue-600 px-1.5 py-0.5 rounded">
                                      طلب
                                    </span>
                                  )}
                                  {sale.payments?.map((p, pi) => (
                                    <span
                                      key={pi}
                                      className="bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 px-1.5 py-0.5 rounded"
                                    >
                                      {paymentMethodLabel(p.method)}:{" "}
                                      {settings.enablePrivacyMode
                                        ? "••"
                                        : p.amount.toFixed(0)}
                                    </span>
                                  ))}
                                </div>
                              </div>
                              <div className="text-left">
                                <div
                                  className={`font-black text-2xl flex items-baseline gap-1 justify-end ${isReturnMemo ? "text-red-600" : "text-amber-600"}`}
                                >
                                  {settings.enablePrivacyMode
                                    ? "••••"
                                    : `${isReturnMemo ? "-" : ""}${Math.abs(sale.netAmount).toFixed(2)}`}{" "}
                                  <span className="text-xs font-bold text-slate-400">
                                    ج.م
                                  </span>
                                </div>
                                {(sale.discount > 0 || (sale.taxAmount || 0) > 0) && (
                                  <div className="text-[10px] text-slate-400 font-bold">
                                    {sale.discount > 0 ? `خصم ${sale.discount} ` : ""}
                                    {(sale.taxAmount || 0) > 0
                                      ? `• ضريبة ${sale.taxAmount}`
                                      : ""}
                                  </div>
                                )}
                              </div>
                            </div>

                            <div
                              onClick={() => setSelectedSaleForDetail(sale)}
                              className="cursor-pointer bg-slate-50 dark:bg-slate-800/50 hover:bg-slate-100/80 dark:hover:bg-slate-800 p-3 rounded-xl border border-slate-100 dark:border-slate-800 space-y-1 mb-4 transition"
                            >
                              <div className="flex justify-between text-[10px] text-slate-400 uppercase font-bold mb-1 px-1">
                                <span>الصنف</span>
                                <span>الإجمالي</span>
                              </div>
                              {sale.items.slice(0, 3).map((item, idx) => (
                                <div
                                  key={idx}
                                  className="flex justify-between text-slate-700 dark:text-slate-300 font-bold text-sm items-center"
                                >
                                  <div className="flex items-center gap-2">
                                    <div className="w-1.5 h-1.5 rounded-full bg-slate-300 dark:bg-slate-600"></div>
                                    <span>
                                      {item.itemName}{" "}
                                      {item.quantity > 1 && (
                                        <span className="text-slate-400 text-xs">
                                          x{item.quantity}
                                        </span>
                                      )}
                                    </span>
                                  </div>
                                  <span className="font-mono">
                                    {settings.enablePrivacyMode
                                      ? "••"
                                      : (item.price * item.quantity).toFixed(1)}
                                  </span>
                                </div>
                              ))}
                              {sale.items.length > 3 && (
                                <div className="text-center text-xs text-amber-600 font-bold pt-1">
                                  + {sale.items.length - 3} أصناف أخرى (اضغط للتفاصيل)
                                </div>
                              )}
                            </div>

                            <div className="flex flex-wrap gap-2 pt-2 border-t border-slate-50 dark:border-slate-800">
                              <button
                                onClick={() => setSelectedSaleForDetail(sale)}
                                className="px-3.5 py-2.5 bg-indigo-50 dark:bg-indigo-900/20 text-indigo-600 dark:text-indigo-300 hover:bg-indigo-100 rounded-xl text-xs font-black flex items-center gap-1.5 transition"
                              >
                                <FileText size={15} /> التفاصيل
                              </button>
                              <button
                                onClick={() => handlePrintInvoice(sale)}
                                className="flex-1 min-w-[110px] bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-amber-500 hover:text-white dark:hover:bg-amber-600 py-2.5 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition shadow-sm"
                                title={
                                  settings?.skipPreviewForBarcodeAndThermal
                                    ? "الطباعة المباشرة"
                                    : "معاينة الفاتورة"
                                }
                              >
                                <Printer size={15} />{" "}
                                {settings?.skipPreviewForBarcodeAndThermal
                                  ? "طباعة"
                                  : "معاينة الفاتورة"}
                              </button>
                              <button
                                onClick={() => handleShareSaleWhatsApp(sale)}
                                className="px-3 py-2.5 bg-emerald-50 dark:bg-emerald-900/20 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-100 rounded-xl text-xs font-bold flex items-center gap-1 transition"
                                title="مشاركة الفاتورة عبر واتساب"
                              >
                                <MessageCircle size={15} /> واتساب
                              </button>
                              {!isReturnMemo && !isAlreadyReturned && (
                                <button
                                  onClick={() =>
                                    setConfirmModalState({
                                      isOpen: true,
                                      type: "sale",
                                      id: sale.id,
                                    })
                                  }
                                  className="px-3.5 py-2.5 bg-red-50 dark:bg-red-900/10 text-red-500 hover:bg-red-100 dark:hover:bg-red-900/30 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition"
                                >
                                  <RotateCcw size={15} /> استرجاع
                                </button>
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}

          {view === "edit" && (
            <div className="absolute inset-0 z-50 bg-white dark:bg-slate-900 animate-fade-in flex flex-col w-full h-full">
              <div className="bg-slate-900 p-4 pt-[calc(1rem+env(safe-area-inset-top))] md:pt-4 flex items-center gap-3 text-white shrink-0 shadow-md">
                <button
                  onClick={() => setView("list")}
                  className="hover:bg-white/10 p-2 rounded-full transition text-slate-300 hover:text-white"
                >
                  <ArrowRight size={22} />
                </button>
                <h3 className="font-bold text-lg">
                  {editingItem.id ? "تعديل صنف" : "إضافة صنف جديد"}
                </h3>
              </div>
              <div className="flex-1 overflow-y-auto p-6 custom-scrollbar bg-slate-50 dark:bg-slate-950">
                <div className="max-w-4xl mx-auto space-y-6">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    {/* Basic Info Section */}
                    <div className="bg-white dark:bg-slate-800 p-5 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
                      <h4 className="font-bold text-slate-700 dark:text-slate-200 text-sm mb-2 flex items-center gap-2 border-b border-slate-100 dark:border-slate-700 pb-2">
                        <Tag size={16} className="text-amber-500" /> البيانات
                        الأساسية
                      </h4>

                      <div>
                        <label className="text-xs font-bold text-slate-500 dark:text-slate-400 block mb-1.5">
                          اسم الصنف
                        </label>
                        <input
                          autoFocus
                          type="text"
                          value={editingItem.name || ""}
                          onChange={(e) =>
                            setEditingItem({
                              ...editingItem,
                              name: e.target.value,
                            })
                          }
                          onKeyDown={handleEditKeyDown}
                          className="w-full p-3 bg-slate-50 dark:bg-slate-900 rounded-xl border-none outline-none focus:ring-2 focus:ring-amber-500 font-bold text-slate-800 dark:text-white transition-all"
                        />
                      </div>

                      <div>
                        <label className="text-xs font-bold text-slate-500 dark:text-slate-400 block mb-2">
                          التصنيف
                        </label>
                        <div className="flex flex-wrap gap-2">
                          {CATEGORIES.map((c) => (
                            <button
                              key={c.id}
                              onClick={() =>
                                setEditingItem({
                                  ...editingItem,
                                  category: c.id,
                                })
                              }
                              className={`px-3 py-2 rounded-lg text-xs font-bold transition-all border ${editingItem.category === c.id ? `bg-white dark:bg-slate-800 shadow-md scale-105 ${c.color} ring-1 ring-opacity-50` : "bg-slate-50 dark:bg-slate-900 text-slate-500 border-transparent hover:bg-white dark:hover:bg-slate-800"}`}
                            >
                              {c.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div>
                        <label className="text-xs font-bold text-slate-500 dark:text-slate-400 block mb-1.5">
                          الباركود {settings.inventoryBarcodePrefix ? `(البادئة: ${settings.inventoryBarcodePrefix})` : ""}
                        </label>
                        <div className="flex gap-2">
                          <div className="relative flex-1">
                            <input
                              type="text"
                              value={editingItem.baseBarcodePrefix || ""}
                              onChange={(e) =>
                                setEditingItem({
                                  ...editingItem,
                                  baseBarcodePrefix: e.target.value,
                                })
                              }
                              className="w-full p-3 pl-10 bg-slate-50 dark:bg-slate-900 rounded-xl border-none outline-none focus:ring-2 focus:ring-amber-500 font-mono font-bold text-slate-800 dark:text-white text-left dir-ltr"
                              placeholder={
                                settings.inventoryAutoGenerateSku !== false
                                  ? "توليد تلقائي عند الحفظ"
                                  : "أدخل كود الصنف (SKU)"
                              }
                            />
                            <ScanLine
                              size={18}
                              className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
                            />
                          </div>
                          <button
                            onClick={generateRandomBarcode}
                            className="p-3 bg-slate-100 dark:bg-slate-700 text-slate-500 hover:text-amber-600 rounded-xl transition"
                            title="توليد عشوائي"
                          >
                            <RefreshCw size={18} />
                          </button>
                          <button
                            onClick={() => setShowScanner(true)}
                            className="p-3 bg-slate-100 dark:bg-slate-700 text-slate-500 hover:text-blue-600 rounded-xl transition"
                            title="مسح"
                          >
                            <Scan size={18} />
                          </button>
                        </div>
                      </div>
                    </div>

                    {/* Financial & Stock Section */}
                    <div className="space-y-6">
                      <div className="bg-white dark:bg-slate-800 p-5 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
                        <h4 className="font-bold text-slate-700 dark:text-slate-200 text-sm mb-2 flex items-center gap-2 border-b border-slate-100 dark:border-slate-700 pb-2">
                          <Wallet size={16} className="text-green-500" />{" "}
                          التسعير والربح
                        </h4>

                        <div className="grid grid-cols-2 gap-4">
                          <div>
                            <label className="text-xs font-bold text-slate-500 dark:text-slate-400 block mb-1.5">
                              سعر الشراء
                            </label>
                            <div className="relative">
                              <input
                                type="number"
                                value={editingItem.purchasePrice !== undefined && !isNaN(editingItem.purchasePrice) ? editingItem.purchasePrice : ""}
                                onChange={(e) => {
                                  const val = e.target.value === "" ? 0 : parseFloat(e.target.value);
                                  setEditingItem({
                                    ...editingItem,
                                    purchasePrice: isNaN(val) ? 0 : val,
                                  });
                                }}
                                className="w-full p-3 pl-8 bg-slate-50 dark:bg-slate-900 rounded-xl border-none outline-none focus:ring-2 focus:ring-amber-500 font-bold text-slate-800 dark:text-white"
                              />
                              <span className="absolute left-3 top-1/2 -translate-y-1/2 text-[10px] font-bold text-slate-400">
                                ج.م
                              </span>
                            </div>
                          </div>
                          <div>
                            <label className="text-xs font-bold text-slate-500 dark:text-slate-400 block mb-1.5">
                              سعر البيع
                            </label>
                            <div className="relative">
                              <input
                                type="number"
                                value={editingItem.sellingPrice !== undefined && !isNaN(editingItem.sellingPrice) ? editingItem.sellingPrice : ""}
                                onChange={(e) => {
                                  const val = e.target.value === "" ? 0 : parseFloat(e.target.value);
                                  setEditingItem({
                                    ...editingItem,
                                    sellingPrice: isNaN(val) ? 0 : val,
                                  });
                                }}
                                className="w-full p-3 pl-8 bg-slate-50 dark:bg-slate-900 rounded-xl border-none outline-none focus:ring-2 focus:ring-amber-500 font-bold text-slate-800 dark:text-white"
                              />
                              <span className="absolute left-3 top-1/2 -translate-y-1/2 text-[10px] font-bold text-slate-400">
                                ج.م
                              </span>
                            </div>
                          </div>
                        </div>

                        {/* Profit Calculator & Smart Suggested Price */}
                        <div className="space-y-2">
                          <div
                            className={`p-3 rounded-xl border flex justify-between items-center ${profitStats.profit > 0 ? "bg-green-50 dark:bg-green-900/10 border-green-200 dark:border-green-800" : "bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-800"}`}
                          >
                            <div className="flex items-center gap-2 text-xs font-bold text-slate-500 dark:text-slate-400">
                              <Calculator size={14} /> هامش الربح المتوقع:
                            </div>
                            <div
                              className={`text-sm font-black ${profitStats.profit > 0 ? "text-green-600" : profitStats.profit < 0 ? "text-rose-600" : "text-slate-400"}`}
                            >
                              {profitStats.profit.toFixed(1)} ج.م{" "}
                              <span className="text-[10px] opacity-70">
                                ({profitStats.margin.toFixed(1)}%)
                              </span>
                            </div>
                          </div>
                          {(editingItem.purchasePrice || 0) > 0 && (
                            <button
                              type="button"
                              onClick={() => {
                                const marginPct = settings.inventoryDefaultProfitMargin ?? 30;
                                const suggested = Math.round(
                                  (editingItem.purchasePrice || 0) * (1 + marginPct / 100),
                                );
                                setEditingItem((prev) => ({
                                  ...prev,
                                  sellingPrice: suggested,
                                }));
                                playClick();
                              }}
                              className="w-full py-2 px-3 rounded-xl bg-amber-50 dark:bg-amber-900/20 hover:bg-amber-100 text-amber-700 dark:text-amber-300 border border-amber-200/70 dark:border-amber-800 text-xs font-black transition flex items-center justify-center gap-1.5"
                            >
                              <Sparkles size={13} />
                              تطبيق هامش الربح الافتراضي (+
                              {settings.inventoryDefaultProfitMargin ?? 30}%) ←{" "}
                              {Math.round(
                                (editingItem.purchasePrice || 0) *
                                  (1 + (settings.inventoryDefaultProfitMargin ?? 30) / 100),
                              )}{" "}
                              ج.م
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="bg-white dark:bg-slate-800 p-5 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
                        <h4 className="font-bold text-slate-700 dark:text-slate-200 text-sm mb-2 flex items-center gap-2 border-b border-slate-100 dark:border-slate-700 pb-2">
                          <Box size={16} className="text-blue-500" /> المخزون
                          والمورد
                        </h4>

                        {/* Stock Management */}
                        {!editingItem.isService && (
                          <div>
                            {editingItem.id ? (
                              <div className="bg-amber-50 dark:bg-amber-900/10 p-3 rounded-xl border border-amber-100 dark:border-amber-900/30">
                                <label className="text-xs font-bold text-amber-700 dark:text-amber-400 mb-1.5 flex items-center gap-1.5">
                                  <PackagePlus size={14} /> إضافة كمية جديدة
                                </label>
                                <input
                                  type="number"
                                  min="0"
                                  value={addQty || ""}
                                  onChange={(e) =>
                                    setAddQty(
                                      Math.max(
                                        0,
                                        parseInt(e.target.value) || 0,
                                      ),
                                    )
                                  }
                                  className="w-full p-2 bg-white dark:bg-slate-900 rounded-lg border border-amber-200 dark:border-amber-800 outline-none focus:ring-2 focus:ring-amber-500 font-bold text-center"
                                  placeholder="0"
                                />
                              </div>
                            ) : (
                              <div>
                                <label className="text-xs font-bold text-slate-500 dark:text-slate-400 block mb-1.5">
                                  الكمية الأولية
                                </label>
                                <input
                                  type="number"
                                  value={isNaN(itemInstancesCount) ? "" : itemInstancesCount}
                                  onChange={(e) => {
                                    const val = e.target.value === "" ? 0 : parseInt(e.target.value);
                                    setItemInstancesCount(isNaN(val) ? 0 : val);
                                  }}
                                  className="w-full p-3 bg-slate-50 dark:bg-slate-900 rounded-xl border-none outline-none focus:ring-2 focus:ring-amber-500 font-bold text-slate-800 dark:text-white"
                                />
                              </div>
                            )}
                          </div>
                        )}

                        <div>
                          <label className="text-xs font-bold text-slate-500 dark:text-slate-400 block mb-1.5">
                            المورد / التاجر
                          </label>
                          <div className="relative group">
                            <input
                              type="text"
                              list="suppliers-list"
                              value={editingItem.supplier || ""}
                              onChange={(e) =>
                                setEditingItem({
                                  ...editingItem,
                                  supplier: e.target.value,
                                })
                              }
                              className="w-full p-3 bg-slate-50 dark:bg-slate-900 rounded-xl border-none outline-none focus:ring-2 focus:ring-amber-500 font-bold text-slate-800 dark:text-white"
                              placeholder="اسم المورد"
                            />
                            <datalist id="suppliers-list">
                              {uniqueSuppliers.map((s) => (
                                <option key={s} value={s} />
                              ))}
                            </datalist>
                            <Truck
                              size={16}
                              className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 group-focus-within:text-amber-500 transition-colors pointer-events-none"
                            />
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Settings Toggles */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-4 border-t border-slate-200 dark:border-slate-800">
                    <button
                      type="button"
                      onClick={() =>
                        setEditingItem((prev) => ({
                          ...prev,
                          isFavorite: !prev.isFavorite,
                        }))
                      }
                      className={`p-4 rounded-xl flex items-center justify-between transition-all ${
                        editingItem.isFavorite
                          ? "bg-amber-500 text-white shadow-md"
                          : "bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-600"
                      }`}
                    >
                      <span className="font-bold text-sm flex items-center gap-1.5">
                        <Star size={16} className={editingItem.isFavorite ? "fill-white" : ""} />
                        تثبيت في المفضلة
                      </span>
                      {editingItem.isFavorite ? (
                        <ToggleRight size={24} />
                      ) : (
                        <ToggleLeft size={24} />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setEditingItem((prev) => ({
                          ...prev,
                          isService: !prev.isService,
                        }))
                      }
                      className={`p-4 rounded-xl flex items-center justify-between transition-all ${
                        editingItem.isService
                          ? "bg-amber-500 text-white shadow-md"
                          : "bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-600"
                      }`}
                    >
                      <span className="font-bold text-sm">
                        خدمة (بدون مخزون)
                      </span>
                      {editingItem.isService ? (
                        <ToggleRight size={24} />
                      ) : (
                        <ToggleLeft size={24} />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setEditingItem((prev) => ({
                          ...prev,
                          isDisabled: !prev.isDisabled,
                        }))
                      }
                      className={`p-4 rounded-xl flex items-center justify-between transition-all ${
                        editingItem.isDisabled
                          ? "bg-amber-500 text-white shadow-md"
                          : "bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-600"
                      }`}
                    >
                      <span className="font-bold text-sm">
                        تعطيل الصنف (إخفاء)
                      </span>
                      {editingItem.isDisabled ? (
                        <ToggleRight size={24} />
                      ) : (
                        <ToggleLeft size={24} />
                      )}
                    </button>
                  </div>

                  <button
                    onClick={handleSaveItem}
                    className="w-full py-4 bg-amber-600 hover:bg-amber-700 text-white rounded-xl font-bold text-lg shadow-lg flex items-center justify-center gap-2 mt-4 active:scale-95 transition-transform"
                  >
                    <Save size={20} /> حفظ البيانات
                  </button>
                </div>
              </div>
            </div>
          )}

          {view === "stocktaking" && (
            <div className="absolute inset-0 z-50 bg-slate-50 dark:bg-slate-950 flex flex-col animate-fade-in w-full h-full">
              <div className="bg-slate-900 p-4 pt-[calc(1rem+env(safe-area-inset-top))] md:pt-4 flex justify-between items-center text-white shrink-0 shadow-md z-20">
                <div className="flex items-center gap-3">
                  <button
                    onClick={() => setView("list")}
                    className="hover:bg-white/10 p-2 rounded-full transition text-slate-300 hover:text-white"
                  >
                    <ArrowRight size={22} />
                  </button>
                  <div className="bg-slate-800 p-2 rounded-xl text-amber-500">
                    <ClipboardList size={24} />
                  </div>
                  <div>
                    <h2 className="font-bold text-lg">جرد المخزون</h2>
                    <p className="text-xs text-slate-400">
                      مطابقة الكميات الفعلية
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

              {/* Dashboard Cards */}
              <div className="bg-gradient-to-br from-slate-100 to-slate-200 dark:from-slate-900 dark:to-slate-800 border-b border-slate-200 dark:border-slate-800 p-4 shrink-0 z-10 tabular-nums">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 max-w-5xl mx-auto">
                  <div className="bg-gradient-to-br from-amber-50 to-amber-100 dark:from-amber-900/30 dark:to-amber-900/10 p-3 rounded-2xl shadow-sm border border-amber-200 dark:border-amber-800 relative overflow-hidden">
                    <div className="text-[11px] text-amber-700 dark:text-amber-400 font-bold mb-1">
                      تقدم الجرد ({stocktakingStats.countedCount}/{stocktakingStats.totalTrackable})
                    </div>
                    <div className="text-xl font-black text-amber-800 dark:text-amber-500">
                      {stocktakingStats.totalScanned} <span className="text-xs font-bold">قطعة</span>
                    </div>
                  </div>
                  <div className="bg-white dark:bg-slate-900 p-3 rounded-2xl shadow-sm border border-slate-200 dark:border-slate-700">
                    <div className="text-[11px] text-green-600 font-bold mb-1">
                      مطابق
                    </div>
                    <div className="text-xl font-black text-green-600">
                      {settings.stocktakingBlindCount && !revealBlindCounts
                        ? "••"
                        : stocktakingStats.matchedItems}{" "}
                      <span className="text-xs font-bold">صنف</span>
                    </div>
                  </div>
                  <div className="bg-white dark:bg-slate-900 p-3 rounded-2xl shadow-sm border border-slate-200 dark:border-slate-700">
                    <div className="text-[11px] text-red-500 font-bold mb-1">
                      فروقات (زيادة/عجز)
                    </div>
                    <div className="text-xl font-black text-red-500">
                      {settings.stocktakingBlindCount && !revealBlindCounts ? (
                        <span className="text-sm font-bold text-slate-400">مخفي (جرد أعمى)</span>
                      ) : (
                        <>
                          {stocktakingStats.discrepancyItems}{" "}
                          <span className="text-[11px] font-bold text-slate-400">
                            (+{stocktakingStats.excessItems} / -{stocktakingStats.deficitItems})
                          </span>
                        </>
                      )}
                    </div>
                  </div>
                  <div className="bg-white dark:bg-slate-900 p-3 rounded-2xl shadow-sm border border-slate-200 dark:border-slate-700">
                    <div className="text-[11px] text-slate-500 font-bold mb-1">
                      أثر التكلفة المالي
                    </div>
                    <div
                      dir="ltr"
                      className={`text-xl font-black text-right ${stocktakingStats.netCostVariance > 0 ? "text-emerald-600" : stocktakingStats.netCostVariance < 0 ? "text-red-600" : "text-slate-700 dark:text-white"}`}
                    >
                      {settings.enablePrivacyMode ||
                      (settings.stocktakingBlindCount && !revealBlindCounts)
                        ? "••••"
                        : `${stocktakingStats.netCostVariance > 0 ? "+" : ""}${stocktakingStats.netCostVariance.toFixed(1)} ج.م`}
                    </div>
                  </div>
                </div>
              </div>

              {stocktakingNotice && (
                <div className="bg-amber-50 dark:bg-amber-950/50 border-b border-amber-200 dark:border-amber-800 px-4 py-2 text-center text-xs font-black text-amber-800 dark:text-amber-300 animate-fade-in">
                  {stocktakingNotice}
                </div>
              )}

              {/* Search & Actions Bar */}
              <div className="p-4 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 shadow-sm z-10 space-y-2.5">
                <div className="flex flex-col md:flex-row gap-2.5 items-stretch md:items-center max-w-5xl mx-auto min-w-0">
                  <div className="relative flex-1 min-w-0 w-full flex items-center gap-2">
                    <div className="relative flex-1 min-w-0">
                      <input
                        ref={stockInputRef}
                        type="text"
                        placeholder="امسح باركود أو ابحث بالاسم أو الكود..."
                        value={stocktakingSearch}
                        onChange={(e) => setStocktakingSearch(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter")
                            handleStocktakingScan(stocktakingSearch);
                        }}
                        className="w-full p-3 pl-10 bg-slate-50 dark:bg-slate-800 rounded-xl outline-none font-bold text-slate-800 dark:text-white border border-slate-200 dark:border-slate-700 focus:border-amber-500 focus:ring-2 focus:ring-amber-500/20 transition-all shadow-inner"
                        autoFocus
                      />
                      <ScanLine
                        size={18}
                        className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
                      />
                    </div>
                    <button
                      onClick={handleResetStocktaking}
                      className="min-h-[44px] min-w-[44px] p-3 bg-red-50 dark:bg-red-900/10 text-red-500 hover:bg-red-100 hover:text-red-600 rounded-xl transition shadow-sm border border-red-100 dark:border-red-900/20 flex items-center justify-center"
                      title="تصفير الجرد الحالي"
                    >
                      <ClipboardX size={20} />
                    </button>
                  </div>
                  <div className="w-full md:flex-1 min-w-0">
                    <SwipeableFilterStrip className="gap-2 pb-0.5">
                      <button
                        type="button"
                        onClick={() =>
                          setStocktakingStep((prev) =>
                            prev === 1 ? 5 : prev === 5 ? 10 : 1,
                          )
                        }
                        className="shrink-0 min-h-[44px] px-3.5 py-2.5 rounded-xl font-black text-xs flex items-center justify-center gap-1 transition border bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 tabular-nums"
                        title="تبديل خطوة الزيادة والنقص السريعة"
                      >
                        خطوة: {stocktakingStep}
                      </button>
                      <button
                        onClick={() => setStocktakingShowAll((prev) => !prev)}
                        className={`shrink-0 min-h-[44px] px-3.5 py-2.5 rounded-xl font-bold text-xs flex items-center justify-center gap-1.5 transition border ${stocktakingShowAll ? "bg-indigo-50 dark:bg-indigo-900/20 text-indigo-700 dark:text-indigo-300 border-indigo-200 dark:border-indigo-800" : "bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700"}`}
                      >
                        <Filter size={15} />
                        {stocktakingShowAll ? "كل الأصناف" : "الممسوح فقط"}
                      </button>
                      {settings.stocktakingBlindCount && (
                        <button
                          onClick={() => setRevealBlindCounts((v) => !v)}
                          className={`shrink-0 min-h-[44px] px-3.5 py-2.5 rounded-xl font-bold text-xs flex items-center justify-center gap-1.5 transition border ${revealBlindCounts ? "bg-emerald-50 text-emerald-700 border-emerald-200" : "bg-amber-50 text-amber-700 border-amber-200"}`}
                        >
                          {revealBlindCounts ? <EyeOff size={15} /> : <Eye size={15} />}
                          {revealBlindCounts ? "إخفاء الرصيد" : "كشف الرصيد"}
                        </button>
                      )}
                      <button
                        onClick={handlePrintStocktakingReport}
                        className="shrink-0 min-h-[44px] px-3.5 py-2.5 bg-slate-800 hover:bg-slate-700 text-white rounded-xl font-bold text-xs flex items-center gap-1.5 shadow-sm"
                      >
                        <FileText size={16} /> طباعة التقرير
                      </button>
                      <button
                        onClick={() => setShowScanner(true)}
                        className="shrink-0 min-h-[44px] px-4 py-2.5 bg-amber-600 text-white rounded-xl shadow-lg hover:bg-amber-700 transition flex items-center gap-2"
                      >
                        <Scan size={20} />
                      </button>
                    </SwipeableFilterStrip>
                  </div>
                </div>

                <SwipeableFilterStrip className="gap-2 max-w-5xl mx-auto pb-0.5">
                  {[
                    { id: "all", label: `الكل (${stocktakingStats.allRows.length})` },
                    { id: "uncounted", label: `لم يُجرد (${stocktakingStats.uncountedItems})` },
                    { id: "discrepancies", label: `فروقات (${stocktakingStats.discrepancyItems})` },
                    { id: "exact", label: `مطابق (${stocktakingStats.matchedItems})` },
                    { id: "excess", label: `زيادة (${stocktakingStats.excessItems})` },
                    { id: "deficit", label: `عجز (${stocktakingStats.deficitItems})` },
                  ].map((tab) => (
                    <button
                      key={tab.id}
                      onClick={() => setStocktakingFilter(tab.id as any)}
                      className={`shrink-0 px-3.5 py-2 rounded-lg text-xs font-black whitespace-nowrap border transition ${stocktakingFilter === tab.id ? "bg-amber-500 text-white border-amber-600 shadow-sm" : "bg-slate-50 dark:bg-slate-800 text-slate-500 border-slate-200 dark:border-slate-700"}`}
                    >
                      {tab.label}
                    </button>
                  ))}
                  <div className="w-px h-5 bg-slate-200 dark:bg-slate-700 mx-1 shrink-0" />
                  <button
                    onClick={() => setStocktakingCategory("ALL")}
                    className={`shrink-0 px-3.5 py-2 rounded-lg text-xs font-bold whitespace-nowrap border transition ${stocktakingCategory === "ALL" ? "bg-slate-800 text-white border-slate-800" : "bg-white dark:bg-slate-800 text-slate-500 border-slate-200 dark:border-slate-700"}`}
                  >
                    كل الأقسام
                  </button>
                  {CATEGORIES.filter((c) => c.id !== "service").map((c) => (
                    <button
                      key={c.id}
                      onClick={() => setStocktakingCategory(c.id)}
                      className={`shrink-0 px-3.5 py-2 rounded-lg text-xs font-bold whitespace-nowrap border transition ${stocktakingCategory === c.id ? "bg-slate-800 text-white border-slate-800" : "bg-white dark:bg-slate-800 text-slate-500 border-slate-200 dark:border-slate-700"}`}
                    >
                      {c.label}
                    </button>
                  ))}
                </SwipeableFilterStrip>
              </div>

              <div className="flex-1 overflow-y-auto p-4 custom-scrollbar bg-slate-50 dark:bg-slate-950">
                <div className="max-w-5xl mx-auto pb-20">
                  {stocktakingStats.itemsList.length === 0 ? (
                    <div className="flex flex-col items-center justify-center py-20 text-slate-400 dark:text-slate-600 animate-fade-in">
                      <div className="w-24 h-24 bg-slate-200 dark:bg-slate-800 rounded-full flex items-center justify-center mb-6 shadow-inner">
                        <Box
                          size={48}
                          className="opacity-40"
                          strokeWidth={1.5}
                        />
                      </div>
                      <h3 className="font-bold text-lg mb-1">
                        {stocktakingShowAll ? "لا توجد أصناف مطابقة" : "ابدأ المسح"}
                      </h3>
                      <p className="text-xs opacity-70">
                        قم بمسح الباركود أو إدخال الكمية الفعلية يدوياً لكل صنف.
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {stocktakingStats.itemsList.map((item) => {
                        const isUncounted = item.scannedQty === null;
                        const scannedVal = item.scannedQty ?? 0;
                        const diff = isUncounted ? 0 : scannedVal - item.systemQty;
                        const hideSystem = Boolean(
                          settings.stocktakingBlindCount && !revealBlindCounts,
                        );
                        const varianceWarningPct = settings.stocktakingVarianceWarningPct ?? 10;
                        const variancePct =
                          !isUncounted && diff !== 0
                            ? item.systemQty > 0
                              ? (Math.abs(diff) / item.systemQty) * 100
                              : 100
                            : 0;
                        const isCriticalVariance =
                          !isUncounted &&
                          !hideSystem &&
                          diff !== 0 &&
                          variancePct >= varianceWarningPct;
                        const percent = hideSystem
                          ? isUncounted
                            ? 0
                            : 100
                          : !isUncounted && item.systemQty > 0
                            ? Math.min(100, (scannedVal / item.systemQty) * 100)
                            : !isUncounted && scannedVal === 0 && item.systemQty === 0
                              ? 100
                              : 0;
                        const isExact = item.status === "exact";

                        return (
                          <div
                            key={item.code}
                            className={`bg-white dark:bg-slate-800 rounded-2xl border shadow-sm transition-all animate-slide-up group overflow-hidden relative ${isUncounted ? "border-slate-200 dark:border-slate-700" : hideSystem ? "border-amber-300 dark:border-amber-700" : isExact ? "border-emerald-300 dark:border-emerald-800/70" : diff > 0 ? "border-amber-300 dark:border-amber-800/60 bg-amber-50/20 dark:bg-amber-950/10" : "border-red-300 dark:border-red-900/60 bg-red-50/20 dark:bg-red-950/10"}`}
                          >
                            <div className="flex flex-col md:flex-row items-center p-4 gap-4 tabular-nums">
                              <div className="flex-1 w-full md:w-auto">
                                <div className="flex justify-between items-start gap-2">
                                  <div>
                                    <div className="font-bold text-slate-800 dark:text-white text-base line-clamp-1">
                                      {item.itemName}
                                    </div>
                                    <div className="flex items-center gap-2 mt-1 flex-wrap">
                                      <span className="text-xs font-mono text-slate-500 bg-slate-100 dark:bg-slate-700 px-1.5 py-0.5 rounded border border-slate-200 dark:border-slate-600">
                                        {item.code}
                                      </span>
                                      <span className="text-[10px] text-slate-400">
                                        {item.category}
                                      </span>
                                      {isCriticalVariance && (
                                        <span className="text-[10px] font-black px-1.5 py-0.5 rounded bg-rose-100 text-rose-700 dark:bg-rose-900/30 dark:text-rose-300">
                                          فرق حرج ({Math.round(variancePct)}%)
                                        </span>
                                      )}
                                    </div>
                                  </div>

                                  {isUncounted ? (
                                    <span className="bg-slate-100 dark:bg-slate-700 text-slate-500 dark:text-slate-300 px-2 py-1 rounded-lg text-xs font-bold shrink-0">
                                      لم يُجرد
                                    </span>
                                  ) : hideSystem ? (
                                    <span className="bg-amber-100 text-amber-800 px-2 py-1 rounded-lg text-xs font-bold shrink-0">
                                      تم العد ✓
                                    </span>
                                  ) : isExact ? (
                                    <span className="bg-green-100 text-green-700 px-2 py-1 rounded-lg text-xs font-bold flex items-center gap-1 shrink-0">
                                      <Check size={12} /> مطابق
                                    </span>
                                  ) : (
                                    <span
                                      className={`px-2 py-1 rounded-lg text-xs font-black shadow-sm shrink-0 ${diff > 0 ? "bg-amber-100 text-amber-700" : "bg-red-100 text-red-700"}`}
                                    >
                                      {diff > 0 ? `+${diff}` : diff}
                                    </span>
                                  )}
                                </div>
                              </div>

                              <div className="flex items-center gap-3 w-full md:w-auto justify-between md:justify-end bg-slate-50/50 dark:bg-slate-900/50 p-2 rounded-xl border border-slate-100 dark:border-slate-700">
                                <div className="text-center px-2 border-l border-slate-200 dark:border-slate-600 pl-4">
                                  <div className="text-[10px] text-slate-400 font-bold mb-0.5">
                                    النظام
                                  </div>
                                  <div className="font-bold text-slate-600 dark:text-slate-300 text-lg">
                                    {hideSystem ? "••" : item.systemQty}
                                  </div>
                                </div>

                                <div className="flex items-center gap-2">
                                  {isUncounted && (
                                    <button
                                      type="button"
                                      onClick={() => setStocktakingQtyDirect(item.code, 0)}
                                      className="px-3 min-w-[44px] min-h-[44px] rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-600 text-xs font-black text-slate-500 hover:border-amber-400 hover:text-amber-600"
                                      title="تأكيد الكمية صفر"
                                    >
                                      0
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => updateStocktakingQty(item.code, -stocktakingStep)}
                                    className="min-w-[44px] min-h-[44px] px-2 rounded-xl bg-white dark:bg-slate-800 shadow-sm border border-slate-200 dark:border-slate-600 hover:border-red-300 text-slate-600 dark:text-slate-300 hover:text-red-500 flex items-center justify-center gap-0.5 transition active:scale-95 font-black text-xs"
                                    title={`إنقاص بمقدار ${stocktakingStep}`}
                                  >
                                    <Minus size={16} />
                                    {stocktakingStep > 1 && <span>{stocktakingStep}</span>}
                                  </button>
                                  <div className="text-center w-16">
                                    <div className="text-[10px] text-slate-400 font-bold mb-0.5">
                                      الفعلي
                                    </div>
                                    <input
                                      type="number"
                                      min="0"
                                      placeholder="—"
                                      value={item.scannedQty === null ? "" : item.scannedQty}
                                      onChange={(e) => {
                                        const val = e.target.value;
                                        setStocktakingQtyDirect(
                                          item.code,
                                          val === "" ? null : parseInt(val),
                                        );
                                      }}
                                      className={`w-full text-center text-lg font-black bg-white dark:bg-slate-800 rounded-lg border border-slate-200 dark:border-slate-700 py-1.5 outline-none focus:border-amber-500 ${isUncounted ? "text-slate-400" : isExact ? "text-green-600" : diff > 0 ? "text-amber-600" : "text-red-600"}`}
                                    />
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() => updateStocktakingQty(item.code, stocktakingStep)}
                                    className="min-w-[44px] min-h-[44px] px-2 rounded-xl bg-white dark:bg-slate-800 shadow-sm border border-slate-200 dark:border-slate-600 hover:border-green-300 text-slate-600 dark:text-slate-300 hover:text-green-500 flex items-center justify-center gap-0.5 transition active:scale-95 font-black text-xs"
                                    title={`زيادة بمقدار ${stocktakingStep}`}
                                  >
                                    <Plus size={16} />
                                    {stocktakingStep > 1 && <span>{stocktakingStep}</span>}
                                  </button>
                                </div>
                              </div>
                            </div>

                            <div className="h-1.5 w-full bg-slate-100 dark:bg-slate-900">
                              <div
                                className={`h-full transition-all duration-500 ease-out ${isUncounted ? "bg-slate-300" : isExact ? "bg-green-500" : diff > 0 ? "bg-amber-500" : "bg-red-500"}`}
                                style={{ width: `${percent}%`, opacity: 0.85 }}
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
              <div className="p-4 bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 shrink-0 shadow-[0_-4px_20px_rgba(0,0,0,0.05)] z-20">
                <button
                  onClick={() => setShowCommitStockModal(true)}
                  disabled={stocktakingStats.countedCount === 0}
                  className="w-full py-4 bg-amber-600 hover:bg-amber-700 disabled:opacity-50 disabled:cursor-not-allowed text-white rounded-xl font-bold text-lg shadow-lg shadow-amber-600/20 flex items-center justify-center gap-2 transition active:scale-95"
                >
                  <CheckCircle2 size={24} /> اعتماد الجرد وتحديث المخزون ({stocktakingStats.countedCount} صنف)
                  {settings.stocktakingUncountedAction === "zero" && stocktakingStats.uncountedItems > 0 && (
                    <span className="text-xs font-black bg-white/20 px-2 py-0.5 rounded-md">
                      + تصفير {stocktakingStats.uncountedItems}
                    </span>
                  )}
                </button>
              </div>
            </div>
          )}

          {view === "history" && historyItem && (
            <div className="absolute inset-0 z-50 flex flex-col bg-slate-50 dark:bg-slate-950 overflow-hidden animate-fade-in w-full h-full">
              <div className="bg-slate-900 p-4 pt-[calc(1rem+env(safe-area-inset-top))] md:pt-4 flex justify-between items-center text-white shrink-0 shadow-md z-20">
                <div className="flex items-center gap-3">
                  <button
                    onClick={() => setView("list")}
                    className="hover:bg-white/10 p-2 rounded-full transition text-slate-300 hover:text-white"
                  >
                    <ArrowRight size={22} />
                  </button>
                  <div className="bg-slate-800 p-2 rounded-xl text-amber-500">
                    <History size={24} />
                  </div>
                  <div>
                    <h2 className="font-bold text-lg">تاريخ الصنف</h2>
                    <p className="text-xs text-slate-400">
                      بطاقة الصنف وحركة المخزون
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
              <div className="flex-1 p-4 md:p-6 overflow-y-auto">
                <div className="max-w-4xl mx-auto space-y-6">
                  <div className="flex items-center gap-4 mb-6">
                    <div>
                      <h2 className="text-2xl font-black text-slate-800 dark:text-white">
                        {historyItem.name}
                      </h2>
                      <p className="text-sm text-slate-500">
                        بطاقة الصنف وحركة المخزون
                      </p>
                    </div>
                  </div>
                  <div className="grid grid-cols-3 gap-4">
                    <div className="bg-white dark:bg-slate-800 p-4 rounded-2xl shadow-sm border border-slate-200 dark:border-slate-700 text-center">
                      <div className="text-sm text-slate-400 mb-1">
                        الكمية الحالية
                      </div>
                      <div className="text-3xl font-black text-amber-600">
                        {historyItem.isService
                          ? "∞"
                          : historyItem.instances.filter(
                              (i) => i.status === "available",
                            ).length}
                      </div>
                    </div>
                    <div className="bg-white dark:bg-slate-800 p-4 rounded-2xl shadow-sm border border-slate-200 dark:border-slate-700 text-center">
                      <div className="text-sm text-slate-400 mb-1">
                        تكلفة الشراء
                      </div>
                      <div className="text-3xl font-black text-slate-700 dark:text-slate-300">
                        {historyItem.purchasePrice}
                      </div>
                    </div>
                    <div className="bg-white dark:bg-slate-800 p-4 rounded-2xl shadow-sm border border-slate-200 dark:border-slate-700 text-center">
                      <div className="text-sm text-slate-400 mb-1">المورد</div>
                      <div className="text-xl font-bold text-slate-700 dark:text-slate-300 truncate">
                        {historyItem.supplier || "غير محدد"}
                      </div>
                    </div>
                  </div>
                  <div className="bg-white dark:bg-slate-800 rounded-2xl shadow-sm border border-slate-200 dark:border-slate-700 overflow-hidden">
                    <div className="p-4 border-b border-slate-100 dark:border-slate-700 flex justify-between items-center">
                      <h3 className="font-bold">سجل الحركة (Log)</h3>
                      <button
                        onClick={() => handleConvertToRemnant(historyItem, 1)}
                        className="text-xs bg-indigo-50 text-indigo-600 px-3 py-1.5 rounded-lg font-bold flex items-center gap-1 hover:bg-indigo-100"
                      >
                        <Scissors size={14} /> تحويل لفضلة
                      </button>
                    </div>
                    <div className="divide-y divide-slate-100 dark:divide-slate-800">
                      {historyItem.movements
                        ?.slice()
                        .reverse()
                        .map((move, idx) => (
                          <div
                            key={idx}
                            className="p-4 flex justify-between items-center"
                          >
                            <div>
                              <div className="flex items-center gap-2">
                                <span
                                  className={`w-2 h-2 rounded-full ${move.type === "sale" ? "bg-red-500" : move.type === "purchase" ? "bg-green-500" : "bg-amber-500"}`}
                                ></span>
                                <span className="font-bold text-sm text-slate-800 dark:text-white">
                                  {move.description}
                                </span>
                              </div>
                              <div className="text-xs text-slate-400 mt-1">
                                {new Date(move.date).toLocaleString("ar-EG")}
                              </div>
                            </div>
                            <div
                              className={`font-black ${move.type === "sale" || move.type === "scrap" ? "text-red-500" : "text-green-500"}`}
                            >
                              {move.type === "sale" || move.type === "scrap"
                                ? "-"
                                : "+"}
                              {move.quantity}
                            </div>
                          </div>
                        ))}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      <QRScannerModal
        isOpen={showScanner}
        onClose={() => setShowScanner(false)}
        onScan={handleScanResult}
        allowContinuous={view === "pos" || view === "stocktaking"}
      />
      <QuickReturnModal
        isOpen={showReturnModal}
        onClose={() => {
          setShowReturnModal(false);
          if (initialShowReturn) onClose();
        }}
        inventory={inventory}
        sales={sales}
        onTransaction={(newInv, newSales) => onTransaction?.(newInv, newSales)}
        activeShiftId={currentShift?.id}
      />
      <ConfirmModal
        isOpen={confirmModalState.isOpen}
        title={
          confirmModalState.type === "checkoutPrint"
            ? "إتمام البيع"
            : confirmModalState.type === "item"
              ? "حذف صنف"
              : confirmModalState.type === "sale"
                ? "مرتجع فاتورة"
                : confirmModalState.type === "cartItem"
                  ? "حذف من السلة"
                  : confirmModalState.type === "clearCart"
                    ? "تفريغ السلة"
                    : confirmModalState.type === "commitStock"
                      ? "تسوية المخزون"
                      : "استرجاع منتج مباع"
        }
        message={
          confirmModalState.type === "checkoutPrint"
            ? "تمت العملية بنجاح. هل تريد طباعة الفاتورة؟"
            : confirmModalState.type === "item"
              ? "هل أنت متأكد من حذف هذا الصنف؟"
              : confirmModalState.type === "sale"
                ? "استرجاع الفاتورة؟"
                : confirmModalState.type === "cartItem"
                  ? "هل أنت متأكد من حذف هذا المنتج من السلة؟"
                  : confirmModalState.type === "clearCart"
                    ? `هل أنت متأكد من تفريغ جميع الأصناف (${cartTotalPieces} قطعة) من السلة؟`
                    : confirmModalState.type === "commitStock"
                      ? "سيتم تعديل كميات المخزون في النظام لتطابق الجرد الحالي. هل أنت متأكد؟"
                      : "استرجاع للمخزون؟"
        }
        confirmText={
          confirmModalState.type === "checkoutPrint"
            ? "نعم، طباعة"
            : confirmModalState.type === "clearCart"
              ? "نعم، تفريغ"
              : "تأكيد"
        }
        variant={
          confirmModalState.type === "checkoutPrint" ||
          confirmModalState.type === "returnInstance" ||
          confirmModalState.type === "commitStock"
            ? "success"
            : "danger"
        }
        onConfirm={executeConfirmAction}
        onCancel={() =>
          setConfirmModalState({ isOpen: false, type: "item", id: null })
        }
        zIndex={90}
        cancelText={
          confirmModalState.type === "checkoutPrint" ? "لا، شكراً" : "إلغاء"
        }
      />
      <PrintPreviewModal
        isOpen={showPrintPreview}
        onClose={() => setShowPrintPreview(false)}
        htmlContent={printContent}
        title={printTitle}
        category={
          printTitle.includes("باركود") || printTitle.includes("ملصق")
            ? "barcode"
            : printTitle.includes("جرد")
              ? "document"
              : "thermal"
        }
        windowContext={
          printTitle.includes("باركود") || printTitle.includes("ملصق")
            ? "inventory_barcode"
            : printTitle.includes("جرد")
              ? "inventory_stocktaking"
              : "inventory_receipt"
        }
        defaultFormat={printFormat}
        onConfirmPrint={() => {
          setShowPrintPreview(false);
        }}
        customActions={
          (printTitle.includes("باركود") || printTitle.includes("ملصق")) &&
          (selectedItemForPrint || printItemsBatch.length > 0) ? (
            <button
              onClick={() =>
                setBarcodeType((prev) => (prev === "qr" ? "linear" : "qr"))
              }
              className="p-2 text-indigo-400 hover:bg-slate-700 hover:text-white rounded-lg transition border border-transparent hover:border-slate-600 flex items-center gap-1"
              title="تبديل النمط"
            >
              {barcodeType === "linear" ? (
                <QrCode size={18} />
              ) : (
                <ScanLine size={18} />
              )}
            </button>
          ) : null
        }
      />
      {showExternalItem && (
        <div className="fixed inset-0 z-[100] bg-black/70 flex items-center justify-center p-4 animate-fade-in">
          <div className="bg-white dark:bg-slate-800 p-6 rounded-2xl w-full max-w-sm shadow-xl">
            <h3 className="font-bold text-lg text-slate-800 dark:text-white mb-4 flex items-center gap-2">
              <PackagePlus size={20} className="text-indigo-500" /> إضافة خدمة /
              خارجي
            </h3>
            <form onSubmit={handleAddExternalItem} className="space-y-3">
              <input
                autoFocus
                type="text"
                placeholder="اسم الخدمة / المنتج..."
                value={extItemName}
                onChange={(e) => setExtItemName(e.target.value)}
                className="w-full p-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 outline-none focus:ring-2 focus:ring-indigo-500 font-black text-black dark:text-white"
                required
              />
              <div className="relative">
                <input
                  type="number"
                  placeholder="السعر"
                  value={extItemPrice}
                  onChange={(e) => setExtItemPrice(e.target.value)}
                  className="w-full p-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 outline-none focus:ring-2 focus:ring-indigo-500 font-black pl-8 text-black dark:text-white"
                  required
                />
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-400">
                  ج.م
                </span>
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setExtItemType("general")}
                  className={`flex-1 py-2 text-xs font-bold rounded-lg border ${extItemType === "general" ? "bg-indigo-100 border-indigo-300 text-indigo-700" : "bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700"}`}
                >
                  منتج عام
                </button>
                <button
                  type="button"
                  onClick={() => setExtItemType("service")}
                  className={`flex-1 py-2 text-xs font-bold rounded-lg border ${extItemType === "service" ? "bg-indigo-100 border-indigo-300 text-indigo-700" : "bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700"}`}
                >
                  خدمة
                </button>
              </div>
              <div className="flex gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowExternalItem(false)}
                  className="flex-1 py-3 bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300 rounded-xl font-bold"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  className="flex-[2] py-3 bg-indigo-600 text-white rounded-xl font-bold hover:bg-indigo-700"
                >
                  إضافة للسلة
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      <PaymentModal
        isOpen={showPaymentModal}
        onClose={() => setShowPaymentModal(false)}
        totalAmount={posTotals.finalNet}
        hasCustomerInfo={!!(customerName.trim() || customerPhone.trim())}
        onConfirm={handleConfirmPayment}
      />
      {showHeldOrders && (
        <div className="fixed inset-0 z-[100] bg-black/70 flex items-center justify-center p-4 animate-fade-in">
          <div className="bg-white dark:bg-slate-800 p-6 rounded-2xl w-full max-w-md shadow-xl border border-slate-200 dark:border-slate-700 max-h-[80vh] flex flex-col">
            <div className="flex justify-between items-center mb-4">
              <h3 className="font-bold text-lg text-slate-800 dark:text-white flex items-center gap-2">
                <List size={20} className="text-blue-500" /> فواتير معلقة (
                {heldOrders.filter((h) => !h.isDeleted).length})
              </h3>
              <button
                onClick={() => setShowHeldOrders(false)}
                className="p-2 text-slate-400 hover:text-red-500"
              >
                <X size={20} />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto space-y-3 custom-scrollbar">
              {heldOrders.filter((h) => !h.isDeleted).length > 0 ? (
                heldOrders
                  .filter((h) => !h.isDeleted)
                  .map((order) => (
                    <div
                      key={order.id}
                      className="bg-slate-50 dark:bg-slate-900 p-3 rounded-xl border border-slate-200 dark:border-slate-700 flex justify-between items-center"
                    >
                      <div>
                        <div className="font-bold text-slate-800 dark:text-white">
                          {order.customerName}
                        </div>
                        <div className="text-xs text-slate-500">
                          {order.items.length} أصناف •{" "}
                          {new Date(order.date).toLocaleTimeString("ar-EG", {
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                        </div>
                        {order.note && (
                          <div className="text-[10px] text-amber-600 bg-amber-50 dark:bg-amber-900/20 px-1 rounded mt-1 inline-block">
                            {order.note}
                          </div>
                        )}
                      </div>
                      <div className="flex gap-2">
                        <button
                          onClick={() => handleRetrieveOrder(order)}
                          className="p-2 bg-blue-100 text-blue-600 rounded-lg hover:bg-blue-200"
                        >
                          <PlayCircle size={18} />
                        </button>
                        <button
                          onClick={() => handleDeleteHeldOrder(order.id)}
                          className="p-2 bg-red-100 text-red-600 rounded-lg hover:bg-red-200"
                        >
                          <Trash2 size={18} />
                        </button>
                      </div>
                    </div>
                  ))
              ) : (
                <div className="text-center text-slate-400 py-10">
                  لا توجد فواتير معلقة
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Quick Stock Adjustment Modal */}
      {quickAdjustItem && (
        <div className="fixed inset-0 z-[110] bg-black/70 backdrop-blur-sm flex items-center justify-center p-4 animate-fade-in">
          <div className="bg-white dark:bg-slate-800 p-6 rounded-2xl w-full max-w-md shadow-2xl border border-slate-200 dark:border-slate-700">
            <div className="flex justify-between items-center mb-4">
              <h3 className="font-black text-lg text-slate-800 dark:text-white">
                تسوية سريعة — {quickAdjustItem.name}
              </h3>
              <button
                onClick={() => setQuickAdjustItem(null)}
                className="p-1.5 text-slate-400 hover:text-red-500 rounded-lg"
              >
                <X size={20} />
              </button>
            </div>
            <form onSubmit={handleQuickStockAdjustSubmit} className="space-y-4">
              <div className="grid grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={() => setQuickAdjustMode("add")}
                  className={`py-2.5 rounded-xl text-xs font-black border transition ${quickAdjustMode === "add" ? "bg-emerald-500 text-white border-emerald-600" : "bg-slate-50 dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700"}`}
                >
                  + توريد
                </button>
                <button
                  type="button"
                  onClick={() => setQuickAdjustMode("remove")}
                  className={`py-2.5 rounded-xl text-xs font-black border transition ${quickAdjustMode === "remove" ? "bg-amber-500 text-white border-amber-600" : "bg-slate-50 dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700"}`}
                >
                  - خصم تسوية
                </button>
                <button
                  type="button"
                  onClick={() => setQuickAdjustMode("scrap")}
                  className={`py-2.5 rounded-xl text-xs font-black border transition ${quickAdjustMode === "scrap" ? "bg-red-500 text-white border-red-600" : "bg-slate-50 dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700"}`}
                >
                  تالف / هالك
                </button>
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-500 mb-1">الكمية</label>
                <input
                  type="number"
                  min="1"
                  autoFocus
                  value={quickAdjustQty}
                  onChange={(e) => setQuickAdjustQty(e.target.value)}
                  className="w-full p-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-black text-center text-lg text-slate-800 dark:text-white outline-none focus:border-amber-500"
                  required
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-500 mb-1">ملاحظة / السبب (اختياري)</label>
                <input
                  type="text"
                  value={quickAdjustNote}
                  onChange={(e) => setQuickAdjustNote(e.target.value)}
                  placeholder="مثال: فاتورة شراء #12 أو تلف مخزني"
                  className="w-full p-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-bold text-sm text-slate-800 dark:text-white outline-none focus:border-amber-500"
                />
              </div>
              <div className="flex gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setQuickAdjustItem(null)}
                  className="flex-1 py-3 bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-200 rounded-xl font-bold"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  className="flex-[2] py-3 bg-amber-500 hover:bg-amber-600 text-white rounded-xl font-black shadow-lg"
                >
                  حفظ وتحديث المخزون
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Close Shift / Z-Report Modal */}
      {showCloseShiftModal && currentShift && activeShiftStats && (
        <div className="fixed inset-0 z-[110] bg-black/70 backdrop-blur-sm flex items-center justify-center p-4 animate-fade-in">
          <div className="bg-white dark:bg-slate-800 p-6 rounded-3xl w-full max-w-md shadow-2xl border border-slate-200 dark:border-slate-700 max-h-[90vh] overflow-y-auto">
            <div className="flex justify-between items-center mb-4">
              <h3 className="font-black text-lg text-slate-800 dark:text-white flex items-center gap-2">
                <Clock size={20} className="text-amber-500" /> إغلاق الوردية (Z-Report)
              </h3>
              <button
                onClick={() => setShowCloseShiftModal(false)}
                className="p-1.5 text-slate-400 hover:text-red-500 rounded-lg"
              >
                <X size={20} />
              </button>
            </div>
            <div className="space-y-2 text-xs bg-slate-50 dark:bg-slate-900 p-4 rounded-2xl border border-slate-200 dark:border-slate-700 mb-4">
              <div className="flex justify-between"><span className="text-slate-500">افتتاحية الدرج</span><span className="font-black">{currentShift.openingCash.toFixed(2)} ج.م</span></div>
              <div className="flex justify-between"><span className="text-slate-500">عدد الفواتير</span><span className="font-black">{activeShiftStats.salesCount}</span></div>
              <div className="flex justify-between"><span className="text-slate-500">مبيعات نقدية (كاش)</span><span className="font-black text-emerald-600">+{activeShiftStats.cashSalesTotal.toFixed(2)} ج.م</span></div>
              <div className="flex justify-between"><span className="text-slate-500">بطاقة / فيزا</span><span className="font-black">{activeShiftStats.cardSalesTotal.toFixed(2)} ج.م</span></div>
              <div className="flex justify-between"><span className="text-slate-500">تحويل / محفظة</span><span className="font-black">{activeShiftStats.transferSalesTotal.toFixed(2)} ج.م</span></div>
              <div className="flex justify-between"><span className="text-slate-500">آجل (على الحساب)</span><span className="font-black">{activeShiftStats.creditSalesTotal.toFixed(2)} ج.م</span></div>
              {activeShiftStats.returnsTotal > 0 && (
                <div className="flex justify-between text-red-500"><span>مرتجعات</span><span className="font-black">-{activeShiftStats.returnsTotal.toFixed(2)} ج.م</span></div>
              )}
              <div className="border-t border-slate-200 dark:border-slate-700 pt-2 mt-2 flex justify-between text-sm">
                <span className="font-black">النقدية المتوقعة بالدرج</span>
                <span className="font-black text-amber-600">{activeShiftStats.expectedCash.toFixed(2)} ج.م</span>
              </div>
            </div>

            <div className="space-y-3 mb-5">
              <div>
                <label className="block text-xs font-bold text-slate-500 mb-1">الجرد الفعلي للنقدية بالدرج (ج.م)</label>
                <input
                  type="number"
                  value={closeShiftActualCash}
                  onChange={(e) => setCloseShiftActualCash(e.target.value)}
                  className="w-full p-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-black text-center text-lg text-slate-800 dark:text-white outline-none focus:border-amber-500"
                />
                {(() => {
                  const actual = parseFloat(closeShiftActualCash) || 0;
                  const diff = Math.round((actual - activeShiftStats.expectedCash) * 100) / 100;
                  return (
                    <div className={`text-xs font-black text-center mt-1.5 ${diff === 0 ? "text-emerald-600" : diff > 0 ? "text-blue-600" : "text-red-600"}`}>
                      {diff === 0 ? "الدرج مطابق تماماً" : diff > 0 ? `زيادة بالدرج: +${diff.toFixed(2)} ج.م` : `عجز بالدرج: ${diff.toFixed(2)} ج.م`}
                    </div>
                  );
                })()}
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-500 mb-1">ملاحظات الإغلاق (اختياري)</label>
                <input
                  type="text"
                  value={closeShiftNotes}
                  onChange={(e) => setCloseShiftNotes(e.target.value)}
                  placeholder="مثال: استلام الوردية التالية..."
                  className="w-full p-2.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-bold text-sm text-slate-800 dark:text-white outline-none focus:border-amber-500"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                onClick={() => handleCloseShift(false)}
                className="py-3 bg-slate-800 hover:bg-slate-700 text-white rounded-xl font-bold text-sm transition"
              >
                إغلاق وحفظ فقط
              </button>
              <button
                onClick={() => handleCloseShift(true)}
                className="py-3 bg-amber-500 hover:bg-amber-600 text-white rounded-xl font-black text-sm flex items-center justify-center gap-1.5 shadow-lg transition"
              >
                <Printer size={16} /> إغلاق وطباعة Z
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Shift History Modal */}
      {showShiftHistoryModal && (
        <div className="fixed inset-0 z-[110] bg-black/70 backdrop-blur-sm flex items-center justify-center p-4 animate-fade-in">
          <div className="bg-white dark:bg-slate-800 p-6 rounded-3xl w-full max-w-lg shadow-2xl border border-slate-200 dark:border-slate-700 max-h-[85vh] flex flex-col">
            <div className="flex justify-between items-center mb-4">
              <h3 className="font-black text-lg text-slate-800 dark:text-white flex items-center gap-2">
                <History size={20} className="text-amber-500" /> سجل الورديات السابقة
              </h3>
              <button
                onClick={() => setShowShiftHistoryModal(false)}
                className="p-1.5 text-slate-400 hover:text-red-500 rounded-lg"
              >
                <X size={20} />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto space-y-3 custom-scrollbar">
              {shiftHistory.length === 0 ? (
                <div className="text-center text-slate-400 py-10">لا توجد ورديات مغلقة بعد</div>
              ) : (
                shiftHistory.map((sh) => (
                  <div
                    key={sh.id}
                    className="bg-slate-50 dark:bg-slate-900 p-4 rounded-2xl border border-slate-200 dark:border-slate-700 flex items-center justify-between gap-3"
                  >
                    <div>
                      <div className="font-black text-sm text-slate-800 dark:text-white">
                        وردية #{sh.id.slice(-6)} • {sh.salesCount} فاتورة
                      </div>
                      <div className="text-[11px] text-slate-400 mt-0.5" dir="ltr">
                        {new Date(sh.openedAt).toLocaleString("ar-EG")}
                      </div>
                      <div className="flex flex-wrap gap-2 mt-1.5 text-[11px] font-bold">
                        <span className="text-emerald-600">كاش: {sh.cashSalesTotal.toFixed(0)}</span>
                        <span className="text-slate-500">متوقع: {sh.expectedCash.toFixed(0)}</span>
                        {sh.actualCash !== undefined && (
                          <span className="text-amber-600">فعلي: {sh.actualCash.toFixed(0)}</span>
                        )}
                      </div>
                    </div>
                    <button
                      onClick={() => handlePrintShiftZReport(sh)}
                      className="px-3 py-2 bg-amber-50 dark:bg-amber-900/20 text-amber-600 dark:text-amber-400 border border-amber-200 dark:border-amber-800 rounded-xl font-bold text-xs flex items-center gap-1 hover:bg-amber-100 shrink-0"
                    >
                      <Printer size={14} /> طباعة Z
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Invoice Details & Partial Item Return Modal */}
      {selectedSaleForDetail && (
        <div className="fixed inset-0 z-[115] bg-black/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 animate-fade-in">
          <div className="bg-white dark:bg-slate-800 rounded-3xl w-full max-w-xl max-h-[90vh] flex flex-col shadow-2xl border border-slate-200 dark:border-slate-700 overflow-hidden">
            {/* Modal Header */}
            <div className="p-5 bg-slate-900 text-white flex items-center justify-between border-b border-slate-800 shrink-0">
              <div className="flex items-center gap-3">
                <div
                  className={`p-2.5 rounded-2xl ${
                    selectedSaleForDetail.isReturn
                      ? "bg-red-500/20 text-red-400"
                      : "bg-amber-500/20 text-amber-400"
                  }`}
                >
                  <Receipt size={22} />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="font-black text-base sm:text-lg">
                      {selectedSaleForDetail.isReturn
                        ? "إشعار مرتجع مبيعات"
                        : "تفاصيل الفاتورة"}{" "}
                      #{selectedSaleForDetail.id.slice(-6)}
                    </h3>
                    {returnedOriginalIds.has(selectedSaleForDetail.id) &&
                      !selectedSaleForDetail.isReturn && (
                        <span className="text-[10px] font-black bg-amber-500/20 text-amber-300 px-2 py-0.5 rounded-full">
                          مسترجعة بالكامل
                        </span>
                      )}
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-400 mt-0.5">
                    <span dir="ltr">
                      {new Date(selectedSaleForDetail.date).toLocaleString("ar-EG")}
                    </span>
                    {selectedSaleForDetail.shiftId && (
                      <span>• وردية #{selectedSaleForDetail.shiftId.slice(-4)}</span>
                    )}
                    {selectedSaleForDetail.originalSaleId && (
                      <span>
                        • أصل الفاتورة #{selectedSaleForDetail.originalSaleId.slice(-6)}
                      </span>
                    )}
                  </div>
                </div>
              </div>
              <button
                onClick={() => setSelectedSaleForDetail(null)}
                className="p-2 text-slate-400 hover:text-white hover:bg-slate-800 rounded-xl transition"
              >
                <X size={20} />
              </button>
            </div>

            {/* Modal Body */}
            <div className="flex-1 overflow-y-auto p-5 space-y-4 custom-scrollbar">
              {/* Customer Info */}
              <div className="flex items-center justify-between gap-3 p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700">
                <div className="flex items-center gap-2.5">
                  <User size={18} className="text-amber-500" />
                  <div>
                    <div className="font-black text-sm text-slate-800 dark:text-white">
                      {selectedSaleForDetail.customerName || "عميل نقدي"}
                    </div>
                    {selectedSaleForDetail.customerPhone && (
                      <div className="text-xs text-slate-400 font-mono" dir="ltr">
                        {selectedSaleForDetail.customerPhone}
                      </div>
                    )}
                  </div>
                </div>
                {selectedSaleForDetail.customerName &&
                  selectedSaleForDetail.customerName !== "عميل نقدي" && (
                    <button
                      onClick={() => {
                        const target = selectedSaleForDetail;
                        setSelectedSaleForDetail(null);
                        handleCustomerClick(target);
                      }}
                      className="px-3 py-1.5 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-bold text-amber-600 hover:bg-amber-50 transition"
                    >
                      ملف العميل
                    </button>
                  )}
              </div>

              {/* Items List with Partial Return */}
              <div className="space-y-2">
                <h4 className="text-xs font-black text-slate-500 flex items-center justify-between">
                  <span>الأصناف ({selectedSaleForDetail.items.length})</span>
                  {!selectedSaleForDetail.isReturn &&
                    !returnedOriginalIds.has(selectedSaleForDetail.id) && (
                      <span className="text-[10px] font-bold text-slate-400">
                        يمكنك استرجاع قطعة واحدة جزئياً لكل صنف
                      </span>
                    )}
                </h4>
                <div className="divide-y divide-slate-100 dark:divide-slate-700 rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-900/70 overflow-hidden">
                  {(() => {
                    const returnedQtyMap = getSaleReturnedQtyMap(
                      selectedSaleForDetail.id,
                      sales,
                    );
                    return selectedSaleForDetail.items.map((item, idx) => {
                      const prevReturned = returnedQtyMap.get(item.itemId) || 0;
                      const remainingQty = Math.max(0, item.quantity - prevReturned);
                      return (
                        <div
                          key={`${item.itemId}-${idx}`}
                          className="p-3.5 flex items-center justify-between gap-3"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="font-bold text-sm text-slate-800 dark:text-white truncate">
                              {item.itemName}
                            </div>
                            <div className="text-[11px] text-slate-400 font-bold flex flex-wrap items-center gap-2 mt-0.5">
                              <span>
                                {settings.enablePrivacyMode
                                  ? "••"
                                  : `${item.price.toFixed(2)} ج.م`}{" "}
                                × {item.quantity}
                              </span>
                              {prevReturned > 0 && (
                                <span className="text-amber-600 dark:text-amber-400">
                                  مسترجع: {prevReturned}
                                </span>
                              )}
                              {item.barcode && (
                                <span className="font-mono text-[10px] bg-slate-200/70 dark:bg-slate-800 px-1.5 py-0.5 rounded">
                                  {item.barcode}
                                </span>
                              )}
                            </div>
                          </div>
                          <div className="flex items-center gap-2.5 shrink-0">
                            <span className="font-black text-sm text-slate-800 dark:text-white font-mono">
                              {settings.enablePrivacyMode
                                ? "•••"
                                : `${(item.price * item.quantity).toFixed(2)} ج.م`}
                            </span>
                            {!selectedSaleForDetail.isReturn &&
                              !returnedOriginalIds.has(selectedSaleForDetail.id) &&
                              remainingQty > 0 && (
                                <button
                                  onClick={() =>
                                    handleReturnSaleItem(selectedSaleForDetail, idx)
                                  }
                                  className="px-2.5 py-1.5 bg-red-50 dark:bg-red-900/20 text-red-600 dark:text-red-400 hover:bg-red-100 border border-red-200 dark:border-red-900/40 rounded-xl text-[11px] font-black transition flex items-center gap-1"
                                  title="استرجاع قطعة واحدة وإعادتها للمخزون"
                                >
                                  <RotateCcw size={12} /> -1
                                </button>
                              )}
                          </div>
                        </div>
                      );
                    });
                  })()}
                </div>
              </div>

              {/* Financial Breakdown & Payments */}
              <div className="bg-slate-50 dark:bg-slate-900 p-4 rounded-2xl border border-slate-200 dark:border-slate-700 space-y-2 text-xs">
                <div className="flex justify-between">
                  <span className="text-slate-500">المجموع الفرعي</span>
                  <span className="font-bold">
                    {settings.enablePrivacyMode
                      ? "••••"
                      : `${(selectedSaleForDetail.subtotal ?? selectedSaleForDetail.totalAmount).toFixed(2)} ج.م`}
                  </span>
                </div>
                {selectedSaleForDetail.discount > 0 && (
                  <div className="flex justify-between text-red-500">
                    <span>
                      الخصم{" "}
                      {selectedSaleForDetail.discountDetails
                        ? `(${selectedSaleForDetail.discountDetails})`
                        : ""}
                    </span>
                    <span className="font-bold">
                      -
                      {settings.enablePrivacyMode
                        ? "••"
                        : `${selectedSaleForDetail.discount.toFixed(2)} ج.م`}
                    </span>
                  </div>
                )}
                {(selectedSaleForDetail.taxAmount || 0) > 0 && (
                  <div className="flex justify-between">
                    <span className="text-slate-500">
                      ضريبة القيمة المضافة ({selectedSaleForDetail.taxRateApplied || 0}%)
                      {selectedSaleForDetail.taxInclusiveApplied ? " شاملة" : ""}
                    </span>
                    <span className="font-bold">
                      {settings.enablePrivacyMode
                        ? "••"
                        : `${(selectedSaleForDetail.taxAmount || 0).toFixed(2)} ج.م`}
                    </span>
                  </div>
                )}
                {(selectedSaleForDetail.roundingAdjustment || 0) !== 0 && (
                  <div className="flex justify-between text-slate-400">
                    <span>تسوية التقريب</span>
                    <span dir="ltr">
                      {(selectedSaleForDetail.roundingAdjustment || 0) > 0 ? "+" : ""}
                      {(selectedSaleForDetail.roundingAdjustment || 0).toFixed(2)} ج.م
                    </span>
                  </div>
                )}
                <div className="border-t border-slate-200 dark:border-slate-700 pt-2 flex justify-between text-sm">
                  <span className="font-black">الإجمالي الصافي</span>
                  <span
                    className={`font-black ${
                      selectedSaleForDetail.isReturn
                        ? "text-red-600"
                        : "text-amber-600"
                    }`}
                  >
                    {settings.enablePrivacyMode
                      ? "••••"
                      : `${selectedSaleForDetail.isReturn ? "-" : ""}${Math.abs(selectedSaleForDetail.netAmount).toFixed(2)} ج.م`}
                  </span>
                </div>
                {!settings.enablePrivacyMode &&
                  !selectedSaleForDetail.isReturn &&
                  selectedSaleForDetail.profit !== undefined && (
                    <div className="flex justify-between text-emerald-600 dark:text-emerald-400 font-bold">
                      <span>صافي الربح المسجل</span>
                      <span>{selectedSaleForDetail.profit.toFixed(2)} ج.م</span>
                    </div>
                  )}
                {selectedSaleForDetail.payments?.length > 0 && (
                  <div className="pt-2 border-t border-slate-200 dark:border-slate-700 flex flex-wrap gap-1.5">
                    {selectedSaleForDetail.payments.map((p, i) => (
                      <span
                        key={i}
                        className="px-2.5 py-1 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[11px] font-bold"
                      >
                        {paymentMethodLabel(p.method)}:{" "}
                        {settings.enablePrivacyMode
                          ? "••"
                          : `${p.amount.toFixed(2)} ج.م`}
                      </span>
                    ))}
                  </div>
                )}
              </div>

              {/* Audit Log Timeline */}
              {selectedSaleForDetail.auditLog &&
                selectedSaleForDetail.auditLog.length > 0 && (
                  <div className="space-y-1.5">
                    <h4 className="text-xs font-black text-slate-500">
                      سجل الحركات والمراجعة
                    </h4>
                    <div className="bg-amber-50/60 dark:bg-amber-950/20 border border-amber-200/70 dark:border-amber-900/40 rounded-2xl p-3 space-y-1 text-[11px] font-bold text-amber-900 dark:text-amber-200">
                      {selectedSaleForDetail.auditLog.map((entry, i) => (
                        <div key={i}>• {entry}</div>
                      ))}
                    </div>
                  </div>
                )}
            </div>

            {/* Modal Footer Actions */}
            <div className="p-4 bg-slate-50 dark:bg-slate-800/80 border-t border-slate-200 dark:border-slate-700 flex flex-wrap gap-2 shrink-0">
              <button
                onClick={() => handlePrintInvoice(selectedSaleForDetail)}
                className="flex-1 min-w-[130px] py-2.5 px-4 bg-amber-500 hover:bg-amber-600 text-white rounded-xl font-black text-xs flex items-center justify-center gap-1.5 shadow-md transition"
              >
                <Printer size={15} /> طباعة الإيصال
              </button>
              <button
                onClick={() => handleShareSaleWhatsApp(selectedSaleForDetail)}
                className="py-2.5 px-4 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-black text-xs flex items-center justify-center gap-1.5 shadow-md transition"
              >
                <MessageCircle size={15} /> واتساب
              </button>
              {!selectedSaleForDetail.isReturn &&
                !returnedOriginalIds.has(selectedSaleForDetail.id) && (
                  <button
                    onClick={() =>
                      setConfirmModalState({
                        isOpen: true,
                        type: "sale",
                        id: selectedSaleForDetail.id,
                      })
                    }
                    className="py-2.5 px-4 bg-red-500 hover:bg-red-600 text-white rounded-xl font-black text-xs flex items-center justify-center gap-1.5 shadow-md transition"
                  >
                    <RotateCcw size={15} /> استرجاع كامل
                  </button>
                )}
            </div>
          </div>
        </div>
      )}
      {showCommitStockModal && (
        <div className="fixed inset-0 z-[115] bg-black/70 backdrop-blur-sm flex items-center justify-center p-4 animate-fade-in">
          <div className="bg-white dark:bg-slate-900 w-full max-w-md rounded-3xl border border-slate-200 dark:border-slate-700 shadow-2xl overflow-hidden">
            <div className="p-4 bg-slate-900 text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <CheckCircle2 size={20} className="text-amber-400" />
                <h3 className="font-black text-base">اعتماد تسوية الجرد</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowCommitStockModal(false)}
                className="p-1.5 rounded-full hover:bg-white/10 text-slate-300 hover:text-white"
              >
                <X size={18} />
              </button>
            </div>
            <div className="p-5 space-y-4 tabular-nums">
              <div className="grid grid-cols-3 gap-2 text-center">
                <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                  <div className="text-[10px] font-bold text-slate-400">معدود</div>
                  <div className="text-lg font-black text-slate-800 dark:text-white">
                    {stocktakingStats.countedCount}
                  </div>
                </div>
                <div className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-800">
                  <div className="text-[10px] font-bold text-amber-700 dark:text-amber-400">فروقات</div>
                  <div className="text-lg font-black text-amber-700 dark:text-amber-300">
                    {stocktakingStats.discrepancyItems}
                  </div>
                </div>
                <div className="p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/20 border border-rose-200 dark:border-rose-800">
                  <div className="text-[10px] font-bold text-rose-600 dark:text-rose-400">حرج</div>
                  <div className="text-lg font-black text-rose-600 dark:text-rose-300">
                    {stocktakingStats.criticalVarianceCount}
                  </div>
                </div>
              </div>

              {settings.stocktakingUncountedAction === "zero" &&
                stocktakingStats.uncountedItems > 0 && (
                  <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 text-xs font-bold text-rose-700 dark:text-rose-300 flex items-start gap-2">
                    <AlertTriangle size={16} className="shrink-0 mt-0.5" />
                    <span>
                      سيتم تصفير {stocktakingStats.uncountedItems} صنف لم يُجرد تلقائياً بناءً على إعدادات الجرد.
                    </span>
                  </div>
                )}

              <div>
                <label className="text-xs font-bold text-slate-600 dark:text-slate-300 mb-1.5 block">
                  ملاحظة وسبب التسوية{" "}
                  {settings.stocktakingRequireNoteOnVariance &&
                  stocktakingStats.discrepancyItems > 0
                    ? "(مطلوب عند وجود فروقات)"
                    : "(اختياري)"}
                </label>
                <input
                  type="text"
                  value={stocktakingAuditNote}
                  onChange={(e) => setStocktakingAuditNote(e.target.value)}
                  placeholder="مثال: جرد شهري / تلف تغليف..."
                  className="w-full p-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-sm font-bold text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-amber-500"
                />
              </div>

              <div className="flex gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setShowCommitStockModal(false)}
                  className="flex-1 py-3 bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 rounded-xl font-bold text-sm"
                >
                  إلغاء
                </button>
                <button
                  type="button"
                  onClick={() => commitStocktaking(stocktakingAuditNote)}
                  disabled={
                    Boolean(
                      settings.stocktakingRequireNoteOnVariance &&
                        stocktakingStats.discrepancyItems > 0 &&
                        !stocktakingAuditNote.trim(),
                    )
                  }
                  className="flex-[2] py-3 bg-amber-600 hover:bg-amber-700 disabled:opacity-50 text-white rounded-xl font-black text-sm shadow-lg shadow-amber-600/20 flex items-center justify-center gap-1.5"
                >
                  <CheckCircle2 size={18} /> تأكيد واعتماد المخزون
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default InventoryModal;
