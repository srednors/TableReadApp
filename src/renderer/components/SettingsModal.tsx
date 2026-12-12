import React, { useState, useEffect } from 'react';
import {
  X,
  Settings,
  Key,
  Sparkles,
  Volume2,
  Trash2,
  FolderSync,
  RotateCcw,
  FastForward,
  Languages,
  Plus,
  Pencil,
  Mic,
  Undo2,
  History,
  Coins,
  RefreshCw,
  MessageSquareQuote
} from 'lucide-react';
import { AppConfig, CustomVoice, GeminiModelOption } from '../types/screenplay';
import {
  DEFAULT_DRAMATIST_PROMPT,
  DEFAULT_TTS_PERFORMANCE_PROMPT,
  DEFAULT_VOICE_PREVIEW_TEXT,
  GEMINI_PREBUILT_VOICES,
  TTS_LANGUAGE_OPTIONS
} from '../../shared/constants';
import {
  DEFAULT_DRAMATIST_THINKING_LEVEL,
  DRAMATIST_THINKING_OPTIONS,
  type DramatistThinkingLevel
} from '../../shared/dramatistThinking';
import type { LivePricingResult } from '../../shared/livePricing';
import { PRICING_CHECKED_ON } from '../services/costEstimator';
import { bridge } from '../services/desktopBridge';
import { VoicePreviewButton } from './VoicePreviewButton';

