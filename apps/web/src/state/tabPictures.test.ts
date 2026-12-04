import { beforeEach, describe, expect, it } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import type { ChartDefinitionBody, ChartSpec } from '@chartmaker/contracts';
import { IdbDefinitionsClient } from '../definitions/idbClient';
import { keepPicturesInTab } from '../definitions/definitionsStore';
import { decodeSharedChart, encodeSharedChart } from '../explore/shareLinkCodec';
import { dropPictureData, forgetPictures, hasMissingPicture, pictureRef, recallPicture, restorePictures, stripPictures } from './tabPictures';

/** A 1×1 PNG (synthetic). */
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==';

function chartWithPicture(): ChartSpec {
  return {
    specVersion: 1,
    id: 'c1',
    type: 'column',
    encodings: { x: 'team', y: 'remaining' },
    series: [{ key: 'remaining', style: { fill: { type: 'picture', src: PNG, width: 1, height: 1, mode: 'stack', name: 'logo.png' } } }],
  } as ChartSpec;
}

const fillOf = (spec: ChartSpec): Record<string, unknown> => (spec.series?.[0]?.style as unknown as { fill: Record<string, unknown> }).fill;

describe('picture fills stay in the tab (A-150)', () => {
  beforeEach(() => forgetPictures());

  it('strips the picture but keeps the settings and a ref; restores it from the tab', () => {
    const spec = chartWithPicture();
    const stripped = stripPictures(spec);
    expect(JSON.stringify(stripped)).not.toContain('data:image');
    expect(fillOf(stripped)).toEqual({ type: 'picture', width: 1, height: 1, mode: 'stack', name: 'logo.png', ref: pictureRef(PNG) });
    expect(fillOf(spec).src).toBe(PNG); // the input is not changed
    expect(recallPicture(pictureRef(PNG))).toBe(PNG);
    expect(fillOf(restorePictures(stripped)).src).toBe(PNG);
    expect(hasMissingPicture(stripped)).toBe(true);
    expect(hasMissingPicture(spec)).toBe(false);
  });

  it('returns the same object when there is no picture, and nothing comes back after the tab forgets', () => {
    const plain = { spec: { specVersion: 1, id: 'p', type: 'line', encodings: {} } };
    expect(stripPictures(plain)).toBe(plain);
    const stripped = stripPictures(chartWithPicture());
    forgetPictures();
    expect(fillOf(restorePictures(stripped)).src).toBeUndefined();
  });

  it('drops pictures from outside the tab without remembering them', () => {
    const outside = dropPictureData(chartWithPicture());
    expect(fillOf(outside).src).toBeUndefined();
    expect(recallPicture(pictureRef(PNG))).toBeUndefined();
  });

  it('a saved chart holds no picture (local store); reopening it in the same tab shows it, a new tab does not', async () => {
    const raw = new IdbDefinitionsClient(new IDBFactory());
    const client = keepPicturesInTab(raw);
    const body: ChartDefinitionBody = { spec: chartWithPicture() };
    const saved = await client.create<ChartDefinitionBody>({ type: 'chart', name: 'Pictured', body });
    expect(fillOf(saved.body.spec).src).toBe(PNG);

    const stored = await raw.get<ChartDefinitionBody>(saved.id);
    expect(JSON.stringify(stored)).not.toContain('data:image');
    expect(fillOf(stored.body.spec).ref).toBe(pictureRef(PNG));

    expect(fillOf((await client.get<ChartDefinitionBody>(saved.id)).body.spec).src).toBe(PNG);
    expect(JSON.stringify(await client.exportOne(saved.id))).not.toContain('data:image');

    forgetPictures(); // a reload or another tab
    const reopened = await client.get<ChartDefinitionBody>(saved.id);
    expect(fillOf(reopened.body.spec).src).toBeUndefined();
    expect(hasMissingPicture(reopened.body.spec)).toBe(true);
  });

  it('the local store refuses a definition that still embeds a picture', async () => {
    const raw = new IdbDefinitionsClient(new IDBFactory());
    await expect(raw.create({ type: 'chart', name: 'Raw', body: { spec: chartWithPicture() } })).rejects.toThrow(/picture/);
  });

  it('share links carry the fill settings, never the picture', async () => {
    const link = await encodeSharedChart({ spec: chartWithPicture(), datasetKinds: [] }, { compress: false });
    const json = new TextDecoder().decode(Uint8Array.from(atob(link.slice(2).replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - ((link.length - 2) % 4)) % 4)), (c) => c.charCodeAt(0)));
    expect(json).not.toContain('data:image');
    expect(fillOf((await decodeSharedChart(link)).spec).src).toBe(PNG); // same tab
    forgetPictures();
    expect(fillOf((await decodeSharedChart(link)).spec).src).toBeUndefined();
  });
});
