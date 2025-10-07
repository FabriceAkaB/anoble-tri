import {
  GetObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import sharp from 'sharp';
import {
  s3Client,
  MANIFEST_BUCKET,
  OBJECT_BUCKET,
  MANIFEST_PREFIX,
  THUMBNAIL_PREFIX,
} from '../config/s3.js';

const DEFAULT_STATUS_DEFINITIONS = [
  { id: 'incomplete', label: 'Incomplete' },
  { id: 'complete', label: 'Complete' },
  { id: 'to_review', label: 'To review' },
  { id: 'deleted', label: 'Deleted' },
];

const DEFAULT_SELECTION_STATES = [
  { id: 'none', label: 'Not selected' },
  { id: 'partial', label: 'Partially selected' },
  { id: 'complete', label: 'Fully selected' },
];

export const SUPPORTED_IMAGE_EXTENSIONS = [
  '.jpg',
  '.jpeg',
  '.png',
  '.gif',
  '.webp',
  '.bmp',
  '.tif',
  '.tiff',
  '.heic',
  '.heif',
];

export const isSupportedImageKey = (key = '') => {
  const normalized = key.toLowerCase();
  return SUPPORTED_IMAGE_EXTENSIONS.some((ext) => normalized.endsWith(ext));
};

export const sanitizeMatchName = (matchName = '') => {
  return matchName
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '-')
    .replace(/[^a-z0-9._-]/g, '-');
};

const normalizeMatchPath = (matchName = '') => {
  return (matchName || '')
    .trim()
    .replace(/\\/g, '/')
    .replace(/\/+/g, '/')
    .replace(/^\/+|\/+$/g, '');
};

const buildPrefixCandidates = (matchName = '') => {
  const candidates = [];
  const normalized = normalizeMatchPath(matchName);
  const legacySanitized = sanitizeMatchName(matchName);

  const pushCandidate = (value) => {
    const trimmed = normalizeMatchPath(value);
    if (!trimmed) return;
    if (!candidates.includes(trimmed)) {
      candidates.push(trimmed);
    }
  };

  pushCandidate(normalized);
  pushCandidate(legacySanitized);

  if (normalized) {
    const lowerNormalized = normalized.toLowerCase();
    pushCandidate(lowerNormalized);
  }

  return candidates;
};

