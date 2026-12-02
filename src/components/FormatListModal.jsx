import React from 'react';
import { useNavigate } from 'react-router-dom';
import { SUPPORTED_FORMATS_BY_CATEGORY } from '../data/toolsCatalog';
import { useWorkspace } from '../context/WorkspaceContext';

export default function FormatListModal() {
  const { formatsModalOpen, setFormatsModalOpen } = useWorkspace();
  const navigate = useNavigate();

  if (!formatsModalOpen) return null;

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-[#0f172a]/20 backdrop-blur-[4px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) setFormatsModalOpen(false);
      }}
      role="dialog"
      aria-modal="true"
      aria-label="Supported file formats directory"
    >
      <div className="w-full max-w-2xl rounded-2xl bg-surface-container-lowest border border-outline-variant/50 shadow-[0_20px_25px_-5px_rgba(15,23,42,0.08),0_8px_10px_-6px_rgba(15,23,42,0.04)] overflow-hidden">
        <div className="px-6 py-4 border-b border-surface-container flex items-center justify-between">
          <div>
            <h3 className="font-headline-md text-headline-md font-semibold text-on-surface">
              50+ Supported File Formats
            </h3>
            <p className="font-body-sm text-body-sm text-on-surface-variant">
              Click any format group to launch its specialized workspace.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setFormatsModalOpen(false)}
            className="p-1.5 rounded-lg text-on-surface-variant hover:bg-surface-container-low"
            aria-label="Close formats modal"
          >
            <span className="material-symbols-outlined text-[20px]">close</span>
          </button>
        </div>

        <div className="p-6 max-h-[65vh] overflow-y-auto space-y-5">
          {SUPPORTED_FORMATS_BY_CATEGORY.map((group) => (
            <div
              key={group.category}
              className="p-4 rounded-xl bg-surface-container-low/70 flex flex-col gap-3"
            >
              <div className="flex items-center justify-between gap-2">
                <h4 className="font-body-md font-semibold text-on-surface">{group.category}</h4>
                <button
                  type="button"
                  onClick={() => {
                    setFormatsModalOpen(false);
                    navigate(group.path);
                  }}
                  className="inline-flex items-center gap-1 text-primary hover:text-primary-container font-body-sm font-medium"
                >
                  <span>Open Suite</span>
                  <span className="material-symbols-outlined text-[15px]">arrow_forward</span>
                </button>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {group.formats.map((fmt) => (
                  <span
                    key={fmt}
                    className="px-2 py-0.5 rounded bg-surface-container-lowest text-on-surface-variant font-label-sm text-label-sm font-medium shadow-sm"
                  >
                    {fmt}
                  </span>
                ))}
              </div>
            </div>
          ))}
        </div>

        <div className="px-6 py-3.5 bg-surface-container-low border-t border-surface-container flex items-center justify-between">
          <span className="font-label-sm text-on-surface-variant">
            PDF, Image, CSV/JSON, BibTeX &amp; WAV run 100% locally in-browser
          </span>
          <button
            type="button"
            onClick={() => {
              setFormatsModalOpen(false);
              navigate('/all-tools-directory');
            }}
            className="px-4 py-1.5 rounded-lg bg-primary-container hover:bg-primary text-on-primary font-body-sm font-medium transition-colors"
          >
            Browse All Tools
          </button>
        </div>
      </div>
    </div>
  );
}
