/**
 * Phase 2 Automated Integration Test Suite
 * Tests real file uploads, multi-uploads, magic-byte validation, corrupted & unsupported
 * file rejection, download SHA-256 verification, background job processing (bundle-zip),
 * manual deletion, and automatic TTL temporary-file cleanup.
 */
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import sharp from 'sharp';
import { config } from '../src/config/env.js';
import { createApp } from '../src/app.js';
import { closeDatabase, getFileById, createFileRecord } from '../src/db/repository.js';
import { closeJobQueue } from '../src/queue/jobQueue.js';
import { sweepExpiredNow } from '../src/services/cleanupService.js';

function sha256Buffer(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function makeMinimalValidPdf(text = 'Toolora Phase 2 Test') {
  return Buffer.from(
    `%PDF-1.4\n1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 300 200] >> endobj\n% ${text}\ntrailer << /Root 1 0 R >>\n%%EOF\n`,
    'utf8'
  );
}

async function runTests() {
  const app = await createApp({ enableScheduler: false });
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  console.log(`[test:phase2] Test server listening on ${baseUrl}`);

  const results = [];
  const test = async (name, fn) => {
    try {
      await fn();
      results.push({ name, pass: true });
      console.log(`  PASS  ${name}`);
    } catch (err) {
      results.push({ name, pass: false, err });
      console.error(`  FAIL  ${name}: ${err.message}`);
      throw err;
    }
  };

  try {
    // 1. Health endpoint
    await test('GET /api/health reports backend capabilities & drivers', async () => {
      const res = await fetch(`${baseUrl}/api/health`);
      assert.equal(res.status, 200);
      const data = await res.json();
      assert.equal(data.status, 'ok');
      assert.equal(data.capabilities.sharp.available, true);
      assert.ok(Array.isArray(data.operations));
      assert.ok(data.operations.includes('bundle-zip'));
    });

    // 2. Single file upload + download byte-for-byte SHA-256 verification
    let uploadedPngId = null;
    const realPngBuffer = await sharp({
      create: { width: 64, height: 64, channels: 3, background: { r: 37, g: 99, b: 235 } },
    })
      .png()
      .toBuffer();
    const expectedPngHash = sha256Buffer(realPngBuffer);

    await test('Single PNG upload + byte-exact download SHA-256 match', async () => {
      const form = new FormData();
      form.append('files', new Blob([realPngBuffer], { type: 'image/png' }), 'sample-blue.png');
      const res = await fetch(`${baseUrl}/api/files/upload`, { method: 'POST', body: form });
      assert.equal(res.status, 201);
      const body = await res.json();
      assert.equal(body.count, 1);
      assert.equal(body.files[0].sha256, expectedPngHash);
      assert.equal(body.files[0].detectedMime, 'image/png');
      uploadedPngId = body.files[0].id;

      // Download and compare bytes
      const dl = await fetch(`${baseUrl}${body.files[0].downloadUrl}`);
      assert.equal(dl.status, 200);
      const dlBuf = Buffer.from(await dl.arrayBuffer());
      assert.equal(sha256Buffer(dlBuf), expectedPngHash);
      assert.equal(dl.headers.get('x-file-sha256'), expectedPngHash);
    });

    // 3. Multi-file upload (PDF + CSV + TXT)
    let multiIds = [];
    await test('Multiple simultaneous file uploads (PDF + CSV + TXT)', async () => {
      const pdfBuf = makeMinimalValidPdf('Multi-upload test');
      const csvBuf = Buffer.from('name,value\nalpha,10\nbeta,20\n', 'utf8');
      const txtBuf = Buffer.from('Toolora verified multi-upload text file.\n', 'utf8');

      const form = new FormData();
      form.append('files', new Blob([pdfBuf], { type: 'application/pdf' }), 'report.pdf');
      form.append('files', new Blob([csvBuf], { type: 'text/csv' }), 'metrics.csv');
      form.append('files', new Blob([txtBuf], { type: 'text/plain' }), 'notes.txt');

      const res = await fetch(`${baseUrl}/api/files/upload`, { method: 'POST', body: form });
      assert.equal(res.status, 201);
      const body = await res.json();
      assert.equal(body.count, 3);
      assert.equal(body.files[0].sha256, sha256Buffer(pdfBuf));
      assert.equal(body.files[1].sha256, sha256Buffer(csvBuf));
      assert.equal(body.files[2].sha256, sha256Buffer(txtBuf));
      multiIds = body.files.map((f) => f.id);
    });

    // 4. Background job execution: bundle-zip -> poll progress -> download real ZIP -> delete output
    await test('Job queue end-to-end: bundle-zip -> poll -> download ZIP -> delete output', async () => {
      const createRes = await fetch(`${baseUrl}/api/jobs`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          operation: 'bundle-zip',
          fileIds: [uploadedPngId, ...multiIds],
          options: { archiveName: 'verified-bundle.zip' },
        }),
      });
      assert.equal(createRes.status, 202);
      const { job } = await createRes.json();
      assert.ok(job.id);

      let finalJob = job;
      for (let i = 0; i < 40; i++) {
        const pollRes = await fetch(`${baseUrl}/api/jobs/${job.id}`);
        assert.equal(pollRes.status, 200);
        finalJob = (await pollRes.json()).job;
        if (finalJob.status === 'completed' || finalJob.status === 'failed') break;
        await new Promise((r) => setTimeout(r, 100));
      }

      assert.equal(finalJob.status, 'completed', finalJob.errorMessage || 'Expected completed');
      assert.equal(finalJob.progress, 100);
      assert.equal(finalJob.output.filename, 'verified-bundle.zip');
      assert.ok(finalJob.output.sizeBytes > 100);

      // Download and inspect PK ZIP header
      const dlRes = await fetch(`${baseUrl}${finalJob.output.downloadUrl}`);
      assert.equal(dlRes.status, 200);
      const zipBuf = Buffer.from(await dlRes.arrayBuffer());
      assert.equal(zipBuf[0], 0x50); // 'P'
      assert.equal(zipBuf[1], 0x4b); // 'K'
      assert.equal(sha256Buffer(zipBuf), finalJob.output.sha256);

      // Delete job output and verify 404 afterwards
      const delRes = await fetch(`${baseUrl}/api/jobs/${job.id}`, { method: 'DELETE' });
      assert.equal(delRes.status, 200);
      const afterDl = await fetch(`${baseUrl}${finalJob.output.downloadUrl}`);
      assert.equal(afterDl.status, 404);
    });

    // 5. Reject disguised executable (.exe MZ header renamed to .pdf) and confirm NOT left on disk
    await test('Rejects executable disguised as .pdf (HTTP 415) with zero leftover temp file', async () => {
      const beforeCount = fs.readdirSync(config.paths.uploads).length;
      const fakeExe = Buffer.concat([Buffer.from('MZ'), Buffer.alloc(128, 0x90)]);
      const form = new FormData();
      form.append('files', new Blob([fakeExe], { type: 'application/pdf' }), 'malicious.pdf');
      const res = await fetch(`${baseUrl}/api/files/upload`, { method: 'POST', body: form });
      assert.equal(res.status, 415);
      const body = await res.json();
      assert.equal(body.error.code, 'EXECUTABLE_REJECTED');
      assert.equal(fs.readdirSync(config.paths.uploads).length, beforeCount);
    });

    // 6. Reject unsupported extension (.exe)
    await test('Rejects unsupported .exe extension (HTTP 415)', async () => {
      const beforeCount = fs.readdirSync(config.paths.uploads).length;
      const form = new FormData();
      form.append('files', new Blob(['echo hi'], { type: 'application/octet-stream' }), 'script.exe');
      const res = await fetch(`${baseUrl}/api/files/upload`, { method: 'POST', body: form });
      assert.equal(res.status, 415);
      assert.equal(fs.readdirSync(config.paths.uploads).length, beforeCount);
    });

    // 7. Reject corrupted PDF (missing %PDF- header)
    await test('Rejects corrupted PDF missing %PDF- header (HTTP 422)', async () => {
      const beforeCount = fs.readdirSync(config.paths.uploads).length;
      const form = new FormData();
      form.append('files', new Blob(['NOT A REAL PDF FILE CONTENT'], { type: 'application/pdf' }), 'broken.pdf');
      const res = await fetch(`${baseUrl}/api/files/upload`, { method: 'POST', body: form });
      assert.equal(res.status, 422);
      const body = await res.json();
      assert.equal(body.error.code, 'CORRUPTED_PDF');
      assert.equal(fs.readdirSync(config.paths.uploads).length, beforeCount);
    });

    // 8. Reject corrupted PNG (invalid image magic bytes)
    await test('Rejects corrupted PNG image (HTTP 422)', async () => {
      const beforeCount = fs.readdirSync(config.paths.uploads).length;
      const form = new FormData();
      form.append('files', new Blob(['corrupt bytes pretending to be png'], { type: 'image/png' }), 'broken.png');
      const res = await fetch(`${baseUrl}/api/files/upload`, { method: 'POST', body: form });
      assert.equal(res.status, 422);
      const body = await res.json();
      assert.equal(body.error.code, 'CORRUPTED_IMAGE');
      assert.equal(fs.readdirSync(config.paths.uploads).length, beforeCount);
    });

    // 9. Reject 0-byte empty file
    await test('Rejects empty 0-byte file (HTTP 400)', async () => {
      const beforeCount = fs.readdirSync(config.paths.uploads).length;
      const form = new FormData();
      form.append('files', new Blob([], { type: 'text/plain' }), 'empty.txt');
      const res = await fetch(`${baseUrl}/api/files/upload`, { method: 'POST', body: form });
      assert.equal(res.status, 400);
      assert.equal(fs.readdirSync(config.paths.uploads).length, beforeCount);
    });

    // 10. Manual DELETE unlinks real file on disk
    await test('DELETE /api/files/:id physically removes file from disk', async () => {
      const rec = await getFileById(uploadedPngId);
      assert.ok(rec && fs.existsSync(rec.filePath));
      const delRes = await fetch(`${baseUrl}/api/files/${uploadedPngId}`, { method: 'DELETE' });
      assert.equal(delRes.status, 200);
      assert.equal(fs.existsSync(rec.filePath), false);
    });

    // 11. Automatic TTL cleanup removes expired files from disk
    await test('Automatic TTL sweep unlinks expired temp files from disk', async () => {
      const expiredId = crypto.randomUUID();
      const expiredPath = `${config.paths.uploads}\\${expiredId}.txt`;
      fs.writeFileSync(expiredPath, 'expired temp file');
      await createFileRecord({
        id: expiredId,
        originalName: 'expired.txt',
        storedName: `${expiredId}.txt`,
        filePath: expiredPath,
        declaredMime: 'text/plain',
        detectedMime: 'text/plain',
        ext: 'TXT',
        sizeBytes: 17,
        sha256: sha256Buffer(Buffer.from('expired temp file')),
        createdAt: new Date(Date.now() - 120 * 60 * 1000).toISOString(),
        expiresAt: new Date(Date.now() - 60 * 1000).toISOString(),
      });

      assert.equal(fs.existsSync(expiredPath), true);
      const swept = await sweepExpiredNow(new Date());
      assert.ok(swept.removedUploads >= 1);
      assert.equal(fs.existsSync(expiredPath), false);
      assert.equal(await getFileById(expiredId), null);
    });

    // 12. Purge remaining test uploads cleanly
    await test('DELETE /api/files purges all remaining test uploads from disk', async () => {
      const res = await fetch(`${baseUrl}/api/files`, { method: 'DELETE' });
      assert.equal(res.status, 200);
      assert.equal(fs.readdirSync(config.paths.uploads).length, 0);
    });

    console.log(`\n[test:phase2] ALL ${results.length} TESTS PASSED.`);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await closeJobQueue();
    await closeDatabase();
  }
}

runTests().catch((err) => {
  console.error('[test:phase2] FAILED:', err);
  process.exit(1);
});
