import { expect, test, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { PREVIEW_URL } from './support/servers';

const PAGES = [
  { path: '/', heading: 'Welcome to Chartmaker' },
  { path: '/explore', heading: null },
  { path: '/dashboards', heading: 'Dashboards' },
  { path: '/reports', heading: 'Reports' },
  { path: '/checks', heading: 'Checks' },
  { path: '/insights', heading: 'Insights' },
  { path: '/rebalancing', heading: 'Rebalancing' },
  { path: '/data', heading: 'Data' },
  { path: '/templates', heading: 'Templates' },
  { path: '/settings', heading: 'Settings' },
  { path: '/help', heading: 'Help' },
  { path: '/reconcile', heading: 'Reconcile datasets' },
] as const;

async function loadDemo(page: Page): Promise<void> {
  await page.goto('/#/');
  await page.getByRole('button', { name: /synthetic demo/i }).click();
  await expect(page.getByRole('dialog', { name: 'Upload report' })).toBeVisible();
  await expect(page.getByRole('dialog', { name: 'Upload report' }).getByText(/Checks finished/)).toBeVisible();
  await page.getByRole('button', { name: 'Done' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
}

async function seriousViolations(page: Page): Promise<string[]> {
  const res = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
  return res.violations
    .filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .map((v) => `${v.id} (${v.impact}): ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(' | ')}`);
}

test.beforeEach(async ({ page }) => {
  // The worker must never send data anywhere: fail on any request that is not same-origin static or /api.
  page.on('request', (req) => {
    const url = new URL(req.url());
    if (url.origin !== new URL(PREVIEW_URL).origin && !url.protocol.startsWith('data') && !url.protocol.startsWith('blob')) {
      throw new Error(`Unexpected request to ${req.url()}`);
    }
  });
});

test('app loads with landmarks', async ({ page }) => {
  await page.goto('/');
  await expect(page).toHaveTitle('Chartmaker');
  await expect(page.getByRole('banner')).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Pages' })).toBeVisible();
  await expect(page.getByRole('main')).toBeVisible();
  await expect(page.getByRole('complementary', { name: 'Filters' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Welcome to Chartmaker' })).toBeVisible();
});

test('theme toggles and the choice persists', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto('/');
  const html = page.locator('html');
  const bgBefore = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  await page.getByTestId('theme-toggle').click();
  await expect(html).toHaveAttribute('data-theme', 'dark');
  const bgAfter = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  expect(bgAfter).not.toBe(bgBefore);
  await page.reload();
  await expect(html).toHaveAttribute('data-theme', 'dark');
  await page.keyboard.press('t');
  await expect(html).toHaveAttribute('data-theme', 'light');
});

test('every page renders, without and with data', async ({ page }) => {
  for (const p of PAGES) {
    await page.goto(`/#${p.path}`);
    if (p.heading) await expect(page.getByRole('heading', { level: 1, name: p.heading })).toBeVisible();
  }
  await loadDemo(page);
  for (const p of PAGES) {
    await page.goto(`/#${p.path}`);
    if (p.heading) await expect(page.getByRole('heading', { level: 1, name: p.heading })).toBeVisible();
  }
  await page.goto('/#/explore');
  await expect(page.getByTestId('engine-chart').locator('svg').first()).toBeVisible();
  await page.goto('/#/rebalancing');
  await expect(page.getByText(/P6 data date 15-Nov-2026/)).toBeVisible();
  await expect(page.getByText('Capacity in use', { exact: true })).toBeVisible();
});

for (const scheme of ['light', 'dark'] as const) {
  test(`axe: no serious or critical violations on any page (${scheme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
    await loadDemo(page);
    const failures: string[] = [];
    for (const p of PAGES) {
      await page.goto(`/#${p.path}`);
      if (p.heading) await expect(page.getByRole('heading', { level: 1, name: p.heading })).toBeVisible();
      await page.waitForTimeout(400);
      for (const v of await seriousViolations(page)) failures.push(`${p.path}: ${v}`);
    }
    expect(failures).toEqual([]);
  });
}

test('keyboard only: header → filter panel → canvas, and a filter set from the keyboard reaches the URL', async ({ page }) => {
  await loadDemo(page);
  await page.goto('/#/explore');
  await expect(page.getByTestId('engine-chart').locator('svg').first()).toBeVisible();
  await page.locator('body').click({ position: { x: 1, y: 1 } });
  const region = async (): Promise<string> =>
    page.evaluate(() => {
      const el = document.activeElement;
      if (!el) return 'none';
      if (el.closest('header')) return 'header';
      if (el.closest('#filters')) return 'filters';
      if (el.closest('main')) return 'main';
      if (el.closest('#inspector')) return 'inspector';
      return el.className === 'skip-link' ? 'skip' : 'other';
    });
  const seen: string[] = [];
  for (let i = 0; i < 400 && !seen.includes('main'); i++) {
    await page.keyboard.press('Tab');
    const r = await region();
    if (seen[seen.length - 1] !== r) seen.push(r);
  }
  const order = seen.filter((r) => ['header', 'filters', 'main'].includes(r));
  expect(order.slice(0, 3)).toEqual(['header', 'filters', 'main']);

  // Back into the filter panel: focus the Hull list and pick a value with the keyboard.
  await page.getByRole('listbox', { name: 'Hull' }).getByRole('option').first().focus();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Space');
  await expect(page).toHaveURL(/f=/);
  await expect(page.getByRole('button', { name: /Remove filter Hull is S037/ })).toBeVisible();
  // The skip link jumps straight to the canvas.
  await page.keyboard.press('?');
  await expect(page.getByRole('dialog', { name: 'Keyboard shortcuts' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
});
