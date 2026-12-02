import fs from 'node:fs';
import { Router } from 'express';
import { v4 as uuidv4 } from 'uuid';
import { z } from 'zod';
import { config } from '../config/env.js';
import { createJobRecord, getFileById, getFilesByIds } from '../db/repository.js';
import { enqueueJob } from '../queue/jobQueue.js';
import { hasJobHandler } from '../services/jobProcessor.js';
import { probeMediaFile } from '../services/ffmpegRunner.js';

const router = Router();

const mediaJobSchema = z.object({
  fileIds: z.array(z.string().min(1)).min(1, 'At least one uploaded file is required.'),
  options: z.record(z.any()).optional().default({}),
});

async function enqueueMediaOperation(operation, req, res, next) {
  try {
    const parsed = mediaJobSchema.parse(req.body);

    if (!hasJobHandler(operation)) {
      return res.status(400).json({
        error: { code: 'UNSUPPORTED_OPERATION', message: `Operation "${operation}" is not enabled.` },
      });
    }

    const found = await getFilesByIds(parsed.fileIds);
    if (found.length !== parsed.fileIds.length) {
      return res.status(404).json({
        error: { code: 'INPUT_FILE_MISSING', message: 'Uploaded file not found or already expired.' },
      });
    }

    const now = Date.now();
    const jobId = uuidv4();
    const record = await createJobRecord({
      id: jobId,
      operation,
      status: 'queued',
      progress: 0,
      stage: 'Queued',
      inputFileIds: parsed.fileIds,
      options: parsed.options,
      outputName: null,
      outputPath: null,
      outputMime: null,
      outputSizeBytes: null,
      outputSha256: null,
      summary: null,
      metadata: {},
      errorMessage: null,
      elapsedMs: null,
      createdAt: new Date(now).toISOString(),
      updatedAt: new Date(now).toISOString(),
      expiresAt: new Date(now + config.tempFileTtlMs).toISOString(),
    });

    await enqueueJob({
      jobId,
      operation,
      fileIds: parsed.fileIds,
      options: parsed.options,
    });

    return res.status(202).json({
      job: {
        id: record.id,
        operation: record.operation,
        status: record.status,
        progress: record.progress,
        stage: record.stage,
      },
    });
  } catch (err) {
    return next(err);
  }
}

// GET /api/media/:fileId/probe — duration, streams, resolution via FFprobe
router.get('/media/:fileId/probe', async (req, res, next) => {
  try {
    const record = await getFileById(req.params.fileId);
    if (!record || !fs.existsSync(record.filePath)) {
      return res.status(404).json({
        error: { code: 'FILE_NOT_FOUND', message: 'Uploaded file not found or already purged.' },
      });
    }
    const info = await probeMediaFile(record.filePath);
    return res.json({
      fileId: record.id,
      originalName: record.originalName,
      sizeBytes: record.sizeBytes,
      ...info,
    });
  } catch (err) {
    return res.status(422).json({
      error: { code: 'PROBE_FAILED', message: err.message || 'Could not inspect media file.' },
    });
  }
});

// Dedicated Audio & Video REST Endpoints
router.post('/video-to-audio', (req, res, next) => enqueueMediaOperation('video-to-audio', req, res, next));
router.post('/audio-to-video', (req, res, next) => enqueueMediaOperation('audio-to-video', req, res, next));
router.post('/audio/convert', (req, res, next) => enqueueMediaOperation('audio-converter', req, res, next));
router.post('/audio/compress', (req, res, next) => enqueueMediaOperation('audio-compressor', req, res, next));
router.post('/audio/cut', (req, res, next) => enqueueMediaOperation('audio-cutter', req, res, next));
router.post('/audio/merge', (req, res, next) => enqueueMediaOperation('audio-merger', req, res, next));
router.post('/video/compress', (req, res, next) => enqueueMediaOperation('mp4-compressor', req, res, next));
router.post('/video/to-gif', (req, res, next) => enqueueMediaOperation('gif-generator', req, res, next));
router.post('/video/merge', (req, res, next) => enqueueMediaOperation('video-merger', req, res, next));

export default router;
