/**
 * 3-D projection for the true 3-D chart types (ADR-0006): Excel-style view rotation (X rotation about the vertical
 * axis, Y rotation = elevation), perspective from a field-of-view angle, the oblique "right-angle axes" projection,
 * fitting into a pixel box, convex solids with outward face normals, back-face culling, Lambert shading factors
 * and a painter's-algorithm ordering of convex solids by separating planes.
 *
 * Everything is plain `number` arithmetic (no typed arrays, no randomness), so the output is deterministic.
 * World coordinates: x to the right, y up, z away from the viewer (at zero rotation).
 *
 * @packageDocumentation
 */

/** A 3-D vector / point. */
export type Vec3 = [number, number, number];
/** A 3 × 3 matrix, row-major. */
export type Mat3 = [Vec3, Vec3, Vec3];

/** Vector sum. */
export const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
/** Vector difference `a − b`. */
export const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
/** Scalar multiple. */
export const scale3 = (a: Vec3, k: number): Vec3 => [a[0] * k, a[1] * k, a[2] * k];
/** Dot product. */
export const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
/** Cross product. */
export const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
/** Euclidean length. */
export const length3 = (a: Vec3): number => Math.hypot(a[0], a[1], a[2]);
/** Unit vector (zero stays zero). */
export function normalize(a: Vec3): Vec3 {
  const l = length3(a);
  return l > 0 ? [a[0] / l, a[1] / l, a[2] / l] : [0, 0, 0];
}
/** Matrix × vector. */
export const mulVec = (m: Mat3, v: Vec3): Vec3 => [dot(m[0], v), dot(m[1], v), dot(m[2], v)];
/** Transpose (= inverse of a rotation). */
export const transpose = (m: Mat3): Mat3 => [
  [m[0][0], m[1][0], m[2][0]],
  [m[0][1], m[1][1], m[2][1]],
  [m[0][2], m[1][2], m[2][2]],
];
/** Matrix product `a · b`. */
export function mulMat(a: Mat3, b: Mat3): Mat3 {
  const bt = transpose(b);
  return [
    [dot(a[0], bt[0]), dot(a[0], bt[1]), dot(a[0], bt[2])],
    [dot(a[1], bt[0]), dot(a[1], bt[1]), dot(a[1], bt[2])],
    [dot(a[2], bt[0]), dot(a[2], bt[1]), dot(a[2], bt[2])],
  ];
}

const RAD = Math.PI / 180;

/**
 * View rotation `R = Rx(rotationY) · Ry(rotationX)` (degrees). `rotationX` turns the model about the vertical axis
 * so that the far end moves right (the right-hand side faces become visible, Excel's default 20°); `rotationY`
 * tilts the viewpoint up (top faces visible for positive angles). Camera space: x right, y up, z away.
 */
export function rotationMatrix(rotationX: number, rotationY: number): Mat3 {
  const a = rotationX * RAD;
  const b = rotationY * RAD;
  const ry: Mat3 = [
    [Math.cos(a), 0, Math.sin(a)],
    [0, 1, 0],
    [-Math.sin(a), 0, Math.cos(a)],
  ];
  const rx: Mat3 = [
    [1, 0, 0],
    [0, Math.cos(b), Math.sin(b)],
    [0, -Math.sin(b), Math.cos(b)],
  ];
  return mulMat(rx, ry);
}

/** The view settings of a 3-D chart (Excel "3-D Rotation"). */
export interface View3D {
  /** Degrees about the vertical axis (Excel "X Rotation"). */
  rotationX: number;
  /** Elevation in degrees (Excel "Y Rotation"). */
  rotationY: number;
  /** Field of view in degrees (0 = parallel projection). */
  perspective: number;
  /** Oblique projection that keeps the front plane undistorted; perspective is ignored. */
  rightAngleAxes: boolean;
}

