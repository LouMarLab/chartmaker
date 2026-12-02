/**
 * True 3-D charts (ADR-0006): projection maths, face culling and shading, painter's order, the six column shapes,
 * SVG snapshots of every 3-D type / variant, Canvas–SVG parity, hit-testing with occlusion, keyboard and
 * accessibility, and the inspector-facing plugin metadata.
 */
import { describe, expect, it } from 'vitest';
import type { ChartSpec, DataTable, PathMark, Scene, SceneNode } from '@chartmaker/contracts';
import { validateChartSpec } from '@chartmaker/contracts';
import {
  BASE,
  InteractionController,
  accessibleMarkList,
  buildHitIndex,
  columnSolid,
  compileChart,
  coreRegistry,
  pieSliceFaces,
  projection3d as P,
  renderSvgString,
  renderToCanvas,
  resolveView,
  seriesOnDepthAxis,
  shadeColor,
  threeDPlugins,
} from '../src/index.js';
import type { Canvas2DLike } from '../src/render/canvas.js';
import type { Vec3 } from '../src/index.js';
import { threeDGallery } from './three-d-gallery.js';
import { teamQuarters } from './fixtures.js';

function all(n: SceneNode): SceneNode[] {
  return n.kind === 'group' ? [n, ...n.children.flatMap(all)] : [n];
}
function marks(scene: Scene): SceneNode[] {
  return all(scene.root);
}
function entry(name: string): [string, ChartSpec, DataTable] {
  return threeDGallery.find(([n]) => n === name) as [string, ChartSpec, DataTable];
}
const close = (a: readonly number[], b: readonly number[], digits = 9): void => a.forEach((v, i) => expect(v).toBeCloseTo(b[i] as number, digits));
const BOX = { x: 0, y: 0, width: 400, height: 300 };
const view = (over: Partial<P.View3D> = {}): P.View3D => ({ rotationX: 20, rotationY: 15, perspective: 0, rightAngleAxes: false, ...over });

