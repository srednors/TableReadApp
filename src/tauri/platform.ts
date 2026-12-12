export interface HttpResponse {
  ok: boolean;
  status: number;
  headers?: { get(name: string): string | null };
  text(): Promise<string>;
  json(): Promise<any>;
}

export interface HttpFetchOptions {
  method?: string;
  headers?: Record<string, string>;
  body?: string;
  timeoutMs?: number;
  signal?: AbortSignal;
}

export interface DialogOptions {
  title?: string;
  defaultPath?: string;
  filters?: { name: string; extensions: string[] }[];
}

export interface ExecCommandResult {
  ok: boolean;
  stdout: string;
  stderr: string;
  timedOut: boolean;
}

export interface OAuthCallbackResult {
  code?: string | null;
  error?: string | null;
  timedOut: boolean;
  canceled: boolean;
}

export interface PlatformHost {
  readonly isSync: boolean;
  init(): Promise<void>;
  homeDir(): string;
  downloadsDir(): string;
  osPlatform(): string;

  exists(filePath: string): Promise<boolean>;
  readText(filePath: string): Promise<string | null>;
  readBytes(filePath: string): Promise<Uint8Array | null>;
  readBase64(filePath: string): Promise<string | null>;
  writeText(filePath: string, content: string): Promise<void>;
  writeBytes(filePath: string, bytes: Uint8Array): Promise<void>;
  atomicWriteBytes(filePath: string, bytes: Uint8Array, overwrite: boolean): Promise<void>;
  copyFile(src: string, dst: string): Promise<void>;
  remove(filePath: string, recursive?: boolean): Promise<void>;
  mkdir(dirPath: string): Promise<void>;
  statSize(filePath: string): Promise<number | null>;
  listFileSizes(dirPath: string): Promise<number[]>;
  realpath(filePath: string): Promise<string>;

  existsSync?(filePath: string): boolean;
  readTextSync?(filePath: string): string | null;
  writeTextSync?(filePath: string, content: string): void;
  mkdirSync?(dirPath: string): void;

  httpFetch(url: string, options?: HttpFetchOptions): Promise<HttpResponse>;
  chooseFile(channel: 'save-dialog' | 'open-dialog', options: DialogOptions): Promise<string | null>;
  openExternal(url: string): Promise<void>;
  showItemInFolder(filePath: string): Promise<void>;
  execCommand(program: string, args: string[], timeoutMs: number): Promise<ExecCommandResult>;

  oauthWaitCallback(port: number, authUrl: string, timeoutMs: number): Promise<OAuthCallbackResult>;
  oauthCancelCallback(): Promise<void>;

  getAudioDuration(filePath: string): Promise<number | null>;
  exportScreenplayWav(sourcePaths: string[], destination: string, signal?: AbortSignal): Promise<void>;
  renderFountainPdf(params: {
    fountainText: string;
    configJson: string;
    preloadJsTemplate?: string;
    layoutConfirmation?: string;
  }): Promise<{ pdfBytes: Uint8Array; stdout: string }>;
}

export function joinPath(...parts: string[]): string {
  const nonEmpty = parts.filter((part) => part.length > 0);
  if (nonEmpty.length === 0) return '.';
  const leadingSlash = nonEmpty[0].startsWith('/');
  const segments: string[] = [];
  for (const part of nonEmpty) {
    for (const seg of part.split('/')) {
      if (!seg || seg === '.') continue;
      if (seg === '..' && segments.length > 0 && segments[segments.length - 1] !== '..') {
        segments.pop();
      } else if (seg !== '..' || !leadingSlash) {
        segments.push(seg);
      }
    }
  }
  const joined = segments.join('/');
  return leadingSlash ? `/${joined}` : joined || '.';
}

export function dirname(filePath: string): string {
  const clean = filePath.length > 1 ? filePath.replace(/\/+$/, '') : filePath;
  const idx = clean.lastIndexOf('/');
  if (idx === -1) return '.';
  if (idx === 0) return '/';
  return clean.slice(0, idx);
}

export function basename(filePath: string): string {
  if (!filePath) return '';
  const clean = filePath.length > 1 ? filePath.replace(/\/+$/, '') : filePath;
  if (clean === '/') return '';
  const idx = clean.lastIndexOf('/');
  return idx === -1 ? clean : clean.slice(idx + 1);
}

export function extname(filePath: string): string {
  const base = basename(filePath);
  const dot = base.lastIndexOf('.');
  if (dot <= 0) return '';
  return base.slice(dot);
}

export function bytesToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x2000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

export function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

const MD5_S = [
  7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22,
  5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20,
  4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23,
  6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21
];
const MD5_K = Array.from({ length: 64 }, (_, i) => Math.floor(Math.abs(Math.sin(i + 1)) * 0x100000000) >>> 0);

export function md5Hex(input: string): string {
  const utf8 = new TextEncoder().encode(input);
  const bitLen = utf8.length * 8;
  const paddedLen = (((utf8.length + 8) >> 6) + 1) << 6;
  const padded = new Uint8Array(paddedLen);
  padded.set(utf8);
  padded[utf8.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(paddedLen - 8, bitLen >>> 0, true);
  view.setUint32(paddedLen - 4, Math.floor(bitLen / 0x100000000) >>> 0, true);

  let a0 = 0x67452301;
  let b0 = 0xefcdab89;
  let c0 = 0x98badcfe;
  let d0 = 0x10325476;

  for (let offset = 0; offset < paddedLen; offset += 64) {
    let a = a0;
    let b = b0;
    let c = c0;
    let d = d0;
    for (let i = 0; i < 64; i++) {
      let f: number;
      let g: number;
      if (i < 16) {
        f = (b & c) | (~b & d);
        g = i;
      } else if (i < 32) {
        f = (d & b) | (~d & c);
        g = (5 * i + 1) & 15;
      } else if (i < 48) {
        f = b ^ c ^ d;
        g = (3 * i + 5) & 15;
      } else {
        f = c ^ (b | ~d);
        g = (7 * i) & 15;
      }
      const word = view.getUint32(offset + g * 4, true);
      const sum = (a + f + MD5_K[i] + word) >>> 0;
      const shift = MD5_S[i];
      const rotated = ((sum << shift) | (sum >>> (32 - shift))) >>> 0;
      a = d;
      d = c;
      c = b;
      b = (b + rotated) >>> 0;
    }
    a0 = (a0 + a) >>> 0;
    b0 = (b0 + b) >>> 0;
    c0 = (c0 + c) >>> 0;
    d0 = (d0 + d) >>> 0;
  }

  return [a0, b0, c0, d0]
    .map((word) => {
      let hex = '';
      for (let i = 0; i < 4; i++) {
        hex += ((word >>> (i * 8)) & 0xff).toString(16).padStart(2, '0');
      }
      return hex;
    })
    .join('');
}

export { platform } from './platform.node';
