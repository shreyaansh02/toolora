import fs from 'node:fs';
import { Router } from 'express';
import { getFileById } from '../db/repository.js';
import { runPythonOperation } from '../services/pythonRunner.js';

const router = Router();

// Simple in-memory cache: thumbnails for an immutable uploaded file never change
const previewCache = new Map();
const MAX_CACHE_ENTRIES = 50;

// GET /api/pdf/:fileId/preview — page count, dimensions, rotation, and thumbnails
router.get('/:fileId/preview', async (req, res, next) => {
  try {
    const record = await getFileById(req.params.fileId);
    if (!record || !fs.existsSync(record.filePath)) {
      return res.status(404).json({
        error: { code: 'FILE_NOT_FOUND', message: 'Uploaded PDF not found or already purged.' },
      });
    }
    if (record.detectedMime !== 'application/pdf') {
      return res.status(400).json({
        error: { code: 'NOT_A_PDF', message: `"${record.originalName}" is not a PDF file.` },
      });
    }

    if (previewCache.has(record.id)) {
      return res.json(previewCache.get(record.id));
    }

    const result = await runPythonOperation({
      operation: 'pdf-preview',
      jobId: `preview-${record.id}`,
      inputs: [{ path: record.filePath, name: record.originalName, role: 'pdf' }],
      options: { maxPages: 300, thumbWidth: 180 },
      timeoutMs: 120 * 1000,
    });

    const payload = { fileId: record.id, ...result };
    previewCache.set(record.id, payload);
    if (previewCache.size > MAX_CACHE_ENTRIES) {
      previewCache.delete(previewCache.keys().next().value);
    }
    return res.json(payload);
  } catch (err) {
    return next(err);
  }
});

export function evictPreview(fileId) {
  previewCache.delete(fileId);
}

export default router;
