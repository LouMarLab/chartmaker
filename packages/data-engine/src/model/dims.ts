/**
 * Dimension builders: `dim_team` (union of all sources with name history and drift), `dim_project`
 * (canonical hulls, aliases, copies, content duplicates) and `dim_wbs` (WBS tree).
 *
 * @packageDocumentation
 */
import type {
  DatasetKind,
  DimProject,
  DimTeam,
  DimWbs,
  FactAssignment,
  FactHistory,
  FactPsr,
  FactWeekly,
  TeamClass,
  TeamNameRecord,
} from '@chartmaker/contracts';
import { canonicalProject, KNOWN_SHIP_NAMES } from '../normalise/project';
import {
  classByRule,
  DEFAULT_FAMILY_NAMES,
  defaultComparable,
  expectedDepartment,
  familyOf,
  isDepartmentCode,
  isSupervisorCode,
  splitBlockTitle,
} from '../normalise/team';

interface NameAcc {
  rec: TeamNameRecord;
  rows: number;
  ships: Set<string>;
}

function nameKey(source: DatasetKind, detail: string | undefined, name: string): string {
  return `${source}|${detail?.startsWith('team sheet') ? 'sheet' : (detail ?? '')}|${name}`;
}

interface TeamAcc {
  code: string;
  names: Map<string, NameAcc>;
  psrClass: { cls: TeamClass; week: string } | null;
  departments: Map<string, number>;
  sources: Set<DatasetKind>;
}

/**
 * Accumulates team facts from any number of sources and datasets, then produces `dim_team` rows.
 */
export class TeamMasterBuilder {
  private readonly teams = new Map<string, TeamAcc>();
  private familyNames: Record<string, string> = { ...DEFAULT_FAMILY_NAMES };

  private acc(code: string): TeamAcc {
    let t = this.teams.get(code);
    if (!t) {
      t = { code, names: new Map(), psrClass: null, departments: new Map(), sources: new Set() };
      this.teams.set(code, t);
    }
    return t;
  }

  private addName(
    t: TeamAcc,
    name: string,
    source: DatasetKind,
    detail: string | undefined,
    week: string | null,
    ship: string | null,
    rows = 1,
  ): void {
    const k = nameKey(source, detail, name);
    let n = t.names.get(k);
    if (!n) {
      const rec: TeamNameRecord = { name, source, firstSeen: week, lastSeen: week };
      if (detail) rec.sourceDetail = detail;
      n = { rec, rows: 0, ships: new Set() };
      t.names.set(k, n);
    }
    n.rows += rows;
    if (week !== null) {
      if (n.rec.firstSeen === null || week < n.rec.firstSeen) n.rec.firstSeen = week;
      if (n.rec.lastSeen === null || n.rec.lastSeen === undefined || week > n.rec.lastSeen)
        n.rec.lastSeen = week;
    }
    if (ship) n.ships.add(ship);
  }

  /** Overrides family names (e.g. from a Rebalancing workbook's Inputs B44:C53). */
  setFamilyNames(names: Record<string, string>): void {
    this.familyNames = { ...this.familyNames, ...names };
  }

