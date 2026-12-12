import { contextBridge, ipcRenderer } from './rendererHost';
import type { KindleExportOptions, PdfExportOptions } from '../renderer/types/screenplay';
import type { OutlineCleanProgress } from '../shared/outlineClean';

export const desktopAPI = {
  getConfig: () => ipcRenderer.invoke('config:get'),
  saveConfig: (updates: any) => ipcRenderer.invoke('config:save', updates),
  getAuthStatus: () => ipcRenderer.invoke('auth:status'),
  startAuthLogin: () => ipcRenderer.invoke('auth:login'),
  resetAuth: () => ipcRenderer.invoke('auth:reset'),
  getDoc: (docId: string) => ipcRenderer.invoke('docs:get', docId),
  cleanOutline: (docId: string) => ipcRenderer.invoke('docs:cleanOutline', docId),
  stopOutlineClean: () => ipcRenderer.invoke('docs:stopOutlineClean'),
  onOutlineProgress: (onProgress: (progress: OutlineCleanProgress) => void) => {
    const listener = (_event: unknown, progress: OutlineCleanProgress) => onProgress(progress);
    ipcRenderer.on('docs:outlineProgress', listener);
    return () => ipcRenderer.removeListener('docs:outlineProgress', listener);
  },
  listDriveDocs: (query?: string) => ipcRenderer.invoke('docs:list', query),
  getLastDocument: () => ipcRenderer.invoke('docs:getLastDocument'),
  saveLastDocument: (doc: any) => ipcRenderer.invoke('docs:saveLastDocument', doc),
  exportPdf: (options: PdfExportOptions) =>
    ipcRenderer.invoke('docs:exportPdf', options),
  exportKindle: (options: KindleExportOptions) =>
    ipcRenderer.invoke('docs:exportKindle', options),
  exportAudio: (title: string, audioHashes: string[]) =>
    ipcRenderer.invoke('docs:exportAudio', title, audioHashes),
  dramatize: (
    promptText: string,
    dramatistHash: string,
    customSystemPrompt?: string,
    continuityContext?: { prevTailText?: string; isSceneContinuation?: boolean }
  ) =>
    ipcRenderer.invoke('ai:dramatize', {
      promptText,
      dramatistHash,
      customSystemPrompt,
      continuityContext
    }),
  generateTTS: (options: any) => ipcRenderer.invoke('ai:generateTTS', options),
  listModels: (apiKey?: string) => ipcRenderer.invoke('ai:listModels', apiKey),
  getPricing: (forceRefresh?: boolean) => ipcRenderer.invoke('pricing:get', forceRefresh),
  listVoices: () => ipcRenderer.invoke('voices:list'),
  searchVoices: (params?: {
    search?: string;
    gender?: string;
    languageCode?: string;
    type?: string;
    pageSize?: number;
    pageToken?: string;
  }) => ipcRenderer.invoke('voices:search', params),
  createVoice: (params: {
    name: string;
    prompt: string;
    baseVoice?: string;
    remixFromVoiceId?: string;
    gender?: 'male' | 'female' | 'neutral';
    languageCode?: string;
  }) => ipcRenderer.invoke('voices:create', params),
  replicateVoice: (params: {
    name: string;
    sourceAudioPath: string;
    consentAudioPath: string;
    languageCode?: string;
    gender?: 'male' | 'female' | 'neutral';
    store?: boolean;
  }) => ipcRenderer.invoke('voices:replicate', params),
  updateVoice: (voiceId: string, updates: any) =>
    ipcRenderer.invoke('voices:update', { voiceId, updates }),
  deleteVoice: (voiceId: string) => ipcRenderer.invoke('voices:delete', voiceId),
  renameVoice: (voiceId: string, newName: string) => ipcRenderer.invoke('voices:rename', { voiceId, newName }),
  previewVoice: (params: { voiceId?: string; prompt?: string; baseVoice?: string; languageCode?: string; sampleText?: string }) =>
    ipcRenderer.invoke('voices:preview', params),
  hasAudio: (audioHash: string) => ipcRenderer.invoke('cache:hasAudio', audioHash),
  getAudioDurations: (audioHashes: string[]) => ipcRenderer.invoke('cache:audioDurations', audioHashes),
  onAudioCacheChanged: (onChange: (audioHash?: string) => void) => {
    const listener = (_event: unknown, audioHash?: string) => onChange(audioHash);
    ipcRenderer.on('cache:audioChanged', listener);
    return () => ipcRenderer.removeListener('cache:audioChanged', listener);
  },
  getAudioUrl: (audioHash: string) => ipcRenderer.invoke('cache:getAudioUrl', audioHash),
  getDramatistText: (dramatistHash: string) => ipcRenderer.invoke('cache:getDramatistText', dramatistHash),
  invalidateChunk: (options: { audioHash?: string; dramatistHash?: string }) =>
    ipcRenderer.invoke('cache:invalidateChunk', options),
  clearCache: () => ipcRenderer.invoke('cache:clear'),
  getCacheStats: () => ipcRenderer.invoke('cache:stats'),
  pickAudioFile: (title?: string) => ipcRenderer.invoke('dialog:pickAudioFile', title),
  pickCredentialsFile: () => ipcRenderer.invoke('dialog:pickCredentialsFile'),
  openExternal: (url: string) => ipcRenderer.invoke('shell:openExternal', url)
};

contextBridge.exposeInMainWorld('desktopAPI', desktopAPI);
