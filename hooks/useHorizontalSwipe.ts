import React, { useRef, useCallback } from "react";

interface UseHorizontalSwipeOptions {
  onNext: () => boolean | void;
  onPrev: () => boolean | void;
  enabled?: boolean;
  isRtl?: boolean;
  minDistance?: number;
  maxDurationMs?: number;
  stopPropagationOnHandled?: boolean;
}

const isElementHorizontallyScrollable = (
  target: EventTarget | null,
  boundary: EventTarget | null
): boolean => {
  if (!(target instanceof HTMLElement)) return false;
  let el: HTMLElement | null = target;
  while (el && el !== boundary) {
    const tag = el.tagName;
    if (
      tag === "INPUT" ||
      tag === "TEXTAREA" ||
      tag === "SELECT" ||
      tag === "OPTION" ||
      tag === "CANVAS" ||
      el.isContentEditable ||
      el.getAttribute("data-no-swipe") === "true" ||
      el.getAttribute("role") === "slider"
    ) {
      return true;
    }
    if (el.scrollWidth > el.clientWidth + 6) {
      try {
        const overflowX = window.getComputedStyle(el).overflowX;
        if (overflowX === "auto" || overflowX === "scroll") {
          return true;
        }
      } catch {}
    }
    el = el.parentElement;
  }
  return false;
};

export const useHorizontalSwipe = ({
  onNext,
  onPrev,
  enabled = true,
  isRtl = true,
  minDistance = 55,
  maxDurationMs = 800,
  stopPropagationOnHandled = false,
}: UseHorizontalSwipeOptions) => {
  const gestureRef = useRef<{
    startX: number;
    startY: number;
    startTime: number;
    ignored: boolean;
    verticalLocked: boolean;
  } | null>(null);

  const onTouchStart = useCallback(
    (e: React.TouchEvent) => {
      if (!enabled || e.touches.length !== 1) {
        gestureRef.current = null;
        return;
      }
      if (isElementHorizontallyScrollable(e.target, e.currentTarget)) {
        gestureRef.current = null;
        return;
      }
      const touch = e.touches[0];
      gestureRef.current = {
        startX: touch.clientX,
        startY: touch.clientY,
        startTime: Date.now(),
        ignored: false,
        verticalLocked: false,
      };
    },
    [enabled]
  );

  const onTouchMove = useCallback((e: React.TouchEvent) => {
    const state = gestureRef.current;
    if (!state || state.ignored || state.verticalLocked) return;
    if (e.touches.length !== 1) {
      state.ignored = true;
      return;
    }
    const touch = e.touches[0];
    const dx = touch.clientX - state.startX;
    const dy = touch.clientY - state.startY;
    if (Math.abs(dy) > 18 && Math.abs(dy) > Math.abs(dx)) {
      state.verticalLocked = true;
    }
  }, []);

  const onTouchEnd = useCallback(
    (e: React.TouchEvent) => {
      const state = gestureRef.current;
      gestureRef.current = null;
      if (!enabled || !state || state.ignored || state.verticalLocked) return;
      if (e.changedTouches.length !== 1) return;

      const elapsed = Date.now() - state.startTime;
      if (elapsed > maxDurationMs) return;

      const touch = e.changedTouches[0];
      const dx = touch.clientX - state.startX;
      const dy = touch.clientY - state.startY;

      if (Math.abs(dx) < minDistance) return;
      if (Math.abs(dx) <= Math.abs(dy) * 1.45) return;

      // In RTL, dragging finger right (dx > 0) pulls the next tab from the left; dragging left (dx < 0) returns to previous tab.
      const isNextSwipe = isRtl ? dx > 0 : dx < 0;
      const handled = isNextSwipe ? onNext() !== false : onPrev() !== false;
      if (handled && stopPropagationOnHandled) {
        e.stopPropagation();
      }
    },
    [enabled, isRtl, maxDurationMs, minDistance, onNext, onPrev, stopPropagationOnHandled]
  );

  return {
    onTouchStart,
    onTouchMove,
    onTouchEnd,
  };
};
