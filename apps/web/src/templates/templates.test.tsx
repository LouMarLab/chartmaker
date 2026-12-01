/**
 * Remap dialog (component) and the Templates page flow: apply a built-in template into the Dashboards editor, and
 * apply a template whose field the data lacks through the remap dialog.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { DataField, TemplateBody } from '@chartmaker/contracts';
import { RemapDialog, PRESELECT_SCORE } from './RemapDialog';
import type { MissingTemplateField } from './resolve';
import { remapInstance, resolveInstance, fieldsForSession } from './resolve';
import { instantiate } from './instantiate';
import { builtinTemplate } from './registry';
import { useDashboard, useReport, useTemplateOrigin } from './openStore';
import TemplatesPage from '../pages/TemplatesPage';
import { loadDemo, renderUi, resetApp } from '../test/helpers';
import { useRouter } from '../router/router';
import { useSession } from '../state/sessionStore';
import { useDefinitions } from '../definitions/definitionsStore';

const FIELDS: DataField[] = [
  { name: 'planned', type: 'number', semantic: 'planned', label: 'Planned hours' },
  { name: 'actual', type: 'number', semantic: 'actual', label: 'Actual hours' },
  { name: 'isoWeek', type: 'string', semantic: 'isoWeek', label: 'ISO week' },
  { name: 'team', type: 'string', semantic: 'team', label: 'Team' },
];

const MISSING: MissingTemplateField[] = [
  { ref: 'plannedHours', types: ['number'], where: ['Weekly chart'], source: { table: 'fact_weekly' }, suggestions: [{ field: 'planned', score: 0.9, reason: 'type matches' }] },
  { ref: 'crew', types: [], where: ['KPI', 'Table'], source: { table: 'fact_weekly' }, suggestions: [{ field: 'team', score: 0.4, reason: 'weak' }] },
];

describe('RemapDialog', () => {
  it('lists missing fields with their uses, preselects strong suggestions and applies the chosen remap', async () => {
    const user = userEvent.setup();
    const onApply = vi.fn();
    renderUi(<RemapDialog open onOpenChange={() => undefined} name="My template" missing={MISSING} fieldsFor={() => FIELDS} onApply={onApply} />);
    const dialog = await screen.findByRole('dialog', { name: 'Map fields for “My template”' });
    const strong = within(dialog).getByLabelText('plannedHours') as HTMLSelectElement;
    const weak = within(dialog).getByLabelText('crew') as HTMLSelectElement;
    expect(MISSING[0]!.suggestions[0]!.score).toBeGreaterThanOrEqual(PRESELECT_SCORE);
    expect(strong.value).toBe('planned');
    expect(weak.value).toBe('');
    expect(within(dialog).getByText('KPI, Table')).toBeInTheDocument();
    expect(within(dialog).getByRole('status')).toHaveTextContent('1 of 2 mapped');
    // Suggestions first, then every field of the source.
    expect(within(weak).getAllByRole('option').map((o) => o.textContent)).toEqual(['Leave unmapped', 'team (40%)', 'Planned hours (planned)', 'Actual hours (actual)', 'ISO week (isoWeek)']);
    await user.selectOptions(weak, 'team');
    await user.click(within(dialog).getByRole('button', { name: 'Apply template' }));
    expect(onApply).toHaveBeenCalledWith({ plannedHours: 'planned', crew: 'team' });
  });
});

describe('template resolution and remap', () => {
  it('reports a renamed field and remaps every chart, KPI and filter of the instance', () => {
    const t = builtinTemplate('builtin:pva.teamDashboard')!;
    const inst = instantiate(t.body, { teamSheet: '640' })!;
    const renamed = FIELDS.map((f) => (f.name === 'actual' ? { ...f, name: 'worked', semantic: 'worked' } : f));
    const fieldsFor = fieldsForSession(() => [
      ...renamed.map((f) => ({ name: f.name, label: f.label ?? f.name, type: f.type === 'number' ? ('number' as const) : ('string' as const), role: f.type === 'number' ? ('measure' as const) : ('dimension' as const), defaultAgg: 'sum' as const, tables: ['fact_weekly' as const], synonyms: [] })),
      ...['teamSheet', 'workstream', 'hull'].map((name) => ({ name, label: name, type: 'string' as const, role: 'dimension' as const, defaultAgg: 'none' as const, tables: ['fact_weekly' as const], synonyms: [] })),
      { name: 'gap', label: 'Gap', type: 'number' as const, role: 'measure' as const, defaultAgg: 'sum' as const, tables: ['fact_weekly' as const], synonyms: [] },
    ]);
    const res = resolveInstance(inst, fieldsFor);
    expect(res.missing.map((m) => m.ref)).toEqual(['actual']);
    expect(res.missing[0]!.suggestions.map((s) => s.field)).toContain('worked');
    const fixed = remapInstance(inst, { actual: 'worked' });
    expect(resolveInstance(fixed, fieldsFor).missing).toEqual([]);
    expect(JSON.stringify(fixed)).not.toMatch(/"actual"(?!:)/);
  });
});

describe('Templates page', () => {
  beforeEach(async () => {
    resetApp();
    useDefinitions.setState({ client: null });
    await loadDemo(['pva-mini.xlsx']);
  });

  it('lists the built-ins as ready and applies one into the Dashboards editor', async () => {
    const user = userEvent.setup();
    renderUi(<TemplatesPage />);
    const card = (await screen.findByRole('heading', { name: 'Per-team Planned vs Actual dashboard' })).closest('article')!;
    expect(within(card).getByText('Ready')).toBeInTheDocument();
    await user.click(within(card).getByRole('button', { name: 'Apply Per-team Planned vs Actual dashboard' }));
    await waitFor(() => expect(useRouter.getState().path).toBe('/dashboards'));
    expect(useDashboard.getState().doc.sharedFilters[0]).toMatchObject({ field: 'teamSheet' });
    expect(useDashboard.getState().doc.items.length).toBeGreaterThan(5);
    expect(useTemplateOrigin.getState().dashboard?.templateId).toBe('builtin:pva.teamDashboard');
  });

  it('opens a report template into the Reports editor', async () => {
    const user = userEvent.setup();
    renderUi(<TemplatesPage />);
    await user.click(await screen.findByRole('button', { name: 'Apply 610–690 Review report' }));
    await waitFor(() => expect(useRouter.getState().path).toBe('/reports'));
    expect(useReport.getState().doc.pages.map((p) => p.name)).toContain('Workstreams 610–640');
  });

  it('marks templates for other data kinds', async () => {
    renderUi(<TemplatesPage />);
    const card = (await screen.findByRole('heading', { name: 'Bottlenecks' })).closest('article')!;
    expect(within(card).getByText(/^Needs /)).toBeInTheDocument();
    expect(useSession.getState().datasets.map((d) => d.kind)).toEqual(['pva-workbook']);
  });
});

/** Keeps the TemplateBody import meaningful for readers of the fixtures above. */
export type _Body = TemplateBody;
