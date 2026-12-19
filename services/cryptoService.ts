/**
 * CryptoService: Handles AES-256-GCM encryption for backups, PIN/digit normalization,
 * and password/PIN strength evaluation using Web Crypto API.
 */
import { uint8ArrayToBase64, base64ToUint8Array } from "./platformService";

/**
 * Normalizes Eastern Arabic (٠١٢٣٤٥٦٧٨٩) and Persian (۰۱۲۳۴۵۶۷۸۹) numerals to ASCII 0-9.
 */
export const normalizeSecurityDigits = (value: string): string => {
  if (!value) return "";
  return String(value)
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .trim();
};

/**
 * Normalizes a security question answer safely (digits, whitespace, casing).
 */
export const normalizeSecurityAnswer = (value: string): string => {
  if (!value) return "";
  return normalizeSecurityDigits(value).replace(/\s+/g, " ").toLowerCase();
};

/**
 * Constant-time string comparison to avoid timing leaks on secret/PIN checks.
 */
export const timingSafeEqualStrings = (a: string, b: string): boolean => {
  const strA = String(a ?? "");
  const strB = String(b ?? "");
  const maxLen = Math.max(strA.length, strB.length);
  let diff = strA.length ^ strB.length;
  for (let i = 0; i < maxLen; i++) {
    const codeA = i < strA.length ? strA.charCodeAt(i) : 0;
    const codeB = i < strB.length ? strB.charCodeAt(i) : 0;
    diff |= codeA ^ codeB;
  }
  return diff === 0;
};

/**
 * Verifies a user-supplied PIN against the stored PIN using digit normalization
 * and constant-time comparison.
 */
export const verifySecurityPin = (
  input: string,
  storedPin: string,
): boolean => {
  const normalizedInput = normalizeSecurityDigits(input);
  const normalizedStored = normalizeSecurityDigits(storedPin);
  if (!normalizedInput || !normalizedStored) return false;
  return timingSafeEqualStrings(normalizedInput, normalizedStored);
};

export type SecurityLockScope =
  | "lock_screen"
  | "window_pin"
  | "recovery_question"
  | "reset_pin";

export const SECURITY_LOCKOUT_MAX_ATTEMPTS = 5;
const SECURITY_LOCKOUT_STEPS_SEC = [15, 30, 60, 120, 300];
const SECURITY_LOCKOUT_STORAGE_PREFIX = "andrew_security_lockout_v1_";

interface PersistedLockoutRecord {
  attempts: number;
  lockedUntil: number;
  strikeLevel: number;
}

export interface SecurityLockoutState {
  attempts: number;
  lockedUntil: number;
  remainingSeconds: number;
  strikeLevel: number;
  maxAttempts: number;
  remainingAttempts: number;
  isLockedOut: boolean;
}

const readLockoutRecord = (scope: SecurityLockScope): PersistedLockoutRecord => {
  try {
    if (typeof localStorage === "undefined") {
      return { attempts: 0, lockedUntil: 0, strikeLevel: 0 };
    }
    const raw = localStorage.getItem(`${SECURITY_LOCKOUT_STORAGE_PREFIX}${scope}`);
    if (!raw) return { attempts: 0, lockedUntil: 0, strikeLevel: 0 };
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") {
      return { attempts: 0, lockedUntil: 0, strikeLevel: 0 };
    }
    const attempts =
      Number.isFinite(parsed.attempts) && parsed.attempts > 0
        ? Math.floor(parsed.attempts)
        : 0;
    const lockedUntil =
      Number.isFinite(parsed.lockedUntil) && parsed.lockedUntil > 0
        ? Math.floor(parsed.lockedUntil)
        : 0;
    const strikeLevel =
      Number.isFinite(parsed.strikeLevel) && parsed.strikeLevel > 0
        ? Math.floor(parsed.strikeLevel)
        : 0;
    return { attempts, lockedUntil, strikeLevel };
  } catch {
    return { attempts: 0, lockedUntil: 0, strikeLevel: 0 };
  }
};

const writeLockoutRecord = (
  scope: SecurityLockScope,
  record: PersistedLockoutRecord,
): void => {
  try {
    if (typeof localStorage === "undefined") return;
    localStorage.setItem(
      `${SECURITY_LOCKOUT_STORAGE_PREFIX}${scope}`,
      JSON.stringify(record),
    );
  } catch {
    // Ignore storage quota / privacy mode errors
  }
};

