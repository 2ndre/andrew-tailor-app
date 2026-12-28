import fs from "fs";
import os from "os";
import path from "path";
import crypto from "crypto";
import { execFile } from "child_process";
import { promisify } from "util";
import { zipSync, unzipSync, strToU8 } from "fflate";
import {
  bumpAllPlatformVersions,
  compareSemverNumbers,
  extractSemverFromTag,
  getMultiPlatformVersions,
  syncMultiPlatformVersionIfNewer,
  type MultiPlatformVersionSnapshot,
  type VersionBumpKind,
} from "./versionManager.ts";
import {
  type AndroidKeystorePublicStatus,
  ensureAndSyncAndroidKeystoreToGithub,
  getAndroidKeystoreStatus,
} from "./androidKeystore.ts";

const execFileAsync = promisify(execFile);

export type BuildTargetId =
  | "web"
  | "android_sync"
  | "android_apk"
  | "windows_exe"
  | "ios_sync";

export type DownloadPackageTargetId =
  | "web_zip"
  | "windows_zip"
  | "android_zip"
  | "ios_zip"
  | "android_apk"
  | "windows_exe"
  | "full_source_zip";

export type CloudBuildPlatformTarget =
  | "android"
  | "windows"
  | "ios"
  | "all"
  | "sync_only";

export interface CloudBuildStepInfo {
  name: string;
  status: string;
  conclusion: string | null;
  number: number;
}

export interface CloudBuildRunJobSummary {
  id: number;
  name: string;
  status: string;
  conclusion: string | null;
  failedStepName: string | null;
  platformKind: "android" | "windows" | "ios" | "publish" | "other";
  startedAt?: string;
  completedAt?: string;
  steps?: CloudBuildStepInfo[];
}

export interface CloudBuildRunInfo {
  id: number;
  name: string;
  workflowPath: string;
  status: string;
  conclusion: string | null;
  createdAt: string;
  updatedAt: string;
  htmlUrl: string;
  steps?: CloudBuildStepInfo[];
  jobs?: CloudBuildRunJobSummary[];
}

export interface CloudBuildArtifactInfo {
  id: number;
  name: string;
  sizeInBytes: number;
  createdAt: string;
  expiresAt: string;
  workflowRunId: number | null;
  expired: boolean;
  platformKind: "android" | "windows" | "ios" | "ota" | "other";
}

export interface CloudReleaseAssetInfo {
  id: number;
  name: string;
  sizeInBytes: number;
  createdAt: string;
  tagName: string;
  browserDownloadUrl: string;
  apiUrl: string;
  platformKind: "android" | "windows" | "ios" | "ota" | "other";
}

export interface CloudBuildStatusResponse {
  ok: boolean;
  repoSlug: string;
  repoUrl: string;
  actionsUrl?: string;
  releasesUrl?: string;
  isPrivate: boolean;
  actionsEnabled?: boolean;
  actionsMayBeDisabled?: boolean;
  accountFlagged?: boolean;
  accountFlaggedReason?: string;
  rateLimitLimit?: number | null;
  publicProfile404?: boolean;
  defaultBranch: string;
  runs: CloudBuildRunInfo[];
  artifacts: CloudBuildArtifactInfo[];
  releaseAssets?: CloudReleaseAssetInfo[];
  rateLimited?: boolean;
  rateLimitMessage?: string;
}

export interface CloudSyncAndTriggerResponse {
  ok: boolean;
  repoSlug: string;
  repoUrl: string;
  createdRepo: boolean;
  uploadedFiles: number;
  skippedUnchanged: number;
  totalFiles: number;
  commitSha: string;
  dispatchedWorkflow: string | null;
  actionsUrl: string;
  message: string;
  versionSnapshot?: MultiPlatformVersionSnapshot;
}

export interface OtaUpdateMeta {
  schemaVersion: 1;
  appVersion: string;
  buildId: string;
  publishedAt: string;
  releaseNotes: string;
  filesCount: number;
  rawBytes: number;
  packageSizeBytes: number;
  checksum: string;
  includesWasm: boolean;
  targetPlatforms: Array<"web" | "windows" | "android" | "ios">;
}

export interface BuildEnvironmentInfo {
  platform: string;
  arch: string;
  nodeVersion: string;
  appVersion: string;
  distReady: boolean;
  distFileCount: number;
  distBuiltAt: string | null;
  distCoreBytes: number;
  hasElectronBuilder: boolean;
  hasJava: boolean;
  javaVersion: string | null;
  hasAndroidSdk: boolean;
  androidSdkPath: string | null;
  hasGradleWrapper: boolean;
  hasWine: boolean;
  hasXcode: boolean;
  hasIosDir: boolean;
  hasServerCloudToken: boolean;
  serverTokenMasked?: string;
  serverGithubUsername?: string;
  serverDefaultRepoSlug?: string;
  activeBuildTarget: string | null;
  versionSnapshot?: MultiPlatformVersionSnapshot;
  androidKeystore?: AndroidKeystorePublicStatus;
  artifacts: {
    androidApkPath: string | null;
    androidApkSize: number | null;
    windowsExeName: string | null;
    windowsExeSize: number | null;
  };
}

export interface GithubOtaCheckResponse {
  ok: boolean;
  repoSlug: string;
  repoUrl: string;
  releasesUrl: string;
  isPrivate: boolean;
  latestVersion: string;
  tagName: string;
  publishedAt: string;
  releaseNotes: string;
  remoteMeta: OtaUpdateMeta | null;
  otaReleaseAsset: CloudReleaseAssetInfo | null;
  otaArtifact: CloudBuildArtifactInfo | null;
  apkAsset: CloudReleaseAssetInfo | null;
  exeAsset: CloudReleaseAssetInfo | null;
  ipaAsset: CloudReleaseAssetInfo | null;
  apkArtifact: CloudBuildArtifactInfo | null;
  exeArtifact: CloudBuildArtifactInfo | null;
  ipaArtifact: CloudBuildArtifactInfo | null;
  rateLimited?: boolean;
  message: string;
}

export interface BuildRunResult {
  success: boolean;
  target: BuildTargetId;
  durationMs: number;
  logs: string;
  code?: string;
  missingTools?: string[];
  messageAr: string;
  artifactUrl?: string;
  versionSnapshot?: MultiPlatformVersionSnapshot;
}

let activeBuildTarget: BuildTargetId | null = null;

function readPackageVersion(cwd: string): string {
  try {
    const pkgRaw = fs.readFileSync(path.join(cwd, "package.json"), "utf8");
    const pkg = JSON.parse(pkgRaw);
    if (typeof pkg?.version === "string" && pkg.version.trim()) {
      return pkg.version.trim();
    }
  } catch {}
  return getMultiPlatformVersions(cwd).version;
}

async function probeCommand(
  cmd: string,
  args: string[],
  timeoutMs = 3500
): Promise<{ ok: boolean; output: string }> {
  try {
    const { stdout, stderr } = await execFileAsync(cmd, args, {
      timeout: timeoutMs,
      windowsHide: true,
    });
    return {
      ok: true,
      output: `${stdout || ""}\n${stderr || ""}`.trim(),
    };
  } catch (err: any) {
    if (err && typeof err.stderr === "string" && err.stderr.includes("version")) {
      return { ok: true, output: err.stderr.trim() };
    }
    return { ok: false, output: "" };
  }
}

function detectAndroidSdkPath(cwd: string): string | null {
  const candidates = [
    process.env.ANDROID_HOME,
    process.env.ANDROID_SDK_ROOT,
    process.env.HOME ? path.join(process.env.HOME, "Android", "Sdk") : "",
    process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, "Android", "Sdk") : "",
    "/opt/android-sdk",
    "/usr/lib/android-sdk",
  ].filter(Boolean) as string[];

  try {
    const localPropsPath = path.join(cwd, "android", "local.properties");
    if (fs.existsSync(localPropsPath)) {
      const content = fs.readFileSync(localPropsPath, "utf8");
      const match = content.match(/^sdk\.dir=(.+)$/m);
      if (match?.[1]) {
        candidates.unshift(match[1].trim().replace(/\\\\/g, "\\"));
      }
    }
  } catch {}

  for (const dir of candidates) {
    if (dir && fs.existsSync(dir)) {
      return dir;
    }
  }
  return null;
}

function isUnusedAistudioAttachment(relPosixPath: string): boolean {
  const norm = relPosixPath.replace(/\\/g, "/");
  if (!norm.startsWith("assets/aistudio/") && !norm.startsWith("public/assets/aistudio/")) {
    return false;
  }
  // Only preserve the active Studio backdrop asset referenced by galleryStudioService.ts
  return !norm.endsWith("/1024__55_cc0518bd.png");
}

function walkFiles(
  rootDir: string,
  currentDir = rootDir,
  filter?: (relPosix: string, fullPath: string) => boolean
): Array<{ relPath: string; fullPath: string; size: number; mtimeMs: number }> {
  const results: Array<{ relPath: string; fullPath: string; size: number; mtimeMs: number }> = [];
  if (!fs.existsSync(currentDir)) return results;

  const entries = fs.readdirSync(currentDir, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = path.join(currentDir, entry.name);
    const relPath = path.relative(rootDir, fullPath).replace(/\\/g, "/");
    if (entry.isDirectory()) {
      results.push(...walkFiles(rootDir, fullPath, filter));
    } else if (entry.isFile()) {
      if (filter && !filter(relPath, fullPath)) continue;
      try {
        const stat = fs.statSync(fullPath);
        results.push({
          relPath,
          fullPath,
          size: stat.size,
          mtimeMs: stat.mtimeMs,
        });
      } catch {}
    }
  }
  return results;
}

function findCompiledArtifacts(cwd: string): BuildEnvironmentInfo["artifacts"] {
  let androidApkPath: string | null = null;
  let androidApkSize: number | null = null;

  const apkCandidates = [
    path.join(cwd, "android", "app", "build", "outputs", "apk", "release", "app-release.apk"),
    path.join(cwd, "android", "app", "build", "outputs", "apk", "debug", "app-debug.apk"),
  ];
  for (const candidate of apkCandidates) {
    if (fs.existsSync(candidate)) {
      try {
        const st = fs.statSync(candidate);
        androidApkPath = path.relative(cwd, candidate).replace(/\\/g, "/");
        androidApkSize = st.size;
        break;
      } catch {}
    }
  }

  let windowsExeName: string | null = null;
  let windowsExeSize: number | null = null;
  const distExeDir = path.join(cwd, "dist_exe");
  if (fs.existsSync(distExeDir)) {
    try {
      const files = fs
        .readdirSync(distExeDir)
        .filter((f) => f.toLowerCase().endsWith(".exe"))
        .sort((a, b) => {
          const sa = fs.statSync(path.join(distExeDir, a)).mtimeMs;
          const sb = fs.statSync(path.join(distExeDir, b)).mtimeMs;
          return sb - sa;
        });
      if (files[0]) {
        windowsExeName = files[0];
        windowsExeSize = fs.statSync(path.join(distExeDir, files[0])).size;
      }
    } catch {}
  }

  return {
    androidApkPath,
    androidApkSize,
    windowsExeName,
    windowsExeSize,
  };
}

export async function getBuildEnvironment(
  cwd: string = process.cwd()
): Promise<BuildEnvironmentInfo> {
  const distDir = path.join(cwd, "dist");
  const distIndex = path.join(distDir, "index.html");
  const distReady = fs.existsSync(distIndex);

  let distBuiltAt: string | null = null;
  let distFileCount = 0;
  let distCoreBytes = 0;

  if (distReady) {
    try {
      distBuiltAt = fs.statSync(distIndex).mtime.toISOString();
      const files = walkFiles(distDir, distDir, (rel) => {
        if (rel.endsWith(".map")) return false;
        if (isUnusedAistudioAttachment(rel)) return false;
        return true;
      });
      distFileCount = files.length;
      distCoreBytes = files.reduce((acc, f) => acc + f.size, 0);
    } catch {}
  }

  const [javaProbe, wineProbe, xcodeProbe] = await Promise.all([
    probeCommand("java", ["-version"]),
    process.platform === "win32"
      ? Promise.resolve({ ok: true, output: "native-win32" })
      : probeCommand("wine", ["--version"]),
    process.platform === "darwin"
      ? probeCommand("xcodebuild", ["-version"])
      : Promise.resolve({ ok: false, output: "" }),
  ]);

  const androidSdkPath = detectAndroidSdkPath(cwd);
  const gradlewFile = path.join(
    cwd,
    "android",
    process.platform === "win32" ? "gradlew.bat" : "gradlew"
  );
  const electronBuilderBin = path.join(
    cwd,
    "node_modules",
    ".bin",
    process.platform === "win32" ? "electron-builder.cmd" : "electron-builder"
  );

  const versionSnapshot = getMultiPlatformVersions(cwd);

  const rawServerToken = (
    process.env.GITHUB_CLOUD_BUILD_TOKEN ||
    process.env.CLOUD_BUILD_GITHUB_TOKEN ||
    ""
  ).trim();
  const serverTokenMasked = rawServerToken
    ? rawServerToken.length > 12
      ? `${rawServerToken.slice(0, 8)}••••••••••${rawServerToken.slice(-5)}`
      : `${rawServerToken.slice(0, 4)}••••`
    : undefined;
  const cachedIdentity = rawServerToken ? await resolveCachedServerIdentity(rawServerToken) : null;

  return {
    platform: process.platform,
    arch: process.arch,
    nodeVersion: process.version,
    appVersion: versionSnapshot.version || readPackageVersion(cwd),
    distReady,
    distFileCount,
    distBuiltAt,
    distCoreBytes,
    hasElectronBuilder: fs.existsSync(electronBuilderBin),
    hasJava: javaProbe.ok,
    javaVersion: javaProbe.ok ? javaProbe.output.split(/\r?\n/)[0] || "Java Installed" : null,
    hasAndroidSdk: Boolean(androidSdkPath),
    androidSdkPath,
    hasGradleWrapper: fs.existsSync(gradlewFile),
    hasWine: wineProbe.ok,
    hasXcode: xcodeProbe.ok,
    hasIosDir: fs.existsSync(path.join(cwd, "ios")),
    hasServerCloudToken: Boolean(rawServerToken),
    serverTokenMasked,
    serverGithubUsername: cachedIdentity?.username,
    serverDefaultRepoSlug: cachedIdentity?.defaultRepoSlug,
    activeBuildTarget,
    versionSnapshot,
    androidKeystore: getAndroidKeystoreStatus(cachedIdentity?.defaultRepoSlug),
    artifacts: findCompiledArtifacts(cwd),
  };
}

function runProcess(
  cmd: string,
  args: string[],
  cwd: string,
  timeoutMs = 240000,
  extraEnv?: Record<string, string>
): Promise<{ code: number; output: string }> {
  return new Promise((resolve) => {
    const useShell = process.platform === "win32" && /\.(cmd|bat)$/i.test(cmd);
    const child = execFile(
      cmd,
      args,
      {
        cwd,
        timeout: timeoutMs,
        maxBuffer: 10 * 1024 * 1024,
        windowsHide: true,
        shell: useShell,
        env: {
          ...process.env,
          CI: "true",
          FORCE_COLOR: "0",
          ...(extraEnv || {}),
        },
      },
      (error, stdout, stderr) => {
        const combined = [stdout, stderr].filter(Boolean).join("\n").trim();
        if (!error) {
          resolve({ code: 0, output: combined });
        } else {
          const exitCode = typeof (error as any).code === "number" ? (error as any).code : 1;
          resolve({
            code: exitCode,
            output: [combined, error.message].filter(Boolean).join("\n").trim(),
          });
        }
      }
    );
    child.on("error", (err) => {
      resolve({ code: 1, output: err.message });
    });
  });
}

function resolveBin(cwd: string, name: string): string {
  const isWin = process.platform === "win32";
  const candidate = path.join(cwd, "node_modules", ".bin", isWin ? `${name}.cmd` : name);
  if (fs.existsSync(candidate)) return candidate;
  return isWin ? `${name}.cmd` : name;
}

