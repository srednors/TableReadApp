import { joinPath, md5Hex, platform } from '../../tauri/platform';

export function getCacheDir(): string {
  return joinPath(platform.homeDir(), '.tableread', 'cache');
}

export function getAudioCacheDir(): string {
  return joinPath(getCacheDir(), 'audio');
}

export function getTextCacheDir(): string {
  return joinPath(getCacheDir(), 'dramatist');
}

export function getCacheIndexFile(): string {
  return joinPath(getCacheDir(), 'index.json');
}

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
  private readonly customBaseDir?: string;
  private index: Record<string, CacheEntry> = {};
  private initialized = false;
  private initPromise: Promise<void> | null = null;

  constructor(customBaseDir?: string) {
    this.customBaseDir = customBaseDir;
  }

  private get baseDir(): string {
    return this.customBaseDir || getCacheDir();
  }

  private get audioDir(): string {
    return joinPath(this.baseDir, 'audio');
  }

  private get textDir(): string {
    return joinPath(this.baseDir, 'dramatist');
  }

  private get indexFile(): string {
    return joinPath(this.baseDir, 'index.json');
  }

  public async init(): Promise<void> {
    if (this.initialized) return;
    if (!this.initPromise) {
      this.initPromise = (async () => {
        await this.ensureDirs();
        await this.loadIndex();
        this.initialized = true;
      })().finally(() => {
        this.initPromise = null;
      });
    }
    await this.initPromise;
  }

  private async ensureDirs() {
    await Promise.all([
      platform.mkdir(this.baseDir),
      platform.mkdir(this.audioDir),
      platform.mkdir(this.textDir)
    ]);
  }

  private async loadIndex() {
    try {
      const raw = await platform.readText(this.indexFile);
      if (raw !== null) {
        this.index = JSON.parse(raw);
      }
    } catch (e) {
      console.error('Failed to load cache index, initializing empty:', e);
      this.index = {};
    }
  }

  private async saveIndex() {
    try {
      await platform.writeText(this.indexFile, JSON.stringify(this.index, null, 2));
    } catch (e) {
      console.error('Failed to save cache index:', e);
    }
  }

  public computeHash(input: string): string {
    return md5Hex(input);
  }

  public async hasAudio(audioHash: string): Promise<boolean> {
    return (await this.getAudioPath(audioHash)) !== null;
  }

  public async getAudioPath(audioHash: string): Promise<string | null> {
    await this.init();
    for (const extension of AUDIO_EXTENSIONS) {
      const filePath = joinPath(this.audioDir, `${audioHash}.${extension}`);
      const size = await platform.statSize(filePath);
      if (size !== null && size > 0) return filePath;
    }
    return null;
  }

  public async saveAudio(
    audioHash: string,
    buffer: Uint8Array,
    ext: string = 'wav',
    metadata?: Partial<CacheEntry>
  ): Promise<string> {
    await this.init();
    const filename = `${audioHash}.${ext}`;
    const filePath = joinPath(this.audioDir, filename);
    await platform.writeBytes(filePath, buffer);

    this.index[audioHash] = {
      audioHash,
      dramatistHash: metadata?.dramatistHash || '',
      contentHash: metadata?.contentHash || '',
      chunkTitle: metadata?.chunkTitle || '',
      audioFile: filename,
      createdAt: Date.now()
    };
    await this.saveIndex();

    return filePath;
  }

  public async getDramatistText(dramatistHash: string): Promise<string | null> {
    await this.init();
    const filePath = joinPath(this.textDir, `${dramatistHash}.txt`);
    return platform.readText(filePath);
  }

  public async saveDramatistText(dramatistHash: string, text: string): Promise<void> {
    await this.init();
    const filePath = joinPath(this.textDir, `${dramatistHash}.txt`);
    await platform.writeText(filePath, text);
  }

  public async invalidateChunk(audioHash?: string, dramatistHash?: string): Promise<void> {
    await this.init();
    if (audioHash) {
      for (const extension of AUDIO_EXTENSIONS) {
        try {
          await platform.remove(joinPath(this.audioDir, `${audioHash}.${extension}`));
        } catch {}
      }
      delete this.index[audioHash];
      await this.saveIndex();
    }
    if (dramatistHash) {
      const txtPath = joinPath(this.textDir, `${dramatistHash}.txt`);
      try {
        await platform.remove(txtPath);
      } catch {}
    }
  }

  public async clearCache(): Promise<void> {
    try {
      await platform.remove(this.baseDir, true);
      await this.ensureDirs();
      this.index = {};
      await this.saveIndex();
      this.initialized = true;
    } catch (e) {
      console.error('Failed to clear cache:', e);
    }
  }

  public async getCacheStats(): Promise<{ count: number; totalSizeBytes: number }> {
    await this.init();
    try {
      const sizes = await platform.listFileSizes(this.audioDir);
      let totalSizeBytes = 0;
      for (const size of sizes) totalSizeBytes += size;
      return { count: sizes.length, totalSizeBytes };
    } catch {
      return { count: 0, totalSizeBytes: 0 };
    }
  }

  public async getLastDocument(): Promise<any | null> {
    await this.init();
    const docPath = joinPath(this.baseDir, 'last_document.json');
    try {
      const raw = await platform.readText(docPath);
      if (raw !== null) return JSON.parse(raw);
    } catch (e) {
      console.warn('Failed to read last_document.json:', e);
    }
    return null;
  }

  public async saveLastDocument(doc: any): Promise<boolean> {
    await this.init();
    const docPath = joinPath(this.baseDir, 'last_document.json');
    try {
      await platform.writeText(docPath, JSON.stringify(doc, null, 2));
      return true;
    } catch (e) {
      console.error('Failed to save last_document.json:', e);
      return false;
    }
  }
}

export const cacheManager = new CacheManager();
