import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Award,
  Brush,
  Check,
  Crop,
  Eraser,
  Eye,
  ImagePlus,
  Layers,
  Loader2,
  Move,
  Palette,
  Pin,
  QrCode,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Undo2,
  Users,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import {
  AppSettings,
  GalleryStudioOptions,
} from "../../types";
import { playClick } from "../../services/audioService";
import { hapticImpactLight, hapticSelectionChanged } from "../../services/hapticsService";
import {
  DEFAULT_BARCODE_QR_URL,
  DEFAULT_GALLERY_BACKDROP_FALLBACK,
  DEFAULT_GALLERY_BACKDROP_PRIMARY,
  DEFAULT_GALLERY_STUDIO_OPTIONS,
  StudioPreparedSubject,
  WhatsAppRecipientEntry,
  composeStudioImage,
  computeSubjectPlacement,
  prepareStudioSubject,
  renderCornerOverlayDataUrls,
  renderStudioBackdropDataUrl,
} from "../../services/galleryStudioService";
import {
  GalleryBackdropPreference,
  SavedGalleryBackdrop,
} from "../../services/galleryBackdropService";
import {
  AiCutoutProgressInfo,
  resetAiCutoutCooldown,
} from "../../services/aiCutoutService";
import {
  ASPECT_RATIO_OPTIONS,
  BACKDROP_GRAPHIC_COLOR_PRESETS,
  BACKDROP_THEMES,
  BG_ENGINES,
  BG_REMOVAL_MODES,
  EDITABLE_CATEGORIES,
  GALLERY_LOGO_COLOR_PRESETS,
  PRESET_LABELS,
  RIM_COLOR_OPTIONS,
  getBackdropPreviewBgHex,
} from "./galleryConstants";
import { ScrollSafeRange } from "./ScrollSafeRange";

export interface ComposerState {
  isOpen: boolean;
  editingId: string | null;
  editingSubImageId?: string | null;
  targetGroupId?: string | null;
  title: string;
  category: string;
  notes: string;
  customerName: string;
  customerPhone: string;
  originalImage: string;
  processedImage: string;
  options: GalleryStudioOptions;
  isProcessing: boolean;
  showOriginalCompare: boolean;
  eyedropperActive: boolean;
}

type ComposerEditorTool =
  | "move"
  | "erase_brush"
  | "erase_rect"
  | "restore_brush"
  | "eyedropper";

type InspectorTab = "info" | "adjust" | "backdrop";

interface GalleryStudioComposerProps {
  state: ComposerState;
  setState: React.Dispatch<React.SetStateAction<ComposerState>>;
  settings: AppSettings;
  databaseRecipients: WhatsAppRecipientEntry[];
  existingModels?: Array<{ id: string; title: string; count: number; category?: string }>;
  savedBackdrops: SavedGalleryBackdrop[];
  defaultBackdropPref: GalleryBackdropPreference | null;
  onTriggerUploadBackdrop: () => void;
  onPinAsDefaultBackdrop: (pref?: GalleryBackdropPreference) => void;
  onResetDefaultBackdrop: () => void;
  onDeleteBackdrop: (id: string) => void;
  onSaveFinal: (finalProcessedDataUrl: string) => Promise<void>;
  onToast: (text: string, tone?: "success" | "info" | "error") => void;
}

const DARK_THEMES = new Set(["emerald_velvet", "royal_navy", "charcoal"]);
const SUBJECT_SCALE_MIN = 30;
const SUBJECT_SCALE_MAX = 220;

const isHexDark = (hex?: string): boolean => {
  if (!hex) return false;
  const clean = hex.replace("#", "");
  if (clean.length !== 6) return false;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255 < 0.45;
};

