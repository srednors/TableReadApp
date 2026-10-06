import { AppConfig, DriveFileItem, VoiceOption } from './screenplay';

declare global {
  interface Window {
    electronAPI: {
      getConfig: () => Promise<AppConfig & { recentDocs?: Array<{ id: string; title: string; lastOpened: string }> }>;
      saveConfig: (updates: Partial<AppConfig>) => Promise<AppConfig>;
      getAuthStatus: () => Promise<{ isAuthenticated: boolean; hasCredentialsConfig: boolean; source: string }>;
      startAuthLogin: () => Promise<{ success: boolean; error?: string }>;
      getDoc: (docId: string) => Promise<{ id: string; title: string; revisionId?: string; elements: Array<{ type: string; text: string }> }>;
      listDriveDocs: (query?: string) => Promise<DriveFileItem[]>;
      dramatize: (promptText: string, dramatistHash: string, customSystemPrompt?: string) => Promise<string>;
      generateTTS: (options: any) => Promise<{ audioPath: string; audioUrl: string }>;
      listVoices: () => Promise<VoiceOption[]>;
      hasAudio: (audioHash: string) => Promise<boolean>;
      getAudioUrl: (audioHash: string) => Promise<string | null>;
      clearCache: () => Promise<{ success: boolean }>;
      getCacheStats: () => Promise<{ count: number; totalSizeBytes: number }>;
      pickCredentialsFile: () => Promise<{ success: boolean; targetPath?: string }>;
    };
  }
}

export {};