/** A pixel box. */
export interface Box2D {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Where the viewer is: a point (perspective) or a direction towards the viewer (parallel / oblique). */
export type Eye = { kind: 'point'; position: Vec3 } | { kind: 'direction'; toward: Vec3 };

/** A camera fitted to a pixel box. */
export interface Camera3D {
  view: View3D;
  /** Centre of the model (rotation pivot). */
  center: Vec3;
  rotation: Mat3;
  /** Camera distance from the centre (`Infinity` for parallel and oblique projections). */
  distance: number;
  eye: Eye;
  /** Pixels per world unit at the centre depth. */
  scale: number;
  /** World point → pixel [x, y] (y down). */
  project(p: Vec3): [number, number];
  /** Unfitted projection: world point → [u, v] (v up, centre at 0). */
  raw(p: Vec3): [number, number];
  /** Distance of a point from the viewer along the view (larger = farther). */
  depth(p: Vec3): number;
  /** Vector from a point towards the viewer. */
  toViewer(p: Vec3): Vec3;
  /** Rotation of a direction into camera space (for lighting). */
  toCamera(v: Vec3): Vec3;
}

/** Oblique offset of one unit of depth for right-angle axes: the projection of the rotated z axis. */
export function obliqueOffset(rotationX: number, rotationY: number): [number, number] {
  const ez = mulVec(rotationMatrix(rotationX, rotationY), [0, 0, 1]);
  return [ez[0], ez[1]];
}

/**
 * Camera distance from the centre for a field of view `fovDeg` around a model of radius `radius`: the bounding
 * sphere just fills the view cone (`r / sin(fov / 2)`), so every point stays in front of the camera even at 120°.
 * 0° (or less than 0.01°) is a parallel projection (`Infinity`).
 */
export function cameraDistance(fovDeg: number, radius: number): number {
  if (!(fovDeg > 0.01) || !(radius > 0)) return Infinity;
  return radius / Math.sin((Math.min(fovDeg, 179) * RAD) / 2);
}

/**
 * Builds a camera for `view`, centred on `center`, scaled so that the projection of `fitPoints` fills `box`
 * (aspect kept, centred). `fitPoints` are usually the model's bounding-box corners or rims.
 */
export function createCamera(view: View3D, center: Vec3, fitPoints: readonly Vec3[], box: Box2D): Camera3D {
  const R = rotationMatrix(view.rotationX, view.rotationY);
  const Rt = transpose(R);
  const radius = Math.max(1e-9, ...fitPoints.map((p) => length3(sub(p, center))));
  const oblique = view.rightAngleAxes;
  const d = oblique ? Infinity : cameraDistance(view.perspective, radius);
  let eye: Eye;
  let raw: (p: Vec3) => [number, number];
  let depth: (p: Vec3) => number;
  if (oblique) {
    const [kx, ky] = obliqueOffset(view.rotationX, view.rotationY);
    const w: Vec3 = [-kx, -ky, 1];
    const toward = normalize(mulVec(R, w)[2] > 0 ? scale3(w, -1) : w);
    eye = { kind: 'direction', toward };
    raw = (p) => {
      const q = sub(p, center);
      return [q[0] + kx * q[2], q[1] + ky * q[2]];
    };
    depth = (p) => -dot(toward, sub(p, center));
  } else if (Number.isFinite(d)) {
    eye = { kind: 'point', position: add(center, mulVec(Rt, [0, 0, -d])) };
    raw = (p) => {
      const q = mulVec(R, sub(p, center));
      const k = d / Math.max(1e-9, q[2] + d);
      return [q[0] * k, q[1] * k];
    };
    depth = (p) => {
      const q = mulVec(R, sub(p, center));
      return Math.hypot(q[0], q[1], q[2] + d);
    };
  } else {
    const toward = mulVec(Rt, [0, 0, -1]);
    eye = { kind: 'direction', toward };
    raw = (p) => {
      const q = mulVec(R, sub(p, center));
      return [q[0], q[1]];
    };
    depth = (p) => mulVec(R, sub(p, center))[2];
  }
  let u0 = Infinity;
  let u1 = -Infinity;
  let v0 = Infinity;
  let v1 = -Infinity;
  for (const p of fitPoints) {
    const [u, v] = raw(p);
    u0 = Math.min(u0, u);
    u1 = Math.max(u1, u);
    v0 = Math.min(v0, v);
    v1 = Math.max(v1, v);
  }
  if (!Number.isFinite(u0)) [u0, u1, v0, v1] = [-1, 1, -1, 1];
  const s = Math.max(1e-9, Math.min(box.width / Math.max(1e-9, u1 - u0), box.height / Math.max(1e-9, v1 - v0)));
  const ox = box.x + box.width / 2 - ((u0 + u1) / 2) * s;
  const oy = box.y + box.height / 2 + ((v0 + v1) / 2) * s;
  return {
    view,
    center,
    rotation: R,
    distance: d,
    eye,
    scale: s,
    raw,
    project: (p) => {
      const [u, v] = raw(p);
      return [ox + u * s, oy - v * s];
    },
    depth,
    toViewer: (p) => (eye.kind === 'point' ? sub(eye.position, p) : eye.toward),
    toCamera: (v) => mulVec(R, v),
  };
}

/** Width / height of the unfitted projection of `points` (for autoscaling the chart height). */
export function projectedAspect(view: View3D, center: Vec3, points: readonly Vec3[]): number {
  const cam = createCamera(view, center, points, { x: 0, y: 0, width: 1, height: 1 });
  let u0 = Infinity;
  let u1 = -Infinity;
  let v0 = Infinity;
  let v1 = -Infinity;
  for (const p of points) {
    const [u, v] = cam.raw(p);
    u0 = Math.min(u0, u);
    u1 = Math.max(u1, u);
    v0 = Math.min(v0, v);
    v1 = Math.max(v1, v);
  }
  return (u1 - u0) / Math.max(1e-9, v1 - v0);
}

/** The eight corners of an axis-aligned box. */
export function boxCorners(min: Vec3, max: Vec3): Vec3[] {
  const out: Vec3[] = [];
  for (const x of [min[0], max[0]]) for (const y of [min[1], max[1]]) for (const z of [min[2], max[2]]) out.push([x, y, z]);
  return out;
}

// ---------------------------------------------------------------------------------------------------------------
// Convex solids

/** A planar face of a solid: vertex indices (outline order) and its outward unit normal. */
export interface SolidFace {
  indices: number[];
  normal: Vec3;
  /** Face name for ids and tests (`front`, `top`, `side-3` …). */
  name: string;
}

/** A convex solid. */
export interface Solid {
  vertices: Vec3[];
  faces: SolidFace[];
  centroid: Vec3;
  min: Vec3;
  max: Vec3;
}

/** Newell normal of a polygon (not normalised; zero for degenerate polygons). */
export function polygonNormal(pts: readonly Vec3[]): Vec3 {
  let nx = 0;
  let ny = 0;
  let nz = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i] as Vec3;
    const b = pts[(i + 1) % pts.length] as Vec3;
    nx += (a[1] - b[1]) * (a[2] + b[2]);
    ny += (a[2] - b[2]) * (a[0] + b[0]);
    nz += (a[0] - b[0]) * (a[1] + b[1]);
  }
  return [nx, ny, nz];
}

