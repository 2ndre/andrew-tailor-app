import { useAppStore } from "../store/useAppStore";

export interface HardwareScannerStatus {
  serialConnected: boolean;
  hidConnected: boolean;
  bleConnected: boolean;
  serialPortName?: string;
  hidDeviceName?: string;
  bleDeviceName?: string;
}

export interface BarcodeConsumerOptions {
  priority?: number;
  allowInsideInput?: boolean;
}

interface RegisteredConsumer {
  id: number;
  callback: (code: string) => void;
  priority: number;
  allowInsideInput: boolean;
}

const ARABIC_TO_ASCII_DIGITS: Record<string, string> = {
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

const CODE_TO_ASCII: Record<string, { normal: string; shift: string }> = {
  Minus: { normal: "-", shift: "_" },
  Equal: { normal: "=", shift: "+" },
  BracketLeft: { normal: "[", shift: "{" },
  BracketRight: { normal: "]", shift: "}" },
  Backslash: { normal: "\\", shift: "|" },
  Semicolon: { normal: ";", shift: ":" },
  Quote: { normal: "'", shift: '"' },
  Comma: { normal: ",", shift: "<" },
  Period: { normal: ".", shift: ">" },
  Slash: { normal: "/", shift: "?" },
  Backquote: { normal: "`", shift: "~" },
  Space: { normal: " ", shift: " " },
  NumpadDivide: { normal: "/", shift: "/" },
  NumpadMultiply: { normal: "*", shift: "*" },
  NumpadSubtract: { normal: "-", shift: "-" },
  NumpadAdd: { normal: "+", shift: "+" },
  NumpadDecimal: { normal: ".", shift: "." },
};

/**
 * Recovers ASCII character from KeyboardEvent when OS IME is set to Arabic or non-Latin layout.
 */
export const extractHardwareKeyChar = (
  e: KeyboardEvent,
  normalizeArabic = true,
): string => {
  const key = e.key || "";
  if (key.length !== 1) return "";

  // Standard printable ASCII (0x20..0x7E)
  if (/^[\x20-\x7E]$/.test(key)) {
    return key;
  }

  if (!normalizeArabic) {
    return key;
  }

  // Convert Eastern Arabic / Persian numerals directly
  if (ARABIC_TO_ASCII_DIGITS[key]) {
    return ARABIC_TO_ASCII_DIGITS[key];
  }

  // Recover physical QWERTY symbol using KeyboardEvent.code (critical on Windows/Android Arabic IME)
  const code = e.code || "";
  if (code.startsWith("Digit") && code.length === 6) {
    return code[5];
  }
  if (code.startsWith("Numpad") && code.length === 7 && /\d/.test(code[6])) {
    return code[6];
  }
  if (code.startsWith("Key") && code.length === 4) {
    const ch = code[3];
    return e.shiftKey ? ch.toUpperCase() : ch.toLowerCase();
  }
  if (CODE_TO_ASCII[code]) {
    return e.shiftKey ? CODE_TO_ASCII[code].shift : CODE_TO_ASCII[code].normal;
  }

  return key;
};

/**
 * Normalizes scanned string: converts Arabic/Persian numerals, strips control chars and configured prefix.
 */
export const normalizeScannedBarcode = (raw: string): string => {
  if (!raw) return "";
  const settings = useAppStore.getState().settings;
  const normalizeArabic = settings?.barcodeArabicNormalization !== false;

  let cleaned = raw.replace(/[\r\n\t\0\x02\x03]+/g, "").trim();

  if (normalizeArabic) {
    cleaned = cleaned.replace(/[٠-٩۰-۹]/g, (d) => ARABIC_TO_ASCII_DIGITS[d] || d);
  }

  const prefix = settings?.barcodeScannerPrefix || "";
  if (prefix && cleaned.startsWith(prefix)) {
    cleaned = cleaned.slice(prefix.length).trim();
  }

  return cleaned;
};

let nextConsumerId = 1;
const consumers: RegisteredConsumer[] = [];
let globalListenersAttached = false;

// Keyboard Wedge state
let keyBuffer = "";
let lastKeyTimestamp = 0;
let noneSuffixTimer: ReturnType<typeof setTimeout> | null = null;
let lastDispatchedCode = "";
let lastDispatchedTime = 0;

// Direct Serial / HID / BLE state
let activeScannerSerialPort: any = null;
let activeScannerSerialReader: any = null;
let serialReadAbort = false;
let activeScannerHidDevice: any = null;
let hidInputBuffer = "";
let hidFlushTimer: ReturnType<typeof setTimeout> | null = null;
let activeScannerBleDevice: any = null;
let activeScannerBleChar: any = null;
let bleInputBuffer = "";
let bleFlushTimer: ReturnType<typeof setTimeout> | null = null;
let bleCharListener: ((e: any) => void) | null = null;

const getScannerStatusSnapshot = (): HardwareScannerStatus => ({
  serialConnected: Boolean(activeScannerSerialPort),
  hidConnected: Boolean(activeScannerHidDevice && activeScannerHidDevice.opened),
  bleConnected: Boolean(activeScannerBleDevice?.gatt?.connected && activeScannerBleChar),
  serialPortName: activeScannerSerialPort ? "منفذ COM / USB-Serial" : undefined,
  hidDeviceName: activeScannerHidDevice?.productName || (activeScannerHidDevice ? "قارئ USB HID" : undefined),
  bleDeviceName: activeScannerBleDevice?.name || (activeScannerBleDevice ? "قارئ بلوتوث BLE" : undefined),
});

export const getHardwareScannerStatus = (): HardwareScannerStatus =>
  getScannerStatusSnapshot();

const emitScannerStatus = () => {
  if (typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent("hardware-scanner-status", {
        detail: getScannerStatusSnapshot(),
      }),
    );
  }
};

