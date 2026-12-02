/**
 * Accessible description generator (IA-11/12): a plain-language summary (type, series, x range, per-series
 * range / last value / trend and crossovers between the first two series on ordered axes; highest / lowest / total on
 * categorical axes) and a data-table view model.
 *
 * @packageDocumentation
 */
import type { AccessibleDescription } from '@chartmaker/contracts';
import type { BoundData, BoundSeries } from '../data/bind.js';

/** Inputs to the describer. */
export interface DescribeInput {
  title: string;
  typeLabel: string;
  bound: BoundData;
  /** Formats an x position (category index / ms / number) for display. */
  formatX: (series: BoundSeries, index: number) => string;
  /** Formats a value of a series. */
  formatValue: (series: BoundSeries, value: number) => string;
  /** Override from the spec. */
  override?: string;
  /** Maximum number of table rows (larger tables are truncated with a note). */
  maxRows?: number;
}

function trendWord(first: number, last: number): string {
  if (first === last) return 'flat';
  const rel = Math.abs(last - first) / Math.max(Math.abs(first), 1e-9);
  if (rel < 0.02) return 'roughly flat';
  return last > first ? 'rising' : 'falling';
}

const ORDERED_LABEL = /^(\d{4}-W\d{2}|\d{4}-\d{2}(-\d{2})?|\d{4}-Q[1-4]|(19|20)\d{2})\b/;
const ORDERED_FIELD = /week|month|quarter|year|date|period|time|day/i;

/**
 * True when the x axis has a natural order (dates, numbers, ISO weeks, months, quarters), so "rising" / "falling"
 * describes a trend. Categorical axes (teams, hulls, workstreams) have none (QA CM-19).
 */
export function isOrderedXAxis(bound: BoundData): boolean {
  if (bound.xKind !== 'category') return true;
  if (bound.categories.length === 0) return false;
  if (bound.xField && ORDERED_FIELD.test(bound.xField)) return true;
  return bound.categories.every((c) => typeof c.raw === 'number' || ORDERED_LABEL.test(c.label));
}

/** Builds the accessible description. */
export function describeChart(input: DescribeInput): AccessibleDescription {
  const { bound } = input;
  const ordered = isOrderedXAxis(bound);
  const visible = bound.series.filter((s) => !s.hidden);
  const sentences: string[] = [];
  const names = visible.map((s) => s.label);
  sentences.push(
    `${input.typeLabel} chart${input.title ? ` "${input.title}"` : ''} with ${visible.length} series${names.length ? `: ${names.join(', ')}` : ''}.`,
  );
  const first = visible[0];
  if (first && first.points.length) {
    const xs = first.points;
    sentences.push(
      `${xs.length} points from ${input.formatX(first, 0)} to ${input.formatX(first, xs.length - 1)}.`,
    );
  }
  for (const s of visible) {
    const defined = s.points.filter((p) => p.raw !== null);
    if (!defined.length) {
      sentences.push(`${s.label} has no values.`);
      continue;
    }
    const vals = defined.map((p) => p.raw as number);
    const min = Math.min(...vals);
    const max = Math.max(...vals);
    const minP = defined[vals.indexOf(min)];
    const maxP = defined[vals.indexOf(max)];
    const lastP = defined[defined.length - 1];
    if (!ordered) {
      // Categories have no order: report the largest, the smallest and the total, never a trend.
      const total = vals.reduce((a, b) => a + b, 0);
      sentences.push(
        `${s.label}: highest ${input.formatValue(s, max)} (${input.formatX(s, maxP?.index ?? 0)}), lowest ${input.formatValue(s, min)} (${input.formatX(s, minP?.index ?? 0)}), ` +
          `total ${input.formatValue(s, total)} over ${defined.length} ${defined.length === 1 ? 'category' : 'categories'}.`,
      );
      continue;
    }
    sentences.push(
      `${s.label} ranges from ${input.formatValue(s, min)} (${input.formatX(s, minP?.index ?? 0)}) to ${input.formatValue(s, max)} (${input.formatX(s, maxP?.index ?? 0)}), ` +
        `ends at ${input.formatValue(s, vals[vals.length - 1] as number)} (${input.formatX(s, lastP?.index ?? 0)}) and is ${trendWord(vals[0] as number, vals[vals.length - 1] as number)} overall.`,
    );
  }
  const [a, b] = visible;
  if (a && b && bound.xKind !== 'linear' && ordered) {
    let crossings = 0;
    let prev = 0;
    a.points.forEach((p, i) => {
      const q = b.points[i];
      if (p.raw === null || !q || q.raw === null) return;
      const d = Math.sign(p.raw - q.raw);
      if (d !== 0 && prev !== 0 && d !== prev) crossings++;
      if (d !== 0) prev = d;
    });
    if (crossings) sentences.push(`${a.label} and ${b.label} cross ${crossings} time${crossings === 1 ? '' : 's'}.`);
  }
  const columns = [bound.xField ?? 'x', ...visible.map((s) => s.label)];
  const rows: string[][] = [];
  const maxRows = input.maxRows ?? 500;
  if (bound.xKind !== 'linear') {
    bound.categories.slice(0, maxRows).forEach((c, ci) => {
      rows.push([first ? input.formatX(first, ci) : c.label, ...visible.map((s) => (s.points[ci]?.raw === null || s.points[ci] === undefined ? '' : input.formatValue(s, s.points[ci]?.raw as number)))]);
    });
  } else {
    for (const s of visible) {
      for (const p of s.points.slice(0, maxRows)) {
        rows.push([input.formatX(s, p.index), ...visible.map((o) => (o === s && p.raw !== null ? input.formatValue(s, p.raw) : ''))]);
      }
    }
  }
  return {
    title: input.title,
    summary: input.override ?? sentences.join(' '),
    table: { caption: input.title || `${input.typeLabel} chart data`, columns, rows },
  };
}