function centroidOf(pts: readonly Vec3[]): Vec3 {
  const c: Vec3 = [0, 0, 0];
  for (const p of pts) {
    c[0] += p[0];
    c[1] += p[1];
    c[2] += p[2];
  }
  const n = Math.max(1, pts.length);
  return [c[0] / n, c[1] / n, c[2] / n];
}

const EPS = 1e-9;

/**
 * Builds a convex solid from vertices and face outlines: duplicate consecutive vertices are dropped, degenerate
 * faces (zero area) removed and every normal oriented away from the solid's centroid.
 */
export function makeSolid(vertices: Vec3[], faces: { indices: number[]; name: string }[]): Solid {
  const centroid = centroidOf(vertices);
  const min: Vec3 = [Infinity, Infinity, Infinity];
  const max: Vec3 = [-Infinity, -Infinity, -Infinity];
  for (const v of vertices)
    for (let k = 0; k < 3; k++) {
      min[k] = Math.min(min[k] as number, v[k] as number);
      max[k] = Math.max(max[k] as number, v[k] as number);
    }
  const scaleRef = Math.max(EPS, length3(sub(max, min)));
  const out: SolidFace[] = [];
  for (const f of faces) {
    const idx: number[] = [];
    for (const i of f.indices) {
      const prev = idx[idx.length - 1];
      if (prev !== undefined && length3(sub(vertices[prev] as Vec3, vertices[i] as Vec3)) <= scaleRef * 1e-9) continue;
      idx.push(i);
    }
    while (idx.length > 1 && length3(sub(vertices[idx[0] as number] as Vec3, vertices[idx[idx.length - 1] as number] as Vec3)) <= scaleRef * 1e-9) idx.pop();
    if (idx.length < 3) continue;
    const pts = idx.map((i) => vertices[i] as Vec3);
    const n = polygonNormal(pts);
    if (length3(n) <= scaleRef * scaleRef * 1e-9) continue;
    let unit = normalize(n);
    if (dot(unit, sub(centroidOf(pts), centroid)) < 0) unit = scale3(unit, -1);
    out.push({ indices: idx, normal: unit, name: f.name });
  }
  return { vertices, faces: out, centroid, min, max };
}

