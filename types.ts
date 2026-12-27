
export enum OrderStatus {
  PENDING = 'قيد الانتظار',
  IN_PROGRESS = 'جاري العمل',
  COMPLETED = 'مكتمل',
  DELIVERED = 'تم التسليم'
}

export enum OrderType {
  TROUSERS = 'بنطلون',
  SHIRT = 'قميص',
  SUIT = 'طقم (بنطلون وقميص)'
}

export interface Measurements {
  waist: string;
  chest: string;
  shirtLength: string;
  sleeve: string;
  shoulder: string;
  back: string;
  neck: string;
  cuff: string;
  hips: string;
  trousersLength: string;
  legOpening: string;
  crotch: string;
  knee: string;
  thigh: string;
  notes: string;
}

export interface UserMeasurements {
  height: string;
  chest: string;
  waist: string;
  shoulder: string;
  sleeves: string;
  neck: string;
}

export interface OrderHistoryEntry {
  timestamp: string;
  data: Order;
}

export interface OrderItem {
  itemId: string;
  itemName: string;
  instanceBarcode: string;
  instanceBarcodes?: string[];
  price: number;
  quantity: number; // Added quantity for fabrics (meters) or multi-piece attachments
}

export interface Order {
  id: string;
  orderType: OrderType;
  customerName: string;
  phone: string;
  measurements: Measurements;
  receivedDate: string;
  deliveryDate: string;
  appointmentTime?: string; // Added appointment time slot
  status: OrderStatus;
  price: string;
  deposit: string;
  discount?: string;
  images: string[];
  piecesCount?: number;
  history?: OrderHistoryEntry[];
  isUrgent?: boolean;
  attachedItems?: OrderItem[];
  assigneeId?: string;
  isDeleted?: boolean;
  lastModified?: string;
}

export interface ChecklistItem {
  id: string;
  text: string;
  isChecked: boolean;
}

export interface Note {
  id: string;
  title: string;
  content: string;
  images: string[];
  reminderDate: string;
  createdAt: string;
  color?: string;
  isPinned?: boolean;
  tags?: string[];
  isChecklist?: boolean;
  checklistItems?: ChecklistItem[];
  audioRecordings?: string[];
  isDeleted?: boolean;
  lastModified?: string;
}

export type GalleryFilterPreset = 'auto' | 'studio_bright' | 'warm_gold' | 'crisp_fabric' | 'original';
export type GalleryBackdropTheme =
  | 'ivory'
  | 'snow'
  | 'champagne'
  | 'charcoal'
  | 'emerald_velvet'
  | 'royal_navy'
  | 'warm_linen';

export type GalleryBgRemovalMode = 'smart' | 'studio_cut' | 'soft_preserve';
export type GalleryBgEngine = 'ai_ultra' | 'ai_fast' | 'local_instant';
export type GalleryAspectRatio = 'auto' | '4:5' | '1:1' | '9:16';

export interface GalleryStudioOptions {
  preset: GalleryFilterPreset;
  removeBackground: boolean;
  bgSensitivity: number; // 0 to 100
  bgRemovalMode?: GalleryBgRemovalMode;
  bgEngine?: GalleryBgEngine;
  removeInteriorHoles?: boolean;
  edgeTrim?: number; // -4 to 10
  edgeFeather?: number; // 0 to 6
  defringeStrength?: number; // 0 to 100
  dropShadow?: number; // 0 to 100
  subjectPop?: number; // 0 to 100 (enhances clarity, texture, contrast of the kept subject)
  subjectRimLight?: number; // 0 to 100 (studio contour edge illumination highlighting the kept subject)
  subjectRimColor?: 'studio_white' | 'gold' | 'warm_amber' | 'neutral';
  showCutoutMask?: boolean; // preview black/white cutout mask
  backdropOpacity: number; // 0.05 to 0.85
  backdropTheme: GalleryBackdropTheme;
  vignette?: number; // 0 to 60
  aspectRatio?: GalleryAspectRatio;
  subjectScale?: number; // 60 to 140
  subjectOffsetX?: number; // -50 to 50 (move left & right in background)
  subjectOffsetY?: number; // -50 to 50 (move up & down in background)
  brightness: number; // -40 to 40
  contrast: number; // -40 to 40
  saturation: number; // -40 to 60
  sharpness: number; // 0 to 100
  warmth?: number; // -30 to 30
  showBarcode: boolean;
  barcodeFormat: 'qr' | 'code128';
  showLogo: boolean;
  logoColor?: string; // Color/gradient override for the bottom-right app logo ('black', 'gold', 'white', 'silver', etc., or custom hex)
  showShopName: boolean;
  exportFormat?: 'png' | 'jpeg';
  extraBgColors?: Array<[number, number, number]>;
  protectPoints?: Array<{ x: number; y: number }>;
  erasePaths?: Array<{ points: Array<{ x: number; y: number }>; radius: number; shape?: 'stroke' | 'rect' }>;
  restorePaths?: Array<{ points: Array<{ x: number; y: number }>; radius: number; shape?: 'stroke' | 'rect' }>;
  customBackdropImage?: string; // Base64 or URL for custom user-uploaded background image behind isolated model
  customBackdropColor?: string; // Optional custom hex studio color behind transparent emblem or canvas backdrop
  backdropGraphicColor?: string; // Color/tint override for the attached PNG emblem & ornaments ('original', preset name, or hex)
  savedBackdropId?: string; // ID of selected backdrop from saved backdrops library
}

