/**
 * SVG path data parsing (M L H V C S Q T A Z, absolute and relative) into absolute commands, arc → cubic Bézier
 * conversion, bounding boxes and flattening to polylines (for Canvas drawing and hit-testing).
 *
 * @packageDocumentation
 */

/** Absolute drawing command. */
export type PathCommand =
  | { type: 'M'; x: number; y: number }
  | { type: 'L'; x: number; y: number }
  | { type: 'C'; x1: number; y1: number; x2: number; y2: number; x: number; y: number }
  | { type: 'Q'; x1: number; y1: number; x: number; y: number }
  | { type: 'Z' };

const ARG_COUNT: Record<string, number> = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7, Z: 0 };

/** Parses path data into absolute M/L/C/Q/Z commands (arcs become cubic Béziers). */
export function parsePath(d: string): PathCommand[] {
  const tokens = d.match(/[MLHVCSQTAZmlhvcsqtaz]|-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/g) ?? [];
  const out: PathCommand[] = [];
  let i = 0;
  let cx = 0;
  let cy = 0;
  let sx = 0;
  let sy = 0;
  let cmd = '';
  let lastCtrl: [number, number] | null = null;
  let lastQuad: [number, number] | null = null;
  const num = (): number => Number(tokens[i++]);
  while (i < tokens.length) {
    const t = tokens[i] as string;
    if (/[A-Za-z]/.test(t)) {
      cmd = t;
      i++;
      if (cmd === 'Z' || cmd === 'z') {
        out.push({ type: 'Z' });
        cx = sx;
        cy = sy;
        lastCtrl = lastQuad = null;
        continue;
      }
    } else if (!cmd) {
      i++;
      continue;
    }
    const upper = cmd.toUpperCase();
    const rel = cmd !== upper;
    if (i + (ARG_COUNT[upper] ?? 0) > tokens.length) break;
    switch (upper) {
      case 'M': {
        const x = num() + (rel ? cx : 0);
        const y = num() + (rel ? cy : 0);
        out.push({ type: 'M', x, y });
        cx = sx = x;
        cy = sy = y;
        cmd = rel ? 'l' : 'L';
        lastCtrl = lastQuad = null;
        break;
      }
      case 'L':
      case 'H':
      case 'V': {
        const x = upper === 'V' ? cx : num() + (rel ? cx : 0);
        const y = upper === 'H' ? cy : num() + (rel ? cy : 0);
        out.push({ type: 'L', x, y });
        cx = x;
        cy = y;
        lastCtrl = lastQuad = null;
        break;
      }
      case 'C':
      case 'S': {
        let x1: number;
        let y1: number;
        if (upper === 'C') {
          x1 = num() + (rel ? cx : 0);
          y1 = num() + (rel ? cy : 0);
        } else {
          x1 = lastCtrl ? 2 * cx - lastCtrl[0] : cx;
          y1 = lastCtrl ? 2 * cy - lastCtrl[1] : cy;
        }
        const x2 = num() + (rel ? cx : 0);
        const y2 = num() + (rel ? cy : 0);
        const x = num() + (rel ? cx : 0);
        const y = num() + (rel ? cy : 0);
        out.push({ type: 'C', x1, y1, x2, y2, x, y });
        lastCtrl = [x2, y2];
        lastQuad = null;
        cx = x;
        cy = y;
        break;
      }
      case 'Q':
      case 'T': {
        let x1: number;
        let y1: number;
        if (upper === 'Q') {
          x1 = num() + (rel ? cx : 0);
          y1 = num() + (rel ? cy : 0);
        } else {
          x1 = lastQuad ? 2 * cx - lastQuad[0] : cx;
          y1 = lastQuad ? 2 * cy - lastQuad[1] : cy;
        }
        const x = num() + (rel ? cx : 0);
        const y = num() + (rel ? cy : 0);
        out.push({ type: 'Q', x1, y1, x, y });
        lastQuad = [x1, y1];
        lastCtrl = null;
        cx = x;
        cy = y;
        break;
      }
      default: {
        // Arc
        const rx = Math.abs(num());
        const ry = Math.abs(num());
        const rot = num();
        const large = num() !== 0;
        const sweep = num() !== 0;
        const x = num() + (rel ? cx : 0);
        const y = num() + (rel ? cy : 0);
        out.push(...arcToCubics(cx, cy, rx, ry, rot, large, sweep, x, y));
        cx = x;
        cy = y;
        lastCtrl = lastQuad = null;
      }
    }
  }
  return out;
}

