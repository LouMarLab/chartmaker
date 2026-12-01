/**
 * Performance harness page (SPEC §5 budgets), driven by `tests/perf/*.spec.ts`:
 *
 * - `?mode=filter`: the real DataEngine in a Web Worker with 200k synthetic weekly rows; four visible charts
 *   (shaded gap by week, columns by team, cumulative lines, team × week heatmap) plus the filter panel's facet
 *   counts. `__perf.filterChange(i)` applies filter set i and resolves once every chart has been re-queried,
 *   re-compiled and redrawn and a frame has been presented – the "filter change → re-aggregate + redraw" time.
 * - `?mode=zoom`: a 50,000-point line chart on Canvas; every zoom/pan event re-slices the visible range, LTTB-
 *   downsamples it to 1,500 points, recompiles and redraws. `__perf.zoomStats()` returns the per-event work and the
 *   frame intervals measured while Playwright drives the wheel and drag gestures.
 *
 * Deterministic data, reduced motion, no wall clock in logic (performance.now only measures).
 */
import '@fontsource-variable/inter';
import type {
  ChartSpec,
  DataField,
  DataTable,
  FilterClause,
  QueryResult,
  QuerySpec,
  Scene,
} from '@chartmaker/contracts';
import { compileChart, lttb, mountChart, presets, type ChartView } from '@chartmaker/chart-engine';
import { createClient, type MessageEndpoint } from '@chartmaker/data-engine';
import type { PerfWorkerApi } from './perf.worker';

declare global {
  interface Window {
    __perf?: Record<string, unknown> & { ready: boolean };
  }
}

const nextFrame = (): Promise<number> => new Promise((r) => requestAnimationFrame(r));

/** Query result → chart-engine table (same mapping as the app's `toDataTable`). */
function toTable(r: QueryResult): DataTable {
  const fields: DataField[] = r.fields.map((f) => ({
    name: f.name,
    semantic: f.sourceField ?? f.name,
    type: f.type === 'number' ? 'number' : f.type === 'boolean' ? 'boolean' : 'string',
  }));
  const columns: DataTable['columns'] = {};
  r.fields.forEach((f, i) => {
    const col = r.columns[i] as ArrayLike<string | number | boolean | null>;
    const out: (string | number | boolean | null)[] = new Array(r.rowCount);
    for (let k = 0; k < r.rowCount; k++) {
      const v = col[k] ?? null;
      out[k] = typeof v === 'number' && (Number.isNaN(v) || f.nullMask?.[k]) ? null : v;
    }
    columns[f.name] = out;
  });
  return { fields, columns };
}

// ── filter mode ───────────────────────────────────────────────────────────────────────────────────

interface Panel {
  spec: ChartSpec;
  query: Omit<QuerySpec, 'filters' | 'datasetIds'>;
  view?: ChartView;
  el: HTMLElement;
}

const sum = (f: string): { as: string; agg: 'sum'; field: string } => ({
  as: f,
  agg: 'sum',
  field: f,
});

/** Filter sets cycled by `filterChange(i)` (hull include, team exclude, week windows). */
const FILTER_SETS: FilterClause[][] = [
  [{ id: 'h', kind: 'values', field: 'hull', mode: 'include', values: ['S037', 'S040', 'S041'] }],
  [{ id: 'h', kind: 'values', field: 'hull', mode: 'include', values: ['S040'] }],
  [{ id: 't', kind: 'values', field: 'team', mode: 'exclude', values: ['711', '693'] }],
  [
    { id: 'h', kind: 'values', field: 'hull', mode: 'include', values: ['S036', 'S042'] },
    { id: 'w', kind: 'weekRange', preset: 'lastNWeeks', n: 26 },
  ],
  [{ id: 'w', kind: 'weekRange', preset: 'lastNWeeks', n: 13 }],
  [],
];

