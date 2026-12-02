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
    <footer className="w-full bg-surface-container-lowest shadow-[0_-1px_8px_rgba(0,0,0,0.02)] mt-auto">
      <div className="max-w-7xl mx-auto px-6 lg:px-12 py-16">
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-8 mb-12">
          <div className="col-span-2 md:col-span-3 lg:col-span-2">
            <Link to="/" className="flex items-center gap-2 mb-3 w-fit">
              <BrandLogo className="h-7 w-7" />
              <span className="font-headline-md text-headline-md tracking-tight font-bold text-on-surface">
                TOOLORA
              </span>
            </Link>
            <p className="font-body-md text-body-md text-on-surface-variant mb-4 max-w-sm">
              Everything You Need. Made Simple. High-performance suite of client-side and cloud utilities for modern workflows.
            </p>
            <Link
              to="/security-and-privacy"
              className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-surface-container-low text-tertiary font-label-sm text-label-sm hover:bg-surface-container transition-colors"
            >
              <span className="w-2 h-2 rounded-full bg-tertiary animate-pulse" />
              <span>All Systems Operational • 256-bit Encrypted</span>
            </Link>
          </div>

          <div>
            <h4 className="font-body-md text-body-md font-semibold text-on-surface mb-3">
              PDF Utilities
            </h4>
            <ul className="space-y-2 font-body-sm text-body-sm text-on-surface-variant">
              <li>
                <Link className="hover:text-on-surface transition-colors" to="/tool/compress-pdf">
                  Compress PDF
                </Link>
              </li>
              <li>
                <Link className="hover:text-on-surface transition-colors" to="/tool/merge-pdf">
                  Merge Documents
                </Link>
              </li>
              <li>
                <Link className="hover:text-on-surface transition-colors" to="/tool/reorder-pdf-pages">
                  Split &amp; Reorder
                </Link>
              </li>
              <li>
                <Link className="hover:text-on-surface transition-colors" to="/tool/ocr-scanner">
                  OCR Scanner
                </Link>
              </li>
            </ul>
          </div>

          <div>
            <h4 className="font-body-md text-body-md font-semibold text-on-surface mb-3">
              Image Tools
            </h4>
            <ul className="space-y-2 font-body-sm text-body-sm text-on-surface-variant">
              <li>
                <Link className="hover:text-on-surface transition-colors" to="/tool/webp-converter">
                  WebP Converter
                </Link>
              </li>
              <li>
                <Link className="hover:text-on-surface transition-colors" to="/tool/image-resizer">
                  Batch Resizer
                </Link>
              </li>
              <li>
                <Link className="hover:text-on-surface transition-colors" to="/tool/image-compressor">
                  Image Compressor
                </Link>
              </li>
              <li>
                <Link className="hover:text-on-surface transition-colors" to="/tool/exif-stripper">
                  EXIF Stripper
                </Link>
              </li>
            </ul>
          </div>

          <div>
            <h4 className="font-body-md text-body-md font-semibold text-on-surface mb-3">
              Security &amp; Legal
            </h4>
            <ul className="space-y-2 font-body-sm text-body-sm text-on-surface-variant">
              <li>
                <Link className="hover:text-on-surface transition-colors" to="/security-and-privacy">
                  Zero-Log Sandbox
                </Link>
              </li>
              <li>
                <Link className="hover:text-on-surface transition-colors" to="/security-and-privacy#privacy">
                  Privacy Policy
                </Link>
              </li>
              <li>
                <Link className="hover:text-on-surface transition-colors" to="/security-and-privacy#terms">
                  Terms of Service
                </Link>
              </li>
              <li>
                <Link className="hover:text-on-surface transition-colors" to="/security-and-privacy#compliance">
                  Compliance Audit
                </Link>
              </li>
            </ul>
          </div>

          <div>
            <h4 className="font-body-md text-body-md font-semibold text-on-surface mb-3">
              Company
            </h4>
            <ul className="space-y-2 font-body-sm text-body-sm text-on-surface-variant">
              <li>
                <Link className="hover:text-on-surface transition-colors" to="/all-tools-directory">
                  Product Directory
                </Link>
              </li>
              <li>
                <Link className="hover:text-on-surface transition-colors" to="/upload-studio">
                  Upload Studio
                </Link>
              </li>
              <li>
                <Link className="hover:text-on-surface transition-colors" to="/#how-it-works">
                  Changelog
                </Link>
              </li>
              <li>
                <Link className="hover:text-on-surface transition-colors" to="/security-and-privacy">
                  Sandbox Architecture
                </Link>
              </li>
            </ul>
          </div>
        </div>

        <div className="pt-8 flex flex-col sm:flex-row items-center justify-between gap-4 font-body-sm text-body-sm text-on-surface-variant">
          <div>© 2025 Toolora Technologies Inc. All rights reserved.</div>
          <div className="flex items-center gap-6">
            <div className="relative" ref={langRef}>
              <button
                type="button"
                onClick={() => setLangOpen((v) => !v)}
                className="flex items-center gap-1.5 cursor-pointer hover:text-on-surface transition-colors"
                aria-expanded={langOpen}
              >
                <span className="material-symbols-outlined text-[16px]">language</span>
                <span>{language}</span>
              </button>
              {langOpen && (
                <div className="absolute right-0 bottom-8 w-40 rounded-xl bg-surface-container-lowest border border-outline-variant/40 shadow-[0_4px_6px_-1px_rgba(15,23,42,0.07)] p-1 z-40">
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
                      className={`w-full text-left px-3 py-1.5 rounded-lg text-body-sm transition-colors ${
                        language === lang
                          ? 'bg-surface-container text-primary font-medium'
                          : 'text-on-surface-variant hover:bg-surface-container-low hover:text-on-surface'
                      }`}
                    >
                      {lang}
                    </button>
                  ))}
                </div>
              )}
            </div>
            <span>Local Storage Encrypted</span>
          </div>
        </div>
      </div>
    </footer>
  );
}
