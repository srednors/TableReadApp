import { execFile } from 'node:child_process';
import { createWriteStream } from 'node:fs';
import { mkdtemp, open, rename, rm, stat, writeFile, type FileHandle } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { promisify } from 'node:util';
import { parseWavHeader } from './wavProcessor';

const run = promisify(execFile);
const WAV_HEADER_BYTES = 44;

type PcmFormat = { sampleRate: number; numChannels: number };

async function inspectPcm(file: FileHandle) {
  const { size } = await file.stat();
  const prefix = Buffer.alloc(Math.min(size, 4096));
  const { bytesRead } = await file.read(prefix, 0, prefix.length, 0);
  const info = parseWavHeader(prefix.subarray(0, bytesRead), size);
  if (!info || info.dataSize % (info.numChannels * 2) !== 0 ||
      info.dataSize !== prefix.readUInt32LE(info.dataOffset - 4)) {
    return null;
  }
  return info;
}

async function convertToPcm(source: string, destination: string, signal: AbortSignal, format?: PcmFormat) {
  const options = { timeout: 30_000, killSignal: 'SIGKILL' as const, signal, maxBuffer: 256 * 1024 };
  if (process.platform === 'darwin') {
    const channels = format ? ['-c', String(format.numChannels)] : [];
    const encoding = format ? `LEI16@${format.sampleRate}` : 'LEI16';
    try {
      await run('/usr/bin/afconvert', [
        '-f', 'WAVE', '-d', encoding, '--no-filler', '--src-complexity', 'minp', ...channels, source, destination
      ], options);
      return;
    } catch {
      signal.throwIfAborted();
      await rm(destination, { force: true });
    }
  }
  const formatArgs = format ? ['-ar', String(format.sampleRate), '-ac', String(format.numChannels)] : [];
  const candidates = ['/opt/homebrew/bin/ffmpeg', '/usr/local/bin/ffmpeg', 'ffmpeg'];
  for (const executable of candidates) {
    try {
      await run(executable, ['-nostdin', '-v', 'error', '-y', '-i', source, '-vn', '-c:a', 'pcm_s16le',
        ...formatArgs, destination], options);
      return;
    } catch (error) {
      signal.throwIfAborted();
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') break;
    }
  }
  throw new Error('A saved audio part could not be decoded. Regenerate that part and try again.');
}

async function readDuration(filePath: string): Promise<number | null> {
  const file = await open(filePath, 'r');
  try {
    const info = await inspectPcm(file);
    if (info) return info.dataSize / (info.sampleRate * info.numChannels * 2);
  } finally {
    await file.close();
  }

  const directory = await mkdtemp(path.join(tmpdir(), 'tableread-audio-probe-'));
  try {
    const converted = path.join(directory, 'decoded.wav');
    await convertToPcm(filePath, converted, AbortSignal.timeout(35_000));
    const decoded = await open(converted, 'r');
    try {
      const info = await inspectPcm(decoded);
      return info ? info.dataSize / (info.sampleRate * info.numChannels * 2) : null;
    } finally {
      await decoded.close();
    }
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

const durations = new Map<string, { signature: string; duration: Promise<number | null> }>();

export async function getAudioDuration(filePath: string): Promise<number | null> {
  try {
    const { size, mtimeMs, ctimeMs, ino } = await stat(filePath);
    const signature = `${size}:${mtimeMs}:${ctimeMs}:${ino}`;
    const cached = durations.get(filePath);
    if (cached?.signature === signature) return cached.duration;

    const duration = readDuration(filePath).catch(() => null);
    durations.set(filePath, { signature, duration });
    const result = await duration;
    if (result === null && durations.get(filePath)?.duration === duration) durations.delete(filePath);
    return result;
  } catch {
    durations.delete(filePath);
    return null;
  }
}

export function createPcmWavHeader(format: PcmFormat, dataSize: number): Buffer {
  const header = Buffer.alloc(WAV_HEADER_BYTES);
  const blockAlign = format.numChannels * 2;
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + dataSize, 4);
  header.write('WAVEfmt ', 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(format.numChannels, 22);
  header.writeUInt32LE(format.sampleRate, 24);
  header.writeUInt32LE(format.sampleRate * blockAlign, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(dataSize, 40);
  return header;
}

/** Streams the PCM payloads in screenplay order and publishes only a complete WAV. */
export async function exportScreenplayWav(sourcePaths: string[], destination: string, stop?: AbortSignal): Promise<void> {
  if (!sourcePaths.length) throw new Error('There are no audio parts to export.');
  const directory = await mkdtemp(path.join(path.dirname(destination), '.tableread-audio-'));
  const output = path.join(directory, 'screenplay.wav');
  const converted = path.join(directory, 'converted.wav');
  const deadline = AbortSignal.timeout(10 * 60_000);
  const signal = stop ? AbortSignal.any([stop, deadline]) : deadline;
  let format: PcmFormat | undefined;
  let totalBytes = 0;

  try {
    await writeFile(output, Buffer.alloc(WAV_HEADER_BYTES));
    for (const [index, source] of sourcePaths.entries()) {
      signal.throwIfAborted();
      let file: FileHandle | undefined;
      try {
        file = await open(source, 'r');
        let info = await inspectPcm(file);
        if (!info || (format && (info.sampleRate !== format.sampleRate || info.numChannels !== format.numChannels))) {
          const original = info;
          await file.close();
          file = undefined;
          await convertToPcm(source, converted, signal, format);
          file = await open(converted, 'r');
          info = await inspectPcm(file);
          if (original && info) {
            const sourceSeconds = original.dataSize / (original.sampleRate * original.numChannels * 2);
            const convertedSeconds = info.dataSize / (info.sampleRate * info.numChannels * 2);
            if (Math.abs(sourceSeconds - convertedSeconds) > 0.05) {
              throw new Error('Audio conversion changed the part’s duration.');
            }
          }
        }
        if (!info || (format && (info.sampleRate !== format.sampleRate || info.numChannels !== format.numChannels))) {
          throw new Error('Unsupported audio format.');
        }
        format ??= info;
        if (totalBytes + info.dataSize > 0xffffffff - 36) {
          throw new Error('The screenplay audio exceeds the WAV format’s 4 GB limit.');
        }
        const writer = createWriteStream(output, { flags: 'r+', start: WAV_HEADER_BYTES + totalBytes });
        await pipeline(
          file.createReadStream({ start: info.dataOffset, end: info.dataOffset + info.dataSize - 1, autoClose: false }),
          writer,
          { signal }
        );
        if (writer.bytesWritten !== info.dataSize) throw new Error('The saved audio changed during export.');
        totalBytes += info.dataSize;
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
          throw new Error(`Audio part ${index + 1} is missing. Process it and try again.`);
        }
        throw new Error(`Could not export audio part ${index + 1}. ${(error as Error).message}`);
      } finally {
        await file?.close();
        await rm(converted, { force: true });
      }
    }

    const file = await open(output, 'r+');
    try {
      if ((await file.stat()).size !== WAV_HEADER_BYTES + totalBytes) {
        throw new Error('A saved audio part changed during export.');
      }
      await file.write(createPcmWavHeader(format!, totalBytes), 0, WAV_HEADER_BYTES, 0);
    } finally {
      await file.close();
    }
    signal.throwIfAborted();
    await rename(output, destination);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}