async function filterMode(): Promise<void> {
  const rows = Number(new URLSearchParams(location.search).get('rows') ?? 200_000);
  const worker = new Worker(new URL('./perf.worker.ts', import.meta.url), { type: 'module' });
  const engine = createClient<PerfWorkerApi>(worker as unknown as MessageEndpoint);
  const loaded = await engine.load(rows);
  const grid = document.getElementById('perf')!;
  const panels: Panel[] = [
    {
      spec: presets.plannedVsActualShadedGap({ id: 'gap' }),
      query: {
        table: 'fact_weekly',
        groupBy: [{ field: 'isoWeek' }],
        measures: [sum('planned'), sum('actual')],
      },
      el: grid,
    },
    {
      spec: {
        specVersion: 1,
        id: 'teams',
        type: 'column',
        title: 'By team',
        encodings: { x: 'team', y: ['planned', 'actual'] },
      },
      query: {
        table: 'fact_weekly',
        groupBy: [{ field: 'team' }],
        measures: [sum('planned'), sum('actual')],
      },
      el: grid,
    },
    {
      spec: {
        specVersion: 1,
        id: 'cum',
        type: 'line',
        title: 'Cumulative',
        encodings: { x: 'isoWeek', y: ['planned', 'actual'] },
        transforms: [
          { type: 'cumulative', field: 'planned' },
          { type: 'cumulative', field: 'actual' },
        ],
      },
      query: {
        table: 'fact_weekly',
        groupBy: [{ field: 'isoWeek' }],
        measures: [sum('planned'), sum('actual')],
      },
      el: grid,
    },
    {
      spec: {
        specVersion: 1,
        id: 'heat',
        type: 'heatmap',
        title: 'Planned by team and week',
        encodings: { x: 'isoWeek', y: 'planned', series: 'team' },
      },
      query: {
        table: 'fact_weekly',
        groupBy: [{ field: 'team' }, { field: 'isoWeek' }],
        measures: [sum('planned')],
      },
      el: grid,
    },
  ];
  for (const p of panels) {
    p.el = document.createElement('div');
    p.el.className = 'panel';
    grid.appendChild(p.el);
  }
  const W = 560;
  const H = 300;

  /** Re-query every panel + facets, recompile, redraw; resolves after the next presented frame. */
  const apply = async (
    filters: FilterClause[],
  ): Promise<{ total: number; query: number; render: number; matched: number }> => {
    const t0 = performance.now();
    const [facets, ...results] = await Promise.all([
      engine.facetsAll({
        datasetIds: ['perf'],
        table: 'fact_weekly',
        fields: ['hull', 'team', 'isoWeek'],
        filters,
      }),
      ...panels.map((p) => engine.query({ ...p.query, datasetIds: ['perf'], filters })),
    ]);
    const t1 = performance.now();
    panels.forEach((p, i) => {
      const scene: Scene = compileChart(p.spec, toTable(results[i]!), {
        width: W,
        height: H,
        theme: 'light',
      }).scene;
      if (p.view) p.view.update(scene);
      else p.view = mountChart(p.el, scene, { reducedMotion: true });
    });
    void facets;
    const t2 = performance.now();
    await nextFrame();
    await nextFrame();
    const t3 = performance.now();
    return {
      total: t3 - t0,
      query: t1 - t0,
      render: t2 - t1 + (t3 - t2),
      matched: results[0]!.matchedRows,
    };
  };
  await apply([]);
  window.__perf = {
    ready: true,
    rows: loaded.rows,
    loadMs: loaded.ms,
    filterSets: FILTER_SETS.length,
    filterChange: (i: number) => apply(FILTER_SETS[i % FILTER_SETS.length]!),
  };
}

// ── zoom mode ─────────────────────────────────────────────────────────────────────────────────────

async function zoomMode(): Promise<void> {
  const N = Number(new URLSearchParams(location.search).get('points') ?? 50_000);
  const xs: number[] = new Array(N);
  const ys: number[] = new Array(N);
  let seed = 12345;
  const rnd = (): number => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < N; i++) {
    xs[i] = i;
    ys[i] = 500 + 300 * Math.sin(i / 900) + 120 * Math.sin(i / 37) + 60 * (rnd() - 0.5);
  }
  const TARGET = 1500;
  const spec: ChartSpec = {
    specVersion: 1,
    id: 'zoom',
    type: 'line',
    title: `${N.toLocaleString('en-US')} points (LTTB ${TARGET})`,
    encodings: { x: 't', y: ['v'] },
    axes: { x: { type: 'linear' } },
    renderer: 'canvas',
    interaction: { zoom: { enabled: true, axis: 'x', wheel: true, drag: true }, crosshair: false },
    legend: { visible: false },
  };
  const tableFor = (lo: number, hi: number): DataTable => {
    // Visible slice (+1 point each side so lines run to the edges), then LTTB.
    const a = Math.max(0, Math.floor(lo) - 1);
    const b = Math.min(N - 1, Math.ceil(hi) + 1);
    const sx = xs.slice(a, b + 1);
    const sy = ys.slice(a, b + 1);
    const idx = lttb(sx, sy, TARGET);
    return {
      fields: [
        { name: 't', type: 'number' },
        { name: 'v', type: 'number' },
      ],
      columns: { t: idx.map((i) => sx[i]!), v: idx.map((i) => sy[i]!) },
    };
  };
  const W = 1000;
  const H = 420;
  const host = document.getElementById('perf')!;
  const work: number[] = [];
  const frames: number[] = [];
  let points = 0;
  let view: ChartView | null = null;
  const compileFor = (vp: { x?: [number, number] } | null): Scene => {
    const [lo, hi] = vp?.x ?? [0, N - 1];
    const data = tableFor(lo, hi);
    points = data.columns['t']!.length;
    return compileChart(spec, data, {
      width: W,
      height: H,
      theme: 'light',
      renderer: 'canvas',
      ...(vp?.x ? { viewport: { x: vp.x } } : {}),
    }).scene;
  };
  view = mountChart(host, compileFor(null), {
    renderer: 'canvas',
    reducedMotion: true,
    pixelRatio: 1,
    onEvent: (e) => {
      if (e.type !== 'zoom') return;
      const t0 = performance.now();
      view!.update(compileFor(e.viewport));
      work.push(performance.now() - t0);
    },
  });
  // Frame intervals while recording.
  let recording = false;
  let last = 0;
  const loop = (t: number): void => {
    if (recording) {
      if (last) frames.push(t - last);
      last = t;
    }
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
  window.__perf = {
    ready: true,
    points: N,
    canvas: !!host.querySelector('canvas'),
    record: (on: boolean) => {
      recording = on;
      last = 0;
    },
    reset: () => {
      work.length = 0;
      frames.length = 0;
    },
    stats: () => ({
      work: [...work],
      frames: [...frames],
      drawnPoints: points,
      canvas: !!host.querySelector('canvas'),
    }),
  };
}

const mode = new URLSearchParams(location.search).get('mode');
void (mode === 'zoom' ? zoomMode() : filterMode());
