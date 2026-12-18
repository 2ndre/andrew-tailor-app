import { useCallback, useEffect, useState } from "react";
import { Capacitor } from "@capacitor/core";
import { isElectron } from "../services/platformService";

export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
}

export type BrowserInstallPlatform =
  | "chromium_desktop"
  | "chromium_mobile"
  | "ios_safari"
  | "macos_safari"
  | "in_app_browser"
  | "other_desktop"
  | "other_mobile";

function getGlobalDeferredPrompt(): BeforeInstallPromptEvent | null {
  if (typeof window === "undefined") return null;
  return ((window as unknown as { __pwaInstallPrompt?: BeforeInstallPromptEvent | null })
    .__pwaInstallPrompt ?? null);
}

function setGlobalDeferredPrompt(prompt: BeforeInstallPromptEvent | null): void {
  if (typeof window === "undefined") return;
  (
    window as unknown as { __pwaInstallPrompt?: BeforeInstallPromptEvent | null }
  ).__pwaInstallPrompt = prompt;
}

function detectStandaloneState(): boolean {
  if (typeof window === "undefined") return false;
  if (Capacitor.isNativePlatform() || isElectron()) return true;
  if ((window as unknown as { __pwaIsInstalled?: boolean }).__pwaIsInstalled) return true;
  const standaloneMode =
    typeof window.matchMedia === "function" &&
    (window.matchMedia("(display-mode: standalone)").matches ||
      window.matchMedia("(display-mode: window-controls-overlay)").matches ||
      window.matchMedia("(display-mode: fullscreen)").matches);
  const iosStandalone =
    (window.navigator as unknown as { standalone?: boolean }).standalone === true;
  return Boolean(standaloneMode || iosStandalone);
}

