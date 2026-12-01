/**
 * Manual verification aid (not a test): loads the real workbooks into a running Chartmaker build, applies every
 * built-in template and saves light and dark screenshots plus the Review/Rebalancing headline texts.
 *
 *   pnpm --filter @chartmaker/web build && pnpm --filter @chartmaker/web exec vite preview --port 4180 &
 *   node --experimental-strip-types apps/web/scripts/render-templates.ts <sample-data dir> <output dir> [url]
 *
 * Screenshots go to the output directory (keep it outside the repository: they show company data).
 */
import { chromium, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const [sampleDir, outDir, base = 'http://localhost:4180'] = process.argv.slice(2);
if (!sampleDir || !outDir) {
  console.error('usage: render-templates.ts <sample-data dir> <output dir> [base url]');
  process.exit(2);
}
mkdirSync(outDir, { recursive: true });
const only = process.env.ONLY?.split(',');

async function upload(page: Page): Promise<void> {
  const pick = process.env.FILES?.split(',');
  const files = readdirSync(sampleDir!)
    .filter((f) => f.endsWith('.xlsx') && (!pick || pick.some((p) => f.includes(p))))
    .map((f) => resolve(sampleDir!, f));
  await page.goto(`${base}/#/`);
  await page.locator('input[type=file]').first().setInputFiles(files);
  const dialog = page.getByRole('dialog', { name: 'Upload report' });
  await dialog.waitFor({ timeout: 120_000 });
  await dialog.getByText(/Checks finished/).waitFor({ timeout: 180_000 });
  await page.getByRole('button', { name: 'Done' }).click();
}

async function settle(page: Page): Promise<void> {
  await page.waitForTimeout(800);
  for (let i = 0; i < 60; i++) {
    const busy = await page.locator('.skeleton').count();
    if (!busy) break;
    await page.waitForTimeout(500);
  }
  await page.waitForTimeout(800);
}

async function main(): Promise<void> {
  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 1600, height: 4200 } });
  const page = await context.newPage();
  page.on('pageerror', (e) => console.error('pageerror', e.message));
  await upload(page);
  const notes: string[] = [];
  await page.goto(`${base}/#/templates`);
  await page.getByRole('button', { name: /^Apply / }).first().waitFor();
  const names = await page.getByRole('button', { name: /^Apply / }).evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')!.replace(/^Apply /, '')));
  for (const name of names) {
    if (only && !only.some((o) => name.includes(o))) continue;
    const params = name.startsWith('Per-team') ? ['610', '640', '700'] : name.startsWith('Project Cumulative') ? ['610'] : [''];
    for (const p of params) {
      await page.goto(`${base}/#/templates`);
      const card = page.locator('article.template-card', { has: page.getByRole('heading', { name, exact: true }) });
      if (p) await card.getByLabel('Team sheet').selectOption(p);
      await card.getByRole('button', { name: `Apply ${name}` }).click();
      const remap = page.getByRole('dialog', { name: /Map fields/ });
      if (await remap.isVisible().catch(() => false)) {
        notes.push(`${name}: remap dialog shown`);
        await remap.getByRole('button', { name: 'Apply template' }).click();
      }
      await settle(page);
      const slug = `${name}${p ? `-${p}` : ''}`.toLowerCase().replace(/[^a-z0-9]+/g, '-');
      for (const scheme of ['light', 'dark'] as const) {
        await page.evaluate((s) => {
          document.documentElement.setAttribute('data-theme', s);
        }, scheme);
        const toggle = page.getByTestId('theme-toggle');
        const label = await toggle.getAttribute('aria-label');
        if ((scheme === 'dark' && label?.includes('dark')) || (scheme === 'light' && label?.includes('light'))) await toggle.click();
        await settle(page);
        await page.locator('main').screenshot({ path: resolve(outDir!, `${slug}-${scheme}.png`) }).catch(async () => page.screenshot({ path: resolve(outDir!, `${slug}-${scheme}.png`), fullPage: true }));
      }
      if (process.env.AXE) {
        const res = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
        for (const v of res.violations.filter((x) => x.impact === 'serious' || x.impact === 'critical')) notes.push(`  axe ${v.id}: ${v.nodes.slice(0, 2).map((n) => n.target.join(' ')).join(' | ')}`);
      }
      const text = await page.locator('main').innerText();
      writeFileSync(resolve(outDir!, `${slug}.txt`), text);
      notes.push(`${name}${p ? ` (${p})` : ''}: ${(await page.locator('[data-testid=engine-chart] svg').count())} charts, ${(await page.locator('.callout.warning, .callout.danger').count())} warnings`);
    }
  }
  writeFileSync(resolve(outDir!, 'notes.txt'), notes.join('\n'));
  console.log(notes.join('\n'));
  await browser.close();
}

void main();
