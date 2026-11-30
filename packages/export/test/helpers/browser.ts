/**
 * Runs the browser code paths (Canvas PNG, svg2pdf PDF, image-mode PPTX) in headless Chromium via Playwright.
 * The package (plus fixtures) is bundled with esbuild into one ES module and served from a fake origin through
 * `page.route`, together with the bundled font files. Results come back as base64.
 *
 * Playwright is pre-installed globally in this environment (not a package dependency); when it cannot be loaded
 * the browser suites are skipped with a message.
 */
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ORIGIN = 'http://export.test';
const here = fileURLToPath(new URL('.', import.meta.url));

interface PwPage {
  route(url: string, handler: (route: { request(): { url(): string }; fulfill(o: { status?: number; contentType?: string; body: string | Buffer }): Promise<void> }) => Promise<void>): Promise<void>;
  goto(url: string): Promise<unknown>;
  waitForFunction(fn: string, arg?: unknown, opts?: { timeout?: number }): Promise<unknown>;
  evaluate<T>(fn: string): Promise<T>;
  on(event: 'console' | 'pageerror', fn: (m: { text?(): string; message?: string }) => void): void;
}
interface PwBrowser {
  newPage(): Promise<PwPage>;
  close(): Promise<void>;
}

/** A page with the export bundle loaded (`window.CM`). */
export interface BrowserHarness {
  /** Evaluates an async expression in the page (`CM` is the bundle's exports). */
  run<T>(body: string): Promise<T>;
  close(): Promise<void>;
}

let bundle: Promise<string> | null = null;

async function buildBundle(): Promise<string> {
  const esbuild = await import('esbuild');
  const out = await esbuild.build({
    entryPoints: [fileURLToPath(new URL('./browser-entry.ts', import.meta.url))],
    bundle: true,
    format: 'esm',
    platform: 'browser',
    target: 'es2022',
    write: false,
    logLevel: 'silent',
    external: ['html2canvas', 'dompurify', 'canvg', 'node:*'],
    loader: { '.json': 'json' },
  });
  return out.outputFiles[0]?.text ?? '';
}

/** Loads Playwright, or returns `null` (with the reason) when it is unavailable. */
export function loadPlaywright(): { chromium: { launch(): Promise<PwBrowser> } } | string {
  try {
    const require = createRequire(import.meta.url);
    return require('playwright') as { chromium: { launch(): Promise<PwBrowser> } };
  } catch (e) {
    return `Playwright not available (${(e as Error).message.split('\n')[0]})`;
  }
}

/** Launches Chromium with the export bundle. */
export async function openHarness(): Promise<BrowserHarness> {
  const pw = loadPlaywright();
  if (typeof pw === 'string') throw new Error(pw);
  bundle ??= buildBundle();
  const js = await bundle;
  const browser = await pw.chromium.launch();
  const page = await browser.newPage();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message ?? String(e)));
  await page.route(`${ORIGIN}/**`, async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === '/' || url.pathname === '/index.html') {
      await route.fulfill({ contentType: 'text/html', body: '<!doctype html><html><head><meta charset="utf-8"></head><body><script type="module" src="/bundle.js"></script></body></html>' });
    } else if (url.pathname === '/bundle.js') {
      await route.fulfill({ contentType: 'text/javascript', body: js });
    } else if (url.pathname === '/worker.js') {
      // Module worker: PNG export off the main thread (OffscreenCanvas + self.fonts).
      await route.fulfill({
        contentType: 'text/javascript',
        body: `import '/bundle.js';
self.onmessage = async (e) => {
  try {
    const CM = self.CM;
    const bytes = await CM.exportPngBytes(CM.fixtures.shadedGapScene(320, 200), { scale: e.data.scale, meta: CM.fixtures.META });
    self.postMessage({ png: CM.toBase64(bytes), fonts: self.fonts ? self.fonts.check('600 12px Inter') : null, hasDocument: typeof document !== 'undefined' });
  } catch (err) { self.postMessage({ error: String(err && err.stack || err) }); }
};`,
      });
    } else if (url.pathname.startsWith('/fonts/')) {
      const name = url.pathname.slice('/fonts/'.length).replace(/[^\w.-]/g, '');
      const body = await readFile(`${here}../../assets/fonts/${name}`);
      await route.fulfill({ contentType: name.endsWith('.woff2') ? 'font/woff2' : 'font/ttf', body });
    } else {
      await route.fulfill({ status: 404, body: 'not found' });
    }
  });
  await page.goto(`${ORIGIN}/`);
  await page.waitForFunction('window.CM !== undefined', undefined, { timeout: 30_000 }).catch(() => {
    throw new Error(`Bundle did not load: ${errors.join('; ')}`);
  });
  return {
    run: <T>(body: string) => page.evaluate<T>(`(async () => { const CM = window.CM; ${body} })()`),
    close: () => browser.close(),
  };
}

/** Decodes base64 from the page. */
export const b64 = (s: string): Uint8Array => new Uint8Array(Buffer.from(s, 'base64'));