function detectDeviceEnvironment(): {
  isIOS: boolean;
  isMacOSSafari: boolean;
  isDesktop: boolean;
  isInAppBrowser: boolean;
  browserPlatform: BrowserInstallPlatform;
} {
  if (typeof window === "undefined" || typeof navigator === "undefined") {
    return {
      isIOS: false,
      isMacOSSafari: false,
      isDesktop: true,
      isInAppBrowser: false,
      browserPlatform: "chromium_desktop",
    };
  }

  const ua = navigator.userAgent || "";
  const uaLower = ua.toLowerCase();
  const isIPadOS =
    navigator.platform === "MacIntel" && (navigator.maxTouchPoints || 0) > 1;
  const isIOSDevice = /iphone|ipad|ipod/i.test(ua) || isIPadOS;
  const isAndroid = /android/i.test(uaLower);
  const isMobile = isIOSDevice || isAndroid || /mobile|tablet/i.test(uaLower);
  const isDesktop = !isMobile;

  const isInAppBrowser =
    /fban|fbav|instagram|whatsapp|line\/|snapchat|tiktok|bytedance|micromessenger|gsa\//i.test(
      uaLower
    );

  const isSafariEngine =
    /safari/i.test(uaLower) &&
    !/chrome|crios|fxios|edg|edgios|edga|opr|opt|samsungbrowser|duckduckgo/i.test(uaLower);
  const isMacOSSafari =
    !isIOSDevice && /macintosh|mac os x/i.test(uaLower) && isSafariEngine;

  const isChromiumBased =
    /chrome|crios|edg|edga|samsungbrowser|opr|opera|brave|vivaldi/i.test(uaLower) &&
    !/firefox|fxios/i.test(uaLower);

  let browserPlatform: BrowserInstallPlatform = "other_desktop";
  if (isInAppBrowser) {
    browserPlatform = "in_app_browser";
  } else if (isIOSDevice) {
    browserPlatform = "ios_safari";
  } else if (isMacOSSafari) {
    browserPlatform = "macos_safari";
  } else if (isDesktop) {
    browserPlatform = isChromiumBased ? "chromium_desktop" : "other_desktop";
  } else {
    browserPlatform = isChromiumBased ? "chromium_mobile" : "other_mobile";
  }

  return {
    isIOS: isIOSDevice,
    isMacOSSafari,
    isDesktop,
    isInAppBrowser,
    browserPlatform,
  };
}

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(() =>
    getGlobalDeferredPrompt()
  );
  const [isInstalled, setIsInstalled] = useState<boolean>(() => detectStandaloneState());
  const [envInfo, setEnvInfo] = useState(() => detectDeviceEnvironment());
  const [isPrompting, setIsPrompting] = useState(false);

  useEffect(() => {
    setEnvInfo(detectDeviceEnvironment());
    setIsInstalled(detectStandaloneState());

    const existingPrompt = getGlobalDeferredPrompt();
    if (existingPrompt) {
      setDeferredPrompt(existingPrompt);
    }

    const handleBeforeInstallPrompt = (e: Event) => {
      if (Capacitor.isNativePlatform() || isElectron()) return;
      e.preventDefault();
      const promptEvent = e as BeforeInstallPromptEvent;
      setGlobalDeferredPrompt(promptEvent);
      setDeferredPrompt(promptEvent);
    };

    const handleCustomPrompt = (e: Event) => {
      if (Capacitor.isNativePlatform() || isElectron()) return;
      const customEvent = e as CustomEvent<BeforeInstallPromptEvent>;
      const promptEvent = customEvent?.detail || getGlobalDeferredPrompt();
      if (promptEvent) {
        setGlobalDeferredPrompt(promptEvent);
        setDeferredPrompt(promptEvent);
      }
    };

    const handleAppInstalled = () => {
      setIsInstalled(true);
      setGlobalDeferredPrompt(null);
      setDeferredPrompt(null);
      (window as unknown as { __pwaIsInstalled?: boolean }).__pwaIsInstalled = true;
    };

    const mediaQuery =
      typeof window.matchMedia === "function"
        ? window.matchMedia("(display-mode: standalone)")
        : null;
    const handleDisplayModeChange = () => {
      setIsInstalled(detectStandaloneState());
    };

    window.addEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
    window.addEventListener("pwa-prompt-available", handleCustomPrompt);
    window.addEventListener("appinstalled", handleAppInstalled);
    window.addEventListener("pwa-app-installed", handleAppInstalled);
    if (mediaQuery?.addEventListener) {
      mediaQuery.addEventListener("change", handleDisplayModeChange);
    }

    return () => {
      window.removeEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
      window.removeEventListener("pwa-prompt-available", handleCustomPrompt);
      window.removeEventListener("appinstalled", handleAppInstalled);
      window.removeEventListener("pwa-app-installed", handleAppInstalled);
      if (mediaQuery?.removeEventListener) {
        mediaQuery.removeEventListener("change", handleDisplayModeChange);
      }
    };
  }, []);

  const install = useCallback(async (): Promise<boolean> => {
    const activePrompt = deferredPrompt || getGlobalDeferredPrompt();
    if (!activePrompt) return false;
    setIsPrompting(true);
    try {
      await activePrompt.prompt();
      const choiceResult = await activePrompt.userChoice;
      // BeforeInstallPromptEvent is single-use regardless of accepted/dismissed
      setGlobalDeferredPrompt(null);
      setDeferredPrompt(null);
      if (choiceResult?.outcome === "accepted") {
        setIsInstalled(true);
        (window as unknown as { __pwaIsInstalled?: boolean }).__pwaIsInstalled = true;
        return true;
      }
      return false;
    } catch {
      setGlobalDeferredPrompt(null);
      setDeferredPrompt(null);
      return false;
    } finally {
      setIsPrompting(false);
    }
  }, [deferredPrompt]);

  const isNativeOrDesktopShell =
    Capacitor.isNativePlatform() || isElectron();

  return {
    isInstallable: !isInstalled && !isNativeOrDesktopShell && Boolean(deferredPrompt),
    isInstalled,
    isPrompting,
    isIOS: envInfo.isIOS,
    isMacOSSafari: envInfo.isMacOSSafari,
    isDesktop: envInfo.isDesktop,
    isInAppBrowser: envInfo.isInAppBrowser,
    browserPlatform: envInfo.browserPlatform,
    install,
  };
}
