/**
 * "Show source": lists the workbook cells (file · sheet!cell) behind a hovered chart mark or a check finding.
 * The cells come from the parser's source references; nothing is fetched or sent anywhere.
 */
import type { ReactElement } from 'react';
import type { DatumSourceRef } from '@chartmaker/contracts';
import { Dialog } from './ui';

/** One source cell for display. */
export interface SourceCell {
  file?: string;
  sheet?: string;
  /** Cell or range, A1 style. */
  cell?: string;
  row?: string | number;
}

/** Every cell of a datum source ref (aggregated datums list all their cells). */
export function cellsOf(ref: DatumSourceRef | undefined | null): SourceCell[] {
  if (!ref) return [];
  return ref.refs?.length ? ref.refs : [ref];
}

/** `sheet!D14` (or `sheet row 12`). */
export function formatCell(c: SourceCell): string {
  const where = c.cell ?? (c.row !== undefined ? `row ${c.row}` : '');
  return c.sheet ? `${c.sheet}!${where}` : where;
}

export interface SourceDialogProps {
  open: boolean;
  onOpenChange(open: boolean): void;
  /** What the cells are behind (mark or finding). */
  subject: string;
  cells: SourceCell[];
  /** True when the list was capped. */
  truncated?: boolean;
}

/** Modal list of source cells, grouped by file. */
export function SourceDialog({ open, onOpenChange, subject, cells, truncated }: SourceDialogProps): ReactElement {
  const byFile = new Map<string, SourceCell[]>();
  for (const c of cells) {
    const k = c.file ?? 'Uploaded file';
    const list = byFile.get(k) ?? [];
    list.push(c);
    byFile.set(k, list);
  }
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title="Source cells" description={`${subject} – ${cells.length} cell${cells.length === 1 ? '' : 's'} in the uploaded workbook${truncated ? ' (list capped)' : ''}.`}>
      <div className="table-wrap" tabIndex={0} style={{ maxHeight: 360 }} data-testid="source-cells">
        {cells.length === 0 ? (
          <p className="small muted">No source cells are recorded for this item (it is an aggregate or a derived value).</p>
        ) : (
          [...byFile].map(([file, list]) => (
            <section key={file} aria-label={file} style={{ marginBottom: 8 }}>
              <h3 className="section-label">{file}</h3>
              <ul className="small" style={{ margin: 0, paddingLeft: 18 }}>
                {list.map((c, i) => (
                  <li key={i}>
                    <code>{formatCell(c)}</code>
                  </li>
                ))}
              </ul>
            </section>
          ))
        )}
      </div>
    </Dialog>
  );
}
