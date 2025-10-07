import React, { useState, useRef, useEffect, useCallback } from 'react';
import { ZoomIn, ZoomOut, ChevronLeft, ChevronRight, Image as ImageIcon } from 'lucide-react';
import './ImageViewer.css';

const ImageViewer = ({ 
  imageUrl,
  thumbnailUrl,
  file, 
  fileEntry, 
  currentIndex, 
  totalFiles, 
  onNavigate,
  onJumpToIndex,
  loading,
  animation,
  onAnimationEnd,
  isFullscreen = false,
}) => {
  const [isZoomed, setIsZoomed] = useState(false);
  const [zoomLevel, setZoomLevel] = useState(1);
  const [imageLoaded, setImageLoaded] = useState(false);
  const [imageError, setImageError] = useState(false);
  const imageRef = useRef(null);
  const containerRef = useRef(null);
  const holdTimeoutRef = useRef(null);
  const holdIntervalRef = useRef(null);
  const touchActiveRef = useRef(false);
  const [isEditingPosition, setIsEditingPosition] = useState(false);
  const [progressInputValue, setProgressInputValue] = useState('');
  const progressInputRef = useRef(null);

  useEffect(() => {
    setImageLoaded(false);
    setImageError(false);
    setIsZoomed(false);
    setZoomLevel(1);
  }, [imageUrl]);

  const handleImageLoad = () => {
    setImageLoaded(true);
    setImageError(false);
  };

  const handleImageError = () => {
    setImageError(true);
    setImageLoaded(false);
  };

  useEffect(() => {
    if (!isEditingPosition) {
      setProgressInputValue(String(currentIndex + 1));
    }
  }, [currentIndex, isEditingPosition]);

  useEffect(() => {
    if (isEditingPosition && progressInputRef.current) {
      const input = progressInputRef.current;
      requestAnimationFrame(() => {
        input.focus();
        input.select();
      });
    }
  }, [isEditingPosition]);

  const handleDoubleClick = () => {
    if (isZoomed) {
      setIsZoomed(false);
      setZoomLevel(1);
    } else {
      setIsZoomed(true);
      setZoomLevel(2);
    }
  };

  const handleZoomIn = () => {
    const newZoom = Math.min(zoomLevel * 1.5, 5);
    setZoomLevel(newZoom);
    setIsZoomed(newZoom > 1);
  };

  const handleZoomOut = () => {
    const newZoom = Math.max(zoomLevel / 1.5, 0.5);
    setZoomLevel(newZoom);
    setIsZoomed(newZoom > 1);
  };

  const clearHoldTimers = useCallback(() => {
    if (holdTimeoutRef.current) {
      clearTimeout(holdTimeoutRef.current);
      holdTimeoutRef.current = null;
    }
    if (holdIntervalRef.current) {
      clearInterval(holdIntervalRef.current);
      holdIntervalRef.current = null;
    }
  }, []);

  const handleHoldStart = useCallback((event, direction) => {
    if (!onNavigate) return;

    if (typeof event.button === 'number' && event.button !== 0) {
      return;
    }

    if (event.type === 'touchstart') {
      touchActiveRef.current = true;
    }

    if (touchActiveRef.current && event.type === 'mousedown') {
      return;
    }

    event.preventDefault();
    if (event.currentTarget && typeof event.currentTarget.focus === 'function') {
      event.currentTarget.focus();
    }
    clearHoldTimers();

    onNavigate(direction);

    holdTimeoutRef.current = setTimeout(() => {
      holdIntervalRef.current = setInterval(() => {
        onNavigate(direction);
      }, 180);
    }, 400);
  }, [clearHoldTimers, onNavigate]);

  const handleHoldEnd = useCallback(() => {
    touchActiveRef.current = false;
    clearHoldTimers();
  }, [clearHoldTimers]);

  const handleKeyActivate = useCallback((event, direction) => {
    if (!onNavigate) return;
    if (event.key === 'Enter' || event.key === ' ' || event.key === 'Spacebar') {
      event.preventDefault();
      onNavigate(direction);
    }
  }, [onNavigate]);

  const handleViewerAnimation = useCallback((event) => {
    if (!animation) return;
    if (event.target !== event.currentTarget) return;
    if (typeof onAnimationEnd === 'function') {
      onAnimationEnd();
    }
  }, [animation, onAnimationEnd]);

  const cancelProgressEdit = useCallback(() => {
    setIsEditingPosition(false);
    setProgressInputValue(String(currentIndex + 1));
  }, [currentIndex]);

  const commitProgressEdit = useCallback(() => {
    if (!isEditingPosition) return;

    const raw = (progressInputValue || '').trim();
    if (!raw) {
      cancelProgressEdit();
      return;
    }

    const numeric = Number.parseInt(raw, 10);
    if (!Number.isFinite(numeric)) {
      cancelProgressEdit();
      return;
    }

    const cappedTotal = Math.max(totalFiles || 1, 1);
    const target = Math.min(Math.max(numeric, 1), cappedTotal);

    setIsEditingPosition(false);
    setProgressInputValue(String(target));

    if (typeof onJumpToIndex === 'function') {
      onJumpToIndex(target - 1);
    }
  }, [isEditingPosition, progressInputValue, totalFiles, onJumpToIndex, cancelProgressEdit]);

  const handleProgressClick = () => {
    if (totalFiles <= 0) {
      return;
    }
    setIsEditingPosition(true);
  };

  const handleProgressChange = (event) => {
    const value = event.target.value.replace(/[^0-9]/g, '');
    setProgressInputValue(value);
  };

  const handleProgressSubmit = (event) => {
    event.preventDefault();
    commitProgressEdit();
  };

  const handleProgressKeyDown = (event) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      cancelProgressEdit();
    }
  };

  useEffect(
    () => () => {
      touchActiveRef.current = false;
      clearHoldTimers();
    },
    [clearHoldTimers]
  );

  const getStatusColor = (status) => {
    switch (status) {
      case 'complete':
        return '#10b981';
      case 'incomplete':
        return '#f59e0b';
      case 'to_review':
        return '#6b7280';
      case 'deleted':
        return '#ef4444';
      default:
        return '#64748b';
    }
  };

  const getStatusText = (status) => {
    switch (status) {
      case 'complete':
        return 'Complete';
      case 'incomplete':
        return 'Incomplete';
      case 'to_review':
        return 'To Review';
      case 'deleted':
        return 'Deleted';
      default:
        return 'Not Tagged';
    }
  };

  const isImageFile = (filename) => {
    const imageExtensions = ['.jpg', '.jpeg', '.png', '.gif', '.bmp', '.webp', '.svg'];
    return imageExtensions.some(ext => 
      filename.toLowerCase().endsWith(ext)
    );
  };

  const isImage = isImageFile(file?.key || '');

  const viewerClassName = `image-viewer${isFullscreen ? ' is-fullscreen' : ''}`;

  return (
    <div className={viewerClassName} ref={containerRef}>
      {/* Navigation arrows */}
      <button
        className="nav-arrow nav-arrow-left"
        onMouseDown={(event) => handleHoldStart(event, 'prev')}
        onMouseUp={handleHoldEnd}
        onMouseLeave={handleHoldEnd}
        onTouchStart={(event) => handleHoldStart(event, 'prev')}
        onTouchEnd={handleHoldEnd}
        onTouchCancel={handleHoldEnd}
        onKeyDown={(event) => handleKeyActivate(event, 'prev')}
        disabled={currentIndex === 0}
      >
        <ChevronLeft size={24} />
      </button>

      <button
        className="nav-arrow nav-arrow-right"
        onMouseDown={(event) => handleHoldStart(event, 'next')}
        onMouseUp={handleHoldEnd}
        onMouseLeave={handleHoldEnd}
        onTouchStart={(event) => handleHoldStart(event, 'next')}
        onTouchEnd={handleHoldEnd}
        onTouchCancel={handleHoldEnd}
        onKeyDown={(event) => handleKeyActivate(event, 'next')}
        disabled={currentIndex >= totalFiles - 1}
      >
        <ChevronRight size={24} />
      </button>

      {/* Image container */}
      <div
        className={`image-container ${isZoomed ? 'is-zoomed' : ''} ${animation ? `animate-${animation}` : ''}`}
        onAnimationEnd={handleViewerAnimation}
      >
        {loading && !imageUrl && !thumbnailUrl ? (
          <div className="image-placeholder loading">
            <div className="loading-spinner"></div>
            <p>Loading image...</p>
          </div>
        ) : (!isImage || imageError) ? (
          <div className="image-placeholder error">
            <ImageIcon size={48} />
            <p>
              {!isImage
                ? 'Not an image file'
                : 'Failed to load image'
              }
            </p>
            {file && (
              <span className="filename">{file.key.split('/').pop()}</span>
            )}
          </div>
        ) : (!imageUrl && !thumbnailUrl) ? (
          <div className="image-placeholder loading">
            <div className="loading-spinner"></div>
            <p>Preparing image...</p>
          </div>
        ) : (
          <div className="image-layers">
            <div className={`thumbnail-layer ${thumbnailUrl ? 'is-visible' : ''}`}>
              {thumbnailUrl && (
                <img
                  src={thumbnailUrl}
                  alt=""
                  aria-hidden="true"
                  className={`thumbnail-image ${imageLoaded ? 'is-hidden' : 'is-visible'}`}
                  draggable={false}
                />
              )}
            </div>

            <div className={`main-layer ${imageLoaded ? 'is-visible' : ''}`}>
              {imageUrl && (
                <img
                  ref={imageRef}
                  src={imageUrl}
                  alt={file?.key || 'Image'}
                  className={`main-image ${isZoomed ? 'zoomed' : ''}`}
                  style={{
                    transform: isZoomed ? `scale(${zoomLevel})` : 'none',
                  }}
                  onLoad={handleImageLoad}
                  onError={handleImageError}
                  onDoubleClick={handleDoubleClick}
                  draggable={false}
                />
              )}
            </div>
          </div>
        )}

        {!imageLoaded && imageUrl && !imageError && !thumbnailUrl && (
          <div className="image-placeholder loading">
            <div className="loading-spinner"></div>
            <p>Loading...</p>
          </div>
        )}
      </div>

      {/* Image controls */}
      {imageLoaded && imageUrl && (
        <div className="image-controls">
          <button onClick={handleZoomOut} className="control-btn">
            <ZoomOut size={16} />
          </button>
          <button onClick={handleZoomIn} className="control-btn">
            <ZoomIn size={16} />
          </button>
          <span className="zoom-level">{Math.round(zoomLevel * 100)}%</span>
        </div>
      )}

      {/* Progress indicator */}
      <div className="progress-indicator">
      <div className="progress-bar">
        <div 
          className="progress-fill"
          style={{ width: `${((currentIndex + 1) / totalFiles) * 100}%` }}
        />
      </div>
        {isEditingPosition ? (
          <form
            className="progress-edit-form"
            onSubmit={handleProgressSubmit}
          >
            <input
              ref={progressInputRef}
              className="progress-input"
              value={progressInputValue}
              onChange={handleProgressChange}
              onBlur={commitProgressEdit}
              onKeyDown={handleProgressKeyDown}
              data-swipe-ignore="true"
              inputMode="numeric"
              pattern="[0-9]*"
              aria-label="Aller à l'image"
            />
            <span className="progress-total">/ {totalFiles}</span>
          </form>
        ) : (
          <button
            type="button"
            className="progress-text"
            onClick={handleProgressClick}
            title="Cliquer pour aller à une image précise"
          >
            {currentIndex + 1} / {totalFiles}
          </button>
        )}
      </div>

      {/* File info */}
      {file && (
        <div className="file-info">
          <div className="file-name">
            {file.key.split('/').pop()}
          </div>
          <span
            className={`asset-status ${imageLoaded ? 'is-loaded' : 'is-thumb'}`}
            aria-live="polite"
          >
            {imageLoaded ? 'HD' : 'Thumb'}
          </span>
          
          {fileEntry && (
            <div className="file-status">
              <div 
                className="status-indicator"
                style={{ backgroundColor: getStatusColor(fileEntry.status) }}
              />
              <span className="status-text">
                {getStatusText(fileEntry.status)}
              </span>
              
              {fileEntry.tags && fileEntry.tags.length > 0 && (
                <div className="assigned-tags">
                  {fileEntry.tags.map((tag) => (
                    <span key={tag} className="tag-badge">
                      {tag}
                    </span>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default ImageViewer;
