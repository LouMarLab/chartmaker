import { beforeEach, describe, expect, it } from 'vitest';
import { act, screen } from '@testing-library/react';
import type { ChartSpec, DimTeam, FilterClause } from '@chartmaker/contracts';
import { SpecChart } from '../components/SpecChart';
import { compactNumber, fitFontPx, fitKpi, KPI_FONT_MAX, KPI_FONT_MIN } from './kpiFit';
import { scopeCaption } from './scope';
import { KpiValue } from '../components/KpiValue';
import { KpiTile } from '../components/ChartTile';
import { ChartFindingsBadge, findingsForChart } from '../components/ChartFindings';
import { loadDemo, renderUi, resetApp } from '../test/helpers';
import { useSession } from '../state/sessionStore';

const team = (code: string, department: string | null, family: string | null): DimTeam => ({
  code,
  name: code,
  nameHistory: [],
  hasNameDrift: false,
  family,
  department,
  class: null,
  isSupervisor: false,
  isDepartmentCode: code.length === 4 && /^\d+$/.test(code),
  comparableForProductivity: true,
  sources: [],
});
const TEAMS = [team('612', '6100', '61'), team('613', '6100', '61'), team('641', '6400', '64'), team('711', '7100', '71'), team('6100', '6100', '61')];

describe('KPI fitting (CM-07)', () => {
  it('compact notation keeps three significant digits', () => {
    expect(compactNumber(2478919)).toBe('2.48 M');
    expect(compactNumber(15320)).toBe('15.3 k');
    expect(compactNumber(208200)).toBe('208 k');
    expect(compactNumber(-1500)).toBe('−1.50 k');
    expect(compactNumber(512)).toBe('512');
  });
  it('fits the full value when there is room, else switches to compact', () => {
    expect(fitFontPx(9, 400, 80)).toBe(KPI_FONT_MAX);
    // A 3×2 tile body of about 106 px fits "2,478,919" at a smaller size (QA: 146 px of content at the fixed size).
    expect(fitKpi('2,478,919', '2.48 M', 106, 60)).toEqual({ text: '2,478,919', fontPx: 19, compact: false });
    // Narrower still, the full number would need < 16 px: compact notation.
    const narrow = fitKpi('2,478,919', '2.48 M', 80, 60);
    expect(narrow.compact).toBe(true);
    expect(narrow.text).toBe('2.48 M');
    expect(narrow.fontPx).toBeGreaterThanOrEqual(KPI_FONT_MIN);
    const wide = fitKpi('2,478,919', '2.48 M', 240, 60);
    expect(wide).toEqual({ text: '2,478,919', fontPx: 40, compact: false });
    expect(fitKpi('Q1 2028', null, 60, 60).compact).toBe(false);
  });
  it('renders the full value before measuring, with the exact value in the tooltip', () => {
    renderUi(<KpiValue full="2,478,919" compact="2.48 M" label="Remaining hours" />);
    expect(screen.getByText('2,478,919')).toHaveAttribute('title', 'Remaining hours: 2,478,919');
  });
});

describe('scope captions (CM-21)', () => {
  it('no team filter → All teams', () => {
    expect(scopeCaption([], TEAMS).caption).toBe('All teams');
    expect(scopeCaption([{ id: 'w', kind: 'weekRange', preset: 'all' }], TEAMS).caption).toBe('All teams');
  });
  it('a selection equal to the teams starting with 6 → 600-series teams', () => {
    const tree: FilterClause = { id: 't', kind: 'tree', tree: 'org', selections: [{ path: ['7100'], mode: 'exclude' }] };
    expect(scopeCaption([tree], TEAMS).caption).toBe('600-series teams');
    const vals: FilterClause = { id: 'v', kind: 'values', field: 'team', mode: 'include', values: ['612', '613', '641'] };
    expect(scopeCaption([vals], TEAMS).caption).toBe('600-series teams');
  });
  it('small selections are listed; other filters are noted', () => {
    const vals: FilterClause = { id: 'v', kind: 'values', field: 'team', mode: 'include', values: ['612'] };
    const hull: FilterClause = { id: 'h', kind: 'values', field: 'hull', mode: 'include', values: ['S040'] };
    const s = scopeCaption([vals, hull], TEAMS);
    expect(s.caption).toBe('Team 612 · hull is S040');
    expect(s.detail).toBe('Filters: team is 612; hull is S040');
  });
});

describe('KPI tile and tile badge', () => {
  beforeEach(() => resetApp());

  it('shows the scope of the number', async () => {
    await loadDemo(['p6-queries.xlsx']);
    renderUi(<KpiTile kpi={{ table: 'fact_assignment', label: 'Remaining hours', measure: { as: 'v', agg: 'sum', field: 'remaining' } }} filters={[]} />);
    expect(await screen.findByTestId('kpi-scope')).toHaveTextContent('All teams');
  });

  it('KPI-type template charts carry the scope caption too: rebalancing figures say 600-series teams (A-113)', async () => {
    renderUi(
      <SpecChart
        body={{ spec: { specVersion: 1, id: 'k-rem', type: 'kpi', encodings: { y: 'remainingP6' }, options: { kpi: { label: 'Remaining in P6 (hrs)', numberFormat: '#,##0' }, dataSource: { model: 'rebalance.summary' } } } as ChartSpec }}
        filters={[]}
        height={120}
        instanceId="kpi-rb"
      />,
    );
    const cap = await screen.findByTestId('kpi-scope', {}, { timeout: 10_000 });
    expect(cap).toHaveTextContent('600-series teams');
    expect(cap.getAttribute('title')).toMatch(/^600-series teams only · /);
  });

  it('KPI-type template charts on a canonical table follow the filters in effect', async () => {
    await loadDemo(['p6-queries.xlsx']);
    const team: FilterClause = { id: 'v', kind: 'values', field: 'team', mode: 'include', values: ['612'] };
    renderUi(
      <SpecChart
        body={{ spec: { specVersion: 1, id: 'k-t', type: 'kpi', encodings: { y: 'remaining' }, options: { kpi: { label: 'Remaining' }, dataSource: { table: 'fact_assignment' } } } as ChartSpec }}
        filters={[team]}
        height={120}
        instanceId="kpi-t"
      />,
    );
    expect(await screen.findByTestId('kpi-scope', {}, { timeout: 10_000 })).toHaveTextContent(/^Team 612$/);
  });

  it('a compact findings badge shows the count only, with the full accessible name', async () => {
    await loadDemo(['pva-mini.xlsx']);
    const n = findingsForChart(useSession.getState().checks!.results.flatMap((r) => r.findings), 'fact_weekly', []).length;
    await act(async () => {
      renderUi(<ChartFindingsBadge table="fact_weekly" filters={[]} title="Weekly gap" compact />);
    });
    const b = screen.getByTestId('chart-findings');
    expect(b).toHaveTextContent(new RegExp(`^${n}`));
    expect(b).toHaveAccessibleName(/^\d+ findings? for Weekly gap, highest \w+ – show findings$/);
  });
});
