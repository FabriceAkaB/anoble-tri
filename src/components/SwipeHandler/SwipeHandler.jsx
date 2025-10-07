import React, { useRef, useState, useCallback, useEffect } from 'react';
import './SwipeHandler.css';

const SwipeHandler = ({
  children,
  onAction,
  onNavigate,
  onCreateTag,
  onTagShortcut,
  onNumberSequence,
  onToggleFullscreen,
  onUndo,
  isFullscreen = false,
}) => {
  const startPos = useRef({ x: 0, y: 0 });
  const currentPos = useRef({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const [swipeDirection, setSwipeDirection] = useState(null);
  const [keyboardDirection, setKeyboardDirection] = useState(null);
  const keyboardIndicatorTimeout = useRef(null);

  const MIN_SWIPE_DISTANCE = 80;

  const handleStart = useCallback((clientX, clientY) => {
    startPos.current = { x: clientX, y: clientY };
    currentPos.current = { x: clientX, y: clientY };
    setIsDragging(true);
    setSwipeDirection(null);
    if (keyboardIndicatorTimeout.current) {
      clearTimeout(keyboardIndicatorTimeout.current);
      keyboardIndicatorTimeout.current = null;
    }
    setKeyboardDirection(null);
  }, []);

  const handleMove = useCallback((clientX, clientY) => {
    if (!isDragging) return;

    const deltaX = clientX - startPos.current.x;
    const deltaY = clientY - startPos.current.y;
    const distance = Math.sqrt(deltaX * deltaX + deltaY * deltaY);

    currentPos.current = { x: clientX, y: clientY };

    if (distance > 20) {
      const absX = Math.abs(deltaX);
      const absY = Math.abs(deltaY);

      let direction = null;
      
      if (absX > absY) {
        // Horizontal swipe
        direction = deltaX > 0 ? 'right' : 'left';
      } else {
        // Vertical swipe
        direction = deltaY > 0 ? 'down' : 'up';
      }

      setSwipeDirection(direction);
    }
  }, [isDragging]);

  const handleEnd = useCallback(() => {
    if (!isDragging) return;

    const deltaX = currentPos.current.x - startPos.current.x;
    const deltaY = currentPos.current.y - startPos.current.y;

    if (swipeDirection) {
      const absX = Math.abs(deltaX);
      const absY = Math.abs(deltaY);
      const distance = Math.sqrt(deltaX * deltaX + deltaY * deltaY);

      // Ensure the dominant axis also travels far enough when swiping horizontally vs vertically.
      const dominantTravel = swipeDirection === 'left' || swipeDirection === 'right' ? absX : absY;

      if (distance >= MIN_SWIPE_DISTANCE && dominantTravel >= MIN_SWIPE_DISTANCE) {
        onAction(swipeDirection);
      }
    }

    setIsDragging(false);
    setSwipeDirection(null);
  }, [isDragging, swipeDirection, onAction]);

  // Touch events
  const isDragInteraction = (event) => {
    const target = event?.target;
    if (!target || typeof target.closest !== 'function') {
      return false;
    }
    return Boolean(target.closest('[data-swipe-ignore="true"]')) ||
      Boolean(target.closest('[draggable="true"]'));
  };

  const handleTouchStart = (e) => {
    if (isDragInteraction(e)) {
      return;
    }
    e.preventDefault();
    const touch = e.touches[0];
    handleStart(touch.clientX, touch.clientY);
  };

  const handleTouchMove = (e) => {
    if (isDragInteraction(e)) {
      return;
    }
    e.preventDefault();
    const touch = e.touches[0];
    handleMove(touch.clientX, touch.clientY);
  };

  const handleTouchEnd = (e) => {
    if (isDragInteraction(e)) {
      return;
    }
    e.preventDefault();
    handleEnd();
  };

  // Mouse events (for desktop)
  const handleMouseDown = (e) => {
    if (isDragInteraction(e)) {
      return;
    }
    e.preventDefault();
    handleStart(e.clientX, e.clientY);
  };

  const handleMouseMove = (e) => {
    if (isDragInteraction(e)) {
      return;
    }
    e.preventDefault();
    handleMove(e.clientX, e.clientY);
  };

  const handleMouseUp = (e) => {
    if (isDragInteraction(e)) {
      return;
    }
    e.preventDefault();
    handleEnd();
  };

  const showKeyboardIndicator = useCallback((direction) => {
    if (keyboardIndicatorTimeout.current) {
      clearTimeout(keyboardIndicatorTimeout.current);
    }
    setKeyboardDirection(direction);
    keyboardIndicatorTimeout.current = setTimeout(() => {
      keyboardIndicatorTimeout.current = null;
      setKeyboardDirection(null);
    }, 300);
  }, []);

  // Keyboard events
  const handleKeyDown = useCallback((e) => {
    const activeElement = typeof document !== 'undefined' ? document.activeElement : null;
    if (activeElement && (activeElement.tagName === 'INPUT' ||
      activeElement.tagName === 'TEXTAREA' ||
      activeElement.tagName === 'SELECT' ||
      activeElement.isContentEditable)) {
      return;
    }

    const key = e.key;
    const lower = key.toLowerCase();

    if (key === 'ArrowLeft') {
      if (onNavigate) {
        e.preventDefault();
        onNavigate('prev');
      }
      return;
    }

    if (key === 'ArrowRight') {
      if (onNavigate) {
        e.preventDefault();
        onNavigate('next');
      }
      return;
    }

    if (key === ' ') {
      if (onCreateTag) {
        e.preventDefault();
        onCreateTag();
      }
      return;
    }

    if (key === 'CapsLock') {
      if (typeof onNumberSequence === 'function') {
        onNumberSequence({
          type: 'startCapsLock',
          shift: e.shiftKey,
          ctrl: e.ctrlKey || e.metaKey || e.altKey,
        });
      }
      return;
    }

    let digit = null;

    if (/^[0-9]$/.test(key)) {
      digit = parseInt(key, 10);
    } else if (e.code && /^Digit[0-9]$/.test(e.code)) {
      digit = parseInt(e.code.replace('Digit', ''), 10);
    } else if (e.code && /^Numpad[0-9]$/.test(e.code)) {
      digit = parseInt(e.code.replace('Numpad', ''), 10);
    }

    if (digit !== null) {
      if (typeof onNumberSequence === 'function') {
        e.preventDefault();
        onNumberSequence({
          digit,
          shift: e.shiftKey,
          ctrl: e.ctrlKey || e.metaKey || e.altKey,
        });
        return;
      }

      if (digit === 0) {
        return;
      }

      if (onTagShortcut) {
        e.preventDefault();
        const append = e.ctrlKey || e.metaKey || e.altKey;
        const team = e.shiftKey ? 'team2' : 'team1';
        onTagShortcut(team, digit, append);
      }
      return;
    }

    if (lower === 'f') {
      if (onToggleFullscreen) {
        e.preventDefault();
        onToggleFullscreen();
      }
      return;
    }

    if (lower === 'z' && (e.metaKey || e.ctrlKey)) {
      if (typeof onUndo === 'function') {
        e.preventDefault();
        onUndo();
      }
      return;
    }

    if (key === 'Escape') {
      if (isFullscreen && onToggleFullscreen) {
        e.preventDefault();
        onToggleFullscreen(false);
      }
      return;
    }

    let direction = null;

    switch (lower) {
      case 'a':
        direction = 'left';
        break;
      case 'w':
        direction = 'up';
        break;
      case 'd':
        direction = 'right';
        break;
      case 's':
      case 'arrowdown':
        direction = 'down';
        break;
      default:
        return;
    }

    if (!onAction) {
      return;
    }

    e.preventDefault();
    showKeyboardIndicator(direction);
    onAction(direction);
  }, [
    onAction,
    onNavigate,
    onCreateTag,
    onTagShortcut,
    onNumberSequence,
    onToggleFullscreen,
    onUndo,
    isFullscreen,
    showKeyboardIndicator,
  ]);

  useEffect(() => {
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [handleKeyDown]);

  useEffect(() => {
    return () => {
      if (keyboardIndicatorTimeout.current) {
        clearTimeout(keyboardIndicatorTimeout.current);
      }
    };
  }, []);

  const indicatorDirection = (isDragging && swipeDirection) || keyboardDirection;

  return (
    <div
      className={`swipe-handler ${isDragging ? 'dragging' : ''} ${
        indicatorDirection ? `swipe-${indicatorDirection}` : ''
      }`}
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
      onMouseDown={handleMouseDown}
      onMouseMove={isDragging ? handleMouseMove : undefined}
      onMouseUp={isDragging ? handleMouseUp : undefined}
      tabIndex={0}
    >
      {children}
      
      {indicatorDirection && (
        <div className={`swipe-indicator swipe-indicator-${indicatorDirection}`}>
          <div className="swipe-indicator-content">
            <div className="swipe-icon">
              {indicatorDirection === 'left' && '←'}
              {indicatorDirection === 'up' && '↑'}
              {indicatorDirection === 'right' && '→'}
              {indicatorDirection === 'down' && '↓'}
            </div>
            <div className="swipe-text">
              {indicatorDirection === 'left' && 'No Tags'}
              {indicatorDirection === 'up' && 'Tag Incomplete'}
              {indicatorDirection === 'right' && 'Tag Complete'}
              {indicatorDirection === 'down' && 'Delete'}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default SwipeHandler;
