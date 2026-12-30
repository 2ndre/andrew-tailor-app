
import { Preferences } from '@capacitor/preferences';
import { GoogleAuth } from '@codetrix-studio/capacitor-google-auth';
import { Capacitor } from '@capacitor/core';
import { App as CapacitorApp } from '@capacitor/app';
import { Browser } from '@capacitor/browser';
import { DriveFile } from '../types';
import { isElectron, getIpcRenderer, getNativeBackgroundNotificationsPlugin, getNativeIosBridgePlugin, utf8ToBase64, utf8ToBase64Url } from './platformService';
import { loadSyncAuthStateFromIDB, saveSyncAuthStateToIDB, clearSyncAuthStateInIDB } from './backgroundSyncService';
import { formatArabicError } from './errorHelper';

let isAppUrlListenerAdded = false;
const inFlightManualAuthMap = new Map<string, Promise<boolean>>();
const completedManualAuthKeys = new Map<string, number>();

const extractAuthDedupeKey = (rawInput: string): string => {
    const trimmed = rawInput.trim();
    if (!trimmed) return '';
    try {
        const parsed = new URL(trimmed);
        const search = new URLSearchParams(parsed.search);
        const hash = parsed.hash ? new URLSearchParams(parsed.hash.substring(1)) : null;
        const code = search.get('code') || hash?.get('code');
        if (code) return `code:${code}`;
        const token = search.get('access_token') || hash?.get('access_token');
        if (token) return `token:${token}`;
    } catch {}
    if (trimmed.includes('code=')) {
        const code = trimmed.split('code=')[1].split('&')[0].split('#')[0];
        if (code) return `code:${decodeURIComponent(code)}`;
    }
    if (trimmed.includes('access_token=')) {
        const token = trimmed.split('access_token=')[1].split('&')[0].split('#')[0];
        if (token) return `token:${decodeURIComponent(token)}`;
    }
    return `raw:${trimmed}`;
};

export const setupAppUrlListener = (onSuccess?: () => void, onError?: (err: string) => void) => {
    if (isAppUrlListenerAdded || !Capacitor.isNativePlatform()) return;
    
    CapacitorApp.addListener('appUrlOpen', async (data) => {
        const url = data.url || '';
        if (url.includes('code=') || url.includes('access_token=') || url.includes('oauth2redirect')) {
            // Close the browser if it was opened
            Browser.close().catch(() => {});
            
            try {
                const success = await handleManualUrlToken(url);
                if (success) {
                    if (onSuccess) onSuccess();
                    if (typeof window !== 'undefined') {
                        window.dispatchEvent(new CustomEvent('google-auth-success'));
                    }
                } else {
                    if (onError) onError(lastAuthError || "Failed to exchange code from deep link");
                }
            } catch (e: any) {
                if (onError) onError(e.message || "Deep link auth error");
            }
        }
    });
    isAppUrlListenerAdded = true;
};

// --- CONFIGURATION ---
export const SCOPES_LIST = [
    'https://www.googleapis.com/auth/drive.file',
    'https://www.googleapis.com/auth/gmail.send',
    'https://www.googleapis.com/auth/userinfo.email',
    'https://www.googleapis.com/auth/userinfo.profile',
    'openid'
];
const SCOPES = SCOPES_LIST.join(' ');
const TOKEN_STORAGE_KEY = 'andrew_drive_token';
const REFRESH_TOKEN_KEY = 'andrew_drive_refresh_token';
const TOKEN_EXPIRES_AT_KEY = 'andrew_drive_token_expires_at';
const PERM_CONNECTED_KEY = 'andrew_drive_permanently_connected';
const PKCE_VERIFIER_KEY = 'andrew_oauth_pkce_verifier';
const BACKUP_FILENAME = 'Andrew_System_Database.json';

export type TransferProgressCallback = (progress: number, stageMessage: string) => void;

export interface CloudSessionHealth {
    connected: boolean;
    hasAccessToken: boolean;
    hasRefreshToken: boolean;
    permanentlyConnected: boolean;
    needsReconnect?: boolean;
    sessionState?: 'active' | 'offline' | 'needs_reconnect' | 'disconnected';
    expiresAt: number;
    email: string | null;
    keepAliveActive: boolean;
}

// --- PERSISTENT DUAL-STORAGE HELPERS (Capacitor Preferences + LocalStorage fallback) ---
export const getStoredValue = async (key: string): Promise<string | null> => {
    try {
        const { value } = await Preferences.get({ key });
        if (value && value.trim()) return value.trim();
    } catch {}
    if (typeof window !== 'undefined' && window.localStorage) {
        try {
            const lsVal = window.localStorage.getItem(key);
            if (lsVal && lsVal.trim()) return lsVal.trim();
        } catch {}
    }
    return null;
};

export const setStoredValue = async (key: string, value: string): Promise<void> => {
    try {
        await Preferences.set({ key, value });
    } catch {}
    if (typeof window !== 'undefined' && window.localStorage) {
        try {
            window.localStorage.setItem(key, value);
        } catch {}
    }
    if (
        (key === USER_EMAIL_KEY || key === PERM_CONNECTED_KEY) &&
        value &&
        value.trim()
    ) {
        void syncAuthSnapshotToBackground();
    }
};

export const removeStoredValue = async (key: string): Promise<void> => {
    try {
        await Preferences.remove({ key });
    } catch {}
    if (typeof window !== 'undefined' && window.localStorage) {
        try {
            window.localStorage.removeItem(key);
        } catch {}
    }
};

export const USER_EMAIL_KEY = 'andrew_drive_user_email';

export const hasRefreshToken = async (): Promise<boolean> => {
    const rf = await getStoredValue(REFRESH_TOKEN_KEY);
    return !!(rf && rf.trim());
};

export const isPreviouslyConnected = async (): Promise<boolean> => {
    const perm = await getStoredValue(PERM_CONNECTED_KEY);
    if (perm === 'true') return true;
    const hasRefresh = await hasRefreshToken();
    if (hasRefresh) return true;
    const storedTok = await getStoredValue(TOKEN_STORAGE_KEY);
    if (storedTok && storedTok.trim()) return true;
    const storedEmail = await getStoredValue(USER_EMAIL_KEY);
    if (storedEmail && storedEmail.trim()) return true;
    return false;
};

export const hasPersistentSession = async (): Promise<boolean> => {
    if (accessToken) return true;
    return await isPreviouslyConnected();
};

export const getLastConnectedEmail = async (): Promise<string | null> => {
    return await getStoredValue(USER_EMAIL_KEY);
};

export const WEB_CLIENT_ID = '1024613520156-6ovigofm95r79b0ukf600gvla08loqdf.apps.googleusercontent.com';
export const DESKTOP_CLIENT_ID = '1024613520156-u8co9qakhv1usca7ab4n24sjo1ckvpsi.apps.googleusercontent.com';
export const LEGACY_WEB_ANDROID_CLIENT_ID = '1024613520156-j6i5smgghkvtadjrtqobj88bhci7esi8.apps.googleusercontent.com';
export const LEGACY_DESKTOP_CLIENT_ID = '1093799974528-9fqdjinp0nm8vdkkm3at3pmetfa39176.apps.googleusercontent.com';

const getInitialDefaultClientId = (): string => {
    try {
        if (isElectron()) return DESKTOP_CLIENT_ID;
    } catch {}
    return WEB_CLIENT_ID;
};

let currentClientId = getInitialDefaultClientId();
let currentClientSecret = '';
let currentRedirectUri = '';
let currentProxyUrl = '';
let accessToken: string | null = null;
let lastAuthError = '';

export const normalizeClientIdForPlatform = (
    rawClientId?: string,
    targetPlatform?: SupportedPlatform
): string => {
    const clean = (rawClientId || '').trim();
    const isDesktop = targetPlatform
        ? targetPlatform === 'desktop'
        : isElectron();
    if (!clean) {
        if (targetPlatform === 'ios') {
            const envIos = (((import.meta as any).env?.VITE_GOOGLE_IOS_CLIENT_ID as string) || '').trim();
            return envIos || WEB_CLIENT_ID;
        }
        return isDesktop ? DESKTOP_CLIENT_ID : WEB_CLIENT_ID;
    }
    if (clean === LEGACY_DESKTOP_CLIENT_ID) {
        return DESKTOP_CLIENT_ID;
    }
    if (clean === LEGACY_WEB_ANDROID_CLIENT_ID) {
        return isDesktop ? DESKTOP_CLIENT_ID : WEB_CLIENT_ID;
    }
    return clean;
};

let tokenClient: any;
let cachedServerCapabilities: { hasWebSecret: boolean; hasDesktopSecret: boolean } | null = null;
let keepAliveIntervalId: ReturnType<typeof setInterval> | null = null;
let keepAliveListenersAttached = false;
let silentWebRenewalPromise: Promise<string | null> | null = null;
let lastSilentWebAttemptAt = 0;
let lastPkceVerifier = '';
let settingsConfigApplied = false;
let nativeConfigHydrated = false;
let nativeHasAccountCached = false;
let lastNativeNeedsRecovery = false;
let ongoingRestorePromise: Promise<boolean> | null = null;
const connectionListeners = new Set<(connected: boolean) => void>();

export const subscribeConnectionState = (listener: (connected: boolean) => void): (() => void) => {
    connectionListeners.add(listener);
    return () => {
        connectionListeners.delete(listener);
    };
};

const emitConnectionState = (connected: boolean) => {
    connectionListeners.forEach((cb) => {
        try {
            cb(connected);
        } catch {}
    });
};

export const getLastAuthError = () => lastAuthError;

const generateRandomPkceVerifier = (): string => {
    const charset = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~';
    const bytes = new Uint8Array(64);
    if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
        crypto.getRandomValues(bytes);
    } else {
        for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
    }
    let out = '';
    for (let i = 0; i < bytes.length; i++) out += charset[bytes[i] % charset.length];
    return out;
};

export const preparePkcePair = async (): Promise<{ verifier: string; challenge: string } | null> => {
    try {
        if (typeof crypto === 'undefined' || !crypto.subtle) return null;
        const verifier = generateRandomPkceVerifier();
        const data = new TextEncoder().encode(verifier);
        const digest = await crypto.subtle.digest('SHA-256', data);
        const bytes = new Uint8Array(digest);
        let binary = '';
        for (let i = 0; i < bytes.byteLength; i++) binary += String.fromCharCode(bytes[i]);
        const challenge = btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
        lastPkceVerifier = verifier;
        await setStoredValue(PKCE_VERIFIER_KEY, verifier);
        return { verifier, challenge };
    } catch {
        return null;
    }
};

export const getServerOAuthCapabilities = async (): Promise<{
    hasWebSecret: boolean;
    hasDesktopSecret: boolean;
}> => {
    if (cachedServerCapabilities) return cachedServerCapabilities;
    try {
        const urls = await getServerUrlsToTry();
        for (const base of urls) {
            try {
                const res = await fetch(`${base}/api/oauth/capabilities`);
                if (res.ok) {
                    const data = await res.json();
                    if (typeof data?.hasWebSecret === 'boolean') {
                        cachedServerCapabilities = {
                            hasWebSecret: Boolean(data.hasWebSecret),
                            hasDesktopSecret: Boolean(data.hasDesktopSecret),
                        };
                        return cachedServerCapabilities;
                    }
                }
            } catch {}
        }
    } catch {}
    return { hasWebSecret: false, hasDesktopSecret: false };
};

export const hasClientSecretAvailable = async (
    platform?: SupportedPlatform,
    customClientSecret?: string
): Promise<boolean> => {
    if ((customClientSecret && customClientSecret.trim()) || (currentClientSecret && currentClientSecret.trim())) {
        return true;
    }
    const caps = await getServerOAuthCapabilities();
    if (platform === 'desktop') return caps.hasDesktopSecret;
    return caps.hasWebSecret;
};

let persistentStorageRequested = false;
const ensurePersistentStorage = async (): Promise<void> => {
    if (persistentStorageRequested || typeof navigator === 'undefined') return;
    if (Capacitor.isNativePlatform() || isElectron()) return;
    const storageApi = navigator.storage;
    if (!storageApi || typeof storageApi.persist !== 'function') return;
    persistentStorageRequested = true;
    try {
        const alreadyPersisted =
            typeof storageApi.persisted === 'function' ? await storageApi.persisted() : false;
        if (!alreadyPersisted) {
            await storageApi.persist();
        }
    } catch {}
};

const getServerUrlsToTry = async (): Promise<string[]> => {
    const serverUrlsToTry: string[] = [];
    const seen = new Set<string>();
    const addUnique = (raw?: string | null) => {
        if (raw === undefined || raw === null) return;
        const normalized = String(raw).trim().replace(/\/+$/, '');
        if (seen.has(normalized)) return;
        seen.add(normalized);
        serverUrlsToTry.push(normalized);
    };

    const currentOrigin = typeof window !== 'undefined' ? window.location.origin : null;
    const isHostedHttpOrigin = Boolean(
        currentOrigin &&
        !currentOrigin.includes('localhost') &&
        !currentOrigin.startsWith('file://') &&
        !currentOrigin.startsWith('capacitor://')
    );

    if (typeof window !== 'undefined' && isHostedHttpOrigin && !Capacitor.isNativePlatform()) {
        // Same-origin relative endpoint first (avoids duplicating currentOrigin)
        addUnique('');
    } else if (isHostedHttpOrigin) {
        addUnique(currentOrigin);
    }

    if (currentProxyUrl && currentProxyUrl.startsWith('http')) {
        const normalizedProxy = currentProxyUrl.trim().replace(/\/+$/, '');
        if (!(isHostedHttpOrigin && !Capacitor.isNativePlatform() && normalizedProxy === currentOrigin?.replace(/\/+$/, ''))) {
            addUnique(normalizedProxy);
        }
    }

    try {
        const storedUrl = await getStoredValue('saved_cloud_run_url');
        if (storedUrl && storedUrl.startsWith('http')) {
            addUnique(storedUrl);
        }
    } catch {}

    const prodUrl = 'https://ais-pre-rasdtfi2qyoftmcxklyp4b-177952784165.europe-west3.run.app';
    const devUrl = 'https://ais-dev-rasdtfi2qyoftmcxklyp4b-177952784165.europe-west3.run.app';
    addUnique(prodUrl);
    addUnique(devUrl);

    if (currentRedirectUri && currentRedirectUri.startsWith('http')) {
        try {
            const parsed = new URL(currentRedirectUri);
            if (parsed.origin && !parsed.origin.includes('localhost')) {
                addUnique(parsed.origin);
            }
        } catch {}
    }

    return serverUrlsToTry;
};