export interface GallerySubImage {
  id: string;
  originalImage: string;
  processedImage: string;
  studioOptions?: GalleryStudioOptions;
  createdAt: string;
}

export interface GalleryItem {
  id: string;
  title: string;
  category?: string;
  notes?: string;
  originalImage: string;
  processedImage: string;
  studioOptions?: GalleryStudioOptions;
  extraImages?: GallerySubImage[];
  customerPhone?: string;
  customerName?: string;
  isFavorite?: boolean;
  createdAt: string;
  isDeleted?: boolean;
  lastModified?: string;
}

export type TransactionType = 'withdrawal' | 'bonus' | 'penalty' | 'commission';

export interface FinancialTransaction {
  id: string;
  type: TransactionType;
  amount: number;
  date: string;
  note?: string;
}

export interface PayrollRecord {
  id: string;
  month: string;
  baseSalary: number;
  totalAdditions: number;
  totalDeductions: number;
  netSalary: number;
  closedDate: string;
}

export interface Employee {
  id: string;
  name: string;
  phone?: string;
  salary: number;
  transactions: FinancialTransaction[];
  payrollHistory: PayrollRecord[];
  absenceDates: string[];
  joinDate: string;
  isDeleted?: boolean;
  lastModified?: string;
}

export interface Customer {
  id: string;
  name: string;
  phone: string;
  notes?: string;
  barcode?: string;
  photo?: string;
  sketches?: string[];
  createdAt: string;
  isDeleted?: boolean;
  lastModified?: string;
}

export interface InventoryInstance {
  serial: number;
  barcode: string;
  status: 'available' | 'sold';
  soldDate?: string;
  soldToOrderId?: string;
}

export type InventoryCategory = 'fabric' | 'accessory' | 'consumable' | 'general' | 'service';

// New: Track item movement history
export interface InventoryMovement {
    id: string;
    type: 'purchase' | 'sale' | 'return' | 'adjustment' | 'scrap' | 'usage'; // Added 'usage' for order consumption
    quantity: number;
    date: string;
    description: string;
    byUser?: string;
}

export interface InventoryItem {
  id: string;
  name: string;
  category: InventoryCategory;
  image?: string;
  purchasePrice: number;
  sellingPrice: number;
  minStockLevel: number;
  baseBarcodePrefix: string;
  instances: InventoryInstance[];
  isService?: boolean;
  isDisabled?: boolean; // خاصية إيقاف الصنف (جديد)
  movements?: InventoryMovement[]; // History log
  supplier?: string; // Supplier name
  isFavorite?: boolean;
  isDeleted?: boolean;
  lastModified?: string;
}

// --- NEW POS TYPES ---

export type PaymentMethod = 'cash' | 'card' | 'visa' | 'transfer' | 'credit';

export interface Payment {
    method: PaymentMethod;
    amount: number;
}

