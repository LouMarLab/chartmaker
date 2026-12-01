/**
 * Visual regression of every built-in template (SPEC §13.4, §10), driven through the app so it follows whatever the
 * built-in set is after the templates stream merges: load the SYNTHETIC demo data, open Templates, and for every
 * card under a "Built-in · …" heading press its open/apply action, then compare every chart the template draws with
 * its baseline – light and dark, at two viewport sizes. A template without an open action (or that draws no chart)
 * is recorded as an annotation, not a failure, so the suite degrades gracefully while templates are being authored.
 */
import { expect, test, type Locator, type Page } from '@playwright/test';

const SIZES = [
  { id: 'wide', width: 1440, height: 900 },
  { id: 'narrow', width: 1100, height: 800 },
] as const;

const slug = (s: string): string =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

async function loadDemo(page: Page): Promise<void> {
  await page.goto('/#/');
  await page.getByRole('button', { name: /synthetic demo/i }).click();
  const dlg = page.getByRole('dialog', { name: 'Upload report' });
  await expect(dlg.getByRole('status')).toContainText(/Checks finished/, { timeout: 60_000 });
  await dlg.getByRole('button', { name: 'Done' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
}

/** Built-in template cards: `article`s inside sections headed "Built-in · …". */
function builtInCards(page: Page): Locator {
  return page
    .getByRole('main')
    .locator('section')
    .filter({ has: page.getByRole('heading', { name: /^Built-in/ }) })
    .getByRole('article');
}

/** Waits until every chart in `main` has a stable size (ResizeObserver re-layouts settle). */
async function settledCharts(page: Page): Promise<Locator> {
  const charts = page.getByRole('main').getByTestId('engine-chart');
  let last = '';
  for (let i = 0; i < 20; i++) {
    const sig = await charts.evaluateAll((els) =>
      els
        .map((e) => `${e.clientWidth}x${e.clientHeight}:${e.querySelector('svg,canvas') ? 1 : 0}`)
        .join('|'),
    );
    if (sig && sig === last) break;
    last = sig;
    await page.waitForTimeout(250);
  }
  return charts;
}

for (const theme of ['light', 'dark'] as const) {
  for (const size of SIZES) {
    test(`built-in templates – ${theme}, ${size.id}`, async ({ page }) => {
      await page.setViewportSize({ width: size.width, height: size.height });
      await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
      await loadDemo(page);
      await page.goto('/#/templates');
      await expect(page.getByRole('heading', { level: 1, name: 'Templates' })).toBeVisible();
      const names = await builtInCards(page).getByRole('heading').allInnerTexts();
      expect(names.length, 'built-in templates listed (SPEC §10 names 13)').toBeGreaterThanOrEqual(
        13,
      );
      let compared = 0;
      for (const name of names) {
        await page.goto('/#/templates');
        const card = builtInCards(page).filter({
          has: page.getByRole('heading', { name, exact: true }),
        });
        // Prefer "Apply" (opens the template); older builds only had "Open preview".
        const apply = card.getByRole('button', { name: /^apply\b/i });
        const action = (await apply.count())
          ? apply.first()
          : card.getByRole('button', { name: /open|use/i }).first();
        if ((await action.count()) === 0) {
          test.info().annotations.push({ type: 'no open action', description: name });
          continue;
        }
        await action.click();
        // Fields missing in the synthetic demo → the remap dialog; accept its suggestions.
        const remap = page.getByRole('dialog', { name: /^Map fields for/ });
        if (await remap.isVisible({ timeout: 1_000 }).catch(() => false)) {
          test.info().annotations.push({ type: 'remapped', description: name });
          await remap.getByRole('button', { name: /apply/i }).last().click();
        }
        await expect(page.getByRole('heading', { level: 1, name: 'Templates' })).toHaveCount(0);
        const charts = await settledCharts(page);
        const n = Math.min(await charts.count(), 8);
        if (n === 0) {
          test.info().annotations.push({ type: 'no chart drawn', description: name });
          continue;
        }
        for (let i = 0; i < n; i++) {
          await charts.nth(i).scrollIntoViewIfNeeded();
          await expect
            .soft(charts.nth(i), `${name} chart ${i + 1}`)
            .toHaveScreenshot(`${slug(name)}-${i + 1}-${theme}-${size.id}.png`);
          compared++;
        }
      }
      test
        .info()
        .annotations.push({ type: 'compared', description: `${compared} template charts` });
      expect(compared, 'at least one built-in template draws charts').toBeGreaterThan(0);
    });
  }
}
