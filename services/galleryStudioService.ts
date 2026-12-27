import QRCode from "qrcode";
import JsBarcode from "jsbarcode";
import { Capacitor } from "@capacitor/core";
import { Filesystem, Directory } from "@capacitor/filesystem";
import { Share } from "@capacitor/share";
import {
  AppSettings,
  Customer,
  GalleryBackdropTheme,
  GalleryBgEngine,
  GalleryFilterPreset,
  GalleryItem,
  GalleryStudioOptions,
  Order,
  SalesRecord,
} from "../types";
import { generateTintedLogoDataUrl } from "./logoMaskService";
import { resolveLinearBarcodePayload } from "./printStylesHelper";
import {
  getIpcRenderer,
  getNativeBackgroundNotificationsPlugin,
  getNativeIosBridgePlugin,
  isElectron,
} from "./platformService";
import {
  getWhatsAppEnvironment,
  normalizeWhatsAppPhone,
  openWhatsAppChat,
} from "./whatsappService";
export { normalizeWhatsAppPhone };
import {
  AiCutoutProgressInfo,
  AiMaskResult,
  getAiForegroundProbabilityMask,
} from "./aiCutoutService";
import { loadDefaultGalleryBackdropPref } from "./galleryBackdropService";

export const DEFAULT_GALLERY_BACKDROP_PRIMARY = "./assets/aistudio/1024__55_cc0518bd.png";
export const DEFAULT_GALLERY_BACKDROP_FALLBACK = "/assets/aistudio/1024__55_cc0518bd.png";
export const DEFAULT_BARCODE_QR_URL = "https://maps.app.goo.gl/9yCx9W8xrk3FXAXX7";
const RECENT_WA_CALLS_KEY = "andrew_gallery_recent_calls_v1";

export const DEFAULT_GALLERY_STUDIO_OPTIONS: GalleryStudioOptions = {
  preset: "auto",
  removeBackground: true,
  bgSensitivity: 38,
  bgRemovalMode: "smart",
  bgEngine: "ai_fast",
  removeInteriorHoles: true,
  edgeTrim: 0,
  edgeFeather: 1,
  defringeStrength: 86,
  dropShadow: 44,
  subjectPop: 60,
  subjectRimLight: 0,
  subjectRimColor: "studio_white",
  showCutoutMask: false,
  extraBgColors: [],
  protectPoints: [],
  backdropTheme: "ivory",
  customBackdropColor: undefined,
  backdropGraphicColor: "original",
  backdropOpacity: 0.68,
  vignette: 12,
  aspectRatio: "auto",
  subjectScale: 100,
  subjectOffsetX: 0,
  subjectOffsetY: 0,
  erasePaths: [],
  restorePaths: [],
  brightness: 6,
  contrast: 12,
  saturation: 14,
  sharpness: 28,
  warmth: 0,
  showBarcode: true,
  barcodeFormat: "qr",
  showLogo: true,
  logoColor: "black",
  showShopName: false,
  exportFormat: "png",
};

export const getDefaultStudioOptionsWithSavedPref = (
  overrides?: Partial<GalleryStudioOptions>
): GalleryStudioOptions => {
  const pref = loadDefaultGalleryBackdropPref();
  return {
    ...DEFAULT_GALLERY_STUDIO_OPTIONS,
    ...(pref
      ? {
          ...(pref.backdropTheme ? { backdropTheme: pref.backdropTheme } : {}),
          ...(pref.customBackdropColor !== undefined
            ? { customBackdropColor: pref.customBackdropColor }
            : {}),
          ...(pref.backdropGraphicColor !== undefined
            ? { backdropGraphicColor: pref.backdropGraphicColor }
            : {}),
          ...(pref.logoColor !== undefined ? { logoColor: pref.logoColor } : {}),
          ...(typeof pref.backdropOpacity === "number"
            ? { backdropOpacity: pref.backdropOpacity }
            : {}),
          ...(typeof pref.vignette === "number" ? { vignette: pref.vignette } : {}),
          ...(pref.customBackdropImage
            ? {
                customBackdropImage: pref.customBackdropImage,
                savedBackdropId: pref.savedBackdropId,
              }
            : {}),
        }
      : {}),
    ...(overrides || {}),
  };
};

export interface WhatsAppRecipientEntry {
  id: string;
  name: string;
  phone: string;
  normalizedPhone: string;
  source: "database" | "call_log" | "contacts" | "manual";
  meta?: string;
  timestamp?: number;
}

export interface StudioSubjectLayout {
  outW: number;
  outH: number;
  subX: number;
  subY: number;
  subDrawW: number;
  subDrawH: number;
  origW: number;
  origH: number;
}

export interface StudioPreparedSubject {
  cutoutDataUrl: string;
  cutoutW: number;
  cutoutH: number;
  origW: number;
  origH: number;
  outW: number;
  outH: number;
  cropNorm: { x: number; y: number; w: number; h: number };
  subjectLayout: StudioSubjectLayout;
  engineUsed?: GalleryBgEngine;
  usedFallback?: boolean;
  deviceUsed?: "gpu" | "cpu";
}

export const isValidGalleryImageSrc = (src?: string | null): src is string =>
  Boolean(src && src.trim() && !src.includes("[STRIPPED_FOR_DATA_SAVER]"));

export const resolveGalleryItemImage = (
  item?: Pick<GalleryItem, "processedImage" | "originalImage"> | null
): string => {
  if (!item) return "";
  if (isValidGalleryImageSrc(item.processedImage)) return item.processedImage;
  if (isValidGalleryImageSrc(item.originalImage)) return item.originalImage;
  return "";
};

export interface GalleryResolvedSlide {
  id: string;
  itemId: string;
  subImageId: string | null;
  isPrimary: boolean;
  title: string;
  originalImage: string;
  processedImage: string;
  displayImage: string;
  studioOptions?: GalleryStudioOptions;
  createdAt: string;
}

export const getGalleryItemImages = (item: GalleryItem): GalleryResolvedSlide[] => {
  const slides: GalleryResolvedSlide[] = [];
  const primaryDisplay = resolveGalleryItemImage(item);
  if (primaryDisplay) {
    slides.push({
      id: `${item.id}_primary`,
      itemId: item.id,
      subImageId: null,
      isPrimary: true,
      title: item.title || "عمل تفصيل",
      originalImage: isValidGalleryImageSrc(item.originalImage)
        ? item.originalImage
        : primaryDisplay,
      processedImage: isValidGalleryImageSrc(item.processedImage)
        ? item.processedImage
        : primaryDisplay,
      displayImage: primaryDisplay,
      studioOptions: item.studioOptions,
      createdAt: item.createdAt,
    });
  }
  if (Array.isArray(item.extraImages)) {
    for (let i = 0; i < item.extraImages.length; i++) {
      const sub = item.extraImages[i];
      if (!sub) continue;
      const disp = resolveGalleryItemImage(sub);
      if (!disp) continue;
      slides.push({
        id: `${item.id}_${sub.id}`,
        itemId: item.id,
        subImageId: sub.id,
        isPrimary: false,
        title: `${item.title || "عمل تفصيل"} (${i + 2})`,
        originalImage: isValidGalleryImageSrc(sub.originalImage)
          ? sub.originalImage
          : disp,
        processedImage: isValidGalleryImageSrc(sub.processedImage)
          ? sub.processedImage
          : disp,
        displayImage: disp,
        studioOptions: sub.studioOptions || item.studioOptions,
        createdAt: sub.createdAt || item.createdAt,
      });
    }
  }
  return slides;
};

export const getGalleryItemImageCount = (item: GalleryItem): number => {
  const primaryValid = resolveGalleryItemImage(item) ? 1 : 0;
  const extrasCount = Array.isArray(item.extraImages)
    ? item.extraImages.filter((sub) => Boolean(sub && resolveGalleryItemImage(sub))).length
    : 0;
  return primaryValid + extrasCount;
};

const clampByte = (v: number): number => (v < 0 ? 0 : v > 255 ? 255 : v);
const clamp = (v: number, min: number, max: number): number =>
  v < min ? min : v > max ? max : v;
const smoothstep = (e0: number, e1: number, x: number): number => {
  const t = clamp((x - e0) / Math.max(1e-5, e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
};

// Precomputed sRGB -> Linear LUT for fast CIELAB conversion
const SRGB_TO_LINEAR = new Float32Array(256);
for (let i = 0; i < 256; i++) {
  const c = i / 255;
  SRGB_TO_LINEAR[i] = c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

const LAB_CBRT_LUT_SIZE = 4096;
const LAB_F_LUT = new Float32Array(LAB_CBRT_LUT_SIZE + 1);
for (let i = 0; i <= LAB_CBRT_LUT_SIZE; i++) {
  const t = (i / LAB_CBRT_LUT_SIZE) * 1.1;
  LAB_F_LUT[i] = t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116;
}

const labF = (t: number): number => {
  if (t <= 0) return 16 / 116;
  if (t >= 1.1) return Math.cbrt(t);
  return LAB_F_LUT[Math.round((t / 1.1) * LAB_CBRT_LUT_SIZE)];
};

const rgbToLab = (r: number, g: number, b: number): [number, number, number] => {
  const lr = SRGB_TO_LINEAR[clampByte(Math.round(r))];
  const lg = SRGB_TO_LINEAR[clampByte(Math.round(g))];
  const lb = SRGB_TO_LINEAR[clampByte(Math.round(b))];
  // D65 reference white
  const x = (0.4124564 * lr + 0.3575761 * lg + 0.1804375 * lb) / 0.95047;
  const y = 0.2126729 * lr + 0.7151522 * lg + 0.072175 * lb;
  const z = (0.0193339 * lr + 0.119192 * lg + 0.9503041 * lb) / 1.08883;
  const fx = labF(x);
  const fy = labF(y);
  const fz = labF(z);
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
};

const loadImageElement = (src: string): Promise<HTMLImageElement> =>
  new Promise((resolve, reject) => {
    const img = new Image();
    if (!src.startsWith("data:") && !src.startsWith("blob:")) {
      img.crossOrigin = "anonymous";
    }
    img.onload = () => resolve(img);
    img.onerror = (err) => reject(err);
    img.src = src;
  });

const imageCache = new Map<string, HTMLImageElement>();
const loadCachedImage = async (src: string): Promise<HTMLImageElement> => {
  const existing = imageCache.get(src);
  if (existing && existing.naturalWidth > 0) return existing;
  const img = await loadImageElement(src);
  if (imageCache.size > 24) {
    const first = imageCache.keys().next().value;
    if (first) imageCache.delete(first);
  }
  imageCache.set(src, img);
  return img;
};

let cachedBuiltinBackdrop: HTMLImageElement | null | undefined = undefined;
const loadAttachedBackdropImage = async (): Promise<HTMLImageElement | null> => {
  if (cachedBuiltinBackdrop !== undefined) return cachedBuiltinBackdrop;
  const candidates = [
    DEFAULT_GALLERY_BACKDROP_PRIMARY,
    DEFAULT_GALLERY_BACKDROP_FALLBACK,
    typeof window !== "undefined"
      ? `${window.location.origin}${DEFAULT_GALLERY_BACKDROP_FALLBACK}`
      : "",
  ].filter(Boolean);
  for (const url of candidates) {
    try {
      const img = await loadImageElement(url);
      if (img.naturalWidth > 0 && img.naturalHeight > 0) {
        cachedBuiltinBackdrop = img;
        return img;
      }
    } catch {}
  }
  cachedBuiltinBackdrop = null;
  return null;
};

// =====================================================================
// 1. MULTI-STAGE PERCEPTUAL CIELAB + GEODESIC + DUAL-MODEL SEGMENTATION
// =====================================================================

interface LabCluster {
  l: number;
  a: number;
  b: number;
  weight: number;
}

const clusterLabSamples = (
  samples: Array<{ l: number; a: number; b: number; weight: number }>,
  maxClusters: number,
  mergeThreshold = 13
): LabCluster[] => {
  if (samples.length === 0) return [];
  const buckets = new Map<
    string,
    { sumL: number; sumA: number; sumB: number; weight: number }
  >();

  for (const s of samples) {
    const ql = Math.round(s.l / 9);
    const qa = Math.round((s.a + 128) / 10);
    const qb = Math.round((s.b + 128) / 10);
    const key = `${ql}_${qa}_${qb}`;
    const entry = buckets.get(key) || { sumL: 0, sumA: 0, sumB: 0, weight: 0 };
    entry.sumL += s.l * s.weight;
    entry.sumA += s.a * s.weight;
    entry.sumB += s.b * s.weight;
    entry.weight += s.weight;
    buckets.set(key, entry);
  }

  const sorted = Array.from(buckets.values())
    .sort((x, y) => y.weight - x.weight)
    .map((b) => ({
      l: b.sumL / b.weight,
      a: b.sumA / b.weight,
      b: b.sumB / b.weight,
      weight: b.weight,
    }));

  const merged: LabCluster[] = [];
  for (const cand of sorted) {
    let absorbed = false;
    for (const c of merged) {
      const d = Math.hypot((cand.l - c.l) * 0.72, cand.a - c.a, cand.b - c.b);
      if (d <= mergeThreshold) {
        const totalW = c.weight + cand.weight;
        c.l = (c.l * c.weight + cand.l * cand.weight) / totalW;
        c.a = (c.a * c.weight + cand.a * cand.weight) / totalW;
        c.b = (c.b * c.weight + cand.b * cand.weight) / totalW;
        c.weight = totalW;
        absorbed = true;
        break;
      }
    }
    if (!absorbed) {
      merged.push({ ...cand });
      if (merged.length >= maxClusters) break;
    }
  }
  return merged;
};

// Anisotropic Lab distance tolerant to cast shadows on neutral/colored walls
const minLabClusterDist = (
  l: number,
  a: number,
  b: number,
  clusters: LabCluster[]
): number => {
  let best = 9999;
  for (let i = 0; i < clusters.length; i++) {
    const c = clusters[i];
    const dL = l - c.l;
    const da = a - c.a;
    const db = b - c.b;
    const chromaDiff = Math.hypot(da, db);
    // When chroma matches closely, allow wider L variance (handles wall shadows!)
    const lWeight = chromaDiff < 6 ? 0.45 : 0.72;
    const cWeight = 1.25;
    const d = Math.sqrt(lWeight * dL * dL + cWeight * (da * da + db * db));
    if (d < best) best = d;
  }
  return best;
};

const isSkinToneLab = (l: number, a: number, b: number): boolean =>
  l >= 24 && l <= 89 && a >= 4 && a <= 34 && b >= 5 && b <= 38;

interface SegmentationOutput {
  alphaCanvas: HTMLCanvasElement;
  cropX: number;
  cropY: number;
  cropW: number;
  cropH: number;
  workW: number;
  workH: number;
  workCanvas: HTMLCanvasElement;
  engineUsed: GalleryBgEngine;
  usedFallback: boolean;
  deviceUsed?: "gpu" | "cpu";
}

// Fast O(W*H) separable box mean filter used by Guided Alpha Matting
const boxMean2D = (
  src: Float32Array,
  w: number,
  h: number,
  r: number
): Float32Array => {
  const horiz = new Float32Array(w * h);
  const out = new Float32Array(w * h);
  if (r <= 0) {
    out.set(src);
    return out;
  }

  for (let y = 0; y < h; y++) {
    const rowOff = y * w;
    let sum = 0;
    let count = 0;
    for (let x = 0; x <= Math.min(w - 1, r); x++) {
      sum += src[rowOff + x];
      count++;
    }
    for (let x = 0; x < w; x++) {
      horiz[rowOff + x] = sum / count;
      const addIdx = x + r + 1;
      const remIdx = x - r;
      if (addIdx < w) {
        sum += src[rowOff + addIdx];
        count++;
      }
      if (remIdx >= 0) {
        sum -= src[rowOff + remIdx];
        count--;
      }
    }
  }

  for (let x = 0; x < w; x++) {
    let sum = 0;
    let count = 0;
    for (let y = 0; y <= Math.min(h - 1, r); y++) {
      sum += horiz[y * w + x];
      count++;
    }
    for (let y = 0; y < h; y++) {
      out[y * w + x] = sum / count;
      const addY = y + r + 1;
      const remY = y - r;
      if (addY < h) {
        sum += horiz[addY * w + x];
        count++;
      }
      if (remY >= 0) {
        sum -= horiz[remY * w + x];
        count--;
      }
    }
  }
  return out;
};

/**
 * He et al. Fast Guided Filter: snaps a coarse or soft neural probability mask
 * directly onto high-resolution photographic edges (hair, collars, buttons, lace).
 */
const guidedFilterAlpha = (
  guideLuma01: Float32Array,
  alpha01: Float32Array,
  w: number,
  h: number,
  radius: number,
  eps: number
): Float32Array => {
  const n = w * h;
  const prodIp = new Float32Array(n);
  const prodII = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const g = guideLuma01[i];
    prodIp[i] = g * alpha01[i];
    prodII[i] = g * g;
  }

  const meanI = boxMean2D(guideLuma01, w, h, radius);
  const meanP = boxMean2D(alpha01, w, h, radius);
  const meanIp = boxMean2D(prodIp, w, h, radius);
  const meanII = boxMean2D(prodII, w, h, radius);

  const a = new Float32Array(n);
  const b = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const covIp = meanIp[i] - meanI[i] * meanP[i];
    const varI = Math.max(0, meanII[i] - meanI[i] * meanI[i]);
    const ai = covIp / (varI + eps);
    a[i] = ai;
    b[i] = meanP[i] - ai * meanI[i];
  }

  const meanA = boxMean2D(a, w, h, radius);
  const meanB = boxMean2D(b, w, h, radius);

  const q = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    q[i] = clamp(meanA[i] * guideLuma01[i] + meanB[i], 0, 1);
  }
  return q;
};

/**
 * Continuous anti-aliased alpha choke (positive) or expand (negative)
 * without destroying sub-pixel edge smoothness.
 */
