/**
 * Hierarchical charts: treemap (research D CT-56, CO-90/91, AL-35, squarified layout of Bruls, Huizing & van Wijk)
 * and sunburst (CT-57, AL-36 partition). Own implementations (d3-hierarchy is not on the allowed list).
 *
 * The hierarchy comes from `encodings.hierarchy` (outermost level first) or, failing that, `x`; leaf sizes are the
 * sum of `y` per path. Children are ordered by value descending with ties broken by label (deterministic).
 *
 * @packageDocumentation
 */
import { rgb } from 'd3-color';
import { interpolateRgb } from 'd3-interpolate';
import type { CellValue, ChartSpec, DatumRef, SceneNode } from '@chartmaker/contracts';
import type { BoundData, BoundSeries } from '../data/bind.js';
import { cellKey, isMissing } from '../data/table.js';
import type { Box } from '../layout/label-placement.js';
import { round, textMark } from '../scene/marks.js';
import { LINE_HEIGHT, verticalMetrics } from '../text/measure.js';
import type { ChartContext, ChartTypePlugin, LegendItem } from '../plugins/types.js';
import { arcPath, centeredText, fitText, inkOn, paletteColor, polar, textWidth } from './shared.js';

/** A hierarchy node. */
export interface HNode {
  name: string;
  /** Path from the root's children down to this node. */
  path: string[];
  depth: number;
  value: number;
  children: HNode[];
  /** Index of the top-level branch (colour). */
  branch: number;
}

/** Hierarchy levels of a spec: `encodings.hierarchy`, else `x`. */
export function hierarchyLevels(spec: ChartSpec): string[] {
  const h = spec.encodings.hierarchy;
  if (h?.length) return h;
  return spec.encodings.x ? [spec.encodings.x] : [];
}

