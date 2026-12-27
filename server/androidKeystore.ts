import fs from "fs";
import os from "os";
import path from "path";
import crypto from "crypto";
import { execFile } from "child_process";
import { promisify } from "util";
import sodium from "libsodium-wrappers";

const execFileAsync = promisify(execFile);

const DATA_DIR = path.join(process.cwd(), ".data");
const KEYSTORE_RECORD_PATH = path.join(DATA_DIR, "android-keystore.json");

export interface StoredAndroidKeystoreRecord {
  version: 1;
  alias: string;
  storePassword: string;
  keyPassword: string;
  commonName: string;
  orgName: string;
  sha1: string;
  sha256: string;
  keystoreBase64: string;
  createdAt: string;
  syncedRepos: Record<string, string>;
}

export interface AndroidKeystorePublicStatus {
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

function readStoredRecord(): StoredAndroidKeystoreRecord | null {
  try {
    if (!fs.existsSync(KEYSTORE_RECORD_PATH)) return null;
    const raw = fs.readFileSync(KEYSTORE_RECORD_PATH, "utf8");
    const parsed = JSON.parse(raw) as StoredAndroidKeystoreRecord;
    if (!parsed || !parsed.keystoreBase64 || !parsed.alias || !parsed.storePassword) {
      return null;
    }
    if (!parsed.syncedRepos || typeof parsed.syncedRepos !== "object") {
      parsed.syncedRepos = {};
    }
    return parsed;
  } catch {
    return null;
  }
}

function writeStoredRecord(record: StoredAndroidKeystoreRecord): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
  }
  fs.writeFileSync(KEYSTORE_RECORD_PATH, JSON.stringify(record, null, 2), {
    encoding: "utf8",
    mode: 0o600,
  });
}

