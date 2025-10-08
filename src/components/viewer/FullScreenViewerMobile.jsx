import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useGesture } from '@use-gesture/react';
import {
  ChevronLeft,
  ChevronRight,
  Maximize2,
  Minimize2,
  X,
} from 'lucide-react';
import '@/styles/mobile.css';

const clamp = (value, min, max) => Math.min(Math.max(value, min), max);

const getClientPoint = (event) => {
  if (!event) return { x: 0, y: 0 };
  if (event.touches && event.touches.length > 0) {
    return { x: event.touches[0].clientX, y: event.touches[0].clientY };
  }
  if (event.changedTouches && event.changedTouches.length > 0) {
    return { x: event.changedTouches[0].clientX, y: event.changedTouches[0].clientY };
  }
  return { x: event.clientX ?? 0, y: event.clientY ?? 0 };
};

const FullScreenViewerMobile = ({
  photo,
  onNavigate,
  onAction,
  onSeek,
  loading = false,
}) => {
  const containerRef = useRef(null);
  const stageRef = useRef(null);
  const imageRef = useRef(null);
  const tapTimeoutRef = useRef(null);
  const lastTapRef = useRef(0);
  const pointerDownRef = useRef({ x: 0, y: 0, time: 0 });
  const scaleRef = useRef(1);
  const offsetRef = useRef({ x: 0, y: 0 });

  const [scale, setScale] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [hudVisible, setHudVisible] = useState(true);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [naturalSize, setNaturalSize] = useState({ width: 0, height: 0 });
  const [stageSize, setStageSize] = useState({ width: 0, height: 0 });
  const [imageLoaded, setImageLoaded] = useState(false);
  const [highResReady, setHighResReady] = useState(false);
  const [scrubbing, setScrubbing] = useState(false);
  const [scrubValue, setScrubValue] = useState(0);

  const totalCount = photo?.total ?? 0;
  const currentIndex = photo?.index ?? 0;

  useEffect(() => {
    if (!scrubbing) {
      setScrubValue(currentIndex);
    }
  }, [currentIndex, scrubbing]);

  useEffect(() => {
    setScale(1);
    scaleRef.current = 1;
    setOffset({ x: 0, y: 0 });
    offsetRef.current = { x: 0, y: 0 };
    setHudVisible(true);
    setHighResReady(false);
    setImageLoaded(false);
  }, [photo?.key]);

  useEffect(() => {
    if (!stageRef.current) return;
    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      const { width, height } = entry.contentRect;
      setStageSize({ width, height });
    });
    observer.observe(stageRef.current);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const handleFullscreenChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    return () => document.removeEventListener('fullscreenchange', handleFullscreenChange);
  }, []);

  useEffect(() => {
    if (!photo?.nextThumbnailUrl && !photo?.nextImageUrl) {
      return () => {};
    }
    const preload = new Image();
    preload.src = photo.nextThumbnailUrl || photo.nextImageUrl;
    return () => {
      preload.src = '';
    };
  }, [photo?.nextThumbnailUrl, photo?.nextImageUrl]);

  const baseImageDims = useMemo(() => {
    const stageW = stageSize.width || 1;
    const stageH = stageSize.height || 1;
    const naturalW = naturalSize.width || stageW;
    const naturalH = naturalSize.height || stageH;
    const stageRatio = stageW / stageH;
    const imageRatio = naturalW / naturalH;

    if (imageRatio > stageRatio) {
      return { width: stageW, height: stageW / imageRatio };
    }
    return { width: stageH * imageRatio, height: stageH };
  }, [stageSize, naturalSize]);

  const clampOffset = useCallback(
    (x, y, nextScale) => {
      const stageW = stageSize.width || 0;
      const stageH = stageSize.height || 0;
      if (!stageW || !stageH) {
        return { x, y };
      }
      const baseW = baseImageDims.width || stageW;
      const baseH = baseImageDims.height || stageH;
      const scaledW = baseW * nextScale;
      const scaledH = baseH * nextScale;
      const maxX = Math.max(0, (scaledW - stageW) / 2);
      const maxY = Math.max(0, (scaledH - stageH) / 2);
      return {
        x: clamp(x, -maxX, maxX),
        y: clamp(y, -maxY, maxY),
      };
    },
    [baseImageDims, stageSize]
  );

  const setScaleAndOffset = useCallback(
    (nextScale, nextOffset) => {
      const clampedScale = clamp(nextScale, 1, 3);
      const clampedOffset = clampOffset(nextOffset.x, nextOffset.y, clampedScale);
      setScale(clampedScale);
      scaleRef.current = clampedScale;
      setOffset(clampedOffset);
      offsetRef.current = clampedOffset;
    },
    [clampOffset]
  );

  const handleDoubleTap = useCallback(
    (event) => {
      if (!stageRef.current) return;
      const point = getClientPoint(event);
      const rect = stageRef.current.getBoundingClientRect();
      const relativeX = point.x - (rect.left + rect.width / 2);
      const relativeY = point.y - (rect.top + rect.height / 2);
      const nextScale = scaleRef.current > 1 ? 1 : 2;
      const deltaScale = nextScale / scaleRef.current;
      const nextOffset =
        nextScale > scaleRef.current
          ? {
              x: offsetRef.current.x + relativeX * (deltaScale - 1),
              y: offsetRef.current.y + relativeY * (deltaScale - 1),
            }
          : { x: 0, y: 0 };

      setScaleAndOffset(nextScale, nextOffset);
      setHudVisible(true);
    },
    [setScaleAndOffset]
  );

  const handleTap = useCallback(
    (event) => {
      const now = Date.now();
      const delta = now - lastTapRef.current;
      if (tapTimeoutRef.current) {
        clearTimeout(tapTimeoutRef.current);
        tapTimeoutRef.current = null;
      }

      if (delta > 0 && delta < 260) {
        handleDoubleTap(event);
        lastTapRef.current = 0;
        return;
      }

      lastTapRef.current = now;
      tapTimeoutRef.current = setTimeout(() => {
        setHudVisible((prev) => !prev);
        tapTimeoutRef.current = null;
      }, 220);
    },
    [handleDoubleTap]
  );

  useEffect(
    () => () => {
      if (tapTimeoutRef.current) {
        clearTimeout(tapTimeoutRef.current);
        tapTimeoutRef.current = null;
      }
    },
    []
  );

  const dragThreshold = 72;

  const gestureBind = useGesture(
    {
      onDrag: ({ first, movement: [mx, my], last, cancel }) => {
        if (!photo) return;
        if (scaleRef.current <= 1.02) {
          if (last) {
            const absX = Math.abs(mx);
            const absY = Math.abs(my);
            if (absX > dragThreshold && absX > absY) {
              if (onNavigate) {
                onNavigate(mx < 0 ? 'next' : 'prev');
              }
            } else if (absY > dragThreshold && absY > absX) {
              if (onAction) {
                onAction({ type: 'TRI', value: my < 0 ? 'partial' : 'delete' });
              }
            }
          }
          return;
        }

        const startOffset = offsetRef.current;
        const nextOffset = {
          x: startOffset.x + mx,
          y: startOffset.y + my,
        };
        const clamped = clampOffset(nextOffset.x, nextOffset.y, scaleRef.current);
        setOffset(clamped);
        offsetRef.current = clamped;
      },
      onPinch: ({ first, origin, scale: pinchScale, memo }) => {
        if (!photo) return memo;
        if (first) {
          const rect = stageRef.current?.getBoundingClientRect();
          const centerX = rect ? rect.left + rect.width / 2 : origin[0];
          const centerY = rect ? rect.top + rect.height / 2 : origin[1];
          memo = {
            startScale: scaleRef.current,
            startOffset: offsetRef.current,
            origin: [origin[0] - centerX, origin[1] - centerY],
          };
        }
        const nextScale = clamp(memo.startScale * pinchScale, 1, 3);
        const deltaScale = nextScale / memo.startScale;
        const nextOffset = {
          x: memo.startOffset.x + memo.origin[0] * (deltaScale - 1),
          y: memo.startOffset.y + memo.origin[1] * (deltaScale - 1),
        };
        setScaleAndOffset(nextScale, nextOffset);
        return memo;
      },
    },
    {
      drag: { filterTaps: true, threshold: 6 },
      pinch: { scaleBounds: { min: 1, max: 3 }, rubberband: true },
    }
  );

  const handlePointerDown = useCallback((event) => {
    const point = getClientPoint(event);
    pointerDownRef.current = { x: point.x, y: point.y, time: Date.now() };
  }, []);

  const handlePointerUp = useCallback(
    (event) => {
      const point = getClientPoint(event);
      const { x, y, time } = pointerDownRef.current;
      const dx = point.x - x;
      const dy = point.y - y;
      const distance = Math.sqrt(dx * dx + dy * dy);
      if (distance > 14) {
        return;
      }
      const elapsed = Date.now() - time;
      if (elapsed > 450) {
        return;
      }
      handleTap(event);
    },
    [handleTap]
  );

  const handleImageLoad = useCallback((event) => {
    const img = event.target;
    setImageLoaded(true);
    setNaturalSize({ width: img.naturalWidth, height: img.naturalHeight });
  }, []);

  const handleImageError = useCallback(() => {
    setImageLoaded(false);
  }, []);

  const shouldLoadHighRes = useMemo(() => scaleRef.current > 1.5, [scale]);

  useEffect(() => {
    if (!photo?.imageUrl || highResReady || !shouldLoadHighRes) {
      return;
    }
    const hiRes = new Image();
    hiRes.src = photo.imageUrl;
    hiRes.onload = () => {
      setHighResReady(true);
    };
    return () => {
      hiRes.onload = null;
    };
  }, [photo?.imageUrl, shouldLoadHighRes, highResReady]);

  const displaySrc = useMemo(() => {
    if (!photo) return null;
    if (highResReady && scale > 1.05) {
      return photo.imageUrl || photo.thumbnailUrl;
    }
    return photo.thumbnailUrl || photo.imageUrl;
  }, [photo, highResReady, scale]);

  const handleEnterFullscreen = useCallback(() => {
    if (!containerRef.current) return;
    const element = containerRef.current;
    if (element.requestFullscreen) {
      element.requestFullscreen();
    }
  }, []);

  const handleExitFullscreen = useCallback(() => {
    if (!document.fullscreenElement) return;
    document.exitFullscreen().catch(() => {});
  }, []);

  const handleScrubChange = useCallback((event) => {
    const nextValue = Number(event.target.value);
    if (Number.isFinite(nextValue)) {
      setScrubValue(nextValue);
    }
  }, []);

  const handleScrubStart = useCallback(() => {
    setScrubbing(true);
  }, []);

  const handleScrubEnd = useCallback(() => {
    setScrubbing(false);
    if (typeof onSeek === 'function') {
      onSeek(scrubValue);
    }
  }, [onSeek, scrubValue]);

  const handleScrubCancel = useCallback(() => {
    setScrubbing(false);
    setScrubValue(currentIndex);
  }, [currentIndex]);

  const renderNavigationButton = (direction) => (
    <button
      type="button"
      className={`mobile-viewer-nav mobile-viewer-nav--${direction}`}
      onClick={() => onNavigate && onNavigate(direction === 'next' ? 'next' : 'prev')}
      aria-label={direction === 'next' ? 'Photo suivante' : 'Photo précédente'}
    >
      {direction === 'next' ? <ChevronRight size={24} /> : <ChevronLeft size={24} />}
    </button>
  );

  return (
    <div
      ref={containerRef}
      className="mobile-viewer"
      data-swipe-ignore="true"
    >
      <div
        ref={stageRef}
        className="mobile-viewer-stage"
        onPointerDown={handlePointerDown}
        onPointerUp={handlePointerUp}
        {...gestureBind()}
      >
        <div
          className="mobile-viewer-image-wrapper"
          style={{ transform: `translate3d(${offset.x}px, ${offset.y}px, 0)` }}
        >
          {displaySrc ? (
            <img
              ref={imageRef}
              src={displaySrc}
              alt={photo?.filename || 'Photo'}
              onLoad={handleImageLoad}
              onError={handleImageError}
              style={{ transform: `scale(${scale})` }}
              draggable={false}
            />
          ) : (
            <div className="mobile-viewer-placeholder" />
          )}
          {(!imageLoaded || loading) && (
            <div className="mobile-viewer-spinner" />
          )}
        </div>
        {hudVisible && renderNavigationButton('prev')}
        {hudVisible && renderNavigationButton('next')}
      </div>

      {hudVisible && (
        <div className="mobile-viewer-hud mobile-viewer-hud--top">
          <div className="mobile-viewer-title">
            <span>{photo?.filename || 'Photo'}</span>
            <span className="mobile-viewer-counter">
              {currentIndex + 1} / {totalCount || 1}
            </span>
          </div>
          <div className="mobile-viewer-top-actions">
            <button
              type="button"
              className="mobile-viewer-icon-btn"
              onClick={isFullscreen ? handleExitFullscreen : handleEnterFullscreen}
              aria-label={isFullscreen ? 'Quitter le plein écran' : 'Passer en plein écran'}
            >
              {isFullscreen ? <Minimize2 size={18} /> : <Maximize2 size={18} />}
            </button>
            {isFullscreen && (
              <button
                type="button"
                className="mobile-viewer-icon-btn"
                onClick={handleExitFullscreen}
                aria-label="Fermer"
              >
                <X size={18} />
              </button>
            )}
          </div>
        </div>
      )}

      {hudVisible && (
        <div className="mobile-viewer-hud mobile-viewer-hud--bottom">
          <div className="mobile-viewer-progress">
            <input
              type="range"
              min={0}
              max={Math.max(totalCount - 1, 0)}
              value={scrubValue}
              onChange={handleScrubChange}
              onPointerDown={handleScrubStart}
              onPointerUp={handleScrubEnd}
              onTouchStart={handleScrubStart}
              onTouchEnd={handleScrubEnd}
            />
            <div className="mobile-viewer-progress-meta">
              <span>{scrubValue + 1} / {Math.max(totalCount, 1)}</span>
              {scrubbing && (
                <button
                  type="button"
                  className="mobile-viewer-progress-cancel"
                  onClick={handleScrubCancel}
                >
                  Annuler
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default FullScreenViewerMobile;
