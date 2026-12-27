import {
  app,
  BrowserWindow,
  ipcMain,
  shell,
  dialog,
  Tray,
  Menu,
  Notification,
  globalShortcut,
  powerSaveBlocker,
  powerMonitor,
  systemPreferences,
  clipboard,
  nativeImage,
  net as electronNet,
} from "electron";
import path from "path";
import os from "os";
import { fileURLToPath, pathToFileURL } from "url";
import fs from "fs";
import http from "http";
import net from "net";
import { execFile, execFileSync } from "child_process";

// Setup paths for ES Modules
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Set App ID for Windows Notifications
app.setAppUserModelId("com.andrew.tailorapp");

let mainWindow = null;
let tray = null;
let isQuitting = false;
let hasShownMainWindow = false;
let pendingDesktopLaunchEvent = null;
let psbId = null;
let pendingBtCallback = null;
let pendingBtChooserTimer = null;
let pendingBtTimeoutTimer = null;
let btForcePickerNext = false;
let btChooserVisible = false;

const ALLOWED_EXTERNAL_PROTOCOLS = new Set([
  "https:",
  "http:",
  "mailto:",
  "tel:",
  "whatsapp:",
]);
const ALLOWED_PERMISSIONS = new Set([
  "notifications",
  "media",
  "camera",
  "microphone",
  "mediaKeySystem",
  "clipboard-read",
  "clipboard-write",
  "clipboard-sanitized-write",
  "screen-wake-lock",
  "speaker-selection",
  "storage-access",
  "fullscreen",
  "hid",
  "serial",
  "usb",
  "bluetooth",
  "window-management",
  "local-fonts",
  "fileSystem",
  "publickey-credentials-get",
  "publickey-credentials-create",
  "security-key",
  "background-sync",
  "periodic-background-sync",
]);

const DEFAULT_DESKTOP_BEHAVIOR = {
  launchOnStartup: false,
  minimizeToTrayOnClose: true,
};

const getBehaviorConfigPath = () =>
  path.join(app.getPath("userData"), "desktop-behavior.json");

const getBluetoothPrinterConfigPath = () =>
  path.join(app.getPath("userData"), "bluetooth-printer.json");

const loadPreferredBluetoothPrinter = () => {
  try {
    const file = getBluetoothPrinterConfigPath();
    if (fs.existsSync(file)) {
      const parsed = JSON.parse(fs.readFileSync(file, "utf-8"));
      return {
        id: String(parsed?.id || ""),
        name: String(parsed?.name || ""),
      };
    }
  } catch {}
  return { id: "", name: "" };
};

const savePreferredBluetoothPrinter = (id, name) => {
  try {
    const file = getBluetoothPrinterConfigPath();
    fs.writeFileSync(
      file,
      JSON.stringify({ id: String(id || ""), name: String(name || "") }, null, 2),
      "utf-8"
    );
  } catch (err) {
    console.warn("Failed to save preferred Bluetooth printer:", err);
  }
};

const loadDesktopBehavior = () => {
  try {
    const file = getBehaviorConfigPath();
    if (fs.existsSync(file)) {
      const parsed = JSON.parse(fs.readFileSync(file, "utf-8"));
      return {
        launchOnStartup: Boolean(parsed.launchOnStartup),
        minimizeToTrayOnClose:
          parsed.minimizeToTrayOnClose !== undefined
            ? Boolean(parsed.minimizeToTrayOnClose)
            : true,
      };
    }
  } catch (err) {
    console.warn("Failed to read desktop behavior config:", err);
  }
  return { ...DEFAULT_DESKTOP_BEHAVIOR };
};

const saveDesktopBehavior = (nextBehavior) => {
  const merged = {
    ...loadDesktopBehavior(),
    ...nextBehavior,
  };
  try {
    fs.writeFileSync(getBehaviorConfigPath(), JSON.stringify(merged, null, 2), "utf-8");
  } catch (err) {
    console.warn("Failed to save desktop behavior config:", err);
  }
  applyLoginItemSetting(merged.launchOnStartup);
  rebuildTrayMenu();
  return merged;
};

const applyLoginItemSetting = (enabled) => {
  try {
    if (!app.isPackaged) return;
    app.setLoginItemSettings({
      openAtLogin: Boolean(enabled),
      path: process.execPath,
      args: enabled ? ["--hidden"] : [],
    });
  } catch (err) {
    console.error("Failed to update login item settings:", err);
  }
};

const getCustomLogoPath = () =>
  path.join(app.getPath("userData"), "custom-app-logo.png");

const getCustomIcoPath = () =>
  path.join(app.getPath("userData"), "custom-app-icon.ico");

const getCustomMetaPath = () =>
  path.join(app.getPath("userData"), "custom-app-meta.json");

const loadCustomBrandMeta = () => {
  try {
    const metaPath = getCustomMetaPath();
    if (fs.existsSync(metaPath)) {
      const parsed = JSON.parse(fs.readFileSync(metaPath, "utf-8"));
      return {
        appName: String(parsed?.appName || "").trim(),
        splashBgColor: String(parsed?.splashBgColor || "").trim(),
        logoBgColor: String(parsed?.logoBgColor || "").trim(),
        logoMaskColor: String(parsed?.logoMaskColor || "").trim(),
        customIconFile: String(parsed?.customIconFile || "").trim(),
      };
    }
  } catch {}
  return {
    appName: "",
    splashBgColor: "",
    logoBgColor: "",
    logoMaskColor: "",
    customIconFile: "",
  };
};

const cleanupOldCustomIcons = (keepFileName = "") => {
  try {
    const userData = app.getPath("userData");
    const entries = fs.readdirSync(userData);
    for (const name of entries) {
      if (
        name !== keepFileName &&
        /^custom-app-icon(-\d+)?\.ico$/i.test(name)
      ) {
        try {
          fs.unlinkSync(path.join(userData, name));
        } catch {}
      }
    }
  } catch {}
};

const createPngIcoBuffer = (pngBuffer) => {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // Reserved
  header.writeUInt16LE(1, 2); // ICO type
  header.writeUInt16LE(1, 4); // Image count

  const entry = Buffer.alloc(16);
  entry.writeUInt8(0, 0); // 256px width
  entry.writeUInt8(0, 1); // 256px height
  entry.writeUInt8(0, 2); // Color palette count
  entry.writeUInt8(0, 3); // Reserved
  entry.writeUInt16LE(1, 4); // Color planes
  entry.writeUInt16LE(32, 6); // Bits per pixel
  entry.writeUInt32LE(pngBuffer.length, 8); // Size of PNG bytes
  entry.writeUInt32LE(22, 12); // Offset (6 + 16)

  return Buffer.concat([header, entry, pngBuffer]);
};

const createMultiSizeIcoBuffer = (sourceImg) => {
  const sizes = [16, 32, 48, 64, 128, 256];
  const images = [];
  for (const size of sizes) {
    try {
      const buf = sourceImg
        .resize({ width: size, height: size, quality: "best" })
        .toPNG();
      if (buf && buf.length > 0) {
        images.push({ size, buf });
      }
    } catch {}
  }
  if (images.length === 0) {
    return createPngIcoBuffer(sourceImg.toPNG());
  }

  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(images.length, 4);

  const entries = [];
  let offset = 6 + images.length * 16;
  for (const { size, buf } of images) {
    const entry = Buffer.alloc(16);
    entry.writeUInt8(size >= 256 ? 0 : size, 0);
    entry.writeUInt8(size >= 256 ? 0 : size, 1);
    entry.writeUInt8(0, 2);
    entry.writeUInt8(0, 3);
    entry.writeUInt16LE(1, 4);
    entry.writeUInt16LE(32, 6);
    entry.writeUInt32LE(buf.length, 8);
    entry.writeUInt32LE(offset, 12);
    entries.push(entry);
    offset += buf.length;
  }

  return Buffer.concat([header, ...entries, ...images.map((i) => i.buf)]);
};

const resolveIconPath = () => {
  try {
    const meta = loadCustomBrandMeta();
    if (meta.customIconFile) {
      const safePath = resolveSafeChildPath(app.getPath("userData"), meta.customIconFile);
      if (fs.existsSync(safePath)) return safePath;
    }
    const customIco = getCustomIcoPath();
    if (fs.existsSync(customIco)) return customIco;
    const customPng = getCustomLogoPath();
    if (fs.existsSync(customPng)) return customPng;
  } catch {}
  if (app.isPackaged) {
    return path.join(process.resourcesPath, "public/icon.ico");
  }
  return path.join(__dirname, "../public/icon.ico");
};

const resolveLogoIconPath = () => {
  try {
    const customPng = getCustomLogoPath();
    if (fs.existsSync(customPng)) return customPng;
  } catch {}
  const candidates = app.isPackaged
    ? [
        path.join(process.resourcesPath, "public/logo.png"),
        path.join(process.resourcesPath, "public/pwa-192x192.png"),
        path.join(process.resourcesPath, "public/icon.ico"),
      ]
    : [
        path.join(__dirname, "../public/logo.png"),
        path.join(__dirname, "../public/pwa-192x192.png"),
        path.join(__dirname, "../public/icon.ico"),
      ];
  for (const p of candidates) {
    try {
      if (fs.existsSync(p)) return p;
    } catch {}
  }
  return resolveIconPath();
};

const resolveSafeChildPath = (baseDir, untrustedName) => {
  const resolvedBase = path.resolve(baseDir);
  const resolvedTarget = path.resolve(resolvedBase, String(untrustedName || ""));
  if (
    resolvedTarget !== resolvedBase &&
    !resolvedTarget.startsWith(resolvedBase + path.sep)
  ) {
    throw new Error(`Unsafe file path rejected: ${untrustedName}`);
  }
  return resolvedTarget;
};

const isSafeExternalUrl = (rawUrl) => {
  try {
    const parsed = new URL(String(rawUrl || ""));
    return ALLOWED_EXTERNAL_PROTOCOLS.has(parsed.protocol.toLowerCase());
  } catch {
    return false;
  }
};

const escapeXml = (str = "") =>
  String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");

const normalizeWhatsAppPhoneDesktop = (rawPhone) => {
  if (!rawPhone) return "";
  let clean = String(rawPhone)
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/[^\d+]/g, "");
  if (clean.startsWith("+")) clean = clean.slice(1);
  if (clean.startsWith("00")) clean = clean.slice(2);
  if (clean.length === 11 && clean.startsWith("01")) {
    clean = "2" + clean;
  } else if (
    clean.length === 10 &&
    (clean.startsWith("10") ||
      clean.startsWith("11") ||
      clean.startsWith("12") ||
      clean.startsWith("15"))
  ) {
    clean = "20" + clean;
  }
  return clean;
};

const isWhatsAppDesktopInstalled = () => {
  try {
    const appName = app.getApplicationNameForProtocol("whatsapp://");
    return Boolean(appName && String(appName).trim().length > 0);
  } catch {
    return false;
  }
};

const encodeWhatsAppQueryDesktop = (phone, text) => {
  const parts = [];
  if (phone) parts.push(`phone=${encodeURIComponent(phone)}`);
  if (text) parts.push(`text=${encodeURIComponent(text)}`);
  return parts.join("&");
};

const buildWhatsappDirectUrl = (phone, customerName) => {
  const clean = normalizeWhatsAppPhoneDesktop(phone);
  if (!clean) return "";
  const msg = `مرحباً ${customerName || ""}،\nنعتذر عن التأخير. تم تأجيل موعد تسليم طلبك يومين لظروف العمل. شكراً لتفهمكم. 🙏`;
  const query = encodeWhatsAppQueryDesktop(clean, msg);
  if (isWhatsAppDesktopInstalled()) {
    return `whatsapp://send?${query}`;
  }
  return `https://web.whatsapp.com/send?${query}`;
};

const toFileUrlSafe = (p) => {
  try {
    return p ? pathToFileURL(p).href : "";
  } catch {
    return "";
  }
};

const showActionConfirmationToast = (actionId, payload = {}) => {
  try {
    let title = "✅ تم التنفيذ بدون فتح التطبيق";
    let body = "تم تنفيذ الإجراء وتحديث البيانات في الخلفية.";
    let waUrl = "";

    if (actionId === "complete_order") {
      title = "✅ تم تسليم الطلب";
      body = payload.customerName
        ? `تم تحويل طلب «${payload.customerName}» إلى تم التسليم.`
        : "تم تحويل الطلب إلى تم التسليم دون فتح التطبيق.";
    } else if (actionId === "postpone_order") {
      title = "↻ تم تأجيل الطلب يومين";
      body = payload.customerName
        ? `تم تأجيل موعد تسليم طلب «${payload.customerName}» يومين.`
        : "تم تأجيل موعد التسليم يومين في الخلفية.";
      waUrl = buildWhatsappDirectUrl(payload.phone, payload.customerName);
    } else if (actionId === "done_note" || actionId === "dismiss_note") {
      title = "✅ تم إنجاز الملاحظة";
      body = "تم إنهاء تذكير الملاحظة دون فتح التطبيق.";
    } else if (actionId === "snooze_note") {
      title = "⏱ تم تأجيل الملاحظة ساعة";
      body = "سيتم تذكيرك بالملاحظة مجدداً بعد 60 دقيقة.";
    } else if (actionId === "disable_item") {
      title = "⊘ تم تعطيل تنبيهات الصنف";
      body = "تم إيقاف تنبيهات نقص المخزون لهذا الصنف.";
    } else if (actionId === "snooze_inventory") {
      title = "⏱ تم تأجيل تنبيه المخزون";
      body = "تم تأجيل التذكير لوقت لاحق دون فتح التطبيق.";
    } else if (actionId === "mark_read") {
      title = "✅ تم تأكيد القراءة";
      body = "تم تسجيل قراءة الإشعار في الخلفية.";
    } else if (actionId === "snooze_test") {
      title = "⏱ تذكير بعد دقيقة";
      body = "سيصلك إشعار تجريبي جديد خلال 60 ثانية.";
    }

    const logoFileUrl = toFileUrlSafe(resolveLogoIconPath());
    const logoXml = logoFileUrl
      ? `<image placement="appLogoOverride" hint-crop="circle" src="${escapeXml(logoFileUrl)}" />`
      : "";

    if (process.platform === "win32" && waUrl) {
      const xml = `<toast launch="andrew-tailor://noop" duration="short"><visual><binding template="ToastGeneric">${logoXml}<text>${escapeXml(title)}</text><text>${escapeXml(body)}</text></binding></visual><audio silent="true" /><actions><action content="${escapeXml("💬 مراسلة العميل واتساب")}" arguments="${escapeXml(waUrl)}" activationType="protocol" /></actions></toast>`;
      const toast = new Notification({ toastXml: xml });
      toast.show();
      return;
    }

    const toast = new Notification({
      title,
      body,
      icon: resolveLogoIconPath(),
      silent: true,
    });
    toast.show();
  } catch {}
};

