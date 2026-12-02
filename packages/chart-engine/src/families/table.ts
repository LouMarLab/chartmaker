/**
 * Tables and pivot tables as first-class visuals in the scene graph (research D BX-55..59): frozen header (and
 * total row), virtual scrolling by `scrollRow`, column number formats, totals and subtotals, zebra rows, and
 * conditional formatting – 2/3-colour scales, data bars (negative colour and axis) and icon sets – plus sparkline
 * cells in pivots. Every body cell is a hit target with a datum (cross-filter by the row's fields).
 *
 * @packageDocumentation
 */
import { interpolateRgb, piecewise } from 'd3-interpolate';
import { rgb } from 'd3-color';
import type { AggregateOp, CellConditionalFormat, CellValue, CfThreshold, ChartTheme, DataTable, DatumRef, PivotOptions, SceneNode, TableColumnSpec, TableSortSpec } from '@chartmaker/contracts';
import type { WorkTable } from '../data/table.js';
import { cellKey, compareCells, isMissing, toNumber } from '../data/table.js';
import { createFormatter, createTextFormatter } from '../format/number-format.js';
import { fmt } from '../geometry/curves.js';
import { aggregate } from '../transforms/apply.js';
import { round, textMark } from '../scene/marks.js';
import { LINE_HEIGHT, verticalMetrics } from '../text/measure.js';
import type { ChartContext, ChartTypePlugin } from '../plugins/types.js';
import { sparklineMarks } from './compact.js';
import { fitText, inkOn, rectMark, textWidth } from './shared.js';

/** A conditional-format decoration of a cell. */
export interface CellDecoration {
  fill?: string;
  bar?: { from: number; to: number; color: string; gradient: boolean };
  icon?: { shape: 'up' | 'down' | 'right' | 'circle' | 'flag' | 'check' | 'cross' | 'bang' | 'star'; color: string };
  hideValue?: boolean;
}

/** One cell of a grid model. */
export interface GridCell {
  text: string;
  value: CellValue;
  align: 'start' | 'center' | 'end';
  decoration?: CellDecoration;
  spark?: (number | null)[];
  datum?: DatumRef;
}

/** One row of a grid model. */
export interface GridRow {
  kind: 'body' | 'subtotal' | 'total';
  cells: GridCell[];
  /** Indent level of the first cell (pivot hierarchy). */
  indent?: number;
}

/** A table-like grid (headers + rows). */
export interface GridModel {
  headers: { label: string; align: 'start' | 'center' | 'end'; width?: number; field?: string; sort?: 'ascending' | 'descending' }[];
  rows: GridRow[];
  /** Number of rows pinned at the bottom (totals). */
  pinnedBottom: number;
}

function resolveThreshold(t: CfThreshold | undefined, fallback: 'min' | 'max' | 'mid', sorted: readonly number[]): number {
  const min = sorted[0] ?? 0;
  const max = sorted[sorted.length - 1] ?? 0;
  const type = t?.type ?? (fallback === 'mid' ? 'percentile' : fallback);
  const v = t?.value ?? 50;
  switch (type) {
    case 'min':
      return min;
    case 'max':
      return max;
    case 'number':
      return v;
    case 'percent':
      return min + ((max - min) * v) / 100;
    default: {
      if (!sorted.length) return 0;
      const h = ((sorted.length - 1) * v) / 100;
      const lo = Math.floor(h);
      return (sorted[lo] as number) + (h - lo) * ((sorted[Math.min(sorted.length - 1, lo + 1)] as number) - (sorted[lo] as number));
    }
  }
}

const ICONS: Record<string, { shape: NonNullable<CellDecoration['icon']>['shape']; color: string }[]> = {
  arrows3: [
    { shape: 'down', color: '#e5534b' },
    { shape: 'right', color: '#e0a100' },
    { shape: 'up', color: '#2da44e' },
  ],
  arrows4: [
    { shape: 'down', color: '#e5534b' },
    { shape: 'right', color: '#e0a100' },
    { shape: 'right', color: '#8fbf5a' },
    { shape: 'up', color: '#2da44e' },
  ],
  arrows5: [
    { shape: 'down', color: '#e5534b' },
    { shape: 'down', color: '#f08c4b' },
    { shape: 'right', color: '#e0a100' },
    { shape: 'up', color: '#8fbf5a' },
    { shape: 'up', color: '#2da44e' },
  ],
  trafficLights3: [
    { shape: 'circle', color: '#e5534b' },
    { shape: 'circle', color: '#e0a100' },
    { shape: 'circle', color: '#2da44e' },
  ],
  flags3: [
    { shape: 'flag', color: '#e5534b' },
    { shape: 'flag', color: '#e0a100' },
    { shape: 'flag', color: '#2da44e' },
  ],
  symbols3: [
    { shape: 'cross', color: '#e5534b' },
    { shape: 'bang', color: '#e0a100' },
    { shape: 'check', color: '#2da44e' },
  ],
  ratings5: [
    { shape: 'star', color: '#d0d7de' },
    { shape: 'star', color: '#c8b04a' },
    { shape: 'star', color: '#d4a72c' },
    { shape: 'star', color: '#e0a100' },
    { shape: 'star', color: '#bf8700' },
  ],
};