const syncAuthSnapshotToBackground = async (
    overrideExpiresAt?: number,
    options?: { clearRefreshToken?: boolean; clearAccessToken?: boolean }
) => {
    try {
        const [storedToken, storedRefresh, storedExpiresAt, storedEmail, storedPerm, serverUrls] = await Promise.all([
            getStoredValue(TOKEN_STORAGE_KEY),
            getStoredValue(REFRESH_TOKEN_KEY),
            getStoredValue(TOKEN_EXPIRES_AT_KEY),
            getStoredValue(USER_EMAIL_KEY),
            getStoredValue(PERM_CONNECTED_KEY),
            getServerUrlsToTry(),
        ]);

        const effectiveAccess = options?.clearAccessToken ? null : (accessToken || storedToken);
        const effectiveRefresh = options?.clearRefreshToken ? null : storedRefresh;
        const parsedExpires = overrideExpiresAt ?? (storedExpiresAt ? parseInt(storedExpiresAt, 10) : 0);
        const permConnected = storedPerm === 'true' || Boolean(effectiveRefresh);

        if (
            !effectiveAccess &&
            !effectiveRefresh &&
            !permConnected &&
            !storedEmail &&
            !options?.clearRefreshToken &&
            !options?.clearAccessToken
        ) {
            return;
        }

        await saveSyncAuthStateToIDB({
            accessToken: options?.clearAccessToken ? null : effectiveAccess,
            refreshToken: options?.clearRefreshToken ? null : effectiveRefresh,
            expiresAt: Number.isFinite(parsedExpires) ? parsedExpires : 0,
            clientId: currentClientId,
            clientSecret: currentClientSecret,
            redirectUri: currentRedirectUri,
            proxyUrl: currentProxyUrl,
            serverUrls: serverUrls.filter((u) => typeof u === 'string' && u.startsWith('http')),
            permanentlyConnected: permConnected,
            ...(storedEmail ? { email: storedEmail } : {}),
        });
    } catch {}
};

/**
 * Flushes the latest Google Drive session & OAuth credentials into every durable vault
 * (IndexedDB + Android SharedPreferences / iOS UserDefaults / Electron userData JSON)
 * before an OTA update, rollback, reload, or native installer upgrade.
 */
export const persistCloudAuthSnapshot = async (): Promise<void> => {
    await syncAuthSnapshotToBackground();
};

const saveTokens = async (tokenData: { access_token?: string; refresh_token?: string; expires_in?: number }) => {
    if (tokenData.access_token) {
        accessToken = tokenData.access_token;
        lastNativeNeedsRecovery = false;
        await setStoredValue(TOKEN_STORAGE_KEY, tokenData.access_token);
        await setStoredValue(PERM_CONNECTED_KEY, 'true');
        emitConnectionState(true);
    }
    // CRITICAL: Only overwrite refresh_token if Google returned a new one!
    // Never erase an existing valid refresh token if not included in the response.
    if (tokenData.refresh_token && tokenData.refresh_token.trim()) {
        await setStoredValue(REFRESH_TOKEN_KEY, tokenData.refresh_token.trim());
        await setStoredValue(PERM_CONNECTED_KEY, 'true');
        emitConnectionState(true);
    }
    const expiresIn = Number(tokenData.expires_in) || 3600;
    // Set expiry 8 minutes (480s) before actual expiration to trigger silent proactive refresh safely
    const expiresAt = Date.now() + Math.max(60, expiresIn - 480) * 1000;
    await setStoredValue(TOKEN_EXPIRES_AT_KEY, expiresAt.toString());
    await syncAuthSnapshotToBackground(expiresAt);
    void ensurePersistentStorage();
    startConnectionKeepAlive();
};

export const updateCredentials = (
    clientId: string,
    clientSecret: string,
    redirectUri?: string,
    proxyUrl?: string
) => {
    currentClientId = normalizeClientIdForPlatform(clientId);
    currentClientSecret = (clientSecret || '').trim();
    if (redirectUri !== undefined) {
        currentRedirectUri = (redirectUri || '').trim();
    }
    if (proxyUrl !== undefined) {
        currentProxyUrl = (proxyUrl || '').trim();
    }
    if (Capacitor.isNativePlatform()) {
        const envIosClientId = (((import.meta as any).env?.VITE_GOOGLE_IOS_CLIENT_ID as string) || '').trim();
        try {
            GoogleAuth.initialize({
                clientId: Capacitor.getPlatform() === 'ios' ? (envIosClientId || WEB_CLIENT_ID) : WEB_CLIENT_ID,
                ...(envIosClientId ? { iosClientId: envIosClientId } : {}),
                scopes: [...SCOPES_LIST],
                grantOfflineAccess: true,
            });
        } catch {}
    }
    tokenClient = null;
    void syncAuthSnapshotToBackground();
};

export type SupportedPlatform = 'web' | 'android' | 'ios' | 'desktop';

export interface PlatformConfig {
  platform: SupportedPlatform;
  platformName: string;
  clientId: string;
  clientSecret: string;
  redirectUri: string;
}

export interface PlatformPresetItem {
  id: SupportedPlatform;
  name: string;
  shortName: string;
  badge: string;
  iconType: 'smartphone' | 'monitor' | 'globe' | 'apple';
  desc: string;
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  scopes: { name: string; desc: string }[];
  features: string[];
}

export const PLATFORM_PRESETS: PlatformPresetItem[] = [
  {
    id: 'android',
    name: 'تطبيق أندرويد (Android / APK)',
    shortName: 'Android',
    badge: 'تطبيق الهاتف',
    iconType: 'smartphone',
    desc: 'مخصص لهواتف وأجهزة أندرويد اللوحية وتطبيقات APK المصدرة.',
    clientId: WEB_CLIENT_ID,
    clientSecret: '',
    redirectUri: 'https://localhost',
    scopes: [
      { name: 'https://www.googleapis.com/auth/drive.file', desc: 'إنشاء وتحديث ملفات النسخ الاحتياطي في مجلد التطبيق الآمن بالدرايف' },
      { name: 'https://www.googleapis.com/auth/gmail.send', desc: 'إرسال نسخ الحسابات والفواتير وكلمات المرور المسترجعة للبريد' },
      { name: 'openid profile email', desc: 'التعرف على اسم وصورة وبريد صاحب الحساب لحماية الدخول' },
    ],
    features: [
      'التكامل الأصلي مع Google Play Services + التدفق المتصفحي (Custom Tabs)',
      'دعم الروابط العميقة (Deep Links: andrew://oauth2redirect)',
      'الاستعادة التلقائية للجلسة ومزامنة الخلفية في Android JobScheduler',
    ]
  },
  {
    id: 'desktop',
    name: 'برنامج الكمبيوتر وويندوز (Windows / PC / Electron)',
    shortName: 'Windows PC',
    badge: 'كمبيوتر وسطح المكتب',
    iconType: 'monitor',
    desc: 'مخصص لأجهزة الكمبيوتر التي تعمل بنظام ويندوز أو ماك بنسخة سطح المكتب.',
    clientId: DESKTOP_CLIENT_ID,
    clientSecret: '',
    redirectUri: 'http://localhost',
    scopes: [
      { name: 'https://www.googleapis.com/auth/drive.file', desc: 'مزامنة قاعدة بيانات المشغل مع Google Drive على السحابة' },
      { name: 'https://www.googleapis.com/auth/gmail.send', desc: 'إرسال تقارير المبيعات ونفقات المشغل إلى بريدك الإلكتروني' },
      { name: 'openid profile email', desc: 'مصادقة المستخدم وعرض الحساب النشط على سطح المكتب' },
    ],
    features: [
      'خادم Loopback محلي آمن عبر متصفح النظام الرسمي http://127.0.0.1',
      'حفظ وتحديث فوري للبيانات مع دعم تعدد النوافذ والطباعة السريعة',
      'تحديث صامت لرمز الوصول (Silent Refresh Token) يدوم شهوراً',
    ]
  },
  {
    id: 'web',
    name: 'الويب وتطبيق PWA (Web Browser & PWA)',
    shortName: 'Web PWA',
    badge: 'المتصفح والويب',
    iconType: 'globe',
    desc: 'مخصص للعمل عبر متصفحات كروم وإيدج وفايرفوكس وتطبيق الويب التقدمي PWA.',
    clientId: WEB_CLIENT_ID,
    clientSecret: '',
    redirectUri: typeof window !== 'undefined' && window.location.origin ? (window.location.origin + '/') : '',
    scopes: [
      { name: 'https://www.googleapis.com/auth/drive.file', desc: 'إدارة ملف قاعدة البيانات Andrew_System_Database.json بالسحاب' },
      { name: 'https://www.googleapis.com/auth/gmail.send', desc: 'إرسال الفواتير والإشعارات عبر خادم البريد السحابي' },
      { name: 'openid profile email', desc: 'تسجيل الدخول الموحد بلمسة واحدة عبر Google Identity Services' },
    ],
    features: [
      'نافذة منبثقة معتمدة من Google Identity Services بلمسة واحدة',
      'مزامنة صامتة بالخلفية عبر Service Worker وتشفير المفاتيح محلياً',
      'بروكسي خادم مدمج لتجاوز قيود CORS بأمان وموثوقية عالية',
    ]
  },
  {
    id: 'ios',
    name: 'أجهزة أبل وآيفون (iPhone & iPad / iOS)',
    shortName: 'Apple iOS',
    badge: 'آيفون وآيباد',
    iconType: 'apple',
    desc: 'مخصص لأجهزة iPhone و iPad ومتصفح Safari مع دعم AirPrint والمزامنة اللاسلكية.',
    clientId: ((((import.meta as any).env?.VITE_GOOGLE_IOS_CLIENT_ID as string) || '').trim()) || WEB_CLIENT_ID,
    clientSecret: '',
    redirectUri: 'https://localhost',
    scopes: [
      { name: 'https://www.googleapis.com/auth/drive.file', desc: 'حفظ وتأمين بيانات المشغل في حساب Google Drive الخاص بالمستخدم' },
      { name: 'https://www.googleapis.com/auth/gmail.send', desc: 'إرسال إيصالات الاستلام والمقاسات عبر جيميل للعملاء' },
      { name: 'openid profile email', desc: 'إثبات الهوية المعتمد على أجهزة iOS' },
    ],
    features: [
      'توافق كامل مع Safari وWebKit ودعم iOS Client ID الأصلي عند إعداده',
      'توجيه آمن مع PKCE عبر https://localhost أو الروابط العميقة andrew://',
      'تزامن سريع للبيانات بين أجهزة الآيفون وباقي الأجهزة في المشغل',
    ]
  }
];

// Automatic detection of device platform and optimal credentials
export const getPlatformDefaultConfig = (): PlatformConfig => {
  if (isElectron()) {
    return {
      platform: 'desktop',
      platformName: 'برنامج الكمبيوتر (Windows / PC / Electron)',
      clientId: DESKTOP_CLIENT_ID,
      clientSecret: '',
      redirectUri: 'http://localhost',
    };
  }

  const capPlatform = Capacitor.isNativePlatform() ? Capacitor.getPlatform() : '';
  const isAndroid = capPlatform === 'android' || (!capPlatform && typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent));
  if (isAndroid) {
    return {
      platform: 'android',
      platformName: 'تطبيق الأندرويد (Android / APK)',
      clientId: WEB_CLIENT_ID,
      clientSecret: '',
      redirectUri: 'https://localhost',
    };
  }

  const isIOS = capPlatform === 'ios' || (typeof navigator !== 'undefined' && (/iPhone|iPad|iPod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)));
  if (isIOS) {
    const envIosClientId = (((import.meta as any).env?.VITE_GOOGLE_IOS_CLIENT_ID as string) || '').trim();
    return {
      platform: 'ios',
      platformName: 'أجهزة أبل (iPhone & iPad / iOS)',
      clientId: envIosClientId || WEB_CLIENT_ID,
      clientSecret: '',
      redirectUri: 'https://localhost',
    };
  }

  return {
    platform: 'web',
    platformName: 'الويب والمتصفح (Web / PWA)',
    clientId: WEB_CLIENT_ID,
    clientSecret: '',
    redirectUri: typeof window !== 'undefined' && window.location.origin ? (window.location.origin + '/') : '',
  };
};

// Electron helpers imported from ./platformService

// --- DYNAMIC SCRIPT LOADER (For Offline Compatibility) ---
const loadGoogleScript = (): Promise<void> => {
    return new Promise((resolve, reject) => {
        if ((window as any).google && (window as any).google.accounts) {
            resolve();
            return;
        }
        
        if (!navigator.onLine) {
            reject(new Error("لا يوجد اتصال بالإنترنت لتحميل خدمة جوجل."));
            return;
        }

        const script = document.createElement('script');
        script.src = 'https://accounts.google.com/gsi/client';
        script.async = true;
        script.defer = true;
        script.onload = () => resolve();
        script.onerror = () => reject(new Error("فشل تحميل مكتبة جوجل."));
        document.body.appendChild(script);
    });
};

// --- ADAPTIVE TIMEOUT + RESILIENT FETCH FOR WEAK NETWORKS ---
const fetchWithTimeout = async (url: string, options: RequestInit = {}, timeoutMs = 45000): Promise<Response> => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
        const mergedOptions: RequestInit = {
            ...options,
            signal: options.signal || controller.signal,
        };
        return await fetch(url, mergedOptions);
    } finally {
        clearTimeout(timer);
    }
};

