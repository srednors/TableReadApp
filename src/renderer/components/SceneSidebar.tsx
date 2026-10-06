import React, { useState } from 'react';
import { ScreenplayChunk } from '../types/screenplay';
import {
  Volume2,
  CheckCircle2,
  Loader2,
  AlertCircle,
  Search,
  Layers
} from 'lucide-react';

interface SceneSidebarProps {
  chunks: ScreenplayChunk[];
  activeChunkIndex: number;
  isPlaying: boolean;
  onSelectChunk: (index: number) => void;
}

export const SceneSidebar: React.FC<SceneSidebarProps> = ({
  chunks,
  activeChunkIndex,
  isPlaying,
  onSelectChunk
}) => {
  const [filterText, setFilterText] = useState('');

  const filteredChunks = chunks.filter((c) =>
    c.title.toLowerCase().includes(filterText.toLowerCase()) ||
    c.slugline.toLowerCase().includes(filterText.toLowerCase())
  );

  return (
    <aside className="w-80 border-r border-script-border bg-script-panel flex flex-col shrink-0 select-none overflow-hidden">
      {/* Search & Header */}
      <div className="p-3 border-b border-script-border flex flex-col space-y-2">
        <div className="flex items-center justify-between">
          <div className="flex items-center space-x-1.5 text-xs font-semibold uppercase tracking-wider text-script-muted">
            <Layers className="w-3.5 h-3.5" />
            <span>Scenes & Audio Chunks</span>
          </div>
          <span className="text-[11px] text-slate-400 bg-script-card px-1.5 py-0.5 rounded border border-script-border font-mono">
            {chunks.length} {chunks.length === 1 ? 'part' : 'parts'}
          </span>
        </div>

        <div className="relative">
          <Search className="w-3.5 h-3.5 absolute left-2.5 top-2.5 text-slate-400" />
          <input
            type="text"
            placeholder="Filter scenes..."
            value={filterText}
            onChange={(e) => setFilterText(e.target.value)}
            className="w-full bg-script-bg border border-script-border rounded-md pl-8 pr-2 py-1.5 text-xs text-slate-200 placeholder-slate-500 focus:outline-none focus:border-blue-500 transition-colors"
          />
        </div>
      </div>

      {/* Chunks List */}
      <div className="flex-1 overflow-y-auto divide-y divide-script-border/40 p-2 space-y-1">
        {filteredChunks.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-500 italic">
            {chunks.length === 0 ? 'No scenes loaded yet.' : 'No matching scenes found.'}
          </div>
        ) : (
          filteredChunks.map((chunk) => {
            const isActive = chunk.chunkIndex === activeChunkIndex;
            const isChunkPlaying = isActive && isPlaying;

            return (
              <div
                key={chunk.id}
                onClick={() => onSelectChunk(chunk.chunkIndex)}
                className={`p-2.5 rounded-lg cursor-pointer transition-all flex items-start space-x-3 text-left ${
                  isActive
                    ? 'bg-blue-950/40 border border-blue-600/50 text-white shadow-sm'
                    : 'hover:bg-script-card text-slate-300 border border-transparent'
                }`}
              >
                {/* Status Indicator Icon */}
                <div className="mt-0.5 shrink-0">
                  {isChunkPlaying ? (
                    <div className="w-4 h-4 rounded-full bg-blue-500 flex items-center justify-center animate-pulse">
                      <Volume2 className="w-3 h-3 text-white" />
                    </div>
                  ) : chunk.status === 'generating_dramatist' || chunk.status === 'generating_tts' ? (
                    <Loader2 className="w-4 h-4 text-blue-400 animate-spin" />
                  ) : chunk.status === 'cached' ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                  ) : chunk.status === 'error' ? (
                    <AlertCircle className="w-4 h-4 text-rose-400" />
                  ) : (
                    <div className="w-4 h-4 rounded-full border border-slate-600 bg-script-bg/50" />
                  )}
                </div>

                {/* Details */}
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold truncate text-slate-200">
                      {chunk.title}
                    </span>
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
                        : 'On Demand'}
                    </span>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>
    </aside>
  );
};
