import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { config } from '../config/env.js';

const { Pool } = pg;
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

let pool = null;
let driver = 'local-fallback';
let driverError = null;

// Atomic local JSON persistence used only when PostgreSQL DATABASE_URL is unavailable
let localStore = {
  files: new Map(),
  jobs: new Map(),
};

function loadLocalStore() {
  try {
    if (fs.existsSync(config.paths.fallbackDbFile)) {
      const raw = JSON.parse(fs.readFileSync(config.paths.fallbackDbFile, 'utf8'));
      localStore.files = new Map((raw.files || []).map((f) => [f.id, f]));
      localStore.jobs = new Map((raw.jobs || []).map((j) => [j.id, j]));
    }
  } catch {
    localStore = { files: new Map(), jobs: new Map() };
  }
}

function saveLocalStore() {
  const payload = {
    files: Array.from(localStore.files.values()),
    jobs: Array.from(localStore.jobs.values()),
  };
  const json = JSON.stringify(payload, null, 2);
  const tmpFile = `${config.paths.fallbackDbFile}.${process.pid}.tmp`;
  try {
    fs.writeFileSync(tmpFile, json, 'utf8');
    fs.renameSync(tmpFile, config.paths.fallbackDbFile);
  } catch (err) {
    // Windows Defender or concurrent file handles can transiently block atomic rename (EPERM/EBUSY)
    try {
      if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
    } catch {
      // ignore cleanup error
    }
    if (err?.code === 'EPERM' || err?.code === 'EBUSY') {
      fs.writeFileSync(config.paths.fallbackDbFile, json, 'utf8');
    } else {
      throw err;
    }
  }
}

function mapPgFile(row) {
  if (!row) return null;
  return {
    id: row.id,
    originalName: row.original_name,
    storedName: row.stored_name,
    filePath: row.file_path,
    declaredMime: row.declared_mime,
    detectedMime: row.detected_mime,
    ext: row.ext,
    sizeBytes: Number(row.size_bytes),
    sha256: row.sha256,
    createdAt: new Date(row.created_at).toISOString(),
    expiresAt: new Date(row.expires_at).toISOString(),
  };
}

function mapPgJob(row) {
  if (!row) return null;
  return {
    id: row.id,
    operation: row.operation,
    status: row.status,
    progress: Number(row.progress),
    stage: row.stage,
    inputFileIds: row.input_file_ids || [],
    options: row.options || {},
    outputName: row.output_name,
    outputPath: row.output_path,
    outputMime: row.output_mime,
    outputSizeBytes: row.output_size_bytes != null ? Number(row.output_size_bytes) : null,
    outputSha256: row.output_sha256,
    summary: row.summary,
    metadata: row.metadata || {},
    errorMessage: row.error_message,
    elapsedMs: row.elapsed_ms != null ? Number(row.elapsed_ms) : null,
    createdAt: new Date(row.created_at).toISOString(),
    updatedAt: new Date(row.updated_at).toISOString(),
    expiresAt: new Date(row.expires_at).toISOString(),
  };
}

export async function initDatabase() {
  if (config.databaseUrl) {
    try {
      const candidatePool = new Pool({
        connectionString: config.databaseUrl,
        connectionTimeoutMillis: 4000,
      });
      await candidatePool.query('SELECT 1');
      const schemaSql = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');
      await candidatePool.query(schemaSql);
      pool = candidatePool;
      driver = 'postgresql';
      driverError = null;
      return getDatabaseStatus();
    } catch (err) {
      driverError = err.message;
      console.warn(`[db] PostgreSQL unavailable (${err.message}); falling back to local metadata store.`);
    }
  }

  driver = 'local-fallback';
  loadLocalStore();
  return getDatabaseStatus();
}

export async function closeDatabase() {
  if (pool) {
    await pool.end();
    pool = null;
  }
}

export function getDatabaseStatus() {
  return {
    driver,
    connected: driver === 'postgresql',
    fallbackActive: driver !== 'postgresql',
    error: driverError,
  };
}

// --- Uploaded Files CRUD ---

export async function createFileRecord(record) {
  if (pool) {
    const res = await pool.query(
      `INSERT INTO uploaded_files
        (id, original_name, stored_name, file_path, declared_mime, detected_mime, ext, size_bytes, sha256, created_at, expires_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
       RETURNING *`,
      [
        record.id,
        record.originalName,
        record.storedName,
        record.filePath,
        record.declaredMime,
        record.detectedMime,
        record.ext,
        record.sizeBytes,
        record.sha256,
        record.createdAt,
        record.expiresAt,
      ]
    );
    return mapPgFile(res.rows[0]);
  }

  localStore.files.set(record.id, record);
  saveLocalStore();
  return record;
}

export async function getFileById(id) {
  if (pool) {
    const res = await pool.query('SELECT * FROM uploaded_files WHERE id = $1', [id]);
    return mapPgFile(res.rows[0]);
  }
  return localStore.files.get(id) || null;
}

