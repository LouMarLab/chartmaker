import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import type { ReactElement } from 'react';
import type { ChartSpec, FillSpec, StrokeSpec } from '@chartmaker/contracts';
import { FillEditor, Inspector, PaletteEditor, StrokeEditor, ThemePicker } from './index.js';
import type { ElementSelection } from './index.js';

afterEach(cleanup);

const spec: ChartSpec = {
  specVersion: 1,
  id: 'c',
  type: 'column',
  title: 'Hours by team',
  encodings: { x: 'team', y: ['planned', 'actual'] },
};

/** Host keeping the spec in state, recording onChange calls (like the app's undo stack). */
function Host({ selection, initial = spec, log }: { selection: ElementSelection; initial?: ChartSpec; log: (s: ChartSpec, d: string) => void }): ReactElement {
  const [s, setS] = useState(initial);
  return (
    <Inspector
      spec={s}
      selection={selection}
      onChange={(next, d) => {
        log(next, d);
        setS(next);
      }}
    />
  );
}

describe('<Inspector>', () => {
  it('renders a labelled section with grouped, labelled controls', () => {
    render(<Inspector spec={spec} selection={{ element: 'axis', axis: 'y' }} onChange={() => {}} />);
    expect(screen.getByRole('heading', { name: 'Vertical axis' })).toBeTruthy();
    expect(screen.getByRole('region', { name: 'Vertical axis' })).toBeTruthy();
    expect(screen.getByRole('group', { name: 'Axis options' })).toBeTruthy();
    expect(screen.getByLabelText('Axis type')).toBeTruthy();
    expect(screen.getByLabelText('Number format')).toBeTruthy();
    expect(screen.getByLabelText('Label rotation')).toBeTruthy();
    // Every form control has an accessible name.
    for (const el of screen.getByRole('region').querySelectorAll('input, select, textarea')) {
      const named = el.getAttribute('aria-label') || (el.id && document.querySelector(`label[for="${CSS.escape(el.id)}"]`));
      expect(named, el.outerHTML).toBeTruthy();
    }
  });

  it('emits immutable updates with an undo description', async () => {
    const log = vi.fn();
    render(<Host selection={{ element: 'axis', axis: 'y' }} log={log} />);
    await userEvent.selectOptions(screen.getByLabelText('Axis type'), 'log');
    expect(log).toHaveBeenLastCalledWith(expect.objectContaining({ axes: { y: { type: 'log' } } }), 'Vertical axis: Axis type → log');
    await userEvent.type(screen.getByLabelText('Number format'), '0%');
    const [last, desc] = log.mock.calls[log.mock.calls.length - 1] as [ChartSpec, string];
    expect(last.axes?.y?.numberFormat).toBe('0%');
    expect(desc).toBe('Vertical axis: Number format → 0%');
    expect(spec.axes).toBeUndefined();
  });

  it('edits a series stroke (colour, width, dash) and creates the series entry', async () => {
    const log = vi.fn();
    render(<Host selection={{ element: 'series', seriesKey: 'actual' }} log={log} />);
    const group = screen.getByRole('group', { name: 'Line / border' });
    fireEvent.change(within(group).getByLabelText('Width'), { target: { value: '3' } });
    await userEvent.selectOptions(within(group).getByLabelText('Dash'), 'dash');
    const last = log.mock.calls[log.mock.calls.length - 1]?.[0] as ChartSpec;
    expect(last.series).toEqual([{ key: 'actual', style: { stroke: { width: 3, dash: 'dash' } } }]);
  });

  it('is keyboard operable (tab to a checkbox, toggle with space)', async () => {
    const log = vi.fn();
    render(<Host selection={{ element: 'legend' }} log={log} />);
    const box = screen.getByLabelText('Show legend');
    box.focus();
    await userEvent.keyboard(' ');
    expect((log.mock.calls[0]?.[0] as ChartSpec).legend?.visible).toBe(true);
    await userEvent.tab();
    expect(document.activeElement).toBe(screen.getByLabelText('Position'));
  });

  it('shows the chart family options from the plugin', () => {
    render(<Inspector spec={{ ...spec, type: 'doughnut' }} selection={{ element: 'chart' }} onChange={() => {}} />);
    expect(screen.getByRole('group', { name: 'Pie options' })).toBeTruthy();
    expect(screen.getByLabelText('Hole size')).toBeTruthy();
    expect(screen.getByLabelText('First slice angle')).toBeTruthy();
  });

  it('edits the title (string shorthand becomes an object)', async () => {
    const log = vi.fn();
    render(<Host selection={{ element: 'title' }} log={log} />);
    const font = screen.getByRole('group', { name: 'Font' });
    fireEvent.change(within(font).getByLabelText('Size'), { target: { value: '20' } });
    expect((log.mock.calls[0]?.[0] as ChartSpec).title).toEqual({ text: 'Hours by team', style: { font: { size: 20 } } });
  });

  it('theme element: picker previews light and dark variants', async () => {
    const log = vi.fn();
    render(<Host selection={{ element: 'theme' }} log={log} />);
    expect(screen.getByRole('figure', { name: 'light variant' })).toBeTruthy();
    expect(screen.getByRole('figure', { name: 'dark variant' })).toBeTruthy();
    await userEvent.selectOptions(screen.getByLabelText('Mode'), 'dark');
    expect(log).toHaveBeenLastCalledWith(expect.objectContaining({ style: { theme: 'dark' } }), 'Theme: dark');
  });
});

