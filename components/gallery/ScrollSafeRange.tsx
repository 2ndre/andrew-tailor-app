import React, { useRef, useState } from "react";

export type ScrollSafeRangeAccent = "amber" | "rose" | "emerald";

interface ScrollSafeRangeProps {
  min: number;
  max: number;
  step?: number;
  value: number;
  onChange: (value: number) => void;
  disabled?: boolean;
  accent?: ScrollSafeRangeAccent;
  ariaLabel?: string;
  className?: string;
}

const ACCENT_STYLES: Record<
  ScrollSafeRangeAccent,
  { fill: string; thumb: string; ring: string }
> = {
  amber: {
    fill: "bg-amber-500",
    thumb: "bg-amber-500 border-white dark:border-slate-900",
    ring: "ring-4 ring-amber-500/30 scale-110",
  },
  rose: {
    fill: "bg-rose-500",
    thumb: "bg-rose-500 border-white dark:border-slate-900",
    ring: "ring-4 ring-rose-500/30 scale-110",
  },
  emerald: {
    fill: "bg-emerald-500",
    thumb: "bg-emerald-500 border-white dark:border-slate-900",
    ring: "ring-4 ring-emerald-500/30 scale-110",
  },
};

const snapAndClamp = (raw: number, min: number, max: number, step: number): number => {
  const clamped = Math.max(min, Math.min(max, raw));
  if (step <= 0) return clamped;
  const snapped = Math.round((clamped - min) / step) * step + min;
  const precision = (step.toString().split(".")[1] || "").length;
  const rounded = precision > 0 ? Number(snapped.toFixed(precision)) : Math.round(snapped);
  return Math.max(min, Math.min(max, rounded));
};

/**
 * Scroll-safe horizontal slider:
 * - Desktop (mouse/pen): immediate click-and-drag along the track.
 * - Mobile (touch): lets vertical scroll pass through via `touch-action: pan-y`,
 *   ignores accidental taps during scrolling, and only adjusts after an intentional
 *   horizontal swipe (relative delta so the value never jumps).
 */