/**
 * Conditional-format decorator over a column's values (BX-57..59). Colour scales default to Excel's 3-colour
 * red-yellow-green (`#F8696B #FFEB84 #63BE7B`); data bars to `#638EC6`; icon sets to 33/67 % thresholds.
 */
export function conditionalDecorator(values: readonly (number | null)[], cf: CellConditionalFormat, theme: ChartTheme): (v: number | null) => CellDecoration | undefined {
  const sorted = values.filter((v): v is number => v !== null && Number.isFinite(v)).sort((a, b) => a - b);
  if (!sorted.length) return () => undefined;
  if (cf.type === 'colorScale') {
    const colors = cf.colors ?? ['#F8696B', '#FFEB84', '#63BE7B'];
    const lo = resolveThreshold(cf.min, 'min', sorted);
    const hi = resolveThreshold(cf.max, 'max', sorted);
    const mid = colors.length >= 3 ? resolveThreshold(cf.mid, 'mid', sorted) : (lo + hi) / 2;
    const i2 = colors.length >= 3 ? piecewise(interpolateRgb, colors.slice(0, 3)) : interpolateRgb(colors[0] as string, colors[1] as string);
    return (v) => {
      if (v === null || !Number.isFinite(v)) return undefined;
      let t: number;
      if (colors.length >= 3) t = v <= mid ? 0.5 * (mid > lo ? (v - lo) / (mid - lo) : 0) : 0.5 + 0.5 * (hi > mid ? (v - mid) / (hi - mid) : 1);
      else t = hi > lo ? (v - lo) / (hi - lo) : 0.5;
      return { fill: rgb(i2(Math.min(1, Math.max(0, t)))).formatHex() };
    };
  }
  if (cf.type === 'dataBar') {
    const lo = Math.min(0, resolveThreshold(cf.min, 'min', sorted));
    const hi = Math.max(0, resolveThreshold(cf.max, 'max', sorted));
    const axisMode = cf.axis ?? 'auto';
    const zero = axisMode === 'midpoint' ? 0.5 : axisMode === 'none' || hi === lo ? 0 : -lo / (hi - lo);
    return (v) => {
      if (v === null || !Number.isFinite(v)) return undefined;
      const f = axisMode === 'midpoint' ? 0.5 + (0.5 * v) / Math.max(Math.abs(lo), Math.abs(hi), 1e-9) : hi > lo ? (v - lo) / (hi - lo) : 0;
      const from = Math.min(zero, f);
      const to = Math.max(zero, f);
      return { bar: { from, to, color: v < 0 ? (cf.negativeColor ?? theme.colors.negative) : (cf.color ?? '#638EC6'), gradient: cf.gradient ?? true }, ...(cf.barOnly ? { hideValue: true } : {}) };
    };
  }
  const set = ICONS[cf.icons ?? 'arrows3'] ?? (ICONS['arrows3'] as NonNullable<(typeof ICONS)[string]>);
  const k = set.length;
  const th = cf.thresholds ?? Array.from({ length: k - 1 }, (_, i) => Math.round(((i + 1) * 100) / k));
  const min = sorted[0] as number;
  const max = sorted[sorted.length - 1] as number;
  return (v) => {
    if (v === null || !Number.isFinite(v)) return undefined;
    const pct = max > min ? ((v - min) / (max - min)) * 100 : 100;
    let level = 0;
    for (const t of th) if (pct >= t) level++;
    const icon = set[cf.reverse ? k - 1 - level : level] ?? set[0];
    return icon ? { icon: { ...icon }, ...(cf.iconOnly ? { hideValue: true } : {}) } : undefined;
  };
}

