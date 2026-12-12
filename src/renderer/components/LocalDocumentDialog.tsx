import { useEffect, useRef, useState } from 'react';
import { FileUp, Loader2, X } from 'lucide-react';
import { DocumentTypeCheckbox, type DocumentTypeCheckboxProps } from './DocumentTypeCheckbox';

interface LocalDocumentDialogProps extends DocumentTypeCheckboxProps {
  onLoad: (input: File | string) => Promise<void>;
  onClose: () => void;
}

export function LocalDocumentDialog({ isScreenplay, onScreenplayChange, onLoad, onClose }: LocalDocumentDialogProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [mode, setMode] = useState<'file' | 'text'>('file');
  const [text, setText] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const input = mode === 'file' ? file : text.trim();

  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);

  return (
    <dialog
      ref={dialog}
      aria-labelledby="local-document-title"
      onCancel={(event) => { event.preventDefault(); if (!loading) onClose(); }}
      className="m-auto w-[calc(100%-2rem)] max-w-md max-h-[90vh] overflow-y-auto rounded-xl border border-script-border bg-script-panel text-slate-200 shadow-2xl backdrop:bg-black/70"
    >
      <div className="flex items-center justify-between border-b border-script-border p-4">
        <div className="flex items-center gap-2">
          <FileUp className="h-5 w-5 text-blue-400" />
          <h2 id="local-document-title" className="text-base font-bold text-white">Open a local document</h2>
        </div>
        <button type="button" aria-label="Close" onClick={onClose} disabled={loading}
          className="rounded-md p-1 text-slate-400 hover:bg-script-card hover:text-white disabled:opacity-50">
          <X className="h-5 w-5" />
        </button>
      </div>
      <form className="space-y-4 p-5" onSubmit={async (event) => {
        event.preventDefault();
        if (!input || loading) return;
        setLoading(true);
        setError('');
        try {
          await onLoad(input);
          onClose();
        } catch (error) {
          setError(error instanceof Error ? error.message : 'Could not open this document.');
          setLoading(false);
        }
      }}>
        <div className="flex gap-1 rounded-md border border-script-border bg-script-bg p-1" role="group" aria-label="Document source">
          {(['file', 'text'] as const).map((item) => (
            <button key={item} type="button" aria-pressed={mode === item} disabled={loading}
              onClick={() => { setMode(item); setError(''); }}
              className="flex-1 rounded px-3 py-1.5 text-xs font-medium text-slate-300 hover:bg-script-card aria-pressed:bg-script-card aria-pressed:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-400 disabled:opacity-50">
              {item === 'file' ? 'Choose file' : 'Paste text'}
            </button>
          ))}
        </div>
        <div hidden={mode !== 'file'}>
          <label htmlFor="local-document-file" className="block text-xs font-semibold">Word, PDF or text file</label>
          <input id="local-document-file" type="file" accept=".docx,.pdf,.txt" disabled={loading}
            onChange={(event) => { setFile(event.target.files?.[0] ?? null); setError(''); }}
            className="mt-2 block w-full rounded-md border border-script-border bg-script-bg p-2 text-xs file:mr-3 file:rounded file:border-0 file:bg-script-card file:px-2 file:py-1 file:text-xs file:text-slate-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-400" />
          <p className="mt-1 text-[11px] text-slate-400">PDFs need selectable text.</p>
        </div>
        <div hidden={mode !== 'text'}>
          <label htmlFor="local-document-text" className="block text-xs font-semibold">Document text</label>
          <textarea id="local-document-text" rows={7} value={text} disabled={loading}
            onChange={(event) => { setText(event.target.value); setError(''); }}
            className="mt-2 block w-full resize-y rounded-md border border-script-border bg-script-bg p-2 text-xs leading-relaxed focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-400" />
        </div>
        <DocumentTypeCheckbox isScreenplay={isScreenplay} onScreenplayChange={onScreenplayChange} disabled={loading} />
        {error && <p className="text-xs text-rose-300" role="alert">{error}</p>}
        <button type="submit" disabled={loading || !input}
          className="flex items-center gap-1.5 rounded-md bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-500 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-400 disabled:opacity-50">
          {loading && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
          <span>{loading ? 'Reading document…' : 'Open document'}</span>
        </button>
      </form>
    </dialog>
  );
}
