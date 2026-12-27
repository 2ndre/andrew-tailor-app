/**
 * Unified Logo Mask, Transparency Extraction, Smoothing & Print Processing Service
 * - Removes solid/white/dark/noisy backgrounds cleanly and leaves pure transparent alpha background
 * - Crops excess padding, enlarges artwork smoothly with high-quality resampling, and sharpens edges
 * - Produces:
 *   1) Clean Alpha Mask PNG (for CSS mask-image gold gradient in Header, LockScreen, Loading, Welcome, Splash)
 *   2) Pure Dark Black (#000000) Transparent PNG (for ALL Print & Print Preview templates)
 *   3) Masked Amber-Gold External Icon PNG (for Home Screen, PWA, Shortcuts, Favicon, Notifications)
 */

const BOOT_MASK_CACHE_KEY = "andrew_boot_logo_mask";

const cleanMaskCache = new Map<string, string>();
const blackPrintCache = new Map<string, string>();
const tintedLogoCache = new Map<string, string>();
const externalIconCache = new Map<string, string>();
const inflightPromises = new Map<string, Promise<string>>();

const MAX_CACHE_ENTRIES = 24;

function trimCache(map: Map<string, string>) {
  if (map.size > MAX_CACHE_ENTRIES) {
    const firstKey = map.keys().next().value;
    if (firstKey !== undefined) {
      map.delete(firstKey);
    }
  }
}

export function normalizeLogoSource(src?: string): string {
  const trimmed = (src || "").trim();
  if (!trimmed || trimmed === "./logo.png" || trimmed === "logo.png") {
    return "/logo.png";
  }
  return trimmed;
}

export function invalidateLogoMaskCache(src?: string): void {
  if (!src) {
    cleanMaskCache.clear();
    blackPrintCache.clear();
    tintedLogoCache.clear();
    externalIconCache.clear();
    return;
  }
  const key = normalizeLogoSource(src);
  cleanMaskCache.delete(key);
  blackPrintCache.delete(key);
  for (const k of Array.from(tintedLogoCache.keys())) {
    if (k.startsWith(`${key}|`)) tintedLogoCache.delete(k);
  }
  externalIconCache.delete(key);
}

export function getCachedCleanLogoMask(src?: string): string | null {
  const key = normalizeLogoSource(src);
  return cleanMaskCache.get(key) || null;
}

export function getCachedPrintBlackLogo(src?: string): string | null {
  const key = normalizeLogoSource(src);
  return blackPrintCache.get(key) || null;
}

export function saveBootMaskedLogoCache(maskedPngDataUrl: string): void {
  if (typeof localStorage === "undefined") return;
  try {
    if (!maskedPngDataUrl) {
      localStorage.removeItem(BOOT_MASK_CACHE_KEY);
      return;
    }
    // Only store if reasonably sized (< 350KB) so localStorage quota is never exceeded
    if (maskedPngDataUrl.length < 360000) {
      localStorage.setItem(BOOT_MASK_CACHE_KEY, maskedPngDataUrl);
    }
  } catch {}
}

function loadImageElement(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    if (typeof Image === "undefined" || !src) {
      resolve(null);
      return;
    }
    const img = new Image();
    img.crossOrigin = "anonymous";
    let settled = false;
    const done = (result: HTMLImageElement | null) => {
      if (settled) return;
      settled = true;
      resolve(result);
    };
    const timer = setTimeout(() => done(null), 6000);
    img.onload = () => {
      clearTimeout(timer);
      done(img.naturalWidth > 0 ? img : null);
    };
    img.onerror = () => {
      clearTimeout(timer);
      done(null);
    };
    img.src = src;
  });
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Core mask extractor:
 * Strips opaque/solid/white/dark backgrounds, removes isolated 1px speckles,
 * crops tightly to artwork bounds, upscales to `outputSize`, and smooths/clarifies edges.
 */