describe('3-D projection maths', () => {
  it('builds an orthonormal rotation; zero rotation is the identity', () => {
    close(P.rotationMatrix(0, 0).flat(), [1, 0, 0, 0, 1, 0, 0, 0, 1]);
    for (const [a, b] of [
      [20, 15],
      [137, -40],
      [300, 90],
    ] as const) {
      const R = P.rotationMatrix(a, b);
      close(P.mulMat(R, P.transpose(R)).flat(), [1, 0, 0, 0, 1, 0, 0, 0, 1]);
    }
  });

  it('X rotation moves the far end to the right; Y rotation lifts it (top faces visible)', () => {
    const R = P.rotationMatrix(20, 15);
    const ez = P.mulVec(R, [0, 0, 1]);
    expect(ez[0]).toBeCloseTo(Math.sin((20 * Math.PI) / 180));
    expect(ez[1]).toBeCloseTo(Math.cos((20 * Math.PI) / 180) * Math.sin((15 * Math.PI) / 180));
    expect(P.obliqueOffset(20, 15)).toEqual([ez[0], ez[1]]);
  });

  it('chooses a camera distance from the field of view (parallel at 0°, outside the bounding sphere at 120°)', () => {
    expect(P.cameraDistance(0, 10)).toBe(Infinity);
    expect(P.cameraDistance(15, 10)).toBeCloseTo(10 / Math.sin((7.5 * Math.PI) / 180));
    expect(P.cameraDistance(120, 10)).toBeGreaterThan(10);
  });

  it('fits the projected points into the box, centred, touching one pair of sides', () => {
    const pts = P.boxCorners([0, 0, 0], [100, 60, 30]);
    for (const v of [view(), view({ perspective: 30 }), view({ rightAngleAxes: true })]) {
      const cam = P.createCamera(v, [50, 30, 15], pts, BOX);
      const proj = pts.map((p) => cam.project(p));
      const xs = proj.map((p) => p[0]);
      const ys = proj.map((p) => p[1]);
      expect(Math.min(...xs)).toBeGreaterThanOrEqual(-1e-9);
      expect(Math.max(...xs)).toBeLessThanOrEqual(400 + 1e-9);
      expect(Math.min(...ys)).toBeGreaterThanOrEqual(-1e-9);
      expect(Math.max(...ys)).toBeLessThanOrEqual(300 + 1e-9);
      const touchX = Math.abs(Math.max(...xs) - Math.min(...xs) - 400) < 1e-6;
      const touchY = Math.abs(Math.max(...ys) - Math.min(...ys) - 300) < 1e-6;
      expect(touchX || touchY).toBe(true);
      expect((Math.min(...xs) + Math.max(...xs)) / 2).toBeCloseTo(200);
      expect((Math.min(...ys) + Math.max(...ys)) / 2).toBeCloseTo(150);
    }
  });

  it('right-angle axes keep the front plane undistorted (squares stay squares, x stays horizontal)', () => {
    const cam = P.createCamera(view({ rightAngleAxes: true, rotationX: 35, rotationY: 25 }), [5, 5, 5], P.boxCorners([0, 0, 0], [10, 10, 10]), BOX);
    const [a, b, c] = [cam.project([0, 0, 0]), cam.project([10, 0, 0]), cam.project([0, 10, 0])];
    expect(b[1]).toBeCloseTo(a[1]);
    expect(c[0]).toBeCloseTo(a[0]);
    expect(b[0] - a[0]).toBeCloseTo(a[1] - c[1]);
    // The same square further back is the same size (no perspective) and offset up-right.
    const [d, e] = [cam.project([0, 0, 10]), cam.project([10, 0, 10])];
    expect(e[0] - d[0]).toBeCloseTo(b[0] - a[0]);
    expect(d[0]).toBeGreaterThan(a[0]);
    expect(d[1]).toBeLessThan(a[1]);
  });

  it('perspective shrinks distant objects and depth grows away from the viewer', () => {
    const pts = P.boxCorners([0, 0, 0], [10, 10, 40]);
    const cam = P.createCamera(view({ rotationX: 0, rotationY: 0, perspective: 60 }), [5, 5, 20], pts, BOX);
    const near = cam.project([10, 0, 0])[0] - cam.project([0, 0, 0])[0];
    const far = cam.project([10, 0, 40])[0] - cam.project([0, 0, 40])[0];
    expect(far).toBeLessThan(near * 0.8);
    expect(cam.depth([5, 5, 40])).toBeGreaterThan(cam.depth([5, 5, 0]));
    expect(cam.eye.kind).toBe('point');
    const ortho = P.createCamera(view({ rotationX: 0, rotationY: 0 }), [5, 5, 20], pts, BOX);
    expect(ortho.project([10, 0, 40])[0] - ortho.project([0, 0, 40])[0]).toBeCloseTo(ortho.project([10, 0, 0])[0] - ortho.project([0, 0, 0])[0]);
  });

  it('is deterministic: the same inputs give bit-identical projections', () => {
    const pts = P.boxCorners([0, 0, 0], [100, 50, 25]);
    const a = P.createCamera(view({ perspective: 45 }), [50, 25, 12.5], pts, BOX);
    const b = P.createCamera(view({ perspective: 45 }), [50, 25, 12.5], pts, BOX);
    expect(pts.map((p) => a.project(p))).toEqual(pts.map((p) => b.project(p)));
  });

  it('computes convex hulls (counter-clockwise, collinear points dropped)', () => {
    const hull = P.convexHull([
      [0, 0],
      [2, 0],
      [1, 0],
      [2, 2],
      [0, 2],
      [1, 1],
    ]);
    expect(hull).toEqual([
      [0, 0],
      [2, 0],
      [2, 2],
      [0, 2],
    ]);
  });
});

