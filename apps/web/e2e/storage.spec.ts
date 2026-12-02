/**
 * Product owner, 2026-12-02: **no keeping of uploaded data.** Data lives in the tab only and is lost when the tab is
 * closed or reloaded; nothing is saved to a database for now.
 *
 * Upload → filter → chart → save a chart and a chart style (local IndexedDB definitions: the preview runs without a
 * backend) → visit the data-heavy pages → dump every browser store of the origin: localStorage, sessionStorage,
 * every IndexedDB database and object store, Cache Storage, the origin-private file system and cookies. Asserted:
 * none holds a value from the uploaded files (sentinel strings and numbers injected into synthetic copies; with
 * `CHARTMAKER_SAMPLE_DATA` also the real workbooks' activity names and ids), every IndexedDB value passes the
 * backend's row-data heuristic, and a reload or a new tab starts with no data.
 *
 * The real variant never prints a file value: failures report counts only.
 */
import { rmSync } from 'node:fs';
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { looksLikeRowData } from '../../../packages/contracts/src/validation/row-data';
import { chartSvg, closeParseReport, gotoPage, pickFirstTeam, uploadFiles, waitForParseReport } from './support/app';
import { REAL, SYNTHETIC, realDataMissing } from './support/paths';
import { columnTexts, injectSentinels, tempDir } from './support/workbooks';

interface StorageDump {
  local: Record<string, string>;
  session: Record<string, string>;
  idb: Record<string, Record<string, unknown[]>>;
  caches: Record<string, string[]>;
  opfs: string[];
  cookie: string;
}

/** Everything the origin keeps in the browser, as JSON-able data. */
async function dumpStorage(page: Page): Promise<StorageDump> {
  return page.evaluate(async () => {
    const out: StorageDump = { local: {}, session: {}, idb: {}, caches: {}, opfs: [], cookie: document.cookie };
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i)!;
      out.local[k] = localStorage.getItem(k) ?? '';
    }
    for (let i = 0; i < sessionStorage.length; i++) {
      const k = sessionStorage.key(i)!;
      out.session[k] = sessionStorage.getItem(k) ?? '';
    }
    const plain = (v: unknown): unknown => {
      if (v instanceof ArrayBuffer || ArrayBuffer.isView(v)) return `[binary ${(v as ArrayBuffer).byteLength} bytes]`;
      if (v instanceof Blob) return `[blob ${v.size} bytes]`;
      return v;
    };
    for (const info of await indexedDB.databases()) {
      if (!info.name) continue;
      const db = await new Promise<IDBDatabase>((res, rej) => {
        const r = indexedDB.open(info.name!);
        r.onsuccess = () => res(r.result);
        r.onerror = () => rej(r.error);
      });
      const stores: Record<string, unknown[]> = {};
      for (const name of [...db.objectStoreNames]) {
        stores[name] = await new Promise<unknown[]>((res, rej) => {
          const r = db.transaction(name, 'readonly').objectStore(name).getAll();
          r.onsuccess = () => res((r.result as unknown[]).map(plain));
          r.onerror = () => rej(r.error);
        });
      }
      db.close();
      out.idb[info.name] = stores;
    }
    if ('caches' in self) {
      for (const key of await caches.keys()) {
        const cache = await caches.open(key);
        out.caches[key] = await Promise.all((await cache.keys()).map(async (req) => `${req.url}\n${(await (await cache.match(req))?.text()) ?? ''}`));
      }
    }
    const walk = async (dir: FileSystemDirectoryHandle, prefix: string): Promise<void> => {
      for await (const [name, h] of (dir as unknown as { entries(): AsyncIterable<[string, FileSystemHandle]> }).entries()) {
        out.opfs.push(`${prefix}${name}`);
        if (h.kind === 'directory') await walk(h as FileSystemDirectoryHandle, `${prefix}${name}/`);
      }
    };
    try {
      await walk(await navigator.storage.getDirectory(), '');
    } catch {
      // No OPFS in this browser.
    }
    return out;
  });
}

/** Needles found in a dump (the caller decides whether to print them). */
function leaks(dump: StorageDump, needles: readonly string[]): string[] {
  const text = JSON.stringify(dump);
  return needles.filter((n) => text.includes(n));
}

/** Asserts the dump holds none of the needles and every IndexedDB value is configuration, not rows. */
function assertClean(dump: StorageDump, needles: readonly string[], printable: boolean, when: string): void {
  const found = leaks(dump, needles);
  expect(found.length, `${when}: values from the uploaded files in browser storage${printable ? `: ${found.slice(0, 5).join(', ')}` : ''}`).toBe(0);
  for (const [db, stores] of Object.entries(dump.idb))
    for (const [store, values] of Object.entries(stores))
      for (const v of values) expect(looksLikeRowData(v), `${when}: ${db}/${store} holds something that looks like row data`).toBe(false);
  expect(dump.opfs, `${when}: files in the origin-private file system`).toEqual([]);
  expect(Object.keys(dump.caches), `${when}: Cache Storage`).toEqual([]);
  expect(dump.cookie, `${when}: cookies`).toBe('');
  expect(Object.keys(dump.session), `${when}: sessionStorage`).toEqual([]);
}

