/**
 * Dataset selection helpers: checks pick datasets by the tables they carry (a rebalancing workbook may carry
 * P6 tables too), never by file name.
 *
 * @packageDocumentation
 */
import type {
  DatasetBundle,
  FactAssignment,
  FactHistory,
  FactPsr,
  FactWeekly,
  SourceRef,
} from '@chartmaker/contracts';
import type { CheckContext } from '../types';

/** Bundles with at least one `fact_weekly` row from a PvA team sheet. */
export function pvaBundles(ctx: CheckContext): DatasetBundle[] {
  return ctx.bundles.filter((b) =>
    (b.tables.fact_weekly ?? []).some((r) => r.source === 'pva-team-sheet'),
  );
}

/** Bundles with PSR long-table rows. */
export function psrBundles(ctx: CheckContext): DatasetBundle[] {
  return ctx.bundles.filter((b) => (b.tables.fact_psr?.length ?? 0) > 0);
}

/** Bundles with P6 assignment rows. */
export function asgBundles(ctx: CheckContext): DatasetBundle[] {
  return ctx.bundles.filter((b) => (b.tables.fact_assignment?.length ?? 0) > 0);
}

/** Bundles with P6 history rows. */
export function histBundles(ctx: CheckContext): DatasetBundle[] {
  return ctx.bundles.filter((b) => (b.tables.fact_history?.length ?? 0) > 0);
}

/** Bundles with any weekly rows (team sheets or PSR-derived). */
export function weeklyBundles(ctx: CheckContext): DatasetBundle[] {
  return ctx.bundles.filter((b) => (b.tables.fact_weekly?.length ?? 0) > 0);
}

/** Team-sheet rows of a bundle. */
export function teamSheetRows(b: DatasetBundle): FactWeekly[] {
  return (b.tables.fact_weekly ?? []).filter((r) => r.source === 'pva-team-sheet');
}

/** Weekly rows for ratio checks: team-sheet rows when present, else PSR-derived rows (never both). */
export function ratioRows(b: DatasetBundle): FactWeekly[] {
  const rows = b.tables.fact_weekly ?? [];
  const sheet = rows.filter((r) => r.source === 'pva-team-sheet');
  return sheet.length > 0 ? sheet : rows;
}

/** Assignment rows of a bundle. */
export function asgRows(b: DatasetBundle): FactAssignment[] {
  return b.tables.fact_assignment ?? [];
}

/** History rows of a bundle. */
export function histRows(b: DatasetBundle): FactHistory[] {
  return b.tables.fact_history ?? [];
}

/** PSR rows of a bundle. */
export function psrRows(b: DatasetBundle): FactPsr[] {
  return b.tables.fact_psr ?? [];
}

/** Ids of bundles. */
export function ids(bundles: readonly DatasetBundle[]): string[] {
  return bundles.map((b) => b.meta.id);
}

/**
 * Bundles sorted oldest first by `uploadedAt` (stable: input order breaks ties) – used to pair "previous" and
 * "current" uploads of the same source.
 */
export function chronological(bundles: readonly DatasetBundle[]): DatasetBundle[] {
  return bundles
    .map((b, i) => ({ b, i }))
    .sort((x, y) =>
      x.b.meta.uploadedAt < y.b.meta.uploadedAt
        ? -1
        : x.b.meta.uploadedAt > y.b.meta.uploadedAt
          ? 1
          : x.i - y.i,
    )
    .map((x) => x.b);
}

/** Team name from the dimension tables of all bundles (first non-empty wins). */
export function teamNameOf(ctx: CheckContext, code: string): string | undefined {
  const key = `teamNames`;
  let names = ctx.cache.get(key) as Map<string, string> | undefined;
  if (!names) {
    names = new Map<string, string>();
    for (const b of ctx.bundles)
      for (const t of b.tables.dim_team ?? [])
        if (t.name && !names.has(t.code)) names.set(t.code, t.name);
    ctx.cache.set(key, names);
  }
  return names.get(code);
}

/** `618 – E/R & Machinery Final Outfitting` style label (code alone when no name is known). */
export function teamLabel(ctx: CheckContext, code: string, fallbackName?: string): string {
  const name = fallbackName ?? teamNameOf(ctx, code);
  return name ? `${code} ${name}` : code;
}

/** Name part of a block title (`612 - General Services` → `General Services`). */
export function titleName(title: string, code: string): string {
  const t = title.trim();
  if (!t.startsWith(code)) return t;
  return (
    t
      .slice(code.length)
      .replace(/^\s*[-–]\s*/, '')
      .trim() || t
  );
}

/** Row sourceRef for a table row (`fileName`, `sheet`, `row`). */
export function rowRef(r: { sourceRef: SourceRef }): SourceRef {
  return r.sourceRef;
}

/** `sheet!range` text of a source ref. */
export function refText(ref: SourceRef): string {
  return `${ref.sheet}!${ref.range ?? ref.cell ?? (ref.row !== undefined ? `row ${ref.row}` : '')}`;
}

/** First row number in an A1 range (`G37:G38` → 37); `Infinity` when absent. */
export function refRow(ref: SourceRef | undefined): number {
  const m = /[A-Z]+(\d+)/.exec(ref?.range ?? ref?.cell ?? '');
  return m ? Number(m[1]) : (ref?.row ?? Number.POSITIVE_INFINITY);
}

/**
 * The history dataset that belongs to an assignment dataset: same file (Query2 ↔ Query3, P6_Data ↔ P6_History),
 * else the most recently uploaded one.
 */
export function pairedHistory(hist: readonly DatasetBundle[], asg: DatasetBundle): DatasetBundle {
  return (
    hist.find((h) => h.meta.fileName === asg.meta.fileName) ?? chronological(hist)[hist.length - 1]!
  );
}