const getTopConsumer = (isEditableTarget: boolean): RegisteredConsumer | null => {
  if (consumers.length === 0) return null;
  // Sorted highest priority first, latest registered wins ties
  const sorted = [...consumers].sort((a, b) =>
    b.priority !== a.priority ? b.priority - a.priority : b.id - a.id,
  );
  if (isEditableTarget) {
    return sorted.find((c) => c.allowInsideInput) || null;
  }
  return sorted[0] || null;
};

export const dispatchHardwareScan = (
  rawCode: string,
  options?: { isEditableTarget?: boolean },
): boolean => {
  const settings = useAppStore.getState().settings;
  if (settings?.barcodeScannerType === "camera") {
    return false;
  }

  const normalized = normalizeScannedBarcode(rawCode);
  if (normalized.length < 2) return false;

  // Debounce identical burst duplicates (within 250ms from serial + wedge overlap)
  const now = Date.now();
  if (normalized === lastDispatchedCode && now - lastDispatchedTime < 250) {
    return true;
  }

  const consumer = getTopConsumer(Boolean(options?.isEditableTarget));
  if (!consumer) return false;

  lastDispatchedCode = normalized;
  lastDispatchedTime = now;

  setTimeout(() => {
    try {
      consumer.callback(normalized);
    } catch (err) {
      console.error("Hardware barcode consumer error:", err);
    }
  }, 15);
  return true;
};

const isEditableElement = (target: EventTarget | null): boolean => {
  if (!(target instanceof HTMLElement)) return false;
  if (target.dataset?.barcodeInput === "true") return false;
  const tag = target.tagName;
  if (tag === "INPUT") {
    const inputType = (target as HTMLInputElement).type;
    if (
      inputType === "button" ||
      inputType === "submit" ||
      inputType === "checkbox" ||
      inputType === "radio" ||
      inputType === "file"
    ) {
      return false;
    }
    return true;
  }
  return tag === "TEXTAREA" || tag === "SELECT" || target.isContentEditable;
};

