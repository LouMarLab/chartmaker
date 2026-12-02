/**
 * QA 2026-12-02 leftovers, stream E: chart-type gating by dataset capability and wells (QA improvement 3).
 */
import { describe, expect, it } from 'vitest';
import { FIELD_CATALOGUE, type CanonicalTableName, type FieldDef } from '@chartmaker/contracts';
import { CHART_TYPES, UNAVAILABLE_TYPES, emptySpec, typeNeeds, typeUnavailableReason, wellsShortfall, type BuilderSpec } from './model';

const on = (t: CanonicalTableName): FieldDef[] => FIELD_CATALOGUE.filter((f) => f.tables.includes(t));
const asg = on('fact_assignment');
const field = (name: string, role: 'measure' | 'dimension', type: FieldDef['type'] = role === 'measure' ? 'number' : 'string'): FieldDef => ({
  name,
  label: name,
  role,
  type,
  defaultAgg: role === 'measure' ? 'sum' : 'none',
  tables: ['fact_history'],
  synonyms: [],
});
const spec = (chartType: string, wells: Partial<BuilderSpec['wells']>): BuilderSpec => {
  const b = emptySpec('fact_assignment');
  return { ...b, chartType, wells: { ...b.wells, ...wells } };
};

describe('chart-type gating (QA improvement 3)', () => {
  it('never disables a type the dataset can draw: every gallery type is enabled on each canonical table', () => {
    for (const t of ['fact_weekly', 'fact_psr', 'fact_assignment', 'fact_history'] as const) {
      const disabled = CHART_TYPES.filter((c) => typeUnavailableReason(c.id, on(t)) !== null).map((c) => c.id);
      expect(disabled, t).toEqual([]);
    }
  });

  it('disables what a thin dataset cannot draw, with the "needs …" reason', () => {
    const thin = [field('team', 'dimension'), field('actual', 'measure')];
    expect(typeUnavailableReason('scatter', thin)).toBe('needs two numeric measures');
    expect(typeUnavailableReason('bubble', thin)).toBe('needs three numeric measures');
    expect(typeUnavailableReason('shadedGap', thin)).toBe('needs two numeric measures');
    expect(typeUnavailableReason('heatmap', thin)).toBe('needs two category fields');
    expect(typeUnavailableReason('calendarHeatmap', thin)).toBe('needs a date field');
    // What one measure and one category can draw stays enabled.
    for (const id of ['column', 'bar', 'line', 'pie', 'donut', 'table', 'kpi', 'waterfall']) expect(typeUnavailableReason(id, thin), id).toBeNull();
    expect(typeUnavailableReason('table', [])).toBeNull();
  });

  it('lists the types Explore cannot draw at all as disabled entries with their reason', () => {
    expect(UNAVAILABLE_TYPES.map((t) => t.id)).toEqual(['gantt', 'stock', 'treemap', 'sunburst', 'map']);
    expect(typeUnavailableReason('gantt', asg)).toBe('needs start and finish date wells, which Explore does not have yet');
    expect(typeUnavailableReason('gantt', [field('team', 'dimension')])).toBe('needs start and finish dates per task');
    expect(typeUnavailableReason('map', asg)).toMatch(/^not available/);
    expect(CHART_TYPES.some((t) => UNAVAILABLE_TYPES.some((u) => u.id === t.id))).toBe(false);
  });

  it('reads the well requirements from the engine plugins', () => {
    expect(typeNeeds('scatter')).toEqual({ y: 1, size: false, x: 'numeric', series: false });
    expect(typeNeeds('shadedGap')).toEqual({ y: 2, size: false, x: 'any', series: false });
    expect(typeNeeds('donut')).toMatchObject({ y: 1, x: 'any' });
    expect(typeNeeds('heatmap')).toMatchObject({ series: true });
  });

  it('names what the wells still lack for the chosen type', () => {
    expect(wellsShortfall(spec('scatter', { x: ['team'], y: ['remaining'] }), asg)).toBe('X axis – a numeric measure');
    expect(wellsShortfall(spec('scatter', { x: ['budget'], y: ['remaining'] }), asg)).toBeNull();
    expect(wellsShortfall(spec('bubble', { x: ['budget'], y: ['remaining'] }), asg)).toBe('Size – a measure');
    expect(wellsShortfall(spec('shadedGap', { x: ['isoWeek'], y: ['remaining'] }), asg)).toBe('Y values – one more measure');
    expect(wellsShortfall(spec('heatmap', { x: ['team'], y: ['remaining'] }), asg)).toBe('Series – a category field');
    expect(wellsShortfall(spec('column', {}), asg)).toBe('X axis – a field; Y values – a measure');
    expect(wellsShortfall(spec('table', {}), asg)).toBeNull();
    expect(wellsShortfall(spec('kpi', { y: ['remaining'] }), asg)).toBeNull();
  });
});
