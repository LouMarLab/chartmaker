/**
 * The 24 Excel built-in textures (research D FO-08), generated procedurally as seamless pattern tiles: no image
 * files are bundled. Each texture is a base colour plus a few dozen deterministic marks (specks, fibres, weave
 * threads, marble veins, wood grain, droplets, flowers) drawn by a seeded generator, so SVG, Canvas, PNG, PDF and
 * the PPTX picture fallback all draw the same pixels. Marks that cross a tile edge are repeated on the opposite
 * edge, so tiles join without seams. The looks approximate Excel's photographs (assumption A-141).
 *
 * @packageDocumentation
 */
import type { SceneNode, SceneStroke, TextureName } from '@chartmaker/contracts';
import { fmt } from '../geometry/curves.js';

/** Every built-in texture in Excel's gallery order (4 rows of 6). */
export const TEXTURE_NAMES: readonly TextureName[] = [
  'papyrus',
  'canvas',
  'denim',
  'wovenMat',
  'waterDroplets',
  'paperBag',
  'fishFossil',
  'sand',
  'greenMarble',
  'whiteMarble',
  'brownMarble',
  'granite',
  'newsprint',
  'recycledPaper',
  'parchment',
  'stationery',
  'blueTissuePaper',
  'pinkTissuePaper',
  'purpleMesh',
  'bouquet',
  'cork',
  'walnut',
  'oak',
  'mediumWood',
];

/** Human labels of the textures (Excel names). */
export const TEXTURE_LABELS: Record<TextureName, string> = {
  papyrus: 'Papyrus',
  canvas: 'Canvas',
  denim: 'Denim',
  wovenMat: 'Woven mat',
  waterDroplets: 'Water droplets',
  paperBag: 'Paper bag',
  fishFossil: 'Fish fossil',
  sand: 'Sand',
  greenMarble: 'Green marble',
  whiteMarble: 'White marble',
  brownMarble: 'Brown marble',
  granite: 'Granite',
  newsprint: 'Newsprint',
  recycledPaper: 'Recycled paper',
  parchment: 'Parchment',
  stationery: 'Stationery',
  blueTissuePaper: 'Blue tissue paper',
  pinkTissuePaper: 'Pink tissue paper',
  purpleMesh: 'Purple mesh',
  bouquet: 'Bouquet',
  cork: 'Cork',
  walnut: 'Walnut',
  oak: 'Oak',
  mediumWood: 'Medium wood',
};

/** A generated texture tile: base colour, tile size and marks in tile coordinates. */
export interface TextureTile {
  /** Base (background) colour. */
  base: string;
  /** Tile side in px. */
  size: number;
  children: SceneNode[];
}

