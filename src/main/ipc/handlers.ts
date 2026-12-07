import { ipcMain, dialog, shell, app, type WebContents } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { configStore, AppConfigData } from '../services/configStore';
import { googleAuthService } from '../services/googleAuth';
import { googleDocsService } from '../services/googleDocs';
import { cleanDocsOutline } from '../services/outlineCleaner';
import type { OutlineCleanResult } from '../../shared/outlineClean';
import {
  googleDocToFountain,
  elementsToFountain,
  renderFountainToPdf,
  sanitizePdfFilename
} from '../services/fountainExport';
import { createKindleEpub } from '../services/kindleExport';
import type { KindleExportOptions, PdfExportOptions } from '../../renderer/types/screenplay';
import { geminiDramatistService } from '../services/geminiDramatist';
import { geminiTTSService, GEMINI_PREBUILT_VOICES } from '../services/geminiTTS';
import { listAvailableGeminiModels } from '../services/geminiModels';
import { getLivePricing } from '../services/livePricing';
import { cacheManager, AUDIO_CACHE_DIR } from '../services/cacheManager';
import { exportScreenplayWav, getAudioDuration } from '../services/screenplayAudio';

function validateAudioHashes(hashes: unknown): asserts hashes is string[] {
  if (!Array.isArray(hashes) || hashes.some(hash => typeof hash !== 'string' || !/^[a-f0-9]{8}$/.test(hash))) {
    throw new Error('Invalid screenplay audio parts.');
  }
}

function notifyAudioCacheChanged(sender: WebContents, hash?: string) {
  if (!sender.isDestroyed()) sender.send('cache:audioChanged', hash);
}

