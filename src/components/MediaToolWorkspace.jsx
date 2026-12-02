import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  DndContext,
  PointerSensor,
  TouchSensor,
  closestCenter,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import {
  SortableContext,
  arrayMove,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { useWorkspace } from '../context/WorkspaceContext';
import { formatBytes } from '../engines/fileUtils';
import { decodeAudioFile } from '../engines/documentEngine';
import {
  createMediaJob,
  deleteBackendJob,
  getBackendFileDownloadUrl,
  getBackendJobDownloadUrl,
  probeBackendMedia,
  uploadFilesToBackend,
  waitForBackendJob,
} from '../services/apiClient';
import InteractiveAudioWaveform from './InteractiveAudioWaveform';

export const MEDIA_TOOL_IDS = new Set([
  'video-to-audio',
  'audio-to-video',
  'audio-converter',
  'audio-compressor',
  'audio-trimmer',
  'audio-merger',
  'mp4-compressor',
  'gif-generator',
  'video-merger',
]);

const TOOL_CONFIG = {
  'video-to-audio': {
    endpoint: '/video-to-audio',
    uploadHeading: 'Upload Video',
    uploadHint: 'Supports MP4, MOV, WebM, MKV, AVI and more',
    buttonLabel: 'Convert to Audio',
    downloadLabel: 'Download Audio',
    anotherLabel: 'Convert Another File',
    step2Heading: 'Choose Output Format',
  },
  'audio-to-video': {
    endpoint: '/audio-to-video',
    uploadHeading: 'Upload Audio',
    uploadHint: 'Supports MP3, WAV, AAC, FLAC, M4A and OGG',
    buttonLabel: 'Create Video',
    downloadLabel: 'Download Video',
    anotherLabel: 'Create Another Video',
    step2Heading: 'Choose Background',
  },
  'audio-converter': {
    endpoint: '/audio/convert',
    uploadHeading: 'Upload Audio',
    uploadHint: 'Supports MP3, WAV, AAC, M4A, FLAC and OGG',
    buttonLabel: 'Convert Audio',
    downloadLabel: 'Download Audio',
    anotherLabel: 'Convert Another File',
    step2Heading: 'Choose Output Format',
  },
  'audio-compressor': {
    endpoint: '/audio/compress',
    uploadHeading: 'Upload Audio',
    uploadHint: 'Supports MP3, WAV, AAC, M4A, FLAC and OGG',
    buttonLabel: 'Compress Audio',
    downloadLabel: 'Download Audio',
    anotherLabel: 'Compress Another File',
    step2Heading: 'Enter Desired File Size',
  },
  'audio-trimmer': {
    endpoint: '/audio/cut',
    uploadHeading: 'Upload Audio',
    uploadHint: 'Supports MP3, WAV, AAC, M4A, FLAC and OGG',
    buttonLabel: 'Cut Audio',
    downloadLabel: 'Download Audio',
    anotherLabel: 'Cut Another File',
    step2Heading: 'Choose Start & End Time',
  },
  'audio-merger': {
    endpoint: '/audio/merge',
    uploadHeading: 'Upload Audio Files',
    uploadHint: 'Select 2 or more clips — drag to change the order',
    buttonLabel: 'Merge Audio',
    downloadLabel: 'Download Merged Audio',
    anotherLabel: 'Merge More Files',
    step2Heading: 'Arrange Clip Order',
  },
  'mp4-compressor': {
    endpoint: '/video/compress',
    uploadHeading: 'Upload Video',
    uploadHint: 'Supports MP4, MOV, WebM, MKV and AVI',
    buttonLabel: 'Compress Video',
    downloadLabel: 'Download Video',
    anotherLabel: 'Compress Another Video',
    step2Heading: 'Enter Desired File Size',
  },
  'gif-generator': {
    endpoint: '/video/to-gif',
    uploadHeading: 'Upload Video',
    uploadHint: 'Supports MP4, MOV, WebM, MKV and AVI',
    buttonLabel: 'Convert to GIF',
    downloadLabel: 'Download GIF',
    anotherLabel: 'Create Another GIF',
    step2Heading: 'Select Portion to Convert',
  },
  'video-merger': {
    endpoint: '/video/merge',
    uploadHeading: 'Upload Videos',
    uploadHint: 'Select 2 or more videos — drag to change the order',
    buttonLabel: 'Merge Videos',
    downloadLabel: 'Download MP4',
    anotherLabel: 'Merge More Videos',
    step2Heading: 'Arrange Video Order',
  },
};

function SortableMediaItem({ item, index, total, onMove, onRemove }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: item.id,
  });
  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
  };
  return (
    <div
      ref={setNodeRef}
      style={style}
      className={`min-h-[48px] px-3 py-2 rounded-xl border flex items-center justify-between gap-3 bg-surface-container-lowest transition-shadow ${
        isDragging ? 'border-primary shadow-md ring-2 ring-primary/20 z-10' : 'border-outline-variant/30'
      }`}
    >
      <div className="flex items-center gap-2.5 min-w-0">
        <button
          type="button"
          {...attributes}
          {...listeners}
          className="p-1 rounded text-outline hover:text-on-surface cursor-grab active:cursor-grabbing shrink-0"
          title="Drag to reorder"
        >
          <span className="material-symbols-outlined text-[18px]">drag_indicator</span>
        </button>
        <span className="w-6 h-6 rounded-md bg-surface-container text-primary font-label-sm font-semibold flex items-center justify-center shrink-0 tabular-nums">
          {index + 1}
        </span>
        <div className="min-w-0">
          <p className="font-body-sm font-medium text-on-surface truncate">{item.name}</p>
          <p className="font-label-sm text-outline tabular-nums">
            {formatBytes(item.size)}
            {item.duration ? ` • ${item.duration.toFixed(1)}s` : ''}
          </p>
        </div>
      </div>
      <div className="flex items-center gap-1 shrink-0">
        <button
          type="button"
          disabled={index === 0}
          onClick={() => onMove(index, -1)}
          className="p-1 rounded text-on-surface-variant hover:bg-surface-container disabled:opacity-30"
          title="Move up"
        >
          <span className="material-symbols-outlined text-[16px]">arrow_upward</span>
        </button>
        <button
          type="button"
          disabled={index === total - 1}
          onClick={() => onMove(index, 1)}
          className="p-1 rounded text-on-surface-variant hover:bg-surface-container disabled:opacity-30"
          title="Move down"
        >
          <span className="material-symbols-outlined text-[16px]">arrow_downward</span>
        </button>
        <button
          type="button"
          onClick={() => onRemove(item.id)}
          className="p-1 rounded text-on-surface-variant hover:text-error hover:bg-error-container/40"
          title="Remove"
        >
          <span className="material-symbols-outlined text-[16px]">delete</span>
        </button>
      </div>
    </div>
  );
}

