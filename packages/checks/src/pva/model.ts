/**
 * The PvA slot model: every workstream (sub-team block on a team sheet) × S-code row × 52 week slots, built from
 * `fact_weekly` team-sheet rows, plus the `610-690 Review` metrics computed on it (research A §3.3).
 *
 * Slot modes (profile key `slotMode`):
 * - `workbook` (default): slot = column position (D = 1 … BC = 52) – exactly what the Review formulas do.
 * - `report-index`: slot = report index from the header label; report weeks missing from a sheet are back-filled
 *   from the PSR Code rows of the same dataset (Period Progress → Planned, Period Actual → Actual) when present.
 *
 * @packageDocumentation
 */
import type {
  CellKind,
  DatasetBundle,
  FactPsr,
  FactWeekly,
  SourceRef,
} from '@chartmaker/contracts';
import { psrRows, refRow, teamSheetRows } from '../util/bundles';

/** Number of week slots per S-code row (D … BC). */
export const PVA_SLOTS = 52;

/** Slot mode. */
export type SlotMode = 'workbook' | 'report-index';

/** One Planned/Actual pair slot. */
export interface SlotCell {
  /** Numeric Planned (null when blank or non-numeric). */
  planned: number | null;
  /** Numeric Actual. */
  actual: number | null;
  /** Planned cell present (not blank) – non-numeric entries count as present. */
  plannedPresent: boolean;
  /** Actual cell present. */
  actualPresent: boolean;
  /** Planned cell kind. */
  plannedKind: CellKind;
  /** Actual cell kind. */
  actualKind: CellKind;
  /** Column position of the source cell (absent for PSR back-fill). */
  position?: number;
  /** Report index. */
  reportIndex: number;
  /** Header label (`Week 44`). */
  label?: string;
  /** Pair cells (`G37:G38`) or the PSR row for back-filled slots. */
  ref?: SourceRef;
  /** Slot came from the PSR back-fill. */
  backfilled?: boolean;
}

/** One S-code row pair of a workstream. */
export interface ScodeRow {
  /** Canonical hull (`S036`). */
  hull: string;
  /** Slots 1…52 (index = slot − 1); `undefined` = blank. */
  cells: (SlotCell | undefined)[];
  /** First source row (for ordering). */
  order: number;
}

/** One workstream (sub-team block). */
export interface Workstream {
  /** Dataset id. */
  datasetId: string;
  /** File name. */
  fileName: string;
  /** Team sheet (`610`). */
  sheet: string;
  /** Block code (`612`). */
  code: string;
  /** Block title as found (`612 - General Services`). */
  title: string;
  /** S-code rows in sheet order. */
  rows: ScodeRow[];
  /** Header row order on the sheet. */
  order: number;
}

/** One negative pair (PVA-06 register row). */
export interface NegativePair {
  sheet: string;
  workstream: string;
  code: string;
  hull: string;
  slot: number;
  label?: string;
  planned: number | null;
  actual: number | null;
  /** `610!G37:G38`. */
  cells: string;
  ref?: SourceRef;
  classification: 'two-sided reversal' | 'one-sided adjustment';
  /** Which side is negative for one-sided adjustments. */
  side: 'both' | 'planned' | 'actual';
}

/** Review metrics of one workstream (or pooled over a sheet / hull / all). */
export interface PvaMetrics {
  planned: number;
  worked: number;
  /** Planned ÷ Worked; `null` when Worked = 0 (`n/a`). */
  ratio: number | null;
  /** Worked − Planned. */
  gap: number;
  zeroPlannedWorked: number;
  /** Zero-Planned worked share (0 when Worked ≤ 0). */
  zeroPlannedShare: number;
  spikePlanned: number;
  spikeWorked: number;
  /** Spike share of Planned (0 when Planned ≤ 0). */
  spikeShare: number;
  negativePairs: number;
  activePairs: number;
  nonblankSlots: number;
  slots: number;
  oneSidedBlanks: number;
  internalGaps: number;
  nonNumeric: number;
}

