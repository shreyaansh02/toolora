import React, { useState, useRef, useEffect } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import BrandLogo from './BrandLogo';
import { useWorkspace } from '../context/WorkspaceContext';

const NAV_ITEMS = [
  { label: 'PDF Tools', to: '/pdf-tools', pathKey: 'pdf-tools' },
  { label: 'Image Tools', to: '/image-tools', pathKey: 'image-tools' },
  { label: 'Document Tools', to: '/document-tools', pathKey: 'document-tools' },
  { label: 'All Tools Directory', to: '/all-tools-directory', pathKey: 'all-tools-directory' },
];

export default function Navbar() {
  const { setQuickSearchOpen, stagedFiles, localUser, signOutLocal } = useWorkspace();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const profileRef = useRef(null);
  const location = useLocation();
  const navigate = useNavigate();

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
    <header className="fixed top-0 w-full z-50 bg-surface/90 backdrop-blur-md shadow-[0_1px_8px_rgba(0,0,0,0.04)]">
      <div className="h-16 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-3">
        <div className="flex items-center gap-4 xl:gap-5 min-w-0 shrink">
          <Link
            className="flex items-center gap-2 sm:gap-2.5 transition-opacity hover:opacity-90 shrink-0"
            data-path="home"
            to="/"
          >
            <BrandLogo className="h-8 w-8" />
            <span className="font-headline-md text-headline-md tracking-tight font-bold text-on-surface">
              TOOLORA
            </span>
            <span className="hidden sm:inline-flex px-2 py-0.5 rounded-full bg-surface-container-high text-on-surface-variant font-label-sm text-label-sm uppercase tracking-wider">
              v2.4
            </span>
          </Link>

          <nav className="hidden xl:flex items-center gap-4 2xl:gap-6" aria-label="Main navigation">
            {NAV_ITEMS.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                data-path={item.pathKey}
                className={({ isActive }) =>
                  `font-body-md text-[13.5px] 2xl:text-body-md whitespace-nowrap transition-colors ${
                    isActive
                      ? 'text-primary font-medium'
                      : 'text-on-surface-variant hover:text-on-surface'
                  }`
                }
              >
                {item.label}
              </NavLink>
            ))}
          </nav>
        </div>

        <div className="flex items-center gap-2 2xl:gap-3 shrink-0">
          <button
            type="button"
            onClick={() => setQuickSearchOpen(true)}
            className="hidden sm:flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-surface-container-low text-on-surface-variant text-body-sm font-body-sm shadow-[0_1px_2px_0_rgba(15,23,42,0.05)] cursor-pointer hover:bg-surface-container transition-colors whitespace-nowrap"
            aria-label="Open Quick Search (Command K)"
          >
            <span className="material-symbols-outlined text-[18px]">search</span>
            <span className="hidden lg:inline font-body-sm text-body-sm text-on-surface-variant">
              Quick Search
            </span>
            <kbd className="px-1.5 py-0.5 rounded bg-surface-container-highest text-on-surface-variant font-label-sm text-label-sm uppercase">
              ⌘K
            </kbd>
          </button>

          <Link
            className="hidden lg:flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-surface-container hover:bg-surface-container-high text-on-surface font-body-md text-[13.5px] 2xl:text-body-md transition-colors whitespace-nowrap"
            data-path="upload-studio"
            to="/upload-studio"
          >
            <span className="material-symbols-outlined text-[18px]">upload_file</span>
            <span>Upload</span>
            {stagedFiles.length > 0 && (
              <span className="ml-0.5 px-1.5 py-0.5 rounded-full bg-primary-container text-on-primary font-label-sm text-[10px] leading-none tabular-nums">
                {stagedFiles.length}
              </span>
            )}
          </Link>

          {!localUser ? (
            <Link
              className="hidden sm:inline-flex px-2.5 py-1.5 rounded-lg text-on-surface-variant hover:text-on-surface font-body-md text-[13.5px] 2xl:text-body-md transition-colors whitespace-nowrap"
              data-path="login"
              to="/login"
            >
              Sign In
            </Link>
          ) : (
            <Link
              className="hidden sm:inline-flex px-2.5 py-1.5 rounded-lg text-primary font-medium hover:text-primary-container font-body-md text-[13.5px] 2xl:text-body-md transition-colors whitespace-nowrap"
              to="/login"
            >
              {localUser.name}
            </Link>
          )}

          {/* Profile button + dropdown */}
          <div className="relative" ref={profileRef}>
            <button
              type="button"
              onClick={() => setProfileMenuOpen((v) => !v)}
              className="w-8 h-8 rounded-full bg-primary flex items-center justify-center shadow-[0_1px_2px_0_rgba(15,23,42,0.05)] hover:bg-primary-container transition-colors"
              aria-label="Account menu"
              aria-expanded={profileMenuOpen}
            >
              <span className="material-symbols-outlined text-on-primary text-[18px]">person</span>
            </button>

            {profileMenuOpen && (
              <div className="absolute right-0 mt-2 w-60 rounded-xl bg-surface-container-lowest border border-outline-variant/40 shadow-[0_4px_6px_-1px_rgba(15,23,42,0.07),0_2px_4px_-2px_rgba(15,23,42,0.04)] p-2 z-50">
                <div className="px-3 py-2 border-b border-surface-container">
                  <p className="font-body-md font-semibold text-on-surface truncate">
                    {localUser ? localUser.name : 'Guest Sandbox Session'}
                  </p>
                  <p className="font-label-sm text-on-surface-variant truncate">
                    {localUser ? localUser.email : 'Local in-browser mode active'}
                  </p>
                </div>
                <div className="py-1 flex flex-col gap-0.5">
                  <button
                    type="button"
                    onClick={() => navigate('/upload-studio')}
                    className="w-full text-left px-3 py-2 rounded-lg text-body-sm text-on-surface hover:bg-surface-container-low flex items-center justify-between"
                  >
                    <span className="flex items-center gap-2">
                      <span className="material-symbols-outlined text-[16px] text-primary">folder_open</span>
                      Upload Studio
                    </span>
                    <span className="font-label-sm text-on-surface-variant tabular-nums">
                      {stagedFiles.length}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => navigate('/security-and-privacy')}
                    className="w-full text-left px-3 py-2 rounded-lg text-body-sm text-on-surface hover:bg-surface-container-low flex items-center gap-2"
                  >
                    <span className="material-symbols-outlined text-[16px] text-tertiary">verified_user</span>
                    Sandbox Security
                  </button>
                </div>
                <div className="pt-1 border-t border-surface-container">
                  {localUser ? (
                    <button
                      type="button"
                      onClick={() => {
                        signOutLocal();
                        setProfileMenuOpen(false);
                      }}
                      className="w-full text-left px-3 py-2 rounded-lg text-body-sm text-error hover:bg-error-container/40 flex items-center gap-2"
                    >
                      <span className="material-symbols-outlined text-[16px]">logout</span>
                      Sign Out
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => navigate('/login')}
                      className="w-full text-left px-3 py-2 rounded-lg text-body-sm text-primary font-medium hover:bg-surface-container-low flex items-center gap-2"
                    >
                      <span className="material-symbols-outlined text-[16px]">login</span>
                      Sign In / Workspace
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Mobile / Tablet Navigation Menu Toggle (hidden on xl desktop to keep Stitch desktop header exact) */}
          <button
            type="button"
            onClick={() => setMobileMenuOpen((v) => !v)}
            className="xl:hidden w-9 h-9 rounded-lg bg-surface-container-low hover:bg-surface-container text-on-surface flex items-center justify-center transition-colors"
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
        <div className="xl:hidden border-t border-outline-variant/40 bg-surface-container-lowest/98 backdrop-blur-md shadow-lg">
          <div className="max-w-7xl mx-auto px-6 py-4 flex flex-col gap-2">
            <button
              type="button"
              onClick={() => {
                setMobileMenuOpen(false);
                setQuickSearchOpen(true);
              }}
              className="sm:hidden w-full flex items-center justify-between px-3 py-2.5 rounded-lg bg-surface-container-low text-on-surface-variant text-body-sm"
            >
              <span className="flex items-center gap-2">
                <span className="material-symbols-outlined text-[18px]">search</span>
                Quick Search Tools…
              </span>
              <kbd className="px-1.5 py-0.5 rounded bg-surface-container-highest font-label-sm">⌘K</kbd>
            </button>

            <nav className="flex flex-col gap-1" aria-label="Mobile navigation">
              {NAV_ITEMS.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  className={({ isActive }) =>
                    `px-3 py-2.5 rounded-lg font-body-md text-body-md transition-colors ${
                      isActive
                        ? 'bg-surface-container text-primary font-medium'
                        : 'text-on-surface-variant hover:bg-surface-container-low hover:text-on-surface'
                    }`
                  }
                >
                  {item.label}
                </NavLink>
              ))}
              <Link
                to="/upload-studio"
                className="lg:hidden px-3 py-2.5 rounded-lg text-on-surface hover:bg-surface-container-low font-body-md flex items-center justify-between"
              >
                <span className="flex items-center gap-2">
                  <span className="material-symbols-outlined text-[18px] text-primary">upload_file</span>
                  Upload Studio
                </span>
                {stagedFiles.length > 0 && (
                  <span className="px-2 py-0.5 rounded-full bg-primary-container text-on-primary font-label-sm tabular-nums">
                    {stagedFiles.length}
                  </span>
                )}
              </Link>
              <Link
                to="/login"
                className="sm:hidden px-3 py-2.5 rounded-lg text-on-surface-variant hover:bg-surface-container-low font-body-md"
              >
                {localUser ? `Signed in: ${localUser.name}` : 'Sign In'}
              </Link>
            </nav>
          </div>
        </div>
      )}
    </header>
  );
}
