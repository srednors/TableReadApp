import { ipcMain, dialog } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { configStore, AppConfigData } from '../services/configStore';
import { googleAuthService } from '../services/googleAuth';
import { googleDocsService } from '../services/googleDocs';
import { geminiDramatistService } from '../services/geminiDramatist';
import { geminiTTSService, GEMINI_PREBUILT_VOICES } from '../services/geminiTTS';
import { cacheManager, AUDIO_CACHE_DIR } from '../services/cacheManager';

export function registerIpcHandlers() {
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

  // Docs
  ipcMain.handle('docs:get', async (_, docId: string) => {
    return googleDocsService.getDoc(docId);
  });

  ipcMain.handle('docs:list', async (_, query?: string) => {
    return googleDocsService.listDriveDocs(query);
  });

  // AI & Generation
  ipcMain.handle(
    'ai:dramatize',
    async (_, { promptText, dramatistHash, customSystemPrompt }: { promptText: string; dramatistHash: string; customSystemPrompt?: string }) => {
      return geminiDramatistService.dramatizeChunk(promptText, dramatistHash, customSystemPrompt);
    }
  );

  ipcMain.handle('ai:generateTTS', async (_, options) => {
    const savedPath = await geminiTTSService.generateAudio(options);
    return {
      audioPath: savedPath,
      audioUrl: `audio://${path.basename(savedPath)}`
    };
  });

  ipcMain.handle('voices:list', async () => {
    return GEMINI_PREBUILT_VOICES;
  });

  // Cache
  ipcMain.handle('cache:hasAudio', async (_, audioHash: string) => {
    return cacheManager.hasAudio(audioHash);
  });

  ipcMain.handle('cache:getAudioUrl', async (_, audioHash: string) => {
    const p = cacheManager.getAudioPath(audioHash);
    if (p) {
      return `audio://${path.basename(p)}`;
    }
    return null;
  });

  ipcMain.handle('cache:clear', async () => {
    cacheManager.clearCache();
    return { success: true };
  });

  ipcMain.handle('cache:stats', async () => {
    return cacheManager.getCacheStats();
  });

  // File Picker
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
      return { success: true, targetPath: target };
    }
    return { success: false };
  });
}
