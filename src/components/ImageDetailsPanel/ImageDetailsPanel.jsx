import React from 'react';
import { ChevronDown, ChevronUp, Tag, Info, AlertCircle, Undo2 } from 'lucide-react';
import './ImageDetailsPanel.css';

const statusLabels = {
  complete: 'Complete',
  incomplete: 'Incomplete',
  to_review: 'To Review',
  deleted: 'Deleted',
};

const statusColors = {
  complete: '#34d399',
  incomplete: '#fbbf24',
  to_review: '#d1d5db',
  deleted: '#f87171',
};

const selectionLabels = {
  none: 'Not selected',
  partial: 'Partially selected',
  complete: 'Fully selected',
};

const ImageDetailsPanel = ({
  file,
  fileEntry,
  expanded,
  onToggle,
  loading,
  onUndo,
  actionMessage,
  onDismissFeedback
}) => {
  const appliedTags = fileEntry?.tags || [];
  const filename = file?.key?.split('/').pop() || 'Unknown file';
  const selectionState = fileEntry?.selectionState || 'none';
  const status = statusLabels[fileEntry?.status] || 'Incomplete';
  const statusColor = statusColors[fileEntry?.status] || '#fbbf24';

  const renderTagChips = () => {
    if (appliedTags.length === 0) {
      return (
        <div className="image-details-empty">
          <AlertCircle size={14} />
          <span>No tags assigned yet</span>
        </div>
      );
    }

    return (
      <div className="image-details-tags">
        {appliedTags.map(tag => (
          <span key={tag} className="image-details-tag">
            <Tag size={12} />
            {tag}
          </span>
        ))}
      </div>
    );
  };

  return (
    <div className="image-details-panel expanded">
      <div className="image-details-content">
        <div className="image-details-section">
          <h4>Fichier</h4>
          <div className="image-details-file-info">
            <span className="image-details-filename">{filename}</span>
            <span className="image-details-status" style={{ color: statusColor }}>
              {status}
            </span>
          </div>
        </div>

        <div className="image-details-section">
          <h4>Tags</h4>
          {renderTagChips()}
        </div>

        <div className="image-details-section">
          <h4>Selection</h4>
          <div className="image-details-selection">
            <span>{selectionLabels[selectionState] || selectionLabels.none}</span>
          </div>
        </div>

        {actionMessage && (
          <div className="image-details-feedback">
            <span>{actionMessage}</span>
            <button type="button" onClick={() => onDismissFeedback?.()}>Got it</button>
          </div>
        )}

        {onUndo && (
          <button
            type="button"
            className="image-undo-btn"
            onClick={onUndo}
            disabled={loading}
          >
            <Undo2 size={14} />
            <span>Undo</span>
          </button>
        )}
      </div>
    </div>
  );
};

export default ImageDetailsPanel;
