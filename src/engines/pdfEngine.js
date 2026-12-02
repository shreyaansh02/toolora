import { PDFDocument, StandardFonts, degrees, rgb } from 'pdf-lib';
import JSZip from 'jszip';
import { getBaseName } from './fileUtils';

let pdfjsLibPromise = null;

async function getPdfJs() {
  if (!pdfjsLibPromise) {
    pdfjsLibPromise = (async () => {
      const pdfjs = await import('pdfjs-dist');
      try {
        const workerUrl = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default;
        pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
      } catch {
        // Fallback if worker bundling differs
      }
      return pdfjs;
    })();
  }
  return pdfjsLibPromise;
}

export async function getPdfInfo(file) {
  const bytes = await file.arrayBuffer();
  const pdfDoc = await PDFDocument.load(bytes, { ignoreEncryption: true });
  return {
    pageCount: pdfDoc.getPageCount(),
    title: pdfDoc.getTitle() || '',
    author: pdfDoc.getAuthor() || '',
    subject: pdfDoc.getSubject() || '',
    creator: pdfDoc.getCreator() || '',
    producer: pdfDoc.getProducer() || '',
    keywords: pdfDoc.getKeywords() || '',
  };
}

export async function renderPdfThumbnails(file, { scale = 0.45, maxPages = 60 } = {}) {
  try {
    const pdfjs = await getPdfJs();
    const data = new Uint8Array(await file.arrayBuffer());
    const loadingTask = pdfjs.getDocument({ data });
    const pdf = await loadingTask.promise;
    const total = Math.min(pdf.numPages, maxPages);
    const thumbnails = [];

    for (let pageNum = 1; pageNum <= total; pageNum++) {
      const page = await pdf.getPage(pageNum);
      const viewport = page.getViewport({ scale });
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.floor(viewport.width));
      canvas.height = Math.max(1, Math.floor(viewport.height));
      const ctx = canvas.getContext('2d');
      await page.render({ canvasContext: ctx, viewport }).promise;
      thumbnails.push({
        pageNumber: pageNum,
        dataUrl: canvas.toDataURL('image/jpeg', 0.78),
        width: Math.round(viewport.width),
        height: Math.round(viewport.height),
      });
    }

    return { pageCount: pdf.numPages, thumbnails, rendered: true };
  } catch {
    // Graceful fallback using pdf-lib page count when canvas rendering isn't possible
    const info = await getPdfInfo(file);
    const thumbnails = Array.from({ length: info.pageCount }, (_, i) => ({
      pageNumber: i + 1,
      dataUrl: null,
      width: 140,
      height: 198,
    }));
    return { pageCount: info.pageCount, thumbnails, rendered: false };
  }
}

export async function mergePdfs(files, outputName = 'toolora-merged.pdf') {
  const merged = await PDFDocument.create();
  let totalPages = 0;

  for (const file of files) {
    const bytes = await file.arrayBuffer();
    const doc = await PDFDocument.load(bytes, { ignoreEncryption: true });
    const indices = doc.getPageIndices();
    const copiedPages = await merged.copyPages(doc, indices);
    copiedPages.forEach((p) => merged.addPage(p));
    totalPages += copiedPages.length;
  }

  const outBytes = await merged.save({ useObjectStreams: true });
  const blob = new Blob([outBytes], { type: 'application/pdf' });
  return {
    blob,
    filename: outputName.endsWith('.pdf') ? outputName : `${outputName}.pdf`,
    summary: `Merged ${files.length} PDF files (${totalPages} total pages).`,
    stats: { pages: totalPages },
  };
}