// --- MANUAL TOKEN EXCHANGE (Code Flow + PKCE) ---
const exchangeCodeForToken = async (
    code: string,
    redirectUri: string = 'https://localhost',
    options?: { usePkce?: boolean }
): Promise<boolean> => {
    try {
        lastAuthError = '';
        let tokenData: any = null;
        let proxySuccess = false;
        let sawMissingSecret = false;
        const usePkce = options?.usePkce !== false;
        const storedVerifier = usePkce
            ? (lastPkceVerifier || (await getStoredValue(PKCE_VERIFIER_KEY)) || '')
            : '';

        const currentOrigin = typeof window !== 'undefined' ? window.location.origin : null;
        const serverUrlsToTry = await getServerUrlsToTry();

        // 1. Try server-side proxy exchange (bypasses CORS completely)
        for (const serverUrl of serverUrlsToTry) {
            try {
                const proxyRes = await fetchWithTimeout(`${serverUrl}/api/oauth/exchange`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        code,
                        client_id: currentClientId,
                        client_secret: currentClientSecret,
                        redirect_uri: redirectUri,
                        grant_type: 'authorization_code',
                        ...(storedVerifier ? { code_verifier: storedVerifier } : {}),
                    })
                }, 25000);
                
                if (proxyRes.ok) {
                    const data = await proxyRes.json();
                    if (data && data.access_token) {
                        tokenData = data;
                        proxySuccess = true;
                        break;
                    }
                } else {
                    const errorText = await proxyRes.text();
                    if (errorText.includes('client_secret') || errorText.includes('invalid_client')) {
                        sawMissingSecret = true;
                    }
                    
                    if (proxyRes.status >= 400 && proxyRes.status < 500) {
                        if (errorText.includes('invalid_grant')) {
                           lastAuthError = "انتهت صلاحية رمز التحقق أو تم استخدامه مسبقاً. يرجى فتح رابط تسجيل الدخول من جديد.";
                           return false;
                        }
                        if (errorText.includes('invalid_client') && !storedVerifier && !currentClientSecret) {
                           lastAuthError = "معرّف العميل أو المفتاح السري غير مكتمل لتبادل الرمز.";
                           return false;
                        }
                    }
                }
            } catch (e) {
                console.warn(`Proxy exchange failed for server URL ${serverUrl}:`, e);
            }
        }

        if (proxySuccess && tokenData) {
            lastPkceVerifier = '';
            await removeStoredValue(PKCE_VERIFIER_KEY);
            await saveTokens(tokenData);
            return true;
        }

        if (sawMissingSecret && !currentClientSecret && !storedVerifier) {
            lastAuthError = "الخادم غير مزوّد بالمفتاح السري لتبادل الرمز (Code). سيتم استخدام الربط المباشر عبر الرمز الفوري.";
            return false;
        }

        // 2. Direct Fallback exchange with multiple self-healing redirectURIs
        const redirectUrisToTry = [
            redirectUri,
            'https://localhost',
            'https://localhost/',
            'http://localhost',
            'http://localhost/',
            'andrew://oauth2redirect',
            'andrewtailor://oauth2redirect',
            currentRedirectUri,
            currentOrigin || '',
            (currentOrigin ? currentOrigin + '/' : ''),
            ''
        ].filter((val, idx, self) => val !== undefined && self.indexOf(val) === idx);

        for (const uri of redirectUrisToTry) {
            try {
                const bodyParams: Record<string, string> = {
                    code,
                    client_id: currentClientId,
                    grant_type: 'authorization_code'
                };
                if (currentClientSecret) {
                    bodyParams.client_secret = currentClientSecret;
                }
                if (storedVerifier) {
                    bodyParams.code_verifier = storedVerifier;
                }
                if (uri) {
                    bodyParams.redirect_uri = uri;
                }

                const response = await fetchWithTimeout('https://oauth2.googleapis.com/token', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
                    body: new URLSearchParams(bodyParams).toString()
                }, 25000);

                const data = await response.json();
                if (data && data.access_token) {
                    lastPkceVerifier = '';
                    await removeStoredValue(PKCE_VERIFIER_KEY);
                    await saveTokens(data);
                    return true;
                }
            } catch {}
        }

        return false;
    } catch (e) {
        console.error("Critical error in exchanging code:", e);
        return false;
    }
};

const refreshManualToken = async (): Promise<string | null> => {
    try {
        const refreshToken = (await getStoredValue(REFRESH_TOKEN_KEY))?.trim() || '';
        if (!refreshToken || !currentClientId) return null;
        if (typeof navigator !== 'undefined' && navigator.onLine === false) return null;

        const serverUrlsToTry = await getServerUrlsToTry();
        let sawProxyInvalidGrant = false;

        // Try proxy token refresh (CORS bypass & server-side client_secret support)
        for (const serverUrl of serverUrlsToTry) {
            try {
                const proxyRes = await fetchWithTimeout(`${serverUrl}/api/oauth/exchange`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        client_id: currentClientId,
                        client_secret: currentClientSecret,
                        refresh_token: refreshToken,
                        grant_type: 'refresh_token'
                    })
                }, 10000);
                
                if (proxyRes.ok) {
                    const data = await proxyRes.json();
                    if (data && data.access_token) {
                        await saveTokens(data);
                        return data.access_token;
                    }
                } else {
                    const errorText = await proxyRes.text();
                    // Flag invalid_grant from proxy, but verify directly with Google before wiping permanent token
                    if (
                        typeof navigator !== 'undefined' &&
                        navigator.onLine &&
                        proxyRes.status === 400 &&
                        (errorText.includes('"invalid_grant"') || errorText.includes('Token has been expired or revoked'))
                    ) {
                        sawProxyInvalidGrant = true;
                    }
                }
            } catch {}
        }

        // Direct token refresh fallback (also confirms whether proxy invalid_grant is genuine)
        const bodyParams: Record<string, string> = {
            refresh_token: refreshToken,
            client_id: currentClientId,
            grant_type: 'refresh_token'
        };
        if (currentClientSecret) {
            bodyParams.client_secret = currentClientSecret;
        }

        let directInvalidGrant = false;
        let sawDirectNetworkOk = false;
        try {
            const response = await fetchWithTimeout('https://oauth2.googleapis.com/token', {
                method: 'POST',
                headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
                body: new URLSearchParams(bodyParams).toString()
            }, 15000);
            sawDirectNetworkOk = true;
            const data = await response.json().catch(() => null);
            if (data && data.access_token) {
                await saveTokens(data);
                return data.access_token;
            }
            if (
                typeof navigator !== 'undefined' &&
                navigator.onLine &&
                data &&
                data.error === 'invalid_grant'
            ) {
                directInvalidGrant = true;
            }
        } catch {
            // Transient network error on direct Google call
        }

        // Only clear refresh_token when online, config has been applied, Google directly confirmed invalid_grant,
        // AND no sibling tab/SW/native worker rotated a newer refresh_token while this request was in flight.
        if (
            typeof navigator !== 'undefined' &&
            navigator.onLine &&
            directInvalidGrant &&
            (settingsConfigApplied || nativeConfigHydrated)
        ) {
            await hydrateFromNativeCredentials();
            const latestRefresh = (await getStoredValue(REFRESH_TOKEN_KEY))?.trim() || '';
            if (latestRefresh && latestRefresh !== refreshToken) {
                const latestTok = (await getStoredValue(TOKEN_STORAGE_KEY))?.trim() || '';
                const latestExpStr = await getStoredValue(TOKEN_EXPIRES_AT_KEY);
                const latestExp = latestExpStr ? parseInt(latestExpStr, 10) : 0;
                if (latestTok && latestExp > Date.now() + 30000) {
                    accessToken = latestTok;
                    emitConnectionState(true);
                    return latestTok;
                }
                return null;
            }
            console.warn("Refresh token was explicitly revoked by Google. Clearing refresh token while preserving account identity.");
            await removeStoredValue(TOKEN_STORAGE_KEY);
            await removeStoredValue(REFRESH_TOKEN_KEY);
            await removeStoredValue(TOKEN_EXPIRES_AT_KEY);
            await syncAuthSnapshotToBackground(0, { clearAccessToken: true, clearRefreshToken: true });
        } else if (sawProxyInvalidGrant && !sawDirectNetworkOk) {
            console.warn("Proxy returned invalid_grant but Google direct verification failed; preserving refresh token.");
        }
        
        return null;
    } catch (e) {
        console.warn("Manual refresh transient failure (preserving permanent session):", e);
        return null;
    }
};

/**
 * Silent non-interactive token renewal for Web GIS users who didn't receive an offline refresh_token.
 * Uses `prompt: ''` with saved `hint: email` so no screen or consent popup interrupts the user.
 */
const trySilentWebTokenRenewal = async (forceBypassCooldown = false): Promise<string | null> => {
    if (typeof window === 'undefined' || Capacitor.isNativePlatform() || isElectron()) return null;
    if (typeof navigator !== 'undefined' && !navigator.onLine) return null;
    const perm = await getStoredValue(PERM_CONNECTED_KEY);
    const savedEmail = await getLastConnectedEmail();
    if (perm !== 'true' && !savedEmail) return null;

    if (silentWebRenewalPromise) return silentWebRenewalPromise;
    if (!forceBypassCooldown && Date.now() - lastSilentWebAttemptAt < 20000) return null;
    lastSilentWebAttemptAt = Date.now();

    silentWebRenewalPromise = (async () => {
        try {
            await loadGoogleScript();
            const google = (window as any).google;
            if (!google?.accounts?.oauth2 || !currentClientId) return null;

            return await new Promise<string | null>((resolve) => {
                let done = false;
                const finish = (tok: string | null) => {
                    if (done) return;
                    done = true;
                    resolve(tok);
                };
                const timer = setTimeout(() => finish(null), 9000);
                try {
                    const client = google.accounts.oauth2.initTokenClient({
                        client_id: currentClientId,
                        scope: SCOPES,
                        include_granted_scopes: true,
                        callback: async (resp: any) => {
                            clearTimeout(timer);
                            if (resp?.access_token) {
                                await saveTokens({
                                    access_token: resp.access_token,
                                    expires_in: Number(resp.expires_in) || 3600,
                                });
                                finish(resp.access_token);
                            } else {
                                finish(null);
                            }
                        },
                        error_callback: () => {
                            clearTimeout(timer);
                            finish(null);
                        },
                    });
                    const opts: Record<string, string> = { prompt: '' };
                    if (savedEmail) opts.hint = savedEmail;
                    client.requestAccessToken(opts);
                } catch {
                    clearTimeout(timer);
                    finish(null);
                }
            });
        } catch {
            return null;
        } finally {
            silentWebRenewalPromise = null;
        }
    })();

    return silentWebRenewalPromise;
};

let ongoingRefreshPromise: Promise<string | null> | null = null;

const refreshNativeToken = async (forceBypassCooldown = false): Promise<string | null> => {
    if (ongoingRefreshPromise) return ongoingRefreshPromise;

    ongoingRefreshPromise = (async () => {
        // First adopt any fresh token already renewed by the Service Worker, Android worker, or another tab
        if (!forceBypassCooldown) {
            await hydrateFromNativeCredentials();
            const [latestTok, latestExpStr] = await Promise.all([
                getStoredValue(TOKEN_STORAGE_KEY),
                getStoredValue(TOKEN_EXPIRES_AT_KEY),
            ]);
            const latestExp = latestExpStr ? parseInt(latestExpStr, 10) : 0;
            if (latestTok && latestExp > Date.now() + 60000) {
                accessToken = latestTok;
                emitConnectionState(true);
                return latestTok;
            }
        }

        const manualRefreshed = await refreshManualToken();
        if (manualRefreshed) return manualRefreshed;

        if (Capacitor.isNativePlatform()) {
            const nativeBg = getNativeBackgroundNotificationsPlugin();
            if (nativeBg?.getNativeGoogleDriveToken) {
                const cachedOldToken = accessToken || (await getStoredValue(TOKEN_STORAGE_KEY)) || '';
                const savedEmail = (await getStoredValue(USER_EMAIL_KEY)) || '';
                for (let attempt = 0; attempt < 2; attempt++) {
                    try {
                        const nativeRes = await nativeBg.getNativeGoogleDriveToken({
                            forceRefresh: forceBypassCooldown || attempt > 0,
                            oldToken: cachedOldToken,
                            email: savedEmail,
                        });
                        if (nativeRes?.token) {
                            lastNativeNeedsRecovery = false;
                            if (nativeRes.email && nativeRes.email.trim()) {
                                await setStoredValue(USER_EMAIL_KEY, nativeRes.email.trim());
                            }
                            nativeHasAccountCached = true;
                            const expiresInSec =
                                nativeRes.expiresAt && nativeRes.expiresAt > Date.now() + 60000
                                    ? Math.max(120, Math.round((nativeRes.expiresAt - Date.now()) / 1000) + 480)
                                    : 3600;
                            await saveTokens({ access_token: nativeRes.token, expires_in: expiresInSec });
                            return nativeRes.token;
                        }
                        if (nativeRes?.needsRecovery) {
                            lastNativeNeedsRecovery = true;
                            break;
                        }
                        if (attempt === 0 && (typeof navigator === 'undefined' || navigator.onLine !== false)) {
                            await new Promise((r) => setTimeout(r, 900));
                        }
                    } catch (e) {
                        console.warn("Native Google Drive token refresh failed:", e);
                        if (attempt === 0 && (typeof navigator === 'undefined' || navigator.onLine !== false)) {
                            await new Promise((r) => setTimeout(r, 900));
                        }
                    }
                }
            }
        } else {
            const silentWeb = await trySilentWebTokenRenewal(forceBypassCooldown);
            if (silentWeb) return silentWeb;
        }
        return null;
    })();

    try {
        return await ongoingRefreshPromise;
    } finally {
        ongoingRefreshPromise = null;
    }
};

export const startConnectionKeepAlive = () => {
    if (typeof window === 'undefined') return;
    if (!keepAliveIntervalId) {
        keepAliveIntervalId = setInterval(() => {
            void checkAndProactivelyRenewToken();
        }, 4 * 60 * 1000);
    }
    if (!keepAliveListenersAttached) {
        keepAliveListenersAttached = true;
        window.addEventListener('online', () => {
            void (async () => {
                await checkAndProactivelyRenewToken(true);
                setTimeout(() => {
                    if (typeof navigator !== 'undefined' && navigator.onLine) {
                        void checkAndProactivelyRenewToken(true);
                    }
                }, 3000);
            })();
        });
        document.addEventListener('visibilitychange', () => {
            if (document.visibilityState === 'visible') {
                void checkAndProactivelyRenewToken();
            }
        });
        window.addEventListener('pageshow', () => {
            void checkAndProactivelyRenewToken();
        });
        window.addEventListener('focus', () => {
            void checkAndProactivelyRenewToken();
        });
        // Adopt tokens silently refreshed by the Service Worker in the background
        if (typeof navigator !== 'undefined' && navigator.serviceWorker) {
            navigator.serviceWorker.addEventListener('message', (event) => {
                const msg = event.data;
                if (msg?.type === 'AUTH_TOKEN_REFRESHED' && typeof msg.accessToken === 'string' && msg.accessToken.trim()) {
                    const freshToken = msg.accessToken.trim();
                    accessToken = freshToken;
                    void (async () => {
                        await setStoredValue(TOKEN_STORAGE_KEY, freshToken);
                        await setStoredValue(PERM_CONNECTED_KEY, 'true');
                        if (msg.refreshToken && typeof msg.refreshToken === 'string' && msg.refreshToken.trim()) {
                            await setStoredValue(REFRESH_TOKEN_KEY, msg.refreshToken.trim());
                        }
                        const parsedExp = msg.expiresAt ? Number(msg.expiresAt) : 0;
                        if (parsedExp > Date.now()) {
                            await setStoredValue(TOKEN_EXPIRES_AT_KEY, String(parsedExp));
                        }
                        await syncAuthSnapshotToBackground(parsedExp > Date.now() ? parsedExp : undefined);
                        emitConnectionState(true);
                    })();
                }
            });
        }
    }
};

