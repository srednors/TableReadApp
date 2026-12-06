import { describe, expect, it, vi } from 'vitest';
import { cleanDocsOutline } from '../src/main/services/outlineCleaner';
import { compareOutlineHeadings, normalizeOutlineLabel } from '../src/main/services/outlineHeadings';

const source = { tabId: 't.0', sceneHeadings: [{ label: 'Scene 1', headingId: 'h.one' }] };

function outline(remaining: number, deferredRowIds: string[] = []) {
  return {
    status: 'ready' as const,
    kept: 1,
    remaining,
    deferredRowIds,
    actionable: remaining - deferredRowIds.length
  };
}

describe('Google Docs outline cleaning recovery', () => {
  it('continues to other rows, then re-finds a deferred row on a fresh pass', async () => {
    const inspect = vi.fn()
      .mockResolvedValueOnce(outline(3))
      .mockResolvedValueOnce(outline(2, ['row-with-missing-cross']))
      .mockResolvedValueOnce(outline(1, ['row-with-missing-cross']))
      .mockResolvedValueOnce(outline(1))
      .mockResolvedValueOnce(outline(0));

    const result = await cleanDocsOutline('doc', source, vi.fn(), new AbortController().signal, inspect);

    expect(inspect.mock.calls.map(([request]) => [request.maxClicks, request.skipRowIds])).toEqual([
      [0, []],
      [30, []],
      [30, ['row-with-missing-cross']],
      [0, []],
      [30, []]
    ]);
    expect(result).toEqual({ status: 'complete', progress: { removed: 3, remaining: 0, kept: 1 } });
  });

  it('reads the live outline before sending more clicks after losing a batch response', async () => {
    const inspect = vi.fn()
      .mockResolvedValueOnce(outline(3))
      .mockRejectedValueOnce(new Error('Chrome did not respond'))
      .mockResolvedValueOnce(outline(1))
      .mockResolvedValueOnce(outline(0));
    const report = vi.fn();

    const result = await cleanDocsOutline('doc', source, report, new AbortController().signal, inspect);

    expect(inspect.mock.calls.map(([request]) => request.maxClicks)).toEqual([0, 30, 0, 30]);
    expect(report).toHaveBeenCalledWith({ removed: 2, remaining: 1, kept: 1 });
    expect(result.status).toBe('complete');
  });

  it('leaves a persistently blocked row in place after the retry', async () => {
    const inspect = vi.fn()
      .mockResolvedValueOnce(outline(2))
      .mockResolvedValueOnce(outline(1, ['blocked-row']))
      .mockResolvedValueOnce(outline(1))
      .mockResolvedValueOnce(outline(1, ['blocked-row']));

    const result = await cleanDocsOutline('doc', source, vi.fn(), new AbortController().signal, inspect);

    expect(inspect).toHaveBeenCalledTimes(4);
    expect(result).toMatchObject({ status: 'incomplete', progress: { removed: 1, remaining: 1, kept: 1 } });
  });

  it('stops after the in-flight batch and reports the confirmed count', async () => {
    const stop = new AbortController();
    const inspect = vi.fn().mockResolvedValueOnce(outline(2)).mockImplementationOnce(() => {
      stop.abort();
      return Promise.resolve(outline(1));
    });

    const result = await cleanDocsOutline('doc', source, vi.fn(), stop.signal, inspect);

    expect(inspect).toHaveBeenCalledTimes(2);
    expect(result).toEqual({ status: 'stopped', progress: { removed: 1, remaining: 1, kept: 1 } });
  });

  it('uses the document Heading 1 list on Retry and stops before clicking if a heading is missing', async () => {
    const stop = new AbortController();
    const inspect = vi.fn().mockResolvedValueOnce(outline(3)).mockImplementationOnce(() => {
      stop.abort();
      return Promise.resolve(outline(2));
    });
    await cleanDocsOutline('doc', source, vi.fn(), stop.signal, inspect);

    const check = compareOutlineHeadings(source.sceneHeadings, ['Dialogue', 'Action'], normalizeOutlineLabel);
    const missing = { status: 'unavailable', message: 'Heading 1 missing', headingIssues: check.issues };
    inspect.mockResolvedValue(missing);
    const restore = vi.fn().mockResolvedValue({ status: 'skipped' });
    const result = await cleanDocsOutline('doc', source, vi.fn(), new AbortController().signal, inspect, restore);

    expect(inspect.mock.calls.map(([request]) => request.maxClicks)).toEqual([0, 30, 0, 0]);
    expect(inspect.mock.calls.every(([request]) => request.sceneHeadings === source.sceneHeadings)).toBe(true);
    expect(restore).toHaveBeenCalledTimes(1);
    expect(result).toMatchObject({
      status: 'incomplete',
      headingIssues: { tabId: 't.0', entries: [{ label: 'Scene 1', reason: 'missing', headingIds: ['h.one'] }] }
    });
  });

  it('restores a missing scene from its document heading ID and re-checks before removing another entry', async () => {
    const { issues } = compareOutlineHeadings(source.sceneHeadings, ['Dialogue'], normalizeOutlineLabel);
    const inspect = vi.fn()
      .mockResolvedValueOnce({ status: 'unavailable', message: 'Heading 1 missing', headingIssues: issues })
      .mockResolvedValueOnce(outline(1))
      .mockResolvedValueOnce(outline(0));
    const restore = vi.fn().mockResolvedValue({ status: 'clicked' });

    const result = await cleanDocsOutline('doc', source, vi.fn(), new AbortController().signal, inspect, restore);

    expect(restore).toHaveBeenCalledWith(
      { docId: 'doc', tabId: 't.0', headingId: 'h.one', label: 'Scene 1' }, expect.any(AbortSignal)
    );
    expect(inspect.mock.calls.map(([request]) => request.maxClicks)).toEqual([0, 0, 30]);
    expect(result).toEqual({ status: 'complete', progress: { removed: 1, remaining: 0, kept: 1 } });
  });

  it('tries each verified occurrence for a repeated scene name until the outline confirms both', async () => {
    const duplicateSource = {
      ...source,
      sceneHeadings: [...source.sceneHeadings, { label: 'Scene 1', headingId: 'h.two' }]
    };
    const { issues } = compareOutlineHeadings(duplicateSource.sceneHeadings, ['Scene 1'], normalizeOutlineLabel);
    const missing = { status: 'unavailable', message: 'Heading 1 missing', headingIssues: issues };
    const inspect = vi.fn().mockResolvedValueOnce(missing).mockResolvedValueOnce(missing)
      .mockResolvedValueOnce({ ...outline(0), kept: 2 });
    const restore = vi.fn().mockResolvedValueOnce({ status: 'skipped' }).mockResolvedValueOnce({ status: 'clicked' });

    const result = await cleanDocsOutline('doc', duplicateSource, vi.fn(), new AbortController().signal, inspect, restore);

    expect(restore.mock.calls.map(([request]) => request.headingId)).toEqual(['h.one', 'h.two']);
    expect(inspect.mock.calls.map(([request]) => request.maxClicks)).toEqual([0, 0, 0]);
    expect(result.status).toBe('complete');
  });

  it('does not inspect Chrome when the source has no Heading 1 paragraphs to protect', async () => {
    const inspect = vi.fn();
    const result = await cleanDocsOutline('doc', { ...source, sceneHeadings: [] }, vi.fn(), new AbortController().signal, inspect);

    expect(result.status).toBe('incomplete');
    expect(inspect).not.toHaveBeenCalled();
  });
});

