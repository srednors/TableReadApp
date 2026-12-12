import React, { useState, useMemo, useEffect, useRef, useCallback } from 'react';
import {
  X,
  Users,
  Wand2,
  Mic,
  ArrowDownWideNarrow,
  ArrowDownAZ,
  MessageSquareQuote,
  RotateCcw,
  Search,
  ArrowRightToLine,
  Link2,
  Link2Off,
  Loader2,
  Sparkles,
  Volume2,
  Upload,
  FileAudio,
  Pencil,
  Trash2,
  History,
  Undo2,
  Copy,
  Check,
  Cloud,
  ShieldCheck
} from 'lucide-react';
import { VoiceOption, CustomVoice } from '../types/screenplay';
import { DEFAULT_VOICE_PREVIEW_TEXT, TTS_LANGUAGE_OPTIONS } from '../../shared/constants';
import { VoicePreviewButton } from './VoicePreviewButton';
import { bridge } from '../services/desktopBridge';

const api =
  typeof window !== 'undefined' && (window as any).desktopAPI
    ? (window as any).desktopAPI
    : bridge;

export const NARRATOR_CAST_KEY = '__NARRATOR__';

const ENGLISH_CONSENT_PHRASE =
  'I am the owner of this voice and I consent to Google using this voice to create a synthetic voice model.';

interface VoiceCastingModalProps {
  isOpen: boolean;
  onClose: () => void;
  characters: string[];
  characterFrequencies?: Record<string, number>;
  voices: VoiceOption[];
  customVoices?: CustomVoice[];
  onVoicesChanged?: () => Promise<void>;
  narratorVoice: string;
  onChangeNarratorVoice: (voiceId: string, displayName?: string) => void;
  voiceAssignments: Record<string, string>;
  voiceLabels?: Record<string, string>;
  onAssignVoice: (char: string, voiceId: string, displayName?: string) => void;
  onAutoCast: () => void;
  singleNarratorMode: boolean;
  narrationOnly?: boolean;
  onToggleSingleNarratorMode: () => void;
  baseLanguage?: string;
  sampleText?: string;
  onChangeSampleText?: (text: string) => void;
  characterSearchTerms?: Record<string, string>;
  onChangeCharacterSearchTerm?: (castKey: string, term: string) => void;
  linkCharacterSearchTerms?: boolean;
  onToggleLinkCharacterSearchTerms?: (linked: boolean) => void;
}

