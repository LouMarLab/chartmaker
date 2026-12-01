/** "Show me": opens Explore with the finding's chart preset and its filter pinned to the chart. */
import type { ShowMe } from '@chartmaker/contracts';
import { useFilterStore } from '../filters/filterStore';
import { useRouter } from '../router/router';
import { EXPLORE_CHART_ID } from '../explore/builderStore';
import { useSession } from '../state/sessionStore';

export function showMe(s: ShowMe): void {
  useFilterStore.getState().pinToChart(EXPLORE_CHART_ID, s.filter, 'merge');
  if (s.datasetId) void useSession.getState().setActive(s.datasetId);
  useRouter.getState().navigate('/explore', { preset: s.chartPresetId });
}
