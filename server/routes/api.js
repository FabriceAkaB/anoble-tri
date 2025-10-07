import express from 'express';
import multer from 'multer';
import {
  listMatches,
  getManifest,
  uploadManifest,
  uploadPhoto,
  getPhotoSignedUrl,
  listPhotos,
  sanitizeMatchName,
  generateThumbnailsForMatch,
} from '../services/matchService.js';

const router = express.Router();
const upload = multer();

router.get('/matches', async (req, res) => {
  try {
    const matches = await listMatches();
    res.json({ matches });
  } catch (error) {
    console.error('Error listing matches:', error);
    res.status(500).json({ error: 'Failed to list matches', details: error.message });
  }
});

router.get('/match/:id/manifest', async (req, res) => {
  try {
    const manifest = await getManifest(req.params.id);
    res.json({ manifest });
  } catch (error) {
    console.error('Error getting manifest:', error);
    res.status(500).json({ error: 'Failed to get manifest', details: error.message });
  }
});

const saveManifest = async (req, res) => {
  try {
    const manifest = await uploadManifest(req.params.id, req.body);
    res.json({ manifest });
  } catch (error) {
    console.error('Error saving manifest:', error);
    res.status(500).json({ error: 'Failed to save manifest', details: error.message });
  }
};

router.post('/match/:id/manifest', saveManifest);
router.put('/match/:id/manifest', saveManifest);

router.get('/match/:id/photos', async (req, res) => {
  try {
    const filenames = await listPhotos(req.params.id);
    res.json({ files: filenames });
  } catch (error) {
    console.error('Error listing photos:', error);
    res.status(500).json({ error: 'Failed to list photos', details: error.message });
  }
});

router.post('/match/:id/photos', upload.single('file'), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'No file uploaded' });
    }

    const uploaded = await uploadPhoto(req.params.id, req.file);
    res.json({ success: true, photo: uploaded });
  } catch (error) {
    console.error('Error uploading photo:', error);
    res.status(500).json({ error: 'Failed to upload photo', details: error.message });
  }
});

router.get('/match/:id/photos/:filename', async (req, res) => {
  try {
    const { filename } = req.params;
    const decoded = decodeURIComponent(filename);
    const { url } = await getPhotoSignedUrl(req.params.id, decoded, req.query.expiresIn);
    res.json({ url });
  } catch (error) {
    console.error('Error generating signed photo URL:', error);
    res.status(500).json({ error: 'Failed to generate photo URL', details: error.message });
  }
});

router.get('/match/:id/thumbnails/stream', async (req, res) => {
  const matchId = req.params.id;

  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
  });
  res.flushHeaders?.();
  res.write(': connected\n\n');
  res.flush?.();

  let closed = false;
  req.on('close', () => {
    closed = true;
  });

  const send = (payload) => {
    if (closed) return;
    res.write(`data: ${JSON.stringify(payload)}\n\n`);
    res.flush?.();
  };

  try {
    const result = await generateThumbnailsForMatch(matchId, ({ total, processed, status }) => {
      send({ status: status || 'progress', total, processed });
    });
    send({ status: 'done', total: result.total, processed: result.processed });
  } catch (error) {
    console.error('Error generating thumbnails:', error);
    send({ status: 'error', message: error.message || 'Erreur génération vignettes' });
  } finally {
    res.end();
  }
});

export default router;
