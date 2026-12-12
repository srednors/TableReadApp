import { platform } from '../../tauri/platform';
import { configStore } from './configStore';
import { cacheManager } from './cacheManager';
import {
  buildDramatistThinkingConfig,
  isThinkingConfigRejection,
  DRAMATIST_MAX_OUTPUT_TOKENS,
  type DramatistThinkingLevel
} from '../../shared/dramatistThinking';

const DRAMATIST_FALLBACK_MODELS = [
  'gemini-3.5-flash-lite',
  'gemini-flash-lite-latest',
  'gemini-3.1-flash-lite',
  'gemini-3.7-flash'
];

export interface DramatistContinuityContext {
  prevTailText?: string;
  isSceneContinuation?: boolean;
}

export class GeminiDramatistService {
  private inFlight = new Map<string, Promise<string>>();

  public async dramatizeChunk(
    promptText: string,
    dramatistHash: string,
    customSystemPrompt?: string,
    continuityContext?: DramatistContinuityContext
  ): Promise<string> {
    // 1. Check disk cache first
    const cached = await cacheManager.getDramatistText(dramatistHash);
    if (cached && cached.trim()) {
      return cached;
    }

    // 2. Deduplicate concurrent calls for the same dramatistHash
    const existing = this.inFlight.get(dramatistHash);
    if (existing) {
      return existing;
    }

    const promise = this.executeDramatize(
      promptText,
      dramatistHash,
      customSystemPrompt,
      continuityContext
    ).finally(() => {
      this.inFlight.delete(dramatistHash);
    });

    this.inFlight.set(dramatistHash, promise);
    return promise;
  }

  private buildContextualPrompt(
    promptText: string,
    continuityContext?: DramatistContinuityContext
  ): string {
    const tail = continuityContext?.prevTailText?.trim();
    if (!tail) {
      return promptText;
    }

    const continuationNote = continuityContext?.isSceneContinuation
      ? '\nNote: The current section continues directly mid-scene from the preceding section. Maintain established speakers, subtle tone, and pacing without re-introducing the scene.'
      : '\nNote: Match the restrained pacing and narrative continuity following the preceding section.';

    return `[PRECEDING SECTION END — CONTEXT ONLY. DO NOT REPEAT, SUMMARIZE, OR INCLUDE ANY OF THIS IN YOUR OUTPUT]:
${tail}
${continuationNote}

[CURRENT SECTION TO ADAPT — OUTPUT ONLY THIS SECTION]:
${promptText}`;
  }

  private async executeDramatize(
    promptText: string,
    dramatistHash: string,
    customSystemPrompt?: string,
    continuityContext?: DramatistContinuityContext
  ): Promise<string> {
    const config = configStore.get();
    const apiKey = config.geminiApiKey;
    if (!apiKey || !apiKey.trim()) {
      throw new Error('Gemini API key is not configured. Please open Settings and enter your Google AI Studio API key.');
    }

    const preferredModel = config.dramatistModel || 'gemini-3.5-flash-lite';

    // If user chose to bypass dramatization
    if (preferredModel === 'bypass' || preferredModel === 'none') {
      return promptText;
    }

    const systemPrompt = customSystemPrompt || config.dramatistSystemPrompt;
    const contextualPrompt = this.buildContextualPrompt(promptText, continuityContext);

    // Sequence of models to try in case of 503 High Demand / 429 Rate Limit
    const modelsToTry = Array.from(
      new Set([preferredModel, ...DRAMATIST_FALLBACK_MODELS])
    );

    for (const model of modelsToTry) {
      try {
        const result = await this.callGeminiModel(
          model,
          apiKey,
          contextualPrompt,
          systemPrompt,
          config.dramatistThinkingLevel
        );
        if (result && result.trim()) {
          // Save to cache
          await cacheManager.saveDramatistText(dramatistHash, result);
          return result;
        }
      } catch (err: any) {
        const msg = err.message || '';
        // If it's a 503 / 429 capacity or rate limit spike, proceed to next candidate model
        if (msg.includes('503') || msg.includes('429') || msg.includes('high demand') || msg.includes('UNAVAILABLE')) {
          console.warn(`[Gemini Dramatist] Model ${model} hit rate/capacity limit (${msg}). Trying fallback...`);
          const jitter = Math.floor(Math.random() * 350);
          await new Promise((r) => setTimeout(r, 800 + jitter));
          continue;
        }
        // If it's another error (e.g. invalid key, bad request), don't loop endlessly
        throw err;
      }
    }

    // Graceful degradation: if all LLM models hit temporary 503/429 spikes, use raw script text
    console.warn('[Gemini Dramatist] All LLM models temporarily at capacity. Falling back to direct script text for TTS.');
    return promptText;
  }

  private async callGeminiModel(
    model: string,
    apiKey: string,
    promptText: string,
    systemPrompt: string,
    thinkingLevel?: DramatistThinkingLevel,
    useThinkingConfig = true
  ): Promise<string> {
    const thinkingConfig = useThinkingConfig
      ? buildDramatistThinkingConfig(model, thinkingLevel)
      : undefined;
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      model
    )}:generateContent?key=${apiKey}`;

    const payload = {
      system_instruction: {
        parts: [{ text: systemPrompt }]
      },
      contents: [
        {
          parts: [{ text: promptText }]
        }
      ],
      generationConfig: {
        temperature: 0.2,
        maxOutputTokens: DRAMATIST_MAX_OUTPUT_TOKENS,
        ...(thinkingConfig ? { thinkingConfig } : {})
      },
      safetySettings: [
        { category: 'HARM_CATEGORY_HARASSMENT', threshold: 'BLOCK_NONE' },
        { category: 'HARM_CATEGORY_HATE_SPEECH', threshold: 'BLOCK_NONE' },
        { category: 'HARM_CATEGORY_SEXUALLY_EXPLICIT', threshold: 'BLOCK_NONE' },
        { category: 'HARM_CATEGORY_DANGEROUS_CONTENT', threshold: 'BLOCK_NONE' }
      ]
    };

    const res = await platform.httpFetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      timeoutMs: 120000
    });

    if (!res.ok) {
      const errText = await res.text();
      let errMsg = `Gemini Dramatist API error (HTTP ${res.status})`;
      try {
        const json = JSON.parse(errText);
        if (json.error?.message) {
          errMsg += `: ${json.error.message}`;
        }
      } catch {
        errMsg += `: ${errText.substring(0, 200)}`;
      }
      // Some models accept only some thinking levels; retry once with the model's own default.
      if (thinkingConfig && isThinkingConfigRejection(res.status, errMsg)) {
        console.warn(`[Gemini Dramatist] ${model} rejected thinking level "${thinkingConfig.thinkingLevel}". Retrying with model default.`);
        return this.callGeminiModel(model, apiKey, promptText, systemPrompt, thinkingLevel, false);
      }
      throw new Error(errMsg);
    }

    const data = await res.json();
    const candidate = data.candidates?.[0];
    if (!candidate?.content?.parts?.length) {
      throw new Error('Gemini API returned an empty response.');
    }

    const textParts = candidate.content.parts
      .map((p: any) => {
        if (p.thought) return '';
        return p.text || '';
      })
      .join('');

    const result = textParts.trim();
    if (!result) {
      throw new Error('Gemini response candidate contained no text.');
    }

    return result;
  }
}

export const geminiDramatistService = new GeminiDramatistService();
