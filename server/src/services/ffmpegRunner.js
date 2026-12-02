import { spawn } from 'node:child_process';
import fs from 'node:fs';
import ffmpegStatic from 'ffmpeg-static';
import ffprobeStatic from 'ffprobe-static';

export function resolveFfmpegBin() {
  if (process.env.FFMPEG_BIN && fs.existsSync(process.env.FFMPEG_BIN)) {
    return process.env.FFMPEG_BIN;
  }
  return ffmpegStatic || 'ffmpeg';
}

export function resolveFfprobeBin() {
  if (process.env.FFPROBE_BIN && fs.existsSync(process.env.FFPROBE_BIN)) {
    return process.env.FFPROBE_BIN;
  }
  return ffprobeStatic?.path || 'ffprobe';
}

/**
 * Inspects any audio/video/image file via FFprobe (shell-free spawn).
 * Returns normalized format, duration, streams, resolution, and audio presence.
 */
export function probeMediaFile(filePath, { timeoutMs = 20000 } = {}) {
  return new Promise((resolve, reject) => {
    const args = [
      '-v', 'quiet',
      '-print_format', 'json',
      '-show_format',
      '-show_streams',
      filePath,
    ];

    const child = spawn(resolveFfprobeBin(), args, { windowsHide: true });
    let stdout = '';
    let stderr = '';
    let settled = false;

    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        child.kill('SIGKILL');
        reject(new Error('Media inspection timed out.'));
      }
    }, timeoutMs);

    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk) => {
      stdout += chunk;
    });
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (chunk) => {
      stderr += chunk;
    });

    child.on('error', (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(new Error(`Unable to inspect media file: ${err.message}`));
    });

    child.on('close', (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);

      if (code !== 0 || !stdout.trim()) {
        reject(new Error('This file could not be read as a valid audio or video file.'));
        return;
      }

      try {
        const raw = JSON.parse(stdout);
        const streams = Array.isArray(raw.streams) ? raw.streams : [];
        const videoStream = streams.find((s) => s.codec_type === 'video' && s.disposition?.attached_pic !== 1);
        const audioStream = streams.find((s) => s.codec_type === 'audio');
        const duration = Number(raw.format?.duration || videoStream?.duration || audioStream?.duration || 0);

        resolve({
          formatName: raw.format?.format_name || 'unknown',
          duration: Number.isFinite(duration) ? duration : 0,
          sizeBytes: Number(raw.format?.size || 0),
          bitRate: Number(raw.format?.bit_rate || 0),
          hasVideo: Boolean(videoStream),
          hasAudio: Boolean(audioStream),
          video: videoStream
            ? {
                width: Number(videoStream.width || 0),
                height: Number(videoStream.height || 0),
                codec: videoStream.codec_name || 'unknown',
              }
            : null,
          audio: audioStream
            ? {
                codec: audioStream.codec_name || 'unknown',
                channels: Number(audioStream.channels || 2),
                sampleRate: Number(audioStream.sample_rate || 44100),
              }
            : null,
        });
      } catch {
        reject(new Error('Failed to read media file information.'));
      }
    });
  });
}

/**
 * Runs FFmpeg safely with an argument array (never via shell) and streams progress 0..99%.
 */
export function runFfmpeg(args, { durationSec = 0, onProgress, timeoutMs = 10 * 60 * 1000 } = {}) {
  return new Promise((resolve, reject) => {
    const fullArgs = ['-hide_banner', '-nostdin', '-y', '-progress', 'pipe:1', '-nostats', ...args];
    const child = spawn(resolveFfmpegBin(), fullArgs, { windowsHide: true });

    let stdoutBuf = '';
    let stderrTail = '';
    let settled = false;

    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        child.kill('SIGKILL');
        const err = new Error('Processing took too long and was stopped automatically.');
        err.code = 'PROCESSING_TIMEOUT';
        reject(err);
      }
    }, timeoutMs);

    const handleLine = (line) => {
      if (!durationSec || durationSec <= 0 || typeof onProgress !== 'function') return;
      if (line.startsWith('out_time_us=')) {
        const us = Number(line.slice('out_time_us='.length).trim());
        if (Number.isFinite(us) && us >= 0) {
          const sec = us / 1_000_000;
          const pct = Math.max(5, Math.min(95, Math.round((sec / durationSec) * 90) + 5));
          Promise.resolve(onProgress(pct)).catch(() => {});
        }
      }
    };

    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk) => {
      stdoutBuf += chunk;
      let idx;
      while ((idx = stdoutBuf.indexOf('\n')) !== -1) {
        handleLine(stdoutBuf.slice(0, idx).trim());
        stdoutBuf = stdoutBuf.slice(idx + 1);
      }
    });

    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (chunk) => {
      stderrTail = (stderrTail + chunk).slice(-4000);
    });

    child.on('error', (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(new Error(`Media processor failed to start: ${err.message}`));
    });

    child.on('close', (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (code === 0) {
        resolve({ stderr: stderrTail });
      } else {
        // Never leak internal server paths in user-facing error messages
        const err = new Error('Unable to convert this media file. Please verify the file is not corrupted and try again.');
        err.code = 'MEDIA_PROCESSING_FAILED';
        err.detail = stderrTail;
        reject(err);
      }
    });
  });
}
