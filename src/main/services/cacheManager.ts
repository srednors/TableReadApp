import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';

export const CACHE_DIR = path.join(os.homedir(), '.tableread', 'cache');
export const AUDIO_CACHE_DIR = path.join(CACHE_DIR, 'audio');
export const TEXT_CACHE_DIR = path.join(CACHE_DIR, 'dramatist');
export const CACHE_INDEX_FILE = path.join(CACHE_DIR, 'index.json');

export interface CacheEntry {
  audioHash: string;
  dramatistHash: string;
  contentHash: string;
  chunkTitle: string;
  audioFile: string;
  createdAt: number;
}

export class CacheManager {
  private index: Record<string, CacheEntry> = {};

  constructor() {
    this.ensureDirs();
    this.loadIndex();
  }

  private ensureDirs() {
    [CACHE_DIR, AUDIO_CACHE_DIR, TEXT_CACHE_DIR].forEach((dir) => {
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
    });
  }

  private loadIndex() {
    try {
      if (fs.existsSync(CACHE_INDEX_FILE)) {
        const raw = fs.readFileSync(CACHE_INDEX_FILE, 'utf-8');
        this.index = JSON.parse(raw);
      }
    } catch (e) {
      console.error('Failed to load cache index, initializing empty:', e);
      this.index = {};
    }
  }

  private saveIndex() {
    try {
      fs.writeFileSync(CACHE_INDEX_FILE, JSON.stringify(this.index, null, 2), 'utf-8');
    } catch (e) {
      console.error('Failed to save cache index:', e);
    }
  }

  public computeHash(input: string): string {
    return crypto.createHash('md5').update(input).digest('hex');
  }

  public hasAudio(audioHash: string): boolean {
    const filePath = path.join(AUDIO_CACHE_DIR, `${audioHash}.wav`);
    const mp3Path = path.join(AUDIO_CACHE_DIR, `${audioHash}.mp3`);
    return (fs.existsSync(filePath) && fs.statSync(filePath).size > 0) ||
           (fs.existsSync(mp3Path) && fs.statSync(mp3Path).size > 0);
  }

  public getAudioPath(audioHash: string): string | null {
    const wavPath = path.join(AUDIO_CACHE_DIR, `${audioHash}.wav`);
    if (fs.existsSync(wavPath) && fs.statSync(wavPath).size > 0) {
      return wavPath;
    }
    const mp3Path = path.join(AUDIO_CACHE_DIR, `${audioHash}.mp3`);
    if (fs.existsSync(mp3Path) && fs.statSync(mp3Path).size > 0) {
      return mp3Path;
    }
    return null;
  }

  public saveAudio(audioHash: string, buffer: Buffer, ext: string = 'wav', metadata?: Partial<CacheEntry>): string {
    const filename = `${audioHash}.${ext}`;
    const filePath = path.join(AUDIO_CACHE_DIR, filename);
    fs.writeFileSync(filePath, buffer);

    this.index[audioHash] = {
      audioHash,
      dramatistHash: metadata?.dramatistHash || '',
      contentHash: metadata?.contentHash || '',
      chunkTitle: metadata?.chunkTitle || '',
      audioFile: filename,
      createdAt: Date.now()
    };
    this.saveIndex();

    return filePath;
  }

  public getDramatistText(dramatistHash: string): string | null {
    const filePath = path.join(TEXT_CACHE_DIR, `${dramatistHash}.txt`);
    if (fs.existsSync(filePath)) {
      return fs.readFileSync(filePath, 'utf-8');
    }
    return null;
  }

  public saveDramatistText(dramatistHash: string, text: string): void {
    const filePath = path.join(TEXT_CACHE_DIR, `${dramatistHash}.txt`);
    fs.writeFileSync(filePath, text, 'utf-8');
  }

  public clearCache(): void {
    try {
      fs.rmSync(CACHE_DIR, { recursive: true, force: true });
      this.ensureDirs();
      this.index = {};
      this.saveIndex();
    } catch (e) {
      console.error('Failed to clear cache:', e);
    }
  }

  public getCacheStats(): { count: number; totalSizeBytes: number } {
    let totalSizeBytes = 0;
    let count = 0;
    try {
      const files = fs.readdirSync(AUDIO_CACHE_DIR);
      files.forEach((file) => {
        const stat = fs.statSync(path.join(AUDIO_CACHE_DIR, file));
        totalSizeBytes += stat.size;
        count++;
      });
    } catch (e) {
      // ignore
    }
    return { count, totalSizeBytes };
  }
}

export const cacheManager = new CacheManager();
