import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { CheckRunSummary, DatasetMeta, LoadResult, UploadFile } from '@chartmaker/contracts';
import { HomePage } from './HomePage';
import { ParseReportDialog } from '../shell/ParseReportDialog';
import { Toaster } from '../shell/Toaster';
import { renderUi, resetApp } from '../test/helpers';
import { setEngine, type EngineClient } from '../integration/engineClient';
import { hasUnsavedWork, useUnsaved } from '../state/unsavedWork';
import { useSession } from '../state/sessionStore';

const meta: DatasetMeta = {
  id: 'ds1',
  name: 'PSR week 45',
  kind: 'pva-workbook',
  fileName: 'Planned_vs_Actual.xlsx',
  uploadedAt: '2026-11-30T12:00:00Z',
  dataDate: '2026-11-08',
  isoWeekRange: { first: '2026-W01', last: '2026-W45' },
  reportWeekRange: { first: 1, last: 45 },
  rowCounts: { fact_weekly: 1200 },
  detection: { kind: 'pva-workbook', rule: 'sheets:610..700+Raw Data (Parsed)', confidence: 1, matchedSheets: ['610', '620'], matchedHeaders: [] },
};

const result: LoadResult = {
  datasets: [meta],
  reports: [
    {
      fileName: 'Planned_vs_Actual.xlsx',
      report: {
        datasetId: 'ds1',
        fileName: 'Planned_vs_Actual.xlsx',
        kind: 'pva-workbook',
        detection: meta.detection,
        status: 'ok-with-warnings',
        sheets: [
          { sheet: '610', role: 'pva-team-sheet', status: 'read', rowsRead: 600, rowsSkipped: 0 },
          { sheet: 'Productivity Report', role: 'pva-productivity-report', status: 'skipped', rowsRead: 0, rowsSkipped: 0, reason: 'Layout only' },
        ],
        items: [{ action: 'skipped', scope: 'sheet', description: 'sheet TEMP Dashboard', reason: 'Formulas over other sheets' }],
        warnings: [{ code: 'label-position-mismatch', level: 'warning', message: 'Week header labels differ from positions on 610', count: 9 }],
        rowCounts: { fact_weekly: 1200 },
        isoWeekRange: meta.isoWeekRange!,
        reportWeekRange: meta.reportWeekRange!,
        dataDate: '2026-11-08',
      },
    },
  ],
  rejected: [{ fileName: 'notes.xlsx', reason: 'No known sheets or headers.' }],
};

const summary: CheckRunSummary = {
  results: [
    {
      checkId: 'PVA-03',
      datasetIds: ['ds1'],
      status: 'finding',
      severity: 'high',
      counts: { findings: 2 },
      hoursInvolved: 10,
      thresholdsUsed: {},
      findings: [
        { id: 'f1', checkId: 'PVA-03', entity: { kind: 'team', key: '618' }, severity: 'high', message: 'x', values: {}, thresholdsUsed: {}, sourceRefs: [], showMe: { chartPresetId: 'pva.zeroPlanned', filter: [] } },
        { id: 'f2', checkId: 'PVA-03', entity: { kind: 'team', key: '612' }, severity: 'review', message: 'y', values: {}, thresholdsUsed: {}, sourceRefs: [], showMe: { chartPresetId: 'pva.zeroPlanned', filter: [] } },
      ],
    },
  ],
  insights: [],
  ratings: {},
  badges: { 'team:618': 'high' },
  durationMs: 3,
};

function stubEngine() {
  let loaded: DatasetMeta[] = [];
  const engine = {
    load: vi.fn(async (_files: UploadFile[]) => {
      loaded = [meta];
      return result;
    }),
    listDatasets: vi.fn(async () => loaded),
    teams: vi.fn(async () => []),
    projects: vi.fn(async () => []),
    fields: vi.fn(async () => []),
    runChecks: vi.fn(async () => summary),
    engineInfo: vi.fn(async () => ({ standIn: false, dataEngine: true, checks: true, rebalance: true })),
  };
  setEngine(engine as unknown as EngineClient);
  return engine;
}

describe('upload flow', () => {
  beforeEach(() => {
    resetApp();
    useUnsaved.setState({ dirty: {}, dataLoaded: false });
  });

  it('drop → worker load → parse report → automatic checks → toast summary', async () => {
    const engine = stubEngine();
    await useSession.getState().init();
    renderUi(
      <>
        <HomePage />
        <ParseReportDialog />
        <Toaster />
      </>,
    );
    const files = [new File(['PK..'], 'Planned_vs_Actual.xlsx'), new File(['x'], 'notes.xlsx')];
    fireEvent.drop(screen.getByTestId('dropzone'), { dataTransfer: { files } });

    await waitFor(() => expect(engine.load).toHaveBeenCalledTimes(1));
    const [uploads, overrides] = engine.load.mock.calls[0]! as unknown as [UploadFile[], unknown];
    expect(uploads.map((u) => u.name)).toEqual(['Planned_vs_Actual.xlsx', 'notes.xlsx']);
    expect(uploads[0]!.bytes).toBeInstanceOf(ArrayBuffer);
    expect(overrides).toEqual({});

    const dialog = await screen.findByRole('dialog', { name: 'Upload report' });
    const d = within(dialog);
    expect(d.getByText('Planned vs Actual workbook')).toBeInTheDocument();
    expect(d.getByText('2026-11-08')).toBeInTheDocument();
    expect(d.getByText(/Layout only/)).toBeInTheDocument();
    expect(d.getByText(/Formulas over other sheets/)).toBeInTheDocument();
    expect(d.getByText(/Week header labels differ/)).toBeInTheDocument();
    expect(d.getByText(/No known sheets or headers/)).toBeInTheDocument();

    await waitFor(() => expect(engine.runChecks).toHaveBeenCalledTimes(1));
    expect((await screen.findAllByText(/Checks finished: 2 findings/)).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/1 high, 1 review, 0 info/).length).toBeGreaterThan(0);
    expect(useSession.getState().checks?.badges).toEqual({ 'team:618': 'high' });
    // Data is in memory only: closing the tab now asks first.
    expect(hasUnsavedWork()).toBe(true);
  });

  it('the dataset table lists the upload and the report can be reopened', async () => {
    stubEngine();
    renderUi(
      <>
        <HomePage />
        <ParseReportDialog />
      </>,
    );
    fireEvent.drop(screen.getByTestId('dropzone'), { dataTransfer: { files: [new File(['PK'], 'Planned_vs_Actual.xlsx')] } });
    await screen.findByRole('dialog', { name: 'Upload report' });
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(await screen.findByRole('cell', { name: 'PSR week 45' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Show upload report' }));
    expect(await screen.findByRole('dialog', { name: 'Upload report' })).toBeInTheDocument();
  });

  it('copy-flag changes re-run the checks', async () => {
    const engine = { ...stubEngine(), setOverrides: vi.fn(async () => undefined) };
    setEngine(engine as unknown as EngineClient);
    await useSession.getState().uploadFiles([new File(['PK'], 'a.xlsx')]);
    await waitFor(() => expect(engine.runChecks).toHaveBeenCalledTimes(1));
    await useSession.getState().setProjectCopy('S.040aa-1', true);
    expect(engine.setOverrides).toHaveBeenCalledWith({ projectCopy: { 'S.040aa-1': true } });
    expect(engine.runChecks).toHaveBeenCalledTimes(2);
    expect(useUnsaved.getState().dirty.mappings).toBe(true);
  });
});
