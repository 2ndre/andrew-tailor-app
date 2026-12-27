export interface SavedGalleryBackdrop {
  id: string;
  name: string;
  dataUrl: string;
  createdAt: string;
}

const BACKDROP_DB_NAME = "AndrewGalleryBackdropsDB";
const BACKDROP_DB_VERSION = 1;
const BACKDROP_STORE_NAME = "backdrops";
const FALLBACK_LS_KEY = "andrew_saved_gallery_backdrops_v1";

function openBackdropDb(): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    if (typeof indexedDB === "undefined") {
      resolve(null);
      return;
    }
    try {
      const req = indexedDB.open(BACKDROP_DB_NAME, BACKDROP_DB_VERSION);
      req.onupgradeneeded = (event) => {
        const db = (event.target as IDBOpenDBRequest).result;
        if (!db.objectStoreNames.contains(BACKDROP_STORE_NAME)) {
          db.createObjectStore(BACKDROP_STORE_NAME, { keyPath: "id" });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

function readFallbackLocalBackdrops(): SavedGalleryBackdrop[] {
  if (typeof localStorage === "undefined") return [];
  try {
    const raw = localStorage.getItem(FALLBACK_LS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeFallbackLocalBackdrops(items: SavedGalleryBackdrop[]): void {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(FALLBACK_LS_KEY, JSON.stringify(items));
  } catch {}
}

export async function loadSavedBackdrops(): Promise<SavedGalleryBackdrop[]> {
  const db = await openBackdropDb();
  if (!db) {
    return readFallbackLocalBackdrops().sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );
  }

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(BACKDROP_STORE_NAME, "readonly");
      const req = tx.objectStore(BACKDROP_STORE_NAME).getAll();
      req.onsuccess = () => {
        const list = Array.isArray(req.result) ? (req.result as SavedGalleryBackdrop[]) : [];
        list.sort(
          (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
        );
        resolve(list);
      };
      req.onerror = () => resolve([]);
      tx.oncomplete = () => {
        try {
          db.close();
        } catch {}
      };
    } catch {
      resolve([]);
    }
  });
}

export async function saveCustomBackdrop(
  dataUrl: string,
  name?: string
): Promise<SavedGalleryBackdrop> {
  const existing = await loadSavedBackdrops();
  const duplicate = existing.find((b) => b.dataUrl === dataUrl);
  if (duplicate) return duplicate;

  const entry: SavedGalleryBackdrop = {
    id: `bg_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    name: (name || "").trim() || `خلفية ${existing.length + 1}`,
    dataUrl,
    createdAt: new Date().toISOString(),
  };

  const db = await openBackdropDb();
  if (!db) {
    writeFallbackLocalBackdrops([entry, ...existing].slice(0, 12));
    return entry;
  }

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(BACKDROP_STORE_NAME, "readwrite");
      tx.objectStore(BACKDROP_STORE_NAME).put(entry);
      tx.oncomplete = () => {
        try {
          db.close();
        } catch {}
        resolve(entry);
      };
      tx.onerror = () => {
        try {
          db.close();
        } catch {}
        resolve(entry);
      };
    } catch {
      resolve(entry);
    }
  });
}

export async function deleteSavedBackdrop(id: string): Promise<void> {
  const db = await openBackdropDb();
  if (!db) {
    const next = readFallbackLocalBackdrops().filter((b) => b.id !== id);
    writeFallbackLocalBackdrops(next);
    return;
  }

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(BACKDROP_STORE_NAME, "readwrite");
      tx.objectStore(BACKDROP_STORE_NAME).delete(id);
      tx.oncomplete = () => {
        try {
          db.close();
        } catch {}
        resolve();
      };
      tx.onerror = () => {
        try {
          db.close();
        } catch {}
        resolve();
      };
    } catch {
      resolve();
    }
  });
}

export function compressBackdropImageFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("تعذر قراءة ملف الخلفية"));
    reader.onload = () => {
      const rawUrl = String(reader.result || "");
      if (!rawUrl) {
        reject(new Error("ملف الصورة فارغ"));
        return;
      }
      const img = new Image();
      img.onerror = () => reject(new Error("الصورة المختارة غير صالحة"));
      img.onload = () => {
        const MAX_SIDE = 1280;
        let w = Math.max(1, img.naturalWidth || img.width);
        let h = Math.max(1, img.naturalHeight || img.height);
        if (w > MAX_SIDE || h > MAX_SIDE) {
          const scale = MAX_SIDE / Math.max(w, h);
          w = Math.round(w * scale);
          h = Math.round(h * scale);
        }
        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          resolve(rawUrl);
          return;
        }
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = "high";
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL("image/jpeg", 0.86));
      };
      img.src = rawUrl;
    };
    reader.readAsDataURL(file);
  });
}

export interface GalleryBackdropPreference {
  customBackdropImage?: string;
  savedBackdropId?: string;
  backdropTheme?: "ivory" | "snow" | "champagne" | "charcoal" | "emerald_velvet" | "royal_navy" | "warm_linen";
  customBackdropColor?: string;
  backdropGraphicColor?: string;
  logoColor?: string;
  backdropOpacity?: number;
  vignette?: number;
}

const DEFAULT_BACKDROP_PREF_KEY = "andrew_gallery_default_backdrop_pref_v1";

export function loadDefaultGalleryBackdropPref(): GalleryBackdropPreference | null {
  if (typeof localStorage === "undefined") return null;
  try {
    const raw = localStorage.getItem(DEFAULT_BACKDROP_PREF_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return null;
    return parsed as GalleryBackdropPreference;
  } catch {
    return null;
  }
}

export function saveDefaultGalleryBackdropPref(
  pref: GalleryBackdropPreference | null
): void {
  if (typeof localStorage === "undefined") return;
  try {
    if (!pref) {
      localStorage.removeItem(DEFAULT_BACKDROP_PREF_KEY);
    } else {
      localStorage.setItem(DEFAULT_BACKDROP_PREF_KEY, JSON.stringify(pref));
    }
  } catch {}
}

export function clearDefaultGalleryBackdropPref(): void {
  saveDefaultGalleryBackdropPref(null);
}

