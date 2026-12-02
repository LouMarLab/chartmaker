import { describe, expect, it } from 'vitest';
import type { LoadResult } from '@chartmaker/contracts';
import { datasetLabel, datasetRows, datasetTitle, shortName, uploadDateTime } from './datasetLabel';
import { fnv64, fileHash } from './hash';
import { tableRowOrder } from './tableRows';
import { uploadSummary } from '../shell/ParseReportDialog';
import { KIND_LABELS } from '../state/sessionStore';

const meta = { name: 'P6 assignments – Query2 · data date 2026-11-15 (queries.xlsx)', fileName: 'queries.xlsx', uploadedAt: '2026-12-02T09:05:07', kind: 'p6-assignments' as const };

describe('dataset labels (CM-09)', () => {
  it('drops the repeated file name and adds the upload time', () => {
    expect(shortName(meta)).toBe('P6 assignments – Query2 · data date 2026-11-15');
    expect(datasetLabel(meta)).toBe('P6 assignments – Query2 · data date 2026-11-15 · uploaded 09:05:07');
    expect(uploadDateTime(meta.uploadedAt)).toBe('2026-12-02 09:05:07');
    expect(datasetTitle(meta, KIND_LABELS)).toBe('P6 assignments – Query2 · data date 2026-11-15 – P6 assignments (Query2) – file queries.xlsx, uploaded 2026-12-02 09:05:07');
    expect(shortName({ name: 'Other', fileName: 'x.xlsx' })).toBe('Other');
  });

  it('two uploads of the same file get different labels', () => {
    expect(datasetLabel(meta)).not.toBe(datasetLabel({ ...meta, uploadedAt: '2026-12-02T09:06:00' }));
  });

  it('adds the file name when another file gives a dataset of the same name', () => {
    const other = { ...meta, name: 'P6 assignments – Query2 · data date 2026-11-15 (queries-modified.xlsx)', fileName: 'queries-modified.xlsx' };
    expect(datasetLabel(other, [meta, other])).toBe('P6 assignments – Query2 · data date 2026-11-15 · queries-modified.xlsx · uploaded 09:05:07');
    expect(datasetLabel(meta, [meta, { ...meta, uploadedAt: 'x' }])).toBe('P6 assignments – Query2 · data date 2026-11-15 · uploaded 09:05:07');
  });
});

describe('dataset rows (CM-10)', () => {
  it('counts fact rows as source rows; dimensions only in the detail', () => {
    // Synthetic counts shaped like an assignments export: one fact table plus derived dimensions.
    const r = datasetRows({ fact_assignment: 120, dim_team: 7, dim_project: 2, dim_week: 30, dim_wbs: 11 });
    expect(r.source).toBe(120);
    expect(r.dimensions).toBe(50);
    expect(r.detail).toContain('fact_assignment 120');
    expect(r.detail).toContain('50 dimension rows');
  });
  it('sums every fact table and ignores the inputs marker', () => {
    const r = datasetRows({ fact_assignment: 100, fact_history: 40, dim_team: 3, rebalancing_inputs: 1 });
    expect(r.source).toBe(140);
    expect(r.dimensions).toBe(3);
  });
});

describe('upload summary (CM-08)', () => {
  const base: LoadResult = { datasets: [], reports: [], rejected: [] };
  const ds = (id: string) => ({ ...meta, id, rowCounts: {}, detection: { kind: meta.kind, rule: 'r', confidence: 1, matchedSheets: [], matchedHeaders: [] } });
  it('a Queries export is two datasets from one file', () => {
    const last: LoadResult = { ...base, datasets: [ds('a'), ds('b')], reports: [{ fileName: 'q.xlsx', report: {} as never }, { fileName: 'q.xlsx', report: {} as never }] };
    expect(uploadSummary(last, 1)).toBe('2 datasets loaded from 1 file.');
    expect(uploadSummary(last)).toBe('2 datasets loaded from 1 file.');
  });
  it('counts rejected files and pluralises', () => {
    const last: LoadResult = { datasets: [ds('a')], reports: [{ fileName: 'a.xlsx', report: {} as never }], rejected: [{ fileName: 'n.xlsx', reason: 'x' }] };
    expect(uploadSummary(last, 2)).toBe('1 dataset loaded from 2 files; 1 file not recognised.');
  });
});

describe('file hash (CM-09)', () => {
  const bytes = (s: string) => new TextEncoder().encode(s).buffer as ArrayBuffer;
  it('is deterministic and content-based', async () => {
    expect(await fileHash(bytes('abc'))).toBe(await fileHash(bytes('abc')));
    expect(await fileHash(bytes('abc'))).not.toBe(await fileHash(bytes('abd')));
    expect(await fileHash(bytes('abc'))).toMatch(/^sha256:[0-9a-f]{64}$/);
  });
  it('falls back to FNV-1a without Web Crypto', async () => {
    const h = await fileHash(bytes('abc'), { webCrypto: false });
    expect(h).toBe(fnv64(new Uint8Array(bytes('abc'))));
    expect(h).toMatch(/^fnv:[0-9a-f]{16}:3$/);
    expect(fnv64(new Uint8Array([1, 2]))).not.toBe(fnv64(new Uint8Array([2, 1])));
  });
});

describe('data table order (CM-23)', () => {
  const cols = [
    ['610', '6100', '690', null, '612'],
    [5, 1, 3, 2, null],
  ];
  it('keeps the source order without sort or search', () => {
    expect(tableRowOrder(cols, 5, '', null)).toEqual([0, 1, 2, 3, 4]);
  });
  it('sorts text naturally and numbers numerically, blanks last', () => {
    expect(tableRowOrder(cols, 5, '', { col: 0, dir: 'asc' })).toEqual([0, 4, 2, 1, 3]);
    expect(tableRowOrder(cols, 5, '', { col: 1, dir: 'desc' })).toEqual([0, 2, 3, 1, 4]);
  });
  it('searches formatted cells case-insensitively', () => {
    expect(tableRowOrder(cols, 5, '61', null)).toEqual([0, 1, 4]);
    expect(tableRowOrder(cols, 5, 'BLANK', null)).toEqual([3, 4]);
  });
});
