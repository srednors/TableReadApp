import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import electron from 'vite-plugin-electron';
import path from 'node:path';
import { buildSync } from 'esbuild';

function buildPreload() {
  buildSync({
    entryPoints: ['src/preload/index.ts'],
    bundle: true,
    platform: 'node',
    format: 'cjs',
    outfile: 'dist-electron/preload.cjs',
    external: ['electron']
  });
}

function preloadBuilderPlugin() {
  return {
    name: 'preload-builder',
    buildStart() {
      buildPreload();
    },
    handleHotUpdate({ file, server }: any) {
      if (file.includes('src/preload')) {
        buildPreload();
        server.ws.send({ type: 'full-reload' });
      }
    }
  };
}

// Build preload immediately
buildPreload();

export default defineConfig({
  plugins: [
    react(),
    preloadBuilderPlugin(),
    electron([
      {
        entry: 'src/main/index.ts',
        vite: {
          build: {
            outDir: 'dist-electron',
            rollupOptions: {
              external: ['electron', 'googleapis', 'google-auth-library'],
              output: {
                entryFileNames: 'main.js',
                format: 'es'
              }
            }
          }
        }
      }
    ])
  ],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, 'src/renderer')
    }
  },
  server: {
    port: 5173
  }
});
