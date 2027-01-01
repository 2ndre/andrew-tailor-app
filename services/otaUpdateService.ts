import { Capacitor, CapacitorHttp, registerPlugin } from "@capacitor/core";
import { App as CapacitorApp } from "@capacitor/app";
import { Filesystem, Directory } from "@capacitor/filesystem";
import { Browser } from "@capacitor/browser";
import { Share } from "@capacitor/share";
import { zipSync, unzipSync, strToU8, strFromU8 } from "fflate";
import * as googleDrive from "./googleDriveService";
import {
  getIpcRenderer,
  getNativeBackgroundNotificationsPlugin,
  isAiStudioBuildEnvironment,
  isElectron,
  uint8ArrayToBase64,
  base64ToUint8Array,
} from "./platformService";

declare const __APP_BUNDLE_VERSION__: string | undefined;
declare const __APP_BUILD_TIMESTAMP__: string | undefined;

export const APP_BUNDLE_VERSION_FALLBACK = "4.0.15";
export const APP_BUNDLE_VERSION: string =
  typeof __APP_BUNDLE_VERSION__ === "string" && __APP_BUNDLE_VERSION__.trim()
    ? __APP_BUNDLE_VERSION__.trim()
    : APP_BUNDLE_VERSION_FALLBACK;

export const DEFAULT_PUBLIC_GITHUB_REPO_SLUG = "2ndre/andrew-tailor-app";

export const DRIVE_OTA_META_FILENAME = "Andrew_App_Update_Meta.json";
export const DRIVE_OTA_PACKAGE_FILENAME = "Andrew_App_Update_Package.zip";

const FACTORY_BUILT_AT_MS = (() => {
  try {
    return typeof __APP_BUILD_TIMESTAMP__ === "string" && __APP_BUILD_TIMESTAMP__
      ? Date.parse(__APP_BUILD_TIMESTAMP__)
      : 0;
  } catch {
    return 0;
  }
})();

const LS_INSTALLED_OTA_KEY = "andrew_ota_installed_v1";
const LS_PUBLISHED_OTA_KEY = "andrew_ota_last_published_v1";
const LS_ACKNOWLEDGED_UPDATE_KEY = "andrew_ota_acknowledged_v1";
const LS_LIVE_VERSION_KEY = "andrew_live_app_version_v1";
const LS_AUTO_CHECK_LAST_AT_KEY = "andrew_ota_last_auto_check_at_v1";
const LS_PENDING_RESTART_KEY = "andrew_ota_pending_restart_v1";
const LS_AUTO_NATIVE_UPGRADE_ATTEMPTED_KEY = "andrew_auto_native_upgrade_attempted_v1";
const LS_PENDING_NATIVE_AUTO_UPGRADE_KEY = "andrew_pending_native_auto_upgrade_v1";
const OTA_WEB_CACHE_NAME = "andrew-ota-live-v1";
export const APP_VERSION_CHANGED_EVENT = "andrew-app-version-changed";
export const AUTO_UPDATE_STATE_EVENT = "andrew-auto-update-state";

export interface AutoUpdateRuntimeState {
  checking: boolean;
  installing: boolean;
  progressPct: number;
  progressText: string;
  lastCheckAt: string | null;
  lastError: string | null;
  preparedVersion: string | null;
  preparedBuildId: string | null;
  lastResult: GithubOtaCheckResult | null;
}

let cachedAutoUpdateState: AutoUpdateRuntimeState = (() => {
  let lastCheckAt: string | null = null;
  let preparedVersion: string | null = null;
  let preparedBuildId: string | null = null;
  try {
    const rawTs = localStorage.getItem(LS_AUTO_CHECK_LAST_AT_KEY);
    if (rawTs) {
      const n = Number(rawTs);
      if (!Number.isNaN(n) && n > 0) lastCheckAt = new Date(n).toISOString();
    }
    const rawPending = localStorage.getItem(LS_PENDING_RESTART_KEY);
    if (rawPending) {
      const parsed = JSON.parse(rawPending);
      if (parsed?.appVersion && parsed?.buildId) {
        preparedVersion = String(parsed.appVersion);
        preparedBuildId = String(parsed.buildId);
      }
    }
  } catch {}
  return {
    checking: false,
    installing: false,
    progressPct: 0,
    progressText: "",
    lastCheckAt,
    lastError: null,
    preparedVersion,
    preparedBuildId,
    lastResult: null,
  };
})();

export function getLastAutoUpdateCheckAtMs(): number {
  try {
    const raw = localStorage.getItem(LS_AUTO_CHECK_LAST_AT_KEY);
    const n = raw ? Number(raw) : 0;
    return !Number.isNaN(n) && n > 0 ? n : 0;
  } catch {
    return 0;
  }
}

export function setLastAutoUpdateCheckAtMs(ts: number): void {
  try {
    if (ts > 0) localStorage.setItem(LS_AUTO_CHECK_LAST_AT_KEY, String(ts));
    else localStorage.removeItem(LS_AUTO_CHECK_LAST_AT_KEY);
  } catch {}
}

export function clearPendingRestartOta(): void {
  try {
    localStorage.removeItem(LS_PENDING_RESTART_KEY);
  } catch {}
  emitAutoUpdateState({ preparedVersion: null, preparedBuildId: null });
}

export function getAutoNativeUpgradeAttemptedKey(): string {
  try {
    return localStorage.getItem(LS_AUTO_NATIVE_UPGRADE_ATTEMPTED_KEY) || "";
  } catch {
    return "";
  }
}

export function setAutoNativeUpgradeAttemptedKey(key: string): void {
  try {
    if (key) localStorage.setItem(LS_AUTO_NATIVE_UPGRADE_ATTEMPTED_KEY, key);
    else localStorage.removeItem(LS_AUTO_NATIVE_UPGRADE_ATTEMPTED_KEY);
  } catch {}
}

export function clearAutoNativeUpgradeAttemptedKey(): void {
  try {
    localStorage.removeItem(LS_AUTO_NATIVE_UPGRADE_ATTEMPTED_KEY);
  } catch {}
}

export function getPendingNativeAutoUpgradeKey(): string {
  try {
    return localStorage.getItem(LS_PENDING_NATIVE_AUTO_UPGRADE_KEY) || "";
  } catch {
    return "";
  }
}

export function setPendingNativeAutoUpgradeKey(key: string): void {
  try {
    if (key) localStorage.setItem(LS_PENDING_NATIVE_AUTO_UPGRADE_KEY, key);
    else localStorage.removeItem(LS_PENDING_NATIVE_AUTO_UPGRADE_KEY);
  } catch {}
}

export function clearPendingNativeAutoUpgradeKey(): void {
  try {
    localStorage.removeItem(LS_PENDING_NATIVE_AUTO_UPGRADE_KEY);
  } catch {}
}

export function getAutoUpdateState(): AutoUpdateRuntimeState {
  return cachedAutoUpdateState;
}

export function emitAutoUpdateState(patch: Partial<AutoUpdateRuntimeState>): AutoUpdateRuntimeState {
  if (patch.preparedVersion && patch.preparedBuildId) {
    try {
      localStorage.setItem(
        LS_PENDING_RESTART_KEY,
        JSON.stringify({ appVersion: patch.preparedVersion, buildId: patch.preparedBuildId })
      );
    } catch {}
  } else if (patch.preparedVersion === null && patch.preparedBuildId === null) {
    try {
      localStorage.removeItem(LS_PENDING_RESTART_KEY);
    } catch {}
  }
  if (patch.lastCheckAt) {
    const ms = Date.parse(patch.lastCheckAt);
    if (!Number.isNaN(ms) && ms > 0) setLastAutoUpdateCheckAtMs(ms);
  }
  cachedAutoUpdateState = { ...cachedAutoUpdateState, ...patch };
  if (typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent(AUTO_UPDATE_STATE_EVENT, { detail: cachedAutoUpdateState })
    );
  }
  return cachedAutoUpdateState;
}

export function subscribeAutoUpdateState(
  listener: (state: AutoUpdateRuntimeState) => void
): () => void {
  if (typeof window === "undefined") return () => {};
  const handler = () => {
    try {
      listener(cachedAutoUpdateState);
    } catch {}
  };
  window.addEventListener(AUTO_UPDATE_STATE_EVENT, handler);
  return () => window.removeEventListener(AUTO_UPDATE_STATE_EVENT, handler);
}

export function extractSemverFromTag(raw?: string | null): string {
  const str = String(raw || "").trim();
  if (!str) return "";
  const direct = str.match(/^v?(\d+\.\d+\.\d+)(?:$|[+-])/i);
  if (direct?.[1]) return direct[1];
  const embedded = str.match(/(?:^|[-_/v])(\d+\.\d+\.\d+)(?:$|[-_+/])/i);
  if (embedded?.[1]) return embedded[1];
  const any = str.match(/(\d+\.\d+\.\d+)/);
  return any?.[1] || "";
}

export type VersionBumpKind = "patch" | "minor" | "major";

export interface PlatformVersionsMap {
  web: string;
  electron: string;
  androidVersion: string;
  androidCode: number;
  iosVersion: string;
  iosBuildNumber: number;
  swCacheVersion: number;
}

export interface MultiPlatformVersionSnapshot {
  version: string;
  previousVersion?: string;
  buildCode: number;
  swCacheVersion: number;
  updatedAt: string;
  platforms: PlatformVersionsMap;
  updatedFiles?: string[];
}

export type AppUpdateStageId =
  | "checking"
  | "bump_version"
  | "building"
  | "downloading"
  | "extracting"
  | "installing"
  | "restarting"
  | "uploading"
  | "done"
  | "error";

export interface AppUpdateProgressState {
  active: boolean;
  mode: "install" | "publish" | "sw" | "build";
  stage: AppUpdateStageId;
  title: string;
  message: string;
  percent: number;
  targetVersion?: string;
  stepIndex: number;
  totalSteps: number;
  canMinimize?: boolean;
}

let currentUpdateProgress: AppUpdateProgressState | null = null;
const updateProgressListeners = new Set<(state: AppUpdateProgressState | null) => void>();
const otaAvailabilityListeners = new Set<(hasUpdate: boolean) => void>();

export function getAppUpdateProgress(): AppUpdateProgressState | null {
  return currentUpdateProgress;
}

export function subscribeAppUpdateProgress(
  listener: (state: AppUpdateProgressState | null) => void
): () => void {
  updateProgressListeners.add(listener);
  listener(currentUpdateProgress);
  return () => {
    updateProgressListeners.delete(listener);
  };
}

export function emitAppUpdateProgress(state: AppUpdateProgressState | null): void {
  currentUpdateProgress = state;
  updateProgressListeners.forEach((fn) => {
    try {
      fn(state);
    } catch {}
  });
}

export function clearAppUpdateProgress(): void {
  emitAppUpdateProgress(null);
}

export function subscribeOtaAvailabilityChange(
  listener: (hasUpdate: boolean) => void
): () => void {
  otaAvailabilityListeners.add(listener);
  return () => {
    otaAvailabilityListeners.delete(listener);
  };
}

export function emitOtaAvailabilityChange(hasUpdate: boolean): void {
  otaAvailabilityListeners.forEach((fn) => {
    try {
      fn(hasUpdate);
    } catch {}
  });
}

export function parseSemverTuple(raw?: string | null): [number, number, number] {
  const m = String(raw || "")
    .trim()
    .match(/(\d+)\.(\d+)\.(\d+)/);
  if (!m) return [0, 0, 0];
  return [
    Math.max(0, Number(m[1]) || 0),
    Math.max(0, Number(m[2]) || 0),
    Math.max(0, Number(m[3]) || 0),
  ];
}

export function compareSemver(a?: string | null, b?: string | null): number {
  const pa = parseSemverTuple(a);
  const pb = parseSemverTuple(b);
  for (let i = 0; i < 3; i++) {
    if (pa[i] !== pb[i]) return pa[i] > pb[i] ? 1 : -1;
  }
  return 0;
}

export type RuntimePlatformKind = "web" | "electron" | "android" | "ios";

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
  | "full_source_zip"
  | "android_apk"
  | "windows_exe";

export type CloudBuildPlatformTarget = "android" | "windows" | "ios" | "all" | "sync_only";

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

export interface InstalledOtaRecord {
  buildId: string;
  remoteMetaBuildId?: string;
  packageFileId?: string;
  packageModifiedTime?: string;
  checksum?: string;
  appVersion: string;
  installedAt: string;
  publishedAt: string;
  releaseNotes?: string;
  filesCount?: number;
  platform: RuntimePlatformKind;
}

export interface UpdateCheckResult {
  hasUpdate: boolean;
  justPublishedHere?: boolean;
  reason: "newer_remote" | "up_to_date" | "no_remote_package" | "not_connected";
  remoteMeta: OtaUpdateMeta | null;
  packageFileId: string | null;
  metaFileId: string | null;
  installedOta: InstalledOtaRecord | null;
}

export interface AndroidKeystoreStatus {
  configured: boolean;
  alias: string;
  commonName: string;
  orgName: string;
  sha1: string;
  sha256: string;
  createdAt: string;
  sizeBytes: number;
  syncedToRepo: boolean;
  lastSyncedAt: string | null;
  syncedRepoSlugs: string[];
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
  hasServerCloudToken?: boolean;
  serverTokenMasked?: string;
  serverGithubUsername?: string;
  serverDefaultRepoSlug?: string;
  activeBuildTarget: string | null;
  versionSnapshot?: MultiPlatformVersionSnapshot;
  androidKeystore?: AndroidKeystoreStatus;
  artifacts: {
    androidApkPath: string | null;
    androidApkSize: number | null;
    windowsExeName: string | null;
    windowsExeSize: number | null;
  };
}

export interface NativeSystemAppInfo {
  platform: RuntimePlatformKind;
  nativeVersion: string;
  nativeBuildCode: string;
  canRequestPackageInstalls?: boolean;
  source: "android_pm" | "capacitor_app" | "electron_app" | "web_bundle";
}

export interface GithubOtaCheckResult {
  ok: boolean;
  hasUpdate: boolean;
  reason: "newer_remote" | "up_to_date" | "no_remote_package" | "rate_limited";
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
  installedOta: InstalledOtaRecord | null;
  nativeSystemVersion?: string;
  nativeBuildCode?: string;
  nativeInstallerAsset?: CloudReleaseAssetInfo | null;
  nativeUpgradeVersion?: string;
  hasNativeSystemUpgrade?: boolean;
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

interface CapacitorWebViewPlugin {
  setServerBasePath(options: { path: string }): Promise<void>;
  setServerAssetPath(options: { path: string }): Promise<void>;
  getServerBasePath(): Promise<{ path: string }>;
  persistServerBasePath(): Promise<void>;
}

const CapacitorWebView = registerPlugin<CapacitorWebViewPlugin>("WebView");

export function getRuntimePlatform(): RuntimePlatformKind {
  if (isElectron()) return "electron";
  if (Capacitor.isNativePlatform()) {
    const p = Capacitor.getPlatform();
    if (p === "ios") return "ios";
    return "android";
  }
  return "web";
}

const DEFAULT_CLOUD_SERVER_BASES = [
  "https://ais-pre-rasdtfi2qyoftmcxklyp4b-177952784165.europe-west3.run.app",
  "https://ais-dev-rasdtfi2qyoftmcxklyp4b-177952784165.europe-west3.run.app",
];

async function resolveServerBaseCandidates(): Promise<string[]> {
  const bases: string[] = [];
  if (typeof window !== "undefined") {
    const origin = window.location.origin;
    if (
      origin &&
      !origin.includes("localhost") &&
      !origin.startsWith("file://") &&
      !origin.startsWith("capacitor://")
    ) {
      bases.push("");
      bases.push(origin);
    } else if (!Capacitor.isNativePlatform() && !isElectron() && origin.startsWith("http://localhost")) {
      bases.push("");
    }
  }
  try {
    const saved = await googleDrive.getStoredValue("saved_cloud_run_url");
    if (saved && saved.startsWith("http") && !bases.includes(saved)) {
      bases.push(saved.replace(/\/+$/, ""));
    }
  } catch {}
  for (const url of DEFAULT_CLOUD_SERVER_BASES) {
    if (!bases.includes(url)) bases.push(url);
  }
  return bases;
}

async function fetchWithTimeout(
  url: string,
  init?: RequestInit,
  timeoutMs = 20000
): Promise<Response> {
  if (typeof AbortController === "undefined" || timeoutMs <= 0) {
    return fetch(url, init);
  }
  const controller = new AbortController();
  const externalSignal = init?.signal;
  const onExternalAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort();
    } else {
      externalSignal.addEventListener("abort", onExternalAbort, { once: true });
    }
  }
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
    if (externalSignal) {
      externalSignal.removeEventListener("abort", onExternalAbort);
    }
  }
}

function getHeaderCaseInsensitive(
  headers: Record<string, string> | undefined,
  name: string
): string {
  if (!headers) return "";
  const lower = name.toLowerCase();
  for (const key of Object.keys(headers)) {
    if (key.toLowerCase() === lower) return String(headers[key] || "");
  }
  return "";
}

function isSameHostUrl(a: string, b: string): boolean {
  try {
    return new URL(a).origin === new URL(b).origin;
  } catch {
    return false;
  }
}

function decodeNativeHttpBinaryData(data: unknown): Uint8Array | null {
  if (!data) return null;
  if (data instanceof Uint8Array) return data;
  if (data instanceof ArrayBuffer) return new Uint8Array(data);
  if (typeof data === "string") {
    const trimmed = data.trim();
    if (!trimmed) return null;
    try {
      const cleaned = trimmed.includes(",") && trimmed.startsWith("data:")
        ? trimmed.slice(trimmed.indexOf(",") + 1)
        : trimmed;
      const bytes = base64ToUint8Array(cleaned);
      if (bytes && bytes.byteLength > 0) return bytes;
    } catch {}
  }
  return null;
}

async function nativeHttpDownloadBytes(options: {
  url: string;
  method?: "GET" | "POST";
  headers?: Record<string, string>;
  data?: unknown;
  connectTimeout?: number;
  readTimeout?: number;
  maxRedirects?: number;
}): Promise<{ ok: boolean; status: number; contentType: string; bytes: Uint8Array | null; errorText?: string }> {
  let currentUrl = options.url;
  let currentMethod: "GET" | "POST" = options.method || "GET";
  let currentHeaders: Record<string, string> = { ...(options.headers || {}) };
  let currentData: unknown = options.data;
  const maxRedirects = options.maxRedirects ?? 5;

  for (let hop = 0; hop <= maxRedirects; hop++) {
    const res = await CapacitorHttp.request({
      url: currentUrl,
      method: currentMethod,
      headers: currentHeaders,
      data: currentData,
      responseType: "arraybuffer",
      disableRedirects: true,
      connectTimeout: options.connectTimeout ?? 15000,
      readTimeout: options.readTimeout ?? 45000,
    });

    const status = Number(res?.status || 0);
    const contentType = getHeaderCaseInsensitive(res?.headers, "content-type").toLowerCase();

    if (status >= 300 && status < 400) {
      const loc = getHeaderCaseInsensitive(res?.headers, "location");
      if (!loc) {
        return { ok: false, status, contentType, bytes: null, errorText: `Redirect (${status}) without Location header` };
      }
      const nextUrl = new URL(loc, currentUrl).toString();
      // Drop Authorization when following cross-origin redirects (e.g. GitHub -> objects.githubusercontent.com)
      if (!isSameHostUrl(currentUrl, nextUrl)) {
        for (const k of Object.keys(currentHeaders)) {
          if (k.toLowerCase() === "authorization" || k.toLowerCase() === "cookie") {
            delete currentHeaders[k];
          }
        }
      }
      if (status === 301 || status === 302 || status === 303) {
        currentMethod = "GET";
        currentData = undefined;
        for (const k of Object.keys(currentHeaders)) {
          if (k.toLowerCase() === "content-type") delete currentHeaders[k];
        }
      }
      currentUrl = nextUrl;
      continue;
    }

    if (status >= 200 && status < 300) {
      return {
        ok: true,
        status,
        contentType,
        bytes: decodeNativeHttpBinaryData(res?.data),
      };
    }

    let errorText = "";
    if (typeof res?.data === "string") {
      errorText = res.data;
    } else if (res?.data && typeof res.data === "object") {
      try {
        errorText = JSON.stringify(res.data);
      } catch {}
    }
    return { ok: false, status, contentType, bytes: null, errorText };
  }

  return { ok: false, status: 0, contentType: "", bytes: null, errorText: "Too many redirects" };
}

