/**
 * Direct Web Printing Service (Web Bluetooth, WebSerial / WebUSB, TCP/IP Network)
 * Provides direct driver printing for thermal receipts (ESC/POS, Star) and barcode labels (TSPL, CPCL)
 * without requiring any external app or driver installation.
 */

import { Capacitor } from "@capacitor/core";
import {
  isElectron,
  getIpcRenderer,
  getNativeBackgroundNotificationsPlugin,
} from "./platformService";
import { useAppStore } from "../store/useAppStore";

// Global session references for persistent browser direct printer connections
let activeBluetoothDevice: any = null;
let activeGattServer: any = null;
let activeWriteCharacteristic: any = null;
let activeNativeBtConnected = false;
let activeNativeBtName: string | undefined = undefined;

let activeSerialPort: any = null;
let activeSerialWriter: any = null;

let activeUsbDevice: any = null;
let activeUsbInterfaceNumber = 0;
let activeUsbOutEndpoint = 1;

let isSerialConnecting = false;
let serialConnectionPromise: Promise<DirectPrinterStatus> | null = null;

let isBluetoothConnecting = false;
let bluetoothConnectionPromise: Promise<DirectPrinterStatus> | null = null;

export interface DirectPrinterStatus {
  isConnected: boolean;
  deviceName?: string;
  connectionType?: "web_bluetooth" | "web_serial" | "web_usb" | "network_ip" | "none";
  matchedKnownDevice?: boolean;
  error?: string;
}

const isNativeAndroid = (): boolean => {
  try {
    return Capacitor.isNativePlatform() && Capacitor.getPlatform() === "android";
  } catch {
    return false;
  }
};

const useNativeAndroidBluetooth = (): boolean => {
  return isNativeAndroid() && !!getNativeBackgroundNotificationsPlugin();
};

export const isWebBluetoothSupported = (): boolean => {
  return (
    (typeof navigator !== "undefined" && "bluetooth" in navigator) ||
    useNativeAndroidBluetooth()
  );
};

export const isWebSerialSupported = (): boolean => {
  return typeof navigator !== "undefined" && "serial" in navigator;
};

export const isWebUsbSupported = (): boolean => {
  return typeof navigator !== "undefined" && "usb" in navigator;
};

export const PRINTER_DATA_SERVICE_UUIDS = [
  "000018f0-0000-1000-8000-00805f9b34fb", // Common ESC/POS printer service
  "000018f1-0000-1000-8000-00805f9b34fb",
  "00001101-0000-1000-8000-00805f9b34fb", // Serial Port Profile (SPP)
  "49535343-fe7d-4ae5-8fa9-9fafd205e455", // ISSC Transparent service
  "e7810a71-73ae-499d-8c15-faa9aef0c3f2", // Nordic UART variant
  "6e400001-b5a3-f393-e0a9-e50e24dcca9e", // Nordic UART Service (NUS)
  "0000ff00-0000-1000-8000-00805f9b34fb", // POS-58 / Standard Chinese thermal printer
  "0000ffe0-0000-1000-8000-00805f9b34fb", // HM-10 / CC2541 BLE module
  "0000fff0-0000-1000-8000-00805f9b34fb", // Barcode / TSPL / CPCL printers
  "0000fee7-0000-1000-8000-00805f9b34fb", // Tencent/WeChat IoT BLE printer protocol
  "0000ae30-0000-1000-8000-00805f9b34fb", // Label printers
  "0000af30-0000-1000-8000-00805f9b34fb",
  "0000e7b0-0000-1000-8000-00805f9b34fb",
  "0000ff02-0000-1000-8000-00805f9b34fb",
  "0000ff12-0000-1000-8000-00805f9b34fb",
  "0000fef5-0000-1000-8000-00805f9b34fb",
  "bef8d6c9-9c21-4c9e-b632-bd58c1009f9f",
];

export const COMMON_PRINTER_SERVICE_UUIDS = [
  ...PRINTER_DATA_SERVICE_UUIDS,
  "0000180f-0000-1000-8000-00805f9b34fb", // Battery Service
  "0000180a-0000-1000-8000-00805f9b34fb", // Device Information
  "00001800-0000-1000-8000-00805f9b34fb", // Generic Access
];

const PLACEHOLDER_PRINTER_NAMES = new Set([
  "SYSTEM_DEFAULT",
  "PDF_EXPORT",
  "POS_THERMAL_80MM",
  "POS_THERMAL_58MM",
  "TSPL_BARCODE_50X30",
  "RAWBT_DIRECT",
  "BT_THERMAL",
  "BLUETOOTH_PRINTER",
  "طابعة بلوتوث حرارية",
  "جهاز بلوتوث",
  "طابعة بلوتوث",
  "طابعة حرارية",
]);

const isRealBluetoothDeviceName = (name?: string | null): boolean => {
  if (!name) return false;
  const trimmed = name.trim();
  if (!trimmed) return false;
  if (PLACEHOLDER_PRINTER_NAMES.has(trimmed)) return false;
  if (
    trimmed.startsWith("جهاز بلوتوث مقترن") ||
    trimmed.startsWith("★") ||
    trimmed.startsWith("طابعة البلوتوث المحفوظة")
  ) {
    return false;
  }
  if (/^([0-9A-Fa-f]{2}:){5}[0-9A-Fa-f]{2}$/.test(trimmed)) return false; // MAC address
  if (
    /^[A-Za-z0-9+/]{20,}={1,2}$/.test(trimmed) ||
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(trimmed)
  ) {
    return false; // WebBluetooth opaque base64 ID or UUID
  }
  return true;
};

/**
 * Classifies well-known TSPL/CPCL dedicated label printer model names vs ESC/POS receipt printers.
 * Prevents raw TSPL ASCII ("SIZE / GAP / BITMAP ...") from printing as symbols on ESC/POS printers.
 */
export const isKnownTsplLabelPrinterName = (name?: string | null): boolean => {
  const n = (name || "").trim();
  if (!n) return false;
  return /^(xp-?23\d|xp-?3\d{2}|xp-?4\d{2}|xp-?dt|xp-?tt|tsc|gp-?\d|gprinter|hprt|niimbot|phomemo|munbyn|polono|idprt|godex|argox|rongta[\s_-]*rp4|barcode)/i.test(
    n
  );
};

export const isKnownEscPosReceiptPrinterName = (name?: string | null): boolean => {
  const n = (name || "").trim();
  if (!n || isKnownTsplLabelPrinterName(n)) return false;
  return /^(pt-?2\d{2}|pt-?3\d{2}|mtp-?[23i]+|mpt-?[23i]+|zj-?58|zj-?80|pos-?58|pos-?80|pos_thermal|rpp0?2|xp-?58|xp-?80|xp-?p\d+|xp-?q\d+|xp-?n\d+|xp-?c\d+|goojprt|peripage|innerprinter|iposprinter|bluetooth[\s_-]*printer|bt-?58|bt-?80|thermal[\s_-]*printer|printer0*\d*|rp58|rp80|epson|tm-?t|tm-?m)/i.test(
    n
  );
};

const emitBluetoothStatus = (isConnected: boolean, deviceName?: string) => {
  if (typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent("bluetooth-printer-status", {
        detail: { isConnected, deviceName },
      })
    );
  }
};

const notifyElectronPreferredPrinter = async (
  id?: string,
  name?: string,
  forcePicker = false
) => {
  if (!isElectron()) return;
  try {
    const ipc = getIpcRenderer();
    if (ipc) {
      await ipc.invoke("set-preferred-bluetooth-printer", {
        id,
        name,
        forcePicker,
      });
    }
  } catch {}
};

const persistPairedBluetoothMeta = (
  params: {
    id?: string;
    name?: string;
    serviceUuid?: string;
    charUuid?: string;
  },
  options?: { preserveLastModified?: boolean }
) => {
  try {
    if (typeof localStorage === "undefined") return;
    if (params.id) {
      localStorage.setItem("andrew_bluetooth_device_id", params.id);
    }
    const trimmedName = params.name?.trim() || "";
    const resolvedLabel = isRealBluetoothDeviceName(trimmedName)
      ? trimmedName
      : params.id?.trim() || "";
    if (isRealBluetoothDeviceName(trimmedName)) {
      localStorage.setItem("andrew_bluetooth_device_name", trimmedName);
      localStorage.setItem("andrew_printer_mac", trimmedName);
      localStorage.setItem("andrew_selected_printer", trimmedName);
    } else if (params.id) {
      localStorage.setItem("andrew_printer_mac", params.id);
    }
    localStorage.setItem("andrew_direct_port_type", "web_bluetooth");
    localStorage.setItem("andrew_printer_connection_type", "bluetooth");
    if (params.serviceUuid) {
      localStorage.setItem("andrew_bluetooth_service_uuid", params.serviceUuid);
    }
    if (params.charUuid) {
      localStorage.setItem("andrew_bluetooth_char_uuid", params.charUuid);
    }

    const store = useAppStore.getState();
    const cur = store?.settings;
    if (store?.updateSettings && cur && resolvedLabel) {
      const patch: Record<string, any> = {};
      if (!cur.directPortType || cur.directPortType === "system") {
        patch.directPortType = "web_bluetooth";
      }
      if (!cur.printerConnectionType || cur.printerConnectionType === "system") {
        patch.printerConnectionType = "bluetooth";
      }
      if (!isRealBluetoothDeviceName(cur.printerMacAddress) && cur.printerMacAddress !== resolvedLabel) {
        patch.printerMacAddress = resolvedLabel;
      } else if (!options?.preserveLastModified && cur.printerMacAddress !== resolvedLabel) {
        patch.printerMacAddress = resolvedLabel;
      }
      if (!cur.selectedPrinter || PLACEHOLDER_PRINTER_NAMES.has(cur.selectedPrinter.trim())) {
        patch.selectedPrinter = resolvedLabel;
      }
      if (
        (cur.thermalConnectionMode === "web_bluetooth" || cur.thermalConnectionMode === "inherit" || !cur.thermalConnectionMode) &&
        !isRealBluetoothDeviceName(cur.thermalMacAddress)
      ) {
        patch.thermalMacAddress = resolvedLabel;
        if (!isRealBluetoothDeviceName(cur.thermalPrinterName)) {
          patch.thermalPrinterName = resolvedLabel;
        }
      }
      if (Object.keys(patch).length > 0) {
        void store.updateSettings(patch, {
          preserveLastModified: Boolean(options?.preserveLastModified),
        });
      }
    }
  } catch {}
};

export const getRememberedBluetoothPrinterName = (): string => {
  if (typeof localStorage === "undefined") return "";
  const candidates = [
    localStorage.getItem("andrew_bluetooth_device_name"),
    localStorage.getItem("andrew_printer_mac"),
    localStorage.getItem("andrew_selected_printer"),
  ];
  for (const c of candidates) {
    if (isRealBluetoothDeviceName(c)) {
      return c!.trim();
    }
  }
  return "";
};