/** Converts an SVG elliptical arc to cubic Bézier segments (W3C SVG implementation notes F.6.5). */
export function arcToCubics(
  x1: number,
  y1: number,
  rxIn: number,
  ryIn: number,
  angleDeg: number,
  large: boolean,
  sweep: boolean,
  x2: number,
  y2: number,
): PathCommand[] {
  if (rxIn === 0 || ryIn === 0 || (x1 === x2 && y1 === y2)) return [{ type: 'L', x: x2, y: y2 }];
  const phi = (angleDeg * Math.PI) / 180;
  const cos = Math.cos(phi);
  const sin = Math.sin(phi);
  const dx = (x1 - x2) / 2;
  const dy = (y1 - y2) / 2;
  const xp = cos * dx + sin * dy;
  const yp = -sin * dx + cos * dy;
  let rx = rxIn;
  let ry = ryIn;
  const lambda = (xp * xp) / (rx * rx) + (yp * yp) / (ry * ry);
  if (lambda > 1) {
    rx *= Math.sqrt(lambda);
    ry *= Math.sqrt(lambda);
  }
  const num = rx * rx * ry * ry - rx * rx * yp * yp - ry * ry * xp * xp;
  const den = rx * rx * yp * yp + ry * ry * xp * xp;
  const coef = (large === sweep ? -1 : 1) * Math.sqrt(Math.max(0, num / den));
  const cxp = (coef * rx * yp) / ry;
  const cyp = (-coef * ry * xp) / rx;
  const cx = cos * cxp - sin * cyp + (x1 + x2) / 2;
  const cy = sin * cxp + cos * cyp + (y1 + y2) / 2;
  const ang = (ux: number, uy: number, vx: number, vy: number): number => {
    const a = Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy);
    return a;
  };
  const t1 = ang(1, 0, (xp - cxp) / rx, (yp - cyp) / ry);
  let dt = ang((xp - cxp) / rx, (yp - cyp) / ry, (-xp - cxp) / rx, (-yp - cyp) / ry);
  if (!sweep && dt > 0) dt -= 2 * Math.PI;
  if (sweep && dt < 0) dt += 2 * Math.PI;
  const segs = Math.max(1, Math.ceil(Math.abs(dt) / (Math.PI / 2) - 1e-9));
  const delta = dt / segs;
  const k = (4 / 3) * Math.tan(delta / 4);
  const out: PathCommand[] = [];
  let t = t1;
  const point = (a: number): [number, number] => [cx + rx * Math.cos(a) * cos - ry * Math.sin(a) * sin, cy + rx * Math.cos(a) * sin + ry * Math.sin(a) * cos];
  const deriv = (a: number): [number, number] => [-rx * Math.sin(a) * cos - ry * Math.cos(a) * sin, -rx * Math.sin(a) * sin + ry * Math.cos(a) * cos];
  for (let s = 0; s < segs; s++) {
    const a0 = t;
    const a1 = t + delta;
    const p0 = point(a0);
    const p1 = point(a1);
    const d0 = deriv(a0);
    const d1 = deriv(a1);
    out.push({ type: 'C', x1: p0[0] + k * d0[0], y1: p0[1] + k * d0[1], x2: p1[0] - k * d1[0], y2: p1[1] - k * d1[1], x: p1[0], y: p1[1] });
    t = a1;
  }
  const last = out[out.length - 1];
  if (last && last.type === 'C') {
    last.x = x2;
    last.y = y2;
  }
  return out;
}

/** Flattens commands into sub-path polylines (curves sampled with `steps` segments). */
export function flattenPath(cmds: readonly PathCommand[], steps = 12): { points: [number, number][]; closed: boolean }[] {
  const subs: { points: [number, number][]; closed: boolean }[] = [];
  let cur: { points: [number, number][]; closed: boolean } | null = null;
  let px = 0;
  let py = 0;
  for (const c of cmds) {
    if (c.type === 'M') {
      cur = { points: [[c.x, c.y]], closed: false };
      subs.push(cur);
      px = c.x;
      py = c.y;
      continue;
    }
    if (!cur) {
      cur = { points: [[px, py]], closed: false };
      subs.push(cur);
    }
    switch (c.type) {
      case 'L':
        cur.points.push([c.x, c.y]);
        px = c.x;
        py = c.y;
        break;
      case 'C':
        for (let i = 1; i <= steps; i++) {
          const t = i / steps;
          const u = 1 - t;
          cur.points.push([
            u * u * u * px + 3 * u * u * t * c.x1 + 3 * u * t * t * c.x2 + t * t * t * c.x,
            u * u * u * py + 3 * u * u * t * c.y1 + 3 * u * t * t * c.y2 + t * t * t * c.y,
          ]);
        }
        px = c.x;
        py = c.y;
        break;
      case 'Q':
        for (let i = 1; i <= steps; i++) {
          const t = i / steps;
          const u = 1 - t;
          cur.points.push([u * u * px + 2 * u * t * c.x1 + t * t * c.x, u * u * py + 2 * u * t * c.y1 + t * t * c.y]);
        }
        px = c.x;
        py = c.y;
        break;
      default:
        cur.closed = true;
        {
          const first = cur.points[0] as [number, number];
          px = first[0];
          py = first[1];
        }
        cur = null;
    }
  }
  return subs;
}

/** Bounding box of a path's flattened geometry. */
export function pathBounds(d: string): { x: number; y: number; width: number; height: number } {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const sub of flattenPath(parsePath(d), 8)) {
    for (const [x, y] of sub.points) {
      x0 = Math.min(x0, x);
      y0 = Math.min(y0, y);
      x1 = Math.max(x1, x);
      y1 = Math.max(y1, y);
    }
  }
  if (!Number.isFinite(x0)) return { x: 0, y: 0, width: 0, height: 0 };
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
}
