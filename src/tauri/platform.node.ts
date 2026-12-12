import { execFile } from 'node:child_process';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { promisify } from 'node:util';
import type {
  DialogOptions,
  ExecCommandResult,
  HttpFetchOptions,
  HttpResponse,
  OAuthCallbackResult,
  PlatformHost
} from './platform';

const execFileAsync = promisify(execFile);
const WAV_HEADER_BYTES = 44;

type PcmFormat = { sampleRate: number; numChannels: number };

function parseWavHeaderNode(buffer: Buffer, fileSize = buffer.length) {
  if (!buffer || buffer.length < 44) return null;
  if (buffer.toString('ascii', 0, 4) !== 'RIFF') return null;
  if (buffer.toString('ascii', 8, 12) !== 'WAVE') return null;

  let offset = 12;
  let audioFormat = 0;
  let numChannels = 0;
  let sampleRate = 0;
  let bitsPerSample = 0;
  let dataOffset = -1;
  let dataSize = 0;

  while (offset + 8 <= buffer.length) {
    const chunkId = buffer.toString('ascii', offset, offset + 4);
    const chunkSize = buffer.readUInt32LE(offset + 4);
    const payloadOffset = offset + 8;

    if (chunkId === 'fmt ' && chunkSize >= 16 && payloadOffset + 16 <= buffer.length) {
      audioFormat = buffer.readUInt16LE(payloadOffset);
      numChannels = buffer.readUInt16LE(payloadOffset + 2);
      sampleRate = buffer.readUInt32LE(payloadOffset + 4);
      bitsPerSample = buffer.readUInt16LE(payloadOffset + 14);
    } else if (chunkId === 'data') {
      dataOffset = payloadOffset;
      dataSize = Math.min(chunkSize, Math.max(0, fileSize - payloadOffset));
      break;
    }
    offset = payloadOffset + chunkSize + (chunkSize % 2);
  }

  if (audioFormat !== 1 || bitsPerSample !== 16 || numChannels < 1 || sampleRate <= 0 || dataOffset < 0 || dataSize < 2) {
    return null;
  }
  return { sampleRate, numChannels, bitsPerSample, dataOffset, dataSize };
}

async function inspectPcmNode(file: fsp.FileHandle) {
  const { size } = await file.stat();
  const prefix = Buffer.alloc(Math.min(size, 4096));
  const { bytesRead } = await file.read(prefix, 0, prefix.length, 0);
  const info = parseWavHeaderNode(prefix.subarray(0, bytesRead), size);
  if (!info || info.dataSize % (info.numChannels * 2) !== 0 ||
      info.dataSize !== prefix.readUInt32LE(info.dataOffset - 4)) {
    return null;
  }
  return info;
}

async function convertToPcmNode(source: string, destination: string, signal: AbortSignal, format?: PcmFormat) {
  const options = { timeout: 30_000, killSignal: 'SIGKILL' as const, signal, maxBuffer: 256 * 1024 };
  if (process.platform === 'darwin') {
    const channels = format ? ['-c', String(format.numChannels)] : [];
    const encoding = format ? `LEI16@${format.sampleRate}` : 'LEI16';
    try {
      await execFileAsync('/usr/bin/afconvert', [
        '-f', 'WAVE', '-d', encoding, '--no-filler', '--src-complexity', 'minp', ...channels, source, destination
      ], options);
      return;
    } catch {
      signal.throwIfAborted();
      await fsp.rm(destination, { force: true });
    }
  }
  const formatArgs = format ? ['-ar', String(format.sampleRate), '-ac', String(format.numChannels)] : [];
  for (const executable of ['/opt/homebrew/bin/ffmpeg', '/usr/local/bin/ffmpeg', 'ffmpeg']) {
    try {
      await execFileAsync(executable, [
        '-nostdin', '-v', 'error', '-y', '-i', source, '-vn', '-c:a', 'pcm_s16le', ...formatArgs, destination
      ], options);
      return;
    } catch (error) {
      signal.throwIfAborted();
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') break;
    }
  }
  throw new Error('A saved audio part could not be decoded. Regenerate that part and try again.');
}