async function downloadBinaryFromUrl(options: {
  url: string;
  headers?: Record<string, string>;
  timeoutMs?: number;
  onProgress?: (loadedBytes: number, totalBytes: number) => void;
}): Promise<Uint8Array> {
  const timeoutMs = options.timeoutMs ?? 45000;
  if (Capacitor.isNativePlatform()) {
    const res = await nativeHttpDownloadBytes({
      url: options.url,
      method: "GET",
      headers: options.headers,
      connectTimeout: 15000,
      readTimeout: timeoutMs,
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    if (res.contentType.includes("text/html")) {
      throw new Error("استجابة HTML غير صالحة بدل حزمة ZIP");
    }
    if (!res.bytes || res.bytes.byteLength === 0) {
      throw new Error("الملف المنزل فارغ");
    }
    options.onProgress?.(res.bytes.byteLength, res.bytes.byteLength);
    return res.bytes;
  }

  const res = await fetchWithTimeout(
    options.url,
    {
      method: "GET",
      headers: options.headers,
      cache: "no-store",
    },
    timeoutMs
  );
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}`);
  }
  const ct = (res.headers.get("content-type") || "").toLowerCase();
  if (ct.includes("text/html")) {
    throw new Error("استجابة HTML غير صالحة بدل حزمة ZIP");
  }
  const totalBytes = Number(res.headers.get("content-length") || 0) || 0;
  if (res.body && typeof res.body.getReader === "function" && options.onProgress) {
    const reader = res.body.getReader();
    const chunks: Uint8Array[] = [];
    let loaded = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value && value.byteLength > 0) {
        chunks.push(value);
        loaded += value.byteLength;
        options.onProgress(loaded, totalBytes);
      }
    }
    const merged = new Uint8Array(loaded);
    let offset = 0;
    for (const c of chunks) {
      merged.set(c, offset);
      offset += c.byteLength;
    }
    return merged;
  }
  const arr = new Uint8Array(await res.arrayBuffer());
  options.onProgress?.(arr.byteLength, totalBytes || arr.byteLength);
  return arr;
}

async function fetchJsonViaNativeOrWeb<T = any>(
  url: string,
  headers?: Record<string, string>,
  timeoutMs = 15000
): Promise<T | null> {
  if (Capacitor.isNativePlatform()) {
    const res = await nativeHttpDownloadBytes({
      url,
      method: "GET",
      headers,
      connectTimeout: 10000,
      readTimeout: timeoutMs,
    });
    if (!res.ok || !res.bytes) return null;
    try {
      return JSON.parse(strFromU8(res.bytes)) as T;
    } catch {
      return null;
    }
  }
  const res = await fetchWithTimeout(url, { method: "GET", headers, cache: "no-store" }, timeoutMs);
  if (!res.ok) return null;
  return (await res.json().catch(() => null)) as T | null;
}

async function downloadBackendBinaryWithFallback(
  apiPath: string,
  bodyObj: Record<string, unknown>,
  defaultErrorMsg: string,
  timeoutMs = 45000,
  onProgress?: (loadedBytes: number, totalBytes: number) => void
): Promise<Uint8Array> {
  const candidates = await resolveServerBaseCandidates();
  let lastError: unknown = null;

  for (const base of candidates) {
    const targetUrl = base ? `${base}${apiPath}` : apiPath;
    try {
      if (Capacitor.isNativePlatform()) {
        if (!base) continue;
        // Bypass CapacitorHttp's window.fetch POST patch which decodes binary ZIP responses as UTF-8 text
        const res = await nativeHttpDownloadBytes({
          url: targetUrl,
          method: "POST",
          headers: { "Content-Type": "application/json" },
          data: bodyObj,
          connectTimeout: 12000,
          readTimeout: timeoutMs,
        });
        if (res.ok && !res.contentType.includes("text/html") && res.bytes && res.bytes.byteLength > 0) {
          onProgress?.(res.bytes.byteLength, res.bytes.byteLength);
          return res.bytes;
        }
        if (res.errorText && res.contentType.includes("application/json")) {
          try {
            const parsed = JSON.parse(res.errorText);
            if (parsed?.message) {
              lastError = new Error(parsed.message);
              if (res.status >= 400 && res.status < 500 && res.status !== 404) {
                throw lastError;
              }
              continue;
            }
          } catch (innerErr) {
            if (innerErr === lastError) throw innerErr;
          }
        }
        lastError = new Error(`HTTP ${res.status || "error"}`);
        continue;
      }

      const res = await fetchWithTimeout(
        targetUrl,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(bodyObj),
        },
        timeoutMs
      );
      const ct = (res.headers.get("content-type") || "").toLowerCase();
      if (ct.includes("text/html")) {
        lastError = new Error("تعذر الوصول لخادم البناء (استجابة HTML غير صالحة).");
        continue;
      }
      if (!res.ok) {
        const err = await res.json().catch(() => null);
        lastError = new Error(err?.message || defaultErrorMsg);
        if (res.status >= 400 && res.status < 500 && res.status !== 404 && ct.includes("application/json")) {
          throw lastError;
        }
        continue;
      }
      const totalBytes = Number(res.headers.get("content-length") || 0) || 0;
      if (res.body && typeof res.body.getReader === "function" && onProgress) {
        const reader = res.body.getReader();
        const chunks: Uint8Array[] = [];
        let loaded = 0;
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (value && value.byteLength > 0) {
            chunks.push(value);
            loaded += value.byteLength;
            onProgress(loaded, totalBytes);
          }
        }
        const merged = new Uint8Array(loaded);
        let offset = 0;
        for (const c of chunks) {
          merged.set(c, offset);
          offset += c.byteLength;
        }
        return merged;
      }
      const arr = new Uint8Array(await res.arrayBuffer());
      onProgress?.(arr.byteLength, totalBytes || arr.byteLength);
      return arr;
    } catch (err) {
      lastError = err;
    }
  }

  throw lastError instanceof Error ? lastError : new Error(defaultErrorMsg);
}

async function fetchApiWithFallback(
  apiPath: string,
  init?: RequestInit,
  timeoutMs = 18000
): Promise<Response> {
  const candidates = await resolveServerBaseCandidates();
  let lastError: unknown = null;
  let lastRes: Response | null = null;
  let lastHtmlStatus: number | null = null;
  for (const base of candidates) {
    const targetUrl = base ? `${base}${apiPath}` : apiPath;
    try {
      const res = await fetchWithTimeout(targetUrl, init, timeoutMs);
      const contentType = (res.headers.get("content-type") || "").toLowerCase();
      const isHtmlProxyWall = contentType.includes("text/html");
      const isJsonResponse = contentType.includes("application/json");
      if (isHtmlProxyWall) {
        lastHtmlStatus = res.status || 502;
        continue;
      }
      if (res.ok) {
        return res;
      }
      if (res.status >= 400 && res.status < 500 && res.status !== 404 && isJsonResponse) {
        return res;
      }
      lastRes = res;
    } catch (err) {
      lastError = err;
    }
  }
  if (lastRes) return lastRes;
  if (lastError instanceof Error) {
    if (lastError.name === "AbortError") {
      throw new Error(
        `انتهت مهلة الاتصال بخادم البناء السحابي (${Math.round(timeoutMs / 1000)} ثانية). أعد المحاولة بعد لحظات.`
      );
    }
    throw lastError;
  }
  if (lastHtmlStatus !== null) {
    throw new Error(
      `خادم البناء السحابي غير متاح حالياً أو أعاد صفحة مصادقة (HTTP ${lastHtmlStatus}). تأكد من فتح نسخة الويب النشطة ثم أعد المحاولة.`
    );
  }
  throw new Error("تعذر الاتصال بخادم البناء السحابي.");
}

async function writeSwOtaStateDirectlyToIdb(state: {
  buildId: string;
  appVersion: string;
  publishedAt: string;
}): Promise<void> {
  if (typeof indexedDB === "undefined") return;
  await new Promise<void>((resolve) => {
    try {
      const req = indexedDB.open("AndrewBackgroundSyncDB", 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains("syncStore")) {
          db.createObjectStore("syncStore");
        }
      };
      req.onsuccess = () => {
        const db = req.result;
        try {
          const tx = db.transaction("syncStore", "readwrite");
          tx.objectStore("syncStore").put(
            { ...state, active: true, updatedAt: Date.now() },
            "ota_update_state"
          );
          tx.oncomplete = () => {
            try { db.close(); } catch {}
            resolve();
          };
          tx.onerror = () => {
            try { db.close(); } catch {}
            resolve();
          };
        } catch {
          try { db.close(); } catch {}
          resolve();
        }
      };
      req.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

async function clearSwOtaStateInIdb(): Promise<void> {
  if (typeof indexedDB === "undefined") return;
  await new Promise<void>((resolve) => {
    try {
      const req = indexedDB.open("AndrewBackgroundSyncDB", 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains("syncStore")) {
          db.createObjectStore("syncStore");
        }
      };
      req.onsuccess = () => {
        const db = req.result;
        try {
          const tx = db.transaction("syncStore", "readwrite");
          tx.objectStore("syncStore").delete("ota_update_state");
          tx.oncomplete = () => {
            try { db.close(); } catch {}
            resolve();
          };
          tx.onerror = () => {
            try { db.close(); } catch {}
            resolve();
          };
        } catch {
          try { db.close(); } catch {}
          resolve();
        }
      };
      req.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

async function postSwMessageWithAck(message: Record<string, unknown>, timeoutMs = 1500): Promise<void> {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;
  try {
    let reg = await navigator.serviceWorker.getRegistration().catch(() => undefined);
    if (!reg) {
      reg = await navigator.serviceWorker.register("/sw.js").catch(() => undefined);
    }
    const targetWorker = navigator.serviceWorker.controller || reg?.active || reg?.waiting || reg?.installing;
    if (!targetWorker) return;
    await new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, timeoutMs);
      try {
        const ch = new MessageChannel();
        ch.port1.onmessage = () => {
          clearTimeout(timer);
          resolve();
        };
        targetWorker.postMessage(message, [ch.port2]);
      } catch {
        clearTimeout(timer);
        try {
          targetWorker.postMessage(message);
        } catch {}
        resolve();
      }
    });
  } catch {}
}

interface AcknowledgedOtaStore {
  buildIds: string[];
  checksums: string[];
  packageFileIds: string[];
  latestPublishedAtMs: number;
  latestAppVersion: string;
}

function getAcknowledgedUpdates(): AcknowledgedOtaStore {
  try {
    const raw = localStorage.getItem(LS_ACKNOWLEDGED_UPDATE_KEY);
    if (!raw) {
      return {
        buildIds: [],
        checksums: [],
        packageFileIds: [],
        latestPublishedAtMs: 0,
        latestAppVersion: "",
      };
    }
    const parsed = JSON.parse(raw);
    return {
      buildIds: Array.isArray(parsed?.buildIds) ? parsed.buildIds.slice(-20) : [],
      checksums: Array.isArray(parsed?.checksums) ? parsed.checksums.slice(-20) : [],
      packageFileIds: Array.isArray(parsed?.packageFileIds) ? parsed.packageFileIds.slice(-20) : [],
      latestPublishedAtMs: Number(parsed?.latestPublishedAtMs || 0),
      latestAppVersion: typeof parsed?.latestAppVersion === "string" ? parsed.latestAppVersion : "",
    };
  } catch {
    return {
      buildIds: [],
      checksums: [],
      packageFileIds: [],
      latestPublishedAtMs: 0,
      latestAppVersion: "",
    };
  }
}

function recordAcknowledgedUpdate(info: {
  buildIds?: Array<string | undefined | null>;
  checksum?: string | null;
  packageFileId?: string | null;
  publishedAt?: string | null;
  appVersion?: string | null;
}): void {
  try {
    const prev = getAcknowledgedUpdates();
    const buildIdSet = new Set(prev.buildIds);
    for (const id of info.buildIds || []) {
      if (id && typeof id === "string") buildIdSet.add(id);
    }
    const checksumSet = new Set(prev.checksums);
    if (info.checksum) checksumSet.add(info.checksum);
    const pkgIdSet = new Set(prev.packageFileIds);
    if (info.packageFileId) pkgIdSet.add(info.packageFileId);

    const pubMs = info.publishedAt ? Date.parse(info.publishedAt) : 0;
    const latestPublishedAtMs =
      !Number.isNaN(pubMs) && pubMs > prev.latestPublishedAtMs
        ? pubMs
        : prev.latestPublishedAtMs;

    const candidateVer = info.appVersion || "";
    const latestAppVersion =
      candidateVer &&
      (!prev.latestAppVersion || compareSemver(candidateVer, prev.latestAppVersion) >= 0)
        ? candidateVer
        : prev.latestAppVersion;

    localStorage.setItem(
      LS_ACKNOWLEDGED_UPDATE_KEY,
      JSON.stringify({
        buildIds: Array.from(buildIdSet).slice(-20),
        checksums: Array.from(checksumSet).slice(-20),
        packageFileIds: Array.from(pkgIdSet).slice(-20),
        latestPublishedAtMs,
        latestAppVersion,
      })
    );
  } catch {}
}

let cachedNativeSystemInfo: NativeSystemAppInfo | null = null;

export async function getNativeSystemAppInfo(
  forceRefresh = false
): Promise<NativeSystemAppInfo> {
  if (cachedNativeSystemInfo && !forceRefresh) {
    return cachedNativeSystemInfo;
  }
  const platform = getRuntimePlatform();

  if (platform === "electron") {
    const ipc = getIpcRenderer();
    if (ipc) {
      try {
        const res = await ipc.invoke("get-app-version");
        const ver = typeof res?.version === "string" && res.version.trim()
          ? res.version.trim()
          : APP_BUNDLE_VERSION;
        cachedNativeSystemInfo = {
          platform,
          nativeVersion: ver,
          nativeBuildCode: "",
          source: "electron_app",
        };
        return cachedNativeSystemInfo;
      } catch {}
    }
    cachedNativeSystemInfo = {
      platform,
      nativeVersion: APP_BUNDLE_VERSION,
      nativeBuildCode: "",
      source: "web_bundle",
    };
    return cachedNativeSystemInfo;
  }

  if (platform === "android") {
    try {
      const bgPlugin = getNativeBackgroundNotificationsPlugin();
      const pmInfo = await bgPlugin?.getInstalledAppVersion?.();
      if (pmInfo?.versionName) {
        cachedNativeSystemInfo = {
          platform,
          nativeVersion: pmInfo.versionName.trim(),
          nativeBuildCode: pmInfo.versionCode ? String(pmInfo.versionCode) : "",
          canRequestPackageInstalls: Boolean(pmInfo.canRequestPackageInstalls),
          source: "android_pm",
        };
        return cachedNativeSystemInfo;
      }
    } catch {}
    try {
      const appInfo = await CapacitorApp.getInfo();
      if (appInfo?.version) {
        cachedNativeSystemInfo = {
          platform,
          nativeVersion: String(appInfo.version).trim(),
          nativeBuildCode: String(appInfo.build || ""),
          source: "capacitor_app",
        };
        return cachedNativeSystemInfo;
      }
    } catch {}
  }

  if (platform === "ios") {
    try {
      const appInfo = await CapacitorApp.getInfo();
      if (appInfo?.version) {
        cachedNativeSystemInfo = {
          platform,
          nativeVersion: String(appInfo.version).trim(),
          nativeBuildCode: String(appInfo.build || ""),
          source: "capacitor_app",
        };
        return cachedNativeSystemInfo;
      }
    } catch {}
  }

  cachedNativeSystemInfo = {
    platform,
    nativeVersion: APP_BUNDLE_VERSION,
    nativeBuildCode: "",
    source: "web_bundle",
  };
  return cachedNativeSystemInfo;
}

function getEffectiveFactoryVersion(): string {
  const nativeVer = cachedNativeSystemInfo?.nativeVersion;
  if (nativeVer && compareSemver(nativeVer, APP_BUNDLE_VERSION) > 0) {
    return nativeVer;
  }
  return APP_BUNDLE_VERSION;
}

function isFactoryStrictlyNewerThanOta(ota: InstalledOtaRecord): boolean {
  const verDiff = compareSemver(getEffectiveFactoryVersion(), ota.appVersion);
  if (verDiff > 0) return true;
  if (verDiff < 0) return false;
  if (FACTORY_BUILT_AT_MS > 0 && ota.publishedAt) {
    const pubMs = Date.parse(ota.publishedAt);
    if (!Number.isNaN(pubMs) && FACTORY_BUILT_AT_MS > pubMs + 180_000) {
      return true;
    }
  }
  return false;
}

export function getStoredInstalledOta(): InstalledOtaRecord | null {
  try {
    const raw = localStorage.getItem(LS_INSTALLED_OTA_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed.buildId === "string" ? parsed : null;
  } catch {
    return null;
  }
}

interface StoredLiveVersionRecord {
  version: string;
  buildCode?: number;
  swCacheVersion?: number;
  updatedAt: string;
}

export function getStoredLiveAppVersion(): StoredLiveVersionRecord | null {
  try {
    const raw = localStorage.getItem(LS_LIVE_VERSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    const ver = typeof parsed?.version === "string" ? extractSemverFromTag(parsed.version) : "";
    if (!ver) return null;
    return {
      version: ver,
      buildCode: typeof parsed.buildCode === "number" ? parsed.buildCode : undefined,
      swCacheVersion: typeof parsed.swCacheVersion === "number" ? parsed.swCacheVersion : undefined,
      updatedAt: typeof parsed.updatedAt === "string" ? parsed.updatedAt : new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

export function recordLiveAppVersion(
  rawVersion?: string | null,
  meta?: { buildCode?: number; swCacheVersion?: number; allowDowngrade?: boolean }
): string {
  const clean = extractSemverFromTag(rawVersion);
  if (!clean) return getEffectiveAppVersion();
  try {
    const prev = getStoredLiveAppVersion();
    const shouldWrite =
      !prev ||
      Boolean(meta?.allowDowngrade) ||
      compareSemver(clean, prev.version) > 0 ||
      (meta?.buildCode && meta.buildCode !== prev.buildCode) ||
      (meta?.swCacheVersion && meta.swCacheVersion !== prev.swCacheVersion);
    if (shouldWrite) {
      const next: StoredLiveVersionRecord = {
        version: clean,
        buildCode: meta?.buildCode ?? prev?.buildCode,
        swCacheVersion: meta?.swCacheVersion ?? prev?.swCacheVersion,
        updatedAt: new Date().toISOString(),
      };
      localStorage.setItem(LS_LIVE_VERSION_KEY, JSON.stringify(next));
      if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent(APP_VERSION_CHANGED_EVENT, { detail: next }));
      }
    }
  } catch {}
  return getEffectiveAppVersion();
}

export function subscribeToAppVersionChange(listener: (version: string) => void): () => void {
  if (typeof window === "undefined") return () => {};
  const handler = () => {
    try {
      listener(getEffectiveAppVersion());
    } catch {}
  };
  window.addEventListener(APP_VERSION_CHANGED_EVENT, handler);
  return () => window.removeEventListener(APP_VERSION_CHANGED_EVENT, handler);
}

export function getEffectiveAppVersion(): string {
  const factoryVer = getEffectiveFactoryVersion();
  const installed = getStoredInstalledOta();
  const live = getStoredLiveAppVersion();
  let best = factoryVer;
  if (installed && !isFactoryStrictlyNewerThanOta(installed) && installed.appVersion) {
    if (compareSemver(installed.appVersion, best) > 0) {
      best = installed.appVersion;
    }
  }
  if (live?.version && compareSemver(live.version, best) > 0) {
    best = live.version;
  }
  return best;
}

const flushCloudAuthBeforeUpdate = async (): Promise<void> => {
  try {
    await googleDrive.persistCloudAuthSnapshot();
  } catch {}
};

export async function reconcileStaleOtaRecord(): Promise<InstalledOtaRecord | null> {
  const stored = getStoredInstalledOta();
  if (!stored) return null;
  if (!isFactoryStrictlyNewerThanOta(stored)) return stored;

  await flushCloudAuthBeforeUpdate();

  recordAcknowledgedUpdate({
    buildIds: [stored.buildId, stored.remoteMetaBuildId],
    checksum: stored.checksum,
    packageFileId: stored.packageFileId,
    publishedAt: stored.publishedAt,
    appVersion: stored.appVersion,
  });

  try {
    localStorage.removeItem(LS_INSTALLED_OTA_KEY);
  } catch {}

  const platform = getRuntimePlatform();
  if (platform === "android" || platform === "ios") {
    try {
      await CapacitorWebView.setServerAssetPath({ path: "public" });
      await CapacitorWebView.persistServerBasePath();
    } catch {}
    try {
      await Filesystem.rmdir({
        path: "andrew_update",
        directory: Directory.Data,
        recursive: true,
      });
    } catch {}
  } else if (platform === "web") {
    await clearSwOtaStateInIdb().catch(() => {});
    if (typeof window !== "undefined" && "caches" in window) {
      await caches.delete(OTA_WEB_CACHE_NAME).catch(() => {});
    }
    await postSwMessageWithAck({ type: "CLEAR_OTA_CACHE" }).catch(() => {});
  }
  return null;
}

export function getStoredLastPublishedOta(): {
  buildId: string;
  checksum?: string;
  publishedAt: string;
  appVersion: string;
} | null {
  try {
    const raw = localStorage.getItem(LS_PUBLISHED_OTA_KEY);
    if (!raw) return null;
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export async function getActiveOtaStatus(): Promise<{
  platform: RuntimePlatformKind;
  isOtaActive: boolean;
  installedOta: InstalledOtaRecord | null;
  basePath?: string;
  nativeSystemVersion?: string;
  nativeBuildCode?: string;
  canRequestPackageInstalls?: boolean;
}> {
  const nativeInfo = await getNativeSystemAppInfo(true);
  const platform = nativeInfo.platform;
  const stored = await reconcileStaleOtaRecord();

  if (platform === "electron") {
    const ipc = getIpcRenderer();
    if (ipc) {
      try {
        const res = await ipc.invoke("get-ota-status");
        if (res?.hasOta) {
          return {
            platform,
            isOtaActive: true,
            installedOta: stored || (res.meta
              ? {
                  buildId: res.meta.buildId,
                  checksum: res.meta.checksum,
                  appVersion: res.meta.appVersion || APP_BUNDLE_VERSION,
                  installedAt: res.meta.publishedAt || new Date().toISOString(),
                  publishedAt: res.meta.publishedAt || new Date().toISOString(),
                  releaseNotes: res.meta.releaseNotes,
                  filesCount: res.meta.filesCount,
                  platform,
                }
              : null),
            basePath: res.updateDir,
            nativeSystemVersion: nativeInfo.nativeVersion,
            nativeBuildCode: nativeInfo.nativeBuildCode,
          };
        }
        return {
          platform,
          isOtaActive: false,
          installedOta: null,
          nativeSystemVersion: nativeInfo.nativeVersion,
          nativeBuildCode: nativeInfo.nativeBuildCode,
        };
      } catch {}
    }
  }

  if (platform === "android" || platform === "ios") {
    try {
      const res = await CapacitorWebView.getServerBasePath();
      const basePath = res?.path || "";
      const isOta = Boolean(basePath && basePath.includes("andrew_update"));
      return {
        platform,
        isOtaActive: isOta,
        installedOta: isOta ? stored : null,
        basePath,
        nativeSystemVersion: nativeInfo.nativeVersion,
        nativeBuildCode: nativeInfo.nativeBuildCode,
        canRequestPackageInstalls: nativeInfo.canRequestPackageInstalls,
      };
    } catch {}
  }

  return {
    platform,
    isOtaActive: Boolean(stored),
    installedOta: stored,
    nativeSystemVersion: nativeInfo.nativeVersion,
    nativeBuildCode: nativeInfo.nativeBuildCode,
  };
}

function getMimeTypeForPath(filePath: string): string {
  const lower = filePath.toLowerCase();
  if (lower.endsWith(".html") || lower.endsWith(".htm")) return "text/html; charset=utf-8";
  if (lower.endsWith(".js") || lower.endsWith(".mjs")) return "application/javascript; charset=utf-8";
  if (lower.endsWith(".css")) return "text/css; charset=utf-8";
  if (lower.endsWith(".json") || lower.endsWith(".webmanifest")) return "application/json; charset=utf-8";
  if (lower.endsWith(".png")) return "image/png";
  if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
  if (lower.endsWith(".webp")) return "image/webp";
  if (lower.endsWith(".svg")) return "image/svg+xml";
  if (lower.endsWith(".ico")) return "image/x-icon";
  if (lower.endsWith(".wasm")) return "application/wasm";
  if (lower.endsWith(".woff2")) return "font/woff2";
  if (lower.endsWith(".woff")) return "font/woff";
  if (lower.endsWith(".ttf")) return "font/ttf";
  if (lower.endsWith(".txt")) return "text/plain; charset=utf-8";
  return "application/octet-stream";
}

function sanitizeArchiveEntries(rawEntries: Record<string, Uint8Array>): Record<string, Uint8Array> {
  const keys = Object.keys(rawEntries)
    .map((k) => k.replace(/\\/g, "/").replace(/^\/+/, ""))
    .filter((k) => k && !k.endsWith("/") && !k.includes("..") && !k.startsWith("__MACOSX/"));

  const hasExactRootIndex = keys.includes("index.html");
  const hasAnyRootIndex = keys.some((k) => k.toLowerCase() === "index.html");

  // Auto-strip single leading folder such as "dist/index.html" or "repo-main/dist/index.html" -> "index.html"
  let stripPrefix = "";
  if (!hasExactRootIndex && !hasAnyRootIndex) {
    const nestedMatches = keys
      .filter((k) => k.toLowerCase().endsWith("/index.html"))
      .sort((a, b) => a.length - b.length);
    if (nestedMatches.length > 0) {
      const idxEntry = nestedMatches[0];
      stripPrefix = idxEntry.slice(0, idxEntry.length - "index.html".length);
    }
  }

  const normalized: Record<string, Uint8Array> = {};
  for (const rawKey of Object.keys(rawEntries)) {
    let rel = rawKey.replace(/\\/g, "/").replace(/^\/+/, "");
    if (!rel || rel.endsWith("/") || rel.includes("..") || rel.startsWith("__MACOSX/")) continue;
    if (stripPrefix && rel.startsWith(stripPrefix)) {
      rel = rel.slice(stripPrefix.length);
    }
    if (!rel) continue;
    if (rel.toLowerCase() === "index.html") {
      rel = "index.html";
    }
    if (rel.endsWith(".map")) continue;
    if (rel.startsWith("assets/aistudio/") && !rel.endsWith("/1024__55_cc0518bd.png")) continue;
    normalized[rel] = rawEntries[rawKey];
  }

  return normalized;
}

async function computeQuickChecksum(bytes: Uint8Array): Promise<string> {
  try {
    if (typeof crypto !== "undefined" && crypto.subtle) {
      const digest = await crypto.subtle.digest("SHA-256", bytes.slice().buffer);
      return Array.from(new Uint8Array(digest))
        .map((b) => b.toString(16).padStart(2, "0"))
        .join("")
        .slice(0, 16);
    }
  } catch {}
  let hash = 2166136261;
  for (let i = 0; i < bytes.byteLength; i += Math.max(1, Math.floor(bytes.byteLength / 4096))) {
    hash ^= bytes[i];
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

function unwrapNestedZipIfNeeded(zipBytes: Uint8Array, depth = 0): Record<string, Uint8Array> {
  const unpacked = unzipSync(zipBytes);
  const nonDirKeys = Object.keys(unpacked).filter(
    (k) =>
      k &&
      !k.endsWith("/") &&
      !k.startsWith("__MACOSX/") &&
      unpacked[k] &&
      unpacked[k].byteLength > 0
  );

  const hasIndexHtml = nonDirKeys.some((k) => {
    const lower = k.replace(/\\/g, "/").toLowerCase();
    return lower === "index.html" || lower.endsWith("/index.html");
  });
  if (hasIndexHtml || depth >= 3) {
    return unpacked;
  }

  // GitHub Actions OTA artifact contains TWO files: Andrew_App_Update_Package.zip + Andrew_App_Update_Meta.json
  const zipCandidates = nonDirKeys.filter((k) => k.toLowerCase().endsWith(".zip"));
  if (zipCandidates.length === 0) {
    return unpacked;
  }

  const preferredZipKey =
    zipCandidates.find((k) => /andrew_app_update_package\.zip$/i.test(k)) ||
    zipCandidates.find((k) => /(ota|update|web|dist|bundle).*\.zip$/i.test(k)) ||
    zipCandidates.sort((a, b) => (unpacked[b]?.byteLength || 0) - (unpacked[a]?.byteLength || 0))[0];

  if (!preferredZipKey) {
    return unpacked;
  }

  try {
    const inner = unwrapNestedZipIfNeeded(unpacked[preferredZipKey], depth + 1);
    const innerHasMeta = Object.keys(inner).some((k) => {
      const lower = k.replace(/\\/g, "/").toLowerCase();
      return lower === "andrew-ota-meta.json" || lower.endsWith("/andrew-ota-meta.json");
    });
    if (!innerHasMeta) {
      const outerMetaKey = nonDirKeys.find((k) =>
        /(andrew_app_update_meta|andrew-ota-meta)\.json$/i.test(k)
      );
      if (outerMetaKey && unpacked[outerMetaKey]) {
        inner["andrew-ota-meta.json"] = unpacked[outerMetaKey];
      }
    }
    return inner;
  } catch {
    return unpacked;
  }
}

export async function publishCurrentBuildToDrive(options: {
  releaseNotes?: string;
  rebuildFirst?: boolean;
  bumpVersion?: boolean;
  bumpType?: VersionBumpKind;
  includeWasm?: boolean;
  customZipFile?: File;
  customOtaZipBytes?: Uint8Array;
  customOtaSourceLabel?: string;
  customFolderFiles?: FileList | File[];
  cloudFallback?: {
    token: string;
    repoSlug: string;
    releaseAssetId?: number;
    artifactId?: number;
  };
  onProgress?: (pct: number, msg: string) => void;
}): Promise<{
  meta: OtaUpdateMeta;
  packageFileId: string;
  metaFileId: string;
  versionSnapshot?: MultiPlatformVersionSnapshot;
}> {
  const reportPublishProgress = (
    pct: number,
    msg: string,
    stage: AppUpdateStageId = "building",
    stepIndex = 1
  ) => {
    options.onProgress?.(pct, msg);
    emitAppUpdateProgress({
      active: true,
      mode: "publish",
      stage,
      title: "نشر تحديث جديد إلى Google Drive",
      message: msg,
      percent: pct,
      stepIndex,
      totalSteps: 4,
      canMinimize: true,
    });
  };

  const connected =
    googleDrive.hasToken() || (await googleDrive.restoreSession().catch(() => false));
  if (!connected) {
    throw new Error("يرجى ربط حساب Google Drive أولاً قبل نشر التحديث.");
  }

  let meta: OtaUpdateMeta | null = null;
  let zipBytes: Uint8Array | null = null;
  let versionSnapshot: MultiPlatformVersionSnapshot | undefined;

  const packSanitizedArchiveToOta = async (
    rawMap: Record<string, Uint8Array>,
    defaultNotes: string
  ): Promise<{ meta: OtaUpdateMeta; zipBytes: Uint8Array }> => {
    let embeddedMeta: Partial<OtaUpdateMeta> | null = null;
    for (const k of Object.keys(rawMap)) {
      if (k.replace(/\\/g, "/").endsWith("andrew-ota-meta.json")) {
        try {
          embeddedMeta = JSON.parse(strFromU8(rawMap[k]));
        } catch {}
        break;
      }
    }
    const cleaned = sanitizeArchiveEntries(rawMap);
    if (!cleaned["index.html"]) {
      throw new Error("الحزمة المختارة لا تحتوي على index.html لتطبيق الويب المبني.");
    }
    delete cleaned["andrew-ota-meta.json"];
    const publishedAt = new Date().toISOString();
    const rawBytes = Object.values(cleaned).reduce((s, u) => s + u.byteLength, 0);
    const compressed = zipSync(cleaned, { level: 6 });
    const checksum = await computeQuickChecksum(compressed);
    const embeddedVer =
      typeof embeddedMeta?.appVersion === "string" && embeddedMeta.appVersion.trim()
        ? embeddedMeta.appVersion.trim()
        : "";
    const ver =
      embeddedVer && compareSemver(embeddedVer, APP_BUNDLE_VERSION) > 0
        ? embeddedVer
        : embeddedVer || getEffectiveAppVersion();
    const buildId = `${ver}+${publishedAt.replace(/[:T.Z-]/g, "").slice(0, 14)}.${checksum.slice(0, 6)}`;
    const nextMeta: OtaUpdateMeta = {
      schemaVersion: 1,
      appVersion: ver,
      buildId,
      publishedAt,
      releaseNotes: options.releaseNotes?.trim() || embeddedMeta?.releaseNotes || defaultNotes,
      filesCount: Object.keys(cleaned).length,
      rawBytes,
      packageSizeBytes: compressed.byteLength,
      checksum,
      includesWasm: Object.keys(cleaned).some((k) => k.endsWith(".wasm")),
      targetPlatforms: ["web", "windows", "android", "ios"],
    };
    const finalArchive = zipSync(
      { ...cleaned, "andrew-ota-meta.json": strToU8(JSON.stringify(nextMeta, null, 2)) },
      { level: 6 }
    );
    nextMeta.packageSizeBytes = finalArchive.byteLength;
    return { meta: nextMeta, zipBytes: finalArchive };
  };

  try {
    if (options.customZipFile) {
      reportPublishProgress(15, "جاري فحص حزمة التحديث (.zip)...", "extracting", 1);
      const buf = new Uint8Array(await options.customZipFile.arrayBuffer());
      const unpacked = unwrapNestedZipIfNeeded(buf);
      const packed = await packSanitizedArchiveToOta(
        unpacked,
        `تحديث مرفوع يدوياً (${options.customZipFile.name})`
      );
      meta = packed.meta;
      zipBytes = packed.zipBytes;
    } else if (options.customOtaZipBytes && options.customOtaZipBytes.byteLength > 0) {
      reportPublishProgress(15, "جاري فحص الحزمة السحابية الجاهزة...", "extracting", 1);
      const unpacked = unwrapNestedZipIfNeeded(options.customOtaZipBytes);
      const packed = await packSanitizedArchiveToOta(
        unpacked,
        options.customOtaSourceLabel || "تحديث جاهز من بيئة البناء السحابية"
      );
      meta = packed.meta;
      zipBytes = packed.zipBytes;
    } else if (options.customFolderFiles && options.customFolderFiles.length > 0) {
      reportPublishProgress(15, "جاري تجميع ملفات المجلد وضغطها للتحديث...", "building", 1);
      const fileArr = Array.from(options.customFolderFiles);
      const rawMap: Record<string, Uint8Array> = {};
      for (const f of fileArr) {
        const relRaw = (f as any).webkitRelativePath || f.name;
        const parts = String(relRaw).replace(/\\/g, "/").split("/");
        const rel = parts.length > 1 ? parts.slice(1).join("/") : parts[0];
        if (!rel || rel.endsWith(".map")) continue;
        rawMap[rel] = new Uint8Array(await f.arrayBuffer());
      }
      const packed = await packSanitizedArchiveToOta(rawMap, "تحديث جديد للتطبيق");
      meta = packed.meta;
      zipBytes = packed.zipBytes;
    } else {
      reportPublishProgress(
        10,
        options.rebuildFirst !== false
          ? "ترقية الإصدار في جميع البيئات وبناء أحدث الأكواد..."
          : "جاري تجهيز حزمة التحديث من السيرفر...",
        "bump_version",
        1
      );
      const qs = new URLSearchParams({
        rebuild: options.rebuildFirst !== false ? "1" : "0",
        bumpVersion: options.bumpVersion !== false ? "1" : "0",
        bumpType: options.bumpType || "patch",
        includeWasm: options.includeWasm ? "1" : "0",
        releaseNotes: options.releaseNotes?.trim() || "",
      });
      let serverBundleOk = false;
      try {
        const res = await fetchApiWithFallback(`/api/ota/bundle?${qs.toString()}`);
        const ct = (res.headers.get("content-type") || "").toLowerCase();
        if (res.ok && !ct.includes("text/html")) {
          const payload = await res.json();
          if (payload?.meta && payload?.zipBase64) {
            meta = payload.meta;
            zipBytes = base64ToUint8Array(payload.zipBase64);
            versionSnapshot = payload.versionSnapshot;
            serverBundleOk = true;
          }
        }
      } catch {}

      if (!serverBundleOk) {
        if (options.cloudFallback?.releaseAssetId) {
          reportPublishProgress(22, "جاري سحب حزمة التحديث المبنية من السحابة...", "downloading", 1);
          const cloudBytes = await fetchCloudReleaseAssetBytes({
            token: options.cloudFallback.token,
            repoSlug: options.cloudFallback.repoSlug,
            assetId: options.cloudFallback.releaseAssetId,
          });
          const packed = await packSanitizedArchiveToOta(
            unwrapNestedZipIfNeeded(cloudBytes),
            "تحديث جاهز من الإصدار السحابي"
          );
          meta = packed.meta;
          zipBytes = packed.zipBytes;
        } else if (options.cloudFallback?.artifactId) {
          reportPublishProgress(22, "جاري سحب حزمة التحديث من خادم البناء السحابي...", "downloading", 1);
          const cloudBytes = await fetchCloudBuildArtifactBytes({
            token: options.cloudFallback.token,
            repoSlug: options.cloudFallback.repoSlug,
            artifactId: options.cloudFallback.artifactId,
            extractSingle: true,
          });
          const packed = await packSanitizedArchiveToOta(
            unwrapNestedZipIfNeeded(cloudBytes),
            "تحديث جاهز من خادم البناء السحابي"
          );
          meta = packed.meta;
          zipBytes = packed.zipBytes;
        } else {
          throw new Error(
            "خادم البناء غير متاح حالياً. يمكنك رفع ملف ZIP أو مجلد dist/ أو استخدام الحزمة السحابية الجاهزة للنشر إلى Google Drive."
          );
        }
      }
    }

    if (!meta || !zipBytes) {
      throw new Error("تعذر تجهيز حزمة التحديث.");
    }

    reportPublishProgress(
      40,
      `جاري رفع حزمة الإصدار v${meta.appVersion} (${Math.round(zipBytes.byteLength / 1024)} KB) إلى Google Drive...`,
      "uploading",
      2
    );
    const packageFileId = await googleDrive.upsertNamedFileToDrive(
      DRIVE_OTA_PACKAGE_FILENAME,
      zipBytes,
      "application/zip",
      (pct, msg) => {
        const mapped = Math.min(88, Math.max(40, Math.round(40 + (pct / 100) * 48)));
        reportPublishProgress(mapped, msg, "uploading", 2);
      }
    );

    reportPublishProgress(92, "جاري نشر بيانات الإصدار والتحديث...", "installing", 3);
    const metaFileId = await googleDrive.upsertNamedFileToDrive(
      DRIVE_OTA_META_FILENAME,
      JSON.stringify(meta, null, 2),
      "application/json"
    );

    try {
      localStorage.setItem(
        LS_PUBLISHED_OTA_KEY,
        JSON.stringify({
          buildId: meta.buildId,
          checksum: meta.checksum,
          publishedAt: meta.publishedAt,
          appVersion: meta.appVersion,
        })
      );
    } catch {}

    recordAcknowledgedUpdate({
      buildIds: [meta.buildId],
      checksum: meta.checksum,
      publishedAt: meta.publishedAt,
      appVersion: meta.appVersion,
    });
    emitOtaAvailabilityChange(false);

    emitAppUpdateProgress({
      active: true,
      mode: "publish",
      stage: "done",
      title: `تم نشر الإصدار v${meta.appVersion} بنجاح`,
      message: "تم رفع حزمة التحديث إلى Google Drive لجميع الأجهزة.",
      percent: 100,
      targetVersion: meta.appVersion,
      stepIndex: 4,
      totalSteps: 4,
    });
    setTimeout(() => {
      if (currentUpdateProgress?.mode === "publish" && currentUpdateProgress?.stage === "done") {
        clearAppUpdateProgress();
      }
    }, 1800);

    return { meta, packageFileId, metaFileId, versionSnapshot };
  } catch (err: any) {
    emitAppUpdateProgress({
      active: true,
      mode: "publish",
      stage: "error",
      title: "تعذر نشر التحديث",
      message: err?.message || "حدث خطأ أثناء تجهيز أو رفع ملفات التحديث.",
      percent: 0,
      stepIndex: 1,
      totalSteps: 4,
    });
    throw err;
  }
}

export async function checkDriveForAppUpdate(): Promise<UpdateCheckResult> {
  const installedOta = await reconcileStaleOtaRecord();
  const hasSession =
    googleDrive.hasToken() || (await googleDrive.restoreSession().catch(() => false));

  if (!hasSession) {
    return {
      hasUpdate: false,
      reason: "not_connected",
      remoteMeta: null,
      packageFileId: null,
      metaFileId: null,
      installedOta,
    };
  }

  const [metaFile, packageFile] = await Promise.all([
    googleDrive.findFileMetaByName(DRIVE_OTA_META_FILENAME).catch(() => null),
    googleDrive.findFileMetaByName(DRIVE_OTA_PACKAGE_FILENAME).catch(() => null),
  ]);

  let remoteMeta: OtaUpdateMeta | null = null;
  if (metaFile?.id) {
    try {
      const rawJson = await googleDrive.downloadFile(metaFile.id);
      const parsed = JSON.parse(rawJson);
      if (parsed && typeof parsed.buildId === "string") {
        remoteMeta = parsed as OtaUpdateMeta;
      }
    } catch {}
  }

  // Fallback: user uploaded Andrew_App_Update_Package.zip directly to Google Drive without meta JSON
  if (!remoteMeta && packageFile?.id) {
    const sizeNum = Number(packageFile.size || 0);
    if (sizeNum > 1024) {
      const modTime = packageFile.modifiedTime || packageFile.createdTime || new Date().toISOString();
      remoteMeta = {
        schemaVersion: 1,
        appVersion: APP_BUNDLE_VERSION,
        buildId: `manual+${modTime.replace(/[:T.Z-]/g, "").slice(0, 14)}.${sizeNum}`,
        publishedAt: modTime,
        releaseNotes: "حزمة تحديث مرفوعة على Google Drive",
        filesCount: 0,
        rawBytes: sizeNum,
        packageSizeBytes: sizeNum,
        checksum: String(sizeNum),
        includesWasm: false,
        targetPlatforms: ["web", "windows", "android", "ios"],
      };
    }
  }

  const pkgSize = Number(packageFile?.size || 0);
  if (!remoteMeta || !packageFile?.id || (packageFile && pkgSize > 0 && pkgSize < 1024)) {
    emitOtaAvailabilityChange(false);
    return {
      hasUpdate: false,
      reason: "no_remote_package",
      remoteMeta: null,
      packageFileId: null,
      metaFileId: metaFile?.id || null,
      installedOta,
    };
  }

  const lastPublished = getStoredLastPublishedOta();
  const ack = getAcknowledgedUpdates();
  const remotePublishedMs = remoteMeta.publishedAt ? Date.parse(remoteMeta.publishedAt) : 0;
  const effectiveCurrentVer = installedOta?.appVersion || APP_BUNDLE_VERSION;

  const matchesInstalledRecord = Boolean(
    installedOta &&
      (installedOta.buildId === remoteMeta.buildId ||
        installedOta.remoteMetaBuildId === remoteMeta.buildId ||
        (installedOta.checksum && remoteMeta.checksum && installedOta.checksum === remoteMeta.checksum) ||
        (installedOta.packageFileId &&
          packageFile.id &&
          installedOta.packageFileId === packageFile.id &&
          installedOta.packageModifiedTime === (packageFile.modifiedTime || "")) ||
        (installedOta.publishedAt &&
          !Number.isNaN(remotePublishedMs) &&
          remotePublishedMs <= Date.parse(installedOta.publishedAt) + 5000 &&
          compareSemver(remoteMeta.appVersion, installedOta.appVersion) <= 0))
  );

  const matchesAcknowledged = Boolean(
    ack.buildIds.includes(remoteMeta.buildId) ||
      (remoteMeta.checksum && ack.checksums.includes(remoteMeta.checksum))
  );

  const justPublishedHere = Boolean(
    lastPublished &&
      (lastPublished.buildId === remoteMeta.buildId ||
        (lastPublished.checksum && remoteMeta.checksum && lastPublished.checksum === remoteMeta.checksum)) &&
      getRuntimePlatform() === "web"
  );

  // Version & build-timestamp guard across ALL platforms (Web, PWA, Electron, Android, iOS)
  const remoteIsOlderSemver = compareSemver(remoteMeta.appVersion, effectiveCurrentVer) < 0;
  const remoteBuiltBeforeOrWithRunningFactory = Boolean(
    !installedOta &&
      compareSemver(remoteMeta.appVersion, APP_BUNDLE_VERSION) <= 0 &&
      FACTORY_BUILT_AT_MS > 0 &&
      !Number.isNaN(remotePublishedMs) &&
      remotePublishedMs > 0 &&
      remotePublishedMs <= FACTORY_BUILT_AT_MS + 180_000
  );

  const isAlreadyUpToDate =
    matchesInstalledRecord ||
    matchesAcknowledged ||
    justPublishedHere ||
    remoteIsOlderSemver ||
    remoteBuiltBeforeOrWithRunningFactory;

  const hasUpdate = !isAlreadyUpToDate;
  emitOtaAvailabilityChange(hasUpdate);

  return {
    hasUpdate,
    justPublishedHere,
    reason: hasUpdate ? "newer_remote" : "up_to_date",
    remoteMeta,
    packageFileId: packageFile.id,
    metaFileId: metaFile?.id || null,
    installedOta,
  };
}

export async function downloadAndInstallDriveUpdate(
  packageFileId: string,
  remoteMeta: OtaUpdateMeta | null,
  onProgress?: (pct: number, msg: string) => void
): Promise<{
  installed: boolean;
  needsReload: boolean;
  platform: RuntimePlatformKind;
  record: InstalledOtaRecord;
}> {
  const platform = getRuntimePlatform();
  const targetVer = remoteMeta?.appVersion || APP_BUNDLE_VERSION;

  const emitInstall = (
    pct: number,
    msg: string,
    stage: AppUpdateStageId,
    stepIndex: number
  ) => {
    onProgress?.(pct, msg);
    emitAppUpdateProgress({
      active: true,
      mode: "install",
      stage,
      title: `جاري تحديث التطبيق (v${targetVer})`,
      message: msg,
      percent: pct,
      targetVersion: targetVer,
      stepIndex,
      totalSteps: 4,
      canMinimize: false,
    });
  };

  try {
    emitInstall(8, "جاري الاتصال بـ Google Drive وتنزيل حزمة التحديث...", "downloading", 1);
    let zipBytes: Uint8Array;
    let dlError: any = null;
    try {
      const arrayBuffer = await googleDrive.downloadFileBinary(packageFileId, (dlPct, dlMsg) => {
        const mapped = Math.min(44, Math.max(8, Math.round(8 + (dlPct / 100) * 36)));
        emitInstall(mapped, dlMsg || "جاري تنزيل ملفات التحديث من Google Drive...", "downloading", 1);
      });
      zipBytes = new Uint8Array(arrayBuffer);
    } catch (err: any) {
      dlError = err;
      zipBytes = new Uint8Array(0);
    }

    if (!googleDrive.isZipBuffer(zipBytes)) {
      emitInstall(25, "فحص سلامة الحزمة والبحث عن نسخة صالحة...", "downloading", 1);
      // Auto-recovery: Pull clean OTA bundle from server
      let recovered = false;
      try {
        const res = await fetchApiWithFallback("/api/ota/bundle?rebuild=0&bumpVersion=0");
        const ct = (res.headers.get("content-type") || "").toLowerCase();
        if (res.ok && !ct.includes("text/html")) {
          const payload = await res.json();
          if (payload?.zipBase64) {
            const rawBytes = base64ToUint8Array(payload.zipBase64);
            if (googleDrive.isZipBuffer(rawBytes)) {
              zipBytes = rawBytes;
              recovered = true;
              void googleDrive
                .upsertNamedFileToDrive(DRIVE_OTA_PACKAGE_FILENAME, zipBytes, "application/zip")
                .catch(() => {});
            }
          }
        }
      } catch {}

      if (!recovered) {
        throw new Error(
          dlError?.message && !dlError.message.includes("invalid zip")
            ? dlError.message
            : "حزمة التحديث المخزنة على Google Drive غير مكتملة أو معطوبة (invalid zip data). يرجى فتح تبويب 'التحديث والبناء' والضغط على 'بناء ورفع التحديث إلى Google Drive' أو نشر آخر حزمة سحابية لتحديث الملفات."
        );
      }
    }

    return await applyOtaPackageBytes({
      zipBytes,
      remoteMeta,
      packageFileId,
      onProgress,
    });
  } catch (err: any) {
    emitAppUpdateProgress({
      active: true,
      mode: "install",
      stage: "error",
      title: "تعذر تثبيت التحديث",
      message: err?.message || "حدث خطأ أثناء تنزيل أو تثبيت ملفات التحديث.",
      percent: 0,
      targetVersion: targetVer,
      stepIndex: 1,
      totalSteps: 4,
    });
    throw err;
  }
}

export async function applyOtaPackageBytes(options: {
  zipBytes: Uint8Array;
  remoteMeta: OtaUpdateMeta | null;
  packageFileId?: string;
  onProgress?: (pct: number, msg: string) => void;
}): Promise<{
  installed: boolean;
  needsReload: boolean;
  platform: RuntimePlatformKind;
  record: InstalledOtaRecord;
}> {
  const { zipBytes, remoteMeta, packageFileId, onProgress } = options;
  const platform = getRuntimePlatform();
  const targetVer = remoteMeta?.appVersion || APP_BUNDLE_VERSION;

  const emitInstall = (
    pct: number,
    msg: string,
    stage: AppUpdateStageId,
    stepIndex: number
  ) => {
    onProgress?.(pct, msg);
    emitAppUpdateProgress({
      active: true,
      mode: "install",
      stage,
      title: `جاري تحديث التطبيق (v${targetVer})`,
      message: msg,
      percent: pct,
      targetVersion: targetVer,
      stepIndex,
      totalSteps: 4,
      canMinimize: false,
    });
  };

  emitInstall(48, "جاري فك ضغط ملفات التحديث والتحقق من سلامتها...", "extracting", 2);
  let unpacked: Record<string, Uint8Array>;
  try {
    unpacked = unwrapNestedZipIfNeeded(zipBytes);
  } catch {
    throw new Error(
      "تعذر فك ضغط حزمة التحديث (بيانات ZIP غير صالحة)."
    );
  }
  const filesMap = sanitizeArchiveEntries(unpacked);

  if (!filesMap["index.html"]) {
    throw new Error("الحزمة السحابية غير صالحة لعدم احتوائها على index.html.");
  }

  let effectiveMeta = remoteMeta;
  if (filesMap["andrew-ota-meta.json"]) {
    try {
      const innerMeta = JSON.parse(strFromU8(filesMap["andrew-ota-meta.json"]));
      if (innerMeta?.buildId) {
        effectiveMeta = { ...(remoteMeta || {}), ...innerMeta };
      }
    } catch {}
  }

  const buildId =
    effectiveMeta?.buildId ||
    `ota+${new Date().toISOString().replace(/[:T.Z-]/g, "").slice(0, 14)}`;
  const appVersion = effectiveMeta?.appVersion || targetVer;
  const publishedAt = effectiveMeta?.publishedAt || new Date().toISOString();
  const entries = Object.entries(filesMap);

  let record!: InstalledOtaRecord;
  if (platform === "electron") {
    await flushCloudAuthBeforeUpdate();
    emitInstall(68, "جاري تثبيت التحديث على تطبيق الكمبيوتر...", "installing", 3);
    const ipc = getIpcRenderer();
    if (!ipc) throw new Error("قناة Electron غير متاحة.");
    const electronFiles = entries.map(([relPath, bytes]) => ({
      path: relPath,
      contentBase64: uint8ArrayToBase64(bytes),
    }));
    const applied = await ipc.invoke("apply-update-files", { files: electronFiles });
    if (!applied) {
      throw new Error("تعذر كتابة ملفات التحديث في مجلد التطبيق.");
    }
  } else if (platform === "android" || platform === "ios") {
    emitInstall(60, "جاري تجهيز ذاكرة التطبيق لاستقبال الملفات الجديدة...", "installing", 3);
    try {
      await Filesystem.rmdir({
        path: "andrew_update",
        directory: Directory.Data,
        recursive: true,
      });
    } catch {}

    let done = 0;
    const batchSize = 4;
    for (let i = 0; i < entries.length; i += batchSize) {
      const slice = entries.slice(i, i + batchSize);
      await Promise.all(
        slice.map(([relPath, bytes]) =>
          Filesystem.writeFile({
            path: `andrew_update/${relPath}`,
            directory: Directory.Data,
            data: uint8ArrayToBase64(bytes),
            recursive: true,
          })
        )
      );
      done = Math.min(entries.length, i + slice.length);
      const pct = Math.min(90, 62 + Math.round((done / entries.length) * 28));
      emitInstall(pct, `تثبيت ملفات التحديث (${done} / ${entries.length})...`, "installing", 3);
    }

    // Verify index.html was actually written before switching the WebView base path
    await Filesystem.stat({
      path: "andrew_update/index.html",
      directory: Directory.Data,
    });

    record = {
      buildId,
      remoteMetaBuildId: remoteMeta?.buildId,
      packageFileId,
      checksum: effectiveMeta?.checksum || remoteMeta?.checksum,
      appVersion,
      installedAt: new Date().toISOString(),
      publishedAt,
      releaseNotes: effectiveMeta?.releaseNotes,
      filesCount: entries.length,
      platform,
    };
    // Persist installed OTA metadata BEFORE setServerBasePath, because Bridge.setServerBasePath immediately triggers WebView reload on Android
    try {
      localStorage.setItem(LS_INSTALLED_OTA_KEY, JSON.stringify(record));
    } catch {}
    recordAcknowledgedUpdate({
      buildIds: [buildId, remoteMeta?.buildId],
      checksum: record.checksum,
      packageFileId,
      publishedAt,
      appVersion,
    });
    emitOtaAvailabilityChange(false);

    emitInstall(94, "جاري ربط التحديث بمحرك عرض التطبيق...", "installing", 3);
    await flushCloudAuthBeforeUpdate();
    const uriRes = await Filesystem.getUri({
      directory: Directory.Data,
      path: "andrew_update",
    });
    const nativePath = decodeURIComponent(uriRes.uri.replace(/^file:\/\//, ""));
    await CapacitorWebView.setServerBasePath({ path: nativePath });
    await CapacitorWebView.persistServerBasePath();
  } else {
    emitInstall(68, "جاري تحديث ملفات الويب وذاكرة عدم الاتصال...", "installing", 3);
    if (!("caches" in window)) {
      throw new Error("المتصفح الحالي لا يدعم Cache Storage للتحديث الحي.");
    }
    await flushCloudAuthBeforeUpdate();
    await caches.delete(OTA_WEB_CACHE_NAME).catch(() => {});
    const cache = await caches.open(OTA_WEB_CACHE_NAME);

    let written = 0;
    for (const [relPath, bytes] of entries) {
      written++;
      if (written % 8 === 0 || written === entries.length) {
        const pct = Math.min(92, 68 + Math.round((written / entries.length) * 24));
        emitInstall(pct, `تثبيت ملفات التطبيق (${written} / ${entries.length})...`, "installing", 3);
      }
      const mime = getMimeTypeForPath(relPath);
      const urlPath = "/" + relPath.replace(/^\/+/, "");
      const bodyCopy = bytes.slice().buffer;
      await cache.put(
        urlPath,
        new Response(bodyCopy, {
          status: 200,
          headers: {
            "Content-Type": mime,
            "Cache-Control": "no-store",
          },
        })
      );
      if (urlPath === "/index.html") {
        for (const alias of ["/", "/pwa-shell", "/offline-shell.html"]) {
          await cache.put(
            alias,
            new Response(bytes.slice().buffer, {
              status: 200,
              headers: {
                "Content-Type": "text/html; charset=utf-8",
                "Cache-Control": "no-store",
              },
            })
          );
        }
      }
    }

    const otaStatePayload = { buildId, appVersion, publishedAt };
    await writeSwOtaStateDirectlyToIdb(otaStatePayload);
    await postSwMessageWithAck({
      type: "SET_OTA_ACTIVE",
      state: otaStatePayload,
    });
    if (typeof navigator !== "undefined" && "serviceWorker" in navigator) {
      void navigator.serviceWorker
        .getRegistration()
        .then((reg) => reg?.update?.())
        .catch(() => {});
    }
  }

  if (!record) {
    record = {
      buildId,
      remoteMetaBuildId: remoteMeta?.buildId,
      packageFileId,
      checksum: effectiveMeta?.checksum || remoteMeta?.checksum,
      appVersion,
      installedAt: new Date().toISOString(),
      publishedAt,
      releaseNotes: effectiveMeta?.releaseNotes,
      filesCount: entries.length,
      platform,
    };
    try {
      localStorage.setItem(LS_INSTALLED_OTA_KEY, JSON.stringify(record));
    } catch {}
    recordAcknowledgedUpdate({
      buildIds: [buildId, remoteMeta?.buildId],
      checksum: record.checksum,
      packageFileId,
      publishedAt,
      appVersion,
    });
    emitOtaAvailabilityChange(false);
  }

  emitInstall(100, `تم تثبيت الإصدار v${appVersion} بنجاح!`, "done", 4);
  return {
    installed: true,
    needsReload: true,
    platform,
    record,
  };
}

export async function revertToFactoryBuild(): Promise<void> {
  await flushCloudAuthBeforeUpdate();
  const platform = getRuntimePlatform();

  if (platform === "electron") {
    const ipc = getIpcRenderer();
    if (ipc) {
      await ipc.invoke("delete-update-files");
    }
  } else if (platform === "android" || platform === "ios") {
    try {
      await CapacitorWebView.setServerAssetPath({ path: "public" });
      await CapacitorWebView.persistServerBasePath();
    } catch {}
    try {
      await Filesystem.rmdir({
        path: "andrew_update",
        directory: Directory.Data,
        recursive: true,
      });
    } catch {}
  } else {
    await clearSwOtaStateInIdb();
    if ("caches" in window) {
      await caches.delete(OTA_WEB_CACHE_NAME).catch(() => {});
    }
    await postSwMessageWithAck({ type: "CLEAR_OTA_CACHE" });
  }

  try {
    localStorage.removeItem(LS_INSTALLED_OTA_KEY);
    localStorage.removeItem(LS_ACKNOWLEDGED_UPDATE_KEY);
  } catch {}
}

export async function deleteRemoteOtaUpdate(): Promise<boolean> {
  const connected =
    googleDrive.hasToken() || (await googleDrive.restoreSession().catch(() => false));
  if (!connected) {
    throw new Error("يرجى ربط حساب Google Drive أولاً.");
  }

  const [metaFile, pkgFile] = await Promise.all([
    googleDrive.findFileMetaByName(DRIVE_OTA_META_FILENAME).catch(() => null),
    googleDrive.findFileMetaByName(DRIVE_OTA_PACKAGE_FILENAME).catch(() => null),
  ]);

  let deletedAny = false;
  if (metaFile?.id) {
    await googleDrive.deleteBackup(metaFile.id).catch(() => false);
    deletedAny = true;
  }
  if (pkgFile?.id) {
    await googleDrive.deleteBackup(pkgFile.id).catch(() => false);
    deletedAny = true;
  }

  try {
    localStorage.removeItem(LS_PUBLISHED_OTA_KEY);
  } catch {}

  return deletedAny;
}

export async function reloadAppIntoNewVersion(): Promise<void> {
  await flushCloudAuthBeforeUpdate();
  clearPendingRestartOta();
  emitAppUpdateProgress({
    active: true,
    mode: "install",
    stage: "restarting",
    title: "جاري إعادة تشغيل التطبيق",
    message: "تفعيل التحديث الجديد وتشغيل النسخة المرقّاة...",
    percent: 100,
    stepIndex: 4,
    totalSteps: 4,
  });
  const platform = getRuntimePlatform();
  if (platform === "electron") {
    const ipc = getIpcRenderer();
    if (ipc) {
      const relaunched = await ipc.invoke("relaunch-app").catch(() => false);
      if (relaunched) return;
    }
  }
  if (typeof window !== "undefined" && window.location.origin && window.location.origin !== "null") {
    window.location.replace(window.location.origin + "/");
    return;
  }
  window.location.reload();
}

export async function fetchMultiPlatformVersions(): Promise<MultiPlatformVersionSnapshot | null> {
  try {
    const res = await fetchApiWithFallback("/api/version/status", { cache: "no-store" });
    if (res.ok) {
      const snap = (await res.json()) as MultiPlatformVersionSnapshot;
      if (snap?.version) {
        recordLiveAppVersion(snap.version, {
          buildCode: snap.buildCode,
          swCacheVersion: snap.swCacheVersion,
        });
        return snap;
      }
    }
  } catch {}
  try {
    const res = await fetch(`./version.json?ts=${Date.now()}`, { cache: "no-store" });
    if (!res.ok) return null;
    const raw = await res.json();
    const ver = extractSemverFromTag(raw?.version);
    if (!ver) return null;
    const parts = ver.split(".").map(Number);
    const derivedCode = (parts[0] || 0) * 10000 + (parts[1] || 0) * 100 + (parts[2] || 0);
    const buildCode = typeof raw?.buildCode === "number" ? raw.buildCode : derivedCode;
    const swCacheVersion = typeof raw?.swCacheVersion === "number" ? raw.swCacheVersion : 0;
    const snap: MultiPlatformVersionSnapshot = {
      version: ver,
      buildCode,
      swCacheVersion,
      updatedAt: typeof raw?.updatedAt === "string" ? raw.updatedAt : new Date().toISOString(),
      platforms: {
        web: extractSemverFromTag(raw?.platforms?.web) || ver,
        electron: extractSemverFromTag(raw?.platforms?.electron) || ver,
        androidVersion: extractSemverFromTag(raw?.platforms?.android) || ver,
        androidCode: buildCode,
        iosVersion: extractSemverFromTag(raw?.platforms?.ios) || ver,
        iosBuildNumber: buildCode,
        swCacheVersion,
      },
      updatedFiles: [],
    };
    recordLiveAppVersion(snap.version, { buildCode, swCacheVersion });
    return snap;
  } catch {
    return null;
  }
}

export async function bumpAllPlatformVersionsApi(
  bumpType: VersionBumpKind = "patch",
  minBaseVersion?: string
): Promise<MultiPlatformVersionSnapshot> {
  const res = await fetchApiWithFallback("/api/version/bump", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      bumpType,
      ...(minBaseVersion ? { minBaseVersion } : {}),
    }),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.ok) {
    throw new Error(data?.message || "تعذر ترقية الإصدارات عبر السيرفر.");
  }
  const snap = data as MultiPlatformVersionSnapshot;
  recordLiveAppVersion(snap.version, {
    buildCode: snap.buildCode,
    swCacheVersion: snap.swCacheVersion,
  });
  return snap;
}

export async function syncAllPlatformVersionsApi(
  targetVersion: string,
  options?: { manifestOnly?: boolean }
): Promise<MultiPlatformVersionSnapshot> {
  const res = await fetchApiWithFallback("/api/version/sync", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      targetVersion,
      ...(options?.manifestOnly ? { manifestOnly: true } : {}),
    }),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.ok) {
    throw new Error(data?.message || "تعذر مزامنة رقم الإصدار عبر السيرفر.");
  }
  const snap = data as MultiPlatformVersionSnapshot;
  recordLiveAppVersion(snap.version, {
    buildCode: snap.buildCode,
    swCacheVersion: snap.swCacheVersion,
  });
  return snap;
}

export async function fetchBuildEnvironment(): Promise<BuildEnvironmentInfo | null> {
  try {
    const res = await fetchApiWithFallback("/api/build/environment", { cache: "no-store" });
    if (!res.ok) return null;
    return (await res.json()) as BuildEnvironmentInfo;
  } catch {
    return null;
  }
}

export async function runBackendBuild(
  target: BuildTargetId,
  options?: { bumpVersion?: boolean; bumpType?: VersionBumpKind }
): Promise<BuildRunResult> {
  const res = await fetchApiWithFallback("/api/build/run", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      target,
      bumpVersion: options?.bumpVersion,
      bumpType: options?.bumpType,
    }),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data) {
    throw new Error(data?.message || "تعذر الاتصال بخدمة البناء.");
  }
  return data as BuildRunResult;
}

const DEFAULT_ARTIFACT_FILENAMES: Record<DownloadPackageTargetId, string> = {
  web_zip: "Andrew-Web-PWA.zip",
  windows_zip: "Andrew-Windows-Desktop.zip",
  android_zip: "Andrew-Android-Project.zip",
  ios_zip: "Andrew-iOS-Package.zip",
  full_source_zip: "Andrew-Tailor-Full-Source.zip",
  android_apk: "Andrew-Tailor.apk",
  windows_exe: "Andrew-Tailor-Setup.exe",
};

export interface DownloadInstallResult {
  filename: string;
  sizeBytes: number;
  launchedInstaller?: boolean;
  needsInstallPermission?: boolean;
  filePath?: string;
}

async function saveOrDownloadBytes(
  bytes: Uint8Array,
  filename: string
): Promise<DownloadInstallResult> {
  if (!bytes || bytes.byteLength === 0) {
    throw new Error("الملف المنزل فارغ أو غير مكتمل.");
  }
  const safeName = (filename || "download.bin").trim().replace(/[\\/:*?"<>|]/g, "_");
  const lower = safeName.toLowerCase();

  if (Capacitor.isNativePlatform()) {
    const base64 = uint8ArrayToBase64(bytes);

    if (Capacitor.getPlatform() === "android" && lower.endsWith(".apk")) {
      const bgPlugin = getNativeBackgroundNotificationsPlugin();
      if (bgPlugin?.installApkFile) {
        const cachePath = `apk_updates/${safeName}`;
        await Filesystem.writeFile({
          path: cachePath,
          directory: Directory.Cache,
          data: base64,
          recursive: true,
        });
        const uriRes = await Filesystem.getUri({
          directory: Directory.Cache,
          path: cachePath,
        });
        const installRes = await bgPlugin.installApkFile({
          fileUri: uriRes.uri,
          fileName: safeName,
        });
        if (installRes?.launched || installRes?.needsPermission) {
          return {
            filename: safeName,
            sizeBytes: bytes.byteLength,
            launchedInstaller: Boolean(installRes.launched),
            needsInstallPermission: Boolean(installRes.needsPermission),
            filePath: installRes.apkPath,
          };
        }
      }
    }

    try {
      await Filesystem.writeFile({
        path: safeName,
        directory: Directory.Documents,
        data: base64,
      });
    } catch {}
    await Filesystem.writeFile({
      path: safeName,
      directory: Directory.Cache,
      data: base64,
    });
    const uriRes = await Filesystem.getUri({
      directory: Directory.Cache,
      path: safeName,
    });
    await Share.share({
      title: safeName,
      url: uriRes.uri,
      dialogTitle: `حفظ أو تثبيت ${safeName}`,
    });
    return { filename: safeName, sizeBytes: bytes.byteLength };
  }

  if (isElectron() && /\.(exe|msi|dmg|pkg)$/i.test(safeName)) {
    const ipc = getIpcRenderer();
    if (ipc) {
      try {
        await flushCloudAuthBeforeUpdate();
        const res = await ipc.invoke("save-and-open-installer", {
          dataBase64: uint8ArrayToBase64(bytes),
          fileName: safeName,
          autoLaunch: true,
        });
        if (res?.saved) {
          return {
            filename: safeName,
            sizeBytes: bytes.byteLength,
            launchedInstaller: Boolean(res.launched),
            filePath: res.filePath,
          };
        }
      } catch {}
    }
  }

  const blob = new Blob([bytes.slice().buffer]);
  const blobUrl = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = blobUrl;
  a.download = safeName;
  a.style.display = "none";
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    try {
      document.body.removeChild(a);
      URL.revokeObjectURL(blobUrl);
    } catch {}
  }, 4000);

  return { filename: safeName, sizeBytes: bytes.byteLength };
}

async function saveOrDownloadResponseBlob(
  res: Response,
  fallbackFilename: string,
  defaultErrorMsg: string
): Promise<DownloadInstallResult> {
  if (!res.ok) {
    const err = await res.json().catch(() => null);
    throw new Error(err?.message || defaultErrorMsg);
  }
  const contentType = (res.headers.get("content-type") || "").toLowerCase();
  if (contentType.includes("text/html")) {
    throw new Error(
      "تعذر تنزيل الملف الثنائي لأن الخادم أعاد صفحة HTML. يرجى إعادة المحاولة أو فتح رابط GitHub مباشرة."
    );
  }

  const disposition = res.headers.get("content-disposition") || "";
  const match = /filename\*?=(?:UTF-8'')?"?([^";\n]+)"?/i.exec(disposition);
  const rawName = match?.[1] ? decodeURIComponent(match[1]) : fallbackFilename;
  const filename = rawName.trim() || fallbackFilename;

  const bytes = new Uint8Array(await res.arrayBuffer());
  return saveOrDownloadBytes(bytes, filename);
}

export async function triggerArtifactDownload(
  target: DownloadPackageTargetId
): Promise<DownloadInstallResult> {
  const res = await fetchApiWithFallback(`/api/build/download/${encodeURIComponent(target)}`, {
    method: "GET",
    cache: "no-store",
  });
  return saveOrDownloadResponseBlob(
    res,
    DEFAULT_ARTIFACT_FILENAMES[target] || `${target}.zip`,
    "تعذر تجهيز أو تنزيل الحزمة المطلوبة من الخادم."
  );
}

export interface CloudBuildVerifyResponse {
  ok: boolean;
  username: string;
  repoSlug: string;
  repoExists: boolean;
  hasRepoScope: boolean;
  hasWorkflowScope: boolean;
  accountFlagged?: boolean;
  accountFlaggedReason?: string;
  rateLimitLimit?: number | null;
  publicProfile404?: boolean;
  message: string;
}

function normalizeGithubRepoSlugClient(raw: string): string {
  return (raw || "")
    .trim()
    .replace(/^https?:\/\/github\.com\//i, "")
    .replace(/\.git$/i, "")
    .replace(/^\/+|\/+$/g, "");
}

function classifyCloudArtifactKindClient(
  name: string
): "android" | "windows" | "ios" | "ota" | "other" {
  const lower = (name || "").toLowerCase();
  if (lower.endsWith(".apk") || lower.includes("android")) return "android";
  if (lower.endsWith(".exe") || lower.endsWith(".msi") || lower.includes("windows")) return "windows";
  if (lower.endsWith(".ipa") || lower.includes("ios")) return "ios";
  if (lower.includes("update_package") || lower.includes("ota")) return "ota";
  return "other";
}

async function githubDirectJsonRequest<T = any>(
  url: string,
  headers: Record<string, string>,
  timeoutMs = 15000
): Promise<{
  ok: boolean;
  status: number;
  data: T | null;
  getHeader: (name: string) => string;
  errorMessage: string;
}> {
  const parseBody = (raw: unknown): T | null => {
    if (raw === null || raw === undefined) return null;
    if (typeof raw === "string") {
      try {
        return JSON.parse(raw) as T;
      } catch {
        return null;
      }
    }
    if (typeof raw === "object") return raw as T;
    return null;
  };

  if (Capacitor.isNativePlatform()) {
    const res = await CapacitorHttp.request({
      url,
      method: "GET",
      headers,
      connectTimeout: 10000,
      readTimeout: timeoutMs,
    });
    const status = Number(res?.status || 0);
    const data = parseBody(res?.data);
    const errorMessage =
      typeof (data as any)?.message === "string"
        ? (data as any).message
        : typeof res?.data === "string"
          ? res.data.slice(0, 200)
          : "";
    return {
      ok: status >= 200 && status < 300,
      status,
      data,
      getHeader: (name: string) => getHeaderCaseInsensitive(res?.headers, name),
      errorMessage,
    };
  }

  const res = await fetchWithTimeout(
    url,
    { method: "GET", headers, cache: "no-store" },
    timeoutMs
  );
  const data = (await res.json().catch(() => null)) as T | null;
  return {
    ok: res.ok,
    status: res.status,
    data,
    getHeader: (name: string) => res.headers.get(name) || "",
    errorMessage: typeof (data as any)?.message === "string" ? (data as any).message : "",
  };
}

async function githubDirectMutationRequest(
  url: string,
  method: "POST" | "DELETE" | "PATCH",
  headers: Record<string, string>,
  bodyObj?: Record<string, unknown>,
  timeoutMs = 15000
): Promise<{ ok: boolean; status: number; errorMessage: string }> {
  if (Capacitor.isNativePlatform()) {
    const reqHeaders = bodyObj
      ? { ...headers, "Content-Type": "application/json" }
      : headers;
    const res = await CapacitorHttp.request({
      url,
      method,
      headers: reqHeaders,
      ...(bodyObj ? { data: bodyObj } : {}),
      connectTimeout: 10000,
      readTimeout: timeoutMs,
    });
    const status = Number(res?.status || 0);
    const errMsg =
      typeof (res?.data as any)?.message === "string"
        ? (res.data as any).message
        : "";
    return {
      ok: status >= 200 && status < 300,
      status,
      errorMessage: errMsg,
    };
  }

  const res = await fetchWithTimeout(
    url,
    {
      method,
      headers: bodyObj ? { ...headers, "Content-Type": "application/json" } : headers,
      ...(bodyObj ? { body: JSON.stringify(bodyObj) } : {}),
    },
    timeoutMs
  );
  const data = await res.json().catch(() => null);
  return {
    ok: res.ok,
    status: res.status,
    errorMessage: typeof data?.message === "string" ? data.message : "",
  };
}

async function githubDirectTextRequest(
  url: string,
  headers: Record<string, string>,
  timeoutMs = 15000
): Promise<{ ok: boolean; status: number; text: string }> {
  if (Capacitor.isNativePlatform()) {
    const res = await CapacitorHttp.request({
      url,
      method: "GET",
      headers,
      responseType: "text",
      connectTimeout: 10000,
      readTimeout: timeoutMs,
    });
    const status = Number(res?.status || 0);
    const text =
      typeof res?.data === "string"
        ? res.data
        : res?.data !== undefined && res?.data !== null
          ? JSON.stringify(res.data)
          : "";
    return { ok: status >= 200 && status < 300, status, text };
  }

  const res = await fetchWithTimeout(
    url,
    { method: "GET", headers, redirect: "follow" },
    timeoutMs
  );
  const text = res.ok ? await res.text().catch(() => "") : "";
  return { ok: res.ok, status: res.status, text };
}

function buildGithubApiHeaders(token: string): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
  };
  if (Capacitor.isNativePlatform()) {
    headers["User-Agent"] = "Andrew-Tailor-App";
  }
  if (token) headers.Authorization = `Bearer ${token}`;
  return headers;
}

function formatClientGithubApiError(status: number, rawMsg: string, fallback: string): string {
  const lower = (rawMsg || "").toLowerCase();
  if ((status === 403 || status === 429) && (lower.includes("rate limit") || lower.includes("secondary rate"))) {
    return "تم تجاوز حد استعلامات GitHub مؤقتاً. انتظر قليلاً ثم أعد المحاولة.";
  }
  if (status === 401) {
    return "رمز GitHub غير صالح أو منتهي الصلاحية. أنشئ رمزاً جديداً بصلاحية repo وworkflow.";
  }
  if (status === 404) {
    return rawMsg ? `لم يتم العثور على المورد المطلوب في GitHub (${rawMsg}).` : "لم يتم العثور على المستودع في GitHub.";
  }
  if (rawMsg) {
    return `${fallback} (${rawMsg})`;
  }
  return fallback;
}

async function verifyCloudBuildCredentialsDirect(
  token: string,
  repoSlug?: string
): Promise<CloudBuildVerifyResponse> {
  const headers = buildGithubApiHeaders(token);
  const userRes = await githubDirectJsonRequest<{ login?: string }>(
    "https://api.github.com/user",
    headers,
    15000
  );

  if (userRes.status === 401) {
    throw new Error("رمز GitHub غير صالح أو منتهي الصلاحية. أنشئ رمزاً جديداً بصلاحية repo وworkflow.");
  }
  if (!userRes.ok || !userRes.data?.login) {
    throw new Error(
      formatClientGithubApiError(
        userRes.status,
        userRes.errorMessage,
        "تعذر التحقق من رمز GitHub. تأكد من الاتصال بالإنترنت ومن صحة الرمز."
      )
    );
  }

  const username = String(userRes.data.login).trim();
  const scopesRaw = userRes.getHeader("x-oauth-scopes");
  const scopes = scopesRaw
    ? scopesRaw.split(",").map((s) => s.trim()).filter(Boolean)
    : [];
  const rateLimitRaw = userRes.getHeader("x-ratelimit-limit");
  const rateLimitLimit = rateLimitRaw ? Number(rateLimitRaw) || null : null;
  const cappedAtUnauthLimit = rateLimitLimit !== null && rateLimitLimit <= 60;

  let cleanSlug = normalizeGithubRepoSlugClient(repoSlug || "");
  if (!cleanSlug) {
    cleanSlug = `${username}/andrew-tailor-app`;
  } else if (!cleanSlug.includes("/")) {
    cleanSlug = `${username}/${cleanSlug}`;
  }

  // Classic tokens report x-oauth-scopes; fine-grained tokens leave header empty
  const isClassicToken = scopes.length > 0;
  const hasRepoScope =
    !isClassicToken || scopes.includes("repo") || scopes.includes("public_repo");
  const hasWorkflowScope = !isClassicToken || scopes.includes("workflow");

  if (!hasRepoScope) {
    throw new Error(
      `الرمز متصل بالحساب (${username}) لكنه يفتقر لصلاحية repo. يرجى تفعيلها في GitHub.`
    );
  }

  let repoRes = await githubDirectJsonRequest<{
    full_name?: string;
    permissions?: { push?: boolean };
  }>(`https://api.github.com/repos/${cleanSlug}`, headers, 15000);

  const [slugOwner, slugRepoNameRaw] = cleanSlug.split("/");
  const slugRepoName = slugRepoNameRaw || "andrew-tailor-app";
  if (
    slugOwner &&
    slugOwner.toLowerCase() !== username.toLowerCase() &&
    repoRes.status !== 200
  ) {
    const fallbackSlug = `${username}/${slugRepoName}`;
    const fallbackRepoRes = await githubDirectJsonRequest<{
      full_name?: string;
      permissions?: { push?: boolean };
    }>(`https://api.github.com/repos/${fallbackSlug}`, headers, 15000);
    if (fallbackRepoRes.status === 200) {
      cleanSlug = fallbackSlug;
      repoRes = fallbackRepoRes;
    }
  }

  const repoExists = repoRes.status === 200;
  if (repoExists && repoRes.data?.full_name) {
    cleanSlug = repoRes.data.full_name;
  }

  const accountFlagged = Boolean(cappedAtUnauthLimit);
  const accountFlaggedReason = accountFlagged
    ? `حساب GitHub (@${username}) مقيّد حالياً (حد الطلبات ${rateLimitLimit}/ساعة).`
    : undefined;

  let message: string;
  if (accountFlagged) {
    message = `تم التحقق من الرمز (@${username})، لكن حساب GitHub مقيّد حالياً (حد الطلبات ${rateLimitLimit}/ساعة).`;
  } else if (repoExists && !hasWorkflowScope) {
    message = `تم التحقق بنجاح! الحساب (@${username}) والمستودع (${cleanSlug}) جاهزان لمتابعة وتنزيل التحديثات. (أضف صلاحية workflow لتشغيل البناء السحابي.)`;
  } else if (repoExists) {
    message = `تم التحقق بنجاح! الحساب (@${username}) والمستودع (${cleanSlug}) جاهزان لمتابعة التحديثات والبناء الفوري.`;
  } else {
    message = `تم التحقق بنجاح! الحساب (@${username}) جاهز وسيتم إنشاء المستودع (${cleanSlug}) تلقائياً عند أول بناء.`;
  }

  return {
    ok: true,
    username,
    repoSlug: cleanSlug,
    repoExists,
    hasRepoScope,
    hasWorkflowScope,
    accountFlagged,
    accountFlaggedReason,
    rateLimitLimit,
    publicProfile404: false,
    message,
  };
}

async function fetchCloudBuildStatusDirect(
  token: string,
  repoSlug: string
): Promise<CloudBuildStatusResponse> {
  const cleanSlug = normalizeGithubRepoSlugClient(repoSlug);
  if (!cleanSlug.includes("/")) {
    throw new Error("يرجى تحديد اسم المستودع على GitHub بصيغة owner/repo.");
  }
  const headers = buildGithubApiHeaders(token);
  const repoUrl = `https://github.com/${cleanSlug}`;
  const actionsUrl = `${repoUrl}/actions`;
  const releasesUrl = `${repoUrl}/releases`;

  const [runsRes, artifactsRes, releasesRes, repoRes, permsRes] = await Promise.all([
    githubDirectJsonRequest<{ workflow_runs?: any[] }>(
      `https://api.github.com/repos/${cleanSlug}/actions/runs?per_page=12`,
      headers,
      15000
    ),
    githubDirectJsonRequest<{ artifacts?: any[] }>(
      `https://api.github.com/repos/${cleanSlug}/actions/artifacts?per_page=30`,
      headers,
      15000
    ),
    githubDirectJsonRequest<any[]>(
      `https://api.github.com/repos/${cleanSlug}/releases?per_page=12`,
      headers,
      15000
    ).catch(() => null),
    githubDirectJsonRequest<{ private?: boolean; html_url?: string; default_branch?: string }>(
      `https://api.github.com/repos/${cleanSlug}`,
      headers,
      15000
    ).catch(() => null),
    githubDirectJsonRequest<{ enabled?: boolean }>(
      `https://api.github.com/repos/${cleanSlug}/actions/permissions`,
      headers,
      12000
    ).catch(() => null),
  ]);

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
        platformKind: classifyCloudArtifactKindClient(name),
      });
    }
  }

  const rateLimitRaw = runsRes.getHeader("x-ratelimit-limit") || repoRes?.getHeader("x-ratelimit-limit") || "";
  const rateLimitLimit = rateLimitRaw ? Number(rateLimitRaw) || null : null;
  const accountFlagged = rateLimitLimit !== null && rateLimitLimit <= 60;

  if (runsRes.status === 403 || runsRes.status === 429) {
    return {
      ok: true,
      repoSlug: cleanSlug,
      repoUrl,
      actionsUrl,
      releasesUrl,
      isPrivate: Boolean(repoRes?.data?.private ?? false),
      actionsEnabled: !accountFlagged,
      actionsMayBeDisabled: accountFlagged,
      accountFlagged,
      rateLimitLimit,
      publicProfile404: false,
      defaultBranch: String(repoRes?.data?.default_branch || "main"),
      runs: [],
      artifacts: [],
      releaseAssets,
      rateLimited: true,
      rateLimitMessage: formatClientGithubApiError(
        runsRes.status,
        runsRes.errorMessage,
        "تم تجاوز حد استعلامات GitHub مؤقتاً."
      ),
    };
  }

  if (!runsRes.ok) {
    throw new Error(
      formatClientGithubApiError(
        runsRes.status,
        runsRes.errorMessage,
        "تعذر قراءة حالة مستودع GitHub."
      )
    );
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

  const rawRuns = Array.isArray(runsRes.data?.workflow_runs) ? runsRes.data!.workflow_runs : [];
  let activeJobFetches = 0;
  let buildAllJobFetches = 0;
  const runs: CloudBuildRunInfo[] = await Promise.all(
    rawRuns.slice(0, 12).map(async (run: any) => {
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
        const jobsRes = await githubDirectJsonRequest<{ jobs?: Array<any> }>(
          `https://api.github.com/repos/${cleanSlug}/actions/runs/${Number(run.id)}/jobs`,
          headers,
          12000
        ).catch(() => null);
        const firstJobs = Array.isArray(jobsRes?.data?.jobs) ? jobsRes!.data!.jobs : [];
        if (firstJobs.length > 0) {
          jobs = firstJobs.map((j: any) => {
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
            steps = firstJobs.flatMap((j: any) =>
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

  const rawArtifacts = Array.isArray(artifactsRes.data?.artifacts) ? artifactsRes.data!.artifacts : [];
  const artifacts: CloudBuildArtifactInfo[] = rawArtifacts
    .filter((a: any) => !a.expired)
    .map((a: any) => ({
      id: Number(a.id),
      name: String(a.name || "artifact"),
      sizeInBytes: Number(a.size_in_bytes || 0),
      createdAt: String(a.created_at || ""),
      expiresAt: String(a.expires_at || ""),
      workflowRunId: a.workflow_run?.id ? Number(a.workflow_run.id) : null,
      expired: Boolean(a.expired),
      platformKind: classifyCloudArtifactKindClient(String(a.name || "")),
    }));

  const firstHeadRepo = rawRuns[0]?.repository;
  const isPrivate = Boolean(repoRes?.data?.private ?? (firstHeadRepo?.private ?? true));
  const actionsEnabled = accountFlagged ? false : (permsRes?.data?.enabled ?? true);

  return {
    ok: true,
    repoSlug: cleanSlug,
    repoUrl: repoRes?.data?.html_url || firstHeadRepo?.html_url || repoUrl,
    actionsUrl,
    releasesUrl,
    isPrivate,
    actionsEnabled,
    actionsMayBeDisabled: accountFlagged || (isPrivate && rawRuns.length === 0),
    accountFlagged,
    rateLimitLimit,
    publicProfile404: false,
    defaultBranch: String(repoRes?.data?.default_branch || rawRuns[0]?.head_branch || "main"),
    runs,
    artifacts,
    releaseAssets,
  };
}

export async function verifyCloudBuildCredentials(options: {
  token?: string;
  repoSlug?: string;
}): Promise<CloudBuildVerifyResponse> {
  const cleanToken = options.token?.trim() || "";
  const cleanRepoSlug = options.repoSlug?.trim() || "";
  const isStandaloneApp = Capacitor.isNativePlatform() || isElectron();

  if (isStandaloneApp && cleanToken) {
    return verifyCloudBuildCredentialsDirect(cleanToken, cleanRepoSlug);
  }

  let backendData: any = null;
  let backendError: unknown = null;
  try {
    const res = await fetchApiWithFallback("/api/cloud-build/verify", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        token: cleanToken,
        repoSlug: cleanRepoSlug,
      }),
    });
    const contentType = (res.headers.get("content-type") || "").toLowerCase();
    backendData = contentType.includes("application/json")
      ? await res.json().catch(() => null)
      : null;
    if (res.ok && backendData?.ok) {
      return backendData as CloudBuildVerifyResponse;
    }
    if (backendData?.message && res.status >= 400 && res.status < 500 && res.status !== 404) {
      throw new Error(backendData.message);
    }
  } catch (err) {
    backendError = err;
    if (err instanceof Error && backendData?.message === err.message) {
      throw err;
    }
  }

  if (cleanToken) {
    return verifyCloudBuildCredentialsDirect(cleanToken, cleanRepoSlug);
  }

  if (backendError instanceof Error) {
    throw backendError;
  }
  throw new Error(
    backendData?.message ||
      (cleanToken
        ? "تعذر التحقق من رمز GitHub. تأكد من الاتصال بالإنترنت ومن صحة الرمز."
        : "يرجى لصق رمز GitHub Personal Token مباشرة في الخانة المخصصة ثم الضغط على فحص وحفظ.")
  );
}

export async function syncAndTriggerCloudBuild(options: {
  token: string;
  repoSlug?: string;
  target: CloudBuildPlatformTarget;
  autoCreateRepo?: boolean;
  bumpVersion?: boolean;
  bumpType?: VersionBumpKind;
  commitMessage?: string;
}): Promise<CloudSyncAndTriggerResponse> {
  const cleanToken = options.token.trim();
  const cleanRepoSlug = normalizeGithubRepoSlugClient(options.repoSlug || "");
  const isStandaloneApp = Capacitor.isNativePlatform() || isElectron();
  const workflowMap: Record<
    Exclude<CloudBuildPlatformTarget, "sync_only">,
    "android-build.yml" | "windows-build.yml" | "ios-build.yml" | "build-all-platforms.yml"
  > = {
    android: "android-build.yml",
    windows: "windows-build.yml",
    ios: "ios-build.yml",
    all: "build-all-platforms.yml",
  };

  let backendErrorMsg = "";
  let backendValidationFailure = false;
  try {
    const res = await fetchApiWithFallback(
      "/api/cloud-build/sync-and-trigger",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          token: cleanToken,
          repoSlug: cleanRepoSlug,
          target: options.target,
          autoCreateRepo: options.autoCreateRepo !== false,
          bumpVersion: options.bumpVersion !== false,
          bumpType: options.bumpType || "patch",
          commitMessage: options.commitMessage,
        }),
      },
      isStandaloneApp ? 15000 : 150000
    );
    const contentType = (res.headers.get("content-type") || "").toLowerCase();
    const data = contentType.includes("application/json")
      ? await res.json().catch(() => null)
      : null;
    if (res.ok && data?.ok) {
      return data as CloudSyncAndTriggerResponse;
    }
    if (data?.message && res.status >= 400 && res.status < 500 && res.status !== 404) {
      backendValidationFailure = true;
      backendErrorMsg = String(data.message);
    } else {
      const fallbackStatus = res.status ? ` (HTTP ${res.status})` : "";
      backendErrorMsg =
        data?.message ||
        `تعذر تشغيل بيئة البناء السحابية${fallbackStatus}. تأكد من اتصال الخادم وصلاحية رمز GitHub ثم أعد المحاولة.`;
    }
  } catch (err: any) {
    backendErrorMsg = err?.message || "تعذر الاتصال بخادم البناء المحلي.";
  }

  if (backendValidationFailure) {
    throw new Error(backendErrorMsg);
  }

  // Standalone fallback: when running from APK/EXE/IPA or offline server, dispatch workflow directly on synced repo
  if (cleanToken && cleanRepoSlug.includes("/") && options.target !== "sync_only") {
    const wfFile = workflowMap[options.target];
    const disp = await triggerGithubWorkflowDispatch({
      repoSlug: cleanRepoSlug,
      token: cleanToken,
      workflowFile: wfFile,
    });
    return {
      ok: true,
      repoSlug: cleanRepoSlug,
      repoUrl: `https://github.com/${cleanRepoSlug}`,
      createdRepo: false,
      uploadedFiles: 0,
      skippedUnchanged: 0,
      totalFiles: 0,
      commitSha: "",
      dispatchedWorkflow: wfFile,
      actionsUrl: disp.actionsUrl,
      message: `تم تشغيل البناء السحابي (${wfFile}) مباشرة عبر GitHub Actions بنجاح (على آخر كود متزامن في المستودع).`,
    };
  }

  throw new Error(
    backendErrorMsg ||
      "تعذر تشغيل بيئة البناء السحابية. تأكد من اتصال الخادم وصلاحية رمز GitHub ثم أعد المحاولة."
  );
}

export async function fetchCloudBuildStatus(options: {
  token: string;
  repoSlug: string;
}): Promise<CloudBuildStatusResponse> {
  const cleanToken = options.token.trim();
  const cleanRepoSlug = options.repoSlug.trim();
  const isStandaloneApp = Capacitor.isNativePlatform() || isElectron();

  if (isStandaloneApp && cleanToken && cleanRepoSlug) {
    return fetchCloudBuildStatusDirect(cleanToken, cleanRepoSlug);
  }

  let backendData: any = null;
  let backendError: unknown = null;
  try {
    const res = await fetchApiWithFallback("/api/cloud-build/status", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        token: cleanToken,
        repoSlug: cleanRepoSlug,
      }),
    });
    const contentType = (res.headers.get("content-type") || "").toLowerCase();
    backendData = contentType.includes("application/json")
      ? await res.json().catch(() => null)
      : null;
    if (res.ok && backendData?.ok) {
      return backendData as CloudBuildStatusResponse;
    }
    if (backendData?.message && res.status >= 400 && res.status < 500 && res.status !== 404) {
      throw new Error(backendData.message);
    }
  } catch (err) {
    backendError = err;
    if (err instanceof Error && backendData?.message === err.message) {
      throw err;
    }
  }

  if (cleanToken && cleanRepoSlug) {
    return fetchCloudBuildStatusDirect(cleanToken, cleanRepoSlug);
  }

  if (backendError instanceof Error) {
    throw backendError;
  }
  throw new Error(backendData?.message || "تعذر جلب حالة البناء السحابي.");
}