function iconPath(shape: NonNullable<CellDecoration['icon']>['shape'], cx: number, cy: number, r: number): string {
  const P = (pts: [number, number][]): string => `M${pts.map(([x, y]) => `${fmt(cx + x * r)},${fmt(cy + y * r)}`).join('L')}Z`;
  switch (shape) {
    case 'up':
      return P([[0, -1], [1, 0.1], [0.35, 0.1], [0.35, 1], [-0.35, 1], [-0.35, 0.1], [-1, 0.1]]);
    case 'down':
      return P([[0, 1], [1, -0.1], [0.35, -0.1], [0.35, -1], [-0.35, -1], [-0.35, -0.1], [-1, -0.1]]);
    case 'right':
      return P([[1, 0], [0.1, 1], [0.1, 0.35], [-1, 0.35], [-1, -0.35], [0.1, -0.35], [0.1, -1]]);
    case 'flag':
      return P([[-0.7, -1], [0.9, -0.55], [-0.45, -0.1], [-0.45, 1], [-0.7, 1]]);
    case 'check':
      return P([[-1, 0], [-0.4, 0.6], [1, -0.8], [0.7, -1], [-0.4, 0.1], [-0.7, -0.25]]);
    case 'cross':
      return P([[-1, -0.7], [-0.7, -1], [0, -0.3], [0.7, -1], [1, -0.7], [0.3, 0], [1, 0.7], [0.7, 1], [0, 0.3], [-0.7, 1], [-1, 0.7], [-0.3, 0]]);
    case 'bang':
      return `${P([[-0.2, -1], [0.2, -1], [0.15, 0.35], [-0.15, 0.35]])}${P([[-0.2, 0.6], [0.2, 0.6], [0.2, 1], [-0.2, 1]])}`;
    case 'star': {
      const pts: [number, number][] = [];
      for (let i = 0; i < 10; i++) {
        const a = -Math.PI / 2 + (i * Math.PI) / 5;
        const rr = i % 2 ? 0.45 : 1;
        pts.push([Math.cos(a) * rr, Math.sin(a) * rr]);
      }
      return P(pts);
    }
    default:
      return `M${fmt(cx - r)},${fmt(cy)}A${fmt(r)},${fmt(r)} 0 1,0 ${fmt(cx + r)},${fmt(cy)}A${fmt(r)},${fmt(r)} 0 1,0 ${fmt(cx - r)},${fmt(cy)}Z`;
  }
}

function anchorOf(a: 'start' | 'center' | 'end'): 'start' | 'middle' | 'end' {
  return a === 'center' ? 'middle' : a;
}

