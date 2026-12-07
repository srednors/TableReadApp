import {
  AppConfig,
  VoiceOption,
  VoiceSearchParams,
  VoiceSearchResult,
  DriveFileItem,
  ScreenplayDocument,
  AvailableModelsResult
} from '../types/screenplay';
import {
  GEMINI_PREBUILT_VOICES,
  DEFAULT_DRAMATIST_PROMPT,
  DEFAULT_TTS_PERFORMANCE_PROMPT,
  DEFAULT_VOICE_PREVIEW_TEXT
} from '../../shared/constants';
import {
  buildDramatistThinkingConfig,
  isThinkingConfigRejection,
  DRAMATIST_MAX_OUTPUT_TOKENS,
  DEFAULT_DRAMATIST_THINKING_LEVEL
} from '../../shared/dramatistThinking';
import {
  LIVE_PRICING_URL,
  extractGeminiPrices,
  isLivePricingFresh,
  type LivePricing,
  type LivePricingResult
} from '../../shared/livePricing';

// In-memory or localStorage audio blob store for browser mode
const browserAudioCache = new Map<string, string>();
const browserTextCache = new Map<string, string>();

const DEFAULT_CONFIG: AppConfig = {
  geminiApiKey: '',
  dramatistModel: 'gemini-3.5-flash-lite',
  dramatistThinkingLevel: DEFAULT_DRAMATIST_THINKING_LEVEL,
  ttsModel: 'gemini-3.8-flash-tts',
  dramatistSystemPrompt: DEFAULT_DRAMATIST_PROMPT,
  ttsPerformancePrompt: DEFAULT_TTS_PERFORMANCE_PROMPT,
  narratorVoice: 'Puck',
  voiceAssignments: {},
  singleNarratorMode: false,
  autoAdvance: true,
  playbackSpeed: 1.0,
  lookaheadChunks: 1,
  recentDocs: [],
  baseLanguage: 'en-GB',
  customVoices: [],
  showCostEstimates: true,
  costCurrency: 'GBP',
  apiKeyTier: 'auto',
  detectedTier: 'unknown',
  voicePreviewSampleText: DEFAULT_VOICE_PREVIEW_TEXT
};

function getLocalConfig(): AppConfig {
  try {
    const raw = localStorage.getItem('tableread_config');
    if (raw) {
      return { ...DEFAULT_CONFIG, ...JSON.parse(raw) };
    }
  } catch {
    // ignore
  }
  return { ...DEFAULT_CONFIG };
}

function saveLocalConfig(updates: Partial<AppConfig>): AppConfig {
  const current = getLocalConfig();
  const next = { ...current, ...updates };
  try {
    localStorage.setItem('tableread_config', JSON.stringify(next));
  } catch {
    // ignore
  }
  return next;
}

