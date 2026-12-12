import { delay, joinPath, platform } from '../../tauri/platform';
import type { OutlineCleanProgress, OutlineCleanResult } from '../../shared/outlineClean';
import { inspectDocsOutline, type DocsOutlineRequest, type DocsOutlineResponse } from './docsOutlinePage';
import { restoreDocsOutlinePage, type DocsOutlineRestoreRequest, type DocsOutlineRestoreResponse } from './docsOutlineRestorePage';
import { compareOutlineHeadings, normalizeOutlineLabel, type OutlineSource } from './outlineHeadings';

const CHROME_SCRIPT = `
on matches(pageURL, docURL, tabQuery)
  considering case
    if pageURL is docURL or pageURL starts with (docURL & "#") then return tabQuery is "tab=t.0"
    if pageURL starts with (docURL & "?") then
      set oldDelimiters to AppleScript's text item delimiters
      set AppleScript's text item delimiters to {"?", "&", "#"}
      set urlParts to text items of pageURL
      set AppleScript's text item delimiters to oldDelimiters
      repeat with urlPart in urlParts
        if urlPart starts with "tab=" then return contents of urlPart is tabQuery
      end repeat
      return tabQuery is "tab=t.0"
    end if
    return false
  end considering
end matches

on run argv
  set docURL to item 1 of argv
  set tabQuery to item 2 of argv
  set scriptSource to item 3 of argv
  with timeout of APPLE_EVENT_TIMEOUT seconds
    tell application CHROME_APPLICATION
      if not running then return "TAB_NOT_FOUND"
      repeat with browserWindow in windows
        set activePage to active tab of browserWindow
        if my matches(URL of activePage, docURL, tabQuery) then
          return execute activePage javascript scriptSource
        end if
        repeat with browserTab in tabs of browserWindow
          if my matches(URL of browserTab, docURL, tabQuery) then
            return execute browserTab javascript scriptSource
          end if
        end repeat
      end repeat
    end tell
  end timeout
  return "TAB_NOT_FOUND"
end run
`;

type InspectOutline = (request: DocsOutlineRequest) => Promise<DocsOutlineResponse>;
type RestoreOutlineHeading = (request: DocsOutlineRestoreRequest, signal: AbortSignal) => Promise<DocsOutlineRestoreResponse>;

async function runChromeDocsScript(docId: string, tabId: string, pageScript: string, initialRead = false): Promise<unknown> {
  const chromeCandidates = [
    '/Applications/Google Chrome.app',
    joinPath(platform.homeDir(), 'Applications', 'Google Chrome.app')
  ];
  let chromePath: string | undefined;
  for (const candidate of chromeCandidates) {
    if (await platform.exists(candidate)) {
      chromePath = candidate;
      break;
    }
  }
  if (!chromePath) {
    return { status: 'unavailable', message: 'Install Google Chrome to use Clean Outline.' };
  }
  // The initial read may display macOS's one-time Automation prompt.
  const eventTimeoutSeconds = initialRead ? 30 : 6;
  const chromeScript = CHROME_SCRIPT
    .replace('CHROME_APPLICATION', () => JSON.stringify(chromePath))
    .replace('APPLE_EVENT_TIMEOUT', String(eventTimeoutSeconds));
  const docURL = `https://docs.google.com/document/d/${docId}/edit`;
  const result = await platform.execCommand(
    '/usr/bin/osascript',
    ['-e', chromeScript, docURL, `tab=${tabId}`, pageScript],
    eventTimeoutSeconds * 1000 + 1_500
  );
  if (!result.ok) {
    if (/JavaScript through AppleScript|Allow JavaScript from Apple Events/i.test(result.stderr)) {
      return { status: 'unavailable', message: 'In Chrome, enable View → Developer → Allow JavaScript from Apple Events, then try again.' };
    }
    if (/-1743|Not authorized to send Apple events/i.test(result.stderr)) {
      return { status: 'unavailable', message: 'Allow TableRead to control Google Chrome in macOS System Settings → Privacy & Security → Automation.' };
    }
    throw new Error('Chrome did not respond. Check Chrome and any macOS Automation prompt, then try again.');
  }
  const output = result.stdout.trim();
  if (output === 'TAB_NOT_FOUND') {
    return { status: 'unavailable', message: 'Open the loaded screenplay’s first document tab in Google Chrome, then try again.' };
  }
  try {
    return JSON.parse(output);
  } catch {
    throw new Error('Chrome returned an unreadable outline response.');
  }
}

export const inspectChromeOutline: InspectOutline = async (request) => {
  const script = `JSON.stringify((${inspectDocsOutline.toString()})(${JSON.stringify(request)}, ${compareOutlineHeadings.toString()}, ${normalizeOutlineLabel.toString()}))`;
  const result = await runChromeDocsScript(request.docId, request.tabId, script, request.initialRead) as DocsOutlineResponse;
  if (result?.status !== 'ready' && result?.status !== 'unavailable') {
    throw new Error('Chrome returned an unreadable outline response.');
  }
  return result;
};

const restoreChromeHeading: RestoreOutlineHeading = async (request, signal) => {
  let navigated = false;
  // Allow one pass to navigate and two checks for the annotated canvas to catch up.
  for (let attempt = 0; attempt < 3 && !signal.aborted; attempt++) {
    const input = { ...request, reposition: attempt === 1 && !navigated };
    const script = `JSON.stringify((${restoreDocsOutlinePage.toString()})(${JSON.stringify(input)}, ${normalizeOutlineLabel.toString()}))`;
    const result = await runChromeDocsScript(request.docId, request.tabId, script) as DocsOutlineRestoreResponse;
    if (result?.status === 'clicked' || result?.status === 'skipped' || result?.status === 'unavailable') return result;
    if (result?.status !== 'navigated' && result?.status !== 'waiting') {
      throw new Error('Chrome returned an unreadable heading restoration response.');
    }
    navigated ||= result.status === 'navigated';
    if (attempt < 2) await delay(300);
  }
  return { status: 'skipped' };
};