const applySoftAlphaTrim = (
  alpha01: Float32Array<ArrayBuffer>,
  protectMask: Uint8Array,
  w: number,
  h: number,
  trimSteps: number
): Float32Array<ArrayBuffer> => {
  const steps = Math.round(clamp(trimSteps, -4, 10));
  if (steps === 0) return alpha01;

  const isErode = steps > 0;
  const count = Math.abs(steps);
  let cur: Float32Array<ArrayBuffer> = new Float32Array(alpha01);
  let next: Float32Array<ArrayBuffer> = new Float32Array(w * h);

  for (let s = 0; s < count; s++) {
    next.set(cur);
    for (let y = 1; y < h - 1; y++) {
      const row = y * w;
      for (let x = 1; x < w - 1; x++) {
        const p = row + x;
        if (isErode && protectMask[p]) continue;
        const c = cur[p];
        if (isErode) {
          if (c <= 0.002) continue;
          const m = Math.min(cur[p - 1], cur[p + 1], cur[p - w], cur[p + w]);
          if (m < c) {
            // Soft 75% choke keeps sub-pixel anti-aliasing instead of stair-stepping
            next[p] = c * 0.25 + m * 0.75;
          }
        } else {
          if (c >= 0.998) continue;
          const m = Math.max(cur[p - 1], cur[p + 1], cur[p - w], cur[p + w]);
          if (m > c) {
            next[p] = c * 0.25 + m * 0.75;
          }
        }
      }
    }
    const tmp = cur;
    cur = next;
    next = tmp;
  }
  return cur;
};

const sampleAiMaskBilinear = (
  aiRes: AiMaskResult,
  dstW: number,
  dstH: number
): Float32Array => {
  const { width: srcW, height: srcH, alpha } = aiRes;
  const out = new Float32Array(dstW * dstH);
  const scaleX = srcW / Math.max(1, dstW);
  const scaleY = srcH / Math.max(1, dstH);

  for (let y = 0; y < dstH; y++) {
    const sy = Math.min(srcH - 1, Math.max(0, y * scaleY));
    const y0 = Math.floor(sy);
    const y1 = Math.min(srcH - 1, y0 + 1);
    const dy = sy - y0;
    const row0 = y0 * srcW;
    const row1 = y1 * srcW;

    for (let x = 0; x < dstW; x++) {
      const sx = Math.min(srcW - 1, Math.max(0, x * scaleX));
      const x0 = Math.floor(sx);
      const x1 = Math.min(srcW - 1, x0 + 1);
      const dx = sx - x0;

      const v00 = alpha[row0 + x0];
      const v10 = alpha[row0 + x1];
      const v01 = alpha[row1 + x0];
      const v11 = alpha[row1 + x1];

      const top = v00 + (v10 - v00) * dx;
      const bot = v01 + (v11 - v01) * dx;
      out[y * dstW + x] = (top + (bot - top) * dy) / 255;
    }
  }
  return out;
};

