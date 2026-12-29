import React from "react";
import ReactDOM from "react-dom/client";
import { Capacitor } from "@capacitor/core";
import App from "./App";
import ErrorBoundary from "./components/ErrorBoundary";
import "./index.css";

import { initModalScrollManager } from "./services/modalScrollManager";
import { loadSettings } from "./services/settingsService";
import { isElectron } from "./services/platformService";

// Immediately synchronize document title with customized appName from settings
try {
  const initialSettings = loadSettings();
  if (initialSettings && initialSettings.appName?.trim()) {
    document.title = initialSettings.appName.trim();
  }
} catch (e) {
  console.warn("Failed to load initial app title", e);
}

// Initialize smart modal scrollbar manager
initModalScrollManager();

// Global Chunk Load Error Handler for PWA Standalone / Mobile Launch
window.addEventListener("error", (event) => {
  if (
    navigator.onLine &&
    event.message &&
    (event.message.includes("Loading chunk") ||
     event.message.includes("Failed to fetch dynamically imported module") ||
     event.message.includes("Importing a module script failed"))
  ) {
    const reloaded = sessionStorage.getItem("chunk_reload");
    if (!reloaded) {
      sessionStorage.setItem("chunk_reload", "true");
      window.location.reload();
    }
  }
});

const rootElement = document.getElementById("root");
if (!rootElement) {
  throw new Error("Could not find root element to mount to");
}

// طلب تخزين مستمر (Persistent Storage)
if (navigator.storage && navigator.storage.persist) {
  navigator.storage.persist().then((persistent) => {
    if (persistent) {
      console.log("Storage will not be cleared except by explicit user action");
    }
  }).catch(() => {});
}

const collectOfflineAssetsToCache = async (): Promise<string[]> => {
  const urls = new Set<string>([
    "/",
    "/index.html",
    "/pwa-shell",
    "/offline-shell.html",
    "/manifest.json",
    "/about.html",
    "/privacy.html",
    "/terms.html",
    "/logo.png",
    "/icon.ico",
    "/apple-touch-icon.png",
    "/pwa-192x192.png",
    "/pwa-512x512.png",
    "/pwa-maskable-192x192.png",
    "/pwa-maskable-512x512.png",
    "/shortcuts/barcode.png",
    "/shortcuts/new_order.png",
    "/shortcuts/pos.png",
    "/shortcuts/quick_expense.png",
    "/shortcuts/quick_note.png",
    "/shortcuts/deliveries_today.png",
    "/shortcuts/calendar.png",
    "/shortcuts/employees.png",
    "/shortcuts/expenses.png",
    "/shortcuts/stats.png",
    "/shortcuts/inventory.png",
    "/shortcuts/customers.png",
    "/shortcuts/search.png",
    "/shortcuts/cloud_sync.png",
    "/shortcuts/open_order.png",
  ]);
  try {
    document
      .querySelectorAll(
        "script[src], link[rel='stylesheet'][href], link[rel='modulepreload'][href], link[rel='icon'][href], link[rel='apple-touch-icon'][href]"
      )
      .forEach((el) => {
        const attr = el.getAttribute("src") || el.getAttribute("href");
        if (
          attr &&
          !attr.startsWith("data:") &&
          !attr.includes("/@vite/client") &&
          !attr.includes("accounts.google.com/gsi")
        ) {
          urls.add(new URL(attr, window.location.origin).href);
        }
      });

    if (
      typeof performance !== "undefined" &&
      typeof performance.getEntriesByType === "function"
    ) {
      performance.getEntriesByType("resource").forEach((entry: any) => {
        const name = String(entry?.name || "");
        if (
          name &&
          !name.startsWith("data:") &&
          !name.includes("/@vite/client") &&
          !name.includes("/api/") &&
          !name.includes("googleapis.com/drive") &&
          !name.includes("accounts.google.com") &&
          (name.startsWith(window.location.origin) ||
            name.includes("fonts.googleapis.com") ||
            name.includes("fonts.gstatic.com"))
        ) {
          urls.add(name);
        }
      });
    }

    if (navigator.onLine) {
      const manifestRes = await fetch("/api/pwa-manifest-assets", {
        cache: "no-store",
      }).catch(() => null);
      if (manifestRes && manifestRes.ok) {
        const payload = await manifestRes.json().catch(() => null);
        if (Array.isArray(payload?.assets)) {
          for (const asset of payload.assets) {
            if (typeof asset === "string" && asset.trim()) {
              urls.add(new URL(asset, window.location.origin).href);
            }
          }
        }
      }
    }
  } catch {}
  return Array.from(urls);
};

