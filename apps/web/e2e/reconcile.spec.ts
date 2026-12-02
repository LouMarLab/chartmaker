/**
 * "Reconcile datasets" page (QA 2026-12-02 improvement idea 4, stream F) against the production build:
 *
 * - empty state without two comparable uploads;
 * - SYNTHETIC (always): `p6-queries.xlsx` vs `p6-queries-changed.xlsx` (generator: fixtures/data-engine/gen/
 *   changed-queries.ts) – summary, filters, CSV and Excel export reopened with `@chartmaker/export/verify`;
 * - REAL (skips without `CHARTMAKER_SAMPLE_DATA`): the Rebalancing workbook (A) vs the Queries export (B) reproduce
 *   check X-07's figures – 38 only in the workbook, 6 only in Query2, 498 Remaining / 357 Budget / 73 Status
 *   differences, +85,728 h. Nothing is exported in the real variant (no company data on disk).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { verifyXlsx } from '@chartmaker/export/verify';
import { captureDownload, closeParseReport, collectProblems, gotoPage, uploadFiles, waitForParseReport } from './support/app';
import { FIXTURES, REAL, realDataMissing, SYNTHETIC } from './support/paths';

const CHANGED = join(FIXTURES, 'p6-queries-changed.xlsx');
const EXP = JSON.parse(readFileSync(join(FIXTURES, 'p6-queries-changed.expected.json'), 'utf8')) as {
  onlyInA: number;
  onlyInB: number;
  common: number;
  changedKeys: number;
  differing: Record<string, number>;
  remainingDelta: number;
};

async function upload(page: Page, file: string): Promise<void> {
  await uploadFiles(page, [file]);
  await waitForParseReport(page, 240_000);
  await closeParseReport(page);
}

const summary = (page: Page) => page.getByTestId('rc-summary');
const fieldRow = (page: Page, field: string) => page.getByTestId('rc-fields').locator(`tr[data-field="${field}"]`);

test('empty state, then the synthetic re-pull: summary, filters, CSV and Excel export', async ({ page }) => {
  const problems = collectProblems(page);
  await page.goto('/#/reconcile');
  await expect(page.getByRole('heading', { level: 1, name: 'Reconcile datasets' })).toBeVisible();
  await expect(page.getByTestId('rc-empty')).toContainText('No data is loaded');
  await upload(page, SYNTHETIC.queries);
  await expect(page.getByTestId('rc-empty')).toContainText('no table is in two of them');
  await upload(page, CHANGED);
  await gotoPage(page, 'Reconcile');
  await expect(summary(page)).toBeVisible();
  await expect(page.getByTestId('rc-only-a')).toContainText(String(EXP.onlyInA));
  await expect(page.getByTestId('rc-only-b')).toContainText(String(EXP.onlyInB));
  await expect(page.getByTestId('rc-changed')).toContainText(`${EXP.changedKeys} of ${EXP.common}`);
  await expect(fieldRow(page, 'Remaining Hrs').locator('td').first()).toHaveText(String(EXP.differing['Remaining Hrs']));
  await expect(page.getByTestId('rc-delta-Remaining Hrs')).toHaveText(`${EXP.remainingDelta < 0 ? '−' : '+'}${Math.abs(EXP.remainingDelta)}`);
  const total = EXP.onlyInA + EXP.onlyInB + EXP.changedKeys;
  await expect(page.getByTestId('rc-status')).toContainText(`of ${total} differences`);
  await page.getByRole('combobox', { name: 'Change' }).selectOption('only in A');
  await expect(page.getByTestId('rc-status')).toContainText(`of ${EXP.onlyInA} differences matching the filters`);
  await page.getByRole('button', { name: 'Clear filters' }).click();

  const exportGroup = page.getByRole('group', { name: 'Export differences' });
  const csv = await captureDownload(page, () => exportGroup.getByRole('button', { name: 'CSV' }).click());
  expect(csv.name).toMatch(/\.csv$/);
  const lines = new TextDecoder().decode(csv.bytes).replace(/^﻿/, '').trim().split('\r\n');
  expect(lines).toHaveLength(total + 1);
  expect(lines[0]).toMatch(/^taskrsrc_id,Team,Project,Activity,Change,/);

  const xlsx = await captureDownload(page, () => exportGroup.getByRole('button', { name: 'Excel' }).click());
  const x = await verifyXlsx(xlsx.bytes);
  expect(x.sheets.map((s) => s.name)).toEqual(['Differences', 'Summary', 'By team', 'By project', 'Export info']);
  expect(x.sheets[0]!.rowCount).toBe(total + 1);
  const sum = x.values('Summary');
  expect(sum.find((r) => r[0] === 'Remaining Hrs')?.[4]).toBeCloseTo(EXP.remainingDelta, 6);
  expect(problems.console.filter((m) => !/502|Failed to load resource/.test(m))).toEqual([]);
});

test.describe('real files', () => {
  test.skip(realDataMissing() !== null, realDataMissing() ?? '');
  test('Rebalancing workbook (A) vs Queries export (B) reproduces X-07: 38 / 6, 498 / 357 / 73, +85,728 h', async ({ page }) => {
    test.setTimeout(600_000);
    await page.goto('/#/');
    await upload(page, REAL.rebalancing);
    await upload(page, REAL.queries);
    await gotoPage(page, 'Reconcile');
    await expect(page.getByRole('combobox', { name: 'Table' })).toHaveValue('fact_assignment');
    await expect(page.locator('#rc-a option:checked')).toContainText('Rebalancing workbook');
    await expect(page.locator('#rc-b option:checked')).toContainText('Query2');
    await expect(summary(page)).toBeVisible({ timeout: 60_000 });
    await expect(page.getByTestId('rc-only-a')).toContainText('38');
    await expect(page.getByTestId('rc-only-b')).toContainText('6');
    await expect(fieldRow(page, 'Remaining Hrs').locator('td').first()).toHaveText('498');
    await expect(fieldRow(page, 'Budget Hrs').locator('td').first()).toHaveText('357');
    await expect(fieldRow(page, 'Status').locator('td').first()).toHaveText('73');
    await expect(page.getByTestId('rc-delta-Remaining Hrs')).toHaveText('+85,728');
    // The breakdown and the filters work on the real differences too (counts only; no rows are written anywhere).
    await page.getByRole('combobox', { name: 'Field that differs' }).selectOption('Status');
    await expect(page.getByTestId('rc-status')).toContainText('of 73 differences matching the filters');
    await page.getByRole('combobox', { name: 'Change' }).selectOption('only in B');
    await expect(page.getByTestId('rc-no-rows')).toBeVisible();
    await page.getByRole('button', { name: 'Clear filters' }).click();
    await page.getByRole('combobox', { name: 'Change' }).selectOption('only in B');
    await expect(page.getByTestId('rc-status')).toContainText('of 6 differences matching the filters');
  });
});
