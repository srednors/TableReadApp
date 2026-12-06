import React, { useState, useEffect } from 'react';
import { X, Search, FileText, ExternalLink, Loader2, KeyRound, RotateCcw } from 'lucide-react';
import { DriveFileItem } from '../types/screenplay';
import { bridge } from '../services/electronBridge';

const api = (typeof window !== 'undefined' && (window as any).electronAPI) ? (window as any).electronAPI : bridge;

interface DrivePickerModalProps {
  isOpen: boolean;
  onClose: () => void;
  onLoadDocId: (docId: string, title: string | undefined, ignoreFormatting: boolean) => Promise<void>;
  isAuthenticated: boolean;
  onLogin: () => Promise<void>;
  onResetAuth?: () => Promise<void>;
  recentDocs: Array<{ id: string; title: string; lastOpened: string }>;
}

export const DrivePickerModal: React.FC<DrivePickerModalProps> = ({
  isOpen,
  onClose,
  onLoadDocId,
  isAuthenticated,
  onLogin,
  onResetAuth,
  recentDocs
}) => {
  const [docUrlInput, setDocUrlInput] = useState('');
  const [ignoreFormatting, setIgnoreFormatting] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [driveFiles, setDriveFiles] = useState<DriveFileItem[]>([]);
  const [isLoadingFiles, setIsLoadingFiles] = useState(false);
  const [isLoadingDoc, setIsLoadingDoc] = useState(false);
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [authExpired, setAuthExpired] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      if (isAuthenticated) {
        loadDriveFiles();
      } else {
        setDriveFiles([]);
      }
    }
  }, [isOpen, isAuthenticated]);

  const loadDriveFiles = async (query?: string) => {
    setIsLoadingFiles(true);
    setError(null);
    try {
      const files = await api.listDriveDocs(query);
      setDriveFiles(files);
      setAuthExpired(false);
    } catch (err: any) {
      const msg = err.message || '';
      if (
        msg.includes('AUTH_EXPIRED') ||
        msg.includes('invalid_grant') ||
        msg.includes('NOT_AUTHENTICATED') ||
        msg.includes('no access, refresh token')
      ) {
        setAuthExpired(true);
        setError('Google Drive session has expired or was revoked. Please sign in to reconnect.');
      } else {
        setError(msg || 'Failed to list Google Drive files.');
      }
    } finally {
      setIsLoadingFiles(false);
    }
  };

  const handleConnectGoogle = async () => {
    setIsLoggingIn(true);
    setError(null);
    try {
      await onLogin();
      setAuthExpired(false);
      // Automatically refresh Drive documents once login finishes
      await loadDriveFiles();
    } catch (err: any) {
      setError(err.message || 'Authentication failed');
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleResetGoogleAuth = async () => {
    if (onResetAuth) {
      await onResetAuth();
    } else {
      await api.resetAuth();
    }
    setAuthExpired(false);
    setDriveFiles([]);
    setError(null);
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (isAuthenticated && !authExpired) {
      loadDriveFiles(searchQuery);
    }
  };

  const handleOpenDoc = async (id: string, title?: string) => {
    if (isLoadingDoc) return;
    setIsLoadingDoc(true);
    setError(null);
    try {
      await onLoadDocId(id, title, ignoreFormatting);
      onClose();
    } catch (err: any) {
      const msg = err.message || '';
      if (
        msg.includes('AUTH_EXPIRED') ||
        msg.includes('invalid_grant') ||
        msg.includes('NOT_AUTHENTICATED')
      ) {
        setAuthExpired(true);
        setError('Google session expired while loading document. Please reconnect your account.');
      } else {
        setError(msg || 'Failed to load document.');
      }
    } finally {
      setIsLoadingDoc(false);
    }
  };

  const handlePasteSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!docUrlInput.trim()) return;
    handleOpenDoc(docUrlInput.trim());
  };

  if (!isOpen) return null;

  const showAuthBanner = !isAuthenticated || authExpired;

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-script-panel border border-script-border rounded-xl w-full max-w-2xl shadow-2xl flex flex-col max-h-[85vh] overflow-hidden animate-in fade-in zoom-in-95 duration-150">
        {/* Header */}
        <div className="p-4 border-b border-script-border flex items-center justify-between">
          <div className="flex items-center space-x-2">
            <FileText className="w-5 h-5 text-blue-400" />
            <h2 className="text-base font-bold text-white">Open Document from Google Drive</h2>
          </div>
          <div className="flex items-center space-x-3">
            {isAuthenticated && !authExpired && (
              <div className="flex items-center space-x-2">
                <span className="inline-flex items-center text-[10px] text-emerald-400 bg-emerald-950/40 border border-emerald-800/50 px-2 py-0.5 rounded-full font-medium">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 mr-1.5 animate-pulse"></span>
                  Connected
                </span>
                <button
                  type="button"
                  onClick={handleConnectGoogle}
                  disabled={isLoggingIn}
                  className="text-[10px] text-slate-400 hover:text-blue-400 underline transition-colors"
                >
                  Reconnect
                </button>
              </div>
            )}
            <button
              onClick={onClose}
              className="p-1 text-slate-400 hover:text-white rounded-md hover:bg-script-card transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Content */}
        <div className="p-6 overflow-y-auto space-y-6">
          {error && (
            <div className="p-3 rounded-md bg-rose-950/40 border border-rose-800/50 text-rose-300 text-xs">
              {error}
            </div>
          )}

          <div className="flex items-start gap-2.5">
            <input
              id="drive-import-ignore-formatting"
              type="checkbox"
              checked={ignoreFormatting}
              onChange={(e) => setIgnoreFormatting(e.target.checked)}
              disabled={isLoadingDoc}
              aria-describedby="drive-import-format-description"
              className="mt-0.5 h-4 w-4 shrink-0 accent-blue-500 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-400"
            />
            <div>
              <label htmlFor="drive-import-ignore-formatting" className="block text-xs font-semibold text-slate-200">
                Ignore screenplay formatting
              </label>
              <p id="drive-import-format-description" className="text-[11px] text-slate-400 mt-0.5">
                Import titles, subtitles, headings and normal text as plain text.
              </p>
            </div>
          </div>

          {/* Direct URL / Doc ID Paste */}
          <form onSubmit={handlePasteSubmit} className="space-y-2">
            <label className="text-xs font-semibold text-slate-300 uppercase tracking-wider">
              Paste Google Doc URL or ID
            </label>
            <div className="flex space-x-2">
              <input
                type="text"
                placeholder="https://docs.google.com/document/d/... or Doc ID"
                value={docUrlInput}
                onChange={(e) => setDocUrlInput(e.target.value)}
                className="flex-1 bg-script-bg border border-script-border rounded-md px-3 py-2 text-xs text-slate-200 placeholder-slate-500 focus:outline-none focus:border-blue-500"
              />
              <button
                type="submit"
                disabled={isLoadingDoc || !docUrlInput.trim()}
                className="px-4 py-2 rounded-md bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-xs font-semibold shadow-sm transition-colors flex items-center space-x-1.5"
              >
                {isLoadingDoc ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <span>Load</span>}
              </button>
            </div>
          </form>

          {/* Google Auth Status / Renewal Banner */}
          {showAuthBanner && (
            <div className="bg-amber-950/30 border border-amber-800/40 rounded-lg p-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
              <div>
                <div className="text-xs font-semibold text-amber-300 flex items-center space-x-1.5">
                  <KeyRound className="w-4 h-4 text-amber-400" />
                  <span>{authExpired ? 'Google Session Expired' : 'Google Account Not Connected'}</span>
                </div>
                <div className="text-[11px] text-slate-400 mt-1">
                  {authExpired
                    ? 'Your Google OAuth session expired or was revoked. Click "Renew Session" to reconnect your account.'
                    : 'Sign in with Google to browse and search your Google Docs.'}
                </div>
              </div>
              <div className="flex items-center space-x-2 shrink-0">
                <button
                  type="button"
                  onClick={handleConnectGoogle}
                  disabled={isLoggingIn}
                  className="flex items-center space-x-1.5 px-3.5 py-1.5 rounded-md bg-amber-600 hover:bg-amber-500 disabled:opacity-50 text-white text-xs font-semibold shadow-sm transition-colors"
                >
                  {isLoggingIn ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <KeyRound className="w-3.5 h-3.5" />}
                  <span>{isLoggingIn ? 'Waiting for browser...' : authExpired ? 'Renew Session' : 'Sign in with Google'}</span>
                </button>
                <button
                  type="button"
                  onClick={handleResetGoogleAuth}
                  title="Reset / Clear Stored Token"
                  className="px-2.5 py-1.5 rounded-md border border-script-border hover:bg-script-card text-slate-400 hover:text-slate-200 text-xs transition-colors flex items-center space-x-1"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>Reset</span>
                </button>
              </div>
            </div>
          )}

          {/* Drive Search & Recent Files */}
          {isAuthenticated && (
            <div className="space-y-3">
              <form onSubmit={handleSearchSubmit} className="relative flex items-center">
                <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                <input
                  type="text"
                  placeholder="Search Google Drive for documents..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full bg-script-bg border border-script-border rounded-md pl-9 pr-20 py-2 text-xs text-slate-200 placeholder-slate-500 focus:outline-none focus:border-blue-500"
                />
                <button
                  type="submit"
                  disabled={isLoadingFiles}
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 px-2.5 py-1 text-[11px] leading-normal bg-script-card hover:bg-slate-700 text-slate-300 border border-script-border rounded transition-colors flex items-center justify-center"
                >
                  {isLoadingFiles ? 'Searching...' : 'Search'}
                </button>
              </form>

              <div className="space-y-1.5">
                <div className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider">
                  {searchQuery ? 'Search Results' : 'Recent Google Docs'}
                </div>

                <div className="border border-script-border rounded-lg bg-script-bg/60 divide-y divide-script-border/50 max-h-56 overflow-y-auto">
                  {isLoadingFiles ? (
                    <div className="p-8 text-center text-xs text-slate-400 flex items-center justify-center space-x-2">
                      <Loader2 className="w-4 h-4 animate-spin text-blue-400" />
                      <span>Loading Drive files...</span>
                    </div>
                  ) : driveFiles.length === 0 ? (
                    <div className="p-6 text-center text-xs text-slate-500 italic">
                      No Google Docs found in your Drive.
                    </div>
                  ) : (
                    driveFiles.map((file) => (
                      <div
                        key={file.id}
                        onClick={() => handleOpenDoc(file.id, file.name)}
                        className="p-3 hover:bg-script-card cursor-pointer transition-colors flex items-center justify-between"
                      >
                        <div className="flex items-center space-x-2.5 truncate">
                          <FileText className="w-4 h-4 text-blue-400 shrink-0" />
                          <span className="text-xs font-medium text-slate-200 truncate">
                            {file.name}
                          </span>
                        </div>
                        {file.modifiedTime && (
                          <span className="text-[10px] text-script-muted shrink-0 ml-3">
                            {new Date(file.modifiedTime).toLocaleDateString()}
                          </span>
                        )}
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          )}

          {/* Recent Session History */}
          {recentDocs && recentDocs.length > 0 && (
            <div className="space-y-2">
              <div className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider">
                Recently Opened in TableRead
              </div>
              <div className="space-y-1">
                {recentDocs.map((doc) => (
                  <div
                    key={doc.id}
                    onClick={() => handleOpenDoc(doc.id, doc.title)}
                    className="p-2.5 rounded-md bg-script-card/50 hover:bg-script-card border border-script-border cursor-pointer transition-colors flex items-center justify-between"
                  >
                    <span className="text-xs text-slate-200 font-medium truncate">{doc.title}</span>
                    <span className="text-[10px] text-script-muted ml-2 shrink-0">
                      {new Date(doc.lastOpened).toLocaleDateString()}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