export async function cleanDocsOutline(
  docId: string,
  source: OutlineSource,
  report: (progress: OutlineCleanProgress) => void,
  stop: AbortSignal,
  inspect: InspectOutline = inspectChromeOutline,
  restore: RestoreOutlineHeading = restoreChromeHeading
): Promise<OutlineCleanResult> {
  if (!source.sceneHeadings.length) {
    return { status: 'incomplete', message: 'The screenplay tab has no non-empty Heading 1 paragraphs to verify. Cleanup stopped.' };
  }
  const repairController = new AbortController();
  const forwardStop = () => repairController.abort();
  if (stop.aborted) {
    repairController.abort();
  } else {
    stop.addEventListener('abort', forwardStop, { once: true });
  }
  let timedOut = false;
  const watchdogTimer = setTimeout(() => {
    timedOut = true;
    repairController.abort();
  }, 5 * 60_000);
  const repairSignal = repairController.signal;
  const attemptedHeadingIds = new Set<string>();
  let progress: OutlineCleanProgress | undefined;
  let issue: string | undefined;
  let retrying = false;
  let stalled = false;
  let bridgeFailed = false;
  let unconfirmedBatch = false;
  let maxClicks = 0;
  let skipRowIds: string[] = [];
  let initialRemaining: number | undefined;
  let repairFailure: string | undefined;

  try {
    while (!timedOut) {
    if (stop.aborted && maxClicks === 0 && !bridgeFailed) return { status: 'stopped', progress };
    let result: DocsOutlineResponse;
    try {
      result = await inspect({
        ...source,
        docId,
        skipRowIds,
        initialRead: !progress && !bridgeFailed && !attemptedHeadingIds.size,
        maxClicks: stop.aborted ? 0 : maxClicks
      });
    } catch (error) {
      if (bridgeFailed) return { status: 'incomplete', progress, message: (error as Error).message };
      // A timed-out Apple Event may have applied its click before the response was lost.
      // Read the current outline before issuing another click.
      bridgeFailed = true;
      maxClicks = 0;
      await delay(250);
      continue;
    }

    if (result.status === 'unavailable') {
      const issues = result.headingIssues;
      if (!repairFailure && issues?.length && issues.every(issue => issue.reason === 'missing')) {
        if (stop.aborted) return { status: 'stopped', progress };
        const possibleIds = new Set(issues.flatMap(issue => issue.headingIds));
        const next = source.sceneHeadings.find(heading =>
          heading.headingId && possibleIds.has(heading.headingId) && !attemptedHeadingIds.has(heading.headingId)
        );
        if (next?.headingId && !repairSignal.aborted) {
          attemptedHeadingIds.add(next.headingId);
          try {
            const repair = await restore({
              docId, tabId: source.tabId, headingId: next.headingId, label: next.label
            }, repairSignal);
            if (repair.status === 'unavailable') repairFailure = repair.message;
            if (repair.status === 'clicked') await delay(150);
          } catch {
            repairFailure = 'Chrome did not confirm the scene heading repair.';
          }
          // Validate the live outline before allowing any further Remove clicks.
          maxClicks = 0;
          continue;
        }
      }
      return {
        status: 'incomplete',
        progress,
        message: repairFailure || result.message,
        ...(result.headingIssues?.length && {
          headingIssues: { tabId: source.tabId, entries: result.headingIssues }
        })
      };
    }
    if (result.kept !== source.sceneHeadings.length) {
      return { status: 'incomplete', progress, message: 'The outline no longer matches the screenplay’s Heading 1 entries.' };
    }
    repairFailure = undefined;
    const isReconciliation = bridgeFailed;
    bridgeFailed = false;
    initialRemaining ??= result.remaining;
    const previous = progress;
    if (previous && result.remaining > previous.remaining) {
      return { status: 'incomplete', progress, message: 'New outline entries appeared during cleaning. Review the outline before retrying.' };
    }
    progress = {
      removed: initialRemaining - result.remaining,
      remaining: result.remaining,
      kept: result.kept
    };
    report(progress);
    if (progress.remaining === 0) return { status: 'complete', progress };
    if (stop.aborted) return { status: 'stopped', progress };

    const madeProgress = previous?.remaining !== progress.remaining;
    if (madeProgress) {
      unconfirmedBatch = false;
    } else if (isReconciliation) {
      if (unconfirmedBatch) {
        return { status: 'incomplete', progress, message: 'Chrome twice lost contact during a batch. Retry to check the live outline.' };
      }
      unconfirmedBatch = true;
    }
    const foundDeferred = result.deferredRowIds.some(id => !skipRowIds.includes(id));
    issue = result.issue || issue;
    skipRowIds = result.deferredRowIds;
    if (result.actionable === 0) {
      if (retrying) return { status: 'incomplete', progress, message: issue };
      // Finish the rest of the outline first, then re-find the rows that failed once.
      retrying = true;
      skipRowIds = [];
      stalled = false;
      maxClicks = 0;
      await delay(200);
      continue;
    }
    if (maxClicks && !madeProgress && !foundDeferred) {
      if (stalled) return { status: 'incomplete', progress, message: issue || 'Google Docs stopped responding to outline changes.' };
      stalled = true;
      await delay(200);
    } else {
      stalled = false;
    }
    maxClicks = 30;
    }

    return { status: 'incomplete', progress, message: 'The outline run reached its time limit. Retry to continue from the live outline.' };
  } finally {
    clearTimeout(watchdogTimer);
    stop.removeEventListener('abort', forwardStop);
  }
}
