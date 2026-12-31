import "dotenv/config";
import express from "express";
import path from "path";
import fs from "fs";
import cors from "cors";
import {
  initWebPush,
  startWebPushScheduler,
  upsertDeviceSubscription,
  removeDeviceSubscription,
  ackDeviceAction,
  sendTestPushToDevice,
  evaluateAllDevicePushSchedules,
} from "./server/webPushManager.ts";
import { zipSync, strToU8 } from "fflate";
import {
  type BuildTargetId,
  type CloudBuildPlatformTarget,
  type DownloadPackageTargetId,
  getBuildEnvironment,
  runAllowlistedBuild,
  buildOtaBundlePayload,
  createPlatformDownloadArtifact,
  syncProjectAndTriggerCloudBuild,
  getCloudBuildStatus,
  downloadCloudBuildArtifactPayload,
  downloadCloudReleaseAssetPayload,
  verifyCloudBuildCredentials,
  setCloudRepoVisibility,
  enableCloudRepoActionsAndPermissions,
  fixAndEnableCloudRepoActions,
  checkGithubOtaUpdates,
  cancelCloudBuildRun,
  getCloudBuildRunDiagnostics,
  cleanupCloudBuildHistory,
  type CloudBuildCleanupScope,
} from "./server/platformBuilder.ts";
import {
  getAndroidKeystoreStatus,
  generateAndroidKeystore,
  importAndroidKeystore,
  getAndroidKeystoreBackupFile,
  deleteStoredAndroidKeystore,
  syncAndroidKeystoreToGithub,
} from "./server/androidKeystore.ts";
import {
  clearEncryptedServerCloudToken,
  getEncryptedServerCloudTokenStatus,
  resolveEffectiveServerCloudToken,
  saveEncryptedServerCloudToken,
} from "./server/cloudTokenStore.ts";
import {
  applyMultiPlatformVersion,
  bumpAllPlatformVersions,
  compareSemverNumbers,
  getMultiPlatformVersions,
  syncMultiPlatformVersionIfNewer,
  type VersionBumpKind,
} from "./server/versionManager.ts";

