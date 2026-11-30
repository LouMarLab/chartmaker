/**
 * SYNTHETIC demo data for the stand-in engine (no company data): a small Planned-vs-Actual weekly table and a P6
 * assignment table with the canonical field names, generated deterministically (seeded LCG, no Math.random).
 *
 * TODO(integration): remove the demo once `@chartmaker/data-engine` parses real uploads in the worker (the Home page
 * hides the "synthetic demo" button whenever the real engine is active).
 */
import type { DimProject, DimTeam, TeamClass } from '@chartmaker/contracts';
import { addWeeks, weekKey } from '../../lib/isoWeek';

/** A row of the stand-in store: semantic field name → value. */
export type DemoRow = Record<string, string | number | boolean | null>;

/** Marker file name the Home page uses to request the synthetic demo. */
export const DEMO_FILE_NAME = 'synthetic-demo.chartmaker-demo.json';

/** Deterministic pseudo-random generator (LCG). */
export function lcg(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

interface TeamSeed {
  code: string;
  name: string;
  cls: TeamClass;
  base: number;
}

const TEAM_SEEDS: TeamSeed[] = [
  { code: '610', name: 'Outfitting supervision', cls: 'Indirect', base: 120 },
  { code: '612', name: 'General services', cls: 'Direct', base: 900 },
  { code: '614', name: 'Pipe outfitting', cls: 'Direct', base: 1300 },
  { code: '618', name: 'Machinery final outfitting', cls: 'Direct', base: 1100 },
  { code: '622', name: 'Engine room piping', cls: 'Direct', base: 950 },
  { code: '631', name: 'Prefab steel', cls: 'Direct', base: 1500 },
  { code: '641', name: 'Section assembly', cls: 'Direct', base: 1700 },
  { code: '651', name: 'Hull erection', cls: 'Direct', base: 1600 },
  { code: '653', name: 'Erection welding', cls: 'Direct', base: 1250 },
  { code: '671', name: 'Blasting', cls: 'Direct', base: 600 },
  { code: '672', name: 'Painting', cls: 'Direct', base: 1400 },
  { code: '681', name: 'Testing', cls: 'Direct', base: 500 },
  { code: '691', name: 'Field support', cls: 'Direct', base: 700 },
];

const FAMILY_NAMES: Record<string, string> = {
  '61': 'Outfitting',
  '62': 'Engine room',
  '63': 'Prefab',
  '64': 'Section assembly',
  '65': 'Hull erection',
  '67': 'Paint',
  '68': 'Test & commissioning',
  '69': 'Field support',
};

const HULLS = ['S040', 'S041', 'S042'];
const HULL_SPELLING: Record<string, string> = { S040: 'S.040', S041: 'S.041', S042: 'S.042' };

/** First and last ISO week of the demo (45 report weeks of 2026). */
export const DEMO_FIRST_WEEK = '2026-W01';
export const DEMO_WEEKS = 45;
export const DEMO_LAST_WEEK = addWeeks(DEMO_FIRST_WEEK, DEMO_WEEKS - 1);

/** Team master of the demo. */
export function demoTeams(): DimTeam[] {
  return TEAM_SEEDS.map((t) => {
    const family = t.code.slice(0, 2);
    return {
      code: t.code,
      name: t.name,
      nameHistory: [{ name: t.name, source: 'pva-workbook', firstSeen: DEMO_FIRST_WEEK }],
      hasNameDrift: false,
      family,
      familyName: FAMILY_NAMES[family] ?? '',
      department: `${t.code[0]}${t.code[1]}00`,
      class: t.cls,
      isSupervisor: t.code.endsWith('0'),
      isDepartmentCode: false,
      comparableForProductivity: t.cls === 'Direct',
      sources: ['pva-workbook', 'p6-assignments'],
    };
  });
}

/** Projects of the demo (one copy, `S.040aa-1`, flagged as a copy). */
export function demoProjects(): DimProject[] {
  const out: DimProject[] = HULLS.map((h) => ({
    key: h,
    canonical: h,
    aliases: [HULL_SPELLING[h] ?? h, h],
    isCopy: false,
    isCountedHull: true,
    classificationSource: 'rule',
  }));
  out.push({
    key: 'S.040aa-1',
    canonical: 'S040',
    aliases: ['S.040aa-1'],
    isCopy: true,
    copyKind: 'what-if',
    suffix: 'aa-1',
    copyOf: 'S040',
    isCountedHull: false,
    classificationSource: 'rule',
  });
  return out;
}

function teamFields(t: TeamSeed): DemoRow {
  const family = t.code.slice(0, 2);
  return {
    team: t.code,
    teamName: t.name,
    family,
    familyName: FAMILY_NAMES[family] ?? '',
    department: `${t.code[0]}${t.code[1]}00`,
    class: t.cls,
    teamSheet: `${t.code.slice(0, 2)}0`,
    workstream: `${t.code} - ${t.name}`,
    subTeam: null,
  };
}

/** Weekly Planned/Actual rows (`fact_weekly` shape, flattened). */
export function demoWeekly(): DemoRow[] {
  const rnd = lcg(42);
  const rows: DemoRow[] = [];
  for (const hull of HULLS) {
    const hullFactor = hull === 'S040' ? 0.7 : hull === 'S041' ? 1 : 0.5;
    for (const t of TEAM_SEEDS) {
      const bias = 0.85 + rnd() * 0.4;
      for (let i = 0; i < DEMO_WEEKS; i++) {
        const report = i + 1;
        const wk = weekKey(2026, report);
        const season = 0.75 + 0.35 * Math.sin((i / DEMO_WEEKS) * Math.PI);
        let planned = Math.round(t.base * hullFactor * season * (0.8 + rnd() * 0.4));
        let actual = Math.round(planned * bias * (0.85 + rnd() * 0.3));
        if (report === 14 || report === 36) planned = Math.round(planned * 2.6); // batch-credit spike weeks
        if (rnd() < 0.04) planned = 0; // worked at zero planned
        if (t.code === '610') actual = Math.round(actual * 0.2);
        if (hull === 'S042' && i < 6) {
          planned = 0;
          actual = 0;
        }
        const gap = actual - planned;
        rows.push({
          dataset: 'demo-pva',
          source: 'pva-team-sheet',
          hull,
          project: hull,
          isCopy: false,
          ...teamFields(t),
          isoWeek: wk,
          isoYear: 2026,
          reportWeek: report,
          reportLabel: report === 1 ? '2552 - 2601' : `26${String(report).padStart(2, '0')}`,
          planned,
          actual,
          gap,
          ratio: actual === 0 ? null : planned / actual,
          isBlankPlanned: false,
          isBlankActual: false,
          sourceRef: `${t.code.slice(0, 2)}0!${String.fromCharCode(68 + (i % 20))}${10 + i}`,
        });
      }
    }
  }
  return rows;
}

const STATUSES = ['Completed', 'In Progress', 'Not Started'] as const;
const LOCATIONS = ['Hall A', 'Hall B', 'Dock 1', 'Dock 2', 'Paint shop', 'Pipe shop'];
const ROLES = ['Fitter', 'Welder', 'Painter', 'Electrician', 'Pipefitter', 'Rigger'];
const AREAS = ['Z01', 'Z02', 'Z03'];
const SYSTEMS = ['HULL', 'OUT', 'PIPE', 'ELEC', 'PAINT'];

/** P6 assignment rows (`fact_assignment` shape, flattened). Includes the `S.040aa-1` copy. */
export function demoAssignments(): DemoRow[] {
  const rnd = lcg(7);
  const rows: DemoRow[] = [];
  let id = 1000;
  const projects: [string, string, boolean][] = [
    ['S.040', 'S040', false],
    ['S.041', 'S041', false],
    ['S.042', 'S042', false],
    ['S.040aa-1', 'S040', true],
  ];
  for (const [project, hull, isCopy] of projects) {
    const count = isCopy ? 20 : 110;
    for (let i = 0; i < count; i++) {
      const t = TEAM_SEEDS[Math.floor(rnd() * TEAM_SEEDS.length)] ?? TEAM_SEEDS[0]!;
      const status = STATUSES[Math.floor(rnd() * 3)] ?? 'Not Started';
      const budget = Math.round(200 + rnd() * 4000);
      const growth = -0.2 + rnd() * 0.6;
      const actualHrs = status === 'Not Started' ? 0 : Math.round(budget * (status === 'Completed' ? 1 + growth : rnd()));
      const remaining = status === 'Completed' ? (rnd() < 0.08 ? Math.round(rnd() * 80) : 0) : Math.round(budget * (0.2 + rnd()));
      const floatWeeks = Math.round((rnd() * 20 - 4) * 10) / 10;
      const area = AREAS[Math.floor(rnd() * AREAS.length)] ?? 'Z01';
      const sys = SYSTEMS[Math.floor(rnd() * SYSTEMS.length)] ?? 'OUT';
      const wbsLevels = [project, '07', area, `D${t.code}`, sys];
      const eac = actualHrs + remaining;
      id += 1;
      rows.push({
        dataset: 'demo-p6',
        project,
        hull,
        isCopy,
        ...teamFields(t),
        taskId: id,
        taskrsrcId: id * 10,
        activityId: `A${id}`,
        activityName: `${sys} work ${area} [${t.code}]`,
        status,
        location: LOCATIONS[Math.floor(rnd() * LOCATIONS.length)] ?? null,
        resource: `R-${t.code}`,
        role: ROLES[Math.floor(rnd() * ROLES.length)] ?? null,
        wbs: wbsLevels.join('.'),
        wbsL1: wbsLevels[0] ?? null,
        wbsL2: wbsLevels[1] ?? null,
        wbsL3: wbsLevels[2] ?? null,
        wbsL4: wbsLevels[3] ?? null,
        wbsL5: wbsLevels[4] ?? null,
        budget,
        actualHrs,
        remaining,
        eac,
        vac: budget - eac,
        growthPct: budget === 0 ? null : eac / budget - 1,
        floatWeeks,
        isOverdue: status !== 'Completed' && rnd() < 0.15,
        sourceRef: `P6_Data!A${i + 2}`,
      });
    }
  }
  return rows;
}
