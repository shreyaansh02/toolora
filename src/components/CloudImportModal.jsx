import React from 'react';
import { useNavigate } from 'react-router-dom';
import { useWorkspace } from '../context/WorkspaceContext';

export default function CloudImportModal() {
  const { cloudModalProvider, setCloudModalProvider } = useWorkspace();
  const navigate = useNavigate();

  if (!cloudModalProvider) return null;

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-[#0f172a]/20 backdrop-blur-[4px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) setCloudModalProvider(null);
      }}
      role="dialog"
      aria-modal="true"
      aria-label={`${cloudModalProvider} integration notice`}
    >
      <div className="w-full max-w-md rounded-2xl bg-surface-container-lowest border border-outline-variant/50 shadow-[0_20px_25px_-5px_rgba(15,23,42,0.08),0_8px_10px_-6px_rgba(15,23,42,0.04)] p-6">
        <div className="flex items-start justify-between gap-4 mb-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-surface-container text-primary flex items-center justify-center">
              <span className="material-symbols-outlined text-[22px]">
                {cloudModalProvider === 'Google Drive' ? 'add_to_drive' : 'folder_shared'}
              </span>
            </div>
            <div>
              <h3 className="font-headline-md text-headline-md font-semibold text-on-surface">
                {cloudModalProvider} Connector
              </h3>
              <span className="font-label-sm text-label-sm text-on-surface-variant uppercase">
                OAuth Backend Required
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setCloudModalProvider(null)}
            className="p-1 rounded-lg text-on-surface-variant hover:bg-surface-container-low"
            aria-label="Close modal"
          >
            <span className="material-symbols-outlined text-[20px]">close</span>
          </button>
        </div>

        <p className="font-body-md text-body-md text-on-surface-variant leading-relaxed mb-4">
          Direct {cloudModalProvider} file picking requires a configured OAuth client ID and cloud relay service, which are not connected in this standalone local frontend build.
        </p>

        <div className="p-3 rounded-xl bg-surface-container-low mb-5 flex items-start gap-2.5">
          <span className="material-symbols-outlined text-tertiary text-[18px] mt-0.5">
            verified_user
          </span>
          <p className="font-body-sm text-body-sm text-on-surface-variant">
            You can still drag and drop local files directly into Toolora — all supported PDF &amp; image tools execute 100% inside your browser sandbox with zero uploads.
          </p>
        </div>

        <div className="flex items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={() => setCloudModalProvider(null)}
            className="px-4 py-2 rounded-lg bg-surface-container hover:bg-surface-container-high text-on-surface font-body-md text-body-md transition-colors"
          >
            Close
          </button>
          <button
            type="button"
            onClick={() => {
              setCloudModalProvider(null);
              navigate('/upload-studio');
            }}
            className="px-4 py-2 rounded-lg bg-primary-container hover:bg-primary text-on-primary font-body-md text-body-md font-medium shadow-[inset_0_1px_0_rgba(255,255,255,0.15)] transition-all"
          >
            Open Local Upload Studio
          </button>
        </div>
      </div>
    </div>
  );
}
