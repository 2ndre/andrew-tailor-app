import fs from "fs";
import path from "path";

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
  updatedFiles: string[];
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

export function parseSemver(raw?: string | null): [number, number, number] {
  const m = extractSemverFromTag(raw).match(/^(\d+)\.(\d+)\.(\d+)$/);
  if (!m) return [0, 0, 0];
  return [
    Math.max(0, Number(m[1]) || 0),
    Math.max(0, Number(m[2]) || 0),
    Math.max(0, Number(m[3]) || 0),
  ];
}

export function formatSemver(parts: [number, number, number]): string {
  return `${parts[0]}.${parts[1]}.${parts[2]}`;
}

export function compareSemverNumbers(a: string, b: string): number {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  for (let i = 0; i < 3; i++) {
    if (pa[i] !== pb[i]) return pa[i] > pb[i] ? 1 : -1;
  }
  return 0;
}

export function computeBuildCodeFromSemver(
  parts: [number, number, number],
  minBuildCode = 0
): number {
  const encoded = parts[0] * 10000 + parts[1] * 100 + parts[2];
  return Math.max(encoded, minBuildCode);
}

function readSafe(filePath: string): string {
  try {
    return fs.existsSync(filePath) ? fs.readFileSync(filePath, "utf8") : "";
  } catch {
    return "";
  }
}