/** Renders a grid model into the plot box: frozen header, visible body rows from `scrollRow`, pinned totals. */
export function gridMarks(ctx: ChartContext, model: GridModel, scrollRow = 0, rowHeightOpt?: number, zebra = true): SceneNode[] {
  const font = ctx.font('tick');
  const bold = { ...font, weight: 600 };
  const vm = verticalMetrics(font);
  const rowH = rowHeightOpt ?? Math.round(font.size * LINE_HEIGHT + 8);
  const padX = 6;
  const box = ctx.plot;
  // Column widths: measured, then scaled down to fit.
  const natural = model.headers.map((h, c) =>
    h.width ?? Math.max(textWidth(h.label, bold), ...model.rows.slice(0, 500).map((r) => (r.cells[c]?.spark ? 60 : textWidth(r.cells[c]?.text ?? '', r.kind === 'body' ? font : bold) + (r.cells[c]?.decoration?.icon ? 14 : 0) + (c === 0 ? (r.indent ?? 0) * 12 : 0)))) + 2 * padX,
  );
  const total = natural.reduce((a, b) => a + b, 0);
  const scale = total > box.width ? box.width / total : 1;
  const widths = natural.map((w, c) => (c === natural.length - 1 && scale === 1 ? w + (box.width - total) : w * scale));
  const xs: number[] = [];
  widths.reduce((x, w) => (xs.push(x), x + w), box.x);
  const out: SceneNode[] = [];
  const grid = ctx.theme.colors.grid;
  const body = model.rows.filter((r) => r.kind !== 'total');
  const pinned = model.rows.filter((r) => r.kind === 'total');
  const capacity = Math.max(0, Math.floor((box.height - rowH * (1 + pinned.length)) / rowH));
  const start = Math.max(0, Math.min(scrollRow, Math.max(0, body.length - capacity)));
  const visibleRows = body.slice(start, start + capacity);
  const cellNodes = (row: GridRow, ri: number, y: number, key: string): SceneNode[] => {
    const nodes: SceneNode[] = [];
    const strong = row.kind !== 'body';
    if (row.kind === 'body' && zebra && ri % 2 === 1) nodes.push(rectMark(ctx.ids.id('table', key, 'zebra'), 'background', box.x, y, box.width, rowH, { fill: ctx.theme.colors.surface, aria: { hidden: true } }));
    if (strong) nodes.push(rectMark(ctx.ids.id('table', key, 'bg'), 'background', box.x, y, box.width, rowH, { fill: ctx.theme.colors.surface, aria: { hidden: true } }));
    row.cells.forEach((cell, c) => {
      const x = xs[c] as number;
      const w = widths[c] as number;
      const id = ctx.ids.id('table', key, 'cell', c);
      const d = cell.decoration;
      if (d?.fill) nodes.push(rectMark(`${id}-fill`, 'band', x, y, w, rowH, { fill: d.fill, aria: { hidden: true } }));
      if (d?.bar) {
        const bx = x + 2 + d.bar.from * (w - 4);
        const bw = (d.bar.to - d.bar.from) * (w - 4);
        const paint = d.bar.gradient ? ctx.paints.paint({ type: 'linear', angle: 0, stops: [{ offset: 0, color: d.bar.color }, { offset: 1, color: d.bar.color, opacity: 0.15 }] }) : d.bar.color;
        nodes.push(rectMark(`${id}-bar`, 'band', bx, y + 3, Math.max(0.5, bw), rowH - 6, { ...(paint !== undefined ? { fill: paint } : {}), stroke: { paint: d.bar.color, width: 0.75 }, aria: { hidden: true } }));
      }
      if (cell.spark) {
        nodes.push(...sparklineMarks(cell.spark, { x: x + padX, y: y + 3, width: w - 2 * padX, height: rowH - 6 }, { kind: 'line', markers: { last: true } }, ctx.theme, ctx.theme.palettes.categorical[0] ?? '#3b82f6', `${id}-spark`));
      }
      let textX = cell.align === 'end' ? x + w - padX : cell.align === 'center' ? x + w / 2 : x + padX + (c === 0 ? (row.indent ?? 0) * 12 : 0);
      if (d?.icon) {
        const r = Math.min(5, rowH / 2 - 3);
        const ix = cell.align === 'end' ? x + padX + r : textX + r;
        nodes.push({ kind: 'path', id: `${id}-icon`, role: 'marker', d: iconPath(d.icon.shape, ix, y + rowH / 2, r), fill: d.icon.color, aria: { hidden: true } });
        if (cell.align !== 'end') textX += 2 * r + 4;
      }
      const text = d?.hideValue ? '' : fitText(cell.text, strong ? bold : font, w - 2 * padX - (d?.icon ? 14 : 0));
      const ink = d?.fill ? inkOn(d.fill, ctx.theme) : ctx.theme.colors.text;
      if (text) nodes.push(textMark(`${id}-text`, 'data-label', text, textX, y + rowH / 2 + vm.capHeight / 2, strong ? bold : font, ink, anchorOf(cell.align), { aria: { hidden: true } }));
      // Hit target with the datum (cross-filter by row fields; keyboard navigable).
      nodes.push({ kind: 'rect', id, role: 'series-mark', x: round(x), y: round(y), width: round(w), height: rowH, ...(cell.datum ? { datum: cell.datum } : {}), aria: { label: `${model.headers[c]?.label ?? ''}: ${cell.text}`, focusable: cell.datum !== undefined } });
    });
    nodes.push({ kind: 'line', id: ctx.ids.id('table', key, 'rule'), role: 'gridline', x1: round(box.x), y1: round(y + rowH) - 0.5, x2: round(box.x + box.width), y2: round(y + rowH) - 0.5, stroke: { paint: grid, width: 1 }, aria: { hidden: true } });
    return nodes;
  };
  const bodyNodes: SceneNode[] = [];
  visibleRows.forEach((row, i) => bodyNodes.push(...cellNodes(row, start + i, box.y + rowH * (i + 1), `r${start + i}`)));
  out.push({ kind: 'group', id: ctx.ids.id('table', 'body'), role: 'series', children: bodyNodes, aria: { label: `Rows ${start + 1}–${start + visibleRows.length} of ${body.length}` } });
  // Frozen header.
  const header: SceneNode[] = [rectMark(ctx.ids.id('table', 'header', 'bg'), 'background', box.x, box.y, box.width, rowH, { fill: ctx.theme.colors.background, aria: { hidden: true } })];
  model.headers.forEach((h, c) => {
    const x = xs[c] as number;
    const w = widths[c] as number;
    const tx = h.align === 'end' ? x + w - padX : h.align === 'center' ? x + w / 2 : x + padX;
    // A sorted column shows ▲ / ▼ after its label (BX-55); aria-sort on that one header carries it for screen readers.
    const arrow = h.sort === 'ascending' ? ' ▲' : h.sort === 'descending' ? ' ▼' : '';
    const label = arrow ? `${fitText(h.label, bold, w - 2 * padX - textWidth(arrow, bold))}${arrow}` : fitText(h.label, bold, w - 2 * padX);
    header.push(textMark(ctx.ids.id('table', 'header', c), 'axis-title', label, tx, box.y + rowH / 2 + vm.capHeight / 2, bold, ctx.theme.colors.text, anchorOf(h.align), { aria: { role: 'columnheader', label: h.label, ...(h.sort ? { sort: h.sort } : {}) } }));
  });
  header.push({ kind: 'line', id: ctx.ids.id('table', 'header', 'rule'), role: 'axis-line', x1: round(box.x), y1: round(box.y + rowH) - 0.5, x2: round(box.x + box.width), y2: round(box.y + rowH) - 0.5, stroke: { paint: ctx.theme.colors.axis, width: 1.5 }, aria: { hidden: true } });
  out.push({ kind: 'group', id: ctx.ids.id('table', 'header'), role: 'table-header', children: header, aria: { label: 'Column headers' } });
  // Pinned totals directly under the visible rows.
  const pinnedNodes: SceneNode[] = [];
  pinned.forEach((row, i) => pinnedNodes.push(...cellNodes(row, i, box.y + rowH * (visibleRows.length + 1 + i), `t${i}`)));
  if (pinnedNodes.length) out.push({ kind: 'group', id: ctx.ids.id('table', 'totals'), role: 'table-total', children: pinnedNodes, aria: { label: 'Totals' } });
  return out;
}