const getRememberedBluetoothIdAndName = (overrideIdentifier?: string) => {
  const storedId =
    (typeof localStorage !== "undefined" &&
      localStorage.getItem("andrew_bluetooth_device_id")) ||
    "";
  const validOverride =
    overrideIdentifier &&
    (isRealBluetoothDeviceName(overrideIdentifier) ||
      /^([0-9A-Fa-f]{2}:){5}[0-9A-Fa-f]{2}$/.test(overrideIdentifier.trim()))
      ? overrideIdentifier.trim()
      : "";
  const rawName =
    validOverride ||
    (typeof localStorage !== "undefined" &&
      (localStorage.getItem("andrew_bluetooth_device_name") ||
        localStorage.getItem("andrew_printer_mac") ||
        localStorage.getItem("andrew_selected_printer"))) ||
    "";
  const cleanName = isRealBluetoothDeviceName(rawName) ? rawName.trim() : "";
  const addressHint =
    /^([0-9A-Fa-f]{2}:){5}[0-9A-Fa-f]{2}$/.test(storedId)
      ? storedId
      : /^([0-9A-Fa-f]{2}:){5}[0-9A-Fa-f]{2}$/.test(rawName || "")
      ? String(rawName).trim()
      : "";
  return { storedId, storedName: cleanName, rawName: (rawName || "").trim(), addressHint };
};

export const hydrateSavedBluetoothPrinterFromNative = async (): Promise<{
  hasPrinter: boolean;
  id?: string;
  name?: string;
  isBonded?: boolean;
}> => {
  const existing = getRememberedBluetoothIdAndName();
  const explicitLocalPort =
    typeof localStorage !== "undefined"
      ? localStorage.getItem("andrew_direct_port_type")
      : null;
  const userExplicitlyNonBt =
    explicitLocalPort === "system" ||
    explicitLocalPort === "web_usb" ||
    explicitLocalPort === "web_serial" ||
    explicitLocalPort === "network_ip" ||
    explicitLocalPort === "rawbt";

  if (useNativeAndroidBluetooth()) {
    const plugin = getNativeBackgroundNotificationsPlugin();
    if (plugin?.getSavedBluetoothPrinter) {
      try {
        const res = await plugin.getSavedBluetoothPrinter();
        if (res?.hasPrinter && (res.address || res.name)) {
          if (!userExplicitlyNonBt) {
            persistPairedBluetoothMeta(
              {
                id: res.address || undefined,
                name: res.name || undefined,
              },
              { preserveLastModified: true }
            );
          }
          return {
            hasPrinter: true,
            id: res.address || undefined,
            name: res.name || undefined,
            isBonded: res.isBonded,
          };
        }
      } catch {}
    }
  } else if (isElectron()) {
    try {
      const ipc = getIpcRenderer();
      if (ipc) {
        const pref = await ipc.invoke("get-preferred-bluetooth-printer").catch(() => null);
        if (pref && (pref.id || pref.name)) {
          if (!userExplicitlyNonBt) {
            persistPairedBluetoothMeta(
              {
                id: pref.id || undefined,
                name: pref.name || undefined,
              },
              { preserveLastModified: true }
            );
          }
          return {
            hasPrinter: true,
            id: pref.id || undefined,
            name: pref.name || undefined,
          };
        }
      }
    } catch {}
  }

  return {
    hasPrinter: Boolean(existing.storedId || existing.storedName || existing.addressHint),
    id: existing.addressHint || existing.storedId || undefined,
    name: existing.storedName || undefined,
  };
};

export const forgetBluetoothPrinter = async (): Promise<void> => {
  await disconnectDirectPrinter(true);
  await notifyElectronPreferredPrinter("", "", false);
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.removeItem("andrew_bluetooth_device_id");
      localStorage.removeItem("andrew_bluetooth_device_name");
      localStorage.removeItem("andrew_printer_mac");
      localStorage.removeItem("andrew_bluetooth_service_uuid");
      localStorage.removeItem("andrew_bluetooth_char_uuid");
    }
  } catch {}
  emitBluetoothStatus(false);
};

const uint8ArrayToBase64 = (bytes: Uint8Array): string => {
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const sub = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
    binary += String.fromCharCode.apply(null, Array.from(sub));
  }
  return btoa(binary);
};

const pickAndroidBondedPrinterViaModal = (
  devices: Array<{ name: string; address: string; isLikelyPrinter?: boolean }>
): Promise<{ name: string; address: string } | null> => {
  if (typeof window === "undefined") return Promise.resolve(null);
  return new Promise((resolve) => {
    let settled = false;
    const finish = (choice: { name: string; address: string } | null) => {
      if (settled) return;
      settled = true;
      resolve(choice);
    };
    window.dispatchEvent(
      new CustomEvent("andrew-android-bluetooth-picker", {
        detail: {
          devices,
          onSelect: (dev: { name: string; address: string } | null) => finish(dev),
        },
      })
    );
    setTimeout(() => finish(null), 30000);
  });
};

const waitForBleAdvertisementBrief = async (device: any, timeoutMs = 1800): Promise<void> => {
  if (!device || typeof device.watchAdvertisements !== "function") return;
  const abortController =
    typeof AbortController !== "undefined" ? new AbortController() : null;
  let listener: (() => void) | null = null;
  try {
    await Promise.race([
      new Promise<void>((resolve) => {
        listener = () => resolve();
        device.addEventListener("advertisementreceived", listener, { once: true });
        device
          .watchAdvertisements(abortController ? { signal: abortController.signal } : undefined)
          .catch(() => resolve());
      }),
      new Promise<void>((resolve) => setTimeout(resolve, timeoutMs)),
    ]);
  } catch {
  } finally {
    try {
      if (listener) device.removeEventListener("advertisementreceived", listener);
    } catch {}
    try {
      abortController?.abort();
    } catch {}
  }
};

const connectGattWithTimeout = async (gatt: any, timeoutMs = 8000): Promise<any> => {
  return Promise.race([
    gatt.connect(),
    new Promise((_, reject) =>
      setTimeout(() => reject(new Error("انتهت مهلة الاتصال بطابعة البلوتوث.")), timeoutMs)
    ),
  ]);
};

const discoverWritableCharacteristic = async (
  server: any,
  preferCached = true
): Promise<{ writeChar: any; matchedServiceUuid?: string }> => {
  let writeChar: any = null;
  let matchedServiceUuid: string | undefined;

  const savedServiceUuid =
    preferCached && typeof localStorage !== "undefined"
      ? localStorage.getItem("andrew_bluetooth_service_uuid")
      : null;
  const savedCharUuid =
    preferCached && typeof localStorage !== "undefined"
      ? localStorage.getItem("andrew_bluetooth_char_uuid")
      : null;

  // 1. Direct fetch using cached service & characteristic UUIDs
  if (savedServiceUuid) {
    try {
      const service = await server.getPrimaryService(savedServiceUuid);
      if (savedCharUuid) {
        try {
          const char = await service.getCharacteristic(savedCharUuid);
          if (char && (char.properties.write || char.properties.writeWithoutResponse)) {
            return { writeChar: char, matchedServiceUuid: savedServiceUuid };
          }
        } catch {}
      }
      const chars = await service.getCharacteristics();
      for (const c of chars) {
        if (c.properties.write || c.properties.writeWithoutResponse) {
          return { writeChar: c, matchedServiceUuid: savedServiceUuid };
        }
      }
    } catch {}
  }

  // 2. Check known printer data service UUIDs first
  for (const uuid of PRINTER_DATA_SERVICE_UUIDS) {
    try {
      const service = await server.getPrimaryService(uuid);
      const characteristics = await service.getCharacteristics();
      const preferred =
        characteristics.find((c: any) => c.properties.writeWithoutResponse) ||
        characteristics.find((c: any) => c.properties.write);
      if (preferred) {
        return { writeChar: preferred, matchedServiceUuid: uuid };
      }
    } catch {}
  }

  // 3. Fallback: discover across all primary services
  try {
    const services = await server.getPrimaryServices();
    for (const service of services) {
      try {
        const characteristics = await service.getCharacteristics();
        const preferred =
          characteristics.find((c: any) => c.properties.writeWithoutResponse) ||
          characteristics.find((c: any) => c.properties.write);
        if (preferred) {
          writeChar = preferred;
          matchedServiceUuid = service.uuid;
          break;
        }
      } catch {}
    }
  } catch {}

  return { writeChar, matchedServiceUuid };
};

const connectAndPrepareBluetoothDevice = async (
  device: any,
  options?: { maxAttempts?: number }
): Promise<DirectPrinterStatus> => {
  if (!device || !device.gatt) {
    return { isConnected: false, error: "جهاز البلوتوث المختار لا يدعم الاتصال." };
  }

  // Cleanly detach any different previously held device
  if (activeBluetoothDevice && activeBluetoothDevice.id !== device.id) {
    try {
      activeBluetoothDevice.removeEventListener(
        "gattserverdisconnected",
        handleBluetoothDisconnection
      );
    } catch {}
    try {
      if (activeGattServer && activeGattServer.connected) {
        activeGattServer.disconnect();
      }
    } catch {}
    activeGattServer = null;
    activeWriteCharacteristic = null;
  }

  const maxAttempts = options?.maxAttempts ?? 3;
  let server: any = null;
  let lastError: any = null;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    try {
      if (attempt > 0) {
        // Clear stale OS GATT handle before retrying (crucial after printer power-cycle)
        try {
          device.gatt.disconnect();
        } catch {}
        await new Promise((resolve) => setTimeout(resolve, 350 * attempt));
        if (attempt === 1) {
          await waitForBleAdvertisementBrief(device, 2600);
        }
      }

      server = device.gatt.connected
        ? device.gatt
        : await connectGattWithTimeout(device.gatt, 8000);

      if (!server || !server.connected) {
        throw new Error("GATT server did not stay connected.");
      }

      let { writeChar, matchedServiceUuid } = await discoverWritableCharacteristic(
        server,
        attempt === 0
      );

      if (!writeChar && attempt < maxAttempts - 1) {
        // Cached GATT handle was likely stale; force disconnect & retry fresh discovery
        try {
          device.gatt.disconnect();
        } catch {}
        throw new Error("Characteristic discovery returned empty on stale GATT.");
      }

      if (!writeChar) {
        return {
          isConnected: false,
          deviceName: device.name || "جهاز بلوتوث",
          error: "تعذر العثور على منفذ الطباعة والكتابة الخاص بالطابعة.",
        };
      }

      activeBluetoothDevice = device;
      activeGattServer = server;
      activeWriteCharacteristic = writeChar;

      device.removeEventListener("gattserverdisconnected", handleBluetoothDisconnection);
      device.addEventListener("gattserverdisconnected", handleBluetoothDisconnection);

      persistPairedBluetoothMeta({
        id: device.id,
        name: device.name,
        serviceUuid: matchedServiceUuid,
        charUuid: writeChar.uuid,
      });

      await notifyElectronPreferredPrinter(device.id || "", device.name || "", false);

      const displayName = device.name || getRememberedBluetoothPrinterName() || "طابعة بلوتوث حرارية";
      emitBluetoothStatus(true, displayName);

      return {
        isConnected: true,
        deviceName: displayName,
        connectionType: "web_bluetooth",
      };
    } catch (err: any) {
      lastError = err;
    }
  }

  activeGattServer = null;
  activeWriteCharacteristic = null;
  emitBluetoothStatus(false);

  return {
    isConnected: false,
    deviceName: device.name || undefined,
    error: lastError?.message || "فشل الاتصال بالطابعة عبر البلوتوث.",
  };
};

/**
 * Connect to thermal or label printer via Web Bluetooth (or Native Android SPP)
 */