function sanitizeDistinguishedNameValue(raw: string, fallback: string): string {
  const cleaned = String(raw || "")
    .replace(/[/\\=,"'+<>#;]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return cleaned || fallback;
}

function toPublicStatus(
  record: StoredAndroidKeystoreRecord | null,
  repoSlug?: string
): AndroidKeystorePublicStatus {
  if (!record) {
    return {
      configured: false,
      alias: "",
      commonName: "",
      orgName: "",
      sha1: "",
      sha256: "",
      createdAt: "",
      sizeBytes: 0,
      syncedToRepo: false,
      lastSyncedAt: null,
      syncedRepoSlugs: [],
    };
  }

  const normalizedSlug = String(repoSlug || "")
    .trim()
    .replace(/^https?:\/\/github\.com\//i, "")
    .replace(/\.git$/i, "")
    .replace(/^\/+|\/+$/g, "");
  const syncedRepoSlugs = Object.keys(record.syncedRepos || {});
  const lastSyncedAt = normalizedSlug
    ? record.syncedRepos?.[normalizedSlug] || null
    : syncedRepoSlugs.length > 0
      ? record.syncedRepos[syncedRepoSlugs[0]]
      : null;

  return {
    configured: true,
    alias: record.alias,
    commonName: record.commonName || "Andrew Tailor Manager",
    orgName: record.orgName || "Andrew Tailor",
    sha1: record.sha1 || "",
    sha256: record.sha256 || "",
    createdAt: record.createdAt || "",
    sizeBytes: Buffer.from(record.keystoreBase64, "base64").byteLength,
    syncedToRepo: Boolean(lastSyncedAt),
    lastSyncedAt,
    syncedRepoSlugs,
  };
}

export function getAndroidKeystoreStatus(repoSlug?: string): AndroidKeystorePublicStatus {
  return toPublicStatus(readStoredRecord(), repoSlug);
}

export function hasConfiguredAndroidKeystore(): boolean {
  return readStoredRecord() !== null;
}

export async function generateAndroidKeystore(options: {
  commonName?: string;
  orgName?: string;
  alias?: string;
  password?: string;
  repoSlug?: string;
}): Promise<AndroidKeystorePublicStatus> {
  const commonName = sanitizeDistinguishedNameValue(options.commonName || "", "Andrew Tailor Manager");
  const orgName = sanitizeDistinguishedNameValue(options.orgName || "", "Andrew Tailor");
  const alias = (options.alias || "andrew_release").replace(/[^a-zA-Z0-9._-]/g, "") || "andrew_release";
  const password =
    (options.password || "").trim() ||
    crypto.randomBytes(18).toString("base64url");

  if (password.length < 6) {
    throw new Error("كلمة مرور مفتاح التوقيع يجب أن تكون 6 أحرف على الأقل.");
  }

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "andrew-ks-gen-"));
  const keyPath = path.join(tmpDir, "private.pem");
  const certPath = path.join(tmpDir, "cert.pem");
  const ksPath = path.join(tmpDir, "andrew-release.keystore");

  try {
    await execFileAsync(
      "openssl",
      [
        "req",
        "-x509",
        "-newkey",
        "rsa:2048",
        "-nodes",
        "-keyout",
        keyPath,
        "-out",
        certPath,
        "-days",
        "10000",
        "-subj",
        `/CN=${commonName}/O=${orgName}/C=EG`,
      ],
      { timeout: 25000, windowsHide: true }
    );

    await execFileAsync(
      "openssl",
      [
        "pkcs12",
        "-export",
        "-in",
        certPath,
        "-inkey",
        keyPath,
        "-out",
        ksPath,
        "-name",
        alias,
        "-passout",
        "env:ANDREW_KS_PASS",
      ],
      {
        timeout: 15000,
        windowsHide: true,
        env: { ...process.env, ANDREW_KS_PASS: password },
      }
    );

    const [sha1Out, sha256Out] = await Promise.all([
      execFileAsync(
        "openssl",
        ["x509", "-in", certPath, "-noout", "-fingerprint", "-sha1"],
        { timeout: 10000, windowsHide: true }
      ),
      execFileAsync(
        "openssl",
        ["x509", "-in", certPath, "-noout", "-fingerprint", "-sha256"],
        { timeout: 10000, windowsHide: true }
      ),
    ]);

    const sha1 = String(sha1Out.stdout || "")
      .replace(/^.*=/, "")
      .trim();
    const sha256 = String(sha256Out.stdout || "")
      .replace(/^.*=/, "")
      .trim();
    const ksBytes = fs.readFileSync(ksPath);

    const record: StoredAndroidKeystoreRecord = {
      version: 1,
      alias,
      storePassword: password,
      keyPassword: password,
      commonName,
      orgName,
      sha1,
      sha256,
      keystoreBase64: ksBytes.toString("base64"),
      createdAt: new Date().toISOString(),
      syncedRepos: {},
    };

    writeStoredRecord(record);
    return toPublicStatus(record, options.repoSlug);
  } finally {
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {}
  }
}

export async function importAndroidKeystore(options: {
  keystoreBase64: string;
  alias: string;
  storePassword: string;
  keyPassword?: string;
  repoSlug?: string;
}): Promise<AndroidKeystorePublicStatus> {
  const cleanB64 = String(options.keystoreBase64 || "")
    .replace(/^data:[^;]+;base64,/, "")
    .replace(/\s+/g, "");
  const alias = String(options.alias || "").trim();
  const storePassword = String(options.storePassword || "");
  const keyPassword = String(options.keyPassword || storePassword);

  if (!cleanB64) {
    throw new Error("يرجى اختيار ملف Keystore (.keystore أو .jks) صالح.");
  }
  const buf = Buffer.from(cleanB64, "base64");
  if (buf.byteLength < 64 || buf.byteLength > 2 * 1024 * 1024) {
    throw new Error("حجم ملف التوقيع غير صالح.");
  }
  if (!alias) {
    throw new Error("يرجى إدخال اسم المفتاح (Key Alias).");
  }
  if (!storePassword) {
    throw new Error("يرجى إدخال كلمة مرور ملف التوقيع (Store Password).");
  }

  let sha1 = "";
  let sha256 = "";
  let commonName = "مفتاح خارجي مرفوع";
  let orgName = "Keystore";

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "andrew-ks-imp-"));
  const ksPath = path.join(tmpDir, "imported.keystore");
  const certPemPath = path.join(tmpDir, "cert.pem");

  try {
    fs.writeFileSync(ksPath, buf);
    try {
      await execFileAsync(
        "openssl",
        [
          "pkcs12",
          "-in",
          ksPath,
          "-nokeys",
          "-clcerts",
          "-out",
          certPemPath,
          "-passin",
          "env:ANDREW_KS_PASS",
        ],
        {
          timeout: 10000,
          windowsHide: true,
          env: { ...process.env, ANDREW_KS_PASS: storePassword },
        }
      );
      if (fs.existsSync(certPemPath) && fs.statSync(certPemPath).size > 20) {
        const [sha1Out, sha256Out, subjOut] = await Promise.all([
          execFileAsync("openssl", ["x509", "-in", certPemPath, "-noout", "-fingerprint", "-sha1"]),
          execFileAsync("openssl", ["x509", "-in", certPemPath, "-noout", "-fingerprint", "-sha256"]),
          execFileAsync("openssl", ["x509", "-in", certPemPath, "-noout", "-subject"]),
        ]);
        sha1 = String(sha1Out.stdout || "").replace(/^.*=/, "").trim();
        sha256 = String(sha256Out.stdout || "").replace(/^.*=/, "").trim();
        const subj = String(subjOut.stdout || "");
        const cnMatch = subj.match(/CN\s*=\s*([^,\n/]+)/);
        const oMatch = subj.match(/O\s*=\s*([^,\n/]+)/);
        if (cnMatch?.[1]) commonName = cnMatch[1].trim();
        if (oMatch?.[1]) orgName = oMatch[1].trim();
      }
    } catch {
      // Legacy JKS binary format cannot be parsed directly by OpenSSL (Gradle/keytool on GitHub runner handles it natively)
      const isJksMagic = buf.subarray(0, 4).toString("hex").toLowerCase() === "feedfeed";
      if (!isJksMagic) {
        throw new Error("تعذر قراءة ملف التوقيع أو كلمة المرور غير صحيحة. تأكد من أن الملف بصيغة .keystore/.p12 أو .jks مع كلمة المرور الصحيحة.");
      }
      sha256 = "JKS (سيتم التحقق عند البناء على السحابة)";
    }
  } finally {
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {}
  }

  const record: StoredAndroidKeystoreRecord = {
    version: 1,
    alias,
    storePassword,
    keyPassword,
    commonName,
    orgName,
    sha1,
    sha256,
    keystoreBase64: buf.toString("base64"),
    createdAt: new Date().toISOString(),
    syncedRepos: {},
  };

  writeStoredRecord(record);
  return toPublicStatus(record, options.repoSlug);
}

