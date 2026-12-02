// Client-side document, academic text, and Web Audio WAV trimming utilities

export function csvToJson(csvText) {
  const lines = csvText
    .replace(/\r\n/g, '\n')
    .split('\n')
    .filter((l) => l.trim().length > 0);
  if (lines.length < 2) {
    throw new Error('CSV must include a header row and at least one data row.');
  }

  const parseLine = (line) => {
    const values = [];
    let current = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"' && line[i + 1] === '"') {
        current += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = !inQuotes;
      } else if (ch === ',' && !inQuotes) {
        values.push(current.trim());
        current = '';
      } else {
        current += ch;
      }
    }
    values.push(current.trim());
    return values;
  };

  const headers = parseLine(lines[0]);
  const rows = lines.slice(1).map((line) => {
    const cols = parseLine(line);
    const obj = {};
    headers.forEach((h, idx) => {
      const val = cols[idx] ?? '';
      obj[h] = val !== '' && !Number.isNaN(Number(val)) ? Number(val) : val;
    });
    return obj;
  });

  return JSON.stringify(rows, null, 2);
}

export function jsonToCsv(jsonText) {
  const parsed = JSON.parse(jsonText);
  const rows = Array.isArray(parsed) ? parsed : [parsed];
  if (rows.length === 0 || typeof rows[0] !== 'object') {
    throw new Error('JSON must be an object or array of objects.');
  }
  const headers = Array.from(new Set(rows.flatMap((r) => Object.keys(r || {}))));
  const escape = (v) => {
    const s = v === null || v === undefined ? '' : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const csvLines = [
    headers.map(escape).join(','),
    ...rows.map((r) => headers.map((h) => escape(r?.[h])).join(',')),
  ];
  return csvLines.join('\n');
}

export function sanitizeBibtex(rawBib) {
  const entries = rawBib
    .split(/(?=@\w+\s*\{)/g)
    .map((e) => e.trim())
    .filter(Boolean);

  const seenKeys = new Set();
  const cleaned = [];
  let duplicatesRemoved = 0;

  for (const entry of entries) {
    const keyMatch = entry.match(/^@(\w+)\s*\{\s*([^,\s]+)\s*,/i);
    if (!keyMatch) {
      cleaned.push(entry);
      continue;
    }
    const type = keyMatch[1].toLowerCase();
    const key = keyMatch[2].trim();
    if (seenKeys.has(key.toLowerCase())) {
      duplicatesRemoved++;
      continue;
    }
    seenKeys.add(key.toLowerCase());

    const normalized = entry
      .replace(/^@\w+/i, `@${type}`)
      .replace(/\s+\n/g, '\n')
      .replace(/\t/g, '  ')
      .replace(/,\s*\}/g, '\n}');
    cleaned.push(normalized);
  }

  return {
    output: cleaned.join('\n\n'),
    entryCount: cleaned.length,
    duplicatesRemoved,
  };
}

export function dehyphenateText(rawText) {
  // Rejoin words broken across PDF columns with trailing hyphens, preserve paragraph breaks
  const rejoined = rawText
    .replace(/\r\n/g, '\n')
    .replace(/([A-Za-z])-\s*\n\s*([a-z])/g, '$1$2')
    .replace(/(?<!\n)\n(?!\n)/g, ' ')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  return rejoined;
}

// Encode AudioBuffer slice into uncompressed 16-bit PCM WAV Blob
function encodeWav(audioBuffer, startSec, endSec) {
  const sampleRate = audioBuffer.sampleRate;
  const numChannels = audioBuffer.numberOfChannels;
  const startSample = Math.max(0, Math.floor(startSec * sampleRate));
  const endSample = Math.min(audioBuffer.length, Math.floor(endSec * sampleRate));
  const frameCount = Math.max(1, endSample - startSample);

  const buffer = new ArrayBuffer(44 + frameCount * numChannels * 2);
  const view = new DataView(buffer);

  const writeStr = (offset, str) => {
    for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i));
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + frameCount * numChannels * 2, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * numChannels * 2, true);
  view.setUint16(32, numChannels * 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, frameCount * numChannels * 2, true);

  const channels = [];
  for (let ch = 0; ch < numChannels; ch++) {
    channels.push(audioBuffer.getChannelData(ch));
  }

  let offset = 44;
  for (let i = 0; i < frameCount; i++) {
    for (let ch = 0; ch < numChannels; ch++) {
      const sample = Math.max(-1, Math.min(1, channels[ch][startSample + i]));
      view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
      offset += 2;
    }
  }

  return new Blob([buffer], { type: 'audio/wav' });
}

export async function decodeAudioFile(file) {
  const ctx = new (window.AudioContext || window.webkitAudioContext)();
  try {
    const arrayBuffer = await file.arrayBuffer();
    const audioBuffer = await ctx.decodeAudioData(arrayBuffer);
    // Extract 120 downsampled peaks for waveform display
    const channelData = audioBuffer.getChannelData(0);
    const bars = 100;
    const blockSize = Math.max(1, Math.floor(channelData.length / bars));
    const peaks = [];
    for (let i = 0; i < bars; i++) {
      let max = 0;
      const start = i * blockSize;
      for (let j = 0; j < blockSize && start + j < channelData.length; j += 8) {
        const v = Math.abs(channelData[start + j]);
        if (v > max) max = v;
      }
      peaks.push(Math.max(0.06, max));
    }
    return {
      duration: audioBuffer.duration,
      sampleRate: audioBuffer.sampleRate,
      channels: audioBuffer.numberOfChannels,
      peaks,
      audioBuffer,
    };
  } finally {
    ctx.close();
  }
}

export async function trimAudioToWav(file, startSec, endSec) {
  const decoded = await decodeAudioFile(file);
  if (endSec <= startSec) {
    throw new Error('End time must be greater than start time.');
  }
  const wavBlob = encodeWav(decoded.audioBuffer, startSec, endSec);
  const base = file.name.replace(/\.[^.]+$/, '');
  return {
    blob: wavBlob,
    filename: `${base}-trimmed.wav`,
    summary: `Trimmed ${(endSec - startSec).toFixed(2)}s clip (${decoded.sampleRate} Hz, ${decoded.channels}ch PCM WAV).`,
  };
}