const api = typeof window !== 'undefined' && (window as any).desktopAPI ? (window as any).desktopAPI : bridge;

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  onOpenSetup: () => void;
  config: AppConfig;
  onSaveConfig: (updates: Partial<AppConfig>) => Promise<void>;
  authStatus: { isAuthenticated: boolean; hasCredentialsConfig: boolean; source: string; credsPath?: string | null };
  onPickCredentials: () => Promise<void>;
  onLogin?: () => Promise<void>;
  onResetAuth?: () => Promise<void>;
  onClearCache: () => Promise<void>;
  onVoicesChanged?: () => Promise<void>;
  pricingStatus?: LivePricingResult | null;
  onRefreshPricing?: () => Promise<void>;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  isOpen,
  onClose,
  onOpenSetup,
  config,
  onSaveConfig,
  authStatus,
  onPickCredentials,
  onLogin,
  onResetAuth,
  onClearCache,
  onVoicesChanged,
  pricingStatus,
  onRefreshPricing
}) => {
  const [apiKey, setApiKey] = useState(config.geminiApiKey || '');
  const [dramatistModel, setDramatistModel] = useState(config.dramatistModel || 'gemini-3.8-flash');
  const [dramatistThinkingLevel, setDramatistThinkingLevel] = useState<DramatistThinkingLevel>(
    config.dramatistThinkingLevel || DEFAULT_DRAMATIST_THINKING_LEVEL
  );
  const [ttsModel, setTtsModel] = useState(config.ttsModel || 'gemini-3.8-flash-tts');
  const [baseLanguage, setBaseLanguage] = useState(config.baseLanguage || 'en-GB');
  const [dramatistPrompt, setDramatistPrompt] = useState(
    config.dramatistSystemPrompt || DEFAULT_DRAMATIST_PROMPT
  );
  const [ttsPrompt, setTtsPrompt] = useState(
    config.ttsPerformancePrompt || DEFAULT_TTS_PERFORMANCE_PROMPT
  );
  const [lookaheadChunks, setLookaheadChunks] = useState(config.lookaheadChunks || 1);
  const [showCostEstimates, setShowCostEstimates] = useState(config.showCostEstimates ?? true);
  const [costCurrency, setCostCurrency] = useState(config.costCurrency || 'GBP');
  const [pricingRefreshing, setPricingRefreshing] = useState(false);
  const [apiKeyTier, setApiKeyTier] = useState<'auto' | 'free' | 'paid'>(config.apiKeyTier || 'auto');
  const [voicePreviewSampleText, setVoicePreviewSampleText] = useState(
    config.voicePreviewSampleText !== undefined ? config.voicePreviewSampleText : DEFAULT_VOICE_PREVIEW_TEXT
  );
  const [dramatistModelOptions, setDramatistModelOptions] = useState<GeminiModelOption[]>([]);
  const [ttsModelOptions, setTtsModelOptions] = useState<GeminiModelOption[]>([]);
  const [modelsSource, setModelsSource] = useState<'api' | 'fallback'>('fallback');
  const [modelsLoading, setModelsLoading] = useState(false);
  const [modelsError, setModelsError] = useState<string | null>(null);
  const [cacheStats, setCacheStats] = useState<{ count: number; totalSizeBytes: number }>({
    count: 0,
    totalSizeBytes: 0
  });
  const [isSavedToast, setIsSavedToast] = useState(false);
  const [isLoggingIn, setIsLoggingIn] = useState(false);

  // Custom Voices State
  const [customVoicesList, setCustomVoicesList] = useState<CustomVoice[]>(config.customVoices || []);
  const [isCreatingVoice, setIsCreatingVoice] = useState(false);
  const [newVoiceName, setNewVoiceName] = useState('');
  const [newVoicePrompt, setNewVoicePrompt] = useState('');
  const [newVoiceBase, setNewVoiceBase] = useState('Puck');
  const [newVoiceLanguage, setNewVoiceLanguage] = useState(config.baseLanguage || 'en-GB');
  const [isSubmittingVoice, setIsSubmittingVoice] = useState(false);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [editingVoiceId, setEditingVoiceId] = useState<string | null>(null);
  const [editingVoiceName, setEditingVoiceName] = useState('');

  // Prompt History & Revert State
  const [promptHistory, setPromptHistory] = useState<
    Array<{ prompt: string; baseVoice: string; languageCode: string; timestamp: number }>
  >([]);
  const [activeHistoryIndex, setActiveHistoryIndex] = useState<number>(-1);

  const recordPromptHistory = () => {
    const trimmed = newVoicePrompt.trim();
    if (!trimmed) return;
    setPromptHistory((prev) => {
      const last = prev[prev.length - 1];
      if (
        !last ||
        last.prompt !== trimmed ||
        last.baseVoice !== newVoiceBase ||
        last.languageCode !== newVoiceLanguage
      ) {
        const next = [
          ...prev,
          {
            prompt: trimmed,
            baseVoice: newVoiceBase,
            languageCode: newVoiceLanguage,
            timestamp: Date.now()
          }
        ];
        setActiveHistoryIndex(next.length - 1);
        return next;
      }
      return prev;
    });
  };

  const handleRevertToPrevious = () => {
    if (promptHistory.length <= 1) return;
    const targetIdx = activeHistoryIndex > 0 ? activeHistoryIndex - 1 : promptHistory.length - 2;
    const target = promptHistory[targetIdx];
    if (target) {
      setNewVoicePrompt(target.prompt);
      setNewVoiceBase(target.baseVoice);
      setNewVoiceLanguage(target.languageCode);
      setActiveHistoryIndex(targetIdx);
      setVoiceError(null);
    }
  };

  const handleSelectHistoryVersion = (index: number) => {
    const target = promptHistory[index];
    if (target) {
      setNewVoicePrompt(target.prompt);
      setNewVoiceBase(target.baseVoice);
      setNewVoiceLanguage(target.languageCode);
      setActiveHistoryIndex(index);
      setVoiceError(null);
    }
  };

  useEffect(() => {
    if (isOpen) {
      setApiKey(config.geminiApiKey || '');
      setDramatistModel(config.dramatistModel || 'gemini-3.8-flash');
      setDramatistThinkingLevel(config.dramatistThinkingLevel || DEFAULT_DRAMATIST_THINKING_LEVEL);
      setTtsModel(config.ttsModel || 'gemini-3.8-flash-tts');
      setBaseLanguage(config.baseLanguage || 'en-GB');
      setDramatistPrompt(config.dramatistSystemPrompt || DEFAULT_DRAMATIST_PROMPT);
      setTtsPrompt(config.ttsPerformancePrompt || DEFAULT_TTS_PERFORMANCE_PROMPT);
      setLookaheadChunks(config.lookaheadChunks || 1);
      setShowCostEstimates(config.showCostEstimates ?? true);
      setCostCurrency(config.costCurrency || 'GBP');
      setApiKeyTier(config.apiKeyTier || 'auto');
      setVoicePreviewSampleText(
        config.voicePreviewSampleText !== undefined
          ? config.voicePreviewSampleText
          : DEFAULT_VOICE_PREVIEW_TEXT
      );
      setCustomVoicesList(config.customVoices || []);
      setNewVoiceLanguage(config.baseLanguage || 'en-GB');
      setIsCreatingVoice(false);
      setEditingVoiceId(null);
      setVoiceError(null);
      setPromptHistory([]);
      setActiveHistoryIndex(-1);
      loadCacheStats();
      loadAvailableModels(config.geminiApiKey || '');
    }
  }, [isOpen, config]);

  const loadAvailableModels = async (keyOverride?: string) => {
    setModelsLoading(true);
    setModelsError(null);
    try {
      const res = await api.listModels(keyOverride !== undefined ? keyOverride : apiKey);
      if (res) {
        setDramatistModelOptions(res.dramatistModels || []);
        setTtsModelOptions(res.ttsModels || []);
        setModelsSource(res.source || 'fallback');
        setModelsError(res.error || null);
      }
    } catch (e: any) {
      setModelsSource('fallback');
      setModelsError(e?.message || 'Could not refresh models');
    } finally {
      setModelsLoading(false);
    }
  };

  const loadCacheStats = async () => {
    try {
      const stats = await api.getCacheStats();
      setCacheStats(stats);
    } catch {
      // ignore
    }
  };

  const handleSave = async () => {
    await onSaveConfig({
      geminiApiKey: apiKey.trim(),
      dramatistModel,
      dramatistThinkingLevel,
      ttsModel,
      baseLanguage,
      dramatistSystemPrompt: dramatistPrompt.trim(),
      ttsPerformancePrompt: ttsPrompt.trim(),
      lookaheadChunks,
      showCostEstimates,
      costCurrency,
      apiKeyTier,
      voicePreviewSampleText: voicePreviewSampleText.trim() || DEFAULT_VOICE_PREVIEW_TEXT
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

  // Create new custom voice from prompt
  const handleCreateVoiceSubmit = async () => {
    if (!newVoiceName.trim()) {
      setVoiceError('Please enter a name for the voice.');
      return;
    }
    if (!newVoicePrompt.trim()) {
      setVoiceError('Please enter a voice prompt describing the vocal persona.');
      return;
    }

    setIsSubmittingVoice(true);
    setVoiceError(null);
    try {
      const created = await api.createVoice({
        name: newVoiceName.trim(),
        prompt: newVoicePrompt.trim(),
        baseVoice: newVoiceBase,
        languageCode: newVoiceLanguage
      });

      const updated = [...customVoicesList, created];
      setCustomVoicesList(updated);
      setIsCreatingVoice(false);
      setNewVoiceName('');
      setNewVoicePrompt('');
      setNewVoiceBase('Puck');
      if (onVoicesChanged) {
        await onVoicesChanged();
      }
    } catch (e: any) {
      setVoiceError(e.message || 'Failed to create voice');
    } finally {
      setIsSubmittingVoice(false);
    }
  };

  // Delete custom voice
  const handleDeleteVoiceClick = async (voiceId: string, name: string) => {
    if (confirm(`Are you sure you want to delete custom voice "${name}"?`)) {
      try {
        await api.deleteVoice(voiceId);
        const updated = customVoicesList.filter((v) => v.id !== voiceId);
        setCustomVoicesList(updated);
        if (onVoicesChanged) {
          await onVoicesChanged();
        }
      } catch (e: any) {
        alert(`Failed to delete voice: ${e.message}`);
      }
    }
  };

  // Rename custom voice
  const handleSaveRename = async (voiceId: string) => {
    if (!editingVoiceName.trim()) return;
    try {
      await api.renameVoice(voiceId, editingVoiceName.trim());
      const updated = customVoicesList.map((v) =>
        v.id === voiceId ? { ...v, name: editingVoiceName.trim() } : v
      );
      setCustomVoicesList(updated);
      setEditingVoiceId(null);
      if (onVoicesChanged) {
        await onVoicesChanged();
      }
    } catch (e: any) {
      alert(`Failed to rename voice: ${e.message}`);
    }
  };

  const handleGoogleLoginClick = async () => {
    if (!onLogin || isLoggingIn) return;
    setIsLoggingIn(true);
    try {
      await onLogin();
    } finally {
      setIsLoggingIn(false);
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
          <button
            type="button"
            onClick={onOpenSetup}
            className="rounded-md bg-script-card px-3 py-2 text-xs font-medium text-slate-200 hover:bg-slate-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-400"
          >
            Open setup guide
          </button>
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
              Gemini API usage is billed through the Google Cloud project that owns this key.
            </p>

            {/* API Key Tier / Plan Selection */}
            <div className="pt-2">
              <div className="bg-script-bg/60 border border-script-border/80 rounded-lg p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-0.5">
                  <div className="text-xs font-semibold text-slate-200 flex items-center space-x-2">
                    <span>API Key Plan / Tier</span>
                    {config.detectedTier && config.detectedTier !== 'unknown' && (
                      <span
                        className={`text-[10px] px-1.5 py-0.5 rounded font-mono font-medium ${
                          config.detectedTier === 'free'
                            ? 'bg-amber-950/60 text-amber-300 border border-amber-800/40'
                            : 'bg-emerald-950/60 text-emerald-300 border border-emerald-800/40'
                        }`}
                      >
                        {config.detectedTier === 'free' ? 'Detected: Free Tier (10 req/day cap)' : 'Detected: Pay-as-you-go'}
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-script-muted leading-relaxed">
                    {apiKeyTier === 'auto'
                      ? 'Auto: Automatically adapts request strategies, 2-speaker synthesis, and lookahead to stay within limits.'
                      : apiKeyTier === 'free'
                      ? 'Free Tier: Operates conservatively (1 request per scene, 2-speaker optimization, protects against 429 quota exhaustion).'
                      : 'Paid Tier: Unlocks higher throughput and aggressive multi-scene pre-buffering.'}
                  </p>
                </div>

                <select
                  value={apiKeyTier}
                  onChange={(e) => setApiKeyTier(e.target.value as 'auto' | 'free' | 'paid')}
                  className="bg-script-card border border-script-border rounded-md px-3 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-blue-500 font-medium shrink-0 self-start sm:self-center"
                >
                  <option value="auto">Auto (Detect from API responses)</option>
                  <option value="free">Free Tier (Conservative, 10 req/day)</option>
                  <option value="paid">Pay-as-you-go / Paid Tier</option>
                </select>
              </div>
            </div>
          </div>

          {/* Model & Language Selections */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="text-[11px] font-medium text-slate-400">
                  Available Gemini Models
                </span>
                {modelsLoading ? (
                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 font-mono">
                    Checking API...
                  </span>
                ) : modelsSource === 'api' ? (
                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-950/60 text-emerald-300 border border-emerald-800/40 font-mono">
                    Live from Gemini API ({dramatistModelOptions.length} text / {ttsModelOptions.length} TTS)
                  </span>
                ) : (
                  <span
                    className="text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-400 border border-slate-700/60 font-mono"
                    title={modelsError || 'Enter a Gemini API key and refresh to load live models'}
                  >
                    Default list{modelsError ? ' (API unavailable)' : ''}
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={() => loadAvailableModels(apiKey)}
                disabled={modelsLoading}
                className="text-[11px] text-blue-400 hover:text-blue-300 disabled:opacity-50 flex items-center gap-1 transition-colors"
                title="Fetch latest available models from the Gemini API"
              >
                <RefreshCw className={`w-3 h-3 ${modelsLoading ? 'animate-spin' : ''}`} />
                <span>Refresh Models</span>
              </button>
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-300 uppercase tracking-wider flex items-center space-x-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-purple-400" />
                  <span>Dramatist Model</span>
                </label>
                <select
                  value={dramatistModel}
                  onChange={(e) => setDramatistModel(e.target.value)}
                  className="w-full bg-script-bg border border-script-border rounded-md px-3 py-2 text-xs text-slate-200 focus:outline-none focus:border-blue-500"
                >
                  {dramatistModel !== 'bypass' &&
                    !dramatistModelOptions.some((m) => m.id === dramatistModel) && (
                      <option value={dramatistModel}>{dramatistModel} (current)</option>
                    )}
                  {dramatistModelOptions.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.displayName !== m.id ? `${m.displayName} (${m.id})` : m.id}
                    </option>
                  ))}
                  <option value="bypass">Direct Script (Bypass LLM, straight to TTS)</option>
                </select>
                {dramatistModel !== 'bypass' && (
                  <select
                    value={dramatistThinkingLevel}
                    onChange={(e) => setDramatistThinkingLevel(e.target.value as DramatistThinkingLevel)}
                    aria-label="Dramatist thinking level"
                    title="Thinking tokens are billed as output and add latency. Applies to Gemini 3 and later."
                    className="w-full bg-script-bg border border-script-border rounded-md px-3 py-2 text-xs text-slate-200 focus:outline-none focus:border-blue-500"
                  >
                    {DRAMATIST_THINKING_OPTIONS.map((opt) => (
                      <option key={opt.id} value={opt.id}>
                        Thinking: {opt.label}
                      </option>
                    ))}
                  </select>
                )}
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-300 uppercase tracking-wider flex items-center space-x-1.5">
                  <Volume2 className="w-3.5 h-3.5 text-blue-400" />
                  <span>TTS Engine</span>
                </label>
                <select
                  value={ttsModel}
                  onChange={(e) => setTtsModel(e.target.value)}
                  className="w-full bg-script-bg border border-script-border rounded-md px-3 py-2 text-xs text-slate-200 focus:outline-none focus:border-blue-500"
                >
                  {!ttsModelOptions.some((m) => m.id === ttsModel) && (
                    <option value={ttsModel}>{ttsModel} (current)</option>
                  )}
                  {ttsModelOptions.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.displayName !== m.id ? `${m.displayName} (${m.id})` : m.id}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-300 uppercase tracking-wider flex items-center space-x-1.5">
                  <Languages className="w-3.5 h-3.5 text-emerald-400" />
                  <span>TTS Base Language</span>
                </label>
                <select
                  value={baseLanguage}
                  onChange={(e) => {
                    setBaseLanguage(e.target.value);
                    setNewVoiceLanguage(e.target.value);
                  }}
                  className="w-full bg-script-bg border border-script-border rounded-md px-3 py-2 text-xs text-slate-200 focus:outline-none focus:border-blue-500"
                >
                  {TTS_LANGUAGE_OPTIONS.map((opt) => (
                    <option key={opt.code} value={opt.code}>
                      {opt.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          {/* Voice Design Studio (Custom Voices from Prompts) */}
          <div className="bg-script-card/40 border border-script-border rounded-xl p-4 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <div className="text-xs font-semibold text-slate-200 uppercase tracking-wider flex items-center space-x-1.5">
                  <Mic className="w-4 h-4 text-purple-400" />
                  <span>Custom Voices (Voice Design Studio)</span>
                </div>
                <p className="text-[11px] text-script-muted mt-0.5">
                  Design bespoke vocal personas and accents from natural-language prompts. Created voices become available in Voice Casting.
                </p>
              </div>

              {!isCreatingVoice && (
                <button
                  type="button"
                  onClick={() => setIsCreatingVoice(true)}
                  className="px-3 py-1.5 rounded-lg bg-purple-600 hover:bg-purple-500 text-white text-xs font-medium transition-colors flex items-center space-x-1.5 shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>New Voice from Prompt</span>
                </button>
              )}
            </div>

            {/* Voice Sample Preview Text */}
            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <label className="text-[11px] font-medium text-slate-300 flex items-center space-x-1.5">
                  <MessageSquareQuote className="w-3.5 h-3.5 text-purple-400" />
                  <span>Voice Sample Preview Text (used by all voice previews)</span>
                </label>
                {voicePreviewSampleText !== DEFAULT_VOICE_PREVIEW_TEXT && (
                  <button
                    type="button"
                    onClick={() => setVoicePreviewSampleText(DEFAULT_VOICE_PREVIEW_TEXT)}
                    className="text-[11px] text-script-muted hover:text-slate-200 flex items-center space-x-1 transition-colors"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>Reset</span>
                  </button>
                )}
              </div>
              <input
                type="text"
                value={voicePreviewSampleText}
                onChange={(e) => setVoicePreviewSampleText(e.target.value)}
                placeholder={DEFAULT_VOICE_PREVIEW_TEXT}
                className="w-full bg-script-bg border border-script-border rounded px-2.5 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-purple-500"
              />
            </div>

            {/* Voice Creation Form */}
            {isCreatingVoice && (
              <div className="bg-script-bg/90 border border-purple-500/40 rounded-lg p-4 space-y-3 animate-in fade-in duration-150">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-bold text-purple-300 uppercase tracking-wider flex items-center space-x-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-purple-400" />
                    <span>Create Custom Voice</span>
                  </h4>
                  <button
                    type="button"
                    onClick={() => {
                      setIsCreatingVoice(false);
                      setVoiceError(null);
                    }}
                    className="text-slate-400 hover:text-slate-200 text-xs"
                  >
                    Cancel
                  </button>
                </div>

                <div className="grid grid-cols-3 gap-3">
                  <div className="col-span-1 space-y-1">
                    <label className="text-[11px] font-medium text-slate-300">Voice Name</label>
                    <input
                      type="text"
                      placeholder="e.g. Lord Harrington"
                      value={newVoiceName}
                      onChange={(e) => setNewVoiceName(e.target.value)}
                      className="w-full bg-script-card border border-script-border rounded px-2.5 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-purple-500"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="text-[11px] font-medium text-slate-300">Base Voice Anchor</label>
                    <div className="flex items-center gap-1.5">
                      <select
                        value={newVoiceBase}
                        onChange={(e) => setNewVoiceBase(e.target.value)}
                        className="w-full bg-script-card border border-script-border rounded px-2.5 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-purple-500"
                      >
                        {GEMINI_PREBUILT_VOICES.map((v) => (
                          <option key={v.id} value={v.id}>
                            {v.name} ({v.gender})
                          </option>
                        ))}
                      </select>
                      <VoicePreviewButton
                        voiceId={newVoiceBase}
                        languageCode={newVoiceLanguage}
                        sampleText={voicePreviewSampleText.trim() || DEFAULT_VOICE_PREVIEW_TEXT}
                        size="xs"
                        variant="secondary"
                        title={`Preview base anchor voice (${newVoiceBase})`}
                      />
                    </div>
                  </div>

                  <div className="space-y-1">
                    <label className="text-[11px] font-medium text-slate-300">Accent / Language</label>
                    <select
                      value={newVoiceLanguage}
                      onChange={(e) => setNewVoiceLanguage(e.target.value)}
                      className="w-full bg-script-card border border-script-border rounded px-2.5 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-purple-500"
                    >
                      {TTS_LANGUAGE_OPTIONS.map((opt) => (
                        <option key={opt.code} value={opt.code}>
                          {opt.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-medium text-slate-300">
                    Voice Prompt (Describe age, timbre, accent, cadence, and vocal quirks)
                  </label>
                  <textarea
                    rows={3}
                    placeholder="e.g. An aristocratic British gentleman in his late 60s with a deep, dry, authoritative Received Pronunciation, speaking with slow deliberate gravitas."
                    value={newVoicePrompt}
                    onChange={(e) => setNewVoicePrompt(e.target.value)}
                    className="w-full bg-script-card border border-script-border rounded p-2 text-xs font-sans text-slate-200 focus:outline-none focus:border-purple-500 leading-relaxed"
                  />
                  {/* Prompt History & Revert Bar */}
                  {promptHistory.length > 1 && (
                    <div className="bg-purple-950/30 border border-purple-800/40 rounded-md p-2 flex items-center justify-between text-xs mt-1.5">
                      <div className="flex items-center gap-1.5 overflow-x-auto pr-2">
                        <History className="w-3.5 h-3.5 text-purple-400 shrink-0" />
                        <span className="text-[11px] font-medium text-purple-200 shrink-0">Tested Versions:</span>
                        <div className="flex items-center gap-1">
                          {promptHistory.map((item, idx) => {
                            const isCurrent =
                              (activeHistoryIndex === -1 && idx === promptHistory.length - 1) ||
                              activeHistoryIndex === idx;
                            return (
                              <button
                                key={idx}
                                type="button"
                                onClick={() => handleSelectHistoryVersion(idx)}
                                className={`px-1.5 py-0.5 rounded text-[10px] font-mono transition-colors ${
                                  isCurrent
                                    ? 'bg-purple-600 text-white font-bold shadow-sm'
                                    : 'bg-slate-800/80 hover:bg-purple-900/60 text-slate-300'
                                }`}
                                title={`Load prompt version ${idx + 1}: "${item.prompt.slice(0, 80)}..."`}
                              >
                                v{idx + 1}
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={handleRevertToPrevious}
                        className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-purple-300 hover:text-purple-200 text-[11px] font-medium flex items-center gap-1 border border-purple-500/30 shrink-0"
                        title="Revert back to earlier prompt"
                      >
                        <Undo2 className="w-3 h-3" />
                        <span>Revert</span>
                      </button>
                    </div>
                  )}
                </div>

                {voiceError && (
                  <p className="text-xs text-rose-400 bg-rose-950/40 border border-rose-800/50 rounded px-2.5 py-1">
                    {voiceError}
                  </p>
                )}

                <div className="flex items-center justify-between pt-1">
                  <VoicePreviewButton
                    prompt={newVoicePrompt}
                    baseVoice={newVoiceBase}
                    languageCode={newVoiceLanguage}
                    sampleText={voicePreviewSampleText.trim() || DEFAULT_VOICE_PREVIEW_TEXT}
                    size="md"
                    variant="secondary"
                    label="Test / Preview Voice"
                    className="border-purple-500/40 text-purple-300 hover:bg-purple-950/40"
                    title="Generate and listen to a sample of this voice prompt"
                    onBeforePlay={recordPromptHistory}
                    onError={(e) => setVoiceError(e.message || 'Failed to preview voice')}
                  />

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setIsCreatingVoice(false);
                        setVoiceError(null);
                        setPromptHistory([]);
                      }}
                      className="px-3 py-1.5 rounded text-xs text-slate-400 hover:text-slate-200 transition-colors"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={isSubmittingVoice || !newVoiceName.trim() || !newVoicePrompt.trim()}
                      onClick={handleCreateVoiceSubmit}
                      className="px-3.5 py-1.5 rounded bg-purple-600 hover:bg-purple-500 disabled:opacity-50 text-white text-xs font-medium transition-colors flex items-center space-x-1.5"
                    >
                      {isSubmittingVoice ? (
                        <span>Creating Voice...</span>
                      ) : (
                        <>
                          <Sparkles className="w-3 h-3" />
                          <span>Save &amp; Create Voice</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* List of Custom Voices */}
            <div className="space-y-2">
              {customVoicesList.length === 0 ? (
                <div className="text-center py-4 border border-dashed border-script-border/80 rounded-lg text-slate-400 text-xs">
                  No custom voices created yet. Click <strong className="text-purple-300">New Voice from Prompt</strong> above to create one.
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-2">
                  {customVoicesList.map((cv) => (
                    <div
                      key={cv.id}
                      className="bg-script-bg/60 border border-script-border rounded-lg p-3 flex items-start justify-between gap-3 group hover:border-slate-600 transition-colors"
                    >
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2">
                          {editingVoiceId === cv.id ? (
                            <div className="flex items-center gap-1.5 flex-1">
                              <input
                                type="text"
                                value={editingVoiceName}
                                onChange={(e) => setEditingVoiceName(e.target.value)}
                                className="bg-script-card border border-purple-500 rounded px-2 py-0.5 text-xs text-white"
                                autoFocus
                              />
                              <button
                                type="button"
                                onClick={() => handleSaveRename(cv.id)}
                                className="px-2 py-0.5 rounded bg-purple-600 text-[11px] text-white"
                              >
                                Save
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingVoiceId(null)}
                                className="px-1.5 py-0.5 text-[11px] text-slate-400 hover:text-white"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <>
                              <span className="font-semibold text-xs text-white flex items-center gap-1.5">
                                <Sparkles className="w-3 h-3 text-purple-400" />
                                {cv.name}
                              </span>
                              <span className="text-[10px] bg-purple-950/60 border border-purple-800/60 text-purple-300 px-1.5 py-0.2 rounded font-mono">
                                {cv.languageCode || 'en-GB'}
                              </span>
                              {cv.baseVoice && (
                                <span className="text-[10px] bg-slate-800 text-slate-400 px-1.5 py-0.2 rounded">
                                  Anchor: {cv.baseVoice}
                                </span>
                              )}
                            </>
                          )}
                        </div>
                        <p className="text-[11px] text-slate-300 mt-1 italic line-clamp-2">
                          "{cv.prompt}"
                        </p>
                      </div>

                      <div className="flex items-center gap-1 shrink-0 pt-0.5">
                        <VoicePreviewButton
                          voiceId={cv.id}
                          prompt={cv.prompt}
                          baseVoice={cv.baseVoice}
                          languageCode={cv.languageCode}
                          sampleText={voicePreviewSampleText.trim() || DEFAULT_VOICE_PREVIEW_TEXT}
                          size="xs"
                          variant="ghost"
                          title={`Preview voice "${cv.name}"`}
                        />
                        {editingVoiceId !== cv.id && (
                          <button
                            type="button"
                            onClick={() => {
                              setEditingVoiceId(cv.id);
                              setEditingVoiceName(cv.name);
                            }}
                            className="p-1 rounded text-slate-400 hover:text-slate-200 hover:bg-slate-800 transition-colors"
                            title="Rename Voice"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleDeleteVoiceClick(cv.id, cv.name)}
                          className="p-1 rounded text-slate-400 hover:text-rose-400 hover:bg-rose-950/30 transition-colors"
                          title="Delete Voice"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Lookahead Buffer Depth */}
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-slate-300 uppercase tracking-wider flex items-center space-x-1.5">
              <FastForward className="w-3.5 h-3.5 text-blue-400" />
              <span>Lookahead Pre-Buffering Depth (When Auto-Advance is On)</span>
            </label>
            <select
              value={lookaheadChunks}
              onChange={(e) => setLookaheadChunks(parseInt(e.target.value, 10))}
              className="w-full bg-script-bg border border-script-border rounded-md px-3 py-2 text-xs text-slate-200 focus:outline-none focus:border-blue-500"
            >
              <option value={1}>1 Section Ahead (Recommended for Gemini Tier 1)</option>
              <option value={2}>2 Sections Ahead (Paced Pre-buffering)</option>
              <option value={3}>3 Sections Ahead (Paced, Capped at 2 on Tier 1)</option>
            </select>
            <p className="text-[11px] text-script-muted">
              Controls how many sections ahead TableRead silently dramatizes and synthesizes while playing. Background requests are automatically spaced and rate-limit retried to stay within Gemini Tier 1 limits.
            </p>
          </div>

          {/* API Cost Estimation Display */}
          <div className="bg-script-card/40 border border-script-border rounded-xl p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <div className="text-xs font-semibold text-slate-200 uppercase tracking-wider flex items-center space-x-1.5">
                  <Coins className="w-4 h-4 text-amber-400" />
                  <span>API Cost Estimation (Commercial Equivalent)</span>
                </div>
                <p className="text-[11px] text-script-muted mt-0.5">
                  Display estimated generation costs per section and for the whole script (calculated regardless of free tier).
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowCostEstimates(!showCostEstimates)}
                className={`w-12 h-6 rounded-full transition-colors relative shrink-0 ${
                  showCostEstimates ? 'bg-amber-600' : 'bg-slate-700'
                }`}
              >
                <div
                  className={`w-4 h-4 rounded-full bg-white transition-transform absolute top-1 ${
                    showCostEstimates ? 'left-7' : 'left-1'
                  }`}
                />
              </button>
            </div>

            {showCostEstimates && (
              <div className="flex items-center space-x-3 pt-2 border-t border-script-border/50">
                <label className="text-[11px] font-medium text-slate-300">Cost Currency:</label>
                <select
                  value={costCurrency}
                  onChange={(e) => setCostCurrency(e.target.value)}
                  className="bg-script-bg border border-script-border rounded px-2.5 py-1 text-xs text-slate-200 focus:outline-none focus:border-amber-500"
                >
                  <option value="GBP">GBP (£ - British Pound, Default)</option>
                  <option value="USD">USD ($ - US Dollar)</option>
                  <option value="EUR">EUR (€ - Euro)</option>
                </select>
              </div>
            )}

            {showCostEstimates && (
              <div className="flex items-center justify-between gap-3 pt-2 border-t border-script-border/50">
                <p className="text-[11px] text-script-muted" role="status">
                  {pricingStatus?.pricing
                    ? `Prices: live from the LiteLLM price list, updated ${new Date(
                        pricingStatus.pricing.fetchedAt
                      ).toLocaleString()}.`
                    : `Prices: built-in table, checked ${PRICING_CHECKED_ON}.`}
                  {pricingStatus?.error && (
                    <span className="text-amber-400"> Last refresh failed: {pricingStatus.error}</span>
                  )}
                </p>
                {onRefreshPricing && (
                  <button
                    type="button"
                    onClick={async () => {
                      setPricingRefreshing(true);
                      try {
                        await onRefreshPricing();
                      } finally {
                        setPricingRefreshing(false);
                      }
                    }}
                    disabled={pricingRefreshing}
                    className="shrink-0 px-2 py-1 rounded text-[11px] flex items-center space-x-1 bg-script-card border border-script-border text-slate-300 hover:text-white disabled:opacity-60 transition-colors"
                  >
                    <RefreshCw className={`w-3 h-3 ${pricingRefreshing ? 'animate-spin' : ''}`} />
                    <span>Refresh Prices</span>
                  </button>
                )}
              </div>
            )}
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
                <span>Custom TTS Performance Note (speechMetadata.style)</span>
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
              Passed directly to Gemini 3.8 Flash TTS as overall acting direction (e.g. dramatic gravity, dry comedic delivery, whispery tension).
            </p>
          </div>

          {/* Google OAuth & Cache Maintenance */}
          <div className="border-t border-script-border pt-4 grid grid-cols-2 gap-4">
            {/* Google OAuth */}
            <div className="bg-script-card/50 border border-script-border rounded-lg p-3 space-y-3">
              <div className="flex items-center justify-between">
                <div className="text-xs font-semibold text-slate-300 uppercase tracking-wider flex items-center space-x-1.5">
                  <FolderSync className="w-3.5 h-3.5 text-blue-400" />
                  <span>Google OAuth Status</span>
                </div>
                {authStatus.isAuthenticated ? (
                  <span className="inline-flex items-center text-[10px] text-emerald-400 bg-emerald-950/40 border border-emerald-800/50 px-2 py-0.5 rounded-full font-medium">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 mr-1.5"></span>
                    Connected
                  </span>
                ) : (
                  <span className="inline-flex items-center text-[10px] text-amber-400 bg-amber-950/40 border border-amber-800/50 px-2 py-0.5 rounded-full font-medium">
                    <span className="w-1.5 h-1.5 rounded-full bg-amber-400 mr-1.5"></span>
                    Not Connected
                  </span>
                )}
              </div>

              <div className="text-[11px] text-slate-400 leading-relaxed">
                {authStatus.source}
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-script-border/40">
                {onLogin && (
                  <button
                    type="button"
                    onClick={handleGoogleLoginClick}
                    disabled={isLoggingIn}
                    className="px-2.5 py-1 rounded bg-blue-600/80 hover:bg-blue-600 disabled:opacity-50 text-white text-[11px] font-medium transition-colors flex items-center space-x-1"
                  >
                    {isLoggingIn && <RefreshCw className="w-3 h-3 animate-spin" />}
                    <span>
                      {isLoggingIn
                        ? 'Waiting for browser...'
                        : authStatus.isAuthenticated
                        ? 'Renew / Switch Account'
                        : 'Sign in with Google'}
                    </span>
                  </button>
                )}
                {onResetAuth && authStatus.isAuthenticated && (
                  <button
                    type="button"
                    onClick={() => onResetAuth()}
                    className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 text-[11px] transition-colors"
                  >
                    Disconnect
                  </button>
                )}
                {onPickCredentials && (
                  <button
                    type="button"
                    onClick={() => onPickCredentials()}
                    className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 text-[11px] transition-colors"
                    title="Import or update Google credentials.json"
                  >
                    Import credentials.json
                  </button>
                )}
              </div>
            </div>

            {/* Cache Maintenance */}
            <div className="bg-script-card/50 border border-script-border rounded-lg p-3 space-y-3">
              <div className="flex items-center justify-between">
                <div className="text-xs font-semibold text-slate-300 uppercase tracking-wider flex items-center space-x-1.5">
                  <Trash2 className="w-3.5 h-3.5 text-rose-400" />
                  <span>Local Audio Cache</span>
                </div>
                <span className="text-[11px] font-mono text-slate-400">
                  {cacheStats.count} files (~{(cacheStats.totalSizeBytes / 1024 / 1024).toFixed(1)} MB)
                </span>
              </div>

              <div className="text-[11px] text-script-muted leading-relaxed">
                Cached audio prevents redundant Gemini API calls. Clear cache if you want to force fresh generation for all scripts.
              </div>

              <div className="pt-1 border-t border-script-border/40">
                <button
                  type="button"
                  onClick={handleClearCacheClick}
                  className="px-2.5 py-1 rounded bg-rose-600/20 hover:bg-rose-600/30 text-rose-300 border border-rose-700/40 text-[11px] font-medium transition-colors"
                >
                  Clear Audio Cache
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="p-4 border-t border-script-border flex items-center justify-between bg-script-bg/50">
          <div className="text-xs text-emerald-400 font-medium">
            {isSavedToast && 'Settings saved successfully!'}
          </div>
          <div className="flex items-center space-x-3">
            <button
              onClick={onClose}
              className="px-4 py-2 text-xs font-medium text-slate-300 hover:text-white rounded-md hover:bg-script-card transition-colors"
            >
              Cancel
            </button>
            <button
              onClick={handleSave}
              className="px-4 py-2 text-xs font-medium bg-blue-600 hover:bg-blue-500 text-white rounded-md transition-colors"
            >
              Save Settings
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
