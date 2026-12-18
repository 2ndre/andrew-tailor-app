import { useEffect, useRef } from "react";
import { App as CapacitorApp } from "@capacitor/app";
import { Capacitor } from "@capacitor/core";
import { hapticImpactLight } from "../services/hapticsService";

interface BackHandlerEntry {
  id: number;
  handler: () => void;
  priority: number;
  seq: number;
}

// Global stack of active back-button handlers (strict LIFO within priority tiers)
const entries: BackHandlerEntry[] = [];
let nextEntryId = 1;
let nextSeq = 1;

let isInitialized = false;
let isExitingWebApp = false;
let lastBackActionTime = 0;
let lastHomeBackPressTime = 0;
let currentTrapDepth = 0;
let userActivatedTrapCount = 0;
let isPromptVisible = false;

const DOUBLE_BACK_THRESHOLD_MS = 2200;
const DUPLICATE_EVENT_GUARD_MS = 60;

// Listeners for the "double back to exit" toast prompt
type ExitPromptListener = (show: boolean) => void;
const exitPromptListeners: Set<ExitPromptListener> = new Set();
let exitToastTimeout: ReturnType<typeof setTimeout> | null = null;

export const subscribeToExitPrompt = (listener: ExitPromptListener) => {
  exitPromptListeners.add(listener);
  if (isPromptVisible) {
    try {
      listener(true);
    } catch {}
  }
  return () => {
    exitPromptListeners.delete(listener);
  };
};

const notifyExitPrompt = (show: boolean) => {
  isPromptVisible = show;
  if (exitToastTimeout) {
    clearTimeout(exitToastTimeout);
    exitToastTimeout = null;
  }

  exitPromptListeners.forEach((listener) => {
    try {
      listener(show);
    } catch (e) {
      console.warn("Exit prompt listener error:", e);
    }
  });

  if (show) {
    exitToastTimeout = setTimeout(() => {
      exitToastTimeout = null;
      isPromptVisible = false;
      exitPromptListeners.forEach((listener) => {
        try {
          listener(false);
        } catch (e) {
          console.warn("Exit prompt listener error:", e);
        }
      });
    }, DOUBLE_BACK_THRESHOLD_MS);
  }
};

const pushHistoryTrap = (userActivated: boolean) => {
  if (
    Capacitor.isNativePlatform() ||
    typeof window === "undefined" ||
    isExitingWebApp
  ) {
    return;
  }
  try {
    const stateDepth =
      typeof window.history.state?.trapDepth === "number"
        ? window.history.state.trapDepth
        : currentTrapDepth;
    const nextDepth = stateDepth + 1;
    window.history.pushState(
      { isAppBackTrap: true, trapDepth: nextDepth, userActivated },
      ""
    );
    currentTrapDepth = nextDepth;
    if (userActivated) {
      userActivatedTrapCount++;
    }
  } catch (e) {
    console.warn("History trap push error:", e);
  }
};

/**
 * Synchronizes Web/PWA browser history traps with user activation.
 * Pushing traps during real user gestures prevents Chrome's History Manipulation
 * Intervention from skipping the trap and closing the app on the first Back press.
 */
const syncWebHistoryTrap = (fromUserGesture = false) => {
  if (
    Capacitor.isNativePlatform() ||
    typeof window === "undefined" ||
    isExitingWebApp
  ) {
    return;
  }

  const navWithActivation = navigator as Navigator & {
    userActivation?: { isActive?: boolean; hasBeenActive?: boolean };
  };
  const isUserActive =
    fromUserGesture || Boolean(navWithActivation?.userActivation?.isActive);
  const requiredUserTraps = entries.length + 1;

  if (isUserActive) {
    if (
      !window.history.state?.userActivated ||
      userActivatedTrapCount < requiredUserTraps
    ) {
      const needed = Math.max(1, requiredUserTraps - userActivatedTrapCount);
      for (let i = 0; i < needed; i++) {
        pushHistoryTrap(true);
      }
    }
  } else if (currentTrapDepth === 0 && !window.history.state?.isAppBackTrap) {
    pushHistoryTrap(false);
  }
};

/**
 * Picks the active handler that should respond to Back:
 * highest priority first, then most recently activated (highest seq = LIFO).
 */
const getTopHandlerEntry = (): BackHandlerEntry | null => {
  if (entries.length === 0) return null;
  let top = entries[0];
  for (let i = 1; i < entries.length; i++) {
    const candidate = entries[i];
    if (
      candidate.priority > top.priority ||
      (candidate.priority === top.priority && candidate.seq > top.seq)
    ) {
      top = candidate;
    }
  }
  return top;
};

/**
 * Unified Back Button action (Android Hardware/Gesture Back, Web/PWA Popstate, Desktop Escape)
 */
