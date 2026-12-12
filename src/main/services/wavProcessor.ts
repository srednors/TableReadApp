import { platform } from '../../tauri/platform';

export interface WavLoudnessInfo {
  sampleRate: number;
  numChannels: number;
  durationSeconds: number;
  speechRmsDb: number | null;
  tailSpeechRmsDb: number | null;
  headSpeechRmsDb: number | null;
}

interface ParsedWavPcm {
  sampleRate: number;
  numChannels: number;
  bitsPerSample: number;
  dataOffset: number;
  dataSize: number;
}

const SILENCE_FLOOR_LINEAR = 0.0056; // ~ -45 dBFS
const DEFAULT_TARGET_RMS_DB = -19.0;

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function linearToDb(linear: number): number {
  return 20 * Math.log10(Math.max(linear, 1e-9));
}

function dbToLinear(db: number): number {
  return Math.pow(10, db / 20);
}

function readAscii(bytes: Uint8Array, start: number, end: number): string {
  let out = '';
  for (let i = start; i < end; i++) {
    out += String.fromCharCode(bytes[i]);
  }
  return out;
}

/**
 * Parses a RIFF/WAVE 16-bit PCM header and locates the fmt and data subchunks.
 */
export function parseWavHeader(buffer: Uint8Array, fileSize = buffer.length): ParsedWavPcm | null {
  if (!buffer || buffer.length < 44) return null;
  if (readAscii(buffer, 0, 4) !== 'RIFF') return null;
  if (readAscii(buffer, 8, 12) !== 'WAVE') return null;

  const view = new DataView(buffer.buffer, buffer.byteOffset, buffer.byteLength);
  let offset = 12;
  let audioFormat = 0;
  let numChannels = 0;
  let sampleRate = 0;
  let bitsPerSample = 0;
  let dataOffset = -1;
  let dataSize = 0;

  while (offset + 8 <= buffer.length) {
    const chunkId = readAscii(buffer, offset, offset + 4);
    const chunkSize = view.getUint32(offset + 4, true);
    const payloadOffset = offset + 8;

    if (chunkId === 'fmt ' && chunkSize >= 16 && payloadOffset + 16 <= buffer.length) {
      audioFormat = view.getUint16(payloadOffset, true);
      numChannels = view.getUint16(payloadOffset + 2, true);
      sampleRate = view.getUint32(payloadOffset + 4, true);
      bitsPerSample = view.getUint16(payloadOffset + 14, true);
    } else if (chunkId === 'data') {
      dataOffset = payloadOffset;
      dataSize = Math.min(chunkSize, Math.max(0, fileSize - payloadOffset));
      break;
    }

    const paddedSize = chunkSize + (chunkSize % 2);
    offset = payloadOffset + paddedSize;
  }

  if (
    audioFormat !== 1 ||
    bitsPerSample !== 16 ||
    numChannels < 1 ||
    sampleRate <= 0 ||
    dataOffset < 0 ||
    dataSize < 2
  ) {
    return null;
  }

  return {
    sampleRate,
    numChannels,
    bitsPerSample,
    dataOffset,
    dataSize
  };
}

function computeWindowSpeechRmsDb(
  view: DataView,
  bufferLength: number,
  dataOffset: number,
  startSample: number,
  endSample: number
): number | null {
  let sumSq = 0;
  let activeCount = 0;

  const clampedStart = Math.max(0, startSample);
  const clampedEnd = Math.max(clampedStart, endSample);

  for (let i = clampedStart; i < clampedEnd; i++) {
    const byteOffset = dataOffset + i * 2;
    if (byteOffset + 2 > bufferLength) break;
    const sample = view.getInt16(byteOffset, true) / 32768;
    const abs = Math.abs(sample);
    if (abs >= SILENCE_FLOOR_LINEAR) {
      sumSq += sample * sample;
      activeCount++;
    }
  }

  if (activeCount < 64) {
    return null;
  }

  return linearToDb(Math.sqrt(sumSq / activeCount));
}

/**
 * Analyzes active-speech RMS loudness (dBFS) across a 16-bit PCM WAV buffer.
 */
export function analyzeWavBufferLoudness(buffer: Uint8Array): WavLoudnessInfo | null {
  const parsed = parseWavHeader(buffer);
  if (!parsed) return null;

  const view = new DataView(buffer.buffer, buffer.byteOffset, buffer.byteLength);
  const totalSamples = Math.floor(parsed.dataSize / 2);
  const totalFrames = Math.floor(totalSamples / parsed.numChannels);
  const durationSeconds = totalFrames / parsed.sampleRate;

  const windowSamples = Math.min(
    totalSamples,
    Math.floor(parsed.sampleRate * 4.0) * parsed.numChannels
  );

  const speechRmsDb = computeWindowSpeechRmsDb(view, buffer.length, parsed.dataOffset, 0, totalSamples);
  const headSpeechRmsDb = computeWindowSpeechRmsDb(
    view,
    buffer.length,
    parsed.dataOffset,
    0,
    windowSamples
  );
  const tailSpeechRmsDb = computeWindowSpeechRmsDb(
    view,
    buffer.length,
    parsed.dataOffset,
    Math.max(0, totalSamples - windowSamples),
    totalSamples
  );

  return {
    sampleRate: parsed.sampleRate,
    numChannels: parsed.numChannels,
    durationSeconds,
    speechRmsDb,
    tailSpeechRmsDb,
    headSpeechRmsDb
  };
}

