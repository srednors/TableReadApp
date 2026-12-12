import { joinPath, platform } from '../../tauri/platform';
import {
  DEFAULT_DRAMATIST_PROMPT,
  DEFAULT_TTS_PERFORMANCE_PROMPT,
  DEFAULT_VOICE_PREVIEW_TEXT
} from '../../shared/constants';
export { DEFAULT_DRAMATIST_PROMPT, DEFAULT_TTS_PERFORMANCE_PROMPT, DEFAULT_VOICE_PREVIEW_TEXT };

import { CustomVoice } from '../../renderer/types/screenplay';
import {
  DEFAULT_DRAMATIST_THINKING_LEVEL,
  type DramatistThinkingLevel
} from '../../shared/dramatistThinking';

export function getConfigDir(): string {
  return joinPath(platform.homeDir(), '.tableread');
}

export function getConfigFile(): string {
  return joinPath(getConfigDir(), 'config.json');
}

export interface AppConfigData {
  geminiApiKey: string;
  showSetupOnLaunch: boolean;
  importAsScreenplay: boolean;
  dramatistModel: string;
  dramatistThinkingLevel: DramatistThinkingLevel;
  ttsModel: string;
  dramatistSystemPrompt: string;
  ttsPerformancePrompt: string;
  narratorVoice: string;
  voiceAssignments: Record<string, string>;
  voiceLabels: Record<string, string>;
  characterSearchTerms: Record<string, string>;
  linkCharacterSearchTerms: boolean;
  singleNarratorMode: boolean;
  autoAdvance: boolean;
  playbackSpeed: number;
  lookaheadChunks: number;
  recentDocs: Array<{ id: string; title: string; lastOpened: string }>;
  baseLanguage: string;
  customVoices: CustomVoice[];
  showCostEstimates: boolean;
  costCurrency: string;
  apiKeyTier: 'auto' | 'free' | 'paid';
  detectedTier: 'free' | 'paid' | 'unknown';
  voicePreviewSampleText: string;
}

const DEFAULT_CONFIG: AppConfigData = {
  geminiApiKey: '',
  showSetupOnLaunch: true,
  importAsScreenplay: true,
  dramatistModel: 'gemini-3.5-flash-lite',
  dramatistThinkingLevel: DEFAULT_DRAMATIST_THINKING_LEVEL,
  ttsModel: 'gemini-3.8-flash-tts',
  dramatistSystemPrompt: DEFAULT_DRAMATIST_PROMPT,
  ttsPerformancePrompt: DEFAULT_TTS_PERFORMANCE_PROMPT,
  narratorVoice: 'Puck',
  voiceAssignments: {},
  voiceLabels: {},
  characterSearchTerms: {},
  linkCharacterSearchTerms: true,
  singleNarratorMode: false,
  autoAdvance: true,
  playbackSpeed: 1.0,
  lookaheadChunks: 1,
  recentDocs: [],
  baseLanguage: 'en-GB',
  customVoices: [],
  showCostEstimates: true,
  costCurrency: 'GBP',
  apiKeyTier: 'auto',
  detectedTier: 'unknown',
  voicePreviewSampleText: DEFAULT_VOICE_PREVIEW_TEXT
};

export class ConfigStore {
  private config: AppConfigData;
  private writeQueue: Promise<void> = Promise.resolve();

  constructor() {
    if (platform.isSync) {
      this.ensureDirSync();
      this.config = this.loadSync();
    } else {
      this.config = { ...DEFAULT_CONFIG };
    }
  }

  private ensureDirSync() {
    const dir = getConfigDir();
    if (!platform.existsSync?.(dir)) {
      platform.mkdirSync?.(dir);
    }
  }

  private loadSync(): AppConfigData {
    try {
      const raw = platform.readTextSync?.(getConfigFile());
      if (raw !== null && raw !== undefined) {
        const parsed = JSON.parse(raw);
        return { ...DEFAULT_CONFIG, showSetupOnLaunch: !parsed.geminiApiKey?.trim(), ...parsed };
      }
    } catch (e) {
      console.error('Failed to load config, using defaults:', e);
    }
    return { ...DEFAULT_CONFIG };
  }

  public async init(): Promise<void> {
    try {
      await platform.mkdir(getConfigDir());
      const raw = await platform.readText(getConfigFile());
      if (raw !== null) {
        const parsed = JSON.parse(raw);
        this.config = { ...DEFAULT_CONFIG, showSetupOnLaunch: !parsed.geminiApiKey?.trim(), ...parsed };
        return;
      }
    } catch (e) {
      console.error('Failed to load config, using defaults:', e);
    }
    this.config = { ...DEFAULT_CONFIG };
  }

  public get(): AppConfigData {
    return { ...this.config };
  }

  public save(updates: Partial<AppConfigData>): AppConfigData {
    this.config = { ...this.config, ...updates };
    const serialized = JSON.stringify(this.config, null, 2);
    if (platform.isSync) {
      try {
        this.ensureDirSync();
        platform.writeTextSync?.(getConfigFile(), serialized);
      } catch (e) {
        console.error('Failed to save config:', e);
      }
    } else {
      this.writeQueue = this.writeQueue
        .then(() => platform.writeText(getConfigFile(), serialized))
        .catch((e) => console.error('Failed to save config:', e));
    }
    return { ...this.config };
  }

  public async saveAsync(updates: Partial<AppConfigData>): Promise<AppConfigData> {
    const updated = this.save(updates);
    await this.writeQueue;
    return updated;
  }
}

export const configStore = new ConfigStore();
