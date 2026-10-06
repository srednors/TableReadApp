import React from 'react';
import {
  Play,
  Pause,
  SkipBack,
  SkipForward,
  RotateCcw,
  RotateCw,
  Volume2,
  VolumeX,
  FastForward,
  Check,
  Loader2
} from 'lucide-react';
import { ScreenplayChunk } from '../types/screenplay';

interface AudioPlayerBarProps {
  currentChunk: ScreenplayChunk | null;
  isPlaying: boolean;
  isLoading: boolean;
  currentTime: number;
  duration: number;
  playbackSpeed: number;
  volume: number;
  isMuted: boolean;
  autoAdvance: boolean;
  isLookaheadBuffering: boolean;
  lookaheadReady: boolean;
  onPlayPause: () => void;
  onSeek: (time: number) => void;
  onSkipBack10: () => void;
  onSkipForward10: () => void;
  onPrevChunk: () => void;
  onNextChunk: () => void;
  onChangeSpeed: (speed: number) => void;
  onChangeVolume: (vol: number) => void;
  onToggleMute: () => void;
  onToggleAutoAdvance: () => void;
}

function formatTime(seconds: number): string {
  if (isNaN(seconds) || seconds < 0) return '0:00';
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${mins}:${secs < 10 ? '0' : ''}${secs}`;
}

export const AudioPlayerBar: React.FC<AudioPlayerBarProps> = ({
  currentChunk,
  isPlaying,
  isLoading,
  currentTime,
  duration,
  playbackSpeed,
  volume,
  isMuted,
  autoAdvance,
  isLookaheadBuffering,
  lookaheadReady,
  onPlayPause,
  onSeek,
  onSkipBack10,
  onSkipForward10,
  onPrevChunk,
  onNextChunk,
  onChangeSpeed,
  onChangeVolume,
  onToggleMute,
  onToggleAutoAdvance
}) => {
  const speeds = [0.8, 1.0, 1.25, 1.5];

  return (
    <footer className="h-20 border-t border-script-border bg-script-panel px-6 flex items-center justify-between shrink-0 select-none z-20">
      {/* Left: Active Chunk Info */}
      <div className="w-1/4 flex flex-col justify-center min-w-0 pr-4">
        {currentChunk ? (
          <>
            <div className="text-xs font-bold text-white truncate">
              {currentChunk.title}
            </div>
            <div className="flex items-center space-x-2 mt-1">
              <span className="text-[11px] text-script-muted">
                {currentChunk.charCount.toLocaleString()} chars
              </span>
              {lookaheadReady && (
                <span className="text-[10px] text-emerald-400 bg-emerald-950/40 border border-emerald-800/40 px-1.5 py-0.2 rounded-full flex items-center">
                  <Check className="w-2.5 h-2.5 mr-0.5" />
                  Next Ready
                </span>
              )}
              {isLookaheadBuffering && (
                <span className="text-[10px] text-blue-400 bg-blue-950/40 border border-blue-800/40 px-1.5 py-0.2 rounded-full flex items-center">
                  <Loader2 className="w-2.5 h-2.5 mr-0.5 animate-spin" />
                  Buffering Next...
                </span>
              )}
            </div>
          </>
        ) : (
          <div className="text-xs text-slate-500 italic">No audio loaded</div>
        )}
      </div>

      {/* Center: Playback Controls & Scrubber */}
      <div className="w-2/4 flex flex-col items-center justify-center max-w-xl">
        {/* Buttons */}
        <div className="flex items-center space-x-4 mb-1.5">
          <button
            onClick={onPrevChunk}
            disabled={!currentChunk}
            className="p-1.5 text-slate-400 hover:text-white transition-colors disabled:opacity-40"
            title="Previous scene chunk"
          >
            <SkipBack className="w-4 h-4" />
          </button>

          <button
            onClick={onSkipBack10}
            disabled={!currentChunk}
            className="p-1.5 text-slate-400 hover:text-white transition-colors disabled:opacity-40"
            title="Rewind 10 seconds"
          >
            <RotateCcw className="w-4 h-4" />
          </button>

          <button
            onClick={onPlayPause}
            disabled={!currentChunk}
            className={`w-10 h-10 rounded-full flex items-center justify-center text-white shadow-lg transition-transform active:scale-95 disabled:opacity-50 ${
              isPlaying
                ? 'bg-blue-600 hover:bg-blue-500'
                : 'bg-blue-600 hover:bg-blue-500'
            }`}
            title={isPlaying ? 'Pause' : 'Play'}
          >
            {isLoading ? (
              <Loader2 className="w-5 h-5 animate-spin" />
            ) : isPlaying ? (
              <Pause className="w-5 h-5 fill-current" />
            ) : (
              <Play className="w-5 h-5 fill-current ml-0.5" />
            )}
          </button>

          <button
            onClick={onSkipForward10}
            disabled={!currentChunk}
            className="p-1.5 text-slate-400 hover:text-white transition-colors disabled:opacity-40"
            title="Forward 10 seconds"
          >
            <RotateCw className="w-4 h-4" />
          </button>

          <button
            onClick={onNextChunk}
            disabled={!currentChunk}
            className="p-1.5 text-slate-400 hover:text-white transition-colors disabled:opacity-40"
            title="Next scene chunk"
          >
            <SkipForward className="w-4 h-4" />
          </button>
        </div>

        {/* Scrubber & Timestamps */}
        <div className="w-full flex items-center space-x-3 text-[11px] text-script-muted font-mono">
          <span className="w-9 text-right">{formatTime(currentTime)}</span>
          <input
            type="range"
            min={0}
            max={duration || 100}
            step={0.1}
            value={currentTime}
            onChange={(e) => onSeek(parseFloat(e.target.value))}
            disabled={!currentChunk || duration === 0}
            className="flex-1 h-1.5 bg-script-card rounded-lg appearance-none cursor-pointer accent-blue-500 disabled:opacity-50"
          />
          <span className="w-9">{formatTime(duration)}</span>
        </div>
      </div>

      {/* Right: Secondary Controls (Speed, Volume, Auto-advance) */}
      <div className="w-1/4 flex items-center justify-end space-x-3 pl-4">
        {/* Auto-Advance Toggle */}
        <button
          onClick={onToggleAutoAdvance}
          className={`px-2 py-1 rounded text-[11px] font-medium border transition-colors flex items-center space-x-1 ${
            autoAdvance
              ? 'bg-blue-950/60 border-blue-700/60 text-blue-300'
              : 'bg-script-card border-script-border text-slate-400 hover:text-slate-200'
          }`}
          title="Automatically play the next scene when current one finishes"
        >
          <FastForward className="w-3 h-3" />
          <span>Auto-Advance</span>
        </button>

        {/* Speed Menu */}
        <div className="flex items-center space-x-0.5 bg-script-card border border-script-border rounded p-0.5">
          {speeds.map((s) => (
            <button
              key={s}
              onClick={() => onChangeSpeed(s)}
              className={`px-1.5 py-0.5 text-[10px] rounded font-mono transition-colors ${
                playbackSpeed === s
                  ? 'bg-blue-600 text-white font-bold'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {s}x
            </button>
          ))}
        </div>

        {/* Volume */}
        <div className="flex items-center space-x-1.5">
          <button
            onClick={onToggleMute}
            className="p-1 text-slate-400 hover:text-white transition-colors"
          >
            {isMuted || volume === 0 ? (
              <VolumeX className="w-4 h-4 text-rose-400" />
            ) : (
              <Volume2 className="w-4 h-4" />
            )}
          </button>
          <input
            type="range"
            min={0}
            max={1}
            step={0.05}
            value={isMuted ? 0 : volume}
            onChange={(e) => onChangeVolume(parseFloat(e.target.value))}
            className="w-16 h-1 bg-script-card rounded-lg appearance-none cursor-pointer accent-blue-500"
          />
        </div>
      </div>
    </footer>
  );
};