export interface SalesRecord {
  id: string;
  date: string;
  customerName?: string;
  customerPhone?: string;
  items: {
    itemId: string;
    itemName: string;
    barcode: string;
    price: number;
    purchasePrice?: number; // Snapshot of cost at time of sale
    quantity: number;
  }[];
  subtotal?: number; // Gross item subtotal before discount and tax
  totalAmount: number;
  discount: number;
  discountType?: 'fixed' | 'percent';
  discountValue?: number;
  discountDetails?: string;
  taxAmount?: number;
  taxRateApplied?: number;
  taxInclusiveApplied?: boolean;
  roundingAdjustment?: number;
  netAmount: number;
  totalCost?: number; // Total Cost of Goods Sold (COGS)
  profit?: number; // Net Profit for this invoice
  payments: Payment[]; 
  shiftId?: string;
  isReturn?: boolean;
  originalSaleId?: string;
  auditLog?: string[]; // Track changes/returns
  isDeleted?: boolean;
  lastModified?: string;
}

export interface PosShiftRecord {
  id: string;
  openedAt: string;
  closedAt?: string;
  status: 'open' | 'closed';
  openingCash: number;
  cashSalesTotal: number;
  cardSalesTotal: number;
  transferSalesTotal: number;
  creditSalesTotal: number;
  returnsTotal: number;
  salesCount: number;
  saleIds: string[];
  expectedCash: number;
  actualCash?: number;
  variance?: number;
  notes?: string;
}

export interface HeldOrder {
    id: string;
    date: string;
    customerName?: string;
    customerPhone?: string;
    items: { item: InventoryItem, instance?: InventoryInstance, price: number, qty: number }[];
    note?: string;
    isDeleted?: boolean;
    lastModified?: string;
}

export type ExpenseCategory = 'rent' | 'electricity' | 'maintenance' | 'materials' | 'hospitality' | 'other' | 'deposit' | 'withdrawal' | 'transfer';

export interface Expense {
  id: string;
  title: string;
  amount: number;
  category: ExpenseCategory;
  date: string;
  receiptImage?: string; // New: Image of the receipt
  paymentMethod?: 'cash' | 'visa' | 'transfer'; // New: Ledger account tracker
  isDeleted?: boolean;
  lastModified?: string;
}

// NEW: Audit Log Type
export interface AuditLogEntry {
    id: string;
    action: string;
    details: string;
    timestamp: string;
    user?: string;
}

// --- NEW NOTIFICATION SYSTEM ---
export interface AppNotification {
    id: string;
    type: 'order' | 'inventory' | 'note' | 'system';
    subType: 'late' | 'urgent' | 'low_stock' | 'reminder' | 'info';
    title: string;
    message: string;
    targetId?: string;
    isRead: boolean;
    createdAt: string; // ISO
    image?: string;
    isDeleted?: boolean;
    lastModified?: string;
}

export interface NotificationChannelPreference {
  enabled: boolean;
  silent?: boolean;
  drawer?: boolean;
  banner?: boolean;
  lockScreen?: boolean;
  badge?: boolean;
  sound?: boolean;
  vibrate?: boolean;
  allowDnd?: boolean;
  hideLockDetails?: boolean;
  leadDays?: number;
  startHour?: number;
  startMinute?: number;
  repeatHours?: number;
}

export interface AppSettings {
  urgentThreshold: number;
  reminderInterval: number;
  whatsappTemplate: string;
  enableWhatsApp: boolean;
  pin: string;
  autoLockTimeout: number;
  theme: 'light' | 'dark' | 'system';
  uiDensity?: 'comfortable' | 'compact'; // New
  dynamicAppIcon?: string; // Base64 Data URL or SVG of dynamic custom icon
  dynamicAppIconType?: 'custom' | 'needle' | 'scissors' | 'crown' | 'machine' | 'initials' | 'gold_badge';
  logo?: string;
  logoBgColor?: string; // Background color of the logo (e.g. 'transparent', '#0f172a', '#000000', custom hex)
  splashBgColor?: string; // Background color of app boot/splash screen and PWA manifest (e.g. '#0f172a', '#000000', custom hex)
  logoMaskColor?: string; // Mask gradient/color for logo and installed app icon ('gold', 'silver', 'emerald', 'rose_gold', 'bronze', 'royal_blue', 'white', 'black', or custom hex)
  appName?: string;
  appDescription?: string;
  receiptQrLink?: string;
  googleDriveClientId?: string;
  googleDriveClientSecret?: string;
  googleDriveApiKey?: string;
  googleDriveRedirectUri?: string;
  googleDriveProxyUrl?: string;
  googleDriveConnectedUser?: {
    name?: string;
    email?: string;
    picture?: string;
    connectedAt?: string;
  };
  wifiOnlySync?: boolean;
  enableDataSaver?: boolean;
  syncFrequency?: 'realtime' | 'startup' | 'hourly' | 'daily' | 'manual';
  showSyncProgressNotification?: boolean;
  selectedPrinter?: string;
  enableBiometric?: boolean;
  biometricMode?: "face" | "fingerprint" | "both";
  shortcuts?: Record<string, string>;
  androidLauncherShortcuts?: string[];
  enableDynamicShortcuts?: boolean;
  lastActiveOrderId?: string;
  lastActiveCustomerName?: string;
  
