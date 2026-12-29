import type { Config } from "@imgly/background-removal";
import { GalleryBgEngine } from "../types";

type ImglyModule = typeof import("@imgly/background-removal");
let imglyModulePromise: Promise<ImglyModule> | null = null;

const loadImglyModule = (): Promise<ImglyModule> => {
  if (!imglyModulePromise) {
    imglyModulePromise = import("@imgly/background-removal").catch((err) => {
      imglyModulePromise = null;
      throw err;
    });
  }
  return imglyModulePromise;
};

const AI_MODEL_PUBLIC_PATH =
  "https://staticimgly.com/@imgly/background-removal-data/1.7.0/dist/";
const AI_CACHE_NAME = "andrew-ai-cutout-v2";

export type AiCutoutProgressPhase =
  | "checking"
  | "downloading"
  | "segmenting"
  | "ready"
  | "fallback";

export interface AiCutoutProgressInfo {
  phase: AiCutoutProgressPhase;
  percent: number;
  engine: GalleryBgEngine;
  device?: "gpu" | "cpu";
  labelAr: string;
}

export interface AiMaskResult {
  width: number;
  height: number;
  /** Row-major foreground probability 0..255 (length = width * height) */
  alpha: Uint8Array;
  engineUsed: GalleryBgEngine;
  deviceUsed: "gpu" | "cpu";
}

type ImglyModelId = "isnet_fp16" | "isnet_quint8";

const resolveModelForEngine = (engine: GalleryBgEngine): ImglyModelId =>
  engine === "ai_ultra" ? "isnet_fp16" : "isnet_quint8";

const aiMaskCache = new Map<string, AiMaskResult>();
const failedEnginesCooldown = new Map<GalleryBgEngine, number>();
const warmupPromises = new Map<GalleryBgEngine, Promise<void>>();
let cachedWebGpuSupport: boolean | null = null;

/**
 * Checks if WebGPU is available for hardware-accelerated neural cutout inference.
 * Unlike multi-threaded WASM, WebGPU does not require COOP/COEP SharedArrayBuffer headers.
 */
const detectWebGpu = async (): Promise<boolean> => {
  if (cachedWebGpuSupport !== null) return cachedWebGpuSupport;
  try {
    const nav = typeof navigator !== "undefined" ? (navigator as Navigator & { gpu?: { requestAdapter?: () => Promise<unknown> } }) : null;
    if (!nav?.gpu?.requestAdapter) {
      cachedWebGpuSupport = false;
      return false;
    }
    const adapter = await nav.gpu.requestAdapter();
    cachedWebGpuSupport = Boolean(adapter);
  } catch {
    cachedWebGpuSupport = false;
  }
  return cachedWebGpuSupport;
};

const canAttemptAiEngine = (engine: GalleryBgEngine): boolean => {
  if (engine === "local_instant") return false;
  if (typeof window === "undefined" || typeof document === "undefined") return false;
  if (typeof WebAssembly === "undefined") return false;
  const failedAt = failedEnginesCooldown.get(engine);
  if (failedAt && Date.now() - failedAt < 45_000) {
    return false;
  }
  return true;
};

/**
 * Clears transient failure cooldown so the user can retry AI segmentation immediately.
 */
export const resetAiCutoutCooldown = (): void => {
  failedEnginesCooldown.clear();
};

export const isAiModelLikelyCached = async (
  engine: GalleryBgEngine = "ai_fast"
): Promise<boolean> => {
  if (engine === "local_instant") return false;
  try {
    if (typeof caches === "undefined" || typeof caches.open !== "function") {
      return false;
    }
    const cache = await caches.open(AI_CACHE_NAME);
    const keys = await cache.keys();
    const modelToken = engine === "ai_ultra" ? "isnet_fp16" : "isnet_quint8";
    return keys.some((req) => req.url.includes(modelToken));
  } catch {
    return false;
  }
};

const runWithCachedModelFetch = async <T>(fn: () => Promise<T>): Promise<T> => {
  const g = globalThis as typeof globalThis & { fetch: typeof fetch };
  const origFetch = g.fetch.bind(globalThis);
  const canCache = typeof caches !== "undefined" && typeof caches.open === "function";

  g.fetch = (async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const urlStr =
      typeof input === "string"
        ? input
        : input instanceof URL
        ? input.href
        : input.url;

    if (urlStr.startsWith(AI_MODEL_PUBLIC_PATH) && canCache) {
      try {
        const cache = await caches.open(AI_CACHE_NAME);
        const hit = await cache.match(urlStr);
        if (hit && hit.ok) {
          return hit.clone();
        }
        if (typeof navigator !== "undefined" && !navigator.onLine) {
          throw new Error("Offline and model file is not cached yet");
        }
        const netRes = await origFetch(input, init);
        if (netRes && netRes.ok) {
          cache.put(urlStr, netRes.clone()).catch(() => {});
        }
        return netRes;
      } catch {
        if (typeof navigator !== "undefined" && !navigator.onLine) {
          throw new Error("Offline and model file is not cached yet");
        }
        return origFetch(input, init);
      }
    }
    return origFetch(input, init);
  }) as typeof fetch;

  try {
    return await fn();
  } finally {
    g.fetch = origFetch;
  }
};