const computeAdvancedCutoutMaskAsync = async (
  sourceImg: HTMLImageElement,
  imageCacheKey: string,
  options: GalleryStudioOptions,
  onAiProgress?: (info: AiCutoutProgressInfo) => void,
  bypassAiCooldown = false
): Promise<SegmentationOutput> => {
  const origW = Math.max(1, sourceImg.naturalWidth || sourceImg.width);
  const origH = Math.max(1, sourceImg.naturalHeight || sourceImg.height);
  const requestedEngine: GalleryBgEngine = options.bgEngine || "ai_fast";

  // High-precision working grid (up to 1080px) for razor-sharp hair, collars, buttons, and hems
  const probeScale = Math.min(1, 1080 / Math.max(origW, origH));
  const w = Math.max(16, Math.round(origW * probeScale));
  const h = Math.max(16, Math.round(origH * probeScale));
  const totalPx = w * h;

  const workCanvas = document.createElement("canvas");
  workCanvas.width = w;
  workCanvas.height = h;
  const wCtx = workCanvas.getContext("2d", { willReadFrequently: true })!;
  wCtx.imageSmoothingEnabled = true;
  wCtx.imageSmoothingQuality = "high";
  wCtx.drawImage(sourceImg, 0, 0, w, h);

  const rawData = wCtx.getImageData(0, 0, w, h).data;

  // Detect pre-transparent PNG cutout
  let borderCount = 0;
  let borderTrans = 0;
  for (let x = 0; x < w; x += 2) {
    borderCount += 2;
    if (rawData[x * 4 + 3] < 24) borderTrans++;
    if (rawData[((h - 1) * w + x) * 4 + 3] < 24) borderTrans++;
  }
  for (let y = 0; y < h; y += 2) {
    borderCount += 2;
    if (rawData[y * w * 4 + 3] < 24) borderTrans++;
    if (rawData[(y * w + w - 1) * 4 + 3] < 24) borderTrans++;
  }
  const alreadyTransparent = borderCount > 0 && borderTrans / borderCount > 0.35;

  const outAlpha = new Uint8ClampedArray(totalPx);
  let engineUsed: GalleryBgEngine = "local_instant";
  let usedFallback = false;
  let deviceUsed: "gpu" | "cpu" | undefined;

  if (alreadyTransparent || !options.removeBackground) {
    for (let i = 0; i < totalPx; i++) {
      outAlpha[i] = options.removeBackground ? rawData[i * 4 + 3] : 255;
    }
  } else {
    let aiMask: AiMaskResult | null = null;
    if (requestedEngine !== "local_instant") {
      try {
        aiMask = await getAiForegroundProbabilityMask(sourceImg, imageCacheKey, {
          engine: requestedEngine,
          onProgress: onAiProgress,
          bypassCooldown: bypassAiCooldown,
        });
      } catch (err) {
        console.warn("[Gallery Studio] AI segmentation skipped, using local guided engine:", err);
        aiMask = null;
      }
      if (!aiMask) {
        usedFallback = true;
      }
    } else {
      onAiProgress?.({
        phase: "segmenting",
        percent: 55,
        engine: "local_instant",
        labelAr: "جاري العزل الفوري بالمحرك المحلي...",
      });
    }

    if (aiMask) {
      // =========================================================================
      // PRIMARY ENGINE: IS-Net Neural Segmentation + Fast Guided Alpha Matting
      // =========================================================================
      engineUsed = aiMask.engineUsed;
      deviceUsed = aiMask.deviceUsed;
      const aiProb = sampleAiMaskBilinear(aiMask, w, h);
      const sensitivity = clamp(options.bgSensitivity ?? 38, 8, 92);
      const mode = options.bgRemovalMode || "smart";

      const sensOffset = (sensitivity - 38) * 0.0042;
      const modeOffset =
        mode === "studio_cut" ? 0.08 : mode === "soft_preserve" ? -0.1 : 0;
      const cutoff = clamp(0.48 + sensOffset + modeOffset, 0.22, 0.78);

      const fgMask = new Uint8Array(totalPx);
      for (let p = 0; p < totalPx; p++) {
        fgMask[p] = aiProb[p] >= cutoff ? 1 : 0;
      }

      // Manual Protect Points (restores local garment part + color-matched pocket)
      const protectMask = new Uint8Array(totalPx);
      if (options.protectPoints?.length) {
        const pRad = Math.max(8, Math.round(Math.min(w, h) * 0.036));
        const extRad = Math.round(pRad * 2.2);
        for (const pt of options.protectPoints) {
          const cx = clamp(Math.round(pt.x * w), 0, w - 1);
          const cy = clamp(Math.round(pt.y * h), 0, h - 1);
          const centerIdx = (cy * w + cx) * 4;
          const [cl, ca, cb] = rgbToLab(
            rawData[centerIdx],
            rawData[centerIdx + 1],
            rawData[centerIdx + 2]
          );

          for (let dy = -extRad; dy <= extRad; dy++) {
            const ny = cy + dy;
            if (ny < 0 || ny >= h) continue;
            for (let dx = -extRad; dx <= extRad; dx++) {
              const nx = cx + dx;
              if (nx < 0 || nx >= w) continue;
              const d2 = dx * dx + dy * dy;
              const p = ny * w + nx;
              if (d2 <= pRad * pRad) {
                fgMask[p] = 1;
                protectMask[p] = 1;
                aiProb[p] = 1;
              } else if (d2 <= extRad * extRad) {
                const idx = p * 4;
                const [pl, pa, pb] = rgbToLab(
                  rawData[idx],
                  rawData[idx + 1],
                  rawData[idx + 2]
                );
                const dLab = Math.hypot((pl - cl) * 0.6, pa - ca, pb - cb);
                if (dLab < 14) {
                  fgMask[p] = 1;
                  protectMask[p] = 1;
                  aiProb[p] = Math.max(aiProb[p], 0.9);
                }
              }
            }
          }
        }
      }

      // Manual Eyedropper Extra Background Colors (suppresses non-core clicked colors)
      if (options.extraBgColors?.length) {
        const extraClusters = options.extraBgColors.map((rgb) => {
          const [ll, aa, bb] = rgbToLab(rgb[0], rgb[1], rgb[2]);
          return { l: ll, a: aa, b: bb, weight: 100 };
        });
        const extraTol = clamp(14 + sensitivity * 0.22, 12, 34);
        for (let p = 0; p < totalPx; p++) {
          if (protectMask[p] || aiProb[p] >= 0.94) continue;
          const idx = p * 4;
          const [ll, aa, bb] = rgbToLab(
            rawData[idx],
            rawData[idx + 1],
            rawData[idx + 2]
          );
          if (minLabClusterDist(ll, aa, bb, extraClusters) <= extraTol) {
            fgMask[p] = 0;
            aiProb[p] *= 0.12;
          }
        }
      }

      // Connected Component Cleanup (eliminates tiny stray background blobs)
      const compId = new Int32Array(totalPx);
      compId.fill(-1);
      const compAreas: number[] = [];
      const compTouchesProtect: boolean[] = [];
      const compCenterScore: number[] = [];
      const compProbSum: number[] = [];
      const bfsQ = new Int32Array(totalPx);

      let nextCid = 0;
      for (let p = 0; p < totalPx; p++) {
        if (!fgMask[p] || compId[p] !== -1) continue;
        let qHead = 0;
        let qTail = 0;
        bfsQ[qTail++] = p;
        compId[p] = nextCid;
        let area = 0;
        let hasProt = false;
        let sumCenter = 0;
        let sumProb = 0;

        while (qHead < qTail) {
          const cur = bfsQ[qHead++];
          area++;
          sumProb += aiProb[cur];
          if (protectMask[cur]) hasProt = true;
          const cx = cur % w;
          const cy = (cur - cx) / w;
          const dCenter = Math.hypot(cx / w - 0.5, cy / h - 0.5);
          if (dCenter < 0.36) sumCenter++;

          if (cx > 0 && fgMask[cur - 1] && compId[cur - 1] === -1) {
            compId[cur - 1] = nextCid;
            bfsQ[qTail++] = cur - 1;
          }
          if (cx < w - 1 && fgMask[cur + 1] && compId[cur + 1] === -1) {
            compId[cur + 1] = nextCid;
            bfsQ[qTail++] = cur + 1;
          }
          if (cy > 0 && fgMask[cur - w] && compId[cur - w] === -1) {
            compId[cur - w] = nextCid;
            bfsQ[qTail++] = cur - w;
          }
          if (cy < h - 1 && fgMask[cur + w] && compId[cur + w] === -1) {
            compId[cur + w] = nextCid;
            bfsQ[qTail++] = cur + w;
          }
        }
        compAreas.push(area);
        compTouchesProtect.push(hasProt);
        compCenterScore.push(sumCenter);
        compProbSum.push(sumProb);
        nextCid++;
      }

      let primaryCid = -1;
      let bestRank = -1;
      for (let c = 0; c < compAreas.length; c++) {
        const rank = compAreas[c] + compCenterScore[c] * 2.2;
        if (rank > bestRank) {
          bestRank = rank;
          primaryCid = c;
        }
      }
      const primaryArea = primaryCid >= 0 ? compAreas[primaryCid] : 0;

      const keepComp = new Uint8Array(Math.max(1, compAreas.length));
      for (let c = 0; c < compAreas.length; c++) {
        const meanProb = compProbSum[c] / Math.max(1, compAreas[c]);
        if (
          c === primaryCid ||
          compTouchesProtect[c] ||
          (primaryArea > 0 &&
            compAreas[c] >= Math.max(180, primaryArea * 0.05) &&
            meanProb >= 0.55)
        ) {
          keepComp[c] = 1;
        }
      }
      for (let p = 0; p < totalPx; p++) {
        if (fgMask[p] && !keepComp[compId[p]]) {
          fgMask[p] = 0;
        }
      }

      // Interior Holes Policy (leg gaps / arm gaps stay cleanly transparent!)
      const bgReach = new Uint8Array(totalPx);
      let bHead = 0;
      let bTail = 0;
      for (let x = 0; x < w; x++) {
        if (!fgMask[x]) {
          bgReach[x] = 1;
          bfsQ[bTail++] = x;
        }
        const pb = (h - 1) * w + x;
        if (!fgMask[pb] && !bgReach[pb]) {
          bgReach[pb] = 1;
          bfsQ[bTail++] = pb;
        }
      }
      for (let y = 1; y < h - 1; y++) {
        const pl = y * w;
        if (!fgMask[pl] && !bgReach[pl]) {
          bgReach[pl] = 1;
          bfsQ[bTail++] = pl;
        }
        const pr = y * w + w - 1;
        if (!fgMask[pr] && !bgReach[pr]) {
          bgReach[pr] = 1;
          bfsQ[bTail++] = pr;
        }
      }
      while (bHead < bTail) {
        const cur = bfsQ[bHead++];
        const cx = cur % w;
        const cy = (cur - cx) / w;
        if (cx > 0 && !fgMask[cur - 1] && !bgReach[cur - 1]) {
          bgReach[cur - 1] = 1;
          bfsQ[bTail++] = cur - 1;
        }
        if (cx < w - 1 && !fgMask[cur + 1] && !bgReach[cur + 1]) {
          bgReach[cur + 1] = 1;
          bfsQ[bTail++] = cur + 1;
        }
        if (cy > 0 && !fgMask[cur - w] && !bgReach[cur - w]) {
          bgReach[cur - w] = 1;
          bfsQ[bTail++] = cur - w;
        }
        if (cy < h - 1 && !fgMask[cur + w] && !bgReach[cur + w]) {
          bgReach[cur + w] = 1;
          bfsQ[bTail++] = cur + w;
        }
      }

      // Inspect enclosed pockets so tiny pinholes are filled, while true leg/arm gaps remain transparent
      const holeVisited = new Uint8Array(totalPx);
      const maxHoleFill =
        options.removeInteriorHoles === false
          ? Math.round(totalPx * 0.035)
          : 28;
      for (let p = 0; p < totalPx; p++) {
        if (fgMask[p] || bgReach[p] || holeVisited[p]) continue;
        let hHead = 0;
        let hTail = 0;
        bfsQ[hTail++] = p;
        holeVisited[p] = 1;
        while (hHead < hTail) {
          const cur = bfsQ[hHead++];
          const cx = cur % w;
          const cy = (cur - cx) / w;
          if (cx > 0 && !fgMask[cur - 1] && !bgReach[cur - 1] && !holeVisited[cur - 1]) {
            holeVisited[cur - 1] = 1;
            bfsQ[hTail++] = cur - 1;
          }
          if (cx < w - 1 && !fgMask[cur + 1] && !bgReach[cur + 1] && !holeVisited[cur + 1]) {
            holeVisited[cur + 1] = 1;
            bfsQ[hTail++] = cur + 1;
          }
          if (cy > 0 && !fgMask[cur - w] && !bgReach[cur - w] && !holeVisited[cur - w]) {
            holeVisited[cur - w] = 1;
            bfsQ[hTail++] = cur - w;
          }
          if (cy < h - 1 && !fgMask[cur + w] && !bgReach[cur + w] && !holeVisited[cur + w]) {
            holeVisited[cur + w] = 1;
            bfsQ[hTail++] = cur + w;
          }
        }
        if (hTail <= maxHoleFill) {
          for (let k = 0; k < hTail; k++) {
            fgMask[bfsQ[k]] = 1;
            aiProb[bfsQ[k]] = Math.max(aiProb[bfsQ[k]], 0.9);
          }
        }
      }

      // Build continuous sub-pixel alpha map from structural mask + raw IS-Net probabilities
      // Preserves soft hair, lace, collars, and anti-aliased fabric edges (like iLoveIMG!)
      const guideLuma = new Float32Array(totalPx);
      const rawSoftAlpha = new Float32Array(totalPx);
      const loBand = Math.max(0.03, cutoff - (mode === "soft_preserve" ? 0.36 : 0.24));
      const hiBand = Math.min(0.97, cutoff + (mode === "studio_cut" ? 0.2 : 0.3));

      for (let p = 0; p < totalPx; p++) {
        const idx = p * 4;
        guideLuma[p] =
          (0.299 * rawData[idx] + 0.587 * rawData[idx + 1] + 0.114 * rawData[idx + 2]) / 255;

        if (protectMask[p]) {
          rawSoftAlpha[p] = 1;
        } else if (fgMask[p]) {
          // Inside kept object: keep full opacity on core, preserve smooth neural confidence near border
          const prob = aiProb[p];
          rawSoftAlpha[p] = prob >= hiBand ? 1 : smoothstep(loBand, hiBand, Math.max(prob, cutoff * 0.92));
        } else {
          // Outside structural mask: suppress stray distant blobs, keep tiny soft halo right around contour for matting
          const prob = aiProb[p];
          rawSoftAlpha[p] = prob > loBand && prob < cutoff ? smoothstep(loBand, hiBand, prob) * 0.85 : 0;
        }
      }

      // Remove detached background glow beyond 5px of kept structural mask
      const keepGlow = new Uint8Array(totalPx);
      const gRad = mode === "studio_cut" ? 2 : 5;
      for (let y = 0; y < h; y++) {
        const y0 = Math.max(0, y - gRad);
        const y1 = Math.min(h - 1, y + gRad);
        for (let x = 0; x < w; x++) {
          const p = y * w + x;
          if (fgMask[p]) {
            keepGlow[p] = 1;
            continue;
          }
          if (rawSoftAlpha[p] <= 0.01) continue;
          const x0 = Math.max(0, x - gRad);
          const x1 = Math.min(w - 1, x + gRad);
          let nearFg = false;
          for (let ny = y0; ny <= y1 && !nearFg; ny += 2) {
            const nRow = ny * w;
            for (let nx = x0; nx <= x1; nx += 2) {
              if (fgMask[nRow + nx]) {
                nearFg = true;
                break;
              }
            }
          }
          if (nearFg) keepGlow[p] = 1;
          else rawSoftAlpha[p] = 0;
        }
      }

      // He et al. Fast Guided Filter snaps soft neural alpha onto exact image edges
      const featherVal = clamp(options.edgeFeather ?? 1, 0, 6);
      const gfRadius = Math.max(2, Math.min(6, Math.round(2 + featherVal * 0.7)));
      const gfEps =
        mode === "studio_cut" ? 0.0016 : mode === "soft_preserve" ? 0.008 : 0.0036;
      const guided = guidedFilterAlpha(guideLuma, rawSoftAlpha, w, h, gfRadius, gfEps);

      // Fuse Guided Matting only along uncertain boundary band so solid core stays 100% opaque
      let refinedAlpha = new Float32Array(totalPx);
      for (let p = 0; p < totalPx; p++) {
        if (protectMask[p]) {
          refinedAlpha[p] = 1;
        } else if (!keepGlow[p]) {
          refinedAlpha[p] = 0;
        } else {
          const prob = aiProb[p];
          if (fgMask[p] && prob >= 0.88) {
            refinedAlpha[p] = 1;
          } else if (!fgMask[p] && prob <= 0.06) {
            refinedAlpha[p] = 0;
          } else {
            const blended = rawSoftAlpha[p] * 0.35 + guided[p] * 0.65;
            // Clean S-curve contrast controlled by mode to remove wispy gray haze
            const lo = mode === "studio_cut" ? 0.24 : mode === "soft_preserve" ? 0.08 : 0.14;
            const hi = mode === "studio_cut" ? 0.76 : mode === "soft_preserve" ? 0.9 : 0.84;
            refinedAlpha[p] = smoothstep(lo, hi, blended);
          }
        }
      }

      // Continuous anti-aliased edge trim (no stair-step erosion)
      const edgeTrim = Math.round(clamp(options.edgeTrim ?? 0, -4, 10));
      if (edgeTrim !== 0) {
        refinedAlpha = applySoftAlphaTrim(refinedAlpha, protectMask, w, h, edgeTrim);
      }

      for (let p = 0; p < totalPx; p++) {
        outAlpha[p] = Math.round(clamp(refinedAlpha[p], 0, 1) * 255);
      }

      // Apply manual Restore Paths
      if (options.restorePaths?.length) {
        for (const path of options.restorePaths) {
          if (!path.points?.length) continue;
          if (path.shape === "rect" && path.points.length >= 2) {
            const xMin = clamp(Math.round(Math.min(path.points[0].x, path.points[1].x) * w), 0, w - 1);
            const xMax = clamp(Math.round(Math.max(path.points[0].x, path.points[1].x) * w), 0, w - 1);
            const yMin = clamp(Math.round(Math.min(path.points[0].y, path.points[1].y) * h), 0, h - 1);
            const yMax = clamp(Math.round(Math.max(path.points[0].y, path.points[1].y) * h), 0, h - 1);
            for (let y = yMin; y <= yMax; y++) {
              for (let x = xMin; x <= xMax; x++) {
                outAlpha[y * w + x] = 255;
              }
            }
          } else {
            const radPx = Math.max(3, Math.round(path.radius * Math.min(w, h)));
            const radSq = radPx * radPx;
            for (let s = 0; s < path.points.length; s++) {
              const pA = path.points[s];
              const pB = path.points[Math.min(path.points.length - 1, s + 1)];
              const steps = Math.max(
                1,
                Math.ceil(Math.hypot((pB.x - pA.x) * w, (pB.y - pA.y) * h) / Math.max(1, radPx * 0.35))
              );
              for (let t = 0; t <= steps; t++) {
                const cx = Math.round((pA.x + ((pB.x - pA.x) * t) / steps) * w);
                const cy = Math.round((pA.y + ((pB.y - pA.y) * t) / steps) * h);
                for (let dy = -radPx; dy <= radPx; dy++) {
                  const ny = cy + dy;
                  if (ny < 0 || ny >= h) continue;
                  for (let dx = -radPx; dx <= radPx; dx++) {
                    const nx = cx + dx;
                    if (nx < 0 || nx >= w) continue;
                    if (dx * dx + dy * dy <= radSq) {
                      outAlpha[ny * w + nx] = 255;
                    }
                  }
                }
              }
            }
          }
        }
      }
    } else {
      // =========================================================================
      // OFFLINE FALLBACK ENGINE (only if AI WASM/model failed on first-ever offline use)
      // =========================================================================
      const smR = new Float32Array(totalPx);
      const smG = new Float32Array(totalPx);
      const smB = new Float32Array(totalPx);

      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const p = y * w + x;
          const idx = p * 4;
          const r0 = rawData[idx];
          const g0 = rawData[idx + 1];
          const b0 = rawData[idx + 2];

          let sumR = r0 * 2;
          let sumG = g0 * 2;
          let sumB = b0 * 2;
          let wSum = 2;

          const y0 = Math.max(0, y - 1);
          const y1 = Math.min(h - 1, y + 1);
          const x0 = Math.max(0, x - 1);
          const x1 = Math.min(w - 1, x + 1);

          for (let ny = y0; ny <= y1; ny++) {
            for (let nx = x0; nx <= x1; nx++) {
              if (nx === x && ny === y) continue;
              const ni = (ny * w + nx) * 4;
              const nr = rawData[ni];
              const ng = rawData[ni + 1];
              const nb = rawData[ni + 2];
              const diff = Math.abs(nr - r0) + Math.abs(ng - g0) + Math.abs(nb - b0);
              if (diff < 52) {
                const wt = 1 - diff / 60;
                sumR += nr * wt;
                sumG += ng * wt;
                sumB += nb * wt;
                wSum += wt;
              }
            }
          }
          smR[p] = sumR / wSum;
          smG[p] = sumG / wSum;
          smB[p] = sumB / wSum;
        }
      }

    // Stage 2: Convert smoothed buffer to CIELAB + compute Scharr edge magnitude
    const L = new Float32Array(totalPx);
    const A = new Float32Array(totalPx);
    const B = new Float32Array(totalPx);
    const luma = new Float32Array(totalPx);

    for (let p = 0; p < totalPx; p++) {
      const [ll, aa, bb] = rgbToLab(smR[p], smG[p], smB[p]);
      L[p] = ll;
      A[p] = aa;
      B[p] = bb;
      luma[p] = 0.299 * smR[p] + 0.587 * smG[p] + 0.114 * smB[p];
    }

    const grad = new Float32Array(totalPx);
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const p = y * w + x;
        // Scharr gradient on both Luma and Chroma for color-boundary sensitivity
        const gxL =
          3 * (L[p - w + 1] - L[p - w - 1] + L[p + w + 1] - L[p + w - 1]) +
          10 * (L[p + 1] - L[p - 1]);
        const gyL =
          3 * (L[p + w - 1] - L[p - w - 1] + L[p + w + 1] - L[p - w + 1]) +
          10 * (L[p + w] - L[p - w]);
        const gxA = A[p + 1] - A[p - 1];
        const gyA = A[p + w] - A[p - w];
        const gxB = B[p + 1] - B[p - 1];
        const gyB = B[p + w] - B[p - w];

        const magL = Math.hypot(gxL, gyL) / 18;
        const magC = Math.hypot(gxA, gyA) + Math.hypot(gxB, gyB);
        grad[p] = clamp((magL + magC * 1.15) / 55, 0, 1);
      }
    }

    // Stage 3: Multi-Zone Background Clustering
    const bgRawSamples: Array<{ l: number; a: number; b: number; weight: number }> = [];
    const rimX = Math.max(3, Math.round(w * 0.04));
    const rimY = Math.max(3, Math.round(h * 0.04));
    const step = Math.max(1, Math.round(Math.min(w, h) / 140));

    for (let y = 0; y < h; y += step) {
      for (let x = 0; x < w; x += step) {
        const isTop = y < rimY;
        const isLeft = x < rimX;
        const isRight = x >= w - rimX;
        const isBottomCorner = y >= h - rimY && (x < w * 0.18 || x > w * 0.82);
        if (!isTop && !isLeft && !isRight && !isBottomCorner) continue;

        const p = y * w + x;
        const flatness = 1.15 - grad[p];
        const wt = (isTop ? 1.3 : 1.0) * Math.max(0.25, flatness);
        bgRawSamples.push({ l: L[p], a: A[p], b: B[p], weight: wt });
      }
    }

    if (options.extraBgColors?.length) {
      for (const rgb of options.extraBgColors) {
        const [ll, aa, bb] = rgbToLab(rgb[0], rgb[1], rgb[2]);
        bgRawSamples.push({ l: ll, a: aa, b: bb, weight: 80 });
      }
    }

    const bgClusters = clusterLabSamples(bgRawSamples, 14, 12);

    // Compute per-pixel D_bg
    const dBg = new Float32Array(totalPx);
    for (let p = 0; p < totalPx; p++) {
      dBg[p] = minLabClusterDist(L[p], A[p], B[p], bgClusters);
    }

    // Stage 4: Foreground Saliency & Core Color Model
    const sensitivity = clamp(options.bgSensitivity ?? 38, 8, 92);
    const mode = options.bgRemovalMode || "smart";
    const modeMult =
      mode === "studio_cut" ? 1.24 : mode === "soft_preserve" ? 0.78 : 1.0;

    // Auto-detect background tolerance scale from rim flatness
    let rimDistSum = 0;
    let rimDistCnt = 0;
    for (let x = 0; x < w; x += 2) {
      rimDistSum += dBg[x];
      rimDistCnt++;
    }
    const avgRimNoise = rimDistCnt > 0 ? rimDistSum / rimDistCnt : 6;
    const baseBgTol = clamp((10 + (sensitivity / 100) * 26 + avgRimNoise * 0.35) * modeMult, 9, 44);

    const fgRawSamples: Array<{ l: number; a: number; b: number; weight: number }> = [];
    for (let y = Math.round(h * 0.14); y < Math.round(h * 0.88); y += step) {
      for (let x = Math.round(w * 0.2); x < Math.round(w * 0.8); x += step) {
        const p = y * w + x;
        const isCenterCore =
          x > w * 0.32 && x < w * 0.68 && y > h * 0.22 && y < h * 0.78;
        const distinctFromBg = dBg[p] > baseBgTol * 0.85;
        const hasFabricTexture = grad[p] > 0.18 && dBg[p] > baseBgTol * 0.45;
        const isSkin = isSkinToneLab(L[p], A[p], B[p]) && dBg[p] > 6;
        if (distinctFromBg || hasFabricTexture || isSkin) {
          const wt =
            (isCenterCore ? 1.6 : 1.0) *
            (distinctFromBg ? 1.4 : 0.7) *
            (1 + grad[p]);
          fgRawSamples.push({ l: L[p], a: A[p], b: B[p], weight: wt });
        }
      }
    }

    // Strong foreground samples from user Protect Points
    if (options.protectPoints?.length) {
      for (const pt of options.protectPoints) {
        const cx = clamp(Math.round(pt.x * w), 0, w - 1);
        const cy = clamp(Math.round(pt.y * h), 0, h - 1);
        const rad = Math.max(4, Math.round(Math.min(w, h) * 0.03));
        for (let dy = -rad; dy <= rad; dy++) {
          const ny = cy + dy;
          if (ny < 0 || ny >= h) continue;
          for (let dx = -rad; dx <= rad; dx++) {
            const nx = cx + dx;
            if (nx < 0 || nx >= w) continue;
            if (dx * dx + dy * dy <= rad * rad) {
              const p = ny * w + nx;
              fgRawSamples.push({ l: L[p], a: A[p], b: B[p], weight: 18 });
            }
          }
        }
      }
    }

    const fgClusters = clusterLabSamples(fgRawSamples, 12, 13);

    const dFg = new Float32Array(totalPx);
    const labPosterior = new Float32Array(totalPx);
    for (let p = 0; p < totalPx; p++) {
      if (fgClusters.length > 0) {
        dFg[p] = minLabClusterDist(L[p], A[p], B[p], fgClusters);
        labPosterior[p] = dBg[p] / (dBg[p] + dFg[p] + 1e-4);
      } else {
        dFg[p] = 20;
        labPosterior[p] = clamp(dBg[p] / (baseBgTol * 1.8), 0, 1);
      }
    }

    // Extra boost for human skin tones when background isn't skin-colored
    const bgHasSkin = bgClusters.some((c) => isSkinToneLab(c.l, c.a, c.b));
    if (!bgHasSkin) {
      for (let p = 0; p < totalPx; p++) {
        if (isSkinToneLab(L[p], A[p], B[p]) && dBg[p] > 8) {
          labPosterior[p] = Math.max(labPosterior[p], 0.72);
        }
      }
    }

    // Extra background boost near user extraBgColors
    if (options.extraBgColors?.length) {
      const extraClusters = options.extraBgColors.map((rgb) => {
        const [ll, aa, bb] = rgbToLab(rgb[0], rgb[1], rgb[2]);
        return { l: ll, a: aa, b: bb, weight: 100 };
      });
      const extraTol = clamp(18 + sensitivity * 0.25, 16, 42);
      for (let p = 0; p < totalPx; p++) {
        const ed = minLabClusterDist(L[p], A[p], B[p], extraClusters);
        if (ed <= extraTol) {
          const factor = 1 - ed / extraTol;
          labPosterior[p] *= 1 - 0.85 * factor;
        }
      }
    }

    // Stage 5: 256-Bucket Geodesic Edge-Barrier Distance Transform from Borders
    const BUCKETS = 256;
    const MAX_COST = 255;
    const geoCost = new Uint8Array(totalPx);
    geoCost.fill(MAX_COST);
    const bucketHeads = new Int32Array(BUCKETS);
    bucketHeads.fill(-1);
    const nextNode = new Int32Array(totalPx);
    nextNode.fill(-1);

    const pushBucket = (p: number, cost: number) => {
      const c = clamp(Math.round(cost), 0, MAX_COST);
      if (c >= geoCost[p]) return;
      geoCost[p] = c;
      nextNode[p] = bucketHeads[c];
      bucketHeads[c] = p;
    };

    // Seed border pixels (left, right, top, and bottom corners; bottom center can carry trouser hem)
    for (let x = 0; x < w; x++) {
      const pTop = x;
      pushBucket(pTop, dBg[pTop] <= baseBgTol * 0.9 ? 0 : Math.min(45, dBg[pTop] * 1.4));
      const pBot = (h - 1) * w + x;
      const isCorner = x < w * 0.16 || x > w * 0.84;
      if (isCorner || dBg[pBot] <= baseBgTol * 0.65) {
        pushBucket(pBot, dBg[pBot] <= baseBgTol * 0.85 ? 2 : 55);
      }
    }
    for (let y = 1; y < h - 1; y++) {
      const pL = y * w;
      const pR = y * w + (w - 1);
      pushBucket(pL, dBg[pL] <= baseBgTol * 0.9 ? 0 : Math.min(45, dBg[pL] * 1.4));
      pushBucket(pR, dBg[pR] <= baseBgTol * 0.9 ? 0 : Math.min(45, dBg[pR] * 1.4));
    }

    const edgePenaltyScale =
      mode === "studio_cut" ? 26 : mode === "soft_preserve" ? 42 : 34;
    const colorPenaltyScale =
      mode === "studio_cut" ? 0.55 : mode === "soft_preserve" ? 1.15 : 0.85;

    const dx8 = [-1, 1, 0, 0, -1, 1, -1, 1];
    const dy8 = [0, 0, -1, 1, -1, -1, 1, 1];
    const stepLen = [1.0, 1.0, 1.0, 1.0, 1.38, 1.38, 1.38, 1.38];

    const visited = new Uint8Array(totalPx);

    for (let bIdx = 0; bIdx < BUCKETS; bIdx++) {
      while (bucketHeads[bIdx] !== -1) {
        const p = bucketHeads[bIdx];
        bucketHeads[bIdx] = nextNode[p];
        if (visited[p] || bIdx > geoCost[p]) continue;
        visited[p] = 1;

        const px = p % w;
        const py = (p - px) / w;

        for (let k = 0; k < 8; k++) {
          const nx = px + dx8[k];
          const ny = py + dy8[k];
          if (nx < 0 || nx >= w || ny < 0 || ny >= h) continue;
          const np = ny * w + nx;
          if (visited[np]) continue;

          const edgeBarrier = grad[np] * edgePenaltyScale;
          const localDiff = Math.hypot(
            (L[np] - L[p]) * 0.52,
            A[np] - A[p],
            B[np] - B[p]
          );
          const colorMismatch = Math.max(0, dBg[np] - baseBgTol * 0.42) * colorPenaltyScale;
          const fgJump =
            labPosterior[np] > 0.62 ? (labPosterior[np] - 0.55) * 32 : 0;

          // Keep geodesic growth fast across low-contrast wall shadows
          const stepCost =
            stepLen[k] *
            (0.28 + edgeBarrier + Math.max(0, localDiff - 4) * 0.42 + colorMismatch + fgJump);

          const nextCost = bIdx + stepCost;
          if (nextCost < MAX_COST && nextCost < geoCost[np]) {
            pushBucket(np, nextCost);
          }
        }
      }
    }

    // Stage 6: Dual-Model Posterior Fusion (Geodesic + CIELAB Posterior + Center Prior)
    const fgMask = new Uint8Array(totalPx);
    const fgScoreBuf = new Float32Array(totalPx);
    const geoCutoff =
      mode === "studio_cut"
        ? 42 + (100 - sensitivity) * 0.4
        : mode === "soft_preserve"
        ? 22 + (100 - sensitivity) * 0.35
        : 30 + (100 - sensitivity) * 0.38;

    for (let y = 0; y < h; y++) {
      const ny = (y / Math.max(1, h - 1) - 0.5) * 2;
      for (let x = 0; x < w; x++) {
        const nx = (x / Math.max(1, w - 1) - 0.5) * 2;
        const p = y * w + x;
        const geoIsol = 1 - Math.exp(-geoCost[p] / Math.max(12, geoCutoff * 0.65));
        const centerPrior = Math.max(0, 1 - (nx * nx * 0.72 + ny * ny * 0.68));
        const bgPenalty = dBg[p] < baseBgTol * 0.38 ? 0.25 : 0;
        const score =
          geoIsol * 0.54 + labPosterior[p] * 0.42 + centerPrior * 0.14 - bgPenalty;
        fgScoreBuf[p] = clamp(score, 0, 1);
        fgMask[p] = score >= 0.48 ? 1 : 0;
      }
    }

    // Protect points guarantee local foreground mask
    const protectMask = new Uint8Array(totalPx);
    if (options.protectPoints?.length) {
      const pRad = Math.max(8, Math.round(Math.min(w, h) * 0.045));
      for (const pt of options.protectPoints) {
        const cx = clamp(Math.round(pt.x * w), 0, w - 1);
        const cy = clamp(Math.round(pt.y * h), 0, h - 1);
        for (let dy = -pRad; dy <= pRad; dy++) {
          const ny = cy + dy;
          if (ny < 0 || ny >= h) continue;
          for (let dx = -pRad; dx <= pRad; dx++) {
            const nx = cx + dx;
            if (nx < 0 || nx >= w) continue;
            if (dx * dx + dy * dy <= pRad * pRad) {
              const p = ny * w + nx;
              fgMask[p] = 1;
              protectMask[p] = 1;
              fgScoreBuf[p] = 1;
            }
          }
        }
      }
    }

    // Connected Component Filtering: Keep Primary Subject + Protected Components
    const compId = new Int32Array(totalPx);
    compId.fill(-1);
    const compAreas: number[] = [];
    const compTouchesProtect: boolean[] = [];
    const compCenterScore: number[] = [];
    const bfsQ = new Int32Array(totalPx);

    let nextCid = 0;
    for (let p = 0; p < totalPx; p++) {
      if (fgMask[p] === 0 || compId[p] !== -1) continue;
      let qHead = 0;
      let qTail = 0;
      bfsQ[qTail++] = p;
      compId[p] = nextCid;
      let area = 0;
      let hasProt = false;
      let sumCenter = 0;

      while (qHead < qTail) {
        const cur = bfsQ[qHead++];
        area++;
        if (protectMask[cur]) hasProt = true;
        const cx = cur % w;
        const cy = (cur - cx) / w;
        const dCenter = Math.hypot(cx / w - 0.5, cy / h - 0.5);
        if (dCenter < 0.36) sumCenter++;

        if (cx > 0 && fgMask[cur - 1] && compId[cur - 1] === -1) {
          compId[cur - 1] = nextCid;
          bfsQ[qTail++] = cur - 1;
        }
        if (cx < w - 1 && fgMask[cur + 1] && compId[cur + 1] === -1) {
          compId[cur + 1] = nextCid;
          bfsQ[qTail++] = cur + 1;
        }
        if (cy > 0 && fgMask[cur - w] && compId[cur - w] === -1) {
          compId[cur - w] = nextCid;
          bfsQ[qTail++] = cur - w;
        }
        if (cy < h - 1 && fgMask[cur + w] && compId[cur + w] === -1) {
          compId[cur + w] = nextCid;
          bfsQ[qTail++] = cur + w;
        }
      }
      compAreas.push(area);
      compTouchesProtect.push(hasProt);
      compCenterScore.push(sumCenter);
      nextCid++;
    }

    let primaryCid = -1;
    let bestPrimaryRank = -1;
    for (let c = 0; c < compAreas.length; c++) {
      const rank = compAreas[c] + compCenterScore[c] * 2.2;
      if (rank > bestPrimaryRank) {
        bestPrimaryRank = rank;
        primaryCid = c;
      }
    }
    const primaryArea = primaryCid >= 0 ? compAreas[primaryCid] : 0;

    const keepComp = new Uint8Array(Math.max(1, compAreas.length));
    for (let c = 0; c < compAreas.length; c++) {
      if (
        c === primaryCid ||
        compTouchesProtect[c] ||
        (primaryArea > 0 && compAreas[c] >= Math.max(120, primaryArea * 0.06))
      ) {
        keepComp[c] = 1;
      }
    }
    for (let p = 0; p < totalPx; p++) {
      if (fgMask[p] && !keepComp[compId[p]]) {
        fgMask[p] = 0;
      }
    }

    // Optional Interior Holes Isolation (collar / sleeve-to-torso gaps)
    if (options.removeInteriorHoles) {
      const bgReach = new Uint8Array(totalPx);
      let bHead = 0;
      let bTail = 0;
      for (let x = 0; x < w; x++) {
        if (!fgMask[x]) {
          bgReach[x] = 1;
          bfsQ[bTail++] = x;
        }
        const pb = (h - 1) * w + x;
        if (!fgMask[pb] && !bgReach[pb]) {
          bgReach[pb] = 1;
          bfsQ[bTail++] = pb;
        }
      }
      for (let y = 1; y < h - 1; y++) {
        const pl = y * w;
        if (!fgMask[pl] && !bgReach[pl]) {
          bgReach[pl] = 1;
          bfsQ[bTail++] = pl;
        }
        const pr = y * w + w - 1;
        if (!fgMask[pr] && !bgReach[pr]) {
          bgReach[pr] = 1;
          bfsQ[bTail++] = pr;
        }
      }
      while (bHead < bTail) {
        const cur = bfsQ[bHead++];
        const cx = cur % w;
        const cy = (cur - cx) / w;
        if (cx > 0 && !fgMask[cur - 1] && !bgReach[cur - 1]) {
          bgReach[cur - 1] = 1;
          bfsQ[bTail++] = cur - 1;
        }
        if (cx < w - 1 && !fgMask[cur + 1] && !bgReach[cur + 1]) {
          bgReach[cur + 1] = 1;
          bfsQ[bTail++] = cur + 1;
        }
        if (cy > 0 && !fgMask[cur - w] && !bgReach[cur - w]) {
          bgReach[cur - w] = 1;
          bfsQ[bTail++] = cur - w;
        }
        if (cy < h - 1 && !fgMask[cur + w] && !bgReach[cur + w]) {
          bgReach[cur + w] = 1;
          bfsQ[bTail++] = cur + w;
        }
      }
      for (let p = 0; p < totalPx; p++) {
        if (!fgMask[p] && !bgReach[p]) {
          // Keep interior holes unless pixel strongly favors BG over FG
          if (dBg[p] < baseBgTol * 0.85 && labPosterior[p] < 0.45 && !protectMask[p]) {
            fgMask[p] = 0;
          } else {
            fgMask[p] = 1;
          }
        }
      }
    } else {
      // Fill small enclosed holes (< 2.5% area) inside garments automatically
      const bgReach = new Uint8Array(totalPx);
      let bHead = 0;
      let bTail = 0;
      for (let x = 0; x < w; x++) {
        if (!fgMask[x]) {
          bgReach[x] = 1;
          bfsQ[bTail++] = x;
        }
        const pb = (h - 1) * w + x;
        if (!fgMask[pb] && !bgReach[pb]) {
          bgReach[pb] = 1;
          bfsQ[bTail++] = pb;
        }
      }
      for (let y = 1; y < h - 1; y++) {
        const pl = y * w;
        if (!fgMask[pl] && !bgReach[pl]) {
          bgReach[pl] = 1;
          bfsQ[bTail++] = pl;
        }
        const pr = y * w + w - 1;
        if (!fgMask[pr] && !bgReach[pr]) {
          bgReach[pr] = 1;
          bfsQ[bTail++] = pr;
        }
      }
      while (bHead < bTail) {
        const cur = bfsQ[bHead++];
        const cx = cur % w;
        const cy = (cur - cx) / w;
        if (cx > 0 && !fgMask[cur - 1] && !bgReach[cur - 1]) {
          bgReach[cur - 1] = 1;
          bfsQ[bTail++] = cur - 1;
        }
        if (cx < w - 1 && !fgMask[cur + 1] && !bgReach[cur + 1]) {
          bgReach[cur + 1] = 1;
          bfsQ[bTail++] = cur + 1;
        }
        if (cy > 0 && !fgMask[cur - w] && !bgReach[cur - w]) {
          bgReach[cur - w] = 1;
          bfsQ[bTail++] = cur - w;
        }
        if (cy < h - 1 && !fgMask[cur + w] && !bgReach[cur + w]) {
          bgReach[cur + w] = 1;
          bfsQ[bTail++] = cur + w;
        }
      }
      for (let p = 0; p < totalPx; p++) {
        if (!fgMask[p] && !bgReach[p]) {
          fgMask[p] = 1;
        }
      }
    }

    // Stage 7: Edge Trim + Guided Alpha Matting along Boundary
    const edgeTrim = Math.round(clamp(options.edgeTrim ?? 1, -4, 10));
    if (edgeTrim !== 0) {
      const steps = Math.abs(edgeTrim);
      const erode = edgeTrim > 0;
      const tmp = new Uint8Array(fgMask);
      for (let s = 0; s < steps; s++) {
        const src = s === 0 ? fgMask : tmp;
        const dst = new Uint8Array(src);
        for (let y = 1; y < h - 1; y++) {
          for (let x = 1; x < w - 1; x++) {
            const p = y * w + x;
            if (erode) {
              if (
                src[p] &&
                (!src[p - 1] || !src[p + 1] || !src[p - w] || !src[p + w]) &&
                !protectMask[p]
              ) {
                dst[p] = 0;
              }
            } else {
              if (
                !src[p] &&
                (src[p - 1] || src[p + 1] || src[p - w] || src[p + w])
              ) {
                dst[p] = 1;
              }
            }
          }
        }
        tmp.set(dst);
      }
      fgMask.set(tmp);
    }

    // Guided Filter Alpha Matting for Local Instant Engine (snaps edges to garment contours!)
    const featherRad = clamp(Math.round(options.edgeFeather ?? 1), 0, 6);
    const guideLuma01 = new Float32Array(totalPx);
    const mask01 = new Float32Array(totalPx);
    for (let p = 0; p < totalPx; p++) {
      guideLuma01[p] = luma[p] / 255;
      mask01[p] = fgMask[p] ? 1 : 0;
    }

    const gfRad = Math.max(2, Math.min(6, 2 + featherRad));
    const gfEps = mode === "studio_cut" ? 0.002 : mode === "soft_preserve" ? 0.01 : 0.0045;
    const guidedLocal = guidedFilterAlpha(guideLuma01, mask01, w, h, gfRad, gfEps);

    let localAlpha = new Float32Array(totalPx);
    const bandR = Math.max(2, gfRad);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const p = y * w + x;
        if (protectMask[p]) {
          localAlpha[p] = 1;
          continue;
        }
        if (x < 1 || x >= w - 1 || y < 1 || y >= h - 1) {
          localAlpha[p] = mask01[p];
          continue;
        }
        let nearBoundary = false;
        const selfM = fgMask[p];
        for (let ky = -bandR; ky <= bandR && !nearBoundary; ky += 2) {
          const ny = clamp(y + ky, 0, h - 1);
          for (let kx = -bandR; kx <= bandR; kx += 2) {
            if (fgMask[ny * w + clamp(x + kx, 0, w - 1)] !== selfM) {
              nearBoundary = true;
              break;
            }
          }
        }
        if (!nearBoundary) {
          localAlpha[p] = selfM ? 1 : 0;
        } else {
          const lo = mode === "studio_cut" ? 0.25 : 0.14;
          const hi = mode === "studio_cut" ? 0.78 : 0.86;
          localAlpha[p] = smoothstep(lo, hi, guidedLocal[p]);
        }
      }
    }

    if (edgeTrim !== 0) {
      localAlpha = applySoftAlphaTrim(localAlpha, protectMask, w, h, edgeTrim);
    }

    for (let p = 0; p < totalPx; p++) {
      outAlpha[p] = Math.round(clamp(localAlpha[p], 0, 1) * 255);
    }

    // Apply Restore Paths inside original normalized space if any
    if (options.restorePaths?.length) {
      for (const path of options.restorePaths) {
        if (!path.points?.length) continue;
        if (path.shape === "rect" && path.points.length >= 2) {
          const xMin = clamp(Math.round(Math.min(path.points[0].x, path.points[1].x) * w), 0, w - 1);
          const xMax = clamp(Math.round(Math.max(path.points[0].x, path.points[1].x) * w), 0, w - 1);
          const yMin = clamp(Math.round(Math.min(path.points[0].y, path.points[1].y) * h), 0, h - 1);
          const yMax = clamp(Math.round(Math.max(path.points[0].y, path.points[1].y) * h), 0, h - 1);
          for (let y = yMin; y <= yMax; y++) {
            for (let x = xMin; x <= xMax; x++) {
              outAlpha[y * w + x] = 255;
            }
          }
        } else {
          const radPx = Math.max(3, Math.round(path.radius * Math.min(w, h)));
          const radSq = radPx * radPx;
          for (let s = 0; s < path.points.length; s++) {
            const pA = path.points[s];
            const pB = path.points[Math.min(path.points.length - 1, s + 1)];
            const steps = Math.max(
              1,
              Math.ceil(Math.hypot((pB.x - pA.x) * w, (pB.y - pA.y) * h) / Math.max(1, radPx * 0.35))
            );
            for (let t = 0; t <= steps; t++) {
              const cx = Math.round((pA.x + ((pB.x - pA.x) * t) / steps) * w);
              const cy = Math.round((pA.y + ((pB.y - pA.y) * t) / steps) * h);
              for (let dy = -radPx; dy <= radPx; dy++) {
                const ny = cy + dy;
                if (ny < 0 || ny >= h) continue;
                for (let dx = -radPx; dx <= radPx; dx++) {
                  const nx = cx + dx;
                  if (nx < 0 || nx >= w) continue;
                  if (dx * dx + dy * dy <= radSq) {
                    outAlpha[ny * w + nx] = 255;
                  }
                }
              }
            }
          }
        }
      }
    }
    }
  }

  // Compute STABLE Subject Bounding Box BEFORE applying erasePaths (prevents bounding box shifting during erasing!)
  let minX = w;
  let minY = h;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (outAlpha[y * w + x] > 28) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (maxX <= minX || maxY <= minY) {
    minX = 0;
    minY = 0;
    maxX = w - 1;
    maxY = h - 1;
    outAlpha.fill(255);
  } else {
    const padX = Math.max(4, Math.round((maxX - minX) * 0.02));
    const padY = Math.max(4, Math.round((maxY - minY) * 0.02));
    minX = Math.max(0, minX - padX);
    minY = Math.max(0, minY - padY);
    maxX = Math.min(w - 1, maxX + padX);
    maxY = Math.min(h - 1, maxY + padY);
  }

  const alphaCanvas = document.createElement("canvas");
  alphaCanvas.width = w;
  alphaCanvas.height = h;
  const aCtx = alphaCanvas.getContext("2d")!;
  const aImg = aCtx.createImageData(w, h);
  for (let p = 0; p < totalPx; p++) {
    const i = p * 4;
    aImg.data[i] = 255;
    aImg.data[i + 1] = 255;
    aImg.data[i + 2] = 255;
    aImg.data[i + 3] = outAlpha[p];
  }
  aCtx.putImageData(aImg, 0, 0);

  return {
    alphaCanvas,
    cropX: minX,
    cropY: minY,
    cropW: maxX - minX + 1,
    cropH: maxY - minY + 1,
    workW: w,
    workH: h,
    workCanvas,
    engineUsed,
    usedFallback,
    deviceUsed,
  };
};