export async function runAllowlistedBuild(
  target: BuildTargetId,
  cwd: string = process.cwd(),
  options: { bumpVersion?: boolean; bumpType?: VersionBumpKind } = {}
): Promise<BuildRunResult> {
  if (activeBuildTarget) {
    return {
      success: false,
      target,
      durationMs: 0,
      logs: "",
      code: "build_busy",
      messageAr: `يوجد حالياً بناء قيد التشغيل (${activeBuildTarget}). يرجى الانتظار حتى يكتمل.`,
    };
  }

  activeBuildTarget = target;
  const startedAt = Date.now();
  const logs: string[] = [];

  try {
    const env = await getBuildEnvironment(cwd);
    const npmCmd = process.platform === "win32" ? "npm.cmd" : "npm";
    const npxCmd = process.platform === "win32" ? "npx.cmd" : "npx";
    let bumpedSnapshot: MultiPlatformVersionSnapshot | undefined = undefined;

    const performVersionBump = () => {
      if (bumpedSnapshot) return bumpedSnapshot;
      bumpedSnapshot = bumpAllPlatformVersions({
        bumpType: options.bumpType || "patch",
        cwd,
      });
      logs.push(
        `>> Upgraded version across all platforms: v${bumpedSnapshot.previousVersion} -> v${bumpedSnapshot.version} (Build #${bumpedSnapshot.buildCode}, SW v${bumpedSnapshot.swCacheVersion})`
      );
      return bumpedSnapshot;
    };

    const buildWebCore = async (): Promise<boolean> => {
      logs.push(">> Building production web bundle (vite build)...");
      const viteRes = await runProcess(resolveBin(cwd, "vite"), ["build"], cwd, 180000);
      if (viteRes.output) logs.push(viteRes.output);
      if (viteRes.code !== 0) return false;
      return fs.existsSync(path.join(cwd, "dist", "index.html"));
    };

    if (target === "web") {
      if (options.bumpVersion !== false) {
        performVersionBump();
      }
      const ok = await buildWebCore();
      if (ok) {
        if (fs.existsSync(path.join(cwd, "android"))) {
          const capAndroid = await runProcess(npxCmd, ["cap", "copy", "android"], cwd, 60000);
          if (capAndroid.output) logs.push(capAndroid.output);
        }
        if (fs.existsSync(path.join(cwd, "ios"))) {
          const capIos = await runProcess(npxCmd, ["cap", "copy", "ios"], cwd, 60000);
          if (capIos.output) logs.push(capIos.output);
        }
      }
      const durationMs = Date.now() - startedAt;
      const latestSnap = bumpedSnapshot || getMultiPlatformVersions(cwd);
      return {
        success: ok,
        target,
        durationMs,
        logs: logs.join("\n"),
        versionSnapshot: latestSnap,
        messageAr: ok
          ? `تم بناء نسخة الويب والـ PWA بنجاح وترقية الإصدار إلى v${latestSnap.version} ومزامنته لجميع البيئات.`
          : "تعذر بناء نسخة الويب. راجع سجل البناء.",
        artifactUrl: ok ? "/api/build/download/web_zip" : undefined,
      };
    }

    if (target === "android_sync") {
      if (options.bumpVersion === true) {
        performVersionBump();
      }
      const built = await buildWebCore();
      if (!built) {
        return {
          success: false,
          target,
          durationMs: Date.now() - startedAt,
          logs: logs.join("\n"),
          messageAr: "فشل بناء ملفات الويب قبل المزامنة مع أندرويد.",
        };
      }
      logs.push(">> Syncing built bundle into Android Capacitor project (npx cap copy android)...");
      const capRes = await runProcess(npxCmd, ["cap", "copy", "android"], cwd, 120000);
      if (capRes.output) logs.push(capRes.output);
      const ok = capRes.code === 0;
      return {
        success: ok,
        target,
        durationMs: Date.now() - startedAt,
        logs: logs.join("\n"),
        versionSnapshot: bumpedSnapshot || getMultiPlatformVersions(cwd),
        messageAr: ok
          ? "تم تحديث ملفات مشروع الأندرويد (android/app/src/main/assets/public) بنجاح."
          : "تعذر مزامنة ملفات أندرويد.",
        artifactUrl: ok ? "/api/build/download/android_zip" : undefined,
      };
    }

    if (target === "android_apk") {
      const missingTools: string[] = [];
      if (!env.hasJava) missingTools.push("Java JDK 17+");
      if (!env.hasAndroidSdk) missingTools.push("Android SDK (ANDROID_HOME)");
      if (!env.hasGradleWrapper) missingTools.push("Gradle Wrapper");

      if (missingTools.length > 0) {
        const built = await buildWebCore();
        if (!built) {
          logs.push(">> Warning: fresh web build failed; attempting copy with existing dist/ assets.");
        }
        const capRes = await runProcess(npxCmd, ["cap", "copy", "android"], cwd, 120000);
        if (capRes.output) logs.push(capRes.output);
        return {
          success: false,
          target,
          durationMs: Date.now() - startedAt,
          logs: logs.join("\n"),
          code: "missing_android_toolchain",
          missingTools,
          messageAr:
            "تم تحديث ملفات أندرويد المبدئية، لكن خادم التشغيل الحالي لا يحتوي على أدوات تجميع APK محلياً. لإخراج ملف .apk فعلي من هاتفك بدون حاسوب، فعّل رمز السحابة ثم اضغط «تحويل وبناء APK الآن».",
          artifactUrl: "/api/build/download/android_zip",
        };
      }

      if (options.bumpVersion !== false) {
        performVersionBump();
      }
      const built = await buildWebCore();
      if (!built) {
        return {
          success: false,
          target,
          durationMs: Date.now() - startedAt,
          logs: logs.join("\n"),
          messageAr: "فشل بناء ملفات الويب لمشروع أندرويد.",
        };
      }
      const capRes = await runProcess(npxCmd, ["cap", "copy", "android"], cwd, 120000);
      if (capRes.output) logs.push(capRes.output);

      const androidDir = path.join(cwd, "android");
      const localPropsPath = path.join(androidDir, "local.properties");
      try {
        if (fs.existsSync(localPropsPath)) {
          const rawProps = fs.readFileSync(localPropsPath, "utf8");
          const m = rawProps.match(/^sdk\.dir=(.+)$/m);
          const declaredSdk = m?.[1]?.trim().replace(/\\\\/g, "\\").replace(/\\:/g, ":");
          if (!declaredSdk || !fs.existsSync(declaredSdk)) {
            if (env.androidSdkPath && fs.existsSync(env.androidSdkPath)) {
              const escapedSdk = env.androidSdkPath.replace(/\\/g, "\\\\").replace(/^([A-Za-z]):/, "$1\\:");
              fs.writeFileSync(localPropsPath, `sdk.dir=${escapedSdk}\n`, "utf8");
            } else {
              fs.unlinkSync(localPropsPath);
            }
          }
        }
      } catch {}

      const gradlew = process.platform === "win32" ? "gradlew.bat" : "./gradlew";
      if (process.platform !== "win32") {
        try {
          fs.chmodSync(path.join(androidDir, "gradlew"), 0o755);
        } catch {}
      }
      logs.push(">> Compiling Android APK (gradlew assembleDebug --no-daemon --stacktrace)...");
      const gradleRes = await runProcess(
        gradlew,
        ["assembleDebug", "--no-daemon", "--stacktrace"],
        androidDir,
        300000
      );
      if (gradleRes.output) logs.push(gradleRes.output);
      const ok = gradleRes.code === 0;
      const latestSnap = bumpedSnapshot || getMultiPlatformVersions(cwd);
      return {
        success: ok,
        target,
        durationMs: Date.now() - startedAt,
        logs: logs.join("\n"),
        versionSnapshot: latestSnap,
        messageAr: ok
          ? `تم تجميع ملف Android APK (v${latestSnap.version}) بنجاح وأصبح جاهزاً للتنزيل والتثبيت!`
          : "تعذر تجميع ملف APK عبر Gradle. راجع السجل أدناه.",
        artifactUrl: ok ? "/api/build/download/android_apk" : undefined,
      };
    }

    if (target === "windows_exe") {
      if (process.platform !== "win32" && !env.hasWine) {
        if (!env.distReady) {
          await buildWebCore();
        }
        return {
          success: false,
          target,
          durationMs: Date.now() - startedAt,
          logs: logs.join("\n"),
          code: "missing_windows_wine",
          missingTools: ["بيئة ويندوز السحابية (Windows Cloud Runner)"],
          messageAr:
            "خادم التشغيل الحالي يعمل على لينكس ولا يجمع ملفات .exe محلياً. لإخراج برنامج التثبيت EXE الفعلي من هاتفك بدون حاسوب، فعّل رمز السحابة ثم اضغط «تحويل وبناء EXE الآن».",
          artifactUrl: "/api/build/download/windows_zip",
        };
      }
      if (options.bumpVersion !== false) {
        performVersionBump();
      }
      const built = await buildWebCore();
      if (!built) {
        return {
          success: false,
          target,
          durationMs: Date.now() - startedAt,
          logs: logs.join("\n"),
          messageAr: "فشل بناء واجهة التطبيق لبرنامج ويندوز.",
        };
      }
      logs.push(">> Packaging Windows Installer (electron-builder --win nsis portable --publish never)...");
      const ebRes = await runProcess(
        resolveBin(cwd, "electron-builder"),
        ["--win", "nsis", "portable", "--publish", "never"],
        cwd,
        300000,
        { CSC_IDENTITY_AUTO_DISCOVERY: "false" }
      );
      if (ebRes.output) logs.push(ebRes.output);
      const ok = ebRes.code === 0;
      const latestSnap = bumpedSnapshot || getMultiPlatformVersions(cwd);
      return {
        success: ok,
        target,
        durationMs: Date.now() - startedAt,
        logs: logs.join("\n"),
        versionSnapshot: latestSnap,
        messageAr: ok
          ? `تم بناء برنامج الكمبيوتر Windows EXE (v${latestSnap.version}) بنجاح داخل مجلد dist_exe!`
          : "فشل تغليف برنامج ويندوز. راجع سجل البناء.",
        artifactUrl: ok ? "/api/build/download/windows_exe" : "/api/build/download/windows_zip",
      };
    }

    if (target === "ios_sync") {
      if (options.bumpVersion === true && env.hasXcode) {
        performVersionBump();
      }
      const built = env.distReady && !bumpedSnapshot ? true : await buildWebCore();
      if (!built) {
        return {
          success: false,
          target,
          durationMs: Date.now() - startedAt,
          logs: logs.join("\n"),
          messageAr: "فشل بناء ملفات الويب لمشروع الآيفون.",
        };
      }
      if (!fs.existsSync(path.join(cwd, "ios"))) {
        logs.push(">> Adding Capacitor iOS native wrapper (npx cap add ios)...");
        const addRes = await runProcess(npxCmd, ["cap", "add", "ios"], cwd, 120000);
        if (addRes.output) logs.push(addRes.output);
      }
      if (fs.existsSync(path.join(cwd, "ios"))) {
        logs.push(">> Copying dist assets to iOS project (npx cap copy ios)...");
        const copyRes = await runProcess(npxCmd, ["cap", "copy", "ios"], cwd, 120000);
        if (copyRes.output) logs.push(copyRes.output);
      }
      return {
        success: env.hasXcode,
        target,
        durationMs: Date.now() - startedAt,
        logs: logs.join("\n"),
        versionSnapshot: bumpedSnapshot || getMultiPlatformVersions(cwd),
        code: env.hasXcode ? undefined : "ios_requires_macos_xcode",
        missingTools: env.hasXcode ? undefined : ["بيئة macOS السحابية لتجميع ملف .ipa"],
        messageAr: env.hasXcode
          ? "تم تجهيز وتحديث مشروع الآيفون بنجاح لنظام Xcode."
          : "تمت مزامنة ملفات iOS المبدئية، لكن استخراج ملف IPA الفعلي يتطلب تشغيل التحويل على خادم macOS السحابي عبر رمز السحابة أعلاه.",
        artifactUrl: "/api/build/download/ios_zip",
      };
    }

    return {
      success: false,
      target,
      durationMs: Date.now() - startedAt,
      logs: "",
      messageAr: "هدف بناء غير معروف.",
    };
  } finally {
    activeBuildTarget = null;
  }
}

export async function buildOtaBundlePayload(
  options: {
    rebuild?: boolean;
    bumpVersion?: boolean;
    bumpType?: VersionBumpKind;
    includeWasm?: boolean;
    releaseNotes?: string;
    cwd?: string;
  } = {}
): Promise<{
  meta: OtaUpdateMeta;
  zipBase64: string;
  versionSnapshot: MultiPlatformVersionSnapshot;
}> {
  const cwd = options.cwd || process.cwd();
  const distDir = path.join(cwd, "dist");
  const distIndex = path.join(distDir, "index.html");
  let versionSnapshot = getMultiPlatformVersions(cwd);

  if (options.rebuild || !fs.existsSync(distIndex)) {
    const buildRes = await runAllowlistedBuild("web", cwd, {
      bumpVersion: options.bumpVersion !== false,
      bumpType: options.bumpType || "patch",
    });
    if (buildRes.versionSnapshot) {
      versionSnapshot = buildRes.versionSnapshot;
    }
    if (!buildRes.success && !fs.existsSync(distIndex)) {
      throw new Error(buildRes.messageAr || "فشل بناء الحزمة الحالية.");
    }
  } else if (options.bumpVersion === true) {
    versionSnapshot = bumpAllPlatformVersions({
      bumpType: options.bumpType || "patch",
      cwd,
    });
  }

  const includeWasm = Boolean(options.includeWasm);
  const files = walkFiles(distDir, distDir, (rel) => {
    if (rel.endsWith(".map")) return false;
    if (isUnusedAistudioAttachment(rel)) return false;
    if (!includeWasm && rel.toLowerCase().endsWith(".wasm")) return false;
    return true;
  });

  if (files.length === 0 || !files.some((f) => f.relPath === "index.html")) {
    throw new Error("مجلد dist/ غير مكتمل ولا يحتوي على index.html.");
  }

  const zipInput: Record<string, Uint8Array> = {};
  let rawBytes = 0;

  for (const file of files) {
    const buf = fs.readFileSync(file.fullPath);
    zipInput[file.relPath] = new Uint8Array(buf);
    rawBytes += buf.byteLength;
  }

  const publishedAt = new Date().toISOString();
  const appVersion = versionSnapshot.version || readPackageVersion(cwd);
  const compressed = zipSync(zipInput, { level: 6 });
  const checksum = crypto
    .createHash("sha256")
    .update(compressed)
    .digest("hex")
    .slice(0, 16);

  const compactStamp = publishedAt
    .replace(/[-:T.Z]/g, "")
    .slice(0, 14);
  const buildId = `${appVersion}+${compactStamp}.${checksum.slice(0, 6)}`;

  const meta: OtaUpdateMeta = {
    schemaVersion: 1,
    appVersion,
    buildId,
    publishedAt,
    releaseNotes:
      (options.releaseNotes && options.releaseNotes.trim()) ||
      "تحديث تحسينات وأكواد جديدة للتطبيق",
    filesCount: files.length,
    rawBytes,
    packageSizeBytes: compressed.byteLength,
    checksum,
    includesWasm: includeWasm,
    targetPlatforms: ["web", "windows", "android", "ios"],
  };

  // Embed manifest copy inside the ZIP itself for self-verification
  const finalZipInput: Record<string, Uint8Array> = {
    ...zipInput,
    "andrew-ota-meta.json": strToU8(JSON.stringify(meta, null, 2)),
  };
  const finalZip = zipSync(finalZipInput, { level: 6 });
  meta.packageSizeBytes = finalZip.byteLength;

  return {
    meta,
    zipBase64: Buffer.from(finalZip).toString("base64"),
    versionSnapshot,
  };
}

function addCleanDistToZip(
  zipMap: Record<string, Uint8Array>,
  cwd: string,
  prefix = ""
) {
  const distDir = path.join(cwd, "dist");
  const files = walkFiles(distDir, distDir, (rel) => {
    if (rel.endsWith(".map")) return false;
    if (isUnusedAistudioAttachment(rel)) return false;
    return true;
  });
  for (const f of files) {
    const targetPath = prefix ? `${prefix}/${f.relPath}` : f.relPath;
    zipMap[targetPath] = new Uint8Array(fs.readFileSync(f.fullPath));
  }
}

export async function createPlatformDownloadArtifact(
  target: DownloadPackageTargetId,
  cwd: string = process.cwd()
): Promise<
  | { kind: "file"; filePath: string; filename: string; contentType: string }
  | { kind: "buffer"; buffer: Buffer; filename: string; contentType: string }
> {
  const env = await getBuildEnvironment(cwd);

  if (target === "android_apk") {
    if (!env.artifacts.androidApkPath) {
      throw new Error("لم يتم بناء ملف Android APK بعد على هذا الجهاز.");
    }
    const full = path.join(cwd, env.artifacts.androidApkPath);
    return {
      kind: "file",
      filePath: full,
      filename: `Andrew-Tailor-v${env.appVersion}.apk`,
      contentType: "application/vnd.android.package-archive",
    };
  }

  if (target === "windows_exe") {
    if (!env.artifacts.windowsExeName) {
      throw new Error("لم يتم بناء ملف Windows EXE بعد داخل مجلد dist_exe.");
    }
    const full = path.join(cwd, "dist_exe", env.artifacts.windowsExeName);
    return {
      kind: "file",
      filePath: full,
      filename: env.artifacts.windowsExeName,
      contentType: "application/vnd.microsoft.portable-executable",
    };
  }

  const zipMap: Record<string, Uint8Array> = {};

  if (target === "full_source_zip") {
    const srcFiles = collectCleanProjectSourceFiles(cwd);
    for (const f of srcFiles) {
      zipMap[f.relPath] = new Uint8Array(fs.readFileSync(f.fullPath));
    }
    return {
      kind: "buffer",
      buffer: Buffer.from(zipSync(zipMap, { level: 6 })),
      filename: `Andrew-Tailor-Full-Source-v${env.appVersion}.zip`,
      contentType: "application/zip",
    };
  }

  // Ensure web build exists before packaging any compiled ZIP
  if (!env.distReady) {
    const res = await runAllowlistedBuild("web", cwd);
    if (!res.success && !fs.existsSync(path.join(cwd, "dist", "index.html"))) {
      throw new Error(res.messageAr);
    }
  }

  if (target === "web_zip") {
    addCleanDistToZip(zipMap, cwd);
    const firebaseJsonPath = path.join(cwd, "firebase.json");
    if (fs.existsSync(firebaseJsonPath)) {
      zipMap["firebase.json"] = new Uint8Array(fs.readFileSync(firebaseJsonPath));
    }
    zipMap["README_WEB_DEPLOY.txt"] = strToU8(
      [
        `Andrew Tailor App v${env.appVersion} - Web / PWA Package`,
        "",
        "How to deploy:",
        "1. Upload all contents of this archive (except firebase.json unless using Firebase Hosting) to your web host (Nginx, Apache, cPanel, Netlify, Vercel, or Firebase Hosting).",
        "2. Serve over HTTPS so Service Worker (/sw.js), Manifest (/manifest.json), browser installation, notifications, and Google Drive OTA updates work properly.",
        "3. Ensure /sw.js and /manifest.json are served with Cache-Control: no-cache and Content-Type: application/manifest+json for /manifest.json.",
        "",
      ].join("\n")
    );
    return {
      kind: "buffer",
      buffer: Buffer.from(zipSync(zipMap, { level: 6 })),
      filename: `Andrew-Web-PWA-v${env.appVersion}.zip`,
      contentType: "application/zip",
    };
  }

  if (target === "windows_zip") {
    addCleanDistToZip(zipMap, cwd, "dist");
    for (const dirName of ["electron"]) {
      const files = walkFiles(path.join(cwd, dirName));
      for (const f of files) {
        zipMap[`${dirName}/${f.relPath}`] = new Uint8Array(fs.readFileSync(f.fullPath));
      }
    }
    for (const single of [
      "package.json",
      "electron-builder.json",
      "public/icon.ico",
      "public/logo.png",
      "public/pwa-192x192.png",
      "public/pwa-512x512.png",
      "WINDOWS_GUIDE.md",
      "BUILD_GUIDE.md",
    ]) {
      const full = path.join(cwd, single);
      if (fs.existsSync(full)) {
        zipMap[single] = new Uint8Array(fs.readFileSync(full));
      }
    }
    zipMap["Build_Windows_EXE.bat"] = strToU8(
      [
        "@echo off",
        "title Build Andrew Tailor Windows EXE",
        "cd /d \"%~dp0\"",
        "if not exist node_modules (",
        "  echo Installing desktop builder dependencies...",
        "  call npm install",
        ")",
        "echo Building Windows Installer EXE...",
        "call npx electron-builder --win --publish never",
        "echo Done! Check the dist_exe folder.",
        "pause",
        "",
      ].join("\r\n")
    );
    zipMap["Run_Desktop_App.bat"] = strToU8(
      [
        "@echo off",
        "cd /d \"%~dp0\"",
        "if not exist node_modules call npm install",
        "call npx electron .",
        "",
      ].join("\r\n")
    );
    return {
      kind: "buffer",
      buffer: Buffer.from(zipSync(zipMap, { level: 6 })),
      filename: `Andrew-Windows-Desktop-v${env.appVersion}.zip`,
      contentType: "application/zip",
    };
  }

  if (target === "android_zip") {
    // Copy fresh dist assets into android project first when npx/cap exists
    try {
      await runAllowlistedBuild("android_sync", cwd);
    } catch {}

    const androidFiles = walkFiles(path.join(cwd, "android"), undefined, (rel) => {
      const lower = rel.toLowerCase();
      if (
        rel.startsWith("build/") ||
        rel.startsWith("app/build/") ||
        rel.startsWith(".gradle/") ||
        rel.startsWith(".cxx/") ||
        rel.startsWith(".idea/") ||
        rel.startsWith("captures/") ||
        rel.includes("/build/") ||
        lower === "local.properties" ||
        lower.endsWith("/local.properties") ||
        lower.endsWith(".iml") ||
        lower.endsWith(".keystore") ||
        lower.endsWith(".jks")
      ) {
        return false;
      }
      return true;
    });
    for (const f of androidFiles) {
      zipMap[`android/${f.relPath}`] = new Uint8Array(fs.readFileSync(f.fullPath));
    }
    for (const single of [
      "package.json",
      "package-lock.json",
      ".npmrc",
      "capacitor.config.ts",
      "ANDROID_GUIDE.md",
      ".github/workflows/android-build.yml",
    ]) {
      const full = path.join(cwd, single);
      if (fs.existsSync(full)) {
        zipMap[single] = new Uint8Array(fs.readFileSync(full));
      }
    }
    zipMap["Build_Android_APK.bat"] = strToU8(
      [
        "@echo off",
        "title Build Andrew Tailor Android APK",
        "cd /d \"%~dp0\"",
        "if exist \"android\\local.properties\" del /q \"android\\local.properties\"",
        "if not exist \"node_modules\\@capacitor\\android\\capacitor\\build.gradle\" (",
        "  echo Installing Capacitor Android & plugin packages...",
        "  call npm install --legacy-peer-deps --no-audit --no-fund",
        "  if errorlevel 1 (",
        "    echo [ERROR] npm install failed. Make sure Node.js 18+ is installed.",
        "    pause",
        "    exit /b 1",
        "  )",
        ")",
        "cd /d \"%~dp0\\android\"",
        "echo Building Android Debug APK...",
        "call gradlew.bat assembleDebug --no-daemon --stacktrace",
        "if errorlevel 1 (",
        "  echo.",
        "  echo [ERROR] Gradle build failed. Make sure Java JDK 17 and Android SDK / Android Studio are installed.",
        "  pause",
        "  exit /b 1",
        ")",
        "echo.",
        "echo APK built successfully: android\\app\\build\\outputs\\apk\\debug\\app-debug.apk",
        "pause",
        "",
      ].join("\r\n")
    );
    zipMap["Build_Android_APK.sh"] = strToU8(
      [
        "#!/usr/bin/env bash",
        "set -euo pipefail",
        "ROOT_DIR=\"$(cd \"$(dirname \"$0\")\" && pwd)\"",
        "cd \"$ROOT_DIR\"",
        "rm -f android/local.properties",
        "if [ ! -d \"node_modules/@capacitor/android/capacitor\" ]; then",
        "  echo \"Installing Capacitor Android & plugin packages...\"",
        "  npm install --legacy-peer-deps --no-audit --no-fund",
        "fi",
        "cd android",
        "chmod +x gradlew",
        "./gradlew assembleDebug --no-daemon --stacktrace",
        "echo \"APK built at: android/app/build/outputs/apk/debug/app-debug.apk\"",
        "",
      ].join("\n")
    );
    return {
      kind: "buffer",
      buffer: Buffer.from(zipSync(zipMap, { level: 6 })),
      filename: `Andrew-Android-Project-v${env.appVersion}.zip`,
      contentType: "application/zip",
    };
  }

  // ios_zip
  try {
    await runAllowlistedBuild("ios_sync", cwd);
  } catch {}
  addCleanDistToZip(zipMap, cwd, "dist");
  const iosDir = path.join(cwd, "ios");
  if (fs.existsSync(iosDir)) {
    const iosFiles = walkFiles(iosDir, iosDir, (rel) => {
      const lower = rel.toLowerCase();
      if (
        rel.includes("/Pods/") ||
        rel.startsWith("App/Pods/") ||
        rel.includes("/DerivedData/") ||
        rel.includes("/xcuserdata/") ||
        rel.includes("/build/") ||
        rel.startsWith("App/build/") ||
        rel.startsWith("App/output/") ||
        lower === ".ds_store" ||
        lower.endsWith("/.ds_store") ||
        lower.endsWith(".ipa") ||
        lower.endsWith(".p12") ||
        lower.endsWith(".p8") ||
        lower.endsWith(".mobileprovision")
      ) {
        return false;
      }
      return true;
    });
    for (const f of iosFiles) {
      zipMap[`ios/${f.relPath}`] = new Uint8Array(fs.readFileSync(f.fullPath));
    }
  }
  const assetsDir = path.join(cwd, "assets");
  if (fs.existsSync(assetsDir)) {
    for (const assetFile of ["logo.png", "splash.png", "splash-dark.png"]) {
      const fullAsset = path.join(assetsDir, assetFile);
      if (fs.existsSync(fullAsset)) {
        zipMap[`assets/${assetFile}`] = new Uint8Array(fs.readFileSync(fullAsset));
      }
    }
  }
  for (const single of [
    "capacitor.config.ts",
    "package.json",
    "package-lock.json",
    ".npmrc",
    "IOS_GUIDE.md",
    ".env.example",
  ]) {
    const full = path.join(cwd, single);
    if (fs.existsSync(full)) {
      zipMap[single] = new Uint8Array(fs.readFileSync(full));
    }
  }
  const workflowPath = path.join(cwd, ".github", "workflows", "ios-build.yml");
  if (fs.existsSync(workflowPath)) {
    zipMap[".github/workflows/ios-build.yml"] = new Uint8Array(fs.readFileSync(workflowPath));
  } else {
    zipMap[".github/workflows/ios-build.yml"] = strToU8(
      [
        "name: Build iOS App Archive (macOS)",
        "on:",
        "  workflow_dispatch:",
        "  push:",
        "    tags:",
        "      - 'build-ios-*'",
        "permissions:",
        "  contents: write",
        "concurrency:",
        "  group: ios-build-${{ github.ref }}",
        "  cancel-in-progress: true",
        "jobs:",
        "  build:",
        "    runs-on: macos-15",
        "    timeout-minutes: 35",
        "    env:",
        "      COCOAPODS_DISABLE_STATS: \"1\"",
        "      LANG: en_US.UTF-8",
        "      LC_ALL: en_US.UTF-8",
        "    steps:",
        "      - uses: actions/checkout@v4",
        "      - uses: actions/setup-node@v4",
        "        with:",
        "          node-version: 20",
        "          cache: 'npm'",
        "      - run: npm install --legacy-peer-deps --no-audit --no-fund",
        "      - run: npm run lint",
        "      - run: npm run build",
        "      - uses: actions/cache@v4",
        "        with:",
        "          path: |",
        "            ~/.cocoapods/repos",
        "            ~/Library/Caches/CocoaPods",
        "          key: cocoapods-${{ runner.os }}-${{ hashFiles('ios/App/Podfile', 'package-lock.json') }}",
        "          restore-keys: cocoapods-${{ runner.os }}-",
        "      - run: |",
        "          set -euo pipefail",
        "          if [ ! -d \"ios\" ]; then npx cap add ios; fi",
        "          npx cap copy ios",
        "          cd ios/App",
        "          rm -rf Pods Podfile.lock",
        "          if ! pod install --no-repo-update; then rm -rf Pods Podfile.lock && (pod install || (rm -rf Pods Podfile.lock && pod install --repo-update)); fi",
        "          if [ ! -f \"App.xcworkspace/contents.xcworkspacedata\" ]; then echo \"::error::App.xcworkspace not found\"; exit 1; fi",
        "          if [ ! -f \"Pods/Target Support Files/Pods-App/Pods-App.release.xcconfig\" ]; then echo \"::error::Pods-App.release.xcconfig not found\"; exit 1; fi",
        "          if [ ! -f \"App/public/index.html\" ]; then echo \"::error::App/public/index.html missing\"; exit 1; fi",
        "      - name: Build Unsigned iOS App Bundle",
        "        run: |",
        "          set -euo pipefail",
        "          rm -rf build/DerivedData build/Payload build/*.ipa",
        "          mkdir -p build",
        "          cd ios/App",
        "          xcodebuild -workspace App.xcworkspace -scheme App -configuration Release -sdk iphoneos -destination 'generic/platform=iOS' -derivedDataPath ../../build/DerivedData -jobs \"$(sysctl -n hw.ncpu)\" build IPHONEOS_DEPLOYMENT_TARGET=15.0 ONLY_ACTIVE_ARCH=NO COMPILER_INDEX_STORE_ENABLE=NO ENABLE_BITCODE=NO ENABLE_USER_SCRIPT_SANDBOXING=NO CLANG_ENABLE_EXPLICIT_MODULES=NO SWIFT_ENABLE_EXPLICIT_MODULES=NO CLANG_ALLOW_NON_MODULAR_INCLUDES_IN_FRAMEWORK_MODULES=YES CLANG_WARN_QUOTED_INCLUDE_IN_FRAMEWORK_HEADER=NO GCC_WARN_INHIBIT_ALL_WARNINGS=YES GCC_TREAT_WARNINGS_AS_ERRORS=NO SWIFT_TREAT_WARNINGS_AS_ERRORS=NO SWIFT_STRICT_CONCURRENCY=minimal DEVELOPMENT_TEAM=\"\" CODE_SIGN_STYLE=Manual CODE_SIGN_IDENTITY=\"\" EXPANDED_CODE_SIGN_IDENTITY=\"\" PROVISIONING_PROFILE_SPECIFIER=\"\" CODE_SIGNING_REQUIRED=NO CODE_SIGNING_ALLOWED=NO",
        "      - name: Package IPA Payload",
        "        run: |",
        "          set -euo pipefail",
        "          APP_VER=$(node -e \"console.log(require('./package.json').version || '1.0.0')\")",
        "          APP_BUNDLE=$(find build/DerivedData/Build/Products/Release-iphoneos -maxdepth 1 -name \"*.app\" -type d | head -n 1 || true)",
        "          if [ -z \"$APP_BUNDLE\" ]; then APP_BUNDLE=$(find build/DerivedData -name \"*.app\" -type d | head -n 1 || true); fi",
        "          if [ -z \"$APP_BUNDLE\" ] || [ ! -d \"$APP_BUNDLE\" ]; then echo \"::error::Built .app bundle not found\"; exit 1; fi",
        "          if [ ! -f \"$APP_BUNDLE/Info.plist\" ] || [ ! -f \"$APP_BUNDLE/public/index.html\" ]; then echo \"::error::Compiled .app bundle is missing Info.plist or public/index.html\"; exit 1; fi",
        "          rm -rf build/Payload && mkdir -p build/Payload",
        "          ditto \"$APP_BUNDLE\" \"build/Payload/$(basename \"$APP_BUNDLE\")\"",
        "          cd build && zip -qry \"Andrew-Tailor-v${APP_VER}-iOS-Unsigned.ipa\" Payload && zip -T \"Andrew-Tailor-v${APP_VER}-iOS-Unsigned.ipa\" && test -s \"Andrew-Tailor-v${APP_VER}-iOS-Unsigned.ipa\"",
        "",
      ].join("\n")
    );
  }
  zipMap["Build_iOS_Xcode.sh"] = strToU8(
    [
      "#!/usr/bin/env bash",
      "set -euo pipefail",
      "ROOT_DIR=\"$(cd \"$(dirname \"$0\")\" && pwd)\"",
      "cd \"$ROOT_DIR\"",
      "if ! command -v node >/dev/null 2>&1; then",
      "  echo \"[ERROR] Node.js 18+ is required.\"",
      "  exit 1",
      "fi",
      "if ! command -v pod >/dev/null 2>&1; then",
      "  echo \"[ERROR] CocoaPods is required. Install via: brew install cocoapods (or sudo gem install cocoapods)\"",
      "  exit 1",
      "fi",
      "if [ ! -d \"node_modules/@capacitor/ios\" ]; then",
      "  echo \"Installing Capacitor iOS packages...\"",
      "  npm install --legacy-peer-deps --no-audit --no-fund",
      "fi",
      "if [ -f \"index.html\" ] && [ -f \"vite.config.ts\" ]; then",
      "  npm run build",
      "fi",
      "if [ ! -d \"ios\" ]; then npx cap add ios; fi",
      "npx cap copy ios",
      "cd ios/App",
      "(pod install --no-repo-update || pod install || pod install --repo-update)",
      "cd \"$ROOT_DIR\"",
      "open ios/App/App.xcworkspace || npx cap open ios",
      "",
    ].join("\n")
  );
  zipMap["Build_iOS_IPA.sh"] = strToU8(
    [
      "#!/usr/bin/env bash",
      "set -euo pipefail",
      "ROOT_DIR=\"$(cd \"$(dirname \"$0\")\" && pwd)\"",
      "cd \"$ROOT_DIR\"",
      "if ! command -v xcodebuild >/dev/null 2>&1; then",
      "  echo \"[ERROR] Xcode Command Line Tools are required on macOS.\"",
      "  exit 1",
      "fi",
      "if ! command -v pod >/dev/null 2>&1; then",
      "  echo \"[ERROR] CocoaPods is required. Install via: brew install cocoapods\"",
      "  exit 1",
      "fi",
      "if [ ! -d \"node_modules/@capacitor/ios\" ]; then",
      "  echo \"Installing Capacitor iOS packages...\"",
      "  npm install --legacy-peer-deps --no-audit --no-fund",
      "fi",
      "if [ -f \"index.html\" ] && [ -f \"vite.config.ts\" ]; then",
      "  npm run build",
      "fi",
      "if [ ! -d \"ios\" ]; then npx cap add ios; fi",
      "npx cap copy ios",
      "cd ios/App",
      "rm -rf Pods Podfile.lock",
      "if ! pod install --no-repo-update; then rm -rf Pods Podfile.lock && (pod install || (rm -rf Pods Podfile.lock && pod install --repo-update)); fi",
      "rm -rf ../../build/DerivedData ../../build/Payload ../../build/*.ipa",
      "mkdir -p ../../build",
      "xcodebuild \\",
      "  -workspace App.xcworkspace \\",
      "  -scheme App \\",
      "  -configuration Release \\",
      "  -sdk iphoneos \\",
      "  -destination 'generic/platform=iOS' \\",
      "  -derivedDataPath ../../build/DerivedData \\",
      "  -jobs \"$(sysctl -n hw.ncpu)\" \\",
      "  build \\",
      "  IPHONEOS_DEPLOYMENT_TARGET=15.0 \\",
      "  ONLY_ACTIVE_ARCH=NO \\",
      "  COMPILER_INDEX_STORE_ENABLE=NO \\",
      "  ENABLE_BITCODE=NO \\",
      "  ENABLE_USER_SCRIPT_SANDBOXING=NO \\",
      "  CLANG_ENABLE_EXPLICIT_MODULES=NO \\",
      "  SWIFT_ENABLE_EXPLICIT_MODULES=NO \\",
      "  CLANG_ALLOW_NON_MODULAR_INCLUDES_IN_FRAMEWORK_MODULES=YES \\",
      "  CLANG_WARN_QUOTED_INCLUDE_IN_FRAMEWORK_HEADER=NO \\",
      "  GCC_WARN_INHIBIT_ALL_WARNINGS=YES \\",
      "  GCC_TREAT_WARNINGS_AS_ERRORS=NO \\",
      "  SWIFT_TREAT_WARNINGS_AS_ERRORS=NO \\",
      "  SWIFT_STRICT_CONCURRENCY=minimal \\",
      "  DEVELOPMENT_TEAM=\"\" \\",
      "  CODE_SIGN_STYLE=Manual \\",
      "  CODE_SIGN_IDENTITY=\"\" \\",
      "  EXPANDED_CODE_SIGN_IDENTITY=\"\" \\",
      "  PROVISIONING_PROFILE_SPECIFIER=\"\" \\",
      "  CODE_SIGNING_REQUIRED=NO \\",
      "  CODE_SIGNING_ALLOWED=NO",
      "cd \"$ROOT_DIR\"",
      "APP_VER=$(node -e \"console.log(require('./package.json').version || '1.0.0')\")",
      "APP_BUNDLE=$(find build/DerivedData/Build/Products/Release-iphoneos -maxdepth 1 -name \"*.app\" -type d | head -n 1 || true)",
      "if [ -z \"$APP_BUNDLE\" ]; then APP_BUNDLE=$(find build/DerivedData -name \"*.app\" -type d | head -n 1 || true); fi",
      "if [ -z \"$APP_BUNDLE\" ] || [ ! -d \"$APP_BUNDLE\" ]; then echo \"[ERROR] .app bundle not found\"; exit 1; fi",
      "rm -rf build/Payload && mkdir -p build/Payload",
      "ditto \"$APP_BUNDLE\" \"build/Payload/$(basename \"$APP_BUNDLE\")\"",
      "cd build && zip -qry \"Andrew-Tailor-v${APP_VER}-iOS-Unsigned.ipa\" Payload && zip -T \"Andrew-Tailor-v${APP_VER}-iOS-Unsigned.ipa\"",
      "echo \"IPA built successfully: build/Andrew-Tailor-v${APP_VER}-iOS-Unsigned.ipa\"",
      "",
    ].join("\n")
  );
  return {
    kind: "buffer",
    buffer: Buffer.from(zipSync(zipMap, { level: 6 })),
    filename: `Andrew-iOS-Package-v${env.appVersion}.zip`,
    contentType: "application/zip",
  };
}

