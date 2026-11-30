/**
 * Synthetic, deterministic fixtures for the stream-3 chart families (no company data).
 */
import type { DataTable } from '@chartmaker/contracts';
import { isoWeekKey, isoWeekStart } from '../src/format/dates.js';

const DAY = 86_400_000;

/** Hours by trade family (one value per category). */
export function familyShares(): DataTable {
  const family = ['Steel', 'Outfitting', 'Painting', 'Piping', 'Electrical', 'Insulation', 'Scaffolding'];
  const hours = [4200, 2600, 1500, 1200, 640, 310, 180];
  const plan = [4000, 2800, 1400, 1300, 600, 350, 200];
  return {
    fields: [
      { name: 'family', type: 'string', semantic: 'family', label: 'Trade family' },
      { name: 'hours', type: 'number', semantic: 'hours', label: 'Hours' },
      { name: 'plan', type: 'number', semantic: 'plan', label: 'Plan' },
    ],
    columns: { family, hours, plan },
  };
}

/** Bubble data: x = recent rate, y = capacity, size = backlog, by hull. */
export function bubbleData(): DataTable {
  const hull: string[] = [];
  const x: number[] = [];
  const y: number[] = [];
  const size: number[] = [];
  ['S037', 'S040', 'S041'].forEach((h, hi) => {
    for (let i = 0; i < 6; i++) {
      hull.push(h);
      x.push(10 + i * 7 + hi * 3);
      y.push(Math.round(20 + 12 * Math.sin(i + hi) + hi * 8));
      size.push(i === 4 && hi === 2 ? -150 : 100 + ((i * 97 + hi * 53) % 600));
    }
  });
  return {
    fields: [
      { name: 'hull', type: 'string', semantic: 'hull' },
      { name: 'rate', type: 'number', label: 'Recent rate' },
      { name: 'capacity', type: 'number', label: 'Capacity' },
      { name: 'backlog', type: 'number', label: 'Backlog' },
    ],
    columns: { hull, rate: x, capacity: y, backlog: size },
  };
}

/** Radar data: six measures for two teams (long format). */
export function radarData(): DataTable {
  const axis = ['Output', 'Quality', 'Safety', 'Rework', 'Utilisation', 'Training'];
  const team: string[] = [];
  const metric: string[] = [];
  const score: number[] = [];
  [['610', [8, 6, 9, 4, 7, 5]], ['620', [6, 8, 7, 6, 5, 8]]].forEach(([t, vals]) => {
    axis.forEach((a, i) => {
      team.push(t as string);
      metric.push(a);
      score.push((vals as number[])[i] as number);
    });
  });
  return {
    fields: [
      { name: 'team', type: 'string', semantic: 'team' },
      { name: 'metric', type: 'string' },
      { name: 'score', type: 'number', label: 'Score' },
    ],
    columns: { team, metric, score },
  };
}

/** Team × ISO week matrix of actual/planned ratios (long format). */
export function teamWeekMatrix(weeks = 12): DataTable {
  const teams = ['610', '620', '630', '640', '650', '660'];
  const team: string[] = [];
  const week: string[] = [];
  const ratio: number[] = [];
  const gap: number[] = [];
  teams.forEach((t, ti) => {
    for (let i = 0; i < weeks; i++) {
      team.push(t);
      week.push(isoWeekKey(isoWeekStart(2026, 10 + i)));
      const r = 1 + 0.35 * Math.sin(i / 2 + ti) * Math.cos(ti / 3) + (ti - 2.5) * 0.04;
      ratio.push(Math.round(r * 100) / 100);
      gap.push(Math.round((r - 1) * 400));
    }
  });
  return {
    fields: [
      { name: 'team', type: 'string', semantic: 'team' },
      { name: 'week', type: 'string', semantic: 'isoWeek' },
      { name: 'ratio', type: 'number', label: 'Actual / planned', format: '0%' },
      { name: 'gap', type: 'number', label: 'Gap (h)' },
    ],
    columns: { team, week, ratio, gap },
  };
}