export const handleBackAction = (_canGoBackNative = false): boolean => {
  const now = Date.now();

  // Guard against true duplicate triggers firing in the same tick
  if (now - lastBackActionTime < DUPLICATE_EVENT_GUARD_MS) {
    return true;
  }
  lastBackActionTime = now;

  // 1. If any modals, dialogs, sub-tabs, or overlays are open -> close ONLY the top-most one (LIFO)
  const topEntry = getTopHandlerEntry();
  if (topEntry) {
    notifyExitPrompt(false);
    lastHomeBackPressTime = 0;

    try {
      topEntry.handler();
    } catch (err) {
      console.error("Error executing back button handler:", err);
    }

    // Ensure at least one trap remains armed on Web/PWA
    if (!Capacitor.isNativePlatform() && currentTrapDepth === 0) {
      pushHistoryTrap(false);
    }
    return true;
  }

  // 2. Home screen (no open modals/overlays)
  if (now - lastHomeBackPressTime < DOUBLE_BACK_THRESHOLD_MS) {
    // Second Back press within threshold -> Exit app
    lastHomeBackPressTime = 0;
    notifyExitPrompt(false);

    if (Capacitor.isNativePlatform()) {
      CapacitorApp.exitApp();
    } else {
      isExitingWebApp = true;
      try {
        window.close();
      } catch {}
      try {
        window.history.go(-(currentTrapDepth + 1));
      } catch {}
      return false;
    }
    return true;
  }

  // First Back press on Home -> Show text-only confirmation prompt at bottom, do NOT exit yet
  lastHomeBackPressTime = now;
  hapticImpactLight();
  notifyExitPrompt(true);

  if (!Capacitor.isNativePlatform() && currentTrapDepth === 0) {
    pushHistoryTrap(false);
  }

  return true;
};

/**
 * Initializes global Back button listeners once in the root App component.
 */
export const initBackButton = () => {
  if (isInitialized) return;
  isInitialized = true;

  // 1. Native Android Hardware / Gesture Back Button (Capacitor)
  if (Capacitor.isNativePlatform()) {
    CapacitorApp.addListener("backButton", ({ canGoBack }) => {
      handleBackAction(canGoBack);
    });
    if (typeof document !== "undefined") {
      document.addEventListener("backbutton", () => {
        handleBackAction(false);
      });
    }
  } else if (typeof window !== "undefined") {
    // 2. Web / Mobile Browser / PWA / iOS Navigation Trap
    try {
      if (!window.history.state?.isAppBackTrap) {
        window.history.replaceState(
          { ...(window.history.state || {}), isAppRootAnchor: true, trapDepth: 0 },
          ""
        );
        currentTrapDepth = 0;
        syncWebHistoryTrap(false);
      } else {
        currentTrapDepth =
          typeof window.history.state?.trapDepth === "number"
            ? window.history.state.trapDepth
            : 1;
      }
    } catch (e) {
      console.warn("History root anchor error:", e);
    }

    const onUserInteraction = () => {
      if (isExitingWebApp) return;
      syncWebHistoryTrap(true);
    };

    // Arm traps on genuine user gestures so Chrome Android never skips them
    window.addEventListener("pointerup", onUserInteraction, {
      capture: true,
      passive: true,
    });
    window.addEventListener("touchend", onUserInteraction, {
      capture: true,
      passive: true,
    });
    window.addEventListener("click", onUserInteraction, {
      capture: true,
      passive: true,
    });
    window.addEventListener("keydown", onUserInteraction, {
      capture: true,
      passive: true,
    });

    window.addEventListener("popstate", (e: PopStateEvent) => {
      if (isExitingWebApp) return;
      const landedDepth =
        typeof e.state?.trapDepth === "number" ? e.state.trapDepth : 0;
      currentTrapDepth = landedDepth;
      if (userActivatedTrapCount > 0) {
        userActivatedTrapCount--;
      }
      handleBackAction(false);
    });
  }

  // 3. Windows / Desktop / Web Keyboard "Escape" Key uses the same LIFO stack
  window.addEventListener(
    "keydown",
    (e) => {
      if (e.key === "Escape" && entries.length > 0) {
        e.preventDefault();
        e.stopPropagation();
        handleBackAction(false);
      }
    },
    { capture: true }
  );
};

/**
 * Registers a Back button handler for a modal, drawer, sub-tab, or overlay.
 * Preserves exact chronological opening order (LIFO) within each priority layer.
 * @param handler Function invoked when Back closes this layer
 * @param isActive Whether this layer is currently open/active
 * @param priority Optional precedence tier (default 0; leaf dialogs use 40-50)
 */
export const useBackButton = (
  handler: () => void,
  isActive: boolean,
  priority = 0
) => {
  const handlerRef = useRef(handler);
  handlerRef.current = handler;

  useEffect(() => {
    if (!isActive) return;

    const entry: BackHandlerEntry = {
      id: nextEntryId++,
      handler: () => handlerRef.current(),
      priority,
      seq: nextSeq++,
    };

    entries.push(entry);

    // Opening any window cancels any pending Home exit prompt
    lastHomeBackPressTime = 0;
    notifyExitPrompt(false);

    if (!Capacitor.isNativePlatform()) {
      syncWebHistoryTrap(false);
    }

    return () => {
      const idx = entries.findIndex((item) => item.id === entry.id);
      if (idx > -1) {
        entries.splice(idx, 1);
      }
    };
  }, [isActive, priority]);
};
