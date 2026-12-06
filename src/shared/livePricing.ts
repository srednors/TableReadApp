/** USD per 1M tokens. For TTS models, `output` is the audio-token rate. */
export interface LiveModelPrice {
  input: number;
  output: number;
}

export interface LivePricing {
  source: 'litellm';
  /** ISO timestamp of the successful download. */
  fetchedAt: string;
  /** Keyed by Gemini API model id, e.g. "gemini-3.8-flash". */
  models: Record<string, LiveModelPrice>;
}

export interface LivePricingResult {
  pricing: LivePricing | null;
  /** Set when the latest refresh failed; `pricing` may still hold an older copy. */
  error?: string;
}

/**
 * Community-maintained price list used by LiteLLM. Its "gemini/" entries are
 * Google's Gemini API (AI Studio) list prices, including TTS audio rates.
 */
export const LIVE_PRICING_URL =
  'https://raw.githubusercontent.com/BerriAI/litellm/main/model_prices_and_context_window.json';

export const LIVE_PRICING_MAX_AGE_MS = 24 * 60 * 60 * 1000;

const PRICED_MODES = new Set(['chat', 'audio_speech']);

function perMillion(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return null;
  return Math.round(value * 1_000_000 * 1e6) / 1e6;
}

/** Pulls Gemini API text and TTS prices out of the LiteLLM price list. Unknown shapes are skipped. */
export function extractGeminiPrices(raw: unknown): Record<string, LiveModelPrice> {
  const models: Record<string, LiveModelPrice> = {};
  if (!raw || typeof raw !== 'object') return models;

  for (const [key, entry] of Object.entries(raw as Record<string, unknown>)) {
    if (!key.startsWith('gemini/') || !entry || typeof entry !== 'object') continue;
    const e = entry as Record<string, unknown>;
    if (typeof e.mode === 'string' && !PRICED_MODES.has(e.mode)) continue;

    const input = perMillion(e.input_cost_per_token);
    const output = perMillion(
      e.mode === 'audio_speech' ? e.output_cost_per_audio_token ?? e.output_cost_per_token : e.output_cost_per_token
    );
    if (input === null || output === null) continue;

    models[key.slice('gemini/'.length)] = { input, output };
  }
  return models;
}

export function isLivePricingFresh(pricing: LivePricing | null, now: Date = new Date()): boolean {
  if (!pricing) return false;
  const age = now.getTime() - new Date(pricing.fetchedAt).getTime();
  return Number.isFinite(age) && age >= 0 && age < LIVE_PRICING_MAX_AGE_MS;
}
