/**
 * Phase 4 Automated Integration Test Suite — Sharp Backend Image Tools
 * Tests inspect, Image Compressor (single & batch ZIP), Image Resizer (exact & proportional),
 * WebP/AVIF/PNG Format Converter, EXIF Metadata Stripper (verifying real EXIF removal),
 * error handling, and temporary-file cleanup.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import sharp from 'sharp';
import { config } from '../src/config/env.js';
import { createApp } from '../src/app.js';
import { closeDatabase } from '../src/db/repository.js';
import { closeJobQueue } from '../src/queue/jobQueue.js';

async function uploadFiles(baseUrl, items) {
  const form = new FormData();
  for (const item of items) {
    form.append('files', new Blob([item.buffer], { type: item.mime }), item.name);
  }
  const res = await fetch(`${baseUrl}/api/files/upload`, { method: 'POST', body: form });
  assert.equal(res.status, 201, `Upload failed: ${await res.clone().text()}`);
  return (await res.json()).files;
}

async function runJob(baseUrl, { operation, fileIds, options = {} }) {
  const createRes = await fetch(`${baseUrl}/api/jobs`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ operation, fileIds, options }),
  });
  assert.equal(createRes.status, 202);
  const { job } = await createRes.json();

  let finalJob = job;
  for (let i = 0; i < 80; i++) {
    const poll = await fetch(`${baseUrl}/api/jobs/${job.id}`);
    finalJob = (await poll.json()).job;
    if (finalJob.status === 'completed' || finalJob.status === 'failed') break;
    await new Promise((r) => setTimeout(r, 100));
  }
  assert.equal(finalJob.status, 'completed', `Job ${operation} failed: ${finalJob.errorMessage}`);
  const dl = await fetch(`${baseUrl}${finalJob.output.downloadUrl}`);
  assert.equal(dl.status, 200);
  return { job: finalJob, buffer: Buffer.from(await dl.arrayBuffer()) };
}

async function runTests() {
  const app = await createApp({ enableScheduler: false });
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  console.log(`[test:phase4] Test server listening on ${baseUrl}`);

  const createdJobIds = [];
  let passed = 0;
  const test = async (name, fn) => {
    try {
      await fn();
      passed += 1;
      console.log(`  PASS  ${name}`);
    } catch (err) {
      console.error(`  FAIL  ${name}: ${err.message}`);
      throw err;
    }
  };

  try {
    // Generate realistic noisy 800x600 image so compression shrinks significantly
    const width = 800;
    const height = 600;
    const rawPixels = Buffer.alloc(width * height * 3);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const idx = (y * width + x) * 3;
        rawPixels[idx] = (x * 7 + y * 3) & 255;
        rawPixels[idx + 1] = (x * 2 + y * 5) & 255;
        rawPixels[idx + 2] = (x ^ y) & 255;
      }
    }

    const largeJpgWithExif = await sharp(rawPixels, { raw: { width, height, channels: 3 } })
      .jpeg({ quality: 98 })
      .withExif({
        IFD0: {
          Make: 'TooloraTestCam',
          Model: 'Precision-X1',
          Copyright: 'Private Sensitive Metadata',
        },
      })
      .toBuffer();

    const samplePng = await sharp({
      create: { width: 400, height: 300, channels: 4, background: { r: 37, g: 99, b: 235, alpha: 0.85 } },
    })
      .png()
      .toBuffer();

    const pdfStub = Buffer.from('%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\n%%EOF\n', 'utf8');

    const [jpgFile, pngFile, pdfFile] = await uploadFiles(baseUrl, [
      { buffer: largeJpgWithExif, mime: 'image/jpeg', name: 'camera-photo.jpg' },
      { buffer: samplePng, mime: 'image/png', name: 'graphic.png' },
      { buffer: pdfStub, mime: 'application/pdf', name: 'not-image.pdf' },
    ]);

    // 1. Inspect endpoint detects real dimensions + EXIF
    await test('GET /api/image/:fileId/inspect reports 800x600 & hasExif=true', async () => {
      const res = await fetch(`${baseUrl}/api/image/${jpgFile.id}/inspect`);
      assert.equal(res.status, 200);
      const data = await res.json();
      assert.equal(data.width, 800);
      assert.equal(data.height, 600);
      assert.equal(data.format, 'jpeg');
      assert.equal(data.hasExif, true);
    });

    // 2. Image Compressor (single image size reduction + batch ZIP)
    await test('Image Compressor (single MozJPEG reduction + batch ZIP)', async () => {
      const single = await runJob(baseUrl, {
        operation: 'image-compressor',
        fileIds: [jpgFile.id],
        options: { quality: 65, format: 'auto' },
      });
      createdJobIds.push(single.job.id);
      assert.ok(
        single.buffer.length < largeJpgWithExif.length,
        `Expected compressed (${single.buffer.length}) < original (${largeJpgWithExif.length})`
      );
      const meta = await sharp(single.buffer).metadata();
      assert.equal(meta.width, 800);
      assert.equal(meta.height, 600);

      const batch = await runJob(baseUrl, {
        operation: 'image-compressor',
        fileIds: [jpgFile.id, pngFile.id],
        options: { quality: 75, format: 'webp' },
      });
      createdJobIds.push(batch.job.id);
      assert.equal(batch.job.output.mimeType, 'application/zip');
      assert.equal(batch.buffer[0], 0x50);
      assert.equal(batch.buffer[1], 0x4b);
    });

    // 3. Image Resizer (exact 320x240 + proportional inside fit)
    await test('Image Resizer (exact 320x240 Lanczos3 + proportional fit)', async () => {
      const exact = await runJob(baseUrl, {
        operation: 'image-resizer',
        fileIds: [jpgFile.id],
        options: { width: 320, height: 240, fit: 'fill' },
      });
      createdJobIds.push(exact.job.id);
      const m1 = await sharp(exact.buffer).metadata();
      assert.equal(m1.width, 320);
      assert.equal(m1.height, 240);

      const prop = await runJob(baseUrl, {
        operation: 'image-resizer',
        fileIds: [jpgFile.id],
        options: { width: 200, height: 200, fit: 'inside' },
      });
      createdJobIds.push(prop.job.id);
      const m2 = await sharp(prop.buffer).metadata();
      assert.equal(m2.width, 200);
      assert.equal(m2.height, 150);
    });

    // 4. WebP / AVIF / PNG Format Converter
    await test('Format Converter (PNG -> WebP & JPG -> AVIF)', async () => {
      const webpRes = await runJob(baseUrl, {
        operation: 'webp-converter',
        fileIds: [pngFile.id],
        options: { format: 'webp', quality: 85 },
      });
      createdJobIds.push(webpRes.job.id);
      const mWebp = await sharp(webpRes.buffer).metadata();
      assert.equal(mWebp.format, 'webp');

      const avifRes = await runJob(baseUrl, {
        operation: 'webp-converter',
        fileIds: [jpgFile.id],
        options: { format: 'avif', quality: 65 },
      });
      createdJobIds.push(avifRes.job.id);
      const mAvif = await sharp(avifRes.buffer).metadata();
      assert.equal(mAvif.format, 'heif');
    });

    // 5. EXIF Metadata Stripper actually removes EXIF bytes
    await test('EXIF Stripper removes embedded EXIF metadata completely', async () => {
      const beforeMeta = await sharp(largeJpgWithExif).metadata();
      assert.ok(beforeMeta.exif && beforeMeta.exif.length > 0);

      const stripped = await runJob(baseUrl, {
        operation: 'exif-stripper',
        fileIds: [jpgFile.id],
      });
      createdJobIds.push(stripped.job.id);

      const afterMeta = await sharp(stripped.buffer).metadata();
      assert.equal(afterMeta.exif, undefined);
      assert.equal(afterMeta.width, 800);
      assert.equal(afterMeta.height, 600);
    });

    // 6. Error handling: non-image passed to image-resizer fails gracefully
    await test('Rejects non-image PDF passed to image-resizer gracefully', async () => {
      const createRes = await fetch(`${baseUrl}/api/jobs`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          operation: 'image-resizer',
          fileIds: [pdfFile.id],
          options: { width: 200, height: 200 },
        }),
      });
      assert.equal(createRes.status, 202);
      const { job } = await createRes.json();
      createdJobIds.push(job.id);
      let finalJob = job;
      for (let i = 0; i < 40; i++) {
        finalJob = (await (await fetch(`${baseUrl}/api/jobs/${job.id}`)).json()).job;
        if (finalJob.status === 'failed' || finalJob.status === 'completed') break;
        await new Promise((r) => setTimeout(r, 80));
      }
      assert.equal(finalJob.status, 'failed');
      assert.ok(finalJob.errorMessage.toLowerCase().includes('not a valid image'));
    });

    // 7. Cleanup all outputs & uploads
    await test('Cleanup deletes all Phase 4 uploads & outputs from disk', async () => {
      for (const jid of createdJobIds) {
        await fetch(`${baseUrl}/api/jobs/${jid}`, { method: 'DELETE' });
      }
      await fetch(`${baseUrl}/api/files`, { method: 'DELETE' });
      assert.equal(fs.readdirSync(config.paths.uploads).length, 0);
      assert.equal(fs.readdirSync(config.paths.outputs).length, 0);
    });

    console.log(`\n[test:phase4] ALL ${passed} TESTS PASSED.`);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await closeJobQueue();
    await closeDatabase();
  }
}

runTests().catch((err) => {
  console.error('[test:phase4] FAILED:', err);
  process.exit(1);
});
