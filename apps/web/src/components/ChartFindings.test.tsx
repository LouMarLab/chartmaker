/** Check badges on charts (m2). */
import { beforeEach, describe, expect, it } from 'vitest';
import { fireEvent, screen } from '@testing-library/react';
import type { Finding } from '@chartmaker/contracts';
import { ChartFindingsBadge, findingsForChart, highest } from './ChartFindings';
import { loadDemo, renderUi, resetApp } from '../test/helpers';
import { useSession } from '../state/sessionStore';
import { useRouter } from '../router/router';

const f = (checkId: string, key: string, severity: Finding['severity'], kind: Finding['entity']['kind'] = 'team', filterTeam?: string): Finding =>
  ({
    id: `${checkId}:${key}`,
    checkId,
    entity: { kind, key },
    severity,
    message: '',
    values: {},
    thresholdsUsed: {},
    sourceRefs: [],
    showMe: { chartPresetId: 'x', filter: filterTeam ? [{ id: 'v', kind: 'values', field: 'team', mode: 'include', values: [filterTeam] }] : [] },
  }) as Finding;

describe('chart findings', () => {
  const all = [f('PVA-01', '612', 'review'), f('PVA-04', '618', 'high'), f('P6-03', '612', 'info'), f('PVA-12', '610:612', 'info', 'workstream', '612'), f('H-01', 'x', 'review', 'project')];

  it('scopes findings by the chart table and its team filters', () => {
    expect(findingsForChart(all, 'fact_weekly', []).map((x) => x.checkId)).toEqual(['PVA-01', 'PVA-04', 'PVA-12']);
    expect(findingsForChart(all, 'fact_assignment', []).map((x) => x.checkId)).toEqual(['P6-03']);
    expect(findingsForChart(all, 'fact_history', []).map((x) => x.checkId)).toEqual(['H-01']);
    const team612 = [{ id: 't', kind: 'values' as const, field: 'team', mode: 'include' as const, values: ['612'] }];
    expect(findingsForChart(all, 'fact_weekly', team612).map((x) => x.checkId)).toEqual(['PVA-01', 'PVA-12']);
    const tree = [{ id: 'o', kind: 'tree' as const, tree: 'org' as const, selections: [{ path: ['6100', '61', '618'] }] }];
    expect(findingsForChart(all, 'fact_weekly', tree).map((x) => x.checkId)).toEqual(['PVA-04']);
    expect(highest(all)).toBe('high');
    expect(highest([])).toBeNull();
  });

  it('says "Checks not run" instead of nothing when the checks for the chart’s table did not run (CM-03)', () => {
    resetApp();
    const notRun = (checkId: string) => ({ checkId, datasetIds: [], status: 'not-enough-data' as const, severity: 'ok' as const, counts: {}, hoursInvolved: 0, findings: [], thresholdsUsed: {}, notRunReason: 'no PSR rows' });
    useSession.setState({ checks: { results: [notRun('PVA-01'), notRun('PVA-02')], insights: [], ratings: {}, badges: {}, durationMs: 0 } });
    renderUi(<ChartFindingsBadge table="fact_weekly" filters={[]} title="T" />);
    expect(screen.getByTestId('chart-findings-not-run')).toHaveTextContent('Checks not run');
  });

  describe('badge', () => {
    beforeEach(async () => {
      resetApp();
      await loadDemo(['pva-mini.xlsx']);
    });

    it('shows the count and opens the register filtered to the chart', () => {
      const n = findingsForChart(useSession.getState().checks!.results.flatMap((r) => r.findings), 'fact_weekly', []).length;
      expect(n).toBeGreaterThan(0);
      renderUi(<ChartFindingsBadge table="fact_weekly" filters={[]} title="Weekly gap" />);
      const b = screen.getByTestId('chart-findings');
      expect(b).toHaveAccessibleName(/^\d+ findings?\s*for Weekly gap, highest \w+ – show findings$/);
      expect(b).toHaveTextContent(`${n} finding`);
      fireEvent.click(b);
      expect(useRouter.getState().path).toBe('/checks');
      expect(useRouter.getState().params.group).toBe('PVA');
    });

    it('renders nothing without findings in scope', () => {
      const { container } = renderUi(<ChartFindingsBadge table="fact_history" filters={[]} title="History" />);
      expect(container.querySelector('[data-testid="chart-findings"]')).toBeNull();
    });
  });
});
