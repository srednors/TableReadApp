import { convertFileSrc, invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';

type Listener = (event: unknown, ...args: any[]) => void;
const listeners = new Map<string, Set<Listener>>();

export async function attachDesktopEvents() {
  await listen<{ channel: string; payload: unknown }>('tableread-event', ({ payload }) => {
    for (const listener of listeners.get(payload.channel) ?? []) listener(undefined, payload.payload);
  });
}

export const contextBridge = {
  exposeInMainWorld(name: string, api: Window['desktopAPI']) {
    if (name !== 'desktopAPI') throw new Error('Unknown TableRead preload export.');
    window.desktopAPI = api;
  }
};

export const ipcRenderer = {
  async invoke(channel: string, ...args: unknown[]) {
    const result = await invoke<any>('desktop_call', { channel, args }).catch((error) => {
      throw error instanceof Error ? error : new Error(String(error));
    });
    if (channel === 'cache:getAudioUrl' && typeof result === 'string') {
      return convertFileSrc(result);
    }
    if ((channel === 'ai:generateTTS' || channel === 'voices:preview') && result?.audioUrl) {
      return { ...result, audioUrl: convertFileSrc(result.audioUrl) };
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