/** The model of one dataset. */
export interface PvaModel {
  datasetId: string;
  fileName: string;
  mode: SlotMode;
  /** Rated workstreams (sheets 610…690; fixed-price 7xx blocks excluded). */
  workstreams: Workstream[];
  /** Fixed-price (7xx) blocks, kept apart (PVA-17). */
  fixedPrice: Workstream[];
}

/** Fixed-price contract codes (7xx): no Actuals by design, never rated. */
export function isFixedPriceCode(code: string): boolean {
  return /^7\d\d$/.test(code);
}

function presentKind(k: CellKind): boolean {
  return k !== 'blank';
}

function cellFromRow(r: FactWeekly): SlotCell {
  const pk = r.rawPlanned ?? (r.isBlankPlanned ? 'blank' : 'number');
  const ak = r.rawActual ?? (r.isBlankActual ? 'blank' : 'number');
  return {
    planned: typeof r.planned === 'number' && Number.isFinite(r.planned) ? r.planned : null,
    actual: typeof r.actual === 'number' && Number.isFinite(r.actual) ? r.actual : null,
    plannedPresent: !r.isBlankPlanned && presentKind(pk),
    actualPresent: !r.isBlankActual && presentKind(ak),
    plannedKind: pk,
    actualKind: ak,
    position: r.position,
    reportIndex: r.reportIndex,
    label: r.weekLabel,
    ref: r.sourceRef,
  };
}

function kindOf(v: number | null): CellKind {
  if (v === null) return 'blank';
  return v === 0 ? 'zero' : v < 0 ? 'negative' : 'number';
}

/** PSR Code rows indexed by `report|hull|code`. */
export function psrCodeIndex(rows: readonly FactPsr[]): Map<string, FactPsr> {
  const idx = new Map<string, FactPsr>();
  for (const r of rows) {
    if (r.level !== 'Code' || r.code === null || r.hull === null) continue;
    const k = `${r.reportIndex}|${r.hull}|${r.code}`;
    if (!idx.has(k)) idx.set(k, r);
  }
  return idx;
}

