/**
 * Smart Overlapping Modals Scrollbar Manager
 * Automatically hides scrollbars on the background page and any parent/underlying
 * modals whenever a modal, drawer, dropdown dialog, or nested overlay opens.
 */

const SCROLL_LOCK_CLASS = "msm-scroll-locked";
const LOCKED_ATTR = "data-msm-locked";
const ORIG_OVERFLOW_ATTR = "data-msm-orig-overflow";
const ORIG_OVERFLOW_X_ATTR = "data-msm-orig-overflow-x";
const ORIG_OVERFLOW_Y_ATTR = "data-msm-orig-overflow-y";

const isScrollableStyle = (style: CSSStyleDeclaration): boolean =>
  style.overflow === "auto" ||
  style.overflow === "scroll" ||
  style.overflowY === "auto" ||
  style.overflowY === "scroll" ||
  style.overflowX === "auto" ||
  style.overflowX === "scroll";

const lockScrollElement = (el: HTMLElement) => {
  if (el.getAttribute(LOCKED_ATTR) !== "true") {
    el.setAttribute(ORIG_OVERFLOW_ATTR, el.style.overflow || "");
    el.setAttribute(ORIG_OVERFLOW_X_ATTR, el.style.overflowX || "");
    el.setAttribute(ORIG_OVERFLOW_Y_ATTR, el.style.overflowY || "");
    el.setAttribute(LOCKED_ATTR, "true");
  }
  el.classList.add(SCROLL_LOCK_CLASS);
  el.style.setProperty("overflow", "hidden", "important");
  el.style.setProperty("overflow-x", "hidden", "important");
  el.style.setProperty("overflow-y", "hidden", "important");
};

const unlockScrollElement = (el: HTMLElement) => {
  el.classList.remove(SCROLL_LOCK_CLASS);
  if (el.getAttribute(LOCKED_ATTR) !== "true") return;

  const orig = el.getAttribute(ORIG_OVERFLOW_ATTR) || "";
  const origX = el.getAttribute(ORIG_OVERFLOW_X_ATTR) || "";
  const origY = el.getAttribute(ORIG_OVERFLOW_Y_ATTR) || "";

  if (orig) {
    el.style.setProperty("overflow", orig);
  } else {
    el.style.removeProperty("overflow");
  }
  if (origX) {
    el.style.setProperty("overflow-x", origX);
  } else {
    el.style.removeProperty("overflow-x");
  }
  if (origY) {
    el.style.setProperty("overflow-y", origY);
  } else {
    el.style.removeProperty("overflow-y");
  }

  el.removeAttribute(LOCKED_ATTR);
  el.removeAttribute(ORIG_OVERFLOW_ATTR);
  el.removeAttribute(ORIG_OVERFLOW_X_ATTR);
  el.removeAttribute(ORIG_OVERFLOW_Y_ATTR);
};

const getScrollableElements = (
  modalEl: HTMLElement,
  descendantModals: HTMLElement[]
): HTMLElement[] => {
  const candidates = [
    modalEl,
    ...Array.from(
      modalEl.querySelectorAll(
        '.overflow-y-auto, .overflow-auto, .overflow-y-scroll, .overflow-scroll, .overflow-x-auto, .overflow-x-scroll, .custom-scrollbar, [style*="overflow"], [data-msm-locked="true"]'
      )
    ),
  ] as HTMLElement[];

  return candidates.filter((el) => {
    if (
      descendantModals.some(
        (childModal) => childModal === el || childModal.contains(el)
      )
    ) {
      return false;
    }
    if (el.getAttribute(LOCKED_ATTR) === "true") {
      return true;
    }
    try {
      const style = window.getComputedStyle(el);
      return isScrollableStyle(style);
    } catch {
      return false;
    }
  });
};

const isModal = (el: HTMLElement): boolean => {
  if (!el.classList.contains("fixed") && !el.classList.contains("absolute")) {
    return false;
  }
  if (
    el.classList.contains("hidden") ||
    el.classList.contains("pointer-events-none") ||
    el.classList.contains("opacity-0") ||
    el.getAttribute("aria-hidden") === "true"
  ) {
    return false;
  }

  try {
    const style = window.getComputedStyle(el);
    if (style.position !== "fixed" && style.position !== "absolute") {
      return false;
    }
    if (
      style.display === "none" ||
      style.visibility === "hidden" ||
      style.pointerEvents === "none"
    ) {
      return false;
    }

    // Do NOT ignore modals starting a CSS keyframe entry animation (e.g. animate-fade-in starts at opacity: 0)
    const hasActiveAnimation =
      Boolean(style.animationName) && style.animationName !== "none";
    if (
      (el.style.opacity === "0" || style.opacity === "0") &&
      !hasActiveAnimation
    ) {
      return false;
    }

    const zIndex = parseInt(style.zIndex, 10);
    if (isNaN(zIndex)) return false;

    const isDialogRole =
      el.getAttribute("role") === "dialog" ||
      el.getAttribute("aria-modal") === "true";

    const width = el.offsetWidth;
    const height = el.offsetHeight;
    if (width <= 0 || height <= 0) return false;

    if (isDialogRole) {
      return zIndex >= 40 && width >= 160 && height >= 120;
    }

    if (style.position === "fixed") {
      return (
        zIndex >= 50 &&
        width >= window.innerWidth * 0.3 &&
        height >= window.innerHeight * 0.3
      );
    }

    // Full-area absolute sub-overlays inside modals (e.g. OrderForm z-40 overlays, InventoryModal z-50 subviews)
    if (el.classList.contains("inset-0")) {
      return zIndex >= 40 && width >= 240 && height >= 240;
    }

    return (
      zIndex >= 50 &&
      width >= window.innerWidth * 0.3 &&
      height >= window.innerHeight * 0.3
    );
  } catch {
    return false;
  }
};

