import {
  Order,
  Note,
  Employee,
  FileSystemFileHandle,
  InventoryItem,
  GalleryItem,
} from "../types";
import { Capacitor } from "@capacitor/core";

let fileHandle: FileSystemFileHandle | null = null;
let isSaving = false;

// IndexedDB Constants
const DB_NAME = "AndrewTailorDB";
const STORE_NAME = "fileHandles";

// Helper: Initialize IndexedDB
const initDB = (): Promise<IDBDatabase> => {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result);
    request.onupgradeneeded = (event) => {
      const db = (event.target as IDBOpenDBRequest).result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
  });
};

// Check if browser supports this API
export const isSupported = () => {
  // Disable on Native Android (Capacitor) as showSaveFilePicker is strictly for Desktop Web
  if (Capacitor.isNativePlatform()) {
    return false;
  }
  return "showSaveFilePicker" in window;
};

// Store handle to IDB
const persistHandle = async (handle: FileSystemFileHandle) => {
  try {
    const db = await initDB();
    const tx = db.transaction(STORE_NAME, "readwrite");
    tx.objectStore(STORE_NAME).put(handle, "mainBackup");
  } catch (err) {
    console.error("Failed to persist handle", err);
  }
};

// Retrieve handle from IDB
export const getStoredHandle =
  async (): Promise<FileSystemFileHandle | null> => {
    if (Capacitor.isNativePlatform()) return null;
    try {
      const db = await initDB();
      return new Promise((resolve) => {
        const tx = db.transaction(STORE_NAME, "readonly");
        const req = tx.objectStore(STORE_NAME).get("mainBackup");
        req.onsuccess = () => {
          const h = req.result;
          if (h) fileHandle = h;
          resolve(h || null);
        };
        req.onerror = () => resolve(null);
      });
    } catch (err) {
      console.error("Failed to retrieve handle", err);
      return null;
    }
  };

// Check Permission
export const verifyPermission = async (
  handle: FileSystemFileHandle,
  withWrite = true,
): Promise<boolean> => {
  try {
    const options: { mode: "read" | "readwrite" } = {
      mode: withWrite ? "readwrite" : "read",
    };
    if (handle.queryPermission && (await handle.queryPermission(options)) === "granted") {
      return true;
    }
    if (handle.requestPermission && (await handle.requestPermission(options)) === "granted") {
      return true;
    }
    return false;
  } catch (err) {
    console.error("Permission verification failed:", err);
    return false;
  }
};

// Open file picker to select/create the backup file
export const connectFile = async (): Promise<boolean> => {
  if (!isSupported() || !window.showSaveFilePicker) return false;
  try {
    fileHandle = await window.showSaveFilePicker({
      suggestedName: "Andrew_DB_Live.json",
      types: [
        {
          description: "JSON Database File",
          accept: { "application/json": [".json"] },
        },
      ],
    });

    if (fileHandle) {
      await persistHandle(fileHandle);
    }

    return true;
  } catch (err: any) {
    if (err.name !== "AbortError") {
      console.error("User cancelled or failed to pick file:", err);
    }
    return false;
  }
};

// Import data from the connected file
export const loadFromFile = async (): Promise<{
  orders: Order[];
  notes: Note[];
  employees: Employee[];
  inventory: InventoryItem[];
  galleryItems?: GalleryItem[];
} | null> => {
  if (!isSupported()) return null;
  try {
    if (!fileHandle) {
      if (!window.showOpenFilePicker) return null;
      const [handle] = await window.showOpenFilePicker({
        types: [
          {
            description: "JSON Database File",
            accept: { "application/json": [".json"] },
          },
        ],
        multiple: false,
      });
      fileHandle = handle;
      if (fileHandle) await persistHandle(fileHandle);
    }

    if (!fileHandle) return null;

    const hasPerm = await verifyPermission(fileHandle, true);
    if (!hasPerm) return null;

    const file = await fileHandle.getFile();
    const text = await file.text();
    const data = JSON.parse(text);
    return data;
  } catch (err: any) {
    console.error("Error loading file", err);
    return null;
  }
};

// Write data to the file - RETURNS STATUS
export const saveToLiveFile = async (
  orders: Order[],
  notes: Note[],
  employees: Employee[] = [],
  inventory: InventoryItem[] = [],
  galleryItems: GalleryItem[] = [],
): Promise<"success" | "permission_needed" | "error"> => {
  if (!fileHandle || !isSupported()) return "error";
  if (isSaving) return "success";

  try {
    const perm = fileHandle.queryPermission
      ? await fileHandle.queryPermission({ mode: "readwrite" })
      : "granted";
    if (perm !== "granted") {
      return "permission_needed";
    }

    isSaving = true;

    const data = {
      timestamp: new Date().toISOString(),
      orders,
      notes,
      employees,
      inventory,
      galleryItems,
      meta: "Auto-saved from Andrew App",
    };

    const writable = await fileHandle.createWritable();
    await writable.write(JSON.stringify(data, null, 2));
    await writable.close();
    return "success";
  } catch (err) {
    console.error("Failed to auto-save to file:", err);
    return "error";
  } finally {
    isSaving = false;
  }
};

export const requestWritePermission = async (): Promise<boolean> => {
  if (!fileHandle) return false;
  return await verifyPermission(fileHandle, true);
};

export const getFileName = () => (fileHandle ? fileHandle.name : null);
