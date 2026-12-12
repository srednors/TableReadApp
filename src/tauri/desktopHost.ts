import { type DialogOptions, platform } from './platform';

type Handler = (event: { sender: WebContents }, ...args: any[]) => unknown;

const handlers = new Map<string, Handler>();
export const ipcMain = {
  handle(channel: string, handler: Handler) {
    handlers.set(channel, handler);
  }
};

export class WebContents {
  readonly id = 1;
  private closed = false;
  private readonly eventListeners = new Map<string, Set<() => void>>();

  constructor(private readonly emitToApp: (channel: string, payload: unknown) => void) {}

  once(eventName: string, listener: () => void) {
    let set = this.eventListeners.get(eventName);
    if (!set) {
      set = new Set();
      this.eventListeners.set(eventName, set);
    }
    set.add(listener);
  }

  removeListener(eventName: string, listener: () => void) {
    this.eventListeners.get(eventName)?.delete(listener);
  }

  private emit(eventName: string) {
    const listeners = [...(this.eventListeners.get(eventName) ?? [])];
    this.eventListeners.delete(eventName);
    for (const listener of listeners) {
      listener();
    }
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

export function dispatch(channel: string, sender: WebContents, args: unknown[]) {
  const handler = handlers.get(channel);
  if (!handler) throw new Error('Unknown TableRead desktop command.');
  return handler({ sender }, ...args);
}

export const dialog = {
  async showSaveDialog(options: DialogOptions) {
    const filename = await platform.chooseFile('save-dialog', options);
    return { canceled: !filename, filePath: filename ?? undefined };
  },
  async showOpenDialog(options: DialogOptions) {
    const filename = await platform.chooseFile('open-dialog', options);
    return { canceled: !filename, filePaths: filename ? [filename] : [] };
  }
};

export const shell = {
  openExternal(url: string) {
    if (!['https:', 'http:'].includes(new URL(url).protocol)) throw new Error('Unsupported URL.');
    return platform.openExternal(url);
  },
  showItemInFolder(filename: string) {
    void platform.showItemInFolder(filename).catch(console.warn);
  }
};

export const app = {
  getPath(name: string) {
    if (name !== 'downloads') throw new Error('Unsupported system folder.');
    return platform.downloadsDir();
  }
};
