/**
 * Axis scales: thin wrappers over d3-scale that add Excel-like nice bounds, display units, reversed axes, date
 * axes with ISO-week-aware ticks and category (band) axes with Excel gap width / overlap.
 *
 * Every scale maps a numeric value to a pixel. Category scales map the category **index**.
 *
 * @packageDocumentation
 */
import { scaleLinear, scaleLog } from 'd3-scale';
import type { AxisId, AxisSpec, DateBaseUnit, SceneScaleInfo } from '@chartmaker/contracts';
import {
  DAY_MS,
  WEEK_MS,
  addMonths,
  isoWeekOf,
  parseDateValue,
  startOfDay,
  startOfIsoWeek,
  startOfMonth,
  startOfQuarter,
  startOfYear,
} from '../format/dates.js';
import { DISPLAY_UNITS, autoNumberFormat, createFormatter } from '../format/number-format.js';
import type { Formatter } from '../format/number-format.js';
import { niceLinear, niceLog, targetTickCount } from './nice.js';

/** Scale kinds. */
export type ScaleKind = 'linear' | 'log' | 'date' | 'category';

/** A labelled tick. `pos` is the pixel position of the label anchor. */
export interface Tick {
  value: number;
  pos: number;
  label: string;
}

/** A built axis scale. */
export interface AxisScale {
  axis: AxisId;
  kind: ScaleKind;
  orientation: 'horizontal' | 'vertical';
  /** Pixel positions of domain start / end (after `reverse`). */
  range: [number, number];
  /** Numeric domain (category: [0, n−1]). */
  domain: [number, number];
  /** Category keys and labels (category scales only). */
  categories: string[];
  /** Value → pixel. Category scales take the category index. */
  map(value: number): number;
  /** Pixel → value (category: fractional index). */
  invert(px: number): number;
  /** Category band step (px) or, for date axes, the width of one base unit. 0 for linear/log. */
  step: number;
  /** Labelled major ticks. */
  ticks: Tick[];
  /** Pixel positions of major tick marks / gridlines. */
  majorPositions: number[];
  /** Pixel positions of minor tick marks / gridlines. */
  minorPositions: number[];
  /** Formats a raw value on this axis (applies display units). */
  format: Formatter;
  /** Pixel position of the value where the perpendicular axis / bar baseline sits. */
  baseline: number;
  /** Date base unit (date scales). */
  baseUnit?: DateBaseUnit;
  /** Display-units label, e.g. "Thousands". */
  unitsLabel?: string;
  logBase?: number;
  /** Serializable description. */
  info(field?: string): SceneScaleInfo;
}

/** Inputs shared by all builders. */
export interface ScaleInput {
  axis: AxisId;
  spec: AxisSpec;
  orientation: 'horizontal' | 'vertical';
  /** Pixel where the domain minimum maps (before `reverse`). */
  start: number;
  /** Pixel where the domain maximum maps (before `reverse`). */
  end: number;
}

function orderedRange(input: ScaleInput): [number, number] {
  return input.spec.reverse ? [input.end, input.start] : [input.start, input.end];
}

function numericSpec(v: AxisSpec['min']): number | undefined {
  return typeof v === 'number' && Number.isFinite(v) ? v : undefined;
}

function displayUnitFormatter(spec: AxisSpec, fallbackCode: string): { format: Formatter; label?: string } {
  const unit = DISPLAY_UNITS[spec.displayUnits ?? 'none'] ?? { divisor: 1, label: '' };
  const f = createFormatter(spec.numberFormat ?? fallbackCode);
  const format: Formatter = unit.divisor === 1 ? f : (v) => f(v / unit.divisor);
  const show = unit.divisor !== 1 && spec.showDisplayUnitsLabel !== false;
  return show ? { format, label: spec.displayUnitsLabel ?? unit.label } : { format };
}

function crossValue(spec: AxisSpec, min: number, max: number, natural: number): number {
  const c = spec.crossesAt;
  if (c === 'min') return min;
  if (c === 'max') return max;
  if (typeof c === 'number') return Math.min(max, Math.max(min, c));
  return Math.min(max, Math.max(min, natural));
}

