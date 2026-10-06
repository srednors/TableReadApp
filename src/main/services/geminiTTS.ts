import { configStore } from './configStore';
import { cacheManager } from './cacheManager';
import { VoiceOption } from '../../renderer/types/screenplay';

export const GEMINI_PREBUILT_VOICES: VoiceOption[] = [
  { id: 'Puck', name: 'Puck', gender: 'male', description: 'Engaging, warm, natural storytelling' },
  { id: 'Charon', name: 'Charon', gender: 'male', description: 'Deep, resonant, authoritative' },
  { id: 'Fenrir', name: 'Fenrir', gender: 'male', description: 'Dynamic, gritty, energetic' },
  { id: 'Orus', name: 'Orus', gender: 'male', description: 'Calm, grounded, conversational' },
  { id: 'Kore', name: 'Kore', gender: 'female', description: 'Clear, gentle, soothing' },
  { id: 'Aoede', name: 'Aoede', gender: 'female', description: 'Expressive, lyrical, theatrical' },
  { id: 'Zephyr', name: 'Zephyr', gender: 'female', description: 'Bright, fast-paced, contemporary' },
  { id: 'Leda', name: 'Leda', gender: 'female', description: 'Polished, articulate, poised' }
];

export interface TTSRequestOptions {
  dramatizedText: string;
  audioHash: string;
  chunkTitle?: string;
  contentHash?: string;
  dramatistHash?: string;
  narratorVoice?: string;
  characterVoices?: Record<string, string>;
  singleNarratorMode?: boolean;
  customPerformancePrompt?: string;
}

export class GeminiTTSService {
  public async generateAudio(options: TTSRequestOptions): Promise<string> {
    const { audioHash, dramatizedText, chunkTitle, contentHash, dramatistHash } = options;

    // 1. Check disk cache first
    const cachedPath = cacheManager.getAudioPath(audioHash);
    if (cachedPath) {
      return cachedPath;
    }

    const config = configStore.get();
    const apiKey = config.geminiApiKey;
    if (!apiKey || !apiKey.trim()) {
      throw new Error(
        'Gemini API key is not configured. Please enter your Google AI Studio API key in Settings.'
      );
    }

    const model = config.ttsModel || 'gemini-3.8-flash-tts';
    const performancePrompt = options.customPerformancePrompt || config.ttsPerformancePrompt;
    const voice = options.singleNarratorMode
      ? options.narratorVoice || config.narratorVoice || 'Puck'
      : options.narratorVoice || config.narratorVoice || 'Puck';

    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      model
    )}:generateContent?key=${apiKey}`;

    const payload: any = {
      system_instruction: {
        parts: [{ text: performancePrompt }]
      },
      contents: [
        {
          parts: [{ text: dramatizedText }]
        }
      ],
      generationConfig: {
        responseModalities: ['AUDIO'],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: {
              voiceName: voice
            }
          }
        }
      }
    };

    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });

    if (!res.ok) {
      const errText = await res.text();
      let errMsg = `Gemini TTS API error (HTTP ${res.status})`;
      try {
        const json = JSON.parse(errText);
        if (json.error?.message) {
          errMsg += `: ${json.error.message}`;
        }
      } catch {
        errMsg += `: ${errText.substring(0, 250)}`;
      }
      throw new Error(errMsg);
    }

    const data = await res.json();
    const candidate = data.candidates?.[0];
    if (!candidate?.content?.parts?.length) {
      throw new Error('Gemini TTS returned no audio candidates.');
    }

    // Locate inline audio data part
    let base64Data: string | null = null;
    let mimeType = 'audio/wav';

    for (const part of candidate.content.parts) {
      if (part.inlineData && part.inlineData.data) {
        base64Data = part.inlineData.data;
        mimeType = part.inlineData.mimeType || mimeType;
        break;
      }
    }

    if (!base64Data) {
      throw new Error('Gemini TTS response did not contain inline audio data.');
    }

    const buffer = Buffer.from(base64Data, 'base64');
    let ext = 'wav';
    if (mimeType.includes('mp3')) ext = 'mp3';
    else if (mimeType.includes('ogg')) ext = 'ogg';

    // Save to cache
    const savedPath = cacheManager.saveAudio(audioHash, buffer, ext, {
      audioHash,
      dramatistHash,
      contentHash,
      chunkTitle
    });

    return savedPath;
  }
}

export const geminiTTSService = new GeminiTTSService();
