import { parseApiError } from './apiErrorParser';

export interface BatchProgressState {
  isRunning: boolean;
  totalCount: number;
  completedCount: number;
  skippedCount: number;
  failedCount: number;
  currentChunkIndex: number | null;
  queuedIndices: number[];
  waitingSeconds: number;
  waitingReason: string | null;
  statusMessage: string | null;
  stoppedByUser: boolean;
}

export const INITIAL_BATCH_STATE: BatchProgressState = {
  isRunning: false,
  totalCount: 0,
  completedCount: 0,
  skippedCount: 0,
  failedCount: 0,
  currentChunkIndex: null,
  queuedIndices: [],
  waitingSeconds: 0,
  waitingReason: null,
  statusMessage: null,
  stoppedByUser: false
};

export interface SelectionParams {
  visibleIndices: number[];
  currentSelection: Set<number>;
  anchorIndex: number | null;
  activeIndex: number;
  targetIndex: number;
  shiftKey: boolean;
  metaOrCtrlKey: boolean;
}

/**
 * Computes the contiguous slice of visible chunk indices between anchorIndex and targetIndex.
 */
export function computeSelectionRange(
  visibleIndices: number[],
  anchorIndex: number,
  targetIndex: number
): number[] {
  const startPos = visibleIndices.indexOf(anchorIndex);
  const endPos = visibleIndices.indexOf(targetIndex);
  if (startPos === -1 || endPos === -1) {
    return [targetIndex];
  }
  const lo = Math.min(startPos, endPos);
  const hi = Math.max(startPos, endPos);
  return visibleIndices.slice(lo, hi + 1);
}

/**
 * Applies standard desktop list multi-selection rules (plain click, Shift-range, Cmd/Ctrl-toggle).
 */
export function applyChunkSelection(params: SelectionParams): {
  selected: Set<number>;
  anchor: number;
} {
  const {
    visibleIndices,
    currentSelection,
    anchorIndex,
    activeIndex,
    targetIndex,
    shiftKey,
    metaOrCtrlKey
  } = params;

  if (shiftKey) {
    const anchor = anchorIndex !== null ? anchorIndex : activeIndex;
    const range = computeSelectionRange(visibleIndices, anchor, targetIndex);
    const next = metaOrCtrlKey ? new Set(currentSelection) : new Set<number>();
    for (const idx of range) {
      next.add(idx);
    }
    return { selected: next, anchor };
  }

  if (metaOrCtrlKey) {
    const next =
      currentSelection.size > 0
        ? new Set(currentSelection)
        : new Set<number>(visibleIndices.includes(activeIndex) ? [activeIndex] : []);
    if (next.has(targetIndex)) {
      next.delete(targetIndex);
    } else {
      next.add(targetIndex);
    }
    return { selected: next, anchor: targetIndex };
  }

  return { selected: new Set([targetIndex]), anchor: targetIndex };
}

export interface TierPacingBudget {
  minIntervalMs: number;
  maxIntervalMs: number;
  maxRpm: number;
  maxTpm: number;
  dailySoftCap: number;
}

const TIER_BUDGETS: Record<'free' | 'paid', TierPacingBudget> = {
  // Free Tier Gemini TTS: ~3 RPM, ~10 RPD -> stay conservatively under both
  free: {
    minIntervalMs: 22_000,
    maxIntervalMs: 60_000,
    maxRpm: 2,
    maxTpm: 12_000,
    dailySoftCap: 8
  },
  // Tier 1 Paid Gemini TTS: ~10 RPM, ~100 RPD -> leave headroom for interactive playback
  paid: {
    minIntervalMs: 7_500,
    maxIntervalMs: 45_000,
    maxRpm: 7,
    maxTpm: 24_000,
    dailySoftCap: 85
  }
};

interface UsageEntry {
  timestamp: number;
  estimatedTokens: number;
}

export interface WaitDecision {
  waitMs: number;
  reason: string | null;
  dailyLimitReached: boolean;
  dailyUsed: number;
  dailyCap: number;
}

export type RateLimitHandling =
  | { action: 'retry_after_wait'; waitMs: number; reason: string }
  | { action: 'stop_daily'; message: string }
  | { action: 'stop_fatal'; message: string }
  | { action: 'fail_chunk'; message: string };

const ONE_MINUTE_MS = 60_000;
const ONE_DAY_MS = 24 * 60 * 60 * 1000;
const STORAGE_KEY_PREFIX = 'tableread_batch_tts_usage_v1_';

/**
 * Estimates combined dramatist + TTS token footprint for a section's character count.
 */