async function startServer() {
  const app = express();
  const PORT = process.env.PORT ? Number(process.env.PORT) : 3000;
  const isProduction = process.env.NODE_ENV === "production";
  const distPath = path.join(process.cwd(), "dist");
  const distIndexPath = path.join(distPath, "index.html");

  // Enable CORS with exposed headers required for Google Drive Resumable Uploads & file downloads
  app.use(cors({
    exposedHeaders: ["location", "range", "content-range", "x-guploader-uploadid", "content-length", "content-disposition"],
  }));

  // Explicitly delegate hardware & POS permissions for Web / PWA / iframe environments
  app.use((_req, res, next) => {
    res.setHeader(
      "Permissions-Policy",
      "camera=*, microphone=*, clipboard-read=*, clipboard-write=*, usb=*, serial=*, hid=*, bluetooth=*, screen-wake-lock=*, local-fonts=*, fullscreen=*, window-management=*, display-capture=*"
    );
    next();
  });

  const ALLOWED_GOOGLE_HOSTS = new Set([
    "www.googleapis.com",
    "oauth2.googleapis.com",
    "accounts.google.com",
    "gmail.googleapis.com",
    "people.googleapis.com",
  ]);

  const isAllowedGoogleHost = (hostname: string): boolean => {
    const lower = hostname.toLowerCase();
    if (ALLOWED_GOOGLE_HOSTS.has(lower)) return true;
    if (lower.endsWith(".googleusercontent.com") || lower === "googleusercontent.com") return true;
    if (lower.endsWith(".googleapis.com") || lower === "googleapis.com") return true;
    if (lower.endsWith(".google.com") || lower === "google.com") return true;
    return false;
  };

  // Google API Proxy (MUST be defined before express.json() to capture raw body stream)
  app.all("/api/google-proxy", async (req, res) => {
    try {
      const rawTargetUrl = req.headers["x-target-url"] as string;
      if (!rawTargetUrl) {
        return res.status(400).json({ error: "missing_target_url", message: "x-target-url header is required." });
      }

      let parsedTarget: URL;
      try {
        parsedTarget = new URL(rawTargetUrl);
      } catch {
        return res.status(400).json({ error: "invalid_target_url", message: "Invalid target URL." });
      }

      if (
        parsedTarget.protocol !== "https:" ||
        parsedTarget.username ||
        parsedTarget.password ||
        !isAllowedGoogleHost(parsedTarget.hostname)
      ) {
        return res.status(403).json({ error: "forbidden_target_host", message: "Target host is not permitted." });
      }

      // Forward only expected safe API headers to Google
      const headersToForward: Record<string, string> = {};
      const allowedHeaders = new Set([
        "authorization",
        "content-type",
        "accept",
        "if-match",
        "if-none-match",
        "x-upload-content-type",
        "x-upload-content-length",
        "content-range",
        "content-length",
        "range",
      ]);
      for (const [key, value] of Object.entries(req.headers)) {
        const lowerKey = key.toLowerCase();
        if (allowedHeaders.has(lowerKey) && value) {
          headersToForward[lowerKey] = Array.isArray(value) ? value.join(", ") : value;
        }
      }

      // Read the raw request body as a buffer
      const getRawBody = () => new Promise<Buffer>((resolve, reject) => {
        const chunks: Buffer[] = [];
        req.on("data", (chunk) => chunks.push(chunk));
        req.on("end", () => resolve(Buffer.concat(chunks)));
        req.on("error", (err) => reject(err));
      });

      const bodyBuffer = await getRawBody();

      const controller = new AbortController();
      const timeoutHandle = setTimeout(() => controller.abort(), 95000);
      let fetchResponse: Response;
      try {
        // Forward request using node native fetch with manual redirect handling to preserve auth across Google CDN hosts
        fetchResponse = await fetch(parsedTarget.toString(), {
          method: req.method,
          headers: headersToForward,
          body: ["GET", "HEAD"].includes(req.method.toUpperCase()) ? undefined : (bodyBuffer as any),
          redirect: "manual",
          signal: controller.signal,
        });

        // Follow Google CDN redirects (like Google Drive download redirects to googleusercontent.com) while keeping Authorization
        let hops = 0;
        let currentTargetUrl = parsedTarget.toString();
        while (
          fetchResponse.status >= 300 &&
          fetchResponse.status < 400 &&
          hops < 5
        ) {
          hops++;
          const nextLocation = fetchResponse.headers.get("location");
          if (!nextLocation) break;
          let nextParsed: URL;
          try {
            nextParsed = new URL(nextLocation, currentTargetUrl);
          } catch {
            break;
          }
          if (!isAllowedGoogleHost(nextParsed.hostname)) {
            break;
          }
          currentTargetUrl = nextParsed.toString();
          fetchResponse = await fetch(currentTargetUrl, {
            method: "GET",
            headers: headersToForward,
            redirect: "manual",
            signal: controller.signal,
          });
        }
      } finally {
        clearTimeout(timeoutHandle);
      }

      // Forward headers from Google back to client (including Location & Range for 308 Resumable Uploads)
      fetchResponse.headers.forEach((value, key) => {
        const ignoredResHeaders = ["content-encoding", "transfer-encoding", "content-length"];
        if (!ignoredResHeaders.includes(key.toLowerCase())) {
          res.setHeader(key, value);
        }
      });
      res.setHeader("Access-Control-Expose-Headers", "location, range, content-range, x-guploader-uploadid, content-length, content-disposition");

      res.status(fetchResponse.status);

      // Send the response body
      const responseBuffer = await fetchResponse.arrayBuffer();
      res.send(Buffer.from(responseBuffer));

    } catch (error: any) {
      const isAbort = error?.name === "AbortError";
      console.error("Google Proxy Error:", error);
      res.status(isAbort ? 504 : 500).json({ error: isAbort ? "gateway_timeout" : "google_proxy_error", message: error.message });
    }
  });

  // JSON Body Parser for APIs (2mb to allow compact push schedule snapshots)
  app.use(express.json({ limit: "2mb" }));

  // API health route
  app.get("/api/health", (req, res) => {
    res.json({ status: "ok", timestamp: Date.now() });
  });

  // Web Push VAPID & Closed-App Scheduled Notification Endpoints
  app.get("/api/push/vapid-public-key", (_req, res) => {
    try {
      const { publicKey } = initWebPush();
      res.json({ publicKey });
    } catch (err: any) {
      res.status(500).json({ error: "vapid_init_failed", message: err?.message });
    }
  });

  app.post("/api/push/subscribe", (req, res) => {
    try {
      const result = upsertDeviceSubscription(req.body || {});
      if (!result.ok) {
        return res.status(400).json({ error: "invalid_subscription", subscribed: false });
      }
      return res.json(result);
    } catch (err: any) {
      return res.status(500).json({ error: "subscribe_failed", message: err?.message });
    }
  });

  app.post("/api/push/sync-schedules", (req, res) => {
    try {
      const result = upsertDeviceSubscription(req.body || {});
      void evaluateAllDevicePushSchedules();
      return res.json(result);
    } catch (err: any) {
      return res.status(500).json({ error: "sync_schedules_failed", message: err?.message });
    }
  });

  app.post("/api/push/ack", (req, res) => {
    try {
      const ok = ackDeviceAction(req.body || {});
      return res.json({ ok });
    } catch (err: any) {
      return res.status(500).json({ error: "ack_failed", message: err?.message });
    }
  });

  app.post("/api/push/unsubscribe", (req, res) => {
    try {
      const removed = removeDeviceSubscription(String(req.body?.deviceId || ""));
      return res.json({ ok: true, removed });
    } catch (err: any) {
      return res.status(500).json({ error: "unsubscribe_failed", message: err?.message });
    }
  });

  app.post("/api/push/test", async (req, res) => {
    try {
      const result = await sendTestPushToDevice(req.body || {});
      return res.status(result.ok ? 200 : 400).json(result);
    } catch (err: any) {
      return res.status(500).json({ ok: false, error: err?.message || "test_push_failed" });
    }
  });

  // Google Search Console dynamic site verification file handler
  app.get("/google:code.html", (req, res) => {
    const code = String(req.params.code || "");
    if (!/^[a-zA-Z0-9_-]+$/.test(code)) {
      return res.status(400).type("text/plain").send("Invalid verification code.");
    }
    res.type("text/html").send(`google-site-verification: google${code}.html`);
  });

  // PWA Manifest and Service Worker explicit route handlers with strict MIME types for WebAPK Android installation
  app.get(["/manifest.json", "/manifest.webmanifest"], (req, res) => {
    res.setHeader("Content-Type", "application/manifest+json; charset=utf-8");
    res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate");
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Credentials", "true");
    const distPath = path.join(process.cwd(), "dist", "manifest.json");
    const publicPath = path.join(process.cwd(), "public", "manifest.json");
    const target = fs.existsSync(distPath) ? distPath : publicPath;
    res.sendFile(target);
  });

  app.get("/sw.js", (req, res) => {
    res.setHeader("Content-Type", "application/javascript; charset=utf-8");
    res.setHeader("Service-Worker-Allowed", "/");
    res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate");
    res.setHeader("Access-Control-Allow-Origin", "*");
    const distPath = path.join(process.cwd(), "dist", "sw.js");
    const publicPath = path.join(process.cwd(), "public", "sw.js");
    const target = fs.existsSync(distPath) ? distPath : publicPath;
    res.sendFile(target);
  });

  // Return list of all production build assets for 100% complete offline precaching
  app.get("/api/pwa-manifest-assets", (req, res) => {
    try {
      const distIndex = path.join(process.cwd(), "dist", "index.html");
      const assetsDir = path.join(process.cwd(), "dist", "assets");
      if (fs.existsSync(distIndex) && fs.existsSync(assetsDir)) {
        const files = fs.readdirSync(assetsDir).filter((f) => {
          if (f.endsWith(".map")) return false;
          try {
            return fs.statSync(path.join(assetsDir, f)).isFile();
          } catch {
            return false;
          }
        });
        return res.json({ assets: files.map((f) => `/assets/${f}`) });
      }
      return res.json({ assets: [] });
    } catch (e) {
      return res.json({ assets: [] });
    }
  });

  const ALLOWED_BUILD_TARGETS = new Set<BuildTargetId>([
    "web",
    "android_sync",
    "android_apk",
    "windows_exe",
    "ios_sync",
  ]);
  const ALLOWED_DOWNLOAD_TARGETS = new Set<DownloadPackageTargetId>([
    "web_zip",
    "windows_zip",
    "android_zip",
    "ios_zip",
    "full_source_zip",
    "android_apk",
    "windows_exe",
  ]);

  app.get("/api/version/status", (_req, res) => {
    try {
      res.json(getMultiPlatformVersions());
    } catch (err: any) {
      res.status(500).json({ error: "version_status_failed", message: err?.message });
    }
  });

  app.post("/api/version/bump", (req, res) => {
    try {
      const rawType = String(req.body?.bumpType || "patch");
      const bumpType: VersionBumpKind =
        rawType === "major" || rawType === "minor" ? rawType : "patch";
      const rawMinBase =
        typeof req.body?.minBaseVersion === "string" ? req.body.minBaseVersion.trim() : "";
      const minBaseVersion = /^\d+\.\d+\.\d+$/.test(rawMinBase) ? rawMinBase : undefined;
      const snapshot = bumpAllPlatformVersions({ bumpType, minBaseVersion });
      res.json({ ok: true, ...snapshot });
    } catch (err: any) {
      res.status(500).json({ ok: false, message: err?.message || "تعذر ترقية رقم الإصدار." });
    }
  });

  app.post("/api/version/sync", (req, res) => {
    try {
      const rawTarget =
        typeof req.body?.targetVersion === "string" ? req.body.targetVersion.trim() : "";
      if (!/^\d+\.\d+\.\d+$/.test(rawTarget)) {
        return res.status(400).json({ ok: false, message: "صيغة رقم الإصدار غير صالحة." });
      }
      const manifestOnly = req.body?.manifestOnly === true;
      const current = getMultiPlatformVersions();
      if (compareSemverNumbers(rawTarget, current.version) <= 0) {
        return res.json({ ok: true, alreadySynced: true, ...current });
      }
      if (manifestOnly) {
        const result = syncMultiPlatformVersionIfNewer(rawTarget, { updateSourceFiles: false });
        return res.json({ ok: true, ...result.snapshot });
      }
      const snapshot = applyMultiPlatformVersion(rawTarget, {
        bumpSwCache: false,
        previousVersion: current.version,
      });
      res.json({ ok: true, ...snapshot });
    } catch (err: any) {
      res.status(500).json({ ok: false, message: err?.message || "تعذر مزامنة رقم الإصدار." });
    }
  });

  app.get("/api/build/environment", async (_req, res) => {
    try {
      const env = await getBuildEnvironment();
      res.json(env);
    } catch (err: any) {
      res.status(500).json({ error: "env_probe_failed", message: err?.message });
    }
  });

  app.post("/api/build/run", async (req, res) => {
    try {
      const rawTarget = String(req.body?.target || "") as BuildTargetId;
      if (!ALLOWED_BUILD_TARGETS.has(rawTarget)) {
        return res.status(400).json({ error: "invalid_target", message: "Unsupported build target." });
      }
      const bumpVersion = req.body?.bumpVersion === undefined ? undefined : Boolean(req.body.bumpVersion);
      const rawType = String(req.body?.bumpType || "patch");
      const bumpType: VersionBumpKind =
        rawType === "major" || rawType === "minor" ? rawType : "patch";
      const result = await runAllowlistedBuild(rawTarget, process.cwd(), {
        bumpVersion,
        bumpType,
      });
      res.json(result);
    } catch (err: any) {
      res.status(500).json({ error: "build_run_failed", message: err?.message });
    }
  });

  app.get("/api/ota/bundle", async (req, res) => {
    try {
      const rebuild = req.query.rebuild === "1" || req.query.rebuild === "true";
      const bumpVersion = req.query.bumpVersion !== "0" && req.query.bumpVersion !== "false";
      const rawType = String(req.query.bumpType || "patch");
      const bumpType: VersionBumpKind =
        rawType === "major" || rawType === "minor" ? rawType : "patch";
      const includeWasm = req.query.includeWasm === "1" || req.query.includeWasm === "true";
      const releaseNotes = typeof req.query.releaseNotes === "string" ? req.query.releaseNotes.slice(0, 400) : "";
      const payload = await buildOtaBundlePayload({
        rebuild,
        bumpVersion,
        bumpType,
        includeWasm,
        releaseNotes,
      });
      res.json(payload);
    } catch (err: any) {
      res.status(500).json({ error: "ota_bundle_failed", message: err?.message });
    }
  });

  app.get("/api/build/download/:target", async (req, res) => {
    try {
      const rawTarget = String(req.params.target || "") as DownloadPackageTargetId;
      if (!ALLOWED_DOWNLOAD_TARGETS.has(rawTarget)) {
        return res.status(400).json({ error: "invalid_download_target", message: "هدف التنزيل غير صالح." });
      }
      const artifact = await createPlatformDownloadArtifact(rawTarget);
      res.setHeader(
        "Content-Disposition",
        `attachment; filename*=UTF-8''${encodeURIComponent(artifact.filename)}`
      );
      res.setHeader("Content-Type", artifact.contentType);
      res.setHeader("Access-Control-Expose-Headers", "content-disposition");
      res.setHeader("Cache-Control", "no-store");
      if (artifact.kind === "file") {
        return res.sendFile(artifact.filePath);
      }
      return res.send(artifact.buffer);
    } catch (err: any) {
      res.status(500).json({ error: "download_failed", message: err?.message || "تعذر تجهيز الحزمة للتنزيل." });
    }
  });

  const ALLOWED_CLOUD_TARGETS = new Set<CloudBuildPlatformTarget>([
    "android",
    "windows",
    "ios",
    "all",
    "sync_only",
  ]);

  const isSameOriginTokenRequest = (req: express.Request): boolean => {
    const customHeader = String(req.headers["x-requested-with"] || "").trim();
    const origin = String(req.headers.origin || "").trim();
    if (!origin) {
      return customHeader === "andrew-app";
    }
    try {
      const originHost = new URL(origin).host.toLowerCase();
      const forwardedHost = String(req.headers["x-forwarded-host"] || "").split(",")[0].trim().toLowerCase();
      const host = String(req.headers.host || "").trim().toLowerCase();
      return (
        (Boolean(forwardedHost) && originHost === forwardedHost) ||
        (Boolean(host) && originHost === host)
      );
    } catch {
      return false;
    }
  };

  app.get("/api/cloud-build/token/status", (_req, res) => {
    return res.json({
      ok: true,
      status: getEncryptedServerCloudTokenStatus(),
    });
  });

  app.post("/api/cloud-build/token", (req, res) => {
    if (!isSameOriginTokenRequest(req)) {
      return res.status(403).json({
        ok: false,
        message: "طلب غير مصرح به لحفظ رمز الدخول السحابي.",
      });
    }
    try {
      const token = String(req.body?.token || "");
      const repoSlug = String(req.body?.repoSlug || "");
      const status = saveEncryptedServerCloudToken({ token, repoSlug });
      return res.json({ ok: true, status });
    } catch (err: any) {
      return res.status(400).json({
        ok: false,
        message: err?.message || "تعذر تشفير وحفظ رمز GitHub.",
      });
    }
  });

  app.delete("/api/cloud-build/token", (req, res) => {
    if (!isSameOriginTokenRequest(req)) {
      return res.status(403).json({
        ok: false,
        message: "طلب غير مصرح به لحذف رمز الدخول السحابي.",
      });
    }
    clearEncryptedServerCloudToken();
    return res.json({
      ok: true,
      status: getEncryptedServerCloudTokenStatus(),
    });
  });

  app.post("/api/cloud-build/verify", async (req, res) => {
    try {
      const token = String(req.body?.token || "");
      const repoSlug = String(req.body?.repoSlug || "");
      const result = await verifyCloudBuildCredentials({ token, repoSlug });
      return res.json(result);
    } catch (err: any) {
      return res.status(400).json({
        ok: false,
        message: err?.message || "تعذر التحقق من رمز GitHub.",
      });
    }
  });

  app.post("/api/cloud-build/sync-and-trigger", async (req, res) => {
    try {
      const token = String(req.body?.token || "");
      const repoSlug = String(req.body?.repoSlug || "");
      const target = String(req.body?.target || "all") as CloudBuildPlatformTarget;
      const autoCreateRepo = req.body?.autoCreateRepo !== false;
      const bumpVersion = req.body?.bumpVersion !== false;
      const rawBump = String(req.body?.bumpType || "patch");
      const bumpType: VersionBumpKind =
        rawBump === "major" || rawBump === "minor" ? rawBump : "patch";
      const commitMessage =
        typeof req.body?.commitMessage === "string" ? req.body.commitMessage.slice(0, 200) : undefined;

      if (!ALLOWED_CLOUD_TARGETS.has(target)) {
        return res.status(400).json({ ok: false, message: "هدف البناء السحابي غير صالح." });
      }

      const result = await syncProjectAndTriggerCloudBuild({
        token,
        repoSlug,
        target,
        autoCreateRepo,
        bumpVersion,
        bumpType,
        commitMessage,
      });
      return res.json(result);
    } catch (err: any) {
      return res.status(400).json({
        ok: false,
        message: err?.message || "تعذر مزامنة الكود أو تشغيل بيئة البناء السحابية.",
      });
    }
  });

  app.post("/api/cloud-build/status", async (req, res) => {
    try {
      const token = String(req.body?.token || "");
      const repoSlug = String(req.body?.repoSlug || "");
      const result = await getCloudBuildStatus({ token, repoSlug });
      return res.json(result);
    } catch (err: any) {
      return res.status(400).json({
        ok: false,
        message: err?.message || "تعذر جلب حالة البناء السحابي.",
      });
    }
  });

  app.post("/api/cloud-build/download-artifact", async (req, res) => {
    try {
      const token = String(req.body?.token || "");
      const repoSlug = String(req.body?.repoSlug || "");
      const artifactId = Number(req.body?.artifactId || 0);
      const extractSingle = req.body?.extractSingle !== false;

      if (!artifactId || Number.isNaN(artifactId)) {
        return res.status(400).json({ ok: false, message: "معرف الملف غير صالح." });
      }

      const filePayload = await downloadCloudBuildArtifactPayload({
        token,
        repoSlug,
        artifactId,
        extractSingle,
      });
      res.setHeader(
        "Content-Disposition",
        `attachment; filename*=UTF-8''${encodeURIComponent(filePayload.filename)}`
      );
      res.setHeader("Content-Type", filePayload.contentType);
      res.setHeader("Access-Control-Expose-Headers", "content-disposition");
      res.setHeader("Cache-Control", "no-store");
      return res.send(filePayload.buffer);
    } catch (err: any) {
      return res.status(400).json({
        ok: false,
        message: err?.message || "تعذر تنزيل الملف المبني من السحابة.",
      });
    }
  });

  app.post("/api/cloud-build/download-release-asset", async (req, res) => {
    try {
      const token = String(req.body?.token || "");
      const repoSlug = String(req.body?.repoSlug || "");
      const assetId = Number(req.body?.assetId || 0);
      const fallbackFilename = typeof req.body?.fallbackFilename === "string" ? req.body.fallbackFilename : undefined;

      if (!assetId || Number.isNaN(assetId)) {
        return res.status(400).json({ ok: false, message: "معرف ملف الإصدار غير صالح." });
      }

      const filePayload = await downloadCloudReleaseAssetPayload({
        token,
        repoSlug,
        assetId,
        fallbackFilename,
      });
      res.setHeader(
        "Content-Disposition",
        `attachment; filename*=UTF-8''${encodeURIComponent(filePayload.filename)}`
      );
      res.setHeader("Content-Type", filePayload.contentType);
      res.setHeader("Access-Control-Expose-Headers", "content-disposition");
      res.setHeader("Cache-Control", "no-store");
      return res.send(filePayload.buffer);
    } catch (err: any) {
      return res.status(400).json({
        ok: false,
        message: err?.message || "تعذر تنزيل ملف التثبيت من الإصدار السحابي.",
      });
    }
  });

  app.post("/api/cloud-build/enable-actions", async (req, res) => {
    try {
      const token = String(req.body?.token || "");
      const repoSlug = String(req.body?.repoSlug || "");
      const makePublic = req.body?.makePublic !== false;
      const triggerBuild = req.body?.triggerBuild !== false;

      const result = await fixAndEnableCloudRepoActions({
        token,
        repoSlug,
        makePublic,
        triggerBuild,
      });
      return res.json(result);
    } catch (err: any) {
      return res.status(400).json({
        ok: false,
        message: err?.message || "تعذر تفعيل خوادم GitHub Actions.",
      });
    }
  });

  app.post("/api/cloud-build/set-visibility", async (req, res) => {
    try {
      const token = String(req.body?.token || "");
      const repoSlug = String(req.body?.repoSlug || "");
      const isPrivate = Boolean(req.body?.isPrivate);

      const result = await setCloudRepoVisibility({
        token,
        repoSlug,
        isPrivate,
      });
      return res.json(result);
    } catch (err: any) {
      return res.status(400).json({
        ok: false,
        message: err?.message || "تعذر تغيير خصوصية المستودع.",
      });
    }
  });

  app.post("/api/cloud-build/github-ota-check", async (req, res) => {
    try {
      const token = String(req.body?.token || "");
      const repoSlug = String(req.body?.repoSlug || "");
      const result = await checkGithubOtaUpdates({ token, repoSlug });
      return res.json(result);
    } catch (err: any) {
      return res.status(400).json({
        ok: false,
        message: err?.message || "تعذر فحص التحديثات من GitHub.",
      });
    }
  });

  app.post("/api/cloud-build/cancel-run", async (req, res) => {
    try {
      const token = String(req.body?.token || "");
      const repoSlug = String(req.body?.repoSlug || "");
      const runId = Number(req.body?.runId || 0);
      const result = await cancelCloudBuildRun({ token, repoSlug, runId });
      return res.json(result);
    } catch (err: any) {
      return res.status(400).json({
        ok: false,
        message: err?.message || "تعذر إيقاف عملية البناء السحابي.",
      });
    }
  });

  app.post("/api/cloud-build/run-logs", async (req, res) => {
    try {
      const token = String(req.body?.token || "");
      const repoSlug = String(req.body?.repoSlug || "");
      const runId = Number(req.body?.runId || 0);
      const rawJobId = Number(req.body?.jobId || 0);
      const jobId = rawJobId > 0 && !Number.isNaN(rawJobId) ? rawJobId : undefined;
      const result = await getCloudBuildRunDiagnostics({ token, repoSlug, runId, jobId });
      return res.json(result);
    } catch (err: any) {
      return res.status(400).json({
        ok: false,
        message: err?.message || "تعذر قراءة سجل أخطاء البناء السحابي.",
      });
    }
  });

  const ALLOWED_CLEANUP_SCOPES = new Set<CloudBuildCleanupScope>([
    "all",
    "artifacts",
    "runs",
    "releases",
    "android_runs",
    "ios_runs",
  ]);

  app.post("/api/cloud-build/cleanup", async (req, res) => {
    try {
      const token = String(req.body?.token || "");
      const repoSlug = String(req.body?.repoSlug || "");
      const rawScope = String(req.body?.scope || "all") as CloudBuildCleanupScope;
      const scope: CloudBuildCleanupScope = ALLOWED_CLEANUP_SCOPES.has(rawScope)
        ? rawScope
        : "all";
      const result = await cleanupCloudBuildHistory({ token, repoSlug, scope });
      return res.json(result);
    } catch (err: any) {
      return res.status(400).json({
        ok: false,
        message: err?.message || "تعذر تنظيف عمليات البناء والملفات.",
      });
    }
  });

  app.post("/api/cloud-build/keystore/status", (req, res) => {
    try {
      const repoSlug = String(req.body?.repoSlug || "");
      return res.json({ ok: true, status: getAndroidKeystoreStatus(repoSlug) });
    } catch (err: any) {
      return res.status(400).json({
        ok: false,
        message: err?.message || "تعذر قراءة حالة مفتاح التوقيع.",
      });
    }
  });

  app.post("/api/cloud-build/keystore/generate", async (req, res) => {
    try {
      const commonName = typeof req.body?.commonName === "string" ? req.body.commonName : undefined;
      const orgName = typeof req.body?.orgName === "string" ? req.body.orgName : undefined;
      const alias = typeof req.body?.alias === "string" ? req.body.alias : undefined;
      const password = typeof req.body?.password === "string" ? req.body.password : undefined;
      const token = String(req.body?.token || "");
      const repoSlug = String(req.body?.repoSlug || "");

      let status = await generateAndroidKeystore({
        commonName,
        orgName,
        alias,
        password,
        repoSlug,
      });

      let syncedToGithub = false;
      let syncWarning: string | undefined;
      const effectiveSyncToken = resolveEffectiveServerCloudToken(token);
      if (effectiveSyncToken && repoSlug.includes("/")) {
        try {
          const syncRes = await syncAndroidKeystoreToGithub({ token: effectiveSyncToken, repoSlug });
          status = syncRes.status;
          syncedToGithub = true;
        } catch (syncErr: any) {
          syncWarning = syncErr?.message || "تم إنشاء المفتاح محلياً لكن تعذرت مزامنته مع GitHub تلقائياً.";
        }
      }

      return res.json({
        ok: true,
        status,
        syncedToGithub,
        message: syncedToGithub
          ? `تم إنشاء مفتاح التوقيع الرسمي (${status.alias}) وتشفيره ومزامنته مع GitHub بنجاح!`
          : syncWarning || `تم إنشاء مفتاح التوقيع الرسمي (${status.alias}) بنجاح.`,
      });
    } catch (err: any) {
      return res.status(400).json({
        ok: false,
        message: err?.message || "تعذر إنشاء مفتاح التوقيع الرسمي.",
      });
    }
  });

  app.post("/api/cloud-build/keystore/import", async (req, res) => {
    try {
      const keystoreBase64 = String(req.body?.keystoreBase64 || "");
      const alias = String(req.body?.alias || "");
      const storePassword = String(req.body?.storePassword || "");
      const keyPassword = typeof req.body?.keyPassword === "string" ? req.body.keyPassword : undefined;
      const token = String(req.body?.token || "");
      const repoSlug = String(req.body?.repoSlug || "");

      let status = await importAndroidKeystore({
        keystoreBase64,
        alias,
        storePassword,
        keyPassword,
        repoSlug,
      });

      let syncedToGithub = false;
      let syncWarning: string | undefined;
      const effectiveSyncToken = resolveEffectiveServerCloudToken(token);
      if (effectiveSyncToken && repoSlug.includes("/")) {
        try {
          const syncRes = await syncAndroidKeystoreToGithub({ token: effectiveSyncToken, repoSlug });
          status = syncRes.status;
          syncedToGithub = true;
        } catch (syncErr: any) {
          syncWarning = syncErr?.message || "تم استيراد المفتاح لكن تعذرت مزامنته مع GitHub حالياً.";
        }
      }

      return res.json({
        ok: true,
        status,
        syncedToGithub,
        message: syncedToGithub
          ? `تم استيراد مفتاح التوقيع (${status.alias}) ومزامنته مع GitHub بنجاح!`
          : syncWarning || `تم استيراد مفتاح التوقيع (${status.alias}) بنجاح.`,
      });
    } catch (err: any) {
      return res.status(400).json({
        ok: false,
        message: err?.message || "تعذر استيراد ملف التوقيع.",
      });
    }
  });

  app.post("/api/cloud-build/keystore/sync", async (req, res) => {
    try {
      const token = String(req.body?.token || "");
      const repoSlug = String(req.body?.repoSlug || "");
      const result = await syncAndroidKeystoreToGithub({ token, repoSlug });
      return res.json(result);
    } catch (err: any) {
      return res.status(400).json({
        ok: false,
        message: err?.message || "تعذر مزامنة مفتاح التوقيع إلى GitHub Secrets.",
      });
    }
  });

  app.get("/api/cloud-build/keystore/backup", (_req, res) => {
    try {
      const backup = getAndroidKeystoreBackupFile();
      const archive = Buffer.from(
        zipSync(
          {
            [backup.filename]: new Uint8Array(backup.buffer),
            "README-Keystore-Backup.txt": strToU8(backup.infoText),
          },
          { level: 6 }
        )
      );
      res.setHeader(
        "Content-Disposition",
        `attachment; filename="Andrew-Tailor-Release-Keystore-Backup.zip"`
      );
      res.setHeader("Content-Type", "application/zip");
      res.setHeader("Access-Control-Expose-Headers", "content-disposition");
      res.setHeader("Cache-Control", "no-store");
      return res.send(archive);
    } catch (err: any) {
      return res.status(400).json({
        ok: false,
        message: err?.message || "تعذر تجهيز النسخة الاحتياطية لمفتاح التوقيع.",
      });
    }
  });

  app.delete("/api/cloud-build/keystore", (_req, res) => {
    try {
      deleteStoredAndroidKeystore();
      return res.json({
        ok: true,
        status: getAndroidKeystoreStatus(),
        message: "تم حذف مفتاح التوقيع المحلي بنجاح.",
      });
    } catch (err: any) {
      return res.status(400).json({
        ok: false,
        message: err?.message || "تعذر حذف مفتاح التوقيع.",
      });
    }
  });

  // Dedicated self-contained production PWA offline shell route
  app.get(["/pwa-shell", "/offline-shell.html", "/offline.html"], (req, res) => {
    const distIndexPath = path.join(process.cwd(), "dist", "index.html");
    if (fs.existsSync(distIndexPath)) {
      res.setHeader("Content-Type", "text/html; charset=utf-8");
      res.setHeader("Cache-Control", "no-cache");
      return res.sendFile(distIndexPath);
    }
    const publicIndexPath = path.join(process.cwd(), "index.html");
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.setHeader("Cache-Control", "no-cache");
    return res.sendFile(publicIndexPath);
  });

  app.get(
    [
      "/pwa-192x192.png",
      "/pwa-512x512.png",
      "/pwa-maskable-192x192.png",
      "/pwa-maskable-512x512.png",
      "/logo.png",
      "/custom-app-icon.png",
      "/custom-app-maskable-icon.png",
      "/apple-touch-icon.png",
      "/apple-touch-icon-precomposed.png",
    ],
    (req, res) => {
      res.setHeader("Content-Type", "image/png");
      res.setHeader(
        "Cache-Control",
        req.path.includes("custom-app")
          ? "no-cache, max-age=0"
          : "public, max-age=31536000, immutable"
      );
      res.setHeader("Access-Control-Allow-Origin", "*");
      const fileName = path.basename(req.path);
      const isMaskableRequest =
        fileName.includes("maskable") || fileName.includes("apple-touch-icon");
      const candidates = [
        path.join(process.cwd(), "dist", fileName),
        path.join(process.cwd(), "public", fileName),
        ...(isMaskableRequest
          ? [
              path.join(process.cwd(), "dist", "pwa-maskable-512x512.png"),
              path.join(process.cwd(), "public", "pwa-maskable-512x512.png"),
            ]
          : []),
        path.join(process.cwd(), "dist", "pwa-512x512.png"),
        path.join(process.cwd(), "public", "pwa-512x512.png"),
        path.join(process.cwd(), "public", "pwa-192x192.png"),
      ];
      const target = candidates.find((p) => fs.existsSync(p)) || candidates[candidates.length - 1];
      res.sendFile(target);
    }
  );

  app.get(["/favicon.ico", "/icon.ico"], (_req, res) => {
    res.setHeader("Access-Control-Allow-Origin", "*");
    const icoDist = path.join(process.cwd(), "dist", "icon.ico");
    const icoPublic = path.join(process.cwd(), "public", "icon.ico");
    if (fs.existsSync(icoDist)) {
      res.setHeader("Content-Type", "image/x-icon");
      return res.sendFile(icoDist);
    }
    if (fs.existsSync(icoPublic)) {
      res.setHeader("Content-Type", "image/x-icon");
      return res.sendFile(icoPublic);
    }
    res.setHeader("Content-Type", "image/png");
    return res.sendFile(path.join(process.cwd(), "public", "pwa-192x192.png"));
  });

  // Serve public folder static files (like privacy.html, terms.html, google site verification files)
  app.use(express.static(path.join(process.cwd(), "public")));

  // Privacy Policy, Terms of Service & About Routes (Distinct public URLs for Google Verification)
  const resolveStaticPage = (fileName: string) => {
    const distFile = path.join(process.cwd(), "dist", fileName);
    const publicFile = path.join(process.cwd(), "public", fileName);
    return isProduction && fs.existsSync(distFile) ? distFile : publicFile;
  };

  const servePrivacy = (_req: express.Request, res: express.Response) => {
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.setHeader("Cache-Control", "no-cache");
    res.sendFile(resolveStaticPage("privacy.html"));
  };

  const serveTerms = (_req: express.Request, res: express.Response) => {
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.setHeader("Cache-Control", "no-cache");
    res.sendFile(resolveStaticPage("terms.html"));
  };

  const serveAbout = (_req: express.Request, res: express.Response) => {
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.setHeader("Cache-Control", "no-cache");
    res.sendFile(resolveStaticPage("about.html"));
  };

  app.get(["/privacy", "/privacy.html", "/privacy-policy"], servePrivacy);
  app.get(["/terms", "/terms.html", "/terms-of-service"], serveTerms);
  app.get(["/about", "/about.html"], serveAbout);
  app.get("/robots.txt", (_req, res) => {
    res.type("text/plain").send("User-agent: *\nAllow: /\n");
  });

  // Secure Server-side SMTP Email Sender
  app.post("/api/send-email", async (req, res) => {
    try {
      const { to, subject, body } = req.body;
      if (!to || !subject || !body) {
        return res.status(400).json({ error: "missing_fields", message: "to, subject, and body are required." });
      }

      const smtpHost = process.env.SMTP_HOST || "smtp.gmail.com";
      const smtpPort = process.env.SMTP_PORT ? parseInt(process.env.SMTP_PORT, 10) : 465;
      const smtpUser = (process.env.SMTP_USER || "").trim();
      const smtpPass = (process.env.SMTP_PASS || "").trim();
      const smtpFrom = (process.env.SMTP_FROM || smtpUser).trim();

      if (!smtpHost || !smtpUser || !smtpPass) {
        console.warn("SMTP is not configured on the server. Please set SMTP_HOST, SMTP_USER, and SMTP_PASS in the environment.");
        return res.status(503).json({ error: "smtp_not_configured", message: "SMTP parameters are not configured on the server." });
      }

      // Lazy load nodemailer to avoid overhead on simple startups
      const nodemailer = await import("nodemailer");

      const transporter = nodemailer.createTransport({
        host: smtpHost,
        port: smtpPort,
        secure: smtpPort === 465 || process.env.SMTP_SECURE === "true",
        auth: {
          user: smtpUser,
          pass: smtpPass,
        },
      });

      const mailOptions = {
        from: smtpFrom,
        to,
        subject,
        html: body,
      };

      const info = await transporter.sendMail(mailOptions);
      console.log("Email sent successfully: ", info.messageId);

      return res.json({ success: true, messageId: info.messageId });
    } catch (err: any) {
      console.error("Nodemailer send failed:", err);
      return res.status(500).json({ error: "send_failed", message: err.message });
    }
  });

  // Expose non-sensitive OAuth flow capabilities (whether server-side client secrets are configured)
  app.get("/api/oauth/capabilities", (_req, res) => {
    const hasWebSecret = Boolean(process.env.GOOGLE_OAUTH_CLIENT_SECRET && process.env.GOOGLE_OAUTH_CLIENT_SECRET.trim());
    const hasDesktopSecret = Boolean(
      (process.env.GOOGLE_DESKTOP_OAUTH_CLIENT_SECRET || process.env.GOOGLE_OAUTH_CLIENT_SECRET || "").trim()
    );
    res.json({ hasWebSecret, hasDesktopSecret, hasLoopbackSupport: true });
  });

  // Google OAuth Code Exchange & Refresh Proxy (supports client_secret and PKCE code_verifier)
  app.post("/api/oauth/exchange", async (req, res) => {
    try {
      const { code, client_id, client_secret, redirect_uri, refresh_token, grant_type, code_verifier } = req.body;
      
      const cleanClientId = typeof client_id === "string" ? client_id.trim() : "";
      if (!cleanClientId) {
        return res.status(400).json({ error: "missing_parameters", message: "client_id is required." });
      }

      const activeGrantType = typeof grant_type === "string" && grant_type.trim()
        ? grant_type.trim()
        : "authorization_code";
      if (activeGrantType !== "authorization_code" && activeGrantType !== "refresh_token") {
        return res.status(400).json({ error: "unsupported_grant_type", message: "Unsupported grant_type." });
      }

      const desktopClientIds = new Set([
        process.env.GOOGLE_DESKTOP_OAUTH_CLIENT_ID || "1024613520156-u8co9qakhv1usca7ab4n24sjo1ckvpsi.apps.googleusercontent.com",
        "1024613520156-u8co9qakhv1usca7ab4n24sjo1ckvpsi.apps.googleusercontent.com",
        "1093799974528-9fqdjinp0nm8vdkkm3at3pmetfa39176.apps.googleusercontent.com",
      ]);
      const envClientSecret = desktopClientIds.has(cleanClientId)
        ? process.env.GOOGLE_DESKTOP_OAUTH_CLIENT_SECRET || process.env.GOOGLE_OAUTH_CLIENT_SECRET
        : process.env.GOOGLE_OAUTH_CLIENT_SECRET;
      const effectiveClientSecret = (typeof client_secret === "string" && client_secret.trim()) || envClientSecret || "";

      if (activeGrantType === "refresh_token") {
        const cleanRefreshToken = typeof refresh_token === "string" ? refresh_token.trim() : "";
        if (!cleanRefreshToken) {
          return res.status(400).json({ error: "missing_parameters", message: "refresh_token is required for refresh_token flow." });
        }
        const bodyParams = new URLSearchParams({
          client_id: cleanClientId,
          grant_type: "refresh_token",
          refresh_token: cleanRefreshToken,
        });
        if (effectiveClientSecret) {
          bodyParams.append("client_secret", effectiveClientSecret);
        }

        const response = await fetch("https://oauth2.googleapis.com/token", {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: bodyParams.toString()
        });
        const data = await response.json();
        return res.status(response.status).json(data);
      }

      // Authorization code flow with self-healing redirect_uri fallbacks
      if (!code) {
        return res.status(400).json({ error: "missing_parameters", message: "code is required for authorization_code flow." });
      }

      const envExtraRedirects = (process.env.EXTRA_OAUTH_REDIRECT_URIS || "")
        .split(",")
        .map((u) => u.trim())
        .filter(Boolean);
      const reqOrigin = typeof req.headers.origin === "string" ? req.headers.origin.trim() : "";

      const redirectUrisToTry: string[] = [
        redirect_uri,
        "postmessage",
        "https://localhost",
        "https://localhost/",
        "http://localhost",
        "http://localhost/",
        "andrew://oauth2redirect",
        "andrewtailor://oauth2redirect",
        reqOrigin || undefined,
        reqOrigin ? `${reqOrigin.replace(/\/$/, "")}/` : undefined,
        process.env.APP_URL?.trim() || undefined,
        ...envExtraRedirects,
        "https://ais-pre-rasdtfi2qyoftmcxklyp4b-177952784165.europe-west3.run.app",
        "https://ais-dev-rasdtfi2qyoftmcxklyp4b-177952784165.europe-west3.run.app",
        ""
      ].filter((uri, idx, self) => uri !== undefined && self.indexOf(uri) === idx) as string[];

      let lastResponseData: any = null;
      let lastStatus = 400;
      const cleanCode = typeof code === "string" ? code.trim() : String(code);

      for (const uri of redirectUrisToTry) {
        const bodyParams = new URLSearchParams({
          client_id: cleanClientId,
          grant_type: "authorization_code",
          code: cleanCode,
        });
        if (uri) {
          bodyParams.append("redirect_uri", uri);
        }
        if (effectiveClientSecret) {
          bodyParams.append("client_secret", effectiveClientSecret);
        }
        if (code_verifier && String(code_verifier).trim()) {
          bodyParams.append("code_verifier", String(code_verifier).trim());
        }

        const response = await fetch("https://oauth2.googleapis.com/token", {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: bodyParams.toString()
        });

        const data = await response.json();
        lastResponseData = data;
        lastStatus = response.status;

        if (response.ok && data && data.access_token) {
          return res.status(200).json(data);
        }

        // If the error is NOT redirect_uri_mismatch (e.g. invalid_grant because code is already used), break early
        if (data && data.error && data.error !== "redirect_uri_mismatch") {
          break;
        }
      }

      return res.status(lastStatus).json(lastResponseData || { error: "exchange_failed" });
    } catch (error: any) {
      console.error("OAuth Proxy Error:", error);
      res.status(500).json({ error: "internal_server_error", message: error.message });
    }
  });

  // Serve pre-built production assets directly with caching headers for PWA precaching & offline use
  const distAssetsDir = path.join(distPath, "assets");
  if (fs.existsSync(distAssetsDir)) {
    app.use("/assets", express.static(distAssetsDir, {
      maxAge: "1y",
      immutable: true,
      index: false,
    }));
  }

  // Vite middleware for development or fallback if dist/index.html is missing
  if (!isProduction || !fs.existsSync(distIndexPath)) {
    app.use((req, res, next) => {
      if (
        req.method === "GET" &&
        /\.(?:png|ico|webp|webmanifest)$/i.test(req.path) &&
        !req.path.startsWith("/assets/")
      ) {
        if (/\.(?:png)$/i.test(req.path)) {
          res.setHeader("Content-Type", "image/png");
          return res.sendFile(path.join(process.cwd(), "public", "pwa-192x192.png"));
        }
        return res.status(404).end();
      }
      next();
    });
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true, host: true, allowedHosts: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(distPath));
    // Support Express v5 index routing (never serve index.html for missing JS/CSS/media assets)
    app.use((req, res, next) => {
      if (req.method === 'GET' && !req.path.startsWith('/api')) {
        if (
          req.path.startsWith('/assets/') ||
          /\.(?:js|mjs|css|map|png|jpg|jpeg|gif|svg|ico|webp|woff2?|ttf|json|webmanifest)$/i.test(req.path)
        ) {
          return res.status(404).end();
        }
        res.sendFile(distIndexPath);
      } else {
        next();
      }
    });
  }

  startWebPushScheduler();

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
