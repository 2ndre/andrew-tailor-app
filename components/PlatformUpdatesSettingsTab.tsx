import React, { useState, useEffect, useRef, useCallback, useMemo } from "react";
import {
  Rocket,
  RefreshCw,
  UploadCloud,
  Download,
  CheckCircle2,
  AlertTriangle,
  Globe,
  Monitor,
  Smartphone,
  Apple,
  Loader2,
  RotateCcw,
  Terminal,
  ExternalLink,
  KeyRound,
  PackageCheck,
  Clock,
  XCircle,
  ChevronDown,
  ChevronUp,
  Lock,
  Unlock,
  StopCircle,
  SlidersHorizontal,
  Eye,
  EyeOff,
  X,
  FileText,
  Copy,
  Check,
  Trash2,
  Archive,
  Activity,
} from "lucide-react";
import { AppSettings, formatDigits } from "../types";
import { useAppStore } from "../store/useAppStore";
import {
  APP_BUNDLE_VERSION,
  DEFAULT_PUBLIC_GITHUB_REPO_SLUG,
  BuildEnvironmentInfo,
  BuildRunResult,
  BuildTargetId,
  CloudBuildArtifactInfo,
  CloudBuildPlatformTarget,
  CloudBuildRunDiagnostics,
  CloudBuildRunInfo,
  CloudBuildRunJobSummary,
  CloudBuildStatusResponse,
  CloudBuildVerifyResponse,
  CloudReleaseAssetInfo,
  DownloadPackageTargetId,
  GithubOtaCheckResult,
  InstalledOtaRecord,
  MultiPlatformVersionSnapshot,
  VersionBumpKind,
  CloudBuildCleanupScope,
  RuntimePlatformKind,
  bumpAllPlatformVersionsApi,
  cancelCloudBuildRunApi,
  checkGithubForAppUpdate,
  cleanupCloudBuildHistoryApi,
  clearAppUpdateProgress,
  clearAutoNativeUpgradeAttemptedKey,
  clearPendingNativeAutoUpgradeKey,
  compareSemver,
  downloadAndInstallGithubUpdate,
  downloadCloudBuildArtifact,
  downloadCloudReleaseAsset,
  AutoUpdateRuntimeState,
  emitAppUpdateProgress,
  emitAutoUpdateState,
  emitOtaAvailabilityChange,
  enableCloudRepoActionsApi,
  extractSemverFromTag,
  fetchBuildEnvironment,
  fetchCloudBuildRunDiagnostics,
  fetchCloudBuildStatus,
  fetchMultiPlatformVersions,
  getActiveOtaStatus,
  getAutoNativeUpgradeAttemptedKey,
  getAutoUpdateState,
  getEffectiveAppVersion,
  getPendingNativeAutoUpgradeKey,
  reloadAppIntoNewVersion,
  revertToFactoryBuild,
  runBackendBuild,
  setAutoNativeUpgradeAttemptedKey,
  setCloudRepoVisibilityApi,
  setPendingNativeAutoUpgradeKey,
  subscribeAutoUpdateState,
  subscribeToAppVersionChange,
  syncAllPlatformVersionsApi,
  syncAndTriggerCloudBuild,
  triggerArtifactDownload,
  verifyCloudBuildCredentials,
} from "../services/otaUpdateService";
import { copyTextSafely, isAiStudioBuildEnvironment, openExternalUrl } from "../services/platformService";
import {
  clearEncryptedClientToken,
  clearTokenFromServerVault,
  fetchServerTokenVaultStatus,
  isValidGithubToken,
  loadDecryptedClientToken,
  saveEncryptedClientToken,
  syncTokenToServerVault,
} from "../services/cloudTokenVault";
import { PWAInstallButton } from "./PWAInstallButton";

interface PlatformUpdatesSettingsTabProps {
  formData: AppSettings;
  setFormData: React.Dispatch<React.SetStateAction<AppSettings>>;
  isConnected?: boolean;
  onLiveSettingsChange?: (settings: Partial<AppSettings>) => void;
  onConnectCloud?: () => Promise<"connected" | "interactive" | "offline" | "cancelled" | void>;
}

const PLATFORM_LABELS: Record<RuntimePlatformKind, string> = {
  web: "الويب / PWA",
  electron: "ويندوز (EXE)",
  android: "أندرويد (APK)",
  ios: "آيفون (iOS)",
};

type RunFilterKind = "all" | "active" | "failed" | "success";

import { formatBytes, formatDateShort } from "../services/sharedUtils";

const formatElapsedShort = (
  isoStart?: string | null,
  nowMs: number = Date.now(),
  digitStyle: "western" | "eastern" = "western"
): string => {
  if (!isoStart) return "";
  const startMs = Date.parse(isoStart);
  if (Number.isNaN(startMs)) return "";
  const diffSec = Math.max(0, Math.floor((nowMs - startMs) / 1000));
  const mins = Math.floor(diffSec / 60);
  const secs = diffSec % 60;
  const mm = String(mins).padStart(2, "0");
  const ss = String(secs).padStart(2, "0");
  return formatDigits(`${mm}:${ss}`, digitStyle);
};

const isRunActiveState = (run?: CloudBuildRunInfo | null): boolean =>
  Boolean(run && (run.status === "queued" || run.status === "in_progress" || run.status === "waiting"));

const isRunSuccessState = (run?: CloudBuildRunInfo | null): boolean =>
  Boolean(run && run.status === "completed" && run.conclusion === "success");

const isRunFailedState = (run?: CloudBuildRunInfo | null): boolean =>
  Boolean(run && run.status === "completed" && run.conclusion !== "success" && run.conclusion !== "cancelled");

const matchRunPlatform = (
  run: CloudBuildRunInfo,
  platform: "android" | "windows" | "ios"
): boolean => {
  const wf = `${run.workflowPath || ""} ${run.name || ""}`.toLowerCase();
  if (wf.includes("build-all")) return true;
  if (platform === "android") return wf.includes("android") || wf.includes("apk");
  if (platform === "windows") return wf.includes("windows") || wf.includes("exe");
  return wf.includes("ios") || wf.includes("ipa");
};

const getRunPlatformJob = (
  run: CloudBuildRunInfo | undefined | null,
  platform: "android" | "windows" | "ios"
): CloudBuildRunJobSummary | undefined => {
  if (!run?.jobs || run.jobs.length === 0) return undefined;
  return run.jobs.find((j) => j.platformKind === platform);
};

const getPlatformOutcomeFromRun = (
  run: CloudBuildRunInfo | undefined | null,
  platform: "android" | "windows" | "ios"
): { isActive: boolean; isSuccess: boolean; isFailed: boolean; failedStepName?: string | null; jobId?: number } => {
  if (!run) return { isActive: false, isSuccess: false, isFailed: false };
  const job = getRunPlatformJob(run, platform);
  if (job) {
    const isActive = job.status === "queued" || job.status === "in_progress" || job.status === "waiting";
    const isSuccess = job.status === "completed" && job.conclusion === "success";
    const isFailed =
      job.status === "completed" &&
      Boolean(job.conclusion) &&
      job.conclusion !== "success" &&
      job.conclusion !== "cancelled" &&
      job.conclusion !== "skipped";
    return {
      isActive,
      isSuccess,
      isFailed,
      failedStepName: job.failedStepName,
      jobId: job.id,
    };
  }
  return {
    isActive: isRunActiveState(run),
    isSuccess: isRunSuccessState(run),
    isFailed: isRunFailedState(run),
  };
};

const formatJobPlatformShortLabel = (job: CloudBuildRunJobSummary | { name: string; platformKind?: string }): string => {
  const kind = "platformKind" in job && job.platformKind
    ? job.platformKind
    : job.name.toLowerCase().includes("publish") || job.name.toLowerCase().includes("release")
      ? "publish"
      : job.name.toLowerCase().includes("android") || job.name.toLowerCase().includes("apk")
        ? "android"
        : job.name.toLowerCase().includes("windows") || job.name.toLowerCase().includes("exe")
          ? "windows"
          : job.name.toLowerCase().includes("ios") || job.name.toLowerCase().includes("ipa")
            ? "ios"
            : "other";
  if (kind === "android") return "Android";
  if (kind === "windows") return "Windows";
  if (kind === "ios") return "iOS";
  if (kind === "publish") return "Release";
  return job.name;
};

