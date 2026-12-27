import React, { useEffect, useRef, useState, useCallback } from "react";
import { createPortal } from "react-dom";
import {
  X,
  Zap,
  ZapOff,
  Image as ImageIcon,
  ScanLine,
  AlertCircle,
  RefreshCw,
  SwitchCamera,
  ZoomIn,
  Keyboard,
  Focus,
  QrCode,
  Barcode,
  Layers,
} from "lucide-react";
import {
  BarcodeFormat,
  BinaryBitmap,
  BrowserMultiFormatReader,
  DecodeHintType,
  GlobalHistogramBinarizer,
  HTMLCanvasElementLuminanceSource,
  HybridBinarizer,
  MultiFormatReader,
} from "@zxing/library";
import { Capacitor } from "@capacitor/core";
import {
  BarcodeScanner,
  SupportedFormat,
} from "@capacitor-community/barcode-scanner";
import { useBackButton } from "../hooks/useBackButton";
import { useBarcodeScanner } from "../hooks/useBarcodeScanner";
import { normalizeScannedBarcode } from "../services/barcodeHardwareService";
import { useAppStore } from "../store/useAppStore";
import { playScanSuccess, playError, playClick } from "../services/audioService";
import {
  hapticNotificationSuccess,
  hapticNotificationError,
  hapticImpactLight,
} from "../services/hapticsService";
import { formatArabicError } from "../services/errorHelper";

export interface QRScanFeedback {
  status?: "ok" | "error" | "duplicate";
  message?: string;
}

interface QRScannerModalProps {
  isOpen: boolean;
  onClose: () => void;
  onScan: (
    code: string,
    meta?: { continuous?: boolean },
  ) => void | QRScanFeedback;
  allowContinuous?: boolean;
}

type CameraFormatFilter = "all" | "1d_only" | "qr_only";

const ONE_D_ZXING_FORMATS: BarcodeFormat[] = [
  BarcodeFormat.CODE_128,
  BarcodeFormat.CODE_39,
  BarcodeFormat.CODE_93,
  BarcodeFormat.EAN_13,
  BarcodeFormat.EAN_8,
  BarcodeFormat.UPC_A,
  BarcodeFormat.UPC_E,
  BarcodeFormat.ITF,
  BarcodeFormat.CODABAR,
  BarcodeFormat.RSS_14,
];

const TWO_D_ZXING_FORMATS: BarcodeFormat[] = [
  BarcodeFormat.QR_CODE,
  BarcodeFormat.DATA_MATRIX,
  BarcodeFormat.PDF_417,
  BarcodeFormat.AZTEC,
];

const SUPPORTED_ZXING_FORMATS: BarcodeFormat[] = [
  ...TWO_D_ZXING_FORMATS,
  ...ONE_D_ZXING_FORMATS,
];

const ONE_D_DETECTOR_FORMATS = [
  "code_128",
  "code_39",
  "code_93",
  "ean_13",
  "ean_8",
  "upc_a",
  "upc_e",
  "itf",
  "codabar",
];

const TWO_D_DETECTOR_FORMATS = [
  "qr_code",
  "data_matrix",
  "pdf417",
  "aztec",
];

const TARGET_BARCODE_DETECTOR_FORMATS = [
  ...TWO_D_DETECTOR_FORMATS,
  ...ONE_D_DETECTOR_FORMATS,
];

const ONE_D_NATIVE_FORMATS: SupportedFormat[] = [
  SupportedFormat.CODE_128,
  SupportedFormat.CODE_39,
  SupportedFormat.CODE_93,
  SupportedFormat.EAN_13,
  SupportedFormat.EAN_8,
  SupportedFormat.UPC_A,
  SupportedFormat.UPC_E,
  SupportedFormat.ITF,
  SupportedFormat.CODABAR,
];

const TWO_D_NATIVE_FORMATS: SupportedFormat[] = [
  SupportedFormat.QR_CODE,
  SupportedFormat.DATA_MATRIX,
  SupportedFormat.PDF_417,
  SupportedFormat.AZTEC,
];

const NATIVE_TARGETED_FORMATS: SupportedFormat[] = [
  ...TWO_D_NATIVE_FORMATS,
  ...ONE_D_NATIVE_FORMATS,
];

const getActiveZxingFormats = (filter?: CameraFormatFilter): BarcodeFormat[] => {
  if (filter === "1d_only") return ONE_D_ZXING_FORMATS;
  if (filter === "qr_only") return TWO_D_ZXING_FORMATS;
  return SUPPORTED_ZXING_FORMATS;
};

const getActiveDetectorFormats = (filter?: CameraFormatFilter): string[] => {
  if (filter === "1d_only") return ONE_D_DETECTOR_FORMATS;
  if (filter === "qr_only") return TWO_D_DETECTOR_FORMATS;
  return TARGET_BARCODE_DETECTOR_FORMATS;
};

const getActiveNativeFormats = (filter?: CameraFormatFilter): SupportedFormat[] => {
  if (filter === "1d_only") return ONE_D_NATIVE_FORMATS;
  if (filter === "qr_only") return TWO_D_NATIVE_FORMATS;
  return NATIVE_TARGETED_FORMATS;
};

const formatDetectorName = (rawFmt?: string | BarcodeFormat | null): string => {
  if (rawFmt === undefined || rawFmt === null) return "";
  if (typeof rawFmt === "number") {
    switch (rawFmt) {
      case BarcodeFormat.QR_CODE:
        return "QR";
      case BarcodeFormat.CODE_128:
        return "Code 128";
      case BarcodeFormat.CODE_39:
        return "Code 39";
      case BarcodeFormat.CODE_93:
        return "Code 93";
      case BarcodeFormat.EAN_13:
        return "EAN-13";
      case BarcodeFormat.EAN_8:
        return "EAN-8";
      case BarcodeFormat.UPC_A:
        return "UPC-A";
      case BarcodeFormat.UPC_E:
        return "UPC-E";
      case BarcodeFormat.ITF:
        return "ITF";
      case BarcodeFormat.CODABAR:
        return "Codabar";
      case BarcodeFormat.DATA_MATRIX:
        return "Data Matrix";
      case BarcodeFormat.PDF_417:
        return "PDF417";
      case BarcodeFormat.AZTEC:
        return "Aztec";
      case BarcodeFormat.RSS_14:
        return "GS1";
      default:
        return "";
    }
  }
  const str = String(rawFmt).toLowerCase();
  if (str === "qr_code") return "QR";
  if (str === "code_128") return "Code 128";
  if (str === "code_39") return "Code 39";
  if (str === "code_93") return "Code 93";
  if (str === "ean_13") return "EAN-13";
  if (str === "ean_8") return "EAN-8";
  if (str === "upc_a") return "UPC-A";
  if (str === "upc_e") return "UPC-E";
  if (str === "itf") return "ITF";
  if (str === "codabar") return "Codabar";
  if (str === "data_matrix") return "Data Matrix";
  if (str === "pdf417") return "PDF417";
  if (str === "aztec") return "Aztec";
  return "";
};

const getCameraResolutionTarget = (resolution?: "fhd" | "hd" | "balanced") => {
  if (resolution === "hd") return { width: 1280, height: 720 };
  if (resolution === "balanced") return { width: 960, height: 540 };
  return { width: 1920, height: 1080 };
};

const createZxingHints = (filter?: CameraFormatFilter): Map<DecodeHintType, any> => {
  const hints = new Map<DecodeHintType, any>();
  hints.set(DecodeHintType.TRY_HARDER, true);
  const alsoInvertedKey = (DecodeHintType as Record<string, any>).ALSO_INVERTED;
  if (alsoInvertedKey !== undefined) {
    hints.set(alsoInvertedKey, true);
  }
  hints.set(DecodeHintType.POSSIBLE_FORMATS, getActiveZxingFormats(filter));
  return hints;
};

const createSyncMultiFormatReader = (filter?: CameraFormatFilter): MultiFormatReader => {
  const reader = new MultiFormatReader();
  reader.setHints(createZxingHints(filter));
  return reader;
};

const createConfiguredZxingReader = (filter?: CameraFormatFilter): BrowserMultiFormatReader => {
  return new BrowserMultiFormatReader(createZxingHints(filter), 100);
};

interface DecodedCanvasMatch {
  text: string;
  formatLabel: string;
}

/**
 * Synchronous canvas decode using HTMLCanvasElementLuminanceSource.
 * Tries HybridBinarizer first (strong on 2D & clean 1D), then GlobalHistogramBinarizer
 * (often stronger on thin/noisy 1D thermal barcode labels).
 */
const decodeCanvasSync = (
  canvas: HTMLCanvasElement,
  reader: MultiFormatReader,
): DecodedCanvasMatch | null => {
  if (!canvas || canvas.width < 16 || canvas.height < 16) return null;
  const source = new HTMLCanvasElementLuminanceSource(canvas);

  try {
    const hybridBitmap = new BinaryBitmap(new HybridBinarizer(source));
    const res = reader.decodeWithState(hybridBitmap);
    const text = res?.getText();
    if (text) {
      return {
        text,
        formatLabel: formatDetectorName(res.getBarcodeFormat?.()),
      };
    }
  } catch {
    // Not decoded with HybridBinarizer
  } finally {
    try {
      reader.reset();
    } catch {}
  }

  try {
    const globalBitmap = new BinaryBitmap(new GlobalHistogramBinarizer(source));
    const res = reader.decodeWithState(globalBitmap);
    const text = res?.getText();
    if (text) {
      return {
        text,
        formatLabel: formatDetectorName(res.getBarcodeFormat?.()),
      };
    }
  } catch {
    // Not decoded with GlobalHistogramBinarizer
  } finally {
    try {
      reader.reset();
    } catch {}
  }

  return null;
};

