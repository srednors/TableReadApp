import { contextBridge, ipcRenderer } from 'electron';

export const electronAPI = {
  getConfig: () => ipcRenderer.invoke('config:get'),
  saveConfig: (updates: any) => ipcRenderer.invoke('config:save', updates),
  getAuthStatus: () => ipcRenderer.invoke('auth:status'),
  startAuthLogin: () => ipcRenderer.invoke('auth:login'),
  getDoc: (docId: string) => ipcRenderer.invoke('docs:get', docId),
  listDriveDocs: (query?: string) => ipcRenderer.invoke('docs:list', query),
  dramatize: (promptText: string, dramatistHash: string, customSystemPrompt?: string) =>
    ipcRenderer.invoke('ai:dramatize', { promptText, dramatistHash, customSystemPrompt }),
  generateTTS: (options: any) => ipcRenderer.invoke('ai:generateTTS', options),
  listVoices: () => ipcRenderer.invoke('voices:list'),
  hasAudio: (audioHash: string) => ipcRenderer.invoke('cache:hasAudio', audioHash),
  getAudioUrl: (audioHash: string) => ipcRenderer.invoke('cache:getAudioUrl', audioHash),
  clearCache: () => ipcRenderer.invoke('cache:clear'),
  getCacheStats: () => ipcRenderer.invoke('cache:stats'),
  pickCredentialsFile: () => ipcRenderer.invoke('dialog:pickCredentialsFile')
};

contextBridge.exposeInMainWorld('electronAPI', electronAPI);
