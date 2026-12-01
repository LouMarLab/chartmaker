/**
 * Golden test: the chart inventory of the real Planned vs Actual workbook (company data, never committed) equals
 * research A's `docs/research/golden/pva-chart-inventory.csv` (237 charts): sheet, anchor cell, title, groups and
 * every series' name, category and value references. Skips with a message when sample-data/ is absent; the
 * synthetic twin is `src/io/xlsx/charts.test.ts`.
 */
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { DatasetBundle, PvaWorkbookStructure } from '@chartmaker/contracts';
import { goldenAvailable, loadGolden, SKIP_MESSAGE } from '../support/golden';

const available = goldenAvailable();
const here = dirname(fileURLToPath(import.meta.url));

/** Minimal RFC 4180 CSV parser (quoted fields, doubled quotes). */
function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else field += ch;
  }
  if (field || row.length) rows.push([...row, field]);
  return rows.filter((r) => r.length > 1);
}

interface GoldenChart {
  part: string;
  sheet: string;
  from: string;
  title: string | null;
  groups: string[];
  series: { name: string | null; group: string; cat: string | null; val: string | null }[];
}

function goldenCharts(): GoldenChart[] {
  const [head, ...rows] = parseCsv(readFileSync(resolve(here, '../../../../docs/research/golden/pva-chart-inventory.csv'), 'utf8'));
  const col = (n: string): number => head!.indexOf(n);
  const seriesCol = head!.findIndex((h) => h.startsWith('series('));
  return rows.map((r) => ({
    part: r[col('chart_part')]!,
    sheet: r[col('sheet')]!,
    from: r[col('anchor')]!.split(':')[0]!,
    title: r[col('title')] || null,
    groups: (r[col('chart_groups')] ?? '').split('; ').filter(Boolean).map((g) => g.slice(0, g.indexOf('('))),
    series: (r[seriesCol] ?? '')
      .split(' ;; ')
      .filter(Boolean)
      .map((s) => {
        const [name, group, , cat, val] = s.split('|');
        return { name: name || null, group: group!, cat: cat || null, val: val || null };
      }),
  }));
}

describe.skipIf(!available)(`PvA chart inventory golden${available ? '' : ` – ${SKIP_MESSAGE}`}`, () => {
  const g = available ? loadGolden('pva') : null;
  const structure = (g?.pva?.bundle as DatasetBundle | undefined)?.structure.pva as PvaWorkbookStructure;

  it('inventories every chart part exactly as research A (237 charts)', () => {
    const want = goldenCharts();
    expect(want).toHaveLength(237);
    const charts = structure.charts!;
    expect(charts).toHaveLength(237);
    const byPart = new Map(charts.map((c) => [c.part, c]));
    const diffs: string[] = [];
    for (const w of want) {
      const c = byPart.get(w.part);
      if (!c) {
        diffs.push(`${w.part}: missing`);
        continue;
      }
      const got = {
        sheet: c.sheet,
        from: c.anchor.split(':')[0],
        title: c.title,
        groups: c.groups.map((x) => x.type),
        series: c.groups.flatMap((x) => x.series.map((s) => ({ name: s.name, group: x.type, cat: s.cat, val: s.val }))),
      };
      const exp = { sheet: w.sheet, from: w.from, title: w.title, groups: w.groups, series: w.series };
      if (JSON.stringify(got) !== JSON.stringify(exp)) diffs.push(w.part);
    }
    expect(diffs).toEqual([]);
    // Per-sheet counts of research A §8.
    const perSheet: Record<string, number> = {};
    for (const c of charts) perSheet[c.sheet] = (perSheet[c.sheet] ?? 0) + 1;
    expect(perSheet).toEqual({ '610': 15, '620': 10, '630': 15, '640': 16, '650': 16, '660': 15, '670': 15, '680': 10, '690': 13, '700': 26, 'TEMP Dashboard': 86 });
  });

  it('places the TEMP Dashboard charts in their bands', () => {
    const temp = structure.charts!.filter((c) => c.sheet === 'TEMP Dashboard');
    expect(temp.every((c) => c.band !== undefined)).toBe(true);
    expect(new Set(temp.map((c) => c.band))).toEqual(new Set(['610', '620', '630', '640', '650', '660', '670', '680', '690']));
  });
});