/** Builds the slot model of one dataset. */
export function buildPvaModel(bundle: DatasetBundle, mode: SlotMode): PvaModel {
  const rows = teamSheetRows(bundle);
  const hullsBySheet = new Map<string, Map<string, number>>();
  const blocks = new Map<
    string,
    { sheet: string; code: string; title: string; order: number; rows: FactWeekly[] }
  >();
  for (const r of rows) {
    const sheet = r.teamSheet ?? r.team;
    const o = refRow(r.sourceRef);
    const hs = hullsBySheet.get(sheet) ?? new Map<string, number>();
    hs.set(r.hull, Math.min(hs.get(r.hull) ?? Infinity, o));
    hullsBySheet.set(sheet, hs);
    const k = `${sheet}|${r.team}`;
    const b = blocks.get(k);
    if (b) {
      b.rows.push(r);
      b.order = Math.min(b.order, o);
    } else blocks.set(k, { sheet, code: r.team, title: r.workstream, order: o, rows: [r] });
  }

  // Report weeks present per block (labels), for the PSR back-fill.
  const psrIdx =
    mode === 'report-index' ? psrCodeIndex(psrRows(bundle)) : new Map<string, FactPsr>();
  let lastReport = bundle.meta.reportWeekRange?.last ?? 0;
  if (lastReport === 0)
    for (const r of rows)
      if (!r.isBlankPlanned || !r.isBlankActual) lastReport = Math.max(lastReport, r.reportIndex);

  const all: Workstream[] = [];
  for (const b of blocks.values()) {
    const hullOrder = hullsBySheet.get(b.sheet)!;
    const byHull = new Map<string, FactWeekly[]>();
    for (const r of b.rows) {
      const list = byHull.get(r.hull);
      if (list) list.push(r);
      else byHull.set(r.hull, [r]);
    }
    const labels = new Set(b.rows.map((r) => r.reportIndex));
    const scodes: ScodeRow[] = [...hullOrder.entries()]
      .sort((x, y) => x[1] - y[1] || (x[0] < y[0] ? -1 : 1))
      .map(([hull]) => {
        const cells: (SlotCell | undefined)[] = new Array<SlotCell | undefined>(PVA_SLOTS).fill(
          undefined,
        );
        const facts = byHull.get(hull) ?? [];
        for (const r of facts) {
          const slot = mode === 'workbook' ? r.position : r.reportIndex;
          if (slot < 1 || slot > PVA_SLOTS) continue;
          const c = cellFromRow(r);
          if (!c.plannedPresent && !c.actualPresent) continue;
          cells[slot - 1] = c;
        }
        if (mode === 'report-index' && psrIdx.size > 0) {
          for (let rep = 1; rep <= Math.min(lastReport, PVA_SLOTS); rep++) {
            if (labels.has(rep) || cells[rep - 1]) continue;
            const p = psrIdx.get(`${rep}|${hull}|${b.code}`);
            if (!p) continue;
            const planned = p.periodProgress;
            const actual = p.periodActual;
            if (planned === null && actual === null) continue;
            cells[rep - 1] = {
              planned,
              actual,
              plannedPresent: planned !== null,
              actualPresent: actual !== null,
              plannedKind: kindOf(planned),
              actualKind: kindOf(actual),
              reportIndex: rep,
              ref: p.sourceRef,
              backfilled: true,
            };
          }
        }
        return { hull, cells, order: Math.min(...facts.map((f) => refRow(f.sourceRef)), Infinity) };
      });
    all.push({
      datasetId: bundle.meta.id,
      fileName: bundle.meta.fileName,
      sheet: b.sheet,
      code: b.code,
      title: b.title,
      rows: scodes,
      order: b.order,
    });
  }
  all.sort((x, y) => (x.sheet < y.sheet ? -1 : x.sheet > y.sheet ? 1 : x.order - y.order));
  return {
    datasetId: bundle.meta.id,
    fileName: bundle.meta.fileName,
    mode,
    workstreams: all.filter((w) => !isFixedPriceCode(w.code)),
    fixedPrice: all.filter((w) => isFixedPriceCode(w.code)),
  };
}

/** Options for metric computation. */
export interface MetricOptions {
  /** Spike slots (default 14, 36). */
  spikeSlots: readonly number[];
}

function emptyMetrics(): PvaMetrics {
  return {
    planned: 0,
    worked: 0,
    ratio: null,
    gap: 0,
    zeroPlannedWorked: 0,
    zeroPlannedShare: 0,
    spikePlanned: 0,
    spikeWorked: 0,
    spikeShare: 0,
    negativePairs: 0,
    activePairs: 0,
    nonblankSlots: 0,
    slots: 0,
    oneSidedBlanks: 0,
    internalGaps: 0,
    nonNumeric: 0,
  };
}

/** Audit of one S-code row: one-sided blanks, internal gaps, non-numeric entries, first/last present slot. */
export function auditRow(row: ScodeRow): {
  oneSidedBlanks: number[];
  internalGaps: number[];
  nonNumeric: number[];
  first: number | null;
  last: number | null;
} {
  const out = {
    oneSidedBlanks: [] as number[],
    internalGaps: [] as number[],
    nonNumeric: [] as number[],
  };
  let lo = -1;
  let hi = -1;
  for (let i = 0; i < PVA_SLOTS; i++) {
    const c = row.cells[i];
    if (c && (c.plannedPresent || c.actualPresent)) {
      if (lo < 0) lo = i;
      hi = i;
    }
  }
  if (lo < 0) return { ...out, first: null, last: null };
  for (let i = 0; i < PVA_SLOTS; i++) {
    const c = row.cells[i];
    if (c) {
      if (c.plannedPresent && c.planned === null) out.nonNumeric.push(i + 1);
      if (c.actualPresent && c.actual === null) out.nonNumeric.push(i + 1);
    }
    if (i < lo || i > hi) continue;
    const pb = !c?.plannedPresent;
    const ab = !c?.actualPresent;
    if (pb && ab) out.internalGaps.push(i + 1);
    else if (pb !== ab) out.oneSidedBlanks.push(i + 1);
  }
  return { ...out, first: lo + 1, last: hi + 1 };
}