export async function compressPdf(file, { stripMetadata = true } = {}) {
  const bytes = await file.arrayBuffer();
  const srcDoc = await PDFDocument.load(bytes, { ignoreEncryption: true });
  // Copy pages into a fresh PDFDocument to eliminate incremental updates & orphaned objects
  const cleanDoc = await PDFDocument.create();
  const copied = await cleanDoc.copyPages(srcDoc, srcDoc.getPageIndices());
  copied.forEach((p) => cleanDoc.addPage(p));

  if (!stripMetadata) {
    if (srcDoc.getTitle()) cleanDoc.setTitle(srcDoc.getTitle());
    if (srcDoc.getAuthor()) cleanDoc.setAuthor(srcDoc.getAuthor());
  } else {
    cleanDoc.setTitle('');
    cleanDoc.setAuthor('');
    cleanDoc.setSubject('');
    cleanDoc.setProducer('Toolora Local Sandbox');
    cleanDoc.setCreator('');
  }

  const outBytes = await cleanDoc.save({
    useObjectStreams: true,
    addDefaultPage: false,
    objectsPerTick: 100,
  });

  const blob = new Blob([outBytes], { type: 'application/pdf' });
  const savedBytes = file.size - blob.size;
  const pct = file.size > 0 ? ((savedBytes / file.size) * 100).toFixed(1) : '0.0';

  return {
    blob,
    filename: `${getBaseName(file.name)}-compressed.pdf`,
    summary:
      savedBytes > 0
        ? `Rebuilt PDF object streams & pruned unused references (${pct}% smaller).`
        : 'Rebuilt PDF object streams cleanly (this PDF was already tightly compressed).',
    stats: {
      pages: cleanDoc.getPageCount(),
      originalSize: file.size,
      outputSize: blob.size,
      savedBytes,
    },
  };
}

export async function stripPdfMetadata(file) {
  const bytes = await file.arrayBuffer();
  const doc = await PDFDocument.load(bytes, { ignoreEncryption: true });
  doc.setTitle('');
  doc.setAuthor('');
  doc.setSubject('');
  doc.setKeywords([]);
  doc.setProducer('');
  doc.setCreator('');
  const outBytes = await doc.save({ useObjectStreams: true });
  const blob = new Blob([outBytes], { type: 'application/pdf' });
  return {
    blob,
    filename: `${getBaseName(file.name)}-sanitized.pdf`,
    summary: `Cleared Title, Author, Subject, Keywords, Creator, and Producer metadata across ${doc.getPageCount()} pages.`,
  };
}

export function parsePageRanges(rangeStr, totalPages) {
  if (!rangeStr || !rangeStr.trim()) {
    return Array.from({ length: totalPages }, (_, i) => i + 1);
  }
  const result = new Set();
  const parts = rangeStr.split(',').map((s) => s.trim()).filter(Boolean);
  for (const part of parts) {
    if (part.includes('-')) {
      const [startRaw, endRaw] = part.split('-').map((n) => parseInt(n.trim(), 10));
      if (!Number.isNaN(startRaw) && !Number.isNaN(endRaw)) {
        const start = Math.max(1, Math.min(startRaw, totalPages));
        const end = Math.max(1, Math.min(endRaw, totalPages));
        const step = start <= end ? 1 : -1;
        for (let p = start; step > 0 ? p <= end : p >= end; p += step) {
          result.add(p);
        }
      }
    } else {
      const num = parseInt(part, 10);
      if (!Number.isNaN(num) && num >= 1 && num <= totalPages) {
        result.add(num);
      }
    }
  }
  return Array.from(result).sort((a, b) => a - b);
}

export async function splitPdf(file, { mode = 'range', rangeText = '1' } = {}) {
  const bytes = await file.arrayBuffer();
  const srcDoc = await PDFDocument.load(bytes, { ignoreEncryption: true });
  const totalPages = srcDoc.getPageCount();
  const base = getBaseName(file.name);

  if (mode === 'all') {
    const zip = new JSZip();
    for (let i = 0; i < totalPages; i++) {
      const single = await PDFDocument.create();
      const [page] = await single.copyPages(srcDoc, [i]);
      single.addPage(page);
      const out = await single.save({ useObjectStreams: true });
      zip.file(`${base}-page-${String(i + 1).padStart(3, '0')}.pdf`, out);
    }
    const zipBlob = await zip.generateAsync({ type: 'blob' });
    return {
      blob: zipBlob,
      filename: `${base}-split-pages.zip`,
      summary: `Split into ${totalPages} standalone PDF files bundled in a ZIP archive.`,
    };
  }

  const selectedPages = parsePageRanges(rangeText, totalPages);
  if (selectedPages.length === 0) {
    throw new Error(`No valid pages found in range "${rangeText}" (document has ${totalPages} pages).`);
  }

  const outDoc = await PDFDocument.create();
  const copied = await outDoc.copyPages(
    srcDoc,
    selectedPages.map((p) => p - 1)
  );
  copied.forEach((p) => outDoc.addPage(p));
  const outBytes = await outDoc.save({ useObjectStreams: true });
  const blob = new Blob([outBytes], { type: 'application/pdf' });

  return {
    blob,
    filename: `${base}-pages-${selectedPages[0]}-${selectedPages[selectedPages.length - 1]}.pdf`,
    summary: `Extracted ${selectedPages.length} page(s) (${selectedPages.join(', ')}) from ${totalPages} total pages.`,
  };
}

