import React, { useEffect, useState } from 'react';
import { Cloud, CloudOff, RefreshCw, LogOut, X } from 'lucide-react';
import type { ArcadeUser, AuthProviders, SyncStatus } from '../state/cloudSync';

interface AccountSyncModalProps {
  open: boolean;
  user: ArcadeUser | null;
  status: SyncStatus;
  lastSyncedAt: string | null;
  syncedRevision: number | null;
  apiUrl: string;
  providers: AuthProviders;
  lastError: string | null;
  isNative: boolean;
  onClose: () => void;
  onSignIn: (email: string, password: string) => Promise<void>;
  onSignUp: (name: string, email: string, password: string) => Promise<void>;
  onStartOAuth: (provider: 'github' | 'google') => void;
  onSignOut: () => Promise<void>;
  onSyncNow: () => Promise<void>;
  onSaveApiUrl: (url: string) => void;
}

const STATUS_LABELS: Record<SyncStatus, string> = {
  signed_out: 'Local Only (Signed Out)',
  unconfigured: 'Local Only (No Server URL)',
  syncing: 'Syncing with Cloud…',
  synced: 'Synced to Cloud',
  offline: 'Offline — Saved Locally',
  conflict: 'Sync Conflict Needs Choice',
};

export const AccountSyncModal: React.FC<AccountSyncModalProps> = ({
  open,
  user,
  status,
  lastSyncedAt,
  syncedRevision,
  apiUrl,
  providers,
  lastError,
  isNative,
  onClose,
  onSignIn,
  onSignUp,
  onStartOAuth,
  onSignOut,
  onSyncNow,
  onSaveApiUrl,
}) => {
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [serverDraft, setServerDraft] = useState(apiUrl);

  useEffect(() => {
    if (open) {
      setServerDraft(apiUrl);
      setError(null);
    }
  }, [open, apiUrl]);

  useEffect(() => {
    if (!open || typeof window === 'undefined') return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, onClose]);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      if (mode === 'signup') {
        await onSignUp(name, email, password);
      } else {
        await onSignIn(email, password);
      }
      setPassword('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const formattedSyncTime = lastSyncedAt ? new Date(lastSyncedAt).toLocaleString() : 'Not synced yet';

  return (
    <div className="bnd-modal-backdrop" onClick={onClose}>
      <div
        className="bnd-modal bnd-modal--sm bnd-account-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="bnd-account-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="bnd-account-modal__head">
          <h2 id="bnd-account-title">Arcade Cloud Sync</h2>
          <button
            type="button"
            className="bnd-icon-btn"
            onClick={onClose}
            aria-label="Close Cloud Sync Dialog"
          >
            <X size={16} />
          </button>
        </div>

        <div className={`bnd-sync-banner is-${status}`}>
          {status === 'offline' || status === 'unconfigured' || status === 'signed_out' ? (
            <CloudOff size={16} />
          ) : (
            <Cloud size={16} />
          )}
          <div>
            <strong>{STATUS_LABELS[status]}</strong>
            {lastError && <small>{lastError}</small>}
          </div>
        </div>

        {user ? (
          <div className="bnd-account-profile">
            <div className="bnd-account-card">
              <strong>{user.name}</strong>
              <span>{user.email}</span>
              <small className="bnd-tabular">
                Revision: {syncedRevision ?? 'Pending'} • Last Sync: {formattedSyncTime}
              </small>
            </div>

            <div className="bnd-account-actions">
              <button
                type="button"
                className="bnd-btn bnd-btn--gold"
                disabled={status === 'syncing' || !apiUrl}
                onClick={() => void onSyncNow()}
              >
                <RefreshCw size={14} /> Sync Now
              </button>
              <button
                type="button"
                className="bnd-btn bnd-btn--ghost"
                onClick={() => void onSignOut()}
              >
                <LogOut size={14} /> Sign Out
              </button>
            </div>
          </div>
        ) : (
          <div className="bnd-auth-box">
            <div className="bnd-auth-tabs" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'signin'}
                className={`bnd-auth-tab ${mode === 'signin' ? 'is-active' : ''}`}
                onClick={() => {
                  setMode('signin');
                  setError(null);
                }}
              >
                Sign In
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'signup'}
                className={`bnd-auth-tab ${mode === 'signup' ? 'is-active' : ''}`}
                onClick={() => {
                  setMode('signup');
                  setError(null);
                }}
              >
                Create Account
              </button>
            </div>

            <form className="bnd-auth-form" onSubmit={(e) => void handleSubmit(e)}>
              {mode === 'signup' && (
                <label className="bnd-auth-field">
                  <span>Display Name</span>
                  <input
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Seth"
                    autoComplete="name"
                  />
                </label>
              )}

              <label className="bnd-auth-field">
                <span>Email</span>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  autoComplete="email"
                />
              </label>

              <label className="bnd-auth-field">
                <span>Password</span>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Minimum 8 characters"
                  autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                />
              </label>

              {error && <p className="bnd-auth-error">{error}</p>}

              <button
                type="submit"
                className="bnd-btn bnd-btn--gold bnd-btn--full"
                disabled={submitting || !apiUrl}
              >
                {submitting
                  ? 'Connecting…'
                  : mode === 'signup'
                  ? 'Create Account & Sync'
                  : 'Sign In & Sync'}
              </button>
            </form>

            {!isNative && (providers.google || providers.github) && (
              <div className="bnd-auth-oauth">
                {providers.google && (
                  <button
                    type="button"
                    className="bnd-btn bnd-btn--ghost"
                    onClick={() => onStartOAuth('google')}
                  >
                    Continue with Google
                  </button>
                )}
                {providers.github && (
                  <button
                    type="button"
                    className="bnd-btn bnd-btn--ghost"
                    onClick={() => onStartOAuth('github')}
                  >
                    Continue with GitHub
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        <details className="bnd-server-config" open={!apiUrl}>
          <summary>Cloud Server URL {apiUrl ? `(${apiUrl})` : '(Not Set)'}</summary>
          <div className="bnd-server-config__row">
            <input
              type="url"
              value={serverDraft}
              onChange={(e) => setServerDraft(e.target.value)}
              placeholder="https://your-mini-game-api.vercel.app"
              aria-label="Cloud Server URL"
            />
            <button
              type="button"
              className="bnd-btn bnd-btn--sm bnd-btn--ghost"
              onClick={() => onSaveApiUrl(serverDraft)}
            >
              Save
            </button>
          </div>
        </details>
      </div>
    </div>
  );
};
