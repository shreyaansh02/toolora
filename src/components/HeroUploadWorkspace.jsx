import React, { useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  HERO_FORMAT_PILLS,
  HERO_PRESETS,
  detectRecommendedTool,
  getToolById,
} from '../data/toolsCatalog';
import { useWorkspace } from '../context/WorkspaceContext';
import { formatBytes } from '../engines/fileUtils';

export default function HeroUploadWorkspace() {
  const {
    stagedFiles,
    backendHealth,
    uploading,
    uploadProgress,
    uploadError,
    setUploadError,
    addFiles,
    removeFile,
    clearFiles,
    activePreset,
    setActivePreset,
    setCloudModalProvider,
    setFormatsModalOpen,
    showToast,
  } = useWorkspace();
  const [isDragging, setIsDragging] = useState(false);
  const fileInputRef = useRef(null);
  const navigate = useNavigate();

  const handleFilesSelected = async (fileList) => {
    try {
      const added = await addFiles(fileList);
      if (added.length > 0) {
        showToast(
          `Uploaded ${added.length} file${added.length > 1 ? 's' : ''} (${
            added[0].storedOnBackend ? 'verified on backend' : 'local sandbox'
          }).`,
          'success'
        );
      }
    } catch {
      // Error surfaced cleanly via uploadError banner + toast
    }
  };

  const handleDrop = async (e) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer?.files?.length) {
      await handleFilesSelected(e.dataTransfer.files);
    }
  };

  const handlePresetClick = (presetId) => {
    if (stagedFiles.length > 0) {
      setActivePreset(presetId);
      navigate(`/tool/${presetId}`);
      return;
    }
    if (activePreset === presetId) {
      navigate(`/tool/${presetId}`);
    } else {
      setActivePreset(presetId);
      const tool = getToolById(presetId);
      showToast(
        `Preset selected: ${tool?.name || presetId}. Drop files or click again to open.`,
        'info'
      );
    }
  };

  const recommendedToolId =
    activePreset ||
    detectRecommendedTool(
      stagedFiles.map((f) => ({ name: f.name, type: f.type }))
    );
  const recommendedTool = getToolById(recommendedToolId);

  return (
    <div className="w-full max-w-4xl bg-surface-container-lowest rounded-2xl shadow-xl shadow-surface-dim/40 p-3 sm:p-5 relative transition-all duration-300">
      {/* Quick Action Presets */}
      <div className="flex items-center justify-between pb-3 px-2 flex-wrap gap-2">
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar max-w-full pb-1 sm:pb-0">
          <span className="font-label-sm text-label-sm text-on-surface-variant uppercase tracking-wider mr-1 shrink-0">
            Presets:
          </span>
          {HERO_PRESETS.map((preset) => {
            const isSelected = activePreset === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => handlePresetClick(preset.id)}
                className={`${
                  preset.hideOnXs ? 'hidden sm:inline-flex' : 'flex'
                } px-2.5 py-1 rounded-lg font-body-sm text-body-sm transition-colors items-center gap-1 active:scale-95 shrink-0 ${
                  isSelected
                    ? 'bg-primary-fixed text-primary font-medium ring-1 ring-primary/30'
                    : 'bg-surface-container-low hover:bg-surface-container text-on-surface'
                }`}
              >
                <span className={`material-symbols-outlined text-[15px] ${preset.iconClass}`}>
                  {preset.icon}
                </span>
                {preset.label}
              </button>
            );
          })}
        </div>
        <div className="flex items-center gap-2">
          <span className="h-2 w-2 rounded-full bg-tertiary" />
          <span className="font-label-sm text-label-sm text-tertiary font-medium">
            {backendHealth ? 'Backend API Connected' : 'Local Engine Active'}
          </span>
        </div>
      </div>

      {/* Main Drop Zone */}
      <div
        id="drop-zone"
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
        onDrop={handleDrop}
        className={`relative group rounded-xl border-[1.5px] border-dashed transition-all duration-200 py-12 px-6 flex flex-col items-center justify-center cursor-pointer shadow-inner ${
          isDragging
            ? 'border-primary-container ring-2 ring-primary bg-surface-container'
            : 'border-outline-variant/70 bg-surface-container-low/70 hover:bg-surface-container-low'
        }`}
      >
        <input
          ref={fileInputRef}
          className="absolute inset-0 w-full h-full opacity-0 cursor-pointer z-20"
          id="file-selector"
          multiple
          type="file"
          aria-label="Select files to upload"
          onChange={(e) => {
            if (e.target.files?.length) {
              handleFilesSelected(e.target.files);
              e.target.value = '';
            }
          }}
        />
        <div className="w-16 h-16 rounded-2xl bg-surface-container-lowest shadow-md flex items-center justify-center text-primary-container group-hover:scale-105 group-hover:shadow-lg transition-transform mb-4">
          <span className="material-symbols-outlined text-[36px]">
            {uploading ? 'hourglass_top' : 'cloud_upload'}
          </span>
        </div>
        <div className="flex flex-col items-center gap-1 mb-5">
          <p className="font-headline-md text-headline-md text-on-surface font-semibold">
            {uploading
              ? `Uploading & validating files (${uploadProgress}%)…`
              : isDragging
              ? 'Release to upload files into sandbox'
              : 'Drag and drop your files here'}
          </p>
          <p className="font-body-md text-body-md text-on-surface-variant">
            or select files directly from your computer
          </p>
        </div>

        {uploading && (
          <div className="w-full max-w-sm h-1.5 rounded-full bg-surface-container overflow-hidden mb-5">
            <div
              className="h-full bg-primary-container transition-all duration-150"
              style={{ width: `${uploadProgress}%` }}
            />
          </div>
        )}

        <div className="flex flex-wrap items-center justify-center gap-3 relative z-30">
          <button
            type="button"
            disabled={uploading}
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-2 px-6 py-3 rounded-lg bg-primary-container text-on-primary font-body-md text-body-md font-medium shadow-md hover:bg-primary disabled:opacity-60 transition-all active:scale-[0.98]"
          >
            <span className="material-symbols-outlined text-[20px]">add_circle</span>
            <span>{uploading ? 'Uploading…' : 'Choose Files'}</span>
          </button>
          <button
            type="button"
            onClick={() => setCloudModalProvider('Google Drive')}
            className="px-3.5 py-3 rounded-lg bg-surface-container hover:bg-surface-container-high text-on-surface-variant hover:text-on-surface transition-colors"
            title="Google Drive Integration"
            aria-label="Google Drive Integration"
          >
            <span className="material-symbols-outlined text-[20px]">add_to_drive</span>
          </button>
          <button
            type="button"
            onClick={() => setCloudModalProvider('Dropbox')}
            className="px-3.5 py-3 rounded-lg bg-surface-container hover:bg-surface-container-high text-on-surface-variant hover:text-on-surface transition-colors"
            title="Dropbox Integration"
            aria-label="Dropbox Integration"
          >
            <span className="material-symbols-outlined text-[20px]">folder_shared</span>
          </button>
        </div>

        {/* Format Pills Bar */}
        <div className="flex flex-wrap items-center justify-center gap-1.5 mt-8 max-w-xl relative z-30">
          {HERO_FORMAT_PILLS.map((fmt) => (
            <button
              key={fmt}
              type="button"
              onClick={() => navigate(`/all-tools-directory?q=${encodeURIComponent(fmt)}`)}
              className="px-2 py-0.5 rounded bg-surface-container hover:bg-surface-container-high text-on-surface-variant font-label-sm text-label-sm font-medium transition-colors"
            >
              {fmt}
            </button>
          ))}
          <button
            type="button"
            onClick={() => setFormatsModalOpen(true)}
            className="px-2 py-0.5 rounded bg-surface-container-high hover:bg-primary-fixed text-primary font-label-sm text-label-sm font-semibold transition-colors"
          >
            +40 More
          </button>
        </div>
      </div>

      {/* Upload Validation Error Banner */}
      {uploadError && (
        <div className="mt-3 p-3.5 rounded-xl bg-error-container text-on-error-container flex items-center justify-between gap-3 text-left">
          <div className="flex items-center gap-2">
            <span className="material-symbols-outlined text-[18px] shrink-0">error</span>
            <span className="font-body-sm font-medium">{uploadError}</span>
          </div>
          <button
            type="button"
            onClick={() => setUploadError('')}
            className="p-1 rounded hover:bg-on-error-container/10"
            aria-label="Dismiss error"
          >
            <span className="material-symbols-outlined text-[16px]">close</span>
          </button>
        </div>
      )}

      {/* Inline Staged Files Tray — appears ONLY after user stages files */}
      {stagedFiles.length > 0 && (
        <div className="mt-3 p-4 rounded-xl bg-surface-container-low/90 border border-outline-variant/40 text-left">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <div className="flex items-center gap-2">
              <span className="material-symbols-outlined text-primary text-[18px]">inventory_2</span>
              <span className="font-body-md font-semibold text-on-surface">
                Staged Files ({stagedFiles.length})
              </span>
              <span className="font-label-sm text-on-surface-variant tabular-nums">
                {formatBytes(stagedFiles.reduce((acc, f) => acc + f.size, 0))}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={clearFiles}
                className="px-2.5 py-1 rounded-lg text-body-sm text-on-surface-variant hover:text-error hover:bg-error-container/40 transition-colors"
              >
                Purge Now
              </button>
              <button
                type="button"
                onClick={() => navigate('/upload-studio')}
                className="px-3 py-1.5 rounded-lg bg-surface-container hover:bg-surface-container-high text-on-surface font-body-sm font-medium transition-colors"
              >
                Open Upload Studio
              </button>
              {recommendedTool && (
                <button
                  type="button"
                  onClick={() => navigate(`/tool/${recommendedTool.id}`)}
                  className="px-3.5 py-1.5 rounded-lg bg-primary-container hover:bg-primary text-on-primary font-body-sm font-medium inline-flex items-center gap-1.5 transition-colors"
                >
                  <span>Continue to {recommendedTool.name}</span>
                  <span className="material-symbols-outlined text-[15px]">arrow_forward</span>
                </button>
              )}
            </div>
          </div>

          <div className="space-y-1.5 max-h-44 overflow-y-auto">
            {stagedFiles.map((item) => (
              <div
                key={item.id}
                className="h-11 px-3 rounded-lg bg-surface-container-lowest flex items-center justify-between gap-3 shadow-sm"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  {item.previewUrl ? (
                    <img
                      src={item.previewUrl}
                      alt={item.name}
                      className="w-7 h-7 rounded object-cover shrink-0"
                    />
                  ) : (
                    <span className="px-1.5 py-0.5 rounded bg-surface-container text-on-surface-variant font-label-sm shrink-0">
                      {item.ext}
                    </span>
                  )}
                  <span className="font-body-sm font-medium text-on-surface truncate">
                    {item.name}
                  </span>
                </div>
                <div className="flex items-center gap-3 shrink-0">
                  <span className="hidden md:inline font-label-sm text-outline tabular-nums">
                    SHA-256: {item.sha256.slice(0, 12)}…
                  </span>
                  <span className="font-label-sm text-on-surface-variant tabular-nums">
                    {formatBytes(item.size)}
                  </span>
                  {item.downloadUrl && (
                    <a
                      href={item.downloadUrl}
                      download={item.name}
                      className="text-primary hover:text-primary-container p-1 rounded"
                      title="Download verified file"
                    >
                      <span className="material-symbols-outlined text-[16px]">download</span>
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={() => removeFile(item.id)}
                    className="text-on-surface-variant hover:text-error p-1 rounded transition-colors"
                    aria-label={`Remove ${item.name}`}
                  >
                    <span className="material-symbols-outlined text-[16px]">close</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Privacy & Security Footnote */}
      <div className="pt-4 px-2 flex flex-col sm:flex-row items-center justify-between text-on-surface-variant font-body-sm text-body-sm gap-2">
        <div className="flex items-center gap-1.5 text-tertiary font-medium">
          <span className="material-symbols-outlined text-[16px]">lock</span>
          <span>256-Bit SSL End-to-End Encrypted</span>
        </div>
        <div className="flex items-center gap-4 flex-wrap justify-center">
          <span className="flex items-center gap-1">
            <span className="material-symbols-outlined text-[16px] text-outline">timer</span>
            <span>Purged automatically after 60 min</span>
          </span>
          <span className="flex items-center gap-1">
            <span className="material-symbols-outlined text-[16px] text-outline">verified_user</span>
            <span>Zero-Log Sandbox</span>
          </span>
        </div>
      </div>
    </div>
  );
}
