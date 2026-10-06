import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { CacheManager } from '../src/main/services/cacheManager';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

describe('CacheManager', () => {
  let cacheManager: CacheManager;
  const testDir = path.join(os.tmpdir(), 'tableread-test-cache');

  beforeEach(() => {
    cacheManager = new CacheManager();
  });

  it('computes MD5 hashes consistently', () => {
    const hash1 = cacheManager.computeHash('Scene 1: INT. MANSION');
    const hash2 = cacheManager.computeHash('Scene 1: INT. MANSION');
    const hash3 = cacheManager.computeHash('Scene 2: EXT. PARK');

    expect(hash1).toBe(hash2);
    expect(hash1).not.toBe(hash3);
    expect(hash1.length).toBe(32);
  });

  it('saves and retrieves dramatist text', () => {
    const textHash = cacheManager.computeHash('dramatist_test_scene');
    const dramatizedContent = 'Joshua opens the ancient ledger. "Look at this," he whispers.';

    cacheManager.saveDramatistText(textHash, dramatizedContent);
    const retrieved = cacheManager.getDramatistText(textHash);

    expect(retrieved).toBe(dramatizedContent);
  });

  it('saves audio buffer and checks cache presence', () => {
    const audioHash = cacheManager.computeHash('audio_test_scene');
    const dummyAudio = Buffer.from('FAKE_AUDIO_DATA_FOR_TEST');

    const filePath = cacheManager.saveAudio(audioHash, dummyAudio, 'wav', {
      audioHash,
      chunkTitle: 'Sc. 1: Test Scene'
    });

    expect(fs.existsSync(filePath)).toBe(true);
    expect(cacheManager.hasAudio(audioHash)).toBe(true);
    expect(cacheManager.getAudioPath(audioHash)).toBe(filePath);
  });
});
