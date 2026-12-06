import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';

export const CACHE_DIR = path.join(os.homedir(), '.tableread', 'cache');
export const AUDIO_CACHE_DIR = path.join(CACHE_DIR, 'audio');
export const TEXT_CACHE_DIR = path.join(CACHE_DIR, 'dramatist');
export const CACHE_INDEX_FILE = path.join(CACHE_DIR, 'index.json');
const AUDIO_EXTENSIONS = ['wav', 'mp3', 'ogg'];

export interface CacheEntry {
  audioHash: string;
  dramatistHash: string;
  contentHash: string;
  chunkTitle: string;
  audioFile: string;
  createdAt: number;
}

export class CacheManager {
  private baseDir: string;
  private audioDir: string;
  private textDir: string;
  private indexFile: string;
  private index: Record<string, CacheEntry> = {};

  constructor(customBaseDir?: string) {
    this.baseDir = customBaseDir || CACHE_DIR;
    this.audioDir = path.join(this.baseDir, 'audio');
    this.textDir = path.join(this.baseDir, 'dramatist');
    this.indexFile = path.join(this.baseDir, 'index.json');
    this.ensureDirs();
    this.loadIndex();
  }

  private ensureDirs() {
    [this.baseDir, this.audioDir, this.textDir].forEach((dir) => {
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
    });
  }

  private loadIndex() {
    try {
      if (fs.existsSync(this.indexFile)) {
        const raw = fs.readFileSync(this.indexFile, 'utf-8');
        this.index = JSON.parse(raw);
      }
    } catch (e) {
      console.error('Failed to load cache index, initializing empty:', e);
      this.index = {};
    }
  }

  private saveIndex() {
    try {
      fs.writeFileSync(this.indexFile, JSON.stringify(this.index, null, 2), 'utf-8');
    } catch (e) {
      console.error('Failed to save cache index:', e);
    }
  }

  public computeHash(input: string): string {
    return crypto.createHash('md5').update(input).digest('hex');
  }

  public hasAudio(audioHash: string): boolean {
    return this.getAudioPath(audioHash) !== null;
  }

  public getAudioPath(audioHash: string): string | null {
    for (const extension of AUDIO_EXTENSIONS) {
      const filePath = path.join(this.audioDir, `${audioHash}.${extension}`);
      const stat = fs.statSync(filePath, { throwIfNoEntry: false });
      if (stat?.isFile() && stat.size > 0) return filePath;
    }
    return null;
  }

  public saveAudio(audioHash: string, buffer: Buffer, ext: string = 'wav', metadata?: Partial<CacheEntry>): string {
    const filename = `${audioHash}.${ext}`;
    const filePath = path.join(this.audioDir, filename);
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
    const filePath = path.join(this.textDir, `${dramatistHash}.txt`);
    if (fs.existsSync(filePath)) {
      return fs.readFileSync(filePath, 'utf-8');
    }
    return null;
  }

  public saveDramatistText(dramatistHash: string, text: string): void {
    const filePath = path.join(this.textDir, `${dramatistHash}.txt`);
    fs.writeFileSync(filePath, text, 'utf-8');
  }

  public invalidateChunk(audioHash?: string, dramatistHash?: string): void {
    if (audioHash) {
      for (const extension of AUDIO_EXTENSIONS) {
        try {
          fs.rmSync(path.join(this.audioDir, `${audioHash}.${extension}`), { force: true });
        } catch {}
      }
      delete this.index[audioHash];
      this.saveIndex();
    }
    if (dramatistHash) {
      const txtPath = path.join(this.textDir, `${dramatistHash}.txt`);
      try {
        if (fs.existsSync(txtPath)) fs.unlinkSync(txtPath);
      } catch {}
    }
  }

  public clearCache(): void {
    try {
      fs.rmSync(this.baseDir, { recursive: true, force: true });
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

  public getLastDocument(): any | null {
    const docPath = path.join(this.baseDir, 'last_document.json');
    try {
      if (fs.existsSync(docPath)) {
        const raw = fs.readFileSync(docPath, 'utf-8');
        return JSON.parse(raw);
      }
    } catch (e) {
      console.warn('Failed to read last_document.json:', e);
    }
    return null;
  }

  public saveLastDocument(doc: any): boolean {
    const docPath = path.join(this.baseDir, 'last_document.json');
    try {
      fs.writeFileSync(docPath, JSON.stringify(doc, null, 2), 'utf-8');
      return true;
    } catch (e) {
      console.error('Failed to save last_document.json:', e);
      return false;
    }
  }
}

export const cacheManager = new CacheManager();