const checkAndProactivelyRenewToken = async (forceCheck = false) => {
    try {
        if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
        await hydrateFromNativeCredentials();
        const perm = await isPreviouslyConnected();
        if (!perm) return;
        const storedExpiresAt = await getStoredValue(TOKEN_EXPIRES_AT_KEY);
        const expiresAt = storedExpiresAt ? parseInt(storedExpiresAt, 10) : 0;
        const refreshLeadMs = 5 * 60 * 1000;
        const needsRefresh = forceCheck
            ? (!accessToken || !expiresAt || Date.now() >= expiresAt - refreshLeadMs)
            : (!expiresAt || Date.now() >= expiresAt - refreshLeadMs);
        if (needsRefresh) {
            const refreshed = await refreshNativeToken(forceCheck);
            if (refreshed) {
                accessToken = refreshed;
                emitConnectionState(true);
            }
        }
    } catch {}
};

export const getSessionHealth = async (): Promise<CloudSessionHealth> => {
    await hydrateFromNativeCredentials();
    const [rf, email, expStr, perm, storedTok] = await Promise.all([
        hasRefreshToken(),
        getLastConnectedEmail(),
        getStoredValue(TOKEN_EXPIRES_AT_KEY),
        getStoredValue(PERM_CONNECTED_KEY),
        getStoredValue(TOKEN_STORAGE_KEY),
    ]);
    const expiresAt = expStr ? parseInt(expStr, 10) : 0;
    const isTokenUnexpired = Boolean(storedTok && expiresAt > Date.now() + 30000);
    const hasLiveToken = Boolean(accessToken || isTokenUnexpired);
    const isOnlineNow = typeof navigator === 'undefined' ? true : navigator.onLine !== false;
    const hasDurableNativeIdentity = Boolean(
        Capacitor.isNativePlatform() && perm === 'true' && email && !lastNativeNeedsRecovery
    );
    const hasDurableAuth = Boolean(rf || nativeHasAccountCached || hasDurableNativeIdentity);
    const hasSavedIdentity = Boolean(hasDurableAuth || perm === 'true' || email || storedTok);

    let sessionState: 'active' | 'offline' | 'needs_reconnect' | 'disconnected' = 'disconnected';
    if (hasLiveToken || (hasDurableAuth && !lastNativeNeedsRecovery)) {
        sessionState = isOnlineNow ? 'active' : 'offline';
    } else if (!isOnlineNow && hasSavedIdentity) {
        sessionState = 'offline';
    } else if (isOnlineNow && (perm === 'true' || Boolean(email))) {
        sessionState = 'needs_reconnect';
    }

    const needsReconnect = sessionState === 'needs_reconnect';
    const connected = sessionState === 'active' || sessionState === 'offline';

    return {
        connected,
        hasAccessToken: Boolean(accessToken),
        hasRefreshToken: rf,
        permanentlyConnected: Boolean(hasDurableAuth || perm === 'true'),
        needsReconnect,
        sessionState,
        expiresAt,
        email,
        keepAliveActive: Boolean(keepAliveIntervalId),
    };
};

const isGoogleApiHostUrl = (url: string): boolean => {
  try {
    const parsed = new URL(url);
    const h = parsed.hostname.toLowerCase();
    return (
      h === 'www.googleapis.com' ||
      h === 'gmail.googleapis.com' ||
      h === 'oauth2.googleapis.com' ||
      h.endsWith('.googleapis.com') ||
      h.endsWith('.googleusercontent.com')
    );
  } catch {
    return false;
  }
};

// Helper: Resilient Fetch with Adaptive Timeout, Jitter Backoff & Transparent 401 Auto-Refresh
const fetchWithRetry = async (
    url: string,
    options: RequestInit,
    retries = 4,
    backoff = 900,
    timeoutMs = 55000
): Promise<Response> => {
  try {
    const headers = options.headers instanceof Headers 
      ? options.headers 
      : new Headers(options.headers || {});
    
    if (accessToken) {
        headers.set('Authorization', 'Bearer ' + accessToken);
    }
    options.headers = headers;

    let res: Response;
    try {
      res = await fetchWithTimeout(url, options, timeoutMs);
    } catch (directErr: any) {
      // If direct fetch fails (CORS block, DNS hiccup, or flaky ISP route), try server proxy fallback
      if (typeof window !== 'undefined' && isGoogleApiHostUrl(url)) {
        try {
          const proxyHeaders: Record<string, string> = {
            'x-target-url': url,
          };
          if (accessToken) {
            proxyHeaders['Authorization'] = 'Bearer ' + accessToken;
          }
          ['Accept', 'Content-Type', 'Content-Range', 'Range', 'X-Upload-Content-Type', 'X-Upload-Content-Length'].forEach((h) => {
            const v = headers.get(h);
            if (v) proxyHeaders[h] = v;
          });
          res = await fetchWithTimeout('/api/google-proxy', {
            method: options.method || 'GET',
            headers: proxyHeaders,
            body: options.body,
          }, Math.max(timeoutMs, 85000));
        } catch {
          throw directErr;
        }
      } else {
        throw directErr;
      }
    }

    if (res.status === 401) {
        console.log("401 Unauthorized received. Silently renewing token...");
        // Always bypass silent-renewal cooldown on a real 401 response
        const previousToken = accessToken;
        let newToken = await refreshNativeToken(true);
        if (!newToken) {
            await hydrateFromNativeCredentials();
            const [vaultTok, vaultExpStr] = await Promise.all([
                getStoredValue(TOKEN_STORAGE_KEY),
                getStoredValue(TOKEN_EXPIRES_AT_KEY),
            ]);
            const vaultExp = vaultExpStr ? parseInt(vaultExpStr, 10) : 0;
            if (vaultTok && vaultTok !== previousToken && vaultExp > Date.now() + 30000) {
                accessToken = vaultTok;
                newToken = vaultTok;
                emitConnectionState(true);
            }
        }
        
        if (newToken) {
            (options.headers as Headers).set('Authorization', 'Bearer ' + newToken);
            return await fetchWithTimeout(url, options, timeoutMs);
        } else {
            // Preserve permanent session & refresh token — only clear transient memory accessToken
            console.warn("Refresh attempt deferred (offline or waiting for user interaction). Keeping permanent session intact.");
            accessToken = null;
            if (typeof navigator === 'undefined' || navigator.onLine !== false) {
                await removeStoredValue(TOKEN_STORAGE_KEY);
            }
            throw new Error("Token expired");
        }
    }

    if ((res.status === 408 || res.status === 429 || res.status >= 500) && retries > 0) {
        throw new Error(`Retryable HTTP Error: ${res.status}`);
    }
    return res;
  } catch (err: any) {
    const msg = String(err?.message || '');
    const isTransient =
      err?.name === 'AbortError' ||
      msg === 'Failed to fetch' ||
      err?.name === 'TypeError' ||
      msg.includes('network') ||
      msg.includes('timeout') ||
      msg.startsWith('Retryable HTTP Error') ||
      msg.startsWith('Server Error');

    if (isTransient && retries > 0) {
      const jitter = Math.floor(Math.random() * 400);
      await new Promise(r => setTimeout(r, backoff + jitter));
      return fetchWithRetry(url, options, retries - 1, Math.min(backoff * 1.8, 12000), timeoutMs);
    }
    throw err;
  }
};

export const setConfig = (clientId: string, _apiKey: string, clientSecret: string = '', redirectUri: string = '', proxyUrl: string = '') => {
  const platformDefault = getPlatformDefaultConfig();
  const finalClientId = normalizeClientIdForPlatform(clientId, platformDefault.platform);
  const finalClientSecret = (clientSecret || '').trim();
  const finalRedirectUri = (redirectUri || '').trim() || platformDefault.redirectUri;
  const finalProxyUrl = (proxyUrl || '').trim();

  currentClientId = finalClientId;
  currentClientSecret = finalClientSecret;
  currentRedirectUri = finalRedirectUri;
  currentProxyUrl = finalProxyUrl;
  settingsConfigApplied = true;
  
  if (typeof window !== 'undefined' && window.location.origin) {
    const origin = window.location.origin;
    if (origin.startsWith('http') && !origin.includes('localhost')) {
      setStoredValue('saved_cloud_run_url', origin).catch(() => {});
    }
  }

  if (Capacitor.isNativePlatform()) {
      const envIosClientId = (((import.meta as any).env?.VITE_GOOGLE_IOS_CLIENT_ID as string) || '').trim();
      try {
          GoogleAuth.initialize({
              clientId: Capacitor.getPlatform() === 'ios' ? (envIosClientId || WEB_CLIENT_ID) : WEB_CLIENT_ID,
              ...(envIosClientId ? { iosClientId: envIosClientId } : {}),
              scopes: [...SCOPES_LIST],
              grantOfflineAccess: true,
          });
      } catch {}
  }
  tokenClient = null;
  startConnectionKeepAlive();
  void syncAuthSnapshotToBackground();
};

export const hasToken = () => !!accessToken;

export const getUserInfo = async (): Promise<{name?: string, email?: string, picture?: string} | null> => {
    try {
        if (!accessToken) return null;
        const res = await fetchWithRetry('https://www.googleapis.com/oauth2/v3/userinfo', {
            method: 'GET',
        }, 2, 600, 15000);
        if (res.ok) {
            const data = await res.json();
            if (data && data.email) {
                await setStoredValue(USER_EMAIL_KEY, data.email);
                void syncAuthSnapshotToBackground();
            }
            return data;
        }
        return null;
    } catch(e: any) {
        if (e && (e.message === "Token expired" || e.message === "Failed to fetch" || e.name === "TypeError")) {
            console.warn("User info fetch skipped:", e.message || e);
        } else {
            console.warn("Could not fetch user info:", e?.message || e);
        }
        return null;
    }
};

let nativeGoogleAuthInitialized = false;

interface HydratableCloudCreds {
    hasCredentials?: boolean;
    hasNativeAccount?: boolean;
    isConnected?: boolean;
    permanentlyConnected?: boolean;
    accessToken?: string | null;
    refreshToken?: string | null;
    expiresAt?: number;
    clientId?: string;
    clientSecret?: string;
    redirectUri?: string;
    proxyUrl?: string;
    email?: string;
}

const applyHydratedCredentials = async (creds: HydratableCloudCreds | null | undefined): Promise<void> => {
    if (!creds) return;

    if (creds.hasNativeAccount) {
        nativeHasAccountCached = true;
    }

    const hasAnyData = Boolean(
        creds.hasCredentials ||
        creds.hasNativeAccount ||
        creds.isConnected ||
        creds.permanentlyConnected ||
        (creds.accessToken && creds.accessToken.trim()) ||
        (creds.refreshToken && creds.refreshToken.trim()) ||
        (creds.email && creds.email.trim())
    );
    if (!hasAnyData) return;

    if (creds.clientId && creds.clientId.trim()) {
        const normalized = normalizeClientIdForPlatform(creds.clientId);
        if (!currentClientId || currentClientId === getInitialDefaultClientId()) {
            currentClientId = normalized;
        }
        nativeConfigHydrated = true;
    }
    if (creds.clientSecret && creds.clientSecret.trim() && !currentClientSecret) {
        currentClientSecret = creds.clientSecret.trim();
    }
    if (creds.redirectUri && creds.redirectUri.trim() && !currentRedirectUri) {
        currentRedirectUri = creds.redirectUri.trim();
    }
    if (creds.proxyUrl && creds.proxyUrl.trim() && !currentProxyUrl) {
        currentProxyUrl = creds.proxyUrl.trim();
    }

    const [storedRf, storedTok, storedExpStr, storedEmail, storedPerm] = await Promise.all([
        getStoredValue(REFRESH_TOKEN_KEY),
        getStoredValue(TOKEN_STORAGE_KEY),
        getStoredValue(TOKEN_EXPIRES_AT_KEY),
        getStoredValue(USER_EMAIL_KEY),
        getStoredValue(PERM_CONNECTED_KEY),
    ]);

    const writeRaw = async (key: string, val: string) => {
        try {
            await Preferences.set({ key, value: val });
        } catch {}
        if (typeof window !== 'undefined' && window.localStorage) {
            try {
                window.localStorage.setItem(key, val);
            } catch {}
        }
    };

    if (creds.email && creds.email.trim() && !storedEmail) {
        await writeRaw(USER_EMAIL_KEY, creds.email.trim());
    }

    if (creds.refreshToken && creds.refreshToken.trim() && !storedRf) {
        await writeRaw(REFRESH_TOKEN_KEY, creds.refreshToken.trim());
        await writeRaw(PERM_CONNECTED_KEY, 'true');
    }

    if ((creds.isConnected || creds.hasNativeAccount || creds.permanentlyConnected) && storedPerm !== 'true') {
        await writeRaw(PERM_CONNECTED_KEY, 'true');
    }

    const storedExp = storedExpStr ? parseInt(storedExpStr, 10) : 0;
    const nextExp = Number(creds.expiresAt || 0);
    const nextTok = (creds.accessToken || '').trim();
    if (
        nextTok &&
        nextExp > Date.now() + 30000 &&
        (!storedTok || nextExp > storedExp)
    ) {
        accessToken = nextTok;
        await writeRaw(TOKEN_STORAGE_KEY, nextTok);
        await writeRaw(TOKEN_EXPIRES_AT_KEY, String(nextExp));
        await writeRaw(PERM_CONNECTED_KEY, 'true');
    }
};

/**
 * Hydrates JS auth state from all durable platform vaults:
 * - Android native SharedPreferences (`credentials_json`)
 * - iOS native UserDefaults (`andrew_ios_cloud_credentials_v1`)
 * - Electron disk vault (`userData/cloud-auth.json`)
 * - Shared IndexedDB (`AndrewBackgroundSyncDB` -> `auth`) for Web/PWA & fallback
 */
