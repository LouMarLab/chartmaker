/** Source roles of datasets and the check scope (shared by the worker and the UI; no engine imports). */
import { DATASET_KINDS, type DatasetKind, type DatasetMeta } from '@chartmaker/contracts';

/** Source role of a dataset kind: Planned vs Actual / PSR, or P6 (assignments + history). */
export type SourceRole = 'pva' | 'p6';

/** Role of a dataset kind. */
export function roleOf(kind: DatasetKind): SourceRole {
  return kind === 'pva-workbook' || kind === 'psr-raw' ? 'pva' : 'p6';
}

/** Upload unit of a dataset (a Queries export yields two datasets from one upload). */
export function unitOf(meta: { fileName: string; uploadedAt: string }): string {
  return `${meta.fileName}|${meta.uploadedAt}`;
}

// ── Check scope (QA 2026-12-02 CM-05, ASSUMPTIONS A-49) ─────────────────────────────────────────

/**
 * A slot of the check scope: the Planned vs Actual workbook, the stand-alone PSR long table, and the P6 data (one
 * upload: a Rebalancing workbook, or a Queries export = assignments + history datasets).
 */
export type ScopeSlot = 'pva-workbook' | 'psr-raw' | 'p6';

/** Every slot, in display order. */
export const SCOPE_SLOTS: readonly ScopeSlot[] = ['pva-workbook', 'psr-raw', 'p6'];

/** Display names of the slots. */
export const SLOT_LABELS: Record<ScopeSlot, string> = {
  'pva-workbook': 'Planned vs Actual workbook',
  'psr-raw': 'PSR long table',
  p6: 'P6 data (Rebalancing workbook or Queries export)',
};

/** Slot of a dataset kind. */
export function slotOf(kind: DatasetKind): ScopeSlot {
  return kind === 'pva-workbook' || kind === 'psr-raw' ? kind : 'p6';
}

/** Metadata a check scope needs. */
export type ScopeMeta = Pick<DatasetMeta, 'id' | 'kind' | 'uploadedAt' | 'fileName'> & Partial<Pick<DatasetMeta, 'dataDate' | 'contentHash'>>;

/** Per slot: a dataset of the upload the checks should read, or {@link NOT_CHECKED} to leave the slot out. */
export type CheckSelection = Partial<Record<ScopeSlot, string>>;

/** Selection value that leaves a slot out of the check run. */
export const NOT_CHECKED = 'none';

/** What a check run covers. */
export interface CheckScope<T extends ScopeMeta = ScopeMeta> {
  /** Datasets every check reads: per slot the selected upload, else the newest – in {@link DATASET_KINDS} order. */
  current: T[];
  /**
   * Per slot the distinct upload just before the current one (an earlier pull, or a raw P6 pull with the same data
   * date as the Rebalancing workbook): read only by the between-upload checks (P6-26…28, H-09/10, X-05, X-07).
   */
  previous: T[];
  /** Datasets whose upload repeats another upload's content (same `contentHash`): id → the id standing for it. */
  duplicateOf: Record<string, string>;
  /** Slots the user left out of the run. */
  excluded: ScopeSlot[];
}

const cmp = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
const kindOrder = (a: ScopeMeta, b: ScopeMeta): number => DATASET_KINDS.indexOf(a.kind) - DATASET_KINDS.indexOf(b.kind) || cmp(a.id, b.id);

interface Unit<T> {
  members: T[];
  /** Content of the upload: the sorted `kind#contentHash` of its datasets. */
  content: string;
  dataDate: string;
  uploadedAt: string;
  /** A Rebalancing workbook is built on a P6 pull: at an equal data date it is the later of the two. */
  rank: number;
  id: string;
}

/**
 * The check scope of a set of datasets, independent of upload order:
 * 1. datasets are grouped per slot into uploads (a Queries export's two datasets are one upload);
 * 2. uploads with the same content (`kind` + `contentHash` of every dataset) are one – the selected copy stands for
 *    them, else the earliest upload;
 * 3. per slot the distinct uploads are ordered by data date, then the raw P6 pull before the Rebalancing workbook,
 *    then upload time, then id;
 * 4. the current upload of a slot is the user's selection, else the last in that order (the newest data); the one
 *    just before it is "previous" (between-upload checks only).
 */
export function checkScope<T extends ScopeMeta>(metas: readonly T[], selection: CheckSelection = {}): CheckScope<T> {
  const out: CheckScope<T> = { current: [], previous: [], duplicateOf: {}, excluded: [] };
  for (const slot of SCOPE_SLOTS) {
    const ofSlot = metas.filter((m) => slotOf(m.kind) === slot);
    if (!ofSlot.length) continue;
    if (selection[slot] === NOT_CHECKED) {
      out.excluded.push(slot);
      continue;
    }
    const byUpload = new Map<string, T[]>();
    for (const m of ofSlot) byUpload.set(unitOf(m), [...(byUpload.get(unitOf(m)) ?? []), m]);
    const units: Unit<T>[] = [...byUpload.values()].map((members) => {
      const sorted = [...members].sort(kindOrder);
      return {
        members: sorted,
        content: sorted.map((m) => `${m.kind}#${m.contentHash ?? m.id}`).join('|'),
        dataDate: sorted.reduce((d, m) => (m.dataDate && m.dataDate > d ? m.dataDate : d), ''),
        uploadedAt: sorted[0]!.uploadedAt,
        rank: sorted.some((m) => m.kind === 'rebalancing-workbook') ? 1 : 0,
        id: sorted[0]!.id,
      };
    });
    const sel = selection[slot];
    const groups = new Map<string, Unit<T>[]>();
    for (const u of units) groups.set(u.content, [...(groups.get(u.content) ?? []), u]);
    const reps: Unit<T>[] = [];
    for (const g of groups.values()) {
      const rep = g.find((u) => u.members.some((m) => m.id === sel)) ?? [...g].sort((a, b) => cmp(a.uploadedAt, b.uploadedAt) || cmp(a.id, b.id))[0]!;
      reps.push(rep);
      for (const u of g) if (u !== rep) u.members.forEach((m, i) => (out.duplicateOf[m.id] = rep.members[i]!.id));
    }
    reps.sort((a, b) => cmp(a.dataDate, b.dataDate) || a.rank - b.rank || cmp(a.uploadedAt, b.uploadedAt) || cmp(a.id, b.id));
    const selId = sel ? (out.duplicateOf[sel] ?? sel) : undefined;
    let i = reps.findIndex((u) => u.members.some((m) => m.id === selId));
    if (i < 0) i = reps.length - 1;
    out.current.push(...reps[i]!.members);
    if (i > 0) out.previous.push(...reps[i - 1]!.members);
  }
  out.current.sort(kindOrder);
  out.previous.sort(kindOrder);
  return out;
}