export async function fetchCloudBuildArtifactBytes(options: {
  token: string;
  repoSlug: string;
  artifactId: number;
  extractSingle?: boolean;
  onProgress?: (loadedBytes: number, totalBytes: number) => void;
}): Promise<Uint8Array> {
  return downloadBackendBinaryWithFallback(
    "/api/cloud-build/download-artifact",
    {
      token: options.token.trim(),
      repoSlug: options.repoSlug.trim(),
      artifactId: options.artifactId,
      extractSingle: options.extractSingle !== false,
    },
    "تعذر تنزيل حزمة التحديث من السحابة.",
    45000,
    options.onProgress
  );
}

export async function fetchCloudReleaseAssetBytes(options: {
  token: string;
  repoSlug: string;
  assetId: number;
  fallbackFilename?: string;
  onProgress?: (loadedBytes: number, totalBytes: number) => void;
}): Promise<Uint8Array> {
  return downloadBackendBinaryWithFallback(
    "/api/cloud-build/download-release-asset",
    {
      token: options.token.trim(),
      repoSlug: options.repoSlug.trim(),
      assetId: options.assetId,
      fallbackFilename: options.fallbackFilename,
    },
    "تعذر سحب حزمة التحديث من صفحة الإصدارات.",
    45000,
    options.onProgress
  );
}