export const updateModalScrollbars = () => {
  const candidates = Array.from(
    document.querySelectorAll(".fixed, .absolute")
  ) as HTMLElement[];

  const modalsWithZ: { el: HTMLElement; zIndex: number }[] = [];

  candidates.forEach((el) => {
    if (isModal(el)) {
      try {
        const style = window.getComputedStyle(el);
        const zIndex = parseInt(style.zIndex, 10) || 0;
        modalsWithZ.push({ el, zIndex });
      } catch {
        // ignore
      }
    }
  });

  // Sort from lowest/parent to highest/topmost:
  // If one modal contains another in DOM, the nested child always stacks above its ancestor.
  modalsWithZ.sort((a, b) => {
    if (a.el !== b.el) {
      if (a.el.contains(b.el)) return -1;
      if (b.el.contains(a.el)) return 1;
    }
    if (a.zIndex !== b.zIndex) {
      return a.zIndex - b.zIndex;
    }
    return a.el.compareDocumentPosition(b.el) & Node.DOCUMENT_POSITION_FOLLOWING
      ? -1
      : 1;
  });

  const modals = modalsWithZ.map((m) => m.el);

  // 1. Lock or restore root document scrollbars
  if (modals.length > 0) {
    lockScrollElement(document.documentElement);
    lockScrollElement(document.body);
  } else {
    unlockScrollElement(document.documentElement);
    unlockScrollElement(document.body);
    // Clean up any stale locked elements if all modals closed
    document
      .querySelectorAll(`[${LOCKED_ATTR}="true"]`)
      .forEach((node) => unlockScrollElement(node as HTMLElement));
    return;
  }

  // 2. Manage nested modals: only the topmost modal keeps its scrollbars
  const topModal = modals[modals.length - 1];
  modals.forEach((modal, index) => {
    const isTopModal = index === modals.length - 1;
    const descendantModals = modals.filter(
      (other) => other !== modal && modal.contains(other)
    );
    const scrollableElements = getScrollableElements(modal, descendantModals);

    if (isTopModal) {
      scrollableElements.forEach((el) => unlockScrollElement(el));
    } else {
      scrollableElements.forEach((el) => {
        if (!topModal.contains(el)) {
          lockScrollElement(el);
        }
      });
    }
  });
};

// Initialize MutationObserver and animation/resize listeners to enforce single active scrollbar
export const initModalScrollManager = () => {
  if (typeof window === "undefined" || typeof document === "undefined") return;

  let rAFId: number | null = null;
  let observer: MutationObserver | null = null;

  const observerConfig: MutationObserverInit = {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ["class", "style", "aria-hidden"],
  };

  const runUpdate = () => {
    if (observer) observer.disconnect();
    try {
      updateModalScrollbars();
    } catch (err) {
      console.error("Error in modal scroll manager update:", err);
    } finally {
      if (observer && document.body) {
        observer.observe(document.body, observerConfig);
      }
    }
  };

  const scheduleUpdate = () => {
    if (rAFId !== null) cancelAnimationFrame(rAFId);
    rAFId = requestAnimationFrame(() => {
      rAFId = null;
      runUpdate();
    });
  };

  observer = new MutationObserver(scheduleUpdate);

  if (document.body) {
    observer.observe(document.body, observerConfig);
  }

  document.addEventListener("animationstart", scheduleUpdate, true);
  document.addEventListener("animationend", scheduleUpdate, true);
  document.addEventListener("transitionend", scheduleUpdate, true);
  window.addEventListener("resize", scheduleUpdate);

  runUpdate();

  return () => {
    observer?.disconnect();
    document.removeEventListener("animationstart", scheduleUpdate, true);
    document.removeEventListener("animationend", scheduleUpdate, true);
    document.removeEventListener("transitionend", scheduleUpdate, true);
    window.removeEventListener("resize", scheduleUpdate);
    if (rAFId !== null) cancelAnimationFrame(rAFId);
  };
};
