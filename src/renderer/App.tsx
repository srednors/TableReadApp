import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  AppConfig,
  ScreenplayChunk,
  ScreenplayDocument,
  type ScreenplayExportFormat,
  VoiceOption,
  ScreenplayElementType
} from './types/screenplay';
import {
  preProcessElements,
  partitionIntoScenes,
  partitionScenesIntoChunks,
  buildPromptText,
  simpleHash,
  getOpeningAuthorCredit,
  computeCharacterDialogueFrequencies
} from './services/parser';
import { asNarrationChunk, buildImportedDocument } from './services/documentImport';
import { readLocalDocument, readLocalText } from './services/localDocument';
import { SAMPLE_SCREENPLAY_ELEMENTS, SAMPLE_SCREENPLAY_TITLE } from './services/sampleScript';

import { Header } from './components/Header';
import { SceneSidebar } from './components/SceneSidebar';
import { ScriptReader } from './components/ScriptReader';
import { AudioPlayerBar } from './components/AudioPlayerBar';
import { VoiceCastingModal } from './components/VoiceCastingModal';
import { DrivePickerModal } from './components/DrivePickerModal';
import { LocalDocumentDialog } from './components/LocalDocumentDialog';
import { SetupDialog } from './components/SetupDialog';
import { SettingsModal } from './components/SettingsModal';
import { ApiErrorModal } from './components/ApiErrorModal';
import { ScreenplayExportDialog } from './components/ScreenplayExportDialog';
import { OutlineCleanDialog } from './components/OutlineCleanDialog';
import { bridge } from './services/desktopBridge';
import { estimateDocumentCost } from './services/costEstimator';
import type { LivePricingResult } from '../shared/livePricing';
import { summarizeScreenplayRuntime } from './services/screenplayRuntime';
import { parseApiError } from './services/apiErrorParser';
import {
  BatchProgressState,
  INITIAL_BATCH_STATE,
  BatchUsagePacer,
  sleepCancellable
} from './services/batchPacer';

const api = (typeof window !== 'undefined' && (window as any).desktopAPI) ? (window as any).desktopAPI : bridge;
const desktopAudio = typeof window !== 'undefined' ? window.desktopAPI : undefined;

const DOCUMENT_NARRATION_PROMPT = 'Read the document verbatim in a clear, natural narrator voice. Pause briefly between headings and paragraphs.';

/**
 * Runs the Google OAuth login flow and invokes `onSuccess` only when it is callable,
 * preventing React click event objects from being invoked as functions.
 */
