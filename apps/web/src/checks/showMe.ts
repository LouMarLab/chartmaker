/**
 * "Show me": opens Explore with the finding's chart preset (`checks/showMePresets.ts`) above the builder, the
 * finding's filter pinned to the Explore chart and, for check-scoped presets, the finding's check.
 */
import { create } from 'zustand';
import type { FilterClause, ShowMe } from '@chartmaker/contracts';
import { useFilterStore } from '../filters/filterStore';
import { useRouter } from '../router/router';
import { EXPLORE_CHART_ID } from '../explore/builderStore';
import { useSession } from '../state/sessionStore';

/**
 * The two datasets a comparison finding names (X-07's `dataset` clause: A then B). Kept here for the Show me panel
 * instead of being pinned to the Explore chart, where a filter on two other datasets would empty the chart.
 */
export const useShowMeContext = create<{ pair: [string, string] | null }>(() => ({ pair: null }));

const isDatasetPair = (c: FilterClause): boolean => c.kind === 'values' && c.field === 'dataset' && c.values.length === 2;

/** Opens the "Show me" view of a finding or insight (`checkId` = the check it came from). */
export function showMe(s: ShowMe, checkId?: string): void {
  const pair = s.filter.find(isDatasetPair);
  useShowMeContext.setState({ pair: pair && pair.kind === 'values' ? [String(pair.values[0]), String(pair.values[1])] : null });
  useFilterStore.getState().pinToChart(
    EXPLORE_CHART_ID,
    s.filter.filter((c) => !isDatasetPair(c)),
    'merge',
  );
  if (s.datasetId) void useSession.getState().setActive(s.datasetId);
  useRouter.getState().navigate('/explore', { preset: s.chartPresetId, check: checkId });
}