/** Deterministic PRNG (mulberry32) seeded from a string (FNV-1a). */
function rng(seed: string): () => number {
  let h = 0x811c9dc5;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  let a = h >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Prim =
  | { k: 'dot'; x: number; y: number; r: number; color: string; opacity?: number }
  | { k: 'line'; pts: [number, number][]; color: string; width: number; opacity?: number; curve?: boolean }
  | { k: 'rect'; x: number; y: number; w: number; h: number; color: string; opacity?: number };

function bboxOf(p: Prim): [number, number, number, number] {
  if (p.k === 'dot') return [p.x - p.r, p.y - p.r, p.x + p.r, p.y + p.r];
  if (p.k === 'rect') return [p.x, p.y, p.x + p.w, p.y + p.h];
  const xs = p.pts.map((q) => q[0]);
  const ys = p.pts.map((q) => q[1]);
  const pad = p.width / 2;
  return [Math.min(...xs) - pad, Math.min(...ys) - pad, Math.max(...xs) + pad, Math.max(...ys) + pad];
}

function shift(p: Prim, dx: number, dy: number): Prim {
  if (p.k === 'dot') return { ...p, x: p.x + dx, y: p.y + dy };
  if (p.k === 'rect') return { ...p, x: p.x + dx, y: p.y + dy };
  return { ...p, pts: p.pts.map(([x, y]) => [x + dx, y + dy] as [number, number]) };
}

/** Smooth path through points (Catmull-Rom → cubic Béziers). */
function smoothPath(pts: [number, number][]): string {
  if (pts.length < 3) return pts.map(([x, y], i) => `${i ? 'L' : 'M'}${fmt(x)},${fmt(y)}`).join('');
  let d = `M${fmt(pts[0]?.[0] ?? 0)},${fmt(pts[0]?.[1] ?? 0)}`;
  for (let i = 0; i + 1 < pts.length; i++) {
    const p0 = pts[Math.max(0, i - 1)] as [number, number];
    const p1 = pts[i] as [number, number];
    const p2 = pts[i + 1] as [number, number];
    const p3 = pts[Math.min(pts.length - 1, i + 2)] as [number, number];
    const c1x = p1[0] + (p2[0] - p0[0]) / 6;
    const c1y = p1[1] + (p2[1] - p0[1]) / 6;
    const c2x = p2[0] - (p3[0] - p1[0]) / 6;
    const c2y = p2[1] - (p3[1] - p1[1]) / 6;
    d += `C${fmt(c1x)},${fmt(c1y)} ${fmt(c2x)},${fmt(c2y)} ${fmt(p2[0])},${fmt(p2[1])}`;
  }
  return d;
}

function toNode(p: Prim, id: string): SceneNode {
  const op = p.opacity !== undefined && p.opacity < 1 ? { opacity: p.opacity } : {};
  if (p.k === 'dot') return { kind: 'circle', id, role: 'pattern', cx: p.x, cy: p.y, r: p.r, fill: p.color, ...op };
  if (p.k === 'rect') return { kind: 'rect', id, role: 'pattern', x: p.x, y: p.y, width: p.w, height: p.h, fill: p.color, ...op };
  const stroke: SceneStroke = { paint: p.color, width: p.width, cap: 'round', join: 'round' };
  const d = p.curve ? smoothPath(p.pts) : p.pts.map(([x, y], i) => `${i ? 'L' : 'M'}${fmt(x)},${fmt(y)}`).join('');
  return { kind: 'path', id, role: 'pattern', d, stroke, ...op };
}

/** Emits primitives with wrap-around copies for those that cross the tile edges (seamless tiling). */
function emit(prims: Prim[], size: number, id: string): SceneNode[] {
  const out: SceneNode[] = [];
  let n = 0;
  for (const p of prims) {
    const [x0, y0, x1, y1] = bboxOf(p);
    const xs = [0, ...(x0 < 0 ? [size] : []), ...(x1 > size ? [-size] : [])];
    const ys = [0, ...(y0 < 0 ? [size] : []), ...(y1 > size ? [-size] : [])];
    for (const dx of xs) for (const dy of ys) out.push(toNode(shift(p, dx, dy), `${id}-x${n++}`));
  }
  return out;
}

const pick = <T>(r: () => number, list: readonly T[]): T => list[Math.floor(r() * list.length) % list.length] as T;

function specks(r: () => number, size: number, n: number, colors: readonly string[], rMin: number, rMax: number, opacity?: number): Prim[] {
  return Array.from({ length: n }, () => ({
    k: 'dot' as const,
    x: r() * size,
    y: r() * size,
    r: rMin + r() * (rMax - rMin),
    color: pick(r, colors),
    ...(opacity !== undefined ? { opacity } : {}),
  }));
}

function fibres(r: () => number, size: number, n: number, colors: readonly string[], len: number, width: number, angle?: number, opacity = 0.8): Prim[] {
  return Array.from({ length: n }, () => {
    const a = angle !== undefined ? angle + (r() - 0.5) * 0.3 : r() * Math.PI;
    const l = len * (0.5 + r());
    const x = r() * size;
    const y = r() * size;
    const bend = (r() - 0.5) * l * 0.3;
    return {
      k: 'line' as const,
      pts: [
        [x, y],
        [x + (Math.cos(a) * l) / 2 - Math.sin(a) * bend, y + (Math.sin(a) * l) / 2 + Math.cos(a) * bend],
        [x + Math.cos(a) * l, y + Math.sin(a) * l],
      ] as [number, number][],
      color: pick(r, colors),
      width: width * (0.6 + r() * 0.8),
      opacity,
      curve: true,
    };
  });
}

function veins(r: () => number, size: number, n: number, colors: readonly string[], width: number, opacity: number): Prim[] {
  return Array.from({ length: n }, () => {
    const y = r() * size;
    const pts: [number, number][] = [];
    const steps = 6;
    let yy = y;
    for (let i = 0; i <= steps; i++) {
      pts.push([(i / steps) * size, yy]);
      yy += (r() - 0.5) * size * 0.3;
    }
    // Remove the vertical drift so the vein's ends meet across the tile edge.
    const drift = (pts[steps]?.[1] ?? y) - y;
    return { k: 'line' as const, pts: pts.map(([x, py]) => [x, py - (drift * x) / size] as [number, number]), color: pick(r, colors), width: width * (0.5 + r()), opacity, curve: true };
  });
}

function grain(r: () => number, size: number, n: number, colors: readonly string[], width: number, amp: number): Prim[] {
  return Array.from({ length: n }, (_, i) => {
    const y = ((i + r() * 0.6) / n) * size;
    const phase = r() * Math.PI * 2;
    const pts: [number, number][] = [];
    for (let k = 0; k <= 8; k++) pts.push([(k / 8) * size, y + Math.sin(phase + (k / 8) * Math.PI * 2) * amp]);
    return { k: 'line' as const, pts, color: pick(r, colors), width: width * (0.5 + r()), opacity: 0.85, curve: true };
  });
}

function weave(size: number, step: number, colors: [string, string], width: number, diagonal = false): Prim[] {
  const out: Prim[] = [];
  for (let v = 0; v < size; v += step) {
    if (diagonal) {
      out.push({ k: 'line', pts: [[v, 0], [v + size, size]], color: colors[0], width });
      out.push({ k: 'line', pts: [[v - size, 0], [v, size]], color: colors[0], width });
      out.push({ k: 'line', pts: [[v + step / 2, size], [v + step / 2 + size / 4, 0]], color: colors[1], width: width * 0.5, opacity: 0.6 });
    } else {
      out.push({ k: 'line', pts: [[0, v], [size, v]], color: colors[0], width });
      out.push({ k: 'line', pts: [[v, 0], [v, size]], color: colors[1], width });
    }
  }
  return out;
}

/** Generates the tile of a built-in texture (deterministic: the same name always gives the same tile). */
export function textureTile(name: TextureName, id: string): TextureTile {
  const r = rng(name);
  let base = '#cccccc';
  let size = 48;
  let prims: Prim[] = [];
  switch (name) {
    case 'papyrus':
      base = '#d8c9a3';
      prims = [...fibres(r, size, 26, ['#c4b183', '#e8dcbc', '#b8a274'], 22, 1.2, 0), ...fibres(r, size, 14, ['#c4b183', '#e8dcbc'], 18, 1, Math.PI / 2)];
      break;
    case 'canvas':
      base = '#ddd7c6';
      size = 32;
      prims = [...weave(size, 4, ['#cbc4af', '#ece8dd'], 1.6), ...specks(r, size, 10, ['#bdb59e'], 0.4, 0.8, 0.6)];
      break;
    case 'denim':
      base = '#3d5a80';
      size = 32;
      prims = [...weave(size, 4, ['#2f4868', '#7d97bb'], 1.4, true), ...specks(r, size, 14, ['#6f88ad', '#24384f'], 0.3, 0.7, 0.7)];
      break;
    case 'wovenMat':
      base = '#c9b48a';
      prims = [];
      for (let y = 0; y < size; y += 12) {
        for (let x = 0; x < size; x += 12) {
          const horiz = (x / 12 + y / 12) % 2 === 0;
          for (let k = 0; k < 3; k++) {
            prims.push(
              horiz
                ? { k: 'rect', x: x + 0.5, y: y + 0.5 + k * 4, w: 11, h: 3, color: k % 2 ? '#b39c6c' : '#dccaa3' }
                : { k: 'rect', x: x + 0.5 + k * 4, y: y + 0.5, w: 3, h: 11, color: k % 2 ? '#a88f5f' : '#d4c096' },
            );
          }
        }
      }
      break;
    case 'waterDroplets':
      base = '#6fa8c9';
      prims = specks(r, size, 14, ['#8fbfdb', '#5c97ba'], 1.5, 4.5, 0.9).flatMap((d): Prim[] =>
        d.k === 'dot' ? [d, { k: 'dot' as const, x: d.x - d.r * 0.35, y: d.y - d.r * 0.35, r: d.r * 0.35, color: '#e6f2f8', opacity: 0.85 }] : [d],
      );
      break;
    case 'paperBag':
      base = '#c8a878';
      prims = [...fibres(r, size, 40, ['#b8986a', '#d6b98c', '#a8885a'], 10, 0.8), ...specks(r, size, 12, ['#a07f50'], 0.3, 0.7, 0.6)];
      break;
    case 'fishFossil':
      base = '#d6c7a6';
      size = 64;
      prims = [...specks(r, size, 30, ['#c7b691', '#e2d6bb'], 0.4, 1.2, 0.8)];
      for (let i = 0; i < 3; i++) {
        const cx = r() * size;
        const cy = r() * size;
        const len = 18 + r() * 10;
        prims.push({ k: 'line', pts: [[cx - len / 2, cy], [cx, cy - 4], [cx + len / 2, cy]], color: '#a99470', width: 1.4, curve: true, opacity: 0.8 });
        for (let k = -2; k <= 2; k++) prims.push({ k: 'line', pts: [[cx + k * 3, cy - 6], [cx + k * 3 + 1, cy + 5]], color: '#b9a57e', width: 0.8, opacity: 0.7 });
      }
      break;
    case 'sand':
      base = '#e3d2a6';
      size = 32;
      prims = specks(r, size, 70, ['#c9b484', '#f0e4c3', '#b39d6b', '#d8c391'], 0.3, 0.9);
      break;
    case 'greenMarble':
      base = '#2f6b4f';
      size = 64;
      prims = [...specks(r, size, 24, ['#3d7d5f', '#26583f'], 2, 6, 0.6), ...veins(r, size, 5, ['#8fc1a6', '#cfe5d8', '#1d4a35'], 1.4, 0.8)];
      break;
    case 'whiteMarble':
      base = '#ecebe6';
      size = 64;
      prims = [...specks(r, size, 20, ['#e1e0da', '#f6f5f1'], 2, 6, 0.7), ...veins(r, size, 5, ['#b9b7b0', '#cfcdc6', '#a19e96'], 1.2, 0.8)];
      break;
    case 'brownMarble':
      base = '#8a5a3c';
      size = 64;
      prims = [...specks(r, size, 24, ['#9c6a4a', '#734a30'], 2, 6, 0.6), ...veins(r, size, 5, ['#c99b76', '#e0bf9f', '#5e3b26'], 1.4, 0.8)];
      break;
    case 'granite':
      base = '#9a9690';
      size = 32;
      prims = specks(r, size, 80, ['#5f5b56', '#c9c5bf', '#7a756f', '#b3aea7', '#3f3c39'], 0.3, 1.1);
      break;
    case 'newsprint':
      base = '#e7e3d6';
      prims = [...fibres(r, size, 30, ['#cfcab9', '#d9d4c5'], 6, 0.6), ...specks(r, size, 24, ['#bdb7a6', '#9e988a'], 0.2, 0.6, 0.8)];
      break;
    case 'recycledPaper':
      base = '#d8d0bd';
      prims = [...specks(r, size, 50, ['#b6ab92', '#efe9dc', '#8f8676', '#c5bba5'], 0.3, 1.3), ...fibres(r, size, 12, ['#a69b84'], 6, 0.6)];
      break;
    case 'parchment':
      base = '#efe2bd';
      size = 64;
      prims = [...specks(r, size, 12, ['#e0cc98', '#f6ecd0'], 5, 12, 0.5), ...fibres(r, size, 20, ['#dccb9c', '#e6d7ad'], 14, 0.7)];
      break;
    case 'stationery':
      base = '#f3efe6';
      prims = [...fibres(r, size, 36, ['#e2dccd', '#ebe6da', '#d8d1c0'], 9, 0.6), ...specks(r, size, 10, ['#d3ccba'], 0.2, 0.5, 0.7)];
      break;
    case 'blueTissuePaper':
      base = '#b9cfe6';
      prims = [...fibres(r, size, 34, ['#a3bfdc', '#d3e1f0', '#93b2d4'], 14, 1), ...specks(r, size, 8, ['#cfdeef'], 2, 5, 0.5)];
      break;
    case 'pinkTissuePaper':
      base = '#f0c9d4';
      prims = [...fibres(r, size, 34, ['#e5b0c0', '#f7dde5', '#dca0b3'], 14, 1), ...specks(r, size, 8, ['#f6d6df'], 2, 5, 0.5)];
      break;
    case 'purpleMesh':
      base = '#6d4f8f';
      size = 24;
      prims = [...weave(size, 6, ['#8f72b0', '#523a6d'], 1.5), ...weave(size, 6, ['#a58bc2', '#a58bc2'], 0.5, true)];
      break;
    case 'bouquet': {
      base = '#ebe3e8';
      size = 64;
      const petals = ['#d46a8c', '#e9a03b', '#8a6cc4', '#e35d5d', '#f0c94a'];
      prims = [];
      for (let i = 0; i < 9; i++) {
        const cx = r() * size;
        const cy = r() * size;
        const pr = 2.2 + r() * 1.6;
        const c = pick(r, petals);
        for (let k = 0; k < 5; k++) {
          const a = (k / 5) * Math.PI * 2 + r();
          prims.push({ k: 'dot', x: cx + Math.cos(a) * pr, y: cy + Math.sin(a) * pr, r: pr * 0.75, color: c, opacity: 0.9 });
        }
        prims.push({ k: 'dot', x: cx, y: cy, r: pr * 0.5, color: '#f7e7a1' });
        prims.push({ k: 'line', pts: [[cx, cy + pr], [cx + (r() - 0.5) * 6, cy + pr + 6]], color: '#5c8a4f', width: 0.9 });
      }
      break;
    }
    case 'cork':
      base = '#b88a57';
      size = 32;
      prims = specks(r, size, 70, ['#8f6438', '#d4a874', '#6e4b29', '#c79763'], 0.4, 1.4);
      break;
    case 'walnut':
      base = '#5b3a24';
      prims = grain(r, size, 12, ['#432a19', '#74503a', '#4d3120'], 1.2, 2.5);
      break;
    case 'oak':
      base = '#c19a6b';
      prims = grain(r, size, 12, ['#a57f52', '#d6b689', '#9a7448'], 1.2, 3);
      break;
    default:
      base = '#a0703f';
      prims = grain(r, size, 12, ['#87592f', '#b98a57', '#7a5029'], 1.3, 2.5);
      break;
  }
  return { base, size, children: emit(prims, size, id) };
}
