/** Insights (QA CM-24): specific next steps, shared cause guidance once, honest citation of what a rule read. */
import { beforeEach, describe, expect, it } from 'vitest';
import { screen, within } from '@testing-library/react';
import type { DatasetMeta, Insight } from '@chartmaker/contracts';
import InsightsPage from './InsightsPage';
import { renderUi, resetApp } from '../test/helpers';
import { useSession } from '../state/sessionStore';

const ins = (id: string, extra: Partial<Insight>): Insight => ({
  id,
  ruleId: id.split(':')[0]!,
  severity: 'high',
  impactHours: 100,
  title: id,
  text: `${id} text`,
  numbers: {},
  thresholds: {},
  nextStep: `${id} next step`,
  sourceCheckIds: [],
  ...extra,
});

describe('Insights page', () => {
  beforeEach(() => {
    resetApp();
    useSession.setState({
      datasets: [{ id: 'd', name: 'd', kind: 'rebalancing-workbook', fileName: 'd.xlsx', uploadedAt: '2026-12-02T00:00:00Z', rowCounts: {} } as unknown as DatasetMeta],
      checks: {
        results: [],
        ratings: {},
        badges: {},
        durationMs: 0,
        insights: [
          ins('INS-BOTTLENECK:67', { derivedFrom: 'the rebalancing model’s Bottlenecks table (Rebalancing page)', cause: 'Not enough capacity', impactHours: 300 }),
          ins('INS-RATE-NEEDED:671', { sourceCheckIds: ['P6-21'], cause: 'Not enough capacity', impactHours: 200 }),
          ins('INS-RATE-NEEDED:698', { sourceCheckIds: ['P6-21'], cause: 'Not enough capacity' }),
        ],
      },
    });
  });

  it('shows each next step on its card and the shared guidance once per cause; cites the model, not RB-08', () => {
    renderUi(<InsightsPage />);
    const cards = screen.getAllByRole('listitem');
    expect(cards).toHaveLength(3);
    expect(cards[0]).toHaveTextContent('Rule INS-BOTTLENECK from the rebalancing model’s Bottlenecks table');
    expect(cards[0]).not.toHaveTextContent('RB-08');
    expect(cards[1]).toHaveTextContent('Next step: INS-RATE-NEEDED:671 next step');
    expect(cards[1]).toHaveTextContent('Rule INS-RATE-NEEDED from P6-21');
    const guidance = screen.getByTestId('cause-guidance');
    expect(within(guidance).getAllByText('Not enough capacity')).toHaveLength(1);
    expect(guidance).toHaveTextContent('Confirm: Compare the current roster');
    // The long confirm/fix/prevent text is not repeated on the cards.
    for (const c of cards) expect(c).not.toHaveTextContent('Compare the current roster');
  });
});