export async function removePdfPages(file, pagesToRemove = []) {
  const bytes = await file.arrayBuffer();
  const srcDoc = await PDFDocument.load(bytes, { ignoreEncryption: true });
  const total = srcDoc.getPageCount();
  const removeSet = new Set(pagesToRemove);
  const keepIndices = [];
  for (let i = 0; i < total; i++) {
    if (!removeSet.has(i + 1)) keepIndices.push(i);
  }
  if (keepIndices.length === 0) {
    throw new Error('Cannot remove every page from the document. Keep at least 1 page.');
  }

  const outDoc = await PDFDocument.create();
  const copied = await outDoc.copyPages(srcDoc, keepIndices);
  copied.forEach((p) => outDoc.addPage(p));
  const outBytes = await outDoc.save({ useObjectStreams: true });
  const blob = new Blob([outBytes], { type: 'application/pdf' });

  return {
    blob,
    filename: `${getBaseName(file.name)}-pruned.pdf`,
    summary: `Removed ${pagesToRemove.length} page(s). ${keepIndices.length} page(s) remain.`,
  };
}

export async function reorderPdfPages(file, pagePlan = []) {
  // pagePlan: Array<{ pageNumber: number, rotation: number }>
  const bytes = await file.arrayBuffer();
  const srcDoc = await PDFDocument.load(bytes, { ignoreEncryption: true });
  const outDoc = await PDFDocument.create();

  for (const item of pagePlan) {
    const [copied] = await outDoc.copyPages(srcDoc, [item.pageNumber - 1]);
    if (item.rotation && item.rotation % 360 !== 0) {
      const current = copied.getRotation().angle;
      copied.setRotation(degrees((current + item.rotation) % 360));
    }
    outDoc.addPage(copied);
  }

  const outBytes = await outDoc.save({ useObjectStreams: true });
  const blob = new Blob([outBytes], { type: 'application/pdf' });
  return {
    blob,
    filename: `${getBaseName(file.name)}-reordered.pdf`,
    summary: `Rebuilt PDF with ${pagePlan.length} pages in custom sequence and orientation.`,
  };
}

