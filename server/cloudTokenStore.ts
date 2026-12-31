import crypto from "crypto";
import fs from "fs";
import path from "path";

export interface CloudTokenPublicStatus {
  configured: boolean;
  source: "env" | "vault" | "none";
  masked?: string;
  repoSlug?: string;
  updatedAt?: string;
}

interface EncryptedTokenRecord {
  version: 1;
  iv: string;
  tag: string;
  ciphertext: string;
  masked: string;
  repoSlug?: string;
  updatedAt: string;
}

const VAULT_DIR = path.join(process.cwd(), ".data");
const VAULT_FILE = path.join(VAULT_DIR, "github-cloud-token.enc.json");

// Derived strictly from process.env when set; otherwise an ephemeral CSPRNG key in memory.
let ephemeralFallbackKey: Buffer | null = null;
function getEncryptionKey(): Buffer {
  const envSecret = (process.env.CLOUD_TOKEN_ENCRYPTION_KEY || "").trim();
  if (envSecret) {
    return crypto.scryptSync(envSecret, "andrew-cloud-token-vault-v1", 32);
  }
  if (!ephemeralFallbackKey) {
    ephemeralFallbackKey = crypto.randomBytes(32);
  }
  return ephemeralFallbackKey;
}

export function isValidGithubTokenFormat(raw: string): boolean {
  const t = raw.trim();
  return /^(ghp_|github_pat_|gho_|ghs_)[A-Za-z0-9_]{16,}$/.test(t);
}

export function maskToken(raw: string): string {
  const t = raw.trim();
  if (!t) return "";
  if (t.length <= 12) return `${t.slice(0, 4)}••••`;
  return `${t.slice(0, 8)}••••••••••${t.slice(-5)}`;
}

function readEnvToken(): string {
  return (
    process.env.GITHUB_CLOUD_BUILD_TOKEN ||
    process.env.CLOUD_BUILD_GITHUB_TOKEN ||
    ""
  ).trim();
}

function readEncryptedRecord(): EncryptedTokenRecord | null {
  try {
    if (!fs.existsSync(VAULT_FILE)) return null;
    const raw = fs.readFileSync(VAULT_FILE, "utf8");
    const parsed = JSON.parse(raw) as Partial<EncryptedTokenRecord>;
    if (
      parsed &&
      parsed.version === 1 &&
      typeof parsed.iv === "string" &&
      typeof parsed.tag === "string" &&
      typeof parsed.ciphertext === "string"
    ) {
      return parsed as EncryptedTokenRecord;
    }
  } catch {
    // Ignore unreadable or corrupted vault file
  }
  return null;
}

function normalizeRepoSlug(raw?: string): string {
  const clean = String(raw || "")
    .trim()
    .replace(/^https?:\/\/github\.com\//i, "")
    .replace(/\.git$/i, "")
    .replace(/^\/+|\/+$/g, "");
  return /^[a-zA-Z0-9._-]+\/[a-zA-Z0-9._-]+$/.test(clean) ? clean : "";
}

export function readEncryptedServerCloudToken(): string {
  const rec = readEncryptedRecord();
  if (!rec) return "";
  try {
    const key = getEncryptionKey();
    const iv = Buffer.from(rec.iv, "base64");
    const tag = Buffer.from(rec.tag, "base64");
    const ct = Buffer.from(rec.ciphertext, "base64");
    const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
    decipher.setAuthTag(tag);
    const decrypted = Buffer.concat([decipher.update(ct), decipher.final()]).toString("utf8").trim();
    return decrypted;
  } catch {
    // Key rotated (e.g. ephemeral fallback across restarts) or corrupted ciphertext
    return "";
  }
}

export function saveEncryptedServerCloudToken(options: {
  token: string;
  repoSlug?: string;
}): CloudTokenPublicStatus {
  const token = String(options.token || "").trim();
  if (!isValidGithubTokenFormat(token)) {
    throw new Error("صيغة رمز GitHub غير صالحة.");
  }

  const key = getEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const ciphertext = Buffer.concat([cipher.update(token, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  const repoSlug = normalizeRepoSlug(options.repoSlug) || readEncryptedRecord()?.repoSlug || undefined;
  const updatedAt = new Date().toISOString();
  const masked = maskToken(token);

  const record: EncryptedTokenRecord = {
    version: 1,
    iv: iv.toString("base64"),
    tag: tag.toString("base64"),
    ciphertext: ciphertext.toString("base64"),
    masked,
    ...(repoSlug ? { repoSlug } : {}),
    updatedAt,
  };

  fs.mkdirSync(VAULT_DIR, { recursive: true });
  fs.writeFileSync(VAULT_FILE, JSON.stringify(record, null, 2), { encoding: "utf8", mode: 0o600 });

  return {
    configured: true,
    source: "vault",
    masked,
    repoSlug,
    updatedAt,
  };
}

export function clearEncryptedServerCloudToken(): void {
  try {
    if (fs.existsSync(VAULT_FILE)) {
      fs.unlinkSync(VAULT_FILE);
    }
  } catch {
    // Ignore
  }
}

export function getEncryptedServerCloudTokenStatus(): CloudTokenPublicStatus {
  const rec = readEncryptedRecord();
  const decrypted = rec ? readEncryptedServerCloudToken() : "";
  if (decrypted && rec) {
    return {
      configured: true,
      source: "vault",
      masked: rec.masked || maskToken(decrypted),
      repoSlug: rec.repoSlug,
      updatedAt: rec.updatedAt,
    };
  }

  const envToken = readEnvToken();
  if (envToken) {
    return {
      configured: true,
      source: "env",
      masked: maskToken(envToken),
      repoSlug: rec?.repoSlug,
      updatedAt: rec?.updatedAt,
    };
  }

  return {
    configured: false,
    source: "none",
    repoSlug: rec?.repoSlug,
  };
}

export function resolveEffectiveServerCloudToken(explicitToken?: string): string {
  const direct = String(explicitToken || "").trim();
  if (direct) return direct;
  const vaultToken = readEncryptedServerCloudToken();
  if (vaultToken) return vaultToken;
  return readEnvToken();
}
