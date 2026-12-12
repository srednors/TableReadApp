import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

export const CONFIG_DIR = path.join(os.homedir(), '.tableread');
export const CONFIG_FILE = path.join(CONFIG_DIR, 'config.json');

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

  constructor() {
    this.ensureDir();
    this.config = this.load();
  }

  private ensureDir() {
    if (!fs.existsSync(CONFIG_DIR)) {
      fs.mkdirSync(CONFIG_DIR, { recursive: true });
    }
  }

  private load(): AppConfigData {
    try {
      if (fs.existsSync(CONFIG_FILE)) {
        const raw = fs.readFileSync(CONFIG_FILE, 'utf-8');
        const parsed = JSON.parse(raw);
        return { ...DEFAULT_CONFIG, showSetupOnLaunch: !parsed.geminiApiKey?.trim(), ...parsed };
      }
    } catch (e) {
      console.error('Failed to load config, using defaults:', e);
    }
    return { ...DEFAULT_CONFIG };
  }

  public get(): AppConfigData {
    return { ...this.config };
  }

  public save(updates: Partial<AppConfigData>): AppConfigData {
    this.config = { ...this.config, ...updates };
    try {
      fs.writeFileSync(CONFIG_FILE, JSON.stringify(this.config, null, 2), 'utf-8');
    } catch (e) {
      console.error('Failed to save config:', e);
    }
    return { ...this.config };
  }
}

export const configStore = new ConfigStore();