const handleGlobalWedgeKeyDown = (e: KeyboardEvent) => {
  const settings = useAppStore.getState().settings;
  const scannerType = settings?.barcodeScannerType || "keyboard";
  if (scannerType === "camera") return;
  if (e.ctrlKey || e.altKey || e.metaKey) return;

  const target = e.target as HTMLElement | null;
  const editable = isEditableElement(target);
  const topConsumer = getTopConsumer(editable);
  if (!topConsumer) return;

  const suffixSetting = settings?.barcodeScannerSuffix || "Enter";
  const normalizeArabic = settings?.barcodeArabicNormalization !== false;

  if (noneSuffixTimer) {
    clearTimeout(noneSuffixTimer);
    noneSuffixTimer = null;
  }

  const isTerminatorKey =
    (suffixSetting === "Enter" && e.key === "Enter") ||
    (suffixSetting === "Tab" && (e.key === "Tab" || e.key === "Enter"));

  if (isTerminatorKey) {
    const candidate = keyBuffer;
    keyBuffer = "";
    lastKeyTimestamp = 0;

    if (candidate.length >= 2) {
      const dispatched = dispatchHardwareScan(candidate, {
        isEditableTarget: editable,
      });
      if (dispatched) {
        e.preventDefault();
        e.stopPropagation();
      }
    }
    return;
  }

  if (e.key.length > 1) return;

  const now = Date.now();
  const delta = now - lastKeyTimestamp;
  // 95ms window tolerates Bluetooth HID jitter across Windows, Android, iOS while filtering human typing
  if (lastKeyTimestamp > 0 && delta > 95) {
    keyBuffer = "";
  }
  lastKeyTimestamp = now;

  const ch = extractHardwareKeyChar(e, normalizeArabic);
  if (!ch) return;

  keyBuffer += ch;

  // If scanner has "None" suffix or user holds a scanner without CR/LF, auto-flush after 115ms idle
  if (suffixSetting === "None" && keyBuffer.length >= 3) {
    const snapshot = keyBuffer;
    noneSuffixTimer = setTimeout(() => {
      if (keyBuffer === snapshot && snapshot.length >= 3) {
        keyBuffer = "";
        lastKeyTimestamp = 0;
        dispatchHardwareScan(snapshot, { isEditableTarget: editable });
      }
    }, 115);
  }
};

const ensureGlobalWedgeAttached = () => {
  if (globalListenersAttached || typeof window === "undefined") return;
  window.addEventListener("keydown", handleGlobalWedgeKeyDown, true);
  globalListenersAttached = true;
};

const maybeDetachGlobalWedge = () => {
  if (
    globalListenersAttached &&
    consumers.length === 0 &&
    typeof window !== "undefined"
  ) {
    window.removeEventListener("keydown", handleGlobalWedgeKeyDown, true);
    globalListenersAttached = false;
    keyBuffer = "";
  }
};

export const registerBarcodeConsumer = (
  callback: (code: string) => void,
  options: BarcodeConsumerOptions = {},
): (() => void) => {
  const id = nextConsumerId++;
  consumers.push({
    id,
    callback,
    priority: options.priority ?? 20,
    allowInsideInput: options.allowInsideInput ?? false,
  });
  ensureGlobalWedgeAttached();

  return () => {
    const idx = consumers.findIndex((c) => c.id === id);
    if (idx !== -1) {
      consumers.splice(idx, 1);
    }
    maybeDetachGlobalWedge();
  };
};

// =====================================================================
// DIRECT WIRED SERIAL / COM PORT BARCODE SCANNER (WebSerial API)
// =====================================================================
const startReadingSerialScannerPort = async (port: any) => {
  serialReadAbort = false;
  activeScannerSerialPort = port;
  emitScannerStatus();

  const decoder = new TextDecoder();
  let serialBuffer = "";
  let flushTimer: ReturnType<typeof setTimeout> | null = null;

  const flushLine = (raw: string) => {
    const clean = raw.trim();
    if (clean.length >= 2) {
      dispatchHardwareScan(clean, { isEditableTarget: false });
    }
  };

  try {
    while (port.readable && !serialReadAbort) {
      activeScannerSerialReader = port.readable.getReader();
      try {
        while (!serialReadAbort) {
          const { value, done } = await activeScannerSerialReader.read();
          if (done) break;
          if (!value) continue;

          serialBuffer += decoder.decode(value, { stream: true });
          if (flushTimer) {
            clearTimeout(flushTimer);
            flushTimer = null;
          }

          const parts = serialBuffer.split(/[\r\n]+/);
          if (parts.length > 1) {
            serialBuffer = parts.pop() || "";
            for (const part of parts) {
              flushLine(part);
            }
          } else if (serialBuffer.length >= 2) {
            const snap = serialBuffer;
            flushTimer = setTimeout(() => {
              if (serialBuffer === snap) {
                serialBuffer = "";
                flushLine(snap);
              }
            }, 90);
          }
        }
      } finally {
        try {
          activeScannerSerialReader?.releaseLock();
        } catch {}
        activeScannerSerialReader = null;
      }
    }
  } catch (err) {
    console.warn("Serial barcode scanner loop notice:", err);
  } finally {
    if (flushTimer) clearTimeout(flushTimer);
    activeScannerSerialPort = null;
    emitScannerStatus();
  }
};