export const browserMockAPI = {
  getConfig: async (): Promise<AppConfig> => {
    return getLocalConfig();
  },

  saveConfig: async (updates: Partial<AppConfig>): Promise<AppConfig> => {
    return saveLocalConfig(updates);
  },

  getAuthStatus: async () => {
    return {
      isAuthenticated: false,
      hasCredentialsConfig: false,
      source: 'Running in Browser Mode (Connect in Electron or use API Key)'
    };
  },

  startAuthLogin: async () => {
    return {
      success: false,
      error: 'Google OAuth loopback is available in Desktop Electron mode. In browser mode, use your Gemini API key.'
    };
  },

  resetAuth: async () => {
    return { success: true };
  },

  getDoc: async (docId: string) => {
    throw new Error('Google Docs API direct OAuth is enabled in Electron desktop mode. You can load sample scripts or paste text.');
  },

  listDriveDocs: async (query?: string): Promise<DriveFileItem[]> => {
    return [];
  },

  getLastDocument: async (): Promise<ScreenplayDocument | null> => {
    try {
      const raw = localStorage.getItem('tableread_last_doc');
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  },

  saveLastDocument: async (doc: ScreenplayDocument): Promise<boolean> => {
    try {
      localStorage.setItem('tableread_last_doc', JSON.stringify(doc));
      return true;
    } catch {
      return false;
    }
  },

  exportPdf: async () => {
    throw new Error('Screenplay PDF export is available in Desktop Electron mode.');
  },
  exportKindle: async () => {
    throw new Error('Kindle export is available in Desktop Electron mode.');
  },

  dramatize: async (
    promptText: string,
    dramatistHash: string,
    customSystemPrompt?: string,
    continuityContext?: { prevTailText?: string; isSceneContinuation?: boolean }
  ): Promise<string> => {
    if (browserTextCache.has(dramatistHash)) {
      return browserTextCache.get(dramatistHash)!;
    }

    const cfg = getLocalConfig();
    const apiKey = cfg.geminiApiKey;
    if (!apiKey) {
      return promptText;
    }

    const preferredModel = cfg.dramatistModel || 'gemini-3.5-flash-lite';
    if (preferredModel === 'bypass' || preferredModel === 'none') {
      return promptText;
    }

    const systemPrompt = customSystemPrompt || cfg.dramatistSystemPrompt || DEFAULT_DRAMATIST_PROMPT;
    const contextualPrompt = continuityContext?.prevTailText?.trim()
      ? `[PRECEDING SECTION END — CONTEXT ONLY. DO NOT REPEAT OR INCLUDE IN YOUR OUTPUT]:\n${continuityContext.prevTailText.trim()}\n\n[CURRENT SECTION TO ADAPT — OUTPUT ONLY THIS SECTION]:\n${promptText}`
      : promptText;
    const modelsToTry = Array.from(new Set([preferredModel, 'gemini-3.5-flash-lite', 'gemini-flash-lite-latest', 'gemini-3.1-flash-lite']));

    for (const model of modelsToTry) {
      try {
        const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${apiKey}`;
        let thinkingConfig = buildDramatistThinkingConfig(model, cfg.dramatistThinkingLevel);
        let res: Response;
        while (true) {
          res = await fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              system_instruction: { parts: [{ text: systemPrompt }] },
              contents: [{ parts: [{ text: contextualPrompt }] }],
              generationConfig: {
                temperature: 0.2,
                maxOutputTokens: DRAMATIST_MAX_OUTPUT_TOKENS,
                ...(thinkingConfig ? { thinkingConfig } : {})
              }
            })
          });
          if (res.ok || !thinkingConfig) break;
          const errPreview = await res.clone().text();
          if (!isThinkingConfigRejection(res.status, errPreview)) break;
          // The model does not accept this thinking level; retry once with its default.
          thinkingConfig = undefined;
        }

        if (!res.ok) {
          const err = await res.text();
          if (res.status === 503 || res.status === 429 || err.includes('high demand')) {
            console.warn(`[Browser Dramatist] Model ${model} is experiencing high demand (${res.status}), trying fallback...`);
            continue;
          }
          throw new Error(`Gemini API error (${res.status}): ${err.substring(0, 200)}`);
        }

        const data = await res.json();
        const text = data.candidates?.[0]?.content?.parts?.map((p: any) => (p.thought ? '' : p.text || '')).join('').trim() || '';
        if (text) {
          browserTextCache.set(dramatistHash, text);
          return text;
        }
      } catch (err: any) {
        if (err.message && (err.message.includes('503') || err.message.includes('high demand'))) {
          continue;
        }
        throw err;
      }
    }

    // Fall back to direct promptText if all models hit temporary 503 capacity limit
    return promptText;
  },

  generateTTS: async (options: any): Promise<{ audioPath: string; audioUrl: string }> => {
    const { audioHash, dramatizedText, narratorVoice, singleNarratorMode, customPerformancePrompt } = options;

    if (browserAudioCache.has(audioHash)) {
      const url = browserAudioCache.get(audioHash)!;
      return { audioPath: 'cache://' + audioHash, audioUrl: url };
    }

    const cfg = getLocalConfig();
    const apiKey = cfg.geminiApiKey;
    if (!apiKey) {
      throw new Error('Please enter your Gemini API key in Settings to generate audio.');
    }

    const model = cfg.ttsModel || 'gemini-3.8-flash-tts';
    const voice = singleNarratorMode ? narratorVoice || 'Puck' : narratorVoice || 'Puck';
    const prompt = customPerformancePrompt || cfg.ttsPerformancePrompt || DEFAULT_TTS_PERFORMANCE_PROMPT;

    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${apiKey}`;
    const part: any = { text: dramatizedText };
    if (prompt && prompt.trim()) {
      part.speechMetadata = { style: prompt.trim() };
    }

    const payload = {
      contents: [{ role: 'user', parts: [part] }],
      generationConfig: {
        responseModalities: ['AUDIO'],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: { voiceName: voice }
          }
        }
      }
    };

    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });

    if (!res.ok) {
      const err = await res.text();
      throw new Error(`Gemini TTS API error (${res.status}): ${err.substring(0, 200)}`);
    }

    const data = await res.json();
    const audioPart = data.candidates?.[0]?.content?.parts?.find((p: any) => p.inlineData);
    if (!audioPart?.inlineData?.data) {
      throw new Error('No audio data received from Gemini TTS.');
    }

    const mime = audioPart.inlineData.mimeType || 'audio/wav';
    const binary = atob(audioPart.inlineData.data);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    const blob = new Blob([bytes], { type: mime });
    const blobUrl = URL.createObjectURL(blob);

    browserAudioCache.set(audioHash, blobUrl);
    return { audioPath: 'blob://' + audioHash, audioUrl: blobUrl };
  },

  getPricing: async (forceRefresh?: boolean): Promise<LivePricingResult> => {
    let cached: LivePricing | null = null;
    try {
      cached = JSON.parse(localStorage.getItem('tableread_pricing') || 'null');
    } catch {
      cached = null;
    }
    if (!forceRefresh && isLivePricingFresh(cached)) return { pricing: cached };
    try {
      const res = await fetch(LIVE_PRICING_URL, { signal: AbortSignal.timeout(20000) });
      if (!res.ok) throw new Error(`Price list download failed (HTTP ${res.status})`);
      const models = extractGeminiPrices(await res.json());
      if (Object.keys(models).length === 0) throw new Error('Price list contained no Gemini prices');
      const pricing: LivePricing = { source: 'litellm', fetchedAt: new Date().toISOString(), models };
      localStorage.setItem('tableread_pricing', JSON.stringify(pricing));
      return { pricing };
    } catch (err: any) {
      return { pricing: cached, error: err?.message || String(err) };
    }
  },

  listModels: async (_apiKey?: string): Promise<AvailableModelsResult> => {
    return {
      dramatistModels: [
        { id: 'gemini-3.5-flash-lite', displayName: 'gemini-3.5-flash-lite (Fast & High Quota)' },
        { id: 'gemini-flash-lite-latest', displayName: 'gemini-flash-lite-latest' },
        { id: 'gemini-3.1-flash-lite', displayName: 'gemini-3.1-flash-lite' },
        { id: 'gemini-3.7-flash', displayName: 'gemini-3.7-flash' },
        { id: 'gemini-3.8-flash', displayName: 'gemini-3.8-flash' }
      ],
      ttsModels: [
        { id: 'gemini-3.8-flash-tts', displayName: 'Gemini 3.8 Flash TTS (High Quality)' },
        { id: 'gemini-3.8-flash-lite-tts', displayName: 'Gemini 3.8 Flash-Lite TTS (Light)' }
      ],
      source: 'fallback'
    };
  },

  listVoices: async (): Promise<VoiceOption[]> => {
    const cfg = getLocalConfig();
    const custom = (cfg.customVoices || []).map((cv) => ({
      id: cv.id,
      name: cv.name,
      gender: 'neutral' as const,
      description: cv.prompt,
      isCustom: true,
      prompt: cv.prompt,
      baseVoice: cv.baseVoice || 'Puck',
      languageCode: cv.languageCode || cfg.baseLanguage || 'en-GB'
    }));
    return [...GEMINI_PREBUILT_VOICES, ...custom];
  },

  searchVoices: async (params: VoiceSearchParams = {}): Promise<VoiceSearchResult> => {
    const all = await browserMockAPI.listVoices();
    const q = (params.search || '').trim().toLowerCase();
    const g = (params.gender || '').trim().toLowerCase();
    const filtered = all.filter((v) => {
      if (g && v.gender !== g) return false;
      if (q) {
        const hay = `${v.name} ${v.description} ${v.gender}`.toLowerCase();
        return q.split(/[,\s]+/).filter(Boolean).some((t) => hay.includes(t));
      }
      return true;
    });
    return { voices: filtered, source: 'fallback' };
  },

  createVoice: async (params: {
    name: string;
    prompt: string;
    baseVoice?: string;
    remixFromVoiceId?: string;
    gender?: 'male' | 'female' | 'neutral';
    languageCode?: string;
  }) => {
    const cfg = getLocalConfig();
    const id = 'custom_voice_' + Date.now().toString(36);
    const newVoice = {
      id,
      name: params.name.trim(),
      prompt: params.prompt.trim(),
      gender: params.gender || ('neutral' as const),
      baseVoice: params.remixFromVoiceId || params.baseVoice || 'Puck',
      remixFromVoiceId: params.remixFromVoiceId,
      voiceType: 'prompted' as const,
      languageCode: params.languageCode || cfg.baseLanguage || 'en-GB',
      createdAt: new Date().toISOString()
    };
    const updated = [...(cfg.customVoices || []), newVoice];
    saveLocalConfig({ customVoices: updated });
    return newVoice;
  },

  replicateVoice: async () => {
    throw new Error('Voice Replication requires Electron desktop mode and a Paid Tier Gemini API key.');
  },

  updateVoice: async (voiceId: string, updates: any) => {
    const cfg = getLocalConfig();
    const updated = (cfg.customVoices || []).map((v) =>
      v.id === voiceId || v.name === voiceId ? { ...v, ...updates } : v
    );
    saveLocalConfig({ customVoices: updated });
    return updated.find((v) => v.id === voiceId) || null;
  },

  pickAudioFile: async () => {
    return { success: false };
  },

  deleteVoice: async (voiceId: string) => {
    const cfg = getLocalConfig();
    const updated = (cfg.customVoices || []).filter((v) => v.id !== voiceId && v.name !== voiceId);
    saveLocalConfig({ customVoices: updated });
    return true;
  },

  renameVoice: async (voiceId: string, newName: string) => {
    const cfg = getLocalConfig();
    const updated = (cfg.customVoices || []).map((v) =>
      v.id === voiceId || v.name === voiceId ? { ...v, name: newName } : v
    );
    saveLocalConfig({ customVoices: updated });
    return { success: true };
  },

  previewVoice: async (params: {
    voiceId?: string;
    prompt?: string;
    baseVoice?: string;
    languageCode?: string;
    sampleText?: string;
  }) => {
    return {
      audioPath: '/tmp/preview.wav',
      audioUrl: 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA='
    };
  },

  hasAudio: async (audioHash: string): Promise<boolean> => {
    return browserAudioCache.has(audioHash);
  },

  getAudioUrl: async (audioHash: string): Promise<string | null> => {
    return browserAudioCache.get(audioHash) || null;
  },

  getDramatistText: async (dramatistHash: string): Promise<string | null> => {
    return browserTextCache.get(dramatistHash) || null;
  },

  invalidateChunk: async (options: { audioHash?: string; dramatistHash?: string }) => {
    if (options.audioHash) browserAudioCache.delete(options.audioHash);
    if (options.dramatistHash) browserTextCache.delete(options.dramatistHash);
    return { success: true };
  },

  clearCache: async () => {
    browserAudioCache.clear();
    browserTextCache.clear();
    return { success: true };
  },

  getCacheStats: async () => {
    return { count: browserAudioCache.size, totalSizeBytes: browserAudioCache.size * 500000 };
  },

  pickCredentialsFile: async () => {
    return { success: false };
  },

  openExternal: async (url: string) => {
    if (typeof window !== 'undefined') {
      window.open(url, '_blank');
    }
    return { success: true };
  }
};

export const bridge = (typeof window !== 'undefined' && window.electronAPI)
  ? window.electronAPI
  : browserMockAPI;