export async function addImageToPdf(
  pdfFile,
  imageFile,
  { pageNumber = 1, position = 'bottom-right', scalePercent = 25, opacity = 0.9 } = {}
) {
  const pdfBytes = await pdfFile.arrayBuffer();
  const pdfDoc = await PDFDocument.load(pdfBytes, { ignoreEncryption: true });
  const totalPages = pdfDoc.getPageCount();
  const targetIdx = Math.max(0, Math.min(pageNumber - 1, totalPages - 1));
  const page = pdfDoc.getPage(targetIdx);

  // Convert image via Canvas if WebP/non-JPEG/PNG so pdf-lib always embeds cleanly
  let imgBytes;
  let embeddedImage;
  const isPng = imageFile.type === 'image/png' || imageFile.name.toLowerCase().endsWith('.png');
  const isJpg =
    imageFile.type === 'image/jpeg' || /\.(jpe?g)$/i.test(imageFile.name.toLowerCase());

  if (isPng) {
    imgBytes = await imageFile.arrayBuffer();
    embeddedImage = await pdfDoc.embedPng(imgBytes);
  } else if (isJpg) {
    imgBytes = await imageFile.arrayBuffer();
    embeddedImage = await pdfDoc.embedJpg(imgBytes);
  } else {
    const bmp = await createImageBitmap(imageFile);
    const canvas = document.createElement('canvas');
    canvas.width = bmp.width;
    canvas.height = bmp.height;
    canvas.getContext('2d').drawImage(bmp, 0, 0);
    const pngBlob = await new Promise((res) => canvas.toBlob(res, 'image/png'));
    embeddedImage = await pdfDoc.embedPng(await pngBlob.arrayBuffer());
  }

  const { width: pageW, height: pageH } = page.getSize();
  const targetW = (pageW * scalePercent) / 100;
  const ratio = embeddedImage.height / embeddedImage.width;
  const targetH = targetW * ratio;
  const margin = 36;

  let x = margin;
  let y = margin;
  if (position === 'bottom-right') {
    x = pageW - targetW - margin;
    y = margin;
  } else if (position === 'top-right') {
    x = pageW - targetW - margin;
    y = pageH - targetH - margin;
  } else if (position === 'top-left') {
    x = margin;
    y = pageH - targetH - margin;
  } else if (position === 'center') {
    x = (pageW - targetW) / 2;
    y = (pageH - targetH) / 2;
  }

  page.drawImage(embeddedImage, {
    x,
    y,
    width: targetW,
    height: targetH,
    opacity: Math.max(0.05, Math.min(1, opacity)),
  });

  const outBytes = await pdfDoc.save({ useObjectStreams: true });
  const blob = new Blob([outBytes], { type: 'application/pdf' });
  return {
    blob,
    filename: `${getBaseName(pdfFile.name)}-stamped.pdf`,
    summary: `Embedded "${imageFile.name}" onto page ${targetIdx + 1} (${position}, ${scalePercent}% width).`,
  };
}

export async function imagesToPdf(files, { pageSize = 'a4', margin = 24 } = {}) {
  const pdfDoc = await PDFDocument.create();

  for (const file of files) {
    let embedded;
    const isPng = file.type === 'image/png' || file.name.toLowerCase().endsWith('.png');
    const isJpg = file.type === 'image/jpeg' || /\.(jpe?g)$/i.test(file.name.toLowerCase());

    if (isPng) {
      embedded = await pdfDoc.embedPng(await file.arrayBuffer());
    } else if (isJpg) {
      embedded = await pdfDoc.embedJpg(await file.arrayBuffer());
    } else {
      const bmp = await createImageBitmap(file);
      const canvas = document.createElement('canvas');
      canvas.width = bmp.width;
      canvas.height = bmp.height;
      canvas.getContext('2d').drawImage(bmp, 0, 0);
      const jpgBlob = await new Promise((res) => canvas.toBlob(res, 'image/jpeg', 0.92));
      embedded = await pdfDoc.embedJpg(await jpgBlob.arrayBuffer());
    }

    let pageW;
    let pageH;
    if (pageSize === 'fit') {
      pageW = embedded.width + margin * 2;
      pageH = embedded.height + margin * 2;
    } else if (pageSize === 'letter') {
      pageW = 612;
      pageH = 792;
    } else {
      // A4
      pageW = 595.28;
      pageH = 841.89;
    }

    const page = pdfDoc.addPage([pageW, pageH]);
    const availW = Math.max(10, pageW - margin * 2);
    const availH = Math.max(10, pageH - margin * 2);
    const scale = Math.min(availW / embedded.width, availH / embedded.height, 1);
    const drawW = embedded.width * scale;
    const drawH = embedded.height * scale;

    page.drawImage(embedded, {
      x: (pageW - drawW) / 2,
      y: (pageH - drawH) / 2,
      width: drawW,
      height: drawH,
    });
  }

  const outBytes = await pdfDoc.save({ useObjectStreams: true });
  const blob = new Blob([outBytes], { type: 'application/pdf' });
  const baseName = files.length === 1 ? getBaseName(files[0].name) : 'toolora-images';
  return {
    blob,
    filename: `${baseName}.pdf`,
    summary: `Converted ${files.length} image(s) into a ${files.length}-page PDF (${pageSize.toUpperCase()}).`,
  };
}

