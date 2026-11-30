/**
 * Export provenance (spec §12): every export records the dataset name, the data date, the filters applied and the
 * app version, in the file's metadata and/or footer.
 *
 * @packageDocumentation
 */
import { xmlEscape } from './util.js';

/** Provenance stamped into every export. All values are passed in: exporters never read the wall clock. */
export interface ExportMeta {
  /** Dataset name as shown in the app (e.g. the uploaded workbook's display name). */
  datasetName: string;
  /** Data date of the dataset, ISO `YYYY-MM-DD`. */
  dataDate: string;
  /** Filters applied, one human-readable clause each (`Team in 610, 618`); empty = no filters. */
  filters: string[];
  /** App version (`0.1.0+abc123`). */
  appVersion: string;
  /** Report week label (`2026-W47` or `Report 47`), for `{reportWeek}`. */
  reportWeek?: string;
  /** Export time (ISO date-time), supplied by the caller. */
  exportedAt?: string;
  /** Document title (defaults to the chart/report title). */
  title?: string;
  /** Author (default `Chartmaker`). */
  author?: string;
}

/** Fields allowed in report headers/footers (contracts `HEADER_FOOTER_FIELDS`). */
export type HeaderFooterField = 'dataDate' | 'reportWeek' | 'page' | 'pages' | 'datasetName' | 'filters' | 'appVersion';

/** The filters as one line (`None` when empty). */
export function filtersText(meta: ExportMeta): string {
  return meta.filters.length ? meta.filters.join('; ') : 'None';
}

/** One-line provenance used in footers and descriptions. */
export function provenanceLine(meta: ExportMeta): string {
  const parts = [`Dataset: ${meta.datasetName}`, `Data date: ${meta.dataDate}`];
  if (meta.reportWeek) parts.push(`Report week: ${meta.reportWeek}`);
  parts.push(`Filters: ${filtersText(meta)}`, `Chartmaker ${meta.appVersion}`);
  return parts.join(' · ');
}

/**
 * Provenance as a flat record (custom document properties, PNG text chunks, the Excel "Export info" sheet).
 * Keys are stable: `Dataset`, `DataDate`, `Filters`, `AppVersion`, plus `ReportWeek` / `ExportedAt` when known.
 */
export function provenanceRecord(meta: ExportMeta): Record<string, string> {
  const out: Record<string, string> = {
    Dataset: meta.datasetName,
    DataDate: meta.dataDate,
    Filters: filtersText(meta),
    AppVersion: meta.appVersion,
  };
  if (meta.reportWeek) out.ReportWeek = meta.reportWeek;
  if (meta.exportedAt) out.ExportedAt = meta.exportedAt;
  return out;
}

/** PDF/XMP-style keywords string (`dataset=…; dataDate=…; filters=…; app=…`). */
export function provenanceKeywords(meta: ExportMeta): string {
  const k = [`dataset=${meta.datasetName}`, `dataDate=${meta.dataDate}`];
  if (meta.reportWeek) k.push(`reportWeek=${meta.reportWeek}`);
  k.push(`filters=${filtersText(meta)}`, `app=Chartmaker ${meta.appVersion}`);
  return k.join('; ');
}

/** Namespace of the Chartmaker provenance XML (SVG `<metadata>`, PDF XMP). */
export const PROVENANCE_NS = 'urn:chartmaker:export:1';

/** Provenance as namespaced XML elements (`<cm:dataset>…`), used in SVG metadata and PDF XMP. */
export function provenanceXml(meta: ExportMeta, prefix = 'cm'): string {
  const el = (name: string, v: string): string => `<${prefix}:${name}>${xmlEscape(v)}</${prefix}:${name}>`;
  const parts = [el('dataset', meta.datasetName), el('dataDate', meta.dataDate)];
  if (meta.reportWeek) parts.push(el('reportWeek', meta.reportWeek));
  parts.push(el('filters', filtersText(meta)));
  parts.push(el('appVersion', meta.appVersion));
  if (meta.exportedAt) parts.push(el('exportedAt', meta.exportedAt));
  return parts.join('');
}

/**
 * Substitutes `{dataDate} {reportWeek} {page} {pages} {datasetName} {filters} {appVersion}` in a header/footer or
 * text template. Unknown tokens are left as typed; `{reportWeek}` without a report week becomes an empty string.
 */
export function substituteFields(template: string, meta: ExportMeta, page?: { page: number; pages: number }): string {
  return template.replace(/\{(\w+)\}/g, (all, name: string) => {
    switch (name as HeaderFooterField) {
      case 'dataDate':
        return meta.dataDate;
      case 'reportWeek':
        return meta.reportWeek ?? '';
      case 'datasetName':
        return meta.datasetName;
      case 'filters':
        return filtersText(meta);
      case 'appVersion':
        return meta.appVersion;
      case 'page':
        return page ? String(page.page) : all;
      case 'pages':
        return page ? String(page.pages) : all;
      default:
        return all;
    }
  });
}
