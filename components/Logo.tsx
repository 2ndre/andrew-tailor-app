import React, { useState, useEffect } from "react";
import { Scissors } from "lucide-react";
import {
  extractCleanLogoMaskDataUrl,
  generatePrintBlackLogoDataUrl,
  getCachedCleanLogoMask,
  getCachedPrintBlackLogo,
  normalizeLogoSource,
  saveBootMaskedLogoCache,
} from "../services/logoMaskService";
import { resolveLogoMaskCssBackground } from "../services/appearanceService";
import { useAppStore } from "../store/useAppStore";

export interface LogoProps {
  className?: string;
  src?: string;
  alt?: string;
  forceBlack?: boolean;
  isPrint?: boolean;
  variant?: "default" | "print" | "black" | "preview" | "header" | "appearance";
  gradientMask?: boolean;
  logoBgColor?: string;
  logoMaskColor?: string;
  style?: React.CSSProperties;
}

export const Logo: React.FC<LogoProps> = ({
  className = "",
  src,
  alt = "logo",
  forceBlack = false,
  isPrint = false,
  variant = "default",
  logoBgColor: logoBgColorProp,
  logoMaskColor: logoMaskColorProp,
  style = {},
}) => {
  const storeLogoBgColor = useAppStore((s) => s.settings.logoBgColor);
  const storeLogoMaskColor = useAppStore((s) => s.settings.logoMaskColor);

  const effectiveBgColor =
    (logoBgColorProp !== undefined ? logoBgColorProp : storeLogoBgColor) ||
    "transparent";
  const effectiveMaskColor =
    (logoMaskColorProp !== undefined ? logoMaskColorProp : storeLogoMaskColor) ||
    "gold";

  const imageSource = normalizeLogoSource(src);

  const shouldBeBlack =
    forceBlack ||
    isPrint ||
    variant === "print" ||
    variant === "black" ||
    variant === "preview";

  const [imgError, setImgError] = useState(false);
  const [resolvedMaskUrl, setResolvedMaskUrl] = useState<string>(
    () => getCachedCleanLogoMask(imageSource) || imageSource
  );
  const [resolvedBlackUrl, setResolvedBlackUrl] = useState<string>(
    () => getCachedPrintBlackLogo(imageSource) || imageSource
  );

  useEffect(() => {
    let active = true;
    setImgError(false);

    const cachedMask = getCachedCleanLogoMask(imageSource);
    const cachedBlack = getCachedPrintBlackLogo(imageSource);
    if (cachedMask) setResolvedMaskUrl(cachedMask);
    if (cachedBlack) setResolvedBlackUrl(cachedBlack);

    const verifyAndProcess = async () => {
      try {
        if (shouldBeBlack) {
          const blackDataUrl = await generatePrintBlackLogoDataUrl(imageSource, 640);
          if (!active) return;
          setResolvedBlackUrl(blackDataUrl);
        } else {
          const cleanMaskUrl = await extractCleanLogoMaskDataUrl(imageSource, 512);
          if (!active) return;
          setResolvedMaskUrl(cleanMaskUrl);
          saveBootMaskedLogoCache(cleanMaskUrl);
        }
      } catch {
        if (active) {
          setImgError(true);
        }
      }
    };

    void verifyAndProcess();

    const handleLogoCacheUpdate = () => {
      void verifyAndProcess();
    };
    window.addEventListener("andrew-logo-cache-updated", handleLogoCacheUpdate);

    return () => {
      active = false;
      window.removeEventListener("andrew-logo-cache-updated", handleLogoCacheUpdate);
    };
  }, [imageSource, shouldBeBlack]);

  // Fallback if image fails to load
  if (imgError) {
    return (
      <div
        className={`flex items-center justify-center bg-transparent ${
          shouldBeBlack ? "text-black" : "text-amber-500"
        } ${className}`}
        style={style}
      >
        <Scissors className="w-1/2 h-1/2" />
      </div>
    );
  }

  // Print & Print Preview Mode:
  // Pure dark black (#000000), 100% transparent background, smoothed, clarified, enlarged PNG
  if (shouldBeBlack) {
    const blackSrc = resolvedBlackUrl || imageSource;
    return (
      <img
        src={blackSrc}
        alt={alt}
        className={`app-logo ${className}`}
        style={{
          objectFit: "contain",
          background: "transparent",
          backgroundColor: "transparent",
          display: "inline-block",
          ...style,
        }}
        onError={() => setImgError(true)}
      />
    );
  }

  // App UI Mode (Header, Loading, LockScreen, Welcome, Settings Appearance):
  // Clean transparent alpha mask filled with the user's chosen mask color/gradient
  const maskUrl = resolvedMaskUrl || imageSource;
  const safeMaskCssUrl = `url("${maskUrl.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}")`;
  const maskBackground = resolveLogoMaskCssBackground(effectiveMaskColor);
  const hasSolidBg = Boolean(effectiveBgColor && effectiveBgColor !== "transparent");

  const maskedElement = (
    <div
      className={hasSolidBg ? "w-full h-full" : `app-logo ${className}`}
      style={{
        background: maskBackground,
        WebkitMaskImage: safeMaskCssUrl,
        maskImage: safeMaskCssUrl,
        WebkitMaskSize: "contain",
        maskSize: "contain",
        WebkitMaskRepeat: "no-repeat",
        maskRepeat: "no-repeat",
        WebkitMaskPosition: "center",
        maskPosition: "center",
        display: "inline-block",
        ...(hasSolidBg ? {} : style),
      }}
      title={alt}
    />
  );

  if (hasSolidBg) {
    return (
      <div
        className={`app-logo flex items-center justify-center rounded-2xl p-1.5 overflow-hidden ${className}`}
        style={{
          backgroundColor: effectiveBgColor,
          ...style,
        }}
        title={alt}
      >
        {maskedElement}
      </div>
    );
  }

  return maskedElement;
};