const EXCLUDED_SOURCE_DIR_NAMES = new Set([
  "node_modules",
  ".git",
  "dist",
  "dist-server",
  "dist_exe",
  "build",
  "build_out",
  ".aistudio",
  ".data",
  "Pods",
  ".gradle",
  "DerivedData",
  ".cxx",
]);

function collectCleanProjectSourceFiles(
  cwd: string
): Array<{ relPath: string; fullPath: string; size: number }> {
  const results: Array<{ relPath: string; fullPath: string; size: number }> = [];

  const recurse = (dir: string) => {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.isSymbolicLink()) continue;
      const fullPath = path.join(dir, entry.name);
      const relPosix = path.relative(cwd, fullPath).replace(/\\/g, "/");

      if (entry.isDirectory()) {
        if (EXCLUDED_SOURCE_DIR_NAMES.has(entry.name)) continue;
        if (
          relPosix === "android/app/build" ||
          relPosix === "android/build" ||
          relPosix === "android/.gradle" ||
          relPosix === "android/app/src/main/assets/public" ||
          relPosix === "ios/App/Pods" ||
          relPosix === "ios/App/build" ||
          relPosix === "ios/App/DerivedData" ||
          relPosix === "ios/App/App/public"
        ) {
          continue;
        }
        recurse(fullPath);
      } else if (entry.isFile()) {
        const baseLower = entry.name.toLowerCase();
        const isSecretEnvFile =
          baseLower === ".env" ||
          (baseLower.startsWith(".env.") && baseLower !== ".env.example");
        if (
          isSecretEnvFile ||
          relPosix === "webPushSubscriptions.json" ||
          relPosix === "android/local.properties" ||
          baseLower.endsWith(".map") ||
          baseLower.endsWith(".iml") ||
          baseLower.endsWith(".keystore") ||
          baseLower.endsWith(".jks") ||
          baseLower.endsWith(".p12") ||
          baseLower.endsWith(".p8") ||
          baseLower.endsWith(".pem") ||
          baseLower.endsWith(".key") ||
          baseLower.endsWith(".mobileprovision") ||
          baseLower.endsWith(".certsigningrequest") ||
          isUnusedAistudioAttachment(relPosix)
        ) {
          continue;
        }
        try {
          const stat = fs.statSync(fullPath);
          if (stat.size <= 20 * 1024 * 1024) {
            results.push({ relPath: relPosix, fullPath, size: stat.size });
          }
        } catch {}
      }
    }
  };

  if (fs.existsSync(cwd)) {
    recurse(cwd);
  }
  return results;
}

const CLOUD_WORKFLOW_MAP: Record<Exclude<CloudBuildPlatformTarget, "sync_only">, string> = {
  android: "android-build.yml",
  windows: "windows-build.yml",
  ios: "ios-build.yml",
  all: "build-all-platforms.yml",
};

function normalizeGithubRepoSlug(raw: string): string {
  return raw
    .trim()
    .replace(/^https?:\/\/github\.com\//i, "")
    .replace(/\.git$/i, "")
    .replace(/^\/+|\/+$/g, "");
}

function validateRepoSlugOrThrow(slug: string): string {
  const clean = normalizeGithubRepoSlug(slug);
  if (!/^[a-zA-Z0-9._-]+\/[a-zA-Z0-9._-]+$/.test(clean)) {
    throw new Error("صيغة اسم المستودع غير صالحة. استخدم الصيغة owner/repo.");
  }
  return clean;
}

function computeGitBlobSha(buf: Buffer): string {
  const header = Buffer.from(`blob ${buf.byteLength}\0`, "utf8");
  return crypto.createHash("sha1").update(header).update(buf).digest("hex");
}

function classifyCloudArtifactKind(name: string): CloudBuildArtifactInfo["platformKind"] {
  const lower = name.toLowerCase();
  if (lower.includes("apk") || lower.includes("android")) return "android";
  if (lower.includes("win") || lower.includes("exe")) return "windows";
  if (lower.includes("ios") || lower.includes("ipa")) return "ios";
  if (lower.includes("ota") || lower.includes("update")) return "ota";
  return "other";
}

function resolveEffectiveCloudToken(token?: string): string {
  return (
    (token || "").trim() ||
    (process.env.GITHUB_CLOUD_BUILD_TOKEN || process.env.CLOUD_BUILD_GITHUB_TOKEN || "").trim()
  );
}

interface GhApiResult<T = any> {
  status: number;
  data: T | null;
  rawText: string;
  scopes: string[];
  retryAfterSec: number | null;
  rateLimitResetUnix: number | null;
  rateLimitRemaining: number | null;
  rateLimitLimit: number | null;
}

function isAllowedGithubDownloadUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "https:") return false;
    const host = parsed.hostname.toLowerCase();
    return (
      host === "github.com" ||
      host.endsWith(".github.com") ||
      host === "githubusercontent.com" ||
      host.endsWith(".githubusercontent.com") ||
      host.endsWith(".blob.core.windows.net") ||
      host.endsWith(".s3.amazonaws.com") ||
      host.endsWith(".amazonaws.com")
    );
  } catch {
    return false;
  }
}

