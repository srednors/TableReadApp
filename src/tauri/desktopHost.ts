import { EventEmitter } from 'node:events';
import { execFile } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';

type Handler = (event: { sender: WebContents }, ...args: any[]) => unknown;
type DialogOptions = { title?: string; defaultPath?: string; filters?: { name: string; extensions: string[] }[] };
type HostCall = (channel: 'save-dialog' | 'open-dialog', options: DialogOptions) => Promise<string | null>;

const handlers = new Map<string, Handler>();
let requestHost: HostCall;
export const ipcMain = {
  handle(channel: string, handler: Handler) {
    handlers.set(channel, handler);
  }
};

export class WebContents extends EventEmitter {
  readonly id = 1;
  private closed = false;

  constructor(private readonly emitToApp: (channel: string, payload: unknown) => void) {
    super();
  }

  isDestroyed() {
    return this.closed;
  }

  send(channel: string, payload?: unknown) {
    if (!this.closed) this.emitToApp(channel, payload);
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    this.emit('destroyed');
  }
}

export function connectHost(hostCall: HostCall) {
  requestHost = hostCall;
}

export function dispatch(channel: string, sender: WebContents, args: unknown[]) {
  const handler = handlers.get(channel);
  if (!handler) throw new Error('Unknown TableRead desktop command.');
  return handler({ sender }, ...args);
}

export const dialog = {
  async showSaveDialog(options: DialogOptions) {
    const filename = await requestHost('save-dialog', options);
    return { canceled: !filename, filePath: filename ?? undefined };
  },
  async showOpenDialog(options: DialogOptions) {
    const filename = await requestHost('open-dialog', options);
    return { canceled: !filename, filePaths: filename ? [filename] : [] };
  }
};

function open(args: string[]) {
  return new Promise<void>((resolve, reject) => {
    execFile('/usr/bin/open', args, { timeout: 10_000 }, (error) => error ? reject(error) : resolve());
  });
}

export const shell = {
  openExternal(url: string) {
    if (!['https:', 'http:'].includes(new URL(url).protocol)) throw new Error('Unsupported URL.');
    return open(['--', url]);
  },
  showItemInFolder(filename: string) {
    void open(['-R', filename]).catch(console.warn);
  }
};
export const app = {
  getPath(name: string) {
    if (name !== 'downloads') throw new Error('Unsupported system folder.');
    return path.join(os.homedir(), 'Downloads');
  }
};
