/**
 * SPEC §13.8 – security.
 *
 * 1. No data egress: every request of an upload → filter → chart → save (chart, template, filter set) → export →
 *    every page run is intercepted (`context.route('**')`, which also sees worker requests). Asserted:
 *    (i) no request leaves the app origin; (ii) nothing sent to `/api/*` (URL or body) contains a value from the
 *    uploaded files – SENTINEL strings/numbers injected into synthetic copies of the fixtures plus native fixture
 *    values – and no JSON body trips the backend's row-data heuristic (`looksLikeRowData`, the client mirror of
 *    `RowDataGuard`); (iii) definitions really reached the REAL backend and what it stored is clean too.
 * 2. CSP and security headers: the backend serves the built SPA, its assets and the API with the CSP and the other
 *    headers of docs/BACKEND.md, and the app runs under that CSP without a single violation (the Ajv `new Function`
 *    concern of ASSUMPTIONS #28 is asserted not to fire: the browser never compiles schemas).
 *
 * Needs the backend (`CHARTMAKER_E2E_BACKEND` ≠ 0); skips with a message otherwise.
 */
import { rmSync } from 'node:fs';
import { expect, test, type Request } from '@playwright/test';
import { looksLikeRowData } from '../../../packages/contracts/src/validation/row-data';
import {
  captureDownload,
  chartSvg,
  closeParseReport,
  collectProblems,
  cspViolations,
  exportFromExplore,
  filterWeeks,
  gotoPage,
  pickFirstTeam,
  recordCspViolations,
  uploadFiles,
  waitForParseReport,
} from './support/app';
import { SYNTHETIC } from './support/paths';
import { BACKEND_URL, WITH_BACKEND } from './support/servers';
import { columnTexts, injectSentinels, tempDir } from './support/workbooks';

test.skip(
  !WITH_BACKEND,
  'The security suite needs the real backend (CHARTMAKER_E2E_BACKEND=0 turned it off).',
);
test.use({ baseURL: BACKEND_URL });

/** The CSP of docs/BACKEND.md "Hosting and security". */
const CSP_DIRECTIVES = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "worker-src 'self' blob:",
  "connect-src 'self'",
  "object-src 'none'",
  "frame-ancestors 'none'",
  "base-uri 'self'",
];

interface Seen {
  url: string;
  method: string;
  resourceType: string;
  body: string;
}

