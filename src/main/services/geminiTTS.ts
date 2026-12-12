import { base64ToBytes, basename, extname, platform, type HttpResponse } from '../../tauri/platform';
import { configStore } from './configStore';
import { cacheManager } from './cacheManager';
import { analyzeWavFileLoudness, smoothWavBuffer, WavLoudnessInfo } from './wavProcessor';
import {
  VoiceOption,
  CustomVoice,
  VoiceSearchParams,
  VoiceSearchResult
} from '../../renderer/types/screenplay';
import { GEMINI_PREBUILT_VOICES, DEFAULT_VOICE_PREVIEW_TEXT } from '../../shared/constants';

export { GEMINI_PREBUILT_VOICES, DEFAULT_VOICE_PREVIEW_TEXT };

export interface VoicePreviewParams {
  voiceId?: string;
  prompt?: string;
  baseVoice?: string;
  languageCode?: string;
  sampleText?: string;
}

export interface TTSContinuityContext {
  prevAudioHash?: string;
  prevTailText?: string;
  isSceneContinuation?: boolean;
}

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
  baseLanguage?: string;
  customVoiceConfig?: {
    prompt?: string;
    baseVoice?: string;
    remoteVoiceId?: string;
  };
  elements?: any[];
  isLookahead?: boolean;
  continuity?: TTSContinuityContext;
}

const LOOKAHEAD_MIN_INTERVAL_MS = 4500;
const MAX_AUTO_RETRY_WAIT_SECONDS = 65;

function inferAudioMimeType(filePath: string): string {
  const ext = extname(filePath || '').toLowerCase();
  switch (ext) {
    case '.wav':
      return 'audio/wav';
    case '.mp3':
      return 'audio/mpeg';
    case '.m4a':
    case '.mp4':
      return 'audio/mp4';
    case '.ogg':
      return 'audio/ogg';
    case '.flac':
      return 'audio/flac';
    case '.webm':
      return 'audio/webm';
    default:
      return 'audio/wav';
  }
}

function isRemoteVoiceIdentifier(id: string): boolean {
  return /^(?:voice_|voicekey_|voices\/)/i.test((id || '').trim());
}

