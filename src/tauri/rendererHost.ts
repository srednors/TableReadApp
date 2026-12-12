import { convertFileSrc } from '@tauri-apps/api/core';
import { registerIpcHandlers } from '../main/ipc/handlers';
import { cacheManager, getAudioCacheDir } from '../main/services/cacheManager';
import { configStore } from '../main/services/configStore';
import { googleAuthService } from '../main/services/googleAuth';
import { dispatch, WebContents } from './desktopHost';
import { joinPath, platform } from './platform';

type Listener = (event: unknown, ...args: any[]) => void;
const listeners = new Map<string, Set<Listener>>();

const sender = new WebContents((channel, payload) => {
  for (const listener of listeners.get(channel) ?? []) {
    listener(undefined, payload);
  }
});

let started = false;

export async function startDesktopHost() {
  if (started) return;
  await platform.init();
  await configStore.init();
  await cacheManager.init();
  await googleAuthService.init();
  registerIpcHandlers();
  window.addEventListener('beforeunload', () => sender.close());
  started = true;
}

function resolveAudioUrl(url: string): string {
  const parsed = new URL(url);
  const name = decodeURIComponent(parsed.pathname.slice(1));
  if (
    parsed.protocol !== 'audio:' ||
    parsed.hostname !== 'localhost' ||
    !/^[\w.-]+\.(?:wav|mp3|ogg)$/i.test(name)
  ) {
    throw new Error('Invalid TableRead audio file.');
  }
  return convertFileSrc(joinPath(getAudioCacheDir(), name));
}

export const contextBridge = {
  exposeInMainWorld(name: string, api: Window['desktopAPI']) {
    if (name !== 'desktopAPI') throw new Error('Unknown TableRead preload export.');
    window.desktopAPI = api;
  }
};

export const ipcRenderer = {
  async invoke(channel: string, ...args: unknown[]): Promise<any> {
    const result = (await dispatch(channel, sender, args)) as any;
    if (channel === 'cache:getAudioUrl' && typeof result === 'string') {
      return resolveAudioUrl(result);
    }
    if ((channel === 'ai:generateTTS' || channel === 'voices:preview') && result?.audioUrl) {
      return { ...result, audioUrl: resolveAudioUrl(result.audioUrl) };
    }
    return result;
  },
  on(channel: string, listener: Listener) {
    const handlers = listeners.get(channel) ?? new Set<Listener>();
    handlers.add(listener);
    listeners.set(channel, handlers);
  },
  removeListener(channel: string, listener: Listener) {
    listeners.get(channel)?.delete(listener);
  }
};
