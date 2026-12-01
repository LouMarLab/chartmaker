/**
 * Small multiples / trellis (research D BX-37). When `encodings.facet` is bound, `compileChart` delegates here:
 * the data is split by facet value and one sub-scene is compiled per value (any chart type), laid out in a grid
 * with panel titles. Scales are shared (default: the y domain – and the x domain of date/linear axes – of the whole
 * dataset are pinned on every panel) or independent; one shared title and legend sit above the grid.
 *
 * @packageDocumentation
 */
import type { CellValue, ChartDiagnostic, ChartSpec, DataTable, GroupMark, Scene, SceneDef, SceneNode } from '@chartmaker/contracts';
import type { CompileOptions, CompileResult, compileChart } from '../compile/compile.js';
import { cellKey, findField, isMissing } from '../data/table.js';
import { countMarks, round } from '../scene/marks.js';

/** Grid shape for `n` panels: `columns` (default ≈ √n) × rows. */
export function facetGrid(n: number, columns?: number): { columns: number; rows: number } {
  const c = Math.max(1, Math.min(n, columns ?? Math.ceil(Math.sqrt(n))));
  return { columns: c, rows: Math.max(1, Math.ceil(n / c)) };
}

/** Distinct facet values in `order` first, then data order. */
export function facetValues(data: DataTable, field: string, order: readonly CellValue[] = []): CellValue[] {
  const f = findField(data.fields, field);
  const col = f ? (data.columns[f.name] ?? []) : [];
  const seen = new Map<string, CellValue>();
  for (const v of order) seen.set(cellKey(v), v);
  const out = [...order];
  for (let i = 0; i < col.length; i++) {
    const v = col[i] ?? null;
    if (isMissing(v)) continue;
    const k = cellKey(v);
    if (!seen.has(k)) {
      seen.set(k, v);
      out.push(v);
    }
  }
  // Drop requested values that do not occur.
  const present = new Set(Array.from(col, (v) => cellKey(v ?? null)));
  return out.filter((v) => present.has(cellKey(v)));
}

function subset(data: DataTable, field: string, value: CellValue): DataTable {
  const f = findField(data.fields, field);
  const col = f ? (data.columns[f.name] ?? []) : [];
  const key = cellKey(value);
  const rows: number[] = [];
  for (let i = 0; i < col.length; i++) if (cellKey(col[i] ?? null) === key) rows.push(i);
  const columns: DataTable['columns'] = {};
  for (const fd of data.fields) {
    const src = data.columns[fd.name] ?? [];
    columns[fd.name] = rows.map((r) => src[r] ?? null);
  }
  return { fields: data.fields, columns, ...(data.sourceRefs ? { sourceRefs: rows.map((r) => data.sourceRefs?.[r] ?? null) } : {}) };
}

function bottomOf(nodes: readonly SceneNode[]): number {
  let b = 0;
  for (const n of nodes) {
    if (n.kind === 'group') b = Math.max(b, bottomOf(n.children));
    else if (n.kind === 'rect') b = Math.max(b, n.y + n.height);
    else if (n.kind === 'text') b = Math.max(b, n.y + n.font.size * 0.3 + (n.lines ? (n.lines.length - 1) * (n.lineHeight ?? 0) : 0));
  }
  return b;
}

