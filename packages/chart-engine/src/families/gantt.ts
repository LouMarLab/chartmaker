/**
 * Gantt / timeline (research D BX-32): one row per activity (first at the top), planned bars from `start` to `end`,
 * remaining-work bars, total-float shading after the finish, milestones (zero duration or flagged) as diamonds,
 * WBS group summary rows and a data-date line, on an ISO-week date axis.
 *
 * Summary rows collapse (`options.gantt.collapsedGroups`, toggled by clicking the row in the app): a collapsed group
 * keeps its summary bar (still spanning all its activities) with a "+n" count and leaves its activities out. Long
 * activity lists are virtualised by the app on screen with {@link cullScene}; exports keep every row.
 *
 * @packageDocumentation
 */
import type { CellValue, ChartSpec, DatumRef, GanttOptions, Scene, SceneNode } from '@chartmaker/contracts';
import type { BoundPoint, BoundSeries } from '../data/bind.js';
import { WorkTable, cellKey, isMissing, toDateMs, toNumber } from '../data/table.js';
import { DAY_MS, parseDateValue } from '../format/dates.js';
import { createFormatter } from '../format/number-format.js';
import { buildCategoryScale, buildDateScale } from '../scales/axis-scale.js';
import { markerMark, round, textMark } from '../scene/marks.js';
import type { ChartContext, ChartTypePlugin, Extents, ExtentContext, LegendItem } from '../plugins/types.js';
import { paletteColor, rectMark } from './shared.js';

const HEADER = '__ganttHeader';
/** Activities hidden under a collapsed summary row (present only when a group is collapsed). */
const HIDDEN = '__ganttHidden';

function gOpts(spec: ChartSpec): GanttOptions {
  return spec.options?.gantt ?? {};
}

/** Activity dates of a bound point (epoch ms). */
export interface ActivityDates {
  start: number | null;
  end: number | null;
  remStart: number | null;
  remEnd: number | null;
  floatDays: number | null;
  milestone: boolean;
  header: boolean;
  /** Activities hidden under this (collapsed) summary row; 0 otherwise. */
  hidden: number;
}

/** Reads the activity's dates from the point's row. */
export function activityDates(ctx: ExtentContext, p: BoundPoint): ActivityDates {
  const o = gOpts(ctx.spec);
  const t = ctx.bound.table;
  const r = p.rowIndex;
  const cell = (ref: string | undefined): CellValue => (ref && r !== null ? (t.col(ref)?.[r] ?? null) : null);
  const date = (ref: string | undefined): number | null => toDateMs(cell(ref));
  const start = date(ctx.spec.encodings.start);
  const end = date(ctx.spec.encodings.end) ?? start;
  const flag = cell(o.milestone);
  const header = cell(HEADER) === true;
  return {
    start,
    end,
    remStart: date(o.remainingStart),
    remEnd: date(o.remainingEnd),
    floatDays: toNumber(cell(o.float)),
    milestone: !header && (flag === true || flag === 'true' || (start !== null && end !== null && end === start)),
    header,
    hidden: header ? (toNumber(cell(HIDDEN)) ?? 0) : 0,
  };
}

/**
 * Inserts WBS group summary rows (min start, max end over all the group's activities) before each group's
 * activities; the activities of `collapsedGroups` are left out.
 */