const extractNotifProtocolFromArgs = (argv = []) => {
  for (const rawArg of argv) {
    if (typeof rawArg !== "string") continue;
    const arg = rawArg.trim().replace(/^["']|["']$/g, "");
    if (!/^andrew-tailor:\/\//i.test(arg)) continue;
    try {
      const parsed = new URL(arg);
      const host = (parsed.hostname || "").toLowerCase();
      if (host === "notif-action") {
        return {
          kind: "notif-action",
          actionId: parsed.searchParams.get("actionId") || "",
          type: parsed.searchParams.get("type") || "system",
          subType: parsed.searchParams.get("subType") || "",
          targetId: parsed.searchParams.get("targetId") || "",
          phone: parsed.searchParams.get("phone") || "",
          customerName: parsed.searchParams.get("customerName") || "",
          title: parsed.searchParams.get("title") || "",
          body: parsed.searchParams.get("body") || "",
        };
      }
      if (host === "notif-tap") {
        return {
          kind: "notif-tap",
          type: parsed.searchParams.get("type") || "system",
          targetId: parsed.searchParams.get("targetId") || "",
        };
      }
      if (host === "sync") {
        return { kind: "sync" };
      }
    } catch {}
  }
  return null;
};

const dispatchDesktopNotification = ({ title, body, actions = [], data = {}, silent = false } = {}) => {
  const safeTitle = String(title || "أندرو");
  const safeBody = String(body || "");
  const isSilent = Boolean(silent || data?.silent);
  const actionList = Array.isArray(actions) ? actions : [];
  const actionMap = Array.isArray(data?.actionMap) ? data.actionMap : [];

  const sendActionToRenderer = (actionId) => {
    if (!actionId) return;
    const payload = {
      actionId,
      type: data?.type || "system",
      subType: data?.subType || "",
      targetId: data?.targetId || data?.id || "",
      phone: data?.phone || "",
      customerName: data?.customerName || "",
      title: safeTitle,
      body: safeBody,
    };
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send("electron-notification-action", payload);
    }
    showActionConfirmationToast(actionId, payload);
  };

  const logoPath = resolveLogoIconPath();

  const buildStandardNotification = () => {
    const notification = new Notification({
      title: safeTitle,
      body: safeBody,
      silent: isSilent,
      actions: actionList.map((a) =>
        typeof a === "string"
          ? { type: "button", text: a }
          : { type: a.type || "button", text: a.text || a.title || "" }
      ),
      icon: logoPath,
    });

    if (data) {
      notification.on("action", (_ev, index) => {
        const actionId =
          actionMap[index] ||
          (typeof actionList[index] === "object" ? actionList[index]?.id : null);
        sendActionToRenderer(actionId);
      });

      notification.on("click", () => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          if (mainWindow.isMinimized()) mainWindow.restore();
          mainWindow.show();
          mainWindow.focus();
          mainWindow.webContents.send("deep-link-action", {
            type: data.type,
            targetId: data.targetId || data.id,
            id: `notif-${Date.now()}`,
          });
        }
      });
    }

    notification.show();
    return notification;
  };

  if (process.platform === "win32" && actionList.length > 0) {
    try {
      const actionsXml = actionList
        .slice(0, 4)
        .map((act, idx) => {
          const actLabel = typeof act === "string" ? act : act?.text || act?.title || "";
          const actId =
            (typeof act === "object" && act?.id) ||
            actionMap[idx] ||
            "";
          if (!actLabel || !actId) return "";
          const params = new URLSearchParams({
            actionId: String(actId),
            type: String(data?.type || "system"),
            subType: String(data?.subType || ""),
            targetId: String(data?.targetId || data?.id || ""),
            phone: String(data?.phone || ""),
            customerName: String(data?.customerName || ""),
            title: safeTitle,
            body: safeBody,
          });
          const protoUrl = `andrew-tailor://notif-action?${params.toString()}`;
          return `<action content="${escapeXml(actLabel)}" arguments="${escapeXml(protoUrl)}" activationType="protocol" />`;
        })
        .filter(Boolean)
        .join("");

      if (actionsXml) {
        const tapParams = new URLSearchParams({
          type: String(data?.type || "system"),
          targetId: String(data?.targetId || data?.id || ""),
        });
        const launchUrl = `andrew-tailor://notif-tap?${tapParams.toString()}`;
        const logoFileUrl = toFileUrlSafe(logoPath);
        const logoXml = logoFileUrl
          ? `<image placement="appLogoOverride" hint-crop="circle" src="${escapeXml(logoFileUrl)}" />`
          : "";
        const audioXml = isSilent ? `<audio silent="true" />` : "";
        const toastXml = `<toast launch="${escapeXml(launchUrl)}" scenario="reminder"><visual><binding template="ToastGeneric">${logoXml}<text>${escapeXml(safeTitle)}</text><text>${escapeXml(safeBody)}</text></binding></visual>${audioXml}<actions>${actionsXml}</actions></toast>`;

        const winNotif = new Notification({ toastXml });
        winNotif.once("failed", () => {
          try {
            buildStandardNotification();
          } catch {}
        });
        winNotif.on("click", () => {
          if (mainWindow && !mainWindow.isDestroyed()) {
            if (mainWindow.isMinimized()) mainWindow.restore();
            mainWindow.show();
            mainWindow.focus();
            mainWindow.webContents.send("deep-link-action", {
              type: data?.type,
              targetId: data?.targetId || data?.id,
              id: `notif-${Date.now()}`,
            });
          }
        });
        winNotif.show();
        return winNotif;
      }
    } catch (err) {
      console.warn("WinRT toastXml fallback to standard Notification:", err);
    }
  }

  return buildStandardNotification();
};

const extractShortcutFromArgs = (argv = []) => {
  for (const arg of argv) {
    if (typeof arg !== "string") continue;
    if (arg.startsWith("--shortcut=")) {
      return arg.slice("--shortcut=".length).trim() || null;
    }
    if (arg.includes("shortcut=")) {
      try {
        const parsed = new URL(arg);
        return parsed.searchParams.get("shortcut");
      } catch {
        // Ignore non-URL argument
      }
    }
  }
  return null;
};

const showAndFocusMainWindow = () => {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (!hasShownMainWindow) {
    hasShownMainWindow = true;
    mainWindow.maximize();
  }
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
};

const triggerWindowShortcut = (shortcut) => {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  showAndFocusMainWindow();
  mainWindow.webContents.send("electron-shortcut", shortcut);
};

const getDevAppArg = () => `"${path.join(__dirname, "..")}"`;

const setupWindowsJumpList = () => {
  if (process.platform !== "win32" || typeof app.setUserTasks !== "function") return;
  try {
    const iconPath = resolveIconPath();
    const program = process.execPath;
    const baseArgs = app.isPackaged ? [] : [getDevAppArg()];
    app.setUserTasks([
      {
        program,
        arguments: [...baseArgs, "--shortcut=barcode"].join(" "),
        iconPath,
        iconIndex: 0,
        title: "مسح باركود بالكاميرا",
        description: "فتح الماسح الضوئي والبحث الفوري في النظام",
      },
      {
        program,
        arguments: [...baseArgs, "--shortcut=quick_expense"].join(" "),
        iconPath,
        iconIndex: 0,
        title: "تسجيل مصروف سريع",
        description: "فتح نافذة تسجيل المصروف السريع",
      },
      {
        program,
        arguments: [...baseArgs, "--shortcut=new_order"].join(" "),
        iconPath,
        iconIndex: 0,
        title: "إضافة طلب جديد",
        description: "إنشاء طلب خياطة جديد مباشرة",
      },
      {
        program,
        arguments: [...baseArgs, "--shortcut=pos"].join(" "),
        iconPath,
        iconIndex: 0,
        title: "نقطة بيع سريعة (كاشير)",
        description: "فتح شاشة البيع السريع",
      },
      {
        program,
        arguments: [...baseArgs, "--shortcut=deliveries_today"].join(" "),
        iconPath,
        iconIndex: 0,
        title: "تسليمات اليوم",
        description: "عرض الطلبات المستحقة أو الجاهزة اليوم",
      },
      {
        program,
        arguments: [...baseArgs, "--shortcut=calendar"].join(" "),
        iconPath,
        iconIndex: 0,
        title: "تقويم العمل",
        description: "فتح تقويم المواعيد والتسليمات الشهري والأسبوعي",
      },
      {
        program,
        arguments: [...baseArgs, "--shortcut=employees"].join(" "),
        iconPath,
        iconIndex: 0,
        title: "الموظفين والرواتب",
        description: "إدارة الموظفين والرواتب وسجل الحضور والإنتاجية",
      },
      {
        program,
        arguments: [...baseArgs, "--shortcut=expenses"].join(" "),
        iconPath,
        iconIndex: 0,
        title: "إدارة المصروفات",
        description: "فتح سجل المصروفات اليومية والفواتير",
      },
      {
        program,
        arguments: [...baseArgs, "--shortcut=stats"].join(" "),
        iconPath,
        iconIndex: 0,
        title: "مركز التقارير الموحد",
        description: "عرض التقارير المالية والخزينة والأرباح",
      },
    ]);
  } catch (err) {
    console.warn("Windows Jump List setup notice:", err);
  }
};

const rebuildTrayMenu = () => {
  if (!tray || tray.isDestroyed()) return;
  const behavior = loadDesktopBehavior();
  const contextMenu = Menu.buildFromTemplate([
    {
      label: "فتح التطبيق",
      click: () => {
        showAndFocusMainWindow();
      },
    },
    { type: "separator" },
    {
      label: "📷 مسح باركود فوري (Ctrl+Shift+B)",
      click: () => triggerWindowShortcut("barcode"),
    },
    {
      label: "💸 تسجيل مصروف سريع (Ctrl+Shift+E)",
      click: () => triggerWindowShortcut("quick_expense"),
    },
    {
      label: "📝 ملاحظة سريعة",
      click: () => triggerWindowShortcut("quick_note"),
    },
    {
      label: "✂️ إضافة طلب جديد",
      click: () => triggerWindowShortcut("new_order"),
    },
    {
      label: "🛒 نقطة بيع سريعة (كاشير)",
      click: () => triggerWindowShortcut("pos"),
    },
    {
      label: "📅 تسليمات اليوم",
      click: () => triggerWindowShortcut("deliveries_today"),
    },
    {
      label: "🗓️ تقويم العمل والمواعيد",
      click: () => triggerWindowShortcut("calendar"),
    },
    {
      label: "👥 الموظفين والرواتب",
      click: () => triggerWindowShortcut("employees"),
    },
    {
      label: "🧾 سجل المصروفات والخزينة",
      click: () => triggerWindowShortcut("expenses"),
    },
    {
      label: "📊 مركز التقارير الموحد",
      click: () => triggerWindowShortcut("stats"),
    },
    {
      label: "☁️ مزامنة سحابية صامتة الآن",
      click: () => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send("trigger-tray-sync");
        }
      },
    },
    { type: "separator" },
    {
      label: "إخفاء في شريط المهام عند الإغلاق",
      type: "checkbox",
      checked: behavior.minimizeToTrayOnClose,
      click: (item) => {
        saveDesktopBehavior({ minimizeToTrayOnClose: item.checked });
      },
    },
    {
      label: "التشغيل التلقائي مع بدء ويندوز",
      type: "checkbox",
      checked: behavior.launchOnStartup,
      click: (item) => {
        saveDesktopBehavior({ launchOnStartup: item.checked });
      },
    },
    { type: "separator" },
    {
      label: "إنهاء البرنامج بالكامل",
      click: () => {
        isQuitting = true;
        app.quit();
      },
    },
  ]);
  tray.setContextMenu(contextMenu);
};

const createWindow = () => {
  const iconPath = resolveIconPath();
  if (process.platform === "darwin" && app.dock?.setIcon) {
    try {
      const dockImg = nativeImage.createFromPath(iconPath);
      if (!dockImg.isEmpty()) app.dock.setIcon(dockImg);
    } catch {}
  }
  const brandMeta = loadCustomBrandMeta();
  const initialTitle = brandMeta.appName || "أندرو";
  const preloadPath = path.join(__dirname, "preload.cjs");

  mainWindow = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 1024,
    minHeight: 768,
    title: initialTitle,
    icon: iconPath,
    backgroundColor: /^#[0-9a-fA-F]{6}$/.test(brandMeta.splashBgColor) ? brandMeta.splashBgColor : "#0f172a",
    webPreferences: {
      preload: preloadPath,
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: false,
      webSecurity: true,
      backgroundThrottling: false,
    },
    show: false,
  });

  // Grant only expected hardware/app permissions (Windows Hello, Camera, USB/Serial/Bluetooth printers, Notifications)
  mainWindow.webContents.session.setPermissionRequestHandler(
    (_webContents, permission, callback) => {
      callback(ALLOWED_PERMISSIONS.has(permission));
    }
  );

  mainWindow.webContents.session.setPermissionCheckHandler(
    (_webContents, permission) => {
      return ALLOWED_PERMISSIONS.has(permission);
    }
  );

  const pickPreferredPeripheral = (list, keys = ["productName", "displayName", "name", "portName"]) => {
    if (!Array.isArray(list) || list.length === 0) return null;
    const priorityRegex = /printer|pos|thermal|xprinter|rongta|epson|star|bixolon|barcode|scanner|honeywell|zebra|symbol|ch340|cp210|ftdi|pl2303/i;
    return (
      list.find((item) =>
        keys.some((k) => priorityRegex.test(String(item?.[k] || "")))
      ) || list[0]
    );
  };

  // Auto-select USB devices (Wired thermal printers / Barcode scanners)
  mainWindow.webContents.session.on("select-usb-device", (event, details, callback) => {
    event.preventDefault();
    const chosen = pickPreferredPeripheral(details?.deviceList);
    callback(chosen ? chosen.deviceId : "");
  });

  // Auto-select Serial / COM ports (Wired USB/Serial Printers & Scanners)
  mainWindow.webContents.session.on("select-serial-port", (event, portList, _webContents, callback) => {
    event.preventDefault();
    const chosen = pickPreferredPeripheral(portList);
    callback(chosen ? chosen.portId : "");
  });

  // Auto-select HID devices (Wired USB Barcode Scanners & POS Hardware)
  mainWindow.webContents.session.on("select-hid-device", (event, details, callback) => {
    event.preventDefault();
    const chosen = pickPreferredPeripheral(details?.deviceList);
    callback(chosen ? chosen.deviceId : "");
  });

  mainWindow.webContents.session.setDevicePermissionHandler((details) => {
    const allowedDeviceTypes = new Set(["usb", "serial", "hid", "bluetooth"]);
    return !details?.deviceType || allowedDeviceTypes.has(details.deviceType);
  });

  const initialProto = extractNotifProtocolFromArgs(process.argv);
  const initialShortcut = extractShortcutFromArgs(process.argv);
  const launchedSilentlyForAction = initialProto?.kind === "notif-action";
  const launchedHidden = process.argv.includes("--hidden") || launchedSilentlyForAction;

  if (initialProto?.kind === "notif-action" && initialProto.actionId) {
    pendingDesktopLaunchEvent = {
      channel: "electron-notification-action",
      payload: initialProto,
    };
  } else if (initialProto?.kind === "notif-tap") {
    pendingDesktopLaunchEvent = {
      channel: "deep-link-action",
      payload: {
        type: initialProto.type,
        targetId: initialProto.targetId,
        id: `notif-${Date.now()}`,
      },
    };
  } else if (initialShortcut) {
    pendingDesktopLaunchEvent = {
      channel: "electron-shortcut",
      payload: initialShortcut,
    };
  }

  if (!launchedHidden) {
    const revealInitialWindow = () => {
      if (!mainWindow || mainWindow.isDestroyed() || hasShownMainWindow) return;
      hasShownMainWindow = true;
      mainWindow.maximize();
      mainWindow.show();
    };
    mainWindow.once("ready-to-show", revealInitialWindow);
    setTimeout(revealInitialWindow, 2200);
  }

  mainWindow.setMenuBarVisibility(false);

  // Load App: Dev URL or local offline packaged file
  const devUrl = process.env.ELECTRON_START_URL;
  if (devUrl) {
    const loadUrlWithRetry = (url) => {
      mainWindow.loadURL(url).catch((err) => {
        if (err.code === "ERR_CONNECTION_REFUSED") {
          setTimeout(() => loadUrlWithRetry(url), 1000);
        } else {
          console.error("Failed to load app:", err);
        }
      });
    };
    loadUrlWithRetry(devUrl);
  } else {
    const updatePath = path.join(
      app.getPath("userData"),
      "andrew_update",
      "index.html"
    );
    const defaultPath = path.join(__dirname, "../dist/index.html");
    const targetFile = fs.existsSync(updatePath) ? updatePath : defaultPath;
    mainWindow.loadFile(targetFile).catch((err) => {
      console.error("Failed to load local app file:", err);
    });
  }

  // Fallback delivery on did-finish-load if renderer didn't pull via consume-pending-desktop-event yet
  mainWindow.webContents.once("did-finish-load", () => {
    setTimeout(() => {
      if (!pendingDesktopLaunchEvent || !mainWindow || mainWindow.isDestroyed()) return;
      const ev = pendingDesktopLaunchEvent;
      pendingDesktopLaunchEvent = null;
      mainWindow.webContents.send(ev.channel, ev.payload);
      if (ev.channel === "electron-notification-action" && ev.payload?.actionId) {
        showActionConfirmationToast(ev.payload.actionId, ev.payload);
      }
    }, 900);
  });

  // Open safe external links in default system browser
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (isSafeExternalUrl(url)) {
      shell.openExternal(url);
    }
    return { action: "deny" };
  });

  // Bluetooth Printer Selection (Remembered printer auto-match + live picker fallback)
  const resolvePendingBluetoothCallback = (deviceId) => {
    if (pendingBtChooserTimer) {
      clearTimeout(pendingBtChooserTimer);
      pendingBtChooserTimer = null;
    }
    if (pendingBtTimeoutTimer) {
      clearTimeout(pendingBtTimeoutTimer);
      pendingBtTimeoutTimer = null;
    }
    btForcePickerNext = false;
    btChooserVisible = false;
    const cb = pendingBtCallback;
    pendingBtCallback = null;
    if (typeof cb === "function") {
      try {
        cb(deviceId || "");
      } catch {}
    }
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send("electron-bluetooth-devices", { done: true, devices: [] });
    }
  };

  mainWindow.webContents.on(
    "select-bluetooth-device",
    (event, deviceList, callback) => {
      event.preventDefault();
      pendingBtCallback = callback;
      const list = Array.isArray(deviceList) ? deviceList : [];
      const pref = loadPreferredBluetoothPrinter();
      const normalizeBt = (val) =>
        String(val || "")
          .trim()
          .toLowerCase()
          .replace(/[\s\-_:*★]+/g, "");

      // Match remembered printer automatically unless user explicitly requested device picker
      if (!btForcePickerNext && (pref.id || pref.name) && list.length > 0) {
        const prefIdLow = String(pref.id || "").trim().toLowerCase();
        const prefNameLow = String(pref.name || "").trim().toLowerCase();
        const prefNameNorm = normalizeBt(pref.name);
        const match =
          list.find((d) => prefIdLow && String(d.deviceId || "").trim().toLowerCase() === prefIdLow) ||
          list.find((d) => {
            const dn = String(d.deviceName || "").trim().toLowerCase();
            const dnNorm = normalizeBt(d.deviceName);
            return (
              (prefNameLow &&
                dn &&
                (dn === prefNameLow || dn.includes(prefNameLow) || prefNameLow.includes(dn))) ||
              (prefNameNorm &&
                dnNorm &&
                (dnNorm === prefNameNorm || dnNorm.includes(prefNameNorm) || prefNameNorm.includes(dnNorm)))
            );
          }) ||
          (list.length === 1 && prefNameNorm ? list[0] : null);
        if (match) {
          resolvePendingBluetoothCallback(match.deviceId);
          return;
        }
      }

      // Send live discovered list immediately when force-picking, or wait silently during scan grace for saved printer
      const emitListToRenderer = () => {
        btChooserVisible = true;
        if (mainWindow && !mainWindow.isDestroyed() && pendingBtCallback) {
          mainWindow.webContents.send("electron-bluetooth-devices", {
            done: false,
            devices: list.map((d) => ({
              deviceId: d.deviceId,
              deviceName: d.deviceName || d.deviceId || "جهاز بلوتوث",
            })),
          });
        }
      };

      if (btForcePickerNext || btChooserVisible || (!pref.id && !pref.name)) {
        emitListToRenderer();
      } else if (!pendingBtChooserTimer) {
        pendingBtChooserTimer = setTimeout(() => {
          pendingBtChooserTimer = null;
          // If a saved printer is remembered and user did NOT explicitly ask to change it,
          // silently cancel rather than forcing the user to pick from the Bluetooth list again.
          resolvePendingBluetoothCallback("");
        }, 7000);
      }

      if (!pendingBtTimeoutTimer) {
        pendingBtTimeoutTimer = setTimeout(() => {
          resolvePendingBluetoothCallback("");
        }, 25000);
      }
    }
  );

  // Tray Icon Setup
  if (!tray) {
    try {
      tray = new Tray(iconPath);
      tray.setToolTip(brandMeta.appName || "أندرو");
      rebuildTrayMenu();
      tray.on("click", () => {
        showAndFocusMainWindow();
      });
    } catch (e) {
      console.error("Tray creation failed (optional):", e);
    }
  }

  // Respect user's minimize-to-tray preference on close
  mainWindow.on("close", (event) => {
    const behavior = loadDesktopBehavior();
    if (!isQuitting && behavior.minimizeToTrayOnClose) {
      event.preventDefault();
      mainWindow.hide();
      return false;
    }
    isQuitting = true;
    return true;
  });

  // Keep scheduled background cloud sync ticking even when hidden/closed to tray, and catch offline->online recovery
  if (!global.__andrewTraySyncTimer) {
    global.__andrewLastOnlineState = electronNet.isOnline();
    global.__andrewTraySyncTimer = setInterval(() => {
      try {
        if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.webContents.isDestroyed()) {
          mainWindow.webContents.send("trigger-background-sync-tick");
        }
      } catch {}
    }, 60 * 1000);
    global.__andrewOnlineWatchTimer = setInterval(() => {
      try {
        const nowOnline = electronNet.isOnline();
        if (nowOnline && !global.__andrewLastOnlineState) {
          if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.webContents.isDestroyed()) {
            mainWindow.webContents.send("trigger-background-sync-tick");
          }
        }
        global.__andrewLastOnlineState = nowOnline;
      } catch {}
    }, 30 * 1000);
  }
};

