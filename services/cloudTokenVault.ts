/**
 * Client-side AES-256-GCM encrypted vault for the GitHub Cloud Token.
 * - Uses a non-extractable CryptoKey stored in IndexedDB (never localStorage).
 * - Syncs ciphertext safely to the backend vault when running inside AI Studio.
 * - Never persists plaintext GitHub tokens in localStorage or exported settings.
 */

const VAULT_DB_NAME = "andrew_secure_vault_v1";
const VAULT_STORE_NAME = "secrets";
const KEY_ENTRY_ID = "cloud_token_aes_key";
const TOKEN_ENTRY_ID = "github_cloud_token_enc";
const ENVELOPE_PREFIX = "enc:v1:";

export function isEncryptedTokenEnvelope(val?: string | null): boolean {
  return typeof val === "string" && val.startsWith(ENVELOPE_PREFIX);
}

export function isValidGithubToken(val?: string | null): boolean {
  const t = String(val || "").trim();
  return /^(ghp_|github_pat_|gho_|ghs_)[A-Za-z0-9_]{16,}$/.test(t);
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function openVaultDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("IndexedDB unavailable"));
      return;
    }
    const req = indexedDB.open(VAULT_DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(VAULT_STORE_NAME)) {
        db.createObjectStore(VAULT_STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error("Vault DB error"));
  });
}

async function idbGet<T>(key: string): Promise<T | undefined> {
  const db = await openVaultDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(VAULT_STORE_NAME, "readonly");
    const req = tx.objectStore(VAULT_STORE_NAME).get(key);
    req.onsuccess = () => resolve(req.result as T | undefined);
    req.onerror = () => reject(req.error || new Error("Vault read error"));
    tx.oncomplete = () => db.close();
  });
}

async function idbSet(key: string, value: unknown): Promise<void> {
  const db = await openVaultDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(VAULT_STORE_NAME, "readwrite");
    tx.objectStore(VAULT_STORE_NAME).put(value, key);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error || new Error("Vault write error"));
    };
  });
}

async function idbDelete(key: string): Promise<void> {
  const db = await openVaultDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(VAULT_STORE_NAME, "readwrite");
    tx.objectStore(VAULT_STORE_NAME).delete(key);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error || new Error("Vault delete error"));
    };
  });
}

async function getOrCreateVaultKey(): Promise<CryptoKey> {
  if (typeof crypto === "undefined" || !crypto.subtle) {
    throw new Error("Web Crypto API unavailable");
  }
  const existing = await idbGet<CryptoKey>(KEY_ENTRY_ID);
  if (existing) return existing;

  const created = await crypto.subtle.generateKey(
    { name: "AES-GCM", length: 256 },
    false, // non-extractable key bound to this browser/device IndexedDB
    ["encrypt", "decrypt"]
  );
  await idbSet(KEY_ENTRY_ID, created);
  return created;
}

export async function saveEncryptedClientToken(plainToken: string): Promise<string | null> {
  const trimmed = String(plainToken || "").trim();
  if (!trimmed) {
    await clearEncryptedClientToken();
    return null;
  }
  try {
    const key = await getOrCreateVaultKey();
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const encoded = new TextEncoder().encode(trimmed);
    const encryptedBuf = await crypto.subtle.encrypt(
      { name: "AES-GCM", iv: iv as BufferSource },
      key,
      encoded
    );
    const envelope = `${ENVELOPE_PREFIX}${bytesToBase64(iv)}:${bytesToBase64(new Uint8Array(encryptedBuf))}`;
    await idbSet(TOKEN_ENTRY_ID, envelope);
    return envelope;
  } catch {
    return null;
  }
}

export async function loadDecryptedClientToken(): Promise<string> {
  try {
    const envelope = await idbGet<string>(TOKEN_ENTRY_ID);
    if (!envelope || !isEncryptedTokenEnvelope(envelope)) return "";
    const parts = envelope.slice(ENVELOPE_PREFIX.length).split(":");
    if (parts.length !== 2) return "";
    const iv = base64ToBytes(parts[0]);
    const ct = base64ToBytes(parts[1]);
    const key = await getOrCreateVaultKey();
    const plainBuf = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: iv as BufferSource },
      key,
      ct as BufferSource
    );
    return new TextDecoder().decode(plainBuf).trim();
  } catch {
    return "";
  }
}

export async function clearEncryptedClientToken(): Promise<void> {
  try {
    await idbDelete(TOKEN_ENTRY_ID);
  } catch {
    // Ignore
  }
}

export async function syncTokenToServerVault(
  plainToken: string,
  repoSlug?: string
): Promise<{ ok: boolean; masked?: string; repoSlug?: string; updatedAt?: string }> {
  const trimmed = String(plainToken || "").trim();
  if (!isValidGithubToken(trimmed)) {
    return { ok: false };
  }
  try {
    const res = await fetch("/api/cloud-build/token", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Requested-With": "andrew-app",
      },
      body: JSON.stringify({
        token: trimmed,
        repoSlug: (repoSlug || "").trim(),
      }),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data?.ok) {
      return { ok: false };
    }
    return {
      ok: true,
      masked: data.status?.masked,
      repoSlug: data.status?.repoSlug,
      updatedAt: data.status?.updatedAt,
    };
  } catch {
    return { ok: false };
  }
}

export async function clearTokenFromServerVault(): Promise<boolean> {
  try {
    const res = await fetch("/api/cloud-build/token", {
      method: "DELETE",
      headers: { "X-Requested-With": "andrew-app" },
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function fetchServerTokenVaultStatus(): Promise<{
  configured: boolean;
  source: "env" | "vault" | "none";
  masked?: string;
  repoSlug?: string;
  updatedAt?: string;
} | null> {
  try {
    const res = await fetch("/api/cloud-build/token/status", {
      headers: { "X-Requested-With": "andrew-app" },
    });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data?.ok) return null;
    return data.status || null;
  } catch {
    return null;
  }
}