export function getAndroidKeystoreBackupFile(): {
  buffer: Buffer;
  filename: string;
  infoText: string;
  alias: string;
} {
  const record = readStoredRecord();
  if (!record) {
    throw new Error("لا يوجد مفتاح توقيع محفوظ حالياً.");
  }
  const buffer = Buffer.from(record.keystoreBase64, "base64");
  const infoText = [
    "Andrew Tailor Manager — Android Release Keystore Backup",
    "======================================================",
    `Created At   : ${record.createdAt}`,
    `Common Name  : ${record.commonName}`,
    `Organization : ${record.orgName}`,
    `Key Alias    : ${record.alias}`,
    `Store Pass   : ${record.storePassword}`,
    `Key Pass     : ${record.keyPassword}`,
    `SHA-1        : ${record.sha1 || "N/A"}`,
    `SHA-256      : ${record.sha256 || "N/A"}`,
    "",
    "احتفظ بملف .keystore وكلمة المرور في مكان آمن.",
    "يُستخدم هذا المفتاح لتحديث التطبيق فوق الإصدارات السابقة دون حذف البيانات.",
  ].join("\n");

  return {
    buffer,
    filename: "andrew-tailor-release.keystore",
    infoText,
    alias: record.alias,
  };
}

export function deleteStoredAndroidKeystore(): void {
  try {
    if (fs.existsSync(KEYSTORE_RECORD_PATH)) {
      fs.unlinkSync(KEYSTORE_RECORD_PATH);
    }
  } catch {}
}