  enableShifts?: boolean;
  posReceiptFooter?: string;
  posAutoPrint?: boolean;
  lowStockAlerts?: boolean;
  lowStockThreshold?: number;
  preventNegativeStock?: boolean;
  taxRate?: number;
  taxInclusive?: boolean;

  // Real POS Settings
  posMode?: 'retail' | 'boutique'; // Retail = Barcode scanner focus, Boutique = Categories/Grid focus
  posEnableDiscounts?: boolean; // Allow cashiers to give discounts
  posDefaultDiscountType?: 'fixed' | 'percent'; // Default discount unit in POS
  posDefaultDiscountValue?: number; // Default discount value configured in Cashier Settings
  posMaxDiscountPercent?: number; // Max discount % allowed per invoice (1-100)
  posAllowPriceEdit?: boolean; // Allow inline unit price editing in cart
  posAutoFocusScanner?: boolean; // Auto focus barcode search input in retail POS
  posShowProfitInCart?: boolean; // Show live profit estimate inside POS cart
  posRoundingMode?: 'none' | 'nearest_1' | 'nearest_5'; // Final total rounding rule
  posRequireCustomer?: boolean; // Require customer info to complete sale
  posQuickCashList?: string; // Comma separated list of quick cash buttons, e.g. "50,100,500"
  posDefaultPayment?: PaymentMethod; // Default payment method selected
  defaultMinStockLevel?: number; // Default minimum stock alert level for new inventory items
  inventoryDefaultBarcodeType?: 'linear' | 'qr'; // Default barcode format for new/updated items
  inventoryBarcodePrefix?: string; // Prefix prepended when generating new item barcodes
  inventoryDefaultProfitMargin?: number; // Default profit margin % for quick selling price suggestion
  inventoryLowPriceGuard?: boolean; // Warn if selling price is below purchase cost
  inventoryReorderDays?: number; // Lead window (days) for smart velocity reorder radar
  inventoryAutoGenerateSku?: boolean; // Auto-assign barcode SKU when empty on new items
  inventoryShowCostInList?: boolean; // Show cost & unit profit inside inventory cards
  stocktakingMode?: 'all' | 'scan_only'; // Show all active items or scanned-only items in stocktaking
  stocktakingDedupSerials?: boolean; // Prevent duplicate scans of the same piece serial during stocktaking
  stocktakingBlindCount?: boolean; // Hide system stock & variance until reviewed/finalized
  stocktakingAutoSaveDraft?: boolean; // Auto-save stocktaking draft counts locally
  stocktakingDefaultStep?: number; // Default +/- step increment in stocktaking (1, 5, 10)
  stocktakingVarianceWarningPct?: number; // Alert badge threshold % for stocktaking discrepancy
  stocktakingRequireNoteOnVariance?: boolean; // Require audit reason note when stocktaking has variance
  stocktakingUncountedAction?: 'ignore' | 'zero'; // How uncounted items are handled when finalizing stocktake

  // Camera & Live Barcode Scanner Settings
  cameraPreferredFacing?: 'environment' | 'user';
  cameraAutoTorch?: boolean;
  cameraContinuousScan?: boolean;
  cameraScanCooldownMs?: number;
  cameraScanFeedback?: boolean;
  cameraDefaultZoom?: number;
  cameraHighContrastEnhance?: boolean;
  cameraResolution?: 'fhd' | 'hd' | 'balanced';
  cameraBarcodeFormatFilter?: 'all' | '1d_only' | 'qr_only';
  cameraAutofocusMode?: 'continuous' | 'macro_tap';

