import fs from 'node:fs';
import path from 'node:path';
import { config } from '../config/env.js';
import {
  deleteFileRecord,
  deleteJobRecord,
  listAllFiles,
  listExpiredFiles,
  listExpiredJobs,
} from '../db/repository.js';
import { safeUnlink } from '../middleware/upload.js';

let intervalHandle = null;
const cleanupStats = {
  purgedUploads: 0,
  purgedOutputs: 0,
  lastSweepAt: null,
};

export async function purgeFileById(fileId) {
  const removed = await deleteFileRecord(fileId);
  if (!removed) return null;
  if (safeUnlink(removed.filePath)) {
    cleanupStats.purgedUploads += 1;
  }
  return removed;
}

export async function purgeAllFiles() {
  const all = await listAllFiles();
  let deletedCount = 0;
  for (const record of all) {
    await deleteFileRecord(record.id);
    if (safeUnlink(record.filePath)) {
      cleanupStats.purgedUploads += 1;
    }
    deletedCount += 1;
  }
  return deletedCount;
}

export async function purgeJobById(jobId) {
  const removed = await deleteJobRecord(jobId);
  if (!removed) return null;
  if (removed.outputPath && safeUnlink(removed.outputPath)) {
    cleanupStats.purgedOutputs += 1;
  }
  return removed;
}

export async function sweepExpiredNow(referenceDate = new Date()) {
  let removedUploads = 0;
  let removedOutputs = 0;

  const expiredFiles = await listExpiredFiles(referenceDate);
  for (const file of expiredFiles) {
    await deleteFileRecord(file.id);
    if (safeUnlink(file.filePath)) {
      removedUploads += 1;
      cleanupStats.purgedUploads += 1;
    }
  }

  const expiredJobs = await listExpiredJobs(referenceDate);
  for (const job of expiredJobs) {
    await deleteJobRecord(job.id);
    if (job.outputPath && safeUnlink(job.outputPath)) {
      removedOutputs += 1;
      cleanupStats.purgedOutputs += 1;
    }
  }

  // Also clean orphan temp files older than TTL directly on disk
  const cutoffMs = referenceDate.getTime() - config.tempFileTtlMs;
  for (const dir of [config.paths.uploads, config.paths.outputs]) {
    if (!fs.existsSync(dir)) continue;
    for (const entry of fs.readdirSync(dir)) {
      const fullPath = path.join(dir, entry);
      try {
        const stat = fs.statSync(fullPath);
        if (stat.isFile() && stat.mtimeMs < cutoffMs) {
          if (safeUnlink(fullPath)) {
            if (dir === config.paths.uploads) {
              removedUploads += 1;
              cleanupStats.purgedUploads += 1;
            } else {
              removedOutputs += 1;
              cleanupStats.purgedOutputs += 1;
            }
          }
        }
      } catch {
        // ignore stat race
      }
    }
  }

  cleanupStats.lastSweepAt = new Date().toISOString();
  return { removedUploads, removedOutputs };
}

export function startCleanupScheduler() {
  if (intervalHandle) return;
  // Run initial sweep on startup, then periodically
  sweepExpiredNow().catch((err) => console.error('[cleanup] initial sweep error:', err.message));
  intervalHandle = setInterval(() => {
    sweepExpiredNow().catch((err) => console.error('[cleanup] sweep error:', err.message));
  }, config.cleanupIntervalMs);
  if (typeof intervalHandle.unref === 'function') {
    intervalHandle.unref();
  }
}

export function stopCleanupScheduler() {
  if (intervalHandle) {
    clearInterval(intervalHandle);
    intervalHandle = null;
  }
}

export function getCleanupStats() {
  const countDir = (dir) => {
    try {
      return fs.existsSync(dir) ? fs.readdirSync(dir).length : 0;
    } catch {
      return 0;
    }
  };
  return {
    ...cleanupStats,
    ttlMinutes: config.tempFileTtlMinutes,
    activeUploadDiskFiles: countDir(config.paths.uploads),
    activeOutputDiskFiles: countDir(config.paths.outputs),
  };
}
