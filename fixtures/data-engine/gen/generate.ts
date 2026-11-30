/**
 * Synthetic fixture generator for the data-engine (no company data). Writes small .xlsx files that mimic
 * every layout and trap of the real sources, plus `<name>.expected.json` with the numbers the tests assert
 * (computed here, independently of the parser).
 *
 * Run: pnpm --filter @chartmaker/data-engine exec tsx ../../fixtures/data-engine/gen/generate.ts
 */
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ExcelJS } from '../../../packages/data-engine/test/support/exceljs';

type Worksheet = ReturnType<InstanceType<typeof ExcelJS.Workbook>['addWorksheet']>;
type Kind = 'number' | 'zero' | 'negative' | 'blank' | 'na' | 'value-error' | 'text';

const out = join(dirname(fileURLToPath(import.meta.url)), '..');
const SCODES = ['S036', 'S037', 'S040', 'S041', 'S042'];
const EPOCH = Date.UTC(1899, 11, 30);
const serial = (y: number, m: number, d: number): number => (Date.UTC(y, m - 1, d) - EPOCH) / 864e5;
const col = (n: number): string => {
  let s = '';
  let x = n;
  while (x > 0) {
    s = String.fromCharCode(65 + ((x - 1) % 26)) + s;
    x = Math.floor((x - 1) / 26);
  }
  return s;
};
const kindOf = (v: number | string | null): Kind =>
  v === null
    ? 'blank'
    : typeof v === 'string'
      ? v === '#N/A'
        ? 'na'
        : v.startsWith('#')
          ? 'value-error'
          : 'text'
      : v === 0
        ? 'zero'
        : v < 0
          ? 'negative'
          : 'number';

/** Deterministic Planned/Actual value of a slot; null = blank. */
function slot(
  code: number,
  s: number,
  report: number,
  measure: 'p' | 'a',
  sheet: string,
): number | null {
  if (report > 45) return null;
  if (s === 0 && report > 37) return null; // S036 stops reporting after 37
  if (s === 4 && report < 20) return null; // S042 starts at 20
  if (sheet === '700' && measure === 'a') return null; // fixed price: no actuals
  return ((code * 7 + s * 13 + report * 3 + (measure === 'a' ? 5 : 0)) % 23) - 2;
}

async function save(
  wb: InstanceType<typeof ExcelJS.Workbook>,
  name: string,
  expected: unknown,
): Promise<void> {
  const buf = await wb.xlsx.writeBuffer();
  writeFileSync(join(out, `${name}.xlsx`), new Uint8Array(buf as ArrayBuffer));
  writeFileSync(join(out, `${name}.expected.json`), `${JSON.stringify(expected, null, 2)}\n`);
  process.stdout.write(`wrote ${name}.xlsx\n`);
}

// ---------------------------------------------------------------------------------------------------
// PvA workbook

interface SheetSpec {
  name: string;
  width: number;
  labelOf: (pos: number) => number;
  blocks: {
    code: number;
    title: string;
    row: number;
    extraRow?: boolean;
    dupScode?: boolean;
    trapCells?: boolean;
  }[];
  allTablesRow: number;
  kpiLabelCol: number;
}

const SHEETS: SheetSpec[] = [
  {
    name: '610',
    width: 50,
    labelOf: (p) => (p <= 41 ? p : p + 2),
    blocks: [
      { code: 612, title: '612 - General Services', row: 6 },
      { code: 613, title: '613 - Deckhouse Outfitting', row: 21 },
    ],
    allTablesRow: 38,
    kpiLabelCol: 56, // BD → value BH
  },
  {
    name: '690',
    width: 52,
    labelOf: (p) => p,
    blocks: [
      { code: 693, title: '693 - Logistics & Transportation', row: 3, extraRow: true },
      {
        code: 697,
        title: '697 - Rigging & Transportation',
        row: 17,
        dupScode: true,
        trapCells: true,
      },
    ],
    allTablesRow: 34,
    kpiLabelCol: 58, // BF → value BJ
  },
  {
    name: '700',
    width: 52,
    labelOf: (p) => p,
    blocks: [{ code: 711, title: '711 - HVAC Contract', row: 4 }],
    allTablesRow: 21,
    kpiLabelCol: 58,
  },
];

