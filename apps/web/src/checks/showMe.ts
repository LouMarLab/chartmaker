/**
 * "Show me": opens Explore with the finding's chart preset (`checks/showMePresets.ts`) above the builder, the
 * finding's filter pinned to the Explore chart and, for check-scoped presets, the finding's check.
 */
import type { ShowMe } from '@chartmaker/contracts';
import { useFilterStore } from '../filters/filterStore';
import { useRouter } from '../router/router';
import { EXPLORE_CHART_ID } from '../explore/builderStore';
import { useSession } from '../state/sessionStore';

/** Opens the "Show me" view of a finding or insight (`checkId` = the check it came from). */
export function showMe(s: ShowMe, checkId?: string): void {
  useFilterStore.getState().pinToChart(EXPLORE_CHART_ID, s.filter, 'merge');
  if (s.datasetId) void useSession.getState().setActive(s.datasetId);
  useRouter.getState().navigate('/explore', { preset: s.chartPresetId, check: checkId });
}