describe('3-D solids, culling and shading', () => {
  const cam = (v: Partial<P.View3D>): P.Camera3D => P.createCamera(view(v), [0.5, 0.5, 0.5], P.boxCorners([0, 0, 0], [1, 1, 1]), BOX);
  const box = P.boxSolid([0, 0, 0], [1, 1, 1]);

  it('orients every face normal outwards', () => {
    expect(Object.fromEntries(box.faces.map((f) => [f.name, f.normal.map((v) => Math.round(v) + 0)]))).toEqual({
      front: [0, 0, -1],
      back: [0, 0, 1],
      left: [-1, 0, 0],
      right: [1, 0, 0],
      bottom: [0, -1, 0],
      top: [0, 1, 0],
    });
  });

  it('culls back faces: Excel default view shows front, right and top', () => {
    const names = (v: Partial<P.View3D>): string[] => P.visibleFaces(box, cam(v)).map((f) => f.name).sort();
    expect(names({})).toEqual(['front', 'right', 'top']);
    expect(names({ perspective: 30 })).toEqual(['front', 'right', 'top']);
    expect(names({ rightAngleAxes: true })).toEqual(['front', 'right', 'top']);
    expect(names({ rotationX: 340 })).toEqual(['front', 'left', 'top']);
    expect(names({ rotationY: -15 })).toEqual(['bottom', 'front', 'right']);
    expect(names({ rotationX: 200 })).toEqual(['back', 'left', 'top']);
  });

  it('shades lit faces lighter and faces turned from the light darker than the reference face', () => {
    const c = cam({});
    expect(P.shadeAmount(c, [0, 0, -1], [0, 0, -1])).toBe(0);
    expect(P.shadeAmount(c, [0, 1, 0], [0, 0, -1])).toBeGreaterThan(0.2);
    expect(P.shadeAmount(c, [1, 0, 0], [0, 0, -1])).toBeLessThan(-0.3);
    expect(shadeColor('#2a78d6', 0)).toBe('#2a78d6');
    expect(shadeColor('#2a78d6', 0.4)).not.toBe('#2a78d6');
    expect(shadeColor('not-a-colour', 0.4)).toBe('not-a-colour');
  });

  it('builds the six column shapes (CT-08) with the right face counts and apexes', () => {
    const geo = { cc: 0, hw: 1, zc: 0, hd: 1, h0: 0, h1: 10, apex: 20 };
    const toWorld = (c: number, v: number, z: number): Vec3 => [c, v, z];
    const faces = (s: Parameters<typeof columnSolid>[0]): number => columnSolid(s, geo, toWorld).faces.length;
    expect(faces('box')).toBe(6);
    expect(faces('cylinder')).toBe(26);
    expect(faces('pyramid')).toBe(5); // 4 triangles + base (apex cap is degenerate)
    expect(faces('cone')).toBe(25);
    expect(faces('pyramidToMax')).toBe(6);
    expect(faces('coneToMax')).toBe(26);
    const full = columnSolid('pyramid', geo, toWorld);
    expect(full.max[1]).toBe(10);
    expect(Math.max(...full.vertices.filter((v) => v[1] === 10).map((v) => Math.abs(v[0])))).toBe(0);
    // Partial pyramid: the top is half the base because the apex is at 20 (value-axis maximum).
    const partial = columnSolid('pyramidToMax', geo, toWorld);
    expect(Math.max(...partial.vertices.filter((v) => v[1] === 10).map((v) => v[0]))).toBeCloseTo(0.5);
    // Negative bars grow downwards with the base at the zero line.
    const neg = columnSolid('cone', { ...geo, h1: -5, apex: -20 }, toWorld);
    expect(neg.min[1]).toBe(-5);
  });

  it('draws a 3-D pie slice as walls plus caps; the top face is the slice sector', () => {
    const f = pieSliceFaces({ a0: 0, a1: Math.PI / 2, r0: 0, r1: 1, ox: 0, oz: 0 }, 0.25);
    expect(f.walls.filter((w) => w.name.startsWith('outer-')).length).toBe(30); // 90° in 3° steps
    expect(f.walls.map((w) => w.name)).toEqual(expect.arrayContaining(['start', 'end']));
    expect(f.top.pts.every((p) => p[1] === 0.25)).toBe(true);
    const ring = pieSliceFaces({ a0: 0, a1: 2 * Math.PI, r0: 0.5, r1: 1, ox: 0, oz: 0 }, 0.25);
    expect(ring.walls.some((w) => w.name.startsWith('inner-'))).toBe(true);
    expect(ring.walls.some((w) => w.name === 'start')).toBe(false); // full ring: no radial walls
  });
});