/**
 * Adaptive grayscale + contrast stretch on canvas ImageData.
 * Works identically across Chrome, Android WebView, and iOS Safari.
 */
const applyAdaptiveContrast = (
  canvas: HTMLCanvasElement,
  ctx: CanvasRenderingContext2D,
) => {
  const { width, height } = canvas;
  if (width <= 0 || height <= 0) return;
  const imgData = ctx.getImageData(0, 0, width, height);
  const data = imgData.data;

  let minLum = 255;
  let maxLum = 0;
  for (let i = 0; i < data.length; i += 16) {
    const lum = (data[i] * 77 + data[i + 1] * 150 + data[i + 2] * 29) >> 8;
    if (lum < minLum) minLum = lum;
    if (lum > maxLum) maxLum = lum;
  }

  const range = Math.max(24, maxLum - minLum);
  const scale = 255 / range;

  for (let i = 0; i < data.length; i += 4) {
    const lum = (data[i] * 77 + data[i + 1] * 150 + data[i + 2] * 29) >> 8;
    let stretched = (lum - minLum) * scale;
    stretched = (stretched - 128) * 1.65 + 128;
    const clamped = stretched < 0 ? 0 : stretched > 255 ? 255 : stretched | 0;
    data[i] = clamped;
    data[i + 1] = clamped;
    data[i + 2] = clamped;
  }

  ctx.putImageData(imgData, 0, 0);
};

/**
 * Fast horizontal edge sharpen pass tailored for dense 1D linear barcode bars
 * when slightly soft from camera focus or thermal print bleeding.
 */
const applyHorizontalSharpen = (
  canvas: HTMLCanvasElement,
  ctx: CanvasRenderingContext2D,
) => {
  const { width, height } = canvas;
  if (width < 8 || height < 4) return;
  const src = ctx.getImageData(0, 0, width, height);
  const dst = ctx.createImageData(width, height);
  const s = src.data;
  const d = dst.data;

  for (let y = 0; y < height; y++) {
    const rowOffset = y * width * 4;
    for (let x = 0; x < width; x++) {
      const idx = rowOffset + x * 4;
      if (x === 0 || x === width - 1) {
        d[idx] = s[idx];
        d[idx + 1] = s[idx + 1];
        d[idx + 2] = s[idx + 2];
        d[idx + 3] = 255;
        continue;
      }
      const left = s[idx - 4];
      const center = s[idx];
      const right = s[idx + 4];
      const sharp = center * 2.2 - (left + right) * 0.6;
      const clamped = sharp < 0 ? 0 : sharp > 255 ? 255 : sharp | 0;
      d[idx] = clamped;
      d[idx + 1] = clamped;
      d[idx + 2] = clamped;
      d[idx + 3] = 255;
    }
  }

  ctx.putImageData(dst, 0, 0);
};

/**
 * Inverts canvas luminance to decode white-on-black thermal or dark-background barcodes.
 */
const applyInvertCanvas = (
  canvas: HTMLCanvasElement,
  ctx: CanvasRenderingContext2D,
) => {
  const { width, height } = canvas;
  if (width <= 0 || height <= 0) return;
  const imgData = ctx.getImageData(0, 0, width, height);
  const data = imgData.data;
  for (let i = 0; i < data.length; i += 4) {
    data[i] = 255 - data[i];
    data[i + 1] = 255 - data[i + 1];
    data[i + 2] = 255 - data[i + 2];
  }
  ctx.putImageData(imgData, 0, 0);
};

/**
 * Computes visible scan ROI in actual video pixel coordinates,
 * accounting for object-cover cropping, barcode format shape, and digital zoom.
 */
const computeVideoScanRoi = (
  video: HTMLVideoElement,
  shape: "balanced" | "linear_strip" | "qr_square",
  digitalZoom = 1,
) => {
  const vw = video.videoWidth;
  const vh = video.videoHeight;
  const cw = video.clientWidth || vw;
  const ch = video.clientHeight || vh;

  const videoAspect = vw / Math.max(1, vh);
  const containerAspect = cw / Math.max(1, ch);

  let visibleW = vw;
  let visibleH = vh;
  let offsetX = 0;
  let offsetY = 0;

  if (videoAspect > containerAspect) {
    visibleW = Math.round(vh * containerAspect);
    offsetX = Math.round((vw - visibleW) / 2);
  } else if (videoAspect < containerAspect) {
    visibleH = Math.round(vw / containerAspect);
    offsetY = Math.round((vh - visibleH) / 2);
  }

  const zoomDivisor = Math.max(1, digitalZoom);
  let widthRatio = 0.84;
  let heightRatio = 0.72;
  if (shape === "linear_strip") {
    widthRatio = 0.9;
    heightRatio = 0.34;
  } else if (shape === "qr_square") {
    widthRatio = 0.76;
    heightRatio = 0.72;
  }

  const roiW = Math.max(64, Math.min(vw, Math.round((visibleW * widthRatio) / zoomDivisor)));
  const roiH = Math.max(48, Math.min(vh, Math.round((visibleH * heightRatio) / zoomDivisor)));
  const sx = Math.max(0, Math.min(vw - roiW, offsetX + Math.round((visibleW - roiW) / 2)));
  const sy = Math.max(0, Math.min(vh - roiH, offsetY + Math.round((visibleH - roiH) / 2)));

  return { sx, sy, sw: roiW, sh: roiH };
};

const FORMAT_MODES: Array<{
  id: CameraFormatFilter;
  label: string;
  icon: typeof ScanLine;
}> = [
  { id: "all", label: "الكل", icon: Layers },
  { id: "1d_only", label: "خطي 1D", icon: Barcode },
  { id: "qr_only", label: "عادي QR", icon: QrCode },
];