function sanitizeDownloadFilename(name: string, fallback: string): string {
  const base = path.basename(String(name || "")).replace(/[\r\n"<>|:*?\\]/g, "_").trim();
  return base || fallback;
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit = {},
  timeoutMs = 30000
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function ghApiRequest<T = any>(
  token: string,
  apiPath: string,
  init: RequestInit = {}
): Promise<GhApiResult<T>> {
  const url = apiPath.startsWith("https://") ? apiPath : `https://api.github.com${apiPath}`;
  const headers = new Headers(init.headers || {});
  headers.set("Accept", "application/vnd.github+json");
  headers.set("Authorization", `Bearer ${token.trim()}`);
  headers.set("X-GitHub-Api-Version", "2022-11-28");
  headers.set("User-Agent", "Andrew-Tailor-Cloud-Builder");
  if (init.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 45000);
  try {
    const res = await fetch(url, { ...init, headers, signal: controller.signal });
    const rawText = await res.text();
    const rawScopes = res.headers.get("x-oauth-scopes") || "";
    const scopes = rawScopes
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
    const retryAfterRaw = res.headers.get("retry-after");
    const retryAfterSec = retryAfterRaw && /^\d+$/.test(retryAfterRaw.trim())
      ? Number(retryAfterRaw.trim())
      : null;
    const resetRaw = res.headers.get("x-ratelimit-reset");
    const rateLimitResetUnix = resetRaw && /^\d+$/.test(resetRaw.trim())
      ? Number(resetRaw.trim())
      : null;
    const remRaw = res.headers.get("x-ratelimit-remaining");
    const rateLimitRemaining = remRaw && /^\d+$/.test(remRaw.trim())
      ? Number(remRaw.trim())
      : null;
    const limitRaw = res.headers.get("x-ratelimit-limit");
    const rateLimitLimit = limitRaw && /^\d+$/.test(limitRaw.trim())
      ? Number(limitRaw.trim())
      : null;

    let data: T | null = null;
    try {
      data = rawText ? (JSON.parse(rawText) as T) : null;
    } catch {}
    return {
      status: res.status,
      data,
      rawText,
      scopes,
      retryAfterSec,
      rateLimitResetUnix,
      rateLimitRemaining,
      rateLimitLimit,
    };
  } finally {
    clearTimeout(timer);
  }
}

async function detectGithubAccountRestriction(options: {
  username: string;
  rateLimitLimit: number | null;
}): Promise<{
  accountFlagged: boolean;
  rateLimitLimit: number | null;
  publicProfile404: boolean;
  accountFlaggedReason?: string;
}> {
  const cleanUser = (options.username || "").trim();
  const cappedAtUnauthLimit = options.rateLimitLimit !== null && options.rateLimitLimit <= 60;
  let publicProfile404 = false;

  if (cleanUser) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    try {
      const probeRes = await fetch(`https://github.com/${encodeURIComponent(cleanUser)}`, {
        method: "HEAD",
        redirect: "manual",
        signal: controller.signal,
        headers: {
          "User-Agent": "Andrew-Tailor-Cloud-Builder",
        },
      });
      if (probeRes.status === 404) {
        publicProfile404 = true;
      }
    } catch {
      // Ignore transient network errors when probing public profile
    } finally {
      clearTimeout(timer);
    }
  }

  const accountFlagged = Boolean(cappedAtUnauthLimit || publicProfile404);
  const accountFlaggedReason = accountFlagged
    ? `حساب GitHub (@${cleanUser || "current"}) مقيّد حالياً من إدارة GitHub (حد الطلبات الممنوح ${options.rateLimitLimit ?? 60}/ساعة وصفحة الحساب العامة غير ظاهرة للعامة 404). هذا التقييد يمنع GitHub Actions من التشغيل وتظهر بسببه رسالة «Unable to enable Actions for this repository» وتبقى صفحة Releases فارغة حتى وإن كان المستودع عاماً.`
    : undefined;

  return {
    accountFlagged,
    rateLimitLimit: options.rateLimitLimit,
    publicProfile404,
    accountFlaggedReason,
  };
}

function formatGithubApiError<T>(res: GhApiResult<T>, fallback: string): string {
  const rawMsg = String((res.data as any)?.message || res.rawText || "").trim();
  const lower = rawMsg.toLowerCase();
  if ((res.status === 403 || res.status === 429) && (lower.includes("rate limit") || lower.includes("secondary rate"))) {
    let waitHint = "دقيقتين إلى ٣ دقائق";
    if (res.retryAfterSec && res.retryAfterSec > 0) {
      const mins = Math.max(1, Math.ceil(res.retryAfterSec / 60));
      waitHint = res.retryAfterSec < 90 ? `${res.retryAfterSec} ثانية` : `${mins} دقيقة`;
    } else if (res.rateLimitRemaining === 0 && res.rateLimitResetUnix) {
      const diffSec = Math.max(10, res.rateLimitResetUnix - Math.floor(Date.now() / 1000));
      const mins = Math.max(1, Math.ceil(diffSec / 60));
      waitHint = diffSec < 90 ? `${diffSec} ثانية` : `${mins} دقيقة`;
    }
    return `تم تجاوز حد طلبات GitHub المؤقت (Rate Limit) للحساب. يرجى الانتظار ${waitHint} ثم إعادة الضغط على الزر — أو ربط رمز لحساب GitHub آخر سليم إذا كان الحساب مقيّداً.`;
  }
  return rawMsg || fallback;
}

export async function verifyCloudBuildCredentials(options: {
  token?: string;
  repoSlug?: string;
}): Promise<{
  ok: boolean;
  username: string;
  repoSlug: string;
  repoExists: boolean;
  hasRepoScope: boolean;
  hasWorkflowScope: boolean;
  accountFlagged: boolean;
  accountFlaggedReason?: string;
  rateLimitLimit: number | null;
  publicProfile404: boolean;
  message: string;
}> {
  const token = resolveEffectiveCloudToken(options.token);
  if (!token) {
    throw new Error("يرجى إدخال رمز GitHub Token أولاً.");
  }

  const userRes = await ghApiRequest<{ login: string }>(token, "/user");
  if (userRes.status === 401) {
    throw new Error("رمز GitHub غير صالح أو منتهي الصلاحية. أنشئ رمزاً جديداً بصلاحية repo وworkflow.");
  }
  if (!userRes.data?.login) {
    throw new Error(
      formatGithubApiError(
        userRes,
        "رمز GitHub غير صالح أو تم تجاوز حد الطلبات مؤقتاً. تأكد من صلاحية repo وworkflow."
      )
    );
  }

  const username = userRes.data.login;
  let cleanSlug = normalizeGithubRepoSlug(options.repoSlug || "");
  if (!cleanSlug) {
    cleanSlug = `${username}/andrew-tailor-app`;
  } else if (!cleanSlug.includes("/")) {
    cleanSlug = `${username}/${cleanSlug}`;
  }
  cleanSlug = validateRepoSlugOrThrow(cleanSlug);

  // Classic tokens report x-oauth-scopes; fine-grained tokens leave header empty
  const isClassicToken = userRes.scopes.length > 0;
  const hasRepoScope = !isClassicToken || userRes.scopes.includes("repo") || userRes.scopes.includes("public_repo");
  const hasWorkflowScope = !isClassicToken || userRes.scopes.includes("workflow");

  let [repoRes, restriction] = await Promise.all([
    ghApiRequest<{ full_name: string; permissions?: { push?: boolean } }>(token, `/repos/${cleanSlug}`),
    detectGithubAccountRestriction({
      username,
      rateLimitLimit: userRes.rateLimitLimit,
    }),
  ]);

  const slugOwner = cleanSlug.split("/")[0];
  const slugRepoName = cleanSlug.split("/")[1] || "andrew-tailor-app";
  if (
    slugOwner.toLowerCase() !== username.toLowerCase() &&
    (repoRes.status !== 200 || !repoRes.data?.permissions?.push)
  ) {
    cleanSlug = validateRepoSlugOrThrow(`${username}/${slugRepoName}`);
    repoRes = await ghApiRequest<{ full_name: string; permissions?: { push?: boolean } }>(
      token,
      `/repos/${cleanSlug}`
    );
  }
  const repoExists = repoRes.status === 200;

  if (!hasRepoScope || !hasWorkflowScope) {
    const missing: string[] = [];
    if (!hasRepoScope) missing.push("repo");
    if (!hasWorkflowScope) missing.push("workflow");
    throw new Error(
      `الرمز متصل بالحساب (${username}) لكنه يفتقر لصلاحية: ${missing.join(" + ")}. يرجى تفعيلها في GitHub.`
    );
  }

  return {
    ok: true,
    username,
    repoSlug: cleanSlug,
    repoExists,
    hasRepoScope,
    hasWorkflowScope,
    accountFlagged: restriction.accountFlagged,
    accountFlaggedReason: restriction.accountFlaggedReason,
    rateLimitLimit: restriction.rateLimitLimit,
    publicProfile404: restriction.publicProfile404,
    message: restriction.accountFlagged
      ? `تم التحقق من الرمز (@${username})، لكن حساب GitHub مقيّد حالياً ويمنع تشغيل خوادم البناء Actions. اربط رمزاً لحساب GitHub آخر أو اطلب فك التقييد من دعم GitHub.`
      : repoExists
        ? `تم التحقق بنجاح! الحساب (@${username}) والمستودع (${cleanSlug}) جاهزان للبناء الفوري.`
        : `تم التحقق بنجاح! الحساب (@${username}) جاهز وسيتم إنشاء المستودع (${cleanSlug}) تلقائياً عند أول بناء.`,
  };
}

const INLINE_TEXT_EXTENSIONS = new Set([
  ".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".json", ".html", ".htm", ".css",
  ".scss", ".md", ".txt", ".yml", ".yaml", ".xml", ".gradle", ".kts", ".properties",
  ".pro", ".java", ".kt", ".swift", ".pbxproj", ".plist", ".strings", ".storyboard",
  ".xib", ".sh", ".bat", ".svg", ".env", ".example", ".gitignore", ".npmrc",
]);

function isTextFileForInlineGitTree(relPath: string, buf: Buffer): boolean {
  const base = path.basename(relPath).toLowerCase();
  const ext = path.extname(relPath).toLowerCase();
  if (
    INLINE_TEXT_EXTENSIONS.has(ext) ||
    base === "gradlew" ||
    base === "podfile" ||
    base === "gemfile" ||
    base === ".gitignore"
  ) {
    // Reject only if buffer actually contains NUL bytes
    return !buf.includes(0) && buf.byteLength <= 1_500_000;
  }
  return false;
}

async function runGitCmd(
  args: string[],
  cwd: string,
  extraEnv: Record<string, string>,
  timeoutMs = 120000
): Promise<{ ok: boolean; stdout: string; stderr: string }> {
  try {
    const { stdout, stderr } = await execFileAsync("git", args, {
      cwd,
      timeout: timeoutMs,
      maxBuffer: 15 * 1024 * 1024,
      windowsHide: true,
      env: {
        ...process.env,
        GIT_TERMINAL_PROMPT: "0",
        ...extraEnv,
      },
    });
    return { ok: true, stdout: stdout.trim(), stderr: stderr.trim() };
  } catch (err: any) {
    return {
      ok: false,
      stdout: String(err?.stdout || "").trim(),
      stderr: String(err?.stderr || err?.message || "").trim(),
    };
  }
}

const CLOUD_TAG_PREFIX_MAP: Record<Exclude<CloudBuildPlatformTarget, "sync_only">, string> = {
  android: "build-android",
  windows: "build-windows",
  ios: "build-ios",
  all: "build-all",
};

function createGitAskPassEnv(token: string, tmpBase: string): {
  askPassPath: string;
  gitEnv: Record<string, string>;
} {
  const askPassPath = path.join(
    tmpBase,
    process.platform === "win32" ? "askpass.cmd" : "askpass.sh"
  );
  if (process.platform === "win32") {
    fs.writeFileSync(
      askPassPath,
      `@echo off\r\nsetlocal DisableDelayedExpansion\r\nif "%~1"=="" goto tok\r\necho %~1 | findstr /I "Username" >nul && (echo x-access-token& exit /b 0)\r\n:tok\r\necho %ANDREW_GH_SYNC_TOKEN%\r\n`,
      "utf8"
    );
  } else {
    fs.writeFileSync(
      askPassPath,
      `#!/bin/sh\ncase "$1" in\n  *Username*) printf 'x-access-token\\n' ;;\n  *) printf '%s\\n' "$ANDREW_GH_SYNC_TOKEN" ;;\nesac\n`,
      "utf8"
    );
    fs.chmodSync(askPassPath, 0o700);
  }

  return {
    askPassPath,
    gitEnv: {
      GIT_ASKPASS: askPassPath,
      ANDREW_GH_SYNC_TOKEN: token,
      GIT_AUTHOR_NAME: "Andrew Tailor Cloud Sync",
      GIT_AUTHOR_EMAIL: "noreply@andrew-tailor.app",
      GIT_COMMITTER_NAME: "Andrew Tailor Cloud Sync",
      GIT_COMMITTER_EMAIL: "noreply@andrew-tailor.app",
    },
  };
}

async function detectRemoteDefaultBranchViaGit(
  token: string,
  repoSlug: string
): Promise<string | null> {
  const tmpBase = fs.mkdtempSync(path.join(os.tmpdir(), "andrew-gh-ref-"));
  try {
    const { gitEnv } = createGitAskPassEnv(token, tmpBase);
    const remoteUrl = `https://github.com/${repoSlug}.git`;
    const lsRes = await runGitCmd(["ls-remote", "--symref", remoteUrl, "HEAD"], tmpBase, gitEnv, 25000);
    if (lsRes.ok && lsRes.stdout) {
      const m = lsRes.stdout.match(/ref:\s+refs\/heads\/([^\s]+)\s+HEAD/);
      if (m?.[1]) return m[1];
    }
    return null;
  } finally {
    try {
      fs.rmSync(tmpBase, { recursive: true, force: true });
    } catch {}
  }
}

async function pushBuildTriggerTagViaGit(options: {
  token: string;
  repoSlug: string;
  branch: string;
  tagName: string;
}): Promise<{ ok: boolean; error?: string }> {
  const tmpBase = fs.mkdtempSync(path.join(os.tmpdir(), "andrew-gh-tag-"));
  const repoDir = path.join(tmpBase, "repo");
  try {
    const { gitEnv } = createGitAskPassEnv(options.token, tmpBase);
    const remoteUrl = `https://github.com/${options.repoSlug}.git`;
    const cloneRes = await runGitCmd(
      ["clone", "--depth=1", "--single-branch", "--branch", options.branch, remoteUrl, repoDir],
      tmpBase,
      gitEnv,
      60000
    );
    if (!cloneRes.ok) {
      return { ok: false, error: cloneRes.stderr || cloneRes.stdout || "git clone failed for tag" };
    }
    await runGitCmd(["tag", "-f", options.tagName, "HEAD"], repoDir, gitEnv, 15000);
    const pushRes = await runGitCmd(
      ["push", "origin", `refs/tags/${options.tagName}`],
      repoDir,
      gitEnv,
      60000
    );
    if (!pushRes.ok) {
      return { ok: false, error: pushRes.stderr || pushRes.stdout || "git push tag failed" };
    }
    return { ok: true };
  } catch (err: any) {
    return { ok: false, error: err?.message || "git tag exception" };
  } finally {
    try {
      fs.rmSync(tmpBase, { recursive: true, force: true });
    } catch {}
  }
}

async function syncProjectViaNativeGitPush(options: {
  token: string;
  repoSlug: string;
  branch: string;
  projectFiles: Array<{ relPath: string; fullPath: string; size: number }>;
  commitMessage: string;
  triggerTagName?: string | null;
}): Promise<{
  ok: boolean;
  uploadedFiles: number;
  skippedUnchanged: number;
  commitSha: string;
  tagPushed: boolean;
  error?: string;
}> {
  const tmpBase = fs.mkdtempSync(path.join(os.tmpdir(), "andrew-gh-sync-"));
  const repoDir = path.join(tmpBase, "repo");

  try {
    const { gitEnv } = createGitAskPassEnv(options.token, tmpBase);
    const remoteUrl = `https://github.com/${options.repoSlug}.git`;

    const cloneRes = await runGitCmd(
      ["clone", "--depth=1", "--single-branch", "--branch", options.branch, remoteUrl, repoDir],
      tmpBase,
      gitEnv,
      90000
    );

    if (!cloneRes.ok) {
      fs.mkdirSync(repoDir, { recursive: true });
      const initRes = await runGitCmd(["init", "-b", options.branch], repoDir, gitEnv, 15000);
      if (!initRes.ok) {
        await runGitCmd(["init"], repoDir, gitEnv, 15000);
        await runGitCmd(["checkout", "-b", options.branch], repoDir, gitEnv, 15000);
      }
      await runGitCmd(["remote", "add", "origin", remoteUrl], repoDir, gitEnv, 15000);
    }

    // Build map of allowed target files and prune stale files from repoDir cleanly
    const targetRelSet = new Set(options.projectFiles.map((f) => f.relPath));
    const cleanRemovedFiles = (dir: string) => {
      if (!fs.existsSync(dir)) return;
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        if (entry.name === ".git") continue;
        const full = path.join(dir, entry.name);
        const rel = path.relative(repoDir, full).replace(/\\/g, "/");
        if (entry.isDirectory()) {
          cleanRemovedFiles(full);
          try {
            if (fs.readdirSync(full).length === 0) fs.rmdirSync(full);
          } catch {}
        } else if (!targetRelSet.has(rel)) {
          try {
            fs.unlinkSync(full);
          } catch {}
        }
      }
    };
    cleanRemovedFiles(repoDir);

    for (const file of options.projectFiles) {
      const dest = path.join(repoDir, file.relPath);
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.copyFileSync(file.fullPath, dest);
      if (
        process.platform !== "win32" &&
        (file.relPath.endsWith("/gradlew") ||
          file.relPath === "android/gradlew" ||
          file.relPath.endsWith(".sh"))
      ) {
        try {
          fs.chmodSync(dest, 0o755);
        } catch {}
      }
    }

    await runGitCmd(["config", "http.postBuffer", "157286400"], repoDir, gitEnv, 10000);
    await runGitCmd(["add", "-A"], repoDir, gitEnv, 45000);

    const statusRes = await runGitCmd(["status", "--porcelain"], repoDir, gitEnv, 20000);
    const changedLines = statusRes.stdout
      ? statusRes.stdout.split(/\r?\n/).filter((l) => l.trim().length > 0)
      : [];

    let uploadedFiles = 0;
    let skippedUnchanged = options.projectFiles.length;

    if (changedLines.length > 0) {
      const commitRes = await runGitCmd(
        ["commit", "-m", options.commitMessage],
        repoDir,
        gitEnv,
        45000
      );
      if (!commitRes.ok) {
        return {
          ok: false,
          uploadedFiles: 0,
          skippedUnchanged: 0,
          commitSha: "",
          tagPushed: false,
          error: commitRes.stderr || commitRes.stdout || "git commit failed",
        };
      }

      let pushRes = await runGitCmd(
        ["push", "origin", `HEAD:${options.branch}`],
        repoDir,
        gitEnv,
        150000
      );
      if (!pushRes.ok && !cloneRes.ok) {
        pushRes = await runGitCmd(
          ["push", "--force", "origin", `HEAD:${options.branch}`],
          repoDir,
          gitEnv,
          150000
        );
      }
      if (!pushRes.ok) {
        return {
          ok: false,
          uploadedFiles: 0,
          skippedUnchanged: 0,
          commitSha: "",
          tagPushed: false,
          error: pushRes.stderr || pushRes.stdout || "git push failed",
        };
      }
      uploadedFiles = changedLines.length;
      skippedUnchanged = Math.max(0, options.projectFiles.length - changedLines.length);
    }

    let tagPushed = false;
    if (options.triggerTagName) {
      await runGitCmd(["tag", "-f", options.triggerTagName, "HEAD"], repoDir, gitEnv, 15000);
      const pushTagRes = await runGitCmd(
        ["push", "origin", `refs/tags/${options.triggerTagName}`],
        repoDir,
        gitEnv,
        60000
      );
      tagPushed = pushTagRes.ok;
    }

    const headRes = await runGitCmd(["rev-parse", "HEAD"], repoDir, gitEnv, 10000);
    return {
      ok: true,
      uploadedFiles,
      skippedUnchanged,
      commitSha: headRes.stdout || "HEAD",
      tagPushed,
    };
  } catch (err: any) {
    return {
      ok: false,
      uploadedFiles: 0,
      skippedUnchanged: 0,
      commitSha: "",
      tagPushed: false,
      error: err?.message || "git sync exception",
    };
  } finally {
    try {
      fs.rmSync(tmpBase, { recursive: true, force: true });
    } catch {}
  }
}

export async function syncProjectAndTriggerCloudBuild(options: {
  token: string;
  repoSlug?: string;
  target: CloudBuildPlatformTarget;
  autoCreateRepo?: boolean;
  commitMessage?: string;
  bumpVersion?: boolean;
  bumpType?: VersionBumpKind;
  cwd?: string;
}): Promise<CloudSyncAndTriggerResponse> {
  const token = resolveEffectiveCloudToken(options.token);
  if (!token) {
    throw new Error("يرجى إدخال رمز GitHub Token أولاً لتشغيل بيئة التحويل السحابية.");
  }

  const cwd = options.cwd || process.cwd();
  let cleanSlug = normalizeGithubRepoSlug(options.repoSlug || "");
  let resolvedUsername = "";

  const userRes = await ghApiRequest<{ login: string }>(token, "/user");
  if (userRes.status === 401 || (!userRes.data?.login && userRes.status !== 403 && userRes.status !== 429)) {
    throw new Error("رمز GitHub Token غير صالح أو منتهي الصلاحية. تأكد من اختيار صلاحية repo + workflow.");
  }
  if (userRes.data?.login) {
    resolvedUsername = userRes.data.login;
  }

  if (!cleanSlug.includes("/")) {
    if (!resolvedUsername) {
      throw new Error(formatGithubApiError(userRes, "تعذر التحقق من حساب GitHub."));
    }
    cleanSlug = cleanSlug ? `${resolvedUsername}/${cleanSlug}` : `${resolvedUsername}/andrew-tailor-app`;
  }

  cleanSlug = validateRepoSlugOrThrow(cleanSlug);
  let [owner, repoName] = cleanSlug.split("/");

  let createdRepo = false;
  let restApiRateLimited = false;
  let branch = "main";
  let repoUrl = `https://github.com/${cleanSlug}`;

  let repoRes = await ghApiRequest<{
    full_name: string;
    html_url: string;
    default_branch: string;
    private: boolean;
    permissions?: { push?: boolean };
  }>(token, `/repos/${cleanSlug}`);

  // If the token belongs to a different account and cannot push to the previously saved slug (e.g. flagged 2ndrw/andrew-tailor-app), retarget cleanly to the new owner's repo
  if (
    resolvedUsername &&
    owner.toLowerCase() !== resolvedUsername.toLowerCase() &&
    (repoRes.status === 404 || (repoRes.status === 200 && repoRes.data?.permissions && !repoRes.data.permissions.push))
  ) {
    cleanSlug = validateRepoSlugOrThrow(`${resolvedUsername}/${repoName}`);
    [owner, repoName] = cleanSlug.split("/");
    repoUrl = `https://github.com/${cleanSlug}`;
    repoRes = await ghApiRequest<{
      full_name: string;
      html_url: string;
      default_branch: string;
      private: boolean;
      permissions?: { push?: boolean };
    }>(token, `/repos/${cleanSlug}`);
  }

  if (repoRes.status === 200 && repoRes.data) {
    branch = repoRes.data.default_branch || "main";
    repoUrl = repoRes.data.html_url || repoUrl;
  } else if (repoRes.status === 404) {
    if (options.autoCreateRepo === false) {
      throw new Error(`المستودع ${cleanSlug} غير موجود على GitHub.`);
    }
    if (!resolvedUsername) {
      const u = await ghApiRequest<{ login: string }>(token, "/user");
      if (u.data?.login) resolvedUsername = u.data.login;
    }
    const createEndpoint =
      resolvedUsername && owner.toLowerCase() === resolvedUsername.toLowerCase()
        ? "/user/repos"
        : `/orgs/${owner}/repos`;
    const createRes = await ghApiRequest<{
      full_name: string;
      html_url: string;
      default_branch: string;
      private: boolean;
      message?: string;
    }>(token, createEndpoint, {
      method: "POST",
      body: JSON.stringify({
        name: repoName,
        description: "Andrew Tailor Manager - Multi-platform Cloud Build Repository",
        private: false,
        auto_init: true,
      }),
    });
    if (createRes.status < 200 || createRes.status >= 300 || !createRes.data) {
      throw new Error(
        formatGithubApiError(
          createRes,
          `تعذر إنشاء مستودع البناء ${cleanSlug} تلقائياً على GitHub.`
        )
      );
    }
    createdRepo = true;
    branch = createRes.data.default_branch || "main";
    repoUrl = createRes.data.html_url || repoUrl;
  } else if (repoRes.status === 403 || repoRes.status === 429) {
    // REST API rate-limited: bypass REST completely and detect branch via Git Smart HTTP!
    restApiRateLimited = true;
    const detectedBranch = await detectRemoteDefaultBranchViaGit(token, cleanSlug);
    if (detectedBranch) {
      branch = detectedBranch;
    }
  } else {
    throw new Error(
      formatGithubApiError(repoRes, `تعذر الوصول للمستودع ${cleanSlug} (${repoRes.status}).`)
    );
  }

  // Pre-check GitHub account restriction BEFORE bumping local version or pushing commits for workflow runs
  if (options.target !== "sync_only") {
    const preRestriction = await detectGithubAccountRestriction({
      username: resolvedUsername || owner,
      rateLimitLimit: repoRes.rateLimitLimit ?? userRes.rateLimitLimit,
    });
    if (preRestriction.accountFlagged) {
      throw new Error(
        `حساب GitHub المرتبط (@${resolvedUsername || owner}) مقيّد حالياً ويمنع تشغيل خوادم البناء Actions (${preRestriction.rateLimitLimit ?? 60} طلب/ساعة وصفحة الحساب غير ظاهرة للعامة 404). لهذا تفشل عملية البناء السحابي مع رسالة «Unable to enable Actions». الحل: اربط رمزاً لحساب GitHub آخر سليم في إعدادات الربط، أو نزّل حزمة «مشروع أندرويد / آيفون (ZIP)» للبناء محلياً، أو راسل دعم GitHub عبر support.github.com/contact/account.`
      );
    }
  }

  let highestRemoteVer = "";
  const considerRemoteVersion = (raw?: string | null) => {
    const cand = extractSemverFromTag(raw);
    if (!cand) return;
    if (!highestRemoteVer || compareSemverNumbers(cand, highestRemoteVer) > 0) {
      highestRemoteVer = cand;
    }
  };
  if (options.bumpVersion !== false && !restApiRateLimited) {
    try {
      const [relListRes, tagListRes] = await Promise.all([
        ghApiRequest<Array<{ tag_name?: string; draft?: boolean }>>(
          token,
          `/repos/${cleanSlug}/releases?per_page=20`
        ).catch(() => null),
        ghApiRequest<Array<{ name?: string }>>(
          token,
          `/repos/${cleanSlug}/tags?per_page=30`
        ).catch(() => null),
      ]);
      if (relListRes?.status === 200 && Array.isArray(relListRes.data)) {
        for (const r of relListRes.data) {
          if (r?.draft) continue;
          considerRemoteVersion(r?.tag_name);
        }
      }
      if (tagListRes?.status === 200 && Array.isArray(tagListRes.data)) {
        for (const t of tagListRes.data) {
          considerRemoteVersion(t?.name);
        }
      }
    } catch {}
  }

  const versionSnapshot =
    options.bumpVersion !== false
      ? bumpAllPlatformVersions({
          bumpType: options.bumpType || "patch",
          minBaseVersion: highestRemoteVer || undefined,
          cwd,
        })
      : getMultiPlatformVersions(cwd);

  const projectFiles = collectCleanProjectSourceFiles(cwd);
  if (projectFiles.length === 0) {
    throw new Error("لم يتم العثور على ملفات المشروع المصدرية للرفع.");
  }

  const appVer = versionSnapshot.version || readPackageVersion(cwd);
  const commitMsg =
    options.commitMessage?.trim() ||
    `Cloud Build Sync v${appVer} (${new Date().toISOString()})`;
  const triggerTagName =
    options.target !== "sync_only"
      ? `${CLOUD_TAG_PREFIX_MAP[options.target]}-v${appVer}-${Date.now().toString(36)}`
      : null;

  // 1) Primary fast path: Native Git Smart HTTP Push (1 packfile transfer, ZERO /git/blobs REST API calls!)
  // When REST API is rate-limited, push the build trigger tag right inside the same Git push!
  let uploadedFilesCount = 0;
  let skippedUnchanged = 0;
  let finalCommitSha = "HEAD";
  let triggeredViaGitTag = false;

  const gitPushRes = await syncProjectViaNativeGitPush({
    token,
    repoSlug: cleanSlug,
    branch,
    projectFiles,
    commitMessage: commitMsg,
    triggerTagName: restApiRateLimited ? triggerTagName : null,
  });

  if (gitPushRes.ok) {
    uploadedFilesCount = gitPushRes.uploadedFiles;
    skippedUnchanged = gitPushRes.skippedUnchanged;
    finalCommitSha = gitPushRes.commitSha;
    triggeredViaGitTag = Boolean(restApiRateLimited && gitPushRes.tagPushed);
  } else {
    if (restApiRateLimited) {
      throw new Error(
        `فشلت المزامنة عبر Git (${gitPushRes.error || "خطأ اتصال"}) أثناء التقييد المؤقت لـ GitHub REST API.`
      );
    }

    // 2) Fallback path: Inline Git Trees for text files + throttled sequential blobs ONLY for binaries
    let baseCommitSha: string | null = null;
    for (let attempt = 0; attempt < 3; attempt++) {
      const refRes = await ghApiRequest<{ object?: { sha?: string } }>(
        token,
        `/repos/${cleanSlug}/git/ref/heads/${encodeURIComponent(branch)}`
      );
      if (refRes.status === 200 && refRes.data?.object?.sha) {
        baseCommitSha = refRes.data.object.sha;
        break;
      }
      if (refRes.status === 404 || refRes.status === 409) break;
      if (refRes.status === 403 || refRes.status === 429) {
        throw new Error(formatGithubApiError(refRes, "تم تجاوز حد طلبات GitHub مؤقتاً."));
      }
      await new Promise((r) => setTimeout(r, 700));
    }

    if (!baseCommitSha) {
      const bootstrapRes = await ghApiRequest<{ commit?: { sha?: string } }>(
        token,
        `/repos/${cleanSlug}/contents/README.md`,
        {
          method: "PUT",
          body: JSON.stringify({
            message: "Initialize repository for Andrew Tailor Cloud Build",
            content: Buffer.from("# Andrew Tailor Manager\n", "utf8").toString("base64"),
            branch,
          }),
        }
      );
      if (bootstrapRes.status >= 200 && bootstrapRes.status < 300 && bootstrapRes.data?.commit?.sha) {
        baseCommitSha = bootstrapRes.data.commit.sha;
      } else {
        throw new Error(formatGithubApiError(bootstrapRes, "تعذر تهيئة الفرع الأساسي في المستودع."));
      }
    }

    const commitObjRes = await ghApiRequest<{ tree?: { sha?: string } }>(
      token,
      `/repos/${cleanSlug}/git/commits/${baseCommitSha}`
    );
    const baseTreeSha = commitObjRes.data?.tree?.sha;
    if (!baseTreeSha) {
      throw new Error(formatGithubApiError(commitObjRes, "تعذر قراءة شجرة الملفات الحالية في المستودع."));
    }

    const remoteTreeRes = await ghApiRequest<{
      tree?: Array<{ path: string; sha: string; type: string }>;
    }>(token, `/repos/${cleanSlug}/git/trees/${baseTreeSha}?recursive=1`);
    const remoteBlobMap = new Map<string, string>();
    if (remoteTreeRes.status === 200 && Array.isArray(remoteTreeRes.data?.tree)) {
      for (const item of remoteTreeRes.data.tree) {
        if (item.type === "blob") remoteBlobMap.set(item.path, item.sha);
      }
    }

    const treeEntries: Array<{
      path: string;
      mode: string;
      type: "blob";
      sha?: string;
      content?: string;
    }> = [];
    const binaryFilesToUpload: Array<{ relPath: string; mode: string; contentBase64: string }> = [];

    for (const file of projectFiles) {
      const buf = fs.readFileSync(file.fullPath);
      const localSha = computeGitBlobSha(buf);
      const mode =
        file.relPath.endsWith("/gradlew") ||
        file.relPath === "android/gradlew" ||
        file.relPath.endsWith(".sh")
          ? "100755"
          : "100644";
      const remoteSha = remoteBlobMap.get(file.relPath);
      if (remoteSha && remoteSha === localSha) {
        skippedUnchanged++;
        treeEntries.push({ path: file.relPath, mode, type: "blob", sha: remoteSha });
      } else if (isTextFileForInlineGitTree(file.relPath, buf)) {
        uploadedFilesCount++;
        treeEntries.push({
          path: file.relPath,
          mode,
          type: "blob",
          content: buf.toString("utf8"),
        });
      } else {
        uploadedFilesCount++;
        binaryFilesToUpload.push({
          relPath: file.relPath,
          mode,
          contentBase64: buf.toString("base64"),
        });
      }
    }

    // Sequential upload ONLY for changed binary files to respect secondary rate limits
    for (let idx = 0; idx < binaryFilesToUpload.length; idx++) {
      const item = binaryFilesToUpload[idx];
      if (idx > 0) await new Promise((r) => setTimeout(r, 350));
      const blobRes = await ghApiRequest<{ sha: string; message?: string }>(
        token,
        `/repos/${cleanSlug}/git/blobs`,
        {
          method: "POST",
          body: JSON.stringify({
            content: item.contentBase64,
            encoding: "base64",
          }),
        }
      );
      if (blobRes.status < 200 || blobRes.status >= 300 || !blobRes.data?.sha) {
        throw new Error(
          formatGithubApiError(blobRes, `فشل رفع الملف ${item.relPath} إلى بيئة البناء.`)
        );
      }
      treeEntries.push({
        path: item.relPath,
        mode: item.mode,
        type: "blob",
        sha: blobRes.data.sha,
      });
    }

    finalCommitSha = baseCommitSha;
    if (uploadedFilesCount > 0) {
      const newTreeRes = await ghApiRequest<{ sha: string; message?: string }>(
        token,
        `/repos/${cleanSlug}/git/trees`,
        {
          method: "POST",
          body: JSON.stringify({
            base_tree: baseTreeSha,
            tree: treeEntries,
          }),
        }
      );
      if (newTreeRes.status < 200 || newTreeRes.status >= 300 || !newTreeRes.data?.sha) {
        throw new Error(formatGithubApiError(newTreeRes, "فشل إنشاء شجرة التحديثات على GitHub."));
      }

      const newCommitRes = await ghApiRequest<{ sha: string; message?: string }>(
        token,
        `/repos/${cleanSlug}/git/commits`,
        {
          method: "POST",
          body: JSON.stringify({
            message: commitMsg,
            tree: newTreeRes.data.sha,
            parents: [baseCommitSha],
          }),
        }
      );
      if (newCommitRes.status < 200 || newCommitRes.status >= 300 || !newCommitRes.data?.sha) {
        throw new Error(formatGithubApiError(newCommitRes, "فشل حفظ التعديل في المستودع السحابي."));
      }

      const updateRefRes = await ghApiRequest(
        token,
        `/repos/${cleanSlug}/git/refs/heads/${encodeURIComponent(branch)}`,
        {
          method: "PATCH",
          body: JSON.stringify({
            sha: newCommitRes.data.sha,
            force: true,
          }),
        }
      );
      if (updateRefRes.status < 200 || updateRefRes.status >= 300) {
        throw new Error(formatGithubApiError(updateRefRes, "فشل تحديث الفرع الرئيسي بالملفات الجديدة."));
      }
      finalCommitSha = newCommitRes.data.sha;
    }
  }

  let dispatchedWorkflow: string | null = null;
  if (options.target !== "sync_only") {
    const accountRestriction = await detectGithubAccountRestriction({
      username: resolvedUsername || owner,
      rateLimitLimit: repoRes.rateLimitLimit,
    });
    if (accountRestriction.accountFlagged) {
      throw new Error(
        `تم رفع الكود إلى المستودع (${cleanSlug})، لكن GitHub أوقف خوادم البناء Actions على الحساب (@${resolvedUsername || owner}) لأن الحساب مقيّد حالياً (${accountRestriction.rateLimitLimit ?? 60} طلب/ساعة وصفحة الحساب العامة غير متاحة). لهذا تظهر رسالة «Unable to enable Actions» وتبقى Releases فارغة. الحل: اربط رمز GitHub من حساب آخر سليم في الإعدادات المتقدمة أو قدّم طلباً لفك التقييد في support.github.com/contact/account.`
      );
    }

    // Dynamically ensure a single permanent Android Release Keystore is locked in GitHub Secrets
    // (never overwrites existing permanent secrets on GitHub after a server restart)
    if (options.target === "android" || options.target === "all") {
      try {
        await ensureAndSyncAndroidKeystoreToGithub({ token, repoSlug: cleanSlug });
      } catch (ksErr: any) {
        console.warn("Android permanent keystore auto-sync warning:", ksErr?.message || ksErr);
      }
    }

    dispatchedWorkflow = CLOUD_WORKFLOW_MAP[options.target];
    let dispatchOk = triggeredViaGitTag;
    let dispatchError = "";

    if (!dispatchOk) {
      // Proactively ensure Actions is enabled and permissions set to write
      try {
        await ghApiRequest(token, `/repos/${cleanSlug}/actions/permissions`, {
          method: "PUT",
          body: JSON.stringify({ enabled: true, allowed_actions: "all" }),
        });
        await ghApiRequest(token, `/repos/${cleanSlug}/actions/permissions/workflow`, {
          method: "PUT",
          body: JSON.stringify({
            default_workflow_permissions: "write",
            can_approve_pull_request_reviews: true,
          }),
        });
      } catch {}

      const dispatchDelaysMs = [1200, 1800, 2200, 2500];
      for (let attempt = 0; attempt < dispatchDelaysMs.length; attempt++) {
        if (attempt > 0 || uploadedFilesCount > 0) {
          await new Promise((r) => setTimeout(r, dispatchDelaysMs[attempt]));
        }
        const dispRes = await ghApiRequest<{ message?: string }>(
          token,
          `/repos/${cleanSlug}/actions/workflows/${encodeURIComponent(dispatchedWorkflow)}/dispatches`,
          {
            method: "POST",
            body: JSON.stringify({ ref: branch }),
          }
        );
        if (dispRes.status === 204 || (dispRes.status >= 200 && dispRes.status < 300)) {
          dispatchOk = true;
          break;
        }

        const rawErr = String((dispRes.data as any)?.message || dispRes.rawText || "");
        // Retry after explicitly enabling Actions permissions (never silently change repo visibility from private to public)
        if (
          (dispRes.status === 403 || dispRes.status === 422) &&
          (rawErr.toLowerCase().includes("action") || rawErr.toLowerCase().includes("disabled"))
        ) {
          try {
            await ghApiRequest(token, `/repos/${cleanSlug}/actions/permissions`, {
              method: "PUT",
              body: JSON.stringify({ enabled: true, allowed_actions: "all" }),
            });
            await ghApiRequest(token, `/repos/${cleanSlug}/actions/permissions/workflow`, {
              method: "PUT",
              body: JSON.stringify({
                default_workflow_permissions: "write",
                can_approve_pull_request_reviews: true,
              }),
            });
            const retryRes = await ghApiRequest(
              token,
              `/repos/${cleanSlug}/actions/workflows/${encodeURIComponent(dispatchedWorkflow)}/dispatches`,
              { method: "POST", body: JSON.stringify({ ref: branch }) }
            );
            if (retryRes.status === 204 || (retryRes.status >= 200 && retryRes.status < 300)) {
              dispatchOk = true;
              break;
            }
          } catch {}
        }

        dispatchError = formatGithubApiError(dispRes, `HTTP ${dispRes.status}`);
        // If REST dispatch is rate-limited (403/429) or still indexing (404), break out to zero-API Git Tag fallback immediately
        if (dispRes.status === 403 || dispRes.status === 429) {
          restApiRateLimited = true;
          break;
        }
        if (dispRes.status !== 404) break;
      }
    }

    // Zero-REST-API Git Tag Fallback Trigger (works 100% even when REST rate limit is 0!)
    if (!dispatchOk && triggerTagName) {
      const tagRes = await pushBuildTriggerTagViaGit({
        token,
        repoSlug: cleanSlug,
        branch,
        tagName: triggerTagName,
      });
      if (tagRes.ok) {
        dispatchOk = true;
        triggeredViaGitTag = true;
      } else if (!dispatchError) {
        dispatchError = tagRes.error || "تعذر دفع وسم التشغيل السحابي.";
      }
    }

    if (!dispatchOk) {
      throw new Error(
        `تمت مزامنة الكود بنجاح لكن تعذر تشغيل البناء (${dispatchedWorkflow}): ${dispatchError}`
      );
    }
  }

  const actionsUrl = `https://github.com/${cleanSlug}/actions`;
  return {
    ok: true,
    repoSlug: cleanSlug,
    repoUrl,
    createdRepo,
    uploadedFiles: uploadedFilesCount,
    skippedUnchanged,
    totalFiles: projectFiles.length,
    commitSha: finalCommitSha,
    dispatchedWorkflow,
    actionsUrl,
    versionSnapshot,
    message: dispatchedWorkflow
      ? triggeredViaGitTag
        ? `تمت ترقية الإصدار إلى v${versionSnapshot.version} ورفع الكود وبدء البناء السحابي (${dispatchedWorkflow}) تلقائياً عبر Git بنجاح (دون استهلاك حصة REST API)!`
        : `تمت ترقية الإصدار إلى v${versionSnapshot.version} ورفع ${uploadedFilesCount} ملف وبدء البناء السحابي (${dispatchedWorkflow}) تلقائياً!`
      : `تمت ترقية الإصدار إلى v${versionSnapshot.version} ومزامنة ${uploadedFilesCount} ملف بنجاح (وتخطي ${skippedUnchanged} ملف مطابق).`,
  };
}

export async function getCloudBuildStatus(options: {
  token: string;
  repoSlug: string;
}): Promise<CloudBuildStatusResponse> {
  const token = resolveEffectiveCloudToken(options.token);
  if (!token) {
    throw new Error("يرجى إدخال GitHub Token أولاً.");
  }
  const cleanSlug = validateRepoSlugOrThrow(options.repoSlug);
  const owner = cleanSlug.split("/")[0];
  const repoUrl = `https://github.com/${cleanSlug}`;
  const actionsUrl = `${repoUrl}/actions`;
  const releasesUrl = `${repoUrl}/releases`;

  const [runsRes, artifactsRes, releasesRes, repoRes, permsRes] = await Promise.all([
    ghApiRequest<{ workflow_runs?: any[] }>(
      token,
      `/repos/${cleanSlug}/actions/runs?per_page=12`
    ),
    ghApiRequest<{ artifacts?: any[] }>(
      token,
      `/repos/${cleanSlug}/actions/artifacts?per_page=30`
    ),
    ghApiRequest<any[]>(
      token,
      `/repos/${cleanSlug}/releases?per_page=12`
    ).catch(() => null),
    ghApiRequest<{ private: boolean; html_url?: string; default_branch?: string }>(
      token,
      `/repos/${cleanSlug}`
    ).catch(() => null),
    ghApiRequest<{ enabled: boolean }>(
      token,
      `/repos/${cleanSlug}/actions/permissions`
    ).catch(() => null),
  ]);

  const effectiveRateLimit = runsRes.rateLimitLimit ?? repoRes?.rateLimitLimit ?? null;
  const restriction = await detectGithubAccountRestriction({
    username: owner,
    rateLimitLimit: effectiveRateLimit,
  });

  const rawReleases = Array.isArray(releasesRes?.data) ? releasesRes!.data : [];
  const releaseAssets: CloudReleaseAssetInfo[] = [];
  for (const rel of rawReleases) {
    if (rel?.draft) continue;
    const tagName = String(rel?.tag_name || "");
    const assetsList = Array.isArray(rel?.assets) ? rel.assets : [];
    for (const asset of assetsList) {
      const name = String(asset?.name || "");
      if (!name) continue;
      releaseAssets.push({
        id: Number(asset.id),
        name,
        sizeInBytes: Number(asset.size || 0),
        createdAt: String(asset.updated_at || asset.created_at || rel.published_at || ""),
        tagName,
        browserDownloadUrl: String(asset.browser_download_url || ""),
        apiUrl: String(asset.url || ""),
        platformKind: classifyCloudArtifactKind(name),
      });
    }
  }

  if (runsRes.status === 403 || runsRes.status === 429) {
    return {
      ok: true,
      repoSlug: cleanSlug,
      repoUrl,
      actionsUrl,
      releasesUrl,
      isPrivate: Boolean(repoRes?.data?.private ?? false),
      actionsEnabled: restriction.accountFlagged ? false : true,
      actionsMayBeDisabled: restriction.accountFlagged,
      accountFlagged: restriction.accountFlagged,
      accountFlaggedReason: restriction.accountFlaggedReason,
      rateLimitLimit: restriction.rateLimitLimit,
      publicProfile404: restriction.publicProfile404,
      defaultBranch: "main",
      runs: [],
      artifacts: [],
      releaseAssets,
      rateLimited: true,
      rateLimitMessage: restriction.accountFlagged
        ? restriction.accountFlaggedReason
        : formatGithubApiError(
            runsRes,
            "تم تجاوز حد استعلامات GitHub مؤقتاً. يمكنك فتح صفحة الإصدارات أو سجل Actions مباشرة لتنزيل ملف APK المبني."
          ),
    };
  }
  if (runsRes.status < 200 || runsRes.status >= 300) {
    throw new Error(formatGithubApiError(runsRes, "تعذر قراءة حالة مستودع البناء السحابي."));
  }

  const classifyJobPlatformKind = (
    name: string
  ): "android" | "windows" | "ios" | "publish" | "other" => {
    const lower = name.toLowerCase();
    if (lower.includes("publish") || lower.includes("release")) return "publish";
    if (lower.includes("android") || lower.includes("apk")) return "android";
    if (lower.includes("windows") || lower.includes("exe")) return "windows";
    if (lower.includes("ios") || lower.includes("ipa")) return "ios";
    return "other";
  };

  const rawRuns = Array.isArray(runsRes.data?.workflow_runs) ? runsRes.data.workflow_runs : [];
  let activeJobFetches = 0;
  let buildAllJobFetches = 0;
  const runs: CloudBuildRunInfo[] = await Promise.all(
    rawRuns.slice(0, 12).map(async (run) => {
      let steps: CloudBuildStepInfo[] | undefined = undefined;
      let jobs: CloudBuildRunJobSummary[] | undefined = undefined;
      const wfHint = `${run.path || ""} ${run.name || run.display_title || ""}`.toLowerCase();
      const isBuildAllRun = wfHint.includes("build-all");
      const isRunActive =
        run.status === "in_progress" || run.status === "queued" || run.status === "waiting";
      const shouldFetchJobs =
        (isRunActive && activeJobFetches < 4) ||
        (isBuildAllRun && !isRunActive && buildAllJobFetches < 5);
      if (shouldFetchJobs) {
        if (isRunActive) activeJobFetches++;
        else buildAllJobFetches++;
        const jobsRes = await ghApiRequest<{ jobs?: Array<any> }>(
          token,
          `/repos/${cleanSlug}/actions/runs/${run.id}/jobs`
        ).catch(() => null);
        const firstJobs = Array.isArray(jobsRes?.data?.jobs) ? jobsRes!.data!.jobs! : [];
        if (firstJobs.length > 0) {
          jobs = firstJobs.map((j) => {
            const jSteps = Array.isArray(j.steps) ? j.steps : [];
            const mappedSteps: CloudBuildStepInfo[] = jSteps.map((s: any) => ({
              name: String(s.name || ""),
              status: String(s.status || ""),
              conclusion: s.conclusion ? String(s.conclusion) : null,
              number: Number(s.number || 0),
            }));
            const failedStep = mappedSteps.find(
              (s) => s.conclusion && s.conclusion !== "success" && s.conclusion !== "skipped"
            );
            const jName = String(j.name || "Job");
            return {
              id: Number(j.id),
              name: jName,
              status: String(j.status || ""),
              conclusion: j.conclusion ? String(j.conclusion) : null,
              failedStepName: failedStep ? failedStep.name : null,
              platformKind: classifyJobPlatformKind(jName),
              startedAt: j.started_at ? String(j.started_at) : undefined,
              completedAt: j.completed_at ? String(j.completed_at) : undefined,
              steps: isRunActive ? mappedSteps : undefined,
            };
          });
          if (isRunActive) {
            steps = firstJobs.flatMap((j) =>
              (Array.isArray(j.steps) ? j.steps : []).map((s: any) => ({
                name: String(s.name || ""),
                status: String(s.status || ""),
                conclusion: s.conclusion ? String(s.conclusion) : null,
                number: Number(s.number || 0),
              }))
            );
          }
        }
      }
      return {
        id: Number(run.id),
        name: String(run.name || run.display_title || "Cloud Build"),
        workflowPath: String(run.path || ""),
        status: String(run.status || "queued"),
        conclusion: run.conclusion ? String(run.conclusion) : null,
        createdAt: String(run.created_at || ""),
        updatedAt: String(run.updated_at || ""),
        htmlUrl: String(run.html_url || actionsUrl),
        steps,
        jobs,
      };
    })
  );

  const rawArtifacts = Array.isArray(artifactsRes.data?.artifacts) ? artifactsRes.data.artifacts : [];
  const artifacts: CloudBuildArtifactInfo[] = rawArtifacts
    .filter((a) => !a.expired)
    .map((a) => ({
      id: Number(a.id),
      name: String(a.name || "artifact"),
      sizeInBytes: Number(a.size_in_bytes || 0),
      createdAt: String(a.created_at || ""),
      expiresAt: String(a.expires_at || ""),
      workflowRunId: a.workflow_run?.id ? Number(a.workflow_run.id) : null,
      expired: Boolean(a.expired),
      platformKind: classifyCloudArtifactKind(String(a.name || "")),
    }));

  const firstHeadRepo = rawRuns[0]?.repository;
  const isPrivate = Boolean(repoRes?.data?.private ?? (firstHeadRepo?.private ?? true));
  const actionsEnabled = restriction.accountFlagged ? false : (permsRes?.data?.enabled ?? true);
  const actionsMayBeDisabled = restriction.accountFlagged || (isPrivate && rawRuns.length === 0);

  // Keep local multi-platform manifests dynamically aligned with the highest published GitHub release
  let highestPublishedReleaseVer = "";
  for (const rel of rawReleases) {
    if (rel?.draft) continue;
    const v = extractSemverFromTag(rel?.tag_name);
    if (v && (!highestPublishedReleaseVer || compareSemverNumbers(v, highestPublishedReleaseVer) > 0)) {
      highestPublishedReleaseVer = v;
    }
  }
  if (highestPublishedReleaseVer) {
    try {
      syncMultiPlatformVersionIfNewer(highestPublishedReleaseVer);
    } catch {}
  }

  return {
    ok: true,
    repoSlug: cleanSlug,
    repoUrl: repoRes?.data?.html_url || firstHeadRepo?.html_url || repoUrl,
    actionsUrl,
    releasesUrl,
    isPrivate,
    actionsEnabled,
    actionsMayBeDisabled,
    accountFlagged: restriction.accountFlagged,
    accountFlaggedReason: restriction.accountFlaggedReason,
    rateLimitLimit: restriction.rateLimitLimit,
    publicProfile404: restriction.publicProfile404,
    defaultBranch: String(repoRes?.data?.default_branch || rawRuns[0]?.head_branch || "main"),
    runs,
    artifacts,
    releaseAssets,
  };
}

export async function downloadCloudReleaseAssetPayload(options: {
  token?: string;
  repoSlug: string;
  assetId: number;
  fallbackFilename?: string;
}): Promise<{ buffer: Buffer; filename: string; contentType: string }> {
  const token = resolveEffectiveCloudToken(options.token);
  const cleanSlug = validateRepoSlugOrThrow(options.repoSlug);
  const apiUrl = `https://api.github.com/repos/${cleanSlug}/releases/assets/${Number(options.assetId)}`;

  const metaHeaders: Record<string, string> = {
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
    "User-Agent": "Andrew-Tailor-Cloud-Builder",
  };
  if (token) {
    metaHeaders.Authorization = `Bearer ${token}`;
  }

  let metaData: { name?: string; content_type?: string; browser_download_url?: string } | null = null;
  try {
    const mRes = await fetchWithTimeout(apiUrl, { method: "GET", headers: metaHeaders }, 30000);
    if (mRes.ok) {
      metaData = (await mRes.json().catch(() => null)) as any;
    }
  } catch {}

  const resolvedName = sanitizeDownloadFilename(
    metaData?.name || options.fallbackFilename || "",
    `andrew-release-asset-${Number(options.assetId)}`
  );

  const downloadHeaders: Record<string, string> = {
    Accept: "application/octet-stream",
    "X-GitHub-Api-Version": "2022-11-28",
    "User-Agent": "Andrew-Tailor-Cloud-Builder",
  };
  if (token) {
    downloadHeaders.Authorization = `Bearer ${token}`;
  }

  const initRes = await fetchWithTimeout(
    apiUrl,
    {
      method: "GET",
      redirect: "manual",
      headers: downloadHeaders,
    },
    120000
  );

  let binRes: Response;
  if (initRes.status >= 300 && initRes.status < 400) {
    const location = initRes.headers.get("location");
    if (!location || !isAllowedGithubDownloadUrl(location)) {
      throw new Error("تعذر التحقق من أمان رابط تنزيل الملف من خادم الإصدارات.");
    }
    binRes = await fetchWithTimeout(location, { method: "GET" }, 120000);
  } else {
    binRes = initRes;
  }

  if (
    !binRes.ok &&
    metaData?.browser_download_url &&
    isAllowedGithubDownloadUrl(metaData.browser_download_url)
  ) {
    binRes = await fetchWithTimeout(
      metaData.browser_download_url,
      {
        method: "GET",
        headers: { "User-Agent": "Andrew-Tailor-Cloud-Builder" },
      },
      120000
    );
  }

  if (!binRes.ok) {
    if (!token && (binRes.status === 401 || binRes.status === 404)) {
      throw new Error("المستودع خاص أو يتطلب GitHub Token لتنزيل ملف التحديث.");
    }
    throw new Error(`فشل تنزيل ملف التثبيت من الإصدار السحابي (${binRes.status}).`);
  }

  const buffer = Buffer.from(await binRes.arrayBuffer());
  const lower = resolvedName.toLowerCase();
  const contentType = lower.endsWith(".apk")
    ? "application/vnd.android.package-archive"
    : lower.endsWith(".exe")
      ? "application/vnd.microsoft.portable-executable"
      : lower.endsWith(".ipa")
        ? "application/octet-stream"
        : metaData?.content_type || "application/zip";

  return {
    buffer,
    filename: resolvedName,
    contentType,
  };
}

export async function downloadCloudBuildArtifactPayload(options: {
  token: string;
  repoSlug: string;
  artifactId: number;
  extractSingle?: boolean;
}): Promise<{ buffer: Buffer; filename: string; contentType: string }> {
  const token = resolveEffectiveCloudToken(options.token);
  if (!token) {
    throw new Error("يرجى إدخال GitHub Token أولاً.");
  }
  const cleanSlug = validateRepoSlugOrThrow(options.repoSlug);
  const artifactUrl = `https://api.github.com/repos/${cleanSlug}/actions/artifacts/${Number(options.artifactId)}/zip`;

  const initRes = await fetchWithTimeout(
    artifactUrl,
    {
      method: "GET",
      redirect: "manual",
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: `Bearer ${token}`,
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "Andrew-Tailor-Cloud-Builder",
      },
    },
    120000
  );

  let zipRes: Response;
  if (initRes.status >= 300 && initRes.status < 400) {
    const location = initRes.headers.get("location");
    if (!location || !isAllowedGithubDownloadUrl(location)) {
      throw new Error("تعذر التحقق من أمان رابط تنزيل الحزمة من خادم البناء.");
    }
    zipRes = await fetchWithTimeout(location, { method: "GET" }, 120000);
  } else {
    zipRes = initRes;
  }

  if (!zipRes.ok) {
    throw new Error(`فشل تنزيل حزمة البناء من السحابة (${zipRes.status}).`);
  }

  const zipBuffer = Buffer.from(await zipRes.arrayBuffer());

  if (options.extractSingle !== false) {
    try {
      const unpacked = unzipSync(new Uint8Array(zipBuffer));
      const fileEntries = Object.entries(unpacked).filter(
        ([entryName, bytes]) => !entryName.endsWith("/") && !entryName.startsWith("__MACOSX/") && bytes && bytes.byteLength > 0
      );
      const hasRootIndexHtml = fileEntries.some(([n]) => {
        const lower = n.replace(/\\/g, "/").toLowerCase();
        return lower === "index.html" || lower.endsWith("/index.html");
      });
      const installerEntry =
        fileEntries.find(([n]) => /setup.*\.exe$/i.test(n)) ||
        fileEntries.find(([n]) => /\.(apk|exe|ipa)$/i.test(n)) ||
        (!hasRootIndexHtml
          ? fileEntries.find(([n]) => /andrew_app_update_package\.zip$/i.test(n)) ||
            fileEntries.find(([n]) => /\.zip$/i.test(n) && fileEntries.length <= 3)
          : null) ||
        (fileEntries.length === 1 ? fileEntries[0] : null);

      if (installerEntry) {
        const [entryName, entryBytes] = installerEntry;
        const baseName = sanitizeDownloadFilename(
          entryName,
          `andrew-cloud-artifact-${Number(options.artifactId)}`
        );
        const lower = baseName.toLowerCase();
        const contentType = lower.endsWith(".apk")
          ? "application/vnd.android.package-archive"
          : lower.endsWith(".exe")
            ? "application/vnd.microsoft.portable-executable"
            : lower.endsWith(".ipa")
              ? "application/octet-stream"
              : "application/zip";
        return {
          buffer: Buffer.from(entryBytes),
          filename: baseName,
          contentType,
        };
      }
    } catch {
      // Fallback to raw zip response if unpacking fails
    }
  }

  return {
    buffer: zipBuffer,
    filename: `andrew-cloud-artifact-${options.artifactId}.zip`,
    contentType: "application/zip",
  };
}