/** Daily hours over 2026 (calendar heatmap; 2026 has 53 ISO weeks). */
export function dailyHours(): DataTable {
  const date: number[] = [];
  const hours: (number | null)[] = [];
  const start = Date.UTC(2026, 0, 1);
  for (let d = 0; d < 365; d++) {
    const ms = start + d * DAY;
    const dow = new Date(ms).getUTCDay();
    date.push(ms);
    hours.push(dow === 0 ? null : Math.round(60 + 40 * Math.sin(d / 20) + (dow === 6 ? -40 : 0) + ((d * 37) % 23)));
  }
  return {
    fields: [
      { name: 'date', type: 'date', semantic: 'date' },
      { name: 'hours', type: 'number', label: 'Hours' },
    ],
    columns: { date, hours },
  };
}

/** Check × team severity matrix (0 ok, 1 info, 2 warning, 3 error). */
export function severityMatrix(): DataTable {
  const checks = ['Missing actuals', 'Negative hours', 'Week gaps', 'Name drift', 'Over 120 %'];
  const teams = ['610', '620', '630', '640', '650'];
  const check: string[] = [];
  const team: string[] = [];
  const severity: number[] = [];
  checks.forEach((c, ci) =>
    teams.forEach((t, ti) => {
      check.push(c);
      team.push(t);
      severity.push((ci * 3 + ti * 2 + ci * ti) % 4);
    }),
  );
  return {
    fields: [
      { name: 'check', type: 'string' },
      { name: 'team', type: 'string', semantic: 'team' },
      { name: 'severity', type: 'number' },
    ],
    columns: { check, team, severity },
  };
}

/** Smooth z grid for contours: x × y numeric categories (long format). */
export function surfaceGrid(n = 12): DataTable {
  const x: number[] = [];
  const y: number[] = [];
  const z: number[] = [];
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      x.push(i);
      y.push(j);
      const dx = (i - n / 2) / (n / 3);
      const dy = (j - n / 2.5) / (n / 3);
      z.push(Math.round((Math.exp(-(dx * dx + dy * dy)) * 100 + 20 * Math.sin(i / 3)) * 10) / 10);
    }
  }
  return {
    fields: [
      { name: 'x', type: 'number' },
      { name: 'y', type: 'number' },
      { name: 'z', type: 'number', label: 'Load' },
    ],
    columns: { x, y, z },
  };
}

/** Daily OHLC + volume. */
export function stockData(days = 20): DataTable {
  const date: number[] = [];
  const open: number[] = [];
  const high: number[] = [];
  const low: number[] = [];
  const close: number[] = [];
  const volume: number[] = [];
  let prev = 100;
  for (let i = 0; i < days; i++) {
    date.push(Date.UTC(2026, 2, 2) + i * DAY);
    const o = prev;
    const c = Math.round((o + 6 * Math.sin(i * 1.3) + (i % 3) - 1) * 100) / 100;
    open.push(o);
    close.push(c);
    high.push(Math.round((Math.max(o, c) + 2 + (i % 4)) * 100) / 100);
    low.push(Math.round((Math.min(o, c) - 2 - (i % 3)) * 100) / 100);
    volume.push(1000 + ((i * 271) % 900));
    prev = c;
  }
  return {
    fields: [
      { name: 'date', type: 'date' },
      { name: 'open', type: 'number' },
      { name: 'high', type: 'number' },
      { name: 'low', type: 'number' },
      { name: 'close', type: 'number', label: 'Close' },
      { name: 'volume', type: 'number', label: 'Volume' },
    ],
    columns: { date, open, high, low, close, volume },
  };
}

/** Activity durations (hours) per team: distributions for histogram, box & whisker. */
export function durations(): DataTable {
  const team: string[] = [];
  const hours: number[] = [];
  const reason: string[] = [];
  const reasons = ['Material', 'Drawing', 'Crane', 'Weather', 'Rework', 'Access'];
  ['610', '620', '630'].forEach((t, ti) => {
    for (let i = 0; i < 40; i++) {
      team.push(t);
      const base = 20 + ti * 6 + 10 * Math.sin(i * 0.7 + ti) + ((i * 13 + ti * 7) % 11);
      hours.push(Math.round((i === 5 + ti ? base * 2.6 : base) * 10) / 10);
      reason.push(reasons[(i * 7 + ti) % 5 === 0 ? 5 : (i * i + ti) % 5] as string);
    }
  });
  return {
    fields: [
      { name: 'team', type: 'string', semantic: 'team' },
      { name: 'hours', type: 'number', label: 'Hours' },
      { name: 'reason', type: 'string', label: 'Delay reason' },
    ],
    columns: { team, hours, reason },
  };
}

