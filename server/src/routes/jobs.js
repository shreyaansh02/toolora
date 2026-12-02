import fs from 'node:fs';
import path from 'node:path';
import { Router } from 'express';
import { v4 as uuidv4 } from 'uuid';
import { z } from 'zod';
import { config } from '../config/env.js';
import { createJobRecord, getFilesByIds, getJobById } from '../db/repository.js';
import { enqueueJob } from '../queue/jobQueue.js';
import { hasJobHandler } from '../services/jobProcessor.js';
import { purgeJobById } from '../services/cleanupService.js';

const router = Router();

const createJobSchema = z.object({
  operation: z.string().min(1).max(80),
  fileIds: z.array(z.string().min(1)).default([]),
  options: z.record(z.any()).optional().default({}),
});

function serializeJob(job) {
  return {
    id: job.id,
    operation: job.operation,
    status: job.status,
    progress: job.progress,
    stage: job.stage,
    inputFileIds: job.inputFileIds,
    summary: job.summary,
    metadata: job.metadata || {},
    errorMessage: job.errorMessage,
    elapsedMs: job.elapsedMs,
    createdAt: job.createdAt,
    updatedAt: job.updatedAt,
    expiresAt: job.expiresAt,
    output: job.outputPath
      ? {
          filename: job.outputName,
          mimeType: job.outputMime,
          sizeBytes: job.outputSizeBytes,
          sha256: job.outputSha256,
          downloadUrl: `/api/jobs/${job.id}/download`,
        }
      : null,
  };
}

// POST /api/jobs — enqueue a real processing job
router.post('/', async (req, res, next) => {
  try {
    const parsed = createJobSchema.parse(req.body);

    if (!hasJobHandler(parsed.operation)) {
      return res.status(400).json({
        error: {
          code: 'UNSUPPORTED_OPERATION',
          message: `Operation "${parsed.operation}" is not registered on the backend.`,
        },
      });
    }

    if (parsed.fileIds.length > 0) {
      const found = await getFilesByIds(parsed.fileIds);
      if (found.length !== parsed.fileIds.length) {
        return res.status(404).json({
          error: {
            code: 'INPUT_FILE_MISSING',
            message: 'One or more referenced uploaded files do not exist or were already purged.',
          },
        });
      }
    }

    const now = Date.now();
    const jobId = uuidv4();
    const record = await createJobRecord({
      id: jobId,
      operation: parsed.operation,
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
      operation: parsed.operation,
      fileIds: parsed.fileIds,
      options: parsed.options,
    });

    return res.status(202).json({ job: serializeJob(record) });
  } catch (err) {
    return next(err);
  }
});

// GET /api/jobs/:id — poll job status & progress
router.get('/:id', async (req, res, next) => {
  try {
    const job = await getJobById(req.params.id);
    if (!job) {
      return res.status(404).json({
        error: { code: 'JOB_NOT_FOUND', message: 'Processing job not found or expired.' },
      });
    }
    return res.json({ job: serializeJob(job) });
  } catch (err) {
    return next(err);
  }
});

// GET /api/jobs/:id/download — download real generated output
router.get('/:id/download', async (req, res, next) => {
  try {
    const job = await getJobById(req.params.id);
    if (!job || job.status !== 'completed' || !job.outputPath || !fs.existsSync(job.outputPath)) {
      return res.status(404).json({
        error: { code: 'OUTPUT_NOT_READY', message: 'Job output file not found or already purged.' },
      });
    }

    const resolved = path.resolve(job.outputPath);
    if (!resolved.startsWith(path.resolve(config.paths.outputs))) {
      return res.status(403).json({
        error: { code: 'FORBIDDEN_PATH', message: 'Invalid output storage path.' },
      });
    }

    const inline = req.query.inline === '1' || req.query.inline === 'true';
    res.setHeader('Content-Type', job.outputMime || 'application/octet-stream');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (job.outputSha256) res.setHeader('X-File-SHA256', job.outputSha256);
    res.setHeader(
      'Content-Disposition',
      `${inline ? 'inline' : 'attachment'}; filename="${encodeURIComponent(job.outputName || 'output')}"`
    );
    return fs.createReadStream(resolved).pipe(res);
  } catch (err) {
    return next(err);
  }
});

// DELETE /api/jobs/:id — delete job output immediately
router.delete('/:id', async (req, res, next) => {
  try {
    const removed = await purgeJobById(req.params.id);
    if (!removed) {
      return res.status(404).json({
        error: { code: 'JOB_NOT_FOUND', message: 'Job not found or already deleted.' },
      });
    }
    return res.json({ deleted: true, id: removed.id });
  } catch (err) {
    return next(err);
  }
});

export default router;