const manifestKeyFor = (matchName) => {
  const sanitized = sanitizeMatchName(matchName);
  const prefix = MANIFEST_PREFIX.replace(/\/*$/, '');
  return `${prefix}/${sanitized}/manifest.json`;
};

const isHiddenResourceName = (name = '') => {
  if (!name) return false;
  return name.startsWith('.') || name.toLowerCase().startsWith('._');
};

const normalizePhotoEntry = (entry) => ({
  filename: entry.filename,
  key: entry.key,
  thumbnailKey: entry.thumbnailKey || entry.previewKey || null,
  tags: Array.isArray(entry.tags) ? Array.from(new Set(entry.tags.filter(Boolean))) : [],
  status: entry.status || 'incomplete',
  display: entry.display !== false,
  selected: entry.selected === true,
  selectionState: entry.selectionState || 'none',
  metadata: entry.metadata || {},
  history: Array.isArray(entry.history) ? entry.history : [],
  createdAt: entry.createdAt || new Date().toISOString(),
  updatedAt: entry.updatedAt || new Date().toISOString(),
});

const buildDefaultManifest = (matchName, photos = []) => {
  const sanitized = sanitizeMatchName(matchName);
  const timestamp = new Date().toISOString();

  const normalizedPhotos = photos
    .map((photo) => {
      if (!photo) return null;

      if (typeof photo === 'string') {
        return normalizePhotoEntry({
          filename: photo,
          key: `${sanitized}/${photo}`,
        });
      }

      const filename = photo.filename || photo.key?.split('/').pop();
      if (!filename) return null;

      const key = photo.key
        || (photo.prefix ? `${normalizeMatchPath(photo.prefix)}/${filename}` : `${sanitized}/${filename}`);

      return normalizePhotoEntry({
        filename,
        key,
        thumbnailKey: photo.thumbnailKey || null,
        tags: Array.isArray(photo.tags) ? photo.tags : [],
        metadata: photo.metadata || {},
      });
    })
    .filter(Boolean);

  return {
    match: sanitized,
    version: 2,
    createdAt: timestamp,
    updatedAt: timestamp,
    statusDefinitions: DEFAULT_STATUS_DEFINITIONS,
    selectionStates: DEFAULT_SELECTION_STATES,
    tags: [],
    photos: normalizedPhotos,
    progress: { lastIndex: 0, pass: 1 },
    metadata: {},
  };
};

const listObjectEntries = async (matchName) => {
  const prefixCandidates = buildPrefixCandidates(matchName);
  const entries = [];
  const thumbnailMap = new Map();
  const seenKeys = new Set();
  const thumbDir = THUMBNAIL_PREFIX.replace(/^\/+|\/+$/g, '');
  const thumbSegment = thumbDir ? `/${thumbDir}/` : '/_thumbs/';

  for (const candidate of prefixCandidates) {
    if (!candidate) continue;

    const basePrefix = `${candidate.replace(/\/+$/, '')}/`;
    let continuationToken;

    do {
      const command = new ListObjectsV2Command({
        Bucket: OBJECT_BUCKET,
        Prefix: basePrefix,
        ContinuationToken: continuationToken,
      });

      const response = await s3Client.send(command);
      const contents = response.Contents || [];

      contents.forEach((item) => {
        if (!item?.Key) return;
        if (item.Key.endsWith('/')) return;
        if (item.Key.includes('/.')) return;
        if (!item.Key.startsWith(basePrefix)) return;

      const relative = item.Key.slice(basePrefix.length);
      if (!relative) return;

      if (thumbDir && relative.startsWith(`${thumbDir}/`)) {
        const thumbName = relative.slice(thumbDir.length + 1);
        if (!thumbName || thumbName.includes('/')) return;
        const baseName = thumbName.replace(/\.[^.]+$/, '').toLowerCase();
        const thumbKey = `${candidate}/${relative}`;
        if (!thumbnailMap.has(baseName)) {
          thumbnailMap.set(baseName, thumbKey);
        }
        return;
      }

      if (relative.includes('/')) return;
      if (isHiddenResourceName(relative)) return;
      if (!isSupportedImageKey(relative)) return;

        const uniqueKey = `${candidate}::${relative.toLowerCase()}`;
        if (seenKeys.has(uniqueKey)) {
          return;
        }

        seenKeys.add(uniqueKey);
        entries.push({
          filename: relative,
          prefix: candidate,
          key: `${candidate}/${relative}`,
          size: item.Size,
          lastModified: item.LastModified,
          etag: item.ETag?.replace(/"/g, ''),
        });
      });

      continuationToken = response.IsTruncated ? response.NextContinuationToken : undefined;
    } while (continuationToken);
  }

  return { files: entries, thumbnails: thumbnailMap };
};

const listObjectKeys = async (matchName) => {
  const { files } = await listObjectEntries(matchName);
  return files.map((entry) => entry.filename);
};

export const listMatches = async () => {
  const manifestFolder = `${MANIFEST_PREFIX.replace(/\/*$/, '')}/`;
  let continuationToken;
  const prefixes = new Set();

  do {
    const command = new ListObjectsV2Command({
      Bucket: OBJECT_BUCKET,
      Delimiter: '/',
      ContinuationToken: continuationToken,
    });

    const response = await s3Client.send(command);
    (response.CommonPrefixes || []).forEach((item) => {
      const prefix = item?.Prefix?.replace(/\/$/, '');
      if (!prefix) return;
      if (prefix === manifestFolder.replace(/\/$/, '')) return;
      prefixes.add(prefix);
    });

    continuationToken = response.IsTruncated ? response.NextContinuationToken : undefined;
  } while (continuationToken);

  return Array.from(prefixes)
    .sort()
    .map((match) => ({
      id: match,
      displayName: match.replace(/-/g, ' '),
    }));
};

export const getManifest = async (matchName) => {
  const key = manifestKeyFor(matchName);
  const sanitizedMatch = sanitizeMatchName(matchName);
  const command = new GetObjectCommand({
    Bucket: MANIFEST_BUCKET,
    Key: key,
  });

  try {
    const response = await s3Client.send(command);
    const body = await response.Body.transformToString();
    const parsed = JSON.parse(body || '{}');

    if (!Array.isArray(parsed.photos)) {
      parsed.photos = [];
    }

    const normalizedPhotos = parsed.photos.map(normalizePhotoEntry);
    const filenamesInManifest = new Map();

    normalizedPhotos.forEach((photo) => {
      const filename = photo?.filename || photo?.key?.split('/').pop();
      if (!filename) return;

      const lookupKey = filename.toLowerCase();
      filenamesInManifest.set(lookupKey, photo);
    });

    const { files: objectEntries, thumbnails: thumbnailMap } = await listObjectEntries(matchName);
    const entryMap = new Map();

    objectEntries.forEach((entry) => {
      if (!entry?.filename) return;
      const lookupKey = entry.filename.toLowerCase();
      if (!entryMap.has(lookupKey)) {
        entryMap.set(lookupKey, entry);
      }
    });

    let manifestUpdated = false;

    normalizedPhotos.forEach((photo) => {
      const filename = photo?.filename || photo?.key?.split('/').pop();
      if (!filename) return;

       if (isHiddenResourceName(filename)) {
        if (photo.status !== 'hard_deleted' || photo.display !== false) {
          photo.status = 'hard_deleted';
          photo.display = false;
          manifestUpdated = true;
        }
        return;
      }

      const lookupKey = filename.toLowerCase();
      const entry = entryMap.get(lookupKey);
      const expectedKey = entry?.key || `${entry?.prefix || sanitizedMatch}/${entry?.filename || filename}`;

      if (expectedKey && photo.key !== expectedKey) {
        photo.key = expectedKey;
        manifestUpdated = true;
      }

      if (!photo.thumbnailKey) {
        const baseName = filename.replace(/\.[^.]+$/, '').toLowerCase();
        const existingThumb = thumbnailMap.get(baseName);
        if (existingThumb) {
          photo.thumbnailKey = existingThumb;
          manifestUpdated = true;
        }
      }
    });

    objectEntries.forEach((entry) => {
      if (!entry?.filename) return;
      if (isHiddenResourceName(entry.filename)) return;
      const lookupKey = entry.filename.toLowerCase();
      if (filenamesInManifest.has(lookupKey)) {
        return;
      }

      manifestUpdated = true;
      const timestamp = new Date().toISOString();
      const baseName = entry.filename.replace(/\.[^.]+$/, '').toLowerCase();
      const existingThumb = thumbnailMap.get(baseName);
      const newEntry = normalizePhotoEntry({
        filename: entry.filename,
        key: entry.key,
        thumbnailKey: existingThumb || null,
        createdAt: timestamp,
        updatedAt: timestamp,
        tags: [],
        history: [],
      });

      normalizedPhotos.push(newEntry);
      filenamesInManifest.set(lookupKey, newEntry);
    });

    parsed.photos = normalizedPhotos;

    const attachThumbnailMap = (manifestObject) => {
      if (manifestObject && thumbnailMap instanceof Map) {
        manifestObject._thumbnailMap = thumbnailMap;
      }
      return manifestObject;
    };

    if (manifestUpdated) {
      const persisted = await uploadManifest(matchName, parsed);
      return attachThumbnailMap({
        ...persisted,
        match: persisted.match || sanitizedMatch,
      });
    }

    return attachThumbnailMap({
      ...parsed,
      match: parsed.match || sanitizedMatch,
    });
  } catch (error) {
    if (error.$metadata?.httpStatusCode === 404 || error.Code === 'NoSuchKey' || error.name === 'NoSuchKey') {
      const { files: existingEntries, thumbnails: existingThumbs } = await listObjectEntries(matchName);
      const seededEntries = existingEntries.map((entry) => {
        if (isHiddenResourceName(entry.filename)) {
          return {
            ...entry,
            status: 'hard_deleted',
            display: false,
          };
        }
        const baseName = entry.filename?.replace(/\.[^.]+$/, '').toLowerCase();
        const thumbKey = baseName ? existingThumbs.get(baseName) : null;
        return thumbKey ? { ...entry, thumbnailKey: thumbKey } : entry;
      });
      const defaultManifest = buildDefaultManifest(matchName, seededEntries);
      if (existingThumbs instanceof Map) {
        defaultManifest._thumbnailMap = existingThumbs;
      }
      await uploadManifest(matchName, defaultManifest);
      return defaultManifest;
    }

    throw error;
  }
};

export const uploadManifest = async (matchName, manifest) => {
  const sanitized = sanitizeMatchName(matchName);
  const thumbnailMap = manifest?._thumbnailMap instanceof Map ? manifest._thumbnailMap : null;
  if (manifest && typeof manifest === 'object' && manifest._thumbnailMap) {
    delete manifest._thumbnailMap;
  }
  const finalManifest = {
    ...manifest,
    match: sanitized,
    version: manifest?.version || 2,
    updatedAt: new Date().toISOString(),
    photos: Array.isArray(manifest.photos)
      ? manifest.photos.map(normalizePhotoEntry)
      : [],
  };

  const command = new PutObjectCommand({
    Bucket: MANIFEST_BUCKET,
    Key: manifestKeyFor(matchName),
    Body: JSON.stringify(finalManifest, null, 2),
    ContentType: 'application/json',
  });

  await s3Client.send(command);
  if (thumbnailMap) {
    finalManifest._thumbnailMap = thumbnailMap;
  }
  return finalManifest;
};

export const thumbnailKeyFor = (matchName, filename) => {
  const sanitized = sanitizeMatchName(matchName);
  const name = filename.replace(/\.[^.]+$/, '');
  const thumbDir = THUMBNAIL_PREFIX.replace(/^\/+|\/+$/g, '');
  return `${sanitized}/${thumbDir}/${name}.jpg`;
};

const streamToBuffer = async (body) => {
  if (!body) return Buffer.from([]);
  if (typeof body.transformToByteArray === 'function') {
    const bytes = await body.transformToByteArray();
    return Buffer.from(bytes);
  }

  const chunks = [];
  for await (const chunk of body) {
    chunks.push(Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
};

const activeThumbnailJobs = new Set();

export const generateThumbnailsForMatch = async (matchName, progressCallback) => {
  const sanitized = sanitizeMatchName(matchName);
  if (activeThumbnailJobs.has(sanitized)) {
    throw new Error('Une génération de vignettes est déjà en cours pour ce match.');
  }

  activeThumbnailJobs.add(sanitized);

  try {
    const manifest = await getManifest(matchName);
    const photos = Array.isArray(manifest.photos) ? manifest.photos : [];
    const existingThumbnailMap = manifest?._thumbnailMap instanceof Map
      ? manifest._thumbnailMap
      : null;

    let manifestModifiedDuringSync = false;

    photos.forEach((photo) => {
      if (!photo) return;
      if (photo.thumbnailKey) return;
      const filename = photo.filename || photo.key?.split('/').pop();
      if (!filename) return;
      const baseName = filename.replace(/\.[^.]+$/, '').toLowerCase();
      const existingThumb = existingThumbnailMap?.get(baseName);
      if (existingThumb) {
        photo.thumbnailKey = existingThumb;
        manifestModifiedDuringSync = true;
      }
    });

    const candidates = photos.filter((photo) => {
      if (!photo) return false;
      if (photo.status === 'hard_deleted') return false;
      if (photo.display === false) return false;
      if (photo.thumbnailKey) return false;
      const filename = photo.filename || photo.key?.split('/').pop();
      if (!filename) return false;
      return isSupportedImageKey(filename);
    });

    const total = candidates.length;
    let processed = 0;
    const errors = [];

    console.log(`Thumbnail generation for ${sanitized}: ${total} pending items`);

    if (typeof progressCallback === 'function') {
      progressCallback({ total, processed, status: total === 0 ? 'done' : 'start' });
    }

    if (total === 0) {
      if (manifestModifiedDuringSync) {
        await uploadManifest(matchName, manifest);
      }
      return { total, processed, errors };
    }

    const concurrency = Math.max(
      Number.parseInt(process.env.THUMBNAIL_CONCURRENCY || '6', 10) || 6,
      1
    );

    let pointer = 0;
    let manifestModified = manifestModifiedDuringSync;

    const processPhoto = async (photo) => {
      const key = photo.key || `${manifest.match}/${photo.filename}`;
      const filename = photo.filename || key.split('/').pop();
      const targetThumbnailKey = thumbnailKeyFor(matchName, filename);

      try {
        const originalResponse = await s3Client.send(
          new GetObjectCommand({
            Bucket: OBJECT_BUCKET,
            Key: key,
          })
        );

        const originalBuffer = await streamToBuffer(originalResponse.Body);

        const thumbnailBuffer = await sharp(originalBuffer)
          .rotate()
          .resize({ width: 640, height: 640, fit: 'inside', withoutEnlargement: true })
          .jpeg({ quality: 80, progressive: true })
          .toBuffer();

        await s3Client.send(
          new PutObjectCommand({
            Bucket: OBJECT_BUCKET,
            Key: targetThumbnailKey,
            Body: thumbnailBuffer,
            ContentType: 'image/jpeg',
            CacheControl: 'public, max-age=604800',
          })
        );

        photo.thumbnailKey = targetThumbnailKey;
        if (existingThumbnailMap instanceof Map) {
          existingThumbnailMap.set(filename.replace(/\.[^.]+$/, '').toLowerCase(), targetThumbnailKey);
        }
        manifestModified = true;
      } catch (error) {
        console.warn('Thumbnail generation failed for', key, error);
        errors.push({ key, message: error.message });

        const lowerMessage = (error?.message || '').toLowerCase();
        const shouldSuppress =
          error.name === 'UnsupportedError' ||
          error.name === 'InputError' ||
          lowerMessage.includes('unsupported image format') ||
          lowerMessage.includes('input buffer contains unsupported image format');

        if (shouldSuppress) {
          photo.display = false;
          photo.status = 'hard_deleted';
          manifestModified = true;
        }
      }

      processed += 1;
      if (typeof progressCallback === 'function') {
        progressCallback({
          total,
          processed,
          status: processed === total ? 'done' : 'progress',
        });
      }
    };

    const runWorker = async () => {
      while (true) {
        if (pointer >= candidates.length) {
          return;
        }
        const index = pointer;
        pointer += 1;
        const photo = candidates[index];
        if (!photo) continue; // eslint-disable-line no-continue
        await processPhoto(photo);
      }
    };

    const workerCount = Math.min(concurrency, candidates.length);
    const workers = Array.from({ length: workerCount }, runWorker);
    await Promise.all(workers);

    if (manifestModified) {
      await uploadManifest(matchName, manifest);
    }

    return { total, processed, errors };
  } finally {
    activeThumbnailJobs.delete(sanitizeMatchName(matchName));
  }
};

export const uploadPhoto = async (matchName, file) => {
  const sanitized = sanitizeMatchName(matchName);
  const key = `${sanitized}/${file.originalname}`;

  const originalCommand = new PutObjectCommand({
    Bucket: OBJECT_BUCKET,
    Key: key,
    Body: file.buffer,
    ContentType: file.mimetype,
  });

  await s3Client.send(originalCommand);

  let thumbnailKey = null;
  try {
    const thumbnailBuffer = await sharp(file.buffer)
      .rotate()
      .resize({ width: 640, height: 640, fit: 'inside', withoutEnlargement: true })
      .jpeg({ quality: 80, progressive: true })
      .toBuffer();

    thumbnailKey = thumbnailKeyFor(matchName, file.originalname);
    const thumbnailCommand = new PutObjectCommand({
      Bucket: OBJECT_BUCKET,
      Key: thumbnailKey,
      Body: thumbnailBuffer,
      ContentType: 'image/jpeg',
      CacheControl: 'public, max-age=604800',
    });

    await s3Client.send(thumbnailCommand);
  } catch (error) {
    console.warn('Failed generating thumbnail for', key, error);
  }

  return { key, filename: file.originalname, thumbnailKey };
};

export const getPhotoSignedUrl = async (matchName, filename, expiresIn = 3600) => {
  const sanitized = sanitizeMatchName(matchName);
  const key = `${sanitized}/${filename}`;

  const command = new GetObjectCommand({
    Bucket: OBJECT_BUCKET,
    Key: key,
  });

  const url = await getSignedUrl(s3Client, command, {
    expiresIn: parseInt(expiresIn, 10),
  });

  return { key, url };
};

export const listPhotos = async (matchName) => {
  const filenames = await listObjectKeys(matchName);
  return filenames;
};

export default {
  listMatches,
  getManifest,
  uploadManifest,
  uploadPhoto,
  getPhotoSignedUrl,
  listPhotos,
  sanitizeMatchName,
  buildDefaultManifest,
  SUPPORTED_IMAGE_EXTENSIONS,
  isSupportedImageKey,
  generateThumbnailsForMatch,
  thumbnailKeyFor,
};