export const GalleryStudioComposer: React.FC<GalleryStudioComposerProps> = ({
  state,
  setState,
  settings,
  databaseRecipients,
  existingModels,
  savedBackdrops,
  defaultBackdropPref,
  onTriggerUploadBackdrop,
  onPinAsDefaultBackdrop,
  onResetDefaultBackdrop,
  onDeleteBackdrop,
  onSaveFinal,
  onToast,
}) => {
  const [editorTool, setEditorTool] = useState<ComposerEditorTool>("move");
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>("adjust");
  const [brushSizePct, setBrushSizePct] = useState<number>(5);
  const [custSearch, setCustSearch] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [aiProgress, setAiProgress] = useState<AiCutoutProgressInfo | null>(null);
  const [retrySeq, setRetrySeq] = useState(0);
  const pendingRetryRef = useRef(false);

  const [subjectState, setSubjectState] = useState<StudioPreparedSubject | null>(null);
  const [backdropPreview, setBackdropPreview] = useState<{
    dataUrl: string;
    outW: number;
    outH: number;
  } | null>(null);
  const [cornerOverlays, setCornerOverlays] = useState<{
    barcodeDataUrl: string | null;
    logoDataUrl: string | null;
  }>({ barcodeDataUrl: null, logoDataUrl: null });

  const previewHostRef = useRef<HTMLDivElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const [previewHostSize, setPreviewHostSize] = useState<{ w: number; h: number }>({
    w: 360,
    h: 420,
  });

  const [activeBrushPoints, setActiveBrushPoints] = useState<Array<{ x: number; y: number }>>([]);
  const [activeRectBox, setActiveRectBox] = useState<{
    start: { x: number; y: number };
    end: { x: number; y: number };
  } | null>(null);

  const stageGestureRef = useRef<{
    active: boolean;
    tool: ComposerEditorTool;
    pointerId: number | null;
    startClientX: number;
    startClientY: number;
    startOffsetX: number;
    startOffsetY: number;
    stageW: number;
    stageH: number;
    brushPoints: Array<{ x: number; y: number }>;
    rectStart: { x: number; y: number } | null;
    rectEnd: { x: number; y: number } | null;
  }>({
    active: false,
    tool: "move",
    pointerId: null,
    startClientX: 0,
    startClientY: 0,
    startOffsetX: 0,
    startOffsetY: 0,
    stageW: 1,
    stageH: 1,
    brushPoints: [],
    rectStart: null,
    rectEnd: null,
  });

  const pinchGestureRef = useRef<{
    active: boolean;
    initialDist: number;
    initialMidX: number;
    initialMidY: number;
    startScale: number;
    startOffsetX: number;
    startOffsetY: number;
    stageW: number;
    stageH: number;
  }>({
    active: false,
    initialDist: 1,
    initialMidX: 0,
    initialMidY: 0,
    startScale: 100,
    startOffsetX: 0,
    startOffsetY: 0,
    stageW: 1,
    stageH: 1,
  });
  const pinchCooldownUntilRef = useRef<number>(0);
  const [isPinchZooming, setIsPinchZooming] = useState(false);

  // Reset transient editor UI when Composer opens
  useEffect(() => {
    if (state.isOpen) {
      setEditorTool("move");
      setCustSearch("");
      setActiveBrushPoints([]);
      setActiveRectBox(null);
      setSubjectState(null);
      setBackdropPreview(null);
      pinchGestureRef.current.active = false;
      setIsPinchZooming(false);
    }
  }, [state.isOpen, state.editingId, state.originalImage]);

  // Measure preview host cleanly
  useEffect(() => {
    if (!state.isOpen) return;
    const host = previewHostRef.current;
    if (!host) return;

    const measure = () => {
      const r = host.getBoundingClientRect();
      if (r.width > 20 && r.height > 20) {
        setPreviewHostSize({ w: r.width, h: r.height });
      }
    };
    measure();

    if (typeof ResizeObserver !== "undefined") {
      const ro = new ResizeObserver(() => measure());
      ro.observe(host);
      return () => ro.disconnect();
    }
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [state.isOpen]);

  // Prevent browser/WebView page zoom during two-finger pinch inside the studio stage
  useEffect(() => {
    if (!state.isOpen) return;
    const host = previewHostRef.current;
    if (!host) return;

    const handleNativeTouchMove = (ev: TouchEvent) => {
      if (ev.touches.length >= 2 && ev.cancelable) {
        ev.preventDefault();
      }
    };
    const handleNativeGesture = (ev: Event) => {
      if (ev.cancelable) ev.preventDefault();
    };

    host.addEventListener("touchmove", handleNativeTouchMove, { passive: false });
    host.addEventListener("gesturestart", handleNativeGesture as EventListener, { passive: false });
    host.addEventListener("gesturechange", handleNativeGesture as EventListener, { passive: false });
    return () => {
      host.removeEventListener("touchmove", handleNativeTouchMove);
      host.removeEventListener("gesturestart", handleNativeGesture as EventListener);
      host.removeEventListener("gesturechange", handleNativeGesture as EventListener);
    };
  }, [state.isOpen]);

  // Desktop keyboard zoom shortcuts (+ / - / 0) when not typing inside inputs
  useEffect(() => {
    if (!state.isOpen) return;
    const onKeyDown = (ev: KeyboardEvent) => {
      const target = ev.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (
        tag === "input" ||
        tag === "textarea" ||
        tag === "select" ||
        target?.isContentEditable
      ) {
        return;
      }
      if (state.showOriginalCompare || editorTool === "eyedropper") return;

      if (ev.key === "+" || ev.key === "=" || ev.code === "NumpadAdd") {
        ev.preventDefault();
        setState((prev) => ({
          ...prev,
          options: {
            ...prev.options,
            subjectScale: Math.min(SUBJECT_SCALE_MAX, (prev.options.subjectScale ?? 100) + 10),
          },
        }));
      } else if (ev.key === "-" || ev.key === "_" || ev.code === "NumpadSubtract") {
        ev.preventDefault();
        setState((prev) => ({
          ...prev,
          options: {
            ...prev.options,
            subjectScale: Math.max(SUBJECT_SCALE_MIN, (prev.options.subjectScale ?? 100) - 10),
          },
        }));
      } else if (ev.key === "0" && (ev.ctrlKey || ev.metaKey)) {
        ev.preventDefault();
        setState((prev) => ({
          ...prev,
          options: { ...prev.options, subjectScale: 100 },
        }));
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [state.isOpen, state.showOriginalCompare, editorTool, setState]);

  // Layer 2: Prepare cutout subject whenever segmentation/color/erase/restore options change
  const cutoutTokenRef = useRef(0);
  const lastAiProgressAtRef = useRef(0);
  const cutoutOptionsKey = useMemo(() => {
    const o = state.options;
    return JSON.stringify({
      rb: o.removeBackground,
      bs: o.bgSensitivity,
      bm: o.bgRemovalMode || "smart",
      be: o.bgEngine || "ai_fast",
      ih: Boolean(o.removeInteriorHoles),
      et: o.edgeTrim ?? 0,
      ef: o.edgeFeather ?? 1,
      df: o.defringeStrength ?? 86,
      sp: o.subjectPop ?? 60,
      rl: o.subjectRimLight ?? 0,
      rc: o.subjectRimColor || "studio_white",
      cm: Boolean(o.showCutoutMask),
      pr: o.preset || "auto",
      br: o.brightness,
      ct: o.contrast,
      sa: o.saturation,
      sh: o.sharpness,
      wm: o.warmth ?? 0,
      eb: o.extraBgColors || [],
      pp: o.protectPoints || [],
      ep: o.erasePaths || [],
      rp: o.restorePaths || [],
      ar: o.aspectRatio || "auto",
      rt: retrySeq,
    });
  }, [state.options, retrySeq]);

  useEffect(() => {
    if (!state.isOpen || !state.originalImage) return;
    const token = ++cutoutTokenRef.current;
    const bypassCooldown = pendingRetryRef.current;
    pendingRetryRef.current = false;
    lastAiProgressAtRef.current = Date.now();
    setState((prev) => ({ ...prev, isProcessing: true }));

    const timer = setTimeout(() => {
      prepareStudioSubject(
        state.originalImage,
        state.options,
        (info) => {
          if (cutoutTokenRef.current !== token) return;
          lastAiProgressAtRef.current = Date.now();
          setAiProgress(info);
        },
        bypassCooldown
      )
        .then((prepared) => {
          if (cutoutTokenRef.current !== token) return;
          setSubjectState(prepared);
          setAiProgress(null);
          setState((prev) => ({ ...prev, isProcessing: false }));
        })
        .catch((err) => {
          console.warn("[Gallery Studio] Subject prep error:", err);
          if (cutoutTokenRef.current !== token) return;
          setAiProgress(null);
          setState((prev) => ({ ...prev, isProcessing: false }));
        });
    }, 55);

    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.isOpen, state.originalImage, cutoutOptionsKey]);

  // Safety watchdog timer: stays alive while AI model download/inference is actively reporting progress
  useEffect(() => {
    if (!state.isOpen || !state.isProcessing) return;
    const isAi =
      state.options.removeBackground &&
      (state.options.bgEngine || "ai_fast") !== "local_instant";
    const poll = setInterval(() => {
      const idleMs = Date.now() - lastAiProgressAtRef.current;
      if (idleMs > (isAi ? 45_000 : 12_000)) {
        setAiProgress(null);
        setState((prev) => (prev.isProcessing ? { ...prev, isProcessing: false } : prev));
      }
    }, 2000);
    return () => clearInterval(poll);
  }, [state.isOpen, state.isProcessing, state.options.removeBackground, state.options.bgEngine, setState]);

  // Layer 1: Backdrop Preview
  const backdropTokenRef = useRef(0);
  useEffect(() => {
    if (!state.isOpen) return;
    const token = ++backdropTokenRef.current;
    const origW = subjectState?.origW || 1080;
    const origH = subjectState?.origH || 1350;

    renderStudioBackdropDataUrl(state.options, origW, origH)
      .then((res) => {
        if (backdropTokenRef.current !== token) return;
        setBackdropPreview(res);
      })
      .catch(() => {});
  }, [
    state.isOpen,
    state.options.backdropTheme,
    state.options.customBackdropColor,
    state.options.backdropGraphicColor,
    state.options.backdropOpacity,
    state.options.vignette,
    state.options.customBackdropImage,
    state.options.aspectRatio,
    subjectState?.origW,
    subjectState?.origH,
  ]);

  // Layer 3: Corner Overlays
  const overlayTokenRef = useRef(0);
  useEffect(() => {
    if (!state.isOpen) return;
    const token = ++overlayTokenRef.current;
    renderCornerOverlayDataUrls(state.options, settings)
      .then((res) => {
        if (overlayTokenRef.current !== token) return;
        setCornerOverlays(res);
      })
      .catch(() => {});
  }, [
    state.isOpen,
    state.options.showBarcode,
    state.options.barcodeFormat,
    state.options.showLogo,
    state.options.logoColor,
    settings,
  ]);

  const activeSavedBackdrop = useMemo(() => {
    const cur = state.options.customBackdropImage;
    if (!cur) return null;
    return savedBackdrops.find((b) => b.dataUrl === cur) || null;
  }, [state.options.customBackdropImage, savedBackdrops]);

  const stageOutW = backdropPreview?.outW || subjectState?.outW || 1080;
  const stageOutH = backdropPreview?.outH || subjectState?.outH || 1350;

  const stageBoxFit = useMemo(() => {
    const scale = Math.min(
      Math.max(120, previewHostSize.w - 8) / stageOutW,
      Math.max(120, previewHostSize.h - 8) / stageOutH
    );
    return {
      width: Math.max(120, Math.floor(stageOutW * scale)),
      height: Math.max(120, Math.floor(stageOutH * scale)),
    };
  }, [previewHostSize.w, previewHostSize.h, stageOutW, stageOutH]);

  const livePlacement = useMemo(() => {
    if (!subjectState) return null;
    return computeSubjectPlacement(
      stageOutW,
      stageOutH,
      subjectState.cutoutW,
      subjectState.cutoutH,
      state.options
    );
  }, [subjectState, stageOutW, stageOutH, state.options]);

  if (!state.isOpen) return null;

  const currentBarcodePreview =
    settings?.customBarcodeQrLink?.trim() ||
    settings?.receiptQrLink?.trim() ||
    DEFAULT_BARCODE_QR_URL;

  const isBackdropDark = state.options.customBackdropColor
    ? isHexDark(state.options.customBackdropColor)
    : DARK_THEMES.has(state.options.backdropTheme || "ivory");

  const handlePreviewTapEyedropper = (
    e: React.PointerEvent<HTMLImageElement> | React.MouseEvent<HTMLImageElement>
  ) => {
    if (
      (!state.eyedropperActive && editorTool !== "eyedropper") ||
      !state.originalImage
    ) {
      return;
    }
    const imgEl = e.currentTarget;
    const rect = imgEl.getBoundingClientRect();
    const rx = (e.clientX - rect.left) / Math.max(1, rect.width);
    const ry = (e.clientY - rect.top) / Math.max(1, rect.height);

    const probe = new Image();
    probe.onload = () => {
      const c = document.createElement("canvas");
      c.width = probe.naturalWidth;
      c.height = probe.naturalHeight;
      const cx = c.getContext("2d");
      if (!cx) return;
      cx.drawImage(probe, 0, 0);
      const px = Math.min(c.width - 1, Math.max(0, Math.round(rx * c.width)));
      const py = Math.min(c.height - 1, Math.max(0, Math.round(ry * c.height)));
      const d = cx.getImageData(px, py, 1, 1).data;
      const rgb: [number, number, number] = [d[0], d[1], d[2]];
      const hex =
        "#" + rgb.map((v) => v.toString(16).padStart(2, "0")).join("");
      hapticSelectionChanged();
      setEditorTool("move");
      setState((prev) => {
        const existing = prev.options.extraBgColors || [];
        const already = existing.some(
          (c2) =>
            Math.abs(c2[0] - rgb[0]) < 8 &&
            Math.abs(c2[1] - rgb[1]) < 8 &&
            Math.abs(c2[2] - rgb[2]) < 8
        );
        return {
          ...prev,
          eyedropperActive: false,
          showOriginalCompare: false,
          options: {
            ...prev.options,
            removeBackground: true,
            extraBgColors: already ? existing : [...existing, rgb].slice(-6),
          },
        };
      });
      onToast(`تم التقاط درجة لون الخلفية (${hex}) وإزالتها.`, "info");
    };
    probe.src = state.originalImage;
  };

  const handleStagePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    if (state.showOriginalCompare || editorTool === "eyedropper") return;
    if (pinchGestureRef.current.active || Date.now() < pinchCooldownUntilRef.current) return;
    if (e.pointerType === "touch" && !e.isPrimary) return;
    const stageEl = stageRef.current;
    if (!stageEl || !subjectState || !livePlacement) return;

    const rect = stageEl.getBoundingClientRect();
    if (rect.width < 10 || rect.height < 10) return;

    try {
      stageEl.setPointerCapture(e.pointerId);
    } catch {}

    const sx = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    const sy = Math.min(1, Math.max(0, (e.clientY - rect.top) / rect.height));

    stageGestureRef.current = {
      active: true,
      tool: editorTool,
      pointerId: e.pointerId,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startOffsetX: state.options.subjectOffsetX ?? 0,
      startOffsetY: state.options.subjectOffsetY ?? 0,
      stageW: rect.width,
      stageH: rect.height,
      brushPoints:
        editorTool === "erase_brush" || editorTool === "restore_brush"
          ? [{ x: sx, y: sy }]
          : [],
      rectStart: editorTool === "erase_rect" ? { x: sx, y: sy } : null,
      rectEnd: editorTool === "erase_rect" ? { x: sx, y: sy } : null,
    };

    if (editorTool === "erase_brush" || editorTool === "restore_brush") {
      setActiveBrushPoints([{ x: sx, y: sy }]);
      setActiveRectBox(null);
    } else if (editorTool === "erase_rect") {
      setActiveRectBox({ start: { x: sx, y: sy }, end: { x: sx, y: sy } });
      setActiveBrushPoints([]);
    }
  };

  const handleStagePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (pinchGestureRef.current.active) return;
    const g = stageGestureRef.current;
    if (!g.active) return;

    if (g.tool === "move") {
      const dxPct = ((e.clientX - g.startClientX) / Math.max(1, g.stageW)) * 100;
      const dyPct = ((e.clientY - g.startClientY) / Math.max(1, g.stageH)) * 100;
      const nextX = Math.max(-50, Math.min(50, +(g.startOffsetX + dxPct).toFixed(2)));
      const nextY = Math.max(-50, Math.min(50, +(g.startOffsetY + dyPct).toFixed(2)));
      setState((prev) => ({
        ...prev,
        options: {
          ...prev.options,
          subjectOffsetX: nextX,
          subjectOffsetY: nextY,
        },
      }));
      return;
    }

    const stageEl = stageRef.current;
    if (!stageEl) return;
    const rect = stageEl.getBoundingClientRect();
    const sx = Math.min(1, Math.max(0, (e.clientX - rect.left) / Math.max(1, rect.width)));
    const sy = Math.min(1, Math.max(0, (e.clientY - rect.top) / Math.max(1, rect.height)));

    if (g.tool === "erase_brush" || g.tool === "restore_brush") {
      const last = g.brushPoints[g.brushPoints.length - 1];
      if (!last || Math.hypot(sx - last.x, sy - last.y) >= 0.004) {
        const nextPts = [...g.brushPoints, { x: sx, y: sy }];
        g.brushPoints = nextPts;
        setActiveBrushPoints(nextPts);
      }
    } else if (g.tool === "erase_rect" && g.rectStart) {
      g.rectEnd = { x: sx, y: sy };
      setActiveRectBox({ start: g.rectStart, end: g.rectEnd });
    }
  };

  const commitOrCancelStageGesture = (e: React.PointerEvent<HTMLDivElement>) => {
    const g = stageGestureRef.current;
    if (!g.active) return;
    g.active = false;

    const stageEl = stageRef.current;
    if (stageEl && g.pointerId !== null) {
      try {
        if (stageEl.hasPointerCapture(g.pointerId)) {
          stageEl.releasePointerCapture(g.pointerId);
        }
      } catch {}
    }

    if (g.tool === "erase_brush" && livePlacement && g.brushPoints.length > 0) {
      const cutoutPts = g.brushPoints.map((pt) => ({
        x: (pt.x * stageOutW - livePlacement.subX) / Math.max(1, livePlacement.subDrawW),
        y: (pt.y * stageOutH - livePlacement.subY) / Math.max(1, livePlacement.subDrawH),
      }));
      const touchesSubject = cutoutPts.some(
        (pt) => pt.x >= -0.15 && pt.x <= 1.15 && pt.y >= -0.15 && pt.y <= 1.15
      );
      if (touchesSubject) {
        const stageBrushPx = (brushSizePct / 100) * Math.min(stageOutW, stageOutH);
        const radius =
          stageBrushPx /
          Math.max(1, Math.min(livePlacement.subDrawW, livePlacement.subDrawH));
        hapticImpactLight();
        setState((prev) => ({
          ...prev,
          options: {
            ...prev.options,
            erasePaths: [
              ...(prev.options.erasePaths || []),
              { points: cutoutPts, radius, shape: "stroke" },
            ],
          },
        }));
      }
      setActiveBrushPoints([]);
    } else if (
      g.tool === "restore_brush" &&
      livePlacement &&
      subjectState &&
      g.brushPoints.length > 0
    ) {
      // Map stage -> cutout -> full original normalized coordinates
      const crop = subjectState.cropNorm || { x: 0, y: 0, w: 1, h: 1 };
      const origPts = g.brushPoints.map((pt) => {
        const cx = (pt.x * stageOutW - livePlacement.subX) / Math.max(1, livePlacement.subDrawW);
        const cy = (pt.y * stageOutH - livePlacement.subY) / Math.max(1, livePlacement.subDrawH);
        return {
          x: crop.x + cx * crop.w,
          y: crop.y + cy * crop.h,
        };
      });
      const stageBrushPx = (brushSizePct / 100) * Math.min(stageOutW, stageOutH);
      const radius =
        (stageBrushPx /
          Math.max(1, Math.min(livePlacement.subDrawW, livePlacement.subDrawH))) *
        Math.min(crop.w, crop.h);
      hapticImpactLight();
      setState((prev) => ({
        ...prev,
        options: {
          ...prev.options,
          restorePaths: [
            ...(prev.options.restorePaths || []),
            { points: origPts, radius: Math.max(0.01, radius), shape: "stroke" },
          ],
        },
      }));
      setActiveBrushPoints([]);
    } else if (
      g.tool === "erase_rect" &&
      livePlacement &&
      g.rectStart &&
      g.rectEnd
    ) {
      const movedEnough =
        Math.abs(g.rectEnd.x - g.rectStart.x) >= 0.015 &&
        Math.abs(g.rectEnd.y - g.rectStart.y) >= 0.015;
      if (movedEnough) {
        const c0 = {
          x: (g.rectStart.x * stageOutW - livePlacement.subX) / Math.max(1, livePlacement.subDrawW),
          y: (g.rectStart.y * stageOutH - livePlacement.subY) / Math.max(1, livePlacement.subDrawH),
        };
        const c1 = {
          x: (g.rectEnd.x * stageOutW - livePlacement.subX) / Math.max(1, livePlacement.subDrawW),
          y: (g.rectEnd.y * stageOutH - livePlacement.subY) / Math.max(1, livePlacement.subDrawH),
        };
        const minX = Math.min(c0.x, c1.x);
        const maxX = Math.max(c0.x, c1.x);
        const minY = Math.min(c0.y, c1.y);
        const maxY = Math.max(c0.y, c1.y);
        const overlapsSubject = maxX > 0 && minX < 1 && maxY > 0 && minY < 1;
        if (overlapsSubject) {
          hapticImpactLight();
          setState((prev) => ({
            ...prev,
            options: {
              ...prev.options,
              erasePaths: [
                ...(prev.options.erasePaths || []),
                { points: [c0, c1], radius: 0.02, shape: "rect" },
              ],
            },
          }));
        }
      }
      setActiveRectBox(null);
    }
  };

  const handleStageTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (state.showOriginalCompare || editorTool === "eyedropper") return;
    if (e.touches.length < 2) return;
    const stageEl = stageRef.current;
    if (!stageEl || !subjectState || !livePlacement) return;

    // Cancel any single-finger drag or stray brush stroke immediately when two fingers touch down
    const g = stageGestureRef.current;
    if (g.active) {
      g.active = false;
      if (g.pointerId !== null) {
        try {
          if (stageEl.hasPointerCapture(g.pointerId)) {
            stageEl.releasePointerCapture(g.pointerId);
          }
        } catch {}
      }
    }
    setActiveBrushPoints([]);
    setActiveRectBox(null);

    const t0 = e.touches[0];
    const t1 = e.touches[1];
    const rect = stageEl.getBoundingClientRect();
    const dist = Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY);
    const midX = (t0.clientX + t1.clientX) / 2;
    const midY = (t0.clientY + t1.clientY) / 2;

    pinchGestureRef.current = {
      active: true,
      initialDist: Math.max(12, dist),
      initialMidX: midX,
      initialMidY: midY,
      startScale: state.options.subjectScale ?? 100,
      startOffsetX: state.options.subjectOffsetX ?? 0,
      startOffsetY: state.options.subjectOffsetY ?? 0,
      stageW: Math.max(1, rect.width),
      stageH: Math.max(1, rect.height),
    };
    setIsPinchZooming(true);
    hapticSelectionChanged();
  };

  const handleStageTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    const p = pinchGestureRef.current;
    if (!p.active || e.touches.length < 2) return;
    const t0 = e.touches[0];
    const t1 = e.touches[1];
    const dist = Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY);
    const midX = (t0.clientX + t1.clientX) / 2;
    const midY = (t0.clientY + t1.clientY) / 2;

    const ratio = dist / Math.max(12, p.initialDist);
    const nextScale = Math.max(
      SUBJECT_SCALE_MIN,
      Math.min(SUBJECT_SCALE_MAX, Math.round(p.startScale * ratio))
    );
    const dxPct = ((midX - p.initialMidX) / Math.max(1, p.stageW)) * 100;
    const dyPct = ((midY - p.initialMidY) / Math.max(1, p.stageH)) * 100;
    const nextX = Math.max(-50, Math.min(50, +(p.startOffsetX + dxPct).toFixed(2)));
    const nextY = Math.max(-50, Math.min(50, +(p.startOffsetY + dyPct).toFixed(2)));

    setState((prev) => ({
      ...prev,
      options: {
        ...prev.options,
        subjectScale: nextScale,
        subjectOffsetX: nextX,
        subjectOffsetY: nextY,
      },
    }));
  };

  const handleStageTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    if (!pinchGestureRef.current.active) return;
    if (e.touches.length >= 2) return;
    pinchGestureRef.current.active = false;
    pinchCooldownUntilRef.current = Date.now() + 180;
    stageGestureRef.current.active = false;
    setIsPinchZooming(false);
  };

  const handleStageWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (editorTool !== "move" || state.showOriginalCompare) return;
    const step = e.deltaY < 0 ? 5 : -5;
    setState((prev) => ({
      ...prev,
      options: {
        ...prev.options,
        subjectScale: Math.max(
          SUBJECT_SCALE_MIN,
          Math.min(SUBJECT_SCALE_MAX, (prev.options.subjectScale ?? 100) + step)
        ),
      },
    }));
  };

  const adjustSubjectScale = (deltaPct: number) => {
    playClick();
    hapticSelectionChanged();
    setState((prev) => ({
      ...prev,
      options: {
        ...prev.options,
        subjectScale: Math.max(
          SUBJECT_SCALE_MIN,
          Math.min(SUBJECT_SCALE_MAX, Math.round((prev.options.subjectScale ?? 100) + deltaPct))
        ),
      },
    }));
  };

  const resetSubjectScale = () => {
    playClick();
    hapticSelectionChanged();
    setState((prev) => ({
      ...prev,
      options: {
        ...prev.options,
        subjectScale: 100,
      },
    }));
  };

  const nudgeSubjectPosition = (dxPct: number, dyPct: number) => {
    hapticSelectionChanged();
    setState((prev) => ({
      ...prev,
      options: {
        ...prev.options,
        subjectOffsetX: Math.max(
          -50,
          Math.min(50, Math.round((prev.options.subjectOffsetX ?? 0) + dxPct))
        ),
        subjectOffsetY: Math.max(
          -50,
          Math.min(50, Math.round((prev.options.subjectOffsetY ?? 0) + dyPct))
        ),
      },
    }));
  };

  const handleSaveClick = async () => {
    if (isSaving) return;
    playClick();
    setIsSaving(true);
    try {
      let finalProcessed = state.processedImage || state.originalImage;
      try {
        const res = await composeStudioImage(
          state.originalImage,
          state.options,
          settings
        );
        if (res?.processedDataUrl) {
          finalProcessed = res.processedDataUrl;
        }
      } catch (err) {
        console.warn("[Gallery Studio] Final compose fallback:", err);
      }
      await onSaveFinal(finalProcessed);
    } finally {
      setIsSaving(false);
    }
  };

  const isRestoreStroke = editorTool === "restore_brush";
  const strokeColor = isRestoreStroke
    ? "rgba(16, 185, 129, 0.65)"
    : "rgba(244, 63, 94, 0.72)";

  return (
    <div
      className="fixed inset-0 z-[140] bg-slate-950/85 backdrop-blur-md flex items-center justify-center md:p-4 animate-fade-in"
      onClick={(e) => e.stopPropagation()}
    >
      <div className="bg-white dark:bg-slate-900 w-full h-full md:max-w-5xl md:h-[92vh] md:rounded-3xl border border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col overflow-hidden">
        {/* Composer Header */}
        <div className="px-4 md:px-6 pt-[calc(0.9rem+env(safe-area-inset-top))] md:pt-4 pb-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <Sparkles className="w-5 h-5 text-amber-500 shrink-0" />
            <div className="min-w-0">
              <h3 className="font-black text-base md:text-lg text-slate-900 dark:text-white truncate">
                استوديو تحسين وتجهيز الصورة
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                عزل الخلفية · تحسين الألوان · الخلفية المرفقة · الباركود والشعار الذهبي
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setState((p) => ({ ...p, isOpen: false }))}
            aria-label="إغلاق الاستوديو"
            className="min-w-[44px] min-h-[44px] rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center justify-center shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Composer Split Body */}
        <div className="flex-1 overflow-hidden flex flex-col lg:flex-row">
          {/* Left / Top Interactive Live 3-Layer Studio Stage Preview */}
          <div className="lg:w-[52%] shrink-0 lg:shrink bg-slate-100 dark:bg-slate-950 p-3 md:p-4 flex flex-col items-center justify-between relative border-b lg:border-b-0 lg:border-e border-slate-200 dark:border-slate-800 gap-2.5">
            <div
              ref={previewHostRef}
              className="relative w-full h-[32vh] sm:h-[36vh] lg:h-[58vh] flex items-center justify-center overflow-hidden"
            >
              {state.showOriginalCompare ||
              state.eyedropperActive ||
              editorTool === "eyedropper" ? (
                <div className="relative h-full w-full flex items-center justify-center">
                  <img
                    src={state.originalImage}
                    alt="معاينة الأصل"
                    draggable={false}
                    onClick={handlePreviewTapEyedropper}
                    className={`max-h-full max-w-full w-auto object-contain rounded-2xl shadow-lg border border-slate-200 dark:border-slate-800 select-none ${
                      state.eyedropperActive || editorTool === "eyedropper"
                        ? "cursor-crosshair"
                        : ""
                    }`}
                  />
                </div>
              ) : subjectState && backdropPreview && livePlacement ? (
                <div
                  ref={stageRef}
                  dir="ltr"
                  onPointerDown={handleStagePointerDown}
                  onPointerMove={handleStagePointerMove}
                  onPointerUp={commitOrCancelStageGesture}
                  onPointerCancel={commitOrCancelStageGesture}
                  onTouchStart={handleStageTouchStart}
                  onTouchMove={handleStageTouchMove}
                  onTouchEnd={handleStageTouchEnd}
                  onTouchCancel={handleStageTouchEnd}
                  onWheel={handleStageWheel}
                  style={{
                    width: stageBoxFit.width,
                    height: stageBoxFit.height,
                  }}
                  className={`relative overflow-hidden rounded-2xl shadow-xl border border-slate-300/70 dark:border-slate-700/80 touch-none select-none bg-slate-200 dark:bg-slate-900 ${
                    editorTool === "move"
                      ? "cursor-grab active:cursor-grabbing"
                      : "cursor-crosshair"
                  }`}
                >
                  {/* Layer 1: Backdrop */}
                  <img
                    src={backdropPreview.dataUrl}
                    alt=""
                    draggable={false}
                    className="absolute inset-0 w-full h-full object-fill pointer-events-none select-none"
                  />

                  {/* Layer 2: Cutout Subject */}
                  <img
                    src={subjectState.cutoutDataUrl}
                    alt="الموديل المعزول"
                    draggable={false}
                    className="absolute pointer-events-none select-none"
                    style={{
                      left: `${(livePlacement.subX / stageOutW) * 100}%`,
                      top: `${(livePlacement.subY / stageOutH) * 100}%`,
                      width: `${(livePlacement.subDrawW / stageOutW) * 100}%`,
                      height: `${(livePlacement.subDrawH / stageOutH) * 100}%`,
                      filter:
                        state.options.removeBackground &&
                        (state.options.dropShadow ?? 44) > 2
                          ? `drop-shadow(0px 8px 16px rgba(10, 14, 24, ${Math.min(
                              0.5,
                              ((state.options.dropShadow ?? 44) / 100) * 0.48
                            ).toFixed(3)}))`
                          : undefined,
                    }}
                  />

                  {/* Layer 3: Stationary Corner Brand Overlays */}
                  {state.options.showBarcode && cornerOverlays.barcodeDataUrl && (
                    <div
                      className="absolute bg-white/95 shadow-md pointer-events-none select-none"
                      style={{
                        left: "4.5%",
                        bottom: "4.5%",
                        width:
                          state.options.barcodeFormat === "code128"
                            ? "24%"
                            : "15.5%",
                        padding: "1.2%",
                        borderRadius: "6px",
                      }}
                    >
                      <img
                        src={cornerOverlays.barcodeDataUrl}
                        alt=""
                        draggable={false}
                        className="w-full h-auto block"
                      />
                    </div>
                  )}

                  {(state.options.showLogo || state.options.showShopName) && (
                    <div
                      className="absolute flex flex-col items-end gap-1 pointer-events-none select-none"
                      style={{
                        right: "4.5%",
                        bottom: "4.5%",
                        maxWidth: "35%",
                      }}
                    >
                      {state.options.showShopName && settings?.appName?.trim() && (
                        <span
                          className={`font-bold leading-none drop-shadow-sm truncate max-w-full ${
                            isBackdropDark ? "text-amber-300" : "text-slate-900"
                          }`}
                          style={{
                            fontSize: `${Math.max(10, Math.round(stageBoxFit.width * 0.025))}px`,
                          }}
                        >
                          {settings.appName.trim()}
                        </span>
                      )}
                      {state.options.showLogo && cornerOverlays.logoDataUrl && (
                        <img
                          src={cornerOverlays.logoDataUrl}
                          alt=""
                          draggable={false}
                          className="object-contain"
                          style={{
                            maxWidth: `${Math.round(stageBoxFit.width * 0.17)}px`,
                            maxHeight: `${Math.round(stageBoxFit.height * 0.12)}px`,
                          }}
                        />
                      )}
                    </div>
                  )}

                  {/* Layer 4: Live SVG Stroke / Selection Box Overlay */}
                  {(activeBrushPoints.length > 0 || activeRectBox) && (
                    <svg
                      viewBox={`0 0 ${stageOutW} ${stageOutH}`}
                      className="absolute inset-0 w-full h-full pointer-events-none"
                    >
                      {activeBrushPoints.length === 1 && (
                        <circle
                          cx={activeBrushPoints[0].x * stageOutW}
                          cy={activeBrushPoints[0].y * stageOutH}
                          r={((brushSizePct / 100) * Math.min(stageOutW, stageOutH)) / 2}
                          fill={strokeColor}
                          stroke="#ffffff"
                          strokeWidth={Math.max(2, stageOutW * 0.003)}
                        />
                      )}
                      {activeBrushPoints.length > 1 && (
                        <polyline
                          points={activeBrushPoints
                            .map((pt) => `${pt.x * stageOutW},${pt.y * stageOutH}`)
                            .join(" ")}
                          fill="none"
                          stroke={strokeColor}
                          strokeWidth={(brushSizePct / 100) * Math.min(stageOutW, stageOutH)}
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                      )}
                      {activeRectBox && (
                        <rect
                          x={
                            Math.min(activeRectBox.start.x, activeRectBox.end.x) *
                            stageOutW
                          }
                          y={
                            Math.min(activeRectBox.start.y, activeRectBox.end.y) *
                            stageOutH
                          }
                          width={
                            Math.abs(activeRectBox.end.x - activeRectBox.start.x) *
                            stageOutW
                          }
                          height={
                            Math.abs(activeRectBox.end.y - activeRectBox.start.y) *
                            stageOutH
                          }
                          fill="rgba(244, 63, 94, 0.25)"
                          stroke="#f43f5e"
                          strokeWidth={Math.max(3, stageOutW * 0.004)}
                          strokeDasharray={`${stageOutW * 0.014} ${stageOutW * 0.009}`}
                        />
                      )}
                    </svg>
                  )}
                </div>
              ) : (
                <div className="relative h-full w-full flex items-center justify-center">
                  <img
                    src={state.processedImage || state.originalImage}
                    alt="معاينة الاستوديو"
                    draggable={false}
                    className="max-h-full max-w-full w-auto object-contain rounded-2xl shadow-lg border border-slate-200 dark:border-slate-800"
                  />
                </div>
              )}

              {!state.showOriginalCompare &&
                editorTool !== "eyedropper" &&
                subjectState &&
                livePlacement && (
                  <div
                    dir="ltr"
                    onPointerDown={(e) => e.stopPropagation()}
                    className={`absolute top-2 left-2 z-10 flex items-center gap-1 rounded-xl px-1.5 py-1 shadow-lg border backdrop-blur-md transition ${
                      isPinchZooming
                        ? "bg-amber-500 text-slate-950 border-amber-300"
                        : "bg-slate-900/80 text-white border-white/15"
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => adjustSubjectScale(-10)}
                      disabled={(state.options.subjectScale ?? 100) <= SUBJECT_SCALE_MIN}
                      title="تصغير الصورة (-)"
                      aria-label="تصغير الصورة"
                      className="w-8 h-8 rounded-lg hover:bg-white/15 disabled:opacity-35 flex items-center justify-center transition"
                    >
                      <ZoomOut className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={resetSubjectScale}
                      title="إعادة الحجم إلى 100%"
                      className="px-1.5 h-8 rounded-lg hover:bg-white/15 text-[11px] font-black tabular-nums min-w-[44px] flex items-center justify-center transition"
                    >
                      {state.options.subjectScale ?? 100}%
                    </button>
                    <button
                      type="button"
                      onClick={() => adjustSubjectScale(10)}
                      disabled={(state.options.subjectScale ?? 100) >= SUBJECT_SCALE_MAX}
                      title="تكبير الصورة (+)"
                      aria-label="تكبير الصورة"
                      className="w-8 h-8 rounded-lg hover:bg-white/15 disabled:opacity-35 flex items-center justify-center transition"
                    >
                      <ZoomIn className="w-4 h-4" />
                    </button>
                  </div>
                )}

              {state.isProcessing && (
                <div className="pointer-events-none absolute top-2 right-2 left-2 sm:left-auto max-w-[92%] sm:max-w-[300px] rounded-xl bg-slate-900/90 text-white px-3 py-2 text-[11px] font-bold shadow-lg space-y-1.5 backdrop-blur-sm border border-white/10">
                  <div className="flex items-center gap-1.5">
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-400 shrink-0" />
                    <span className="truncate">
                      {aiProgress?.labelAr || "جاري التجهيز..."}
                    </span>
                  </div>
                  {aiProgress && aiProgress.percent > 0 && aiProgress.phase !== "fallback" && (
                    <div className="w-full h-1.5 rounded-full bg-white/15 overflow-hidden">
                      <div
                        className="h-full bg-amber-400 transition-all duration-200"
                        style={{ width: `${Math.min(100, Math.max(4, aiProgress.percent))}%` }}
                      />
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Stage Interactive Toolbar */}
            <div className="w-full space-y-2">
              <div className="flex flex-wrap items-center justify-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    playClick();
                    setEditorTool("move");
                    setState((p) => ({
                      ...p,
                      eyedropperActive: false,
                      showOriginalCompare: false,
                    }));
                  }}
                  className={`min-h-[38px] px-2.5 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 border transition whitespace-nowrap ${
                    editorTool === "move" && !state.showOriginalCompare
                      ? "bg-amber-500 text-slate-950 border-amber-500 shadow-sm"
                      : "bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700"
                  }`}
                >
                  <Move className="w-3.5 h-3.5" />
                  <span>تحريك</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    playClick();
                    setEditorTool("erase_brush");
                    setState((p) => ({
                      ...p,
                      eyedropperActive: false,
                      showOriginalCompare: false,
                    }));
                  }}
                  className={`min-h-[38px] px-2.5 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 border transition whitespace-nowrap ${
                    editorTool === "erase_brush" && !state.showOriginalCompare
                      ? "bg-rose-500 text-white border-rose-500 shadow-sm"
                      : "bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700"
                  }`}
                >
                  <Eraser className="w-3.5 h-3.5" />
                  <span>مسح</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    playClick();
                    setEditorTool("restore_brush");
                    setState((p) => ({
                      ...p,
                      eyedropperActive: false,
                      showOriginalCompare: false,
                    }));
                  }}
                  className={`min-h-[38px] px-2.5 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 border transition whitespace-nowrap ${
                    editorTool === "restore_brush" && !state.showOriginalCompare
                      ? "bg-emerald-500 text-white border-emerald-500 shadow-sm"
                      : "bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700"
                  }`}
                >
                  <Brush className="w-3.5 h-3.5" />
                  <span>استعادة</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    playClick();
                    setEditorTool("erase_rect");
                    setState((p) => ({
                      ...p,
                      eyedropperActive: false,
                      showOriginalCompare: false,
                    }));
                  }}
                  className={`min-h-[38px] px-2.5 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 border transition whitespace-nowrap ${
                    editorTool === "erase_rect" && !state.showOriginalCompare
                      ? "bg-rose-500 text-white border-rose-500 shadow-sm"
                      : "bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700"
                  }`}
                >
                  <Crop className="w-3.5 h-3.5" />
                  <span>تحديد للحذف</span>
                </button>

                {state.options.removeBackground && (
                  <button
                    type="button"
                    onClick={() => {
                      playClick();
                      const activating = editorTool !== "eyedropper";
                      setEditorTool(activating ? "eyedropper" : "move");
                      setState((p) => ({
                        ...p,
                        eyedropperActive: activating,
                        showOriginalCompare: false,
                      }));
                    }}
                    className={`min-h-[38px] px-2.5 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 border transition whitespace-nowrap ${
                      editorTool === "eyedropper" || state.eyedropperActive
                        ? "bg-sky-500 text-white border-sky-500"
                        : "bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700"
                    }`}
                  >
                    <PipetteIcon />
                    <span>التقاط لون</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() =>
                    setState((p) => ({
                      ...p,
                      showOriginalCompare: !p.showOriginalCompare,
                      eyedropperActive: false,
                    }))
                  }
                  className={`min-h-[38px] px-2.5 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 border transition whitespace-nowrap ${
                    state.showOriginalCompare
                      ? "bg-amber-500 text-slate-950 border-amber-500"
                      : "bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700"
                  }`}
                >
                  <Eye className="w-3.5 h-3.5" />
                  <span>{state.showOriginalCompare ? "النتيجة" : "الأصل"}</span>
                </button>
              </div>

              {/* Contextual Tool Controls */}
              {!state.showOriginalCompare && editorTool === "move" && (
                <div className="p-2 rounded-xl bg-white/90 dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800 space-y-1.5 text-[11px]">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => nudgeSubjectPosition(0, -3)}
                        title="تحريك لأعلى"
                        className="w-9 h-9 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-amber-500/20 flex items-center justify-center text-slate-700 dark:text-slate-200"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => nudgeSubjectPosition(0, 3)}
                        title="تحريك لأسفل"
                        className="w-9 h-9 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-amber-500/20 flex items-center justify-center text-slate-700 dark:text-slate-200"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => nudgeSubjectPosition(3, 0)}
                        title="تحريك لليمين"
                        className="w-9 h-9 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-amber-500/20 flex items-center justify-center text-slate-700 dark:text-slate-200"
                      >
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => nudgeSubjectPosition(-3, 0)}
                        title="تحريك لليسار"
                        className="w-9 h-9 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-amber-500/20 flex items-center justify-center text-slate-700 dark:text-slate-200"
                      >
                        <ArrowLeft className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          hapticSelectionChanged();
                          setState((p) => ({
                            ...p,
                            options: {
                              ...p.options,
                              subjectOffsetX: 0,
                              subjectOffsetY: 0,
                              subjectScale: 100,
                            },
                          }));
                        }}
                        className="h-9 px-2.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-amber-500/20 text-slate-700 dark:text-slate-200 font-bold"
                      >
                        توسيط
                      </button>
                    </div>

                    <div className="flex items-center gap-1.5 flex-1 min-w-[180px]">
                      <button
                        type="button"
                        onClick={() => adjustSubjectScale(-10)}
                        disabled={(state.options.subjectScale ?? 100) <= SUBJECT_SCALE_MIN}
                        title="تصغير الصورة (-10%)"
                        aria-label="تصغير الصورة"
                        className="w-9 h-9 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-amber-500/20 disabled:opacity-40 flex items-center justify-center text-slate-700 dark:text-slate-200 shrink-0 transition"
                      >
                        <ZoomOut className="w-3.5 h-3.5" />
                      </button>
                      <ScrollSafeRange
                        min={SUBJECT_SCALE_MIN}
                        max={SUBJECT_SCALE_MAX}
                        value={state.options.subjectScale ?? 100}
                        ariaLabel="حجم الصورة"
                        onChange={(val) =>
                          setState((p) => ({
                            ...p,
                            options: {
                              ...p.options,
                              subjectScale: val,
                            },
                          }))
                        }
                        className="flex-1"
                      />
                      <button
                        type="button"
                        onClick={() => adjustSubjectScale(10)}
                        disabled={(state.options.subjectScale ?? 100) >= SUBJECT_SCALE_MAX}
                        title="تكبير الصورة (+10%)"
                        aria-label="تكبير الصورة"
                        className="w-9 h-9 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-amber-500/20 disabled:opacity-40 flex items-center justify-center text-slate-700 dark:text-slate-200 shrink-0 transition"
                      >
                        <ZoomIn className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={resetSubjectScale}
                        title="إعادة الحجم إلى 100%"
                        className="h-9 px-2 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-amber-500/20 font-bold text-slate-700 dark:text-slate-200 shrink-0 tabular-nums"
                      >
                        {state.options.subjectScale ?? 100}%
                      </button>
                    </div>
                  </div>
                  <p className="text-[10px] text-slate-500 dark:text-slate-400 text-center">
                    اسحب للتحريك في جميع الاتجاهات · كبّر وصغّر بالإصبعين على الهاتف أو بالأزرار وعجلة الماوس على الكمبيوتر
                  </p>
                </div>
              )}

              {!state.showOriginalCompare &&
                (editorTool === "erase_brush" ||
                  editorTool === "erase_rect" ||
                  editorTool === "restore_brush") && (
                  <div className="p-2 rounded-xl bg-white/90 dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                    {editorTool === "erase_brush" || editorTool === "restore_brush" ? (
                      <div className="flex items-center gap-2 flex-1 min-w-[150px]">
                        <span
                          className={`font-bold shrink-0 ${
                            editorTool === "restore_brush"
                              ? "text-emerald-600 dark:text-emerald-400"
                              : "text-rose-600 dark:text-rose-400"
                          }`}
                        >
                          {editorTool === "restore_brush"
                            ? "سمك الاستعادة"
                            : "سمك المسح"}
                        </span>
                        <ScrollSafeRange
                          min={2}
                          max={12}
                          value={brushSizePct}
                          ariaLabel={
                            editorTool === "restore_brush"
                              ? "سمك الاستعادة"
                              : "سمك المسح"
                          }
                          accent={
                            editorTool === "restore_brush" ? "emerald" : "rose"
                          }
                          onChange={(val) => setBrushSizePct(val)}
                          className="flex-1"
                        />
                      </div>
                    ) : (
                      <span className="font-bold text-rose-600 dark:text-rose-400">
                        اسحب لتحديد الجزء المراد حذفه
                      </span>
                    )}

                    <div className="flex items-center gap-1.5">
                      {editorTool === "restore_brush" ? (
                        <>
                          <button
                            type="button"
                            disabled={!(state.options.restorePaths?.length)}
                            onClick={() => {
                              hapticSelectionChanged();
                              setState((p) => ({
                                ...p,
                                options: {
                                  ...p.options,
                                  restorePaths: (p.options.restorePaths || []).slice(0, -1),
                                },
                              }));
                            }}
                            className="h-8 px-2.5 rounded-lg bg-slate-100 dark:bg-slate-800 disabled:opacity-40 text-slate-700 dark:text-slate-200 font-bold flex items-center gap-1"
                          >
                            <Undo2 className="w-3.5 h-3.5" />
                            <span>تراجع</span>
                          </button>
                          {(state.options.restorePaths?.length || 0) > 0 && (
                            <button
                              type="button"
                              onClick={() => {
                                hapticSelectionChanged();
                                setState((p) => ({
                                  ...p,
                                  options: { ...p.options, restorePaths: [] },
                                }));
                              }}
                              className="h-8 px-2.5 rounded-lg bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 font-bold flex items-center gap-1 tabular-nums"
                            >
                              <RotateCcw className="w-3.5 h-3.5" />
                              <span>مسح الكل ({state.options.restorePaths?.length})</span>
                            </button>
                          )}
                        </>
                      ) : (
                        <>
                          <button
                            type="button"
                            disabled={!(state.options.erasePaths?.length)}
                            onClick={() => {
                              hapticSelectionChanged();
                              setState((p) => ({
                                ...p,
                                options: {
                                  ...p.options,
                                  erasePaths: (p.options.erasePaths || []).slice(0, -1),
                                },
                              }));
                            }}
                            className="h-8 px-2.5 rounded-lg bg-slate-100 dark:bg-slate-800 disabled:opacity-40 text-slate-700 dark:text-slate-200 font-bold flex items-center gap-1"
                          >
                            <Undo2 className="w-3.5 h-3.5" />
                            <span>تراجع</span>
                          </button>
                          {(state.options.erasePaths?.length || 0) > 0 && (
                            <button
                              type="button"
                              onClick={() => {
                                hapticSelectionChanged();
                                setState((p) => ({
                                  ...p,
                                  options: { ...p.options, erasePaths: [] },
                                }));
                              }}
                              className="h-8 px-2.5 rounded-lg bg-rose-500/15 text-rose-600 dark:text-rose-400 font-bold flex items-center gap-1 tabular-nums"
                            >
                              <RotateCcw className="w-3.5 h-3.5" />
                              <span>مسح الكل ({state.options.erasePaths?.length})</span>
                            </button>
                          )}
                        </>
                      )}
                    </div>
                  </div>
                )}

              {(state.options.extraBgColors?.length || 0) > 0 && (
                <div className="flex justify-center">
                  <button
                    type="button"
                    onClick={() =>
                      setState((p) => ({
                        ...p,
                        options: { ...p.options, extraBgColors: [] },
                      }))
                    }
                    className="min-h-[34px] px-3 py-1 rounded-lg text-[11px] font-bold bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 tabular-nums"
                  >
                    مسح نقاط العزل الملتقطة ({state.options.extraBgColors?.length})
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Right / Bottom Tabbed Studio Inspector */}
          <div className="flex-1 flex flex-col overflow-hidden">
            {/* Inspector Tabs */}
            <div className="px-4 pt-2.5 pb-2 border-b border-slate-200 dark:border-slate-800 flex items-center gap-1.5 bg-slate-50/70 dark:bg-slate-900/80 shrink-0 overflow-x-auto no-scrollbar">
              <button
                type="button"
                onClick={() => setInspectorTab("adjust")}
                className={`min-h-[40px] px-3.5 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 whitespace-nowrap transition ${
                  inspectorTab === "adjust"
                    ? "bg-amber-500 text-slate-950 shadow-sm"
                    : "bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700"
                }`}
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                <span>العزل والألوان</span>
              </button>
              <button
                type="button"
                onClick={() => setInspectorTab("backdrop")}
                className={`min-h-[40px] px-3.5 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 whitespace-nowrap transition ${
                  inspectorTab === "backdrop"
                    ? "bg-amber-500 text-slate-950 shadow-sm"
                    : "bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700"
                }`}
              >
                <Layers className="w-3.5 h-3.5" />
                <span>الخلفية والباركود</span>
              </button>
              <button
                type="button"
                onClick={() => setInspectorTab("info")}
                className={`min-h-[40px] px-3.5 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 whitespace-nowrap transition ${
                  inspectorTab === "info"
                    ? "bg-amber-500 text-slate-950 shadow-sm"
                    : "bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700"
                }`}
              >
                <Users className="w-3.5 h-3.5" />
                <span>البيانات والعميل</span>
              </button>
            </div>

            {/* Tab Panels */}
            <div className="flex-1 overflow-y-auto p-4 md:p-5 space-y-4 custom-scrollbar">
              {inspectorTab === "info" && (
                <div className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                        عنوان الصورة / الموديل
                      </label>
                      <input
                        type="text"
                        value={state.title}
                        onChange={(e) =>
                          setState((p) => ({ ...p, title: e.target.value }))
                        }
                        placeholder="مثال: بدلة كحلي صوف إيطالي"
                        className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                        التصنيف
                      </label>
                      <select
                        value={state.category}
                        onChange={(e) =>
                          setState((p) => ({ ...p, category: e.target.value }))
                        }
                        className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white"
                      >
                        {EDITABLE_CATEGORIES.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  {/* Save Inside Existing Group Picker (for newly added photos) */}
                  {!state.editingId && existingModels && existingModels.length > 0 && (
                    <div className="p-3 rounded-2xl bg-amber-500/10 border border-amber-500/25 space-y-1.5">
                      <label className="text-xs font-black text-amber-800 dark:text-amber-300 flex items-center gap-1.5">
                        <Layers className="w-3.5 h-3.5 shrink-0" />
                        <span>إضافة الصورة إلى مجموعة / موديل موجود (اختياري)</span>
                      </label>
                      <select
                        value={state.targetGroupId || ""}
                        onChange={(e) => {
                          const chosenId = e.target.value || null;
                          const matched = chosenId
                            ? existingModels.find((m) => m.id === chosenId)
                            : null;
                          setState((p) => ({
                            ...p,
                            targetGroupId: chosenId,
                            ...(matched
                              ? {
                                  title: matched.title,
                                  category: matched.category || p.category,
                                }
                              : {}),
                          }));
                        }}
                        className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-amber-500/35 text-xs font-bold text-slate-900 dark:text-white"
                      >
                        <option value="">حفظ كموديل منفصل جديد</option>
                        {existingModels.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.title} ({m.count} {m.count > 1 ? "صور" : "صورة"})
                          </option>
                        ))}
                      </select>
                      {state.targetGroupId && (
                        <p className="text-[11px] font-bold text-amber-700 dark:text-amber-300/90">
                          ستُضاف هذه الصورة مباشرة إلى داخل المجموعة المختارة ويمكنك إرسال صورها دفعة واحدة.
                        </p>
                      )}
                    </div>
                  )}

                  <div>
                    <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                      ملاحظات القماش والتفصيل (تظهر في العرض والبحث)
                    </label>
                    <textarea
                      rows={3}
                      value={state.notes}
                      onChange={(e) =>
                        setState((p) => ({ ...p, notes: e.target.value }))
                      }
                      placeholder="مثال: قماش كشمير إيطالي، ياقة عريضة، تبطين حرير..."
                      className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white resize-none"
                    />
                  </div>

                  {/* Linked Customer Picker */}
                  <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <label className="text-xs font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                        <Users className="w-3.5 h-3.5 text-amber-500" />
                        <span>ربط الصورة بعميل (اختياري)</span>
                      </label>
                      {(state.customerName || state.customerPhone) && (
                        <button
                          type="button"
                          onClick={() =>
                            setState((p) => ({
                              ...p,
                              customerName: "",
                              customerPhone: "",
                            }))
                          }
                          className="text-[11px] font-bold text-rose-600 dark:text-rose-400 hover:underline"
                        >
                          إلغاء الربط
                        </button>
                      )}
                    </div>

                    {state.customerName || state.customerPhone ? (
                      <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-amber-500/10 border border-amber-500/25 text-xs">
                        <span className="font-bold text-slate-900 dark:text-white truncate">
                          {state.customerName || "عميل"}{" "}
                          {state.customerPhone ? `· ${state.customerPhone}` : ""}
                        </span>
                        <span className="text-[10px] font-bold text-amber-700 dark:text-amber-300 shrink-0">
                          مرتبط بالألبوم
                        </span>
                      </div>
                    ) : (
                      <div className="space-y-1.5">
                        <input
                          type="text"
                          value={custSearch}
                          onChange={(e) => setCustSearch(e.target.value)}
                          placeholder="ابحث باسم العميل أو رقمه لربط الصورة به..."
                          className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs text-slate-900 dark:text-white"
                        />
                        {custSearch.trim() && (
                          <div className="max-h-36 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900">
                            {databaseRecipients
                              .filter((r) => {
                                const q = custSearch.trim().toLowerCase();
                                return (
                                  r.name.toLowerCase().includes(q) ||
                                  r.phone.toLowerCase().includes(q)
                                );
                              })
                              .slice(0, 8)
                              .map((r) => (
                                <button
                                  key={r.id}
                                  type="button"
                                  onClick={() => {
                                    playClick();
                                    setState((p) => ({
                                      ...p,
                                      customerName: r.name,
                                      customerPhone: r.phone,
                                    }));
                                    setCustSearch("");
                                  }}
                                  className="w-full px-3 py-2 text-right hover:bg-amber-50 dark:hover:bg-slate-800 flex items-center justify-between text-xs"
                                >
                                  <span className="font-bold text-slate-800 dark:text-white truncate">
                                    {r.name}
                                  </span>
                                  <span
                                    className="text-[11px] font-mono text-slate-500"
                                    dir="ltr"
                                  >
                                    {r.phone}
                                  </span>
                                </button>
                              ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {inspectorTab === "adjust" && (
                <div className="space-y-4">
                  {/* Presets */}
                  <div>
                    <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-2">
                      فلتر وتحسين الألوان
                    </label>
                    <div className="flex flex-wrap gap-1.5">
                      {PRESET_LABELS.map((pr) => {
                        const active = state.options.preset === pr.id;
                        return (
                          <button
                            key={pr.id}
                            type="button"
                            onClick={() => {
                              playClick();
                              setState((p) => ({
                                ...p,
                                options: { ...p.options, preset: pr.id },
                              }));
                            }}
                            className={`min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-bold transition border ${
                              active
                                ? "bg-amber-500 text-slate-950 border-amber-500"
                                : "bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700"
                            }`}
                          >
                            {pr.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Background Removal Controls */}
                  <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-black text-slate-800 dark:text-white">
                        حذف خلفية المنتج وعزل الموديل
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setState((p) => ({
                            ...p,
                            options: {
                              ...p.options,
                              removeBackground: !p.options.removeBackground,
                            },
                          }))
                        }
                        className={`min-h-[36px] px-3 py-1 rounded-lg text-xs font-bold transition ${
                          state.options.removeBackground
                            ? "bg-emerald-500 text-white"
                            : "bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-300"
                        }`}
                      >
                        {state.options.removeBackground ? "مفعّل" : "معطّل"}
                      </button>
                    </div>

                    {state.options.removeBackground && (
                      <>
                        {/* Background Removal Engine Selector (AI Ultra / AI Fast / Instant Local) */}
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300">
                              خوارزمية حذف الخلفية
                            </span>
                            {subjectState?.engineUsed && !state.isProcessing && (
                              <span
                                className={`text-[10px] font-bold px-2 py-0.5 rounded-md ${
                                  subjectState.usedFallback
                                    ? "bg-amber-500/15 text-amber-700 dark:text-amber-300"
                                    : subjectState.engineUsed === "local_instant"
                                    ? "bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200"
                                    : "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                                }`}
                              >
                                {subjectState.usedFallback
                                  ? "عمل بالمحرك المحلي مؤقتاً"
                                  : subjectState.engineUsed === "ai_ultra"
                                  ? `AI HD نشط${subjectState.deviceUsed === "gpu" ? " (GPU)" : ""}`
                                  : subjectState.engineUsed === "ai_fast"
                                  ? `AI ذكي نشط${subjectState.deviceUsed === "gpu" ? " (GPU)" : ""}`
                                  : "محلي فوري"}
                              </span>
                            )}
                          </div>
                          <div className="grid grid-cols-3 gap-1.5">
                            {BG_ENGINES.map((eng) => {
                              const active =
                                (state.options.bgEngine || "ai_fast") === eng.id;
                              return (
                                <button
                                  key={eng.id}
                                  type="button"
                                  title={eng.hint}
                                  onClick={() => {
                                    playClick();
                                    hapticSelectionChanged();
                                    if (eng.id !== "local_instant") {
                                      resetAiCutoutCooldown();
                                    }
                                    setState((p) => ({
                                      ...p,
                                      options: { ...p.options, bgEngine: eng.id },
                                    }));
                                  }}
                                  className={`min-h-[38px] px-2 py-1.5 rounded-xl text-[11px] font-bold border transition text-center leading-tight ${
                                    active
                                      ? "bg-amber-500 text-slate-950 border-amber-500 shadow-sm"
                                      : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-amber-400"
                                  }`}
                                >
                                  {eng.label}
                                </button>
                              );
                            })}
                          </div>
                          {subjectState?.usedFallback &&
                            (state.options.bgEngine || "ai_fast") !== "local_instant" && (
                              <button
                                type="button"
                                onClick={() => {
                                  playClick();
                                  resetAiCutoutCooldown();
                                  pendingRetryRef.current = true;
                                  setRetrySeq((n) => n + 1);
                                }}
                                className="w-full min-h-[34px] rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/35 text-amber-800 dark:text-amber-300 text-[11px] font-bold flex items-center justify-center gap-1.5 transition"
                              >
                                <RotateCcw className="w-3.5 h-3.5" />
                                <span>إعادة المحاولة بمحرك الذكاء الاصطناعي</span>
                              </button>
                            )}
                        </div>

                        <div className="flex flex-wrap gap-1.5">
                          {BG_REMOVAL_MODES.map((m) => {
                            const active =
                              (state.options.bgRemovalMode || "smart") === m.id;
                            return (
                              <button
                                key={m.id}
                                type="button"
                                onClick={() =>
                                  setState((p) => ({
                                    ...p,
                                    options: { ...p.options, bgRemovalMode: m.id },
                                  }))
                                }
                                className={`min-h-[34px] px-2.5 py-1 rounded-lg text-[11px] font-bold border transition ${
                                  active
                                    ? "bg-amber-500/15 border-amber-500 text-slate-900 dark:text-white"
                                    : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300"
                                }`}
                              >
                                {m.label}
                              </button>
                            );
                          })}
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <div>
                            <div className="flex justify-between text-[11px] font-bold text-slate-500 dark:text-slate-400 mb-1">
                              <span>حساسية العزل</span>
                              <span className="tabular-nums">
                                {state.options.bgSensitivity}%
                              </span>
                            </div>
                            <ScrollSafeRange
                              min={12}
                              max={82}
                              value={state.options.bgSensitivity}
                              ariaLabel="حساسية العزل"
                              onChange={(val) =>
                                setState((p) => ({
                                  ...p,
                                  options: {
                                    ...p.options,
                                    bgSensitivity: val,
                                  },
                                }))
                              }
                            />
                          </div>

                          <div>
                            <div className="flex justify-between text-[11px] font-bold text-slate-500 dark:text-slate-400 mb-1">
                              <span>تنظيف الهالة اللونية</span>
                              <span className="tabular-nums">
                                {state.options.defringeStrength ?? 82}%
                              </span>
                            </div>
                            <ScrollSafeRange
                              min={0}
                              max={100}
                              value={state.options.defringeStrength ?? 82}
                              ariaLabel="تنظيف الهالة اللونية"
                              onChange={(val) =>
                                setState((p) => ({
                                  ...p,
                                  options: {
                                    ...p.options,
                                    defringeStrength: val,
                                  },
                                }))
                              }
                            />
                          </div>

                          <div>
                            <div className="flex justify-between text-[11px] font-bold text-slate-500 dark:text-slate-400 mb-1">
                              <span>تهذيب الحافة</span>
                              <span className="tabular-nums">
                                {state.options.edgeTrim ?? 1}
                              </span>
                            </div>
                            <ScrollSafeRange
                              min={-3}
                              max={8}
                              value={state.options.edgeTrim ?? 1}
                              ariaLabel="تهذيب الحافة"
                              onChange={(val) =>
                                setState((p) => ({
                                  ...p,
                                  options: {
                                    ...p.options,
                                    edgeTrim: val,
                                  },
                                }))
                              }
                            />
                          </div>

                          <div>
                            <div className="flex justify-between text-[11px] font-bold text-slate-500 dark:text-slate-400 mb-1">
                              <span>نعومة الحافة</span>
                              <span className="tabular-nums">
                                {state.options.edgeFeather ?? 1}
                              </span>
                            </div>
                            <ScrollSafeRange
                              min={0}
                              max={6}
                              value={state.options.edgeFeather ?? 1}
                              ariaLabel="نعومة الحافة"
                              onChange={(val) =>
                                setState((p) => ({
                                  ...p,
                                  options: {
                                    ...p.options,
                                    edgeFeather: val,
                                  },
                                }))
                              }
                            />
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-200 dark:border-slate-700">
                          <label className="flex items-center gap-2 text-[11px] font-bold text-slate-700 dark:text-slate-300 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={state.options.removeInteriorHoles !== false}
                              onChange={(e) =>
                                setState((p) => ({
                                  ...p,
                                  options: {
                                    ...p.options,
                                    removeInteriorHoles: e.target.checked,
                                  },
                                }))
                              }
                              className="accent-amber-500 w-4 h-4 rounded"
                            />
                            <span>تنظيف الفراغات الداخلية (بين الأكمام/الأرجل)</span>
                          </label>

                          <button
                            type="button"
                            onClick={() =>
                              setState((p) => ({
                                ...p,
                                options: {
                                  ...p.options,
                                  showCutoutMask: !p.options.showCutoutMask,
                                },
                              }))
                            }
                            className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border ${
                              state.options.showCutoutMask
                                ? "bg-amber-500 text-slate-950 border-amber-500"
                                : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300"
                            }`}
                          >
                            {state.options.showCutoutMask
                              ? "إخفاء قناع العزل"
                              : "معاينة قناع العزل"}
                          </button>
                        </div>
                      </>
                    )}
                  </div>

                  {/* Fine Color Sliders */}
                  <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-black text-slate-800 dark:text-white">
                        ضبط الألوان والوضوح والإضاءة
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setState((p) => ({
                            ...p,
                            options: {
                              ...DEFAULT_GALLERY_STUDIO_OPTIONS,
                              removeBackground: p.options.removeBackground,
                              backdropTheme: p.options.backdropTheme,
                              customBackdropColor: p.options.customBackdropColor,
                              backdropGraphicColor: p.options.backdropGraphicColor,
                              logoColor: p.options.logoColor,
                              customBackdropImage: p.options.customBackdropImage,
                              savedBackdropId: p.options.savedBackdropId,
                              backdropOpacity: p.options.backdropOpacity,
                              aspectRatio: p.options.aspectRatio,
                              exportFormat: p.options.exportFormat,
                            },
                          }))
                        }
                        className="text-[11px] font-bold text-amber-600 dark:text-amber-400 hover:underline"
                      >
                        إعادة الضبط
                      </button>
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <div className="flex justify-between text-[11px] text-slate-500 dark:text-slate-400">
                          <span>السطوع</span>
                          <span className="tabular-nums">{state.options.brightness}</span>
                        </div>
                        <ScrollSafeRange
                          min={-30}
                          max={35}
                          value={state.options.brightness}
                          ariaLabel="السطوع"
                          onChange={(val) =>
                            setState((p) => ({
                              ...p,
                              options: { ...p.options, brightness: val },
                            }))
                          }
                        />
                      </div>
                      <div>
                        <div className="flex justify-between text-[11px] text-slate-500 dark:text-slate-400">
                          <span>التباين</span>
                          <span className="tabular-nums">{state.options.contrast}</span>
                        </div>
                        <ScrollSafeRange
                          min={-25}
                          max={40}
                          value={state.options.contrast}
                          ariaLabel="التباين"
                          onChange={(val) =>
                            setState((p) => ({
                              ...p,
                              options: { ...p.options, contrast: val },
                            }))
                          }
                        />
                      </div>
                      <div>
                        <div className="flex justify-between text-[11px] text-slate-500 dark:text-slate-400">
                          <span>تشبع الألوان</span>
                          <span className="tabular-nums">{state.options.saturation}</span>
                        </div>
                        <ScrollSafeRange
                          min={-35}
                          max={45}
                          value={state.options.saturation}
                          ariaLabel="تشبع الألوان"
                          onChange={(val) =>
                            setState((p) => ({
                              ...p,
                              options: { ...p.options, saturation: val },
                            }))
                          }
                        />
                      </div>
                      <div>
                        <div className="flex justify-between text-[11px] text-slate-500 dark:text-slate-400">
                          <span>حدة القماش</span>
                          <span className="tabular-nums">{state.options.sharpness}</span>
                        </div>
                        <ScrollSafeRange
                          min={0}
                          max={80}
                          value={state.options.sharpness}
                          ariaLabel="حدة القماش"
                          onChange={(val) =>
                            setState((p) => ({
                              ...p,
                              options: { ...p.options, sharpness: val },
                            }))
                          }
                        />
                      </div>
                      <div>
                        <div className="flex justify-between text-[11px] text-slate-500 dark:text-slate-400">
                          <span>دفء الإضاءة</span>
                          <span className="tabular-nums">{state.options.warmth ?? 0}</span>
                        </div>
                        <ScrollSafeRange
                          min={-25}
                          max={25}
                          value={state.options.warmth ?? 0}
                          ariaLabel="دفء الإضاءة"
                          onChange={(val) =>
                            setState((p) => ({
                              ...p,
                              options: { ...p.options, warmth: val },
                            }))
                          }
                        />
                      </div>
                      {state.options.removeBackground && (
                        <div>
                          <div className="flex justify-between text-[11px] text-slate-500 dark:text-slate-400">
                            <span>ظل الاستوديو</span>
                            <span className="tabular-nums">
                              {state.options.dropShadow ?? 44}%
                            </span>
                          </div>
                          <ScrollSafeRange
                            min={0}
                            max={100}
                            value={state.options.dropShadow ?? 44}
                            ariaLabel="ظل الاستوديو"
                            onChange={(val) =>
                              setState((p) => ({
                                ...p,
                                options: {
                                  ...p.options,
                                  dropShadow: val,
                                },
                              }))
                            }
                          />
                        </div>
                      )}
                    </div>

                    {state.options.removeBackground && (
                      <div className="pt-2 border-t border-slate-200 dark:border-slate-700 space-y-2">
                        <div className="flex justify-between text-[11px] text-slate-500 dark:text-slate-400">
                          <span>إضاءة تحديد الحواف (Rim Light)</span>
                          <span className="tabular-nums">
                            {state.options.subjectRimLight ?? 0}%
                          </span>
                        </div>
                        <ScrollSafeRange
                          min={0}
                          max={100}
                          value={state.options.subjectRimLight ?? 0}
                          ariaLabel="إضاءة تحديد الحواف"
                          onChange={(val) =>
                            setState((p) => ({
                              ...p,
                              options: {
                                ...p.options,
                                subjectRimLight: val,
                              },
                            }))
                          }
                        />
                        {(state.options.subjectRimLight ?? 0) > 0 && (
                          <div className="flex flex-wrap gap-1.5">
                            {RIM_COLOR_OPTIONS.map((rc) => (
                              <button
                                key={rc.id}
                                type="button"
                                onClick={() =>
                                  setState((p) => ({
                                    ...p,
                                    options: { ...p.options, subjectRimColor: rc.id },
                                  }))
                                }
                                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border flex items-center gap-1.5 ${
                                  (state.options.subjectRimColor || "studio_white") ===
                                  rc.id
                                    ? "border-amber-500 bg-amber-500/15 text-slate-900 dark:text-white"
                                    : "border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300"
                                }`}
                              >
                                <span
                                  className="w-2.5 h-2.5 rounded-full border border-black/20"
                                  style={{ backgroundColor: rc.hex }}
                                />
                                <span>{rc.label}</span>
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {inspectorTab === "backdrop" && (
                <div className="space-y-4">
                  {/* Aspect Ratio & Export Format */}
                  <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-black text-slate-800 dark:text-white">
                        مقاس الإطار وصيغة التصدير
                      </span>
                      <div className="flex items-center gap-1">
                        {(["png", "jpeg"] as const).map((fmt) => (
                          <button
                            key={fmt}
                            type="button"
                            onClick={() =>
                              setState((p) => ({
                                ...p,
                                options: { ...p.options, exportFormat: fmt },
                              }))
                            }
                            className={`px-2.5 py-1 rounded-lg text-[11px] font-bold uppercase border ${
                              (state.options.exportFormat || "png") === fmt
                                ? "bg-amber-500 text-slate-950 border-amber-500"
                                : "bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700"
                            }`}
                          >
                            {fmt}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                      {ASPECT_RATIO_OPTIONS.map((ar) => {
                        const active = (state.options.aspectRatio || "auto") === ar.id;
                        return (
                          <button
                            key={ar.id}
                            type="button"
                            onClick={() =>
                              setState((p) => ({
                                ...p,
                                options: { ...p.options, aspectRatio: ar.id },
                              }))
                            }
                            className={`min-h-[36px] px-2.5 py-1.5 rounded-xl border text-[11px] font-bold transition ${
                              active
                                ? "border-amber-500 bg-amber-500/15 text-slate-900 dark:text-white"
                                : "border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300"
                            }`}
                          >
                            {ar.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Saved Backdrops Switcher */}
                  <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-black text-slate-800 dark:text-white flex items-center gap-1.5">
                        <Layers className="w-3.5 h-3.5 text-amber-500" />
                        <span>التبديل بين الخلفيات المحفوظة</span>
                      </span>
                      <span className="text-[10px] font-bold text-slate-500 dark:text-slate-400 truncate">
                        {state.options.customBackdropImage
                          ? activeSavedBackdrop?.name || "خلفية مخصصة"
                          : "المرفقة الافتراضية"}
                      </span>
                    </div>

                    <div className="flex items-stretch gap-2 overflow-x-auto pb-1 custom-scrollbar">
                      <button
                        type="button"
                        onClick={() => {
                          playClick();
                          hapticSelectionChanged();
                          setState((p) => ({
                            ...p,
                            options: {
                              ...p.options,
                              customBackdropImage: undefined,
                              savedBackdropId: undefined,
                              backdropOpacity: p.options.customBackdropImage
                                ? DEFAULT_GALLERY_STUDIO_OPTIONS.backdropOpacity
                                : p.options.backdropOpacity,
                            },
                          }));
                        }}
                        className={`relative shrink-0 w-24 rounded-xl overflow-hidden border-2 text-right transition ${
                          !state.options.customBackdropImage
                            ? "border-amber-500 ring-2 ring-amber-500/30"
                            : "border-slate-200 dark:border-slate-700 opacity-85 hover:opacity-100"
                        }`}
                      >
                        <div
                          className="w-full h-14 flex items-center justify-center p-1"
                          style={{
                            backgroundColor: getBackdropPreviewBgHex(
                              state.options.backdropTheme,
                              state.options.customBackdropColor
                            ),
                          }}
                        >
                          <img
                            src={DEFAULT_GALLERY_BACKDROP_PRIMARY}
                            onError={(ev) => {
                              if (
                                ev.currentTarget.src !==
                                window.location.origin + DEFAULT_GALLERY_BACKDROP_FALLBACK
                              ) {
                                ev.currentTarget.src = DEFAULT_GALLERY_BACKDROP_FALLBACK;
                              }
                            }}
                            alt="المرفقة الافتراضية"
                            className="w-full h-full object-contain"
                          />
                        </div>
                        <div className="px-1.5 py-1 bg-white dark:bg-slate-900 text-[10px] font-black text-slate-800 dark:text-white truncate text-center">
                          المرفقة الافتراضية
                        </div>
                      </button>

                      {savedBackdrops.map((bg) => {
                        const isSelected = state.options.customBackdropImage === bg.dataUrl;
                        return (
                          <div
                            key={bg.id}
                            className={`relative shrink-0 w-24 rounded-xl overflow-hidden border-2 transition ${
                              isSelected
                                ? "border-amber-500 ring-2 ring-amber-500/30"
                                : "border-slate-200 dark:border-slate-700"
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() => {
                                playClick();
                                hapticSelectionChanged();
                                setState((p) => ({
                                  ...p,
                                  options: {
                                    ...p.options,
                                    customBackdropImage: bg.dataUrl,
                                    savedBackdropId: bg.id,
                                    backdropOpacity: Math.max(
                                      p.options.backdropOpacity ?? 0.9,
                                      0.88
                                    ),
                                  },
                                }));
                              }}
                              className="w-full block text-right"
                            >
                              <img
                                src={bg.dataUrl}
                                alt={bg.name}
                                className="w-full h-14 object-cover bg-slate-200 dark:bg-slate-800"
                              />
                              <div className="px-1.5 py-1 bg-white dark:bg-slate-900 text-[10px] font-bold text-slate-700 dark:text-slate-200 truncate text-center">
                                {bg.name}
                              </div>
                            </button>
                            <button
                              type="button"
                              onClick={(ev) => {
                                ev.stopPropagation();
                                onDeleteBackdrop(bg.id);
                              }}
                              title="حذف الخلفية"
                              className="absolute top-1 left-1 w-6 h-6 rounded-full bg-rose-600/90 hover:bg-rose-600 text-white flex items-center justify-center shadow"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          </div>
                        );
                      })}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          playClick();
                          onTriggerUploadBackdrop();
                        }}
                        className="min-h-[38px] px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 text-xs font-bold text-slate-800 dark:text-slate-100 flex items-center gap-1.5 hover:border-amber-500 transition whitespace-nowrap"
                      >
                        <ImagePlus className="w-3.5 h-3.5 text-amber-500" />
                        <span>رفع خلفية جديدة وحفظها</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => onPinAsDefaultBackdrop()}
                        className="min-h-[38px] px-3 py-1.5 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 text-amber-800 dark:text-amber-300 border border-amber-500/35 text-xs font-bold flex items-center gap-1.5 transition whitespace-nowrap"
                      >
                        <Pin className="w-3.5 h-3.5" />
                        <span>تعيين كافتراضية</span>
                      </button>

                      {(defaultBackdropPref || state.options.customBackdropImage) && (
                        <button
                          type="button"
                          onClick={onResetDefaultBackdrop}
                          className="min-h-[38px] px-3 py-1.5 rounded-xl bg-slate-200/80 dark:bg-slate-700/80 hover:bg-slate-300 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold flex items-center gap-1.5 transition whitespace-nowrap"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span>استعادة المرفقة</span>
                        </button>
                      )}
                    </div>

                    {/* Canvas Base Color */}
                    <div className="pt-2 border-t border-slate-200 dark:border-slate-700 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-black text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                          <Palette className="w-3.5 h-3.5 text-amber-500" />
                          <span>لون أرضية الخلفية</span>
                        </span>
                        <label className="flex items-center gap-1.5 text-[11px] font-bold text-slate-600 dark:text-slate-300 cursor-pointer">
                          <span>لون مخصص</span>
                          <input
                            type="color"
                            value={getBackdropPreviewBgHex(
                              state.options.backdropTheme,
                              state.options.customBackdropColor
                            )}
                            onChange={(e) =>
                              setState((p) => ({
                                ...p,
                                options: {
                                  ...p.options,
                                  customBackdropColor: e.target.value,
                                },
                              }))
                            }
                            className="w-7 h-7 rounded-lg border border-slate-300 dark:border-slate-600 cursor-pointer bg-transparent p-0.5"
                          />
                        </label>
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                        {BACKDROP_THEMES.map((th) => {
                          const active =
                            !state.options.customBackdropColor &&
                            state.options.backdropTheme === th.id;
                          return (
                            <button
                              key={th.id}
                              type="button"
                              onClick={() => {
                                playClick();
                                setState((p) => ({
                                  ...p,
                                  options: {
                                    ...p.options,
                                    backdropTheme: th.id,
                                    customBackdropColor: undefined,
                                  },
                                }));
                              }}
                              className={`min-h-[36px] p-2 rounded-xl border text-[11px] font-bold flex items-center gap-1.5 transition ${
                                active
                                  ? "border-amber-500 bg-amber-500/15 text-slate-900 dark:text-white"
                                  : "border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-600"
                              }`}
                            >
                              <span
                                className={`w-3.5 h-3.5 rounded-full border shrink-0 ${th.swatch}`}
                              />
                              <span className="truncate">{th.label}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Graphic / Tint Color */}
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-black text-slate-700 dark:text-slate-200">
                          {state.options.customBackdropImage
                            ? "درجة تلوين الخلفية المختارة"
                            : "تلوين الشعار والزخارف المرفقة"}
                        </span>
                        <label className="flex items-center gap-1.5 text-[11px] font-bold text-slate-600 dark:text-slate-300 cursor-pointer">
                          <span>لون حر</span>
                          <input
                            type="color"
                            value={
                              state.options.backdropGraphicColor?.startsWith("#")
                                ? state.options.backdropGraphicColor
                                : BACKDROP_GRAPHIC_COLOR_PRESETS.find(
                                    (g) =>
                                      g.id ===
                                      (state.options.backdropGraphicColor || "original")
                                  )?.hex || "#d4af37"
                            }
                            onChange={(e) =>
                              setState((p) => ({
                                ...p,
                                options: {
                                  ...p.options,
                                  backdropGraphicColor: e.target.value,
                                },
                              }))
                            }
                            className="w-7 h-7 rounded-lg border border-slate-300 dark:border-slate-600 cursor-pointer bg-transparent p-0.5"
                          />
                        </label>
                      </div>

                      <div className="flex flex-wrap gap-1.5">
                        {BACKDROP_GRAPHIC_COLOR_PRESETS.map((gc) => {
                          const active =
                            (state.options.backdropGraphicColor || "original") === gc.id;
                          return (
                            <button
                              key={gc.id}
                              type="button"
                              onClick={() => {
                                playClick();
                                setState((p) => ({
                                  ...p,
                                  options: {
                                    ...p.options,
                                    backdropGraphicColor: gc.id,
                                  },
                                }));
                              }}
                              className={`min-h-[34px] px-2.5 py-1 rounded-lg border text-[11px] font-bold flex items-center gap-1.5 transition ${
                                active
                                  ? "border-amber-500 bg-amber-500/15 text-slate-900 dark:text-white"
                                  : "border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300"
                              }`}
                            >
                              <span
                                className="w-3 h-3 rounded-full border border-black/15 shrink-0"
                                style={{ backgroundColor: gc.hex }}
                              />
                              <span>{gc.label}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <div className="flex justify-between text-[11px] font-bold text-slate-500 dark:text-slate-400 mb-1">
                          <span>وضوح الخلفية</span>
                          <span className="tabular-nums">
                            {Math.round(state.options.backdropOpacity * 100)}%
                          </span>
                        </div>
                        <ScrollSafeRange
                          min={10}
                          max={100}
                          value={Math.round(state.options.backdropOpacity * 100)}
                          ariaLabel="وضوح الخلفية"
                          onChange={(val) =>
                            setState((p) => ({
                              ...p,
                              options: {
                                ...p.options,
                                backdropOpacity: val / 100,
                              },
                            }))
                          }
                        />
                      </div>
                      <div>
                        <div className="flex justify-between text-[11px] font-bold text-slate-500 dark:text-slate-400 mb-1">
                          <span>تعتيم الإطار</span>
                          <span className="tabular-nums">{state.options.vignette ?? 12}%</span>
                        </div>
                        <ScrollSafeRange
                          min={0}
                          max={55}
                          value={state.options.vignette ?? 12}
                          ariaLabel="تعتيم الإطار"
                          onChange={(val) =>
                            setState((p) => ({
                              ...p,
                              options: { ...p.options, vignette: val },
                            }))
                          }
                        />
                      </div>
                    </div>
                  </div>

                  {/* Corner Overlays: Barcode + Logo + Shop Name */}
                  <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <QrCode className="w-4 h-4 text-slate-600 dark:text-slate-300 shrink-0" />
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-slate-800 dark:text-white">
                            الباركود أسفل اليسار
                          </p>
                          <p
                            className="text-[11px] text-slate-500 dark:text-slate-400 truncate"
                            dir="ltr"
                          >
                            {currentBarcodePreview}
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            setState((p) => ({
                              ...p,
                              options: {
                                ...p.options,
                                barcodeFormat:
                                  p.options.barcodeFormat === "qr" ? "code128" : "qr",
                              },
                            }))
                          }
                          className="px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-700 border border-slate-200 dark:border-slate-600 text-[11px] font-bold text-slate-700 dark:text-slate-200"
                        >
                          {state.options.barcodeFormat === "code128" ? "CODE128" : "QR"}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setState((p) => ({
                              ...p,
                              options: { ...p.options, showBarcode: !p.options.showBarcode },
                            }))
                          }
                          className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold ${
                            state.options.showBarcode
                              ? "bg-emerald-500 text-white"
                              : "bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300"
                          }`}
                        >
                          {state.options.showBarcode ? "ظاهر" : "مخفي"}
                        </button>
                      </div>
                    </div>

                    <div className="pt-2 border-t border-slate-200 dark:border-slate-700 space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <Award className="w-4 h-4 text-amber-500 shrink-0" />
                          <p className="text-xs font-bold text-slate-800 dark:text-white">
                            شعار التطبيق واسم المحل أسفل اليمين
                          </p>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() =>
                              setState((p) => ({
                                ...p,
                                options: { ...p.options, showShopName: !p.options.showShopName },
                              }))
                            }
                            className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold border ${
                              state.options.showShopName
                                ? "bg-amber-500/15 border-amber-400 text-amber-700 dark:text-amber-300"
                                : "bg-slate-100 dark:bg-slate-800 border-slate-300 dark:border-slate-600 text-slate-500"
                            }`}
                          >
                            الاسم
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setState((p) => ({
                                ...p,
                                options: { ...p.options, showLogo: !p.options.showLogo },
                              }))
                            }
                            className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold ${
                              state.options.showLogo
                                ? "bg-amber-500 text-slate-950"
                                : "bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300"
                            }`}
                          >
                            {state.options.showLogo ? "الشعار" : "مخفي"}
                          </button>
                        </div>
                      </div>

                      {state.options.showLogo && (
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300">
                              لون شعار التطبيق أسفل اليمين
                            </span>
                            <label className="flex items-center gap-1.5 text-[11px] font-bold text-slate-600 dark:text-slate-300 cursor-pointer">
                              <span>لون حر</span>
                              <input
                                type="color"
                                value={
                                  state.options.logoColor?.startsWith("#")
                                    ? state.options.logoColor
                                    : GALLERY_LOGO_COLOR_PRESETS.find(
                                        (g) => g.id === (state.options.logoColor || "black")
                                      )?.hex || "#000000"
                                }
                                onChange={(e) =>
                                  setState((p) => ({
                                    ...p,
                                    options: {
                                      ...p.options,
                                      logoColor: e.target.value,
                                    },
                                  }))
                                }
                                className="w-7 h-7 rounded-lg border border-slate-300 dark:border-slate-600 cursor-pointer bg-transparent p-0.5"
                              />
                            </label>
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {GALLERY_LOGO_COLOR_PRESETS.map((lc) => {
                              const active = (state.options.logoColor || "black") === lc.id;
                              return (
                                <button
                                  key={lc.id}
                                  type="button"
                                  onClick={() => {
                                    playClick();
                                    setState((p) => ({
                                      ...p,
                                      options: {
                                        ...p.options,
                                        logoColor: lc.id,
                                      },
                                    }));
                                  }}
                                  className={`min-h-[34px] px-2.5 py-1 rounded-lg border text-[11px] font-bold flex items-center gap-1.5 transition ${
                                    active
                                      ? "border-amber-500 bg-amber-500/15 text-slate-900 dark:text-white"
                                      : "border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300"
                                  }`}
                                >
                                  <span
                                    className="w-3 h-3 rounded-full border border-black/15 shrink-0"
                                    style={{ backgroundColor: lc.hex }}
                                  />
                                  <span>{lc.label}</span>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Composer Footer */}
        <div className="px-4 md:px-6 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/90 flex items-center justify-end gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => setState((p) => ({ ...p, isOpen: false }))}
            className="min-h-[44px] px-4 py-2 rounded-xl bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-bold text-sm"
          >
            إلغاء
          </button>
          <button
            type="button"
            disabled={isSaving}
            onClick={() => void handleSaveClick()}
            className="min-h-[44px] px-5 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 disabled:opacity-50 text-slate-950 font-black text-sm flex items-center gap-2 shadow-sm whitespace-nowrap"
          >
            {isSaving ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Check className="w-4 h-4" />
            )}
            <span>
              {isSaving
                ? "جاري الحفظ..."
                : state.editingId
                ? "حفظ التعديلات"
                : "حفظ في المعرض"}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
};

// Local clean icon wrapper to keep lucide imports tidy
const PipetteIcon: React.FC = () => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    className="w-3.5 h-3.5"
  >
    <path d="m2 22 1-1h3l9-9" />
    <path d="M3 21v-3l9-9" />
    <path d="m15 6 3.4-3.4a2.1 2.1 0 1 1 3 3L18 9l.4.4a2.1 2.1 0 1 1-3 3l-3.8-3.8a2.1 2.1 0 1 1 3-3l.4.4Z" />
  </svg>
);
