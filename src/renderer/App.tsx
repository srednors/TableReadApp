import React, { useState, useEffect, useRef } from 'react';
import {
  AppConfig,
  ScreenplayChunk,
  ScreenplayDocument,
  VoiceOption,
  ScreenplayElementType
} from './types/screenplay';
import {
  preProcessElements,
  partitionIntoScenes,
  partitionScenesIntoChunks,
  buildPromptText,
  simpleHash
} from './services/parser';
import { SAMPLE_SCREENPLAY_ELEMENTS } from './services/sampleScript';

import { Header } from './components/Header';
import { SceneSidebar } from './components/SceneSidebar';
import { ScriptReader } from './components/ScriptReader';
import { AudioPlayerBar } from './components/AudioPlayerBar';
import { VoiceCastingModal } from './components/VoiceCastingModal';
import { DrivePickerModal } from './components/DrivePickerModal';
import { SettingsModal } from './components/SettingsModal';

export const App: React.FC = () => {
  // Config & Auth State
  const [config, setConfig] = useState<AppConfig>({
    geminiApiKey: '',
    dramatistModel: 'gemini-3.8-flash',
    ttsModel: 'gemini-3.8-flash-tts',
    dramatistSystemPrompt: '',
    ttsPerformancePrompt: '',
    narratorVoice: 'Puck',
    voiceAssignments: {},
    singleNarratorMode: false,
    autoAdvance: true,
    playbackSpeed: 1.0
  });

  const [authStatus, setAuthStatus] = useState({
    isAuthenticated: false,
    hasCredentialsConfig: false,
    source: ''
  });

  const [voices, setVoices] = useState<VoiceOption[]>([]);
  const [recentDocs, setRecentDocs] = useState<Array<{ id: string; title: string; lastOpened: string }>>([]);

  // Document & Script State
  const [currentDoc, setCurrentDoc] = useState<ScreenplayDocument | null>(null);
  const [chunks, setChunks] = useState<ScreenplayChunk[]>([]);
  const [activeChunkIndex, setActiveChunkIndex] = useState<number>(0);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [showDramatizedView, setShowDramatizedView] = useState(false);

  // Playback State
  const [isPlaying, setIsPlaying] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [playbackSpeed, setPlaybackSpeed] = useState(1.0);
  const [volume, setVolume] = useState(1.0);
  const [isMuted, setIsMuted] = useState(false);
  const [autoAdvance, setAutoAdvance] = useState(true);

  // Lookahead Pre-buffering State
  const [isLookaheadBuffering, setIsLookaheadBuffering] = useState(false);
  const [lookaheadReady, setLookaheadReady] = useState(false);

  // Modal Visibility State
  const [isDriveModalOpen, setIsDriveModalOpen] = useState(false);
  const [isCastModalOpen, setIsCastModalOpen] = useState(false);
  const [isSettingsModalOpen, setIsSettingsModalOpen] = useState(false);

  // Audio element ref
  const audioRef = useRef<HTMLAudioElement | null>(null);

  // Initialize
  useEffect(() => {
    loadAppConfig();
    checkAuthStatus();
    loadVoices();
    // Load sample script initially
    loadSampleScript();
  }, []);

  const loadAppConfig = async () => {
    try {
      const cfg = await window.electronAPI.getConfig();
      setConfig(cfg);
      setPlaybackSpeed(cfg.playbackSpeed || 1.0);
      setAutoAdvance(cfg.autoAdvance ?? true);
      if (cfg.recentDocs) {
        setRecentDocs(cfg.recentDocs);
      }
    } catch (e) {
      console.error('Failed to load app config:', e);
    }
  };

  const checkAuthStatus = async () => {
    try {
      const status = await window.electronAPI.getAuthStatus();
      setAuthStatus(status);
    } catch (e) {
      console.error('Failed to get auth status:', e);
    }
  };

  const loadVoices = async () => {
    try {
      const list = await window.electronAPI.listVoices();
      setVoices(list);
    } catch (e) {
      console.error('Failed to load voices:', e);
    }
  };

  // Helper to compute chunk cache hashes
  const getChunkHashes = (chunk: ScreenplayChunk, currentConfig: AppConfig) => {
    const contentHash = chunk.contentHash || simpleHash(chunk.rawText);
    const dramatistHash = simpleHash(contentHash + (currentConfig.dramatistSystemPrompt || ''));
    const audioHash = simpleHash(
      dramatistHash +
      (currentConfig.ttsPerformancePrompt || '') +
      JSON.stringify(currentConfig.voiceAssignments || {}) +
      (currentConfig.narratorVoice || 'Puck') +
      (currentConfig.singleNarratorMode ? 'single' : 'multi')
    );
    return { contentHash, dramatistHash, audioHash };
  };

  // Verify cached status for all chunks
  const refreshChunksCacheStatus = async (chunksList: ScreenplayChunk[], currentConfig: AppConfig) => {
    const updated = await Promise.all(
      chunksList.map(async (c) => {
        const { audioHash } = getChunkHashes(c, currentConfig);
        const hasAudio = await window.electronAPI.hasAudio(audioHash);
        return {
          ...c,
          status: hasAudio ? ('cached' as const) : ('idle' as const)
        };
      })
    );
    return updated;
  };

  // Load Built-in Sample Script
  const loadSampleScript = async () => {
    const rawElements = SAMPLE_SCREENPLAY_ELEMENTS.map((el) => ({
      type: el.type as ScreenplayElementType,
      text: el.text
    }));

    const { processed, characters } = preProcessElements(rawElements);
    const scenes = partitionIntoScenes(processed);
    const scriptChunks = partitionScenesIntoChunks(scenes, 'The Cloister Trial');

    const withCache = await refreshChunksCacheStatus(scriptChunks, config);

    setCurrentDoc({
      id: 'sample_cloister_trial',
      title: 'The Cloister Trial (Sample)',
      scenes,
      chunks: withCache,
      characters,
      totalChars: scriptChunks.reduce((acc, c) => acc + c.charCount, 0)
    });

    setChunks(withCache);
    setActiveChunkIndex(0);
    pauseAudio();
  };

  // Load Google Doc by ID or URL
  const loadGoogleDoc = async (docIdOrUrl: string, titleHint?: string) => {
    const res = await window.electronAPI.getDoc(docIdOrUrl);
    const rawElements = res.elements.map((el) => ({
      type: el.type as ScreenplayElementType,
      text: el.text
    }));

    const { processed, characters } = preProcessElements(rawElements);
    const scenes = partitionIntoScenes(processed);
    const scriptChunks = partitionScenesIntoChunks(scenes, res.title);

    const withCache = await refreshChunksCacheStatus(scriptChunks, config);

    const newDoc: ScreenplayDocument = {
      id: res.id,
      title: res.title || titleHint || 'Untitled Screenplay',
      revisionId: res.revisionId,
      scenes,
      chunks: withCache,
      characters,
      totalChars: scriptChunks.reduce((acc, c) => acc + c.charCount, 0)
    };

    setCurrentDoc(newDoc);
    setChunks(withCache);
    setActiveChunkIndex(0);
    pauseAudio();

    // Update recent docs history
    const updatedRecents = [
      { id: res.id, title: newDoc.title, lastOpened: new Date().toISOString() },
      ...recentDocs.filter((d) => d.id !== res.id)
    ].slice(0, 10);
    setRecentDocs(updatedRecents);
    window.electronAPI.saveConfig({ recentDocs: updatedRecents });
  };

  // Refresh current Google Doc (diff and keep unchanged cached audio)
  const handleRefreshDoc = async () => {
    if (!currentDoc || currentDoc.id.startsWith('sample_')) return;
    setIsRefreshing(true);
    try {
      const res = await window.electronAPI.getDoc(currentDoc.id);
      const rawElements = res.elements.map((el) => ({
        type: el.type as ScreenplayElementType,
        text: el.text
      }));

      const { processed, characters } = preProcessElements(rawElements);
      const scenes = partitionIntoScenes(processed);
      const scriptChunks = partitionScenesIntoChunks(scenes, res.title);

      const withCache = await refreshChunksCacheStatus(scriptChunks, config);

      setCurrentDoc({
        ...currentDoc,
        title: res.title,
        revisionId: res.revisionId,
        scenes,
        chunks: withCache,
        characters,
        totalChars: scriptChunks.reduce((acc, c) => acc + c.charCount, 0)
      });
      setChunks(withCache);
    } catch (e: any) {
      alert(`Failed to refresh Google Doc: ${e.message}`);
    } finally {
      setIsRefreshing(false);
    }
  };

  // Generate and retrieve audio for a specific chunk
  const ensureChunkAudio = async (chunkIndex: number): Promise<string> => {
    const chunk = chunks[chunkIndex];
    if (!chunk) throw new Error('Invalid chunk index');

    const { contentHash, dramatistHash, audioHash } = getChunkHashes(chunk, config);

    // 1. Check if audio is already cached
    const existingUrl = await window.electronAPI.getAudioUrl(audioHash);
    if (existingUrl) {
      return existingUrl;
    }

    // 2. Stage 1: Dramatize text if not cached
    setChunks((prev) =>
      prev.map((c, i) => (i === chunkIndex ? { ...c, status: 'generating_dramatist' } : c))
    );

    const promptText = buildPromptText(chunk.elements);
    const dramatizedText = await window.electronAPI.dramatize(
      promptText,
      dramatistHash,
      config.dramatistSystemPrompt
    );

    // 3. Stage 2: Generate TTS Audio
    setChunks((prev) =>
      prev.map((c, i) => (i === chunkIndex ? { ...c, status: 'generating_tts', dramatistText: dramatizedText } : c))
    );

    const res = await window.electronAPI.generateTTS({
      dramatizedText,
      audioHash,
      chunkTitle: chunk.title,
      contentHash,
      dramatistHash,
      narratorVoice: config.narratorVoice,
      characterVoices: config.voiceAssignments,
      singleNarratorMode: config.singleNarratorMode,
      customPerformancePrompt: config.ttsPerformancePrompt
    });

    setChunks((prev) =>
      prev.map((c, i) =>
        i === chunkIndex
          ? { ...c, status: 'cached', audioPath: res.audioPath, dramatistText: dramatizedText }
          : c
      )
    );

    return res.audioUrl;
  };

  // 1-Chunk Lookahead Pre-buffering
  const triggerLookaheadBuffering = async (currentIdx: number) => {
    const nextIdx = currentIdx + 1;
    if (nextIdx >= chunks.length) {
      setLookaheadReady(false);
      setIsLookaheadBuffering(false);
      return;
    }

    const nextChunk = chunks[nextIdx];
    const { audioHash } = getChunkHashes(nextChunk, config);
    const alreadyCached = await window.electronAPI.hasAudio(audioHash);

    if (alreadyCached) {
      setLookaheadReady(true);
      setIsLookaheadBuffering(false);
      return;
    }

    // Quiet background pre-generation of chunk N+1
    setIsLookaheadBuffering(true);
    setLookaheadReady(false);

    try {
      await ensureChunkAudio(nextIdx);
      setLookaheadReady(true);
    } catch (e) {
      console.error('Lookahead pre-buffering error:', e);
    } finally {
      setIsLookaheadBuffering(false);
    }
  };

  // Play a specific chunk
  const playChunk = async (chunkIndex: number) => {
    if (chunkIndex < 0 || chunkIndex >= chunks.length) return;
    setActiveChunkIndex(chunkIndex);
    setIsLoading(true);

    try {
      const audioUrl = await ensureChunkAudio(chunkIndex);
      if (audioRef.current) {
        audioRef.current.src = audioUrl;
        audioRef.current.playbackRate = playbackSpeed;
        await audioRef.current.play();
        setIsPlaying(true);
      }

      // Trigger 1-chunk lookahead pre-buffering
      triggerLookaheadBuffering(chunkIndex);
    } catch (err: any) {
      alert(`Audio generation error: ${err.message}`);
      setChunks((prev) =>
        prev.map((c, i) => (i === chunkIndex ? { ...c, status: 'error', error: err.message } : c))
      );
    } finally {
      setIsLoading(false);
    }
  };

  const pauseAudio = () => {
    if (audioRef.current) {
      audioRef.current.pause();
    }
    setIsPlaying(false);
  };

  const handlePlayPause = () => {
    if (isPlaying) {
      pauseAudio();
    } else {
      if (audioRef.current && audioRef.current.src) {
        audioRef.current.play();
        setIsPlaying(true);
      } else {
        playChunk(activeChunkIndex);
      }
    }
  };

  // Audio element events
  const handleTimeUpdate = () => {
    if (audioRef.current) {
      setCurrentTime(audioRef.current.currentTime);
    }
  };

  const handleLoadedMetadata = () => {
    if (audioRef.current) {
      setDuration(audioRef.current.duration);
    }
  };

  const handleAudioEnded = () => {
    setIsPlaying(false);
    if (autoAdvance && activeChunkIndex + 1 < chunks.length) {
      playChunk(activeChunkIndex + 1);
    }
  };

  const handleSeek = (newTime: number) => {
    if (audioRef.current) {
      audioRef.current.currentTime = newTime;
      setCurrentTime(newTime);
    }
  };

  const handleSkipBack10 = () => {
    if (audioRef.current) {
      audioRef.current.currentTime = Math.max(0, audioRef.current.currentTime - 10);
    }
  };

  const handleSkipForward10 = () => {
    if (audioRef.current) {
      audioRef.current.currentTime = Math.min(duration, audioRef.current.currentTime + 10);
    }
  };

  const handlePrevChunk = () => {
    if (activeChunkIndex > 0) {
      playChunk(activeChunkIndex - 1);
    }
  };

  const handleNextChunk = () => {
    if (activeChunkIndex + 1 < chunks.length) {
      playChunk(activeChunkIndex + 1);
    }
  };

  const handleChangeSpeed = (newSpeed: number) => {
    setPlaybackSpeed(newSpeed);
    if (audioRef.current) {
      audioRef.current.playbackRate = newSpeed;
    }
    window.electronAPI.saveConfig({ playbackSpeed: newSpeed });
  };

  const handleChangeVolume = (newVol: number) => {
    setVolume(newVol);
    if (audioRef.current) {
      audioRef.current.volume = newVol;
    }
    if (newVol > 0 && isMuted) {
      setIsMuted(false);
    }
  };

  const handleToggleMute = () => {
    const nextMute = !isMuted;
    setIsMuted(nextMute);
    if (audioRef.current) {
      audioRef.current.muted = nextMute;
    }
  };

  const handleToggleAutoAdvance = () => {
    const nextVal = !autoAdvance;
    setAutoAdvance(nextVal);
    window.electronAPI.saveConfig({ autoAdvance: nextVal });
  };

  // Google OAuth Login
  const handleGoogleLogin = async () => {
    try {
      const res = await window.electronAPI.startAuthLogin();
      if (res.success) {
        checkAuthStatus();
      } else if (res.error) {
        alert(`Authentication error: ${res.error}`);
      }
    } catch (e: any) {
      alert(`Login failed: ${e.message}`);
    }
  };

  // Voice Casting Callbacks
  const handleAutoCast = () => {
    if (!currentDoc || voices.length === 0) return;
    const assignments: Record<string, string> = {};
    const available = voices.filter((v) => v.id !== config.narratorVoice);

    currentDoc.characters.forEach((char, idx) => {
      const voice = available[idx % available.length] || voices[0];
      assignments[char] = voice.id;
    });

    const updatedConfig = { ...config, voiceAssignments: assignments };
    setConfig(updatedConfig);
    window.electronAPI.saveConfig({ voiceAssignments: assignments });
  };

  const handleAssignVoice = (char: string, voice: string) => {
    const updated = { ...config.voiceAssignments, [char]: voice };
    setConfig({ ...config, voiceAssignments: updated });
    window.electronAPI.saveConfig({ voiceAssignments: updated });
  };

  const handleChangeNarratorVoice = (voice: string) => {
    setConfig({ ...config, narratorVoice: voice });
    window.electronAPI.saveConfig({ narratorVoice: voice });
  };

  const handleToggleSingleNarratorMode = () => {
    const nextVal = !config.singleNarratorMode;
    setConfig({ ...config, singleNarratorMode: nextVal });
    window.electronAPI.saveConfig({ singleNarratorMode: nextVal });
  };

  return (
    <div className="h-screen w-screen flex flex-col bg-script-bg text-script-text overflow-hidden select-none">
      {/* Hidden Audio Element */}
      <audio
        ref={audioRef}
        onTimeUpdate={handleTimeUpdate}
        onLoadedMetadata={handleLoadedMetadata}
        onEnded={handleAudioEnded}
      />

      {/* Header */}
      <Header
        scriptTitle={currentDoc?.title || ''}
        isRefreshing={isRefreshing}
        onRefresh={handleRefreshDoc}
        onOpenDriveModal={() => setIsDriveModalOpen(true)}
        onOpenCastModal={() => setIsCastModalOpen(true)}
        onOpenSettingsModal={() => setIsSettingsModalOpen(true)}
        onLoadSample={loadSampleScript}
        isAuthenticated={authStatus.isAuthenticated}
        hasGoogleDoc={!!currentDoc && !currentDoc.id.startsWith('sample_')}
      />

      {/* Main Two-Pane View */}
      <div className="flex-1 flex overflow-hidden">
        {/* Left: Scene Outline & Chunk Status */}
        <SceneSidebar
          chunks={chunks}
          activeChunkIndex={activeChunkIndex}
          isPlaying={isPlaying}
          onSelectChunk={playChunk}
        />

        {/* Center: Script Reader */}
        <ScriptReader
          chunks={chunks}
          activeChunkIndex={activeChunkIndex}
          onSelectChunk={playChunk}
          showDramatizedView={showDramatizedView}
          onToggleDramatizedView={() => setShowDramatizedView(!showDramatizedView)}
        />
      </div>

      {/* Persistent Audio Player Bar */}
      <AudioPlayerBar
        currentChunk={chunks[activeChunkIndex] || null}
        isPlaying={isPlaying}
        isLoading={isLoading}
        currentTime={currentTime}
        duration={duration}
        playbackSpeed={playbackSpeed}
        volume={volume}
        isMuted={isMuted}
        autoAdvance={autoAdvance}
        isLookaheadBuffering={isLookaheadBuffering}
        lookaheadReady={lookaheadReady}
        onPlayPause={handlePlayPause}
        onSeek={handleSeek}
        onSkipBack10={handleSkipBack10}
        onSkipForward10={handleSkipForward10}
        onPrevChunk={handlePrevChunk}
        onNextChunk={handleNextChunk}
        onChangeSpeed={handleChangeSpeed}
        onChangeVolume={handleChangeVolume}
        onToggleMute={handleToggleMute}
        onToggleAutoAdvance={handleToggleAutoAdvance}
      />

      {/* Modals */}
      <DrivePickerModal
        isOpen={isDriveModalOpen}
        onClose={() => setIsDriveModalOpen(false)}
        onLoadDocId={loadGoogleDoc}
        isAuthenticated={authStatus.isAuthenticated}
        onLogin={handleGoogleLogin}
        recentDocs={recentDocs}
      />

      <VoiceCastingModal
        isOpen={isCastModalOpen}
        onClose={() => setIsCastModalOpen(false)}
        characters={currentDoc?.characters || []}
        voices={voices}
        narratorVoice={config.narratorVoice}
        onChangeNarratorVoice={handleChangeNarratorVoice}
        voiceAssignments={config.voiceAssignments}
        onAssignVoice={handleAssignVoice}
        onAutoCast={handleAutoCast}
        singleNarratorMode={config.singleNarratorMode}
        onToggleSingleNarratorMode={handleToggleSingleNarratorMode}
      />

      <SettingsModal
        isOpen={isSettingsModalOpen}
        onClose={() => setIsSettingsModalOpen(false)}
        config={config}
        onSaveConfig={async (updates) => {
          const saved = await window.electronAPI.saveConfig(updates);
          setConfig(saved);
        }}
        authStatus={authStatus}
        onPickCredentials={async () => {
          await window.electronAPI.pickCredentialsFile();
          checkAuthStatus();
        }}
        onClearCache={async () => {
          await window.electronAPI.clearCache();
          if (chunks.length > 0) {
            const updated = await refreshChunksCacheStatus(chunks, config);
            setChunks(updated);
          }
        }}
      />
    </div>
  );
};

export default App;
