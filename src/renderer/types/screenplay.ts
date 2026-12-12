import type { DramatistThinkingLevel } from '../../shared/dramatistThinking';
export type ScreenplayElementType =
  | 'TITLE'
  | 'SCENE_HEADING'
  | 'ACTION'
  | 'CHARACTER'
  | 'PARENTHETICAL'
  | 'DIALOGUE'
  | 'TRANSITION'
  | 'NORMAL';

export interface CharacterMeta {
  raw: string;
  name: string;
  baseName: string;
  extension: string | null;
  contd: boolean;
  cleanText: string;
}

export interface ScreenplayElement {
  index: number;
  type: ScreenplayElementType;
  raw: string;
  clean: string;
  meta?: Partial<CharacterMeta>;
  sectionHeading?: boolean;
}

export interface ScreenplayScene {
  sceneNumber: number;
  slugline: string;
  rawSlugline: string;
  elements: ScreenplayElement[];
}

export type ChunkStatus = 'idle' | 'generating_dramatist' | 'generating_tts' | 'cached' | 'error';

export interface ScreenplayChunk {
  id: string;
  chunkIndex: number;
  partNumber: number;
  subPart?: string; // e.g. "a", "b" for long scenes
  sceneStart: number;
  sceneEnd: number;
  title: string;
  slugline: string;
  charCount: number;
  elements: ScreenplayElement[];
  rawText: string;
  contentHash: string;
  narrationOnly?: boolean;
  dramatistText?: string;
  audioPath?: string;
  status: ChunkStatus;
  error?: string;
}

export interface CustomVoice {
  id: string;
  name: string;
  prompt: string;
  gender?: 'male' | 'female' | 'neutral';
  baseVoice?: string;
  remixFromVoiceId?: string;
  voiceType?: 'prompted' | 'replicated';
  languageCode?: string;
  remoteVoiceId?: string;
  createdAt?: string;
}

export interface VoiceOption {
  id: string;
  name: string;
  gender: 'female' | 'male' | 'neutral';
  description: string;
  isCustom?: boolean;
  prompt?: string;
  baseVoice?: string;
  languageCode?: string;
  languageCodes?: string[];
  accent?: string;
  pitch?: string;
  persona?: string;
  voiceType?: 'prebuilt' | 'prompted' | 'replicated';
  remoteVoiceId?: string;
}

export interface VoiceSearchParams {
  search?: string;
  gender?: string;
  languageCode?: string;
  type?: string;
  pageSize?: number;
  pageToken?: string;
}

export interface VoiceSearchResult {
  voices: VoiceOption[];
  nextPageToken?: string;
  source: 'api' | 'fallback';
  error?: string;
}

export interface AppConfig {
  geminiApiKey: string;
  showSetupOnLaunch?: boolean;
  importAsScreenplay?: boolean;
  dramatistModel: string;
  dramatistThinkingLevel?: DramatistThinkingLevel;
  ttsModel: string;
  dramatistSystemPrompt: string;
  ttsPerformancePrompt: string;
  narratorVoice: string;
  voiceAssignments: Record<string, string>;
  voiceLabels?: Record<string, string>;
  characterSearchTerms?: Record<string, string>;
  linkCharacterSearchTerms?: boolean;
  singleNarratorMode: boolean;
  autoAdvance: boolean;
  playbackSpeed: number;
  lookaheadChunks?: number;
  recentDocs?: Array<{ id: string; title: string; lastOpened: string }>;
  baseLanguage?: string;
  customVoices?: CustomVoice[];
  showCostEstimates?: boolean;
  costCurrency?: string;
  apiKeyTier?: 'auto' | 'free' | 'paid';
  detectedTier?: 'free' | 'paid' | 'unknown';
  voicePreviewSampleText?: string;
}

export interface GeminiModelOption {
  id: string;
  displayName: string;
  description?: string;
}

export interface AvailableModelsResult {
  dramatistModels: GeminiModelOption[];
  ttsModels: GeminiModelOption[];
  source: 'api' | 'fallback';
  error?: string;
}

export interface DriveFileItem {
  id: string;
  name: string;
  modifiedTime?: string;
  mimeType: string;
  iconUrl?: string;
}

export interface ScreenplayDocument {
  id: string;
  title: string;
  author?: string;
  revisionId?: string;
  source?: 'local';
  ignoreFormatting?: boolean;
  scenes: ScreenplayScene[];
  chunks: ScreenplayChunk[];
  characters: string[];
  totalChars: number;
}

export interface PdfExportOptions {
  docId?: string;
  title?: string;
  elements?: Array<{ type: string; text: string }>;
  omitWriterDetails?: boolean;
}

export type ScreenplayExportFormat = 'pdf' | 'kindle';

export interface KindleExportOptions {
  title: string;
  author?: string;
  elements: Array<{ type: ScreenplayElementType; text: string }>;
  omitWriterDetails?: boolean;
}