const hydrateFromNativeCredentials = async (): Promise<void> => {
    try {
        const snapshots: Array<HydratableCloudCreds | null> = [];

        if (Capacitor.isNativePlatform()) {
            const nativeBg = getNativeBackgroundNotificationsPlugin();
            if (nativeBg?.getStoredCloudCredentials) {
                try {
                    const nativeCreds = await nativeBg.getStoredCloudCredentials();
                    snapshots.push(nativeCreds || null);
                    await applyHydratedCredentials(nativeCreds);
                } catch {}
            }

            const iosBridge = getNativeIosBridgePlugin();
            if (iosBridge?.getStoredCloudCredentials) {
                try {
                    const iosCreds = await iosBridge.getStoredCloudCredentials();
                    snapshots.push(iosCreds || null);
                    await applyHydratedCredentials(iosCreds);
                } catch {}
            }
        }

        if (isElectron()) {
            const ipc = getIpcRenderer();
            if (ipc) {
                try {
                    const desktopCreds = await ipc.invoke('load-cloud-auth-state');
                    snapshots.push(desktopCreds || null);
                    await applyHydratedCredentials(desktopCreds);
                } catch {}
            }
        }

        // Web/PWA (and universal cross-platform fallback) via shared IndexedDB
        const idbCreds = await loadSyncAuthStateFromIDB();
        if (idbCreds) {
            const normalizedIdb: HydratableCloudCreds = {
                ...idbCreds,
                hasCredentials: Boolean(
                    idbCreds.accessToken ||
                    idbCreds.refreshToken ||
                    idbCreds.email ||
                    idbCreds.clientId ||
                    idbCreds.permanentlyConnected
                ),
                isConnected: Boolean(
                    idbCreds.accessToken ||
                    idbCreds.refreshToken ||
                    idbCreds.permanentlyConnected
                ),
                proxyUrl: idbCreds.proxyUrl || idbCreds.serverUrls?.[0] || '',
            };
            snapshots.push(normalizedIdb);
            await applyHydratedCredentials(normalizedIdb);
        } else {
            snapshots.push(null);
        }

        // Self-healing cross-vault backfill: if any durable vault lost refresh_token or identity while another kept it, sync it back
        const [effectiveRefresh, effectiveEmail, effectivePerm] = await Promise.all([
            getStoredValue(REFRESH_TOKEN_KEY),
            getStoredValue(USER_EMAIL_KEY),
            getStoredValue(PERM_CONNECTED_KEY),
        ]);
        const hasDurableIdentity = Boolean(effectiveRefresh || effectiveEmail || effectivePerm === 'true');
        if (hasDurableIdentity && snapshots.length > 0) {
            const needsBackfill = snapshots.some((snap) => {
                if (!snap) return true;
                if (effectiveRefresh && !(snap.refreshToken && snap.refreshToken.trim())) return true;
                if (effectiveEmail && !(snap.email && snap.email.trim())) return true;
                if (effectivePerm === 'true' && !snap.permanentlyConnected && !snap.isConnected) return true;
                return false;
            });
            if (needsBackfill) {
                void syncAuthSnapshotToBackground();
            }
        }
    } catch {}
};

const ensureNativeGoogleAuthInitialized = () => {
    if (!Capacitor.isNativePlatform() || nativeGoogleAuthInitialized) return;
    try {
        const envIosClientId = (((import.meta as any).env?.VITE_GOOGLE_IOS_CLIENT_ID as string) || '').trim();
        GoogleAuth.initialize({
            clientId: Capacitor.getPlatform() === 'ios' ? (envIosClientId || WEB_CLIENT_ID) : WEB_CLIENT_ID,
            ...(envIosClientId ? { iosClientId: envIosClientId } : {}),
            scopes: [...SCOPES_LIST],
            grantOfflineAccess: true,
        });
        nativeGoogleAuthInitialized = true;
    } catch {}
};

export const restoreSession = async (forceRefresh = false): Promise<boolean> => {
  if (ongoingRestorePromise && !forceRefresh) {
      return ongoingRestorePromise;
  }

  const runRestore = async (): Promise<boolean> => {
      try {
          ensureNativeGoogleAuthInitialized();
          await hydrateFromNativeCredentials();

          const [storedToken, storedRefreshToken, storedExpiresAt, permConnected] = await Promise.all([
              getStoredValue(TOKEN_STORAGE_KEY),
              getStoredValue(REFRESH_TOKEN_KEY),
              getStoredValue(TOKEN_EXPIRES_AT_KEY),
              getStoredValue(PERM_CONNECTED_KEY),
          ]);
          
          const expiresAt = storedExpiresAt ? parseInt(storedExpiresAt, 10) : 0;
          const isExpiredOrNearing = !storedToken || !expiresAt || Date.now() >= expiresAt - 30000;

          if (storedToken && !isExpiredOrNearing && !forceRefresh) {
            accessToken = storedToken;
            void ensurePersistentStorage();
            startConnectionKeepAlive();
            await syncAuthSnapshotToBackground(expiresAt);
            emitConnectionState(true);
            return true;
          }
          
          // Permanent Refresh Token or Native/Silent session recovery
          if (storedRefreshToken || permConnected === 'true' || nativeHasAccountCached) {
              if (typeof navigator === 'undefined' || navigator.onLine) {
                  const newToken = await refreshNativeToken(forceRefresh);
                  if (newToken) {
                      accessToken = newToken;
                      startConnectionKeepAlive();
                      emitConnectionState(true);
                      return true;
                  }
              }
              // If offline and we have a storedToken, keep it for offline cached operations
              if (typeof navigator !== 'undefined' && !navigator.onLine && storedToken) {
                  accessToken = storedToken;
                  startConnectionKeepAlive();
                  await syncAuthSnapshotToBackground(expiresAt);
                  emitConnectionState(true);
                  return true;
              }
          }

          // If storedToken is still not expired
          if (storedToken && !isExpiredOrNearing) {
            accessToken = storedToken;
            startConnectionKeepAlive();
            await syncAuthSnapshotToBackground(expiresAt);
            emitConnectionState(true);
            return true;
          }

          // Preserve connected status if durable credentials still exist (transient refresh failure)
          const [stillHasRefresh, savedEmail] = await Promise.all([
              hasRefreshToken(),
              getStoredValue(USER_EMAIL_KEY),
          ]);
          const hasDurableNativeAccount = Boolean(
              Capacitor.isNativePlatform() &&
              !lastNativeNeedsRecovery &&
              permConnected === 'true' &&
              (nativeHasAccountCached || Boolean(savedEmail))
          );
          if ((stillHasRefresh || nativeHasAccountCached || hasDurableNativeAccount) && !lastNativeNeedsRecovery) {
              void ensurePersistentStorage();
              startConnectionKeepAlive();
              emitConnectionState(true);
              return false;
          }
      } catch (e) {
          console.error("Error restoring session", e);
      }
      accessToken = null;
      if (typeof navigator === 'undefined' || navigator.onLine !== false) {
          emitConnectionState(false);
      }
      return false;
  };

  if (forceRefresh) {
      return runRestore();
  }

  ongoingRestorePromise = runRestore();
  try {
      return await ongoingRestorePromise;
  } finally {
      ongoingRestorePromise = null;
  }
};

export const signOut = async (): Promise<void> => {
    try {
        accessToken = null;
        nativeHasAccountCached = false;
        lastNativeNeedsRecovery = false;
        if (keepAliveIntervalId) {
            clearInterval(keepAliveIntervalId);
            keepAliveIntervalId = null;
        }
        await Promise.all([
            removeStoredValue(TOKEN_STORAGE_KEY),
            removeStoredValue(REFRESH_TOKEN_KEY),
            removeStoredValue(TOKEN_EXPIRES_AT_KEY),
            removeStoredValue(USER_EMAIL_KEY),
            removeStoredValue(PERM_CONNECTED_KEY),
            removeStoredValue(PKCE_VERIFIER_KEY),
        ]);
        await clearSyncAuthStateInIDB();
        emitConnectionState(false);
        if (Capacitor.isNativePlatform()) {
            await GoogleAuth.signOut();
        }
    } catch (e) {
        console.error("Sign out error", e);
    }
};

const ensureToken = async (): Promise<boolean> => {
    const storedExpiresAt = await getStoredValue(TOKEN_EXPIRES_AT_KEY);
    const expiresAt = storedExpiresAt ? parseInt(storedExpiresAt, 10) : 0;
    const isExpiredOrNearing = !accessToken || !expiresAt || Date.now() >= expiresAt - 30000;

    if (accessToken && !isExpiredOrNearing) return true;
    const restored = await restoreSession(true);
    return Boolean(restored && accessToken);
};

export const handleManualUrlToken = async (url: string): Promise<boolean> => {
  const dedupeKey = extractAuthDedupeKey(url || '');
  if (dedupeKey) {
      const doneAt = completedManualAuthKeys.get(dedupeKey);
      if (doneAt && Date.now() - doneAt < 60000 && accessToken) {
          return true;
      }
      const existing = inFlightManualAuthMap.get(dedupeKey);
      if (existing) {
          return existing;
      }
  }

  const runExchange = async (): Promise<boolean> => {
  try {
    lastAuthError = '';
    const trimmed = url.trim();
    if (!trimmed) {
        lastAuthError = "يرجى إدخال الرابط أو رمز التحقق أولاً.";
        return false;
    }

    // Direct Check: If the user pasted a raw access token directly (Google access tokens usually start with ya29.)
    if (trimmed.startsWith('ya29.')) {
        console.log("Detected raw Access Token starting with 'ya29.' - connecting directly.");
        await saveTokens({ access_token: trimmed, expires_in: 3600 });
        return true;
    }

    // Direct Check: If the user pasted a raw authorization code directly (Google auth codes usually start with 4/ or have similar length)
    if (trimmed.startsWith('4/') && !trimmed.includes('?') && !trimmed.includes('&') && !trimmed.includes(' ')) {
        console.log("Detected raw Authorization Code starting with '4/' - exchanging directly.");
        return await exchangeCodeForToken(trimmed, currentRedirectUri || 'https://localhost');
    }

    let code = null;
    let token = null;
    let expiresIn = 3600;
    let oauthError = null;

    try {
        const parsedUrl = new URL(trimmed);
        if (parsedUrl.search) {
            const searchParams = new URLSearchParams(parsedUrl.search);
            code = searchParams.get('code');
            if (!token) token = searchParams.get('access_token');
            if (!oauthError) oauthError = searchParams.get('error');
            const exp = searchParams.get('expires_in');
            if (exp) expiresIn = parseInt(exp, 10) || 3600;
        }
        if (parsedUrl.hash) {
            const hashParams = new URLSearchParams(parsedUrl.hash.substring(1));
            if (!code) code = hashParams.get('code');
            if (!token) token = hashParams.get('access_token');
            if (!oauthError) oauthError = hashParams.get('error');
            const exp = hashParams.get('expires_in');
            if (exp) expiresIn = parseInt(exp, 10) || 3600;
        }
    } catch {
        // Fallback for non-URL strings or malformed strings
        if (trimmed.includes('code=')) {
            code = decodeURIComponent(trimmed.split('code=')[1].split('&')[0].split('#')[0]);
        }
        if (trimmed.includes('access_token=')) {
            token = decodeURIComponent(trimmed.split('access_token=')[1].split('&')[0].split('#')[0]);
        }
        if (trimmed.includes('expires_in=')) {
            const rawExp = trimmed.split('expires_in=')[1].split('&')[0].split('#')[0];
            expiresIn = parseInt(rawExp, 10) || 3600;
        }
        if (trimmed.includes('error=')) {
            oauthError = decodeURIComponent(trimmed.split('error=')[1].split('&')[0].split('#')[0]);
        }
    }

    if (oauthError && !code && !token) {
        lastAuthError = oauthError === 'access_denied'
            ? "تم إلغاء منح الصلاحية في صفحة جوجل."
            : formatArabicError(oauthError, "رفضت جوجل طلب الربط. تأكد من إعدادات الحساب والمحاولة مرة أخرى.");
        return false;
    }

    if (token) {
       await saveTokens({ access_token: token, expires_in: expiresIn });
       return true;
    }

    if (code) {
        let redirectUriToUse = currentRedirectUri || (window.location.origin + '/');
        if (trimmed.startsWith('http://127.0.0.1:') || trimmed.startsWith('http://localhost:') || trimmed.startsWith('https://localhost:') || trimmed.startsWith('http://localhost') || trimmed.startsWith('https://localhost')) {
            try {
                const parsedLoop = new URL(trimmed);
                redirectUriToUse = parsedLoop.origin;
            } catch {
                redirectUriToUse = trimmed.startsWith('https://') ? 'https://localhost' : 'http://localhost';
            }
        } else if (trimmed.startsWith('andrew://oauth2redirect')) {
            redirectUriToUse = 'andrew://oauth2redirect';
        } else if (trimmed.startsWith('andrewtailor://oauth2redirect')) {
            redirectUriToUse = 'andrewtailor://oauth2redirect';
        } else if (trimmed.startsWith('http')) {
            try {
                const parsedUrl = new URL(trimmed);
                redirectUriToUse = parsedUrl.origin + parsedUrl.pathname;
            } catch (e) {}
        }
        // Fix for Android client IDs: must use empty redirect URI for serverAuthCode exchange
        if (currentClientId?.includes('j6i5smgghkvtadjrtqobj88bhci7esi8')) {
           redirectUriToUse = "";
        }
        return await exchangeCodeForToken(code, redirectUriToUse);
    }
    
    // If we could not recognize anything but it looks like a code, let's treat the whole text as a code
    if (trimmed.length > 20 && !trimmed.includes('://') && !trimmed.includes(' ')) {
        console.log("Detected possible raw auth token or code, attempting token exchange.");
        const redirectUriToUse = currentClientId?.includes('j6i5smgghkvtadjrtqobj88bhci7esi8') ? "" : (currentRedirectUri || "https://localhost");
        return await exchangeCodeForToken(trimmed, redirectUriToUse);
    }

    lastAuthError = "لم يتم العثور على رمز وصول أو رمز تحقق صالح داخل النص المُلصق.";
    return false;
  } catch(e) { 
      lastAuthError = formatArabicError(e, "تعذر معالجة رمز التحقق.");
      return false; 
  }
  };

  const promise = runExchange();
  if (dedupeKey) {
      inFlightManualAuthMap.set(dedupeKey, promise);
  }
  try {
      const ok = await promise;
      if (ok && dedupeKey) {
          completedManualAuthKeys.set(dedupeKey, Date.now());
      }
      return ok;
  } finally {
      if (dedupeKey) {
          inFlightManualAuthMap.delete(dedupeKey);
      }
  }
};

