import fs from 'node:fs';
import path from 'node:path';
import archiver from 'archiver';
import sharp from 'sharp';
import { config } from '../config/env.js';
import { registerJobHandler } from './jobProcessor.js';

const FORMAT_MAP = {
  jpeg: { ext: 'jpg', mime: 'image/jpeg' },
  jpg: { ext: 'jpg', mime: 'image/jpeg' },
  'image/jpeg': { ext: 'jpg', mime: 'image/jpeg' },
  png: { ext: 'png', mime: 'image/png' },
  'image/png': { ext: 'png', mime: 'image/png' },
  webp: { ext: 'webp', mime: 'image/webp' },
  'image/webp': { ext: 'webp', mime: 'image/webp' },
  avif: { ext: 'avif', mime: 'image/avif' },
  'image/avif': { ext: 'avif', mime: 'image/avif' },
  tiff: { ext: 'tiff', mime: 'image/tiff' },
  'image/tiff': { ext: 'tiff', mime: 'image/tiff' },
};

function safeBaseName(originalName = 'image') {
  const base = path.basename(originalName, path.extname(originalName));
  return base.replace(/[^a-zA-Z0-9._-]+/g, '-').replace(/^[-._]+|[-._]+$/g, '').slice(0, 80) || 'image';
}

function resolveTargetFormat(requested, sourceMetaFormat) {
  if (requested && requested !== 'auto') {
    const key = String(requested).toLowerCase();
    if (!FORMAT_MAP[key]) {
      throw new Error(`Unsupported target image format: "${requested}".`);
    }
    return {
      sharpFormat: key.replace('image/', '').replace('jpg', 'jpeg'),
      ...FORMAT_MAP[key],
    };
  }
  const src = (sourceMetaFormat || 'jpeg').toLowerCase();
  const normalized = FORMAT_MAP[src] ? src : 'jpeg';
  return {
    sharpFormat: normalized === 'jpg' ? 'jpeg' : normalized,
    ...FORMAT_MAP[normalized],
  };
}

function applyEncoder(pipeline, sharpFormat, { quality = 82, lossless = false } = {}) {
  const q = Math.max(10, Math.min(100, Math.round(Number(quality) || 82)));
  if (sharpFormat === 'jpeg') {
    return pipeline.flatten({ background: '#ffffff' }).jpeg({
      quality: q,
      mozjpeg: true,
      progressive: true,
    });
  }
  if (sharpFormat === 'png') {
    return pipeline.png({
      compressionLevel: 9,
      adaptiveFiltering: true,
      palette: !lossless && q < 95,
      quality: q,
    });
  }
  if (sharpFormat === 'webp') {
    return pipeline.webp({
      quality: q,
      lossless: Boolean(lossless),
      effort: 4,
    });
  }
  if (sharpFormat === 'avif') {
    return pipeline.avif({
      quality: Math.max(20, Math.min(90, q)),
      lossless: Boolean(lossless),
      effort: 3,
    });
  }
  if (sharpFormat === 'tiff') {
    return pipeline.tiff({ quality: q, compression: 'lzw' });
  }
  return pipeline.jpeg({ quality: q, mozjpeg: true });
}

function assertAllImages(inputFiles) {
  if (!inputFiles || inputFiles.length === 0) {
    throw new Error('Select at least one image file.');
  }
  for (const f of inputFiles) {
    if (!f.detectedMime?.startsWith('image/')) {
      throw new Error(`"${f.originalName}" is not a valid image file (detected: ${f.detectedMime}).`);
    }
  }
}

