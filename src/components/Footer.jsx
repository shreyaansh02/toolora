import React, { useState, useRef, useEffect } from 'react';
import { Link } from 'react-router-dom';
import BrandLogo from './BrandLogo';
import { useWorkspace } from '../context/WorkspaceContext';

const LANGUAGES = ['English (US)', 'English (UK)', 'Deutsch', 'Français', 'Español', '日本語'];

export default function Footer() {
  const { language, setLanguage, showToast } = useWorkspace();
  const [langOpen, setLangOpen] = useState(false);
  const langRef = useRef(null);

  useEffect(() => {
    const onOutside = (e) => {
      if (langRef.current && !langRef.current.contains(e.target)) {
        setLangOpen(false);
      }
    };
    document.addEventListener('mousedown', onOutside);
    return () => document.removeEventListener('mousedown', onOutside);
  }, []);

  return (
    <footer className="max-w-[1280px] w-full mx-auto px-4 sm:px-8 py-8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 border-t border-ink/20">
      <div className="flex flex-wrap items-center gap-4">
        <Link to="/" className="inline-flex items-center gap-2 font-mono text-xs font-bold text-ink hover:text-signal">
          <BrandLogo className="w-5 h-5" />
          <span>TOOLORA</span>
        </Link>
        <span className="font-sans text-xs text-ink-muted">
          Everything You Need. Made Simple.
        </span>
        <span className="font-mono text-[11px] text-sage bg-sage-tint px-2 py-0.5 border border-sage/30">
          PRIVATE · NO WATERMARKS · FREE
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-6">
        <Link to="/pdf-tools" className="font-mono text-xs text-ink-muted hover:text-signal">
          PDF TOOLS
        </Link>
        <Link to="/image-tools" className="font-mono text-xs text-ink-muted hover:text-signal">
          IMAGES
        </Link>
        <Link
          to="/all-tools-directory"
          className="font-mono text-xs text-ink-muted hover:text-signal"
        >
          ALL TOOLS
        </Link>
        <Link
          to="/security-and-privacy"
          className="font-mono text-xs text-ink-muted hover:text-signal"
        >
          PRIVACY
        </Link>

        <div className="relative" ref={langRef}>
          <button
            type="button"
            onClick={() => setLangOpen((v) => !v)}
            className="flex items-center gap-1.5 font-mono text-xs text-ink-muted hover:text-signal cursor-pointer transition-colors"
            aria-expanded={langOpen}
          >
            <span className="material-symbols-outlined text-[15px]">language</span>
            <span>{language}</span>
          </button>
          {langOpen && (
            <div className="absolute right-0 bottom-8 w-40 bg-paper border-2 border-ink shadow-[4px_4px_0px_#141413] p-1 z-40">
              {LANGUAGES.map((lang) => (
                <button
                  key={lang}
                  type="button"
                  onClick={() => {
                    setLanguage(lang);
                    setLangOpen(false);
                    showToast(
                      lang === 'English (US)'
                        ? 'Locale set to English (US).'
                        : `Locale preference set to ${lang} (UI copy currently displays in English).`,
                      'info'
                    );
                  }}
                  className={`w-full text-left px-3 py-1.5 font-sans text-xs transition-colors cursor-pointer ${
                    language === lang
                      ? 'bg-desk text-signal font-semibold'
                      : 'text-ink-muted hover:bg-desk hover:text-ink'
                  }`}
                >
                  {lang}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </footer>
  );
}
