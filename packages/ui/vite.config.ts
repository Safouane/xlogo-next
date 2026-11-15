// SPDX-License-Identifier: Apache-2.0
import { resolve } from 'node:path';
import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  build: {
    outDir: resolve(import.meta.dirname, '../../apps/desktop/dist/renderer'),
    emptyOutDir: true,
    target: 'esnext',
    sourcemap: false,
    modulePreload: { polyfill: false },
    rollupOptions: {
      input: {
        main: resolve(import.meta.dirname, 'index.html'),
        viewer3d: resolve(import.meta.dirname, 'viewer3d.html'),
        chat: resolve(import.meta.dirname, 'chat.html'),
      },
    },
  },
  worker: { format: 'es' },
  // The browser preview needs cross-origin isolation for SharedArrayBuffer, as the app protocol gives it (section 12.2).
  server: {
    port: 5180,
    strictPort: true,
    headers: { 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'require-corp' },
  },
});