/** Waterfall bridge from planned to forecast hours. */
export function bridge(): DataTable {
  return {
    fields: [
      { name: 'step', type: 'string' },
      { name: 'delta', type: 'number', label: 'Hours' },
      { name: 'isTotal', type: 'boolean' },
    ],
    columns: {
      step: ['Plan', 'Scope +', 'Rework', 'Productivity', 'Transfers', 'Subtotal', 'Weather', 'Forecast'],
      delta: [12000, 1800, 950, -2100, -600, 12050, 400, 12450],
      isTotal: [true, false, false, false, false, true, false, true],
    },
  };
}

/** Funnel: activities by stage. */
export function funnelStages(): DataTable {
  return {
    fields: [
      { name: 'stage', type: 'string' },
      { name: 'count', type: 'number', label: 'Activities' },
    ],
    columns: { stage: ['Planned', 'Released', 'Started', 'In progress', 'Complete'], count: [1200, 950, 700, 420, 260] },
  };
}

/** Hull → family → team hours (hierarchy for treemap, sunburst and Sankey). */
export function hierarchyHours(): DataTable {
  const hull: string[] = [];
  const family: string[] = [];
  const team: string[] = [];
  const hours: number[] = [];
  const rows: [string, string, string, number][] = [
    ['S037', 'Steel', '610', 3200],
    ['S037', 'Steel', '620', 1400],
    ['S037', 'Outfitting', '630', 1900],
    ['S037', 'Painting', '660', 800],
    ['S040', 'Steel', '610', 2100],
    ['S040', 'Outfitting', '630', 1200],
    ['S040', 'Outfitting', '640', 900],
    ['S040', 'Painting', '660', 500],
    ['S041', 'Steel', '620', 1300],
    ['S041', 'Piping', '650', 700],
    ['S041', 'Painting', '660', 300],
  ];
  for (const [a, b, c, d] of rows) {
    hull.push(a);
    family.push(b);
    team.push(c);
    hours.push(d);
  }
  return {
    fields: [
      { name: 'hull', type: 'string', semantic: 'hull' },
      { name: 'family', type: 'string', semantic: 'family' },
      { name: 'team', type: 'string', semantic: 'team' },
      { name: 'hours', type: 'number', label: 'Hours' },
    ],
    columns: { hull, family, team, hours },
  };
}

/** Weekly planned/actual hours with cumulative columns (S-curve, variance, dumbbell). */
export function weeklyCumulative(weeks = 26, actualWeeks = 18): DataTable {
  const week: string[] = [];
  const planned: number[] = [];
  const actual: (number | null)[] = [];
  let cp = 0;
  let ca = 0;
  const cumPlanned: number[] = [];
  const cumActual: (number | null)[] = [];
  for (let i = 0; i < weeks; i++) {
    week.push(isoWeekKey(isoWeekStart(2026, 5 + i)));
    const p = Math.round(300 + 250 * Math.sin((Math.PI * i) / weeks));
    planned.push(p);
    cp += p;
    cumPlanned.push(cp);
    if (i < actualWeeks) {
      const a = Math.round(p * (0.82 + 0.1 * Math.sin(i / 2)));
      actual.push(a);
      ca += a;
      cumActual.push(ca);
    } else {
      actual.push(null);
      cumActual.push(null);
    }
  }
  return {
    fields: [
      { name: 'week', type: 'string', semantic: 'isoWeek' },
      { name: 'planned', type: 'number', semantic: 'planned', label: 'Planned' },
      { name: 'actual', type: 'number', semantic: 'actual', label: 'Actual' },
      { name: 'cumPlanned', type: 'number', label: 'Cumulative planned' },
      { name: 'cumActual', type: 'number', label: 'Cumulative actual' },
    ],
    columns: { week, planned, actual, cumPlanned, cumActual },
  };
}