export async function getFilesByIds(ids = []) {
  if (!ids.length) return [];
  if (pool) {
    const res = await pool.query('SELECT * FROM uploaded_files WHERE id = ANY($1::uuid[])', [ids]);
    const byId = new Map(res.rows.map((r) => [r.id, mapPgFile(r)]));
    return ids.map((id) => byId.get(id)).filter(Boolean);
  }
  return ids.map((id) => localStore.files.get(id)).filter(Boolean);
}

export async function listActiveFiles() {
  const nowIso = new Date().toISOString();
  if (pool) {
    const res = await pool.query(
      'SELECT * FROM uploaded_files WHERE expires_at > NOW() ORDER BY created_at DESC'
    );
    return res.rows.map(mapPgFile);
  }
  return Array.from(localStore.files.values())
    .filter((f) => f.expiresAt > nowIso)
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
}

export async function listExpiredFiles(referenceDate = new Date()) {
  const refIso = referenceDate.toISOString();
  if (pool) {
    const res = await pool.query('SELECT * FROM uploaded_files WHERE expires_at <= $1', [refIso]);
    return res.rows.map(mapPgFile);
  }
  return Array.from(localStore.files.values()).filter((f) => f.expiresAt <= refIso);
}

export async function listAllFiles() {
  if (pool) {
    const res = await pool.query('SELECT * FROM uploaded_files');
    return res.rows.map(mapPgFile);
  }
  return Array.from(localStore.files.values());
}

export async function deleteFileRecord(id) {
  if (pool) {
    const res = await pool.query('DELETE FROM uploaded_files WHERE id = $1 RETURNING *', [id]);
    return mapPgFile(res.rows[0]);
  }
  const existing = localStore.files.get(id) || null;
  if (existing) {
    localStore.files.delete(id);
    saveLocalStore();
  }
  return existing;
}

// --- Jobs CRUD ---

export async function createJobRecord(job) {
  if (pool) {
    const res = await pool.query(
      `INSERT INTO jobs
        (id, operation, status, progress, stage, input_file_ids, options, created_at, updated_at, expires_at)
       VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7::jsonb,$8,$9,$10)
       RETURNING *`,
      [
        job.id,
        job.operation,
        job.status,
        job.progress,
        job.stage,
        JSON.stringify(job.inputFileIds || []),
        JSON.stringify(job.options || {}),
        job.createdAt,
        job.updatedAt,
        job.expiresAt,
      ]
    );
    return mapPgJob(res.rows[0]);
  }
  localStore.jobs.set(job.id, job);
  saveLocalStore();
  return job;
}

export async function getJobById(id) {
  if (pool) {
    const res = await pool.query('SELECT * FROM jobs WHERE id = $1', [id]);
    return mapPgJob(res.rows[0]);
  }
  return localStore.jobs.get(id) || null;
}

export async function updateJobRecord(id, patch) {
  const updatedAt = new Date().toISOString();
  if (pool) {
    const existing = await getJobById(id);
    if (!existing) return null;
    const merged = { ...existing, ...patch, updatedAt };
    const res = await pool.query(
      `UPDATE jobs SET
        status = $2,
        progress = $3,
        stage = $4,
        output_name = $5,
        output_path = $6,
        output_mime = $7,
        output_size_bytes = $8,
        output_sha256 = $9,
        summary = $10,
        metadata = $11::jsonb,
        error_message = $12,
        elapsed_ms = $13,
        updated_at = $14
       WHERE id = $1
       RETURNING *`,
      [
        id,
        merged.status,
        merged.progress,
        merged.stage,
        merged.outputName ?? null,
        merged.outputPath ?? null,
        merged.outputMime ?? null,
        merged.outputSizeBytes ?? null,
        merged.outputSha256 ?? null,
        merged.summary ?? null,
        JSON.stringify(merged.metadata || {}),
        merged.errorMessage ?? null,
        merged.elapsedMs ?? null,
        updatedAt,
      ]
    );
    return mapPgJob(res.rows[0]);
  }

  const existing = localStore.jobs.get(id);
  if (!existing) return null;
  const updated = { ...existing, ...patch, updatedAt };
  localStore.jobs.set(id, updated);
  saveLocalStore();
  return updated;
}

export async function listExpiredJobs(referenceDate = new Date()) {
  const refIso = referenceDate.toISOString();
  if (pool) {
    const res = await pool.query('SELECT * FROM jobs WHERE expires_at <= $1', [refIso]);
    return res.rows.map(mapPgJob);
  }
  return Array.from(localStore.jobs.values()).filter((j) => j.expiresAt <= refIso);
}

export async function deleteJobRecord(id) {
  if (pool) {
    const res = await pool.query('DELETE FROM jobs WHERE id = $1 RETURNING *', [id]);
    return mapPgJob(res.rows[0]);
  }
  const existing = localStore.jobs.get(id) || null;
  if (existing) {
    localStore.jobs.delete(id);
    saveLocalStore();
  }
  return existing;
}