function writeTeamSheet(ws: Worksheet, spec: SheetSpec, exp: Record<string, unknown>): void {
  ws.getCell('B1').value = 'Dashboard & charts →';
  const census: Record<Kind, number> = {
    number: 0,
    zero: 0,
    negative: 0,
    blank: 0,
    na: 0,
    'value-error': 0,
    text: 0,
  };
  let planned = 0;
  let actual = 0;
  let rows = 0;
  let hardcoded = 0;
  const lastReport = 45;
  for (const b of spec.blocks) {
    const r0 = b.row;
    ws.getCell(r0, 2).value = b.title;
    ws.getCell(r0, 3).value =
      spec.name === '690' ? 'Weekly Indirect (as reported)' : 'Weekly Direct';
    for (let p = 1; p <= spec.width; p++) ws.getCell(r0, 3 + p).value = `Week ${spec.labelOf(p)}`;
    let r = r0 + 1;
    const scodeRows: { s: number; pr: number; ar: number }[] = [];
    SCODES.forEach((sc, s) => {
      ws.getCell(r, 2).value = sc;
      ws.getCell(r, 3).value = 'Planned';
      ws.getCell(r + 1, 3).value = 'Actual';
      scodeRows.push({ s, pr: r, ar: r + 1 });
      r += 2;
    });
    if (b.dupScode) {
      // duplicated S-code rows (spec's "malformed block" trap): skipped defensively
      ws.getCell(r, 2).value = 'S037';
      ws.getCell(r, 3).value = 'Planned';
      ws.getCell(r, 4).value = 999;
      ws.getCell(r + 1, 3).value = 'Actual';
      ws.getCell(r + 1, 4).value = 999;
      r += 2;
    }
    if (b.extraRow) {
      ws.getCell(r, 2).value = 'Note';
      ws.getCell(r, 3).value = 'see PSR';
      r += 1;
    }
    const totalRow = r;
    ws.getCell(totalRow, 2).value = 'Total';
    ws.getCell(totalRow, 3).value = 'Total Planned';
    ws.getCell(totalRow + 1, 3).value = 'Total Actual';
    for (let p = 1; p <= spec.width; p++) {
      const rep = spec.labelOf(p);
      const c = 3 + p;
      let sp = 0;
      let sa = 0;
      let anyP = false;
      let anyA = false;
      for (const { s, pr, ar } of scodeRows) {
        let pv: number | string | null = slot(b.code, s, rep, 'p', spec.name);
        let av: number | string | null = slot(b.code, s, rep, 'a', spec.name);
        if (b.trapCells && s === 1 && rep === 5) pv = 'n.a.'; // text in a numeric slot
        if (b.trapCells && s === 1 && rep === 6) av = '#VALUE!';
        if (pv !== null) {
          if (typeof pv === 'string' && pv.startsWith('#'))
            ws.getCell(pr, c).value = { error: pv } as never;
          else ws.getCell(pr, c).value = pv;
        }
        if (av !== null) {
          if (typeof av === 'string' && av.startsWith('#'))
            ws.getCell(ar, c).value = { error: av } as never;
          else ws.getCell(ar, c).value = av;
        }
        census[kindOf(pv)]++;
        census[kindOf(av)]++;
        if (typeof pv === 'number') {
          sp += pv;
          planned += pv;
          anyP = true;
        }
        if (typeof av === 'number') {
          sa += av;
          actual += av;
          anyA = true;
        }
        if (rep <= lastReport || pv !== null || av !== null) rows++;
      }
      const letter = col(c);
      const hard = spec.name === '610' && p === 43 && b.code === 612;
      const setTotal = (rr: number, any: boolean, v: number): void => {
        if (hard) {
          ws.getCell(rr, c).value = v;
          hardcoded++;
        } else if (any)
          ws.getCell(rr, c).value = {
            formula: `SUM(${letter}${r0 + 1}:${letter}${totalRow - 1})`,
            result: v,
          };
        else ws.getCell(rr, c).value = { formula: 'NA()', result: { error: '#N/A' } } as never;
      };
      setTotal(totalRow, anyP, sp);
      setTotal(totalRow + 1, anyA, sa);
    }
  }
  // ALL TABLES (labels wrong on 610: positions 44..50 labelled 46..52)
  const at = spec.allTablesRow;
  ws.getCell(at, 2).value = `${spec.name} – ALL TABLES`;
  ws.getCell(at, 3).value = 'Weekly total';
  for (let p = 1; p <= spec.width; p++)
    ws.getCell(at, 3 + p).value = `Week ${spec.name === '610' && p >= 44 ? p + 2 : p}`;
  ['Total Planned', 'Total Actual', 'Cumulative Planned', 'Cumulative Actual'].forEach((l, i) => {
    ws.getCell(at + 1 + i, 2).value = l;
    ws.getCell(at + 1 + i, 4).value = { formula: 'NA()', result: { error: '#N/A' } } as never;
  });
  // dashboard KPI
  ws.getCell(9, spec.kpiLabelCol).value = 'Weeks actual > planned';
  if (spec.name === '700') ws.getCell(9, spec.kpiLabelCol + 4).value = 'n/a';
  else
    ws.getCell(9, spec.kpiLabelCol + 4).value = {
      formula: 'SUMPRODUCT(--(IFERROR(D1:D2,0)>0))',
      result: { error: '#VALUE!' },
    } as never;
  exp[spec.name] = {
    blocks: spec.blocks.length,
    rows,
    planned,
    actual,
    census,
    hardcoded,
    width: spec.width,
  };
}

