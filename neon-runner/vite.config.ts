/// <reference types="vitest" />
import { defineConfig, type Plugin } from 'vite';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * Gera dist/sw.js a partir de sw/sw-template.js, injetando a lista de ficheiros do build
 * (precache completo → o jogo funciona offline) e uma versão única por build.
 */
function serviceWorker(): Plugin {
  return {
    name: 'neon-runner-sw',
    apply: 'build',
    generateBundle(_opts, bundle) {
      const files = Object.keys(bundle).filter((f) => !f.endsWith('.map'));
      const extra = ['./', 'manifest.webmanifest', 'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png'];
      const list = Array.from(new Set([...extra, ...files]));
      const version = Date.now().toString(36);
      const tpl = readFileSync(resolve(process.cwd(), 'sw/sw-template.js'), 'utf8');
      this.emitFile({
        type: 'asset',
        fileName: 'sw.js',
        source: tpl.replace('__PRECACHE__', JSON.stringify(list)).replace('__VERSION__', version),
      });
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [serviceWorker()],
  build: {
    target: 'es2020',
    assetsInlineLimit: 0,
    chunkSizeWarningLimit: 900,
    rollupOptions: {
      output: {
        manualChunks: { three: ['three'] },
      },
    },
  },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    testTimeout: 60000,
  },
});