export async function setCloudRepoVisibility(options: {
  token: string;
  repoSlug: string;
  isPrivate: boolean;
}): Promise<{ ok: boolean; repoSlug: string; isPrivate: boolean; message: string }> {
  const token = resolveEffectiveCloudToken(options.token);
  if (!token) throw new Error("يرجى إدخال رمز GitHub Token أولاً.");
  const cleanSlug = validateRepoSlugOrThrow(options.repoSlug);

  const res = await ghApiRequest<{ private: boolean }>(token, `/repos/${cleanSlug}`, {
    method: "PATCH",
    body: JSON.stringify({ private: options.isPrivate }),
  });
  if (res.status < 200 || res.status >= 300 || !res.data) {
    throw new Error(formatGithubApiError(res, "تعذر تغيير حالة خصوصية المستودع على GitHub."));
  }

  // If set to public, ensure Actions permissions are enabled as well
  if (!options.isPrivate) {
    try {
      await ghApiRequest(token, `/repos/${cleanSlug}/actions/permissions`, {
        method: "PUT",
        body: JSON.stringify({ enabled: true, allowed_actions: "all" }),
      });
      await ghApiRequest(token, `/repos/${cleanSlug}/actions/permissions/workflow`, {
        method: "PUT",
        body: JSON.stringify({
          default_workflow_permissions: "write",
          can_approve_pull_request_reviews: true,
        }),
      });
    } catch {}
  }

  const isNowPrivate = Boolean(res.data.private);
  return {
    ok: true,
    repoSlug: cleanSlug,
    isPrivate: isNowPrivate,
    message: isNowPrivate
      ? "تم تحويل المستودع إلى خاص (Private). ملاحظة: قد يتطلب تشغيل Actions بطاقة بنكية مسجلة في حساب GitHub."
      : "تم تحويل المستودع إلى عام (Public) بنجاح! خوادم البناء (Actions) وصفحة التحميل (Releases) مفتوحة الآن مجاناً ١٠٠٪ بدون أي بطاقة.",
  };
}

