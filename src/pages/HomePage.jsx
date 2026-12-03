import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import HeroUploadWorkspace from '../components/HeroUploadWorkspace';
import ToolCard from '../components/ToolCard';
import { FAQ_ITEMS, POPULAR_TOOLS, TOOL_CATEGORIES } from '../data/toolsCatalog';

const HERO_LINE_1 = 'Every File Tool You Need.';
const HERO_LINE_2 = 'In One Place.';

function TypingCursor({ fading }) {
  return (
    <span
      aria-hidden="true"
      className={`inline-block w-[2.5px] sm:w-[3px] h-[0.86em] align-[-0.08em] ml-[2px] rounded-full bg-current transition-opacity duration-300 ${
        fading ? 'opacity-0' : 'hero-typing-cursor'
      }`}
    />
  );
}

export default function HomePage() {
  const [openFaqIndex, setOpenFaqIndex] = useState(null);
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

    const line1StepMs = 42;
    const pauseBetweenLinesMs = 480;
    const line2StepMs = 48;

    for (let i = 1; i <= HERO_LINE_1.length; i += 1) {
      schedule(() => setLine1Count(i), i * line1StepMs);
    }

    const line1EndMs = HERO_LINE_1.length * line1StepMs;
    const line2StartMs = line1EndMs + pauseBetweenLinesMs;

    schedule(() => {
      setShowLine2(true);
    }, line2StartMs);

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

  const toggleFaq = (idx) => {
    setOpenFaqIndex((prev) => (prev === idx ? null : idx));
  };

  return (
    <div className="flex flex-col w-full">
      {/* Subtle Gradient Ambience Layer */}
      <div className="relative w-full overflow-hidden isolate">
        <div className="absolute top-0 left-1/2 -translate-x-1/2 w-[1000px] h-[480px] bg-gradient-to-b from-primary-fixed/30 via-secondary-fixed/15 to-transparent blur-3xl pointer-events-none -z-10" />

        {/* Section 1: Hero Section */}
        <section className="max-w-7xl mx-auto px-6 lg:px-12 pt-12 pb-16 w-full flex flex-col items-center text-center">
          {/* Announcement Pill */}
          <Link
            to="/all-tools-directory"
            className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-surface-container-low shadow-sm mb-6 transition-transform hover:scale-[1.01] cursor-pointer flex-wrap justify-center"
          >
            <span className="flex h-2 w-2 relative">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-primary-container opacity-75" />
              <span className="relative inline-flex rounded-full h-2 w-2 bg-primary" />
            </span>
            <span className="font-label-md text-label-md text-on-surface-variant font-medium">
              Over 100+ precision file tools
            </span>
            <span className="w-1 h-1 rounded-full bg-outline-variant" />
            <span className="font-label-sm text-label-sm uppercase tracking-wider text-primary font-semibold">
              Free • Instant • Private
            </span>
          </Link>

          {/* Hero Heading */}
          <h1
            aria-label={`${HERO_LINE_1} ${HERO_LINE_2}`}
            className="relative font-headline-xl-mobile text-headline-xl-mobile sm:font-headline-xl sm:text-headline-xl max-w-4xl text-on-surface font-semibold tracking-tight leading-tight mb-5"
          >
            <span aria-hidden="true" className="invisible select-none block">
              {HERO_LINE_1} <br className="hidden sm:inline" />
              <span className="text-primary-container">{HERO_LINE_2}</span>
            </span>
            <span aria-hidden="true" className="absolute inset-0 block">
              {HERO_LINE_1.slice(0, line1Count)}
              {!showLine2 && !cursorRemoved && <TypingCursor fading={cursorFading} />}
              {showLine2 && (
                <>
                  {' '}
                  <br className="hidden sm:inline" />
                  <span className="text-primary-container">
                    {HERO_LINE_2.slice(0, line2Count)}
                    {!cursorRemoved && <TypingCursor fading={cursorFading} />}
                  </span>
                </>
              )}
            </span>
          </h1>
          <p className="font-body-lg text-body-lg text-on-surface-variant max-w-2xl mb-10">
            Convert, compress, edit and orchestrate your files effortlessly. High-performance utilities directly inside your browser without installing anything.
          </p>

          {/* Hero Interactive Upload Workspace */}
          <HeroUploadWorkspace />
        </section>
      </div>

      {/* Section 2: Stats & Trust Assurance Bar */}
      <section className="w-full bg-surface-container-low py-8">
        <div className="max-w-7xl mx-auto px-6 lg:px-12">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-6 items-center">
            <div className="flex flex-col gap-1 p-3 rounded-xl bg-surface-container-lowest shadow-sm">
              <div className="flex items-center gap-2">
                <span className="material-symbols-outlined text-primary text-[20px]">dataset</span>
                <span className="font-headline-md text-headline-md font-bold text-on-surface tracking-tight tabular-nums">
                  42.8M+
                </span>
              </div>
              <span className="font-body-sm text-body-sm text-on-surface-variant">
                Files Processed Securely
              </span>
            </div>

            <div className="flex flex-col gap-1 p-3 rounded-xl bg-surface-container-lowest shadow-sm">
              <div className="flex items-center gap-2">
                <span className="material-symbols-outlined text-tertiary text-[20px]">
                  format_image_left
                </span>
                <span className="font-headline-md text-headline-md font-bold text-on-surface tracking-tight">
                  Zero-Log
                </span>
              </div>
              <span className="font-body-sm text-body-sm text-on-surface-variant">
                Ephemeral Client Architecture
              </span>
            </div>

            <div className="flex flex-col gap-1 p-3 rounded-xl bg-surface-container-lowest shadow-sm">
              <div className="flex items-center gap-2">
                <span className="material-symbols-outlined text-secondary text-[20px]">speed</span>
                <span className="font-headline-md text-headline-md font-bold text-on-surface tracking-tight tabular-nums">
                  &lt; 1.8s
                </span>
              </div>
              <span className="font-body-sm text-body-sm text-on-surface-variant">
                Average Operation Latency
              </span>
            </div>

            <div className="flex flex-col gap-1 p-3 rounded-xl bg-surface-container-lowest shadow-sm">
              <div className="flex items-center gap-2">
                <span className="material-symbols-outlined text-primary-container text-[20px]">
                  verified
                </span>
                <span className="font-headline-md text-headline-md font-bold text-on-surface tracking-tight">
                  ISO 27001
                </span>
              </div>
              <span className="font-body-sm text-body-sm text-on-surface-variant">
                Compliant Infrastructure
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* Section 3: Popular Tools Grid (12 High-Priority Tools) */}
      <section className="max-w-7xl mx-auto px-6 lg:px-12 py-20 w-full">
        <div className="flex flex-col md:flex-row md:items-end justify-between mb-10 gap-4">
          <div>
            <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-md bg-surface-container-high text-primary font-label-sm text-label-sm uppercase tracking-wider mb-2 font-semibold">
              High-Velocity Utilities
            </div>
            <h2 className="font-headline-lg-mobile text-headline-lg-mobile sm:font-headline-lg sm:text-headline-lg font-bold text-on-surface tracking-tight">
              Most Popular Precision Tools
            </h2>
            <p className="font-body-md text-body-md text-on-surface-variant mt-1">
              Hand-crafted algorithms designed for rapid one-click execution with maximum quality fidelity.
            </p>
          </div>
          <Link
            className="inline-flex items-center gap-1 text-primary hover:text-primary-container font-body-md text-body-md font-medium group transition-colors shrink-0"
            data-path="all-tools-directory"
            to="/all-tools-directory"
          >
            <span>Explore all 100+ tools</span>
            <span className="material-symbols-outlined text-[18px] group-hover:translate-x-1 transition-transform">
              arrow_forward
            </span>
          </Link>
        </div>

        {/* 4x3 Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
          {POPULAR_TOOLS.map((tool) => (
            <ToolCard key={tool.id} tool={tool} />
          ))}
        </div>
      </section>

      {/* Section 4: Tool Categories Directory */}
      <section className="w-full bg-surface-container-low py-20">
        <div className="max-w-7xl mx-auto px-6 lg:px-12">
          <div className="text-center max-w-2xl mx-auto mb-14">
            <span className="px-3 py-1 rounded-full bg-surface-container text-on-surface-variant font-label-sm text-label-sm uppercase tracking-wider font-semibold">
              Categorized Catalog
            </span>
            <h2 className="font-headline-lg-mobile text-headline-lg-mobile sm:font-headline-lg sm:text-headline-lg font-bold text-on-surface tracking-tight mt-3">
              Built For Every Single File Type
            </h2>
            <p className="font-body-md text-body-md text-on-surface-variant mt-2">
              Specialized engines structured into modular categories, each fine-tuned for high-fidelity conversion.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {TOOL_CATEGORIES.map((cat) => (
              <div
                key={cat.id}
                className="p-6 rounded-2xl bg-surface-container-lowest shadow-sm hover:shadow-md transition-shadow flex flex-col justify-between"
              >
                <div>
                  <div className="flex items-center justify-between mb-4">
                    <div
                      className={`w-12 h-12 rounded-xl flex items-center justify-center ${cat.iconBgClass} ${cat.iconTextClass}`}
                    >
                      <span className="material-symbols-outlined text-[28px]">{cat.icon}</span>
                    </div>
                    <span
                      className={`px-2.5 py-1 rounded-full bg-surface-container font-label-sm text-label-sm font-semibold ${cat.badgeTextClass}`}
                    >
                      {cat.countLabel}
                    </span>
                  </div>
                  <h3 className="font-headline-md text-headline-md font-bold text-on-surface">
                    {cat.title}
                  </h3>
                  <p className="font-body-sm text-body-sm text-on-surface-variant mt-1 mb-4">
                    {cat.description}
                  </p>
                  <div className="space-y-2 mb-6">
                    {cat.links.map((item) => (
                      <Link
                        key={item.label}
                        className={`flex items-center justify-between text-on-surface-variant font-body-sm text-body-sm py-1 transition-colors ${cat.hoverTextClass}`}
                        to={item.to}
                      >
                        <span>{item.label}</span>
                        <span className="material-symbols-outlined text-[16px]">chevron_right</span>
                      </Link>
                    ))}
                  </div>
                </div>
                <Link
                  className="w-full py-2.5 rounded-lg bg-surface-container hover:bg-surface-container-high text-on-surface text-center font-body-sm text-body-sm font-medium transition-colors block"
                  to={cat.ctaPath}
                >
                  {cat.ctaLabel}
                </Link>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Section 5: How It Works (Visual Timeline) */}
      <section id="how-it-works" className="max-w-7xl mx-auto px-6 lg:px-12 py-24 w-full">
        <div className="text-center max-w-2xl mx-auto mb-16">
          <span className="px-3 py-1 rounded-full bg-surface-container text-on-surface-variant font-label-sm text-label-sm uppercase tracking-wider font-semibold">
            Execution Pipeline
          </span>
          <h2 className="font-headline-lg-mobile text-headline-lg-mobile sm:font-headline-lg sm:text-headline-lg font-bold text-on-surface tracking-tight mt-3">
            Engineered for Instant Results
          </h2>
          <p className="font-body-md text-body-md text-on-surface-variant mt-2">
            Toolora operates on a distributed architecture delivering sub-second conversions while treating your privacy with computational rigor.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-8 relative">
          {/* Step 1 */}
          <div className="p-8 rounded-2xl bg-surface-container-lowest shadow-sm relative group hover:shadow-md transition-shadow">
            <div className="font-label-sm text-label-sm font-mono text-primary font-semibold mb-4 tracking-wider">
              STEP 01 // STAGING
            </div>
            <div className="w-12 h-12 rounded-xl bg-surface-container-low text-primary flex items-center justify-center mb-6">
              <span className="material-symbols-outlined text-[28px]">upload</span>
            </div>
            <h3 className="font-headline-md text-headline-md font-bold text-on-surface mb-2">
              Upload Your Files
            </h3>
            <p className="font-body-sm text-body-sm text-on-surface-variant leading-relaxed">
              Drop any file up to 2GB into the sandbox. Files undergo client-side hashing and cryptographic isolation before any computation commences.
            </p>
          </div>

          {/* Step 2 */}
          <div className="p-8 rounded-2xl bg-surface-container-lowest shadow-sm relative group hover:shadow-md transition-shadow">
            <div className="font-label-sm text-label-sm font-mono text-secondary font-semibold mb-4 tracking-wider">
              STEP 02 // EXECUTION
            </div>
            <div className="w-12 h-12 rounded-xl bg-surface-container-low text-secondary flex items-center justify-center mb-6">
              <span className="material-symbols-outlined text-[28px]">tune</span>
            </div>
            <h3 className="font-headline-md text-headline-md font-bold text-on-surface mb-2">
              Configure Operation
            </h3>
            <p className="font-body-sm text-body-sm text-on-surface-variant leading-relaxed">
              Fine-tune custom compression levels, pick output resolutions, rearrange visual page grids, or trigger automated OCR multi-language detection.
            </p>
          </div>

          {/* Step 3 */}
          <div className="p-8 rounded-2xl bg-surface-container-lowest shadow-sm relative group hover:shadow-md transition-shadow">
            <div className="font-label-sm text-label-sm font-mono text-tertiary font-semibold mb-4 tracking-wider">
              STEP 03 // DISPATCH
            </div>
            <div className="w-12 h-12 rounded-xl bg-surface-container-low text-tertiary flex items-center justify-center mb-6">
              <span className="material-symbols-outlined text-[28px]">download_done</span>
            </div>
            <h3 className="font-headline-md text-headline-md font-bold text-on-surface mb-2">
              Download Instantly
            </h3>
            <p className="font-body-sm text-body-sm text-on-surface-variant leading-relaxed">
              Save your crystal-clear converted asset directly to your device or push to cloud storage. The local cache is purged immediately after session close.
            </p>
          </div>
        </div>
      </section>

      {/* Section 6: Security & Privacy Bento Showcase */}
      <section className="w-full bg-surface-container-low py-20">
        <div className="max-w-7xl mx-auto px-6 lg:px-12">
          <div className="bg-surface-container-lowest rounded-3xl p-8 lg:p-12 shadow-lg">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
              <div className="lg:col-span-7 flex flex-col gap-6">
                <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-surface-container-low text-tertiary font-label-sm text-label-sm font-semibold max-w-fit">
                  <span className="w-2 h-2 rounded-full bg-tertiary" />
                  <span>Zero-Knowledge Promise</span>
                </div>
                <h2 className="font-headline-xl-mobile text-headline-xl-mobile sm:font-headline-xl sm:text-headline-xl font-bold text-on-surface tracking-tight">
                  Your Data Stays Yours. <br />
                  <span className="text-tertiary">No Exceptions. Ever.</span>
                </h2>
                <p className="font-body-lg text-body-lg text-on-surface-variant">
                  Unlike legacy file conversion websites, Toolora operates on zero-persistence nodes. When you process sensitive contracts, tax records, or medical charts, we prioritize privacy above all else.
                </p>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
                  <div className="flex items-start gap-3">
                    <span className="material-symbols-outlined text-tertiary text-[22px]">
                      delete_forever
                    </span>
                    <div>
                      <h4 className="font-body-md text-body-md font-semibold text-on-surface">
                        Auto-Purge in 60 Mins
                      </h4>
                      <p className="font-body-sm text-body-sm text-on-surface-variant mt-0.5">
                        Automated cron sweeps permanently shred files from transient caches.
                      </p>
                    </div>
                  </div>
                  <div className="flex items-start gap-3">
                    <span className="material-symbols-outlined text-tertiary text-[22px]">
                      visibility_off
                    </span>
                    <div>
                      <h4 className="font-body-md text-body-md font-semibold text-on-surface">
                        No AI Model Training
                      </h4>
                      <p className="font-body-sm text-body-sm text-on-surface-variant mt-0.5">
                        Your files are never ingested, scraped, or used to fine-tune algorithms.
                      </p>
                    </div>
                  </div>
                  <div className="flex items-start gap-3">
                    <span className="material-symbols-outlined text-tertiary text-[22px]">
                      branding_watermark
                    </span>
                    <div>
                      <h4 className="font-body-md text-body-md font-semibold text-on-surface">
                        No Watermarks
                      </h4>
                      <p className="font-body-sm text-body-sm text-on-surface-variant mt-0.5">
                        Clean, pristine documents without forced branding or promotional artifacts.
                      </p>
                    </div>
                  </div>
                  <div className="flex items-start gap-3">
                    <span className="material-symbols-outlined text-tertiary text-[22px]">
                      devices
                    </span>
                    <div>
                      <h4 className="font-body-md text-body-md font-semibold text-on-surface">
                        Local In-Browser Mode
                      </h4>
                      <p className="font-body-sm text-body-sm text-on-surface-variant mt-0.5">
                        Compatible tools run 100% inside your browser WebAssembly engine.
                      </p>
                    </div>
                  </div>
                </div>
              </div>

              {/* Security Graphic Badge Visual */}
              <div className="lg:col-span-5 flex justify-center">
                <div className="w-full max-w-sm rounded-2xl bg-surface-container-low p-6 flex flex-col gap-4 shadow-inner">
                  <div className="flex items-center justify-between">
                    <span className="font-label-sm text-label-sm font-mono text-on-surface-variant">
                      SANDBOX MONITOR
                    </span>
                    <span className="px-2 py-0.5 rounded bg-tertiary-fixed text-on-tertiary-fixed font-label-sm text-label-sm font-semibold">
                      SECURE
                    </span>
                  </div>

                  {/* Visual Node Status */}
                  <div className="space-y-3 font-body-sm text-body-sm">
                    <div className="flex items-center justify-between p-3 rounded-lg bg-surface-container-lowest shadow-sm">
                      <div className="flex items-center gap-2">
                        <span className="material-symbols-outlined text-tertiary text-[18px]">
                          verified
                        </span>
                        <span className="text-on-surface font-medium">Data Encryption</span>
                      </div>
                      <span className="font-mono text-tertiary font-semibold text-label-sm">
                        AES-256 GCM
                      </span>
                    </div>

                    <div className="flex items-center justify-between p-3 rounded-lg bg-surface-container-lowest shadow-sm">
                      <div className="flex items-center gap-2">
                        <span className="material-symbols-outlined text-tertiary text-[18px]">
                          gavel
                        </span>
                        <span className="text-on-surface font-medium">Compliance</span>
                      </div>
                      <span className="font-mono text-primary font-semibold text-label-sm">
                        GDPR / CCPA
                      </span>
                    </div>

                    <div className="flex items-center justify-between p-3 rounded-lg bg-surface-container-lowest shadow-sm">
                      <div className="flex items-center gap-2">
                        <span className="material-symbols-outlined text-tertiary text-[18px]">
                          dns
                        </span>
                        <span className="text-on-surface font-medium">Storage Model</span>
                      </div>
                      <span className="font-mono text-on-surface-variant font-semibold text-label-sm">
                        Ephemeral RAM
                      </span>
                    </div>
                  </div>

                  <div className="pt-2 text-center">
                    <Link
                      className="inline-flex items-center gap-1 font-body-sm text-body-sm text-primary hover:text-primary-container font-medium"
                      data-path="security-and-privacy"
                      to="/security-and-privacy"
                    >
                      <span>Read our Security &amp; Privacy Whitepaper</span>
                      <span className="material-symbols-outlined text-[16px]">arrow_forward</span>
                    </Link>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Section 7: Interactive FAQ Accordion */}
      <section className="max-w-4xl mx-auto px-6 lg:px-12 py-24 w-full">
        <div className="text-center mb-12">
          <span className="px-3 py-1 rounded-full bg-surface-container text-on-surface-variant font-label-sm text-label-sm uppercase tracking-wider font-semibold">
            Got Questions?
          </span>
          <h2 className="font-headline-lg-mobile text-headline-lg-mobile sm:font-headline-lg sm:text-headline-lg font-bold text-on-surface tracking-tight mt-3">
            Frequently Asked Questions
          </h2>
          <p className="font-body-md text-body-md text-on-surface-variant mt-2">
            Clear answers about our file handling, privacy policies, and computational tools.
          </p>
        </div>

        <div className="space-y-4" id="faq-container">
          {FAQ_ITEMS.map((item, idx) => {
            const isOpen = openFaqIndex === idx;
            return (
              <div
                key={item.question}
                className="rounded-xl bg-surface-container-lowest shadow-sm overflow-hidden transition-all"
              >
                <button
                  type="button"
                  onClick={() => toggleFaq(idx)}
                  aria-expanded={isOpen}
                  className="w-full p-5 text-left flex items-center justify-between gap-4 font-headline-md text-headline-md font-semibold text-on-surface hover:text-primary transition-colors focus:outline-none"
                >
                  <span>{item.question}</span>
                  <span
                    className={`material-symbols-outlined text-on-surface-variant transition-transform transform duration-200 shrink-0 ${
                      isOpen ? 'rotate-180' : ''
                    }`}
                  >
                    expand_more
                  </span>
                </button>
                {isOpen && (
                  <div className="px-5 pb-5 text-on-surface-variant font-body-md text-body-md leading-relaxed">
                    {item.answer}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
