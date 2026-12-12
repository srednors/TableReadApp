import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const rootDir = fileURLToPath(new URL('.', import.meta.url));
const credentialsFile = process.env.TABLEREAD_GOOGLE_OAUTH_FILE;
let oauthClient: { client_id: string; client_secret: string } | null = null;
if (credentialsFile) {
  const { installed } = JSON.parse(fs.readFileSync(credentialsFile, 'utf8'));
  if (!installed?.client_id || !installed?.client_secret) {
    throw new Error('TABLEREAD_GOOGLE_OAUTH_FILE must point to a Google Desktop OAuth client file.');
  }
  oauthClient = { client_id: installed.client_id, client_secret: installed.client_secret };
}

export default defineConfig({
  base: './',
  plugins: [
    react(),
    {
      name: 'tableread-tauri-entry',
      transformIndexHtml: {
        order: 'pre',
        handler: (html) => html.replace('/src/renderer/main.tsx', '/src/tauri/renderer.ts')
      }
    },
    {
      name: 'tableread-tauri-platform',
      enforce: 'pre',
      resolveId(source, importer) {
        if (source === './platform.node' && importer?.replace(/\\/g, '/').endsWith('/src/tauri/platform.ts')) {
          return path.resolve(rootDir, 'src/tauri/platform.tauri.ts');
        }
        return null;
      }
    }
  ],
  define: {
    __TABLEREAD_DESKTOP_OAUTH__: JSON.stringify(oauthClient)
  },
  build: {
    outDir: 'dist-tauri'
  }
});