export function getMultiPlatformVersions(
  cwd: string = process.cwd()
): MultiPlatformVersionSnapshot {
  const pkgPath = path.join(cwd, "package.json");
  const otaSvcPath = path.join(cwd, "services", "otaUpdateService.ts");
  const gradlePath = path.join(cwd, "android", "app", "build.gradle");
  const pbxprojPath = path.join(cwd, "ios", "App", "App.xcodeproj", "project.pbxproj");
  const swPath = path.join(cwd, "public", "sw.js");
  const versionJsonPath = path.join(cwd, "public", "version.json");

  let vJson: any = {};
  try {
    vJson = JSON.parse(readSafe(versionJsonPath) || "{}");
  } catch {}

  const vJsonVersion =
    typeof vJson?.version === "string" && /^\d+\.\d+\.\d+$/.test(vJson.version.trim())
      ? vJson.version.trim()
      : "0.0.0";
  let pkgVersion = vJsonVersion;
  try {
    const pkg = JSON.parse(readSafe(pkgPath) || "{}");
    if (typeof pkg.version === "string" && /^\d+\.\d+\.\d+$/.test(pkg.version.trim())) {
      const candidate = pkg.version.trim();
      pkgVersion =
        vJsonVersion !== "0.0.0" && compareSemverNumbers(vJsonVersion, candidate) > 0
          ? vJsonVersion
          : candidate;
    }
  } catch {}

  const otaSrc = readSafe(otaSvcPath);
  const otaMatch =
    otaSrc.match(/APP_BUNDLE_VERSION_FALLBACK\s*=\s*["'](\d+\.\d+\.\d+)["']/) ||
    otaSrc.match(/APP_BUNDLE_VERSION(?:\s*:\s*string)?\s*=\s*["'](\d+\.\d+\.\d+)["']/);
  const webVersion =
    otaMatch?.[1] && compareSemverNumbers(otaMatch[1], pkgVersion) >= 0
      ? otaMatch[1]
      : pkgVersion;

  const fallbackBuildCode = computeBuildCodeFromSemver(parseSemver(pkgVersion));

  const gradleSrc = readSafe(gradlePath);
  const androidVerMatch = gradleSrc.match(/versionName\s+"([^"]+)"/);
  const androidCodeMatch = gradleSrc.match(/versionCode\s+(\d+)/);
  const rawAndroidVer = androidVerMatch?.[1] || pkgVersion;
  const androidVersion =
    compareSemverNumbers(pkgVersion, rawAndroidVer) > 0 ? pkgVersion : rawAndroidVer;
  const rawAndroidCode = androidCodeMatch?.[1] ? Number(androidCodeMatch[1]) : fallbackBuildCode;
  const androidCode = Math.max(
    rawAndroidCode,
    typeof vJson?.buildCode === "number" ? vJson.buildCode : 0,
    fallbackBuildCode
  );

  const pbxSrc = readSafe(pbxprojPath);
  const iosVerMatch = pbxSrc.match(/MARKETING_VERSION\s*=\s*([^;\s]+)\s*;/);
  const iosCodeMatch = pbxSrc.match(/CURRENT_PROJECT_VERSION\s*=\s*(\d+)\s*;/);
  const rawIosVer = iosVerMatch?.[1] || pkgVersion;
  const iosVersion =
    compareSemverNumbers(pkgVersion, rawIosVer) > 0 ? pkgVersion : rawIosVer;
  const rawIosCode = iosCodeMatch?.[1] ? Number(iosCodeMatch[1]) : fallbackBuildCode;
  const iosBuildNumber = Math.max(
    rawIosCode,
    typeof vJson?.buildCode === "number" ? vJson.buildCode : 0,
    fallbackBuildCode
  );

  const swSrc = readSafe(swPath);
  const swMatch = swSrc.match(/const\s+CACHE_NAME\s*=\s*"andrew-app-v(\d+)-offline"/);
  const swCacheVersion = swMatch?.[1]
    ? Number(swMatch[1])
    : typeof vJson?.swCacheVersion === "number"
      ? vJson.swCacheVersion
      : 1;

  const updatedAt =
    typeof vJson?.updatedAt === "string" ? vJson.updatedAt : new Date().toISOString();

  return {
    version: pkgVersion,
    buildCode: Math.max(androidCode, iosBuildNumber),
    swCacheVersion,
    updatedAt,
    platforms: {
      web: webVersion,
      electron: pkgVersion,
      androidVersion,
      androidCode,
      iosVersion,
      iosBuildNumber,
      swCacheVersion,
    },
    updatedFiles: [],
  };
}

function replaceVersionInPublicHtml(content: string, nextVersion: string): string {
  return content
    .replace(/(\bAndrew\s*\(?.*?\)?\s*v)\d+\.\d+\.\d+/gi, `$1${nextVersion}`)
    .replace(/(Andrew\s+v)\d+\.\d+\.\d+/gi, `$1${nextVersion}`)
    .replace(/(\(v)\d+\.\d+\.\d+(\))/gi, `$1${nextVersion}$2`)
    .replace(/(·\s*v)\d+\.\d+\.\d+/gi, `$1${nextVersion}`)
    .replace(/(الإصدار[:\s]*)\d+\.\d+\.\d+/gi, `$1${nextVersion}`)
    .replace(/(Version[:\s]*)\d+\.\d+\.\d+/gi, `$1${nextVersion}`);
}

export function applyMultiPlatformVersion(
  nextVersion: string,
  options: {
    bumpSwCache?: boolean;
    explicitBuildCode?: number;
    previousVersion?: string;
    cwd?: string;
  } = {}
): MultiPlatformVersionSnapshot {
  const cwd = options.cwd || process.cwd();
  const current = getMultiPlatformVersions(cwd);
  const parts = parseSemver(nextVersion);
  const normalizedVersion = formatSemver(parts);
  const minNextCode = Math.max(
    current.platforms.androidCode,
    current.platforms.iosBuildNumber
  ) + 1;
  const nextBuildCode =
    typeof options.explicitBuildCode === "number" && options.explicitBuildCode > 0
      ? options.explicitBuildCode
      : computeBuildCodeFromSemver(parts, minNextCode);
  const nextSwVersion =
    options.bumpSwCache !== false
      ? current.swCacheVersion + 1
      : current.swCacheVersion;
  const updatedAt = new Date().toISOString();
  const updatedFiles: string[] = [];

  // 1. package.json (Web + Node + Electron Windows Builder)
  // Write in-place only after structured JSON parse and scripts.build verification to prevent inode replacement or truncation.
  const pkgPath = path.join(cwd, "package.json");
  if (fs.existsSync(pkgPath)) {
    const raw = fs.readFileSync(pkgPath, "utf8");
    const parsed = JSON.parse(raw);
    if (
      parsed &&
      typeof parsed === "object" &&
      parsed.scripts &&
      typeof parsed.scripts.build === "string" &&
      parsed.scripts.build.trim().length > 0 &&
      parsed.version !== normalizedVersion
    ) {
      parsed.version = normalizedVersion;
      const serialized = JSON.stringify(parsed, null, 2) + "\n";
      JSON.parse(serialized);
      fs.writeFileSync(pkgPath, serialized, "utf8");
      updatedFiles.push("package.json");
    }
  }

  // 2. services/otaUpdateService.ts fallback constant
  const otaSvcPath = path.join(cwd, "services", "otaUpdateService.ts");
  if (fs.existsSync(otaSvcPath)) {
    const raw = fs.readFileSync(otaSvcPath, "utf8");
    const updated = raw.replace(
      /(export\s+const\s+APP_BUNDLE_VERSION_FALLBACK\s*=\s*)"[^"]+"/,
      `$1"${normalizedVersion}"`
    ).replace(
      /(export\s+const\s+APP_BUNDLE_VERSION\s*=\s*)"[^"]+"/,
      `$1"${normalizedVersion}"`
    );
    if (updated !== raw) {
      fs.writeFileSync(otaSvcPath, updated, "utf8");
      updatedFiles.push("services/otaUpdateService.ts");
    }
  }

  // 3. android/app/build.gradle
  const gradlePath = path.join(cwd, "android", "app", "build.gradle");
  if (fs.existsSync(gradlePath)) {
    const raw = fs.readFileSync(gradlePath, "utf8");
    const updated = raw
      .replace(/versionCode\s+\d+/, `versionCode ${nextBuildCode}`)
      .replace(/versionName\s+"[^"]+"/, `versionName "${normalizedVersion}"`);
    if (updated !== raw) {
      fs.writeFileSync(gradlePath, updated, "utf8");
      updatedFiles.push("android/app/build.gradle");
    }
  }

  // 4. ios/App/App.xcodeproj/project.pbxproj
  const pbxprojPath = path.join(cwd, "ios", "App", "App.xcodeproj", "project.pbxproj");
  if (fs.existsSync(pbxprojPath)) {
    const raw = fs.readFileSync(pbxprojPath, "utf8");
    const updated = raw
      .replace(/CURRENT_PROJECT_VERSION\s*=\s*\d+\s*;/g, `CURRENT_PROJECT_VERSION = ${nextBuildCode};`)
      .replace(/MARKETING_VERSION\s*=\s*[^;\s]+\s*;/g, `MARKETING_VERSION = ${normalizedVersion};`);
    if (updated !== raw) {
      fs.writeFileSync(pbxprojPath, updated, "utf8");
      updatedFiles.push("ios/App/App.xcodeproj/project.pbxproj");
    }
  }

  // 5. public/about.html, public/privacy.html, public/terms.html
  for (const relHtml of ["public/about.html", "public/privacy.html", "public/terms.html"]) {
    const htmlPath = path.join(cwd, relHtml);
    if (fs.existsSync(htmlPath)) {
      const raw = fs.readFileSync(htmlPath, "utf8");
      const updated = replaceVersionInPublicHtml(raw, normalizedVersion);
      if (updated !== raw) {
        fs.writeFileSync(htmlPath, updated, "utf8");
        updatedFiles.push(relHtml);
      }
    }
  }

  // 6. public/sw.js cache version + APP_SW_VERSION marker
  const swPath = path.join(cwd, "public", "sw.js");
  if (fs.existsSync(swPath)) {
    const raw = fs.readFileSync(swPath, "utf8");
    let updated = raw.replace(
      /const\s+CACHE_NAME\s*=\s*"andrew-app-v\d+-offline";/,
      `const CACHE_NAME = "andrew-app-v${nextSwVersion}-offline";`
    );
    if (/const\s+SW_BUNDLE_VERSION\s*=/.test(updated)) {
      updated = updated.replace(
        /const\s+SW_BUNDLE_VERSION\s*=\s*"[^"]*";/,
        `const SW_BUNDLE_VERSION = "${normalizedVersion}";`
      );
    }
    if (updated !== raw) {
      fs.writeFileSync(swPath, updated, "utf8");
      updatedFiles.push("public/sw.js");
    }
  }

  // 7. public/version.json canonical manifest
  const versionJsonPath = path.join(cwd, "public", "version.json");
  try {
    fs.writeFileSync(
      versionJsonPath,
      JSON.stringify(
        {
          version: normalizedVersion,
          buildCode: nextBuildCode,
          swCacheVersion: nextSwVersion,
          updatedAt,
          platforms: {
            web: normalizedVersion,
            electron: normalizedVersion,
            android: `${normalizedVersion} (${nextBuildCode})`,
            ios: `${normalizedVersion} (${nextBuildCode})`,
          },
        },
        null,
        2
      ) + "\n",
      "utf8"
    );
    updatedFiles.push("public/version.json");
  } catch {}

  return {
    version: normalizedVersion,
    previousVersion: options.previousVersion || current.version,
    buildCode: nextBuildCode,
    swCacheVersion: nextSwVersion,
    updatedAt,
    platforms: {
      web: normalizedVersion,
      electron: normalizedVersion,
      androidVersion: normalizedVersion,
      androidCode: nextBuildCode,
      iosVersion: normalizedVersion,
      iosBuildNumber: nextBuildCode,
      swCacheVersion: nextSwVersion,
    },
    updatedFiles,
  };
}

