import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { CacheManager } from '../src/main/services/cacheManager';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

describe('CacheManager', () => {
  let cacheManager: CacheManager;
  const testDir = path.join(os.tmpdir(), 'tableread-test-cache');

  beforeEach(() => {
    cacheManager = new CacheManager(testDir);
  });

  afterEach(() => {
    try {
      fs.rmSync(testDir, { recursive: true, force: true });
    } catch {}
  });

  it('computes MD5 hashes consistently', () => {
    const hash1 = cacheManager.computeHash('Scene 1: INT. MANSION');
    const hash2 = cacheManager.computeHash('Scene 1: INT. MANSION');
    const hash3 = cacheManager.computeHash('Scene 2: EXT. PARK');

    expect(hash1).toBe(hash2);
    expect(hash1).not.toBe(hash3);
    expect(hash1.length).toBe(32);
    expect(hash1).toBe(crypto.createHash('md5').update('Scene 1: INT. MANSION').digest('hex'));
  });

  it('saves and retrieves dramatist text', async () => {
    const textHash = cacheManager.computeHash('dramatist_test_scene');
    const dramatizedContent = 'Joshua opens the ancient ledger. "Look at this," he whispers.';

    await cacheManager.saveDramatistText(textHash, dramatizedContent);
    const retrieved = await cacheManager.getDramatistText(textHash);

    expect(retrieved).toBe(dramatizedContent);
  });

  it('saves audio buffer and checks cache presence', async () => {
    const audioHash = cacheManager.computeHash('audio_test_scene');
    const dummyAudio = Buffer.from('FAKE_AUDIO_DATA_FOR_TEST');

    const filePath = await cacheManager.saveAudio(audioHash, dummyAudio, 'wav', {
      audioHash,
      chunkTitle: 'Sc. 1: Test Scene'
    });

    expect(fs.existsSync(filePath)).toBe(true);
    expect(await cacheManager.hasAudio(audioHash)).toBe(true);
    expect(await cacheManager.getAudioPath(audioHash)).toBe(filePath);
  });

  it('saves and retrieves the last document snapshot', async () => {
    expect(await cacheManager.getLastDocument()).toBeNull();

    const sampleDoc = {
      id: 'doc_12345',
      title: 'Midnight Runner',
      scenes: [{ sceneNumber: 1, heading: 'INT. CAFE - NIGHT', elements: [] }],
      chunks: [{ id: 'chunk_1', index: 0, title: 'Scene 1', rawText: 'Hello', elements: [] }],
      characters: ['NARRATOR', 'ALICE'],
      totalChars: 100
    };

    const saved = await cacheManager.saveLastDocument(sampleDoc);
    expect(saved).toBe(true);

    const retrieved = await cacheManager.getLastDocument();
    expect(retrieved).not.toBeNull();
    expect(retrieved.id).toBe('doc_12345');
    expect(retrieved.title).toBe('Midnight Runner');
    expect(retrieved.characters).toEqual(['NARRATOR', 'ALICE']);
    expect(retrieved.chunks.length).toBe(1);
  });
});
