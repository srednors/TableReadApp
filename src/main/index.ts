import { app, BrowserWindow, protocol, net } from 'electron';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { registerIpcHandlers } from './ipc/handlers';
import { AUDIO_CACHE_DIR } from './services/cacheManager';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Suppress benign Chromium driver warnings on macOS
app.commandLine.appendSwitch('log-level', '3');

// Register scheme as privileged before app is ready
protocol.registerSchemesAsPrivileged([
  {
    scheme: 'audio',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      stream: true,
      bypassCSP: true
    }
  }
]);

let mainWindow: BrowserWindow | null = null;

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 850,
    minWidth: 960,
    minHeight: 650,
    titleBarStyle: 'hiddenInset',
    backgroundColor: '#121316',
    webPreferences: {
      preload: path.join(__dirname, 'preload.mjs'),
      nodeIntegration: false,
      contextIsolation: true
    }
  });

  if (process.env.VITE_DEV_SERVER_URL) {
    mainWindow.loadURL(process.env.VITE_DEV_SERVER_URL);
  } else {
    mainWindow.loadFile(path.join(__dirname, '../dist/index.html'));
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

app.whenReady().then(() => {
  // Setup audio:// protocol handler to serve cached wav/mp3 files
  protocol.handle('audio', (request) => {
    try {
      const url = new URL(request.url);
      const filename = decodeURIComponent(url.hostname + url.pathname).replace(/^\/+/, '');
      const filePath = path.join(AUDIO_CACHE_DIR, filename);
      return net.fetch(pathToFileURL(filePath).toString());
    } catch (err) {
      console.error('Audio protocol error:', err);
      return new Response('Audio file not found', { status: 404 });
    }
  });

  registerIpcHandlers();
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