/** An axis-aligned box. Faces: `front` (min z), `back`, `left` (min x), `right`, `bottom` (min y), `top`. */
export function boxSolid(min: Vec3, max: Vec3): Solid {
  const [x0, y0, z0] = min;
  const [x1, y1, z1] = max;
  const v: Vec3[] = [
    [x0, y0, z0],
    [x1, y0, z0],
    [x1, y1, z0],
    [x0, y1, z0],
    [x0, y0, z1],
    [x1, y0, z1],
    [x1, y1, z1],
    [x0, y1, z1],
  ];
  return makeSolid(v, [
    { name: 'front', indices: [0, 1, 2, 3] },
    { name: 'back', indices: [5, 4, 7, 6] },
    { name: 'left', indices: [4, 0, 3, 7] },
    { name: 'right', indices: [1, 5, 6, 2] },
    { name: 'bottom', indices: [4, 5, 1, 0] },
    { name: 'top', indices: [3, 2, 6, 7] },
  ]);
}

/**
 * A loft between two rings of the same vertex count (cylinder, cone, frustum, pyramid): side faces between
 * consecutive ring vertices and the two caps. A ring whose vertices coincide is an apex (cone / pyramid tip).
 */
export function loftSolid(ring0: Vec3[], ring1: Vec3[], names: { base: string; cap: string } = { base: 'base', cap: 'cap' }): Solid {
  const n = ring0.length;
  const vertices = [...ring0, ...ring1];
  const faces: { indices: number[]; name: string }[] = [];
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    faces.push({ name: `side-${i}`, indices: [i, j, n + j, n + i] });
  }
  faces.push({ name: names.base, indices: ring0.map((_, i) => n - 1 - i) });
  faces.push({ name: names.cap, indices: ring1.map((_, i) => n + i) });
  return makeSolid(vertices, faces);
}

/** A convex x-y profile extruded along z from `z0` to `z1` (`front` at z0, `back` at z1, `edge-i` around). */
export function prismSolid(profile: readonly [number, number][], z0: number, z1: number): Solid {
  const n = profile.length;
  const vertices: Vec3[] = [...profile.map(([x, y]): Vec3 => [x, y, z0]), ...profile.map(([x, y]): Vec3 => [x, y, z1])];
  const faces: { indices: number[]; name: string }[] = [
    { name: 'front', indices: profile.map((_, i) => i) },
    { name: 'back', indices: profile.map((_, i) => 2 * n - 1 - i) },
  ];
  for (let i = 0; i < n; i++) faces.push({ name: `edge-${i}`, indices: [i, (i + 1) % n, n + ((i + 1) % n), n + i] });
  return makeSolid(vertices, faces);
}

