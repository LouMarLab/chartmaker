/**
 * Shared bits of the PvA checks: labels, filters and the empty-scope result.
 *
 * @packageDocumentation
 */
import type { CheckDefinition, CheckResult, FilterClause } from '@chartmaker/contracts';
import type { CheckContext } from '../types';
import { titleName } from '../util/bundles';
import { notEnoughData, valuesClause } from '../util/result';
import type { Workstream } from './model';

/** `618 E/R & Machinery Final Outfitting`. */
export function wsLabel(ws: Pick<Workstream, 'code' | 'title'>): string {
  return `${ws.code} ${titleName(ws.title, ws.code)}`;
}

/** Filter isolating a workstream. */
export function wsFilter(ws: Pick<Workstream, 'sheet' | 'code'>): FilterClause[] {
  return [valuesClause('teamSheet', [ws.sheet]), valuesClause('team', [ws.code])];
}

/** Filter isolating a sheet. */
export function sheetFilter(sheet: string): FilterClause[] {
  return [valuesClause('teamSheet', [sheet])];
}

/** Filter isolating a hull. */
export function hullFilter(hull: string): FilterClause[] {
  return [valuesClause('hull', [hull])];
}

/** `not-enough-data` for checks without PvA team-sheet data. */
export function noPva(def: CheckDefinition, ctx: CheckContext): CheckResult {
  return notEnoughData(
    def,
    ctx.thresholds,
    'no Planned vs Actual team-sheet rows in the current scope',
  );
}

/** `not-enough-data` for checks without rated workstreams. */
export function noWorkstreams(def: CheckDefinition, ctx: CheckContext, ids: string[]): CheckResult {
  return notEnoughData(
    def,
    ctx.thresholds,
    'no workstream with Planned/Actual slots in the current filter',
    ids,
  );
}
