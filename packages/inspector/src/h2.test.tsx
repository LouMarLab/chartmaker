/**
 * Inspector parts of stream H2: texture / picture / rectangular / path / preset gradient fills (CO-06, FO-03, FO-04,
 * FO-08), compound lines (FO-23), shadow presets (FO-41/42), series order (EL-96), "don't rely on colour alone"
 * (IA-15) and the contrast warning pointing to the accessible palette (IA-16).
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import type { ReactElement } from 'react';
import type { ChartSpec, FillSpec, PictureFill, ShadowSpec, StrokeSpec } from '@chartmaker/contracts';
import { compileChart, presetGradient } from '@chartmaker/chart-engine';
import { FillEditor, Inspector, PaletteEditor, PictureFillEditor, ShadowEditor, StrokeEditor, moveSeries, pictureFillFromFile, seriesKeysOf } from './index.js';
import type { EditorProps, PictureCodec } from './index.js';

afterEach(cleanup);

function Stateful<T>({ Editor, onValue, initial }: { Editor: (p: EditorProps<T>) => ReactElement; onValue: (v: T | undefined) => void; initial?: T }): ReactElement {
  const [v, setV] = useState<T | undefined>(initial);
  return (
    <Editor
      label="Thing"
      value={v}
      onChange={(n) => {
        onValue(n);
        setV(n);
      }}
    />
  );
}

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAgAAAAECAIAAAA8r+mnAAAAFUlEQVR42mNQrX0AR+9yteGIgXoSAHjrMIFEeh1BAAAAAElFTkSuQmCC';

/** Fake browser codec: `size` px images; encodings shrink with the pixel count. */
function codec(width: number, height: number, bytesPerPixel = 1): PictureCodec & { encodes: string[] } {
  const encodes: string[] = [];
  return {
    encodes,
    readDataUrl: () => Promise.resolve(PNG),
    decode: () => Promise.resolve({ width, height, source: 'bitmap' }),
    encode: (_s, w, h, type, q) => {
      encodes.push(`${type} ${w}x${h}${q ? ` ${q}` : ''}`);
      const head = `data:${type};base64,`;
      const n = Math.round(w * h * bytesPerPixel * (type === 'image/jpeg' ? (q ?? 1) / 4 : 1));
      return Promise.resolve(head + 'A'.repeat(n));
    },
  };
}

describe('picture fills from a file (CO-06, FO-08)', () => {
  it('a picture fill without its picture (not in this tab) asks for it again (A-150)', () => {
    render(<FillEditor label="Fill" value={{ type: 'picture', ref: 'pic-abc-1', width: 10, height: 5, name: 'logo.png' }} onChange={() => undefined} />);
    expect(screen.getByRole('note').textContent).toMatch(/logo\.png is not in this tab: pictures are not saved with the chart/);
  });

  it('keeps a small picture as is', async () => {
    const f = await pictureFillFromFile(new File(['x'], 'logo.png', { type: 'image/png' }), codec(8, 4));
    expect(f).toEqual({ type: 'picture', src: PNG, width: 8, height: 4, mode: 'stretch', name: 'logo.png' });
  });

  it('downscales large pictures to 1024 px and re-encodes until they fit the cap', async () => {
    const c = codec(4000, 2000);
    const f = await pictureFillFromFile(new File(['x'], 'photo.jpg', { type: 'image/jpeg' }), c, 100_000);
    expect(c.encodes[0]).toBe('image/png 1024x512');
    expect(f.src.length).toBeLessThanOrEqual(100_000);
    expect(f.width / f.height).toBeCloseTo(2, 1);
    expect(f.src.startsWith('data:image/')).toBe(true);
  });

  it('rejects non-images and pictures that cannot be made small enough', async () => {
    await expect(pictureFillFromFile(new File(['x'], 'a.txt', { type: 'text/plain' }), codec(10, 10))).rejects.toThrow(/image file/);
    await expect(pictureFillFromFile(new File(['x'], 'a.png', { type: 'image/png' }), codec(4000, 4000, 10), 10)).rejects.toThrow(/too large/);
  });

  it('picture editor: file → embedded fill with the size cap stated; layout, units and tile options', async () => {
    const onChange = vi.fn();
    function P(): ReactElement {
      const [v, setV] = useState<PictureFill | undefined>(undefined);
      return (
        <PictureFillEditor
          value={v}
          codec={codec(8, 4)}
          onChange={(n) => {
            onChange(n);
            setV(n as PictureFill);
          }}
        />
      );
    }
    render(<P />);
    expect(screen.getByText(/downscaled to at most 256 KB and kept in this tab only/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Insert picture from a file'), { target: { files: [new File(['x'], 'logo.png', { type: 'image/png' })] } });
    await waitFor(() => expect(onChange).toHaveBeenCalled());
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ type: 'picture', src: PNG, width: 8, height: 4 }));
    await userEvent.selectOptions(screen.getByLabelText('Picture layout'), 'stackScale');
    await userEvent.type(screen.getByLabelText('Units per picture'), '5');
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ mode: 'stackScale', unitsPerPicture: 5 }));
    await userEvent.selectOptions(screen.getByLabelText('Picture layout'), 'tile');
    await userEvent.selectOptions(screen.getByLabelText('Mirror type'), 'both');
    await userEvent.type(screen.getByLabelText('Tile offset x'), '3');
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ mode: 'tile', tile: { mirror: 'both', offsetX: 3 } }));
  });
});