export function estimateSectionTokens(charCount: number): number {
  const safeChars = Math.max(0, charCount || 0);
  // Rough ~4 chars/token for input + dramatized/audio overhead
  return Math.max(250, Math.ceil(safeChars / 4) * 2);
}

/**
 * Multi-timeframe adaptive pacer for Gemini batch pre-processing.
 *
 * The Gemini Developer API does not expose a programmatic "remaining quota" endpoint for API keys,
 * so this pacer combines:
 * 1. Tier-aware rolling 60-second RPM and estimated TPM budgets
 * 2. Persistent rolling 24-hour request tracking per model (soft RPD safety cap)
 * 3. Adaptive backoff driven by real HTTP 429/503 RetryInfo responses
 */
export class BatchUsagePacer {
  private readonly tier: 'free' | 'paid';
  private readonly budget: TierPacingBudget;
  private readonly storageKey: string;
  private adaptiveIntervalMs: number;
  private lastRequestAt = 0;
  private minuteWindow: UsageEntry[] = [];
  private dayTimestamps: number[] = [];

  constructor(options: { tier: 'free' | 'paid'; modelId?: string; now?: number }) {
    this.tier = options.tier;
    this.budget = { ...TIER_BUDGETS[options.tier] };
    this.adaptiveIntervalMs = this.budget.minIntervalMs;
    const safeModel = (options.modelId || 'default').replace(/[^a-zA-Z0-9_.-]/g, '_');
    this.storageKey = `${STORAGE_KEY_PREFIX}${safeModel}`;
    this.loadPersistedDayUsage(options.now ?? Date.now());
  }

  public getTier(): 'free' | 'paid' {
    return this.tier;
  }

  public getCurrentIntervalMs(): number {
    return this.adaptiveIntervalMs;
  }

