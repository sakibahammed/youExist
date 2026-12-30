import { defineConfig } from 'vite';

export default defineConfig({
  build: {
    target: 'es2022',
    // Phaser alone is ~1.5 MB minified (~415 KB gzipped); the spec budget is 5 MB first load.
    chunkSizeWarningLimit: 2000,
  },
});