function createWavHeaderBuffer(format: PcmFormat, dataSize: number): Buffer {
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

function resolveAfterwritingBinary(): { execPath: string; argsPrefix: string[]; env: NodeJS.ProcessEnv; entry: string | null } {
  const candidates = [
    '/usr/local/lib/node_modules/afterwriting/awc.js',
    '/opt/homebrew/lib/node_modules/afterwriting/awc.js',
    '/usr/local/bin/afterwriting',
    '/opt/homebrew/bin/afterwriting',
    path.join(os.homedir(), '.local', 'lib', 'node_modules', 'afterwriting', 'awc.js'),
    path.join(os.homedir(), '.local', 'bin', 'afterwriting')
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      let resolved = candidate;
      try {
        resolved = fs.realpathSync(candidate);
      } catch {}
      if (resolved.endsWith('.js')) {
        return {
          execPath: process.execPath,
          argsPrefix: [resolved],
          env: { ...process.env },
          entry: resolved
        };
      }
      return {
        execPath: resolved,
        argsPrefix: [],
        env: { ...process.env },
        entry: null
      };
    }
  }
  throw new Error(
    'Could not find afterwriting CLI. Install it for your user account with `npm install --global --prefix ~/.local afterwriting`.'
  );
}

let activeOAuthServer: http.Server | null = null;
const durations = new Map<string, { signature: string; duration: Promise<number | null> }>();

async function readAudioDurationNode(filePath: string): Promise<number | null> {
  const file = await fsp.open(filePath, 'r');
  try {
    const info = await inspectPcmNode(file);
    if (info) return info.dataSize / (info.sampleRate * info.numChannels * 2);
  } finally {
    await file.close();
  }

  const directory = await fsp.mkdtemp(path.join(os.tmpdir(), 'tableread-audio-probe-'));
  try {
    const converted = path.join(directory, 'decoded.wav');
    await convertToPcmNode(filePath, converted, AbortSignal.timeout(35_000));
    const decoded = await fsp.open(converted, 'r');
    try {
      const info = await inspectPcmNode(decoded);
      return info ? info.dataSize / (info.sampleRate * info.numChannels * 2) : null;
    } finally {
      await decoded.close();
    }
  } finally {
    await fsp.rm(directory, { recursive: true, force: true });
  }
}