// =====================================================================
// 2. COLOR ENHANCEMENT, DEFRINGING, SUBJECT POP, RIM LIGHT & CACHING
// =====================================================================

const PRESET_ADJUSTMENTS: Record<
  GalleryFilterPreset,
  { b: number; c: number; s: number; w: number; sharp: number }
> = {
  auto: { b: 5, c: 10, s: 12, w: 3, sharp: 24 },
  studio_bright: { b: 14, c: 12, s: 8, w: -4, sharp: 30 },
  warm_gold: { b: 6, c: 10, s: 16, w: 18, sharp: 22 },
  crisp_fabric: { b: 2, c: 20, s: 10, w: 0, sharp: 48 },
  original: { b: 0, c: 0, s: 0, w: 0, sharp: 0 },
};

const applyCutoutColorAndEffects = (
  cutoutCanvas: HTMLCanvasElement,
  options: GalleryStudioOptions,
  origRgbData?: Uint8ClampedArray
): void => {
  const w = cutoutCanvas.width;
  const h = cutoutCanvas.height;
  const ctx = cutoutCanvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return;

  const imgData = ctx.getImageData(0, 0, w, h);
  const px = imgData.data;
  const totalPx = w * h;

  // Apply manual Erase Paths (in stable 0..1 coordinates of cutoutCanvas!)
  if (options.erasePaths?.length) {
    const eraseCvs = document.createElement("canvas");
    eraseCvs.width = w;
    eraseCvs.height = h;
    const eCtx = eraseCvs.getContext("2d");
    if (eCtx) {
      eCtx.fillStyle = "#000000";
      eCtx.strokeStyle = "#000000";
      eCtx.lineCap = "round";
      eCtx.lineJoin = "round";
      for (const path of options.erasePaths) {
        if (!path.points?.length) continue;
        if (path.shape === "rect" && path.points.length >= 2) {
          const x0 = Math.min(path.points[0].x, path.points[1].x) * w;
          const y0 = Math.min(path.points[0].y, path.points[1].y) * h;
          const rw = Math.abs(path.points[1].x - path.points[0].x) * w;
          const rh = Math.abs(path.points[1].y - path.points[0].y) * h;
          eCtx.fillRect(x0, y0, rw, rh);
        } else {
          eCtx.lineWidth = Math.max(6, path.radius * Math.min(w, h));
          if (path.points.length === 1) {
            eCtx.beginPath();
            eCtx.arc(
              path.points[0].x * w,
              path.points[0].y * h,
              eCtx.lineWidth / 2,
              0,
              Math.PI * 2
            );
            eCtx.fill();
          } else {
            eCtx.beginPath();
            eCtx.moveTo(path.points[0].x * w, path.points[0].y * h);
            for (let i = 1; i < path.points.length; i++) {
              eCtx.lineTo(path.points[i].x * w, path.points[i].y * h);
            }
            eCtx.stroke();
          }
        }
      }
      const maskPx = eCtx.getImageData(0, 0, w, h).data;
      for (let p = 0; p < totalPx; p++) {
        if (maskPx[p * 4 + 3] > 20) {
          px[p * 4 + 3] = 0;
        }
      }
    }
  }

  // Diagnostic mask preview mode
  if (options.showCutoutMask && options.removeBackground) {
    for (let p = 0; p < totalPx; p++) {
      const i = p * 4;
      const a = px[i + 3];
      if (a > 24) {
        px[i] = Math.round(px[i] * 0.72 + 245 * 0.28);
        px[i + 1] = Math.round(px[i + 1] * 0.75 + 190 * 0.25);
        px[i + 2] = Math.round(px[i + 2] * 0.65);
        px[i + 3] = a;
      }
    }
    ctx.putImageData(imgData, 0, 0);
    return;
  }

  // True Foreground Color Unmixing / Spill Decontamination: F = (I - (1 - α) * B_local) / α
  // Eliminates white/yellow/gray background halos cleanly without smearing fine stitching or buttons!
  const defringeStrength = clamp((options.defringeStrength ?? 86) / 100, 0, 1);
  if (options.removeBackground && defringeStrength > 0.05) {
    const origCopy = new Uint8ClampedArray(px);
    for (let y = 3; y < h - 3; y++) {
      for (let x = 3; x < w - 3; x++) {
        const p = y * w + x;
        const i = p * 4;
        const aByte = origCopy[i + 3];
        if (aByte <= 3) continue;

        const minNearA = Math.min(
          origCopy[((y - 2) * w + x) * 4 + 3],
          origCopy[((y + 2) * w + x) * 4 + 3],
          origCopy[(y * w + (x - 2)) * 4 + 3],
          origCopy[(y * w + (x + 2)) * 4 + 3]
        );
        if (aByte >= 250 && minNearA >= 200) continue;

        let fgR = 0, fgG = 0, fgB = 0, fgCnt = 0;
        let bgR = 0, bgG = 0, bgB = 0, bgCnt = 0;
        for (let ky = -5; ky <= 5; ky++) {
          const ny = y + ky;
          if (ny < 0 || ny >= h) continue;
          const nRow = ny * w;
          for (let kx = -5; kx <= 5; kx++) {
            const nx = x + kx;
            if (nx < 0 || nx >= w) continue;
            const ni = (nRow + nx) * 4;
            const na = origCopy[ni + 3];
            if (na >= 242) {
              fgR += origCopy[ni];
              fgG += origCopy[ni + 1];
              fgB += origCopy[ni + 2];
              fgCnt++;
            } else if (na <= 22 && origRgbData) {
              bgR += origRgbData[ni];
              bgG += origRgbData[ni + 1];
              bgB += origRgbData[ni + 2];
              bgCnt++;
            }
          }
        }

        if (fgCnt === 0) continue;
        const estFgR = fgR / fgCnt;
        const estFgG = fgG / fgCnt;
        const estFgB = fgB / fgCnt;

        const r0 = origCopy[i];
        const g0 = origCopy[i + 1];
        const b0 = origCopy[i + 2];
        const alpha = aByte / 255;

        let targetR = estFgR;
        let targetG = estFgG;
        let targetB = estFgB;

        if (bgCnt > 0 && alpha < 0.96) {
          const estBgR = bgR / bgCnt;
          const estBgG = bgG / bgCnt;
          const estBgB = bgB / bgCnt;
          const denom = Math.max(0.24, alpha);
          const unmixR = clampByte((r0 - (1 - alpha) * estBgR) / denom);
          const unmixG = clampByte((g0 - (1 - alpha) * estBgG) / denom);
          const unmixB = clampByte((b0 - (1 - alpha) * estBgB) / denom);
          // Blend unmixed edge color with local foreground prior for low-alpha stability
          const trustUnmix = smoothstep(0.18, 0.72, alpha);
          targetR = estFgR * (1 - trustUnmix) + unmixR * trustUnmix;
          targetG = estFgG * (1 - trustUnmix) + unmixG * trustUnmix;
          targetB = estFgB * (1 - trustUnmix) + unmixB * trustUnmix;
        }

        const edgeProximity = Math.max(1 - alpha, (205 - minNearA) / 205);
        const blend = clamp(defringeStrength * Math.max(0.28, edgeProximity), 0, 0.94);
        px[i] = clampByte(r0 * (1 - blend) + targetR * blend);
        px[i + 1] = clampByte(g0 * (1 - blend) + targetG * blend);
        px[i + 2] = clampByte(b0 * (1 - blend) + targetB * blend);
      }
    }
  }

  // Preset + Brightness / Contrast / Saturation / Warmth / Subject Pop
  const preset = PRESET_ADJUSTMENTS[options.preset || "auto"] || PRESET_ADJUSTMENTS.auto;
  const popBoost = options.removeBackground ? clamp((options.subjectPop ?? 60) / 100, 0, 1) : 0;

  const brightnessShift = ((options.brightness ?? 0) + preset.b) * 1.8;
  const contrastFactor = Math.pow(
    1 + ((options.contrast ?? 0) + preset.c + popBoost * 10) / 100,
    1.15
  );
  const satMult = 1 + ((options.saturation ?? 0) + preset.s + popBoost * 8) / 100;
  const warmthShift = (options.warmth ?? 0) + preset.w;

  for (let p = 0; p < totalPx; p++) {
    const i = p * 4;
    if (px[i + 3] === 0) continue;

    let r = px[i] + brightnessShift + warmthShift * 0.7;
    let g = px[i + 1] + brightnessShift + warmthShift * 0.15;
    let b = px[i + 2] + brightnessShift - warmthShift * 0.75;

    r = (r - 128) * contrastFactor + 128;
    g = (g - 128) * contrastFactor + 128;
    b = (b - 128) * contrastFactor + 128;

    const luma = 0.299 * r + 0.587 * g + 0.114 * b;
    r = luma + (r - luma) * satMult;
    g = luma + (g - luma) * satMult;
    b = luma + (b - luma) * satMult;

    px[i] = clampByte(r);
    px[i + 1] = clampByte(g);
    px[i + 2] = clampByte(b);
  }

  // Crisp fabric unsharp mask + subject clarity
  const sharpStrength = clamp(
    ((options.sharpness ?? 0) + preset.sharp + popBoost * 24) / 220,
    0,
    0.72
  );
  if (sharpStrength > 0.04) {
    const src = new Uint8ClampedArray(px);
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const p = y * w + x;
        const i = p * 4;
        if (src[i + 3] < 120) continue;
        const up = ((y - 1) * w + x) * 4;
        const dn = ((y + 1) * w + x) * 4;
        const lt = (y * w + x - 1) * 4;
        const rt = (y * w + x + 1) * 4;
        for (let ch = 0; ch < 3; ch++) {
          const lap =
            4 * src[i + ch] -
            src[up + ch] -
            src[dn + ch] -
            src[lt + ch] -
            src[rt + ch];
          px[i + ch] = clampByte(src[i + ch] + lap * sharpStrength);
        }
      }
    }
  }

  // Optional Studio Rim Light strictly inside solid perimeter (never on semi-transparent fringe)
  const rimStrength = options.removeBackground ? clamp((options.subjectRimLight ?? 0) / 100, 0, 1) : 0;
  if (rimStrength > 0.05) {
    const rimPalette: Record<string, [number, number, number]> = {
      studio_white: [255, 255, 255],
      gold: [255, 210, 110],
      warm_amber: [245, 168, 72],
      neutral: [226, 232, 240],
    };
    const [rr, rg, rb] = rimPalette[options.subjectRimColor || "studio_white"] || [255, 255, 255];
    const alphaSnap = new Uint8ClampedArray(totalPx);
    for (let p = 0; p < totalPx; p++) alphaSnap[p] = px[p * 4 + 3];

    for (let y = 2; y < h - 2; y++) {
      for (let x = 2; x < w - 2; x++) {
        const p = y * w + x;
        const a = alphaSnap[p];
        if (a < 210) continue;
        const minOuter = Math.min(
          alphaSnap[(y - 2) * w + x],
          alphaSnap[(y + 2) * w + x],
          alphaSnap[y * w + x - 2],
          alphaSnap[y * w + x + 2]
        );
        if (minOuter < 90) {
          const factor = ((255 - minOuter) / 255) * rimStrength * 0.28;
          const i = p * 4;
          px[i] = clampByte(px[i] * (1 - factor) + rr * factor);
          px[i + 1] = clampByte(px[i + 1] * (1 - factor) + rg * factor);
          px[i + 2] = clampByte(px[i + 2] * (1 - factor) + rb * factor);
        }
      }
    }
  }

  ctx.putImageData(imgData, 0, 0);
};

