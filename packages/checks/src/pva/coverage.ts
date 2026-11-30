/**
 * Coverage checks of the PvA team sheets, also against their PSR: PVA-16, 26, 29, 37.
 *
 * @packageDocumentation
 */
import type { DatasetBundle, FactPsr, FactWeekly, Finding, SourceRef } from '@chartmaker/contracts';
import { defineCheck, SHARED, sev, th } from '../define';
import type { CheckContext } from '../types';
import { ids, psrBundles, psrRows, pvaBundles, teamSheetRows, titleName } from '../util/bundles';
import { fmtHours } from '../util/format';
import { makeFinding, makeResult, notEnoughData, numT, valuesClause } from '../util/result';
import { compareCodes } from '../util/stats';
import { hullFilter, noPva, wsFilter } from './common';
import { psrCodeIndex } from './model';

function present(r: FactWeekly): boolean {
  return !r.isBlankPlanned || !r.isBlankActual;
}

/** PSR rows paired with a PvA bundle: its own PSR, else every PSR dataset in scope. */
function psrFor(ctx: CheckContext, b: DatasetBundle): FactPsr[] {
  const own = psrRows(b);
  return own.length > 0 ? own : psrBundles(ctx).flatMap((x) => psrRows(x));
}

/** PVA-16 Early stop / late start per hull. */
export const PVA16 = defineCheck(
  {
    id: 'PVA-16',
    name: 'Early stop / late start per hull',
    datasets: ['pva-workbook', 'psr-raw'],
    description:
      'First and last reported week per hull and S-code row; rows that stop early or start late.',
    logic:
      'First and last report week with a non-blank value per hull (and per S-code row); flag hulls whose last week ' +
      'is at least {minWeeksBeforeEnd} weeks before the dataset’s last report week ("closure or reporting cutoff?") ' +
      'and hulls that start after the first report week.',
    thresholds: [th('minWeeksBeforeEnd', 'Weeks before the end', 4, 'weeks', { min: 1, max: 52 })],
    severityRules: [sev('info', 'early stop or late start')],
    entity: 'hull',
    showMeChartPresetId: 'pva.coverage.heatmap',
  },
  (ctx, def) => {
    const t = ctx.thresholds;
    const bundles = pvaBundles(ctx);
    if (bundles.length === 0) return noPva(def, ctx);
    const minWeeks = numT(t, 'minWeeksBeforeEnd', 4);
    const findings: Finding[] = [];
    let rowsEarly = 0;
    let rowsLate = 0;
    for (const b of bundles) {
      const rows = teamSheetRows(b).filter(present);
      if (rows.length === 0) continue;
      const first = Math.min(...rows.map((r) => r.reportIndex));
      const last = Math.max(...rows.map((r) => r.reportIndex));
      const span = (list: FactWeekly[]): [number, number] => [
        Math.min(...list.map((r) => r.reportIndex)),
        Math.max(...list.map((r) => r.reportIndex)),
      ];
      const byRow = new Map<string, FactWeekly[]>();
      for (const r of rows) {
        const k = `${r.teamSheet}|${r.team}|${r.hull}`;
        byRow.set(k, [...(byRow.get(k) ?? []), r]);
      }
      for (const list of byRow.values()) {
        const [f, l] = span(list);
        if (last - l >= minWeeks) rowsEarly++;
        if (f > first) rowsLate++;
      }
      const byHull = new Map<string, FactWeekly[]>();
      for (const r of rows) byHull.set(r.hull, [...(byHull.get(r.hull) ?? []), r]);
      for (const [hull, list] of [...byHull.entries()].sort((a, c) => compareCodes(a[0], c[0]))) {
        const [f, l] = span(list);
        const early = last - l >= minWeeks;
        const late = f > first;
        if (!early && !late) continue;
        const parts: string[] = [];
        if (early)
          parts.push(
            `stops at report ${l} while the data runs to ${last} – closure or reporting cutoff?`,
          );
        if (late) parts.push(`starts at report ${f} (data from ${first})`);
        findings.push(
          makeFinding(def, t, {
            key: `${hull}`,
            label: hull,
            datasetId: b.meta.id,
            severity: 'info',
            message: `${hull} rows run ${f}–${l}: ${parts.join('; ')}.`,
            values: { first: f, last: l, datasetFirst: first, datasetLast: last },
            filter: hullFilter(hull),
          }),
        );
      }
    }
    return makeResult(def, t, findings, {
      datasetIds: ids(bundles),
      counts: { rowsStoppingEarly: rowsEarly, rowsStartingLate: rowsLate },
    });
  },
);

