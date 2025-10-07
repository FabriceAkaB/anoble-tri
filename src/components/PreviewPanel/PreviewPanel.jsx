import React, { useEffect, useRef } from 'react';
import { X, Image as ImageIcon } from 'lucide-react';
import './PreviewPanel.css';

const PreviewPanel = ({ 
  files, 
  currentIndex, 
  signedUrls, 
  onImageSelect, 
  onClose 
}) => {
  const scrollContainerRef = useRef(null);

  useEffect(() => {
    // Scroll current image into view
    if (scrollContainerRef.current) {
      const currentElement = scrollContainerRef.current.querySelector(
        `.preview-item[data-index="${currentIndex}"]`
      );
      
      if (currentElement) {
        currentElement.scrollIntoView({
          behavior: 'smooth',
          block: 'nearest',
          inline: 'center'
        });
      }
    }
  }, [currentIndex]);

  const handleImageClick = (index) => {
    onImageSelect(index);
    onClose();
  };

  const getVisibleRange = () => {
    const start = Math.max(0, currentIndex - 10);
    const end = Math.min(files.length, currentIndex + 11);
    return { start, end };
  };

  const { start, end } = getVisibleRange();
  const visibleFiles = files.slice(start, end);

  return (
    <div className="preview-panel">
      <div className="preview-header">
        <h3>Preview ({files.length} photos)</h3>
        <button onClick={onClose} className="close-btn">
          <X size={18} />
        </button>
      </div>

      <div className="preview-scroll" ref={scrollContainerRef}>
        {visibleFiles.map((file, index) => {
          const actualIndex = start + index;
          const imageUrl = signedUrls[file.key];
          
          return (
            <div
              key={file.key}
              data-index={actualIndex}
              className={`preview-item ${actualIndex === currentIndex ? 'active' : ''}`}
              onClick={() => handleImageClick(actualIndex)}
            >
              <div className="preview-image-container">
                {imageUrl ? (
                  <img
                    src={imageUrl}
                    alt={file.key}
                    className="preview-image"
                    loading="lazy"
                    onError={(e) => {
                      e.target.style.display = 'none';
                      e.target.nextElementSibling.style.display = 'flex';
                    }}
                  />
                ) : (
                  <div className="preview-placeholder loading">
                    <div className="loading-spinner"></div>
                  </div>
                )}
                
                <div className="preview-placeholder error" style={{ display: 'none' }}>
                  <ImageIcon size={16} />
                </div>
              </div>

              <div className="preview-info">
                <span className="preview-index">{actualIndex + 1}</span>
                <span className="preview-name">
                  {file.key.split('/').pop()}
                </span>
              </div>

              {actualIndex === currentIndex && (
                <div className="current-indicator" />
              )}
            </div>
          );
        })}
      </div>

      <div className="preview-footer">
        <p>
          Showing {start + 1}-{end} of {files.length} photos
        </p>
        <p className="preview-hint">
          Click on any image to jump to it
        </p>
      </div>
    </div>
  );
};

export default PreviewPanel;