/** Builds a linear value scale with Excel-like nice bounds over [dataMin, dataMax]. */
export function buildLinearScale(input: ScaleInput, dataMin: number, dataMax: number, percent = false): AxisScale {
  const { spec } = input;
  const len = Math.abs(input.end - input.start);
  const nice = niceLinear(dataMin, dataMax, {
    min: numericSpec(spec.min) ?? null,
    max: numericSpec(spec.max) ?? null,
    ...(spec.majorUnit !== undefined ? { majorUnit: spec.majorUnit } : {}),
    ...(spec.minorUnit !== undefined ? { minorUnit: spec.minorUnit } : {}),
    targetTicks: targetTickCount(len, input.orientation),
  });
  const range = orderedRange(input);
  const s = scaleLinear().domain([nice.min, nice.max]).range(range);
  const units = DISPLAY_UNITS[spec.displayUnits ?? 'none']?.divisor ?? 1;
  const { format, label } = displayUnitFormatter(spec, autoNumberFormat(nice.major / units, percent));
  const ticks = nice.ticks.map((v) => ({ value: v, pos: s(v), label: format(v) }));
  const base = crossValue(spec, nice.min, nice.max, 0);
  return {
    axis: input.axis,
    kind: 'linear',
    orientation: input.orientation,
    range,
    domain: [nice.min, nice.max],
    categories: [],
    map: (v) => s(v),
    invert: (px) => s.invert(px),
    step: 0,
    ticks,
    majorPositions: ticks.map((t) => t.pos),
    minorPositions: nice.minorTicks.map((v) => s(v)),
    format,
    baseline: s(base),
    ...(label ? { unitsLabel: label } : {}),
    info: (field) => info(input, 'linear', [nice.min, nice.max], range, field),
  };
}

/** Builds a log scale. Non-positive values cannot be shown and are clamped to the axis minimum. */
export function buildLogScale(input: ScaleInput, dataMin: number, dataMax: number): AxisScale {
  const { spec } = input;
  const base = spec.logBase && spec.logBase > 1 ? spec.logBase : 10;
  const nice = niceLog(dataMin, dataMax, base, { min: numericSpec(spec.min) ?? null, max: numericSpec(spec.max) ?? null });
  const range = orderedRange(input);
  const s = scaleLog().base(base).domain([nice.min, nice.max]).range(range).clamp(true);
  const { format, label } = displayUnitFormatter(spec, nice.min < 1 ? 'General' : '#,##0');
  const ticks = nice.ticks.map((v) => ({ value: v, pos: s(v), label: format(v) }));
  const crossAt = crossValue(spec, nice.min, nice.max, nice.min);
  return {
    axis: input.axis,
    kind: 'log',
    orientation: input.orientation,
    range,
    domain: [nice.min, nice.max],
    categories: [],
    map: (v) => s(v > 0 ? v : nice.min),
    invert: (px) => s.invert(px),
    step: 0,
    ticks,
    majorPositions: ticks.map((t) => t.pos),
    minorPositions: nice.minorTicks.map((v) => s(v)),
    format,
    baseline: s(crossAt),
    logBase: base,
    ...(label ? { unitsLabel: label } : {}),
    info: (field) => ({ ...info(input, 'log', [nice.min, nice.max], range, field), logBase: base }),
  };
}

/** Category scale options. */
export interface CategoryOptions {
  /** `between` (default): points in band centres; `onTicks`: points on tick marks. */
  position?: 'between' | 'onTicks';
  /** Labels shown for each category (defaults to the keys). */
  labels?: string[];
}

