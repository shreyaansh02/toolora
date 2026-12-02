import React, { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ALL_TOOLS, TOOL_CATEGORIES } from '../data/toolsCatalog';
import ToolCard from '../components/ToolCard';
import { useWorkspace } from '../context/WorkspaceContext';

const SUITE_META = {
  pdf: {
    eyebrow: 'PDF Workspace',
    title: 'PDF Suite',
    subtitle:
      'Complete client-side manipulation power: merge, compress, split, remove pages, reorder/rotate sheets, stamp images, and sanitize metadata.',
    defaultTool: 'merge-pdf',
    accept: '.pdf,application/pdf',
  },
  image: {
    eyebrow: 'Image Studio',
    title: 'Image Tools',
    subtitle:
      'High-precision browser image processing: compress JPG/PNG/WebP, resize to exact pixel presets, convert formats, bundle images into PDF, and strip EXIF metadata.',
    defaultTool: 'image-compressor',
    accept: 'image/*,.pdf',
  },
  document: {
    eyebrow: 'Document Suite',
    title: 'Document Tools',
    subtitle:
      'Bridge Office, CSV, JSON, plain text, and Markdown pipelines with clean formatting and zero tracking.',
    defaultTool: 'text-to-pdf',
    accept: '.txt,.md,.csv,.json,.pdf,.docx,.xlsx',
  },
};

export default function CategorySuitePage({ category }) {
  const meta = SUITE_META[category] || SUITE_META.pdf;
  const catCard = TOOL_CATEGORIES.find((c) => c.id === category);
  const [engineFilter, setEngineFilter] = useState('all');
  const [search, setSearch] = useState('');
  const { addFiles, showToast } = useWorkspace();
  const navigate = useNavigate();

  const tools = useMemo(() => {
    return ALL_TOOLS.filter((t) => {
      if (t.category !== category) return false;
      if (engineFilter !== 'all' && t.engine !== engineFilter) return false;
      if (search.trim()) {
        const q = search.toLowerCase();
        return (
          t.name.toLowerCase().includes(q) ||
          t.description.toLowerCase().includes(q) ||
          t.footerTag.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [category, engineFilter, search]);

  const localCount = ALL_TOOLS.filter((t) => t.category === category && t.engine === 'local').length;

  const handleQuickDrop = async (e) => {
    e.preventDefault();
    const dropped = e.dataTransfer?.files || e.target?.files;
    if (dropped?.length) {
      await addFiles(dropped);
      showToast(`Staged ${dropped.length} file(s). Opening workspace…`, 'success');
      navigate(`/tool/${meta.defaultTool}`);
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-6 lg:px-12 py-12 w-full">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6 mb-10">
        <div>
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-surface-container-high text-primary font-label-sm uppercase tracking-wider font-semibold mb-3">
            <span className="material-symbols-outlined text-[15px]">
              {catCard?.icon || 'widgets'}
            </span>
            <span>{meta.eyebrow}</span>
            <span className="w-1 h-1 rounded-full bg-primary/40" />
            <span>{localCount} Local Engines Ready</span>
          </div>
          <h1 className="font-headline-xl-mobile text-headline-xl-mobile sm:font-headline-xl sm:text-headline-xl font-bold text-on-surface tracking-tight">
            {meta.title}
          </h1>
          <p className="font-body-lg text-on-surface-variant mt-2 max-w-2xl">{meta.subtitle}</p>
        </div>

        {/* Quick drop pill */}
        <label
          onDragOver={(e) => e.preventDefault()}
          onDrop={handleQuickDrop}
          className="cursor-pointer px-5 py-3 rounded-xl bg-surface-container-lowest border-[1.5px] border-dashed border-outline-variant hover:border-primary-container shadow-sm flex items-center gap-3 transition-colors shrink-0"
        >
          <input
            type="file"
            multiple
            accept={meta.accept}
            className="hidden"
            onChange={handleQuickDrop}
          />
          <span className="material-symbols-outlined text-primary-container text-[24px]">
            upload_file
          </span>
          <div className="text-left">
            <div className="font-body-sm font-semibold text-on-surface">Quick Launch File</div>
            <div className="font-label-sm text-on-surface-variant">
              Drop or click to start instantly
            </div>
          </div>
        </label>
      </div>

      {/* Filter Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-8 p-3 rounded-2xl bg-surface-container-low">
        <div className="flex items-center gap-1.5 flex-wrap">
          {[
            { id: 'all', label: 'All Utilities' },
            { id: 'local', label: 'In-Browser Ready' },
            { id: 'server', label: 'Cloud Worker' },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setEngineFilter(tab.id)}
              className={`px-3.5 py-1.5 rounded-lg font-body-sm font-medium transition-colors ${
                engineFilter === tab.id
                  ? 'bg-surface-container-lowest text-primary shadow-sm'
                  : 'text-on-surface-variant hover:text-on-surface hover:bg-surface-container'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-72">
          <span className="material-symbols-outlined text-[18px] text-outline absolute left-3 top-1/2 -translate-y-1/2">
            search
          </span>
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={`Filter ${meta.title.toLowerCase()}…`}
            className="w-full pl-9 pr-3 py-1.5 precision-input font-body-sm text-on-surface"
          />
        </div>
      </div>

      {/* Grid */}
      {tools.length === 0 ? (
        <div className="p-12 rounded-2xl bg-surface-container-lowest text-center shadow-sm">
          <p className="font-body-md text-on-surface-variant mb-4">
            No utilities match your current filter.
          </p>
          <button
            type="button"
            onClick={() => {
              setEngineFilter('all');
              setSearch('');
            }}
            className="px-4 py-2 rounded-lg bg-surface-container hover:bg-surface-container-high font-body-sm font-medium text-on-surface"
          >
            Reset Filters
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
          {tools.map((tool) => (
            <ToolCard key={tool.id} tool={tool} showEnginePill />
          ))}
        </div>
      )}

      {/* Footer link to full directory */}
      <div className="mt-14 p-6 rounded-2xl bg-surface-container-low flex flex-col sm:flex-row items-center justify-between gap-4">
        <div>
          <h2 className="font-headline-md font-semibold text-on-surface">
            Looking for another format?
          </h2>
          <p className="font-body-sm text-on-surface-variant">
            Explore all 6 suites including Academic &amp; Research, Audio Engine, and Video Toolkit.
          </p>
        </div>
        <Link
          to="/all-tools-directory"
          className="px-5 py-2.5 rounded-lg bg-surface-container-lowest hover:bg-surface-container text-primary font-body-sm font-medium shadow-sm inline-flex items-center gap-1.5 shrink-0 transition-colors"
        >
          <span>Open All Tools Directory</span>
          <span className="material-symbols-outlined text-[17px]">arrow_forward</span>
        </Link>
      </div>
    </div>
  );
}