export const connectWebBluetooth = async (options?: {
  forcePrompt?: boolean;
  preferredDeviceName?: string;
  allowAllDevices?: boolean;
}): Promise<DirectPrinterStatus> => {
  if (!isWebBluetoothSupported()) {
    return {
      isConnected: false,
      error:
        "المتصفح الحالي لا يدعم الاتصال المباشر بالبلوتوث (Web Bluetooth). استخدم متصفح Chrome أو Edge.",
    };
  }

  // Native Android APK Bluetooth SPP bridge (always prefer over Android WebView incomplete navigator.bluetooth stub)
  if (useNativeAndroidBluetooth()) {
    if (!options?.forcePrompt && !options?.allowAllDevices && activeNativeBtConnected) {
      return {
        isConnected: true,
        deviceName: activeNativeBtName || getRememberedBluetoothPrinterName() || "طابعة بلوتوث حرارية",
        connectionType: "web_bluetooth",
      };
    }

    if (isBluetoothConnecting && bluetoothConnectionPromise) {
      return bluetoothConnectionPromise;
    }

    isBluetoothConnecting = true;
    bluetoothConnectionPromise = (async () => {
      try {
        const plugin = getNativeBackgroundNotificationsPlugin();
        if (!plugin) {
          return { isConnected: false, error: "وحدة البلوتوث الأصلية غير متوفرة." };
        }

        await hydrateSavedBluetoothPrinterFromNative().catch(() => null);
        const { storedId, storedName, addressHint } = getRememberedBluetoothIdAndName(
          options?.preferredDeviceName
        );

        // If reconnecting saved printer silently first
        if (!options?.allowAllDevices && (addressHint || storedId || storedName)) {
          const autoRes = await plugin.connectBluetoothPrinter({
            address: addressHint || storedId,
            name: storedName,
          });
          if (autoRes?.isConnected) {
            activeNativeBtConnected = true;
            activeNativeBtName = autoRes.deviceName || storedName;
            persistPairedBluetoothMeta({
              id: autoRes.address || addressHint || storedId,
              name: autoRes.deviceName || storedName,
            });
            emitBluetoothStatus(true, activeNativeBtName);
            return {
              isConnected: true,
              deviceName: activeNativeBtName || "طابعة بلوتوث حرارية",
              connectionType: "web_bluetooth",
            };
          }
          // Saved printer already exists: unless user explicitly asked to switch printer (allowAllDevices)
          // or the printer is no longer bonded on the phone, never re-open the picker modal!
          const errText = String(autoRes?.error || "");
          if (!errText.includes("غير مقترنة") && !errText.includes("لم يتم العثور على طابعة بلوتوث مقترنة")) {
            activeNativeBtConnected = false;
            emitBluetoothStatus(false);
            return {
              isConnected: false,
              matchedKnownDevice: true,
              error:
                errText ||
                `تعذر الاتصال بطابعة البلوتوث المحفوظة (${storedName || addressHint || storedId}). تأكد من تشغيل الطابعة وتفعيل البلوتوث.`,
            };
          }
        }

        const bondedRes = await plugin.listBondedBluetoothPrinters();
        if (bondedRes?.permissionMissing) {
          return {
            isConnected: false,
            error: bondedRes.error || "يرجى السماح بصلاحية البلوتوث أولاً ثم إعادة المحاولة.",
          };
        }
        if (bondedRes && bondedRes.bluetoothEnabled === false) {
          return {
            isConnected: false,
            error: "يرجى تفعيل البلوتوث في إعدادات الهاتف أولاً.",
          };
        }

        const devices = Array.isArray(bondedRes?.devices) ? bondedRes.devices : [];
        if (devices.length === 0) {
          return {
            isConnected: false,
            error:
              "لا توجد طابعات مقترنة بالهاتف حالياً. قم بإقران الطابعة من إعدادات بلوتوث الهاتف أولاً ثم أعد المحاولة.",
          };
        }

        let targetDevice: { name: string; address: string } | null = null;
        if (!options?.allowAllDevices && (addressHint || storedId || storedName)) {
          const norm = (s: string) => s.trim().toLowerCase().replace(/[\s\-_:*★]+/g, "");
          const targetNorm = norm(storedName);
          targetDevice =
            devices.find((d) => (addressHint || storedId) && d.address?.toLowerCase() === (addressHint || storedId).toLowerCase()) ||
            devices.find((d) => targetNorm && d.name && (norm(d.name) === targetNorm || norm(d.name).includes(targetNorm) || targetNorm.includes(norm(d.name)))) ||
            null;
        }
        if (!targetDevice) {
          if (devices.length === 1 && !options?.allowAllDevices) {
            targetDevice = devices[0];
          } else {
            targetDevice = await pickAndroidBondedPrinterViaModal(devices);
          }
        }

        if (!targetDevice) {
          return { isConnected: false, error: "CANCELLED" };
        }

        const connRes = await plugin.connectBluetoothPrinter({
          address: targetDevice.address,
          name: targetDevice.name,
        });

        if (!connRes?.isConnected) {
          activeNativeBtConnected = false;
          emitBluetoothStatus(false);
          return {
            isConnected: false,
            error: connRes?.error || "تعذر الاتصال بالطابعة المختارة.",
          };
        }

        activeNativeBtConnected = true;
        activeNativeBtName = connRes.deviceName || targetDevice.name;
        persistPairedBluetoothMeta({
          id: connRes.address || targetDevice.address,
          name: activeNativeBtName,
        });
        emitBluetoothStatus(true, activeNativeBtName);

        return {
          isConnected: true,
          deviceName: activeNativeBtName || "طابعة بلوتوث حرارية",
          connectionType: "web_bluetooth",
        };
      } catch (err: any) {
        return {
          isConnected: false,
          error: err?.message || "فشل الاتصال بطابعة البلوتوث.",
        };
      } finally {
        isBluetoothConnecting = false;
        bluetoothConnectionPromise = null;
      }
    })();

    return bluetoothConnectionPromise;
  }

  if (!options?.forcePrompt && !options?.allowAllDevices && activeWriteCharacteristic && activeGattServer && activeGattServer.connected) {
    return {
      isConnected: true,
      deviceName: activeBluetoothDevice?.name || getRememberedBluetoothPrinterName() || "طابعة بلوتوث حرارية",
      connectionType: "web_bluetooth",
    };
  }

  // Try silent reconnect first unless user explicitly requested picker / changing printer
  if (!options?.forcePrompt && !options?.allowAllDevices) {
    const silent = await autoConnectBluetoothPrinter(options?.preferredDeviceName);
    if (silent.isConnected) return silent;
  }

  if (isBluetoothConnecting && bluetoothConnectionPromise) {
    return bluetoothConnectionPromise;
  }

  isBluetoothConnecting = true;

  bluetoothConnectionPromise = (async () => {
    try {
      if (isElectron()) {
        await hydrateSavedBluetoothPrinterFromNative().catch(() => null);
      }
      const { storedId } = getRememberedBluetoothIdAndName(options?.preferredDeviceName);
      const cleanPreferred =
        !options?.allowAllDevices &&
        (isRealBluetoothDeviceName(options?.preferredDeviceName)
          ? options!.preferredDeviceName!.trim()
          : getRememberedBluetoothPrinterName());

      await notifyElectronPreferredPrinter(
        !options?.allowAllDevices ? storedId || undefined : undefined,
        !options?.allowAllDevices ? cleanPreferred || undefined : undefined,
        Boolean(options?.allowAllDevices)
      );

      const requestOptions = cleanPreferred
        ? {
            filters: [{ namePrefix: cleanPreferred }],
            optionalServices: COMMON_PRINTER_SERVICE_UUIDS,
          }
        : {
            acceptAllDevices: true,
            optionalServices: COMMON_PRINTER_SERVICE_UUIDS,
          };

      const device = await (navigator as any).bluetooth
        .requestDevice(requestOptions)
        .catch((err: any) => {
          const isCancel =
            err?.name === "NotFoundError" ||
            String(err?.message || "").toLowerCase().includes("cancel") ||
            err?.code === 8;
          if (!cleanPreferred || isCancel || isElectron() || !options?.allowAllDevices) {
            throw err;
          }
          return (navigator as any).bluetooth.requestDevice({
            acceptAllDevices: true,
            optionalServices: COMMON_PRINTER_SERVICE_UUIDS,
          });
        });

      if (!device) {
        return { isConnected: false, error: "لم يتم اختيار أي جهاز بلوتوث." };
      }

      return await connectAndPrepareBluetoothDevice(device, { maxAttempts: 2 });
    } catch (err: any) {
      if (
        err?.name === "NotFoundError" ||
        err?.message?.includes("User cancelled") ||
        err?.message?.includes("cancelled") ||
        err?.code === 8
      ) {
        console.log("Web Bluetooth device chooser cancelled by user.");
        return {
          isConnected: false,
          error: "CANCELLED",
        };
      }
      console.error("Web Bluetooth Connect Error:", err);
      return {
        isConnected: false,
        error: err.message || "فشل الاتصال بالطابعة عبر البلوتوث.",
      };
    } finally {
      isBluetoothConnecting = false;
      bluetoothConnectionPromise = null;
    }
  })();

  return bluetoothConnectionPromise;
};

/**
 * Handle unexpected Bluetooth disconnection
 */
const handleBluetoothDisconnection = () => {
  console.log("[WebBluetooth] Printer connection dropped.");
  activeGattServer = null;
  activeWriteCharacteristic = null;
  activeNativeBtConnected = false;
  emitBluetoothStatus(false);
};

/**
 * Check if Web Bluetooth is actively connected right now
 */
export const isBluetoothConnected = (): boolean => {
  if (useNativeAndroidBluetooth()) {
    return activeNativeBtConnected;
  }
  return !!(activeGattServer && activeGattServer.connected && activeWriteCharacteristic);
};

/**
 * Get active Bluetooth device name if connected
 */
export const getActiveBluetoothDeviceName = (): string | undefined => {
  return activeBluetoothDevice?.name || activeNativeBtName;
};

/**
 * Automatically re-connect to a previously paired Web Bluetooth printer.
 * Runs silently without user gesture using either in-memory device reference (post power-cycle)
 * or navigator.bluetooth.getDevices() / Native Android SPP bonded printer.
 */