/** Faces of a solid that face the viewer (back-face culling). */
export function visibleFaces(solid: Solid, camera: Camera3D): SolidFace[] {
  return solid.faces.filter((f) => {
    const p = solid.vertices[f.indices[0] as number] as Vec3;
    const toward = camera.toViewer(p);
    return dot(f.normal, toward) > 1e-9 * Math.max(1, length3(toward));
  });
}

/** Light direction in camera space (towards the light: upper left, in front). */
export const LIGHT: Vec3 = normalize([-0.3, 0.75, -0.6]);

/** Lambert term of a world-space normal under {@link LIGHT}. */
export function lightness(camera: Camera3D, normal: Vec3): number {
  return dot(normalize(camera.toCamera(normal)), LIGHT);
}

/**
 * Shading amount for a face relative to a reference face (d3-color `brighter(k)` for k > 0, `darker(−k)` below):
 * the reference face keeps the series colour (fronts of columns, tops of pies), lit faces get lighter, faces
 * turned away from the light darker.
 */
export function shadeAmount(camera: Camera3D, normal: Vec3, reference: Vec3): number {
  const k = lightness(camera, normal) - lightness(camera, reference);
  return Math.round(Math.max(-1.5, Math.min(1.2, k)) * 1000) / 1000;
}

// ---------------------------------------------------------------------------------------------------------------
// Painter's algorithm

/** Screen bounds of projected points. */
function screenBounds(pts: readonly [number, number][]): [number, number, number, number] {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const [x, y] of pts) {
    x0 = Math.min(x0, x);
    y0 = Math.min(y0, y);
    x1 = Math.max(x1, x);
    y1 = Math.max(y1, y);
  }
  return [x0, y0, x1, y1];
}

/** Sign of the viewer's side of the plane through `p0` with normal `n` (+1 = the side `n` points to). */
export function eyeSide(camera: Camera3D, n: Vec3, p0: Vec3): number {
  const v = camera.eye.kind === 'point' ? dot(n, sub(camera.eye.position, p0)) : dot(n, camera.eye.toward);
  return Math.abs(v) < 1e-9 ? 0 : Math.sign(v);
}

/**
 * Which of two convex solids must be painted first: −1 = `a` before `b`, 1 = `b` before `a`, 0 = no constraint
 * (they cannot overlap or are not separable). Uses a separating plane: an axis-aligned plane between their bounds,
 * else a face plane of one solid with the other entirely on its outer side; the solid on the viewer's side of the
 * plane is painted last.
 */
export function paintRelation(a: Solid, b: Solid, camera: Camera3D): -1 | 0 | 1 {
  const tol = 1e-7 * Math.max(1, length3(sub(a.max, a.min)), length3(sub(b.max, b.min)));
  for (let k = 0; k < 3; k++) {
    const axis: Vec3 = [k === 0 ? 1 : 0, k === 1 ? 1 : 0, k === 2 ? 1 : 0];
    if ((a.max[k] as number) <= (b.min[k] as number) + tol) {
      const p0: Vec3 = [...a.max];
      p0[k] = ((a.max[k] as number) + (b.min[k] as number)) / 2;
      const s = eyeSide(camera, axis, p0);
      if (s !== 0) return s > 0 ? -1 : 1;
    }
    if ((b.max[k] as number) <= (a.min[k] as number) + tol) {
      const p0: Vec3 = [...b.max];
      p0[k] = ((b.max[k] as number) + (a.min[k] as number)) / 2;
      const s = eyeSide(camera, axis, p0);
      if (s !== 0) return s > 0 ? 1 : -1;
    }
  }
  const separating = (s: Solid, o: Solid): -1 | 0 | 1 => {
    for (const f of s.faces) {
      const p0 = s.vertices[f.indices[0] as number] as Vec3;
      if (o.vertices.every((v) => dot(f.normal, sub(v, p0)) >= -tol)) {
        const side = eyeSide(camera, f.normal, p0);
        if (side !== 0) return side > 0 ? -1 : 1; // o is on the viewer's side → s first
      }
    }
    return 0;
  };
  const ab = separating(a, b);
  if (ab !== 0) return ab;
  const ba = separating(b, a);
  return ba === 0 ? 0 : ba === -1 ? 1 : -1;
}