// Cutout Cache (Separates segmentation+colors from position/scale/backdrop!)
interface CachedCutoutEntry {
  key: string;
  cutoutCanvas: HTMLCanvasElement;
  cutoutDataUrl: string;
  cutoutW: number;
  cutoutH: number;
  origW: number;
  origH: number;
  cropNorm: { x: number; y: number; w: number; h: number };
  engineUsed: GalleryBgEngine;
  usedFallback: boolean;
  deviceUsed?: "gpu" | "cpu";
}
const cutoutCache = new Map<string, CachedCutoutEntry>();

const buildCutoutCacheKey = (
  originalDataUrl: string,
  options: GalleryStudioOptions
): string => {
  const sig = {
    len: originalDataUrl.length,
    head: originalDataUrl.slice(0, 48),
    tail: originalDataUrl.slice(-48),
    rb: options.removeBackground,
    bs: options.bgSensitivity,
    bm: options.bgRemovalMode || "smart",
    be: options.bgEngine || "ai_fast",
    ih: Boolean(options.removeInteriorHoles),
    et: options.edgeTrim ?? 0,
    ef: options.edgeFeather ?? 1,
    df: options.defringeStrength ?? 86,
    sp: options.subjectPop ?? 60,
    rl: options.subjectRimLight ?? 0,
    rc: options.subjectRimColor || "studio_white",
    cm: Boolean(options.showCutoutMask),
    pr: options.preset || "auto",
    br: options.brightness,
    ct: options.contrast,
    sa: options.saturation,
    sh: options.sharpness,
    wm: options.warmth ?? 0,
    eb: options.extraBgColors || [],
    pp: options.protectPoints || [],
    ep: options.erasePaths || [],
    rp: options.restorePaths || [],
  };
  return JSON.stringify(sig);
};

const inFlightCutoutPromises = new Map<string, Promise<CachedCutoutEntry>>();

const getOrBuildCutoutEntry = async (
  originalDataUrl: string,
  options: GalleryStudioOptions,
  onAiProgress?: (info: AiCutoutProgressInfo) => void,
  bypassAiCooldown = false
): Promise<CachedCutoutEntry> => {
  const key = buildCutoutCacheKey(originalDataUrl, options);
  if (!bypassAiCooldown) {
    const hit = cutoutCache.get(key);
    if (hit) return hit;

    const existing = inFlightCutoutPromises.get(key);
    if (existing) return existing;
  }

  const task = (async (): Promise<CachedCutoutEntry> => {
    try {
      const sourceImg = await loadCachedImage(originalDataUrl);
      const origW = Math.max(1, sourceImg.naturalWidth || sourceImg.width);
      const origH = Math.max(1, sourceImg.naturalHeight || sourceImg.height);
      const imgCacheKey = `${originalDataUrl.length}_${origW}x${origH}_${originalDataUrl.slice(0, 48)}_${originalDataUrl.slice(-48)}`;

      const seg = await computeAdvancedCutoutMaskAsync(
        sourceImg,
        imgCacheKey,
        options,
        onAiProgress,
        bypassAiCooldown
      );

      // High-resolution cutout canvas bounded cleanly up to 1152px on longest side
      const outCap = Math.min(1, 1152 / Math.max(origW, origH));
      const cutoutW = Math.max(16, Math.round((seg.cropW / seg.workW) * origW * outCap));
      const cutoutH = Math.max(16, Math.round((seg.cropH / seg.workH) * origH * outCap));

      const cutoutCanvas = document.createElement("canvas");
      cutoutCanvas.width = cutoutW;
      cutoutCanvas.height = cutoutH;
      const cCtx = cutoutCanvas.getContext("2d", { willReadFrequently: true })!;
      cCtx.imageSmoothingEnabled = true;
      cCtx.imageSmoothingQuality = "high";

      // Draw cropped region of full-res original image
      const srcCropX = (seg.cropX / seg.workW) * origW;
      const srcCropY = (seg.cropY / seg.workH) * origH;
      const srcCropW = (seg.cropW / seg.workW) * origW;
      const srcCropH = (seg.cropH / seg.workH) * origH;

      cCtx.drawImage(
        sourceImg,
        srcCropX,
        srcCropY,
        srcCropW,
        srcCropH,
        0,
        0,
        cutoutW,
        cutoutH
      );

      let origRgbData: Uint8ClampedArray | undefined;
      if (options.removeBackground) {
        // Snapshot unmasked RGB before destination-in wipes transparent pixel colors to 0
        if ((options.defringeStrength ?? 86) > 5) {
          origRgbData = new Uint8ClampedArray(
            cCtx.getImageData(0, 0, cutoutW, cutoutH).data
          );
        }
        // Mask cleanly with smooth upsampled alpha map
        const maskUpscale = document.createElement("canvas");
        maskUpscale.width = cutoutW;
        maskUpscale.height = cutoutH;
        const mCtx = maskUpscale.getContext("2d")!;
        mCtx.imageSmoothingEnabled = true;
        mCtx.imageSmoothingQuality = "high";
        mCtx.drawImage(
          seg.alphaCanvas,
          seg.cropX,
          seg.cropY,
          seg.cropW,
          seg.cropH,
          0,
          0,
          cutoutW,
          cutoutH
        );
        cCtx.globalCompositeOperation = "destination-in";
        cCtx.drawImage(maskUpscale, 0, 0);
        cCtx.globalCompositeOperation = "source-over";
      }

      applyCutoutColorAndEffects(cutoutCanvas, options, origRgbData);
      const cutoutDataUrl = cutoutCanvas.toDataURL("image/png");

      const entry: CachedCutoutEntry = {
        key,
        cutoutCanvas,
        cutoutDataUrl,
        cutoutW,
        cutoutH,
        origW,
        origH,
        cropNorm: {
          x: seg.cropX / seg.workW,
          y: seg.cropY / seg.workH,
          w: seg.cropW / seg.workW,
          h: seg.cropH / seg.workH,
        },
        engineUsed: seg.engineUsed,
        usedFallback: seg.usedFallback,
        deviceUsed: seg.deviceUsed,
      };

      if (cutoutCache.size > 10) {
        const first = cutoutCache.keys().next().value;
        if (first) cutoutCache.delete(first);
      }
      cutoutCache.set(key, entry);
      return entry;
    } finally {
      inFlightCutoutPromises.delete(key);
    }
  })();

  inFlightCutoutPromises.set(key, task);
  return task;
};

// =====================================================================
// 3. STUDIO CANVAS GEOMETRY & LOCKED BACKDROP RENDERING
// =====================================================================

export const resolveStudioOutputDimensions = (
  origW: number,
  origH: number,
  options: GalleryStudioOptions
): { outW: number; outH: number } => {
  const ratio = options.aspectRatio || "auto";
  if (ratio === "1:1") return { outW: 1080, outH: 1080 };
  if (ratio === "4:5") return { outW: 1080, outH: 1350 };
  if (ratio === "9:16") return { outW: 1080, outH: 1920 };

  const natRatio = origW / Math.max(1, origH);
  if (natRatio >= 1.15) return { outW: 1200, outH: 900 };
  if (natRatio <= 0.72) return { outW: 1080, outH: 1440 };
  return { outW: 1080, outH: 1350 };
};

export const computeSubjectPlacement = (
  outW: number,
  outH: number,
  cutoutW: number,
  cutoutH: number,
  options: GalleryStudioOptions
): {
  baseDrawW: number;
  baseDrawH: number;
  subDrawW: number;
  subDrawH: number;
  subX: number;
  subY: number;
} => {
  const maxSubjectW = outW * (options.removeBackground ? 0.88 : 0.92);
  const maxSubjectH = outH * (options.removeBackground ? 0.84 : 0.88);
  const fitScale = Math.min(maxSubjectW / Math.max(1, cutoutW), maxSubjectH / Math.max(1, cutoutH));
  const baseDrawW = cutoutW * fitScale;
  const baseDrawH = cutoutH * fitScale;

  const userScale = clamp((options.subjectScale ?? 100) / 100, 0.4, 1.8);
  const subDrawW = baseDrawW * userScale;
  const subDrawH = baseDrawH * userScale;

  const offsetX = clamp(options.subjectOffsetX ?? 0, -50, 50) / 100;
  const offsetY = clamp(options.subjectOffsetY ?? 0, -50, 50) / 100;

  // Center baseline (slightly lifted above bottom brand bar) + user offset
  const baseCenterY = outH * 0.48;
  const subX = outW * 0.5 + offsetX * outW - subDrawW / 2;
  const subY = baseCenterY + offsetY * outH - subDrawH / 2;

  return { baseDrawW, baseDrawH, subDrawW, subDrawH, subX, subY };
};

const BACKDROP_THEMES_PALETTE: Record<
  GalleryBackdropTheme,
  { top: string; mid: string; bot: string; frame: string; dark: boolean }