export function withGroupRows(table: WorkTable, spec: ChartSpec): WorkTable {
  const o = gOpts(spec);
  const x = spec.encodings.x;
  if (!o.group || !x || !table.field(o.group) || !table.field(x)) return table;
  const g = table.col(o.group) ?? [];
  const groups: string[] = [];
  const rowsOf = new Map<string, number[]>();
  for (let r = 0; r < table.rowCount; r++) {
    const k = isMissing(g[r]) ? '(no group)' : cellKey(g[r]);
    if (!rowsOf.has(k)) {
      groups.push(k);
      rowsOf.set(k, []);
    }
    rowsOf.get(k)?.push(r);
  }
  const startCol = spec.encodings.start ? table.col(spec.encodings.start) : undefined;
  const endCol = spec.encodings.end ? table.col(spec.encodings.end) : undefined;
  const collapsed = new Set(o.collapsedGroups ?? []);
  const order: (number | { group: string })[] = [];
  for (const k of groups) {
    order.push({ group: k });
    if (!collapsed.has(k)) order.push(...(rowsOf.get(k) ?? []));
  }
  const xField = table.field(x);
  const cols = new Map<string, CellValue[]>();
  for (const f of table.fields) {
    const src = table.columns.get(f.name) ?? [];
    cols.set(
      f.name,
      order.map((o2) => {
        if (typeof o2 === 'number') return src[o2] ?? null;
        const rows = rowsOf.get(o2.group) ?? [];
        if (f.name === xField?.name) return o2.group;
        if (startCol && f.name === table.field(spec.encodings.start as string)?.name) return Math.min(...rows.map((r) => toDateMs(startCol[r] ?? null) ?? Infinity));
        if (endCol && f.name === table.field(spec.encodings.end as string)?.name) return Math.max(...rows.map((r) => toDateMs(endCol[r] ?? null) ?? -Infinity));
        return null;
      }),
    );
  }
  cols.set(HEADER, order.map((o2) => typeof o2 !== 'number'));
  const extra: { name: string; type: 'boolean' | 'number' }[] = [{ name: HEADER, type: 'boolean' }];
  if (groups.some((k) => collapsed.has(k))) {
    cols.set(HIDDEN, order.map((o2) => (typeof o2 !== 'number' && collapsed.has(o2.group) ? (rowsOf.get(o2.group)?.length ?? 0) : null)));
    extra.push({ name: HIDDEN, type: 'number' });
  }
  return new WorkTable([...table.fields, ...extra], cols);
}

function ganttExtent(ctx: ExtentContext, series: BoundSeries[]): Extents {
  let lo = Infinity;
  let hi = -Infinity;
  for (const s of series) {
    for (const p of s.points) {
      const d = activityDates(ctx, p);
      for (const v of [d.start, d.end, d.remStart, d.remEnd]) if (v !== null) [lo, hi] = [Math.min(lo, v), Math.max(hi, v)];
      if (d.end !== null && d.floatDays) hi = Math.max(hi, d.end + d.floatDays * DAY_MS);
    }
  }
  const dd = gOpts(ctx.spec).dataDate;
  const ddMs = dd !== undefined ? parseDateValue(dd) : null;
  if (ddMs !== null) [lo, hi] = [Math.min(lo, ddMs), Math.max(hi, ddMs)];
  return Number.isFinite(lo) ? { y: [lo, hi] } : {};
}

