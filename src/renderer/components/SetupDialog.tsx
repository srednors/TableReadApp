import { useEffect, useRef, useState } from 'react';
import { bridge } from '../services/desktopBridge';
import type { AppConfig } from '../types/screenplay';

const button = 'rounded-md px-3 py-2 text-xs font-medium focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-400 disabled:opacity-50';
const primary = `${button} bg-blue-600 text-white hover:bg-blue-500`;
const secondary = `${button} bg-script-card text-slate-200 hover:bg-slate-700`;
const link = 'text-blue-300 underline underline-offset-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-400';

interface SetupDialogProps {
  config: AppConfig;
  authStatus: { isAuthenticated: boolean; hasCredentialsConfig: boolean };
  refreshAuth: () => Promise<unknown>;
  saveConfig: (updates: Partial<AppConfig>) => Promise<void>;
  onClose: () => void;
}

export function SetupDialog({ config, authStatus, refreshAuth, saveConfig, onClose }: SetupDialogProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [step, setStep] = useState<'gemini' | 'drive'>('gemini');
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);

  const run = async (label: string, fallback: string, action: () => Promise<void>) => {
    setBusy(label);
    setError('');
    try {
      await action();
    } catch {
      setError(fallback);
    } finally {
      setBusy('');
    }
  };

  const open = (url: string) => run('Opening browser…', 'Could not open the browser.', async () => {
    if (!(await bridge.openExternal(url)).success) throw new Error('Browser unavailable');
  });

  const continueWithGemini = () => run('Checking key…', 'Could not check or save the key. Try again.', async () => {
    const candidate = key.trim();
    if (candidate) {
      const models = await bridge.listModels(candidate);
      if (models.source !== 'api') {
        const status = models.error?.match(/^HTTP (\d{3})/)?.[1];
        setError(status === '400' || status === '401' || status === '403'
          ? 'Google declined this key. Check that you copied the whole key and that it can access the Gemini API.'
          : status === '429'
            ? 'Google rate-limited the check. Wait a moment and try again.'
            : 'Could not reach Gemini to check this key. Check your connection and try again.');
        return;
      }
      await saveConfig({ geminiApiKey: candidate, detectedTier: 'unknown' });
      setKey('');
    }
    setStep('drive');
  });

  const finish = () => run('Saving…', 'Could not save your setup preference. Try again.', async () => {
    await saveConfig({ showSetupOnLaunch: false });
    onClose();
  });

  return (
    <dialog
      ref={dialog}
      aria-labelledby="setup-title"
      onCancel={(event) => event.preventDefault()}
      className="m-auto w-[calc(100%-2rem)] max-w-lg max-h-[90vh] overflow-y-auto rounded-xl border border-script-border bg-script-panel p-6 text-slate-200 shadow-2xl backdrop:bg-black/70"
    >
      <h2 id="setup-title" className="text-base font-bold text-white">Set up TableRead</h2>
      {step === 'gemini' ? (
        <form className="mt-4 space-y-4" onSubmit={(event) => { event.preventDefault(); void continueWithGemini(); }}>
          <h3 className="text-xs font-semibold">Gemini API key</h3>
          <p className="text-xs text-slate-300">TableRead uses your Gemini project to process scripts and generate audio. Google bills any usage to your project.</p>
          <div className="flex flex-wrap items-center gap-3">
            <button type="button" disabled={!!busy} className={secondary} onClick={() => open('https://aistudio.google.com/api-keys')}>Open Google AI Studio</button>
            <button type="button" disabled={!!busy} className={link} onClick={() => open('https://aistudio.google.com/projects')}>Open billing setup</button>
          </div>
          <p className="text-xs text-slate-300">Sign in, create or copy an API key, and paste it below. For use in the UK, EEA, or Switzerland, choose Set up billing on the project that owns your key.</p>
          <div>
            <label htmlFor="setup-key" className="block text-xs font-medium">
              {config.geminiApiKey ? 'Replace saved API key (optional)' : 'Paste your API key'}
            </label>
            <input id="setup-key" type="password" autoComplete="off" spellCheck={false} value={key}
              onChange={(event) => setKey(event.target.value)} disabled={!!busy}
              className="mt-1 w-full text-xs rounded-md border border-script-border bg-script-bg px-3 py-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-400" />
          </div>
          <p className="text-[11px] text-slate-400">The key check lists Gemini models. Billing and quota are checked when you generate, which sends screenplay text to Gemini.</p>
          <div className="flex flex-wrap gap-2">
            <button type="submit" className={primary} disabled={!!busy || (!key.trim() && !config.geminiApiKey)}>
              {key.trim() ? 'Check and save key' : 'Continue with saved key'}
            </button>
            <button type="button" className={secondary} disabled={!!busy} onClick={finish}>Set up later</button>
          </div>
        </form>
      ) : (
        <section className="mt-4 space-y-4">
          <h3 className="text-xs font-semibold">Google Drive</h3>
          {authStatus.isAuthenticated ? (
            <p className="text-xs text-emerald-300">Google Drive is connected.</p>
          ) : authStatus.hasCredentialsConfig ? (
            <>
              <p className="text-xs text-slate-300">Sign in with the Google account that can open your screenplays. Google will ask you to allow TableRead to read them.</p>
              <button type="button" disabled={!!busy} className={primary}
                onClick={() => run('Waiting for Google sign-in…', 'Could not sign in. Try again.', async () => {
                  const result = await bridge.startAuthLogin();
                  await refreshAuth();
                  if (!result.success) setError(result.error || 'Google sign-in did not complete.');
                })}>Sign in with Google</button>
            </>
          ) : (
            <>
              <p className="text-xs text-slate-300">This build needs a Google Desktop OAuth client to connect Drive. Ask for a build with Google sign-in configured, or import your own client file if you have one.</p>
              <button type="button" disabled={!!busy} className={secondary}
                onClick={() => run('Opening file picker…', 'Could not import the Google sign-in file.', async () => {
                  if ((await bridge.pickCredentialsFile()).success) await refreshAuth();
                })}>Import Google client file</button>
            </>
          )}
          {!authStatus.isAuthenticated && <p className="text-[11px] text-slate-400">You can open a local file or paste text without signing in.</p>}
          <div className="flex flex-wrap gap-2">
            <button type="button" className={secondary} disabled={!!busy}
              onClick={() => { setError(''); setStep('gemini'); }}>Back</button>
            <button type="button" className={primary} disabled={!!busy} onClick={finish}>
              {authStatus.isAuthenticated ? 'Open TableRead' : 'Continue without Drive'}
            </button>
          </div>
        </section>
      )}
      {busy && <p className="mt-3 text-xs text-slate-300" role="status">{busy}</p>}
      {error && <p className="mt-3 text-xs text-rose-300" role="alert">{error}</p>}
    </dialog>
  );
}