export const PlatformUpdatesSettingsTab: React.FC<PlatformUpdatesSettingsTabProps> = ({
  formData,
  setFormData,
  onLiveSettingsChange,
}) => {
  const { showDialog, hideDialog } = useAppStore();
  const digitStyle = formData.numberFormatStyle || "western";
  const showBuildTools = useMemo(() => isAiStudioBuildEnvironment(), []);

  const [cloudToken, setCloudToken] = useState<string>("");
  const [tokenVaultLoaded, setTokenVaultLoaded] = useState<boolean>(false);
  const [tokenEncryptedStatus, setTokenEncryptedStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [serverVaultConfigured, setServerVaultConfigured] = useState<boolean>(false);
  const [serverVaultMasked, setServerVaultMasked] = useState<string>("");

  const [runtimePlatform, setRuntimePlatform] = useState<RuntimePlatformKind>("web");
  const [isOtaActive, setIsOtaActive] = useState(false);
  const [installedOta, setInstalledOta] = useState<InstalledOtaRecord | null>(null);
  const [nativeSystemVersion, setNativeSystemVersion] = useState<string>(APP_BUNDLE_VERSION);
  const [nativeBuildCode, setNativeBuildCode] = useState<string>("");

  const [envInfo, setEnvInfo] = useState<BuildEnvironmentInfo | null>(null);
  const [envLoading, setEnvLoading] = useState(true);

  // GitHub-Only OTA Update State
  const [checkingUpdates, setCheckingUpdates] = useState(false);
  const [updateCheckError, setUpdateCheckError] = useState<string>("");
  const [githubUpdateResult, setGithubUpdateResult] = useState<GithubOtaCheckResult | null>(null);
  const [installingGithubUpdate, setInstallingGithubUpdate] = useState(false);
  const [installingNativeUpgrade, setInstallingNativeUpgrade] = useState(false);
  const [progressPct, setProgressPct] = useState<number>(0);
  const [progressText, setProgressText] = useState<string>("");

  // Cloud & Local Build State
  const [runningTarget, setRunningTarget] = useState<BuildTargetId | null>(null);
  const [buildLogs, setBuildLogs] = useState<string>("");
  const [buildBanner, setBuildBanner] = useState<{ ok: boolean; text: string } | null>(null);
  const [showBuildLogs, setShowBuildLogs] = useState(false);

  const [showAdvanced, setShowAdvanced] = useState<boolean>(false);
  const [showTokenText, setShowTokenText] = useState<boolean>(false);
  const [verifyingToken, setVerifyingToken] = useState(false);
  const [cloudVerified, setCloudVerified] = useState<CloudBuildVerifyResponse | null>(null);
  const [cloudTriggeringTarget, setCloudTriggeringTarget] = useState<CloudBuildPlatformTarget | null>(null);
  const [cloudStatus, setCloudStatus] = useState<CloudBuildStatusResponse | null>(null);
  const [cloudStatusLoading, setCloudStatusLoading] = useState(false);
  const [cancellingRunId, setCancellingRunId] = useState<number | null>(null);
  const [downloadingArtifactId, setDownloadingArtifactId] = useState<number | null>(null);
  const [downloadingReleaseAssetId, setDownloadingReleaseAssetId] = useState<number | null>(null);
  const [downloadingLocalTarget, setDownloadingLocalTarget] = useState<DownloadPackageTargetId | null>(null);
  const [publicInstallersLoading, setPublicInstallersLoading] = useState<boolean>(false);
  const [installerBanner, setInstallerBanner] = useState<{ ok: boolean; text: string } | null>(null);
  const [copiedInstallerErr, setCopiedInstallerErr] = useState<boolean>(false);

  const [versionSnapshot, setVersionSnapshot] = useState<MultiPlatformVersionSnapshot | null>(null);
  const [bumpingVersion, setBumpingVersion] = useState<VersionBumpKind | null>(null);
  const [versionBanner, setVersionBanner] = useState<{ ok: boolean; text: string } | null>(null);
  const [cleaningScope, setCleaningScope] = useState<CloudBuildCleanupScope | null>(null);
  const [isFixingActions, setIsFixingActions] = useState<boolean>(false);
  const [isTogglingVisibility, setIsTogglingVisibility] = useState<boolean>(false);

  // Feature 3: In-App Cloud Build Failure Log Reader State
  const [openDiagRunId, setOpenDiagRunId] = useState<number | null>(null);
  const [diagLoadingRunId, setDiagLoadingRunId] = useState<number | null>(null);
  const [diagResultMap, setDiagResultMap] = useState<Record<number, CloudBuildRunDiagnostics>>({});
  const [selectedDiagJobIdMap, setSelectedDiagJobIdMap] = useState<Record<number, number>>({});
  const [diagErrorMap, setDiagErrorMap] = useState<Record<number, string>>({});
  const [copiedLogRunId, setCopiedLogRunId] = useState<number | null>(null);

  // Upgraded Run History, Live Clock & Copy States
  const [runFilter, setRunFilter] = useState<RunFilterKind>("all");
  const [showAllRuns, setShowAllRuns] = useState<boolean>(false);
  const [lastCloudSyncAt, setLastCloudSyncAt] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [copiedBannerMsg, setCopiedBannerMsg] = useState<boolean>(false);
  const [copiedUpdateErr, setCopiedUpdateErr] = useState<boolean>(false);

  const tokenInputRef = useRef<HTMLInputElement | null>(null);
  const advancedRef = useRef<HTMLDivElement | null>(null);
  const buildBannerRef = useRef<HTMLDivElement | null>(null);
  const historyRef = useRef<HTMLDivElement | null>(null);
  const githubAutoVerifiedRef = useRef<boolean>(false);
  const pollingInFlightRef = useRef<boolean>(false);
  const verifySeqRef = useRef<number>(0);
  const tokenDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const runProgressHighWaterRef = useRef<Record<string, number>>({});
  const nativeUpgradeInFlightRef = useRef<boolean>(false);

  const autoSyncedVersionRef = useRef<string>("");
  const [liveAppVersion, setLiveAppVersion] = useState<string>(() => getEffectiveAppVersion());
  const [autoUpdateState, setAutoUpdateState] = useState<AutoUpdateRuntimeState>(() =>
    getAutoUpdateState()
  );

  useEffect(() => {
    const unsubVer = subscribeToAppVersionChange((ver) => setLiveAppVersion(ver));
    const unsubAuto = subscribeAutoUpdateState((st) => {
      setAutoUpdateState(st);
      if (st.lastResult) {
        setGithubUpdateResult((prev) => prev || st.lastResult);
      }
      if (st.preparedVersion && st.preparedBuildId) {
        setInstalledOta((prev) =>
          prev && prev.buildId === st.preparedBuildId
            ? prev
            : prev || {
                buildId: st.preparedBuildId!,
                appVersion: st.preparedVersion!,
                publishedAt: st.lastCheckAt || new Date().toISOString(),
                installedAt: new Date().toISOString(),
                filesCount: 0,
                platform: runtimePlatform,
              }
        );
        setIsOtaActive(true);
      }
    });
    return () => {
      unsubVer();
      unsubAuto();
    };
  }, [runtimePlatform]);

  const effectiveCurrentVersion = [
    installedOta?.appVersion,
    versionSnapshot?.version,
    nativeSystemVersion,
    liveAppVersion,
    getEffectiveAppVersion(),
  ]
    .map((v) => extractSemverFromTag(v))
    .filter((v) => Boolean(v && /^\d+\.\d+\.\d+$/.test(v)))
    .reduce<string>(
      (best, cur) => (!best || compareSemver(cur, best) > 0 ? cur : best),
      APP_BUNDLE_VERSION
    );

  const highestKnownVersion = useMemo(() => {
    const releaseAssetTags = (cloudStatus?.releaseAssets || []).map((a) =>
      extractSemverFromTag(a.tagName || a.name)
    );
    const candidates = [
      versionSnapshot?.version,
      installedOta?.appVersion,
      githubUpdateResult?.remoteMeta?.appVersion,
      githubUpdateResult?.latestVersion,
      extractSemverFromTag(githubUpdateResult?.tagName),
      ...releaseAssetTags,
      nativeSystemVersion,
      effectiveCurrentVersion,
    ]
      .map((v) => extractSemverFromTag(v))
      .filter((v) => Boolean(v && /^\d+\.\d+\.\d+$/.test(v)));
    return candidates.reduce<string>(
      (best, cur) => (!best || compareSemver(cur, best) > 0 ? cur : best),
      effectiveCurrentVersion
    );
  }, [
    versionSnapshot?.version,
    installedOta?.appVersion,
    githubUpdateResult?.remoteMeta?.appVersion,
    githubUpdateResult?.latestVersion,
    githubUpdateResult?.tagName,
    cloudStatus?.releaseAssets,
    nativeSystemVersion,
    effectiveCurrentVersion,
  ]);

  const isLocalSourceBehind = Boolean(
    versionSnapshot?.version &&
      highestKnownVersion &&
      compareSemver(highestKnownVersion, versionSnapshot.version) > 0
  );

  const hasCloudCredentials = Boolean(
    cloudToken.trim() || envInfo?.hasServerCloudToken || serverVaultConfigured
  );
  const effectiveRepoSlug =
    formData.githubRepoSlug?.trim() ||
    cloudVerified?.repoSlug ||
    envInfo?.serverDefaultRepoSlug ||
    "";
  const hasCloudRepo = Boolean(hasCloudCredentials && effectiveRepoSlug);
  const isGithubAccountFlagged = Boolean(cloudStatus?.accountFlagged || cloudVerified?.accountFlagged);
  const githubFlagReason =
    cloudStatus?.accountFlaggedReason ||
    cloudVerified?.accountFlaggedReason ||
    "حساب GitHub المرتبط مقيّد حالياً من إدارة GitHub (صفحة الحساب العامة تعطي 404 وحد الطلبات 60/ساعة)، وهو ما يمنع تشغيل خوادم Actions ويترك Releases فارغة.";

  // Auto-open GitHub Connection Setup inside AI Studio if no token is configured OR the account is flagged
  useEffect(() => {
    if (!showBuildTools || !tokenVaultLoaded) return;
    if (!envLoading && (!hasCloudCredentials || isGithubAccountFlagged)) {
      setShowAdvanced(true);
    }
  }, [showBuildTools, tokenVaultLoaded, envLoading, hasCloudCredentials, isGithubAccountFlagged]);

  const loadEnvironmentAndStatus = useCallback(async () => {
    setEnvLoading(true);
    try {
      const status = await getActiveOtaStatus();
      setRuntimePlatform(status.platform);
      setIsOtaActive(status.isOtaActive);
      setInstalledOta(status.installedOta);
      setNativeSystemVersion(status.nativeSystemVersion || APP_BUNDLE_VERSION);
      setNativeBuildCode(status.nativeBuildCode || "");

      if (showBuildTools) {
        const [env, verSnap] = await Promise.all([
          fetchBuildEnvironment(),
          fetchMultiPlatformVersions(),
        ]);
        setEnvInfo(env);
        setVersionSnapshot(verSnap || env?.versionSnapshot || null);
      } else {
        setEnvInfo(null);
      }
    } finally {
      setEnvLoading(false);
    }
  }, [showBuildTools]);

  useEffect(() => {
    void loadEnvironmentAndStatus();
  }, [loadEnvironmentAndStatus]);

  // Continuously re-sync local multi-platform manifests inside AI Studio whenever a higher real/published version is detected
  useEffect(() => {
    if (
      !showBuildTools ||
      !envInfo ||
      !versionSnapshot?.version ||
      !highestKnownVersion ||
      bumpingVersion ||
      runningTarget ||
      cloudTriggeringTarget
    ) {
      return;
    }
    if (compareSemver(highestKnownVersion, versionSnapshot.version) <= 0) {
      return;
    }
    if (autoSyncedVersionRef.current === highestKnownVersion) {
      return;
    }
    autoSyncedVersionRef.current = highestKnownVersion;
    void syncAllPlatformVersionsApi(highestKnownVersion, { manifestOnly: true })
      .then((nextSnap) => {
        setVersionSnapshot(nextSnap);
        setLiveAppVersion(nextSnap.version);
      })
      .catch(() => {
        autoSyncedVersionRef.current = "";
      });
  }, [
    showBuildTools,
    envInfo,
    versionSnapshot?.version,
    highestKnownVersion,
    bumpingVersion,
    runningTarget,
    cloudTriggeringTarget,
  ]);

  // Refresh live version snapshot whenever user returns to this tab/window inside AI Studio
  useEffect(() => {
    if (!showBuildTools) return;
    const refreshVersionLive = () => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
      void fetchMultiPlatformVersions().then((snap) => {
        if (snap) setVersionSnapshot(snap);
      });
    };
    window.addEventListener("focus", refreshVersionLive);
    document.addEventListener("visibilitychange", refreshVersionLive);
    return () => {
      window.removeEventListener("focus", refreshVersionLive);
      document.removeEventListener("visibilitychange", refreshVersionLive);
    };
  }, [showBuildTools]);

  const updatePreference = useCallback(
    (patch: Partial<AppSettings>) => {
      setFormData((prev) => ({ ...prev, ...patch }));
      onLiveSettingsChange?.(patch);
    },
    [setFormData, onLiveSettingsChange]
  );

  // Load encrypted token from IndexedDB vault (and migrate legacy plaintext field if present)
  useEffect(() => {
    let cancelled = false;
    const initVault = async () => {
      if (!showBuildTools) {
        if (formData.githubWorkflowToken?.trim()) {
          updatePreference({ githubWorkflowToken: "" });
        }
        if (!cancelled) {
          setCloudToken("");
          setTokenVaultLoaded(true);
        }
        return;
      }

      const [decrypted, serverStatus] = await Promise.all([
        loadDecryptedClientToken(),
        fetchServerTokenVaultStatus(),
      ]);
      if (cancelled) return;

      if (serverStatus) {
        setServerVaultConfigured(Boolean(serverStatus.configured));
        setServerVaultMasked(serverStatus.masked || "");
        if (serverStatus.repoSlug && !formData.githubRepoSlug?.trim()) {
          updatePreference({ githubRepoSlug: serverStatus.repoSlug });
        }
      }

      const legacyToken = formData.githubWorkflowToken?.trim() || "";
      if (decrypted) {
        setCloudToken(decrypted);
        setTokenEncryptedStatus("saved");
        if (legacyToken) {
          updatePreference({ githubWorkflowToken: "" });
        }
        if (isValidGithubToken(decrypted) && !serverStatus?.configured) {
          const synced = await syncTokenToServerVault(
            decrypted,
            formData.githubRepoSlug?.trim() || serverStatus?.repoSlug || ""
          );
          if (!cancelled && synced.ok) {
            setServerVaultConfigured(true);
            setServerVaultMasked(synced.masked || "");
          }
        }
      } else if (legacyToken) {
        setCloudToken(legacyToken);
        setTokenEncryptedStatus("saving");
        const envEnc = await saveEncryptedClientToken(legacyToken);
        updatePreference({ githubWorkflowToken: "" });
        if (isValidGithubToken(legacyToken)) {
          const synced = await syncTokenToServerVault(
            legacyToken,
            formData.githubRepoSlug?.trim() || ""
          );
          if (!cancelled && synced.ok) {
            setServerVaultConfigured(true);
            setServerVaultMasked(synced.masked || "");
          }
        }
        if (!cancelled) {
          setTokenEncryptedStatus(envEnc ? "saved" : "error");
        }
      }

      if (!cancelled) {
        setTokenVaultLoaded(true);
      }
    };

    void initVault();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showBuildTools]);

  const refreshCloudBuildStatus = useCallback(
    async (silent = false) => {
      if (!showBuildTools) return;
      const token = cloudToken.trim();
      const repoSlug = effectiveRepoSlug;
      if ((!token && !envInfo?.hasServerCloudToken && !serverVaultConfigured) || !repoSlug) return;
      if (silent && pollingInFlightRef.current) return;
      pollingInFlightRef.current = true;
      if (!silent) setCloudStatusLoading(true);
      try {
        const res = await fetchCloudBuildStatus({ token, repoSlug });
        setCloudStatus(res);
        setLastCloudSyncAt(new Date().toISOString());
        // Prune high-water progress cache for finished runs so future retries start fresh
        const activeIds = new Set(
          (res.runs || []).filter((r) => isRunActiveState(r)).map((r) => r.id)
        );
        for (const key of Object.keys(runProgressHighWaterRef.current)) {
          const runNum = Number(key.split(":")[0]);
          if (!activeIds.has(runNum)) {
            delete runProgressHighWaterRef.current[key];
          }
        }
      } catch (err: any) {
        if (!silent) {
          setBuildBanner({
            ok: false,
            text: err?.message || "تعذر قراءة حالة البناء السحابي من GitHub.",
          });
        }
      } finally {
        pollingInFlightRef.current = false;
        if (!silent) setCloudStatusLoading(false);
      }
    },
    [showBuildTools, cloudToken, effectiveRepoSlug, envInfo?.hasServerCloudToken, serverVaultConfigured]
  );

  useEffect(() => {
    if (showBuildTools && hasCloudRepo) {
      void refreshCloudBuildStatus(true);
    }
  }, [showBuildTools, hasCloudRepo, refreshCloudBuildStatus]);

  useEffect(() => {
    return () => {
      if (tokenDebounceRef.current) {
        clearTimeout(tokenDebounceRef.current);
      }
    };
  }, []);

  // Auto-verify credentials inside AI Studio, or run a clean public update check outside AI Studio
  useEffect(() => {
    if (envLoading || !tokenVaultLoaded || githubAutoVerifiedRef.current) return;

    if (!showBuildTools) {
      githubAutoVerifiedRef.current = true;
      if (formData.autoCheckUpdates === false) return;
      const publicRepo = formData.githubRepoSlug?.trim() || DEFAULT_PUBLIC_GITHUB_REPO_SLUG;
      setPublicInstallersLoading(true);
      void checkGithubForAppUpdate({ repoSlug: publicRepo })
        .then((ghRes) => {
          if (ghRes) {
            setGithubUpdateResult(ghRes);
            emitOtaAvailabilityChange(Boolean(ghRes.hasUpdate));
            emitAutoUpdateState({
              lastResult: ghRes,
              lastCheckAt: new Date().toISOString(),
              lastError: null,
            });
          }
        })
        .catch(() => {})
        .finally(() => {
          setPublicInstallersLoading(false);
        });
      return;
    }

    const personalToken = cloudToken.trim();
    if (!personalToken && !envInfo?.hasServerCloudToken && !serverVaultConfigured) return;
    githubAutoVerifiedRef.current = true;
    const candidateRepo = formData.githubRepoSlug?.trim() || envInfo?.serverDefaultRepoSlug || "";
    void verifyCloudBuildCredentials({
      token: personalToken,
      repoSlug: candidateRepo,
    })
      .then((verified) => {
        setCloudVerified(verified);
        if (verified.repoSlug && !verified.accountFlagged && !formData.githubRepoSlug?.trim()) {
          updatePreference({ githubRepoSlug: verified.repoSlug });
        }
        if (formData.autoCheckUpdates === false) {
          return null;
        }
        return checkGithubForAppUpdate({
          token: personalToken,
          repoSlug: verified.repoSlug,
        }).catch(() => null);
      })
      .then((ghRes) => {
        if (ghRes) {
          setGithubUpdateResult(ghRes);
          emitOtaAvailabilityChange(Boolean(ghRes.hasUpdate));
          emitAutoUpdateState({
            lastResult: ghRes,
            lastCheckAt: new Date().toISOString(),
            lastError: null,
          });
        }
      })
      .catch(() => {});
  }, [
    showBuildTools,
    envLoading,
    tokenVaultLoaded,
    envInfo?.hasServerCloudToken,
    envInfo?.serverDefaultRepoSlug,
    serverVaultConfigured,
    cloudToken,
    formData.githubRepoSlug,
    formData.autoCheckUpdates,
    updatePreference,
  ]);

  const activeCloudRunsCount = useMemo(
    () => (cloudStatus?.runs || []).filter((r) => isRunActiveState(r)).length,
    [cloudStatus]
  );
  const hasActiveCloudRun = activeCloudRunsCount > 0;
  const hasQueuedCloudRun = useMemo(
    () =>
      Boolean(
        cloudStatus?.runs?.some((r) => r.status === "queued" || r.status === "waiting")
      ),
    [cloudStatus]
  );

  // Adaptive polling while any build is queued/running (faster when queued)
  useEffect(() => {
    if (!showBuildTools || !hasActiveCloudRun || !hasCloudRepo) return;
    const intervalMs = hasQueuedCloudRun ? 7000 : 11000;
    const interval = setInterval(() => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
      void refreshCloudBuildStatus(true);
    }, intervalMs);
    return () => clearInterval(interval);
  }, [showBuildTools, hasActiveCloudRun, hasQueuedCloudRun, hasCloudRepo, refreshCloudBuildStatus]);

  // Live 1-second timer tick only when at least one build is running
  useEffect(() => {
    if (!showBuildTools || !hasActiveCloudRun) return;
    const timer = setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => clearInterval(timer);
  }, [showBuildTools, hasActiveCloudRun]);

  // Refresh immediately when user returns to the app from GitHub browser tab
  useEffect(() => {
    if (!showBuildTools || !hasCloudRepo) return;
    const onVisible = () => {
      if (typeof document !== "undefined" && document.visibilityState === "visible") {
        void refreshCloudBuildStatus(true);
      }
    };
    window.addEventListener("focus", onVisible);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener("focus", onVisible);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [showBuildTools, hasCloudRepo, refreshCloudBuildStatus]);

  const latestArtifactByPlatform = useMemo(() => {
    const map: Partial<Record<CloudBuildArtifactInfo["platformKind"], CloudBuildArtifactInfo>> = {};
    for (const art of cloudStatus?.artifacts || []) {
      if (!map[art.platformKind]) {
        map[art.platformKind] = art;
      }
    }
    return map;
  }, [cloudStatus]);

  const latestReleaseAssetByPlatform = useMemo(() => {
    const map: Partial<Record<CloudReleaseAssetInfo["platformKind"], CloudReleaseAssetInfo>> = {};
    for (const asset of cloudStatus?.releaseAssets || []) {
      if (!map[asset.platformKind]) {
        map[asset.platformKind] = asset;
      }
    }
    return map;
  }, [cloudStatus]);

  const readyDirectInstallers = useMemo(
    () =>
      [
        {
          id: "android" as const,
          label: "أندرويد (APK)",
          runtimeMatch: "android" as RuntimePlatformKind,
          asset: githubUpdateResult?.apkAsset || null,
          actionLabel: runtimePlatform === "android" ? "تنزيل وتثبيت" : "تنزيل",
        },
        {
          id: "windows" as const,
          label: "ويندوز / كمبيوتر (EXE)",
          runtimeMatch: "electron" as RuntimePlatformKind,
          asset: githubUpdateResult?.exeAsset || null,
          actionLabel: runtimePlatform === "electron" ? "تنزيل وتشغيل" : "تنزيل",
        },
        {
          id: "ios" as const,
          label: "آيفون (IPA)",
          runtimeMatch: "ios" as RuntimePlatformKind,
          asset: githubUpdateResult?.ipaAsset || null,
          actionLabel: "تنزيل",
        },
      ],
    [
      githubUpdateResult?.apkAsset,
      githubUpdateResult?.exeAsset,
      githubUpdateResult?.ipaAsset,
      runtimePlatform,
    ]
  );

  const publicReleasesUrl =
    githubUpdateResult?.releasesUrl ||
    `https://github.com/${githubUpdateResult?.repoSlug || formData.githubRepoSlug?.trim() || DEFAULT_PUBLIC_GITHUB_REPO_SLUG}/releases`;

  const activeRunByPlatform = useMemo(() => {
    const map: Partial<Record<"android" | "windows" | "ios", CloudBuildRunInfo>> = {};
    for (const run of cloudStatus?.runs || []) {
      if (!isRunActiveState(run)) continue;
      for (const plat of ["android", "windows", "ios"] as const) {
        if (!map[plat] && matchRunPlatform(run, plat)) {
          const outcome = getPlatformOutcomeFromRun(run, plat);
          if (outcome.isActive) {
            map[plat] = run;
          }
        }
      }
    }
    return map;
  }, [cloudStatus]);

  const latestRunByPlatform = useMemo(() => {
    const map: Partial<Record<"android" | "windows" | "ios", CloudBuildRunInfo>> = {};
    for (const run of cloudStatus?.runs || []) {
      for (const plat of ["android", "windows", "ios"] as const) {
        if (!map[plat] && matchRunPlatform(run, plat)) {
          map[plat] = run;
        }
      }
    }
    return map;
  }, [cloudStatus]);

  const runFilterCounts = useMemo(() => {
    const runs = cloudStatus?.runs || [];
    return {
      all: runs.length,
      active: runs.filter((r) => isRunActiveState(r)).length,
      failed: runs.filter((r) => isRunFailedState(r)).length,
      success: runs.filter((r) => isRunSuccessState(r)).length,
    };
  }, [cloudStatus]);

  const filteredRuns = useMemo(() => {
    const runs = cloudStatus?.runs || [];
    if (runFilter === "active") return runs.filter((r) => isRunActiveState(r));
    if (runFilter === "failed") return runs.filter((r) => isRunFailedState(r));
    if (runFilter === "success") return runs.filter((r) => isRunSuccessState(r));
    return runs;
  }, [cloudStatus, runFilter]);

  // Monotonic cloud run progress (per-platform aware so build-all cards show accurate iOS/Android/Windows progress)
  const computeCloudRunProgress = (
    run: CloudBuildRunInfo,
    platform?: "android" | "windows" | "ios"
  ) => {
    const job = platform ? getRunPlatformJob(run, platform) : undefined;
    const effectiveStatus = job?.status || run.status;
    const effectiveConclusion = job ? job.conclusion : run.conclusion;

    // Never fall back to run.steps when a platform job exists (prevents Android/Windows steps from inflating queued iOS to 96%)
    const rawSteps = job
      ? job.steps || []
      : run.jobs && run.jobs.length > 0
        ? []
        : run.steps || [];

    const steps = rawSteps.filter((s) => Boolean(s?.name));
    const totalSteps = steps.length;
    const completedSteps = steps.filter((s) => s.status === "completed").length;
    const inProgressStep = steps.find((s) => s.status === "in_progress");

    const buildJobs =
      !platform && run.jobs && run.jobs.length > 0
        ? (() => {
            const nonPublish = run.jobs!.filter((j) => j.platformKind !== "publish");
            return nonPublish.length > 0 ? nonPublish : run.jobs!;
          })()
        : [];

    const activeMultiJob =
      buildJobs.find((j) => j.status === "in_progress") ||
      buildJobs.find((j) => j.status === "queued" || j.status === "waiting");
    const activeJobSteps = (activeMultiJob?.steps || []).filter((s) => Boolean(s?.name));
    const activeJobStep = activeJobSteps.find((s) => s.status === "in_progress");

    const startedIso =
      job?.startedAt ||
      activeMultiJob?.startedAt ||
      run.createdAt ||
      run.updatedAt ||
      "";
    const createdMs = Date.parse(startedIso);
    const elapsedSec = !Number.isNaN(createdMs)
      ? Math.max(0, Math.floor((nowMs - createdMs) / 1000))
      : 0;

    let rawPercent: number;
    if (effectiveStatus === "completed") {
      rawPercent = 100;
    } else if (effectiveStatus === "queued" || effectiveStatus === "waiting") {
      rawPercent = Math.min(18, 8 + Math.floor(elapsedSec / 6));
    } else if (buildJobs.length > 0) {
      const sumJobPct = buildJobs.reduce((acc, j) => {
        if (j.status === "completed") return acc + 100;
        if (j.status === "queued" || j.status === "waiting") return acc + 10;
        const jSteps = (j.steps || []).filter((s) => Boolean(s?.name));
        if (jSteps.length > 0) {
          const jDone = jSteps.filter((s) => s.status === "completed").length;
          const jRunning = jSteps.some((s) => s.status === "in_progress");
          return acc + Math.min(95, Math.max(15, Math.round(((jDone + (jRunning ? 0.5 : 0.15)) / jSteps.length) * 100)));
        }
        return acc + 22;
      }, 0);
      rawPercent = Math.min(96, Math.max(10, Math.round(sumJobPct / buildJobs.length)));
    } else if (totalSteps > 0) {
      const ratio = (completedSteps + (inProgressStep ? 0.5 : 0.15)) / totalSteps;
      rawPercent = Math.min(96, Math.max(12, Math.round(ratio * 100)));
    } else {
      rawPercent = Math.min(34, 18 + Math.floor(elapsedSec / 8));
    }

    const hwKey = `${run.id}:${platform || "all"}`;
    const isQueuedState = effectiveStatus === "queued" || effectiveStatus === "waiting";
    const prevBest = isQueuedState ? 0 : runProgressHighWaterRef.current[hwKey] || 0;
    const percent =
      effectiveStatus === "completed" ? 100 : Math.max(prevBest, rawPercent);
    if (effectiveStatus !== "completed" && !isQueuedState) {
      runProgressHighWaterRef.current[hwKey] = percent;
    }

    const displayStep = inProgressStep || activeJobStep;
    const displayStepsTotal = totalSteps > 0 ? totalSteps : activeJobSteps.length;
    const displayStepsCompleted =
      totalSteps > 0
        ? completedSteps
        : activeJobSteps.filter((s) => s.status === "completed").length;
    const stepIndexLabel =
      displayStepsTotal > 0 && displayStep
        ? ` (${formatDigits(Math.min(displayStepsCompleted + 1, displayStepsTotal), digitStyle)}/${formatDigits(displayStepsTotal, digitStyle)})`
        : "";
    const activeMultiLabelPrefix =
      !platform && activeMultiJob ? `${formatJobPlatformShortLabel(activeMultiJob)} · ` : "";

    const stepLabel = displayStep?.name
      ? `${activeMultiLabelPrefix}الخطوة${stepIndexLabel}: ${displayStep.name}`
      : isQueuedState || (activeMultiJob && (activeMultiJob.status === "queued" || activeMultiJob.status === "waiting"))
        ? platform === "ios" || activeMultiJob?.platformKind === "ios"
          ? `${activeMultiLabelPrefix}في طابور خادم macOS (بانتظار بدء المعالج)...`
          : `${activeMultiLabelPrefix}في طابور خادم البناء (بانتظار بدء المعالج)...`
        : effectiveStatus === "completed"
          ? effectiveConclusion === "success"
            ? "اكتمل البناء بنجاح"
            : effectiveConclusion === "cancelled"
              ? "تم إيقاف البناء"
              : "تعذر إكمال البناء"
          : `${activeMultiLabelPrefix}جاري تهيئة بيئة البناء وتثبيت الحزم...`;

    const elapsedLabel = formatElapsedShort(startedIso, nowMs, digitStyle);
    return {
      percent,
      completedSteps: displayStepsCompleted,
      totalSteps: displayStepsTotal,
      stepLabel,
      elapsedLabel,
      isQueued: isQueuedState || Boolean(activeMultiJob && (activeMultiJob.status === "queued" || activeMultiJob.status === "waiting")),
      elapsedSec,
    };
  };

  const scrollElementIntoView = (el: HTMLElement | null) => {
    if (!el) return;
    try {
      el.scrollIntoView({ behavior: "smooth", block: "center" });
    } catch {}
  };

  const promptConfigureCloudToken = () => {
    setShowAdvanced(true);
    setBuildBanner({
      ok: false,
      text: "للتحويل والتحديث عبر GitHub بدون حاسوب، أدخل رمز GitHub في قسم الإعدادات أدناه.",
    });
    setTimeout(() => {
      scrollElementIntoView(advancedRef.current || buildBannerRef.current);
      tokenInputRef.current?.focus();
    }, 120);
  };

  // GitHub-Only Update Check
  const handleCheckGithubUpdates = async () => {
    if (showBuildTools && !hasCloudCredentials && !effectiveRepoSlug) {
      promptConfigureCloudToken();
      return;
    }

    setCheckingUpdates(true);
    setUpdateCheckError("");
    setInstallerBanner(null);
    emitAutoUpdateState({ checking: true, lastError: null });
    try {
      const token = showBuildTools ? cloudToken.trim() : "";
      const [ghRes] = await Promise.all([
        checkGithubForAppUpdate({
          token,
          repoSlug: effectiveRepoSlug,
        }),
        showBuildTools && effectiveRepoSlug
          ? fetchCloudBuildStatus({ token, repoSlug: effectiveRepoSlug })
              .then((st) => setCloudStatus(st))
              .catch(() => null)
          : Promise.resolve(null),
      ]);

      const checkedAt = new Date().toISOString();
      setGithubUpdateResult(ghRes);
      emitOtaAvailabilityChange(Boolean(ghRes.hasUpdate));
      emitAutoUpdateState({
        checking: false,
        lastCheckAt: checkedAt,
        lastResult: ghRes,
        lastError: null,
      });
      if (ghRes.repoSlug && ghRes.repoSlug !== formData.githubRepoSlug) {
        updatePreference({ githubRepoSlug: ghRes.repoSlug });
      }
      updatePreference({ lastUpdateCheckAt: checkedAt });

      const hasPendingNative = Boolean(getPendingNativeAutoUpgradeKey());
      if (
        (formData.autoInstallCloudUpdates || hasPendingNative) &&
        !ghRes.hasUpdate &&
        ghRes.hasNativeSystemUpgrade &&
        ghRes.nativeInstallerAsset &&
        (runtimePlatform === "android" || runtimePlatform === "electron")
      ) {
        const upgradeVer = ghRes.nativeUpgradeVersion || ghRes.latestVersion || "";
        const upgradeKey = `${ghRes.nativeInstallerAsset.id}:${upgradeVer}`;
        if (hasPendingNative || getAutoNativeUpgradeAttemptedKey() !== upgradeKey) {
          void handleInstallNativeSystemUpgrade(ghRes.nativeInstallerAsset, upgradeVer, {
            isAuto: true,
          });
        }
      }
    } catch (err: any) {
      const msg = err?.message || "تعذر فحص التحديثات من GitHub.";
      setUpdateCheckError(msg);
      emitAutoUpdateState({ checking: false, lastError: msg });
    } finally {
      setCheckingUpdates(false);
    }
  };

  const executeInstallGithubUpdate = async (repoSlug: string) => {
    setInstallingGithubUpdate(true);
    setUpdateCheckError("");
    setProgressPct(8);
    setProgressText("جاري تنزيل التحديث المباشر من GitHub...");
    try {
      const result = await downloadAndInstallGithubUpdate({
        token: showBuildTools ? cloudToken.trim() : "",
        repoSlug,
        releaseAsset: githubUpdateResult?.otaReleaseAsset,
        artifact: githubUpdateResult?.otaArtifact,
        remoteMeta: githubUpdateResult?.remoteMeta,
        onProgress: (pct, msg) => {
          setProgressPct(pct);
          setProgressText(msg);
        },
      });
      setInstalledOta(result.record);
      setIsOtaActive(true);
      emitOtaAvailabilityChange(false);
      updatePreference({
        installedOtaBuildId: result.record.buildId,
        installedOtaVersion: result.record.appVersion,
        lastUpdateCheckAt: new Date().toISOString(),
      });
      await loadEnvironmentAndStatus();
      setGithubUpdateResult((prev) =>
        prev
          ? {
              ...prev,
              hasUpdate: false,
              reason: "up_to_date",
              installedOta: result.record,
              message: `تطبيقك محدّث بالكامل بأحدث إصدار منشور على GitHub (${prev.tagName || `v${result.record.appVersion}`}).`,
            }
          : prev
      );

      const shouldChainNativeUpgrade = Boolean(
        githubUpdateResult?.hasNativeSystemUpgrade &&
          githubUpdateResult.nativeInstallerAsset &&
          (runtimePlatform === "android" || runtimePlatform === "electron")
      );
      if (shouldChainNativeUpgrade && githubUpdateResult?.nativeInstallerAsset) {
        const nextUpgradeVer =
          githubUpdateResult.nativeUpgradeVersion || githubUpdateResult.latestVersion || "";
        clearAutoNativeUpgradeAttemptedKey();
        setPendingNativeAutoUpgradeKey(
          `${githubUpdateResult.nativeInstallerAsset.id}:${nextUpgradeVer}`
        );
      }

      if (formData.autoInstallCloudUpdates) {
        setProgressPct(100);
        setProgressText(`تم تثبيت v${result.record.appVersion} — جاري إعادة التشغيل تلقائياً...`);
        await new Promise((resolve) => setTimeout(resolve, 900));
        await reloadAppIntoNewVersion();
        return;
      }

      showDialog({
        title: "تم التحديث من GitHub بنجاح",
        message: `تم تثبيت الإصدار v${result.record.appVersion} من GitHub (${formatDigits(result.record.filesCount || 0, digitStyle)} ملف). سيتم إعادة تشغيل التطبيق الآن لتفعيل النسخة المحدثة${
          shouldChainNativeUpgrade
            ? runtimePlatform === "android"
              ? " وتشغيل ترقية نسخة النظام (APK) تلقائياً."
              : " وتشغيل ترقية برنامج ويندوز (EXE) تلقائياً."
            : "."
        }`,
        variant: "success",
        confirmText: "إعادة التشغيل الآن",
        cancelText: "لاحقاً",
        onConfirm: async () => {
          hideDialog();
          await reloadAppIntoNewVersion();
        },
      });
    } catch (err: any) {
      setUpdateCheckError(err?.message || "تعذر تنزيل أو تثبيت التحديث من GitHub.");
    } finally {
      setInstallingGithubUpdate(false);
      setProgressPct(0);
      setProgressText("");
    }
  };

  const handleInstallGithubUpdate = async () => {
    const repoSlug = githubUpdateResult?.repoSlug || effectiveRepoSlug;
    if (!repoSlug) {
      promptConfigureCloudToken();
      return;
    }

    if (!githubUpdateResult?.hasUpdate) {
      return;
    }

    await executeInstallGithubUpdate(repoSlug);
  };

  const handleInstallNativeSystemUpgrade = async (
    asset: CloudReleaseAssetInfo,
    targetVer?: string,
    opts?: { isAuto?: boolean }
  ) => {
    if (nativeUpgradeInFlightRef.current) return;
    const token = showBuildTools ? cloudToken.trim() : "";
    const repoSlug = githubUpdateResult?.repoSlug || effectiveRepoSlug || cloudStatus?.repoSlug || "";
    if (!repoSlug && !asset.browserDownloadUrl) return;

    const upgradeKey = `${asset.id}:${targetVer || ""}`;
    nativeUpgradeInFlightRef.current = true;
    clearPendingNativeAutoUpgradeKey();
    setAutoNativeUpgradeAttemptedKey(upgradeKey);
    setInstallingNativeUpgrade(true);
    setUpdateCheckError("");
    if (opts?.isAuto) {
      emitAutoUpdateState({
        installing: true,
        progressPct: 35,
        progressText:
          runtimePlatform === "android"
            ? `جاري تنزيل ترقية النظام (APK v${targetVer || ""}) وتشغيل المثبّت تلقائياً...`
            : `جاري تنزيل ترقية ويندوز (EXE v${targetVer || ""}) وتشغيل المثبّت تلقائياً...`,
        lastError: null,
      });
    }
    try {
      const res = await downloadCloudReleaseAsset({
        token,
        repoSlug,
        assetId: asset.id,
        fallbackFilename: asset.name,
        apiUrl: asset.apiUrl,
        browserDownloadUrl: asset.browserDownloadUrl,
      });
      if (res.needsInstallPermission) {
        const permMsg =
          "يرجى تفعيل خيار «السماح بتثبيت التطبيقات من هذا المصدر» في شاشة الإعدادات التي فُتحت الآن، ثم اضغط زر تحديث نسخة النظام مرة أخرى لإتمام التثبيت.";
        setUpdateCheckError(permMsg);
        emitAutoUpdateState({
          installing: false,
          progressPct: 0,
          progressText: "",
          lastError: permMsg,
        });
      } else if (res.launchedInstaller) {
        const okMsg =
          runtimePlatform === "android"
            ? `تم تنزيل (${res.filename}) وفتح مثبّت نظام أندرويد لترقية إصدار الهاتف إلى v${formatDigits(targetVer || "", digitStyle)}. وافق على التحديث من نافذة النظام لإتمام الترقية.`
            : `تم تنزيل (${res.filename}) وتشغيل مثبّت النظام لترقية البرنامج إلى v${formatDigits(targetVer || "", digitStyle)}.`;
        setBuildBanner({ ok: true, text: okMsg });
        emitAutoUpdateState({
          installing: false,
          progressPct: 100,
          progressText:
            runtimePlatform === "android"
              ? `تم فتح مثبّت أندرويد لترقية v${targetVer || ""}`
              : `تم تشغيل مثبّت ويندوز لترقية v${targetVer || ""}`,
          lastError: null,
        });
      } else {
        setBuildBanner({
          ok: true,
          text: `تم تنزيل (${res.filename}) بنجاح.`,
        });
        emitAutoUpdateState({
          installing: false,
          progressPct: 100,
          progressText: `تم تنزيل (${res.filename})`,
          lastError: null,
        });
      }
      await loadEnvironmentAndStatus();
    } catch (err: any) {
      if (opts?.isAuto) {
        clearAutoNativeUpgradeAttemptedKey();
      }
      const errMsg = err?.message || "تعذر تنزيل أو فتح حزمة ترقية النظام.";
      setUpdateCheckError(errMsg);
      if (opts?.isAuto) {
        emitAutoUpdateState({
          installing: false,
          progressPct: 0,
          progressText: "",
          lastError: errMsg,
        });
      }
    } finally {
      nativeUpgradeInFlightRef.current = false;
      setInstallingNativeUpgrade(false);
    }
  };

  const handleRevertFactory = () => {
    showDialog({
      title: "استعادة النسخة الأصلية المدمجة",
      message: "سيتم حذف ملفات التحديث المؤقتة والرجوع إلى النسخة المدمجة، مع الحفاظ على جميع بيانات العملاء والطلبات.",
      variant: "danger",
      confirmText: "استعادة وإعادة التشغيل",
      cancelText: "إلغاء",
      onConfirm: async () => {
        hideDialog();
        await revertToFactoryBuild();
        updatePreference({
          installedOtaBuildId: undefined,
          installedOtaVersion: undefined,
        });
        await reloadAppIntoNewVersion();
      },
    });
  };

  const handleCleanupCloudBuilds = (scope: CloudBuildCleanupScope) => {
    const token = cloudToken.trim();
    const repoSlug = effectiveRepoSlug || cloudStatus?.repoSlug || "";
    const title =
      scope === "artifacts"
        ? "تنظيف حزم البناء الاحتياطية"
        : scope === "android_runs"
          ? "تنظيف عمليات Build Android APK & OTA"
          : scope === "ios_runs"
            ? "تنظيف عمليات بناء الآيفون (iOS IPA)"
            : "تنظيف الكل والبدء من جديد";
    const message =
      scope === "artifacts"
        ? "سيتم حذف جميع حزم البناء الاحتياطية (Artifacts ZIP) من GitHub ومن التطبيق لتحرير المساحة وإزالة الملفات القديمة المتداخلة."
        : scope === "android_runs"
          ? "سيتم إيقاف وحذف جميع عمليات Build Android APK & OTA Package والوسوم المرتبطة بها (build-android-*) من GitHub ومن التطبيق."
          : scope === "ios_runs"
            ? "سيتم إيقاف وحذف جميع عمليات بناء الآيفون (Build iOS App Archive) والوسوم المرتبطة بها (build-ios-*) من GitHub ومن التطبيق."
            : "سيتم حذف جميع عمليات البناء (بما فيها Build Android APK & OTA Package و iOS IPA)، وجميع الملفات الجاهزة والإصدارات القديمة المتداخلة، وحزم البناء الاحتياطية (Artifacts ZIP) من GitHub ومن التطبيق للبدء من جديد بترقيم نظيف. لن تتأثر بيانات العملاء أو الطلبات أو كود المشروع أو مفتاح التوقيع.";

    showDialog({
      title,
      message,
      variant: "danger",
      confirmText: scope === "all" ? "تنظيف الكل والبدء من جديد" : "تأكيد التنظيف",
      cancelText: "إلغاء",
      onConfirm: async () => {
        hideDialog();
        setCleaningScope(scope);
        setBuildBanner(null);
        try {
          const result = await cleanupCloudBuildHistoryApi({
            token,
            repoSlug,
            scope,
          });

          if (scope === "all") {
            setCloudStatus((prev) =>
              prev ? { ...prev, runs: [], artifacts: [], releaseAssets: [] } : prev
            );
            setGithubUpdateResult(null);
            setUpdateCheckError("");
            setBuildLogs("");
            setShowBuildLogs(false);
            setDiagResultMap({});
            setDiagErrorMap({});
            setSelectedDiagJobIdMap({});
            setOpenDiagRunId(null);
            runProgressHighWaterRef.current = {};
            updatePreference({ lastUpdateCheckAt: undefined });
          } else if (scope === "artifacts") {
            setCloudStatus((prev) => (prev ? { ...prev, artifacts: [] } : prev));
          } else if (scope === "android_runs" || scope === "ios_runs") {
            const filterPlatform = scope === "ios_runs" ? "ios" : "android";
            const matchedRunIds = new Set(
              (cloudStatus?.runs || [])
                .filter((r) => {
                  const wf = `${r.workflowPath || ""} ${r.name || ""}`.toLowerCase();
                  if (wf.includes("build-all")) return false;
                  return filterPlatform === "ios"
                    ? wf.includes("ios") || wf.includes("ipa")
                    : wf.includes("android") || wf.includes("apk");
                })
                .map((r) => r.id)
            );
            setCloudStatus((prev) =>
              prev
                ? {
                    ...prev,
                    runs: prev.runs.filter((r) => !matchedRunIds.has(r.id)),
                  }
                : prev
            );
            if (openDiagRunId && matchedRunIds.has(openDiagRunId)) {
              setOpenDiagRunId(null);
            }
            setDiagResultMap((prev) => {
              const next = { ...prev };
              for (const id of matchedRunIds) delete next[id];
              return next;
            });
          }

          setBuildBanner({ ok: result.ok, text: result.message });
          await loadEnvironmentAndStatus();
          if (hasCloudRepo) {
            await refreshCloudBuildStatus(true);
          }
          setTimeout(() => scrollElementIntoView(buildBannerRef.current), 100);
        } catch (err: any) {
          setBuildBanner({
            ok: false,
            text: err?.message || "تعذر تنظيف عمليات البناء والملفات.",
          });
          setTimeout(() => scrollElementIntoView(buildBannerRef.current), 100);
        } finally {
          setCleaningScope(null);
        }
      },
    });
  };

  const handleRunBuild = async (target: BuildTargetId) => {
    setRunningTarget(target);
    setBuildBanner(null);
    const shouldBump =
      target === "web" || target === "android_apk" || target === "windows_exe";
    const targetName =
      target === "web"
        ? "نسخة الويب و PWA"
        : target === "android_apk"
          ? "تطبيق أندرويد APK"
          : target === "windows_exe"
            ? "برنامج ويندوز EXE"
            : "مشروع آيفون iOS";

    emitAppUpdateProgress({
      active: true,
      mode: "build",
      stage: shouldBump ? "bump_version" : "building",
      title: `جاري بناء ${targetName}`,
      message: `جاري تنفيذ بناء ${targetName}...`,
      percent: shouldBump ? 28 : 45,
      targetVersion: versionSnapshot?.version || effectiveCurrentVersion,
      stepIndex: shouldBump ? 1 : 2,
      totalSteps: 4,
      canMinimize: true,
    });

    try {
      const result: BuildRunResult = await runBackendBuild(target, {
        bumpVersion: shouldBump,
        bumpType: "patch",
      });
      setBuildLogs(result.logs || "");
      setBuildBanner({ ok: result.success, text: result.messageAr });
      if (result.versionSnapshot) setVersionSnapshot(result.versionSnapshot);
      emitAppUpdateProgress({
        active: true,
        mode: "build",
        stage: result.success ? "done" : "error",
        title: result.success ? `اكتمل بناء ${targetName}` : `تعذر بناء ${targetName}`,
        message: result.messageAr,
        percent: result.success ? 100 : 0,
        targetVersion: result.versionSnapshot?.version || effectiveCurrentVersion,
        stepIndex: result.success ? 4 : 2,
        totalSteps: 4,
      });
      if (result.success) {
        setTimeout(() => clearAppUpdateProgress(), 1800);
      }
      await loadEnvironmentAndStatus();
    } catch (err: any) {
      const msg = err?.message || "تعذر تشغيل البناء.";
      setBuildBanner({ ok: false, text: msg });
      emitAppUpdateProgress({
        active: true,
        mode: "build",
        stage: "error",
        title: `خطأ أثناء بناء ${targetName}`,
        message: msg,
        percent: 0,
        stepIndex: 2,
        totalSteps: 4,
      });
    } finally {
      setRunningTarget(null);
    }
  };

  const verifyTokenExplicitly = async (tokenValue: string, repoOverride?: string) => {
    const token = tokenValue.trim();
    if (!token && !envInfo?.hasServerCloudToken && !serverVaultConfigured) {
      setBuildBanner({
        ok: false,
        text: "يرجى لصق رمز GitHub Personal Token أولاً ثم الضغط على فحص وحفظ.",
      });
      tokenInputRef.current?.focus();
      return;
    }

    const seq = ++verifySeqRef.current;
    setVerifyingToken(true);
    setBuildBanner(null);
    try {
      const verified = await verifyCloudBuildCredentials({
        token,
        repoSlug: repoOverride !== undefined ? repoOverride : formData.githubRepoSlug || "",
      });
      if (seq !== verifySeqRef.current) return;
      setCloudVerified(verified);
      if (verified.repoSlug && verified.repoSlug !== formData.githubRepoSlug) {
        updatePreference({ githubRepoSlug: verified.repoSlug });
      }
      if (token) {
        setTokenEncryptedStatus("saving");
        const encOk = await saveEncryptedClientToken(token);
        const synced = isValidGithubToken(token)
          ? await syncTokenToServerVault(token, verified.repoSlug || formData.githubRepoSlug || "")
          : { ok: false };
        if (synced.ok) {
          setServerVaultConfigured(true);
          setServerVaultMasked(synced.masked || "");
          setEnvInfo((prev) =>
            prev
              ? {
                  ...prev,
                  hasServerCloudToken: true,
                  serverDefaultRepoSlug: verified.repoSlug || prev.serverDefaultRepoSlug,
                }
              : prev
          );
        }
        setTokenEncryptedStatus(encOk || synced.ok ? "saved" : "error");
      }
      setBuildBanner({
        ok: !verified.accountFlagged,
        text: verified.message,
      });
      if (verified.repoExists) {
        const [status, ghUpdate] = await Promise.all([
          fetchCloudBuildStatus({ token, repoSlug: verified.repoSlug }).catch(() => null),
          checkGithubForAppUpdate({ token, repoSlug: verified.repoSlug }).catch(() => null),
        ]);
        if (seq !== verifySeqRef.current) return;
        if (status) {
          setCloudStatus(status);
          setLastCloudSyncAt(new Date().toISOString());
        }
        if (ghUpdate) setGithubUpdateResult(ghUpdate);
      } else {
        setCloudStatus(null);
        setGithubUpdateResult(null);
      }
    } catch (err: any) {
      if (seq !== verifySeqRef.current) return;
      setCloudVerified(null);
      setBuildBanner({
        ok: false,
        text: err?.message || "تعذر التحقق من رمز GitHub.",
      });
    } finally {
      if (seq === verifySeqRef.current) {
        setVerifyingToken(false);
      }
    }
  };

  const handleVerifyAndSaveCloudToken = async () => {
    await verifyTokenExplicitly(cloudToken);
  };

  const handleTokenInputChange = (rawVal: string) => {
    const trimmed = rawVal.trim();
    verifySeqRef.current++;
    if (tokenDebounceRef.current) {
      clearTimeout(tokenDebounceRef.current);
      tokenDebounceRef.current = null;
    }
    setCloudToken(rawVal);
    setCloudVerified(null);
    setCloudStatus(null);
    setGithubUpdateResult(null);
    const currentSlug = formData.githubRepoSlug?.trim() || "";
    const shouldClearStaleSlug = Boolean(
      currentSlug &&
        (currentSlug === envInfo?.serverDefaultRepoSlug ||
          currentSlug === cloudVerified?.repoSlug)
    );
    // Never store plaintext token in formData / localStorage
    updatePreference({
      githubWorkflowToken: "",
      ...(shouldClearStaleSlug ? { githubRepoSlug: "" } : {}),
    });

    if (!trimmed) {
      setTokenEncryptedStatus("idle");
      setServerVaultConfigured(false);
      setServerVaultMasked("");
      void clearEncryptedClientToken();
      void clearTokenFromServerVault();
      return;
    }

    setTokenEncryptedStatus("saving");
    void saveEncryptedClientToken(trimmed).then((enc) => {
      if (!isValidGithubToken(trimmed)) {
        setTokenEncryptedStatus(enc ? "saved" : "error");
      }
    });

    if (isValidGithubToken(trimmed)) {
      const nextRepo = shouldClearStaleSlug ? "" : currentSlug;
      tokenDebounceRef.current = setTimeout(() => {
        void syncTokenToServerVault(trimmed, nextRepo).then((synced) => {
          if (synced.ok) {
            setServerVaultConfigured(true);
            setServerVaultMasked(synced.masked || "");
            setTokenEncryptedStatus("saved");
          }
        });
        void verifyTokenExplicitly(trimmed, nextRepo);
      }, 450);
    }
  };

  const handleFixAndEnableActions = async (makePublic = true) => {
    const token = cloudToken.trim();
    const repoSlug = effectiveRepoSlug;
    if (!token && !envInfo?.hasServerCloudToken && !serverVaultConfigured) {
      promptConfigureCloudToken();
      return;
    }
    if (!repoSlug) {
      setBuildBanner({ ok: false, text: "يرجى تحديد اسم المستودع أولاً." });
      return;
    }

    setIsFixingActions(true);
    setBuildBanner(null);
    try {
      const result = await enableCloudRepoActionsApi({
        token,
        repoSlug,
        makePublic,
        triggerBuild: true,
      });
      setBuildBanner({ ok: true, text: result.message });
      await refreshCloudBuildStatus(false);
    } catch (err: any) {
      setBuildBanner({ ok: false, text: err?.message || "تعذر تفعيل خوادم Actions." });
    } finally {
      setIsFixingActions(false);
    }
  };

  const handleToggleRepoVisibility = async (makePrivate: boolean) => {
    const token = cloudToken.trim();
    const repoSlug = effectiveRepoSlug;
    if (!token && !envInfo?.hasServerCloudToken && !serverVaultConfigured) {
      promptConfigureCloudToken();
      return;
    }
    if (!repoSlug) return;

    setIsTogglingVisibility(true);
    setBuildBanner(null);
    try {
      const res = await setCloudRepoVisibilityApi({
        token,
        repoSlug,
        isPrivate: makePrivate,
      });
      setBuildBanner({ ok: true, text: res.message });
      await refreshCloudBuildStatus(false);
    } catch (err: any) {
      setBuildBanner({ ok: false, text: err?.message || "تعذر تغيير خصوصية المستودع." });
    } finally {
      setIsTogglingVisibility(false);
    }
  };

  const handleCancelCloudRun = async (runId: number) => {
    const repoSlug = effectiveRepoSlug || cloudStatus?.repoSlug || "";
    if (!repoSlug) return;
    setCancellingRunId(runId);
    setBuildBanner(null);
    try {
      const res = await cancelCloudBuildRunApi({
        token: cloudToken.trim(),
        repoSlug,
        runId,
      });
      setBuildBanner({ ok: true, text: res.message });
      setTimeout(() => void refreshCloudBuildStatus(true), 1500);
    } catch (err: any) {
      setBuildBanner({ ok: false, text: err?.message || "تعذر إيقاف عملية البناء." });
    } finally {
      setCancellingRunId(null);
    }
  };

  const handleRetryCloudRun = async (run: CloudBuildRunInfo) => {
    const wf = `${run.workflowPath || ""} ${run.name || ""}`.toLowerCase();
    if (wf.includes("build-all")) {
      await handleCloudBuildTarget("all");
    } else if (wf.includes("android") || wf.includes("apk")) {
      await handleCloudBuildTarget("android");
    } else if (wf.includes("windows") || wf.includes("exe")) {
      await handleCloudBuildTarget("windows");
    } else if (wf.includes("ios") || wf.includes("ipa")) {
      await handleCloudBuildTarget("ios");
    } else {
      await handleCloudBuildTarget("all");
    }
  };

  const handleCloudBuildTarget = async (target: CloudBuildPlatformTarget) => {
    const token = cloudToken.trim();
    if (!token && !envInfo?.hasServerCloudToken && !serverVaultConfigured) {
      promptConfigureCloudToken();
      return;
    }

    setCloudTriggeringTarget(target);
    setBuildBanner(null);
    const shouldAutoBump = target !== "sync_only";
    emitAppUpdateProgress({
      active: true,
      mode: "build",
      stage: shouldAutoBump ? "bump_version" : "building",
      title: "إطلاق البناء السحابي",
      message: "جاري مزامنة الكود وتشغيل خادم البناء السحابي...",
      percent: 32,
      targetVersion: versionSnapshot?.version || effectiveCurrentVersion,
      stepIndex: 1,
      totalSteps: 4,
      canMinimize: true,
    });

    try {
      const res = await syncAndTriggerCloudBuild({
        token,
        repoSlug: effectiveRepoSlug,
        target,
        autoCreateRepo: true,
        bumpVersion: shouldAutoBump,
        bumpType: "patch",
      });

      if (res.repoSlug && res.repoSlug !== formData.githubRepoSlug) {
        updatePreference({ githubRepoSlug: res.repoSlug });
      }
      if (res.versionSnapshot) {
        setVersionSnapshot(res.versionSnapshot);
      }

      setBuildBanner({
        ok: true,
        text: `${res.message} — يمكنك متابعة التقدم المباشر أدناه حتى يظهر زر التنزيل.`,
      });
      emitAppUpdateProgress({
        active: true,
        mode: "build",
        stage: "building",
        title: res.versionSnapshot
          ? `تم إطلاق البناء السحابي (v${res.versionSnapshot.version})`
          : "تم إطلاق البناء السحابي",
        message: "انتقلت المهمة إلى خادم GitHub — تابع الخطوات المباشرة على بطاقة المنصة.",
        percent: 100,
        targetVersion: res.versionSnapshot?.version || effectiveCurrentVersion,
        stepIndex: 4,
        totalSteps: 4,
      });
      setTimeout(() => clearAppUpdateProgress(), 1600);
      setTimeout(() => scrollElementIntoView(buildBannerRef.current), 100);

      await loadEnvironmentAndStatus();
      const status = await fetchCloudBuildStatus({ token, repoSlug: res.repoSlug }).catch(() => null);
      if (status) {
        setCloudStatus(status);
        setLastCloudSyncAt(new Date().toISOString());
      }
    } catch (err: any) {
      const msg = err?.message || "تعذر تشغيل بيئة البناء السحابية.";
      setBuildBanner({ ok: false, text: msg });
      emitAppUpdateProgress({
        active: true,
        mode: "build",
        stage: "error",
        title: "تعذر إطلاق البناء السحابي",
        message: msg,
        percent: 0,
        stepIndex: 1,
        totalSteps: 4,
      });
      setTimeout(() => scrollElementIntoView(buildBannerRef.current), 100);
    } finally {
      setCloudTriggeringTarget(null);
    }
  };

  const handlePlatformSmartBuild = async (platform: "android" | "windows" | "ios") => {
    if (platform === "android" && envInfo?.hasJava && envInfo?.hasAndroidSdk) {
      await handleRunBuild("android_apk");
      return;
    }
    if (platform === "windows" && envInfo && (envInfo.platform === "win32" || envInfo.hasWine)) {
      await handleRunBuild("windows_exe");
      return;
    }
    if (platform === "ios" && envInfo?.hasXcode) {
      await handleRunBuild("ios_sync");
      return;
    }
    if (activeRunByPlatform[platform]) {
      const platName =
        platform === "ios"
          ? "الآيفون (iOS IPA)"
          : platform === "android"
            ? "الأندرويد (APK)"
            : "الكمبيوتر (Windows EXE)";
      showDialog({
        title: `يوجد بناء قيد التنفيذ لـ ${platName}`,
        message:
          "هناك عملية بناء سحابية تعمل حالياً لهذه المنصة. هل تريد تشغيل بناء إضافي جديد أم الاستمرار في متابعة البناء الحالي؟",
        variant: "info",
        confirmText: "تشغيل بناء جديد",
        cancelText: "متابعة الحالي",
        onConfirm: async () => {
          hideDialog();
          await handleCloudBuildTarget(platform);
        },
      });
      return;
    }
    await handleCloudBuildTarget(platform);
  };

  const handleDownloadCloudArtifact = async (art: CloudBuildArtifactInfo) => {
    const token = cloudToken.trim();
    const repoSlug = effectiveRepoSlug || cloudStatus?.repoSlug || "";
    if ((!token && !envInfo?.hasServerCloudToken && !serverVaultConfigured) || !repoSlug) return;

    setDownloadingArtifactId(art.id);
    try {
      const res = await downloadCloudBuildArtifact({
        token,
        repoSlug,
        artifactId: art.id,
        fallbackFilename: art.platformKind === "ota" ? "Andrew_App_Update_Package.zip" : `${art.name}.zip`,
        extractSingle: true,
      });
      setBuildBanner({
        ok: true,
        text: `تم تنزيل (${res.filename}) بنجاح.`,
      });
    } catch (err: any) {
      setBuildBanner({
        ok: false,
        text: err?.message || "تعذر تنزيل الملف من GitHub.",
      });
    } finally {
      setDownloadingArtifactId(null);
    }
  };

  const handleDownloadCloudReleaseAsset = async (asset: CloudReleaseAssetInfo) => {
    const isPublicDownload = !showBuildTools;
    const token = isPublicDownload ? "" : cloudToken.trim();
    const repoSlug =
      (isPublicDownload ? githubUpdateResult?.repoSlug : "") ||
      effectiveRepoSlug ||
      cloudStatus?.repoSlug ||
      (isPublicDownload ? DEFAULT_PUBLIC_GITHUB_REPO_SLUG : "");
    if (!isPublicDownload && (!token && !envInfo?.hasServerCloudToken && !serverVaultConfigured)) return;
    if (!repoSlug && !asset.browserDownloadUrl) return;

    const showFeedback = (banner: { ok: boolean; text: string }) => {
      if (isPublicDownload) {
        setInstallerBanner(banner);
      } else {
        setBuildBanner(banner);
      }
    };

    if (isPublicDownload) {
      setInstallerBanner(null);
    }
    setDownloadingReleaseAssetId(asset.id);
    try {
      const res = await downloadCloudReleaseAsset({
        token,
        repoSlug,
        assetId: asset.id,
        fallbackFilename: asset.name,
        apiUrl: asset.apiUrl,
        browserDownloadUrl: asset.browserDownloadUrl,
      });
      if (res.needsInstallPermission) {
        showFeedback({
          ok: false,
          text: `تم تنزيل (${res.filename}). يرجى تفعيل «السماح بتثبيت التطبيقات من هذا المصدر» في الإعدادات التي فُتحت الآن، ثم اضغط تنزيل/تثبيت مرة أخرى.`,
        });
      } else if (res.launchedInstaller) {
        showFeedback({
          ok: true,
          text:
            runtimePlatform === "android"
              ? `تم تنزيل (${res.filename}) وفتح مثبّت حزمة أندرويد بنجاح. أكمل التثبيت من نافذة النظام لتحديث إصدار الهاتف.`
              : `تم تنزيل (${res.filename}) وتشغيل مثبّت النظام بنجاح.`,
        });
      } else {
        showFeedback({
          ok: true,
          text: `تم تنزيل (${res.filename}) بنجاح.`,
        });
      }
    } catch (err: any) {
      showFeedback({
        ok: false,
        text: err?.message || "تعذر تنزيل ملف التثبيت.",
      });
    } finally {
      setDownloadingReleaseAssetId(null);
    }
  };

  const handleLocalPackageDownload = async (target: DownloadPackageTargetId) => {
    setDownloadingLocalTarget(target);
    try {
      const res = await triggerArtifactDownload(target);
      setBuildBanner({
        ok: true,
        text: `تم تنزيل (${res.filename}) بنجاح (${formatBytes(res.sizeBytes, digitStyle)}).`,
      });
    } catch (err: any) {
      setBuildBanner({
        ok: false,
        text: err?.message || "تعذر تنزيل الحزمة من الخادم.",
      });
      setTimeout(() => scrollElementIntoView(buildBannerRef.current), 100);
    } finally {
      setDownloadingLocalTarget(null);
    }
  };

  // Feature 3 Handler: Inspect & Diagnose Cloud Run Error In-App (supports targeting a specific job)
  const handleInspectCloudRun = async (
    run: CloudBuildRunInfo,
    options?: { jobId?: number; forceReload?: boolean }
  ) => {
    const targetJobId = options?.jobId;
    if (!targetJobId && !options?.forceReload && openDiagRunId === run.id) {
      setOpenDiagRunId(null);
      return;
    }
    setOpenDiagRunId(run.id);
    if (
      !options?.forceReload &&
      diagResultMap[run.id] &&
      (!targetJobId || selectedDiagJobIdMap[run.id] === targetJobId)
    ) {
      return;
    }

    const token = cloudToken.trim();
    const repoSlug = effectiveRepoSlug || cloudStatus?.repoSlug || "";
    if (!repoSlug) return;

    if (targetJobId) {
      setSelectedDiagJobIdMap((prev) => ({ ...prev, [run.id]: targetJobId }));
    }
    setDiagLoadingRunId(run.id);
    setDiagErrorMap((prev) => {
      const next = { ...prev };
      delete next[run.id];
      return next;
    });
    try {
      const diag = await fetchCloudBuildRunDiagnostics({
        token,
        repoSlug,
        runId: run.id,
        jobId: targetJobId,
      });
      setDiagResultMap((prev) => ({ ...prev, [run.id]: diag }));
      if (!targetJobId && diag.failedJobName) {
        const matched = diag.jobs.find((j) => j.name === diag.failedJobName);
        if (matched) {
          setSelectedDiagJobIdMap((prev) => ({ ...prev, [run.id]: matched.id }));
        }
      }
    } catch (err: any) {
      setDiagErrorMap((prev) => ({
        ...prev,
        [run.id]: err?.message || "تعذر قراءة سجل الخطأ من GitHub.",
      }));
    } finally {
      setDiagLoadingRunId(null);
    }
  };

  const handleCopyDiagLog = async (runId: number, diag: CloudBuildRunDiagnostics) => {
    const text = [
      `[${diag.runName}] ${diag.diagnosisTitleAr}`,
      diag.failedStepName ? `Step: ${diag.failedStepName}` : "",
      ...(diag.errorLines.length > 0 ? diag.errorLines : [diag.logTail]),
    ]
      .filter(Boolean)
      .join("\n");
    const ok = await copyTextSafely(text);
    if (ok) {
      setCopiedLogRunId(runId);
      setTimeout(() => setCopiedLogRunId((cur) => (cur === runId ? null : cur)), 2200);
    }
  };

  const handleBumpUnifiedVersion = async (bumpType: VersionBumpKind) => {
    setBumpingVersion(bumpType);
    setVersionBanner(null);
    try {
      const nextSnap = await bumpAllPlatformVersionsApi(bumpType, highestKnownVersion);
      setVersionSnapshot(nextSnap);
      await loadEnvironmentAndStatus();
      setVersionBanner({
        ok: true,
        text: `تمت ترقية الإصدار الموحّد في جميع البيئات إلى v${formatDigits(nextSnap.version, digitStyle)} (#${formatDigits(nextSnap.buildCode, digitStyle)} · SW v${formatDigits(nextSnap.swCacheVersion, digitStyle)}).`,
      });
    } catch (err: any) {
      setVersionBanner({
        ok: false,
        text: err?.message || "تعذر ترقية رقم الإصدار الموحّد عبر الخادم المحلي.",
      });
    } finally {
      setBumpingVersion(null);
    }
  };

  const handleSyncUnifiedVersionToReal = async () => {
    if (!highestKnownVersion) return;
    setBumpingVersion("patch");
    setVersionBanner(null);
    try {
      const nextSnap = await syncAllPlatformVersionsApi(highestKnownVersion);
      setVersionSnapshot(nextSnap);
      await loadEnvironmentAndStatus();
      setVersionBanner({
        ok: true,
        text: `تمت مزامنة رقم الإصدار في جميع المنصات إلى الإصدار الفعّال v${formatDigits(nextSnap.version, digitStyle)} (#${formatDigits(nextSnap.buildCode, digitStyle)}).`,
      });
    } catch (err: any) {
      setVersionBanner({
        ok: false,
        text: err?.message || "تعذر مزامنة رقم الإصدار الموحّد مع الإصدار الفعّال.",
      });
    } finally {
      setBumpingVersion(null);
    }
  };

  const canInstallGithubOta = Boolean(githubUpdateResult?.otaReleaseAsset || githubUpdateResult?.otaArtifact);

  const cloudPlatformCards: Array<{
    id: "android" | "windows" | "ios";
    title: string;
    desc: string;
    idleHint: string;
    buildLabel: string;
    downloadLabel: string;
    localDownloadTarget?: DownloadPackageTargetId;
    localFileLabel?: string | null;
    primaryBtnClass: string;
    downloadBtnClass: string;
    progressBoxClass: string;
    progressTextClass: string;
    progressTrackClass: string;
    progressBarClass: string;
    icon: React.ReactNode;
    isTriggering: boolean;
  }> = [
    {
      id: "android",
      title: "تطبيق أندرويد (APK)",
      desc: "بناء ملف التثبيت المباشر لهواتف الأندرويد عبر GitHub وتنزيله فور الجاهزية.",
      idleHint: "يستغرق البناء السحابي ٤ إلى ٦ دقائق ثم يظهر زر التنزيل مباشرة",
      buildLabel: "تحويل وبناء APK",
      downloadLabel: "تنزيل APK",
      localDownloadTarget: envInfo?.artifacts.androidApkPath ? "android_apk" : undefined,
      localFileLabel: envInfo?.artifacts.androidApkPath
        ? `ملف APK محلي جاهز · ${formatBytes(envInfo.artifacts.androidApkSize, digitStyle)}`
        : null,
      primaryBtnClass: "bg-emerald-600 hover:bg-emerald-700 text-white",
      downloadBtnClass:
        "bg-white dark:bg-slate-800 hover:bg-emerald-50 dark:hover:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-700",
      progressBoxClass:
        "bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/60",
      progressTextClass: "text-emerald-800 dark:text-emerald-200",
      progressTrackClass: "bg-emerald-200/70 dark:bg-emerald-900",
      progressBarClass: "bg-emerald-600",
      icon: <Smartphone size={18} className="text-emerald-600 dark:text-emerald-400 shrink-0" />,
      isTriggering: runningTarget === "android_apk" || cloudTriggeringTarget === "android",
    },
    {
      id: "windows",
      title: "برنامج كمبيوتر (Windows EXE)",
      desc: "بناء ملف التثبيت الكامل والنسخة المحمولة لأجهزة ويندوز عبر GitHub مباشرة.",
      idleHint: "يستغرق البناء السحابي ٤ إلى ٦ دقائق ثم يظهر زر التنزيل مباشرة",
      buildLabel: "تحويل وبناء EXE",
      downloadLabel: "تنزيل EXE",
      localDownloadTarget: envInfo?.artifacts.windowsExeName ? "windows_exe" : undefined,
      localFileLabel: envInfo?.artifacts.windowsExeName
        ? `ملف EXE محلي جاهز: ${envInfo.artifacts.windowsExeName}`
        : null,
      primaryBtnClass: "bg-indigo-600 hover:bg-indigo-700 text-white",
      downloadBtnClass:
        "bg-white dark:bg-slate-800 hover:bg-indigo-50 dark:hover:bg-indigo-950/30 text-indigo-700 dark:text-indigo-300 border border-indigo-300 dark:border-indigo-700",
      progressBoxClass:
        "bg-indigo-50 dark:bg-indigo-950/30 border border-indigo-200 dark:border-indigo-800/60",
      progressTextClass: "text-indigo-800 dark:text-indigo-200",
      progressTrackClass: "bg-indigo-200/70 dark:bg-indigo-900",
      progressBarClass: "bg-indigo-600",
      icon: <Monitor size={18} className="text-indigo-600 dark:text-indigo-400 shrink-0" />,
      isTriggering: runningTarget === "windows_exe" || cloudTriggeringTarget === "windows",
    },
    {
      id: "ios",
      title: "تطبيق آيفون (iOS IPA)",
      desc: "بناء حزمة IPA جاهزة للتثبيت على هواتف الآيفون عبر AltStore أو Sideloadly بدون حاسوب ماك.",
      idleHint: "يستغرق البناء على خوادم macOS من ٥ إلى ٨ دقائق",
      buildLabel: "تحويل وبناء IPA",
      downloadLabel: "تنزيل IPA",
      primaryBtnClass:
        "bg-slate-900 hover:bg-slate-800 dark:bg-slate-700 dark:hover:bg-slate-600 text-white",
      downloadBtnClass:
        "bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-900 dark:text-white border border-slate-300 dark:border-slate-600",
      progressBoxClass:
        "bg-slate-200/70 dark:bg-slate-800 border border-slate-300 dark:border-slate-700",
      progressTextClass: "text-slate-800 dark:text-slate-200",
      progressTrackClass: "bg-slate-300 dark:bg-slate-700",
      progressBarClass: "bg-amber-600",
      icon: <Apple size={18} className="text-slate-800 dark:text-slate-200 shrink-0" />,
      isTriggering: runningTarget === "ios_sync" || cloudTriggeringTarget === "ios",
    },
  ];

  const handleJumpToFailureDiagnostics = (run: CloudBuildRunInfo, jobId?: number) => {
    setRunFilter("all");
    setShowAllRuns(true);
    void handleInspectCloudRun(run, { jobId, forceReload: Boolean(jobId) });
    setTimeout(() => scrollElementIntoView(historyRef.current), 100);
  };

  const visibleRuns = showAllRuns ? filteredRuns : filteredRuns.slice(0, 5);
  const availableArtifacts = (cloudStatus?.artifacts || []).filter((a) => !a.expired);

  return (
    <div className="space-y-5 animate-fade-in max-w-4xl mx-auto pb-8">
      {/* Quick Status Overview Strip */}
      <div
        className={`grid grid-cols-1 ${
          showBuildTools ? "sm:grid-cols-3" : "sm:grid-cols-1"
        } bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 divide-y sm:divide-y-0 sm:divide-x sm:divide-x-reverse divide-slate-200 dark:divide-slate-700 overflow-hidden`}
      >
        <div className="p-3.5 space-y-0.5">
          <div className="text-[10px] font-bold text-slate-400">الإصدار والبيئة</div>
          <div className="text-xs md:text-sm font-black text-slate-900 dark:text-white tabular-nums" dir="ltr">
            v{formatDigits(effectiveCurrentVersion, digitStyle)}
          </div>
          <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
            {PLATFORM_LABELS[runtimePlatform]}
            {runtimePlatform !== "web" && nativeSystemVersion
              ? ` · النظام v${formatDigits(nativeSystemVersion, digitStyle)}`
              : ""}
            {isOtaActive ? " · OTA نشط" : ""}
          </div>
        </div>

        {showBuildTools && (
          <>
            <button
              type="button"
              onClick={() => {
                setShowAdvanced(true);
                setTimeout(() => scrollElementIntoView(advancedRef.current), 120);
              }}
              className="p-3.5 space-y-0.5 text-right hover:bg-slate-50 dark:hover:bg-slate-700/40 transition"
            >
              <div className="text-[10px] font-bold text-slate-400">اتصال GitHub السحابي</div>
              <div
                className={`text-xs font-black truncate ${
                  !hasCloudCredentials
                    ? "text-amber-600 dark:text-amber-400"
                    : isGithubAccountFlagged
                      ? "text-red-600 dark:text-red-400"
                      : "text-emerald-600 dark:text-emerald-400"
                }`}
              >
                {!hasCloudCredentials
                  ? "غير مرتبط"
                  : isGithubAccountFlagged
                    ? "الحساب مقيّد"
                    : "متصل وجاهز"}
              </div>
              <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate" dir="ltr">
                {effectiveRepoSlug || "اضغط للإعداد"}
              </div>
            </button>

            <button
              type="button"
              onClick={() => {
                if (historyRef.current) scrollElementIntoView(historyRef.current);
              }}
              className="p-3.5 space-y-0.5 text-right hover:bg-slate-50 dark:hover:bg-slate-700/40 transition"
            >
              <div className="text-[10px] font-bold text-slate-400 flex items-center gap-1">
                <Activity size={11} className={hasActiveCloudRun ? "text-amber-500 animate-pulse" : "text-slate-400"} />
                <span>حالة مهام البناء</span>
              </div>
              <div className="text-xs font-black text-slate-900 dark:text-white tabular-nums">
                {hasActiveCloudRun
                  ? `${formatDigits(activeCloudRunsCount, digitStyle)} مهمة قيد التنفيذ`
                  : runFilterCounts.all > 0
                    ? `${formatDigits(runFilterCounts.all, digitStyle)} عملية مسجلة`
                    : "لا توجد مهام نشطة"}
              </div>
              <div className="text-[10px] text-slate-500 dark:text-slate-400 tabular-nums truncate">
                {lastCloudSyncAt
                  ? `آخر تحديث: ${formatDateShort(lastCloudSyncAt)}`
                  : "اضغط على منصة للبدء"}
              </div>
            </button>
          </>
        )}
      </div>

      {/* Section 1: Live App Updates strictly from GitHub */}
      <section className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-5 md:p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 pb-4 border-b border-slate-200 dark:border-slate-700">
          <div className="space-y-1">
            <h3 className="text-base md:text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Rocket size={20} className="text-amber-600 dark:text-amber-500 shrink-0" />
              <span>{showBuildTools ? "تحديث التطبيق من GitHub" : "تحديث التطبيق"}</span>
            </h3>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              <span>البيئة: {PLATFORM_LABELS[runtimePlatform]}</span>
              <span aria-hidden="true">·</span>
              <span>الإصدار الفعّال: v{formatDigits(effectiveCurrentVersion, digitStyle)}</span>
              {runtimePlatform !== "web" && nativeSystemVersion && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-bold text-slate-700 dark:text-slate-300">
                    {runtimePlatform === "android"
                      ? `نسخة النظام (APK): v${formatDigits(nativeSystemVersion, digitStyle)}${nativeBuildCode ? ` (${formatDigits(nativeBuildCode, digitStyle)})` : ""}`
                      : runtimePlatform === "electron"
                        ? `نسخة النظام (EXE): v${formatDigits(nativeSystemVersion, digitStyle)}`
                        : `نسخة النظام (iOS): v${formatDigits(nativeSystemVersion, digitStyle)}`}
                  </span>
                </>
              )}
              <span aria-hidden="true">·</span>
              <span>
                {isOtaActive && installedOta
                  ? `تحديث نشط (${installedOta.buildId})`
                  : "النسخة الأساسية المدمجة"}
              </span>
              {formData.lastUpdateCheckAt && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>آخر فحص: {formatDateShort(formData.lastUpdateCheckAt)}</span>
                </>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {!showBuildTools && runtimePlatform === "web" && (
              <PWAInstallButton variant="compact" />
            )}
            <button
              type="button"
              disabled={checkingUpdates || installingGithubUpdate}
              onClick={() => void handleCheckGithubUpdates()}
              className="min-h-[44px] px-4 py-2 bg-amber-600 hover:bg-amber-700 text-white rounded-xl font-bold text-xs flex items-center gap-2 transition disabled:opacity-60 whitespace-nowrap shrink-0"
            >
              {checkingUpdates ? <Loader2 size={16} className="animate-spin" /> : <RefreshCw size={16} />}
              <span>{showBuildTools ? "فحص تحديثات GitHub" : "فحص التحديثات"}</span>
            </button>

            {isOtaActive && (
              <button
                type="button"
                disabled={installingGithubUpdate}
                onClick={handleRevertFactory}
                className="min-h-[44px] px-3.5 py-2 bg-slate-100 hover:bg-slate-200 dark:bg-slate-900 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 rounded-xl font-bold text-xs flex items-center gap-1.5 transition whitespace-nowrap shrink-0"
              >
                <RotateCcw size={15} />
                <span>النسخة الأصلية</span>
              </button>
            )}
          </div>
        </div>

        {/* GitHub Update Status Row (clean hairline divider layout) */}
        {(githubUpdateResult || updateCheckError) && (
          <div className="border border-slate-200 dark:border-slate-700 rounded-xl overflow-hidden bg-slate-50/70 dark:bg-slate-900/40 divide-y divide-slate-200 dark:divide-slate-700">
            {updateCheckError && (
              <div className="p-3.5 flex items-center justify-between gap-2 text-xs font-bold text-red-700 dark:text-red-300 bg-red-50/70 dark:bg-red-950/30">
                <div className="flex items-center gap-2 min-w-0">
                  <AlertTriangle size={16} className="shrink-0" />
                  <span className="break-words">{updateCheckError}</span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    void copyTextSafely(updateCheckError).then((ok) => {
                      if (ok) {
                        setCopiedUpdateErr(true);
                        setTimeout(() => setCopiedUpdateErr(false), 1800);
                      }
                    });
                  }}
                  className="px-2 py-1 rounded-lg bg-white/80 dark:bg-slate-800 border border-red-200 dark:border-red-800 text-[10px] font-bold flex items-center gap-1 shrink-0"
                >
                  {copiedUpdateErr ? <Check size={11} className="text-emerald-600" /> : <Copy size={11} />}
                  <span>{copiedUpdateErr ? "نُسخ" : "نسخ"}</span>
                </button>
              </div>
            )}

            {githubUpdateResult && (
              <>
                <div className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="space-y-0.5 min-w-0">
                    <div className="flex items-center gap-2 text-xs md:text-sm font-bold text-slate-900 dark:text-white">
                      {githubUpdateResult.hasUpdate ? (
                        <AlertTriangle size={17} className="text-amber-600 dark:text-amber-400 shrink-0" />
                      ) : (
                        <CheckCircle2 size={17} className="text-emerald-600 dark:text-emerald-400 shrink-0" />
                      )}
                      <span>
                        {githubUpdateResult.hasUpdate
                          ? `يتوفر تحديث جديد من GitHub (v${formatDigits(effectiveCurrentVersion, digitStyle)} ← ${githubUpdateResult.tagName || `v${formatDigits(githubUpdateResult.latestVersion || APP_BUNDLE_VERSION, digitStyle)}`})`
                          : githubUpdateResult.message}
                      </span>
                    </div>
                    {(githubUpdateResult.releaseNotes || githubUpdateResult.publishedAt) && (
                      <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums leading-relaxed">
                        {githubUpdateResult.hasUpdate ? (
                          <>
                            {githubUpdateResult.releaseNotes || "حزمة إصدار سحابية"}
                            {githubUpdateResult.publishedAt ? ` · ${formatDateShort(githubUpdateResult.publishedAt)}` : ""}
                          </>
                        ) : (
                          <>
                            آخر إصدار منشور على GitHub
                            {githubUpdateResult.publishedAt ? ` بتاريخ ${formatDateShort(githubUpdateResult.publishedAt)}` : ""}.
                            {" "}
                            التعديلات الجديدة في الكود لا تظهر هنا إلا بعد رفعها وبناء إصدار جديد على GitHub.
                          </>
                        )}
                      </p>
                    )}
                  </div>

                  {canInstallGithubOta && githubUpdateResult.hasUpdate && (
                    <button
                      type="button"
                      disabled={installingGithubUpdate || checkingUpdates}
                      onClick={() => void handleInstallGithubUpdate()}
                      className="min-h-[42px] px-4 py-2 rounded-xl font-bold text-xs flex items-center justify-center gap-1.5 transition whitespace-nowrap shrink-0 disabled:opacity-60 bg-emerald-600 hover:bg-emerald-700 text-white"
                    >
                      {installingGithubUpdate ? <Loader2 size={15} className="animate-spin" /> : <Download size={15} />}
                      <span>
                        {`تثبيت التحديث الآن (v${formatDigits(githubUpdateResult.latestVersion || effectiveCurrentVersion, digitStyle)})`}
                      </span>
                    </button>
                  )}
                </div>

                {githubUpdateResult.hasNativeSystemUpgrade && githubUpdateResult.nativeInstallerAsset && (
                  <div className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-sky-50/70 dark:bg-sky-950/25">
                    <div className="space-y-1 min-w-0">
                      <div className="flex items-center gap-2 text-xs md:text-sm font-bold text-sky-950 dark:text-sky-100">
                        <PackageCheck size={17} className="text-sky-600 dark:text-sky-400 shrink-0" />
                        <span>
                          {runtimePlatform === "android"
                            ? `ترقية نسخة النظام في أندرويد (APK): v${formatDigits(githubUpdateResult.nativeSystemVersion || nativeSystemVersion, digitStyle)} ← v${formatDigits(githubUpdateResult.nativeUpgradeVersion || "", digitStyle)}`
                            : runtimePlatform === "electron"
                              ? `ترقية برنامج ويندوز المثبّت (EXE): v${formatDigits(githubUpdateResult.nativeSystemVersion || nativeSystemVersion, digitStyle)} ← v${formatDigits(githubUpdateResult.nativeUpgradeVersion || "", digitStyle)}`
                              : `تنزيل حزمة آيفون الأحدث (IPA): v${formatDigits(githubUpdateResult.nativeUpgradeVersion || "", digitStyle)}`}
                        </span>
                      </div>
                      <p className="text-[11px] text-sky-800 dark:text-sky-200/90 leading-relaxed">
                        {runtimePlatform === "android"
                          ? "التحديث السريع (OTA) يحدّث واجهة التطبيق الداخلية فقط، بينما ترقية ملف APK هي التي تغيّر رقم الإصدار في «معلومات التطبيق» بالهاتف وتحدّث الصلاحيات والملفات الأصلية (بشرط تطابق مفتاح التوقيع)."
                          : runtimePlatform === "electron"
                            ? "التحديث السريع (OTA) يحدّث الواجهة الداخلية فقط، بينما تشغيل ملف التثبيت EXE يحدّث رقم الإصدار في البرامج المثبّتة بويندوز."
                            : "حزمة IPA تحدّث نسخة النظام الأصلية على آيفون."}
                        {(runtimePlatform === "android" || runtimePlatform === "electron") && (
                          <span className="block mt-1 font-bold text-emerald-700 dark:text-emerald-300">
                            {formData.autoInstallCloudUpdates
                              ? "مربوط بالتحديث التلقائي: يبدأ التنزيل وفتح مثبّت النظام تلقائياً بدون تدخل عند توفر ترقية جديدة."
                              : "يعمل تلقائياً عند الموافقة على تحديث التطبيق: بعد إعادة التشغيل يبدأ تنزيل الترقية وفتح مثبّت النظام مباشرة."}
                          </span>
                        )}
                      </p>
                    </div>

                    {(() => {
                      const isAutoNativeRunning =
                        autoUpdateState.installing &&
                        /APK|EXE|المثبّت|ترقية النظام/.test(autoUpdateState.progressText || "");
                      const isNativeBusy = installingNativeUpgrade || isAutoNativeRunning;
                      return (
                        <button
                          type="button"
                          disabled={isNativeBusy || checkingUpdates}
                          onClick={() =>
                            void handleInstallNativeSystemUpgrade(
                              githubUpdateResult.nativeInstallerAsset!,
                              githubUpdateResult.nativeUpgradeVersion
                            )
                          }
                          className="min-h-[42px] px-4 py-2 rounded-xl font-bold text-xs flex items-center justify-center gap-1.5 transition whitespace-nowrap shrink-0 bg-sky-600 hover:bg-sky-700 text-white disabled:opacity-60"
                        >
                          {isNativeBusy ? <Loader2 size={15} className="animate-spin" /> : <Download size={15} />}
                          <span>
                            {isNativeBusy
                              ? "جاري التحديث التلقائي من داخل النظام..."
                              : runtimePlatform === "android"
                                ? `تحديث نسخة النظام (APK v${formatDigits(githubUpdateResult.nativeUpgradeVersion || "", digitStyle)})`
                                : runtimePlatform === "electron"
                                  ? `ترقية وتثبيت EXE (v${formatDigits(githubUpdateResult.nativeUpgradeVersion || "", digitStyle)})`
                                  : `تنزيل حزمة IPA (v${formatDigits(githubUpdateResult.nativeUpgradeVersion || "", digitStyle)})`}
                          </span>
                        </button>
                      );
                    })()}
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {/* Active GitHub OTA Download Progress */}
        {installingGithubUpdate && (
          <div className="space-y-2 p-3.5 bg-slate-50 dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700">
            <div className="flex items-center justify-between text-xs font-bold text-slate-700 dark:text-slate-200 tabular-nums">
              <span>{progressText || "جاري تنزيل التحديث من GitHub..."}</span>
              <span>{formatDigits(progressPct, digitStyle)}%</span>
            </div>
            <div className="w-full h-2 bg-slate-200 dark:bg-slate-700 rounded-md overflow-hidden">
              <div
                className="h-full bg-amber-600 transition-all duration-200"
                style={{ width: `${Math.max(4, Math.min(100, progressPct))}%` }}
              />
            </div>
          </div>
        )}

        {/* Auto-Update Policy Controls */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-900/40 space-y-2">
            <label className="flex items-center justify-between gap-3 cursor-pointer min-h-[42px]">
              <div className="space-y-0.5">
                <div className="text-xs font-bold text-slate-800 dark:text-white flex items-center gap-1.5">
                  <span>البحث التلقائي عن تحديثات GitHub</span>
                  {autoUpdateState.checking && (
                    <Loader2 size={12} className="animate-spin text-amber-600 shrink-0" />
                  )}
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  يفحص صفحة الإصدارات في GitHub تلقائياً عند تشغيل التطبيق
                </div>
              </div>
              <input
                type="checkbox"
                checked={formData.autoCheckUpdates !== false}
                onChange={(e) => {
                  const enabled = e.target.checked;
                  updatePreference({
                    autoCheckUpdates: enabled,
                    ...(!enabled && formData.autoInstallCloudUpdates
                      ? { autoInstallCloudUpdates: false }
                      : {}),
                  });
                  if (!enabled) {
                    emitAutoUpdateState({ checking: false });
                  }
                }}
                className="w-5 h-5 accent-amber-600 cursor-pointer shrink-0"
              />
            </label>
            <div className="flex items-center justify-between gap-2 text-[10px] pt-1 border-t border-slate-200/70 dark:border-slate-700/70">
              <span
                className={
                  formData.autoCheckUpdates === false
                    ? "text-slate-400 font-bold"
                    : autoUpdateState.checking
                      ? "text-amber-600 dark:text-amber-400 font-bold"
                      : autoUpdateState.lastError
                        ? "text-red-500 font-bold truncate"
                        : "text-emerald-600 dark:text-emerald-400 font-bold"
                }
              >
                {formData.autoCheckUpdates === false
                  ? "متوقف يدوياً"
                  : autoUpdateState.checking
                    ? "جاري الفحص التلقائي الآن..."
                    : autoUpdateState.lastError
                      ? autoUpdateState.lastError
                      : `مفعّل في جميع البيئات · ${PLATFORM_LABELS[runtimePlatform]}`}
              </span>
              {(autoUpdateState.lastCheckAt || formData.lastUpdateCheckAt) && (
                <span className="text-slate-400 shrink-0 tabular-nums">
                  {formatDateShort(autoUpdateState.lastCheckAt || formData.lastUpdateCheckAt)}
                </span>
              )}
            </div>
          </div>

          <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-900/40 space-y-2">
            <label className="flex items-center justify-between gap-3 cursor-pointer min-h-[42px]">
              <div className="space-y-0.5">
                <div className="text-xs font-bold text-slate-800 dark:text-white flex items-center gap-1.5">
                  <span>التثبيت التلقائي الصامت للتحديثات الجديدة</span>
                  {autoUpdateState.installing && (
                    <Loader2 size={12} className="animate-spin text-emerald-600 shrink-0" />
                  )}
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  ينزل التحديث فور صدوره على GitHub ويجهزه للتشغيل مباشرة
                </div>
              </div>
              <input
                type="checkbox"
                checked={Boolean(formData.autoInstallCloudUpdates)}
                onChange={(e) => {
                  const enabled = e.target.checked;
                  updatePreference({
                    autoInstallCloudUpdates: enabled,
                    ...(enabled ? { autoCheckUpdates: true } : {}),
                  });
                }}
                className="w-5 h-5 accent-amber-600 cursor-pointer shrink-0"
              />
            </label>
            <div className="space-y-1.5 pt-1 border-t border-slate-200/70 dark:border-slate-700/70 text-[10px]">
              <div className="flex items-center justify-between gap-2">
                <span
                  className={
                    !formData.autoInstallCloudUpdates
                      ? "text-slate-400 font-bold"
                      : autoUpdateState.installing
                        ? "text-emerald-600 dark:text-emerald-400 font-bold"
                        : autoUpdateState.preparedVersion
                          ? "text-emerald-700 dark:text-emerald-300 font-bold"
                          : "text-emerald-600 dark:text-emerald-400 font-bold"
                  }
                >
                  {!formData.autoInstallCloudUpdates
                    ? "يتطلب تفعيل الخيار للتنزيل الصامت"
                    : autoUpdateState.installing
                      ? autoUpdateState.progressText ||
                        `جاري التنزيل الصامت (${formatDigits(autoUpdateState.progressPct, digitStyle)}%)`
                      : autoUpdateState.preparedVersion
                        ? `تم تجهيز v${formatDigits(autoUpdateState.preparedVersion, digitStyle)} للتشغيل`
                        : "مفعّل · جاهز لتنزيل أي إصدار جديد فوراً"}
                </span>
                {autoUpdateState.preparedVersion && (
                  <button
                    type="button"
                    onClick={() => void reloadAppIntoNewVersion()}
                    className="px-2 py-0.5 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white font-bold shrink-0 transition"
                  >
                    تشغيل الآن
                  </button>
                )}
              </div>
              {autoUpdateState.installing && (
                <div className="h-1.5 w-full bg-slate-200 dark:bg-slate-700 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-emerald-600 transition-all duration-200"
                    style={{ width: `${Math.max(5, Math.min(100, autoUpdateState.progressPct))}%` }}
                  />
                </div>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Direct Ready Installers (standalone / converted Android, Windows, iOS, Web apps) */}
      {!showBuildTools && (
        <section className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-5 md:p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3.5 border-b border-slate-200 dark:border-slate-700">
            <div className="space-y-0.5">
              <h3 className="text-base md:text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <PackageCheck size={20} className="text-emerald-600 dark:text-emerald-400 shrink-0" />
                <span>ملفات التثبيت المباشرة الجاهزة</span>
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                آخر ملفات التثبيت المنشورة لأندرويد وكمبيوتر ويندوز وآيفون للتنزيل أو التثبيت المباشر.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={checkingUpdates || publicInstallersLoading}
                onClick={() => void handleCheckGithubUpdates()}
                className="min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 hover:bg-slate-100 dark:bg-slate-900 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold flex items-center gap-1.5 transition disabled:opacity-60 whitespace-nowrap"
              >
                {checkingUpdates || publicInstallersLoading ? (
                  <Loader2 size={14} className="animate-spin" />
                ) : (
                  <RefreshCw size={14} />
                )}
                <span>تحديث القائمة</span>
              </button>

              <button
                type="button"
                onClick={() => void openExternalUrl(publicReleasesUrl)}
                className="min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white hover:bg-slate-50 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold flex items-center gap-1.5 transition whitespace-nowrap"
              >
                <ExternalLink size={14} />
                <span>صفحة الإصدارات</span>
              </button>
            </div>
          </div>

          {installerBanner && (
            <div
              className={`p-3 rounded-xl border flex items-start justify-between gap-2 text-xs font-bold ${
                installerBanner.ok
                  ? "bg-emerald-50/80 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800/70 text-emerald-800 dark:text-emerald-200"
                  : "bg-red-50/80 dark:bg-red-950/30 border-red-200 dark:border-red-800/70 text-red-700 dark:text-red-300"
              }`}
            >
              <div className="flex items-start gap-2 min-w-0">
                {installerBanner.ok ? (
                  <CheckCircle2 size={16} className="shrink-0 mt-0.5" />
                ) : (
                  <AlertTriangle size={16} className="shrink-0 mt-0.5" />
                )}
                <span className="break-words leading-relaxed">{installerBanner.text}</span>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                {!installerBanner.ok && (
                  <button
                    type="button"
                    onClick={() => {
                      void copyTextSafely(installerBanner.text).then((ok) => {
                        if (ok) {
                          setCopiedInstallerErr(true);
                          setTimeout(() => setCopiedInstallerErr(false), 1800);
                        }
                      });
                    }}
                    className="px-2 py-1 rounded-lg bg-white/80 dark:bg-slate-800 border border-red-200 dark:border-red-800 text-[10px] font-bold flex items-center gap-1"
                  >
                    {copiedInstallerErr ? <Check size={11} className="text-emerald-600" /> : <Copy size={11} />}
                    <span>{copiedInstallerErr ? "نُسخ" : "نسخ"}</span>
                  </button>
                )}
                <button
                  type="button"
                  aria-label="إغلاق الرسالة"
                  onClick={() => setInstallerBanner(null)}
                  className="p-1 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 transition"
                >
                  <X size={14} />
                </button>
              </div>
            </div>
          )}

          {githubUpdateResult?.reason === "rate_limited" && (
            <div className="p-3 rounded-xl border border-amber-200 dark:border-amber-800/60 bg-amber-50/70 dark:bg-amber-950/30 text-xs font-bold text-amber-800 dark:text-amber-200 flex items-center gap-2">
              <AlertTriangle size={16} className="shrink-0" />
              <span>{githubUpdateResult.message}</span>
            </div>
          )}

          {!githubUpdateResult && (publicInstallersLoading || checkingUpdates || autoUpdateState.checking) ? (
            <div className="py-6 flex items-center justify-center gap-2 text-xs font-bold text-slate-500 dark:text-slate-400">
              <Loader2 size={16} className="animate-spin text-emerald-600 dark:text-emerald-400" />
              <span>جاري تحميل ملفات التثبيت المباشرة...</span>
            </div>
          ) : !githubUpdateResult && formData.autoCheckUpdates === false ? (
            <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-900/40 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                البحث التلقائي متوقف حالياً. اضغط لتحميل روابط ملفات التثبيت الجاهزة لأندرويد وويندوز وآيفون.
              </p>
              <button
                type="button"
                disabled={checkingUpdates}
                onClick={() => void handleCheckGithubUpdates()}
                className="min-h-[40px] px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 shrink-0 transition disabled:opacity-60"
              >
                <Download size={15} />
                <span>تحميل ملفات التثبيت</span>
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {readyDirectInstallers.map((item) => {
                const asset = item.asset;
                const isCurrentDevice = runtimePlatform === item.runtimeMatch;
                const isBusy = asset ? downloadingReleaseAssetId === asset.id : false;
                const parsedVer = asset
                  ? extractSemverFromTag(asset.tagName) || extractSemverFromTag(asset.name)
                  : "";
                return (
                  <div
                    key={`direct-installer-${item.id}`}
                    className={`p-4 rounded-xl border flex flex-col justify-between gap-3 ${
                      asset
                        ? isCurrentDevice
                          ? "bg-emerald-50/40 dark:bg-emerald-950/15 border-emerald-300 dark:border-emerald-700/80"
                          : "bg-slate-50/70 dark:bg-slate-900/50 border-slate-200 dark:border-slate-700"
                        : "bg-slate-50/40 dark:bg-slate-900/30 border-slate-200/80 dark:border-slate-700/70"
                    }`}
                  >
                    <div className="space-y-2 min-w-0">
                      <div className="flex items-center gap-2">
                        <div
                          className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${
                            asset
                              ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300"
                              : "bg-slate-200/70 text-slate-500 dark:bg-slate-800 dark:text-slate-400"
                          }`}
                        >
                          {item.id === "android" ? (
                            <Smartphone size={18} />
                          ) : item.id === "windows" ? (
                            <Monitor size={18} />
                          ) : (
                            <Apple size={18} />
                          )}
                        </div>
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-slate-900 dark:text-white truncate">
                            {item.label}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                            {parsedVer
                              ? `v${formatDigits(parsedVer, digitStyle)}`
                              : asset?.tagName || (asset ? "متاح للتنزيل" : "غير منشور بعد")}
                            {isCurrentDevice ? " · جهازك الحالي" : ""}
                          </div>
                        </div>
                      </div>

                      {asset ? (
                        <div className="space-y-0.5 pt-1 border-t border-slate-200/70 dark:border-slate-700/70">
                          <div
                            className="text-[11px] font-semibold text-slate-700 dark:text-slate-200 truncate"
                            dir="ltr"
                            title={asset.name}
                          >
                            {asset.name}
                          </div>
                          <div className="text-[10px] text-slate-500 dark:text-slate-400 tabular-nums">
                            {formatBytes(asset.sizeInBytes, digitStyle)}
                            {asset.createdAt ? ` · ${formatDateShort(asset.createdAt)}` : ""}
                          </div>
                        </div>
                      ) : (
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 pt-1 border-t border-slate-200/60 dark:border-slate-700/60">
                          {publicInstallersLoading || checkingUpdates
                            ? "جاري التحقق..."
                            : "لا يوجد ملف تثبيت منشور لهذه المنصة حالياً."}
                        </div>
                      )}
                    </div>

                    {asset && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleDownloadCloudReleaseAsset(asset)}
                        className="w-full min-h-[40px] px-3 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition disabled:opacity-60"
                      >
                        {isBusy ? (
                          <Loader2 size={15} className="animate-spin" />
                        ) : (
                          <Download size={15} />
                        )}
                        <span>{isBusy ? "جاري التنزيل..." : item.actionLabel}</span>
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Section 2: No-PC Multi-Platform Cloud Builder via GitHub (AI Studio Only) */}
      {showBuildTools && (
      <section className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 p-5 md:p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-200 dark:border-slate-700">
          <div className="space-y-1">
            <h3 className="text-base md:text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Terminal size={20} className="text-amber-600 dark:text-amber-500 shrink-0" />
              <span>التحويل والبناء السحابي بدون حاسوب</span>
            </h3>
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              {envLoading ? (
                <span>جاري فحص جاهزية البيئة...</span>
              ) : (
                <>
                  <span>
                    ملفات الويب: {envInfo?.distReady ? `${formatDigits(envInfo.distFileCount, digitStyle)} ملف` : "جاهزة للبناء"}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span
                    className={
                      !hasCloudCredentials
                        ? "text-amber-600 dark:text-amber-400 font-bold"
                        : isGithubAccountFlagged
                          ? "text-red-600 dark:text-red-400 font-bold"
                          : buildBanner && !buildBanner.ok && !cloudVerified
                            ? "text-amber-600 dark:text-amber-400 font-bold"
                            : "text-emerald-600 dark:text-emerald-400 font-bold"
                    }
                  >
                    {!hasCloudCredentials
                      ? "يلزم إدخال رمز GitHub في الإعدادات أدناه"
                      : isGithubAccountFlagged
                        ? `حساب GitHub مقيّد (${effectiveRepoSlug || "GitHub"}) — يلزم حساب بديل أو فك التقييد`
                        : buildBanner && !buildBanner.ok && !cloudVerified
                          ? "تعذر التحقق من اتصال GitHub"
                          : `متصل بـ ${effectiveRepoSlug || "GitHub"}`}
                  </span>
                </>
              )}
            </div>
          </div>

          <button
            type="button"
            disabled={Boolean(runningTarget) || Boolean(cloudTriggeringTarget)}
            onClick={() => void handleCloudBuildTarget("all")}
            className="min-h-[44px] px-4 py-2 text-xs font-bold text-white bg-amber-600 hover:bg-amber-700 rounded-xl flex items-center justify-center gap-2 whitespace-nowrap shrink-0 disabled:opacity-50 transition"
          >
            {cloudTriggeringTarget === "all" ? (
              <Loader2 size={16} className="animate-spin" />
            ) : (
              <Rocket size={16} />
            )}
            <span>تحويل وبناء الكل (APK + EXE + IPA)</span>
          </button>
        </div>

        {/* Status Feedback Banner + Inline Build Logs */}
        {buildBanner && (
          <div ref={buildBannerRef} className="space-y-2.5">
            <div
              className={`p-3.5 rounded-xl border text-xs font-bold flex flex-wrap items-center justify-between gap-3 ${
                buildBanner.ok
                  ? "bg-emerald-50 dark:bg-emerald-950/30 border-emerald-300 dark:border-emerald-700 text-emerald-900 dark:text-emerald-200"
                  : "bg-amber-50 dark:bg-amber-950/30 border-amber-300 dark:border-amber-700 text-amber-900 dark:text-amber-200"
              }`}
            >
              <span className="min-w-0 flex-1 leading-relaxed">{buildBanner.text}</span>
              <div className="flex items-center gap-2 shrink-0">
                {!buildBanner.ok && (
                  <button
                    type="button"
                    onClick={() => {
                      void copyTextSafely(buildBanner.text).then((ok) => {
                        if (ok) {
                          setCopiedBannerMsg(true);
                          setTimeout(() => setCopiedBannerMsg(false), 1800);
                        }
                      });
                    }}
                    className="px-2 py-1 rounded-lg bg-white/80 dark:bg-slate-800 border border-amber-300 dark:border-amber-700 text-[10px] font-bold flex items-center gap-1"
                  >
                    {copiedBannerMsg ? <Check size={11} className="text-emerald-600" /> : <Copy size={11} />}
                    <span>{copiedBannerMsg ? "نُسخ" : "نسخ"}</span>
                  </button>
                )}
                {buildLogs && (
                  <button
                    type="button"
                    onClick={() => setShowBuildLogs((v) => !v)}
                    className="underline whitespace-nowrap shrink-0 text-[11px]"
                  >
                    {showBuildLogs ? "إخفاء السجل" : "عرض السجل"}
                  </button>
                )}
              </div>
            </div>

            {showBuildLogs && buildLogs && (
              <div
                className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-950 text-slate-200 p-3.5 text-[11px] font-mono max-h-60 overflow-y-auto whitespace-pre-wrap"
                dir="ltr"
              >
                {buildLogs}
              </div>
            )}
          </div>
        )}

        {/* Flagged Account or Disabled Private Actions Diagnostic */}
        {isGithubAccountFlagged ? (
          <div className="p-4 rounded-xl border border-red-300 dark:border-red-800 bg-red-50/90 dark:bg-red-950/30 space-y-3">
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="text-red-600 dark:text-red-400 shrink-0 mt-0.5" size={18} />
              <div className="space-y-1.5">
                <div className="text-xs md:text-sm font-bold text-slate-900 dark:text-white">
                  سبب توقف البناء السحابي ورسالة «Unable to enable Actions»
                </div>
                <p className="text-[11px] md:text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                  {githubFlagReason}
                </p>
                <p className="text-[11px] text-slate-700 dark:text-slate-300 leading-relaxed font-semibold">
                  مهم: هذا التقييد من خوادم شركة GitHub نفسها، ولن يزول برمز جديد من نفس الحساب المقيّد. لحل المشكلة فوراً من هاتفك خلال دقيقتين: سجّل حساب GitHub جديد ببريد إلكتروني آخر (أو عبر نافذة متصفح متخفّية) ثم أنشئ منه رمزاً جديداً والصقه بالأسفل.
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void openExternalUrl("https://github.com/signup")}
                className="min-h-[42px] px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5"
              >
                <ExternalLink size={14} />
                <span>١. إنشاء حساب GitHub جديد</span>
              </button>

              <button
                type="button"
                onClick={() =>
                  void openExternalUrl(
                    "https://github.com/settings/tokens/new?scopes=repo,workflow&description=Andrew-Tailor-Cloud-Build"
                  )
                }
                className="min-h-[42px] px-3.5 py-2 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 border border-slate-300 dark:border-slate-600 rounded-xl text-xs font-bold flex items-center gap-1.5"
              >
                <ExternalLink size={14} />
                <span>٢. إنشاء رمز بالحساب الجديد</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setShowAdvanced(true);
                  setTimeout(() => {
                    scrollElementIntoView(advancedRef.current);
                    tokenInputRef.current?.focus();
                  }, 120);
                }}
                className="min-h-[42px] px-4 py-2 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5"
              >
                <KeyRound size={14} />
                <span>٣. لصق الرمز الجديد هنا</span>
              </button>

              <button
                type="button"
                onClick={() => void openExternalUrl("https://support.github.com/contact/account")}
                className="min-h-[42px] px-3.5 py-2 bg-white dark:bg-slate-800 hover:bg-red-100/60 dark:hover:bg-slate-700 text-red-700 dark:text-red-300 border border-red-200 dark:border-red-800 rounded-xl text-xs font-bold flex items-center gap-1.5"
              >
                <ExternalLink size={14} />
                <span>٤. متابعة طلب فك التقييد</span>
              </button>

              {envInfo && (
                <>
                  <button
                    type="button"
                    disabled={Boolean(downloadingLocalTarget)}
                    onClick={() => void handleLocalPackageDownload("android_zip")}
                    className="min-h-[42px] px-3.5 py-2 bg-white dark:bg-slate-800 hover:bg-sky-50 dark:hover:bg-slate-700 text-sky-700 dark:text-sky-300 border border-sky-300 dark:border-sky-700 rounded-xl text-xs font-bold flex items-center gap-1.5 disabled:opacity-50"
                  >
                    {downloadingLocalTarget === "android_zip" ? (
                      <Loader2 size={14} className="animate-spin" />
                    ) : (
                      <Download size={14} />
                    )}
                    <span>تصدير مشروع أندرويد محلياً (ZIP)</span>
                  </button>

                  <button
                    type="button"
                    disabled={Boolean(downloadingLocalTarget)}
                    onClick={() => void handleLocalPackageDownload("ios_zip")}
                    className="min-h-[42px] px-3.5 py-2 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 border border-slate-300 dark:border-slate-600 rounded-xl text-xs font-bold flex items-center gap-1.5 disabled:opacity-50"
                  >
                    {downloadingLocalTarget === "ios_zip" ? (
                      <Loader2 size={14} className="animate-spin" />
                    ) : (
                      <Download size={14} />
                    )}
                    <span>تصدير مشروع آيفون محلياً (ZIP)</span>
                  </button>
                </>
              )}
            </div>
          </div>
        ) : (
          (cloudStatus?.actionsMayBeDisabled ||
            (cloudStatus?.isPrivate && (!cloudStatus.runs || cloudStatus.runs.length === 0))) && (
            <div className="p-4 rounded-xl border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40 space-y-3">
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" size={18} />
                <div className="space-y-1">
                  <div className="text-xs font-bold text-slate-900 dark:text-white">
                    تفعيل البناء السحابي المجاني على GitHub
                  </div>
                  <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
                    المستودع مسجل كـ «خاص (Private)»، وهو ما قد يعطل خوادم البناء المجانية. اضغط الزر أدناه لتحويله إلى «عام (Public)» وتفعيل البناء وبدء استخراج التطبيقات فوراً.
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={isFixingActions || isTogglingVisibility}
                  onClick={() => void handleFixAndEnableActions(true)}
                  className="min-h-[42px] px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 disabled:opacity-50"
                >
                  {isFixingActions ? <Loader2 size={14} className="animate-spin" /> : <Rocket size={14} />}
                  <span>تحويل لعام وتفعيل البناء فوراً</span>
                </button>

                <button
                  type="button"
                  disabled={isFixingActions || isTogglingVisibility}
                  onClick={() => void handleFixAndEnableActions(false)}
                  className="min-h-[42px] px-3.5 py-2 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 border border-slate-300 dark:border-slate-600 rounded-xl text-xs font-bold flex items-center gap-1.5 disabled:opacity-50"
                >
                  {isFixingActions ? <Loader2 size={14} className="animate-spin" /> : <KeyRound size={14} />}
                  <span>تفعيل عبر API مع الإبقاء خاصاً</span>
                </button>
              </div>
            </div>
          )
        )}

        {/* 4 Essential Platform Cards (APK + EXE + IPA + Instant PWA Install) */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {cloudPlatformCards.map((card) => {
            const releaseAsset = latestReleaseAssetByPlatform[card.id];
            const artifact = latestArtifactByPlatform[card.id];
            const activeRun = activeRunByPlatform[card.id];
            const latestRun = latestRunByPlatform[card.id];
            const latestOutcome = getPlatformOutcomeFromRun(latestRun, card.id);
            const showFailedHint = !activeRun && latestOutcome.isFailed;
            const showSuccessHint = !activeRun && latestOutcome.isSuccess;
            const readyNode = releaseAsset ? (
              <span className="inline-flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                <span>ملف مباشر جاهز</span>
                <span aria-hidden="true">·</span>
                <bdi dir="ltr">{formatBytes(releaseAsset.sizeInBytes, digitStyle)}</bdi>
                <span aria-hidden="true">·</span>
                <bdi>{formatDateShort(releaseAsset.createdAt)}</bdi>
              </span>
            ) : artifact ? (
              <span className="inline-flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                <span>حزمة سحابية جاهزة</span>
                <span aria-hidden="true">·</span>
                <bdi dir="ltr">{formatBytes(artifact.sizeInBytes, digitStyle)}</bdi>
                <span aria-hidden="true">·</span>
                <bdi>{formatDateShort(artifact.createdAt)}</bdi>
              </span>
            ) : card.localFileLabel ? (
              card.localFileLabel
            ) : (
              card.idleHint
            );

            return (
              <div
                key={card.id}
                className="p-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-900/40 flex flex-col justify-between gap-4"
              >
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 font-bold text-sm text-slate-900 dark:text-white">
                      {card.icon}
                      <span>{card.title}</span>
                    </div>
                    {showSuccessHint && (
                      <span className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400 flex items-center gap-1 shrink-0">
                        <CheckCircle2 size={12} />
                        <span>آخر بناء ناجح</span>
                      </span>
                    )}
                  </div>

                  <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                    {card.desc}
                  </p>

                  <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                    {readyNode}
                  </div>

                  {showFailedHint && latestRun && (
                    <div className="mt-1.5 p-2 rounded-lg bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-800/60 flex items-center justify-between gap-2 text-[11px] font-bold text-red-700 dark:text-red-300">
                      <span className="flex items-center gap-1 min-w-0 truncate">
                        <XCircle size={13} className="shrink-0" />
                        <span className="truncate">
                          فشل آخر بناء ({formatDateShort(latestRun.updatedAt)})
                          {latestOutcome.failedStepName ? ` · ${latestOutcome.failedStepName}` : ""}
                        </span>
                      </span>
                      <button
                        type="button"
                        onClick={() => handleJumpToFailureDiagnostics(latestRun, latestOutcome.jobId)}
                        className="underline whitespace-nowrap shrink-0 text-[10px]"
                      >
                        قراءة السبب
                      </button>
                    </div>
                  )}

                  {activeRun && (() => {
                    const p = computeCloudRunProgress(activeRun, card.id);
                    const showQueueTip = p.isQueued && p.elapsedSec >= 60;
                    return (
                      <div className={`mt-2 space-y-1.5 p-2.5 rounded-lg ${card.progressBoxClass}`}>
                        <div className={`flex items-center justify-between gap-2 text-[11px] font-bold tabular-nums ${card.progressTextClass}`}>
                          <span className="truncate">{p.stepLabel}</span>
                          <div className="flex items-center gap-1.5 shrink-0">
                            {p.elapsedLabel && (
                              <span className="text-[10px] opacity-80 inline-flex items-center gap-0.5">
                                <Clock size={10} />
                                <bdi dir="ltr">{p.elapsedLabel}</bdi>
                              </span>
                            )}
                            <bdi dir="ltr">{formatDigits(p.percent, digitStyle)}%</bdi>
                          </div>
                        </div>
                        <div className={`w-full h-1.5 rounded-full overflow-hidden ${card.progressTrackClass}`}>
                          <div
                            className={`h-full transition-all duration-500 ${card.progressBarClass} ${p.isQueued ? "animate-pulse" : ""}`}
                            style={{ width: `${Math.max(4, p.percent)}%` }}
                          />
                        </div>
                        {showQueueTip && (
                          <p className="text-[10px] leading-relaxed text-slate-600 dark:text-slate-300">
                            {card.id === "ios"
                              ? "خوادم macOS على GitHub تضع الطلبات في طابور مؤقت عند الضغط. إذا تأخر البدء أكثر من المعتاد اضغط «إيقاف» ثم أعد المحاولة لإلغاء الطابور القديم وبدء بناء جديد."
                              : "بانتظار توفر خادم بناء على GitHub. إذا تأخر البدء اضغط «إيقاف» ثم أعد المحاولة."}
                          </p>
                        )}
                      </div>
                    );
                  })()}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={Boolean(runningTarget) || cloudTriggeringTarget === card.id}
                    onClick={() => void handlePlatformSmartBuild(card.id)}
                    className={`min-h-[44px] flex-1 px-3 py-2 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 disabled:opacity-50 whitespace-nowrap ${card.primaryBtnClass} ${activeRun ? "opacity-90" : ""}`}
                  >
                    {card.isTriggering || activeRun ? (
                      <Loader2 size={15} className="animate-spin" />
                    ) : (
                      <RefreshCw size={15} />
                    )}
                    <span>
                      {activeRun
                        ? computeCloudRunProgress(activeRun, card.id).isQueued
                          ? "في الطابور..."
                          : "قيد البناء..."
                        : card.buildLabel}
                    </span>
                  </button>

                  {activeRun && (
                    <button
                      type="button"
                      disabled={cancellingRunId === activeRun.id}
                      onClick={() => void handleCancelCloudRun(activeRun.id)}
                      title="إيقاف البناء الحالي"
                      className="min-h-[44px] px-3 py-2 bg-red-50 dark:bg-red-950/40 hover:bg-red-100 text-red-700 dark:text-red-300 border border-red-200 dark:border-red-800 rounded-xl text-xs font-bold flex items-center justify-center gap-1 disabled:opacity-50 whitespace-nowrap"
                    >
                      {cancellingRunId === activeRun.id ? (
                        <Loader2 size={14} className="animate-spin" />
                      ) : (
                        <StopCircle size={14} />
                      )}
                      <span>إيقاف</span>
                    </button>
                  )}

                  {releaseAsset ? (
                    <button
                      type="button"
                      disabled={downloadingReleaseAssetId === releaseAsset.id}
                      onClick={() => void handleDownloadCloudReleaseAsset(releaseAsset)}
                      className={`min-h-[44px] px-3.5 py-2 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 whitespace-nowrap disabled:opacity-60 ${card.downloadBtnClass}`}
                    >
                      {downloadingReleaseAssetId === releaseAsset.id ? (
                        <Loader2 size={15} className="animate-spin" />
                      ) : (
                        <Download size={15} />
                      )}
                      <span>{card.downloadLabel}</span>
                    </button>
                  ) : artifact ? (
                    <button
                      type="button"
                      disabled={downloadingArtifactId === artifact.id}
                      onClick={() => void handleDownloadCloudArtifact(artifact)}
                      className={`min-h-[44px] px-3.5 py-2 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 whitespace-nowrap disabled:opacity-60 ${card.downloadBtnClass}`}
                    >
                      {downloadingArtifactId === artifact.id ? (
                        <Loader2 size={15} className="animate-spin" />
                      ) : (
                        <Download size={15} />
                      )}
                      <span>{card.downloadLabel}</span>
                    </button>
                  ) : card.localDownloadTarget ? (
                    <button
                      type="button"
                      disabled={downloadingLocalTarget === card.localDownloadTarget}
                      onClick={() => void handleLocalPackageDownload(card.localDownloadTarget!)}
                      className={`min-h-[44px] px-3.5 py-2 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 whitespace-nowrap disabled:opacity-60 ${card.downloadBtnClass}`}
                    >
                      {downloadingLocalTarget === card.localDownloadTarget ? (
                        <Loader2 size={15} className="animate-spin" />
                      ) : (
                        <Download size={15} />
                      )}
                      <span>{card.downloadLabel}</span>
                    </button>
                  ) : hasCloudRepo && effectiveRepoSlug ? (
                    <button
                      type="button"
                      onClick={() => void openExternalUrl(`https://github.com/${effectiveRepoSlug}/releases`)}
                      className="min-h-[44px] px-3.5 py-2 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 whitespace-nowrap"
                    >
                      <ExternalLink size={14} />
                      <span>التنزيلات</span>
                    </button>
                  ) : null}
                </div>
              </div>
            );
          })}

          {/* Instant App Install on Current Device (PWA) */}
          <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-900/40 flex flex-col justify-between gap-4">
            <div className="space-y-1.5">
              <div className="flex items-center gap-2 font-bold text-sm text-slate-900 dark:text-white">
                <Globe size={18} className="text-sky-600 dark:text-sky-400 shrink-0" />
                <span>التثبيت المباشر على الجهاز (PWA)</span>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                ثبّت التطبيق فوراً على شاشة الهاتف أو الكمبيوتر ليعمل كتطبيق مستقل بدون إنترنت.
              </p>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                {envInfo?.distReady
                  ? `آخر بناء ويب: ${formatDateShort(envInfo.distBuiltAt)}`
                  : "جاهز للتثبيت المباشر"}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <PWAInstallButton variant="compact" />

              <button
                type="button"
                disabled={!envInfo || Boolean(runningTarget)}
                onClick={() => void handleRunBuild("web")}
                className="min-h-[44px] flex-1 px-3 py-2 bg-sky-600 hover:bg-sky-700 text-white rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 disabled:opacity-50 whitespace-nowrap"
              >
                {runningTarget === "web" ? <Loader2 size={15} className="animate-spin" /> : <RefreshCw size={15} />}
                <span>تحديث نسخة الويب</span>
              </button>
            </div>
          </div>
        </div>

        {/* Live Cloud Build Runs & Direct Downloads */}
        {hasCloudRepo && cloudStatus && (
          <div ref={historyRef} className="border-t border-slate-200 dark:border-slate-700 pt-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2 text-xs font-bold text-slate-900 dark:text-white">
                <PackageCheck size={17} className="text-amber-600 dark:text-amber-400 shrink-0" />
                <span>عمليات البناء والملفات الجاهزة ({cloudStatus.repoSlug})</span>
              </div>

              <div className="flex flex-wrap items-center gap-3 text-[11px] font-bold">
                {hasActiveCloudRun && (
                  <span className="text-amber-600 dark:text-amber-400 flex items-center gap-1">
                    <Loader2 size={12} className="animate-spin" />
                    <span>تحديث تلقائي مباشر</span>
                  </span>
                )}
                {lastCloudSyncAt && !hasActiveCloudRun && (
                  <span className="text-[10px] font-normal text-slate-400 tabular-nums">
                    آخر تحديث: {formatDateShort(lastCloudSyncAt)}
                  </span>
                )}
                <button
                  type="button"
                  disabled={Boolean(cleaningScope) || cloudStatusLoading}
                  onClick={() => handleCleanupCloudBuilds("all")}
                  className="px-2.5 py-1 rounded-lg bg-red-50 dark:bg-red-950/40 hover:bg-red-100 dark:hover:bg-red-900/50 text-red-700 dark:text-red-300 border border-red-200 dark:border-red-800/70 flex items-center gap-1 disabled:opacity-50"
                >
                  {cleaningScope === "all" ? (
                    <Loader2 size={12} className="animate-spin" />
                  ) : (
                    <Trash2 size={12} />
                  )}
                  <span>تنظيف الكل والبدء من جديد</span>
                </button>
                <button
                  type="button"
                  disabled={cloudStatusLoading}
                  onClick={() => void refreshCloudBuildStatus(false)}
                  className="text-slate-700 dark:text-slate-200 hover:text-amber-600 flex items-center gap-1 disabled:opacity-50"
                >
                  <RefreshCw size={12} className={cloudStatusLoading ? "animate-spin" : ""} />
                  <span>تحديث</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void openExternalUrl(
                      cloudStatus.releasesUrl || `https://github.com/${cloudStatus.repoSlug}/releases`
                    )
                  }
                  className="text-emerald-700 dark:text-emerald-400 hover:underline flex items-center gap-1"
                >
                  <span>صفحة Releases</span>
                  <ExternalLink size={12} />
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void openExternalUrl(
                      cloudStatus.actionsUrl || `https://github.com/${cloudStatus.repoSlug}/actions`
                    )
                  }
                  className="text-sky-600 dark:text-sky-400 hover:underline flex items-center gap-1"
                >
                  <span>سجل Actions</span>
                  <ExternalLink size={12} />
                </button>
              </div>
            </div>

            {cloudStatus.rateLimited && !isGithubAccountFlagged && (
              <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-[11px] font-bold text-amber-900 dark:text-amber-200 leading-relaxed">
                {cloudStatus.rateLimitMessage}
              </div>
            )}

            {/* Direct Release Installers (.apk / .exe / .ipa / OTA) */}
            {cloudStatus.releaseAssets && cloudStatus.releaseAssets.length > 0 && (
              <div className="space-y-2">
                <div className="text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
                  ملفات التثبيت المباشرة الجاهزة:
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {cloudStatus.releaseAssets.slice(0, 6).map((asset) => (
                    <div
                      key={`rel-${asset.id}`}
                      className="flex items-center justify-between gap-2 p-3 rounded-xl bg-slate-50 dark:bg-slate-900/50 border border-emerald-200 dark:border-emerald-800/60"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-slate-900 dark:text-white truncate">
                          {asset.name}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                          {asset.tagName ? `${asset.tagName} · ` : ""}
                          {formatBytes(asset.sizeInBytes, digitStyle)} · {formatDateShort(asset.createdAt)}
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={downloadingReleaseAssetId === asset.id}
                        onClick={() => void handleDownloadCloudReleaseAsset(asset)}
                        className="min-h-[38px] px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-bold flex items-center gap-1.5 shrink-0 disabled:opacity-60"
                      >
                        {downloadingReleaseAssetId === asset.id ? (
                          <Loader2 size={14} className="animate-spin" />
                        ) : (
                          <Download size={14} />
                        )}
                        <span>تنزيل</span>
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Downloadable Workflow Artifacts (ZIP fallback builds) */}
            {availableArtifacts.length > 0 && (
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-[11px] font-bold text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
                    <Archive size={13} className="text-sky-600 dark:text-sky-400" />
                    <span>حزم البناء الاحتياطية (Artifacts ZIP):</span>
                  </div>
                  <button
                    type="button"
                    disabled={Boolean(cleaningScope)}
                    onClick={() => handleCleanupCloudBuilds("artifacts")}
                    className="px-2 py-1 rounded-lg bg-red-50 dark:bg-red-950/30 hover:bg-red-100 text-red-700 dark:text-red-300 border border-red-200 dark:border-red-800/60 text-[10px] font-bold flex items-center gap-1 disabled:opacity-50"
                  >
                    {cleaningScope === "artifacts" ? (
                      <Loader2 size={11} className="animate-spin" />
                    ) : (
                      <Trash2 size={11} />
                    )}
                    <span>تنظيف الحزم</span>
                  </button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {availableArtifacts.slice(0, 4).map((art) => (
                    <div
                      key={`art-${art.id}`}
                      className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-700"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-slate-800 dark:text-slate-100 truncate">
                          {art.name}
                        </div>
                        <div className="text-[10px] text-slate-500 dark:text-slate-400 tabular-nums">
                          {formatBytes(art.sizeInBytes, digitStyle)} · {formatDateShort(art.createdAt)}
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={downloadingArtifactId === art.id}
                        onClick={() => void handleDownloadCloudArtifact(art)}
                        className="min-h-[34px] px-2.5 py-1 bg-white dark:bg-slate-800 hover:bg-sky-50 dark:hover:bg-sky-950/30 text-sky-700 dark:text-sky-300 border border-sky-200 dark:border-sky-800 rounded-lg text-[11px] font-bold flex items-center gap-1 shrink-0 disabled:opacity-60"
                      >
                        {downloadingArtifactId === art.id ? (
                          <Loader2 size={12} className="animate-spin" />
                        ) : (
                          <Download size={12} />
                        )}
                        <span>تنزيل</span>
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Recent Workflow Runs with Filter Tabs, Live Cancel & Retry */}
            {cloudStatus.runs.length > 0 ? (
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-[11px] font-bold text-slate-600 dark:text-slate-300">
                    سجل مهام البناء السحابي:
                  </div>
                  <div className="flex flex-wrap items-center gap-1 text-[10px] font-bold">
                    {cloudStatus.runs.some((r) => {
                      const wf = `${r.workflowPath || ""} ${r.name || ""}`.toLowerCase();
                      return !wf.includes("build-all") && (wf.includes("android") || wf.includes("apk"));
                    }) && (
                      <button
                        type="button"
                        disabled={Boolean(cleaningScope)}
                        onClick={() => handleCleanupCloudBuilds("android_runs")}
                        title="حذف عمليات Build Android APK & OTA Package والوسوم المرتبطة بها"
                        className="px-2 py-1 rounded-lg bg-red-50 dark:bg-red-950/30 hover:bg-red-100 text-red-700 dark:text-red-300 border border-red-200 dark:border-red-800/60 flex items-center gap-1 disabled:opacity-50 ml-1"
                      >
                        {cleaningScope === "android_runs" ? (
                          <Loader2 size={11} className="animate-spin" />
                        ) : (
                          <Trash2 size={11} />
                        )}
                        <span>تنظيف Android</span>
                      </button>
                    )}
                    {cloudStatus.runs.some((r) => {
                      const wf = `${r.workflowPath || ""} ${r.name || ""}`.toLowerCase();
                      return !wf.includes("build-all") && (wf.includes("ios") || wf.includes("ipa"));
                    }) && (
                      <button
                        type="button"
                        disabled={Boolean(cleaningScope)}
                        onClick={() => handleCleanupCloudBuilds("ios_runs")}
                        title="حذف عمليات بناء الآيفون (iOS IPA) والوسوم المرتبطة بها"
                        className="px-2 py-1 rounded-lg bg-red-50 dark:bg-red-950/30 hover:bg-red-100 text-red-700 dark:text-red-300 border border-red-200 dark:border-red-800/60 flex items-center gap-1 disabled:opacity-50 ml-1"
                      >
                        {cleaningScope === "ios_runs" ? (
                          <Loader2 size={11} className="animate-spin" />
                        ) : (
                          <Trash2 size={11} />
                        )}
                        <span>تنظيف iOS</span>
                      </button>
                    )}
                    {(
                      [
                        { id: "all", label: "الكل", count: runFilterCounts.all },
                        { id: "active", label: "النشطة", count: runFilterCounts.active },
                        { id: "failed", label: "الفاشلة", count: runFilterCounts.failed },
                        { id: "success", label: "المكتملة", count: runFilterCounts.success },
                      ] as const
                    ).map((tab) => (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setRunFilter(tab.id)}
                        className={`px-2 py-1 rounded-lg border transition tabular-nums ${
                          runFilter === tab.id
                            ? "bg-amber-600 text-white border-amber-600"
                            : "bg-slate-50 dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-amber-400"
                        }`}
                      >
                        {tab.label} ({formatDigits(tab.count, digitStyle)})
                      </button>
                    ))}
                  </div>
                </div>

                {visibleRuns.length === 0 ? (
                  <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-900/40 text-[11px] text-slate-500 dark:text-slate-400 text-center">
                    لا توجد مهام مطابقة لهذا التصنيف.
                  </div>
                ) : (
                  <div className="divide-y divide-slate-200 dark:divide-slate-700 border border-slate-200 dark:border-slate-700 rounded-xl overflow-hidden bg-slate-50/40 dark:bg-slate-900/40">
                    {visibleRuns.map((run) => {
                      const isRunning = isRunActiveState(run);
                      const isSuccess = isRunSuccessState(run);
                      const isFailed = isRunFailedState(run);
                      const progress = computeCloudRunProgress(run);
                      return (
                        <div key={run.id} className="p-3 space-y-2">
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                            <div className="flex items-center gap-2 min-w-0">
                            {isRunning ? (
                              <Loader2 size={16} className="animate-spin text-amber-600 shrink-0" />
                            ) : isSuccess ? (
                              <CheckCircle2 size={16} className="text-emerald-600 shrink-0" />
                            ) : (
                              <XCircle size={16} className="text-red-500 shrink-0" />
                            )}
                            <div className="min-w-0">
                              <div className="text-xs font-bold text-slate-900 dark:text-white truncate">
                                {run.name}
                              </div>
                              <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                                {isRunning
                                  ? `${progress.stepLabel} (${formatDigits(progress.percent, digitStyle)}%)${progress.elapsedLabel ? ` · منذ ${progress.elapsedLabel}` : ""}`
                                  : isSuccess
                                    ? "اكتمل البناء بنجاح"
                                    : run.conclusion === "cancelled"
                                      ? "تم إيقاف البناء"
                                      : `فشل البناء (${run.conclusion || run.status})`}
                                {" · "}
                                {formatDateShort(run.updatedAt)}
                              </div>
                              {run.jobs && run.jobs.length > 1 && (
                                <div className="flex flex-wrap items-center gap-1.5 mt-1">
                                  {run.jobs.map((job) => {
                                    const jobOk = job.status === "completed" && job.conclusion === "success";
                                    const jobCancelled =
                                      job.status === "completed" && job.conclusion === "cancelled";
                                    const jobFail =
                                      job.status === "completed" &&
                                      Boolean(job.conclusion) &&
                                      job.conclusion !== "success" &&
                                      job.conclusion !== "skipped" &&
                                      job.conclusion !== "cancelled";
                                    const jobRunning = job.status === "in_progress" || job.status === "queued";
                                    return (
                                      <button
                                        key={job.id}
                                        type="button"
                                        onClick={() =>
                                          void handleInspectCloudRun(run, {
                                            jobId: job.id,
                                            forceReload: selectedDiagJobIdMap[run.id] !== job.id,
                                          })
                                        }
                                        className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold border transition ${
                                          jobOk
                                            ? "bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800/60"
                                            : jobCancelled
                                              ? "bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800/60 hover:bg-amber-100"
                                              : jobFail
                                                ? "bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300 border-red-200 dark:border-red-800/60 hover:bg-red-100"
                                                : jobRunning
                                                  ? "bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800/60"
                                                  : "bg-slate-100 dark:bg-slate-800 text-slate-500 border-slate-200 dark:border-slate-700"
                                        }`}
                                      >
                                        <span>{formatJobPlatformShortLabel(job)}</span>
                                        <span>{jobOk ? "✓" : jobCancelled ? "⊘" : jobFail ? "✗" : jobRunning ? "…" : "—"}</span>
                                      </button>
                                    );
                                  })}
                                </div>
                              )}
                            </div>
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            {isRunning && (
                              <button
                                type="button"
                                disabled={cancellingRunId === run.id}
                                onClick={() => void handleCancelCloudRun(run.id)}
                                className="px-2.5 py-1.5 rounded-lg bg-red-50 dark:bg-red-950/40 hover:bg-red-100 text-red-700 dark:text-red-300 border border-red-200 dark:border-red-800 text-[11px] font-bold flex items-center gap-1 disabled:opacity-50"
                              >
                                {cancellingRunId === run.id ? (
                                  <Loader2 size={12} className="animate-spin" />
                                ) : (
                                  <StopCircle size={12} />
                                )}
                                <span>إيقاف</span>
                              </button>
                            )}

                            {isFailed && (
                              <>
                                <button
                                  type="button"
                                  disabled={diagLoadingRunId === run.id}
                                  onClick={() => void handleInspectCloudRun(run)}
                                  className="px-2.5 py-1.5 rounded-lg bg-red-50 dark:bg-red-950/40 hover:bg-red-100 text-red-700 dark:text-red-300 border border-red-200 dark:border-red-800 text-[11px] font-bold flex items-center gap-1 disabled:opacity-50"
                                >
                                  {diagLoadingRunId === run.id ? (
                                    <Loader2 size={12} className="animate-spin" />
                                  ) : (
                                    <FileText size={12} />
                                  )}
                                  <span>{openDiagRunId === run.id ? "إخفاء الخطأ" : "قراءة سبب الفشل"}</span>
                                </button>

                                <button
                                  type="button"
                                  disabled={Boolean(cloudTriggeringTarget)}
                                  onClick={() => void handleRetryCloudRun(run)}
                                  className="px-2.5 py-1.5 rounded-lg bg-amber-50 dark:bg-amber-950/40 hover:bg-amber-100 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800 text-[11px] font-bold flex items-center gap-1 disabled:opacity-50"
                                >
                                  <RefreshCw size={12} />
                                  <span>إعادة</span>
                                </button>
                              </>
                            )}

                            {!isFailed && !isRunning && (
                              <button
                                type="button"
                                disabled={diagLoadingRunId === run.id}
                                onClick={() => void handleInspectCloudRun(run)}
                                className="px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 text-[11px] font-bold flex items-center gap-1 disabled:opacity-50"
                              >
                                {diagLoadingRunId === run.id ? (
                                  <Loader2 size={12} className="animate-spin" />
                                ) : (
                                  <FileText size={12} />
                                )}
                                <span>{openDiagRunId === run.id ? "إخفاء السجل" : "قراءة السجل"}</span>
                              </button>
                            )}

                            <button
                              type="button"
                              onClick={() => void openExternalUrl(run.htmlUrl)}
                              title="فتح في GitHub"
                              className="px-2 py-1.5 text-[11px] font-bold text-slate-500 dark:text-slate-400 hover:text-amber-600 flex items-center gap-1"
                            >
                              <ExternalLink size={12} />
                            </button>
                          </div>
                        </div>

                        {isRunning && (
                          <div className="w-full h-1.5 bg-slate-200 dark:bg-slate-700 rounded-full overflow-hidden">
                            <div
                              className="h-full bg-amber-600 transition-all duration-300 rounded-full"
                              style={{ width: `${progress.percent}%` }}
                            />
                          </div>
                        )}

                        {openDiagRunId === run.id && (
                          <div className="mt-2 p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950/70 space-y-2.5">
                            {diagLoadingRunId === run.id ? (
                              <div className="flex items-center gap-2 text-xs font-bold text-slate-600 dark:text-slate-300 py-2">
                                <Loader2 size={15} className="animate-spin text-amber-600" />
                                <span>جاري سحب سجل البناء من GitHub وتحليل الخطأ...</span>
                              </div>
                            ) : diagErrorMap[run.id] ? (
                              <div className="flex items-center justify-between gap-2 text-xs font-bold text-red-700 dark:text-red-300">
                                <span>{diagErrorMap[run.id]}</span>
                                <button
                                  type="button"
                                  onClick={() => void openExternalUrl(run.htmlUrl)}
                                  className="underline whitespace-nowrap shrink-0"
                                >
                                  فتح GitHub
                                </button>
                              </div>
                            ) : diagResultMap[run.id] ? (() => {
                              const diag = diagResultMap[run.id];
                              const linesToShow =
                                diag.errorLines.length > 0
                                  ? diag.errorLines.join("\n")
                                  : diag.logTail || "لا توجد تفاصيل إضافية متاحة لهذا التشغيل.";
                              return (
                                <div className="space-y-2.5">
                                  <div className="flex flex-wrap items-start justify-between gap-2">
                                    <div className="space-y-0.5">
                                      <div className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                                        {diag.conclusion === "success" ? (
                                          <CheckCircle2 size={14} className="text-emerald-600 shrink-0" />
                                        ) : (
                                          <AlertTriangle size={14} className="text-red-600 dark:text-red-400 shrink-0" />
                                        )}
                                        <span>{diag.diagnosisTitleAr}</span>
                                      </div>
                                      {(diag.failedJobName || diag.failedStepName) && (
                                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                                          {diag.failedJobName ? `المهمة: ${diag.failedJobName}` : ""}
                                          {diag.failedJobName && diag.failedStepName ? " · " : ""}
                                          {diag.failedStepName ? `الخطوة: ${diag.failedStepName}` : ""}
                                        </div>
                                      )}
                                    </div>

                                    <button
                                      type="button"
                                      onClick={() => void handleCopyDiagLog(run.id, diag)}
                                      className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-[11px] font-bold flex items-center gap-1"
                                    >
                                      {copiedLogRunId === run.id ? (
                                        <>
                                          <Check size={12} className="text-emerald-600" />
                                          <span>تم النسخ</span>
                                        </>
                                      ) : (
                                        <>
                                          <Copy size={12} />
                                          <span>نسخ الخطأ</span>
                                        </>
                                      )}
                                    </button>
                                  </div>

                                  {diag.jobs && diag.jobs.length > 1 && (
                                    <div className="flex flex-wrap items-center gap-1.5 pb-1 border-b border-slate-200 dark:border-slate-800">
                                      {diag.jobs.map((job) => {
                                        const isSelected =
                                          selectedDiagJobIdMap[run.id] === job.id ||
                                          (!selectedDiagJobIdMap[run.id] && diag.failedJobName === job.name);
                                        const jobOk = job.status === "completed" && job.conclusion === "success";
                                        const jobCancelled =
                                          job.status === "completed" && job.conclusion === "cancelled";
                                        const jobFail =
                                          job.status === "completed" &&
                                          Boolean(job.conclusion) &&
                                          job.conclusion !== "success" &&
                                          job.conclusion !== "skipped" &&
                                          job.conclusion !== "cancelled";
                                        return (
                                          <button
                                            key={`diag-job-${job.id}`}
                                            type="button"
                                            onClick={() =>
                                              void handleInspectCloudRun(run, {
                                                jobId: job.id,
                                                forceReload: true,
                                              })
                                            }
                                            className={`px-2 py-1 rounded-lg text-[10px] font-bold border flex items-center gap-1 transition ${
                                              isSelected
                                                ? "ring-2 ring-amber-500/70 border-amber-500 "
                                                : ""
                                            }${
                                              jobOk
                                                ? "bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800/60"
                                                : jobCancelled
                                                  ? "bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800/60"
                                                  : jobFail
                                                    ? "bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300 border-red-200 dark:border-red-800/60"
                                                    : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700"
                                            }`}
                                          >
                                            <span>{formatJobPlatformShortLabel(job)}</span>
                                            <span>
                                              {jobOk
                                                ? "نجح ✓"
                                                : jobCancelled
                                                  ? "ملغى ⊘"
                                                  : jobFail
                                                    ? "فشل ✗"
                                                    : job.conclusion === "skipped"
                                                      ? "تُخطي"
                                                      : job.status}
                                            </span>
                                          </button>
                                        );
                                      })}
                                    </div>
                                  )}

                                  <p className="text-[11px] text-slate-700 dark:text-slate-300 leading-relaxed">
                                    {diag.diagnosisAr}
                                  </p>
                                  <div className="p-2.5 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 text-[11px] font-bold text-amber-900 dark:text-amber-200 leading-relaxed">
                                    الحل المقترح: {diag.solutionAr}
                                  </div>

                                  <pre
                                    dir="ltr"
                                    className="rounded-lg bg-slate-950 text-slate-200 p-3 text-[10px] font-mono max-h-48 overflow-auto whitespace-pre-wrap break-words border border-slate-800"
                                  >
                                    {linesToShow}
                                  </pre>
                                </div>
                              );
                            })() : null}
                          </div>
                        )}
                        </div>
                      );
                    })}
                  </div>
                )}

                {filteredRuns.length > 5 && (
                  <button
                    type="button"
                    onClick={() => setShowAllRuns((v) => !v)}
                    className="w-full py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/40 hover:bg-slate-100 dark:hover:bg-slate-800 text-[11px] font-bold text-slate-700 dark:text-slate-300 flex items-center justify-center gap-1 transition"
                  >
                    {showAllRuns ? (
                      <>
                        <ChevronUp size={14} />
                        <span>عرض أحدث ٥ مهام فقط</span>
                      </>
                    ) : (
                      <>
                        <ChevronDown size={14} />
                        <span>عرض جميع المهام ({formatDigits(filteredRuns.length, digitStyle)})</span>
                      </>
                    )}
                  </button>
                )}
              </div>
            ) : (
              !isGithubAccountFlagged &&
              (!cloudStatus.releaseAssets || cloudStatus.releaseAssets.length === 0) && (
                <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-900/40 text-xs text-slate-500 dark:text-slate-400">
                  لا توجد عمليات بناء سابقة بعد. اضغط على أي منصة أعلاه (مثل «تحويل وبناء APK») وسيظهر التقدم ورابط التنزيل هنا تلقائياً.
                </div>
              )
            )}
          </div>
        )}
      </section>
      )}

      {/* Section 3: Essential GitHub Connection & Version Controls (AI Studio Only) */}
      {showBuildTools && (
      <section
        ref={advancedRef}
        className="bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 overflow-hidden"
      >
        <button
          type="button"
          onClick={() => setShowAdvanced((v) => !v)}
          className="w-full p-5 flex items-center justify-between gap-3 text-right hover:bg-slate-50 dark:hover:bg-slate-800/70 transition"
        >
          <div className="flex items-center gap-2.5">
            <SlidersHorizontal size={18} className="text-slate-600 dark:text-slate-300 shrink-0" />
            <div>
              <div className="text-sm font-bold text-slate-900 dark:text-white">
                إعدادات الربط بـ GitHub ورقم الإصدار
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                {!hasCloudCredentials
                  ? "إدخال رمز GitHub وتحديد المستودع"
                  : isGithubAccountFlagged
                    ? `يتطلب تبديل رمز GitHub · (${effectiveRepoSlug || "مقيّد"})`
                    : `مرتبط بـ (${effectiveRepoSlug || "GitHub"}) · الإصدار الموحّد v${formatDigits(effectiveCurrentVersion, digitStyle)}`}
              </div>
            </div>
          </div>
          {showAdvanced ? (
            <ChevronUp size={18} className="text-slate-500 shrink-0" />
          ) : (
            <ChevronDown size={18} className="text-slate-500 shrink-0" />
          )}
        </button>

        {showAdvanced && (
          <div className="p-5 md:p-6 pt-2 border-t border-slate-200 dark:border-slate-700 space-y-6">
            {/* Sub-section A: GitHub Token & Repo Setup */}
            <div className="space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="space-y-0.5">
                  <h4 className="text-xs md:text-sm font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                    <KeyRound size={15} className="text-amber-600 dark:text-amber-400 shrink-0" />
                    <span>بيانات الاتصال بـ GitHub</span>
                  </h4>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    أنشئ رمزاً بصلاحية repo + workflow ثم الصقه واضغط «فحص وحفظ الرمز السحابي».
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() =>
                    void openExternalUrl(
                      "https://github.com/settings/tokens/new?scopes=repo,workflow&description=Andrew-Tailor-Cloud-Build"
                    )
                  }
                  className="min-h-[38px] px-3 py-1.5 bg-slate-100 dark:bg-slate-900 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded-xl text-[11px] font-bold flex items-center gap-1.5 whitespace-nowrap shrink-0"
                >
                  <ExternalLink size={13} />
                  <span>١. إنشاء رمز GitHub جديد</span>
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center justify-between gap-1">
                    <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300">
                      ٢. الصق رمز الدخول السحابي (GitHub Token) *
                    </label>
                  </div>
                  <div className="relative flex items-center">
                    <input
                      ref={tokenInputRef}
                      type={showTokenText ? "text" : "password"}
                      dir="ltr"
                      autoComplete="off"
                      value={cloudToken}
                      onChange={(e) => handleTokenInputChange(e.target.value)}
                      placeholder={serverVaultMasked ? `محفوظ ومشفّر (${serverVaultMasked})` : ""}
                      className="w-full px-3 py-2.5 pl-16 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-mono text-slate-800 dark:text-white outline-none focus:border-amber-500"
                    />
                    <div className="absolute left-1.5 flex items-center gap-1">
                      {(cloudToken.trim() || serverVaultConfigured) && (
                        <button
                          type="button"
                          onClick={() => {
                            setCloudToken("");
                            setCloudVerified(null);
                            setCloudStatus(null);
                            setServerVaultConfigured(false);
                            setServerVaultMasked("");
                            setTokenEncryptedStatus("idle");
                            void clearEncryptedClientToken();
                            void clearTokenFromServerVault();
                            updatePreference({ githubWorkflowToken: "", githubRepoSlug: "" });
                          }}
                          title="مسح الرمز المخصص"
                          className="p-1.5 text-slate-400 hover:text-red-600 rounded-lg"
                        >
                          <X size={14} />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setShowTokenText((v) => !v)}
                        title={showTokenText ? "إخفاء الرمز" : "إظهار الرمز"}
                        className="p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 rounded-lg"
                      >
                        {showTokenText ? <EyeOff size={14} /> : <Eye size={14} />}
                      </button>
                    </div>
                  </div>
                  <p className="text-[10px] text-slate-500 dark:text-slate-400 flex items-center gap-1 flex-wrap">
                    <Lock size={10} className="text-emerald-600 dark:text-emerald-400 shrink-0" />
                    <span>
                      {tokenEncryptedStatus === "saving"
                        ? "جاري تشفير الرمز وحفظه بأمان..."
                        : tokenEncryptedStatus === "saved" || serverVaultConfigured
                          ? "الرمز محفوظ ومشفّر تلقائياً بتشفير AES-256-GCM عند أي تعديل."
                          : tokenEncryptedStatus === "error"
                            ? "تعذر التشفير المحلي — تأكد من دعم المتصفح ثم اضغط فحص وحفظ."
                            : "يتم تشفير الرمز وحفظه تلقائياً بتشفير AES-256-GCM عند أي تعديل."}
                    </span>
                  </p>
                </div>

                <div className="space-y-1">
                  <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300">
                    اسم المستودع على GitHub (اختياري)
                  </label>
                  <input
                    type="text"
                    dir="ltr"
                    value={formData.githubRepoSlug || ""}
                    onChange={(e) => updatePreference({ githubRepoSlug: e.target.value })}
                    placeholder="andrew-tailor-app أو username/andrew-tailor-app"
                    className="w-full px-3 py-2.5 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-mono text-slate-800 dark:text-white outline-none focus:border-amber-500"
                  />
                </div>
              </div>

              {cloudVerified && (
                <div
                  className={`p-2.5 rounded-xl border text-[11px] font-bold flex items-center gap-2 ${
                    cloudVerified.accountFlagged
                      ? "bg-amber-50 dark:bg-amber-950/30 border-amber-300 dark:border-amber-700 text-amber-900 dark:text-amber-200"
                      : "bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200"
                  }`}
                >
                  {cloudVerified.accountFlagged ? (
                    <AlertTriangle size={15} className="shrink-0 text-amber-600 dark:text-amber-400" />
                  ) : (
                    <CheckCircle2 size={15} className="shrink-0" />
                  )}
                  <span>{cloudVerified.message}</span>
                </div>
              )}

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={verifyingToken}
                  onClick={() => void handleVerifyAndSaveCloudToken()}
                  className="min-h-[40px] px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 disabled:opacity-60 whitespace-nowrap"
                >
                  {verifyingToken ? <Loader2 size={14} className="animate-spin" /> : <CheckCircle2 size={14} />}
                  <span>فحص وحفظ الرمز السحابي</span>
                </button>

                <button
                  type="button"
                  disabled={Boolean(cloudTriggeringTarget)}
                  onClick={() => void handleCloudBuildTarget("sync_only")}
                  className="min-h-[40px] px-3.5 py-2 bg-slate-900 hover:bg-slate-800 dark:bg-slate-700 dark:hover:bg-slate-600 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 disabled:opacity-60 whitespace-nowrap"
                >
                  {cloudTriggeringTarget === "sync_only" ? (
                    <Loader2 size={14} className="animate-spin" />
                  ) : (
                    <UploadCloud size={14} />
                  )}
                  <span>مزامنة الكود إلى GitHub فقط</span>
                </button>

                {cloudStatus && (
                  <button
                    type="button"
                    disabled={isTogglingVisibility || isFixingActions}
                    onClick={() => void handleToggleRepoVisibility(!cloudStatus.isPrivate)}
                    className="min-h-[40px] px-3.5 py-2 bg-slate-100 dark:bg-slate-900 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-bold flex items-center gap-1.5 disabled:opacity-50 whitespace-nowrap"
                  >
                    {isTogglingVisibility ? (
                      <Loader2 size={13} className="animate-spin" />
                    ) : cloudStatus.isPrivate ? (
                      <Unlock size={13} />
                    ) : (
                      <Lock size={13} />
                    )}
                    <span>{cloudStatus.isPrivate ? "تحويل المستودع إلى عام" : "تحويل المستودع إلى خاص"}</span>
                  </button>
                )}
              </div>
            </div>

            {/* Sub-section B: Unified Multi-Platform Versioning & Manual Bump */}
            <div className="border-t border-slate-200 dark:border-slate-700 pt-5 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="space-y-0.5">
                  <div className="text-xs md:text-sm font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                    <span>رقم الإصدار الموحّد في جميع المنصات</span>
                    {versionSnapshot?.swCacheVersion ? (
                      <span className="text-[10px] font-mono text-amber-700 dark:text-amber-400" dir="ltr">
                        (SW v{formatDigits(versionSnapshot.swCacheVersion, digitStyle)})
                      </span>
                    ) : null}
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                    يُوحَّد ويُرفع تلقائياً مع كل بناء، كما يمكنك ترقية الرقم يدوياً قبل المزامنة إلى GitHub.
                  </p>
                </div>

                {envInfo && (
                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    {(
                      [
                        { id: "patch", label: "فرعي +0.0.1" },
                        { id: "minor", label: "متوسط +0.1.0" },
                        { id: "major", label: "رئيسي +1.0.0" },
                      ] as const
                    ).map((btn) => (
                      <button
                        key={btn.id}
                        type="button"
                        disabled={Boolean(bumpingVersion) || Boolean(runningTarget) || Boolean(cloudTriggeringTarget)}
                        onClick={() => void handleBumpUnifiedVersion(btn.id)}
                        className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 hover:bg-amber-50 dark:hover:bg-amber-950/30 hover:border-amber-300 text-[10px] font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1 disabled:opacity-50 transition tabular-nums"
                      >
                        {bumpingVersion === btn.id ? (
                          <Loader2 size={11} className="animate-spin text-amber-600" />
                        ) : (
                          <RefreshCw size={11} className="text-amber-600" />
                        )}
                        <span>{formatDigits(btn.label, digitStyle)}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {isLocalSourceBehind && (
                <div className="p-3 rounded-xl border border-amber-200 dark:border-amber-800 bg-amber-50/80 dark:bg-amber-950/30 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-[11px]">
                  <div className="text-amber-900 dark:text-amber-200 font-bold leading-relaxed flex items-start gap-2">
                    <AlertTriangle size={14} className="shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
                    <span>
                      ملفات الكود المحلي على <span dir="ltr" className="font-mono">v{formatDigits(versionSnapshot?.version || "", digitStyle)}</span> بينما الإصدار الفعّال / المنشور هو <span dir="ltr" className="font-mono">v{formatDigits(highestKnownVersion, digitStyle)}</span>.
                    </span>
                  </div>
                  {envInfo && (
                    <button
                      type="button"
                      disabled={Boolean(bumpingVersion) || Boolean(runningTarget) || Boolean(cloudTriggeringTarget)}
                      onClick={() => void handleSyncUnifiedVersionToReal()}
                      className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-bold flex items-center justify-center gap-1.5 shrink-0 disabled:opacity-50 transition"
                    >
                      {bumpingVersion ? (
                        <Loader2 size={12} className="animate-spin" />
                      ) : (
                        <RefreshCw size={12} />
                      )}
                      <span>مزامنة إلى v{formatDigits(highestKnownVersion, digitStyle)}</span>
                    </button>
                  )}
                </div>
              )}

              {versionBanner && (
                <div
                  className={`p-2.5 rounded-xl border text-[11px] font-bold flex items-center gap-2 ${
                    versionBanner.ok
                      ? "bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200"
                      : "bg-red-50 dark:bg-red-950/30 border-red-200 dark:border-red-800 text-red-800 dark:text-red-200"
                  }`}
                >
                  {versionBanner.ok ? <CheckCircle2 size={14} className="shrink-0" /> : <AlertTriangle size={14} className="shrink-0" />}
                  <span>{versionBanner.text}</span>
                </div>
              )}

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] tabular-nums text-slate-600 dark:text-slate-300 p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-900/40">
                <div>
                  <span className="block text-slate-400">الويب / PWA</span>
                  <span className="font-mono font-bold text-slate-900 dark:text-white" dir="ltr">
                    v{formatDigits(versionSnapshot?.platforms.web || effectiveCurrentVersion, digitStyle)}
                  </span>
                  {isLocalSourceBehind && effectiveCurrentVersion !== (versionSnapshot?.platforms.web || "") && (
                    <span className="block text-[9px] text-emerald-600 dark:text-emerald-400 font-bold" dir="ltr">
                      OTA: v{formatDigits(effectiveCurrentVersion, digitStyle)}
                    </span>
                  )}
                </div>
                <div>
                  <span className="block text-slate-400">أندرويد APK</span>
                  <span className="font-mono font-bold text-slate-900 dark:text-white" dir="ltr">
                    v{formatDigits(versionSnapshot?.platforms.androidVersion || effectiveCurrentVersion, digitStyle)}
                    {versionSnapshot?.platforms.androidCode
                      ? ` (#${formatDigits(versionSnapshot.platforms.androidCode, digitStyle)})`
                      : nativeBuildCode
                        ? ` (#${formatDigits(nativeBuildCode, digitStyle)})`
                        : ""}
                  </span>
                </div>
                <div>
                  <span className="block text-slate-400">ويندوز EXE</span>
                  <span className="font-mono font-bold text-slate-900 dark:text-white" dir="ltr">
                    v{formatDigits(versionSnapshot?.platforms.electron || effectiveCurrentVersion, digitStyle)}
                  </span>
                </div>
                <div>
                  <span className="block text-slate-400">آيفون IPA</span>
                  <span className="font-mono font-bold text-slate-900 dark:text-white" dir="ltr">
                    v{formatDigits(versionSnapshot?.platforms.iosVersion || effectiveCurrentVersion, digitStyle)}
                    {versionSnapshot?.platforms.iosBuildNumber
                      ? ` (#${formatDigits(versionSnapshot.platforms.iosBuildNumber, digitStyle)})`
                      : nativeBuildCode
                        ? ` (#${formatDigits(nativeBuildCode, digitStyle)})`
                        : ""}
                  </span>
                </div>
              </div>
            </div>

            {/* Sub-section D: Direct Offline Source & Platform Package Exports */}
            {envInfo && (
              <div className="border-t border-slate-200 dark:border-slate-700 pt-5 space-y-2.5">
                <div className="space-y-0.5">
                  <div className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                    <Archive size={14} className="text-sky-600 dark:text-sky-400 shrink-0" />
                    <span>تصدير حزم المشاريع محلياً (ZIP)</span>
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                    تنزيل حزم الكود والملفات الجاهزة لكل بيئة للبناء المحلي في Android Studio أو Xcode أو Electron.
                  </p>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-2">
                  {(
                    [
                      { id: "android_zip", label: "مشروع أندرويد" },
                      { id: "ios_zip", label: "مشروع آيفون" },
                      { id: "windows_zip", label: "مشروع ويندوز" },
                      { id: "web_zip", label: "حزمة الويب" },
                      { id: "full_source_zip", label: "الكود الكامل" },
                    ] as const
                  ).map((pkg) => (
                    <button
                      key={pkg.id}
                      type="button"
                      disabled={Boolean(downloadingLocalTarget)}
                      onClick={() => void handleLocalPackageDownload(pkg.id)}
                      className="min-h-[38px] px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 hover:bg-sky-50 dark:hover:bg-sky-950/30 hover:border-sky-300 text-[11px] font-bold text-slate-700 dark:text-slate-200 flex items-center justify-center gap-1.5 disabled:opacity-50 transition whitespace-nowrap"
                    >
                      {downloadingLocalTarget === pkg.id ? (
                        <Loader2 size={13} className="animate-spin text-sky-600 shrink-0" />
                      ) : (
                        <Download size={13} className="text-sky-600 dark:text-sky-400 shrink-0" />
                      )}
                      <span>{pkg.label}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </section>
      )}
    </div>
  );
};

export default PlatformUpdatesSettingsTab;
