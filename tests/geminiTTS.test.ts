import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from 'vitest';

const { testHomeDir } = vi.hoisted(() => {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const os = require('node:os');
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const pathMod = require('node:path');
  return {
    testHomeDir: pathMod.join(os.tmpdir(), `tableread-tts-test-${process.pid}`)
  };
});

vi.mock('node:os', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:os')>();
  return {
    ...actual,
    default: {
      ...actual,
      homedir: () => testHomeDir
    },
    homedir: () => testHomeDir
  };
});

import { GeminiTTSService, normalizeApiVoice } from '../src/main/services/geminiTTS';
import { configStore } from '../src/main/services/configStore';

describe('GeminiTTSService - Custom Voices & Base Language', () => {
  let ttsService: GeminiTTSService;

  beforeEach(() => {
    ttsService = new GeminiTTSService();
    // Stub fetch to avoid real network requests during unit tests
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ name: 'voices/test_voice_123' }),
        text: async () => ''
      })
    );

    // Reset configStore customVoices and baseLanguage
    configStore.save({
      geminiApiKey: '',
      customVoices: [],
      baseLanguage: 'en-GB',
      narratorVoice: 'Puck',
      voiceAssignments: {}
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  afterAll(() => {
    try {
      fs.rmSync(testHomeDir, { recursive: true, force: true });
    } catch {}
  });

  it('lists prebuilt voices and defaults base language to en-GB', () => {
    const voices = ttsService.listVoices();
    expect(voices.length).toBeGreaterThan(0);
    const puck = voices.find((v) => v.name === 'Puck');
    expect(puck).toBeDefined();
    expect(configStore.get().baseLanguage).toBe('en-GB');
  });

  it('creates a custom voice with prompt and default language', async () => {
    const custom = await ttsService.createCustomVoice({
      name: 'Detective Higgins',
      prompt: 'Gruff, weary 1940s noir detective with a raspy baritone and dry delivery',
      baseVoice: 'Fenrir'
    });

    expect(custom.name).toBe('Detective Higgins');
    expect(custom.prompt).toContain('1940s noir detective');
    expect(custom.baseVoice).toBe('Fenrir');
    expect(custom.languageCode).toBe('en-GB');

    const voices = ttsService.listVoices();
    const found = voices.find((v) => v.id === custom.id);
    expect(found).toBeDefined();
    expect(found?.isCustom).toBe(true);
    expect(found?.prompt).toBe(custom.prompt);
  });

  it('validates empty voice name or prompt on creation', async () => {
    await expect(
      ttsService.createCustomVoice({ name: '', prompt: 'Some prompt' })
    ).rejects.toThrow('Voice name cannot be empty');

    await expect(
      ttsService.createCustomVoice({ name: 'Valid Name', prompt: '   ' })
    ).rejects.toThrow('Voice prompt cannot be empty');
  });

  it('renames an existing custom voice', async () => {
    const custom = await ttsService.createCustomVoice({
      name: 'Sir Charles',
      prompt: 'Aristocratic English gentleman, haughty and articulate',
      languageCode: 'en-GB'
    });

    const updated = await ttsService.renameCustomVoice(custom.id, 'Lord Charles');
    expect(updated?.name).toBe('Lord Charles');

    const voices = ttsService.listVoices();
    expect(voices.find((v) => v.id === custom.id)?.name).toBe('Lord Charles');
  });

  it('deletes custom voice and resets assignments using it', async () => {
    const custom = await ttsService.createCustomVoice({
      name: 'Archie',
      prompt: 'Cockney chimney sweep, cheerful and fast-talking'
    });

    // Assign Archie to narrator and a character
    configStore.save({
      narratorVoice: custom.id,
      voiceAssignments: { ARCHIE: custom.id, BOB: 'Puck' }
    });

    const deleted = await ttsService.deleteCustomVoice(custom.id);
    expect(deleted).toBe(true);

    const config = configStore.get();
    expect(config.customVoices.find((v) => v.id === custom.id)).toBeUndefined();
    // Narrator should revert to Puck fallback
    expect(config.narratorVoice).toBe('Puck');
    // Voice assignment for ARCHIE should be removed, BOB kept
    expect(config.voiceAssignments.ARCHIE).toBeUndefined();
    expect(config.voiceAssignments.BOB).toBe('Puck');
  });

  it('constructs native multiSpeakerVoiceConfig when 2 distinct voices are present', async () => {
    configStore.save({
      geminiApiKey: 'test-api-key',
      narratorVoice: 'Leda',
      voiceAssignments: { Lil: 'Zephyr' },
      singleNarratorMode: false
    });

    let capturedPayload: any = null;
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation(async (_, req) => {
        if (req?.body) {
          capturedPayload = JSON.parse(req.body);
        }
        return {
          ok: true,
          json: async () => ({
            candidates: [
              {
                content: {
                  parts: [
                    {
                      inlineData: {
                        mimeType: 'audio/wav',
                        data: 'UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA='
                      }
                    }
                  ]
                }
              }
            ]
          })
        };
      })
    );

    const elements = [
      { type: 'ACTION', clean: 'The headlights cut through the midnight mist.' },
      { type: 'CHARACTER', clean: 'Lil' },
      { type: 'DIALOGUE', clean: 'Did you hear that sound?' }
    ];

    await ttsService.generateAudio({
      dramatizedText: 'Sample text',
      audioHash: 'test_multi_hash_' + Date.now(),
      elements,
      narratorVoice: 'Leda',
      characterVoices: { Lil: 'Zephyr' },
      singleNarratorMode: false
    });

    expect(capturedPayload).toBeDefined();
    const speechConfig = capturedPayload.generationConfig.speechConfig;
    expect(speechConfig.multiSpeakerVoiceConfig).toBeDefined();
    expect(speechConfig.multiSpeakerVoiceConfig.speakerVoiceConfigs.length).toBe(2);

    const speakers = speechConfig.multiSpeakerVoiceConfig.speakerVoiceConfigs.map((s: any) => s.speaker);
    expect(speakers).toContain('Narrator');
    expect(speakers).toContain('Lil');
    expect(capturedPayload.contents[0].parts.length).toBe(2);
  });

  it('auto-detects free tier when API error reports free_tier_requests', async () => {
    configStore.save({
      geminiApiKey: 'test-api-key',
      detectedTier: 'unknown'
    });

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
        status: 429,
        text: async () =>
          'Quota exceeded for metric: generativelanguage.googleapis.com/generate_content_free_tier_requests, limit: 10'
      })
    );

    await expect(
      ttsService.generateAudio({
        dramatizedText: 'Sample text',
        audioHash: 'test_err_hash_' + Date.now()
      })
    ).rejects.toThrow('Gemini TTS API error (HTTP 429)');

    expect(configStore.get().detectedTier).toBe('free');
  });

  it('automatically retries short-window HTTP 429 rate limits and appends continuity style cue', async () => {
    configStore.save({
      geminiApiKey: 'test-api-key',
      narratorVoice: 'Puck',
      singleNarratorMode: true
    });

    let callCount = 0;
    let capturedPayload: any = null;

    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation(async (_, req) => {
        callCount++;
        if (req?.body) {
          capturedPayload = JSON.parse(req.body);
        }
        if (callCount === 1) {
          return {
            ok: false,
            status: 429,
            headers: { get: () => '1' },
            text: async () =>
              'Quota exceeded for metric: generativelanguage.googleapis.com/generate_content_requests_per_minute. Please retry in 1s.'
          };
        }
        return {
          ok: true,
          json: async () => ({
            candidates: [
              {
                content: {
                  parts: [
                    {
                      inlineData: {
                        mimeType: 'audio/wav',
                        data: 'UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA='
                      }
                    }
                  ]
                }
              }
            ]
          })
        };
      })
    );

    const saved = await ttsService.generateAudio({
      dramatizedText: 'He lowers his voice.',
      audioHash: 'test_retry_continuity_' + Date.now(),
      singleNarratorMode: true,
      continuity: {
        prevTailText: 'She closes the door quietly. <sigh>',
        isSceneContinuation: true
      }
    });

    expect(callCount).toBe(2);
    expect(saved).toContain('.wav');
    const style = capturedPayload.contents[0].parts[0].speechMetadata?.style || '';
    expect(style).toContain('Mid-scene continuation');
    expect(style).toContain('subdued volume');
  });

  it('normalizes Gemini Voices API entries and searches multi-term descriptive queries', async () => {
    const normalized = normalizeApiVoice({
      id: 'en-gb-calm-40s',
      display_name: 'Arthur',
      description: 'Calm British male voice in his 40s with steady delivery',
      gender: 'MALE',
      language_codes: ['en-GB'],
      pitch: 'low',
      type: 'prebuilt'
    });
    expect(normalized?.id).toBe('en-gb-calm-40s');
    expect(normalized?.name).toBe('Arthur');
    expect(normalized?.gender).toBe('male');
    expect(normalized?.languageCode).toBe('en-GB');
    expect(normalized?.pitch).toBe('low');

    configStore.save({ geminiApiKey: 'test-key' });

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          voices: [
            {
              id: 'en-gb-arthur',
              display_name: 'Arthur',
              description: 'Calm British narrator in his 40s',
              gender: 'MALE',
              language_codes: ['en-GB'],
              type: 'prebuilt'
            },
            {
              id: 'en-us-brad',
              display_name: 'Brad',
              description: 'Energetic announcer in his 40s',
              gender: 'MALE',
              language_codes: ['en-US'],
              type: 'prebuilt'
            }
          ]
        })
      })
    );

    const res = await ttsService.searchVoices({ search: 'male, 40s, calm' });
    expect(res.source).toBe('api');
    expect(res.voices.length).toBeGreaterThanOrEqual(1);
    expect(res.voices[0].id).toBe('en-gb-arthur');
  });

  it('sends model, gender, and base_voice when creating/remixing a custom voice via Voices API', async () => {
    configStore.save({ geminiApiKey: 'test-key', ttsModel: 'gemini-3.8-flash-tts' });
    let capturedBody: any = null;

    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation(async (_url: string, init: any) => {
        capturedBody = JSON.parse(init.body);
        return {
          ok: true,
          json: async () => ({ id: 'voice_remixed_123' })
        };
      })
    );

    const created = await ttsService.createCustomVoice({
      name: 'Older Puck',
      prompt: 'Make it older and raspier',
      remixFromVoiceId: 'Puck',
      gender: 'male',
      languageCode: 'en-GB'
    });

    expect(created.remoteVoiceId).toBe('voice_remixed_123');
    expect(capturedBody.store).toBe(true);
    expect(capturedBody.voice.model).toBe('gemini-3.8-flash-tts');
    expect(capturedBody.voice.type).toBe('prompted');
    expect(capturedBody.voice.gender).toBe('male');
    expect(capturedBody.voice.prompted.base_voice).toBe('Puck');
    expect(capturedBody.voice.prompted.input).toBe('Make it older and raspier');
  });

  it('replicates a voice with base64 source_audio and consent_audio via POST /v1beta/voices', async () => {
    configStore.save({ geminiApiKey: 'test-key', ttsModel: 'gemini-3.8-flash-tts' });
    const tmpDir = fs.mkdtempSync(path.join(testHomeDir, 'tableread-rep-test-'));
    const srcPath = path.join(tmpDir, 'ref.wav');
    const consentPath = path.join(tmpDir, 'consent.wav');
    fs.writeFileSync(srcPath, Buffer.from('RIFF_SRC'));
    fs.writeFileSync(consentPath, Buffer.from('RIFF_CONSENT'));

    let capturedBody: any = null;
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation(async (_url: string, init: any) => {
        capturedBody = JSON.parse(init.body);
        return {
          ok: true,
          json: async () => ({ id: 'voice_replicated_999' })
        };
      })
    );

    try {
      const rep = await ttsService.replicateVoice({
        name: 'Tim Clone',
        sourceAudioPath: srcPath,
        consentAudioPath: consentPath,
        languageCode: 'en-GB',
        gender: 'male',
        store: true
      });

      expect(rep.remoteVoiceId).toBe('voice_replicated_999');
      expect(rep.voiceType).toBe('replicated');
      expect(capturedBody.store).toBe(true);
      expect(capturedBody.voice.type).toBe('replicated');
      expect(capturedBody.voice.replicated.source_audio.mime_type).toBe('audio/wav');
      expect(capturedBody.voice.replicated.source_audio.data).toBe(Buffer.from('RIFF_SRC').toString('base64'));
      expect(capturedBody.voice.replicated.consent_audio.data).toBe(Buffer.from('RIFF_CONSENT').toString('base64'));
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