const toLockoutState = (
  record: PersistedLockoutRecord,
  nowMs: number = Date.now(),
): SecurityLockoutState => {
  const remainingMs = Math.max(0, record.lockedUntil - nowMs);
  const remainingSeconds = Math.ceil(remainingMs / 1000);
  const isLockedOut = remainingSeconds > 0;
  const effectiveAttempts =
    !isLockedOut && record.lockedUntil > 0 ? 0 : record.attempts;
  return {
    attempts: effectiveAttempts,
    lockedUntil: isLockedOut ? record.lockedUntil : 0,
    remainingSeconds,
    strikeLevel: record.strikeLevel,
    maxAttempts: SECURITY_LOCKOUT_MAX_ATTEMPTS,
    remainingAttempts: Math.max(
      0,
      SECURITY_LOCKOUT_MAX_ATTEMPTS - effectiveAttempts,
    ),
    isLockedOut,
  };
};

export const getSecurityLockoutState = (
  scope: SecurityLockScope,
): SecurityLockoutState => {
  const record = readLockoutRecord(scope);
  const now = Date.now();
  // Reset attempt counter if previous lockout already expired, keep strikeLevel
  // until a successful verification clears it.
  if (record.lockedUntil > 0 && now >= record.lockedUntil) {
    const updated: PersistedLockoutRecord = {
      attempts: 0,
      lockedUntil: 0,
      strikeLevel: record.strikeLevel,
    };
    writeLockoutRecord(scope, updated);
    return toLockoutState(updated, now);
  }
  return toLockoutState(record, now);
};

export const recordSecurityFailure = (
  scope: SecurityLockScope,
): SecurityLockoutState => {
  const current = getSecurityLockoutState(scope);
  const now = Date.now();
  if (current.isLockedOut) {
    return current;
  }

  const nextAttempts = current.attempts + 1;
  if (nextAttempts >= SECURITY_LOCKOUT_MAX_ATTEMPTS) {
    const stepIndex = Math.min(
      current.strikeLevel,
      SECURITY_LOCKOUT_STEPS_SEC.length - 1,
    );
    const cooldownSec = SECURITY_LOCKOUT_STEPS_SEC[stepIndex];
    const nextRecord: PersistedLockoutRecord = {
      attempts: 0,
      lockedUntil: now + cooldownSec * 1000,
      strikeLevel: current.strikeLevel + 1,
    };
    writeLockoutRecord(scope, nextRecord);
    return toLockoutState(nextRecord, now);
  }

  const nextRecord: PersistedLockoutRecord = {
    attempts: nextAttempts,
    lockedUntil: 0,
    strikeLevel: current.strikeLevel,
  };
  writeLockoutRecord(scope, nextRecord);
  return toLockoutState(nextRecord, now);
};

export const clearSecurityLockout = (scope: SecurityLockScope): void => {
  try {
    if (typeof localStorage === "undefined") return;
    localStorage.removeItem(`${SECURITY_LOCKOUT_STORAGE_PREFIX}${scope}`);
  } catch {
    // Ignore storage errors
  }
};


export const isWebCryptoAvailable = (): boolean => {
  return (
    typeof window !== "undefined" &&
    typeof window.crypto !== "undefined" &&
    typeof window.crypto.subtle !== "undefined" &&
    typeof window.crypto.getRandomValues === "function"
  );
};

const getPasswordKey = (password: string) =>
  window.crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    { name: "PBKDF2" },
    false,
    ["deriveKey"],
  );

const deriveKey = (
  passwordKey: CryptoKey,
  salt: Uint8Array,
  keyUsage: ["encrypt"] | ["decrypt"],
) =>
  window.crypto.subtle.deriveKey(
    {
      name: "PBKDF2",
      salt: salt as BufferSource,
      iterations: 100000,
      hash: "SHA-256",
    },
    passwordKey,
    { name: "AES-GCM", length: 256 },
    false,
    keyUsage,
  );

export const encryptData = async (
  text: string,
  password: string,
): Promise<string> => {
  if (!isWebCryptoAvailable()) {
    throw new Error(
      "ميزة التشفير تتطلب بيئة آمنة (HTTPS أو تطبيق مثبت).",
    );
  }
  const cleanPassword = String(password || "");
  if (!cleanPassword) {
    throw new Error("يرجى إدخال كلمة مرور التشفير أولاً.");
  }

  try {
    const salt = window.crypto.getRandomValues(new Uint8Array(16));
    const iv = window.crypto.getRandomValues(new Uint8Array(12));
    const passwordKey = await getPasswordKey(cleanPassword);
    const aesKey = await deriveKey(passwordKey, salt, ["encrypt"]);
    const encryptedContent = await window.crypto.subtle.encrypt(
      { name: "AES-GCM", iv: iv },
      aesKey,
      new TextEncoder().encode(text),
    );

    const encryptedContentArr = new Uint8Array(encryptedContent);
    const buff = new Uint8Array(
      salt.byteLength + iv.byteLength + encryptedContentArr.byteLength,
    );
    buff.set(salt, 0);
    buff.set(iv, salt.byteLength);
    buff.set(encryptedContentArr, salt.byteLength + iv.byteLength);

    const base64 = uint8ArrayToBase64(buff);
    return "ENC:" + base64; // Prefix to identify encrypted content
  } catch (e) {
    console.error("Encryption failed:", e);
    throw e;
  }
};

