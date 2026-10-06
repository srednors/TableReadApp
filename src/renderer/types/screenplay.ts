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
  dramatistText?: string;
  audioPath?: string;
  status: ChunkStatus;
  error?: string;
}

export interface VoiceOption {
  id: string;
  name: string;
  gender: 'female' | 'male' | 'neutral';
  description: string;
}

export interface AppConfig {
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
  recentDocs?: Array<{ id: string; title: string; lastOpened: string }>;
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
  revisionId?: string;
  scenes: ScreenplayScene[];
  chunks: ScreenplayChunk[];
  characters: string[];
  totalChars: number;
}
