import { useState, useEffect } from "react";
import { Capacitor } from "@capacitor/core";
import { isElectron as detectElectron } from "../services/platformService";

export type DeviceType = "phone" | "tablet" | "desktop";
export type OrientationType = "portrait" | "landscape";

export interface DeviceInfo {
  deviceType: DeviceType;
  isPhone: boolean;
  isTablet: boolean;
  isDesktop: boolean;
  isWindows: boolean;
  isMac: boolean;
  isIos: boolean;
  isAndroid: boolean;
  isNative: boolean;
  isElectron: boolean;
  isPWA: boolean;
  isTouch: boolean;
  orientation: OrientationType;
  windowWidth: number;
  windowHeight: number;
  gridColumns: number;
}

const calculateDeviceInfo = (): DeviceInfo => {
  if (typeof window === "undefined") {
    return {
      deviceType: "desktop",
      isPhone: false,
      isTablet: false,
      isDesktop: true,
      isWindows: false,
      isMac: false,
      isIos: false,
      isAndroid: false,
      isNative: false,
      isElectron: false,
      isPWA: false,
      isTouch: false,
      orientation: "landscape",
      windowWidth: 1280,
      windowHeight: 800,
      gridColumns: 3,
    };
  }

  const w = window.innerWidth;
  const h = window.innerHeight;
  const ua = navigator.userAgent || "";
  const platform = navigator.platform || "";

  // Platform Detection
  const isNative = Capacitor.isNativePlatform();
  const capPlatform = Capacitor.getPlatform();
  const isElectron = detectElectron();
  const isPWA =
    (typeof window.matchMedia === "function" &&
      window.matchMedia("(display-mode: standalone)").matches) ||
    (window.navigator as { standalone?: boolean }).standalone === true;

  const isAndroid =
    capPlatform === "android" ||
    /Android/i.test(ua);

  const isIos =
    capPlatform === "ios" ||
    /iPhone|iPad|iPod/i.test(ua) ||
    (platform === "MacIntel" && navigator.maxTouchPoints > 1);

  const electronPlatform = (window as { electron?: { platform?: string } }).electron?.platform;
  const isWindows =
    /Win/i.test(platform) ||
    /Windows/i.test(ua) ||
    electronPlatform === "win32";

  const isMac =
    (/Mac/i.test(platform) || /Macintosh/i.test(ua)) && !isIos;

  const isTouch =
    "ontouchstart" in window ||
    navigator.maxTouchPoints > 0;

  // Responsive Screen Classification
  const orientation: OrientationType = w >= h ? "landscape" : "portrait";

  // Phone: width < 768px OR short landscape height (e.g., phone in landscape mode)
  const isPhoneScreen = w < 768 || (h < 550 && orientation === "landscape" && w < 950);

  // Tablet: iPads, Android Tablets, or width between 768px and 1023px
  const isTabletScreen =
    !isPhoneScreen &&
    ((w >= 768 && w < 1024) ||
      (/iPad/i.test(ua) && w < 1366) ||
      (platform === "MacIntel" && navigator.maxTouchPoints > 1 && w < 1366) ||
      (isAndroid && !/Mobile/i.test(ua) && w < 1200));

  // Desktop: width >= 1024px and not explicitly a tablet
  const isDesktopScreen = !isPhoneScreen && !isTabletScreen;

  const deviceType: DeviceType = isPhoneScreen
    ? "phone"
    : isTabletScreen
    ? "tablet"
    : "desktop";

  // Suggested card grid columns
  let gridColumns = 1;
  if (deviceType === "tablet") {
    gridColumns = w >= 900 ? 3 : 2;
  } else if (deviceType === "desktop") {
    gridColumns = w >= 1536 ? 4 : 3;
  }

  return {
    deviceType,
    isPhone: isPhoneScreen,
    isTablet: isTabletScreen,
    isDesktop: isDesktopScreen,
    isWindows,
    isMac,
    isIos,
    isAndroid,
    isNative,
    isElectron,
    isPWA,
    isTouch,
    orientation,
    windowWidth: w,
    windowHeight: h,
    gridColumns,
  };
};

export const useDevice = (): DeviceInfo => {
  const [deviceInfo, setDeviceInfo] = useState<DeviceInfo>(calculateDeviceInfo);

  useEffect(() => {
    let timeoutId: ReturnType<typeof setTimeout> | null = null;

    const handleResize = () => {
      // Debounce slightly to prevent rapid recalculations on rotation or window resizing
      if (timeoutId) clearTimeout(timeoutId);
      timeoutId = setTimeout(() => {
        setDeviceInfo(calculateDeviceInfo());
      }, 50);
    };

    window.addEventListener("resize", handleResize);
    window.addEventListener("orientationchange", handleResize);

    const standaloneMedia =
      typeof window.matchMedia === "function"
        ? window.matchMedia("(display-mode: standalone)")
        : null;
    if (standaloneMedia) {
      if (typeof standaloneMedia.addEventListener === "function") {
        standaloneMedia.addEventListener("change", handleResize);
      } else if (typeof standaloneMedia.addListener === "function") {
        standaloneMedia.addListener(handleResize);
      }
    }

    return () => {
      if (timeoutId) clearTimeout(timeoutId);
      window.removeEventListener("resize", handleResize);
      window.removeEventListener("orientationchange", handleResize);
      if (standaloneMedia) {
        if (typeof standaloneMedia.removeEventListener === "function") {
          standaloneMedia.removeEventListener("change", handleResize);
        } else if (typeof standaloneMedia.removeListener === "function") {
          standaloneMedia.removeListener(handleResize);
        }
      }
    };
  }, []);

  return deviceInfo;
};
