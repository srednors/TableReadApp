import { bridge } from './electronBridge';

const api =
  typeof window !== 'undefined' && (window as any).electronAPI
    ? (window as any).electronAPI
    : bridge;

export interface VoicePreviewParams {
  voiceId?: string;
  prompt?: string;
  baseVoice?: string;
  languageCode?: string;
  sampleText?: string;
}

type Listener = (state: {
  activeKey: string | null;
  loadingKey: string | null;
  error: string | null;
}) => void;

class VoicePreviewManager {
  private audio: HTMLAudioElement | null = null;
  private activeKey: string | null = null;
  private loadingKey: string | null = null;
  private error: string | null = null;
  private listeners: Set<Listener> = new Set();

  public subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    listener({ activeKey: this.activeKey, loadingKey: this.loadingKey, error: this.error });
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify() {
    for (const l of this.listeners) {
      l({ activeKey: this.activeKey, loadingKey: this.loadingKey, error: this.error });
    }
  }

  public getActiveKey(): string | null {
    return this.activeKey;
  }

  public getLoadingKey(): string | null {
    return this.loadingKey;
  }

  public stop() {
    if (this.audio) {
      try {
        this.audio.pause();
        this.audio.currentTime = 0;
      } catch {}
      this.audio = null;
    }
    this.activeKey = null;
    this.loadingKey = null;
    this.notify();
  }

  public async play(key: string, params: VoicePreviewParams) {
    // If clicking the currently playing voice, stop it
    if (this.activeKey === key) {
      this.stop();
      return;
    }

    // Stop any existing playback
    this.stop();

    this.loadingKey = key;
    this.error = null;
    this.notify();

    try {
      const res = await api.previewVoice(params);
      if (!res?.audioUrl) {
        throw new Error('No audio URL returned for voice preview.');
      }

      // Check if user cancelled while loading
      if (this.loadingKey !== key) {
        return;
      }

      const audio = new Audio(res.audioUrl);
      this.audio = audio;
      this.loadingKey = null;
      this.activeKey = key;
      this.notify();

      audio.onended = () => {
        if (this.activeKey === key) {
          this.activeKey = null;
          this.audio = null;
          this.notify();
        }
      };

      audio.onerror = (e) => {
        console.error('[VoicePreviewManager] Audio playback error:', e);
        if (this.activeKey === key || this.loadingKey === key) {
          this.activeKey = null;
          this.loadingKey = null;
          this.audio = null;
          this.error = 'Failed to play voice preview audio.';
          this.notify();
        }
      };

      await audio.play();
    } catch (err: any) {
      console.error('[VoicePreviewManager] Voice generation error:', err);
      if (this.loadingKey === key) {
        this.loadingKey = null;
        this.activeKey = null;
        this.error = err.message || 'Failed to generate voice preview.';
        this.notify();
      }
      throw err;
    }
  }
}

export const voicePreviewManager = new VoicePreviewManager();
