/**
 * True 3-D chart types (Excel parity, research D CT-07/08/19/25/27, CO-07..09, EL-44, EL-107; ADR-0006):
 * `column3d`, `bar3d` (clustered / stacked / 100 % or `standard` = series on a depth axis, six column shapes),
 * `line3d` (ribbons), `area3d` (depth axis, stacked, 100 %), `pie3d` and `doughnut3d`.
 *
 * Every chart is modelled in world units (category extent 100 = the "base"), projected with the camera of
 * `geometry/projection3d.ts` (X/Y rotation, perspective or right-angle axes) and emitted as ordinary scene marks:
 *
 * 1. back planes (floor, back and side walls with value gridlines), drawn first;
 * 2. one silhouette per data point, grouped by series: the focusable, labelled mark that carries the datum
 *    (tooltips, keyboard navigation, the accessible mark list and focus ring use it); every silhouette is fully
 *    covered by its own faces, so it is invisible but hides anti-aliasing seams;
 * 3. the visible faces of all solids in painter's order (convex solids ordered by separating planes; faces
 *    back-face culled and shaded from the series colour), each carrying the point's datum so hit-testing respects
 *    occlusion;
 * 4. axis labels placed at projected anchor points.
 *
 * @packageDocumentation
 */
import { rgb } from 'd3-color';
import type { ChartVariant, Column3DShape, DataLabelsSpec, SceneFont, SceneNode, ScenePaint, SceneStroke, ThreeDOptions } from '@chartmaker/contracts';
import { titleText } from '../compile/axes.js';
import { labelSpecFor } from '../compile/data-labels.js';
import type { BoundPoint, BoundSeries } from '../data/bind.js';
import { cellKey } from '../data/table.js';
import { createFormatter } from '../format/number-format.js';
import { polygonPath } from '../geometry/curves.js';
import type { Box2D, Camera3D, Solid, Vec3, View3D } from '../geometry/projection3d.js';
import {
  boxCorners,
  convexHull,
  createCamera,
  dot,
  eyeSide,
  loftSolid,
  paintOrder,
  prismSolid,
  projectedAspect,
  shadeAmount,
  visibleFaces,
} from '../geometry/projection3d.js';
import { buildLinearScale } from '../scales/axis-scale.js';
import type { AxisScale } from '../scales/axis-scale.js';
import { round, textMark } from '../scene/marks.js';
import { resolveFont } from '../scene/style.js';
import { measureText, verticalMetrics } from '../text/measure.js';
import type { ChartContext, ChartTypePlugin, LegendItem } from '../plugins/types.js';
import { seriesFill } from '../plugins/shared.js';
import { barSlot } from '../plugins/column.js';
import { categoryLabel, categoryLegend, inkOn, paletteColor, pointOverrideOf } from './shared.js';
import { pieAngles } from './pie.js';

/** Category extent of the world model (the "base" of depth % / height %). */
export const BASE = 100;

type CartesianKind = 'column' | 'bar' | 'line' | 'area';