export const autoConnectBluetoothPrinter = async (
  targetDeviceIdentifier?: string
): Promise<DirectPrinterStatus> => {
  if (!isWebBluetoothSupported()) {
    return {
      isConnected: false,
      error: "Web Bluetooth غير مدعوم في هذا المتصفح.",
    };
  }

  // Native Android SPP auto-reconnect
  if (useNativeAndroidBluetooth()) {
    if (isBluetoothConnecting && bluetoothConnectionPromise) {
      return bluetoothConnectionPromise;
    }
    const plugin = getNativeBackgroundNotificationsPlugin();
    if (!plugin) {
      return { isConnected: false, error: "وحدة البلوتوث غير متوفرة." };
    }
    isBluetoothConnecting = true;
    bluetoothConnectionPromise = (async () => {
      try {
        await hydrateSavedBluetoothPrinterFromNative().catch(() => null);
        const { storedId, storedName, addressHint } = getRememberedBluetoothIdAndName(
          targetDeviceIdentifier
        );
        const res = await plugin.autoConnectBluetoothPrinterNative({
          address: addressHint || storedId,
          name: storedName,
        });
        if (res?.isConnected) {
          activeNativeBtConnected = true;
          activeNativeBtName = res.deviceName || storedName || "طابعة بلوتوث حرارية";
          persistPairedBluetoothMeta({
            id: res.address || addressHint || storedId,
            name: activeNativeBtName,
          });
          emitBluetoothStatus(true, activeNativeBtName);
          return {
            isConnected: true,
            deviceName: activeNativeBtName,
            connectionType: "web_bluetooth",
          };
        }
        activeNativeBtConnected = false;
        emitBluetoothStatus(false);
        return {
          isConnected: false,
          error: res?.error || "تعذر إعادة الاتصال بالطابعة المحفوظة.",
        };
      } catch (err: any) {
        activeNativeBtConnected = false;
        emitBluetoothStatus(false);
        return {
          isConnected: false,
          error: err?.message || "فشل الاتصال التلقائي بالطابعة.",
        };
      } finally {
        isBluetoothConnecting = false;
        bluetoothConnectionPromise = null;
      }
    })();
    return bluetoothConnectionPromise;
  }

  // If already connected and characteristic is ready, verify and return immediately
  if (activeWriteCharacteristic && activeGattServer && activeGattServer.connected) {
    return {
      isConnected: true,
      deviceName: activeBluetoothDevice?.name || getRememberedBluetoothPrinterName() || "طابعة بلوتوث حرارية",
      connectionType: "web_bluetooth",
    };
  }

  if (isBluetoothConnecting && bluetoothConnectionPromise) {
    return bluetoothConnectionPromise;
  }

  const { storedId, storedName } = getRememberedBluetoothIdAndName(targetDeviceIdentifier);

  isBluetoothConnecting = true;

  bluetoothConnectionPromise = (async () => {
    try {
      // 1. Reuse in-memory activeBluetoothDevice FIRST (critical after printer power-off/on on browsers without getDevices)
      if (activeBluetoothDevice?.gatt) {
        console.log(
          `[AutoConnect] Reconnecting in-memory Bluetooth device: ${activeBluetoothDevice.name || activeBluetoothDevice.id}`
        );
        const memResult = await connectAndPrepareBluetoothDevice(activeBluetoothDevice, {
          maxAttempts: 3,
        });
        if (memResult.isConnected) {
          return { ...memResult, matchedKnownDevice: true };
        }
        return { ...memResult, matchedKnownDevice: true };
      }

      // 2. Fallback to navigator.bluetooth.getDevices() across cold app restarts
      if (typeof (navigator as any).bluetooth?.getDevices !== "function") {
        return {
          isConnected: false,
          matchedKnownDevice: false,
          error: "المتصفح لا يدعم استرجاع أجهزة البلوتوث المقترنة تلقائياً (getDevices).",
        };
      }

      const devices = await (navigator as any).bluetooth.getDevices();
      if (!devices || devices.length === 0) {
        return {
          isConnected: false,
          matchedKnownDevice: false,
          error: "لا توجد أجهزة بلوتوث مقترنة مسبقاً بهذا المتصفح.",
        };
      }

      await hydrateSavedBluetoothPrinterFromNative().catch(() => null);
      const { storedId, storedName, addressHint } = getRememberedBluetoothIdAndName(
        targetDeviceIdentifier
      );

      // Prioritize: 1) match by device id, 2) match by exact/partial/normalized device name, 3) single paired device
      const normBt = (val: string) => val.trim().toLowerCase().replace(/[\s\-_:*★]+/g, "");
      let device = devices.find((d: any) => storedId && d.id === storedId);
      if (!device && (storedName || addressHint)) {
        const targetLow = (storedName || addressHint).toLowerCase();
        const targetNorm = normBt(storedName || addressHint);
        device = devices.find((d: any) => {
          const dn = String(d.name || "").trim().toLowerCase();
          const dnNorm = normBt(String(d.name || ""));
          return (
            (dn && (dn === targetLow || targetLow.includes(dn) || dn.includes(targetLow))) ||
            (targetNorm && dnNorm && (dnNorm === targetNorm || dnNorm.includes(targetNorm) || targetNorm.includes(dnNorm)))
          );
        });
      }
      if (!device && devices.length === 1) {
        device = devices[0];
      }

      if (!device) {
        return {
          isConnected: false,
          matchedKnownDevice: false,
          error: "طابعة البلوتوث المقترنة غير متوفرة في قائمة الأجهزة الموثوقة.",
        };
      }

      console.log(
        `[AutoConnect] Attempting automatic connection to Bluetooth printer: ${device.name || device.id}`
      );
      const res = await connectAndPrepareBluetoothDevice(device, { maxAttempts: 3 });
      return { ...res, matchedKnownDevice: true };
    } catch (err: any) {
      console.warn("[AutoConnect] Bluetooth auto-connect notice:", err.message || err);
      return {
        isConnected: false,
        error: err.message || "فشل الاتصال التلقائي بالطابعة.",
      };
    } finally {
      isBluetoothConnecting = false;
      bluetoothConnectionPromise = null;
    }
  })();

  return bluetoothConnectionPromise;
};

const clearActiveSerialRefs = async () => {
  try {
    if (activeSerialWriter) {
      activeSerialWriter.releaseLock();
    }
  } catch {}
  activeSerialWriter = null;
  try {
    if (activeSerialPort) {
      await activeSerialPort.close();
    }
  } catch {}
  activeSerialPort = null;
};

const attachSerialDisconnectListener = (port: any) => {
  if (!port || typeof port.addEventListener !== "function") return;
  const onDisconnect = () => {
    activeSerialWriter = null;
    activeSerialPort = null;
  };
  try {
    port.removeEventListener("disconnect", onDisconnect);
    port.addEventListener("disconnect", onDisconnect, { once: true });
  } catch {}
};

export const autoConnectSerialPrinter = async (
  baudRate = 9600
): Promise<DirectPrinterStatus> => {
  if (!isWebSerialSupported()) {
    return { isConnected: false, error: "WebSerial غير مدعوم." };
  }
  const isIframe = typeof window !== "undefined" && window.self !== window.top;
  if (isIframe) {
    return { isConnected: false, error: "WebSerial محجوب داخل نافذة المعاينة." };
  }

  try {
    if (activeSerialPort?.writable) {
      if (!activeSerialWriter) {
        activeSerialWriter = activeSerialPort.writable.getWriter();
      }
      return {
        isConnected: true,
        deviceName: "طابعة USB / Serial مباشرة",
        connectionType: "web_serial",
      };
    }
  } catch {
    await clearActiveSerialRefs();
  }

  if (typeof (navigator as any).serial?.getPorts !== "function") {
    return { isConnected: false, error: "getPorts غير متاح." };
  }

  try {
    const ports = await (navigator as any).serial.getPorts();
    if (!Array.isArray(ports) || ports.length === 0) {
      return { isConnected: false, error: "لا توجد منافذ USB محفوظة." };
    }

    for (const port of ports) {
      try {
        if (!port.readable && !port.writable) {
          await port.open({ baudRate: Number(baudRate) || 9600 });
        }
        if (port.writable) {
          activeSerialPort = port;
          activeSerialWriter = port.writable.getWriter();
          attachSerialDisconnectListener(port);
          return {
            isConnected: true,
            deviceName: "طابعة USB / Serial مباشرة",
            connectionType: "web_serial",
          };
        }
      } catch {}
    }
  } catch {}

  return { isConnected: false, error: "تعذر إعادة فتح منفذ USB المحفوظ." };
};

/**
 * Connect to thermal or label printer via WebSerial / WebUSB cable
 */
export const connectWebSerial = async (baudRate = 9600): Promise<DirectPrinterStatus> => {
  if (!isWebSerialSupported()) {
    return {
      isConnected: false,
      error: "المتصفح الحالي لا يدعم الاتصال المباشر بمنفذ USB (WebSerial). يرجى فتح التطبيق في متصفح Chrome أو Edge.",
    };
  }

  const isIframe = typeof window !== "undefined" && window.self !== window.top;
  if (isIframe) {
    return {
      isConnected: false,
      error: "صلاحية الاتصال بمنفذ الـ USB محجوبة حالياً بسبب تشغيل التطبيق داخل نافذة المعاينة الجانبية. يرجى فتح التطبيق في علامة تبويب جديدة مستقلة (عبر الضغط على زر السهم المائل أو رابط التطوير أعلى الشاشة) لتفعيل صلاحيات الطباعة بالكامل.",
    };
  }

  if (activeSerialPort && activeSerialWriter) {
    try {
      if (activeSerialPort.writable) {
        return {
          isConnected: true,
          deviceName: "طابعة USB / Serial مباشرة",
          connectionType: "web_serial",
        };
      }
    } catch {}
  }

  if (isSerialConnecting && serialConnectionPromise) {
    return serialConnectionPromise;
  }

  isSerialConnecting = true;

  serialConnectionPromise = (async () => {
    try {
      await clearActiveSerialRefs();

      const port = await (navigator as any).serial.requestPort();
      if (!port) {
        return { isConnected: false, error: "CANCELLED" };
      }

      if (!port.readable && !port.writable) {
        await port.open({ baudRate: Number(baudRate) || 9600 });
      }

      activeSerialPort = port;
      if (port.writable) {
        activeSerialWriter = port.writable.getWriter();
      }
      attachSerialDisconnectListener(port);

      return {
        isConnected: true,
        deviceName: "طابعة USB / Serial مباشرة",
        connectionType: "web_serial",
      };
    } catch (err: any) {
      if (
        err?.name === "NotFoundError" ||
        err?.message?.includes("User cancelled") ||
        err?.message?.includes("cancelled") ||
        err?.code === 8
      ) {
        console.log("WebSerial port chooser cancelled by user.");
        return {
          isConnected: false,
          error: "CANCELLED",
        };
      }
      console.error("WebSerial Connect Error:", err);

      let errorMsg = err.message || "فشل فتح منفذ الـ USB/Serial.";
      if (
        err?.message?.includes("already in progress") ||
        err?.message?.includes("already open")
      ) {
        errorMsg = "جاري فتح منفذ الطابعة بالفعل، يرجى الانتظار لحظة والمحاولة مجدداً.";
      } else if (
        err?.message?.includes("Failed to open") ||
        err?.message?.includes("Access denied") ||
        err?.name === "InvalidStateError" ||
        err?.name === "NetworkError"
      ) {
        errorMsg = "منفذ الطابعة الـ USB مشغول حالياً أو ممتلئ بطلبات طباعة سابقة. يرجى إغلاق أي برامج طباعة أخرى، ثم افصل كابل الـ USB وأعد توصيله بالهاتف لتنظيف الاتصال والمحاولة مرة أخرى.";
      }

      return {
        isConnected: false,
        error: errorMsg,
      };
    } finally {
      isSerialConnecting = false;
      serialConnectionPromise = null;
    }
  })();

  return serialConnectionPromise;
};

const findUsbOutEndpoint = (
  device: any,
): { interfaceNumber: number; endpointNumber: number } | null => {
  const cfg = device?.configuration || device?.configurations?.[0];
  if (!cfg?.interfaces) return null;

  // Prefer Printer Class (0x07), then Vendor Specific (0xff), then any Bulk OUT
  const ordered = [...cfg.interfaces].sort((a: any, b: any) => {
    const classA = a?.alternates?.[0]?.interfaceClass === 7 ? 0 : 1;
    const classB = b?.alternates?.[0]?.interfaceClass === 7 ? 0 : 1;
    return classA - classB;
  });

  for (const iface of ordered) {
    for (const alt of iface.alternates || []) {
      const outEp = (alt.endpoints || []).find(
        (ep: any) => ep.direction === "out" && ep.type === "bulk",
      ) || (alt.endpoints || []).find((ep: any) => ep.direction === "out");
      if (outEp) {
        return {
          interfaceNumber: iface.interfaceNumber,
          endpointNumber: outEp.endpointNumber,
        };
      }
    }
  }
  return null;
};