/**
 * Reads a WAV file from disk and returns loudness metrics, or null if unreadable/non-PCM.
 */
export async function analyzeWavFileLoudness(filePath: string): Promise<WavLoudnessInfo | null> {
  try {
    if (!filePath) return null;
    const buf = await platform.readBytes(filePath);
    if (!buf) return null;
    return analyzeWavBufferLoudness(buf);
  } catch {
    return null;
  }
}

/**
 * Applies gentle RMS loudness continuity matching, an optional opening envelope ramp
 * when following a quiet ending, soft-knee peak limiting, and 10ms edge fades to
 * eliminate volume jumps and clicks between audio chunks.
 */
export function smoothWavBuffer(
  buffer: Uint8Array,
  options: {
    prevSpeechRmsDb?: number | null;
    prevTailRmsDb?: number | null;
  } = {}
): Uint8Array {
  const parsed = parseWavHeader(buffer);
  if (!parsed) return buffer;

  const info = analyzeWavBufferLoudness(buffer);
  if (!info || info.speechRmsDb === null) return buffer;

  const out = new Uint8Array(buffer);
  const view = new DataView(out.buffer, out.byteOffset, out.byteLength);
  const totalSamples = Math.floor(parsed.dataSize / 2);
  const totalFrames = Math.floor(totalSamples / parsed.numChannels);

  // Target loudness: anchor to previous chunk's speech RMS (clamped) blended with baseline
  let targetDb = DEFAULT_TARGET_RMS_DB;
  if (typeof options.prevSpeechRmsDb === 'number' && Number.isFinite(options.prevSpeechRmsDb)) {
    const clampedPrev = clamp(options.prevSpeechRmsDb, -23.5, -15.5);
    targetDb = 0.7 * clampedPrev + 0.3 * DEFAULT_TARGET_RMS_DB;
  }

  const gainDb = clamp(targetDb - info.speechRmsDb, -6.0, 4.0);
  const baseGain = dbToLinear(gainDb);

  // If the previous chunk ended quietly and this chunk starts much hotter,
  // ramp the opening 1.2s gently from -3.5 dB up to 0 dB relative to baseGain.
  const prevTail = options.prevTailRmsDb;
  const headDb = info.headSpeechRmsDb ?? info.speechRmsDb;
  const needsQuietOpeningRamp =
    typeof prevTail === 'number' &&
    Number.isFinite(prevTail) &&
    prevTail < -24.0 &&
    headDb + gainDb > prevTail + 4.0;

  const rampFrames = needsQuietOpeningRamp ? Math.floor(parsed.sampleRate * 1.2) : 0;
  const startRampGain = dbToLinear(-3.5);

  // 10ms linear fade-in/fade-out to prevent DC-offset clicks at boundaries
  const edgeFadeFrames = Math.min(Math.floor(totalFrames / 4), Math.floor(parsed.sampleRate * 0.01));
  const softLimitThreshold = 0.85; // ~ -1.4 dBFS

  for (let frame = 0; frame < totalFrames; frame++) {
    let frameGain = baseGain;

    if (rampFrames > 0 && frame < rampFrames) {
      const t = frame / rampFrames;
      frameGain *= startRampGain + (1 - startRampGain) * t;
    }

    if (edgeFadeFrames > 0) {
      if (frame < edgeFadeFrames) {
        frameGain *= frame / edgeFadeFrames;
      } else if (frame >= totalFrames - edgeFadeFrames) {
        frameGain *= (totalFrames - 1 - frame) / edgeFadeFrames;
      }
    }

    for (let ch = 0; ch < parsed.numChannels; ch++) {
      const sampleIdx = frame * parsed.numChannels + ch;
      const byteOffset = parsed.dataOffset + sampleIdx * 2;
      let val = (view.getInt16(byteOffset, true) / 32768) * frameGain;

      // Soft-knee peak limiter above -1.4 dBFS so normalization never clips
      const abs = Math.abs(val);
      if (abs > softLimitThreshold) {
        const excess = abs - softLimitThreshold;
        const limited = softLimitThreshold + (1 - softLimitThreshold) * Math.tanh(excess / (1 - softLimitThreshold));
        val = Math.sign(val) * Math.min(0.999, limited);
      }

      const intVal = clamp(Math.round(val * 32767), -32768, 32767);
      view.setInt16(byteOffset, intVal, true);
    }
  }

  return out;
}
