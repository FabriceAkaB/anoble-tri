import express from 'express';
import { 
  ListObjectsV2Command, 
  GetObjectCommand, 
  PutObjectCommand, 
  CopyObjectCommand, 
  DeleteObjectCommand 
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { s3Client, MANIFEST_BUCKET, THUMBNAIL_PREFIX } from '../config/s3.js';
import { isSupportedImageKey } from '../services/matchService.js';

const router = express.Router();

// List prefixes (folders)
router.get('/prefixes', async (req, res) => {
  try {
    const { root = '' } = req.query;
    let continuationToken;
    const seen = new Set();

    do {
      const command = new ListObjectsV2Command({
        Bucket: MANIFEST_BUCKET,
        Prefix: root,
        Delimiter: '/',
        ContinuationToken: continuationToken,
      });

      const response = await s3Client.send(command);
      (response.CommonPrefixes || []).forEach((prefix) => {
        const fullPath = prefix?.Prefix;
        if (!fullPath || seen.has(fullPath)) return;
        seen.add(fullPath);
      });

      continuationToken = response.IsTruncated ? response.NextContinuationToken : undefined;
    } while (continuationToken);

    const prefixes = Array.from(seen).map((fullPath) => ({
      name: fullPath.replace(root, '').replace('/', ''),
      fullPath,
    }));

    res.json({ prefixes });
  } catch (error) {
    console.error('Error listing prefixes:', error);
    res.status(500).json({ error: 'Failed to list prefixes' });
  }
});

// List files in a prefix
router.get('/files', async (req, res) => {
  try {
    const { prefix = '', limit, continuationToken: initialToken } = req.query;

    const parsedLimit = parseInt(limit, 10);
    const shouldLimit = !Number.isNaN(parsedLimit) && parsedLimit > 0;

    let continuationToken = initialToken;
    let collected = 0;
    const files = [];

    do {
      const remaining = shouldLimit ? Math.min(1000, parsedLimit - collected) : 1000;
      if (shouldLimit && remaining <= 0) break;

      const command = new ListObjectsV2Command({
        Bucket: MANIFEST_BUCKET,
        Prefix: prefix,
        MaxKeys: remaining,
        ContinuationToken: continuationToken,
      });

      const response = await s3Client.send(command);
      const thumbSegment = `/${THUMBNAIL_PREFIX.replace(/^\/+|\/+$/g, '')}/`;
      const batch = (response.Contents || [])
        .filter((obj) =>
          !obj.Key.endsWith('/') &&
          !obj.Key.includes('/.') &&
          !obj.Key.includes(thumbSegment) &&
          isSupportedImageKey(obj.Key)
        )
        .map((obj) => ({
          key: obj.Key,
          size: obj.Size,
          lastModified: obj.LastModified,
          etag: obj.ETag?.replace(/"/g, ''),
        }));

      files.push(...batch);
      collected += batch.length;

      const hasMore = response.IsTruncated;
      continuationToken = hasMore ? response.NextContinuationToken : undefined;

      if (!hasMore) break;
    } while (!shouldLimit || collected < parsedLimit);

    files.sort((a, b) => new Date(b.lastModified) - new Date(a.lastModified));

    res.json({
      files,
      hasMore: Boolean(continuationToken),
      nextToken: continuationToken,
    });
  } catch (error) {
    console.error('Error listing files:', error);
    res.status(500).json({ error: 'Failed to list files' });
  }
});

// Get signed URL for file access
router.post('/signed-url', async (req, res) => {
  try {
    const { key, expiresIn = 3600 } = req.body;
    
    const command = new GetObjectCommand({
      Bucket: MANIFEST_BUCKET,
      Key: key,
    });

    const signedUrl = await getSignedUrl(s3Client, command, { 
      expiresIn: parseInt(expiresIn) 
    });

    res.json({ signedUrl });
  } catch (error) {
    console.error('Error generating signed URL:', error);
    res.status(500).json({ error: 'Failed to generate signed URL' });
  }
});

// Get multiple signed URLs
router.post('/signed-urls', async (req, res) => {
  try {
    const { keys, expiresIn = 3600 } = req.body;
    
    const urls = await Promise.all(
      keys.map(async (key) => {
        const command = new GetObjectCommand({
          Bucket: MANIFEST_BUCKET,
          Key: key,
        });

        const signedUrl = await getSignedUrl(s3Client, command, { 
          expiresIn: parseInt(expiresIn) 
        });

        return { key, signedUrl };
      })
    );

    res.json({ urls });
  } catch (error) {
    console.error('Error generating signed URLs:', error);
    res.status(500).json({ error: 'Failed to generate signed URLs' });
  }
});

// Copy object (for tagging and deletion)
router.post('/copy', async (req, res) => {
  try {
    const { sourceKey, destinationKey } = req.body;
    
    const command = new CopyObjectCommand({
      Bucket: MANIFEST_BUCKET,
      CopySource: `${MANIFEST_BUCKET}/${sourceKey}`,
      Key: destinationKey,
    });

    await s3Client.send(command);
    
    res.json({ success: true });
  } catch (error) {
    console.error('Error copying object:', error);
    res.status(500).json({ error: 'Failed to copy object' });
  }
});

export default router;
