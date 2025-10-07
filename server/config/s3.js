import { S3Client } from '@aws-sdk/client-s3';
import dotenv from 'dotenv';

dotenv.config();

export const s3Client = new S3Client({
  region: process.env.WASABI_REGION || 'ca-central-1',
  endpoint: process.env.WASABI_ENDPOINT,
  credentials: {
    accessKeyId: process.env.WASABI_ACCESS_KEY_ID,
    secretAccessKey: process.env.WASABI_SECRET_ACCESS_KEY,
  },
  forcePathStyle: true,
});

export const OBJECT_BUCKET =
  process.env.WASABI_BUCKET_NAME || process.env.WASABI_BUCKET || 'anoble-packs';
export const MANIFEST_BUCKET =
  process.env.WASABI_MANIFEST_BUCKET || OBJECT_BUCKET || 'anoble-packs';
export const MANIFEST_PREFIX = process.env.WASABI_MANIFEST_PREFIX || 'manifests';
export const THUMBNAIL_PREFIX = process.env.WASABI_THUMB_PREFIX || '_thumbs';
