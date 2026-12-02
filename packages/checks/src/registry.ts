/**
 * The check library: every implementation in catalogue order (docs/CHECKS.md, `CHECK_IDS`).
 *
 * @packageDocumentation
 */
import type { CheckDefinition } from '@chartmaker/contracts';
import { CHECK_IDS } from '@chartmaker/contracts';
import { PVA16, PVA26, PVA29, PVA37 } from './pva/coverage';
import { PVA01, PVA02, PVA05, PVA22, PVA23 } from './pva/ratio';
import {
  PVA03,
  PVA04,
  PVA06,
  PVA07,
  PVA08,
  PVA09,
  PVA10,
  PVA11,
  PVA12,
  PVA13,
} from './pva/review-checks';
import {
  PVA14,
  PVA15,
  PVA17,
  PVA24,
  PVA27,
  PVA28,
  PVA30,
  PVA31,
  PVA32,
  PVA33,
  PVA38,
} from './pva/structure';
import { PVA18, PVA19, PVA20, PVA21, PVA25, PVA34, PVA35, PVA36 } from './psr';
import {
  P601,
  P602,
  P603,
  P604,
  P605,
  P606,
  P607,
  P608,
  P609,
  P610,
  P611,
  P612,
  P613,
  P614,
  P615,
  P616,
  P617,
  P618,
  P619,
  P620,
  P621,
  P622,
  P623,
  P624,
  P625,
  P629,
  P630,
  P631,
} from './p6/assignments';
import { P626, P627, P628 } from './p6/diff';
import { H01, H02, H03, H04, H05, H06, H07, H08, H09, H10, H11, H12, H13, H14 } from './history';
import { RB_CHECKS } from './rebalance';
import { X01, X02, X03, X04, X05, X06, X07 } from './cross';
import type { CheckImplementation } from './types';

const ALL: CheckImplementation[] = [
  PVA01,
  PVA02,
  PVA03,
  PVA04,
  PVA05,
  PVA06,
  PVA07,
  PVA08,
  PVA09,
  PVA10,
  PVA11,
  PVA12,
  PVA13,
  PVA14,
  PVA15,
  PVA16,
  PVA17,
  PVA18,
  PVA19,
  PVA20,
  PVA21,
  PVA22,
  PVA23,
  PVA24,
  PVA25,
  PVA26,
  PVA27,
  PVA28,
  PVA29,
  PVA30,
  PVA31,
  PVA32,
  PVA33,
  PVA34,
  PVA35,
  PVA36,
  PVA37,
  PVA38,
  P601,
  P602,
  P603,
  P604,
  P605,
  P606,
  P607,
  P608,
  P609,
  P610,
  P611,
  P612,
  P613,
  P614,
  P615,
  P616,
  P617,
  P618,
  P619,
  P620,
  P621,
  P622,
  P623,
  P624,
  P625,
  P626,
  P627,
  P628,
  P629,
  P630,
  P631,
  H01,
  H02,
  H03,
  H04,
  H05,
  H06,
  H07,
  H08,
  H09,
  H10,
  H11,
  H12,
  H13,
  H14,
  ...RB_CHECKS,
  X01,
  X02,
  X03,
  X04,
  X05,
  X06,
  X07,
];

const BY_ID = new Map(ALL.map((c) => [c.definition.id, c]));

/** Every check implementation, in catalogue order (`CHECK_IDS`). */
export const CHECKS: readonly CheckImplementation[] = CHECK_IDS.map((id) => {
  const c = BY_ID.get(id);
  if (!c) throw new Error(`check ${id} is catalogued but not implemented`);
  return c;
});

/** Every check definition, in catalogue order. */
export const CHECK_DEFINITIONS: readonly CheckDefinition[] = CHECKS.map((c) => c.definition);

/** Implementation of a check id (`undefined` for an unknown id). */
export function getCheck(id: string): CheckImplementation | undefined {
  return BY_ID.get(id);
}