function sleep(ms: number): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function parseRetryDelaySeconds(errText: string, retryAfterHeader?: string | null): number | null {
  if (retryAfterHeader) {
    const num = Number(retryAfterHeader.trim());
    if (Number.isFinite(num) && num > 0) {
      return Math.ceil(num);
    }
    const parsedDate = Date.parse(retryAfterHeader);
    if (Number.isFinite(parsedDate)) {
      const diff = Math.ceil((parsedDate - Date.now()) / 1000);
      if (diff > 0) return diff;
    }
  }

  if (!errText) return null;

  // Match Google duration format e.g. "retry in 12.4s", "retry in 23h57m0.6s", or JSON "retryDelay": "15s"
  const durMatch = errText.match(
    /(?:retry\s+(?:in|after)\s+|"retryDelay"\s*:\s*")(?:(\d+)h)?(?:(\d+)m)?(?:([\d.]+)s)?/i
  );
  if (durMatch && (durMatch[1] || durMatch[2] || durMatch[3])) {
    const h = parseInt(durMatch[1] || '0', 10);
    const m = parseInt(durMatch[2] || '0', 10);
    const s = Math.ceil(parseFloat(durMatch[3] || '0'));
    const total = h * 3600 + m * 60 + s;
    if (total > 0) return total;
  }

  return null;
}

function isDailyQuotaExhausted(errText: string, retrySeconds: number | null): boolean {
  if (retrySeconds !== null && retrySeconds > 120) {
    return true;
  }
  return /free_tier_requests|PerDay|per_day|RequestsPerDay|daily/i.test(errText || '');
}

function hasQuietEndingText(text?: string): boolean {
  if (!text) return false;
  const tail = text.slice(-260).toLowerCase();
  return (
    /<(?:sigh|breath|pause|whisper)>/i.test(tail) ||
    /\((?:whisper|quiet|soft|murmur|under breath|trail|silence|pause)/i.test(tail) ||
    /\.\.\.\s*["”']?$/.test(tail.trim())
  );
}

function buildContinuityStyleCue(
  continuity: TTSContinuityContext | undefined,
  prevLoudness: WavLoudnessInfo | null
): string {
  if (!continuity) return '';

  const isQuietAudio =
    prevLoudness?.tailSpeechRmsDb !== null &&
    prevLoudness?.tailSpeechRmsDb !== undefined &&
    prevLoudness.tailSpeechRmsDb < -24.0;
  const isQuietEnd = isQuietAudio || hasQuietEndingText(continuity.prevTailText);

  if (continuity.isSceneContinuation) {
    if (isQuietEnd) {
      return 'Mid-scene continuation: begin quietly and understated, matching the subdued volume, calm energy, and pace of the preceding lines.';
    }
    return 'Mid-scene continuation: maintain the same steady vocal energy, volume, and conversational pace as the preceding lines without resetting to an opening beat.';
  }

  if (isQuietEnd) {
    return 'Transition smoothly from the quiet, understated close of the previous section; open with restrained, grounded table-read energy and avoid sudden volume spikes.';
  }

  return 'Maintain consistent table-read volume, room tone, and restrained energy matching the previous section.';
}

export class GeminiTTSService {
  private inFlightGenerations = new Map<string, Promise<string>>();
  private lastLookaheadAt = 0;
  private rateLimitCooldownUntil = 0;

  public listVoices(): VoiceOption[] {
    const config = configStore.get();
    const custom: VoiceOption[] = (config.customVoices || []).map((cv) => ({
      id: cv.id,
      name: cv.name,
      gender: cv.gender || ('neutral' as const),
      description: cv.prompt,
      isCustom: true,
      voiceType: cv.voiceType || 'prompted',
      prompt: cv.prompt,
      baseVoice: cv.baseVoice || 'Puck',
      languageCode: cv.languageCode || config.baseLanguage || 'en-GB',
      remoteVoiceId: cv.remoteVoiceId
    }));
    return [...GEMINI_PREBUILT_VOICES, ...custom];
  }

  public async searchVoices(params: VoiceSearchParams = {}): Promise<VoiceSearchResult> {
    const config = configStore.get();
    const apiKey = (config.geminiApiKey || '').trim();
    const rawSearch = (params.search || '').trim();
    const explicitGender = (params.gender || '').trim().toLowerCase();
    const languageCode = (params.languageCode || '').trim();
    const voiceType = (params.type || '').trim().toLowerCase();
    const pageSize = Math.min(Math.max(params.pageSize || 60, 1), 1000);
    const pageToken = (params.pageToken || '').trim();

    // Parse multi-term descriptive queries like "male, 40s, calm"
    const rawTokens = rawSearch
      .split(/[,\s]+/)
      .map((t) => t.trim().toLowerCase())
      .filter((t) => t.length > 0 && !['a', 'an', 'the', 'and', 'with', 'in', 'of'].includes(t));

    let inferredGender = explicitGender;
    const textTokens: string[] = [];
    for (const tok of rawTokens) {
      if (!inferredGender && (tok === 'male' || tok === 'man' || tok === 'masculine')) {
        inferredGender = 'male';
      } else if (!inferredGender && (tok === 'female' || tok === 'woman' || tok === 'feminine')) {
        inferredGender = 'female';
      } else {
        textTokens.push(tok);
      }
    }

    const filterAndScoreLocal = (items: VoiceOption[]): VoiceOption[] => {
      let list = items;
      if (inferredGender) {
        list = list.filter((v) => v.gender === inferredGender);
      }
      if (languageCode) {
        const lcLower = languageCode.toLowerCase();
        list = list.filter((v) => {
          const codes = v.languageCodes || (v.languageCode ? [v.languageCode] : []);
          return codes.length === 0 || codes.some((c) => c.toLowerCase().startsWith(lcLower));
        });
      }
      if (voiceType) {
        list = list.filter((v) => {
          const vt = v.voiceType || (v.isCustom ? 'prompted' : 'prebuilt');
          return vt === voiceType;
        });
      }
      if (textTokens.length > 0) {
        const scored = list
          .map((v) => {
            const haystack = [
              v.name,
              v.id,
              v.description,
              v.accent,
              v.pitch,
              v.persona,
              v.gender,
              ...(v.languageCodes || [])
            ]
              .filter(Boolean)
              .join(' ')
              .toLowerCase();
            let hits = 0;
            for (const tok of textTokens) {
              if (haystack.includes(tok)) hits++;
            }
            return { v, hits };
          })
          .filter((x) => x.hits > 0)
          .sort((a, b) => b.hits - a.hits || a.v.name.localeCompare(b.v.name));
        return scored.map((x) => x.v);
      }
      return list;
    };

    const localFallback = (error?: string): VoiceSearchResult => ({
      voices: filterAndScoreLocal(this.listVoices()),
      source: 'fallback',
      error
    });

    if (!apiKey) {
      return localFallback();
    }

    const fetchApiVoices = async (
      searchQuery: string | undefined,
      reqPageSize: number,
      reqPageToken?: string
    ): Promise<{ voices: VoiceOption[]; nextPageToken?: string }> => {
      const url = new URL('https://generativelanguage.googleapis.com/v1beta/voices');
      url.searchParams.set('key', apiKey);
      url.searchParams.set('page_size', String(reqPageSize));
      if (searchQuery) url.searchParams.set('search', searchQuery);
      if (inferredGender) url.searchParams.set('gender', inferredGender);
      if (languageCode) url.searchParams.set('language_code', languageCode);
      if (voiceType) url.searchParams.set('type', voiceType);
      if (reqPageToken) url.searchParams.set('page_token', reqPageToken);

      const res = await platform.httpFetch(url.toString(), {
        method: 'GET',
        timeoutMs: 10000
      });

      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        throw new Error(`HTTP ${res.status}${errText ? `: ${errText.slice(0, 160)}` : ''}`);
      }

      const data: any = await res.json();
      const rawList = Array.isArray(data?.voices) ? data.voices : [];
      const normalized = rawList
        .map((raw: any) => normalizeApiVoice(raw))
        .filter((v: VoiceOption | null): v is VoiceOption => v !== null);

      return {
        voices: normalized,
        nextPageToken: data?.nextPageToken || data?.next_page_token || undefined
      };
    };

    try {
      let result: { voices: VoiceOption[]; nextPageToken?: string };

      if (textTokens.length <= 1) {
        // Single term or empty: query the API directly with pagination
        result = await fetchApiVoices(textTokens[0], pageSize, pageToken || undefined);
      } else {
        // Multi-term descriptive query (e.g. "male, 40s, calm"):
        // First try searching with the most specific (longest) token, then score against all tokens.
        const primaryToken = [...textTokens].sort((a, b) => b.length - a.length)[0];
        const firstPass = await fetchApiVoices(primaryToken, 250);
        let ranked = filterAndScoreLocal(firstPass.voices);

        // If few/no matches, fetch a broader slice filtered by gender/language/type and score locally
        if (ranked.length === 0) {
          const broader = await fetchApiVoices(undefined, 500);
          ranked = filterAndScoreLocal(broader.voices);
        }
        result = { voices: ranked, nextPageToken: undefined };
      }

      // Merge local custom voices on the first page if matching the type filter
      if (!pageToken && (!voiceType || voiceType === 'prompted')) {
        const localCustoms = filterAndScoreLocal(
          this.listVoices().filter((v) => v.isCustom)
        );
        const seen = new Set(
          result.voices.map((v) => v.remoteVoiceId || v.id)
        );
        const extraCustoms = localCustoms.filter(
          (cv) => !seen.has(cv.remoteVoiceId || cv.id) && !seen.has(cv.id)
        );
        result.voices = [...extraCustoms, ...result.voices];
      }

      return {
        voices: result.voices,
        nextPageToken: result.nextPageToken,
        source: 'api'
      };
    } catch (err: any) {
      console.warn('[Gemini Voices API] searchVoices failed, using fallback:', err?.message || err);
      return localFallback(err?.message || 'Failed to query Gemini Voices API');
    }
  }

  public async createCustomVoice(params: {
    name: string;
    prompt: string;
    baseVoice?: string;
    remixFromVoiceId?: string;
    gender?: 'male' | 'female' | 'neutral';
    languageCode?: string;
  }): Promise<CustomVoice> {
    const config = configStore.get();
    const apiKey = config.geminiApiKey;
    const model = config.ttsModel || 'gemini-3.8-flash-tts';
    const languageCode = params.languageCode || config.baseLanguage || 'en-GB';
    const baseVoice = params.remixFromVoiceId || params.baseVoice || 'Puck';
    const gender = params.gender;
    const cleanName = params.name.trim();
    const cleanPrompt = params.prompt.trim();

    if (!cleanName) {
      throw new Error('Voice name cannot be empty.');
    }
    if (!cleanPrompt) {
      throw new Error('Voice prompt cannot be empty.');
    }

    let remoteVoiceId: string | undefined = undefined;

    // Attempt registration with Gemini Voices API if API key is configured
    if (apiKey && apiKey.trim()) {
      try {
        const url = `https://generativelanguage.googleapis.com/v1beta/voices?key=${apiKey}`;
        const voiceBody: Record<string, any> = {
          model,
          type: 'prompted',
          display_name: cleanName,
          language_code: languageCode,
          prompted: {
            input: cleanPrompt,
            ...(params.remixFromVoiceId ? { base_voice: params.remixFromVoiceId } : {})
          }
        };
        if (gender && gender !== 'neutral') {
          voiceBody.gender = gender;
        }

        const payload = {
          store: true,
          voice: voiceBody
        };

        const res = await platform.httpFetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
          timeoutMs: 20000
        });

        if (res.ok) {
          const data = await res.json();
          remoteVoiceId = data.id || data.name;
          console.log(`[Gemini Voices API] Created remote voice: ${remoteVoiceId} (${cleanName})`);
        } else {
          const errText = await res.text();
          console.warn(
            `[Gemini Voices API warning] Remote registration returned ${res.status}: ${errText}. Using local prompt steering fallback.`
          );
        }
      } catch (e) {
        console.warn(
          '[Gemini Voices API error] Failed to contact remote Voices endpoint, using prompt steering fallback:',
          e
        );
      }
    }

    const id = 'custom_voice_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6);
    const newVoice: CustomVoice = {
      id,
      name: cleanName,
      prompt: cleanPrompt,
      gender: gender || 'neutral',
      baseVoice,
      remixFromVoiceId: params.remixFromVoiceId,
      voiceType: 'prompted',
      languageCode,
      remoteVoiceId,
      createdAt: new Date().toISOString()
    };

    const existing = config.customVoices || [];
    const updated = [...existing, newVoice];
    configStore.save({ customVoices: updated });

    return newVoice;
  }

  public async replicateVoice(params: {
    name: string;
    sourceAudioPath: string;
    consentAudioPath: string;
    languageCode?: string;
    gender?: 'male' | 'female' | 'neutral';
    store?: boolean;
  }): Promise<CustomVoice> {
    const config = configStore.get();
    const apiKey = (config.geminiApiKey || '').trim();
    if (!apiKey) {
      throw new Error('Gemini API key is required for Voice Replication. Configure it in Settings.');
    }

    const cleanName = (params.name || '').trim();
    if (!cleanName) {
      throw new Error('Voice name cannot be empty.');
    }
    if (!params.sourceAudioPath || !(await platform.exists(params.sourceAudioPath))) {
      throw new Error('Please select a valid reference audio file (10–30s of clean speech).');
    }
    if (!params.consentAudioPath || !(await platform.exists(params.consentAudioPath))) {
      throw new Error('Please select a valid consent audio file from the same speaker.');
    }

    const model = config.ttsModel || 'gemini-3.8-flash-tts';
    const languageCode = params.languageCode || config.baseLanguage || 'en-GB';
    const store = params.store !== false;

    const sourceBase64 = await platform.readBase64(params.sourceAudioPath);
    const consentBase64 = await platform.readBase64(params.consentAudioPath);
    if (sourceBase64 === null) {
      throw new Error('Please select a valid reference audio file (10–30s of clean speech).');
    }
    if (consentBase64 === null) {
      throw new Error('Please select a valid consent audio file from the same speaker.');
    }

    const voiceBody: Record<string, any> = {
      model,
      type: 'replicated',
      display_name: cleanName,
      language_code: languageCode,
      replicated: {
        source_audio: {
          mime_type: inferAudioMimeType(params.sourceAudioPath),
          data: sourceBase64
        },
        consent_audio: {
          mime_type: inferAudioMimeType(params.consentAudioPath),
          data: consentBase64
        }
      }
    };
    if (params.gender && params.gender !== 'neutral') {
      voiceBody.gender = params.gender;
    }

    const url = `https://generativelanguage.googleapis.com/v1beta/voices?key=${apiKey}`;
    const res = await platform.httpFetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ store, voice: voiceBody }),
      timeoutMs: 45000
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(
        `Voice Replication failed (HTTP ${res.status}): ${errText.slice(0, 300) || `HTTP ${res.status}`}`
      );
    }

    const data: any = await res.json();
    const remoteVoiceId: string | undefined = data.id || data.key || data.name;
    if (!remoteVoiceId) {
      throw new Error('Voice Replication succeeded but no voice ID or key was returned by the API.');
    }

    const id = 'replicated_voice_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6);
    const newVoice: CustomVoice = {
      id,
      name: cleanName,
      prompt: store
        ? 'Replicated voice (stored in Google project, 1-year TTL)'
        : 'Replicated voice (stateless local voice key, 7-day TTL)',
      gender: params.gender || 'neutral',
      voiceType: 'replicated',
      languageCode,
      remoteVoiceId,
      createdAt: new Date().toISOString()
    };

    const existing = config.customVoices || [];
    configStore.save({ customVoices: [...existing, newVoice] });

    return newVoice;
  }

  public async deleteCustomVoice(voiceId: string): Promise<boolean> {
    const config = configStore.get();
    const existing = config.customVoices || [];
    const target = existing.find((v) => v.id === voiceId || v.name === voiceId);
    if (!target) return false;

    // Attempt remote deletion if remoteVoiceId exists
    if (target.remoteVoiceId && config.geminiApiKey) {
      try {
        const cleanRemoteName = target.remoteVoiceId.replace(/^voices\//, '');
        const url = `https://generativelanguage.googleapis.com/v1beta/voices/${encodeURIComponent(
          cleanRemoteName
        )}?key=${config.geminiApiKey}`;
        await platform.httpFetch(url, { method: 'DELETE', timeoutMs: 6000 });
      } catch (e) {
        console.warn('[Gemini Voices API] Remote voice deletion warning:', e);
      }
    }

    const updated = existing.filter((v) => v.id !== target.id);

    // Cleanup narratorVoice and voiceAssignments if using this deleted voice
    const voiceAssignments = { ...(config.voiceAssignments || {}) };
    let narratorVoice = config.narratorVoice || 'Puck';
    if (narratorVoice === target.id || narratorVoice === target.name) {
      narratorVoice = 'Puck';
    }
    Object.keys(voiceAssignments).forEach((char) => {
      if (voiceAssignments[char] === target.id || voiceAssignments[char] === target.name) {
        delete voiceAssignments[char];
      }
    });

    configStore.save({
      customVoices: updated,
      narratorVoice,
      voiceAssignments
    });

    return true;
  }

  public async renameCustomVoice(voiceId: string, newName: string): Promise<CustomVoice | null> {
    const config = configStore.get();
    const existing = config.customVoices || [];
    const target = existing.find((v) => v.id === voiceId || v.name === voiceId);
    if (!target) return null;

    const trimmed = newName.trim();
    if (!trimmed) throw new Error('Voice name cannot be empty.');

    const oldName = target.name;
    target.name = trimmed;

    const voiceAssignments = { ...(config.voiceAssignments || {}) };
    let narratorVoice = config.narratorVoice;
    if (narratorVoice === oldName) narratorVoice = target.id;
    Object.keys(voiceAssignments).forEach((char) => {
      if (voiceAssignments[char] === oldName) voiceAssignments[char] = target.id;
    });

    configStore.save({
      customVoices: existing,
      narratorVoice,
      voiceAssignments
    });

    return target;
  }

  public async updateCustomVoice(
    voiceId: string,
    updates: Partial<CustomVoice>
  ): Promise<CustomVoice | null> {
    const config = configStore.get();
    const existing = config.customVoices || [];
    const target = existing.find((v) => v.id === voiceId || v.name === voiceId);
    if (!target) return null;

    if (updates.name && updates.name.trim()) target.name = updates.name.trim();
    if (updates.prompt && updates.prompt.trim()) target.prompt = updates.prompt.trim();
    if (updates.gender) target.gender = updates.gender;
    if (updates.baseVoice) target.baseVoice = updates.baseVoice;
    if (updates.remixFromVoiceId !== undefined) target.remixFromVoiceId = updates.remixFromVoiceId;
    if (updates.languageCode) target.languageCode = updates.languageCode;

    configStore.save({ customVoices: existing });
    return target;
  }

  public async generateAudio(options: TTSRequestOptions): Promise<string> {
    const { audioHash } = options;

    // 1. Check disk cache first
    const cachedPath = await cacheManager.getAudioPath(audioHash);
    if (cachedPath) {
      return cachedPath;
    }

    // 2. Deduplicate concurrent calls for the same audioHash
    const existing = this.inFlightGenerations.get(audioHash);
    if (existing) {
      return existing;
    }

    const promise = this.executeGenerateAudio(options).finally(() => {
      this.inFlightGenerations.delete(audioHash);
    });

    this.inFlightGenerations.set(audioHash, promise);
    return promise;
  }

  private async executeGenerateAudio(options: TTSRequestOptions): Promise<string> {
    const { audioHash, dramatizedText, chunkTitle, contentHash, dramatistHash } = options;

    const config = configStore.get();
    const apiKey = config.geminiApiKey;
    if (!apiKey || !apiKey.trim()) {
      throw new Error(
        'Gemini API key is not configured. Please enter your Google AI Studio API key in Settings.'
      );
    }

    const model = config.ttsModel || 'gemini-3.8-flash-tts';
    const languageCode = options.baseLanguage || config.baseLanguage || 'en-GB';
    const performancePrompt = options.customPerformancePrompt || config.ttsPerformancePrompt;
    const narratorVoice = options.narratorVoice || config.narratorVoice || 'Puck';
    const characterVoices = options.characterVoices || config.voiceAssignments || {};

    // Analyze preceding audio/text for energy & loudness continuity
    const prevAudioPath = options.continuity?.prevAudioHash
      ? await cacheManager.getAudioPath(options.continuity.prevAudioHash)
      : null;
    const prevLoudness = prevAudioPath ? await analyzeWavFileLoudness(prevAudioPath) : null;
    const continuityCue = buildContinuityStyleCue(options.continuity, prevLoudness);

    const resolveVoiceName = (voiceIdOrName: string): string => {
      const cv = (config.customVoices || []).find(
        (c) => c.id === voiceIdOrName || c.name === voiceIdOrName
      );
      return cv?.baseVoice || voiceIdOrName || 'Puck';
    };

    const getSpeakerVoiceId = (speaker: string): string => {
      if (!speaker || speaker.toLowerCase() === 'narrator') {
        return narratorVoice;
      }
      if (characterVoices[speaker]) {
        return characterVoices[speaker];
      }
      const found = Object.keys(characterVoices).find(
        (k) => k.toLowerCase() === speaker.toLowerCase()
      );
      if (found && characterVoices[found]) {
        return characterVoices[found];
      }
      return narratorVoice;
    };

    const resolveVoiceForSpeaker = (speaker: string): string => {
      return resolveVoiceName(getSpeakerVoiceId(speaker));
    };

    const getSpeakerStyle = (speaker: string): string => {
      const voiceId = getSpeakerVoiceId(speaker);
      const cv = (config.customVoices || []).find(
        (c) => c.id === voiceId || c.name === voiceId
      );
      if (cv && cv.prompt) {
        return `Vocal persona: ${cv.prompt}.`;
      }
      return '';
    };

    // Extract turns if elements provided
    let turns: Array<{ speaker: string; text: string }> = [];
    if (options.elements && Array.isArray(options.elements) && options.elements.length > 0) {
      let currentSpeaker = 'Narrator';
      for (const el of options.elements) {
        const type = String(el.type || '').toUpperCase();
        const text = (el.clean || el.raw || '').trim();
        if (!text) continue;

        if (type === 'SCENE_HEADING' || type === 'ACTION' || type === 'TRANSITION' || type === 'TITLE') {
          currentSpeaker = 'Narrator';
          turns.push({ speaker: 'Narrator', text });
        } else if (type === 'CHARACTER') {
          currentSpeaker = text.replace(/\s*\(.*?\)/g, '').trim();
        } else if (type === 'DIALOGUE') {
          turns.push({ speaker: currentSpeaker || 'Narrator', text });
        }
      }
    }

    // Merge consecutive turns with the same speaker
    const mergedTurns: Array<{ speaker: string; text: string }> = [];
    for (const t of turns) {
      if (
        mergedTurns.length > 0 &&
        mergedTurns[mergedTurns.length - 1].speaker.toLowerCase() === t.speaker.toLowerCase()
      ) {
        mergedTurns[mergedTurns.length - 1].text += ' ' + t.text;
      } else {
        mergedTurns.push({ ...t });
      }
    }

    // Determine if multiSpeakerVoiceConfig should be used
    let isMultiSpeaker = false;
    let speaker1Config: { speaker: string; voiceName: string } | null = null;
    let speaker2Config: { speaker: string; voiceName: string } | null = null;

    if (!options.singleNarratorMode && mergedTurns.length > 1) {
      // Find all unique speakers and their assigned voices
      const speakerVoiceMap = new Map<string, string>();
      for (const t of mergedTurns) {
        if (!speakerVoiceMap.has(t.speaker)) {
          speakerVoiceMap.set(t.speaker, resolveVoiceForSpeaker(t.speaker));
        }
      }

      // Check how many distinct voices are assigned
      const distinctVoices = new Set(speakerVoiceMap.values());
      if (distinctVoices.size >= 2) {
        // Multi-speaker is viable!
        // Rank speakers by total dialogue/text length
        const speakerLengths = new Map<string, number>();
        for (const t of mergedTurns) {
          speakerLengths.set(t.speaker, (speakerLengths.get(t.speaker) || 0) + t.text.length);
        }
        const sortedSpeakers = Array.from(speakerLengths.keys()).sort(
          (a, b) => (speakerLengths.get(b) || 0) - (speakerLengths.get(a) || 0)
        );

        const primarySpeaker = sortedSpeakers[0];
        const primaryVoice = speakerVoiceMap.get(primarySpeaker)!;
        const secondarySpeaker =
          sortedSpeakers.slice(1).find((s) => speakerVoiceMap.get(s) !== primaryVoice) ||
          sortedSpeakers[1];
        const secondaryVoice = speakerVoiceMap.get(secondarySpeaker)!;

        speaker1Config = { speaker: primarySpeaker, voiceName: primaryVoice };
        speaker2Config = { speaker: secondarySpeaker, voiceName: secondaryVoice };
        isMultiSpeaker = true;

        // Map any third/minor speaker turns to primary or secondary (whichever matches voice, or primary)
        for (const t of mergedTurns) {
          if (t.speaker !== primarySpeaker && t.speaker !== secondarySpeaker) {
            const v = speakerVoiceMap.get(t.speaker);
            if (v === secondaryVoice) {
              t.speaker = secondarySpeaker;
            } else {
              t.speaker = primarySpeaker;
            }
          }
        }
      }
    }

    let payload: any;

    const resolveVoiceConfig = (voiceIdOrName: string): Record<string, any> => {
      const cv = (config.customVoices || []).find(
        (c) => c.id === voiceIdOrName || c.name === voiceIdOrName
      );
      if (cv?.remoteVoiceId) {
        return { voice: cv.remoteVoiceId };
      }
      if (isRemoteVoiceIdentifier(voiceIdOrName)) {
        return { voice: voiceIdOrName };
      }
      return {
        prebuiltVoiceConfig: {
          voiceName: cv?.baseVoice || voiceIdOrName || 'Puck'
        }
      };
    };

    if (isMultiSpeaker && speaker1Config && speaker2Config) {
      const spk1VoiceId = getSpeakerVoiceId(speaker1Config.speaker);
      const spk2VoiceId = getSpeakerVoiceId(speaker2Config.speaker);
      // Multi-speaker payload (exactly 2 speaker configs as required by Gemini)
      payload = {
        contents: [
          {
            role: 'user',
            parts: mergedTurns.map((t, idx) => {
              const speakerStyle = getSpeakerStyle(t.speaker);
              const styleParts = [
                speakerStyle,
                performancePrompt,
                idx === 0 ? continuityCue : ''
              ]
                .filter(Boolean)
                .join(' ')
                .trim();
              const metadata: any = { speaker: t.speaker };
              if (styleParts) {
                metadata.style = styleParts;
              }
              return {
                text: t.text,
                speechMetadata: metadata
              };
            })
          }
        ],
        generationConfig: {
          responseModalities: ['AUDIO'],
          speechConfig: {
            language_code: languageCode,
            multiSpeakerVoiceConfig: {
              speakerVoiceConfigs: [
                {
                  speaker: speaker1Config.speaker,
                  voiceConfig: resolveVoiceConfig(spk1VoiceId)
                },
                {
                  speaker: speaker2Config.speaker,
                  voiceConfig: resolveVoiceConfig(spk2VoiceId)
                }
              ]
            }
          }
        }
      };
    } else {
      // Single speaker payload
      const selectedVoiceId = narratorVoice;
      const customVoice = (config.customVoices || []).find(
        (cv) => cv.id === selectedVoiceId || cv.name === selectedVoiceId
      );

      let voiceConfig: any;
      let personaPrompt = '';

      if (options.customVoiceConfig) {
        if (options.customVoiceConfig.remoteVoiceId) {
          voiceConfig = { voice: options.customVoiceConfig.remoteVoiceId };
        } else {
          voiceConfig = resolveVoiceConfig(options.customVoiceConfig.baseVoice || 'Puck');
        }
        if (options.customVoiceConfig.prompt) {
          personaPrompt = `Vocal persona and tone: ${options.customVoiceConfig.prompt}. Accent/Language: ${languageCode}.`;
        }
      } else if (customVoice) {
        voiceConfig = resolveVoiceConfig(customVoice.id);
        if (customVoice.voiceType !== 'replicated' && customVoice.prompt) {
          personaPrompt = `Vocal persona and tone: ${customVoice.prompt}. Accent/Language: ${
            customVoice.languageCode || languageCode
          }.`;
        }
      } else {
        voiceConfig = resolveVoiceConfig(selectedVoiceId);
        if (languageCode === 'en-GB') {
          personaPrompt = 'Speak in authentic British English (en-GB).';
        }
      }

      const combinedStyle = [personaPrompt, performancePrompt, continuityCue]
        .filter(Boolean)
        .join(' ')
        .trim();
      const part: any = {
        text: dramatizedText || (mergedTurns.length > 0 ? mergedTurns.map((t) => t.text).join('\n\n') : '')
      };
      if (combinedStyle) {
        part.speechMetadata = {
          style: combinedStyle
        };
      }

      payload = {
        contents: [
          {
            role: 'user',
            parts: [part]
          }
        ],
        generationConfig: {
          responseModalities: ['AUDIO'],
          speechConfig: {
            language_code: languageCode,
            voiceConfig
          }
        }
      };
    }

    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      model
    )}:generateContent?key=${apiKey}`;

    const maxRetries = options.isLookahead ? 1 : 3;
    let res: HttpResponse | null = null;

    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      // Respect active short rate-limit cooldown
      const now = Date.now();
      if (this.rateLimitCooldownUntil > now) {
        const cooldownWait = Math.min(this.rateLimitCooldownUntil - now, MAX_AUTO_RETRY_WAIT_SECONDS * 1000);
        await sleep(cooldownWait);
      }

      // Pace background lookahead calls so we don't burst Tier 1 RPM/TPM limits
      if (options.isLookahead && attempt === 0) {
        const elapsed = Date.now() - this.lastLookaheadAt;
        if (elapsed < LOOKAHEAD_MIN_INTERVAL_MS) {
          await sleep(LOOKAHEAD_MIN_INTERVAL_MS - elapsed);
        }
        this.lastLookaheadAt = Date.now();
      }

      res = await platform.httpFetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        timeoutMs: 120000
      });

      if (res.ok) {
        break;
      }

      const errText = await res.text();
      // Auto-detect tier from response error if metric indicates free_tier
      if (errText.includes('free_tier_requests')) {
        configStore.save({ detectedTier: 'free' });
      } else if (errText.includes('generate_content_requests')) {
        configStore.save({ detectedTier: 'paid' });
      }

      const retryAfterHeader = res.headers?.get?.('retry-after') || null;
      const retrySeconds = parseRetryDelaySeconds(errText, retryAfterHeader);
      const dailyExhausted = isDailyQuotaExhausted(errText, retrySeconds);

      const canRetry =
        attempt < maxRetries &&
        !dailyExhausted &&
        (res.status === 503 ||
          (res.status === 429 && (retrySeconds === null || retrySeconds <= MAX_AUTO_RETRY_WAIT_SECONDS)));

      if (canRetry) {
        const fallbackWaitSec = res.status === 503 ? 2 * Math.pow(2, attempt) : 4 * Math.pow(2, attempt);
        const waitSec = Math.min(
          MAX_AUTO_RETRY_WAIT_SECONDS,
          Math.max(2, retrySeconds ?? fallbackWaitSec)
        );
        // For background lookahead, don't stall for long waits — let it stop quietly
        if (!options.isLookahead || waitSec <= 20) {
          const jitterMs = Math.floor(Math.random() * 500);
          const waitMs = waitSec * 1000 + jitterMs;
          this.rateLimitCooldownUntil = Math.max(this.rateLimitCooldownUntil, Date.now() + waitMs);
          console.warn(
            `[Gemini TTS] HTTP ${res.status} rate/capacity limit on attempt ${attempt + 1}/${maxRetries + 1}. Waiting ${waitSec}s before retry...`
          );
          await sleep(waitMs);
          continue;
        }
      }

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

    if (!res || !res.ok) {
      throw new Error('Gemini TTS API error: failed after retries.');
    }

    const data = await res.json();
    const candidate = data.candidates?.[0];
    if (!candidate?.content?.parts?.length) {
      throw new Error('Gemini TTS returned no audio candidates.');
    }

    // Locate inline audio data part
    let base64Data: string | null = null;
    let mimeType = 'audio/wav';

    for (const partItem of candidate.content.parts) {
      if (partItem.inlineData && partItem.inlineData.data) {
        base64Data = partItem.inlineData.data;
        mimeType = partItem.inlineData.mimeType || mimeType;
        break;
      }
    }

    if (!base64Data) {
      throw new Error('Gemini TTS response did not contain inline audio data.');
    }

    let buffer: Uint8Array = base64ToBytes(base64Data);
    let ext = 'wav';
    if (mimeType.includes('mp3')) ext = 'mp3';
    else if (mimeType.includes('ogg')) ext = 'ogg';

    if (ext === 'wav') {
      buffer = smoothWavBuffer(buffer, {
        prevSpeechRmsDb: prevLoudness?.speechRmsDb,
        prevTailRmsDb: prevLoudness?.tailSpeechRmsDb
      });
    }

    // Save to cache
    const savedPath = await cacheManager.saveAudio(audioHash, buffer, ext, {
      audioHash,
      dramatistHash,
      contentHash,
      chunkTitle
    });

    return savedPath;
  }

  public async previewVoice(
    params: VoicePreviewParams
  ): Promise<{ audioPath: string; audioUrl: string }> {
    const config = configStore.get();
    const languageCode = params.languageCode || config.baseLanguage || 'en-GB';
    const sampleText =
      params.sampleText?.trim() ||
      config.voicePreviewSampleText?.trim() ||
      DEFAULT_VOICE_PREVIEW_TEXT;

    let prompt = params.prompt?.trim() || '';
    let baseVoice = params.baseVoice || 'Puck';
    let remoteVoiceId: string | undefined = undefined;
    let voiceDisplayName = params.voiceId || 'Custom Voice';

    if (params.voiceId) {
      const custom = (config.customVoices || []).find(
        (cv) => cv.id === params.voiceId || cv.name === params.voiceId
      );
      if (custom) {
        voiceDisplayName = custom.name;
        prompt = prompt || custom.prompt;
        baseVoice = params.baseVoice || custom.baseVoice || 'Puck';
        remoteVoiceId = custom.remoteVoiceId;
      } else {
        voiceDisplayName = params.voiceId;
        baseVoice = params.voiceId;
      }
    }

    const hashPayload = [
      'voice_preview_v2',
      voiceDisplayName,
      baseVoice,
      prompt,
      languageCode,
      sampleText
    ].join(':::');
    const audioHash = cacheManager.computeHash(hashPayload);

    // 1. Check disk cache first
    const cachedPath = await cacheManager.getAudioPath(audioHash);
    if (cachedPath) {
      return {
        audioPath: cachedPath,
        audioUrl: `audio://localhost/${basename(cachedPath)}`
      };
    }

    // 2. Generate audio
    const savedPath = await this.generateAudio({
      dramatizedText: sampleText,
      audioHash,
      chunkTitle: `Preview: ${voiceDisplayName}`,
      narratorVoice: baseVoice,
      baseLanguage: languageCode,
      singleNarratorMode: true,
      customVoiceConfig: prompt
        ? {
            prompt,
            baseVoice,
            remoteVoiceId
          }
        : undefined
    });

    return {
      audioPath: savedPath,
      audioUrl: `audio://localhost/${basename(savedPath)}`
    };
  }
}

