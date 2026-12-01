/**
 * Page helpers for the end-to-end suites. Selectors are roles and accessible names (plus the app's existing
 * `data-testid`s `chart-canvas` / `engine-chart`), never CSS classes.
 */
import { readFile } from 'node:fs/promises';
import { expect, type Download, type Locator, type Page } from '@playwright/test';

/** The upload report dialog. */
export const uploadReport = (page: Page): Locator =>
  page.getByRole('dialog', { name: 'Upload report' });

/** Opens the header "Upload" file chooser (mouse or keyboard) and sets the files. */
export async function uploadFiles(
  page: Page,
  files: string[],
  opts: { viaKeyboard?: boolean } = {},
): Promise<void> {
  const chooser = page.waitForEvent('filechooser');
  const button = page.getByRole('banner').getByRole('button', { name: 'Upload', exact: true });
  if (opts.viaKeyboard) {
    await button.focus();
    await page.keyboard.press('Enter');
  } else await button.click();
  await (await chooser).setFiles(files);
}

/** Waits until the upload report shows that checks finished, and returns the dialog text. */
export async function waitForParseReport(page: Page, timeout = 120_000): Promise<string> {
  const dlg = uploadReport(page);
  await expect(dlg).toBeVisible({ timeout });
  await expect(dlg.getByRole('status')).toContainText(/Checks finished/, { timeout });
  return dlg.innerText();
}

/** Closes the upload report with "Done". */
export async function closeParseReport(page: Page): Promise<void> {
  await uploadReport(page).getByRole('button', { name: 'Done' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
}

/** Navigates with the main page navigation. */
export async function gotoPage(page: Page, name: string): Promise<void> {
  await page
    .getByRole('navigation', { name: 'Pages' })
    .getByRole('link', { name, exact: true })
    .click();
}

/** The Explore chart frame. */
export const chartCanvas = (page: Page): Locator => page.getByTestId('chart-canvas');

/** The rendered chart SVG on Explore. */
export const chartSvg = (page: Page): Locator =>
  chartCanvas(page).getByTestId('engine-chart').locator('svg').first();

/** "N rows matched." from the Explore chart footer. */
export async function matchedRows(page: Page): Promise<number> {
  const text = await chartCanvas(page)
    .getByText(/rows matched\./)
    .innerText();
  const m = /([\d,]+) rows matched/.exec(text);
  if (!m) throw new Error(`No matched-rows text in "${text}"`);
  return Number(m[1]!.replace(/,/g, ''));
}

/** Text content of the chart's y-axis tick labels. */
export async function yTickLabels(page: Page): Promise<string[]> {
  return chartSvg(page)
    .locator('[data-role="axis-label"][id*="-axis-y-label-"]')
    .evaluateAll((els) => els.map((e) => e.textContent ?? ''));
}

/** Selects a team (department → family → team) in the filter tree with the keyboard, like a user would. */
export async function filterTeam(page: Page, path: RegExp[]): Promise<void> {
  const tree = page.getByRole('tree', { name: 'Organisation' });
  for (let i = 0; i < path.length; i++) {
    const item = tree.getByRole('treeitem', { name: path[i] });
    await item.focus();
    await page.keyboard.press(i === path.length - 1 ? 'Space' : 'ArrowRight');
  }
}

/** Sets the ISO week range with the From / To selects. */
export async function filterWeeks(page: Page, from: string, to: string): Promise<void> {
  const filters = page.getByRole('complementary', { name: 'Filters' });
  await filters.getByRole('combobox', { name: 'From week' }).selectOption(from);
  await filters.getByRole('combobox', { name: 'To week' }).selectOption(to);
}

/** Labels of the active filter chips ("Remove filter …" buttons). */
export async function filterChips(page: Page): Promise<string[]> {
  return page
    .getByRole('complementary', { name: 'Filters' })
    .getByRole('button', { name: /^Remove filter / })
    .evaluateAll((els) => els.map((e) => e.getAttribute('aria-label') ?? ''));
}

/** A finished download: suggested name and bytes. */
export interface Downloaded {
  name: string;
  bytes: Uint8Array;
}

async function readDownload(d: Download): Promise<Downloaded> {
  const path = await d.path();
  return { name: d.suggestedFilename(), bytes: new Uint8Array(await readFile(path)) };
}

/** Runs `action` and returns the download it triggers. */
export async function captureDownload(
  page: Page,
  action: () => Promise<void>,
  timeout = 90_000,
): Promise<Downloaded> {
  const pending = page.waitForEvent('download', { timeout });
  await action();
  return readDownload(await pending);
}

/** Explore → Export menu → item. */
export async function exportFromExplore(page: Page, item: string | RegExp): Promise<Downloaded> {
  return captureDownload(page, async () => {
    await page
      .getByRole('toolbar', { name: 'Chart actions' })
      .getByRole('button', { name: 'Export' })
      .click();
    await page.getByRole('menuitem', { name: item }).click();
  });
}

/** Collects console errors and CSP violations of a page (and its workers). */
export function collectProblems(page: Page): { console: string[]; csp: string[] } {
  const out = { console: [] as string[], csp: [] as string[] };
  page.on('console', (m) => {
    if (m.type() !== 'error') return;
    const t = m.text();
    if (/Content Security Policy|Refused to (load|execute|evaluate|connect|create|apply)/i.test(t))
      out.csp.push(t);
    else out.console.push(t);
  });
  page.on('pageerror', (e) => out.console.push(`pageerror: ${e.message}`));
  return out;
}

/** Records `securitypolicyviolation` events in the document (call before navigation). */
export async function recordCspViolations(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const w = window as unknown as { __cspViolations?: string[] };
    w.__cspViolations = [];
    document.addEventListener('securitypolicyviolation', (e) => {
      w.__cspViolations!.push(
        `${e.violatedDirective} ${e.blockedURI} ${e.sourceFile}:${e.lineNumber}`,
      );
    });
  });
}