const PSR_HEADER = [
  'Week',
  'Report Week',
  'Report Date',
  'Ship',
  'Ship Name',
  'Level',
  'Category No',
  'Category',
  'Group No',
  'Group',
  'Code',
  'Description',
  'Coordinator',
  'Class',
  'Class Basis',
  'Budget',
  '% Comp',
  'Overall Actual',
  'Overall Progress',
  'Overall Prod %',
  'Period Actual',
  'Period Progress',
  'Period Prod %',
  'Source',
  'Derived',
  'Note',
];
const SHIP_NAMES: Record<string, string> = {
  S036: 'NSMV IV',
  S037: 'NSMV V',
  S040: 'CV3600 Aloha Class-L I',
  S041: 'CV3600 Aloha Class-L II',
  S042: 'CV3600 Aloha Class-L II',
  ALL: 'All Ships (S.036-42)',
};
const label = (n: number): string => (n === 1 ? '2552 - 2601' : `26${String(n).padStart(2, '0')}`);
/** Sunday of report n (report 1 ends Sun 2026-01-04). */
const sunday = (n: number): number => serial(2026, 1, 4) + (n - 1) * 7;
const mdy = (s: number): string => {
  const d = new Date(EPOCH + s * 864e5);
  return `${d.getUTCMonth() + 1}/${d.getUTCDate()}/${d.getUTCFullYear()}`;
};