> = {
  ivory: { top: "#fcf9f3", mid: "#f4ede0", bot: "#e7dcc7", frame: "rgba(180,130,50,0.28)", dark: false },
  snow: { top: "#ffffff", mid: "#f8fafc", bot: "#edf2f7", frame: "rgba(148,163,184,0.32)", dark: false },
  champagne: { top: "#fbf3e4", mid: "#f2dec0", bot: "#e3c596", frame: "rgba(180,120,30,0.32)", dark: false },
  warm_linen: { top: "#efe6d7", mid: "#e4d5be", bot: "#d4bfa0", frame: "rgba(146,105,45,0.28)", dark: false },
  emerald_velvet: { top: "#073c2e", mid: "#052d22", bot: "#031e17", frame: "rgba(52,211,153,0.26)", dark: true },
  royal_navy: { top: "#1e3a8a", mid: "#172554", bot: "#0f172a", frame: "rgba(96,165,250,0.26)", dark: true },
  charcoal: { top: "#1e293b", mid: "#0f172a", bot: "#090d16", frame: "rgba(245,158,11,0.32)", dark: true },
};

export const BACKDROP_GRAPHIC_COLOR_HEX: Record<string, string> = {
  silver: "#cbd5e1",
  rose_gold: "#e5a393",
  bronze: "#b87333",
  white: "#ffffff",
  black: "#111827",
  emerald: "#10b981",
  royal_blue: "#3b82f6",
  crimson: "#e11d48",
};

const parseHexColorRgb = (hex: string): [number, number, number] | null => {
  const clean = (hex || "").trim().replace(/^#/, "");
  if (/^[0-9a-f]{3}$/i.test(clean)) {
    return [
      parseInt(clean[0] + clean[0], 16),
      parseInt(clean[1] + clean[1], 16),
      parseInt(clean[2] + clean[2], 16),
    ];
  }
  if (/^[0-9a-f]{6}$/i.test(clean)) {
    return [
      parseInt(clean.slice(0, 2), 16),
      parseInt(clean.slice(2, 4), 16),
      parseInt(clean.slice(4, 6), 16),
    ];
  }
  return null;
};

const deriveStudioPaletteFromHex = (
  hex: string
): { top: string; mid: string; bot: string; frame: string; dark: boolean } => {
  const rgb = parseHexColorRgb(hex);
  if (!rgb) return BACKDROP_THEMES_PALETTE.ivory;
  const [r, g, b] = rgb;
  const luma = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  const isDark = luma < 0.45;
  const shift = (delta: number) =>
    `rgb(${clampByte(Math.round(r + delta))}, ${clampByte(Math.round(g + delta))}, ${clampByte(Math.round(b + delta))})`;
  return {
    top: shift(isDark ? 16 : 12),
    mid: `rgb(${r}, ${g}, ${b})`,
    bot: shift(isDark ? -14 : -18),
    frame: isDark ? "rgba(255,255,255,0.22)" : "rgba(15,23,42,0.16)",
    dark: isDark,
  };
};

const resolveGraphicTargetRgb = (spec?: string): [number, number, number] | null => {
  if (!spec || spec === "original" || spec === "gold") return null;
  const mappedHex = BACKDROP_GRAPHIC_COLOR_HEX[spec] || spec;
  return parseHexColorRgb(mappedHex);
};

const recoloredGraphicCache = new Map<string, HTMLCanvasElement>();
const getRecoloredBackdropCanvas = (
  bgImg: HTMLImageElement,
  colorSpec: string
): HTMLCanvasElement | null => {
  const targetRgb = resolveGraphicTargetRgb(colorSpec);
  if (!targetRgb) return null;
  const cacheKey = `${bgImg.src.slice(-48)}_${colorSpec}`;
  const cached = recoloredGraphicCache.get(cacheKey);
  if (cached) return cached;

  const maxSide = 1080;
  const natW = Math.max(1, bgImg.naturalWidth || bgImg.width);
  const natH = Math.max(1, bgImg.naturalHeight || bgImg.height);
  const scale = Math.min(1, maxSide / Math.max(natW, natH));
  const cw = Math.max(16, Math.round(natW * scale));
  const ch = Math.max(16, Math.round(natH * scale));

  const c = document.createElement("canvas");
  c.width = cw;
  c.height = ch;
  const ctx = c.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(bgImg, 0, 0, cw, ch);

  const imgData = ctx.getImageData(0, 0, cw, ch);
  const d = imgData.data;
  const [tr, tg, tb] = targetRgb;
  const targetLuma = (0.299 * tr + 0.587 * tg + 0.114 * tb) / 255;

  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] === 0) continue;
    const luma = (0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]) / 255;
    if (targetLuma < 0.18) {
      // Deep obsidian/ink tones keep subtle bevel highlights readable
      const bevel = Math.pow(luma, 1.15) * 62;
      d[i] = clampByte(tr + bevel * 0.72);
      d[i + 1] = clampByte(tg + bevel * 0.76);
      d[i + 2] = clampByte(tb + bevel * 0.85);
    } else if (targetLuma > 0.92) {
      // Pearl white tones preserve subtle interior engraving depth
      const shade = 0.78 + 0.22 * luma;
      d[i] = clampByte(tr * shade);
      d[i + 1] = clampByte(tg * shade);
      d[i + 2] = clampByte(tb * shade);
    } else {
      // Metallic / rich chromatic tones preserve full 3D bevel highlights & dark engraving
      const shade = 0.34 + 0.88 * Math.pow(luma, 0.92);
      const glint = luma > 0.86 ? (luma - 0.86) * 260 : 0;
      d[i] = clampByte(tr * shade + glint);
      d[i + 1] = clampByte(tg * shade + glint);
      d[i + 2] = clampByte(tb * shade + glint);
    }
  }

  ctx.putImageData(imgData, 0, 0);
  if (recoloredGraphicCache.size >= 10) {
    const first = recoloredGraphicCache.keys().next().value;
    if (first) recoloredGraphicCache.delete(first);
  }
  recoloredGraphicCache.set(cacheKey, c);
  return c;
};

const drawStudioBackdropOnCanvas = async (
  ctx: CanvasRenderingContext2D,
  outW: number,
  outH: number,
  options: GalleryStudioOptions
): Promise<void> => {
  const theme = options.customBackdropColor
    ? deriveStudioPaletteFromHex(options.customBackdropColor)
    : BACKDROP_THEMES_PALETTE[options.backdropTheme || "ivory"] || BACKDROP_THEMES_PALETTE.ivory;

  const grad = ctx.createLinearGradient(0, 0, 0, outH);
  grad.addColorStop(0, theme.top);
  grad.addColorStop(0.55, theme.mid);
  grad.addColorStop(1, theme.bot);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, outW, outH);

  // Subtle ambient studio spotlight
  const spot = ctx.createRadialGradient(
    outW * 0.5,
    outH * 0.42,
    outW * 0.08,
    outW * 0.5,
    outH * 0.45,
    Math.max(outW, outH) * 0.7
  );
  spot.addColorStop(0, theme.dark ? "rgba(255,255,255,0.08)" : "rgba(255,255,255,0.45)");
  spot.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = spot;
  ctx.fillRect(0, 0, outW, outH);

  // Backdrop photo layer (User custom or built-in showroom backdrop)
  let bgImg: HTMLImageElement | null = null;
  const isCustomBg = Boolean(options.customBackdropImage);
  if (options.customBackdropImage) {
    try {
      bgImg = await loadCachedImage(options.customBackdropImage);
    } catch {
      bgImg = null;
    }
  } else {
    bgImg = await loadAttachedBackdropImage();
  }

  if (bgImg && bgImg.naturalWidth > 0) {
    const coverScale = Math.max(outW / bgImg.naturalWidth, outH / bgImg.naturalHeight);
    const dw = bgImg.naturalWidth * coverScale;
    const dh = bgImg.naturalHeight * coverScale;
    const dx = (outW - dw) / 2;
    const dy = (outH - dh) / 2;
    ctx.save();
    ctx.globalAlpha = clamp(
      options.backdropOpacity ?? (isCustomBg ? 0.92 : 0.68),
      0.08,
      1
    );
    const recolored =
      !isCustomBg && options.backdropGraphicColor && options.backdropGraphicColor !== "original"
        ? getRecoloredBackdropCanvas(bgImg, options.backdropGraphicColor)
        : null;
    ctx.drawImage(recolored || bgImg, dx, dy, dw, dh);

    // Optional studio color glaze when custom backdrop image is active + color tone picked
    if (isCustomBg && options.backdropGraphicColor && options.backdropGraphicColor !== "original") {
      const tintRgb = resolveGraphicTargetRgb(options.backdropGraphicColor);
      if (tintRgb) {
        ctx.globalCompositeOperation = "color";
        ctx.globalAlpha = 0.28;
        ctx.fillStyle = `rgb(${tintRgb[0]}, ${tintRgb[1]}, ${tintRgb[2]})`;
        ctx.fillRect(0, 0, outW, outH);
      }
    }
    ctx.restore();
  }

  // Vignette darkening around frame perimeter
  const vig = clamp((options.vignette ?? 12) / 100, 0, 0.65);
  if (vig > 0.01) {
    const vGrad = ctx.createRadialGradient(
      outW * 0.5,
      outH * 0.48,
      Math.min(outW, outH) * 0.32,
      outW * 0.5,
      outH * 0.5,
      Math.max(outW, outH) * 0.78
    );
    vGrad.addColorStop(0, "rgba(0,0,0,0)");
    vGrad.addColorStop(1, `rgba(10,12,18,${vig.toFixed(3)})`);
    ctx.fillStyle = vGrad;
    ctx.fillRect(0, 0, outW, outH);
  }

  // Luxury inner hairline border
  const pad = Math.round(outW * 0.022);
  ctx.strokeStyle = theme.frame;
  ctx.lineWidth = Math.max(2, Math.round(outW * 0.0025));
  ctx.strokeRect(pad, pad, outW - pad * 2, outH - pad * 2);
};

const backdropPreviewCache = new Map<string, string>();
export const renderStudioBackdropDataUrl = async (
  options: GalleryStudioOptions,
  origW = 1080,
  origH = 1350
): Promise<{ dataUrl: string; outW: number; outH: number }> => {
  const { outW, outH } = resolveStudioOutputDimensions(origW, origH, options);
  const key = JSON.stringify({
    outW,
    outH,
    th: options.backdropTheme,
    cc: options.customBackdropColor || "",
    gc: options.backdropGraphicColor || "original",
    op: options.backdropOpacity,
    vg: options.vignette ?? 12,
    cbLen: options.customBackdropImage?.length || 0,
    cbHead: options.customBackdropImage?.slice(0, 32) || "",
  });
  const hit = backdropPreviewCache.get(key);
  if (hit) return { dataUrl: hit, outW, outH };

  const canvas = document.createElement("canvas");
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext("2d")!;
  await drawStudioBackdropOnCanvas(ctx, outW, outH, options);
  const dataUrl = canvas.toDataURL("image/jpeg", 0.9);
  if (backdropPreviewCache.size > 12) {
    const first = backdropPreviewCache.keys().next().value;
    if (first) backdropPreviewCache.delete(first);
  }
  backdropPreviewCache.set(key, dataUrl);
  return { dataUrl, outW, outH };
};

// Barcode & Logo Overlay Generators (Shared cleanly by both Stage Layer 3 & Final Export)
const buildBarcodeOverlayCanvas = async (
  value: string,
  format: "qr" | "code128"
): Promise<HTMLCanvasElement | null> => {
  try {
    if (format === "code128") {
      const cleanVal = (value || "").replace(/[^\x20-\x7E]/g, "").trim().slice(0, 48) || DEFAULT_BARCODE_QR_URL;
      const c = document.createElement("canvas");
      JsBarcode(c, cleanVal, {
        format: "CODE128",
        lineColor: "#000000",
        background: "#ffffff",
        width: 2,
        height: 88,
        displayValue: false,
        margin: 0,
        marginLeft: 10,
        marginRight: 10,
        marginTop: 2,
        marginBottom: 2,
      });
      return c;
    }
    const qrDataUrl = await QRCode.toDataURL(value || DEFAULT_BARCODE_QR_URL, {
      width: 220,
      margin: 1,
      color: { dark: "#000000", light: "#ffffff" },
      errorCorrectionLevel: "M",
    });
    const img = await loadImageElement(qrDataUrl);
    const c = document.createElement("canvas");
    c.width = img.naturalWidth || 220;
    c.height = img.naturalHeight || 220;
    const cx = c.getContext("2d")!;
    cx.drawImage(img, 0, 0);
    return c;
  } catch {
    return null;
  }
};

export const renderCornerOverlayDataUrls = async (
  options: GalleryStudioOptions,
  settings?: Partial<AppSettings>
): Promise<{ barcodeDataUrl: string | null; logoDataUrl: string | null }> => {
  const linkValue =
    options.barcodeFormat === "code128"
      ? resolveLinearBarcodePayload({
          ...settings,
          customBarcodeQrLink:
            settings?.customBarcodeQrLink?.trim() ||
            settings?.receiptQrLink?.trim() ||
            DEFAULT_BARCODE_QR_URL,
        })
      : settings?.customBarcodeQrLink?.trim() ||
        settings?.receiptQrLink?.trim() ||
        DEFAULT_BARCODE_QR_URL;

  const [barcodeCanvas, logoDataUrl] = await Promise.all([
    options.showBarcode ? buildBarcodeOverlayCanvas(linkValue, options.barcodeFormat || "qr") : Promise.resolve(null),
    options.showLogo
      ? generateTintedLogoDataUrl(settings?.logo, 480, options.logoColor || "black")
      : Promise.resolve(null),
  ]);

  return {
    barcodeDataUrl: barcodeCanvas ? barcodeCanvas.toDataURL("image/png") : null,
    logoDataUrl: logoDataUrl || null,
  };
};

// =====================================================================
// 4. PUBLIC STUDIO APIS (PREPARED SUBJECT LAYER & FINAL COMPOSITOR)
// =====================================================================

export const prepareStudioSubject = async (
  originalDataUrl: string,
  options: GalleryStudioOptions,
  onAiProgress?: (info: AiCutoutProgressInfo) => void,
  bypassAiCooldown = false
): Promise<StudioPreparedSubject> => {
  const entry = await getOrBuildCutoutEntry(
    originalDataUrl,
    options,
    onAiProgress,
    bypassAiCooldown
  );
  const { outW, outH } = resolveStudioOutputDimensions(entry.origW, entry.origH, options);
  const placement = computeSubjectPlacement(
    outW,
    outH,
    entry.cutoutW,
    entry.cutoutH,
    options
  );
  return {
    cutoutDataUrl: entry.cutoutDataUrl,
    cutoutW: entry.cutoutW,
    cutoutH: entry.cutoutH,
    origW: entry.origW,
    origH: entry.origH,
    outW,
    outH,
    cropNorm: entry.cropNorm,
    subjectLayout: {
      outW,
      outH,
      subX: placement.subX,
      subY: placement.subY,
      subDrawW: placement.subDrawW,
      subDrawH: placement.subDrawH,
      origW: entry.origW,
      origH: entry.origH,
    },
    engineUsed: entry.engineUsed,
    usedFallback: entry.usedFallback,
    deviceUsed: entry.deviceUsed,
  };
};

export const composeStudioImage = async (
  originalDataUrl: string,
  options: GalleryStudioOptions,
  settings?: Partial<AppSettings>
): Promise<{ processedDataUrl: string; subjectLayout: StudioSubjectLayout }> => {
  const entry = await getOrBuildCutoutEntry(originalDataUrl, options);
  const { outW, outH } = resolveStudioOutputDimensions(entry.origW, entry.origH, options);
  const placement = computeSubjectPlacement(
    outW,
    outH,
    entry.cutoutW,
    entry.cutoutH,
    options
  );

  const canvas = document.createElement("canvas");
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext("2d")!;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";

  // Layer 1: Stationary Backdrop + Gradient + Vignette + Frame
  await drawStudioBackdropOnCanvas(ctx, outW, outH, options);

  // Layer 2: Positioned & Scaled Subject Cutout + Drop Shadow
  ctx.save();
  const shadowStrength = clamp((options.dropShadow ?? 44) / 100, 0, 1);
  if (options.removeBackground && shadowStrength > 0.02) {
    ctx.shadowColor = `rgba(10, 14, 24, ${(shadowStrength * 0.48).toFixed(3)})`;
    ctx.shadowBlur = Math.round(outW * 0.032 * (0.4 + shadowStrength));
    ctx.shadowOffsetX = Math.round(outW * 0.008);
    ctx.shadowOffsetY = Math.round(outH * 0.016);
  }
  ctx.drawImage(
    entry.cutoutCanvas,
    placement.subX,
    placement.subY,
    placement.subDrawW,
    placement.subDrawH
  );
  ctx.restore();

  // Layer 3: Stationary Corner Brand Overlays (Barcode bottom-left, Pure Black Logo bottom-right)
  const safePad = Math.round(outW * 0.045);

  if (options.showBarcode) {
    const linkValue =
      options.barcodeFormat === "code128"
        ? resolveLinearBarcodePayload({
            ...settings,
            customBarcodeQrLink:
              settings?.customBarcodeQrLink?.trim() ||
              settings?.receiptQrLink?.trim() ||
              DEFAULT_BARCODE_QR_URL,
          })
        : settings?.customBarcodeQrLink?.trim() ||
          settings?.receiptQrLink?.trim() ||
          DEFAULT_BARCODE_QR_URL;
    const bcCanvas = await buildBarcodeOverlayCanvas(
      linkValue,
      options.barcodeFormat || "qr"
    );
    if (bcCanvas) {
      const targetW =
        options.barcodeFormat === "code128"
          ? Math.round(outW * 0.22)
          : Math.round(outW * 0.135);
      const targetH = Math.round(targetW * (bcCanvas.height / Math.max(1, bcCanvas.width)));
      const boxPad = Math.round(outW * 0.012);
      const bx = safePad;
      const by = outH - safePad - targetH - boxPad * 2;

      ctx.save();
      ctx.fillStyle = "rgba(255,255,255,0.95)";
      ctx.shadowColor = "rgba(15,23,42,0.18)";
      ctx.shadowBlur = Math.round(outW * 0.015);
      ctx.beginPath();
      const r = Math.round(outW * 0.016);
      ctx.roundRect(bx, by, targetW + boxPad * 2, targetH + boxPad * 2, r);
      ctx.fill();
      ctx.restore();

      ctx.drawImage(bcCanvas, bx + boxPad, by + boxPad, targetW, targetH);
    }
  }

  let logoBottomOffset = safePad;
  if (options.showLogo) {
    try {
      const tintedLogoUrl = await generateTintedLogoDataUrl(
        settings?.logo,
        480,
        options.logoColor || "black"
      );
      if (tintedLogoUrl) {
        const logoImg = await loadCachedImage(tintedLogoUrl);
        if (logoImg.naturalWidth > 0) {
          const maxLogoW = Math.round(outW * 0.17);
          const maxLogoH = Math.round(outH * 0.12);
          const lScale = Math.min(
            maxLogoW / logoImg.naturalWidth,
            maxLogoH / Math.max(1, logoImg.naturalHeight)
          );
          const lw = Math.round(logoImg.naturalWidth * lScale);
          const lh = Math.round(logoImg.naturalHeight * lScale);
          const lx = outW - safePad - lw;
          const ly = outH - safePad - lh;
          ctx.drawImage(logoImg, lx, ly, lw, lh);
          logoBottomOffset = safePad + lh + Math.round(outH * 0.01);
        }
      }
    } catch {}
  }

  if (options.showShopName && settings?.appName?.trim()) {
    const themeMeta = options.customBackdropColor
      ? deriveStudioPaletteFromHex(options.customBackdropColor)
      : BACKDROP_THEMES_PALETTE[options.backdropTheme || "ivory"] || BACKDROP_THEMES_PALETTE.ivory;
    ctx.save();
    const fontSize = Math.max(20, Math.round(outW * 0.025));
    ctx.font = `700 ${fontSize}px "Cairo", "Tajawal", sans-serif`;
    ctx.textAlign = "right";
    ctx.textBaseline = "bottom";
    ctx.fillStyle = themeMeta.dark ? "rgba(251, 191, 36, 0.92)" : "rgba(15, 23, 42, 0.85)";
    ctx.fillText(settings.appName.trim(), outW - safePad, outH - logoBottomOffset);
    ctx.restore();
  }

  const fmt = options.exportFormat === "jpeg" ? "image/jpeg" : "image/png";
  const processedDataUrl = canvas.toDataURL(fmt, fmt === "image/jpeg" ? 0.92 : undefined);

  return {
    processedDataUrl,
    subjectLayout: {
      outW,
      outH,
      subX: placement.subX,
      subY: placement.subY,
      subDrawW: placement.subDrawW,
      subDrawH: placement.subDrawH,
      origW: entry.origW,
      origH: entry.origH,
    },
  };
};