export async function downloadCloudBuildArtifact(options: {
  token: string;
  repoSlug: string;
  artifactId: number;
  fallbackFilename: string;
  extractSingle?: boolean;
}): Promise<DownloadInstallResult> {
  const res = await fetchApiWithFallback("/api/cloud-build/download-artifact", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      token: options.token.trim(),
      repoSlug: options.repoSlug.trim(),
      artifactId: options.artifactId,
      extractSingle: options.extractSingle !== false,
    }),
  });
  return saveOrDownloadResponseBlob(
    res,
    options.fallbackFilename,
    "تعذر تنزيل الملف المبني من السحابة."
  );
}

export async function downloadCloudReleaseAsset(options: {
  token: string;
  repoSlug: string;
  assetId: number;
  fallbackFilename: string;
  apiUrl?: string;
  browserDownloadUrl?: string;
}): Promise<DownloadInstallResult> {
  const cleanToken = options.token.trim();
  const cleanRepo = options.repoSlug.trim();
  const isAndroidApk =
    Capacitor.isNativePlatform() &&
    Capacitor.getPlatform() === "android" &&
    options.fallbackFilename.toLowerCase().endsWith(".apk");
  const directApiUrl =
    options.apiUrl?.trim() ||
    (cleanRepo.includes("/") && options.assetId
      ? `https://api.github.com/repos/${cleanRepo}/releases/assets/${options.assetId}`
      : "");

  // Fast-path native Android APK download & direct PackageInstaller launch without JS bridge memory overhead
  if (isAndroidApk) {
    const bgPlugin = getNativeBackgroundNotificationsPlugin();
    if (bgPlugin?.downloadAndInstallApk) {
      const urlsToTry: Array<{ url: string; token?: string }> = [];
      if (directApiUrl && cleanToken) {
        urlsToTry.push({ url: directApiUrl, token: cleanToken });
      }
      if (options.browserDownloadUrl) {
        urlsToTry.push({ url: options.browserDownloadUrl });
      }
      for (const candidate of urlsToTry) {
        try {
          await flushCloudAuthBeforeUpdate();
          const nativeRes = await bgPlugin.downloadAndInstallApk({
            url: candidate.url,
            token: candidate.token || "",
            accept: "application/octet-stream",
            fileName: options.fallbackFilename,
          });
          if (nativeRes?.launched || nativeRes?.needsPermission) {
            return {
              filename: nativeRes.fileName || options.fallbackFilename,
              sizeBytes: Number(nativeRes.sizeBytes || 0),
              launchedInstaller: Boolean(nativeRes.launched),
              needsInstallPermission: Boolean(nativeRes.needsPermission),
              filePath: nativeRes.apkPath,
            };
          }
        } catch {}
      }
    }
  }

  const inAiStudio = isAiStudioBuildEnvironment();
  if (inAiStudio) {
    try {
      const res = await fetchApiWithFallback("/api/cloud-build/download-release-asset", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          token: cleanToken,
          repoSlug: cleanRepo,
          assetId: options.assetId,
          fallbackFilename: options.fallbackFilename,
        }),
      });
      if (res.ok) {
        return await saveOrDownloadResponseBlob(
          res,
          options.fallbackFilename,
          "تعذر تنزيل ملف التثبيت من صفحة الإصدارات."
        );
      }
    } catch {
      // Fallback below for standalone apps when preview server is offline
    }
  }

  if (directApiUrl && cleanToken) {
    try {
      const bytes = await downloadBinaryFromUrl({
        url: directApiUrl,
        headers: {
          Accept: "application/octet-stream",
          Authorization: `Bearer ${cleanToken}`,
        },
        timeoutMs: 120000,
      });
      return await saveOrDownloadBytes(bytes, options.fallbackFilename);
    } catch {
      // Redirect/CORS blocked direct fetch; try browserDownloadUrl below
    }
  }

  if (options.browserDownloadUrl) {
    if (Capacitor.isNativePlatform() || isElectron()) {
      try {
        const bytes = await downloadBinaryFromUrl({
          url: options.browserDownloadUrl,
          timeoutMs: 120000,
        });
        return await saveOrDownloadBytes(bytes, options.fallbackFilename);
      } catch {}
    }
    if (Capacitor.isNativePlatform()) {
      await Browser.open({ url: options.browserDownloadUrl });
      return { filename: options.fallbackFilename, sizeBytes: 0 };
    }
    const a = document.createElement("a");
    a.href = options.browserDownloadUrl;
    a.download = options.fallbackFilename;
    a.rel = "noopener noreferrer";
    a.style.display = "none";
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      try {
        document.body.removeChild(a);
      } catch {}
    }, 3000);
    return { filename: options.fallbackFilename, sizeBytes: 0 };
  }

  throw new Error("تعذر تنزيل ملف التثبيت من صفحة الإصدارات.");
}