  // Customization
  measurementUnit?: 'cm' | 'inch';
  defaultDepositPercent?: number; // New: Auto calculation for deposit
  numberFormatStyle?: 'western' | 'eastern';
  
  // Printing Settings
  printHeader?: string;
  printFooter?: string;
  invoiceTerms?: string; // Additional terms text
  enableVat?: boolean;
  vatRate?: number;
  taxNumber?: string; // New: Tax ID
  showLogoOnReceipt?: boolean;
  showPhoneOnReceipt?: boolean;
  shopPhone?: string;
  defaultPaperSize?: '80mm' | '58mm' | 'A4' | 'A5' | '50x30' | '40x25' | '38x25'; // UPDATED: Added new paper sizes
  autoCutPaper?: boolean; // ESC/POS paper auto-cutter
  openCashDrawer?: boolean; // ESC/POS open cash drawer kick signal
  receiptTemplatePreset?: 'standard' | 'simplified_tax' | 'paper_saver' | 'kitchen_slip'; // Receipt Template Preset
  receiptPromoMessage?: string; // Promotional offer banner at bottom of receipt
  receiptShowSocialLinks?: boolean; // Show Google Maps & Social handles on receipt
  receiptCopiesCount?: number; // Auto print copies count (1, 2, or 3 copies)
  soundOnPrintSuccess?: boolean; // Play audio chime on print success
  enableSilentPrint?: boolean; // New: Enable silent printing (direct printing without system dialog in desktop/electron)
  skipPreviewForBarcodeAndThermal?: boolean; // Bypass preview for barcode & thermal
  autoFeedOffsetBarcode?: number;
  autoFeedOffsetThermal?: number;
  paperAlignmentBarcode?: number;
  paperAlignmentThermal?: number;

  // NEW SECURITY FEATURES
  securityQuestion?: string;
  securityAnswer?: string;
  enablePrivacyMode?: boolean; // Hide financial totals
  strictDeleteMode?: boolean; // New: Ask for PIN before deleting
  lockOnBackground?: boolean; // Lock app when moved to background
  enableBackupEncryption?: boolean; // New: Encrypt Backups
  backupEncryptionKey?: string; // New: Key for encryption (should be handled carefully)

  collectionsClears?: Record<string, string>; // ISO timestamp of last clear for each collection

  // NEW: Sounds & Haptics Preferences
  enableSounds?: boolean;
  soundVolume?: number; // 0.0 to 1.0
  soundTheme?: 'soft' | 'retro' | 'modern'; // NEW: Sound Themes
  enableClickSounds?: boolean; // NEW: Toggle click sounds
  enableNotificationSounds?: boolean; // NEW: Toggle alert sounds
  
  enableHaptics?: boolean;
  hapticIntensity?: 'light' | 'medium' | 'heavy'; 

  // NEW: Advanced Notifications & Channel Preferences
  enableNotifications?: boolean;
  notificationSilentMode?: boolean;
  notificationShowLockScreen?: boolean;
  notificationShowBanner?: boolean;
  notificationShowBadges?: boolean;
  notificationHideLockDetails?: boolean;
  notificationBubbles?: boolean;
  notificationRingSound?: boolean;
  notificationVibrate?: boolean;
  notificationAllowDnd?: boolean;
  notificationQuietHoursEnabled?: boolean;
  notificationQuietStartHour?: number;
  notificationQuietEndHour?: number;
  notificationChannels?: Record<string, NotificationChannelPreference>;
  notificationHour?: number;
  notificationMinute?: number;
  repeatIntervalHours?: number;
  orderLeadDays?: number; // أيام التنبيه قبل الموعد
  
  // NEW STORAGE OPTIMIZATION
  lowStorageMode?: boolean; // New: Compress images on save
  autoMaintenance?: {
      enabled: boolean;
      deleteOldImages: boolean; // > 6 months
      deleteOldNotifications: boolean;
      frequency: 'weekly' | 'monthly';
  };
  customMeasurementLabels?: Record<string, string>;
  
