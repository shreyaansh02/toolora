// REST API client connecting Toolora frontend to Express backend (/api/*)

const API_BASE = (import.meta.env.VITE_API_URL || '/api').replace(/\/+$/, '');

async function parseJsonResponse(res) {
  let body = null;
  try {
    body = await res.json();
  } catch {
    body = null;
  }
  if (!res.ok) {
    const message =
      body?.error?.message || body?.message || `Server responded with HTTP ${res.status}`;
    const err = new Error(message);
    err.status = res.status;
    err.code = body?.error?.code || 'HTTP_ERROR';
    throw err;
  }
  return body;
}

export async function fetchBackendHealth() {
  const res = await fetch(`${API_BASE}/health`);
  return parseJsonResponse(res);
}

/**
 * Uploads one or more File objects to POST /api/files/upload with real byte progress (0..100).
 */
export function uploadFilesToBackend(fileList, onProgress) {
  return new Promise((resolve, reject) => {
    const files = Array.from(fileList || []);
    if (files.length === 0) {
      resolve({ count: 0, files: [] });
      return;
    }

    const formData = new FormData();
    for (const file of files) {
      formData.append('files', file, file.name);
    }

    const xhr = new XMLHttpRequest();
    xhr.open('POST', `${API_BASE}/files/upload`);

    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable && typeof onProgress === 'function') {
        onProgress(Math.round((e.loaded / e.total) * 100));
      }
    };

    xhr.onload = () => {
      let body = null;
      try {
        body = JSON.parse(xhr.responseText);
      } catch {
        body = null;
      }

      if (xhr.status >= 200 && xhr.status < 300) {
        if (typeof onProgress === 'function') onProgress(100);
        resolve(body);
      } else {
        const msg = body?.error?.message || `Upload failed (HTTP ${xhr.status})`;
        const err = new Error(msg);
        err.status = xhr.status;
        err.code = body?.error?.code || 'UPLOAD_FAILED';
        reject(err);
      }
    };

    xhr.onerror = () => {
      const err = new Error('Cannot reach Toolora backend API server (is port 4000 running?).');
      err.code = 'NETWORK_ERROR';
      reject(err);
    };

    xhr.send(formData);
  });
}

export async function listBackendFiles() {
  const res = await fetch(`${API_BASE}/files`);
  return parseJsonResponse(res);
}

export async function deleteBackendFile(fileId) {
  const res = await fetch(`${API_BASE}/files/${encodeURIComponent(fileId)}`, {
    method: 'DELETE',
  });
  return parseJsonResponse(res);
}

export async function purgeAllBackendFiles() {
  const res = await fetch(`${API_BASE}/files`, { method: 'DELETE' });
  return parseJsonResponse(res);
}

export function getBackendFileDownloadUrl(fileId, { inline = false } = {}) {
  return `${API_BASE}/files/${encodeURIComponent(fileId)}/download${inline ? '?inline=1' : ''}`;
}

export async function createBackendJob({ operation, fileIds = [], options = {} }) {
  const res = await fetch(`${API_BASE}/jobs`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ operation, fileIds, options }),
  });
  return parseJsonResponse(res);
}

export async function getBackendJob(jobId) {
  const res = await fetch(`${API_BASE}/jobs/${encodeURIComponent(jobId)}`);
  return parseJsonResponse(res);
}

export async function deleteBackendJob(jobId) {
  const res = await fetch(`${API_BASE}/jobs/${encodeURIComponent(jobId)}`, {
    method: 'DELETE',
  });
  return parseJsonResponse(res);
}

export function getBackendJobDownloadUrl(jobId, { inline = false } = {}) {
  return `${API_BASE}/jobs/${encodeURIComponent(jobId)}/download${inline ? '?inline=1' : ''}`;
}

export async function fetchPdfPreview(fileId) {
  const res = await fetch(`${API_BASE}/pdf/${encodeURIComponent(fileId)}/preview`);
  return parseJsonResponse(res);
}

export async function fetchImageInspect(fileId) {
  const res = await fetch(`${API_BASE}/image/${encodeURIComponent(fileId)}/inspect`);
  return parseJsonResponse(res);
}

export async function probeBackendMedia(fileId) {
  const res = await fetch(`${API_BASE}/media/${encodeURIComponent(fileId)}/probe`);
  return parseJsonResponse(res);
}

export async function createMediaJob(endpoint, { fileIds = [], options = {} }) {
  const res = await fetch(`${API_BASE}${endpoint}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ fileIds, options }),
  });
  return parseJsonResponse(res);
}

/**
 * Polls GET /api/jobs/:id until completed or failed, invoking onProgress(job) on every update.
 */
export async function waitForBackendJob(jobId, onProgress, { intervalMs = 250, timeoutMs = 180000 } = {}) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const { job } = await getBackendJob(jobId);
    if (typeof onProgress === 'function') onProgress(job);
    if (job.status === 'completed') return job;
    if (job.status === 'failed') {
      const err = new Error(job.errorMessage || 'Backend processing job failed.');
      err.job = job;
      throw err;
    }
    await new Promise((r) => setTimeout(r, intervalMs));
  }
  throw new Error('Processing job timed out waiting for backend completion.');
}
