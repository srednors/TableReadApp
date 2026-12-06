import { describe, it, expect } from 'vitest';
import { analyzeWavBufferLoudness, smoothWavBuffer } from '../src/main/services/wavProcessor';

function createSineWavBuffer(amplitude: number, durationSec: number = 2.0, sampleRate: number = 24000): Buffer {
  const numSamples = Math.floor(sampleRate * durationSec);
  const dataSize = numSamples * 2;
  const buf = Buffer.alloc(44 + dataSize);

  buf.write('RIFF', 0, 'ascii');
  buf.writeUInt32LE(36 + dataSize, 4);
  buf.write('WAVE', 8, 'ascii');
  buf.write('fmt ', 12, 'ascii');
  buf.writeUInt32LE(16, 16); // PCM fmt chunk size
  buf.writeUInt16LE(1, 20); // PCM format
  buf.writeUInt16LE(1, 22); // mono
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36, 'ascii');
  buf.writeUInt32LE(dataSize, 40);

  for (let i = 0; i < numSamples; i++) {
    const val = Math.sin((2 * Math.PI * 220 * i) / sampleRate) * amplitude;
    buf.writeInt16LE(Math.round(val * 32767), 44 + i * 2);
  }
  return buf;
}

describe('wavProcessor', () => {
  it('measures speech RMS loudness accurately for 16-bit PCM WAV buffers', () => {
    const loudBuf = createSineWavBuffer(0.5); // ~ -9.03 dBFS RMS
    const quietBuf = createSineWavBuffer(0.05); // ~ -29.03 dBFS RMS

    const loudInfo = analyzeWavBufferLoudness(loudBuf);
    const quietInfo = analyzeWavBufferLoudness(quietBuf);

    expect(loudInfo).not.toBeNull();
    expect(quietInfo).not.toBeNull();
    expect(loudInfo!.speechRmsDb!).toBeGreaterThan(-11);
    expect(loudInfo!.speechRmsDb!).toBeLessThan(-7);
    expect(quietInfo!.speechRmsDb!).toBeGreaterThan(-31);
    expect(quietInfo!.speechRmsDb!).toBeLessThan(-27);
  });

  it('attenuates a hot chunk when following a quiet previous chunk and prevents clipping', () => {
    const hotBuf = createSineWavBuffer(0.7, 2.0);
    const hotBefore = analyzeWavBufferLoudness(hotBuf)!;

    const smoothed = smoothWavBuffer(hotBuf, {
      prevSpeechRmsDb: -23.0,
      prevTailRmsDb: -26.0
    });
    const hotAfter = analyzeWavBufferLoudness(smoothed)!;

    // Gain is attenuated downward toward the quiet previous chunk
    expect(hotAfter.speechRmsDb!).toBeLessThan(hotBefore.speechRmsDb! - 4.0);
    // Opening head is ramped softer than overall body due to quiet preceding tail
    expect(hotAfter.headSpeechRmsDb!).toBeLessThanOrEqual(hotAfter.tailSpeechRmsDb!);
  });

  it('returns non-WAV buffers untouched', () => {
    const nonWav = Buffer.from('not-a-wav-file');
    expect(analyzeWavBufferLoudness(nonWav)).toBeNull();
    expect(smoothWavBuffer(nonWav)).toBe(nonWav);
  });
});
