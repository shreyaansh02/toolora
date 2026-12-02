import fs from 'node:fs';
import path from 'node:path';
import { Router } from 'express';
import { config } from '../config/env.js';
import {
  createFileRecord,
  getFileById,
  listActiveFiles,
} from '../db/repository.js';
import {
  safeUnlink,
  uploadMiddleware,
  validateUploadedFile,
} from '../middleware/upload.js';
import { purgeAllFiles, purgeFileById } from '../services/cleanupService.js';

const router = Router();

function serializeFile(record) {
  return {
    id: record.id,
    originalName: record.originalName,
    declaredMime: record.declaredMime,
    detectedMime: record.detectedMime,
    ext: record.ext,
    sizeBytes: record.sizeBytes,
    sha256: record.sha256,
    createdAt: record.createdAt,
    expiresAt: record.expiresAt,
    downloadUrl: `/api/files/${record.id}/download`,
    previewUrl: record.detectedMime?.startsWith('image/')
      ? `/api/files/${record.id}/download?inline=1`
      : null,
  };
}

// POST /api/files/upload (supports 1 or many files under "files" field)
router.post('/upload', uploadMiddleware.array('files', config.maxFilesPerUpload), async (req, res, next) => {
  const uploaded = req.files || [];
  if (uploaded.length === 0) {
    return res.status(400).json({
      error: {
        code: 'NO_FILES',
        message: 'No files were attached under the "files" form field.',
      },
    });
  }

  const acceptedRecords = [];
  try {
    for (const multerFile of uploaded) {
      const validated = await validateUploadedFile(multerFile);
      const now = Date.now();
      const record = await createFileRecord({
        ...validated,
        createdAt: new Date(now).toISOString(),
        expiresAt: new Date(now + config.tempFileTtlMs).toISOString(),
      });
      acceptedRecords.push(record);
    }

    return res.status(201).json({
      count: acceptedRecords.length,
      files: acceptedRecords.map(serializeFile),
    });
  } catch (err) {
    // Atomic rollback: unlink every uploaded file in this batch and delete any created records
    for (const f of uploaded) {
      safeUnlink(f.path);
    }
    for (const rec of acceptedRecords) {
      await purgeFileById(rec.id);
    }
    return next(err);
  }
});

// GET /api/files — list all active uploaded files
router.get('/', async (_req, res, next) => {
  try {
    const files = await listActiveFiles();
    const valid = files.filter((f) => fs.existsSync(f.filePath));
    res.json({
      count: valid.length,
      files: valid.map(serializeFile),
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/files/:id — inspect metadata for a single file
router.get('/:id', async (req, res, next) => {
  try {
    const record = await getFileById(req.params.id);
    if (!record || !fs.existsSync(record.filePath)) {
      return res.status(404).json({
        error: { code: 'FILE_NOT_FOUND', message: 'Uploaded file not found or already purged.' },
      });
    }
    return res.json({ file: serializeFile(record) });
  } catch (err) {
    return next(err);
  }
});

// GET /api/files/:id/download — stream real file from disk
router.get('/:id/download', async (req, res, next) => {
  try {
    const record = await getFileById(req.params.id);
    if (!record || !fs.existsSync(record.filePath)) {
      return res.status(404).json({
        error: { code: 'FILE_NOT_FOUND', message: 'File not found or already purged.' },
      });
    }

    // Defense-in-depth path containment check
    const resolved = path.resolve(record.filePath);
    if (!resolved.startsWith(path.resolve(config.paths.uploads))) {
      return res.status(403).json({
        error: { code: 'FORBIDDEN_PATH', message: 'Invalid storage path.' },
      });
    }

    const inline = req.query.inline === '1' || req.query.inline === 'true';
    res.setHeader('Content-Type', record.detectedMime || 'application/octet-stream');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-File-SHA256', record.sha256);
    res.setHeader(
      'Content-Disposition',
      `${inline ? 'inline' : 'attachment'}; filename="${encodeURIComponent(record.originalName)}"`
    );
    return fs.createReadStream(resolved).pipe(res);
  } catch (err) {
    return next(err);
  }
});

// DELETE /api/files/:id — immediate disk + DB purge
router.delete('/:id', async (req, res, next) => {
  try {
    const removed = await purgeFileById(req.params.id);
    if (!removed) {
      return res.status(404).json({
        error: { code: 'FILE_NOT_FOUND', message: 'File not found or already deleted.' },
      });
    }
    return res.json({
      deleted: true,
      id: removed.id,
      originalName: removed.originalName,
    });
  } catch (err) {
    return next(err);
  }
});

// DELETE /api/files — purge all active temporary uploads
router.delete('/', async (_req, res, next) => {
  try {
    const deletedCount = await purgeAllFiles();
    return res.json({ deleted: true, deletedCount });
  } catch (err) {
    return next(err);
  }
});

export default router;
