/**
 * CSV export of a table as shown (BX-55 "Export table"): RFC 4180 (comma separated, CRLF line ends, fields quoted
 * when they hold the separator, a quote or a line break), UTF-8 with a byte-order mark so Excel opens accented text
 * correctly. Numbers are written raw (dot decimal, no grouping) so nothing is lost; team codes stay text. Text that
 * a spreadsheet would run as a formula (`=`, `+`, `-`, `@` first) is prefixed with `'` (CSV injection guard).
 *
 * A CSV file has no metadata, so the provenance (dataset, data date, filters, app version) is not stamped into it;
 * the Excel export of the same table carries it on its "Export info" sheet.
 *
 * @packageDocumentation
 */
import type { ExportRowsResult } from '@chartmaker/contracts';

/** Options of {@link toCsv}. */
export interface CsvOptions {
  /** Field separator (default `,`; `;` for locales whose Excel expects it). */
  separator?: ',' | ';' | '\t';
  /** Prefix the UTF-8 byte-order mark (default true). */
  bom?: boolean;
}

const FORMULA_START = /^[=+\-@\t\r]/;

/** One CSV field. */
export function csvField(v: string | number | boolean | null | undefined, separator = ','): string {
  if (v === null || v === undefined) return '';
  if (typeof v === 'number') return Number.isFinite(v) ? String(v) : '';
  if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE';
  let s = v;
  if (FORMULA_START.test(s) && !/^[-+]?\d+(\.\d+)?$/.test(s)) s = `'${s}`;
  return s.includes(separator) || s.includes('"') || s.includes('\n') || s.includes('\r') ? `"${s.replace(/"/g, '""')}"` : s;
}

/** The table as CSV text: a header row, then one line per row. */
export function toCsv(data: ExportRowsResult, opts: CsvOptions = {}): string {
  const sep = opts.separator ?? ',';
  const lines = [data.columns.map((c) => csvField(c, sep)).join(sep), ...data.rows.map((r) => r.map((v) => csvField(v, sep)).join(sep))];
  return `${opts.bom === false ? '' : '﻿'}${lines.join('\r\n')}\r\n`;
}