export default function MediaToolWorkspace({ tool }) {
  const effectiveId = tool.aliasOf || tool.id;
  const cfg = TOOL_CONFIG[effectiveId] || TOOL_CONFIG['video-to-audio'];
  const { recordOperation, showToast } = useWorkspace();

  const [files, setFiles] = useState([]);
  const [isDragging, setIsDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadPct, setUploadPct] = useState(0);
  const [processing, setProcessing] = useState(false);
  const [progress, setProgress] = useState(0);
  const [stageText, setStageText] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [result, setResult] = useState(null);
  const [moreOptionsOpen, setMoreOptionsOpen] = useState(false);

  // Format & quality options
  const [outputFormat, setOutputFormat] = useState('mp3');
  const [audioQuality, setAudioQuality] = useState('standard');

  // Target size options (Audio Compressor & Video Compressor)
  const [targetSizeInput, setTargetSizeInput] = useState('');
  const [targetSizeUnit, setTargetSizeUnit] = useState('MB');

  // Audio to Video background options
  const [bgType, setBgType] = useState('image');
  const [bgColor, setBgColor] = useState('#1e293b');
  const [bgImage, setBgImage] = useState(null);

  // Trim / Cut / GIF timing options
  const [startTime, setStartTime] = useState('');
  const [endTime, setEndTime] = useState('');
  const [gifFps, setGifFps] = useState(12);
  const [gifWidth, setGifWidth] = useState(480);

  // Decoded waveform for Audio Cutter
  const [audioWaveform, setAudioWaveform] = useState(null);

  const fileInputRef = useRef(null);
  const bgImageInputRef = useRef(null);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 140, tolerance: 6 } })
  );

  // Reset state cleanly when switching tools
  useEffect(() => {
    setFiles([]);
    setResult(null);
    setErrorMsg('');
    setProgress(0);
    setStageText('');
    setMoreOptionsOpen(false);
    setOutputFormat('mp3');
    setAudioQuality('standard');
    setTargetSizeInput('');
    setTargetSizeUnit(effectiveId === 'audio-compressor' ? 'MB' : 'MB');
    setBgType('image');
    setBgImage(null);
    setStartTime('');
    setEndTime('');
    setAudioWaveform(null);
  }, [effectiveId]);

  const handleResetAll = () => {
    setFiles([]);
    setResult(null);
    setErrorMsg('');
    setProgress(0);
    setStageText('');
    setBgImage(null);
    setStartTime('');
    setEndTime('');
    setAudioWaveform(null);
  };

  const handleUploadFiles = async (fileList) => {
    const raw = Array.from(fileList || []);
    if (raw.length === 0) return;
    setErrorMsg('');
    setResult(null);
    setUploading(true);
    setUploadPct(5);

    try {
      const res = await uploadFilesToBackend(raw, (pct) => setUploadPct(pct));
      const uploaded = await Promise.all(
        (res.files || []).map(async (sf, idx) => {
          let probe = null;
          try {
            probe = await probeBackendMedia(sf.id);
          } catch {
            probe = null;
          }
          return {
            id: sf.id,
            serverId: sf.id,
            file: raw[idx] || null,
            name: sf.originalName,
            size: sf.sizeBytes,
            mime: sf.detectedMime,
            ext: sf.ext,
            duration: probe?.duration || 0,
            width: probe?.video?.width || 0,
            height: probe?.video?.height || 0,
            streamUrl: getBackendFileDownloadUrl(sf.id, { inline: true }),
          };
        })
      );

      if (tool.multiple) {
        setFiles((prev) => [...prev, ...uploaded]);
      } else {
        const first = uploaded[0];
        setFiles([first]);
        if (effectiveId === 'audio-trimmer') {
          setStartTime('0');
          setEndTime(first.duration ? first.duration.toFixed(2) : '');
          if (first.file) {
            decodeAudioFile(first.file)
              .then((wf) => {
                setAudioWaveform(wf);
                setStartTime('0');
                setEndTime(wf.duration.toFixed(2));
              })
              .catch(() => setAudioWaveform(null));
          }
        } else if (effectiveId === 'gif-generator' && first.duration) {
          setStartTime('0');
          setEndTime(Math.min(first.duration, 6).toFixed(1));
        }
      }
    } catch (err) {
      setErrorMsg(err.message || 'Could not upload file.');
    } finally {
      setUploading(false);
      setUploadPct(0);
    }
  };

  const handleUploadBgImage = async (fileList) => {
    const raw = Array.from(fileList || [])[0];
    if (!raw) return;
    setErrorMsg('');
    setUploading(true);
    try {
      const res = await uploadFilesToBackend([raw]);
      const sf = res.files[0];
      setBgImage({
        id: sf.id,
        name: sf.originalName,
        size: sf.sizeBytes,
        previewUrl: sf.previewUrl || URL.createObjectURL(raw),
      });
    } catch (err) {
      setErrorMsg(err.message || 'Could not upload image.');
    } finally {
      setUploading(false);
    }
  };

  const handleMove = (idx, dir) => {
    setFiles((prev) => {
      const target = idx + dir;
      if (target < 0 || target >= prev.length) return prev;
      return arrayMove(prev, idx, target);
    });
  };

  const handleExecute = async () => {
    setErrorMsg('');
    setResult(null);

    if (files.length === 0) {
      setErrorMsg('Please upload a file first.');
      return;
    }

    let fileIds = files.map((f) => f.serverId);
    let options = {};

    if (effectiveId === 'video-to-audio') {
      options = {
        format: outputFormat,
        quality: audioQuality,
        startTime: startTime.trim() || undefined,
        endTime: endTime.trim() || undefined,
      };
    } else if (effectiveId === 'audio-to-video') {
      if (bgType === 'image') {
        if (!bgImage) {
          setErrorMsg('Please select a background image, or switch to Solid Colour.');
          return;
        }
        fileIds = [files[0].serverId, bgImage.id];
      }
      options = {
        backgroundType: bgType,
        backgroundColor: bgColor,
      };
    } else if (effectiveId === 'audio-converter') {
      options = { format: outputFormat };
    } else if (effectiveId === 'audio-compressor' || effectiveId === 'mp4-compressor') {
      const num = Number(targetSizeInput);
      if (!targetSizeInput.trim() || !Number.isFinite(num) || num <= 0) {
        setErrorMsg('Please enter a positive target file size.');
        return;
      }
      options = { targetSize: num, targetUnit: targetSizeUnit };
    } else if (effectiveId === 'audio-trimmer') {
      options = {
        startTime: startTime === '' ? 0 : Number(startTime),
        endTime: endTime === '' ? undefined : Number(endTime),
        format: 'mp3',
      };
    } else if (effectiveId === 'audio-merger' || effectiveId === 'video-merger') {
      if (files.length < 2) {
        setErrorMsg('Please upload at least 2 files to merge.');
        return;
      }
    } else if (effectiveId === 'gif-generator') {
      options = {
        startTime: startTime.trim() || '0',
        endTime: endTime.trim() || undefined,
        fps: Number(gifFps),
        width: Number(gifWidth),
      };
    }

    setProcessing(true);
    setProgress(5);
    setStageText('Starting…');

    try {
      const { job } = await createMediaJob(cfg.endpoint, { fileIds, options });
      const completed = await waitForBackendJob(job.id, (updated) => {
        setProgress(updated.progress || 0);
        setStageText(updated.stage || 'Working…');
      });

      const finalResult = {
        jobId: completed.id,
        filename: completed.output.filename,
        mimeType: completed.output.mimeType,
        sizeBytes: completed.output.sizeBytes,
        downloadUrl: getBackendJobDownloadUrl(completed.id),
        previewUrl: getBackendJobDownloadUrl(completed.id, { inline: true }),
        summary: completed.summary,
        metadata: completed.metadata || {},
        elapsedMs: completed.elapsedMs,
      };
      setResult(finalResult);
      recordOperation({
        toolId: tool.id,
        toolName: tool.name,
        filename: finalResult.filename,
        size: finalResult.sizeBytes,
        elapsedMs: finalResult.elapsedMs,
        summary: finalResult.summary,
      });
      showToast(`${tool.name} is ready to download.`, 'success');
    } catch (err) {
      setErrorMsg(err.message || 'Something went wrong while converting your file.');
    } finally {
      setProcessing(false);
    }
  };

  const handleDeleteOutput = async () => {
    if (result?.jobId) {
      try {
        await deleteBackendJob(result.jobId);
      } catch {
        // ignore
      }
    }
    handleResetAll();
  };

  const isCompressor = effectiveId === 'audio-compressor' || effectiveId === 'mp4-compressor';

  return (
    <div className="max-w-5xl mx-auto px-6 lg:px-12 py-10 w-full space-y-6">
      {/* Breadcrumb */}
      <nav className="flex items-center gap-1.5 font-body-sm text-on-surface-variant">
        <Link to="/" className="hover:text-on-surface transition-colors">
          Home
        </Link>
        <span className="material-symbols-outlined text-[15px]">chevron_right</span>
        <Link to={tool.categoryPath} className="hover:text-on-surface transition-colors capitalize">
          {tool.category === 'audio' ? 'Audio Tools' : 'Video Tools'}
        </Link>
        <span className="material-symbols-outlined text-[15px]">chevron_right</span>
        <span className="text-on-surface font-medium">{tool.name}</span>
      </nav>

      {/* Clean Beginner-Friendly Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-4">
          <div className="w-12 h-12 rounded-2xl bg-surface-container-lowest shadow-sm border border-outline-variant/30 text-primary flex items-center justify-center shrink-0">
            <span className="material-symbols-outlined text-[26px]">{tool.icon}</span>
          </div>
          <div>
            <h1 className="font-headline-lg-mobile text-headline-lg-mobile sm:font-headline-lg sm:text-headline-lg font-bold text-on-surface tracking-tight">
              {tool.name}
            </h1>
            <p className="font-body-md text-on-surface-variant mt-0.5">{tool.description}</p>
          </div>
        </div>
        <Link
          to="/all-tools-directory"
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-surface-container hover:bg-surface-container-high text-on-surface font-body-sm font-medium transition-colors w-fit shrink-0"
        >
          <span className="material-symbols-outlined text-[17px]">apps</span>
          <span>All Tools</span>
        </Link>
      </div>

      {/* Step 1: Upload Card */}
      <div className="bg-surface-container-lowest rounded-2xl shadow-sm border border-outline-variant/30 p-6 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="font-body-lg font-semibold text-on-surface">
            Step 1: {cfg.uploadHeading}
          </h2>
          {files.length > 0 && (
            <button
              type="button"
              onClick={handleResetAll}
              className="font-body-sm text-on-surface-variant hover:text-error transition-colors"
            >
              Clear
            </button>
          )}
        </div>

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
            if (e.dataTransfer?.files?.length) handleUploadFiles(e.dataTransfer.files);
          }}
          className={`relative rounded-xl border-[1.5px] border-dashed py-9 px-6 flex flex-col items-center justify-center text-center cursor-pointer transition-all ${
            isDragging
              ? 'border-primary-container bg-primary-container/[0.06] ring-2 ring-primary/20'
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
                handleUploadFiles(e.target.files);
                e.target.value = '';
              }
            }}
          />
          <div className="w-12 h-12 rounded-xl bg-surface-container-lowest shadow-sm text-primary-container flex items-center justify-center mb-3">
            <span className="material-symbols-outlined text-[28px]">
              {uploading ? 'hourglass_top' : 'cloud_upload'}
            </span>
          </div>
          <p className="font-body-md font-semibold text-on-surface">
            {uploading
              ? `Uploading (${uploadPct}%)…`
              : files.length > 0 && tool.multiple
              ? 'Drop more files or click to add'
              : 'Drag and drop your file here, or click to browse'}
          </p>
          <p className="font-body-sm text-on-surface-variant mt-1">{cfg.uploadHint}</p>
          <button
            type="button"
            disabled={uploading}
            onClick={() => fileInputRef.current?.click()}
            className="mt-4 relative z-20 px-5 py-2 rounded-lg bg-primary-container hover:bg-primary disabled:opacity-60 text-on-primary font-body-sm font-medium shadow-sm inline-flex items-center gap-1.5"
          >
            <span className="material-symbols-outlined text-[18px]">add_circle</span>
            <span>Browse Device</span>
          </button>
        </div>

        {/* Uploaded File Summary / Sortable Merger List */}
        {files.length > 0 && tool.multiple && (
          <DndContext
            sensors={sensors}
            collisionDetection={closestCenter}
            onDragEnd={(event) => {
              const { active, over } = event;
              if (over && active.id !== over.id) {
                setFiles((prev) => {
                  const oldIdx = prev.findIndex((f) => f.id === active.id);
                  const newIdx = prev.findIndex((f) => f.id === over.id);
                  return oldIdx >= 0 && newIdx >= 0 ? arrayMove(prev, oldIdx, newIdx) : prev;
                });
              }
            }}
          >
            <SortableContext items={files.map((f) => f.id)} strategy={verticalListSortingStrategy}>
              <div className="space-y-2">
                {files.map((item, idx) => (
                  <SortableMediaItem
                    key={item.id}
                    item={item}
                    index={idx}
                    total={files.length}
                    onMove={handleMove}
                    onRemove={(id) => setFiles((prev) => prev.filter((f) => f.id !== id))}
                  />
                ))}
              </div>
            </SortableContext>
          </DndContext>
        )}

        {files.length > 0 && !tool.multiple && (
          <div className="p-3.5 rounded-xl bg-surface-container-low flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <span className="px-2 py-1 rounded bg-surface-container text-primary font-label-sm font-semibold">
                {files[0].ext}
              </span>
              <div className="min-w-0">
                <p className="font-body-sm font-semibold text-on-surface truncate">{files[0].name}</p>
                <p className="font-label-sm text-on-surface-variant tabular-nums">
                  {formatBytes(files[0].size)}
                  {files[0].duration ? ` • ${files[0].duration.toFixed(1)}s` : ''}
                  {files[0].width ? ` • ${files[0].width}×${files[0].height}` : ''}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={handleResetAll}
              className="font-body-sm text-on-surface-variant hover:text-error"
            >
              Replace
            </button>
          </div>
        )}

        {/* Source Preview for Audio Cutter & Video to GIF */}
        {effectiveId === 'audio-trimmer' && audioWaveform && (
          <InteractiveAudioWaveform
            audioData={audioWaveform}
            trimStart={Number(startTime) || 0}
            trimEnd={Number(endTime) || audioWaveform.duration}
            onChangeRange={(s, e) => {
              setStartTime(s.toFixed(2));
              setEndTime(e.toFixed(2));
            }}
          />
        )}

        {effectiveId === 'audio-trimmer' && files.length > 0 && !audioWaveform && (
          <audio controls src={files[0].streamUrl} className="w-full" />
        )}

        {effectiveId === 'gif-generator' && files.length > 0 && (
          <video
            controls
            src={files[0].streamUrl}
            className="w-full max-h-64 rounded-xl bg-black/90 object-contain"
          />
        )}
      </div>

      {/* Step 2 & Step 3: Choose & Convert Card */}
      <div className="bg-surface-container-lowest rounded-2xl shadow-sm border border-outline-variant/30 p-6 space-y-5">
        <h2 className="font-body-lg font-semibold text-on-surface">
          Step 2: {cfg.step2Heading}
        </h2>

        {/* Video to Audio */}
        {effectiveId === 'video-to-audio' && (
          <div className="space-y-4">
            <label className="block font-body-sm font-medium text-on-surface max-w-xs">
              Output Format
              <select
                value={outputFormat}
                onChange={(e) => setOutputFormat(e.target.value)}
                className="mt-1.5 w-full px-3 py-2.5 precision-input font-body-md"
              >
                <option value="mp3">MP3 (Best for everyday use)</option>
                <option value="wav">WAV (Uncompressed)</option>
                <option value="aac">AAC</option>
                <option value="m4a">M4A (Apple &amp; Mobile)</option>
              </select>
            </label>

            <div>
              <button
                type="button"
                onClick={() => setMoreOptionsOpen((v) => !v)}
                className="inline-flex items-center gap-1 font-body-sm font-medium text-primary hover:underline"
              >
                <span>More Options</span>
                <span className="material-symbols-outlined text-[17px]">
                  {moreOptionsOpen ? 'expand_less' : 'expand_more'}
                </span>
              </button>
              {moreOptionsOpen && (
                <div className="mt-3 p-4 rounded-xl bg-surface-container-low grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <label className="block font-body-sm font-medium text-on-surface">
                    Audio Quality
                    <select
                      value={audioQuality}
                      onChange={(e) => setAudioQuality(e.target.value)}
                      className="mt-1 w-full px-3 py-2 precision-input font-body-sm"
                    >
                      <option value="standard">Standard (Recommended)</option>
                      <option value="high">High Quality</option>
                      <option value="small">Smaller File</option>
                    </select>
                  </label>
                  <label className="block font-body-sm font-medium text-on-surface">
                    Start Time (sec)
                    <input
                      type="text"
                      value={startTime}
                      onChange={(e) => setStartTime(e.target.value)}
                      placeholder="e.g. 0 or 0:10"
                      className="mt-1 w-full px-3 py-2 precision-input font-mono text-[13px]"
                    />
                  </label>
                  <label className="block font-body-sm font-medium text-on-surface">
                    End Time (sec)
                    <input
                      type="text"
                      value={endTime}
                      onChange={(e) => setEndTime(e.target.value)}
                      placeholder="e.g. 30 or 1:00"
                      className="mt-1 w-full px-3 py-2 precision-input font-mono text-[13px]"
                    />
                  </label>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Audio to Video */}
        {effectiveId === 'audio-to-video' && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-2 max-w-sm">
              <button
                type="button"
                onClick={() => setBgType('image')}
                className={`py-2.5 px-4 rounded-xl font-body-sm font-medium inline-flex items-center justify-center gap-2 transition-colors ${
                  bgType === 'image'
                    ? 'bg-primary-fixed text-primary ring-1 ring-primary/30'
                    : 'bg-surface-container-low text-on-surface-variant hover:bg-surface-container'
                }`}
              >
                <span className="material-symbols-outlined text-[18px]">image</span>
                <span>Upload Image</span>
              </button>
              <button
                type="button"
                onClick={() => setBgType('color')}
                className={`py-2.5 px-4 rounded-xl font-body-sm font-medium inline-flex items-center justify-center gap-2 transition-colors ${
                  bgType === 'color'
                    ? 'bg-primary-fixed text-primary ring-1 ring-primary/30'
                    : 'bg-surface-container-low text-on-surface-variant hover:bg-surface-container'
                }`}
              >
                <span className="material-symbols-outlined text-[18px]">palette</span>
                <span>Solid Colour</span>
              </button>
            </div>

            {bgType === 'image' ? (
              <div className="space-y-3">
                <input
                  ref={bgImageInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp"
                  className="hidden"
                  onChange={(e) => {
                    if (e.target.files?.length) {
                      handleUploadBgImage(e.target.files);
                      e.target.value = '';
                    }
                  }}
                />
                {bgImage ? (
                  <div className="p-3 rounded-xl bg-surface-container-low flex flex-col sm:flex-row items-center gap-4">
                    <img
                      src={bgImage.previewUrl}
                      alt={bgImage.name}
                      className="w-36 h-24 rounded-lg object-cover bg-surface-container-lowest border border-outline-variant/30"
                    />
                    <div className="flex-1 min-w-0 text-center sm:text-left">
                      <p className="font-body-sm font-semibold text-on-surface truncate">
                        {bgImage.name}
                      </p>
                      <p className="font-label-sm text-on-surface-variant">
                        {formatBytes(bgImage.size)}
                      </p>
                      <button
                        type="button"
                        onClick={() => bgImageInputRef.current?.click()}
                        className="mt-2 px-3 py-1.5 rounded-lg bg-surface-container hover:bg-surface-container-high text-on-surface font-body-sm font-medium"
                      >
                        Replace Image
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => bgImageInputRef.current?.click()}
                    className="w-full sm:w-auto px-5 py-3 rounded-xl bg-surface-container hover:bg-surface-container-high text-on-surface font-body-sm font-medium inline-flex items-center gap-2"
                  >
                    <span className="material-symbols-outlined text-[19px] text-primary">
                      add_photo_alternate
                    </span>
                    <span>Select Picture (JPG, PNG, WebP)</span>
                  </button>
                )}
              </div>
            ) : (
              <div className="flex items-center gap-4 p-4 rounded-xl bg-surface-container-low max-w-sm">
                <input
                  type="color"
                  value={bgColor}
                  onChange={(e) => setBgColor(e.target.value)}
                  className="w-14 h-12 rounded-lg border border-outline-variant cursor-pointer bg-transparent"
                  aria-label="Pick background colour"
                />
                <div>
                  <p className="font-body-sm font-semibold text-on-surface">Background Colour</p>
                  <p className="font-mono text-label-sm text-on-surface-variant uppercase">
                    {bgColor}
                  </p>
                </div>
              </div>
            )}

            <div className="text-body-sm text-on-surface-variant">
              Output Video Format: <strong className="text-on-surface">MP4</strong>
            </div>
          </div>
        )}

        {/* Audio Converter */}
        {effectiveId === 'audio-converter' && (
          <label className="block font-body-sm font-medium text-on-surface max-w-xs">
            Convert To
            <select
              value={outputFormat}
              onChange={(e) => setOutputFormat(e.target.value)}
              className="mt-1.5 w-full px-3 py-2.5 precision-input font-body-md"
            >
              <option value="mp3">MP3</option>
              <option value="wav">WAV</option>
              <option value="aac">AAC</option>
              <option value="m4a">M4A</option>
              <option value="flac">FLAC</option>
              <option value="ogg">OGG</option>
            </select>
          </label>
        )}

        {/* Audio Compressor & Video Compressor — Manual Target Size Only */}
        {isCompressor && (
          <div className="space-y-2 max-w-md">
            <div className="flex items-stretch gap-2">
              <input
                type="number"
                min="0.1"
                step="any"
                inputMode="decimal"
                value={targetSizeInput}
                onChange={(e) => {
                  setTargetSizeInput(e.target.value);
                  if (errorMsg) setErrorMsg('');
                }}
                placeholder={
                  effectiveId === 'audio-compressor'
                    ? 'Enter target size (e.g. 2)'
                    : 'Enter target size (e.g. 25)'
                }
                className="flex-1 min-w-0 px-3 py-2.5 precision-input font-mono text-[14px] text-on-surface tabular-nums"
              />
              <select
                aria-label="Size unit"
                value={targetSizeUnit}
                onChange={(e) => setTargetSizeUnit(e.target.value)}
                className="w-24 px-3 py-2.5 precision-input font-mono text-[14px] font-medium text-on-surface"
              >
                <option value="KB">KB</option>
                <option value="MB">MB</option>
                {effectiveId === 'mp4-compressor' && <option value="GB">GB</option>}
              </select>
            </div>
            <p className="font-body-sm text-on-surface-variant">
              We will shrink your file as close to your desired size as possible without cutting it short.
            </p>
          </div>
        )}

        {/* Audio Cutter */}
        {effectiveId === 'audio-trimmer' && (
          <div className="grid grid-cols-2 gap-3 max-w-sm">
            <label className="block font-body-sm font-medium text-on-surface">
              Start Time (sec)
              <input
                type="number"
                step="0.1"
                min={0}
                value={startTime}
                onChange={(e) => setStartTime(e.target.value)}
                placeholder="0"
                className="mt-1 w-full px-3 py-2 precision-input font-mono text-[13px]"
              />
            </label>
            <label className="block font-body-sm font-medium text-on-surface">
              End Time (sec)
              <input
                type="number"
                step="0.1"
                min={0.1}
                value={endTime}
                onChange={(e) => setEndTime(e.target.value)}
                placeholder="15"
                className="mt-1 w-full px-3 py-2 precision-input font-mono text-[13px]"
              />
            </label>
          </div>
        )}

        {/* Video to GIF */}
        {effectiveId === 'gif-generator' && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3 max-w-sm">
              <label className="block font-body-sm font-medium text-on-surface">
                Start Time (sec)
                <input
                  type="number"
                  step="0.1"
                  min={0}
                  value={startTime}
                  onChange={(e) => setStartTime(e.target.value)}
                  placeholder="0"
                  className="mt-1 w-full px-3 py-2 precision-input font-mono text-[13px]"
                />
              </label>
              <label className="block font-body-sm font-medium text-on-surface">
                End Time (sec)
                <input
                  type="number"
                  step="0.1"
                  min={0.2}
                  value={endTime}
                  onChange={(e) => setEndTime(e.target.value)}
                  placeholder="5"
                  className="mt-1 w-full px-3 py-2 precision-input font-mono text-[13px]"
                />
              </label>
            </div>
            <div>
              <button
                type="button"
                onClick={() => setMoreOptionsOpen((v) => !v)}
                className="inline-flex items-center gap-1 font-body-sm font-medium text-primary hover:underline"
              >
                <span>More Options</span>
                <span className="material-symbols-outlined text-[17px]">
                  {moreOptionsOpen ? 'expand_less' : 'expand_more'}
                </span>
              </button>
              {moreOptionsOpen && (
                <div className="mt-3 p-4 rounded-xl bg-surface-container-low grid grid-cols-2 gap-3 max-w-md">
                  <label className="block font-body-sm font-medium text-on-surface">
                    Smoothness
                    <select
                      value={gifFps}
                      onChange={(e) => setGifFps(Number(e.target.value))}
                      className="mt-1 w-full px-3 py-2 precision-input font-body-sm"
                    >
                      <option value={8}>Compact (Smaller GIF)</option>
                      <option value={12}>Balanced (Recommended)</option>
                      <option value={16}>Smooth</option>
                    </select>
                  </label>
                  <label className="block font-body-sm font-medium text-on-surface">
                    GIF Size
                    <select
                      value={gifWidth}
                      onChange={(e) => setGifWidth(Number(e.target.value))}
                      className="mt-1 w-full px-3 py-2 precision-input font-body-sm"
                    >
                      <option value={320}>Small</option>
                      <option value={480}>Medium (Recommended)</option>
                      <option value={640}>Large</option>
                    </select>
                  </label>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Merger Note */}
        {(effectiveId === 'audio-merger' || effectiveId === 'video-merger') && (
          <p className="font-body-sm text-on-surface-variant">
            {files.length < 2
              ? 'Upload at least 2 files above, then drag to place them in your preferred order.'
              : `${files.length} files ready to merge in the order shown above.`}
          </p>
        )}

        {/* Progress Bar */}
        {processing && (
          <div className="space-y-1.5">
            <div className="flex justify-between font-label-sm text-primary">
              <span>{stageText || 'Working…'}</span>
              <span className="tabular-nums">{progress}%</span>
            </div>
            <div className="h-2 rounded-full bg-surface-container overflow-hidden">
              <div
                className="h-full bg-primary-container transition-all duration-200"
                style={{ width: `${progress}%` }}
              />
            </div>
          </div>
        )}

        {/* Error Message */}
        {errorMsg && (
          <div className="p-3.5 rounded-xl bg-error-container text-on-error-container flex items-center gap-2.5 font-body-sm font-medium">
            <span className="material-symbols-outlined text-[19px] shrink-0">error</span>
            <span>{errorMsg}</span>
          </div>
        )}

        {/* Primary Action Button */}
        <button
          type="button"
          disabled={processing || uploading || files.length === 0}
          onClick={handleExecute}
          className="px-7 py-3 rounded-lg bg-primary-container hover:bg-primary disabled:opacity-50 text-on-primary font-body-md font-medium shadow-[inset_0_1px_0_rgba(255,255,255,0.15)] transition-all active:scale-[0.99] inline-flex items-center gap-2"
        >
          <span className="material-symbols-outlined text-[20px]">
            {processing ? 'hourglass_top' : 'bolt'}
          </span>
          <span>{processing ? 'Processing…' : cfg.buttonLabel}</span>
        </button>
      </div>

      {/* Step 3: Result Preview & Download Card */}
      {result && (
        <div className="bg-surface-container-lowest rounded-2xl border border-[#10B981]/30 shadow-md p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-surface-container">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-[#ECFDF5] text-[#065F46] flex items-center justify-center shrink-0">
                <span className="material-symbols-outlined text-[22px]">check_circle</span>
              </div>
              <div>
                <h3 className="font-headline-md font-semibold text-on-surface">Ready to Download</h3>
                <p className="font-body-sm text-on-surface-variant">{result.summary}</p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <a
                href={result.downloadUrl}
                download={result.filename}
                className="px-5 py-2.5 rounded-lg bg-primary-container hover:bg-primary text-on-primary font-body-md font-medium shadow-sm inline-flex items-center gap-2 transition-all"
              >
                <span className="material-symbols-outlined text-[19px]">download</span>
                <span>{cfg.downloadLabel}</span>
              </a>
              <button
                type="button"
                onClick={handleDeleteOutput}
                className="px-4 py-2.5 rounded-lg bg-surface-container hover:bg-surface-container-high text-on-surface font-body-sm font-medium transition-colors"
              >
                {cfg.anotherLabel}
              </button>
            </div>
          </div>

          {/* Media Output Preview */}
          {result.metadata?.previewKind === 'audio' && (
            <div className="p-4 rounded-xl bg-surface-container-low">
              <audio controls src={result.previewUrl} className="w-full" />
            </div>
          )}

          {result.metadata?.previewKind === 'video' && (
            <div className="rounded-xl overflow-hidden bg-black">
              <video controls src={result.previewUrl} className="w-full max-h-96 mx-auto" />
            </div>
          )}

          {result.metadata?.previewKind === 'image' && (
            <div className="p-4 rounded-xl bg-surface-container-low flex justify-center">
              <img
                src={result.previewUrl}
                alt={result.filename}
                className="max-h-80 rounded-lg shadow-sm"
              />
            </div>
          )}

          {/* Compressor Metrics (Original / Requested / Actual / Space Saved) */}
          {isCompressor && result.metadata?.requestedSize != null ? (
            <div className="space-y-3">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="p-3 rounded-xl bg-surface-container-low">
                  <div className="font-label-sm uppercase text-on-surface-variant">Original Size</div>
                  <div className="font-body-md font-semibold text-on-surface tabular-nums mt-0.5">
                    {formatBytes(result.metadata.originalSize)}
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-surface-container-low">
                  <div className="font-label-sm uppercase text-on-surface-variant">Target Size</div>
                  <div className="font-body-md font-semibold text-primary tabular-nums mt-0.5">
                    {result.metadata.requestedLabel}
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-surface-container-low">
                  <div className="font-label-sm uppercase text-on-surface-variant">Actual Size</div>
                  <div className="font-body-md font-semibold text-tertiary tabular-nums mt-0.5">
                    {formatBytes(result.sizeBytes)}
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-surface-container-low">
                  <div className="font-label-sm uppercase text-on-surface-variant">Space Saved</div>
                  <div className="font-body-md font-semibold text-tertiary tabular-nums mt-0.5">
                    {result.metadata.reductionPercent ?? 0}%
                  </div>
                </div>
              </div>
              {result.metadata.targetMet === false && result.metadata.note && (
                <div className="p-3 rounded-xl bg-surface-container-low border border-outline-variant/50 font-body-sm text-on-surface-variant">
                  {result.metadata.note}
                </div>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 font-body-sm">
              {result.metadata?.originalName && (
                <div className="p-3 rounded-xl bg-surface-container-low">
                  <div className="font-label-sm uppercase text-on-surface-variant">Original File</div>
                  <div className="font-medium text-on-surface truncate mt-0.5">
                    {result.metadata.originalName}
                  </div>
                </div>
              )}
              <div className="p-3 rounded-xl bg-surface-container-low">
                <div className="font-label-sm uppercase text-on-surface-variant">Output File</div>
                <div className="font-medium text-on-surface truncate mt-0.5">{result.filename}</div>
              </div>
              <div className="p-3 rounded-xl bg-surface-container-low">
                <div className="font-label-sm uppercase text-on-surface-variant">
                  Output Size{result.metadata?.duration ? ' & Duration' : ''}
                </div>
                <div className="font-medium text-on-surface tabular-nums mt-0.5">
                  {formatBytes(result.sizeBytes)}
                  {result.metadata?.duration ? ` • ${result.metadata.duration}s` : ''}
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
