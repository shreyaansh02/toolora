import fs from 'node:fs';
import path from 'node:path';
import archiver from 'archiver';
import { config } from '../config/env.js';
import { getFilesByIds, updateJobRecord } from '../db/repository.js';
import { computeFileSha256 } from '../middleware/upload.js';

const handlers = new Map();

export function registerJobHandler(operation, handlerFn) {
  handlers.set(operation, handlerFn);
}

export function getRegisteredOperations() {
  return Array.from(handlers.keys());
}

export function hasJobHandler(operation) {
  return handlers.has(operation);
}

// Built-in Phase 2 real handler: bundle-zip (packages staged uploaded files into a real downloadable ZIP)
registerJobHandler('bundle-zip', async ({ jobId, inputFiles, options, reportProgress }) => {
  if (!inputFiles.length) {
    throw new Error('At least one uploaded file is required to create a ZIP archive.');
  }

  const rawArchiveName = (options?.archiveName || 'toolora-bundle').replace(/[^a-zA-Z0-9._-]+/g, '-');
  const outputName = rawArchiveName.endsWith('.zip') ? rawArchiveName : `${rawArchiveName}.zip`;
  const outputPath = path.join(config.paths.outputs, `${jobId}-${outputName}`);

  await reportProgress(25, 'Creating ZIP stream');

  await new Promise((resolve, reject) => {
    const outStream = fs.createWriteStream(outputPath);
    const archive = archiver('zip', { zlib: { level: 6 } });

    outStream.on('close', resolve);
    outStream.on('error', reject);
    archive.on('error', reject);
    archive.pipe(outStream);

    const usedNames = new Map();
    for (const f of inputFiles) {
      let entryName = f.originalName;
      const count = usedNames.get(entryName) || 0;
      if (count > 0) {
        const ext = path.extname(entryName);
        const base = path.basename(entryName, ext);
        entryName = `${base}-${count + 1}${ext}`;
      }
      usedNames.set(f.originalName, count + 1);
      archive.file(f.filePath, { name: entryName });
    }

    archive.finalize();
  });

  await reportProgress(90, 'Finalizing archive checksum');

  return {
    outputName,
    outputPath,
    outputMime: 'application/zip',
    summary: `Archived ${inputFiles.length} file${inputFiles.length > 1 ? 's' : ''} into ${outputName}.`,
    metadata: {
      fileCount: inputFiles.length,
      includedFiles: inputFiles.map((f) => f.originalName),
    },
  };
});

export async function processQueuedJob({ jobId, operation, fileIds, options }) {
  const startedAt = Date.now();

  const reportProgress = async (progress, stage) => {
    const clamped = Math.max(0, Math.min(99, Math.round(progress)));
    await updateJobRecord(jobId, {
      status: 'processing',
      progress: clamped,
      stage: stage || 'Processing',
    });
  };

  try {
    const handler = handlers.get(operation);
    if (!handler) {
      throw new Error(`Unsupported or unimplemented backend operation: "${operation}".`);
    }

    await reportProgress(10, 'Loading staged files');
    const inputFiles = await getFilesByIds(fileIds || []);

    if ((fileIds || []).length > 0 && inputFiles.length !== fileIds.length) {
      throw new Error('One or more staged input files were expired or deleted.');
    }

    for (const f of inputFiles) {
      if (!fs.existsSync(f.filePath)) {
        throw new Error(`Input file "${f.originalName}" is missing from temporary storage.`);
      }
    }

    const result = await handler({
      jobId,
      operation,
      inputFiles,
      options: options || {},
      reportProgress,
    });

    if (!result?.outputPath || !fs.existsSync(result.outputPath)) {
      throw new Error('Processing finished without producing a valid output file.');
    }

    const stat = fs.statSync(result.outputPath);
    const outputSha256 = await computeFileSha256(result.outputPath);
    const elapsedMs = Math.max(1, Date.now() - startedAt);

    await updateJobRecord(jobId, {
      status: 'completed',
      progress: 100,
      stage: 'Completed',
      outputName: result.outputName,
      outputPath: result.outputPath,
      outputMime: result.outputMime || 'application/octet-stream',
      outputSizeBytes: stat.size,
      outputSha256,
      summary: result.summary || 'Processing completed successfully.',
      metadata: result.metadata || {},
      elapsedMs,
      errorMessage: null,
    });
  } catch (err) {
    const elapsedMs = Math.max(1, Date.now() - startedAt);
    await updateJobRecord(jobId, {
      status: 'failed',
      stage: 'Failed',
      errorMessage: err?.message || 'Processing failed unexpectedly.',
      elapsedMs,
    });
  }
}
