/**
 * INTERIM checks: four checks (PVA-01, PVA-03, P6-02, P6-09, with the catalogue's ids and default thresholds but a
 * simplified reading of the logic) run on the loaded bundles so the Checks, Insights and filter-panel badges work
 * before `@chartmaker/checks` is merged. Results are labelled as interim in the UI (Settings → Connection).
 *
 * TODO(integration): delete; the worker calls `runAllChecks(bundles, profile, scope)` from `@chartmaker/checks`.
 */
import type {
  CheckResult,
  DatasetBundle,
  FilterState,
  CheckRunSummary,
  DataConfidenceRating,
  Finding,
  Insight,
  ThresholdProfileBody,
  ThresholdValue,
} from '@chartmaker/contracts';

/** A flattened fact row (semantic field name → value). */
export type FlatRow = Record<string, string | number | boolean | null>;

/** Flattens the bundles' weekly and assignment facts for the interim checks. */
export function rowsOf(bundles: readonly DatasetBundle[]): { weekly: FlatRow[]; assignments: FlatRow[] } {
  const weekly: FlatRow[] = [];
  const assignments: FlatRow[] = [];
  for (const b of bundles) {
    const teams = new Map(b.tables.dim_team.map((t) => [t.code, t]));
    for (const r of b.tables.fact_weekly ?? []) {
      const t = teams.get(r.team);
      weekly.push({
        team: r.team,
        teamName: t?.name ?? '',
        class: t?.class ?? null,
        workstream: r.workstream,
        teamSheet: r.teamSheet ?? '',
        hull: r.hull,
        planned: r.planned,
        actual: r.actual,
        sourceRef: `${r.sourceRef.sheet}!${r.sourceRef.cell ?? r.sourceRef.range ?? ''}`,
        fileName: r.sourceRef.fileName,
      });
    }
    for (const r of b.tables.fact_assignment ?? []) {
      assignments.push({
        team: r.team,
        teamName: teams.get(r.team)?.name ?? '',
        status: r.status,
        remaining: r.remainingHrs,
        floatWeeks: r.floatWeeks,
        taskrsrcId: r.taskrsrcId,
        activityId: r.activityId,
        activityName: r.activityName,
        project: r.project,
        hull: r.hull,
        sourceRef: `${r.sourceRef.sheet}!${r.sourceRef.cell ?? (r.sourceRef.row ? `A${r.sourceRef.row}` : '')}`,
        fileName: r.sourceRef.fileName,
      });
    }
  }
  return { weekly, assignments };
}

/** Runs the interim checks on bundles (the filter scope is not applied by the interim checks). */
export function runInterimChecks(bundles: readonly DatasetBundle[], profile?: ThresholdProfileBody, _scope?: FilterState): CheckRunSummary {
  const { weekly, assignments } = rowsOf(bundles);
  return runStandInChecks(weekly, assignments, bundles.map((b) => b.meta.id), profile);
}

const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

function threshold(profile: ThresholdProfileBody | undefined, checkId: string, key: string, def: number): number {
  const v: ThresholdValue | undefined = profile?.values[checkId]?.[key];
  return typeof v === 'number' ? v : def;
}

function groupBy<T>(rows: readonly T[], key: (r: T) => string): Map<string, T[]> {
  const m = new Map<string, T[]>();
  for (const r of rows) {
    const k = key(r);
    const list = m.get(k);
    if (list) list.push(r);
    else m.set(k, [r]);
  }
  return m;
}

/** Rating of a workstream from its Planned ÷ Worked ratio (simplified PVA-11). */
export function rateWorkstream(rows: readonly FlatRow[]): DataConfidenceRating {
  const p = rows.reduce((a, r) => a + num(r.planned), 0);
  const a = rows.reduce((s, r) => s + num(r.actual), 0);
  const active = rows.filter((r) => num(r.planned) !== 0 || num(r.actual) !== 0).length;
  if (p === 0 && a === 0) return 'No evidence';
  if (rows[0]?.class !== 'Direct') return 'Not comparable';
  if (active < 8 || a === 0) return 'Insufficient';
  const ratio = p / a;
  if (ratio < 0.75 || ratio > 1.35) return 'High review';
  if (ratio >= 0.9 && ratio <= 1.1) return 'Good';
  return 'Review';
}

