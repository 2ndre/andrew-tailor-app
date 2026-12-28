import React, { useEffect, useRef, useState, useCallback } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Download,
  Eye,
  ImageOff,
  ImagePlus,
  Layers,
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
  getGalleryItemImageCount,
  getGalleryItemImages,
  isValidGalleryImageSrc,
  resolveGalleryItemImage,
  shareGalleryImagesBatchNativeOrWeb,
} from "../../services/galleryStudioService";

interface GalleryLightboxProps {
  items: GalleryItem[];
  viewerIndex: number | null;
  onChangeIndex: (index: number | null) => void;
  onEdit: (item: GalleryItem, subImageId?: string | null) => void;
  onDelete: (item: GalleryItem) => void;
  onAddPhotosToModel?: (item: GalleryItem) => void;
  onDeleteSubImage?: (item: GalleryItem, subImageId: string) => void;
  onSetPrimarySubImage?: (item: GalleryItem, subImageId: string) => void;
  onWhatsApp: (item: GalleryItem, onlySlideId?: string) => void;
  onToggleFavorite: (item: GalleryItem) => void;
  onToast: (text: string, tone?: "success" | "info" | "error") => void;
}

export const GalleryLightbox: React.FC<GalleryLightboxProps> = ({
  items,
  viewerIndex,
  onChangeIndex,
  onEdit,
  onDelete,
  onAddPhotosToModel,
  onDeleteSubImage,
  onSetPrimarySubImage,
  onWhatsApp,
  onToggleFavorite,
  onToast,
}) => {
  const [subIndex, setSubIndex] = useState(0);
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
  const currentSlides = currentItem ? getGalleryItemImages(currentItem) : [];
  const safeSubIndex =
    currentSlides.length > 0 ? Math.min(subIndex, currentSlides.length - 1) : 0;
  const currentSlide = currentSlides[safeSubIndex] || null;

  // Reset subIndex when model changes
  useEffect(() => {
    setSubIndex(0);
  }, [currentItem?.id]);

  // Clamp subIndex if sub-image deleted
  useEffect(() => {
    if (currentSlides.length > 0 && subIndex >= currentSlides.length) {
      setSubIndex(Math.max(0, currentSlides.length - 1));
    }
  }, [currentSlides.length, subIndex]);

  // Reset viewport state when index or sub-image changes
  useEffect(() => {
    setZoomScale(1);
    setPanOffset({ x: 0, y: 0 });
    setSwipeDeltaX(0);
    setIsSwiping(false);
    setCompareOriginal(false);
    setImgLoadFailed(false);
  }, [viewerIndex, currentItem?.id, safeSubIndex]);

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

  const goPrevSlide = useCallback(() => {
    if (viewerIndex === null) return;
    if (safeSubIndex > 0) {
      setSubIndex(safeSubIndex - 1);
    } else if (viewerIndex > 0) {
      onChangeIndex(viewerIndex - 1);
    }
  }, [viewerIndex, safeSubIndex, onChangeIndex]);

  const goNextSlide = useCallback(() => {
    if (viewerIndex === null) return;
    if (safeSubIndex < currentSlides.length - 1) {
      setSubIndex(safeSubIndex + 1);
    } else if (viewerIndex < items.length - 1) {
      onChangeIndex(viewerIndex + 1);
    }
  }, [viewerIndex, safeSubIndex, currentSlides.length, items.length, onChangeIndex]);

  // Keyboard navigation within lightbox
  useEffect(() => {
    if (viewerIndex === null) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "ArrowRight") {
        e.preventDefault();
        goPrevSlide();
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        goNextSlide();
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
  }, [viewerIndex, goPrevSlide, goNextSlide]);

  if (!currentItem || viewerIndex === null) return null;

  const activeOrig = currentSlide?.originalImage || currentItem.originalImage;
  const activeProc = currentSlide?.processedImage || currentItem.processedImage;
  const hasSeparateOriginal =
    isValidGalleryImageSrc(activeOrig) &&
    isValidGalleryImageSrc(activeProc) &&
    activeOrig !== activeProc;

  const displaySrc =
    compareOriginal && hasSeparateOriginal
      ? activeOrig
      : currentSlide?.displayImage || resolveGalleryItemImage(currentItem);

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
        const isAtStart = viewerIndex <= 0 && safeSubIndex <= 0 && dx < 0;
        const isAtEnd =
          viewerIndex >= items.length - 1 &&
          safeSubIndex >= currentSlides.length - 1 &&
          dx > 0;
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
        if (rawDx > 0) {
          goNextSlide();
        } else if (rawDx < 0) {
          goPrevSlide();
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
    const downloadTarget: GalleryItem = currentSlide
      ? {
          ...currentItem,
          id: currentSlide.subImageId
            ? `${currentItem.id}_${currentSlide.subImageId}`
            : currentItem.id,
          title: currentSlide.title,
          originalImage: currentSlide.originalImage,
          processedImage: currentSlide.processedImage,
        }
      : currentItem;
    const res = await downloadGalleryImage(downloadTarget);
    if (res.message) {
      onToast(res.message, res.saved ? "success" : "error");
    }
  };

  const handleShare = async () => {
    playClick();
    const slidesPayload = currentSlides.map((s) => ({
      id: s.id,
      title: s.title,
      imageSrc: s.displayImage,
    }));
    const ok = await shareGalleryImagesBatchNativeOrWeb(
      slidesPayload,
      currentItem.title,
      currentSlides.length > 1
        ? `${currentItem.title} (${currentSlides.length} صور)`
        : currentItem.title
    );
    if (!ok) {
      onToast("تعذر مشاركة الصور حالياً.", "error");
    }
  };

  return (
    <div
      ref={containerRef}
      className="fixed inset-0 z-[130] bg-slate-950/95 backdrop-blur-md flex flex-col select-none touch-none overscroll-none animate-fade-in"
      onClick={(e) => e.stopPropagation()}
    >
      {/* Top Viewer Toolbar */}
      <div className="px-3 sm:px-4 pt-[calc(0.75rem+env(safe-area-inset-top))] pb-2.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 border-b border-white/10 text-white shrink-0 bg-slate-950/80">
        <div className="flex items-center justify-between gap-2 min-w-0 sm:flex-1">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <h3 className="font-bold text-sm sm:text-base text-white truncate max-w-[220px] sm:max-w-md">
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
              </span>
              {currentSlides.length > 1 && (
                <>
                  {" · "}
                  <span className="font-bold text-emerald-300">
                    صورة {safeSubIndex + 1} من {currentSlides.length} للموديل
                  </span>
                </>
              )}{" "}
              · {currentItem.category || "عمل تفصيل"}
              {currentItem.customerName ? ` · ${currentItem.customerName}` : ""}
              {compareOriginal ? " · (عرض الأصل)" : ""}
            </p>
          </div>

          {/* Mobile pinned Close button so user can always exit without scrolling */}
          <button
            type="button"
            onClick={() => onChangeIndex(null)}
            title="إغلاق العرض"
            aria-label="إغلاق العرض"
            className="sm:hidden min-w-[40px] min-h-[40px] rounded-xl bg-white/15 hover:bg-white/25 flex items-center justify-center shrink-0 transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Toolbar Controls — scrollable strip on mobile */}
        <div
          onTouchStart={(e) => e.stopPropagation()}
          onTouchMove={(e) => e.stopPropagation()}
          onTouchEnd={(e) => e.stopPropagation()}
          onWheel={(e) => e.stopPropagation()}
          className="flex items-center flex-nowrap gap-1.5 w-full sm:w-auto sm:shrink-0 overflow-x-auto touch-pan-x overscroll-x-contain gallery-scrollbar-dark pb-1.5 sm:pb-0 sm:flex-wrap sm:overflow-visible"
        >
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

          {/* Add Photos to This Model */}
          {onAddPhotosToModel && (
            <button
              type="button"
              onClick={() => {
                playClick();
                onAddPhotosToModel(currentItem);
              }}
              title="إضافة صور أخرى لنفس الموديل"
              className="min-h-[40px] px-2.5 rounded-xl bg-amber-500/20 hover:bg-amber-500/35 text-amber-300 text-xs font-bold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition"
            >
              <ImagePlus className="w-4 h-4 shrink-0" />
              <span className="hidden md:inline">إضافة صور</span>
            </button>
          )}

          {/* WhatsApp (single photo or entire group) */}
          {currentSlides.length > 1 && currentSlide && (
            <button
              type="button"
              onClick={() => onWhatsApp(currentItem, currentSlide.id)}
              title="إرسال هذه الصورة فقط عبر واتساب"
              className="min-h-[40px] px-2.5 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/35 text-emerald-200 border border-emerald-400/30 text-xs font-bold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition"
            >
              <MessageCircle className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden md:inline">هذه الصورة</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => onWhatsApp(currentItem)}
            title={
              currentSlides.length > 1
                ? `إرسال كل صور المجموعة (${currentSlides.length}) دفعة واحدة عبر واتساب`
                : "إرسال الصورة عبر واتساب"
            }
            className="min-h-[40px] px-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white text-xs font-bold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition"
          >
            <MessageCircle className="w-4 h-4 shrink-0" />
            <span className="hidden sm:inline tabular-nums">
              {currentSlides.length > 1
                ? `إرسال الكل (${currentSlides.length})`
                : "واتساب"}
            </span>
          </button>

          {/* Share */}
          <button
            type="button"
            onClick={() => void handleShare()}
            title={
              currentSlides.length > 1
                ? `مشاركة كل صور الموديل (${currentSlides.length})`
                : "مشاركة الصورة"
            }
            className="min-w-[40px] min-h-[40px] rounded-xl bg-white/10 hover:bg-white/20 flex items-center justify-center shrink-0 transition"
          >
            <Share2 className="w-4 h-4" />
          </button>

          {/* Download */}
          <button
            type="button"
            onClick={() => void handleDownload()}
            title="تنزيل الصورة الحالية"
            className="min-w-[40px] min-h-[40px] rounded-xl bg-white/10 hover:bg-white/20 flex items-center justify-center shrink-0 transition"
          >
            <Download className="w-4 h-4" />
          </button>

          {/* Edit Studio */}
          <button
            type="button"
            onClick={() => onEdit(currentItem, currentSlide?.subImageId || null)}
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
              if (currentSlide?.subImageId && onDeleteSubImage) {
                onDeleteSubImage(currentItem, currentSlide.subImageId);
              } else {
                onDelete(currentItem);
              }
            }}
            title={
              currentSlide?.subImageId
                ? "حذف هذه الصورة الفرعية فقط"
                : "حذف الموديل بالكامل"
            }
            className="min-w-[40px] min-h-[40px] rounded-xl bg-rose-500/20 hover:bg-rose-500/35 text-rose-300 flex items-center justify-center shrink-0 transition"
          >
            <Trash2 className="w-4 h-4" />
          </button>

          {/* Close (Desktop inline; mobile pinned next to title) */}
          <button
            type="button"
            onClick={() => onChangeIndex(null)}
            title="إغلاق العرض"
            aria-label="إغلاق العرض"
            className="hidden sm:flex min-w-[40px] min-h-[40px] rounded-xl bg-white/15 hover:bg-white/25 items-center justify-center shrink-0 transition"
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
        {/* Previous Slide Button (Desktop only — mobile navigates by swiping) */}
        <button
          type="button"
          onClick={() => {
            if (viewerIndex > 0 || safeSubIndex > 0) {
              playClick();
              goPrevSlide();
            }
          }}
          disabled={viewerIndex <= 0 && safeSubIndex <= 0}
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

        {/* Next Slide Button (Desktop only — mobile navigates by swiping) */}
        <button
          type="button"
          onClick={() => {
            if (viewerIndex < items.length - 1 || safeSubIndex < currentSlides.length - 1) {
              playClick();
              goNextSlide();
            }
          }}
          disabled={
            viewerIndex >= items.length - 1 && safeSubIndex >= currentSlides.length - 1
          }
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

        {/* Current Model Multi-Photo Strip */}
        {currentSlides.length > 1 && (
          <div
            onTouchStart={(e) => e.stopPropagation()}
            onTouchMove={(e) => e.stopPropagation()}
            onTouchEnd={(e) => e.stopPropagation()}
            className="w-full max-w-3xl bg-white/5 border border-white/10 rounded-2xl px-3 py-2 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2"
          >
            <div className="flex items-center gap-2 overflow-x-auto gallery-scrollbar-dark touch-pan-x overscroll-x-contain pb-1 sm:pb-0 max-w-full">
              <span className="text-[11px] font-bold text-amber-300 flex items-center gap-1 shrink-0 whitespace-nowrap">
                <Layers className="w-3.5 h-3.5" />
                صور هذا الموديل ({currentSlides.length})
              </span>
              {currentSlides.map((slide, sIdx) => {
                const isActiveSub = sIdx === safeSubIndex;
                return (
                  <button
                    key={slide.id}
                    type="button"
                    onClick={() => {
                      playClick();
                      setSubIndex(sIdx);
                    }}
                    className={`w-11 h-12 rounded-lg overflow-hidden border-2 shrink-0 transition relative ${
                      isActiveSub
                        ? "border-emerald-400 scale-105 opacity-100 shadow-md"
                        : "border-transparent opacity-60 hover:opacity-90"
                    }`}
                  >
                    <img
                      src={slide.displayImage}
                      alt={slide.title}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                    {slide.isPrimary && (
                      <span className="absolute bottom-0 inset-x-0 bg-amber-500/90 text-[8px] font-black text-slate-950 text-center leading-tight">
                        غلاف
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            <div className="flex items-center flex-nowrap gap-1.5 overflow-x-auto touch-pan-x overscroll-x-contain gallery-scrollbar-dark pb-1 sm:pb-0 shrink-0">
              {onAddPhotosToModel && (
                <button
                  type="button"
                  onClick={() => {
                    playClick();
                    onAddPhotosToModel(currentItem);
                  }}
                  className="px-2.5 py-1.5 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/35 text-emerald-200 text-[11px] font-bold flex items-center gap-1 whitespace-nowrap shrink-0"
                >
                  <ImagePlus className="w-3.5 h-3.5" />
                  <span>إضافة صورة للمجموعة</span>
                </button>
              )}

              {currentSlide?.subImageId && onSetPrimarySubImage && (
                <button
                  type="button"
                  onClick={() => {
                    playClick();
                    onSetPrimarySubImage(currentItem, currentSlide.subImageId!);
                    setSubIndex(0);
                  }}
                  className="px-2.5 py-1.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/35 text-amber-200 text-[11px] font-bold whitespace-nowrap shrink-0"
                >
                  تعيين كغلاف
                </button>
              )}
            </div>
          </div>
        )}

        <div className="flex items-center gap-2 overflow-x-auto max-w-full no-scrollbar py-0.5 touch-pan-x">
          {items.map((thumb, tIdx) => {
            const thumbSrc = resolveGalleryItemImage(thumb);
            const isActive = tIdx === viewerIndex;
            const totalCount = getGalleryItemImageCount(thumb);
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
                {totalCount > 1 && (
                  <span className="absolute bottom-0.5 left-0.5 px-1 rounded bg-slate-950/85 text-[9px] font-black text-amber-300 tabular-nums">
                    {totalCount}
                  </span>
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