async function packageOutputs({ jobId, renderedItems, zipBaseName, summary, extraMeta = {} }) {
  if (renderedItems.length === 1) {
    const item = renderedItems[0];
    const outputPath = path.join(config.paths.outputs, `${jobId}-${item.filename}`);
    fs.writeFileSync(outputPath, item.buffer);
    return {
      outputName: item.filename,
      outputPath,
      outputMime: item.mime,
      summary,
      metadata: {
        imageCount: 1,
        width: item.width,
        height: item.height,
        originalSize: item.originalSize,
        outputSize: item.buffer.length,
        ...extraMeta,
      },
    };
  }

  const outputName = `${zipBaseName}.zip`;
  const outputPath = path.join(config.paths.outputs, `${jobId}-${outputName}`);
  await new Promise((resolve, reject) => {
    const outStream = fs.createWriteStream(outputPath);
    const archive = archiver('zip', { zlib: { level: 5 } });
    outStream.on('close', resolve);
    outStream.on('error', reject);
    archive.on('error', reject);
    archive.pipe(outStream);

    const used = new Map();
    for (const item of renderedItems) {
      let name = item.filename;
      const count = used.get(name) || 0;
      if (count > 0) {
        const ext = path.extname(name);
        name = `${path.basename(name, ext)}-${count + 1}${ext}`;
      }
      used.set(item.filename, count + 1);
      archive.append(item.buffer, { name });
    }
    archive.finalize();
  });

  const totalOrig = renderedItems.reduce((s, r) => s + r.originalSize, 0);
  const totalOut = renderedItems.reduce((s, r) => s + r.buffer.length, 0);
  return {
    outputName,
    outputPath,
    outputMime: 'application/zip',
    summary,
    metadata: {
      imageCount: renderedItems.length,
      originalSize: totalOrig,
      outputSize: totalOut,
      files: renderedItems.map((r) => ({
        filename: r.filename,
        width: r.width,
        height: r.height,
        originalSize: r.originalSize,
        outputSize: r.buffer.length,
      })),
      ...extraMeta,
    },
  };
}

export async function inspectImageFile(filePath) {
  const meta = await sharp(filePath).metadata();
  return {
    width: meta.width || 0,
    height: meta.height || 0,
    format: meta.format || 'unknown',
    space: meta.space || 'unknown',
    channels: meta.channels || 0,
    hasAlpha: Boolean(meta.hasAlpha),
    orientation: meta.orientation || 1,
    hasExif: Boolean(meta.exif && meta.exif.length > 0),
    hasIcc: Boolean(meta.icc && meta.icc.length > 0),
    hasXmp: Boolean(meta.xmp && meta.xmp.length > 0),
    hasIptc: Boolean(meta.iptc && meta.iptc.length > 0),
  };
}

