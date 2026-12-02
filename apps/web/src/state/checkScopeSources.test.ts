import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CheckRunSummary, DatasetMeta, LoadResult } from '@chartmaker/contracts';
import { setEngine, type EngineClient } from '../integration/engineClient';
import { resetApp } from '../test/helpers';
import { useSession } from './sessionStore';

/** Synthetic metadata only: a Rebalancing workbook and a Queries export with the same data date. */
function meta(id: string, kind: DatasetMeta['kind'], fileName: string): DatasetMeta {
  return {
    id,
    name: fileName,
    kind,
    fileName,
    uploadedAt: '2026-12-02T09:00:00Z',
    dataDate: '2026-11-15',
    rowCounts: {},
    contentHash: `hash-${id}`,
    detection: { kind, rule: 'test', confidence: 1, matchedSheets: [], matchedHeaders: [] },
  };
}

const wb = meta('wb', 'rebalancing-workbook', 'Rebalancing.xlsx');
const q2 = meta('q2', 'p6-assignments', 'Queries.xlsx');
const q3 = meta('q3', 'p6-history', 'Queries.xlsx');

const summary: CheckRunSummary = { results: [], insights: [], ratings: {}, badges: {}, durationMs: 0 };

function stubEngine(order: DatasetMeta[]) {
  let loaded: DatasetMeta[] = [];
  const engine = {
    load: vi.fn(async () => {
      loaded = order;
      return { datasets: order, reports: [], rejected: [] } satisfies LoadResult;
    }),
    listDatasets: vi.fn(async () => loaded),
    teams: vi.fn(async () => []),
    projects: vi.fn(async () => []),
    fields: vi.fn(async () => []),
    runChecks: vi.fn(async () => summary),
    setActiveSources: vi.fn(async () => undefined),
    setCheckSelection: vi.fn(async () => undefined),
    engineInfo: vi.fn(async () => ({ standIn: false, dataEngine: true, checks: true, rebalance: true })),
  };
  setEngine(engine as unknown as EngineClient);
  return engine;
}

describe('active P6 source follows the check scope (QA CM-02 / CM-05)', () => {
  beforeEach(() => resetApp());

  it.each([
    ['workbook first', [wb, q2, q3]],
    ['Queries first', [q2, q3, wb]],
  ])('%s: Rebalancing reads the upload the checks cover', async (_label, order) => {
    stubEngine(order);
    await useSession.getState().uploadFiles([new File(['x'], 'a.xlsx')]);
    // Same data date: the Rebalancing workbook is the checked P6 upload, whatever the upload order.
    expect(useSession.getState().activeSources.p6).toBe('wb');
  });

  it('choosing another P6 upload for the checks moves Rebalancing with it', async () => {
    stubEngine([wb, q2, q3]);
    await useSession.getState().uploadFiles([new File(['x'], 'a.xlsx')]);
    await useSession.getState().setCheckSelection('p6', 'q2');
    expect(useSession.getState().activeSources.p6).toBe('q2');
  });
});
