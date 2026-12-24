import React, { useState, useRef, useEffect } from "react";
import {
  X,
  Share2,
  Download,
  ChevronLeft,
  ChevronRight,
  Trash2,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { useBackButton } from "../hooks/useBackButton";

interface ImageViewerModalProps {
  images: string[];
  initialIndex: number;
  onClose: () => void;
  onDownload: (src: string) => void;
  onShare: (src: string) => void;
  onDelete?: (index: number) => void;
}

const ImageViewerModal: React.FC<ImageViewerModalProps> = ({
  images,
  initialIndex,
  onClose,
  onDownload,
  onShare,
  onDelete,
}) => {
  const [currentIndex, setCurrentIndex] = useState(initialIndex);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });

  const containerRef = useRef<HTMLDivElement>(null);
  const imgRef = useRef<HTMLImageElement>(null);

  const isDragging = useRef(false);
  const lastMousePos = useRef({ x: 0, y: 0 });
  const [initialDist, setInitialDist] = useState<number | null>(null);
  const [initialZoom, setInitialZoom] = useState(1);
  const touchStartX = useRef(0);
  const touchStartY = useRef(0);
  const touchStartTime = useRef(0);

  useBackButton(onClose, true, 40);

  // Close with Escape key
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  // Reset zoom and pan when image changes
  useEffect(() => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  }, [currentIndex]);

  useEffect(() => {
    if (images.length > 0 && currentIndex >= images.length) {
      setCurrentIndex(images.length - 1);
    }
  }, [images.length, currentIndex]);

  const clampPan = (newX: number, newY: number, currentZoom: number) => {
    if (!containerRef.current || !imgRef.current) return { x: newX, y: newY };
    const container = containerRef.current;
    const img = imgRef.current;

    const containerW = container.clientWidth;
    const containerH = container.clientHeight;

    // The rendered dimensions of the image in object-contain
    const imgRatio = img.naturalWidth / img.naturalHeight;
    const containerRatio = containerW / containerH;

    let renderedW, renderedH;
    if (imgRatio > containerRatio) {
      renderedW = containerW;
      renderedH = containerW / imgRatio;
    } else {
      renderedH = containerH;
      renderedW = containerH * imgRatio;
    }

    const contentW = renderedW * currentZoom;
    const contentH = renderedH * currentZoom;

    let allowedX = 0;
    let allowedY = 0;

    if (contentW > containerW) {
      const maxX = (contentW - containerW) / 2;
      allowedX = Math.max(-maxX, Math.min(maxX, newX));
    }

    if (contentH > containerH) {
      const maxY = (contentH - containerH) / 2;
      allowedY = Math.max(-maxY, Math.min(maxY, newY));
    }

    return { x: allowedX, y: allowedY };
  };

  const handlePointerDown = (e: any) => {
    if (e.touches && e.touches.length === 2) {
      isDragging.current = false;
      const dist = Math.hypot(
        e.touches[0].clientX - e.touches[1].clientX,
        e.touches[0].clientY - e.touches[1].clientY,
      );
      setInitialDist(dist);
      setInitialZoom(zoom);
      return;
    }

    isDragging.current = true;
    lastMousePos.current = {
      x: e.clientX || e.touches?.[0].clientX,
      y: e.clientY || e.touches?.[0].clientY,
    };
    if (e.touches && e.touches.length === 1 && zoom === 1) {
      touchStartX.current = e.touches[0].clientX;
      touchStartY.current = e.touches[0].clientY;
      touchStartTime.current = Date.now();
    }
  };

  const handlePointerMove = (e: any) => {
    if (e.touches && e.touches.length === 2 && initialDist !== null) {
      const dist = Math.hypot(
        e.touches[0].clientX - e.touches[1].clientX,
        e.touches[0].clientY - e.touches[1].clientY,
      );
      const zoomFactor = dist / initialDist;
      const newZoom = Math.min(10, Math.max(1, initialZoom * zoomFactor));
      setZoom(newZoom);

      if (lastMousePos.current.x !== 0) {
        const centerX = (e.touches[0].clientX + e.touches[1].clientX) / 2;
        const centerY = (e.touches[0].clientY + e.touches[1].clientY) / 2;
        const deltaX = centerX - lastMousePos.current.x;
        const deltaY = centerY - lastMousePos.current.y;
        setPan((prev) => clampPan(prev.x + deltaX, prev.y + deltaY, newZoom));
        lastMousePos.current = { x: centerX, y: centerY };
      }
      return;
    }

    if (e.touches && e.touches.length === 1 && zoom === 1) {
      return;
    }

    if (!isDragging.current || zoom <= 1) return;

    const clientX = e.clientX || e.touches?.[0].clientX;
    const clientY = e.clientY || e.touches?.[0].clientY;
    const deltaX = clientX - lastMousePos.current.x;
    const deltaY = clientY - lastMousePos.current.y;
    setPan((prev) => clampPan(prev.x + deltaX, prev.y + deltaY, zoom));
    lastMousePos.current = { x: clientX, y: clientY };
  };

  const handlePointerUp = (e: any) => {
    isDragging.current = false;
    setInitialDist(null);
    lastMousePos.current = { x: 0, y: 0 };

    // Handle swipe if zoom is 1
    if (
      e.changedTouches &&
      e.changedTouches.length === 1 &&
      zoom === 1 &&
      images.length > 1
    ) {
      const touchEndX = e.changedTouches[0].clientX;
      const touchEndY = e.changedTouches[0].clientY;
      const diffX = touchStartX.current - touchEndX;
      const diffY = touchStartY.current - touchEndY;
      const elapsed = Math.max(1, Date.now() - touchStartTime.current);
      const isQuickFlick = elapsed < 280 && Math.abs(diffX) >= 30;
      const isHorizontal = Math.abs(diffX) > Math.abs(diffY) * 1.1;

      if (isHorizontal && (Math.abs(diffX) >= 45 || isQuickFlick)) {
        if (diffX > 0) handleNext();
        else handlePrev();
      }
    }
  };

  const handleTouchCancel = () => {
    isDragging.current = false;
    setInitialDist(null);
    lastMousePos.current = { x: 0, y: 0 };
  };

  const handleNext = () => {
    setCurrentIndex((prev) => (prev + 1) % images.length);
  };

  const handlePrev = () => {
    setCurrentIndex((prev) => (prev - 1 + images.length) % images.length);
  };

  if (!images || images.length === 0) return null;

  return (
    <div
      className="fixed inset-0 z-[100] bg-black/95 flex flex-col animate-fade-in"
      onClick={onClose}
    >
      <div className="absolute top-0 left-0 right-0 p-4 pt-[calc(1rem+env(safe-area-inset-top))] z-20 flex justify-between items-center bg-gradient-to-b from-black/60 to-transparent pointer-events-none">
        <div className="flex gap-3 pointer-events-auto overflow-x-auto no-scrollbar max-w-[80%]">
          <button
            onClick={(e) => {
              e.stopPropagation();
              onDownload(images[currentIndex]);
            }}
            className="bg-white/20 hover:bg-white/30 text-white p-2 rounded-full backdrop-blur-md transition flex-shrink-0"
            title="حفظ الصورة"
          >
            <Download size={20} />
          </button>
          <button
            onClick={(e) => {
              e.stopPropagation();
              onShare(images[currentIndex]);
            }}
            className="bg-blue-600/80 hover:bg-blue-700/80 text-white p-2 rounded-full backdrop-blur-md transition flex-shrink-0"
            title="مشاركة صورة"
          >
            <Share2 size={20} />
          </button>
          {onDelete && (
            <button
              onClick={(e) => {
                e.stopPropagation();
                onDelete(currentIndex);
              }}
              className="bg-red-500/80 hover:bg-red-600/80 text-white p-2 rounded-full backdrop-blur-md transition flex-shrink-0"
              title="حذف"
            >
              <Trash2 size={20} />
            </button>
          )}
        </div>
        <button
          onClick={(e) => {
            e.stopPropagation();
            onClose();
          }}
          className="pointer-events-auto text-white hover:text-gray-300 bg-white/10 p-2 rounded-full backdrop-blur-sm transition flex-shrink-0"
        >
          <X size={24} />
        </button>
      </div>

      <div
        ref={containerRef}
        className="flex-1 flex items-center justify-center relative w-full h-full overflow-hidden touch-none overscroll-none select-none"
        onClick={(e) => e.stopPropagation()}
        onMouseDown={handlePointerDown}
        onMouseMove={handlePointerMove}
        onMouseUp={handlePointerUp}
        onMouseLeave={handlePointerUp}
        onTouchStart={handlePointerDown}
        onTouchMove={handlePointerMove}
        onTouchEnd={handlePointerUp}
        onTouchCancel={handleTouchCancel}
      >
        {images.length > 1 && (
          <>
            <button
              onClick={(e) => {
                e.stopPropagation();
                handlePrev();
              }}
              className="hidden md:block absolute left-4 text-white bg-white/10 p-3 rounded-full hover:bg-white/20 z-20 backdrop-blur-sm"
            >
              <ChevronLeft size={24} />
            </button>
            <button
              onClick={(e) => {
                e.stopPropagation();
                handleNext();
              }}
              className="hidden md:block absolute right-4 text-white bg-white/10 p-3 rounded-full hover:bg-white/20 z-20 backdrop-blur-sm"
            >
              <ChevronRight size={24} />
            </button>
          </>
        )}
        <img
          ref={imgRef}
          src={images[currentIndex]}
          alt="Preview"
          draggable="false"
          style={{
            transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
            cursor:
              zoom > 1 ? (isDragging.current ? "grabbing" : "grab") : "default",
            transition: isDragging.current ? "none" : "transform 0.1s ease-out",
          }}
          className="max-w-full max-h-full object-contain shadow-2xl origin-center will-change-transform"
        />

        <div className="absolute bottom-8 left-1/2 -translate-x-1/2 flex items-center justify-center gap-4 z-20 pointer-events-auto">
          {images.length > 1 && (
            <div className="bg-black/50 text-white px-3 py-2 rounded-full text-sm backdrop-blur-md font-mono">
              {currentIndex + 1} / {images.length}
            </div>
          )}
          <div className="flex bg-black/50 rounded-full p-1 backdrop-blur-md pointer-events-auto items-center">
            <button
              onClick={(e) => {
                e.stopPropagation();
                const newZoom = Math.max(1, zoom - 0.5);
                setZoom(newZoom);
                setPan((prev) => clampPan(prev.x, prev.y, newZoom));
              }}
              className="p-2 hover:bg-white/20 text-white rounded-full transition"
            >
              <ZoomOut size={16} />
            </button>
            <span className="text-white text-xs font-mono px-2">
              {Math.round(zoom * 100)}%
            </span>
            <button
              onClick={(e) => {
                e.stopPropagation();
                const newZoom = Math.min(5, zoom + 0.5);
                setZoom(newZoom);
                setPan((prev) => clampPan(prev.x, prev.y, newZoom));
              }}
              className="p-2 hover:bg-white/20 text-white rounded-full transition"
            >
              <ZoomIn size={16} />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default ImageViewerModal;
