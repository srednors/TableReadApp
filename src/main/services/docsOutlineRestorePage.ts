import { normalizeOutlineLabel } from './outlineHeadings';

export interface DocsOutlineRestoreRequest {
  docId: string;
  tabId: string;
  headingId: string;
  label: string;
  reposition?: boolean;
}

export type DocsOutlineRestoreResponse =
  | { status: 'navigated' | 'waiting' | 'clicked' | 'skipped' }
  | { status: 'unavailable'; message: string };

// Runs inside the Chrome tab. The heading link positions the caret and the
// annotated canvas supplies the paragraph text and bounds independently.
export function restoreDocsOutlinePage(
  request: DocsOutlineRestoreRequest,
  normalize = normalizeOutlineLabel
): DocsOutlineRestoreResponse {
  const url = new URL(location.href);
  const docId = url.pathname.match(/^\/document\/(?:u\/\d+\/)?d\/([\w-]+)\/edit\/?$/)?.[1];
  if (url.origin !== 'https://docs.google.com' || docId !== request.docId ||
      (url.searchParams.get('tab') || 't.0') !== request.tabId ||
      !/^h\.[\w-]+$/.test(request.headingId)) {
    return { status: 'unavailable', message: 'TableRead could not identify the screenplay heading link.' };
  }
  const anchor = `#heading=${request.headingId}`;
  if (url.hash !== anchor || request.reposition) {
    // A heading can still be in the URL after the user moves the editor caret.
    if (url.hash === anchor) history.replaceState(history.state, '', url.pathname + url.search);
    location.hash = anchor;
    return { status: 'navigated' };
  }

  const carets = [...document.querySelectorAll<HTMLElement>('.kix-cursor-caret')]
    .filter(caret => caret.checkVisibility())
    .map(caret => caret.getBoundingClientRect());
  const targetLabel = normalize(request.label);
  const matching = [...document.querySelectorAll('svg g[role="paragraph"][data-section-type="body"]')].flatMap(group => {
    const glyphs = [...group.querySelectorAll('rect[aria-label][data-font-css]')];
    const first = glyphs[0]?.getBoundingClientRect();
    if (!first || !carets.some(caret => Math.abs(caret.left - first.left) <= 12 &&
        caret.top < first.bottom && caret.bottom > first.top)) return [];

    let text = '';
    let previous = first;
    for (const glyph of glyphs) {
      const bounds = glyph.getBoundingClientRect();
      if (text && (Math.abs(bounds.top - previous.top) > 6 || bounds.left - previous.right > 3)) text += ' ';
      text += glyph.getAttribute('aria-label') || '';
      previous = bounds;
    }
    return normalize(text) === targetLabel ? [first] : [];
  });
  if (matching.length !== 1) return { status: 'waiting' };

  function isHeadingOne() {
    return document.querySelector('[aria-label^="Styles list"]')?.textContent?.trim() === 'Heading 1';
  }
  if (!isHeadingOne()) return { status: 'waiting' };
  if ([...document.querySelectorAll<HTMLElement>('[role="menu"]')].some(menu => menu.checkVisibility())) {
    return { status: 'unavailable', message: 'Close the open Google Docs menu, then retry.' };
  }

  const bounds = matching[0];
  const x = bounds.left + Math.min(8, bounds.width / 2);
  const y = bounds.top + bounds.height / 2;
  const target = document.elementFromPoint(x, y);
  if (!target?.closest('.kix-page-paginated, .kix-page-pageless')) return { status: 'waiting' };

  function fire(element: Element, type: string, options: MouseEventInit) {
    element.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, view: window, ...options }));
  }

  const point = { clientX: x, clientY: y };
  fire(target, 'mousedown', { ...point, button: 2, buttons: 2 });
  fire(target, 'mouseup', { ...point, button: 2 });
  fire(target, 'contextmenu', { ...point, button: 2 });

  const actions = [...document.querySelectorAll<HTMLElement>('.goog-menuitem[role="menuitem"]')].filter(item =>
    item.checkVisibility() && item.getAttribute('aria-disabled') !== 'true' &&
    item.querySelector('.goog-menuitem-label')?.textContent?.trim() === 'Add to document outline'
  );
  if (actions.length !== 1 || !isHeadingOne() || location.hash !== anchor) {
    // This exact Heading 1 may already be in the outline (for repeated scene names).
    fire(target, 'mousedown', { ...point, buttons: 1 });
    fire(target, 'mouseup', point);
    return { status: 'skipped' };
  }

  const action = actions[0];
  const menu = action.getBoundingClientRect();
  const menuPoint = { clientX: menu.left + 5, clientY: menu.top + 5 };
  fire(action, 'mouseover', menuPoint);
  fire(action, 'mousedown', { ...menuPoint, buttons: 1 });
  fire(action, 'mouseup', menuPoint);
  return { status: 'clicked' };
}