export const connectDirectSerialScanner = async (
  baudRate?: number,
): Promise<{ success: boolean; error?: string }> => {
  if (typeof navigator === "undefined" || !("serial" in navigator)) {
    return {
      success: false,
      error: "منفذ Serial / COM غير مدعوم في هذا المتصفح. استخدم Chrome أو Edge أو نسخة سطح المكتب.",
    };
  }
  const isIframe = typeof window !== "undefined" && window.self !== window.top;
  if (isIframe) {
    return {
      success: false,
      error: "منفذ Serial محجوب داخل نافذة المعاينة. افتح التطبيق في نافذة مستقلة.",
    };
  }

  const effectiveBaud =
    Number(baudRate) || Number(useAppStore.getState().settings?.barcodeScannerBaudRate) || 9600;

  try {
    await disconnectSerialScanner();
    const port = await (navigator as any).serial.requestPort();
    if (!port) return { success: false, error: "CANCELLED" };

    if (!port.readable) {
      await port.open({ baudRate: effectiveBaud });
    }
    void startReadingSerialScannerPort(port);
    try {
      localStorage.setItem("andrew_scanner_serial_enabled", "true");
    } catch {}
    return { success: true };
  } catch (err: any) {
    if (
      err?.name === "NotFoundError" ||
      String(err?.message || "").toLowerCase().includes("cancel")
    ) {
      return { success: false, error: "CANCELLED" };
    }
    return {
      success: false,
      error: err?.message || "تعذر فتح منفذ قارئ الباركود السلكي (COM/Serial).",
    };
  }
};

export const disconnectSerialScanner = async (): Promise<void> => {
  serialReadAbort = true;
  try {
    await activeScannerSerialReader?.cancel();
  } catch {}
  try {
    activeScannerSerialReader?.releaseLock();
  } catch {}
  activeScannerSerialReader = null;
  try {
    await activeScannerSerialPort?.close();
  } catch {}
  activeScannerSerialPort = null;
  emitScannerStatus();
};

// =====================================================================
// DIRECT USB HID BARCODE SCANNER (WebHID API - POS HID Scanners)
// =====================================================================
const decodeHidScannerReport = (data: DataView): string => {
  if (!data || data.byteLength === 0) return "";
  const bytes = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);

  // Heuristic 1: Standard POS HID Scanner (Usage Page 0x8C) ASCII payload or length-prefixed payload
  const printable: string[] = [];
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i];
    if (b >= 0x20 && b <= 0x7e) {
      printable.push(String.fromCharCode(b));
    } else if ((b === 0x0d || b === 0x0a) && printable.length > 0) {
      printable.push("\n");
    }
  }
  const textCandidate = printable.join("");
  if (textCandidate.trim().length >= 2) {
    return textCandidate;
  }

  // Heuristic 2: 8-byte HID Boot Keyboard Report ([modifiers, reserved, key1..key6])
  if (bytes.length >= 3) {
    const shift = (bytes[0] & 0x22) !== 0;
    let out = "";
    for (let i = 2; i < bytes.length; i++) {
      const usage = bytes[i];
      if (usage === 0) continue;
      if (usage >= 0x04 && usage <= 0x1d) {
        const letter = String.fromCharCode(65 + (usage - 0x04));
        out += shift ? letter : letter.toLowerCase();
      } else if (usage >= 0x1e && usage <= 0x26) {
        out += String(usage - 0x1d);
      } else if (usage === 0x27) {
        out += "0";
      } else if (usage === 0x28) {
        out += "\n";
      } else if (usage === 0x2c) {
        out += " ";
      } else if (usage === 0x2d) {
        out += shift ? "_" : "-";
      } else if (usage === 0x2e) {
        out += shift ? "+" : "=";
      } else if (usage === 0x37) {
        out += ".";
      } else if (usage === 0x38) {
        out += "/";
      }
    }
    return out;
  }

  return "";
};

