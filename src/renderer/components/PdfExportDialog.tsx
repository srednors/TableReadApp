import React, { useEffect, useRef, useState } from 'react';

interface PdfExportDialogProps {
  onCancel: () => void;
  onExport: (omitWriterDetails: boolean) => void;
}

export function PdfExportDialog({ onCancel, onExport }: PdfExportDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [omitWriterDetails, setOmitWriterDetails] = useState(false);

  useEffect(() => {
    const dialog = dialogRef.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="pdf-export-title"
      onCancel={(event) => {
        event.preventDefault();
        onCancel();
      }}
      className="m-auto w-11/12 max-w-md rounded-xl border border-script-border bg-script-panel p-5 text-slate-200 shadow-xl backdrop:bg-black/70"
    >
      <form onSubmit={(event) => {
        event.preventDefault();
        onExport(omitWriterDetails);
      }}>
        <h2 id="pdf-export-title" className="text-base font-bold text-white">Export Screenplay PDF</h2>
        <div className="mt-4 flex items-start gap-2.5">
          <input
            id="pdf-export-omit-writer-details"
            type="checkbox"
            checked={omitWriterDetails}
            onChange={(event) => setOmitWriterDetails(event.target.checked)}
            aria-describedby="pdf-export-omit-writer-details-description"
            className="mt-0.5 h-4 w-4 shrink-0 accent-blue-500 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-400"
          />
          <div>
            <label htmlFor="pdf-export-omit-writer-details" className="text-sm font-medium text-slate-200">
              Omit writer details
            </label>
            <p id="pdf-export-omit-writer-details-description" className="mt-0.5 text-xs text-slate-400">
              Keeps the title page and removes writer credits, contact details, and PDF author metadata.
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