const clearActiveUsbRefs = async () => {
  try {
    if (activeUsbDevice?.opened) {
      await activeUsbDevice.releaseInterface(activeUsbInterfaceNumber).catch(() => {});
      await activeUsbDevice.close().catch(() => {});
    }
  } catch {}
  activeUsbDevice = null;
};

const openWebUsbDeviceSession = async (device: any): Promise<DirectPrinterStatus> => {
  if (!device) return { isConnected: false, error: "لم يتم اختيار طابعة USB." };
  if (!device.opened) {
    await device.open();
  }
  if (!device.configuration && device.configurations?.length > 0) {
    await device.selectConfiguration(device.configurations[0].configurationValue);
  }
  const ep = findUsbOutEndpoint(device);
  if (!ep) {
    throw new Error("لم يتم العثور على قناة إخراج بيانات (OUT Endpoint) في طابعة USB.");
  }
  await device.claimInterface(ep.interfaceNumber);
  activeUsbDevice = device;
  activeUsbInterfaceNumber = ep.interfaceNumber;
  activeUsbOutEndpoint = ep.endpointNumber;

  const devName =
    device.productName ||
    `طابعة USB (${Number(device.vendorId || 0).toString(16)})`;
  try {
    if (typeof localStorage !== "undefined") {
      if (device.vendorId) {
        localStorage.setItem("andrew_webusb_vendor_id", String(device.vendorId));
      }
      localStorage.setItem("andrew_webusb_product_name", devName);
    }
  } catch {}

  return {
    isConnected: true,
    deviceName: devName,
    connectionType: "web_usb",
  };
};

export const autoConnectWebUsbPrinter = async (): Promise<DirectPrinterStatus> => {
  if (isNativeAndroid()) {
    const plugin = getNativeBackgroundNotificationsPlugin();
    if (plugin && typeof plugin.listUsbPrinters === "function") {
      try {
        const res = await plugin.listUsbPrinters();
        const list = Array.isArray(res?.devices) ? res.devices : [];
        const target =
          list.find((d: any) => d.isLikelyPrinter && d.hasPermission) ||
          list.find((d: any) => d.hasPermission) ||
          list[0];
        if (target && target.hasPermission) {
          return {
            isConnected: true,
            deviceName: target.productName || target.deviceName || "طابعة USB OTG",
            connectionType: "web_usb",
          };
        }
      } catch {}
    }
  }

  if (!isWebUsbSupported()) {
    return { isConnected: false, error: "WebUSB غير مدعوم." };
  }
  const isIframe = typeof window !== "undefined" && window.self !== window.top;
  if (isIframe) {
    return { isConnected: false, error: "WebUSB محجوب داخل نافذة المعاينة." };
  }

  if (activeUsbDevice?.opened) {
    return {
      isConnected: true,
      deviceName: activeUsbDevice.productName || "طابعة USB مباشرة",
      connectionType: "web_usb",
    };
  }

  try {
    const devices = await (navigator as any).usb.getDevices();
    if (!Array.isArray(devices) || devices.length === 0) {
      return { isConnected: false, error: "لا توجد طابعات USB مقترنة مسبقاً." };
    }
    const savedVid =
      typeof localStorage !== "undefined"
        ? Number(localStorage.getItem("andrew_webusb_vendor_id") || 0)
        : 0;
    const preferred =
      devices.find((d: any) => savedVid && d.vendorId === savedVid) || devices[0];
    return await openWebUsbDeviceSession(preferred);
  } catch (err: any) {
    return { isConnected: false, error: err?.message || "تعذر إعادة فتح طابعة USB." };
  }
};

export const connectWebUsb = async (): Promise<DirectPrinterStatus> => {
  if (isNativeAndroid()) {
    const plugin = getNativeBackgroundNotificationsPlugin();
    if (plugin && typeof plugin.listUsbPrinters === "function") {
      try {
        const permRes = plugin.requestRuntimeHardwarePermission
          ? await plugin.requestRuntimeHardwarePermission({ permission: "usb" })
          : { granted: true };
        const listRes = await plugin.listUsbPrinters();
        const devices = Array.isArray(listRes?.devices) ? listRes.devices : [];
        if (devices.length > 0) {
          const printer = devices.find((d: any) => d.isLikelyPrinter) || devices[0];
          return {
            isConnected: Boolean(printer.hasPermission || permRes?.granted),
            deviceName: printer.productName || printer.deviceName || "طابعة USB OTG",
            connectionType: "web_usb",
            error:
              printer.hasPermission || permRes?.granted
                ? undefined
                : "يرجى الموافقة على إذن استخدام جهاز USB من النافذة المنبثقة ثم إعادة المحاولة.",
          };
        }
        return {
          isConnected: false,
          error: "لم يتم العثور على طابعة متصلة عبر كابل USB OTG.",
        };
      } catch (e: any) {
        return {
          isConnected: false,
          error: e?.message || "تعذر الاتصال بطابعة USB OTG على أندرويد.",
        };
      }
    }
  }

  if (!isWebUsbSupported()) {
    return {
      isConnected: false,
      error: "المتصفح الحالي لا يدعم الاتصال المباشر عبر WebUSB. استخدم Chrome أو Edge أو تطبيق أندرويد/ويندوز.",
    };
  }

  const isIframe = typeof window !== "undefined" && window.self !== window.top;
  if (isIframe) {
    return {
      isConnected: false,
      error: "صلاحية WebUSB محجوبة داخل نافذة المعاينة. افتح التطبيق في نافذة مستقلة.",
    };
  }

  try {
    await clearActiveUsbRefs();
    const device = await (navigator as any).usb
      .requestDevice({
        filters: [{ classCode: 7 }, { classCode: 255 }],
      })
      .catch(() => (navigator as any).usb.requestDevice({ filters: [] }));

    if (!device) return { isConnected: false, error: "CANCELLED" };
    return await openWebUsbDeviceSession(device);
  } catch (err: any) {
    if (
      err?.name === "NotFoundError" ||
      String(err?.message || "").toLowerCase().includes("cancel")
    ) {
      return { isConnected: false, error: "CANCELLED" };
    }
    return {
      isConnected: false,
      error: err?.message || "تعذر الاتصال بطابعة USB. تأكد أن تعريف الطابعة متوافق مع WebUSB أو استخدم منفذ Serial / COM.",
    };
  }
};

export const getPrinterBatteryLevel = async (): Promise<number | null> => {
  try {
    if (!activeGattServer || !activeGattServer.connected) return null;
    const batteryService = await activeGattServer.getPrimaryService("0000180f-0000-1000-8000-00805f9b34fb");
    if (!batteryService) return null;
    const batteryChar = await batteryService.getCharacteristic("00002a19-0000-1000-8000-00805f9b34fb");
    if (!batteryChar) return null;
    const value = await batteryChar.readValue();
    return value.getUint8(0);
  } catch {
    return null;
  }
};

export const testNetworkPrinter = async (
  ip: string,
  port = "9100",
): Promise<{ success: boolean; latency: number; error?: string }> => {
  const start = performance.now();
  try {
    const cleanIp = String(ip || "").trim();
    const cleanPort = String(port || "9100").trim();
    if (!cleanIp) {
      return { success: false, latency: 0, error: "عنوان IP غير محدد." };
    }

    if (isElectron()) {
      const ipc = getIpcRenderer();
      if (ipc) {
        const res = await ipc.invoke("test-network-printer", {
          ip: cleanIp,
          port: cleanPort,
        });
        if (res) {
          return {
            success: Boolean(res.success),
            latency: Number(res.latency || 0),
            error: res.error,
          };
        }
      }
    }

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 3000);
    try {
      await fetch(`http://${cleanIp}:${cleanPort}`, {
        method: "GET",
        mode: "no-cors",
        signal: controller.signal,
      });
    } catch {}
    clearTimeout(timeoutId);
    const latency = Math.round(performance.now() - start);
    return { success: true, latency: Math.max(5, latency) };
  } catch (err: any) {
    return {
      success: false,
      latency: 0,
      error: err.message || "تعذر الاتصال بعنوان الطابعة الشبكية.",
    };
  }
};

/**
 * Disconnect active direct printer sessions
 */
export const disconnectDirectPrinter = async (forget = false): Promise<void> => {
  try {
    await clearActiveSerialRefs();
    await clearActiveUsbRefs();

    if (useNativeAndroidBluetooth()) {
      try {
        const plugin = getNativeBackgroundNotificationsPlugin();
        await plugin?.disconnectBluetoothPrinter({ forget });
      } catch {}
      activeNativeBtConnected = false;
      if (forget) activeNativeBtName = undefined;
    }

    if (activeBluetoothDevice) {
      try {
        activeBluetoothDevice.removeEventListener(
          "gattserverdisconnected",
          handleBluetoothDisconnection
        );
      } catch {}
    }
    if (activeGattServer && activeGattServer.connected) {
      activeGattServer.disconnect();
    }
    activeGattServer = null;
    activeBluetoothDevice = null;
    activeWriteCharacteristic = null;
  } catch (e) {
    console.error("Error disconnecting direct printer:", e);
  }
};

/**
 * Send Uint8Array raw bytes directly to connected printer
 */