describe("painter's algorithm", () => {
  const camFor = (v: Partial<P.View3D>, size: Vec3 = [3, 2, 3]): P.Camera3D => P.createCamera(view(v), [size[0] / 2, size[1] / 2, size[2] / 2], P.boxCorners([0, 0, 0], size), BOX);
  const grid: P.Solid[] = [];
  for (let z = 0; z < 3; z++) for (let x = 0; x < 3; x++) grid.push(P.boxSolid([x + 0.2, 0, z + 0.2], [x + 0.8, 1 + ((x + z) % 2), z + 0.8]));
  const pos = (order: number[], i: number): number => order.indexOf(i);

  it('orders separated solids by the plane between them, relative to the viewer', () => {
    const [a, b] = [grid[0] as P.Solid, grid[1] as P.Solid]; // b is right of a
    expect(P.paintRelation(a, b, camFor({}))).toBe(-1); // viewer on the right: a first
    expect(P.paintRelation(a, b, camFor({ rotationX: 340 }))).toBe(1);
    const back = grid[3] as P.Solid; // behind a
    expect(P.paintRelation(back, a, camFor({}))).toBe(-1);
    expect(P.paintRelation(back, a, camFor({ rotationX: 180 }))).toBe(1);
  });

  it('paints a grid back to front for every view (each solid after the ones it may hide)', () => {
    for (const v of [{}, { rotationX: 340 }, { rotationX: 160, rotationY: 30 }, { perspective: 60 }, { rightAngleAxes: true }, { rotationY: -20 }]) {
      const cam = camFor(v);
      const order = P.paintOrder(grid, cam);
      expect([...order].sort((x, y) => x - y)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8]);
      const hull = grid.map((g) => P.convexHull(g.vertices.map((p) => cam.project(p))));
      const bounds = hull.map((h) => [Math.min(...h.map((p) => p[0])), Math.min(...h.map((p) => p[1])), Math.max(...h.map((p) => p[0])), Math.max(...h.map((p) => p[1]))]);
      let checked = 0;
      for (let i = 0; i < grid.length; i++)
        for (let j = 0; j < grid.length; j++) {
          const [a, b] = [bounds[i] as number[], bounds[j] as number[]];
          // Only solids whose projections overlap need an order.
          if (i === j || (a[2] as number) < (b[0] as number) || (b[2] as number) < (a[0] as number) || (a[3] as number) < (b[1] as number) || (b[3] as number) < (a[1] as number)) continue;
          checked++;
          const r = P.paintRelation(grid[i] as P.Solid, grid[j] as P.Solid, cam);
          if (r === -1) expect(pos(order, i), JSON.stringify(v)).toBeLessThan(pos(order, j));
        }
      expect(checked).toBeGreaterThan(4);
    }
  });

  it('stacks: the lower solid first when viewed from above, the upper one from below', () => {
    const lo = P.boxSolid([0, 0, 0], [1, 1, 1]);
    const hi = P.boxSolid([0, 1, 0], [1, 2, 1]);
    expect(P.paintOrder([hi, lo], camFor({}, [1, 2, 1]))).toEqual([1, 0]);
    expect(P.paintOrder([hi, lo], camFor({ rotationY: -30 }, [1, 2, 1]))).toEqual([0, 1]);
  });

  it('separates solids sharing a sloped face (stacked areas) by that face plane', () => {
    const lower = P.prismSolid(
      [
        [0, 0],
        [1, 0],
        [1, 1.2],
        [0, 1],
      ],
      0,
      1,
    );
    const upper = P.prismSolid(
      [
        [0, 1],
        [1, 1.2],
        [1, 3],
        [0, 3],
      ],
      0,
      1,
    );
    expect(P.paintRelation(lower, upper, camFor({}, [1, 3, 1]))).toBe(-1);
    expect(P.paintRelation(lower, upper, camFor({ rotationY: -40 }, [1, 3, 1]))).toBe(1);
  });
});

