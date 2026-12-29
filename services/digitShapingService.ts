export type DigitFormatStyle = "western" | "eastern";

const EASTERN_DIGITS = ["٠", "١", "٢", "٣", "٤", "٥", "٦", "٧", "٨", "٩"];
const DIGIT_STYLE_STORAGE_KEY = "andrew_digit_style";
const SETTINGS_STORAGE_KEY = "andrew_tailor_settings";

const ANY_DIGIT_REGEX = /[0-9\u0660-\u0669\u06F0-\u06F9]/;
const NEEDS_WESTERN_REGEX = /[\u0660-\u0669\u06F0-\u06F9]/;
const NEEDS_EASTERN_REGEX = /[0-9\u06F0-\u06F9]/;
const WESTERN_DIGIT_REGEX = /[0-9]/g;
const EASTERN_OR_PERSIAN_DIGIT_REGEX = /[\u0660-\u0669\u06F0-\u06F9]/g;

/**
 * Matches substrings whose digits must stay untouched to avoid breaking
 * URLs, emails, UUIDs, API tokens, CSS hex colors, commit hashes, repo slugs,
 * or filenames with extensions.
 */
const PROTECTED_SEGMENT_REGEX = new RegExp(
  [
    String.raw`(?:https?|ftp|file|data|blob|rawbt|intent):\/\/[^\s<>"']+`,
    String.raw`(?:mailto|tel|data):[^\s<>"']+`,
    String.raw`\bwww\.[^\s<>"']+`,
    String.raw`[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}`,
    String.raw`\b[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}\b`,
    String.raw`\b(?:ghp|gho|ghu|ghs|ghr|github_pat|sk|pk|AIza|ya29)[A-Za-z0-9_.-]{8,}\b`,
    String.raw`#[0-9a-fA-F]{3,8}\b`,
    String.raw`\b(?=[0-9a-fA-F]*[a-fA-F])[0-9a-fA-F]{12,}\b`,
    String.raw`\b[A-Za-z0-9_-]*[A-Za-z][A-Za-z0-9_-]*\/[A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.-]+)*\b`,
    String.raw`\b[A-Za-z0-9_.-]+\.(?:json|apk|aab|exe|dmg|zip|tar|gz|png|jpe?g|webp|gif|svg|pdf|csv|xlsx?|docx?|html?|css|tsx?|jsx?|java|kt|swift|xml|gradle|keystore|jks|prn)\b`,
  ].join("|"),
  "gi"
);

const EXCLUDED_TAG_NAMES = new Set([
  "SCRIPT",
  "STYLE",
  "NOSCRIPT",
  "TEMPLATE",
  "TEXTAREA",
  "INPUT",
  "SELECT",
  "OPTION",
  "OPTGROUP",
  "CODE",
  "PRE",
  "KBD",
  "SAMP",
  "SVG",
  "MATH",
  "CANVAS",
  "IFRAME",
  "OBJECT",
  "EMBED",
]);

const EXCLUDED_ANCESTOR_SELECTOR = [
  "script",
  "style",
  "noscript",
  "template",
  "textarea",
  "input",
  "select",
  "option",
  "optgroup",
  "code",
  "pre",
  "kbd",
  "samp",
  "svg",
  "math",
  "canvas",
  "[contenteditable='true']",
  "[contenteditable='']",
  "[data-no-digit-shape]",
  "[data-digits='raw']",
  "[data-digits='western']",
  ".no-digit-shape",
  ".code-text",
].join(",");

const convertRawDigits = (text: string, style: DigitFormatStyle): string => {
  if (style === "eastern") {
    return text.replace(ANY_DIGIT_REGEX, (ch) => {
      const code = ch.charCodeAt(0);
      if (code >= 48 && code <= 57) return EASTERN_DIGITS[code - 48];
      if (code >= 0x06f0 && code <= 0x06f9) return EASTERN_DIGITS[code - 0x06f0];
      return ch;
    });
  }
  return text.replace(EASTERN_OR_PERSIAN_DIGIT_REGEX, (ch) => {
    const code = ch.charCodeAt(0);
    if (code >= 0x0660 && code <= 0x0669) return String(code - 0x0660);
    if (code >= 0x06f0 && code <= 0x06f9) return String(code - 0x06f0);
    return ch;
  });
};

/**
 * Pure converter that transforms digits in a single string into Western (0-9)
 * or Eastern Arabic-Indic (٠-٩) while preserving URLs, emails, colors, tokens,
 * UUIDs, repo slugs, and filenames.
 */
