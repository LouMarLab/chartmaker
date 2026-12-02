/**
 * Inspector controls of stream H1: font effects, text options, manual layout (lock aspect), rich-text runs, legend
 * entries, the data-label legend key, axis "Linked to source" (EL-40) and "Reset to match style" (EL-112).
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import type { ReactElement } from 'react';
import type { AxisId, ChartSpec } from '@chartmaker/contracts';
import { coreRegistry, compileChart } from '@chartmaker/chart-engine';
import { Inspector, hasManualFormatting, nextLayout, resetElementFormatting, selectionFromMark } from './index.js';
import type { ElementSelection } from './index.js';

afterEach(cleanup);

const spec: ChartSpec = {
  specVersion: 1,
  id: 'c',
  type: 'column',
  title: 'Hours by team',
  encodings: { x: 'team', y: ['planned', 'actual'] },
  axes: { y: { numberFormat: '#,##0' } },
};

function Host({ selection, initial = spec, log, sourceFormats }: { selection: ElementSelection; initial?: ChartSpec; log: (s: ChartSpec, d: string) => void; sourceFormats?: Partial<Record<AxisId, string>> }): ReactElement {
  const [s, setS] = useState(initial);
  return (
    <Inspector
      spec={s}
      selection={selection}
      {...(sourceFormats ? { sourceFormats } : {})}
      onChange={(next, d) => {
        log(next, d);
        setS(next);
      }}
    />
  );
}

const last = (log: ReturnType<typeof vi.fn>): ChartSpec => log.mock.calls.at(-1)?.[0] as ChartSpec;

describe('font effects and text options (FO-63…FO-69)', () => {
  it('sets underline, strikethrough, superscript, caps and spacing on the title font', async () => {
    const log = vi.fn();
    render(<Host selection={{ element: 'title' }} log={log} />);
    const fx = screen.getByRole('group', { name: 'Font effects' });
    await userEvent.selectOptions(within(fx).getByLabelText('Underline'), 'double');
    await userEvent.selectOptions(within(fx).getByLabelText('Strikethrough'), 'single');
    await userEvent.selectOptions(within(fx).getByLabelText('Superscript / subscript'), 'superscript');
    await userEvent.selectOptions(within(fx).getByLabelText('Caps'), 'small');
    fireEvent.change(within(fx).getByLabelText('Character spacing'), { target: { value: '1.5' } });
    fireEvent.change(within(fx).getByLabelText('Underline colour'), { target: { value: '#c00000' } });
    expect(last(log).title).toEqual({ text: 'Hours by team', style: { font: { underline: 'double', strike: 'single', baselineShift: 30, caps: 'small', letterSpacing: 1.5, underlineColor: '#c00000' } } });
  });

  it('edits text fill, outline, effects, direction and alignment', async () => {
    const log = vi.fn();
    render(<Host selection={{ element: 'title' }} log={log} />);
    const to = screen.getByRole('group', { name: 'Text options' });
    await userEvent.selectOptions(within(to).getByLabelText('Text fill'), 'gradient');
    await userEvent.click(within(to).getByLabelText('Text outline'));
    await userEvent.click(within(to).getByLabelText('Text shadow'));
    await userEvent.click(within(to).getByLabelText('Text glow'));
    await userEvent.click(within(to).getByLabelText('Reflection'));
    await userEvent.selectOptions(within(to).getByLabelText('Text direction'), 'rotate270');
    await userEvent.selectOptions(within(to).getByLabelText('Vertical alignment'), 'middleCentered');
    fireEvent.change(within(to).getByLabelText('Custom angle'), { target: { value: '-30' } });
    await userEvent.click(within(to).getByLabelText('Wrap text in shape'));
    fireEvent.change(within(to).getByLabelText('Internal margin'), { target: { value: '6' } });
    const text = (last(log).title as unknown as { style: { text: Record<string, unknown> } }).style.text;
    expect(text).toMatchObject({
      fill: { type: 'linear', angle: 0 },
      outline: { color: '#000000', width: 0.75 },
      shadow: { dx: 1, dy: 1 },
      glow: { size: 4 },
      reflection: { opacity: 0.4 },
      direction: 'rotate270',
      verticalAlign: 'middleCentered',
      angle: -30,
      wrap: true,
      margins: 6,
    });
    // The spec stays valid for the engine.
    expect(() => compileChart(last(log), { fields: [], columns: {} }, { width: 300, height: 200 })).not.toThrow();
  });
});

describe('manual layout (EL-05, EL-106, FO-75)', () => {
  it('writes fractions of the chart from % fields and keeps the aspect when locked', async () => {
    const log = vi.fn();
    render(<Host selection={{ element: 'title' }} log={log} />);
    const lay = screen.getByRole('group', { name: 'Manual layout' });
    fireEvent.change(within(lay).getByLabelText('Left'), { target: { value: '10' } });
    fireEvent.change(within(lay).getByLabelText('Top'), { target: { value: '5' } });
    fireEvent.change(within(lay).getByLabelText('Width (% of chart)'), { target: { value: '40' } });
    fireEvent.change(within(lay).getByLabelText('Height (% of chart)'), { target: { value: '10' } });
    await userEvent.click(within(lay).getByLabelText('Lock aspect ratio'));
    fireEvent.change(within(lay).getByLabelText('Width (% of chart)'), { target: { value: '60' } });
    expect((last(log).title as { layout: unknown }).layout).toEqual({ x: 0.1, y: 0.05, w: 0.6, h: 0.15, lockAspect: true });
    await userEvent.click(within(lay).getByRole('button', { name: 'Automatic layout' }));
    expect((last(log).title as { layout?: unknown }).layout).toBeUndefined();
  });

  it('nextLayout scales the other side only when locked', () => {
    expect(nextLayout({ w: 0.2, h: 0.1 }, 'w', 0.4)).toEqual({ w: 0.4, h: 0.1 });
    expect(nextLayout({ w: 0.2, h: 0.1, lockAspect: true }, 'h', 0.3)).toEqual({ w: 0.6, h: 0.3, lockAspect: true });
    expect(nextLayout({ x: 0.1 }, 'x', undefined)).toBeUndefined();
  });

  it('offers the inner plot-area layout, legend and data-label layouts', () => {
    render(<Inspector spec={spec} selection={{ element: 'plotArea' }} onChange={() => {}} />);
    expect(screen.getByRole('group', { name: 'Inner plot area' })).toBeTruthy();
    cleanup();
    render(<Inspector spec={spec} selection={{ element: 'legend' }} onChange={() => {}} />);
    expect(screen.getByRole('group', { name: 'Manual layout' })).toBeTruthy();
    cleanup();
    render(<Inspector spec={spec} selection={{ element: 'dataLabels' }} onChange={() => {}} />);
    const lay = screen.getByRole('group', { name: 'Manual layout' });
    expect(within(lay).getByLabelText('Move right')).toBeTruthy();
    expect(screen.getByLabelText('Legend key')).toBeTruthy();
  });
});

describe('rich text (EL-03)', () => {
  it('adds runs, formats one and keeps the plain text in step', async () => {
    const log = vi.fn();
    render(<Host selection={{ element: 'title' }} log={log} />);
    const runs = screen.getByRole('group', { name: 'Rich text' });
    await userEvent.click(within(runs).getByRole('button', { name: 'Add run' }));
    fireEvent.change(within(runs).getByLabelText('Run 1 text'), { target: { value: 'Hours ' } });
    await userEvent.click(within(runs).getByRole('button', { name: 'Add run' }));
    fireEvent.change(within(runs).getByLabelText('Run 2 text'), { target: { value: 'by team' } });
    await userEvent.click(within(runs).getByLabelText('Run 2 bold'));
    fireEvent.change(within(runs).getByLabelText('Run 2 colour (CSS colour)'), { target: { value: '#C00000' } });
    expect(last(log).title).toEqual({ text: 'Hours by team', runs: [{ text: 'Hours ' }, { text: 'by team', font: { weight: 700, color: '#C00000' } }] });
    await userEvent.click(within(runs).getByRole('button', { name: 'Remove run 2' }));
    await userEvent.click(within(runs).getByRole('button', { name: 'Remove run 1' }));
    expect((last(log).title as { runs?: unknown }).runs).toBeUndefined();
  });

  it('shows the token help on the title text', () => {
    render(<Inspector spec={spec} selection={{ element: 'title' }} onChange={() => {}} />);
    expect(screen.getByLabelText('Text')).toBeTruthy();
  });
});

describe('legend entries (EL-14)', () => {
  it('opens a legend entry from its label and formats only that entry', async () => {
    const scene = compileChart({ ...spec, legend: { visible: true } }, { fields: [{ name: 'team', type: 'string' }, { name: 'planned', type: 'number' }, { name: 'actual', type: 'number' }], columns: { team: ['610'], planned: [1], actual: [2] } }, { width: 400, height: 300, registry: coreRegistry }).scene;
    const label = JSON.stringify(scene.root).match(/"id":"(c-c-legend-item-actual-label)"/)?.[1] as string;
    expect(selectionFromMark(label, scene)).toEqual({ element: 'legendEntry', seriesKey: 'actual' });
    const log = vi.fn();
    render(<Host selection={{ element: 'legendEntry', seriesKey: 'actual' }} log={log} />);
    expect(screen.getByRole('heading', { name: 'Legend entry actual' })).toBeTruthy();
    fireEvent.change(within(screen.getByRole('group', { name: 'Font' })).getByLabelText('Size'), { target: { value: '14' } });
    expect(last(log).legend).toEqual({ entryStyles: { actual: { font: { size: 14 } } } });
  });
});

describe('axis number format linked to source (EL-40)', () => {
  it('links, and unlinking writes the source format code', async () => {
    const log = vi.fn();
    render(<Host selection={{ element: 'axis', axis: 'y' }} log={log} sourceFormats={{ y: '#,##0.0 "h"' }} />);
    await userEvent.click(screen.getByLabelText('Linked to source'));
    expect(last(log).axes?.y).toEqual({ numberFormat: '#,##0', numberFormatLinked: true });
    await userEvent.click(screen.getByLabelText('Linked to source'));
    expect(last(log).axes?.y).toEqual({ numberFormat: '#,##0.0 "h"' });
  });
});

describe('reset to match style (EL-112)', () => {
  const formatted: ChartSpec = {
    ...spec,
    title: { text: 'Hours', runs: [{ text: 'Hours', font: { weight: 700 } }], style: { font: { underline: 'single' }, fill: '#eee' }, layout: { x: 0.1, y: 0.1 }, align: 'center' },
    legend: { position: 'right', style: { font: { size: 14 } }, entryStyles: { actual: { font: { weight: 700 } } }, layout: { x: 0.5 } },
    style: { plotArea: { fill: '#fafafa' }, plotAreaLayout: { x: 0.1, w: 0.8 } },
    series: [{ key: 'planned', label: 'Planned', style: { fill: '#f00' }, points: [{ match: { x: '610' }, style: { fill: '#0f0' } }] }],
  };
  it('clears every manual format of one element and keeps its content', () => {
    expect(resetElementFormatting(formatted, { element: 'title' }).title).toEqual({ text: 'Hours', align: 'center' });
    expect(resetElementFormatting(formatted, { element: 'legend' }).legend).toEqual({ position: 'right' });
    expect(resetElementFormatting(formatted, { element: 'legendEntry', seriesKey: 'actual' }).legend?.entryStyles).toBeUndefined();
    expect(resetElementFormatting(formatted, { element: 'plotArea' }).style).toBeUndefined();
    expect(resetElementFormatting(formatted, { element: 'series', seriesKey: 'planned' }).series).toEqual([{ key: 'planned', label: 'Planned', points: [{ match: { x: '610' } }] }]);
    expect(resetElementFormatting(spec, { element: 'title' })).toBe(spec);
    expect(resetElementFormatting(spec, { element: 'series', seriesKey: 'x' })).toBe(spec);
    expect(hasManualFormatting(spec, { element: 'legend' })).toBe(false);
  });

  it('is one undoable inspector action, disabled when nothing is formatted', async () => {
    const log = vi.fn();
    render(<Host selection={{ element: 'title' }} log={log} initial={formatted} />);
    await userEvent.click(screen.getByRole('button', { name: 'Reset to match style' }));
    expect(log).toHaveBeenCalledTimes(1);
    expect(log.mock.calls[0]?.[1]).toBe('Chart title: Reset to match style');
    expect((screen.getByRole('button', { name: 'Reset to match style' }) as HTMLButtonElement).disabled).toBe(true);
    cleanup();
    render(<Inspector spec={spec} selection={{ element: 'chart' }} onChange={() => {}} />);
    expect(screen.queryByRole('button', { name: 'Reset to match style' })).toBeNull();
  });
});