  // SMS GATEWAYS & INTEGRATION (NEW)
  enableSms?: boolean;
  smsProvider?: 'twilio' | 'msegat' | 'unifonic' | 'custom' | 'android';
  smsTwilioSid?: string;
  smsTwilioAuthToken?: string;
  smsTwilioNumber?: string;
  smsMsegatApiKey?: string;
  smsMsegatUsername?: string;
  smsMsegatSender?: string;
  smsUnifonicAppSid?: string;
  smsUnifonicSender?: string;
  smsCustomUrl?: string; // URL template, e.g. https://api.gateway.com/send?apikey=XYZ&to={to}&message={msg}
  smsTemplateReady?: string;
  smsTemplateFitting?: string;
  smsTemplateDelay?: string;
  smsAutoSendOnReady?: boolean;
  smsAutoSendOnCreate?: boolean;

  // PRINTERS CONNECTIONS & SCANNER INTERCHANGE
  printerConnectionType?: 'system' | 'usb' | 'bluetooth' | 'wifi';
  directPortType?: 'web_bluetooth' | 'web_serial' | 'web_usb' | 'network_ip' | 'rawbt' | 'system';
  printerDriverType?: 'escpos' | 'tspl' | 'cpcl' | 'star';
  printerIpAddress?: string;
  printerPortNumber?: string;
  printerMacAddress?: string;
  bluetoothAutoReconnect?: boolean;
  printerBatteryLevel?: number;
  printerPrintSpeed?: number;
  printerDensity?: number;

  // DEDICATED PER-PRINTER PROFILES (Thermal Receipt / Barcode Label / Document A4-A5 — Wired & Wireless)
  thermalPrinterName?: string;
  thermalConnectionMode?: 'inherit' | 'system' | 'web_usb' | 'web_serial' | 'web_bluetooth' | 'network_ip' | 'rawbt';
  thermalDriverType?: 'escpos' | 'star' | 'cpcl';
  thermalIpAddress?: string;
  thermalPortNumber?: string;
  thermalBaudRate?: number;
  thermalMacAddress?: string;

  barcodePrinterName?: string;
  barcodeConnectionMode?: 'inherit' | 'system' | 'web_usb' | 'web_serial' | 'web_bluetooth' | 'network_ip' | 'rawbt';
  barcodeDriverType?: 'tspl' | 'cpcl' | 'escpos';
  barcodeIpAddress?: string;
  barcodePortNumber?: string;
  barcodeBaudRate?: number;
  barcodeMacAddress?: string;
  barcodeSeparateLabels?: boolean;

  documentPrinterName?: string;
  documentConnectionMode?: 'system' | 'wireless_ipp' | 'usb_local' | 'network_ip' | 'pdf';
  documentOrientation?: 'portrait' | 'landscape';
  documentColorMode?: 'color' | 'grayscale';
  documentDuplexMode?: 'simplex' | 'long_edge' | 'short_edge';
  documentCopiesCount?: number;

  // ALL WIRED & WIRELESS BARCODE SCANNERS
  barcodeScannerType?: 'keyboard' | 'direct' | 'camera' | 'all';
  scannerConnectionProfile?: 'all' | 'usb_hid_wired' | 'usb_serial_wired' | 'bt_hid_wireless' | 'bt_ble_wireless' | 'rf_24g_wireless' | 'camera_wireless';
  barcodeScannerBaudRate?: number;
  barcodeScannerBleName?: string;
  barcodeScannerPrefix?: string;
  barcodeScannerSuffix?: string;
  barcodeArabicNormalization?: boolean;
  
  // ROLL GAP & MARGIN CALCULATION
  tsplBarcodeGap?: number; // فاصل الورق بين ملصقات الباركود بالمليمتر (GAP mm)
  escposFeedMargin?: number; // هامش وتغذية نهاية ورقة الإيصال الحراري بالمليمتر قبل القص (Feed mm)
  barcodeRollWidth?: number; // عرض رول ملصق الباركود بالمليمتر (Width mm)
  barcodeRollHeight?: number; // ارتفاع رول ملصق الباركود بالمليمتر (Height mm)
  
  // PRINT CUSTOMIZATION & ENHANCEMENTS (NEW & DYNAMIC)
  printFontSize?: 'small_10' | 'small_12' | 'medium_14' | 'large_16';
  printFontFamily?: 'cairo' | 'tajawal' | 'arial' | 'courier';
  printFontWeight?: 'normal' | 'bold' | 'bolder';
  printMargins?: '0mm' | '2mm' | '5mm' | '10mm';
  androidPrintApp?: 'rawbt' | 'system';
  windowsSilentPrint?: boolean;
  webPrintEngine?: 'image' | 'vector';

