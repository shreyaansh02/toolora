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
    <div className="w-full max-w-4xl bg-paper border-2 border-ink shadow-[6px_6px_0px_#141413] p-4 sm:p-6 relative transition-all">
      {/* Quick Action Presets */}
      <div className="flex items-center justify-between pb-4 border-b border-rule flex-wrap gap-2">
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar max-w-full pb-1 sm:pb-0">
          <span className="font-mono text-xs text-ink-muted uppercase tracking-wider mr-1 shrink-0">
            PRESETS:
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
                } px-2.5 py-1 border font-mono text-xs transition-colors items-center gap-1.5 shrink-0 cursor-pointer ${
                  isSelected
                    ? 'bg-signal text-on-signal border-ink'
                    : 'bg-desk hover:bg-desk-dim text-ink border-ink/30 hover:border-ink'
                }`}
              >
                <span className="material-symbols-outlined text-[15px]">{preset.icon}</span>
                {preset.label}
              </button>
            );
          })}
        </div>
        <div className="inline-flex items-center gap-1.5 font-mono text-xs text-sage bg-sage-tint px-2.5 py-1 border border-sage/30">
          <span className="h-1.5 w-1.5 rounded-full bg-sage" />
          <span>{backendHealth ? 'READY · FREE & PRIVATE' : 'READY · PRIVATE'}</span>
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
        className={`relative mt-4 group ruled-lines border border-dashed transition-all duration-200 py-10 px-6 flex flex-col items-center justify-center cursor-pointer ${
          isDragging
            ? 'border-signal bg-desk-dim/60'
            : 'border-ink/50 hover:border-ink'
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
        <div className="w-14 h-14 bg-paper border border-ink flex items-center justify-center text-signal group-hover:scale-105 transition-transform mb-4">
          <span className="material-symbols-outlined text-[30px]">
            {uploading ? 'hourglass_top' : 'upload_file'}
          </span>
        </div>
        <div className="flex flex-col items-center gap-1 mb-5 text-center">
          <p className="font-serif text-3xl text-ink">
            {uploading
              ? `Uploading & validating files (${uploadProgress}%)…`
              : isDragging
              ? 'Release to drop files into workspace'
              : 'Drag and drop your files here'}
          </p>
          <p className="font-sans text-sm text-ink-muted">
            or select files directly from your computer (up to 200 MB per file)
          </p>
        </div>

        {uploading && (
          <div className="w-full max-w-sm h-2 bg-desk border border-ink overflow-hidden mb-5">
            <div
              className="h-full bg-signal transition-all duration-150"
              style={{ width: `${uploadProgress}%` }}
            />
          </div>
        )}

        <div className="flex flex-wrap items-center justify-center gap-3 relative z-30">
          <button
            type="button"
            disabled={uploading}
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-2 px-6 py-2.5 bg-signal hover:bg-signal-hover text-on-signal border border-ink shadow-[3px_3px_0px_#141413] font-sans text-sm font-semibold disabled:opacity-60 transition-colors cursor-pointer"
          >
            <span className="material-symbols-outlined text-[18px]">add_circle</span>
            <span>{uploading ? 'Uploading…' : 'Choose Files'}</span>
          </button>
          <button
            type="button"
            onClick={() => setCloudModalProvider('Google Drive')}
            className="px-3.5 py-2.5 bg-paper hover:bg-desk-dim border border-ink text-ink transition-colors cursor-pointer"
            title="Google Drive Integration"
            aria-label="Google Drive Integration"
          >
            <span className="material-symbols-outlined text-[20px]">add_to_drive</span>
          </button>
          <button
            type="button"
            onClick={() => setCloudModalProvider('Dropbox')}
            className="px-3.5 py-2.5 bg-paper hover:bg-desk-dim border border-ink text-ink transition-colors cursor-pointer"
            title="Dropbox Integration"
            aria-label="Dropbox Integration"
          >
            <span className="material-symbols-outlined text-[20px]">folder_shared</span>
          </button>
        </div>

        {/* Format Pills Bar */}
        <div className="flex flex-wrap items-center justify-center gap-1.5 mt-7 max-w-xl relative z-30">
          {HERO_FORMAT_PILLS.map((fmt) => (
            <button
              key={fmt}
              type="button"
              onClick={() => navigate(`/all-tools-directory?q=${encodeURIComponent(fmt)}`)}
              className="px-2 py-0.5 bg-paper hover:bg-desk-dim border border-rule hover:border-ink text-ink-muted hover:text-ink font-mono text-[11px] transition-colors cursor-pointer"
            >
              {fmt}
            </button>
          ))}
          <button
            type="button"
            onClick={() => setFormatsModalOpen(true)}
            className="px-2 py-0.5 bg-desk hover:bg-desk-dim border border-ink text-signal font-mono text-[11px] font-bold transition-colors cursor-pointer"
          >
            +40 MORE
          </button>
        </div>
      </div>

      {/* Upload Validation Error Banner */}
      {uploadError && (
        <div className="mt-4 p-3.5 bg-primary-fixed border-2 border-signal text-signal-hover flex items-center justify-between gap-3 text-left">
          <div className="flex items-center gap-2">
            <span className="material-symbols-outlined text-[18px] shrink-0">error</span>
            <span className="font-sans text-xs font-semibold">{uploadError}</span>
          </div>
          <button
            type="button"
            onClick={() => setUploadError('')}
            className="p-1 hover:bg-signal/10 cursor-pointer"
            aria-label="Dismiss error"
          >
            <span className="material-symbols-outlined text-[16px]">close</span>
          </button>
        </div>
      )}

      {/* Inline Staged Files Tray */}
      {stagedFiles.length > 0 && (
        <div className="mt-4 p-4 bg-desk border-2 border-ink text-left">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <div className="flex items-center gap-2">
              <span className="material-symbols-outlined text-signal text-[18px]">inventory_2</span>
              <span className="font-sans text-sm font-semibold text-ink">
                Staged Files ({stagedFiles.length})
              </span>
              <span className="font-mono text-xs text-ink-muted tabular-nums">
                {formatBytes(stagedFiles.reduce((acc, f) => acc + f.size, 0))}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={clearFiles}
                className="px-2.5 py-1 border border-rule bg-paper text-xs font-mono text-ink-muted hover:text-signal hover:border-signal transition-colors cursor-pointer"
              >
                PURGE NOW
              </button>
              <button
                type="button"
                onClick={() => navigate('/upload-studio')}
                className="px-3 py-1.5 border border-ink bg-paper hover:bg-desk-dim text-ink font-sans text-xs font-semibold transition-colors cursor-pointer"
              >
                Open Upload Studio
              </button>
              {recommendedTool && (
                <button
                  type="button"
                  onClick={() => navigate(`/tool/${recommendedTool.id}`)}
                  className="px-3.5 py-1.5 bg-signal hover:bg-signal-hover text-on-signal border border-ink font-sans text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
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
                className="h-11 px-3 bg-paper border border-ink/30 flex items-center justify-between gap-3"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  {item.previewUrl ? (
                    <img
                      src={item.previewUrl}
                      alt={item.name}
                      className="w-7 h-7 border border-ink/30 object-cover shrink-0"
                    />
                  ) : (
                    <span className="px-1.5 py-0.5 bg-desk border border-ink/30 text-ink font-mono text-[10px] shrink-0">
                      {item.ext}
                    </span>
                  )}
                  <span className="font-mono text-xs font-bold text-ink truncate">
                    {item.name}
                  </span>
                </div>
                <div className="flex items-center gap-3 shrink-0">
                  <span className="hidden md:inline font-mono text-[11px] text-ink-muted tabular-nums">
                    SHA-256: {item.sha256.slice(0, 12)}…
                  </span>
                  <span className="font-mono text-xs text-ink-muted tabular-nums">
                    {formatBytes(item.size)}
                  </span>
                  {item.downloadUrl && (
                    <a
                      href={item.downloadUrl}
                      download={item.name}
                      className="text-signal hover:text-signal-hover p-1"
                      title="Download verified file"
                    >
                      <span className="material-symbols-outlined text-[16px]">download</span>
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={() => removeFile(item.id)}
                    className="text-ink-muted hover:text-signal p-1 transition-colors cursor-pointer"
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
      <div className="pt-4 mt-4 border-t border-rule flex flex-col sm:flex-row items-center justify-between text-ink-muted font-mono text-[11px] gap-2">
        <div className="flex items-center gap-1.5 text-sage font-bold">
          <span className="material-symbols-outlined text-[15px]">lock</span>
          <span>256-BIT SSL ENCRYPTED</span>
        </div>
        <div className="flex items-center gap-4 flex-wrap justify-center">
          <span className="flex items-center gap-1">
            <span className="material-symbols-outlined text-[15px]">timer</span>
            <span>AUTO-DELETED IN 60 MIN</span>
          </span>
          <span className="flex items-center gap-1">
            <span className="material-symbols-outlined text-[15px]">verified_user</span>
            <span>NO WATERMARKS · PRIVATE</span>
          </span>
        </div>
      </div>
    </div>
  );
}
