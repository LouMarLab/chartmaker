import { beforeEach, describe, expect, it } from 'vitest';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import ExplorePage from './ExplorePage';
import { App } from '../App';
import { loadDemo, renderUi, resetApp } from '../test/helpers';
import { useBuilder } from '../explore/builderStore';
import { emptySpec } from '../explore/model';
import { overridesFor, toChartSpec } from '../explore/chartSpec';
import { useFilterStore } from '../filters/filterStore';
import { useThemeStore } from '../theme/themeStore';
import { useRouter } from '../router/router';
import { handleShortcut, useShell } from '../shell/shortcuts';

describe('Explore', () => {
  beforeEach(async () => {
    resetApp();
    useBuilder.getState().load(emptySpec());
    await loadDemo();
  });

  it('opens Planned vs Actual data on the shaded-gap preset, first in the gallery, rendered by the chart engine', async () => {
    renderUi(<ExplorePage />);
    const gallery = await screen.findByRole('group', { name: 'Recommended chart types' });
    const first = within(gallery).getAllByRole('button')[0]!;
    expect(first).toHaveTextContent('Planned vs Actual – shaded gap');
    await waitFor(() => expect(useBuilder.getState().spec.chartType).toBe('shadedGap'));
    expect(await screen.findByTestId('engine-chart')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByTestId('engine-chart').querySelector('svg')).not.toBeNull());
  });

  it('adds a field to a well with the keyboard alternative and undoes it', async () => {
    const user = userEvent.setup();
    renderUi(<ExplorePage />);
    await waitFor(() => expect(useBuilder.getState().spec.chartType).toBe('shadedGap'));
    await user.click(screen.getByRole('button', { name: 'Add Team to…' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Series' }));
    expect(useBuilder.getState().spec.wells.series).toEqual(['team']);
    expect(within(screen.getByTestId('well-series')).getByText('Team')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /^Undo/ }));
    expect(useBuilder.getState().spec.wells.series).toEqual([]);
    await user.click(screen.getByRole('button', { name: /^Redo/ }));
    expect(useBuilder.getState().spec.wells.series).toEqual(['team']);
  });

  it('mounts the element inspector: clicking a mark selects it, edits are undoable', async () => {
    renderUi(<ExplorePage />);
    await waitFor(() => expect(screen.getByTestId('engine-chart').querySelector('svg')).not.toBeNull());
    expect(screen.getByRole('heading', { name: /Format: Chart area/ })).toBeInTheDocument();
    const mark = screen.getByTestId('engine-chart').querySelector('[id^="c-explore-series"]');
    expect(mark).not.toBeNull();
    fireEvent.click(mark!);
    await waitFor(() => expect(useBuilder.getState().selection.element).not.toBe('chartArea'));
    // An inspector edit (as the Inspector's onChange delivers it) becomes one undoable builder step.
    const before = useBuilder.getState().spec;
    const next = { ...toChartSpec(before), title: 'Edited in the inspector' };
    useBuilder.getState().apply('Title: Text → Edited', (s) => ({ ...s, overrides: overridesFor(s, next)! }));
    expect(toChartSpec(useBuilder.getState().spec).title).toBe('Edited in the inspector');
    useBuilder.getState().undo();
    expect(useBuilder.getState().spec).toEqual(before);
  });

  it('selects the whole chart from the element picker and edits the shaded-gap band colour', async () => {
    renderUi(<ExplorePage />);
    await waitFor(() => expect(useBuilder.getState().spec.chartType).toBe('shadedGap'));
    const picker = await screen.findByRole('combobox', { name: 'Element to format' });
    fireEvent.change(picker, { target: { value: 'chart::' } });
    expect(useBuilder.getState().selection).toEqual({ element: 'chart' });
    const above = await screen.findByRole('textbox', { name: 'Above color (CSS colour)' });
    fireEvent.change(above, { target: { value: '#123456' } });
    await waitFor(() => expect(toChartSpec(useBuilder.getState().spec).options?.shadedGap?.aboveColor).toBe('#123456'));
    fireEvent.change(picker, { target: { value: 'series::planned' } });
    expect(useBuilder.getState().selection).toEqual({ element: 'series', seriesKey: 'planned' });
  });

  it('the Measure filter redraws the shaded gap with the selected measures (M3)', async () => {
    renderUi(<ExplorePage />);
    await waitFor(() => expect(useBuilder.getState().spec.chartType).toBe('shadedGap'));
    await waitFor(() => expect(screen.getByTestId('engine-chart').querySelector('polygon[data-role="band"]')).not.toBeNull());
    act(() => useFilterStore.getState().setMeasures({ measures: ['actual'], cumulative: true }));
    expect(await screen.findByTestId('measure-note')).toHaveTextContent('Actual (cumulative)');
    await waitFor(() => expect(screen.getByTestId('engine-chart').querySelector('polygon[data-role="band"]')).toBeNull());
    // The saved spec is untouched.
    expect(useBuilder.getState().spec.wells.y).toEqual(['planned', 'actual']);
  });

  it('pins filters to the chart while Explore is open', async () => {
    renderUi(<ExplorePage />);
    await waitFor(() => expect(useFilterStore.getState().pinTarget).toBe('explore'));
  });

  it('accepts a field dropped on a well', async () => {
    renderUi(<ExplorePage />);
    await waitFor(() => expect(useBuilder.getState().spec.chartType).toBe('shadedGap'));
    const data = { getData: (t: string) => (t === 'application/x-chartmaker-field' ? 'hull' : ''), setData: () => undefined };
    fireEvent.drop(screen.getByTestId('well-facet'), { dataTransfer: data });
    expect(useBuilder.getState().spec.wells.facet).toEqual(['hull']);
  });
});

describe('app shell', () => {
  beforeEach(() => resetApp());

  it('renders landmarks, toggles the theme and navigates with shortcuts', async () => {
    const user = userEvent.setup();
    useThemeStore.getState().setPreference('light');
    renderUi(<App />);
    expect(screen.getByRole('banner')).toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: 'Pages' })).toBeInTheDocument();
    expect(screen.getByRole('main')).toBeInTheDocument();
    expect(screen.getByRole('complementary', { name: 'Filters' })).toBeInTheDocument();
    await user.click(screen.getByTestId('theme-toggle'));
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
    expect(useThemeStore.getState().scheme).toBe('dark');

    const pending = { g: false };
    const key = (k: string) => handleShortcut({ key: k, ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, target: document.body }, pending);
    expect(key('g')).toBe(true);
    expect(key('c')).toBe(true);
    expect(useRouter.getState().path).toBe('/checks');
    expect(await screen.findByRole('heading', { name: 'Checks', level: 1 })).toBeInTheDocument();
    key('?');
    expect(useShell.getState().shortcutsOpen).toBe(true);
    expect(await screen.findByRole('dialog', { name: 'Keyboard shortcuts' })).toBeInTheDocument();
  });
});
