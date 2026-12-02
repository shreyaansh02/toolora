import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SERVER_ROOT = path.resolve(__dirname, '..', '..');

dotenv.config({ path: path.join(SERVER_ROOT, '.env') });

const STORAGE_DIR = path.join(SERVER_ROOT, 'storage');
const UPLOADS_DIR = path.join(STORAGE_DIR, 'uploads');
const OUTPUTS_DIR = path.join(STORAGE_DIR, 'outputs');

for (const dir of [STORAGE_DIR, UPLOADS_DIR, OUTPUTS_DIR]) {
  fs.mkdirSync(dir, { recursive: true });
}

export const config = {
  serverRoot: SERVER_ROOT,
  port: Number(process.env.PORT || 4000),
  corsOrigin: process.env.CORS_ORIGIN || 'http://localhost:5173',
  maxFileSizeMb: Number(process.env.MAX_FILE_SIZE_MB || 200),
  maxFileSizeBytes: Number(process.env.MAX_FILE_SIZE_MB || 200) * 1024 * 1024,
  maxFilesPerUpload: Number(process.env.MAX_FILES_PER_UPLOAD || 50),
  tempFileTtlMinutes: Number(process.env.TEMP_FILE_TTL_MINUTES || 60),
  tempFileTtlMs: Number(process.env.TEMP_FILE_TTL_MINUTES || 60) * 60 * 1000,
  cleanupIntervalMs: Number(process.env.CLEANUP_INTERVAL_SECONDS || 60) * 1000,
  databaseUrl: (process.env.DATABASE_URL || '').trim(),
  redisUrl: (process.env.REDIS_URL || '').trim(),
  pythonBin: (process.env.PYTHON_BIN || '').trim(),
  sofficeBin: (process.env.SOFFICE_BIN || '').trim(),
  paths: {
    storage: STORAGE_DIR,
    uploads: UPLOADS_DIR,
    outputs: OUTPUTS_DIR,
    pythonDir: path.join(SERVER_ROOT, 'python'),
    venvPythonWin: path.join(SERVER_ROOT, '.venv', 'Scripts', 'python.exe'),
    venvPythonUnix: path.join(SERVER_ROOT, '.venv', 'bin', 'python'),
    fallbackDbFile: path.join(STORAGE_DIR, 'metadata.json'),
  },
};
