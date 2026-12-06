import { app, BrowserWindow, protocol, net, shell } from 'electron';
import fs from 'node:fs';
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
    trafficLightPosition: { x: 18, y: 18 },
    backgroundColor: '#121316',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      nodeIntegration: false,
      contextIsolation: true
    }
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://') || url.startsWith('http://')) {
      shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  if (process.env.VITE_DEV_SERVER_URL) {
    mainWindow.loadURL(process.env.VITE_DEV_SERVER_URL);
  } else {
    mainWindow.loadFile(path.join(__dirname, '../dist/index.html'));
  }

  mainWindow.webContents.on('console-message', (_event, level, message, line, sourceId) => {
    console.log(`[Renderer Console ${level}] ${message} (${sourceId}:${line})`);
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

function extractAudioFilename(requestUrl: string): string {
  try {
    const url = new URL(requestUrl);
    let raw = decodeURIComponent(url.pathname).replace(/^\/+/, '').replace(/\/+$/, '');
    if (!raw || raw === '') {
      raw = decodeURIComponent(url.hostname).replace(/\/+$/, '');
    }
    return path.basename(raw);
  } catch {
    return path.basename(requestUrl.replace(/^audio:\/+/i, '').replace(/\/+$/, ''));
  }
}

app.whenReady().then(() => {
  // Setup audio:// protocol handler to serve cached wav/mp3 files
  protocol.handle('audio', async (request) => {
    try {
      const filename = extractAudioFilename(request.url);
      const filePath = path.join(AUDIO_CACHE_DIR, filename);

      if (!fs.existsSync(filePath)) {
        console.warn(`[audio protocol 404] "${request.url}" -> "${filePath}" not found`);
        return new Response('Audio file not found', { status: 404 });
      }

      console.log(`[audio protocol 200] Serving "${filename}" (${fs.statSync(filePath).size} bytes)`);

      const stat = fs.statSync(filePath);
      const ext = path.extname(filePath).toLowerCase();
      const mimeType = ext === '.mp3' ? 'audio/mpeg' : ext === '.ogg' ? 'audio/ogg' : 'audio/wav';

      const rangeHeader = request.headers.get('range');
      if (rangeHeader) {
        const parts = rangeHeader.replace(/bytes=/, '').split('-');
        const start = parseInt(parts[0], 10);
        const end = parts[1] ? parseInt(parts[1], 10) : stat.size - 1;
        const chunkSize = end - start + 1;

        const buffer = Buffer.alloc(chunkSize);
        const fd = fs.openSync(filePath, 'r');
        fs.readSync(fd, buffer, 0, chunkSize, start);
        fs.closeSync(fd);

        return new Response(buffer, {
          status: 206,
          headers: {
            'Content-Type': mimeType,
            'Content-Range': `bytes ${start}-${end}/${stat.size}`,
            'Content-Length': chunkSize.toString(),
            'Accept-Ranges': 'bytes'
          }
        });
      }

      const fileBuffer = fs.readFileSync(filePath);
      return new Response(fileBuffer, {
        status: 200,
        headers: {
          'Content-Type': mimeType,
          'Content-Length': stat.size.toString(),
          'Accept-Ranges': 'bytes'
        }
      });
    } catch (err) {
      console.error('[audio protocol error]', err);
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
