import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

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
    }
  ],
  build: {
    outDir: 'dist-tauri'
  }
});
