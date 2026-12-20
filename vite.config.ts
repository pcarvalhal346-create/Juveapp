import { defineConfig } from 'vitest/config';

export default defineConfig({
  base: './',
  build: {
    target: 'es2020',
    rollupOptions: { output: { manualChunks: { three: ['three'] } } },
  },
  test: { include: ['tests/**/*.test.ts'], testTimeout: 60000 },
});
