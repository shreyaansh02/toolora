/**
 * Audio & Video Batch A Real-File Integration Tests:
 * 1. FFprobe media inspection
 * 2. Video to Audio (POST /api/video-to-audio -> MP3, WAV, M4A + trim)
 * 3. Audio to Video (POST /api/audio-to-video -> Image background + Solid Colour)
 * 4. Silent video error handling + temp file cleanup
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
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
  assert.equal(createRes.status, 202, `Create failed (${endpoint}): ${await createRes.clone().text()}`);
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
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'toolora-media-a-'));
  const app = await createApp({ enableScheduler: false });
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  console.log(`[test:media-a] Test server listening on ${baseUrl}`);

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
    // Generate real synthetic 3s MP4 video with audio, 3s silent MP4, 2.5s MP3 audio, and cover PNG
    const videoPath = path.join(tmpDir, 'sample-video.mp4');
    const silentPath = path.join(tmpDir, 'silent-video.mp4');
    const audioPath = path.join(tmpDir, 'sample-audio.mp3');

    await runFfmpeg([
      '-f', 'lavfi', '-i', 'testsrc=duration=3:size=640x360:rate=24',
      '-f', 'lavfi', '-i', 'sine=frequency=440:duration=3',
      '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', videoPath,
    ]);
    await runFfmpeg([
      '-f', 'lavfi', '-i', 'color=c=blue:s=320x240:d=2:r=24',
      '-c:v', 'libx264', '-pix_fmt', 'yuv420p', silentPath,
    ]);
    await runFfmpeg([
      '-f', 'lavfi', '-i', 'sine=frequency=523:duration=2.5',
      '-c:a', 'libmp3lame', '-b:a', '192k', audioPath,
    ]);

    const coverPng = await sharp({
      create: { width: 800, height: 600, channels: 3, background: { r: 37, g: 99, b: 235 } },
    })
      .png()
      .toBuffer();

    const uploaded = await uploadFiles(baseUrl, [
      { buffer: fs.readFileSync(videoPath), mime: 'video/mp4', name: 'clip.mp4' },
      { buffer: fs.readFileSync(silentPath), mime: 'video/mp4', name: 'silent.mp4' },
      { buffer: fs.readFileSync(audioPath), mime: 'audio/mpeg', name: 'song.mp3' },
      { buffer: coverPng, mime: 'image/png', name: 'cover.png' },
    ]);
    const [videoFile, silentFile, audioFile, coverFile] = uploaded;
    uploadedIds.push(...uploaded.map((f) => f.id));

    await test('1. GET /api/media/:fileId/probe detects video duration, resolution & audio', async () => {
      const res = await fetch(`${baseUrl}/api/media/${videoFile.id}/probe`);
      assert.equal(res.status, 200);
      const data = await res.json();
      assert.equal(data.hasVideo, true);
      assert.equal(data.hasAudio, true);
      assert.equal(data.video.width, 640);
      assert.equal(data.video.height, 360);
      assert.ok(data.duration >= 2.8);
    });

    await test('2. Video to Audio (MP3 + WAV + trim 0.5s..2.0s)', async () => {
      const jobMp3 = await runMediaEndpoint(baseUrl, '/api/video-to-audio', {
        fileIds: [videoFile.id],
        options: { format: 'mp3', quality: 'standard' },
      });
      createdJobIds.push(jobMp3.id);
      assert.equal(jobMp3.status, 'completed', jobMp3.errorMessage);
      const dl = await fetch(`${baseUrl}${jobMp3.output.downloadUrl}`);
      assert.equal(dl.status, 200);
      const outMp3 = path.join(tmpDir, 'out.mp3');
      fs.writeFileSync(outMp3, Buffer.from(await dl.arrayBuffer()));
      const probeMp3 = await probeMediaFile(outMp3);
      assert.equal(probeMp3.hasAudio, true);
      assert.equal(probeMp3.hasVideo, false);
      assert.ok(probeMp3.duration >= 2.8);

      const jobTrim = await runMediaEndpoint(baseUrl, '/api/video-to-audio', {
        fileIds: [videoFile.id],
        options: { format: 'wav', startTime: 0.5, endTime: 2.0 },
      });
      createdJobIds.push(jobTrim.id);
      assert.equal(jobTrim.status, 'completed', jobTrim.errorMessage);
      const outWav = path.join(tmpDir, 'out.wav');
      fs.writeFileSync(outWav, Buffer.from(await (await fetch(`${baseUrl}${jobTrim.output.downloadUrl}`)).arrayBuffer()));
      const probeWav = await probeMediaFile(outWav);
      assert.ok(probeWav.duration >= 1.3 && probeWav.duration <= 1.7);
    });

    await test('3. Video to Audio rejects silent video with clear friendly message', async () => {
      const jobSilent = await runMediaEndpoint(baseUrl, '/api/video-to-audio', {
        fileIds: [silentFile.id],
        options: { format: 'mp3' },
      });
      createdJobIds.push(jobSilent.id);
      assert.equal(jobSilent.status, 'failed');
      assert.ok(jobSilent.errorMessage.toLowerCase().includes('audio track'));
    });

    await test('4. Audio to Video (Image background -> playable 1280x720 MP4)', async () => {
      const jobImg = await runMediaEndpoint(baseUrl, '/api/audio-to-video', {
        fileIds: [audioFile.id, coverFile.id],
        options: { backgroundType: 'image' },
      });
      createdJobIds.push(jobImg.id);
      assert.equal(jobImg.status, 'completed', jobImg.errorMessage);
      const outMp4 = path.join(tmpDir, 'img-video.mp4');
      fs.writeFileSync(outMp4, Buffer.from(await (await fetch(`${baseUrl}${jobImg.output.downloadUrl}`)).arrayBuffer()));
      const probe = await probeMediaFile(outMp4);
      assert.equal(probe.hasVideo, true);
      assert.equal(probe.hasAudio, true);
      assert.equal(probe.video.width, 1280);
      assert.equal(probe.video.height, 720);
      assert.ok(probe.duration >= 2.3);
    });

    await test('5. Audio to Video (Solid Colour background -> playable MP4)', async () => {
      const jobCol = await runMediaEndpoint(baseUrl, '/api/audio-to-video', {
        fileIds: [audioFile.id],
        options: { backgroundType: 'color', backgroundColor: '#2563eb' },
      });
      createdJobIds.push(jobCol.id);
      assert.equal(jobCol.status, 'completed', jobCol.errorMessage);
      const outMp4 = path.join(tmpDir, 'color-video.mp4');
      fs.writeFileSync(outMp4, Buffer.from(await (await fetch(`${baseUrl}${jobCol.output.downloadUrl}`)).arrayBuffer()));
      const probe = await probeMediaFile(outMp4);
      assert.equal(probe.hasVideo, true);
      assert.equal(probe.hasAudio, true);
      assert.ok(probe.duration >= 2.3);
    });

    await test('6. Cleanup removes all test job outputs & uploads', async () => {
      for (const jid of createdJobIds) {
        const r = await fetch(`${baseUrl}/api/jobs/${jid}`, { method: 'DELETE' });
        assert.equal(r.status, 200);
      }
      for (const fid of uploadedIds) {
        const r = await fetch(`${baseUrl}/api/files/${fid}`, { method: 'DELETE' });
        assert.equal(r.status, 200);
      }
    });

    console.log(`\n[test:media-a] ALL ${passed} TESTS PASSED.`);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await closeJobQueue();
    await closeDatabase();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

runTests().catch((err) => {
  console.error('[test:media-a] FAILED:', err);
  process.exit(1);
});