function buildGantt(ctx: ChartContext, series: BoundSeries[]): SceneNode[] {
  const o = gOpts(ctx.spec);
  const s = series[0];
  if (!s) return [];
  const xs = ctx.xScale(s);
  const vs = ctx.valueScale(s);
  const step = xs.step || ctx.plot.height / Math.max(1, s.points.length);
  const h = step * Math.min(1, Math.max(0.1, o.barSize ?? 0.6));
  const planned = o.plannedColor ?? paletteColor(ctx, 0);
  const remaining = o.remainingColor ?? paletteColor(ctx, 1);
  const floatColor = o.floatColor ?? ctx.theme.colors.neutral;
  const ms = o.milestoneColor ?? ctx.theme.colors.text;
  const df = createFormatter('d mmm yyyy');
  const children: SceneNode[] = [];
  const back: SceneNode[] = [];
  for (const p of s.points) {
    const d = activityDates(ctx, p);
    const cy = xs.map(p.x);
    const name = ctx.bound.categories[p.index]?.label ?? p.xKey;
    if (d.start === null) continue;
    const x0 = vs.map(d.start);
    const x1 = vs.map(d.end ?? d.start);
    const id = ctx.ids.id('series', s.key, 'point', p.index);
    const label = `${name}: ${df(d.start)}${d.end !== null && d.end !== d.start ? ` – ${df(d.end)}` : ''}${d.floatDays ? `, float ${d.floatDays} d` : ''}${d.milestone ? ' (milestone)' : ''}`;
    const datum = ctx.datum(s, p, { start: d.start, end: d.end, remainingStart: d.remStart, remainingEnd: d.remEnd, float: d.floatDays });
    if (d.header) {
      const t = Math.max(3, h * 0.35);
      const more = d.hidden > 0 ? ` – collapsed, ${d.hidden} ${d.hidden === 1 ? 'activity' : 'activities'} hidden` : '';
      children.push(rectMark(id, 'series-mark', x0, cy - t / 2, x1 - x0, t, { fill: ctx.theme.colors.text, datum, aria: { label: `Group ${label}${more}`, focusable: true } }));
      if (d.hidden > 0) {
        const f = ctx.font('annotation');
        children.push(textMark(`${id}-hidden`, 'data-label', `+${d.hidden}`, x1 + 8, cy + f.size * 0.35, f, ctx.theme.colors.textMuted, 'start', { aria: { hidden: true } }));
      }
      for (const [k, x] of [['l', x0], ['r', x1]] as const) children.push({ kind: 'path', id: `${id}-cap-${k}`, role: 'series-mark', d: `M${round(x)},${round(cy - t / 2)}L${round(x + (k === 'l' ? 5 : -5))},${round(cy - t / 2)}L${round(x)},${round(cy + t / 2 + 4)}Z`, fill: ctx.theme.colors.text, aria: { hidden: true } });
      continue;
    }
    if (d.milestone) {
      children.push(markerMark(id, 'marker', 'diamond', x0, cy, Math.min(14, h + 2), ms, { paint: ctx.theme.colors.background, width: 1 }, { datum, aria: { label, focusable: true } }));
      continue;
    }
    if (d.floatDays && d.floatDays > 0 && d.end !== null) {
      const xf = vs.map(d.end + d.floatDays * DAY_MS);
      back.push(rectMark(`${id}-float`, 'band', x1, cy - h / 2, xf - x1, h, { fill: ctx.paints.paint({ type: 'pattern', pattern: 'diagonal', foreground: floatColor, size: 6 }) ?? floatColor, stroke: { paint: floatColor, width: 0.5 }, aria: { label: `Float ${d.floatDays} days` } }));
    }
    children.push(rectMark(id, 'series-mark', x0, cy - h / 2, Math.max(1, x1 - x0), h, { fill: planned, rx: 2, ...(d.remStart !== null ? { opacity: 0.45 } : {}), datum, aria: { label, focusable: true } }));
    if (d.remStart !== null && d.remEnd !== null) {
      const r0 = vs.map(d.remStart);
      const r1 = vs.map(d.remEnd);
      children.push(rectMark(`${id}-remaining`, 'series-mark', r0, cy - h / 4, Math.max(1, r1 - r0), h / 2, { fill: remaining, rx: 1, aria: { label: `${name} remaining: ${df(d.remStart)} – ${df(d.remEnd)}` } }));
    }
  }
  const out: SceneNode[] = [
    { kind: 'group', id: ctx.ids.id('gantt', 'float'), role: 'band', children: back },
    { kind: 'group', id: ctx.ids.id('series', s.key), role: 'series', children, aria: { label: 'Activities' } },
  ];
  const dd = o.dataDate !== undefined ? parseDateValue(o.dataDate) : null;
  if (dd !== null) {
    const x = vs.map(dd);
    out.push({ kind: 'line', id: ctx.ids.id('gantt', 'datadate'), role: 'reference-line', x1: round(x), y1: round(ctx.plot.y), x2: round(x), y2: round(ctx.plot.y + ctx.plot.height), stroke: { paint: ctx.theme.colors.negative, width: 1.5, dash: [4, 3] }, aria: { label: `Data date ${df(dd)}` } });
    ctx.addOverlay(textMark(ctx.ids.id('gantt', 'datadate', 'label'), 'reference-label', 'Data date', x + 3, ctx.plot.y + 10, ctx.font('annotation'), ctx.theme.colors.negative, 'start', { aria: { hidden: true } }));
  }
  return out;
}

