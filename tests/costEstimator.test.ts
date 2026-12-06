import { describe, it, expect } from 'vitest';
import {
  estimateCostForChars,
  estimateChunkCost,
  estimateDocumentCost
} from '../src/renderer/services/costEstimator';
import { ScreenplayChunk } from '../src/renderer/types/screenplay';

describe('Cost Estimator', () => {
  it('estimates costs in GBP by default', () => {
    const cost = estimateCostForChars(1000);
    expect(cost.currencySymbol).toBe('£');
    expect(cost.total).toBeGreaterThan(0);
    expect(cost.formatted.startsWith('£')).toBe(true);
  });

  it('calculates zero LLM cost when dramatist is bypassed', () => {
    const normal = estimateCostForChars(2000, { dramatistModel: 'gemini-3.5-flash-lite' });
    const bypassed = estimateCostForChars(2000, { dramatistModel: 'bypass' });

    expect(normal.llm).toBeGreaterThan(0);
    expect(bypassed.llm).toBe(0);
    expect(bypassed.total).toBe(bypassed.tts);
  });

  it('supports USD and EUR currencies', () => {
    const usd = estimateCostForChars(1500, { currency: 'USD' });
    const gbp = estimateCostForChars(1500, { currency: 'GBP' });
    const eur = estimateCostForChars(1500, { currency: 'EUR' });

    expect(usd.currencySymbol).toBe('$');
    expect(gbp.currencySymbol).toBe('£');
    expect(eur.currencySymbol).toBe('€');

    // USD total should be higher than GBP total given ~0.78 exchange rate
    expect(usd.total).toBeGreaterThan(gbp.total);
  });

  it('estimates chunk and document costs accurately', () => {
    const mockChunk1: ScreenplayChunk = {
      chunkIndex: 0,
      sceneNumber: 1,
      partNumber: 1,
      totalParts: 1,
      title: 'Sc. 1: Test Scene',
      slugline: 'INT. OFFICE - DAY',
      rawText: 'Hello world. This is a test line for character dialogue.',
      elements: [],
      status: 'idle',
      contentHash: 'hash1'
    };

    const mockChunk2: ScreenplayChunk = {
      chunkIndex: 1,
      sceneNumber: 2,
      partNumber: 1,
      totalParts: 1,
      title: 'Sc. 2: Another Scene',
      slugline: 'EXT. STREET - NIGHT',
      rawText: 'Footsteps echo down the dark deserted alleyway.',
      elements: [],
      status: 'idle',
      contentHash: 'hash2'
    };

    const chunk1Cost = estimateChunkCost(mockChunk1);
    expect(chunk1Cost.total).toBeGreaterThan(0);

    const docCost = estimateDocumentCost([mockChunk1, mockChunk2]);
    expect(docCost.total).toBeGreaterThan(chunk1Cost.total);
  });

  it('prices the Dramatist per model and applies dated price changes', () => {
    const dec = new Date('2026-12-15T12:00:00Z');
    const jan = new Date('2027-01-02T12:00:00Z');
    const opts = { currency: 'USD', dramatistThinkingLevel: 'minimal' as const };

    const flashDec = estimateCostForChars(100_000, { ...opts, dramatistModel: 'gemini-3.8-flash', at: dec });
    const flashJan = estimateCostForChars(100_000, { ...opts, dramatistModel: 'gemini-3.8-flash', at: jan });
    const hydrogenDec = estimateCostForChars(100_000, { ...opts, dramatistModel: 'gemini-4-hydrogen', at: dec });
    const liteDec = estimateCostForChars(100_000, { ...opts, dramatistModel: 'gemini-3.5-flash-lite', at: dec });

    expect(hydrogenDec.llm).toBeCloseTo(flashDec.llm * 2, 6);
    expect(flashJan.llm).toBeCloseTo(hydrogenDec.llm, 6);
    expect(liteDec.llm).toBeLessThan(flashDec.llm);
    expect(flashJan.tts).toBeCloseTo(flashDec.tts * 2, 6);
  });

  it('adds thinking tokens to the Dramatist output estimate', () => {
    const base = { currency: 'USD', dramatistModel: 'gemini-4-hydrogen' };
    const minimal = estimateCostForChars(50_000, { ...base, dramatistThinkingLevel: 'minimal' });
    const low = estimateCostForChars(50_000, { ...base, dramatistThinkingLevel: 'low' });
    const modelDefault = estimateCostForChars(50_000, { ...base, dramatistThinkingLevel: 'default' });

    expect(low.llm).toBeGreaterThan(minimal.llm);
    expect(modelDefault.llm).toBeGreaterThan(low.llm);
  });
});