// Ensure single instance on Windows so shortcuts focus the active app window
const gotTheLock = app.requestSingleInstanceLock();
if (!gotTheLock) {
  app.quit();
  app.exit(0);
} else {
  app.on("second-instance", (_event, argv) => {
    const proto = extractNotifProtocolFromArgs(argv);
    if (proto?.kind === "notif-action" && proto.actionId) {
      // Execute silently in background WITHOUT restoring, showing, or focusing mainWindow!
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send("electron-notification-action", proto);
      } else {
        pendingDesktopLaunchEvent = {
          channel: "electron-notification-action",
          payload: proto,
        };
      }
      showActionConfirmationToast(proto.actionId, proto);
      return;
    }

    if (mainWindow && !mainWindow.isDestroyed()) {
      showAndFocusMainWindow();
      if (proto?.kind === "notif-tap") {
        mainWindow.webContents.send("deep-link-action", {
          type: proto.type,
          targetId: proto.targetId,
          id: `notif-${Date.now()}`,
        });
        return;
      }
      if (proto?.kind === "sync") {
        return;
      }
      const shortcut = extractShortcutFromArgs(argv);
      if (shortcut) {
        mainWindow.webContents.send("electron-shortcut", shortcut);
      }
    }
  });
}

// --- IPC HANDLERS ---
const scheduledNotifications = new Map();

// Desktop Behavior Preferences
ipcMain.handle("get-desktop-behavior", async () => {
  return loadDesktopBehavior();
});

ipcMain.handle("set-desktop-behavior", async (_event, partial) => {
  const safeUpdate = {};
  if (partial && typeof partial.launchOnStartup === "boolean") {
    safeUpdate.launchOnStartup = partial.launchOnStartup;
  }
  if (partial && typeof partial.minimizeToTrayOnClose === "boolean") {
    safeUpdate.minimizeToTrayOnClose = partial.minimizeToTrayOnClose;
  }
  return saveDesktopBehavior(safeUpdate);
});

let lastElectronSyncNotifState = "";
ipcMain.handle(
  "update-sync-progress",
  async (_event, { progress = 0, title = "", message = "", ongoing = false, isError = false, isDeferred = false, showNotification = true } = {}) => {
    try {
      const pct = Math.max(0, Math.min(100, Math.round(Number(progress) || 0)));
      const totalSlots = 12;
      const filled = Math.round((pct / 100) * totalSlots);
      const segments = `${"▰".repeat(filled)}${"▱".repeat(totalSlots - filled)}`;
      const bar = isError
        ? `⚠️ ${segments}  ${pct}%`
        : isDeferred
        ? `⏳ ${segments}  مؤجلة مؤقتاً`
        : pct >= 100 && !ongoing
        ? `✨ ${segments}  100% مكتمل`
        : `⚡ ${segments}  ${pct}%`;

      if (mainWindow && !mainWindow.isDestroyed()) {
        if (ongoing) {
          mainWindow.setProgressBar(Math.max(0.05, pct / 100), {
            mode: isError ? "error" : isDeferred ? "paused" : "normal",
          });
        } else {
          mainWindow.setProgressBar(-1);
        }
      }

      if (tray && !tray.isDestroyed()) {
        const brandMeta = loadCustomBrandMeta();
        const displayTitle = brandMeta.appName || "أندرو";
        tray.setToolTip(
          ongoing
            ? `${displayTitle} - جاري المزامنة السحابية (${pct}%)`
            : isDeferred
            ? `${displayTitle} - المزامنة مؤجلة مؤقتاً`
            : displayTitle
        );
      }

      if (showNotification && Notification.isSupported()) {
        const phase = isDeferred
          ? "deferred"
          : !ongoing
          ? isError
            ? "error"
            : "done"
          : pct <= 30
          ? "start"
          : pct >= 65
          ? "upload"
          : "";
        if (phase && phase !== lastElectronSyncNotifState) {
          lastElectronSyncNotifState = ongoing ? phase : "";
          const safeTitle = String(title || "⚡ أندرو يعمل في الخلفية • المزامنة السحابية");
          const safeMsg = String(message || "");
          const logoPath = resolveLogoIconPath();
          const showFallbackSyncNotif = () => {
            try {
              const fb = new Notification({
                title: safeTitle,
                body: `${bar}\n${safeMsg}`,
                icon: logoPath,
                silent: ongoing && !isError && !isDeferred,
              });
              fb.on("click", () => {
                if (mainWindow && !mainWindow.isDestroyed()) {
                  if (mainWindow.isMinimized()) mainWindow.restore();
                  mainWindow.show();
                  mainWindow.focus();
                }
              });
              fb.show();
            } catch {}
          };

          if (process.platform === "win32") {
            const logoFileUrl = toFileUrlSafe(logoPath);
            const logoXml = logoFileUrl
              ? `<image placement="appLogoOverride" hint-crop="circle" src="${escapeXml(logoFileUrl)}" />`
              : "";
            const audioXml = ongoing && !isError && !isDeferred ? `<audio silent="true" />` : "";
            const toastXml = `<toast launch="andrew-tailor://sync"><visual><binding template="ToastGeneric">${logoXml}<text>${escapeXml(safeTitle)}</text><text>${escapeXml(safeMsg)}</text><progress title="تقدم المزامنة السحابية" value="${isDeferred ? "0" : (pct / 100).toFixed(2)}" valueStringOverride="${isDeferred ? "مؤجلة" : pct + "%"}" status="${escapeXml(isError ? "تعذر الاتصال" : isDeferred ? "بانتظار الإنترنت" : pct >= 100 && !ongoing ? "اكتملت بنجاح" : "جاري المزامنة...")}" /></binding></visual>${audioXml}</toast>`;
            try {
              const winNotif = new Notification({ toastXml });
              winNotif.once("failed", showFallbackSyncNotif);
              winNotif.on("click", () => {
                if (mainWindow && !mainWindow.isDestroyed()) {
                  if (mainWindow.isMinimized()) mainWindow.restore();
                  mainWindow.show();
                  mainWindow.focus();
                }
              });
              winNotif.show();
            } catch {
              showFallbackSyncNotif();
            }
          } else {
            showFallbackSyncNotif();
          }
        }
      }
      return true;
    } catch (err) {
      console.warn("Electron sync progress update notice:", err);
      return false;
    }
  }
);

// Safe external URL handler
ipcMain.handle("open-external", async (_event, { url }) => {
  if (!isSafeExternalUrl(url)) {
    return false;
  }
  await shell.openExternal(url);
  return true;
});

// Dedicated environment-aware WhatsApp handler for Electron Desktop
ipcMain.handle("open-whatsapp", async (_event, payload = {}) => {
  const cleanPhone = normalizeWhatsAppPhoneDesktop(payload.phone || "");
  const text = payload.text != null ? String(payload.text) : "";
  const query = encodeWhatsAppQueryDesktop(cleanPhone, text);

  if (isWhatsAppDesktopInstalled()) {
    const nativeUrl = query ? `whatsapp://send?${query}` : "whatsapp://send";
    try {
      await shell.openExternal(nativeUrl);
      return { opened: true, method: "whatsapp_desktop_protocol", url: nativeUrl };
    } catch {
      // Fallback to WhatsApp Web below
    }
  }

  const webUrl = query
    ? `https://web.whatsapp.com/send?${query}`
    : "https://web.whatsapp.com";
  await shell.openExternal(webUrl);
  return { opened: true, method: "whatsapp_web_browser", url: webUrl };
});

// Gallery Single / Grouped / Multi-Select WhatsApp preparation on Desktop
const copyFilesToWindowsClipboard = (filePaths) =>
  new Promise((resolve) => {
    if (process.platform !== "win32" || !Array.isArray(filePaths) || filePaths.length === 0) {
      resolve(false);
      return;
    }
    const escapedPaths = filePaths
      .map((p) => `'${String(p).replace(/'/g, "''")}'`)
      .join(",");
    const psScript = `Set-Clipboard -LiteralPath @(${escapedPaths})`;
    execFile(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-STA", "-Command", psScript],
      { timeout: 6000, windowsHide: true },
      (err) => {
        resolve(!err);
      }
    );
  });

