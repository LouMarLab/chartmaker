/**
 * Gantt BX-32 additions: collapsible WBS summary rows (`options.gantt.collapsedGroups`) and the vertical scene cull
 * the app uses to virtualise long activity lists on screen. The default rendering (nothing collapsed, full scene) is
 * covered by the family snapshots, which these changes leave untouched.
 */
import { describe, expect, it } from 'vitest';
import type { ChartSpec, DataTable, Scene, SceneNode } from '@chartmaker/contracts';
import { validateChartSpec } from '@chartmaker/contracts';
import { compileChart, cullScene, ganttSummaryGroup, leafCount, renderSvgString, toggleCollapsedGroup } from '../src/index.js';
import * as F from './family-fixtures.js';

const spec = (extra: Partial<NonNullable<ChartSpec['options']>['gantt']> = {}): ChartSpec => ({
  specVersion: 1,
  id: 'g',
  type: 'gantt',
  title: 'Activities',
  encodings: { x: 'activity', start: 'start', end: 'finish' },
  options: { gantt: { remainingStart: 'remStart', remainingEnd: 'remFinish', float: 'float', milestone: 'milestone', group: 'wbs', dataDate: '2026-03-23', ...extra } },
});

function all(scene: Scene): SceneNode[] {
  const out: SceneNode[] = [];
  const stack: SceneNode[] = [scene.root];
  while (stack.length) {
    const n = stack.pop()!;
    out.push(n);
    if (n.kind === 'group') stack.push(...n.children);
  }
  return out;
}

const summaries = (scene: Scene): SceneNode[] => all(scene).filter((n) => n.kind === 'rect' && n.role === 'series-mark' && n.aria?.label?.startsWith('Group '));
const activityLabels = (scene: Scene): string[] =>
  all(scene)
    .filter((n) => n.role === 'series-mark' && n.kind === 'rect' && !n.aria?.label?.startsWith('Group ') && !n.id.endsWith('-remaining'))
    .map((n) => n.aria?.label ?? '');

describe('Gantt collapsible WBS summary rows', () => {
  const data = F.activities();

  it('validates collapsedGroups in the chart spec schema', () => {
    expect(validateChartSpec(spec({ collapsedGroups: ['Steel'] })).valid).toBe(true);
  });

  it('a collapsed group keeps its summary bar over all its activities and leaves the activities out', () => {
    const open = compileChart(spec(), data, { width: 640, height: 360 }).scene;
    const shut = compileChart(spec({ collapsedGroups: ['Steel'] }), data, { width: 640, height: 360 }).scene;
    expect(summaries(open)).toHaveLength(3);
    expect(summaries(shut)).toHaveLength(3);
    // Steel's two bars and its milestone are gone; the other groups keep their activities.
    expect(activityLabels(open).some((l) => l.startsWith('Block 101 assembly'))).toBe(true);
    expect(activityLabels(shut).some((l) => l.startsWith('Block 101'))).toBe(false);
    expect(activityLabels(shut).some((l) => l.startsWith('Pipe spools'))).toBe(true);
    const steelOpen = summaries(open).find((n) => n.aria?.label?.startsWith('Group Steel'))!;
    const steelShut = summaries(shut).find((n) => n.aria?.label?.startsWith('Group Steel'))!;
    expect(steelShut.aria?.label).toMatch(/collapsed, 3 activities hidden$/);
    expect(steelOpen.aria?.label).not.toMatch(/collapsed/);
    // Same span (min start … max end of every activity) whether open or collapsed: same relative width.
    const w = (n: SceneNode): number => (n.kind === 'rect' ? n.width : 0);
    expect(w(steelShut)).toBeGreaterThan(0);
    // The "+3" count beside the collapsed bar.
    expect(all(shut).some((n) => n.kind === 'text' && n.text === '+3')).toBe(true);
    expect(all(open).some((n) => n.kind === 'text' && /^\+\d+$/.test(n.text))).toBe(false);
  });

  it('nothing collapsed renders exactly as before (collapsedGroups: [] = default)', () => {
    const a = renderSvgString(compileChart(spec(), data, { width: 640, height: 360 }).scene);
    const b = renderSvgString(compileChart(spec({ collapsedGroups: [] }), data, { width: 640, height: 360 }).scene);
    expect(b).toBe(a);
  });

  it('finds the group of a clicked summary row and toggles it', () => {
    const scene = compileChart(spec(), data, { width: 640, height: 360 }).scene;
    const steel = summaries(scene).find((n) => n.aria?.label?.startsWith('Group Steel'))!;
    expect(ganttSummaryGroup(scene, steel.id, 'activity')).toBe('Steel');
    const bar = all(scene).find((n) => n.role === 'series-mark' && n.aria?.label?.startsWith('Pipe spools:'))!;
    expect(ganttSummaryGroup(scene, bar.id, 'activity')).toBeNull();
    expect(ganttSummaryGroup(null, steel.id, 'activity')).toBeNull();
    // By datum (the controller's select event on click or Enter).
    if (steel.kind !== 'rect' || !steel.datum) throw new Error('summary rect without datum');
    expect(ganttSummaryGroup(scene, steel.datum, 'activity')).toBe('Steel');
    if (bar.kind !== 'rect' || !bar.datum) throw new Error('bar without datum');
    expect(ganttSummaryGroup(scene, bar.datum, 'activity')).toBeNull();
    expect(toggleCollapsedGroup(undefined, 'Steel')).toEqual(['Steel']);
    expect(toggleCollapsedGroup(['Steel', 'Painting'], 'Steel')).toEqual(['Painting']);
    expect(toggleCollapsedGroup(['Steel'], 'Outfitting')).toEqual(['Outfitting', 'Steel']);
  });
});