/** Quarterly demand, rebalanced plan, capacity and backlog (capacity vs demand, scenario overlay). */
export function capacityQuarters(): DataTable {
  const quarter = ['2026 Q1', '2026 Q2', '2026 Q3', '2026 Q4', '2027 Q1', '2027 Q2', '2027 Q3', '2027 Q4'];
  const demand = [52000, 61000, 70000, 64000, 48000, 41000, 30000, 22000];
  const rebalanced = [52000, 56000, 56000, 56000, 56000, 52000, 42000, 26000];
  const capacity = [56000, 56000, 56000, 56000, 56000, 56000, 56000, 56000];
  const backlog: number[] = [];
  let b = 0;
  for (let i = 0; i < demand.length; i++) {
    b = Math.max(0, b + (demand[i] as number) - (rebalanced[i] as number));
    backlog.push(b);
  }
  const scenarioB = rebalanced.map((v, i) => Math.round(v * (i < 4 ? 1.1 : 0.95)));
  return {
    fields: [
      { name: 'quarter', type: 'string', semantic: 'quarter' },
      { name: 'demand', type: 'number', label: 'Planned demand' },
      { name: 'rebalanced', type: 'number', label: 'Rebalanced plan' },
      { name: 'capacity', type: 'number', semantic: 'capacity', label: 'Available capacity' },
      { name: 'backlog', type: 'number', semantic: 'backlog', label: 'Backlog' },
      { name: 'scenarioB', type: 'number', label: 'Scenario 110 %' },
    ],
    columns: { quarter, demand, rebalanced, capacity, backlog, scenarioB },
  };
}

/** P6-like activities for Gantt. */
export function activities(): DataTable {
  const d = (m: number, day: number): number => Date.UTC(2026, m - 1, day);
  const rows: [string, string, number, number, number | null, number | null, number, boolean][] = [
    ['Steel', 'Block 101 assembly', d(3, 2), d(3, 27), d(3, 16), d(3, 27), 5, false],
    ['Steel', 'Block 102 assembly', d(3, 16), d(4, 24), d(3, 23), d(4, 24), 0, false],
    ['Steel', 'Blocks erected', d(4, 24), d(4, 24), null, null, 0, true],
    ['Outfitting', 'Pipe spools', d(3, 9), d(4, 10), d(3, 23), d(4, 17), 10, false],
    ['Outfitting', 'Cable trays', d(4, 1), d(5, 8), d(4, 1), d(5, 8), 3, false],
    ['Painting', 'Blast & prime', d(4, 13), d(5, 15), d(4, 13), d(5, 15), 7, false],
  ];
  return {
    fields: [
      { name: 'wbs', type: 'string' },
      { name: 'activity', type: 'string' },
      { name: 'start', type: 'date' },
      { name: 'finish', type: 'date' },
      { name: 'remStart', type: 'date' },
      { name: 'remFinish', type: 'date' },
      { name: 'float', type: 'number' },
      { name: 'milestone', type: 'boolean' },
    ],
    columns: {
      wbs: rows.map((r) => r[0]),
      activity: rows.map((r) => r[1]),
      start: rows.map((r) => r[2]),
      finish: rows.map((r) => r[3]),
      remStart: rows.map((r) => r[4]),
      remFinish: rows.map((r) => r[5]),
      float: rows.map((r) => r[6]),
      milestone: rows.map((r) => r[7]),
    },
  };
}

/** Weekly productivity with an out-of-control spike and a run (control chart). */
export function controlSeries(): DataTable {
  const week: string[] = [];
  const value: number[] = [];
  for (let i = 0; i < 30; i++) {
    week.push(isoWeekKey(isoWeekStart(2026, 1 + i)));
    let v = 50 + 3 * Math.sin(i * 1.7) + ((i * 7) % 5) - 2;
    if (i === 12) v = 68;
    if (i >= 20 && i < 29) v = 54 + (i % 2);
    value.push(Math.round(v * 10) / 10);
  }
  return {
    fields: [
      { name: 'week', type: 'string', semantic: 'isoWeek' },
      { name: 'value', type: 'number', label: 'Hours per activity' },
    ],
    columns: { week, value },
  };
}