export function shapeDigitsText(
  value: string | number | null | undefined,
  style: DigitFormatStyle = "western"
): string {
  if (value === null || value === undefined) return "";
  const text = String(value);
  if (!text || !ANY_DIGIT_REGEX.test(text)) return text;

  const target: DigitFormatStyle = style === "eastern" ? "eastern" : "western";
  // Fast path when there are no protected tokens anywhere in the string
  if (
    !text.includes("://") &&
    !text.includes("@") &&
    !text.includes("#") &&
    !text.includes("/") &&
    !text.includes(".") &&
    !text.includes("-") &&
    !text.includes("mailto:") &&
    !text.includes("tel:") &&
    !text.includes("data:") &&
    !text.includes("www.")
  ) {
    return convertRawDigits(text, target);
  }

  let result = "";
  let lastIndex = 0;
  PROTECTED_SEGMENT_REGEX.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = PROTECTED_SEGMENT_REGEX.exec(text)) !== null) {
    if (match.index > lastIndex) {
      result += convertRawDigits(text.slice(lastIndex, match.index), target);
    }
    result += match[0];
    lastIndex = match.index + match[0].length;
  }
  if (lastIndex < text.length) {
    result += convertRawDigits(text.slice(lastIndex), target);
  }
  return result;
}

/**
 * Simple unconditional numeric digit converter (matching types.ts formatDigits).
 */
export function convertPlainDigits(
  value: string | number | null | undefined,
  style: DigitFormatStyle = "western"
): string {
  if (value === null || value === undefined) return "";
  const text = String(value);
  if (!text) return "";
  if (style === "eastern") {
    return text
      .replace(WESTERN_DIGIT_REGEX, (d) => EASTERN_DIGITS[+d])
      .replace(/[\u06F0-\u06F9]/g, (ch) => EASTERN_DIGITS[ch.charCodeAt(0) - 0x06f0]);
  }
  return convertRawDigits(text, "western");
}

let activeDigitStyle: DigitFormatStyle = "western";
let globalObserver: MutationObserver | null = null;
let observedRoot: Node | null = null;

/**
 * Persists the digit style preference for fast lookup by non-React print/export services.
 */
export function syncStoredDigitStyle(style?: DigitFormatStyle): void {
  const normalized: DigitFormatStyle = style === "eastern" ? "eastern" : "western";
  activeDigitStyle = normalized;
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(DIGIT_STYLE_STORAGE_KEY, normalized);
    }
  } catch {}
  try {
    if (typeof document !== "undefined" && document.documentElement) {
      document.documentElement.dataset.digitStyle = normalized;
    }
  } catch {}
}

/**
 * Reads the currently active digit shaping style across all environments (React, Print, OTA, Electron, Mobile).
 */
export function getActiveDigitStyle(explicit?: DigitFormatStyle): DigitFormatStyle {
  if (explicit === "eastern" || explicit === "western") return explicit;
  try {
    if (typeof document !== "undefined" && document.documentElement?.dataset?.digitStyle) {
      const ds = document.documentElement.dataset.digitStyle;
      if (ds === "eastern" || ds === "western") return ds;
    }
  } catch {}
  try {
    if (typeof localStorage !== "undefined") {
      const cached = localStorage.getItem(DIGIT_STYLE_STORAGE_KEY);
      if (cached === "eastern" || cached === "western") return cached;
      const rawSettings = localStorage.getItem(SETTINGS_STORAGE_KEY);
      if (rawSettings) {
        const parsed = JSON.parse(rawSettings);
        if (parsed?.numberFormatStyle === "eastern" || parsed?.numberFormatStyle === "western") {
          return parsed.numberFormatStyle;
        }
      }
    }
  } catch {}
  return activeDigitStyle;
}

const isNodeExcluded = (node: Node | null): boolean => {
  if (!node) return true;
  const el =
    node.nodeType === Node.ELEMENT_NODE
      ? (node as Element)
      : node.parentElement;
  if (!el) return true;
  if (EXCLUDED_TAG_NAMES.has(el.tagName)) return true;
  if ((el as HTMLElement).isContentEditable) return true;
  try {
    if (typeof el.closest === "function" && el.closest(EXCLUDED_ANCESTOR_SELECTOR)) {
      return true;
    }
  } catch {}
  return false;
};

const needsShaping = (text: string | null | undefined, style: DigitFormatStyle): boolean => {
  if (!text) return false;
  return style === "eastern"
    ? NEEDS_EASTERN_REGEX.test(text)
    : NEEDS_WESTERN_REGEX.test(text);
};

const shapeSingleTextNode = (textNode: Text, style: DigitFormatStyle): void => {
  const raw = textNode.nodeValue;
  if (!needsShaping(raw, style)) return;
  if (isNodeExcluded(textNode.parentElement)) return;
  const shaped = shapeDigitsText(raw, style);
  if (shaped !== raw) {
    textNode.nodeValue = shaped;
  }
};

