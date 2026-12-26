import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function readCurrentAppVersion(): string {
  for (const rel of ["package.json", "public/version.json"]) {
    try {
      const raw = fs.readFileSync(path.resolve(__dirname, rel), "utf8");
      const parsed = JSON.parse(raw);
      if (typeof parsed?.version === "string" && /^\d+\.\d+\.\d+$/.test(parsed.version.trim())) {
        return parsed.version.trim();
      }
    } catch {}
  }
  return "0.0.0";
}

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [react()],
  base: "./",
  define: {
    __APP_BUILD_TIMESTAMP__: JSON.stringify(new Date().toISOString()),
    __APP_BUNDLE_VERSION__: JSON.stringify(readCurrentAppVersion()),
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./"),
      "react": path.resolve(__dirname, "node_modules/react"),
      "react-dom": path.resolve(__dirname, "node_modules/react-dom"),
      "react-dom/client": path.resolve(__dirname, "node_modules/react-dom/client"),
      "react/jsx-runtime": path.resolve(__dirname, "node_modules/react/jsx-runtime"),
      "react/jsx-dev-runtime": path.resolve(__dirname, "node_modules/react/jsx-dev-runtime"),
    },
    dedupe: ["react", "react-dom", "react-dom/client", "react/jsx-runtime", "react/jsx-dev-runtime"],
  },
  server: {
    port: 3000,
    watch: {
      ignored: ["**/android/**", "**/ios/**", "**/dist/**", "**/dist-server/**", "**/dist_exe/**"],
    },
  },
  optimizeDeps: {
    entries: ["index.html"],
    include: [
      "react",
      "react-dom",
      "react-dom/client",
      "react/jsx-runtime",
      "react/jsx-dev-runtime",
      "zustand",
      "use-sync-external-store",
      "lucide-react",
      "dexie",
      "idb-keyval",
      "print-js",
      "html2canvas",
      "jsbarcode",
      "qrcode",
      "@zxing/library",
      "@capacitor/core",
      "@capacitor/app",
      "@capacitor/browser",
      "@capacitor/camera",
      "@capacitor/clipboard",
      "@capacitor/filesystem",
      "@capacitor/haptics",
      "@capacitor/keyboard",
      "@capacitor/local-notifications",
      "@capacitor/preferences",
      "@capacitor/share",
      "@capacitor/status-bar",
      "@capgo/capacitor-native-biometric",
      "@codetrix-studio/capacitor-google-auth",
    ],
    exclude: ["onnxruntime-web"],
  },
  build: {
    outDir: "dist",
    emptyOutDir: true,
    chunkSizeWarningLimit: 1000,
    rollupOptions: {
      output: {
        manualChunks: {
          "vendor-ui": ["lucide-react"],
          "vendor-db": ["dexie", "idb-keyval"],
          "vendor-capacitor": [
            "@capacitor/core",
            "@capacitor/app",
            "@capacitor/preferences",
            "@capacitor/filesystem",
          ],
        },
      },
    },
  },
});