/** Builds a category (band) scale over `keys`. */
export function buildCategoryScale(input: ScaleInput, keys: string[], opts: CategoryOptions = {}): AxisScale {
  const n = keys.length;
  const range = orderedRange(input);
  const len = range[1] - range[0];
  const onTicks = (input.spec.categoryPosition ?? opts.position) === 'onTicks' && n > 1;
  const step = onTicks ? len / (n - 1) : len / Math.max(1, n);
  const map = (i: number): number => range[0] + step * (onTicks ? i : i + 0.5);
  const invert = (px: number): number => (px - range[0]) / step - (onTicks ? 0 : 0.5);
  const labels = opts.labels ?? keys;
  const fmt = input.spec.numberFormat ? createFormatter(input.spec.numberFormat) : undefined;
  const ticks = keys.map((k, i) => {
    const raw = labels[i] ?? k;
    const num = Number(raw);
    return { value: i, pos: map(i), label: fmt && raw !== '' && Number.isFinite(num) ? fmt(num) : raw };
  });
  // Excel "interval between tick marks": a major tick (and gridline) every n categories.
  const every = Math.max(1, Math.floor(input.spec.tickMarkInterval ?? 1));
  const majorPositions = (onTicks ? ticks.map((t) => t.pos) : Array.from({ length: n + 1 }, (_, i) => range[0] + step * i)).filter((_, i) => i % every === 0);
  // Excel "vertical axis crosses at category number n / at maximum category": where the value axis line sits.
  const c = input.spec.crossesAt;
  const crossing =
    c === 'max'
      ? range[1]
      : typeof c === 'number' && Number.isFinite(c) && n > 0
        ? onTicks
          ? map(Math.min(n, Math.max(1, Math.round(c))) - 1)
          : range[0] + step * (Math.min(n, Math.max(1, Math.round(c))) - 1)
        : range[0];
  return {
    axis: input.axis,
    kind: 'category',
    orientation: input.orientation,
    range,
    domain: [0, Math.max(0, n - 1)],
    categories: keys,
    map,
    invert,
    step: Math.abs(step),
    ticks,
    majorPositions,
    minorPositions: [],
    format: fmt ?? ((v) => String(v)),
    baseline: crossing,
    info: (field) => ({ ...info(input, 'category', keys, range, field), step: Math.abs(step) }),
  };
}

/** Approximate length of one base unit in ms. */
export function unitMs(unit: DateBaseUnit): number {
  switch (unit) {
    case 'day':
      return DAY_MS;
    case 'week':
      return WEEK_MS;
    case 'month':
      return 30.436875 * DAY_MS;
    case 'quarter':
      return 91.310625 * DAY_MS;
    default:
      return 365.2425 * DAY_MS;
  }
}

/** Adds `n` base units to `ms`. */
export function addUnits(ms: number, unit: DateBaseUnit, n: number): number {
  switch (unit) {
    case 'day':
      return ms + n * DAY_MS;
    case 'week':
      return ms + n * WEEK_MS;
    case 'month':
      return addMonths(ms, n);
    case 'quarter':
      return addMonths(ms, 3 * n);
    default:
      return addMonths(ms, 12 * n);
  }
}

/** Floors `ms` to the start of its base unit (weeks start on Monday). */
export function floorUnit(ms: number, unit: DateBaseUnit): number {
  switch (unit) {
    case 'day':
      return startOfDay(ms);
    case 'week':
      return startOfIsoWeek(ms);
    case 'month':
      return startOfMonth(ms);
    case 'quarter':
      return startOfQuarter(ms);
    default:
      return startOfYear(ms);
  }
}

/** Infers the base unit from the data (Excel picks the smallest difference between dates). */
export function inferBaseUnit(values: number[]): DateBaseUnit {
  const sorted = [...new Set(values.filter(Number.isFinite))].sort((a, b) => a - b);
  let minDiff = Infinity;
  for (let i = 1; i < sorted.length; i++) minDiff = Math.min(minDiff, (sorted[i] as number) - (sorted[i - 1] as number));
  const all = (pred: (v: number) => boolean): boolean => sorted.length > 0 && sorted.every(pred);
  if (all((v) => startOfMonth(v) === v) && minDiff >= 28 * DAY_MS) {
    return all((v) => startOfQuarter(v) === v) && minDiff >= 89 * DAY_MS ? 'quarter' : 'month';
  }
  if (all((v) => startOfIsoWeek(v) === v) && minDiff >= WEEK_MS) return 'week';
  return 'day';
}

const DATE_STEPS: Record<DateBaseUnit, number[]> = {
  day: [1, 2, 7, 14, 28, 56, 91, 182, 364],
  week: [1, 2, 4, 8, 13, 26, 52, 104],
  month: [1, 2, 3, 6, 12, 24, 60],
  quarter: [1, 2, 4, 8, 20],
  year: [1, 2, 5, 10, 20, 50, 100],
};