function threeDOpts(ctx: ChartContext): ThreeDOptions {
  return ctx.spec.options?.threeD ?? {};
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

/** True when a cartesian 3-D chart puts its series on a depth axis (one row per series, CT-07/19/25). */
export function seriesOnDepthAxis(kind: CartesianKind, variant: ChartVariant | undefined): boolean {
  if (kind === 'line') return true;
  return variant !== 'clustered' && variant !== 'stacked' && variant !== 'stacked100';
}

/**
 * The resolved view of a 3-D chart: spec options over Excel's defaults (X 20°, Y 15°, perspective 15°, right-angle
 * axes for clustered / stacked columns and bars; pies X 0°, Y 30°). Angles are clamped to Excel's ranges.
 */
export function resolveView(o: ThreeDOptions, kind: CartesianKind | 'pie', depthAxis: boolean): View3D {
  const pie = kind === 'pie';
  const rx = (((o.rotationX ?? (pie ? 0 : 20)) % 360) + 360) % 360;
  return {
    rotationX: rx,
    rotationY: clamp(o.rotationY ?? (pie ? 30 : 15), pie ? 0 : -90, 90),
    perspective: clamp(o.perspective ?? 15, 0, 120),
    rightAngleAxes: pie ? false : (o.rightAngleAxes ?? ((kind === 'column' || kind === 'bar') && !depthAxis)),
  };
}

/** Hex colour shaded by `k` (d3-color brighter for k > 0, darker below); non-colours are returned unchanged. */
export function shadeColor(color: string, k: number): string {
  const c = rgb(color);
  if (Number.isNaN(c.r) || Math.abs(k) < 0.005) return color;
  return (k > 0 ? c.brighter(k) : c.darker(-k)).formatHex();
}

/**
 * Ring of a 3-D column cross-section (category axis × depth axis) at value height `h`: rectangles for boxes and
 * pyramids, 24-gons (ellipses inscribed in the footprint) for cylinders and cones. `k` scales the footprint.
 */
function ring(shape: Column3DShape, cc: number, hw: number, zc: number, hd: number, k: number): [number, number][] {
  if (shape === 'box' || shape === 'pyramid' || shape === 'pyramidToMax') {
    return [
      [cc - hw * k, zc - hd * k],
      [cc + hw * k, zc - hd * k],
      [cc + hw * k, zc + hd * k],
      [cc - hw * k, zc + hd * k],
    ];
  }
  const n = 24;
  const out: [number, number][] = [];
  for (let i = 0; i < n; i++) {
    const a = -Math.PI / 2 + (i * 2 * Math.PI) / n;
    out.push([cc + hw * k * Math.cos(a), zc + hd * k * Math.sin(a)]);
  }
  return out;
}

/**
 * Solid of one 3-D column (CT-08) between value heights `h0` (base) and `h1` (data end), in world units along the
 * value axis. `apex` is the height where a partial pyramid / cone would end (the axis end in the bar's direction).
 * `toWorld` maps (category, value, depth) to world coordinates (swapped for horizontal bars).
 */
export function columnSolid(
  shape: Column3DShape,
  geo: { cc: number; hw: number; zc: number; hd: number; h0: number; h1: number; apex: number },
  toWorld: (c: number, v: number, z: number) => Vec3,
): Solid {
  const { cc, hw, zc, hd, h0, h1, apex } = geo;
  let k0 = 1;
  let k1 = 1;
  if (shape === 'pyramid' || shape === 'cone') k1 = 0;
  if (shape === 'pyramidToMax' || shape === 'coneToMax') {
    const span = apex - h0;
    k1 = Math.abs(span) < 1e-12 ? 0 : clamp((apex - h1) / span, 0, 1);
    k0 = 1;
  }
  const r0 = ring(shape, cc, hw, zc, hd, k0).map(([c, z]) => toWorld(c, h0, z));
  const r1 = ring(shape, cc, hw, zc, hd, k1).map(([c, z]) => toWorld(c, h1, z));
  return loftSolid(r0, r1);
}

/** Partial-shape footprint scale at height `h` for a stack whose full shape starts at `base` and ends at `apex`. */
function partialScale(h: number, base: number, apex: number): number {
  const span = apex - base;
  return Math.abs(span) < 1e-12 ? 0 : clamp((apex - h) / span, 0, 1);
}

/** One drawable solid with its data point. */
interface Piece {
  solid: Solid;
  series: BoundSeries;
  point: BoundPoint;
  fill: ScenePaint;
  base: string;
  stroke?: SceneStroke;
  opacity?: number;
  /** Shading reference normal (keeps the series colour). */
  reference: Vec3;
  key: string;
}

/** Fonts used by the 3-D axes. */
function axisFont(ctx: ChartContext): { font: SceneFont; color: string } {
  return { font: ctx.font('tick'), color: ctx.theme.colors.textMuted };
}

function titleFont(ctx: ChartContext): { font: SceneFont; color: string } {
  return resolveFont(ctx.spec.style?.font, {
    family: ctx.theme.fonts.family,
    size: ctx.theme.fonts.axisTitle,
    weight: ctx.theme.fonts.weight,
    color: ctx.theme.colors.textMuted,
  });
}

/** Value extent (stack edges included) of the visible series, always containing 0. */
function valueExtent(series: BoundSeries[]): [number, number] {
  let lo = 0;
  let hi = 0;
  for (const s of series)
    for (const p of s.points) {
      if (p.y !== null) {
        lo = Math.min(lo, p.y);
        hi = Math.max(hi, p.y);
      }
      if (p.y0 !== undefined) {
        lo = Math.min(lo, p.y0);
        hi = Math.max(hi, p.y0);
      }
    }
  return [lo, hi];
}

/** Key of a vertical plane x = const (rounded so shared planes of neighbouring pieces match). */
function planeKey(x: number): string {
  return (Math.round(x * 1e6) / 1e6).toFixed(6);
}

/** Draws the face set of the ordered pieces, plus silhouettes per point grouped by series. */
function emitPieces(ctx: ChartContext, pieces: Piece[], camera: Camera3D): { silhouettes: SceneNode[]; faces: SceneNode[] } {
  const order = paintOrder(
    pieces.map((p) => p.solid),
    camera,
  );
  // Vertical planes shared by two pieces of the same series (ribbon / area segments) are interior: their faces are
  // always covered, and skipping them avoids seams where anti-aliasing would let them show through.
  const shared = new Map<BoundSeries, Set<string>>();
  {
    const lo = new Map<BoundSeries, Set<string>>();
    const hi = new Map<BoundSeries, Set<string>>();
    for (const pc of pieces) {
      (lo.get(pc.series) ?? lo.set(pc.series, new Set()).get(pc.series))?.add(planeKey(pc.solid.min[0]));
      (hi.get(pc.series) ?? hi.set(pc.series, new Set()).get(pc.series))?.add(planeKey(pc.solid.max[0]));
    }
    for (const [s, set] of lo) shared.set(s, new Set([...set].filter((k) => hi.get(s)?.has(k))));
  }
  const faces: SceneNode[] = [];
  for (const idx of order) {
    const pc = pieces[idx] as Piece;
    const datum = ctx.datum(pc.series, pc.point);
    const interior = shared.get(pc.series);
    for (const f of visibleFaces(pc.solid, camera)) {
      if (interior?.size && Math.abs(f.normal[0]) > 0.999 && interior.has(planeKey((pc.solid.vertices[f.indices[0] as number] as Vec3)[0]))) continue;
      const pts = f.indices.map((i) => camera.project(pc.solid.vertices[i] as Vec3));
      const k = shadeAmount(camera, f.normal, pc.reference);
      const ref = dot(f.normal, pc.reference) > 0.999;
      const fill = ref ? pc.fill : shadeColor(pc.base, k);
      faces.push({
        kind: 'path',
        id: ctx.ids.id('series', pc.series.key, 'point', pc.point.index, pc.key, f.name),
        role: 'series-mark',
        d: polygonPath(pts),
        fill,
        // A hairline in the face's own colour closes anti-aliasing seams between adjacent faces.
        stroke: pc.stroke ?? { paint: typeof fill === 'string' ? fill : pc.base, width: 0.5, join: 'round' },
        ...(pc.opacity !== undefined ? { opacity: pc.opacity } : {}),
        datum,
        aria: { hidden: true },
      });
    }
  }
  // Silhouettes: one per point (all its pieces as sub-paths), grouped by series in data order.
  const bySeries = new Map<BoundSeries, Map<number, Piece[]>>();
  for (const pc of pieces) {
    const m = bySeries.get(pc.series) ?? new Map<number, Piece[]>();
    m.set(pc.point.index, [...(m.get(pc.point.index) ?? []), pc]);
    bySeries.set(pc.series, m);
  }
  const silhouettes: SceneNode[] = [];
  for (const [s, points] of [...bySeries.entries()].sort((a, b) => a[0].index - b[0].index)) {
    const children: SceneNode[] = [];
    for (const [index, list] of [...points.entries()].sort((a, b) => a[0] - b[0])) {
      const first = list[0] as Piece;
      const d = list
        .map((pc) => convexHull(pc.solid.vertices.map((v) => camera.project(v))))
        .filter((h) => h.length >= 3)
        .map((h) => polygonPath(h))
        .join('');
      if (!d) continue;
      const translucent = first.opacity !== undefined && first.opacity < 1;
      children.push({
        kind: 'path',
        id: ctx.ids.id('series', s.key, 'point', index),
        role: 'series-mark',
        d,
        fill: first.base,
        ...(translucent ? { opacity: 0 } : {}),
        datum: ctx.datum(s, first.point),
        aria: { label: ctx.pointLabel(s, first.point), focusable: true },
      });
    }
    silhouettes.push({ kind: 'group', id: ctx.ids.id('series', s.key), role: 'series', aria: { label: s.label }, children });
  }
  return { silhouettes, faces };
}

/** Cartesian 3-D layout: world box, value scale, rows and the fitted camera. */
interface Cartesian3D {
  kind: CartesianKind;
  depthAxis: boolean;
  rows: BoundSeries[][];
  nCats: number;
  ux: number;
  uz: number;
  depth: number;
  /** World extent of the value axis. */
  lv: number;
  value: AxisScale;
  vw(v: number): number;
  toWorld(c: number, v: number, z: number): Vec3;
  size: Vec3;
  camera: Camera3D;
  gapWidth: number;
  barDepth: number;
}

function buildValueScale(ctx: ChartContext, series: BoundSeries[], kind: CartesianKind): AxisScale {
  const [lo, hi] = valueExtent(series);
  const percent = series.length > 0 && series.every((s) => s.percent);
  let spec = ctx.spec.axes?.y ?? {};
  if (percent) spec = { min: lo < 0 ? -1 : 0, max: hi > 0 ? 1 : 0, numberFormat: '0%', ...spec };
  const len = Math.max(40, (kind === 'bar' ? ctx.plot.width : ctx.plot.height) * 0.75);
  const orientation = kind === 'bar' ? 'horizontal' : 'vertical';
  return buildLinearScale({ axis: 'y', spec: { ...spec, reverse: false }, orientation, start: orientation === 'horizontal' ? 0 : len, end: orientation === 'horizontal' ? len : 0 }, lo, hi === lo ? lo + 1 : hi, percent);
}

/** Lays out a cartesian 3-D chart in `box` (the plot minus label reserves). */
function layoutCartesian(ctx: ChartContext, series: BoundSeries[], kind: CartesianKind, box: Box2D): Cartesian3D {
  const o = threeDOpts(ctx);
  const depthAxis = seriesOnDepthAxis(kind, ctx.spec.variant);
  const ordered = o.reverseSeries ? [...series].reverse() : series;
  const rows = depthAxis ? ordered.map((s) => [s]) : [ordered];
  const nCats = Math.max(1, ctx.bound.categories.length);
  const ux = BASE / nCats;
  const uz = (ux * clamp(o.depthPercent ?? 100, 20, 2000)) / 100;
  const depth = Math.max(1, rows.length) * uz;
  const gapDepth = clamp(o.gapDepth ?? 150, 0, 500);
  const gapWidth = clamp(o.gapWidth ?? 150, 0, 500);
  const barDepth = uz / (1 + gapDepth / 100);
  const value = buildValueScale(ctx, series, kind);
  const view = resolveView(o, kind, depthAxis);
  const horizontal = kind === 'bar';
  const toWorld = (c: number, v: number, z: number): Vec3 => (horizontal ? [v, c, z] : [c, v, z]);
  const sizeFor = (lv: number): Vec3 => (horizontal ? [lv, BASE, depth] : [BASE, lv, depth]);
  const corners = (lv: number): Vec3[] => boxCorners([0, 0, 0], sizeFor(lv));
  const centerOf = (lv: number): Vec3 => {
    const s = sizeFor(lv);
    return [s[0] / 2, s[1] / 2, s[2] / 2];
  };
  let lv: number;
  if (o.heightPercent !== undefined) lv = (BASE * clamp(o.heightPercent, 5, 500)) / 100;
  else {
    // Autoscale: the value extent whose projection has the aspect of the box (bisection in log space).
    const target = box.width / Math.max(1, box.height);
    let a = Math.log(5);
    let b = Math.log(500);
    for (let i = 0; i < 28; i++) {
      const m = (a + b) / 2;
      const asp = projectedAspect(view, centerOf(Math.exp(m)), corners(Math.exp(m)));
      // Columns: a taller model is narrower (aspect falls); bars: a wider model (aspect rises).
      if (horizontal ? asp < target : asp > target) a = m;
      else b = m;
    }
    // Never flatter than 60 % of a 2-D chart's proportions (deep floors would otherwise squash the values).
    const floor = (BASE * 0.6 * (horizontal ? box.width / Math.max(1, box.height) : box.height / Math.max(1, box.width)));
    lv = Math.round(clamp(Math.max(Math.exp((a + b) / 2), floor), 5, 500) * 1000) / 1000;
  }
  const [d0, d1] = value.domain;
  const vw = (v: number): number => ((clamp(v, Math.min(d0, d1), Math.max(d0, d1)) - d0) / (d1 - d0 || 1)) * lv;
  const camera = createCamera(view, centerOf(lv), corners(lv), box);
  return { kind, depthAxis, rows, nCats, ux, uz, depth, lv, value, vw, toWorld, size: sizeFor(lv), camera, gapWidth, barDepth };
}

function pieceStyle(ctx: ChartContext, s: BoundSeries, p: BoundPoint): Pick<Piece, 'fill' | 'base' | 'stroke' | 'opacity'> {
  const fill = seriesFill(ctx, s, p) ?? ctx.seriesColor(s);
  const st = ctx.seriesStyle(s, p);
  const stroke = st.stroke ? ctx.paints.stroke(st.stroke, { color: ctx.seriesColor(s), width: 1 }) : undefined;
  return {
    fill,
    base: typeof fill === 'string' ? fill : ctx.seriesColor(s),
    ...(stroke ? { stroke } : {}),
    ...(st.opacity !== undefined ? { opacity: st.opacity } : {}),
  };
}

const FRONT: Vec3 = [0, 0, -1];

/** Pieces of a 3-D column / bar chart (one solid per point). */
function columnPieces(ctx: ChartContext, L: Cartesian3D): Piece[] {
  const o = threeDOpts(ctx);
  const pieces: Piece[] = [];
  const [d0, d1] = L.value.domain;
  const zeroH = L.vw(clamp(0, Math.min(d0, d1), Math.max(d0, d1)));
  L.rows.forEach((row, ri) => {
    const zc = (ri + 0.5) * L.uz;
    const hd = L.barDepth / 2;
    const stacked = row.some((s) => s.stacked);
    row.forEach((s, si) => {
      const shape = o.seriesShapes?.[s.key] ?? o.shape ?? 'box';
      for (const p of s.points) {
        if (p.y === null) continue;
        let cc = (p.index + 0.5) * L.ux;
        let hw = L.ux / (1 + L.gapWidth / 100) / 2;
        if (!L.depthAxis && !stacked && row.length > 1) {
          const slot = barSlot(L.ux, row.length, si, L.gapWidth, 0);
          cc += slot.offset;
          hw = slot.width / 2;
        }
        const h0 = stacked ? L.vw(p.y0 ?? 0) : zeroH;
        const h1 = L.vw(p.y);
        const up = h1 >= h0;
        const apex = up ? L.lv : 0;
        let solid: Solid;
        if ((shape === 'pyramidToMax' || shape === 'coneToMax') && stacked) {
          // Stacked partial shapes are slices of one shape standing on the zero line.
          const k0 = partialScale(h0, zeroH, apex);
          const k1 = partialScale(h1, zeroH, apex);
          const r0 = ring(shape, cc, hw, zc, hd, k0).map(([c, z]) => L.toWorld(c, h0, z));
          const r1 = ring(shape, cc, hw, zc, hd, k1).map(([c, z]) => L.toWorld(c, h1, z));
          solid = loftSolid(r0, r1);
        } else solid = columnSolid(shape, { cc, hw, zc, hd, h0, h1, apex }, L.toWorld);
        pieces.push({ solid, series: s, point: p, ...pieceStyle(ctx, s, p), reference: FRONT, key: 'solid' });
        const top = L.toWorld(cc, stacked ? (h0 + h1) / 2 : h1, zc - hd);
        const [lx, ly] = L.camera.project(top);
        ctx.addLabel({ series: s, point: p, x: lx, y: ly, defaultPosition: stacked ? 'center' : L.kind === 'bar' ? (up ? 'right' : 'left') : up ? 'above' : 'below' });
      }
    });
  });
  return pieces;
}

/** Splits a quad profile whose top and bottom cross (negative stacks) into convex pieces. */
function profilePieces(xa: number, xb: number, ba: number, bb: number, ta: number, tb: number): [number, number][][] {
  const da = ta - ba;
  const db = tb - bb;
  if (da * db < 0) {
    const t = da / (da - db);
    const xm = xa + t * (xb - xa);
    const ym = ba + t * (bb - ba);
    return [
      [
        [xa, ba],
        [xm, ym],
        [xa, ta],
      ],
      [
        [xm, ym],
        [xb, bb],
        [xb, tb],
      ],
    ];
  }
  return [
    [
      [xa, ba],
      [xb, bb],
      [xb, tb],
      [xa, ta],
    ],
  ];
}

/** Pieces of a 3-D line (ribbons) or 3-D area chart: each point owns the half-segments to its neighbours. */
function linePieces(ctx: ChartContext, L: Cartesian3D): Piece[] {
  const pieces: Piece[] = [];
  const area = L.kind === 'area';
  const thick = Math.max(0.5, L.lv * 0.025);
  L.rows.forEach((row, ri) => {
    const zc = (ri + 0.5) * L.uz;
    const hd = L.barDepth / 2;
    for (const s of row) {
      const pts = s.points;
      const xOf = (p: BoundPoint): number => (p.index + 0.5) * L.ux;
      for (let i = 0; i < pts.length; i++) {
        const p = pts[i] as BoundPoint;
        if (p.y === null) continue;
        const style = pieceStyle(ctx, s, p);
        const top = (q: BoundPoint): number => L.vw(q.y ?? 0);
        const bottom = (q: BoundPoint): number => (s.stacked ? L.vw(q.y0 ?? 0) : L.vw(0));
        const halves: [BoundPoint | undefined, boolean][] = [
          [pts[i - 1], true],
          [pts[i + 1], false],
        ];
        let k = 0;
        for (const [q, left] of halves) {
          const x0 = xOf(p);
          let x1: number;
          let t1: number;
          let b1: number;
          if (q && q.y !== null) {
            x1 = (x0 + xOf(q)) / 2;
            t1 = (top(p) + top(q)) / 2;
            b1 = (bottom(p) + bottom(q)) / 2;
          } else if (area && !q) {
            // Area ends run flat to the edge of the first / last category band.
            x1 = left ? x0 - L.ux / 2 : x0 + L.ux / 2;
            t1 = top(p);
            b1 = bottom(p);
          } else continue;
          const [xa, xb] = left ? [x1, x0] : [x0, x1];
          const [ta, tb] = left ? [t1, top(p)] : [top(p), t1];
          const [ba, bb] = left ? [b1, bottom(p)] : [bottom(p), b1];
          const profiles = area ? profilePieces(xa, xb, ba, bb, ta, tb) : profilePieces(xa, xb, ta - thick / 2, tb - thick / 2, ta + thick / 2, tb + thick / 2);
          for (const prof of profiles) {
            const world = prof.map(([c, v]) => L.toWorld(c, v, 0));
            const solid = prismFromWorld(world, zc - hd, zc + hd);
            if (solid.faces.length < 4) continue;
            pieces.push({ solid, series: s, point: p, ...style, reference: FRONT, key: `piece-${k++}` });
          }
        }
        if (k === 0 && !area) {
          // An isolated point: a short ribbon stub so it stays visible and hoverable.
          const x0 = xOf(p) - L.ux * 0.15;
          const x1 = xOf(p) + L.ux * 0.15;
          const y = top(p);
          const solid = prismFromWorld(
            [
              [x0, y - thick / 2],
              [x1, y - thick / 2],
              [x1, y + thick / 2],
              [x0, y + thick / 2],
            ].map(([c, v]) => L.toWorld(c as number, v as number, 0)),
            zc - hd,
            zc + hd,
          );
          pieces.push({ solid, series: s, point: p, ...style, reference: FRONT, key: 'piece-0' });
        }
        const anchorV = area && s.stacked ? (top(p) + bottom(p)) / 2 : top(p) + (area ? 0 : thick / 2);
        const [lx, ly] = L.camera.project(L.toWorld(xOf(p), anchorV, zc - hd));
        ctx.addLabel({ series: s, point: p, x: lx, y: ly, defaultPosition: area && s.stacked ? 'center' : 'above' });
      }
    }
  });
  return pieces;
}

/** A prism from a planar world profile (all z = 0) extruded between `z0` and `z1`. */
function prismFromWorld(profile: Vec3[], z0: number, z1: number): Solid {
  return prismSolid(
    profile.map((p) => [p[0], p[1]] as [number, number]),
    z0,
    z1,
  );
}

/** Text width of the widest string. */
function maxWidth(texts: string[], font: SceneFont): number {
  return Math.max(0, ...texts.map((t) => measureText(t, font)));
}

/** Builds the marks of a cartesian 3-D chart. */
function buildCartesian(ctx: ChartContext, series: BoundSeries[], kind: CartesianKind): SceneNode[] {
  if (!series.length || !ctx.bound.categories.length) return [];
  const o = threeDOpts(ctx);
  const plot = ctx.plot;
  const compact = ctx.compact;
  const { font, color } = axisFont(ctx);
  const tFont = titleFont(ctx);
  const vm = verticalMetrics(font);
  const lineH = font.size * 1.25;
  const horizontal = kind === 'bar';
  const xAxis = ctx.spec.axes?.x ?? {};
  const yAxis = ctx.spec.axes?.y ?? {};
  const showCats = !compact && xAxis.visible !== false;
  const showValues = !compact && yAxis.visible !== false;
  const depthAxis = seriesOnDepthAxis(kind, ctx.spec.variant);
  const showSeries = !compact && depthAxis && series.length > 1;
  const probe = buildValueScale(ctx, series, kind);
  const valueTexts = probe.ticks.map((t) => t.label);
  const catTexts = ctx.bound.categories.map((c) => c.label);
  const xTitle = compact ? undefined : titleText(xAxis.title);
  const yTitle = compact ? undefined : titleText(yAxis.title);
  const titleH = tFont.font.size * 1.25 + 4;
  // Reserves around the projected box for the labels.
  const reserve = { left: 4, right: 4, top: 4, bottom: 4 };
  if (horizontal) {
    if (showCats) reserve.left += Math.min(plot.width * 0.3, maxWidth(catTexts, font)) + 8;
    if (showValues) reserve.bottom += lineH + 4;
    if (xTitle) reserve.left += titleH;
    if (yTitle) reserve.bottom += titleH;
  } else {
    if (showValues) reserve.left += maxWidth(valueTexts, font) + 8;
    if (showCats) reserve.bottom += lineH + 4;
    if (yTitle) reserve.left += titleH;
    if (xTitle) reserve.bottom += titleH;
  }
  if (showSeries) reserve.right += Math.min(plot.width * 0.25, maxWidth(series.map((s) => s.label), font)) + 8;
  const box: Box2D = {
    x: plot.x + reserve.left,
    y: plot.y + reserve.top,
    width: Math.max(1, plot.width - reserve.left - reserve.right),
    height: Math.max(1, plot.height - reserve.top - reserve.bottom),
  };
  const L = layoutCartesian(ctx, series, kind, box);
  const cam = L.camera;
  const [W, H, D] = L.size;
  const center: Vec3 = [W / 2, H / 2, D / 2];
  // Back planes: the walls on the far side of the viewer.
  const eyeRight = eyeSide(cam, [1, 0, 0], center) > 0;
  const eyeFront = eyeSide(cam, [0, 0, -1], center) >= 0;
  const eyeAbove = eyeSide(cam, [0, 1, 0], center) >= 0;
  const xSide = eyeRight ? 0 : W;
  const xOther = W - xSide;
  const zBack = eyeFront ? D : 0;
  const zNear = D - zBack;
  const out: SceneNode[] = [];
  const P = (p: Vec3): [number, number] => cam.project(p);
  if (!compact) {
    const gridStroke: SceneStroke = { paint: ctx.theme.colors.grid, width: ctx.theme.marks.gridWidth };
    const walls: SceneNode[] = [];
    const plane = (name: string, pts: Vec3[], fill: string | undefined, stroke: SceneStroke): void => {
      walls.push({ kind: 'path', id: ctx.ids.id('walls', name), role: name === 'floor' ? 'floor' : 'wall', d: polygonPath(pts.map(P)), ...(fill ? { fill } : {}), stroke, aria: { hidden: true } });
    };
    plane(
      'floor',
      [
        [0, 0, 0],
        [W, 0, 0],
        [W, 0, D],
        [0, 0, D],
      ],
      eyeAbove ? o.floorColor : undefined,
      gridStroke,
    );
    plane(
      'back',
      [
        [0, 0, zBack],
        [W, 0, zBack],
        [W, H, zBack],
        [0, H, zBack],
      ],
      o.wallColor,
      gridStroke,
    );
    plane(
      'side',
      [
        [xSide, 0, 0],
        [xSide, 0, D],
        [xSide, H, D],
        [xSide, H, 0],
      ],
      o.wallColor,
      gridStroke,
    );
    if (yAxis.gridlines?.major !== false) {
      L.value.ticks.forEach((t, i) => {
        const h = L.vw(t.value);
        const pts: Vec3[] = horizontal
          ? [
              [h, 0, zNear],
              [h, 0, zBack],
              [h, H, zBack],
            ]
          : [
              [xSide, h, zNear],
              [xSide, h, zBack],
              [xOther, h, zBack],
            ];
        walls.push({ kind: 'polyline', id: ctx.ids.id('gridline', 'y', i), role: 'gridline', points: pts.map(P).map(([x, y]) => [round(x), round(y)] as [number, number]), stroke: gridStroke, aria: { hidden: true } });
      });
    }
    const axisStroke: SceneStroke = { paint: ctx.theme.colors.axis, width: ctx.theme.marks.axisWidth };
    const a0 = P(horizontal ? [xSide, 0, zNear] : [0, 0, zNear]);
    const a1 = P(horizontal ? [xSide, H, zNear] : [W, 0, zNear]);
    walls.push({ kind: 'line', id: ctx.ids.id('axis', 'x', 'line'), role: 'axis-line', x1: round(a0[0]), y1: round(a0[1]), x2: round(a1[0]), y2: round(a1[1]), stroke: axisStroke, aria: { hidden: true } });
    out.push({ kind: 'group', id: ctx.ids.id('walls'), role: 'gridline', children: walls, aria: { hidden: true } });
  }

  const pieces = kind === 'column' || kind === 'bar' ? columnPieces(ctx, L) : linePieces(ctx, L);
  const { silhouettes, faces } = emitPieces(ctx, pieces, cam);
  out.push(...silhouettes);
  out.push({ kind: 'group', id: ctx.ids.id('faces'), role: 'series-faces', children: faces, aria: { hidden: true } });

  // Axis labels in projected space.
  const labels: SceneNode[] = [];
  if (showValues) {
    L.value.ticks.forEach((t, i) => {
      const h = L.vw(t.value);
      if (horizontal) {
        const [x, y] = P([h, 0, zNear]);
        labels.push(textMark(ctx.ids.id('axis', 'y', 'label', i), 'axis-label', t.label, x, y + 4 + vm.ascent, font, color, 'middle'));
      } else {
        const [x, y] = P([xSide, h, zNear]);
        const right = !eyeRight;
        labels.push(textMark(ctx.ids.id('axis', 'y', 'label', i), 'axis-label', t.label, right ? x + 6 : x - 6, y + vm.capHeight / 2, font, color, right ? 'start' : 'end'));
      }
    });
  }
  if (showCats) {
    const anchors = ctx.bound.categories.map((_, i): [number, number] => P(horizontal ? [xSide, (i + 0.5) * L.ux, zNear] : [(i + 0.5) * L.ux, 0, zNear]));
    let spacing = Infinity;
    for (let i = 1; i < anchors.length; i++) {
      const a = anchors[i - 1] as [number, number];
      const b = anchors[i] as [number, number];
      spacing = Math.min(spacing, horizontal ? Math.abs(b[1] - a[1]) : Math.abs(b[0] - a[0]));
    }
    const need = horizontal ? lineH : maxWidth(catTexts, font) + 6;
    const auto = Number.isFinite(spacing) && spacing > 0 ? Math.max(1, Math.ceil(need / spacing)) : 1;
    const fixed = xAxis.labels?.interval;
    const interval = typeof fixed === 'number' && fixed >= 1 ? Math.round(fixed) : auto;
    ctx.bound.categories.forEach((c, i) => {
      if (i % interval !== 0) return;
      const [x, y] = anchors[i] as [number, number];
      const text = catTexts[i] ?? c.label;
      if (horizontal) labels.push(textMark(ctx.ids.id('axis', 'x', 'label', i), 'axis-label', text, eyeRight ? x - 6 : x + 6, y + vm.capHeight / 2, font, color, eyeRight ? 'end' : 'start'));
      else labels.push(textMark(ctx.ids.id('axis', 'x', 'label', i), 'axis-label', text, x, y + 4 + vm.ascent, font, color, 'middle'));
    });
  }
  if (showSeries) {
    L.rows.forEach((row, ri) => {
      const s = row[0] as BoundSeries;
      const [x, y] = P([xOther, 0, (ri + 0.5) * L.uz]);
      const right = xOther > 0;
      labels.push(textMark(ctx.ids.id('axis', 'depth', 'label', ri), 'axis-label', s.label, right ? x + 6 : x - 6, y + vm.capHeight / 2, font, color, right ? 'start' : 'end'));
    });
  }
  const valueTitle = yTitle;
  const catTitle = xTitle;
  if (valueTitle || catTitle) {
    const tf = tFont.font;
    const tvm = verticalMetrics(tf);
    const leftTitle = horizontal ? catTitle : valueTitle;
    const bottomTitle = horizontal ? valueTitle : catTitle;
    if (leftTitle) {
      const x = plot.x + tvm.ascent;
      const y = box.y + box.height / 2;
      labels.push(textMark(ctx.ids.id('axis', horizontal ? 'x' : 'y', 'title'), 'axis-title', leftTitle, x, y, tf, tFont.color, 'middle', { rotate: -90 }));
    }
    if (bottomTitle) labels.push(textMark(ctx.ids.id('axis', horizontal ? 'y' : 'x', 'title'), 'axis-title', bottomTitle, box.x + box.width / 2, plot.y + plot.height - 4 - (tf.size * 1.25 - tvm.ascent), tf, tFont.color, 'middle'));
  }
  if (labels.length) out.push({ kind: 'group', id: ctx.ids.id('axes'), role: 'axis', children: labels, aria: { hidden: true } });
  return out;
}

// ---------------------------------------------------------------------------------------------------------------
// 3-D pie and doughnut

interface Slice3D {
  series: BoundSeries;
  point: BoundPoint;
  value: number;
  share: number;
  a0: number;
  a1: number;
  r0: number;
  r1: number;
  /** Explosion offset (world). */
  ox: number;
  oz: number;
  fill: ScenePaint;
  base: string;
}

const TAU = Math.PI * 2;

/** Point on a pie ring: angle clockwise from 12 o'clock seen from above (12 o'clock = far side). */
function pieAt(r: number, a: number, y: number, ox: number, oz: number): Vec3 {
  return [ox + r * Math.sin(a), y, oz + r * Math.cos(a)];
}

/** Arc sample angles from a0 to a1 (≤ 3° steps). */
function arcAngles(a0: number, a1: number): number[] {
  const n = Math.max(1, Math.ceil((a1 - a0) / ((3 * Math.PI) / 180)));
  return Array.from({ length: n + 1 }, (_, i) => a0 + ((a1 - a0) * i) / n);
}

/** One flat face of a 3-D pie (walls are depth-sorted; caps go last). */
interface PieFace {
  slice: Slice3D;
  name: string;
  pts: Vec3[];
  normal: Vec3;
}

/** The faces of one 3-D pie slice: outer (and inner) wall segments, radial walls, top and bottom caps. */
export function pieSliceFaces(sl: Pick<Slice3D, 'a0' | 'a1' | 'r0' | 'r1' | 'ox' | 'oz'>, thickness: number): { walls: Omit<PieFace, 'slice'>[]; top: Omit<PieFace, 'slice'>; bottom: Omit<PieFace, 'slice'> } {
  const { a0, a1, r0, r1, ox, oz } = sl;
  const t = thickness;
  const angles = arcAngles(a0, a1);
  const walls: Omit<PieFace, 'slice'>[] = [];
  for (let i = 0; i + 1 < angles.length; i++) {
    const b0 = angles[i] as number;
    const b1 = angles[i + 1] as number;
    const m = (b0 + b1) / 2;
    walls.push({ name: `outer-${i}`, pts: [pieAt(r1, b0, 0, ox, oz), pieAt(r1, b1, 0, ox, oz), pieAt(r1, b1, t, ox, oz), pieAt(r1, b0, t, ox, oz)], normal: [Math.sin(m), 0, Math.cos(m)] });
    if (r0 > 0) walls.push({ name: `inner-${i}`, pts: [pieAt(r0, b1, 0, ox, oz), pieAt(r0, b0, 0, ox, oz), pieAt(r0, b0, t, ox, oz), pieAt(r0, b1, t, ox, oz)], normal: [-Math.sin(m), 0, -Math.cos(m)] });
  }
  if (a1 - a0 < TAU - 1e-9) {
    walls.push({ name: 'start', pts: [pieAt(r0, a0, 0, ox, oz), pieAt(r1, a0, 0, ox, oz), pieAt(r1, a0, t, ox, oz), pieAt(r0, a0, t, ox, oz)], normal: [-Math.cos(a0), 0, Math.sin(a0)] });
    walls.push({ name: 'end', pts: [pieAt(r1, a1, 0, ox, oz), pieAt(r0, a1, 0, ox, oz), pieAt(r0, a1, t, ox, oz), pieAt(r1, a1, t, ox, oz)], normal: [Math.cos(a1), 0, -Math.sin(a1)] });
  }
  const cap = (y: number): Vec3[] => [...angles.map((a) => pieAt(r1, a, y, ox, oz)), ...(r0 > 0 ? [...angles].reverse().map((a) => pieAt(r0, a, y, ox, oz)) : [pieAt(0, 0, y, ox, oz)])];
  return { walls, top: { name: 'top', pts: cap(t), normal: [0, 1, 0] }, bottom: { name: 'bottom', pts: cap(0), normal: [0, -1, 0] } };
}

function pieLabelText(ctx: ChartContext, sl: Slice3D, ls: DataLabelsSpec): string {
  const parts: string[] = [];
  const vf = ls.numberFormat ? createFormatter(ls.numberFormat) : (v: number) => ctx.formatValue(sl.series, v);
  for (const c of ls.contents ?? ['value']) {
    if (c === 'value') parts.push(vf(sl.value));
    else if (c === 'percentage') parts.push(createFormatter(ls.percentFormat ?? '0%')(sl.share));
    else if (c === 'categoryName' || c === 'xValue') parts.push(categoryLabel(ctx, sl.point));
    else if (c === 'seriesName') parts.push(sl.series.label);
    else if (c === 'field') {
      const f = ls.field ?? ctx.spec.encodings.label;
      const v = f ? sl.point.extra[f] : undefined;
      if (v !== undefined && v !== null) parts.push(cellKey(v));
    }
  }
  return parts.join(ls.separator ?? ', ');
}

function sliceFill(ctx: ChartContext, s: BoundSeries, p: BoundPoint, vary: boolean): ScenePaint {
  const o = pointOverrideOf(ctx, s, p)?.style?.fill;
  if (o !== undefined) return ctx.paints.paint(o) ?? ctx.seriesColor(s);
  return vary ? paletteColor(ctx, p.index) : ctx.seriesColor(s);
}

function buildPie3D(ctx: ChartContext, series: BoundSeries[], doughnut: boolean): SceneNode[] {
  const o = threeDOpts(ctx);
  const pie = ctx.spec.options?.pie ?? {};
  const vary = pie.varyColors ?? true;
  const rings = doughnut ? series : series.slice(0, 1);
  if (!rings.length) return [];
  if (!doughnut && series.length > 1) ctx.diagnostics.push({ level: 'info', code: 'pie-first-series', message: 'A pie shows the first series only; use a doughnut for several series' });
  const view = resolveView(o, 'pie', false);
  const start = o.rotationX ?? pie.firstSliceAngle ?? 0;
  const R = 1;
  const hole = doughnut ? clamp(pie.holeSize ?? 50, 10, 90) / 100 : 0;
  const thickness = (R * 0.25 * clamp(o.heightPercent ?? 100, 5, 500)) / 100;
  const ringW = (R - hole * R) / rings.length;
  const explosionOf = (s: BoundSeries, p: BoundPoint): number => (pointOverrideOf(ctx, s, p)?.explosion ?? pie.explosion ?? 0) / 100;
  const slices: Slice3D[] = [];
  let maxE = 0;
  rings.forEach((s, ri) => {
    const values = s.points.map((p) => p.raw);
    const total = values.reduce<number>((t, v) => t + (v === null ? 0 : Math.abs(v)), 0);
    const angles = pieAngles(values, start);
    const r0 = doughnut ? hole * R + ri * ringW : 0;
    const r1 = doughnut ? r0 + ringW : R;
    s.points.forEach((p, i) => {
      const a = angles[i];
      if (!a || p.raw === null || a.a1 <= a.a0) return;
      const e = doughnut && ri < rings.length - 1 ? 0 : explosionOf(s, p);
      maxE = Math.max(maxE, e);
      const m = (a.a0 + a.a1) / 2;
      const fill = sliceFill(ctx, s, p, vary);
      slices.push({ series: s, point: p, value: p.raw, share: total > 0 ? Math.abs(p.raw) / total : 0, a0: a.a0, a1: a.a1, r0, r1, ox: e * R * Math.sin(m), oz: e * R * Math.cos(m), fill, base: typeof fill === 'string' ? fill : ctx.seriesColor(s) });
    });
  });
  // Label reserve (outside labels) and camera fit on the rims.
  const family = ctx.theme.fonts.family;
  const labelled = slices.map((sl) => ({ sl, ls: labelSpecFor(ctx.spec, sl.series, sl.point.xKey, sl.point.index) }));
  let reserveW = 0;
  for (const { sl, ls } of labelled) {
    if (!ls || ls.position === 'center' || ls.position === 'insideEnd' || ls.position === 'insideBase') continue;
    const { font } = resolveFont(ls.style?.font, { family, size: ctx.theme.fonts.label, weight: ctx.theme.fonts.weight, color: ctx.theme.colors.text });
    reserveW = Math.max(reserveW, measureText(pieLabelText(ctx, sl, ls), font) + 16);
  }
  const plot = ctx.plot;
  const reserve = Math.min(plot.width * 0.3, reserveW);
  const box: Box2D = { x: plot.x + reserve, y: plot.y + (reserve ? 10 : 2), width: Math.max(1, plot.width - 2 * reserve), height: Math.max(1, plot.height - (reserve ? 20 : 4)) };
  const rim: Vec3[] = [];
  const Rf = R * (1 + maxE);
  for (let i = 0; i < 72; i++) {
    const a = (i * TAU) / 72;
    rim.push(pieAt(Rf, a, 0, 0, 0), pieAt(Rf, a, thickness, 0, 0));
  }
  const cam = createCamera(view, [0, thickness / 2, 0], rim, box);
  const P = (p: Vec3): [number, number] => cam.project(p);
  const above = view.rotationY > 0;
  const walls: PieFace[] = [];
  const caps: PieFace[] = [];
  for (const sl of slices) {
    const f = pieSliceFaces(sl, thickness);
    for (const w of f.walls) walls.push({ ...w, slice: sl });
    caps.push({ ...(above ? f.top : f.bottom), slice: sl });
  }
  const visible = (f: PieFace): boolean => dot(f.normal, cam.toViewer(f.pts[0] as Vec3)) > 1e-9;
  const centroid = (pts: Vec3[]): Vec3 => {
    const c: Vec3 = [0, 0, 0];
    for (const p of pts) for (let k = 0; k < 3; k++) c[k] = (c[k] as number) + (p[k] as number) / pts.length;
    return c;
  };
  const sortedWalls = walls
    .filter(visible)
    .map((f, i) => ({ f, i, d: cam.depth(centroid(f.pts)) }))
    .sort((a, b) => b.d - a.d || a.i - b.i)
    .map((x) => x.f);
  const top: Vec3 = [0, 1, 0];
  const faceMark = (f: PieFace, focusable: boolean): SceneNode => {
    const sl = f.slice;
    const st = ctx.seriesStyle(sl.series, sl.point);
    const ref = f.name === 'top' || f.name === 'bottom';
    const fill = ref ? sl.fill : shadeColor(sl.base, shadeAmount(cam, f.normal, top));
    // Caps get the 2-D pie's slice separators; wall segments a hairline of their own colour (no seams).
    const stroke = ctx.paints.stroke(st.stroke, ref ? { color: ctx.theme.colors.background, width: 1, join: 'round' } : { color: typeof fill === 'string' ? fill : sl.base, width: 0.5, join: 'round' });
    const pct = createFormatter('0.0%')(sl.share);
    return {
      kind: 'path',
      id: ctx.ids.id('series', sl.series.key, 'point', sl.point.index, ...(focusable ? [] : [f.name])),
      role: 'series-mark',
      d: polygonPath(f.pts.map(P)),
      fill,
      ...(stroke ? { stroke } : {}),
      ...(st.opacity !== undefined ? { opacity: st.opacity } : {}),
      datum: ctx.datum(sl.series, sl.point, { share: round(sl.share * 1e4) / 1e4 }),
      aria: focusable ? { label: `${sl.series.label}, ${categoryLabel(ctx, sl.point)}: ${ctx.formatValue(sl.series, sl.value)} (${pct})`, focusable: true } : { hidden: true },
    };
  };
  const out: SceneNode[] = [];
  out.push({ kind: 'group', id: ctx.ids.id('faces'), role: 'series-faces', aria: { hidden: true }, children: sortedWalls.map((f) => faceMark(f, false)) });
  // Caps are never hidden by walls (they lie on the extreme plane facing the viewer): drawn last, as the focusable marks.
  for (const s of rings) {
    const children = caps.filter((c) => c.slice.series === s).map((c) => faceMark(c, true));
    out.push({ kind: 'group', id: ctx.ids.id('series', s.key), role: 'series', aria: { label: s.label }, children });
  }
  out.push(...pieLabels(ctx, labelled, cam, thickness));
  return out;
}

/** Even-odd point-in-polygon test. */
function insidePolygon(px: number, py: number, pts: readonly [number, number][]): boolean {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i] as [number, number];
    const [xj, yj] = pts[j] as [number, number];
    if (yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Data labels of a 3-D pie: inside on the top face, or outside with leader lines (de-overlapped per side). */
function pieLabels(ctx: ChartContext, labelled: { sl: Slice3D; ls: DataLabelsSpec | undefined }[], cam: Camera3D, thickness: number): SceneNode[] {
  const family = ctx.theme.fonts.family;
  const out: SceneNode[] = [];
  const outside: { sl: Slice3D; text: string; font: SceneFont; color: string; anchor: [number, number]; x: number; y: number; right: boolean }[] = [];
  const [cx] = cam.project([0, thickness, 0]);
  for (const { sl, ls } of labelled) {
    if (!ls) continue;
    const text = pieLabelText(ctx, sl, ls);
    if (!text) continue;
    const { font, color } = resolveFont(ls.style?.font, { family, size: ctx.theme.fonts.label, weight: ctx.theme.fonts.weight, color: ctx.theme.colors.text });
    const m = (sl.a0 + sl.a1) / 2;
    const span = sl.a1 - sl.a0;
    const pos = ls.position ?? 'bestFit';
    const forced = pos === 'center' || pos === 'insideEnd' || pos === 'insideBase';
    const id = ctx.ids.id('series', sl.series.key, 'point', sl.point.index, 'label');
    const datum = ctx.datum(sl.series, sl.point);
    const f = pos === 'insideEnd' ? 0.8 : pos === 'insideBase' ? 0.35 : 0.62;
    const r = sl.r0 + (sl.r1 - sl.r0) * (sl.r0 > 0 ? 0.5 : f);
    const [ix, iy] = cam.project(pieAt(r, m, thickness, sl.ox, sl.oz));
    // Best fit: inside when the label box lies within the slice's projected top face, else outside.
    const w = measureText(text, font) / 2 + 1;
    const h = verticalMetrics(font).capHeight / 2 + 2;
    const topFace = pieSliceFaces(sl, thickness).top.pts.map((p) => cam.project(p));
    const fits = [
      [ix - w, iy - h],
      [ix + w, iy - h],
      [ix + w, iy + h],
      [ix - w, iy + h],
    ].every(([px, py]) => insidePolygon(px as number, py as number, topFace));
    if (forced || (pos === 'bestFit' && span > 0 && fits)) {
      const ink = ls.style?.font?.color ?? inkOn(sl.fill, ctx.theme);
      out.push(textMark(`${id}-text`, 'data-label', text, ix, iy + verticalMetrics(font).capHeight / 2, font, ink, 'middle', { aria: { hidden: true }, datum }));
      continue;
    }
    // Outside: leader from the rim (top rim on the far half, mid-wall on the near half) to a label column.
    const far = Math.cos(m) > 0;
    const anchor = cam.project(pieAt(sl.r1, m, far ? thickness : thickness * 0.5, sl.ox, sl.oz));
    outside.push({ sl, text, font, color, anchor, x: anchor[0], y: anchor[1], right: anchor[0] >= cx });
  }
  let minX = Infinity;
  let maxX = -Infinity;
  for (const { sl } of labelled)
    for (const a of arcAngles(sl.a0, sl.a1))
      for (const y of [0, thickness]) {
        const [px] = cam.project(pieAt(sl.r1, a, y, sl.ox, sl.oz));
        minX = Math.min(minX, px);
        maxX = Math.max(maxX, px);
      }
  const plot = ctx.plot;
  for (const right of [true, false]) {
    const side = outside.filter((l) => l.right === right).sort((a, b) => a.y - b.y || a.sl.point.index - b.sl.point.index);
    const h = Math.max(0, ...side.map((l) => l.font.size * 1.25));
    const ys: number[] = [];
    for (const l of side) ys.push(Math.max(l.y, (ys[ys.length - 1] ?? -Infinity) + h));
    const overflow = (ys[ys.length - 1] ?? 0) - (plot.y + plot.height - h / 2);
    if (overflow > 0) for (let i = 0; i < ys.length; i++) ys[i] = Math.max(plot.y + h / 2 + i * h, (ys[i] as number) - overflow);
    const colX = right ? maxX + 12 : minX - 12;
    side.forEach((l, i) => {
      const y = ys[i] as number;
      const id = ctx.ids.id('series', l.sl.series.key, 'point', l.sl.point.index, 'label');
      out.push({ kind: 'polyline', id: `${id}-leader`, role: 'leader-line', points: [[round(l.anchor[0]), round(l.anchor[1])], [round(colX), round(y)]], stroke: { paint: ctx.theme.colors.textMuted, width: 0.75 }, aria: { hidden: true } });
      out.push(textMark(`${id}-text`, 'data-label', l.text, right ? colX + 3 : colX - 3, y + verticalMetrics(l.font).capHeight / 2, l.font, l.color, right ? 'start' : 'end', { aria: { hidden: true }, datum: ctx.datum(l.sl.series, l.sl.point) }));
    });
  }
  return out.length ? [{ kind: 'group', id: ctx.ids.id('pie-labels'), role: 'data-label', children: out }] : [];
}

function pieLegend3D(ctx: ChartContext, series: BoundSeries[]): LegendItem[] {
  const s = series.find((x) => !x.hidden) ?? series[0];
  if (!s) return [];
  const vary = ctx.spec.options?.pie?.varyColors ?? true;
  if (!vary) return series.map((x) => ({ key: x.key, label: x.label, swatch: { kind: 'rect', fill: ctx.seriesColor(x) }, seriesKey: x.key }));
  return categoryLegend(
    ctx,
    (i) => {
      const p = s.points[i];
      return p ? sliceFill(ctx, s, p, true) : paletteColor(ctx, i);
    },
    s.points.map((p) => categoryLabel(ctx, p)),
  );
}

// ---------------------------------------------------------------------------------------------------------------
// Plugins

const cartesianFields: ChartTypePlugin['fieldRequirements'] = [
  { channel: 'x', required: true, types: ['string', 'date', 'number', 'boolean'], description: 'Categories (e.g. team, week)' },
  { channel: 'y', required: true, types: ['number'], multiple: true, description: 'One or more measures' },
  { channel: 'series', required: false, types: ['string', 'number', 'boolean'], description: 'Split into series' },
];

const rotation = ['options.threeD.rotationX', 'options.threeD.rotationY', 'options.threeD.perspective', 'options.threeD.rightAngleAxes', 'options.threeD.depthPercent', 'options.threeD.heightPercent'];
const walls = ['options.threeD.reverseSeries', 'options.threeD.wallColor', 'options.threeD.floorColor'];
const columnOptions = ['variant', ...rotation, 'options.threeD.gapDepth', 'options.threeD.gapWidth', 'options.threeD.shape', 'options.threeD.seriesShapes', ...walls, 'dataLabels', 'switchRowColumn', 'sort'] as const;

/** 3-D column (CT-04..08): clustered, stacked, 100 % or series on a depth axis (`standard`); six shapes. */
export const column3dPlugin: ChartTypePlugin = {
  id: 'column3d',
  label: '3-D column',
  description: 'True 3-D columns: series side by side, stacked or on a depth axis; box, pyramid, cone or cylinder.',
  coordinates: 'none',
  stackable: true,
  fieldRequirements: cartesianFields,
  supportedOptions: columnOptions,
  gallery: { group: '3-D', ids: ['CT-04', 'CT-05', 'CT-06', 'CT-07', 'CT-08', 'CO-07', 'CO-08', 'CO-09', 'EL-44', 'EL-107'], keywords: ['3d', 'three-dimensional', 'pyramid', 'cone', 'cylinder'] },
  buildMarks: (ctx, series) => buildCartesian(ctx, series, 'column'),
};

/** 3-D bar (CT-12): horizontal 3-D columns. */
export const bar3dPlugin: ChartTypePlugin = {
  id: 'bar3d',
  label: '3-D bar',
  description: 'True 3-D horizontal bars: clustered, stacked or 100 %; box, pyramid, cone or cylinder.',
  coordinates: 'none',
  stackable: true,
  fieldRequirements: cartesianFields,
  supportedOptions: columnOptions,
  gallery: { group: '3-D', ids: ['CT-08', 'CT-12', 'CO-07', 'CO-08', 'CO-09'], keywords: ['3d', 'horizontal'] },
  buildMarks: (ctx, series) => buildCartesian(ctx, series, 'bar'),
};

/** 3-D line (CT-19): one ribbon per series on a depth axis. */
export const line3dPlugin: ChartTypePlugin = {
  id: 'line3d',
  label: '3-D line',
  description: 'Ribbons in 3-D space, one row per series on a depth axis.',
  coordinates: 'none',
  fieldRequirements: cartesianFields,
  supportedOptions: [...rotation, 'options.threeD.gapDepth', ...walls, 'dataLabels', 'switchRowColumn', 'sort'],
  gallery: { group: '3-D', ids: ['CT-19', 'CO-07', 'CO-08', 'CO-09', 'EL-44', 'EL-107'], keywords: ['3d', 'ribbon'] },
  buildMarks: (ctx, series) => buildCartesian(ctx, series, 'line'),
};

/** 3-D area (CT-25): series on a depth axis (`standard`), stacked or 100 % stacked. */
export const area3dPlugin: ChartTypePlugin = {
  id: 'area3d',
  label: '3-D area',
  description: 'Areas as 3-D slabs: one row per series, stacked or 100 % stacked.',
  coordinates: 'none',
  stackable: true,
  fieldRequirements: cartesianFields,
  supportedOptions: ['variant', ...rotation, 'options.threeD.gapDepth', ...walls, 'dataLabels', 'switchRowColumn', 'sort'],
  gallery: { group: '3-D', ids: ['CT-25', 'CO-07', 'CO-08', 'CO-09', 'EL-44', 'EL-107'], keywords: ['3d'] },
  buildMarks: (ctx, series) => buildCartesian(ctx, series, 'area'),
};

const pieFields: ChartTypePlugin['fieldRequirements'] = [
  { channel: 'x', required: true, types: ['string', 'date', 'number', 'boolean'], description: 'Slices (categories)' },
  { channel: 'y', required: true, types: ['number'], description: 'Slice size' },
];
const pieOptions = ['options.threeD.rotationX', 'options.threeD.rotationY', 'options.threeD.perspective', 'options.threeD.heightPercent', 'options.pie.explosion', 'options.pie.varyColors', 'series.points.explosion', 'dataLabels'];

/** 3-D pie (CT-27, CT-28 exploded). */
export const pie3dPlugin: ChartTypePlugin = {
  id: 'pie3d',
  label: '3-D pie',
  description: 'Pie with thickness, tilt and rotation; exploded slices.',
  coordinates: 'none',
  fieldRequirements: pieFields,
  supportedOptions: pieOptions,
  gallery: { group: '3-D', ids: ['CT-27', 'CT-28', 'CO-09'], keywords: ['3d', 'pie'] },
  legendItems: pie3dLegend,
  buildMarks: (ctx, series) => buildPie3D(ctx, series, false),
};

function pie3dLegend(ctx: ChartContext, series: BoundSeries[]): LegendItem[] {
  return pieLegend3D(ctx, series);
}

/** 3-D doughnut (beyond Excel, which has no 3-D doughnut): rings with thickness, first series innermost. */
export const doughnut3dPlugin: ChartTypePlugin = {
  id: 'doughnut3d',
  label: '3-D doughnut',
  description: 'Doughnut rings with thickness and tilt; several series as concentric rings.',
  coordinates: 'none',
  fieldRequirements: [...pieFields.slice(0, 1), { channel: 'y', required: true, types: ['number'], multiple: true, description: 'Ring values (one ring per measure)' }],
  supportedOptions: [...pieOptions, 'options.pie.holeSize'],
  gallery: { group: '3-D', ids: ['CT-27', 'CO-09', 'CO-22'], keywords: ['3d', 'doughnut', 'donut', 'ring'] },
  legendItems: pie3dLegend,
  buildMarks: (ctx, series) => buildPie3D(ctx, series, true),
};

/** The 3-D chart type plugins, in gallery order. */
export const threeDPlugins: readonly ChartTypePlugin[] = [column3dPlugin, bar3dPlugin, line3dPlugin, area3dPlugin, pie3dPlugin, doughnut3dPlugin];