export const ScrollSafeRange: React.FC<ScrollSafeRangeProps> = ({
  min,
  max,
  step = 1,
  value,
  onChange,
  disabled = false,
  accent = "amber",
  ariaLabel,
  className = "",
}) => {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const gestureRef = useRef<{
    active: boolean;
    pointerId: number | null;
    isTouch: boolean;
    engaged: boolean;
    cancelled: boolean;
    startX: number;
    startY: number;
    anchorX: number;
    anchorVal: number;
    width: number;
    isRtl: boolean;
  }>({
    active: false,
    pointerId: null,
    isTouch: false,
    engaged: false,
    cancelled: false,
    startX: 0,
    startY: 0,
    anchorX: 0,
    anchorVal: value,
    width: 1,
    isRtl: false,
  });

  const safeMax = Math.max(min + 0.0001, max);
  const clampedValue = Math.max(min, Math.min(max, value));
  const pct = ((clampedValue - min) / (safeMax - min)) * 100;
  const palette = ACCENT_STYLES[accent];

  const computeAbsoluteValue = (clientX: number, el: HTMLDivElement, isRtl: boolean) => {
    const rect = el.getBoundingClientRect();
    const w = Math.max(1, rect.width);
    const ratio = isRtl
      ? (rect.right - clientX) / w
      : (clientX - rect.left) / w;
    return snapAndClamp(min + ratio * (max - min), min, max, step);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (disabled) return;
    if (e.pointerType === "mouse" && e.button !== 0) return;

    const el = trackRef.current;
    if (!el) return;

    const rect = el.getBoundingClientRect();
    const isRtl =
      typeof window !== "undefined" &&
      window.getComputedStyle(el).direction === "rtl";
    const isTouch = e.pointerType === "touch";

    gestureRef.current = {
      active: true,
      pointerId: e.pointerId,
      isTouch,
      engaged: !isTouch,
      cancelled: false,
      startX: e.clientX,
      startY: e.clientY,
      anchorX: e.clientX,
      anchorVal: clampedValue,
      width: Math.max(1, rect.width),
      isRtl,
    };

    if (!isTouch) {
      e.stopPropagation();
      try {
        el.setPointerCapture(e.pointerId);
      } catch {}
      setIsDragging(true);
      const next = computeAbsoluteValue(e.clientX, el, isRtl);
      if (next !== clampedValue) onChange(next);
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const g = gestureRef.current;
    if (!g.active || g.pointerId !== e.pointerId || g.cancelled) return;

    const el = trackRef.current;
    if (!el) return;

    if (g.isTouch && !g.engaged) {
      const dx = e.clientX - g.startX;
      const dy = e.clientY - g.startY;
      // Vertical scroll intent: yield immediately to the scroll container.
      if (Math.abs(dy) > 6 && Math.abs(dy) >= Math.abs(dx)) {
        g.cancelled = true;
        return;
      }
      // Require clear horizontal swipe before unlocking the slider.
      if (Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy) * 1.25) {
        g.engaged = true;
        g.anchorX = e.clientX;
        g.anchorVal = clampedValue;
        setIsDragging(true);
        try {
          el.setPointerCapture(e.pointerId);
        } catch {}
      } else {
        return;
      }
    }

    if (!g.engaged) return;

    if (g.isTouch) {
      const dx = (e.clientX - g.anchorX) * (g.isRtl ? -1 : 1);
      const delta = (dx / g.width) * (max - min);
      const next = snapAndClamp(g.anchorVal + delta, min, max, step);
      if (next !== clampedValue) onChange(next);
    } else {
      const next = computeAbsoluteValue(e.clientX, el, g.isRtl);
      if (next !== clampedValue) onChange(next);
    }
  };

  const endGesture = (e: React.PointerEvent<HTMLDivElement>) => {
    const g = gestureRef.current;
    if (!g.active || (g.pointerId !== null && g.pointerId !== e.pointerId)) return;
    const el = trackRef.current;
    if (el && g.pointerId !== null) {
      try {
        if (el.hasPointerCapture(g.pointerId)) {
          el.releasePointerCapture(g.pointerId);
        }
      } catch {}
    }
    g.active = false;
    g.engaged = false;
    g.cancelled = false;
    g.pointerId = null;
    setIsDragging(false);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (disabled) return;
    const el = trackRef.current;
    const isRtl =
      el && typeof window !== "undefined"
        ? window.getComputedStyle(el).direction === "rtl"
        : false;
    const largeStep = Math.max(step, (max - min) / 10);
    let next: number | null = null;

    if (e.key === "ArrowRight") {
      next = clampedValue + (isRtl ? -step : step);
    } else if (e.key === "ArrowLeft") {
      next = clampedValue + (isRtl ? step : -step);
    } else if (e.key === "ArrowUp") {
      next = clampedValue + step;
    } else if (e.key === "ArrowDown") {
      next = clampedValue - step;
    } else if (e.key === "PageUp") {
      next = clampedValue + largeStep;
    } else if (e.key === "PageDown") {
      next = clampedValue - largeStep;
    } else if (e.key === "Home") {
      next = min;
    } else if (e.key === "End") {
      next = max;
    }

    if (next !== null) {
      e.preventDefault();
      e.stopPropagation();
      onChange(snapAndClamp(next, min, max, step));
    }
  };

  const isRtlDir =
    typeof document !== "undefined" &&
    (trackRef.current
      ? window.getComputedStyle(trackRef.current).direction === "rtl"
      : document.documentElement.dir === "rtl");

  return (
    <div
      ref={trackRef}
      role="slider"
      tabIndex={disabled ? -1 : 0}
      aria-label={ariaLabel}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={clampedValue}
      aria-disabled={disabled}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={endGesture}
      onPointerCancel={endGesture}
      onKeyDown={handleKeyDown}
      className={`relative w-full h-7 flex items-center select-none touch-pan-y cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500/60 rounded-full ${
        disabled ? "opacity-45 cursor-not-allowed pointer-events-none" : ""
      } ${className}`}
    >
      {/* Background Rail */}
      <div className="relative w-full h-2 rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden">
        <div
          className={`absolute inset-y-0 ${palette.fill} rounded-full transition-none`}
          style={{
            width: `${Math.max(0, Math.min(100, pct))}%`,
            ...(isRtlDir ? { right: 0 } : { left: 0 }),
          }}
        />
      </div>

      {/* Tactile Thumb */}
      <div
        className={`absolute top-1/2 -translate-y-1/2 w-4 h-4 rounded-full border-2 shadow-sm transition-transform duration-100 pointer-events-none ${
          palette.thumb
        } ${isDragging ? palette.ring : ""}`}
        style={
          isRtlDir
            ? { right: `calc(${Math.max(0, Math.min(100, pct))}% - 8px)` }
            : { left: `calc(${Math.max(0, Math.min(100, pct))}% - 8px)` }
        }
      />
    </div>
  );
};