/** Weekly planned/actual hours for several teams (long format) – TEMP Dashboard, workbook K1–K4 presets. */
export function teamWeekly(weeks = 16, teams = ['610', '620', '630', '640', '650', '660']): DataTable {
  const team: string[] = [];
  const week: string[] = [];
  const planned: number[] = [];
  const actual: (number | null)[] = [];
  teams.forEach((t, ti) => {
    for (let i = 0; i < weeks; i++) {
      team.push(t);
      week.push(isoWeekKey(isoWeekStart(2026, 30 + i)));
      const p = Math.round(300 + 80 * Math.sin(i / 2.5 + ti) + ti * 25);
      planned.push(p);
      actual.push(i === weeks - 1 && ti === 2 ? null : Math.round(p + 60 * Math.sin(i / 1.7 + ti * 2)));
    }
  });
  return {
    fields: [
      { name: 'team', type: 'string', semantic: 'team' },
      { name: 'week', type: 'string', semantic: 'isoWeek' },
      { name: 'planned', type: 'number', semantic: 'planned', label: 'Planned' },
      { name: 'actual', type: 'number', semantic: 'actual', label: 'Actual' },
    ],
    columns: { team, week, planned, actual },
  };
}

/** Rebalancing-like quarterly and weekly results (synthetic). */
export function rebalancingResultsData(): DataTable {
  const base = capacityQuarters();
  const n = (base.columns['quarter'] as string[]).length;
  return {
    ...base,
    fields: [...base.fields, { name: 'backlogRecent', type: 'number', label: 'Backlog (recent)' }, { name: 'backlogBest', type: 'number', label: 'Backlog (best)' }, { name: 'plannedWithMargin', type: 'number' }, { name: 'workedAtCapacity', type: 'number' }],
    columns: {
      ...base.columns,
      backlogRecent: Array.from({ length: n }, (_, i) => Math.round(8000 * Math.sin((Math.PI * i) / (n - 1)) + 1000 * i)),
      backlogBest: Array.from({ length: n }, (_, i) => Math.round(6000 * Math.sin((Math.PI * i) / (n - 1)) + 1400 * i - 2000 * (i > 5 ? 1 : 0))),
      plannedWithMargin: (base.columns['demand'] as number[]).map((v) => Math.round(v * 1.05)),
      workedAtCapacity: base.columns['rebalanced'] as number[],
    },
  };
}

/** Bottleneck families (synthetic). */
export function bottleneckFamilies(): DataTable {
  const names = ['Steel', 'Outfitting', 'Piping', 'Electrical', 'Painting', 'Insulation', 'Scaffolding', 'Machinery'];
  return {
    fields: [
      { name: 'familyName', type: 'string', semantic: 'familyName' },
      { name: 'recentRate', type: 'number' },
      { name: 'provenCapacity', type: 'number' },
      { name: 'rateNeeded', type: 'number' },
    ],
    columns: {
      familyName: names,
      recentRate: names.map((_, i) => 1200 - i * 110),
      provenCapacity: names.map((_, i) => 1350 - i * 120),
      rateNeeded: names.map((_, i) => 1500 - i * 100 + (i % 3) * 80),
    },
  };
}

/** Weekly actual hours and capacity in use (dates). */
export function capacityWeeks(weeks = 60): DataTable {
  const weekStart: number[] = [];
  const actual: number[] = [];
  const capacityInUse: number[] = [];
  for (let i = 0; i < weeks; i++) {
    weekStart.push(isoWeekStart(2025, 10) + i * 7 * DAY);
    actual.push(Math.round(14000 + 2500 * Math.sin(i / 5) + ((i * 37) % 900)));
    capacityInUse.push(15500);
  }
  return {
    fields: [
      { name: 'weekStart', type: 'date', semantic: 'weekStart' },
      { name: 'actual', type: 'number', semantic: 'actual' },
      { name: 'capacityInUse', type: 'number' },
    ],
    columns: { weekStart, actual, capacityInUse },
  };
}