// Service Worker Registration for Web/PWA (clean cache management handled by sw.js v33)
const shouldRegisterWebServiceWorker =
  typeof window !== "undefined" &&
  "serviceWorker" in navigator &&
  window.location.protocol.startsWith("http") &&
  !Capacitor.isNativePlatform() &&
  !isElectron();

if (shouldRegisterWebServiceWorker) {
  window.addEventListener("load", () => {
    const hadController = Boolean(navigator.serviceWorker.controller);

    navigator.serviceWorker
      .register("/sw.js", { scope: "/", updateViaCache: "none" })
      .then((registration) => {
        if (navigator.onLine) {
          registration.update().catch(() => {});
        }

        const pushAssets = async () => {
          try {
            const worker =
              registration.active || navigator.serviceWorker.controller;
            if (!worker) return;
            const urls = await collectOfflineAssetsToCache();
            worker.postMessage({
              type: "PRECACHE_ASSETS",
              urls,
            });
          } catch {}
        };

        let precacheScheduled = false;
        const scheduleSinglePrecache = () => {
          if (precacheScheduled) return;
          precacheScheduled = true;
          const run = () => {
            void pushAssets();
          };
          if (typeof (window as any).requestIdleCallback === "function") {
            (window as any).requestIdleCallback(run, { timeout: 4000 });
          } else {
            setTimeout(run, 2500);
          }
        };

        if (registration.active) {
          scheduleSinglePrecache();
        } else {
          navigator.serviceWorker.ready
            .then((reg) => {
              if (reg.active) scheduleSinglePrecache();
            })
            .catch(() => {});
        }

        registration.addEventListener("updatefound", () => {
          const newWorker = registration.installing;
          if (navigator.serviceWorker.controller) {
            window.dispatchEvent(
              new CustomEvent("andrew-sw-update-progress", {
                detail: {
                  active: true,
                  mode: "sw",
                  stage: "downloading",
                  title: "تحديث تطبيق الويب (PWA)",
                  message: "تم رصد نسخة جديدة من التطبيق، جاري تنزيل الملفات المحدثة...",
                  percent: 38,
                  stepIndex: 2,
                  totalSteps: 4,
                  canMinimize: true,
                },
              })
            );
          }
          newWorker?.addEventListener("statechange", () => {
            if (
              newWorker.state === "installed" &&
              navigator.serviceWorker.controller
            ) {
              console.log(
                "New service worker installed; activating immediately."
              );
              window.dispatchEvent(
                new CustomEvent("andrew-sw-update-progress", {
                  detail: {
                    active: true,
                    mode: "sw",
                    stage: "installing",
                    title: "تحديث تطبيق الويب (PWA)",
                    message: "اكتمل تنزيل التحديث، جاري تفعيل الإصدار الجديد...",
                    percent: 82,
                    stepIndex: 3,
                    totalSteps: 4,
                    canMinimize: false,
                  },
                })
              );
              newWorker.postMessage({ type: "SKIP_WAITING" });
            }
          });
        });
      })
      .catch((registrationError) => {
        console.log("SW registration failed: ", registrationError);
      });

    let isRefreshing = false;
    navigator.serviceWorker.addEventListener("controllerchange", () => {
      if (!hadController || !navigator.onLine || isRefreshing) return;
      try {
        const lastReload = Number(sessionStorage.getItem("andrew_sw_ctrl_reload") || "0");
        if (Date.now() - lastReload < 15000) return;
        sessionStorage.setItem("andrew_sw_ctrl_reload", String(Date.now()));
      } catch {}
      isRefreshing = true;
      window.dispatchEvent(
        new CustomEvent("andrew-sw-update-progress", {
          detail: {
            active: true,
            mode: "sw",
            stage: "restarting",
            title: "جاري تشغيل النسخة المحدثة",
            message: "تم التثبيت بنجاح! يتم الآن إعادة تحميل التطبيق...",
            percent: 100,
            stepIndex: 4,
            totalSteps: 4,
            canMinimize: false,
          },
        })
      );
      setTimeout(() => {
        window.location.reload();
      }, 350);
    });
  });
}

const root = ReactDOM.createRoot(rootElement);
root.render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>
);

try {
  (window as any).__andrewAppMounted = true;
  localStorage.setItem("andrew_boot_intro_seen", "true");
  document.documentElement.style.backgroundColor = "";
  document.documentElement.classList.remove("andrew-skip-boot");
  sessionStorage.removeItem("chunk_reload");
  sessionStorage.removeItem("andrew_sw_recovery");
} catch {}
