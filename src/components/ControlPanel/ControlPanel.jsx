import React from 'react';
import { ArrowLeft, ArrowUp, ArrowRight, ArrowDown, Undo2, Tag } from 'lucide-react';
import './ControlPanel.css';

const ControlPanel = ({ 
  onAction, 
  onUndo, 
  selectedTags,
  loading,
  feedbackMessage,
  onDismissFeedback
}) => {
  return (
    <div className="control-panel">
      <div className="main-controls">
        <button
          className="action-btn action-left"
          onClick={() => onAction('left')}
          disabled={loading}
          title="Send to review (← swipe or left arrow)"
        >
          <ArrowLeft size={20} />
          <span>Review</span>
        </button>

        <button
          className="action-btn action-up"
          onClick={() => onAction('up')}
          disabled={loading || selectedTags.length === 0}
          title="Mark partial (↑ swipe or up arrow)"
        >
          <ArrowUp size={20} />
          <span>Partial</span>
          {selectedTags.length > 0 && (
            <div className="tag-count">
              <Tag size={12} />
              {selectedTags.length}
            </div>
          )}
        </button>

        <button
          className="action-btn action-right"
          onClick={() => onAction('right')}
          disabled={loading || selectedTags.length === 0}
          title="Mark complete (→ swipe or right arrow)"
        >
          <ArrowRight size={20} />
          <span>Complete</span>
          {selectedTags.length > 0 && (
            <div className="tag-count">
              <Tag size={12} />
              {selectedTags.length}
            </div>
          )}
        </button>

        <button
          className="action-btn action-down"
          onClick={() => onAction('down')}
          disabled={loading}
          title="Delete (↓ swipe or down arrow)"
        >
          <ArrowDown size={20} />
          <span>Delete</span>
        </button>
      </div>

      <div className="secondary-controls">
        <button
          className="control-btn undo-btn"
          onClick={onUndo}
          disabled={loading}
          title="Undo last action"
        >
          <Undo2 size={18} />
          <span>Undo</span>
        </button>

      </div>

      {feedbackMessage && (
        <div className="action-feedback">
          <span>{feedbackMessage}</span>
          <button 
            type="button" 
            className="feedback-dismiss" 
            onClick={onDismissFeedback}
          >
            Got it
          </button>
        </div>
      )}

      {loading && (
        <div className="loading-overlay">
          <div className="loading-spinner"></div>
        </div>
      )}
    </div>
  );
};

export default ControlPanel;