function processImageToCleanMaskCanvas(
  img: HTMLImageElement,
  outputSize: number
): HTMLCanvasElement | null {
  const natW = Math.max(1, img.naturalWidth || img.width || 256);
  const natH = Math.max(1, img.naturalHeight || img.height || 256);

  // Limit intermediate analysis dimension for crisp speed & accuracy
  const maxWorkSide = 768;
  const workScale = Math.min(1, maxWorkSide / Math.max(natW, natH));
  const w = Math.max(2, Math.round(natW * workScale));
  const h = Math.max(2, Math.round(natH * workScale));

  const workCanvas = document.createElement("canvas");
  workCanvas.width = w;
  workCanvas.height = h;
  const workCtx = workCanvas.getContext("2d", { willReadFrequently: true });
  if (!workCtx) return null;

  workCtx.imageSmoothingEnabled = true;
  workCtx.imageSmoothingQuality = "high";
  workCtx.clearRect(0, 0, w, h);
  workCtx.drawImage(img, 0, 0, w, h);

  let imgData: ImageData;
  try {
    imgData = workCtx.getImageData(0, 0, w, h);
  } catch {
    return null;
  }

  const data = imgData.data;

  // 1. Check whether the image already has a real transparent background
  let borderTotal = 0;
  let borderTransparent = 0;
  const stepX = Math.max(1, Math.floor(w / 64));
  const stepY = Math.max(1, Math.floor(h / 64));

  const borderSamples: { r: number; g: number; b: number; a: number }[] = [];
  for (let x = 0; x < w; x += stepX) {
    for (const y of [0, Math.min(h - 1, 1), Math.max(0, h - 2), h - 1]) {
      const idx = (y * w + x) * 4;
      const a = data[idx + 3];
      borderTotal++;
      if (a < 25) borderTransparent++;
      borderSamples.push({ r: data[idx], g: data[idx + 1], b: data[idx + 2], a });
    }
  }
  for (let y = 0; y < h; y += stepY) {
    for (const x of [0, Math.min(w - 1, 1), Math.max(0, w - 2), w - 1]) {
      const idx = (y * w + x) * 4;
      const a = data[idx + 3];
      borderTotal++;
      if (a < 25) borderTransparent++;
      borderSamples.push({ r: data[idx], g: data[idx + 1], b: data[idx + 2], a });
    }
  }

  let gridTotal = 0;
  let gridTransparent = 0;
  for (let y = 0; y < h; y += 4) {
    for (let x = 0; x < w; x += 4) {
      gridTotal++;
      if (data[(y * w + x) * 4 + 3] < 25) gridTransparent++;
    }
  }

  const hasExistingTransparency =
    borderTotal > 0 &&
    borderTransparent / borderTotal >= 0.25 &&
    gridTotal > 0 &&
    gridTransparent / gridTotal >= 0.02;

  if (hasExistingTransparency) {
    // Check if the transparent image wraps an opaque rounded-square/circle card badge (e.g. dark #0f172a or white #fff card)
    let bMinX = w, bMinY = h, bMaxX = -1, bMaxY = -1;
    let opaqueCount = 0;
    let pureBlackCount = 0;
    const innerBuckets = new Map<string, { count: number; sumR: number; sumG: number; sumB: number }>();

    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const idx = (y * w + x) * 4;
        const a = data[idx + 3];
        if (a >= 30) {
          opaqueCount++;
          if (x < bMinX) bMinX = x;
          if (x > bMaxX) bMaxX = x;
          if (y < bMinY) bMinY = y;
          if (y > bMaxY) bMaxY = y;
          const r = data[idx], g = data[idx + 1], b = data[idx + 2];
          if (r <= 14 && g <= 14 && b <= 14) pureBlackCount++;
          const key = `${r >> 4}-${g >> 4}-${b >> 4}`;
          const bkt = innerBuckets.get(key) || { count: 0, sumR: 0, sumG: 0, sumB: 0 };
          bkt.count++;
          bkt.sumR += r;
          bkt.sumG += g;
          bkt.sumB += b;
          innerBuckets.set(key, bkt);
        }
      }
    }

    const boxArea = bMaxX >= bMinX && bMaxY >= bMinY ? (bMaxX - bMinX + 1) * (bMaxY - bMinY + 1) : w * h;
    const fillRatio = opaqueCount / Math.max(1, boxArea);
    const isAlreadyPureBlackMask = opaqueCount > 0 && pureBlackCount / opaqueCount > 0.92;

    let cardR = 0, cardG = 0, cardB = 0, cardBest = 0;
    for (const bkt of innerBuckets.values()) {
      if (bkt.count > cardBest) {
        cardBest = bkt.count;
        cardR = Math.round(bkt.sumR / bkt.count);
        cardG = Math.round(bkt.sumG / bkt.count);
        cardB = Math.round(bkt.sumB / bkt.count);
      }
    }
    const cardDomRatio = opaqueCount > 0 ? cardBest / opaqueCount : 0;
    const cardSat = Math.max(cardR, cardG, cardB) - Math.min(cardR, cardG, cardB);

    let contrastingCount = 0;
    if (!isAlreadyPureBlackMask && fillRatio >= 0.68 && cardDomRatio >= 0.45 && cardSat <= 55) {
      for (let i = 0; i < data.length; i += 4) {
        if (data[i + 3] < 30) continue;
        const dr = data[i] - cardR, dg = data[i + 1] - cardG, db = data[i + 2] - cardB;
        if (dr * dr + dg * dg + db * db >= 48 * 48) contrastingCount++;
      }
    }

    const hasEmbeddedCardBadge =
      !isAlreadyPureBlackMask &&
      fillRatio >= 0.68 &&
      cardDomRatio >= 0.45 &&
      cardSat <= 55 &&
      opaqueCount > 0 &&
      contrastingCount / opaqueCount >= 0.03;

    if (hasEmbeddedCardBadge) {
      // Strip the neutral dark/white rounded-square or square card background, keeping the artwork inside
      for (let i = 0; i < data.length; i += 4) {
        const a = data[i + 3];
        if (a < 16) {
          data[i + 3] = 0;
          continue;
        }
        const r = data[i], g = data[i + 1], b = data[i + 2];
        const dist = Math.sqrt((r - cardR) * (r - cardR) + (g - cardG) * (g - cardG) + (b - cardB) * (b - cardB));
        const sat = Math.max(r, g, b) - Math.min(r, g, b);
        const chromaBoost = sat > 32 ? (sat - 32) * 1.1 : 0;
        const effectiveDist = dist + chromaBoost;
        if (effectiveDist <= 32) {
          data[i + 3] = 0;
        } else if (effectiveDist < 78) {
          data[i + 3] = Math.round(smoothstep(32, 78, effectiveDist) * a);
        } else {
          data[i + 3] = a > 180 ? 255 : Math.round(smoothstep(16, 180, a) * 255);
        }
      }
    } else {
      // Clean faint white/gray edge halos and strengthen interior silhouette clarity
      for (let i = 0; i < data.length; i += 4) {
        const r = data[i];
        const g = data[i + 1];
        const b = data[i + 2];
        const a = data[i + 3];

        if (a < 14) {
          data[i + 3] = 0;
          continue;
        }

        // Faint near-white translucent fringe cleanup
        const minRgb = Math.min(r, g, b);
        const maxRgb = Math.max(r, g, b);
        if (a < 85 && minRgb > 230 && maxRgb - minRgb < 18) {
          data[i + 3] = 0;
          continue;
        }

        // Clarify strokes while keeping smooth anti-aliasing
        data[i + 3] = Math.round(smoothstep(14, 170, a) * 255);
      }
    }
  } else {
    // 2. Universal Border Flood-Fill Background Removal for any solid/opaque background (white, gray, dark, colored)
    const buckets = new Map<string, { count: number; sumR: number; sumG: number; sumB: number }>();
    for (const s of borderSamples) {
      if (s.a < 30) continue;
      const key = `${s.r >> 4}-${s.g >> 4}-${s.b >> 4}`;
      const bkt = buckets.get(key) || { count: 0, sumR: 0, sumG: 0, sumB: 0 };
      bkt.count++;
      bkt.sumR += s.r;
      bkt.sumG += s.g;
      bkt.sumB += s.b;
      buckets.set(key, bkt);
    }

    let bgR = 255, bgG = 255, bgB = 255;
    let bestCount = -1;
    for (const bkt of buckets.values()) {
      if (bkt.count > bestCount) {
        bestCount = bkt.count;
        bgR = Math.round(bkt.sumR / bkt.count);
        bgG = Math.round(bkt.sumG / bkt.count);
        bgB = Math.round(bkt.sumB / bkt.count);
      }
    }

    const totalPx = w * h;
    const visited = new Uint8Array(totalPx);
    const isBg = new Uint8Array(totalPx);
    const queue = new Int32Array(totalPx);
    let head = 0;
    let tail = 0;

    const isCloseToBg = (idx4: number, tol: number): boolean => {
      const a = data[idx4 + 3];
      if (a < 20) return true;
      const dr = data[idx4] - bgR;
      const dg = data[idx4 + 1] - bgG;
      const db = data[idx4 + 2] - bgB;
      const sat = Math.max(data[idx4], data[idx4 + 1], data[idx4 + 2]) - Math.min(data[idx4], data[idx4 + 1], data[idx4 + 2]);
      // If pixel has high saturation (colored ink / gold artwork), do not flood fill it
      if (sat > 40 && dr * dr + dg * dg + db * db > 65 * 65) return false;
      return dr * dr + dg * dg + db * db <= tol * tol;
    };

    // Seed flood fill from all 4 borders
    for (let x = 0; x < w; x++) {
      for (const y of [0, h - 1]) {
        const p = y * w + x;
        if (!visited[p] && isCloseToBg(p * 4, 75)) {
          visited[p] = 1;
          isBg[p] = 1;
          queue[tail++] = p;
        }
      }
    }
    for (let y = 0; y < h; y++) {
      for (const x of [0, w - 1]) {
        const p = y * w + x;
        if (!visited[p] && isCloseToBg(p * 4, 75)) {
          visited[p] = 1;
          isBg[p] = 1;
          queue[tail++] = p;
        }
      }
    }

    while (head < tail) {
      const p = queue[head++];
      const px = p % w;
      const py = (p - px) / w;

      const neighbors = [
        px > 0 ? p - 1 : -1,
        px < w - 1 ? p + 1 : -1,
        py > 0 ? p - w : -1,
        py < h - 1 ? p + w : -1,
      ];
      for (const n of neighbors) {
        if (n >= 0 && !visited[n]) {
          visited[n] = 1;
          if (isCloseToBg(n * 4, 70)) {
            isBg[n] = 1;
            queue[tail++] = n;
          }
        }
      }
    }

    for (let p = 0; p < totalPx; p++) {
      const i = p * 4;
      if (isBg[p]) {
        data[i + 3] = 0;
        continue;
      }
      const a = data[i + 3];
      if (a < 18) {
        data[i + 3] = 0;
      } else {
        const dr = data[i] - bgR, dg = data[i + 1] - bgG, db = data[i + 2] - bgB;
        const dist = Math.sqrt(dr * dr + dg * dg + db * db);
        const sat = Math.max(data[i], data[i+1], data[i+2]) - Math.min(data[i], data[i+1], data[i+2]);
        if (dist <= 38 && sat < 30) {
          data[i + 3] = 0;
        } else {
          data[i + 3] = Math.round(smoothstep(18, 160, a) * 255);
        }
      }
    }
  }

  // 3. Remove isolated 1px speckles without harming Arabic dots or fine details
  const cleanedAlpha = new Uint8ClampedArray(w * h);
  for (let p = 0; p < w * h; p++) {
    cleanedAlpha[p] = data[p * 4 + 3];
  }

  let minX = w;
  let minY = h;
  let maxX = -1;
  let maxY = -1;

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const p = y * w + x;
      const a = cleanedAlpha[p];
      if (a <= 14) {
        data[p * 4 + 3] = 0;
        continue;
      }

      let activeNeighbors = 0;
      for (let ky = -1; ky <= 1; ky++) {
        const ny = y + ky;
        if (ny < 0 || ny >= h) continue;
        for (let kx = -1; kx <= 1; kx++) {
          if (kx === 0 && ky === 0) continue;
          const nx = x + kx;
          if (nx < 0 || nx >= w) continue;
          if (cleanedAlpha[ny * w + nx] > 18) activeNeighbors++;
        }
      }

      if (activeNeighbors === 0 && a < 200) {
        data[p * 4 + 3] = 0;
        continue;
      }

      if (data[p * 4 + 3] > 20) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  workCtx.putImageData(imgData, 0, 0);

  if (maxX < minX || maxY < minY) {
    // Fallback if empty: draw original into output canvas
    const fallbackCanvas = document.createElement("canvas");
    fallbackCanvas.width = outputSize;
    fallbackCanvas.height = outputSize;
    const fctx = fallbackCanvas.getContext("2d");
    if (fctx) {
      fctx.drawImage(img, 0, 0, outputSize, outputSize);
    }
    return fallbackCanvas;
  }

  // 4. Crop tightly to artwork bounding box and enlarge cleanly onto high-res output canvas
  const cropW = Math.max(1, maxX - minX + 1);
  const cropH = Math.max(1, maxY - minY + 1);

  const outCanvas = document.createElement("canvas");
  outCanvas.width = outputSize;
  outCanvas.height = outputSize;
  const outCtx = outCanvas.getContext("2d", { willReadFrequently: true });
  if (!outCtx) return workCanvas;

  outCtx.imageSmoothingEnabled = true;
  outCtx.imageSmoothingQuality = "high";
  outCtx.clearRect(0, 0, outputSize, outputSize);

  // Enlarge artwork to fill 94% of output canvas cleanly with 3% breathing padding
  const targetSpan = Math.round(outputSize * 0.94);
  const scale = targetSpan / Math.max(cropW, cropH);
  const drawW = Math.max(1, Math.round(cropW * scale));
  const drawH = Math.max(1, Math.round(cropH * scale));
  const offsetX = Math.round((outputSize - drawW) / 2);
  const offsetY = Math.round((outputSize - drawH) / 2);

  outCtx.drawImage(
    workCanvas,
    minX,
    minY,
    cropW,
    cropH,
    offsetX,
    offsetY,
    drawW,
    drawH
  );

  // 5. Edge-only anti-aliasing smoothing + crisp interior clarification pass
  const outImgData = outCtx.getImageData(0, 0, outputSize, outputSize);
  const outPx = outImgData.data;
  const alphaCopy = new Uint8ClampedArray(outputSize * outputSize);
  for (let p = 0; p < outputSize * outputSize; p++) {
    alphaCopy[p] = outPx[p * 4 + 3];
  }

  for (let y = 1; y < outputSize - 1; y++) {
    for (let x = 1; x < outputSize - 1; x++) {
      const p = y * outputSize + x;
      const a = alphaCopy[p];

      // Only smooth pixels along transparency boundary, leaving solid strokes untouched & razor sharp
      const hasTransparentNeighbor =
        alphaCopy[p - 1] < 245 ||
        alphaCopy[p + 1] < 245 ||
        alphaCopy[p - outputSize] < 245 ||
        alphaCopy[p + outputSize] < 245;

      const hasOpaqueNeighbor =
        alphaCopy[p - 1] > 15 ||
        alphaCopy[p + 1] > 15 ||
        alphaCopy[p - outputSize] > 15 ||
        alphaCopy[p + outputSize] > 15;

      if (a > 0 && a < 250 && hasTransparentNeighbor && hasOpaqueNeighbor) {
        // Weighted Gaussian 3x3 smoothing on boundary alpha
        const blurred =
          (alphaCopy[p - outputSize - 1] +
            alphaCopy[p - outputSize + 1] +
            alphaCopy[p + outputSize - 1] +
            alphaCopy[p + outputSize + 1] +
            2 *
              (alphaCopy[p - outputSize] +
                alphaCopy[p + outputSize] +
                alphaCopy[p - 1] +
                alphaCopy[p + 1]) +
            4 * a) /
          16;
        // Steep crisp S-curve so edge looks smooth & sharp rather than blurry
        outPx[p * 4 + 3] = Math.round(smoothstep(24, 178, blurred) * 255);
      } else if (a >= 190) {
        outPx[p * 4 + 3] = 255;
      } else if (a < 18) {
        outPx[p * 4 + 3] = 0;
      }
    }
  }

  outCtx.putImageData(outImgData, 0, 0);
  return outCanvas;
}