export async function triggerGithubWorkflowDispatch(options: {
  repoSlug: string;
  token: string;
  workflowFile: "android-build.yml" | "ios-build.yml" | "windows-build.yml" | "build-all-platforms.yml";
  ref?: string;
}): Promise<{ ok: boolean; actionsUrl: string; message: string }> {
  const cleanRepo = options.repoSlug
    .trim()
    .replace(/^https?:\/\/github\.com\//i, "")
    .replace(/\.git$/i, "")
    .replace(/^\/+|\/+$/g, "");
  if (!cleanRepo.includes("/")) {
    throw new Error("يرجى إدخال اسم المستودع بصيغة owner/repo");
  }
  const cleanToken = options.token.trim();
  if (!cleanToken) {
    throw new Error("يرجى إدخال GitHub Personal Access Token بصلاحية actions:write.");
  }
  const url = `https://api.github.com/repos/${cleanRepo}/actions/workflows/${options.workflowFile}/dispatches`;
  const res = await githubDirectMutationRequest(
    url,
    "POST",
    buildGithubApiHeaders(cleanToken),
    { ref: options.ref?.trim() || "main" },
    15000
  );

  if (!res.ok) {
    throw new Error(res.errorMessage || `فشل تشغيل البناء السحابي (${res.status})`);
  }

  const actionsUrl = `https://github.com/${cleanRepo}/actions`;
  return {
    ok: true,
    actionsUrl,
    message: "تم إرسال أمر البناء السحابي بنجاح. سيتم تجهيز الملف في صفحة Actions.",
  };
}

export async function enableCloudRepoActionsApi(options: {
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
  const res = await fetchApiWithFallback("/api/cloud-build/enable-actions", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      token: options.token.trim(),
      repoSlug: options.repoSlug.trim(),
      makePublic: options.makePublic !== false,
      triggerBuild: options.triggerBuild !== false,
    }),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.ok) {
    throw new Error(data?.message || "تعذر تفعيل خوادم GitHub Actions.");
  }
  return data;
}

