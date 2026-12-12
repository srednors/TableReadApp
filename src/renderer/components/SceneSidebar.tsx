import React, { useState, useEffect, useMemo, useRef } from 'react';
import { ScreenplayChunk } from '../types/screenplay';
import {
  Volume2,
  CheckCircle2,
  Loader2,
  AlertCircle,
  Search,
  Layers,
  RotateCcw,
  RefreshCw,
  Square,
  Clock,
  Sparkles,
  X,
  CheckSquare,
  Download
} from 'lucide-react';
import {
  BatchProgressState,
  applyChunkSelection
} from '../services/batchPacer';
import { formatScreenplayRuntime, type summarizeScreenplayRuntime } from '../services/screenplayRuntime';

interface SceneSidebarProps {
  chunks: ScreenplayChunk[];
  ignoreFormatting?: boolean;
  activeChunkIndex: number;
  playingChunkIndex?: number | null;
  isPlaying: boolean;
  onSelectChunk: (index: number) => void;
  onPlayChunk?: (index: number) => void;
  onRedoChunk?: (index: number, ttsOnly?: boolean) => void;
  onRefreshChunk?: (index: number) => void;
  onCancelChunk?: (index: number) => void;
  batchState?: BatchProgressState;
  onStartBatchProcess?: (chunkIndices: number[]) => void;
  onStopBatchProcess?: () => void;
  onDismissBatchStatus?: () => void;
  showCostEstimates?: boolean;
  totalCostFormatted?: string;
  totalCostTooltip?: string;
  audioRuntime?: ReturnType<typeof summarizeScreenplayRuntime>;
  isCheckingAudio?: boolean;
  isExportingAudio?: boolean;
  onExportAudio?: () => void;
}

interface ContextMenuState {
  x: number;
  y: number;
  targetChunkIndex: number;
}

function getSectionExcerpt(chunk: ScreenplayChunk): string {
  if (chunk.elements[0]?.sectionHeading) return chunk.title;
  const firstLine = chunk.rawText.trimStart().split(/[\r\n]/, 1)[0].trim();
  const excerpt = firstLine.split(/\s+/, 6).join(' ');
  return excerpt ? `${excerpt.replace(/[.…]+$/, '')}…` : `Part ${chunk.partNumber}`;
}

