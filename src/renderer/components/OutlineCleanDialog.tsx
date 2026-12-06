import React, { useEffect, useRef, useState } from 'react';
import type { OutlineCleanProgress, OutlineCleanResult } from '../../shared/outlineClean';

interface OutlineCleanDialogProps {
  docId: string;
  title: string;
  onClose: () => void;
}

export function OutlineCleanDialog({ docId, title, onClose }: OutlineCleanDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const runningRef = useRef(false);
  const [running, setRunning] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [progress, setProgress] = useState<OutlineCleanProgress>();
  const [result, setResult] = useState<OutlineCleanResult>();
  const api = window.electronAPI;
  const headingIssues = result?.headingIssues;

  useEffect(() => {
    const dialog = dialogRef.current;
    dialog?.showModal();
    const unsubscribe = api.onOutlineProgress?.(next => {
      if (runningRef.current) setProgress(next);
    });
    return () => {
      unsubscribe?.();
      dialog?.close();
    };
  }, [api]);

  async function run() {
    if (runningRef.current || !api.cleanOutline) return;
    runningRef.current = true;
    setRunning(true);
    setProgress(undefined);
    setResult(undefined);
    try {
      const next = await api.cleanOutline(docId);
      if (next.progress) setProgress(next.progress);
      setResult(next);
    } catch {
      setResult({ status: 'incomplete', message: 'TableRead lost contact with the outline cleaner. Retry to check the live outline.' });
    } finally {
      runningRef.current = false;
      setRunning(false);
      setStopping(false);
    }
  }

  async function stop() {
    setStopping(true);
    try {
      await api.stopOutlineClean?.();
    } catch {
      setStopping(false);
    }
  }

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="outline-clean-title"
      onCancel={event => {
        event.preventDefault();
        if (!runningRef.current) onClose();
      }}
      className="m-auto w-11/12 max-w-md rounded-xl border border-script-border bg-script-panel p-5 text-slate-200 shadow-xl backdrop:bg-black/70"
    >
      <h2 id="outline-clean-title" className="text-base font-bold text-white">Clean Google Docs Outline</h2>
      <p className="mt-2 break-words text-sm text-slate-300">
        Restore missing Heading 1 entries and remove other headings from the outline for <strong>{title}</strong>.
      </p>
      <div className="mt-3 space-y-2 text-sm text-slate-300" role="status">
        {running && <p>{stopping ? 'Stopping after the current step…' : progress ? 'Cleaning outline…' : 'Checking and restoring scene headings in Chrome…'}</p>}
        {progress && <p>{progress.removed} removed · {progress.remaining} remaining · {progress.kept} Heading 1 kept</p>}
        {result?.status === 'complete' && <p className="text-emerald-300">Outline cleanup complete.</p>}
        {result?.status === 'stopped' && <p>Cleanup stopped. Retry to continue from the live outline.</p>}
        {result?.status === 'incomplete' && <p className="text-amber-300">{result.message || 'Some entries remain. Retry to check the live outline.'}</p>}
      </div>
      {headingIssues && (
        <div className="mt-3 space-y-2 text-xs text-slate-300">
          {headingIssues.entries.some(entry => entry.reason === 'missing') && (
            <p>To restore a missing heading, select its text in Google Docs, right-click and choose <strong>Add to document outline</strong>. Then click Retry.</p>
          )}
          <ul className="max-h-48 space-y-2 overflow-y-auto rounded-md border border-script-border p-2">
            {headingIssues.entries.map(entry => (
              <li key={entry.label} className="break-words">
                <span className="font-medium">{entry.label}</span>
                <span className="ml-1.5 text-slate-400">
                  {entry.reason === 'missing'
                    ? `${entry.expected - entry.found} of ${entry.expected} missing`
                    : 'Shared heading text. Check in Docs.'}
                </span>
                {entry.headingIds.length > 0 && <div className="mt-1 flex flex-wrap gap-x-2 gap-y-1">
                  {entry.headingIds.map((id, index) => (
                    <button
                      key={id}
                      type="button"
                      className="rounded-sm text-blue-300 underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-400"
                      aria-label={`Open ${entry.label} in Google Docs, occurrence ${index + 1}`}
                      onClick={() => void api.openExternal(`https://docs.google.com/document/d/${encodeURIComponent(docId)}/edit?tab=${encodeURIComponent(headingIssues.tabId)}#heading=${encodeURIComponent(id)}`)}
                    >
                      {entry.headingIds.length === 1 ? 'Open heading' : `Open occurrence ${index + 1}`}
                    </button>
                  ))}
                </div>}
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="mt-5 flex flex-wrap justify-end gap-2">
        {running ? (
          <button type="button" onClick={() => void stop()} disabled={stopping}
            className="rounded-md border border-script-border bg-script-card px-3 py-1.5 text-xs hover:bg-slate-700 disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-400">
            Stop
          </button>
        ) : (
          <>
            <button type="button" onClick={onClose}
              className="rounded-md border border-script-border bg-script-card px-3 py-1.5 text-xs hover:bg-slate-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-400">
              {result ? 'Close' : 'Cancel'}
            </button>
            {result?.status !== 'complete' && (
              <button type="button" onClick={() => void run()}
                className="rounded-md bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-500 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-400">
                {result ? 'Retry' : 'Clean Outline'}
              </button>
            )}
          </>
        )}
      </div>
    </dialog>
  );
}
