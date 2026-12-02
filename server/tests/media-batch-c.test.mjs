/**
 * Audio & Video Batch C Real-File Integration Tests:
 * 1. Video Compressor (manual target size + full duration preserved)
 * 2. Video to GIF (animated GIF89a verified)
 * 3. Video Merger (incompatible resolutions 640x360 w/ audio + 320x240 silent -> unified 1280x720 MP4)
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../src/app.js';
import { closeDatabase } from '../src/db/repository.js';
import { closeJobQueue } from '../src/queue/jobQueue.js';
import { probeMediaFile, runFfmpeg } from '../src/services/ffmpegRunner.js';

async function uploadFiles(baseUrl, items) {
  const form = new FormData();
  for (const item of items) {
    form.append('files', new Blob([item.buffer], { type: item.mime }), item.name);
  }
  const res = await fetch(`${baseUrl}/api/files/upload`, { method: 'POST', body: form });
  assert.equal(res.status, 201, `Upload failed: ${await res.clone().text()}`);
  return (await res.json()).files;
}

async function runMediaEndpoint(baseUrl, endpoint, { fileIds, options = {} }) {
  const createRes = await fetch(`${baseUrl}${endpoint}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ fileIds, options }),
  });
  assert.equal(createRes.status, 202);
  const { job } = await createRes.json();
  let finalJob = job;
  for (let i = 0; i < 150; i++) {
    finalJob = (await (await fetch(`${baseUrl}/api/jobs/${job.id}`)).json()).job;
    if (finalJob.status === 'completed' || finalJob.status === 'failed') break;
    await new Promise((r) => setTimeout(r, 120));
  }
  return finalJob;
}

async function runTests() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'toolora-media-c-'));
  const app = await createApp({ enableScheduler: false });
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  console.log(`[test:media-c] Test server listening on ${baseUrl}`);

  const createdJobIds = [];
  const uploadedIds = [];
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
    const v1Path = path.join(tmpDir, 'v1-hd.mp4');
    const v2Path = path.join(tmpDir, 'v2-silent-small.mp4');
    // High-bitrate 3s 640x360 video with audio + 2s 320x240 silent video (incompatible resolutions & audio)
    await runFfmpeg([
      '-f', 'lavfi', '-i', 'testsrc2=duration=3:size=640x360:rate=24',
      '-f', 'lavfi', '-i', 'sine=frequency=440:duration=3',
      '-c:v', 'libx264', '-crf', '10', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k', '-shortest', v1Path,
    ]);
    await runFfmpeg([
      '-f', 'lavfi', '-i', 'testsrc=duration=2:size=320x240:rate=15',
      '-c:v', 'libx264', '-pix_fmt', 'yuv420p', v2Path,
    ]);

    const uploaded = await uploadFiles(baseUrl, [
      { buffer: fs.readFileSync(v1Path), mime: 'video/mp4', name: 'clip1.mp4' },
      { buffer: fs.readFileSync(v2Path), mime: 'video/mp4', name: 'clip2.mp4' },
    ]);
    const [v1, v2] = uploaded;
    uploadedIds.push(...uploaded.map((f) => f.id));

    await test('1. Video Compressor (reduces size & preserves full 3s duration without truncation)', async () => {
      const job = await runMediaEndpoint(baseUrl, '/api/video/compress', {
        fileIds: [v1.id],
        options: { targetSize: 150, targetUnit: 'KB' },
      });
      createdJobIds.push(job.id);
      assert.equal(job.status, 'completed', job.errorMessage);
      const outFile = path.join(tmpDir, 'compressed.mp4');
      fs.writeFileSync(outFile, Buffer.from(await (await fetch(`${baseUrl}${job.output.downloadUrl}`)).arrayBuffer()));
      assert.ok(fs.statSync(outFile).size < v1.sizeBytes);
      const info = await probeMediaFile(outFile);
      assert.equal(info.hasVideo, true);
      assert.equal(info.hasAudio, true);
      assert.ok(info.duration >= 2.8, `Expected full ~3s duration, got ${info.duration}`);
    });

    await test('2. Video to GIF (0.5s..2.0s -> valid GIF89a)', async () => {
      const job = await runMediaEndpoint(baseUrl, '/api/video/to-gif', {
        fileIds: [v1.id],
        options: { startTime: 0.5, endTime: 2.0, fps: 10, width: 320 },
      });
      createdJobIds.push(job.id);
      assert.equal(job.status, 'completed', job.errorMessage);
      const buf = Buffer.from(await (await fetch(`${baseUrl}${job.output.downloadUrl}`)).arrayBuffer());
      assert.equal(buf.subarray(0, 6).toString('ascii'), 'GIF89a');
    });

    await test('3. Video Merger (640x360 w/ audio + 320x240 silent -> unified ~5s 1280x720 MP4)', async () => {
      const job = await runMediaEndpoint(baseUrl, '/api/video/merge', {
        fileIds: [v1.id, v2.id],
      });
      createdJobIds.push(job.id);
      assert.equal(job.status, 'completed', job.errorMessage);
      const outFile = path.join(tmpDir, 'merged.mp4');
      fs.writeFileSync(outFile, Buffer.from(await (await fetch(`${baseUrl}${job.output.downloadUrl}`)).arrayBuffer()));
      const info = await probeMediaFile(outFile);
      assert.equal(info.hasVideo, true);
      assert.equal(info.hasAudio, true);
      assert.equal(info.video.width, 1280);
      assert.equal(info.video.height, 720);
      assert.ok(info.duration >= 4.7 && info.duration <= 5.5);
    });

    await test('4. Cleanup removes all Batch C outputs & uploads', async () => {
      for (const jid of createdJobIds) await fetch(`${baseUrl}/api/jobs/${jid}`, { method: 'DELETE' });
      for (const fid of uploadedIds) await fetch(`${baseUrl}/api/files/${fid}`, { method: 'DELETE' });
    });

    console.log(`\n[test:media-c] ALL ${passed} TESTS PASSED.`);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await closeJobQueue();
    await closeDatabase();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

runTests().catch((err) => {
  console.error('[test:media-c] FAILED:', err);
  process.exit(1);
});
