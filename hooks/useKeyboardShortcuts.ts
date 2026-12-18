import { useEffect, useRef } from "react";

export interface ShortcutHandlers {
  onSearch?: () => void;
  onNewOrder?: () => void;
  onPrintBarcode?: () => void;
  onQuickPos?: () => void;
  onCalendar?: () => void;
  onExpenses?: () => void;
  onNotes?: () => void;
  onBackup?: () => void;
  onToggleFullscreen?: () => void;
  onEscape?: () => void;
}

export const useKeyboardShortcuts = (handlers: ShortcutHandlers, enabled = true) => {
  const handlersRef = useRef(handlers);
  handlersRef.current = handlers;

  useEffect(() => {
    if (!enabled) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      const currentHandlers = handlersRef.current;
      // Don't trigger shortcuts when user is typing in input or textarea, unless it's Escape or specifically Ctrl+shortcuts
      const target = e.target as HTMLElement | null;
      const isInputFocused =
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable);

      const isCtrlOrCmd = e.ctrlKey || e.metaKey;

      // Escape: Close active modal/dialog
      if (e.key === "Escape" && currentHandlers.onEscape) {
        currentHandlers.onEscape();
        return;
      }

      // F11: Toggle Fullscreen
      if (e.key === "F11" && currentHandlers.onToggleFullscreen) {
        e.preventDefault();
        currentHandlers.onToggleFullscreen();
        return;
      }

      // Ctrl + F or Ctrl + K: Search
      if (isCtrlOrCmd && (e.key === "f" || e.key === "F" || e.key === "k" || e.key === "K")) {
        e.preventDefault();
        currentHandlers.onSearch?.();
        return;
      }

      // If user is currently typing inside an input field, do not trigger single-letter shortcuts
      if (isInputFocused && !isCtrlOrCmd) {
        return;
      }

      // Ctrl + N: New Order
      if (isCtrlOrCmd && (e.key === "n" || e.key === "N")) {
        e.preventDefault();
        currentHandlers.onNewOrder?.();
        return;
      }

      // Ctrl + P: Print Barcode
      if (isCtrlOrCmd && (e.key === "p" || e.key === "P")) {
        // Prevent default print dialog if barcode modal handler is provided
        if (currentHandlers.onPrintBarcode) {
          e.preventDefault();
          currentHandlers.onPrintBarcode();
        }
        return;
      }

      // Ctrl + B: Quick POS / Cashier
      if (isCtrlOrCmd && (e.key === "b" || e.key === "B")) {
        e.preventDefault();
        currentHandlers.onQuickPos?.();
        return;
      }

      // Ctrl + S: Live Backup / Save
      if (isCtrlOrCmd && (e.key === "s" || e.key === "S")) {
        e.preventDefault();
        currentHandlers.onBackup?.();
        return;
      }

      // Ctrl + M: Work Calendar
      if (isCtrlOrCmd && (e.key === "m" || e.key === "M")) {
        e.preventDefault();
        currentHandlers.onCalendar?.();
        return;
      }

      // Ctrl + E: Expenses
      if (isCtrlOrCmd && (e.key === "e" || e.key === "E")) {
        e.preventDefault();
        currentHandlers.onExpenses?.();
        return;
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [enabled]);
};