/** Production codes compared between sources: 3-digit 6xx (not 60x, not supervisors 6x0) and 7xx. */
export function isProductionCode(code: string): boolean {
  return /^6[1-9][1-9]$/.test(code) || /^7\d\d$/.test(code);
}

/** PVA-26 Teams present in one hull/source only. */
export const PVA26 = defineCheck(
  {
    id: 'PVA-26',
    name: 'Teams present in one hull/source only',
    datasets: ['pva-workbook', 'psr-raw'],
    description: 'Production codes on the team sheets but not in the PSR, and vice versa.',
    logic:
      'Production codes (6xx without 60x and supervisors 6x0, and 7xx) present on team sheets but not in the PSR Code ' +
      'rows and vice versa; codes present for some PSR ships but not others are counted.',
    thresholds: [],
    severityRules: [sev('info', 'each code in one source only')],
    entity: 'team',
    showMeChartPresetId: 'pva.coverage.heatmap',
  },
  (ctx, def) => {
    const t = ctx.thresholds;
    const bundles = pvaBundles(ctx);
    if (bundles.length === 0) return noPva(def, ctx);
    const findings: Finding[] = [];
    let partialShips = 0;
    let evaluated = false;
    for (const b of bundles) {
      const psr = psrFor(ctx, b).filter((r) => r.level === 'Code' && r.code !== null);
      if (psr.length === 0) continue;
      evaluated = true;
      const sheetCodes = new Map<string, string>();
      for (const r of teamSheetRows(b))
        if (!sheetCodes.has(r.team)) sheetCodes.set(r.team, r.teamSheet ?? '');
      const psrCodes = new Set(psr.map((r) => r.code!));
      for (const [code, sheet] of [...sheetCodes.entries()].sort((a, c) =>
        compareCodes(a[0], c[0]),
      )) {
        if (psrCodes.has(code) || !isProductionCode(code)) continue;
        findings.push(
          makeFinding(def, t, {
            key: `sheet-only:${code}`,
            label: code,
            datasetId: b.meta.id,
            severity: 'info',
            message: `${code} (sheet ${sheet}) is on the team sheets but has no PSR Code row.`,
            values: { code, sheet, source: 'team sheets only' },
            filter: wsFilter({ sheet, code }),
          }),
        );
      }
      for (const code of [...psrCodes].sort(compareCodes)) {
        if (sheetCodes.has(code) || !isProductionCode(code)) continue;
        findings.push(
          makeFinding(def, t, {
            key: `psr-only:${code}`,
            label: code,
            datasetId: b.meta.id,
            severity: 'info',
            message: `${code} has PSR Code rows but no block on the team sheets.`,
            values: { code, source: 'PSR only' },
            filter: [valuesClause('team', [code])],
          }),
        );
      }
      const ships = new Set(psr.filter((r) => !r.isAllShips).map((r) => r.ship));
      const shipsByCode = new Map<string, Set<string>>();
      for (const r of psr)
        if (!r.isAllShips)
          shipsByCode.set(r.code!, (shipsByCode.get(r.code!) ?? new Set()).add(r.ship));
      for (const s of shipsByCode.values()) if (s.size < ships.size) partialShips++;
    }
    if (!evaluated)
      return notEnoughData(
        def,
        t,
        'no PSR Code rows to compare the team sheets with',
        ids(bundles),
      );
    return makeResult(def, t, findings, {
      datasetIds: ids(bundles),
      counts: { codesOnSomeShipsOnly: partialShips },
    });
  },
);

