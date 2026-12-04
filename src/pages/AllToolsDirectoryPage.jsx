import React, { useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ALL_TOOLS, TOOL_CATEGORIES } from '../data/toolsCatalog';
import ToolCard from '../components/ToolCard';

const CATEGORY_TABS = [
  { id: 'all', label: 'All Suites' },
  ...TOOL_CATEGORIES.map((c) => ({ id: c.id, label: c.title })),
];

export default function AllToolsDirectoryPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const activeCategory = searchParams.get('category') || 'all';
  const activeEngine = searchParams.get('engine') || 'all';
  const query = searchParams.get('q') || '';

  const updateParam = (key, value) => {
    const next = new URLSearchParams(searchParams);
    if (!value || value === 'all') next.delete(key);
    else next.set(key, value);
    setSearchParams(next, { replace: true });
  };

  const filteredTools = useMemo(() => {
    const q = query.trim().toLowerCase();
    return ALL_TOOLS.filter((tool) => {
      if (tool.hiddenInDirectory) return false;
      if (activeCategory !== 'all' && tool.category !== activeCategory) return false;
      if (activeEngine !== 'all' && tool.engine !== activeEngine) return false;
      if (!q) return true;
      return (
        tool.name.toLowerCase().includes(q) ||
        tool.description.toLowerCase().includes(q) ||
        tool.footerTag.toLowerCase().includes(q) ||
        tool.category.toLowerCase().includes(q) ||
        (tool.accept || '').toLowerCase().includes(q)
      );
    });
  }, [activeCategory, activeEngine, query]);

  const localTotal = ALL_TOOLS.filter((t) => t.engine === 'local').length;

  return (
    <div className="max-w-7xl mx-auto px-6 lg:px-12 py-12 w-full">
      {/* Header */}
      <div className="max-w-3xl mb-10">
        <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-paper border border-ink/20 text-signal font-mono text-xs uppercase tracking-wider font-bold mb-3">
          <span>Complete Tool Directory</span>
          <span className="w-1 h-1 rounded-full bg-signal" />
          <span>{ALL_TOOLS.length} Free Tools Ready</span>
        </div>
        <h1 className="font-serif text-4xl sm:text-5xl text-ink tracking-tight">
          All Tools Directory
        </h1>
        <p className="font-sans text-base text-ink-muted mt-2">
          Search across every Toolora tool by name, file format, or category—free, instant, and private.
        </p>
      </div>

      {/* Search & Category Controls */}
      <div className="p-4 bg-paper border-2 border-ink shadow-[4px_4px_0px_#141413] space-y-4 mb-8">
        <div className="flex flex-col md:flex-row gap-3">
          <div className="relative flex-1">
            <span className="material-symbols-outlined text-[20px] text-signal absolute left-3.5 top-1/2 -translate-y-1/2">
              search
            </span>
            <input
              type="text"
              value={query}
              onChange={(e) => updateParam('q', e.target.value)}
              placeholder="Search by tool name or file type (e.g. PDF, JPG, MP3, MP4, Word)…"
              className="w-full pl-10 pr-10 py-2.5 precision-input font-sans text-sm text-ink"
            />
            {query && (
              <button
                type="button"
                onClick={() => updateParam('q', '')}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-ink-muted hover:text-ink cursor-pointer"
                aria-label="Clear search"
              >
                <span className="material-symbols-outlined text-[18px]">close</span>
              </button>
            )}
          </div>
        </div>

        {/* Category Tabs */}
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
          {CATEGORY_TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => updateParam('category', tab.id)}
              className={`px-3.5 py-1.5 rounded-lg font-body-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                activeCategory === tab.id
                  ? 'bg-primary-container text-on-primary shadow-sm'
                  : 'bg-surface-container-lowest text-on-surface-variant hover:text-on-surface hover:bg-surface-container'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Result Count */}
      <div className="flex items-center justify-between mb-5 font-label-sm text-on-surface-variant">
        <span className="tabular-nums">
          Showing {filteredTools.length} of {ALL_TOOLS.length} utilities
        </span>
        {(activeCategory !== 'all' || activeEngine !== 'all' || query) && (
          <button
            type="button"
            onClick={() => setSearchParams({})}
            className="text-primary hover:underline font-medium"
          >
            Reset all filters
          </button>
        )}
      </div>

      {/* Tools Grid */}
      {filteredTools.length === 0 ? (
        <div className="p-16 rounded-2xl bg-surface-container-lowest text-center shadow-sm">
          <span className="material-symbols-outlined text-[40px] text-outline mb-3 block">
            search_off
          </span>
          <h2 className="font-headline-md font-semibold text-on-surface mb-1">
            No matching utilities found
          </h2>
          <p className="font-body-sm text-on-surface-variant mb-5">
            Try clearing filters or searching for a format like PDF, JPG, PNG, CSV, or WAV.
          </p>
          <button
            type="button"
            onClick={() => setSearchParams({})}
            className="px-4 py-2 rounded-lg bg-primary-container text-on-primary font-body-sm font-medium"
          >
            Show All Utilities
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
          {filteredTools.map((tool) => (
            <ToolCard key={tool.id} tool={tool} showEnginePill />
          ))}
        </div>
      )}
    </div>
  );
}
