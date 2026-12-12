import { platform } from '../../tauri/platform';
import { configStore } from './configStore';

export interface GeminiModelOption {
  id: string;
  displayName: string;
  description?: string;
}

export interface AvailableModelsResult {
  dramatistModels: GeminiModelOption[];
  ttsModels: GeminiModelOption[];
  source: 'api' | 'fallback';
  error?: string;
}

export const FALLBACK_DRAMATIST_MODELS: GeminiModelOption[] = [
  { id: 'gemini-3.5-flash-lite', displayName: 'gemini-3.5-flash-lite (Fast & High Quota)' },
  { id: 'gemini-flash-lite-latest', displayName: 'gemini-flash-lite-latest' },
  { id: 'gemini-3.1-flash-lite', displayName: 'gemini-3.1-flash-lite' },
  { id: 'gemini-3.7-flash', displayName: 'gemini-3.7-flash' },
  { id: 'gemini-3.8-flash', displayName: 'gemini-3.8-flash' }
];

export const FALLBACK_TTS_MODELS: GeminiModelOption[] = [
  { id: 'gemini-3.8-flash-tts', displayName: 'Gemini 3.8 Flash TTS (High Quality)' },
  { id: 'gemini-3.8-flash-lite-tts', displayName: 'Gemini 3.8 Flash-Lite TTS (Light)' }
];

interface RawGeminiModel {
  name?: string;
  displayName?: string;
  description?: string;
  supportedGenerationMethods?: string[];
}

function parseVersionScore(id: string): number {
  const match = id.match(/gemini-(\d+)(?:\.(\d+))?/i);
  if (!match) return 0;
  const major = parseInt(match[1], 10) || 0;
  const minor = parseInt(match[2] || '0', 10) || 0;
  return major * 100 + minor;
}

function sortModels(models: GeminiModelOption[]): GeminiModelOption[] {
  return [...models].sort((a, b) => {
    const scoreDiff = parseVersionScore(b.id) - parseVersionScore(a.id);
    if (scoreDiff !== 0) return scoreDiff;
    return a.id.localeCompare(b.id);
  });
}

const EXCLUDED_DRAMATIST_PATTERNS =
  /(?:^|-)(?:tts|embedding|imagen|veo|aqa|image|robotics|computer-use|deep-research|audio|live|lyria|gemma|learnlm|nano)(?:-|$)/i;

/**
 * Classifies raw Gemini API /v1beta/models entries into Dramatist (text) and TTS model lists.
 */
export function classifyGeminiModels(rawModels: RawGeminiModel[]): {
  dramatistModels: GeminiModelOption[];
  ttsModels: GeminiModelOption[];
} {
  const dramatistMap = new Map<string, GeminiModelOption>();
  const ttsMap = new Map<string, GeminiModelOption>();

  for (const m of rawModels) {
    if (!m?.name) continue;
    const methods = m.supportedGenerationMethods || [];
    if (!methods.includes('generateContent')) continue;

    const id = m.name.replace(/^models\//, '').trim();
    if (!id) continue;

    const option: GeminiModelOption = {
      id,
      displayName: m.displayName?.trim() || id,
      description: m.description?.trim() || undefined
    };

    if (/(?:^|-)tts(?:-|$)/i.test(id)) {
      ttsMap.set(id, option);
    } else if (/^gemini-/i.test(id) && !EXCLUDED_DRAMATIST_PATTERNS.test(id)) {
      dramatistMap.set(id, option);
    }
  }

  return {
    dramatistModels: sortModels(Array.from(dramatistMap.values())),
    ttsModels: sortModels(Array.from(ttsMap.values()))
  };
}

/**
 * Queries Google's Gemini API for the live list of available models.
 * Falls back to curated defaults if no API key is configured or the network request fails.
 */
export async function listAvailableGeminiModels(
  overrideApiKey?: string
): Promise<AvailableModelsResult> {
  const apiKey = (overrideApiKey ?? configStore.get().geminiApiKey ?? '').trim();

  if (!apiKey) {
    return {
      dramatistModels: FALLBACK_DRAMATIST_MODELS,
      ttsModels: FALLBACK_TTS_MODELS,
      source: 'fallback'
    };
  }

  try {
    const rawModels: RawGeminiModel[] = [];
    let pageToken: string | undefined = undefined;

    for (let page = 0; page < 5; page++) {
      const url = new URL('https://generativelanguage.googleapis.com/v1beta/models');
      url.searchParams.set('key', apiKey);
      url.searchParams.set('pageSize', '100');
      if (pageToken) {
        url.searchParams.set('pageToken', pageToken);
      }

      const res = await platform.httpFetch(url.toString(), {
        method: 'GET',
        timeoutMs: 10000
      });

      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        throw new Error(`HTTP ${res.status}${errText ? `: ${errText.slice(0, 160)}` : ''}`);
      }

      const data: { models?: RawGeminiModel[]; nextPageToken?: string } = await res.json();
      if (Array.isArray(data.models)) {
        rawModels.push(...data.models);
      }
      if (!data.nextPageToken) break;
      pageToken = data.nextPageToken;
    }

    const classified = classifyGeminiModels(rawModels);

    return {
      dramatistModels:
        classified.dramatistModels.length > 0
          ? classified.dramatistModels
          : FALLBACK_DRAMATIST_MODELS,
      ttsModels:
        classified.ttsModels.length > 0 ? classified.ttsModels : FALLBACK_TTS_MODELS,
      source: 'api'
    };
  } catch (err: any) {
    console.warn('[Gemini Models] Failed to fetch live model list, using fallback:', err?.message || err);
    return {
      dramatistModels: FALLBACK_DRAMATIST_MODELS,
      ttsModels: FALLBACK_TTS_MODELS,
      source: 'fallback',
      error: err?.message || 'Failed to fetch models from Gemini API'
    };
  }
}
