import { invoke } from '@tauri-apps/api/core';
import {
  base64ToBytes,
  bytesToBase64,
  type DialogOptions,
  type ExecCommandResult,
  type HttpFetchOptions,
  type HttpResponse,
  type OAuthCallbackResult,
  type PlatformHost
} from './platform';

let cachedHomeDir = '';
let cachedDownloadsDir = '';
let cachedOsPlatform = 'darwin';
let initialized = false;

export const platform: PlatformHost = {
  isSync: false,

  async init() {
    if (initialized) return;
    const info = await invoke<{ homeDir: string; downloadsDir: string; osPlatform: string }>('platform_info');
    cachedHomeDir = info.homeDir;
    cachedDownloadsDir = info.downloadsDir;
    cachedOsPlatform = info.osPlatform;
    initialized = true;
  },

  homeDir() {
    return cachedHomeDir;
  },
  downloadsDir() {
    return cachedDownloadsDir;
  },
  osPlatform() {
    return cachedOsPlatform;
  },

  exists(filePath) {
    return invoke<boolean>('fs_exists', { path: filePath });
  },
  readText(filePath) {
    return invoke<string | null>('fs_read_text', { path: filePath });
  },
  async readBytes(filePath) {
    const b64 = await invoke<string | null>('fs_read_base64', { path: filePath });
    return b64 === null ? null : base64ToBytes(b64);
  },
  readBase64(filePath) {
    return invoke<string | null>('fs_read_base64', { path: filePath });
  },
  writeText(filePath, content) {
    return invoke<void>('fs_write_text', { path: filePath, content });
  },
  writeBytes(filePath, bytes) {
    return invoke<void>('fs_write_base64', { path: filePath, dataBase64: bytesToBase64(bytes) });
  },
  atomicWriteBytes(filePath, bytes, overwrite) {
    return invoke<void>('fs_atomic_write_base64', {
      path: filePath,
      dataBase64: bytesToBase64(bytes),
      overwrite
    });
  },
  copyFile(src, dst) {
    return invoke<void>('fs_copy_file', { src, dst });
  },
  remove(filePath, recursive = false) {
    return invoke<void>('fs_remove', { path: filePath, recursive });
  },
  mkdir(dirPath) {
    return invoke<void>('fs_mkdir', { path: dirPath });
  },
  statSize(filePath) {
    return invoke<number | null>('fs_stat_size', { path: filePath });
  },
  listFileSizes(dirPath) {
    return invoke<number[]>('fs_list_file_sizes', { dir: dirPath });
  },
  realpath(filePath) {
    return invoke<string>('fs_realpath', { path: filePath });
  },

  async httpFetch(url: string, options: HttpFetchOptions = {}): Promise<HttpResponse> {
    if (options.signal?.aborted) {
      throw options.signal.reason ?? new DOMException('Aborted', 'AbortError');
    }

    const requestPromise = invoke<{ ok: boolean; status: number; bodyText: string; retryAfter?: string | null }>('http_request', {
      url,
      method: options.method ?? 'GET',
      headers: options.headers ?? null,
      body: options.body ?? null,
      timeoutMs: options.timeoutMs ?? null
    }).catch((err) => {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.startsWith('TIMEOUT:')) {
        const timeoutErr = new Error(msg.slice('TIMEOUT:'.length) || 'Request timed out');
        timeoutErr.name = 'TimeoutError';
        throw timeoutErr;
      }
      throw err instanceof Error ? err : new Error(msg);
    });

    const result = await (options.signal
      ? new Promise<{ ok: boolean; status: number; bodyText: string; retryAfter?: string | null }>((resolve, reject) => {
          const sig = options.signal!;
          const onAbort = () => {
            reject(sig.reason ?? new DOMException('Aborted', 'AbortError'));
          };
          sig.addEventListener('abort', onAbort, { once: true });
          requestPromise.then(
            (res) => {
              sig.removeEventListener('abort', onAbort);
              resolve(res);
            },
            (err) => {
              sig.removeEventListener('abort', onAbort);
              reject(err);
            }
          );
        })
      : requestPromise);

    return {
      ok: result.ok,
      status: result.status,
      headers: {
        get(name: string) {
          return name.toLowerCase() === 'retry-after' ? (result.retryAfter ?? null) : null;
        }
      },
      async text() {
        return result.bodyText;
      },
      async json() {
        return JSON.parse(result.bodyText);
      }
    };
  },

  chooseFile(channel: 'save-dialog' | 'open-dialog', options: DialogOptions) {
    return invoke<string | null>('dialog_choose_file', { channel, options });
  },
  openExternal(url: string) {
    return invoke<void>('shell_open_external', { url });
  },
  showItemInFolder(filePath: string) {
    return invoke<void>('shell_show_in_folder', { path: filePath });
  },
  execCommand(program: string, args: string[], timeoutMs: number) {
    return invoke<ExecCommandResult>('exec_command', { program, args, timeoutMs });
  },

  oauthWaitCallback(port: number, authUrl: string, timeoutMs: number) {
    return invoke<OAuthCallbackResult>('oauth_wait_callback', { port, authUrl, timeoutMs });
  },
  oauthCancelCallback() {
    return invoke<void>('oauth_cancel_callback');
  },

  getAudioDuration(filePath: string) {
    return invoke<number | null>('audio_get_duration', { filePath });
  },
  async exportScreenplayWav(sourcePaths: string[], destination: string, signal?: AbortSignal) {
    if (signal?.aborted) {
      throw signal.reason ?? new DOMException('Aborted', 'AbortError');
    }
    return invoke<void>('audio_export_wav', { sourcePaths, destination });
  },
  async renderFountainPdf({ fountainText, configJson, preloadJsTemplate, layoutConfirmation }) {
    const result = await invoke<{ pdfBase64: string; stdout: string }>('pdf_render_fountain', {
      fountainText,
      configJson,
      preloadJsTemplate: preloadJsTemplate ?? null,
      layoutConfirmation: layoutConfirmation ?? null
    });
    return {
      pdfBytes: base64ToBytes(result.pdfBase64),
      stdout: result.stdout
    };
  }
};