ipcMain.handle("prepare-gallery-whatsapp-desktop", async (_event, payload = {}) => {
  try {
    const rawImages = Array.isArray(payload.images) ? payload.images : [];
    if (rawImages.length === 0) {
      return { success: false, error: "لا توجد صور صالحة للإرسال." };
    }

    const batchRoot = path.join(os.tmpdir(), "andrew-whatsapp-batch");
    fs.mkdirSync(batchRoot, { recursive: true });
    // Clean up old temp batches older than 6 hours
    try {
      const cutoff = Date.now() - 6 * 3600 * 1000;
      for (const entry of fs.readdirSync(batchRoot)) {
        const entryPath = path.join(batchRoot, entry);
        try {
          const st = fs.statSync(entryPath);
          if (st.mtimeMs < cutoff) {
            fs.rmSync(entryPath, { recursive: true, force: true });
          }
        } catch {}
      }
    } catch {}

    const batchStamp = Date.now();
    const batchDir = path.join(batchRoot, String(batchStamp));
    fs.mkdirSync(batchDir, { recursive: true });

    const savedPaths = [];
    let firstBuffer = null;

    for (let i = 0; i < rawImages.length; i++) {
      const item = rawImages[i];
      const dataUrl = typeof item === "string" ? item : String(item?.dataUrl || "");
      if (!dataUrl || !dataUrl.startsWith("data:image/")) continue;
      const commaIdx = dataUrl.indexOf(",");
      if (commaIdx === -1) continue;
      const header = dataUrl.slice(0, commaIdx).toLowerCase();
      const base64 = dataUrl.slice(commaIdx + 1);
      const ext = header.includes("jpeg") || header.includes("jpg") ? ".jpg" : ".png";
      const safeTitle = String(item?.title || `model_${i + 1}`)
        .replace(/[<>:"/\\|?*\x00-\x1f]/g, "_")
        .trim()
        .slice(0, 40) || `model_${i + 1}`;
      const fileName = `${String(i + 1).padStart(2, "0")}_${safeTitle}${ext}`;
      const filePath = resolveSafeChildPath(batchDir, fileName);
      const buf = Buffer.from(base64, "base64");
      if (!buf || buf.length === 0) continue;
      fs.writeFileSync(filePath, buf);
      savedPaths.push(filePath);
      if (!firstBuffer) firstBuffer = buf;
    }

    if (savedPaths.length === 0) {
      return { success: false, error: "تعذر تجهيز ملفات الصور." };
    }

    let clipboardMode = "none";
    if (savedPaths.length === 1 && firstBuffer) {
      try {
        const img = nativeImage.createFromBuffer(firstBuffer);
        if (!img.isEmpty()) {
          clipboard.writeImage(img);
          clipboardMode = "image";
        }
      } catch {}
      if (clipboardMode === "none" && process.platform === "win32") {
        const ok = await copyFilesToWindowsClipboard(savedPaths);
        if (ok) clipboardMode = "files";
      }
    } else if (process.platform === "win32") {
      const ok = await copyFilesToWindowsClipboard(savedPaths);
      if (ok) clipboardMode = "files";
    }

    if (clipboardMode === "none") {
      try {
        await shell.openPath(batchDir);
        clipboardMode = "folder_opened";
      } catch {}
    }

    let method = "desktop_prepared_only";
    if (payload.openWhatsApp !== false) {
      const cleanPhone = normalizeWhatsAppPhoneDesktop(payload.phone || "");
      const text = payload.text != null ? String(payload.text) : "";
      const query = encodeWhatsAppQueryDesktop(cleanPhone, text);

      if (isWhatsAppDesktopInstalled()) {
        const nativeUrl = query ? `whatsapp://send?${query}` : "whatsapp://send";
        try {
          await shell.openExternal(nativeUrl);
          method = "whatsapp_desktop_protocol";
        } catch {
          const webUrl = query
            ? `https://web.whatsapp.com/send?${query}`
            : "https://web.whatsapp.com";
          await shell.openExternal(webUrl);
          method = "whatsapp_web_browser";
        }
      } else {
        const webUrl = query
          ? `https://web.whatsapp.com/send?${query}`
          : "https://web.whatsapp.com";
        await shell.openExternal(webUrl);
        method = "whatsapp_web_browser";
      }
    }

    return {
      success: true,
      count: savedPaths.length,
      clipboardMode,
      folderPath: batchDir,
      method,
    };
  } catch (err) {
    return {
      success: false,
      error: err?.message || "تعذر تجهيز الصور لإرسالها عبر واتساب سطح المكتب.",
    };
  }
});

// 1. Print Handler
ipcMain.handle("print-html", async (_event, options = {}) => {
  const {
    htmlContent,
    imageUrl,
    imageUrls,
    printerName,
    width,
    height,
    silent,
    copies,
    landscape,
    color,
    duplexMode,
  } = options;

  const targetWidthNum = width ? parseFloat(String(width)) : NaN;
  const targetHeightNum = height ? parseFloat(String(height)) : NaN;
  const approxPxWidth =
    !isNaN(targetWidthNum) && targetWidthNum > 0
      ? Math.max(200, Math.round((targetWidthNum / 25.4) * 96))
      : 800;

  const printWindow = new BrowserWindow({
    show: false,
    width: approxPxWidth,
    height: 800,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
    },
  });

  let tempPrintFile = null;
  const loadPrintHtmlViaTempFile = async (htmlString) => {
    tempPrintFile = path.join(
      app.getPath("temp"),
      `andrew-print-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.html`
    );
    fs.writeFileSync(tempPrintFile, String(htmlString || ""), "utf-8");
    await printWindow.loadFile(tempPrintFile);
  };

  try {
    let measuredPxHeight = 0;

    if (Array.isArray(imageUrls) && imageUrls.length > 0) {
      const pageW = !isNaN(targetWidthNum) && targetWidthNum > 0 ? targetWidthNum : 50;
      const pageH = !isNaN(targetHeightNum) && targetHeightNum > 0 ? targetHeightNum : 30;
      const pagesHtml = imageUrls
        .map((src, idx) => {
          const safeSrc = String(src).replace(/"/g, "&quot;");
          const pageBreak = idx < imageUrls.length - 1
            ? "page-break-after:always;break-after:page;"
            : "page-break-after:auto;break-after:auto;";
          return `<div class="label-page" style="${pageBreak}"><img class="print-label-img" src="${safeSrc}" /></div>`;
        })
        .join("");
      const multiImgHtml = `<!DOCTYPE html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><title>طباعة ملصقات</title><style>
        @page { size: ${pageW}mm ${pageH}mm; margin: 0mm !important; }
        * { box-sizing: border-box !important; margin: 0; padding: 0; }
        html, body { margin: 0 !important; padding: 0 !important; background: #fff !important; width: ${pageW}mm !important; height: auto !important; overflow: visible !important; }
        .label-page { width: ${pageW}mm !important; height: ${pageH}mm !important; overflow: hidden !important; display: flex !important; align-items: center !important; justify-content: center !important; page-break-inside: avoid !important; break-inside: avoid !important; }
        .label-page img { width: 100% !important; height: 100% !important; max-width: 100% !important; max-height: 100% !important; object-fit: contain !important; display: block !important; image-rendering: -webkit-optimize-contrast !important; image-rendering: crisp-edges !important; }
      </style></head><body>${pagesHtml}</body></html>`;
      await loadPrintHtmlViaTempFile(multiImgHtml);
      measuredPxHeight = await printWindow.webContents.executeJavaScript(`
        Promise.race([
          Promise.all(Array.from(document.images).map(im => im.complete ? Promise.resolve() : new Promise(r => { im.onload = r; im.onerror = r; }))),
          new Promise(r => setTimeout(r, 3000))
        ]).then(() => Math.ceil((${pageH} / 25.4) * 96))
      `);
    } else if (imageUrl) {
      const safeImageSrc = String(imageUrl).replace(/"/g, "&quot;");
      const imgHtml = `<!DOCTYPE html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><title>طباعة</title><style>html, body { margin: 0; padding: 0; background: #fff; width: 100%; height: auto; overflow: visible !important; text-align: center; } img { width: 100%; max-width: 100%; height: auto; display: block; margin: 0 auto; image-rendering: -webkit-optimize-contrast; image-rendering: crisp-edges; }</style></head><body><img id="print-raster-img" src="${safeImageSrc}" /></body></html>`;
      await loadPrintHtmlViaTempFile(imgHtml);
      measuredPxHeight = await printWindow.webContents.executeJavaScript(`
        new Promise((resolve) => {
          const calc = () => {
            const img = document.getElementById('print-raster-img');
            if (img && img.naturalWidth > 0) {
              return Math.ceil((img.naturalHeight / img.naturalWidth) * ${approxPxWidth});
            }
            return Math.ceil(document.body.scrollHeight || 0);
          };
          const img = document.getElementById('print-raster-img');
          if (!img || img.complete) return resolve(calc());
          img.onload = () => resolve(calc());
          img.onerror = () => resolve(calc());
          setTimeout(() => resolve(calc()), 2500);
        })
      `);
    } else {
      await loadPrintHtmlViaTempFile(String(htmlContent || ""));
      measuredPxHeight = await printWindow.webContents.executeJavaScript(`
        new Promise((resolve) => {
          Promise.race([
            document.fonts ? document.fonts.ready : Promise.resolve(),
            new Promise((r) => setTimeout(r, 900)),
          ]).finally(() => {
            setTimeout(() => {
              resolve(Math.ceil(Math.max(document.body.scrollHeight || 0, document.documentElement.scrollHeight || 0)));
            }, 120);
          });
        })
      `);
    }

    const printOptions = {
      silent: Boolean(silent),
      printBackground: true,
      copies: Math.max(1, Math.min(20, Number(copies) || 1)),
      landscape: Boolean(landscape),
      color: color !== false,
      ...(duplexMode === "longEdge" || duplexMode === "shortEdge" || duplexMode === "simplex"
        ? { duplexMode }
        : {}),
      margins: {
        marginType: "none",
      },
    };

    if (printerName) {
      const availablePrinters = await printWindow.webContents.getPrintersAsync().catch(() => []);
      const cleanName = String(printerName).trim();
      const matched = availablePrinters.find(
        (p) => p.name === cleanName || p.displayName === cleanName,
      );
      if (matched?.name) {
        printOptions.deviceName = matched.name;
      } else if (
        cleanName &&
        !["SYSTEM_DEFAULT", "PDF_EXPORT", "POS_THERMAL_80MM", "POS_THERMAL_58MM", "TSPL_BARCODE_50X30", "RAWBT_DIRECT"].includes(cleanName)
      ) {
        printOptions.deviceName = cleanName;
      }
    }

    if (width && height) {
      const wMicrons = Math.round(parseFloat(width) * 1000);
      const hMicrons = Math.round(parseFloat(height) * 1000);
      if (!isNaN(wMicrons) && !isNaN(hMicrons) && wMicrons > 0 && hMicrons > 0) {
        printOptions.pageSize = {
          width: wMicrons,
          height: hMicrons,
        };
      }
    } else if (width) {
      const wMicrons = Math.round(parseFloat(width) * 1000);
      // 1 CSS px (96 DPI) = 264.5833 microns; add 4mm buffer to avoid bottom clipping on rolls
      const computedRollMicrons =
        measuredPxHeight > 0
          ? Math.max(25000, Math.min(2000000, Math.ceil(measuredPxHeight * 264.5833) + 4000))
          : 250000;
      if (!isNaN(wMicrons) && wMicrons > 0) {
        printOptions.pageSize = {
          width: wMicrons,
          height: computedRollMicrons,
        };
      }
    }

    const printResult = await new Promise((resolve) => {
      printWindow.webContents.print(printOptions, (success, errorType) => {
        if (!success) console.error("Print failed:", errorType);
        resolve({
          success: Boolean(success),
          error: success ? undefined : String(errorType || "فشل إرسال أمر الطباعة للطابعة"),
        });
      });
    });
    return printResult;
  } catch (error) {
    console.error("Print Error:", error);
    return { success: false, error: error?.message || "Print execution failed" };
  } finally {
    if (!printWindow.isDestroyed()) {
      printWindow.close();
    }
    if (tempPrintFile) {
      try {
        if (fs.existsSync(tempPrintFile)) fs.unlinkSync(tempPrintFile);
      } catch {}
    }
  }
});

// 2. Get Printers
ipcMain.handle("get-printers", async () => {
  const wins = BrowserWindow.getAllWindows();
  if (wins.length > 0) {
    return await wins[0].webContents.getPrintersAsync();
  }
  return [];
});

// 2a. Test RAW Network Printer TCP Connectivity (IP + Port 9100)
ipcMain.handle("test-network-printer", async (_event, { ip, port } = {}) => {
  return new Promise((resolve) => {
    const start = Date.now();
    try {
      const targetIp = String(ip || "").trim();
      const targetPort = parseInt(String(port ?? "9100"), 10) || 9100;
      if (!targetIp || targetPort < 1 || targetPort > 65535) {
        resolve({ success: false, latency: 0, error: "عنوان IP أو المنفذ غير صالح." });
        return;
      }

      const client = new net.Socket();
      client.setTimeout(3000);

      client.connect(targetPort, targetIp, () => {
        const latency = Math.max(1, Date.now() - start);
        client.destroy();
        resolve({ success: true, latency });
      });

      client.on("error", (err) => {
        client.destroy();
        resolve({
          success: false,
          latency: 0,
          error: err?.message || `تعذر الوصول للطابعة (${targetIp}:${targetPort})`,
        });
      });

      client.on("timeout", () => {
        client.destroy();
        resolve({
          success: false,
          latency: 0,
          error: `انتهت مهلة الاتصال بالطابعة (${targetIp}:${targetPort})`,
        });
      });
    } catch (err) {
      resolve({ success: false, latency: 0, error: err?.message || "Network test failed" });
    }
  });
});

// 2b. Direct RAW Network Socket Printer (TCP/IP Port 9100 / Wi-Fi)
ipcMain.handle("print-raw-network", async (_event, { ip, port, data } = {}) => {
  return new Promise((resolve) => {
    try {
      const targetIp = String(ip || "").trim();
      const targetPort = parseInt(String(port ?? "9100"), 10) || 9100;
      if (!targetIp || targetPort < 1 || targetPort > 65535) {
        resolve({ success: false, error: "Invalid printer IP or port" });
        return;
      }

      const buffer = Buffer.isBuffer(data) ? data : Buffer.from(data || []);
      if (buffer.length === 0 || buffer.length > 20 * 1024 * 1024) {
        resolve({ success: false, error: "Invalid print buffer size" });
        return;
      }

      const client = new net.Socket();
      client.setTimeout(5000);

      client.connect(targetPort, targetIp, () => {
        client.write(buffer, () => {
          client.end();
          resolve({ success: true });
        });
      });

      client.on("error", (err) => {
        console.error("Direct TCP Socket Print Error:", err);
        client.destroy();
        resolve({ success: false, error: err.message || "Failed to connect to network printer" });
      });

      client.on("timeout", () => {
        console.error("Direct TCP Socket Print Timeout");
        client.destroy();
        resolve({ success: false, error: "Network printer connection timeout (5s)" });
      });
    } catch (err) {
      console.error("TCP Raw Print Exception:", err);
      resolve({ success: false, error: err.message || "Internal network error" });
    }
  });
});

// 2a. Notification Scheduling Logic (Persistent across Tray / Restart / Quit + WinRT ScheduledToastNotification)
const getScheduledNotifsConfigPath = () =>
  path.join(app.getPath("userData"), "scheduled-notifications.json");

const getFiredNotifsConfigPath = () =>
  path.join(app.getPath("userData"), "fired-desktop-notifications.json");

const getDesktopAlertSnapshotPath = () =>
  path.join(app.getPath("userData"), "desktop-alert-snapshot.json");

const getWinRtScheduledToastsPath = () =>
  path.join(app.getPath("userData"), "winrt-scheduled-toasts.json");

const getWinRtToastMetaPath = () =>
  path.join(app.getPath("userData"), "winrt-toast-meta.json");

const computeDesktopAlertKey = (notifOrExtra = {}) => {
  const extra = notifOrExtra.extra || notifOrExtra.data || notifOrExtra || {};
  const type = String(extra.type || "system");
  const targetId = String(extra.targetId || extra.id || "");
  if (type === "order") return `order_${targetId}`;
  if (type === "note") return `note_${targetId}_reminder`;
  if (type === "inventory") return `inventory_${targetId}_low_stock`;
  return `${type}_${targetId}`;
};

const loadFiredDesktopState = () => {
  try {
    const file = getFiredNotifsConfigPath();
    if (fs.existsSync(file)) {
      const parsed = JSON.parse(fs.readFileSync(file, "utf-8"));
      return {
        extLastFired:
          parsed?.extLastFired && typeof parsed.extLastFired === "object"
            ? parsed.extLastFired
            : {},
        firedAlerts: Array.isArray(parsed?.firedAlerts) ? parsed.firedAlerts : [],
      };
    }
  } catch {}
  return { extLastFired: {}, firedAlerts: [] };
};

const saveFiredDesktopState = (state) => {
  try {
    fs.writeFileSync(
      getFiredNotifsConfigPath(),
      JSON.stringify({
        extLastFired: state.extLastFired || {},
        firedAlerts: Array.isArray(state.firedAlerts)
          ? state.firedAlerts.slice(-100)
          : [],
      }),
      "utf-8"
    );
  } catch {}
};

const recordFiredDesktopNotification = (notif, firedAt = Date.now()) => {
  try {
    const extra = notif?.extra || notif?.data || {};
    const key = computeDesktopAlertKey(notif);
    if (!key) return;
    const state = loadFiredDesktopState();
    state.extLastFired[key] = Math.max(Number(state.extLastFired[key] || 0), firedAt);
    const entry = {
      key,
      notifId: notif?.id,
      type: extra.type || "system",
      subType: extra.subType || "reminder",
      targetId: extra.targetId || extra.id || "",
      title: notif?.title || "أندرو",
      body: notif?.body || "",
      firedAt,
    };
    state.firedAlerts = state.firedAlerts.filter((item) => item?.key !== key);
    state.firedAlerts.push(entry);
    if (state.firedAlerts.length > 100) {
      state.firedAlerts = state.firedAlerts.slice(-100);
    }
    saveFiredDesktopState(state);
    if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.webContents.isDestroyed()) {
      mainWindow.webContents.send("desktop-notification-fired", entry);
    }
  } catch {}
};

const buildWindowsToastXmlPayload = ({ title, body, actions = [], data = {}, silent = false } = {}) => {
  const safeTitle = String(title || "أندرو");
  const safeBody = String(body || "");
  const isSilent = Boolean(silent || data?.silent);
  const actionList = Array.isArray(actions) ? actions : [];
  const actionMap = Array.isArray(data?.actionMap) ? data.actionMap : [];
  const logoPath = resolveLogoIconPath();

  const actionsXml = actionList
    .slice(0, 4)
    .map((act, idx) => {
      const actLabel = typeof act === "string" ? act : act?.text || act?.title || "";
      const actId = (typeof act === "object" && act?.id) || actionMap[idx] || "";
      if (!actLabel || !actId) return "";
      const params = new URLSearchParams({
        actionId: String(actId),
        type: String(data?.type || "system"),
        subType: String(data?.subType || ""),
        targetId: String(data?.targetId || data?.id || ""),
        phone: String(data?.phone || ""),
        customerName: String(data?.customerName || ""),
        title: safeTitle,
        body: safeBody,
      });
      const protoUrl = `andrew-tailor://notif-action?${params.toString()}`;
      return `<action content="${escapeXml(actLabel)}" arguments="${escapeXml(protoUrl)}" activationType="protocol" />`;
    })
    .filter(Boolean)
    .join("");

  const tapParams = new URLSearchParams({
    type: String(data?.type || "system"),
    targetId: String(data?.targetId || data?.id || ""),
  });
  const launchUrl = `andrew-tailor://notif-tap?${tapParams.toString()}`;
  const logoFileUrl = toFileUrlSafe(logoPath);
  const logoXml = logoFileUrl
    ? `<image placement="appLogoOverride" hint-crop="circle" src="${escapeXml(logoFileUrl)}" />`
    : "";
  const audioXml = isSilent ? `<audio silent="true" />` : "";
  const actionsNode = actionsXml ? `<actions>${actionsXml}</actions>` : "";
  return `<toast launch="${escapeXml(launchUrl)}" scenario="reminder"><visual><binding template="ToastGeneric">${logoXml}<text>${escapeXml(safeTitle)}</text><text>${escapeXml(safeBody)}</text></binding></visual>${audioXml}${actionsNode}</toast>`;
};

let winRtSyncRunning = false;
let winRtSyncQueued = false;

const syncWinRtScheduledToasts = (mode = "arm", syncBlocking = false) => {
  if (process.platform !== "win32") return;
  try {
    const jsonPath = getWinRtScheduledToastsPath();
    const metaPath = getWinRtToastMetaPath();

    if (mode === "arm") {
      const now = Date.now();
      const maxHorizon = now + 14 * 24 * 60 * 60 * 1000;
      const items = [];
      const meta = {};
      for (const entry of scheduledNotifications.values()) {
        const notif = entry?.data;
        if (!notif) continue;
        const at = new Date(notif.schedule?.at).getTime();
        if (isNaN(at) || at <= now + 5000 || at > maxHorizon) continue;
        const extra = notif.extra || notif.data || {};
        const tag = `a${String(notif.id ?? items.length).replace(/[^a-zA-Z0-9]/g, "").slice(-14)}`;
        const xml = buildWindowsToastXmlPayload({
          title: notif.title,
          body: notif.body,
          silent: Boolean(notif.silent || extra.silent),
          actions: Array.isArray(notif.actions) ? notif.actions : [],
          data: {
            type: extra.type || "system",
            subType: extra.subType || "",
            targetId: extra.targetId || extra.id || "",
            phone: extra.phone || "",
            customerName: extra.customerName || "",
            silent: Boolean(notif.silent || extra.silent),
            actionMap: Array.isArray(notif.actionMap)
              ? notif.actionMap
              : Array.isArray(extra.actionMap)
              ? extra.actionMap
              : [],
          },
        });
        items.push({ id: notif.id, tag, deliverAtMs: at, xml });
        meta[String(notif.id)] = {
          key: computeDesktopAlertKey(notif),
          deliverAtMs: at,
          armed: true,
        };
      }
      items.sort((a, b) => a.deliverAtMs - b.deliverAtMs);
      const limited = items.slice(0, 35);
      fs.writeFileSync(
        jsonPath,
        JSON.stringify({ aumid: "com.andrew.tailorapp", items: limited }),
        "utf-8"
      );
      fs.writeFileSync(metaPath, JSON.stringify(meta), "utf-8");
    }

    const psClearAndOptionallyArm = `
$ErrorActionPreference = 'SilentlyContinue'
$null = [Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime]
$null = [Windows.Data.Xml.Dom.XmlDocument, Windows.Data.Xml.Dom.XmlDocument, ContentType = WindowsRuntime]
$notifier = [Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier('com.andrew.tailorapp')
foreach ($old in @($notifier.GetScheduledToastNotifications())) {
  if ($old.Group -eq 'andrew-sched') { $notifier.RemoveFromSchedule($old) }
}
${
  mode === "arm"
    ? `$cfgPath = '${jsonPath.replace(/'/g, "''")}'
if (Test-Path -LiteralPath $cfgPath) {
  $payload = Get-Content -LiteralPath $cfgPath -Raw -Encoding UTF8 | ConvertFrom-Json
  foreach ($item in $payload.items) {
    $doc = New-Object Windows.Data.Xml.Dom.XmlDocument
    $doc.LoadXml($item.xml)
    $dt = [System.DateTimeOffset]::FromUnixTimeMilliseconds([int64]$item.deliverAtMs).ToLocalTime()
    if ($dt -gt [System.DateTimeOffset]::Now.AddSeconds(3)) {
      $sched = New-Object Windows.UI.Notifications.ScheduledToastNotification($doc, $dt)
      $sched.Group = 'andrew-sched'
      if ($item.tag) { $sched.Tag = [string]$item.tag }
      $notifier.AddToSchedule($sched)
    }
  }
}`
    : ""
}`;

    const encodedCmd = Buffer.from(psClearAndOptionallyArm, "utf16le").toString("base64");
    const psArgs = [
      "-NoProfile",
      "-NonInteractive",
      "-WindowStyle",
      "Hidden",
      "-ExecutionPolicy",
      "Bypass",
      "-EncodedCommand",
      encodedCmd,
    ];

    if (syncBlocking) {
      execFileSync("powershell.exe", psArgs, {
        windowsHide: true,
        timeout: 1800,
        stdio: "ignore",
      });
      return;
    }

    if (winRtSyncRunning) {
      winRtSyncQueued = true;
      return;
    }
    winRtSyncRunning = true;
    execFile("powershell.exe", psArgs, { windowsHide: true, timeout: 6000 }, () => {
      winRtSyncRunning = false;
      if (winRtSyncQueued) {
        winRtSyncQueued = false;
        syncWinRtScheduledToasts("arm", false);
      }
    });
  } catch (err) {
    winRtSyncRunning = false;
    console.warn("WinRT scheduled toast notice:", err?.message || err);
  }
};