export const buildGoogleOAuthUrl = (options: {
    clientId: string;
    redirectUri?: string;
    loginHint?: string | null;
    forceConsent?: boolean;
    responseType?: 'code' | 'token';
    codeChallenge?: string | null;
}): string => {
    const respType = options.responseType || 'code';
    const params = new URLSearchParams({
        client_id: options.clientId,
        redirect_uri: options.redirectUri || 'https://localhost',
        response_type: respType,
        include_granted_scopes: 'true',
        scope: SCOPES,
    });
    if (respType === 'code') {
        params.set('access_type', 'offline');
        if (options.codeChallenge) {
            params.set('code_challenge', options.codeChallenge);
            params.set('code_challenge_method', 'S256');
        }
    }
    if (options.forceConsent) {
        params.set('prompt', respType === 'code' ? 'select_account consent' : 'consent');
    } else if (options.loginHint && options.loginHint.trim()) {
        params.set('login_hint', options.loginHint.trim());
    } else {
        params.set('prompt', 'select_account');
    }
    return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
};

export const handleAuthClick = async (
    savedEmail?: string,
    options?: { forceConsent?: boolean }
): Promise<void> => {
    if (!options?.forceConsent) {
        try {
            const canRestore = await restoreSession();
            if (canRestore && accessToken) {
                return;
            }
        } catch {}
    }

    const effectiveEmail = savedEmail || (await getLastConnectedEmail());

    // Android / iOS Native
    if (Capacitor.isNativePlatform()) {
        const capPlat = Capacitor.getPlatform();
        const envIosClientId = (((import.meta as any).env?.VITE_GOOGLE_IOS_CLIENT_ID as string) || '').trim();
        const isDefaultWebId = currentClientId === "1024613520156-6ovigofm95r79b0ukf600gvla08loqdf.apps.googleusercontent.com";
        const isDefaultAndroidId = currentClientId === "1024613520156-j6i5smgghkvtadjrtqobj88bhci7esi8.apps.googleusercontent.com";
        const isConfiguredIosId = Boolean(envIosClientId && currentClientId === envIosClientId);

        if (capPlat === 'ios') {
            // Native GoogleSignIn SDK on iOS requires a configured iOS OAuth Client ID + reversed URL scheme in Info.plist.
            // When omitted, fall back seamlessly to Safari/ASWebAuthentication PKCE flow.
            if (!isConfiguredIosId) {
                throw "Bypass_Native_For_Custom_Dynamic_Flow";
            }
        } else if (!isDefaultWebId && !isDefaultAndroidId && !isConfiguredIosId) {
            throw "Bypass_Native_For_Custom_Dynamic_Flow";
        }

        let googleUser: any;
        try {
            googleUser = await GoogleAuth.signIn();
        } catch (nativeErr: any) {
            const rawCode = String(nativeErr?.code || nativeErr?.error || '');
            const rawMsg = String(nativeErr?.message || nativeErr || '').toLowerCase();
            if (
                rawCode === '12501' ||
                rawMsg.includes('12501') ||
                rawMsg.includes('sign_in_cancelled') ||
                rawMsg.includes('user_cancelled') ||
                rawMsg.includes('canceled') ||
                rawMsg.includes('cancelled')
            ) {
                throw new Error('USER_CANCELLED');
            }
            throw nativeErr;
        }

        if (googleUser?.email) {
            await setStoredValue(USER_EMAIL_KEY, googleUser.email).catch(() => {});
            await setStoredValue(PERM_CONNECTED_KEY, 'true').catch(() => {});
            nativeHasAccountCached = true;
            lastNativeNeedsRecovery = false;
        }

        const authCode =
            googleUser.serverAuthCode ||
            (googleUser.authentication as any)?.serverAuthCode ||
            (googleUser as any).authentication?.serverAuthCode;

        if (authCode) {
            const success = await exchangeCodeForToken(authCode, "", { usePkce: false });
            if (success) return;
        }

        // Fallback: ask Google Play Services directly for a scoped Google Drive/Gmail token
        // (avoids bouncing the user to the browser manual modal when the backend proxy is unreachable)
        const nativeBg = getNativeBackgroundNotificationsPlugin();
        if (nativeBg?.getNativeGoogleDriveToken) {
            try {
                const nativeRes = await nativeBg.getNativeGoogleDriveToken({
                    forceRefresh: false,
                    email: googleUser?.email || effectiveEmail || '',
                });
                if (nativeRes?.token) {
                    lastNativeNeedsRecovery = false;
                    await saveTokens({ access_token: nativeRes.token, expires_in: 3600 });
                    return;
                }
                if (nativeRes?.needsRecovery) {
                    lastNativeNeedsRecovery = true;
                    lastAuthError = "يرجى منح صلاحية Google Drive من المتصفح لإكمال الربط.";
                }
            } catch (nativeTokenErr) {
                console.warn("Direct Google Play Services Drive token fallback failed:", nativeTokenErr);
            }
        }

        throw new Error(
            lastAuthError || "فشل الحصول على صلاحية Google Drive من الحساب المختار، يرجى إكمال الربط عبر المتصفح."
        );
    }

    // Electron Desktop
    if (isElectron()) {
        const ipcRenderer = getIpcRenderer();
        if (!ipcRenderer) {
            throw new Error("IPC Renderer unavailable");
        }

        const effectiveClientId = normalizeClientIdForPlatform(currentClientId, 'desktop');
        if (effectiveClientId !== currentClientId) {
            currentClientId = effectiveClientId;
        }
        const isDesktopClient = effectiveClientId === DESKTOP_CLIENT_ID;
        let redirectUriToUse = currentRedirectUri;
        if (!redirectUriToUse) {
            redirectUriToUse = isDesktopClient
                ? "http://localhost"
                : "https://ais-pre-rasdtfi2qyoftmcxklyp4b-177952784165.europe-west3.run.app";
        } else if (!isDesktopClient && effectiveClientId === WEB_CLIENT_ID && redirectUriToUse.startsWith("http://localhost")) {
            redirectUriToUse = "https://ais-pre-rasdtfi2qyoftmcxklyp4b-177952784165.europe-west3.run.app";
        }

        const pkce = await preparePkcePair();
        const needsPermanentConsent = Boolean(options?.forceConsent || !(await hasRefreshToken()));
        let authResult: any;
        try {
            authResult = await ipcRenderer.invoke('google-auth', {
                clientId: effectiveClientId,
                clientSecret: currentClientSecret,
                redirectUri: redirectUriToUse,
                loginHint: effectiveEmail || "",
                forceConsent: needsPermanentConsent,
                codeChallenge: pkce?.challenge || "",
            });
        } catch (ipcErr: any) {
            const msg = String(ipcErr?.message || ipcErr || '').toLowerCase();
            if (msg.includes('closed') || msg.includes('cancelled') || msg.includes('canceled') || msg.includes('access_denied')) {
                throw new Error('USER_CANCELLED');
            }
            throw ipcErr;
        }

        const code = typeof authResult === 'string' ? authResult : authResult?.code;
        const actualRedirectUri =
            (typeof authResult === 'object' && authResult?.redirectUri)
                ? String(authResult.redirectUri)
                : redirectUriToUse;

        if (!code) {
            throw new Error("No auth code received");
        }
        const success = await exchangeCodeForToken(code, actualRedirectUri);
        if (!success) {
            throw new Error(lastAuthError || "Failed to exchange code for token");
        }
        return;
    }

    // Web Browser
    await loadGoogleScript();

    const isPopupCancellation = (err: any): boolean => {
        const code = typeof err === 'string' ? err : err?.type || err?.error || err?.message || '';
        const lower = String(code).toLowerCase();
        return lower.includes('popup_closed') || lower.includes('access_denied') || lower.includes('user_cancelled');
    };

    const requestTokenWithPopup = (promptValue: string) =>
        new Promise<void>((resolve, reject) => {
            const google = (window as any).google;
            if (!google || !google.accounts || !google.accounts.oauth2 || !currentClientId) {
                reject(new Error("Token client not initialized."));
                return;
            }

            let settled = false;
            const safetyTimer = setTimeout(() => {
                if (!settled) {
                    settled = true;
                    reject(new Error("Timeout waiting for Google authorization popup"));
                }
            }, 120000);

            const finishResolve = () => {
                if (settled) return;
                settled = true;
                clearTimeout(safetyTimer);
                resolve();
            };

            const finishReject = (reason: any) => {
                if (settled) return;
                settled = true;
                clearTimeout(safetyTimer);
                reject(reason);
            };

            try {
                const client = google.accounts.oauth2.initTokenClient({
                    client_id: currentClientId,
                    scope: SCOPES,
                    include_granted_scopes: true,
                    callback: async (resp: any) => {
                        if (resp?.error !== undefined) {
                            finishReject(resp);
                            return;
                        }
                        if (resp?.access_token) {
                            await saveTokens({
                                access_token: resp.access_token,
                                expires_in: Number(resp.expires_in) || 3600,
                            });
                            finishResolve();
                        } else {
                            finishReject(new Error("لم يتم الحصول على رمز الوصول من جوجل"));
                        }
                    },
                    error_callback: (err: any) => {
                        finishReject(err);
                    },
                });

                const opts: Record<string, string> = {};
                if (promptValue) opts.prompt = promptValue;
                if (effectiveEmail) opts.hint = effectiveEmail;
                client.requestAccessToken(opts);
            } catch (err) {
                finishReject(err);
            }
        });

    const requestAuthWithPrompt = (promptValue: string) =>
        new Promise<void>((resolve, reject) => {
            const google = (window as any).google;
            if (!google || !google.accounts || !google.accounts.oauth2 || !currentClientId) {
                reject(new Error("Token client not initialized."));
                return;
            }

            let settled = false;
            const safetyTimer = setTimeout(() => {
                if (!settled) {
                    settled = true;
                    reject(new Error("Timeout waiting for Google authorization popup"));
                }
            }, 120000);

            const finishResolve = () => {
                if (settled) return;
                settled = true;
                clearTimeout(safetyTimer);
                resolve();
            };

            const finishReject = (reason: any) => {
                if (settled) return;
                settled = true;
                clearTimeout(safetyTimer);
                reject(reason);
            };

            try {
                tokenClient = google.accounts.oauth2.initCodeClient({
                    client_id: currentClientId,
                    scope: SCOPES,
                    ux_mode: 'popup',
                    select_account: false,
                    include_granted_scopes: true,
                    callback: async (resp: any) => {
                        if (resp?.error !== undefined) {
                            finishReject(resp);
                            return;
                        }
                        if (resp?.code) {
                            const success = await exchangeCodeForToken(resp.code, 'postmessage');
                            if (success) {
                                finishResolve();
                            } else {
                                finishReject(new Error(lastAuthError || "فشل تبادل رمز التفويض بالوصول"));
                            }
                        } else {
                            finishReject(new Error("لم يتم الحصول على رمز تفويض من جوجل"));
                        }
                    },
                    error_callback: (err: any) => {
                        finishReject(err);
                    },
                });

                const opts: Record<string, string> = { prompt: promptValue };
                if (effectiveEmail) opts.hint = effectiveEmail;
                tokenClient.requestCode(opts);
            } catch (err) {
                finishReject(err);
            }
        });

    const canUseCodeExchange = await hasClientSecretAvailable('web');
    const needsPermanentConsent = Boolean(options?.forceConsent || !(await hasRefreshToken()));

    if (!canUseCodeExchange) {
        try {
            await requestTokenWithPopup(options?.forceConsent ? 'consent' : '');
            return;
        } catch (err: any) {
            if (isPopupCancellation(err)) {
                throw new Error("USER_CANCELLED");
            }
            const errCode = typeof err === 'string' ? err : err?.error || err?.type || '';
            if (
                !options?.forceConsent &&
                (errCode === 'interaction_required' ||
                    errCode === 'consent_required' ||
                    errCode === 'login_required')
            ) {
                try {
                    await requestTokenWithPopup('consent');
                    return;
                } catch (retryErr: any) {
                    if (isPopupCancellation(retryErr)) {
                        throw new Error("USER_CANCELLED");
                    }
                    throw retryErr;
                }
            }
            throw err;
        }
    }

    try {
        // Request consent once when no refresh_token is stored so Google issues a permanent offline token
        await requestAuthWithPrompt(needsPermanentConsent ? 'consent' : '');
    } catch (err: any) {
        if (isPopupCancellation(err)) {
            throw new Error("USER_CANCELLED");
        }
        const errCode = typeof err === 'string' ? err : err?.error || err?.type || '';
        const shouldRetryConsent =
            !options?.forceConsent &&
            (errCode === 'interaction_required' ||
                errCode === 'consent_required' ||
                errCode === 'login_required');
        if (shouldRetryConsent) {
            try {
                await requestAuthWithPrompt('consent');
                return;
            } catch (retryErr: any) {
                if (isPopupCancellation(retryErr)) {
                    throw new Error("USER_CANCELLED");
                }
                throw retryErr;
            }
        }
        throw err;
    }
};

export interface BackupFileMeta {
    id: string;
    name?: string;
    modifiedTime?: string;
    size?: string;
    md5Checksum?: string;
}