// =====================================================================
// 5. WHATSAPP, CONTACTS, CALL LOG, EXPORT & NATIVE SHARE HELPERS
// =====================================================================

// Phone normalization is centralized in ./whatsappService.ts (re-exported above)

export const getAppCustomerRecipients = (
  orders: Order[],
  sales: SalesRecord[],
  manualCustomers: Customer[]
): WhatsAppRecipientEntry[] => {
  const byPhone = new Map<string, WhatsAppRecipientEntry>();

  const upsert = (name: string, phone: string, meta: string, ts: number) => {
    const cleanPhone = normalizeWhatsAppPhone(phone);
    if (!cleanPhone || cleanPhone.length < 7) return;
    const existing = byPhone.get(cleanPhone);
    if (!existing) {
      byPhone.set(cleanPhone, {
        id: `db_${cleanPhone}`,
        name: (name || "").trim() || phone.trim(),
        phone: phone.trim(),
        normalizedPhone: cleanPhone,
        source: "database",
        meta,
        timestamp: ts,
      });
    } else {
      if ((name || "").trim() && existing.name === existing.phone) {
        existing.name = name.trim();
      }
      if (ts > (existing.timestamp || 0)) {
        existing.timestamp = ts;
        existing.meta = meta;
      }
    }
  };

  for (const c of manualCustomers || []) {
    upsert(
      c.name,
      c.phone,
      c.notes ? `عميل مسجل · ${c.notes.slice(0, 30)}` : "عميل مسجل",
      new Date(c.lastModified || 0).getTime()
    );
  }
  for (const o of orders || []) {
    if (o.isDeleted || !o.phone) continue;
    upsert(
      o.customerName,
      o.phone,
      `طلب ${o.orderType || "تفصيل"}`,
      new Date(o.receivedDate || o.lastModified || 0).getTime()
    );
  }
  for (const s of sales || []) {
    if (s.isDeleted || !s.customerPhone) continue;
    upsert(
      s.customerName || "عميل مبيعات",
      s.customerPhone,
      `فاتورة مبيعات #${s.id.slice(-4)}`,
      new Date(s.date || 0).getTime()
    );
  }

  return Array.from(byPhone.values()).sort((a, b) =>
    a.name.localeCompare(b.name, "ar")
  );
};

export const recordRecentWhatsAppRecipient = (name: string, phone: string): void => {
  const normalized = normalizeWhatsAppPhone(phone);
  if (!normalized) return;
  try {
    const existingRaw = localStorage.getItem(RECENT_WA_CALLS_KEY);
    const list: WhatsAppRecipientEntry[] = existingRaw ? JSON.parse(existingRaw) : [];
    const filtered = list.filter((x) => x.normalizedPhone !== normalized);
    filtered.unshift({
      id: `recent_${normalized}_${Date.now()}`,
      name: (name || "").trim() || phone.trim(),
      phone: phone.trim(),
      normalizedPhone: normalized,
      source: "call_log",
      meta: "تواصل واتساب حديث",
      timestamp: Date.now(),
    });
    localStorage.setItem(RECENT_WA_CALLS_KEY, JSON.stringify(filtered.slice(0, 40)));
  } catch {}
};

export const loadCallLogRecipients = async (): Promise<{
  granted: boolean;
  isNativeAndroid: boolean;
  entries: WhatsAppRecipientEntry[];
}> => {
  let recentEntries: WhatsAppRecipientEntry[] = [];
  try {
    const raw = localStorage.getItem(RECENT_WA_CALLS_KEY);
    if (raw) recentEntries = JSON.parse(raw);
  } catch {}

  const nativeBg = getNativeBackgroundNotificationsPlugin();
  if (nativeBg?.getCallLogEntries) {
    try {
      const res = await nativeBg.getCallLogEntries();
      if (!res?.granted) {
        return { granted: false, isNativeAndroid: true, entries: recentEntries };
      }
      const mapped: WhatsAppRecipientEntry[] = [];
      const seen = new Set<string>();
      for (const item of res.entries || []) {
        const normalized = normalizeWhatsAppPhone(item.phone);
        if (!normalized || seen.has(normalized)) continue;
        seen.add(normalized);
        const typeLabel =
          item.type === "outgoing"
            ? "صادرة"
            : item.type === "missed"
            ? "فائتة"
            : "واردة";
        const dateStr = item.date
          ? new Date(item.date).toLocaleDateString("ar-EG", {
              month: "short",
              day: "numeric",
              hour: "2-digit",
              minute: "2-digit",
            })
          : "";
        mapped.push({
          id: `call_${item.id}_${normalized}`,
          name: item.name || item.phone,
          phone: item.phone,
          normalizedPhone: normalized,
          source: "call_log",
          meta: `${typeLabel}${dateStr ? ` · ${dateStr}` : ""}`,
          timestamp: item.date || 0,
        });
      }
      for (const r of recentEntries) {
        if (!seen.has(r.normalizedPhone)) mapped.push(r);
      }
      return { granted: true, isNativeAndroid: true, entries: mapped };
    } catch {
      return { granted: false, isNativeAndroid: true, entries: recentEntries };
    }
  }

  return { granted: true, isNativeAndroid: false, entries: recentEntries };
};

export const loadPhoneContactsRecipients = async (): Promise<{
  granted: boolean;
  isNativeAndroid: boolean;
  supportsWebPicker: boolean;
  entries: WhatsAppRecipientEntry[];
}> => {
  const supportsWebPicker =
    typeof navigator !== "undefined" &&
    "contacts" in navigator &&
    typeof (navigator as any).contacts?.select === "function";

  const nativeBg = getNativeBackgroundNotificationsPlugin();
  const iosBridge = getNativeIosBridgePlugin();
  const contactsBridge = nativeBg?.getPhoneContacts ? nativeBg : iosBridge?.getPhoneContacts ? iosBridge : null;

  if (contactsBridge?.getPhoneContacts) {
    try {
      const res = await contactsBridge.getPhoneContacts();
      if (!res?.granted) {
        return { granted: false, isNativeAndroid: true, supportsWebPicker, entries: [] };
      }
      const mapped: WhatsAppRecipientEntry[] = (res.contacts || [])
        .map((c) => {
          const normalized = normalizeWhatsAppPhone(c.phone);
          return {
            id: `contact_${c.id}_${normalized}`,
            name: c.name || c.phone,
            phone: c.phone,
            normalizedPhone: normalized,
            source: "contacts" as const,
            meta: "سجل الهاتف",
          };
        })
        .filter((x) => x.normalizedPhone.length >= 7);

      return { granted: true, isNativeAndroid: true, supportsWebPicker, entries: mapped };
    } catch {
      return { granted: false, isNativeAndroid: true, supportsWebPicker, entries: [] };
    }
  }

  return { granted: supportsWebPicker, isNativeAndroid: false, supportsWebPicker, entries: [] };
};

export const pickWebDeviceContacts = async (): Promise<WhatsAppRecipientEntry[]> => {
  if (
    typeof navigator === "undefined" ||
    !("contacts" in navigator) ||
    typeof (navigator as any).contacts?.select !== "function"
  ) {
    return [];
  }
  try {
    const picked = await (navigator as any).contacts.select(["name", "tel"], {
      multiple: true,
    });
    const result: WhatsAppRecipientEntry[] = [];
    const seen = new Set<string>();
    for (const c of picked || []) {
      const displayName = Array.isArray(c.name) ? c.name[0] || "" : String(c.name || "");
      const tels: string[] = Array.isArray(c.tel) ? c.tel : [];
      for (const t of tels) {
        const normalized = normalizeWhatsAppPhone(t);
        if (!normalized || normalized.length < 7 || seen.has(normalized)) continue;
        seen.add(normalized);
        result.push({
          id: `webc_${normalized}`,
          name: displayName || t,
          phone: t,
          normalizedPhone: normalized,
          source: "contacts",
          meta: "سجل الهاتف",
        });
      }
    }
    return result;
  } catch {
    return [];
  }
};

export const parseVcfContacts = (vcfText: string): WhatsAppRecipientEntry[] => {
  const cards = vcfText.split(/BEGIN:VCARD/i);
  const entries: WhatsAppRecipientEntry[] = [];
  const seen = new Set<string>();

  for (const card of cards) {
    if (!card.trim()) continue;
    const fnMatch = card.match(/^FN(?:;[^:]*)?:(.+)$/im);
    const nMatch = card.match(/^N(?:;[^:]*)?:([^;\r\n]*);?([^;\r\n]*)/im);
    const name =
      (fnMatch?.[1] || `${nMatch?.[2] || ""} ${nMatch?.[1] || ""}`)
        .replace(/\\,/g, ",")
        .trim() || "";

    const telRegex = /^TEL(?:;[^:]*)?:(.+)$/gim;
    let telMatch: RegExpExecArray | null;
    while ((telMatch = telRegex.exec(card)) !== null) {
      const rawPhone = telMatch[1].trim();
      const normalized = normalizeWhatsAppPhone(rawPhone);
      if (!normalized || normalized.length < 7 || seen.has(normalized)) continue;
      seen.add(normalized);
      entries.push({
        id: `vcf_${normalized}`,
        name: name || rawPhone,
        phone: rawPhone,
        normalizedPhone: normalized,
        source: "contacts",
        meta: "ملف جهات اتصال",
      });
    }
  }
  return entries;
};

export const dataUrlToBlob = (dataUrl: string): Blob => {
  try {
    const parts = dataUrl.split(",");
    const mime = parts[0]?.match(/:(.*?);/)?.[1] || "image/png";
    const binStr = atob(parts[1] || "");
    const bytes = new Uint8Array(binStr.length);
    for (let i = 0; i < binStr.length; i++) {
      bytes[i] = binStr.charCodeAt(i);
    }
    return new Blob([bytes], { type: mime });
  } catch {
    return new Blob([], { type: "image/png" });
  }
};

export const downloadGalleryImage = async (
  item: GalleryItem
): Promise<{ saved: boolean; message?: string }> => {
  const imageSrc = resolveGalleryItemImage(item);
  if (!imageSrc) {
    return { saved: false, message: "الصورة غير متوفرة حالياً للتنزيل." };
  }
  const safeName = (item.title || "tailor_work")
    .trim()
    .replace(/[^\w\u0600-\u06FF\s-]/g, "_");
  const isJpeg = imageSrc.startsWith("data:image/jpeg");
  const ext = isJpeg ? "jpg" : "png";
  const mimeType = isJpeg ? "image/jpeg" : "image/png";
  const fileName = `${safeName}_${item.id.slice(-4)}.${ext}`;

  if (Capacitor.isNativePlatform()) {
    const nativeBg = getNativeBackgroundNotificationsPlugin();
    if (Capacitor.getPlatform() === "android" && nativeBg?.saveImageToGallery) {
      try {
        const res = await nativeBg.saveImageToGallery({
          imageBase64: imageSrc,
          fileName,
          mimeType,
        });
        if (res?.saved) {
          return {
            saved: true,
            message: `تم حفظ الصورة في معرض الجهاز (${res.album || "Pictures/AndrewTailor"}).`,
          };
        }
      } catch {}
    }

    const iosBridge = getNativeIosBridgePlugin();
    if (Capacitor.getPlatform() === "ios" && iosBridge?.saveImageToGallery) {
      try {
        const res = await iosBridge.saveImageToGallery({
          imageBase64: imageSrc,
          fileName,
          mimeType,
        });
        if (res?.saved) {
          return {
            saved: true,
            message: `تم حفظ الصورة مباشرة في ألبوم ${res.album || "الصور (Photos)"} على الآيفون.`,
          };
        }
      } catch {}
    }

    const base64 = imageSrc.replace(/^data:image\/[^;]+;base64,/, "");
    await Filesystem.writeFile({ path: fileName, data: base64, directory: Directory.Cache });
    const { uri } = await Filesystem.getUri({ path: fileName, directory: Directory.Cache });
    await Share.share({
      title: item.title || "صورة عمل",
      url: uri,
      dialogTitle: "حفظ أو مشاركة الصورة",
    });
    return { saved: true, message: "تم تجهيز الصورة للحفظ أو المشاركة." };
  }

  if (isElectron()) {
    const ipc = getIpcRenderer();
    if (ipc) {
      try {
        const res = await ipc.invoke("save-gallery-image-desktop", {
          imageBase64: imageSrc,
          fileName,
          format: isJpeg ? "jpeg" : "png",
        });
        if (res?.canceled) return { saved: false };
        if (res?.saved) {
          return { saved: true, message: "تم حفظ الصورة على جهاز الكمبيوتر بنجاح." };
        }
      } catch {}
    }
  }

  const blob = dataUrlToBlob(imageSrc);
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.style.display = "none";
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return { saved: true, message: "تم تنزيل الصورة إلى جهازك." };
};

export const shareGalleryImageNativeOrWeb = async (
  item: GalleryItem
): Promise<boolean> => {
  const imageSrc = resolveGalleryItemImage(item);
  if (!imageSrc) return false;
  const isJpeg = imageSrc.startsWith("data:image/jpeg");
  const ext = isJpeg ? "jpg" : "png";
  const mime = isJpeg ? "image/jpeg" : "image/png";
  const fileName = `work_${item.id.slice(-6)}.${ext}`;

  if (Capacitor.isNativePlatform()) {
    try {
      const base64 = imageSrc.replace(/^data:image\/[^;]+;base64,/, "");
      await Filesystem.writeFile({ path: fileName, data: base64, directory: Directory.Cache });
      const { uri } = await Filesystem.getUri({ path: fileName, directory: Directory.Cache });
      await Share.share({
        title: item.title || "معرض الأعمال",
        text: item.title || "صورة من معرض الأعمال",
        url: uri,
        dialogTitle: "مشاركة الصورة",
      });
      return true;
    } catch {
      return false;
    }
  }

  try {
    const blob = dataUrlToBlob(item.processedImage);
    const file = new File([blob], fileName, { type: mime });
    if (
      typeof navigator !== "undefined" &&
      typeof navigator.canShare === "function" &&
      navigator.canShare({ files: [file] })
    ) {
      await navigator.share({
        title: item.title || "معرض الأعمال",
        text: item.title || "",
        files: [file],
      });
      return true;
    }
  } catch {}

  await downloadGalleryImage(item);
  return true;
};

const toDataUrlForDesktop = async (src: string): Promise<string> => {
  if (!src) return "";
  if (src.startsWith("data:image/")) return src;
  try {
    const img = await loadImageElement(src);
    const c = document.createElement("canvas");
    c.width = img.naturalWidth || img.width || 1080;
    c.height = img.naturalHeight || img.height || 1350;
    const cx = c.getContext("2d");
    if (cx) {
      cx.drawImage(img, 0, 0);
      return c.toDataURL("image/png");
    }
  } catch {}
  return src;
};

const formatAndroidWaMethodLabel = (method?: string): string => {
  if (method === "com.whatsapp.w4b") return "واتساب أعمال";
  if (method === "com.whatsapp") return "واتساب";
  return "نافذة المشاركة";
};

export interface GalleryWhatsAppSendResult {
  success: boolean;
  infoMessage: string;
  sentCount?: number;
  cancelled?: boolean;
  method?: string;
}

