import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createPcmWavHeader, exportScreenplayWav, getAudioDuration } from '../src/main/services/screenplayAudio';
import { parseWavHeader } from '../src/main/services/wavProcessor';
import { formatScreenplayRuntime, summarizeScreenplayRuntime } from '../src/renderer/services/screenplayRuntime';

describe('screenplay runtime', () => {
  const chunks = [100, 600, 300].map(length => ({ rawText: 'x'.repeat(length) }));

  it('uses the combined reading pace of finished parts, weighted by their text length', () => {
    expect(summarizeScreenplayRuntime(chunks, [10, null, 20])).toEqual({
      completed: 2,
      complete: false,
      seconds: 75
    });
  });

  it('takes the exact sum when audio is available for all parts', () => {
    expect(summarizeScreenplayRuntime(chunks, [10, 46.2, 20])).toEqual({
      completed: 3,
      complete: true,
      seconds: 76.2
    });
    expect(formatScreenplayRuntime(76.2)).toBe('1:16');
    expect(formatScreenplayRuntime(3662)).toBe('1:01:02');
  });

  it('waits for usable audio before showing an estimate', () => {
    expect(summarizeScreenplayRuntime(chunks, [null, 0, NaN])).toEqual({
      completed: 0,
      complete: false,
      seconds: null
    });
    expect(summarizeScreenplayRuntime([], []).complete).toBe(false);
  });
});

describe('screenplay WAV export', () => {
  let directory: string;

  beforeEach(async () => {
    directory = await mkdtemp(path.join(tmpdir(), 'tableread-wav-test-'));
  });

  afterEach(async () => {
    await rm(directory, { recursive: true, force: true });
  });

  async function savePart(name: string, data: Buffer, sampleRate = 24_000) {
    const filename = path.join(directory, name);
    await writeFile(filename, Buffer.concat([createPcmWavHeader({ sampleRate, numChannels: 1 }, data.length), data]));
    return filename;
  }

  it('measures existing large PCM files and updates the duration when a saved part is replaced', async () => {
    const file = await savePart('part.wav', Buffer.alloc(48_000));
    expect(await getAudioDuration(file)).toBe(1);
    await savePart('part.wav', Buffer.alloc(96_000));
    expect(await getAudioDuration(file)).toBe(2);
    await rm(file);
    expect(await getAudioDuration(file)).toBeNull();
  });

  it('joins a single WAV with the original samples in screenplay order, including repeated parts', async () => {
    const a = Buffer.alloc(48_000, 1);
    const b = Buffer.alloc(24_000, 2);
    const first = await savePart('first.wav', a);
    const second = await savePart('second.wav', b);
    const output = path.join(directory, 'screenplay.wav');

    await exportScreenplayWav([second, first, second], output);
    const wav = await readFile(output);
    expect(parseWavHeader(wav)).toMatchObject({ sampleRate: 24_000, numChannels: 1, dataOffset: 44, dataSize: 96_000 });
    expect(Buffer.compare(wav.subarray(44), Buffer.concat([b, a, b]))).toBe(0);
    expect(await getAudioDuration(output)).toBe(2);
    expect((await readdir(directory)).sort()).toEqual(['first.wav', 'screenplay.wav', 'second.wav']);
  });

  it('preserves an existing export and removes staging files if a part goes missing', async () => {
    const first = await savePart('first.wav', Buffer.alloc(48_000, 1));
    const output = path.join(directory, 'screenplay.wav');
    await writeFile(output, 'Earlier export');

    await expect(exportScreenplayWav([first, path.join(directory, 'missing.wav')], output))
      .rejects.toThrow('Audio part 2 is missing');
    expect(await readFile(output, 'utf-8')).toBe('Earlier export');
    expect((await readdir(directory)).sort()).toEqual(['first.wav', 'screenplay.wav']);
  });

  it.skipIf(process.platform !== 'darwin')('exports parts at different sample rates into a common WAV format', async () => {
    const first = await savePart('first.wav', Buffer.alloc(48_000));
    const second = await savePart('second.wav', Buffer.alloc(32_000), 16_000);
    const output = path.join(directory, 'screenplay.wav');

    await exportScreenplayWav([first, second], output);
    expect(await getAudioDuration(output)).toBeCloseTo(2, 2);
    expect(parseWavHeader(await readFile(output))).toMatchObject({ sampleRate: 24_000, numChannels: 1 });
  });
});