export const getBackupFileMeta = async (filename: string = BACKUP_FILENAME): Promise<BackupFileMeta | null> => {
    await ensureToken();
    if (!accessToken) return null;

    const escapedName = filename.replace(/\\/g, "\\\\").replace(/'/g, "\\'");
    const searchParams = new URLSearchParams({
        q: `name = '${escapedName}' and trashed = false`,
        fields: 'files(id, name, modifiedTime, size, md5Checksum)',
        orderBy: 'modifiedTime desc',
        pageSize: '1',
        spaces: 'drive'
    });

    const searchRes = await fetchWithRetry(`https://www.googleapis.com/drive/v3/files?${searchParams}`, {
        headers: new Headers({ 'Authorization': 'Bearer ' + (accessToken ? accessToken.trim() : '') })
    }, 3, 700, 20000);

    if (!searchRes.ok) {
        if (searchRes.status === 401) {
            accessToken = null;
            throw new Error("Token expired");
        }
        return null;
    }

    const data = await searchRes.json();
    if (data.files && data.files.length > 0) {
        return data.files[0] as BackupFileMeta;
    }
    return null;
};

const findFileId = async (filename: string = BACKUP_FILENAME): Promise<string | null> => {
    await ensureToken();
    if (!accessToken) return null;
    
    try {
        const escapedName = filename.replace(/\\/g, "\\\\").replace(/'/g, "\\'");
        const searchParams = new URLSearchParams({ 
            q: `name = '${escapedName}' and trashed = false`, 
            fields: 'files(id, name, modifiedTime, size)', 
            orderBy: 'modifiedTime desc',
            pageSize: '1',
            spaces: 'drive' 
        });
        
        const searchRes = await fetchWithRetry(`https://www.googleapis.com/drive/v3/files?${searchParams}`, { 
            headers: new Headers({ 'Authorization': 'Bearer ' + (accessToken ? accessToken.trim() : '') }) 
        }, 4, 800, 30000);

        if (!searchRes.ok) {
            if (searchRes.status === 401) { 
                accessToken = null; 
                throw new Error("Token expired"); 
            }
            if (searchRes.status === 403) {
                throw new Error("Drive API Error 403: يرجى التأكد من تفعيل Drive API في إعدادات المشروع ومنح الصلاحيات اللازمة.");
            }
            throw new Error(`Drive API Search Error: ${searchRes.status}`);
        }
        
        const data = await searchRes.json();
        if (data.files && data.files.length > 0) {
            return data.files[0].id;
        }
        return null;
    } catch (e: any) { 
        if (e.message === "Token expired") throw e; 
        throw e; 
    }
};

export const findFileMetaByName = async (filename: string): Promise<DriveFile | null> => {
    await ensureToken();
    if (!accessToken) return null;

    const escapedName = filename.replace(/\\/g, "\\\\").replace(/'/g, "\\'");
    const searchParams = new URLSearchParams({
        q: `name = '${escapedName}' and trashed = false`,
        fields: 'files(id, name, mimeType, createdTime, modifiedTime, size)',
        orderBy: 'modifiedTime desc',
        spaces: 'drive'
    });

    const searchRes = await fetchWithRetry(`https://www.googleapis.com/drive/v3/files?${searchParams}`, {
        headers: new Headers({ 'Authorization': 'Bearer ' + (accessToken ? accessToken.trim() : '') })
    }, 4, 800, 30000);

    if (!searchRes.ok) {
        if (searchRes.status === 401) {
            accessToken = null;
            throw new Error("Token expired");
        }
        throw new Error(`Drive API Meta Search Error: ${searchRes.status}`);
    }

    const data = await searchRes.json();
    if (data.files && data.files.length > 0) {
        return data.files[0] as DriveFile;
    }
    return null;
};

export const listBackups = async (): Promise<DriveFile[]> => {
    await ensureToken();
    if (!accessToken) throw new Error("No access token.");

    try {
        const searchParams = new URLSearchParams({ 
            q: `trashed = false and not name contains 'Andrew_App_Update_' and (name = '${BACKUP_FILENAME}' or name contains 'Andrew' or name contains 'أندرو' or name contains 'Backup' or mimeType = 'application/json')`, 
            fields: 'files(id, name, mimeType, createdTime, modifiedTime, size)', 
            orderBy: 'modifiedTime desc',
            spaces: 'drive' 
        });
        
        const searchRes = await fetchWithRetry(`https://www.googleapis.com/drive/v3/files?${searchParams}`, { 
            headers: new Headers({ 'Authorization': 'Bearer ' + (accessToken ? accessToken.trim() : '') }) 
        }, 4, 800, 30000);

        if (!searchRes.ok) {
            if (searchRes.status === 401) {
                accessToken = null;
                throw new Error("Token expired");
            }
            if (searchRes.status === 403) {
                throw new Error("Drive API Error 403: يرجى التأكد من تفعيل Drive API في مشروع جوجل ومنح الصلاحيات.");
            }
            throw new Error(`Drive API List Error: ${searchRes.status}`);
        }
        const data = await searchRes.json();
        return data.files || [];
    } catch (e: any) {
        throw e;
    }
};

const downloadWithChunkedRangeFallback = async (
    fileId: string,
    totalSize: number,
    onProgress?: TransferProgressCallback
): Promise<string> => {
    const chunkBytes = 256 * 1024;
    const parts: Uint8Array[] = [];
    let offset = 0;
    while (offset < totalSize) {
        const end = Math.min(totalSize - 1, offset + chunkBytes - 1);
        const pct = Math.min(96, Math.round(15 + (offset / Math.max(1, totalSize)) * 80));
        onProgress?.(pct, `استكمال التنزيل المجزأ للشبكة الضعيفة (${Math.round(offset / 1024)} KB)...`);
        const chunkRes = await fetchWithRetry(
            `https://www.googleapis.com/drive/v3/files/${fileId}?alt=media`,
            {
                method: 'GET',
                headers: new Headers({
                    'Authorization': 'Bearer ' + (accessToken ? accessToken.trim() : ''),
                    'Range': `bytes=${offset}-${end}`,
                }),
            },
            5,
            1000,
            60000
        );
        if (!chunkRes.ok && chunkRes.status !== 206) {
            throw new Error(`Chunked download failed: ${chunkRes.status}`);
        }
        const buf = await chunkRes.arrayBuffer();
        parts.push(new Uint8Array(buf));
        offset = end + 1;
    }
    const merged = new Uint8Array(parts.reduce((acc, p) => acc + p.byteLength, 0));
    let pos = 0;
    for (const p of parts) {
        merged.set(p, pos);
        pos += p.byteLength;
    }
    return new TextDecoder().decode(merged);
};

export const downloadFile = async (
    fileId: string,
    onProgress?: TransferProgressCallback
): Promise<string> => {
    await ensureToken();
    if (!accessToken) throw new Error("No access token.");

    onProgress?.(20, "جاري الاتصال بالملف السحابي وتنزيل البيانات...");
    try {
        const downloadRes = await fetchWithRetry(
            `https://www.googleapis.com/drive/v3/files/${fileId}?alt=media`,
            {
                headers: new Headers({ 'Authorization': 'Bearer ' + (accessToken ? accessToken.trim() : '') }),
            },
            4,
            1000,
            90000
        );

        if (downloadRes.status === 401) {
            accessToken = null;
            throw new Error("Token expired");
        }
        if (!downloadRes.ok) throw new Error("Download failed");
        const txt = await downloadRes.text();
        onProgress?.(92, "اكتمل تنزيل البيانات السحابية.");
        return txt;
    } catch (e: any) {
        if (e?.message === "Token expired") throw e;
        // Weak network fallback: inspect file size and download in resilient 256KB Range chunks
        try {
            const metaRes = await fetchWithRetry(
                `https://www.googleapis.com/drive/v3/files/${fileId}?fields=size`,
                {
                    headers: new Headers({ 'Authorization': 'Bearer ' + (accessToken ? accessToken.trim() : '') }),
                },
                3,
                900,
                25000
            );
            if (metaRes.ok) {
                const meta = await metaRes.json();
                const size = Number(meta?.size || 0);
                if (size > 0) {
                    return await downloadWithChunkedRangeFallback(fileId, size, onProgress);
                }
            }
        } catch {}
        throw e;
    }
};

const downloadBinaryWithChunkedRangeFallback = async (
    fileId: string,
    totalSize: number,
    onProgress?: TransferProgressCallback
): Promise<ArrayBuffer> => {
    const chunkBytes = 256 * 1024;
    const parts: Uint8Array[] = [];
    let offset = 0;
    while (offset < totalSize) {
        const end = Math.min(totalSize - 1, offset + chunkBytes - 1);
        const pct = Math.min(44, Math.round(15 + (offset / Math.max(1, totalSize)) * 29));
        onProgress?.(pct, `استكمال تنزيل حزمة التحديث (${Math.round(end / 1024)} / ${Math.max(1, Math.round(totalSize / 1024))} KB)...`);
        const chunkRes = await fetchWithRetry(
            `https://www.googleapis.com/drive/v3/files/${fileId}?alt=media`,
            {
                method: 'GET',
                headers: new Headers({
                    'Authorization': 'Bearer ' + (accessToken ? accessToken.trim() : ''),
                    'Range': `bytes=${offset}-${end}`,
                }),
            },
            5,
            1000,
            60000
        );
        if (!chunkRes.ok && chunkRes.status !== 206) {
            throw new Error(`Chunked binary download failed: ${chunkRes.status}`);
        }
        const buf = await chunkRes.arrayBuffer();
        parts.push(new Uint8Array(buf));
        offset = end + 1;
    }
    const merged = new Uint8Array(parts.reduce((acc, p) => acc + p.byteLength, 0));
    let pos = 0;
    for (const p of parts) {
        merged.set(p, pos);
        pos += p.byteLength;
    }
    return merged.buffer;
};

export const isZipBuffer = (buf: ArrayBuffer | Uint8Array | null | undefined): boolean => {
    if (!buf || buf.byteLength < 22) return false;
    const u8 = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
    return u8[0] === 0x50 && u8[1] === 0x4B;
};

export const downloadFileBinary = async (
    fileId: string,
    onProgress?: TransferProgressCallback
): Promise<ArrayBuffer> => {
    await ensureToken();
    if (!accessToken) throw new Error("يرجى ربط حساب Google Drive أولاً لتنزيل التحديث.");

    let lastError: any = null;

    try {
        const downloadRes = await fetchWithRetry(`https://www.googleapis.com/drive/v3/files/${fileId}?alt=media`, { 
            headers: new Headers({ 'Authorization': 'Bearer ' + (accessToken ? accessToken.trim() : '') }) 
        }, 3, 1000, 90000);

        if (downloadRes.status === 401) {
            accessToken = null;
            throw new Error("Token expired");
        }
        if (downloadRes.ok) {
            const buf = await downloadRes.arrayBuffer();
            if (isZipBuffer(buf)) {
                return buf;
            }
            console.warn("Direct download did not return a valid ZIP buffer (size=" + buf.byteLength + "). Attempting chunked range fallback...");
        } else {
            lastError = new Error(`Download failed binary (${downloadRes.status})`);
        }
    } catch (e: any) {
        if (e?.message === "Token expired") throw e;
        lastError = e;
    }

    try {
        const metaRes = await fetchWithRetry(
            `https://www.googleapis.com/drive/v3/files/${fileId}?fields=size`,
            {
                headers: new Headers({ 'Authorization': 'Bearer ' + (accessToken ? accessToken.trim() : '') }),
            },
            3,
            900,
            25000
        );
        if (metaRes.ok) {
            const meta = await metaRes.json();
            const size = Number(meta?.size || 0);
            if (size > 0) {
                const chunkedBuf = await downloadBinaryWithChunkedRangeFallback(fileId, size, onProgress);
                if (isZipBuffer(chunkedBuf)) {
                    return chunkedBuf;
                }
            }
        }
    } catch (rangeErr: any) {
        if (rangeErr?.message === "Token expired") throw rangeErr;
        lastError = rangeErr;
    }

    throw lastError || new Error("حزمة التحديث المخزنة على Google Drive غير مكتملة أو معطوبة (invalid zip data).");
};

/**
 * Resumable chunked uploader (256 KB aligned chunks + 308 Resume Incomplete recovery)
 * engineered for slow, flaky, or constrained mobile networks.
 */
const uploadFileResumable = async (
    payloadBytes: Uint8Array,
    targetName: string,
    existingFileId: string | null,
    onProgress?: TransferProgressCallback,
    mimeType: string = 'application/json'
): Promise<string | null> => {
    const totalLength = payloadBytes.byteLength;
    const initUrl = existingFileId
        ? `https://www.googleapis.com/upload/drive/v3/files/${existingFileId}?uploadType=resumable&fields=id,modifiedTime,size,md5Checksum`
        : 'https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id,modifiedTime,size,md5Checksum';
    const method = existingFileId ? 'PATCH' : 'POST';

    const metadata = {
        name: targetName,
        mimeType,
        modifiedTime: new Date().toISOString(),
    };

    onProgress?.(55, "بدء جلسة الرفع الاستكمالي الآمن...");
    const initRes = await fetchWithRetry(
        initUrl,
        {
            method,
            headers: new Headers({
                'Authorization': 'Bearer ' + (accessToken ? accessToken.trim() : ''),
                'Content-Type': 'application/json; charset=UTF-8',
                'X-Upload-Content-Type': mimeType,
                'X-Upload-Content-Length': String(totalLength),
            }),
            body: JSON.stringify(metadata),
        },
        4,
        900,
        30000
    );

    if (initRes.status === 401) {
        accessToken = null;
        throw new Error("Token expired");
    }
    if (!initRes.ok) return null;

    const uploadUrl = initRes.headers.get('location') || initRes.headers.get('Location');
    if (!uploadUrl) return null;

    // Use 2 MiB chunks (multiple of 256 KiB) to cut HTTP roundtrips by 8x; step down to 256 KiB on retry.
    const DEFAULT_CHUNK_SIZE = 2 * 1024 * 1024;
    const FALLBACK_CHUNK_SIZE = 256 * 1024;
    let activeChunkSize = DEFAULT_CHUNK_SIZE;
    let offset = 0;

    const queryUploadedOffset = async (): Promise<number | null> => {
        try {
            const probeRes = await fetchWithRetry(
                uploadUrl,
                {
                    method: 'PUT',
                    headers: new Headers({
                        'Authorization': 'Bearer ' + (accessToken ? accessToken.trim() : ''),
                        'Content-Range': `bytes */${totalLength}`,
                    }),
                },
                3,
                900,
                25000
            );
            if (probeRes.status === 200 || probeRes.status === 201) {
                const doneJson = await probeRes.json().catch(() => null);
                if (doneJson?.id) return totalLength;
            }
            if (probeRes.status === 308) {
                const rangeHeader = probeRes.headers.get('range') || probeRes.headers.get('Range');
                if (rangeHeader) {
                    const match = /bytes=0-(\d+)/i.exec(rangeHeader);
                    if (match) return Number(match[1]) + 1;
                }
                return 0;
            }
        } catch {}
        return null;
    };

    while (offset < totalLength) {
        const end = Math.min(totalLength, offset + activeChunkSize);
        const chunk = payloadBytes.subarray(offset, end);
        const pct = Math.min(95, Math.round(58 + (offset / Math.max(1, totalLength)) * 37));
        const kbDone = Math.round(end / 1024);
        const kbTotal = Math.max(1, Math.round(totalLength / 1024));
        onProgress?.(pct, `رفع الحزم الآمن (${kbDone} / ${kbTotal} KB)...`);

        let chunkUploaded = false;
        let lastChunkErr: any = null;

        for (let attempt = 0; attempt < 5; attempt++) {
            try {
                let putRes: Response;
                const putHeaders = {
                    'Authorization': 'Bearer ' + (accessToken ? accessToken.trim() : ''),
                    'Content-Type': mimeType,
                    'Content-Range': `bytes ${offset}-${end - 1}/${totalLength}`,
                };
                try {
                    putRes = await fetchWithTimeout(
                        uploadUrl,
                        {
                            method: 'PUT',
                            headers: new Headers(putHeaders),
                            body: chunk as any,
                        },
                        65000
                    );
                } catch (directPutErr) {
                    if (typeof window !== 'undefined' && isGoogleApiHostUrl(uploadUrl)) {
                        putRes = await fetchWithTimeout(
                            '/api/google-proxy',
                            {
                                method: 'PUT',
                                headers: {
                                    ...putHeaders,
                                    'x-target-url': uploadUrl,
                                },
                                body: chunk as any,
                            },
                            85000
                        );
                    } else {
                        throw directPutErr;
                    }
                }

                if (putRes.status === 200 || putRes.status === 201) {
                    const data = await putRes.json();
                    onProgress?.(98, "تم تأكيد سلامة الملف على Google Drive.");
                    return data.id;
                }

                if (putRes.status === 308) {
                    const rangeHeader = putRes.headers.get('range') || putRes.headers.get('Range');
                    if (rangeHeader) {
                        const match = /bytes=0-(\d+)/i.exec(rangeHeader);
                        if (match) {
                            offset = Number(match[1]) + 1;
                            chunkUploaded = true;
                            break;
                        }
                    }
                    offset = end;
                    chunkUploaded = true;
                    break;
                }

                if (putRes.status === 401) {
                    const fresh = await refreshNativeToken();
                    if (!fresh) {
                        accessToken = null;
                        throw new Error("Token expired");
                    }
                } else if (putRes.status === 404 || putRes.status === 410) {
                    // Resumable session expired, fall back cleanly
                    return null;
                }
            } catch (err: any) {
                lastChunkErr = err;
                if (err?.message === "Token expired") throw err;
                // Step down to 256 KiB chunks if a larger chunk timed out on a weak mobile connection
                activeChunkSize = FALLBACK_CHUNK_SIZE;
                // Query server offset so we never re-upload already received bytes on slow network
                const recoveredOffset = await queryUploadedOffset();
                if (recoveredOffset !== null) {
                    if (recoveredOffset >= totalLength) {
                        return existingFileId || 'completed';
                    }
                    if (recoveredOffset > offset) {
                        offset = recoveredOffset;
                        chunkUploaded = true;
                        break;
                    }
                }
                await new Promise(r => setTimeout(r, 1000 * (attempt + 1)));
            }
        }

        if (!chunkUploaded) {
            if (lastChunkErr) throw lastChunkErr;
            return null;
        }
    }

    return existingFileId || null;
};

export const uploadFileToDrive = async (
    content: string,
    customFilename?: string,
    onProgress?: TransferProgressCallback,
    knownFileId?: string | null
): Promise<string> => {
  await ensureToken();
  if (!accessToken) throw new Error("Token expired");

  const targetName = customFilename || BACKUP_FILENAME;

  try {
      let existingFileId: string | null = knownFileId ?? null;
      if (!customFilename && !existingFileId) {
          existingFileId = await findFileId(targetName);
      }

      const payloadBytes = new TextEncoder().encode(content);
      // Use Resumable Chunked Upload for reliable slow/flaky network tolerance (> 64KB or main backup)
      if (payloadBytes.byteLength >= 64 * 1024 || !customFilename) {
          try {
              const resumableId = await uploadFileResumable(
                  payloadBytes,
                  targetName,
                  existingFileId,
                  onProgress
              );
              if (resumableId && resumableId !== 'completed') {
                  return resumableId;
              }
              if (resumableId === 'completed' && existingFileId) {
                  return existingFileId;
              }
          } catch (resumableErr: any) {
              if (resumableErr?.message === "Token expired") throw resumableErr;
              console.warn("Resumable upload fallback to resilient multipart:", resumableErr?.message);
          }
      }

      onProgress?.(75, "جاري الرفع الاحتياطي للبيانات...");
      const fileBlob = new Blob([payloadBytes], { type: 'application/json' });
      const metadata = { 
          name: targetName, 
          mimeType: 'application/json',
          modifiedTime: new Date().toISOString()
      };
      
      const form = new FormData();
      form.append('metadata', new Blob([JSON.stringify(metadata)], { type: 'application/json' }));
      form.append('file', fileBlob);

      const url = existingFileId
          ? `https://www.googleapis.com/upload/drive/v3/files/${existingFileId}?uploadType=multipart`
          : 'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart';
      const method = existingFileId ? 'PATCH' : 'POST';

      const response = await fetchWithRetry(url, { 
          method,
          headers: new Headers({ 'Authorization': 'Bearer ' + (accessToken ? accessToken.trim() : '') }), 
          body: form 
      }, 4, 1000, 90000);
      
      if (response.status === 401) { 
          accessToken = null; 
          throw new Error("Token expired"); 
      }
      
      if (!response.ok) { 
          const errText = await response.text(); 
          throw new Error('Upload failed: ' + errText); 
      }
      
      const data = await response.json();
      onProgress?.(98, "تم تأكيد حفظ النسخة على السحابة.");
      return data.id;

  } catch (err: any) { throw err; }
};

export const upsertNamedFileToDrive = async (
    filename: string,
    content: string | Uint8Array,
    mimeType: string = 'application/json',
    onProgress?: TransferProgressCallback
): Promise<string> => {
    await ensureToken();
    if (!accessToken) throw new Error("Token expired");

    const payloadBytes =
        typeof content === "string" ? new TextEncoder().encode(content) : content;
    const existingFileId = await findFileId(filename);

    if (payloadBytes.byteLength >= 64 * 1024) {
        try {
            const resumableId = await uploadFileResumable(
                payloadBytes,
                filename,
                existingFileId,
                onProgress,
                mimeType
            );
            if (resumableId && resumableId !== 'completed') {
                return resumableId;
            }
            if (resumableId === 'completed' && existingFileId) {
                return existingFileId;
            }
        } catch (resumableErr: any) {
            if (resumableErr?.message === "Token expired") throw resumableErr;
            console.warn("OTA resumable upload fallback:", resumableErr?.message);
        }
    }

    // Direct binary media upload when updating an existing binary file
    if (existingFileId && (mimeType.includes('zip') || mimeType.includes('octet-stream'))) {
        try {
            const mediaRes = await fetchWithRetry(
                `https://www.googleapis.com/upload/drive/v3/files/${existingFileId}?uploadType=media`,
                {
                    method: 'PATCH',
                    headers: new Headers({
                        'Authorization': 'Bearer ' + (accessToken ? accessToken.trim() : ''),
                        'Content-Type': mimeType,
                    }),
                    body: payloadBytes as any,
                },
                3,
                1000,
                90000
            );
            if (mediaRes.ok) {
                const mediaData = await mediaRes.json().catch(() => null);
                if (mediaData?.id) {
                    onProgress?.(100, "تم الرفع بنجاح إلى Google Drive.");
                    return mediaData.id;
                }
            }
        } catch (mediaErr) {
            console.warn("Direct media patch failed, will re-create file:", mediaErr);
        }
        // If updating the existing file failed or was corrupted, delete the old file so we create a clean one
        try {
            await deleteBackup(existingFileId).catch(() => {});
        } catch {}
    }

    const fileBlob = new Blob([payloadBytes as BlobPart], { type: mimeType });
    const metadata = {
        name: filename,
        mimeType,
        modifiedTime: new Date().toISOString(),
    };
    const form = new FormData();
    form.append('metadata', new Blob([JSON.stringify(metadata)], { type: 'application/json' }));
    form.append('file', fileBlob);

    const url = 'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart';
    const method = 'POST';

    const response = await fetchWithRetry(
        url,
        {
            method,
            headers: new Headers({ 'Authorization': 'Bearer ' + (accessToken ? accessToken.trim() : '') }),
            body: form,
        },
        4,
        1000,
        90000
    );

    if (response.status === 401) {
        accessToken = null;
        throw new Error("Token expired");
    }
    if (!response.ok) {
        const errText = await response.text();
        throw new Error('Upload failed: ' + errText);
    }
    const data = await response.json();
    onProgress?.(100, "تم الرفع بنجاح إلى Google Drive.");
    return data.id;
};

export const getFileFromDrive = async (
    onProgress?: TransferProgressCallback,
    knownFileId?: string | null
): Promise<string | null> => {
  await ensureToken();
  if (!accessToken) throw new Error("Token expired");

  try {
      let fileId = knownFileId ?? await findFileId();
      if (!fileId) {
          const backups = await listBackups().catch(() => []);
          const candidate =
              backups.find((f) => f.name?.endsWith('.json')) ||
              backups[0];
          fileId = candidate?.id || null;
      }
      if (!fileId) return null;

      return await downloadFile(fileId, onProgress);
  } catch (e: any) { 
      if (e.message === "Token expired") throw e; 
      throw e; 
  }
};

export const isConfigured = () => !!currentClientId && currentClientId.length > 5;

export const deleteBackup = async (fileId: string): Promise<boolean> => {
    await ensureToken();
    if (!accessToken) throw new Error("No access token.");

    try {
        const response = await fetchWithRetry(`https://www.googleapis.com/drive/v3/files/${fileId}`, {
            method: 'DELETE',
            headers: new Headers({ 'Authorization': 'Bearer ' + (accessToken ? accessToken.trim() : '') })
        });
        
        return response.ok || response.status === 204;
    } catch (e) {
        console.error("Error deleting backup:", e);
        throw e;
    }
};

/**
 * Sends an email using the Gmail API in the background.
 * Requires https://www.googleapis.com/auth/gmail.send scope.
 */
export const sendEmailViaGmail = async (to: string, subject: string, body: string): Promise<boolean> => {
    await ensureToken();
    if (!accessToken) throw new Error("يجب ربط حساب جوجل أولاً.");

    try {
        // Prepare the raw email as per RFC 2822 using standard UTF-8 Base64 encoding for Arabic support
        const utf8Subject = `=?utf-8?B?${utf8ToBase64(subject)}?=`;
        
        const emailContent = [
            `To: ${to}`,
            `Subject: ${utf8Subject}`,
            'Content-Type: text/html; charset="utf-8"',
            'MIME-Version: 1.0',
            'Content-Transfer-Encoding: 8bit',
            '',
            body
        ].join('\r\n');

        // Base64url encode the email safely
        const base64EncodedEmail = utf8ToBase64Url(emailContent);

        const response = await fetchWithRetry('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
            method: 'POST',
            headers: new Headers({
                'Authorization': 'Bearer ' + accessToken,
                'Content-Type': 'application/json'
            }),
            body: JSON.stringify({
                raw: base64EncodedEmail
            })
        });

        if (!response.ok) {
            const error = await response.json().catch(() => ({}));
            console.error("Gmail Send Error:", error);
            // If it's a 403, it might be a missing scope issue
            if (response.status === 403) {
                throw new Error("صلاحيات إرسال البريد غير مفعلة. يرجى إلغاء الربط وإعادة ربط حساب جوجل لمنح التطبيق صلاحية إرسال البريد.");
            }
            throw new Error(`فشل إرسال البريد: ${response.status}`);
        }

        return true;
    } catch (e: any) {
        console.error("Error sending email via Gmail", e);
        throw e;
    }
};

/**
 * Sends an email via the backend SMTP mail server if configured.
 */
export const sendEmailViaServer = async (to: string, subject: string, body: string): Promise<boolean> => {
    try {
        const serverUrlsToTry = await getServerUrlsToTry();

        for (const serverUrl of serverUrlsToTry) {
            try {
                console.log(`Trying to send email via server SMTP: ${serverUrl}`);
                const response = await fetch(`${serverUrl}/api/send-email`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ to, subject, body })
                });

                if (response.ok) {
                    const data = await response.json();
                    if (data && data.success) {
                        console.log("Email sent successfully via backend SMTP!");
                        return true;
                    }
                }
            } catch (e) {
                console.warn(`Failed to send email via server SMTP at ${serverUrl}:`, e);
            }
        }
        return false;
    } catch (e) {
        console.error("Critical error in sending email via server SMTP:", e);
        return false;
    }
};