function writePsr(ws: Worksheet, sideTable: boolean, exp: Record<string, unknown>): void {
  PSR_HEADER.forEach((h, i) => (ws.getCell(1, i + 1).value = h));
  let r = 2;
  const levels: Record<string, number> = {};
  let blankDates = 0;
  let dupes = 0;
  let derived = 0;
  const shipsByReport: Record<number, string[]> = {};
  const add = (v: Record<string, string | number | null>): void => {
    PSR_HEADER.forEach((h, i) => {
      const x = v[h];
      if (x !== null && x !== undefined) ws.getCell(r, i + 1).value = x;
    });
    levels[String(v.Level)] = (levels[String(v.Level)] ?? 0) + 1;
    r++;
  };
  for (let n = 1; n <= 45; n++) {
    const ships = SCODES.filter((s, i) => !(i === 0 && n > 37) && !(i === 4 && n < 20));
    if (n >= 19) ships.unshift('ALL');
    shipsByReport[n] = [...ships].sort();
    for (const ship of ships) {
      const date = n === 40 ? null : mdy(sunday(n) + 2);
      if (date === null) blankDates += ship === 'ALL' ? 1 : 0;
      const base = {
        Week: n,
        'Report Week': label(n),
        'Report Date': date,
        Ship: ship,
        'Ship Name': SHIP_NAMES[ship]!,
        Source: `${n}.pdf`,
      } as Record<string, string | number | null>;
      const rowsBefore = r;
      add({
        ...base,
        Level: 'Yard Total',
        Description: 'Yard Total',
        'Overall Progress': 100,
        'Period Actual': 10,
        'Period Progress': 12,
      });
      if (ship === 'ALL') {
        if (date === null) blankDates += 0;
        continue;
      }
      add({
        ...base,
        Level: 'Category',
        'Category No': '1',
        Category: 'Management',
        Code: '1',
        Description: 'Management',
        'Period Progress': 1,
        'Period Actual': 1,
      });
      add({
        ...base,
        Level: 'Code',
        'Category No': '1',
        Category: 'Management',
        Code: '150',
        Description: 'Project Management',
        'Period Progress': 1,
        'Period Actual': 1,
      });
      const s = SCODES.indexOf(ship);
      const direct = n <= 5 ? 'PRODUCTION TOTAL' : 'PRODUCTION TOTAL (DIRECT)';
      const basis = n <= 5 ? 'Inferred by code (report not split)' : 'Reported';
      add({
        ...base,
        Level: 'Category',
        'Category No': '6',
        Category: direct,
        Code: '6',
        Description: direct,
        'Period Progress': 5,
        'Period Actual': 5,
      });
      add({
        ...base,
        Level: 'Group',
        'Category No': '6',
        Category: direct,
        'Group No': '61',
        Group: 'DOCK OUTFITTING',
        Code: '61',
        Description: 'DOCK OUTFITTING',
        'Period Progress': 5,
        'Period Actual': 5,
      });
      for (const code of [612, 613]) {
        const sheetPos = n; // 610 labels = report index
        const pv = n === 42 || n === 43 ? 77 : slot(code, s, sheetPos, 'p', '610');
        const av = n === 42 || n === 43 ? 66 : slot(code, s, sheetPos, 'a', '610');
        add({
          ...base,
          Level: 'Code',
          'Category No': '6',
          Category: direct,
          'Group No': '61',
          Group: 'DOCK OUTFITTING',
          Code: String(code),
          Description:
            code === 612 && ship === 'S040' && n >= 3
              ? 'Deck Machinery'
              : code === 612
                ? 'General Services'
                : 'Deckhouse Outfitting',
          Class: 'Direct',
          'Class Basis': basis,
          'Period Actual': av,
          'Period Progress': pv ?? 0,
        });
      }
      if (n >= 6) {
        add({
          ...base,
          Level: 'Category',
          'Category No': '6',
          Category: 'PRODUCTION TOTAL (INDIRECT)',
          Code: '6',
          Description: 'PRODUCTION TOTAL (INDIRECT)',
          Class: 'Indirect',
          'Class Basis': 'Reported',
          'Period Progress': 3,
          'Period Actual': 3,
        });
        add({
          ...base,
          Level: 'Group',
          'Category No': '6',
          Category: 'PRODUCTION TOTAL (INDIRECT)',
          'Group No': '69',
          Group: 'SERVICES & MAINTENANCE',
          Code: '69',
          Description: 'SERVICES',
          'Period Progress': 3,
          'Period Actual': 3,
        });
        add({
          ...base,
          Level: 'Code',
          'Category No': '6',
          Category: 'PRODUCTION TOTAL (INDIRECT)',
          'Group No': '69',
          Group: 'SERVICES & MAINTENANCE',
          Code: '699',
          Description: 'Accuracy control',
          Class: 'Indirect',
          'Class Basis': 'Reported',
          'Period Progress': 3,
          'Period Actual': 3,
        });
        if (n === 26 || n === 27) {
          add({
            ...base,
            Level: 'Group',
            'Category No': '6',
            Category: direct,
            'Group No': '669',
            Group: 'T&M Turnkey Scope',
            Code: '669',
            Description: 'T&M Turnkey Scope',
            'Period Progress': 1,
            'Period Actual': 1,
          });
          add({
            ...base,
            Level: 'Code',
            'Category No': '6',
            Category: direct,
            'Group No': '669',
            Group: 'T&M Turnkey Scope',
            Code: '699',
            Description: 'T&M Turnkey Scope',
            Class: 'Direct',
            'Class Basis': 'Reported',
            'Period Progress': 1,
            'Period Actual': 1,
          });
          dupes++;
        }
      }
      add({
        ...base,
        Level: 'Category',
        'Category No': '7',
        Category: 'FIXED PRICE LABOR CONTRACTS',
        Code: '7',
        Description: 'FIXED PRICE',
        Class: 'Fixed price',
        'Class Basis': 'Reported',
        'Period Progress': 4,
      });
      add({
        ...base,
        Level: 'Code',
        'Category No': '7',
        Category: 'FIXED PRICE LABOR CONTRACTS',
        Code: '711',
        Description: 'HVAC Contract',
        Class: 'Fixed price',
        'Class Basis': 'Reported',
        'Period Progress': slot(711, s, n, 'p', '700') ?? 0,
      });
      if (n === 26 && ship === 'S040') {
        add({
          ...base,
          Level: 'Code',
          'Category No': '7',
          Category: 'FIXED PRICE LABOR CONTRACTS',
          'Group No': '74',
          Code: '753',
          Description: 'Outside Paint',
          Class: 'Fixed price',
          'Class Basis': 'Reported',
          'Period Progress': 2,
          Derived: 'Yes',
          Note: 'Line missing from ship page; recovered as All Ships minus other ships',
        });
        derived++;
      }
      if (date === null) blankDates += r - rowsBefore;
    }
  }
  if (sideTable) {
    [
      'Week',
      'Report week',
      'Report date',
      'Ships with own page',
      'Code rows',
      'Recovered (derived) rows',
    ].forEach((h, i) => (ws.getCell(1, 30 + i).value = h));
    for (let n = 1; n <= 45; n++) {
      ws.getCell(n + 1, 30).value = n;
      ws.getCell(n + 1, 31).value = label(n);
      const c = ws.getCell(n + 1, 32);
      c.value = new Date(EPOCH + (sunday(n) + 2) * 864e5);
      c.numFmt = 'yyyy-mm-dd';
      ws.getCell(n + 1, 33).value = shipsByReport[n]!.filter((x) => x !== 'ALL').length;
      ws.getCell(n + 1, 34).value = 10;
      ws.getCell(n + 1, 35).value = n === 26 ? 1 : 0;
    }
  }
  exp.psr = { rows: r - 2, levels, blankDates, duplicateKeys: dupes, derived, shipsByReport };
}

