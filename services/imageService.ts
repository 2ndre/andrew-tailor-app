import { Capacitor } from "@capacitor/core";
import { Filesystem, Directory } from "@capacitor/filesystem";
import { useAppStore } from "../store/useAppStore";
import { isElectron, getIpcRenderer } from "./platformService";

/**
 * Saves an image efficiently based on the platform.
 */
export const saveImage = async (file: File): Promise<string> => {
  // Check for Low Storage Mode
  const { settings } = useAppStore.getState();
  const quality = settings.lowStorageMode ? 0.5 : 0.7; // Lower quality if mode is on

  // 1. Compress Image first (Client Side)
  const compressedBase64 = await compressImage(file, quality);

  if (Capacitor.isNativePlatform()) {
    try {
      const fileName = `Andrew_Media/IMG_${Date.now()}_${Math.floor(Math.random() * 1000)}.jpg`;
      const data = compressedBase64.split(",")[1];

      // Write a copy locally for secure local storage/file system backup
      await Filesystem.writeFile({
        path: fileName,
        data: data,
        directory: Directory.Documents,
        recursive: true,
      }).catch((writeErr) =>
        console.error("Optional filesystem write failed", writeErr),
      );
    } catch (e) {
      console.error("Native write safety copy failed", e);
    }
  }

  if (isElectron()) {
    try {
      const ipcRenderer = getIpcRenderer();
      if (ipcRenderer) {
        const fileName = `img_${Date.now()}.jpg`;
        // Write copies locally on electron disk
        await ipcRenderer
          .invoke("save-image-disk", {
            data: compressedBase64,
            name: fileName,
          })
          .catch((elecErr: any) =>
            console.error("Optional Electron disk write failed", elecErr),
          );
      }
    } catch (e) {
      console.error("Electron save safety copy failed", e);
    }
  }

  // Always return base64 so that it is universally portable and syncs perfectly with Cloud/Drive
  return compressedBase64;
};

/**
 * Compresses an image file to a reasonable size/quality
 */
const compressImage = (file: File, quality = 0.7): Promise<string> => {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.readAsDataURL(file);
    reader.onload = (event) => {
      const img = new Image();
      img.src = event.target?.result as string;
      img.onload = () => {
        const canvas = document.createElement("canvas");
        let width = img.width;
        let height = img.height;

        // Max dimension 1200px is good for detail but low size
        const MAX_SIZE = 1200;
        if (width > height) {
          if (width > MAX_SIZE) {
            height *= MAX_SIZE / width;
            width = MAX_SIZE;
          }
        } else {
          if (height > MAX_SIZE) {
            width *= MAX_SIZE / height;
            height = MAX_SIZE;
          }
        }

        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          useAppStore
            .getState()
            .showDialog({
              title: "خطأ",
              message: "فشل تهيئة لوحة الرسم لمعالجة الصورة.",
              variant: "danger",
            });
          return reject(new Error("Canvas context failed"));
        }
        ctx.drawImage(img, 0, 0, width, height);

        resolve(canvas.toDataURL("image/jpeg", quality));
      };
      img.onerror = () => {
        useAppStore
          .getState()
          .showDialog({
            title: "خطأ",
            message: "ملف الصورة غير صالح أو تالف.",
            variant: "danger",
          });
        reject(new Error("Image failed to load"));
      };
    };
    reader.onerror = () => {
      useAppStore
        .getState()
        .showDialog({
          title: "خطأ",
          message: "فشل قراءة ملف الصورة.",
          variant: "danger",
        });
      reject(new Error("FileReader failed"));
    };
  });
};

/**
 * Optimizes an existing base64 image string.
 * Used for batch optimization.
 */
