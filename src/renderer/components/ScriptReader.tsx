import React, { useEffect, useRef } from 'react';
import { ScreenplayChunk, ScreenplayElement } from '../types/screenplay';
import { Play, Sparkles, RotateCcw, RefreshCw, Square, Loader2 } from 'lucide-react';
import type { DramatistThinkingLevel } from '../../shared/dramatistThinking';
import type { LiveModelPrice } from '../../shared/livePricing';
import { estimateChunkCost } from '../services/costEstimator';

interface ScriptReaderProps {
  chunks: ScreenplayChunk[];
  activeChunkIndex: number;
  playingChunkIndex?: number | null;
  isPlaying?: boolean;
  onSelectChunk: (index: number) => void;
  onPlayChunk?: (index: number) => void;
  onRedoChunk?: (index: number, ttsOnly?: boolean) => void;
  onRefreshChunk?: (index: number) => void;
  onCancelChunk?: (index: number) => void;
  showDramatizedView: boolean;
  narrationOnly?: boolean;
  onToggleDramatizedView: () => void;
  showCostEstimates?: boolean;
  costCurrency?: string;
  dramatistModel?: string;
  dramatistThinkingLevel?: DramatistThinkingLevel;
  livePrices?: Record<string, LiveModelPrice>;
  ttsModel?: string;
}