const isDesktopTargetSuppressed = (notif) => {
  try {
    const snapPath = getDesktopAlertSnapshotPath();
    if (!fs.existsSync(snapPath)) return false;
    const snap = JSON.parse(fs.readFileSync(snapPath, "utf-8"));
    const extra = notif?.extra || notif?.data || {};
    const type = String(extra.type || "");
    const targetId = String(extra.targetId || extra.id || "");
    if (!targetId) return false;
    const now = Date.now();
    const snoozeUntil = Number(snap?.snoozeMap?.[`${type}_${targetId}`] || 0);
    if (snoozeUntil > now) return true;
    const key = computeDesktopAlertKey(notif);
    if (snap?.readKeys?.[key]) return true;
    return false;
  } catch {
    return false;
  }
};

const savePersistedScheduledNotifications = () => {
  try {
    const list = [];
    for (const value of scheduledNotifications.values()) {
      if (value && value.data) list.push(value.data);
    }
    fs.writeFileSync(
      getScheduledNotifsConfigPath(),
      JSON.stringify(list),
      "utf-8"
    );
  } catch (err) {
    console.warn("Failed saving scheduled notifications:", err);
  }
};

const scheduleNextDesktopRepeatIfRunning = (notif, firedAt) => {
  try {
    if (isQuitting || !notif) return;
    const extra = notif.extra || notif.data || {};
    const type = String(extra.type || "");
    if (type !== "order" && type !== "note" && type !== "inventory") return;
    if (isDesktopTargetSuppressed(notif)) return;

    const key = computeDesktopAlertKey(notif);
    const repeatHours = Math.max(1, Math.min(48, Number(extra.repeatHours || 4)));
    const nextAt = firedAt + repeatHours * 3600 * 1000;
    const now = Date.now();

    for (const entry of scheduledNotifications.values()) {
      const existingAt = new Date(entry?.data?.schedule?.at).getTime();
      if (!isNaN(existingAt) && existingAt > now && computeDesktopAlertKey(entry.data) === key) {
        return;
      }
    }

    const nextId = 100000 + Math.abs((key + "_" + nextAt).split("").reduce((a, c) => ((a << 5) - a + c.charCodeAt(0)) | 0, 0)) % 800000;
    const nextNotif = {
      ...notif,
      id: nextId,
      title: String(notif.title || "").includes("تذكير متكرر")
        ? notif.title
        : `🔔 تذكير متكرر (كل ${repeatHours}س): ${notif.title || "تنبيه"}`,
      schedule: { at: new Date(nextAt).toISOString() },
    };
    armScheduledNotification(nextNotif);
    savePersistedScheduledNotifications();
    syncWinRtScheduledToasts("arm", false);
  } catch {}
};

const fireScheduledDesktopNotification = (notif, options = {}) => {
  if (!notif || isDesktopTargetSuppressed(notif)) return;
  const firedAt = Number(options.firedAt || Date.now());
  const skipOsPopup = Boolean(options.skipOsPopup);
  const extra = notif.extra || notif.data || {};

  if (!skipOsPopup) {
    dispatchDesktopNotification({
      title: notif.title,
      body: notif.body,
      silent: Boolean(notif.silent || extra.silent),
      actions: Array.isArray(notif.actions) ? notif.actions : [],
      data: {
        type: extra.type || "system",
        subType: extra.subType || "",
        targetId: extra.targetId || extra.id || "",
        phone: extra.phone || "",
        customerName: extra.customerName || "",
        silent: Boolean(notif.silent || extra.silent),
        actionMap: Array.isArray(notif.actionMap)
          ? notif.actionMap
          : Array.isArray(extra.actionMap)
          ? extra.actionMap
          : Array.isArray(notif.actions)
          ? notif.actions.map((a) => (typeof a === "object" ? a.id : ""))
          : [],
      },
    });
  }
  recordFiredDesktopNotification(notif, firedAt);
  if (!options.skipChain) {
    scheduleNextDesktopRepeatIfRunning(notif, firedAt);
  }
};

const armScheduledNotification = (notif, winRtMeta = null) => {
  const id = notif?.id;
  if (id === undefined || id === null) return;
  const at = new Date(notif.schedule?.at).getTime();
  if (isNaN(at)) return;
  const now = Date.now();
  const delay = at - now;

  if (scheduledNotifications.has(id)) {
    clearTimeout(scheduledNotifications.get(id).timer);
  }

  if (delay <= 0) {
    const key = computeDesktopAlertKey(notif);
    const firedState = loadFiredDesktopState();
    const lastExt = Number(firedState.extLastFired[key] || 0);
    const wasCoveredByWinRt = Boolean(
      winRtMeta &&
        winRtMeta[String(id)]?.armed &&
        winRtMeta[String(id)]?.deliverAtMs <= now
    );

    if (now - at <= 24 * 60 * 60 * 1000 && lastExt < at - 30000) {
      fireScheduledDesktopNotification(notif, {
        firedAt: wasCoveredByWinRt ? at : now,
        skipOsPopup: wasCoveredByWinRt,
        skipChain: true,
      });
    }
    scheduledNotifications.delete(id);
    return;
  }

  const MAX_TIMEOUT = 2147483647;
  const stepDelay = Math.min(delay, MAX_TIMEOUT);
  const timer = setTimeout(() => {
    const remaining = at - Date.now();
    if (remaining > 5000) {
      armScheduledNotification(notif);
      return;
    }
    fireScheduledDesktopNotification(notif);
    scheduledNotifications.delete(id);
    savePersistedScheduledNotifications();
  }, stepDelay);

  scheduledNotifications.set(id, { timer, data: notif });
};

const restorePersistedScheduledNotifications = () => {
  try {
    let winRtMeta = null;
    try {
      const metaPath = getWinRtToastMetaPath();
      if (fs.existsSync(metaPath)) {
        winRtMeta = JSON.parse(fs.readFileSync(metaPath, "utf-8"));
        fs.unlinkSync(metaPath);
      }
    } catch {}

    const file = getScheduledNotifsConfigPath();
    if (!fs.existsSync(file)) return;
    const raw = fs.readFileSync(file, "utf-8");
    const list = JSON.parse(raw);
    if (!Array.isArray(list)) return;
    for (const notif of list) {
      armScheduledNotification(notif, winRtMeta);
    }
    savePersistedScheduledNotifications();
  } catch (err) {
    console.warn("Failed restoring persisted scheduled notifications:", err);
  }
};

const parseDesktopLocalYmdAtTime = (dateStr, hour, minute) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateStr || "").trim());
  if (!m) {
    const d = new Date(dateStr);
    if (!isNaN(d.getTime())) d.setHours(hour, minute, 0, 0);
    return d.getTime();
  }
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), hour, minute, 0, 0).getTime();
};

const evaluateDesktopAlertSnapshot = () => {
  try {
    // When the window is actively visible & focused, the renderer loop handles synchronized internal + external alerts
    if (
      mainWindow &&
      !mainWindow.isDestroyed() &&
      mainWindow.isVisible() &&
      !mainWindow.isMinimized() &&
      mainWindow.isFocused()
    ) {
      return;
    }
    const snapPath = getDesktopAlertSnapshotPath();
    if (!fs.existsSync(snapPath)) return;
    const snap = JSON.parse(fs.readFileSync(snapPath, "utf-8"));
    const cfg = snap?.config;
    if (!cfg || cfg.enabled === false) return;

    const nowDate = new Date();
    const now = nowDate.getTime();
    const targetHour = Math.max(0, Math.min(23, Number(cfg.notificationHour ?? 9)));
    const targetMinute = Math.max(0, Math.min(59, Number(cfg.notificationMinute ?? 0)));
    const daysOffset = Math.max(0, Number(cfg.orderLeadDays ?? 1));
    const repeatHours = Math.max(1, Math.min(48, Math.round(Number(cfg.repeatIntervalHours || 4))));
    const repeatMs = repeatHours * 60 * 60 * 1000;
    const lowStockAlerts = cfg.lowStockAlerts !== false;
    const lowStockThreshold = Math.max(1, Number(cfg.lowStockThreshold ?? 5));
    const silent = Boolean(cfg.silent);
    const duringDailyWindow =
      nowDate.getHours() > targetHour ||
      (nowDate.getHours() === targetHour && nowDate.getMinutes() >= targetMinute);

    const snoozeMap = snap.snoozeMap || {};
    const readKeys = snap.readKeys || {};
    const readSubKeys = snap.readSubKeys || {};
    const hasReadSubKeys = Object.keys(readSubKeys).length > 0;
    const isSnoozed = (k) => Number(snoozeMap[k] || 0) > now;
    const firedState = loadFiredDesktopState();
    const extLastFired = firedState.extLastFired || {};

    // Skip keys that already have an imminent scheduled timer within 2 minutes
    const imminentKeys = new Set();
    for (const entry of scheduledNotifications.values()) {
      const at = new Date(entry?.data?.schedule?.at).getTime();
      if (!isNaN(at) && at > now && at - now <= 120000) {
        imminentKeys.add(computeDesktopAlertKey(entry.data));
      }
    }

    const fireSnapAlert = (notifObj, alertKey) => {
      fireScheduledDesktopNotification(notifObj, { firedAt: now, skipChain: true });
      extLastFired[alertKey] = now;
    };

    // 1. Orders
    for (const order of snap.orders || []) {
      if (!order || order.isDeleted || !order.id || !order.deliveryDate) continue;
      if (order.status === "تم التسليم" || order.status === "مكتمل") continue;
      if (isSnoozed(`order_${order.id}`)) continue;
      const alertKey = `order_${order.id}`;
      if (imminentKeys.has(alertKey)) continue;

      let h = targetHour;
      let min = targetMinute;
      if (order.appointmentTime) {
        const parts = String(order.appointmentTime).split(":").map(Number);
        if (!isNaN(parts[0]) && !isNaN(parts[1])) {
          h = parts[0];
          min = parts[1];
        }
      }
      const deliveryMs = parseDesktopLocalYmdAtTime(order.deliveryDate, h, min);
      if (isNaN(deliveryMs)) continue;
      const isLate = deliveryMs < now;
      const leadMs = deliveryMs - daysOffset * 86400000;
      if (!isLate && now < leadMs) continue;

      const subType = isLate ? "late" : order.isUrgent ? "urgent" : "reminder";
      if (hasReadSubKeys) {
        if (subType === "late" && readSubKeys[`order_${order.id}_late`]) continue;
        if (subType === "urgent" && (readSubKeys[`order_${order.id}_urgent`] || readSubKeys[`order_${order.id}_late`])) continue;
        if (subType === "reminder" && (readSubKeys[`order_${order.id}_reminder`] || readSubKeys[`order_${order.id}_urgent`] || readSubKeys[`order_${order.id}_late`])) continue;
      } else if (readKeys[alertKey]) {
        continue;
      }

      const lastExt = Number(extLastFired[alertKey] || 0);
      if (lastExt > 0 && now - lastExt < repeatMs) continue;

      const diffDays = Math.max(1, Math.ceil(Math.abs(deliveryMs - now) / 86400000));
      const isRep = lastExt > 0;
      const title = isRep
        ? isLate
          ? "⚠️ تذكير متكرر: طلب متأخر عن التسليم"
          : order.isUrgent
          ? "🚨 تذكير متكرر: طلب مستعجل وهام"
          : "📦 تذكير متكرر: اقتراب موعد التسليم"
        : isLate
        ? "⚠️ تنبيه: تأخر موعد التسليم"
        : order.isUrgent
        ? "🚨 طلب مستعجل وهام"
        : "📦 اقتراب موعد التسليم";
      const baseMsg = isLate
        ? `تنبيه هام: تأخر تسليم طلب العميل "${order.customerName}" بمقدار ${diffDays} يوم عن الموعد المحدد.`
        : `تذكير: طلب العميل "${order.customerName}" متبقي على موعد تسليمه ${diffDays} أيام فقط.`;
      fireSnapAlert(
        {
          id: 300000 + Math.abs(order.id.length * 997 + now % 10000),
          title,
          body: isRep ? `${baseMsg} (تذكير كل ${repeatHours} س)` : baseMsg,
          silent,
          actions: [
            { id: "complete_order", text: "✓ تسليم", type: "button" },
            { id: "postpone_order", text: "↻ تأجيل يومين", type: "button" },
          ],
          extra: { type: "order", subType, targetId: order.id, id: order.id, phone: order.phone || "", customerName: order.customerName || "", repeatHours, silent },
        },
        alertKey
      );
    }

    // 2. Notes
    for (const note of snap.notes || []) {
      if (!note || note.isDeleted || !note.id || !note.reminderDate) continue;
      if (isSnoozed(`note_${note.id}`)) continue;
      const alertKey = `note_${note.id}_reminder`;
      if (readKeys[alertKey] || imminentKeys.has(alertKey)) continue;
      const isDateOnly = /^\d{4}-\d{2}-\d{2}$/.test(String(note.reminderDate).trim());
      const remMs = isDateOnly
        ? parseDesktopLocalYmdAtTime(note.reminderDate, targetHour, targetMinute)
        : new Date(note.reminderDate).getTime();
      if (isNaN(remMs) || now < remMs) continue;

      const lastExt = Number(extLastFired[alertKey] || 0);
      if (lastExt > 0 && now - lastExt < repeatMs) continue;
      const isRep = lastExt > 0;
      const ntTitle = note.title || "بدون عنوان";
      fireSnapAlert(
        {
          id: 400000 + Math.abs(note.id.length * 991 + now % 10000),
          title: isRep ? "🔔 تذكير متكرر بالملاحظة" : "🔔 تذكير هام بالملاحظة",
          body: isRep
            ? `تذكير متكرر (كل ${repeatHours} س): الملاحظة "${ntTitle}" بانتظار إنجازك.`
            : `تذكير: حان وقت الملاحظة "${ntTitle}". يرجى الاطلاع واتخاذ الإجراء اللازم.`,
          silent,
          actions: [
            { id: "done_note", text: "✓ إنجاز", type: "button" },
            { id: "snooze_note", text: "⏱ تأجيل ساعة", type: "button" },
          ],
          extra: { type: "note", subType: "reminder", targetId: note.id, id: note.id, repeatHours, silent },
        },
        alertKey
      );
    }

    // 3. Inventory Low Stock
    if (lowStockAlerts) {
      for (const item of snap.inventory || []) {
        if (!item || item.isDeleted || item.isDisabled || item.isService || !item.id) continue;
        if (isSnoozed(`inventory_${item.id}`)) continue;
        const alertKey = `inventory_${item.id}_low_stock`;
        if (readKeys[alertKey] || imminentKeys.has(alertKey)) continue;
        const avail = Number(item.availableCount || 0);
        const minLevel = item.minStockLevel !== undefined ? Number(item.minStockLevel) : lowStockThreshold;
        if (avail > minLevel) continue;

        const lastExt = Number(extLastFired[alertKey] || 0);
        if (!duringDailyWindow && lastExt <= 0) continue;
        if (lastExt > 0 && now - lastExt < repeatMs) continue;
        const isRep = lastExt > 0;
        fireSnapAlert(
          {
            id: 500000 + Math.abs(item.id.length * 983 + now % 10000),
            title: isRep ? `📉 تذكير متكرر: انخفاض مخزون ${item.name}` : `📉 تنبيه: انخفاض مخزون ${item.name}`,
            body: isRep
              ? `تذكير متكرر (كل ${repeatHours} س): الكمية المتوفرة (${avail} قطع) لا تزال دون الحد الأدنى (${minLevel}).`
              : `تنبيه هام: الكمية المتوفرة (${avail} قطع) أقل من أو تساوي المنسوب الحرج المحدد (${minLevel}).`,
            silent,
            actions: [
              { id: "disable_item", text: "⊘ تعطيل الصنف", type: "button" },
              { id: "snooze_inventory", text: "⏱ تذكير لاحقاً", type: "button" },
            ],
            extra: { type: "inventory", subType: "low_stock", targetId: item.id, id: item.id, repeatHours, silent },
          },
          alertKey
        );
      }
    }
  } catch (err) {
    console.warn("Desktop snapshot evaluation notice:", err);
  }
};