const attachHidDevice = async (device: any) => {
  if (!device) return;
  if (!device.opened) {
    await device.open();
  }
  activeScannerHidDevice = device;
  emitScannerStatus();

  device.addEventListener("inputreport", (event: any) => {
    const chunk = decodeHidScannerReport(event.data);
    if (!chunk) return;
    hidInputBuffer += chunk;
    if (hidFlushTimer) {
      clearTimeout(hidFlushTimer);
      hidFlushTimer = null;
    }

    if (hidInputBuffer.includes("\n") || hidInputBuffer.includes("\r")) {
      const parts = hidInputBuffer.split(/[\r\n]+/);
      hidInputBuffer = parts.pop() || "";
      for (const part of parts) {
        if (part.trim().length >= 2) {
          dispatchHardwareScan(part.trim(), { isEditableTarget: false });
        }
      }
    } else {
      const snap = hidInputBuffer;
      hidFlushTimer = setTimeout(() => {
        if (hidInputBuffer === snap && snap.trim().length >= 2) {
          hidInputBuffer = "";
          dispatchHardwareScan(snap.trim(), { isEditableTarget: false });
        }
      }, 95);
    }
  });
};

export const connectDirectHidScanner = async (): Promise<{
  success: boolean;
  deviceName?: string;
  error?: string;
}> => {
  if (typeof navigator === "undefined" || !("hid" in navigator)) {
    return {
      success: false,
      error: "منفذ WebHID غير مدعوم في هذا المتصفح. استخدم وضع لوحة المفاتيح (Keyboard Wedge) أو Chrome/Edge.",
    };
  }
  const isIframe = typeof window !== "undefined" && window.self !== window.top;
  if (isIframe) {
    return {
      success: false,
      error: "منفذ HID محجوب داخل نافذة المعاينة. افتح التطبيق في نافذة مستقلة.",
    };
  }

  try {
    const devices = await (navigator as any).hid.requestDevice({
      filters: [{ usagePage: 0x8c }, {}],
    }).catch(() => (navigator as any).hid.requestDevice({ filters: [] }));

    if (!Array.isArray(devices) || devices.length === 0) {
      return { success: false, error: "CANCELLED" };
    }

    await disconnectHidScanner();
    const device = devices[0];
    await attachHidDevice(device);
    try {
      localStorage.setItem("andrew_scanner_hid_enabled", "true");
    } catch {}
    return {
      success: true,
      deviceName: device.productName || "قارئ USB HID",
    };
  } catch (err: any) {
    if (
      err?.name === "NotFoundError" ||
      String(err?.message || "").toLowerCase().includes("cancel")
    ) {
      return { success: false, error: "CANCELLED" };
    }
    return {
      success: false,
      error: err?.message || "تعذر الاتصال بقارئ الباركود عبر USB HID.",
    };
  }
};

export const disconnectHidScanner = async (): Promise<void> => {
  if (hidFlushTimer) {
    clearTimeout(hidFlushTimer);
    hidFlushTimer = null;
  }
  hidInputBuffer = "";
  try {
    if (activeScannerHidDevice?.opened) {
      await activeScannerHidDevice.close();
    }
  } catch {}
  activeScannerHidDevice = null;
  emitScannerStatus();
};

// =====================================================================
// DIRECT WIRELESS BLUETOOTH BLE GATT SCANNER (Web Bluetooth API)
// =====================================================================
const SCANNER_BLE_OPTIONAL_SERVICES = [
  "6e400001-b5a3-f393-e0a9-e50e24dcca9e", // Nordic UART Service (NUS)
  "0000ffe0-0000-1000-8000-00805f9b34fb", // HM-10 / Serial BLE Barcode Modules
  "00001812-0000-1000-8000-00805f9b34fb", // HID over GATT
  "0000ff00-0000-1000-8000-00805f9b34fb", // Common Handheld Scanner BLE Service
  "0000fff0-0000-1000-8000-00805f9b34fb", // Alternate Handheld Scanner BLE Service
  "49535343-fe7d-4ae5-8fa9-9fafd205e455", // ISSC / Microchip Transparent UART
  "e7810a71-73ae-499d-8c15-faa9aef0c3f2", // Generic BLE Serial Module
];

