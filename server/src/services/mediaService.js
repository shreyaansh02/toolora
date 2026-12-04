import fs from 'node:fs';
import path from 'node:path';
import { config } from '../config/env.js';
import { registerJobHandler } from './jobProcessor.js';
import { probeMediaFile, runFfmpeg } from './ffmpegRunner.js';

const AUDIO_FORMATS = {
  mp3: { ext: 'mp3', mime: 'audio/mpeg', codecArgs: (q) => ['-c:a', 'libmp3lame', '-b:a', q === 'high' ? '256k' : q === 'small' ? '128k' : '192k'] },
  wav: { ext: 'wav', mime: 'audio/wav', codecArgs: () => ['-c:a', 'pcm_s16le'] },
  aac: { ext: 'aac', mime: 'audio/aac', codecArgs: (q) => ['-c:a', 'aac', '-b:a', q === 'high' ? '256k' : q === 'small' ? '128k' : '192k'] },
  m4a: { ext: 'm4a', mime: 'audio/mp4', codecArgs: (q) => ['-c:a', 'aac', '-b:a', q === 'high' ? '256k' : q === 'small' ? '128k' : '192k', '-movflags', '+faststart'] },
  flac: { ext: 'flac', mime: 'audio/flac', codecArgs: () => ['-c:a', 'flac'] },
  ogg: { ext: 'ogg', mime: 'audio/ogg', codecArgs: (q) => ['-c:a', 'libvorbis', '-q:a', q === 'high' ? '7' : q === 'small' ? '3' : '5'] },
};

export function safeMediaBase(originalName = 'media') {
  const base = path.basename(originalName, path.extname(originalName));
  return base.replace(/[^a-zA-Z0-9._-]+/g, '-').replace(/^[-._]+|[-._]+$/g, '').slice(0, 80) || 'media';
}

function parseOptionalTime(val) {
  if (val === undefined || val === null || val === '') return null;
  const str = String(val).trim();
  if (!str) return null;
  // Support mm:ss or hh:mm:ss or plain seconds
  if (str.includes(':')) {
    const parts = str.split(':').map((p) => Number(p));
    if (parts.some((n) => !Number.isFinite(n) || n < 0)) {
      throw new Error(`Invalid time format: "${val}".`);
    }
    if (parts.length === 2) return parts[0] * 60 + parts[1];
    if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
    throw new Error(`Invalid time format: "${val}".`);
  }
  const num = Number(str);
  if (!Number.isFinite(num) || num < 0) {
    throw new Error(`Invalid time value: "${val}".`);
  }
  return num;
}