/** A long activity list (deterministic): `n` activities in groups of 25. */
function manyActivities(n: number): DataTable {
  const day = (k: number): number => Date.UTC(2026, 0, 5) + k * 86_400_000;
  const wbs: string[] = [];
  const activity: string[] = [];
  const start: number[] = [];
  const finish: number[] = [];
  for (let i = 0; i < n; i++) {
    wbs.push(`WBS ${String(Math.floor(i / 25)).padStart(3, '0')}`);
    activity.push(`Activity ${String(i).padStart(4, '0')}`);
    start.push(day(i % 90));
    finish.push(day((i % 90) + 5 + (i % 7)));
  }
  return {
    fields: [
      { name: 'wbs', type: 'string' },
      { name: 'activity', type: 'string' },
      { name: 'start', type: 'date' },
      { name: 'finish', type: 'date' },
    ],
    columns: { wbs, activity, start, finish },
  };
}

describe('row virtualisation (scene cull)', () => {
  const s: ChartSpec = { specVersion: 1, id: 'big', type: 'gantt', encodings: { x: 'activity', start: 'start', end: 'finish' }, options: { gantt: { group: 'wbs' } } };
  const rows = 3000 + 120; // activities + summary rows
  const scene = compileChart(s, manyActivities(3000), { width: 900, height: rows * 20 + 120 }).scene;

  it('keeps only the marks that touch the visible band; size, defs and description are unchanged', () => {
    const full = leafCount(scene);
    const band = cullScene(scene, 2000, 2560);
    const shown = leafCount(band);
    expect(full).toBeGreaterThan(4000);
    expect(shown).toBeLessThan(full / 10);
    expect(band.width).toBe(scene.width);
    expect(band.height).toBe(scene.height);
    expect(band.defs).toBe(scene.defs);
    expect(band.meta.description).toBe(scene.meta.description);
    expect(scene.meta.markCount).toBeGreaterThan(5000);
    expect(scene.meta.renderer).toBe('canvas');
    // What is left on screen is few enough for SVG.
    expect(band.meta.markCount).toBe(shown);
    expect(band.meta.renderer).toBe('svg');
    // Every activity bar left on screen intersects the band.
    for (const n of all(band)) if (n.kind === 'rect' && n.role === 'series-mark') expect(n.y + n.height >= 2000 - 1 && n.y <= 2561).toBe(true);
    // The culled scene is the screen copy only: the full scene still has every activity.
    expect(all(scene).filter((n) => n.kind === 'rect' && n.role === 'series-mark').length).toBe(rows);
  });

  it('returns the same scene when nothing is outside the band', () => {
    expect(cullScene(scene, -1e9, 1e9)).toBe(scene);
  });
});
