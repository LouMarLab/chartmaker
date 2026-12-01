import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('.', import.meta.url));
const repoRoot = fileURLToPath(new URL('../../../..', import.meta.url));

/**
 * Test harness pages (not part of the app): `index.html` = chart gallery for visual regression, `perf.html` = §5
 * performance pages. Built into `e2e/harness/dist` (gitignored) and served by `vite preview` on port 4175.
 */
export default defineConfig({
  root,
  logLevel: 'warn',
  server: { fs: { allow: [repoRoot] } },
  worker: { format: 'es' },
  build: {
    target: 'es2022',
    outDir: 'dist',
    emptyOutDir: true,
    chunkSizeWarningLimit: 4000,
    rollupOptions: { input: { index: `${root}index.html`, perf: `${root}perf.html` } },
  },
});