test('no request carries row data and nothing leaves the origin (upload → filter → chart → save → export)', async ({
  page,
  context,
}) => {
  test.setTimeout(240_000);
  const tmp = tempDir('chartmaker-e2e-security-');
  try {
    // Synthetic copies with sentinels in every text column that only uploaded rows can carry.
    const q = await injectSentinels(SYNTHETIC.queries, tmp, 'p6-queries.xlsx', [
      { sheet: 'Query2', header: 'Activity Name', prefix: 'ZQXSENT-ACTNAME' },
      { sheet: 'Query2', header: 'Activity ID', prefix: 'ZQXSENT-ACTID' },
      { sheet: 'Query3', header: 'Comment', prefix: 'ZQXSENT-COMMENT' },
    ]);
    const r = await injectSentinels(SYNTHETIC.rebalancing, tmp, 'rebalancing-mini.xlsx', [
      { sheet: 'P6_Data', header: 'Activity Name', prefix: 'ZQXSENT-RBNAME' },
    ]);
    const p = await injectSentinels(
      SYNTHETIC.pva,
      tmp,
      'pva-mini.xlsx',
      [{ sheet: 'Raw Data (Parsed)', header: 'Description', prefix: 'ZQXSENT-PSRDESC' }],
      [7319.37, 8642.19, 9517.73],
    );
    const native = await columnTexts(SYNTHETIC.queries, 'Query2', 'Activity Name');
    const needles = [...q.strings, ...r.strings, ...p.strings, ...native, ...p.numbers.map(String)];
    expect(needles.length).toBeGreaterThan(50);

    const seen: Seen[] = [];
    const record = (req: Request): void => {
      seen.push({
        url: req.url(),
        method: req.method(),
        resourceType: req.resourceType(),
        body: req.postDataBuffer()?.toString('utf8') ?? '',
      });
    };
    await context.route('**/*', async (route) => {
      record(route.request());
      await route.continue();
    });
    const problems = collectProblems(page);
    await recordCspViolations(page);

    // Upload → parse report → checks.
    await page.goto('/#/');
    await uploadFiles(page, [p.path, q.path, r.path]);
    await waitForParseReport(page);
    await closeParseReport(page);

    // Filter → chart → save chart, template and filter set.
    await gotoPage(page, 'Explore');
    await expect(chartSvg(page)).toBeVisible();
    await pickFirstTeam(page);
    await filterWeeks(page, '2026-W05', '2026-W45');
    await expect(chartSvg(page).locator('polygon[data-role="band"]').first()).toBeAttached();
    const actions = page.getByRole('toolbar', { name: 'Chart actions' });
    await actions.getByRole('button', { name: 'Save', exact: true }).click();
    const saveChart = page.getByRole('dialog', { name: 'Save chart' });
    await saveChart.getByRole('textbox', { name: 'Name' }).fill('Security run chart');
    await saveChart.getByRole('button', { name: 'Save' }).click();
    await expect(
      page.getByRole('region', { name: 'Notifications' }).getByText('Chart saved'),
    ).toBeVisible();
    await actions.getByRole('button', { name: 'Save as template' }).click();
    const saveTpl = page.getByRole('dialog', { name: 'Save as template' });
    await saveTpl.getByRole('textbox', { name: 'Name' }).fill('Security run template');
    await saveTpl.getByRole('button', { name: 'Save' }).click();
    await expect(
      page.getByRole('region', { name: 'Notifications' }).getByText('Template saved'),
    ).toBeVisible();
    await page
      .getByRole('complementary', { name: 'Filters' })
      .getByRole('button', { name: 'Save current filters as a set' })
      .click();
    const saveSet = page.getByRole('dialog', { name: 'Save filter set' });
    await saveSet.getByRole('textbox', { name: 'Name' }).fill('Security run filters');
    await saveSet.getByRole('button', { name: 'Save' }).click();
    await expect(saveSet).toHaveCount(0);

    // Exports (all produced in the browser).
    await exportFromExplore(page, 'PNG (2×)');
    await exportFromExplore(page, 'SVG (fonts embedded)');
    await exportFromExplore(page, 'PowerPoint slide');
    await exportFromExplore(page, /Filtered data/);
    await gotoPage(page, 'Reports');
    await page
      .getByRole('toolbar', { name: 'Report items' })
      .getByRole('button', { name: 'Add chart' })
      .click();
    await page.getByRole('menuitem', { name: /^Current Explore chart/ }).click();
    await captureDownload(page, () =>
      page
        .getByRole('toolbar', { name: 'Report items' })
        .getByRole('button', { name: 'PDF' })
        .click(),
    );

    // Every other page (checks, insights, rebalancing run on the data in the worker).
    for (const name of [
      'Dashboards',
      'Checks',
      'Insights',
      'Rebalancing',
      'Data',
      'Templates',
      'Settings',
      'Home',
    ]) {
      await gotoPage(page, name);
      await page.waitForLoadState('networkidle');
    }

    // ── assertions ──────────────────────────────────────────────────────────────────────────────
    const origin = new URL(BACKEND_URL).origin;
    const offOrigin = seen.filter(
      (s) => !/^(data|blob):/.test(s.url) && new URL(s.url).origin !== origin,
    );
    expect(
      offOrigin.map((s) => `${s.method} ${s.url}`),
      'requests to another origin',
    ).toEqual([]);

    const api = seen.filter((s) => new URL(s.url).pathname.startsWith('/api/'));
    const writes = api.filter((s) => s.method !== 'GET');
    expect(
      writes.filter((s) => s.method === 'POST' && new URL(s.url).pathname === '/api/definitions')
        .length,
      'definitions were saved',
    ).toBeGreaterThanOrEqual(3);
    const leaks: string[] = [];
    for (const s of api) {
      const text = decodeURIComponent(s.url) + '\n' + s.body;
      for (const n of needles)
        if (text.includes(n)) leaks.push(`${s.method} ${new URL(s.url).pathname} contains "${n}"`);
      if (s.body) {
        let json: unknown;
        try {
          json = JSON.parse(s.body);
        } catch {
          leaks.push(`${s.method} ${new URL(s.url).pathname} sent a non-JSON body`);
          continue;
        }
        if (looksLikeRowData(json))
          leaks.push(`${s.method} ${new URL(s.url).pathname} looks like row data`);
        expect(s.body.length, `${s.method} ${s.url} body size`).toBeLessThan(64 * 1024);
      }
    }
    expect(leaks).toEqual([]);
    // Static requests never carry a body.
    expect(
      seen.filter((s) => !new URL(s.url).pathname.startsWith('/api/') && s.body).map((s) => s.url),
    ).toEqual([]);

    // What the backend stored is clean as well.
    const stored = await page.request.get('/api/definitions?includeBody=true&pageSize=200');
    expect(stored.ok()).toBe(true);
    const storedText = await stored.text();
    for (const n of ['Security run chart', 'Security run template', 'Security run filters'])
      expect(storedText).toContain(n);
    expect(needles.filter((n) => storedText.includes(n))).toEqual([]);

    // The app ran under the backend's CSP without a violation.
    expect(await cspViolations(page)).toEqual([]);
    expect(problems.csp).toEqual([]);
    expect(problems.console).toEqual([]);
    test
      .info()
      .annotations.push({
        type: 'requests',
        description: `${seen.length} requests intercepted, ${api.length} to /api (${writes.length} writes)`,
      });
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test('the backend serves the SPA, assets and API with the CSP and security headers', async ({
  request,
  page,
}) => {
  const index = await request.get('/');
  expect(index.ok()).toBe(true);
  const html = await index.text();
  const asset = /src="(\/assets\/[^"]+\.js)"/.exec(html)?.[1];
  expect(asset, 'index.html references a hashed script').toBeTruthy();
  const responses = {
    'index.html': index,
    'client route': await request.get('/explore'),
    'script asset': await request.get(asset!),
    '/api/me': await request.get('/api/me'),
    '/health': await request.get('/health'),
  };
  for (const [what, res] of Object.entries(responses)) {
    const h = res.headers();
    const csp = h['content-security-policy'] ?? '';
    for (const d of CSP_DIRECTIVES) expect(csp, `${what}: CSP has ${d}`).toContain(d);
    expect(csp, `${what}: no unsafe-eval`).not.toContain('unsafe-eval');
    expect(h['x-content-type-options'], what).toBe('nosniff');
    expect(h['x-frame-options'], what).toBe('DENY');
    expect(h['referrer-policy'], what).toBe('no-referrer');
    expect(h['permissions-policy'], what).toMatch(
      /camera=\(\).*microphone=\(\)|microphone=\(\).*camera=\(\)/,
    );
    expect(h['cross-origin-opener-policy'], what).toBe('same-origin');
    expect(h['cross-origin-resource-policy'], what).toBe('same-origin');
  }
  expect(responses['script asset'].headers()['cache-control']).toMatch(/immutable/);
  expect(responses['index.html'].headers()['cache-control']).toMatch(/no-cache/);
  // Unknown API routes are problem details, never the SPA shell.
  const missing = await request.get('/api/does-not-exist');
  expect(missing.status()).toBe(404);
  expect(await missing.text()).not.toContain('<div id="root">');

  // The app boots under that CSP (main thread + worker) and never needs eval.
  await recordCspViolations(page);
  const problems = collectProblems(page);
  await page.goto('/#/');
  await page.getByRole('button', { name: /synthetic demo/i }).click();
  await waitForParseReport(page);
  await closeParseReport(page);
  await gotoPage(page, 'Explore');
  await expect(chartSvg(page)).toBeVisible();
  expect(await cspViolations(page)).toEqual([]);
  expect(problems.csp).toEqual([]);
});
