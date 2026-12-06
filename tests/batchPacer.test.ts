import { describe, it, expect } from 'vitest';
import {
  applyChunkSelection,
  BatchUsagePacer,
  sleepCancellable
} from '../src/renderer/services/batchPacer';

describe('applyChunkSelection', () => {
  const visible = [0, 1, 2, 3, 4, 5];

  it('selects a single section on plain click', () => {
    const res = applyChunkSelection({
      visibleIndices: visible,
      currentSelection: new Set([0, 1, 2]),
      anchorIndex: 0,
      activeIndex: 0,
      targetIndex: 4,
      shiftKey: false,
      metaOrCtrlKey: false
    });
    expect(Array.from(res.selected)).toEqual([4]);
    expect(res.anchor).toBe(4);
  });

  it('selects contiguous forward and reverse ranges on Shift+click', () => {
    const forward = applyChunkSelection({
      visibleIndices: visible,
      currentSelection: new Set([1]),
      anchorIndex: 1,
      activeIndex: 1,
      targetIndex: 4,
      shiftKey: true,
      metaOrCtrlKey: false
    });
    expect(Array.from(forward.selected).sort((a, b) => a - b)).toEqual([1, 2, 3, 4]);
    expect(forward.anchor).toBe(1);

    const reverse = applyChunkSelection({
      visibleIndices: visible,
      currentSelection: new Set([4]),
      anchorIndex: 4,
      activeIndex: 4,
      targetIndex: 2,
      shiftKey: true,
      metaOrCtrlKey: false
    });
    expect(Array.from(reverse.selected).sort((a, b) => a - b)).toEqual([2, 3, 4]);
    expect(reverse.anchor).toBe(4);
  });

  it('adds and removes individual sections on Cmd/Ctrl+click', () => {
    // Seeds from activeIndex when selection was previously empty
    const added = applyChunkSelection({
      visibleIndices: visible,
      currentSelection: new Set(),
      anchorIndex: null,
      activeIndex: 1,
      targetIndex: 4,
      shiftKey: false,
      metaOrCtrlKey: true
    });
    expect(Array.from(added.selected).sort((a, b) => a - b)).toEqual([1, 4]);

    // Toggling an already-selected item removes it
    const removed = applyChunkSelection({
      visibleIndices: visible,
      currentSelection: added.selected,
      anchorIndex: added.anchor,
      activeIndex: 1,
      targetIndex: 1,
      shiftKey: false,
      metaOrCtrlKey: true
    });
    expect(Array.from(removed.selected)).toEqual([4]);
  });

  it('unions Shift+Cmd range with existing selection and respects filtered visibility', () => {
    const res = applyChunkSelection({
      visibleIndices: [0, 2, 4, 6],
      currentSelection: new Set([0]),
      anchorIndex: 2,
      activeIndex: 0,
      targetIndex: 6,
      shiftKey: true,
      metaOrCtrlKey: true
    });
    expect(Array.from(res.selected).sort((a, b) => a - b)).toEqual([0, 2, 4, 6]);
  });
});

describe('BatchUsagePacer', () => {
  it('enforces tier-aware minimum spacing and rolling RPM cap', () => {
    const t0 = 1_000_000;
    const freePacer = new BatchUsagePacer({ tier: 'free', modelId: 'test-free-rpm', now: t0 });

    // First request is immediate
    expect(freePacer.getNextWait(1000, t0).waitMs).toBe(0);
    freePacer.recordRequest(1000, t0);

    // Immediately after, must wait ~22s on free tier
    const afterFirst = freePacer.getNextWait(1000, t0 + 2_000);
    expect(afterFirst.waitMs).toBeGreaterThanOrEqual(19_000);
    expect(afterFirst.dailyLimitReached).toBe(false);

    // Second request at t0 + 22s succeeds; third request hits 2 RPM rolling window
    freePacer.recordRequest(1000, t0 + 22_000);
    const afterSecond = freePacer.getNextWait(1000, t0 + 44_000);
    expect(afterSecond.waitMs).toBeGreaterThan(15_000);
    expect(afterSecond.reason).toContain('RPM');
  });

  it('enforces rolling 24h daily safety cap', () => {
    const t0 = 2_000_000;
    const freePacer = new BatchUsagePacer({ tier: 'free', modelId: 'test-free-daily', now: t0 });

    for (let i = 0; i < 8; i++) {
      freePacer.recordRequest(500, t0 + i * 70_000);
    }

    const decision = freePacer.getNextWait(500, t0 + 8 * 70_000);
    expect(decision.dailyLimitReached).toBe(true);
    expect(decision.dailyUsed).toBe(8);
    expect(decision.dailyCap).toBe(8);
  });

  it('adapts interval upward on RPM 429 and stops immediately on daily quota 429', () => {
    const pacer = new BatchUsagePacer({ tier: 'paid', modelId: 'test-paid-backoff', now: 3_000_000 });
    const initialInterval = pacer.getCurrentIntervalMs();

    const rpmErr = new Error(
      'Gemini TTS API error (HTTP 429): Quota exceeded for metric: generativelanguage.googleapis.com/generate_content_requests_per_minute, limit: 10, model: gemini-3.8-flash-tts. Please retry in 12s.'
    );
    const rpmHandling = pacer.handleApiError(rpmErr, 0);
    expect(rpmHandling.action).toBe('retry_after_wait');
    if (rpmHandling.action === 'retry_after_wait') {
      expect(rpmHandling.waitMs).toBeGreaterThanOrEqual(14_000);
    }
    expect(pacer.getCurrentIntervalMs()).toBeGreaterThan(initialInterval);

    const dailyErr = new Error(
      'Gemini TTS API error (HTTP 429): Quota exceeded for metric: generativelanguage.googleapis.com/generate_requests_per_model_per_day, limit: 100. Please retry in 8h10m.'
    );
    const dailyHandling = pacer.handleApiError(dailyErr, 0);
    expect(dailyHandling.action).toBe('stop_daily');
  });

  it('aborts sleepCancellable immediately when Stop All triggers AbortController', async () => {
    const controller = new AbortController();
    const start = Date.now();
    const promise = sleepCancellable(30_000, controller.signal);
    setTimeout(() => controller.abort(), 30);
    const completed = await promise;
    const elapsed = Date.now() - start;

    expect(completed).toBe(false);
    expect(elapsed).toBeLessThan(1000);
  });
});