async function pvaWorkbook(): Promise<void> {
  const wb = new ExcelJS.Workbook();
  const exp: Record<string, unknown> = {};
  for (const s of SHEETS) writeTeamSheet(wb.addWorksheet(s.name), s, exp);
  writePsr(wb.addWorksheet('Raw Data (Parsed)'), true, exp);
  const rv = wb.addWorksheet('610-690 Review', { state: 'hidden' });
  rv.getCell('A1').value = '610–690 | TRENDS & DATA CONFIDENCE';
  rv.getCell('A2').value = 'PLANNED HOURS';
  rv.getCell('A3').value = { formula: 'SUM(C37:C38)', result: 123 };
  rv.getCell('D2').value = 'WORKED HOURS';
  rv.getCell('D3').value = 456;
  rv.getCell('A7').value = 'TIMING | W14+W36 account for 1.0% of Planned hours.';
  [
    'Sheet',
    'Team / workstream',
    'Planned hrs',
    'Worked hrs',
    'Planned / worked',
    'Worked − Planned',
    'Data confidence',
  ].forEach((h, i) => (rv.getCell(36, i + 1).value = h));
  rv.getCell('A37').value = 610;
  rv.getCell('B37').value = '612 - General Services';
  rv.getCell('G37').value = 'Review';
  rv.getCell('A38').value = 610;
  rv.getCell('B38').value = '613 - Deckhouse Outfitting';
  rv.getCell('G38').value = 'Good';
  rv.getCell('L39').value = 10;
  rv.getCell('A105').value = 'Numeric-slot inspection | 1 slot';
  wb.addWorksheet('Productivity Report').getCell('B2').value = 'Ⅰ. Weekly Production Output Status';
  wb.addWorksheet('TEMP Dashboard').getCell('C1').value = 'Overall';
  const cum = wb.addWorksheet('610 Project Cumulative Data', { state: 'hidden' });
  cum.getCell('A1').value = 'S036 - cumulative hours';
  cum.getCell('B2').value = { formula: "SUM('610'!$D7:D7)" } as never; // no cached value
  cum.getCell('B3').value = { formula: "SUM('610'!$D8:D8)" } as never;
  await save(wb, 'pva-mini', exp);

  const psrOnly = new ExcelJS.Workbook();
  const e2: Record<string, unknown> = {};
  writePsr(psrOnly.addWorksheet('PSR extract'), false, e2);
  await save(psrOnly, 'psr-only', e2);
}

// ---------------------------------------------------------------------------------------------------
// P6 exports

const ASG_HEADER = [
  'Project',
  'task_id',
  'taskrsrc_id',
  'Activity ID',
  'Activity Name',
  'Status',
  'Activity Type',
  'WBS',
  'Team',
  'Department',
  'Location',
  'Resource ID',
  'Role',
  'Budget Hrs',
  'Actual Hrs',
  'Remaining Hrs',
  'Planned Start',
  'Planned Finish',
  'Actual Start',
  'Actual Finish',
  'Remaining Start',
  'Remaining Finish',
  'Early Start',
  'Early Finish',
  'Late Finish',
  'Total Float Hrs',
  'Calendar Hrs/Week',
  'Data Date',
];
const DD = serial(2026, 11, 15); // 46341
type Row = (string | number | null)[];