function colAlign(t: WorkTable, field: string): 'start' | 'end' {
  const f = t.field(field);
  return f?.type === 'number' ? 'end' : 'start';
}

/** Text order for table sorting: numeric-aware (`607 < 611 < 6100`), case-insensitive. */
const TEXT_ORDER = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });

/**
 * Compares two cells for a table sort (BX-55): numbers by value, text numeric-aware, booleans false < true; blanks
 * always last whatever the direction.
 */
export function compareForSort(a: CellValue | undefined, b: CellValue | undefined, direction: 'asc' | 'desc' = 'asc'): number {
  const ma = isMissing(a);
  const mb = isMissing(b);
  if (ma || mb) return ma === mb ? 0 : ma ? 1 : -1;
  const d = typeof a === 'number' && typeof b === 'number' ? a - b : typeof a === 'boolean' && typeof b === 'boolean' ? Number(a) - Number(b) : TEXT_ORDER.compare(cellKey(a), cellKey(b));
  return direction === 'desc' ? -d : d;
}

/** Row indices of `rows` ordered by `field` (stable: ties keep their order). */
export function sortRowIndices(rows: readonly number[], col: ArrayLike<CellValue> | undefined, direction: 'asc' | 'desc'): number[] {
  if (!col) return [...rows];
  return rows.map((r, i) => ({ r, i })).sort((x, y) => compareForSort(col[x.r], col[y.r], direction) || x.i - y.i).map((x) => x.r);
}

/** The next state of a header click: none → ascending → descending → none (BX-55). */
export function nextTableSort(current: TableSortSpec | undefined, field: string): TableSortSpec | undefined {
  if (!current || current.field !== field) return { field, direction: 'asc' };
  return current.direction === 'asc' ? { field, direction: 'desc' } : undefined;
}

/** The columns a table visual shows (its `columns` option, else every non-internal field of the table). */
export function tableColumnFields(spec: { options?: { table?: { columns?: readonly TableColumnSpec[] } } }, fields: readonly { name: string }[]): string[] {
  const cols = spec.options?.table?.columns;
  const names = new Set(fields.map((f) => f.name));
  return (cols?.length ? cols.map((c) => c.field) : fields.map((f) => f.name).filter((n) => !n.startsWith('__'))).filter((f) => names.has(f));
}

/** A table visual's rows as shown (columns, in the visual's sort), for "Export table" (BX-55). */
export interface TableRows {
  fields: string[];
  columns: string[];
  rows: CellValue[][];
  numeric: boolean[];
}

/**
 * The rows of a table visual as shown: its columns (labels from the column spec, else the field label) in its sort
 * order (`options.table.sort`). Values stay raw (numbers as numbers) so CSV / Excel keep them exact.
 */
export function tableRows(spec: { options?: { table?: { columns?: readonly TableColumnSpec[]; sort?: TableSortSpec } } }, data: DataTable): TableRows {
  const fields = tableColumnFields(spec, data.fields);
  const byName = new Map(data.fields.map((f) => [f.name, f]));
  const colSpec = new Map((spec.options?.table?.columns ?? []).map((c) => [c.field, c]));
  const n = fields[0] ? (data.columns[fields[0]]?.length ?? 0) : 0;
  const sort = spec.options?.table?.sort;
  const all = Array.from({ length: n }, (_, i) => i);
  const order = sort && byName.has(sort.field) ? sortRowIndices(all, data.columns[sort.field], sort.direction) : all;
  return {
    fields,
    columns: fields.map((f) => colSpec.get(f)?.label ?? byName.get(f)?.label ?? f),
    rows: order.map((r) => fields.map((f) => data.columns[f]?.[r] ?? null)),
    numeric: fields.map((f) => byName.get(f)?.type === 'number'),
  };
}