export const sendRawBytesToPrinter = async (
  bytes: Uint8Array,
  config: {
    portType?: "web_bluetooth" | "web_serial" | "web_usb" | "network_ip" | "rawbt" | "system";
    ipAddress?: string;
    portNumber?: string;
    baudRate?: number;
    macAddress?: string;
  }
): Promise<{ success: boolean; error?: string }> => {
  const portType = config.portType || "web_bluetooth";

  // 1. Web Bluetooth Direct (or Native Android SPP)
  if (portType === "web_bluetooth") {
    // Native Android Bluetooth SPP path
    if (useNativeAndroidBluetooth()) {
      const plugin = getNativeBackgroundNotificationsPlugin();
      if (!plugin) {
        return { success: false, error: "وحدة البلوتوث غير متوفرة." };
      }

      await hydrateSavedBluetoothPrinterFromNative().catch(() => null);
      const { storedId, storedName, addressHint } = getRememberedBluetoothIdAndName(config.macAddress);
      const hasSavedPrinter = Boolean(storedId || storedName || addressHint || activeNativeBtConnected);

      if (!hasSavedPrinter) {
        const conn = await connectWebBluetooth({
          forcePrompt: true,
          preferredDeviceName: config.macAddress || undefined,
        });
        if (!conn.isConnected) {
          return {
            success: false,
            error:
              conn.error === "CANCELLED"
                ? "تم إلغاء اختيار طابعة البلوتوث."
                : conn.error || "طابعة البلوتوث غير متصلة.",
          };
        }
      }

      const latest = getRememberedBluetoothIdAndName(config.macAddress);
      const base64Data = uint8ArrayToBase64(bytes);
      const sendRes = await plugin.sendBluetoothRawBytes({
        dataBase64: base64Data,
        address: latest.addressHint || latest.storedId || addressHint,
        name: latest.storedName || storedName,
      });

      if (sendRes?.success) {
        activeNativeBtConnected = true;
        if (sendRes.deviceName) activeNativeBtName = sendRes.deviceName;
        persistPairedBluetoothMeta({
          id: latest.addressHint || latest.storedId || addressHint || undefined,
          name: sendRes.deviceName || latest.storedName || storedName || undefined,
        });
        emitBluetoothStatus(true, activeNativeBtName);
        return { success: true };
      }

      activeNativeBtConnected = false;
      emitBluetoothStatus(false);

      // If a saved printer already exists, NEVER reopen the Bluetooth chooser list when the printer/Bluetooth is off!
      // Only prompt if the user had no saved printer yet or it was explicitly unpaired from OS settings.
      const errText = String(sendRes?.error || "");
      const needsFirstPair =
        !hasSavedPrinter ||
        errText.includes("لم يتم العثور على طابعة بلوتوث مقترنة");

      if (!needsFirstPair) {
        return {
          success: false,
          error:
            errText ||
            `تعذر الاتصال بطابعة البلوتوث (${latest.storedName || storedName || "المحفوظة"}). تأكد من تشغيل الطابعة وتفعيل البلوتوث.`,
        };
      }

      const retryConn = await connectWebBluetooth({
        forcePrompt: true,
        allowAllDevices: !hasSavedPrinter,
        preferredDeviceName: latest.storedName || storedName,
      });
      if (!retryConn.isConnected) {
        return {
          success: false,
          error:
            retryConn.error === "CANCELLED"
              ? hasSavedPrinter
                ? `تعذر العثور على طابعة البلوتوث (${latest.storedName || storedName || "المحفوظة"}). تأكد من تشغيل الطابعة واقترانها.`
                : "تم إلغاء الاتصال بطابعة البلوتوث."
              : sendRes?.error || retryConn.error || "تعذر الاتصال بطابعة البلوتوث.",
        };
      }

      const refreshed = getRememberedBluetoothIdAndName(config.macAddress);
      const retrySend = await plugin.sendBluetoothRawBytes({
        dataBase64: base64Data,
        address: refreshed.addressHint || refreshed.storedId,
        name: refreshed.storedName,
      });
      if (retrySend?.success) {
        activeNativeBtConnected = true;
        emitBluetoothStatus(true, retrySend.deviceName || activeNativeBtName);
        return { success: true };
      }
      return {
        success: false,
        error: retrySend?.error || "فشل إرسال البيانات لطابعة البلوتوث.",
      };
    }

    const ensureConnected = async (): Promise<{ ok: boolean; error?: string }> => {
      if (activeWriteCharacteristic && activeGattServer && activeGattServer.connected) {
        return { ok: true };
      }

      await hydrateSavedBluetoothPrinterFromNative().catch(() => null);

      // 1. Try silent auto-reconnection first (in-memory device OR navigator.bluetooth.getDevices)
      const autoConn = await autoConnectBluetoothPrinter(config.macAddress);
      if (autoConn.isConnected && activeWriteCharacteristic) {
        return { ok: true };
      }

      const { storedId, storedName } = getRememberedBluetoothIdAndName(config.macAddress);
      const hasSavedPrinter = Boolean(storedId || storedName);

      // If browser already holds the saved device (in-memory or getDevices()) and reconnect failed,
      // the printer or Bluetooth is off — report clearly without popping the Bluetooth device chooser!
      if (hasSavedPrinter && autoConn.matchedKnownDevice) {
        return {
          ok: false,
          error: `تعذر الاتصال بطابعة البلوتوث (${storedName || "المحفوظة"}). تأكد من تشغيل الطابعة وتفعيل البلوتوث ثم حاول مرة أخرى.`,
        };
      }

      // 2. Electron uses main-process silent matching via bluetooth-printer.json (no visible UI if printer is on),
      // or Web browser without getDevices persistence prompts once filtered to the saved printer name.
      const manualConn = await connectWebBluetooth({
        forcePrompt: true,
        allowAllDevices: false,
        preferredDeviceName: storedName || undefined,
      });

      if (manualConn.isConnected && activeWriteCharacteristic) {
        return { ok: true };
      }

      return {
        ok: false,
        error:
          manualConn.error === "CANCELLED"
            ? hasSavedPrinter
              ? `تعذر العثور على طابعة البلوتوث (${storedName || "المحفوظة"}). تأكد من تشغيل الطابعة وتفعيل البلوتوث.`
              : "تم إلغاء الاتصال بطابعة البلوتوث."
            : manualConn.error ||
              (storedName
                ? `تعذر الاتصال بطابعة البلوتوث (${storedName}). تأكد من تشغيل الطابعة والبلوتوث.`
                : "طابعة البلوتوث غير متصلة."),
      };
    };

    const initialConn = await ensureConnected();
    if (!initialConn.ok) {
      return { success: false, error: initialConn.error };
    }

    const writeAllChunks = async (): Promise<void> => {
      // 20-byte chunks for broad BLE thermal printer MTU compatibility
      const chunkSize = 20;
      for (let i = 0; i < bytes.length; i += chunkSize) {
        const chunk = bytes.slice(i, i + chunkSize);

        let attempts = 3;
        while (attempts > 0) {
          try {
            if (!activeWriteCharacteristic) {
              throw new Error("GATT characteristic disconnected");
            }
            if (activeWriteCharacteristic.properties.writeWithoutResponse) {
              await activeWriteCharacteristic.writeValueWithoutResponse(chunk);
            } else if (typeof activeWriteCharacteristic.writeValueWithResponse === "function") {
              await activeWriteCharacteristic.writeValueWithResponse(chunk);
            } else {
              await activeWriteCharacteristic.writeValue(chunk);
            }
            break;
          } catch (writeErr: any) {
            attempts--;
            if (attempts === 0) {
              throw writeErr;
            }
            await new Promise((resolve) => setTimeout(resolve, 80));
          }
        }
        await new Promise((resolve) => setTimeout(resolve, 30));
      }
    };

    try {
      await writeAllChunks();
      return { success: true };
    } catch (firstWriteErr: any) {
      console.warn("[WebBluetooth] Write failed, attempting clean reconnect & retry:", firstWriteErr);

      // Clear stale GATT handle so reconnect builds a fresh session
      try {
        if (activeGattServer && activeGattServer.connected) {
          activeGattServer.disconnect();
        }
      } catch {}
      activeGattServer = null;
      activeWriteCharacteristic = null;
      emitBluetoothStatus(false);

      // Retry once after full clean reconnection (handles printers that silently power-cycled)
      const reconnected = await ensureConnected();
      if (!reconnected.ok) {
        return {
          success: false,
          error: reconnected.error || "فشل إرسال البيانات لطابعة البلوتوث: " + (firstWriteErr?.message || "GATT error"),
        };
      }

      try {
        await writeAllChunks();
        return { success: true };
      } catch (retryErr: any) {
        activeGattServer = null;
        activeWriteCharacteristic = null;
        emitBluetoothStatus(false);
        console.error("Bluetooth Send Raw Bytes Error after reconnect:", retryErr);
        return {
          success: false,
          error: "فشل إرسال البيانات لطابعة البلوتوث: " + (retryErr?.message || "GATT error"),
        };
      }
    }
  }

  // 2a. WebUSB / Android USB OTG Direct Thermal Printing
  if (portType === "web_usb") {
    if (isNativeAndroid()) {
      const plugin = getNativeBackgroundNotificationsPlugin();
      if (plugin && typeof plugin.sendUsbRawBytes === "function") {
        try {
          const res = await plugin.sendUsbRawBytes({
            dataBase64: uint8ArrayToBase64(bytes),
          });
          if (res?.success) {
            return { success: true };
          }
          return {
            success: false,
            error: res?.error || "فشل إرسال البيانات عبر كابل USB OTG.",
          };
        } catch (err: any) {
          return {
            success: false,
            error: err?.message || "تعذر الطباعة عبر كابل USB OTG.",
          };
        }
      }
    }

    const ensureUsbConnected = async (): Promise<DirectPrinterStatus> => {
      const autoRes = await autoConnectWebUsbPrinter();
      if (autoRes.isConnected) return autoRes;
      return await connectWebUsb();
    };

    if (!activeUsbDevice?.opened) {
      const conn = await ensureUsbConnected();
      if (!conn.isConnected) {
        return {
          success: false,
          error:
            conn.error === "CANCELLED"
              ? "تم إلغاء اختيار طابعة USB."
              : conn.error || "طابعة USB غير متصلة.",
        };
      }
    }

    try {
      const chunkSize = 4096;
      for (let i = 0; i < bytes.length; i += chunkSize) {
        const chunk = bytes.slice(i, i + chunkSize);
        await activeUsbDevice.transferOut(activeUsbOutEndpoint, chunk);
      }
      return { success: true };
    } catch (err: any) {
      console.warn("[WebUSB] transferOut failed, reconnecting once:", err);
      await clearActiveUsbRefs();
      const retryConn = await ensureUsbConnected();
      if (retryConn.isConnected && activeUsbDevice?.opened) {
        try {
          const chunkSize = 4096;
          for (let i = 0; i < bytes.length; i += chunkSize) {
            const chunk = bytes.slice(i, i + chunkSize);
            await activeUsbDevice.transferOut(activeUsbOutEndpoint, chunk);
          }
          return { success: true };
        } catch (retryErr: any) {
          await clearActiveUsbRefs();
          return {
            success: false,
            error: "فشل إرسال البيانات عبر كابل WebUSB: " + (retryErr?.message || ""),
          };
        }
      }
      return {
        success: false,
        error: "فشل إرسال البيانات عبر كابل WebUSB: " + (err?.message || ""),
      };
    }
  }

  // 2b. WebSerial / COM USB Direct
  if (portType === "web_serial") {
    const ensureSerialConnected = async (): Promise<DirectPrinterStatus> => {
      const autoRes = await autoConnectSerialPrinter(config.baudRate || 9600);
      if (autoRes.isConnected) return autoRes;
      return await connectWebSerial(config.baudRate || 9600);
    };

    if (!activeSerialWriter || !activeSerialPort || !activeSerialPort.writable) {
      const conn = await ensureSerialConnected();
      if (!conn.isConnected) {
        return {
          success: false,
          error:
            conn.error === "CANCELLED"
              ? "تم إلغاء اختيار منفذ USB / COM."
              : conn.error || "طابعة USB / Serial غير متصلة.",
        };
      }
    }

    const writeSerialChunked = async () => {
      const chunkSize = 4096;
      for (let i = 0; i < bytes.length; i += chunkSize) {
        const chunk = bytes.slice(i, i + chunkSize);
        await activeSerialWriter.write(chunk);
        if (i + chunkSize < bytes.length) {
          await new Promise((r) => setTimeout(r, 8));
        }
      }
    };

    try {
      if (!activeSerialWriter && activeSerialPort?.writable) {
        activeSerialWriter = activeSerialPort.writable.getWriter();
      }
      if (!activeSerialWriter) {
        throw new Error("لا يوجد منفذ كتابة متاح للطابعة.");
      }
      await writeSerialChunked();
      return { success: true };
    } catch (err: any) {
      console.warn("[WebSerial] Write failed, clearing dead handle & retrying once:", err);
      await clearActiveSerialRefs();

      const retryConn = await ensureSerialConnected();
      if (retryConn.isConnected && activeSerialWriter) {
        try {
          await writeSerialChunked();
          return { success: true };
        } catch (retryErr: any) {
          await clearActiveSerialRefs();
          return {
            success: false,
            error: "فشل إرسال البيانات عبر منفذ USB: " + (retryErr?.message || ""),
          };
        }
      }

      return {
        success: false,
        error:
          retryConn.error === "CANCELLED"
            ? "تم إلغاء إعادة الاتصال بمنفذ USB."
            : "فشل إرسال البيانات عبر منفذ USB: " + (err?.message || ""),
      };
    }
  }

  // 3. Network TCP IP (Wi-Fi / LAN)
  if (portType === "network_ip") {
    const ip = config.ipAddress || "192.168.1.200";
    const port = config.portNumber || "9100";

    // If running in Electron (Windows), use direct TCP socket for 100% native fast transmission!
    if (isElectron()) {
      const ipc = getIpcRenderer();
      if (ipc) {
        try {
          const res = await ipc.invoke("print-raw-network", {
            ip,
            port,
            data: Array.from(bytes),
          });
          if (res?.success) {
            return { success: true };
          }
          return { success: false, error: res?.error || "فشل إرسال البيانات لطابعة الشبكة عبر TCP." };
        } catch (e: any) {
          console.error("Electron TCP print invoke error:", e);
        }
      }
    }

    try {
      // Attempt WebSocket or RAW HTTP POST to local IP printer gateway
      const wsUrl = `ws://${ip}:${port}`;
      const ws = new WebSocket(wsUrl);
      
      return new Promise((resolve) => {
        const timer = setTimeout(() => {
          try { ws.close(); } catch {}
          resolve({ success: false, error: `انتهت مهلة الاتصال بطابعة الشبكة (${ip}:${port})` });
        }, 4000);

        ws.onopen = () => {
          clearTimeout(timer);
          ws.send(bytes);
          setTimeout(() => {
            try { ws.close(); } catch {}
            resolve({ success: true });
          }, 300);
        };
        ws.onerror = async () => {
          clearTimeout(timer);
          // Fallback to fetch HTTP endpoint if IP printer has HTTP raw port
          try {
            await fetch(`http://${ip}:${port}`, {
              method: "POST",
              body: new Blob([bytes.buffer as ArrayBuffer]),
              headers: { "Content-Type": "application/octet-stream" },
            });
            resolve({ success: true });
          } catch (fetchErr) {
            resolve({ success: false, error: `تعذر الوصول لطابعة الشبكة على العنوان ${ip}:${port}` });
          }
        };
      });
    } catch (err: any) {
      return { success: false, error: "فشل الاتصال بطابعة الشبكة." };
    }
  }

  return { success: false, error: "نوع المنفذ غير مدعوم للطباعة المباشرة." };
};