const buildConfig = (
  engine: GalleryBgEngine,
  device: "gpu" | "cpu",
  onProgress?: (info: AiCutoutProgressInfo) => void
): Config => {
  const progressMap = new Map<string, { current: number; total: number }>();
  const model = resolveModelForEngine(engine);

  return {
    publicPath: AI_MODEL_PUBLIC_PATH,
    device,
    model,
    rescale: true,
    proxyToWorker: device === "gpu",
    output: {
      format: "image/x-alpha8",
      quality: 1,
    },
    ...(onProgress
      ? {
          progress: (key: string, current: number, total: number) => {
            if (total > 0) {
              progressMap.set(key, { current, total });
              let sumCur = 0;
              let sumTot = 0;
              progressMap.forEach((v) => {
                sumCur += v.current;
                sumTot += v.total;
              });
              const pct =
                sumTot > 0 ? Math.min(99, Math.round((sumCur / sumTot) * 100)) : 0;
              const isCompute = key.includes("compute") || key.includes("inference");
              const isFetch = key.includes("fetch") || key.includes("load");
              onProgress({
                phase: isCompute ? "segmenting" : isFetch ? "downloading" : "checking",
                percent: pct,
                engine,
                device,
                labelAr: isCompute
                  ? `جاري عزل الحواف بدقة عالية (${pct}%)...`
                  : engine === "ai_ultra"
                  ? `جاري تجهيز نموذج الذكاء الفائق (${pct}%)...`
                  : `جاري تجهيز نموذج الذكاء السريع (${pct}%)...`,
              });
            }
          },
        }
      : {}),
  };
};

/**
 * Warms up & persists the selected IS-Net neural cutout model in CacheStorage.
 */
export const warmupAiCutoutModel = (
  engine: GalleryBgEngine = "ai_fast"
): Promise<void> => {
  if (!canAttemptAiEngine(engine)) return Promise.resolve();
  const existing = warmupPromises.get(engine);
  if (existing) return existing;

  const task = (async () => {
    const useGpu = await detectWebGpu();
    const device: "gpu" | "cpu" = useGpu ? "gpu" : "cpu";
    const { preload } = await loadImglyModule();
    try {
      await runWithCachedModelFetch(async () => {
        await preload(buildConfig(engine, device));
      });
    } catch {
      if (device === "gpu") {
        await runWithCachedModelFetch(async () => {
          await preload(buildConfig(engine, "cpu"));
        }).catch(() => {
          warmupPromises.delete(engine);
        });
      } else {
        warmupPromises.delete(engine);
      }
    }
  })().catch(() => {
    warmupPromises.delete(engine);
  });

  warmupPromises.set(engine, task);
  return task;
};

/**
 * Runs IS-Net semantic segmentation (FP16 Ultra or Quantized Fast) on desktop & mobile,
 * with automatic WebGPU -> CPU fallback, CacheStorage persistence, and soft alpha output.
 */
