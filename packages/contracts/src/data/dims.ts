/**
 * Canonical dimension tables (`dim_team`, `dim_project`, `dim_week`, `dim_wbs`).
 *
 * @packageDocumentation
 */
import type { HullCode, IsoDate, IsoWeekKey, TeamCode } from '../common/primitives';
import type { DatasetKind, SourceRef } from './source';
import type { TeamClass } from './facts';

/** One name a team code carried in one source (code → name history, for name-drift reporting). */
export interface TeamNameRecord {
  /** Name as found. */
  name: string;
  /** Source kind the name came from. */
  source: DatasetKind;
  /** Where exactly (e.g. `610!B6`, `Raw Data (Parsed) S038 reports 7–10`). */
  sourceDetail?: string;
  /** First ISO week the name was seen (`null` when the source has no week, e.g. a team-sheet title). */
  firstSeen: IsoWeekKey | null;
  /** Last ISO week the name was seen. */
  lastSeen?: IsoWeekKey | null;
  /** Ships the name was seen on (PSR). */
  ships?: string[];
}

/**
 * Team master row, built from the union of all sources and editable in the app (saved as a
 * `teamMaster` definition). Codes are text; 4-digit `6x00` codes are department-level codes.
 */
export interface DimTeam {
  /** Team code as text (`612`, `6100`, `P600`, `711`). */
  code: TeamCode;
  /** Latest name (PSR description preferred over team-sheet title; see DATA_DICTIONARY §2.8). */
  name: string;
  /** Every name seen, oldest first. */
  nameHistory: TeamNameRecord[];
  /** `true` when more than one distinct name was seen (PVA-25). */
  hasNameDrift: boolean;
  /** Trade family = first two digits (`61`); `null` for codes outside 6xx/7xx. */
  family: string | null;
  /** Family name (Rebalancing Inputs B44:C53: 61 Outfitting …). */
  familyName?: string;
  /** Department code (`6100`, `P600` for family 60, `7100` for 7xx). */
  department: string | null;
  /** Class. 7xx = Fixed price; supervisors 6x0, 600–607, 693, 697, 699 = Indirect. */
  class: TeamClass | null;
  /** Code is a supervisor code `6x0` (610, 620 … 690; 600 is Production General). */
  isSupervisor: boolean;
  /** Code is a 4-digit department-level code (`6100` … `6900`). */
  isDepartmentCode: boolean;
  /**
   * Included in productivity comparisons (PVA-17). Default `false` for Indirect, supervisors,
   * Fixed price and the "not comparable" list (693, 697); user-editable.
   */
  comparableForProductivity: boolean;
  /** Sources the code appeared in. */
  sources: DatasetKind[];
  /** `true` when a user edit (teamMaster definition) overrides a derived value. */
  isEdited?: boolean;
}

/** Display classification of a project copy (research B §6 rule 6). */
export type ProjectCopyKind = 'snapshot-ims' | 'snapshot-revision' | 'what-if' | 'copy' | 'partial';

/** How a project's copy/alias classification was decided. */
export type ClassificationSource = 'rule' | 'content' | 'user';

/**
 * Project/hull dimension. One row per distinct project **key**: the canonical hull for the primary
 * project (all its spellings – `S.040`, `S040` – are `aliases`), and the raw code for each copy
 * (`S.040aa-1`, `S.038 - IMS - 01/26` …).
 */
export interface DimProject {
  /** Unique key: canonical hull for primaries (`S040`), raw code for copies (`S.040aa-1`). */
  key: string;
  /** Canonical hull (`S040`). */
  canonical: HullCode;
  /** Raw spellings mapping to this key. */
  aliases: string[];
  /** Copy / snapshot / what-if (suffix present, content duplicate, or user override). */
  isCopy: boolean;
  /** Copy kind for display. */
  copyKind?: ProjectCopyKind;
  /** Suffix after the canonical code (`aa-1`, `IMS - 01/26`, `JJS SIM`). */
  suffix?: string;
  /** Ship name (PSR `Ship Name`), e.g. `CV3600 Aloha Class-L I`. */
  name?: string;
  /** Canonical hull this is a copy of. */
  copyOf?: HullCode;
  /** Raw project code whose history rows this project duplicates (≥ 99 % identical; H-04b/H-08). */
  duplicateOf?: string;
  /** In the "hulls counted in capacity history" list. */
  isCountedHull?: boolean;
  /** How the classification was decided. */
  classificationSource: ClassificationSource;
}

/**
 * ISO week dimension, joined to the PSR report calendar. Quarter and month are those of the
 * week's **Thursday** (the ISO rule that fixes the week-numbering year).
 */
export interface DimWeek {
  /** `YYYY-Www`. */
  key: IsoWeekKey;
  /** ISO week-numbering year. */
  isoYear: number;
  /** ISO week number 1…53. */
  isoWeek: number;
  /** Monday (ISO date). */
  monday: IsoDate;
  /** Sunday (ISO date). */
  sunday: IsoDate;
  /** Quarter 1…4 (of the Thursday). */
  quarter: number;
  /** `YYYY-Qn` (of the Thursday). */
  quarterKey: string;
  /** Month 1…12 (of the Thursday). */
  month: number;
  /** `YYYY-MM` (of the Thursday). */
  monthKey: string;
  /** PSR report index whose period includes this week (report 1 includes 2025-W52 and 2026-W01). */
  reportIndex?: number;
  /** Report label as found (`2552 - 2601`, `2602` …). */
  reportLabel?: string;
  /** Report publication date (Tue/Wed/Thu/Fri, 2–5 days after the Sunday). */
  reportDate?: IsoDate;
}

/** One node of the WBS tree (per project). */
export interface DimWbs {
  /** Full WBS path as found (`S.040.07.Z01.DCNS.OUT.00`) or a prefix of it for inner nodes. */
  path: string;
  /** Project code as found (`S.040`). */
  project: string;
  /** Canonical hull. */
  hull: HullCode;
  /** Levels: level 1 = project code (never split on its dot), then the dot-split remainder. */
  levels: string[];
  /** Depth = `levels.length` (6 for 99.9 % of leaf paths in the sample). */
  depth: number;
  /** Last segment (`OUT`). Note `ZOO` (letters) and `Z01` are distinct real codes. */
  code: string;
  /** Parent path; `null` at the project level. */
  parentPath: string | null;
  /** Assignments directly on this path (0 for inner nodes). */
  assignmentCount: number;
  /** Where it was first seen. */
  sourceRef?: SourceRef;
}