  /** Team-sheet block titles (`612 - General Services`). */
  addWeekly(rows: readonly FactWeekly[], kind: DatasetKind): void {
    const seen = new Set<string>();
    for (const r of rows) {
      const t = this.acc(r.team);
      t.sources.add(kind);
      if (r.source !== 'pva-team-sheet') continue;
      const key = `${r.team}|${r.workstream}|${r.teamSheet}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const split = splitBlockTitle(r.workstream);
      if (split && split.name !== '') {
        this.addName(t, split.name, kind, `team sheet ${r.teamSheet ?? ''}`.trim(), null, null);
      }
    }
  }

  /** PSR Code rows: descriptions (with weeks and ships) and classes. */
  addPsr(rows: readonly FactPsr[], kind: DatasetKind): void {
    for (const r of rows) {
      if (r.level !== 'Code' || r.code === null) continue;
      const t = this.acc(r.code);
      t.sources.add(kind);
      this.addName(t, r.description ?? '', kind, 'Raw Data (Parsed)', r.isoWeek || null, r.ship);
      if (r.class && (!t.psrClass || r.isoWeek >= t.psrClass.week)) {
        t.psrClass = { cls: r.class, week: r.isoWeek };
      }
    }
  }

  /** P6 assignment teams and their Department column. */
  addAssignments(rows: readonly FactAssignment[], kind: DatasetKind): void {
    for (const r of rows) {
      if (r.team === '') continue;
      const t = this.acc(r.team);
      t.sources.add(kind);
      if (r.department) t.departments.set(r.department, (t.departments.get(r.department) ?? 0) + 1);
    }
  }

  /** P6 history teams. */
  addHistory(rows: readonly FactHistory[], kind: DatasetKind): void {
    let last = '';
    for (const r of rows) {
      if (r.team === '' || r.team === last) continue;
      last = r.team;
      this.acc(r.team).sources.add(kind);
    }
  }

  /** Merges already-built `dim_team` rows (union across datasets). */
  addDimTeams(rows: readonly DimTeam[]): void {
    for (const d of rows) {
      const t = this.acc(d.code);
      for (const s of d.sources) t.sources.add(s);
      for (const n of d.nameHistory) {
        const k = nameKey(n.source, n.sourceDetail, n.name);
        const ex = t.names.get(k);
        // the dataset's chosen name keeps priority in the union
        const weight = n.name === d.name ? 1000 : 1;
        if (!ex) {
          t.names.set(k, { rec: { ...n }, rows: weight, ships: new Set(n.ships ?? []) });
        } else {
          if (n.firstSeen !== null && (ex.rec.firstSeen === null || n.firstSeen < ex.rec.firstSeen))
            ex.rec.firstSeen = n.firstSeen;
          if (n.lastSeen && (!ex.rec.lastSeen || n.lastSeen > ex.rec.lastSeen))
            ex.rec.lastSeen = n.lastSeen;
          for (const s of n.ships ?? []) ex.ships.add(s);
          ex.rows += weight;
        }
      }
      if (d.class && (!t.psrClass || d.class !== classByRule(d.code))) {
        t.psrClass = { cls: d.class, week: t.psrClass?.week ?? '' };
      }
      if (d.department) t.departments.set(d.department, (t.departments.get(d.department) ?? 0) + 1);
    }
  }

  /** Builds the rows, sorted by code. */
  build(): DimTeam[] {
    const out: DimTeam[] = [];
    for (const t of [...this.teams.values()].sort((a, b) =>
      a.code < b.code ? -1 : a.code > b.code ? 1 : 0,
    )) {
      const names = [...t.names.values()];
      const history = names
        .map((n) => {
          const rec = { ...n.rec };
          if (n.ships.size > 0) rec.ships = [...n.ships].sort();
          return rec;
        })
        .sort((a, b) => {
          const fa = a.firstSeen ?? '';
          const fb = b.firstSeen ?? '';
          return fa < fb ? -1 : fa > fb ? 1 : a.name < b.name ? -1 : 1;
        });
      const fromPsr = names
        .filter((n) => n.rec.sourceDetail === 'Raw Data (Parsed)' && n.rec.name !== '')
        .sort((a, b) => {
          const la = a.rec.lastSeen ?? '';
          const lb = b.rec.lastSeen ?? '';
          return la < lb ? 1 : la > lb ? -1 : b.rows - a.rows;
        });
      const fromSheet = names.filter(
        (n) => n.rec.sourceDetail?.startsWith('team sheet') && n.rec.name !== '',
      );
      const name = fromPsr[0]?.rec.name ?? fromSheet[0]?.rec.name ?? t.code;
      // drift: more than one distinct non-blank name within the same source detail
      const bySource = new Map<string, Set<string>>();
      for (const n of names) {
        if (n.rec.name === '') continue;
        const k = n.rec.sourceDetail?.startsWith('team sheet')
          ? 'team sheet'
          : (n.rec.sourceDetail ?? n.rec.source);
        let s = bySource.get(k);
        if (!s) bySource.set(k, (s = new Set()));
        s.add(n.rec.name);
      }
      const hasNameDrift = [...bySource.values()].some((s) => s.size > 1);
      const cls = t.psrClass?.cls ?? classByRule(t.code);
      let department: string | null = null;
      let best = 0;
      for (const [d, n] of t.departments) {
        if (n > best || (n === best && department !== null && d < department)) {
          best = n;
          department = d;
        }
      }
      department ??= expectedDepartment(t.code);
      const family = familyOf(t.code);
      const row: DimTeam = {
        code: t.code,
        name,
        nameHistory: history,
        hasNameDrift,
        family,
        department,
        class: cls,
        isSupervisor: isSupervisorCode(t.code),
        isDepartmentCode: isDepartmentCode(t.code),
        comparableForProductivity: defaultComparable(t.code, cls),
        sources: [...t.sources].sort(),
      };
      const fn = family ? this.familyNames[family] : undefined;
      if (fn) row.familyName = fn;
      out.push(row);
    }
    return out;
  }
}

/** Applies team-master edits (name, family, department, class, comparable …); edited rows get `isEdited`. */
export function applyTeamOverrides(
  rows: DimTeam[],
  overrides: readonly Partial<DimTeam>[] | undefined,
): DimTeam[] {
  if (!overrides || overrides.length === 0) return rows;
  const byCode = new Map(overrides.filter((o) => o.code).map((o) => [o.code!, o]));
  const out = rows.map((r) => {
    const o = byCode.get(r.code);
    if (!o) return r;
    byCode.delete(r.code);
    return { ...r, ...o, code: r.code, isEdited: true };
  });
  for (const o of byCode.values()) {
    const code = o.code!;
    const cls = o.class ?? classByRule(code);
    out.push({
      code,
      name: o.name ?? code,
      nameHistory: [],
      hasNameDrift: false,
      family: o.family ?? familyOf(code),
      department: o.department ?? expectedDepartment(code),
      class: cls,
      isSupervisor: isSupervisorCode(code),
      isDepartmentCode: isDepartmentCode(code),
      comparableForProductivity: o.comparableForProductivity ?? defaultComparable(code, cls),
      sources: [],
      ...o,
      isEdited: true,
    } as DimTeam);
  }
  return out.sort((a, b) => (a.code < b.code ? -1 : a.code > b.code ? 1 : 0));
}

/** Inputs for {@link buildDimProject}. */
export interface ProjectInputs {
  /** Raw spellings seen (any source). */
  raws: Iterable<string>;
  /** Ship names by canonical hull (PSR `Ship Name`). */
  shipNames?: ReadonlyMap<string, string>;
  /** Counted-hull matcher on raw codes. */
  isCounted: (raw: string) => boolean;
  /** Content duplicates from P6 history (raw → matches, best first). */
  duplicates?: ReadonlyMap<string, { of: string; share: number }[]>;
}

/**
 * Builds `dim_project`: one row per canonical hull (primaries; every primary spelling is an alias) and
 * one row per copy (raw key). Content rule: a non-copy whose history rows are ≥ 99 % identical to a
 * counted non-copy while it is not counted itself becomes a copy of it (`ST01` → `T.120`); two counted
 * non-copies that duplicate each other are marked as a pair (`ST02` ↔ `T.121`); copies record their
 * best match (non-copies preferred).
 */
export function buildDimProject(input: ProjectInputs): DimProject[] {
  const raws = [...new Set(input.raws)].filter((r) => r !== '' && r.toUpperCase() !== 'ALL');
  const primaries = new Map<string, DimProject>();
  const copies = new Map<string, DimProject>();
  const rawToKey = new Map<string, string>();
  for (const raw of raws) {
    const cp = canonicalProject(raw);
    if (!cp.isCopy) {
      let p = primaries.get(cp.canonical);
      if (!p) {
        p = {
          key: cp.canonical,
          canonical: cp.canonical,
          aliases: [],
          isCopy: false,
          classificationSource: 'rule',
        };
        const name = input.shipNames?.get(cp.canonical) ?? KNOWN_SHIP_NAMES[cp.canonical];
        if (name) p.name = name;
        primaries.set(cp.canonical, p);
      }
      p.aliases.push(raw);
      if (input.isCounted(raw)) p.isCountedHull = true;
      rawToKey.set(raw, cp.canonical);
    } else {
      const c: DimProject = {
        key: raw,
        canonical: cp.canonical,
        aliases: [raw],
        isCopy: true,
        suffix: cp.suffix,
        copyOf: cp.canonical,
        isCountedHull: input.isCounted(raw),
        classificationSource: 'rule',
      };
      if (cp.copyKind) c.copyKind = cp.copyKind;
      const name = input.shipNames?.get(cp.canonical) ?? KNOWN_SHIP_NAMES[cp.canonical];
      if (name) c.name = name;
      copies.set(raw, c);
      rawToKey.set(raw, raw);
    }
  }
  for (const p of primaries.values()) {
    p.aliases.sort();
    p.isCountedHull ??= false;
  }
  if (input.duplicates) {
    const isCopyRaw = (raw: string): boolean => canonicalProject(raw).isCopy;
    for (const [raw, matches] of input.duplicates) {
      const key = rawToKey.get(raw);
      if (!key) continue;
      if (isCopyRaw(raw)) {
        const best = [...matches].sort(
          (a, b) =>
            Number(isCopyRaw(a.of)) - Number(isCopyRaw(b.of)) ||
            b.share - a.share ||
            (a.of < b.of ? -1 : 1),
        )[0];
        if (best) copies.get(raw)!.duplicateOf = best.of;
        continue;
      }
      // a counted project is never marked as a duplicate of a non-counted one (T.120 vs ST01)
      const nonCopy = matches.filter(
        (m) => !isCopyRaw(m.of) && !(input.isCounted(raw) && !input.isCounted(m.of)),
      );
      const best = nonCopy[0];
      if (!best) continue;
      const p = primaries.get(key)!;
      p.duplicateOf = best.of;
      p.classificationSource = 'content';
      if (!input.isCounted(raw) && input.isCounted(best.of)) {
        p.isCopy = true;
        p.copyKind = 'copy';
        p.copyOf = canonicalProject(best.of).canonical;
      }
    }
  }
  return [...primaries.values(), ...copies.values()].sort((a, b) =>
    a.canonical < b.canonical
      ? -1
      : a.canonical > b.canonical
        ? 1
        : a.isCopy === b.isCopy
          ? a.key < b.key
            ? -1
            : 1
          : a.isCopy
            ? 1
            : -1,
  );
}

/** Raw project → its `dim_project` row. */
export function projectLookup(rows: readonly DimProject[]): Map<string, DimProject> {
  const m = new Map<string, DimProject>();
  for (const r of rows) for (const a of r.aliases) m.set(a, r);
  return m;
}

/** Builds the WBS tree nodes of the assignments. */
export function buildDimWbs(rows: readonly FactAssignment[]): DimWbs[] {
  const nodes = new Map<string, DimWbs>();
  for (const r of rows) {
    const lv = r.wbsLevels;
    if (lv.length === 0) continue;
    for (let d = 1; d <= lv.length; d++) {
      const levels = lv.slice(0, d);
      const path = levels.join('.');
      let n = nodes.get(path);
      if (!n) {
        n = {
          path,
          project: r.project,
          hull: r.hull,
          levels,
          depth: d,
          code: levels[d - 1]!,
          parentPath: d === 1 ? null : lv.slice(0, d - 1).join('.'),
          assignmentCount: 0,
          sourceRef: r.sourceRef,
        };
        nodes.set(path, n);
      }
      if (d === lv.length) n.assignmentCount++;
    }
  }
  return [...nodes.values()].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
}
