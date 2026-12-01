import { describe, expect, it } from 'vitest';
import type { ReportLayoutBody, Scene } from '@chartmaker/contracts';
import { newReport, paginate, renderTokens } from './model';
import { toReportExport } from '../integration/exporters';
import { addTile, moveTile, newDashboard, overlaps, pushDown, removeTile, resizeTile } from '../dashboards/layout';

describe('report header/footer tokens', () => {
  it('substitutes every field', () => {
    const text = '{datasetName} · {dataDate} · week {reportWeek} · {page}/{pages} · {filters} · v{appVersion} · {unknown}';
    expect(renderTokens(text, { datasetName: 'PSR wk 45', dataDate: '2026-11-08', reportWeek: 45, page: 2, pages: 3, filters: '', appVersion: '0.1.0' })).toBe(
      'PSR wk 45 · 2026-11-08 · week 45 · 2/3 · none · v0.1.0 · {unknown}',
    );
  });
});

describe('report pagination', () => {
  const body = (): ReportLayoutBody => {
    const b = newReport();
    b.grid.rows = 6;
    b.pages = [
      {
        id: 'p1',
        items: [
          { id: 'a', kind: 'chart', x: 0, y: 0, w: 12, h: 4 },
          { id: 'b', kind: 'text', x: 0, y: 4, w: 12, h: 3 },
          { id: 'br', kind: 'pageBreak', x: 0, y: 0, w: 0, h: 0 },
          { id: 'c', kind: 'kpi', x: 0, y: 0, w: 3, h: 2 },
        ],
      },
    ];
    return b;
  };

  it('fixed mode keeps pages as authored without page-break items', () => {
    expect(paginate(body()).map((p) => p.items.map((i) => i.id))).toEqual([['a', 'b', 'c']]);
  });

  it('flow mode breaks on overflow and on page breaks', () => {
    const b = { ...body(), layoutMode: 'flow' as const };
    expect(paginate(b).map((p) => p.items.map((i) => `${i.id}@${i.y}`))).toEqual([['a@0'], ['b@0'], ['c@0']]);
  });

  it('converts to the exporter page model with scenes, KPIs and tokens', () => {
    const scene = { width: 10, height: 10, defs: [], root: { kind: 'group', id: 'r', children: [] }, meta: {} } as unknown as Scene;
    const rep = toReportExport(body(), {
      scenes: new Map([['a', scene]]),
      kpiValues: new Map([['c', '1,234']]),
      insights: ['x'],
      checksText: '',
      token: (page, pages) => ({ page, pages, appVersion: '0.1.0', reportWeek: 45 }),
    }, 'R');
    expect(rep.title).toBe('R');
    expect(rep.pages[0]!.items.map((i) => i.kind)).toEqual(['chart', 'text', 'kpi']);
    expect(rep.pages[0]!.items[2]).toMatchObject({ kind: 'kpi', value: '1,234', cell: { x: 0, y: 0, w: 3, h: 2 } });
  });
});

describe('dashboard grid', () => {
  it('adds tiles below, clamps moves and resizes to the grid', () => {
    let d = newDashboard();
    d = addTile(d, { id: 'a', kind: 'text', w: 6, h: 2 });
    d = addTile(d, { id: 'b', kind: 'kpi', w: 3, h: 2 });
    expect(d.items.map((i) => [i.x, i.y])).toEqual([
      [0, 0],
      [0, 2],
    ]);
    d = moveTile(d, 'a', 10, -3);
    expect(d.items[0]).toMatchObject({ x: 6, y: 0 });
    d = resizeTile(d, 'b', 20, -5);
    expect(d.items[1]).toMatchObject({ w: 12, h: 1, x: 0 });
    d = removeTile(d, 'a');
    expect(d.items.map((i) => i.id)).toEqual(['b']);
  });

  it('pushes tiles down instead of overlapping them (n5)', () => {
    let d = newDashboard();
    d = addTile(d, { id: 'a', kind: 'text', w: 6, h: 2 });
    d = addTile(d, { id: 'b', kind: 'text', w: 6, h: 2 });
    d = addTile(d, { id: 'c', kind: 'text', w: 6, h: 2 });
    // b moves onto a: a is pushed below b, and c below a (cascade).
    d = moveTile(d, 'b', 0, -2);
    const at = (id: string): [number, number] => {
      const i = d.items.find((x) => x.id === id)!;
      return [i.x, i.y];
    };
    expect(at('b')).toEqual([0, 0]);
    expect(at('a')).toEqual([0, 2]);
    expect(at('c')).toEqual([0, 4]);
    // Growing a over c pushes c further down; tiles beside it stay.
    d = addTile(d, { id: 'side', kind: 'kpi', x: 6, y: 0, w: 3, h: 2 });
    d = resizeTile(d, 'a', 0, 2);
    expect(at('c')).toEqual([0, 6]);
    expect(at('side')).toEqual([6, 0]);
    for (const p of d.items) for (const q of d.items) if (p !== q) expect(overlaps(p, q)).toBe(false);
    expect(pushDown(d.items, 'missing')).toEqual(d.items);
  });
});
