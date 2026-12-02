/**
 * CSV export of a tidy table (RFC 4180): comma-separated by default, CRLF line ends, fields quoted when they contain
 * the separator, a quote or a line break, and a UTF-8 byte-order mark so Excel opens accented text correctly. Text
 * that a spreadsheet would run as a formula (`=`, `+`, `-`, `@`, tab, CR at the start) is prefixed with `'` (CSV
 * injection), except text that is just a signed number (`-12.5`). Numbers are written in full precision with a dot;
 * `null` is an empty field; team codes stay text.
 *
 * Two entry points share the field writer:
 * - {@link exportCsv} (Reconcile "Export differences"): header labels and optional `# key: value` provenance lines.
 * - {@link toCsv} (BX-55 "Export table"): the table as shown, with a choice of separator. A CSV file has no metadata,
 *   so it carries no provenance; the Excel export of the same table has it on its "Export info" sheet.
 *
 * @packageDocumentation
 */
import type { ExportRowsResult } from '@chartmaker/contracts';
import { filtersText } from '../meta.js';
import type { ExportMeta } from '../meta.js';

/** Options of {@link exportCsv}. */
export interface CsvExportOptions {
  /** Header labels per column name (default: the column name). */
  labels?: Record<string, string>;
  /** Writes `# key: value` provenance lines before the header. */
  meta?: ExportMeta;
  /** Leave out the byte-order mark (default: included). */
  noBom?: boolean;
}

/** Options of {@link toCsv}. */
export interface CsvOptions {
  /** Field separator (default `,`; `;` for locales whose Excel expects it). */
  separator?: ',' | ';' | '\t';
  /** Prefix the UTF-8 byte-order mark (default true). */
  bom?: boolean;
}

const RISKY_START = /^[=+\-@\t\r]/;
const SIGNED_NUMBER = /^[-+]?\d+(\.\d+)?$/;
const BOM = '﻿';

/** One CSV field, quoted for `separator` when needed. */
export function csvField(v: unknown, separator = ','): string {
  if (v === null || v === undefined) return '';
  let s: string;
  if (typeof v === 'number') s = Number.isFinite(v) ? String(v) : '';
  else if (typeof v === 'boolean') s = v ? 'TRUE' : 'FALSE';
  else if (v instanceof Date) s = v.toISOString();
  else {
    s = String(v);
    if (RISKY_START.test(s) && !SIGNED_NUMBER.test(s)) s = `'${s}`;
  }
  return s.includes(separator) || /["\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** The table as CSV text, with header labels and optional provenance lines. */
export function exportCsv(data: ExportRowsResult, opts: CsvExportOptions = {}): string {
  const lines: string[] = [];
  if (opts.meta) {
    const m = opts.meta;
    const info: [string, string][] = [
      ['Dataset', m.datasetName],
      ['Data date', m.dataDate],
      ['Filters', filtersText(m)],
      ['App version', m.appVersion],
    ];
    if (m.title) info.unshift(['Title', m.title]);
    if (m.exportedAt) info.push(['Exported at', m.exportedAt]);
    for (const [k, v] of info) lines.push(`# ${k}: ${String(v).replace(/[\r\n]+/g, ' ')}`);
  }
  lines.push(data.columns.map((c) => csvField(opts.labels?.[c] ?? c)).join(','));
  for (const r of data.rows) lines.push(r.map((v) => csvField(v)).join(','));
  return `${opts.noBom ? '' : BOM}${lines.join('\r\n')}\r\n`;
}

/** The table as CSV text: a header row, then one line per row. */
export function toCsv(data: ExportRowsResult, opts: CsvOptions = {}): string {
  const sep = opts.separator ?? ',';
  const lines = [data.columns.map((c) => csvField(c, sep)).join(sep), ...data.rows.map((r) => r.map((v) => csvField(v, sep)).join(sep))];
  return `${opts.bom === false ? '' : BOM}${lines.join('\r\n')}\r\n`;
}