export async function syncAndroidKeystoreToGithub(options: {
  token: string;
  repoSlug: string;
}): Promise<{
  ok: boolean;
  repoSlug: string;
  status: AndroidKeystorePublicStatus;
  message: string;
}> {
  const record = readStoredRecord();
  if (!record) {
    throw new Error("لا يوجد مفتاح توقيع محفوظ. أنشئ مفتاحاً أو ارفع ملف Keystore أولاً.");
  }

  const token = String(
    options.token ||
      process.env.GITHUB_CLOUD_BUILD_TOKEN ||
      process.env.CLOUD_BUILD_GITHUB_TOKEN ||
      ""
  ).trim();
  if (!token) {
    throw new Error("يرجى إدخال رمز GitHub Token أولاً.");
  }

  const cleanSlug = String(options.repoSlug || "")
    .trim()
    .replace(/^https?:\/\/github\.com\//i, "")
    .replace(/\.git$/i, "")
    .replace(/^\/+|\/+$/g, "");
  if (!/^[a-zA-Z0-9._-]+\/[a-zA-Z0-9._-]+$/.test(cleanSlug)) {
    throw new Error("اسم المستودع غير صالح.");
  }

  const headers = {
    Accept: "application/vnd.github+json",
    Authorization: `Bearer ${token}`,
    "X-GitHub-Api-Version": "2022-11-28",
    "User-Agent": "Andrew-Tailor-Cloud-Builder",
  };

  const fetchWithTimeout = async (url: string, init: RequestInit): Promise<Response> => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 30000);
    try {
      return await fetch(url, { ...init, signal: controller.signal });
    } finally {
      clearTimeout(timer);
    }
  };

  const pkRes = await fetchWithTimeout(
    `https://api.github.com/repos/${cleanSlug}/actions/secrets/public-key`,
    { headers }
  );
  const pkJson = (await pkRes.json().catch(() => null)) as { key_id?: string; key?: string; message?: string } | null;
  if (!pkRes.ok || !pkJson?.key_id || !pkJson?.key) {
    throw new Error(
      pkJson?.message ||
        `تعذر جلب مفتاح تشفير أسرار المستودع (${cleanSlug}). تأكد من أن الرمز يملك صلاحية repo + workflow وأن المستودع موجود.`
    );
  }

  await sodium.ready;
  const binKey = sodium.from_base64(pkJson.key, sodium.base64_variants.ORIGINAL);

  const secretsToUpload: Array<[string, string]> = [
    ["ANDROID_KEYSTORE_BASE64", record.keystoreBase64],
    ["ANDROID_KEYSTORE_PASSWORD", record.storePassword],
    ["ANDROID_KEY_ALIAS", record.alias],
    ["ANDROID_KEY_PASSWORD", record.keyPassword || record.storePassword],
  ];

  for (const [secretName, secretValue] of secretsToUpload) {
    const binSec = sodium.from_string(secretValue);
    const encBytes = sodium.crypto_box_seal(binSec, binKey);
    const encryptedValue = sodium.to_base64(encBytes, sodium.base64_variants.ORIGINAL);

    const putRes = await fetchWithTimeout(
      `https://api.github.com/repos/${cleanSlug}/actions/secrets/${encodeURIComponent(secretName)}`,
      {
        method: "PUT",
        headers: {
          ...headers,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          encrypted_value: encryptedValue,
          key_id: pkJson.key_id,
        }),
      }
    );

    if (!putRes.ok && putRes.status !== 201 && putRes.status !== 204) {
      const errBody = (await putRes.json().catch(() => null)) as { message?: string } | null;
      throw new Error(
        errBody?.message || `فشل رفع سر التوقيع (${secretName}) إلى GitHub (${putRes.status}).`
      );
    }
  }

  record.syncedRepos[cleanSlug] = new Date().toISOString();
  writeStoredRecord(record);

  return {
    ok: true,
    repoSlug: cleanSlug,
    status: toPublicStatus(record, cleanSlug),
    message: `تم تشفير ومزامنة مفتاح التوقيع الرسمي مع المستودع (${cleanSlug}) بنجاح! كل بناء APK قادم سيكون موقّعاً رسمياً.`,
  };
}
