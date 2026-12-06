import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  classifyGeminiModels,
  listAvailableGeminiModels,
  FALLBACK_DRAMATIST_MODELS,
  FALLBACK_TTS_MODELS
} from '../src/main/services/geminiModels';

describe('geminiModels', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('classifies Gemini API models into Dramatist (text) and TTS lists while filtering non-text models', () => {
    const raw = [
      {
        name: 'models/gemini-2.5-flash',
        displayName: 'Gemini 2.5 Flash',
        supportedGenerationMethods: ['generateContent']
      },
      {
        name: 'models/gemini-3.8-flash-tts',
        displayName: 'Gemini 3.8 Flash TTS',
        supportedGenerationMethods: ['generateContent']
      },
      {
        name: 'models/gemini-2.5-flash-preview-tts',
        displayName: 'Gemini 2.5 Flash Preview TTS',
        supportedGenerationMethods: ['generateContent']
      },
      {
        name: 'models/gemini-3.8-flash',
        displayName: 'Gemini 3.8 Flash',
        supportedGenerationMethods: ['generateContent']
      },
      {
        name: 'models/text-embedding-004',
        displayName: 'Text Embedding 004',
        supportedGenerationMethods: ['embedContent']
      },
      {
        name: 'models/gemini-2.5-flash-image',
        displayName: 'Gemini 2.5 Flash Image',
        supportedGenerationMethods: ['generateContent']
      },
      {
        name: 'models/imagen-3.0-generate-002',
        displayName: 'Imagen 3',
        supportedGenerationMethods: ['predict']
      }
    ];

    const { dramatistModels, ttsModels } = classifyGeminiModels(raw);

    expect(dramatistModels.map((m) => m.id)).toEqual([
      'gemini-3.8-flash',
      'gemini-2.5-flash'
    ]);
    expect(ttsModels.map((m) => m.id)).toEqual([
      'gemini-3.8-flash-tts',
      'gemini-2.5-flash-preview-tts'
    ]);
  });

  it('returns fallback lists when no API key is provided', async () => {
    const res = await listAvailableGeminiModels('');
    expect(res.source).toBe('fallback');
    expect(res.dramatistModels).toEqual(FALLBACK_DRAMATIST_MODELS);
    expect(res.ttsModels).toEqual(FALLBACK_TTS_MODELS);
  });

  it('fetches live models from the Gemini API when an API key is provided', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        models: [
          {
            name: 'models/gemini-4.0-flash',
            displayName: 'Gemini 4.0 Flash',
            supportedGenerationMethods: ['generateContent']
          },
          {
            name: 'models/gemini-4.0-flash-tts',
            displayName: 'Gemini 4.0 Flash TTS',
            supportedGenerationMethods: ['generateContent']
          }
        ]
      })
    } as any);

    const res = await listAvailableGeminiModels('test-key-123');
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(res.source).toBe('api');
    expect(res.dramatistModels.map((m) => m.id)).toEqual(['gemini-4.0-flash']);
    expect(res.ttsModels.map((m) => m.id)).toEqual(['gemini-4.0-flash-tts']);
  });
});