const DEFAULT_DATE_FORMAT: Record<DateBaseUnit, string> = {
  day: 'd mmm',
  week: '"W"ww',
  month: 'mmm yy',
  quarter: '"Q"q yyyy',
  year: 'yyyy',
};

/** Options for date scales. */
export interface DateScaleOptions {
  /** Pad the domain by half a base unit on each side (columns on a date axis). */
  padHalfUnit?: boolean;
}

/** Builds a date scale over epoch-ms values. Ticks fall on unit starts (ISO Mondays for weeks). */
export function buildDateScale(
  input: ScaleInput,
  dataMin: number,
  dataMax: number,
  unit: DateBaseUnit,
  opts: DateScaleOptions = {},
): AxisScale {
  const { spec } = input;
  const um = unitMs(unit);
  const fixedMin = parseAxisDate(spec.min);
  const fixedMax = parseAxisDate(spec.max);
  const min = fixedMin ?? (Number.isFinite(dataMin) ? floorUnit(dataMin, unit) : 0);
  let max = fixedMax ?? (Number.isFinite(dataMax) ? dataMax : min + um);
  if (max <= min) max = addUnits(min, unit, 1);
  const pad = opts.padHalfUnit ? um / 2 : 0;
  const d0 = min - pad;
  const d1 = max + pad;
  const range = orderedRange(input);
  const s = scaleLinear().domain([d0, d1]).range(range);
  const len = Math.abs(input.end - input.start);
  const maxTicks = targetTickCount(len, input.orientation) + (input.orientation === 'horizontal' ? 2 : 0);
  const span = (max - min) / um;
  const step = spec.majorUnit ?? DATE_STEPS[unit].find((st) => span / st <= maxTicks) ?? Math.ceil(span / maxTicks);
  const values: number[] = [];
  let t = floorUnit(min, unit);
  if (t < min - 1) t = addUnits(t, unit, 1);
  for (let i = 0; t <= max + 1 && i < 2000; i++) {
    values.push(t);
    t = addUnits(t, unit, step);
  }
  const custom = spec.numberFormat ? createFormatter(spec.numberFormat) : undefined;
  const base = createFormatter(DEFAULT_DATE_FORMAT[unit]);
  const format: Formatter = custom ?? base;
  const ticks = values.map((v, i) => {
    let label = format(v);
    if (!custom && unit === 'week') {
      const prev = i > 0 ? isoWeekOf(values[i - 1] as number).year : NaN;
      const year = isoWeekOf(v).year;
      if (year !== prev) label = `${label} ${year}`;
    }
    return { value: v, pos: s(v), label };
  });
  const minor: number[] = [];
  const minorStep = spec.minorUnit ?? (step > 1 ? 1 : 0);
  if (minorStep > 0) {
    for (let m = values[0] ?? min, i = 0; m <= max && i < 5000; i++, m = addUnits(m, unit, minorStep)) {
      if (!values.includes(m)) minor.push(s(m));
    }
  }
  const cross = crossValue(spec, d0, d1, d0);
  return {
    axis: input.axis,
    kind: 'date',
    orientation: input.orientation,
    range,
    domain: [d0, d1],
    categories: [],
    map: (v) => s(v),
    invert: (px) => s.invert(px),
    step: Math.abs(s(d0 + um) - s(d0)),
    ticks,
    majorPositions: ticks.map((tk) => tk.pos),
    minorPositions: minor,
    format,
    baseline: s(cross),
    baseUnit: unit,
    info: (field) => info(input, 'date', [d0, d1], range, field),
  };
  function parseAxisDate(v: AxisSpec['min']): number | undefined {
    if (v === null || v === undefined) return undefined;
    return parseDateValue(v) ?? undefined;
  }
}

function info(
  input: ScaleInput,
  type: SceneScaleInfo['type'],
  domain: number[] | string[],
  range: [number, number],
  field?: string,
): SceneScaleInfo {
  return { axis: input.axis, type, domain, range, orientation: input.orientation, ...(field ? { field } : {}) };
}
