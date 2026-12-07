import { describe, it, expect } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import App, { executeGoogleLogin } from '../src/renderer/App';
import { Header } from '../src/renderer/components/Header';
import { AudioPlayerBar } from '../src/renderer/components/AudioPlayerBar';
import { SceneSidebar } from '../src/renderer/components/SceneSidebar';
import { ScriptReader } from '../src/renderer/components/ScriptReader';
import { VoiceCastingModal } from '../src/renderer/components/VoiceCastingModal';
import { SettingsModal } from '../src/renderer/components/SettingsModal';
import { ScreenplayExportDialog } from '../src/renderer/components/ScreenplayExportDialog';

describe('UI Component Rendering', () => {
  it('renders Header without crashing', () => {
    const html = renderToStaticMarkup(
      React.createElement(Header, {
        scriptTitle: 'Test Screenplay',
        isRefreshing: false,
        onRefresh: () => {},
        onExportScreenplay: () => {},
        onOpenDriveModal: () => {},
        onOpenCastModal: () => {},
        onOpenSettingsModal: () => {},
        onLoadSample: () => {},
        isAuthenticated: false,
        hasGoogleDoc: true,
        hasDocument: true
      })
    );
    expect(html).toContain('TableRead');
    expect(html).toContain('Test Screenplay');
    expect(html).toContain('>Export</span>');
  });

  it('renders AudioPlayerBar without crashing', () => {
    const html = renderToStaticMarkup(
      React.createElement(AudioPlayerBar, {
        currentChunk: null,
        isPlaying: false,
        isLoading: false,
        currentTime: 0,
        duration: 100,
        playbackSpeed: 1,
        volume: 1,
        isMuted: false,
        autoAdvance: true,
        isLookaheadBuffering: false,
        lookaheadReady: false,
        onPlayPause: () => {},
        onSeek: () => {},
        onSkipBack10: () => {},
        onSkipForward10: () => {},
        onPrevChunk: () => {},
        onNextChunk: () => {},
        onChangeSpeed: () => {},
        onChangeVolume: () => {},
        onToggleMute: () => {},
        onToggleAutoAdvance: () => {}
      })
    );
    expect(html).toContain('0:00');
  });

  it('offers PDF and Kindle export with optional writer-detail removal', () => {
    const html = renderToStaticMarkup(
      React.createElement(ScreenplayExportDialog, { onCancel: () => {}, onExport: () => {} })
    );
    expect(html).toContain('Omit writer details');
    expect(html).toContain('value="pdf" selected=""');
    expect(html).toContain('Kindle (.epub)');
    expect(html).toContain('type="checkbox"');
    expect(html).not.toContain('checked=');
  });

  it('renders SceneSidebar without crashing', () => {
    const html = renderToStaticMarkup(
      React.createElement(SceneSidebar, {
        chunks: [],
        activeChunkIndex: 0,
        isPlaying: false,
        onSelectChunk: () => {}
      })
    );
    expect(html).toContain('Scenes &amp; Audio Chunks');
  });

  it('labels plain-text sidebar sections from their own opening words', () => {
    const chunks = [
      'First light broke over the distant hills.\nLater in the paragraph.',
      'A second heading...\nMore text follows.'
    ].map((rawText, index) => ({
      id: `chunk-${index}`,
      chunkIndex: index,
      partNumber: index + 1,
      sceneStart: 1,
      sceneEnd: 1,
      title: `Sc. 1${index === 0 ? 'a' : 'b'}: Opening`,
      slugline: 'Opening',
      charCount: rawText.length,
      elements: [],
      rawText,
      contentHash: `hash-${index}`,
      status: 'cached' as const
    }));
    const props = { chunks, activeChunkIndex: 0, isPlaying: false, onSelectChunk: () => {} };
    const plainText = renderToStaticMarkup(React.createElement(SceneSidebar, { ...props, ignoreFormatting: true }));

    expect(plainText).toContain('Audio Sections');
    expect(plainText).toContain('Filter sections');
    expect(plainText).toContain('First light broke over the distant…');
    expect(plainText).toContain('A second heading…');
    expect(plainText).not.toContain('Later in the paragraph');
    expect(plainText).not.toContain('Sc. 1a: Opening');
    expect(renderToStaticMarkup(React.createElement(SceneSidebar, props))).toContain('Sc. 1a: Opening');
  });

  it('renders ScriptReader without crashing', () => {
    const html = renderToStaticMarkup(
      React.createElement(ScriptReader, {
        chunks: [],
        activeChunkIndex: 0,
        onSelectChunk: () => {},
        showDramatizedView: false,
        onToggleDramatizedView: () => {}
      })
    );
    expect(html).toContain('No Screenplay Loaded');
  });

  it('renders App without crashing', () => {
    const html = renderToStaticMarkup(React.createElement(App));
    expect(html).toContain('TableRead');
    expect(html).toContain('Scenes &amp; Audio Chunks');
    expect(html).toContain('No Screenplay Loaded');
  });

  it('renders VoiceCastingModal with character line counts and sort controls', () => {
    const html = renderToStaticMarkup(
      React.createElement(VoiceCastingModal, {
        isOpen: true,
        onClose: () => {},
        characters: ['Sarah', 'Joshua'],
        characterFrequencies: { Sarah: 12, Joshua: 4 },
        voices: [
          { id: 'Puck', name: 'Puck', gender: 'male', description: 'Warm' },
          { id: 'Kore', name: 'Kore', gender: 'female', description: 'Clear' }
        ],
        narratorVoice: 'Puck',
        onChangeNarratorVoice: () => {},
        voiceAssignments: { Sarah: 'Kore', Joshua: 'Puck' },
        onAssignVoice: () => {},
        onAutoCast: () => {},
        singleNarratorMode: false,
        onToggleSingleNarratorMode: () => {}
      })
    );
    expect(html).toContain('Cast &amp; Voice Assignments');
    expect(html).toContain('By Lines');
    expect(html).toContain('A–Z');
    expect(html).toContain('12 lines');
    expect(html).toContain('4 lines');
    expect(html).toContain('Sarah');
    expect(html).toContain('Joshua');
  });

  it('renders SettingsModal Google OAuth controls cleanly', () => {
    const baseConfig = {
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
    };

    const unauthHtml = renderToStaticMarkup(
      React.createElement(SettingsModal, {
        isOpen: true,
        onClose: () => {},
        config: baseConfig,
        onSaveConfig: async () => {},
        authStatus: { isAuthenticated: false, hasCredentialsConfig: true, source: 'test' },
        onPickCredentials: async () => {},
        onLogin: async () => {},
        onResetAuth: async () => {},
        onClearCache: async () => {}
      })
    );
    expect(unauthHtml).toContain('Sign in with Google');

    const authHtml = renderToStaticMarkup(
      React.createElement(SettingsModal, {
        isOpen: true,
        onClose: () => {},
        config: baseConfig,
        onSaveConfig: async () => {},
        authStatus: { isAuthenticated: true, hasCredentialsConfig: true, source: 'test' },
        onPickCredentials: async () => {},
        onLogin: async () => {},
        onResetAuth: async () => {},
        onClearCache: async () => {}
      })
    );
    expect(authHtml).toContain('Renew / Switch Account');
  });

  it('executeGoogleLogin ignores non-function onSuccess arguments such as DOM events', async () => {
    let authChecks = 0;
    const errors: unknown[] = [];

    await executeGoogleLogin({
      startAuthLogin: async () => ({ success: true }),
      checkAuthStatus: async () => {
        authChecks += 1;
      },
      showError: (err) => errors.push(err),
      onSuccess: { type: 'click', nativeEvent: {} }
    });

    expect(authChecks).toBe(1);
    expect(errors).toEqual([]);

    let callbackRan = false;
    await executeGoogleLogin({
      startAuthLogin: async () => ({ success: true }),
      checkAuthStatus: async () => {},
      showError: (err) => errors.push(err),
      onSuccess: () => {
        callbackRan = true;
      }
    });

    expect(callbackRan).toBe(true);
    expect(errors).toEqual([]);
  });

  it('renders Header offline status as a clickable login button and invokes onLogin with no args', () => {
    const baseProps = {
      scriptTitle: 'Test Screenplay',
      isRefreshing: false,
      onRefresh: () => {},
      onExportScreenplay: () => {},
      onOpenDriveModal: () => {},
      onOpenCastModal: () => {},
      onOpenSettingsModal: () => {},
      onLoadSample: () => {},
      hasGoogleDoc: true,
      hasDocument: true
    };

    const offlineHtml = renderToStaticMarkup(
      React.createElement(Header, {
        ...baseProps,
        isAuthenticated: false,
        onLogin: () => {}
      })
    );
    expect(offlineHtml).toContain('<button');
    expect(offlineHtml).toContain('Drive Offline');
    expect(offlineHtml).toContain('click to sign in with Google');

    const connectingHtml = renderToStaticMarkup(
      React.createElement(Header, {
        ...baseProps,
        isAuthenticated: false,
        isLoggingIn: true,
        onLogin: () => {}
      })
    );
    expect(connectingHtml).toContain('Connecting...');
    expect(connectingHtml).toContain('disabled=""');

    const connectedHtml = renderToStaticMarkup(
      React.createElement(Header, {
        ...baseProps,
        isAuthenticated: true,
        onLogin: () => {}
      })
    );
    expect(connectedHtml).toContain('Connected');
    expect(connectedHtml).not.toContain('click to sign in with Google');

    const receivedArgs: unknown[][] = [];
    const tree = Header({
      ...baseProps,
      isAuthenticated: false,
      onLogin: (...args: unknown[]) => {
        receivedArgs.push(args);
      }
    } as any);

    const findButtons = (node: any): any[] => {
      if (!node || typeof node !== 'object') return [];
      const found: any[] = node.type === 'button' ? [node] : [];
      const children = node.props?.children;
      if (Array.isArray(children)) {
        for (const child of children) found.push(...findButtons(child));
      } else if (children) {
        found.push(...findButtons(children));
      }
      return found;
    };

    const buttons = findButtons(tree);
    const loginButton = buttons.find((b) =>
      String(b.props?.title || '').includes('click to sign in with Google')
    );
    expect(loginButton).toBeDefined();
    loginButton.props.onClick({ type: 'click' });
    expect(receivedArgs).toEqual([[]]);
  });

  it('renders SceneSidebar batch progress banner with Stop All and queued status', () => {
    const sampleChunks = [
      {
        id: 'chunk-0',
        chunkIndex: 0,
        partNumber: 1,
        sceneStart: 1,
        sceneEnd: 1,
        title: 'Sc. 1: INT. OFFICE - DAY',
        slugline: 'INT. OFFICE - DAY',
        charCount: 400,
        elements: [],
        rawText: '',
        contentHash: 'h0',
        status: 'cached' as const
      },
      {
        id: 'chunk-1',
        chunkIndex: 1,
        partNumber: 2,
        sceneStart: 2,
        sceneEnd: 2,
        title: 'Sc. 2: EXT. STREET - NIGHT',
        slugline: 'EXT. STREET - NIGHT',
        charCount: 520,
        elements: [],
        rawText: '',
        contentHash: 'h1',
        status: 'idle' as const
      }
    ];

    const html = renderToStaticMarkup(
      React.createElement(SceneSidebar, {
        chunks: sampleChunks,
        activeChunkIndex: 0,
        isPlaying: false,
        onSelectChunk: () => {},
        onStartBatchProcess: () => {},
        onStopBatchProcess: () => {},
        batchState: {
          isRunning: true,
          totalCount: 2,
          completedCount: 1,
          skippedCount: 0,
          failedCount: 0,
          currentChunkIndex: 1,
          queuedIndices: [1],
          waitingSeconds: 6,
          waitingReason: 'Pacing requests to protect per-minute quota',
          statusMessage: null,
          stoppedByUser: false
        }
      })
    );

    expect(html).toContain('Batch 1/2');
    expect(html).toContain('Stop All');
    expect(html).toContain('Pacing (6s)');
    expect(html).toContain('Queued');
  });
});