  // 1. BARCODE LABELS CUSTOMIZATION (ملصقات الباركود)
  barcodeFontFamily?: 'cairo' | 'tahoma' | 'tajawal' | 'almarai' | 'alexandria' | 'amiri' | 'arial' | 'monospace';
  barcodeFontSize?: 'small' | 'medium' | 'large' | 'xlarge';
  barcodeFontWeight?: 'normal' | 'bold' | 'bolder' | 'black';
  barcodeSideMargins?: '0mm' | '1mm' | '2mm' | '3mm' | '4mm' | '5mm';
  barcodeBorderThickness?: 'none' | 'thin' | 'medium' | 'thick' | 'dashed';
  barcodeQrSize?: 'compact' | 'standard' | 'large';
  barcodeGraphicsContrast?: 'normal' | 'high_black' | 'ultra_sharp';
  barcodeElementWidthScale?: number;
  barcodeElementHeightMm?: number;
  barcodeTopMarginMm?: number;
  barcodeBottomMarginMm?: number;
  barcodeShowLogo?: boolean;
  barcodeShowAmount?: boolean;
  barcodeShowNotes?: boolean;

  // 2. THERMAL RECEIPTS CUSTOMIZATION (الفواتير الحرارية 80mm & 58mm)
  thermalFontFamily?: 'cairo' | 'tahoma' | 'tajawal' | 'almarai' | 'alexandria' | 'amiri' | 'arial' | 'monospace';
  thermalFontSize?: 'compact' | 'standard' | 'large' | 'xlarge';
  thermalFontWeight?: 'normal' | 'bold' | 'bolder';
  thermalSideMargins?: '0mm' | '2mm' | '4mm' | '6mm' | '8mm';
  thermalDividerThickness?: '1px_solid' | '1px_dashed' | '2px_solid' | '2px_dashed' | '3px_solid';
  thermalLogoContrast?: 'high_contrast' | 'grayscale' | 'standard';
  thermalShowQr?: boolean;
  thermalItemDetailsDensity?: 'compact' | 'comfortable';

  // 3. A4 & A5 INVOICES & REPORTS CUSTOMIZATION (مستندات A4 و A5)
  a4a5FontFamily?: 'cairo' | 'tahoma' | 'tajawal' | 'almarai' | 'alexandria' | 'amiri' | 'arial' | 'monospace';
  a4a5FontSize?: 'small' | 'medium' | 'large' | 'xlarge';
  a4a5FontWeight?: 'normal' | 'bold' | 'black';
  a4a5SideMargins?: '0mm' | '5mm' | '10mm' | '15mm' | '20mm';
  a4a5BorderThickness?: 'thin_1px' | 'medium_2px' | 'thick_3px' | 'borderless';
  a4a5TableStyle?: 'modern_striped' | 'bordered_grid' | 'minimal_clean';
  a4a5HeaderStyle?: 'modern_badge' | 'classic_formal' | 'compact';
  a4a5ShowStampBox?: boolean;
  a4a5ShowWatermark?: boolean;

  // CUSTOM BARCODE BUTTON CONFIGURATION
  customBarcodeDefaultName?: string;
  customBarcodeDefaultAmount?: string;
  customBarcodeDefaultNotes?: string;
  customBarcodeDefaultType?: 'qr' | 'linear';
  customBarcodePaperSize?: '50x30' | '40x25' | '38x25' | 'roll_50' | '80mm' | '58mm' | 'A4' | 'A5' | 'custom';
  defaultBarcodePaperSize?: string;
  defaultThermalPaperSize?: string;
  defaultDocumentPaperSize?: string;
  customBarcodeShowLogo?: boolean;
  customBarcodeShowAmount?: boolean;
  customBarcodeShowNotes?: boolean;
  customBarcodeQrLink?: string; // رابط رمز QR الخاص بالباركود المخصص
  customBarcodeLinearCode?: string; // قيمة الباركود الخطي الافتراضية (CODE128)