/** Compiles a faceted spec into one scene of panels (shared scales = union of the panels' own domains) (installed with `setFacetCompiler`). */
export function compileFacets(spec: ChartSpec, data: DataTable, options: CompileOptions, compile: typeof compileChart): CompileResult {
  const field = spec.encodings.facet as string;
  const o = spec.options?.facet ?? {};
  const W = Math.max(1, options.width);
  const H = Math.max(1, options.height);
  const values = facetValues(data, field, o.order).slice(0, o.maxPanels ?? 48);
  const diagnostics: ChartDiagnostic[] = [];
  const base: ChartSpec = { ...spec, encodings: { ...spec.encodings } };
  delete base.encodings.facet;
  // Whole-data compile: shared title, legend and scale domains.
  const whole = compile({ ...base, legend: { ...base.legend, position: 'top' } }, data, { ...options, facetPanel: {} });
  if (!findField(data.fields, field)) {
    diagnostics.push({ level: 'error', code: 'field-missing', message: `Facet field "${field}" not found` });
    return { ...whole, diagnostics: [...whole.diagnostics, ...diagnostics], scene: { ...whole.scene, meta: { ...whole.scene.meta, diagnostics: [...whole.scene.meta.diagnostics, ...diagnostics] } } };
  }
  const header = whole.scene.root.children.filter((n) => n.role === 'title' || n.role === 'subtitle' || n.role === 'legend');
  const gap = o.gap ?? 12;
  const top = header.length ? bottomOf(header) + gap / 2 : 0;
  const { columns, rows } = facetGrid(values.length, o.columns);
  const pw = Math.max(1, (W - gap * (columns + 1)) / columns);
  const ph = Math.max(1, (H - top - gap * (rows + 1)) / rows);
  const mode = o.scales ?? 'shared';
  const panelSpecOf = (v: CellValue, i: number): ChartSpec => ({
    ...base,
    id: `${spec.id}-${i}`,
    title: o.titles === false ? '' : { text: cellKey(v), style: { font: { size: 12, weight: 600 } } },
    subtitle: '',
    legend: { ...base.legend, visible: false },
    style: { ...base.style, chartArea: { ...base.style?.chartArea, fill: 'none', stroke: { visible: false }, padding: 4 } },
  });
  // Shared scales: union of every panel's own (independent) domain, pinned on all panels.
  const axes: NonNullable<ChartSpec['axes']> = {};
  if (mode !== 'independent') {
    const span: Record<'x' | 'y', [number, number] | undefined> = { x: undefined, y: undefined };
    values.forEach((v, i) => {
      const r = compile(panelSpecOf(v, i), subset(data, field, v), { ...options, width: pw, height: ph, instanceId: `${spec.id}-probe${i}`, facetPanel: {} });
      for (const sc of r.scene.meta.scales) {
        if ((sc.axis !== 'x' && sc.axis !== 'y') || sc.type === 'category' || sc.type === 'log') continue;
        const d = sc.domain as number[];
        const cur = span[sc.axis];
        span[sc.axis] = cur ? [Math.min(cur[0], d[0] as number), Math.max(cur[1], d[1] as number)] : [d[0] as number, d[1] as number];
      }
    });
    if ((mode === 'shared' || mode === 'sharedY') && span.y) axes.y = { ...base.axes?.y, min: span.y[0], max: span.y[1] };
    if ((mode === 'shared' || mode === 'sharedX') && span.x) axes.x = { ...base.axes?.x, min: span.x[0], max: span.x[1] };
  }
  const defs: SceneDef[] = [];
  const panels: SceneNode[] = [];
  let markCount = 0;
  values.forEach((v, i) => {
    const c = i % columns;
    const r = Math.floor(i / columns);
    const x = gap + c * (pw + gap);
    const y = top + gap + r * (ph + gap);
    const panelSpec = panelSpecOf(v, i);
    const res = compile(panelSpec, subset(data, field, v), { ...options, width: pw, height: ph, instanceId: `${options.instanceId ?? spec.id}-p${i}`, facetPanel: { axes } });
    defs.push(...res.scene.defs);
    markCount += res.scene.meta.markCount;
    for (const d of res.diagnostics) if (!diagnostics.some((e) => e.code === d.code && e.message === d.message)) diagnostics.push(d);
    panels.push({ kind: 'group', id: `c-${options.instanceId ?? spec.id}-panel-${i}`.replace(/[^A-Za-z0-9-]/g, '_'), role: 'facet-panel', transform: { translate: [round(x), round(y)] }, aria: { label: `${cellKey(v)} panel` }, children: res.scene.root.children });
  });
  const root: GroupMark = {
    ...whole.scene.root,
    children: [...whole.scene.root.children.filter((n) => n.role === 'chart-area'), ...header, { kind: 'group', id: `c-${options.instanceId ?? spec.id}-panels`.replace(/[^A-Za-z0-9-]/g, '_'), role: 'facet-grid', children: panels }],
  };
  const fixedCount = countMarks(root.children) - countMarks(panels);
  const scene: Scene = {
    ...whole.scene,
    defs: [...whole.scene.defs, ...defs],
    root,
    meta: {
      ...whole.scene.meta,
      markCount: markCount + fixedCount,
      scales: [],
      diagnostics: [...whole.diagnostics, ...diagnostics],
      description: { ...whole.scene.meta.description, summary: `${values.length} panels by ${field}. ${whole.scene.meta.description.summary}` },
    },
  };
  return { scene, diagnostics: [...whole.diagnostics, ...diagnostics], resolution: whole.resolution, bound: whole.bound };
}