  private loadPersistedDayUsage(now: number): void {
    try {
      if (typeof localStorage === 'undefined') return;
      const raw = localStorage.getItem(this.storageKey);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        this.dayTimestamps = parsed.filter(
          (ts): ts is number => typeof ts === 'number' && now - ts < ONE_DAY_MS && ts <= now + 60_000
        );
      }
    } catch {
      // Ignore storage read issues in restricted/node environments
    }
  }

  private persistDayUsage(): void {
    try {
      if (typeof localStorage === 'undefined') return;
      localStorage.setItem(this.storageKey, JSON.stringify(this.dayTimestamps));
    } catch {
      // Ignore storage write issues
    }
  }

  private pruneWindows(now: number): void {
    this.minuteWindow = this.minuteWindow.filter((e) => now - e.timestamp < ONE_MINUTE_MS);
    const prevLen = this.dayTimestamps.length;
    this.dayTimestamps = this.dayTimestamps.filter((ts) => now - ts < ONE_DAY_MS);
    if (this.dayTimestamps.length !== prevLen) {
      this.persistDayUsage();
    }
  }

  /**
   * Determines how long the batch runner should wait before processing the next section
   * to stay within RPM, TPM, minimum spacing, and 24-hour soft RPD allowances.
   */
  public getNextWait(charCount: number, now: number = Date.now()): WaitDecision {
    this.pruneWindows(now);

    const dailyUsed = this.dayTimestamps.length;
    const dailyCap = this.budget.dailySoftCap;

    if (dailyUsed >= dailyCap) {
      return {
        waitMs: 0,
        reason: `Daily safety cap reached (${dailyUsed}/${dailyCap} requests in the last 24h on ${this.tier} tier)`,
        dailyLimitReached: true,
        dailyUsed,
        dailyCap
      };
    }

    let waitMs = 0;
    let reason: string | null = null;

    // 1. Minimum inter-request spacing (adapts upward if we hit 429/503)
    if (this.lastRequestAt > 0) {
      const spacingWait = this.lastRequestAt + this.adaptiveIntervalMs - now;
      if (spacingWait > waitMs) {
        waitMs = spacingWait;
        reason = 'Pacing requests to protect per-minute quota';
      }
    }

    // 2. Rolling 60-second RPM ceiling
    if (this.minuteWindow.length >= this.budget.maxRpm) {
      const oldest = this.minuteWindow[0];
      const rpmWait = oldest.timestamp + ONE_MINUTE_MS + 500 - now;
      if (rpmWait > waitMs) {
        waitMs = rpmWait;
        reason = `Per-minute request window (${this.minuteWindow.length}/${this.budget.maxRpm} RPM)`;
      }
    }

    // 3. Rolling 60-second estimated TPM ceiling
    const nextTokens = estimateSectionTokens(charCount);
    const usedTokens = this.minuteWindow.reduce((sum, e) => sum + e.estimatedTokens, 0);
    if (this.minuteWindow.length > 0 && usedTokens + nextTokens > this.budget.maxTpm) {
      let projected = usedTokens;
      for (const entry of this.minuteWindow) {
        projected -= entry.estimatedTokens;
        if (projected + nextTokens <= this.budget.maxTpm) {
          const tpmWait = entry.timestamp + ONE_MINUTE_MS + 500 - now;
          if (tpmWait > waitMs) {
            waitMs = tpmWait;
            reason = 'Pacing for per-minute token allowance (TPM)';
          }
          break;
        }
      }
    }

    return {
      waitMs: Math.max(0, Math.ceil(waitMs)),
      reason,
      dailyLimitReached: false,
      dailyUsed,
      dailyCap
    };
  }

  /**
   * Records a TTS generation call against the 60-second and 24-hour tracking windows.
   */
  public recordRequest(charCount: number, now: number = Date.now()): void {
    this.pruneWindows(now);
    const estimatedTokens = estimateSectionTokens(charCount);
    this.lastRequestAt = now;
    this.minuteWindow.push({ timestamp: now, estimatedTokens });
    this.dayTimestamps.push(now);
    this.persistDayUsage();
  }

  /**
   * Classifies an API failure during batch processing and adapts pacing for subsequent chunks.
   */
  public handleApiError(err: unknown, attempt: number): RateLimitHandling {
    const parsed = parseApiError(err);

    // Fatal auth / config errors: stop immediately
    if (
      parsed.httpStatus === 401 ||
      parsed.httpStatus === 403 ||
      /API key is not configured/i.test(parsed.rawMessage)
    ) {
      return { action: 'stop_fatal', message: parsed.summary || parsed.rawMessage };
    }

    // Daily quota exhausted: stop immediately rather than burning retries
    if (
      parsed.quotaScope === 'daily_free' ||
      parsed.quotaScope === 'daily_paid' ||
      (parsed.retryDelay && parsed.retryDelay.totalSeconds > 120)
    ) {
      const resetNote = parsed.retryDelay?.friendlyMessage
        ? ` ${parsed.retryDelay.friendlyMessage}.`
        : '';
      return {
        action: 'stop_daily',
        message: `${parsed.summary}${resetNote}`
      };
    }

    // Short-window RPM/TPM 429 or temporary 503 overload: adaptively slow down and retry
    if (parsed.isQuotaExceeded || parsed.isRateLimit || parsed.httpStatus === 503) {
      this.adaptiveIntervalMs = Math.min(
        this.budget.maxIntervalMs,
        Math.round(this.adaptiveIntervalMs * 1.5)
      );

      if (attempt < 2) {
        const apiDelaySec = parsed.retryDelay?.totalSeconds;
        const fallbackSec = parsed.httpStatus === 503 ? 8 * (attempt + 1) : 15 * (attempt + 1);
        const waitSec = Math.min(120, Math.max(5, (apiDelaySec ?? fallbackSec) + 2));
        return {
          action: 'retry_after_wait',
          waitMs: waitSec * 1000,
          reason:
            parsed.httpStatus === 503
              ? 'Gemini servers busy — backing off before retry'
              : 'Rate limit reached — cooling down before retry'
        };
      }
    }

    return {
      action: 'fail_chunk',
      message: parsed.summary || parsed.rawMessage
    };
  }
}

/**
 * Sleeps for `ms` while reporting remaining whole seconds via `onTick`, resolving early
 * with `false` if `signal` is aborted (e.g. when the user clicks Stop All).
 */
export function sleepCancellable(
  ms: number,
  signal: AbortSignal,
  onTick?: (remainingSeconds: number) => void
): Promise<boolean> {
  if (ms <= 0) return Promise.resolve(!signal.aborted);
  if (signal.aborted) return Promise.resolve(false);

  return new Promise((resolve) => {
    const endAt = Date.now() + ms;
    let settled = false;

    const cleanup = () => {
      clearTimeout(finishTimer);
      clearInterval(tickTimer);
      signal.removeEventListener('abort', onAbort);
    };

    const onAbort = () => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(false);
    };

    const reportTick = () => {
      const remaining = Math.max(0, Math.ceil((endAt - Date.now()) / 1000));
      onTick?.(remaining);
    };

    reportTick();
    signal.addEventListener('abort', onAbort, { once: true });

    const tickTimer = setInterval(reportTick, 500);
    const finishTimer = setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      onTick?.(0);
      resolve(true);
    }, ms);
  });
}
