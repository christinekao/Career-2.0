import { defineConfig } from 'vite';
import { readFileSync } from 'node:fs';
import react from '@vitejs/plugin-react';

export default defineConfig({
  root: 'src/renderer',
  base: './',
  plugins: [
    react(),
    {
      name: 'offline-career-workspace',
      generateBundle() {
        // Preserve the same standalone page and relative script used by the personal edition.
        for (const fileName of ['career-workspace.html', 'career-logic.js']) {
          const source = readFileSync(new URL('./src/renderer/' + fileName, import.meta.url));
          this.emitFile({ type: 'asset', fileName, source });
        }
      },
    },
  ],
  build: {
    outDir: '../../dist',
    emptyOutDir: true,
  },
});