const sweepOverdueScheduledNotifications = () => {
  try {
    const now = Date.now();
    const firedState = loadFiredDesktopState();
    let changed = false;
    for (const [id, entry] of Array.from(scheduledNotifications.entries())) {
      const notif = entry?.data;
      const at = new Date(notif?.schedule?.at).getTime();
      if (!isNaN(at) && at <= now) {
        if (entry?.timer) clearTimeout(entry.timer);
        const key = computeDesktopAlertKey(notif);
        const lastExt = Number(firedState.extLastFired[key] || 0);
        if (now - at <= 12 * 60 * 60 * 1000 && lastExt < at - 30000) {
          fireScheduledDesktopNotification(notif);
          firedState.extLastFired[key] = now;
        }
        scheduledNotifications.delete(id);
        changed = true;
      }
    }
    if (changed) {
      savePersistedScheduledNotifications();
    }
    evaluateDesktopAlertSnapshot();
  } catch (err) {
    console.warn("Overdue notification sweep notice:", err);
  }
};

ipcMain.handle("schedule-notifications", async (_event, { notifications } = {}) => {
  for (const notif of notifications || []) {
    const at = new Date(notif.schedule?.at).getTime();
    if (!isNaN(at) && at > Date.now()) {
      armScheduledNotification(notif);
    }
  }
  savePersistedScheduledNotifications();
  syncWinRtScheduledToasts("arm", false);
  return true;
});

ipcMain.handle("cancel-notifications", async (_event, { ids } = {}) => {
  if (!ids) {
    for (const value of scheduledNotifications.values()) {
      clearTimeout(value.timer);
    }
    scheduledNotifications.clear();
  } else {
    for (const id of ids) {
      if (scheduledNotifications.has(id)) {
        clearTimeout(scheduledNotifications.get(id).timer);
        scheduledNotifications.delete(id);
      }
    }
  }
  savePersistedScheduledNotifications();
  if (!ids) {
    syncWinRtScheduledToasts("clear", false);
  } else {
    syncWinRtScheduledToasts("arm", false);
  }
  return true;
});

ipcMain.handle("get-pending-notifications", async () => {
  const pending = [];
  for (const value of scheduledNotifications.values()) {
    pending.push(value.data);
  }
  return { notifications: pending };
});

ipcMain.handle("consume-fired-desktop-notifications", async () => {
  const state = loadFiredDesktopState();
  saveFiredDesktopState({ extLastFired: state.extLastFired, firedAlerts: [] });
  return {
    extLastFired: state.extLastFired || {},
    firedAlerts: state.firedAlerts || [],
  };
});

ipcMain.handle("sync-desktop-alert-snapshot", async (_event, { snapshot, externalLastFired } = {}) => {
  try {
    if (snapshot && typeof snapshot === "object") {
      fs.writeFileSync(getDesktopAlertSnapshotPath(), JSON.stringify(snapshot), "utf-8");
    }
    if (externalLastFired && typeof externalLastFired === "object") {
      const state = loadFiredDesktopState();
      for (const [k, val] of Object.entries(externalLastFired)) {
        const jsTs = Number(val || 0);
        const deskTs = Number(state.extLastFired[k] || 0);
        if (jsTs > deskTs) {
          state.extLastFired[k] = jsTs;
        }
      }
      saveFiredDesktopState(state);
    }
    return { ok: true };
  } catch {
    return { ok: false };
  }
});

// 3. Google Auth (Compliant System Browser + Ephemeral Loopback Server for localhost, BrowserWindow fallback for custom hosted redirects)
let activeGoogleAuthCleanup = null;

ipcMain.handle("google-auth", async (_event, config = {}) => {
  if (typeof activeGoogleAuthCleanup === "function") {
    try {
      activeGoogleAuthCleanup("Replaced by new Google Auth request");
    } catch {}
    activeGoogleAuthCleanup = null;
  }

  const { clientId, redirectUri, forceConsent = false, loginHint = "", codeChallenge = "" } = config;
  const activeRedirectUri = (redirectUri || "http://localhost").trim();
  const isLoopbackRedirect = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?\/?$/i.test(activeRedirectUri);
  const scope =
    "openid profile email https://www.googleapis.com/auth/drive.file https://www.googleapis.com/auth/gmail.send";

  const buildAuthUrl = (targetRedirectUri, withConsent) => {
    const params = new URLSearchParams({
      client_id: clientId || "",
      redirect_uri: targetRedirectUri,
      response_type: "code",
      access_type: "offline",
      include_granted_scopes: "true",
      scope,
    });
    if (codeChallenge && String(codeChallenge).trim()) {
      params.set("code_challenge", String(codeChallenge).trim());
      params.set("code_challenge_method", "S256");
    }
    if (withConsent) {
      params.set("prompt", "select_account consent");
    } else if (loginHint && String(loginHint).trim()) {
      params.set("login_hint", String(loginHint).trim());
    } else {
      params.set("prompt", "select_account");
    }
    return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
  };

  if (isLoopbackRedirect) {
    return new Promise((resolve, reject) => {
      let settled = false;
      let timeoutTimer = null;

      const buildCallbackHtml = (ok, detailText = "") => `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>أندرو • الربط السحابي</title>
  <style>
    body { font-family: system-ui, -apple-system, 'Segoe UI', Tahoma, sans-serif; background: #0f172a; color: #f8fafc; display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; padding: 24px; text-align: center; }
    .card { max-width: 440px; width: 100%; background: #1e293b; border: 1px solid ${ok ? "rgba(16,185,129,0.45)" : "rgba(244,63,94,0.45)"}; border-radius: 24px; padding: 32px 24px; box-shadow: 0 25px 50px -12px rgba(0,0,0,0.5); }
    .icon { font-size: 46px; margin-bottom: 12px; }
    h1 { margin: 0 0 8px; font-size: 20px; color: ${ok ? "#34d399" : "#fb7185"}; }
    p { margin: 0; font-size: 14px; line-height: 1.7; color: #cbd5e1; }
  </style>
</head>
<body>
  <div class="card">
    <div class="icon">${ok ? "✅" : "⚠️"}</div>
    <h1>${ok ? "تم التحقق والربط السحابي بنجاح" : "تعذر إتمام الربط السحابي"}</h1>
    <p>${ok ? "يمكنك إغلاق هذه الصفحة الآن والعودة إلى برنامج أندرو." : detailText || "تم إلغاء الطلب أو رفض الصلاحيات. يمكنك إغلاق هذه الصفحة والمحاولة مجدداً."}</p>
  </div>
  <script>setTimeout(function(){ try { window.close(); } catch(e) {} }, 2500);</script>
</body>
</html>`;

      const server = http.createServer((req, res) => {
        try {
          const reqUrl = new URL(req.url || "/", "http://127.0.0.1");
          if (reqUrl.pathname === "/favicon.ico") {
            res.writeHead(204);
            res.end();
            return;
          }
          const code = reqUrl.searchParams.get("code");
          const error = reqUrl.searchParams.get("error");
          const address = server.address();
          const port = typeof address === "object" && address ? address.port : 80;
          const actualRedirect = `http://127.0.0.1:${port}`;

          if (code) {
            res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
            res.end(buildCallbackHtml(true));
            cleanup();
            if (!settled) {
              settled = true;
              if (mainWindow && !mainWindow.isDestroyed()) {
                if (mainWindow.isMinimized()) mainWindow.restore();
                mainWindow.show();
                mainWindow.focus();
              }
              resolve({ code, redirectUri: actualRedirect });
            }
          } else if (error) {
            res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
            res.end(buildCallbackHtml(false, String(error)));
            cleanup();
            if (!settled) {
              settled = true;
              reject(new Error(error === "access_denied" ? "USER_CANCELLED" : String(error)));
            }
          } else {
            res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
            res.end(buildCallbackHtml(false, "لم يتم العثور على رمز التحقق."));
          }
        } catch (err) {
          res.writeHead(500);
          res.end("Error");
        }
      });

      const cleanup = () => {
        if (timeoutTimer) {
          clearTimeout(timeoutTimer);
          timeoutTimer = null;
        }
        activeGoogleAuthCleanup = null;
        try {
          server.close();
        } catch {}
      };

      activeGoogleAuthCleanup = (reason) => {
        cleanup();
        if (!settled) {
          settled = true;
          reject(new Error(reason || "Auth cancelled"));
        }
      };

      server.on("error", (srvErr) => {
        cleanup();
        if (!settled) {
          settled = true;
          reject(srvErr);
        }
      });

      server.listen(0, "127.0.0.1", () => {
        const address = server.address();
        const port = typeof address === "object" && address ? address.port : 0;
        const loopbackRedirect = `http://127.0.0.1:${port}`;
        const authUrl = buildAuthUrl(loopbackRedirect, Boolean(forceConsent));

        timeoutTimer = setTimeout(() => {
          cleanup();
          if (!settled) {
            settled = true;
            reject(new Error("Auth timeout"));
          }
        }, 180000);

        shell.openExternal(authUrl).catch((extErr) => {
          cleanup();
          if (!settled) {
            settled = true;
            reject(extErr);
          }
        });
      });
    });
  }

  const authWindow = new BrowserWindow({
    width: 600,
    height: 700,
    show: true,
    autoHideMenuBar: true,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
    },
  });

  return new Promise((resolve, reject) => {
    let settled = false;
    let retriedWithConsent = Boolean(forceConsent);
    const finishResolve = (val) => {
      if (settled) return;
      settled = true;
      activeGoogleAuthCleanup = null;
      resolve(val);
      if (!authWindow.isDestroyed()) authWindow.destroy();
    };
    const finishReject = (reason) => {
      if (settled) return;
      settled = true;
      activeGoogleAuthCleanup = null;
      reject(reason);
      if (!authWindow.isDestroyed()) authWindow.destroy();
    };

    activeGoogleAuthCleanup = (reason) => finishReject(reason || "Auth cancelled");

    const handleNavigation = (url) => {
      if (settled || !url) return;
      try {
        const parsed = new URL(url);
        const code = parsed.searchParams.get("code");
        const error = parsed.searchParams.get("error");
        if (code) {
          finishResolve({ code, redirectUri: activeRedirectUri });
        } else if (error) {
          if (
            !retriedWithConsent &&
            (error === "consent_required" || error === "interaction_required" || error === "login_required")
          ) {
            retriedWithConsent = true;
            authWindow.loadURL(buildAuthUrl(activeRedirectUri, true)).catch(() => {});
            return;
          }
          finishReject(error);
        }
      } catch {
        // Ignore non-standard URLs
      }
    };

    authWindow.webContents.on("will-redirect", (_e, url) => handleNavigation(url));
    authWindow.webContents.on("will-navigate", (_e, url) => handleNavigation(url));
    authWindow.webContents.on("did-navigate", (_e, url) => handleNavigation(url));
    authWindow.webContents.on("did-navigate-in-page", (_e, url) => handleNavigation(url));
    authWindow.webContents.on("did-fail-load", (_e, errorCode, errorDesc, validatedURL) => {
      handleNavigation(validatedURL);
      if (!settled && validatedURL && !/^https?:\/\/(localhost|127\.0\.0\.1)/i.test(validatedURL) && errorCode !== -3) {
        finishReject(errorDesc || `Auth load failed (${errorCode})`);
      }
    });
    authWindow.on("closed", () => {
      if (!settled) {
        settled = true;
        activeGoogleAuthCleanup = null;
        reject("Auth window closed");
      }
    });

    authWindow.loadURL(buildAuthUrl(activeRedirectUri, Boolean(forceConsent))).catch((err) => {
      if (!settled && err?.code !== "ERR_ABORTED" && err?.code !== "ERR_CONNECTION_REFUSED") {
        finishReject(err?.message || "Failed to load Google login page");
      }
    });
  });
});