/** Accumulates the Review metrics of S-code rows (pooled). */
export function metricsOf(rows: readonly ScodeRow[], opts: MetricOptions): PvaMetrics {
  const m = emptyMetrics();
  const spike = new Set(opts.spikeSlots);
  for (const row of rows) {
    const a = auditRow(row);
    m.oneSidedBlanks += a.oneSidedBlanks.length;
    m.internalGaps += a.internalGaps.length;
    m.nonNumeric += a.nonNumeric.length;
    m.slots += PVA_SLOTS;
    for (let i = 0; i < PVA_SLOTS; i++) {
      const c = row.cells[i];
      if (!c) continue;
      const p = c.planned ?? 0;
      const w = c.actual ?? 0;
      if (c.plannedPresent || c.actualPresent) m.nonblankSlots++;
      m.planned += p;
      m.worked += w;
      if (c.planned === 0 && c.actual !== null && c.actual > 0) m.zeroPlannedWorked += c.actual;
      if (spike.has(i + 1)) {
        m.spikePlanned += p;
        m.spikeWorked += w;
      }
      if ((c.planned !== null && c.planned < 0) || (c.actual !== null && c.actual < 0))
        m.negativePairs++;
      if ((c.planned !== null && c.planned !== 0) || (c.actual !== null && c.actual !== 0))
        m.activePairs++;
    }
  }
  m.ratio = m.worked === 0 ? null : m.planned / m.worked;
  m.gap = m.worked - m.planned;
  m.zeroPlannedShare = m.worked > 0 ? m.zeroPlannedWorked / m.worked : 0;
  m.spikeShare = m.planned > 0 ? m.spikePlanned / m.planned : 0;
  return m;
}

/** Negative pairs of a workstream in sheet → S-code → slot order. */
export function negativePairs(ws: Workstream): NegativePair[] {
  const out: NegativePair[] = [];
  for (const row of ws.rows)
    for (let i = 0; i < PVA_SLOTS; i++) {
      const c = row.cells[i];
      if (!c) continue;
      const pn = c.planned !== null && c.planned < 0;
      const an = c.actual !== null && c.actual < 0;
      if (!pn && !an) continue;
      const cellText = c.ref
        ? `${c.ref.sheet}!${c.ref.range ?? c.ref.cell ?? `row ${c.ref.row ?? ''}`}`
        : ws.sheet;
      out.push({
        sheet: ws.sheet,
        workstream: ws.title,
        code: ws.code,
        hull: row.hull,
        slot: i + 1,
        ...(c.label !== undefined ? { label: c.label } : {}),
        planned: c.planned,
        actual: c.actual,
        cells: cellText,
        ...(c.ref ? { ref: c.ref } : {}),
        classification: pn && an ? 'two-sided reversal' : 'one-sided adjustment',
        side: pn && an ? 'both' : pn ? 'planned' : 'actual',
      });
    }
  return out;
}

/** Recent-window sums over a slot predicate. */
export function windowSums(
  rows: readonly ScodeRow[],
  inWindow: (slot: number, cell: SlotCell) => boolean,
): { planned: number; worked: number } {
  let planned = 0;
  let worked = 0;
  for (const row of rows)
    for (let i = 0; i < PVA_SLOTS; i++) {
      const c = row.cells[i];
      if (!c || !inWindow(i + 1, c)) continue;
      planned += c.planned ?? 0;
      worked += c.actual ?? 0;
    }
  return { planned, worked };
}