export async function pdfToImages(file, { format = 'image/jpeg', scale = 2, quality = 0.92 } = {}) {
  const pdfjs = await getPdfJs();
  const data = new Uint8Array(await file.arrayBuffer());
  const pdf = await pdfjs.getDocument({ data }).promise;
  const ext = format === 'image/png' ? 'png' : 'jpg';
  const base = getBaseName(file.name);
  const outputs = [];

  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i);
    const viewport = page.getViewport({ scale });
    const canvas = document.createElement('canvas');
    canvas.width = Math.floor(viewport.width);
    canvas.height = Math.floor(viewport.height);
    const ctx = canvas.getContext('2d');
    await page.render({ canvasContext: ctx, viewport }).promise;
    const blob = await new Promise((res) => canvas.toBlob(res, format, quality));
    const previewUrl = canvas.toDataURL(format, 0.8);
    outputs.push({
      pageNumber: i,
      blob,
      filename: `${base}-page-${String(i).padStart(3, '0')}.${ext}`,
      previewUrl,
      width: canvas.width,
      height: canvas.height,
    });
  }

  if (outputs.length === 1) {
    return {
      blob: outputs[0].blob,
      filename: outputs[0].filename,
      previewImages: outputs,
      summary: `Rendered 1 page to ${ext.toUpperCase()} (${outputs[0].width}×${outputs[0].height}px).`,
    };
  }

  const zip = new JSZip();
  outputs.forEach((item) => zip.file(item.filename, item.blob));
  const zipBlob = await zip.generateAsync({ type: 'blob' });
  return {
    blob: zipBlob,
    filename: `${base}-pages-${ext}.zip`,
    previewImages: outputs,
    summary: `Rendered ${outputs.length} PDF pages to ${ext.toUpperCase()} bundled in a ZIP archive.`,
  };
}

export async function textToPdf(text, title = 'Toolora Document') {
  const pdfDoc = await PDFDocument.create();
  const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const boldFont = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const pageW = 595.28;
  const pageH = 841.89;
  const margin = 50;
  const maxWidth = pageW - margin * 2;
  const fontSize = 11;
  const lineHeight = 16;

  // Sanitize characters unsupported by WinAnsi StandardFonts
  const safeText = (text || '').replace(/[^\x09\x0A\x0D\x20-\x7E\xA0-\xFF]/g, '?');
  const safeTitle = (title || 'Document').replace(/[^\x20-\x7E\xA0-\xFF]/g, '');

  let page = pdfDoc.addPage([pageW, pageH]);
  let cursorY = pageH - margin;

  page.drawText(safeTitle, {
    x: margin,
    y: cursorY,
    size: 16,
    font: boldFont,
    color: rgb(0.07, 0.1, 0.18),
  });
  cursorY -= 28;

  const paragraphs = safeText.split(/\r?\n/);

  for (const para of paragraphs) {
    if (!para.trim()) {
      cursorY -= lineHeight * 0.75;
      if (cursorY < margin + lineHeight) {
        page = pdfDoc.addPage([pageW, pageH]);
        cursorY = pageH - margin;
      }
      continue;
    }

    const words = para.split(/\s+/);
    let line = '';

    for (const word of words) {
      const testLine = line ? `${line} ${word}` : word;
      const width = font.widthOfTextAtSize(testLine, fontSize);
      if (width > maxWidth && line) {
        page.drawText(line, { x: margin, y: cursorY, size: fontSize, font, color: rgb(0.15, 0.18, 0.25) });
        cursorY -= lineHeight;
        if (cursorY < margin + lineHeight) {
          page = pdfDoc.addPage([pageW, pageH]);
          cursorY = pageH - margin;
        }
        line = word;
      } else {
        line = testLine;
      }
    }

    if (line) {
      page.drawText(line, { x: margin, y: cursorY, size: fontSize, font, color: rgb(0.15, 0.18, 0.25) });
      cursorY -= lineHeight;
      if (cursorY < margin + lineHeight) {
        page = pdfDoc.addPage([pageW, pageH]);
        cursorY = pageH - margin;
      }
    }
  }

  const outBytes = await pdfDoc.save({ useObjectStreams: true });
  const blob = new Blob([outBytes], { type: 'application/pdf' });
  return {
    blob,
    filename: `${getBaseName(safeTitle).replace(/\s+/g, '-').toLowerCase() || 'document'}.pdf`,
    summary: `Generated ${pdfDoc.getPageCount()}-page A4 PDF locally.`,
  };
}
