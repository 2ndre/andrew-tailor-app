import { AppSettings } from '../types';
import { syncStoredDigitStyle } from './digitShapingService';

const SETTINGS_KEY = 'andrew_tailor_settings';

export const loadSettings = (): AppSettings => {
  const defaultShortcuts = { pos_pay: 'F9', pos_search: 'F10', pos_scan: 'F8', pos_hold: 'F4', pos_cancel: 'Escape' };
  
  const defaultSettings: AppSettings = {
    urgentThreshold: 1,
    orderLeadDays: 1,
    reminderInterval: 4,
    repeatIntervalHours: 4,
    notificationHour: 9,
    notificationMinute: 0,
    whatsappTemplate: "مرحباً {name}،\nتم تجهيز طلبك ({type}) رقم {id} من محل {appName}. ✅\nيمكنك الحضور للاستلام.",
    enableWhatsApp: true,
    pin: '',
    autoLockTimeout: 0,
    theme: 'light',
    uiDensity: 'compact',
    logo: undefined,
    logoBgColor: 'transparent',
    splashBgColor: '#0f172a',
    logoMaskColor: 'gold',
    appName: 'أندرو',
    appDescription: 'لا ندعي التميز بل نصنعه',
    receiptQrLink: 'https://maps.app.goo.gl/9yCx9W8xrk3FXAXX7',
    googleDriveClientId: '1024613520156-6ovigofm95r79b0ukf600gvla08loqdf.apps.googleusercontent.com',
    googleDriveClientSecret: '',
    googleDriveApiKey: '',
    googleDriveRedirectUri: '',
    googleDriveConnectedUser: undefined,
    shortcuts: defaultShortcuts,
    androidLauncherShortcuts: ["new_order", "pos", "deliveries_today", "quick_note"],
    enableDynamicShortcuts: true,
    
    // Print Settings Defaults
    printHeader: 'لا ندعي التميز بل نصنعه',
    printFooter: 'شكراً لزيارتكم',
    invoiceTerms: '',
    printFontFamily: 'courier',
    enableVat: false,
    vatRate: 15,
    taxNumber: '',
    showLogoOnReceipt: true,
    showPhoneOnReceipt: true,
    shopPhone: '',
    defaultPaperSize: '58mm',
    defaultThermalPaperSize: '58mm',
    defaultBarcodePaperSize: '50x30',
    defaultDocumentPaperSize: 'A4',
    enableSilentPrint: false,
    skipPreviewForBarcodeAndThermal: false,
    
    measurementUnit: 'cm',
    defaultDepositPercent: 0,
    numberFormatStyle: 'western',

    // Security
    securityQuestion: '',
    securityAnswer: '',
    enablePrivacyMode: false,
    strictDeleteMode: false,
    enableBackupEncryption: false,
    backupEncryptionKey: '',
    enableBiometric: false, // Default is false

    // Cloud
    wifiOnlySync: false,
    enableDataSaver: false,
    syncFrequency: 'realtime',
    showSyncProgressNotification: true,

    // Sounds & Haptics
    enableSounds: true,
    soundVolume: 0.5,
    enableHaptics: true,
    hapticIntensity: 'medium',
    
    // Updated Sound Settings
    soundTheme: 'soft',
    enableClickSounds: true,
    enableNotificationSounds: true,

    // Storage Optimization Defaults
    lowStorageMode: false,
    autoMaintenance: {
        enabled: false,
        deleteOldImages: false,
        deleteOldNotifications: true,
        frequency: 'weekly'
    },

    // SMS & Hardware Configuration
    enableSms: false,
    smsProvider: 'twilio',
    smsTwilioSid: '',
    smsTwilioAuthToken: '',
    smsTwilioNumber: '',
    smsMsegatApiKey: '',
    smsMsegatUsername: '',
    smsMsegatSender: '',
    smsUnifonicAppSid: '',
    smsUnifonicSender: '',
    smsCustomUrl: '',
    smsTemplateReady: "مرحباً {name}،\nطلبك جاهز للاستلام رقم التذكرة {id}. شكراً لزيارتنا! ✨",
    smsTemplateFitting: "مرحباً {name}،\nنود تذكيرك بموعد بروفة طلبك غداً في المحل. 📏",
    smsTemplateDelay: "نعتذر {name}،\nيوجد تأخير بسيط في طلبك رقم {id} لضغط العمل وسنخطرك عند الجهوزية.",
    smsAutoSendOnReady: false,
    smsAutoSendOnCreate: false,

    printerConnectionType: 'system',
    printerIpAddress: '192.168.1.100',
    printerPortNumber: '9100',
    printerMacAddress: '',
    bluetoothAutoReconnect: true,
    printerPrintSpeed: 4,
    printerDensity: 10,
    rawbtNoAskOpenUrl: true,

    // Per-Category Printer Profiles
    thermalPrinterName: '',
    thermalConnectionMode: 'inherit',
    thermalDriverType: 'escpos',
    thermalIpAddress: '192.168.1.100',
    thermalPortNumber: '9100',
    thermalBaudRate: 9600,
    thermalMacAddress: '',

    barcodePrinterName: '',
    barcodeConnectionMode: 'inherit',
    barcodeDriverType: 'escpos',
    barcodeIpAddress: '192.168.1.101',
    barcodePortNumber: '9100',
    barcodeBaudRate: 9600,
    barcodeMacAddress: '',
    barcodeSeparateLabels: true,

    documentPrinterName: '',
    documentConnectionMode: 'system',
    documentOrientation: 'portrait',
    documentColorMode: 'color',
    documentDuplexMode: 'simplex',
    documentCopiesCount: 1,

    // Wired & Wireless Scanners
    barcodeScannerType: 'all',
    scannerConnectionProfile: 'all',
    barcodeScannerBaudRate: 9600,
    barcodeScannerBleName: '',
    barcodeScannerPrefix: '',
    barcodeScannerSuffix: 'Enter',
    barcodeArabicNormalization: true,
    
    // Extended POS & Inventory Settings
    enableShifts: false,
    posReceiptFooter: 'شكراً لزيارتكم!',
    posAutoPrint: false,
    posMode: 'retail',
    posEnableDiscounts: true,
    posDefaultDiscountType: 'fixed',
    posDefaultDiscountValue: 0,
    posMaxDiscountPercent: 100,
    posAllowPriceEdit: true,
    posAutoFocusScanner: true,
    posShowProfitInCart: false,
    posRoundingMode: 'none',
    posRequireCustomer: false,
    posQuickCashList: '50,100,200,500',
    posDefaultPayment: 'cash',
    preventNegativeStock: false,
    lowStockAlerts: true,
    lowStockThreshold: 5,
    defaultMinStockLevel: 5,
    inventoryDefaultBarcodeType: 'linear',
    inventoryBarcodePrefix: '',
    inventoryDefaultProfitMargin: 30,
    inventoryLowPriceGuard: true,
    inventoryReorderDays: 14,
    inventoryAutoGenerateSku: true,
    inventoryShowCostInList: true,
    stocktakingMode: 'all',
    stocktakingDedupSerials: true,
    stocktakingBlindCount: false,
    stocktakingAutoSaveDraft: true,
    stocktakingDefaultStep: 1,
    stocktakingVarianceWarningPct: 10,
    stocktakingRequireNoteOnVariance: false,
    stocktakingUncountedAction: 'ignore',
    cameraPreferredFacing: 'environment',
    cameraAutoTorch: false,
    cameraContinuousScan: false,
    cameraScanCooldownMs: 1200,
    cameraScanFeedback: true,
    cameraDefaultZoom: 1.0,
    cameraHighContrastEnhance: true,
    cameraResolution: 'fhd',
    cameraBarcodeFormatFilter: 'all',
    cameraAutofocusMode: 'continuous',
    taxRate: 0,
    taxInclusive: false,
    customBarcodeDefaultName: "",
    customBarcodeDefaultAmount: "",
    customBarcodeDefaultNotes: "",
    customBarcodeDefaultType: "qr",
    customBarcodePaperSize: "50x30",
    customBarcodeShowLogo: true,
    customBarcodeShowAmount: true,
    customBarcodeShowNotes: true,
    customBarcodeLinearCode: "",

    // Dynamic Print Customization
    barcodeFontFamily: "cairo",
    barcodeFontSize: "large",
    barcodeFontWeight: "black",
    barcodeSideMargins: "1mm",
    barcodeBorderThickness: "thin",
    barcodeQrSize: "standard",
    barcodeGraphicsContrast: "ultra_sharp",
    barcodeBottomMarginMm: 1.35,
    barcodeShowAmount: true,
    barcodeShowNotes: true,

    thermalFontFamily: "cairo",
    thermalFontSize: "standard",
    thermalFontWeight: "bold", // fixed to allowed literal
    thermalSideMargins: "2mm",
    thermalDividerThickness: "2px_solid",
    thermalLogoContrast: "standard", // fixed to allowed literal
    thermalShowQr: true,
    thermalItemDetailsDensity: "comfortable",

    a4a5FontFamily: "cairo",
    a4a5FontSize: "medium",
    a4a5FontWeight: "black",
    a4a5SideMargins: "10mm",
    a4a5BorderThickness: "medium_2px", // fixed to allowed literal
    a4a5TableStyle: "bordered_grid", // fixed to allowed literal
    a4a5HeaderStyle: "modern_badge",
    a4a5ShowStampBox: true,
    a4a5ShowWatermark: false,
    tsplBarcodeGap: 2,
    escposFeedMargin: 15,
    autoFeedOffsetBarcode: 0,
    autoFeedOffsetThermal: 0,
    paperAlignmentBarcode: 0,
    paperAlignmentThermal: 0,

    // Live OTA Updates & Multi-Platform Defaults
    autoCheckUpdates: true,
    autoInstallCloudUpdates: false,
    githubRepoSlug: "",
    githubWorkflowToken: "",
  };

  try {
    const data = localStorage.getItem(SETTINGS_KEY);
    if (!data) return defaultSettings;

    const parsed = JSON.parse(data);

    // Clear legacy hardcoded linear barcode placeholder so it inherits from the regular barcode
    if (parsed && parsed.customBarcodeLinearCode === "10020030") {
      parsed.customBarcodeLinearCode = "";
    }

    // Temporary Migration logic for legacy Google Drive Client ID
    if (parsed.googleDriveClientId === '1024613520156-h82r4s620nm0g3grurkqhh2slif96b60.apps.googleusercontent.com') {
        parsed.googleDriveClientId = '1024613520156-6ovigofm95r79b0ukf600gvla08loqdf.apps.googleusercontent.com';
    }

    // Merge defaultSettings with saved settings so any missing property (like enableBiometric) gets inherited/retained
    return {
      ...defaultSettings,
      ...parsed
    };
  } catch (error) { 
    return defaultSettings;
  }
};

export const saveSettings = (settings: AppSettings) => {
  const sanitized: AppSettings = settings.githubWorkflowToken
    ? { ...settings, githubWorkflowToken: "" }
    : settings;
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(sanitized));
  syncStoredDigitStyle(settings.numberFormatStyle);
};