/** PVA-29 Team-sheet cells vs PSR Code rows. */
export const PVA29 = defineCheck(
  {
    id: 'PVA-29',
    name: 'Team-sheet cells vs PSR Code rows',
    datasets: ['pva-workbook', 'psr-raw'],
    description:
      'Every S-code cell joined to its PSR Code row: Planned vs Period Progress, Actual vs Period Actual.',
    logic:
      'Join each numeric S-code cell by (report week from the label, hull, code) to the PSR Code row; |cell − PSR| > ' +
      '{tolerance} h is a mismatch (High); zero cells with no PSR value are counted (Info); codes absent from the ' +
      'PSR are counted.',
    thresholds: [SHARED.tolerance(0.5)],
    severityRules: [sev('high', 'value mismatch'), sev('info', 'zero cells without a PSR row')],
    entity: 'workstream',
    showMeChartPresetId: 'quality.register',
  },
  (ctx, def) => {
    const t = ctx.thresholds;
    const bundles = pvaBundles(ctx);
    if (bundles.length === 0) return noPva(def, ctx);
    const tol = numT(t, 'tolerance', 0.5);
    const findings: Finding[] = [];
    const counts = {
      plannedMatches: 0,
      actualMatches: 0,
      mismatches: 0,
      plannedZeroNoPsr: 0,
      actualZeroNoPsr: 0,
      codesAbsent: 0,
    };
    let evaluated = false;
    for (const b of bundles) {
      const psr = psrFor(ctx, b);
      if (psr.length === 0) continue;
      evaluated = true;
      const idx = psrCodeIndex(psr);
      const psrCodes = new Set(psr.filter((r) => r.level === 'Code').map((r) => r.code));
      const byWs = new Map<
        string,
        {
          sheet: string;
          code: string;
          title: string;
          bad: string[];
          refs: SourceRef[];
          zeros: number;
          zeroRefs: SourceRef[];
        }
      >();
      for (const r of teamSheetRows(b)) {
        const k = `${r.teamSheet}|${r.team}`;
        let w = byWs.get(k);
        if (!w) {
          w = {
            sheet: r.teamSheet ?? '',
            code: r.team,
            title: r.workstream,
            bad: [],
            refs: [],
            zeros: 0,
            zeroRefs: [],
          };
          byWs.set(k, w);
        }
        const p = idx.get(`${r.reportIndex}|${r.hull}|${r.team}`);
        const pairs: [string, number | null, number | null | undefined, 'planned' | 'actual'][] = [
          ['Planned', r.planned, p?.periodProgress, 'planned'],
          ['Actual', r.actual, p?.periodActual, 'actual'],
        ];
        for (const [name, cell, ref, which] of pairs) {
          if (cell === null) continue;
          if (ref === undefined || ref === null) {
            if (cell === 0) {
              if (which === 'planned') counts.plannedZeroNoPsr++;
              else counts.actualZeroNoPsr++;
              w.zeros++;
              w.zeroRefs.push(r.sourceRef);
            } else {
              counts.mismatches++;
              w.bad.push(`${r.hull} W${r.reportIndex} ${name} ${fmtHours(cell)} vs no PSR value`);
              w.refs.push(r.sourceRef);
            }
            continue;
          }
          if (Math.abs(cell - ref) <= tol) {
            if (which === 'planned') counts.plannedMatches++;
            else counts.actualMatches++;
          } else {
            counts.mismatches++;
            w.bad.push(
              `${r.hull} W${r.reportIndex} ${name} ${fmtHours(cell)} vs PSR ${fmtHours(ref)}`,
            );
            w.refs.push(r.sourceRef);
          }
        }
      }
      for (const w of byWs.values()) {
        const label = `${w.code} ${titleName(w.title, w.code)}`;
        if (!psrCodes.has(w.code)) counts.codesAbsent++;
        if (w.bad.length > 0)
          findings.push(
            makeFinding(def, t, {
              key: `${w.sheet}:${w.code}:mismatch`,
              label,
              datasetId: b.meta.id,
              severity: 'high',
              message: `${label} (sheet ${w.sheet}): ${w.bad.length} cell(s) differ from the PSR Code rows by more than ${tol} h – ${w.bad.slice(0, 5).join('; ')}${w.bad.length > 5 ? '; …' : ''}.`,
              values: { mismatches: w.bad.length },
              sourceRefs: w.refs,
              filter: wsFilter(w),
            }),
          );
        if (w.zeros > 0)
          findings.push(
            makeFinding(def, t, {
              key: `${w.sheet}:${w.code}:zero-no-psr`,
              label,
              datasetId: b.meta.id,
              severity: 'info',
              message: `${label} (sheet ${w.sheet}): ${w.zeros} zero cell(s) have no PSR Code row – zeros where "not reported" would be blank.`,
              values: { zeroCells: w.zeros },
              sourceRefs: w.zeroRefs,
              filter: wsFilter(w),
            }),
          );
      }
    }
    if (!evaluated)
      return notEnoughData(
        def,
        t,
        'no PSR Code rows to compare the team sheets with',
        ids(bundles),
      );
    return makeResult(def, t, findings, { datasetIds: ids(bundles), counts });
  },
);

