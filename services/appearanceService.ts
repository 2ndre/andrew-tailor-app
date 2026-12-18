import {
  extractCleanLogoMaskDataUrl,
  saveBootMaskedLogoCache,
} from "./logoMaskService";

export type ThemeMode = "light" | "dark" | "system";
export type UiDensityMode = "comfortable" | "compact";

const IMAGE_EXTENSION_REGEX = /\.(png|jpe?g|webp|gif|svg|bmp|ico|avif|heic|heif)$/i;

/**
 * Resolves whether dark mode should currently be active across Web, PWA, Electron, Android & iOS.
 */
export function resolveIsDarkTheme(theme?: ThemeMode): boolean {
  if (theme === "dark") return true;
  if (theme === "system" && typeof window !== "undefined" && typeof window.matchMedia === "function") {
    return window.matchMedia("(prefers-color-scheme: dark)").matches;
  }
  return false;
}

/**
 * Applies theme ("light" | "dark" | "system") and UI density ("compact" | "comfortable")
 * consistently to documentElement across all runtimes.
 */
export function applyThemeAndDensity(
  theme?: ThemeMode,
  uiDensity?: UiDensityMode
): void {
  if (typeof document === "undefined") return;
  const root = document.documentElement;

  const isDark = resolveIsDarkTheme(theme || "light");
  if (isDark) {
    root.classList.add("dark");
  } else {
    root.classList.remove("dark");
  }

  const effectiveDensity: UiDensityMode = uiDensity || "compact";
  if (effectiveDensity === "compact") {
    root.classList.add("ui-compact");
    root.classList.remove("ui-comfortable");
  } else {
    root.classList.add("ui-comfortable");
    root.classList.remove("ui-compact");
  }
}

/**
 * Listens for OS dark/light mode switches when theme === "system" (Web, Electron, Android, iOS Safari/WebView).
 */
export function subscribeSystemThemeChanges(
  theme: ThemeMode | undefined,
  onSystemThemeChange: () => void
): () => void {
  if (
    theme !== "system" ||
    typeof window === "undefined" ||
    typeof window.matchMedia !== "function"
  ) {
    return () => {};
  }

  const mediaQuery = window.matchMedia("(prefers-color-scheme: dark)");
  const handleChange = () => onSystemThemeChange();

  if (typeof mediaQuery.addEventListener === "function") {
    mediaQuery.addEventListener("change", handleChange);
    return () => mediaQuery.removeEventListener("change", handleChange);
  }

  // Fallback for older iOS Safari / Android WebView engines
  const legacyQuery = mediaQuery as MediaQueryList & {
    addListener?: (cb: () => void) => void;
    removeListener?: (cb: () => void) => void;
  };
  if (typeof legacyQuery.addListener === "function") {
    legacyQuery.addListener(handleChange);
    return () => legacyQuery.removeListener?.(handleChange);
  }

  return () => {};
}

/**
 * Clamps manual deposit percentages cleanly to the valid 0..100 range.
 */
export function clampDepositPercent(rawValue: string | number): number {
  if (rawValue === "" || rawValue === null || rawValue === undefined) return 0;
  const parsed = typeof rawValue === "number" ? rawValue : Number(rawValue);
  if (!Number.isFinite(parsed)) return 0;
  return Math.max(0, Math.min(100, parsed));
}

/**
 * Validates and converts an uploaded logo image into a clean transparent alpha mask PNG.
 */
export function processUploadedLogoFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const hasMime = Boolean(file.type && file.type.trim());
    const isImageMime = file.type.startsWith("image/");
    const isKnownExtension = IMAGE_EXTENSION_REGEX.test(file.name || "");

    // Some Android content pickers leave file.type empty; reject only explicit non-image files
    if (hasMime && !isImageMime && !isKnownExtension) {
      reject(new Error("الملف المختار ليس صورة صالحة."));
      return;
    }

    const reader = new FileReader();
    reader.onload = async (event) => {
      try {
        const rawDataUrl = event.target?.result;
        if (typeof rawDataUrl !== "string" || !rawDataUrl) {
          reject(new Error("Empty image data"));
          return;
        }
        const cleanMaskPng = await extractCleanLogoMaskDataUrl(rawDataUrl, 640);
        saveBootMaskedLogoCache(cleanMaskPng);
        resolve(cleanMaskPng);
      } catch (err) {
        reject(err);
      }
    };
    reader.onerror = () => {
      reject(new Error("Failed to read uploaded image file"));
    };
    reader.readAsDataURL(file);
  });
}

export interface ColorPresetOption {
  id: string;
  label: string;
  value: string;
}

export interface MaskPresetOption {
  id: string;
  label: string;
  css: string;
  gradientStops?: [string, string, string];
  solidColor?: string;
}

