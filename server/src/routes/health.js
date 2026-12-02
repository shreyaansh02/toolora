import { Router } from 'express';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import { promisify } from 'node:util';
import sharp from 'sharp';
import { config } from '../config/env.js';
import { getDatabaseStatus } from '../db/repository.js';
import { getQueueStatus } from '../queue/jobQueue.js';
import { getCleanupStats } from '../services/cleanupService.js';
import { getRegisteredOperations } from '../services/jobProcessor.js';

const execFileAsync = promisify(execFile);
const router = Router();

let cachedCapabilities = null;

function resolvePythonBin() {
  if (config.pythonBin) return config.pythonBin;
  if (fs.existsSync(config.paths.venvPythonWin)) return config.paths.venvPythonWin;
  if (fs.existsSync(config.paths.venvPythonUnix)) return config.paths.venvPythonUnix;
  return process.platform === 'win32' ? 'python' : 'python3';
}

async function probeCapabilities() {
  if (cachedCapabilities) return cachedCapabilities;

  const pythonBin = resolvePythonBin();
  let python = { available: false, bin: pythonBin, version: null, modules: {} };

  try {
    const { stdout } = await execFileAsync(
      pythonBin,
      [
        '-c',
        'import sys, json, importlib.util; mods = ["fitz","pypdf","PIL","docx","openpyxl","pdf2docx"]; print(json.dumps({"version": sys.version.split()[0], "modules": {m: bool(importlib.util.find_spec(m)) for m in mods}}))',
      ],
      { timeout: 5000 }
    );
    const parsed = JSON.parse(stdout.trim());
    python = { available: true, bin: pythonBin, ...parsed };
  } catch {
    python = { available: false, bin: pythonBin, version: null, modules: {} };
  }

  let libreOffice = { available: false, bin: null };
  const sofficeCandidates = [
    config.sofficeBin,
    'soffice',
    'C:\\Program Files\\LibreOffice\\program\\soffice.exe',
  ].filter(Boolean);

  for (const bin of sofficeCandidates) {
    try {
      await execFileAsync(bin, ['--version'], { timeout: 3000 });
      libreOffice = { available: true, bin };
      break;
    } catch {
      // try next candidate
    }
  }

  cachedCapabilities = {
    sharp: { available: true, version: sharp.versions?.sharp || 'installed' },
    python,
    libreOffice,
  };
  return cachedCapabilities;
}

export function resetCapabilitiesCache() {
  cachedCapabilities = null;
}

router.get('/', async (_req, res) => {
  const capabilities = await probeCapabilities();
  res.json({
    status: 'ok',
    service: 'toolora-backend',
    timestamp: new Date().toISOString(),
    limits: {
      maxFileSizeMb: config.maxFileSizeMb,
      maxFilesPerUpload: config.maxFilesPerUpload,
      tempFileTtlMinutes: config.tempFileTtlMinutes,
    },
    database: getDatabaseStatus(),
    queue: getQueueStatus(),
    cleanup: getCleanupStats(),
    capabilities,
    operations: getRegisteredOperations(),
  });
});

export default router;