describe('3-D chart types', () => {
  it('are registered with gallery metadata, 3-D options and Excel ids', () => {
    expect(threeDPlugins.map((p) => p.id)).toEqual(['column3d', 'bar3d', 'line3d', 'area3d', 'pie3d', 'doughnut3d']);
    for (const p of threeDPlugins) {
      expect(coreRegistry.get(p.id)).toBe(p);
      expect(p.gallery?.group).toBe('3-D');
      expect(p.supportedOptions).toEqual(expect.arrayContaining(['options.threeD.rotationX', 'options.threeD.rotationY', 'options.threeD.perspective']));
    }
    expect(threeDPlugins.flatMap((p) => p.gallery?.ids ?? [])).toEqual(expect.arrayContaining(['CT-07', 'CT-08', 'CT-12', 'CT-19', 'CT-25', 'CT-27', 'CO-09']));
  });

  it("resolves Excel's default views (right-angle axes for clustered / stacked columns only)", () => {
    expect(resolveView({}, 'column', false)).toEqual({ rotationX: 20, rotationY: 15, perspective: 15, rightAngleAxes: true });
    expect(resolveView({}, 'column', true).rightAngleAxes).toBe(false);
    expect(resolveView({}, 'line', true).rightAngleAxes).toBe(false);
    expect(resolveView({}, 'pie', false)).toEqual({ rotationX: 0, rotationY: 30, perspective: 15, rightAngleAxes: false });
    expect(resolveView({ rotationX: -30, rotationY: 120, perspective: 500 }, 'column', false)).toEqual({ rotationX: 330, rotationY: 90, perspective: 120, rightAngleAxes: true });
    expect(resolveView({ rotationY: -30 }, 'pie', false).rotationY).toBe(0);
    expect(seriesOnDepthAxis('column', undefined)).toBe(true);
    expect(seriesOnDepthAxis('column', 'clustered')).toBe(false);
    expect(seriesOnDepthAxis('area', 'stacked')).toBe(false);
    expect(seriesOnDepthAxis('line', 'stacked')).toBe(true);
  });
});

