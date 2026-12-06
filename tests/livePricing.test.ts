import { describe, it, expect } from 'vitest';
import { extractGeminiPrices, isLivePricingFresh } from '../src/shared/livePricing';
import { estimateCostForChars } from '../src/renderer/services/costEstimator';

describe('Live pricing', () => {
  it('extracts Gemini API text and TTS prices per million tokens', () => {
    const models = extractGeminiPrices({
      'gemini/gemini-4-hydrogen': { mode: 'chat', input_cost_per_token: 1.5e-6, output_cost_per_token: 7.5e-6 },
      'gemini/gemini-3.8-flash-tts': {
        mode: 'audio_speech',
        input_cost_per_token: 5e-7,
        output_cost_per_token: 1e-5,
        output_cost_per_audio_token: 9e-6
      },
      'gemini/gemini-3.1-flash-lite-image': { mode: 'image_generation', input_cost_per_token: 2.5e-7, output_cost_per_token: 1.5e-6 },
      'gemini/broken': { mode: 'chat', input_cost_per_token: 'free' },
      'vertex_ai/gemini-4-hydrogen': { mode: 'chat', input_cost_per_token: 9, output_cost_per_token: 9 },
      sample_spec: { mode: 'chat' }
    });

    expect(models).toEqual({
      'gemini-4-hydrogen': { input: 1.5, output: 7.5 },
      'gemini-3.8-flash-tts': { input: 0.5, output: 9 }
    });
  });

  it('treats prices older than a day as stale', () => {
    const now = new Date('2026-12-06T12:00:00Z');
    expect(isLivePricingFresh({ source: 'litellm', fetchedAt: '2026-12-06T01:00:00Z', models: {} }, now)).toBe(true);
    expect(isLivePricingFresh({ source: 'litellm', fetchedAt: '2026-12-05T11:00:00Z', models: {} }, now)).toBe(false);
    expect(isLivePricingFresh(null, now)).toBe(false);
  });

  it('uses live prices ahead of the built-in table', () => {
    const at = new Date('2026-12-15T12:00:00Z');
    const base = { currency: 'USD', dramatistModel: 'gemini-3.1-flash-lite', dramatistThinkingLevel: 'minimal' as const, at };
    const builtIn = estimateCostForChars(100_000, base);
    const live = estimateCostForChars(100_000, {
      ...base,
      livePrices: { 'gemini-3.1-flash-lite': { input: 0.25, output: 1.5 } }
    });
    expect(live.llm).toBeLessThan(builtIn.llm);
  });

  it('keeps a scheduled price rise when the live list has not caught up', () => {
    const jan = new Date('2027-01-05T12:00:00Z');
    const stale = { 'gemini-3.8-flash': { input: 0.75, output: 3.75 }, 'gemini-3.8-flash-tts': { input: 0.5, output: 9 } };
    const opts = { currency: 'USD', dramatistModel: 'gemini-3.8-flash', dramatistThinkingLevel: 'minimal' as const, at: jan };

    const withStaleLive = estimateCostForChars(100_000, { ...opts, livePrices: stale });
    const builtIn = estimateCostForChars(100_000, opts);
    expect(withStaleLive.llm).toBeCloseTo(builtIn.llm, 6);
    expect(withStaleLive.tts).toBeCloseTo(builtIn.tts, 6);

    const updated = { 'gemini-3.8-flash': { input: 1.6, output: 8 } };
    const withUpdatedLive = estimateCostForChars(100_000, { ...opts, livePrices: updated });
    expect(withUpdatedLive.llm).toBeGreaterThan(builtIn.llm);
  });
});