/** Gantt plugin. */
export const ganttPlugin: ChartTypePlugin = {
  id: 'gantt',
  label: 'Gantt / timeline',
  description: 'Activities as bars on a date axis: planned vs remaining, float shading, milestones, WBS groups, data date.',
  coordinates: 'cartesian',
  zOrder: 20,
  categoryDirection: () => 'vertical',
  fieldRequirements: [
    { channel: 'x', required: true, types: ['string'], description: 'Activity' },
    { channel: 'start', required: true, types: ['date', 'string'], description: 'Start' },
    { channel: 'end', required: true, types: ['date', 'string'], description: 'Finish' },
  ],
  supportedOptions: ['dataDate', 'remainingStart', 'remainingEnd', 'float', 'milestone', 'group', 'plannedColor', 'remainingColor', 'floatColor', 'milestoneColor', 'barSize', 'collapsedGroups'].map((k) => `options.gantt.${k}`),
  gallery: { group: 'Planning', ids: ['BX-32', 'BX-52'] },
  prepare: ({ spec, table }) => {
    const y = spec.encodings.y ?? spec.encodings.start;
    const next: ChartSpec = { ...spec, encodings: { ...spec.encodings, ...(y ? { y } : {}) }, axes: { ...spec.axes, x: { type: 'category', ...spec.axes?.x } } };
    return { spec: next, table: withGroupRows(table, next) };
  },
  extent: ganttExtent,
  buildScale: (axis, input, ctx) => {
    if (axis === 'x') {
      // First activity at the top.
      return buildCategoryScale({ ...input, spec: { ...input.spec, reverse: !input.spec.reverse } }, ctx.bound.categories.map((c) => c.key), { labels: ctx.bound.categories.map((c) => c.label) });
    }
    if (axis === 'y') {
      const e = ctx.extent ?? [0, DAY_MS];
      return buildDateScale(input, e[0], e[1], input.spec.baseUnit ?? 'week');
    }
    return undefined;
  },
  legendItems: (ctx): LegendItem[] => {
    const o = gOpts(ctx.spec);
    const items: LegendItem[] = [{ key: 'planned', label: 'Planned', swatch: { kind: 'rect', fill: o.plannedColor ?? paletteColor(ctx, 0) } }];
    if (o.remainingStart) items.push({ key: 'remaining', label: 'Remaining', swatch: { kind: 'rect', fill: o.remainingColor ?? paletteColor(ctx, 1) } });
    if (o.float) items.push({ key: 'float', label: 'Total float', swatch: { kind: 'rect', fill: o.floatColor ?? ctx.theme.colors.neutral } });
    items.push({ key: 'milestone', label: 'Milestone', swatch: { kind: 'marker', marker: { shape: 'diamond', size: 10, fill: o.milestoneColor ?? ctx.theme.colors.text } } });
    return items;
  },
  buildMarks: buildGantt,
};

/**
 * The WBS group of a Gantt summary row, when `target` (a mark id, or the datum of a clicked / Enter-selected mark)
 * is one – the app's click-to-collapse; `null` for activities, milestones and every other mark. `xField` is the
 * chart's activity field (`encodings.x`).
 */
export function ganttSummaryGroup(scene: Scene | null | undefined, target: string | DatumRef, xField: string): string | null {
  if (!scene) return null;
  const hit = (n: SceneNode): boolean =>
    typeof target === 'string' ? n.id === target : !!n.datum && n.datum.seriesKey === target.seriesKey && n.datum.index === target.index && n.kind === 'rect' && n.role === 'series-mark';
  const stack: SceneNode[] = [scene.root];
  while (stack.length) {
    const n = stack.pop()!;
    if (hit(n)) {
      if (n.kind !== 'rect' || n.role !== 'series-mark' || !n.aria?.label?.startsWith('Group ') || !n.datum) return null;
      const v = n.datum.values[xField];
      return v === null || v === undefined ? null : String(v);
    }
    if (n.kind === 'group') stack.push(...n.children);
  }
  return null;
}

/** `collapsedGroups` with `group` toggled (sorted, no duplicates). */
export function toggleCollapsedGroup(collapsed: readonly string[] | undefined, group: string): string[] {
  const set = new Set(collapsed ?? []);
  if (set.has(group)) set.delete(group);
  else set.add(group);
  return [...set].sort();
}
