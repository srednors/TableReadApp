import type { OutlineHeadingIssue } from '../../shared/outlineClean';
import { compareOutlineHeadings, normalizeOutlineLabel, type OutlineSource } from './outlineHeadings';

export interface DocsOutlineRequest extends OutlineSource {
  docId: string;
  initialRead?: boolean;
  skipRowIds?: string[];
  maxClicks: number;
}

export type DocsOutlineResponse =
  | { status: 'unavailable'; message: string; headingIssues?: OutlineHeadingIssue[] }
  | {
      status: 'ready';
      kept: number;
      remaining: number;
      deferredRowIds: string[];
      actionable: number;
      issue?: string;
    };

// This entire function is serialized and executed in the matched Google Docs tab.
export function inspectDocsOutline(
  request: DocsOutlineRequest,
  compare = compareOutlineHeadings,
  normalize = normalizeOutlineLabel
): DocsOutlineResponse {
  const url = new URL(location.href);
  const path = url.pathname.match(/^\/document\/(?:u\/\d+\/)?d\/([\w-]+)\/edit\/?$/);
  if (url.origin !== 'https://docs.google.com' || path?.[1] !== request.docId) {
    return { status: 'unavailable', message: 'Open the loaded screenplay in Google Chrome.' };
  }

  const selectedTab = url.searchParams.get('tab');
  if ((selectedTab || 't.0') !== request.tabId) {
    return { status: 'unavailable', message: 'Select the first Google Docs document tab, which TableRead loaded.' };
  }

  if (!request.sceneHeadings.length) {
    return { status: 'unavailable', message: 'The screenplay tab has no non-empty Heading 1 paragraphs to verify. Cleanup stopped.' };
  }

  const selectedChapter = document.querySelector(
    '.chapter-item-label-and-buttons-container[aria-selected="true"]'
  )?.closest('.chapter-item');
  const outline = selectedChapter?.querySelector(':scope > .updating-navigation-item-list');
  const list = outline?.querySelector<HTMLElement>('.navigation-item-list');
  const empty = outline?.querySelector<HTMLElement>('.navigation-widget-empty')?.checkVisibility();
  if (!list?.checkVisibility() && !empty) {
    return { status: 'unavailable', message: 'Expand the outline for the screenplay tab in Google Docs, then try again.' };
  }

  function readLabel(content: HTMLElement) {
    return content.getAttribute('data-tooltip') || content.textContent || '';
  }

  function readRows() {
    return [...(list?.querySelectorAll<HTMLElement>(':scope > .navigation-item') ?? [])].map(row => {
      const content = row.querySelector<HTMLElement>('.navigation-item-content');
      return { row, content, label: content ? readLabel(content) : '' };
    });
  }

  function verifyRows(rows: ReturnType<typeof readRows>): Set<number> | Extract<DocsOutlineResponse, { status: 'unavailable' }> {
    if (rows.some(entry => !entry.label || !entry.row.id) ||
        new Set(rows.map(entry => entry.row.id)).size !== rows.length) {
      return { status: 'unavailable', message: 'TableRead could not identify every row in the Google Docs outline.' };
    }
    const check = compare(request.sceneHeadings, rows.map(entry => entry.label), normalize);
    if (check.issues.length) {
      return {
        status: 'unavailable',
        message: 'TableRead could not verify all Heading 1 entries in the outline. Cleanup stopped.',
        headingIssues: check.issues
      };
    }
    if (!check.inOrder) {
      return { status: 'unavailable', message: 'The outline’s Heading 1 order differs from the screenplay. Refresh Google Docs, then retry.' };
    }
    return check.protectedIndexes;
  }

  const rows = readRows();
  if (!rows.length && !empty) {
    return { status: 'unavailable', message: 'Google Docs has not finished loading the outline. Try again once it is visible.' };
  }
  const protectedIndexes = verifyRows(rows);
  if (!(protectedIndexes instanceof Set)) return protectedIndexes;
  if (!list?.checkVisibility()) {
    return { status: 'unavailable', message: 'Expand the outline for the screenplay tab in Google Docs, then try again.' };
  }
  const protectedRows = rows.filter((_entry, index) => protectedIndexes.has(index));

  function isSameRow({ row, content, label }: (typeof rows)[number]) {
    return row.isConnected && document.getElementById(row.id) === row && !!content &&
      row.contains(content) && readLabel(content) === label;
  }

  function sendMouseEvent(target: HTMLElement, type: string, relatedTarget: HTMLElement | null = null) {
    target.dispatchEvent(new MouseEvent(type, {
      bubbles: true,
      cancelable: true,
      button: 0,
      buttons: type === 'mousedown' ? 1 : 0,
      relatedTarget,
      view: window
    }));
  }

  let issue: string | undefined;
  const end = performance.now() + 450;
  const deferred = new Set(request.skipRowIds);
  const candidates = rows.filter((entry, index) =>
    !protectedIndexes.has(index) && !deferred.has(entry.row.id)
  ).reverse();
  let attempts = 0;
  for (const candidate of candidates) {
    if (attempts >= request.maxClicks || performance.now() >= end) break;
    const { row, content } = candidate;
    if (!content || !isSameRow(candidate)) {
      issue = 'Google Docs refreshed the outline while TableRead was reading it.';
      break;
    }
    attempts++;

    // Docs shares one Remove button across the list and binds it to the hovered row.
    for (const hovered of list.querySelectorAll<HTMLElement>(':scope > .navigation-item.goog-button-hover')) {
      sendMouseEvent(hovered, 'mouseout');
    }
    sendMouseEvent(content, 'mouseover');
    const hovered = list.querySelectorAll(':scope > .navigation-item.goog-button-hover');
    const crosses = list.querySelectorAll<HTMLElement>(
      ':scope > .navigation-widget-row-controls > .navigation-widget-row-controls-suppress[role="button"]'
    );
    const cross = crosses[0];
    if (hovered.length !== 1 || hovered[0] !== row || crosses.length !== 1 ||
        !cross.checkVisibility() || cross.getAttribute('aria-disabled') !== 'false') {
      issue = 'Google Docs did not show a usable Remove from outline button for every row.';
      deferred.add(row.id);
      continue;
    }

    // Closure's button listens for mouse down/up. HTMLElement.click() alone does not activate it.
    sendMouseEvent(cross, 'mouseover', content);
    if (!isSameRow(candidate) || !cross.checkVisibility() ||
        list.querySelector(':scope > .navigation-item.goog-button-hover') !== row) {
      issue = 'The outline changed before a click could be confirmed.';
      deferred.add(row.id);
      break;
    }
    const childCount = list.childElementCount;
    sendMouseEvent(cross, 'mousedown');
    sendMouseEvent(cross, 'mouseup');

    // Re-check the scene headings before allowing another click after a DOM refresh.
    if (!protectedRows.every(isSameRow)) {
      issue = 'Google Docs refreshed the scene headings after a removal.';
      break;
    }
    if (row.isConnected || document.getElementById(row.id)) {
      issue = 'Google Docs did not confirm a removal. TableRead will check the live outline again.';
      deferred.add(row.id);
      break;
    }
    if (list.childElementCount !== childCount - 1) {
      issue = 'Google Docs refreshed the outline after a removal.';
      break;
    }
  }

  if (!list.isConnected) {
    return { status: 'unavailable', message: 'The outline changed during cleaning. Review it before retrying.' };
  }
  const currentRows = readRows();
  const currentProtected = verifyRows(currentRows);
  if (!(currentProtected instanceof Set)) return currentProtected;

  const remaining = currentRows.filter((_entry, index) => !currentProtected.has(index));
  const deferredRowIds = remaining.filter(entry => deferred.has(entry.row.id)).map(entry => entry.row.id);
  return {
    status: 'ready',
    kept: currentProtected.size,
    remaining: remaining.length,
    deferredRowIds,
    actionable: remaining.length - deferredRowIds.length,
    issue
  };
}