describe('fill editor: textures and gradients (FO-03, FO-04, FO-08)', () => {
  it('texture: pick one of 24, scale and transparency', async () => {
    const onValue = vi.fn();
    render(<Stateful<FillSpec> Editor={FillEditor} onValue={onValue} />);
    await userEvent.selectOptions(screen.getByLabelText('Fill type'), 'texture');
    expect(screen.getByLabelText('Texture').querySelectorAll('option')).toHaveLength(24);
    await userEvent.selectOptions(screen.getByLabelText('Texture'), 'oak');
    await userEvent.type(screen.getByLabelText('Texture transparency'), '40');
    expect(onValue).toHaveBeenLastCalledWith({ type: 'texture', texture: 'oak', transparency: 0.4 });
  });

  it('rectangular and path gradients keep their stops; presets fill in editable stops', async () => {
    const onValue = vi.fn();
    render(<Stateful<FillSpec> Editor={FillEditor} onValue={onValue} initial={'#ED7D31'} />);
    await userEvent.selectOptions(screen.getByLabelText('Fill type'), 'rectangular');
    expect(onValue).toHaveBeenLastCalledWith(expect.objectContaining({ type: 'rectangular', origin: 'center' }));
    await userEvent.selectOptions(screen.getByLabelText('Direction'), 'topLeft');
    await userEvent.selectOptions(screen.getByLabelText('Preset gradient'), 'dark');
    await userEvent.selectOptions(screen.getByLabelText('Accent'), '#70AD47');
    await userEvent.click(screen.getByRole('button', { name: 'Apply preset' }));
    expect(onValue).toHaveBeenLastCalledWith({ type: 'rectangular', origin: 'topLeft', stops: presetGradient('#70AD47', 'dark').stops });
    expect(screen.getByRole('list', { name: 'Gradient stops' }).children).toHaveLength(3);
    await userEvent.selectOptions(screen.getByLabelText('Fill type'), 'path');
    expect(onValue).toHaveBeenLastCalledWith({ type: 'path', stops: presetGradient('#70AD47', 'dark').stops });
    await userEvent.selectOptions(screen.getByLabelText('Fill type'), 'linear');
    await userEvent.selectOptions(screen.getByLabelText('Preset gradient'), 'radial');
    await userEvent.click(screen.getByRole('button', { name: 'Apply preset' }));
    expect(onValue).toHaveBeenLastCalledWith(expect.objectContaining({ type: 'radial' }));
  });

  it('picture is offered and shows the file picker', async () => {
    render(<Stateful<FillSpec> Editor={FillEditor} onValue={() => {}} />);
    await userEvent.selectOptions(screen.getByLabelText('Fill type'), 'picture');
    expect(screen.getByLabelText('Insert picture from a file')).toBeTruthy();
  });
});