/** Builds the value tree (sum of the first measure per path; non-positive leaves dropped). */
export function buildHierarchy(bound: BoundData, levels: readonly string[], measure: string): HNode {
  const t = bound.table;
  const cols = levels.map((l) => t.col(l) ?? []);
  const vals = t.numbers(measure) ?? [];
  const root: HNode = { name: '', path: [], depth: 0, value: 0, children: [], branch: 0 };
  for (let r = 0; r < t.rowCount; r++) {
    const v = vals[r];
    if (v === null || v === undefined || !(v > 0)) continue;
    let node = root;
    for (let d = 0; d < cols.length; d++) {
      const raw = cols[d]?.[r];
      const name = isMissing(raw) ? '(blank)' : cellKey(raw);
      let child = node.children.find((c) => c.name === name);
      if (!child) {
        child = { name, path: [...node.path, name], depth: d + 1, value: 0, children: [], branch: 0 };
        node.children.push(child);
      }
      child.value += v;
      node = child;
    }
    root.value += v;
  }
  const sort = (n: HNode): void => {
    n.children.sort((a, b) => b.value - a.value || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    n.children.forEach(sort);
  };
  sort(root);
  root.children.forEach((c, i) => {
    const mark = (n: HNode): void => {
      n.branch = i;
      n.children.forEach(mark);
    };
    mark(c);
  });
  return root;
}

function worst(row: readonly number[], side: number): number {
  const s = row.reduce((a, b) => a + b, 0);
  const max = Math.max(...row);
  const min = Math.min(...row);
  const s2 = s * s;
  const w2 = side * side;
  return Math.max((w2 * max) / s2, s2 / (w2 * min));
}

/**
 * Squarified treemap layout of positive `values` (sorted descending for best aspect ratios) inside `rect`.
 * Returns one box per value, in input order; box areas are proportional to the values and sum to the rect area.
 */
export function squarify(values: readonly number[], rect: Box): Box[] {
  const out: Box[] = values.map(() => ({ x: rect.x, y: rect.y, width: 0, height: 0 }));
  const total = values.reduce((a, b) => a + Math.max(0, b), 0);
  if (!(total > 0) || rect.width <= 0 || rect.height <= 0) return out;
  const idx = values.map((_, i) => i).filter((i) => (values[i] as number) > 0);
  const scale = (rect.width * rect.height) / total;
  const area = (i: number): number => (values[i] as number) * scale;
  let r = { ...rect };
  let i = 0;
  while (i < idx.length) {
    const side = Math.min(r.width, r.height);
    const row = [idx[i] as number];
    let j = i + 1;
    while (j < idx.length && worst([...row, idx[j] as number].map(area), side) <= worst(row.map(area), side)) row.push(idx[j++] as number);
    const sum = row.reduce((a, k) => a + area(k), 0);
    const last = j >= idx.length;
    if (r.width >= r.height) {
      const thick = last ? r.width : sum / r.height;
      let y = r.y;
      row.forEach((k, n) => {
        const h = n === row.length - 1 ? r.y + r.height - y : area(k) / thick;
        out[k] = { x: r.x, y, width: thick, height: h };
        y += h;
      });
      r = { x: r.x + thick, y: r.y, width: Math.max(0, r.width - thick), height: r.height };
    } else {
      const thick = last ? r.height : sum / r.width;
      let x = r.x;
      row.forEach((k, n) => {
        const w = n === row.length - 1 ? r.x + r.width - x : area(k) / thick;
        out[k] = { x, y: r.y, width: w, height: thick };
        x += w;
      });
      r = { x: r.x, y: r.y + thick, width: r.width, height: Math.max(0, r.height - thick) };
    }
    i = j;
  }
  return out;
}

function shadeFor(base: string, depth: number, maxDepth: number): string {
  if (depth <= 1 || maxDepth <= 1) return base;
  const c = rgb(interpolateRgb(base, '#ffffff')((0.5 * (depth - 1)) / Math.max(1, maxDepth - 1)));
  return Number.isNaN(c.r) ? base : c.formatHex();
}

function leafDatum(ctx: ChartContext, s: BoundSeries, n: HNode, index: number, levels: readonly string[]): DatumRef {
  const values: Record<string, CellValue> = { series: s.label, [s.measure]: n.value };
  n.path.forEach((p, i) => (values[levels[i] ?? `level${i}`] = p));
  return { seriesKey: s.key, index, values, display: { x: n.path.join(' › '), series: s.label, value: ctx.formatValue(s, n.value) } };
}

function nodeColor(ctx: ChartContext, n: HNode, maxDepth: number, colorByParent: boolean, leafIndex: number): string {
  return colorByParent ? shadeFor(paletteColor(ctx, n.branch), n.depth, maxDepth) : paletteColor(ctx, leafIndex);
}

function depthOf(n: HNode): number {
  return n.children.length ? 1 + Math.max(...n.children.map(depthOf)) : 0;
}

function buildTreemap(ctx: ChartContext, series: BoundSeries[]): SceneNode[] {
  const s = series[0];
  if (!s) return [];
  const o = ctx.spec.options?.treemap ?? {};
  const levels = hierarchyLevels(ctx.spec);
  const root = buildHierarchy(ctx.bound, levels, s.measure);
  const maxDepth = depthOf(root);
  const labelsMode = o.labels ?? 'overlapping';
  const pad = o.padding ?? 1;
  const font = ctx.font('label');
  const bold = { ...font, weight: 600 };
  const vm = verticalMetrics(font);
  const lh = font.size * LINE_HEIGHT;
  const tiles: SceneNode[] = [];
  const parentLabels: SceneNode[] = [];
  let leafIndex = 0;
  const visit = (n: HNode, box: Box): void => {
    if (!n.children.length) {
      const color = nodeColor(ctx, n, maxDepth, o.colorByParent ?? true, leafIndex);
      const id = ctx.ids.id('series', s.key, 'point', leafIndex);
      const inner = { x: box.x + pad / 2, y: box.y + pad / 2, width: Math.max(0, box.width - pad), height: Math.max(0, box.height - pad) };
      tiles.push({
        kind: 'rect',
        id,
        role: 'series-mark',
        x: round(inner.x),
        y: round(inner.y),
        width: round(inner.width),
        height: round(inner.height),
        fill: color,
        datum: leafDatum(ctx, s, n, leafIndex, levels),
        aria: { label: `${n.path.join(' › ')}: ${ctx.formatValue(s, n.value)}`, focusable: true },
      });
      const name = fitText(n.name, font, inner.width - 8);
      if (name && inner.height >= lh + 4) {
        const ink = inkOn(color, ctx.theme);
        tiles.push(textMark(`${id}-label`, 'data-label', name, inner.x + 4, inner.y + 3 + vm.ascent, font, ink, 'start', { aria: { hidden: true } }));
        const value = ctx.formatValue(s, n.value);
        if ((o.showValues ?? true) && inner.height >= 2 * lh + 6 && textWidth(value, font) <= inner.width - 8) {
          tiles.push(textMark(`${id}-value`, 'data-label', value, inner.x + 4, inner.y + 3 + lh + vm.ascent, font, ink, 'start', { aria: { hidden: true }, opacity: 0.85 }));
        }
      }
      leafIndex++;
      return;
    }
    let area = box;
    if (n.depth > 0 && labelsMode !== 'none') {
      const text = fitText(n.name, bold, box.width - 8);
      if (labelsMode === 'banner' && box.height > lh * 2) {
        const color = nodeColor(ctx, n, maxDepth, true, 0);
        parentLabels.push({ kind: 'rect', id: ctx.ids.id('treemap', 'banner', ...n.path), role: 'band', x: round(box.x + pad / 2), y: round(box.y + pad / 2), width: round(Math.max(0, box.width - pad)), height: round(lh + 2), fill: color, aria: { hidden: true } });
        if (text) parentLabels.push(textMark(ctx.ids.id('treemap', 'parent', ...n.path), 'data-label', text, box.x + 4, box.y + pad / 2 + 1 + vm.ascent, bold, inkOn(color, ctx.theme), 'start', { aria: { hidden: true } }));
        area = { x: box.x, y: box.y + lh + 2, width: box.width, height: box.height - lh - 2 };
      } else if (labelsMode === 'overlapping' && text && box.height > lh) {
        // Overlapping: top-level parents top-right, deeper parents bottom-right, on a translucent chip.
        const tw = textWidth(text, bold);
        const top = n.depth === 1 ? box.y + pad / 2 + 1 : box.y + box.height - pad / 2 - lh - 1;
        parentLabels.push({ kind: 'rect', id: ctx.ids.id('treemap', 'parentbg', ...n.path), role: 'band', x: round(box.x + box.width - tw - 10), y: round(top), width: round(tw + 8), height: round(lh), rx: 2, fill: ctx.theme.colors.background, opacity: 0.85, aria: { hidden: true } });
        parentLabels.push(textMark(ctx.ids.id('treemap', 'parent', ...n.path), 'data-label', text, box.x + box.width - 6, top + vm.ascent + (lh - font.size) / 2 - 1, bold, ctx.theme.colors.text, 'end', { aria: { hidden: true } }));
      }
    }
    const boxes = squarify(n.children.map((c) => c.value), area);
    n.children.forEach((c, i) => visit(c, boxes[i] as Box));
  };
  visit(root, ctx.plot);
  return [
    { kind: 'group', id: ctx.ids.id('series', s.key), role: 'series', children: tiles, aria: { label: s.label } },
    { kind: 'group', id: ctx.ids.id('treemap', 'labels'), role: 'data-label', children: parentLabels, aria: { hidden: true } },
  ];
}

function branchLegend(ctx: ChartContext, series: BoundSeries[]): LegendItem[] {
  const s = series[0];
  if (!s) return [];
  const root = buildHierarchy(ctx.bound, hierarchyLevels(ctx.spec), s.measure);
  return root.children.map((c, i) => ({ key: `branch:${c.name}`, label: c.name, swatch: { kind: 'rect' as const, fill: paletteColor(ctx, i) } }));
}

const hierFields: ChartTypePlugin['fieldRequirements'] = [
  { channel: 'hierarchy', required: true, types: ['string', 'number'], multiple: true, description: 'Hierarchy levels (outermost first)' },
  { channel: 'y', required: true, types: ['number'], description: 'Size' },
];

/** Treemap plugin. */
export const treemapPlugin: ChartTypePlugin = {
  id: 'treemap',
  label: 'Treemap',
  description: 'Nested rectangles (squarified), parent labels as banners or overlapping.',
  coordinates: 'none',
  fieldRequirements: hierFields,
  supportedOptions: ['options.treemap.labels', 'options.treemap.colorByParent', 'options.treemap.padding', 'options.treemap.showValues'],
  gallery: { group: 'Excel parity', ids: ['CT-56', 'CO-90', 'CO-91', 'AL-35'] },
  legendItems: branchLegend,
  buildMarks: buildTreemap,
};

/** Sunburst partition: angle spans per node (radians clockwise from the start angle). */
export interface Arc {
  node: HNode;
  a0: number;
  a1: number;
}

/** Partition layout (AL-36): each node's span ∝ value within its parent's span; returns arcs in pre-order. */
export function partition(root: HNode, startAngle = 0): Arc[] {
  const out: Arc[] = [];
  const visit = (n: HNode, a0: number, a1: number): void => {
    let a = a0;
    for (const c of n.children) {
      const span = n.value > 0 ? ((a1 - a0) * c.value) / n.value : 0;
      out.push({ node: c, a0: a, a1: a + span });
      visit(c, a, a + span);
      a += span;
    }
  };
  visit(root, startAngle, startAngle + 2 * Math.PI);
  return out;
}

function buildSunburst(ctx: ChartContext, series: BoundSeries[]): SceneNode[] {
  const s = series[0];
  if (!s) return [];
  const o = ctx.spec.options?.sunburst ?? {};
  const levels = hierarchyLevels(ctx.spec);
  const root = buildHierarchy(ctx.bound, levels, s.measure);
  const maxDepth = depthOf(root);
  const R = Math.max(4, Math.min(ctx.plot.width, ctx.plot.height) / 2 - 2);
  const cx = ctx.plot.x + ctx.plot.width / 2;
  const cy = ctx.plot.y + ctx.plot.height / 2;
  const hole = (Math.min(90, Math.max(0, o.holeSize ?? 15)) / 100) * R;
  const ring = (R - hole) / Math.max(1, maxDepth);
  const font = ctx.font('label');
  const vm = verticalMetrics(font);
  const arcs = partition(root, ((o.startAngle ?? 0) * Math.PI) / 180);
  const children: SceneNode[] = [];
  const labels: SceneNode[] = [];
  arcs.forEach((a, i) => {
    const n = a.node;
    const r0 = hole + (n.depth - 1) * ring;
    const r1 = r0 + ring;
    const color = (o.colorByParent ?? true) ? shadeFor(paletteColor(ctx, n.branch), n.depth, maxDepth) : paletteColor(ctx, i);
    const id = ctx.ids.id('series', s.key, 'point', i);
    children.push({
      kind: 'path',
      id,
      role: 'series-mark',
      d: arcPath(cx, cy, r0, r1, a.a0, a.a1),
      fill: color,
      stroke: { paint: ctx.theme.colors.background, width: 1 },
      datum: leafDatum(ctx, s, n, i, levels),
      aria: { label: `${n.path.join(' › ')}: ${ctx.formatValue(s, n.value)}`, focusable: true },
    });
    if (o.labels ?? true) {
      const mid = (a.a0 + a.a1) / 2;
      const rm = (r0 + r1) / 2;
      const arcLen = (a.a1 - a.a0) * rm;
      const text = fitText(n.name, font, ring - 6);
      if (text && arcLen >= font.size + 2) {
        const [lx, ly] = polar(cx, cy, rm, mid);
        const deg = (mid * 180) / Math.PI;
        const norm = ((deg % 360) + 360) % 360;
        const rotate = norm < 180 ? norm - 90 : norm + 90;
        labels.push(textMark(`${id}-label`, 'data-label', text, lx, ly + vm.capHeight / 2, font, inkOn(color, ctx.theme), 'middle', { rotate: Math.round(rotate * 100) / 100, aria: { hidden: true } }));
      }
    }
  });
  if (hole > 20) {
    const total = ctx.formatValue(s, root.value);
    if (textWidth(total, font) < hole * 1.6) labels.push(centeredText(ctx.ids.id('sunburst', 'total'), 'data-label', total, cx, cy, { ...font, weight: 600 }, ctx.theme.colors.text));
  }
  return [
    { kind: 'group', id: ctx.ids.id('series', s.key), role: 'series', children, aria: { label: s.label } },
    { kind: 'group', id: ctx.ids.id('sunburst', 'labels'), role: 'data-label', children: labels, aria: { hidden: true } },
  ];
}

/** Sunburst plugin. */
export const sunburstPlugin: ChartTypePlugin = {
  id: 'sunburst',
  label: 'Sunburst',
  description: 'Hierarchy as rings (one per level), angle proportional to value, from 12 o’clock clockwise.',
  coordinates: 'none',
  fieldRequirements: hierFields,
  supportedOptions: ['options.sunburst.holeSize', 'options.sunburst.colorByParent', 'options.sunburst.labels', 'options.sunburst.startAngle'],
  gallery: { group: 'Excel parity', ids: ['CT-57', 'AL-36', 'CO-91', 'CO-92'] },
  legendItems: branchLegend,
  buildMarks: buildSunburst,
};
