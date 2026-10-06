import React from 'react';
import {
  FolderOpen,
  RotateCw,
  Users,
  Settings,
  FileText,
  Cloud,
  CloudOff,
  Check
} from 'lucide-react';

interface HeaderProps {
  scriptTitle: string;
  isRefreshing: boolean;
  onRefresh: () => void;
  onOpenDriveModal: () => void;
  onOpenCastModal: () => void;
  onOpenSettingsModal: () => void;
  onLoadSample: () => void;
  isAuthenticated: boolean;
  hasGoogleDoc: boolean;
}

export const Header: React.FC<HeaderProps> = ({
  scriptTitle,
  isRefreshing,
  onRefresh,
  onOpenDriveModal,
  onOpenCastModal,
  onOpenSettingsModal,
  onLoadSample,
  isAuthenticated,
  hasGoogleDoc
}) => {
  return (
    <header className="h-14 border-b border-script-border bg-script-panel px-4 flex items-center justify-between shrink-0 select-none">
      {/* Left: App Brand & Document Title */}
      <div className="flex items-center space-x-3">
        <div className="flex items-center space-x-2">
          <span className="text-xl">🎧</span>
          <span className="font-bold text-lg tracking-tight text-white">TableRead</span>
          <span className="text-xs px-2 py-0.5 rounded bg-blue-900/40 text-blue-400 border border-blue-700/50 font-medium">
            Gemini 3.8 TTS
          </span>
        </div>

        <div className="h-4 w-px bg-script-border" />

        <div className="flex items-center space-x-2">
          <FileText className="w-4 h-4 text-script-muted" />
          <span className="font-semibold text-sm text-slate-200 truncate max-w-[280px]">
            {scriptTitle || 'No Script Loaded'}
          </span>
        </div>
      </div>

      {/* Right: Actions & Tools */}
      <div className="flex items-center space-x-2">
        {hasGoogleDoc && (
          <button
            onClick={onRefresh}
            disabled={isRefreshing}
            className={`flex items-center space-x-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-all ${
              isRefreshing
                ? 'bg-blue-600/30 text-blue-300 cursor-not-allowed'
                : 'bg-script-card hover:bg-slate-700 text-slate-200 border border-script-border'
            }`}
            title="Re-read script from Google Docs and update modified scenes"
          >
            <RotateCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin text-blue-400' : ''}`} />
            <span>{isRefreshing ? 'Checking...' : 'Refresh Doc'}</span>
          </button>
        )}

        <button
          onClick={onOpenDriveModal}
          className="flex items-center space-x-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-blue-600 hover:bg-blue-500 text-white shadow-sm transition-all"
        >
          <FolderOpen className="w-3.5 h-3.5" />
          <span>Open Screenplay</span>
        </button>

        <button
          onClick={onLoadSample}
          className="px-2.5 py-1.5 text-xs font-medium rounded-md bg-script-card hover:bg-slate-700 text-slate-300 border border-script-border transition-all"
          title="Load built-in sample screenplay for instant test"
        >
          Sample
        </button>

        <div className="h-4 w-px bg-script-border" />

        <button
          onClick={onOpenCastModal}
          className="flex items-center space-x-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-script-card hover:bg-slate-700 text-slate-200 border border-script-border transition-all"
        >
          <Users className="w-3.5 h-3.5 text-blue-400" />
          <span>Cast & Voices</span>
        </button>

        <button
          onClick={onOpenSettingsModal}
          className="p-2 text-slate-300 hover:text-white hover:bg-script-card rounded-md border border-transparent hover:border-script-border transition-all"
          title="Settings (API Keys, Prompts, OAuth)"
        >
          <Settings className="w-4 h-4" />
        </button>

        {/* Auth status indicator */}
        <div className="pl-1">
          {isAuthenticated ? (
            <span
              className="flex items-center text-[11px] text-emerald-400 bg-emerald-950/40 border border-emerald-800/40 px-2 py-0.5 rounded-full"
              title="Google Drive connected"
            >
              <Cloud className="w-3 h-3 mr-1" />
              Connected
            </span>
          ) : (
            <span
              className="flex items-center text-[11px] text-amber-400 bg-amber-950/40 border border-amber-800/40 px-2 py-0.5 rounded-full"
              title="Google Drive not connected"
            >
              <CloudOff className="w-3 h-3 mr-1" />
              Drive Offline
            </span>
          )}
        </div>
      </div>
    </header>
  );
};
