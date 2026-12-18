import React, { useRef, useState, useEffect, useCallback } from "react";
import {
  X,
  Check,
  Trash2,
  Undo2,
  Redo2,
  Eraser,
  PenTool,
  Highlighter,
  Minus,
  ArrowUpRight,
  Square,
  Circle,
  Type,
  Layers,
  Loader2,
  Palette,
} from "lucide-react";
import { saveImage } from "../services/imageService";
import { useBackButton } from "../hooks/useBackButton";
import { useAppStore } from "../store/useAppStore";
import { playClick, playSuccess, playCancel } from "../services/audioService";
import {
  hapticImpactLight,
  hapticNotificationSuccess,
  hapticSelectionChanged,
} from "../services/hapticsService";

export type SketchTemplate = "plain" | "ruled" | "grid" | "garment" | "dark";
export type SketchTool =
  | "pen"
  | "highlighter"
  | "eraser"
  | "line"
  | "arrow"
  | "rect"
  | "circle"
  | "text";

export interface SketchPadProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (imagePath: string) => void;
  title?: string;
  initialImage?: string | null;
  defaultTemplate?: SketchTemplate;
}

const COLORS = [
  { color: "#0f172a", label: "أسود" },
  { color: "#ffffff", label: "أبيض" },
  { color: "#ef4444", label: "أحمر" },
  { color: "#d97706", label: "ذهبي" },
  { color: "#2563eb", label: "أزرق" },
  { color: "#16a34a", label: "أخضر" },
  { color: "#9333ea", label: "بنفسجي" },
  { color: "#ec4899", label: "وردي" },
];

const WIDTHS = [2, 4, 8, 14, 22];

const TEMPLATES: { id: SketchTemplate; label: string }[] = [
  { id: "plain", label: "أبيض" },
  { id: "ruled", label: "مسطر" },
  { id: "grid", label: "شبكة باترون" },
  { id: "garment", label: "موديل تفصيل" },
  { id: "dark", label: "داكن" },
];

const MAX_HISTORY = 30;

