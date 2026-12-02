import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useWorkspace } from '../context/WorkspaceContext';
import {
  computeSha256,
  formatBytes,
  getFileExtension,
  inspectImageDimensions,
  isAudioFile,
  isImageFile,
  isPdfFile,
  triggerDownload,
} from '../engines/fileUtils';
import {
  getPdfInfo,
  stripPdfMetadata,
  textToPdf,
} from '../engines/pdfEngine';
import { batchProcessImages } from '../engines/imageEngine';
import {
  csvToJson,
  decodeAudioFile,
  dehyphenateText,
  jsonToCsv,
  sanitizeBibtex,
  trimAudioToWav,
} from '../engines/documentEngine';
import {
  createBackendJob,
  deleteBackendJob,
  fetchImageInspect,
  fetchPdfPreview,
  getBackendJobDownloadUrl,
  uploadFilesToBackend,
  waitForBackendJob,
} from '../services/apiClient';
import { ALL_TOOLS } from '../data/toolsCatalog';
import ReorderPdfGrid from './ReorderPdfGrid';
import InteractiveAudioWaveform from './InteractiveAudioWaveform';

const BACKEND_PDF_OPS = new Set([
  'jpg-to-pdf',
  'pdf-to-jpg',
  'merge-pdf',
  'split-pdf',
  'remove-pdf-pages',
  'reorder-pdf-pages',
  'rotate-pdf-pages',
  'add-images-to-pdf',
  'insert-images-into-pdf',
  'replace-pages-with-images',
  'compress-pdf',
  'pdf-metadata-inspector',
]);

const BACKEND_IMAGE_OPS = new Set([
  'image-compressor',
  'image-resizer',
  'webp-converter',
  'exif-stripper',
]);

const BACKEND_DOC_OPS = new Set([
  'pdf-to-word',
  'word-to-pdf',
  'excel-to-csv-pdf',
  'text-to-pdf',
  'csv-json-converter',
  'bibtex-sanitizer',
  'article-dehyphenator',
]);

const RESIZE_PRESETS = [
  { label: '1920 × 1080', width: 1920, height: 1080 },
  { label: '1280 × 720', width: 1280, height: 720 },
  { label: '1080 × 1080', width: 1080, height: 1080 },
  { label: '800 × 600', width: 800, height: 600 },
];