/**
 * Generates a clean transparent-background alpha-mask PNG (for CSS mask-image across UI).
 */
export async function extractCleanLogoMaskDataUrl(
  src?: string,
  outputSize: number = 512
): Promise<string> {
  const normalized = normalizeLogoSource(src);
  const cached = cleanMaskCache.get(normalized);
  if (cached) return cached;

  const inflightKey = `mask:${outputSize}:${normalized}`;
  const existing = inflightPromises.get(inflightKey);
  if (existing) return existing;

  const task = (async () => {
    try {
      const img = await loadImageElement(normalized);
      if (!img) return normalized;

      const canvas = processImageToCleanMaskCanvas(img, outputSize);
      if (!canvas) return normalized;

      const result = canvas.toDataURL("image/png");
      cleanMaskCache.set(normalized, result);
      trimCache(cleanMaskCache);
      return result;
    } catch {
      return normalized;
    } finally {
      inflightPromises.delete(inflightKey);
    }
  })();

  inflightPromises.set(inflightKey, task);
  return task;
}

/**
 * Generates a pure dark black (#000000) logo PNG with 100% transparent background,
 * tight-cropped, enlarged, smoothed, and clarified for ALL print documents & labels.
 */
export async function generatePrintBlackLogoDataUrl(
  src?: string,
  outputSize: number = 640
): Promise<string> {
  const normalized = normalizeLogoSource(src);
  const cached = blackPrintCache.get(normalized);
  if (cached) return cached;

  const inflightKey = `print:${outputSize}:${normalized}`;
  const existing = inflightPromises.get(inflightKey);
  if (existing) return existing;

  const task = (async () => {
    try {
      const img = await loadImageElement(normalized);
      if (!img) return normalized;

      const maskCanvas = processImageToCleanMaskCanvas(img, outputSize);
      if (!maskCanvas) return normalized;

      const ctx = maskCanvas.getContext("2d", { willReadFrequently: true });
      if (!ctx) return normalized;

      const imgData = ctx.getImageData(0, 0, outputSize, outputSize);
      const px = imgData.data;

      for (let i = 0; i < px.length; i += 4) {
        const a = px[i + 3];
        if (a <= 14) {
          px[i] = 0;
          px[i + 1] = 0;
          px[i + 2] = 0;
          px[i + 3] = 0;
        } else {
          // Pure dark black (#000000) + clarified crisp opacity while keeping smooth edges
          px[i] = 0;
          px[i + 1] = 0;
          px[i + 2] = 0;
          px[i + 3] = Math.round(smoothstep(14, 145, a) * 255);
        }
      }

      ctx.putImageData(imgData, 0, 0);
      const result = maskCanvas.toDataURL("image/png");
      blackPrintCache.set(normalized, result);
      trimCache(blackPrintCache);
      return result;
    } catch {
      return normalized;
    } finally {
      inflightPromises.delete(inflightKey);
    }
  })();

  inflightPromises.set(inflightKey, task);
  return task;
}