export async function setCloudRepoVisibilityApi(options: {
  token: string;
  repoSlug: string;
  isPrivate: boolean;
}): Promise<{ ok: boolean; repoSlug: string; isPrivate: boolean; message: string }> {
  const res = await fetchApiWithFallback("/api/cloud-build/set-visibility", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      token: options.token.trim(),
      repoSlug: options.repoSlug.trim(),
      isPrivate: options.isPrivate,
    }),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.ok) {
    throw new Error(data?.message || "تعذر تغيير خصوصية المستودع على GitHub.");
  }
  return data;
}

export async function cancelCloudBuildRunApi(options: {
  token?: string;
  repoSlug: string;
  runId: number;
}): Promise<{ ok: boolean; runId: number; message: string }> {
  const res = await fetchApiWithFallback("/api/cloud-build/cancel-run", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      token: options.token?.trim() || "",
      repoSlug: options.repoSlug.trim(),
      runId: Number(options.runId),
    }),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.ok) {
    throw new Error(data?.message || "تعذر إيقاف عملية البناء السحابي.");
  }
  return data;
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

async function runBatchConcurrency<T>(
  items: T[],
  concurrency: number,
  fn: (item: T) => Promise<void>
): Promise<void> {
  let idx = 0;
  const workers = Array.from(
    { length: Math.min(Math.max(1, concurrency), items.length) },
    async () => {
      while (idx < items.length) {
        const current = items[idx++];
        await fn(current);
      }
    }
  );
  await Promise.all(workers);
}

async function cleanupCloudBuildDirect(
  token: string,
  repoSlug: string,
  scope: CloudBuildCleanupScope
): Promise<CloudBuildCleanupResult> {
  const cleanSlug = normalizeGithubRepoSlugClient(repoSlug);
  if (!cleanSlug.includes("/") || !token.trim()) {
    throw new Error("يرجى إدخال رمز GitHub Token وتحديد المستودع أولاً.");
  }

  const headers = buildGithubApiHeaders(token.trim());
  const errors: string[] = [];
  let deletedRuns = 0;
  let deletedArtifacts = 0;
  let deletedReleases = 0;
  let deletedTags = 0;
  const pushErr = (msg: string) => {
    if (errors.length < 5 && msg) errors.push(msg);
  };

  if (scope === "all" || scope === "artifacts") {
    const artifactIds: number[] = [];
    for (let page = 1; page <= 5; page++) {
      const res = await githubDirectJsonRequest<{ artifacts?: any[] }>(
        `https://api.github.com/repos/${cleanSlug}/actions/artifacts?per_page=100&page=${page}`,
        headers,
        15000
      ).catch(() => null);
      if (!res || !res.ok) {
        if (res) pushErr(`تعذر قراءة حزم البناء (${res.status}).`);
        break;
      }
      const list = Array.isArray(res.data?.artifacts) ? res.data!.artifacts! : [];
      if (list.length === 0) break;
      for (const a of list) {
        if (a?.id) artifactIds.push(Number(a.id));
      }
      if (list.length < 100) break;
    }

    await runBatchConcurrency(artifactIds, 4, async (artId) => {
      const delRes = await githubDirectMutationRequest(
        `https://api.github.com/repos/${cleanSlug}/actions/artifacts/${artId}`,
        "DELETE",
        headers,
        undefined,
        15000
      ).catch(() => null);
      if (delRes && (delRes.status === 204 || delRes.ok || delRes.status === 404)) {
        deletedArtifacts++;
      } else if (delRes) {
        pushErr(`تعذر حذف الحزمة #${artId} (${delRes.status}).`);
      }
    });
  }

  if (scope === "all" || scope === "runs" || scope === "android_runs" || scope === "ios_runs") {
    const runsToDelete: Array<{ id: number; status: string }> = [];
    for (let page = 1; page <= 5; page++) {
      const res = await githubDirectJsonRequest<{ workflow_runs?: any[] }>(
        `https://api.github.com/repos/${cleanSlug}/actions/runs?per_page=100&page=${page}`,
        headers,
        15000
      ).catch(() => null);
      if (!res || !res.ok) {
        if (res) pushErr(`تعذر قراءة سجل العمليات (${res.status}).`);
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
      await runBatchConcurrency(activeRuns, 4, async (run) => {
        await githubDirectMutationRequest(
          `https://api.github.com/repos/${cleanSlug}/actions/runs/${run.id}/cancel`,
          "POST",
          headers,
          undefined,
          12000
        ).catch(() => null);
        await githubDirectMutationRequest(
          `https://api.github.com/repos/${cleanSlug}/actions/runs/${run.id}/force-cancel`,
          "POST",
          headers,
          undefined,
          12000
        ).catch(() => null);
      });
      await new Promise((r) => setTimeout(r, 1200));
    }

    await runBatchConcurrency(runsToDelete, 4, async (run) => {
      const delRes = await githubDirectMutationRequest(
        `https://api.github.com/repos/${cleanSlug}/actions/runs/${run.id}`,
        "DELETE",
        headers,
        undefined,
        15000
      ).catch(() => null);
      if (delRes && (delRes.status === 204 || delRes.ok || delRes.status === 404)) {
        deletedRuns++;
      } else if (delRes) {
        pushErr(`تعذر حذف العملية #${run.id} (${delRes.status}).`);
      }
    });
  }

  if (scope === "all" || scope === "releases") {
    const releaseIds: number[] = [];
    for (let page = 1; page <= 5; page++) {
      const res = await githubDirectJsonRequest<any[]>(
        `https://api.github.com/repos/${cleanSlug}/releases?per_page=100&page=${page}`,
        headers,
        15000
      ).catch(() => null);
      if (!res || !res.ok) {
        if (res) pushErr(`تعذر قراءة الإصدارات (${res.status}).`);
        break;
      }
      const list = Array.isArray(res.data) ? res.data : [];
      if (list.length === 0) break;
      for (const rel of list) {
        if (rel?.id) releaseIds.push(Number(rel.id));
      }
      if (list.length < 100) break;
    }

    await runBatchConcurrency(releaseIds, 4, async (relId) => {
      const delRes = await githubDirectMutationRequest(
        `https://api.github.com/repos/${cleanSlug}/releases/${relId}`,
        "DELETE",
        headers,
        undefined,
        15000
      ).catch(() => null);
      if (delRes && (delRes.status === 204 || delRes.ok || delRes.status === 404)) {
        deletedReleases++;
      } else if (delRes) {
        pushErr(`تعذر حذف الإصدار #${relId} (${delRes.status}).`);
      }
    });
  }

  if (
    scope === "all" ||
    scope === "releases" ||
    scope === "android_runs" ||
    scope === "ios_runs"
  ) {
    const tagsToDelete: string[] = [];
    for (let page = 1; page <= 5; page++) {
      const res = await githubDirectJsonRequest<any[]>(
        `https://api.github.com/repos/${cleanSlug}/tags?per_page=100&page=${page}`,
        headers,
        15000
      ).catch(() => null);
      if (!res || !res.ok) break;
      const list = Array.isArray(res.data) ? res.data : [];
      if (list.length === 0) break;
      for (const t of list) {
        const name = String(t?.name || "").trim();
        if (!name) continue;
        if (scope === "android_runs") {
          if (/^build-android-/i.test(name)) tagsToDelete.push(name);
        } else if (scope === "ios_runs") {
          if (/^build-ios-/i.test(name)) tagsToDelete.push(name);
        } else if (
          /^v\d+\.\d+\.\d+/i.test(name) ||
          /^build-(android|windows|ios|all)-/i.test(name)
        ) {
          tagsToDelete.push(name);
        }
      }
      if (list.length < 100) break;
    }

    await runBatchConcurrency(tagsToDelete, 4, async (tagName) => {
      const delRes = await githubDirectMutationRequest(
        `https://api.github.com/repos/${cleanSlug}/git/refs/tags/${encodeURIComponent(tagName)}`,
        "DELETE",
        headers,
        undefined,
        15000
      ).catch(() => null);
      if (delRes && (delRes.status === 204 || delRes.ok || delRes.status === 404)) {
        deletedTags++;
      }
    });
  }

  const parts: string[] = [];
  if (deletedRuns > 0) parts.push(`${deletedRuns} عملية بناء`);
  if (deletedArtifacts > 0) parts.push(`${deletedArtifacts} حزمة احتياطية`);
  if (deletedReleases > 0) parts.push(`${deletedReleases} إصدار`);
  if (deletedTags > 0) parts.push(`${deletedTags} وسم`);

  return {
    ok: errors.length === 0 || parts.length > 0,
    repoSlug: cleanSlug,
    scope,
    deletedRuns,
    deletedArtifacts,
    deletedReleases,
    deletedTags,
    deletedLocalFiles: 0,
    errors,
    message:
      parts.length > 0
        ? `تم التنظيف بنجاح من GitHub: حذف ${parts.join(" و ")}.`
        : errors.length > 0
          ? `تعذر إكمال التنظيف بالكامل: ${errors[0]}`
          : "لا توجد ملفات أو عمليات قديمة للحذف — المستودع نظيف بالفعل وجاهز للبدء من جديد.",
  };
}

export async function cleanupCloudBuildHistoryApi(options: {
  token?: string;
  repoSlug: string;
  scope?: CloudBuildCleanupScope;
}): Promise<CloudBuildCleanupResult> {
  const cleanToken = options.token?.trim() || "";
  const cleanSlug = options.repoSlug?.trim() || "";
  const scope: CloudBuildCleanupScope = options.scope || "all";
  const isStandaloneApp = Capacitor.isNativePlatform() || isElectron();

  if (isStandaloneApp && cleanToken && cleanSlug) {
    return cleanupCloudBuildDirect(cleanToken, cleanSlug, scope);
  }

  try {
    const res = await fetchApiWithFallback(
      "/api/cloud-build/cleanup",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          token: cleanToken,
          repoSlug: cleanSlug,
          scope,
        }),
      },
      120000
    );
    const data = await res.json().catch(() => null);
    if (res.ok && data) {
      return data as CloudBuildCleanupResult;
    }
    if (cleanToken && cleanSlug) {
      return cleanupCloudBuildDirect(cleanToken, cleanSlug, scope);
    }
    throw new Error(data?.message || "تعذر تنظيف عمليات البناء والملفات.");
  } catch (err: any) {
    if (cleanToken && cleanSlug) {
      return cleanupCloudBuildDirect(cleanToken, cleanSlug, scope);
    }
    throw err;
  }
}