export const SceneSidebar: React.FC<SceneSidebarProps> = ({
  chunks,
  ignoreFormatting = false,
  activeChunkIndex,
  playingChunkIndex,
  isPlaying,
  onSelectChunk,
  onPlayChunk,
  onRedoChunk,
  onRefreshChunk,
  onCancelChunk,
  batchState,
  onStartBatchProcess,
  onStopBatchProcess,
  onDismissBatchStatus,
  showCostEstimates,
  totalCostFormatted,
  totalCostTooltip,
  audioRuntime,
  isCheckingAudio,
  isExportingAudio,
  onExportAudio
}) => {
  const [filterText, setFilterText] = useState('');
  const [selectedIndices, setSelectedIndices] = useState<Set<number>>(new Set());
  const [selectionAnchor, setSelectionAnchor] = useState<number | null>(null);
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  const docSignature = `${chunks.length}:${chunks[0]?.id || ''}`;
  useEffect(() => {
    setSelectedIndices(new Set());
    setSelectionAnchor(null);
    setContextMenu(null);
  }, [docSignature]);

  useEffect(() => {
    if (!contextMenu) return;

    const handleGlobalClick = (e: MouseEvent) => {
      if (menuRef.current && menuRef.current.contains(e.target as Node)) {
        return;
      }
      setContextMenu(null);
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setContextMenu(null);
      }
    };

    window.addEventListener('mousedown', handleGlobalClick);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('mousedown', handleGlobalClick);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [contextMenu]);

  const filteredSections = useMemo(() => {
    const query = filterText.toLowerCase();
    return chunks
      .map((chunk) => ({ chunk, title: ignoreFormatting ? getSectionExcerpt(chunk) : chunk.title }))
      .filter(({ chunk, title }) =>
        title.toLowerCase().includes(query) ||
        (!ignoreFormatting && chunk.slugline.toLowerCase().includes(query))
      );
  }, [chunks, filterText, ignoreFormatting]);

  const visibleIndices = useMemo(
    () => filteredSections.map(({ chunk }) => chunk.chunkIndex),
    [filteredSections]
  );

  const queuedSet = useMemo(
    () => new Set(batchState?.queuedIndices || []),
    [batchState?.queuedIndices]
  );

  const selectedList = useMemo(
    () => Array.from(selectedIndices).sort((a, b) => a - b),
    [selectedIndices]
  );

  const uncachedSelectedCount = useMemo(() => {
    return selectedList.filter((idx) => {
      const c = chunks[idx];
      return c && c.status !== 'cached';
    }).length;
  }, [selectedList, chunks]);

  const uncachedAllIndices = useMemo(
    () => chunks.filter((c) => c.status !== 'cached').map((c) => c.chunkIndex),
    [chunks]
  );

  const handleChunkClick = (e: React.MouseEvent, chunkIndex: number) => {
    setContextMenu(null);
    const isModifierClick = e.shiftKey || e.metaKey || e.ctrlKey;
    if (isModifierClick) {
      e.preventDefault();
    }

    const { selected, anchor } = applyChunkSelection({
      visibleIndices,
      currentSelection: selectedIndices,
      anchorIndex: selectionAnchor,
      activeIndex: activeChunkIndex,
      targetIndex: chunkIndex,
      shiftKey: e.shiftKey,
      metaOrCtrlKey: e.metaKey || e.ctrlKey
    });

    setSelectedIndices(selected);
    setSelectionAnchor(anchor);

    if (!isModifierClick) {
      onSelectChunk(chunkIndex);
    }
  };

  const handleChunkContextMenu = (e: React.MouseEvent, chunkIndex: number) => {
    e.preventDefault();
    e.stopPropagation();

    if (!selectedIndices.has(chunkIndex)) {
      setSelectedIndices(new Set([chunkIndex]));
      setSelectionAnchor(chunkIndex);
    }

    const menuWidth = 236;
    const menuHeight = 180;
    const maxX = typeof window !== 'undefined' ? Math.max(8, window.innerWidth - menuWidth) : e.clientX;
    const maxY = typeof window !== 'undefined' ? Math.max(8, window.innerHeight - menuHeight) : e.clientY;

    setContextMenu({
      x: Math.min(e.clientX, maxX),
      y: Math.min(e.clientY, maxY),
      targetChunkIndex: chunkIndex
    });
  };

  const triggerBatchForSelection = () => {
    if (!onStartBatchProcess || selectedList.length === 0) return;
    setContextMenu(null);
    onStartBatchProcess(selectedList);
  };

  const handleSelectAllUncached = () => {
    setContextMenu(null);
    if (uncachedAllIndices.length === 0) return;
    setSelectedIndices(new Set(uncachedAllIndices));
    setSelectionAnchor(uncachedAllIndices[0]);
  };

  const handleClearSelection = () => {
    setContextMenu(null);
    setSelectedIndices(new Set());
    setSelectionAnchor(null);
  };

  const progressPercent =
    batchState && batchState.totalCount > 0
      ? Math.min(
          100,
          Math.round(
            ((batchState.completedCount + batchState.skippedCount + batchState.failedCount) /
              batchState.totalCount) *
              100
          )
        )
      : 0;

  const sectionNoun = ignoreFormatting ? 'section' : 'scene';

  return (
    <aside className="w-80 border-r border-script-border bg-script-panel flex flex-col shrink-0 select-none overflow-hidden">
      {/* Search & Header */}
      <div className="p-3 border-b border-script-border flex flex-col space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center space-x-1.5 text-xs font-semibold uppercase tracking-wider text-script-muted">
            <Layers className="w-3.5 h-3.5 shrink-0" />
            <span>{ignoreFormatting ? 'Audio Sections' : 'Scenes & Audio Chunks'}</span>
          </div>
          <div className="flex shrink-0 items-center space-x-1.5 whitespace-nowrap">
            <span className="text-[11px] text-slate-400 bg-script-card px-1.5 py-0.5 rounded border border-script-border font-mono">
              {chunks.length} {chunks.length === 1 ? 'part' : 'parts'}
            </span>
            {showCostEstimates && totalCostFormatted && (
              <span
                className="text-[10px] text-amber-300 bg-amber-950/40 px-1.5 py-0.5 rounded border border-amber-800/40 font-mono font-medium"
                title={totalCostTooltip}
              >
                ~{totalCostFormatted}
              </span>
            )}
          </div>
        </div>

        {chunks.length > 0 && audioRuntime && (
          <div className="flex items-center justify-between gap-2 rounded-md border border-script-border bg-script-card px-2.5 py-2">
            <div className="min-w-0" aria-live="polite">
              <div className="flex items-center gap-1.5 text-xs font-medium text-slate-200">
                <Clock className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
                <span>{audioRuntime.complete ? 'Total runtime' : 'Est. runtime'}</span>
                {audioRuntime.seconds !== null && (
                  <span className="tabular-nums">{formatScreenplayRuntime(audioRuntime.seconds)}</span>
                )}
              </div>
              <div className="mt-0.5 text-[11px] text-slate-400">
                {audioRuntime.completed > 0
                  ? `${audioRuntime.completed} of ${chunks.length} parts ready`
                  : isCheckingAudio ? 'Checking saved audio…' : 'Process audio to estimate'}
              </div>
            </div>
            {onExportAudio && (
              <button
                type="button"
                onClick={onExportAudio}
                disabled={!audioRuntime.complete || isCheckingAudio || isExportingAudio}
                className="flex shrink-0 items-center gap-1.5 rounded-md border border-script-border px-2 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-700/60 disabled:opacity-50 disabled:hover:bg-transparent focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-400/70"
                title={audioRuntime.complete ? 'Save the entire table read as a WAV file' : 'Process all parts to export audio'}
              >
                {isExportingAudio
                  ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  : <Download className="h-3.5 w-3.5" aria-hidden="true" />}
                <span>{isExportingAudio ? 'Saving…' : 'Export audio'}</span>
              </button>
            )}
          </div>
        )}

        <div className="relative flex items-center">
          <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
          <input
            type="text"
            placeholder={`Filter ${sectionNoun}s...`}
            value={filterText}
            onChange={(e) => setFilterText(e.target.value)}
            className="w-full bg-script-bg border border-script-border rounded-md pl-8 pr-2 py-1.5 text-xs text-slate-200 placeholder-slate-500 focus:outline-none focus:border-blue-500 transition-colors"
          />
        </div>

        {/* Multi-selection Action Bar */}
        {selectedList.length > 1 && !batchState?.isRunning && onStartBatchProcess && (
          <div className="flex items-center justify-between gap-2 px-2 py-1.5 rounded-md bg-blue-950/40 border border-blue-700/40 text-[11px]">
            <span className="text-blue-200 font-medium truncate">
              {selectedList.length} selected
              {uncachedSelectedCount < selectedList.length
                ? ` (${uncachedSelectedCount} new)`
                : ''}
            </span>
            <div className="flex items-center space-x-1.5 shrink-0">
              <button
                type="button"
                onClick={triggerBatchForSelection}
                disabled={uncachedSelectedCount === 0}
                className="px-2 py-0.5 rounded bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-white font-medium flex items-center space-x-1 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-400/70"
                title={
                  uncachedSelectedCount === 0
                    ? 'All selected sections already have cached audio'
                    : 'Pre-process selected sections with quota-safe pacing'
                }
              >
                <Sparkles className="w-3 h-3" />
                <span>Batch</span>
              </button>
              <button
                type="button"
                onClick={handleClearSelection}
                className="p-0.5 rounded text-slate-400 hover:text-white hover:bg-slate-700/60 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-400/70"
                title="Clear selection"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* Active Batch Progress Banner */}
        {batchState?.isRunning && (
          <div className="p-2.5 rounded-lg bg-slate-900/90 border border-blue-700/50 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center space-x-1.5 min-w-0">
                <Loader2 className="w-3.5 h-3.5 text-blue-400 animate-spin shrink-0" />
                <span className="text-[11px] font-semibold text-blue-200 truncate">
                  Batch {batchState.completedCount + batchState.skippedCount}/{batchState.totalCount}
                </span>
              </div>
              {onStopBatchProcess && (
                <button
                  type="button"
                  onClick={() => onStopBatchProcess()}
                  className="px-2 py-0.5 rounded bg-rose-600/90 hover:bg-rose-600 text-white text-[11px] font-semibold flex items-center space-x-1 shrink-0 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-400/70"
                  title="Terminate batch processing immediately, keeping sections already completed"
                >
                  <Square className="w-2.5 h-2.5 fill-current" />
                  <span>Stop All</span>
                </button>
              )}
            </div>

            <div className="w-full h-1.5 rounded-full bg-slate-800 overflow-hidden">
              <div
                className="h-full bg-blue-500 transition-all duration-300"
                style={{ width: `${progressPercent}%` }}
              />
            </div>

            <div className="text-[10px] text-slate-400 leading-snug truncate">
              {batchState.waitingSeconds > 0
                ? `Pacing (${batchState.waitingSeconds}s): ${batchState.waitingReason || 'Protecting API allowance'}`
                : batchState.currentChunkIndex !== null && chunks[batchState.currentChunkIndex]
                ? `Processing: ${chunks[batchState.currentChunkIndex].title}`
                : 'Preparing batch queue...'}
            </div>
          </div>
        )}

        {/* Completed / Stopped Batch Summary */}
        {!batchState?.isRunning && batchState?.statusMessage && (
          <div className="flex items-start justify-between gap-2 px-2.5 py-2 rounded-md bg-script-card/80 border border-script-border text-[11px] text-slate-300">
            <span className="leading-snug">{batchState.statusMessage}</span>
            {onDismissBatchStatus && (
              <button
                type="button"
                onClick={() => onDismissBatchStatus()}
                className="p-0.5 text-slate-400 hover:text-white rounded transition-colors shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-400/70"
                title="Dismiss"
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </div>
        )}
      </div>

      {/* Chunks List */}
      <div
        className="flex-1 overflow-y-auto divide-y divide-script-border/40 p-2 space-y-1"
        onScroll={() => {
          if (contextMenu) setContextMenu(null);
        }}
      >
        {filteredSections.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-500 italic">
            {chunks.length === 0 ? `No ${sectionNoun}s loaded yet.` : `No matching ${sectionNoun}s found.`}
          </div>
        ) : (
          filteredSections.map(({ chunk, title }) => {
            const isActive = chunk.chunkIndex === activeChunkIndex;
            const isMultiSelected = selectedIndices.has(chunk.chunkIndex);
            const isQueued =
              !!batchState?.isRunning &&
              queuedSet.has(chunk.chunkIndex) &&
              chunk.status === 'idle';
            const isChunkPlaying =
              isPlaying &&
              (playingChunkIndex !== undefined && playingChunkIndex !== null
                ? chunk.chunkIndex === playingChunkIndex
                : isActive);

            const rowClasses = isActive && isMultiSelected && selectedIndices.size > 1
              ? 'bg-blue-900/50 border border-blue-400/70 text-white shadow-sm'
              : isMultiSelected && selectedIndices.size > 1
              ? 'bg-blue-900/30 border border-blue-500/45 text-slate-100'
              : isActive
              ? 'bg-blue-950/40 border border-blue-600/50 text-white shadow-sm'
              : 'hover:bg-script-card text-slate-300 border border-transparent';

            return (
              <div
                key={chunk.id}
                onClick={(e) => handleChunkClick(e, chunk.chunkIndex)}
                onContextMenu={(e) => handleChunkContextMenu(e, chunk.chunkIndex)}
                onDoubleClick={() => onPlayChunk?.(chunk.chunkIndex)}
                title={
                  isActive
                    ? 'Active Section (Double-click to play • Shift/Cmd-click to multi-select • Right-click to batch process)'
                    : 'Click to view section (Double-click to play • Shift/Cmd-click to multi-select • Right-click to batch process)'
                }
                className={`group p-2.5 rounded-lg cursor-pointer transition-all flex items-start space-x-3 text-left ${rowClasses}`}
              >
                {/* Status Indicator Icon / Play Trigger */}
                <div
                  className="mt-0.5 shrink-0 cursor-pointer"
                  onClick={(e) => {
                    if (onPlayChunk) {
                      e.stopPropagation();
                      onPlayChunk(chunk.chunkIndex);
                    }
                  }}
                  title={`Play this ${sectionNoun}`}
                >
                  {isChunkPlaying ? (
                    <div className="w-4 h-4 rounded-full bg-blue-500 flex items-center justify-center animate-pulse">
                      <Volume2 className="w-3 h-3 text-white" />
                    </div>
                  ) : chunk.status === 'generating_dramatist' || chunk.status === 'generating_tts' ? (
                    <div
                      className="group/loader relative flex items-center justify-center"
                      onClick={(e) => {
                        e.stopPropagation();
                        onCancelChunk?.(chunk.chunkIndex);
                      }}
                      title="Click to cancel generation"
                    >
                      <Loader2 className="w-4 h-4 text-blue-400 animate-spin group-hover/loader:hidden" />
                      <Square className="w-3.5 h-3.5 text-rose-400 fill-current hidden group-hover/loader:block" />
                    </div>
                  ) : chunk.status === 'cached' ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 hover:text-emerald-300 transition-colors" />
                  ) : chunk.status === 'error' ? (
                    <AlertCircle className="w-4 h-4 text-rose-400" />
                  ) : isQueued ? (
                    <Clock className="w-4 h-4 text-amber-400/80" />
                  ) : (
                    <div className="w-4 h-4 rounded-full border border-slate-600 hover:border-blue-400 bg-script-bg/50 transition-colors" />
                  )}
                </div>

                {/* Details */}
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold truncate text-slate-200">
                      {title}
                    </span>
                    {/* Hover Actions: Redo & Refresh */}
                    <div className="flex items-center space-x-1 opacity-0 group-hover:opacity-100 transition-opacity ml-1 shrink-0">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onRedoChunk?.(chunk.chunkIndex, e.altKey);
                        }}
                        className="p-1 hover:text-white text-slate-400 rounded hover:bg-slate-700/60 transition-colors"
                        title={ignoreFormatting ? 'Regenerate audio' : 'Redo section (Regenerate AI dramatization & audio). Alt-click to redo TTS only.'}
                      >
                        <RotateCcw className="w-3 h-3" />
                      </button>
                      {onRefreshChunk && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onRefreshChunk?.(chunk.chunkIndex);
                          }}
                          className="p-1 hover:text-white text-slate-400 rounded hover:bg-slate-700/60 transition-colors"
                          title="Refresh this section from Google Doc (discards old cache)"
                        >
                          <RefreshCw className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center space-x-2 mt-1 text-[11px] text-script-muted">
                    <span>{chunk.charCount.toLocaleString()} chars</span>
                    <span>•</span>
                    <span>
                      {chunk.status === 'generating_dramatist'
                        ? 'Dramatizing...'
                        : chunk.status === 'generating_tts'
                        ? 'Synthesizing...'
                        : chunk.status === 'cached'
                        ? 'Audio Ready'
                        : chunk.status === 'error'
                        ? 'Error'
                        : isQueued
                        ? 'Queued'
                        : 'On Demand'}
                    </span>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Right-click Context Menu */}
      {contextMenu && (
        <div
          ref={menuRef}
          style={{ left: contextMenu.x, top: contextMenu.y }}
          className="fixed z-50 w-56 rounded-lg bg-slate-900 border border-slate-700/90 shadow-2xl py-1 text-xs text-slate-200"
          role="menu"
        >
          {onStartBatchProcess && (
            <button
              type="button"
              role="menuitem"
              onClick={triggerBatchForSelection}
              disabled={batchState?.isRunning || uncachedSelectedCount === 0}
              className="w-full px-3 py-2 text-left flex items-center justify-between gap-2 hover:bg-blue-600/30 disabled:opacity-40 disabled:hover:bg-transparent transition-colors focus:outline-none focus-visible:bg-blue-600/30"
            >
              <span className="flex items-center space-x-2">
                <Sparkles className="w-3.5 h-3.5 shrink-0 text-blue-400" />
                <span className="truncate">
                  {selectedList.length > 1
                    ? `Batch Process (${selectedList.length})`
                    : 'Batch Process Section'}
                </span>
              </span>
              {uncachedSelectedCount === 0 ? (
                <span className="shrink-0 text-[10px] text-emerald-400">Cached</span>
              ) : uncachedSelectedCount < selectedList.length ? (
                <span className="shrink-0 text-[10px] text-slate-400">{uncachedSelectedCount} new</span>
              ) : null}
            </button>
          )}

          {uncachedAllIndices.length > 0 && (
            <button
              type="button"
              role="menuitem"
              onClick={handleSelectAllUncached}
              className="w-full px-3 py-2 text-left flex items-center justify-between gap-2 hover:bg-slate-800 transition-colors focus:outline-none focus-visible:bg-slate-800"
            >
              <span className="flex items-center space-x-2">
                <CheckSquare className="w-3.5 h-3.5 shrink-0 text-slate-400" />
                <span className="truncate">Select All Uncached</span>
              </span>
              <span className="shrink-0 text-[10px] text-slate-400 font-mono">
                {uncachedAllIndices.length}
              </span>
            </button>
          )}

          {selectedList.length > 1 && (
            <button
              type="button"
              role="menuitem"
              onClick={handleClearSelection}
              className="w-full px-3 py-2 text-left flex items-center space-x-2 hover:bg-slate-800 text-slate-300 transition-colors focus:outline-none focus-visible:bg-slate-800"
            >
              <X className="w-3.5 h-3.5 text-slate-400" />
              <span>Clear Selection</span>
            </button>
          )}

          {batchState?.isRunning && onStopBatchProcess && (
            <>
              <div className="my-1 border-t border-slate-800" />
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setContextMenu(null);
                  onStopBatchProcess();
                }}
                className="w-full px-3 py-2 text-left flex items-center space-x-2 hover:bg-rose-950/70 text-rose-300 font-medium transition-colors focus:outline-none focus-visible:bg-rose-950/70"
              >
                <Square className="w-3.5 h-3.5 fill-current text-rose-400" />
                <span>Stop All</span>
              </button>
            </>
          )}
        </div>
      )}
    </aside>
  );
};
