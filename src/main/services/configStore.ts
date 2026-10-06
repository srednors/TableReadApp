import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

export const CONFIG_DIR = path.join(os.homedir(), '.tableread');
export const CONFIG_FILE = path.join(CONFIG_DIR, 'config.json');

export const DEFAULT_DRAMATIST_PROMPT = `You are an expert audio script dramatist preparing screenplays for text-to-speech reading.
Your task is to adapt screenplay structure into a fluid, naturally paced read-through performance.

CRITICAL RULES:
1. NEVER rewrite dialogue words, change story facts, or alter the author's prose descriptions. Preserve the author's exact wording faithfully, even misspellings and grammatical quirks.
2. WEAVE NATURAL TRANSITIONS: Convert technical script shorthands into natural spoken attribution and narrative beats.
3. SPEAKER ATTRIBUTION & OMISSIONS:
   - When the preceding action prose already introduces the speaker (i.e. it is obvious who is speaking the dialogue that follows), OMIT the redundant character name.
   - When a character continues speaking after action, use natural continuity phrasing (e.g. “Sam continues.” “Sarah picks up again.”).
   - In direct back-and-forth between two speakers, keep character headers out once established to allow rapid, natural turn-taking.
4. DIALOGUE FORMATTING: Place spoken dialogue in clear quotation marks.
5. VOCAL TAGS & ACTING GUIDANCE: Where parentheticals or emotions clearly call for it, insert inline vocal event tags supported by Gemini TTS: <laugh>, <sigh>, <gasp>, <breath>, or <pause>.
6. SCENE HEADINGS: Format scene headings on their own line with markdown bold (e.g. **Interior Mansion, night.**).
7. Avoid using full colons to signify pauses or speaker tags. Use full stops instead.
8. OUTPUT ONLY the transformed read-through text. Do NOT add meta commentary or explanations.`;

export const DEFAULT_TTS_PERFORMANCE_PROMPT = `Perform this screenplay read-through with authentic dramatic pacing, clear narrative distinction between action prose and character dialogue, natural breath pauses at commas and full stops, and emotionally committed delivery matching the character emotions indicated.`;

export interface AppConfigData {
  geminiApiKey: string;
  dramatistModel: string;
  ttsModel: string;
  dramatistSystemPrompt: string;
  ttsPerformancePrompt: string;
  narratorVoice: string;
  voiceAssignments: Record<string, string>;
  singleNarratorMode: boolean;
  autoAdvance: boolean;
  playbackSpeed: number;
  recentDocs: Array<{ id: string; title: string; lastOpened: string }>;
}

const DEFAULT_CONFIG: AppConfigData = {
  geminiApiKey: '',
  dramatistModel: 'gemini-3.8-flash',
  ttsModel: 'gemini-3.8-flash-tts',
  dramatistSystemPrompt: DEFAULT_DRAMATIST_PROMPT,
  ttsPerformancePrompt: DEFAULT_TTS_PERFORMANCE_PROMPT,
  narratorVoice: 'Puck',
  voiceAssignments: {},
  singleNarratorMode: false,
  autoAdvance: true,
  playbackSpeed: 1.0,
  recentDocs: []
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
        return { ...DEFAULT_CONFIG, ...parsed };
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