describe('Heading 1 validation against the Google Docs outline', () => {
  it('protects scene labels after the title disappears and rows shift, including repeated scene names', () => {
    const expected = [{ label: 'Scene 1' }, { label: 'INT. CAFÉ - DAY' }, { label: 'Scene 1' }];
    const compare = (labels: string[]) => compareOutlineHeadings(expected, labels, normalizeOutlineLabel);
    expect([...compare(['Title', 'Scene 1', 'INT. CAFE\u0301\u00A0- DAY', 'Dialogue', 'Scene 1']).protectedIndexes])
      .toEqual([1, 2, 4]);
    const afterRetry = compare(['Scene 1', 'INT. CAFÉ - DAY', 'Dialogue', 'Scene 1']);
    expect([...afterRetry.protectedIndexes]).toEqual([0, 1, 3]);
    expect(afterRetry.inOrder).toBe(true);
    expect(afterRetry.issues).toEqual([]);
  });

  it('reports multiplicity and links when one occurrence of a repeated scene is missing', () => {
    const check = compareOutlineHeadings(
      [{ label: 'Scene', headingId: 'h.one' }, { label: 'Scene', headingId: 'h.two' }],
      ['Action', 'Scene'],
      normalizeOutlineLabel
    );
    expect(check.issues).toEqual([{
      label: 'Scene', expected: 2, found: 1, headingIds: ['h.one', 'h.two'], reason: 'missing'
    }]);
  });

  it('does not count a lower-heading label as proof that an identically named scene is present', () => {
    const check = compareOutlineHeadings(
      [{ label: 'Scene', sharedLabel: true }], ['Scene'], normalizeOutlineLabel
    );
    expect(check.issues).toMatchObject([{ label: 'Scene', reason: 'ambiguous' }]);
  });
});