/** PVA-37 Zero-filled versus blank. */
export const PVA37 = defineCheck(
  {
    id: 'PVA-37',
    name: 'Zero-filled versus blank',
    datasets: ['pva-workbook', 'psr-raw'],
    description: 'Blocks or S-code rows holding zeros where the PSR has no row.',
    logic:
      'Per block and S-code row: report weeks whose cells are zero while the PSR has no Code row for that week, ' +
      'hull and code (zeros pasted where "not reported" would be blank).',
    thresholds: [],
    severityRules: [sev('info', 'each zero-filled block')],
    entity: 'workstream',
    showMeChartPresetId: 'pva.coverage.heatmap',
  },
  (ctx, def) => {
    const t = ctx.thresholds;
    const bundles = pvaBundles(ctx);
    if (bundles.length === 0) return noPva(def, ctx);
    const findings: Finding[] = [];
    let evaluated = false;
    for (const b of bundles) {
      const psr = psrFor(ctx, b);
      if (psr.length === 0) continue;
      evaluated = true;
      const idx = psrCodeIndex(psr);
      const byBlock = new Map<
        string,
        {
          sheet: string;
          code: string;
          title: string;
          hulls: Map<string, number[]>;
          refs: SourceRef[];
        }
      >();
      for (const r of teamSheetRows(b)) {
        const zero =
          (r.planned === 0 || r.planned === null) &&
          (r.actual === 0 || r.actual === null) &&
          (r.planned === 0 || r.actual === 0);
        if (!zero || idx.has(`${r.reportIndex}|${r.hull}|${r.team}`)) continue;
        const k = `${r.teamSheet}|${r.team}`;
        const blk = byBlock.get(k) ?? {
          sheet: r.teamSheet ?? '',
          code: r.team,
          title: r.workstream,
          hulls: new Map<string, number[]>(),
          refs: [] as SourceRef[],
        };
        blk.hulls.set(r.hull, [...(blk.hulls.get(r.hull) ?? []), r.position]);
        blk.refs.push(r.sourceRef);
        byBlock.set(k, blk);
      }
      for (const blk of byBlock.values()) {
        const label = `${blk.code} ${titleName(blk.title, blk.code)}`;
        const parts = [...blk.hulls.entries()].map(([h, pos]) => {
          const s = [...pos].sort((a, c) => a - c);
          return `${h} positions ${s[0]}–${s[s.length - 1]} (${s.length})`;
        });
        const n = [...blk.hulls.values()].reduce((s, p) => s + p.length, 0);
        findings.push(
          makeFinding(def, t, {
            key: `${blk.sheet}:${blk.code}`,
            label,
            datasetId: b.meta.id,
            severity: 'info',
            message: `${label} (sheet ${blk.sheet}): ${n} zero slot(s) with no PSR row – ${parts.join('; ')}.`,
            values: { zeroSlots: n, hulls: [...blk.hulls.keys()].join(',') },
            sourceRefs: blk.refs,
            filter: wsFilter(blk),
          }),
        );
      }
    }
    if (!evaluated)
      return notEnoughData(
        def,
        t,
        'no PSR Code rows to compare the team sheets with',
        ids(bundles),
      );
    return makeResult(def, t, findings, { datasetIds: ids(bundles) });
  },
);