function assignmentRows(): Row[] {
  const rows: Row[] = [];
  const st = DD + 1.25; // 16 Nov 06:00
  const fin = (d: number): number => d + 0.6041666666666666;
  const add = (p: Partial<Record<string, string | number | null>>): void => {
    rows.push(ASG_HEADER.map((h) => (p[h] === undefined ? null : p[h]!)));
  };
  // In progress, overdue (starts 16 Nov 06:00), finishes in the first week
  add({
    Project: 'S.040',
    task_id: 1,
    taskrsrc_id: 101,
    'Activity ID': 'A100',
    'Activity Name': 'Fit pipes [6100]',
    Status: 'In Progress',
    'Activity Type': 'TT_Task',
    WBS: 'S.040.07.Z01.DCNS.OUT.00',
    Team: '612',
    Department: '6100',
    Location: 'L0/M0',
    'Resource ID': '612',
    'Budget Hrs': 100,
    'Actual Hrs': 80,
    'Remaining Hrs': 40,
    'Planned Start': DD - 30.75,
    'Planned Finish': fin(DD + 3),
    'Actual Start': DD - 30,
    'Remaining Start': st,
    'Remaining Finish': fin(DD + 3),
    'Early Start': st,
    'Early Finish': fin(DD + 3),
    'Late Finish': fin(DD + 40),
    'Total Float Hrs': 80,
    'Calendar Hrs/Week': 40,
    'Data Date': DD,
  });
  // Not started, later, department-level team code, numeric-looking activity id, blank department
  add({
    Project: 'S.041',
    task_id: 2,
    taskrsrc_id: 102,
    'Activity ID': '20001',
    'Activity Name': 'Paint hall prep',
    Status: 'Not Started',
    'Activity Type': 'TT_Task',
    WBS: 'S.041.07.ZOO.EA00.002.01',
    Team: '6100',
    Department: null,
    'Resource ID': '610',
    'Budget Hrs': 0,
    'Actual Hrs': 0,
    'Remaining Hrs': 50,
    'Planned Start': DD + 20.25,
    'Planned Finish': fin(DD + 40),
    'Remaining Start': DD + 20.25,
    'Remaining Finish': fin(DD + 45),
    'Early Start': DD + 20.25,
    'Early Finish': fin(DD + 45),
    'Late Finish': fin(DD + 60),
    'Total Float Hrs': null,
    'Calendar Hrs/Week': 40,
    'Data Date': DD,
  });
  // Completed, 48-hour calendar team 671
  add({
    Project: 'S.042',
    task_id: 3,
    taskrsrc_id: 103,
    'Activity ID': 'P300',
    'Activity Name': 'Blast [6700]',
    Status: 'Completed',
    'Activity Type': 'TT_Task',
    WBS: 'S.042.07.BLK.H11C.STR.14',
    Team: '671',
    Department: '6700',
    Role: 'Paint',
    'Resource ID': '671',
    'Budget Hrs': 200,
    'Actual Hrs': 230,
    'Remaining Hrs': 0,
    'Planned Start': DD - 100.25,
    'Planned Finish': fin(DD - 90),
    'Actual Start': DD - 100,
    'Actual Finish': DD - 88,
    'Calendar Hrs/Week': 48,
    'Data Date': DD,
  });
  // Not started with float, calendar 48 (float weeks ÷ 48), fixed price team
  add({
    Project: 'S.040',
    task_id: 4,
    taskrsrc_id: 104,
    'Activity ID': 'F711',
    'Activity Name': 'HVAC',
    Status: 'Not Started',
    'Activity Type': 'TT_Task',
    WBS: 'S.040.07.TAC.1000.001.02',
    Team: '711',
    Department: '7100',
    'Resource ID': '720',
    'Budget Hrs': 1000,
    'Actual Hrs': 0,
    'Remaining Hrs': 1000,
    'Planned Start': DD + 1.25,
    'Planned Finish': fin(DD + 100),
    'Remaining Start': DD + 1.25,
    'Remaining Finish': fin(DD + 110),
    'Early Start': DD + 1.25,
    'Early Finish': fin(DD + 110),
    'Late Finish': fin(DD + 120),
    'Total Float Hrs': 96,
    'Calendar Hrs/Week': 48,
    'Data Date': DD,
  });
  for (let i = 0; i < 8; i++) {
    add({
      Project: i % 2 ? 'S.041' : 'S.040',
      task_id: 10 + i,
      taskrsrc_id: 200 + i,
      'Activity ID': `B${i}`,
      'Activity Name': `Weld block ${i} [6400]`,
      Status: 'Not Started',
      'Activity Type': 'TT_Task',
      WBS: `${i % 2 ? 'S.041' : 'S.040'}.07.BLK.B1${i}C.00${i}.0${i}`,
      Team: `64${i + 1}`,
      Department: '6400',
      'Resource ID': `64${i + 1}`,
      'Budget Hrs': 100 + i,
      'Actual Hrs': 0,
      'Remaining Hrs': 120 + i,
      'Planned Start': DD + 10.25 + i,
      'Planned Finish': fin(DD + 30 + i),
      'Remaining Start': DD + 10.25 + i,
      'Remaining Finish': fin(DD + 31 + i),
      'Early Start': DD + 10.25 + i,
      'Early Finish': fin(DD + 31 + i),
      'Late Finish': fin(DD + 50),
      'Total Float Hrs': -8 * i,
      'Calendar Hrs/Week': 40,
      'Data Date': DD,
    });
  }
  return rows;
}

