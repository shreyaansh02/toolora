import React, { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useWorkspace } from '../context/WorkspaceContext';
import { formatBytes } from '../engines/fileUtils';
import { detectRecommendedTool, getToolById } from '../data/toolsCatalog';
import {
  createBackendJob,
  deleteBackendJob,
  getBackendJobDownloadUrl,
  waitForBackendJob,
} from '../services/apiClient';

export default function UploadStudioPage() {
  const {
    stagedFiles,
    backendHealth,
    refreshBackendState,
    uploading,
    uploadProgress,
    uploadError,
    setUploadError,
    addFiles,
    removeFile,
    clearFiles,
    recentOperations,
    recordOperation,
    setCloudModalProvider,
    showToast,
  } = useWorkspace();
  const [isDragging, setIsDragging] = useState(false);
  const [nowTick, setNowTick] = useState(Date.now());
  const [bundleJob, setBundleJob] = useState(null);
  const [bundling, setBundling] = useState(false);
  const [bundleError, setBundleError] = useState('');
  const fileInputRef = useRef(null);
  const navigate = useNavigate();

  useEffect(() => {
    refreshBackendState();
    const timer = setInterval(() => setNowTick(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [refreshBackendState]);

  const handleUpload = async (fileList) => {
    try {
      const added = await addFiles(fileList);
      if (added.length > 0) {
        showToast(
          `Uploaded & verified ${added.length} file${added.length > 1 ? 's' : ''}.`,
          'success'
        );
      }
    } catch {
      // Error displayed cleanly in uploadError banner
    }
  };

  const handleBundleZip = async () => {
    const backendIds = stagedFiles.filter((f) => f.storedOnBackend && f.serverId).map((f) => f.serverId);
    if (backendIds.length === 0) {
      setBundleError('Upload at least one file to the backend server first.');
      return;
    }

    setBundleError('');
    setBundling(true);
    setBundleJob({ status: 'queued', progress: 5, stage: 'Submitting job…' });

    try {
      const { job } = await createBackendJob({
        operation: 'bundle-zip',
        fileIds: backendIds,
        options: { archiveName: `toolora-staged-${backendIds.length}-files.zip` },
      });
      setBundleJob(job);

      const completed = await waitForBackendJob(job.id, (updated) => setBundleJob(updated));
      setBundleJob(completed);
      recordOperation({
        toolId: 'bundle-zip',
        toolName: 'ZIP Archive Bundle',
        filename: completed.output.filename,
        size: completed.output.sizeBytes,
        elapsedMs: completed.elapsedMs,
        summary: completed.summary,
      });
      showToast(`ZIP archive ready (${completed.elapsedMs}ms).`, 'success');
    } catch (err) {
      setBundleError(err.message || 'ZIP bundling job failed.');
      setBundleJob(null);
    } finally {
      setBundling(false);
    }
  };

  const handleDeleteBundle = async () => {
    if (!bundleJob?.id) return;
    try {
      await deleteBackendJob(bundleJob.id);
    } catch {
      // ignore if already deleted
    }
    setBundleJob(null);
    showToast('Generated archive deleted from server temporary storage.', 'info');
  };

  const totalBytes = stagedFiles.reduce((acc, f) => acc + f.size, 0);
  const recommendedId = detectRecommendedTool(
    stagedFiles.map((f) => ({ name: f.name, type: f.type }))
  );
  const recommendedTool = getToolById(recommendedId);
  const backendStagedCount = stagedFiles.filter((f) => f.storedOnBackend).length;

  const formatCountdown = (expiresAt) => {
    const remainingSec = Math.max(0, Math.floor((expiresAt - nowTick) / 1000));
    const mins = String(Math.floor(remainingSec / 60)).padStart(2, '0');
    const secs = String(remainingSec % 60).padStart(2, '0');
    return `${mins}:${secs}`;
  };

  return (
    <div className="max-w-7xl mx-auto px-6 lg:px-12 py-12 w-full space-y-8">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <div
            className={`inline-flex items-center gap-2 px-3 py-1 rounded-full font-label-sm font-medium mb-3 ${
              backendHealth
                ? 'bg-[#F0FDF4] border border-[#10B981]/25 text-tertiary'
                : 'bg-surface-container text-on-surface-variant border border-outline-variant/40'
            }`}
          >
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                backendHealth ? 'bg-[#10B981] animate-pulse' : 'bg-outline'
              }`}
            />
            <span>
              {backendHealth
                ? `Backend API Online • DB: ${backendHealth.database.driver} • Queue: ${backendHealth.queue.driver}`
                : 'Backend API Offline — Browser Local Fallback Active'}
            </span>
          </div>
          <h1 className="font-headline-xl-mobile text-headline-xl-mobile sm:font-headline-xl sm:text-headline-xl font-bold text-on-surface tracking-tight">
            Upload Studio
          </h1>
          <p className="font-body-lg text-on-surface-variant mt-1 max-w-2xl">
            Upload files securely with magic-byte validation and SHA-256 verification, inspect staged assets, bundle archives via the background job queue, and purge temporary files on demand.
          </p>
        </div>

        {stagedFiles.length > 0 && (
          <div className="flex items-center gap-2.5 flex-wrap">
            {backendStagedCount > 0 && (
              <button
                type="button"
                disabled={bundling}
                onClick={handleBundleZip}
                className="px-4 py-2 rounded-lg bg-surface-container hover:bg-surface-container-high text-on-surface font-body-sm font-medium transition-colors inline-flex items-center gap-1.5 disabled:opacity-50"
              >
                <span className="material-symbols-outlined text-[18px] text-secondary">
                  folder_zip
                </span>
                <span>{bundling ? 'Archiving…' : 'Bundle All as ZIP'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={clearFiles}
              className="px-4 py-2 rounded-lg bg-surface-container hover:bg-error-container hover:text-on-error-container text-on-surface font-body-sm font-medium transition-colors inline-flex items-center gap-1.5"
            >
              <span className="material-symbols-outlined text-[18px]">delete_forever</span>
              <span>Purge All</span>
            </button>
            {recommendedTool && (
              <button
                type="button"
                onClick={() => navigate(`/tool/${recommendedTool.id}`)}
                className="px-4 py-2 rounded-lg bg-primary-container hover:bg-primary text-on-primary font-body-sm font-medium shadow-[inset_0_1px_0_rgba(255,255,255,0.15)] inline-flex items-center gap-1.5 transition-all"
              >
                <span>Open in {recommendedTool.name}</span>
                <span className="material-symbols-outlined text-[18px]">arrow_forward</span>
              </button>
            )}
          </div>
        )}
      </div>

      {/* Drop Zone Container */}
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
            if (e.dataTransfer?.files?.length) handleUpload(e.dataTransfer.files);
          }}
          className={`relative rounded-xl border-[1.5px] border-dashed py-10 px-6 flex flex-col items-center justify-center text-center transition-all cursor-pointer ${
            isDragging
              ? 'border-primary-container bg-primary-container/[0.06] shadow-[0_0_0_4px_rgba(37,99,235,0.08)]'
              : 'border-outline-variant bg-surface-container-low/60 hover:bg-surface-container-low'
          }`}
        >
          <input
            ref={fileInputRef}
            type="file"
            multiple
            className="absolute inset-0 w-full h-full opacity-0 cursor-pointer z-10"
            onChange={(e) => {
              if (e.target.files?.length) {
                handleUpload(e.target.files);
                e.target.value = '';
              }
            }}
          />
          <div className="w-14 h-14 rounded-2xl bg-surface-container-lowest shadow-md flex items-center justify-center text-primary-container mb-3">
            <span className="material-symbols-outlined text-[32px]">
              {uploading ? 'hourglass_top' : 'cloud_upload'}
            </span>
          </div>
          <p className="font-headline-md font-semibold text-on-surface">
            {uploading
              ? `Uploading & verifying files (${uploadProgress}%)…`
              : 'Drop files into validated temporary storage'}
          </p>
          <p className="font-label-sm text-on-surface-variant uppercase mt-1 mb-5">
            PDF, PNG, JPG, WEBP, DOCX, XLSX, CSV, JSON, WAV, MP3 — MAX{' '}
            {backendHealth?.limits?.maxFileSizeMb || 200}MB • AUTO-PURGE{' '}
            {backendHealth?.limits?.tempFileTtlMinutes || 60} MIN
          </p>

          {uploading && (
            <div className="w-full max-w-sm h-1.5 rounded-full bg-surface-container overflow-hidden mb-5">
              <div
                className="h-full bg-primary-container transition-all duration-150"
                style={{ width: `${uploadProgress}%` }}
              />
            </div>
          )}

          <div className="flex items-center gap-2.5 relative z-20">
            <button
              type="button"
              disabled={uploading}
              onClick={() => fileInputRef.current?.click()}
              className="px-5 py-2.5 rounded-lg bg-primary-container hover:bg-primary disabled:opacity-60 text-on-primary font-body-md font-medium shadow-sm inline-flex items-center gap-2 transition-all"
            >
              <span className="material-symbols-outlined text-[19px]">add_circle</span>
              <span>{uploading ? 'Uploading…' : 'Choose Files'}</span>
            </button>
            <button
              type="button"
              onClick={() => setCloudModalProvider('Google Drive')}
              className="px-3.5 py-2.5 rounded-lg bg-surface-container hover:bg-surface-container-high text-on-surface-variant"
              title="Google Drive"
            >
              <span className="material-symbols-outlined text-[20px]">add_to_drive</span>
            </button>
            <button
              type="button"
              onClick={() => setCloudModalProvider('Dropbox')}
              className="px-3.5 py-2.5 rounded-lg bg-surface-container hover:bg-surface-container-high text-on-surface-variant"
              title="Dropbox"
            >
              <span className="material-symbols-outlined text-[20px]">folder_shared</span>
            </button>
          </div>
        </div>

        {uploadError && (
          <div className="mt-4 p-3.5 rounded-xl bg-error-container text-on-error-container flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <span className="material-symbols-outlined text-[18px] shrink-0">error</span>
              <span className="font-body-sm font-medium">{uploadError}</span>
            </div>
            <button
              type="button"
              onClick={() => setUploadError('')}
              className="p-1 rounded hover:bg-on-error-container/10"
            >
              <span className="material-symbols-outlined text-[16px]">close</span>
            </button>
          </div>
        )}
      </div>

      {/* Active / Completed Bundle Job Card */}
      {(bundleJob || bundleError) && (
        <div className="bg-surface-container-lowest rounded-2xl border border-outline-variant/40 shadow-sm p-5">
          {bundleError ? (
            <div className="text-on-error-container bg-error-container p-3 rounded-xl font-body-sm">
              {bundleError}
            </div>
          ) : bundleJob?.status !== 'completed' ? (
            <div className="space-y-2">
              <div className="flex items-center justify-between font-body-sm">
                <span className="font-medium text-on-surface">{bundleJob.stage || 'Processing…'}</span>
                <span className="font-mono text-primary tabular-nums">{bundleJob.progress || 0}%</span>
              </div>
              <div className="h-1.5 rounded-full bg-surface-container overflow-hidden">
                <div
                  className="h-full bg-primary-container transition-all duration-200"
                  style={{ width: `${bundleJob.progress || 0}%` }}
                />
              </div>
            </div>
          ) : (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-xl bg-[#ECFDF5] text-[#065F46] flex items-center justify-center shrink-0">
                  <span className="material-symbols-outlined text-[22px]">download_done</span>
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="font-body-lg font-semibold text-on-surface">
                      {bundleJob.output?.filename}
                    </h3>
                    <span className="px-2 py-0.5 rounded bg-[#ECFDF5] text-[#065F46] font-label-sm font-semibold tabular-nums">
                      {formatBytes(bundleJob.output?.sizeBytes || 0)} • {bundleJob.elapsedMs}ms
                    </span>
                  </div>
                  <p className="font-body-sm text-on-surface-variant">{bundleJob.summary}</p>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <a
                  href={getBackendJobDownloadUrl(bundleJob.id)}
                  download={bundleJob.output?.filename}
                  className="px-4 py-2 rounded-lg bg-primary-container hover:bg-primary text-on-primary font-body-sm font-medium inline-flex items-center gap-1.5 transition-colors"
                >
                  <span className="material-symbols-outlined text-[18px]">download</span>
                  <span>Download ZIP</span>
                </a>
                <button
                  type="button"
                  onClick={handleDeleteBundle}
                  className="px-3 py-2 rounded-lg bg-surface-container hover:bg-error-container hover:text-on-error-container text-on-surface-variant font-body-sm transition-colors"
                >
                  Delete Output
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* High-Density Batch Staging Table (44px rows per DESIGN.md) */}
      <div className="bg-surface-container-lowest rounded-2xl shadow-sm border border-outline-variant/30 overflow-hidden">
        <div className="px-5 py-3.5 bg-surface-container-low/70 border-b border-surface-container flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <h2 className="font-body-md font-semibold text-on-surface">
              Staged Queue ({stagedFiles.length})
            </h2>
            <span className="font-label-sm text-on-surface-variant tabular-nums">
              Total: {formatBytes(totalBytes)}
            </span>
          </div>
          <span className="font-label-sm text-tertiary">
            {backendHealth
              ? `Server-side magic-byte & SHA-256 verified (${backendHealth.cleanup.activeUploadDiskFiles} temp files on disk)`
              : 'Client-side SHA-256 verification active'}
          </span>
        </div>

        {stagedFiles.length === 0 ? (
          <div className="py-12 px-6 text-center text-on-surface-variant">
            <p className="font-body-md mb-1">No files staged yet.</p>
            <p className="font-body-sm">
              Drop files above or launch any utility directly from the{' '}
              <Link to="/all-tools-directory" className="text-primary hover:underline font-medium">
                All Tools Directory
              </Link>
              .
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-surface-container text-on-surface-variant font-label-sm uppercase">
                  <th className="py-2.5 px-5 font-medium">File</th>
                  <th className="py-2.5 px-3 font-medium">Detected Type</th>
                  <th className="py-2.5 px-3 font-medium">Size</th>
                  <th className="py-2.5 px-3 font-medium">SHA-256 Digest</th>
                  <th className="py-2.5 px-3 font-medium">Auto-Purge</th>
                  <th className="py-2.5 px-5 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-surface-container">
                {stagedFiles.map((item) => {
                  const toolId = detectRecommendedTool([{ name: item.name, type: item.type }]);
                  const recTool = getToolById(toolId);
                  return (
                    <tr
                      key={item.id}
                      className="h-11 hover:bg-surface-container-low/50 transition-colors group"
                    >
                      <td className="py-2 px-5">
                        <div className="flex items-center gap-2.5 max-w-xs">
                          {item.previewUrl ? (
                            <img
                              src={item.previewUrl}
                              alt={item.name}
                              className="w-7 h-7 rounded object-cover shrink-0 border border-outline-variant/30"
                            />
                          ) : (
                            <span className="material-symbols-outlined text-[18px] text-primary shrink-0">
                              draft
                            </span>
                          )}
                          <span className="font-body-sm font-medium text-on-surface truncate">
                            {item.name}
                          </span>
                        </div>
                      </td>
                      <td className="py-2 px-3">
                        <span className="px-2 py-0.5 rounded bg-surface-container text-on-surface-variant font-label-sm">
                          {item.ext}
                        </span>
                      </td>
                      <td className="py-2 px-3 font-label-sm text-on-surface-variant tabular-nums whitespace-nowrap">
                        {formatBytes(item.size)}
                      </td>
                      <td className="py-2 px-3 font-mono text-[11px] text-outline tabular-nums">
                        {item.sha256.slice(0, 18)}…
                      </td>
                      <td className="py-2 px-3 font-label-sm text-tertiary tabular-nums">
                        {formatCountdown(item.expiresAt)}
                      </td>
                      <td className="py-2 px-5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          {item.downloadUrl && (
                            <a
                              href={item.downloadUrl}
                              download={item.name}
                              className="p-1 rounded text-primary hover:bg-surface-container transition-colors"
                              title="Download file"
                            >
                              <span className="material-symbols-outlined text-[17px]">download</span>
                            </a>
                          )}
                          {recTool && (
                            <button
                              type="button"
                              onClick={() => navigate(`/tool/${recTool.id}`)}
                              className="px-2.5 py-1 rounded-md bg-surface-container hover:bg-primary-container hover:text-on-primary text-primary font-body-sm font-medium transition-colors"
                            >
                              {recTool.name}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => removeFile(item.id)}
                            className="p-1 rounded text-on-surface-variant hover:text-error hover:bg-error-container/40 transition-colors"
                            title="Delete from server storage"
                          >
                            <span className="material-symbols-outlined text-[17px]">delete</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Session Operations Log */}
      {recentOperations.length > 0 && (
        <div className="bg-surface-container-lowest rounded-2xl shadow-sm border border-outline-variant/30 p-5">
          <h2 className="font-body-md font-semibold text-on-surface mb-3">
            Recent Operations
          </h2>
          <div className="divide-y divide-surface-container">
            {recentOperations.map((op) => (
              <div
                key={op.id}
                className="py-2.5 flex flex-wrap items-center justify-between gap-3 font-body-sm"
              >
                <div className="flex items-center gap-2.5">
                  <span className="px-2 py-0.5 rounded bg-[#ECFDF5] text-[#065F46] font-label-sm font-semibold">
                    DONE
                  </span>
                  <span className="font-medium text-on-surface">{op.toolName}</span>
                  <span className="text-on-surface-variant">→ {op.filename}</span>
                </div>
                <div className="flex items-center gap-4 font-label-sm text-on-surface-variant tabular-nums">
                  <span>{formatBytes(op.size)}</span>
                  <span className="text-tertiary font-semibold">{op.elapsedMs}ms</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
