import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  FolderOpen,
  RotateCw,
  Users,
  Settings,
  FileText,
  FileDown,
  FileUp,
  Cloud,
  CloudOff,
  Check,
  Loader2,
  ListFilter
} from 'lucide-react';

interface HeaderProps {
  scriptTitle: string;
  isRefreshing: boolean;
  onRefresh: () => void;
  onCleanOutline?: () => void;
  onExportScreenplay?: () => void;
  isExportingScreenplay?: boolean;
  screenplayExportSuccess?: boolean;
  onOpenDriveModal: () => void;
  onOpenLocalDocument?: () => void;
  narrationOnly?: boolean;
  onOpenCastModal: () => void;
  onOpenSettingsModal: () => void;
  onLoadSample: () => void;
  isAuthenticated: boolean;
  onLogin?: () => void | Promise<void>;
  isLoggingIn?: boolean;
  hasGoogleDoc: boolean;
  hasDocument?: boolean;
  showCostEstimates?: boolean;
  totalCostFormatted?: string;
  totalCostTooltip?: string;
}

function HeaderRibbon({ children }: { children: ReactNode }) {
  const contentRef = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState<number>();

  useEffect(() => {
    const content = contentRef.current;
    if (!content) return;

    // Measure the wrapped rows independently of the header's animated height.
    const measure = () => setHeight(content.offsetHeight);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(content);
    return () => observer.disconnect();
  }, []);

  return (
    <header
      className="box-content shrink-0 overflow-hidden supports-[overflow:clip]:overflow-clip border-b border-script-border bg-script-panel select-none titlebar-drag motion-safe:transition-[height] motion-safe:duration-100 motion-safe:ease-out"
      style={{ height }}
    >
      <div ref={contentRef} className="flex items-start justify-between gap-2 pl-24 pr-4">
        {children}
      </div>
    </header>
  );
}

