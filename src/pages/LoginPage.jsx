import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import BrandLogo from '../components/BrandLogo';
import { useWorkspace } from '../context/WorkspaceContext';

export default function LoginPage() {
  const { localUser, signInLocal, signOutLocal, stagedFiles, recentOperations } = useWorkspace();
  const [mode, setMode] = useState('signin');
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const navigate = useNavigate();

  const handleSubmit = (e) => {
    e.preventDefault();
    setError('');
    if (!email.trim() || !email.includes('@')) {
      setError('Enter a valid email address.');
      return;
    }
    if (password.length < 4) {
      setError('Enter a passphrase of at least 4 characters for the local session.');
      return;
    }
    signInLocal(email.trim(), name.trim() || email.trim().split('@')[0]);
    navigate('/upload-studio');
  };

  if (localUser) {
    return (
      <div className="max-w-xl mx-auto px-6 py-16 w-full">
        <div className="bg-surface-container-lowest rounded-2xl shadow-sm border border-outline-variant/30 p-8 space-y-6">
          <div className="flex items-center gap-4">
            <div className="w-12 h-12 rounded-full bg-primary text-on-primary flex items-center justify-center">
              <span className="material-symbols-outlined text-[24px]">person</span>
            </div>
            <div>
              <h1 className="font-headline-md font-bold text-on-surface">{localUser.name}</h1>
              <p className="font-body-sm text-on-surface-variant">{localUser.email}</p>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="p-4 rounded-xl bg-surface-container-low">
              <div className="font-label-sm text-on-surface-variant uppercase">Staged Files</div>
              <div className="font-headline-md font-bold text-on-surface tabular-nums mt-1">
                {stagedFiles.length}
              </div>
            </div>
            <div className="p-4 rounded-xl bg-surface-container-low">
              <div className="font-label-sm text-on-surface-variant uppercase">Session Ops</div>
              <div className="font-headline-md font-bold text-on-surface tabular-nums mt-1">
                {recentOperations.length}
              </div>
            </div>
          </div>

          <div className="p-3.5 rounded-xl bg-surface-container-low font-body-sm text-on-surface-variant">
            Active mode: <span className="font-medium text-on-surface">{localUser.plan}</span>. Session data stays strictly inside browser <code>sessionStorage</code>.
          </div>

          <div className="flex items-center justify-between gap-3">
            <Link
              to="/upload-studio"
              className="px-5 py-2.5 rounded-lg bg-primary-container hover:bg-primary text-on-primary font-body-md font-medium"
            >
              Open Upload Studio
            </Link>
            <button
              type="button"
              onClick={signOutLocal}
              className="px-4 py-2.5 rounded-lg bg-surface-container hover:bg-error-container hover:text-on-error-container text-on-surface font-body-sm font-medium transition-colors"
            >
              Sign Out
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-md mx-auto px-6 py-16 w-full">
      <div className="bg-surface-container-lowest rounded-2xl shadow-lg border border-outline-variant/30 p-7 space-y-6">
        <div className="text-center space-y-2">
          <div className="inline-flex items-center gap-2 justify-center">
            <BrandLogo className="h-8 w-8" />
            <span className="font-headline-md font-bold text-on-surface">TOOLORA</span>
          </div>
          <h1 className="font-headline-lg font-bold text-on-surface">
            {mode === 'signin' ? 'Sign In to Workspace' : 'Create Local Workspace'}
          </h1>
          <p className="font-body-sm text-on-surface-variant">
            No account is required to use free local utilities. Sign in to keep a named local session.
          </p>
        </div>

        {/* Mode Tabs */}
        <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-surface-container-low">
          <button
            type="button"
            onClick={() => setMode('signin')}
            className={`py-2 rounded-lg font-body-sm font-medium transition-colors ${
              mode === 'signin'
                ? 'bg-surface-container-lowest text-primary shadow-sm'
                : 'text-on-surface-variant hover:text-on-surface'
            }`}
          >
            Sign In
          </button>
          <button
            type="button"
            onClick={() => setMode('register')}
            className={`py-2 rounded-lg font-body-sm font-medium transition-colors ${
              mode === 'register'
                ? 'bg-surface-container-lowest text-primary shadow-sm'
                : 'text-on-surface-variant hover:text-on-surface'
            }`}
          >
            Create Account
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {mode === 'register' && (
            <label className="block font-body-sm font-medium text-on-surface">
              Display Name
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Alex Morgan"
                className="mt-1.5 w-full px-3 py-2 precision-input font-body-md"
              />
            </label>
          )}
          <label className="block font-body-sm font-medium text-on-surface">
            Email Address
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="name@company.com"
              className="mt-1.5 w-full px-3 py-2 precision-input font-body-md"
              required
            />
          </label>
          <label className="block font-body-sm font-medium text-on-surface">
            Password
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              className="mt-1.5 w-full px-3 py-2 precision-input font-body-md"
              required
            />
          </label>

          {error && (
            <div className="p-3 rounded-lg bg-error-container text-on-error-container font-body-sm">
              {error}
            </div>
          )}

          <button
            type="submit"
            className="w-full py-2.5 rounded-lg bg-primary-container hover:bg-primary text-on-primary font-body-md font-medium shadow-[inset_0_1px_0_rgba(255,255,255,0.15)] transition-all"
          >
            {mode === 'signin' ? 'Continue Locally' : 'Start Local Session'}
          </button>
        </form>

        <div className="p-3 rounded-xl bg-surface-container-low font-body-sm text-on-surface-variant flex items-start gap-2">
          <span className="material-symbols-outlined text-tertiary text-[18px] mt-0.5 shrink-0">
            info
          </span>
          <span>
            Standalone frontend mode: credentials are never transmitted to an external auth server and are stored only in browser session memory.
          </span>
        </div>
      </div>
    </div>
  );
}