/**
 * Painter's order of convex solids (indices, back to front). Pairs whose projections overlap get an order from
 * {@link paintRelation}; the constraint graph is sorted topologically, always taking the farthest ready solid
 * (by centroid depth, then index) so the result is deterministic. Cycles (not possible for disjoint convex solids
 * arranged on a grid) are broken by depth.
 */
export function paintOrder(solids: readonly Solid[], camera: Camera3D): number[] {
  const n = solids.length;
  const bounds = solids.map((s) => screenBounds(s.vertices.map((v) => camera.project(v))));
  const depth = solids.map((s) => camera.depth(s.centroid));
  const after: number[][] = solids.map(() => []);
  const indegree = new Array<number>(n).fill(0);
  for (let i = 0; i < n; i++) {
    const bi = bounds[i] as [number, number, number, number];
    for (let j = i + 1; j < n; j++) {
      const bj = bounds[j] as [number, number, number, number];
      if (bi[2] < bj[0] - 0.5 || bj[2] < bi[0] - 0.5 || bi[3] < bj[1] - 0.5 || bj[3] < bi[1] - 0.5) continue;
      const r = paintRelation(solids[i] as Solid, solids[j] as Solid, camera);
      if (r === -1) {
        (after[i] as number[]).push(j);
        indegree[j] = (indegree[j] as number) + 1;
      } else if (r === 1) {
        (after[j] as number[]).push(i);
        indegree[i] = (indegree[i] as number) + 1;
      }
    }
  }
  const done = new Array<boolean>(n).fill(false);
  const order: number[] = [];
  const farther = (a: number, b: number): boolean => (depth[a] as number) > (depth[b] as number) + 1e-9 || (Math.abs((depth[a] as number) - (depth[b] as number)) <= 1e-9 && a < b);
  for (let step = 0; step < n; step++) {
    let pick = -1;
    for (let i = 0; i < n; i++) if (!done[i] && indegree[i] === 0 && (pick < 0 || farther(i, pick))) pick = i;
    if (pick < 0) for (let i = 0; i < n; i++) if (!done[i] && (pick < 0 || farther(i, pick))) pick = i;
    done[pick] = true;
    order.push(pick);
    for (const j of after[pick] as number[]) indegree[j] = (indegree[j] as number) - 1;
  }
  return order;
}

/** Convex hull (Andrew's monotone chain) of 2-D points, counter-clockwise, without collinear points. */
export function convexHull(points: readonly [number, number][]): [number, number][] {
  const pts = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (pts.length < 3) return pts;
  const crossZ = (o: [number, number], a: [number, number], b: [number, number]): number => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower: [number, number][] = [];
  for (const p of pts) {
    while (lower.length >= 2 && crossZ(lower[lower.length - 2] as [number, number], lower[lower.length - 1] as [number, number], p) <= 0) lower.pop();
    lower.push(p);
  }
  const upper: [number, number][] = [];
  for (let i = pts.length - 1; i >= 0; i--) {
    const p = pts[i] as [number, number];
    while (upper.length >= 2 && crossZ(upper[upper.length - 2] as [number, number], upper[upper.length - 1] as [number, number], p) <= 0) upper.pop();
    upper.push(p);
  }
  lower.pop();
  upper.pop();
  return [...lower, ...upper];
}