export const isBleScannerSupported = (): boolean =>
  typeof navigator !== "undefined" && "bluetooth" in navigator;

export const isWebHidSupported = (): boolean =>
  typeof navigator !== "undefined" && "hid" in navigator;

export const isWebSerialSupported = (): boolean =>
  typeof navigator !== "undefined" && "serial" in navigator;

const attachBleScannerDevice = async (device: any): Promise<void> => {
  if (!device?.gatt) throw new Error("جهاز البلوتوث المختار لا يدعم الاتصال عبر GATT.");
  const server = device.gatt.connected ? device.gatt : await device.gatt.connect();
  const services = await server.getPrimaryServices();

  let notifyChar: any = null;
  for (const svc of services) {
    try {
      const chars = await svc.getCharacteristics();
      const candidate = chars.find(
        (c: any) => c.properties?.notify || c.properties?.indicate,
      );
      if (candidate) {
        notifyChar = candidate;
        break;
      }
    } catch {}
  }

  if (!notifyChar) {
    throw new Error(
      "لم يتم العثور على قناة إشعار بيانات (Notify Characteristic) في ماسح البلوتوث. إذا كان يعمل كـ Bluetooth HID فيكفي إقرانه بنظام التشغيل.",
    );
  }

  const decoder = new TextDecoder();
  bleCharListener = (event: any) => {
    const val: DataView | undefined = event?.target?.value;
    if (!val || val.byteLength === 0) return;
    const chunk = decoder.decode(new Uint8Array(val.buffer, val.byteOffset, val.byteLength));
    if (!chunk) return;
    bleInputBuffer += chunk;
    if (bleFlushTimer) {
      clearTimeout(bleFlushTimer);
      bleFlushTimer = null;
    }
    if (bleInputBuffer.includes("\n") || bleInputBuffer.includes("\r")) {
      const parts = bleInputBuffer.split(/[\r\n]+/);
      bleInputBuffer = parts.pop() || "";
      for (const part of parts) {
        if (part.trim().length >= 2) {
          dispatchHardwareScan(part.trim(), { isEditableTarget: false });
        }
      }
    } else {
      const snap = bleInputBuffer;
      bleFlushTimer = setTimeout(() => {
        if (bleInputBuffer === snap && snap.trim().length >= 2) {
          bleInputBuffer = "";
          dispatchHardwareScan(snap.trim(), { isEditableTarget: false });
        }
      }, 95);
    }
  };

  await notifyChar.startNotifications();
  notifyChar.addEventListener("characteristicvaluechanged", bleCharListener);

  const onBleDisconnect = () => {
    activeScannerBleChar = null;
    activeScannerBleDevice = null;
    emitScannerStatus();
  };
  device.addEventListener("gattserverdisconnected", onBleDisconnect, { once: true });

  activeScannerBleDevice = device;
  activeScannerBleChar = notifyChar;
  emitScannerStatus();
};

export const connectDirectBleScanner = async (): Promise<{
  success: boolean;
  deviceName?: string;
  error?: string;
}> => {
  if (!isBleScannerSupported()) {
    return {
      success: false,
      error: "Web Bluetooth غير مدعوم في هذا المتصفح. استخدم Chrome أو Edge أو إقران Bluetooth HID في النظام.",
    };
  }
  const isIframe = typeof window !== "undefined" && window.self !== window.top;
  if (isIframe) {
    return {
      success: false,
      error: "البلوتوث المباشر محجوب داخل نافذة المعاينة الجانبية. افتح التطبيق في نافذة مستقلة.",
    };
  }

  try {
    await disconnectBleScanner();
    const device = await (navigator as any).bluetooth.requestDevice({
      acceptAllDevices: true,
      optionalServices: SCANNER_BLE_OPTIONAL_SERVICES,
    });
    if (!device) return { success: false, error: "CANCELLED" };

    await attachBleScannerDevice(device);
    const devName = device.name || "قارئ بلوتوث BLE";
    try {
      localStorage.setItem("andrew_scanner_ble_enabled", "true");
      if (device.id) localStorage.setItem("andrew_scanner_ble_id", String(device.id));
      localStorage.setItem("andrew_scanner_ble_name", devName);
    } catch {}
    return { success: true, deviceName: devName };
  } catch (err: any) {
    if (
      err?.name === "NotFoundError" ||
      String(err?.message || "").toLowerCase().includes("cancel")
    ) {
      return { success: false, error: "CANCELLED" };
    }
    return {
      success: false,
      error: err?.message || "تعذر الاتصال بماسح الباركود اللاسلكي عبر BLE.",
    };
  }
};