export default function ToolWorkspace({ tool }) {
  const effectiveId = tool.aliasOf || tool.id;
  const usesBackendPdf = BACKEND_PDF_OPS.has(effectiveId);
  const usesBackendImage = BACKEND_IMAGE_OPS.has(effectiveId);
  const usesBackendDoc = BACKEND_DOC_OPS.has(effectiveId);
  const usesBackendEngine = usesBackendPdf || usesBackendImage || usesBackendDoc;
  const { stagedFiles, backendHealth, recordOperation, showToast, setCloudModalProvider } =
    useWorkspace();
  const navigate = useNavigate();

  const [files, setFiles] = useState([]);
  const [secondaryImages, setSecondaryImages] = useState([]);
  const [isDragging, setIsDragging] = useState(false);
  const [uploadingLocal, setUploadingLocal] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [progress, setProgress] = useState(0);
  const [stageText, setStageText] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [result, setResult] = useState(null);

  // PDF inspection & interactive page-grid state
  const [pdfMeta, setPdfMeta] = useState(null);
  const [pdfPages, setPdfPages] = useState([]);
  const [originalPdfPages, setOriginalPdfPages] = useState([]);
  const [loadingPdfPages, setLoadingPdfPages] = useState(false);
  const [selectedPages, setSelectedPages] = useState(new Set());
  const [pageRotations, setPageRotations] = useState({});

  // PDF tool options
  const [splitMode, setSplitMode] = useState('range');
  const [splitRange, setSplitRange] = useState('1-2');
  const [splitEveryN, setSplitEveryN] = useState(1);
  const [targetSizeInput, setTargetSizeInput] = useState('');
  const [targetSizeUnit, setTargetSizeUnit] = useState('KB');
  const [mergedFilename, setMergedFilename] = useState('toolora-merged.pdf');

  // Add images as new pages options
  const [addPosition, setAddPosition] = useState('end');
  const [addAfterPage, setAddAfterPage] = useState(1);
  const [pdfPageSize, setPdfPageSize] = useState('a4');
  const [pdfMargin, setPdfMargin] = useState(24);

  // Insert image overlay into existing pages options
  const [stampPages, setStampPages] = useState('1');
  const [stampPosition, setStampPosition] = useState('bottom-right');
  const [stampScale, setStampScale] = useState(25);
  const [stampOpacity, setStampOpacity] = useState(90);

  // PDF to JPG options
  const [pdfExportFormat, setPdfExportFormat] = useState('jpg');
  const [pdfExportDpi, setPdfExportDpi] = useState(150);
  const [pdfExportPages, setPdfExportPages] = useState('');

  // Image tool options
  const [imageQuality, setImageQuality] = useState(85);
  const [imageFormat, setImageFormat] = useState(
    effectiveId === 'webp-converter' ? 'image/webp' : 'auto'
  );
  const [resizeWidth, setResizeWidth] = useState(1280);
  const [resizeHeight, setResizeHeight] = useState(720);
  const [lockAspect, setLockAspect] = useState(true);
  const [origAspect, setOrigAspect] = useState(16 / 9);
  const [origDims, setOrigDims] = useState(null);

  // Text / CSV / Excel / BibTeX / Dehyphenator state
  const [textInput, setTextInput] = useState('');
  const [textTitle, setTextTitle] = useState('Toolora Document');
  const [csvMode, setCsvMode] = useState('csv-to-json');
  const [excelFormat, setExcelFormat] = useState('csv');
  const [textOutput, setTextOutput] = useState('');

  // Audio trimmer state
  const [audioData, setAudioData] = useState(null);
  const [trimStart, setTrimStart] = useState(0);
  const [trimEnd, setTrimEnd] = useState(5);

  const fileInputRef = useRef(null);
  const secondaryInputRef = useRef(null);

  const needsPageGrid = [
    'remove-pdf-pages',
    'reorder-pdf-pages',
    'rotate-pdf-pages',
    'split-pdf',
    'replace-pages-with-images',
  ].includes(effectiveId);

  const needsSecondaryImages = [
    'add-images-to-pdf',
    'insert-images-into-pdf',
    'replace-pages-with-images',
  ].includes(effectiveId);

  const allowMultipleSecondaryImages =
    effectiveId === 'add-images-to-pdf' || effectiveId === 'replace-pages-with-images';

  // Reset workspace when switching tools & seed compatible staged files
  useEffect(() => {
    setResult(null);
    setErrorMsg('');
    setPdfMeta(null);
    setPdfPages([]);
    setSelectedPages(new Set());
    setPageRotations({});
    setAudioData(null);
    setSecondaryImages([]);
    setTextOutput('');
    setStageText('');
    setProgress(0);
    setImageFormat(effectiveId === 'webp-converter' ? 'image/webp' : 'auto');
    setPdfPageSize(
      ['add-images-to-pdf', 'replace-pages-with-images'].includes(effectiveId) ? 'match' : 'a4'
    );
    setPdfMargin(['add-images-to-pdf', 'replace-pages-with-images'].includes(effectiveId) ? 0 : 24);

    if (stagedFiles.length > 0) {
      const compatible = stagedFiles.filter((entry) => {
        const fakeFile = entry.file || { name: entry.name, type: entry.type };
        if (
          [
            'merge-pdf',
            'compress-pdf',
            'split-pdf',
            'remove-pdf-pages',
            'reorder-pdf-pages',
            'rotate-pdf-pages',
            'add-images-to-pdf',
            'insert-images-into-pdf',
            'replace-pages-with-images',
            'pdf-to-jpg',
            'pdf-metadata-inspector',
            'pdf-to-word',
          ].includes(effectiveId)
        ) {
          return isPdfFile(fakeFile);
        }
        if (
          [
            'jpg-to-pdf',
            'image-compressor',
            'image-resizer',
            'webp-converter',
            'exif-stripper',
          ].includes(effectiveId)
        ) {
          return isImageFile(fakeFile);
        }
        if (effectiveId === 'audio-trimmer') {
          return isAudioFile(fakeFile);
        }
        return false;
      });

      if (compatible.length > 0) {
        setFiles(tool.multiple ? compatible : [compatible[0]]);
      } else {
        setFiles([]);
      }
    } else {
      setFiles([]);
    }
  }, [tool.id, effectiveId, tool.multiple]);

  // Auto-inspect primary uploaded file (backend PDF preview for PDFs, dimensions for images, waveform for audio)
  useEffect(() => {
    let cancelled = false;
    const firstEntry = files[0];
    if (!firstEntry) {
      setPdfMeta(null);
      setPdfPages([]);
      setOrigDims(null);
      setAudioData(null);
      return;
    }

    const fakeFile = firstEntry.file || { name: firstEntry.name, type: firstEntry.type };

    if (isPdfFile(fakeFile) && firstEntry.serverId && usesBackendPdf) {
      setLoadingPdfPages(true);
      fetchPdfPreview(firstEntry.serverId)
        .then((preview) => {
          if (cancelled) return;
          setPdfMeta({ pageCount: preview.pageCount });
          const mappedPages = (preview.pages || []).map((p) => ({
            id: `page-${p.page}`,
            pageNumber: p.page,
            originalPage: p.page,
            dataUrl: p.thumbnail,
            width: p.width,
            height: p.height,
            baseRotation: p.rotation || 0,
            rotation: 0,
          }));
          setPdfPages(mappedPages);
          setOriginalPdfPages(mappedPages);
          setSelectedPages(new Set());
          setPageRotations({});
          setSplitRange(preview.pageCount > 1 ? `1-${Math.min(2, preview.pageCount)}` : '1');
          setAddAfterPage(preview.pageCount);
          setStampPages('1');
        })
        .catch((err) => {
          if (!cancelled) setErrorMsg(err.message || 'Could not inspect PDF pages.');
        })
        .finally(() => {
          if (!cancelled) setLoadingPdfPages(false);
        });
    } else if (isPdfFile(fakeFile) && firstEntry.file && effectiveId === 'pdf-metadata-inspector') {
      getPdfInfo(firstEntry.file)
        .then((info) => {
          if (!cancelled) setPdfMeta(info);
        })
        .catch(() => {});
    } else if (isImageFile(fakeFile) && usesBackendImage && firstEntry.serverId) {
      fetchImageInspect(firstEntry.serverId)
        .then((info) => {
          if (cancelled) return;
          setOrigDims({ width: info.width, height: info.height, hasExif: info.hasExif, format: info.format });
          setResizeWidth(info.width);
          setResizeHeight(info.height);
          setOrigAspect(info.width / Math.max(1, info.height));
        })
        .catch(() => {});
    } else if (
      isImageFile(fakeFile) &&
      firstEntry.file &&
      usesBackendImage
    ) {
      inspectImageDimensions(firstEntry.file).then((dims) => {
        if (cancelled || !dims) return;
        setOrigDims(dims);
        setResizeWidth(dims.width);
        setResizeHeight(dims.height);
        setOrigAspect(dims.width / Math.max(1, dims.height));
      });
    } else if (isAudioFile(fakeFile) && firstEntry.file && effectiveId === 'audio-trimmer') {
      decodeAudioFile(firstEntry.file)
        .then((decoded) => {
          if (cancelled) return;
          setAudioData(decoded);
          setTrimStart(0);
          setTrimEnd(Number(decoded.duration.toFixed(2)));
        })
        .catch(() => {
          if (!cancelled) setErrorMsg('Could not decode audio stream in browser.');
        });
    } else if (
      firstEntry.file &&
      ['csv-json-converter', 'text-to-pdf', 'bibtex-sanitizer', 'article-dehyphenator'].includes(
        effectiveId
      )
    ) {
      firstEntry.file.text().then((txt) => {
        if (!cancelled) {
          setTextInput(txt);
          setTextTitle(firstEntry.name.replace(/\.[^.]+$/, ''));
        }
      });
    }

    return () => {
      cancelled = true;
    };
  }, [files, effectiveId, usesBackendPdf]);

  const handleLocalFiles = async (fileList) => {
    const raw = Array.from(fileList || []);
    if (raw.length === 0) return;
    setErrorMsg('');
    setResult(null);

    if (usesBackendEngine) {
      setUploadingLocal(true);
      try {
        const res = await uploadFilesToBackend(raw);
        const mapped = (res.files || []).map((sf, i) => ({
          id: sf.id,
          serverId: sf.id,
          storedOnBackend: true,
          file: raw[i] || null,
          name: sf.originalName,
          size: sf.sizeBytes,
          type: sf.detectedMime,
          ext: sf.ext,
          previewUrl: sf.previewUrl || (raw[i] && isImageFile(raw[i]) ? URL.createObjectURL(raw[i]) : null),
          sha256: sf.sha256,
        }));
        if (tool.multiple) {
          setFiles((prev) => [...prev, ...mapped]);
        } else {
          setFiles([mapped[0]]);
        }
      } catch (err) {
        setErrorMsg(err.message || 'Upload failed.');
      } finally {
        setUploadingLocal(false);
      }
      return;
    }

    const mapped = await Promise.all(
      raw.map(async (file, i) => ({
        id: `local-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 6)}`,
        serverId: null,
        storedOnBackend: false,
        file,
        name: file.name,
        size: file.size,
        type: file.type,
        ext: getFileExtension(file.name),
        previewUrl: isImageFile(file) ? URL.createObjectURL(file) : null,
        sha256: await computeSha256(file),
      }))
    );

    if (tool.multiple) {
      setFiles((prev) => [...prev, ...mapped]);
    } else {
      setFiles([mapped[0]]);
    }
  };

  const handleSecondaryImagesSelected = async (fileList) => {
    const raw = Array.from(fileList || []);
    if (raw.length === 0) return;
    setErrorMsg('');
    setUploadingLocal(true);
    try {
      const res = await uploadFilesToBackend(raw);
      const mapped = (res.files || []).map((sf, i) => ({
        id: sf.id,
        serverId: sf.id,
        name: sf.originalName,
        size: sf.sizeBytes,
        previewUrl: sf.previewUrl || (raw[i] ? URL.createObjectURL(raw[i]) : null),
      }));
      if (allowMultipleSecondaryImages) {
        setSecondaryImages((prev) => [...prev, ...mapped]);
      } else {
        setSecondaryImages([mapped[0]]);
      }
    } catch (err) {
      setErrorMsg(err.message || 'Image upload failed.');
    } finally {
      setUploadingLocal(false);
    }
  };

  const removeLocalFile = (id) => {
    setFiles((prev) => prev.filter((f) => f.id !== id));
    setResult(null);
  };

  const moveFile = (idx, dir) => {
    setFiles((prev) => {
      const target = idx + dir;
      if (target < 0 || target >= prev.length) return prev;
      const next = [...prev];
      [next[idx], next[target]] = [next[target], next[idx]];
      return next;
    });
  };

  const movePdfPage = (idx, dir) => {
    setPdfPages((prev) => {
      const target = idx + dir;
      if (target < 0 || target >= prev.length) return prev;
      const next = [...prev];
      [next[idx], next[target]] = [next[target], next[idx]];
      return next;
    });
  };

  const rotatePageBy = (pageNumber, delta) => {
    setPageRotations((prev) => ({
      ...prev,
      [pageNumber]: ((prev[pageNumber] || 0) + delta + 360) % 360,
    }));
  };

  const rotateAllPagesBy = (delta) => {
    setPageRotations((prev) => {
      const next = { ...prev };
      for (const p of pdfPages) {
        next[p.pageNumber] = ((next[p.pageNumber] || 0) + delta + 360) % 360;
      }
      return next;
    });
  };

  const toggleSelectPage = (pageNum) => {
    setSelectedPages((prev) => {
      const next = new Set(prev);
      if (next.has(pageNum)) next.delete(pageNum);
      else next.add(pageNum);
      return next;
    });
  };

  const handleWidthChange = (val) => {
    const w = Math.max(1, parseInt(val, 10) || 0);
    setResizeWidth(w);
    if (lockAspect && origAspect > 0) {
      setResizeHeight(Math.max(1, Math.round(w / origAspect)));
    }
  };

  const handleHeightChange = (val) => {
    const h = Math.max(1, parseInt(val, 10) || 0);
    setResizeHeight(h);
    if (lockAspect && origAspect > 0) {
      setResizeWidth(Math.max(1, Math.round(h * origAspect)));
    }
  };

  const isTextCentricTool = [
    'csv-json-converter',
    'text-to-pdf',
    'bibtex-sanitizer',
    'article-dehyphenator',
  ].includes(effectiveId);

  const relatedWorkingTools = useMemo(() => {
    return ALL_TOOLS.filter(
      (t) => t.id !== tool.id && t.engine === 'local' && t.category === tool.category
    ).slice(0, 3);
  }, [tool.id, tool.category]);

  const ensureServerIds = async (entries) => {
    const outIds = [];
    for (const entry of entries) {
      if (entry.serverId) {
        outIds.push(entry.serverId);
      } else if (entry.file) {
        const res = await uploadFilesToBackend([entry.file]);
        outIds.push(res.files[0].id);
      } else {
        throw new Error(`File "${entry.name}" needs to be re-uploaded.`);
      }
    }
    return outIds;
  };

  const executeTool = async () => {
    setErrorMsg('');
    setResult(null);
    setProcessing(true);
    setProgress(8);
    setStageText('Preparing job…');
    const t0 = performance.now();

    try {
      // --- Backend Python PDF Engine (All 11 Phase 3 PDF Tools) ---
      if (usesBackendEngine) {
        const allowTextOnly =
          effectiveId === 'text-to-pdf' ||
          effectiveId === 'csv-json-converter' ||
          effectiveId === 'bibtex-sanitizer' ||
          effectiveId === 'article-dehyphenator';
        if (files.length === 0 && !allowTextOnly) {
          throw new Error('Select input file(s) first.');
        }

        const primaryIds = files.length > 0 ? await ensureServerIds(files) : [];
        let fileIds = [...primaryIds];
        let options = {};

        if (effectiveId === 'jpg-to-pdf') {
          options = { pageSize: pdfPageSize, margin: Number(pdfMargin) };
        } else if (effectiveId === 'pdf-to-jpg') {
          options = {
            format: pdfExportFormat,
            dpi: Number(pdfExportDpi),
            quality: Number(imageQuality),
            pages: pdfExportPages.trim() || undefined,
          };
        } else if (effectiveId === 'merge-pdf') {
          if (primaryIds.length < 2) throw new Error('Select at least 2 PDF files to merge.');
          options = { outputName: mergedFilename || 'toolora-merged.pdf' };
        } else if (effectiveId === 'split-pdf') {
          options = {
            mode: splitMode,
            ranges: splitRange,
            everyN: Number(splitEveryN) || 1,
          };
        } else if (effectiveId === 'remove-pdf-pages') {
          if (selectedPages.size === 0) {
            throw new Error('Click at least one page in the grid to mark it for deletion.');
          }
          options = { pages: Array.from(selectedPages).sort((a, b) => a - b) };
        } else if (effectiveId === 'reorder-pdf-pages') {
          if (pdfPages.length === 0) throw new Error('Wait for PDF pages to load first.');
          options = {
            pages: pdfPages.map((p) => ({
              page: p.originalPage ?? p.pageNumber,
              rotation: p.rotation || 0,
            })),
          };
        } else if (effectiveId === 'rotate-pdf-pages') {
          const nonZero = Object.fromEntries(
            Object.entries(pageRotations).filter(([, deg]) => deg % 360 !== 0)
          );
          if (Object.keys(nonZero).length === 0) {
            throw new Error('Rotate at least one page in the grid or click "Rotate All 90°".');
          }
          options = { rotations: nonZero };
        } else if (effectiveId === 'add-images-to-pdf') {
          if (secondaryImages.length === 0) {
            throw new Error('Select at least one image to add as new PDF page(s).');
          }
          fileIds = [primaryIds[0], ...secondaryImages.map((img) => img.serverId)];
          options = {
            position: addPosition,
            afterPage: Number(addAfterPage) || 1,
            pageSize: pdfPageSize,
            margin: Number(pdfMargin),
          };
        } else if (effectiveId === 'insert-images-into-pdf') {
          if (secondaryImages.length === 0) {
            throw new Error('Select a logo, signature, or stamp image to overlay.');
          }
          fileIds = [primaryIds[0], secondaryImages[0].serverId];
          options = {
            pages: stampPages.trim() || undefined,
            position: stampPosition,
            scalePercent: Number(stampScale) || 25,
            opacity: Number(stampOpacity) || 90,
          };
        } else if (effectiveId === 'replace-pages-with-images') {
          if (selectedPages.size === 0) {
            throw new Error('Click the PDF page(s) in the grid you want to replace.');
          }
          if (secondaryImages.length === 0) {
            throw new Error('Select replacement image(s) in the configuration panel.');
          }
          fileIds = [primaryIds[0], ...secondaryImages.map((img) => img.serverId)];
          options = {
            pages: Array.from(selectedPages).sort((a, b) => a - b),
            pageSize: pdfPageSize,
            margin: Number(pdfMargin),
          };
        } else if (effectiveId === 'compress-pdf') {
          const parsedSize = Number(targetSizeInput);
          if (!targetSizeInput.trim() || !Number.isFinite(parsedSize) || parsedSize <= 0) {
            throw new Error('Enter a valid positive target file size (e.g. 150 KB).');
          }
          options = {
            targetSize: parsedSize,
            targetUnit: targetSizeUnit,
          };
        } else if (effectiveId === 'image-compressor') {
          options = { quality: Number(imageQuality), format: imageFormat };
        } else if (effectiveId === 'image-resizer') {
          options = {
            width: Number(resizeWidth),
            height: Number(resizeHeight),
            fit: lockAspect ? 'inside' : 'fill',
            quality: Number(imageQuality),
            format: imageFormat,
          };
        } else if (effectiveId === 'webp-converter') {
          options = {
            format: imageFormat === 'auto' ? 'webp' : imageFormat,
            quality: Number(imageQuality),
          };
        } else if (effectiveId === 'exif-stripper') {
          options = {};
        } else if (effectiveId === 'pdf-to-word' || effectiveId === 'word-to-pdf' || effectiveId === 'pdf-metadata-inspector') {
          options = {};
        } else if (effectiveId === 'bibtex-sanitizer' || effectiveId === 'article-dehyphenator') {
          if (primaryIds.length === 0 && !textInput.trim()) {
            throw new Error('Paste text or upload a file first.');
          }
          options = {
            title: textTitle || effectiveId,
            text: textInput.trim() ? textInput : undefined,
          };
        } else if (effectiveId === 'excel-to-csv-pdf') {
          options = { format: excelFormat };
        } else if (effectiveId === 'text-to-pdf') {
          if (primaryIds.length === 0 && !textInput.trim()) {
            throw new Error('Enter text or upload a .txt / .md file first.');
          }
          options = {
            title: textTitle || 'Toolora Document',
            text: textInput.trim() ? textInput : undefined,
          };
        } else if (effectiveId === 'csv-json-converter') {
          if (primaryIds.length === 0 && !textInput.trim()) {
            throw new Error('Paste CSV/JSON or upload a file first.');
          }
          options = {
            mode: csvMode,
            title: textTitle || 'converted',
            text: textInput.trim() ? textInput : undefined,
          };
        }

        const { job } = await createBackendJob({
          operation: effectiveId,
          fileIds,
          options,
        });

        const completed = await waitForBackendJob(job.id, (updated) => {
          setProgress(updated.progress || 0);
          setStageText(updated.stage || 'Processing…');
        });

        setProgress(100);
        setStageText('Completed');
        if (completed.metadata?.preview) {
          setTextOutput(completed.metadata.preview);
        }

        const finalResult = {
          jobId: completed.id,
          downloadUrl: getBackendJobDownloadUrl(completed.id),
          filename: completed.output.filename,
          mimeType: completed.output.mimeType,
          outputSize: completed.output.sizeBytes,
          sha256: completed.output.sha256,
          summary: completed.summary,
          metadata: completed.metadata || {},
          elapsedMs: completed.elapsedMs || Math.max(1, Math.round(performance.now() - t0)),
        };

        setResult(finalResult);
        recordOperation({
          toolId: tool.id,
          toolName: tool.name,
          filename: finalResult.filename,
          size: finalResult.outputSize,
          elapsedMs: finalResult.elapsedMs,
          summary: finalResult.summary,
        });
        showToast(`${tool.name} completed in ${finalResult.elapsedMs}ms`, 'success');
        return;
      }

      // --- Browser-Local Utilities (Image, Document, Academic, Audio — Phase 4-6 will move to backend) ---
      let out = null;
      const rawFiles = files.map((f) => f.file).filter(Boolean);

      if (effectiveId === 'pdf-metadata-inspector') {
        if (rawFiles.length === 0) throw new Error('Select a PDF file to sanitize.');
        setProgress(60);
        out = await stripPdfMetadata(rawFiles[0]);
      } else if (effectiveId === 'image-compressor') {
        if (rawFiles.length === 0) throw new Error('Select one or more images to compress.');
        setProgress(55);
        out = await batchProcessImages(rawFiles, {
          quality: imageQuality / 100,
          format: imageFormat,
          suffix: 'compressed',
        });
      } else if (effectiveId === 'image-resizer') {
        if (rawFiles.length === 0) throw new Error('Select one or more images to resize.');
        setProgress(55);
        out = await batchProcessImages(rawFiles, {
          width: Number(resizeWidth),
          height: Number(resizeHeight),
          quality: imageQuality / 100,
          format: imageFormat,
          suffix: `${resizeWidth}x${resizeHeight}`,
        });
      } else if (effectiveId === 'webp-converter') {
        if (rawFiles.length === 0) throw new Error('Select one or more images to convert.');
        setProgress(55);
        out = await batchProcessImages(rawFiles, {
          quality: imageQuality / 100,
          format: imageFormat === 'auto' ? 'image/webp' : imageFormat,
          suffix: 'converted',
        });
      } else if (effectiveId === 'exif-stripper') {
        if (rawFiles.length === 0) throw new Error('Select one or more images to sanitize.');
        setProgress(55);
        out = await batchProcessImages(rawFiles, {
          quality: 0.94,
          format: 'auto',
          suffix: 'no-exif',
        });
      } else if (effectiveId === 'csv-json-converter') {
        if (!textInput.trim()) throw new Error('Upload a file or paste CSV / JSON input first.');
        const converted = csvMode === 'csv-to-json' ? csvToJson(textInput) : jsonToCsv(textInput);
        setTextOutput(converted);
        const isJson = csvMode === 'csv-to-json';
        out = {
          blob: new Blob([converted], { type: isJson ? 'application/json' : 'text/csv' }),
          filename: `${textTitle || 'converted'}.${isJson ? 'json' : 'csv'}`,
          summary: `Converted ${isJson ? 'CSV → JSON' : 'JSON → CSV'} locally in browser.`,
        };
      } else if (effectiveId === 'text-to-pdf') {
        if (!textInput.trim()) throw new Error('Enter or upload text / Markdown content first.');
        setProgress(60);
        out = await textToPdf(textInput, textTitle || 'Toolora Document');
      } else if (effectiveId === 'bibtex-sanitizer') {
        if (!textInput.trim()) throw new Error('Paste or upload a .bib file first.');
        const res = sanitizeBibtex(textInput);
        setTextOutput(res.output);
        out = {
          blob: new Blob([res.output], { type: 'text/plain;charset=utf-8' }),
          filename: `${textTitle || 'references'}-sanitized.bib`,
          summary: `Sanitized ${res.entryCount} BibTeX entries (${res.duplicatesRemoved} duplicate keys removed).`,
        };
      } else if (effectiveId === 'article-dehyphenator') {
        if (!textInput.trim()) throw new Error('Paste or upload multi-column extracted text first.');
        const cleaned = dehyphenateText(textInput);
        setTextOutput(cleaned);
        out = {
          blob: new Blob([cleaned], { type: 'text/plain;charset=utf-8' }),
          filename: `${textTitle || 'article'}-clean.txt`,
          summary: 'Rejoined hyphenated line breaks and normalized paragraph spacing.',
        };
      } else if (effectiveId === 'audio-trimmer') {
        if (rawFiles.length === 0) throw new Error('Select an audio file first.');
        setProgress(60);
        out = await trimAudioToWav(rawFiles[0], Number(trimStart), Number(trimEnd));
      }

      setProgress(100);
      const elapsedMs = Math.max(1, Math.round(performance.now() - t0));
      if (out) {
        const finalResult = {
          ...out,
          elapsedMs,
          outputSize: out.blob?.size ?? 0,
        };
        setResult(finalResult);
        recordOperation({
          toolId: tool.id,
          toolName: tool.name,
          filename: out.filename,
          size: finalResult.outputSize,
          elapsedMs,
          summary: out.summary,
        });
        showToast(`${tool.name} completed in ${elapsedMs}ms`, 'success');
      }
    } catch (err) {
      setErrorMsg(err?.message || 'An unexpected error occurred during processing.');
    } finally {
      setProcessing(false);
    }
  };

  const handleDeleteOutput = async () => {
    if (result?.jobId) {
      try {
        await deleteBackendJob(result.jobId);
      } catch {
        // ignore if already purged
      }
    }
    setResult(null);
    showToast('Output file purged from temporary storage.', 'info');
  };

  return (
    <div className="max-w-7xl mx-auto px-6 lg:px-12 py-10 w-full">
      {/* Breadcrumb & Status Row */}
      <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
        <nav
          className="flex items-center gap-1.5 font-body-sm text-on-surface-variant"
          aria-label="Breadcrumb"
        >
          <Link to="/" className="hover:text-on-surface transition-colors">
            Home
          </Link>
          <span className="material-symbols-outlined text-[15px]">chevron_right</span>
          <Link
            to={tool.categoryPath}
            className="hover:text-on-surface transition-colors capitalize"
          >
            {tool.category} Suite
          </Link>
          <span className="material-symbols-outlined text-[15px]">chevron_right</span>
          <span className="text-on-surface font-medium">{tool.name}</span>
        </nav>

        <div
          className={`inline-flex items-center gap-2 px-3 py-1 rounded-full font-label-sm text-label-sm font-medium ${
            usesBackendPdf
              ? backendHealth
                ? 'bg-[#F0FDF4] border border-[#10B981]/25 text-tertiary'
                : 'bg-error-container text-on-error-container'
              : tool.engine === 'local'
              ? 'bg-[#F0FDF4] border border-[#10B981]/25 text-tertiary'
              : 'bg-surface-container text-on-surface-variant border border-outline-variant/40'
          }`}
        >
          <span
            className={`w-1.5 h-1.5 rounded-full ${
              usesBackendPdf
                ? backendHealth
                  ? 'bg-[#10B981] animate-pulse'
                  : 'bg-error'
                : tool.engine === 'local'
                ? 'bg-[#10B981] animate-pulse'
                : 'bg-outline'
            }`}
          />
          <span>
            {usesBackendPdf
              ? backendHealth
                ? 'Python PyMuPDF + pypdf Engine Online'
                : 'Backend API Offline (Start server on :4000)'
              : usesBackendImage
              ? backendHealth
                ? 'Sharp Native Image Engine Online'
                : 'Backend API Offline (Start server on :4000)'
              : usesBackendDoc
              ? backendHealth
                ? 'Python Document Engine Online'
                : 'Backend API Offline (Start server on :4000)'
              : tool.engine === 'local'
              ? 'In-Browser Engine Active'
              : 'Backend Worker Pending (Phase 6)'}
          </span>
        </div>
      </div>

      {/* Tool Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-8">
        <div className="flex items-start gap-4">
          <div className="w-12 h-12 rounded-2xl bg-surface-container-lowest shadow-sm border border-outline-variant/30 text-primary flex items-center justify-center shrink-0">
            <span className="material-symbols-outlined text-[26px]">{tool.icon}</span>
          </div>
          <div>
            <div className="flex items-center gap-2.5 flex-wrap">
              <h1 className="font-headline-lg-mobile text-headline-lg-mobile sm:font-headline-lg sm:text-headline-lg font-bold text-on-surface tracking-tight">
                {tool.name}
              </h1>
              <span className="px-2.5 py-0.5 rounded-full bg-surface-container-high text-primary font-label-sm font-semibold">
                {tool.footerTag}
              </span>
            </div>
            <p className="font-body-md text-body-md text-on-surface-variant mt-1 max-w-2xl">
              {tool.description}
            </p>
          </div>
        </div>

        <Link
          to="/all-tools-directory"
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-surface-container hover:bg-surface-container-high text-on-surface font-body-sm font-medium transition-colors w-fit shrink-0"
        >
          <span className="material-symbols-outlined text-[17px]">apps</span>
          <span>Switch Tool</span>
        </Link>
      </div>

      {/* Main 12-Column Precision Workspace Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left 8 Columns: Staging, Interactive Page Grid & Output */}
        <div className="lg:col-span-8 space-y-6">
          {/* File Drop Zone */}
          <div className="bg-surface-container-lowest rounded-2xl shadow-sm border border-outline-variant/30 p-5">
            <div
              onDragEnter={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={(e) => {
                e.preventDefault();
                if (e.currentTarget === e.target) setIsDragging(false);
              }}
              onDrop={(e) => {
                e.preventDefault();
                setIsDragging(false);
                if (e.dataTransfer?.files?.length) handleLocalFiles(e.dataTransfer.files);
              }}
              className={`relative rounded-xl border-[1.5px] border-dashed transition-all py-8 px-6 flex flex-col items-center justify-center text-center cursor-pointer ${
                isDragging
                  ? 'border-primary-container bg-primary-container/[0.06] shadow-[0_0_0_4px_rgba(37,99,235,0.08)]'
                  : 'border-outline-variant bg-surface-container-low/50 hover:bg-surface-container-low'
              }`}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept={tool.accept}
                multiple={tool.multiple}
                className="absolute inset-0 w-full h-full opacity-0 cursor-pointer z-10"
                onChange={(e) => {
                  if (e.target.files?.length) {
                    handleLocalFiles(e.target.files);
                    e.target.value = '';
                  }
                }}
              />
              <div className="w-12 h-12 rounded-xl bg-surface-container-lowest shadow-sm text-primary-container flex items-center justify-center mb-3">
                <span className="material-symbols-outlined text-[28px]">
                  {uploadingLocal ? 'hourglass_top' : 'cloud_upload'}
                </span>
              </div>
              <p className="font-body-md font-semibold text-on-surface">
                {uploadingLocal
                  ? 'Uploading & validating file…'
                  : files.length > 0 && tool.multiple
                  ? 'Drop additional files or click to append'
                  : `Drop your file${tool.multiple ? 's' : ''} here or click to browse`}
              </p>
              <p className="font-label-sm text-on-surface-variant mt-1 uppercase">
                Accepts: {tool.accept || 'Any File'} • Auto-Purged in 60 Min
              </p>
              <div className="flex items-center gap-2 mt-4 relative z-20">
                <button
                  type="button"
                  disabled={uploadingLocal}
                  onClick={() => fileInputRef.current?.click()}
                  className="px-4 py-2 rounded-lg bg-primary-container hover:bg-primary disabled:opacity-60 text-on-primary font-body-sm font-medium shadow-[inset_0_1px_0_rgba(255,255,255,0.15)] inline-flex items-center gap-1.5 transition-all"
                >
                  <span className="material-symbols-outlined text-[18px]">add_circle</span>
                  <span>Select File{tool.multiple ? 's' : ''}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setCloudModalProvider('Google Drive')}
                  className="p-2 rounded-lg bg-surface-container hover:bg-surface-container-high text-on-surface-variant"
                  title="Google Drive"
                >
                  <span className="material-symbols-outlined text-[18px]">add_to_drive</span>
                </button>
                <button
                  type="button"
                  onClick={() => setCloudModalProvider('Dropbox')}
                  className="p-2 rounded-lg bg-surface-container hover:bg-surface-container-high text-on-surface-variant"
                  title="Dropbox"
                >
                  <span className="material-symbols-outlined text-[18px]">folder_shared</span>
                </button>
              </div>
            </div>

            {/* Staged Input List */}
            {files.length > 0 && (
              <div className="mt-5">
                <div className="flex items-center justify-between mb-2">
                  <span className="font-label-sm text-on-surface-variant uppercase font-semibold">
                    Staged Input ({files.length})
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setFiles([]);
                      setResult(null);
                      setErrorMsg('');
                    }}
                    className="font-body-sm text-on-surface-variant hover:text-error transition-colors"
                  >
                    Clear All
                  </button>
                </div>

                <div className="divide-y divide-surface-container border border-outline-variant/30 rounded-xl overflow-hidden bg-surface-container-lowest">
                  {files.map((item, idx) => (
                    <div
                      key={item.id}
                      className="min-h-[44px] px-3 py-2 flex items-center justify-between gap-3 hover:bg-surface-container-low/50 transition-colors"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        {item.previewUrl ? (
                          <img
                            src={item.previewUrl}
                            alt={item.name}
                            className="w-9 h-9 rounded-lg object-cover shrink-0 border border-outline-variant/30"
                          />
                        ) : (
                          <span className="px-2 py-1 rounded bg-surface-container text-on-surface-variant font-label-sm font-medium shrink-0">
                            {item.ext}
                          </span>
                        )}
                        <div className="min-w-0">
                          <p className="font-body-sm font-medium text-on-surface truncate">
                            {item.name}
                          </p>
                          <p className="font-label-sm text-outline truncate tabular-nums">
                            {formatBytes(item.size)} • SHA-256: {(item.sha256 || '').slice(0, 14)}…
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        {tool.multiple && files.length > 1 && (
                          <>
                            <button
                              type="button"
                              disabled={idx === 0}
                              onClick={() => moveFile(idx, -1)}
                              className="p-1 rounded text-on-surface-variant hover:bg-surface-container disabled:opacity-30"
                              title="Move up"
                            >
                              <span className="material-symbols-outlined text-[17px]">
                                arrow_upward
                              </span>
                            </button>
                            <button
                              type="button"
                              disabled={idx === files.length - 1}
                              onClick={() => moveFile(idx, 1)}
                              className="p-1 rounded text-on-surface-variant hover:bg-surface-container disabled:opacity-30"
                              title="Move down"
                            >
                              <span className="material-symbols-outlined text-[17px]">
                                arrow_downward
                              </span>
                            </button>
                          </>
                        )}
                        <button
                          type="button"
                          onClick={() => removeLocalFile(item.id)}
                          className="p-1 rounded text-on-surface-variant hover:text-error hover:bg-error-container/40"
                          title="Remove file"
                        >
                          <span className="material-symbols-outlined text-[17px]">delete</span>
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Interactive Drag-and-Drop Reorder PDF Grid */}
          {effectiveId === 'reorder-pdf-pages' && files.length > 0 && (
            <ReorderPdfGrid
              pages={pdfPages}
              setPages={setPdfPages}
              originalPages={originalPdfPages}
              fileName={files[0].name}
              loading={loadingPdfPages}
            />
          )}

          {/* Interactive PDF Page Grid (Delete, Rotate, Split, Replace Pages) */}
          {needsPageGrid && effectiveId !== 'reorder-pdf-pages' && files.length > 0 && (
            <div className="bg-surface-container-lowest rounded-2xl shadow-sm border border-outline-variant/30 p-5">
              <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                <div>
                  <h2 className="font-body-lg font-semibold text-on-surface">
                    {effectiveId === 'remove-pdf-pages'
                      ? 'Click Pages to Delete'
                      : effectiveId === 'reorder-pdf-pages'
                      ? 'Reorder PDF Sheets'
                      : effectiveId === 'rotate-pdf-pages'
                      ? 'Rotate Individual or All PDF Pages'
                      : effectiveId === 'replace-pages-with-images'
                      ? 'Select Pages to Replace with Images'
                      : 'Document Page Map'}
                  </h2>
                  <p className="font-body-sm text-on-surface-variant">
                    {loadingPdfPages
                      ? 'Rendering page previews via PyMuPDF…'
                      : `${pdfMeta?.pageCount || pdfPages.length} pages detected in ${files[0].name}`}
                  </p>
                </div>

                {effectiveId === 'rotate-pdf-pages' && pdfPages.length > 0 && (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => rotateAllPagesBy(-90)}
                      className="px-2.5 py-1 rounded-lg bg-surface-container hover:bg-surface-container-high font-label-sm text-on-surface"
                    >
                      All -90°
                    </button>
                    <button
                      type="button"
                      onClick={() => rotateAllPagesBy(90)}
                      className="px-2.5 py-1 rounded-lg bg-surface-container hover:bg-surface-container-high font-label-sm text-on-surface"
                    >
                      All +90°
                    </button>
                    <button
                      type="button"
                      onClick={() => rotateAllPagesBy(180)}
                      className="px-2.5 py-1 rounded-lg bg-surface-container hover:bg-surface-container-high font-label-sm text-on-surface"
                    >
                      All 180°
                    </button>
                  </div>
                )}

                {(effectiveId === 'remove-pdf-pages' ||
                  effectiveId === 'replace-pages-with-images') &&
                  selectedPages.size > 0 && (
                    <span
                      className={`px-2.5 py-1 rounded-full font-label-sm font-semibold tabular-nums ${
                        effectiveId === 'remove-pdf-pages'
                          ? 'bg-error-container text-on-error-container'
                          : 'bg-primary-fixed text-primary'
                      }`}
                    >
                      {selectedPages.size} page{selectedPages.size > 1 ? 's' : ''} selected
                    </span>
                  )}
              </div>

              {loadingPdfPages ? (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  {[1, 2, 3, 4].map((n) => (
                    <div
                      key={n}
                      className="aspect-[3/4] rounded-xl bg-surface-container-low animate-pulse"
                    />
                  ))}
                </div>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
                  {pdfPages.map((pg, idx) => {
                    const isSelectable =
                      effectiveId === 'remove-pdf-pages' ||
                      effectiveId === 'replace-pages-with-images';
                    const isSelected = selectedPages.has(pg.pageNumber);
                    const addedDeg = pageRotations[pg.pageNumber] || 0;
                    return (
                      <div
                        key={`${pg.pageNumber}-${idx}`}
                        onClick={isSelectable ? () => toggleSelectPage(pg.pageNumber) : undefined}
                        className={`rounded-xl border p-2 flex flex-col justify-between transition-all ${
                          isSelectable ? 'cursor-pointer' : ''
                        } ${
                          isSelected
                            ? effectiveId === 'remove-pdf-pages'
                              ? 'border-error bg-error-container/30 ring-1 ring-error'
                              : 'border-primary bg-primary-fixed/40 ring-1 ring-primary'
                            : 'border-outline-variant/40 bg-surface-container-low/40 hover:border-primary/50'
                        }`}
                      >
                        <div className="aspect-[3/4] rounded-lg bg-surface-container-lowest overflow-hidden flex items-center justify-center relative mb-2">
                          {pg.dataUrl ? (
                            <img
                              src={pg.dataUrl}
                              alt={`Page ${pg.pageNumber}`}
                              style={{ transform: `rotate(${addedDeg}deg)` }}
                              className={`max-w-full max-h-full object-contain transition-transform ${
                                isSelected && effectiveId === 'remove-pdf-pages' ? 'opacity-40' : ''
                              }`}
                            />
                          ) : (
                            <div className="flex flex-col items-center text-on-surface-variant">
                              <span className="material-symbols-outlined text-[28px]">
                                description
                              </span>
                              <span className="font-label-sm mt-1">Page {pg.pageNumber}</span>
                            </div>
                          )}
                          {isSelected && (
                            <span className="absolute inset-0 flex items-center justify-center">
                              <span
                                className={`px-2 py-1 rounded-md font-label-sm font-semibold ${
                                  effectiveId === 'remove-pdf-pages'
                                    ? 'bg-error text-on-error'
                                    : 'bg-primary text-on-primary'
                                }`}
                              >
                                {effectiveId === 'remove-pdf-pages' ? 'DELETE' : 'REPLACE'}
                              </span>
                            </span>
                          )}
                        </div>

                        <div className="flex items-center justify-between gap-1">
                          <span className="font-label-sm text-on-surface-variant tabular-nums">
                            Pg {pg.pageNumber}
                            {addedDeg ? ` (+${addedDeg}°)` : ''}
                          </span>
                          {effectiveId === 'reorder-pdf-pages' && (
                            <div className="flex items-center gap-0.5">
                              <button
                                type="button"
                                disabled={idx === 0}
                                onClick={() => movePdfPage(idx, -1)}
                                className="p-0.5 rounded hover:bg-surface-container disabled:opacity-30"
                                title="Move left"
                              >
                                <span className="material-symbols-outlined text-[15px]">
                                  chevron_left
                                </span>
                              </button>
                              <button
                                type="button"
                                disabled={idx === pdfPages.length - 1}
                                onClick={() => movePdfPage(idx, 1)}
                                className="p-0.5 rounded hover:bg-surface-container disabled:opacity-30"
                                title="Move right"
                              >
                                <span className="material-symbols-outlined text-[15px]">
                                  chevron_right
                                </span>
                              </button>
                            </div>
                          )}
                          {effectiveId === 'rotate-pdf-pages' && (
                            <div className="flex items-center gap-0.5">
                              <button
                                type="button"
                                onClick={() => rotatePageBy(pg.pageNumber, -90)}
                                className="p-0.5 rounded hover:bg-surface-container text-primary"
                                title="Rotate 90° CCW"
                              >
                                <span className="material-symbols-outlined text-[15px]">
                                  rotate_left
                                </span>
                              </button>
                              <button
                                type="button"
                                onClick={() => rotatePageBy(pg.pageNumber, 90)}
                                className="p-0.5 rounded hover:bg-surface-container text-primary"
                                title="Rotate 90° CW"
                              >
                                <span className="material-symbols-outlined text-[15px]">
                                  rotate_right
                                </span>
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* PDF Metadata Inspector Table */}
          {effectiveId === 'pdf-metadata-inspector' && pdfMeta && (
            <div className="bg-surface-container-lowest rounded-2xl shadow-sm border border-outline-variant/30 p-5">
              <h2 className="font-body-lg font-semibold text-on-surface mb-3">
                Detected Embedded PDF Metadata
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 font-body-sm">
                {[
                  ['Pages', String(pdfMeta.pageCount)],
                  ['Title', pdfMeta.title || '—'],
                  ['Author', pdfMeta.author || '—'],
                  ['Subject', pdfMeta.subject || '—'],
                  ['Creator', pdfMeta.creator || '—'],
                  ['Producer', pdfMeta.producer || '—'],
                ].map(([label, val]) => (
                  <div
                    key={label}
                    className="p-3 rounded-lg bg-surface-container-low flex justify-between gap-2"
                  >
                    <span className="text-on-surface-variant">{label}</span>
                    <span className="font-mono text-on-surface font-medium truncate">{val}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Interactive Audio Waveform with Draggable Trim Handles & Playback */}
          {effectiveId === 'audio-trimmer' && audioData && (
            <InteractiveAudioWaveform
              audioData={audioData}
              trimStart={trimStart}
              trimEnd={trimEnd}
              onChangeRange={(nextStart, nextEnd) => {
                setTrimStart(nextStart);
                setTrimEnd(nextEnd);
              }}
            />
          )}

          {/* Text / CSV / BibTeX / Dehyphenator Interactive Editor */}
          {isTextCentricTool && (
            <div className="bg-surface-container-lowest rounded-2xl shadow-sm border border-outline-variant/30 p-5 space-y-4">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <label
                  className="font-body-md font-semibold text-on-surface"
                  htmlFor="tool-text-input"
                >
                  Source Content (or drop a file above)
                </label>
                <button
                  type="button"
                  onClick={() => {
                    if (effectiveId === 'csv-json-converter') {
                      setTextInput(
                        'id,tool,engine,latency_ms\n1,Merge PDF,python,140\n2,Compress PDF,python,210\n3,Split PDF,python,95'
                      );
                    } else if (effectiveId === 'bibtex-sanitizer') {
                      setTextInput(
                        '@Article{smith2025toolora,\n  author = {Smith, Jane},\n  title = {Client-Side File Sandboxes},\n  year = {2025},\n}\n\n@article{smith2025toolora,\n  author = {Smith, Jane},\n  title = {Duplicate Entry},\n  year = {2025},\n}'
                      );
                    } else if (effectiveId === 'article-dehyphenator') {
                      setTextInput(
                        'Modern browser-based compu-\ntation enables zero-knowl-\nedge document pipelines\nwithout uploading sensi-\ntive manuscripts.\n\nSecond paragraph remains\nintact and cleanly wrapped.'
                      );
                    } else {
                      setTextInput(
                        'Toolora Document Report\n\nThis PDF was generated directly from plain text.'
                      );
                    }
                  }}
                  className="font-label-sm text-primary hover:underline"
                >
                  Load Sample Input
                </button>
              </div>
              <textarea
                id="tool-text-input"
                rows={7}
                value={textInput}
                onChange={(e) => setTextInput(e.target.value)}
                placeholder="Paste or type content here…"
                className="w-full p-3 precision-input font-mono text-[13px] text-on-surface"
              />
              {textOutput && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-label-sm text-tertiary font-semibold uppercase">
                      Processed Output Preview
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard?.writeText(textOutput);
                        showToast('Output copied to clipboard.', 'success');
                      }}
                      className="inline-flex items-center gap-1 font-body-sm text-primary hover:underline"
                    >
                      <span className="material-symbols-outlined text-[15px]">content_copy</span>
                      Copy Output
                    </button>
                  </div>
                  <pre className="p-3 rounded-xl bg-surface-container-low font-mono text-[12px] text-on-surface overflow-x-auto max-h-60 whitespace-pre-wrap">
                    {textOutput}
                  </pre>
                </div>
              )}
            </div>
          )}

          {/* Error Banner */}
          {errorMsg && (
            <div className="p-4 rounded-xl bg-error-container text-on-error-container flex items-start gap-3">
              <span className="material-symbols-outlined text-[20px] shrink-0">error</span>
              <p className="font-body-sm font-medium">{errorMsg}</p>
            </div>
          )}

          {/* Result & Instant Download Card */}
          {result && (
            <div className="bg-surface-container-lowest rounded-2xl border border-[#10B981]/30 shadow-md p-6">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-surface-container">
                <div className="flex items-start gap-3">
                  <div className="w-10 h-10 rounded-xl bg-[#ECFDF5] text-[#065F46] flex items-center justify-center shrink-0">
                    <span className="material-symbols-outlined text-[22px]">download_done</span>
                  </div>
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="font-headline-md font-semibold text-on-surface">
                        Ready for Download
                      </h3>
                      <span className="px-2 py-0.5 rounded bg-[#ECFDF5] text-[#065F46] font-label-sm font-semibold tabular-nums">
                        {result.elapsedMs}ms
                      </span>
                    </div>
                    <p className="font-body-sm text-on-surface-variant mt-0.5">{result.summary}</p>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {result.downloadUrl ? (
                    <a
                      href={result.downloadUrl}
                      download={result.filename}
                      className="px-5 py-2.5 rounded-lg bg-primary-container hover:bg-primary text-on-primary font-body-md font-medium shadow-[inset_0_1px_0_rgba(255,255,255,0.15)] inline-flex items-center gap-2 transition-all active:scale-[0.99]"
                    >
                      <span className="material-symbols-outlined text-[19px]">download</span>
                      <span>Download {result.filename.split('.').pop().toUpperCase()}</span>
                    </a>
                  ) : (
                    <button
                      type="button"
                      onClick={() => triggerDownload(result.blob, result.filename)}
                      className="px-5 py-2.5 rounded-lg bg-primary-container hover:bg-primary text-on-primary font-body-md font-medium shadow-[inset_0_1px_0_rgba(255,255,255,0.15)] inline-flex items-center gap-2 transition-all active:scale-[0.99]"
                    >
                      <span className="material-symbols-outlined text-[19px]">download</span>
                      <span>Download {result.filename.split('.').pop().toUpperCase()}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleDeleteOutput}
                    className="px-3 py-2.5 rounded-lg bg-surface-container hover:bg-error-container hover:text-on-error-container text-on-surface-variant font-body-sm transition-colors"
                    title="Delete Now"
                  >
                    Delete Now
                  </button>
                </div>
              </div>

              {/* Compression Metrics Breakdown (Original, Requested, Actual, % Reduced) */}
              {effectiveId === 'compress-pdf' && result.metadata?.requestedSize != null ? (
                <div className="pt-4 space-y-3">
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <div className="p-3 rounded-xl bg-surface-container-low">
                      <div className="font-label-sm uppercase text-on-surface-variant">
                        Original Size
                      </div>
                      <div className="font-body-md font-semibold text-on-surface tabular-nums mt-0.5">
                        {formatBytes(result.metadata.originalSize)}
                      </div>
                    </div>
                    <div className="p-3 rounded-xl bg-surface-container-low">
                      <div className="font-label-sm uppercase text-on-surface-variant">
                        Requested Size
                      </div>
                      <div className="font-body-md font-semibold text-primary tabular-nums mt-0.5">
                        {result.metadata.requestedLabel}
                      </div>
                    </div>
                    <div className="p-3 rounded-xl bg-surface-container-low">
                      <div className="font-label-sm uppercase text-on-surface-variant">
                        Actual Size
                      </div>
                      <div className="font-body-md font-semibold text-tertiary tabular-nums mt-0.5">
                        {formatBytes(result.outputSize)}
                      </div>
                    </div>
                    <div className="p-3 rounded-xl bg-surface-container-low">
                      <div className="font-label-sm uppercase text-on-surface-variant">
                        Reduced
                      </div>
                      <div className="font-body-md font-semibold text-tertiary tabular-nums mt-0.5">
                        {result.metadata.reductionPercent ?? 0}%
                      </div>
                    </div>
                  </div>
                  {result.metadata.targetMet === false && result.metadata.note && (
                    <div className="p-3 rounded-xl bg-surface-container-low border border-outline-variant/50 flex items-start gap-2 font-body-sm text-on-surface-variant">
                      <span className="material-symbols-outlined text-secondary text-[18px] shrink-0 mt-0.5">
                        info
                      </span>
                      <span>{result.metadata.note}</span>
                    </div>
                  )}
                  <div className="font-label-sm font-mono text-on-surface-variant truncate">
                    {result.filename}
                  </div>
                </div>
              ) : (
                <div className="pt-4 flex flex-wrap items-center justify-between gap-3 font-label-sm text-on-surface-variant">
                  <span className="font-mono truncate">{result.filename}</span>
                  <div className="flex items-center gap-4 tabular-nums">
                    {result.metadata?.originalSize && (
                      <span>
                        {formatBytes(result.metadata.originalSize)} →{' '}
                        <strong className="text-tertiary">
                          {formatBytes(result.outputSize)}
                        </strong>
                      </span>
                    )}
                    {!result.metadata?.originalSize && (
                      <span className="font-semibold text-on-surface">
                        Output Size: {formatBytes(result.outputSize)}
                      </span>
                    )}
                  </div>
                </div>
              )}

              {/* Local Image output preview gallery */}
              {result.results?.length > 0 && (
                <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {result.results.map((r, idx) => (
                    <div
                      key={idx}
                      className="p-3 rounded-xl bg-surface-container-low flex items-center gap-3"
                    >
                      <img
                        src={r.previewUrl}
                        alt={r.filename}
                        className="w-16 h-16 rounded-lg object-cover bg-surface-container-lowest border border-outline-variant/30 shrink-0"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="font-body-sm font-medium text-on-surface truncate">
                          {r.filename}
                        </p>
                        <p className="font-label-sm text-on-surface-variant tabular-nums">
                          {r.width}×{r.height}px
                        </p>
                        <p className="font-label-sm text-tertiary tabular-nums">
                          {formatBytes(r.originalSize)} → {formatBytes(r.outputSize)}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => triggerDownload(r.blob, r.filename)}
                        className="p-2 rounded-lg bg-surface-container-lowest hover:bg-primary hover:text-on-primary text-primary shadow-sm transition-colors"
                        title={`Download ${r.filename}`}
                      >
                        <span className="material-symbols-outlined text-[18px]">download</span>
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Right 4 Columns: Configuration & Execution Panel */}
        <aside className="lg:col-span-4 space-y-5">
          <div className="bg-surface-container-lowest rounded-2xl shadow-sm border border-outline-variant/30 p-5 space-y-5">
            <div className="flex items-center justify-between pb-3 border-b border-surface-container">
              <span className="font-label-sm font-mono uppercase text-on-surface-variant font-semibold">
                Operation Config
              </span>
              <span className="font-label-sm text-primary font-semibold">
                {usesBackendPdf
                  ? 'PYTHON ENGINE'
                  : usesBackendImage
                  ? 'SHARP ENGINE'
                  : tool.engine === 'local'
                  ? 'LOCAL SANDBOX'
                  : 'SERVER WORKER'}
              </span>
            </div>

            {tool.engine === 'server' && !usesBackendPdf ? (
              <div className="space-y-4">
                <div className="p-4 rounded-xl bg-surface-container-low border border-outline-variant/40 space-y-2">
                  <div className="flex items-center gap-2 text-on-surface font-body-md font-semibold">
                    <span className="material-symbols-outlined text-secondary text-[20px]">
                      cloud_off
                    </span>
                    <span>Pending Backend Worker</span>
                  </div>
                  <p className="font-body-sm text-on-surface-variant leading-relaxed">
                    {tool.serverReason}
                  </p>
                </div>

                {relatedWorkingTools.length > 0 && (
                  <div className="space-y-2">
                    <p className="font-label-sm uppercase text-on-surface-variant font-semibold">
                      Ready Tools in This Suite
                    </p>
                    {relatedWorkingTools.map((rel) => (
                      <button
                        key={rel.id}
                        type="button"
                        onClick={() => navigate(`/tool/${rel.id}`)}
                        className="w-full p-2.5 rounded-xl bg-surface-container-low hover:bg-surface-container text-left flex items-center justify-between transition-colors"
                      >
                        <span className="flex items-center gap-2 font-body-sm font-medium text-on-surface">
                          <span className="material-symbols-outlined text-[18px] text-primary">
                            {rel.icon}
                          </span>
                          {rel.name}
                        </span>
                        <span className="material-symbols-outlined text-[16px] text-primary">
                          arrow_forward
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <>
                {/* Secondary Image Uploader (for Add Images, Insert Overlay, Replace Pages) */}
                {needsSecondaryImages && (
                  <div className="space-y-2.5">
                    <span className="block font-body-sm font-medium text-on-surface">
                      {effectiveId === 'insert-images-into-pdf'
                        ? 'Overlay Image (Logo / Signature / Stamp)'
                        : effectiveId === 'replace-pages-with-images'
                        ? 'Replacement Image(s)'
                        : 'Image(s) to Add as New Pages'}
                    </span>
                    <input
                      ref={secondaryInputRef}
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      multiple={allowMultipleSecondaryImages}
                      className="hidden"
                      onChange={(e) => {
                        if (e.target.files?.length) {
                          handleSecondaryImagesSelected(e.target.files);
                          e.target.value = '';
                        }
                      }}
                    />
                    <button
                      type="button"
                      disabled={uploadingLocal}
                      onClick={() => secondaryInputRef.current?.click()}
                      className="w-full px-3 py-2.5 rounded-lg bg-surface-container-low hover:bg-surface-container border border-outline-variant/50 text-on-surface font-body-sm flex items-center justify-between gap-2"
                    >
                      <span className="truncate">
                        {secondaryImages.length > 0
                          ? `${secondaryImages.length} image(s) attached — click to add`
                          : 'Choose PNG / JPG / WebP Image'}
                      </span>
                      <span className="material-symbols-outlined text-[18px] text-primary shrink-0">
                        add_photo_alternate
                      </span>
                    </button>

                    {secondaryImages.length > 0 && (
                      <div className="space-y-1.5 max-h-32 overflow-y-auto">
                        {secondaryImages.map((img, i) => (
                          <div
                            key={`${img.id}-${i}`}
                            className="px-2.5 py-1.5 rounded-lg bg-surface-container-low flex items-center justify-between gap-2"
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              {img.previewUrl && (
                                <img
                                  src={img.previewUrl}
                                  alt={img.name}
                                  className="w-6 h-6 rounded object-cover shrink-0"
                                />
                              )}
                              <span className="font-body-sm text-on-surface truncate">
                                {img.name}
                              </span>
                            </div>
                            <button
                              type="button"
                              onClick={() =>
                                setSecondaryImages((prev) => prev.filter((_, idx) => idx !== i))
                              }
                              className="text-on-surface-variant hover:text-error"
                            >
                              <span className="material-symbols-outlined text-[15px]">close</span>
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* Reorder PDF Pages live sequence summary */}
                {effectiveId === 'reorder-pdf-pages' && (
                  <div className="space-y-3">
                    <div className="grid grid-cols-2 gap-2.5">
                      <div className="p-3 rounded-xl bg-surface-container-low">
                        <div className="font-label-sm uppercase text-on-surface-variant">
                          Output Sheets
                        </div>
                        <div className="font-body-md font-semibold text-on-surface tabular-nums mt-0.5">
                          {pdfPages.length || '—'}
                        </div>
                      </div>
                      <div className="p-3 rounded-xl bg-surface-container-low">
                        <div className="font-label-sm uppercase text-on-surface-variant">
                          Rotated
                        </div>
                        <div className="font-body-md font-semibold text-primary tabular-nums mt-0.5">
                          {pdfPages.filter((p) => (p.rotation || 0) !== 0).length}
                        </div>
                      </div>
                    </div>
                    <p className="font-body-sm text-on-surface-variant">
                      Drag cards directly in the grid, use arrow buttons, or hover any sheet to rotate, duplicate, or remove it.
                    </p>
                  </div>
                )}

                {/* Merge PDF */}
                {effectiveId === 'merge-pdf' && (
                  <div className="space-y-3">
                    <label className="block font-body-sm font-medium text-on-surface">
                      Output Filename
                      <input
                        type="text"
                        value={mergedFilename}
                        onChange={(e) => setMergedFilename(e.target.value)}
                        className="mt-1.5 w-full px-3 py-2 precision-input font-mono text-[13px]"
                      />
                    </label>
                    <p className="font-body-sm text-on-surface-variant">
                      Arrange PDFs with the up/down arrows in the staged input list.
                    </p>
                  </div>
                )}

                {/* Compress PDF — Manual Target Size Input Only */}
                {effectiveId === 'compress-pdf' && (
                  <div className="space-y-3">
                    <label
                      htmlFor="compress-target-size"
                      className="block font-body-md font-semibold text-on-surface"
                    >
                      Enter Desired File Size
                    </label>
                    <div className="flex items-stretch gap-2">
                      <input
                        id="compress-target-size"
                        type="number"
                        min="0.1"
                        step="any"
                        inputMode="decimal"
                        value={targetSizeInput}
                        onChange={(e) => {
                          setTargetSizeInput(e.target.value);
                          if (errorMsg) setErrorMsg('');
                        }}
                        placeholder="Enter target size (e.g. 150)"
                        className="flex-1 min-w-0 px-3 py-2.5 precision-input font-mono text-[13px] text-on-surface tabular-nums"
                      />
                      <select
                        aria-label="Target file size unit"
                        value={targetSizeUnit}
                        onChange={(e) => setTargetSizeUnit(e.target.value)}
                        className="w-20 px-2.5 py-2.5 precision-input font-mono text-[13px] font-medium text-on-surface"
                      >
                        <option value="KB">KB</option>
                        <option value="MB">MB</option>
                      </select>
                    </div>
                    <p className="font-body-sm text-on-surface-variant">
                      Toolora iteratively optimizes embedded images and PDF streams to reach your requested target size.
                    </p>
                  </div>
                )}

                {/* Split PDF */}
                {effectiveId === 'split-pdf' && (
                  <div className="space-y-4">
                    <div className="grid grid-cols-3 gap-1.5">
                      {[
                        { id: 'range', label: 'Range' },
                        { id: 'all', label: 'All (ZIP)' },
                        { id: 'every', label: 'Every N' },
                      ].map((m) => (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => setSplitMode(m.id)}
                          className={`py-2 px-2 rounded-lg font-body-sm font-medium transition-colors ${
                            splitMode === m.id
                              ? 'bg-primary-fixed text-primary'
                              : 'bg-surface-container-low text-on-surface-variant hover:bg-surface-container'
                          }`}
                        >
                          {m.label}
                        </button>
                      ))}
                    </div>
                    {splitMode === 'range' && (
                      <label className="block font-body-sm font-medium text-on-surface">
                        Pages to Extract (e.g. 1-3, 5)
                        <input
                          type="text"
                          value={splitRange}
                          onChange={(e) => setSplitRange(e.target.value)}
                          placeholder="1-3, 5"
                          className="mt-1.5 w-full px-3 py-2 precision-input font-mono text-[13px]"
                        />
                      </label>
                    )}
                    {splitMode === 'every' && (
                      <label className="block font-body-sm font-medium text-on-surface">
                        Pages per Chunk
                        <input
                          type="number"
                          min={1}
                          max={pdfMeta?.pageCount || 100}
                          value={splitEveryN}
                          onChange={(e) => setSplitEveryN(Number(e.target.value))}
                          className="mt-1.5 w-full px-3 py-2 precision-input font-mono text-[13px]"
                        />
                      </label>
                    )}
                  </div>
                )}

                {/* Add Images to PDF (as new pages) */}
                {effectiveId === 'add-images-to-pdf' && (
                  <div className="space-y-3.5">
                    <label className="block font-body-sm font-medium text-on-surface">
                      Insert Position
                      <select
                        value={addPosition}
                        onChange={(e) => setAddPosition(e.target.value)}
                        className="mt-1.5 w-full px-3 py-2 precision-input font-body-sm"
                      >
                        <option value="end">At End of PDF</option>
                        <option value="start">At Start of PDF</option>
                        <option value="after">After Specific Page</option>
                      </select>
                    </label>
                    {addPosition === 'after' && (
                      <label className="block font-body-sm font-medium text-on-surface">
                        Insert After Page #
                        <input
                          type="number"
                          min={0}
                          max={pdfMeta?.pageCount || 999}
                          value={addAfterPage}
                          onChange={(e) => setAddAfterPage(Number(e.target.value))}
                          className="mt-1 w-full px-3 py-1.5 precision-input font-mono text-[13px]"
                        />
                      </label>
                    )}
                    <label className="block font-body-sm font-medium text-on-surface">
                      New Page Size
                      <select
                        value={pdfPageSize}
                        onChange={(e) => setPdfPageSize(e.target.value)}
                        className="mt-1.5 w-full px-3 py-2 precision-input font-body-sm"
                      >
                        <option value="match">Match Existing PDF Page</option>
                        <option value="a4">A4 (210 × 297 mm)</option>
                        <option value="letter">US Letter</option>
                        <option value="fit">Fit to Image</option>
                      </select>
                    </label>
                  </div>
                )}

                {/* Insert Images into Existing PDF Pages (overlay) */}
                {effectiveId === 'insert-images-into-pdf' && (
                  <div className="space-y-3.5">
                    <div className="grid grid-cols-2 gap-3">
                      <label className="block font-body-sm font-medium text-on-surface">
                        Pages (blank = all)
                        <input
                          type="text"
                          value={stampPages}
                          onChange={(e) => setStampPages(e.target.value)}
                          placeholder="1-3, 5"
                          className="mt-1 w-full px-3 py-1.5 precision-input font-mono text-[13px]"
                        />
                      </label>
                      <label className="block font-body-sm font-medium text-on-surface">
                        Position
                        <select
                          value={stampPosition}
                          onChange={(e) => setStampPosition(e.target.value)}
                          className="mt-1 w-full px-2.5 py-1.5 precision-input font-body-sm"
                        >
                          <option value="bottom-right">Bottom Right</option>
                          <option value="bottom-center">Bottom Center</option>
                          <option value="bottom-left">Bottom Left</option>
                          <option value="top-right">Top Right</option>
                          <option value="top-center">Top Center</option>
                          <option value="top-left">Top Left</option>
                          <option value="center">Center</option>
                        </select>
                      </label>
                    </div>
                    <label className="block font-body-sm font-medium text-on-surface">
                      <div className="flex justify-between">
                        <span>Width Scale</span>
                        <span className="font-mono tabular-nums">{stampScale}%</span>
                      </div>
                      <input
                        type="range"
                        min={5}
                        max={85}
                        value={stampScale}
                        onChange={(e) => setStampScale(Number(e.target.value))}
                        className="w-full mt-1 accent-[#2563eb]"
                      />
                    </label>
                    <label className="block font-body-sm font-medium text-on-surface">
                      <div className="flex justify-between">
                        <span>Opacity</span>
                        <span className="font-mono tabular-nums">{stampOpacity}%</span>
                      </div>
                      <input
                        type="range"
                        min={10}
                        max={100}
                        value={stampOpacity}
                        onChange={(e) => setStampOpacity(Number(e.target.value))}
                        className="w-full mt-1 accent-[#2563eb]"
                      />
                    </label>
                  </div>
                )}

                {/* Replace PDF Pages with Images */}
                {effectiveId === 'replace-pages-with-images' && (
                  <div className="space-y-3">
                    <label className="block font-body-sm font-medium text-on-surface">
                      Replacement Page Size
                      <select
                        value={pdfPageSize}
                        onChange={(e) => setPdfPageSize(e.target.value)}
                        className="mt-1.5 w-full px-3 py-2 precision-input font-body-sm"
                      >
                        <option value="match">Match Original Page Size</option>
                        <option value="a4">A4</option>
                        <option value="letter">US Letter</option>
                        <option value="fit">Fit to Image</option>
                      </select>
                    </label>
                    <p className="font-body-sm text-on-surface-variant">
                      Upload 1 image to replace all selected pages, or one image per selected page in order.
                    </p>
                  </div>
                )}

                {/* JPG to PDF */}
                {effectiveId === 'jpg-to-pdf' && (
                  <div className="space-y-3">
                    <label className="block font-body-sm font-medium text-on-surface">
                      Page Size
                      <select
                        value={pdfPageSize}
                        onChange={(e) => setPdfPageSize(e.target.value)}
                        className="mt-1.5 w-full px-3 py-2 precision-input font-body-sm"
                      >
                        <option value="a4">A4 (210 × 297 mm)</option>
                        <option value="letter">US Letter (8.5 × 11 in)</option>
                        <option value="fit">Fit to Image Dimensions</option>
                      </select>
                    </label>
                    <label className="block font-body-sm font-medium text-on-surface">
                      <div className="flex justify-between">
                        <span>Margin</span>
                        <span className="font-mono tabular-nums">{pdfMargin} pt</span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={72}
                        value={pdfMargin}
                        onChange={(e) => setPdfMargin(Number(e.target.value))}
                        className="w-full mt-1 accent-[#2563eb]"
                      />
                    </label>
                  </div>
                )}

                {/* PDF to JPG */}
                {effectiveId === 'pdf-to-jpg' && (
                  <div className="space-y-3">
                    <label className="block font-body-sm font-medium text-on-surface">
                      Output Image Format
                      <select
                        value={pdfExportFormat}
                        onChange={(e) => setPdfExportFormat(e.target.value)}
                        className="mt-1.5 w-full px-3 py-2 precision-input font-body-sm"
                      >
                        <option value="jpg">JPG (Compact)</option>
                        <option value="png">PNG (Lossless)</option>
                      </select>
                    </label>
                    <label className="block font-body-sm font-medium text-on-surface">
                      Render DPI
                      <select
                        value={pdfExportDpi}
                        onChange={(e) => setPdfExportDpi(Number(e.target.value))}
                        className="mt-1.5 w-full px-3 py-2 precision-input font-body-sm"
                      >
                        <option value={100}>Web (100 DPI)</option>
                        <option value={150}>High Clarity (150 DPI)</option>
                        <option value={300}>Print Grade (300 DPI)</option>
                      </select>
                    </label>
                    <label className="block font-body-sm font-medium text-on-surface">
                      Pages (optional, e.g. 1-3)
                      <input
                        type="text"
                        value={pdfExportPages}
                        onChange={(e) => setPdfExportPages(e.target.value)}
                        placeholder="All pages"
                        className="mt-1 w-full px-3 py-1.5 precision-input font-mono text-[13px]"
                      />
                    </label>
                    {pdfExportFormat === 'jpg' && (
                      <label className="block font-body-sm font-medium text-on-surface">
                        <div className="flex justify-between">
                          <span>JPG Quality</span>
                          <span className="font-mono tabular-nums">{imageQuality}%</span>
                        </div>
                        <input
                          type="range"
                          min={40}
                          max={100}
                          value={imageQuality}
                          onChange={(e) => setImageQuality(Number(e.target.value))}
                          className="w-full mt-1 accent-[#2563eb]"
                        />
                      </label>
                    )}
                  </div>
                )}

                {/* Image tools */}
                {['image-compressor', 'webp-converter'].includes(effectiveId) && (
                  <div className="space-y-4">
                    <label className="block font-body-sm font-medium text-on-surface">
                      Output Format
                      <select
                        value={imageFormat}
                        onChange={(e) => setImageFormat(e.target.value)}
                        className="mt-1.5 w-full px-3 py-2 precision-input font-body-sm"
                      >
                        {effectiveId === 'image-compressor' && (
                          <option value="auto">Keep Original Format</option>
                        )}
                        <option value="image/webp">WebP (Recommended)</option>
                        <option value="image/avif">AVIF (Next-Gen)</option>
                        <option value="image/jpeg">JPEG (.jpg)</option>
                        <option value="image/png">PNG (Lossless)</option>
                      </select>
                    </label>
                    <label className="block font-body-sm font-medium text-on-surface">
                      <div className="flex justify-between">
                        <span>Compression Quality</span>
                        <span className="font-mono tabular-nums">{imageQuality}%</span>
                      </div>
                      <input
                        type="range"
                        min={15}
                        max={100}
                        value={imageQuality}
                        onChange={(e) => setImageQuality(Number(e.target.value))}
                        className="w-full mt-1 accent-[#2563eb]"
                      />
                    </label>
                  </div>
                )}

                {effectiveId === 'image-resizer' && (
                  <div className="space-y-4">
                    {origDims && (
                      <div className="px-3 py-2 rounded-lg bg-surface-container-low font-label-sm text-on-surface-variant tabular-nums">
                        Original: {origDims.width} × {origDims.height} px
                      </div>
                    )}
                    <div className="grid grid-cols-2 gap-3">
                      <label className="block font-body-sm font-medium text-on-surface">
                        Width (px)
                        <input
                          type="number"
                          min={1}
                          value={resizeWidth}
                          onChange={(e) => handleWidthChange(e.target.value)}
                          className="mt-1 w-full px-3 py-1.5 precision-input font-mono text-[13px]"
                        />
                      </label>
                      <label className="block font-body-sm font-medium text-on-surface">
                        Height (px)
                        <input
                          type="number"
                          min={1}
                          value={resizeHeight}
                          onChange={(e) => handleHeightChange(e.target.value)}
                          className="mt-1 w-full px-3 py-1.5 precision-input font-mono text-[13px]"
                        />
                      </label>
                    </div>
                    <label className="flex items-center justify-between gap-2 cursor-pointer">
                      <span className="font-body-sm text-on-surface">Lock Aspect Ratio</span>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={lockAspect}
                        onClick={() => setLockAspect((v) => !v)}
                        className={`w-9 h-5 rounded-full p-0.5 transition-colors ${
                          lockAspect ? 'bg-primary-container' : 'bg-outline-variant'
                        }`}
                      >
                        <span
                          className={`block w-4 h-4 rounded-full bg-white shadow transition-transform ${
                            lockAspect ? 'translate-x-4' : 'translate-x-0'
                          }`}
                        />
                      </button>
                    </label>
                    <div>
                      <span className="block font-label-sm uppercase text-on-surface-variant mb-1.5">
                        Quick Presets
                      </span>
                      <div className="grid grid-cols-2 gap-1.5">
                        {RESIZE_PRESETS.map((p) => (
                          <button
                            key={p.label}
                            type="button"
                            onClick={() => {
                              setLockAspect(false);
                              setResizeWidth(p.width);
                              setResizeHeight(p.height);
                            }}
                            className="px-2 py-1.5 rounded-lg bg-surface-container-low hover:bg-surface-container font-label-sm text-on-surface transition-colors"
                          >
                            {p.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                )}

                {effectiveId === 'excel-to-csv-pdf' && (
                  <div className="space-y-3">
                    <span className="block font-body-sm font-medium text-on-surface">
                      Export Format
                    </span>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setExcelFormat('csv')}
                        className={`py-2 px-3 rounded-lg font-body-sm font-medium ${
                          excelFormat === 'csv'
                            ? 'bg-primary-fixed text-primary'
                            : 'bg-surface-container-low text-on-surface-variant'
                        }`}
                      >
                        CSV (ZIP if multi-sheet)
                      </button>
                      <button
                        type="button"
                        onClick={() => setExcelFormat('pdf')}
                        className={`py-2 px-3 rounded-lg font-body-sm font-medium ${
                          excelFormat === 'pdf'
                            ? 'bg-primary-fixed text-primary'
                            : 'bg-surface-container-low text-on-surface-variant'
                        }`}
                      >
                        PDF Tables
                      </button>
                    </div>
                  </div>
                )}

                {effectiveId === 'csv-json-converter' && (
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setCsvMode('csv-to-json')}
                      className={`py-2 px-3 rounded-lg font-body-sm font-medium ${
                        csvMode === 'csv-to-json'
                          ? 'bg-primary-fixed text-primary'
                          : 'bg-surface-container-low text-on-surface-variant'
                      }`}
                    >
                      CSV → JSON
                    </button>
                    <button
                      type="button"
                      onClick={() => setCsvMode('json-to-csv')}
                      className={`py-2 px-3 rounded-lg font-body-sm font-medium ${
                        csvMode === 'json-to-csv'
                          ? 'bg-primary-fixed text-primary'
                          : 'bg-surface-container-low text-on-surface-variant'
                      }`}
                    >
                      JSON → CSV
                    </button>
                  </div>
                )}

                {effectiveId === 'text-to-pdf' && (
                  <label className="block font-body-sm font-medium text-on-surface">
                    Document Heading / Filename
                    <input
                      type="text"
                      value={textTitle}
                      onChange={(e) => setTextTitle(e.target.value)}
                      className="mt-1.5 w-full px-3 py-2 precision-input font-body-sm"
                    />
                  </label>
                )}

                {effectiveId === 'audio-trimmer' && (
                  <div className="space-y-3">
                    <div className="grid grid-cols-2 gap-3">
                      <label className="block font-body-sm font-medium text-on-surface">
                        Start (sec)
                        <input
                          type="number"
                          step="0.01"
                          min={0}
                          max={Math.max(0, Number((trimEnd - 0.1).toFixed(2)))}
                          value={Number(trimStart.toFixed(2))}
                          onChange={(e) => {
                            const val = parseFloat(e.target.value);
                            if (Number.isNaN(val)) return;
                            const maxStart = Math.max(0, trimEnd - 0.1);
                            setTrimStart(Math.round(Math.max(0, Math.min(val, maxStart)) * 100) / 100);
                          }}
                          className="mt-1 w-full px-3 py-1.5 precision-input font-mono text-[13px] tabular-nums"
                        />
                      </label>
                      <label className="block font-body-sm font-medium text-on-surface">
                        End (sec)
                        <input
                          type="number"
                          step="0.01"
                          min={Number((trimStart + 0.1).toFixed(2))}
                          max={audioData ? Number(audioData.duration.toFixed(2)) : 600}
                          value={Number(trimEnd.toFixed(2))}
                          onChange={(e) => {
                            const val = parseFloat(e.target.value);
                            if (Number.isNaN(val)) return;
                            const maxDur = audioData ? audioData.duration : 600;
                            const minEnd = Math.min(maxDur, trimStart + 0.1);
                            setTrimEnd(Math.round(Math.min(maxDur, Math.max(val, minEnd)) * 100) / 100);
                          }}
                          className="mt-1 w-full px-3 py-1.5 precision-input font-mono text-[13px] tabular-nums"
                        />
                      </label>
                    </div>
                    {audioData && (
                      <div className="px-3 py-2 rounded-lg bg-surface-container-low flex items-center justify-between font-label-sm text-on-surface-variant tabular-nums">
                        <span>Clip Duration</span>
                        <strong className="text-primary">
                          {Math.max(0, trimEnd - trimStart).toFixed(2)}s
                        </strong>
                      </div>
                    )}
                  </div>
                )}

                {/* Progress Bar */}
                {processing && (
                  <div className="space-y-1.5">
                    <div className="flex justify-between font-label-sm text-primary gap-2">
                      <span className="truncate">{stageText || 'Processing…'}</span>
                      <span className="tabular-nums shrink-0">{progress}%</span>
                    </div>
                    <div className="h-1.5 rounded-full bg-surface-container overflow-hidden">
                      <div
                        className="h-full bg-primary-container transition-all duration-200"
                        style={{ width: `${progress}%` }}
                      />
                    </div>
                  </div>
                )}

                {/* Execute Button */}
                <button
                  type="button"
                  disabled={processing || uploadingLocal}
                  onClick={executeTool}
                  className="w-full py-3 px-4 rounded-lg bg-primary-container hover:bg-primary disabled:opacity-50 text-on-primary font-body-md font-medium shadow-[inset_0_1px_0_rgba(255,255,255,0.15)] transition-all active:scale-[0.99] flex items-center justify-center gap-2"
                >
                  <span className="material-symbols-outlined text-[20px]">
                    {processing ? 'hourglass_top' : 'bolt'}
                  </span>
                  <span>
                    {processing
                      ? effectiveId === 'compress-pdf'
                        ? 'Compressing…'
                        : 'Processing…'
                      : effectiveId === 'compress-pdf'
                      ? 'Compress PDF'
                      : `Run ${tool.name}`}
                  </span>
                </button>
              </>
            )}
          </div>

          {/* Mini Sandbox Security Assurance Card */}
          <div className="rounded-2xl bg-surface-container-low p-5 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="font-label-sm font-mono text-on-surface-variant">
                RUNTIME ISOLATION
              </span>
              <span className="px-2 py-0.5 rounded bg-tertiary-fixed text-on-tertiary-fixed font-label-sm font-semibold">
                AUTO-PURGE
              </span>
            </div>
            <p className="font-body-sm text-on-surface-variant leading-relaxed">
              {usesBackendPdf
                ? 'Processed via isolated Python PyMuPDF/pypdf workers with magic-byte verification, SHA-256 checksums, and automatic 60-minute disk purge.'
                : 'Files are verified locally with zero watermarks and automatic temporary cleanup.'}
            </p>
            <Link
              to="/security-and-privacy"
              className="inline-flex items-center gap-1 font-body-sm text-primary font-medium hover:underline"
            >
              <span>Inspect Sandbox Architecture</span>
              <span className="material-symbols-outlined text-[15px]">arrow_forward</span>
            </Link>
          </div>
        </aside>
      </div>
    </div>
  );
}