export const LOGO_BG_PRESETS: ReadonlyArray<ColorPresetOption> = [
  { id: "transparent", label: "شفاف (افتراضي)", value: "transparent" },
  { id: "#0f172a", label: "كحلي داكن", value: "#0f172a" },
  { id: "#000000", label: "أسود ملكي", value: "#000000" },
  { id: "#1e293b", label: "رمادي سلايت", value: "#1e293b" },
  { id: "#ffffff", label: "أبيض ناصع", value: "#ffffff" },
  { id: "#fef3c7", label: "عاجي دافئ", value: "#fef3c7" },
  { id: "#062c21", label: "زمردي داكن", value: "#062c21" },
  { id: "#451a03", label: "كهرماني دافئ", value: "#451a03" },
];

export const SPLASH_BG_PRESETS: ReadonlyArray<ColorPresetOption> = [
  { id: "#0f172a", label: "كحلي ليلي (افتراضي)", value: "#0f172a" },
  { id: "#020617", label: "أسود منتصف الليل", value: "#020617" },
  { id: "#000000", label: "أسود حالك", value: "#000000" },
  { id: "#1e1b4b", label: "كحلي أرجواني", value: "#1e1b4b" },
  { id: "#062c21", label: "زمردي ملكي", value: "#062c21" },
  { id: "#1c1917", label: "حجر دافئ فاخر", value: "#1c1917" },
  { id: "#ffffff", label: "أبيض ناصع", value: "#ffffff" },
];

export const LOGO_MASK_PRESETS: ReadonlyArray<MaskPresetOption> = [
  {
    id: "gold",
    label: "ذهبي ملكي (الافتراضي)",
    css: "linear-gradient(to right, #fbbf24, #fde047, #f59e0b)",
    gradientStops: ["#fbbf24", "#fde047", "#f59e0b"],
  },
  {
    id: "silver",
    label: "فضي بلاتيني",
    css: "linear-gradient(to right, #cbd5e1, #ffffff, #94a3b8)",
    gradientStops: ["#cbd5e1", "#ffffff", "#94a3b8"],
  },
  {
    id: "rose_gold",
    label: "ذهبي وردي",
    css: "linear-gradient(to right, #fda4af, #fb7185, #e11d48)",
    gradientStops: ["#fda4af", "#fb7185", "#e11d48"],
  },
  {
    id: "emerald",
    label: "زمردي متألق",
    css: "linear-gradient(to right, #34d399, #10b981, #059669)",
    gradientStops: ["#34d399", "#10b981", "#059669"],
  },
  {
    id: "bronze",
    label: "برونزي دافئ",
    css: "linear-gradient(to right, #f59e0b, #d97706, #92400e)",
    gradientStops: ["#f59e0b", "#d97706", "#92400e"],
  },
  {
    id: "royal_blue",
    label: "أزرق ياقوتي",
    css: "linear-gradient(to right, #60a5fa, #3b82f6, #1d4ed8)",
    gradientStops: ["#60a5fa", "#3b82f6", "#1d4ed8"],
  },
  {
    id: "white",
    label: "أبيض ناصع",
    css: "#ffffff",
    solidColor: "#ffffff",
  },
  {
    id: "black",
    label: "أسود حالك",
    css: "#000000",
    solidColor: "#000000",
  },
];

export function resolveLogoMaskCssBackground(maskColor?: string): string {
  if (!maskColor || maskColor === "gold") {
    return "linear-gradient(to right, #fbbf24, #fde047, #f59e0b)";
  }
  const match = LOGO_MASK_PRESETS.find((p) => p.id === maskColor);
  if (match) return match.css;
  if (maskColor.startsWith("linear-gradient") || maskColor.startsWith("#") || maskColor.startsWith("rgb")) {
    return maskColor;
  }
  return "linear-gradient(to right, #fbbf24, #fde047, #f59e0b)";
}

export function applyAppearanceBrandStyles(settings?: {
  splashBgColor?: string;
  logoBgColor?: string;
  logoMaskColor?: string;
}): void {
  if (typeof document === "undefined") return;
  const splash = (settings?.splashBgColor || "").trim() || "#0f172a";
  const logoBg = (settings?.logoBgColor || "").trim() || "transparent";
  const mask = (settings?.logoMaskColor || "").trim() || "gold";

  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem("andrew_splash_bg_color", splash);
      localStorage.setItem("andrew_logo_bg_color", logoBg);
      localStorage.setItem("andrew_logo_mask_color", mask);
    }
  } catch {}

  const metaTheme = document.querySelector("meta[name=theme-color]");
  if (metaTheme) {
    metaTheme.setAttribute("content", splash);
  }

  const bootEl = document.getElementById("app-boot-fallback");
  if (bootEl) {
    bootEl.style.backgroundColor = splash;
  }
}
