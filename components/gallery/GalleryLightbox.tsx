import React, { useEffect, useRef, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Download,
  Eye,
  ImageOff,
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
import { hapticImpactLight, hapticSelectionChanged } from "../../services/hapticsService";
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
  const [compareOriginal, setCompareOriginal] = useState(false);
  const [imgLoadFailed, setImgLoadFailed] = useState(false);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const gestureRef = useRef<{
    mode: "none" | "pan" | "swipe" | "pinch";
    startX: number;
    startY: number;
    startPanX: number;
    startPanY: number;
    initialPinchDist: number;
    initialPinchScale: number;
    lastTapAt: number;
  }>({
    mode: "none",
    startX: 0,
    startY: 0,
    startPanX: 0,
    startPanY: 0,
    initialPinchDist: 0,
    initialPinchScale: 1,
    lastTapAt: 0,
  });

  const currentItem =
    viewerIndex !== null && items[viewerIndex] ? items[viewerIndex] : null;

  useEffect(() => {
    setZoomScale(1);
    setPanOffset({ x: 0, y: 0 });
    setCompareOriginal(false);
    setImgLoadFailed(false);
  }, [viewerIndex, currentItem?.id]);

  if (!currentItem || viewerIndex === null) return null;

  const hasSeparateOriginal =
    isValidGalleryImageSrc(currentItem.originalImage) &&
    isValidGalleryImageSrc(currentItem.processedImage) &&
    currentItem.originalImage !== currentItem.processedImage;

  const displaySrc = compareOriginal && hasSeparateOriginal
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

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length === 2) {
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      gestureRef.current.mode = "pinch";
      gestureRef.current.initialPinchDist = Math.hypot(dx, dy);
      gestureRef.current.initialPinchScale = zoomScale;
      return;
    }
    if (e.touches.length === 1) {
      const now = Date.now();
      const t = e.touches[0];
      if (now - gestureRef.current.lastTapAt < 280) {
        gestureRef.current.lastTapAt = 0;
        if (zoomScale > 1.05) {
          setZoomScale(1);
          setPanOffset({ x: 0, y: 0 });
        } else {
          setZoomScale(2.2);
          setPanOffset({ x: 0, y: 0 });
        }
        return;
      }
      gestureRef.current.lastTapAt = now;
      gestureRef.current.startX = t.clientX;
      gestureRef.current.startY = t.clientY;
      gestureRef.current.startPanX = panOffset.x;
      gestureRef.current.startPanY = panOffset.y;
      gestureRef.current.mode = zoomScale > 1.05 ? "pan" : "swipe";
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
    }
  };

  const handleTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    if (gestureRef.current.mode === "swipe" && e.changedTouches.length === 1) {
      const dx = e.changedTouches[0].clientX - gestureRef.current.startX;
      const dy = e.changedTouches[0].clientY - gestureRef.current.startY;
      if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy) * 1.25) {
        if (dx > 0 && viewerIndex < items.length - 1) {
          hapticSelectionChanged();
          onChangeIndex(viewerIndex + 1);
        } else if (dx < 0 && viewerIndex > 0) {
          hapticSelectionChanged();
          onChangeIndex(viewerIndex - 1);
        }
      }
    }
    if (e.touches.length === 0) {
      gestureRef.current.mode = "none";
    }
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
      className="fixed inset-0 z-[130] bg-slate-950/95 backdrop-blur-md flex flex-col select-none animate-fade-in"
      onClick={(e) => e.stopPropagation()}
    >
      {/* Top Viewer Toolbar */}
      <div className="px-4 pt-[calc(0.85rem+env(safe-area-inset-top))] pb-3 flex flex-wrap items-center justify-between gap-2 border-b border-white/10 text-white shrink-0">
        <div className="min-w-0">
          <h3 className="font-bold text-sm md:text-base truncate">
            {currentItem.title}
          </h3>
          <p className="text-xs text-slate-400 tabular-nums truncate">
            {viewerIndex + 1} / {items.length} · {currentItem.category || "عمل تفصيل"}
            {currentItem.customerName ? ` · ${currentItem.customerName}` : ""}
            {compareOriginal ? " · عرض الصورة الأصلية" : ""}
          </p>
        </div>

        <div className="flex items-center flex-wrap gap-1.5">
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
            className="min-w-[44px] min-h-[44px] rounded-xl bg-white/10 hover:bg-white/20 disabled:opacity-35 flex items-center justify-center shrink-0"
          >
            <ZoomOut className="w-4 h-4" />
          </button>
          <span className="px-1.5 text-xs font-bold tabular-nums text-amber-400 shrink-0">
            {Math.round(zoomScale * 100)}%
          </span>
          <button
            type="button"
            onClick={() =>
              setZoomScale((z) => Math.min(4, +(z + 0.35).toFixed(2)))
            }
            disabled={zoomScale >= 4}
            title="تكبير (+)"
            className="min-w-[44px] min-h-[44px] rounded-xl bg-white/10 hover:bg-white/20 disabled:opacity-35 flex items-center justify-center shrink-0"
          >
            <ZoomIn className="w-4 h-4" />
          </button>

          {zoomScale > 1 && (
            <button
              type="button"
              onClick={() => {
                setZoomScale(1);
                setPanOffset({ x: 0, y: 0 });
              }}
              title="إعادة الحجم الطبيعي"
              className="min-w-[44px] min-h-[44px] rounded-xl bg-white/10 hover:bg-white/20 flex items-center justify-center shrink-0"
            >
              <RotateCcw className="w-4 h-4" />
            </button>
          )}

          {hasSeparateOriginal && (
            <button
              type="button"
              onClick={() => {
                playClick();
                setCompareOriginal((v) => !v);
              }}
              className={`min-h-[44px] px-3 rounded-xl text-xs font-bold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition ${
                compareOriginal
                  ? "bg-amber-500 text-slate-950"
                  : "bg-white/10 hover:bg-white/20 text-white"
              }`}
            >
              <Eye className="w-4 h-4 shrink-0" />
              <span className="hidden sm:inline">
                {compareOriginal ? "العودة للاستوديو" : "مقارنة بالأصل"}
              </span>
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              playClick();
              hapticImpactLight();
              onToggleFavorite(currentItem);
            }}
            title={currentItem.isFavorite ? "إزالة من المفضلة" : "تمييز كمفضلة"}
            className={`min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center shrink-0 transition ${
              currentItem.isFavorite
                ? "bg-amber-500/25 text-amber-400"
                : "bg-white/10 hover:bg-white/20 text-white"
            }`}
          >
            <Star
              className={`w-4 h-4 ${currentItem.isFavorite ? "fill-amber-400" : ""}`}
            />
          </button>

          <div className="w-px h-6 bg-white/15 mx-1 hidden sm:block" />

          <button
            type="button"
            onClick={() => onWhatsApp(currentItem)}
            className="min-h-[44px] px-3 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white text-xs font-bold flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <MessageCircle className="w-4 h-4 shrink-0" />
            <span className="hidden sm:inline">إرسال واتساب</span>
          </button>
          <button
            type="button"
            onClick={() => void handleShare()}
            title="مشاركة"
            className="min-w-[44px] min-h-[44px] rounded-xl bg-white/10 hover:bg-white/20 flex items-center justify-center shrink-0"
          >
            <Share2 className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => void handleDownload()}
            title="تنزيل الصورة"
            className="min-w-[44px] min-h-[44px] rounded-xl bg-white/10 hover:bg-white/20 flex items-center justify-center shrink-0"
          >
            <Download className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => onEdit(currentItem)}
            title="تعديل الفلتر والخلفية"
            className="min-w-[44px] min-h-[44px] rounded-xl bg-white/10 hover:bg-white/20 flex items-center justify-center shrink-0"
          >
            <SlidersHorizontal className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => {
              playClick();
              onDelete(currentItem);
            }}
            title="حذف"
            className="min-w-[44px] min-h-[44px] rounded-xl bg-rose-500/20 hover:bg-rose-500/35 text-rose-300 flex items-center justify-center shrink-0"
          >
            <Trash2 className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => onChangeIndex(null)}
            title="إغلاق العرض"
            className="min-w-[44px] min-h-[44px] rounded-xl bg-white/10 hover:bg-white/20 flex items-center justify-center shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </div>

      {/* Stage Area */}
      <div
        ref={stageRef}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onWheel={handleWheel}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={handleMouseUp}
        className="flex-1 relative overflow-hidden flex items-center justify-center touch-none"
      >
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
          className="hidden md:flex absolute right-4 z-10 w-12 h-12 rounded-full bg-slate-900/75 hover:bg-slate-800 border border-white/15 text-white items-center justify-center disabled:opacity-20 transition"
        >
          <ChevronRight className="w-6 h-6" />
        </button>

        {displaySrc && !imgLoadFailed ? (
          <img
            src={displaySrc}
            alt={currentItem.title}
            draggable={false}
            referrerPolicy="no-referrer"
            onError={() => setImgLoadFailed(true)}
            style={{
              transform: `translate3d(${panOffset.x}px, ${panOffset.y}px, 0) scale(${zoomScale})`,
              transition:
                gestureRef.current.mode === "none"
                  ? "transform 160ms ease-out"
                  : "none",
            }}
            className={`max-w-[92vw] max-h-[70vh] object-contain rounded-xl shadow-2xl ${
              zoomScale > 1 ? "cursor-grab active:cursor-grabbing" : "cursor-zoom-in"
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
        ) : (
          <div className="w-64 h-72 rounded-2xl bg-slate-900 border border-white/10 flex flex-col items-center justify-center text-center p-6 gap-3 text-slate-400">
            <ImageOff className="w-9 h-9 text-slate-500" />
            <p className="text-sm font-bold text-slate-200">{currentItem.title}</p>
            <p className="text-xs text-slate-400">
              ملف الصورة غير متوفر في وضع توفير البيانات
            </p>
          </div>
        )}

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
          className="hidden md:flex absolute left-4 z-10 w-12 h-12 rounded-full bg-slate-900/75 hover:bg-slate-800 border border-white/15 text-white items-center justify-center disabled:opacity-20 transition"
        >
          <ChevronLeft className="w-6 h-6" />
        </button>
      </div>

      {/* Bottom Thumbnail Strip & Notes */}
      <div className="px-4 py-3 border-t border-white/10 bg-slate-950/90 flex flex-col items-center gap-2 shrink-0">
        {currentItem.notes?.trim() && (
          <p className="text-xs text-amber-200/90 bg-amber-500/10 border border-amber-500/20 rounded-xl px-3 py-1.5 max-w-2xl text-center">
            {currentItem.notes}
          </p>
        )}

        <div className="flex items-center gap-2 overflow-x-auto max-w-full no-scrollbar py-0.5">
          {items.map((thumb, tIdx) => {
            const thumbSrc = resolveGalleryItemImage(thumb);
            return (
              <button
                key={thumb.id}
                type="button"
                onClick={() => {
                  playClick();
                  onChangeIndex(tIdx);
                }}
                className={`w-12 h-14 rounded-lg overflow-hidden border-2 shrink-0 transition bg-slate-900 flex items-center justify-center ${
                  tIdx === viewerIndex
                    ? "border-amber-400 scale-105"
                    : "border-transparent opacity-55 hover:opacity-90"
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
              </button>
            );
          })}
        </div>

        <p className="text-[11px] text-slate-400 text-center">
          اسحب للتنقل أو استخدم الأسهم · كبّر بالإصبعين أو بأزرار التكبير (+) و(-)
        </p>
      </div>
    </div>
  );
};