const HIST_HEADER = [
  'Project',
  'Project Group',
  'Period Name',
  'Period Start',
  'Period End',
  'Team',
  'Actual Hrs',
  'Activities Worked',
];

function historyRows(): Row[] {
  const rows: Row[] = [];
  const iso = (s: number): string => new Date(EPOCH + s * 864e5).toISOString().slice(0, 10);
  const firstMonday = DD - 6 - 7 * 9; // Monday ten weeks before the data-date week
  for (let w = 0; w < 14; w++) {
    if (w === 4) continue; // a missing week
    const start = firstMonday + 7 * w;
    for (const team of ['612', '641', '6100']) {
      for (const proj of ['S.040', 'S.041', 'ST01', 'T.120', 'ST02', 'T.121', 'S.038']) {
        if ((proj === 'ST02' || proj === 'T.121') && w > 1) continue;
        const fam = {
          'S.040': 1,
          'S.041': 2,
          ST01: 3,
          'T.120': 3,
          ST02: 4,
          'T.121': 4,
          'S.038': 5,
        }[proj]!;
        const hrs =
          ((w * 31 + team.length * 17 + fam * 11) % 90) - (w === 7 && team === '612' ? 120 : 0);
        rows.push([
          proj,
          ['S.040', 'S.041'].includes(proj) ? 'In Scope' : 'Other Project',
          iso(start),
          start,
          start + 6,
          team,
          hrs,
          1 + (w % 5),
        ]);
        if (proj === 'S.041')
          rows.push([
            'S.041-1',
            'Other Project',
            iso(start),
            start,
            start + 6,
            team,
            hrs,
            1 + (w % 5),
          ]);
      }
    }
  }
  return rows;
}