export interface CloudDiagnosticsResult {
    connected: boolean;
    user?: { name?: string; email?: string; picture?: string } | null;
    driveAccess: boolean;
    gmailAccess: boolean;
    error?: string;
    scopes: string[];
    grantedScopes?: string[];
    tokenExpiresAt?: number;
}

export const testCloudConnection = async (): Promise<CloudDiagnosticsResult> => {
    try {
        const hasTok = await ensureToken();
        if (!hasTok || !accessToken) {
            return {
                connected: false,
                driveAccess: false,
                gmailAccess: false,
                error: "لم يتم العثور على جلسة مصادقة نشطة. اضغط على تسجيل الدخول للربط.",
                scopes: SCOPES_LIST
            };
        }

        let user = null;
        try {
            user = await getUserInfo();
        } catch (e) {}

        let grantedScopes: string[] = [];
        try {
            const tokenInfoRes = await fetchWithRetry(
                `https://www.googleapis.com/oauth2/v3/tokeninfo?access_token=${encodeURIComponent(accessToken)}`,
                { method: 'GET' },
                2,
                600,
                15000
            );
            if (tokenInfoRes.ok) {
                const infoJson = await tokenInfoRes.json().catch(() => null);
                if (typeof infoJson?.scope === 'string') {
                    grantedScopes = infoJson.scope
                        .split(/\s+/)
                        .map((s: string) => s.trim())
                        .filter(Boolean);
                }
            }
        } catch {}

        let driveAccess = false;
        try {
            const list = await listBackups();
            driveAccess = Array.isArray(list);
        } catch (e: any) {
            driveAccess = grantedScopes.some((s) => s.includes('auth/drive'));
        }

        // Note: SCOPES_LIST requests gmail.send (send-only), which cannot read /users/me/profile (requires gmail.readonly).
        // Therefore, check tokeninfo granted scopes first for gmail.send / mail.google.com.
        let gmailAccess = grantedScopes.some(
            (s) => s.includes('gmail.send') || s.includes('mail.google.com') || s.includes('gmail.compose')
        );
        if (!gmailAccess && grantedScopes.length === 0) {
            try {
                const profileRes = await fetchWithRetry('https://gmail.googleapis.com/gmail/v1/users/me/profile', {
                    method: 'GET'
                }, 1, 500, 12000);
                gmailAccess = profileRes.ok;
            } catch {
                gmailAccess = false;
            }
        }

        const storedExpStr = await getStoredValue(TOKEN_EXPIRES_AT_KEY);
        const tokenExpiresAt = storedExpStr ? parseInt(storedExpStr, 10) : 0;

        return {
            connected: true,
            user,
            driveAccess,
            gmailAccess,
            scopes: SCOPES_LIST,
            grantedScopes,
            tokenExpiresAt,
        };
    } catch (e: any) {
        return {
            connected: false,
            driveAccess: false,
            gmailAccess: false,
            error: formatArabicError(e, "فشل فحص الاتصال السحابي"),
            scopes: SCOPES_LIST
        };
    }
};
