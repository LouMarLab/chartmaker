/** BX-55: in-visual sort of the table visual and its rows as shown (for "Export table"). */
import { describe, expect, it } from 'vitest';
import type { ChartSpec, DataTable, SceneNode } from '@chartmaker/contracts';
import { compileChart, compareForSort, nextTableSort, renderSvgString, sortRowIndices, tableColumnFields, tableRows } from '../src/index.js';

const data: DataTable = {
  fields: [
    { name: 'team', type: 'string', label: 'Team' },
    { name: 'remaining', type: 'number', label: 'Remaining hours' },
  ],
  columns: { team: ['612', '6100', '607', null, '755'], remaining: [40, 10, null, 5, 25] },
};

const table = (sort?: { field: string; direction: 'asc' | 'desc' }): ChartSpec => ({
  specVersion: 1,
  id: 't',
  type: 'table',
  encodings: {},
  ...(sort ? { options: { table: { sort } } } : {}),
});

function texts(nodes: SceneNode[], out: { id: string; text: string; sort?: string }[] = []): { id: string; text: string; sort?: string }[] {
  for (const n of nodes) {
    if (n.kind === 'group') texts(n.children, out);
    else if (n.kind === 'text') out.push({ id: n.id, text: n.text, ...(n.aria?.sort ? { sort: n.aria.sort } : {}) });
  }
  return out;
}

describe('table sort (BX-55)', () => {
  it('cycles a header click none → ascending → descending → none, and restarts on another column', () => {
    expect(nextTableSort(undefined, 'team')).toEqual({ field: 'team', direction: 'asc' });
    expect(nextTableSort({ field: 'team', direction: 'asc' }, 'team')).toEqual({ field: 'team', direction: 'desc' });
    expect(nextTableSort({ field: 'team', direction: 'desc' }, 'team')).toBeUndefined();
    expect(nextTableSort({ field: 'team', direction: 'desc' }, 'remaining')).toEqual({ field: 'remaining', direction: 'asc' });
  });

  it('orders numbers by value, text numeric-aware, blanks last in both directions, ties stable', () => {
    expect(sortRowIndices([0, 1, 2, 3, 4], data.columns.team, 'asc')).toEqual([2, 0, 4, 1, 3]);
    expect(sortRowIndices([0, 1, 2, 3, 4], data.columns.team, 'desc')).toEqual([1, 4, 0, 2, 3]);
    expect(sortRowIndices([0, 1, 2, 3, 4], data.columns.remaining, 'desc')).toEqual([0, 4, 1, 3, 2]);
    expect(sortRowIndices([0, 1, 2], [1, 1, 1], 'desc')).toEqual([0, 1, 2]);
    expect(compareForSort(true, false)).toBeGreaterThan(0);
  });

  it('draws the rows in the sort order with ▲ / ▼ and aria-sort on the header', () => {
    const r = compileChart(table({ field: 'remaining', direction: 'desc' }), data, { width: 400, height: 300 });
    const t = texts([r.scene.root]);
    const headers = t.filter((x) => /-table-header-\d+$/.test(x.id));
    expect(headers.map((h) => [h.text, h.sort])).toEqual([
      ['Team', undefined],
      ['Remaining hours ▼', 'descending'],
    ]);
    const firstColumn = t.filter((x) => /-table-r\d+-cell-0-text$/.test(x.id)).map((x) => x.text);
    expect(firstColumn).toEqual(['612', '755', '6100', '', '607'].filter(Boolean));
    expect(renderSvgString(r.scene)).toContain('aria-sort="descending"');
    const plain = texts([compileChart(table(), data, { width: 400, height: 300 }).scene.root]).filter((x) => /-table-r\d+-cell-0-text$/.test(x.id));
    expect(plain.map((x) => x.text)).toEqual(['612', '6100', '607', '755']);
  });

  it('returns the rows as shown for export, raw values in the visual order', () => {
    const rows = tableRows(table({ field: 'team', direction: 'asc' }), data);
    expect(rows.columns).toEqual(['Team', 'Remaining hours']);
    expect(rows.numeric).toEqual([false, true]);
    expect(rows.rows).toEqual([
      ['607', null],
      ['612', 40],
      ['755', 25],
      ['6100', 10],
      [null, 5],
    ]);
    expect(tableColumnFields({ options: { table: { columns: [{ field: 'remaining' }, { field: 'nope' }] } } }, data.fields)).toEqual(['remaining']);
  });
});