describe('editors', () => {
  function Stateful<T>({ Editor, initial, onValue }: { Editor: (p: { label: string; value: T | undefined; onChange(n: T | undefined): void }) => ReactElement; initial?: T; onValue(v: T | undefined): void }): ReactElement {
    const [v, setV] = useState<T | undefined>(initial);
    return (
      <Editor
        label="Fill"
        value={v}
        onChange={(n) => {
          setV(n);
          onValue(n);
        }}
      />
    );
  }

  it('fill editor: solid → linear gradient with stops → pattern', async () => {
    const onValue = vi.fn();
    render(<Stateful<FillSpec> Editor={FillEditor} onValue={onValue} />);
    await userEvent.selectOptions(screen.getByLabelText('Fill type'), 'solid');
    expect(onValue).toHaveBeenLastCalledWith({ type: 'solid', color: '#4472C4' });
    await userEvent.selectOptions(screen.getByLabelText('Fill type'), 'linear');
    expect(screen.getByRole('list', { name: 'Gradient stops' }).children).toHaveLength(2);
    await userEvent.click(screen.getByRole('button', { name: 'Add stop' }));
    expect((onValue.mock.calls[onValue.mock.calls.length - 1]?.[0] as { stops: unknown[] }).stops).toHaveLength(3);
    await userEvent.click(screen.getByRole('button', { name: 'Remove stop 3' }));
    await userEvent.selectOptions(screen.getByLabelText('Fill type'), 'pattern');
    await userEvent.selectOptions(screen.getByLabelText('Pattern'), 'smCheck');
    expect(onValue).toHaveBeenLastCalledWith(expect.objectContaining({ type: 'pattern', pattern: 'smCheck' }));
  });

  it('stroke editor: arrows, cap/join and hiding the line', async () => {
    const onValue = vi.fn();
    render(<Stateful<StrokeSpec> Editor={StrokeEditor} onValue={onValue} />);
    await userEvent.selectOptions(screen.getByLabelText('End arrow'), 'stealth');
    await userEvent.selectOptions(screen.getByLabelText('Cap'), 'round');
    await userEvent.click(screen.getByLabelText('Show line'));
    expect(onValue).toHaveBeenLastCalledWith({ endArrow: { type: 'stealth' }, cap: 'round', visible: false });
  });

  it('palette editor: custom colours, reorder, import, warnings', async () => {
    const onChange = vi.fn();
    function P(): ReactElement {
      const [v, setV] = useState<string | string[] | undefined>(undefined);
      return (
        <PaletteEditor
          label="Palette"
          value={v}
          background="#ffffff"
          onChange={(n) => {
            setV(n);
            onChange(n);
          }}
        />
      );
    }
    render(<P />);
    // The default palette is CVD-safe; its lighter hues are flagged for < 3:1 contrast on white.
    expect(screen.getByRole('status').textContent).not.toMatch(/look alike/);
    await userEvent.selectOptions(screen.getByLabelText('Palette'), 'custom');
    expect((onChange.mock.calls[0]?.[0] as string[]).length).toBe(8);
    await userEvent.click(screen.getByRole('button', { name: 'Move colour 2 up' }));
    expect((onChange.mock.calls[1]?.[0] as string[])[0]).toBe('#f47230');
    await userEvent.type(screen.getByLabelText('Import hex list'), '#ff0000, #00aa00, #fdfdfd');
    await userEvent.click(screen.getByRole('button', { name: 'Import' }));
    expect(onChange).toHaveBeenLastCalledWith(['#FF0000', '#00AA00', '#FDFDFD']);
    const warnings = screen.getByRole('list', { name: 'Palette warnings' });
    expect(within(warnings).getAllByRole('listitem').length).toBeGreaterThanOrEqual(2);
    await userEvent.click(screen.getByRole('button', { name: 'Remove colour 3' }));
    expect(onChange).toHaveBeenLastCalledWith(['#FF0000', '#00AA00']);
  });

  it('theme picker reports both modes with text contrast', () => {
    render(<ThemePicker theme="auto" palette="okabeIto" onChange={() => {}} />);
    expect(screen.getByRole('figure', { name: 'light variant' }).textContent).toMatch(/text \d+\.\d:1/);
  });
});