export async function executeGoogleLogin(deps: {
  startAuthLogin: () => Promise<{ success: boolean; error?: string }>;
  checkAuthStatus: () => Promise<unknown>;
  showError: (err: unknown) => void;
  onSuccess?: unknown;
}): Promise<void> {
  try {
    const res = await deps.startAuthLogin();
    if (res.success) {
      await deps.checkAuthStatus();
      if (typeof deps.onSuccess === 'function') {
        deps.onSuccess();
      }
    } else if (res.error) {
      deps.showError(`Authentication error: ${res.error}`);
    }
  } catch (e: any) {
    deps.showError(`Login failed: ${e.message}`);
  }
}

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
    playbackSpeed: 1.0,
    baseLanguage: 'en-GB',
    customVoices: []
  });

  const [authStatus, setAuthStatus] = useState({
    isAuthenticated: false,
    hasCredentialsConfig: false,
    source: ''
  });
  const [isLoggingIn, setIsLoggingIn] = useState(false);

  const [voices, setVoices] = useState<VoiceOption[]>([]);
  const [pricingStatus, setPricingStatus] = useState<LivePricingResult | null>(null);
  const livePrices = pricingStatus?.pricing?.models;
  const [recentDocs, setRecentDocs] = useState<Array<{ id: string; title: string; lastOpened: string }>>([]);

  // Document & Script State
  const [currentDoc, setCurrentDoc] = useState<ScreenplayDocument | null>(null);
  const hasGoogleDoc = !!currentDoc && currentDoc.source !== 'local' && !currentDoc.id.startsWith('sample_');
  const importAsScreenplay = config.importAsScreenplay ?? true;
  const [chunks, setChunks] = useState<ScreenplayChunk[]>([]);
  const [activeChunkIndex, setActiveChunkIndex] = useState<number>(0);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isExportingScreenplay, setIsExportingScreenplay] = useState(false);
  const [isExportingAudio, setIsExportingAudio] = useState(false);
  const [audioCheck, setAudioCheck] = useState<{
    key: string;
    durations: (number | null)[] | null;
    checking: boolean;
  }>();
  const [screenplayExportSuccess, setScreenplayExportSuccess] = useState(false);
  const [showDramatizedView, setShowDramatizedView] = useState(false);

  // Playback State
  const [playingChunkIndex, setPlayingChunkIndex] = useState<number | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [playbackSpeed, setPlaybackSpeed] = useState(1.0);
  const [volume, setVolume] = useState(1.0);
  const [isMuted, setIsMuted] = useState(false);
  const [autoAdvance, setAutoAdvance] = useState(true);

  // Lookahead Pre-buffering & Batch Pre-processing State
  const [isLookaheadBuffering, setIsLookaheadBuffering] = useState(false);
  const [lookaheadReady, setLookaheadReady] = useState(false);
  const [batchState, setBatchState] = useState<BatchProgressState>(INITIAL_BATCH_STATE);

  // Modal Visibility State
  const [isDriveModalOpen, setIsDriveModalOpen] = useState(false);
  const [isLocalDocumentOpen, setIsLocalDocumentOpen] = useState(false);
  const [isScreenplayExportDialogOpen, setIsScreenplayExportDialogOpen] = useState(false);
  const [isOutlineCleanDialogOpen, setIsOutlineCleanDialogOpen] = useState(false);
  const [isCastModalOpen, setIsCastModalOpen] = useState(false);
  const [isSetupOpen, setIsSetupOpen] = useState(false);
  const [isSettingsModalOpen, setIsSettingsModalOpen] = useState(false);
  const [isErrorModalOpen, setIsErrorModalOpen] = useState(false);
  const [activeError, setActiveError] = useState<unknown | null>(null);
  const [retryAction, setRetryAction] = useState<(() => void) | undefined>(undefined);

  // Document cost estimation memo
  const documentCost = useMemo(() => {
    if (!currentDoc?.chunks?.length) return null;
    return estimateDocumentCost(currentDoc.chunks, {
      dramatistModel: currentDoc.ignoreFormatting ? 'bypass' : config.dramatistModel,
      dramatistThinkingLevel: config.dramatistThinkingLevel,
      ttsModel: config.ttsModel,
      currency: config.costCurrency || 'GBP',
      livePrices
    });
  }, [
    currentDoc?.chunks,
    currentDoc?.ignoreFormatting,
    livePrices,
    config.dramatistModel,
    config.dramatistThinkingLevel,
    config.ttsModel,
    config.costCurrency
  ]);

  const characterFrequencies = useMemo(() => {
    if (!currentDoc?.scenes) return {};
    return computeCharacterDialogueFrequencies(currentDoc.scenes);
  }, [currentDoc?.scenes]);

  const showError = (err: unknown, retryFn?: () => void) => {
    setActiveError(err);
    setRetryAction(retryFn ? () => retryFn : undefined);
    setIsErrorModalOpen(true);

    // Auto-detect API key tier from error response
    try {
      const parsed = parseApiError(err);
      if (parsed.detectedTier && parsed.detectedTier !== config.detectedTier) {
        api.saveConfig({ detectedTier: parsed.detectedTier });
        setConfig((prev) => ({ ...prev, detectedTier: parsed.detectedTier }));
      }
    } catch {}
  };

  // Audio element ref & cancellation / deduplication refs
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const cancelGenerationRef = useRef<boolean>(false);
  const inFlightAudioRef = useRef<Map<string, Promise<string>>>(new Map());
  const lookaheadRunIdRef = useRef<number>(0);
  const batchRunIdRef = useRef<number>(0);
  const batchAbortRef = useRef<AbortController | null>(null);
  const batchPacerRef = useRef<BatchUsagePacer | null>(null);
  const chunksRef = useRef<ScreenplayChunk[]>(chunks);
  chunksRef.current = chunks;

  // Initialize
  useEffect(() => {
    const initApp = async () => {
      const cfg = await loadAppConfig();
      await checkAuthStatus();
      if (window.desktopAPI && cfg.showSetupOnLaunch) setIsSetupOpen(true);
      await loadVoices();
      await restoreLastDocumentOrSample(cfg);
    };
    initApp();
    loadPricing();
  }, []);

  const loadPricing = async (forceRefresh = false) => {
    try {
      setPricingStatus(await api.getPricing(forceRefresh));
    } catch (e: any) {
      setPricingStatus((prev) => ({ pricing: prev?.pricing ?? null, error: e?.message || 'Could not load prices' }));
    }
  };

  const loadAppConfig = async () => {
    try {
      const cfg = await api.getConfig();
      setConfig(cfg);
      setPlaybackSpeed(cfg.playbackSpeed || 1.0);
      setAutoAdvance(cfg.autoAdvance ?? true);
      if (cfg.recentDocs) {
        setRecentDocs(cfg.recentDocs);
      }
      return cfg;
    } catch (e) {
      console.error('Failed to load app config:', e);
      return config;
    }
  };

  const checkAuthStatus = async () => {
    try {
      const status = await api.getAuthStatus();
      setAuthStatus(status);
      return status;
    } catch (e) {
      console.error('Failed to get auth status:', e);
      return { isAuthenticated: false, hasCredentialsConfig: false, source: '' };
    }
  };

  const loadVoices = async () => {
    try {
      const list = await api.listVoices();
      setVoices(list);
    } catch (e) {
      console.error('Failed to load voices:', e);
    }
  };

  // Helper to compute chunk cache hashes
  const getChunkHashes = (chunk: ScreenplayChunk, currentConfig: AppConfig) => {
    const contentHash = chunk.contentHash || simpleHash(chunk.rawText);
    const narrationOnly = chunk.narrationOnly;
    const dramatistHash = narrationOnly ? contentHash : simpleHash(contentHash + (currentConfig.dramatistSystemPrompt || ''));
    const audioHash = simpleHash(
      dramatistHash +
      (narrationOnly ? DOCUMENT_NARRATION_PROMPT : currentConfig.ttsPerformancePrompt || '') +
      (narrationOnly ? '{}' : JSON.stringify(currentConfig.voiceAssignments || {})) +
      (currentConfig.narratorVoice || 'Puck') +
      (narrationOnly || currentConfig.singleNarratorMode ? 'single' : 'multi') +
      (currentConfig.baseLanguage || 'en-GB') +
      JSON.stringify(currentConfig.customVoices || [])
    );
    return { contentHash, dramatistHash, audioHash };
  };

  const audioKey = useMemo(
    () => JSON.stringify(chunks.map(chunk => getChunkHashes(chunk, config).audioHash)),
    [chunks, config]
  );
  const audioHashes = useMemo(() => JSON.parse(audioKey) as string[], [audioKey]);

  useEffect(() => {
    const getDurations = desktopAudio?.getAudioDurations;
    if (!getDurations || !audioHashes.length) return;
    let request = 0;
    let active = true;
    const refresh = async (changedHash?: string) => {
      if (changedHash && !audioHashes.includes(changedHash)) return;
      const id = ++request;
      setAudioCheck(previous => ({
        key: audioKey,
        durations: previous?.key === audioKey ? previous.durations : null,
        checking: true
      }));
      try {
        const durations = await getDurations(audioHashes);
        if (active && id === request) setAudioCheck({ key: audioKey, durations, checking: false });
      } catch (error) {
        console.warn('Could not measure saved screenplay audio:', error);
        if (active && id === request) setAudioCheck({ key: audioKey, durations: null, checking: false });
      }
    };
    const unsubscribe = desktopAudio?.onAudioCacheChanged?.(refresh);
    void refresh();
    return () => {
      active = false;
      unsubscribe?.();
    };
  }, [audioHashes, audioKey]);

  const audioForScript = audioCheck?.key === audioKey ? audioCheck : undefined;
  const audioRuntime = useMemo(
    () => summarizeScreenplayRuntime(chunks, audioForScript?.durations ?? []),
    [chunks, audioForScript?.durations]
  );
  const isCheckingAudio = audioForScript?.checking ?? true;

  // Verify cached status for all chunks
  const refreshChunksCacheStatus = async (chunksList: ScreenplayChunk[], currentConfig: AppConfig) => {
    const updated = await Promise.all(
      chunksList.map(async (c) => {
        const { dramatistHash, audioHash } = getChunkHashes(c, currentConfig);
        const hasAudio = await api.hasAudio(audioHash);
        const cachedDramatist = c.narrationOnly ? undefined : await api.getDramatistText(dramatistHash);
        return {
          ...c,
          dramatistText: cachedDramatist || c.dramatistText,
          status: hasAudio ? ('cached' as const) : ('idle' as const)
        };
      })
    );
    return updated;
  };

  // Load Built-in Sample Script
  const loadSampleScript = async (cfgToUse?: AppConfig) => {
    const activeConfig = cfgToUse && 'dramatistSystemPrompt' in cfgToUse ? cfgToUse : config;
    const rawElements = SAMPLE_SCREENPLAY_ELEMENTS.map((el) => ({
      type: el.type as ScreenplayElementType,
      text: el.text
    }));

    const { processed, characters } = preProcessElements(rawElements);
    const scenes = partitionIntoScenes(processed);
    const scriptChunks = partitionScenesIntoChunks(scenes, SAMPLE_SCREENPLAY_TITLE);

    const withCache = await refreshChunksCacheStatus(scriptChunks, activeConfig);

    const doc: ScreenplayDocument = {
      id: 'sample_screenplay',
      title: SAMPLE_SCREENPLAY_TITLE,
      scenes,
      chunks: withCache,
      characters,
      totalChars: scriptChunks.reduce((acc, c) => acc + c.charCount, 0)
    };

    setCurrentDoc(doc);
    setChunks(withCache);
    setActiveChunkIndex(0);
    setPlayingChunkIndex(null);
    pauseAudio();
    batchRunIdRef.current++;
    batchAbortRef.current?.abort();
    batchAbortRef.current = null;
    setBatchState(INITIAL_BATCH_STATE);

    await api.saveLastDocument(doc);
  };

  // Restore the last loaded document from local cache, or fall back to sample
  const restoreLastDocumentOrSample = async (activeConfig: AppConfig) => {
    try {
      const lastDoc = await api.getLastDocument();
      if (lastDoc && lastDoc.chunks && lastDoc.chunks.length > 0) {
        const restoredChunks = lastDoc.ignoreFormatting ? lastDoc.chunks.map(asNarrationChunk) : lastDoc.chunks;
        const withCache = await refreshChunksCacheStatus(restoredChunks, activeConfig);
        const restoredDoc: ScreenplayDocument = {
          ...lastDoc,
          chunks: withCache
        };
        setCurrentDoc(restoredDoc);
        setChunks(withCache);
        setActiveChunkIndex(0);
        setPlayingChunkIndex(null);
        pauseAudio();
        return;
      }
    } catch (e) {
      console.warn('Failed to restore last document, falling back to sample:', e);
    }
    await loadSampleScript(activeConfig);
  };

  const setDocumentImportMode = (checked: boolean) => {
    setConfig((previous) => ({ ...previous, importAsScreenplay: checked }));
    void api.saveConfig({ importAsScreenplay: checked }).catch(showError);
  };

  const openImportedDocument = async (newDoc: ScreenplayDocument) => {
    if (!newDoc.chunks.length) throw new Error('This document has no readable text.');
    newDoc.chunks = await refreshChunksCacheStatus(newDoc.chunks, config);

    pauseAudio();
    cancelGenerationRef.current = true;
    lookaheadRunIdRef.current++;
    batchRunIdRef.current++;
    batchAbortRef.current?.abort();
    batchAbortRef.current = null;
    setBatchState(INITIAL_BATCH_STATE);
    setCurrentDoc(newDoc);
    setChunks(newDoc.chunks);
    setActiveChunkIndex(0);
    setPlayingChunkIndex(null);
    setShowDramatizedView(false);
    setScreenplayExportSuccess(false);

    await api.saveLastDocument(newDoc);
  };

  const loadLocalDocument = async (input: File | string) => {
    const elements = typeof input === 'string'
      ? readLocalText(input, importAsScreenplay)
      : await readLocalDocument(input, importAsScreenplay);
    const title = typeof input === 'string'
      ? 'Pasted Text'
      : input.name.replace(/\.(docx|pdf|txt)$/i, '') || 'Untitled Document';
    const doc = buildImportedDocument({ id: `local_${crypto.randomUUID()}`, source: 'local', title, elements }, title, !importAsScreenplay);
    await openImportedDocument(doc);
  };

  // Load Google Doc by ID or URL
  const loadGoogleDoc = async (docIdOrUrl: string, titleHint?: string) => {
    const res = await api.getDoc(docIdOrUrl);
    const newDoc = buildImportedDocument(res, titleHint || 'Untitled Document', !importAsScreenplay);
    await openImportedDocument(newDoc);

    // Update recent docs history
    const updatedRecents = [
      { id: res.id, title: newDoc.title, lastOpened: new Date().toISOString() },
      ...recentDocs.filter((d) => d.id !== res.id)
    ].slice(0, 10);
    setRecentDocs(updatedRecents);
    api.saveConfig({ recentDocs: updatedRecents });
  };

  // Refresh current Google Doc (or sample script)
  const handleRefreshDoc = async () => {
    if (!currentDoc || currentDoc.source === 'local') return;
    if (!hasGoogleDoc) {
      await loadSampleScript();
      return;
    }

    const currentAuth = await checkAuthStatus();
    if (!currentAuth.isAuthenticated) {
      showError(
        new Error('Google Drive connection is required to refresh this script. Please sign in to Google Drive to reconnect.'),
        () => handleRefreshDoc()
      );
      return;
    }

    setIsRefreshing(true);
    try {
      const res = await api.getDoc(currentDoc.id);
      const updatedDoc = buildImportedDocument(res, currentDoc.title, currentDoc.ignoreFormatting);
      updatedDoc.chunks = await refreshChunksCacheStatus(updatedDoc.chunks, config);

      setCurrentDoc(updatedDoc);
      setChunks(updatedDoc.chunks);
      await api.saveLastDocument(updatedDoc);
    } catch (e: any) {
      if (
        e?.message?.includes('AUTH_EXPIRED') ||
        e?.message?.includes('NOT_AUTHENTICATED') ||
        e?.message?.includes('invalid_grant')
      ) {
        await checkAuthStatus();
        showError(e, () => handleRefreshDoc());
      } else {
        showError(e, () => handleRefreshDoc());
      }
    } finally {
      setIsRefreshing(false);
    }
  };

  const handleExportScreenplay = async (format: ScreenplayExportFormat, omitWriterDetails: boolean, author: string) => {
    if (!currentDoc || isExportingScreenplay) return;

    setIsExportingScreenplay(true);
    setScreenplayExportSuccess(false);
    try {
      if (format === 'pdf' && hasGoogleDoc) {
        const currentAuth = await checkAuthStatus();
        if (!currentAuth.isAuthenticated) {
          showError(
            new Error('Google Drive connection is required to export the formatted Google Doc to PDF. Please sign in to Google Drive to reconnect.'),
            () => handleExportScreenplay(format, omitWriterDetails, author)
          );
          return;
        }
      }

      const elements = currentDoc.scenes.flatMap((scene) =>
        scene.elements.map((el) => ({ type: el.type, text: el.raw }))
      );

      const options = {
        title: currentDoc.title,
        elements,
        omitWriterDetails
      };
      const res = format === 'kindle'
        ? await api.exportKindle({ ...options, author })
        : await api.exportPdf({ ...options, docId: hasGoogleDoc ? currentDoc.id : undefined });

      if (res?.success && !res.canceled) {
        setScreenplayExportSuccess(true);
        setTimeout(() => setScreenplayExportSuccess(false), 3000);
      }
    } catch (e: any) {
      if (
        e?.message?.includes('AUTH_EXPIRED') ||
        e?.message?.includes('NOT_AUTHENTICATED') ||
        e?.message?.includes('invalid_grant')
      ) {
        await checkAuthStatus();
      }
      showError(e, () => handleExportScreenplay(format, omitWriterDetails, author));
    } finally {
      setIsExportingScreenplay(false);
    }
  };

  const handleExportAudio = async () => {
    if (!currentDoc || !desktopAudio?.exportAudio || !audioRuntime.complete || isCheckingAudio || isExportingAudio) return;
    setIsExportingAudio(true);
    try {
      await desktopAudio.exportAudio(currentDoc.title, audioHashes);
    } catch (error) {
      showError(error);
    } finally {
      setIsExportingAudio(false);
    }
  };

  // Extract a clean tail snippet of the previous chunk for tone/energy continuity
  const extractTailSnippet = (text: string, maxChars: number = 450): string => {
    const trimmed = (text || '').trim();
    if (!trimmed || trimmed.length <= maxChars) return trimmed;
    const slice = trimmed.slice(-maxChars);
    const firstBreak = slice.search(/[\n.!?]\s+/);
    if (firstBreak !== -1 && firstBreak < slice.length - 60) {
      return slice.slice(firstBreak + 1).trim();
    }
    const firstSpace = slice.indexOf(' ');
    return (firstSpace > 0 ? slice.slice(firstSpace + 1) : slice).trim();
  };

  // Generate and retrieve audio for a specific chunk (deduplicated per audioHash)
  const ensureChunkAudio = async (
    chunkIndex: number,
    isLookahead: boolean = false
  ): Promise<string> => {
    const chunk = chunks[chunkIndex];
    if (!chunk) throw new Error('Invalid chunk index');

    const { contentHash, dramatistHash, audioHash } = getChunkHashes(chunk, config);

    // 1. Check if audio is already cached
    const existingUrl = await api.getAudioUrl(audioHash);
    if (existingUrl) {
      if (!chunk.narrationOnly && !chunk.dramatistText) {
        const cachedDramatist = await api.getDramatistText(dramatistHash);
        if (cachedDramatist) {
          setChunks((prev) =>
            prev.map((c, i) => (i === chunkIndex ? { ...c, dramatistText: cachedDramatist } : c))
          );
        }
      }
      return existingUrl;
    }

    // 2. Join any existing in-flight generation for this audioHash (prevents duplicate API bursts)
    const inFlight = inFlightAudioRef.current.get(audioHash);
    if (inFlight) {
      return inFlight;
    }

    const runGeneration = async (): Promise<string> => {
      if (cancelGenerationRef.current) {
        throw new Error('cancelled');
      }

      // Build preceding chunk continuity context (if chunkIndex > 0)
      let continuity:
        | { prevAudioHash?: string; prevTailText?: string; isSceneContinuation?: boolean }
        | undefined = undefined;
      if (chunkIndex > 0) {
        const prevChunk = chunks[chunkIndex - 1];
        if (prevChunk) {
          const prevHashes = getChunkHashes(prevChunk, config);
          const prevText =
            prevChunk.dramatistText ||
            (!chunk.narrationOnly && await api.getDramatistText(prevHashes.dramatistHash)) ||
            prevChunk.rawText;
          continuity = {
            prevAudioHash: prevHashes.audioHash,
            prevTailText: extractTailSnippet(prevText),
            isSceneContinuation: prevChunk.sceneEnd === chunk.sceneStart
          };
        }
      }

      // 3. Stage 1: Dramatize text if not already cached/set
      let dramatizedText = chunk.narrationOnly ? chunk.rawText : chunk.dramatistText;
      if (!dramatizedText) {
        const cachedDramatist = await api.getDramatistText(dramatistHash);
        if (cachedDramatist) {
          dramatizedText = cachedDramatist;
        }
      }

      if (!dramatizedText) {
        setChunks((prev) =>
          prev.map((c, i) => (i === chunkIndex ? { ...c, status: 'generating_dramatist' } : c))
        );

        const promptText = buildPromptText(chunk.elements);
        dramatizedText = await api.dramatize(
          promptText,
          dramatistHash,
          config.dramatistSystemPrompt,
          continuity
            ? {
                prevTailText: continuity.prevTailText,
                isSceneContinuation: continuity.isSceneContinuation
              }
            : undefined
        );
      }

      if (cancelGenerationRef.current) {
        throw new Error('cancelled');
      }

      // 4. Stage 2: Generate TTS Audio
      setChunks((prev) =>
        prev.map((c, i) =>
          i === chunkIndex
            ? { ...c, status: 'generating_tts', dramatistText: chunk.narrationOnly ? undefined : dramatizedText }
            : c
        )
      );

      const res = await api.generateTTS({
        dramatizedText,
        audioHash,
        chunkTitle: chunk.title,
        contentHash,
        dramatistHash,
        narratorVoice: config.narratorVoice,
        characterVoices: chunk.narrationOnly ? {} : config.voiceAssignments,
        singleNarratorMode: chunk.narrationOnly || config.singleNarratorMode,
        customPerformancePrompt: chunk.narrationOnly ? DOCUMENT_NARRATION_PROMPT : config.ttsPerformancePrompt,
        baseLanguage: config.baseLanguage || 'en-GB',
        elements: chunk.elements,
        isLookahead,
        continuity
      });

      if (cancelGenerationRef.current) {
        throw new Error('cancelled');
      }

      setChunks((prev) =>
        prev.map((c, i) =>
          i === chunkIndex
            ? { ...c, status: 'cached', audioPath: res.audioPath, dramatistText: chunk.narrationOnly ? undefined : dramatizedText }
            : c
        )
      );

      return res.audioUrl;
    };

    const promise = runGeneration().finally(() => {
      inFlightAudioRef.current.delete(audioHash);
    });
    inFlightAudioRef.current.set(audioHash, promise);
    return promise;
  };

  // Cancel in-flight generation
  const handleCancelGeneration = (targetIndex?: number) => {
    const hasTargetIndex = typeof targetIndex === 'number';
    cancelGenerationRef.current = true;
    lookaheadRunIdRef.current++;
    setIsLoading(false);
    setIsLookaheadBuffering(false);
    setChunks((prev) =>
      prev.map((c, i) => {
        if (hasTargetIndex ? i === targetIndex : c.status.startsWith('generating')) {
          return { ...c, status: c.audioPath ? 'cached' : 'idle' };
        }
        return c;
      })
    );
  };

  // Redo Section (Regenerate AI text & TTS, or alt-click for TTS only)
  const handleRedoChunk = async (chunkIndex: number, ttsOnly: boolean = false) => {
    const chunk = chunks[chunkIndex];
    if (!chunk) return;
    const { dramatistHash, audioHash } = getChunkHashes(chunk, config);
    await api.invalidateChunk({
      audioHash,
      dramatistHash: ttsOnly || chunk.narrationOnly ? undefined : dramatistHash
    });
    setChunks((prev) =>
      prev.map((c, i) =>
        i === chunkIndex
          ? {
              ...c,
              status: 'idle',
              dramatistText: ttsOnly ? c.dramatistText : undefined,
              audioPath: undefined
            }
          : c
      )
    );
    playChunk(chunkIndex);
  };

  // Refresh Section from Google Doc
  const handleRefreshChunk = async (chunkIndex: number) => {
    const chunk = chunks[chunkIndex];
    if (!chunk) return;

    if (!currentDoc || !hasGoogleDoc) {
      const { dramatistHash, audioHash } = getChunkHashes(chunk, config);
      await api.invalidateChunk({ audioHash, dramatistHash });
      setChunks((prev) =>
        prev.map((c, i) =>
          i === chunkIndex ? { ...c, status: 'idle', dramatistText: undefined, audioPath: undefined } : c
        )
      );
      return;
    }

    const currentAuth = await checkAuthStatus();
    if (!currentAuth.isAuthenticated) {
      showError(
        new Error('Google Drive connection is required to refresh this section from Google Docs. Please sign in to Google Drive to reconnect.'),
        () => handleRefreshChunk(chunkIndex)
      );
      return;
    }

    setIsRefreshing(true);
    try {
      const res = await api.getDoc(currentDoc.id);
      const updatedDoc = buildImportedDocument(res, currentDoc.title, currentDoc.ignoreFormatting);

      const oldHashes = getChunkHashes(chunk, config);
      await api.invalidateChunk({ audioHash: oldHashes.audioHash, dramatistHash: oldHashes.dramatistHash });

      updatedDoc.chunks = await refreshChunksCacheStatus(updatedDoc.chunks, config);
      setCurrentDoc(updatedDoc);
      setChunks(updatedDoc.chunks);
      await api.saveLastDocument(updatedDoc);
    } catch (e: any) {
      if (
        e?.message?.includes('AUTH_EXPIRED') ||
        e?.message?.includes('NOT_AUTHENTICATED') ||
        e?.message?.includes('invalid_grant')
      ) {
        await checkAuthStatus();
        showError(e, () => handleRefreshChunk(chunkIndex));
      } else {
        showError(e, () => handleRefreshChunk(chunkIndex));
      }
    } finally {
      setIsRefreshing(false);
    }
  };

  // Lookahead Pre-buffering (only active when playing with autoAdvance on)
  const triggerLookaheadBuffering = async (currentIdx: number) => {
    const runId = ++lookaheadRunIdRef.current;

    if (!autoAdvance) {
      setLookaheadReady(false);
      setIsLookaheadBuffering(false);
      return;
    }

    const effectiveTier = config.apiKeyTier === 'auto'
      ? (config.detectedTier === 'paid' ? 'paid' : 'free')
      : config.apiKeyTier;

    const configuredDepth = config.lookaheadChunks || 1;
    // Clamp lookahead to 1 on Free Tier, and cap at 2 on Tier 1 Paid to prevent RPM/TPM bursts
    const depth =
      effectiveTier === 'free'
        ? Math.min(1, configuredDepth)
        : Math.min(2, configuredDepth);

    // Brief settle delay before starting background buffering so rapid skips don't fire wasted calls
    await new Promise((r) => setTimeout(r, 1500));
    if (runId !== lookaheadRunIdRef.current || cancelGenerationRef.current || !autoAdvance) {
      return;
    }

    for (let offset = 1; offset <= depth; offset++) {
      if (runId !== lookaheadRunIdRef.current || cancelGenerationRef.current || !autoAdvance) break;
      const targetIdx = currentIdx + offset;
      if (targetIdx >= chunks.length) {
        break;
      }

      const nextChunk = chunks[targetIdx];
      const { audioHash } = getChunkHashes(nextChunk, config);
      const alreadyCached = await api.hasAudio(audioHash);

      if (alreadyCached) {
        if (offset === 1) setLookaheadReady(true);
        continue;
      }

      // Quiet background pre-generation of chunk targetIdx (paced in main process)
      setIsLookaheadBuffering(true);
      try {
        await ensureChunkAudio(targetIdx, true);
        if (runId === lookaheadRunIdRef.current && offset === 1) {
          setLookaheadReady(true);
        }
      } catch (e) {
        console.warn(`Lookahead buffering error for chunk ${targetIdx}:`, e);
        break; // Stop buffering further on error
      } finally {
        setIsLookaheadBuffering(false);
      }
    }
  };

  // Stop all active batch pre-processing immediately, preserving sections already cached
  const handleStopBatchProcess = () => {
    batchRunIdRef.current++;
    batchAbortRef.current?.abort();
    batchAbortRef.current = null;
    cancelGenerationRef.current = true;
    setChunks((prev) =>
      prev.map((c) =>
        c.status.startsWith('generating')
          ? { ...c, status: c.audioPath ? 'cached' : 'idle' }
          : c
      )
    );
    setBatchState((prev) => {
      if (!prev.isRunning) return prev;
      const ready = prev.completedCount + prev.skippedCount;
      return {
        ...prev,
        isRunning: false,
        currentChunkIndex: null,
        queuedIndices: [],
        waitingSeconds: 0,
        waitingReason: null,
        stoppedByUser: true,
        statusMessage: `Batch stopped (${ready}/${prev.totalCount} ready).`
      };
    });
  };

  // Batch pre-process selected sections sequentially with adaptive multi-timeframe pacing
  const handleStartBatchProcess = async (chunkIndices: number[]) => {
    const currentChunks = chunksRef.current;
    const sortedIndices = Array.from(new Set(chunkIndices))
      .filter((i) => i >= 0 && i < currentChunks.length)
      .sort((a, b) => a - b);

    if (sortedIndices.length === 0) return;

    // Abort any previous batch before starting a new one
    batchAbortRef.current?.abort();
    const abortController = new AbortController();
    batchAbortRef.current = abortController;
    const runId = ++batchRunIdRef.current;
    cancelGenerationRef.current = false;

    const effectiveTier: 'free' | 'paid' =
      config.apiKeyTier === 'auto'
        ? config.detectedTier === 'paid'
          ? 'paid'
          : 'free'
        : config.apiKeyTier || 'free';

    if (
      !batchPacerRef.current ||
      batchPacerRef.current.getTier() !== effectiveTier
    ) {
      batchPacerRef.current = new BatchUsagePacer({
        tier: effectiveTier,
        modelId: config.ttsModel
      });
    }
    const pacer = batchPacerRef.current;

    let completedCount = 0;
    let skippedCount = 0;
    let failedCount = 0;
    let remainingQueue = [...sortedIndices];

    setBatchState({
      isRunning: true,
      totalCount: sortedIndices.length,
      completedCount: 0,
      skippedCount: 0,
      failedCount: 0,
      currentChunkIndex: null,
      queuedIndices: remainingQueue,
      waitingSeconds: 0,
      waitingReason: null,
      statusMessage: null,
      stoppedByUser: false
    });

    for (const idx of sortedIndices) {
      if (runId !== batchRunIdRef.current || abortController.signal.aborted) {
        return;
      }

      const chunk = chunksRef.current[idx];
      if (!chunk) {
        remainingQueue = remainingQueue.filter((q) => q !== idx);
        continue;
      }

      const { audioHash } = getChunkHashes(chunk, config);
      const alreadyCached = await api.hasAudio(audioHash);

      if (runId !== batchRunIdRef.current || abortController.signal.aborted) {
        return;
      }

      if (alreadyCached) {
        skippedCount += 1;
        remainingQueue = remainingQueue.filter((q) => q !== idx);
        setChunks((prev) =>
          prev.map((c, i) => (i === idx && c.status !== 'cached' ? { ...c, status: 'cached' } : c))
        );
        setBatchState((prev) => ({
          ...prev,
          skippedCount,
          queuedIndices: remainingQueue
        }));
        continue;
      }

      // Check RPM / TPM / 24h soft RPD allowances before firing the next API request
      const waitDecision = pacer.getNextWait(chunk.charCount);
      if (waitDecision.dailyLimitReached) {
        setBatchState({
          isRunning: false,
          totalCount: sortedIndices.length,
          completedCount,
          skippedCount,
          failedCount,
          currentChunkIndex: null,
          queuedIndices: [],
          waitingSeconds: 0,
          waitingReason: null,
          stoppedByUser: false,
          statusMessage: `Paused for daily safety cap (${completedCount + skippedCount}/${sortedIndices.length} ready). ${waitDecision.reason}`
        });
        return;
      }

      if (waitDecision.waitMs > 0) {
        const continued = await sleepCancellable(
          waitDecision.waitMs,
          abortController.signal,
          (remainingSeconds) => {
            if (runId !== batchRunIdRef.current) return;
            setBatchState((prev) => ({
              ...prev,
              currentChunkIndex: idx,
              waitingSeconds: remainingSeconds,
              waitingReason: waitDecision.reason
            }));
          }
        );
        if (!continued || runId !== batchRunIdRef.current || abortController.signal.aborted) {
          return;
        }
      }

      setBatchState((prev) => ({
        ...prev,
        currentChunkIndex: idx,
        waitingSeconds: 0,
        waitingReason: null
      }));

      let processed = false;
      for (let attempt = 0; attempt <= 2; attempt++) {
        if (runId !== batchRunIdRef.current || abortController.signal.aborted) {
          return;
        }

        try {
          await ensureChunkAudio(idx, true);
          pacer.recordRequest(chunk.charCount);
          completedCount += 1;
          remainingQueue = remainingQueue.filter((q) => q !== idx);
          setBatchState((prev) => ({
            ...prev,
            completedCount,
            queuedIndices: remainingQueue,
            waitingSeconds: 0,
            waitingReason: null
          }));
          processed = true;
          break;
        } catch (err: any) {
          if (
            runId !== batchRunIdRef.current ||
            abortController.signal.aborted ||
            err?.message === 'cancelled'
          ) {
            return;
          }

          const handling = pacer.handleApiError(err, attempt);
          if (handling.action === 'retry_after_wait') {
            const continued = await sleepCancellable(
              handling.waitMs,
              abortController.signal,
              (remainingSeconds) => {
                if (runId !== batchRunIdRef.current) return;
                setBatchState((prev) => ({
                  ...prev,
                  currentChunkIndex: idx,
                  waitingSeconds: remainingSeconds,
                  waitingReason: handling.reason
                }));
              }
            );
            if (!continued || runId !== batchRunIdRef.current || abortController.signal.aborted) {
              return;
            }
            setBatchState((prev) => ({
              ...prev,
              waitingSeconds: 0,
              waitingReason: null
            }));
            continue;
          }

          if (handling.action === 'stop_daily' || handling.action === 'stop_fatal') {
            setChunks((prev) =>
              prev.map((c, i) =>
                i === idx ? { ...c, status: 'error', error: err?.message } : c
              )
            );
            setBatchState({
              isRunning: false,
              totalCount: sortedIndices.length,
              completedCount,
              skippedCount,
              failedCount: failedCount + 1,
              currentChunkIndex: null,
              queuedIndices: [],
              waitingSeconds: 0,
              waitingReason: null,
              stoppedByUser: false,
              statusMessage: `Batch stopped (${completedCount + skippedCount}/${sortedIndices.length} ready): ${handling.message}`
            });
            showError(err);
            return;
          }

          // Non-fatal single-chunk error: record failure and continue remaining sections
          failedCount += 1;
          remainingQueue = remainingQueue.filter((q) => q !== idx);
          setChunks((prev) =>
            prev.map((c, i) =>
              i === idx ? { ...c, status: 'error', error: err?.message } : c
            )
          );
          setBatchState((prev) => ({
            ...prev,
            failedCount,
            queuedIndices: remainingQueue
          }));
          processed = true;
          break;
        }
      }

      if (!processed && runId === batchRunIdRef.current && !abortController.signal.aborted) {
        failedCount += 1;
        remainingQueue = remainingQueue.filter((q) => q !== idx);
        setBatchState((prev) => ({
          ...prev,
          failedCount,
          queuedIndices: remainingQueue
        }));
      }
    }

    if (runId === batchRunIdRef.current && !abortController.signal.aborted) {
      const ready = completedCount + skippedCount;
      const summary =
        failedCount > 0
          ? `Batch complete: ${ready}/${sortedIndices.length} ready, ${failedCount} failed.`
          : `Batch complete: ${ready}/${sortedIndices.length} ready for playback.`;
      setBatchState({
        isRunning: false,
        totalCount: sortedIndices.length,
        completedCount,
        skippedCount,
        failedCount,
        currentChunkIndex: null,
        queuedIndices: [],
        waitingSeconds: 0,
        waitingReason: null,
        stoppedByUser: false,
        statusMessage: summary
      });
    }
  };

  // Play a specific chunk
  const playChunk = async (chunkIndex: number) => {
    if (chunkIndex < 0 || chunkIndex >= chunks.length) return;
    cancelGenerationRef.current = false;
    lookaheadRunIdRef.current++;
    setActiveChunkIndex(chunkIndex);
    setPlayingChunkIndex(chunkIndex);
    setLookaheadReady(false);
    setIsLoading(true);

    try {
      const audioUrl = await ensureChunkAudio(chunkIndex, false);
      if (!audioUrl) return;
      if (audioRef.current) {
        if (audioRef.current.src !== audioUrl) {
          audioRef.current.src = audioUrl;
        }
        audioRef.current.playbackRate = playbackSpeed;
        await audioRef.current.play();
        setIsPlaying(true);
      }

      // Only trigger lookahead pre-buffering if autoAdvance is enabled!
      if (autoAdvance) {
        triggerLookaheadBuffering(chunkIndex);
      }
    } catch (err: any) {
      if (err.message === 'cancelled') {
        console.log('Audio generation cancelled.');
        return;
      }
      console.error('Audio playback error:', err);
      showError(err, () => playChunk(chunkIndex));
      setChunks((prev) =>
        prev.map((c, i) => (i === chunkIndex ? { ...c, status: 'error', error: err.message } : c))
      );
    } finally {
      setIsLoading(false);
    }
  };

  // Select a chunk for inspection/reading without playing or generating audio
  const selectChunk = (chunkIndex: number) => {
    if (chunkIndex < 0 || chunkIndex >= chunks.length) return;
    setActiveChunkIndex(chunkIndex);
    if (!isPlaying) {
      setCurrentTime(0);
      setDuration(0);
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
      if (playingChunkIndex === activeChunkIndex && audioRef.current && audioRef.current.src) {
        audioRef.current.play();
        setIsPlaying(true);
        if (autoAdvance) {
          triggerLookaheadBuffering(activeChunkIndex);
        }
      } else {
        playChunk(activeChunkIndex);
      }
    }
  };

  // Audio element events
  const handleTimeUpdate = () => {
    if (audioRef.current) {
      setCurrentTime(audioRef.current.currentTime);
      const dur = audioRef.current.duration;
      if (Number.isFinite(dur) && dur > 0 && (!Number.isFinite(duration) || duration === 0)) {
        setDuration(dur);
      }
    }
  };

  const handleLoadedMetadata = () => {
    if (audioRef.current) {
      const dur = audioRef.current.duration;
      if (Number.isFinite(dur) && dur > 0) {
        setDuration(dur);
      }
    }
  };

  const handleDurationChange = () => {
    if (audioRef.current) {
      const dur = audioRef.current.duration;
      if (Number.isFinite(dur) && dur > 0) {
        setDuration(dur);
      }
    }
  };

  const handleAudioEnded = () => {
    setIsPlaying(false);
    const currentIdx = playingChunkIndex !== null ? playingChunkIndex : activeChunkIndex;
    if (autoAdvance && currentIdx + 1 < chunks.length) {
      playChunk(currentIdx + 1);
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
    const currentIdx = isPlaying && playingChunkIndex !== null ? playingChunkIndex : activeChunkIndex;
    if (currentIdx > 0) {
      const prevIdx = currentIdx - 1;
      if (isPlaying) {
        playChunk(prevIdx);
      } else {
        selectChunk(prevIdx);
      }
    }
  };

  const handleNextChunk = () => {
    const currentIdx = isPlaying && playingChunkIndex !== null ? playingChunkIndex : activeChunkIndex;
    if (currentIdx + 1 < chunks.length) {
      const nextIdx = currentIdx + 1;
      if (isPlaying) {
        playChunk(nextIdx);
      } else {
        selectChunk(nextIdx);
      }
    }
  };

  const handleChangeSpeed = (newSpeed: number) => {
    setPlaybackSpeed(newSpeed);
    if (audioRef.current) {
      audioRef.current.playbackRate = newSpeed;
    }
    api.saveConfig({ playbackSpeed: newSpeed });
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
    api.saveConfig({ autoAdvance: nextVal });
  };

  // Google OAuth Login & Reset
  const handleGoogleLogin = async (onSuccess?: () => void) => {
    setIsLoggingIn(true);
    try {
      await executeGoogleLogin({
        startAuthLogin: () => api.startAuthLogin(),
        checkAuthStatus,
        showError,
        onSuccess
      });
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleResetGoogleAuth = async () => {
    try {
      await api.resetAuth();
      await checkAuthStatus();
    } catch (e: any) {
      showError(`Failed to reset Google authorization: ${e.message}`);
    }
  };

  // Voice Casting Callbacks
  const handleAutoCast = () => {
    if (!currentDoc || voices.length === 0) return;
    const assignments: Record<string, string> = {};
    const available = voices.filter((v) => v.id !== config.narratorVoice);

    // Prioritize main characters with highest dialogue frequency
    const sortedChars = [...currentDoc.characters].sort((a, b) => {
      const countA = characterFrequencies[a] || 0;
      const countB = characterFrequencies[b] || 0;
      if (countB !== countA) return countB - countA;
      return a.localeCompare(b);
    });

    sortedChars.forEach((char, idx) => {
      const voice = available[idx % available.length] || voices[0];
      assignments[char] = voice.id;
    });

    const updatedConfig = { ...config, voiceAssignments: assignments };
    setConfig(updatedConfig);
    api.saveConfig({ voiceAssignments: assignments });
  };

  const handleAssignVoice = (char: string, voice: string, displayName?: string) => {
    const updatedAssignments = { ...config.voiceAssignments, [char]: voice };
    const updatedLabels = displayName
      ? { ...(config.voiceLabels || {}), [voice]: displayName }
      : config.voiceLabels;
    setConfig((prev) => ({
      ...prev,
      voiceAssignments: updatedAssignments,
      ...(updatedLabels ? { voiceLabels: updatedLabels } : {})
    }));
    api.saveConfig({
      voiceAssignments: updatedAssignments,
      ...(updatedLabels ? { voiceLabels: updatedLabels } : {})
    });
  };

  const handleChangeNarratorVoice = (voice: string, displayName?: string) => {
    const updatedLabels = displayName
      ? { ...(config.voiceLabels || {}), [voice]: displayName }
      : config.voiceLabels;
    setConfig((prev) => ({
      ...prev,
      narratorVoice: voice,
      ...(updatedLabels ? { voiceLabels: updatedLabels } : {})
    }));
    api.saveConfig({
      narratorVoice: voice,
      ...(updatedLabels ? { voiceLabels: updatedLabels } : {})
    });
  };

  const handleToggleSingleNarratorMode = () => {
    const nextVal = !config.singleNarratorMode;
    setConfig({ ...config, singleNarratorMode: nextVal });
    api.saveConfig({ singleNarratorMode: nextVal });
  };

  return (
    <div className="h-screen w-screen flex flex-col bg-script-bg text-script-text overflow-hidden select-none">
      {/* Hidden Audio Element */}
      <audio
        ref={audioRef}
        onTimeUpdate={handleTimeUpdate}
        onLoadedMetadata={handleLoadedMetadata}
        onDurationChange={handleDurationChange}
        onEnded={handleAudioEnded}
      />

      {/* Header */}
      <Header
        scriptTitle={currentDoc?.title || ''}
        isRefreshing={isRefreshing}
        onRefresh={handleRefreshDoc}
        onCleanOutline={api.cleanOutline && !currentDoc?.ignoreFormatting ? () => setIsOutlineCleanDialogOpen(true) : undefined}
        onExportScreenplay={() => setIsScreenplayExportDialogOpen(true)}
        isExportingScreenplay={isExportingScreenplay}
        screenplayExportSuccess={screenplayExportSuccess}
        onOpenDriveModal={() => setIsDriveModalOpen(true)}
        onOpenLocalDocument={() => setIsLocalDocumentOpen(true)}
        onOpenCastModal={() => setIsCastModalOpen(true)}
        onOpenSettingsModal={() => setIsSettingsModalOpen(true)}
        onLoadSample={() => loadSampleScript()}
        isAuthenticated={authStatus.isAuthenticated}
        onLogin={() => handleGoogleLogin()}
        isLoggingIn={isLoggingIn}
        hasGoogleDoc={hasGoogleDoc}
        narrationOnly={currentDoc?.ignoreFormatting}
        hasDocument={!!currentDoc}
        showCostEstimates={config.showCostEstimates ?? true}
        totalCostFormatted={documentCost?.formatted}
        totalCostTooltip={
          documentCost
            ? `Est. total: ${documentCost.formatted} (Dramatist: ${documentCost.currencySymbol}${documentCost.llm.toFixed(4)}, TTS: ${documentCost.currencySymbol}${documentCost.tts.toFixed(4)})`
            : undefined
        }
      />

      {/* Main Two-Pane View */}
      <div className="flex-1 flex overflow-hidden">
        {/* Left: Scene Outline & Chunk Status */}
        <SceneSidebar
          chunks={chunks}
          audioRuntime={desktopAudio?.getAudioDurations ? audioRuntime : undefined}
          isCheckingAudio={isCheckingAudio}
          isExportingAudio={isExportingAudio}
          onExportAudio={desktopAudio?.exportAudio ? handleExportAudio : undefined}
          ignoreFormatting={currentDoc?.ignoreFormatting}
          activeChunkIndex={activeChunkIndex}
          playingChunkIndex={playingChunkIndex}
          isPlaying={isPlaying}
          onSelectChunk={selectChunk}
          onPlayChunk={playChunk}
          onRedoChunk={handleRedoChunk}
          onRefreshChunk={currentDoc?.source === 'local' ? undefined : handleRefreshChunk}
          onCancelChunk={handleCancelGeneration}
          batchState={batchState}
          onStartBatchProcess={handleStartBatchProcess}
          onStopBatchProcess={handleStopBatchProcess}
          onDismissBatchStatus={() => setBatchState(INITIAL_BATCH_STATE)}
          showCostEstimates={config.showCostEstimates ?? true}
          totalCostFormatted={documentCost?.formatted}
          totalCostTooltip={
            documentCost
              ? `Est. total: ${documentCost.formatted} (Dramatist: ${documentCost.currencySymbol}${documentCost.llm.toFixed(4)}, TTS: ${documentCost.currencySymbol}${documentCost.tts.toFixed(4)})`
              : undefined
          }
        />

        {/* Center: Script Reader */}
        <ScriptReader
          chunks={chunks}
          activeChunkIndex={activeChunkIndex}
          playingChunkIndex={playingChunkIndex}
          isPlaying={isPlaying}
          onSelectChunk={selectChunk}
          onPlayChunk={playChunk}
          onRedoChunk={handleRedoChunk}
          onRefreshChunk={currentDoc?.source === 'local' ? undefined : handleRefreshChunk}
          onCancelChunk={handleCancelGeneration}
          showDramatizedView={showDramatizedView}
          onToggleDramatizedView={() => setShowDramatizedView(!showDramatizedView)}
          showCostEstimates={config.showCostEstimates ?? true}
          costCurrency={config.costCurrency || 'GBP'}
          dramatistModel={currentDoc?.ignoreFormatting ? 'bypass' : config.dramatistModel}
          narrationOnly={currentDoc?.ignoreFormatting}
          dramatistThinkingLevel={config.dramatistThinkingLevel}
          livePrices={livePrices}
          ttsModel={config.ttsModel}
        />
      </div>

      {/* Persistent Audio Player Bar */}
      <AudioPlayerBar
        currentChunk={
          (isPlaying && playingChunkIndex !== null
            ? chunks[playingChunkIndex]
            : chunks[activeChunkIndex]) || null
        }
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
        onCancel={() => handleCancelGeneration()}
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
      {isOutlineCleanDialogOpen && currentDoc && (
        <OutlineCleanDialog
          docId={currentDoc.id}
          title={currentDoc.title}
          onClose={() => setIsOutlineCleanDialogOpen(false)}
        />
      )}

      {isScreenplayExportDialogOpen && (
        <ScreenplayExportDialog
          initialAuthor={currentDoc?.author || getOpeningAuthorCredit(currentDoc?.scenes[0]?.elements ?? [])}
          onCancel={() => setIsScreenplayExportDialogOpen(false)}
          onExport={(format, omitWriterDetails, author) => {
            setIsScreenplayExportDialogOpen(false);
            void handleExportScreenplay(format, omitWriterDetails, author);
          }}
        />
      )}

      {isLocalDocumentOpen && (
        <LocalDocumentDialog
          isScreenplay={importAsScreenplay}
          onScreenplayChange={setDocumentImportMode}
          onLoad={loadLocalDocument}
          onClose={() => setIsLocalDocumentOpen(false)}
        />
      )}

      <DrivePickerModal
        isOpen={isDriveModalOpen}
        onClose={() => setIsDriveModalOpen(false)}
        onLoadDocId={loadGoogleDoc}
        isScreenplay={importAsScreenplay}
        onScreenplayChange={setDocumentImportMode}
        isAuthenticated={authStatus.isAuthenticated}
        onLogin={() => handleGoogleLogin()}
        onResetAuth={handleResetGoogleAuth}
        recentDocs={recentDocs}
      />

      <VoiceCastingModal
        isOpen={isCastModalOpen}
        onClose={() => setIsCastModalOpen(false)}
        characters={currentDoc?.characters || []}
        characterFrequencies={characterFrequencies}
        voices={voices}
        customVoices={config.customVoices || []}
        onVoicesChanged={async () => {
          const cfg = await api.getConfig();
          setConfig(cfg);
          await loadVoices();
        }}
        narratorVoice={config.narratorVoice}
        onChangeNarratorVoice={handleChangeNarratorVoice}
        voiceAssignments={config.voiceAssignments}
        voiceLabels={config.voiceLabels}
        onAssignVoice={handleAssignVoice}
        onAutoCast={handleAutoCast}
        singleNarratorMode={!!currentDoc?.ignoreFormatting || config.singleNarratorMode}
        narrationOnly={currentDoc?.ignoreFormatting}
        onToggleSingleNarratorMode={handleToggleSingleNarratorMode}
        baseLanguage={config.baseLanguage}
        sampleText={config.voicePreviewSampleText}
        onChangeSampleText={(text) => {
          setConfig((prev) => ({ ...prev, voicePreviewSampleText: text }));
          api.saveConfig({ voicePreviewSampleText: text });
        }}
        characterSearchTerms={config.characterSearchTerms}
        onChangeCharacterSearchTerm={(castKey, term) => {
          setConfig((prev) => {
            const nextTerms = { ...(prev.characterSearchTerms || {}), [castKey]: term };
            if (!term.trim()) {
              delete nextTerms[castKey];
            }
            api.saveConfig({ characterSearchTerms: nextTerms });
            return { ...prev, characterSearchTerms: nextTerms };
          });
        }}
        linkCharacterSearchTerms={config.linkCharacterSearchTerms ?? true}
        onToggleLinkCharacterSearchTerms={(linked) => {
          setConfig((prev) => ({ ...prev, linkCharacterSearchTerms: linked }));
          api.saveConfig({ linkCharacterSearchTerms: linked });
        }}
      />

      {isSetupOpen && (
        <SetupDialog
          config={config}
          authStatus={authStatus}
          refreshAuth={checkAuthStatus}
          saveConfig={async (updates) => {
            const saved = await api.saveConfig(updates);
            setConfig(saved);
            if (updates.geminiApiKey) void loadVoices();
          }}
          onClose={() => setIsSetupOpen(false)}
        />
      )}

      <SettingsModal
        isOpen={isSettingsModalOpen}
        onClose={() => setIsSettingsModalOpen(false)}
        onOpenSetup={() => {
          setIsSettingsModalOpen(false);
          setIsSetupOpen(true);
        }}
        config={config}
        onSaveConfig={async (updates) => {
          const saved = await api.saveConfig(updates);
          setConfig(saved);
          await loadVoices();
        }}
        authStatus={authStatus}
        onPickCredentials={async () => {
          await api.pickCredentialsFile();
          checkAuthStatus();
        }}
        onLogin={() => handleGoogleLogin()}
        onResetAuth={handleResetGoogleAuth}
        pricingStatus={pricingStatus}
        onRefreshPricing={() => loadPricing(true)}
        onClearCache={async () => {
          await api.clearCache();
          if (chunks.length > 0) {
            const updated = await refreshChunksCacheStatus(chunks, config);
            setChunks(updated);
          }
        }}
        onVoicesChanged={async () => {
          const cfg = await api.getConfig();
          setConfig(cfg);
          await loadVoices();
        }}
      />

      <ApiErrorModal
        isOpen={isErrorModalOpen}
        error={activeError}
        onClose={() => setIsErrorModalOpen(false)}
        onOpenSettings={() => setIsSettingsModalOpen(true)}
        onRetry={retryAction}
        onConnectGoogle={() => handleGoogleLogin(retryAction)}
      />
    </div>
  );
};

export default App;