const collectShortcutLnkFiles = (rootDir, maxDepth = 3) => {
  const results = [];
  if (!rootDir || !fs.existsSync(rootDir)) return results;
  const walk = (currentDir, depth) => {
    if (depth > maxDepth) return;
    let entries = [];
    try {
      entries = fs.readdirSync(currentDir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const fullPath = path.join(currentDir, entry.name);
      if (entry.isDirectory()) {
        walk(fullPath, depth + 1);
      } else if (entry.isFile() && entry.name.toLowerCase().endsWith(".lnk")) {
        results.push({ fullPath, name: entry.name, dir: currentDir });
      }
    }
  };
  walk(rootDir, 0);
  return results;
};

const refreshExistingDesktopShortcuts = (appName, iconPath) => {
  if (process.platform !== "win32") return 0;
  let updatedCount = 0;
  try {
    const cleanName = String(appName || "").trim() || "أندرو";
    const expectedExe = path.resolve(process.execPath).toLowerCase();
    const args = app.isPackaged ? "" : getDevAppArg();
    const knownNames = new Set(
      [`${cleanName}.lnk`, "أندرو.lnk", "أندرو للخياطة.lnk"].map((n) =>
        n.replace(/[<>:"/\\|?*]/g, "_").toLowerCase()
      )
    );

    let desktopDir = "";
    const scanDirs = [];
    try {
      desktopDir = app.getPath("desktop");
      if (desktopDir) scanDirs.push({ dir: desktopDir, depth: 0 });
    } catch {}
    try {
      const appData = app.getPath("appData");
      if (appData) {
        scanDirs.push({
          dir: path.join(appData, "Microsoft", "Windows", "Start Menu", "Programs"),
          depth: 3,
        });
        scanDirs.push({
          dir: path.join(
            appData,
            "Microsoft",
            "Internet Explorer",
            "Quick Launch",
            "User Pinned",
            "TaskBar"
          ),
          depth: 1,
        });
      }
    } catch {}

    const seenPaths = new Set();
    for (const { dir, depth } of scanDirs) {
      const files = collectShortcutLnkFiles(dir, depth);
      for (const fileInfo of files) {
        const shortcutPath = fileInfo.fullPath;
        if (seenPaths.has(shortcutPath.toLowerCase())) continue;
        seenPaths.add(shortcutPath.toLowerCase());

        let shouldUpdate = false;
        let existingDesc = cleanName;
        try {
          const info = shell.readShortcutLink(shortcutPath);
          const linkTarget = info?.target ? path.resolve(info.target).toLowerCase() : "";
          const linkArgs = String(info?.args || "");
          // Never overwrite quick-action shortcuts (--shortcut=...) with the main app icon
          if (linkArgs.includes("--shortcut=")) continue;
          if (linkTarget && linkTarget === expectedExe) {
            shouldUpdate = true;
            if (info?.description) existingDesc = info.description;
          } else if (knownNames.has(fileInfo.name.toLowerCase()) && fileInfo.dir === desktopDir) {
            shouldUpdate = true;
          }
        } catch {
          if (knownNames.has(fileInfo.name.toLowerCase()) && fileInfo.dir === desktopDir) {
            shouldUpdate = true;
          }
        }

        if (shouldUpdate) {
          try {
            const ok = shell.writeShortcutLink(shortcutPath, "update", {
              target: process.execPath,
              args,
              icon: iconPath,
              iconIndex: 0,
              description: existingDesc || cleanName,
              appUserModelId: "com.andrew.tailorapp",
            });
            if (ok) updatedCount += 1;
          } catch {}
        }
      }
    }
  } catch (err) {
    console.warn("Desktop shortcut refresh notice:", err);
  }
  return updatedCount;
};

const flushWindowsShellIconCache = () => {
  if (process.platform !== "win32") return;
  try {
    execFile("ie4uinit.exe", ["-show"], { windowsHide: true }, () => {});
  } catch {}
};

const applyCustomElectronLogo = async ({
  iconBase64,
  appName,
  splashBgColor,
  logoBgColor,
  logoMaskColor,
} = {}) => {
  const cleanName = String(appName || "").trim() || "أندرو";
  const prevMeta = loadCustomBrandMeta();
  const resolvedSplashBg = /^#[0-9a-fA-F]{6}$/.test(String(splashBgColor || "").trim())
    ? String(splashBgColor).trim()
    : prevMeta.splashBgColor || "#0f172a";
  const resolvedLogoBg =
    logoBgColor !== undefined ? String(logoBgColor || "").trim() : prevMeta.logoBgColor || "transparent";
  const resolvedLogoMask =
    logoMaskColor !== undefined ? String(logoMaskColor || "").trim() : prevMeta.logoMaskColor || "gold";

  const persistMeta = (customIconFile) => {
    try {
      fs.writeFileSync(
        getCustomMetaPath(),
        JSON.stringify(
          {
            appName: cleanName,
            splashBgColor: resolvedSplashBg,
            logoBgColor: resolvedLogoBg,
            logoMaskColor: resolvedLogoMask,
            customIconFile,
          },
          null,
          2
        ),
        "utf-8"
      );
    } catch {}
  };

  if (mainWindow && !mainWindow.isDestroyed() && /^#[0-9a-fA-F]{6}$/.test(resolvedSplashBg)) {
    try {
      mainWindow.setBackgroundColor(resolvedSplashBg);
    } catch {}
  }

  if (!iconBase64 || typeof iconBase64 !== "string") {
    try {
      if (fs.existsSync(getCustomLogoPath())) fs.unlinkSync(getCustomLogoPath());
      cleanupOldCustomIcons("");
    } catch {}
    persistMeta("");
    const defaultIconPath = resolveIconPath();
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.setIcon(defaultIconPath);
      mainWindow.setTitle(cleanName);
    }
    if (tray && !tray.isDestroyed()) {
      tray.setIcon(defaultIconPath);
      tray.setToolTip(cleanName);
    }
    if (process.platform === "darwin" && app.dock?.setIcon) {
      try {
        const dockImg = nativeImage.createFromPath(defaultIconPath);
        if (!dockImg.isEmpty()) app.dock.setIcon(dockImg);
      } catch {}
    }
    setupWindowsJumpList();
    const updatedShortcuts = refreshExistingDesktopShortcuts(cleanName, defaultIconPath);
    if (updatedShortcuts > 0) flushWindowsShellIconCache();
    return {
      success: true,
      updatedShortcuts,
      splashBgColor: resolvedSplashBg,
      logoBgColor: resolvedLogoBg,
      logoMaskColor: resolvedLogoMask,
      customIconActive: false,
    };
  }

  if (!iconBase64.startsWith("data:image/")) {
    return { success: false, updatedShortcuts: 0 };
  }
  const img = nativeImage.createFromDataURL(iconBase64);
  if (img.isEmpty()) return { success: false, updatedShortcuts: 0 };

  const resized = img.resize({ width: 256, height: 256, quality: "best" });
  const pngBuf = resized.toPNG();
  const versionedIcoName = `custom-app-icon-${Date.now()}.ico`;
  const versionedIcoPath = path.join(app.getPath("userData"), versionedIcoName);
  try {
    fs.writeFileSync(getCustomLogoPath(), pngBuf);
    fs.writeFileSync(versionedIcoPath, createMultiSizeIcoBuffer(img));
    cleanupOldCustomIcons(versionedIcoName);
    persistMeta(versionedIcoName);
  } catch (writeErr) {
    console.warn("Failed to persist custom Electron logo/ico:", writeErr);
    persistMeta(prevMeta.customIconFile || "");
  }

  const persistentIcon = resolveIconPath();
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.setIcon(resized);
    mainWindow.setTitle(cleanName);
  }
  if (tray && !tray.isDestroyed()) {
    tray.setIcon(resized);
    tray.setToolTip(cleanName);
  }
  if (process.platform === "darwin" && app.dock?.setIcon) {
    try {
      app.dock.setIcon(resized);
    } catch {}
  }
  setupWindowsJumpList();
  const updatedShortcuts = refreshExistingDesktopShortcuts(cleanName, persistentIcon);
  flushWindowsShellIconCache();
  return {
    success: true,
    updatedShortcuts,
    iconPath: persistentIcon,
    splashBgColor: resolvedSplashBg,
    logoBgColor: resolvedLogoBg,
    logoMaskColor: resolvedLogoMask,
    customIconActive: true,
  };
};

// 3b. Dynamic App Icon & Tray Icon Handler (Windows / macOS Desktop)
ipcMain.handle("set-app-icon", async (_event, payload = {}) => {
  try {
    return await applyCustomElectronLogo(payload || {});
  } catch (err) {
    console.error("Failed to update Electron app icon:", err);
    return { success: false, updatedShortcuts: 0, error: err?.message || "Icon error" };
  }
});

ipcMain.handle("get-branding-status", async () => {
  try {
    const meta = loadCustomBrandMeta();
    const iconPath = resolveIconPath();
    const customIconActive =
      Boolean(meta.customIconFile && fs.existsSync(path.join(app.getPath("userData"), meta.customIconFile))) ||
      fs.existsSync(getCustomLogoPath());
    return {
      supported: true,
      platform: process.platform,
      brandingAllowed: true,
      customIconActive,
      iconPath,
      appName: meta.appName || "أندرو",
      splashBgColor: meta.splashBgColor || "#0f172a",
      logoBgColor: meta.logoBgColor || "transparent",
      logoMaskColor: meta.logoMaskColor || "gold",
      shortcutRefreshSupported: process.platform === "win32",
      dockIconSupported: process.platform === "darwin",
      traySupported: true,
    };
  } catch (err) {
    return {
      supported: true,
      platform: process.platform,
      brandingAllowed: true,
      customIconActive: false,
      error: err?.message || "Failed reading branding status",
    };
  }
});

// 3c. Create or Update Windows Desktop Shortcut (.lnk) with Custom Icon
ipcMain.handle("create-desktop-shortcut", async (_event, { appName, iconBase64, shortcutAction, splashBgColor, logoBgColor, logoMaskColor } = {}) => {
  try {
    const safeAction =
      shortcutAction && typeof shortcutAction === "string"
        ? shortcutAction.trim().replace(/[^a-zA-Z0-9_-]/g, "")
        : "";
    if (!safeAction && (iconBase64 !== undefined || splashBgColor || logoBgColor || logoMaskColor)) {
      await applyCustomElectronLogo({ iconBase64, appName, splashBgColor, logoBgColor, logoMaskColor });
    }
    const cleanName = (String(appName || "").trim() || "أندرو").replace(/[<>:"/\\|?*]/g, "_");
    if (process.platform !== "win32") {
      return { success: true, unsupportedDesktopShortcut: true };
    }
    const desktopDir = app.getPath("desktop");
    const shortcutPath = path.join(desktopDir, `${cleanName}.lnk`);
    let iconPath = resolveIconPath();
    if (safeAction && typeof iconBase64 === "string" && iconBase64.startsWith("data:image/")) {
      try {
        const { nativeImage } = await import("electron");
        const img = nativeImage.createFromDataURL(iconBase64);
        if (!img.isEmpty()) {
          const resized = img.resize({ width: 256, height: 256, quality: "best" });
          const scIconDir = path.join(app.getPath("userData"), "shortcut-icons");
          if (!fs.existsSync(scIconDir)) fs.mkdirSync(scIconDir, { recursive: true });
          const scIconPath = path.join(scIconDir, `${safeAction}.ico`);
          fs.writeFileSync(scIconPath, createPngIcoBuffer(resized.toPNG()));
          iconPath = scIconPath;
        }
      } catch (scIconErr) {
        console.warn("Shortcut icon write notice:", scIconErr);
      }
    }
    const baseArgs = app.isPackaged ? [] : [getDevAppArg()];
    if (safeAction) {
      baseArgs.push(`--shortcut=${safeAction}`);
    }
    const ok = shell.writeShortcutLink(shortcutPath, "create", {
      target: process.execPath,
      args: baseArgs.join(" "),
      workingDirectory: path.dirname(process.execPath),
      icon: iconPath,
      iconIndex: 0,
      description: cleanName,
      appUserModelId: "com.andrew.tailorapp",
    });
    return { success: Boolean(ok), path: shortcutPath, iconPath };
  } catch (err) {
    console.error("Failed to create desktop shortcut:", err);
    return { success: false, error: err?.message || "Shortcut error" };
  }
});

// 4. Save Image to Disk (Electron specific)
ipcMain.handle("save-image-disk", async (_event, { data, name } = {}) => {
  const mediaDir = path.join(app.getPath("documents"), "Andrew_Media");
  const cleanName = path.basename(String(name || `img_${Date.now()}.jpg`));
  const savePath = resolveSafeChildPath(mediaDir, cleanName);
  const rawBase64 = String(data || "").replace(/^data:image\/[a-zA-Z0-9+]+;base64,/, "");
  const buffer = Buffer.from(rawBase64, "base64");

  const dir = path.dirname(savePath);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });

  fs.writeFileSync(savePath, buffer);
  return savePath;
});

// 4_read. Read Image as Base64 (Electron specific)
ipcMain.handle("read-image-base64", async (_event, { name } = {}) => {
  try {
    const mediaDir = path.join(app.getPath("documents"), "Andrew_Media");
    const cleanName = path.basename(String(name || ""));
    if (!cleanName) return null;
    const filePath = resolveSafeChildPath(mediaDir, cleanName);
    if (fs.existsSync(filePath)) {
      const buffer = fs.readFileSync(filePath);
      return buffer.toString("base64");
    }
    return null;
  } catch (err) {
    console.error("Failed to read image as base64 in electron main process:", err);
    return null;
  }
});

// 4a. Save File To Disk with Dialog
ipcMain.handle(
  "save-file-disk",
  async (_event, { data, name, extensions, description } = {}) => {
    const targetWindow = BrowserWindow.getFocusedWindow() || mainWindow;
    const dialogOpts = {
      defaultPath: name,
      filters: [
        { name: description || "File", extensions: extensions || ["json"] },
      ],
    };
    const { canceled, filePath } =
      targetWindow && !targetWindow.isDestroyed()
        ? await dialog.showSaveDialog(targetWindow, dialogOpts)
        : await dialog.showSaveDialog(dialogOpts);

    if (canceled || !filePath) return null;

    fs.writeFileSync(filePath, String(data ?? ""), "utf-8");
    return filePath;
  }
);

// 4a-2. Save Gallery Image To Pictures / Chosen Folder (Electron Desktop)
ipcMain.handle(
  "save-gallery-image-desktop",
  async (_event, { imageBase64, fileName, format } = {}) => {
    try {
      const targetWindow = BrowserWindow.getFocusedWindow() || mainWindow;
      const ext = format === "jpeg" ? "jpg" : "png";
      const cleanName = path.basename(
        String(fileName || `andrew_work_${Date.now()}.${ext}`)
      );
      const defaultDir = app.getPath("pictures") || app.getPath("downloads");
      const dialogOpts = {
        defaultPath: path.join(defaultDir, cleanName),
        filters: [
          {
            name: ext === "jpg" ? "JPEG Image" : "PNG Image",
            extensions: [ext],
          },
        ],
      };
      const { canceled, filePath } =
        targetWindow && !targetWindow.isDestroyed()
          ? await dialog.showSaveDialog(targetWindow, dialogOpts)
          : await dialog.showSaveDialog(dialogOpts);
      if (canceled || !filePath) return { saved: false, canceled: true };

      const rawBase64 = String(imageBase64 || "").replace(
        /^data:image\/[^;]+;base64,/,
        ""
      );
      const buffer = Buffer.from(rawBase64, "base64");
      fs.writeFileSync(filePath, buffer);
      return { saved: true, filePath };
    } catch (err) {
      return { saved: false, error: err?.message || "Save error" };
    }
  }
);

// 4b. Apply Hot Update Files
ipcMain.handle("apply-update-files", async (_event, { files } = {}) => {
  try {
    const updateDir = path.join(app.getPath("userData"), "andrew_update");
    if (fs.existsSync(updateDir)) {
      fs.rmSync(updateDir, { recursive: true, force: true });
    }
    fs.mkdirSync(updateDir, { recursive: true });

    for (const file of files || []) {
      const filePath = resolveSafeChildPath(updateDir, file.path);
      const dir = path.dirname(filePath);
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });

      const buffer = Buffer.from(file.contentBase64, "base64");
      fs.writeFileSync(filePath, buffer);
    }
    return true;
  } catch (err) {
    console.error("Failed to write hot update files in main process:", err);
    return false;
  }
});

// 4c. Delete Hot Update Files (Restore Factory Built-in Version)
ipcMain.handle("delete-update-files", async () => {
  try {
    const updateDir = path.join(app.getPath("userData"), "andrew_update");
    if (fs.existsSync(updateDir)) {
      fs.rmSync(updateDir, { recursive: true, force: true });
    }
    return true;
  } catch (err) {
    console.error("Failed to delete hot update files:", err);
    return false;
  }
});

// 4d. Inspect Desktop OTA Status
ipcMain.handle("get-ota-status", async () => {
  try {
    const updateDir = path.join(app.getPath("userData"), "andrew_update");
    const indexPath = path.join(updateDir, "index.html");
    const metaPath = path.join(updateDir, "andrew-ota-meta.json");
    const hasOta = fs.existsSync(indexPath);
    let meta = null;
    if (hasOta && fs.existsSync(metaPath)) {
      try {
        meta = JSON.parse(fs.readFileSync(metaPath, "utf8"));
      } catch {}
    }
    return { hasOta, updateDir, meta };
  } catch {
    return { hasOta: false, updateDir: "", meta: null };
  }
});

ipcMain.handle("get-app-version", async () => {
  try {
    return {
      version: app.getVersion(),
      name: app.getName(),
      isPackaged: app.isPackaged,
      platform: process.platform,
      arch: process.arch,
    };
  } catch {
    return {
      version: "",
      name: "Andrew Tailor Manager",
      isPackaged: false,
      platform: process.platform,
      arch: process.arch,
    };
  }
});

