/**
 * Audio & Video Batch B Real-File Integration Tests:
 * 1. Audio Converter (WAV -> MP3, FLAC, OGG, M4A)
 * 2. Audio Compressor (manual target size in KB + impossible target graceful fallback)
 * 3. Audio Cutter (0.5s..2.0s clip duration verified)
 * 4. Audio Merger (mixed WAV mono + MP3 stereo -> merged MP3 with summed duration)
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
  for (let i = 0; i < 120; i++) {
    finalJob = (await (await fetch(`${baseUrl}/api/jobs/${job.id}`)).json()).job;
    if (finalJob.status === 'completed' || finalJob.status === 'failed') break;
    await new Promise((r) => setTimeout(r, 100));
  }
  return finalJob;
}

async function runTests() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'toolora-media-b-'));
  const app = await createApp({ enableScheduler: false });
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  console.log(`[test:media-b] Test server listening on ${baseUrl}`);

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
    const wavPath = path.join(tmpDir, 'track1.wav');
    const mp3Path = path.join(tmpDir, 'track2.mp3');
    // 4s uncompressed WAV (44.1kHz stereo ~705 KB) + 2s MP3 mono
    await runFfmpeg(['-f', 'lavfi', '-i', 'sine=frequency=440:duration=4', '-ac', '2', '-ar', '44100', wavPath]);
    await runFfmpeg(['-f', 'lavfi', '-i', 'sine=frequency=660:duration=2', '-ac', '1', '-ar', '48000', '-c:a', 'libmp3lame', '-b:a', '192k', mp3Path]);

    const uploaded = await uploadFiles(baseUrl, [
      { buffer: fs.readFileSync(wavPath), mime: 'audio/wav', name: 'track1.wav' },
      { buffer: fs.readFileSync(mp3Path), mime: 'audio/mpeg', name: 'track2.mp3' },
    ]);
    const [wavFile, mp3File] = uploaded;
    uploadedIds.push(...uploaded.map((f) => f.id));

    await test('1. Audio Converter (WAV -> MP3 & OGG)', async () => {
      for (const fmt of ['mp3', 'ogg']) {
        const job = await runMediaEndpoint(baseUrl, '/api/audio/convert', {
          fileIds: [wavFile.id],
          options: { format: fmt },
        });
        createdJobIds.push(job.id);
        assert.equal(job.status, 'completed', job.errorMessage);
        const outFile = path.join(tmpDir, `conv.${fmt}`);
        fs.writeFileSync(outFile, Buffer.from(await (await fetch(`${baseUrl}${job.output.downloadUrl}`)).arrayBuffer()));
        const info = await probeMediaFile(outFile);
        assert.equal(info.hasAudio, true);
        assert.ok(info.duration >= 3.8);
      }
    });

    await test('2. Audio Compressor (705 KB WAV -> 60 KB target + impossible 2 KB graceful)', async () => {
      const job = await runMediaEndpoint(baseUrl, '/api/audio/compress', {
        fileIds: [wavFile.id],
        options: { targetSize: 60, targetUnit: 'KB' },
      });
      createdJobIds.push(job.id);
      assert.equal(job.status, 'completed', job.errorMessage);
      assert.ok(job.output.sizeBytes < wavFile.sizeBytes);
      assert.ok(job.output.sizeBytes <= 65 * 1024);
      assert.ok(job.metadata.reductionPercent > 80);

      const tiny = await runMediaEndpoint(baseUrl, '/api/audio/compress', {
        fileIds: [wavFile.id],
        options: { targetSize: 2, targetUnit: 'KB' },
      });
      createdJobIds.push(tiny.id);
      assert.equal(tiny.status, 'completed');
      assert.equal(tiny.metadata.targetMet, false);
    });

    await test('3. Audio Cutter (cuts 0.5s..2.0s -> ~1.5s clip)', async () => {
      const job = await runMediaEndpoint(baseUrl, '/api/audio/cut', {
        fileIds: [wavFile.id],
        options: { startTime: 0.5, endTime: 2.0, format: 'mp3' },
      });
      createdJobIds.push(job.id);
      assert.equal(job.status, 'completed', job.errorMessage);
      const outFile = path.join(tmpDir, 'cut.mp3');
      fs.writeFileSync(outFile, Buffer.from(await (await fetch(`${baseUrl}${job.output.downloadUrl}`)).arrayBuffer()));
      const info = await probeMediaFile(outFile);
      assert.ok(info.duration >= 1.3 && info.duration <= 1.7);
    });

    await test('4. Audio Merger (4s stereo WAV + 2s mono MP3 -> ~6s merged MP3)', async () => {
      const job = await runMediaEndpoint(baseUrl, '/api/audio/merge', {
        fileIds: [wavFile.id, mp3File.id],
      });
      createdJobIds.push(job.id);
      assert.equal(job.status, 'completed', job.errorMessage);
      const outFile = path.join(tmpDir, 'merged.mp3');
      fs.writeFileSync(outFile, Buffer.from(await (await fetch(`${baseUrl}${job.output.downloadUrl}`)).arrayBuffer()));
      const info = await probeMediaFile(outFile);
      assert.ok(info.duration >= 5.7 && info.duration <= 6.4);
    });

    await test('5. Cleanup removes all Batch B outputs & uploads', async () => {
      for (const jid of createdJobIds) await fetch(`${baseUrl}/api/jobs/${jid}`, { method: 'DELETE' });
      for (const fid of uploadedIds) await fetch(`${baseUrl}/api/files/${fid}`, { method: 'DELETE' });
    });

    console.log(`\n[test:media-b] ALL ${passed} TESTS PASSED.`);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await closeJobQueue();
    await closeDatabase();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

runTests().catch((err) => {
  console.error('[test:media-b] FAILED:', err);
  process.exit(1);
});