/** Runs the stand-in checks over the (already filtered) demo rows. */
export function runStandInChecks(
  weekly: readonly FlatRow[],
  assignments: readonly FlatRow[],
  datasetIds: string[],
  profile?: ThresholdProfileBody,
): CheckRunSummary {
  const disabled = new Set(profile?.disabledChecks ?? []);
  const results: CheckResult[] = [];
  const ratings: Record<string, DataConfidenceRating> = {};
  const badges: CheckRunSummary['badges'] = {};
  const sevRank = { info: 1, review: 2, high: 3 } as const;
  const badge = (key: string, sev: 'info' | 'review' | 'high'): void => {
    const cur = badges[key];
    if (!cur || sevRank[sev] > sevRank[cur]) badges[key] = sev;
  };
  const push = (r: CheckResult): void => {
    if (disabled.has(r.checkId)) return;
    const over = profile?.severityOverrides?.[r.checkId];
    if (over) for (const f of r.findings) f.severity = over;
    results.push(r);
  };

  if (weekly.length) {
    // PVA-03 Worked hours at zero Planned.
    const minHours = threshold(profile, 'PVA-03', 'minHours', 40);
    const highShare = threshold(profile, 'PVA-03', 'highShare', 0.1);
    const findings03: Finding[] = [];
    for (const [team, rows] of groupBy(weekly, (r) => String(r.team))) {
      const zero = rows.filter((r) => num(r.planned) === 0 && num(r.actual) > 0);
      const hours = zero.reduce((a, r) => a + num(r.actual), 0);
      const worked = rows.reduce((a, r) => a + num(r.actual), 0);
      if (hours < minHours) continue;
      const share = worked ? hours / worked : 0;
      const severity = share > highShare ? 'high' : 'review';
      const label = `${team} – ${String(rows[0]?.teamName ?? '')}`;
      findings03.push({
        id: `PVA-03:${team}`,
        checkId: 'PVA-03',
        entity: { kind: 'team', key: team, label },
        severity,
        message: `${label}: ${Math.round(hours).toLocaleString('en-US')} worked hours in ${zero.length} week(s) with zero Planned (${(share * 100).toFixed(1)}% of worked).`,
        values: { hours, weeks: zero.length, share },
        thresholdsUsed: { minHours, highShare },
        hours,
        sourceRefs: zero.slice(0, 20).map((r) => ({ fileName: String(r.fileName), sheet: String(r.sourceRef).split('!')[0] ?? '', cell: String(r.sourceRef).split('!')[1] ?? '' })),
        showMe: { chartPresetId: 'pva.zeroPlanned', filter: [{ id: 'values:team', kind: 'values', field: 'team', mode: 'include', values: [team] }] },
      });
      badge(`team:${team}`, severity);
    }
    push({
      checkId: 'PVA-03',
      datasetIds,
      status: findings03.length ? 'finding' : 'ok',
      severity: findings03.some((f) => f.severity === 'high') ? 'high' : findings03.length ? 'review' : 'ok',
      counts: { findings: findings03.length, entitiesChecked: new Set(weekly.map((r) => r.team)).size },
      hoursInvolved: findings03.reduce((a, f) => a + (f.hours ?? 0), 0),
      findings: findings03,
      thresholdsUsed: { minHours, highShare },
    });

    // PVA-01 ratio bands by workstream.
    const under = threshold(profile, 'PVA-01', 'under', 0.85);
    const over = threshold(profile, 'PVA-01', 'over', 1.15);
    const findings01: Finding[] = [];
    for (const [ws, rows] of groupBy(weekly, (r) => String(r.workstream))) {
      const p = rows.reduce((a, r) => a + num(r.planned), 0);
      const a = rows.reduce((s, r) => s + num(r.actual), 0);
      const rating = rateWorkstream(rows);
      ratings[`${String(rows[0]?.teamSheet)}:${ws}`] = rating;
      if (rating === 'High review') badge(`team:${String(rows[0]?.team)}`, 'high');
      else if (rating === 'Review') badge(`team:${String(rows[0]?.team)}`, 'review');
      if (a === 0) continue;
      const ratio = p / a;
      if (ratio >= under && ratio <= over) continue;
      const band = ratio < under ? 'Under' : 'Over';
      findings01.push({
        id: `PVA-01:${ws}`,
        checkId: 'PVA-01',
        entity: { kind: 'workstream', key: ws, label: ws },
        severity: 'info',
        message: `${ws}: Planned ÷ Worked = ${ratio.toFixed(2)} (${band} plan; band ${under}–${over}).`,
        values: { ratio, planned: p, worked: a, band },
        thresholdsUsed: { under, over },
        hours: Math.abs(p - a),
        sourceRefs: [],
        showMe: { chartPresetId: 'pva.shadedGap.cumulative', filter: [{ id: 'values:workstream', kind: 'values', field: 'workstream', mode: 'include', values: [ws] }] },
      });
    }
    push({
      checkId: 'PVA-01',
      datasetIds,
      status: findings01.length ? 'finding' : 'ok',
      severity: findings01.length ? 'info' : 'ok',
      counts: { findings: findings01.length },
      hoursInvolved: findings01.reduce((a, f) => a + (f.hours ?? 0), 0),
      findings: findings01,
      thresholdsUsed: { under, over },
    });
  } else {
    push({ checkId: 'PVA-01', datasetIds, status: 'not-enough-data', severity: 'ok', counts: {}, hoursInvolved: 0, findings: [], thresholdsUsed: {}, summary: 'No Planned vs Actual rows in the current filter.' });
  }

  if (assignments.length) {
    // P6-02 Completed with Remaining > 0.
    const f02: Finding[] = assignments
      .filter((r) => r.status === 'Completed' && num(r.remaining) > 0)
      .map((r) => {
        badge(`team:${String(r.team)}`, 'high');
        badge(`hull:${String(r.hull)}`, 'review');
        return {
          id: `P6-02:${String(r.taskrsrcId)}`,
          checkId: 'P6-02',
          entity: { kind: 'assignment', key: String(r.taskrsrcId), label: `${String(r.activityId)} ${String(r.activityName)}` },
          severity: 'high',
          message: `${String(r.activityId)} (${String(r.project)}, team ${String(r.team)}) is Completed but still has ${num(r.remaining)} remaining hours.`,
          values: { remaining: num(r.remaining) },
          thresholdsUsed: {},
          hours: num(r.remaining),
          sourceRefs: [{ fileName: String(r.fileName), sheet: String(r.sourceRef).split('!')[0] ?? '', cell: String(r.sourceRef).split('!')[1] ?? '' }],
          showMe: { chartPresetId: 'p6.table', filter: [{ id: 'values:status', kind: 'values', field: 'status', mode: 'include', values: ['Completed'] }] },
        } satisfies Finding;
      });
    push({
      checkId: 'P6-02',
      datasetIds,
      status: f02.length ? 'finding' : 'ok',
      severity: f02.length ? 'high' : 'ok',
      counts: { findings: f02.length, rowsChecked: assignments.length },
      hoursInvolved: f02.reduce((a, f) => a + (f.hours ?? 0), 0),
      findings: f02,
      thresholdsUsed: {},
    });

    // P6-09 Hours on zero or negative float (by team).
    const reviewShare = threshold(profile, 'P6-09', 'reviewShare', 0.3);
    const f09: Finding[] = [];
    for (const [team, rows] of groupBy(assignments.filter((r) => r.status !== 'Completed'), (r) => String(r.team))) {
      const total = rows.reduce((a, r) => a + num(r.remaining), 0);
      const nf = rows.filter((r) => num(r.floatWeeks) <= 0).reduce((a, r) => a + num(r.remaining), 0);
      if (!total || nf / total < reviewShare) continue;
      f09.push({
        id: `P6-09:${team}`,
        checkId: 'P6-09',
        entity: { kind: 'team', key: team, label: `${team} – ${String(rows[0]?.teamName ?? '')}` },
        severity: 'review',
        message: `Team ${team}: ${((nf / total) * 100).toFixed(0)}% of its remaining hours have zero or negative float.`,
        values: { share: nf / total, hours: nf },
        thresholdsUsed: { reviewShare },
        hours: nf,
        sourceRefs: [],
        showMe: { chartPresetId: 'p6.float.histogram', filter: [{ id: 'values:team', kind: 'values', field: 'team', mode: 'include', values: [team] }] },
      });
      badge(`team:${team}`, 'review');
    }
    push({
      checkId: 'P6-09',
      datasetIds,
      status: f09.length ? 'finding' : 'ok',
      severity: f09.length ? 'review' : 'ok',
      counts: { findings: f09.length },
      hoursInvolved: f09.reduce((a, f) => a + (f.hours ?? 0), 0),
      findings: f09,
      thresholdsUsed: { reviewShare },
    });
  }

  const insights: Insight[] = results
    .flatMap((r) => r.findings)
    .filter((f) => f.severity !== 'info')
    .map((f) => ({
      id: `INS:${f.id}`,
      ruleId: f.checkId === 'PVA-03' ? 'INS-ZERO-PLANNED' : f.checkId === 'P6-02' ? 'INS-COMPLETED-REMAINING' : 'INS-NO-FLOAT',
      severity: f.severity,
      impactHours: f.hours ?? 0,
      title: f.entity.label ?? f.entity.key,
      text: f.message,
      numbers: Object.fromEntries(Object.entries(f.values).filter((e): e is [string, number] => typeof e[1] === 'number')),
      thresholds: f.thresholdsUsed,
      nextStep:
        f.checkId === 'PVA-03'
          ? 'Ask the team lead why hours were booked in weeks with no credited progress; check for batch postings.'
          : f.checkId === 'P6-02'
            ? 'Ask the scheduler to zero the remaining hours or re-open the activity.'
            : 'Protect these activities first when capacity is short.',
      sourceCheckIds: [f.checkId],
      entityLabel: f.entity.label ?? f.entity.key,
      showMe: f.showMe,
    }))
    .sort((a, b) => ({ high: 3, review: 2, info: 1 })[b.severity] - ({ high: 3, review: 2, info: 1 })[a.severity] || b.impactHours - a.impactHours);

  return { results, insights, ratings, badges, durationMs: 0 };
}
