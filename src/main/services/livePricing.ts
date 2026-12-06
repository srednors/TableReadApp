import fs from 'node:fs';
import path from 'node:path';
import { CONFIG_DIR } from './configStore';
import {
  LIVE_PRICING_URL,
  extractGeminiPrices,
  isLivePricingFresh,
  type LivePricing,
  type LivePricingResult
} from '../../shared/livePricing';

const PRICING_FILE = path.join(CONFIG_DIR, 'pricing.json');
const FETCH_TIMEOUT_MS = 20000;

function readCached(): LivePricing | null {
  try {
    if (!fs.existsSync(PRICING_FILE)) return null;
    const parsed = JSON.parse(fs.readFileSync(PRICING_FILE, 'utf-8'));
    if (parsed?.source === 'litellm' && typeof parsed.fetchedAt === 'string' && parsed.models) {
      return parsed as LivePricing;
    }
  } catch (e) {
    console.warn('[Live Pricing] Ignoring unreadable price cache:', e);
  }
  return null;
}

async function download(): Promise<LivePricing> {
  const res = await fetch(LIVE_PRICING_URL, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
  if (!res.ok) throw new Error(`Price list download failed (HTTP ${res.status})`);
  const models = extractGeminiPrices(await res.json());
  if (Object.keys(models).length === 0) {
    throw new Error('Price list contained no Gemini prices');
  }
  return { source: 'litellm', fetchedAt: new Date().toISOString(), models };
}

let inFlight: Promise<LivePricingResult> | null = null;

/**
 * Returns Gemini prices, downloading them at most once a day.
 * On failure the last saved copy is returned with the error, so estimates keep working offline.
 */
export function getLivePricing(forceRefresh = false): Promise<LivePricingResult> {
  const cached = readCached();
  if (!forceRefresh && isLivePricingFresh(cached)) {
    return Promise.resolve({ pricing: cached });
  }
  if (inFlight) return inFlight;

  inFlight = download()
    .then((pricing) => {
      try {
        fs.writeFileSync(PRICING_FILE, JSON.stringify(pricing, null, 2), 'utf-8');
      } catch (e) {
        console.warn('[Live Pricing] Could not save price cache:', e);
      }
      return { pricing };
    })
    .catch((err: any) => {
      const error = err?.name === 'TimeoutError' ? 'Price list download timed out' : err?.message || String(err);
      console.warn('[Live Pricing] Refresh failed:', error);
      return { pricing: cached, error };
    })
    .finally(() => {
      inFlight = null;
    });
  return inFlight;
}
