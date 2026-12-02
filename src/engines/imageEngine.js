import JSZip from 'jszip';
import { getBaseName, loadImageElement } from './fileUtils';

const EXT_MAP = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

function renderToCanvas(img, targetW, targetH, mimeType) {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(targetW));
  canvas.height = Math.max(1, Math.round(targetH));
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  if (mimeType === 'image/jpeg') {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas;
}

export async function processSingleImage(
  file,
  { width = null, height = null, quality = 0.82, format = 'auto', suffix = 'processed' } = {}
) {
  const { img, width: origW, height: origH, url } = await loadImageElement(file);
  try {
    const outW = width && width > 0 ? width : origW;
    const outH = height && height > 0 ? height : origH;

    let mimeType = format;
    if (format === 'auto') {
      mimeType =
        file.type === 'image/png' || file.type === 'image/webp' || file.type === 'image/jpeg'
          ? file.type
          : 'image/jpeg';
    }

    const canvas = renderToCanvas(img, outW, outH, mimeType);
    const blob = await new Promise((resolve, reject) => {
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error('Browser failed to encode image format.'))),
        mimeType,
        mimeType === 'image/png' ? undefined : quality
      );
    });

    const previewUrl = canvas.toDataURL(mimeType, Math.min(quality, 0.85));
    const ext = EXT_MAP[mimeType] || 'jpg';
    const filename = `${getBaseName(file.name)}-${suffix}.${ext}`;

    return {
      blob,
      filename,
      previewUrl,
      width: canvas.width,
      height: canvas.height,
      originalWidth: origW,
      originalHeight: origH,
      originalSize: file.size,
      outputSize: blob.size,
      mimeType,
    };
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function batchProcessImages(files, options = {}) {
  const results = [];
  for (const file of files) {
    const res = await processSingleImage(file, options);
    results.push(res);
  }

  if (results.length === 1) {
    const r = results[0];
    const diff = r.originalSize - r.outputSize;
    const pct = r.originalSize > 0 ? ((diff / r.originalSize) * 100).toFixed(1) : '0';
    return {
      blob: r.blob,
      filename: r.filename,
      results,
      summary:
        diff >= 0
          ? `Processed ${r.width}×${r.height}px (${pct}% smaller than original).`
          : `Encoded to ${r.width}×${r.height}px (${EXT_MAP[r.mimeType]?.toUpperCase()}).`,
    };
  }

  const zip = new JSZip();
  results.forEach((r) => zip.file(r.filename, r.blob));
  const zipBlob = await zip.generateAsync({ type: 'blob' });
  const totalOrig = results.reduce((s, r) => s + r.originalSize, 0);
  const totalOut = results.reduce((s, r) => s + r.outputSize, 0);
  const pct = totalOrig > 0 ? (((totalOrig - totalOut) / totalOrig) * 100).toFixed(1) : '0';

  return {
    blob: zipBlob,
    filename: `toolora-images-${options.suffix || 'batch'}.zip`,
    results,
    summary: `Processed ${results.length} images into ZIP archive (${pct}% net size delta).`,
  };
}