export const sendGalleryImageToWhatsApp = async (
  item: GalleryItem,
  recipientPhone: string,
  recipientName: string,
  caption: string,
  options?: { allowWithoutPhone?: boolean }
): Promise<GalleryWhatsAppSendResult> => {
  const imageSrc = resolveGalleryItemImage(item);
  if (!imageSrc) {
    return { success: false, infoMessage: "الصورة غير متوفرة حالياً للإرسال." };
  }

  const normalizedPhone = normalizeWhatsAppPhone(recipientPhone);
  if (!normalizedPhone && !options?.allowWithoutPhone) {
    return { success: false, infoMessage: "يرجى إدخال رقم هاتف صحيح." };
  }

  if (normalizedPhone) {
    recordRecentWhatsAppRecipient(recipientName, recipientPhone);
  }

  const env = getWhatsAppEnvironment();

  // 1. Android Native — direct Intent to WhatsApp / WhatsApp Business with ClipData permissions
  if (env === "android_native") {
    const nativeBg = getNativeBackgroundNotificationsPlugin();
    if (nativeBg?.shareImageToWhatsApp) {
      const res = await nativeBg.shareImageToWhatsApp({
        imageBase64: imageSrc,
        phone: normalizedPhone,
        caption,
      });
      if (res?.success) {
        const waLabel = formatAndroidWaMethodLabel(res.method);
        return {
          success: true,
          sentCount: 1,
          method: res.method || "android_native",
          infoMessage:
            res.method === "chooser"
              ? "تم فتح نافذة المشاركة لإرسال الصورة عبر واتساب."
              : `تم فتح ${waLabel} وإرفاق الصورة ${normalizedPhone ? "للعميل " : ""}بنجاح.`,
        };
      }
    }
    const ok = await shareGalleryImageNativeOrWeb(item);
    return {
      success: ok,
      sentCount: ok ? 1 : 0,
      method: "android_share_fallback",
      infoMessage: ok
        ? "تم تجهيز الصورة للمشاركة عبر واتساب."
        : "تعذر فتح نافذة المشاركة.",
    };
  }

  // 2. iOS Native — UIActivityViewController with pasteboard caption backup
  if (env === "ios_native") {
    const iosBridge = getNativeIosBridgePlugin();
    if (iosBridge?.shareImageToWhatsApp) {
      try {
        const res = await iosBridge.shareImageToWhatsApp({
          imageBase64: imageSrc,
          phone: normalizedPhone,
          caption,
        });
        if (res?.cancelled) {
          return {
            success: false,
            cancelled: true,
            sentCount: 0,
            method: "ios_activity_sheet",
            infoMessage: "تم إلغاء المشاركة.",
          };
        }
        if (res?.success) {
          return {
            success: true,
            sentCount: 1,
            method: res.method || "ios_activity_sheet",
            infoMessage: res.captionCopied
              ? "تمت مشاركة الصورة عبر قائمة الآيفون (تم نسخ الوصف أيضاً للصقه عند الحاجة)."
              : "تمت مشاركة الصورة عبر قائمة الآيفون بنجاح.",
          };
        }
      } catch {}
    }
    const ok = await shareGalleryImageNativeOrWeb(item);
    return {
      success: ok,
      sentCount: ok ? 1 : 0,
      method: "ios_share_fallback",
      infoMessage: ok
        ? "تم تجهيز الصورة للمشاركة عبر واتساب."
        : "تعذر فتح نافذة المشاركة.",
    };
  }

  // 3. Electron Desktop — native clipboard image + WhatsApp Desktop protocol or Web fallback
  if (env === "electron_desktop") {
    const ipc = getIpcRenderer();
    if (ipc) {
      try {
        const dataUrl = await toDataUrlForDesktop(imageSrc);
        const res = (await ipc.invoke("prepare-gallery-whatsapp-desktop", {
          images: [{ dataUrl, title: item.title || "model" }],
          phone: normalizedPhone,
          text: caption,
          openWhatsApp: true,
        })) as {
          success?: boolean;
          count?: number;
          clipboardMode?: string;
          method?: string;
        } | null;
        if (res?.success) {
          const targetLabel =
            res.method === "whatsapp_desktop_protocol"
              ? "واتساب سطح المكتب"
              : "واتساب ويب";
          return {
            success: true,
            sentCount: res.count || 1,
            method: res.method || "electron_desktop",
            infoMessage:
              res.clipboardMode === "image" || res.clipboardMode === "files"
                ? `تم نسخ الصورة وفتح ${targetLabel} — اضغط لصق (Ctrl+V) لإرسالها فوراً.`
                : `تم تجهيز الصورة وفتح مجلدها مع ${targetLabel} — اسحب الصورة وأرسلها.`,
          };
        }
      } catch {}
    }
  }

  // 4. Mobile Web / PWA — Web Share API sends file directly to WhatsApp app when supported
  if (env === "mobile_web") {
    try {
      const dataUrl = await toDataUrlForDesktop(imageSrc);
      const isJpeg = dataUrl.startsWith("data:image/jpeg");
      const file = new File(
        [dataUrlToBlob(dataUrl)],
        `model.${isJpeg ? "jpg" : "png"}`,
        { type: isJpeg ? "image/jpeg" : "image/png" }
      );
      if (
        typeof navigator !== "undefined" &&
        typeof navigator.canShare === "function" &&
        navigator.canShare({ files: [file] })
      ) {
        await navigator.share({
          title: item.title || "معرض الأعمال",
          text: caption,
          files: [file],
        });
        return {
          success: true,
          sentCount: 1,
          method: "mobile_web_share",
          infoMessage: "تم فتح المشاركة لإرسال الصورة عبر واتساب.",
        };
      }
    } catch (err: any) {
      if (String(err?.name || "") === "AbortError") {
        return {
          success: false,
          cancelled: true,
          sentCount: 0,
          method: "mobile_web_share",
          infoMessage: "تم إلغاء المشاركة.",
        };
      }
    }
  }

  // 5. Desktop Web (or fallback): copy PNG to clipboard or download, then open environment WhatsApp
  let copiedImage = false;
  try {
    if (
      typeof navigator !== "undefined" &&
      navigator.clipboard &&
      typeof (window as any).ClipboardItem !== "undefined"
    ) {
      let pngDataUrl = imageSrc;
      if (!pngDataUrl.startsWith("data:image/png")) {
        const img = await loadImageElement(imageSrc);
        const c = document.createElement("canvas");
        c.width = img.naturalWidth || img.width || 1080;
        c.height = img.naturalHeight || img.height || 1350;
        const cx = c.getContext("2d");
        if (cx) {
          cx.drawImage(img, 0, 0);
          pngDataUrl = c.toDataURL("image/png");
        }
      }
      const blob = dataUrlToBlob(pngDataUrl);
      const ClipboardItemCtor = (window as any).ClipboardItem;
      await navigator.clipboard.write([new ClipboardItemCtor({ "image/png": blob })]);
      copiedImage = true;
    }
  } catch {
    copiedImage = false;
  }

  if (!copiedImage) {
    await downloadGalleryImage(item);
  }

  await openWhatsAppChat({ phone: normalizedPhone, text: caption });

  return {
    success: true,
    sentCount: 1,
    method: env === "mobile_web" ? "mobile_api_fallback" : "desktop_web_clipboard",
    infoMessage: copiedImage
      ? "تم نسخ الصورة للحافظة وفتح محادثة واتساب — اضغط لصق (Ctrl+V) لإرسال الصورة فوراً."
      : "تم تنزيل الصورة وفتح محادثة واتساب — أرفق الصورة المحفوظة وأرسلها للعميل.",
  };
};

export const downloadGalleryImagesBatch = async (
  slides: Array<{ id: string; title: string; imageSrc: string }>
): Promise<{ savedCount: number; message: string }> => {
  const valid = slides.filter((s) => isValidGalleryImageSrc(s.imageSrc));
  if (valid.length === 0) {
    return { savedCount: 0, message: "لا توجد صور متاحة للتنزيل." };
  }
  let savedCount = 0;
  for (let i = 0; i < valid.length; i++) {
    const s = valid[i];
    const fakeItem: GalleryItem = {
      id: `${s.id}_${i + 1}`,
      title: `${s.title}_${i + 1}`,
      originalImage: s.imageSrc,
      processedImage: s.imageSrc,
      createdAt: new Date().toISOString(),
    };
    const res = await downloadGalleryImage(fakeItem);
    if (res.saved) savedCount++;
    if (i < valid.length - 1 && !Capacitor.isNativePlatform() && !isElectron()) {
      await new Promise((r) => setTimeout(r, 220));
    }
  }
  return {
    savedCount,
    message:
      savedCount > 0
        ? `تم حفظ ${savedCount} من ${valid.length} صور بنجاح.`
        : "تعذر حفظ الصور المختارة.",
  };
};

export const shareGalleryImagesBatchNativeOrWeb = async (
  slides: Array<{ id: string; title: string; imageSrc: string }>,
  shareTitle?: string,
  shareText?: string
): Promise<boolean> => {
  const valid = slides.filter((s) => isValidGalleryImageSrc(s.imageSrc));
  if (valid.length === 0) return false;
  if (valid.length === 1) {
    return shareGalleryImageNativeOrWeb({
      id: valid[0].id,
      title: shareTitle || valid[0].title,
      originalImage: valid[0].imageSrc,
      processedImage: valid[0].imageSrc,
      createdAt: new Date().toISOString(),
    });
  }

  const label = shareTitle || valid[0].title || "معرض الأعمال";
  const body = shareText || `${label} (${valid.length} صور)`;

  if (Capacitor.isNativePlatform()) {
    try {
      const stamp = Date.now();
      const uris: string[] = [];
      for (let i = 0; i < valid.length; i++) {
        const src = valid[i].imageSrc;
        const isJpeg = src.startsWith("data:image/jpeg");
        const ext = isJpeg ? "jpg" : "png";
        const fileName = `work_${stamp}_${i + 1}.${ext}`;
        const base64 = src.replace(/^data:image\/[^;]+;base64,/, "");
        await Filesystem.writeFile({ path: fileName, data: base64, directory: Directory.Cache });
        const { uri } = await Filesystem.getUri({ path: fileName, directory: Directory.Cache });
        uris.push(uri);
      }
      await Share.share({
        title: label,
        text: body,
        files: uris,
        dialogTitle: "مشاركة مجموعة الصور",
      });
      return true;
    } catch {
      return false;
    }
  }

  try {
    const files = valid.map((s, idx) => {
      const isJpeg = s.imageSrc.startsWith("data:image/jpeg");
      const ext = isJpeg ? "jpg" : "png";
      const mime = isJpeg ? "image/jpeg" : "image/png";
      const blob = dataUrlToBlob(s.imageSrc);
      return new File([blob], `model_${idx + 1}.${ext}`, { type: mime });
    });
    if (
      typeof navigator !== "undefined" &&
      typeof navigator.canShare === "function" &&
      navigator.canShare({ files })
    ) {
      await navigator.share({
        title: label,
        text: body,
        files,
      });
      return true;
    }
  } catch (err: any) {
    if (String(err?.name || "") === "AbortError") return true;
  }

  await downloadGalleryImagesBatch(valid);
  return true;
};

export const sendGalleryImagesToWhatsApp = async (
  slides: Array<{ id: string; title: string; imageSrc: string }>,
  recipientPhone: string,
  recipientName: string,
  caption: string,
  options?: { allowWithoutPhone?: boolean }
): Promise<GalleryWhatsAppSendResult & { sentCount: number }> => {
  const valid = slides.filter((s) => isValidGalleryImageSrc(s.imageSrc));
  if (valid.length === 0) {
    return {
      success: false,
      infoMessage: "لا توجد صور صالحة للإرسال حالياً.",
      sentCount: 0,
    };
  }

  if (valid.length === 1) {
    const res = await sendGalleryImageToWhatsApp(
      {
        id: valid[0].id,
        title: valid[0].title,
        originalImage: valid[0].imageSrc,
        processedImage: valid[0].imageSrc,
        createdAt: new Date().toISOString(),
      },
      recipientPhone,
      recipientName,
      caption,
      options
    );
    return { ...res, sentCount: res.sentCount ?? (res.success ? 1 : 0) };
  }

  const normalizedPhone = normalizeWhatsAppPhone(recipientPhone);
  if (!normalizedPhone && !options?.allowWithoutPhone) {
    return {
      success: false,
      infoMessage: "يرجى إدخال رقم هاتف صحيح.",
      sentCount: 0,
    };
  }

  if (normalizedPhone) {
    recordRecentWhatsAppRecipient(recipientName, recipientPhone);
  }

  const env = getWhatsAppEnvironment();
  const imagesBase64 = valid.map((v) => v.imageSrc);

  // 1. Android Native — ACTION_SEND_MULTIPLE with ClipData URI permissions
  if (env === "android_native") {
    const nativeBg = getNativeBackgroundNotificationsPlugin();
    if (nativeBg?.shareImagesToWhatsApp) {
      const res = await nativeBg.shareImagesToWhatsApp({
        imagesBase64,
        phone: normalizedPhone,
        caption,
      });
      if (res?.success) {
        const waLabel = formatAndroidWaMethodLabel(res.method);
        const count = res.count || valid.length;
        return {
          success: true,
          sentCount: count,
          method: res.method || "android_native",
          infoMessage:
            res.method === "chooser"
              ? `تم فتح نافذة المشاركة لإرسال ${count} صور دفعة واحدة عبر واتساب.`
              : `تم فتح ${waLabel} وإرفاق ${count} صور دفعة واحدة ${normalizedPhone ? "للعميل " : ""}بنجاح.`,
        };
      }
    }
    const ok = await shareGalleryImagesBatchNativeOrWeb(
      valid,
      valid[0].title,
      caption
    );
    return {
      success: ok,
      sentCount: ok ? valid.length : 0,
      method: "android_share_fallback",
      infoMessage: ok
        ? `تم تجهيز ${valid.length} صور للمشاركة دفعة واحدة عبر واتساب.`
        : "تعذر فتح نافذة المشاركة.",
    };
  }

  // 2. iOS Native — UIActivityViewController batch share + pasteboard caption backup
  if (env === "ios_native") {
    const iosBridge = getNativeIosBridgePlugin();
    if (iosBridge?.shareImagesToWhatsApp) {
      try {
        const res = await iosBridge.shareImagesToWhatsApp({
          imagesBase64,
          phone: normalizedPhone,
          caption,
        });
        if (res?.cancelled) {
          return {
            success: false,
            cancelled: true,
            sentCount: 0,
            method: "ios_activity_sheet",
            infoMessage: "تم إلغاء المشاركة.",
          };
        }
        if (res?.success) {
          const count = res.count || valid.length;
          return {
            success: true,
            sentCount: count,
            method: res.method || "ios_activity_sheet",
            infoMessage: res.captionCopied
              ? `تمت مشاركة ${count} صور دفعة واحدة عبر قائمة الآيفون (تم نسخ الوصف أيضاً للصقه عند الحاجة).`
              : `تمت مشاركة ${count} صور دفعة واحدة عبر قائمة الآيفون بنجاح.`,
          };
        }
      } catch {}
    }
    const ok = await shareGalleryImagesBatchNativeOrWeb(
      valid,
      valid[0].title,
      caption
    );
    return {
      success: ok,
      sentCount: ok ? valid.length : 0,
      method: "ios_share_fallback",
      infoMessage: ok
        ? `تم تجهيز ${valid.length} صور للمشاركة دفعة واحدة عبر واتساب.`
        : "تعذر فتح نافذة المشاركة.",
    };
  }

  // 3. Electron Desktop — Windows clipboard file-drop list (Ctrl+V sends ALL images together!)
  if (env === "electron_desktop") {
    const ipc = getIpcRenderer();
    if (ipc) {
      try {
        const prepared = await Promise.all(
          valid.map(async (v) => ({
            dataUrl: await toDataUrlForDesktop(v.imageSrc),
            title: v.title || "model",
          }))
        );
        const res = (await ipc.invoke("prepare-gallery-whatsapp-desktop", {
          images: prepared,
          phone: normalizedPhone,
          text: caption,
          openWhatsApp: true,
        })) as {
          success?: boolean;
          count?: number;
          clipboardMode?: string;
          method?: string;
        } | null;
        if (res?.success) {
          const count = res.count || valid.length;
          const targetLabel =
            res.method === "whatsapp_desktop_protocol"
              ? "واتساب سطح المكتب"
              : "واتساب ويب";
          return {
            success: true,
            sentCount: count,
            method: res.method || "electron_desktop",
            infoMessage:
              res.clipboardMode === "files"
                ? `تم نسخ ${count} صور دفعة واحدة وفتح ${targetLabel} — اضغط لصق (Ctrl+V) لإرسالها كلها معاً.`
                : `تم تجهيز ${count} صور وفتح مجلدها مع ${targetLabel} — حددها واسحبها لإرسالها دفعة واحدة.`,
          };
        }
      } catch {}
    }
  }

  // 4. Mobile Web / PWA — Web Share API supports sending multiple files straight to WhatsApp
  if (env === "mobile_web") {
    try {
      const files = await Promise.all(
        valid.map(async (s, idx) => {
          const dataUrl = await toDataUrlForDesktop(s.imageSrc);
          const isJpeg = dataUrl.startsWith("data:image/jpeg");
          const ext = isJpeg ? "jpg" : "png";
          const mime = isJpeg ? "image/jpeg" : "image/png";
          return new File([dataUrlToBlob(dataUrl)], `model_${idx + 1}.${ext}`, {
            type: mime,
          });
        })
      );
      if (
        typeof navigator !== "undefined" &&
        typeof navigator.canShare === "function" &&
        navigator.canShare({ files })
      ) {
        await navigator.share({
          title: valid[0].title,
          text: caption,
          files,
        });
        return {
          success: true,
          sentCount: valid.length,
          method: "mobile_web_share",
          infoMessage: `تم فتح المشاركة لإرسال ${valid.length} صور دفعة واحدة.`,
        };
      }
    } catch (err: any) {
      if (String(err?.name || "") === "AbortError") {
        return {
          success: false,
          cancelled: true,
          sentCount: 0,
          method: "mobile_web_share",
          infoMessage: "تم إلغاء المشاركة.",
        };
      }
    }
  }

  // 5. Desktop Web / fallback: download all images cleanly & open environment-specific WhatsApp chat
  const dlRes = await downloadGalleryImagesBatch(valid);
  await openWhatsAppChat({ phone: normalizedPhone, text: caption });

  return {
    success: true,
    sentCount: dlRes.savedCount,
    method: env === "mobile_web" ? "mobile_api_fallback" : "desktop_web_download",
    infoMessage: `تم تنزيل ${dlRes.savedCount} صور وفتح محادثة واتساب — اسحب الصور المحفوظة وأرفقها دفعة واحدة للعميل.`,
  };
};