export function Header({
  scriptTitle,
  isRefreshing,
  onRefresh,
  onCleanOutline,
  onExportScreenplay,
  isExportingScreenplay = false,
  screenplayExportSuccess = false,
  onOpenDriveModal,
  onOpenLocalDocument,
  narrationOnly,
  onOpenCastModal,
  onOpenSettingsModal,
  onLoadSample,
  isAuthenticated,
  onLogin,
  isLoggingIn = false,
  hasGoogleDoc,
  hasDocument = false,
  showCostEstimates,
  totalCostFormatted,
  totalCostTooltip
}: HeaderProps) {
  return (
    <HeaderRibbon>
      {/* Left: App Brand & Document Title */}
      <div className="flex h-14 min-w-0 items-center gap-3 titlebar-no-drag">
        <div className="flex shrink-0 items-center space-x-2">
          <span className="text-xl">🎧</span>
          <span className="font-bold text-lg tracking-tight text-white">TableRead</span>
          <span className="hidden xl:inline text-xs px-2 py-0.5 rounded bg-blue-900/40 text-blue-400 border border-blue-700/50 font-medium">
            Gemini 3.8 TTS
          </span>
        </div>

        <div className="h-4 w-px shrink-0 bg-script-border" />

        <div className="flex min-w-0 items-center space-x-2">
          <FileText className="w-4 h-4 shrink-0 text-script-muted" />
          <span className="font-semibold text-sm text-slate-200 truncate max-w-[280px]" title={scriptTitle || undefined}>
            {scriptTitle || 'No Script Loaded'}
          </span>
          {showCostEstimates && totalCostFormatted && (
            <span
              className="max-w-[60%] shrink-0 truncate text-[11px] px-2 py-0.5 rounded bg-amber-950/40 text-amber-300 border border-amber-700/50 font-mono font-medium ml-2 cursor-help"
              title={totalCostTooltip}
            >
              Est. Total: {totalCostFormatted}
            </span>
          )}
        </div>
      </div>

      {/* Right: Actions & Tools */}
      <div className="flex min-h-14 max-w-[calc(100%-min(20rem,38%))] shrink-0 flex-wrap content-center items-center justify-end gap-2 py-2.5 titlebar-no-drag xl:max-w-[calc(100%-26rem)]">
        {hasGoogleDoc && (
          <button
            onClick={onRefresh}
            disabled={isRefreshing}
            className={`flex items-center space-x-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-all ${
              isRefreshing
                ? 'bg-blue-600/30 text-blue-300 cursor-not-allowed'
                : 'bg-script-card hover:bg-slate-700 text-slate-200 border border-script-border'
            }`}
            aria-label={isRefreshing ? 'Checking document' : 'Refresh document'}
            title="Re-read script from Google Docs and update modified scenes"
          >
            <RotateCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin text-blue-400' : ''}`} />
            <span>{isRefreshing ? 'Checking...' : 'Refresh Doc'}</span>
          </button>
        )}

        {hasGoogleDoc && onCleanOutline && (
          <button
            type="button"
            onClick={onCleanOutline}
            className="flex shrink-0 items-center gap-1.5 rounded-md border border-script-border bg-script-card px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-400"
            aria-label="Clean outline"
            title="Keep Heading 1 entries in the Google Docs outline"
          >
            <ListFilter className="h-3.5 w-3.5" />
            <span>Clean Outline</span>
          </button>
        )}

        {(hasDocument || !!scriptTitle) && onExportScreenplay && (
          <button
            onClick={onExportScreenplay}
            disabled={isExportingScreenplay}
            className={`flex items-center space-x-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-all focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-400 ${
              isExportingScreenplay
                ? 'bg-emerald-600/30 text-emerald-300 border border-emerald-700/50 cursor-not-allowed'
                : screenplayExportSuccess
                ? 'bg-emerald-900/50 text-emerald-300 border border-emerald-700/60'
                : 'bg-script-card hover:bg-slate-700 text-slate-200 border border-script-border'
            }`}
            aria-label={isExportingScreenplay ? 'Exporting' : screenplayExportSuccess ? 'Export saved' : 'Export'}
            title="Export screenplay as PDF or Kindle EPUB"
          >
            {isExportingScreenplay ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin text-emerald-400" />
            ) : screenplayExportSuccess ? (
              <Check className="w-3.5 h-3.5 text-emerald-400" />
            ) : (
              <FileDown className="w-3.5 h-3.5 text-emerald-400" />
            )}
            <span>
              {isExportingScreenplay ? 'Exporting…' : screenplayExportSuccess ? 'Export Saved' : 'Export'}
            </span>
          </button>
        )}

        <button
          onClick={onOpenDriveModal}
          className="flex items-center space-x-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-blue-600 hover:bg-blue-500 text-white shadow-sm transition-all"
        >
          <FolderOpen className="w-3.5 h-3.5" />
          <span>Google Drive</span>
        </button>

        {onOpenLocalDocument && (
          <button
            type="button"
            onClick={onOpenLocalDocument}
            className="flex shrink-0 items-center gap-1.5 rounded-md border border-script-border bg-script-card px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-400"
            title="Open a local file or paste text"
          >
            <FileUp className="h-3.5 w-3.5" />
            <span>Open File or Text</span>
          </button>
        )}

        <button
          onClick={onLoadSample}
          className="px-2.5 py-1.5 text-xs font-medium rounded-md bg-script-card hover:bg-slate-700 text-slate-300 border border-script-border transition-all"
          title="Load built-in sample screenplay for instant test"
        >
          Sample
        </button>

        <button
          onClick={onOpenCastModal}
          className="flex items-center space-x-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-script-card hover:bg-slate-700 text-slate-200 border border-script-border transition-all"
        >
          <Users className="w-3.5 h-3.5 text-blue-400" />
          <span>{narrationOnly ? 'Narrator Voice' : 'Cast & Voices'}</span>
        </button>

        <button
          onClick={onOpenSettingsModal}
          className="p-2 text-slate-300 hover:text-white hover:bg-script-card rounded-md border border-transparent hover:border-script-border transition-all"
          title="Settings (API Keys, Prompts, OAuth)"
        >
          <Settings className="w-4 h-4" />
        </button>

        {/* Auth status indicator */}
        <div className="max-w-full whitespace-nowrap">
          {isAuthenticated ? (
            <span
              className="flex items-center text-[11px] text-emerald-400 bg-emerald-950/40 border border-emerald-800/40 px-2 py-0.5 rounded-full"
              title="Google Drive connected"
            >
              <Cloud className="w-3 h-3 mr-1" />
              Connected
            </span>
          ) : onLogin ? (
            <button
              type="button"
              onClick={() => onLogin()}
              disabled={isLoggingIn}
              className="flex items-center text-[11px] text-amber-400 bg-amber-950/40 hover:bg-amber-900/50 border border-amber-800/40 hover:border-amber-600/60 px-2 py-0.5 rounded-full transition-colors cursor-pointer disabled:opacity-60 disabled:cursor-wait focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/70"
              title={
                isLoggingIn
                  ? 'Waiting for Google sign-in in browser...'
                  : 'Google Drive not connected — click to sign in with Google'
              }
            >
              {isLoggingIn ? (
                <Loader2 className="w-3 h-3 mr-1 animate-spin" />
              ) : (
                <CloudOff className="w-3 h-3 mr-1" />
              )}
              <span>{isLoggingIn ? 'Connecting...' : 'Drive Offline'}</span>
            </button>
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
    </HeaderRibbon>
  );
}
