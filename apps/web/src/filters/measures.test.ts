import { describe, expect, it } from 'vitest';
import type { ChartSpec } from '@chartmaker/contracts';
import { applyMeasureSelection, applyMeasureSelectionToSpec, describeMeasureSelection, isMeasureAgnostic, measureSelectionFor } from './measures';
import { presetSpec } from '../integration/charts';
import { emptyFilterState } from './model';
import { emptySpec } from '../explore/model';

describe('measure selection (M3)', () => {
  const gap = presetSpec('pva.shadedGap.weekly');

  it('drives measure-agnostic builder charts only', () => {
    expect(isMeasureAgnostic(gap)).toBe(true);
    expect(isMeasureAgnostic(presetSpec('p6.growth.bar'))).toBe(false);
    expect(isMeasureAgnostic({ ...gap, window: { kind: 'ratio', numerator: 'planned', denominator: 'actual' } })).toBe(false);
    expect(isMeasureAgnostic(emptySpec())).toBe(false);
    const p6 = presetSpec('p6.growth.bar');
    expect(applyMeasureSelection(p6, { measures: ['gap'] })).toBe(p6);
  });

  it('draws the ticked measures in order, cumulative when asked, and degrades the shaded gap to lines', () => {
    expect(applyMeasureSelection(gap, undefined)).toBe(gap);
    expect(applyMeasureSelection(gap, { measures: [] })).toBe(gap);
    const all = applyMeasureSelection(gap, { measures: ['ratio', 'gap', 'actual', 'planned'], cumulative: true });
    expect(all.wells.y).toEqual(['planned', 'actual', 'gap', 'ratio']);
    expect(all.window).toEqual({ kind: 'cumulative' });
    expect(all.chartType).toBe('shadedGap');
    const one = applyMeasureSelection(gap, { measures: ['actual'] });
    expect(one.chartType).toBe('line');
    expect(one.wells.y).toEqual(['actual']);
    expect(one.window).toEqual(gap.window);
    expect(describeMeasureSelection({ measures: ['actual', 'planned'], cumulative: true })).toBe('Planned, Actual (cumulative)');
  });

  it('uses a chart-pinned selection before the global one', () => {
    const st = emptyFilterState();
    st.global.measures = { measures: ['planned'] };
    st.pinned['c1'] = { mode: 'merge', clauses: [], measures: { measures: ['gap'] } };
    expect(measureSelectionFor(st, 'c1')).toEqual({ measures: ['gap'] });
    expect(measureSelectionFor(st, 'c2')).toEqual({ measures: ['planned'] });
    expect(measureSelectionFor(st)).toEqual({ measures: ['planned'] });
  });

  it('applies to weekly PvA template charts (Y and running totals)', () => {
    const line: ChartSpec = { specVersion: 1, id: 't', type: 'line', encodings: { x: 'isoWeek', y: ['planned', 'actual'] }, options: { dataSource: { table: 'fact_weekly' } } };
    const out = applyMeasureSelectionToSpec(line, { measures: ['gap'], cumulative: true });
    expect(out.encodings.y).toBe('gap');
    expect(out.transforms).toEqual([{ type: 'cumulative', field: 'gap', orderBy: 'isoWeek' }]);
    const sg = applyMeasureSelectionToSpec({ ...line, type: 'shadedGap' }, { measures: ['planned'], cumulative: true });
    expect(sg.encodings.y).toEqual(['planned', 'actual']);
    expect(sg.transforms?.map((t) => t.type)).toEqual(['cumulative', 'cumulative']);
    const p6: ChartSpec = { ...line, options: { dataSource: { table: 'fact_assignment' } } };
    expect(applyMeasureSelectionToSpec(p6, { measures: ['gap'] })).toBe(p6);
  });
});
