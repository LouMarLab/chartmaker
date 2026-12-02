import { describe, expect, it } from 'vitest';
import { findEmbeddedPictures, validateDefinition } from '../src/validation/index';

const PNG = 'data:image/png;base64,iVBORw0KGgo=';
const spec = (fill: Record<string, unknown>) => ({ spec: { specVersion: 1, id: 'c', type: 'column', encodings: {}, style: { chartArea: { fill } } } });

describe('definitions never embed pictures (A-150)', () => {
  it('finds picture fills with src and loose data:image strings, by path only', () => {
    expect(findEmbeddedPictures(spec({ type: 'picture', src: PNG, width: 1, height: 1 }))).toEqual([
      { path: '$.spec.style.chartArea.fill.src', message: expect.stringMatching(/stay in the browser tab/) as unknown as string },
    ]);
    expect(findEmbeddedPictures({ note: PNG })[0]?.path).toBe('$.note');
    expect(findEmbeddedPictures(spec({ type: 'picture', src: 'https://example.invalid/x.png', width: 1, height: 1 }))[0]?.path).toBe('$.spec.style.chartArea.fill.src');
    expect(findEmbeddedPictures(spec({ type: 'picture', ref: 'pic-abc-1', width: 1, height: 1 }))).toEqual([]);
  });

  it('validateDefinition reports kind "picture" and accepts the settings without the picture', () => {
    const bad = validateDefinition({ type: 'chart', name: 'x', body: spec({ type: 'picture', src: PNG, width: 1, height: 1 }) });
    expect(bad.ok).toBe(false);
    expect(bad.issues.some((i) => i.kind === 'picture')).toBe(true);
    const good = validateDefinition({ type: 'chart', name: 'x', body: spec({ type: 'picture', ref: 'pic-abc-1', width: 1, height: 1 }) });
    expect(good.issues.filter((i) => i.kind === 'picture')).toEqual([]);
  });
});
