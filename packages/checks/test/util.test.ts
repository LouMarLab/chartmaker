import { describe, expect, it } from 'vitest';
import {
  endOfMonth,
  isoToSerial,
  isoWeekKeyOfSerial,
  mondayOfIsoWeek,
  serialToIso,
  timeOfDay,
  weekdayMon0,
  weekdayName,
} from '../src/util/dates';
import {
  fmtHours,
  fmtPct,
  fmtRatio,
  formatNumber,
  renderTemplate,
  weekListText,
} from '../src/util/format';
import {
  listT,
  makeFinding,
  makeResult,
  notEnoughData,
  numT,
  textT,
  thresholdText,
  weekListT,
  highestSeverity,
} from '../src/util/result';
import {
  compareCodes,
  groupBy,
  mad,
  median,
  modifiedZ,
  percentile,
  ratio,
  roundHalfAway,
  sum,
} from '../src/util/stats';
import { chronological, refRow, refText, teamLabel, titleName } from '../src/util/bundles';
import { createContext, getCheck } from '../src';
import { emptyBundle } from './adapter';

describe('dates', () => {
  it('serials, ISO dates and weekdays (46341 = Sun 15 Nov 2026)', () => {
    expect(serialToIso(46341.75)).toBe('2026-11-15');
    expect(isoToSerial('2026-11-15')).toBe(46341);
    expect(isoToSerial('nope')).toBeNull();
    expect(weekdayMon0(46341)).toBe(6);
    expect(weekdayMon0(46342.25)).toBe(0);
    expect(weekdayName('2026-01-06')).toBe('Tue');
    expect(weekdayName('x')).toBe('');
    expect(timeOfDay(46342.25)).toBe('06:00');
    expect(timeOfDay(46342 + 0.6041667)).toBe('14:30');
    expect(endOfMonth(isoToSerial('2028-02-10')!)).toBe(isoToSerial('2028-02-29'));
  });
  it('ISO weeks incl. W53 2026 and the year boundary', () => {
    expect(isoWeekKeyOfSerial(isoToSerial('2026-01-04')!)).toBe('2026-W01');
    expect(isoWeekKeyOfSerial(isoToSerial('2025-12-22')!)).toBe('2025-W52');
    expect(isoWeekKeyOfSerial(isoToSerial('2026-12-31')!)).toBe('2026-W53');
    expect(isoWeekKeyOfSerial(isoToSerial('2027-01-04')!)).toBe('2027-W01');
    expect(serialToIso(mondayOfIsoWeek('2026-W53')!)).toBe('2026-12-28');
    expect(serialToIso(mondayOfIsoWeek('2026-W01')!)).toBe('2025-12-29');
    expect(mondayOfIsoWeek('2026-53')).toBeNull();
  });
});

describe('format', () => {
  it('Excel-style codes, half away from zero', () => {
    expect(formatNumber(0.6431, '0%')).toBe('64%');
    expect(formatNumber(0.3265632, '0.0%')).toBe('32.7%');
    expect(formatNumber(1.6409, '0.00')).toBe('1.64');
    expect(formatNumber(1234567.5, '#,##0')).toBe('1,234,568');
    expect(formatNumber(-1500, '#,##0')).toBe('-1,500');
    expect(formatNumber(-0.4, '0')).toBe('0');
    expect(formatNumber(0.125, '0.00')).toBe('0.13');
    expect(formatNumber(12.34567, 'General')).toBe('12.3457');
    expect(formatNumber(0.5, 'xx%')).toBe('50%');
    expect(formatNumber(Infinity)).toBe('Infinity');
    expect(fmtHours(9.5)).toBe('10');
    expect(fmtPct(0.0747, 2)).toBe('7.47%');
    expect(fmtPct(0.5, 0)).toBe('50%');
    expect(fmtRatio(0.8767)).toBe('0.88');
  });
  it('templates and week lists', () => {
    expect(
      renderTemplate('{a} {b:0%} {c:#,##0} {d} {missing} {n}', {
        a: 'x',
        b: 0.5,
        c: 1234,
        d: null,
        n: 2,
      }),
    ).toBe('x 50% 1,234  {missing} 2');
    expect(weekListText([14, 36])).toBe('W14 and W36');
    expect(weekListText([1, 2, 3])).toBe('W1, W2 and W3');
    expect(weekListText([7])).toBe('W7');
  });
});