export function registerIpcHandlers() {
  let outlineRun: { senderId: number; stop: AbortController } | undefined;
  // Shell
  ipcMain.handle('shell:openExternal', async (_, url: string) => {
    if (url && (url.startsWith('https://') || url.startsWith('http://'))) {
      await shell.openExternal(url);
      return { success: true };
    }
    return { success: false };
  });

  // Config
  ipcMain.handle('config:get', async () => {
    return configStore.get();
  });

  ipcMain.handle('config:save', async (_, updates: Partial<AppConfigData>) => {
    return configStore.save(updates);
  });

  // Auth
  ipcMain.handle('auth:status', async () => {
    return googleAuthService.getStatus();
  });

  ipcMain.handle('auth:login', async () => {
    return googleAuthService.startAuthFlow();
  });

  ipcMain.handle('auth:reset', async () => {
    return googleAuthService.resetAuth();
  });

  // Docs
  ipcMain.handle('docs:get', async (_, docId: string) => {
    return googleDocsService.getDoc(docId);
  });

  ipcMain.handle('docs:list', async (_, query?: string) => {
    return googleDocsService.listDriveDocs(query);
  });

  ipcMain.handle('docs:cleanOutline', async (event, docId: string): Promise<OutlineCleanResult> => {
    if (process.platform !== 'darwin') {
      return { status: 'incomplete', message: 'Clean Outline requires Google Chrome on macOS.' };
    }
    if (typeof docId !== 'string' || !/^[\w-]+$/.test(docId) || docId.startsWith('sample_')) {
      return { status: 'incomplete', message: 'Load a Google Docs screenplay before cleaning its outline.' };
    }
    if (outlineRun) return { status: 'incomplete', message: 'An outline cleanup is already running.' };

    const stop = new AbortController();
    const stopOnClose = () => stop.abort();
    const sender = event.sender;
    outlineRun = { senderId: sender.id, stop };
    sender.once('destroyed', stopOnClose);
    try {
      const outlineSource = await googleDocsService.getOutlineSource(
        docId, AbortSignal.any([stop.signal, AbortSignal.timeout(15_000)])
      );
      return await cleanDocsOutline(docId, outlineSource, progress => {
        if (!sender.isDestroyed()) sender.send('docs:outlineProgress', progress);
      }, stop.signal);
    } catch (error) {
      if (stop.signal.aborted) return { status: 'stopped' };
      const message = googleAuthService.isAuthError(error)
        ? 'Reconnect Google Drive in TableRead, then try again.'
        : 'TableRead could not verify the screenplay tab with Google Docs. Check the connection and try again.';
      return { status: 'incomplete', message };
    } finally {
      sender.removeListener('destroyed', stopOnClose);
      outlineRun = undefined;
    }
  });

  ipcMain.handle('docs:stopOutlineClean', (event) => {
    if (outlineRun?.senderId === event.sender.id) outlineRun.stop.abort();
  });

  ipcMain.handle('docs:getLastDocument', async () => {
    return cacheManager.getLastDocument();
  });

  ipcMain.handle('docs:saveLastDocument', async (_, doc) => {
    return cacheManager.saveLastDocument(doc);
  });

  ipcMain.handle(
    'docs:exportPdf',
    async (_, options: PdfExportOptions) => {
      const omitWriterDetails = options.omitWriterDetails === true;
      let fountainText = '';
      let docTitle = options.title || 'Screenplay';

      if (options.docId && !options.docId.startsWith('sample_')) {
        const rawDoc = await googleDocsService.getRawDoc(options.docId);
        if (rawDoc.title) {
          docTitle = rawDoc.title;
        }
        fountainText = googleDocToFountain(rawDoc, omitWriterDetails);
      } else if (options.elements && options.elements.length > 0) {
        fountainText = elementsToFountain(docTitle, options.elements, omitWriterDetails);
      } else {
        throw new Error('No screenplay content is currently loaded to export.');
      }

      const defaultFilename = `${sanitizePdfFilename(docTitle)}.pdf`;
      const downloadsDir = app.getPath('downloads');
      const saveResult = await dialog.showSaveDialog({
        title: 'Export Screenplay PDF',
        defaultPath: path.join(downloadsDir, defaultFilename),
        filters: [{ name: 'PDF Document', extensions: ['pdf'] }]
      });

      if (saveResult.canceled || !saveResult.filePath) {
        return { success: false, canceled: true };
      }

      const { pdfPath } = await renderFountainToPdf(fountainText, saveResult.filePath);
      shell.showItemInFolder(pdfPath);

      return { success: true, canceled: false, filePath: pdfPath };
    }
  );

  ipcMain.handle('docs:exportKindle', async (_, options: KindleExportOptions) => {
    const epub = createKindleEpub(options);
    const saveResult = await dialog.showSaveDialog({
      title: 'Export Screenplay for Kindle',
      defaultPath: path.join(app.getPath('downloads'), `${sanitizePdfFilename(options.title)}.epub`),
      filters: [{ name: 'Kindle EPUB', extensions: ['epub'] }]
    });
    if (saveResult.canceled || !saveResult.filePath) {
      return { success: false, canceled: true };
    }

    const filePath = /\.epub$/i.test(saveResult.filePath) ? saveResult.filePath : `${saveResult.filePath}.epub`;
    const directory = await fs.promises.mkdtemp(path.join(path.dirname(filePath), '.tableread-epub-'));
    const temporaryFile = path.join(directory, 'screenplay.epub');
    try {
      await fs.promises.writeFile(temporaryFile, epub);
      if (filePath === saveResult.filePath) {
        await fs.promises.rename(temporaryFile, filePath);
      } else {
        // The save dialog only confirmed the literal path it returned.
        await fs.promises.link(temporaryFile, filePath);
      }
    } finally {
      await fs.promises.rm(directory, { recursive: true, force: true });
    }
    shell.showItemInFolder(filePath);
    return { success: true, canceled: false, filePath };
  });

  ipcMain.handle('docs:exportAudio', async (event, title: string, audioHashes: unknown) => {
    validateAudioHashes(audioHashes);
    if (!audioHashes.length) throw new Error('There are no audio parts to export.');

    const getSourcePaths = () => audioHashes.map((hash, index) => {
      const source = cacheManager.getAudioPath(hash);
      if (!source) throw new Error(`Audio part ${index + 1} is missing. Process it and try again.`);
      return source;
    });

    const sender = event.sender;
    const stop = new AbortController();
    const stopOnClose = () => stop.abort();
    sender.once('destroyed', stopOnClose);
    try {
      getSourcePaths();
      const result = await dialog.showSaveDialog({
        title: 'Export Screenplay Audio',
        defaultPath: path.join(app.getPath('downloads'), `${sanitizePdfFilename(title)}.wav`),
        filters: [{ name: 'WAV Audio', extensions: ['wav'] }]
      });
      if (result.canceled || !result.filePath || stop.signal.aborted) return { canceled: true };

      const destinationDirectory = await fs.promises.realpath(path.dirname(result.filePath));
      if (destinationDirectory === await fs.promises.realpath(AUDIO_CACHE_DIR)) {
        throw new Error('Choose a folder outside TableRead’s audio cache.');
      }
      const destination = path.join(destinationDirectory, path.basename(result.filePath));
      await exportScreenplayWav(getSourcePaths(), destination, stop.signal);
      shell.showItemInFolder(destination);
      return { canceled: false, filePath: destination };
    } catch (error) {
      notifyAudioCacheChanged(sender);
      throw error;
    } finally {
      sender.removeListener('destroyed', stopOnClose);
    }
  });

  // AI & Generation
  ipcMain.handle(
    'ai:dramatize',
    async (
      _,
      {
        promptText,
        dramatistHash,
        customSystemPrompt,
        continuityContext
      }: {
        promptText: string;
        dramatistHash: string;
        customSystemPrompt?: string;
        continuityContext?: { prevTailText?: string; isSceneContinuation?: boolean };
      }
    ) => {
      return geminiDramatistService.dramatizeChunk(
        promptText,
        dramatistHash,
        customSystemPrompt,
        continuityContext
      );
    }
  );

  ipcMain.handle('ai:generateTTS', async (event, options) => {
    const savedPath = await geminiTTSService.generateAudio(options);
    notifyAudioCacheChanged(event.sender, options.audioHash);
    return {
      audioPath: savedPath,
      audioUrl: `audio://localhost/${path.basename(savedPath)}`
    };
  });

  ipcMain.handle('ai:listModels', async (_, apiKey?: string) => {
    return listAvailableGeminiModels(apiKey);
  });

  ipcMain.handle('pricing:get', async (_, forceRefresh?: boolean) => {
    return getLivePricing(forceRefresh === true);
  });

  ipcMain.handle('voices:list', async () => {
    return geminiTTSService.listVoices();
  });

  ipcMain.handle(
    'voices:search',
    async (
      _,
      params?: {
        search?: string;
        gender?: string;
        languageCode?: string;
        type?: string;
        pageSize?: number;
        pageToken?: string;
      }
    ) => {
      return geminiTTSService.searchVoices(params || {});
    }
  );

  ipcMain.handle(
    'voices:create',
    async (
      _,
      params: {
        name: string;
        prompt: string;
        baseVoice?: string;
        remixFromVoiceId?: string;
        gender?: 'male' | 'female' | 'neutral';
        languageCode?: string;
      }
    ) => {
      return geminiTTSService.createCustomVoice(params);
    }
  );

  ipcMain.handle(
    'voices:replicate',
    async (
      _,
      params: {
        name: string;
        sourceAudioPath: string;
        consentAudioPath: string;
        languageCode?: string;
        gender?: 'male' | 'female' | 'neutral';
        store?: boolean;
      }
    ) => {
      return geminiTTSService.replicateVoice(params);
    }
  );

  ipcMain.handle(
    'voices:update',
    async (_, { voiceId, updates }: { voiceId: string; updates: any }) => {
      return geminiTTSService.updateCustomVoice(voiceId, updates);
    }
  );

  ipcMain.handle('voices:delete', async (_, voiceId: string) => {
    return geminiTTSService.deleteCustomVoice(voiceId);
  });

  ipcMain.handle('voices:rename', async (_, { voiceId, newName }: { voiceId: string; newName: string }) => {
    return geminiTTSService.renameCustomVoice(voiceId, newName);
  });

  ipcMain.handle(
    'voices:preview',
    async (
      _,
      params: {
        voiceId?: string;
        prompt?: string;
        baseVoice?: string;
        languageCode?: string;
        sampleText?: string;
      }
    ) => {
      return geminiTTSService.previewVoice(params);
    }
  );

  // Cache
  ipcMain.handle('cache:hasAudio', async (_, audioHash: string) => {
    return cacheManager.hasAudio(audioHash);
  });

  ipcMain.handle('cache:audioDurations', async (_, audioHashes: unknown) => {
    validateAudioHashes(audioHashes);
    const uniqueHashes = [...new Set(audioHashes)];
    const durations = new Map<string, number | null>();
    for (let i = 0; i < uniqueHashes.length; i += 16) {
      await Promise.all(uniqueHashes.slice(i, i + 16).map(async hash => {
        const source = cacheManager.getAudioPath(hash);
        durations.set(hash, source ? await getAudioDuration(source) : null);
      }));
    }
    return audioHashes.map(hash => durations.get(hash) ?? null);
  });

  ipcMain.handle('cache:getAudioUrl', async (_, audioHash: string) => {
    const p = cacheManager.getAudioPath(audioHash);
    if (p) {
      return `audio://localhost/${path.basename(p)}`;
    }
    return null;
  });

  ipcMain.handle('cache:getDramatistText', async (_, dramatistHash: string) => {
    return cacheManager.getDramatistText(dramatistHash);
  });

  ipcMain.handle(
    'cache:invalidateChunk',
    async (event, { audioHash, dramatistHash }: { audioHash?: string; dramatistHash?: string }) => {
      cacheManager.invalidateChunk(audioHash, dramatistHash);
      if (audioHash) notifyAudioCacheChanged(event.sender, audioHash);
      return { success: true };
    }
  );

  ipcMain.handle('cache:clear', async (event) => {
    cacheManager.clearCache();
    notifyAudioCacheChanged(event.sender);
    return { success: true };
  });

  ipcMain.handle('cache:stats', async () => {
    return cacheManager.getCacheStats();
  });

  // File Picker
  ipcMain.handle('dialog:pickAudioFile', async (_, title?: string) => {
    const res = await dialog.showOpenDialog({
      title: title || 'Select Audio File',
      filters: [
        { name: 'Audio Files', extensions: ['wav', 'mp3', 'm4a', 'ogg', 'flac', 'webm'] }
      ],
      properties: ['openFile']
    });
    if (!res.canceled && res.filePaths.length > 0) {
      return {
        success: true,
        filePath: res.filePaths[0],
        fileName: path.basename(res.filePaths[0])
      };
    }
    return { success: false };
  });

  ipcMain.handle('dialog:pickCredentialsFile', async () => {
    const res = await dialog.showOpenDialog({
      title: 'Select Google OAuth credentials.json',
      filters: [{ name: 'JSON', extensions: ['json'] }],
      properties: ['openFile']
    });

    if (!res.canceled && res.filePaths.length > 0) {
      const src = res.filePaths[0];
      const targetDir = path.join(process.env.HOME || '', '.tableread', 'credentials');
      if (!fs.existsSync(targetDir)) {
        fs.mkdirSync(targetDir, { recursive: true });
      }
      const target = path.join(targetDir, 'credentials.json');
      fs.copyFileSync(src, target);
      // Invalidate any old client session and clear stale tokens from previous project
      await googleAuthService.resetAuth();
      return { success: true, targetPath: target };
    }
    return { success: false };
  });
}