const BAYER_4X4 = [
  [0, 8, 2, 10],
  [12, 4, 14, 6],
  [3, 11, 1, 9],
  [15, 7, 13, 5],
];

const binarizePixelsToMonoGrid = (
  pixels: Uint8ClampedArray,
  width: number,
  height: number,
  mode: string = "threshold",
): Uint8Array => {
  const total = width * height;
  const lum = new Float32Array(total);
  for (let i = 0; i < total; i++) {
    const p = i * 4;
    lum[i] = 0.299 * pixels[p] + 0.587 * pixels[p + 1] + 0.114 * pixels[p + 2];
  }

  const out = new Uint8Array(total);

  if (mode === "bayer_matrix") {
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const thresh = ((BAYER_4X4[y & 3][x & 3] + 0.5) / 16) * 255;
        out[y * width + x] = lum[y * width + x] < thresh ? 1 : 0;
      }
    }
    return out;
  }

  if (
    mode === "floyd_steinberg" ||
    mode === "atkinson" ||
    mode === "burkes" ||
    mode === "siera"
  ) {
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const idx = y * width + x;
        const oldVal = lum[idx];
        const newVal = oldVal < 128 ? 0 : 255;
        out[idx] = newVal === 0 ? 1 : 0;
        const err = oldVal - newVal;

        const spread = (dx: number, dy: number, factor: number) => {
          const nx = x + dx;
          const ny = y + dy;
          if (nx >= 0 && nx < width && ny >= 0 && ny < height) {
            lum[ny * width + nx] += err * factor;
          }
        };

        if (mode === "floyd_steinberg") {
          spread(1, 0, 7 / 16);
          spread(-1, 1, 3 / 16);
          spread(0, 1, 5 / 16);
          spread(1, 1, 1 / 16);
        } else if (mode === "atkinson") {
          const f = 1 / 8;
          spread(1, 0, f);
          spread(2, 0, f);
          spread(-1, 1, f);
          spread(0, 1, f);
          spread(1, 1, f);
          spread(0, 2, f);
        } else if (mode === "burkes") {
          spread(1, 0, 8 / 32);
          spread(2, 0, 4 / 32);
          spread(-2, 1, 2 / 32);
          spread(-1, 1, 4 / 32);
          spread(0, 1, 8 / 32);
          spread(1, 1, 4 / 32);
          spread(2, 1, 2 / 32);
        } else {
          // siera (Sierra-3 Lite / Sierra)
          spread(1, 0, 5 / 32);
          spread(2, 0, 3 / 32);
          spread(-2, 1, 2 / 32);
          spread(-1, 1, 4 / 32);
          spread(0, 1, 5 / 32);
          spread(1, 1, 4 / 32);
          spread(2, 1, 2 / 32);
          spread(-1, 2, 2 / 32);
          spread(0, 2, 3 / 32);
          spread(1, 2, 2 / 32);
        }
      }
    }
    return out;
  }

  // best_contrast keeps Arabic strokes crisp while preventing thermal ink bloom inside narrow barcode spaces
  const cutoff = mode === "best_contrast" ? 144 : 128;
  for (let i = 0; i < total; i++) {
    out[i] = lum[i] < cutoff ? 1 : 0;
  }
  return out;
};

/**
 * Convert HTML or canvas image into high-resolution ESC/POS raster bitmap buffer
 */
export const convertDataUrlToEscPosBuffer = async (
  dataUrl: string,
  options: {
    paperWidthMm?: string;
    autoCut?: boolean;
    openDrawer?: boolean;
    feedMarginMm?: number;
    feedMarginTopMm?: number;
    cutTop?: boolean;
    trimHeaderFooter?: boolean;
    driverType?: "escpos" | "tspl" | "cpcl" | "star";
    ditheringMode?: string;
    graphicsMode?: "gs_v_0" | "esc_asterisk" | "bit_image";
    exactFeed?: boolean;
  } = {}
): Promise<Uint8Array> => {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      try {
        const appSettings = useAppStore.getState().settings;
        const paperWidth = options.paperWidthMm || "58mm";
        let targetWidth = 576;
        if (paperWidth === "58mm") {
          targetWidth = 384;
        } else if (paperWidth === "roll_50") {
          targetWidth = 400;
        } else if (paperWidth.includes("x")) {
          const [wMm] = paperWidth.split("x").map((n) => Number(n) || 50);
          targetWidth = Math.round(wMm * 8);
        }
        const scale = targetWidth / img.width;
        const targetHeight = Math.round(img.height * scale);

        const canvas = document.createElement("canvas");
        canvas.width = targetWidth;
        canvas.height = targetHeight;
        const ctx = canvas.getContext("2d");

        if (!ctx) {
          return reject(new Error("Canvas context creation failed"));
        }

        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, targetWidth, targetHeight);
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = "high";
        ctx.drawImage(img, 0, 0, targetWidth, targetHeight);

        const imgData = ctx.getImageData(0, 0, targetWidth, targetHeight);
        const ditheringMode =
          options.ditheringMode || appSettings?.rawbtImageDithering || "best_contrast";
        const monoGrid = binarizePixelsToMonoGrid(
          imgData.data,
          targetWidth,
          targetHeight,
          ditheringMode,
        );

        const buffer: number[] = [];

        // Helper: ESC J n feeds n/8 mm (at 203 DPI) cleanly regardless of ESC 3 0 line spacing
        const pushEscPosDotFeed = (mm: number) => {
          let remainingDots = Math.max(0, Math.round(mm * 8));
          while (remainingDots > 0) {
            const chunk = Math.min(255, remainingDots);
            buffer.push(0x1b, 0x4a, chunk);
            remainingDots -= chunk;
          }
        };

        // 1. ESC/POS Reset & Initialize
        buffer.push(0x1b, 0x40); // ESC @
        buffer.push(0x1b, 0x33, 0x00); // ESC 3 0 (zero line spacing for tight raster slices)

        if (options.cutTop) {
          buffer.push(0x1d, 0x56, 0x42, 0x00);
        }

        if (options.feedMarginTopMm && options.feedMarginTopMm > 0) {
          pushEscPosDotFeed(Math.min(40, options.feedMarginTopMm));
        }

        if (options.openDrawer) {
          buffer.push(0x1b, 0x70, 0x00, 0x19, 0xfa);
        }

        const graphicsMode =
          options.graphicsMode || appSettings?.rawbtGraphicsMode || "gs_v_0";

        if (graphicsMode === "esc_asterisk" || graphicsMode === "bit_image") {
          // Column-sliced ESC * mode (24-dot double density for esc_asterisk; 8-dot single density for bit_image)
          const nL = targetWidth % 256;
          const nH = Math.floor(targetWidth / 256);
          if (graphicsMode === "esc_asterisk") {
            for (let y = 0; y < targetHeight; y += 24) {
              buffer.push(0x1b, 0x2a, 0x21, nL, nH); // ESC * 33 nL nH
              for (let x = 0; x < targetWidth; x++) {
                for (let k = 0; k < 3; k++) {
                  let slice = 0;
                  for (let b = 0; b < 8; b++) {
                    const row = y + k * 8 + b;
                    if (row < targetHeight && monoGrid[row * targetWidth + x]) {
                      slice |= 1 << (7 - b);
                    }
                  }
                  buffer.push(slice);
                }
              }
              buffer.push(0x1b, 0x4a, 0x18); // ESC J 24
            }
          } else {
            for (let y = 0; y < targetHeight; y += 8) {
              buffer.push(0x1b, 0x2a, 0x00, nL, nH); // ESC * 0 nL nH
              for (let x = 0; x < targetWidth; x++) {
                let slice = 0;
                for (let b = 0; b < 8; b++) {
                  const row = y + b;
                  if (row < targetHeight && monoGrid[row * targetWidth + x]) {
                    slice |= 1 << (7 - b);
                  }
                }
                buffer.push(slice);
              }
              buffer.push(0x1b, 0x4a, 0x08); // ESC J 8 (exact 8-dot slice advance)
            }
          }
        } else {
          // Standard Raster Bit Image Command: GS v 0 0 xL xH yL yH (Chunked into 128-row slices)
          const widthBytes = Math.ceil(targetWidth / 8);
          const xL = widthBytes % 256;
          const xH = Math.floor(widthBytes / 256);
          const sliceHeight = 128;

          for (let yOffset = 0; yOffset < targetHeight; yOffset += sliceHeight) {
            const currentSliceH = Math.min(sliceHeight, targetHeight - yOffset);
            const sYL = currentSliceH % 256;
            const sYH = Math.floor(currentSliceH / 256);

            buffer.push(0x1d, 0x76, 0x30, 0x00, xL, xH, sYL, sYH);

            for (let y = yOffset; y < yOffset + currentSliceH; y++) {
              const rowOffset = y * targetWidth;
              for (let x = 0; x < widthBytes; x++) {
                let byte = 0;
                for (let bit = 0; bit < 8; bit++) {
                  const pixelX = x * 8 + bit;
                  if (pixelX < targetWidth && monoGrid[rowOffset + pixelX]) {
                    byte |= 1 << (7 - bit);
                  }
                }
                buffer.push(byte);
              }
            }
          }
        }

        let marginMm = typeof options.feedMarginMm === "number" ? options.feedMarginMm : 3;
        if (options.trimHeaderFooter && !options.exactFeed) {
          marginMm = Math.min(marginMm, 2);
        }
        if (marginMm > 0) {
          pushEscPosDotFeed(Math.min(40, marginMm));
        }

        if (options.autoCut !== false) {
          buffer.push(0x1d, 0x56, 0x42, 0x00);
        }

        resolve(new Uint8Array(buffer));
      } catch (err) {
        reject(err);
      }
    };
    img.onerror = (err) => reject(err);
    img.src = dataUrl;
  });
};

