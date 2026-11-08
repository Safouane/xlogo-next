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
      },
    },
  },
  worker: { format: 'es' },
});
