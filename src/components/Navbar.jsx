import React, { useState, useRef, useEffect } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import BrandLogo from './BrandLogo';
import { useWorkspace } from '../context/WorkspaceContext';
import { ALL_TOOLS, getToolById } from '../data/toolsCatalog';

const NAV_ITEMS = [
  { label: 'PDF Tools', to: '/pdf-tools', pathKey: 'pdf-tools' },
  { label: 'Image Tools', to: '/image-tools', pathKey: 'image-tools' },
  { label: 'Document Tools', to: '/document-tools', pathKey: 'document-tools' },
  { label: 'All Tools', to: '/all-tools-directory', pathKey: 'all-tools-directory' },
  { label: 'Privacy', to: '/security-and-privacy', pathKey: 'security-and-privacy' },
];

export default function Navbar() {
  const { setQuickSearchOpen, stagedFiles, localUser, signOutLocal } = useWorkspace();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const profileRef = useRef(null);
  const location = useLocation();
  const navigate = useNavigate();

  const toolMatch = location.pathname.match(/^\/tool\/([^/]+)/);
  const activeTool = toolMatch ? getToolById(toolMatch[1]) : null;

  useEffect(() => {
    setMobileMenuOpen(false);
    setProfileMenuOpen(false);
  }, [location.pathname, location.search]);

  useEffect(() => {
    const handleClickOutside = (e) => {
      if (profileRef.current && !profileRef.current.contains(e.target)) {
        setProfileMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  return (
    <header className="border-b-2 border-ink bg-paper sticky top-0 z-30">
      <div className="max-w-[1280px] mx-auto px-4 sm:px-8 h-16 flex items-center justify-between gap-4 sm:gap-6">
        {/* Left Masthead */}
        <div className="flex items-center gap-3 sm:gap-4 min-w-0">
          {activeTool ? (
            <>
              <Link
                to="/all-tools-directory"
                className="inline-flex items-center gap-1.5 font-mono text-xs text-ink-muted hover:text-signal transition-colors shrink-0"
              >
                <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                  arrow_back
                </span>
                <span>ALL TOOLS</span>
              </Link>
              <span className="h-4 w-px bg-rule" aria-hidden="true" />
              <Link to="/" className="flex items-center gap-2.5 shrink-0">
                <BrandLogo className="w-7 h-7" />
                <span className="h-5 w-px bg-ink" aria-hidden="true" />
                <span className="font-sans font-bold text-lg tracking-tight text-ink">
                  Toolora
                </span>
              </Link>
              <span className="hidden sm:inline-block font-mono text-xs px-2 py-0.5 border border-ink bg-desk text-ink uppercase truncate max-w-[200px]">
                {activeTool.name}
              </span>
            </>
          ) : (
            <>
              <Link
                to="/"
                data-path="home"
                className="flex items-center gap-2.5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-signal shrink-0"
              >
                <BrandLogo className="w-7 h-7" />
                <span className="h-5 w-px bg-ink" aria-hidden="true" />
                <span className="font-sans font-bold text-xl tracking-tight text-ink">
                  Toolora
                </span>
              </Link>
              <span className="hidden sm:inline-block font-mono text-xs px-2.5 py-0.5 border border-ink bg-paper text-ink">
                {ALL_TOOLS.length} TOOLS · NO SIGN-UP
              </span>
            </>
          )}
        </div>

        {/* Center Navigation */}
        {!activeTool && (
          <nav aria-label="Primary" className="hidden lg:flex items-center gap-6">
            {NAV_ITEMS.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                data-path={item.pathKey}
                className={({ isActive }) =>
                  `font-sans text-sm font-semibold whitespace-nowrap transition-colors ${
                    isActive ? 'text-signal' : 'text-ink-muted hover:text-signal'
                  }`
                }
              >
                {item.label}
              </NavLink>
            ))}
          </nav>
        )}

        {/* Right Actions */}
        <div className="flex items-center gap-2.5 shrink-0">
          {activeTool && (
            <span className="hidden md:inline-flex items-center gap-1.5 font-mono text-xs text-sage bg-sage-tint px-2.5 py-1 border border-sage/30">
              <span className="w-1.5 h-1.5 rounded-full bg-sage" aria-hidden="true" />
              AUTO-DELETED IN 60 MIN
            </span>
          )}

          <button
            type="button"
            onClick={() => setQuickSearchOpen(true)}
            className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 bg-desk hover:bg-desk-dim border border-ink font-mono text-xs text-ink transition-colors cursor-pointer"
            aria-label="Open Quick Search (Command K)"
          >
            <span className="material-symbols-outlined text-[16px]">search</span>
            <span className="hidden xl:inline">SEARCH</span>
            <kbd className="px-1 py-0.5 bg-paper border border-rule text-[10px]">⌘K</kbd>
          </button>

          {!activeTool && (
            <Link
              to="/upload-studio"
              data-path="upload-studio"
              className="hidden sm:inline-flex items-center justify-center gap-2 px-4 py-2 bg-signal hover:bg-signal-hover text-on-signal border border-ink shadow-[3px_3px_0px_#141413] text-sm font-semibold transition-colors"
            >
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                upload_file
              </span>
              <span>Choose a file</span>
              {stagedFiles.length > 0 && (
                <span className="px-1.5 py-0.5 bg-ink text-on-signal font-mono text-[10px] leading-none tabular-nums">
                  {stagedFiles.length}
                </span>
              )}
            </Link>
          )}

          {/* Profile / Workspace Dropdown */}
          <div className="relative" ref={profileRef}>
            <button
              type="button"
              onClick={() => setProfileMenuOpen((v) => !v)}
              className="w-9 h-9 bg-desk hover:bg-desk-dim border border-ink flex items-center justify-center transition-colors cursor-pointer"
              aria-label="Workspace menu"
              aria-expanded={profileMenuOpen}
            >
              <span className="material-symbols-outlined text-ink text-[18px]">person</span>
            </button>

            {profileMenuOpen && (
              <div className="absolute right-0 mt-2 w-60 bg-paper border-2 border-ink shadow-[4px_4px_0px_#141413] p-2 z-50">
                <div className="px-3 py-2 border-b border-rule">
                  <p className="font-sans text-sm font-semibold text-ink truncate">
                    {localUser ? localUser.name : 'Guest Session'}
                  </p>
                  <p className="font-mono text-[11px] text-ink-muted truncate">
                    {localUser ? localUser.email : 'Private workspace active'}
                  </p>
                </div>
                <div className="py-1 flex flex-col gap-0.5">
                  <button
                    type="button"
                    onClick={() => navigate('/upload-studio')}
                    className="w-full text-left px-3 py-2 text-xs font-sans font-medium text-ink hover:bg-desk flex items-center justify-between cursor-pointer"
                  >
                    <span className="flex items-center gap-2">
                      <span className="material-symbols-outlined text-[16px] text-signal">
                        folder_open
                      </span>
                      Upload Studio
                    </span>
                    <span className="font-mono text-ink-muted tabular-nums">
                      {stagedFiles.length}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => navigate('/security-and-privacy')}
                    className="w-full text-left px-3 py-2 text-xs font-sans font-medium text-ink hover:bg-desk flex items-center gap-2 cursor-pointer"
                  >
                    <span className="material-symbols-outlined text-[16px] text-sage">
                      verified_user
                    </span>
                    Sandbox Security
                  </button>
                </div>
                <div className="pt-1 border-t border-rule">
                  {localUser ? (
                    <button
                      type="button"
                      onClick={() => {
                        signOutLocal();
                        setProfileMenuOpen(false);
                      }}
                      className="w-full text-left px-3 py-2 text-xs font-sans font-medium text-signal hover:bg-desk flex items-center gap-2 cursor-pointer"
                    >
                      <span className="material-symbols-outlined text-[16px]">logout</span>
                      Sign Out
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => navigate('/login')}
                      className="w-full text-left px-3 py-2 text-xs font-sans font-semibold text-signal hover:bg-desk flex items-center gap-2 cursor-pointer"
                    >
                      <span className="material-symbols-outlined text-[16px]">login</span>
                      Sign In / Workspace
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Mobile Menu Toggle */}
          <button
            type="button"
            onClick={() => setMobileMenuOpen((v) => !v)}
            className="lg:hidden w-9 h-9 bg-desk hover:bg-desk-dim border border-ink text-ink flex items-center justify-center transition-colors cursor-pointer"
            aria-label="Toggle navigation menu"
            aria-expanded={mobileMenuOpen}
          >
            <span className="material-symbols-outlined text-[20px]">
              {mobileMenuOpen ? 'close' : 'menu'}
            </span>
          </button>
        </div>
      </div>

      {/* Responsive Mobile & Tablet Drawer */}
      {mobileMenuOpen && (
        <div className="lg:hidden border-t-2 border-ink bg-paper">
          <div className="max-w-[1280px] mx-auto px-4 sm:px-8 py-4 flex flex-col gap-2">
            <button
              type="button"
              onClick={() => {
                setMobileMenuOpen(false);
                setQuickSearchOpen(true);
              }}
              className="sm:hidden w-full flex items-center justify-between px-3 py-2.5 bg-desk border border-ink font-mono text-xs text-ink"
            >
              <span className="flex items-center gap-2">
                <span className="material-symbols-outlined text-[18px]">search</span>
                SEARCH TOOLS…
              </span>
              <kbd className="px-1.5 py-0.5 bg-paper border border-rule">⌘K</kbd>
            </button>

            <nav className="flex flex-col gap-1" aria-label="Mobile navigation">
              {NAV_ITEMS.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  className={({ isActive }) =>
                    `px-3 py-2.5 font-sans text-sm font-semibold border transition-colors ${
                      isActive
                        ? 'bg-desk border-ink text-signal'
                        : 'border-transparent text-ink-muted hover:bg-desk hover:text-ink'
                    }`
                  }
                >
                  {item.label}
                </NavLink>
              ))}
              <Link
                to="/upload-studio"
                className="sm:hidden mt-1 px-4 py-2.5 bg-signal text-on-signal border border-ink font-sans text-sm font-semibold flex items-center justify-between"
              >
                <span className="flex items-center gap-2">
                  <span className="material-symbols-outlined text-[18px]">upload_file</span>
                  Choose a file
                </span>
                {stagedFiles.length > 0 && (
                  <span className="px-2 py-0.5 bg-ink text-on-signal font-mono text-xs tabular-nums">
                    {stagedFiles.length}
                  </span>
                )}
              </Link>
            </nav>
          </div>
        </div>
      )}
    </header>
  );
}