export const disconnectBleScanner = async (): Promise<void> => {
  if (bleFlushTimer) {
    clearTimeout(bleFlushTimer);
    bleFlushTimer = null;
  }
  bleInputBuffer = "";
  try {
    if (activeScannerBleChar && bleCharListener) {
      activeScannerBleChar.removeEventListener("characteristicvaluechanged", bleCharListener);
      await activeScannerBleChar.stopNotifications().catch(() => {});
    }
  } catch {}
  try {
    if (activeScannerBleDevice?.gatt?.connected) {
      activeScannerBleDevice.gatt.disconnect();
    }
  } catch {}
  bleCharListener = null;
  activeScannerBleChar = null;
  activeScannerBleDevice = null;
  emitScannerStatus();
};

export const disconnectHardwareScanners = async (): Promise<void> => {
  await Promise.all([
    disconnectSerialScanner(),
    disconnectHidScanner(),
    disconnectBleScanner(),
  ]);
  try {
    localStorage.removeItem("andrew_scanner_serial_enabled");
    localStorage.removeItem("andrew_scanner_hid_enabled");
    localStorage.removeItem("andrew_scanner_ble_enabled");
  } catch {}
};

export const autoReconnectHardwareScanners = async (): Promise<void> => {
  const settings = useAppStore.getState().settings;
  if (
    settings?.barcodeScannerType !== "direct" &&
    settings?.barcodeScannerType !== "all"
  ) {
    return;
  }

  const isIframe = typeof window !== "undefined" && window.self !== window.top;
  if (isIframe) return;

  const baudRate = Number(settings?.barcodeScannerBaudRate) || 9600;

  try {
    if (
      localStorage.getItem("andrew_scanner_serial_enabled") === "true" &&
      !activeScannerSerialPort &&
      typeof navigator !== "undefined" &&
      "serial" in navigator
    ) {
      const ports = await (navigator as any).serial.getPorts().catch(() => []);
      if (Array.isArray(ports) && ports.length > 0) {
        const port = ports[0];
        if (!port.readable) {
          await port.open({ baudRate }).catch(() => {});
        }
        if (port.readable) {
          void startReadingSerialScannerPort(port);
        }
      }
    }
  } catch {}

  try {
    if (
      localStorage.getItem("andrew_scanner_hid_enabled") === "true" &&
      !activeScannerHidDevice &&
      typeof navigator !== "undefined" &&
      "hid" in navigator
    ) {
      const devs = await (navigator as any).hid.getDevices().catch(() => []);
      if (Array.isArray(devs) && devs.length > 0) {
        await attachHidDevice(devs[0]).catch(() => {});
      }
    }
  } catch {}

  try {
    if (
      localStorage.getItem("andrew_scanner_ble_enabled") === "true" &&
      !activeScannerBleDevice &&
      typeof (navigator as any)?.bluetooth?.getDevices === "function"
    ) {
      const savedBleId = localStorage.getItem("andrew_scanner_ble_id") || "";
      const devs = await (navigator as any).bluetooth.getDevices().catch(() => []);
      if (Array.isArray(devs) && devs.length > 0) {
        const target = (savedBleId && devs.find((d: any) => d.id === savedBleId)) || devs[0];
        if (target) {
          await attachBleScannerDevice(target).catch(() => {});
        }
      }
    }
  } catch {}
};
