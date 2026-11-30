/**
 * Sankey diagram (research D BX-33): own layout. Nodes are placed in columns by depth (longest path from a source),
 * node height ∝ throughput max(Σin, Σout), then positions are relaxed iteratively (Gauss–Seidel, alternating
 * right→left and left→right sweeps, fixed order, collision resolution after each sweep) and links are drawn as
 * cubic-Bézier ribbons whose widths sum to the node heights.
 *
 * Links come from `encodings.source` / `encodings.target` + `y`, or from consecutive `encodings.hierarchy` levels
 * (hull → family → team).
 *
 * @packageDocumentation
 */
import type { DatumRef, SankeyOptions, SceneNode } from '@chartmaker/contracts';
import type { BoundData, BoundSeries } from '../data/bind.js';
import { cellKey, isMissing } from '../data/table.js';
import { fmt } from '../geometry/curves.js';
import type { Box } from '../layout/label-placement.js';
import { round } from '../scene/marks.js';
import type { ChartContext, ChartTypePlugin } from '../plugins/types.js';
import { centeredText, paletteColor, textWidth } from './shared.js';

/** A Sankey link between node ids. */
export interface SankeyLinkInput {
  source: string;
  target: string;
  value: number;
}

/** A laid-out node. */
export interface SankeyNode {
  id: string;
  name: string;
  column: number;
  value: number;
  inValue: number;
  outValue: number;
  x: number;
  y: number;
  height: number;
  index: number;
}