export async function enableCloudRepoActionsAndPermissions(options: {
  token: string;
  repoSlug: string;
}): Promise<{ ok: boolean; repoSlug: string; actionsEnabled: boolean; message: string }> {
  const token = resolveEffectiveCloudToken(options.token);
  if (!token) throw new Error("يرجى إدخال رمز GitHub Token أولاً.");
  const cleanSlug = validateRepoSlugOrThrow(options.repoSlug);

  const actPermRes = await ghApiRequest(token, `/repos/${cleanSlug}/actions/permissions`, {
    method: "PUT",
    body: JSON.stringify({ enabled: true, allowed_actions: "all" }),
  });
  if (actPermRes.status < 200 || actPermRes.status >= 300) {
    throw new Error(formatGithubApiError(actPermRes, "تعذر تفعيل خوادم GitHub Actions عبر API."));
  }

  await ghApiRequest(token, `/repos/${cleanSlug}/actions/permissions/workflow`, {
    method: "PUT",
    body: JSON.stringify({
      default_workflow_permissions: "write",
      can_approve_pull_request_reviews: true,
    }),
  }).catch(() => null);

  return {
    ok: true,
    repoSlug: cleanSlug,
    actionsEnabled: true,
    message: "تم تفعيل خوادم GitHub Actions وصلاحيات كتابة الإصدارات (Releases) بنجاح!",
  };
}

export async function fixAndEnableCloudRepoActions(options: {
  token: string;
  repoSlug: string;
  makePublic?: boolean;
  triggerBuild?: boolean;
}): Promise<{
  ok: boolean;
  repoSlug: string;
  isPrivate: boolean;
  actionsEnabled: boolean;
  triggered: boolean;
  message: string;
}> {
  const token = resolveEffectiveCloudToken(options.token);
  if (!token) throw new Error("يرجى إدخال رمز GitHub Token أولاً.");
  const cleanSlug = validateRepoSlugOrThrow(options.repoSlug);
  const owner = cleanSlug.split("/")[0];

  let isPrivate = false;
  let observedLimit: number | null = null;
  // 1. If makePublic is requested (defaults to true), switch repo to Public
  if (options.makePublic !== false) {
    const patchRes = await ghApiRequest<{ private: boolean }>(token, `/repos/${cleanSlug}`, {
      method: "PATCH",
      body: JSON.stringify({ private: false }),
    });
    observedLimit = patchRes.rateLimitLimit;
    if (patchRes.status === 200 && patchRes.data) {
      isPrivate = Boolean(patchRes.data.private);
    }
  } else {
    const getRes = await ghApiRequest<{ private: boolean }>(token, `/repos/${cleanSlug}`);
    observedLimit = getRes.rateLimitLimit;
    if (getRes.status === 200 && getRes.data) {
      isPrivate = Boolean(getRes.data.private);
    }
  }

  const restriction = await detectGithubAccountRestriction({
    username: owner,
    rateLimitLimit: observedLimit,
  });
  if (restriction.accountFlagged) {
    throw new Error(
      restriction.accountFlaggedReason ||
        `تعذر تفعيل خوادم Actions لأن حساب GitHub (@${owner}) مقيّد حالياً. اربط رمز لحساب GitHub آخر سليم أو اطلب فك التقييد من support.github.com/contact/account.`
    );
  }

  // 2. Enable Actions permissions
  const actPermRes = await ghApiRequest(token, `/repos/${cleanSlug}/actions/permissions`, {
    method: "PUT",
    body: JSON.stringify({ enabled: true, allowed_actions: "all" }),
  });

  // 3. Set workflow permissions to write
  await ghApiRequest(token, `/repos/${cleanSlug}/actions/permissions/workflow`, {
    method: "PUT",
    body: JSON.stringify({
      default_workflow_permissions: "write",
      can_approve_pull_request_reviews: true,
    }),
  }).catch(() => null);

  // 4. Optionally trigger build workflow immediately
  let triggered = false;
  let triggerMsg = "";
  if (options.triggerBuild !== false) {
    let branch = "main";
    const repoInfo = await ghApiRequest<{ default_branch: string }>(token, `/repos/${cleanSlug}`);
    if (repoInfo.data?.default_branch) branch = repoInfo.data.default_branch;

    const dispRes = await ghApiRequest(
      token,
      `/repos/${cleanSlug}/actions/workflows/build-all-platforms.yml/dispatches`,
      {
        method: "POST",
        body: JSON.stringify({ ref: branch }),
      }
    );
    if (dispRes.status === 204 || (dispRes.status >= 200 && dispRes.status < 300)) {
      triggered = true;
      triggerMsg = "وتم إطلاق بناء جميع المنصات (APK + EXE + IPA) بنجاح!";
    } else {
      const snap = getMultiPlatformVersions();
      const appVer = snap.version || "1.0.0";
      const tag = `build-all-v${appVer}-${Date.now().toString(36)}`;
      const tagRes = await pushBuildTriggerTagViaGit({
        token,
        repoSlug: cleanSlug,
        branch,
        tagName: tag,
      });
      if (tagRes.ok) {
        triggered = true;
        triggerMsg = "وتم إطلاق البناء السحابي عبر وسم Git بنجاح!";
      }
    }
  }

  const actionsEnabled = actPermRes.status >= 200 && actPermRes.status < 300;
  const statusDesc = isPrivate
    ? "تم تفعيل خوادم GitHub Actions للمستودع الخاص"
    : "تم تحويل المستودع إلى عام (Public) بنجاح وتفعيل خوادم GitHub Actions المجانية وصلاحيات النشر";

  return {
    ok: true,
    repoSlug: cleanSlug,
    isPrivate,
    actionsEnabled,
    triggered,
    message: `${statusDesc}. ${triggerMsg}`,
  };
}

let cachedServerIdentity: { tokenHash: string; username: string; defaultRepoSlug: string; resolvedAt: number } | null = null;

async function resolveCachedServerIdentity(
  token: string
): Promise<{ username: string; defaultRepoSlug: string } | null> {
  const hash = crypto.createHash("sha256").update(token).digest("hex").slice(0, 12);
  if (
    cachedServerIdentity &&
    cachedServerIdentity.tokenHash === hash &&
    Date.now() - cachedServerIdentity.resolvedAt < 30 * 60 * 1000
  ) {
    return {
      username: cachedServerIdentity.username,
      defaultRepoSlug: cachedServerIdentity.defaultRepoSlug,
    };
  }
  try {
    const userRes = await ghApiRequest<{ login: string }>(token, "/user");
    const login = userRes.data?.login;
    if (login) {
      const slug = `${login}/andrew-tailor-app`;
      cachedServerIdentity = {
        tokenHash: hash,
        username: login,
        defaultRepoSlug: slug,
        resolvedAt: Date.now(),
      };
      return { username: login, defaultRepoSlug: slug };
    }
  } catch {}
  return null;
}

