import React, { useEffect, useRef } from 'react';
import { ScreenplayChunk, ScreenplayElement } from '../types/screenplay';
import { Play, Sparkles } from 'lucide-react';

interface ScriptReaderProps {
  chunks: ScreenplayChunk[];
  activeChunkIndex: number;
  onSelectChunk: (index: number) => void;
  showDramatizedView: boolean;
  onToggleDramatizedView: () => void;
}

export const ScriptReader: React.FC<ScriptReaderProps> = ({
  chunks,
  activeChunkIndex,
  onSelectChunk,
  showDramatizedView,
  onToggleDramatizedView
}) => {
  const activeChunkRef = useRef<HTMLDivElement | null>(null);

  // Auto-scroll active chunk into view
  useEffect(() => {
    if (activeChunkRef.current) {
      activeChunkRef.current.scrollIntoView({
        behavior: 'smooth',
        block: 'center'
      });
    }
  }, [activeChunkIndex]);

  if (chunks.length === 0) {
    return (
      <main className="flex-1 flex flex-col items-center justify-center p-8 text-center bg-script-bg">
        <div className="max-w-md p-8 rounded-2xl border border-script-border bg-script-panel shadow-xl flex flex-col items-center">
          <span className="text-4xl mb-3">🎬</span>
          <h2 className="text-lg font-bold text-white mb-2">No Screenplay Loaded</h2>
          <p className="text-xs text-slate-400 mb-6 leading-relaxed">
            Open a screenplay from your Google Drive or load the built-in sample script to begin listening with Gemini 3.8 Flash TTS.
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
          <span>Active Chunk:</span>
          <span className="font-semibold text-slate-200">
            {chunks[activeChunkIndex]?.title || 'None'}
          </span>
        </div>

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
      </div>

      {/* Script Page View */}
      <div className="flex-1 overflow-y-auto px-6 py-8 flex justify-center">
        <div className="w-full max-w-3xl bg-script-paperDark border border-script-border/80 rounded-xl p-10 shadow-2xl screenplay-container select-text">
          {chunks.map((chunk, cIdx) => {
            const isActive = cIdx === activeChunkIndex;

            return (
              <div
                key={chunk.id}
                ref={isActive ? activeChunkRef : null}
                onClick={() => onSelectChunk(cIdx)}
                className={`group relative p-6 -mx-6 rounded-xl transition-all mb-8 cursor-pointer ${
                  isActive
                    ? 'bg-blue-950/20 ring-1 ring-blue-500/40 shadow-inner'
                    : 'hover:bg-slate-900/30'
                }`}
              >
                {/* Play button overlay on hover */}
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    onSelectChunk(cIdx);
                  }}
                  className={`absolute right-4 top-4 px-2 py-1 rounded text-xs flex items-center space-x-1 transition-opacity ${
                    isActive
                      ? 'opacity-100 bg-blue-600 text-white'
                      : 'opacity-0 group-hover:opacity-100 bg-script-card border border-script-border text-slate-300 hover:text-white'
                  }`}
                  title="Play this scene"
                >
                  <Play className="w-3 h-3 fill-current" />
                  <span>{isActive ? 'Active' : 'Play'}</span>
                </button>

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