const QRScannerModal: React.FC<QRScannerModalProps> = ({
  isOpen,
  onClose,
  onScan,
  allowContinuous = false,
}) => {
  const appSettings = useAppStore((state) => state.settings);
  const [manualCode, setManualCode] = useState("");
  const [error, setError] = useState<string>("");
  const [loading, setLoading] = useState(true);
  const [videoReady, setVideoReady] = useState(false);
  const [usingNativeOverlay, setUsingNativeOverlay] = useState(false);

  const [activeFormatFilter, setActiveFormatFilter] = useState<CameraFormatFilter>(
    () => appSettings.cameraBarcodeFormatFilter || "all",
  );
  const formatFilterRef = useRef<CameraFormatFilter>(activeFormatFilter);
  formatFilterRef.current = activeFormatFilter;

  const [continuousMode, setContinuousMode] = useState<boolean>(
    Boolean(allowContinuous && appSettings.cameraContinuousScan),
  );
  const [scanCount, setScanCount] = useState(0);
  const [lastScanToast, setLastScanToast] = useState<{
    code: string;
    formatLabel?: string;
    status?: "ok" | "error" | "duplicate";
    message?: string;
  } | null>(null);

  const [cameras, setCameras] = useState<MediaDeviceInfo[]>([]);
  const [activeCameraIdx, setActiveCameraIdx] = useState<number>(0);
  const [torchOn, setTorchOn] = useState(false);
  const [torchSupported, setTorchSupported] = useState(false);

  // Zoom supports BOTH native hardware zoom AND seamless digital ROI zoom fallback
  const [zoomRange, setZoomRange] = useState<{
    min: number;
    max: number;
    step: number;
    value: number;
    isDigital: boolean;
  }>({
    min: 1,
    max: 2.5,
    step: 0.1,
    value: 1,
    isDigital: true,
  });
  const digitalZoomRef = useRef(1);

  const [focusRing, setFocusRing] = useState<{
    x: number;
    y: number;
    key: number;
  } | null>(null);

  const torchOnRef = useRef(false);
  const sessionIdRef = useRef(0);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const onScanRef = useRef(onScan);
  onScanRef.current = onScan;
  const scanCompletedRef = useRef(false);
  const continuousModeRef = useRef(continuousMode);
  continuousModeRef.current = continuousMode;
  const lastScannedRef = useRef<{ code: string; ts: number }>({ code: "", ts: 0 });
  const toastTimerRef = useRef<number | null>(null);
  const detectorRafRef = useRef<number | null>(null);
  const activeStreamRef = useRef<MediaStream | null>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const codeReaderRef = useRef<BrowserMultiFormatReader | null>(null);
  const syncReaderRef = useRef<MultiFormatReader | null>(null);
  const nativeDetectorRef = useRef<any>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const focusResetTimerRef = useRef<number | null>(null);
  const switchingEngineRef = useRef(false);

  const [isNative] = useState(Capacitor.isNativePlatform());
  const [isMobile, setIsMobile] = useState(false);
  const showDialog = useAppStore((state) => state.showDialog);

  useEffect(() => {
    if (isOpen) {
      const initialFilter = appSettings.cameraBarcodeFormatFilter || "all";
      setActiveFormatFilter(initialFilter);
      formatFilterRef.current = initialFilter;
      const initialContinuous = Boolean(
        allowContinuous && appSettings.cameraContinuousScan,
      );
      setContinuousMode(initialContinuous);
      continuousModeRef.current = initialContinuous;
      setScanCount(0);
      setLastScanToast(null);
      lastScannedRef.current = { code: "", ts: 0 };
      const initialZoom = Math.max(1, Math.min(2.5, Number(appSettings.cameraDefaultZoom || 1)));
      digitalZoomRef.current = initialZoom;
    }
  }, [
    isOpen,
    allowContinuous,
    appSettings.cameraContinuousScan,
    appSettings.cameraBarcodeFormatFilter,
    appSettings.cameraDefaultZoom,
  ]);

  useEffect(() => {
    const checkMobile =
      /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(
        navigator.userAgent,
      ) || window.innerWidth < 768;
    setIsMobile(checkMobile);
  }, []);

  const toggleAppVisibility = (hidden: boolean) => {
    const root = document.getElementById("root");
    if (root) {
      if (hidden) {
        root.style.setProperty("display", "none", "important");
      } else {
        root.style.removeProperty("display");
      }
    }
  };

  const withTimeout = useCallback(<T,>(promise: Promise<T>, ms: number): Promise<T | void> => {
    return Promise.race([
      promise,
      new Promise<void>((resolve) => {
        window.setTimeout(resolve, ms);
      }),
    ]);
  }, []);

  const waitForVideoElement = useCallback(
    (expectedSession: number, maxWaitMs = 900): Promise<HTMLVideoElement | null> => {
      if (videoRef.current) return Promise.resolve(videoRef.current);
      const startedAt = Date.now();
      return new Promise((resolve) => {
        const check = () => {
          if (expectedSession !== sessionIdRef.current) {
            resolve(null);
            return;
          }
          if (videoRef.current) {
            resolve(videoRef.current);
            return;
          }
          if (Date.now() - startedAt >= maxWaitMs) {
            resolve(null);
            return;
          }
          requestAnimationFrame(check);
        };
        requestAnimationFrame(check);
      });
    },
    [],
  );

  const stopWebResources = useCallback((opts?: { preserveToastTimer?: boolean }) => {
    if (detectorRafRef.current !== null) {
      cancelAnimationFrame(detectorRafRef.current);
      detectorRafRef.current = null;
    }
    if (focusResetTimerRef.current !== null) {
      window.clearTimeout(focusResetTimerRef.current);
      focusResetTimerRef.current = null;
    }
    if (!opts?.preserveToastTimer && toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
      toastTimerRef.current = null;
    }
    if (codeReaderRef.current) {
      try {
        codeReaderRef.current.reset();
      } catch {}
      codeReaderRef.current = null;
    }
    syncReaderRef.current = null;
    nativeDetectorRef.current = null;
    if (activeStreamRef.current) {
      activeStreamRef.current.getTracks().forEach((t) => {
        try {
          t.stop();
        } catch {}
      });
      activeStreamRef.current = null;
    }
    if (videoRef.current) {
      const vStream = videoRef.current.srcObject as MediaStream | null;
      if (vStream) {
        vStream.getTracks().forEach((t) => {
          try {
            t.stop();
          } catch {}
        });
      }
      videoRef.current.srcObject = null;
    }
    setTorchSupported(false);
    setFocusRing(null);
    setVideoReady(false);
  }, []);

  const stopScanner = useCallback(
    async (opts?: { preserveToastTimer?: boolean }) => {
      sessionIdRef.current += 1;
      stopWebResources(opts);

      if (isNative) {
        try {
          if (torchOnRef.current) {
            await withTimeout(BarcodeScanner.disableTorch().catch(() => {}), 600);
          }
          await withTimeout(BarcodeScanner.showBackground().catch(() => {}), 700);
          await withTimeout(BarcodeScanner.stopScan().catch(() => {}), 700);
        } catch (e) {
          console.warn("Error stopping native scanner", e);
        }
        document.body.classList.remove("scanner-active");
        document.documentElement.classList.remove("scanner-active");
        toggleAppVisibility(false);
        setUsingNativeOverlay(false);
      }

      torchOnRef.current = false;
      setTorchOn(false);
    },
    [isNative, stopWebResources, withTimeout],
  );

  const handleClose = useCallback(() => {
    void stopScanner();
    onCloseRef.current();
  }, [stopScanner]);

  useBackButton(handleClose, isOpen, 40);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        handleClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isOpen, handleClose]);

  const handleScanSuccess = useCallback(
    (rawText: string, formatLabel?: string) => {
      if (scanCompletedRef.current) return;
      const cleaned = normalizeScannedBarcode(rawText) || rawText.trim();
      if (!cleaned) return;

      const isContinuous = allowContinuous && continuousModeRef.current;
      const now = Date.now();
      const cooldownMs = Math.max(400, appSettings.cameraScanCooldownMs || 1200);

      if (isContinuous) {
        if (
          (lastScannedRef.current.code === cleaned &&
            now - lastScannedRef.current.ts < cooldownMs) ||
          now - lastScannedRef.current.ts < 320
        ) {
          return;
        }
        lastScannedRef.current = { code: cleaned, ts: now };
      } else {
        scanCompletedRef.current = true;
      }

      if (isContinuous) {
        let feedback: QRScanFeedback | void;
        try {
          feedback = onScanRef.current(cleaned, { continuous: true });
        } catch (err) {
          console.warn("Continuous scan handler error:", err);
          feedback = { status: "error", message: "تعذر معالجة الباركود" };
        }

        const status = feedback?.status || "ok";
        if (status === "ok") {
          setScanCount((c) => c + 1);
          if (appSettings.cameraScanFeedback !== false) {
            try {
              playScanSuccess();
              hapticNotificationSuccess();
              if (navigator.vibrate) {
                navigator.vibrate(150);
              }
            } catch {}
          }
        } else {
          if (appSettings.cameraScanFeedback !== false) {
            try {
              playError();
              hapticNotificationError();
              if (navigator.vibrate) {
                navigator.vibrate([80, 60, 80]);
              }
            } catch {}
          }
        }

        setLastScanToast({
          code: cleaned,
          formatLabel,
          status,
          message: feedback?.message,
        });
        if (toastTimerRef.current !== null) {
          window.clearTimeout(toastTimerRef.current);
        }
        toastTimerRef.current = window.setTimeout(() => {
          setLastScanToast(null);
        }, 1800);
      } else {
        if (appSettings.cameraScanFeedback !== false) {
          try {
            playScanSuccess();
            hapticNotificationSuccess();
            if (navigator.vibrate) {
              navigator.vibrate(150);
            }
          } catch {}
        }
        void stopScanner();
        onCloseRef.current();
        onScanRef.current(cleaned, { continuous: false });
      }
    },
    [
      allowContinuous,
      appSettings.cameraScanCooldownMs,
      appSettings.cameraScanFeedback,
      stopScanner,
    ],
  );

  const handleScanSuccessRef = useRef(handleScanSuccess);
  handleScanSuccessRef.current = handleScanSuccess;

  // Capture external USB/Bluetooth hardware scanners while camera modal is open
  useBarcodeScanner(
    (code) => {
      handleScanSuccess(code, "قارئ سلكي");
    },
    isOpen,
    { priority: 30 },
  );

  const buildNativeDetectorForFilter = useCallback(
    async (filter: CameraFormatFilter) => {
      const BarcodeDetectorCtor = (window as any).BarcodeDetector;
      if (typeof BarcodeDetectorCtor !== "function") return null;
      const desired = getActiveDetectorFormats(filter);
      try {
        const supported: string[] =
          typeof BarcodeDetectorCtor.getSupportedFormats === "function"
            ? await BarcodeDetectorCtor.getSupportedFormats()
            : desired;
        const usable = desired.filter((fmt) => supported.includes(fmt));
        if (usable.length > 0) {
          return new BarcodeDetectorCtor({ formats: usable });
        }
      } catch {}
      return null;
    },
    [],
  );

  const inspectTrackCapabilities = useCallback(
    (stream: MediaStream) => {
      const track = stream.getVideoTracks()[0];
      if (!track) return;
      const caps =
        typeof track.getCapabilities === "function"
          ? (track.getCapabilities() as any)
          : {};
      const trackSettings =
        typeof track.getSettings === "function" ? (track.getSettings() as any) : {};

      const hasTorch = Boolean(caps?.torch);
      setTorchSupported(hasTorch);

      const defaultZoom = Number(appSettings.cameraDefaultZoom || 1);
      if (
        caps?.zoom &&
        typeof caps.zoom.min === "number" &&
        typeof caps.zoom.max === "number" &&
        caps.zoom.max > caps.zoom.min
      ) {
        const clampedInitialZoom = Math.max(
          caps.zoom.min,
          Math.min(
            caps.zoom.max,
            defaultZoom > 1
              ? defaultZoom
              : typeof trackSettings?.zoom === "number"
                ? trackSettings.zoom
                : caps.zoom.min,
          ),
        );
        digitalZoomRef.current = 1;
        setZoomRange({
          min: caps.zoom.min,
          max: caps.zoom.max,
          step: caps.zoom.step || 0.1,
          value: clampedInitialZoom,
          isDigital: false,
        });
        if (defaultZoom > 1 && clampedInitialZoom > caps.zoom.min) {
          track
            .applyConstraints({ advanced: [{ zoom: clampedInitialZoom } as any] })
            .catch(() => {});
        }
      } else {
        const clampedDigital = Math.max(1, Math.min(2.5, defaultZoom));
        digitalZoomRef.current = clampedDigital;
        setZoomRange({
          min: 1,
          max: 2.5,
          step: 0.1,
          value: clampedDigital,
          isDigital: true,
        });
      }

      const advancedConstraints: any[] = [];
      const focusPreference = appSettings.cameraAutofocusMode || "continuous";
      if (Array.isArray(caps?.focusMode)) {
        if (focusPreference === "macro_tap") {
          if (caps.focusMode.includes("single-shot")) {
            advancedConstraints.push({ focusMode: "single-shot" });
          } else if (caps.focusMode.includes("auto")) {
            advancedConstraints.push({ focusMode: "auto" });
          } else if (caps.focusMode.includes("continuous")) {
            advancedConstraints.push({ focusMode: "continuous" });
          }
        } else {
          if (caps.focusMode.includes("continuous")) {
            advancedConstraints.push({ focusMode: "continuous" });
          } else if (caps.focusMode.includes("auto")) {
            advancedConstraints.push({ focusMode: "auto" });
          }
        }
      }
      if (Array.isArray(caps?.exposureMode) && caps.exposureMode.includes("continuous")) {
        advancedConstraints.push({ exposureMode: "continuous" });
      }
      if (Array.isArray(caps?.whiteBalanceMode) && caps.whiteBalanceMode.includes("continuous")) {
        advancedConstraints.push({ whiteBalanceMode: "continuous" });
      }
      if (advancedConstraints.length > 0) {
        track.applyConstraints({ advanced: advancedConstraints }).catch(() => {});
      }

      if (hasTorch && appSettings.cameraAutoTorch) {
        track
          .applyConstraints({ advanced: [{ torch: true } as any] })
          .then(() => {
            torchOnRef.current = true;
            setTorchOn(true);
          })
          .catch(() => {});
      }
    },
    [appSettings.cameraAutoTorch, appSettings.cameraDefaultZoom, appSettings.cameraAutofocusMode],
  );

  // Tap-to-focus support on camera viewport
  const handleTapToFocus = async (e: React.MouseEvent<HTMLDivElement>) => {
    if (usingNativeOverlay || error || loading) return;
    const track = activeStreamRef.current?.getVideoTracks()[0];
    if (!track) return;

    const rect = e.currentTarget.getBoundingClientRect();
    const relX = e.clientX - rect.left;
    const relY = e.clientY - rect.top;
    const normX = Math.max(0.05, Math.min(0.95, relX / Math.max(1, rect.width)));
    const normY = Math.max(0.05, Math.min(0.95, relY / Math.max(1, rect.height)));

    setFocusRing({ x: relX, y: relY, key: Date.now() });
    hapticImpactLight();

    if (focusResetTimerRef.current !== null) {
      window.clearTimeout(focusResetTimerRef.current);
    }
    focusResetTimerRef.current = window.setTimeout(() => {
      setFocusRing(null);
    }, 950);

    try {
      const caps =
        typeof track.getCapabilities === "function"
          ? (track.getCapabilities() as any)
          : {};
      const adv: any = {};
      if (Array.isArray(caps?.focusMode)) {
        if (caps.focusMode.includes("single-shot")) adv.focusMode = "single-shot";
        else if (caps.focusMode.includes("continuous")) adv.focusMode = "continuous";
      }
      if (caps?.pointsOfInterest) {
        adv.pointsOfInterest = [{ x: normX, y: normY }];
      }
      if (Object.keys(adv).length > 0) {
        await track.applyConstraints({ advanced: [adv] }).catch(() => {});
        if (
          appSettings.cameraAutofocusMode !== "macro_tap" &&
          adv.focusMode === "single-shot" &&
          Array.isArray(caps?.focusMode) &&
          caps.focusMode.includes("continuous")
        ) {
          window.setTimeout(() => {
            track
              .applyConstraints({ advanced: [{ focusMode: "continuous" } as any] })
              .catch(() => {});
          }, 1200);
        }
      }
    } catch {}
  };

  const startWebScanner = useCallback(
    async (
      preferredDeviceId?: string,
      opts?: { preserveToastTimer?: boolean },
    ) => {
      const currentSession = ++sessionIdRef.current;
      stopWebResources(opts);
      document.body.classList.remove("scanner-active");
      document.documentElement.classList.remove("scanner-active");
      toggleAppVisibility(false);
      setUsingNativeOverlay(false);
      setLoading(true);
      setError("");

      try {
        if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
          setError(
            "المتصفح الحالي لا يدعم الوصول المباشر للكاميرا. يمكنك رفع صورة الباركود أو استخدام جهاز قارئ الباركود السلكي أو الإدخال اليدوي.",
          );
          setLoading(false);
          return;
        }

        let deviceList: MediaDeviceInfo[] = [];
        try {
          const all = await navigator.mediaDevices.enumerateDevices();
          deviceList = all.filter((d) => d.kind === "videoinput");
        } catch {}

        const preferredFacing = appSettings.cameraPreferredFacing || "environment";
        const resTarget = getCameraResolutionTarget(appSettings.cameraResolution);
        const primaryConstraints: MediaTrackConstraints = preferredDeviceId
          ? {
              deviceId: { exact: preferredDeviceId },
              width: { ideal: resTarget.width },
              height: { ideal: resTarget.height },
            }
          : {
              facingMode: { ideal: preferredFacing },
              width: { ideal: resTarget.width },
              height: { ideal: resTarget.height },
            };

        let stream: MediaStream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: primaryConstraints,
            audio: false,
          });
        } catch {
          stream = await navigator.mediaDevices.getUserMedia({
            video: preferredDeviceId
              ? { deviceId: { exact: preferredDeviceId } }
              : { facingMode: { ideal: preferredFacing } },
            audio: false,
          });
        }

        if (currentSession !== sessionIdRef.current) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        activeStreamRef.current = stream;

        try {
          const refreshed = await navigator.mediaDevices.enumerateDevices();
          const refreshedVideo = refreshed.filter((d) => d.kind === "videoinput");
          if (refreshedVideo.length > 0) {
            deviceList = refreshedVideo;
          }
        } catch {}

        setCameras(deviceList);
        if (deviceList.length > 0) {
          const currentTrackId = stream.getVideoTracks()[0]?.getSettings()?.deviceId;
          const idx = deviceList.findIndex((d) => d.deviceId === currentTrackId);
          if (idx >= 0) setActiveCameraIdx(idx);
        }

        inspectTrackCapabilities(stream);

        const videoEl = await waitForVideoElement(currentSession);
        if (!videoEl) {
          stream.getTracks().forEach((t) => {
            try {
              t.stop();
            } catch {}
          });
          if (activeStreamRef.current === stream) {
            activeStreamRef.current = null;
          }
          if (currentSession === sessionIdRef.current) {
            setLoading(false);
          }
          return;
        }
        videoEl.setAttribute("playsinline", "true");
        videoEl.setAttribute("webkit-playsinline", "true");
        videoEl.muted = true;
        videoEl.srcObject = stream;
        try {
          await videoEl.play();
        } catch {
          await new Promise<void>((resolve) => {
            const onReady = () => {
              videoEl.removeEventListener("loadedmetadata", onReady);
              videoEl.play().catch(() => {});
              resolve();
            };
            videoEl.addEventListener("loadedmetadata", onReady, { once: true });
            window.setTimeout(() => {
              videoEl.removeEventListener("loadedmetadata", onReady);
              resolve();
            }, 1200);
          });
        }

        if (currentSession !== sessionIdRef.current) {
          stopWebResources();
          return;
        }

        if (videoEl.readyState >= 2 && videoEl.videoWidth > 0) {
          setVideoReady(true);
        }
        setLoading(false);

        const initialFilter = formatFilterRef.current;
        nativeDetectorRef.current = await buildNativeDetectorForFilter(initialFilter);
        syncReaderRef.current = createSyncMultiFormatReader(initialFilter);

        const roiCanvas = document.createElement("canvas");
        const roiCtx = roiCanvas.getContext("2d", { willReadFrequently: true });
        const rotatedCanvas = document.createElement("canvas");
        const rotatedCtx = rotatedCanvas.getContext("2d", { willReadFrequently: true });

        let lastDetectorTs = 0;
        let lastZxingTs = 0;
        let cycleStep = 0;
        let markedVideoReady = videoEl.readyState >= 2 && videoEl.videoWidth > 0;

        const drawFrameWithQuietZone = (
          video: HTMLVideoElement,
          sx: number,
          sy: number,
          sw: number,
          sh: number,
          targetCanvas: HTMLCanvasElement,
          targetCtx: CanvasRenderingContext2D,
          targetBaseWidth: number,
          quietZonePx: number,
        ) => {
          const scale = Math.max(1, Math.min(2.6, targetBaseWidth / Math.max(1, sw)));
          const drawW = Math.round(sw * scale);
          const drawH = Math.round(sh * scale);
          const cw = drawW + quietZonePx * 2;
          const ch = drawH + quietZonePx * 2;
          if (targetCanvas.width !== cw || targetCanvas.height !== ch) {
            targetCanvas.width = cw;
            targetCanvas.height = ch;
          }
          targetCtx.fillStyle = "#ffffff";
          targetCtx.fillRect(0, 0, cw, ch);
          targetCtx.imageSmoothingEnabled = true;
          targetCtx.imageSmoothingQuality = "high";
          targetCtx.drawImage(video, sx, sy, sw, sh, quietZonePx, quietZonePx, drawW, drawH);
        };

        const scheduleNextTick = () => {
          if (currentSession !== sessionIdRef.current || scanCompletedRef.current) {
            return;
          }
          if (detectorRafRef.current !== null) {
            cancelAnimationFrame(detectorRafRef.current);
          }
          detectorRafRef.current = requestAnimationFrame(tickDetect);
        };

        let lastResumeCheckTs = 0;

        const tickDetect = async (ts: number) => {
          detectorRafRef.current = null;
          if (currentSession !== sessionIdRef.current || scanCompletedRef.current) {
            return;
          }

          try {
            const video = videoRef.current;
            const activeFilter = formatFilterRef.current;
            const activeDetector = nativeDetectorRef.current;
            const syncReader = syncReaderRef.current;

            if (video && video.paused && !video.ended && video.srcObject && ts - lastResumeCheckTs > 800) {
              lastResumeCheckTs = ts;
              video.play().catch(() => {});
            }

            if (
              video &&
              video.readyState >= 2 &&
              video.videoWidth > 0 &&
              video.videoHeight > 0 &&
              syncReader
            ) {
              if (!markedVideoReady) {
                markedVideoReady = true;
                setVideoReady(true);
              }
              // 1. Native BarcodeDetector pass (full frame every ~85ms)
              if (activeDetector && ts - lastDetectorTs >= 85) {
                lastDetectorTs = ts;
                try {
                  const barcodes = await activeDetector.detect(video);
                  if (
                    currentSession === sessionIdRef.current &&
                    Array.isArray(barcodes) &&
                    barcodes.length > 0 &&
                    barcodes[0]?.rawValue
                  ) {
                    handleScanSuccessRef.current(
                      barcodes[0].rawValue,
                      formatDetectorName(barcodes[0].format),
                    );
                    return;
                  }
                } catch {}
              }

              // 2. Multi-pass ROI + Linear Strip + Contrast/Sharpen + Rotate + Invert pipeline
              if (roiCtx && ts - lastZxingTs >= 80) {
                lastZxingTs = ts;
                const pass = cycleStep % 6;
                cycleStep += 1;

                const dZoom = digitalZoomRef.current;
                const defaultShape =
                  activeFilter === "1d_only"
                    ? "linear_strip"
                    : activeFilter === "qr_only"
                      ? "qr_square"
                      : "balanced";

                try {
                  if (pass === 4) {
                    // Full frame (helps oversized QR sheets or distant barcodes)
                    drawFrameWithQuietZone(
                      video,
                      0,
                      0,
                      video.videoWidth,
                      video.videoHeight,
                      roiCanvas,
                      roiCtx,
                      920,
                      20,
                    );
                  } else if (pass === 2 && activeFilter !== "qr_only") {
                    // Dedicated wide horizontal 1D strip pass (super sharp on Code128 / EAN-13)
                    const stripRoi = computeVideoScanRoi(video, "linear_strip", dZoom);
                    drawFrameWithQuietZone(
                      video,
                      stripRoi.sx,
                      stripRoi.sy,
                      stripRoi.sw,
                      stripRoi.sh,
                      roiCanvas,
                      roiCtx,
                      1120,
                      28,
                    );
                  } else {
                    const roi = computeVideoScanRoi(video, defaultShape, dZoom);
                    drawFrameWithQuietZone(
                      video,
                      roi.sx,
                      roi.sy,
                      roi.sw,
                      roi.sh,
                      roiCanvas,
                      roiCtx,
                      activeFilter === "1d_only" ? 1120 : 900,
                      24,
                    );
                  }

                  // Native detector on cropped/zoomed ROI on pass 0
                  if (activeDetector && pass === 0) {
                    try {
                      const roiBarcodes = await activeDetector.detect(roiCanvas);
                      if (
                        currentSession === sessionIdRef.current &&
                        Array.isArray(roiBarcodes) &&
                        roiBarcodes.length > 0 &&
                        roiBarcodes[0]?.rawValue
                      ) {
                        handleScanSuccessRef.current(
                          roiBarcodes[0].rawValue,
                          formatDetectorName(roiBarcodes[0].format),
                        );
                        return;
                      }
                    } catch {}
                  }

                  if (pass === 0 || pass === 4) {
                    const found = decodeCanvasSync(roiCanvas, syncReader);
                    if (found && currentSession === sessionIdRef.current) {
                      handleScanSuccessRef.current(found.text, found.formatLabel);
                      return;
                    }
                  } else if (pass === 1 || pass === 2) {
                    // Contrast stretch + horizontal sharpen for thin/faint thermal barcode labels
                    if (appSettings.cameraHighContrastEnhance !== false) {
                      applyAdaptiveContrast(roiCanvas, roiCtx);
                      if (pass === 2 || activeFilter === "1d_only") {
                        applyHorizontalSharpen(roiCanvas, roiCtx);
                      }
                    }
                    if (activeDetector) {
                      try {
                        const enhancedBarcodes = await activeDetector.detect(roiCanvas);
                        if (
                          currentSession === sessionIdRef.current &&
                          Array.isArray(enhancedBarcodes) &&
                          enhancedBarcodes.length > 0 &&
                          enhancedBarcodes[0]?.rawValue
                        ) {
                          handleScanSuccessRef.current(
                            enhancedBarcodes[0].rawValue,
                            formatDetectorName(enhancedBarcodes[0].format),
                          );
                          return;
                        }
                      } catch {}
                    }
                    const foundEnhanced = decodeCanvasSync(roiCanvas, syncReader);
                    if (foundEnhanced && currentSession === sessionIdRef.current) {
                      handleScanSuccessRef.current(
                        foundEnhanced.text,
                        foundEnhanced.formatLabel,
                      );
                      return;
                    }
                  } else if (pass === 3 && rotatedCtx && activeFilter !== "qr_only") {
                    // 90-degree rotated ROI for vertically held 1D linear tags
                    const rw = roiCanvas.height;
                    const rh = roiCanvas.width;
                    if (rotatedCanvas.width !== rw || rotatedCanvas.height !== rh) {
                      rotatedCanvas.width = rw;
                      rotatedCanvas.height = rh;
                    }
                    rotatedCtx.save();
                    rotatedCtx.fillStyle = "#ffffff";
                    rotatedCtx.fillRect(0, 0, rw, rh);
                    rotatedCtx.translate(rw / 2, rh / 2);
                    rotatedCtx.rotate(Math.PI / 2);
                    rotatedCtx.drawImage(
                      roiCanvas,
                      -roiCanvas.width / 2,
                      -roiCanvas.height / 2,
                    );
                    rotatedCtx.restore();

                    let foundRotated = decodeCanvasSync(rotatedCanvas, syncReader);
                    if (!foundRotated && appSettings.cameraHighContrastEnhance !== false) {
                      applyAdaptiveContrast(rotatedCanvas, rotatedCtx);
                      foundRotated = decodeCanvasSync(rotatedCanvas, syncReader);
                    }
                    if (foundRotated && currentSession === sessionIdRef.current) {
                      handleScanSuccessRef.current(
                        foundRotated.text,
                        foundRotated.formatLabel,
                      );
                      return;
                    }
                  } else if (pass === 5) {
                    // Inverted polarity pass for white-on-black dark labels
                    applyInvertCanvas(roiCanvas, roiCtx);
                    const foundInverted = decodeCanvasSync(roiCanvas, syncReader);
                    if (foundInverted && currentSession === sessionIdRef.current) {
                      handleScanSuccessRef.current(
                        foundInverted.text,
                        foundInverted.formatLabel,
                      );
                      return;
                    }
                  }
                } catch {
                  // Continue seamlessly
                }
              }
            }
          } finally {
            scheduleNextTick();
          }
        };

        scheduleNextTick();
      } catch (err: any) {
        if (currentSession !== sessionIdRef.current) return;
        console.warn("Web Camera Scan Notice:", err);
        playError();
        hapticNotificationError();

        const isPermDenied =
          err?.name === "NotAllowedError" ||
          err?.message?.includes("Permission denied") ||
          err?.message?.includes("Permission");

        if (isPermDenied) {
          setError(
            "تم رفض إذن الوصول للكاميرا من إعدادات المتصفح. يرجى السماح بالإذن أو رفع صورة الباركود أو الإدخال يدوياً.",
          );
        } else if (
          err?.name === "NotFoundError" ||
          err?.message?.includes("DevicesNotFoundError")
        ) {
          setError(
            "لم يتم العثور على كاميرا متصلة بالجهاز. يمكنك استخدام قارئ الباركود السلكي أو رفع صورة الباركود أو إدخال الرقم يدوياً.",
          );
        } else if (
          err?.name === "NotReadableError" ||
          err?.message?.includes("TrackStartError")
        ) {
          setError("الكاميرا قيد الاستخدام من تطبيق آخر أو لا يمكن فتحها حالياً.");
        } else {
          setError(
            formatArabicError(
              err,
              "فشل الوصول للكاميرا. يمكنك استخدام رفع الصورة أو الإدخال اليدوي.",
            ),
          );
        }
        setLoading(false);
      }
    },
    [
      appSettings.cameraHighContrastEnhance,
      appSettings.cameraPreferredFacing,
      appSettings.cameraResolution,
      buildNativeDetectorForFilter,
      handleScanSuccess,
      inspectTrackCapabilities,
      stopWebResources,
      waitForVideoElement,
    ],
  );

  const switchNativeToWebContinuous = useCallback(async () => {
    if (switchingEngineRef.current) return;
    switchingEngineRef.current = true;
    try {
      scanCompletedRef.current = false;
      await stopScanner({ preserveToastTimer: true });
      const settledSession = sessionIdRef.current;
      // Allow native camera hardware to release cleanly before WebView getUserMedia
      await new Promise<void>((resolve) => {
        window.setTimeout(resolve, 120);
      });
      if (settledSession !== sessionIdRef.current) return;
      await startWebScanner(undefined, { preserveToastTimer: true });
    } finally {
      switchingEngineRef.current = false;
    }
  }, [startWebScanner, stopScanner]);

  const startNativeScanner = useCallback(async () => {
    const currentSession = ++sessionIdRef.current;
    try {
      setLoading(true);
      const status = await BarcodeScanner.checkPermission({ force: true });
      if (currentSession !== sessionIdRef.current) return;

      if (!status.granted) {
        await startWebScanner();
        return;
      }

      setUsingNativeOverlay(true);
      await BarcodeScanner.hideBackground();
      if (currentSession !== sessionIdRef.current) {
        await withTimeout(BarcodeScanner.showBackground().catch(() => {}), 700);
        document.body.classList.remove("scanner-active");
        document.documentElement.classList.remove("scanner-active");
        toggleAppVisibility(false);
        setUsingNativeOverlay(false);
        return;
      }
      document.body.classList.add("scanner-active");
      document.documentElement.classList.add("scanner-active");
      toggleAppVisibility(true);
      setLoading(false);

      if (appSettings.cameraAutoTorch) {
        BarcodeScanner.enableTorch()
          .then(() => {
            torchOnRef.current = true;
            setTorchOn(true);
          })
          .catch(() => {});
      }

      const result = await BarcodeScanner.startScan({
        targetedFormats: getActiveNativeFormats(formatFilterRef.current),
      });
      if (currentSession !== sessionIdRef.current) return;

      if (result.hasContent) {
        handleScanSuccess(result.content, formatDetectorName(result.format));
        if (
          currentSession === sessionIdRef.current &&
          allowContinuous &&
          continuousModeRef.current
        ) {
          await switchNativeToWebContinuous();
        }
      } else {
        void stopScanner();
        onCloseRef.current();
      }
    } catch (err: any) {
      if (currentSession !== sessionIdRef.current) return;
      console.warn("Native Scan Notice, falling back to WebView camera:", err);
      document.body.classList.remove("scanner-active");
      document.documentElement.classList.remove("scanner-active");
      toggleAppVisibility(false);
      setUsingNativeOverlay(false);
      await startWebScanner();
    }
  }, [
    allowContinuous,
    appSettings.cameraAutoTorch,
    handleScanSuccess,
    startWebScanner,
    stopScanner,
    switchNativeToWebContinuous,
    withTimeout,
  ]);

  const startScanner = useCallback(() => {
    scanCompletedRef.current = false;
    setError("");
    const useContinuousWeb = allowContinuous && continuousModeRef.current;
    const preferFrontLens = appSettings.cameraPreferredFacing === "user";
    if (isNative && !useContinuousWeb && !preferFrontLens) {
      void startNativeScanner();
    } else {
      void startWebScanner();
    }
  }, [
    allowContinuous,
    appSettings.cameraPreferredFacing,
    isNative,
    startNativeScanner,
    startWebScanner,
  ]);

  const startScannerRef = useRef(startScanner);
  startScannerRef.current = startScanner;
  const stopScannerRef = useRef(stopScanner);
  stopScannerRef.current = stopScanner;

  useEffect(() => {
    if (isOpen) {
      startScannerRef.current();
    } else {
      void stopScannerRef.current();
      setManualCode("");
      setError("");
    }
    return () => {
      void stopScannerRef.current();
    };
  }, [isOpen]);

  // --- Live Format Filter Switcher (no modal close/reopen) ---
  const handleSelectFormatMode = (nextMode: CameraFormatFilter) => {
    if (nextMode === activeFormatFilter) return;
    playClick();
    hapticImpactLight();
    setActiveFormatFilter(nextMode);
    formatFilterRef.current = nextMode;

    if (syncReaderRef.current) {
      syncReaderRef.current.setHints(createZxingHints(nextMode));
    }
    void buildNativeDetectorForFilter(nextMode).then((det) => {
      nativeDetectorRef.current = det;
    });

    if (isNative && usingNativeOverlay) {
      void stopScanner().then(() => startNativeScanner());
    }
  };

  // --- Camera Lens Switcher ---
  const handleSwitchCamera = () => {
    if (cameras.length <= 1) return;
    playClick();
    const nextIdx = (activeCameraIdx + 1) % cameras.length;
    setActiveCameraIdx(nextIdx);
    const nextDev = cameras[nextIdx];
    if (nextDev?.deviceId) {
      void startWebScanner(nextDev.deviceId);
    }
  };

  // --- Hardware + Digital Zoom Handler ---
  const handleZoomChange = async (newZoom: number) => {
    const clamped = Math.max(zoomRange.min, Math.min(zoomRange.max, newZoom));
    setZoomRange((prev) => ({ ...prev, value: clamped }));

    if (zoomRange.isDigital) {
      digitalZoomRef.current = clamped;
      return;
    }

    const track = activeStreamRef.current?.getVideoTracks()[0];
    if (!track) return;
    try {
      await track.applyConstraints({
        advanced: [{ zoom: clamped } as any],
      });
    } catch {
      digitalZoomRef.current = clamped;
    }
  };

  // --- Torch Toggle ---
  const toggleTorch = async () => {
    playClick();
    if (usingNativeOverlay && isNative) {
      try {
        if (torchOnRef.current) {
          await BarcodeScanner.disableTorch();
          torchOnRef.current = false;
        } else {
          await BarcodeScanner.enableTorch();
          torchOnRef.current = true;
        }
        setTorchOn(torchOnRef.current);
      } catch (e) {
        console.warn("Torch error", e);
      }
      return;
    }

    const track = activeStreamRef.current?.getVideoTracks()[0] || null;
    if (!track) return;
    const caps =
      typeof track.getCapabilities === "function"
        ? (track.getCapabilities() as any)
        : {};
    if (!caps?.torch) {
      showDialog({
        title: "غير مدعوم",
        message: "الكشاف غير مدعوم في هذه الكاميرا أو المتصفح",
        variant: "info",
      });
      return;
    }

    try {
      await track.applyConstraints({
        advanced: [{ torch: !torchOnRef.current } as any],
      });
      torchOnRef.current = !torchOnRef.current;
      setTorchOn(torchOnRef.current);
    } catch {
      showDialog({
        title: "غير مدعوم",
        message: "تعذر تشغيل الكشاف في المتصفح",
        variant: "info",
      });
    }
  };

  // --- File Upload Handler (Multi-pass 1D & 2D decoding) ---
  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    setLoading(true);
    setError("");

    try {
      const imageSrc = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ""));
        reader.onerror = () => reject(new Error("FILE_READ_ERROR"));
        reader.readAsDataURL(file);
      });

      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error("IMAGE_LOAD_ERROR"));
        el.src = imageSrc;
      });

      const currentFilter = formatFilterRef.current;

      // Pass 1: Native BarcodeDetector if available
      const detector = await buildNativeDetectorForFilter(currentFilter);
      if (detector) {
        try {
          const found = await detector.detect(img);
          if (Array.isArray(found) && found.length > 0 && found[0]?.rawValue) {
            handleScanSuccess(found[0].rawValue, formatDetectorName(found[0].format));
            setLoading(false);
            return;
          }
        } catch {}
      }

      // Pass 2: Direct ZXing decode
      const zxing = createConfiguredZxingReader(currentFilter);
      try {
        const direct = await zxing.decodeFromImageUrl(imageSrc);
        handleScanSuccess(
          direct.getText(),
          formatDetectorName(direct.getBarcodeFormat?.()),
        );
        setLoading(false);
        return;
      } catch {}

      // Pass 3: Upscaled + Quiet-Zone + Contrast + Horizontal Sharpen + 90deg Rotation + Invert
      const syncReader = createSyncMultiFormatReader(currentFilter);
      const canvas = document.createElement("canvas");
      const scale =
        img.naturalWidth < 700
          ? 2
          : Math.min(1, 1600 / Math.max(1, img.naturalWidth));
      const drawW = Math.max(1, Math.round(img.naturalWidth * scale));
      const drawH = Math.max(1, Math.round(img.naturalHeight * scale));
      const pad = 28;
      canvas.width = drawW + pad * 2;
      canvas.height = drawH + pad * 2;
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      if (ctx) {
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, pad, pad, drawW, drawH);

        const cleanMatch = decodeCanvasSync(canvas, syncReader);
        if (cleanMatch) {
          handleScanSuccess(cleanMatch.text, cleanMatch.formatLabel);
          setLoading(false);
          return;
        }

        applyAdaptiveContrast(canvas, ctx);
        const contrastMatch = decodeCanvasSync(canvas, syncReader);
        if (contrastMatch) {
          handleScanSuccess(contrastMatch.text, contrastMatch.formatLabel);
          setLoading(false);
          return;
        }

        if (currentFilter !== "qr_only") {
          applyHorizontalSharpen(canvas, ctx);
          const sharpMatch = decodeCanvasSync(canvas, syncReader);
          if (sharpMatch) {
            handleScanSuccess(sharpMatch.text, sharpMatch.formatLabel);
            setLoading(false);
            return;
          }
        }

        // 90° rotated canvas
        const rotCanvas = document.createElement("canvas");
        rotCanvas.width = canvas.height;
        rotCanvas.height = canvas.width;
        const rotCtx = rotCanvas.getContext("2d", { willReadFrequently: true });
        if (rotCtx) {
          rotCtx.fillStyle = "#ffffff";
          rotCtx.fillRect(0, 0, rotCanvas.width, rotCanvas.height);
          rotCtx.translate(rotCanvas.width / 2, rotCanvas.height / 2);
          rotCtx.rotate(Math.PI / 2);
          rotCtx.drawImage(canvas, -canvas.width / 2, -canvas.height / 2);
          const rotMatch = decodeCanvasSync(rotCanvas, syncReader);
          if (rotMatch) {
            handleScanSuccess(rotMatch.text, rotMatch.formatLabel);
            setLoading(false);
            return;
          }
        }

        // Inverted polarity retry
        applyInvertCanvas(canvas, ctx);
        const invertedMatch = decodeCanvasSync(canvas, syncReader);
        if (invertedMatch) {
          handleScanSuccess(invertedMatch.text, invertedMatch.formatLabel);
          setLoading(false);
          return;
        }
      }

      setError("لم يتم العثور على باركود واضح في الصورة. تأكد من الإضاءة وحاول مرة أخرى.");
      playError();
      setLoading(false);
    } catch {
      setError("حدث خطأ أثناء معالجة الصورة.");
      playError();
      setLoading(false);
    }
  };

  if (!isOpen) return null;

  const viewfinderClass =
    activeFormatFilter === "1d_only"
      ? "w-[88%] max-w-[380px] aspect-[2.2/1] max-h-full"
      : activeFormatFilter === "qr_only"
        ? "w-[68%] max-w-[260px] aspect-square max-h-full"
        : "w-[80%] max-w-[310px] aspect-[4/3] max-h-full";

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="ماسح الباركود الخطي والعادي"
      dir="rtl"
      className={`fixed inset-0 w-full h-[100dvh] max-h-[100dvh] z-[9999] flex flex-col justify-between overflow-hidden scanner-portal ${
        usingNativeOverlay ? "bg-transparent" : "bg-black"
      }`}
    >
      {/* Background Camera Stream & Tap-to-Focus Layer */}
      <div
        onClick={handleTapToFocus}
        className="absolute inset-0 z-0 overflow-hidden cursor-crosshair"
      >
        {!usingNativeOverlay && (
          <video
            ref={videoRef}
            poster="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7"
            controls={false}
            disablePictureInPicture
            style={
              zoomRange.isDigital && zoomRange.value > 1
                ? {
                    transform: `scale(${zoomRange.value})`,
                    transformOrigin: "center center",
                  }
                : undefined
            }
            className={`w-full h-full object-cover transition-all duration-150 ${
              videoReady ? "opacity-100" : "opacity-0"
            }`}
            autoPlay
            playsInline
            muted
            onLoadedMetadata={(e) => {
              const v = e.currentTarget;
              if (v.paused) {
                v.play().catch(() => {});
              }
              if (v.videoWidth > 0) {
                setVideoReady(true);
              }
            }}
            onPlaying={(e) => {
              if (e.currentTarget.videoWidth > 0) {
                setVideoReady(true);
              }
            }}
            onCanPlay={(e) => {
              const v = e.currentTarget;
              if (v.paused) {
                v.play().catch(() => {});
              }
              if (v.readyState >= 2 && v.videoWidth > 0) {
                setVideoReady(true);
              }
            }}
          />
        )}

        {/* Tap-to-Focus Indicator */}
        {focusRing && (
          <div
            key={focusRing.key}
            style={{ left: focusRing.x - 28, top: focusRing.y - 28 }}
            className="absolute z-30 w-14 h-14 rounded-full border-2 border-amber-400 flex items-center justify-center pointer-events-none animate-ping"
          >
            <Focus size={18} className="text-amber-400" />
          </div>
        )}
      </div>

      {/* Row 1: Top Header Bar (Pinned Top) */}
      <div className="relative z-20 shrink-0 w-full px-3.5 pt-[calc(0.85rem+env(safe-area-inset-top))] pb-3 flex justify-between items-start gap-2 pointer-events-none bg-gradient-to-b from-black/75 via-black/35 to-transparent">
        <div className="flex flex-wrap items-center gap-2 pointer-events-auto">
          <div className="min-h-[44px] bg-black/60 backdrop-blur-md px-3.5 py-2 rounded-xl border border-white/15 flex items-center gap-2 text-white">
            <ScanLine className="text-amber-400 shrink-0" size={18} />
            <span className="text-xs font-bold whitespace-nowrap">
              {activeFormatFilter === "1d_only"
                ? "قارئ الباركود الخطي"
                : activeFormatFilter === "qr_only"
                  ? "قارئ الباركود العادي"
                  : "ماسح الباركود الذكي"}
            </span>
          </div>

          {allowContinuous && (
            <button
              type="button"
              onClick={() => {
                playClick();
                const next = !continuousMode;
                setContinuousMode(next);
                continuousModeRef.current = next;
                if (next) {
                  scanCompletedRef.current = false;
                  lastScannedRef.current = { code: "", ts: 0 };
                }
                if (isNative && next && usingNativeOverlay) {
                  void switchNativeToWebContinuous();
                }
              }}
              className={`min-h-[44px] px-3.5 py-2 rounded-xl border text-xs font-black transition backdrop-blur-md flex items-center gap-1.5 whitespace-nowrap ${
                continuousMode
                  ? "bg-emerald-600/90 border-emerald-400 text-white"
                  : "bg-black/60 border-white/15 text-white/90 hover:bg-white/15"
              }`}
              title="إبقاء الكاميرا مفتوحة لمسح أكثر من صنف"
            >
              <span>{continuousMode ? "مسح متتابع" : "مسح فردي"}</span>
              {continuousMode && scanCount > 0 && (
                <span className="text-[11px] font-black tabular-nums text-emerald-100">
                  · {scanCount}
                </span>
              )}
            </button>
          )}
        </div>

        <div className="flex items-center gap-2 pointer-events-auto shrink-0">
          {!usingNativeOverlay && cameras.length > 1 && (
            <button
              type="button"
              onClick={handleSwitchCamera}
              className="min-w-[44px] min-h-[44px] px-2.5 flex items-center justify-center gap-1 bg-black/60 backdrop-blur-md border border-white/15 rounded-xl text-white hover:bg-white/15 transition text-xs font-bold tabular-nums"
              title="تبديل الكاميرا"
              aria-label="تبديل الكاميرا"
            >
              <SwitchCamera size={20} />
              <span className="hidden sm:inline">
                {activeCameraIdx + 1}/{cameras.length}
              </span>
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              playClick();
              fileInputRef.current?.click();
            }}
            className="w-11 h-11 flex items-center justify-center bg-black/60 backdrop-blur-md border border-white/15 rounded-xl text-white hover:bg-white/15 transition"
            title="اختر صورة باركود"
            aria-label="اختر صورة باركود"
          >
            <ImageIcon size={20} />
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={handleFileUpload}
            />
          </button>

          {(usingNativeOverlay || torchSupported || isMobile) && (
            <button
              type="button"
              onClick={toggleTorch}
              className={`w-11 h-11 flex items-center justify-center backdrop-blur-md border rounded-xl transition ${
                torchOn
                  ? "bg-amber-500 border-amber-400 text-black"
                  : "bg-black/60 border-white/15 text-white hover:bg-white/15"
              }`}
              title={torchOn ? "إيقاف الكشاف" : "تشغيل الكشاف"}
              aria-label={torchOn ? "إيقاف الكشاف" : "تشغيل الكشاف"}
            >
              {torchOn ? <Zap size={20} /> : <ZapOff size={20} />}
            </button>
          )}

          <button
            type="button"
            onClick={handleClose}
            className="w-11 h-11 flex items-center justify-center bg-red-600/90 backdrop-blur-md border border-red-400/70 rounded-xl text-white hover:bg-red-600 transition"
            title="إغلاق"
            aria-label="إغلاق الماسح"
          >
            <X size={20} />
          </button>
        </div>
      </div>

      {/* Row 2: Unobstructed Center Viewfinder Stage */}
      <div className="relative z-10 flex-1 min-h-0 w-full flex items-center justify-center px-4 py-2 pointer-events-none">
        {!error && (
          <div className={`${viewfinderClass} relative transition-all duration-200`}>
            <div className="absolute top-0 left-0 w-10 h-10 border-t-4 border-l-4 border-amber-500 rounded-tl-2xl" />
            <div className="absolute top-0 right-0 w-10 h-10 border-t-4 border-r-4 border-amber-500 rounded-tr-2xl" />
            <div className="absolute bottom-0 left-0 w-10 h-10 border-b-4 border-l-4 border-amber-500 rounded-bl-2xl" />
            <div className="absolute bottom-0 right-0 w-10 h-10 border-b-4 border-r-4 border-amber-500 rounded-br-2xl" />

            {/* Center alignment hairline for linear barcodes */}
            {activeFormatFilter !== "qr_only" && !loading && (
              <div className="absolute inset-x-6 top-1/2 -translate-y-1/2 h-px bg-amber-400/50" />
            )}

            {!loading && (
              <div className="absolute left-4 right-4 h-0.5 bg-red-500 shadow-[0_0_16px_rgba(239,68,68,0.85)] animate-[slide-down-infinite_2s_linear_infinite] opacity-85 top-1/2" />
            )}

            {lastScanToast && continuousMode && (
              <div
                className={`absolute bottom-2.5 left-1/2 -translate-x-1/2 max-w-[92%] truncate whitespace-nowrap text-white px-3.5 py-1.5 rounded-xl text-xs font-black border animate-fade-in tabular-nums ${
                  lastScanToast.status === "error"
                    ? "bg-red-600/95 border-red-300/60"
                    : lastScanToast.status === "duplicate"
                      ? "bg-amber-600/95 border-amber-300/60"
                      : "bg-emerald-600/95 border-emerald-300/60"
                }`}
              >
                {lastScanToast.status === "ok" || !lastScanToast.status
                  ? `تم الالتقاط #${scanCount}${lastScanToast.formatLabel ? ` · ${lastScanToast.formatLabel}` : ""}${lastScanToast.message ? ` · ${lastScanToast.message}` : ` · ${lastScanToast.code}`}`
                  : `${lastScanToast.message || "تعذر إضافة الباركود"} · ${lastScanToast.code}`}
              </div>
            )}
          </div>
        )}

        {/* Loading Indicator */}
        {loading && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3">
            <div className="w-11 h-11 border-4 border-white/30 border-t-amber-500 rounded-full animate-spin" />
            <p className="text-white font-bold text-sm bg-black/65 px-4 py-2 rounded-xl backdrop-blur-sm border border-white/15">
              جاري تشغيل الكاميرا...
            </p>
          </div>
        )}
      </div>

      {/* Row 3: Thumb-Zone Bottom Controls Dock (Pinned Bottom) */}
      {!error && (
        <div className="relative z-20 shrink-0 mt-auto w-full px-4 pt-3 pb-[calc(0.9rem+env(safe-area-inset-bottom))] bg-gradient-to-t from-black/85 via-black/50 to-transparent flex justify-center pointer-events-none">
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm flex flex-col items-center gap-2 pointer-events-auto"
          >
            {/* Format Mode Selector (1D Linear vs Standard QR vs All) */}
            <div className="w-full grid grid-cols-3 gap-1 p-1 bg-black/70 backdrop-blur-md rounded-xl border border-white/15">
              {FORMAT_MODES.map((m) => {
                const Icon = m.icon;
                const active = activeFormatFilter === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => handleSelectFormatMode(m.id)}
                    className={`min-h-[40px] px-2 py-1.5 rounded-lg text-xs font-black flex items-center justify-center gap-1.5 transition whitespace-nowrap ${
                      active
                        ? "bg-amber-500 text-black"
                        : "text-white/85 hover:text-white hover:bg-white/10"
                    }`}
                  >
                    <Icon size={14} className="shrink-0" />
                    <span>{m.label}</span>
                  </button>
                );
              })}
            </div>

            {/* Zoom Bar (Hardware OR Digital ROI Fallback) */}
            {!usingNativeOverlay && zoomRange.max > zoomRange.min && (
              <div className="w-full flex items-center gap-2 bg-black/70 backdrop-blur-md px-3 py-1.5 rounded-xl border border-white/15 min-h-[44px]">
                <ZoomIn size={16} className="text-amber-400 shrink-0" />
                <input
                  type="range"
                  min={zoomRange.min}
                  max={zoomRange.max}
                  step={zoomRange.step}
                  value={zoomRange.value}
                  onChange={(e) => void handleZoomChange(Number(e.target.value))}
                  className="w-full accent-amber-500 cursor-pointer"
                  aria-label="تكبير الكاميرا"
                />
                {zoomRange.max >= 2 && (
                  <button
                    type="button"
                    onClick={() =>
                      void handleZoomChange(
                        zoomRange.value >= 1.8 ? zoomRange.min : Math.min(zoomRange.max, 2.0),
                      )
                    }
                    className="min-h-[32px] px-2.5 py-1 text-[11px] font-black text-amber-300 bg-white/10 hover:bg-white/20 rounded-lg shrink-0 tabular-nums"
                    title="تقريب سريع للملصقات الصغيرة"
                  >
                    {zoomRange.value >= 1.8 ? "1x" : "2x"}
                  </button>
                )}
                <span className="text-[11px] font-bold text-white/85 min-w-[36px] text-center tabular-nums">
                  {zoomRange.value.toFixed(1)}x
                </span>
              </div>
            )}

            {/* Manual Entry Input */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (manualCode.trim()) {
                  handleScanSuccess(manualCode.trim(), "يدوي");
                }
              }}
              className="w-full flex items-center gap-1.5 bg-black/70 backdrop-blur-md p-1.5 rounded-xl border border-white/15"
            >
              <div className="flex items-center pr-2 text-slate-300 shrink-0">
                <Keyboard size={16} />
              </div>
              <input
                type="text"
                placeholder="إدخال يدوي أو قراءة سريعة..."
                value={manualCode}
                onChange={(e) => setManualCode(e.target.value)}
                className="flex-1 min-h-[38px] bg-transparent text-white placeholder-slate-400 text-xs px-2 py-1.5 outline-none text-center font-mono"
                dir="ltr"
              />
              <button
                type="submit"
                disabled={!manualCode.trim()}
                className="min-h-[38px] px-3.5 py-1.5 bg-amber-500 hover:bg-amber-600 disabled:opacity-40 text-black text-xs font-black rounded-lg transition whitespace-nowrap shrink-0"
              >
                بحث
              </button>
            </form>

            <p className="text-white/80 text-[11px] font-medium text-center">
              {activeFormatFilter === "1d_only"
                ? "ضع الخطوط العمودية للباركود الخطي داخل الإطار · اضغط للتركيز"
                : activeFormatFilter === "qr_only"
                  ? "ضع مربع الباركود العادي (QR) داخل الإطار · اضغط للتركيز"
                  : "وجّه الكاميرا نحو الباركود الخطي أو العادي · اضغط على الشاشة للتركيز"}
            </p>
          </div>
        </div>
      )}

      {/* Error / Camera Unavailable Fullscreen Overlay */}
      {error && (
        <div
          onClick={(e) => e.stopPropagation()}
          className="absolute inset-0 z-40 flex flex-col items-center justify-center bg-slate-900/95 p-6 text-center animate-fade-in overflow-y-auto cursor-default"
        >
          <AlertCircle className="text-amber-500 mb-3" size={50} />
          <h3 className="text-lg font-black text-white mb-2">
            تعذر تشغيل الكاميرا
          </h3>
          <p className="text-slate-300 mb-5 max-w-sm text-sm leading-relaxed">
            {error}
          </p>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (manualCode.trim()) {
                handleScanSuccess(manualCode.trim(), "يدوي");
              }
            }}
            className="w-full max-w-xs mb-5 flex flex-col gap-2"
          >
            <div className="flex gap-2">
              <input
                type="text"
                placeholder="أدخل رقم الباركود / الطلب..."
                value={manualCode}
                onChange={(e) => setManualCode(e.target.value)}
                className="flex-1 min-h-[44px] bg-slate-800 border border-slate-700 text-white rounded-xl px-3 py-2 text-sm focus:outline-none focus:border-amber-500 text-center font-mono"
                dir="ltr"
                autoFocus
              />
              <button
                type="submit"
                disabled={!manualCode.trim()}
                className="min-h-[44px] px-4 py-2 bg-amber-600 hover:bg-amber-700 disabled:opacity-50 text-white text-sm font-bold rounded-xl transition whitespace-nowrap"
              >
                تأكيد
              </button>
            </div>
          </form>

          <div className="flex flex-wrap gap-2.5 justify-center max-w-xs">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="min-h-[44px] px-4 py-2 bg-slate-800 hover:bg-slate-700 border border-slate-700 text-amber-400 rounded-xl text-xs font-bold transition flex items-center gap-2"
            >
              <ImageIcon size={16} /> رفع صورة الباركود
            </button>
            <button
              type="button"
              onClick={() => {
                setError("");
                startScanner();
              }}
              className="min-h-[44px] px-4 py-2 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-xs font-bold transition flex items-center gap-2"
            >
              <RefreshCw size={16} /> إعادة المحاولة
            </button>
            <button
              type="button"
              onClick={handleClose}
              className="min-h-[44px] px-4 py-2 bg-slate-700 hover:bg-slate-600 text-white rounded-xl text-xs font-bold transition"
            >
              إغلاق
            </button>
          </div>
        </div>
      )}
    </div>,
    document.body,
  );
};

export default QRScannerModal;
