import React from 'react';
import { X, Image as ImageIcon } from 'lucide-react';
import './TagGalleryModal.css';

const statusLabels = {
  complete: 'Complete',
  incomplete: 'Incomplete',
  to_review: 'To Review',
  deleted: 'Deleted',
};

const TagGalleryModal = ({ tag, items, loading, error, onClose }) => {
  const renderContent = () => {
    if (loading) {
      return (
        <div className="tag-gallery-loading">
          <div className="loading-spinner" />
          <p>Loading photos...</p>
        </div>
      );
    }

    if (error) {
      return (
        <div className="tag-gallery-message error">
          <p>{error}</p>
        </div>
      );
    }

    if (!items || items.length === 0) {
      return (
        <div className="tag-gallery-message empty">
          <p>No photos assigned to this tag yet.</p>
        </div>
      );
    }

    return (
      <div className="tag-gallery-grid">
        {items.map((item) => (
          <div key={item.key} className="tag-gallery-item">
            {item.url ? (
              <img
                src={item.url}
                alt={item.name}
                loading="lazy"
                className="tag-gallery-image"
                draggable={false}
              />
            ) : (
              <div className="tag-gallery-placeholder">
                <ImageIcon size={28} />
                <span>Preview unavailable</span>
              </div>
            )}
            <div className="tag-gallery-meta">
              <span className="tag-gallery-name">{item.name}</span>
              {item.status && (
                <span className={`tag-gallery-status status-${item.status || 'unknown'}`}>
                  {statusLabels[item.status] || 'Not Tagged'}
                </span>
              )}
            </div>
          </div>
        ))}
      </div>
    );
  };

  return (
    <div className="tag-gallery-overlay" role="dialog" aria-modal="true">
      <div className="tag-gallery-backdrop" onClick={onClose} />
      <div className="tag-gallery-dialog">
        <div className="tag-gallery-header">
          <div>
            <h3>{tag}</h3>
            <span>{items?.length || 0} photo{items?.length === 1 ? '' : 's'}</span>
          </div>
          <button className="tag-gallery-close" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>
        <div className="tag-gallery-body">
          {renderContent()}
        </div>
      </div>
    </div>
  );
};

export default TagGalleryModal;
