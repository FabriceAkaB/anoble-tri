import React from 'react';
import BaseImageViewer from '@/components/ImageViewer/ImageViewer';

const ImageViewerDesktop = ({
  photo,
  onAction: _ignored,
  ...viewerProps
}) => {
  if (!photo) {
    return null;
  }

  return (
    <BaseImageViewer
      imageUrl={photo.imageUrl}
      thumbnailUrl={photo.thumbnailUrl}
      file={photo.file}
      fileEntry={photo.entry}
      currentIndex={photo.index}
      totalFiles={photo.total}
      {...viewerProps}
    />
  );
};

export default ImageViewerDesktop;