export function bumpAllPlatformVersions(
  options: {
    bumpType?: VersionBumpKind;
    minBaseVersion?: string;
    cwd?: string;
  } = {}
): MultiPlatformVersionSnapshot {
  const cwd = options.cwd || process.cwd();
  const bumpType = options.bumpType || "patch";
  const current = getMultiPlatformVersions(cwd);
  const candidates = [
    current.version,
    current.platforms.web,
    current.platforms.androidVersion,
    current.platforms.iosVersion,
    ...(options.minBaseVersion ? [options.minBaseVersion] : []),
  ];
  let highest = parseSemver(current.version);
  for (const c of candidates) {
    if (compareSemverNumbers(c, formatSemver(highest)) > 0) {
      highest = parseSemver(c);
    }
  }

  const nextParts: [number, number, number] = [...highest];
  if (bumpType === "major") {
    nextParts[0] += 1;
    nextParts[1] = 0;
    nextParts[2] = 0;
  } else if (bumpType === "minor") {
    nextParts[1] += 1;
    nextParts[2] = 0;
  } else {
    nextParts[2] += 1;
  }

  return applyMultiPlatformVersion(formatSemver(nextParts), {
    bumpSwCache: true,
    previousVersion: formatSemver(highest),
    cwd,
  });
}

export function syncMultiPlatformVersionIfNewer(
  targetVersion: string,
  options: { cwd?: string; bumpSwCache?: boolean; updateSourceFiles?: boolean } = {}
): { synced: boolean; snapshot: MultiPlatformVersionSnapshot } {
  const cwd = options.cwd || process.cwd();
  const cleanTarget = extractSemverFromTag(targetVersion);
  const current = getMultiPlatformVersions(cwd);
  if (!cleanTarget || !/^\d+\.\d+\.\d+$/.test(cleanTarget)) {
    return { synced: false, snapshot: current };
  }
  if (compareSemverNumbers(cleanTarget, current.version) <= 0) {
    return { synced: false, snapshot: current };
  }

  // Passive checks update only public/version.json so package.json is never mutated behind the bundler/deployer's back.
  if (!options.updateSourceFiles) {
    const parts = parseSemver(cleanTarget);
    const normalizedVersion = formatSemver(parts);
    const nextBuildCode = computeBuildCodeFromSemver(
      parts,
      Math.max(current.platforms.androidCode, current.platforms.iosBuildNumber) + 1
    );
    const nextSwVersion = options.bumpSwCache
      ? current.swCacheVersion + 1
      : current.swCacheVersion;
    const updatedAt = new Date().toISOString();
    const versionJsonPath = path.join(cwd, "public", "version.json");
    try {
      fs.writeFileSync(
        versionJsonPath,
        JSON.stringify(
          {
            version: normalizedVersion,
            buildCode: nextBuildCode,
            swCacheVersion: nextSwVersion,
            updatedAt,
            platforms: {
              web: normalizedVersion,
              electron: normalizedVersion,
              android: `${normalizedVersion} (${nextBuildCode})`,
              ios: `${normalizedVersion} (${nextBuildCode})`,
            },
          },
          null,
          2
        ) + "\n",
        "utf8"
      );
    } catch {}
    return {
      synced: true,
      snapshot: {
        version: normalizedVersion,
        previousVersion: current.version,
        buildCode: nextBuildCode,
        swCacheVersion: nextSwVersion,
        updatedAt,
        platforms: {
          web: normalizedVersion,
          electron: normalizedVersion,
          androidVersion: normalizedVersion,
          androidCode: nextBuildCode,
          iosVersion: normalizedVersion,
          iosBuildNumber: nextBuildCode,
          swCacheVersion: nextSwVersion,
        },
        updatedFiles: ["public/version.json"],
      },
    };
  }

  const snapshot = applyMultiPlatformVersion(cleanTarget, {
    bumpSwCache: options.bumpSwCache ?? false,
    previousVersion: current.version,
    cwd,
  });
  return { synced: true, snapshot };
}