/** Builds the grid model of a plain table (BX-55). */
export function tableModel(ctx: ChartContext): GridModel {
  const o = ctx.spec.options?.table ?? {};
  const t = ctx.bound.table;
  const cols: TableColumnSpec[] = o.columns?.length ? o.columns : t.fields.filter((f) => !f.name.startsWith('__')).map((f) => ({ field: f.name }));
  const fields = cols.map((c) => t.field(c.field)).filter((f): f is NonNullable<typeof f> => f !== undefined);
  const columns = cols.filter((c) => t.field(c.field));
  const formats = columns.map((c) => {
    const f = t.field(c.field);
    const code = c.numberFormat ?? f?.format ?? (f?.type === 'date' ? 'yyyy-mm-dd' : f?.type === 'number' ? '#,##0.##' : undefined);
    return code ? createFormatter(code) : undefined;
  });
  // Text sections (`@`) of a column's format apply to its text cells (AL-50).
  const textFormats = columns.map((c) => createTextFormatter(c.numberFormat ?? t.field(c.field)?.format));
  const text = (c: number, v: CellValue): string => {
    if (isMissing(v)) return '';
    const n = toNumber(v);
    const f = formats[c];
    if (typeof v === 'string' && textFormats[c]) return (textFormats[c] as (s: string) => string)(v);
    return f && n !== null && typeof v !== 'string' ? f(n) : cellKey(v);
  };
  const deco = columns.map((c) => (c.conditional ? conditionalDecorator((t.numbers(c.field) ?? []) as (number | null)[], c.conditional, ctx.theme) : undefined));
  const aligns = columns.map((c) => c.align ?? colAlign(t, c.field));
  const sKey = ctx.allSeries[0]?.key ?? 'table';
  const rowsOf = (indices: number[]): GridRow[] =>
    indices.map((r) => ({
      kind: 'body',
      cells: columns.map((c, ci) => {
        const v = t.col(c.field)?.[r] ?? null;
        const d = deco[ci]?.(toNumber(v));
        const values: Record<string, CellValue> = {};
        fields.forEach((f) => (values[f.name] = t.col(f.name)?.[r] ?? null));
        return { text: text(ci, v), value: v, align: aligns[ci] as 'start' | 'end', ...(d ? { decoration: d } : {}), datum: { seriesKey: sKey, index: r, values, rowIndex: r, ...(t.sourceRefs?.[r] ? { sourceRef: t.sourceRefs[r] as NonNullable<(typeof t.sourceRefs)[number]> } : {}) } };
      }),
    }));
  const totalRow = (indices: number[], kind: 'subtotal' | 'total', label: string): GridRow => ({
    kind,
    cells: columns.map((c, ci) => {
      const op = c.total ?? (t.field(c.field)?.type === 'number' ? 'sum' : 'none');
      const v = op === 'none' ? null : aggregate(indices.map((r) => toNumber(t.col(c.field)?.[r] ?? null)), op as AggregateOp);
      return { text: ci === 0 && v === null ? label : v === null ? '' : text(ci, v), value: v, align: aligns[ci] as 'start' | 'end' };
    }),
  });
  const sort = o.sort && t.field(o.sort.field) ? o.sort : undefined;
  const ordered = (idx: number[]): number[] => (sort ? sortRowIndices(idx, t.col(sort.field), sort.direction) : idx);
  const all = Array.from({ length: t.rowCount }, (_, i) => i);
  const rows: GridRow[] = [];
  if (o.subtotalsBy && t.field(o.subtotalsBy)) {
    const g = t.col(o.subtotalsBy) ?? [];
    const groups = new Map<string, number[]>();
    for (const r of all) {
      const k = cellKey(g[r]);
      groups.set(k, [...(groups.get(k) ?? []), r]);
    }
    for (const [k, idx] of groups) rows.push(...rowsOf(ordered(idx)), totalRow(idx, 'subtotal', `${k} subtotal`));
  } else rows.push(...rowsOf(ordered(all)));
  if (o.totals) rows.push(totalRow(all, 'total', 'Total'));
  return {
    headers: columns.map((c, ci) => ({
      label: c.label ?? t.field(c.field)?.label ?? c.field,
      align: aligns[ci] as 'start' | 'end',
      field: c.field,
      ...(sort?.field === c.field ? { sort: sort.direction === 'asc' ? ('ascending' as const) : ('descending' as const) } : {}),
      ...(c.width ? { width: c.width } : {}),
    })),
    rows,
    pinnedBottom: o.totals ? 1 : 0,
  };
}