export async function checkGithubOtaUpdates(options: {
  token?: string;
  repoSlug?: string;
}): Promise<GithubOtaCheckResponse> {
  const token = resolveEffectiveCloudToken(options.token);
  let cleanSlug = normalizeGithubRepoSlug(options.repoSlug || "");
  if (!cleanSlug || !cleanSlug.includes("/")) {
    if (!token) {
      throw new Error("يرجى إدخال اسم المستودع أو رمز GitHub لفحص التحديثات.");
    }
    const id = await resolveCachedServerIdentity(token);
    if (!id) {
      throw new Error("تعذر تحديد حساب GitHub من الرمز. يرجى التأكد من صلاحية الرمز.");
    }
    cleanSlug = cleanSlug ? `${id.username}/${cleanSlug}` : id.defaultRepoSlug;
  }
  cleanSlug = validateRepoSlugOrThrow(cleanSlug);

  const repoUrl = `https://github.com/${cleanSlug}`;
  const releasesUrl = `${repoUrl}/releases`;
  const headers: Record<string, string> = {
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
    "User-Agent": "Andrew-Tailor-Cloud-Builder",
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const fetchGh = async <T = any>(apiPath: string) => {
    const res = await fetchWithTimeout(`https://api.github.com${apiPath}`, { headers }, 30000);
    const text = await res.text();
    let data: T | null = null;
    try {
      data = text ? (JSON.parse(text) as T) : null;
    } catch {}
    return { status: res.status, data };
  };

  const [repoRes, releasesRes, artifactsRes] = await Promise.all([
    fetchGh<{ private?: boolean; html_url?: string }>(`/repos/${cleanSlug}`).catch(() => null),
    fetchGh<any[]>(`/repos/${cleanSlug}/releases?per_page=10`).catch(() => null),
    token ? fetchGh<{ artifacts?: any[] }>(`/repos/${cleanSlug}/actions/artifacts?per_page=15`).catch(() => null) : Promise.resolve(null),
  ]);

  if (releasesRes && (releasesRes.status === 403 || releasesRes.status === 429)) {
    return {
      ok: true,
      repoSlug: cleanSlug,
      repoUrl,
      releasesUrl,
      isPrivate: Boolean(repoRes?.data?.private),
      latestVersion: "",
      tagName: "",
      publishedAt: "",
      releaseNotes: "",
      remoteMeta: null,
      otaReleaseAsset: null,
      otaArtifact: null,
      apkAsset: null,
      exeAsset: null,
      ipaAsset: null,
      apkArtifact: null,
      exeArtifact: null,
      ipaArtifact: null,
      rateLimited: true,
      message: "تم تجاوز حد طلبات GitHub مؤقتاً. حاول بعد دقيقة أو افتح صفحة الإصدارات مباشرة.",
    };
  }

  const getRelEffectiveTs = (rel: any): number => {
    let maxTs = Date.parse(String(rel?.published_at || rel?.created_at || "")) || 0;
    const assets = Array.isArray(rel?.assets) ? rel.assets : [];
    for (const a of assets) {
      const aTs = Date.parse(String(a?.updated_at || a?.created_at || "")) || 0;
      if (aTs > maxTs) maxTs = aTs;
    }
    return maxTs;
  };
  const rawReleases = (Array.isArray(releasesRes?.data) ? releasesRes!.data : [])
    .filter((r) => !r.draft)
    .sort((a, b) => getRelEffectiveTs(b) - getRelEffectiveTs(a));
  let latestRel: any = rawReleases[0] || null;
  let otaReleaseAsset: CloudReleaseAssetInfo | null = null;
  let metaReleaseAssetId: number | null = null;
  let apkAsset: CloudReleaseAssetInfo | null = null;
  let exeAsset: CloudReleaseAssetInfo | null = null;
  let ipaAsset: CloudReleaseAssetInfo | null = null;

  for (const rel of rawReleases) {
    const tag = String(rel?.tag_name || "");
    const assets = Array.isArray(rel?.assets) ? rel.assets : [];
    let metaInThisRel: number | null = null;
    let otaFoundInThisRel = false;
    for (const asset of assets) {
      const name = String(asset?.name || "");
      const lower = name.toLowerCase();
      const mapped: CloudReleaseAssetInfo = {
        id: Number(asset.id),
        name,
        sizeInBytes: Number(asset.size || 0),
        createdAt: String(asset.updated_at || asset.created_at || rel.published_at || ""),
        tagName: tag,
        browserDownloadUrl: String(asset.browser_download_url || ""),
        apiUrl: String(asset.url || ""),
        platformKind: classifyCloudArtifactKind(name),
      };
      if (lower === "andrew_app_update_meta.json") {
        metaInThisRel = Number(asset.id);
      } else if (lower === "andrew_app_update_package.zip" && !otaReleaseAsset) {
        otaReleaseAsset = mapped;
        otaFoundInThisRel = true;
        latestRel = rel;
      } else if (lower.endsWith(".apk") && !apkAsset) {
        apkAsset = mapped;
      } else if (lower.endsWith(".exe") && !exeAsset) {
        exeAsset = mapped;
      } else if (lower.endsWith(".ipa") && !ipaAsset) {
        ipaAsset = mapped;
      }
    }
    if (otaFoundInThisRel && metaInThisRel) {
      metaReleaseAssetId = metaInThisRel;
    }
    if (otaReleaseAsset && apkAsset && exeAsset && ipaAsset) break;
  }

  const rawArtifacts = Array.isArray(artifactsRes?.data?.artifacts) ? artifactsRes!.data!.artifacts! : [];
  const validArtifacts: CloudBuildArtifactInfo[] = rawArtifacts
    .filter((a) => !a.expired)
    .map((a) => ({
      id: Number(a.id),
      name: String(a.name || "artifact"),
      sizeInBytes: Number(a.size_in_bytes || 0),
      createdAt: String(a.created_at || ""),
      expiresAt: String(a.expires_at || ""),
      workflowRunId: a.workflow_run?.id ? Number(a.workflow_run.id) : null,
      expired: Boolean(a.expired),
      platformKind: classifyCloudArtifactKind(String(a.name || "")),
    }));

  const otaArtifact = validArtifacts.find((a) => a.platformKind === "ota") || null;
  const apkArtifact = validArtifacts.find((a) => a.platformKind === "android") || null;
  const exeArtifact = validArtifacts.find((a) => a.platformKind === "windows") || null;
  const ipaArtifact = validArtifacts.find((a) => a.platformKind === "ios") || null;

  let remoteMeta: OtaUpdateMeta | null = null;
  if (metaReleaseAssetId) {
    try {
      const metaPayload = await downloadCloudReleaseAssetPayload({
        token,
        repoSlug: cleanSlug,
        assetId: metaReleaseAssetId,
        fallbackFilename: "Andrew_App_Update_Meta.json",
      });
      const parsed = JSON.parse(metaPayload.buffer.toString("utf8"));
      if (parsed && typeof parsed.buildId === "string") {
        remoteMeta = parsed as OtaUpdateMeta;
      }
    } catch {}
  }

  const tagName = String(latestRel?.tag_name || otaReleaseAsset?.tagName || "");
  const cleanTagVer = extractSemverFromTag(tagName);
  const latestVersion = remoteMeta?.appVersion || cleanTagVer || "";
  if (latestVersion) {
    try {
      syncMultiPlatformVersionIfNewer(latestVersion);
    } catch {}
  }
  const publishedAt =
    remoteMeta?.publishedAt ||
    String(otaReleaseAsset?.createdAt || latestRel?.published_at || otaArtifact?.createdAt || "");
  const releaseNotes =
    remoteMeta?.releaseNotes ||
    String(latestRel?.body || latestRel?.name || (otaArtifact ? "حزمة تحديث جاهزة من خادم بناء GitHub" : "")).trim();

  if (!remoteMeta && (otaReleaseAsset || otaArtifact)) {
    const assetSize = otaReleaseAsset?.sizeInBytes || otaArtifact?.sizeInBytes || 0;
    const assetKey = otaReleaseAsset?.id || otaArtifact?.id || assetSize;
    const derivedVer = latestVersion || readPackageVersion(process.cwd());
    remoteMeta = {
      schemaVersion: 1,
      appVersion: derivedVer,
      buildId: `${derivedVer}+gh.${assetKey}`,
      publishedAt: publishedAt || new Date().toISOString(),
      releaseNotes: releaseNotes || "تحديث مباشر من GitHub Releases",
      filesCount: 0,
      rawBytes: assetSize,
      packageSizeBytes: assetSize,
      checksum: `gh-${assetKey}`,
      includesWasm: false,
      targetPlatforms: ["web", "windows", "android", "ios"],
    };
  }

  const hasAnyRemote = Boolean(otaReleaseAsset || otaArtifact || apkAsset || exeAsset || ipaAsset || apkArtifact || exeArtifact || ipaArtifact);
  return {
    ok: true,
    repoSlug: cleanSlug,
    repoUrl: repoRes?.data?.html_url || repoUrl,
    releasesUrl,
    isPrivate: Boolean(repoRes?.data?.private),
    latestVersion: remoteMeta?.appVersion || latestVersion,
    tagName,
    publishedAt,
    releaseNotes,
    remoteMeta,
    otaReleaseAsset,
    otaArtifact,
    apkAsset,
    exeAsset,
    ipaAsset,
    apkArtifact,
    exeArtifact,
    ipaArtifact,
    message: hasAnyRemote
      ? `تم العثور على إصدار سحابي على GitHub (${tagName || (remoteMeta ? `v${remoteMeta.appVersion}` : "حزمة بناء")}).`
      : "لم يتم نشر أي إصدار أو حزمة بناء على GitHub بعد. اضغط «بناء الكل» لإنشاء أول إصدار تلقائياً.",
  };
}

export async function cancelCloudBuildRun(options: {
  token?: string;
  repoSlug: string;
  runId: number;
}): Promise<{ ok: boolean; runId: number; message: string }> {
  const token = resolveEffectiveCloudToken(options.token);
  if (!token) {
    throw new Error("يرجى إدخال رمز GitHub Token أولاً.");
  }
  const cleanSlug = validateRepoSlugOrThrow(options.repoSlug);
  const runId = Number(options.runId);
  if (!runId || Number.isNaN(runId)) {
    throw new Error("معرف عملية البناء غير صالح.");
  }

  const res = await ghApiRequest(
    token,
    `/repos/${cleanSlug}/actions/runs/${runId}/cancel`,
    { method: "POST" }
  );
  if (res.status !== 202 && (res.status < 200 || res.status >= 300)) {
    if (res.status === 409) {
      return {
        ok: true,
        runId,
        message: "تم إرسال طلب الإيقاف أو أن العملية انتهت بالفعل.",
      };
    }
    throw new Error(formatGithubApiError(res, "تعذر إيقاف عملية البناء السحابي."));
  }

  return {
    ok: true,
    runId,
    message: "تم إرسال أمر إيقاف البناء السحابي بنجاح.",
  };
}

export interface CloudBuildJobStepDiag {
  name: string;
  status: string;
  conclusion: string | null;
  number: number;
}

export interface CloudBuildJobDiag {
  id: number;
  name: string;
  status: string;
  conclusion: string | null;
  startedAt: string;
  completedAt: string;
  failedStepName: string | null;
  steps: CloudBuildJobStepDiag[];
}

export interface CloudBuildRunDiagnostics {
  ok: boolean;
  runId: number;
  runName: string;
  status: string;
  conclusion: string | null;
  htmlUrl: string;
  failedJobName: string | null;
  failedStepName: string | null;
  diagnosisTitleAr: string;
  diagnosisAr: string;
  solutionAr: string;
  errorLines: string[];
  logTail: string;
  jobs: CloudBuildJobDiag[];
}

function stripAnsiAndTimestamps(raw: string): string {
  return raw
    // eslint-disable-next-line no-control-regex
    .replace(/\x1b\[[0-9;]*[A-Za-z]/g, "")
    .split(/\r?\n/)
    .map((line) => line.replace(/^\d{4}-\d{2}-\d{2}T[\d:.]+Z\s?/, ""))
    .join("\n");
}

function extractErrorLinesFromLog(cleanLog: string): string[] {
  const lines = cleanLog.split(/\r?\n/);
  const matchedIndices: number[] = [];
  const errPattern =
    /(##\[error\]|FAILURE:|Execution failed for task|\.(?:java|swift|m|mm|c|cpp|h):\d+(?::\d+)?:\s*(?:fatal\s+)?error:|^\s*(?:fatal\s+)?error:\s+|\*\* BUILD FAILED \*\*|^\s*\[!\] |Undefined symbols|ld:\s*error:|clang:\s*error:|swiftc:|actool:|ibtool:|attempting to assign weaker access privileges|cannot find symbol|package .+ does not exist|error TS\d+|npm ERR!|npm error|FATAL ERROR|xcodebuild:\s*error|Error:|Exception:|Could not resolve|Unable to|keystore.*(?:tampered|incorrect|invalid|corrupt|not found|failed)|Decoded Android Keystore file is empty|PKCS12|apksigner|VerifyError|base64: invalid|spawn .* ENOENT|GitHub Personal Access Token|GH_TOKEN|⨯)/i;

  for (let i = 0; i < lines.length; i++) {
    if (errPattern.test(lines[i])) {
      matchedIndices.push(i);
    }
  }

  if (matchedIndices.length === 0) {
    return lines.filter((l) => l.trim().length > 0).slice(-25);
  }

  const pickedSet = new Set<number>();
  for (const idx of matchedIndices.slice(-12)) {
    const start = Math.max(0, idx - 1);
    const end = Math.min(lines.length - 1, idx + 3);
    for (let j = start; j <= end; j++) {
      if (lines[j].trim()) pickedSet.add(j);
    }
  }

  return Array.from(pickedSet)
    .sort((a, b) => a - b)
    .map((i) => lines[i])
    .slice(-45);
}

function diagnoseCloudBuildFailureAr(options: {
  conclusion: string | null;
  failedJobName: string | null;
  failedStepName: string | null;
  cleanLog: string;
  durationSec?: number | null;
  steps?: CloudBuildJobStepDiag[];
}): {
  diagnosisTitleAr: string;
  diagnosisAr: string;
  solutionAr: string;
} {
  const text = `${options.failedJobName || ""}\n${options.failedStepName || ""}\n${options.cleanLog}`;
  const lower = text.toLowerCase();

  if (
    lower.includes("unable to enable actions") ||
    lower.includes("account has been flagged") ||
    lower.includes("billing") ||
    lower.includes("payments") ||
    lower.includes("spending limit")
  ) {
    return {
      diagnosisTitleAr: "حظر أو تقييد تشغيل الخوادم في حساب GitHub",
      diagnosisAr:
        "حساب GitHub الحالي مقيّد من تشغيل خوادم Actions أو أن حد الإنفاق للمستودعات الخاصة يساوي صفراً.",
      solutionAr:
        "حوّل المستودع إلى عام (Public) أو الصق رمز دخول لحساب GitHub آخر سليم في إعدادات الربط، أو أكمل طلب فك التقييد من دعم GitHub.",
    };
  }

  const failedStepLower = (options.failedStepName || "").toLowerCase();

  if (
    lower.includes("github personal access token is not set") ||
    lower.includes('using env "gh_token"') ||
    (lower.includes("gh_token") && lower.includes("is not set")) ||
    (lower.includes("gh_token") && lower.includes("electron-builder"))
  ) {
    return {
      diagnosisTitleAr: "إعداد النشر التلقائي أوقف تغليف Windows EXE",
      diagnosisAr:
        "حاول electron-builder النشر التلقائي إلى GitHub أثناء تغليف برنامج ويندوز دون وجود متغير GH_TOKEN، مع أن النشر يتم في خطوة منفصلة بعد انتهاء البناء.",
      solutionAr:
        "اضغط «مزامنة الكود إلى GitHub» لتحديث ملفات البناء (--publish never) ثم أعد تشغيل «تحويل وبناء الكل» أو «Windows EXE».",
    };
  }

  if (
    lower.includes("resource not accessible by integration") ||
    lower.includes("http 403") ||
    lower.includes("permission to release") ||
    ((failedStepLower.includes("publish") || failedStepLower.includes("release")) &&
      lower.includes("gh release"))
  ) {
    return {
      diagnosisTitleAr: "نقص صلاحية نشر الإصدارات (Releases)",
      diagnosisAr:
        "فشل رفع ملف التثبيت النهائي لصفحة Releases بسبب صلاحيات GitHub Actions داخل المستودع.",
      solutionAr:
        "اضغط «فحص وحفظ الرمز السحابي» أو «تفعيل البناء عبر API» لمنح خوادم البناء صلاحية الكتابة (Read and write permissions) ثم أعد المحاولة.",
    };
  }

  if (
    /\berror ts\d+\b/i.test(text) ||
    failedStepLower.includes("lint") ||
    failedStepLower.includes("type check")
  ) {
    return {
      diagnosisTitleAr: "خطأ في فحص أنواع TypeScript أو الكود",
      diagnosisAr:
        "توقف البناء أثناء مرحلة التحقق من الكود (Type check) بسبب عدم تطابق أو نقص في أحد تعريفات TypeScript.",
      solutionAr:
        "راجع السطر الموضح في السجل أدناه وصحح الخطأ ثم أعد مزامنة الكود وتشغيل البناء.",
    };
  }

  if (
    lower.includes("compilereleasejavawithjavac") ||
    lower.includes("compiledebugjavawithjavac") ||
    lower.includes("cannot find symbol") ||
    lower.includes("attempting to assign weaker access privileges") ||
    /\.java:\d+:\s*error:/i.test(text) ||
    (lower.includes("package ") && lower.includes("does not exist"))
  ) {
    return {
      diagnosisTitleAr: "خطأ ترجمة برمجي في ملفات أندرويد (Java)",
      diagnosisAr:
        "فشلت ترجمة أحد ملفات Java داخل مشروع أندرويد. السطور أدناه توضح الملف والسطر المسبب للخطأ.",
      solutionAr:
        "راجع السطر المذكور في السجل أدناه أو اضغط «تحويل وبناء الكل / APK» بعد تحديث الكود لإصلاح التعارض.",
    };
  }

  if (
    lower.includes("keystore password or alias") ||
    lower.includes("decoded android keystore file is empty") ||
    lower.includes("keystore was tampered") ||
    lower.includes("failed to read key") ||
    lower.includes("pkcs12") ||
    lower.includes("signingconfig") ||
    lower.includes("apksigner") ||
    lower.includes("password was incorrect") ||
    lower.includes("base64: invalid input")
  ) {
    return {
      diagnosisTitleAr: "خطأ في مفتاح توقيع أندرويد (Keystore)",
      diagnosisAr:
        "لم يتمكن Gradle من فتح ملف توقيع Release APK بسبب عدم تطابق كلمة المرور أو اسم المفتاح (Alias) أو تلف الملف.",
      solutionAr:
        "افتح قسم «توقيع أندرويد الرسمي» في التبويبة وأعد «إنشاء ومزامنة مفتاح توقيع رسمي» أو تأكد من صحة كلمة المرور والـ Alias عند الاستيراد.",
    };
  }

  if (
    lower.includes("execution failed for task") ||
    lower.includes("gradle") ||
    lower.includes("aapt") ||
    lower.includes("android sdk") ||
    lower.includes("gradlew")
  ) {
    return {
      diagnosisTitleAr: "فشل تجميع تطبيق أندرويد في Gradle",
      diagnosisAr:
        "حدث خطأ أثناء بناء ملف الأندرويد APK داخل بيئة Gradle (غالباً بسبب تعارض حزمة Capacitor أو صلاحيات gradlew أو أحد الموارد).",
      solutionAr:
        "تأكد من السطر الذي يبدأ بـ FAILURE أو Execution failed في السجل أدناه، وغالباً يكفي تصحيح الملف المذكور أو الضغط على «إعادة».",
    };
  }

  if (
    lower.includes("electron-builder") ||
    lower.includes("nsis") ||
    lower.includes("makensis") ||
    lower.includes("dist_exe") ||
    lower.includes("icon.ico")
  ) {
    return {
      diagnosisTitleAr: "فشل تغليف برنامج ويندوز (EXE)",
      diagnosisAr:
        "تعذر إتمام بناء مثبت ويندوز عبر Electron Builder (قد يكون بسبب أيقونة غير صالحة أو تعذر تحميل حزمة البناء على خادم ويندوز).",
      solutionAr:
        "راجع سطر الخطأ الأخير في السجل أدناه، وتأكد من وجود ملف الأيقونة في مجلد public ثم أعد تشغيل البناء.",
    };
  }

  if (
    lower.includes("cfbundleicons") ||
    lower.includes("actool") ||
    lower.includes("assetcatalog") ||
    lower.includes("appiconset")
  ) {
    return {
      diagnosisTitleAr: "تعارض في ملف الأيقونات أو أصول الآيفون (Asset Catalog / Info.plist)",
      diagnosisAr:
        "اكتشف Xcode تعارضاً أثناء تجميع أيقونات التطبيق البديلة في Assets.xcassets أو مفاتيح CFBundleIcons داخل Info.plist.",
      solutionAr:
        "تم إصلاح تعارض CFBundleIcons وتحديث إعدادات Xcode؛ اضغط «تحويل وبناء IPA» لمزامنة الملفات المحدّثة وإعادة البناء.",
    };
  }

  if (
    lower.includes("explicit_modules") ||
    lower.includes("explicit module") ||
    lower.includes("non-modular header") ||
    lower.includes("clang_enable_explicit_modules") ||
    lower.includes("could not build objective-c module")
  ) {
    return {
      diagnosisTitleAr: "تعارض Xcode 16 مع وحدات مكتبات CocoaPods",
      diagnosisAr:
        "فشلت ترجمة إحدى مكتبات iOS (مثل GoogleSignIn أو BarcodeScanner) بسبب تفعيل Explicit Modules في إصدار Xcode 16 الجديد.",
      solutionAr:
        "تم تعطيل Explicit Modules في Podfile ومشروع Xcode؛ اضغط «مزامنة الكود إلى GitHub» ثم أعد تشغيل بناء IPA.",
    };
  }

  if (
    lower.includes("requires a development team") ||
    lower.includes("no profiles for") ||
    lower.includes("code signing") && lower.includes("iphone") ||
    lower.includes("provisioning profile")
  ) {
    return {
      diagnosisTitleAr: "توقف البناء بسبب إعدادات التوقيع المؤقت في Xcode",
      diagnosisAr:
        "طالب Xcode بحساب مطوّر أو ملف Provisioning Profile أثناء بناء الحزمة غير الموقّعة (Unsigned IPA).",
      solutionAr:
        "اضغط «تحويل وبناء IPA» لإعادة تطبيق أعلام البناء بدون توقيع (CODE_SIGNING_ALLOWED=NO).",
    };
  }

  if (
    lower.includes("pods-app.release.xcconfig") ||
    lower.includes("pod install") ||
    lower.includes("cocoapods") ||
    lower.includes("cdn: trunk") ||
    lower.includes("unable to read input file")
  ) {
    return {
      diagnosisTitleAr: "تعذر تثبيت مكتبات الآيفون عبر CocoaPods",
      diagnosisAr:
        "واجه خادم macOS مشكلة أثناء تنزيل مكتبات Podfile أو توليد ملفات Pods-App.release.xcconfig.",
      solutionAr:
        "غالباً يكون السبب انقطاعاً مؤقتاً في شبكة CocoaPods CDN؛ اضغط زر «إعادة» ليُعاد التثبيت بوضع repo-update.",
    };
  }

  if (
    failedStepLower.includes("package ipa") ||
    lower.includes("unzip -tq") ||
    lower.includes("zip error:") ||
    lower.includes("zip -t") ||
    lower.includes("ditto:")
  ) {
    return {
      diagnosisTitleAr: "فشل تغليف أو فحص ملف الآيفون (IPA Payload)",
      diagnosisAr:
        "اكتمل بناء تطبيق iOS في Xcode لكن حدث خطأ أثناء ضغط مجلد Payload أو التحقق من الأرشيف النهائي (IPA).",
      solutionAr:
        "تم تحديث خطوة ضغط والتحقق من حزمة IPA باستخدام ditto و zip -T؛ اضغط «تحويل وبناء IPA» لمزامنة السيركفل المحدّث وإعادة التغليف.",
    };
  }

  if (
    lower.includes("app.xcworkspace not found") ||
    lower.includes("built .app bundle not found") ||
    lower.includes("compiled .app bundle is missing") ||
    lower.includes("xcodebuild") ||
    lower.includes("iphoneos") ||
    /\.swift:\d+(?::\d+)?:\s*error:/i.test(text)
  ) {
    return {
      diagnosisTitleAr: "فشل بناء حزمة الآيفون (iOS IPA)",
      diagnosisAr:
        "حدث خطأ على خادم macOS أثناء ترجمة مشروع iOS أو تجميع ملف التطبيق (.app) عبر Xcode.",
      solutionAr:
        "راجع سطر الخطأ الأخير في السجل أدناه؛ وتأكد من مزامنة آخر التعديلات ثم اضغط زر «إعادة».",
    };
  }

  if (
    lower.includes("gh release create") ||
    (lower.includes("release") && lower.includes("already exists"))
  ) {
    return {
      diagnosisTitleAr: "تعارض في نشر الإصدار (Release Tag)",
      diagnosisAr:
        "كان الإصدار يحمل نفس رقم النسخة أثناء النشر المتزامن لأكثر من منصة على GitHub Releases.",
      solutionAr:
        "تم تفعيل التحديث الآمن (--clobber) في ملفات البناء؛ يمكنك رفع رقم الإصدار أو الضغط على «إعادة» لنشر الملفات مباشرة.",
    };
  }

  if (
    lower.includes("npm err") ||
    lower.includes("npm error") ||
    lower.includes("eresolve") ||
    lower.includes("lockfile")
  ) {
    return {
      diagnosisTitleAr: "تعذر تثبيت مكتبات المشروع (npm)",
      diagnosisAr:
        "واجهت بيئة البناء مشكلة أثناء تثبيت حزم package.json أو عدم توافق ملف القفل (lockfile) مع الحزم الحالية.",
      solutionAr:
        "اضغط زر «إعادة» للتأكد من أنه ليس انقطاعاً مؤقتاً في الشبكة، أو راجع الحزمة المذكورة في السجل.",
    };
  }

  if (lower.includes("no space left on device")) {
    return {
      diagnosisTitleAr: "نفاد المساحة المؤقتة على خادم البناء",
      diagnosisAr: "امتلأت مساحة القرص المؤقتة في الخادم أثناء تجهيز الملفات.",
      solutionAr: "أعد تشغيل المهمة بالضغط على زر «إعادة» للحصول على خادم بناء جديد فارغ.",
    };
  }

  if (options.conclusion === "cancelled") {
    const isIosJob = (options.failedJobName || "").toLowerCase().includes("ios");
    const durationMin =
      typeof options.durationSec === "number" && options.durationSec >= 0
        ? Math.round(options.durationSec / 60)
        : null;
    const ranAnyStep = Array.isArray(options.steps) && options.steps.length > 0;
    const cancelledBeforeSteps = !ranAnyStep || (durationMin !== null && durationMin <= 1 && !options.failedStepName);
    const likelyTimeout = durationMin !== null && durationMin >= 40;

    if (likelyTimeout) {
      return {
        diagnosisTitleAr: `انتهت مهلة البناء (${durationMin} دقيقة)`,
        diagnosisAr: options.failedStepName
          ? `استغرقت خطوة «${options.failedStepName}» وقتاً أطول من المهلة المحددة فتوقفت المهمة تلقائياً.`
          : "تجاوز البناء المهلة المحددة على خادم GitHub فتوقف تلقائياً.",
        solutionAr:
          "اضغط «مزامنة الكود إلى GitHub» لتفعيل ذاكرة CocoaPods المؤقتة (Cache) ورفع المهلة إلى 60 دقيقة ثم أعد المحاولة.",
      };
    }

    if (cancelledBeforeSteps && isIosJob) {
      return {
        diagnosisTitleAr: "أُلغيت مهمة بناء الآيفون (macOS) قبل اكتمالها",
        diagnosisAr:
          "قد يحدث ذلك بسبب تشغيل عملية بناء ثانية بالتزامن، أو نفاد/تقييد دقائق خادم macOS في المستودع الخاص، أو إيقاف البناء يدوياً.",
        solutionAr:
          "اضغط «مزامنة الكود إلى GitHub» لمنع الإلغاء المتزامن وتحسين سرعة CocoaPods، ثم أعد تشغيل بناء iOS بمفرده وتأكد من توفر دقائق Actions.",
      };
    }

    return {
      diagnosisTitleAr: "تم إيقاف البناء يدوياً أو بسبب تعارض عملية أخرى",
      diagnosisAr: options.failedStepName
        ? `أُلغيت عملية البناء أثناء خطوة «${options.failedStepName}»${durationMin !== null ? ` بعد ${durationMin} دقيقة` : ""}.`
        : "أُلغيت عملية البناء قبل اكتمال جميع خطواتها.",
      solutionAr:
        "اضغط «مزامنة الكود إلى GitHub» (لمنع إلغاء المهام الجارية) ثم اضغط «إعادة» لتشغيل البناء مرة أخرى.",
    };
  }

  if (options.conclusion === "success") {
    return {
      diagnosisTitleAr: "اكتملت عملية البناء بنجاح",
      diagnosisAr: "انتهت جميع خطوات البناء السحابي دون أخطاء.",
      solutionAr: "يمكنك تنزيل ملف التثبيت المباشر من قسم «ملفات التثبيت المباشرة الجاهزة».",
    };
  }

  return {
    diagnosisTitleAr: options.failedStepName
      ? `توقف البناء عند خطوة: ${options.failedStepName}`
      : "فشل غير مصنف في البناء السحابي",
    diagnosisAr:
      "توقف البناء أثناء تنفيذ المهمة على خوادم GitHub. السطور المستخرجة أدناه توضح الرسالة التقنية الدقيقة.",
    solutionAr:
      "راجع السطور المظللة في السجل أدناه أو اضغط «إعادة» إذا كان خطأ شبكة مؤقتاً.",
  };
}

export async function getCloudBuildRunDiagnostics(options: {
  token?: string;
  repoSlug: string;
  runId: number;
  jobId?: number;
}): Promise<CloudBuildRunDiagnostics> {
  const token = resolveEffectiveCloudToken(options.token);
  if (!token) {
    throw new Error("يرجى إدخال رمز GitHub Token أولاً لقراءة سجل البناء.");
  }
  const cleanSlug = validateRepoSlugOrThrow(options.repoSlug);
  const runId = Number(options.runId);
  if (!runId || Number.isNaN(runId)) {
    throw new Error("معرف عملية البناء غير صالح.");
  }

  const [runRes, jobsRes] = await Promise.all([
    ghApiRequest<{
      id: number;
      name?: string;
      status?: string;
      conclusion?: string | null;
      html_url?: string;
    }>(token, `/repos/${cleanSlug}/actions/runs/${runId}`),
    ghApiRequest<{ jobs?: any[] }>(token, `/repos/${cleanSlug}/actions/runs/${runId}/jobs`),
  ]);

  if (runRes.status < 200 || runRes.status >= 300 || !runRes.data) {
    throw new Error(formatGithubApiError(runRes, "تعذر قراءة تفاصيل عملية البناء من GitHub."));
  }

  const rawJobs = Array.isArray(jobsRes.data?.jobs) ? jobsRes.data!.jobs! : [];
  const jobs: CloudBuildJobDiag[] = rawJobs.map((j) => {
    const steps: CloudBuildJobStepDiag[] = Array.isArray(j.steps)
      ? j.steps.map((s: any) => ({
          name: String(s.name || "Step"),
          status: String(s.status || ""),
          conclusion: s.conclusion ? String(s.conclusion) : null,
          number: Number(s.number || 0),
        }))
      : [];
    const failedStep = steps.find(
      (s) => s.conclusion && s.conclusion !== "success" && s.conclusion !== "skipped"
    );
    return {
      id: Number(j.id),
      name: String(j.name || "Job"),
      status: String(j.status || ""),
      conclusion: j.conclusion ? String(j.conclusion) : null,
      startedAt: String(j.started_at || ""),
      completedAt: String(j.completed_at || ""),
      failedStepName: failedStep ? failedStep.name : null,
      steps,
    };
  });

  const requestedJob = options.jobId ? jobs.find((j) => j.id === Number(options.jobId)) : null;
  const targetJob =
    requestedJob ||
    jobs.find((j) => j.conclusion && j.conclusion !== "success" && j.conclusion !== "skipped") ||
    jobs[0] ||
    null;

  let cleanLog = "";
  if (targetJob?.id) {
    try {
      const logInitRes = await fetchWithTimeout(
        `https://api.github.com/repos/${cleanSlug}/actions/jobs/${targetJob.id}/logs`,
        {
          method: "GET",
          redirect: "manual",
          headers: {
            Accept: "application/vnd.github+json",
            Authorization: `Bearer ${token}`,
            "X-GitHub-Api-Version": "2022-11-28",
            "User-Agent": "Andrew-Tailor-Cloud-Builder",
          },
        },
        30000
      );

      let finalLogRes: Response | null = null;
      if (logInitRes.status >= 300 && logInitRes.status < 400) {
        const loc = logInitRes.headers.get("location");
        if (loc && isAllowedGithubDownloadUrl(loc)) {
          finalLogRes = await fetchWithTimeout(loc, { method: "GET" }, 30000);
        }
      } else if (logInitRes.ok) {
        finalLogRes = logInitRes;
      }

      if (finalLogRes && finalLogRes.ok) {
        const rawText = await finalLogRes.text();
        // Limit to the tail ~250KB to avoid huge JSON payloads on mobile
        const bounded = rawText.length > 250_000 ? rawText.slice(-250_000) : rawText;
        cleanLog = stripAnsiAndTimestamps(bounded);
      }
    } catch {}
  }

  const errorLines = cleanLog ? extractErrorLinesFromLog(cleanLog) : [];
  const logTailLines = cleanLog ? cleanLog.split(/\r?\n/).slice(-75) : [];

  let durationSec: number | null = null;
  if (targetJob?.startedAt && targetJob?.completedAt) {
    const startMs = Date.parse(targetJob.startedAt);
    const endMs = Date.parse(targetJob.completedAt);
    if (Number.isFinite(startMs) && Number.isFinite(endMs) && endMs >= startMs) {
      durationSec = Math.round((endMs - startMs) / 1000);
    }
  }

  let logTail = logTailLines.join("\n").trim();
  if (!logTail && targetJob) {
    const summaryParts: string[] = [];
    summaryParts.push(`المهمة: ${targetJob.name}`);
    summaryParts.push(`الحالة: ${targetJob.conclusion || targetJob.status || "unknown"}`);
    if (durationSec !== null) {
      const mins = Math.floor(durationSec / 60);
      const secs = durationSec % 60;
      summaryParts.push(`المدة: ${mins} دقيقة و ${secs} ثانية`);
    }
    if (targetJob.steps.length > 0) {
      summaryParts.push("— ملخص الخطوات —");
      for (const s of targetJob.steps) {
        const icon =
          s.conclusion === "success"
            ? "✓"
            : s.conclusion === "failure"
              ? "✗"
              : s.conclusion === "cancelled"
                ? "⊘"
                : s.conclusion === "skipped"
                  ? "—"
                  : "…";
        summaryParts.push(`${icon} ${s.name} (${s.conclusion || s.status})`);
      }
    } else {
      summaryParts.push("لم تُسجَّل خطوات (ربما أُلغيت المهمة أثناء انتظار الخادم أو قبل البدء).");
    }
    logTail = summaryParts.join("\n");
  }

  const diagnosis = diagnoseCloudBuildFailureAr({
    conclusion: requestedJob?.conclusion ?? targetJob?.conclusion ?? runRes.data.conclusion ?? null,
    failedJobName: targetJob?.name || null,
    failedStepName: targetJob?.failedStepName || null,
    cleanLog,
    durationSec,
    steps: targetJob?.steps || [],
  });

  return {
    ok: true,
    runId,
    runName: String(runRes.data.name || "Cloud Build"),
    status: String(runRes.data.status || ""),
    conclusion: runRes.data.conclusion ? String(runRes.data.conclusion) : null,
    htmlUrl: String(runRes.data.html_url || `https://github.com/${cleanSlug}/actions/runs/${runId}`),
    failedJobName: targetJob?.name || null,
    failedStepName: targetJob?.failedStepName || null,
    diagnosisTitleAr: diagnosis.diagnosisTitleAr,
    diagnosisAr: diagnosis.diagnosisAr,
    solutionAr: diagnosis.solutionAr,
    errorLines,
    logTail,
    jobs,
  };
}

export type CloudBuildCleanupScope =
  | "all"
  | "artifacts"
  | "runs"
  | "releases"
  | "android_runs"
  | "ios_runs";

export interface CloudBuildCleanupResult {
  ok: boolean;
  repoSlug: string;
  scope: CloudBuildCleanupScope;
  deletedRuns: number;
  deletedArtifacts: number;
  deletedReleases: number;
  deletedTags: number;
  deletedLocalFiles: number;
  errors: string[];
  message: string;
}

async function runWithConcurrency<T>(
  items: T[],
  concurrency: number,
  fn: (item: T) => Promise<void>
): Promise<void> {
  const limit = Math.max(1, concurrency);
  let idx = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (idx < items.length) {
      const cur = items[idx++];
      await fn(cur);
    }
  });
  await Promise.all(workers);
}

function cleanLocalBuildOutputs(cwd: string): number {
  const targets = [
    path.join(cwd, "build_out"),
    path.join(cwd, "dist_exe"),
    path.join(cwd, "release_flat"),
    path.join(cwd, "release_assets"),
    path.join(cwd, "android", "app", "build", "outputs", "apk"),
  ];
  let removed = 0;
  for (const dirPath of targets) {
    try {
      if (fs.existsSync(dirPath)) {
        const entries = fs.readdirSync(dirPath);
        removed += Math.max(1, entries.length);
        fs.rmSync(dirPath, { recursive: true, force: true });
      }
    } catch {}
  }
  return removed;
}

export async function cleanupCloudBuildHistory(options: {
  token?: string;
  repoSlug: string;
  scope?: CloudBuildCleanupScope;
  cwd?: string;
}): Promise<CloudBuildCleanupResult> {
  const scope: CloudBuildCleanupScope = options.scope || "all";
  const cwd = options.cwd || process.cwd();
  const token = resolveEffectiveCloudToken(options.token);
  const errors: string[] = [];

  let deletedRuns = 0;
  let deletedArtifacts = 0;
  let deletedReleases = 0;
  let deletedTags = 0;
  let deletedLocalFiles = 0;

  if (
    scope === "all" ||
    scope === "artifacts" ||
    scope === "releases" ||
    scope === "android_runs" ||
    scope === "ios_runs"
  ) {
    deletedLocalFiles = cleanLocalBuildOutputs(cwd);
  }

  const cleanSlug = options.repoSlug?.trim()
    ? validateRepoSlugOrThrow(options.repoSlug)
    : "";

  if (!token || !cleanSlug) {
    return {
      ok: true,
      repoSlug: cleanSlug,
      scope,
      deletedRuns,
      deletedArtifacts,
      deletedReleases,
      deletedTags,
      deletedLocalFiles,
      errors,
      message: !token
        ? "تم تنظيف ملفات البناء المحلية فقط. لتنظيف GitHub أيضاً أدخل رمز GitHub Token أولاً."
        : "تم تنظيف ملفات البناء المحلية بنجاح.",
    };
  }

  const pushErr = (msg: string) => {
    if (errors.length < 5 && msg) errors.push(msg);
  };

  // 1) Delete Actions Artifacts (backup ZIP packages)
  if (scope === "all" || scope === "artifacts") {
    const artifactIds: number[] = [];
    for (let page = 1; page <= 5; page++) {
      const res = await ghApiRequest<{ artifacts?: Array<{ id: number }> }>(
        token,
        `/repos/${cleanSlug}/actions/artifacts?per_page=100&page=${page}`
      ).catch(() => null);
      if (!res || res.status < 200 || res.status >= 300) {
        if (res) pushErr(formatGithubApiError(res, "تعذر قراءة حزم البناء الاحتياطية."));
        break;
      }
      const list = Array.isArray(res.data?.artifacts) ? res.data!.artifacts! : [];
      if (list.length === 0) break;
      for (const a of list) {
        if (a?.id) artifactIds.push(Number(a.id));
      }
      if (list.length < 100) break;
    }

    await runWithConcurrency(artifactIds, 4, async (artId) => {
      const delRes = await ghApiRequest(
        token,
        `/repos/${cleanSlug}/actions/artifacts/${artId}`,
        { method: "DELETE" }
      ).catch(() => null);
      if (delRes && (delRes.status === 204 || delRes.status === 200 || delRes.status === 404)) {
        deletedArtifacts++;
      } else if (delRes) {
        pushErr(formatGithubApiError(delRes, `تعذر حذف الحزمة #${artId}.`));
      }
    });
  }

  // 2) Cancel active & delete Workflow Runs (all, Android only, or iOS only)
  if (scope === "all" || scope === "runs" || scope === "android_runs" || scope === "ios_runs") {
    const runsToDelete: Array<{ id: number; status: string }> = [];
    for (let page = 1; page <= 5; page++) {
      const res = await ghApiRequest<{
        workflow_runs?: Array<{
          id: number;
          status?: string;
          name?: string;
          display_title?: string;
          path?: string;
        }>;
      }>(token, `/repos/${cleanSlug}/actions/runs?per_page=100&page=${page}`).catch(() => null);
      if (!res || res.status < 200 || res.status >= 300) {
        if (res) pushErr(formatGithubApiError(res, "تعذر قراءة سجل عمليات البناء."));
        break;
      }
      const list = Array.isArray(res.data?.workflow_runs) ? res.data!.workflow_runs! : [];
      if (list.length === 0) break;
      for (const r of list) {
        if (!r?.id) continue;
        if (scope === "android_runs") {
          const hint = `${r.path || ""} ${r.name || ""} ${r.display_title || ""}`.toLowerCase();
          if (
            !hint.includes("android") &&
            !hint.includes("apk") &&
            !hint.includes("android-build")
          ) {
            continue;
          }
        } else if (scope === "ios_runs") {
          const hint = `${r.path || ""} ${r.name || ""} ${r.display_title || ""}`.toLowerCase();
          if (
            !hint.includes("ios") &&
            !hint.includes("ipa") &&
            !hint.includes("ios-build")
          ) {
            continue;
          }
        }
        runsToDelete.push({ id: Number(r.id), status: String(r.status || "") });
      }
      if (list.length < 100) break;
    }

    const activeRuns = runsToDelete.filter((r) => r.status !== "completed");
    if (activeRuns.length > 0) {
      await runWithConcurrency(activeRuns, 4, async (run) => {
        await ghApiRequest(token, `/repos/${cleanSlug}/actions/runs/${run.id}/cancel`, {
          method: "POST",
        }).catch(() => null);
        await ghApiRequest(token, `/repos/${cleanSlug}/actions/runs/${run.id}/force-cancel`, {
          method: "POST",
        }).catch(() => null);
      });
      await new Promise((r) => setTimeout(r, 1200));
    }

    await runWithConcurrency(runsToDelete, 4, async (run) => {
      const delRes = await ghApiRequest(
        token,
        `/repos/${cleanSlug}/actions/runs/${run.id}`,
        { method: "DELETE" }
      ).catch(() => null);
      if (delRes && (delRes.status === 204 || delRes.status === 200 || delRes.status === 404)) {
        deletedRuns++;
      } else if (delRes) {
        pushErr(formatGithubApiError(delRes, `تعذر حذف العملية #${run.id}.`));
      }
    });
  }

  // 3) Delete Releases (and their APK/EXE/IPA/OTA assets)
  if (scope === "all" || scope === "releases") {
    const releaseIds: number[] = [];
    for (let page = 1; page <= 5; page++) {
      const res = await ghApiRequest<Array<{ id: number }>>(
        token,
        `/repos/${cleanSlug}/releases?per_page=100&page=${page}`
      ).catch(() => null);
      if (!res || res.status < 200 || res.status >= 300) {
        if (res) pushErr(formatGithubApiError(res, "تعذر قراءة الإصدارات المنشورة."));
        break;
      }
      const list = Array.isArray(res.data) ? res.data : [];
      if (list.length === 0) break;
      for (const rel of list) {
        if (rel?.id) releaseIds.push(Number(rel.id));
      }
      if (list.length < 100) break;
    }

    await runWithConcurrency(releaseIds, 4, async (relId) => {
      const delRes = await ghApiRequest(
        token,
        `/repos/${cleanSlug}/releases/${relId}`,
        { method: "DELETE" }
      ).catch(() => null);
      if (delRes && (delRes.status === 204 || delRes.status === 200 || delRes.status === 404)) {
        deletedReleases++;
      } else if (delRes) {
        pushErr(formatGithubApiError(delRes, `تعذر حذف الإصدار #${relId}.`));
      }
    });
  }

  // 4) Delete conflicting release & build-trigger tags
  if (
    scope === "all" ||
    scope === "releases" ||
    scope === "android_runs" ||
    scope === "ios_runs"
  ) {
    const tagsToDelete: string[] = [];
    for (let page = 1; page <= 5; page++) {
      const res = await ghApiRequest<Array<{ name?: string }>>(
        token,
        `/repos/${cleanSlug}/tags?per_page=100&page=${page}`
      ).catch(() => null);
      if (!res || res.status < 200 || res.status >= 300) {
        break;
      }
      const list = Array.isArray(res.data) ? res.data : [];
      if (list.length === 0) break;
      for (const t of list) {
        const name = String(t?.name || "").trim();
        if (!name) continue;
        if (scope === "android_runs") {
          if (/^build-android-/i.test(name)) tagsToDelete.push(name);
        } else if (scope === "ios_runs") {
          if (/^build-ios-/i.test(name)) tagsToDelete.push(name);
        } else {
          if (
            /^v\d+\.\d+\.\d+/i.test(name) ||
            /^build-(android|windows|ios|all)-/i.test(name)
          ) {
            tagsToDelete.push(name);
          }
        }
      }
      if (list.length < 100) break;
    }

    await runWithConcurrency(tagsToDelete, 4, async (tagName) => {
      const delRes = await ghApiRequest(
        token,
        `/repos/${cleanSlug}/git/refs/tags/${encodeURIComponent(tagName)}`,
        { method: "DELETE" }
      ).catch(() => null);
      if (delRes && (delRes.status === 204 || delRes.status === 200 || delRes.status === 404)) {
        deletedTags++;
      }
    });
  }

  const parts: string[] = [];
  if (deletedRuns > 0) parts.push(`${deletedRuns} عملية بناء`);
  if (deletedArtifacts > 0) parts.push(`${deletedArtifacts} حزمة احتياطية`);
  if (deletedReleases > 0) parts.push(`${deletedReleases} إصدار`);
  if (deletedTags > 0) parts.push(`${deletedTags} وسم`);
  if (deletedLocalFiles > 0) parts.push(`${deletedLocalFiles} ملف محلي`);

  const summary =
    parts.length > 0
      ? `تم التنظيف بنجاح: حذف ${parts.join(" و ")}.`
      : errors.length > 0
        ? `تعذر إكمال التنظيف بالكامل: ${errors[0]}`
        : "لا توجد ملفات أو عمليات قديمة للحذف — المستودع نظيف بالفعل وجاهز للبدء من جديد.";

  return {
    ok: errors.length === 0 || parts.length > 0,
    repoSlug: cleanSlug,
    scope,
    deletedRuns,
    deletedArtifacts,
    deletedReleases,
    deletedTags,
    deletedLocalFiles,
    errors,
    message: summary,
  };
}