export function registerMediaHandlers() {
  // 1. Video to Audio (POST /api/video-to-audio)
  registerJobHandler('video-to-audio', async ({ jobId, inputFiles, options, reportProgress }) => {
    if (!inputFiles || inputFiles.length < 1) {
      throw new Error('Please upload a video file first.');
    }
    const videoFile = inputFiles[0];
    const formatKey = String(options?.format || 'mp3').toLowerCase();
    const fmt = AUDIO_FORMATS[formatKey];
    if (!fmt || !['mp3', 'wav', 'aac', 'm4a'].includes(formatKey)) {
      throw new Error('Please choose MP3, WAV, AAC, or M4A as the output format.');
    }
    const quality = ['high', 'standard', 'small'].includes(options?.quality) ? options.quality : 'standard';

    await reportProgress(10, 'Checking video file');
    const info = await probeMediaFile(videoFile.filePath);
    if (!info.hasAudio) {
      throw new Error('This video does not contain an audio track.');
    }

    const startSec = parseOptionalTime(options?.startTime);
    const endSec = parseOptionalTime(options?.endTime);
    if (startSec !== null && endSec !== null && endSec <= startSec) {
      throw new Error('End time must be greater than start time.');
    }
    if (startSec !== null && info.duration > 0 && startSec >= info.duration) {
      throw new Error('Start time is beyond the end of the video.');
    }

    const expectedDur =
      endSec !== null
        ? Math.max(0.1, Math.min(endSec, info.duration || endSec) - (startSec || 0))
        : Math.max(0.1, (info.duration || 10) - (startSec || 0));

    const outputName = `${safeMediaBase(videoFile.originalName)}.${fmt.ext}`;
    const outputPath = path.join(config.paths.outputs, `${jobId}-${outputName}`);

    const args = [];
    if (startSec !== null && startSec > 0) args.push('-ss', String(startSec));
    args.push('-i', videoFile.filePath);
    if (endSec !== null) {
      const clipDur = Math.max(0.1, endSec - (startSec || 0));
      args.push('-t', String(clipDur));
    }
    args.push('-vn', ...fmt.codecArgs(quality), outputPath);

    await reportProgress(20, 'Extracting audio');
    await runFfmpeg(args, {
      durationSec: expectedDur,
      onProgress: (pct) => reportProgress(pct, 'Extracting audio'),
    });

    const outInfo = await probeMediaFile(outputPath);
    return {
      outputName,
      outputPath,
      outputMime: fmt.mime,
      summary: `Extracted ${fmt.ext.toUpperCase()} audio from ${videoFile.originalName}.`,
      metadata: {
        originalName: videoFile.originalName,
        originalSize: videoFile.sizeBytes,
        duration: Number(outInfo.duration.toFixed(2)),
        format: fmt.ext.toUpperCase(),
        previewKind: 'audio',
      },
    };
  });

  // 2. Audio to Video (POST /api/audio-to-video)
  registerJobHandler('audio-to-video', async ({ jobId, inputFiles, options, reportProgress }) => {
    if (!inputFiles || inputFiles.length < 1) {
      throw new Error('Please upload an audio file first.');
    }

    const audioFile =
      inputFiles.find((f) => f.detectedMime?.startsWith('audio/')) || inputFiles[0];
    const imageFile = inputFiles.find(
      (f) => f.id !== audioFile.id && f.detectedMime?.startsWith('image/')
    );

    const backgroundType = options?.backgroundType === 'color' ? 'color' : 'image';
    if (backgroundType === 'image' && !imageFile) {
      throw new Error('Please upload a background image or switch to Solid Colour.');
    }

    const rawColor = String(options?.backgroundColor || '#1e293b').trim();
    if (backgroundType === 'color' && !/^#[0-9a-fA-F]{6}$/.test(rawColor)) {
      throw new Error('Please choose a valid background colour.');
    }

    await reportProgress(10, 'Checking audio duration');
    const audioInfo = await probeMediaFile(audioFile.filePath);
    if (!audioInfo.hasAudio || audioInfo.duration <= 0) {
      throw new Error('The uploaded file does not contain valid audio.');
    }

    const outputName = `${safeMediaBase(audioFile.originalName)}.mp4`;
    const outputPath = path.join(config.paths.outputs, `${jobId}-${outputName}`);

    const args = [];
    if (backgroundType === 'image') {
      args.push(
        '-loop', '1',
        '-framerate', '2',
        '-i', imageFile.filePath,
        '-i', audioFile.filePath,
        '-vf', 'scale=1280:720:force_original_aspect_ratio=decrease,pad=1280:720:(ow-iw)/2:(oh-ih)/2:color=black,format=yuv420p',
        '-c:v', 'libx264',
        '-tune', 'stillimage',
        '-preset', 'veryfast',
        '-crf', '22',
        '-c:a', 'aac',
        '-b:a', '192k',
        '-shortest',
        '-movflags', '+faststart',
        outputPath
      );
    } else {
      const hex = `0x${rawColor.slice(1)}`;
      args.push(
        '-f', 'lavfi',
        '-i', `color=c=${hex}:s=1280x720:r=2`,
        '-i', audioFile.filePath,
        '-vf', 'format=yuv420p',
        '-c:v', 'libx264',
        '-tune', 'stillimage',
        '-preset', 'veryfast',
        '-crf', '22',
        '-c:a', 'aac',
        '-b:a', '192k',
        '-shortest',
        '-movflags', '+faststart',
        outputPath
      );
    }

    await reportProgress(20, 'Creating MP4 video');
    await runFfmpeg(args, {
      durationSec: audioInfo.duration,
      onProgress: (pct) => reportProgress(pct, 'Creating video'),
    });

    const outInfo = await probeMediaFile(outputPath);
    return {
      outputName,
      outputPath,
      outputMime: 'video/mp4',
      summary: `Created MP4 video (${outInfo.duration.toFixed(1)}s) from ${audioFile.originalName}.`,
      metadata: {
        originalName: audioFile.originalName,
        originalSize: audioFile.sizeBytes,
        duration: Number(outInfo.duration.toFixed(2)),
        width: outInfo.video?.width || 1280,
        height: outInfo.video?.height || 720,
        previewKind: 'video',
      },
    };
  });

  // 3. Audio Converter (POST /api/audio/convert)
  registerJobHandler('audio-converter', async ({ jobId, inputFiles, options, reportProgress }) => {
    if (!inputFiles || inputFiles.length < 1) {
      throw new Error('Please upload an audio file first.');
    }
    const audioFile = inputFiles[0];
    const formatKey = String(options?.format || 'mp3').toLowerCase();
    const fmt = AUDIO_FORMATS[formatKey];
    if (!fmt) {
      throw new Error('Please choose MP3, WAV, AAC, M4A, FLAC, or OGG.');
    }

    await reportProgress(10, 'Checking audio file');
    const info = await probeMediaFile(audioFile.filePath);
    if (!info.hasAudio) {
      throw new Error('This file does not contain valid audio.');
    }

    const outputName = `${safeMediaBase(audioFile.originalName)}.${fmt.ext}`;
    const outputPath = path.join(config.paths.outputs, `${jobId}-${outputName}`);

    await reportProgress(20, `Converting to ${fmt.ext.toUpperCase()}`);
    await runFfmpeg(['-i', audioFile.filePath, '-vn', ...fmt.codecArgs('standard'), outputPath], {
      durationSec: info.duration,
      onProgress: (pct) => reportProgress(pct, `Converting to ${fmt.ext.toUpperCase()}`),
    });

    const outInfo = await probeMediaFile(outputPath);
    return {
      outputName,
      outputPath,
      outputMime: fmt.mime,
      summary: `Converted ${audioFile.originalName} to ${fmt.ext.toUpperCase()}.`,
      metadata: {
        originalName: audioFile.originalName,
        originalSize: audioFile.sizeBytes,
        duration: Number(outInfo.duration.toFixed(2)),
        format: fmt.ext.toUpperCase(),
        previewKind: 'audio',
      },
    };
  });

  // 4. Audio Compressor — Manual Target Size (POST /api/audio/compress)
  registerJobHandler('audio-compressor', async ({ jobId, inputFiles, options, reportProgress }) => {
    if (!inputFiles || inputFiles.length < 1) {
      throw new Error('Please upload an audio file first.');
    }
    const audioFile = inputFiles[0];
    const unit = String(options?.targetUnit || 'MB').toUpperCase();
    if (!['KB', 'MB'].includes(unit)) {
      throw new Error('Please choose KB or MB.');
    }
    const targetVal = Number(options?.targetSize);
    if (!Number.isFinite(targetVal) || targetVal <= 0) {
      throw new Error('Please enter a positive target file size.');
    }

    const targetBytes = Math.round(targetVal * (unit === 'KB' ? 1024 : 1024 * 1024));
    const requestedLabel = `${targetVal} ${unit}`;

    await reportProgress(10, 'Checking audio file');
    const info = await probeMediaFile(audioFile.filePath);
    if (!info.hasAudio || info.duration <= 0) {
      throw new Error('This file does not contain valid audio.');
    }

    const originalSize = audioFile.sizeBytes;
    const outputName = `${safeMediaBase(audioFile.originalName)}-compressed.mp3`;
    const outputPath = path.join(config.paths.outputs, `${jobId}-${outputName}`);

    // Compute exact bitrate to approach targetBytes with 6% container overhead safety margin
    const rawKbps = Math.floor(((targetBytes * 8) / info.duration / 1000) * 0.94);
    const clampedKbps = Math.max(24, Math.min(320, rawKbps));
    const channels = clampedKbps <= 64 ? '1' : String(Math.min(2, info.audio?.channels || 2));

    await reportProgress(25, 'Compressing audio');
    await runFfmpeg(
      ['-i', audioFile.filePath, '-vn', '-ac', channels, '-c:a', 'libmp3lame', '-b:a', `${clampedKbps}k`, outputPath],
      {
        durationSec: info.duration,
        onProgress: (pct) => reportProgress(pct, 'Compressing audio'),
      }
    );

    const outSize = fs.statSync(outputPath).size;
    const targetMet = outSize <= targetBytes * 1.05; // within 5% tolerance
    const reductionPct = originalSize > 0 ? Math.max(0, Number((((originalSize - outSize) / originalSize) * 100).toFixed(1))) : 0;
    const note = targetMet
      ? `Compressed audio to approach your ${requestedLabel} goal.`
      : `Requested ${requestedLabel} is smaller than the minimum playable size for this audio length. Delivered the smallest clear audio file achievable (${(outSize / 1024).toFixed(1)} KB).`;

    return {
      outputName,
      outputPath,
      outputMime: 'audio/mpeg',
      summary: reductionPct > 0 ? `Reduced audio size by ${reductionPct}%.` : note,
      metadata: {
        originalName: audioFile.originalName,
        originalSize,
        requestedSize: targetBytes,
        requestedLabel,
        outputSize: outSize,
        reductionPercent: reductionPct,
        targetMet,
        note,
        duration: Number(info.duration.toFixed(2)),
        previewKind: 'audio',
      },
    };
  });

  // 5. Audio Cutter (POST /api/audio/cut)
  registerJobHandler('audio-cutter', async ({ jobId, inputFiles, options, reportProgress }) => {
    if (!inputFiles || inputFiles.length < 1) {
      throw new Error('Please upload an audio file first.');
    }
    const audioFile = inputFiles[0];
    await reportProgress(10, 'Checking audio file');
    const info = await probeMediaFile(audioFile.filePath);
    if (!info.hasAudio || info.duration <= 0) {
      throw new Error('This file does not contain valid audio.');
    }

    const startSec = parseOptionalTime(options?.startTime) ?? 0;
    const endSec = parseOptionalTime(options?.endTime) ?? info.duration;
    if (endSec <= startSec) {
      throw new Error('End time must be greater than start time.');
    }
    if (startSec >= info.duration) {
      throw new Error('Start time is beyond the end of the audio.');
    }

    const clipDur = Math.max(0.1, Math.min(endSec, info.duration) - startSec);
    const formatKey = String(options?.format || 'mp3').toLowerCase();
    const fmt = AUDIO_FORMATS[formatKey] || AUDIO_FORMATS.mp3;
    const outputName = `${safeMediaBase(audioFile.originalName)}-cut.${fmt.ext}`;
    const outputPath = path.join(config.paths.outputs, `${jobId}-${outputName}`);

    await reportProgress(25, 'Cutting audio clip');
    await runFfmpeg(
      ['-ss', String(startSec), '-i', audioFile.filePath, '-t', String(clipDur), '-vn', ...fmt.codecArgs('high'), outputPath],
      {
        durationSec: clipDur,
        onProgress: (pct) => reportProgress(pct, 'Cutting audio clip'),
      }
    );

    const outInfo = await probeMediaFile(outputPath);
    return {
      outputName,
      outputPath,
      outputMime: fmt.mime,
      summary: `Cut ${outInfo.duration.toFixed(2)}s clip from ${audioFile.originalName}.`,
      metadata: {
        originalName: audioFile.originalName,
        originalSize: audioFile.sizeBytes,
        duration: Number(outInfo.duration.toFixed(2)),
        previewKind: 'audio',
      },
    };
  });

  // 6. Audio Merger with Per-Clip Waveform Trimming & Crossfade (POST /api/audio/merge)
  registerJobHandler('audio-merger', async ({ jobId, inputFiles, options = {}, reportProgress }) => {
    if (!inputFiles || inputFiles.length < 2) {
      throw new Error('Please upload at least 2 audio files to merge.');
    }

    const rawClips = Array.isArray(options.clips) ? options.clips : [];
    const crossfadeSec = Math.max(0, Math.min(5, Number(options.crossfadeSec) || 0));
    const fmtKey = String(options.format || 'mp3').toLowerCase();
    const fmtSpec =
      fmtKey === 'wav'
        ? { ext: 'wav', mime: 'audio/wav', codec: ['-c:a', 'pcm_s16le'] }
        : fmtKey === 'm4a'
        ? { ext: 'm4a', mime: 'audio/mp4', codec: ['-c:a', 'aac', '-b:a', '192k'] }
        : { ext: 'mp3', mime: 'audio/mpeg', codec: ['-c:a', 'libmp3lame', '-b:a', '192k'] };

    await reportProgress(10, 'Checking uploaded audio files');
    let totalDuration = 0;
    const resolvedClips = [];
    for (let idx = 0; idx < inputFiles.length; idx += 1) {
      const f = inputFiles[idx];
      const info = await probeMediaFile(f.filePath);
      if (!info.hasAudio) {
        throw new Error(`"${f.originalName}" does not contain valid audio.`);
      }
      const dur = info.duration || 0;
      const spec = rawClips[idx] || {};
      const hasCustomStart = spec.startTime !== undefined && spec.startTime !== null && spec.startTime !== '';
      const hasCustomEnd = spec.endTime !== undefined && spec.endTime !== null && spec.endTime !== '';
      const start = hasCustomStart ? Math.max(0, Math.min(dur, Number(spec.startTime) || 0)) : 0;
      const end = hasCustomEnd ? Math.max(0, Math.min(dur, Number(spec.endTime) || dur)) : dur;
      if (dur > 0 && end <= start + 0.05) {
        throw new Error(`Track #${idx + 1} ("${f.originalName}") end time must be after start time.`);
      }
      const trimmed = (hasCustomStart && start > 0.01) || (hasCustomEnd && dur > 0 && end < dur - 0.05);
      const clipDur = dur > 0 ? end - start : 0;
      resolvedClips.push({ start, end, trimmed, clipDur });
      totalDuration += clipDur;
    }

    const outputName = `toolora-merged-audio.${fmtSpec.ext}`;
    const outputPath = path.join(config.paths.outputs, `${jobId}-${outputName}`);

    // Normalize every input to 44.1kHz stereo (with optional per-clip atrim) before concat/crossfade
    const args = [];
    const filterParts = [];
    inputFiles.forEach((f, idx) => {
      args.push('-i', f.filePath);
      const clip = resolvedClips[idx];
      const trimFilter = clip.trimmed
        ? `atrim=start=${clip.start.toFixed(3)}:end=${clip.end.toFixed(3)},asetpts=PTS-STARTPTS,`
        : '';
      filterParts.push(`[${idx}:a]${trimFilter}aresample=44100,aformat=channel_layouts=stereo[a${idx}]`);
    });

    const canCrossfade =
      crossfadeSec > 0 && resolvedClips.every((c) => c.clipDur > crossfadeSec * 1.2);

    if (canCrossfade) {
      let prevLabel = '[a0]';
      for (let idx = 1; idx < inputFiles.length; idx += 1) {
        const outLabel = idx === inputFiles.length - 1 ? '[outa]' : `[cf${idx}]`;
        filterParts.push(
          `${prevLabel}[a${idx}]acrossfade=d=${crossfadeSec.toFixed(2)}:c1=tri:c2=tri${outLabel}`
        );
        prevLabel = outLabel;
      }
    } else {
      const concatInputs = inputFiles.map((_, idx) => `[a${idx}]`).join('');
      filterParts.push(`${concatInputs}concat=n=${inputFiles.length}:v=0:a=1[outa]`);
    }

    args.push('-filter_complex', filterParts.join(';'), '-map', '[outa]', ...fmtSpec.codec, outputPath);

    await reportProgress(25, `Trimming & merging ${inputFiles.length} audio tracks`);
    await runFfmpeg(args, {
      durationSec: Math.max(1, totalDuration),
      onProgress: (pct) => reportProgress(pct, 'Merging audio tracks'),
    });

    const outInfo = await probeMediaFile(outputPath);
    const trimmedCount = resolvedClips.filter((c) => c.trimmed).length;
    return {
      outputName,
      outputPath,
      outputMime: fmtSpec.mime,
      summary: `Merged ${inputFiles.length} audio tracks${
        trimmedCount > 0 ? ` (${trimmedCount} cropped)` : ''
      }${canCrossfade ? ` with ${crossfadeSec}s crossfade` : ''} (${outInfo.duration.toFixed(1)}s total).`,
      metadata: {
        fileCount: inputFiles.length,
        trimmedCount,
        crossfadeSec: canCrossfade ? crossfadeSec : 0,
        duration: Number(outInfo.duration.toFixed(2)),
        previewKind: 'audio',
      },
    };
  });

  // 7. Video Compressor — Manual Target Size (POST /api/video/compress)
  registerJobHandler('mp4-compressor', async ({ jobId, inputFiles, options, reportProgress }) => {
    if (!inputFiles || inputFiles.length < 1) {
      throw new Error('Please upload a video file first.');
    }
    const videoFile = inputFiles[0];
    const unit = String(options?.targetUnit || 'MB').toUpperCase();
    if (!['KB', 'MB', 'GB'].includes(unit)) {
      throw new Error('Please choose KB, MB, or GB.');
    }
    const targetVal = Number(options?.targetSize);
    if (!Number.isFinite(targetVal) || targetVal <= 0) {
      throw new Error('Please enter a positive target file size.');
    }

    const mult = unit === 'KB' ? 1024 : unit === 'MB' ? 1024 * 1024 : 1024 * 1024 * 1024;
    const targetBytes = Math.round(targetVal * mult);
    const requestedLabel = `${targetVal} ${unit}`;

    await reportProgress(10, 'Checking video file');
    const info = await probeMediaFile(videoFile.filePath);
    if (!info.hasVideo || info.duration <= 0) {
      throw new Error('This file does not contain valid video.');
    }

    const originalSize = videoFile.sizeBytes;
    const outputName = `${safeMediaBase(videoFile.originalName)}-compressed.mp4`;
    const outputPath = path.join(config.paths.outputs, `${jobId}-${outputName}`);

    // Never truncate video — compute target bitrate across full duration
    const totalKbps = Math.floor(((targetBytes * 8) / info.duration / 1000) * 0.9);
    const audioKbps = info.hasAudio ? (totalKbps < 350 ? 64 : totalKbps < 900 ? 96 : 128) : 0;
    const videoKbps = Math.max(120, Math.min(12000, totalKbps - audioKbps));

    const vfParts = [];
    if (videoKbps < 450 && (info.video?.height || 0) > 480) {
      vfParts.push('scale=-2:480');
    } else if (videoKbps < 1100 && (info.video?.height || 0) > 720) {
      vfParts.push('scale=-2:720');
    } else {
      vfParts.push('scale=trunc(iw/2)*2:trunc(ih/2)*2');
    }
    vfParts.push('format=yuv420p');

    const args = [
      '-i', videoFile.filePath,
      '-vf', vfParts.join(','),
      '-c:v', 'libx264',
      '-preset', 'veryfast',
      '-b:v', `${videoKbps}k`,
      '-maxrate', `${Math.round(videoKbps * 1.15)}k`,
      '-bufsize', `${Math.round(videoKbps * 2)}k`,
    ];
    if (info.hasAudio) {
      args.push('-c:a', 'aac', '-b:a', `${audioKbps}k`);
    } else {
      args.push('-an');
    }
    args.push('-movflags', '+faststart', outputPath);

    await reportProgress(20, 'Compressing video');
    await runFfmpeg(args, {
      durationSec: info.duration,
      onProgress: (pct) => reportProgress(pct, 'Compressing video'),
    });

    const outSize = fs.statSync(outputPath).size;
    const targetMet = outSize <= targetBytes * 1.1; // within 10% tolerance
    const reductionPct = originalSize > 0 ? Math.max(0, Number((((originalSize - outSize) / originalSize) * 100).toFixed(1))) : 0;
    const note = targetMet
      ? `Compressed video to approach your ${requestedLabel} goal while preserving full playback.`
      : `Requested ${requestedLabel} is below the minimum playable size for this video length. Delivered the smallest intact video achievable (${(outSize / 1024).toFixed(1)} KB).`;

    return {
      outputName,
      outputPath,
      outputMime: 'video/mp4',
      summary: reductionPct > 0 ? `Reduced video size by ${reductionPct}%.` : note,
      metadata: {
        originalName: videoFile.originalName,
        originalSize,
        requestedSize: targetBytes,
        requestedLabel,
        outputSize: outSize,
        reductionPercent: reductionPct,
        targetMet,
        note,
        duration: Number(info.duration.toFixed(2)),
        previewKind: 'video',
      },
    };
  });

  // 8. Video to GIF (POST /api/video/to-gif)
  registerJobHandler('gif-generator', async ({ jobId, inputFiles, options, reportProgress }) => {
    if (!inputFiles || inputFiles.length < 1) {
      throw new Error('Please upload a video file first.');
    }
    const videoFile = inputFiles[0];
    await reportProgress(10, 'Checking video file');
    const info = await probeMediaFile(videoFile.filePath);
    if (!info.hasVideo || info.duration <= 0) {
      throw new Error('This file does not contain valid video.');
    }

    const startSec = parseOptionalTime(options?.startTime) ?? 0;
    const defaultEnd = Math.min(info.duration, startSec + 10);
    const endSec = parseOptionalTime(options?.endTime) ?? defaultEnd;
    if (endSec <= startSec) {
      throw new Error('End time must be greater than start time.');
    }
    if (startSec >= info.duration) {
      throw new Error('Start time is beyond the end of the video.');
    }

    const clipDur = Math.max(0.2, Math.min(30, Math.min(endSec, info.duration) - startSec));
    const fps = Math.max(5, Math.min(20, Math.round(Number(options?.fps) || 12)));
    const width = Math.max(200, Math.min(800, Math.round(Number(options?.width) || 480)));

    const outputName = `${safeMediaBase(videoFile.originalName)}.gif`;
    const outputPath = path.join(config.paths.outputs, `${jobId}-${outputName}`);

    const filter = `fps=${fps},scale=${width}:-1:flags=lanczos,split[s0][s1];[s0]palettegen=stats_mode=diff[p];[s1][p]paletteuse=dither=bayer:bayer_scale=3`;
    const args = [];
    if (startSec > 0) args.push('-ss', String(startSec));
    args.push('-t', String(clipDur), '-i', videoFile.filePath, '-vf', filter, '-loop', '0', outputPath);

    await reportProgress(25, 'Creating animated GIF');
    await runFfmpeg(args, {
      durationSec: clipDur,
      onProgress: (pct) => reportProgress(pct, 'Creating animated GIF'),
    });

    return {
      outputName,
      outputPath,
      outputMime: 'image/gif',
      summary: `Created ${clipDur.toFixed(1)}s animated GIF from ${videoFile.originalName}.`,
      metadata: {
        originalName: videoFile.originalName,
        originalSize: videoFile.sizeBytes,
        duration: Number(clipDur.toFixed(2)),
        previewKind: 'image',
      },
    };
  });

  // 9. Video Merger — handles incompatible formats/resolutions/silent tracks (POST /api/video/merge)
  registerJobHandler('video-merger', async ({ jobId, inputFiles, reportProgress }) => {
    if (!inputFiles || inputFiles.length < 2) {
      throw new Error('Please upload at least 2 videos to merge.');
    }

    await reportProgress(10, 'Checking uploaded videos');
    const probes = [];
    let totalDuration = 0;
    let anyAudio = false;
    for (const f of inputFiles) {
      const info = await probeMediaFile(f.filePath);
      if (!info.hasVideo) {
        throw new Error(`"${f.originalName}" does not contain valid video.`);
      }
      probes.push(info);
      totalDuration += info.duration || 0;
      if (info.hasAudio) anyAudio = true;
    }

    const targetW = 1280;
    const targetH = 720;
    const outputName = 'toolora-merged-video.mp4';
    const outputPath = path.join(config.paths.outputs, `${jobId}-${outputName}`);

    const args = [];
    const filterParts = [];
    const concatRefs = [];

    inputFiles.forEach((f, idx) => {
      args.push('-i', f.filePath);
      filterParts.push(
        `[${idx}:v]scale=${targetW}:${targetH}:force_original_aspect_ratio=decrease,pad=${targetW}:${targetH}:(ow-iw)/2:(oh-ih)/2:color=black,fps=30,format=yuv420p,setsar=1[v${idx}]`
      );
      if (anyAudio) {
        if (probes[idx].hasAudio) {
          filterParts.push(`[${idx}:a]aresample=44100,aformat=channel_layouts=stereo[a${idx}]`);
        } else {
          const dur = Math.max(0.1, probes[idx].duration || 1);
          filterParts.push(`anullsrc=r=44100:cl=stereo,atrim=0:${dur}[a${idx}]`);
        }
        concatRefs.push(`[v${idx}][a${idx}]`);
      } else {
        concatRefs.push(`[v${idx}]`);
      }
    });

    if (anyAudio) {
      filterParts.push(`${concatRefs.join('')}concat=n=${inputFiles.length}:v=1:a=1[outv][outa]`);
      args.push(
        '-filter_complex', filterParts.join(';'),
        '-map', '[outv]', '-map', '[outa]',
        '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23', '-pix_fmt', 'yuv420p',
        '-c:a', 'aac', '-b:a', '192k',
        '-movflags', '+faststart',
        outputPath
      );
    } else {
      filterParts.push(`${concatRefs.join('')}concat=n=${inputFiles.length}:v=1:a=0[outv]`);
      args.push(
        '-filter_complex', filterParts.join(';'),
        '-map', '[outv]',
        '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23', '-pix_fmt', 'yuv420p',
        '-movflags', '+faststart',
        outputPath
      );
    }

    await reportProgress(20, `Merging ${inputFiles.length} videos`);
    await runFfmpeg(args, {
      durationSec: totalDuration,
      onProgress: (pct) => reportProgress(pct, 'Merging videos'),
    });

    const outInfo = await probeMediaFile(outputPath);
    return {
      outputName,
      outputPath,
      outputMime: 'video/mp4',
      summary: `Merged ${inputFiles.length} videos into one MP4 (${outInfo.duration.toFixed(1)}s total).`,
      metadata: {
        fileCount: inputFiles.length,
        duration: Number(outInfo.duration.toFixed(2)),
        width: outInfo.video?.width || targetW,
        height: outInfo.video?.height || targetH,
        previewKind: 'video',
      },
    };
  });
}