describe('stats', () => {
  it('median, percentile, MAD, modified z, ratio, rounding, grouping, code order', () => {
    expect(sum([1, 2, 3])).toBe(6);
    expect(median([])).toBeNull();
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 2, 3])).toBe(2.5);
    expect(percentile([], 0.5)).toBeNull();
    expect(percentile([1, 2, 3, 4, 5], 0.99)).toBeCloseTo(4.96);
    expect(percentile([1, 2], 2)).toBe(2);
    expect(mad([])).toBeNull();
    expect(mad([1, 2, 3, 4, 100])).toBe(1);
    expect(modifiedZ([5, 5, 5])).toBeNull();
    expect(modifiedZ([1, 2, 3])![2]).toBeCloseTo(0.6745);
    expect(ratio(1, 0)).toBeNull();
    expect(ratio(1, 4)).toBe(0.25);
    expect(roundHalfAway(-2.5)).toBe(-3);
    expect(roundHalfAway(1.005, 2)).toBe(1.01);
    expect([...groupBy([1, 2, 3], (x) => (x % 2 ? 'odd' : 'even')).keys()]).toEqual([
      'odd',
      'even',
    ]);
    expect(['6100', '612', 'P600', '7', 'A'].sort(compareCodes)).toEqual([
      '7',
      '612',
      '6100',
      'A',
      'P600',
    ]);
  });
});

describe('result helpers and bundle helpers', () => {
  const def = getCheck('PVA-01')!.definition;
  it('threshold accessors', () => {
    expect(numT({ a: '0.5' }, 'a')).toBe(0.5);
    expect(numT({ a: 'x' }, 'a', 3)).toBe(3);
    expect(textT({ a: 5 }, 'a')).toBe('5');
    expect(textT({}, 'a', 'd')).toBe('d');
    expect(listT({ a: 7 }, 'a')).toEqual(['7']);
    expect(listT({}, 'a', ['z'])).toEqual(['z']);
    expect(weekListT({ w: ['W14', '36', 'x', '0'] }, 'w')).toEqual([14, 36]);
    expect(thresholdText(['693', '697'])).toBe('693, 697');
    expect(thresholdText(undefined)).toBe('');
    expect(thresholdText(0.2)).toBe('0.2');
  });
  it('findings and results', () => {
    const f = makeFinding(
      def,
      { under: 0.85 },
      { key: 'k', severity: 'info', message: 'm', hours: NaN, datasetId: 'd' },
    );
    expect(f).toMatchObject({
      id: 'PVA-01:d:k',
      entity: { kind: 'workstream', key: 'k' },
      showMe: { chartPresetId: 'pva.ratio.byWorkstream', datasetId: 'd' },
    });
    expect(f.hours).toBeUndefined();
    const r = makeResult(def, {}, [f, { ...f, severity: 'high', hours: -5 }], {
      datasetIds: ['d'],
      value: 1,
      summary: 's',
    });
    expect(r).toMatchObject({
      status: 'finding',
      severity: 'high',
      hoursInvolved: 5,
      value: 1,
      summary: 's',
      counts: { findings: 2 },
    });
    expect(makeResult(def, {}, [], { datasetIds: [], severity: 'info' }).status).toBe('finding');
    expect(makeResult(def, {}, [], { datasetIds: [] }).status).toBe('ok');
    expect(notEnoughData(def, {}, 'why').summary).toBe('Not enough data: why.');
    expect(highestSeverity([])).toBe('ok');
  });
  it('bundle helpers', () => {
    expect(titleName('612 - General Services', '612')).toBe('General Services');
    expect(titleName('754 T&C Marine Engineer', '754')).toBe('T&C Marine Engineer');
    expect(titleName('Other', '612')).toBe('Other');
    expect(refText({ fileName: 'f', sheet: '610', range: 'G37:G38' })).toBe('610!G37:G38');
    expect(refText({ fileName: 'f', sheet: 'P6_Data', row: 5 })).toBe('P6_Data!row 5');
    expect(refRow({ fileName: 'f', sheet: 's', cell: 'B12' })).toBe(12);
    expect(refRow(undefined)).toBe(Infinity);
    const a = emptyBundle('p6-history', 'a', 'a', '2026-11-30T00:00:00Z');
    const b = emptyBundle('p6-history', 'b', 'b', '2026-11-20T00:00:00Z');
    const c = emptyBundle('p6-history', 'c', 'c', '2026-11-30T00:00:00Z');
    expect(chronological([a, b, c]).map((x) => x.meta.id)).toEqual(['b', 'a', 'c']);
    a.tables.dim_team = [
      {
        code: '618',
        name: 'E/R Final',
        nameHistory: [],
        hasNameDrift: false,
        family: '61',
        department: '6100',
        class: 'Direct',
        isSupervisor: false,
        isDepartmentCode: false,
        comparableForProductivity: true,
        sources: [],
      },
    ];
    const ctx = createContext([a]).ctx;
    expect(teamLabel(ctx, '618')).toBe('618 E/R Final');
    expect(teamLabel(ctx, '619')).toBe('619');
  });
});