export const ScriptReader: React.FC<ScriptReaderProps> = ({
  chunks,
  activeChunkIndex,
  playingChunkIndex,
  isPlaying,
  onSelectChunk,
  onPlayChunk,
  onRedoChunk,
  onRefreshChunk,
  onCancelChunk,
  showDramatizedView,
  narrationOnly,
  onToggleDramatizedView,
  showCostEstimates = true,
  costCurrency = 'GBP',
  dramatistModel,
  dramatistThinkingLevel,
  livePrices,
  ttsModel
}) => {
  const scrollPaneRef = useRef<HTMLDivElement | null>(null);
  const activeChunkRef = useRef<HTMLDivElement | null>(null);
  const activeChunkId = chunks[activeChunkIndex]?.id;
  const isActivePlaybackChunk = playingChunkIndex === activeChunkIndex;

  useEffect(() => {
    const pane = scrollPaneRef.current;
    const section = activeChunkRef.current;
    if (!pane || !section) return;

    const viewportTop = pane.getBoundingClientRect().top + pane.clientTop;
    const sectionBounds = section.getBoundingClientRect();
    // Leave the viewport alone when the opening lines are already visible.
    const openingHeight = Math.min(64, sectionBounds.height, pane.clientHeight);
    if (sectionBounds.top >= viewportTop &&
        sectionBounds.top + openingHeight <= viewportTop + pane.clientHeight) return;

    pane.scrollTo({
      top: pane.scrollTop + sectionBounds.top - viewportTop,
      behavior: 'smooth'
    });
  }, [activeChunkIndex, activeChunkId, isActivePlaybackChunk]);

  if (chunks.length === 0) {
    return (
      <main className="flex-1 flex flex-col items-center justify-center p-8 text-center bg-script-bg">
        <div className="max-w-md p-8 rounded-2xl border border-script-border bg-script-panel shadow-xl flex flex-col items-center">
          <span className="text-4xl mb-3">🎬</span>
          <h2 className="text-lg font-bold text-white mb-2">No Document Loaded</h2>
          <p className="text-xs text-slate-400 mb-6 leading-relaxed">
            Open a local file or Google Doc, paste text, or load the sample screenplay.
          </p>
        </div>
      </main>
    );
  }

  return (
    <main className="flex-1 flex flex-col bg-script-bg overflow-hidden relative">
      {/* View Toolbar */}
      <div className="h-10 border-b border-script-border/60 bg-script-bg/80 backdrop-blur px-6 flex items-center justify-between shrink-0 z-10">
        <div className="text-xs text-script-muted flex items-center space-x-2">
          <span>{narrationOnly ? 'Section' : 'Active Chunk:'}</span>
          <span className="font-semibold text-slate-200">
            {chunks[activeChunkIndex]?.title || 'None'}
          </span>
        </div>

        {!narrationOnly && (
          <button
            onClick={onToggleDramatizedView}
            className={`flex items-center space-x-1.5 px-2.5 py-1 text-xs rounded-md border transition-all ${
              showDramatizedView
                ? 'bg-purple-950/40 text-purple-300 border-purple-700/60 shadow-sm'
                : 'bg-script-card hover:bg-slate-700 text-slate-300 border-script-border'
            }`}
            title="Toggle between original screenplay format and AI-dramatized TTS script"
          >
            <Sparkles className="w-3.5 h-3.5 text-purple-400" />
            <span>{showDramatizedView ? 'Viewing Dramatized Text' : 'View AI Dramatized Text'}</span>
          </button>
        )}
      </div>

      {/* Script Page View */}
      <div ref={scrollPaneRef} className="flex-1 overflow-y-auto px-6 py-8 flex justify-center">
        <div className={`w-full max-w-3xl px-8 py-6 select-text ${narrationOnly ? 'font-sans' : 'screenplay-container'}`}>
          {chunks.map((chunk, cIdx) => {
            const isActive = cIdx === activeChunkIndex;
            const isTitleOnly = chunk.elements.length === 1 && chunk.elements[0].type === 'TITLE';

            if (isTitleOnly) {
              return (
                <div
                  key={chunk.id}
                  ref={isActive ? activeChunkRef : null}
                  onClick={() => onSelectChunk(cIdx)}
                  className="text-center py-6 mb-10 cursor-pointer group"
                >
                  <h1 className="text-xl font-bold tracking-widest text-slate-100 uppercase">
                    {chunk.elements[0].clean || chunk.elements[0].raw}
                  </h1>
                  <div className="w-12 h-0.5 bg-slate-700 mx-auto mt-3 transition-colors group-hover:bg-blue-500" />
                </div>
              );
            }

            const chunkCost = estimateChunkCost(chunk, {
              dramatistModel,
              dramatistThinkingLevel,
              livePrices,
              ttsModel,
              currency: costCurrency
            });

            return (
              <div
                key={chunk.id}
                ref={isActive ? activeChunkRef : null}
                onClick={() => onSelectChunk(cIdx)}
                className={`group flow-root break-words px-6 py-5 rounded-xl transition-all mb-6 cursor-pointer ${
                  isActive ? 'bg-blue-500/[0.08]' : 'hover:bg-white/[0.02]'
                } ${narrationOnly ? '' : isActive ? 'border-l-4 border-blue-400' : 'border-l-4 border-transparent'}`}
              >
                {/* Keep room for the actions even when the buttons are faded out. */}
                <div className="float-right mb-2 ml-4 flex max-w-full flex-col items-end gap-1 select-none">
                  <div
                    className={`flex items-center space-x-1.5 transition-opacity ${
                      isActive || chunk.status === 'generating_dramatist' || chunk.status === 'generating_tts'
                        ? 'opacity-100'
                        : 'opacity-0 group-hover:opacity-100 group-focus-within:opacity-100'
                    }`}
                  >
                    {onRefreshChunk && (
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          onRefreshChunk?.(cIdx);
                        }}
                        className="p-1.5 rounded bg-script-card/90 border border-script-border text-slate-300 hover:text-white hover:bg-slate-700/80 transition-all text-xs"
                        title="Refresh this section from Google Doc (discards old cache)"
                      >
                        <RefreshCw className="w-3 h-3" />
                      </button>
                    )}

                    {/* Redo Section Button */}
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        onRedoChunk?.(cIdx, e.altKey);
                      }}
                      className="p-1.5 rounded bg-script-card/90 border border-script-border text-slate-300 hover:text-white hover:bg-slate-700/80 transition-all text-xs"
                      title={narrationOnly ? 'Regenerate audio' : 'Redo section (Regenerates AI dramatization & audio). Alt-click to redo TTS only.'}
                    >
                      <RotateCcw className="w-3 h-3" />
                    </button>

                    {/* Play / Stop Button */}
                    {chunk.status === 'generating_dramatist' || chunk.status === 'generating_tts' ? (
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          onCancelChunk?.(cIdx);
                        }}
                        className="px-2.5 py-1 rounded text-xs flex items-center space-x-1 bg-amber-600/90 hover:bg-rose-600 text-white transition-all group/stop"
                        title="Click to cancel generation"
                      >
                        <Loader2 className="w-3 h-3 animate-spin group-hover/stop:hidden" />
                        <Square className="w-3 h-3 fill-current hidden group-hover/stop:block" />
                        <span>{chunk.status === 'generating_dramatist' ? 'Dramatizing...' : 'Synthesizing...'}</span>
                      </button>
                    ) : (
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          if (onPlayChunk) {
                            onPlayChunk(cIdx);
                          } else {
                            onSelectChunk(cIdx);
                          }
                        }}
                        className={`px-2 py-1 rounded text-xs flex items-center space-x-1 transition-all ${
                          (playingChunkIndex !== undefined && playingChunkIndex !== null ? cIdx === playingChunkIndex : isActive) && isPlaying
                            ? 'bg-blue-600 text-white'
                            : isActive
                            ? 'bg-blue-600/80 text-white hover:bg-blue-600'
                            : 'bg-script-card border border-script-border text-slate-300 hover:text-white'
                        }`}
                        title="Play this scene"
                      >
                        <Play className="w-3 h-3 fill-current" />
                        <span>
                          {(playingChunkIndex !== undefined && playingChunkIndex !== null ? cIdx === playingChunkIndex : isActive) && isPlaying
                            ? 'Playing'
                            : 'Play'}
                        </span>
                      </button>
                    )}
                  </div>

                  {showCostEstimates && (
                    <div
                      className={`text-[10px] font-mono transition-opacity text-slate-400 bg-script-panel/90 border border-script-border/80 px-1.5 py-0.5 rounded shadow-sm select-none pointer-events-auto ${
                        isActive
                          ? 'opacity-100 text-slate-300 border-blue-500/40 bg-blue-950/20'
                          : 'opacity-70 group-hover:opacity-100'
                      }`}
                      title={`Estimated generation cost: ${chunkCost.formatted} (Dramatist: ${chunkCost.currencySymbol}${chunkCost.llm.toFixed(4)}, TTS Speech: ${chunkCost.currencySymbol}${chunkCost.tts.toFixed(4)})`}
                    >
                      ~{chunkCost.formatted}
                    </div>
                  )}
                </div>

                {showDramatizedView && chunk.dramatistText ? (
                  /* Dramatized TTS View */
                  <div className="text-sm font-sans text-slate-300 whitespace-pre-wrap leading-relaxed">
                    <div className="text-xs text-purple-400 font-mono mb-3 uppercase tracking-wider flex items-center space-x-1">
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>Gemini TTS Audio Script</span>
                    </div>
                    {chunk.dramatistText}
                  </div>
                ) : (
                  /* Original Screenplay View */
                  <div>
                    {chunk.elements.map((el: ScreenplayElement, elIdx: number) => {
                      if (narrationOnly) {
                        return el.sectionHeading
                          ? <h3 key={elIdx} className="mb-3 mt-4 text-base font-semibold text-slate-100">{el.clean}</h3>
                          : <p key={elIdx} className="mb-3 whitespace-pre-wrap break-words text-sm leading-relaxed text-slate-200">{el.clean}</p>;
                      }
                      switch (el.type) {
                        case 'SCENE_HEADING':
                          return (
                            <div key={elIdx} className="screenplay-slugline">
                              {el.clean || el.raw}
                            </div>
                          );
                        case 'ACTION':
                          return (
                            <div key={elIdx} className="screenplay-action">
                              {el.clean || el.raw}
                            </div>
                          );
                        case 'CHARACTER':
                          return (
                            <div key={elIdx} className="screenplay-character">
                              {el.clean || el.raw}
                            </div>
                          );
                        case 'PARENTHETICAL':
                          return (
                            <div key={elIdx} className="screenplay-parenthetical">
                              {el.clean || el.raw}
                            </div>
                          );
                        case 'DIALOGUE':
                          return (
                            <div key={elIdx} className="screenplay-dialogue">
                              {el.clean || el.raw}
                            </div>
                          );
                        case 'TRANSITION':
                          return (
                            <div key={elIdx} className="screenplay-transition">
                              {el.clean || el.raw}
                            </div>
                          );
                        case 'TITLE':
                          return (
                            <div key={elIdx} className="text-center font-bold text-lg mb-8 uppercase text-slate-100 tracking-wider">
                              {el.clean || el.raw}
                            </div>
                          );
                        default:
                          return (
                            <div key={elIdx} className="screenplay-action">
                              {el.clean || el.raw}
                            </div>
                          );
                      }
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </main>
  );
};
