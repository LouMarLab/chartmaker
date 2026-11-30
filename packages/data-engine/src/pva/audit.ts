/**
 * Numeric-slot audit of the PvA team sheets (the Review's "16,120 pair slots; 0 one-sided blanks;
 * 0 internal gaps; 0 non-numeric"). Two views:
 * - `workbook` – slots are **column positions** 1…52 (D = 1), as the workbook's Review computes them
 *   (610/620 positions 51–52 do not exist and count as blank);
 * - `report` – slots are **report indices** 1…52 from the header labels (610/620 reports 42–43 missing →
 *   internal gaps).
 *
 * @packageDocumentation
 */
import type { CellKind, FactWeekly, PvaBlock } from '@chartmaker/contracts';

/** Audit result. */
export interface SlotAudit {
  /** Workstreams × S-codes × slots. */
  pairSlots: number;
  /** Exactly one of Planned/Actual blank between the first and last non-blank slot. */
  oneSidedBlanks: number;
  /** Both blank strictly between the first and last non-blank slot. */
  internalGaps: number;
  /** Workstreams with at least one internal gap. */
  internalGapWorkstreams: string[];
  /** Cells holding `#N/A`, another error or text. */
  nonNumeric: number;
  /** Slots where Planned or Actual is not blank. */
  nonblankSlots: number;
  /** Workstreams audited. */
  workstreams: number;
}

/** Options of {@link pvaSlotAudit}. */
export interface SlotAuditOptions {
  /** Slot mapping (default `workbook`). */
  mode?: 'workbook' | 'report';
  /** Team sheets included (default: every sheet except `700`, as in the Review). */
  sheets?: string[];
  /** Slots per S-code row (default 52). */
  slots?: number;
}

const NON_NUMERIC: ReadonlySet<CellKind> = new Set(['na', 'value-error', 'text']);

/** Audits the S-code slots of the team-sheet blocks. */
export function pvaSlotAudit(
  rows: readonly FactWeekly[],
  blocks: readonly PvaBlock[],
  opts: SlotAuditOptions = {},
): SlotAudit {
  const mode = opts.mode ?? 'workbook';
  const slots = opts.slots ?? 52;
  const sheetOk = (s: string): boolean => (opts.sheets ? opts.sheets.includes(s) : s !== '700');
  const subBlocks = blocks.filter((b) => !b.isAllTables && sheetOk(b.sheet));
  const byBlock = new Map<string, Map<string, { p: CellKind[]; a: CellKind[] }>>();
  for (const b of subBlocks) byBlock.set(`${b.sheet}|${b.title}`, new Map());
  for (const r of rows) {
    if (r.source !== 'pva-team-sheet') continue;
    const m = byBlock.get(`${r.teamSheet}|${r.workstream}`);
    if (!m) continue;
    let s = m.get(r.sourceProject);
    if (!s) {
      s = {
        p: new Array<CellKind>(slots + 1).fill('blank'),
        a: new Array<CellKind>(slots + 1).fill('blank'),
      };
      m.set(r.sourceProject, s);
    }
    const slot = mode === 'workbook' ? r.position : r.reportIndex;
    if (slot < 1 || slot > slots) continue;
    s.p[slot] = r.rawPlanned;
    s.a[slot] = r.rawActual;
  }
  const out: SlotAudit = {
    pairSlots: 0,
    oneSidedBlanks: 0,
    internalGaps: 0,
    internalGapWorkstreams: [],
    nonNumeric: 0,
    nonblankSlots: 0,
    workstreams: subBlocks.length,
  };
  for (const [key, scodes] of byBlock) {
    let gaps = 0;
    for (const s of scodes.values()) {
      out.pairSlots += slots;
      let first = -1;
      let last = -1;
      for (let i = 1; i <= slots; i++) {
        const nb = s.p[i] !== 'blank' || s.a[i] !== 'blank';
        if (nb) {
          if (first < 0) first = i;
          last = i;
          out.nonblankSlots++;
        }
        if (NON_NUMERIC.has(s.p[i]!)) out.nonNumeric++;
        if (NON_NUMERIC.has(s.a[i]!)) out.nonNumeric++;
      }
      if (first < 0) continue;
      for (let i = first; i <= last; i++) {
        const bp = s.p[i] === 'blank';
        const ba = s.a[i] === 'blank';
        if (bp !== ba) out.oneSidedBlanks++;
        else if (bp && ba && i > first && i < last) {
          out.internalGaps++;
          gaps++;
        }
      }
    }
    if (gaps > 0) out.internalGapWorkstreams.push(key.split('|')[1]!);
  }
  return out;
}
