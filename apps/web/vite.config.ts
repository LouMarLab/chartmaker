import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import { exceljsLean } from './build/exceljsLean.ts';

const repoRoot = fileURLToPath(new URL('../..', import.meta.url));

/**
 * Vite config for the Chartmaker SPA. `/api` is proxied to the definitions backend
 * (`dotnet run --project server/src/Chartmaker.Api` → http://localhost:5080). When the backend is not running,
 * the app falls back to a local IndexedDB definition store (see src/definitions).
 */
export default defineConfig({
  // ExcelJS from its sources, without browserify's node polyfills (review n6; build/exceljsLean.ts).
  plugins: [react(), exceljsLean()],
  server: {
    port: 5173,
    strictPort: false,
    proxy: { '/api': { target: 'http://localhost:5080', changeOrigin: false } },
    // The synthetic rebalancing fixture is imported from <repo>/fixtures.
    fs: { allow: [repoRoot] },
  },
  preview: { port: 4173 },
  worker: { format: 'es' },
  build: {
    target: 'es2022',
    // No source maps in the deployable build (n2); `VITE_SOURCEMAP=1 pnpm build` for debugging.
    sourcemap: process.env.VITE_SOURCEMAP === '1',
    chunkSizeWarningLimit: 1500,
  },
});