  // RAWBT & ADVANCED SMART PRINTING ENGINE (إعدادات الخوارزميات المتقدمة للطباعة - RawBT Engine)
  rawbtImageDithering?: 'threshold' | 'floyd_steinberg' | 'atkinson' | 'burkes' | 'siera' | 'bayer_matrix' | 'best_contrast' | 'resize_only';
  rawbtGraphicsMode?: 'gs_v_0' | 'esc_asterisk' | 'bit_image';
  rawbtPrintTxtAsPrn?: boolean;
  rawbtNoAskOpenUrl?: boolean;
  rawbtPaperTrimHeaderFooter?: boolean;
  rawbtPaperTrimBetweenPages?: boolean;
  rawbtPaperCutOnFirstPageTop?: boolean;
  rawbtPaperTrimOuterBorder?: boolean;
  rawbtPaperCutOnPdf?: boolean;
  rawbtHardwareFontSize?: 'font_a' | 'font_b' | 'font_c' | 'double_width' | 'double_height';
  rawbtCpiMode?: 'default' | '10_cpi' | '12_cpi' | '15_cpi' | '17_cpi';
  rawbtCodepage?: 'cp864' | 'win1256' | 'iso8859_6' | 'utf8';
  rawbtSendEscR?: boolean;
  rawbtTrueTypeFontPx?: number;
  rawbtMaxPagesPerJob?: number;
  rawbtMaxFilesPerJob?: number;
  rawbtMaxTextFileSizeKb?: number;

  // LIVE OTA UPDATES & CLOUD BUILDERS (تحديثات التطبيق التلقائية وبناء المنصات)
  autoCheckUpdates?: boolean;
  autoInstallCloudUpdates?: boolean;
  lastUpdateCheckAt?: string;
  installedOtaBuildId?: string;
  installedOtaVersion?: string;
  githubRepoSlug?: string;
  githubWorkflowToken?: string;

  lastModified?: string; // NEW: tracking settings edits for cloud sync priority
}

export interface FileSystemHandle {
  kind: 'file' | 'directory';
  name: string;
}

export interface FileSystemFileHandle extends FileSystemHandle {
  getFile: () => Promise<File>;
  createWritable: () => Promise<FileSystemWritableFileStream>;
  queryPermission?: (descriptor?: { mode?: 'read' | 'readwrite' }) => Promise<PermissionState>;
  requestPermission?: (descriptor?: { mode?: 'read' | 'readwrite' }) => Promise<PermissionState>;
}

export interface FileSystemWritableFileStream extends WritableStream {
  write: (data: any) => Promise<void>;
  seek: (position: number) => Promise<void>;
  truncate: (size: number) => Promise<void>;
}

export interface FilePickerAcceptType {
  description?: string;
  accept: Record<string, string[]>;
}

declare global {
  interface Window {
    showSaveFilePicker?: (options?: {
      suggestedName?: string;
      types?: FilePickerAcceptType[];
      excludeAcceptAllOption?: boolean;
    }) => Promise<FileSystemFileHandle>;
    showOpenFilePicker?: (options?: {
      types?: FilePickerAcceptType[];
      multiple?: boolean;
      excludeAcceptAllOption?: boolean;
    }) => Promise<FileSystemFileHandle[]>;
    AndroidPrinter?: {
      printHTML: (html: string, title?: string) => void;
    };
  }

  interface MediaTrackCapabilities {
    torch?: boolean;
  }

  interface MediaTrackConstraintSet {
    torch?: boolean;
  }
}

export interface DriveFile {
    id: string;
    name: string;
    mimeType: string;
    createdTime: string;
    modifiedTime?: string;
    size?: string;
}

export function formatDigits(num: number | string | undefined | null, style: 'western' | 'eastern' = 'western'): string {
  if (num === undefined || num === null) return '';
  const str = String(num);
  if (style === 'eastern') {
    const easternDigits = ['٠', '١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩'];
    return str.replace(/[0-9\u06F0-\u06F9]/g, (w) => {
      const code = w.charCodeAt(0);
      if (code >= 48 && code <= 57) return easternDigits[code - 48];
      return easternDigits[code - 0x06f0];
    });
  }
  return str.replace(/[\u0660-\u0669\u06F0-\u06F9]/g, (w) => {
    const code = w.charCodeAt(0);
    if (code >= 0x0660 && code <= 0x0669) return String(code - 0x0660);
    return String(code - 0x06f0);
  });
}