export const getAiForegroundProbabilityMask = async (
  sourceImg: HTMLImageElement,
  cacheKey: string,
  options?: {
    engine?: GalleryBgEngine;
    onProgress?: (info: AiCutoutProgressInfo) => void;
    bypassCooldown?: boolean;
  }
): Promise<AiMaskResult | null> => {
  const engine: GalleryBgEngine = options?.engine || "ai_fast";
  if (engine === "local_instant") return null;

  const fullCacheKey = `${engine}::${cacheKey}`;
  const cached = aiMaskCache.get(fullCacheKey);
  if (cached) {
    options?.onProgress?.({
      phase: "ready",
      percent: 100,
      engine: cached.engineUsed,
      device: cached.deviceUsed,
      labelAr:
        cached.engineUsed === "ai_ultra"
          ? "جاهز — عزل فائق الدقة"
          : "جاهز — عزل ذكي سريع",
    });
    return cached;
  }

  if (options?.bypassCooldown) {
    failedEnginesCooldown.delete(engine);
  }
  if (!canAttemptAiEngine(engine)) {
    return null;
  }

  // If offline and model is not yet cached, fall back immediately instead of waiting
  const cachedOnDisk = await isAiModelLikelyCached(engine);
  if (typeof navigator !== "undefined" && !navigator.onLine && !cachedOnDisk) {
    options?.onProgress?.({
      phase: "fallback",
      percent: 0,
      engine: "local_instant",
      labelAr: "بدون إنترنت — تم التحويل للمحرك المحلي الفوري",
    });
    return null;
  }

  const origW = Math.max(1, sourceImg.naturalWidth || sourceImg.width);
  const origH = Math.max(1, sourceImg.naturalHeight || sourceImg.height);

  // Match IS-Net native 1024px resolution for crisp hair, collars, and stitching
  const maxDim = engine === "ai_ultra" ? 1024 : 960;
  const scale = Math.min(1, maxDim / Math.max(origW, origH));
  const targetW = Math.max(16, Math.round(origW * scale));
  const targetH = Math.max(16, Math.round(origH * scale));

  const canvas = document.createElement("canvas");
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(sourceImg, 0, 0, targetW, targetH);

  const imgData = ctx.getImageData(0, 0, targetW, targetH);
  const inputBytes = new Uint8Array(
    imgData.data.buffer,
    imgData.data.byteOffset,
    imgData.data.byteLength
  );
  const rgbaBlob = new Blob([inputBytes], {
    type: `image/x-rgba8;width=${targetW};height=${targetH}`,
  });

  const useGpu = await detectWebGpu();
  const deviceOrder: Array<"gpu" | "cpu"> = useGpu ? ["gpu", "cpu"] : ["cpu"];

  let lastProgressAt = Date.now();
  const wrappedProgress = (info: AiCutoutProgressInfo) => {
    lastProgressAt = Date.now();
    options?.onProgress?.(info);
  };

  wrappedProgress({
    phase: cachedOnDisk ? "segmenting" : "downloading",
    percent: cachedOnDisk ? 25 : 4,
    engine,
    device: deviceOrder[0],
    labelAr: cachedOnDisk
      ? engine === "ai_ultra"
        ? "جاري التحليل بدقة فائقة..."
        : "جاري عزل الخلفية بالذكاء الاصطناعي..."
      : engine === "ai_ultra"
      ? "جاري تنزيل نموذج الذكاء الفائق (يُحفظ للعمل لاحقاً)..."
      : "جاري تنزيل نموذج الذكاء الاصطناعي (يُحفظ للعمل لاحقاً)...",
  });

  // Inactivity watchdog: allows first-time model downloads to finish while still guarding against stalls
  const runWithStallGuard = async (device: "gpu" | "cpu"): Promise<AiMaskResult | null> => {
    let settled = false;
    let pollId: ReturnType<typeof setInterval> | null = null;
    const stallMs = cachedOnDisk ? 20_000 : 35_000;
    const hardCapMs = cachedOnDisk ? 32_000 : 110_000;
    const startedAt = Date.now();

    const stallPromise = new Promise<null>((resolve) => {
      pollId = setInterval(() => {
        if (settled) return;
        const now = Date.now();
        if (now - lastProgressAt > stallMs || now - startedAt > hardCapMs) {
          resolve(null);
        }
      }, 1500);
    });

    const segPromise = (async (): Promise<AiMaskResult | null> => {
      let segmentForeground: ImglyModule["segmentForeground"];
      try {
        ({ segmentForeground } = await loadImglyModule());
      } catch (err) {
        console.warn(`[AI Cutout] Failed to load AI module:`, err);
        return null;
      }
      return runWithCachedModelFetch(async (): Promise<AiMaskResult | null> => {
      try {
        const outBlob = await segmentForeground(
          rgbaBlob,
          buildConfig(engine, device, wrappedProgress)
        );
        const buf = new Uint8Array(await outBlob.arrayBuffer());
        const pxCount = targetW * targetH;
        const alpha = new Uint8Array(pxCount);

        if (buf.byteLength >= pxCount * 4) {
          for (let i = 0; i < pxCount; i++) {
            alpha[i] = buf[i * 4 + 3];
          }
        } else if (buf.byteLength >= pxCount) {
          alpha.set(buf.subarray(0, pxCount));
        } else {
          return null;
        }

        const result: AiMaskResult = {
          width: targetW,
          height: targetH,
          alpha,
          engineUsed: engine,
          deviceUsed: device,
        };
        if (aiMaskCache.size >= 18) {
          const oldest = aiMaskCache.keys().next().value;
          if (oldest) aiMaskCache.delete(oldest);
        }
        aiMaskCache.set(fullCacheKey, result);
        return result;
      } catch (err) {
        console.warn(`[AI Cutout] ${engine} on ${device} failed:`, err);
        return null;
      }
    });
    })();

    try {
      const outcome = await Promise.race([segPromise, stallPromise]);
      settled = true;
      return outcome;
    } finally {
      settled = true;
      if (pollId) clearInterval(pollId);
    }
  };

  for (const device of deviceOrder) {
    lastProgressAt = Date.now();
    const res = await runWithStallGuard(device);
    if (res) {
      options?.onProgress?.({
        phase: "ready",
        percent: 100,
        engine: res.engineUsed,
        device: res.deviceUsed,
        labelAr:
          res.engineUsed === "ai_ultra"
            ? "اكتمل العزل الفائق الدقة"
            : "اكتمل العزل الذكي",
      });
      return res;
    }
  }

  failedEnginesCooldown.set(engine, Date.now());
  options?.onProgress?.({
    phase: "fallback",
    percent: 0,
    engine: "local_instant",
    labelAr: "تعذر الاتصال بنموذج الذكاء — تم التبديل للمحرك المحلي",
  });
  return null;
};
