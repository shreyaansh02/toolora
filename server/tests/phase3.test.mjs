/**
 * Phase 3 Automated Integration Test Suite — All 11 PDF Operations
 * Generates real multi-page PDFs (with embedded high-res images & text) and real PNG/JPG
 * images, executes every PDF endpoint through the live Express + Python worker pipeline,
 * verifies every downloaded output structurally, tests error cases, and verifies temp cleanup.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import sharp from 'sharp';
import { config } from '../src/config/env.js';
import { createApp } from '../src/app.js';
import { closeDatabase } from '../src/db/repository.js';
import { closeJobQueue } from '../src/queue/jobQueue.js';
import { resolvePythonBin } from '../src/services/pythonRunner.js';

const execFileAsync = promisify(execFile);

async function makeRealPdfBuffer(pagesCount = 4, { embedLargeImage = false } = {}) {
  const script = `
import io, sys, base64, random
import pymupdf as fitz
from PIL import Image

pages = int(sys.argv[1])
embed_img = sys.argv[2] == "1"
doc = fitz.open()
for i in range(pages):
    page = doc.new_page(width=595, height=842)
    page.insert_text((72, 100), f"TOOLORA_TEST_PAGE_{i+1}", fontsize=24)
    if embed_img:
        # Generate a noisy high-res uncompressed-ish image so compression clearly shrinks it
        w, h = 1400, 1000
        img = Image.new("RGB", (w, h))
        px = img.load()
        for y in range(0, h, 4):
            for x in range(0, w, 4):
                c = ((x * 3 + i * 40) % 255, (y * 2) % 255, ((x + y) % 255))
                for dy in range(4):
                    for dx in range(4):
                        px[x + dx, y + dy] = c
        buf = io.BytesIO()
        img.save(buf, format="PNG")
        page.insert_image(fitz.Rect(72, 150, 520, 480), stream=buf.getvalue())
data = doc.tobytes()
doc.close()
sys.stdout.buffer.write(data)
`;
  const { stdout } = await execFileAsync(
    resolvePythonBin(),
    ['-c', script, String(pagesCount), embedLargeImage ? '1' : '0'],
    { encoding: 'buffer', maxBuffer: 40 * 1024 * 1024 }
  );
  return Buffer.from(stdout);
}

async function inspectPdfBuffer(pdfBuffer) {
  const script = `
import sys, json, pymupdf as fitz
data = sys.stdin.buffer.read()
doc = fitz.open(stream=data, filetype="pdf")
info = {
  "pageCount": doc.page_count,
  "pages": [
    {
      "page": i + 1,
      "rotation": doc[i].rotation,
      "text": doc[i].get_text().strip(),
      "imageCount": len(doc[i].get_images(full=True)),
      "width": round(doc[i].rect.width, 1),
      "height": round(doc[i].rect.height, 1),
    }
    for i in range(doc.page_count)
  ]
}
doc.close()
print(json.dumps(info))
`;
  return new Promise((resolve, reject) => {
    const child = execFile(resolvePythonBin(), ['-c', script], { maxBuffer: 10 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) return reject(new Error(stderr || err.message));
      resolve(JSON.parse(stdout.trim()));
    });
    child.stdin.end(pdfBuffer);
  });
}

async function inspectZipBuffer(zipBuffer) {
  const script = `
import sys, io, json, zipfile
data = sys.stdin.buffer.read()
with zipfile.ZipFile(io.BytesIO(data), "r") as zf:
    print(json.dumps({"names": zf.namelist(), "count": len(zf.namelist())}))
`;
  return new Promise((resolve, reject) => {
    const child = execFile(resolvePythonBin(), ['-c', script], (err, stdout, stderr) => {
      if (err) return reject(new Error(stderr || err.message));
      resolve(JSON.parse(stdout.trim()));
    });
    child.stdin.end(zipBuffer);
  });
}

async function uploadBuffer(baseUrl, items) {
  const form = new FormData();
  for (const item of items) {
    form.append('files', new Blob([item.buffer], { type: item.mime }), item.name);
  }
  const res = await fetch(`${baseUrl}/api/files/upload`, { method: 'POST', body: form });
  assert.equal(res.status, 201, `Upload failed: ${await res.clone().text()}`);
  return (await res.json()).files;
}

async function runJobAndDownload(baseUrl, { operation, fileIds, options = {} }) {
  const createRes = await fetch(`${baseUrl}/api/jobs`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ operation, fileIds, options }),
  });
  assert.equal(createRes.status, 202, `Job create failed (${operation}): ${await createRes.clone().text()}`);
  const { job } = await createRes.json();

  let finalJob = job;
  for (let i = 0; i < 120; i++) {
    const pollRes = await fetch(`${baseUrl}/api/jobs/${job.id}`);
    assert.equal(pollRes.status, 200);
    finalJob = (await pollRes.json()).job;
    if (finalJob.status === 'completed' || finalJob.status === 'failed') break;
    await new Promise((r) => setTimeout(r, 120));
  }

  assert.equal(
    finalJob.status,
    'completed',
    `Job ${operation} failed: ${finalJob.errorMessage || 'unknown'}`
  );
  const dlRes = await fetch(`${baseUrl}${finalJob.output.downloadUrl}`);
  assert.equal(dlRes.status, 200);
  const buffer = Buffer.from(await dlRes.arrayBuffer());
  assert.ok(buffer.length > 0);
  return { job: finalJob, buffer };
}

async function runTests() {
  const app = await createApp({ enableScheduler: false });
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  console.log(`[test:phase3] Test server listening on ${baseUrl}`);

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
    // Prepare real test fixtures
    const pdf4Buf = await makeRealPdfBuffer(4);
    const pdf2Buf = await makeRealPdfBuffer(2);
    const pdfHeavyBuf = await makeRealPdfBuffer(2, { embedLargeImage: true });

    const imgBlueJpg = await sharp({
      create: { width: 400, height: 300, channels: 3, background: { r: 37, g: 99, b: 235 } },
    })
      .jpeg({ quality: 92 })
      .toBuffer();

    const imgGreenPng = await sharp({
      create: { width: 240, height: 120, channels: 4, background: { r: 16, g: 185, b: 129, alpha: 0.9 } },
    })
      .png()
      .toBuffer();

    const uploaded = await uploadBuffer(baseUrl, [
      { buffer: pdf4Buf, mime: 'application/pdf', name: 'four-pages.pdf' },
      { buffer: pdf2Buf, mime: 'application/pdf', name: 'two-pages.pdf' },
      { buffer: pdfHeavyBuf, mime: 'application/pdf', name: 'heavy-images.pdf' },
      { buffer: imgBlueJpg, mime: 'image/jpeg', name: 'photo.jpg' },
      { buffer: imgGreenPng, mime: 'image/png', name: 'stamp.png' },
    ]);
    const [pdf4, pdf2, pdfHeavy, jpgFile, pngFile] = uploaded;

    // 0. PDF Preview endpoint
    await test('GET /api/pdf/:fileId/preview renders 4 page thumbnails', async () => {
      const res = await fetch(`${baseUrl}/api/pdf/${pdf4.id}/preview`);
      assert.equal(res.status, 200);
      const data = await res.json();
      assert.equal(data.pageCount, 4);
      assert.equal(data.pages.length, 4);
      assert.ok(data.pages[0].thumbnail.startsWith('data:image/jpeg;base64,'));
    });

    // 1. JPG to PDF
    await test('1. JPG to PDF (multi-image A4 PDF)', async () => {
      const { job, buffer } = await runJobAndDownload(baseUrl, {
        operation: 'jpg-to-pdf',
        fileIds: [jpgFile.id, pngFile.id],
        options: { pageSize: 'a4', margin: 24 },
      });
      createdJobIds.push(job.id);
      const info = await inspectPdfBuffer(buffer);
      assert.equal(info.pageCount, 2);
      assert.equal(info.pages[0].imageCount, 1);
      assert.equal(info.pages[1].imageCount, 1);
    });

    // 2. PDF to JPG
    await test('2. PDF to JPG (multi-page ZIP + single-page JPG)', async () => {
      const multi = await runJobAndDownload(baseUrl, {
        operation: 'pdf-to-jpg',
        fileIds: [pdf2.id],
        options: { format: 'jpg', dpi: 100, quality: 85 },
      });
      createdJobIds.push(multi.job.id);
      const zipInfo = await inspectZipBuffer(multi.buffer);
      assert.equal(zipInfo.count, 2);

      const single = await runJobAndDownload(baseUrl, {
        operation: 'pdf-to-jpg',
        fileIds: [pdf4.id],
        options: { format: 'jpg', dpi: 100, pages: '2' },
      });
      createdJobIds.push(single.job.id);
      assert.equal(single.job.output.mimeType, 'image/jpeg');
      assert.equal(single.buffer[0], 0xff);
      assert.equal(single.buffer[1], 0xd8);
    });

    // 3. Merge PDF
    await test('3. Merge PDF (4 pages + 2 pages = 6 pages)', async () => {
      const { job, buffer } = await runJobAndDownload(baseUrl, {
        operation: 'merge-pdf',
        fileIds: [pdf4.id, pdf2.id],
        options: { outputName: 'combined-6p.pdf' },
      });
      createdJobIds.push(job.id);
      const info = await inspectPdfBuffer(buffer);
      assert.equal(info.pageCount, 6);
      assert.ok(info.pages[0].text.includes('TOOLORA_TEST_PAGE_1'));
      assert.ok(info.pages[5].text.includes('TOOLORA_TEST_PAGE_2'));
    });

    // 4. Split PDF (range + every page ZIP)
    await test('4. Split PDF (page range + split-all ZIP)', async () => {
      const rangeRes = await runJobAndDownload(baseUrl, {
        operation: 'split-pdf',
        fileIds: [pdf4.id],
        options: { mode: 'range', ranges: '2-3' },
      });
      createdJobIds.push(rangeRes.job.id);
      const info = await inspectPdfBuffer(rangeRes.buffer);
      assert.equal(info.pageCount, 2);
      assert.ok(info.pages[0].text.includes('TOOLORA_TEST_PAGE_2'));
      assert.ok(info.pages[1].text.includes('TOOLORA_TEST_PAGE_3'));

      const allRes = await runJobAndDownload(baseUrl, {
        operation: 'split-pdf',
        fileIds: [pdf4.id],
        options: { mode: 'all' },
      });
      createdJobIds.push(allRes.job.id);
      const zipInfo = await inspectZipBuffer(allRes.buffer);
      assert.equal(zipInfo.count, 4);
    });

    // 5. Delete PDF pages
    await test('5. Delete PDF pages (remove pages 2 & 4 -> 2 remain)', async () => {
      const { job, buffer } = await runJobAndDownload(baseUrl, {
        operation: 'remove-pdf-pages',
        fileIds: [pdf4.id],
        options: { pages: [2, 4] },
      });
      createdJobIds.push(job.id);
      const info = await inspectPdfBuffer(buffer);
      assert.equal(info.pageCount, 2);
      assert.ok(info.pages[0].text.includes('TOOLORA_TEST_PAGE_1'));
      assert.ok(info.pages[1].text.includes('TOOLORA_TEST_PAGE_3'));
    });

    // 6. Reorder PDF pages (sequence + rotation + duplication + deletion)
    await test('6. Reorder PDF pages (reorder + rotate 90° + duplicate + omit page)', async () => {
      const { job, buffer } = await runJobAndDownload(baseUrl, {
        operation: 'reorder-pdf-pages',
        fileIds: [pdf4.id],
        options: {
          pages: [
            { page: 4, rotation: 90 },
            { page: 1, rotation: 0 },
            { page: 1, rotation: 180 },
            { page: 3, rotation: 0 },
          ],
        },
      });
      createdJobIds.push(job.id);
      const info = await inspectPdfBuffer(buffer);
      assert.equal(info.pageCount, 4);
      assert.ok(info.pages[0].text.includes('TOOLORA_TEST_PAGE_4'));
      assert.equal(info.pages[0].rotation, 90);
      assert.ok(info.pages[1].text.includes('TOOLORA_TEST_PAGE_1'));
      assert.equal(info.pages[1].rotation, 0);
      assert.ok(info.pages[2].text.includes('TOOLORA_TEST_PAGE_1'));
      assert.equal(info.pages[2].rotation, 180);
      assert.ok(info.pages[3].text.includes('TOOLORA_TEST_PAGE_3'));
    });

    // 7. Rotate PDF pages
    await test('7. Rotate PDF pages (page 1 -> 90°, page 3 -> 180°)', async () => {
      const { job, buffer } = await runJobAndDownload(baseUrl, {
        operation: 'rotate-pdf-pages',
        fileIds: [pdf4.id],
        options: { rotations: { '1': 90, '3': 180 } },
      });
      createdJobIds.push(job.id);
      const info = await inspectPdfBuffer(buffer);
      assert.equal(info.pages[0].rotation, 90);
      assert.equal(info.pages[1].rotation, 0);
      assert.equal(info.pages[2].rotation, 180);
      assert.equal(info.pages[3].rotation, 0);
    });

    // 8. Add images to PDF (insert images as NEW pages)
    await test('8. Add images to PDF (2 image pages added after page 1 -> 6 pages)', async () => {
      const { job, buffer } = await runJobAndDownload(baseUrl, {
        operation: 'add-images-to-pdf',
        fileIds: [pdf4.id, jpgFile.id, pngFile.id],
        options: { position: 'after', afterPage: 1, pageSize: 'match', margin: 12 },
      });
      createdJobIds.push(job.id);
      const info = await inspectPdfBuffer(buffer);
      assert.equal(info.pageCount, 6);
      assert.equal(info.pages[1].imageCount, 1);
      assert.equal(info.pages[2].imageCount, 1);
      assert.ok(info.pages[3].text.includes('TOOLORA_TEST_PAGE_2'));
    });

    // 9. Insert images into existing PDF pages (overlay stamp)
    await test('9. Insert images into existing PDF pages (stamp pages 1 & 4)', async () => {
      const { job, buffer } = await runJobAndDownload(baseUrl, {
        operation: 'insert-images-into-pdf',
        fileIds: [pdf4.id, pngFile.id],
        options: { pages: '1, 4', position: 'bottom-right', scalePercent: 25, opacity: 80 },
      });
      createdJobIds.push(job.id);
      const info = await inspectPdfBuffer(buffer);
      assert.equal(info.pageCount, 4);
      assert.equal(info.pages[0].imageCount, 1);
      assert.equal(info.pages[1].imageCount, 0);
      assert.equal(info.pages[3].imageCount, 1);
    });

    // 10. Replace PDF pages with images
    await test('10. Replace PDF pages with images (replace pages 2 & 3)', async () => {
      const { job, buffer } = await runJobAndDownload(baseUrl, {
        operation: 'replace-pages-with-images',
        fileIds: [pdf4.id, jpgFile.id, pngFile.id],
        options: { pages: '2, 3', pageSize: 'match' },
      });
      createdJobIds.push(job.id);
      const info = await inspectPdfBuffer(buffer);
      assert.equal(info.pageCount, 4);
      assert.ok(info.pages[0].text.includes('TOOLORA_TEST_PAGE_1'));
      assert.equal(info.pages[1].imageCount, 1);
      assert.equal(info.pages[1].text, '');
      assert.equal(info.pages[2].imageCount, 1);
      assert.ok(info.pages[3].text.includes('TOOLORA_TEST_PAGE_4'));
    });

    // 11. Compress PDF (manual target size in KB + impossible target size + invalid input)
    await test('11. Compress PDF (manual target size 80 KB + impossible 1 KB graceful fallback + invalid <=0 rejection)', async () => {
      const { job, buffer } = await runJobAndDownload(baseUrl, {
        operation: 'compress-pdf',
        fileIds: [pdfHeavy.id],
        options: { targetSize: 80, targetUnit: 'KB' },
      });
      createdJobIds.push(job.id);
      assert.ok(
        buffer.length < pdfHeavyBuf.length,
        `Expected compressed (${buffer.length}) < original (${pdfHeavyBuf.length})`
      );
      assert.equal(job.metadata.requestedLabel, '80 KB');
      assert.equal(job.metadata.requestedSize, 80 * 1024);
      assert.ok(job.metadata.reductionPercent > 0);
      assert.equal(job.metadata.targetMet, true);
      assert.ok(buffer.length <= 80 * 1024, `Expected ${buffer.length} <= ${80 * 1024}`);
      const info = await inspectPdfBuffer(buffer);
      assert.equal(info.pageCount, 2);

      // Impossible target size (1 KB): must gracefully return smallest valid PDF with targetMet=false
      const impossible = await runJobAndDownload(baseUrl, {
        operation: 'compress-pdf',
        fileIds: [pdfHeavy.id],
        options: { targetSize: 1, targetUnit: 'KB' },
      });
      createdJobIds.push(impossible.job.id);
      assert.equal(impossible.job.metadata.targetMet, false);
      assert.ok(impossible.job.metadata.note.toLowerCase().includes('smallest valid'));
      const impInfo = await inspectPdfBuffer(impossible.buffer);
      assert.equal(impInfo.pageCount, 2);

      // Invalid negative/zero target size must fail cleanly
      const badCreate = await fetch(`${baseUrl}/api/jobs`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          operation: 'compress-pdf',
          fileIds: [pdfHeavy.id],
          options: { targetSize: -50, targetUnit: 'KB' },
        }),
      });
      const { job: badJob } = await badCreate.json();
      createdJobIds.push(badJob.id);
      let badFinal = badJob;
      for (let i = 0; i < 40; i++) {
        badFinal = (await (await fetch(`${baseUrl}/api/jobs/${badJob.id}`)).json()).job;
        if (badFinal.status === 'failed' || badFinal.status === 'completed') break;
        await new Promise((r) => setTimeout(r, 80));
      }
      assert.equal(badFinal.status, 'failed');
      assert.ok(badFinal.errorMessage.toLowerCase().includes('positive'));
    });

    // 12. Error handling: deleting ALL pages fails cleanly with clear error
    await test('Error handling: deleting all PDF pages fails gracefully', async () => {
      const res = await fetch(`${baseUrl}/api/jobs`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          operation: 'remove-pdf-pages',
          fileIds: [pdf2.id],
          options: { pages: [1, 2] },
        }),
      });
      assert.equal(res.status, 202);
      const { job } = await res.json();
      createdJobIds.push(job.id);
      let finalJob = job;
      for (let i = 0; i < 40; i++) {
        finalJob = (await (await fetch(`${baseUrl}/api/jobs/${job.id}`)).json()).job;
        if (finalJob.status === 'failed' || finalJob.status === 'completed') break;
        await new Promise((r) => setTimeout(r, 100));
      }
      assert.equal(finalJob.status, 'failed');
      assert.ok(finalJob.errorMessage.toLowerCase().includes('at least one page'));
    });

    // 13. Cleanup: delete all job outputs & uploads and confirm zero files remain on disk
    await test('Cleanup: delete all generated outputs & uploads from disk', async () => {
      for (const jid of createdJobIds) {
        await fetch(`${baseUrl}/api/jobs/${jid}`, { method: 'DELETE' });
      }
      await fetch(`${baseUrl}/api/files`, { method: 'DELETE' });
      assert.equal(fs.readdirSync(config.paths.uploads).length, 0);
      assert.equal(fs.readdirSync(config.paths.outputs).length, 0);
    });

    console.log(`\n[test:phase3] ALL ${passed} TESTS PASSED.`);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await closeJobQueue();
    await closeDatabase();
  }
}

runTests().catch((err) => {
  console.error('[test:phase3] FAILED:', err);
  process.exit(1);
});