const shapeSubtree = (root: Node, style: DigitFormatStyle): void => {
  if (!root) return;
  if (root.nodeType === Node.TEXT_NODE) {
    shapeSingleTextNode(root as Text, style);
    return;
  }
  if (root.nodeType !== Node.ELEMENT_NODE && root.nodeType !== Node.DOCUMENT_NODE) {
    return;
  }
  if (root.nodeType === Node.ELEMENT_NODE && isNodeExcluded(root)) {
    return;
  }

  const doc =
    root.nodeType === Node.DOCUMENT_NODE
      ? (root as Document)
      : root.ownerDocument || (typeof document !== "undefined" ? document : null);
  if (!doc || typeof doc.createTreeWalker !== "function") return;

  const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      if (!needsShaping(node.nodeValue, style)) {
        return NodeFilter.FILTER_REJECT;
      }
      if (isNodeExcluded(node.parentElement)) {
        return NodeFilter.FILTER_REJECT;
      }
      return NodeFilter.FILTER_ACCEPT;
    },
  });

  const nodesToUpdate: Text[] = [];
  let current = walker.nextNode();
  while (current) {
    nodesToUpdate.push(current as Text);
    current = walker.nextNode();
  }
  for (let i = 0; i < nodesToUpdate.length; i++) {
    const tNode = nodesToUpdate[i];
    const raw = tNode.nodeValue;
    if (!raw) continue;
    const shaped = shapeDigitsText(raw, style);
    if (shaped !== raw) {
      tNode.nodeValue = shaped;
    }
  }
};

/**
 * Applies digit shaping across all visible text nodes inside any DOM Document
 * (main app window, print preview iframe, html2canvas clone, or DOMParser document).
 */
export function applyDigitShapingToDocument(
  doc: Document | null | undefined,
  style?: DigitFormatStyle
): void {
  if (!doc) return;
  try {
    const effective = getActiveDigitStyle(style);
    if (doc.documentElement) {
      doc.documentElement.dataset.digitStyle = effective;
    }
    const root = doc.body || doc.documentElement;
    if (root) {
      shapeSubtree(root, effective);
    }
  } catch (err) {
    console.warn("applyDigitShapingToDocument warning:", err);
  }
}

/**
 * Transforms an HTML document or fragment string so all visible numbers match the active
 * digit shaping style before printing, sharing, PDF export, or thermal image rasterization.
 */
export function applyDigitShapingToHtml(
  rawHtml: string,
  style?: DigitFormatStyle
): string {
  if (!rawHtml || !ANY_DIGIT_REGEX.test(rawHtml)) return rawHtml;
  const effective = getActiveDigitStyle(style);
  if (typeof DOMParser === "undefined") {
    return rawHtml;
  }

  try {
    const isFullDocument = /<\s*(?:!doctype|html|head|body)\b/i.test(rawHtml);
    const parser = new DOMParser();
    const parsed = parser.parseFromString(
      isFullDocument ? rawHtml : `<!DOCTYPE html><html><body>${rawHtml}</body></html>`,
      "text/html"
    );
    applyDigitShapingToDocument(parsed, effective);
    if (isFullDocument) {
      return `<!DOCTYPE html>${parsed.documentElement.outerHTML}`;
    }
    return parsed.body?.innerHTML ?? rawHtml;
  } catch (err) {
    console.warn("applyDigitShapingToHtml warning:", err);
    return rawHtml;
  }
}

/**
 * Sets the active global digit style on the app document, updates all existing visible
 * text nodes immediately, and maintains a lightweight MutationObserver so every React
 * modal, portal, list, card, toast, and dynamic update honors the setting in real time.
 */
export function applyGlobalDigitStyle(style?: DigitFormatStyle): void {
  const effective: DigitFormatStyle = style === "eastern" ? "eastern" : "western";
  syncStoredDigitStyle(effective);

  if (typeof document === "undefined" || !document.body) return;

  applyDigitShapingToDocument(document, effective);

  if (typeof MutationObserver === "undefined") return;

  if (globalObserver && observedRoot === document.body) {
    return;
  }

  if (globalObserver) {
    globalObserver.disconnect();
  }

  globalObserver = new MutationObserver((mutations) => {
    const currentStyle = activeDigitStyle;
    if (!globalObserver || !observedRoot) return;
    globalObserver.disconnect();
    try {
      for (let i = 0; i < mutations.length; i++) {
        const m = mutations[i];
        if (m.type === "characterData") {
          if (m.target.nodeType === Node.TEXT_NODE) {
            shapeSingleTextNode(m.target as Text, currentStyle);
          }
        } else if (m.type === "childList" && m.addedNodes.length > 0) {
          for (let j = 0; j < m.addedNodes.length; j++) {
            shapeSubtree(m.addedNodes[j], currentStyle);
          }
        }
      }
    } finally {
      if (globalObserver && observedRoot) {
        globalObserver.observe(observedRoot, {
          childList: true,
          subtree: true,
          characterData: true,
        });
      }
    }
  });

  observedRoot = document.body;
  globalObserver.observe(document.body, {
    childList: true,
    subtree: true,
    characterData: true,
  });
}
