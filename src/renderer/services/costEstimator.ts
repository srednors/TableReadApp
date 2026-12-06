import { ScreenplayChunk } from '../types/screenplay';
import {
  buildDramatistThinkingConfig,
  type DramatistThinkingLevel
} from '../../shared/dramatistThinking';
import type { LiveModelPrice } from '../../shared/livePricing';

export interface CostBreakdown {
  llm: number;
  tts: number;
  total: number;
  formatted: string;
  currencySymbol: string;
}

const EXCHANGE_RATES: Record<string, number> = {
  GBP: 0.78,
  USD: 1.0,
  EUR: 0.92
};

const CURRENCY_SYMBOLS: Record<string, string> = {
  GBP: '£',
  USD: '$',
  EUR: '€'
};

export interface CostEstimatorOptions {
  dramatistModel?: string;
  dramatistThinkingLevel?: DramatistThinkingLevel;
  ttsModel?: string;
  currency?: string;
  /** Date the estimate is for; defaults to now. Prices below change on fixed dates. */
  at?: Date;
  /** Prices downloaded at runtime, keyed by model id. Used ahead of the built-in table. */
  livePrices?: Record<string, LiveModelPrice>;
}

/** USD per 1M tokens. `from` is the first day (UTC, ISO date) a rate applies. */
interface DatedRate {
  from?: string;
  input: number;
  output: number;
}

interface ModelPricing {
  match: RegExp;
  rates: DatedRate[];
}

/**
 * Gemini API standard paid-tier list prices, checked on PRICING_CHECKED_ON.
 * Google publishes no pricing API; live prices from the LiteLLM list replace these
 * when available. The table still matters offline, and for scheduled price changes
 * the live list may not have caught up with yet. First match wins.
 */
export const PRICING_CHECKED_ON = '2026-12-06';

const DRAMATIST_PRICING: ModelPricing[] = [
  { match: /hydrogen/i, rates: [{ input: 1.5, output: 7.5 }] },
  { match: /flash-lite/i, rates: [{ input: 0.3, output: 2.5 }] },
  {
    // Introductory rate doubles on 1 Jan 2027.
    match: /^gemini-3\.8-flash$/i,
    rates: [
      { input: 0.75, output: 3.75 },
      { from: '2027-01-01', input: 1.5, output: 7.5 }
    ]
  },
  { match: /./, rates: [{ input: 0.75, output: 3.75 }] }
];

const TTS_PRICING: ModelPricing[] = [
  { match: /flash-lite/i, rates: [{ input: 0.5, output: 6.0 }] },
  {
    match: /^gemini-3\.8-flash-tts$/i,
    rates: [
      { input: 0.5, output: 9.0 },
      { from: '2027-01-01', input: 1.0, output: 18.0 }
    ]
  },
  { match: /./, rates: [{ input: 0.5, output: 9.0 }] }
];

/**
 * Rough extra output spent on thinking, as a share of the visible output.
 * Gemini 3+ models default to High when no level is sent.
 */
const THINKING_OUTPUT_SHARE: Record<DramatistThinkingLevel, number> = {
  minimal: 0,
  low: 0.25,
  medium: 0.6,
  high: 1.0,
  default: 1.0
};

function rateFor(
  pricing: ModelPricing[],
  model: string,
  at: Date,
  livePrices?: Record<string, LiveModelPrice>
): { input: number; output: number } {
  const entry = pricing.find((p) => p.match.test(model)) ?? pricing[pricing.length - 1];
  const day = at.toISOString().slice(0, 10);
  let builtIn = entry.rates[0];
  for (const r of entry.rates) {
    if (!r.from || r.from <= day) builtIn = r;
  }

  const live = livePrices?.[model];
  if (!live) return builtIn;

  // A price rise announced after the live list was last updated: trust the schedule until the list catches up.
  const scheduledRiseInEffect =
    Boolean(builtIn.from) && builtIn.from! > PRICING_CHECKED_ON && builtIn.output > live.output;
  return scheduledRiseInEffect ? builtIn : live;
}

/**
 * Calculates estimated commercial API cost for a given text character length.
 */
export function estimateCostForChars(
  charCount: number,
  options: CostEstimatorOptions = {}
): CostBreakdown {
  const currency = options.currency?.toUpperCase() || 'GBP';
  const rate = EXCHANGE_RATES[currency] || 0.78;
  const symbol = CURRENCY_SYMBOLS[currency] || '£';
  const at = options.at ?? new Date();

  if (!charCount || charCount <= 0) {
    return { llm: 0, tts: 0, total: 0, formatted: `${symbol}0.00`, currencySymbol: symbol };
  }

  // 1. LLM Dramatist Stage
  let llmUSD = 0;
  if (options.dramatistModel !== 'bypass') {
    const model = options.dramatistModel || 'gemini-3.5-flash-lite';
    const { input, output } = rateFor(DRAMATIST_PRICING, model, at, options.livePrices);
    const thinking = buildDramatistThinkingConfig(model, options.dramatistThinkingLevel);
    const thinkingShare = THINKING_OUTPUT_SHARE[
      (thinking?.thinkingLevel as DramatistThinkingLevel | undefined) ?? 'default'
    ];

    const inputTokens = 500 + Math.ceil(charCount / 4); // ~500 system prompt tokens + script tokens
    const visibleOutputTokens = Math.ceil((charCount / 4) * 1.05);
    const outputTokens = visibleOutputTokens * (1 + thinkingShare);

    llmUSD = (inputTokens * input + outputTokens * output) / 1_000_000;
  }

  // 2. TTS Generation Stage. Audio is 25 tokens per second; ~1.92 audio tokens per character at table-read pace.
  const ttsRate = rateFor(TTS_PRICING, options.ttsModel || 'gemini-3.8-flash-tts', at, options.livePrices);
  const ttsAudioTokens = charCount * 1.92;
  const ttsUSD = (ttsAudioTokens * ttsRate.output + (charCount / 4) * ttsRate.input) / 1_000_000;

  const llm = llmUSD * rate;
  const tts = ttsUSD * rate;
  const total = llm + tts;

  const formatted =
    total < 0.005
      ? `${symbol}${total.toFixed(4)}`
      : total < 0.1
      ? `${symbol}${total.toFixed(3)}`
      : `${symbol}${total.toFixed(2)}`;

  return {
    llm,
    tts,
    total,
    formatted,
    currencySymbol: symbol
  };
}

/**
 * Calculates estimated API cost for a single screenplay chunk.
 */
export function estimateChunkCost(
  chunk: ScreenplayChunk,
  options: CostEstimatorOptions = {}
): CostBreakdown {
  const chars = chunk.charCount ?? chunk.rawText?.length ?? chunk.elements?.reduce((acc, el) => acc + (el.raw?.length || 0), 0) ?? 0;
  return estimateCostForChars(chars, options);
}

/**
 * Calculates total estimated API cost across all chunks in a document.
 */
export function estimateDocumentCost(
  chunks: ScreenplayChunk[],
  options: CostEstimatorOptions = {}
): CostBreakdown {
  let totalChars = 0;
  for (const c of chunks) {
    totalChars += c.charCount ?? c.rawText?.length ?? c.elements?.reduce((acc, el) => acc + (el.raw?.length || 0), 0) ?? 0;
  }

  const breakdown = estimateCostForChars(totalChars, options);
  return breakdown;
}
