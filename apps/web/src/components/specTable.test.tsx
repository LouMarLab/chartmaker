/** "Show me" tables (QA CM-14): sorted by the preset's natural key and paged, never thousands of rows at once. */
import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import type { FieldDef } from '@chartmaker/contracts';
import { SpecTable } from './SpecChart';
import { tableOf } from '../templates/modelTables';
import { querySpecFor } from '../templates/useTemplateData';
import { showMePreset } from '../checks/showMePresets';

describe('Show me tables', () => {
  it('H-08: the history table is ordered week → team → project so duplicated projects sit side by side', () => {
    const spec = showMePreset('hist.duplicates.table')!.spec();
    const dim = (name: string): FieldDef => ({ name, label: name, type: 'string', role: 'dimension', defaultAgg: 'none', tables: ['fact_history'] }) as FieldDef;
    const fields = ['isoWeek', 'team', 'project', 'periodName'].map(dim);
    const q = querySpecFor(spec, 'fact_history', fields, 'ds', []);
    expect(q.sort?.map((s) => s.field)).toEqual(['isoWeek', 'team', 'project', 'periodName']);
  });

  it('shows 100 rows per page with the row count and a page control', () => {
    const rows = Array.from({ length: 250 }, (_, i) => ({ key: `k${String(i).padStart(3, '0')}`, v: i }));
    const data = tableOf(
      [
        { name: 'key', type: 'string', semantic: 'key', label: 'Key' },
        { name: 'v', type: 'number', semantic: 'v', label: 'Value' },
      ],
      rows,
    );
    const { container } = render(<SpecTable spec={{ specVersion: 1, id: 't', type: 'table', encodings: {} }} data={data} caption="T" />);
    expect(container.querySelectorAll('tbody tr')).toHaveLength(100);
    expect(screen.getByRole('navigation', { name: 'Pages of rows' })).toHaveTextContent('Rows 1–100 of 250');
    fireEvent.click(screen.getByRole('button', { name: 'Last page' }));
    expect(container.querySelectorAll('tbody tr')).toHaveLength(50);
    expect(screen.getByRole('navigation', { name: 'Pages of rows' })).toHaveTextContent('Rows 201–250 of 250');
    expect(container.querySelector('tbody tr th')).toHaveTextContent('k200');
    // Dense (printed report) tables keep every row.
    const dense = render(<SpecTable spec={{ specVersion: 1, id: 't2', type: 'table', encodings: {} }} data={data} dense caption="T" />);
    expect(dense.container.querySelectorAll('tbody tr')).toHaveLength(250);
  });
});