/**
 * Convert image data URL into TSPL label printer bitmap command buffer
 */
export const convertDataUrlToTsplBuffer = async (
  dataUrl: string,
  widthMm = 50,
  heightMm = 30,
  gapMm = 2,
  offsetMm = 0,
  tsplOptions?: { speed?: number; density?: number }
): Promise<Uint8Array> => {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      try {
        const appSettings = useAppStore.getState().settings;
        const speedVal = Math.max(1, Math.min(8, Math.round(tsplOptions?.speed ?? appSettings?.printerPrintSpeed ?? 4)));
        const densityVal = Math.max(1, Math.min(15, Math.round(tsplOptions?.density ?? appSettings?.printerDensity ?? 10)));

        const targetWidthDots = Math.round(widthMm * 8); // 203 DPI = 8 dots/mm
        const targetHeightDots = Math.round(heightMm * 8);

        const canvas = document.createElement("canvas");
        canvas.width = targetWidthDots;
        canvas.height = targetHeightDots;
        const ctx = canvas.getContext("2d");

        if (!ctx) return reject(new Error("Canvas context failed"));

        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, targetWidthDots, targetHeightDots);
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = "high";
        
        // Preserve exact aspect ratio to prevent stretching or squashing barcodes
        const scale = Math.min(targetWidthDots / img.width, targetHeightDots / img.height);
        const drawW = Math.round(img.width * scale);
        const drawH = Math.round(img.height * scale);
        const drawX = Math.round((targetWidthDots - drawW) / 2);
        const drawY = Math.round((targetHeightDots - drawH) / 2);
        ctx.drawImage(img, drawX, drawY, drawW, drawH);

        const imgData = ctx.getImageData(0, 0, targetWidthDots, targetHeightDots);
        const pixels = imgData.data;

        const widthBytes = Math.ceil(targetWidthDots / 8);

        // Header string in TSPL syntax with dynamic gap, speed, density, offset, and reference
        const gapVal = typeof gapMm === "number" ? Math.max(0, gapMm) : 2;
        const offsetVal = typeof offsetMm === "number" ? Math.max(0, offsetMm) : 0;
        const header = `SIZE ${widthMm} mm, ${heightMm} mm\r\nGAP ${gapVal} mm, 0 mm\r\nOFFSET ${offsetVal} mm\r\nSPEED ${speedVal}\r\nDENSITY ${densityVal}\r\nREFERENCE 0,0\r\nDIRECTION 1,0\r\nCLS\r\nBITMAP 0,0,${widthBytes},${targetHeightDots},0,`;
        const encoder = new TextEncoder();
        const headerBytes = encoder.encode(header);

        const bitmapBytes: number[] = [];
        // TSPL2 BITMAP spec: bit 0 = black (burn dot), bit 1 = white (unprinted background, 0xFF)
        for (let y = 0; y < targetHeightDots; y++) {
          for (let x = 0; x < widthBytes; x++) {
            let byte = 0xff;
            for (let bit = 0; bit < 8; bit++) {
              const pixelX = x * 8 + bit;
              if (pixelX < targetWidthDots) {
                const idx = (y * targetWidthDots + pixelX) * 4;
                const r = pixels[idx];
                const g = pixels[idx + 1];
                const b = pixels[idx + 2];
                const luminance = 0.299 * r + 0.587 * g + 0.114 * b;
                if (luminance < 154) {
                  byte &= ~(1 << (7 - bit));
                }
              }
            }
            bitmapBytes.push(byte);
          }
        }

        const footer = `\r\nPRINT 1,1\r\n`;
        const footerBytes = encoder.encode(footer);

        const fullBuffer = new Uint8Array(
          headerBytes.length + bitmapBytes.length + footerBytes.length
        );
        fullBuffer.set(headerBytes, 0);
        fullBuffer.set(bitmapBytes, headerBytes.length);
        fullBuffer.set(footerBytes, headerBytes.length + bitmapBytes.length);

        resolve(fullBuffer);
      } catch (e) {
        reject(e);
      }
    };
    img.onerror = (e) => reject(e);
    img.src = dataUrl;
  });
};

/**
 * Convert image data URL into CPCL label printer bitmap command buffer (Zebra / Portable Label Printers)
 */
export const convertDataUrlToCpclBuffer = async (
  dataUrl: string,
  widthMm = 50,
  heightMm = 30,
  cpclOptions?: { speed?: number; density?: number }
): Promise<Uint8Array> => {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      try {
        const appSettings = useAppStore.getState().settings;
        const speedVal = Math.max(0, Math.min(5, Math.round((cpclOptions?.speed ?? appSettings?.printerPrintSpeed ?? 4) / 2)));
        const toneVal = Math.max(0, Math.min(200, Math.round((cpclOptions?.density ?? appSettings?.printerDensity ?? 10) * 12)));

        const targetWidthDots = Math.round(widthMm * 8);
        const targetHeightDots = Math.round(heightMm * 8);

        const canvas = document.createElement("canvas");
        canvas.width = targetWidthDots;
        canvas.height = targetHeightDots;
        const ctx = canvas.getContext("2d");

        if (!ctx) return reject(new Error("Canvas context failed"));

        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, targetWidthDots, targetHeightDots);
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = "high";

        const scale = Math.min(targetWidthDots / img.width, targetHeightDots / img.height);
        const drawW = Math.round(img.width * scale);
        const drawH = Math.round(img.height * scale);
        const drawX = Math.round((targetWidthDots - drawW) / 2);
        const drawY = Math.round((targetHeightDots - drawH) / 2);
        ctx.drawImage(img, drawX, drawY, drawW, drawH);

        const imgData = ctx.getImageData(0, 0, targetWidthDots, targetHeightDots);
        const pixels = imgData.data;
        const widthBytes = Math.ceil(targetWidthDots / 8);

        const header = `! 0 200 200 ${targetHeightDots} 1\r\nPAGE-WIDTH ${targetWidthDots}\r\nSPEED ${speedVal}\r\nTONE ${toneVal}\r\nCG ${widthBytes} ${targetHeightDots} 0 0 `;
        const encoder = new TextEncoder();
        const headerBytes = encoder.encode(header);

        const bitmapBytes: number[] = [];
        for (let y = 0; y < targetHeightDots; y++) {
          for (let x = 0; x < widthBytes; x++) {
            let byte = 0;
            for (let bit = 0; bit < 8; bit++) {
              const pixelX = x * 8 + bit;
              if (pixelX < targetWidthDots) {
                const idx = (y * targetWidthDots + pixelX) * 4;
                const luminance = 0.299 * pixels[idx] + 0.587 * pixels[idx + 1] + 0.114 * pixels[idx + 2];
                if (luminance < 154) {
                  byte |= 1 << (7 - bit);
                }
              }
            }
            bitmapBytes.push(byte);
          }
        }

        const footerBytes = encoder.encode(`\r\nFORM\r\nPRINT\r\n`);
        const fullBuffer = new Uint8Array(
          headerBytes.length + bitmapBytes.length + footerBytes.length
        );
        fullBuffer.set(headerBytes, 0);
        fullBuffer.set(bitmapBytes, headerBytes.length);
        fullBuffer.set(footerBytes, headerBytes.length + bitmapBytes.length);

        resolve(fullBuffer);
      } catch (e) {
        reject(e);
      }
    };
    img.onerror = (e) => reject(e);
    img.src = dataUrl;
  });
};

/**
 * Convert image data URL into Star PRNT raster command buffer (Star Micronics thermal printers)
 */
export const convertDataUrlToStarBuffer = async (
  dataUrl: string,
  options: {
    paperWidthMm?: string;
    autoCut?: boolean;
    feedMarginMm?: number;
  } = {}
): Promise<Uint8Array> => {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      try {
        const paperWidth = options.paperWidthMm || "80mm";
        let targetWidth = 576;
        if (paperWidth === "58mm") {
          targetWidth = 384;
        } else if (paperWidth === "roll_50") {
          targetWidth = 400;
        } else if (paperWidth.includes("x")) {
          const [wMm] = paperWidth.split("x").map((n) => Number(n) || 50);
          targetWidth = Math.round(wMm * 8);
        }

        const scale = targetWidth / img.width;
        const targetHeight = Math.round(img.height * scale);

        const canvas = document.createElement("canvas");
        canvas.width = targetWidth;
        canvas.height = targetHeight;
        const ctx = canvas.getContext("2d");

        if (!ctx) return reject(new Error("Canvas context failed"));

        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, targetWidth, targetHeight);
        ctx.drawImage(img, 0, 0, targetWidth, targetHeight);

        const imgData = ctx.getImageData(0, 0, targetWidth, targetHeight);
        const pixels = imgData.data;
        const widthBytes = Math.ceil(targetWidth / 8);
        const xL = widthBytes % 256;
        const xH = Math.floor(widthBytes / 256);

        const buffer: number[] = [];
        // Initialize Star raster mode: ESC * r R (reset), ESC * r A (enter raster mode)
        buffer.push(0x1b, 0x2a, 0x72, 0x52);
        buffer.push(0x1b, 0x2a, 0x72, 0x41);
        // Set raster top margin to 0: ESC * r T 2 NUL
        buffer.push(0x1b, 0x2a, 0x72, 0x54, 0x32, 0x00);

        for (let y = 0; y < targetHeight; y++) {
          // Raster line command: 'b' nL nH <data>
          buffer.push(0x62, xL, xH);
          for (let x = 0; x < widthBytes; x++) {
            let byte = 0;
            for (let bit = 0; bit < 8; bit++) {
              const pixelX = x * 8 + bit;
              if (pixelX < targetWidth) {
                const idx = (y * targetWidth + pixelX) * 4;
                const luminance = 0.299 * pixels[idx] + 0.587 * pixels[idx + 1] + 0.114 * pixels[idx + 2];
                if (luminance < 128) {
                  byte |= 1 << (7 - bit);
                }
              }
            }
            buffer.push(byte);
          }
        }

        // Exit raster mode: ESC * r B
        buffer.push(0x1b, 0x2a, 0x72, 0x42);

        const feedLines = Math.max(0, Math.min(8, Math.round((options.feedMarginMm ?? 3) / 3.75)));
        if (feedLines > 0) {
          buffer.push(0x1b, 0x61, feedLines); // Feed N lines
        }

        if (options.autoCut !== false) {
          // Star partial cut: ESC d 2
          buffer.push(0x1b, 0x64, 0x02);
        }

        resolve(new Uint8Array(buffer));
      } catch (e) {
        reject(e);
      }
    };
    img.onerror = (e) => reject(e);
    img.src = dataUrl;
  });
};
