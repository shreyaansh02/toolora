import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ALL_TOOLS, detectRecommendedTool } from '../data/toolsCatalog';
import { useWorkspace } from '../context/WorkspaceContext';

const HERO_LINE_1 = 'Drop any file.';
const HERO_LINE_2 = 'Pick what happens next.';

const EVERYDAY_RECIPES = [
  {
    toolId: 'compress-pdf',
    badge: 'PDF → SMALLER PDF',
    title: 'Shrink a heavy PDF',
    icon: 'compress',
    description:
      'Makes scanned forms and slide decks small enough to email—without turning text fuzzy.',
    sampleFile: 'tax-return-2025.pdf',
    resultText: '14.2 MB → 1.8 MB',
  },
  {
    toolId: 'video-to-audio',
    badge: 'VIDEO → AUDIO',
    title: 'Turn a video into MP3',
    icon: 'graphic_eq',
    description:
      'Pulls clean audio out of any phone recording, lecture, or screen capture in seconds.',
    sampleFile: 'podcast-clip.mov',
    resultText: '84.0 MB → 6.4 MB',
  },
  {
    toolId: 'image-compressor',
    badge: 'IMAGE → SMALLER',
    title: 'Compress photos cleanly',
    icon: 'photo_size_select_large',
    description:
      'Shrinks high-res JPG, PNG, and WebP photos for web forms and email with zero visible blur.',
    sampleFile: 'product-shot.jpg',
    resultText: '4.8 MB → 620 KB',
  },
  {
    toolId: 'merge-pdf',
    badge: 'MERGE → 1 PDF',
    title: 'Combine pages into one PDF',
    icon: 'library_add',
    description:
      'Stitch separate PDFs or phone photos into a single ordered document ready to send.',
    sampleFile: '3 receipts',
    resultText: '1 clean PDF',
  },
  {
    toolId: 'webp-converter',
    badge: 'IMG → WEBP / JPG',
    title: 'Convert image formats',
    icon: 'transform',
    description:
      'Turn PNG, JPG, WebP, or AVIF photos into lightweight, universally compatible formats.',
    sampleFile: 'IMG_4092.png',
    resultText: 'Universal WebP',
  },
  {
    toolId: 'audio-cutter',
    badge: 'TRIM → AUDIO CLIP',
    title: 'Cut & trim an audio file',
    icon: 'content_cut',
    description:
      'Keep only the part of a voice memo or song you need with an interactive waveform.',
    sampleFile: 'meeting-notes.wav',
    resultText: '42:10 → 04:15',
  },
];

const QUICK_INTENTS = [
  { label: 'Make a PDF smaller', toolId: 'compress-pdf', badge: 'PDF → SMALLER PDF' },
  { label: 'Turn video into MP3', toolId: 'video-to-audio', badge: 'MP4 / MOV → MP3' },
  { label: 'Merge PDFs', toolId: 'merge-pdf', badge: 'MANY → 1 PDF' },
  { label: 'Compress image', toolId: 'image-compressor', badge: 'JPG / PNG → SMALLER' },
  { label: 'PDF to Word', toolId: 'pdf-to-word', badge: 'PDF → DOCX' },
];

const CATEGORY_PILLS = [
  { id: 'all', label: 'ALL' },
  { id: 'pdf', label: 'PDF' },
  { id: 'image', label: 'IMAGES' },
  { id: 'video', label: 'VIDEO' },
  { id: 'audio', label: 'AUDIO' },
  { id: 'document', label: 'DOCS' },
  { id: 'academic', label: 'ACADEMIC' },
];

function TypingCursor({ fading }) {
  return (
    <span
      aria-hidden="true"
      className={`inline-block w-[2.5px] sm:w-[3px] h-[0.82em] align-[-0.06em] ml-[3px] bg-current transition-opacity duration-300 ${
        fading ? 'opacity-0' : 'hero-typing-cursor'
      }`}
    />
  );
}