export function registerImageHandlers() {
  // 1. Image Compressor
  registerJobHandler('image-compressor', async ({ jobId, inputFiles, options, reportProgress }) => {
    assertAllImages(inputFiles);
    const quality = Number(options?.quality ?? 80);
    const requestedFormat = options?.format || 'auto';
    const items = [];

    for (let i = 0; i < inputFiles.length; i++) {
      const f = inputFiles[i];
      await reportProgress(
        10 + Math.round((80 * i) / inputFiles.length),
        `Compressing ${f.originalName} (${i + 1}/${inputFiles.length})`
      );
      const meta = await sharp(f.filePath).metadata();
      const target = resolveTargetFormat(requestedFormat, meta.format);
      const pipeline = applyEncoder(sharp(f.filePath).rotate(), target.sharpFormat, { quality });
      const { data, info } = await pipeline.toBuffer({ resolveWithObject: true });

      items.push({
        buffer: data,
        filename: `${safeBaseName(f.originalName)}-compressed.${target.ext}`,
        mime: target.mime,
        width: info.width,
        height: info.height,
        originalSize: f.sizeBytes,
      });
    }

    const totalOrig = items.reduce((s, r) => s + r.originalSize, 0);
    const totalOut = items.reduce((s, r) => s + r.buffer.length, 0);
    const deltaPct = totalOrig > 0 ? (((totalOrig - totalOut) / totalOrig) * 100).toFixed(1) : '0.0';
    const summary =
      totalOut < totalOrig
        ? `Compressed ${items.length} image(s) via Sharp (${deltaPct}% smaller).`
        : `Encoded ${items.length} image(s) at quality ${quality}% via Sharp.`;

    return packageOutputs({
      jobId,
      renderedItems: items,
      zipBaseName: 'toolora-compressed-images',
      summary,
      extraMeta: { quality },
    });
  });

  // 2. Image Resizer (Lanczos3)
  registerJobHandler('image-resizer', async ({ jobId, inputFiles, options, reportProgress }) => {
    assertAllImages(inputFiles);
    const width = options?.width ? Math.max(1, Math.min(16000, Math.round(Number(options.width)))) : null;
    const height = options?.height ? Math.max(1, Math.min(16000, Math.round(Number(options.height)))) : null;
    if (!width && !height) {
      throw new Error('Provide a target width, height, or both.');
    }
    const fit = ['inside', 'cover', 'fill', 'contain'].includes(options?.fit) ? options.fit : 'fill';
    const quality = Number(options?.quality ?? 88);
    const requestedFormat = options?.format || 'auto';
    const items = [];

    for (let i = 0; i < inputFiles.length; i++) {
      const f = inputFiles[i];
      await reportProgress(
        10 + Math.round((80 * i) / inputFiles.length),
        `Resizing ${f.originalName} (${i + 1}/${inputFiles.length})`
      );
      const meta = await sharp(f.filePath).metadata();
      const target = resolveTargetFormat(requestedFormat, meta.format);
      const resized = sharp(f.filePath).rotate().resize({
        width: width || undefined,
        height: height || undefined,
        fit,
        kernel: sharp.kernel.lanczos3,
      });
      const { data, info } = await applyEncoder(resized, target.sharpFormat, { quality }).toBuffer({
        resolveWithObject: true,
      });

      items.push({
        buffer: data,
        filename: `${safeBaseName(f.originalName)}-${info.width}x${info.height}.${target.ext}`,
        mime: target.mime,
        width: info.width,
        height: info.height,
        originalSize: f.sizeBytes,
      });
    }

    const dimLabel =
      items.length === 1 ? `${items[0].width}×${items[0].height}px` : `${width || 'auto'}×${height || 'auto'}px`;
    return packageOutputs({
      jobId,
      renderedItems: items,
      zipBaseName: 'toolora-resized-images',
      summary: `Resized ${items.length} image(s) to ${dimLabel} using Lanczos3 resampling.`,
      extraMeta: { fit },
    });
  });

  // 3. WebP / AVIF / Format Converter
  registerJobHandler('webp-converter', async ({ jobId, inputFiles, options, reportProgress }) => {
    assertAllImages(inputFiles);
    const requestedFormat = options?.format && options.format !== 'auto' ? options.format : 'webp';
    const quality = Number(options?.quality ?? 85);
    const lossless = Boolean(options?.lossless);
    const items = [];

    for (let i = 0; i < inputFiles.length; i++) {
      const f = inputFiles[i];
      await reportProgress(
        10 + Math.round((80 * i) / inputFiles.length),
        `Converting ${f.originalName} (${i + 1}/${inputFiles.length})`
      );
      const meta = await sharp(f.filePath).metadata();
      const target = resolveTargetFormat(requestedFormat, meta.format);
      const { data, info } = await applyEncoder(sharp(f.filePath).rotate(), target.sharpFormat, {
        quality,
        lossless,
      }).toBuffer({ resolveWithObject: true });

      items.push({
        buffer: data,
        filename: `${safeBaseName(f.originalName)}.${target.ext}`,
        mime: target.mime,
        width: info.width,
        height: info.height,
        originalSize: f.sizeBytes,
      });
    }

    return packageOutputs({
      jobId,
      renderedItems: items,
      zipBaseName: `toolora-converted-${items[0].filename.split('.').pop()}`,
      summary: `Converted ${items.length} image(s) to ${items[0].filename.split('.').pop().toUpperCase()}.`,
      extraMeta: { targetFormat: requestedFormat, lossless },
    });
  });

  // 4. EXIF Metadata Stripper
  registerJobHandler('exif-stripper', async ({ jobId, inputFiles, reportProgress }) => {
    assertAllImages(inputFiles);
    const items = [];
    let strippedExifCount = 0;

    for (let i = 0; i < inputFiles.length; i++) {
      const f = inputFiles[i];
      await reportProgress(
        10 + Math.round((80 * i) / inputFiles.length),
        `Stripping metadata from ${f.originalName} (${i + 1}/${inputFiles.length})`
      );
      const meta = await sharp(f.filePath).metadata();
      const hadMeta = Boolean(meta.exif || meta.xmp || meta.iptc);
      if (hadMeta) strippedExifCount += 1;

      const target = resolveTargetFormat('auto', meta.format);
      // .rotate() bakes EXIF orientation into pixels; omitting .withMetadata() strips EXIF/XMP/IPTC
      const { data, info } = await applyEncoder(sharp(f.filePath).rotate(), target.sharpFormat, {
        quality: 95,
      }).toBuffer({ resolveWithObject: true });

      items.push({
        buffer: data,
        filename: `${safeBaseName(f.originalName)}-clean.${target.ext}`,
        mime: target.mime,
        width: info.width,
        height: info.height,
        originalSize: f.sizeBytes,
      });
    }

    return packageOutputs({
      jobId,
      renderedItems: items,
      zipBaseName: 'toolora-exif-cleaned',
      summary: `Sanitized ${items.length} image(s); stripped EXIF/GPS/XMP metadata (${strippedExifCount} had embedded tags).`,
      extraMeta: { strippedExifCount, metadataStripped: true },
    });
  });
}