/** CSP violations recorded by {@link recordCspViolations}. */
export async function cspViolations(page: Page): Promise<string[]> {
  return page.evaluate(
    () => (window as unknown as { __cspViolations?: string[] }).__cspViolations ?? [],
  );
}

/** A filter-tree item: its own label and facet count (from its row, not its expanded children). */
export interface TreeEntry {
  label: string;
  count: number;
}

/** Label + count of every rendered tree item at `level` inside `scope` (the tree or an expanded item). */
export async function treeEntries(scope: Locator, level: number): Promise<TreeEntry[]> {
  return scope.locator(`[role="treeitem"][aria-level="${level}"]`).evaluateAll((els) =>
    els.map((e) => {
      const row = e.querySelector(':scope > .tree-row');
      const label = (row?.querySelector('.facet-label')?.textContent ?? '')
        .replace(/\s+/g, ' ')
        .trim();
      const count = Number(
        (row?.querySelector('.facet-count')?.textContent ?? '0').replace(/[^\d]/g, '') || 0,
      );
      return { label, count };
    }),
  );
}

/**
 * Picks the first team with rows – department → family → team – with the keyboard (focus, ArrowRight to expand,
 * Space to include). Returns the team's label, e.g. `612 – General Services`.
 */
export async function pickFirstTeam(page: Page): Promise<string> {
  const tree = page.getByRole('tree', { name: 'Organisation' });
  let scope: Locator = tree;
  for (const level of [1, 2, 3]) {
    const entries = await treeEntries(scope, level);
    const idx = entries.findIndex((e) => e.count > 0);
    expect(idx, `a level-${level} tree item with rows`).toBeGreaterThanOrEqual(0);
    const item = scope.locator(`[role="treeitem"][aria-level="${level}"]`).nth(idx);
    await item.focus();
    if (level < 3) {
      await page.keyboard.press('ArrowRight');
      await expect(item).toHaveAttribute('aria-expanded', 'true');
      scope = item;
    } else {
      await page.keyboard.press('Space');
      return entries[idx]!.label;
    }
  }
  throw new Error('unreachable');
}
