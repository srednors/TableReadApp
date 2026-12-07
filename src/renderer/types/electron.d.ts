import {
  AppConfig,
  DriveFileItem,
  VoiceOption,
  VoiceSearchParams,
  VoiceSearchResult,
  ScreenplayDocument,
  AvailableModelsResult,
  PdfExportOptions,
  KindleExportOptions
} from './screenplay';
import type { OutlineCleanProgress, OutlineCleanResult } from '../../shared/outlineClean';
import type { LivePricingResult } from '../../shared/livePricing';

declare global {
  interface Window {
    electronAPI: {
      getConfig: () => Promise<AppConfig & { recentDocs?: Array<{ id: string; title: string; lastOpened: string }> }>;
      saveConfig: (updates: Partial<AppConfig>) => Promise<AppConfig>;
      getAuthStatus: () => Promise<{ isAuthenticated: boolean; hasCredentialsConfig: boolean; source: string; credsPath?: string | null }>;
      startAuthLogin: () => Promise<{ success: boolean; error?: string }>;
      resetAuth: () => Promise<{ success: boolean }>;
      getDoc: (docId: string) => Promise<{ id: string; title: string; revisionId?: string; elements: Array<{ type: string; text: string }> }>;
      cleanOutline?: (docId: string) => Promise<OutlineCleanResult>;
      stopOutlineClean?: () => Promise<void>;
      onOutlineProgress?: (onProgress: (progress: OutlineCleanProgress) => void) => () => void;
      listDriveDocs: (query?: string) => Promise<DriveFileItem[]>;
      getLastDocument: () => Promise<ScreenplayDocument | null>;
      saveLastDocument: (doc: ScreenplayDocument) => Promise<boolean>;
      exportPdf: (options: PdfExportOptions) => Promise<{ success: boolean; canceled?: boolean; filePath?: string }>;
      exportKindle: (options: KindleExportOptions) => Promise<{ success: boolean; canceled?: boolean; filePath?: string }>;
      exportAudio?: (title: string, audioHashes: string[]) => Promise<{ canceled: boolean; filePath?: string }>;
      dramatize: (
        promptText: string,
        dramatistHash: string,
        customSystemPrompt?: string,
        continuityContext?: { prevTailText?: string; isSceneContinuation?: boolean }
      ) => Promise<string>;
      generateTTS: (options: any) => Promise<{ audioPath: string; audioUrl: string }>;
      listModels: (apiKey?: string) => Promise<AvailableModelsResult>;
      getPricing: (forceRefresh?: boolean) => Promise<LivePricingResult>;
      listVoices: () => Promise<VoiceOption[]>;
      searchVoices: (params?: VoiceSearchParams) => Promise<VoiceSearchResult>;
      createVoice: (params: {
        name: string;
        prompt: string;
        baseVoice?: string;
        remixFromVoiceId?: string;
        gender?: 'male' | 'female' | 'neutral';
        languageCode?: string;
      }) => Promise<any>;
      replicateVoice: (params: {
        name: string;
        sourceAudioPath: string;
        consentAudioPath: string;
        languageCode?: string;
        gender?: 'male' | 'female' | 'neutral';
        store?: boolean;
      }) => Promise<any>;
      updateVoice: (voiceId: string, updates: any) => Promise<any>;
      deleteVoice: (voiceId: string) => Promise<boolean>;
      renameVoice: (voiceId: string, newName: string) => Promise<any>;
      previewVoice: (params: { voiceId?: string; prompt?: string; baseVoice?: string; languageCode?: string; sampleText?: string }) => Promise<{ audioPath: string; audioUrl: string }>;
      hasAudio: (audioHash: string) => Promise<boolean>;
      getAudioDurations?: (audioHashes: string[]) => Promise<(number | null)[]>;
      onAudioCacheChanged?: (onChange: (audioHash?: string) => void) => () => void;
      getAudioUrl: (audioHash: string) => Promise<string | null>;
      getDramatistText: (dramatistHash: string) => Promise<string | null>;
      invalidateChunk: (options: { audioHash?: string; dramatistHash?: string }) => Promise<{ success: boolean }>;
      clearCache: () => Promise<{ success: boolean }>;
      getCacheStats: () => Promise<{ count: number; totalSizeBytes: number }>;
      pickAudioFile: (title?: string) => Promise<{ success: boolean; filePath?: string; fileName?: string }>;
      pickCredentialsFile: () => Promise<{ success: boolean; targetPath?: string }>;
      openExternal: (url: string) => Promise<{ success: boolean }>;
    };
  }
}

export {};