/**
 * Generates a transparent-background app logo PNG tinted to a chosen preset gradient
 * ('black', 'gold', 'silver', 'rose_gold', 'bronze', 'emerald', 'royal_blue', 'crimson', 'white')
 * or any custom hex color. Used for the bottom-right gallery watermark logo.
 */
export async function generateTintedLogoDataUrl(
  src?: string,
  outputSize: number = 480,
  colorSpec: string = "black"
): Promise<string> {
  const cleanSpec = (colorSpec || "black").trim().toLowerCase();
  if (!cleanSpec || cleanSpec === "black" || cleanSpec === "#000000" || cleanSpec === "#000") {
    return generatePrintBlackLogoDataUrl(src, outputSize);
  }

  const normalized = normalizeLogoSource(src);
  const cacheKey = `${normalized}|${outputSize}|${cleanSpec}`;
  const cached = tintedLogoCache.get(cacheKey);
  if (cached) return cached;

  const inflightKey = `tint:${cacheKey}`;
  const existing = inflightPromises.get(inflightKey);
  if (existing) return existing;

  const task = (async () => {
    try {
      const img = await loadImageElement(normalized);
      if (!img) return normalized;

      const maskCanvas = processImageToCleanMaskCanvas(img, outputSize);
      if (!maskCanvas) return normalized;

      const tintedCanvas = document.createElement("canvas");
      tintedCanvas.width = outputSize;
      tintedCanvas.height = outputSize;
      const tCtx = tintedCanvas.getContext("2d");
      if (!tCtx) return normalized;

      tCtx.imageSmoothingEnabled = true;
      tCtx.imageSmoothingQuality = "high";
      tCtx.drawImage(maskCanvas, 0, 0, outputSize, outputSize);
      tCtx.globalCompositeOperation = "source-in";

      if (cleanSpec === "gold") {
        const grad = tCtx.createLinearGradient(0, 0, outputSize, 0);
        grad.addColorStop(0, "#fbbf24");
        grad.addColorStop(0.5, "#fde047");
        grad.addColorStop(1, "#b45309");
        tCtx.fillStyle = grad;
      } else if (cleanSpec === "silver") {
        const grad = tCtx.createLinearGradient(0, 0, outputSize, 0);
        grad.addColorStop(0, "#94a3b8");
        grad.addColorStop(0.5, "#e2e8f0");
        grad.addColorStop(1, "#64748b");
        tCtx.fillStyle = grad;
      } else if (cleanSpec === "rose_gold") {
        const grad = tCtx.createLinearGradient(0, 0, outputSize, 0);
        grad.addColorStop(0, "#fda4af");
        grad.addColorStop(0.5, "#fb7185");
        grad.addColorStop(1, "#be123c");
        tCtx.fillStyle = grad;
      } else if (cleanSpec === "emerald") {
        const grad = tCtx.createLinearGradient(0, 0, outputSize, 0);
        grad.addColorStop(0, "#34d399");
        grad.addColorStop(0.5, "#10b981");
        grad.addColorStop(1, "#047857");
        tCtx.fillStyle = grad;
      } else if (cleanSpec === "bronze") {
        const grad = tCtx.createLinearGradient(0, 0, outputSize, 0);
        grad.addColorStop(0, "#f59e0b");
        grad.addColorStop(0.5, "#b45309");
        grad.addColorStop(1, "#78350f");
        tCtx.fillStyle = grad;
      } else if (cleanSpec === "royal_blue") {
        const grad = tCtx.createLinearGradient(0, 0, outputSize, 0);
        grad.addColorStop(0, "#60a5fa");
        grad.addColorStop(0.5, "#2563eb");
        grad.addColorStop(1, "#1e3a8a");
        tCtx.fillStyle = grad;
      } else if (cleanSpec === "crimson") {
        const grad = tCtx.createLinearGradient(0, 0, outputSize, 0);
        grad.addColorStop(0, "#fb7185");
        grad.addColorStop(0.5, "#e11d48");
        grad.addColorStop(1, "#881337");
        tCtx.fillStyle = grad;
      } else if (cleanSpec === "white") {
        tCtx.fillStyle = "#ffffff";
      } else {
        tCtx.fillStyle = colorSpec;
      }

      tCtx.fillRect(0, 0, outputSize, outputSize);
      tCtx.globalCompositeOperation = "source-over";

      const result = tintedCanvas.toDataURL("image/png");
      tintedLogoCache.set(cacheKey, result);
      trimCache(tintedLogoCache);
      return result;
    } catch {
      return normalized;
    } finally {
      inflightPromises.delete(inflightKey);
    }
  })();

  inflightPromises.set(inflightKey, task);
  return task;
}