export async function fetchCloudBuildRunDiagnostics(options: {
  token?: string;
  repoSlug: string;
  runId: number;
  jobId?: number;
}): Promise<CloudBuildRunDiagnostics> {
  const cleanToken = options.token?.trim() || "";
  const cleanSlug = options.repoSlug.trim();
  const runId = Number(options.runId);
  const jobId = options.jobId ? Number(options.jobId) : undefined;

  try {
    const res = await fetchApiWithFallback("/api/cloud-build/run-logs", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        token: cleanToken,
        repoSlug: cleanSlug,
        runId,
        ...(jobId ? { jobId } : {}),
      }),
    });
    const data = await res.json().catch(() => null);
    if (res.ok && data?.ok) {
      return data as CloudBuildRunDiagnostics;
    }
    if (data?.message && res.status >= 400 && res.status < 500) {
      throw new Error(data.message);
    }
  } catch (err: any) {
    if (!cleanToken || !cleanSlug.includes("/")) {
      throw new Error(err?.message || "تعذر قراءة سجل البناء السحابي.");
    }
  }

  // Standalone fallback via GitHub REST Jobs API when backend server is unreachable
  const headers = buildGithubApiHeaders(cleanToken);
  const [runRes, jobsRes] = await Promise.all([
    githubDirectJsonRequest<any>(
      `https://api.github.com/repos/${cleanSlug}/actions/runs/${runId}`,
      headers,
      15000
    ),
    githubDirectJsonRequest<{ jobs?: any[] }>(
      `https://api.github.com/repos/${cleanSlug}/actions/runs/${runId}/jobs`,
      headers,
      15000
    ),
  ]);
  const runData = runRes.data;
  const jobsData = jobsRes.data;
  if (!runRes.ok || !runData) {
    throw new Error(runData?.message || runRes.errorMessage || "تعذر جلب سجل البناء من GitHub.");
  }

  const jobs: CloudBuildJobDiag[] = Array.isArray(jobsData?.jobs)
    ? jobsData.jobs.map((j: any) => {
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
      })
    : [];

  const requestedJob = jobId ? jobs.find((j) => j.id === jobId) : null;
  const failedJob =
    requestedJob ||
    jobs.find((j) => j.conclusion && j.conclusion !== "success" && j.conclusion !== "skipped") ||
    jobs[0] ||
    null;

  let cleanLog = "";
  if (failedJob?.id && cleanToken) {
    try {
      const logUrl = `https://api.github.com/repos/${cleanSlug}/actions/jobs/${failedJob.id}/logs`;
      const logRes = await githubDirectTextRequest(
        logUrl,
        buildGithubApiHeaders(cleanToken),
        20000
      );
      if (logRes.ok && logRes.text) {
        const rawText = logRes.text;
        const bounded = rawText.length > 250_000 ? rawText.slice(-250_000) : rawText;
        cleanLog = bounded
          // eslint-disable-next-line no-control-regex
          .replace(/\x1b\[[0-9;]*[A-Za-z]/g, "")
          .split(/\r?\n/)
          .map((line) => line.replace(/^\d{4}-\d{2}-\d{2}T[\d:.]+Z\s?/, ""))
          .join("\n");
      }
    } catch {
      // Fall back to step summary if browser CORS or network blocks log redirect
    }
  }

  let errorLines: string[] = [];
  let logTail = "";
  if (cleanLog) {
    const lines = cleanLog.split(/\r?\n/);
    const errPattern =
      /(##\[error\]|FAILURE:|Execution failed for task|\.java:\d+:\s*error:|attempting to assign weaker access privileges|cannot find symbol|package .+ does not exist|error TS\d+|npm ERR!|npm error|FATAL ERROR|xcodebuild:\s*error|Error:|Exception:|Could not resolve|Unable to|keystore.*(?:tampered|incorrect|invalid|corrupt|not found|failed)|Decoded Android Keystore file is empty|PKCS12|apksigner|VerifyError|base64: invalid|spawn .* ENOENT|GitHub Personal Access Token|GH_TOKEN|⨯)/i;
    const matchedIndices: number[] = [];
    for (let i = 0; i < lines.length; i++) {
      if (errPattern.test(lines[i])) matchedIndices.push(i);
    }
    if (matchedIndices.length > 0) {
      const picked = new Set<number>();
      for (const idx of matchedIndices.slice(-12)) {
        const start = Math.max(0, idx - 1);
        const end = Math.min(lines.length - 1, idx + 3);
        for (let j = start; j <= end; j++) {
          if (lines[j].trim()) picked.add(j);
        }
      }
      errorLines = Array.from(picked)
        .sort((a, b) => a - b)
        .map((i) => lines[i])
        .slice(-45);
    } else {
      errorLines = lines.filter((l) => l.trim().length > 0).slice(-25);
    }
    logTail = lines.slice(-75).join("\n").trim();
  } else if (failedJob) {
    errorLines = failedJob.steps
      .filter((s) => s.conclusion && s.conclusion !== "success" && s.conclusion !== "skipped")
      .map((s) => `[FAILED STEP #${s.number}] ${s.name} -> ${s.conclusion}`);
  }

  const lower = `${failedJob?.name || ""}\n${failedJob?.failedStepName || ""}\n${cleanLog}`.toLowerCase();
  let diagnosisTitleAr = failedJob?.failedStepName
    ? `توقف البناء عند خطوة: ${failedJob.failedStepName}`
    : "ملخص خطوات البناء السحابي";
  let diagnosisAr =
    jobs.length === 0
      ? "لم تبدأ أي مهمة بناء بعد — يحدث ذلك غالباً إذا كان حساب GitHub مقيّداً أو المستودع الخاص لا يملك رصيد Actions."
      : cleanLog
        ? "تم سحب سجل الخطأ مباشرة من GitHub. راجع السطور الموضحة أدناه لمعرفة السبب الدقيق."
        : "تعرض القائمة خطوات المهمة لتحديد الخطوة المتوقفة (افتح رابط GitHub لمشاهدة السجل الكامل إذا لم تسمح الشبكة بقراءته).";
  let solutionAr =
    jobs.length === 0
      ? "تأكد من عدم تقييد الحساب أو حوّل المستودع إلى عام (Public) ثم أعد المحاولة."
      : "اضغط «إعادة» أو افتح رابط GitHub إذا احتجت السجل النصي الكامل.";

  const failedStepLower = (failedJob?.failedStepName || "").toLowerCase();

  if (
    lower.includes("github personal access token is not set") ||
    lower.includes('using env "gh_token"') ||
    (lower.includes("gh_token") && lower.includes("is not set")) ||
    (lower.includes("gh_token") && lower.includes("electron-builder"))
  ) {
    diagnosisTitleAr = "إعداد النشر التلقائي أوقف تغليف Windows EXE";
    diagnosisAr =
      "حاول electron-builder النشر التلقائي إلى GitHub أثناء تغليف برنامج ويندوز دون وجود متغير GH_TOKEN، مع أن النشر يتم في خطوة منفصلة بعد انتهاء البناء.";
    solutionAr =
      "اضغط «مزامنة الكود إلى GitHub» لتحديث ملفات البناء (--publish never) ثم أعد تشغيل «تحويل وبناء الكل» أو «Windows EXE».";
  } else if (
    /\berror ts\d+\b/i.test(lower) ||
    failedStepLower.includes("lint") ||
    failedStepLower.includes("type check")
  ) {
    diagnosisTitleAr = "خطأ في فحص أنواع TypeScript أو الكود";
    diagnosisAr =
      "توقف البناء أثناء مرحلة التحقق من الكود (Type check) بسبب عدم تطابق أو نقص في أحد تعريفات TypeScript.";
    solutionAr = "راجع السطر الموضح في السجل أدناه وصحح الخطأ ثم أعد مزامنة الكود وتشغيل البناء.";
  } else if (
    lower.includes("compilereleasejavawithjavac") ||
    lower.includes("compiledebugjavawithjavac") ||
    lower.includes("cannot find symbol") ||
    lower.includes("attempting to assign weaker access privileges") ||
    /\.java:\d+:\s*error:/i.test(cleanLog) ||
    (lower.includes("package ") && lower.includes("does not exist"))
  ) {
    diagnosisTitleAr = "خطأ ترجمة برمجي في ملفات أندرويد (Java)";
    diagnosisAr = "فشلت ترجمة أحد ملفات Java داخل مشروع أندرويد. السطور أدناه توضح الملف والسطر المسبب للخطأ.";
    solutionAr = "اضغط «تحويل وبناء APK» أو «تحويل وبناء الكل» لمزامنة الإصلاح البرمجي وإعادة البناء.";
  } else if (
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
    diagnosisTitleAr = "خطأ في مفتاح توقيع أندرويد (Keystore)";
    diagnosisAr =
      "لم يتمكن Gradle من فك أو فتح ملف توقيع Release APK بسبب مشكلة في صيغة Base64 أو كلمة المرور أو اسم المفتاح (Alias).";
    solutionAr =
      "افتح قسم «توقيع أندرويد الرسمي» وأعد إنشاء أو مزامنة المفتاح وتأكد من صحة كلمة المرور والـ Alias.";
  } else if (lower.includes("lintvitalrelease") || lower.includes("lint found errors")) {
    diagnosisTitleAr = "توقف البناء بسبب فحص Lint للإصدار النهائي";
    diagnosisAr = "أوقف فحص Gradle Lint عملية بناء Release APK.";
    solutionAr = "أعد مزامنة المشروع وتشغيل البناء (تم تعطيل إيقاف البناء على تحذيرات Lint غير الحرجة).";
  } else if (lower.includes("execution failed for task") || lower.includes("gradle")) {
    diagnosisTitleAr = "فشل تجميع تطبيق أندرويد في Gradle";
    diagnosisAr = "حدث خطأ أثناء تنفيذ Gradle لبناء ملف APK. راجع سطور FAILURE أو Execution failed أدناه.";
    solutionAr = "راجع السطر الموضح أدناه أو اضغط «إعادة» إذا كان خطأ شبكة مؤقتاً.";
  } else if (
    lower.includes("electron-builder") ||
    lower.includes("nsis") ||
    lower.includes("makensis") ||
    lower.includes("dist_exe") ||
    lower.includes("icon.ico")
  ) {
    diagnosisTitleAr = "فشل تغليف برنامج ويندوز (EXE)";
    diagnosisAr =
      "تعذر إتمام بناء مثبت ويندوز عبر Electron Builder. راجع سطر الخطأ الأخير في السجل أدناه.";
    solutionAr = "تأكد من وجود ملف الأيقونة في مجلد public ثم أعد تشغيل البناء.";
  } else if (
    lower.includes("cfbundleicons") ||
    lower.includes("actool") ||
    lower.includes("assetcatalog") ||
    lower.includes("appiconset")
  ) {
    diagnosisTitleAr = "تعارض في ملف الأيقونات أو أصول الآيفون (Asset Catalog / Info.plist)";
    diagnosisAr =
      "اكتشف Xcode تعارضاً أثناء تجميع أيقونات التطبيق البديلة في Assets.xcassets أو مفاتيح CFBundleIcons داخل Info.plist.";
    solutionAr =
      "تم إصلاح تعارض CFBundleIcons وتحديث إعدادات Xcode؛ اضغط «تحويل وبناء IPA» لمزامنة الملفات المحدّثة وإعادة البناء.";
  } else if (
    lower.includes("explicit_modules") ||
    lower.includes("explicit module") ||
    lower.includes("non-modular header") ||
    lower.includes("clang_enable_explicit_modules") ||
    lower.includes("could not build objective-c module")
  ) {
    diagnosisTitleAr = "تعارض Xcode 16 مع وحدات مكتبات CocoaPods";
    diagnosisAr =
      "فشلت ترجمة إحدى مكتبات iOS (مثل GoogleSignIn أو BarcodeScanner) بسبب تفعيل Explicit Modules في إصدار Xcode 16 الجديد.";
    solutionAr =
      "تم تعطيل Explicit Modules في Podfile ومشروع Xcode؛ اضغط «مزامنة الكود إلى GitHub» ثم أعد تشغيل بناء IPA.";
  } else if (
    lower.includes("requires a development team") ||
    lower.includes("no profiles for") ||
    (lower.includes("code signing") && lower.includes("iphone")) ||
    lower.includes("provisioning profile")
  ) {
    diagnosisTitleAr = "توقف البناء بسبب إعدادات التوقيع المؤقت في Xcode";
    diagnosisAr =
      "طالب Xcode بحساب مطوّر أو ملف Provisioning Profile أثناء بناء الحزمة غير الموقّعة (Unsigned IPA).";
    solutionAr =
      "اضغط «تحويل وبناء IPA» لإعادة تطبيق أعلام البناء بدون توقيع (CODE_SIGNING_ALLOWED=NO).";
  } else if (
    lower.includes("pods-app.release.xcconfig") ||
    lower.includes("pod install") ||
    lower.includes("cocoapods") ||
    lower.includes("cdn: trunk") ||
    lower.includes("unable to read input file")
  ) {
    diagnosisTitleAr = "تعذر تثبيت مكتبات الآيفون عبر CocoaPods";
    diagnosisAr =
      "واجه خادم macOS مشكلة أثناء تنزيل مكتبات Podfile أو توليد ملفات Pods-App.release.xcconfig.";
    solutionAr =
      "غالباً يكون السبب انقطاعاً مؤقتاً في شبكة CocoaPods CDN؛ اضغط زر «إعادة» ليُعاد التثبيت بوضع repo-update.";
  } else if (
    lower.includes("app.xcworkspace not found") ||
    lower.includes("built .app bundle not found") ||
    lower.includes("compiled .app bundle is missing") ||
    lower.includes("xcodebuild") ||
    lower.includes("iphoneos")
  ) {
    diagnosisTitleAr = "فشل بناء حزمة الآيفون (iOS IPA)";
    diagnosisAr =
      "حدث خطأ على خادم macOS أثناء ترجمة مشروع iOS أو تجميع ملف التطبيق (.app) عبر Xcode.";
    solutionAr =
      "راجع سطر الخطأ الأخير في السجل أدناه؛ وتأكد من مزامنة آخر التعديلات ثم اضغط زر «إعادة».";
  } else if (lower.includes("npm err") || lower.includes("npm error") || lower.includes("eresolve")) {
    diagnosisTitleAr = "تعذر تثبيت مكتبات المشروع (npm)";
    diagnosisAr = "واجهت بيئة البناء مشكلة أثناء تثبيت حزم package.json أو تنزيلها من الخادم.";
    solutionAr = "اضغط زر «إعادة» للتأكد من أنه ليس انقطاعاً مؤقتاً في الشبكة.";
  }

  return {
    ok: true,
    runId,
    runName: String(runData.name || "Cloud Build"),
    status: String(runData.status || ""),
    conclusion: runData.conclusion ? String(runData.conclusion) : null,
    htmlUrl: String(runData.html_url || `https://github.com/${cleanSlug}/actions/runs/${runId}`),
    failedJobName: failedJob?.name || null,
    failedStepName: failedJob?.failedStepName || null,
    diagnosisTitleAr,
    diagnosisAr,
    solutionAr,
    errorLines,
    logTail,
    jobs,
  };
}

export async function fetchAndroidKeystoreStatus(
  repoSlug?: string
): Promise<AndroidKeystoreStatus | null> {
  try {
    const res = await fetchApiWithFallback("/api/cloud-build/keystore/status", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ repoSlug: repoSlug?.trim() || "" }),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data?.ok) return null;
    return data.status as AndroidKeystoreStatus;
  } catch {
    return null;
  }
}

export async function generateAndroidKeystoreApi(options: {
  commonName?: string;
  orgName?: string;
  alias?: string;
  password?: string;
  token?: string;
  repoSlug?: string;
}): Promise<{
  ok: boolean;
  status: AndroidKeystoreStatus;
  syncedToGithub: boolean;
  message: string;
}> {
  const res = await fetchApiWithFallback("/api/cloud-build/keystore/generate", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(options),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.ok) {
    throw new Error(data?.message || "تعذر إنشاء مفتاح التوقيع الرسمي.");
  }
  return data;
}

export async function importAndroidKeystoreApi(options: {
  keystoreBase64: string;
  alias: string;
  storePassword: string;
  keyPassword?: string;
  token?: string;
  repoSlug?: string;
}): Promise<{
  ok: boolean;
  status: AndroidKeystoreStatus;
  syncedToGithub: boolean;
  message: string;
}> {
  const res = await fetchApiWithFallback("/api/cloud-build/keystore/import", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(options),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.ok) {
    throw new Error(data?.message || "تعذر استيراد ملف التوقيع.");
  }
  return data;
}

export async function syncAndroidKeystoreApi(options: {
  token: string;
  repoSlug: string;
}): Promise<{
  ok: boolean;
  repoSlug: string;
  status: AndroidKeystoreStatus;
  message: string;
}> {
  const res = await fetchApiWithFallback("/api/cloud-build/keystore/sync", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      token: options.token.trim(),
      repoSlug: options.repoSlug.trim(),
    }),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.ok) {
    throw new Error(data?.message || "تعذر مزامنة مفتاح التوقيع مع GitHub.");
  }
  return data;
}

export async function downloadAndroidKeystoreBackup(): Promise<{
  filename: string;
  sizeBytes: number;
}> {
  const res = await fetchApiWithFallback("/api/cloud-build/keystore/backup", {
    method: "GET",
    cache: "no-store",
  });
  return saveOrDownloadResponseBlob(
    res,
    "Andrew-Tailor-Release-Keystore-Backup.zip",
    "تعذر تنزيل النسخة الاحتياطية لمفتاح التوقيع."
  );
}

export async function deleteAndroidKeystoreApi(): Promise<{
  ok: boolean;
  status: AndroidKeystoreStatus;
  message: string;
}> {
  const res = await fetchApiWithFallback("/api/cloud-build/keystore", {
    method: "DELETE",
  });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.ok) {
    throw new Error(data?.message || "تعذر حذف مفتاح التوقيع.");
  }
  return data;
}