export const platform: PlatformHost = {
  isSync: true,
  async init() {},
  homeDir() {
    return os.homedir();
  },
  downloadsDir() {
    return path.join(os.homedir(), 'Downloads');
  },
  osPlatform() {
    return process.platform;
  },

  async exists(filePath) {
    return fs.existsSync(filePath);
  },
  async readText(filePath) {
    try {
      return await fsp.readFile(filePath, 'utf-8');
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw err;
    }
  },
  async readBytes(filePath) {
    try {
      return await fsp.readFile(filePath);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw err;
    }
  },
  async readBase64(filePath) {
    try {
      return (await fsp.readFile(filePath)).toString('base64');
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw err;
    }
  },
  async writeText(filePath, content) {
    await fsp.mkdir(path.dirname(filePath), { recursive: true });
    await fsp.writeFile(filePath, content, 'utf-8');
  },
  async writeBytes(filePath, bytes) {
    await fsp.mkdir(path.dirname(filePath), { recursive: true });
    await fsp.writeFile(filePath, bytes);
  },
  async atomicWriteBytes(filePath, bytes, overwrite) {
    const directory = await fsp.mkdtemp(path.join(path.dirname(filePath), '.tableread-tmp-'));
    const tempFile = path.join(directory, 'payload');
    try {
      await fsp.writeFile(tempFile, bytes);
      if (overwrite) {
        await fsp.rename(tempFile, filePath);
      } else {
        await fsp.link(tempFile, filePath);
      }
    } finally {
      await fsp.rm(directory, { recursive: true, force: true });
    }
  },
  async copyFile(src, dst) {
    await fsp.mkdir(path.dirname(dst), { recursive: true });
    await fsp.copyFile(src, dst);
  },
  async remove(filePath, recursive = false) {
    await fsp.rm(filePath, { recursive, force: true });
  },
  async mkdir(dirPath) {
    await fsp.mkdir(dirPath, { recursive: true });
  },
  async statSize(filePath) {
    try {
      const stat = await fsp.stat(filePath);
      return stat.isFile() ? stat.size : null;
    } catch {
      return null;
    }
  },
  async listFileSizes(dirPath) {
    try {
      const entries = await fsp.readdir(dirPath);
      const sizes: number[] = [];
      for (const entry of entries) {
        try {
          const stat = await fsp.stat(path.join(dirPath, entry));
          sizes.push(stat.size);
        } catch {}
      }
      return sizes;
    } catch {
      return [];
    }
  },
  async realpath(filePath) {
    return fsp.realpath(filePath);
  },

  existsSync(filePath) {
    return fs.existsSync(filePath);
  },
  readTextSync(filePath) {
    try {
      return fs.readFileSync(filePath, 'utf-8');
    } catch {
      return null;
    }
  },
  writeTextSync(filePath, content) {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, content, 'utf-8');
  },
  mkdirSync(dirPath) {
    fs.mkdirSync(dirPath, { recursive: true });
  },

  async httpFetch(url: string, options: HttpFetchOptions = {}): Promise<HttpResponse> {
    const signals: AbortSignal[] = [];
    if (options.signal) signals.push(options.signal);
    if (options.timeoutMs && options.timeoutMs > 0) {
      signals.push(AbortSignal.timeout(options.timeoutMs));
    }
    const signal = signals.length > 1
      ? AbortSignal.any(signals)
      : signals[0];
    return globalThis.fetch(url, {
      method: options.method ?? 'GET',
      headers: options.headers,
      body: options.body,
      ...(signal ? { signal } : {})
    });
  },

  async chooseFile(_channel: 'save-dialog' | 'open-dialog', _options: DialogOptions): Promise<string | null> {
    return null;
  },

  async openExternal(url: string) {
    if (!['https:', 'http:'].includes(new URL(url).protocol)) throw new Error('Unsupported URL.');
    await execFileAsync('/usr/bin/open', ['--', url], { timeout: 10_000 });
  },
  async showItemInFolder(filePath: string) {
    await execFileAsync('/usr/bin/open', ['-R', filePath], { timeout: 10_000 }).catch(() => {});
  },

  async execCommand(program: string, args: string[], timeoutMs: number): Promise<ExecCommandResult> {
    return new Promise((resolve, reject) => {
      execFile(program, args, { timeout: timeoutMs, killSignal: 'SIGKILL', maxBuffer: 512 * 1024 }, (err, stdout, stderr) => {
        if (err) {
          resolve({
            ok: false,
            stdout: stdout || '',
            stderr: stderr || err.message || '',
            timedOut: Boolean((err as any).killed && err.signal === 'SIGKILL')
          });
          return;
        }
        resolve({ ok: true, stdout: stdout || '', stderr: stderr || '', timedOut: false });
      });
    });
  },

  async oauthWaitCallback(port: number, authUrl: string, timeoutMs: number): Promise<OAuthCallbackResult> {
    await this.oauthCancelCallback();
    return new Promise((resolve, reject) => {
      let resolved = false;
      const server = http.createServer((req, res) => {
        const reqUrl = req.url || '';
        if (!reqUrl.startsWith('/oauth2callback') && !reqUrl.startsWith('/?code=')) {
          res.writeHead(404);
          res.end();
          return;
        }
        const parsed = new URL(reqUrl, `http://localhost:${port}`);
        const code = parsed.searchParams.get('code');
        const errorParam = parsed.searchParams.get('error');
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(errorParam ? `<p>${errorParam}</p>` : '<p>Authentication complete</p>');
        cleanup();
        if (!resolved) {
          resolved = true;
          resolve(errorParam
            ? { error: `Google authorization denied: ${errorParam}`, timedOut: false, canceled: false }
            : { code, timedOut: false, canceled: false });
        }
      });
      activeOAuthServer = server;
      const timer = setTimeout(() => {
        cleanup();
        if (!resolved) {
          resolved = true;
          resolve({ error: 'Authentication timed out. Please try again.', timedOut: true, canceled: false });
        }
      }, timeoutMs);
      const cleanup = () => {
        clearTimeout(timer);
        try { server.close(); } catch {}
        if (activeOAuthServer === server) activeOAuthServer = null;
      };
      server.on('error', (err) => {
        cleanup();
        if (!resolved) {
          resolved = true;
          reject(new Error(`Auth server error: ${err.message}`));
        }
      });
      server.listen(port, () => {
        void this.openExternal(authUrl).catch(() => {});
      });
    });
  },

  async oauthCancelCallback() {
    if (activeOAuthServer) {
      try { activeOAuthServer.close(); } catch {}
      activeOAuthServer = null;
    }
  },

  async getAudioDuration(filePath: string): Promise<number | null> {
    try {
      const { size, mtimeMs, ctimeMs, ino } = await fsp.stat(filePath);
      const signature = `${size}:${mtimeMs}:${ctimeMs}:${ino}`;
      const cached = durations.get(filePath);
      if (cached?.signature === signature) return cached.duration;

      const duration = readAudioDurationNode(filePath).catch(() => null);
      durations.set(filePath, { signature, duration });
      const result = await duration;
      if (result === null && durations.get(filePath)?.duration === duration) durations.delete(filePath);
      return result;
    } catch {
      durations.delete(filePath);
      return null;
    }
  },

  async exportScreenplayWav(sourcePaths: string[], destination: string, stop?: AbortSignal): Promise<void> {
    if (!sourcePaths.length) throw new Error('There are no audio parts to export.');
    const directory = await fsp.mkdtemp(path.join(path.dirname(destination), '.tableread-audio-'));
    const output = path.join(directory, 'screenplay.wav');
    const converted = path.join(directory, 'converted.wav');
    const deadline = AbortSignal.timeout(10 * 60_000);
    const signal = stop ? AbortSignal.any([stop, deadline]) : deadline;
    let format: PcmFormat | undefined;
    let totalBytes = 0;

    try {
      await fsp.writeFile(output, Buffer.alloc(WAV_HEADER_BYTES));
      for (const [index, source] of sourcePaths.entries()) {
        signal.throwIfAborted();
        let file: fsp.FileHandle | undefined;
        try {
          file = await fsp.open(source, 'r');
          let info = await inspectPcmNode(file);
          if (!info || (format && (info.sampleRate !== format.sampleRate || info.numChannels !== format.numChannels))) {
            const original = info;
            await file.close();
            file = undefined;
            await convertToPcmNode(source, converted, signal, format);
            file = await fsp.open(converted, 'r');
            info = await inspectPcmNode(file);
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
          const writer = fs.createWriteStream(output, { flags: 'r+', start: WAV_HEADER_BYTES + totalBytes });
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
          await fsp.rm(converted, { force: true });
        }
      }

      const file = await fsp.open(output, 'r+');
      try {
        if ((await file.stat()).size !== WAV_HEADER_BYTES + totalBytes) {
          throw new Error('A saved audio part changed during export.');
        }
        await file.write(createWavHeaderBuffer(format!, totalBytes), 0, WAV_HEADER_BYTES, 0);
      } finally {
        await file.close();
      }
      signal.throwIfAborted();
      await fsp.rename(output, destination);
    } finally {
      await fsp.rm(directory, { recursive: true, force: true });
    }
  },

  async renderFountainPdf({ fountainText, configJson, preloadJsTemplate, layoutConfirmation }) {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tableread-fountain-'));
    const sourcePath = path.join(tempDir, 'screenplay.txt');
    const configPath = path.join(tempDir, 'afterwriting_config.json');
    const renderedPath = path.join(tempDir, 'screenplay.pdf');

    try {
      fs.writeFileSync(sourcePath, fountainText, 'utf-8');
      fs.writeFileSync(configPath, configJson, 'utf-8');

      const { execPath, argsPrefix, env, entry } = resolveAfterwritingBinary();
      if (preloadJsTemplate) {
        const preloadPath = path.join(tempDir, 'align-title-emails.cjs');
        fs.writeFileSync(preloadPath, preloadJsTemplate.replace('__CLI_ENTRY__', JSON.stringify(entry)), 'utf-8');
        if (entry) {
          argsPrefix.unshift('--require', preloadPath);
        } else {
          env.NODE_OPTIONS = [env.NODE_OPTIONS, `--require=${JSON.stringify(preloadPath)}`].filter(Boolean).join(' ');
        }
      }

      const args = [
        ...argsPrefix,
        '--overwrite',
        '--source', sourcePath,
        '--pdf', renderedPath,
        '--config', configPath
      ];
      const stdout = await new Promise<string>((resolve, reject) => {
        execFile(execPath, args, { env, timeout: 30000 }, (err, out, stderr) => {
          if (err) {
            const details = (stderr || out || err.message || '').trim();
            reject(new Error(`afterwriting PDF generation failed: ${details}`));
            return;
          }
          resolve(out || '');
        });
      });

      if (!fs.existsSync(renderedPath) || fs.statSync(renderedPath).size === 0) {
        throw new Error('afterwriting completed without producing a non-empty PDF file.');
      }
      if (layoutConfirmation && !stdout.includes(layoutConfirmation)) {
        throw new Error('afterwriting did not render every title-page email contact.');
      }
      return {
        pdfBytes: new Uint8Array(fs.readFileSync(renderedPath)),
        stdout
      };
    } finally {
      try { fs.rmSync(tempDir, { recursive: true, force: true }); } catch {}
    }
  }
};