async function noDataLoaded(page: Page): Promise<void> {
  await page.goto('/#/explore');
  await expect(page.getByRole('heading', { name: 'No data loaded' })).toBeVisible();
  await page.goto('/#/');
  await expect(page.getByRole('heading', { name: 'Loaded datasets' })).toHaveCount(0);
}

async function cookiesOf(context: BrowserContext): Promise<number> {
  return (await context.cookies()).length;
}

/** Upload → chart → saves → data pages, then the storage audit, a reload and a new tab. */
async function run(page: Page, context: BrowserContext, files: string[], needles: string[], printable: boolean): Promise<void> {
  await page.goto('/#/');
  await uploadFiles(page, files);
  await waitForParseReport(page);
  await closeParseReport(page);

  await gotoPage(page, 'Explore');
  await expect(chartSvg(page)).toBeVisible();
  await pickFirstTeam(page);
  await expect(chartSvg(page)).toBeVisible();
  const actions = page.getByRole('toolbar', { name: 'Chart actions' });
  // Save a chart (local definitions store = IndexedDB, configuration only).
  await actions.getByRole('button', { name: 'Save', exact: true }).click();
  const save = page.getByRole('dialog', { name: 'Save chart' });
  await save.getByRole('textbox', { name: 'Name' }).fill('Storage audit chart');
  await save.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('region', { name: 'Notifications' }).getByText('Chart saved')).toBeVisible();
  // Save a chart style.
  await actions.getByRole('button', { name: 'Chart style' }).click();
  await page.getByRole('menuitem', { name: 'Save as chart style…' }).click();
  const style = page.getByRole('dialog', { name: 'Save as chart style' });
  await style.getByRole('textbox', { name: 'Name' }).fill('Storage audit style');
  await style.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('region', { name: 'Notifications' }).getByText('Chart style saved')).toBeVisible();

  for (const name of ['Data', 'Checks', 'Dashboards', 'Rebalancing', 'Home']) {
    await gotoPage(page, name);
    await page.waitForLoadState('networkidle');
  }

  const dump = await dumpStorage(page);
  // The definitions really went to IndexedDB (configuration), so the audit looked at a non-empty store.
  const idbText = JSON.stringify(dump.idb);
  expect(idbText).toContain('Storage audit chart');
  expect(idbText).toContain('Storage audit style');
  assertClean(dump, needles, printable, 'after upload, chart and saves');
  expect(await cookiesOf(context)).toBe(0);

  // Reload: the data is gone (it lived in the tab only), and storage is still clean.
  await page.reload();
  await noDataLoaded(page);
  assertClean(await dumpStorage(page), needles, printable, 'after reload');

  // Close the tab: a new tab of the same browser starts with no data.
  const fresh = await context.newPage();
  await page.close();
  await noDataLoaded(fresh);
  assertClean(await dumpStorage(fresh), needles, printable, 'in a new tab');
}

test('uploaded data is not kept: no file value in browser storage; reload or a new tab start empty (synthetic)', async ({ page, context }) => {
  test.setTimeout(240_000);
  const tmp = tempDir('chartmaker-e2e-storage-');
  try {
    const q = await injectSentinels(SYNTHETIC.queries, tmp, 'p6-queries.xlsx', [
      { sheet: 'Query2', header: 'Activity Name', prefix: 'ZQXSTORE-ACTNAME' },
      { sheet: 'Query2', header: 'Activity ID', prefix: 'ZQXSTORE-ACTID' },
      { sheet: 'Query3', header: 'Comment', prefix: 'ZQXSTORE-COMMENT' },
    ]);
    const p = await injectSentinels(SYNTHETIC.pva, tmp, 'pva-mini.xlsx', [{ sheet: 'Raw Data (Parsed)', header: 'Description', prefix: 'ZQXSTORE-PSRDESC' }], [7319.37, 8642.19, 9517.73]);
    const needles = [...q.strings, ...p.strings, ...p.numbers.map(String)];
    expect(needles.length).toBeGreaterThan(50);
    await run(page, context, [p.path, q.path], needles, true);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test('uploaded data is not kept: no file value in browser storage; reload or a new tab start empty (real files)', async ({ page, context }) => {
  const missing = realDataMissing();
  test.skip(missing !== null, missing ?? '');
  test.setTimeout(300_000);
  // Activity names and ids of both P6 sources (long enough to be unambiguous). Never printed.
  const texts = [
    ...(await columnTexts(REAL.queries, 'Query2', 'Activity Name')),
    ...(await columnTexts(REAL.queries, 'Query2', 'Activity ID')),
    ...(await columnTexts(REAL.rebalancing, 'P6_Data', 'Activity Name')),
  ].filter((t) => t.length >= 8);
  const needles = [...new Set(texts)];
  expect(needles.length).toBeGreaterThan(100);
  await run(page, context, [REAL.queries, REAL.rebalancing], needles, false);
});