ipcMain.handle(
  "save-and-open-installer",
  async (_event, { dataBase64, fileName, autoLaunch = true } = {}) => {
    try {
      const cleanName = path
        .basename(String(fileName || "Andrew-Tailor-Setup.exe"))
        .replace(/[<>:"/\\|?*]/g, "_");
      if (!cleanName || !dataBase64) {
        return { saved: false, launched: false, error: "بيانات ملف التثبيت غير مكتملة." };
      }
      const downloadsDir = app.getPath("downloads") || app.getPath("temp");
      const destPath = resolveSafeChildPath(downloadsDir, cleanName);
      const buffer = Buffer.from(String(dataBase64), "base64");
      if (!buffer || buffer.length < 1024) {
        return { saved: false, launched: false, error: "الملف المنزل غير مكتمل." };
      }
      fs.writeFileSync(destPath, buffer);

      let launched = false;
      let launchError = "";
      if (autoLaunch && /\.(exe|msi|dmg|pkg)$/i.test(cleanName)) {
        const openErr = await shell.openPath(destPath);
        if (!openErr) {
          launched = true;
        } else {
          launchError = openErr;
        }
      } else {
        try {
          shell.showItemInFolder(destPath);
        } catch {}
      }
      return {
        saved: true,
        launched,
        filePath: destPath,
        sizeBytes: buffer.length,
        ...(launchError ? { launchError } : {}),
      };
    } catch (err) {
      return {
        saved: false,
        launched: false,
        error: err?.message || "تعذر حفظ أو تشغيل ملف التثبيت.",
      };
    }
  }
);

// 4e. Relaunch Desktop App cleanly after OTA install or factory restore
ipcMain.handle("relaunch-app", async () => {
  try {
    try {
      app.releaseSingleInstanceLock();
    } catch {}
    app.relaunch();
    app.exit(0);
    return true;
  } catch (err) {
    console.error("Failed to relaunch Electron app:", err);
    return false;
  }
});

// 4e-2. Durable Google Drive auth vault in userData (survives OTA path switches & EXE upgrades)
const getCloudAuthVaultPath = () => path.join(app.getPath("userData"), "cloud-auth.json");

const readCloudAuthVaultFile = () => {
  try {
    const filePath = getCloudAuthVaultPath();
    if (!fs.existsSync(filePath)) return null;
    const raw = fs.readFileSync(filePath, "utf8");
    if (!raw || !raw.trim()) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
};

const pickNonEmptyString = (nextVal, prevVal) => {
  if (typeof nextVal === "string" && nextVal.trim()) return nextVal.trim();
  if (typeof prevVal === "string" && prevVal.trim()) return prevVal.trim();
  return "";
};

ipcMain.handle("save-cloud-auth-state", async (_event, payload = {}) => {
  try {
    if (!payload || typeof payload !== "object") return { saved: false };
    const existing = readCloudAuthVaultFile() || {};
    const merged = {
      accessToken:
        payload.accessToken === null
          ? null
          : pickNonEmptyString(payload.accessToken, existing.accessToken) || null,
      refreshToken:
        payload.refreshToken === null
          ? null
          : pickNonEmptyString(payload.refreshToken, existing.refreshToken) || null,
      expiresAt:
        payload.accessToken === null
          ? 0
          : typeof payload.accessToken === "string" && payload.accessToken.trim()
            ? Number(payload.expiresAt || existing.expiresAt || 0)
            : Number(existing.expiresAt || 0),
      clientId: pickNonEmptyString(payload.clientId, existing.clientId),
      clientSecret: pickNonEmptyString(payload.clientSecret, existing.clientSecret),
      redirectUri: pickNonEmptyString(payload.redirectUri, existing.redirectUri),
      proxyUrl: pickNonEmptyString(payload.proxyUrl, existing.proxyUrl),
      serverUrls:
        Array.isArray(payload.serverUrls) && payload.serverUrls.length > 0
          ? payload.serverUrls.filter((u) => typeof u === "string" && u.startsWith("http"))
          : Array.isArray(existing.serverUrls)
            ? existing.serverUrls
            : [],
      email: pickNonEmptyString(payload.email, existing.email),
      permanentlyConnected:
        payload.permanentlyConnected === true ||
        existing.permanentlyConnected === true ||
        Boolean(
          (payload.refreshToken && String(payload.refreshToken).trim()) ||
            (existing.refreshToken && String(existing.refreshToken).trim())
        ),
      updatedAt: Date.now(),
    };

    const filePath = getCloudAuthVaultPath();
    const tmpPath = `${filePath}.tmp`;
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(tmpPath, JSON.stringify(merged), "utf8");
    fs.renameSync(tmpPath, filePath);
    return { saved: true };
  } catch (err) {
    console.error("Failed to save cloud auth vault:", err);
    return { saved: false, error: err?.message || "save_failed" };
  }
});

ipcMain.handle("load-cloud-auth-state", async () => {
  try {
    const data = readCloudAuthVaultFile();
    if (!data) {
      return { hasCredentials: false, isConnected: false };
    }
    const hasTok = Boolean(data.accessToken || data.refreshToken);
    return {
      ...data,
      hasCredentials: Boolean(
        hasTok || data.email || data.clientId || data.permanentlyConnected
      ),
      isConnected: Boolean(hasTok || data.permanentlyConnected),
    };
  } catch (err) {
    return { hasCredentials: false, isConnected: false, error: err?.message || "load_failed" };
  }
});

ipcMain.handle("clear-cloud-auth-state", async () => {
  try {
    const filePath = getCloudAuthVaultPath();
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
    const tmpPath = `${filePath}.tmp`;
    if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
    return { cleared: true };
  } catch (err) {
    return { cleared: false, error: err?.message || "clear_failed" };
  }
});

// 4f. Pull pending cold-start shortcut / notification event once React listeners are mounted
ipcMain.handle("consume-pending-desktop-event", async () => {
  const ev = pendingDesktopLaunchEvent;
  pendingDesktopLaunchEvent = null;
  if (ev?.channel === "electron-notification-action" && ev.payload?.actionId) {
    showActionConfirmationToast(ev.payload.actionId, ev.payload);
  }
  return ev || null;
});

// 5. System Notification with Actions (Executes silently in background WITHOUT opening window)
ipcMain.on("show-notification", (_event, { title, body, silent, actions, data } = {}) => {
  dispatchDesktopNotification({ title, body, silent, actions, data });
});

// 6. Power Management
ipcMain.handle("prevent-sleep", (_event, { prevent } = {}) => {
  if (prevent) {
    if (psbId === null) {
      psbId = powerSaveBlocker.start("prevent-app-suspension");
    }
  } else if (psbId !== null) {
    powerSaveBlocker.stop(psbId);
    psbId = null;
  }
  return true;
});

// 7. Electron Bluetooth Printer Preference & Selection IPC
ipcMain.handle("set-preferred-bluetooth-printer", (_event, { id, name, forcePicker } = {}) => {
  btForcePickerNext = Boolean(forcePicker);
  if (id !== undefined || name !== undefined) {
    if (id === "" && name === "") {
      savePreferredBluetoothPrinter("", "");
    } else if (id || name) {
      savePreferredBluetoothPrinter(id || "", name || "");
    }
  }
  return true;
});

ipcMain.handle("get-preferred-bluetooth-printer", () => {
  return loadPreferredBluetoothPrinter();
});

ipcMain.handle("select-electron-bluetooth-device", (_event, { deviceId } = {}) => {
  if (pendingBtChooserTimer) {
    clearTimeout(pendingBtChooserTimer);
    pendingBtChooserTimer = null;
  }
  if (pendingBtTimeoutTimer) {
    clearTimeout(pendingBtTimeoutTimer);
    pendingBtTimeoutTimer = null;
  }
  btForcePickerNext = false;
  btChooserVisible = false;
  const cb = pendingBtCallback;
  pendingBtCallback = null;
  if (typeof cb === "function") {
    try {
      cb(deviceId || "");
    } catch {}
  }
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send("electron-bluetooth-devices", { done: true, devices: [] });
  }
  return true;
});

// 8. Desktop Hardware & Peripheral Permissions Inspection / Activation (Wired Printers & Wired Barcode Scanners)
ipcMain.handle("get-desktop-hardware-permissions", async () => {
  try {
    const wins = BrowserWindow.getAllWindows();
    let printers = [];
    if (wins.length > 0 && !wins[0].isDestroyed()) {
      printers = await wins[0].webContents.getPrintersAsync().catch(() => []);
    }
    const defaultPrinter = printers.find((p) => p.isDefault)?.name || printers[0]?.name || "";
    const behavior = loadDesktopBehavior();
    const cameraStatus =
      process.platform === "darwin" && typeof systemPreferences?.getMediaAccessStatus === "function"
        ? systemPreferences.getMediaAccessStatus("camera")
        : "granted";
    const brandMeta = loadCustomBrandMeta();
    const customIconActive =
      Boolean(brandMeta.customIconFile && fs.existsSync(path.join(app.getPath("userData"), brandMeta.customIconFile))) ||
      fs.existsSync(getCustomLogoPath());
    return {
      supported: true,
      platform: process.platform,
      printersCount: printers.length,
      printerNames: printers.map((p) => p.name).filter(Boolean),
      defaultPrinter,
      usbAllowed: ALLOWED_PERMISSIONS.has("usb"),
      serialAllowed: ALLOWED_PERMISSIONS.has("serial"),
      hidAllowed: ALLOWED_PERMISSIONS.has("hid"),
      bluetoothAllowed: ALLOWED_PERMISSIONS.has("bluetooth"),
      mediaAllowed: ALLOWED_PERMISSIONS.has("media") && cameraStatus !== "denied",
      cameraStatus,
      wakeLockAllowed: ALLOWED_PERMISSIONS.has("screen-wake-lock"),
      backgroundSyncAllowed:
        ALLOWED_PERMISSIONS.has("background-sync") &&
        ALLOWED_PERMISSIONS.has("periodic-background-sync"),
      notificationsAllowed:
        ALLOWED_PERMISSIONS.has("notifications") && Notification.isSupported(),
      isOnline: electronNet.isOnline(),
      isPackaged: app.isPackaged,
      powerSaveBlockerActive: psbId !== null,
      launchOnStartup: behavior.launchOnStartup,
      minimizeToTrayOnClose: behavior.minimizeToTrayOnClose,
      scheduledNotificationsCount: scheduledNotifications.size,
      brandingAllowed: true,
      customIconActive,
      splashBgColor: brandMeta.splashBgColor || "#0f172a",
      logoBgColor: brandMeta.logoBgColor || "transparent",
      logoMaskColor: brandMeta.logoMaskColor || "gold",
      shortcutRefreshSupported: process.platform === "win32",
      dockIconSupported: process.platform === "darwin",
    };
  } catch (err) {
    return {
      supported: true,
      platform: process.platform,
      printersCount: 0,
      printerNames: [],
      error: err?.message || "Failed checking desktop hardware",
    };
  }
});

ipcMain.handle("request-desktop-hardware-permission", async (_event, { type } = {}) => {
  try {
    if (type === "wakelock" || type === "windows_wakelock") {
      if (psbId === null) {
        psbId = powerSaveBlocker.start("prevent-app-suspension");
      }
      return { granted: true, powerSaveBlockerActive: psbId !== null };
    }
    if (
      type === "windows_printers" ||
      type === "usb" ||
      type === "wireless_lan_printing"
    ) {
      const wins = BrowserWindow.getAllWindows();
      let printers = [];
      if (wins.length > 0 && !wins[0].isDestroyed()) {
        printers = await wins[0].webContents.getPrintersAsync().catch(() => []);
      }
      return {
        granted: true,
        printersCount: printers.length,
        printerNames: printers.map((p) => p.name).filter(Boolean),
        isOnline: electronNet.isOnline(),
      };
    }
    if (
      type === "windows_barcode_scanners" ||
      type === "ble_scanner" ||
      type === "usb_hid_scanner" ||
      type === "serial_com"
    ) {
      return {
        granted: true,
        hidAllowed: ALLOWED_PERMISSIONS.has("hid"),
        serialAllowed: ALLOWED_PERMISSIONS.has("serial"),
        usbAllowed: ALLOWED_PERMISSIONS.has("usb"),
        bluetoothAllowed: ALLOWED_PERMISSIONS.has("bluetooth"),
        keyboardWedgeReady: true,
      };
    }
    if (type === "windows_autostart") {
      const behavior = saveDesktopBehavior({ launchOnStartup: true });
      return {
        granted: Boolean(behavior.launchOnStartup),
        isPackaged: app.isPackaged,
      };
    }
    if (type === "windows_alarms_resume" || type === "windows_background" || type === "cloud_sync") {
      const behavior = saveDesktopBehavior({ minimizeToTrayOnClose: true });
      restorePersistedScheduledNotifications();
      return {
        granted: Boolean(behavior.minimizeToTrayOnClose),
        backgroundSyncAllowed:
          ALLOWED_PERMISSIONS.has("background-sync") &&
          ALLOWED_PERMISSIONS.has("periodic-background-sync"),
        scheduledCount: scheduledNotifications.size,
      };
    }
    if (type === "windows_notifications" || type === "notifications") {
      return {
        granted: ALLOWED_PERMISSIONS.has("notifications") && Notification.isSupported(),
        supported: Notification.isSupported(),
      };
    }
    if (type === "camera") {
      if (process.platform === "darwin" && typeof systemPreferences?.askForMediaAccess === "function") {
        const granted = await systemPreferences.askForMediaAccess("camera").catch(() => false);
        return { granted: Boolean(granted), supported: true };
      }
      return { granted: ALLOWED_PERMISSIONS.has("media"), supported: true };
    }
    if (type === "microphone") {
      if (process.platform === "darwin" && typeof systemPreferences?.askForMediaAccess === "function") {
        const granted = await systemPreferences.askForMediaAccess("microphone").catch(() => false);
        return { granted: Boolean(granted), supported: true };
      }
      return { granted: ALLOWED_PERMISSIONS.has("media"), supported: true };
    }
    if (type === "windows_desktop_icon" || type === "branding_icon") {
      const meta = loadCustomBrandMeta();
      const updatedShortcuts = refreshExistingDesktopShortcuts(
        meta.appName || "أندرو",
        resolveIconPath()
      );
      flushWindowsShellIconCache();
      return {
        granted: true,
        supported: true,
        updatedShortcuts,
        shortcutRefreshSupported: process.platform === "win32",
        dockIconSupported: process.platform === "darwin",
      };
    }
    if (type === "clipboard" || type === "media_photos" || type === "storage") {
      return {
        granted: true,
        supported: true,
      };
    }
    return { granted: true };
  } catch (err) {
    return { granted: false, error: err?.message || "Permission error" };
  }
});

// App Lifecycle
if (gotTheLock) {
  app.whenReady().then(() => {
    try {
      if (process.defaultApp && process.argv.length >= 2) {
        app.setAsDefaultProtocolClient("andrew-tailor", process.execPath, [
          path.resolve(process.argv[1]),
        ]);
      } else {
        app.setAsDefaultProtocolClient("andrew-tailor");
      }
    } catch (err) {
      console.warn("Protocol registration notice:", err);
    }

    const behavior = loadDesktopBehavior();
    applyLoginItemSetting(behavior.launchOnStartup);
    setupWindowsJumpList();
    restorePersistedScheduledNotifications();
    // Clear WinRT OS scheduled toasts once app is running so timers don't double-fire; re-arms on quit
    syncWinRtScheduledToasts("clear", false);

    createWindow();

    try {
      globalShortcut.register("CommandOrControl+Shift+B", () => {
        triggerWindowShortcut("barcode");
      });
      globalShortcut.register("CommandOrControl+Shift+E", () => {
        triggerWindowShortcut("quick_expense");
      });
    } catch (err) {
      console.warn("Global shortcut registration notice:", err);
    }

    powerMonitor.on("resume", () => {
      restorePersistedScheduledNotifications();
      sweepOverdueScheduledNotifications();
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send("system-resume");
      }
    });

    powerMonitor.on("unlock-screen", () => {
      restorePersistedScheduledNotifications();
      sweepOverdueScheduledNotifications();
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send("system-resume");
      }
    });

    if (!global.__andrewOverdueSweepTimer) {
      global.__andrewOverdueSweepTimer = setInterval(() => {
        sweepOverdueScheduledNotifications();
      }, 60 * 1000);
    }

    powerMonitor.on("suspend", () => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send("system-suspend");
      }
    });

    app.on("activate", () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        createWindow();
      }
    });
  });
}

app.on("will-quit", () => {
  try {
    globalShortcut.unregisterAll();
  } catch {}
  try {
    if (global.__andrewTraySyncTimer) {
      clearInterval(global.__andrewTraySyncTimer);
      global.__andrewTraySyncTimer = null;
    }
    if (global.__andrewOnlineWatchTimer) {
      clearInterval(global.__andrewOnlineWatchTimer);
      global.__andrewOnlineWatchTimer = null;
    }
    if (global.__andrewOverdueSweepTimer) {
      clearInterval(global.__andrewOverdueSweepTimer);
      global.__andrewOverdueSweepTimer = null;
    }
    if (psbId !== null) {
      powerSaveBlocker.stop(psbId);
      psbId = null;
    }
  } catch {}
});

app.on("before-quit", () => {
  isQuitting = true;
  savePersistedScheduledNotifications();
  if (process.platform === "win32" && scheduledNotifications.size > 0) {
    syncWinRtScheduledToasts("arm", true);
  }
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    app.quit();
  }
});