export default function HomePage() {
  const navigate = useNavigate();
  const { addFiles, uploading, showToast } = useWorkspace();
  const fileInputRef = useRef(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('all');
  const [activeIntent, setActiveIntent] = useState(QUICK_INTENTS[0]);

  // Hero typing animation state
  const [line1Count, setLine1Count] = useState(0);
  const [line2Count, setLine2Count] = useState(0);
  const [showLine2, setShowLine2] = useState(false);
  const [cursorFading, setCursorFading] = useState(false);
  const [cursorRemoved, setCursorRemoved] = useState(false);

  useEffect(() => {
    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (prefersReducedMotion) {
      setLine1Count(HERO_LINE_1.length);
      setShowLine2(true);
      setLine2Count(HERO_LINE_2.length);
      setCursorRemoved(true);
      return undefined;
    }

    let cancelled = false;
    const timers = [];
    const schedule = (fn, delay) => {
      const id = window.setTimeout(() => {
        if (!cancelled) fn();
      }, delay);
      timers.push(id);
    };

    setLine1Count(0);
    setLine2Count(0);
    setShowLine2(false);
    setCursorFading(false);
    setCursorRemoved(false);

    const line1StepMs = 38;
    const pauseMs = 420;
    const line2StepMs = 36;

    for (let i = 1; i <= HERO_LINE_1.length; i += 1) {
      schedule(() => setLine1Count(i), i * line1StepMs);
    }

    const line1EndMs = HERO_LINE_1.length * line1StepMs;
    const line2StartMs = line1EndMs + pauseMs;
    schedule(() => setShowLine2(true), line2StartMs);

    for (let j = 1; j <= HERO_LINE_2.length; j += 1) {
      schedule(() => setLine2Count(j), line2StartMs + j * line2StepMs);
    }

    const line2EndMs = line2StartMs + HERO_LINE_2.length * line2StepMs;
    schedule(() => setCursorFading(true), line2EndMs + 220);
    schedule(() => setCursorRemoved(true), line2EndMs + 540);

    return () => {
      cancelled = true;
      timers.forEach((id) => window.clearTimeout(id));
    };
  }, []);

  const categoryCounts = useMemo(() => {
    const counts = { all: ALL_TOOLS.length };
    ALL_TOOLS.forEach((t) => {
      counts[t.category] = (counts[t.category] || 0) + 1;
    });
    return counts;
  }, []);

  const filteredTools = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return ALL_TOOLS.filter((tool) => {
      const catMatch = selectedCategory === 'all' || tool.category === selectedCategory;
      if (!catMatch) return false;
      if (!q) return true;
      return (
        tool.name.toLowerCase().includes(q) ||
        tool.description.toLowerCase().includes(q) ||
        (tool.footerTag || '').toLowerCase().includes(q) ||
        tool.category.toLowerCase().includes(q)
      );
    });
  }, [searchQuery, selectedCategory]);

  const handleHeroFilePicked = async (e) => {
    const files = e.target.files;
    if (!files?.length) return;
    try {
      const added = await addFiles(files);
      if (added.length > 0) {
        const recId = detectRecommendedTool(added.map((f) => ({ name: f.name, type: f.type })));
        showToast(
          `Loaded ${added.length} file${added.length > 1 ? 's' : ''}. Opening workspace…`,
          'success'
        );
        navigate(`/tool/${recId || activeIntent.toolId}`);
      }
    } catch {
      // Error surfaced via toast in WorkspaceContext
    } finally {
      e.target.value = '';
    }
  };

  const handleSearchSubmit = (e) => {
    e.preventDefault();
    const target = document.getElementById('directory');
    if (target) {
      target.scrollIntoView({ behavior: 'smooth' });
    }
  };

  return (
    <div className="flex flex-col w-full">
      {/* Section 1: Hero Workbench */}
      <section className="relative overflow-hidden border-b-2 border-ink bg-paper py-16 lg:py-24 px-6 lg:px-12">
        {/* Abstract Organic Background Shapes */}
        <svg
          className="absolute inset-0 w-full h-full pointer-events-none"
          viewBox="0 0 1280 640"
          fill="none"
          preserveAspectRatio="xMidYMid slice"
          aria-hidden="true"
        >
          <path
            d="M-80 420C140 280 310 520 560 390C810 260 940 80 1360 180V640H-80V420Z"
            fill="#F2EFE9"
            opacity="0.85"
          />
          <circle cx="1080" cy="120" r="220" fill="#F7E6DF" opacity="0.65" />
          <circle cx="180" cy="140" r="160" fill="#E7E2D8" opacity="0.5" />
          <path
            d="M60 560C280 470 460 590 740 500C980 422 1140 510 1320 440"
            stroke="#D5D0C5"
            strokeWidth="1.5"
          />
        </svg>

        <div className="relative z-10 max-w-4xl mx-auto flex flex-col items-center text-center gap-8">
          {/* Editorial Eyebrow */}
          <div className="inline-flex items-center gap-2.5 px-4 py-1.5 rounded-full bg-desk border border-ink/20">
            <span className="w-2 h-2 rounded-full bg-signal" aria-hidden="true" />
            <span className="font-mono text-xs text-ink tracking-widest uppercase">
              Everything You Need · Made Simple
            </span>
          </div>

          {/* Large Editorial Headline with zero-shift typing animation */}
          <h1
            aria-label={`${HERO_LINE_1} ${HERO_LINE_2}`}
            className="relative font-serif text-4xl sm:text-6xl lg:text-7xl leading-none tracking-tight text-ink text-balance"
          >
            <span aria-hidden="true" className="invisible select-none block">
              {HERO_LINE_1} <span className="italic text-signal">{HERO_LINE_2}</span>
            </span>
            <span aria-hidden="true" className="absolute inset-0 block">
              {HERO_LINE_1.slice(0, line1Count)}
              {!showLine2 && !cursorRemoved && <TypingCursor fading={cursorFading} />}
              {showLine2 && (
                <>
                  {' '}
                  <span className="italic text-signal">
                    {HERO_LINE_2.slice(0, line2Count)}
                    {!cursorRemoved && <TypingCursor fading={cursorFading} />}
                  </span>
                </>
              )}
            </span>
          </h1>

          <p className="font-sans text-base sm:text-lg text-ink-muted max-w-xl leading-relaxed text-pretty">
            Convert, shrink, trim, or clean PDFs, photos, audio, and video in plain English—no sign-up, no watermarks, and zero confusing settings.
          </p>

          {/* Unified Editorial Search & Upload Bar */}
          <div className="w-full max-w-3xl bg-paper border-2 border-ink rounded-2xl md:rounded-full shadow-[0_14px_40px_rgba(20,20,19,0.08)] p-2 flex flex-col md:flex-row items-stretch md:items-center gap-2">
            <form
              role="search"
              onSubmit={handleSearchSubmit}
              className="flex-1 flex items-center gap-3 px-4 py-2"
            >
              <span className="material-symbols-outlined text-signal text-[20px]" aria-hidden="true">
                search
              </span>
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                aria-label="What do you want to do with your file?"
                placeholder={`Search ${ALL_TOOLS.length} tools (e.g. shrink PDF, video to MP3)...`}
                className="w-full bg-transparent border-0 text-sm text-ink placeholder:text-ink-muted focus:ring-0 focus:outline-none p-0"
              />
            </form>

            <span className="hidden md:block w-px h-8 bg-rule" aria-hidden="true" />

            <div className="flex items-center justify-between md:justify-start gap-3 px-4 py-1.5">
              <div className="text-left">
                <div className="font-mono text-[11px] font-bold text-signal leading-tight">
                  {activeIntent.badge}
                </div>
                <div className="font-sans text-xs font-semibold text-ink leading-tight">
                  {activeIntent.label}
                </div>
              </div>
              <button
                type="button"
                onClick={() => navigate(`/tool/${activeIntent.toolId}`)}
                className="font-mono text-xs px-3 py-1 rounded-full bg-desk hover:bg-desk-dim text-ink border border-rule transition-colors cursor-pointer shrink-0"
              >
                Open tool
              </button>
            </div>

            <input
              ref={fileInputRef}
              type="file"
              multiple
              className="hidden"
              onChange={handleHeroFilePicked}
            />
            <button
              type="button"
              disabled={uploading}
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center justify-center gap-2 px-6 py-3 rounded-full bg-signal hover:bg-signal-hover text-on-signal font-semibold text-sm transition-colors cursor-pointer shrink-0 disabled:opacity-60"
            >
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                upload_file
              </span>
              <span>{uploading ? 'Uploading…' : 'Choose a file'}</span>
            </button>
          </div>

          {/* Subtle Quick Intent Pills */}
          <div className="flex flex-wrap items-center justify-center gap-2">
            <span className="font-mono text-xs text-ink-muted mr-1">POPULAR:</span>
            {QUICK_INTENTS.map((intent) => (
              <button
                key={intent.toolId}
                type="button"
                onClick={() => {
                  setActiveIntent(intent);
                  navigate(`/tool/${intent.toolId}`);
                }}
                className="px-3.5 py-1 rounded-full bg-paper/90 border border-rule hover:border-ink font-mono text-xs text-ink transition-colors cursor-pointer"
              >
                {intent.label}
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* Section 2: Popular Before & After Recipes (6-Cell Tactile Grid) */}
      <section id="recipes" className="py-12 border-b-2 border-ink">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-8">
          <div className="flex flex-col gap-1">
            <span className="font-mono text-xs text-signal font-bold tracking-wider">
              EVERYDAY RECIPES
            </span>
            <h2 className="font-serif text-4xl text-ink">Most people start right here</h2>
          </div>
          <p className="font-sans text-sm text-ink-muted max-w-md">
            Click any card to launch the live tool workspace. Real processing—no technical jargon.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {EVERYDAY_RECIPES.map((recipe) => (
            <Link
              key={recipe.toolId}
              to={`/tool/${recipe.toolId}`}
              className="bg-paper border-2 border-ink shadow-[4px_4px_0px_#141413] hover:bg-desk-dim/40 p-6 flex flex-col justify-between gap-6 transition-colors group"
            >
              <header className="flex items-start justify-between gap-4">
                <div className="flex flex-col gap-1">
                  <span className="font-mono text-xs text-signal font-bold">{recipe.badge}</span>
                  <h3 className="font-serif text-2xl text-ink group-hover:text-signal transition-colors">
                    {recipe.title}
                  </h3>
                </div>
                <span
                  className="material-symbols-outlined text-ink-muted group-hover:text-signal text-[22px]"
                  aria-hidden="true"
                >
                  {recipe.icon}
                </span>
              </header>
              <div className="flex flex-col gap-4">
                <p className="font-sans text-sm text-ink-muted">{recipe.description}</p>
                <div className="flex items-center justify-between pt-3 border-t border-rule font-mono text-xs">
                  <span className="text-ink-muted">{recipe.sampleFile}</span>
                  <span className="text-sage font-bold tabular-nums">{recipe.resultText}</span>
                </div>
              </div>
            </Link>
          ))}
        </div>
      </section>

      {/* Section 3: Filterable Tool Directory */}
      <section id="directory" className="py-12 border-b-2 border-ink">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6 mb-8">
          <div className="flex flex-col gap-1">
            <span className="font-mono text-xs text-signal font-bold tracking-wider">
              COMPLETE TOOL INDEX
            </span>
            <h2 className="font-serif text-4xl text-ink">Browse by what you have</h2>
          </div>

          <div
            className="flex flex-wrap items-center gap-2"
            role="group"
            aria-label="Filter tools by file type"
          >
            {CATEGORY_PILLS.map((pill) => {
              const isActive = selectedCategory === pill.id;
              const count = categoryCounts[pill.id] || 0;
              return (
                <button
                  key={pill.id}
                  type="button"
                  onClick={() => setSelectedCategory(pill.id)}
                  className={`px-3.5 py-1.5 border border-ink font-mono text-xs cursor-pointer transition-colors ${
                    isActive
                      ? 'bg-signal text-on-signal'
                      : 'bg-paper text-ink hover:bg-desk-dim'
                  }`}
                >
                  {pill.label} ({count})
                </button>
              );
            })}
          </div>
        </div>

        {filteredTools.length === 0 ? (
          <div className="bg-paper border-2 border-ink p-8 text-center">
            <p className="font-serif text-2xl text-ink mb-2">No matching tools found</p>
            <p className="font-sans text-sm text-ink-muted mb-4">
              Try clearing your search or switching back to all categories.
            </p>
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setSelectedCategory('all');
              }}
              className="px-4 py-2 bg-signal text-on-signal border border-ink font-mono text-xs cursor-pointer"
            >
              RESET FILTERS
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 border-t-2 border-l-2 border-ink bg-paper">
            {filteredTools.map((tool) => (
              <Link
                key={tool.id}
                to={`/tool/${tool.id}`}
                className="text-left p-4 hover:bg-desk border-r-2 border-b-2 border-ink flex items-center justify-between gap-3 transition-colors group"
              >
                <div className="min-w-0">
                  <div className="font-sans text-sm font-semibold text-ink group-hover:text-signal transition-colors truncate">
                    {tool.name}
                  </div>
                  <div className="font-sans text-xs text-ink-muted truncate">
                    {tool.description}
                  </div>
                </div>
                <span className="font-mono text-xs text-signal font-bold shrink-0">
                  {(tool.footerTag || tool.badge || 'OPEN').toUpperCase()}
                </span>
              </Link>
            ))}
          </div>
        )}
      </section>

      {/* Section 4: Plain-English Privacy & Trust Strip */}
      <section id="privacy" className="grid grid-cols-1 md:grid-cols-3 border-b-2 border-ink bg-paper">
        <div className="p-8 md:border-r-2 border-ink flex flex-col gap-2">
          <span className="material-symbols-outlined text-signal text-[24px]" aria-hidden="true">
            lock
          </span>
          <h3 className="font-serif text-2xl text-ink">Private by default</h3>
          <p className="font-sans text-sm text-ink-muted leading-relaxed">
            Your files are encrypted in transit and automatically wiped from our servers 60 minutes after you finish.
          </p>
        </div>
        <div className="p-8 md:border-r-2 border-ink flex flex-col gap-2 border-t-2 md:border-t-0 border-ink">
          <span className="material-symbols-outlined text-signal text-[24px]" aria-hidden="true">
            devices
          </span>
          <h3 className="font-serif text-2xl text-ink">Works on anything</h3>
          <p className="font-sans text-sm text-ink-muted leading-relaxed">
            Runs right in your browser on iPhone, Android, Mac, or Windows—no downloads or plugins required.
          </p>
        </div>
        <div className="p-8 flex flex-col gap-2 border-t-2 md:border-t-0 border-ink">
          <span className="material-symbols-outlined text-signal text-[24px]" aria-hidden="true">
            verified
          </span>
          <h3 className="font-serif text-2xl text-ink">No watermarks, ever</h3>
          <p className="font-sans text-sm text-ink-muted leading-relaxed">
            Your finished PDFs, photos, and videos come out clean—no Toolora logos stamped on your work.
          </p>
        </div>
      </section>
    </div>
  );
}
