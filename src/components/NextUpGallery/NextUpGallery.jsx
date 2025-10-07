import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import './NextUpGallery.css';

const STATUS_META = {
  complete: { label: 'Complete', className: 'status-complete' },
  incomplete: { label: 'Incomplete', className: 'status-incomplete' },
  to_review: { label: 'To Review', className: 'status-review' },
  deleted: { label: 'Deleted', className: 'status-deleted' },
  default: { label: 'Not Tagged', className: 'status-unknown' },
};

const NextUpTile = ({
  item,
  index,
  registerRef,
  onSelect,
  onVisible,
  onKeyNavigate
}) => {
  const [shouldLoad, setShouldLoad] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const tileRef = useRef(null);

  useEffect(() => {
    const node = tileRef.current;
    if (!node) return;

    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            setShouldLoad(true);
            onVisible?.(item);
            observer.disconnect();
          }
        });
      },
      { rootMargin: '160px' }
    );

    observer.observe(node);
    return () => observer.disconnect();
  }, [item, onVisible]);

  const status = STATUS_META[item.status] || STATUS_META.default;
  const label = useMemo(() => {
    const base = item.filename || item.key.split('/').pop();
    return base || `Image #${item.index + 1}`;
  }, [item]);

  return (
    <button
      ref={(node) => {
        tileRef.current = node;
        registerRef(index, node);
      }}
      type="button"
      className={`next-up-tile ${item.isCurrent ? 'is-current' : ''}`}
      onClick={() => onSelect(item.index)}
      onKeyDown={(e) => onKeyNavigate(index, e)}
      role="gridcell"
      aria-label={`Open image #${item.index + 1} (status: ${status.label})`}
    >
      <div className="next-up-thumb">
        {shouldLoad ? (
          item.thumbUrl ? (
            <>
              {!loaded && <div className="thumb-skeleton" aria-hidden="true" />}
              <img
                src={item.thumbUrl}
                alt={label}
                loading="lazy"
                className={`thumb-image ${loaded ? 'is-visible' : ''}`}
                onLoad={() => setLoaded(true)}
                onError={() => setLoaded(true)}
              />
            </>
          ) : (
            <div className="thumb-skeleton" aria-hidden="true" />
          )
        ) : (
          <div className="thumb-skeleton" aria-hidden="true" />
        )}
      </div>

      <div className="next-up-meta">
        <div className="next-up-title" title={label}>
          <span className="next-up-index">#{item.index + 1}</span>
          <span className="next-up-name">{label}</span>
        </div>
        <div className="next-up-status">
          <span className={`status-chip ${status.className}`}>{status.label}</span>
        </div>
        {item.tags && item.tags.length > 0 && (
          <div className="next-up-tags">
            {item.tags.slice(0, 3).map((tag) => (
              <span key={tag} className="tag-pill">{tag}</span>
            ))}
            {item.tags.length > 3 && (
              <span className="tag-pill more">+{item.tags.length - 3}</span>
            )}
          </div>
        )}
      </div>
    </button>
  );
};

const NextUpGallery = ({ items = [], loading, onSelect, onItemVisible }) => {
  const tileRefs = useRef([]);

  useEffect(() => {
    tileRefs.current = [];
  }, [items]);

  const registerRef = useCallback((idx, node) => {
    if (!tileRefs.current) tileRefs.current = [];
    if (node) {
      tileRefs.current[idx] = node;
    }
  }, []);

  const focusItem = useCallback((idx) => {
    if (idx < 0 || idx >= tileRefs.current.length) return;
    const node = tileRefs.current[idx];
    if (node) {
      node.focus();
    }
  }, []);

  const handleKeyNavigate = useCallback(
    (idx, event) => {
      let nextIdx = null;
      switch (event.key) {
        case 'ArrowRight':
        case 'ArrowDown':
          nextIdx = Math.min(items.length - 1, idx + 1);
          break;
        case 'ArrowLeft':
        case 'ArrowUp':
          nextIdx = Math.max(0, idx - 1);
          break;
        case 'Home':
          nextIdx = 0;
          break;
        case 'End':
          nextIdx = items.length - 1;
          break;
        default:
          break;
      }

      if (nextIdx !== null && nextIdx !== idx) {
        event.preventDefault();
        focusItem(nextIdx);
      }

      if ((event.key === 'Enter' || event.key === ' ') && !loading) {
        event.preventDefault();
        onSelect(items[idx].index);
      }
    },
    [focusItem, items, loading, onSelect]
  );

  const skeletons = useMemo(() => Array.from({ length: 8 }), []);

  return (
    <section className="next-up-section" aria-labelledby="next-up-heading">
      <div className="next-up-header">
        <h2 id="next-up-heading">Next up</h2>
        <p>Preview the upcoming photos in this folder.</p>
      </div>
      <div className="next-up-grid" role="grid">
        {loading && items.length === 0
          ? skeletons.map((_, idx) => (
              <div key={idx} className="next-up-tile skeleton" aria-hidden="true">
                <div className="next-up-thumb">
                  <div className="thumb-skeleton" />
                </div>
                <div className="next-up-meta">
                  <div className="skeleton-line" />
                  <div className="skeleton-line short" />
                </div>
              </div>
            ))
          : items.length === 0
            ? (
              <div className="next-up-empty" role="note">
                No additional photos queued right now.
              </div>
            )
            : items.map((item, idx) => (
              <NextUpTile
                key={item.key}
                item={item}
                index={idx}
                registerRef={registerRef}
                onSelect={onSelect}
                onVisible={onItemVisible}
                onKeyNavigate={handleKeyNavigate}
              />
            ))}
      </div>
    </section>
  );
};

export default NextUpGallery;