/**
 * Generates an external Brand Icon PNG with the exact Amber-Gold Gradient Mask
 * (#fbbf24 -> #fde047 -> #f59e0b) centered cleanly over dark slate (#0f172a) or transparent background.
 */
export async function generateExternalGoldMaskIconDataUrl(
  src?: string,
  size: number = 512,
  options?: {
    backgroundFill?: string | null;
    shape?: "rounded" | "square";
    paddingRatio?: number;
    maskColor?: string;
  }
): Promise<string> {
  const normalized = normalizeLogoSource(src);
  const bg = options?.backgroundFill === undefined ? null : options.backgroundFill;
  const shape = options?.shape || "rounded";
  const padRatio = options?.paddingRatio ?? 0.04;
  const maskStyle = options?.maskColor || "gold";
  const cacheKey = `${normalized}|${size}|${bg || "transparent"}|${shape}|${padRatio}|${maskStyle}`;

  const cached = externalIconCache.get(cacheKey);
  if (cached) return cached;

  const inflightKey = `ext:${cacheKey}`;
  const existing = inflightPromises.get(inflightKey);
  if (existing) return existing;

  const task = (async () => {
    try {
      const img = await loadImageElement(normalized);
      if (!img) return normalized;

      const maskCanvas = processImageToCleanMaskCanvas(img, size);
      if (!maskCanvas) return normalized;

      // Paint Chosen Mask Color / Gradient strictly inside the alpha mask
      const tintedCanvas = document.createElement("canvas");
      tintedCanvas.width = size;
      tintedCanvas.height = size;
      const tCtx = tintedCanvas.getContext("2d");
      if (!tCtx) return normalized;

      tCtx.imageSmoothingEnabled = true;
      tCtx.imageSmoothingQuality = "high";
      tCtx.drawImage(maskCanvas, 0, 0, size, size);
      tCtx.globalCompositeOperation = "source-in";

      if (maskStyle === "gold" || !maskStyle) {
        const grad = tCtx.createLinearGradient(0, 0, size, 0);
        grad.addColorStop(0, "#fbbf24");
        grad.addColorStop(0.5, "#fde047");
        grad.addColorStop(1, "#f59e0b");
        tCtx.fillStyle = grad;
      } else if (maskStyle === "silver") {
        const grad = tCtx.createLinearGradient(0, 0, size, 0);
        grad.addColorStop(0, "#cbd5e1");
        grad.addColorStop(0.5, "#ffffff");
        grad.addColorStop(1, "#94a3b8");
        tCtx.fillStyle = grad;
      } else if (maskStyle === "rose_gold") {
        const grad = tCtx.createLinearGradient(0, 0, size, 0);
        grad.addColorStop(0, "#fda4af");
        grad.addColorStop(0.5, "#fb7185");
        grad.addColorStop(1, "#e11d48");
        tCtx.fillStyle = grad;
      } else if (maskStyle === "emerald") {
        const grad = tCtx.createLinearGradient(0, 0, size, 0);
        grad.addColorStop(0, "#34d399");
        grad.addColorStop(0.5, "#10b981");
        grad.addColorStop(1, "#059669");
        tCtx.fillStyle = grad;
      } else if (maskStyle === "bronze") {
        const grad = tCtx.createLinearGradient(0, 0, size, 0);
        grad.addColorStop(0, "#f59e0b");
        grad.addColorStop(0.5, "#d97706");
        grad.addColorStop(1, "#92400e");
        tCtx.fillStyle = grad;
      } else if (maskStyle === "royal_blue") {
        const grad = tCtx.createLinearGradient(0, 0, size, 0);
        grad.addColorStop(0, "#60a5fa");
        grad.addColorStop(0.5, "#3b82f6");
        grad.addColorStop(1, "#1d4ed8");
        tCtx.fillStyle = grad;
      } else if (maskStyle === "white") {
        tCtx.fillStyle = "#ffffff";
      } else if (maskStyle === "black") {
        tCtx.fillStyle = "#000000";
      } else {
        tCtx.fillStyle = maskStyle;
      }

      tCtx.fillRect(0, 0, size, size);
      tCtx.globalCompositeOperation = "source-over";

      // Compose onto external icon badge
      const outCanvas = document.createElement("canvas");
      outCanvas.width = size;
      outCanvas.height = size;
      const ctx = outCanvas.getContext("2d");
      if (!ctx) return normalized;

      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";

      if (bg) {
        ctx.fillStyle = bg;
        if (shape === "rounded") {
          const r = Math.round(size * 0.22);
          ctx.beginPath();
          ctx.moveTo(r, 0);
          ctx.lineTo(size - r, 0);
          ctx.quadraticCurveTo(size, 0, size, r);
          ctx.lineTo(size, size - r);
          ctx.quadraticCurveTo(size, size, size - r, size);
          ctx.lineTo(r, size);
          ctx.quadraticCurveTo(0, size, 0, size - r);
          ctx.lineTo(0, r);
          ctx.quadraticCurveTo(0, 0, r, 0);
          ctx.closePath();
          ctx.fill();

          // Subtle luxury gold rim matching header border
          ctx.strokeStyle = "rgba(245, 158, 11, 0.35)";
          ctx.lineWidth = Math.max(2, Math.round(size * 0.015));
          ctx.stroke();
        } else {
          ctx.fillRect(0, 0, size, size);
        }
      }

      const pad = Math.round(size * padRatio);
      const drawSpan = size - pad * 2;
      ctx.drawImage(tintedCanvas, pad, pad, drawSpan, drawSpan);

      const result = outCanvas.toDataURL("image/png");
      externalIconCache.set(cacheKey, result);
      trimCache(externalIconCache);
      return result;
    } catch {
      return normalized;
    } finally {
      inflightPromises.delete(inflightKey);
    }
  })();

  inflightPromises.set(inflightKey, task);
  return task;
}
