import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ALL_TOOLS } from '../data/toolsCatalog';
import { useWorkspace } from '../context/WorkspaceContext';

const QUICK_PAGES = [
  { label: 'Upload Studio', subtitle: 'Inspect, hash, and process staged files', to: '/upload-studio', icon: 'upload_file' },
  { label: 'PDF Suite', subtitle: '32+ PDF manipulation tools', to: '/pdf-tools', icon: 'picture_as_pdf' },
  { label: 'Image Studio', subtitle: 'Compress, resize, and convert images', to: '/image-tools', icon: 'image' },
  { label: 'Document Suite', subtitle: 'Office, CSV, JSON, and text conversions', to: '/document-tools', icon: 'article' },
  { label: 'All Tools Directory', subtitle: 'Browse and filter all utilities', to: '/all-tools-directory', icon: 'apps' },
  { label: 'Security & Privacy', subtitle: 'Zero-Log Sandbox & cryptographic model', to: '/security-and-privacy', icon: 'verified_user' },
];

export default function QuickSearchModal() {
  const { quickSearchOpen, setQuickSearchOpen } = useWorkspace();
  const [query, setQuery] = useState('');
  const [activeIdx, setActiveIdx] = useState(0);
  const inputRef = useRef(null);
  const navigate = useNavigate();

  useEffect(() => {
    if (quickSearchOpen) {
      setQuery('');
      setActiveIdx(0);
      setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [quickSearchOpen]);

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    const matchedTools = ALL_TOOLS.filter((t) => {
      if (!q) return true;
      return (
        t.name.toLowerCase().includes(q) ||
        t.description.toLowerCase().includes(q) ||
        t.footerTag.toLowerCase().includes(q) ||
        t.category.toLowerCase().includes(q)
      );
    }).slice(0, q ? 12 : 8);

    const matchedPages = QUICK_PAGES.filter((p) => {
      if (!q) return true;
      return p.label.toLowerCase().includes(q) || p.subtitle.toLowerCase().includes(q);
    }).slice(0, q ? 5 : 4);

    return [
      ...matchedTools.map((t) => ({
        key: `tool-${t.id}`,
        kind: 'tool',
        title: t.name,
        subtitle: t.description,
        icon: t.icon,
        tag: t.engine === 'local' ? 'LOCAL' : 'CLOUD',
        tagTone: t.engine === 'local' ? 'tertiary' : 'neutral',
        to: `/tool/${t.id}`,
      })),
      ...matchedPages.map((p) => ({
        key: `page-${p.to}`,
        kind: 'page',
        title: p.label,
        subtitle: p.subtitle,
        icon: p.icon,
        tag: 'PAGE',
        tagTone: 'neutral',
        to: p.to,
      })),
    ];
  }, [query]);

  useEffect(() => {
    setActiveIdx(0);
  }, [query]);

  useEffect(() => {
    if (!quickSearchOpen) return;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        setQuickSearchOpen(false);
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActiveIdx((i) => (results.length ? (i + 1) % results.length : 0));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveIdx((i) => (results.length ? (i - 1 + results.length) % results.length : 0));
      } else if (e.key === 'Enter' && results[activeIdx]) {
        e.preventDefault();
        navigate(results[activeIdx].to);
        setQuickSearchOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [quickSearchOpen, results, activeIdx, navigate, setQuickSearchOpen]);

  if (!quickSearchOpen) return null;

  return (
    <div
      className="fixed inset-0 z-[70] flex items-start justify-center pt-[10vh] px-4 bg-[#0f172a]/20 backdrop-blur-[4px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) setQuickSearchOpen(false);
      }}
      role="dialog"
      aria-modal="true"
      aria-label="Quick Search Command Palette"
    >
      <div className="w-full max-w-2xl rounded-2xl bg-surface-container-lowest border border-outline-variant/50 shadow-[0_20px_25px_-5px_rgba(15,23,42,0.08),0_8px_10px_-6px_rgba(15,23,42,0.04)] overflow-hidden">
        <div className="flex items-center gap-3 px-4 py-3.5 border-b border-surface-container">
          <span className="material-symbols-outlined text-on-surface-variant text-[20px]">search</span>
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search tools, formats (PDF, JPG, WEBP, CSV), or pages…"
            className="w-full bg-transparent text-on-surface placeholder:text-outline font-body-md text-body-md focus:outline-none"
          />
          <kbd className="px-1.5 py-0.5 rounded bg-surface-container text-on-surface-variant font-label-sm text-label-sm">
            ESC
          </kbd>
        </div>

        <div className="max-h-[58vh] overflow-y-auto p-2">
          {results.length === 0 ? (
            <div className="py-10 text-center text-on-surface-variant">
              <span className="material-symbols-outlined text-[32px] text-outline mb-2 block">
                search_off
              </span>
              <p className="font-body-md">No matching tools or pages for "{query}".</p>
            </div>
          ) : (
            <div className="space-y-0.5">
              {results.map((item, idx) => {
                const isSelected = idx === activeIdx;
                return (
                  <button
                    key={item.key}
                    type="button"
                    onMouseEnter={() => setActiveIdx(idx)}
                    onClick={() => {
                      navigate(item.to);
                      setQuickSearchOpen(false);
                    }}
                    className={`w-full text-left px-3 py-2.5 rounded-xl flex items-center justify-between gap-3 transition-colors ${
                      isSelected
                        ? 'bg-surface-container text-on-surface'
                        : 'hover:bg-surface-container-low text-on-surface'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div
                        className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${
                          isSelected
                            ? 'bg-primary text-on-primary'
                            : 'bg-surface-container-low text-primary'
                        }`}
                      >
                        <span className="material-symbols-outlined text-[19px]">{item.icon}</span>
                      </div>
                      <div className="min-w-0">
                        <div className="font-body-md font-medium text-on-surface truncate">
                          {item.title}
                        </div>
                        <div className="font-body-sm text-on-surface-variant truncate">
                          {item.subtitle}
                        </div>
                      </div>
                    </div>
                    <span
                      className={`px-2 py-0.5 rounded font-label-sm text-label-sm shrink-0 ${
                        item.tagTone === 'tertiary'
                          ? 'bg-tertiary-fixed/60 text-on-tertiary-fixed'
                          : 'bg-surface-container-high text-on-surface-variant'
                      }`}
                    >
                      {item.tag}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="px-4 py-2.5 bg-surface-container-low/80 border-t border-surface-container flex items-center justify-between text-on-surface-variant font-label-sm text-label-sm">
          <div className="flex items-center gap-3">
            <span>↑↓ Navigate</span>
            <span>↵ Open</span>
          </div>
          <span>{ALL_TOOLS.length} indexed utilities</span>
        </div>
      </div>
    </div>
  );
}