export async function checkGithubForAppUpdate(options?: {
  token?: string;
  repoSlug?: string;
}): Promise<GithubOtaCheckResult> {
  const nativeInfo = await getNativeSystemAppInfo(true);
  const installedOta = await reconcileStaleOtaRecord();
  const factoryVer = getEffectiveFactoryVersion();
  const effectiveCurrentVer =
    installedOta?.appVersion && compareSemver(installedOta.appVersion, factoryVer) > 0
      ? installedOta.appVersion
      : factoryVer;
  const inAiStudio = isAiStudioBuildEnvironment();
  const cleanToken = inAiStudio ? (options?.token || "").trim() : "";
  const rawSlug = (options?.repoSlug || "").trim();
  const cleanSlug = rawSlug || (!inAiStudio ? DEFAULT_PUBLIC_GITHUB_REPO_SLUG : "");

  let payload: any = null;
  if (inAiStudio) {
    try {
      const res = await fetchApiWithFallback(
        "/api/cloud-build/github-ota-check",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            token: cleanToken,
            repoSlug: cleanSlug,
          }),
        },
        12000
      );
      const data = await res.json().catch(() => null);
      if (res.ok && data?.ok) {
        payload = data;
      } else if (data?.message && !cleanSlug.includes("/")) {
        throw new Error(data.message);
      }
    } catch (err: any) {
      if (!cleanSlug.includes("/") && !cleanToken) {
        throw err instanceof Error ? err : new Error("تعذر فحص التحديثات من GitHub.");
      }
    }
  }

  // Direct public GitHub Releases check (used directly outside AI Studio, or as fallback inside AI Studio)
  if (!payload && (cleanSlug.includes("/") || cleanToken)) {
    let normSlug = cleanSlug
      .replace(/^https?:\/\/github\.com\//i, "")
      .replace(/\.git$/i, "")
      .replace(/^\/+|\/+$/g, "");
    const ghHeaders = buildGithubApiHeaders(cleanToken);
    if (!normSlug.includes("/") && cleanToken) {
      const uRes = await githubDirectJsonRequest<{ login?: string }>(
        "https://api.github.com/user",
        ghHeaders,
        12000
      ).catch(() => null);
      if (uRes?.data?.login) {
        normSlug = normSlug ? `${uRes.data.login}/${normSlug}` : `${uRes.data.login}/andrew-tailor-app`;
      }
    }
    if (!normSlug.includes("/")) {
      throw new Error("تعذر تحديد اسم المستودع على GitHub.");
    }
    const relRes = await githubDirectJsonRequest<any[]>(
      `https://api.github.com/repos/${normSlug}/releases?per_page=10`,
      ghHeaders,
      15000
    );
    if (relRes.status === 403 || relRes.status === 429) {
      payload = {
        ok: true,
        repoSlug: normSlug,
        repoUrl: `https://github.com/${normSlug}`,
        releasesUrl: `https://github.com/${normSlug}/releases`,
        isPrivate: false,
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
    } else if (!relRes.ok) {
      throw new Error(`تعذر الوصول إلى إصدارات GitHub (${relRes.status}).`);
    }
    if (!payload) {
    const getRelEffectiveTs = (rel: any): number => {
      let maxTs = Date.parse(String(rel?.published_at || rel?.created_at || "")) || 0;
      const assets = Array.isArray(rel?.assets) ? rel.assets : [];
      for (const a of assets) {
        const aTs = Date.parse(String(a?.updated_at || a?.created_at || "")) || 0;
        if (aTs > maxTs) maxTs = aTs;
      }
      return maxTs;
    };
    const rawRels = (Array.isArray(relRes.data) ? relRes.data : [])
      .filter((r: any) => !r.draft)
      .sort((a: any, b: any) => getRelEffectiveTs(b) - getRelEffectiveTs(a));
    const mapAsset = (r: any, a: any): CloudReleaseAssetInfo => {
      const n = String(a?.name || "");
      return {
        id: Number(a.id),
        name: n,
        sizeInBytes: Number(a.size || 0),
        createdAt: String(a.updated_at || a.created_at || r.published_at || ""),
        tagName: String(r.tag_name || ""),
        browserDownloadUrl: String(a.browser_download_url || ""),
        apiUrl: String(a.url || ""),
        platformKind: n.toLowerCase().endsWith(".apk")
          ? "android"
          : n.toLowerCase().endsWith(".exe")
            ? "windows"
            : n.toLowerCase().endsWith(".ipa")
              ? "ios"
              : "ota",
      };
    };
    const findAsset = (pred: (n: string) => boolean): CloudReleaseAssetInfo | null => {
      for (const r of rawRels) {
        for (const a of r.assets || []) {
          const n = String(a?.name || "");
          if (pred(n.toLowerCase())) {
            return mapAsset(r, a);
          }
        }
      }
      return null;
    };

    const otaRel = rawRels.find((r: any) =>
      (r.assets || []).some((a: any) => String(a?.name || "").toLowerCase() === "andrew_app_update_package.zip")
    ) || null;
    const firstRel = otaRel || rawRels[0] || null;
    const otaReleaseAsset = otaRel
      ? (() => {
          const a = (otaRel.assets || []).find(
            (x: any) => String(x?.name || "").toLowerCase() === "andrew_app_update_package.zip"
          );
          return a ? mapAsset(otaRel, a) : null;
        })()
      : null;
    const metaReleaseAsset = otaRel
      ? (() => {
          const a = (otaRel.assets || []).find(
            (x: any) => String(x?.name || "").toLowerCase() === "andrew_app_update_meta.json"
          );
          return a ? mapAsset(otaRel, a) : null;
        })()
      : null;

    let remoteMeta: OtaUpdateMeta | null = null;
    if (metaReleaseAsset) {
      const metaHeaders: Record<string, string> = { Accept: "application/octet-stream" };
      if (cleanToken) metaHeaders.Authorization = `Bearer ${cleanToken}`;
      const fetchedMeta =
        (metaReleaseAsset.apiUrl
          ? await fetchJsonViaNativeOrWeb<OtaUpdateMeta>(metaReleaseAsset.apiUrl, metaHeaders, 12000).catch(() => null)
          : null) ||
        (metaReleaseAsset.browserDownloadUrl
          ? await fetchJsonViaNativeOrWeb<OtaUpdateMeta>(metaReleaseAsset.browserDownloadUrl, undefined, 12000).catch(() => null)
          : null);
      if (fetchedMeta && typeof fetchedMeta.buildId === "string") {
        remoteMeta = fetchedMeta;
      }
    }

    const tagName = String(firstRel?.tag_name || otaReleaseAsset?.tagName || "");
    const tagVer = tagName.replace(/^v/i, "").match(/\d+\.\d+\.\d+/)?.[0] || "";
    const publishedAt =
      remoteMeta?.publishedAt || String(otaReleaseAsset?.createdAt || firstRel?.published_at || "");

    if (!remoteMeta && otaReleaseAsset) {
      remoteMeta = {
        schemaVersion: 1,
        appVersion: tagVer || APP_BUNDLE_VERSION,
        buildId: `${tagVer || APP_BUNDLE_VERSION}+gh.${otaReleaseAsset.id}`,
        publishedAt: publishedAt || new Date().toISOString(),
        releaseNotes: String(firstRel?.body || firstRel?.name || "تحديث مباشر من GitHub Releases"),
        filesCount: 0,
        rawBytes: otaReleaseAsset.sizeInBytes,
        packageSizeBytes: otaReleaseAsset.sizeInBytes,
        checksum: `gh-${otaReleaseAsset.id}`,
        includesWasm: false,
        targetPlatforms: ["web", "windows", "android", "ios"],
      };
    }

    payload = {
      ok: true,
      repoSlug: normSlug,
      repoUrl: `https://github.com/${normSlug}`,
      releasesUrl: `https://github.com/${normSlug}/releases`,
      isPrivate: false,
      latestVersion: remoteMeta?.appVersion || tagVer,
      tagName,
      publishedAt,
      releaseNotes:
        remoteMeta?.releaseNotes || String(firstRel?.body || firstRel?.name || "").trim(),
      remoteMeta,
      otaReleaseAsset,
      otaArtifact: null,
      apkAsset: findAsset((n) => n.endsWith(".apk")),
      exeAsset: findAsset((n) => n.endsWith(".exe")),
      ipaAsset: findAsset((n) => n.endsWith(".ipa")),
      apkArtifact: null,
      exeArtifact: null,
      ipaArtifact: null,
      message: firstRel ? `تم العثور على الإصدار ${tagName} على GitHub.` : "لا توجد إصدارات منشورة على GitHub بعد.",
    };
    }
  }

  if (!payload) {
    throw new Error("تعذر الاتصال بـ GitHub لفحص التحديثات.");
  }

  if (payload.rateLimited) {
    return {
      ...payload,
      hasUpdate: false,
      reason: "rate_limited",
      installedOta,
    } as GithubOtaCheckResult;
  }

  const remoteMeta: OtaUpdateMeta | null = payload.remoteMeta || null;
  const hasPackage = Boolean(payload.otaReleaseAsset || payload.otaArtifact);
  const remoteVer = remoteMeta?.appVersion || payload.latestVersion || "";
  const ack = getAcknowledgedUpdates();
  const remotePubMs = (remoteMeta?.publishedAt || payload.publishedAt)
    ? Date.parse(remoteMeta?.publishedAt || payload.publishedAt)
    : 0;
  const remoteAssetPkgId = payload.otaReleaseAsset?.id
    ? `gh-rel-${payload.otaReleaseAsset.id}`
    : payload.otaArtifact?.id
      ? `gh-art-${payload.otaArtifact.id}`
      : "";

  let isAlreadyInstalled = false;
  if (!hasPackage || !remoteVer) {
    isAlreadyInstalled = true;
  } else {
    const semverDiff = compareSemver(remoteVer, effectiveCurrentVer);
    const currentBuildMs = installedOta?.installedAt
      ? Date.parse(installedOta.installedAt)
      : FACTORY_BUILT_AT_MS;
    const isStrictlyNewerTimestamp =
      !Number.isNaN(remotePubMs) &&
      remotePubMs > 0 &&
      currentBuildMs > 0 &&
      remotePubMs > currentBuildMs + 300_000;
    if (semverDiff < 0) {
      isAlreadyInstalled = true;
    } else if (
      remoteAssetPkgId &&
      installedOta?.packageFileId === remoteAssetPkgId &&
      (!installedOta.appVersion || installedOta.appVersion === remoteVer)
    ) {
      isAlreadyInstalled = true;
    } else if (
      remoteAssetPkgId &&
      ack.packageFileIds.includes(remoteAssetPkgId)
    ) {
      isAlreadyInstalled = true;
    } else if (
      installedOta &&
      remoteMeta &&
      (installedOta.buildId === remoteMeta.buildId ||
        (installedOta.checksum && remoteMeta.checksum && installedOta.checksum === remoteMeta.checksum) ||
        (installedOta.remoteMetaBuildId && installedOta.remoteMetaBuildId === remoteMeta.buildId))
    ) {
      isAlreadyInstalled = true;
    } else if (
      remoteMeta &&
      (ack.buildIds.includes(remoteMeta.buildId) ||
        (remoteMeta.checksum && ack.checksums.includes(remoteMeta.checksum)))
    ) {
      isAlreadyInstalled = true;
    } else if (
      semverDiff === 0 &&
      !isStrictlyNewerTimestamp
    ) {
      isAlreadyInstalled = true;
    } else if (
      semverDiff === 0 &&
      !installedOta &&
      FACTORY_BUILT_AT_MS > 0 &&
      !Number.isNaN(remotePubMs) &&
      remotePubMs > 0 &&
      remotePubMs <= FACTORY_BUILT_AT_MS + 180_000
    ) {
      isAlreadyInstalled = true;
    }
  }

  const currentRuntimePlatform = nativeInfo.platform;
  const nativeInstallerAsset: CloudReleaseAssetInfo | null =
    currentRuntimePlatform === "android"
      ? (payload.apkAsset || null)
      : currentRuntimePlatform === "electron"
        ? (payload.exeAsset || null)
        : currentRuntimePlatform === "ios"
          ? (payload.ipaAsset || null)
          : null;
  const extractSemver = extractSemverFromTag;
  const nativeUpgradeVersion =
    extractSemver(nativeInstallerAsset?.tagName) ||
    extractSemver(nativeInstallerAsset?.name) ||
    extractSemver(payload.tagName) ||
    "";
  const hasNativeSystemUpgrade = Boolean(
    nativeInstallerAsset &&
      nativeUpgradeVersion &&
      compareSemver(nativeUpgradeVersion, nativeInfo.nativeVersion) > 0
  );

  const hasUpdate = Boolean(hasPackage && !isAlreadyInstalled);
  const reason: GithubOtaCheckResult["reason"] = !hasPackage
    ? "no_remote_package"
    : hasUpdate
      ? "newer_remote"
      : "up_to_date";

  const finalMessage =
    reason === "newer_remote"
      ? `يتوفر تحديث جديد من GitHub (${payload.tagName || `v${remoteVer}`}).`
      : reason === "no_remote_package"
        ? payload.message || "لا توجد حزمة تحديث سحابية جاهزة على GitHub بعد."
        : `تطبيقك محدّث بالكامل بأحدث إصدار منشور على GitHub (${payload.tagName || `v${remoteVer}`}).`;

  emitOtaAvailabilityChange(hasUpdate);

  return {
    ...payload,
    hasUpdate,
    reason,
    installedOta,
    nativeSystemVersion: nativeInfo.nativeVersion,
    nativeBuildCode: nativeInfo.nativeBuildCode,
    nativeInstallerAsset,
    nativeUpgradeVersion,
    hasNativeSystemUpgrade,
    message: finalMessage,
  } as GithubOtaCheckResult;
}

export async function downloadAndInstallGithubUpdate(options: {
  token?: string;
  repoSlug: string;
  releaseAsset?: CloudReleaseAssetInfo | null;
  artifact?: CloudBuildArtifactInfo | null;
  remoteMeta?: OtaUpdateMeta | null;
  onProgress?: (pct: number, msg: string) => void;
}): Promise<{
  installed: boolean;
  needsReload: boolean;
  platform: RuntimePlatformKind;
  record: InstalledOtaRecord;
}> {
  const targetVer = options.remoteMeta?.appVersion || APP_BUNDLE_VERSION;
  const inAiStudio = isAiStudioBuildEnvironment();
  const cleanToken = inAiStudio ? (options.token || "").trim() : "";
  const cleanRepo = (options.repoSlug || "").trim() || (!inAiStudio ? DEFAULT_PUBLIC_GITHUB_REPO_SLUG : "");
  const isNative = Capacitor.isNativePlatform();
  const failureReasons: string[] = [];

  const emitStep = (pct: number, msg: string) => {
    options.onProgress?.(pct, msg);
    emitAppUpdateProgress({
      active: true,
      mode: "install",
      stage: "downloading",
      title: `جاري تحديث التطبيق من GitHub (v${targetVer})`,
      message: msg,
      percent: pct,
      targetVersion: targetVer,
      stepIndex: 1,
      totalSteps: 4,
      canMinimize: false,
    });
  };

  const makeProgressCb = (basePct: number, spanPct: number, label: string) => {
    let lastEmit = 0;
    return (loadedBytes: number, totalBytes: number) => {
      const now = Date.now();
      if (now - lastEmit < 180 && loadedBytes < totalBytes) return;
      lastEmit = now;
      if (totalBytes > 0) {
        const ratio = Math.min(1, loadedBytes / totalBytes);
        const pct = Math.min(basePct + spanPct, Math.round(basePct + ratio * spanPct));
        const kbDone = Math.round(loadedBytes / 1024);
        const kbTotal = Math.round(totalBytes / 1024);
        emitStep(pct, `${label} (${kbDone} / ${kbTotal} KB)...`);
      } else if (loadedBytes > 0) {
        emitStep(Math.min(basePct + spanPct - 2, basePct + 6), `${label} (${Math.round(loadedBytes / 1024)} KB)...`);
      }
    };
  };

  try {
    emitStep(12, "جاري الاتصال بـ GitHub وتنزيل حزمة التحديث...");
    let zipBytes: Uint8Array | null = null;

    const tryDirectReleaseApi = async (pct: number) => {
      if (!options.releaseAsset?.apiUrl || (!cleanToken && !isNative)) return;
      if (zipBytes && googleDrive.isZipBuffer(zipBytes)) return;
      try {
        emitStep(pct, "جاري تنزيل الحزمة مباشرة من خادم GitHub...");
        const headers: Record<string, string> = { Accept: "application/octet-stream" };
        if (cleanToken) headers.Authorization = `Bearer ${cleanToken}`;
        const candidate = await downloadBinaryFromUrl({
          url: options.releaseAsset.apiUrl,
          headers,
          timeoutMs: 45000,
          onProgress: makeProgressCb(pct, 16, "جاري تنزيل التحديث من GitHub"),
        });
        if (googleDrive.isZipBuffer(candidate)) {
          zipBytes = candidate;
        } else {
          failureReasons.push("API المباشر أعاد ملفاً غير صالح");
        }
      } catch (e: any) {
        failureReasons.push(`API مباشر: ${e?.message || "تعذر الاتصال"}`);
      }
    };

    const tryDirectReleaseBrowserUrl = async (pct: number) => {
      if (!options.releaseAsset?.browserDownloadUrl) return;
      if (zipBytes && googleDrive.isZipBuffer(zipBytes)) return;
      try {
        emitStep(pct, "جاري تنزيل الحزمة عبر رابط الإصدار المباشر...");
        const candidate = await downloadBinaryFromUrl({
          url: options.releaseAsset.browserDownloadUrl,
          timeoutMs: 45000,
          onProgress: makeProgressCb(pct, 16, "جاري تنزيل التحديث"),
        });
        if (googleDrive.isZipBuffer(candidate)) {
          zipBytes = candidate;
        } else {
          failureReasons.push("الرابط المباشر أعاد ملفاً غير صالح");
        }
      } catch (e: any) {
        failureReasons.push(`الرابط المباشر: ${e?.message || "تعذر الاتصال"}`);
      }
    };

    const tryDirectArtifactApi = async (pct: number) => {
      if (!options.artifact?.id || !cleanToken || !cleanRepo.includes("/")) return;
      if (zipBytes && googleDrive.isZipBuffer(zipBytes)) return;
      try {
        emitStep(pct, "جاري تنزيل حزمة البناء مباشرة من GitHub Actions...");
        const url = `https://api.github.com/repos/${cleanRepo}/actions/artifacts/${options.artifact.id}/zip`;
        const candidate = await downloadBinaryFromUrl({
          url,
          headers: {
            Accept: "application/vnd.github+json",
            Authorization: `Bearer ${cleanToken}`,
          },
          timeoutMs: 45000,
          onProgress: makeProgressCb(pct, 16, "جاري تنزيل حزمة البناء"),
        });
        if (googleDrive.isZipBuffer(candidate)) {
          zipBytes = candidate;
        } else {
          failureReasons.push("حزمة Actions المباشرة غير صالحة");
        }
      } catch (e: any) {
        failureReasons.push(`Actions مباشر: ${e?.message || "تعذر الاتصال"}`);
      }
    };

    const tryBackendReleaseProxy = async (pct: number) => {
      if (!options.releaseAsset?.id) return;
      if (zipBytes && googleDrive.isZipBuffer(zipBytes)) return;
      try {
        emitStep(pct, "جاري تنزيل حزمة التحديث عبر الخادم الوسيط...");
        const candidate = await fetchCloudReleaseAssetBytes({
          token: cleanToken,
          repoSlug: cleanRepo,
          assetId: options.releaseAsset.id,
          fallbackFilename: options.releaseAsset.name || DRIVE_OTA_PACKAGE_FILENAME,
          onProgress: makeProgressCb(pct, 14, "جاري التنزيل عبر الخادم"),
        });
        if (googleDrive.isZipBuffer(candidate)) {
          zipBytes = candidate;
        } else {
          failureReasons.push("الخادم الوسيط أعاد ملفاً غير صالح");
        }
      } catch (e: any) {
        failureReasons.push(`الخادم الوسيط: ${e?.message || "تعذر الاتصال"}`);
      }
    };

    const tryBackendArtifactProxy = async (pct: number) => {
      if (!options.artifact?.id) return;
      if (zipBytes && googleDrive.isZipBuffer(zipBytes)) return;
      try {
        emitStep(pct, "جاري سحب حزمة البناء عبر الخادم الوسيط...");
        const candidate = await fetchCloudBuildArtifactBytes({
          token: cleanToken,
          repoSlug: cleanRepo,
          artifactId: options.artifact.id,
          extractSingle: true,
          onProgress: makeProgressCb(pct, 14, "جاري سحب حزمة البناء"),
        });
        if (googleDrive.isZipBuffer(candidate)) {
          zipBytes = candidate;
        } else {
          failureReasons.push("خادم Actions أعاد ملفاً غير صالح");
        }
      } catch (e: any) {
        failureReasons.push(`خادم Actions: ${e?.message || "تعذر الاتصال"}`);
      }
    };

    if (isNative || !inAiStudio) {
      // Outside AI Studio (Android/iOS/Electron/Firebase Hosting), download directly from GitHub Releases without touching /api/cloud-build/*
      await tryDirectReleaseApi(14);
      await tryDirectReleaseBrowserUrl(20);
      await tryDirectArtifactApi(24);
      if (inAiStudio) {
        await tryBackendReleaseProxy(28);
        await tryBackendArtifactProxy(34);
      }
    } else {
      // Inside AI Studio, use backend proxy first to avoid CORS/private-repo restrictions
      await tryBackendReleaseProxy(14);
      await tryBackendArtifactProxy(22);
      await tryDirectReleaseApi(28);
      await tryDirectReleaseBrowserUrl(34);
    }

    if (!zipBytes || !googleDrive.isZipBuffer(zipBytes)) {
      const detail = failureReasons.length > 0 ? ` (${failureReasons[failureReasons.length - 1]})` : "";
      throw new Error(
        `تعذر تنزيل حزمة التحديث الصالحة من GitHub${detail}. تأكد من اتصال الإنترنت ومن صلاحية رمز GitHub إذا كان المستودع خاصاً.`
      );
    }

    emitStep(42, "اكتمل التنزيل من GitHub، جاري التثبيت...");
    return await applyOtaPackageBytes({
      zipBytes,
      remoteMeta: options.remoteMeta || null,
      packageFileId: options.releaseAsset
        ? `gh-rel-${options.releaseAsset.id}`
        : options.artifact
          ? `gh-art-${options.artifact.id}`
          : undefined,
      onProgress: options.onProgress,
    });
  } catch (err: any) {
    emitAppUpdateProgress({
      active: true,
      mode: "install",
      stage: "error",
      title: "تعذر التحديث من GitHub",
      message: err?.message || "حدث خطأ أثناء تنزيل أو تثبيت التحديث من GitHub.",
      percent: 0,
      targetVersion: targetVer,
      stepIndex: 1,
      totalSteps: 4,
    });
    throw err;
  }
}
