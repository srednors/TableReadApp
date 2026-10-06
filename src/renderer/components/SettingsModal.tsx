import React, { useState, useEffect } from 'react';
import {
  X,
  Settings,
  Key,
  Cpu,
  Sparkles,
  Volume2,
  Trash2,
  FolderSync,
  RotateCcw,
  CheckCircle2
} from 'lucide-react';
import { AppConfig } from '../types/screenplay';
import { DEFAULT_DRAMATIST_PROMPT, DEFAULT_TTS_PERFORMANCE_PROMPT } from '../../main/services/configStore';

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  config: AppConfig;
  onSaveConfig: (updates: Partial<AppConfig>) => Promise<void>;
  authStatus: { isAuthenticated: boolean; hasCredentialsConfig: boolean; source: string };
  onPickCredentials: () => Promise<void>;
  onClearCache: () => Promise<void>;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  isOpen,
  onClose,
  config,
  onSaveConfig,
  authStatus,
  onPickCredentials,
  onClearCache
}) => {
  const [apiKey, setApiKey] = useState(config.geminiApiKey || '');
  const [dramatistModel, setDramatistModel] = useState(config.dramatistModel || 'gemini-3.8-flash');
  const [ttsModel, setTtsModel] = useState(config.ttsModel || 'gemini-3.8-flash-tts');
  const [dramatistPrompt, setDramatistPrompt] = useState(
    config.dramatistSystemPrompt || DEFAULT_DRAMATIST_PROMPT
  );
  const [ttsPrompt, setTtsPrompt] = useState(
    config.ttsPerformancePrompt || DEFAULT_TTS_PERFORMANCE_PROMPT
  );
  const [cacheStats, setCacheStats] = useState<{ count: number; totalSizeBytes: number }>({
    count: 0,
    totalSizeBytes: 0
  });
  const [isSavedToast, setIsSavedToast] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setApiKey(config.geminiApiKey || '');
      setDramatistModel(config.dramatistModel || 'gemini-3.8-flash');
      setTtsModel(config.ttsModel || 'gemini-3.8-flash-tts');
      setDramatistPrompt(config.dramatistSystemPrompt || DEFAULT_DRAMATIST_PROMPT);
      setTtsPrompt(config.ttsPerformancePrompt || DEFAULT_TTS_PERFORMANCE_PROMPT);
      loadCacheStats();
    }
  }, [isOpen, config]);

  const loadCacheStats = async () => {
    try {
      const stats = await window.electronAPI.getCacheStats();
      setCacheStats(stats);
    } catch {
      // ignore
    }
  };

  const handleSave = async () => {
    await onSaveConfig({
      geminiApiKey: apiKey.trim(),
      dramatistModel,
      ttsModel,
      dramatistSystemPrompt: dramatistPrompt.trim(),
      ttsPerformancePrompt: ttsPrompt.trim()
    });
    setIsSavedToast(true);
    setTimeout(() => {
      setIsSavedToast(false);
      onClose();
    }, 600);
  };

  const handleResetDramatistPrompt = () => {
    setDramatistPrompt(DEFAULT_DRAMATIST_PROMPT);
  };

  const handleResetTtsPrompt = () => {
    setTtsPrompt(DEFAULT_TTS_PERFORMANCE_PROMPT);
  };

  const handleClearCacheClick = async () => {
    if (confirm('Are you sure you want to clear all locally cached audio files?')) {
      await onClearCache();
      await loadCacheStats();
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-script-panel border border-script-border rounded-xl w-full max-w-3xl shadow-2xl flex flex-col max-h-[90vh] overflow-hidden animate-in fade-in zoom-in-95 duration-150">
        {/* Header */}
        <div className="p-4 border-b border-script-border flex items-center justify-between">
          <div className="flex items-center space-x-2">
            <Settings className="w-5 h-5 text-blue-400" />
            <h2 className="text-base font-bold text-white">App Settings & Custom Prompts</h2>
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
          {/* Gemini API Key */}
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-slate-300 uppercase tracking-wider flex items-center space-x-1.5">
              <Key className="w-3.5 h-3.5 text-blue-400" />
              <span>Google Gemini API Key (Google AI Studio)</span>
            </label>
            <input
              type="password"
              placeholder="Paste your API key here..."
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              className="w-full bg-script-bg border border-script-border rounded-md px-3 py-2 text-xs font-mono text-slate-200 focus:outline-none focus:border-blue-500"
            />
            <p className="text-[11px] text-script-muted">
              Keys from Google AI Studio linked to your Google AI Pro account use your subscription baseline quotas for both LLM rewriting and Gemini 3.8 Flash TTS.
            </p>
          </div>

          {/* Model Selections */}
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-300 uppercase tracking-wider flex items-center space-x-1.5">
                <Sparkles className="w-3.5 h-3.5 text-purple-400" />
                <span>Dramatist LLM Model</span>
              </label>
              <select
                value={dramatistModel}
                onChange={(e) => setDramatistModel(e.target.value)}
                className="w-full bg-script-bg border border-script-border rounded-md px-3 py-2 text-xs text-slate-200 focus:outline-none focus:border-blue-500"
              >
                <option value="gemini-3.8-flash">gemini-3.8-flash (Recommended)</option>
                <option value="gemini-2.5-flash">gemini-2.5-flash</option>
              </select>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-300 uppercase tracking-wider flex items-center space-x-1.5">
                <Volume2 className="w-3.5 h-3.5 text-blue-400" />
                <span>Text-to-Speech Engine</span>
              </label>
              <select
                value={ttsModel}
                onChange={(e) => setTtsModel(e.target.value)}
                className="w-full bg-script-bg border border-script-border rounded-md px-3 py-2 text-xs text-slate-200 focus:outline-none focus:border-blue-500"
              >
                <option value="gemini-3.8-flash-tts">Gemini 3.8 Flash TTS (Highest Quality)</option>
                <option value="gemini-3.8-flash-lite-tts">Gemini 3.8 Flash-Lite TTS (Fast/Light)</option>
              </select>
            </div>
          </div>

          {/* Custom Dramatist System Prompt */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label className="text-xs font-semibold text-slate-300 uppercase tracking-wider flex items-center space-x-1.5">
                <Sparkles className="w-3.5 h-3.5 text-purple-400" />
                <span>Custom Dramatist System Prompt</span>
              </label>
              <button
                type="button"
                onClick={handleResetDramatistPrompt}
                className="text-[11px] text-script-muted hover:text-slate-200 flex items-center space-x-1 transition-colors"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Reset to Default</span>
              </button>
            </div>
            <textarea
              rows={6}
              value={dramatistPrompt}
              onChange={(e) => setDramatistPrompt(e.target.value)}
              className="w-full bg-script-bg border border-script-border rounded-md p-3 text-xs font-mono text-slate-200 focus:outline-none focus:border-blue-500 resize-y leading-relaxed"
            />
            <p className="text-[11px] text-script-muted">
              Guides the LLM on rewriting script conventions, omitting redundant attributions, and injecting emotional vocal tags (&lt;laugh&gt;, &lt;sigh&gt;, &lt;pause&gt;).
            </p>
          </div>

          {/* Custom TTS Performance Note */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label className="text-xs font-semibold text-slate-300 uppercase tracking-wider flex items-center space-x-1.5">
                <Volume2 className="w-3.5 h-3.5 text-blue-400" />
                <span>Custom TTS Performance Note (systemInstruction)</span>
              </label>
              <button
                type="button"
                onClick={handleResetTtsPrompt}
                className="text-[11px] text-script-muted hover:text-slate-200 flex items-center space-x-1 transition-colors"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Reset to Default</span>
              </button>
            </div>
            <textarea
              rows={3}
              value={ttsPrompt}
              onChange={(e) => setTtsPrompt(e.target.value)}
              className="w-full bg-script-bg border border-script-border rounded-md p-3 text-xs font-mono text-slate-200 focus:outline-none focus:border-blue-500 resize-y leading-relaxed"
            />
            <p className="text-[11px] text-script-muted">
              Passed directly to Gemini 3.8 TTS as overall acting direction (e.g. dramatic gravity, dry comedic delivery, whispery tension).
            </p>
          </div>

          {/* Google OAuth & Cache Maintenance */}
          <div className="border-t border-script-border pt-4 grid grid-cols-2 gap-4">
            {/* Google OAuth */}
            <div className="bg-script-card/50 border border-script-border rounded-lg p-3 space-y-2">
              <div className="text-xs font-semibold text-slate-300 uppercase tracking-wider flex items-center space-x-1.5">
                <FolderSync className="w-3.5 h-3.5 text-emerald-400" />
                <span>Google OAuth Status</span>
              </div>
              <div className="text-xs text-slate-400">
                {authStatus.source}
              </div>
              <button
                type="button"
                onClick={onPickCredentials}
                className="text-xs text-blue-400 hover:text-blue-300 underline block"
              >
                Change credentials.json...
              </button>
            </div>

            {/* Disk Cache */}
            <div className="bg-script-card/50 border border-script-border rounded-lg p-3 space-y-2">
              <div className="text-xs font-semibold text-slate-300 uppercase tracking-wider flex items-center space-x-1.5">
                <Trash2 className="w-3.5 h-3.5 text-rose-400" />
                <span>Audio Disk Cache</span>
              </div>
              <div className="text-xs text-slate-400">
                {cacheStats.count} audio files ({Math.round(cacheStats.totalSizeBytes / (1024 * 1024))} MB)
              </div>
              <button
                type="button"
                onClick={handleClearCacheClick}
                className="text-xs text-rose-400 hover:text-rose-300 underline block"
              >
                Clear all cached audio
              </button>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="p-4 border-t border-script-border bg-script-card/50 flex items-center justify-between">
          <div className="flex items-center space-x-2">
            {isSavedToast && (
              <span className="flex items-center text-xs text-emerald-400">
                <CheckCircle2 className="w-4 h-4 mr-1" />
                Settings saved!
              </span>
            )}
          </div>
          <div className="flex items-center space-x-2">
            <button
              onClick={onClose}
              className="px-4 py-2 rounded-md bg-script-card hover:bg-slate-700 text-slate-300 text-xs font-semibold border border-script-border transition-colors"
            >
              Cancel
            </button>
            <button
              onClick={handleSave}
              className="px-4 py-2 rounded-md bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold shadow-sm transition-colors"
            >
              Save Settings
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