describe('3-D gallery: SVG snapshots (deterministic)', () => {
  it.each(threeDGallery)('%s', async (name, s, data) => {
    const v = validateChartSpec(s);
    expect(v.valid ? [] : v.issues).toEqual([]);
    const r = compileChart(s, data, { width: 480, height: 300 });
    expect(r.diagnostics.filter((d) => d.level === 'error')).toEqual([]);
    const svg = renderSvgString(r.scene);
    expect(renderSvgString(compileChart(s, data, { width: 480, height: 300 }).scene)).toBe(svg);
    expect(svg).not.toMatch(/NaN|Infinity/);
    const ids = marks(r.scene).map((m) => m.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const m of marks(r.scene)) if (m.aria?.focusable) expect(m.aria.label).toBeTruthy();
    // Every point is one focusable mark with a datum.
    const focusable = marks(r.scene).filter((m) => m.aria?.focusable && m.role === 'series-mark' && m.datum);
    const points = r.bound.series.filter((x) => !x.hidden).reduce((n, x) => n + x.points.filter((p) => p.y !== null).length, 0);
    expect(focusable.length).toBe(points);
    await expect(svg).toMatchFileSnapshot(`__snapshots__/three-d/${name}.svg`);
  });

  it.each(threeDGallery.filter(([n]) => ['column3d-depth', 'pie3d'].includes(n)))('%s – dark theme, small size', async (name, s, data) => {
    const svg = renderSvgString(compileChart(s, data, { width: 320, height: 200, theme: 'dark' }).scene);
    expect(svg).toContain('#191919');
    await expect(svg).toMatchFileSnapshot(`__snapshots__/three-d/${name}-dark-320.svg`);
  });

  it('never produces non-finite geometry at tiny sizes, extreme views or empty data', () => {
    for (const [, s, data] of threeDGallery) {
      for (const threeD of [{}, { rotationX: 90, rotationY: 90, perspective: 120 }, { rotationX: 180, rotationY: -90, rightAngleAxes: true }]) {
        const spec = { ...s, options: { ...s.options, threeD: { ...s.options?.threeD, ...threeD } } };
        for (const [w, h] of [
          [60, 30],
          [480, 300],
        ] as const) {
          expect(renderSvgString(compileChart(spec, data, { width: w, height: h }).scene)).not.toMatch(/NaN|Infinity/);
        }
      }
      const empty = compileChart(s, { fields: data.fields, columns: Object.fromEntries(Object.keys(data.columns).map((k) => [k, []])) }, { width: 300, height: 200 });
      expect(renderSvgString(empty.scene)).not.toMatch(/NaN|Infinity/);
    }
  });

  it('keeps the series colour on front faces and shades top and side faces', () => {
    const [, s, data] = entry('column3d-clustered');
    const { scene } = compileChart(s, data, { width: 480, height: 300 });
    const faces = marks(scene).filter((m): m is PathMark => m.kind === 'path' && m.id.includes('-point-0-solid-')) as PathMark[];
    const byFace = (suffix: string): PathMark[] => faces.filter((f) => f.id.endsWith(suffix));
    const front = byFace('side_2d0');
    expect(front.length).toBeGreaterThan(0);
    const color = (front[0] as PathMark).fill;
    expect(color).toMatch(/^#/);
    expect(byFace('cap')[0]?.fill).not.toBe(color);
    expect(byFace('side_2d1')[0]?.fill).not.toBe(color);
    // Back, left and bottom faces are culled.
    expect(byFace('side_2d2')).toEqual([]);
    expect(byFace('base')).toEqual([]);
  });

  it('puts series on a depth axis for the standard variant and side by side for clustered', () => {
    const data = teamQuarters();
    const depth = compileChart({ specVersion: 1, id: 'd', type: 'column3d', encodings: { x: 'quarter', y: 'hours', series: 'team' } }, data, { width: 480, height: 300 }).scene;
    const clustered = compileChart({ specVersion: 1, id: 'c', type: 'column3d', variant: 'clustered', encodings: { x: 'quarter', y: 'hours', series: 'team' } }, data, { width: 480, height: 300 }).scene;
    const depthLabels = marks(depth).filter((m) => m.id.includes('-axis-depth-label-'));
    expect(depthLabels.map((m) => (m.kind === 'text' ? m.text : ''))).toEqual(['610', '620', '630', '640']);
    expect(marks(clustered).filter((m) => m.id.includes('-axis-depth-label-'))).toEqual([]);
    // Reverse series order on the depth axis (EL-44).
    const rev = compileChart({ specVersion: 1, id: 'd', type: 'column3d', encodings: { x: 'quarter', y: 'hours', series: 'team' }, options: { threeD: { reverseSeries: true } } }, data, { width: 480, height: 300 }).scene;
    expect(marks(rev).filter((m) => m.id.includes('-axis-depth-label-')).map((m) => (m.kind === 'text' ? m.text : ''))).toEqual(['640', '630', '620', '610']);
  });

  it('draws walls, floor and value gridlines on the back planes; wall and floor colours are optional', () => {
    const [, s, data] = entry('column3d-perspective');
    const scene = compileChart(s, data, { width: 480, height: 300 }).scene;
    const walls = marks(scene).filter((m) => m.role === 'wall' || m.role === 'floor');
    expect(walls.map((w) => (w.kind === 'path' ? w.fill : undefined))).toEqual(['#dde3ea', '#eef2f7', '#eef2f7']);
    expect(marks(scene).filter((m) => m.role === 'gridline' && m.kind === 'polyline').length).toBeGreaterThanOrEqual(3);
    const plain = compileChart(entry('column3d-depth')[1], data, { width: 480, height: 300 }).scene;
    expect(marks(plain).filter((m) => m.role === 'wall' && m.kind === 'path' && m.fill !== undefined)).toEqual([]);
  });

  it('honours a fixed height % of base and data labels at projected anchors', () => {
    const data = teamQuarters();
    const spec = (h?: number): ChartSpec => ({ specVersion: 1, id: 'h', type: 'column3d', variant: 'clustered', encodings: { x: 'team', y: 'hours' }, dataLabels: { visible: true }, ...(h ? { options: { threeD: { heightPercent: h } } } : {}) });
    const height = (sc: Scene): number => {
      const ys = marks(sc)
        .filter((m) => m.role === 'wall' && m.id.endsWith('walls-back'))
        .flatMap((m) => (m.kind === 'path' ? [...m.d.matchAll(/[ML][\d.-]+,([\d.-]+)/g)].map((x) => Number(x[1])) : []));
      return Math.max(...ys) - Math.min(...ys);
    };
    const low = compileChart(spec(20), data, { width: 480, height: 300 }).scene;
    const high = compileChart(spec(200), data, { width: 480, height: 300 }).scene;
    expect(height(high)).toBeGreaterThan(height(low) * 2);
    expect(marks(low).filter((m) => m.role === 'data-label' && m.kind === 'text').length).toBe(4);
    expect(BASE).toBe(100);
  });
});

describe('3-D rendering parity, hit-testing and accessibility', () => {
  /** Records Canvas calls. */
  function recorder(): { ctx: Canvas2DLike; log: string[] } {
    const log: string[] = [];
    const target: Record<string, unknown> = {};
    const ctx = new Proxy(target, {
      get(_t, prop: string) {
        if (prop === 'createLinearGradient' || prop === 'createRadialGradient') return () => ({ addColorStop: () => undefined });
        if (prop in target) return target[prop];
        return (...args: unknown[]) => log.push(`${prop}(${args.map((a) => (typeof a === 'number' ? Math.round(a * 100) / 100 : String(a))).join(',')})`);
      },
      set(_t, prop: string, value: unknown) {
        target[prop] = value;
        log.push(`${prop}=${String(value)}`);
        return true;
      },
    }) as unknown as Canvas2DLike;
    return { ctx, log };
  }

  it.each(threeDGallery.map(([n]) => n))('%s: Canvas draws the same faces in the same order as SVG', (name) => {
    const [, s, data] = entry(name);
    const { scene } = compileChart(s, data, { width: 480, height: 300 });
    const faces = marks(scene).filter((m): m is PathMark => m.kind === 'path' && m.role === 'series-mark' && m.fill !== undefined);
    // SVG: series-mark paths in document order.
    const svg = renderSvgString(scene);
    const svgFaces = [...svg.matchAll(/<path id="([^"]+)" data-role="series-mark"[^>]* d="M([\d.-]+),([\d.-]+)[^"]*" fill="([^"]+)"/g)].map((m) => `${m[2]},${m[3]} ${m[4]}`);
    expect(svgFaces).toEqual(faces.map((f) => `${/^M([\d.-]+),([\d.-]+)/.exec(f.d)?.slice(1).join(',')} ${String(f.fill)}`));
    // Canvas: each face is a beginPath → moveTo(first vertex) … fillStyle → fill sequence, in the same order.
    const { ctx, log } = recorder();
    renderToCanvas(ctx, scene, { pixelRatio: 1 });
    const canvasFaces: string[] = [];
    let move = '';
    for (const l of log) {
      if (l === 'beginPath()') move = '';
      else if (l.startsWith('moveTo(') && !move) move = l.slice(7, -1);
      else if (l.startsWith('fillStyle=')) {
        const fill = l.slice(10);
        if (move) canvasFaces.push(`${move} ${fill}`);
      }
    }
    const firstFace = canvasFaces.indexOf(svgFaces[0] as string);
    expect(firstFace).toBeGreaterThanOrEqual(0);
    expect(canvasFaces.slice(firstFace, firstFace + svgFaces.length)).toEqual(svgFaces);
  });

  it('hit-tests 3-D columns with occlusion: the nearer column wins where two overlap', () => {
    const spec: ChartSpec = { specVersion: 1, id: 'hit', type: 'column3d', encodings: { x: 'quarter', y: 'hours', series: 'team' }, options: { threeD: { rotationX: 8, rotationY: 10, gapDepth: 20 } } };
    const { scene } = compileChart(spec, teamQuarters(), { width: 480, height: 300 });
    const index = buildHitIndex(scene);
    const sil = (key: string, i: number) => index.marks.find((m) => m.id === `c-hit-series-${key}-point-${i}`);
    const near = sil('610', 3);
    const far = sil('620', 3);
    expect(near && far).toBeTruthy();
    // Centre of the front column: the front column.
    const [cx, cy] = near?.anchor ?? [0, 0];
    expect(index.hit(cx, cy)?.datum).toMatchObject({ seriesKey: '610', index: 3 });
    // A point inside both silhouettes resolves to the nearer (front-row) column.
    let both: [number, number] | undefined;
    const b = far?.bounds ?? { x: 0, y: 0, width: 0, height: 0 };
    for (let y = b.y; y <= b.y + b.height && !both; y += 1) for (let x = b.x; x <= b.x + b.width && !both; x += 1) if (near?.contains(x, y, 0) && far?.contains(x, y, 0)) both = [x, y];
    expect(both).toBeDefined();
    expect(index.hit(...(both as [number, number]))?.datum.seriesKey).toBe('610');
    // A point on the far column outside the near one resolves to the far column.
    const top = far ? ([far.bounds.x + far.bounds.width / 2, far.bounds.y + 2] as [number, number]) : [0, 0];
    expect(index.hit(top[0] as number, top[1] as number)?.datum.seriesKey).toBe('620');
    // Hover through the interaction layer gives the tooltip of the column.
    const c = new InteractionController(scene);
    let tooltip = '';
    c.on('hover', (e) => (tooltip = e.type === 'hover' && e.tooltip ? `${e.tooltip.title}: ${e.tooltip.rows[0]?.label} ${e.tooltip.rows[0]?.value}` : ''));
    c.pointerMove(cx, cy);
    expect(tooltip).toBe('2026-Q4: 610 1,540');
  });

  it('keyboard navigation and the accessible mark list visit one mark per point, grouped by series', () => {
    const [, s, data] = entry('column3d-depth');
    const { scene } = compileChart(s, data, { width: 480, height: 300 });
    const c = new InteractionController(scene);
    expect(c.focusOrder().length).toBe(16);
    expect(c.focusOrder()[0]?.aria?.label).toBe('610, 2026-Q1: 1,000');
    const list = accessibleMarkList(scene);
    expect(list.groups.filter((g) => g.key !== 'legend').map((g) => [g.label, g.items.length])).toEqual([
      ['610', 4],
      ['620', 4],
      ['630', 4],
      ['640', 4],
    ]);
    expect(scene.meta.description.table.rows.length).toBeGreaterThan(0);
    expect(scene.meta.description.summary).toContain('3-D column');
    const pie = compileChart(entry('pie3d')[1], entry('pie3d')[2], { width: 480, height: 300 }).scene;
    expect(new InteractionController(pie).focusOrder().map((m) => m.aria?.label)[0]).toBe('Hours, Steel: 4,200 (39.5%)');
  });
});