describe('lines and shadows (FO-23, FO-41, FO-42)', () => {
  it('stroke editor sets the compound type (simple clears it)', async () => {
    const onValue = vi.fn();
    render(<Stateful<StrokeSpec> Editor={StrokeEditor} onValue={onValue} />);
    await userEvent.selectOptions(screen.getByLabelText('Compound type'), 'thickThin');
    expect(onValue).toHaveBeenLastCalledWith({ compound: 'thickThin' });
    await userEvent.selectOptions(screen.getByLabelText('Compound type'), 'simple');
    expect(onValue).toHaveBeenLastCalledWith(undefined);
  });

  it('shadow editor applies inner and perspective presets and edits perspective parameters', async () => {
    const onValue = vi.fn();
    render(<Stateful<ShadowSpec> Editor={ShadowEditor} onValue={onValue} />);
    const presets = screen.getByLabelText('Presets');
    expect(presets.querySelectorAll('option').length).toBe(1 + 23);
    await userEvent.selectOptions(presets, 'innerTopLeft');
    expect(onValue).toHaveBeenLastCalledWith(expect.objectContaining({ type: 'inner', preset: 'innerTopLeft' }));
    await userEvent.selectOptions(screen.getByLabelText('Presets'), 'perspectiveLowerRight');
    expect(onValue).toHaveBeenLastCalledWith(expect.objectContaining({ type: 'perspective', scaleY: -0.35, skewX: 40 }));
    const angle = screen.getByLabelText('Perspective angle');
    await userEvent.clear(angle);
    await userEvent.type(angle, '20');
    expect(onValue).toHaveBeenLastCalledWith(expect.objectContaining({ skewX: 20 }));
    await userEvent.selectOptions(screen.getByLabelText('Shadow type'), 'outer');
    expect((onValue.mock.calls.at(-1)?.[0] as ShadowSpec).type).toBeUndefined();
  });
});

describe('series order (EL-96)', () => {
  const spec: ChartSpec = { specVersion: 1, id: 's', type: 'column', encodings: { x: 'team', y: ['planned', 'actual', 'forecast'] } };

  it('derives the plot order and moves a series', () => {
    expect(seriesKeysOf(spec)).toEqual(['planned', 'actual', 'forecast']);
    expect(seriesKeysOf({ ...spec, seriesOrder: ['forecast'] })).toEqual(['forecast', 'planned', 'actual']);
    expect(moveSeries(spec, seriesKeysOf(spec), 'forecast', -1).seriesOrder).toEqual(['planned', 'forecast', 'actual']);
    expect(moveSeries(spec, seriesKeysOf(spec), 'planned', -1)).toBe(spec);
    // Series split by a field: keys come from the rendered scene.
    const data = { fields: [{ name: 'team', type: 'string' as const }, { name: 'h', type: 'number' as const }, { name: 'kind', type: 'string' as const }], columns: { team: ['A', 'A'], h: [1, 2], kind: ['x', 'y'] } };
    const long: ChartSpec = { specVersion: 1, id: 'l', type: 'column', encodings: { x: 'team', y: 'h', series: 'kind' } };
    expect(seriesKeysOf(long, compileChart(long, data, { width: 300, height: 200 }).scene)).toEqual(['x', 'y']);
  });

  it('the series inspector moves the series up and down with an undo description', async () => {
    const log = vi.fn();
    function Host(): ReactElement {
      const [s, setS] = useState(spec);
      return <Inspector spec={s} selection={{ element: 'series', seriesKey: 'actual' }} onChange={(n, d) => (log(n, d), setS(n))} />;
    }
    render(<Host />);
    expect(screen.getByText(/Plotted 2 of 3/)).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Move up' }));
    expect(log).toHaveBeenLastCalledWith(expect.objectContaining({ seriesOrder: ['actual', 'planned', 'forecast'] }), 'Series actual: move up');
    expect((screen.getByRole('button', { name: 'Move up' }) as HTMLButtonElement).disabled).toBe(true);
    await userEvent.click(screen.getByRole('button', { name: 'Reset order' }));
    expect(log.mock.calls.at(-1)?.[0].seriesOrder).toBeUndefined();
  });
});

describe('accessibility options (IA-15, IA-16)', () => {
  it("chart inspector has the \"don't rely on colour alone\" option", async () => {
    const log = vi.fn();
    render(<Inspector spec={{ specVersion: 1, id: 'c', type: 'column', encodings: { x: 'a', y: 'b' } }} selection={{ element: 'chart' }} onChange={log} />);
    await userEvent.click(screen.getByLabelText("Don't rely on colour alone (patterns, dashes, marker shapes)"));
    expect(log.mock.calls.at(-1)?.[0].accessibility).toEqual({ distinctPatterns: true });
  });

  it('the < 3:1 contrast warning points to the accessible contrast palette', async () => {
    const onChange = vi.fn();
    render(<PaletteEditor label="Palette" value={['#ffff00', '#257de0']} onChange={onChange} background="#ffffff" />);
    expect(screen.getByText(/needs 3:1/)).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Use the accessible contrast palette' }));
    expect(onChange).toHaveBeenLastCalledWith('accessibleContrast');
    cleanup();
    render(<PaletteEditor label="Palette" value="accessibleContrast" onChange={onChange} background="#ffffff" />);
    expect(screen.getByText('No contrast or colour-blindness issues.')).toBeTruthy();
  });
});
