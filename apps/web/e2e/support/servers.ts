/**
 * Web servers shared by the Playwright configs (functional e2e, visual regression, performance).
 *
 * - `preview` – the production build of the SPA (`vite build` + `vite preview`, port 4174). Without a backend the app
 *   uses its IndexedDB definition store (the offline path).
 * - `backend` – the real ASP.NET Core definitions API in Development (dev-stub user) on port 5199, serving the SAME
 *   build with its CSP and security headers, on a throw-away SQLite file in the OS temp dir. Set
 *   `CHARTMAKER_E2E_BACKEND=0` to run without it (backend-only assertions then skip).
 * - `harness` – the test harness pages in `e2e/harness` (chart gallery for visual regression, perf pages), port 4175.
 *
 * Playwright starts the servers in array order and waits for each URL, so the first entry builds `dist/` before the
 * backend starts serving it.
 */
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

type WebServer = {
  command: string;
  url: string;
  reuseExistingServer: boolean;
  timeout: number;
  cwd?: string;
  env?: Record<string, string>;
  stdout?: 'pipe' | 'ignore';
  stderr?: 'pipe' | 'ignore';
};

/** apps/web */
export const WEB_DIR = resolve(fileURLToPath(new URL('../..', import.meta.url)));
/** Repository root. */
export const REPO_ROOT = resolve(WEB_DIR, '../..');

/** Ports (overridable, e.g. to run two checkouts' suites side by side): CHARTMAKER_E2E_{PREVIEW,BACKEND,HARNESS}_PORT. */
const port = (name: string, fallback: number): number => Number(process.env[`CHARTMAKER_E2E_${name}_PORT`] ?? '') || fallback;
export const PREVIEW_PORT = port('PREVIEW', 4174);
export const BACKEND_PORT = port('BACKEND', 5199);
export const HARNESS_PORT = port('HARNESS', 4175);
export const PREVIEW_URL = `http://localhost:${PREVIEW_PORT}`;
export const BACKEND_URL = `http://127.0.0.1:${BACKEND_PORT}`;
export const HARNESS_URL = `http://localhost:${HARNESS_PORT}`;

/** Whether the e2e run starts the real backend (default yes; `CHARTMAKER_E2E_BACKEND=0` turns it off). */
export const WITH_BACKEND = process.env.CHARTMAKER_E2E_BACKEND !== '0';

const reuse = !process.env.CI;

/** The production build served by `vite preview`. */
export const previewServer: WebServer = {
  command: `pnpm exec vite build && pnpm exec vite preview --port ${PREVIEW_PORT} --strictPort`,
  url: PREVIEW_URL,
  cwd: WEB_DIR,
  reuseExistingServer: reuse,
  timeout: 180_000,
};

/** Throw-away SQLite database of the e2e backend (deleted before every start). */
export const BACKEND_DB = join(tmpdir(), 'chartmaker-e2e-backend', BACKEND_PORT === 5199 ? 'e2e.db' : `e2e-${BACKEND_PORT}.db`);

/** The real backend (Development, dev-stub auth) serving `apps/web/dist`. */
export const backendServer: WebServer = {
  command: `mkdir -p "${join(tmpdir(), 'chartmaker-e2e-backend')}" && rm -f "${BACKEND_DB}" "${BACKEND_DB}-shm" "${BACKEND_DB}-wal" && dotnet run --project src/Chartmaker.Api --no-launch-profile`,
  url: `${BACKEND_URL}/health`,
  cwd: join(REPO_ROOT, 'server'),
  reuseExistingServer: reuse,
  timeout: 300_000,
  env: {
    ASPNETCORE_ENVIRONMENT: 'Development',
    ASPNETCORE_URLS: BACKEND_URL,
    ConnectionStrings__Chartmaker: `Data Source=${BACKEND_DB}`,
    Spa__Path: join(WEB_DIR, 'dist'),
    DOTNET_CLI_TELEMETRY_OPTOUT: '1',
    DOTNET_NOLOGO: '1',
  },
};

/** Visual / perf harness pages (separate Vite build rooted at e2e/harness). */
export const harnessServer: WebServer = {
  command: `pnpm exec vite build --config e2e/harness/vite.config.ts && pnpm exec vite preview --config e2e/harness/vite.config.ts --port ${HARNESS_PORT} --strictPort`,
  url: HARNESS_URL,
  cwd: WEB_DIR,
  reuseExistingServer: reuse,
  timeout: 180_000,
};