export function normalizeApiVoice(raw: any): VoiceOption | null {
  if (!raw || typeof raw !== 'object') return null;
  const rawId = raw.id || (typeof raw.name === 'string' ? raw.name.replace(/^voices\//, '') : '');
  const id = String(rawId || '').trim();
  if (!id) return null;

  const displayName = String(raw.displayName || raw.display_name || id).trim();
  const rawGender = String(raw.gender || raw.ssmlGender || raw.ssml_gender || '').toLowerCase();
  let gender: 'male' | 'female' | 'neutral' = 'neutral';
  if (rawGender.includes('female') || rawGender === 'f') gender = 'female';
  else if (rawGender.includes('male') || rawGender === 'm') gender = 'male';

  const rawLangs = raw.languageCodes || raw.language_codes;
  const singleLang = raw.languageCode || raw.language_code;
  const languageCodes: string[] = Array.isArray(rawLangs)
    ? rawLangs.map(String)
    : singleLang
    ? [String(singleLang)]
    : [];

  const accent = raw.accent ? String(raw.accent).trim() : undefined;
  const pitch = raw.pitch ? String(raw.pitch).trim() : undefined;
  const persona = raw.persona ? String(raw.persona).trim() : undefined;

  const rawType = String(raw.type || 'prebuilt').toLowerCase();
  const voiceType: 'prebuilt' | 'prompted' | 'replicated' =
    rawType === 'prompted'
      ? 'prompted'
      : rawType === 'replicated'
      ? 'replicated'
      : 'prebuilt';

  const description =
    String(raw.description || '').trim() ||
    [persona, accent, pitch].filter(Boolean).join(' · ');

  return {
    id,
    name: displayName,
    gender,
    description,
    isCustom: voiceType === 'prompted' || voiceType === 'replicated',
    voiceType,
    languageCode: languageCodes[0],
    languageCodes,
    accent,
    pitch,
    persona,
    remoteVoiceId: voiceType !== 'prebuilt' ? raw.name || id : undefined
  };
}

export const geminiTTSService = new GeminiTTSService();
