import React from 'react';
import { X, Users, Wand2, Mic } from 'lucide-react';
import { VoiceOption } from '../types/screenplay';

interface VoiceCastingModalProps {
  isOpen: boolean;
  onClose: () => void;
  characters: string[];
  voices: VoiceOption[];
  narratorVoice: string;
  onChangeNarratorVoice: (voice: string) => void;
  voiceAssignments: Record<string, string>;
  onAssignVoice: (char: string, voice: string) => void;
  onAutoCast: () => void;
  singleNarratorMode: boolean;
  onToggleSingleNarratorMode: () => void;
}

export const VoiceCastingModal: React.FC<VoiceCastingModalProps> = ({
  isOpen,
  onClose,
  characters,
  voices,
  narratorVoice,
  onChangeNarratorVoice,
  voiceAssignments,
  onAssignVoice,
  onAutoCast,
  singleNarratorMode,
  onToggleSingleNarratorMode
}) => {
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-script-panel border border-script-border rounded-xl w-full max-w-2xl shadow-2xl flex flex-col max-h-[85vh] overflow-hidden animate-in fade-in zoom-in-95 duration-150">
        {/* Header */}
        <div className="p-4 border-b border-script-border flex items-center justify-between">
          <div className="flex items-center space-x-2">
            <Users className="w-5 h-5 text-blue-400" />
            <h2 className="text-base font-bold text-white">Cast & Voice Assignments</h2>
          </div>
          <button
            onClick={onClose}
            className="p-1 text-slate-400 hover:text-white rounded-md hover:bg-script-card transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content */}
        <div className="p-6 overflow-y-auto space-y-6">
          {/* Mode Switch */}
          <div className="bg-script-card border border-script-border rounded-lg p-4 flex items-center justify-between">
            <div>
              <div className="text-sm font-semibold text-white">Single Narrator Mode</div>
              <div className="text-xs text-script-muted mt-0.5">
                One voice reads everything (audiobook style), rather than multi-speaker cast
              </div>
            </div>
            <button
              onClick={onToggleSingleNarratorMode}
              className={`w-12 h-6 rounded-full transition-colors relative ${
                singleNarratorMode ? 'bg-blue-600' : 'bg-slate-700'
              }`}
            >
              <div
                className={`w-4 h-4 rounded-full bg-white transition-transform absolute top-1 ${
                  singleNarratorMode ? 'left-7' : 'left-1'
                }`}
              />
            </button>
          </div>

          {/* Narrator Voice */}
          <div className="space-y-2">
            <label className="text-xs font-semibold text-slate-300 uppercase tracking-wider flex items-center space-x-1.5">
              <Mic className="w-3.5 h-3.5 text-blue-400" />
              <span>Narrator Voice (Action & Descriptions)</span>
            </label>
            <select
              value={narratorVoice}
              onChange={(e) => onChangeNarratorVoice(e.target.value)}
              className="w-full bg-script-bg border border-script-border rounded-md px-3 py-2 text-sm text-slate-200 focus:outline-none focus:border-blue-500"
            >
              {voices.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name} ({v.gender}, {v.description})
                </option>
              ))}
            </select>
          </div>

          {/* Character Voices Matrix */}
          {!singleNarratorMode && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <label className="text-xs font-semibold text-slate-300 uppercase tracking-wider">
                  Character Cast ({characters.length} detected)
                </label>
                <button
                  onClick={onAutoCast}
                  className="flex items-center space-x-1 px-2.5 py-1 text-xs font-medium rounded-md bg-blue-600/20 text-blue-300 border border-blue-500/30 hover:bg-blue-600/30 transition-colors"
                >
                  <Wand2 className="w-3 h-3" />
                  <span>Auto-Assign Voices</span>
                </button>
              </div>

              {characters.length === 0 ? (
                <div className="p-4 rounded border border-dashed border-script-border text-center text-xs text-slate-500 italic">
                  No character dialogue detected in the current script yet.
                </div>
              ) : (
                <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                  {characters.map((char) => {
                    const assigned = voiceAssignments[char] || narratorVoice;

                    return (
                      <div
                        key={char}
                        className="flex items-center justify-between p-2.5 rounded-md bg-script-card/60 border border-script-border"
                      >
                        <span className="text-xs font-bold text-slate-200 tracking-wide uppercase">
                          {char}
                        </span>

                        <select
                          value={assigned}
                          onChange={(e) => onAssignVoice(char, e.target.value)}
                          className="bg-script-bg border border-script-border rounded px-2.5 py-1 text-xs text-slate-200 focus:outline-none focus:border-blue-500"
                        >
                          {voices.map((v) => (
                            <option key={v.id} value={v.id}>
                              {v.name} ({v.gender})
                            </option>
                          ))}
                        </select>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="p-4 border-t border-script-border bg-script-card/50 flex justify-end">
          <button
            onClick={onClose}
            className="px-4 py-2 rounded-md bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold shadow-sm transition-colors"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