export const decryptData = async (
  encryptedText: string,
  password: string,
): Promise<string> => {
  if (!isWebCryptoAvailable()) {
    throw new Error(
      "ميزة فك التشفير تتطلب بيئة آمنة (HTTPS أو تطبيق مثبت).",
    );
  }
  const cleanPassword = String(password || "");
  if (!cleanPassword) {
    throw new Error("يرجى إدخال كلمة مرور فك التشفير.");
  }

  try {
    if (!encryptedText || !encryptedText.startsWith("ENC:")) {
      throw new Error("صيغة الملف المشفر غير صالحة.");
    }

    const base64 = encryptedText.slice(4); // Remove ENC:
    const buff = base64ToUint8Array(base64);
    if (buff.byteLength <= 28) {
      throw new Error("بيانات التشفير تالفة أو ناقصة.");
    }

    const salt = buff.slice(0, 16);
    const iv = buff.slice(16, 28);
    const data = buff.slice(28);

    const passwordKey = await getPasswordKey(cleanPassword);
    const aesKey = await deriveKey(passwordKey, salt, ["decrypt"]);

    const decryptedContent = await window.crypto.subtle.decrypt(
      { name: "AES-GCM", iv: iv },
      aesKey,
      data,
    );

    return new TextDecoder().decode(decryptedContent);
  } catch (e) {
    console.error("Decryption failed:", e);
    throw new Error("فشل فك التشفير. تأكد من صحة كلمة المرور.");
  }
};

export const isEncrypted = (text: string) =>
  typeof text === "string" && text.startsWith("ENC:");

export interface StrengthAssessment {
  level: "weak" | "medium" | "strong";
  score: number;
  label: string;
  hint: string;
}

export const evaluatePinStrength = (rawPin: string): StrengthAssessment => {
  const pin = normalizeSecurityDigits(rawPin);
  if (pin.length < 4) {
    return {
      level: "weak",
      score: 1,
      label: "قصير جداً",
      hint: "يجب أن يتكون الرمز من 4 أرقام أو أحرف على الأقل.",
    };
  }
  const allSame = /^(\d)\1+$/.test(pin);
  const commonWeak = new Set([
    "1234",
    "4321",
    "12345",
    "123456",
    "654321",
    "0000",
    "1111",
    "2222",
    "1212",
    "2580",
  ]);
  if (allSame || commonWeak.has(pin)) {
    return {
      level: "weak",
      score: 1,
      label: "رمز شائع يسهل تخمينه",
      hint: "يفضل تجنب الأرقام المتكررة أو المتتالية مثل 1234 أو 0000.",
    };
  }
  if (pin.length >= 6) {
    return {
      level: "strong",
      score: 3,
      label: "قوي",
      hint: "طول ممتاز يصعب تخمينه.",
    };
  }
  return {
    level: "medium",
    score: 2,
    label: "متوسط",
    hint: "مقبول، وزيادة الطول إلى 6 خانات تمنحك أماناً أعلى.",
  };
};

export const evaluatePasswordStrength = (
  password: string,
): StrengthAssessment => {
  const pwd = String(password || "");
  if (pwd.length < 6) {
    return {
      level: "weak",
      score: 1,
      label: "ضعيفة",
      hint: "استخدم 6 أحرف/أرقام على الأقل لحماية النسخة الاحتياطية.",
    };
  }
  let variety = 0;
  if (/[a-z]/.test(pwd)) variety++;
  if (/[A-Z]/.test(pwd)) variety++;
  if (/[0-9٠-٩]/.test(pwd)) variety++;
  if (/[^a-zA-Z0-9٠-٩]/.test(pwd)) variety++;

  if (pwd.length >= 10 && variety >= 3) {
    return {
      level: "strong",
      score: 3,
      label: "قوية جداً",
      hint: "حماية عالية بتشفير AES-256-GCM.",
    };
  }
  if (pwd.length >= 8 && variety >= 2) {
    return {
      level: "medium",
      score: 2,
      label: "جيدة",
      hint: "إضافة رموز أو أحرف كبيرة يزيد من قوة التشفير.",
    };
  }
  return {
    level: "weak",
    score: 1,
    label: "سهلة التخمين",
    hint: "امزج بين الحروف والأرقام بطول 8 خانات أو أكثر.",
  };
};

export const verifyEncryptionRoundTrip = async (
  password: string,
): Promise<boolean> => {
  const probe = `ANDREW_CRYPTO_OK_${Date.now()}`;
  const encrypted = await encryptData(probe, password);
  const decrypted = await decryptData(encrypted, password);
  return decrypted === probe;
};