/** Pivot matrix: row keys (one per row-field combination), column keys and aggregated values. */
export interface PivotMatrix {
  rowKeys: string[][];
  colKeys: string[];
  values: (number | null)[][];
  rowTotals: (number | null)[];
  colTotals: (number | null)[];
  grandTotal: number | null;
}

/** Aggregates `values` by row fields × column field (BX-56). `distinct` counts distinct values. */
export function pivotMatrix(t: WorkTable, o: PivotOptions): PivotMatrix {
  const rowCols = o.rows.map((r) => t.col(r) ?? []);
  const colCol = o.columns ? (t.col(o.columns) ?? []) : undefined;
  const vals = t.col(o.values) ?? [];
  const op = o.aggregate ?? 'sum';
  const rowIndex = new Map<string, string[]>();
  const colSet: CellValue[] = [];
  const cells = new Map<string, CellValue[]>();
  const rows = new Map<string, CellValue[]>();
  const colsAgg = new Map<string, CellValue[]>();
  const all: CellValue[] = [];
  for (let r = 0; r < t.rowCount; r++) {
    const rk = rowCols.map((c) => cellKey(c[r]));
    const k = rk.join('\u0000');
    if (!rowIndex.has(k)) rowIndex.set(k, rk);
    const ck = colCol ? cellKey(colCol[r]) : 'Value';
    if (colCol && !colSet.some((c) => cellKey(c) === ck)) colSet.push(colCol[r] ?? null);
    const v = vals[r] ?? null;
    for (const [m, key] of [[cells, `${k}\u0001${ck}`], [rows, k], [colsAgg, ck]] as const) m.set(key, [...(m.get(key) ?? []), v]);
    all.push(v);
  }
  const agg = (list: CellValue[] | undefined): number | null => {
    if (!list?.length) return null;
    if (op === 'distinct') return new Set(list.filter((v) => !isMissing(v)).map(cellKey)).size;
    if (op === 'count') return list.filter((v) => !isMissing(v)).length;
    return aggregate(list.map((v) => toNumber(v)), op);
  };
  const colKeys = colCol ? [...colSet].sort((a, b) => compareCells(a, b)).map(cellKey) : ['Value'];
  const rowKeys = [...rowIndex.entries()].sort((a, b) => {
    for (let i = 0; i < a[1].length; i++) {
      const c = compareCells(a[1][i], b[1][i]);
      if (c) return c;
    }
    return 0;
  });
  return {
    rowKeys: rowKeys.map((e) => e[1]),
    colKeys,
    values: rowKeys.map(([k]) => colKeys.map((ck) => agg(cells.get(`${k}\u0001${ck}`)))),
    rowTotals: rowKeys.map(([k]) => agg(rows.get(k))),
    colTotals: colKeys.map((ck) => agg(colsAgg.get(ck))),
    grandTotal: agg(all),
  };
}

