import React, { useEffect, useRef, useState, useCallback } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Download,
  Eye,
  ImageOff,
  Maximize2,
  Minimize2,
  MessageCircle,
  RotateCcw,
  Share2,
  SlidersHorizontal,
  Star,
  Trash2,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { GalleryItem } from "../../types";
import { playClick } from "../../services/audioService";
import {
  downloadGalleryImage,
  isValidGalleryImageSrc,
  resolveGalleryItemImage,
  shareGalleryImageNativeOrWeb,
} from "../../services/galleryStudioService";

interface GalleryLightboxProps {
  items: GalleryItem[];
  viewerIndex: number | null;
  onChangeIndex: (index: number | null) => void;
  onEdit: (item: GalleryItem) => void;
  onDelete: (item: GalleryItem) => void;
  onWhatsApp: (item: GalleryItem) => void;
  onToggleFavorite: (item: GalleryItem) => void;
  onToast: (text: string, tone?: "success" | "info" | "error") => void;
}

export const GalleryLightbox: React.FC<GalleryLightboxProps> = ({
  items,
  viewerIndex,
  onChangeIndex,
  onEdit,
  onDelete,
  onWhatsApp,
  onToggleFavorite,
  onToast,
}) => {
  const [zoomScale, setZoomScale] = useState(1);
  const [panOffset, setPanOffset] = useState({ x: 0, y: 0 });
  const [swipeDeltaX, setSwipeDeltaX] = useState(0);
  const [isSwiping, setIsSwiping] = useState(false);
  const [compareOriginal, setCompareOriginal] = useState(false);
  const [imgLoadFailed, setImgLoadFailed] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const thumbnailRefs = useRef<(HTMLButtonElement | null)[]>([]);

  const gestureRef = useRef<{
    mode: "none" | "pan" | "swipe" | "pinch";
    startX: number;
    startY: number;
    lastX: number;
    lastY: number;
    startTime: number;
    swipeDx: number;
    isSwiping: boolean;
    startPanX: number;
    startPanY: number;
    initialPinchDist: number;
    initialPinchScale: number;
    lastTapAt: number;
  }>({
    mode: "none",
    startX: 0,
    startY: 0,
    lastX: 0,
    lastY: 0,
    startTime: 0,
    swipeDx: 0,
    isSwiping: false,
    startPanX: 0,
    startPanY: 0,
    initialPinchDist: 0,
    initialPinchScale: 1,
    lastTapAt: 0,
  });

  const currentItem =
    viewerIndex !== null && items[viewerIndex] ? items[viewerIndex] : null;

  // Reset viewport state when index changes
  useEffect(() => {
    setZoomScale(1);
    setPanOffset({ x: 0, y: 0 });
    setSwipeDeltaX(0);
    setIsSwiping(false);
    setCompareOriginal(false);
    setImgLoadFailed(false);
  }, [viewerIndex, currentItem?.id]);

  // Scroll active thumbnail into center smoothly
  useEffect(() => {
    if (viewerIndex !== null && thumbnailRefs.current[viewerIndex]) {
      thumbnailRefs.current[viewerIndex]?.scrollIntoView({
        behavior: "smooth",
        inline: "center",
        block: "nearest",
      });
    }
  }, [viewerIndex]);

  // Fullscreen toggle
  const toggleFullscreen = useCallback(async () => {
    try {
      if (!document.fullscreenElement) {
        await containerRef.current?.requestFullscreen?.();
        setIsFullscreen(true);
      } else {
        await document.exitFullscreen?.();
        setIsFullscreen(false);
      }
    } catch {}
  }, []);

  useEffect(() => {
    const handleFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener("fullscreenchange", handleFsChange);
    return () => {
      document.removeEventListener("fullscreenchange", handleFsChange);
    };
  }, []);

  // Keyboard navigation within lightbox
  useEffect(() => {
    if (viewerIndex === null) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "ArrowRight") {
        e.preventDefault();
        if (viewerIndex > 0) {
          onChangeIndex(viewerIndex - 1);
        }
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        if (viewerIndex < items.length - 1) {
          onChangeIndex(viewerIndex + 1);
        }
      } else if (e.key === "+" || e.key === "=") {
        e.preventDefault();
        setZoomScale((z) => Math.min(4, +(z + 0.35).toFixed(2)));
      } else if (e.key === "-") {
        e.preventDefault();
        setZoomScale((z) => {
          const next = Math.max(1, +(z - 0.35).toFixed(2));
          if (next === 1) setPanOffset({ x: 0, y: 0 });
          return next;
        });
      } else if (e.key === "0") {
        e.preventDefault();
        setZoomScale(1);
        setPanOffset({ x: 0, y: 0 });
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [viewerIndex, items.length, onChangeIndex]);

  if (!currentItem || viewerIndex === null) return null;

  const hasSeparateOriginal =
    isValidGalleryImageSrc(currentItem.originalImage) &&
    isValidGalleryImageSrc(currentItem.processedImage) &&
    currentItem.originalImage !== currentItem.processedImage;

  const displaySrc =
    compareOriginal && hasSeparateOriginal
      ? currentItem.originalImage
      : resolveGalleryItemImage(currentItem);

  const clampPan = (x: number, y: number, scale: number) => {
    if (scale <= 1) return { x: 0, y: 0 };
    const stage = stageRef.current;
    const maxX = stage ? (stage.clientWidth * (scale - 1)) / 2 : 300;
    const maxY = stage ? (stage.clientHeight * (scale - 1)) / 2 : 300;
    return {
      x: Math.min(maxX, Math.max(-maxX, x)),
      y: Math.min(maxY, Math.max(-maxY, y)),
    };
  };

  const resetSwipeState = () => {
    gestureRef.current.swipeDx = 0;
    gestureRef.current.isSwiping = false;
    setIsSwiping(false);
    setSwipeDeltaX(0);
  };

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length === 2) {
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      gestureRef.current.mode = "pinch";
      gestureRef.current.initialPinchDist = Math.hypot(dx, dy);
      gestureRef.current.initialPinchScale = zoomScale;
      resetSwipeState();
      return;
    }
    if (e.touches.length === 1) {
      const now = Date.now();
      const t = e.touches[0];
      // Double tap to zoom
      if (now - gestureRef.current.lastTapAt < 280) {
        gestureRef.current.lastTapAt = 0;
        if (zoomScale > 1.05) {
          setZoomScale(1);
          setPanOffset({ x: 0, y: 0 });
        } else {
          setZoomScale(2.2);
          setPanOffset({ x: 0, y: 0 });
        }
        gestureRef.current.mode = "none";
        resetSwipeState();
        return;
      }
      gestureRef.current.lastTapAt = now;
      gestureRef.current.startX = t.clientX;
      gestureRef.current.startY = t.clientY;
      gestureRef.current.lastX = t.clientX;
      gestureRef.current.lastY = t.clientY;
      gestureRef.current.startTime = now;
      gestureRef.current.startPanX = panOffset.x;
      gestureRef.current.startPanY = panOffset.y;
      gestureRef.current.mode = zoomScale > 1.05 ? "pan" : "swipe";
      resetSwipeState();
    }
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (gestureRef.current.mode === "pinch" && e.touches.length === 2) {
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      const dist = Math.hypot(dx, dy);
      const ratio = dist / Math.max(1, gestureRef.current.initialPinchDist);
      const nextScale = Math.min(
        4,
        Math.max(1, +(gestureRef.current.initialPinchScale * ratio).toFixed(2))
      );
      setZoomScale(nextScale);
      if (nextScale <= 1.02) {
        setPanOffset({ x: 0, y: 0 });
      }
      return;
    }

    if (gestureRef.current.mode === "pan" && e.touches.length === 1) {
      const dx = e.touches[0].clientX - gestureRef.current.startX;
      const dy = e.touches[0].clientY - gestureRef.current.startY;
      setPanOffset(
        clampPan(
          gestureRef.current.startPanX + dx,
          gestureRef.current.startPanY + dy,
          zoomScale
        )
      );
      return;
    }

    // Touch swipe between photos (smooth finger tracking, zero vibration)
    if (
      gestureRef.current.mode === "swipe" &&
      e.touches.length === 1 &&
      zoomScale <= 1.05
    ) {
      const t = e.touches[0];
      const dx = t.clientX - gestureRef.current.startX;
      const dy = t.clientY - gestureRef.current.startY;
      gestureRef.current.lastX = t.clientX;
      gestureRef.current.lastY = t.clientY;

      if (gestureRef.current.isSwiping || (Math.abs(dx) > 8 && Math.abs(dx) > Math.abs(dy) * 0.9)) {
        gestureRef.current.isSwiping = true;
        // RTL rubber-band resistance: index 0 is on the right, last item is on the left
        const isAtStart = viewerIndex <= 0 && dx < 0;
        const isAtEnd = viewerIndex >= items.length - 1 && dx > 0;
        const resistedDx = isAtStart || isAtEnd ? dx * 0.3 : dx;
        gestureRef.current.swipeDx = resistedDx;
        setIsSwiping(true);
        setSwipeDeltaX(resistedDx);
      }
    }
  };

  const handleTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    if (gestureRef.current.mode === "swipe" && zoomScale <= 1.05) {
      const endTouch = e.changedTouches[0];
      const rawDx = endTouch
        ? endTouch.clientX - gestureRef.current.startX
        : gestureRef.current.lastX - gestureRef.current.startX;
      const rawDy = endTouch
        ? endTouch.clientY - gestureRef.current.startY
        : gestureRef.current.lastY - gestureRef.current.startY;
      const elapsed = Math.max(1, Date.now() - gestureRef.current.startTime);
      const isQuickFlick = elapsed < 280 && Math.abs(rawDx) >= 28;
      const passedDistance = Math.abs(rawDx) >= 45;
      const isHorizontal = Math.abs(rawDx) > Math.abs(rawDy) * 1.1;

      // Cancel double-tap if the user actually swiped
      if (Math.abs(rawDx) > 12 || Math.abs(rawDy) > 12) {
        gestureRef.current.lastTapAt = 0;
      }

      if (isHorizontal && (passedDistance || isQuickFlick)) {
        // RTL navigation matching thumbnail strip & keyboard arrows:
        // Swipe right (dx > 0) -> next image (+1) coming from the left
        // Swipe left (dx < 0) -> previous image (-1) coming from the right
        if (rawDx > 0 && viewerIndex < items.length - 1) {
          onChangeIndex(viewerIndex + 1);
        } else if (rawDx < 0 && viewerIndex > 0) {
          onChangeIndex(viewerIndex - 1);
        }
      }
    }

    if (e.touches.length === 0) {
      gestureRef.current.mode = "none";
      resetSwipeState();
    }
  };

  const handleTouchCancel = () => {
    gestureRef.current.mode = "none";
    resetSwipeState();
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    e.preventDefault();
    const delta = e.deltaY < 0 ? 0.25 : -0.25;
    setZoomScale((prev) => {
      const next = Math.min(4, Math.max(1, +(prev + delta).toFixed(2)));
      if (next <= 1) setPanOffset({ x: 0, y: 0 });
      else setPanOffset((p) => clampPan(p.x, p.y, next));
      return next;
    });
  };

  const handleMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (zoomScale <= 1.05) return;
    gestureRef.current.mode = "pan";
    gestureRef.current.startX = e.clientX;
    gestureRef.current.startY = e.clientY;
    gestureRef.current.startPanX = panOffset.x;
    gestureRef.current.startPanY = panOffset.y;
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (gestureRef.current.mode !== "pan" || zoomScale <= 1.05) return;
    const dx = e.clientX - gestureRef.current.startX;
    const dy = e.clientY - gestureRef.current.startY;
    setPanOffset(
      clampPan(
        gestureRef.current.startPanX + dx,
        gestureRef.current.startPanY + dy,
        zoomScale
      )
    );
  };

  const handleMouseUp = () => {
    gestureRef.current.mode = "none";
  };

  const handleDownload = async () => {
    playClick();
    const res = await downloadGalleryImage(currentItem);
    if (res.message) {
      onToast(res.message, res.saved ? "success" : "error");
    }
  };

  const handleShare = async () => {
    playClick();
    const ok = await shareGalleryImageNativeOrWeb(currentItem);
    if (!ok) {
      onToast("تعذر مشاركة هذه الصورة حالياً.", "error");
    }
  };

  return (
    <div
      ref={containerRef}
      className="fixed inset-0 z-[130] bg-slate-950/95 backdrop-blur-md flex flex-col select-none touch-none overscroll-none animate-fade-in"
      onClick={(e) => e.stopPropagation()}
    >
      {/* Top Viewer Toolbar */}
      <div className="px-3 sm:px-4 pt-[calc(0.75rem+env(safe-area-inset-top))] pb-3 flex flex-wrap items-center justify-between gap-2 border-b border-white/10 text-white shrink-0 bg-slate-950/80">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <h3 className="font-bold text-sm sm:text-base text-white truncate max-w-[200px] sm:max-w-md">
              {currentItem.title}
            </h3>
            {currentItem.isFavorite && (
              <span className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-400 bg-amber-400/15 px-2 py-0.5 rounded-full shrink-0">
                <Star className="w-3 h-3 fill-amber-400" />
                مفضلة
              </span>
            )}
          </div>
          <p className="text-xs text-slate-400 tabular-nums truncate mt-0.5">
            <span className="font-semibold text-amber-300">
              {viewerIndex + 1} / {items.length}
            </span>{" "}
            · {currentItem.category || "عمل تفصيل"}
            {currentItem.customerName ? ` · ${currentItem.customerName}` : ""}
            {compareOriginal ? " · (عرض الأصل)" : ""}
          </p>
        </div>

        {/* Toolbar Controls */}
        <div className="flex items-center flex-wrap gap-1.5 shrink-0">
          {/* Zoom Out */}
          <button
            type="button"
            onClick={() => {
              setZoomScale((z) => {
                const next = Math.max(1, +(z - 0.35).toFixed(2));
                if (next === 1) setPanOffset({ x: 0, y: 0 });
                return next;
              });
            }}
            disabled={zoomScale <= 1}
            title="تصغير (-)"
            className="min-w-[40px] min-h-[40px] rounded-xl bg-white/10 hover:bg-white/20 active:bg-white/30 disabled:opacity-30 flex items-center justify-center shrink-0 transition"
          >
            <ZoomOut className="w-4 h-4" />
          </button>

          {/* Zoom % */}
          <span className="px-1.5 text-xs font-bold tabular-nums text-amber-400 shrink-0 min-w-[42px] text-center">
            {Math.round(zoomScale * 100)}%
          </span>

          {/* Zoom In */}
          <button
            type="button"
            onClick={() =>
              setZoomScale((z) => Math.min(4, +(z + 0.35).toFixed(2)))
            }
            disabled={zoomScale >= 4}
            title="تكبير (+)"
            className="min-w-[40px] min-h-[40px] rounded-xl bg-white/10 hover:bg-white/20 active:bg-white/30 disabled:opacity-30 flex items-center justify-center shrink-0 transition"
          >
            <ZoomIn className="w-4 h-4" />
          </button>

          {/* Reset Zoom */}
          {zoomScale > 1 && (
            <button
              type="button"
              onClick={() => {
                setZoomScale(1);
                setPanOffset({ x: 0, y: 0 });
              }}
              title="إعادة الحجم الطبيعي"
              className="min-w-[40px] min-h-[40px] rounded-xl bg-white/10 hover:bg-white/20 flex items-center justify-center shrink-0 transition"
            >
              <RotateCcw className="w-4 h-4" />
            </button>
          )}

          {/* Fullscreen toggle */}
          <button
            type="button"
            onClick={() => void toggleFullscreen()}
            title={isFullscreen ? "إنهاء ملء الشاشة" : "ملء الشاشة"}
            className="hidden sm:flex min-w-[40px] min-h-[40px] rounded-xl bg-white/10 hover:bg-white/20 flex items-center justify-center shrink-0 transition"
          >
            {isFullscreen ? (
              <Minimize2 className="w-4 h-4" />
            ) : (
              <Maximize2 className="w-4 h-4" />
            )}
          </button>

          {/* Compare Original Button */}
          {hasSeparateOriginal && (
            <button
              type="button"
              onClick={() => {
                playClick();
                setCompareOriginal((v) => !v);
              }}
              className={`min-h-[40px] px-2.5 rounded-xl text-xs font-bold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition ${
                compareOriginal
                  ? "bg-amber-500 text-slate-950 font-extrabold"
                  : "bg-white/10 hover:bg-white/20 text-white"
              }`}
            >
              <Eye className="w-4 h-4 shrink-0" />
              <span className="hidden sm:inline">
                {compareOriginal ? "العودة للاستوديو" : "مقارنة بالأصل"}
              </span>
            </button>
          )}

          {/* Favorite Toggle (NO VIBRATION) */}
          <button
            type="button"
            onClick={() => {
              playClick();
              onToggleFavorite(currentItem);
            }}
            title={currentItem.isFavorite ? "إزالة من المفضلة" : "تمييز كمفضلة"}
            className={`min-w-[40px] min-h-[40px] rounded-xl flex items-center justify-center shrink-0 transition ${
              currentItem.isFavorite
                ? "bg-amber-500/25 text-amber-400"
                : "bg-white/10 hover:bg-white/20 text-white"
            }`}
          >
            <Star
              className={`w-4 h-4 ${currentItem.isFavorite ? "fill-amber-400" : ""}`}
            />
          </button>

          <div className="w-px h-6 bg-white/15 mx-0.5 hidden sm:block" />

          {/* WhatsApp */}
          <button
            type="button"
            onClick={() => onWhatsApp(currentItem)}
            className="min-h-[40px] px-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white text-xs font-bold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition"
          >
            <MessageCircle className="w-4 h-4 shrink-0" />
            <span className="hidden sm:inline">واتساب</span>
          </button>

          {/* Share */}
          <button
            type="button"
            onClick={() => void handleShare()}
            title="مشاركة الصورة"
            className="min-w-[40px] min-h-[40px] rounded-xl bg-white/10 hover:bg-white/20 flex items-center justify-center shrink-0 transition"
          >
            <Share2 className="w-4 h-4" />
          </button>

          {/* Download */}
          <button
            type="button"
            onClick={() => void handleDownload()}
            title="تنزيل الصورة"
            className="min-w-[40px] min-h-[40px] rounded-xl bg-white/10 hover:bg-white/20 flex items-center justify-center shrink-0 transition"
          >
            <Download className="w-4 h-4" />
          </button>

          {/* Edit Studio */}
          <button
            type="button"
            onClick={() => onEdit(currentItem)}
            title="تعديل في الاستوديو"
            className="min-w-[40px] min-h-[40px] rounded-xl bg-white/10 hover:bg-white/20 flex items-center justify-center shrink-0 transition"
          >
            <SlidersHorizontal className="w-4 h-4" />
          </button>

          {/* Delete */}
          <button
            type="button"
            onClick={() => {
              playClick();
              onDelete(currentItem);
            }}
            title="حذف الصورة"
            className="min-w-[40px] min-h-[40px] rounded-xl bg-rose-500/20 hover:bg-rose-500/35 text-rose-300 flex items-center justify-center shrink-0 transition"
          >
            <Trash2 className="w-4 h-4" />
          </button>

          {/* Close */}
          <button
            type="button"
            onClick={() => onChangeIndex(null)}
            title="إغلاق العرض"
            className="min-w-[40px] min-h-[40px] rounded-xl bg-white/15 hover:bg-white/25 flex items-center justify-center shrink-0 transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </div>

      {/* Interactive Main Stage Area */}
      <div
        ref={stageRef}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onTouchCancel={handleTouchCancel}
        onWheel={handleWheel}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={handleMouseUp}
        className="flex-1 relative overflow-hidden flex items-center justify-center touch-none select-none overscroll-none"
      >
        {/* Previous Image Button (Desktop only — mobile navigates by swiping) */}
        <button
          type="button"
          onClick={() => {
            if (viewerIndex > 0) {
              playClick();
              onChangeIndex(viewerIndex - 1);
            }
          }}
          disabled={viewerIndex <= 0}
          aria-label="الصورة السابقة"
          className="hidden md:flex absolute right-5 z-20 w-12 h-12 rounded-full bg-slate-900/80 hover:bg-slate-800 border border-white/20 text-white items-center justify-center disabled:opacity-20 transition shadow-xl backdrop-blur-md active:scale-95"
        >
          <ChevronRight className="w-7 h-7" />
        </button>

        {/* Display Image with interactive drag / pinch transform */}
        {displaySrc && !imgLoadFailed ? (
          <div
            className="relative flex items-center justify-center max-w-full max-h-full"
            style={{
              transform: `translate3d(${panOffset.x + (isSwiping ? swipeDeltaX : 0)}px, ${panOffset.y}px, 0) scale(${zoomScale})`,
              transition:
                isSwiping || gestureRef.current.mode !== "none"
                  ? "none"
                  : "transform 180ms cubic-bezier(0.2, 0, 0, 1)",
              opacity: isSwiping
                ? Math.max(0.75, 1 - Math.abs(swipeDeltaX) / 800)
                : 1,
            }}
          >
            <img
              src={displaySrc}
              alt={currentItem.title}
              draggable={false}
              referrerPolicy="no-referrer"
              onError={() => setImgLoadFailed(true)}
              className={`max-w-[94vw] max-h-[72vh] object-contain rounded-2xl shadow-2xl transition-opacity ${
                zoomScale > 1
                  ? "cursor-grab active:cursor-grabbing"
                  : "cursor-zoom-in"
              }`}
              onDoubleClick={() => {
                if (zoomScale > 1.05) {
                  setZoomScale(1);
                  setPanOffset({ x: 0, y: 0 });
                } else {
                  setZoomScale(2.2);
                }
              }}
            />
          </div>
        ) : (
          <div className="w-64 h-72 rounded-2xl bg-slate-900 border border-white/10 flex flex-col items-center justify-center text-center p-6 gap-3 text-slate-400">
            <ImageOff className="w-9 h-9 text-slate-500" />
            <p className="text-sm font-bold text-slate-200">
              {currentItem.title}
            </p>
            <p className="text-xs text-slate-400">
              ملف الصورة غير متوفر حالياً
            </p>
          </div>
        )}

        {/* Next Image Button (Desktop only — mobile navigates by swiping) */}
        <button
          type="button"
          onClick={() => {
            if (viewerIndex < items.length - 1) {
              playClick();
              onChangeIndex(viewerIndex + 1);
            }
          }}
          disabled={viewerIndex >= items.length - 1}
          aria-label="الصورة التالية"
          className="hidden md:flex absolute left-5 z-20 w-12 h-12 rounded-full bg-slate-900/80 hover:bg-slate-800 border border-white/20 text-white items-center justify-center disabled:opacity-20 transition shadow-xl backdrop-blur-md active:scale-95"
        >
          <ChevronLeft className="w-7 h-7" />
        </button>
      </div>

      {/* Bottom Thumbnail Strip & Notes */}
      <div className="px-3 sm:px-4 py-2.5 border-t border-white/10 bg-slate-950/90 flex flex-col items-center gap-2 shrink-0">
        {currentItem.notes?.trim() && (
          <p className="text-xs text-amber-200/90 bg-amber-500/10 border border-amber-500/20 rounded-xl px-3 py-1 max-w-2xl text-center truncate">
            {currentItem.notes}
          </p>
        )}

        <div className="flex items-center gap-2 overflow-x-auto max-w-full no-scrollbar py-0.5 touch-pan-x">
          {items.map((thumb, tIdx) => {
            const thumbSrc = resolveGalleryItemImage(thumb);
            const isActive = tIdx === viewerIndex;
            return (
              <button
                key={thumb.id}
                ref={(el) => {
                  thumbnailRefs.current[tIdx] = el;
                }}
                type="button"
                onClick={() => {
                  playClick();
                  onChangeIndex(tIdx);
                }}
                className={`w-12 h-14 rounded-xl overflow-hidden border-2 shrink-0 transition bg-slate-900 flex items-center justify-center relative ${
                  isActive
                    ? "border-amber-400 scale-105 shadow-md shadow-amber-500/20 opacity-100"
                    : "border-transparent opacity-50 hover:opacity-85"
                }`}
              >
                {thumbSrc ? (
                  <img
                    src={thumbSrc}
                    alt={thumb.title}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <ImageOff className="w-4 h-4 text-slate-600" />
                )}
                {thumb.isFavorite && (
                  <div className="absolute top-0.5 right-0.5 w-2 h-2 rounded-full bg-amber-400" />
                )}
              </button>
            );
          })}
        </div>

        <p className="text-[11px] text-slate-400 text-center flex items-center gap-2">
          <span>اسحب للتمرير بين الصور بسلاسة</span>
          <span>·</span>
          <span>تكبير باللمس المزدوج أو بإصبعين</span>
        </p>
      </div>
    </div>
  );
};
