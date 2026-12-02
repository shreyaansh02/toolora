import fs from 'node:fs';
import { Router } from 'express';
import { getFileById } from '../db/repository.js';
import { inspectImageFile } from '../services/imageService.js';

const router = Router();

// GET /api/image/:fileId/inspect — dimensions, format, color space, EXIF/ICC/XMP flags
router.get('/:fileId/inspect', async (req, res, next) => {
  try {
    const record = await getFileById(req.params.fileId);
    if (!record || !fs.existsSync(record.filePath)) {
      return res.status(404).json({
        error: { code: 'FILE_NOT_FOUND', message: 'Uploaded image not found or already purged.' },
      });
    }
    if (!record.detectedMime?.startsWith('image/')) {
      return res.status(400).json({
        error: { code: 'NOT_AN_IMAGE', message: `"${record.originalName}" is not an image file.` },
      });
    }

    const info = await inspectImageFile(record.filePath);
    return res.json({
      fileId: record.id,
      originalName: record.originalName,
      sizeBytes: record.sizeBytes,
      ...info,
    });
  } catch (err) {
    return next(err);
  }
});

export default router;