/** A laid-out link: ribbon from (x0, y0 … y0 + width) to (x1, y1 … y1 + width). */
export interface SankeyLink extends SankeyLinkInput {
  index: number;
  width: number;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** Sankey layout result. */
export interface SankeyLayout {
  nodes: SankeyNode[];
  links: SankeyLink[];
}

/** Aggregates links (sum of values per source/target pair, positive values only), in first-seen order. */
export function collectLinks(bound: BoundData, measure: string, source?: string, target?: string, levels: readonly string[] = []): SankeyLinkInput[] {
  const t = bound.table;
  const vals = t.numbers(measure) ?? [];
  const map = new Map<string, SankeyLinkInput>();
  const add = (s: string, tg: string, v: number): void => {
    const k = `${s}\u0000${tg}`;
    const l = map.get(k);
    if (l) l.value += v;
    else map.set(k, { source: s, target: tg, value: v });
  };
  if (source && target) {
    const sc = t.col(source) ?? [];
    const tc = t.col(target) ?? [];
    for (let r = 0; r < t.rowCount; r++) {
      const v = vals[r];
      if (v === null || v === undefined || !(v > 0) || isMissing(sc[r]) || isMissing(tc[r])) continue;
      add(cellKey(sc[r]), cellKey(tc[r]), v);
    }
  } else {
    const cols = levels.map((l) => t.col(l) ?? []);
    for (let r = 0; r < t.rowCount; r++) {
      const v = vals[r];
      if (v === null || v === undefined || !(v > 0)) continue;
      for (let d = 0; d + 1 < cols.length; d++) {
        const a = cols[d]?.[r];
        const b = cols[d + 1]?.[r];
        if (isMissing(a) || isMissing(b)) continue;
        add(`${d}:${cellKey(a)}`, `${d + 1}:${cellKey(b)}`, v);
      }
    }
  }
  return [...map.values()];
}

/** Lays out a Sankey diagram in `box` (pure; deterministic). Cycles are broken by ignoring back links' depth. */
export function sankeyLayout(input: readonly SankeyLinkInput[], box: Box, opts: SankeyOptions = {}, nameOf: (id: string) => string = (id) => id): SankeyLayout {
  const nodeWidth = opts.nodeWidth ?? 12;
  const padding = opts.nodePadding ?? 8;
  const iterations = opts.iterations ?? 32;
  const ids: string[] = [];
  const byId = new Map<string, SankeyNode>();
  const node = (id: string): SankeyNode => {
    let n = byId.get(id);
    if (!n) {
      n = { id, name: nameOf(id), column: 0, value: 0, inValue: 0, outValue: 0, x: 0, y: 0, height: 0, index: ids.length };
      byId.set(id, n);
      ids.push(id);
    }
    return n;
  };
  const links: SankeyLink[] = input.filter((l) => l.source !== l.target && l.value > 0).map((l, index) => ({ ...l, index, width: 0, x0: 0, y0: 0, x1: 0, y1: 0 }));
  for (const l of links) {
    node(l.source).outValue += l.value;
    node(l.target).inValue += l.value;
  }
  const nodes = ids.map((id) => byId.get(id) as SankeyNode);
  for (const n of nodes) n.value = Math.max(n.inValue, n.outValue);
  // Columns: longest path from sources (relaxation bounded by node count to survive cycles).
  for (let pass = 0; pass < nodes.length; pass++) {
    let changed = false;
    for (const l of links) {
      const s = byId.get(l.source) as SankeyNode;
      const t = byId.get(l.target) as SankeyNode;
      if (t.column < s.column + 1 && s.column + 1 < nodes.length) {
        t.column = s.column + 1;
        changed = true;
      }
    }
    if (!changed) break;
  }
  // Sinks to the last column (Excel-like justify).
  const maxCol = Math.max(0, ...nodes.map((n) => n.column));
  for (const n of nodes) if (n.outValue === 0 && n.inValue > 0) n.column = maxCol;
  const columns: SankeyNode[][] = Array.from({ length: maxCol + 1 }, () => []);
  for (const n of nodes) columns[n.column]?.push(n);
  const ky = Math.min(
    ...columns.filter((c) => c.length).map((c) => (box.height - (c.length - 1) * padding) / Math.max(1e-9, c.reduce((t, n) => t + n.value, 0))),
  );
  const colX = (c: number): number => box.x + (maxCol === 0 ? (box.width - nodeWidth) / 2 : (c * (box.width - nodeWidth)) / maxCol);
  for (const col of columns) {
    let y = box.y;
    for (const n of col) {
      n.x = colX(n.column);
      n.height = Math.max(0, n.value * ky);
      n.y = y;
      y += n.height + padding;
    }
  }
  const resolve = (col: SankeyNode[]): void => {
    col.sort((a, b) => a.y - b.y || a.index - b.index);
    let y = box.y;
    for (const n of col) {
      if (n.y < y) n.y = y;
      y = n.y + n.height + padding;
    }
    let bottom = box.y + box.height;
    for (let i = col.length - 1; i >= 0; i--) {
      const n = col[i] as SankeyNode;
      if (n.y + n.height > bottom) n.y = bottom - n.height;
      bottom = n.y - padding;
    }
  };
  const centre = (n: SankeyNode): number => n.y + n.height / 2;
  for (let it = 0; it < iterations; it++) {
    const alpha = Math.pow(0.99, it);
    const sweep = (cols: SankeyNode[][], incoming: boolean): void => {
      for (const col of cols) {
        for (const n of col) {
          let w = 0;
          let sum = 0;
          for (const l of links) {
            if (incoming ? l.target !== n.id : l.source !== n.id) continue;
            const other = byId.get(incoming ? l.source : l.target) as SankeyNode;
            w += l.value;
            sum += centre(other) * l.value;
          }
          if (w > 0) n.y += (sum / w - centre(n)) * alpha;
        }
        resolve(col);
      }
    };
    sweep(columns.slice(1), true);
    sweep(columns.slice(0, -1).reverse(), false);
  }
  // Link offsets: outgoing sorted by target position, incoming by source position.
  for (const n of nodes) {
    let sy = n.y;
    for (const l of links.filter((x) => x.source === n.id).sort((a, b) => centre(byId.get(a.target) as SankeyNode) - centre(byId.get(b.target) as SankeyNode) || a.index - b.index)) {
      l.width = l.value * ky;
      l.x0 = n.x + nodeWidth;
      l.y0 = sy;
      sy += l.width;
    }
    let ty = n.y;
    for (const l of links.filter((x) => x.target === n.id).sort((a, b) => centre(byId.get(a.source) as SankeyNode) - centre(byId.get(b.source) as SankeyNode) || a.index - b.index)) {
      l.x1 = n.x;
      l.y1 = ty;
      ty += l.value * ky;
    }
  }
  return { nodes, links };
}

/** Ribbon path of a link (cubic Béziers, closed). */
export function ribbonPath(l: SankeyLink): string {
  const xm = (l.x0 + l.x1) / 2;
  return `M${fmt(l.x0)},${fmt(l.y0)}C${fmt(xm)},${fmt(l.y0)} ${fmt(xm)},${fmt(l.y1)} ${fmt(l.x1)},${fmt(l.y1)}L${fmt(l.x1)},${fmt(l.y1 + l.width)}C${fmt(xm)},${fmt(l.y1 + l.width)} ${fmt(xm)},${fmt(l.y0 + l.width)} ${fmt(l.x0)},${fmt(l.y0 + l.width)}Z`;
}

function buildSankey(ctx: ChartContext, series: BoundSeries[]): SceneNode[] {
  const s = series[0];
  if (!s) return [];
  const o = ctx.spec.options?.sankey ?? {};
  const e = ctx.spec.encodings;
  const levels = e.hierarchy ?? [];
  const input = collectLinks(ctx.bound, s.measure, e.source, e.target, levels);
  const nameOf = (id: string): string => (e.source && e.target ? id : id.slice(id.indexOf(':') + 1));
  const font = ctx.font('label');
  // Reserve label space on the right of the last column and the left of the first.
  const names = [...new Set(input.flatMap((l) => [l.source, l.target]))].map(nameOf);
  const labelW = (o.labels ?? true) ? Math.min(ctx.plot.width * 0.25, Math.max(0, ...names.map((n) => textWidth(`${n} 00,000`, font))) + 6) : 0;
  const box = { x: ctx.plot.x, y: ctx.plot.y, width: Math.max(1, ctx.plot.width - labelW), height: ctx.plot.height };
  const layout = sankeyLayout(input, box, o, nameOf);
  const colorOf = (n: { index: number }): string => paletteColor(ctx, n.index);
  const byId = new Map(layout.nodes.map((n) => [n.id, n]));
  const linkNodes: SceneNode[] = layout.links.map((l) => {
    const src = byId.get(l.source) as SankeyNode;
    const tgt = byId.get(l.target) as SankeyNode;
    const mode = o.linkColor ?? 'source';
    const fill = mode === 'source' ? colorOf(src) : mode === 'target' ? colorOf(tgt) : mode;
    const datum: DatumRef = {
      seriesKey: s.key,
      index: 1000 + l.index,
      values: { source: src.name, target: tgt.name, [s.measure]: l.value },
      display: { x: `${src.name} → ${tgt.name}`, series: s.label, value: ctx.formatValue(s, l.value) },
    };
    return { kind: 'path', id: ctx.ids.id('sankey', 'link', l.index), role: 'series-area', d: ribbonPath(l), fill, opacity: o.linkOpacity ?? 0.4, datum, aria: { label: `${src.name} to ${tgt.name}: ${ctx.formatValue(s, l.value)}`, focusable: true } };
  });
  const nodeMarks: SceneNode[] = [];
  const labels: SceneNode[] = [];
  const nodeWidth = o.nodeWidth ?? 12;
  for (const n of layout.nodes) {
    const datum: DatumRef = { seriesKey: s.key, index: n.index, values: { node: n.name, [s.measure]: n.value }, display: { x: n.name, series: s.label, value: ctx.formatValue(s, n.value) } };
    nodeMarks.push({ kind: 'rect', id: ctx.ids.id('sankey', 'node', n.index), role: 'series-mark', x: round(n.x), y: round(n.y), width: nodeWidth, height: round(Math.max(1, n.height)), fill: colorOf(n), datum, aria: { label: `${n.name}: ${ctx.formatValue(s, n.value)}`, focusable: true } });
    if ((o.labels ?? true) && n.height >= font.size * 0.8) {
      const text = (o.showValues ?? true) ? `${n.name} ${ctx.formatValue(s, n.value)}` : n.name;
      labels.push(centeredText(ctx.ids.id('sankey', 'label', n.index), 'data-label', text, n.x + nodeWidth + 4, n.y + n.height / 2, font, ctx.theme.colors.text, 'start', { aria: { hidden: true } }));
    }
  }
  // Labels sit to the right of their nodes (the last column's inside the reserved label column).
  return [
    { kind: 'group', id: ctx.ids.id('sankey', 'links'), role: 'series', children: linkNodes, aria: { label: 'Flows' } },
    { kind: 'group', id: ctx.ids.id('series', s.key), role: 'series', children: nodeMarks, aria: { label: s.label } },
    { kind: 'group', id: ctx.ids.id('sankey', 'labels'), role: 'data-label', children: labels, aria: { hidden: true } },
  ];
}

/** Sankey plugin. */
export const sankeyPlugin: ChartTypePlugin = {
  id: 'sankey',
  label: 'Sankey',
  description: 'Flows between stages (e.g. hull → family → team): node height ∝ throughput, ribbons ∝ value.',
  coordinates: 'none',
  fieldRequirements: [
    { channel: 'hierarchy', required: false, types: ['string', 'number'], multiple: true, description: 'Stages (hull, family, team)' },
    { channel: 'source', required: false, types: ['string'], description: 'Link source' },
    { channel: 'target', required: false, types: ['string'], description: 'Link target' },
    { channel: 'y', required: true, types: ['number'], description: 'Flow value' },
  ],
  supportedOptions: ['nodeWidth', 'nodePadding', 'iterations', 'linkOpacity', 'linkColor', 'labels', 'showValues'].map((k) => `options.sankey.${k}`),
  gallery: { group: 'Planning', ids: ['BX-33'] },
  legendItems: () => [],
  buildMarks: buildSankey,
};