async function p6Files(): Promise<void> {
  const asg = assignmentRows();
  const hist = historyRows();
  const counted = (p: string) =>
    [
      'S.033',
      'S.034',
      'S.035',
      'S.036',
      'S.037',
      'S.038',
      'S.040',
      'S.041',
      'S.042',
      'ST02',
      'T.120',
      'T.121',
    ].includes(p);
  const exp = {
    assignments: asg.length,
    history: hist.length,
    dataDate: '2026-11-15',
    overdue: asg.filter((r) => r[20] !== null && Math.floor(r[20] as number) <= DD + 1).length,
    remaining600s: asg
      .filter((r) => String(r[8]).startsWith('6'))
      .reduce((s, r) => s + (r[15] as number), 0),
    afterDataDate: hist.filter((r) => (r[3] as number) > DD).length,
    negativeHistory: hist.filter((r) => (r[6] as number) < 0).length,
    countedRows: hist.filter((r) => counted(String(r[0]))).length,
  };
  const wb = new ExcelJS.Workbook();
  const q2 = wb.addWorksheet('Query2');
  q2.addTable({
    name: 'Query2',
    ref: 'A1',
    headerRow: true,
    columns: ASG_HEADER.map((name) => ({ name })),
    rows: asg,
  });
  // date formats only on the first rows (the refresh-extended rows have none)
  for (let r = 2; r <= 3; r++)
    for (let c = 17; c <= 28; c++) q2.getCell(r, c).numFmt = 'm/d/yy h:mm';
  const q3 = wb.addWorksheet('Query3');
  // reordered columns + an extra column (header matching)
  const order = [0, 1, 2, 3, 4, 6, 5, 7];
  const header3 = [...order.map((i) => HIST_HEADER[i]!), 'Comment'];
  q3.addTable({
    name: 'Query3',
    ref: 'A1',
    headerRow: true,
    columns: header3.map((name) => ({ name })),
    rows: hist.map((r) => [...order.map((i) => r[i]!), null]),
  });
  await save(wb, 'p6-queries', exp);

  // Rebalancing workbook (one pull + Inputs; counted list without T.120)
  const rb = new ExcelJS.Workbook();
  const inp = rb.addWorksheet('Inputs');
  const set = (ref: string, v: string | number | Date | null): void => {
    inp.getCell(ref).value = v;
  };
  set('B1', 'Inputs');
  set('B4', '1. Projects and priority');
  set('B5', 'Project (P6 short name)');
  [
    ['S.040', 1, new Date(Date.UTC(2027, 2, 31))],
    ['S.041', 2, new Date(Date.UTC(2027, 8, 30))],
    ['S.042', 3, null],
  ].forEach(([p, pr, d], i) => {
    set(`B${6 + i}`, p as string);
    set(`C${6 + i}`, pr as number);
    set(`D${6 + i}`, d as Date | null);
  });
  set('B9', 'Priority check');
  set('D9', 'OK');
  set('B12', 'Margin method – 600s Production');
  set('C12', 'Custom');
  set('C13', 0.1);
  set('C14', 0);
  set('C15', 0.4);
  set('C16', 'Not-started work only');
  set('D17', 0.2);
  set('D18', 0.1);
  set('B21', 'Capacity basis');
  set('C21', 'Manual');
  set('C22', 5000);
  set('C23', 1.1);
  set('C24', 100);
  set('C25', 40);
  set('D26', 5500);
  set('B29', 'Demand basis');
  set('C29', 'Curve');
  set('C30', 'Flat');
  set('C31', 0.2);
  set('B36', 'Target completion date');
  set('C36', new Date(Date.UTC(2028, 3, 30)));
  set('C37', '64');
  set('D38', new Date(Date.UTC(2026, 10, 15)));
  set('D39', new Date(Date.UTC(2026, 10, 16)));
  set('D40', 7);
  set('B43', 'Trade family (first 2 digits of Team)');
  set('H43', 'Hulls counted in capacity history');
  [
    ['60', 'Production general'],
    ['61', 'Outfitting'],
    ['64', 'Section assembly'],
  ].forEach(([c, n], i) => {
    set(`B${44 + i}`, c!);
    set(`C${44 + i}`, n!);
  });
  ['S.038', 'S.040', 'S.041', 'ST02', 'T.121'].forEach((h, i) => set(`H${44 + i}`, h));
  set('J44', '607');
  set('J45', 655);
  set('M44', '612');
  set('M45', '~');
  for (const n of ['Results', 'Bottlenecks', '600 Rebalance', 'Trades', 'Capacity'])
    rb.addWorksheet(n).getCell('A1').value = n;
  const pd = rb.addWorksheet('P6_Data');
  pd.addTable({
    name: 'Query2',
    ref: 'A1',
    headerRow: true,
    columns: ASG_HEADER.map((name) => ({ name })),
    rows: asg.map((r, i) => (i === 0 ? r.map((v, k) => (k === 8 ? 612 : v)) : r)),
  });
  const ph = rb.addWorksheet('P6_History');
  ph.addTable({
    name: 'Query3',
    ref: 'A1',
    headerRow: true,
    columns: HIST_HEADER.map((name) => ({ name })),
    rows: hist,
  });
  rb.addWorksheet('P6_Queries').getCell('B3').value = 'Rebuild instructions';
  rb.addWorksheet('Directions').getCell('A1').value = 'How to use';
  const counted2 = (p: string) => ['S.038', 'S.040', 'S.041', 'ST02', 'T.121'].includes(p);
  await save(rb, 'rebalancing-mini', {
    ...exp,
    countedRows: hist.filter((r) => counted2(String(r[0]))).length,
    teamNumericRows: 1,
  });

  const unknown = new ExcelJS.Workbook();
  unknown.addWorksheet('Notes').getCell('A1').value = 'Nothing to see';
  await save(unknown, 'unknown', { rejected: true });
}

await pvaWorkbook();
await p6Files();
