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
  const candidates = document.querySelectorAll(".fixed, .absolute");
  if (candidates.length === 0) return;

  // Phase 1: Batch ALL DOM reads first (prevents read-after-write layout thrashing)
  const styleCache = new Map<HTMLElement, CSSStyleDeclaration>();
  const modalsWithZ: { el: HTMLElement; zIndex: number }[] = [];

  for (let i = 0; i < candidates.length; i++) {
    const el = candidates[i] as HTMLElement;
    if (
      el.classList.contains("hidden") ||
      el.classList.contains("pointer-events-none") ||
      el.classList.contains("opacity-0") ||
      el.getAttribute("aria-hidden") === "true"
    ) {
      continue;
    }

    // Fast skip for tiny icons/badges/tooltips before calling getComputedStyle
    const width = el.offsetWidth;
    const height = el.offsetHeight;
    if (width < 120 || height < 100) continue;

    try {
      const style = window.getComputedStyle(el);
      styleCache.set(el, style);
      if (style.position !== "fixed" && style.position !== "absolute") continue;
      if (
        style.display === "none" ||
        style.visibility === "hidden" ||
        style.pointerEvents === "none"
      ) {
        continue;
      }

      const hasActiveAnimation =
        Boolean(style.animationName) && style.animationName !== "none";
      if (
        (el.style.opacity === "0" || style.opacity === "0") &&
        !hasActiveAnimation
      ) {
        continue;
      }

      const zIndex = parseInt(style.zIndex, 10);
      if (Number.isNaN(zIndex)) continue;

      const isDialogRole =
        el.getAttribute("role") === "dialog" ||
        el.getAttribute("aria-modal") === "true";

      let matched = false;
      if (isDialogRole) {
        matched = zIndex >= 40 && width >= 160 && height >= 120;
      } else if (style.position === "fixed") {
        matched =
          zIndex >= 50 &&
          width >= window.innerWidth * 0.3 &&
          height >= window.innerHeight * 0.3;
      } else if (el.classList.contains("inset-0")) {
        matched = zIndex >= 40 && width >= 240 && height >= 240;
      } else {
        matched =
          zIndex >= 50 &&
          width >= window.innerWidth * 0.3 &&
          height >= window.innerHeight * 0.3;
      }

      if (matched) {
        modalsWithZ.push({ el, zIndex });
      }
    } catch {
      // ignore
    }
  }

  // Phase 2: Sort stack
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

  // Skip writes completely when no modals are open and root isn't locked
  if (modals.length === 0) {
    if (
      document.documentElement.getAttribute(LOCKED_ATTR) === "true" ||
      document.body.getAttribute(LOCKED_ATTR) === "true"
    ) {
      unlockScrollElement(document.documentElement);
      unlockScrollElement(document.body);
      document
        .querySelectorAll(`[${LOCKED_ATTR}="true"]`)
        .forEach((node) => unlockScrollElement(node as HTMLElement));
    }
    return;
  }

  // Phase 3: Compute desired lock/unlock sets before writing
  const toUnlock: HTMLElement[] = [];
  const toLock: HTMLElement[] = [];
  const topModal = modals[modals.length - 1];

  for (let index = 0; index < modals.length; index++) {
    const modal = modals[index];
    const isTopModal = index === modals.length - 1;
    const descendantModals = modals.filter(
      (other) => other !== modal && modal.contains(other)
    );
    const scrollableElements = getScrollableElements(modal, descendantModals);

    if (isTopModal) {
      for (const el of scrollableElements) {
        if (el.getAttribute(LOCKED_ATTR) === "true") {
          toUnlock.push(el);
        }
      }
    } else {
      for (const el of scrollableElements) {
        if (!topModal.contains(el) && el.getAttribute(LOCKED_ATTR) !== "true") {
          toLock.push(el);
        }
      }
    }
  }

  // Apply batched writes
  if (document.documentElement.getAttribute(LOCKED_ATTR) !== "true") {
    lockScrollElement(document.documentElement);
  }
  if (document.body.getAttribute(LOCKED_ATTR) !== "true") {
    lockScrollElement(document.body);
  }
  for (const el of toUnlock) unlockScrollElement(el);
  for (const el of toLock) lockScrollElement(el);
  styleCache.clear();
};

const isPotentiallyModalNode = (node: Node | null): boolean => {
  if (!node || node.nodeType !== Node.ELEMENT_NODE) return false;
  const el = node as HTMLElement;
  if (
    el.classList?.contains("fixed") ||
    el.classList?.contains("absolute") ||
    el.getAttribute?.("role") === "dialog" ||
    el.getAttribute?.("aria-modal") === "true" ||
    el.getAttribute?.(LOCKED_ATTR) === "true"
  ) {
    return true;
  }
  // Check if added subtree contains a potential modal
  if (typeof el.querySelector === "function") {
    return Boolean(el.querySelector('.fixed, [role="dialog"], [aria-modal="true"]'));
  }
  return false;
};

// Initialize MutationObserver and animation/resize listeners to enforce single active scrollbar
export const initModalScrollManager = () => {
  if (typeof window === "undefined" || typeof document === "undefined") return;

  let rAFId: number | null = null;
  let throttleTimer: ReturnType<typeof setTimeout> | null = null;
  let observer: MutationObserver | null = null;

  const observerConfig: MutationObserverInit = {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ["class", "aria-hidden"],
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
    if (throttleTimer !== null || rAFId !== null) return;
    throttleTimer = setTimeout(() => {
      throttleTimer = null;
      rAFId = requestAnimationFrame(() => {
        rAFId = null;
        runUpdate();
      });
    }, 60);
  };

  const onMutation = (mutations: MutationRecord[]) => {
    for (let i = 0; i < mutations.length; i++) {
      const m = mutations[i];
      if (m.type === "childList") {
        for (let j = 0; j < m.addedNodes.length; j++) {
          if (isPotentiallyModalNode(m.addedNodes[j])) {
            scheduleUpdate();
            return;
          }
        }
        for (let j = 0; j < m.removedNodes.length; j++) {
          if (isPotentiallyModalNode(m.removedNodes[j])) {
            scheduleUpdate();
            return;
          }
        }
      } else if (m.type === "attributes" && isPotentiallyModalNode(m.target)) {
        scheduleUpdate();
        return;
      }
    }
  };

  const onModalAnimation = (event: Event) => {
    const target = event.target as HTMLElement | null;
    if (!target || target.nodeType !== Node.ELEMENT_NODE) return;
    if (
      target.classList?.contains("fixed") ||
      target.getAttribute?.("role") === "dialog" ||
      target.getAttribute?.("aria-modal") === "true"
    ) {
      scheduleUpdate();
    }
  };

  observer = new MutationObserver(onMutation);

  if (document.body) {
    observer.observe(document.body, observerConfig);
  }

  document.addEventListener("animationstart", onModalAnimation, true);
  document.addEventListener("animationend", onModalAnimation, true);
  window.addEventListener("resize", scheduleUpdate, { passive: true });

  runUpdate();

  return () => {
    observer?.disconnect();
    document.removeEventListener("animationstart", onModalAnimation, true);
    document.removeEventListener("animationend", onModalAnimation, true);
    window.removeEventListener("resize", scheduleUpdate);
    if (throttleTimer !== null) clearTimeout(throttleTimer);
    if (rAFId !== null) cancelAnimationFrame(rAFId);
  };
};