/** Builds the grid model of a pivot (subtotals by the first row field, grand totals, sparkline column). */
export function pivotModel(ctx: ChartContext): GridModel {
  const o = ctx.spec.options?.pivot;
  const t = ctx.bound.table;
  if (!o) return { headers: [], rows: [], pinnedBottom: 0 };
  const m = pivotMatrix(t, o);
  const f = createFormatter(o.numberFormat ?? '#,##0.##');
  const txt = (v: number | null): string => (v === null ? '' : f(v));
  const deco = o.conditional ? conditionalDecorator(m.values.flat(), o.conditional, ctx.theme) : undefined;
  const grand = o.grandTotals ?? true;
  const spark = o.sparkline;
  const sKey = ctx.allSeries[0]?.key ?? 'pivot';
  const headers: GridModel['headers'] = [
    { label: o.rows.map((r) => t.field(r)?.label ?? r).join(' / '), align: 'start' },
    ...m.colKeys.map((c) => ({ label: c, align: 'end' as const })),
    ...(grand && o.columns ? [{ label: 'Total', align: 'end' as const }] : []),
    ...(spark ? [{ label: 'Trend', align: 'center' as const, width: 72 }] : []),
  ];
  const rows: GridRow[] = [];
  const bodyRow = (ri: number): GridRow => {
    const key = m.rowKeys[ri] as string[];
    const values: Record<string, CellValue> = {};
    o.rows.forEach((r, i) => (values[r] = key[i] ?? null));
    return {
      kind: 'body',
      indent: o.subtotals && key.length > 1 ? 1 : 0,
      cells: [
        { text: o.subtotals && key.length > 1 ? key.slice(1).join(' / ') : key.join(' / '), value: key.join(' / '), align: 'start', datum: { seriesKey: sKey, index: ri, values } },
        ...m.colKeys.map((ck, ci) => {
          const v = m.values[ri]?.[ci] ?? null;
          const d = deco?.(v);
          return { text: txt(v), value: v, align: 'end' as const, ...(d ? { decoration: d } : {}), datum: { seriesKey: sKey, index: ri, values: { ...values, ...(o.columns ? { [o.columns]: ck } : {}), [o.values]: v } } };
        }),
        ...(grand && o.columns ? [{ text: txt(m.rowTotals[ri] ?? null), value: m.rowTotals[ri] ?? null, align: 'end' as const }] : []),
        ...(spark ? [{ text: '', value: null, align: 'center' as const, spark: m.values[ri] ?? [] }] : []),
      ],
    };
  };
  const subtotal = (idx: number[], label: string): GridRow => ({
    kind: 'subtotal',
    cells: [
      { text: label, value: label, align: 'start' },
      ...m.colKeys.map((_, ci) => {
        const v = aggregate(idx.map((ri) => m.values[ri]?.[ci] ?? null), 'sum');
        return { text: txt(v), value: v, align: 'end' as const };
      }),
      ...(grand && o.columns ? [{ text: txt(aggregate(idx.map((ri) => m.rowTotals[ri] ?? null), 'sum')), value: null, align: 'end' as const }] : []),
      ...(spark ? [{ text: '', value: null, align: 'center' as const }] : []),
    ],
  });
  if (o.subtotals && o.rows.length > 1) {
    const groups = new Map<string, number[]>();
    m.rowKeys.forEach((k, ri) => groups.set(k[0] ?? '', [...(groups.get(k[0] ?? '') ?? []), ri]));
    for (const [g, idx] of groups) rows.push(subtotal(idx, g), ...idx.map(bodyRow));
  } else rows.push(...m.rowKeys.map((_, ri) => bodyRow(ri)));
  if (grand) {
    rows.push({
      kind: 'total',
      cells: [
        { text: 'Grand total', value: 'Grand total', align: 'start' },
        ...m.colTotals.map((v) => ({ text: txt(v), value: v, align: 'end' as const })),
        ...(o.columns ? [{ text: txt(m.grandTotal), value: m.grandTotal, align: 'end' as const }] : []),
        ...(spark ? [{ text: '', value: null, align: 'center' as const, spark: m.colTotals }] : []),
      ],
    });
  }
  return { headers, rows, pinnedBottom: grand ? 1 : 0 };
}

/** Table plugin. */
export const tablePlugin: ChartTypePlugin = {
  id: 'table',
  label: 'Table',
  description: 'Rows as a visual: frozen header, number formats, totals and subtotals, colour scales, data bars and icon sets.',
  coordinates: 'none',
  measuresOptional: true,
  fieldRequirements: [{ channel: 'x', required: false, types: ['string', 'number', 'date', 'boolean'], multiple: true, description: 'Columns (options.table.columns)' }],
  supportedOptions: ['columns', 'totals', 'subtotalsBy', 'scrollRow', 'zebra', 'rowHeight', 'sort'].map((k) => `options.table.${k}`),
  gallery: { group: 'Tables', ids: ['BX-55', 'BX-57', 'BX-58', 'BX-59'] },
  legendItems: () => [],
  buildMarks: (ctx) => {
    const o = ctx.spec.options?.table ?? {};
    return gridMarks(ctx, tableModel(ctx), o.scrollRow ?? 0, o.rowHeight, o.zebra ?? true);
  },
};

/** Pivot table plugin. */
export const pivotPlugin: ChartTypePlugin = {
  id: 'pivot',
  label: 'Pivot table',
  description: 'Rows × columns × aggregated values with subtotals, grand totals, conditional formats and sparkline cells.',
  coordinates: 'none',
  measuresOptional: true,
  fieldRequirements: [
    { channel: 'x', required: false, types: ['string', 'number'], multiple: true, description: 'Row fields (options.pivot.rows)' },
    { channel: 'series', required: false, types: ['string', 'number'], description: 'Column field (options.pivot.columns)' },
    { channel: 'y', required: true, types: ['number'], description: 'Values (options.pivot.values)' },
  ],
  supportedOptions: ['rows', 'columns', 'values', 'aggregate', 'subtotals', 'grandTotals', 'conditional', 'sparkline', 'numberFormat', 'scrollRow', 'rowHeight'].map((k) => `options.pivot.${k}`),
  gallery: { group: 'Tables', ids: ['BX-56', 'BX-57', 'BX-58', 'BX-59', 'BX-40'] },
  legendItems: () => [],
  buildMarks: (ctx) => {
    const o = ctx.spec.options?.pivot;
    return gridMarks(ctx, pivotModel(ctx), o?.scrollRow ?? 0, o?.rowHeight, false);
  },
};
