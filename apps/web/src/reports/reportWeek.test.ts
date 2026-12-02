import { describe, expect, it } from 'vitest';
import type { DatasetMeta } from '@chartmaker/contracts';
import { renderTokens, reportWeekFor } from './model';

const base = (over: Partial<DatasetMeta>): DatasetMeta => ({
  id: 'x',
  name: 'x',
  kind: 'p6-assignments',
  fileName: 'x.xlsx',
  uploadedAt: '2026-12-02T09:00:00Z',
  rowCounts: {},
  detection: { kind: 'p6-assignments', rule: 'r', confidence: 1, matchedSheets: [], matchedHeaders: [] },
  ...over,
});

describe('report week (CM-25)', () => {
  const pva = base({ id: 'pva', kind: 'pva-workbook', reportWeekRange: { first: 1, last: 45 }, dataDate: '2026-11-08' });
  const p6 = base({ id: 'p6', dataDate: '2026-11-15' });
  const hist = base({ id: 'h', kind: 'p6-history', isoWeekRange: { first: '2023-W48', last: '2026-W49' } });

  it('prefers the PSR report index, even when a P6 upload is active', () => {
    expect(reportWeekFor(p6, [pva, p6])).toBe(45);
  });
  it('falls back to the ISO week of the data date, then the last data week', () => {
    expect(reportWeekFor(p6, [p6])).toBe('2026-W46');
    expect(reportWeekFor(hist, [hist])).toBe('2026-W49');
    expect(reportWeekFor(undefined, [])).toBeUndefined();
  });
  it('an unknown report week hides its label instead of printing "Report week –"', () => {
    const ctx = { page: 1, pages: 1, appVersion: '0.1.0' };
    expect(renderTokens('Report week {reportWeek}', ctx)).toBe('');
    expect(renderTokens('Productivity · report week {reportWeek} · p{page}', ctx)).toBe('Productivity · · p1');
    expect(renderTokens('Report week {reportWeek}', { ...ctx, reportWeek: '2026-W46' })).toBe('Report week 2026-W46');
  });
});