export const VoiceCastingModal: React.FC<VoiceCastingModalProps> = ({
  isOpen,
  onClose,
  characters,
  characterFrequencies,
  voices,
  customVoices = [],
  onVoicesChanged,
  narratorVoice,
  onChangeNarratorVoice,
  voiceAssignments,
  voiceLabels = {},
  onAssignVoice,
  onAutoCast,
  singleNarratorMode,
  narrationOnly,
  onToggleSingleNarratorMode,
  baseLanguage,
  sampleText,
  onChangeSampleText,
  characterSearchTerms = {},
  onChangeCharacterSearchTerm,
  linkCharacterSearchTerms = true,
  onToggleLinkCharacterSearchTerms
}) => {
  const [sortBy, setSortBy] = useState<'frequency' | 'alphabetical'>('frequency');
  const [leftTab, setLeftTab] = useState<'browse' | 'design' | 'replicate'>('browse');
  const [localSampleText, setLocalSampleText] = useState(
    sampleText !== undefined ? sampleText : DEFAULT_VOICE_PREVIEW_TEXT
  );

  // Active cast member on the right column
  const [activeCastKey, setActiveCastKey] = useState<string>(NARRATOR_CAST_KEY);

  // Left-column search & filters
  const [searchQuery, setSearchQuery] = useState('');
  const [genderFilter, setGenderFilter] = useState('');
  const [languageFilter, setLanguageFilter] = useState('');
  const [typeFilter, setTypeFilter] = useState('');

  // Search results & pagination
  const [searchResults, setSearchResults] = useState<VoiceOption[]>([]);
  const [nextPageToken, setNextPageToken] = useState<string | undefined>(undefined);
  const [searchSource, setSearchSource] = useState<'api' | 'fallback'>('fallback');
  const [searchError, setSearchError] = useState<string | null>(null);
  const [isSearching, setIsSearching] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);

  // Currently selected / last played voice in the left column
  const [activeVoice, setActiveVoice] = useState<VoiceOption | null>(null);

  // Local toggle fallback if parent doesn't supply one
  const [localLinked, setLocalLinked] = useState<boolean>(linkCharacterSearchTerms);
  const isLinked = onToggleLinkCharacterSearchTerms ? linkCharacterSearchTerms : localLinked;

  // Design / Remix Voice state
  const [editingCustomVoiceId, setEditingCustomVoiceId] = useState<string | null>(null);
  const [remixSourceVoice, setRemixSourceVoice] = useState<VoiceOption | null>(null);
  const [designName, setDesignName] = useState('');
  const [designGender, setDesignGender] = useState<'neutral' | 'male' | 'female'>('neutral');
  const [designLanguage, setDesignLanguage] = useState(baseLanguage || 'en-GB');
  const [designPrompt, setDesignPrompt] = useState('');
  const [designError, setDesignError] = useState<string | null>(null);
  const [isSavingDesign, setIsSavingDesign] = useState(false);
  const [designHistory, setDesignHistory] = useState<
    Array<{ prompt: string; languageCode: string; gender: 'neutral' | 'male' | 'female' }>
  >([]);
  const [activeHistoryIdx, setActiveHistoryIdx] = useState(-1);

  // Replicate Voice state
  const [repName, setRepName] = useState('');
  const [repGender, setRepGender] = useState<'neutral' | 'male' | 'female'>('neutral');
  const [repLanguage, setRepLanguage] = useState(baseLanguage || 'en-GB');
  const [repStore, setRepStore] = useState(true);
  const [repSourceAudio, setRepSourceAudio] = useState<{ path: string; name: string } | null>(null);
  const [repConsentAudio, setRepConsentAudio] = useState<{ path: string; name: string } | null>(null);
  const [repError, setRepError] = useState<string | null>(null);
  const [isReplicating, setIsReplicating] = useState(false);
  const [copiedConsent, setCopiedConsent] = useState(false);

  const searchRequestIdRef = useRef(0);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const getCharCount = useCallback(
    (name: string): number => {
      if (characterFrequencies?.[name] !== undefined) return characterFrequencies[name];
      const lower = name.toLowerCase();
      for (const [k, v] of Object.entries(characterFrequencies || {})) {
        if (k.toLowerCase() === lower) return v;
      }
      return 0;
    },
    [characterFrequencies]
  );

  const sortedCharacters = useMemo(() => {
    const list = [...characters];
    if (sortBy === 'frequency') {
      return list.sort((a, b) => {
        const countA = getCharCount(a);
        const countB = getCharCount(b);
        if (countB !== countA) return countB - countA;
        return a.localeCompare(b);
      });
    }
    return list.sort((a, b) => a.localeCompare(b));
  }, [characters, sortBy, getCharCount]);

  const activeSampleText = localSampleText.trim() || DEFAULT_VOICE_PREVIEW_TEXT;

  const runVoiceSearch = useCallback(
    async (opts: {
      search: string;
      gender: string;
      languageCode: string;
      type: string;
      pageToken?: string;
      append?: boolean;
    }) => {
      const reqId = ++searchRequestIdRef.current;
      if (opts.append) {
        setIsLoadingMore(true);
      } else {
        setIsSearching(true);
      }
      setSearchError(null);

      try {
        const res = await api.searchVoices({
          search: opts.search,
          gender: opts.gender,
          languageCode: opts.languageCode,
          type: opts.type,
          pageSize: 60,
          pageToken: opts.pageToken
        });
        if (reqId !== searchRequestIdRef.current) return;
        const incoming = res?.voices || [];
        setSearchResults((prev) => (opts.append ? [...prev, ...incoming] : incoming));
        setNextPageToken(res?.nextPageToken);
        setSearchSource(res?.source || 'fallback');
        setSearchError(res?.error || null);
      } catch (err: any) {
        if (reqId !== searchRequestIdRef.current) return;
        setSearchSource('fallback');
        setSearchError(err?.message || 'Voice search failed');
      } finally {
        if (reqId === searchRequestIdRef.current) {
          setIsSearching(false);
          setIsLoadingMore(false);
        }
      }
    },
    []
  );

  // Sync state when modal opens
  useEffect(() => {
    if (!isOpen) return;
    setLocalSampleText(sampleText !== undefined ? sampleText : DEFAULT_VOICE_PREVIEW_TEXT);
    setLocalLinked(linkCharacterSearchTerms);

    const initialCastKey = NARRATOR_CAST_KEY;
    setActiveCastKey(initialCastKey);

    const initialSearch = linkCharacterSearchTerms
      ? characterSearchTerms[initialCastKey] || ''
      : searchQuery;
    if (linkCharacterSearchTerms) {
      setSearchQuery(initialSearch);
    }

    runVoiceSearch({
      search: initialSearch,
      gender: genderFilter,
      languageCode: languageFilter,
      type: typeFilter
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  // Debounced search whenever query or filters change while open
  useEffect(() => {
    if (!isOpen) return;
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => {
      runVoiceSearch({
        search: searchQuery,
        gender: genderFilter,
        languageCode: languageFilter,
        type: typeFilter
      });
    }, 300);
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, [isOpen, searchQuery, genderFilter, languageFilter, typeFilter, runVoiceSearch]);

  const handleSampleTextChange = (val: string) => {
    setLocalSampleText(val);
    if (onChangeSampleText) {
      onChangeSampleText(val);
    }
  };

  const handleSelectCastMember = (castKey: string) => {
    setActiveCastKey(castKey);
    // Only load the character's saved search description if the link toggle is ON
    if (isLinked) {
      const savedTerm = characterSearchTerms[castKey] || '';
      setSearchQuery(savedTerm);
    }
  };

  const handleSearchInputChange = (val: string) => {
    setSearchQuery(val);
    // Only associate/save the search description to the active character if the link toggle is ON
    if (isLinked && activeCastKey && onChangeCharacterSearchTerm) {
      onChangeCharacterSearchTerm(activeCastKey, val);
    }
  };

  const handleToggleLink = () => {
    const next = !isLinked;
    setLocalLinked(next);
    if (onToggleLinkCharacterSearchTerms) {
      onToggleLinkCharacterSearchTerms(next);
    }
    // If turning ON, load the currently active character's saved search term if one exists
    if (next && activeCastKey) {
      const saved = characterSearchTerms[activeCastKey];
      if (saved !== undefined) {
        setSearchQuery(saved);
      }
    }
  };

  const handlePullVoiceToCast = (castKey: string) => {
    if (!activeVoice) return;
    if (castKey === NARRATOR_CAST_KEY) {
      onChangeNarratorVoice(activeVoice.id, activeVoice.name);
    } else {
      onAssignVoice(castKey, activeVoice.id, activeVoice.name);
    }
  };

  const startRemixVoice = (v: VoiceOption) => {
    setEditingCustomVoiceId(null);
    setRemixSourceVoice(v);
    setDesignName(`${v.name} (Remix)`);
    setDesignGender(v.gender || 'neutral');
    setDesignLanguage(v.languageCode || baseLanguage || 'en-GB');
    setDesignPrompt('');
    setDesignError(null);
    setDesignHistory([]);
    setActiveHistoryIdx(-1);
    setLeftTab('design');
  };

  const startEditCustomVoice = (cv: CustomVoice) => {
    setEditingCustomVoiceId(cv.id);
    setRemixSourceVoice(null);
    setDesignName(cv.name);
    setDesignGender(cv.gender || 'neutral');
    setDesignLanguage(cv.languageCode || baseLanguage || 'en-GB');
    setDesignPrompt(cv.prompt);
    setDesignError(null);
    setDesignHistory([]);
    setActiveHistoryIdx(-1);
    setLeftTab('design');
  };

  const resetDesignForm = () => {
    setEditingCustomVoiceId(null);
    setRemixSourceVoice(null);
    setDesignName('');
    setDesignGender('neutral');
    setDesignLanguage(baseLanguage || 'en-GB');
    setDesignPrompt('');
    setDesignError(null);
    setDesignHistory([]);
    setActiveHistoryIdx(-1);
  };

  const recordDesignHistory = () => {
    const trimmed = designPrompt.trim();
    if (!trimmed) return;
    setDesignHistory((prev) => {
      const last = prev[prev.length - 1];
      if (!last || last.prompt !== trimmed || last.languageCode !== designLanguage || last.gender !== designGender) {
        const next = [...prev, { prompt: trimmed, languageCode: designLanguage, gender: designGender }];
        setActiveHistoryIdx(next.length - 1);
        return next;
      }
      return prev;
    });
  };

  const handleSaveDesign = async (assignToActive: boolean) => {
    if (!designName.trim()) {
      setDesignError('Please enter a name for the voice.');
      return;
    }
    if (!designPrompt.trim()) {
      setDesignError('Please enter a voice description or remix instruction.');
      return;
    }
    setIsSavingDesign(true);
    setDesignError(null);
    try {
      let saved: CustomVoice;
      if (editingCustomVoiceId) {
        saved = await api.updateVoice(editingCustomVoiceId, {
          name: designName.trim(),
          prompt: designPrompt.trim(),
          gender: designGender,
          languageCode: designLanguage
        });
      } else {
        saved = await api.createVoice({
          name: designName.trim(),
          prompt: designPrompt.trim(),
          baseVoice: remixSourceVoice?.id || activeVoice?.id || 'Puck',
          remixFromVoiceId: remixSourceVoice?.id,
          gender: designGender,
          languageCode: designLanguage
        });
      }

      if (onVoicesChanged) {
        await onVoicesChanged();
      }

      const asOption: VoiceOption = {
        id: saved.id,
        name: saved.name,
        gender: saved.gender || 'neutral',
        description: saved.prompt,
        isCustom: true,
        voiceType: saved.voiceType || 'prompted',
        prompt: saved.prompt,
        baseVoice: saved.baseVoice,
        languageCode: saved.languageCode,
        remoteVoiceId: saved.remoteVoiceId
      };
      setActiveVoice(asOption);

      if (assignToActive && activeCastKey) {
        if (activeCastKey === NARRATOR_CAST_KEY) {
          onChangeNarratorVoice(saved.id, saved.name);
        } else {
          onAssignVoice(activeCastKey, saved.id, saved.name);
        }
      }

      resetDesignForm();
    } catch (err: any) {
      setDesignError(err?.message || 'Failed to save custom voice.');
    } finally {
      setIsSavingDesign(false);
    }
  };

  const handleDeleteCustomVoice = async (cv: CustomVoice) => {
    if (!confirm(`Delete custom voice "${cv.name}"?`)) return;
    try {
      await api.deleteVoice(cv.id);
      if (editingCustomVoiceId === cv.id) resetDesignForm();
      if (activeVoice?.id === cv.id) setActiveVoice(null);
      if (onVoicesChanged) await onVoicesChanged();
    } catch (err: any) {
      setDesignError(err?.message || 'Failed to delete voice.');
    }
  };

  const handlePickAudio = async (target: 'source' | 'consent') => {
    try {
      const title =
        target === 'source'
          ? 'Select Reference Voice Audio (10–30s clean speech)'
          : 'Select Consent Recording Audio (same speaker reading consent phrase)';
      const res = await api.pickAudioFile(title);
      if (res?.success && res.filePath) {
        const entry = { path: res.filePath, name: res.fileName || res.filePath };
        if (target === 'source') setRepSourceAudio(entry);
        else setRepConsentAudio(entry);
        setRepError(null);
      }
    } catch (err: any) {
      setRepError(err?.message || 'Failed to open file picker.');
    }
  };

  const handleReplicateSubmit = async (assignToActive: boolean) => {
    if (!repName.trim()) {
      setRepError('Please enter a name for the replicated voice.');
      return;
    }
    if (!repSourceAudio?.path) {
      setRepError('Please select a reference audio clip (10–30s).');
      return;
    }
    if (!repConsentAudio?.path) {
      setRepError('Please select a consent audio recording from the same speaker.');
      return;
    }

    setIsReplicating(true);
    setRepError(null);
    try {
      const created: CustomVoice = await api.replicateVoice({
        name: repName.trim(),
        sourceAudioPath: repSourceAudio.path,
        consentAudioPath: repConsentAudio.path,
        languageCode: repLanguage,
        gender: repGender,
        store: repStore
      });

      if (onVoicesChanged) {
        await onVoicesChanged();
      }

      const asOption: VoiceOption = {
        id: created.id,
        name: created.name,
        gender: created.gender || 'neutral',
        description: created.prompt,
        isCustom: true,
        voiceType: 'replicated',
        languageCode: created.languageCode,
        remoteVoiceId: created.remoteVoiceId
      };
      setActiveVoice(asOption);

      if (assignToActive && activeCastKey) {
        if (activeCastKey === NARRATOR_CAST_KEY) {
          onChangeNarratorVoice(created.id, created.name);
        } else {
          onAssignVoice(activeCastKey, created.id, created.name);
        }
      }

      setRepName('');
      setRepSourceAudio(null);
      setRepConsentAudio(null);
    } catch (err: any) {
      setRepError(err?.message || 'Voice replication failed.');
    } finally {
      setIsReplicating(false);
    }
  };

  const handleCopyConsentPhrase = () => {
    if (navigator?.clipboard?.writeText) {
      navigator.clipboard.writeText(ENGLISH_CONSENT_PHRASE).catch(() => {});
      setCopiedConsent(true);
      setTimeout(() => setCopiedConsent(false), 1800);
    }
  };

  const resolveVoiceLabel = (voiceId: string): string => {
    if (!voiceId) return 'Default';
    if (voiceLabels[voiceId]) return voiceLabels[voiceId];
    const inResults = searchResults.find((v) => v.id === voiceId);
    if (inResults) return inResults.name;
    const inProp = voices.find((v) => v.id === voiceId || v.name === voiceId);
    if (inProp) return inProp.name;
    return voiceId;
  };

  const activeCastLabel =
    activeCastKey === NARRATOR_CAST_KEY ? 'Narrator' : activeCastKey;

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-script-panel border border-script-border rounded-xl w-full max-w-6xl h-[88vh] shadow-2xl flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-150">
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-script-border flex items-center justify-between shrink-0">
          <div className="flex items-center space-x-2.5">
            <Users className="w-5 h-5 text-blue-400" />
            <h2 className="text-base font-bold text-white">{narrationOnly ? 'Narrator Voice' : 'Cast & Voice Assignments'}</h2>
          </div>

          <div className="flex items-center gap-4">
            {!narrationOnly && (
              <div className="flex items-center gap-2 bg-script-card/80 border border-script-border rounded-lg px-3 py-1.5">
                <span className="text-xs font-medium text-slate-300">Single Narrator Mode</span>
                <button
                  type="button"
                  onClick={onToggleSingleNarratorMode}
                  title="One voice reads everything (audiobook style)"
                  className={`w-9 h-5 rounded-full transition-colors relative ${
                    singleNarratorMode ? 'bg-blue-600' : 'bg-slate-700'
                  }`}
                >
                  <div
                    className={`w-3.5 h-3.5 rounded-full bg-white transition-transform absolute top-[3px] ${
                      singleNarratorMode ? 'left-[19px]' : 'left-[3px]'
                    }`}
                  />
                </button>
              </div>
            )}

            <button
              onClick={onClose}
              className="p-1 text-slate-400 hover:text-white rounded-md hover:bg-script-card transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Top Bar: Voice Sample Preview Text */}
        <div className="px-5 py-2.5 border-b border-script-border bg-script-card/40 flex items-center gap-3 shrink-0">
          <label className="text-[11px] font-semibold text-slate-300 uppercase tracking-wider flex items-center gap-1.5 whitespace-nowrap">
            <MessageSquareQuote className="w-3.5 h-3.5 text-purple-400" />
            <span>Sample Text</span>
          </label>
          <input
            type="text"
            value={localSampleText}
            onChange={(e) => handleSampleTextChange(e.target.value)}
            placeholder={DEFAULT_VOICE_PREVIEW_TEXT}
            className="flex-1 bg-script-bg border border-script-border rounded-md px-3 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-purple-500"
          />
          {localSampleText !== DEFAULT_VOICE_PREVIEW_TEXT && (
            <button
              type="button"
              onClick={() => handleSampleTextChange(DEFAULT_VOICE_PREVIEW_TEXT)}
              className="text-[11px] text-script-muted hover:text-slate-200 flex items-center gap-1 shrink-0 transition-colors"
              title="Reset to default sample text"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Reset</span>
            </button>
          )}
        </div>

        {/* 2-Column Main Body */}
        <div className="flex-1 min-h-0 grid grid-cols-12 divide-x divide-script-border">
          {/* LEFT COLUMN: Browse Library | Design & Remix | Replicate Voice */}
          <div className="col-span-7 flex flex-col min-h-0">
            {/* Left Column Mode Tabs */}
            <div className="px-4 pt-3 pb-2 border-b border-script-border bg-script-bg/40 flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => setLeftTab('browse')}
                className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors flex items-center gap-1.5 ${
                  leftTab === 'browse'
                    ? 'bg-blue-600 text-white'
                    : 'bg-script-card/60 text-slate-300 hover:text-white hover:bg-script-card'
                }`}
              >
                <Search className="w-3.5 h-3.5" />
                <span>Browse Library</span>
              </button>
              <button
                type="button"
                onClick={() => setLeftTab('design')}
                className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors flex items-center gap-1.5 ${
                  leftTab === 'design'
                    ? 'bg-purple-600 text-white'
                    : 'bg-script-card/60 text-slate-300 hover:text-white hover:bg-script-card'
                }`}
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>Design / Remix</span>
                {customVoices.length > 0 && (
                  <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-black/25 font-mono">
                    {customVoices.length}
                  </span>
                )}
              </button>
              <button
                type="button"
                onClick={() => setLeftTab('replicate')}
                className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors flex items-center gap-1.5 ${
                  leftTab === 'replicate'
                    ? 'bg-emerald-600 text-white'
                    : 'bg-script-card/60 text-slate-300 hover:text-white hover:bg-script-card'
                }`}
              >
                <FileAudio className="w-3.5 h-3.5" />
                <span>Replicate Voice</span>
              </button>
            </div>

            {leftTab === 'browse' && (
              <>
                {/* Search & Filters Header */}
                <div className="p-4 border-b border-script-border space-y-2.5 shrink-0 bg-script-bg/30">
                  <div className="flex items-center gap-2">
                    <div className="relative flex-1">
                      <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="text"
                        value={searchQuery}
                        onChange={(e) => handleSearchInputChange(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            runVoiceSearch({
                              search: searchQuery,
                              gender: genderFilter,
                              languageCode: languageFilter,
                              type: typeFilter
                            });
                          }
                        }}
                        placeholder="Search 2,000+ voices (e.g. male, 40s, calm, british, gruff)..."
                        className="w-full bg-script-bg border border-script-border rounded-md pl-8 pr-7 py-2 text-xs text-slate-200 placeholder:text-slate-500 focus:outline-none focus:border-blue-500"
                      />
                      {searchQuery && (
                        <button
                          type="button"
                          onClick={() => handleSearchInputChange('')}
                          className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white p-0.5"
                          title="Clear search"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() =>
                        runVoiceSearch({
                          search: searchQuery,
                          gender: genderFilter,
                          languageCode: languageFilter,
                          type: typeFilter
                        })
                      }
                      disabled={isSearching}
                      className="px-3 py-2 rounded-md bg-blue-600 hover:bg-blue-500 disabled:opacity-60 text-white text-xs font-medium transition-colors flex items-center gap-1.5 shrink-0"
                    >
                      {isSearching ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Search className="w-3.5 h-3.5" />
                      )}
                      <span>Search</span>
                    </button>
                  </div>

                  {/* Character-linked search description toggle */}
                  <div className="flex items-center justify-between gap-2 bg-script-card/60 border border-script-border/80 rounded-md px-2.5 py-1.5">
                    <button
                      type="button"
                      onClick={handleToggleLink}
                      className="flex items-center gap-2 text-left group"
                      title="When enabled, the search description is automatically saved and loaded per selected cast member"
                    >
                      <div
                        className={`w-7 h-4 rounded-full transition-colors relative shrink-0 ${
                          isLinked ? 'bg-purple-600' : 'bg-slate-700'
                        }`}
                      >
                        <div
                          className={`w-3 h-3 rounded-full bg-white transition-transform absolute top-0.5 ${
                            isLinked ? 'left-3.5' : 'left-0.5'
                          }`}
                        />
                      </div>
                      {isLinked ? (
                        <Link2 className="w-3.5 h-3.5 text-purple-400 shrink-0" />
                      ) : (
                        <Link2Off className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                      )}
                      <span className="text-[11px] text-slate-300 group-hover:text-white transition-colors">
                        {isLinked ? (
                          <>
                            Link search to <strong className="text-purple-300">{activeCastLabel}</strong>
                          </>
                        ) : (
                          <span className="text-slate-400">
                            Search unlinked (won&apos;t load or save per character)
                          </span>
                        )}
                      </span>
                    </button>

                    <span
                      className={`text-[10px] px-1.5 py-0.5 rounded font-mono shrink-0 ${
                        searchSource === 'api'
                          ? 'bg-emerald-950/60 text-emerald-300 border border-emerald-800/40'
                          : 'bg-slate-800 text-slate-400 border border-slate-700/60'
                      }`}
                      title={searchError || undefined}
                    >
                      {searchSource === 'api'
                        ? `Live API · ${searchResults.length}`
                        : `Local · ${searchResults.length}`}
                    </span>
                  </div>

                  {/* Filter dropdowns */}
                  <div className="grid grid-cols-3 gap-2">
                    <select
                      value={genderFilter}
                      onChange={(e) => setGenderFilter(e.target.value)}
                      className="bg-script-bg border border-script-border rounded px-2 py-1 text-[11px] text-slate-200 focus:outline-none focus:border-blue-500"
                    >
                      <option value="">Any gender</option>
                      <option value="male">Male</option>
                      <option value="female">Female</option>
                    </select>

                    <select
                      value={languageFilter}
                      onChange={(e) => setLanguageFilter(e.target.value)}
                      className="bg-script-bg border border-script-border rounded px-2 py-1 text-[11px] text-slate-200 focus:outline-none focus:border-blue-500"
                    >
                      <option value="">Any language</option>
                      {TTS_LANGUAGE_OPTIONS.map((opt) => (
                        <option key={opt.code} value={opt.code}>
                          {opt.name}
                        </option>
                      ))}
                    </select>

                    <select
                      value={typeFilter}
                      onChange={(e) => setTypeFilter(e.target.value)}
                      className="bg-script-bg border border-script-border rounded px-2 py-1 text-[11px] text-slate-200 focus:outline-none focus:border-blue-500"
                    >
                      <option value="">All voice types</option>
                      <option value="prebuilt">Prebuilt Library</option>
                      <option value="prompted">Custom (Prompted)</option>
                      <option value="replicated">Replicated</option>
                    </select>
                  </div>
                </div>

                {/* Active / Last Played Voice Banner */}
                <div className="px-4 py-2 border-b border-script-border bg-blue-950/20 flex items-center justify-between gap-2 shrink-0">
                  {activeVoice ? (
                    <>
                      <div className="flex items-center gap-2 min-w-0">
                        <Volume2 className="w-3.5 h-3.5 text-blue-400 shrink-0" />
                        <span className="text-[11px] text-slate-400 shrink-0">Active voice:</span>
                        <span className="text-xs font-semibold text-white truncate">
                          {activeVoice.name}
                        </span>
                        {activeVoice.gender !== 'neutral' && (
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 capitalize">
                            {activeVoice.gender}
                          </span>
                        )}
                        {activeVoice.languageCode && (
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-400 font-mono">
                            {activeVoice.languageCode}
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => startRemixVoice(activeVoice)}
                          className="px-2 py-1 rounded-md bg-purple-600/20 hover:bg-purple-600/35 text-purple-300 border border-purple-500/30 text-[11px] font-medium flex items-center gap-1 transition-colors"
                          title={`Remix "${activeVoice.name}" with custom instructions`}
                        >
                          <Sparkles className="w-3 h-3" />
                          <span>Remix</span>
                        </button>
                        <VoicePreviewButton
                          voiceId={activeVoice.id}
                          prompt={activeVoice.prompt}
                          baseVoice={activeVoice.baseVoice}
                          languageCode={activeVoice.languageCode || baseLanguage}
                          sampleText={activeSampleText}
                          size="xs"
                          variant="secondary"
                          label="Replay"
                        />
                      </div>
                    </>
                  ) : (
                    <div className="text-[11px] text-slate-400 italic">
                      Click or play any voice below, then use the pull button on a cast member to assign it.
                    </div>
                  )}
                </div>

                {/* Voice Results List */}
                <div className="flex-1 overflow-y-auto p-3 space-y-1.5">
                  {isSearching && searchResults.length === 0 ? (
                    <div className="py-12 flex flex-col items-center justify-center text-slate-400 gap-2">
                      <Loader2 className="w-5 h-5 animate-spin text-blue-400" />
                      <span className="text-xs">Searching Gemini Voice Library...</span>
                    </div>
                  ) : searchResults.length === 0 ? (
                    <div className="py-12 text-center text-xs text-slate-500">
                      No voices matched your search. Try broader terms or clear filters.
                    </div>
                  ) : (
                    <>
                      {searchResults.map((v) => {
                        const isSelected = activeVoice?.id === v.id;
                        return (
                          <div
                            key={v.id}
                            role="button"
                            tabIndex={0}
                            onClick={() => setActiveVoice(v)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                setActiveVoice(v);
                              }
                            }}
                            className={`w-full text-left p-2.5 rounded-lg border transition-colors cursor-pointer flex items-center justify-between gap-3 focus:outline-none focus:ring-2 focus:ring-blue-500 ${
                              isSelected
                                ? 'bg-blue-600/20 border-blue-500/60'
                                : 'bg-script-card/50 border-script-border hover:bg-script-card hover:border-slate-600'
                            }`}
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center flex-wrap gap-1.5">
                                <span className="text-xs font-semibold text-white truncate">
                                  {v.name}
                                </span>
                                {v.isCustom && (
                                  <span className="inline-flex items-center gap-0.5 text-[10px] px-1.5 py-0.5 rounded bg-purple-950/70 text-purple-300 border border-purple-800/50">
                                    <Sparkles className="w-2.5 h-2.5" />
                                    {v.voiceType === 'replicated' ? 'Replicated' : 'Custom'}
                                  </span>
                                )}
                                {v.gender && v.gender !== 'neutral' && (
                                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 capitalize">
                                    {v.gender}
                                  </span>
                                )}
                                {v.languageCode && (
                                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-800/80 text-slate-400 font-mono">
                                    {v.languageCode}
                                  </span>
                                )}
                                {v.pitch && (
                                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-800/80 text-slate-400 capitalize">
                                    {v.pitch}
                                  </span>
                                )}
                              </div>
                              {v.description && (
                                <p className="text-[11px] text-slate-400 mt-0.5 line-clamp-2 leading-snug">
                                  {v.description}
                                </p>
                              )}
                            </div>

                            <div
                              className="flex items-center gap-1 shrink-0"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <button
                                type="button"
                                onClick={() => startRemixVoice(v)}
                                className="p-1.5 rounded-md text-slate-400 hover:text-purple-300 hover:bg-purple-950/40 transition-colors"
                                title={`Remix "${v.name}" into a custom voice`}
                              >
                                <Sparkles className="w-3.5 h-3.5" />
                              </button>
                              <VoicePreviewButton
                                voiceId={v.id}
                                prompt={v.prompt}
                                baseVoice={v.baseVoice}
                                languageCode={v.languageCode || baseLanguage}
                                sampleText={activeSampleText}
                                size="xs"
                                variant="secondary"
                                title={`Play sample of ${v.name}`}
                                onBeforePlay={() => setActiveVoice(v)}
                              />
                            </div>
                          </div>
                        );
                      })}

                      {nextPageToken && (
                        <div className="pt-2 pb-1 flex justify-center">
                          <button
                            type="button"
                            disabled={isLoadingMore}
                            onClick={() =>
                              runVoiceSearch({
                                search: searchQuery,
                                gender: genderFilter,
                                languageCode: languageFilter,
                                type: typeFilter,
                                pageToken: nextPageToken,
                                append: true
                              })
                            }
                            className="px-4 py-1.5 rounded-md bg-script-card hover:bg-slate-700 border border-script-border text-xs text-slate-200 transition-colors flex items-center gap-1.5 disabled:opacity-50"
                          >
                            {isLoadingMore && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                            <span>{isLoadingMore ? 'Loading more...' : 'Load More Voices'}</span>
                          </button>
                        </div>
                      )}
                    </>
                  )}
                </div>
              </>
            )}

            {leftTab === 'design' && (
              <div className="flex-1 overflow-y-auto p-4 space-y-4">
                <div className="bg-script-card/50 border border-script-border rounded-lg p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-xs font-bold text-purple-300 uppercase tracking-wider flex items-center gap-1.5">
                      <Sparkles className="w-3.5 h-3.5 text-purple-400" />
                      <span>
                        {editingCustomVoiceId
                          ? 'Edit Custom Voice'
                          : remixSourceVoice
                          ? `Remix "${remixSourceVoice.name}"`
                          : 'Design New Voice from Prompt'}
                      </span>
                    </div>
                    {(editingCustomVoiceId || remixSourceVoice) && (
                      <button
                        type="button"
                        onClick={resetDesignForm}
                        className="text-[11px] text-slate-400 hover:text-white transition-colors"
                      >
                        Start fresh
                      </button>
                    )}
                  </div>

                  {remixSourceVoice && (
                    <div className="bg-purple-950/35 border border-purple-700/40 rounded-md px-3 py-2 text-[11px] text-purple-200 flex items-center justify-between gap-2">
                      <span>
                        Remixing base voice <strong>{remixSourceVoice.name}</strong> — describe how to modify its tone, accent, age, or pacing.
                      </span>
                      <button
                        type="button"
                        onClick={() => setRemixSourceVoice(null)}
                        className="text-purple-300 hover:text-white p-0.5"
                        title="Clear remix base"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}

                  <div className="grid grid-cols-3 gap-2.5">
                    <div className="space-y-1">
                      <div className="flex items-center justify-between">
                        <label className="text-[11px] font-medium text-slate-300">Voice Name</label>
                        {activeCastLabel && (
                          <button
                            type="button"
                            onClick={() => setDesignName(activeCastLabel)}
                            className="text-[10px] text-purple-300 hover:text-purple-200"
                            title={`Fill with active cast member (${activeCastLabel})`}
                          >
                            Use {activeCastLabel}
                          </button>
                        )}
                      </div>
                      <input
                        type="text"
                        value={designName}
                        onChange={(e) => setDesignName(e.target.value)}
                        placeholder="e.g. Hobbes (Weathered)"
                        className="w-full bg-script-bg border border-script-border rounded px-2.5 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-purple-500"
                      />
                    </div>

                    <div className="space-y-1">
                      <label className="text-[11px] font-medium text-slate-300">Gender</label>
                      <select
                        value={designGender}
                        onChange={(e) =>
                          setDesignGender(e.target.value as 'neutral' | 'male' | 'female')
                        }
                        className="w-full bg-script-bg border border-script-border rounded px-2.5 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-purple-500"
                      >
                        <option value="neutral">Unspecified</option>
                        <option value="male">Male</option>
                        <option value="female">Female</option>
                      </select>
                    </div>

                    <div className="space-y-1">
                      <label className="text-[11px] font-medium text-slate-300">Language / Accent</label>
                      <select
                        value={designLanguage}
                        onChange={(e) => setDesignLanguage(e.target.value)}
                        className="w-full bg-script-bg border border-script-border rounded px-2.5 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-purple-500"
                      >
                        {TTS_LANGUAGE_OPTIONS.map((opt) => (
                          <option key={opt.code} value={opt.code}>
                            {opt.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="space-y-1">
                    <div className="flex items-center justify-between">
                      <label className="text-[11px] font-medium text-slate-300">
                        {remixSourceVoice
                          ? 'Remix Instructions (e.g. soften delivery, make older and raspier)'
                          : 'Voice Prompt (age, accent, timbre, cadence, vocal quirks)'}
                      </label>
                      {characterSearchTerms[activeCastKey] && (
                        <button
                          type="button"
                          onClick={() => setDesignPrompt(characterSearchTerms[activeCastKey])}
                          className="text-[10px] text-purple-300 hover:text-purple-200"
                          title="Copy active cast member's saved search description into prompt"
                        >
                          Pull from search
                        </button>
                      )}
                    </div>
                    <textarea
                      rows={3}
                      value={designPrompt}
                      onChange={(e) => setDesignPrompt(e.target.value)}
                      placeholder={
                        remixSourceVoice
                          ? 'e.g. Make the voice slightly older, gravelly, and slower with a dry Northern English accent.'
                          : 'e.g. A weathered British groundsman in his late 50s, warm raspy baritone, slightly breathless and earnest.'
                      }
                      className="w-full bg-script-bg border border-script-border rounded p-2.5 text-xs text-slate-200 focus:outline-none focus:border-purple-500 leading-relaxed"
                    />
                    {designHistory.length > 1 && (
                      <div className="bg-purple-950/30 border border-purple-800/40 rounded-md px-2.5 py-1.5 flex items-center justify-between text-xs">
                        <div className="flex items-center gap-1.5 overflow-x-auto">
                          <History className="w-3.5 h-3.5 text-purple-400 shrink-0" />
                          <span className="text-[11px] text-purple-200 shrink-0">Tested:</span>
                          {designHistory.map((item, idx) => (
                            <button
                              key={idx}
                              type="button"
                              onClick={() => {
                                setDesignPrompt(item.prompt);
                                setDesignLanguage(item.languageCode);
                                setDesignGender(item.gender);
                                setActiveHistoryIdx(idx);
                              }}
                              className={`px-1.5 py-0.5 rounded text-[10px] font-mono ${
                                activeHistoryIdx === idx
                                  ? 'bg-purple-600 text-white font-bold'
                                  : 'bg-slate-800 text-slate-300 hover:bg-purple-900/60'
                              }`}
                            >
                              v{idx + 1}
                            </button>
                          ))}
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            const prevIdx =
                              activeHistoryIdx > 0 ? activeHistoryIdx - 1 : designHistory.length - 2;
                            const target = designHistory[prevIdx];
                            if (target) {
                              setDesignPrompt(target.prompt);
                              setDesignLanguage(target.languageCode);
                              setDesignGender(target.gender);
                              setActiveHistoryIdx(prevIdx);
                            }
                          }}
                          className="text-[11px] text-purple-300 hover:text-white flex items-center gap-1 shrink-0"
                        >
                          <Undo2 className="w-3 h-3" />
                          <span>Revert</span>
                        </button>
                      </div>
                    )}
                  </div>

                  {designError && (
                    <p className="text-xs text-rose-400 bg-rose-950/40 border border-rose-800/50 rounded px-2.5 py-1.5">
                      {designError}
                    </p>
                  )}

                  <div className="flex items-center justify-between gap-2 pt-1 flex-wrap">
                    <VoicePreviewButton
                      prompt={designPrompt}
                      baseVoice={remixSourceVoice?.id || activeVoice?.id || 'Puck'}
                      languageCode={designLanguage}
                      sampleText={activeSampleText}
                      size="md"
                      variant="secondary"
                      label="Test Preview"
                      className="border-purple-500/40 text-purple-300 hover:bg-purple-950/40"
                      onBeforePlay={recordDesignHistory}
                      onError={(e) => setDesignError(e.message || 'Preview failed')}
                    />

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={isSavingDesign || !designName.trim() || !designPrompt.trim()}
                        onClick={() => handleSaveDesign(false)}
                        className="px-3 py-1.5 rounded-md bg-slate-700 hover:bg-slate-600 disabled:opacity-50 text-white text-xs font-medium transition-colors"
                      >
                        {isSavingDesign
                          ? 'Saving...'
                          : editingCustomVoiceId
                          ? 'Save Changes'
                          : 'Save Voice'}
                      </button>
                      <button
                        type="button"
                        disabled={isSavingDesign || !designName.trim() || !designPrompt.trim()}
                        onClick={() => handleSaveDesign(true)}
                        className="px-3 py-1.5 rounded-md bg-purple-600 hover:bg-purple-500 disabled:opacity-50 text-white text-xs font-medium transition-colors flex items-center gap-1.5"
                      >
                        <Sparkles className="w-3 h-3" />
                        <span>Save &amp; Assign to {activeCastLabel}</span>
                      </button>
                    </div>
                  </div>
                </div>

                {/* Saved Custom Voices List */}
                <div className="space-y-2">
                  <div className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider">
                    Your Custom &amp; Replicated Voices ({customVoices.length})
                  </div>
                  {customVoices.length === 0 ? (
                    <div className="p-4 rounded-lg border border-dashed border-script-border text-center text-xs text-slate-500">
                      No custom voices yet. Design one above or replicate one in the next tab.
                    </div>
                  ) : (
                    <div className="space-y-1.5">
                      {customVoices.map((cv) => {
                        const isSelected = activeVoice?.id === cv.id;
                        return (
                          <div
                            key={cv.id}
                            role="button"
                            tabIndex={0}
                            onClick={() =>
                              setActiveVoice({
                                id: cv.id,
                                name: cv.name,
                                gender: cv.gender || 'neutral',
                                description: cv.prompt,
                                isCustom: true,
                                voiceType: cv.voiceType || 'prompted',
                                prompt: cv.prompt,
                                baseVoice: cv.baseVoice,
                                languageCode: cv.languageCode,
                                remoteVoiceId: cv.remoteVoiceId
                              })
                            }
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                setActiveVoice({
                                  id: cv.id,
                                  name: cv.name,
                                  gender: cv.gender || 'neutral',
                                  description: cv.prompt,
                                  isCustom: true,
                                  voiceType: cv.voiceType || 'prompted',
                                  prompt: cv.prompt,
                                  baseVoice: cv.baseVoice,
                                  languageCode: cv.languageCode,
                                  remoteVoiceId: cv.remoteVoiceId
                                });
                              }
                            }}
                            className={`p-2.5 rounded-lg border transition-colors cursor-pointer flex items-center justify-between gap-2 ${
                              isSelected
                                ? 'bg-blue-600/20 border-blue-500/60'
                                : 'bg-script-card/50 border-script-border hover:bg-script-card'
                            }`}
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center flex-wrap gap-1.5">
                                <span className="text-xs font-semibold text-white truncate">
                                  {cv.name}
                                </span>
                                {cv.remoteVoiceId ? (
                                  <span
                                    className="inline-flex items-center gap-0.5 text-[10px] px-1.5 py-0.5 rounded bg-emerald-950/60 text-emerald-300 border border-emerald-800/40 font-mono"
                                    title={`Stored in Gemini Voices API (${cv.remoteVoiceId})`}
                                  >
                                    <Cloud className="w-2.5 h-2.5" />
                                    {cv.voiceType === 'replicated' ? 'Replicated' : 'Cloud Voice'}
                                  </span>
                                ) : (
                                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-400">
                                    Local Prompt
                                  </span>
                                )}
                                {cv.languageCode && (
                                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-800/80 text-slate-400 font-mono">
                                    {cv.languageCode}
                                  </span>
                                )}
                              </div>
                              <p className="text-[11px] text-slate-400 mt-0.5 line-clamp-1 italic">
                                {cv.prompt}
                              </p>
                            </div>
                            <div
                              className="flex items-center gap-1 shrink-0"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <VoicePreviewButton
                                voiceId={cv.id}
                                prompt={cv.voiceType === 'replicated' ? undefined : cv.prompt}
                                baseVoice={cv.baseVoice}
                                languageCode={cv.languageCode || baseLanguage}
                                sampleText={activeSampleText}
                                size="xs"
                                variant="secondary"
                                title={`Preview ${cv.name}`}
                              />
                              {cv.voiceType !== 'replicated' && (
                                <button
                                  type="button"
                                  onClick={() => startEditCustomVoice(cv)}
                                  className="p-1 rounded text-slate-400 hover:text-white hover:bg-slate-800"
                                  title={`Edit ${cv.name}`}
                                >
                                  <Pencil className="w-3.5 h-3.5" />
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => handleDeleteCustomVoice(cv)}
                                className="p-1 rounded text-slate-400 hover:text-rose-400 hover:bg-rose-950/30"
                                title={`Delete ${cv.name}`}
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            )}

            {leftTab === 'replicate' && (
              <div className="flex-1 overflow-y-auto p-4 space-y-4">
                <div className="bg-script-card/50 border border-script-border rounded-lg p-4 space-y-3.5">
                  <div>
                    <div className="text-xs font-bold text-emerald-300 uppercase tracking-wider flex items-center gap-1.5">
                      <FileAudio className="w-3.5 h-3.5 text-emerald-400" />
                      <span>Voice Replication (Clone from Audio)</span>
                    </div>
                    <p className="text-[11px] text-slate-400 mt-1 leading-relaxed">
                      Replicate a real speaker&apos;s voice using Gemini 3.8 TTS (requires a Paid Tier API key). Provide a clean 10–30s reference clip and a consent recording from the same speaker.
                    </p>
                  </div>

                  {/* Mandatory Consent Phrase Callout */}
                  <div className="bg-emerald-950/30 border border-emerald-800/40 rounded-lg p-3 space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-semibold text-emerald-300 flex items-center gap-1.5">
                        <ShieldCheck className="w-3.5 h-3.5" />
                        <span>Mandatory English Consent Phrase (read verbatim)</span>
                      </span>
                      <button
                        type="button"
                        onClick={handleCopyConsentPhrase}
                        className="text-[10px] px-2 py-0.5 rounded bg-emerald-900/50 hover:bg-emerald-800/60 text-emerald-200 flex items-center gap-1 transition-colors"
                      >
                        {copiedConsent ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                        <span>{copiedConsent ? 'Copied' : 'Copy'}</span>
                      </button>
                    </div>
                    <p className="text-xs text-slate-100 font-medium italic leading-relaxed">
                      &ldquo;{ENGLISH_CONSENT_PHRASE}&rdquo;
                    </p>
                    <p className="text-[10px] text-slate-400">
                      Recommended: 24 kHz mono WAV, recorded on the same microphone as the reference clip.
                    </p>
                  </div>

                  {/* Name / Gender / Language */}
                  <div className="grid grid-cols-3 gap-2.5">
                    <div className="space-y-1">
                      <div className="flex items-center justify-between">
                        <label className="text-[11px] font-medium text-slate-300">Voice Name</label>
                        {activeCastLabel && (
                          <button
                            type="button"
                            onClick={() => setRepName(activeCastLabel)}
                            className="text-[10px] text-emerald-300 hover:text-emerald-200"
                          >
                            Use {activeCastLabel}
                          </button>
                        )}
                      </div>
                      <input
                        type="text"
                        value={repName}
                        onChange={(e) => setRepName(e.target.value)}
                        placeholder="e.g. Tim (Narrator)"
                        className="w-full bg-script-bg border border-script-border rounded px-2.5 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-emerald-500"
                      />
                    </div>

                    <div className="space-y-1">
                      <label className="text-[11px] font-medium text-slate-300">Gender</label>
                      <select
                        value={repGender}
                        onChange={(e) =>
                          setRepGender(e.target.value as 'neutral' | 'male' | 'female')
                        }
                        className="w-full bg-script-bg border border-script-border rounded px-2.5 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-emerald-500"
                      >
                        <option value="neutral">Unspecified</option>
                        <option value="male">Male</option>
                        <option value="female">Female</option>
                      </select>
                    </div>

                    <div className="space-y-1">
                      <label className="text-[11px] font-medium text-slate-300">Language</label>
                      <select
                        value={repLanguage}
                        onChange={(e) => setRepLanguage(e.target.value)}
                        className="w-full bg-script-bg border border-script-border rounded px-2.5 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-emerald-500"
                      >
                        {TTS_LANGUAGE_OPTIONS.map((opt) => (
                          <option key={opt.code} value={opt.code}>
                            {opt.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  {/* Audio File Pickers */}
                  <div className="grid grid-cols-2 gap-3">
                    <div className="bg-script-bg/70 border border-script-border rounded-lg p-3 space-y-2">
                      <div className="text-[11px] font-semibold text-slate-200">
                        1. Reference Audio (10–30s)
                      </div>
                      <button
                        type="button"
                        onClick={() => handlePickAudio('source')}
                        className="w-full px-3 py-2 rounded-md bg-script-card hover:bg-slate-700 border border-script-border text-xs text-slate-200 flex items-center justify-center gap-1.5 transition-colors"
                      >
                        <Upload className="w-3.5 h-3.5 text-emerald-400" />
                        <span>{repSourceAudio ? 'Change Audio File' : 'Choose Audio File'}</span>
                      </button>
                      <div className="text-[11px] text-slate-400 truncate">
                        {repSourceAudio ? repSourceAudio.name : 'No file selected'}
                      </div>
                    </div>

                    <div className="bg-script-bg/70 border border-script-border rounded-lg p-3 space-y-2">
                      <div className="text-[11px] font-semibold text-slate-200">
                        2. Consent Audio (Same Speaker)
                      </div>
                      <button
                        type="button"
                        onClick={() => handlePickAudio('consent')}
                        className="w-full px-3 py-2 rounded-md bg-script-card hover:bg-slate-700 border border-script-border text-xs text-slate-200 flex items-center justify-center gap-1.5 transition-colors"
                      >
                        <Upload className="w-3.5 h-3.5 text-emerald-400" />
                        <span>{repConsentAudio ? 'Change Consent File' : 'Choose Consent File'}</span>
                      </button>
                      <div className="text-[11px] text-slate-400 truncate">
                        {repConsentAudio ? repConsentAudio.name : 'No file selected'}
                      </div>
                    </div>
                  </div>

                  {/* Storage Mode */}
                  <div className="flex items-center justify-between bg-script-bg/50 border border-script-border rounded-md px-3 py-2">
                    <div>
                      <div className="text-[11px] font-medium text-slate-200">Storage Mode</div>
                      <div className="text-[10px] text-slate-400">
                        {repStore
                          ? 'Stateful: stored in your Google project (1-year sliding TTL)'
                          : 'Stateless: encrypted local voice key only (expires in 7 days)'}
                      </div>
                    </div>
                    <select
                      value={repStore ? 'stateful' : 'stateless'}
                      onChange={(e) => setRepStore(e.target.value === 'stateful')}
                      className="bg-script-card border border-script-border rounded px-2 py-1 text-[11px] text-slate-200 focus:outline-none focus:border-emerald-500"
                    >
                      <option value="stateful">Stateful (1-year TTL)</option>
                      <option value="stateless">Stateless Key (7-day TTL)</option>
                    </select>
                  </div>

                  {repError && (
                    <p className="text-xs text-rose-400 bg-rose-950/40 border border-rose-800/50 rounded px-2.5 py-1.5">
                      {repError}
                    </p>
                  )}

                  <div className="flex items-center justify-end gap-2 pt-1">
                    <button
                      type="button"
                      disabled={
                        isReplicating || !repName.trim() || !repSourceAudio || !repConsentAudio
                      }
                      onClick={() => handleReplicateSubmit(false)}
                      className="px-3 py-1.5 rounded-md bg-slate-700 hover:bg-slate-600 disabled:opacity-50 text-white text-xs font-medium transition-colors flex items-center gap-1.5"
                    >
                      {isReplicating && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                      <span>{isReplicating ? 'Replicating...' : 'Replicate & Save'}</span>
                    </button>
                    <button
                      type="button"
                      disabled={
                        isReplicating || !repName.trim() || !repSourceAudio || !repConsentAudio
                      }
                      onClick={() => handleReplicateSubmit(true)}
                      className="px-3 py-1.5 rounded-md bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-medium transition-colors flex items-center gap-1.5"
                    >
                      {isReplicating ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <FileAudio className="w-3.5 h-3.5" />
                      )}
                      <span>Replicate &amp; Assign to {activeCastLabel}</span>
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* RIGHT COLUMN: Cast Members & Pull-to-Assign */}
          <div className="col-span-5 flex flex-col min-h-0 bg-script-bg/20">
            {/* Right Header */}
            <div className="p-4 border-b border-script-border flex items-center justify-between gap-2 shrink-0">
              <div className="text-xs font-semibold text-slate-300 uppercase tracking-wider">
                {narrationOnly ? 'Narrator' : `Cast (${singleNarratorMode ? 1 : characters.length + 1})`}
              </div>

              {!singleNarratorMode && (
                <div className="flex items-center gap-1.5">
                  <div className="flex items-center bg-script-bg border border-script-border rounded-md p-0.5 text-xs">
                    <button
                      type="button"
                      onClick={() => setSortBy('frequency')}
                      className={`px-2 py-0.5 rounded text-[11px] font-medium transition-colors flex items-center gap-1 ${
                        sortBy === 'frequency'
                          ? 'bg-blue-600 text-white'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                      title="Sort by dialogue line count"
                    >
                      <ArrowDownWideNarrow className="w-3 h-3" />
                      <span>By Lines</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setSortBy('alphabetical')}
                      className={`px-2 py-0.5 rounded text-[11px] font-medium transition-colors flex items-center gap-1 ${
                        sortBy === 'alphabetical'
                          ? 'bg-blue-600 text-white'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                      title="Sort alphabetically"
                    >
                      <ArrowDownAZ className="w-3 h-3" />
                      <span>A–Z</span>
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={onAutoCast}
                    className="flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded-md bg-blue-600/20 text-blue-300 border border-blue-500/30 hover:bg-blue-600/30 transition-colors"
                    title="Auto-assign voices to all characters"
                  >
                    <Wand2 className="w-3 h-3" />
                    <span>Auto</span>
                  </button>
                </div>
              )}
            </div>

            {/* Cast List */}
            <div className="flex-1 overflow-y-auto p-3 space-y-1.5">
              {/* Narrator Row */}
              {(() => {
                const isActive = activeCastKey === NARRATOR_CAST_KEY;
                const savedTerm = characterSearchTerms[NARRATOR_CAST_KEY];
                const assignedLabel = resolveVoiceLabel(narratorVoice);
                return (
                  <div
                    role="button"
                    tabIndex={0}
                    onClick={() => handleSelectCastMember(NARRATOR_CAST_KEY)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        handleSelectCastMember(NARRATOR_CAST_KEY);
                      }
                    }}
                    className={`p-2.5 rounded-lg border transition-colors cursor-pointer flex items-center justify-between gap-2 focus:outline-none focus:ring-2 focus:ring-purple-500 ${
                      isActive
                        ? 'bg-purple-600/20 border-purple-500/60'
                        : 'bg-script-card/60 border-script-border hover:bg-script-card hover:border-slate-600'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <Mic className="w-3.5 h-3.5 text-blue-400 shrink-0" />
                        <span className="text-xs font-bold text-white uppercase tracking-wide">
                          Narrator
                        </span>
                        <span className="text-[10px] text-slate-400 truncate">
                          Action &amp; Descriptions
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5 mt-1">
                        <span className="text-[11px] text-blue-300 font-medium truncate">
                          {assignedLabel}
                        </span>
                        {savedTerm && (
                          <span className="text-[10px] text-slate-400 bg-slate-800/80 px-1.5 py-0.5 rounded truncate max-w-[140px]">
                            {savedTerm}
                          </span>
                        )}
                      </div>
                    </div>

                    <div
                      className="flex items-center gap-1 shrink-0"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <VoicePreviewButton
                        voiceId={narratorVoice}
                        languageCode={baseLanguage}
                        sampleText={activeSampleText}
                        size="xs"
                        variant="ghost"
                        title={`Preview Narrator's current voice (${assignedLabel})`}
                      />
                      <button
                        type="button"
                        disabled={!activeVoice}
                        onClick={() => handlePullVoiceToCast(NARRATOR_CAST_KEY)}
                        title={
                          activeVoice
                            ? `Assign "${activeVoice.name}" to Narrator`
                            : 'Select or play a voice on the left first'
                        }
                        className="p-1.5 rounded-md bg-blue-600/25 hover:bg-blue-600 text-blue-300 hover:text-white border border-blue-500/40 disabled:opacity-35 disabled:hover:bg-blue-600/25 disabled:hover:text-blue-300 transition-colors"
                      >
                        <ArrowRightToLine className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })()}

              {/* Characters */}
              {!singleNarratorMode && (
                <>
                  {characters.length === 0 ? (
                    <div className="p-4 rounded border border-dashed border-script-border text-center text-xs text-slate-500 italic">
                      No character dialogue detected in the current script yet.
                    </div>
                  ) : (
                    sortedCharacters.map((char) => {
                      const assignedId = voiceAssignments[char] || narratorVoice;
                      const assignedLabel = resolveVoiceLabel(assignedId);
                      const count = getCharCount(char);
                      const isActive = activeCastKey === char;
                      const savedTerm = characterSearchTerms[char];

                      return (
                        <div
                          key={char}
                          role="button"
                          tabIndex={0}
                          onClick={() => handleSelectCastMember(char)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              handleSelectCastMember(char);
                            }
                          }}
                          className={`p-2.5 rounded-lg border transition-colors cursor-pointer flex items-center justify-between gap-2 focus:outline-none focus:ring-2 focus:ring-purple-500 ${
                            isActive
                              ? 'bg-purple-600/20 border-purple-500/60'
                              : 'bg-script-card/50 border-script-border hover:bg-script-card hover:border-slate-600'
                          }`}
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5">
                              <span className="text-xs font-bold text-slate-100 tracking-wide uppercase truncate">
                                {char}
                              </span>
                              <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-400 border border-slate-700/60 font-mono whitespace-nowrap">
                                {count} {count === 1 ? 'line' : 'lines'}
                              </span>
                            </div>
                            <div className="flex items-center gap-1.5 mt-1">
                              <span className="text-[11px] text-blue-300 font-medium truncate">
                                {assignedLabel}
                              </span>
                              {savedTerm && (
                                <span
                                  className="text-[10px] text-slate-400 bg-slate-800/80 px-1.5 py-0.5 rounded truncate max-w-[140px]"
                                  title={`Saved search: ${savedTerm}`}
                                >
                                  {savedTerm}
                                </span>
                              )}
                            </div>
                          </div>

                          <div
                            className="flex items-center gap-1 shrink-0"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <VoicePreviewButton
                              voiceId={assignedId}
                              languageCode={baseLanguage}
                              sampleText={activeSampleText}
                              size="xs"
                              variant="ghost"
                              title={`Preview ${char}'s current voice (${assignedLabel})`}
                            />
                            <button
                              type="button"
                              disabled={!activeVoice}
                              onClick={() => handlePullVoiceToCast(char)}
                              title={
                                activeVoice
                                  ? `Assign "${activeVoice.name}" to ${char}`
                                  : 'Select or play a voice on the left first'
                              }
                              className="p-1.5 rounded-md bg-blue-600/25 hover:bg-blue-600 text-blue-300 hover:text-white border border-blue-500/40 disabled:opacity-35 disabled:hover:bg-blue-600/25 disabled:hover:text-blue-300 transition-colors"
                            >
                              <ArrowRightToLine className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })
                  )}
                </>
              )}
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3 border-t border-script-border bg-script-card/50 flex items-center justify-between shrink-0">
          <div className="text-[11px] text-script-muted">
            Select a cast member on the right, search &amp; audition voices on the left, then click{' '}
            <ArrowRightToLine className="w-3 h-3 inline text-blue-300 mx-0.5" /> to assign.
          </div>
          <button
            onClick={onClose}
            className="px-4 py-1.5 rounded-md bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold shadow-sm transition-colors"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
