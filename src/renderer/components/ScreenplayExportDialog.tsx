import React, { useEffect, useRef, useState } from 'react';
import type { ScreenplayExportFormat } from '../types/screenplay';

interface ScreenplayExportDialogProps {
  initialAuthor?: string;
  onCancel: () => void;
  onExport: (format: ScreenplayExportFormat, omitWriterDetails: boolean, author: string) => void;
}

export function ScreenplayExportDialog({ initialAuthor = '', onCancel, onExport }: ScreenplayExportDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [format, setFormat] = useState<ScreenplayExportFormat>('pdf');
  const [omitWriterDetails, setOmitWriterDetails] = useState(false);
  const [author, setAuthor] = useState(initialAuthor);

  useEffect(() => {
    const dialog = dialogRef.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="screenplay-export-title"
      onCancel={(event) => {
        event.preventDefault();
        onCancel();
      }}
      className="m-auto w-11/12 max-w-md rounded-xl border border-script-border bg-script-panel p-5 text-slate-200 shadow-xl backdrop:bg-black/70"
    >
      <form onSubmit={(event) => {
        event.preventDefault();
        onExport(format, omitWriterDetails, omitWriterDetails ? '' : author);
      }}>
        <h2 id="screenplay-export-title" className="text-base font-bold text-white">Export Screenplay</h2>
        <label htmlFor="screenplay-export-format" className="mt-4 block text-sm font-medium">Format</label>
        <select
          id="screenplay-export-format"
          value={format}
          onChange={(event) => setFormat(event.target.value === 'kindle' ? 'kindle' : 'pdf')}
          className="mt-1 w-full rounded-md border border-script-border bg-script-card px-2 py-1.5 text-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-400"
        >
          <option value="pdf">PDF</option>
          <option value="kindle">Kindle (.epub)</option>
        </select>
        {format === 'kindle' && (
          <>
            <p className="mt-2 text-xs text-slate-400">Save the EPUB, then upload it with Amazon Send to Kindle.</p>
            {!omitWriterDetails && (
              <div className="mt-4">
                <label htmlFor="screenplay-export-author" className="block text-sm font-medium">Author in ebook library</label>
                <input
                  id="screenplay-export-author"
                  type="text"
                  value={author}
                  onChange={(event) => setAuthor(event.target.value)}
                  className="mt-1 w-full rounded-md border border-script-border bg-script-card px-2 py-1.5 text-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-400"
                />
              </div>
            )}
          </>
        )}
        <div className="mt-4 flex items-start gap-2.5">
          <input
            id="screenplay-export-omit-writer-details"
            type="checkbox"
            checked={omitWriterDetails}
            onChange={(event) => setOmitWriterDetails(event.target.checked)}
            aria-describedby="screenplay-export-omit-writer-details-description"
            className="mt-0.5 h-4 w-4 shrink-0 accent-blue-500 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-400"
          />
          <div>
            <label htmlFor="screenplay-export-omit-writer-details" className="text-sm font-medium text-slate-200">
              Omit writer details
            </label>
            <p id="screenplay-export-omit-writer-details-description" className="mt-0.5 text-xs text-slate-400">
              {format === 'pdf'
                ? 'Keeps the title page and removes writer credits, contact details, and PDF author metadata.'
                : 'Keeps just the screenplay title on the opening page and leaves the ebook author field blank.'}
            </p>
          </div>
        </div>
        <div className="mt-5 flex justify-end gap-2">
          <button type="button" onClick={onCancel} className="rounded-md border border-script-border bg-script-card px-3 py-1.5 text-xs hover:bg-slate-700">
            Cancel
          </button>
          <button type="submit" className="rounded-md bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-500">
            Continue to Save
          </button>
        </div>
      </form>
    </dialog>
  );
}
