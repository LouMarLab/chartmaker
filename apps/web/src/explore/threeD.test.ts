/**
 * True 3-D chart types in Explore (ADR-0006): the chart picker lists them in their own group, the builder maps them
 * to the engine plugins one to one and pies get the part-of-whole defaults.
 */
import { describe, expect, it } from 'vitest';
import { CHART_TYPES, chartTypeGroups, effectiveHideEmpty, effectiveTopN, emptySpec, type BuilderSpec } from './model';
import { fromChartSpec, toChartSpec } from './chartSpec';

const THREE_D = ['column3d', 'bar3d', 'line3d', 'area3d', 'pie3d', 'doughnut3d'];
const wells = (w: Partial<BuilderSpec['wells']>): BuilderSpec['wells'] => ({ ...emptySpec().wells, ...w });

describe('3-D chart types in the picker', () => {
  it('lists every 3-D type once, in a "3-D charts" group', () => {
    const groups = chartTypeGroups();
    expect(groups.find((g) => g.label === '3-D charts')?.types.map((t) => t.id)).toEqual(THREE_D);
    expect(CHART_TYPES.find((t) => t.id === 'column3d')?.name).toBe('3-D column');
    const listed = groups.flatMap((g) => g.types.map((t) => t.id));
    expect(listed.filter((id) => THREE_D.includes(id))).toEqual(THREE_D);
  });

  it('builds engine specs of the 3-D types and reads them back', () => {
    const base = { ...emptySpec('fact_assignment'), wells: wells({ x: ['team'], y: ['remaining'] }) };
    for (const type of THREE_D) {
      const spec = toChartSpec({ ...base, chartType: type });
      expect(spec.type).toBe(type);
      expect(fromChartSpec(spec)?.chartType).toBe(type);
    }
  });

  it('gives 3-D pies and doughnuts the part-of-whole defaults (Top 15 + Other, hide empty)', () => {
    expect(effectiveTopN({ ...emptySpec(), chartType: 'pie3d' }).n).toBe(15);
    expect(effectiveHideEmpty({ ...emptySpec(), chartType: 'doughnut3d' })).toBe(true);
    expect(effectiveTopN({ ...emptySpec(), chartType: 'column3d' }).n).toBe(0);
  });
});
