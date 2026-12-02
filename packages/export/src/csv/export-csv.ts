/**
 * CSV export of a tidy table (RFC 4180): comma-separated, CRLF line ends, fields quoted when they contain a comma,
 * quote or line break, and a UTF-8 byte-order mark so Excel opens accented text correctly. Text that a spreadsheet
 * would run as a formula (`=`, `+`, `-`, `@`, tab, CR at the start) is prefixed with `'` (CSV injection). Numbers are
 * written in full precision with a dot; `null` is an empty field. Provenance goes in an optional leading comment
 * block (`# Dataset: …`), off by default so the file stays a plain table.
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

const RISKY_START = /^[=+\-@\t\r]/;

/** One CSV field. Exported for tests. */
export function csvField(v: unknown): string {
  if (v === null || v === undefined) return '';
  let s: string;
  if (typeof v === 'number') s = Number.isFinite(v) ? String(v) : '';
  else if (typeof v === 'boolean') s = v ? 'TRUE' : 'FALSE';
  else if (v instanceof Date) s = v.toISOString();
  else {
    s = String(v);
    if (RISKY_START.test(s)) s = `'${s}`;
  }
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** The table as CSV text. */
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
  for (const r of data.rows) lines.push(r.map(csvField).join(','));
  return `${opts.noBom ? '' : '﻿'}${lines.join('\r\n')}\r\n`;
}