export const optimizeBase64String = (
  base64Str: string,
  quality = 0.5,
): Promise<string> => {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.src = base64Str;
    img.onload = () => {
      const canvas = document.createElement("canvas");
      let width = img.width;
      let height = img.height;
      const MAX_SIZE = 1000; // More aggressive for bulk optimizer

      if (width > height) {
        if (width > MAX_SIZE) {
          height *= MAX_SIZE / width;
          width = MAX_SIZE;
        }
      } else {
        if (height > MAX_SIZE) {
          width *= MAX_SIZE / height;
          height = MAX_SIZE;
        }
      }

      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d");
      if (!ctx) return resolve(base64Str);

      ctx.drawImage(img, 0, 0, width, height);
      resolve(canvas.toDataURL("image/jpeg", quality));
    };
    img.onerror = () => resolve(base64Str); // Return original if fail
  });
};

/**
 * Migrates local Capacitor image file paths to portable base64 strings in the database.
 * This runs on app startup when running natively to make sure images are uploaded correctly to cloud.
 */
export const migrateLocalImagesToBase64 = async (
  orders: any[],
  notes: any[],
  expenses: any[],
  onUpdate: (updatedData: {
    orders?: any[];
    notes?: any[];
    expenses?: any[];
  }) => void,
) => {
  if (!Capacitor.isNativePlatform()) return;

  const updatedOrders = [...orders];
  const updatedNotes = [...notes];
  const updatedExpenses = [...expenses];
  let hasChanges = false;

  // Helper to extract native path and read it as base64
  const convertLocalPath = async (url: string): Promise<string | null> => {
    if (!url || typeof url !== "string") return null;
    if (!url.includes("_capacitor_file_") && !url.startsWith("file://"))
      return null;

    const match = url.match(/(Andrew_Media\/IMG_[a-zA-Z0-9_\-]+\.jpg)/i);
    if (!match) return null;

    const relativePath = match[1];
    try {
      const result = await Filesystem.readFile({
        path: relativePath,
        directory: Directory.Documents,
      });
      const base64Data = typeof result.data === "string" ? result.data : "";
      if (!base64Data) return null;
      return base64Data.startsWith("data:")
        ? base64Data
        : `data:image/jpeg;base64,${base64Data}`;
    } catch (e) {
      console.error(`Failed to read local file: ${relativePath}`, e);
      return null;
    }
  };

  // 1. Migrate Orders Images
  for (let i = 0; i < updatedOrders.length; i++) {
    const order = updatedOrders[i];
    if (order.images && Array.isArray(order.images)) {
      let orderChanged = false;
      const newImages = await Promise.all(
        order.images.map(async (img: any) => {
          const base64 = await convertLocalPath(img);
          if (base64) {
            orderChanged = true;
            return base64;
          }
          return img;
        }),
      );
      if (orderChanged) {
        updatedOrders[i] = {
          ...order,
          images: newImages,
          lastModified: new Date().toISOString(),
        };
        hasChanges = true;
      }
    }
  }

  // 2. Migrate Notes Images
  for (let i = 0; i < updatedNotes.length; i++) {
    const note = updatedNotes[i];
    if (note.images && Array.isArray(note.images)) {
      let noteChanged = false;
      const newImages = await Promise.all(
        note.images.map(async (img: any) => {
          const base64 = await convertLocalPath(img);
          if (base64) {
            noteChanged = true;
            return base64;
          }
          return img;
        }),
      );
      if (noteChanged) {
        updatedNotes[i] = {
          ...note,
          images: newImages,
          lastModified: new Date().toISOString(),
        };
        hasChanges = true;
      }
    }
  }

  // 3. Migrate Expenses Receipt Image
  for (let i = 0; i < updatedExpenses.length; i++) {
    const expense = updatedExpenses[i];
    if (expense.receiptImage && typeof expense.receiptImage === "string") {
      const base64 = await convertLocalPath(expense.receiptImage);
      if (base64) {
        updatedExpenses[i] = {
          ...expense,
          receiptImage: base64,
          lastModified: new Date().toISOString(),
        };
        hasChanges = true;
      }
    }
  }

  if (hasChanges) {
    onUpdate({
      orders: updatedOrders,
      notes: updatedNotes,
      expenses: updatedExpenses,
    });
  }
};
