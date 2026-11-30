/**
 * Synthetic, deterministic fixtures for chart-engine tests (no company data).
 */
import type { DataTable } from '@chartmaker/contracts';
import { isoWeekKey, isoWeekStart } from '../src/format/dates.js';

/** Weekly planned/actual hours for one team over `weeks` ISO weeks starting 2026-W01 (crossing W53 → 2027). */
export function weeklyPva(weeks = 20, start: [number, number] = [2026, 1]): DataTable {
  const iso: string[] = [];
  const planned: number[] = [];
  const actual: (number | null)[] = [];
  for (let i = 0; i < weeks; i++) {
    const ms = isoWeekStart(start[0], start[1]) + i * 7 * 86_400_000;
    iso.push(isoWeekKey(ms));
    const p = 400 + 120 * Math.sin(i / 3) + i * 6;
    planned.push(Math.round(p));
    actual.push(i === 7 ? null : Math.round(p + 90 * Math.sin(i / 2.2 + 1)));
  }
  return {
    fields: [
      { name: 'Week', type: 'string', semantic: 'isoWeek', label: 'ISO week' },
      { name: 'Planned hours', type: 'number', semantic: 'planned', label: 'Planned' },
      { name: 'Actual hours', type: 'number', semantic: 'actual', label: 'Actual' },
    ],
    columns: { Week: iso, 'Planned hours': planned, 'Actual hours': actual },
    sourceRefs: iso.map((_, i) => ({ file: 'synthetic.xlsx', sheet: '610', cell: `D${i + 5}` })),
  };
}

/** Long-format hours by team and quarter. */
export function teamQuarters(): DataTable {
  const teams = ['610', '620', '630', '640'];
  const quarters = ['2026-Q1', '2026-Q2', '2026-Q3', '2026-Q4'];
  const team: string[] = [];
  const quarter: string[] = [];
  const hours: number[] = [];
  const capacity: number[] = [];
  teams.forEach((t, ti) =>
    quarters.forEach((q, qi) => {
      team.push(t);
      quarter.push(q);
      hours.push(1000 + ti * 350 + qi * 180 - (ti === 2 && qi === 1 ? 900 : 0));
      capacity.push(1500 + qi * 50);
    }),
  );
  return {
    fields: [
      { name: 'team', type: 'string', semantic: 'team' },
      { name: 'quarter', type: 'string', semantic: 'quarter' },
      { name: 'hours', type: 'number', semantic: 'hours', label: 'Hours' },
      { name: 'capacity', type: 'number', semantic: 'capacity', label: 'Capacity' },
    ],
    columns: { team, quarter, hours, capacity },
  };
}

/** Numeric x/y pairs for scatter and trendline tests. */
export function scatterData(): DataTable {
  const x: number[] = [];
  const y: number[] = [];
  const y2: number[] = [];
  for (let i = 1; i <= 15; i++) {
    x.push(i);
    y.push(Math.round((2 * i + 3 + 4 * Math.sin(i)) * 100) / 100);
    y2.push(Math.round((40 - 1.5 * i + 3 * Math.cos(i)) * 100) / 100);
  }
  return {
    fields: [
      { name: 'x', type: 'number' },
      { name: 'y', type: 'number', label: 'Output' },
      { name: 'y2', type: 'number', label: 'Backlog' },
    ],
    columns: { x, y, y2 },
  };
}