const SketchPad: React.FC<SketchPadProps> = ({
  isOpen,
  onClose,
  onSave,
  title = "لوحة الرسم",
  initialImage = null,
  defaultTemplate = "plain",
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const bgCanvasRef = useRef<HTMLCanvasElement>(null);
  const inkCanvasRef = useRef<HTMLCanvasElement>(null);
  const previewCanvasRef = useRef<HTMLCanvasElement>(null);
  const loadedImgRef = useRef<HTMLImageElement | null>(null);

  const [tool, setTool] = useState<SketchTool>("pen");
  const [color, setColor] = useState<string>(
    defaultTemplate === "dark" ? "#ffffff" : "#0f172a"
  );
  const [lineWidth, setLineWidth] = useState<number>(4);
  const [template, setTemplate] = useState<SketchTemplate>(defaultTemplate);
  const [showTemplates, setShowTemplates] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  // History stack of ink layer snapshots
  const historyRef = useRef<ImageData[]>([]);
  const historyIndexRef = useRef<number>(-1);
  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);
  const [hasStrokes, setHasStrokes] = useState(false);

  // Active pointer drawing state
  const activePointerIdRef = useRef<number | null>(null);
  const pointsRef = useRef<{ x: number; y: number; pressure: number }[]>([]);
  const shapeStartRef = useRef<{ x: number; y: number } | null>(null);
  const canvasSizeRef = useRef<{ width: number; height: number; dpr: number }>({
    width: 0,
    height: 0,
    dpr: 1,
  });

  // Inline floating text tool state
  const [textOverlay, setTextOverlay] = useState<{
    x: number;
    y: number;
    value: string;
  } | null>(null);
  const textInputRef = useRef<HTMLInputElement>(null);

  const showDialog = useAppStore((state) => state.showDialog);

  useBackButton(() => {
    if (textOverlay) {
      setTextOverlay(null);
      return;
    }
    onClose();
  }, isOpen, 40);

  const syncHistoryFlags = useCallback(() => {
    const idx = historyIndexRef.current;
    const len = historyRef.current.length;
    setCanUndo(idx > 0);
    setCanRedo(idx >= 0 && idx < len - 1);
    setHasStrokes(idx > 0 || Boolean(initialImage));
  }, [initialImage]);

  const pushHistory = useCallback(() => {
    const inkCanvas = inkCanvasRef.current;
    const ctx = inkCanvas?.getContext("2d", { willReadFrequently: true });
    if (!inkCanvas || !ctx || inkCanvas.width === 0 || inkCanvas.height === 0) return;

    try {
      const snap = ctx.getImageData(0, 0, inkCanvas.width, inkCanvas.height);
      const next = historyRef.current.slice(0, historyIndexRef.current + 1);
      next.push(snap);
      if (next.length > MAX_HISTORY) {
        next.shift();
      }
      historyRef.current = next;
      historyIndexRef.current = next.length - 1;
      syncHistoryFlags();
    } catch {}
  }, [syncHistoryFlags]);

  const drawBackgroundLayer = useCallback(
    (tpl: SketchTemplate, baseImg: HTMLImageElement | null) => {
      const bgCanvas = bgCanvasRef.current;
      const { width, height, dpr } = canvasSizeRef.current;
      if (!bgCanvas || width <= 0 || height <= 0) return;
      const ctx = bgCanvas.getContext("2d");
      if (!ctx) return;

      ctx.save();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const isDark = tpl === "dark";
      ctx.fillStyle = isDark ? "#0f172a" : "#ffffff";
      ctx.fillRect(0, 0, width, height);

      if (tpl === "ruled") {
        ctx.strokeStyle = "#e2e8f0";
        ctx.lineWidth = 1;
        const step = 32;
        for (let y = step; y < height; y += step) {
          ctx.beginPath();
          ctx.moveTo(0, y + 0.5);
          ctx.lineTo(width, y + 0.5);
          ctx.stroke();
        }
        // Subtle vertical margin rule on right (RTL)
        ctx.strokeStyle = "rgba(244, 63, 94, 0.28)";
        ctx.beginPath();
        ctx.moveTo(width - 48, 0);
        ctx.lineTo(width - 48, height);
        ctx.stroke();
      } else if (tpl === "grid") {
        const minor = 20;
        const major = 100;
        ctx.strokeStyle = "#f1f5f9";
        ctx.lineWidth = 1;
        for (let x = minor; x < width; x += minor) {
          ctx.beginPath();
          ctx.moveTo(x + 0.5, 0);
          ctx.lineTo(x + 0.5, height);
          ctx.stroke();
        }
        for (let y = minor; y < height; y += minor) {
          ctx.beginPath();
          ctx.moveTo(0, y + 0.5);
          ctx.lineTo(width, y + 0.5);
          ctx.stroke();
        }
        ctx.strokeStyle = "#cbd5e1";
        for (let x = major; x < width; x += major) {
          ctx.beginPath();
          ctx.moveTo(x + 0.5, 0);
          ctx.lineTo(x + 0.5, height);
          ctx.stroke();
        }
        for (let y = major; y < height; y += major) {
          ctx.beginPath();
          ctx.moveTo(0, y + 0.5);
          ctx.lineTo(width, y + 0.5);
          ctx.stroke();
        }
      } else if (tpl === "garment") {
        // Subtle dotted tailoring grid + clean front garment silhouette guide
        ctx.fillStyle = "#cbd5e1";
        for (let x = 24; x < width; x += 24) {
          for (let y = 24; y < height; y += 24) {
            ctx.fillRect(x, y, 1.2, 1.2);
          }
        }
        const cx = width / 2;
        const cy = height / 2;
        const scale = Math.min(width / 340, height / 420, 1.45);
        ctx.save();
        ctx.translate(cx, cy);
        ctx.scale(scale, scale);
        ctx.strokeStyle = "rgba(148, 163, 184, 0.55)";
        ctx.lineWidth = 2;
        ctx.setLineDash([6, 5]);
        // Garment bodice/shirt silhouette
        ctx.beginPath();
        ctx.moveTo(-36, -150);
        ctx.quadraticCurveTo(0, -132, 36, -150); // neckline
        ctx.lineTo(95, -132); // right shoulder
        ctx.lineTo(138, -58); // right sleeve outer
        ctx.lineTo(106, -42); // right sleeve cuff
        ctx.lineTo(80, -88); // right underarm
        ctx.lineTo(74, 145); // right hem
        ctx.quadraticCurveTo(0, 155, -74, 145); // bottom hem
        ctx.lineTo(-80, -88); // left underarm
        ctx.lineTo(-106, -42); // left sleeve cuff
        ctx.lineTo(-138, -58); // left sleeve outer
        ctx.lineTo(-95, -132); // left shoulder
        ctx.closePath();
        ctx.stroke();

        // Center placket / measurement axis
        ctx.strokeStyle = "rgba(217, 119, 6, 0.35)";
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(0, -138);
        ctx.lineTo(0, 148);
        ctx.moveTo(-76, -32);
        ctx.lineTo(76, -32); // chest line
        ctx.moveTo(-72, 42);
        ctx.lineTo(72, 42); // waist line
        ctx.stroke();
        ctx.restore();
      }

      if (baseImg && baseImg.naturalWidth > 0 && baseImg.naturalHeight > 0) {
        const pad = 12;
        const availW = Math.max(20, width - pad * 2);
        const availH = Math.max(20, height - pad * 2);
        const scale = Math.min(availW / baseImg.naturalWidth, availH / baseImg.naturalHeight);
        const drawW = baseImg.naturalWidth * scale;
        const drawH = baseImg.naturalHeight * scale;
        const drawX = (width - drawW) / 2;
        const drawY = (height - drawH) / 2;
        ctx.drawImage(baseImg, drawX, drawY, drawW, drawH);
      }

      ctx.restore();
    },
    []
  );

  const resizeCanvases = useCallback(() => {
    const container = containerRef.current;
    const bgCanvas = bgCanvasRef.current;
    const inkCanvas = inkCanvasRef.current;
    const previewCanvas = previewCanvasRef.current;
    if (!container || !bgCanvas || !inkCanvas || !previewCanvas) return;

    const width = container.clientWidth;
    const height = container.clientHeight;
    if (width <= 0 || height <= 0) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    const pixelW = Math.round(width * dpr);
    const pixelH = Math.round(height * dpr);

    if (
      bgCanvas.width === pixelW &&
      bgCanvas.height === pixelH &&
      canvasSizeRef.current.width === width &&
      canvasSizeRef.current.height === height
    ) {
      return;
    }

    // Preserve existing ink content across resizes
    let preservedInk: HTMLCanvasElement | null = null;
    if (inkCanvas.width > 0 && inkCanvas.height > 0 && historyRef.current.length > 1) {
      preservedInk = document.createElement("canvas");
      preservedInk.width = inkCanvas.width;
      preservedInk.height = inkCanvas.height;
      const pCtx = preservedInk.getContext("2d");
      pCtx?.drawImage(inkCanvas, 0, 0);
    }

    canvasSizeRef.current = { width, height, dpr };

    [bgCanvas, inkCanvas, previewCanvas].forEach((c) => {
      c.width = pixelW;
      c.height = pixelH;
    });

    const inkCtx = inkCanvas.getContext("2d", { willReadFrequently: true });
    if (inkCtx) {
      inkCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
      inkCtx.lineCap = "round";
      inkCtx.lineJoin = "round";
      if (preservedInk) {
        inkCtx.drawImage(preservedInk, 0, 0, width, height);
      }
    }

    const previewCtx = previewCanvas.getContext("2d");
    if (previewCtx) {
      previewCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
      previewCtx.lineCap = "round";
      previewCtx.lineJoin = "round";
    }

    drawBackgroundLayer(template, loadedImgRef.current);

    if (historyRef.current.length === 0) {
      pushHistory();
    } else if (preservedInk) {
      pushHistory();
    }
  }, [drawBackgroundLayer, pushHistory, template]);

  // Reset state when modal opens
  useEffect(() => {
    if (!isOpen) {
      activePointerIdRef.current = null;
      pointsRef.current = [];
      shapeStartRef.current = null;
      setTextOverlay(null);
      return;
    }

    const nextTpl = initialImage ? "plain" : defaultTemplate;
    setTemplate(nextTpl);
    setColor(nextTpl === "dark" ? "#ffffff" : "#0f172a");
    setTool("pen");
    setShowTemplates(false);
    historyRef.current = [];
    historyIndexRef.current = -1;
    loadedImgRef.current = null;
    setHasStrokes(Boolean(initialImage));
    setCanUndo(false);
    setCanRedo(false);

    if (initialImage) {
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.onload = () => {
        loadedImgRef.current = img;
        drawBackgroundLayer(nextTpl, img);
      };
      img.src = initialImage;
    }

    const timer = setTimeout(resizeCanvases, 60);
    return () => clearTimeout(timer);
  }, [isOpen, initialImage, defaultTemplate, drawBackgroundLayer, resizeCanvases]);

  // Observe container resizes (orientation changes / mobile URL bar collapse)
  useEffect(() => {
    if (!isOpen || !containerRef.current) return;
    const observer = new ResizeObserver(() => {
      resizeCanvases();
    });
    observer.observe(containerRef.current);
    return () => observer.disconnect();
  }, [isOpen, resizeCanvases]);

  // Re-render background layer whenever template changes (without touching ink!)
  useEffect(() => {
    if (!isOpen) return;
    drawBackgroundLayer(template, loadedImgRef.current);
  }, [isOpen, template, drawBackgroundLayer]);

  const handleUndo = useCallback(() => {
    if (historyIndexRef.current <= 0) return;
    const inkCanvas = inkCanvasRef.current;
    const ctx = inkCanvas?.getContext("2d", { willReadFrequently: true });
    if (!inkCanvas || !ctx) return;

    playClick();
    hapticSelectionChanged();
    historyIndexRef.current -= 1;
    const snap = historyRef.current[historyIndexRef.current];
    if (snap) {
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.putImageData(snap, 0, 0);
      ctx.restore();
    }
    syncHistoryFlags();
  }, [syncHistoryFlags]);

  const handleRedo = useCallback(() => {
    if (historyIndexRef.current >= historyRef.current.length - 1) return;
    const inkCanvas = inkCanvasRef.current;
    const ctx = inkCanvas?.getContext("2d", { willReadFrequently: true });
    if (!inkCanvas || !ctx) return;

    playClick();
    hapticSelectionChanged();
    historyIndexRef.current += 1;
    const snap = historyRef.current[historyIndexRef.current];
    if (snap) {
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.putImageData(snap, 0, 0);
      ctx.restore();
    }
    syncHistoryFlags();
  }, [syncHistoryFlags]);

  const drawShapeOnCtx = (
    ctx: CanvasRenderingContext2D,
    shapeTool: SketchTool,
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    strokeColor: string,
    width: number
  ) => {
    ctx.save();
    ctx.strokeStyle = strokeColor;
    ctx.fillStyle = strokeColor;
    ctx.lineWidth = width;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = "source-over";

    if (shapeTool === "line") {
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
    } else if (shapeTool === "arrow") {
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
      const angle = Math.atan2(y2 - y1, x2 - x1);
      const headLen = Math.max(12, width * 3.2);
      ctx.beginPath();
      ctx.moveTo(x2, y2);
      ctx.lineTo(
        x2 - headLen * Math.cos(angle - Math.PI / 6),
        y2 - headLen * Math.sin(angle - Math.PI / 6)
      );
      ctx.moveTo(x2, y2);
      ctx.lineTo(
        x2 - headLen * Math.cos(angle + Math.PI / 6),
        y2 - headLen * Math.sin(angle + Math.PI / 6)
      );
      ctx.stroke();
    } else if (shapeTool === "rect") {
      ctx.strokeRect(
        Math.min(x1, x2),
        Math.min(y1, y2),
        Math.abs(x2 - x1),
        Math.abs(y2 - y1)
      );
    } else if (shapeTool === "circle") {
      const cx = (x1 + x2) / 2;
      const cy = (y1 + y2) / 2;
      const rx = Math.abs(x2 - x1) / 2;
      const ry = Math.abs(y2 - y1) / 2;
      ctx.beginPath();
      ctx.ellipse(cx, cy, Math.max(1, rx), Math.max(1, ry), 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  };

  const getPointerCoords = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = inkCanvasRef.current;
    if (!canvas) return { x: 0, y: 0, pressure: 0.5 };
    const rect = canvas.getBoundingClientRect();
    return {
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
      pressure: e.pointerType === "pen" && e.pressure > 0 ? e.pressure : 0.5,
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (activePointerIdRef.current !== null) return;
    if (e.button !== 0 && e.pointerType === "mouse") return;
    e.preventDefault();

    const pt = getPointerCoords(e);

    if (tool === "text") {
      setTextOverlay({ x: pt.x, y: pt.y, value: "" });
      setTimeout(() => textInputRef.current?.focus(), 40);
      return;
    }

    activePointerIdRef.current = e.pointerId;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {}

    if (tool === "line" || tool === "arrow" || tool === "rect" || tool === "circle") {
      shapeStartRef.current = { x: pt.x, y: pt.y };
      return;
    }

    pointsRef.current = [pt];
    const inkCtx = inkCanvasRef.current?.getContext("2d", {
      willReadFrequently: true,
    });
    if (!inkCtx) return;

    inkCtx.save();
    inkCtx.beginPath();
    inkCtx.arc(
      pt.x,
      pt.y,
      (tool === "highlighter" ? lineWidth * 2.2 : tool === "eraser" ? lineWidth * 2 : lineWidth) / 2,
      0,
      Math.PI * 2
    );
    if (tool === "eraser") {
      inkCtx.globalCompositeOperation = "destination-out";
      inkCtx.fillStyle = "rgba(0,0,0,1)";
    } else if (tool === "highlighter") {
      inkCtx.globalCompositeOperation = "source-over";
      inkCtx.globalAlpha = 0.28;
      inkCtx.fillStyle = color;
    } else {
      inkCtx.globalCompositeOperation = "source-over";
      inkCtx.fillStyle = color;
    }
    inkCtx.fill();
    inkCtx.restore();
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (activePointerIdRef.current !== e.pointerId) return;
    e.preventDefault();

    const pt = getPointerCoords(e);

    if (
      (tool === "line" || tool === "arrow" || tool === "rect" || tool === "circle") &&
      shapeStartRef.current
    ) {
      const previewCanvas = previewCanvasRef.current;
      const pCtx = previewCanvas?.getContext("2d");
      if (previewCanvas && pCtx) {
        const { width, height } = canvasSizeRef.current;
        pCtx.clearRect(0, 0, width, height);
        drawShapeOnCtx(
          pCtx,
          tool,
          shapeStartRef.current.x,
          shapeStartRef.current.y,
          pt.x,
          pt.y,
          color,
          lineWidth
        );
      }
      return;
    }

    const pts = pointsRef.current;
    pts.push(pt);
    const inkCtx = inkCanvasRef.current?.getContext("2d", {
      willReadFrequently: true,
    });
    if (!inkCtx || pts.length < 2) return;

    const len = pts.length;
    const p0 = len >= 3 ? pts[len - 3] : pts[len - 2];
    const p1 = pts[len - 2];
    const p2 = pts[len - 1];

    const mid1 = { x: (p0.x + p1.x) / 2, y: (p0.y + p1.y) / 2 };
    const mid2 = { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 };

    inkCtx.save();
    inkCtx.lineCap = "round";
    inkCtx.lineJoin = "round";
    if (tool === "eraser") {
      inkCtx.globalCompositeOperation = "destination-out";
      inkCtx.strokeStyle = "rgba(0,0,0,1)";
      inkCtx.lineWidth = Math.max(10, lineWidth * 2.2);
    } else if (tool === "highlighter") {
      inkCtx.globalCompositeOperation = "source-over";
      inkCtx.globalAlpha = 0.28;
      inkCtx.strokeStyle = color;
      inkCtx.lineWidth = Math.max(12, lineWidth * 2.4);
    } else {
      inkCtx.globalCompositeOperation = "source-over";
      inkCtx.strokeStyle = color;
      const pressureFactor =
        e.pointerType === "pen" ? 0.55 + pt.pressure * 0.9 : 1;
      inkCtx.lineWidth = Math.max(1.2, lineWidth * pressureFactor);
    }

    inkCtx.beginPath();
    if (len === 2) {
      inkCtx.moveTo(p1.x, p1.y);
      inkCtx.lineTo(p2.x, p2.y);
    } else {
      inkCtx.moveTo(mid1.x, mid1.y);
      inkCtx.quadraticCurveTo(p1.x, p1.y, mid2.x, mid2.y);
    }
    inkCtx.stroke();
    inkCtx.restore();
  };

  const handlePointerUpOrCancel = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (activePointerIdRef.current !== e.pointerId) return;
    activePointerIdRef.current = null;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {}

    if (
      (tool === "line" || tool === "arrow" || tool === "rect" || tool === "circle") &&
      shapeStartRef.current
    ) {
      const pt = getPointerCoords(e);
      const previewCanvas = previewCanvasRef.current;
      const pCtx = previewCanvas?.getContext("2d");
      if (pCtx) {
        const { width, height } = canvasSizeRef.current;
        pCtx.clearRect(0, 0, width, height);
      }
      const inkCtx = inkCanvasRef.current?.getContext("2d", {
        willReadFrequently: true,
      });
      if (inkCtx) {
        drawShapeOnCtx(
          inkCtx,
          tool,
          shapeStartRef.current.x,
          shapeStartRef.current.y,
          pt.x,
          pt.y,
          color,
          lineWidth
        );
      }
      shapeStartRef.current = null;
      pushHistory();
      return;
    }

    if (pointsRef.current.length > 0) {
      pointsRef.current = [];
      pushHistory();
    }
  };

  const commitTextOverlay = () => {
    if (!textOverlay) return;
    const val = textOverlay.value.trim();
    if (!val) {
      setTextOverlay(null);
      return;
    }
    const inkCtx = inkCanvasRef.current?.getContext("2d", {
      willReadFrequently: true,
    });
    if (inkCtx) {
      const fontSize = Math.max(16, Math.min(34, 13 + lineWidth * 1.1));
      inkCtx.save();
      inkCtx.font = `700 ${fontSize}px Cairo, system-ui, sans-serif`;
      inkCtx.fillStyle = color;
      inkCtx.textBaseline = "middle";
      inkCtx.textAlign = "center";
      inkCtx.fillText(val, textOverlay.x, textOverlay.y);
      inkCtx.restore();
      pushHistory();
      playClick();
      hapticImpactLight();
    }
    setTextOverlay(null);
  };

  const clearCanvas = () => {
    const inkCanvas = inkCanvasRef.current;
    const ctx = inkCanvas?.getContext("2d", { willReadFrequently: true });
    if (!inkCanvas || !ctx) return;
    playClick();
    hapticImpactLight();
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, inkCanvas.width, inkCanvas.height);
    ctx.restore();
    pushHistory();
  };

  const handleSave = async () => {
    const bgCanvas = bgCanvasRef.current;
    const inkCanvas = inkCanvasRef.current;
    if (!bgCanvas || !inkCanvas) return;

    setIsSaving(true);
    playClick();
    try {
      const exportCanvas = document.createElement("canvas");
      exportCanvas.width = bgCanvas.width;
      exportCanvas.height = bgCanvas.height;
      const exCtx = exportCanvas.getContext("2d");
      if (!exCtx) throw new Error("Export context unavailable");

      exCtx.drawImage(bgCanvas, 0, 0);
      exCtx.drawImage(inkCanvas, 0, 0);

      const blob = await new Promise<Blob | null>((resolve) =>
        exportCanvas.toBlob(resolve, "image/png", 0.95)
      );
      if (!blob) throw new Error("Failed to encode PNG");

      const file = new File([blob], `sketch_${Date.now()}.png`, {
        type: "image/png",
      });
      const savedPath = await saveImage(file as any);
      playSuccess();
      hapticNotificationSuccess();
      onSave(savedPath);
      onClose();
    } catch (e) {
      console.error(e);
      showDialog({
        title: "خطأ",
        message: "فشل حفظ الرسمة، يرجى المحاولة مرة أخرى.",
        variant: "danger",
      });
    } finally {
      setIsSaving(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-[200] bg-slate-950 flex flex-col animate-slide-up select-none"
      dir="rtl"
    >
      {/* Top Bar */}
      <header className="bg-slate-900 px-3 sm:px-5 py-3 pt-[calc(0.75rem+env(safe-area-inset-top))] border-b border-slate-800 flex items-center justify-between gap-2 shrink-0 text-white z-20">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={() => {
              playCancel();
              onClose();
            }}
            className="w-10 h-10 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white flex items-center justify-center transition shrink-0"
            title="إغلاق"
            aria-label="إغلاق"
          >
            <X size={20} />
          </button>
          <div className="min-w-0">
            <h3 className="font-black text-sm sm:text-base flex items-center gap-2 truncate">
              <PenTool size={17} className="text-amber-400 shrink-0" />
              <span className="truncate">{title}</span>
            </h3>
            <p className="text-[10px] text-slate-400 hidden sm:block">
              ارسم باللمس أو القلم أو أضف أشكال ومقاسات ثم اضغط حفظ
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <button
            type="button"
            onClick={handleUndo}
            disabled={!canUndo}
            className="w-9 h-9 rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-35 text-slate-200 flex items-center justify-center transition"
            title="تراجع"
            aria-label="تراجع"
          >
            <Undo2 size={18} />
          </button>
          <button
            type="button"
            onClick={handleRedo}
            disabled={!canRedo}
            className="w-9 h-9 rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-35 text-slate-200 flex items-center justify-center transition"
            title="إعادة"
            aria-label="إعادة"
          >
            <Redo2 size={18} />
          </button>
          <button
            type="button"
            onClick={() => setShowTemplates((v) => !v)}
            className={`px-2.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 transition border ${
              showTemplates
                ? "bg-amber-500 text-slate-950 border-amber-400"
                : "bg-slate-800 text-slate-200 border-slate-700 hover:bg-slate-700"
            }`}
            title="نوع الورق / القالب"
          >
            <Layers size={15} />
            <span className="hidden sm:inline">الورقة</span>
          </button>
          <button
            type="button"
            onClick={handleSave}
            disabled={isSaving}
            className="px-4 sm:px-5 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 font-black text-xs sm:text-sm flex items-center gap-1.5 transition shadow-lg shadow-amber-500/20 disabled:opacity-50"
          >
            {isSaving ? (
              <>
                <Loader2 size={16} className="animate-spin" />
                <span>جاري الحفظ...</span>
              </>
            ) : (
              <>
                <Check size={17} />
                <span>حفظ</span>
              </>
            )}
          </button>
        </div>
      </header>

      {/* Template Selector Strip */}
      {showTemplates && (
        <div className="bg-slate-900/95 border-b border-slate-800 px-4 py-2.5 flex items-center gap-2 overflow-x-auto no-scrollbar shrink-0 z-20">
          <span className="text-[11px] font-bold text-slate-400 shrink-0">
            قالب الخلفية:
          </span>
          {TEMPLATES.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => {
                playClick();
                hapticSelectionChanged();
                setTemplate(t.id);
                if (t.id === "dark" && color === "#0f172a") {
                  setColor("#ffffff");
                } else if (t.id !== "dark" && color === "#ffffff") {
                  setColor("#0f172a");
                }
                setShowTemplates(false);
              }}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition border ${
                template === t.id
                  ? "bg-amber-500 text-slate-950 border-amber-400"
                  : "bg-slate-800 text-slate-300 border-slate-700 hover:bg-slate-700"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      )}

      {/* Multi-Layer High-DPI Canvas Surface */}
      <div
        ref={containerRef}
        className="flex-1 relative overflow-hidden bg-slate-200 dark:bg-slate-950 touch-none"
      >
        <canvas
          ref={bgCanvasRef}
          className="absolute inset-0 w-full h-full block pointer-events-none"
        />
        <canvas
          ref={inkCanvasRef}
          className={`absolute inset-0 w-full h-full block touch-none ${
            tool === "text" ? "cursor-text" : "cursor-crosshair"
          }`}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUpOrCancel}
          onPointerCancel={handlePointerUpOrCancel}
        />
        <canvas
          ref={previewCanvasRef}
          className="absolute inset-0 w-full h-full block pointer-events-none"
        />

        {/* Floating Text Annotation Box */}
        {textOverlay && (
          <div
            className="absolute z-30 -translate-x-1/2 -translate-y-1/2 flex items-center gap-1.5 bg-slate-900/95 p-1.5 rounded-2xl border border-amber-500/60 shadow-2xl"
            style={{
              left: `${Math.min(
                Math.max(textOverlay.x, 110),
                Math.max(110, (canvasSizeRef.current.width || 320) - 110)
              )}px`,
              top: `${Math.min(
                Math.max(textOverlay.y, 34),
                Math.max(34, (canvasSizeRef.current.height || 320) - 34)
              )}px`,
            }}
          >
            <input
              ref={textInputRef}
              type="text"
              value={textOverlay.value}
              onChange={(e) =>
                setTextOverlay((prev) =>
                  prev ? { ...prev, value: e.target.value } : null
                )
              }
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  commitTextOverlay();
                } else if (e.key === "Escape") {
                  setTextOverlay(null);
                }
              }}
              placeholder="اكتب مقاساً أو ملاحظة..."
              className="w-40 sm:w-48 px-2.5 py-1.5 rounded-xl bg-slate-800 text-white text-xs font-bold outline-none border border-slate-700 focus:border-amber-400"
            />
            <button
              type="button"
              onClick={commitTextOverlay}
              className="w-8 h-8 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 flex items-center justify-center shrink-0"
              title="إدراج النص"
            >
              <Check size={15} />
            </button>
            <button
              type="button"
              onClick={() => setTextOverlay(null)}
              className="w-8 h-8 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 flex items-center justify-center shrink-0"
              title="إلغاء"
            >
              <X size={15} />
            </button>
          </div>
        )}
      </div>

      {/* Bottom Studio Toolbar */}
      <footer className="bg-slate-900 border-t border-slate-800 px-3 py-2.5 pb-[calc(0.75rem+env(safe-area-inset-bottom))] shrink-0 z-20 space-y-2.5">
        <div className="max-w-5xl mx-auto flex flex-col gap-2.5">
          {/* Row 1: Tools + Clear */}
          <div className="flex items-center justify-between gap-2 overflow-x-auto no-scrollbar">
            <div className="flex items-center gap-1 bg-slate-800/90 p-1 rounded-2xl border border-slate-700/70 shrink-0">
              {(
                [
                  { id: "pen", label: "قلم", icon: PenTool },
                  { id: "highlighter", label: "تظليل", icon: Highlighter },
                  { id: "eraser", label: "ممحاة", icon: Eraser },
                  { id: "line", label: "خط", icon: Minus },
                  { id: "arrow", label: "سهم", icon: ArrowUpRight },
                  { id: "rect", label: "مربع", icon: Square },
                  { id: "circle", label: "دائرة", icon: Circle },
                  { id: "text", label: "نص", icon: Type },
                ] as const
              ).map((item) => {
                const Icon = item.icon;
                const active = tool === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      playClick();
                      hapticSelectionChanged();
                      setTool(item.id);
                    }}
                    title={item.label}
                    className={`px-2.5 py-2 rounded-xl text-[11px] font-bold flex items-center gap-1.5 transition whitespace-nowrap ${
                      active
                        ? "bg-amber-500 text-slate-950 shadow-sm"
                        : "text-slate-300 hover:bg-slate-700/70 hover:text-white"
                    }`}
                  >
                    <Icon size={16} />
                    <span className="hidden md:inline">{item.label}</span>
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={clearCanvas}
              disabled={!hasStrokes && historyIndexRef.current <= 0}
              className="px-3 py-2 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-rose-400 text-xs font-bold flex items-center gap-1.5 shrink-0 transition disabled:opacity-40"
              title="مسح الرسمة (يمكن التراجع)"
            >
              <Trash2 size={15} />
              <span className="hidden sm:inline">مسح الكل</span>
            </button>
          </div>

          {/* Row 2: Stroke Width + Colors */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            {/* Widths */}
            <div className="flex items-center gap-1 bg-slate-800/90 p-1 rounded-xl border border-slate-700/70">
              {WIDTHS.map((w) => (
                <button
                  key={w}
                  type="button"
                  onClick={() => {
                    playClick();
                    setLineWidth(w);
                  }}
                  title={`سمك الخط ${w}`}
                  className={`w-8 h-8 rounded-lg flex items-center justify-center transition ${
                    lineWidth === w
                      ? "bg-amber-500/25 ring-1 ring-amber-400"
                      : "hover:bg-slate-700"
                  }`}
                >
                  <span
                    className="rounded-full bg-white block"
                    style={{
                      width: Math.min(18, Math.max(3, w)),
                      height: Math.min(18, Math.max(3, w)),
                    }}
                  />
                </button>
              ))}
            </div>

            {/* Colors */}
            <div className="flex items-center gap-1.5 bg-slate-800/90 px-2 py-1 rounded-xl border border-slate-700/70 overflow-x-auto no-scrollbar">
              {COLORS.map((c) => {
                const selected = color === c.color && tool !== "eraser";
                return (
                  <button
                    key={c.color}
                    type="button"
                    onClick={() => {
                      playClick();
                      setColor(c.color);
                      if (tool === "eraser") setTool("pen");
                    }}
                    title={c.label}
                    className={`w-7 h-7 rounded-full border-2 transition transform active:scale-95 shrink-0 ${
                      selected
                        ? "border-amber-400 scale-110 ring-2 ring-amber-400/40"
                        : "border-slate-600"
                    }`}
                    style={{ backgroundColor: c.color }}
                  />
                );
              })}

              <label
                className="w-7 h-7 rounded-full border border-slate-600 bg-slate-700 hover:bg-slate-600 flex items-center justify-center cursor-pointer shrink-0 text-slate-200 relative overflow-hidden"
                title="لون مخصص"
              >
                <Palette size={13} />
                <input
                  type="color"
                  value={color}
                  onChange={(e) => {
                    setColor(e.target.value);
                    if (tool === "eraser") setTool("pen");
                  }}
                  className="opacity-0 absolute inset-0 w-full h-full cursor-pointer"
                />
              </label>
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
};

export default SketchPad;
