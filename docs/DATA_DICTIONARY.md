# Data dictionary

Consolidated and verified from Phase 0 research ([A – PvA workbook](research/A-pva-workbook.md),
[B – P6 queries](research/B-p6-queries.md), [C – Rebalancing](research/C-rebalancing.md)). Where the research
contradicts `SPEC.md` §4/§6, **the research (the data) wins**; every correction is listed in §6 and in
`ASSUMPTIONS.md`. The TypeScript contracts that implement this dictionary are in `packages/contracts/src/data/`
(`FactWeekly`, `FactPsr`, `FactAssignment`, `FactHistory`, `DimTeam`, `DimProject`, `DimWeek`, `DimWbs`,
`RebalancingWorkbookInputs`, `FIELD_CATALOGUE`). All numbers below are derived aggregates from
`docs/research/golden/*.json`; no raw rows are reproduced.

Contents: §1 common conventions · §2 source formats · §3 canonical model · §4 semantic field catalogue ·
§5 detection rules · §6 corrections to the spec.

---

## 1. Common conventions

### 1.1 Text, not numbers
Team, Department, Resource ID, Location, Role, Project, Activity ID, PSR `Code`/`Category No`/`Group No` are
**text** in every source (P6 stores them as shared strings – research B §2.2). Never coerce `"6100"`, `"P600"` or a
numeric-looking Activity ID to a number. String comparisons that mirror workbook formulas (`MATCH`, `COUNTIF`,
`SUMIFS`, `=`) are **case-insensitive**; `LEFT(team,1)="6"` / `"6*"` means "text starts with 6" and includes the
4-digit department codes `6100…6900`.

### 1.2 Excel serial dates and times of day
* 1900 date system, epoch **1899-12-30** (UTC, no time zones). Integer part = day, fraction = time of day:
  `.25` = 06:00, `.604166…` = 14:30. `46341` = Sun 15 Nov 2026 (the P6 data date); `46342` = Mon 16 Nov 2026.
* P6 dates are **always numeric serials** but their number format varies **by row** (`m/d/yy h:mm` on Query2/3,
  `dd-mmm-yy hh:mm` on P6_Data, and **General – no date format – on the 32 / 672 rows appended by the last
  refresh** of P6_Data / P6_History). Decode by **column header**, never by number format.
* Observed times: Planned/Remaining/Early starts mostly 06:00, finishes 14:30; also 10:48, 06:48, 14:18, 09:12,
  10:00, 08:24, 06:05 (non-default calendars). Actual Start/Finish, Data Date, Period Start/End are midnight.
* **Day comparisons use `floor(serial)`.** Example: "Remaining Start ≤ data date + 1 day" must compare
  `floor(46342.25) ≤ 46341 + 1` – a raw compare flags 0 rows instead of 3,581 (B §11).
* Workbook semantics copied by the rebalance model: a blank date is 0 in arithmetic; `INT()` drops the time.
* PSR `Report Date` (column C) is **text** `M/D/YYYY` (135 blanks, all in report 40); the side table
  `AD1:AI46` holds real dates – use it (via `dim_week`) when C is blank.
* Blank cells may be **absent** from the sheet XML (P6_Data) or present-but-empty (Query2): both read as null.

### 1.3 ISO weeks
Weeks are ISO 8601, Monday–Sunday, keyed `YYYY-Www`. 2026 has 53 weeks (`2026-W53` = 28 Dec 2026 … 3 Jan 2027);
W1 2027 = 4 … 10 Jan 2027. Quarter and month of a week are those of its **Thursday** (the ISO year rule), so a
week never belongs to two quarters. P6 history periods are already Monday 00:00 → Sunday 00:00 (start + 6).

### 1.4 Blank, zero, `#N/A`, errors (cell kinds)
Every numeric slot is classified (`CellKind`): `number` (> 0), `zero`, `negative`, `blank`, `na` (`#N/A`),
`value-error` (`#VALUE!` or any other error; text kept), `text`.
* **Blank ≠ zero.** Leading blanks mean "code/hull not yet in the PSR" (S042 rows start at report 20; 699 at 13;
  669 at 25; 12 of the 700 blocks at 33); trailing blanks mean "stopped reporting" (S036 rows end at report 37).
* **Zero** is a reported zero. Exception: zero-filled blocks with **no PSR row** (621 all positions; 658, 668,
  674, 683, 754, 755 S037, 756 and 745 S040–42 only at positions 44–45) – zeros pasted by the W44–45 update
  (PVA-37).
* **Negative** values are corrections (54 negative pairs on 610–690; 89 negative Period Actual and 155 negative
  Period Progress rows in the PSR; 215 negative P6 history rows). Kept as-is, netted into totals.
* **`#N/A`** occurs **only in formula total rows** (block totals, ALL TABLES): "no S-code value in this column",
  i.e. future weeks, plus every Actual total on sheet 700. Treat as a gap, count it, never as an error.
* **`#VALUE!`** occurs exactly 9 times: the broken "Weeks actual > planned" KPI (`BH9` on 610/620, `BJ9` on
  630–690). No text and no error ever occurs inside an S-code numeric slot.

### 1.5 Planned = Period Progress, Actual = Period Actual
On every PvA team sheet the block row **"Planned" equals PSR `Period Progress`** (hours credited/earned in the
week) and **"Actual" equals PSR `Period Actual`** (hours worked) for the same report week × ship × code –
verified on every cell: **13,797 / 0** Planned and **10,859 / 0** Actual matches/mismatches when joined **by
header label** (A §4.2). Example: `610!E9` (612, S037, week 2) = 10 = Period Progress; `610!E10` = 11 = Period
Actual. The UI keeps the users' labels "Planned (earned)" and "Worked / Actual".

### 1.6 Report calendar (45 reports)
Source: `'Raw Data (Parsed)'!AD1:AI46` (Week, Report week, Report date, Ships with own page, Code rows,
Recovered rows), cross-checked against columns A:C of every row (0 conflicts). Golden: `pva-calendar.json`.

| Report | Label | ISO week(s) | Monday … Sunday | Published |
|---:|---|---|---|---|
| 1 | `2552 - 2601` | **2025-W52 + 2026-W01** (combined) | 2025-12-22 … 2026-01-04 | Tue 2026-01-06 |
| 2…45 | `2602` … `2645` | 2026-W02 … **2026-W45** (index = ISO week) | 2026-01-05 … 2026-11-08 | Tue/Wed/Thu/Fri |

* No report missing, no ISO week repeated; 46 ISO weeks covered; reports never reach W53.
* Publication weekday: **Tue 15, Wed 19, Thu 10, Fri 1** (report 36, 2026-09-11), 2–5 days after the Sunday
  (not "always Tuesday").
* Report 1 is keyed **`2026-W01`** in `fact_weekly`/`fact_psr` (`isoWeeksCovered = ['2025-W52','2026-W01']`).
* Ship coverage in the PSR long table: S035 only reports 1 and 16; S036 and S038 stop at 37; S042 from 20;
  `ALL` (All Ships S.036-42) from 19.

### 1.7 Project codes → canonical hulls
Normalisation (B §6):
```
1. s = collapse internal whitespace, trim.
2. match ^(?:(ST|S|T)\s*\.?\s*)?(\d{2,3})(.*)$  (case-insensitive)
   no prefix and 3 digits → prefix S        (038 - IMS - 12/25 → S038)
   prefix S and 2 digits  → left-pad to 3   (defensive; not observed)
   canonical = upper(prefix) + digits        (S.040 → S040, T.120 → T120, ST01 → ST01)
3. suffix = rest without leading "-", ".", "_", spaces; isCopy = suffix ≠ ""; sourceProject = raw string.
4. no match → canonical = upper(raw), isCopy = false, warning `unrecognised-project` (X-03).
5. content rule: a non-copy whose history rows are ≥ 99 % identical to another's is proposed as duplicate (H-04, H-08).
6. copy kind: /^IMS/ snapshot-ims · /^REV \d+/ snapshot-revision · /SIM/ what-if · /^\d+$|^[a-z]+-\d+$/ copy · else partial.
```

| Canonical | Raw spellings (P6 history unless noted) | Copies (isCopy) | Notes |
|---|---|---|---|
| S033, S034, S035 | `S.033`, `S.034`, `S.035`; PSR `S035` | – | counted |
| S036 | `S.036`; PSR `S036` | `S.036-2` (99.39 % identical rows; diverges from 2024-10-07) | counted |
| S037 | `S.037`; PSR `S037` | `S.037-JJS SIM` (99.30 %, what-if) | counted |
| S038 | `S.038`; PSR `S038` | `S.038 - B4` (99.59 %), `038 - IMS - 12/25` (**no `S.` prefix**), 20 × `S.038 - IMS - M/YY[-n\|-Accom]` snapshots (identical families) | counted |
| S040 | `S.040` (P6), `S040` (PSR) | `S.040aa-1` (99.14 %), `S.040-Prefab`, `S.040 - REV 3 - 12/24`, `S.040 - REV 3 - 01/25` | counted; ship "CV3600 Aloha Class-L I" |
| S041 | `S.041`, `S041` | `S.041-1` (**100 % identical**, new in P6_History) | counted; "CV3600 Aloha Class-L II" |
| S042 | `S.042`, `S042` | – | counted; PSR ship name shared with S041 |
| ST01 | `ST01` | – (content: **100 % = T.120**) | not counted |
| ST02 | `ST02` | – (content: **100 % = T.121**) | counted |
| T120 | `T.120` | – (content: = ST01; **94.7 % of its rows = S.040**, 857,204.83 h) | counted (workbook list) |
| T121 | `T.121` | – (content: = ST02) | counted |

`S040` without a dot never occurs in P6 data (it is the PSR spelling). Name-based collisions among non-copies:
none. Content collisions: ST01/T120, ST02/T121 (exact), T120 ⊂≈ S040. Joins with the Rebalancing Inputs use the
**raw** P6 short name (`S.040`). Known ship names (PSR): S035 NSMV III, S036 NSMV IV, S037 NSMV V, S038 SRIV I,
S040 CV3600 Aloha Class-L I, S041/S042 CV3600 Aloha Class-L II.

### 1.8 Team codes, families, departments, classes
* **Family** = first two characters of the team code (`612` → `61`; `6100` → `61`). Names (Rebalancing
  `Inputs!B44:C53`): 60 Production general, 61 Outfitting, 62 Engine room, 63 Prefab, 64 Section assembly,
  65 Hull erection, 66 Shop outfitting, 67 Paint, 68 Test & commissioning, 69 Field support. PSR group names
  differ (upper case, e.g. 61 DOCK OUTFITTING, 62 DOCK OUTFITTING MACHINERY, 63 PREFAB & SUB ASSEMBLY, 64 SECTION
  & GB ASSEMBLY, 65 HULL ERECTION, 66 SHOP OUTFITTING, 67 PAINT & SERVICES, 68 TESTING & COMMISSIONING, 69 SERVICES
  & MAINTENANCE; plus `669 T&M Turnkey Scope` and derived 74/75). 7xx families: 71, 74, 75 (no 72/73).
* **Department** (P6 activity code 147): `6100`…`6900`, `7100` (all 7xx), `P600` (family 60: 600, 601, 607);
  5 blanks. Expected-department rule: 60x → P600; 6[1-9]x → 6[1-9]00; 6[1-9]00 → itself; 7xx → 7100.
* **4-digit `6x00` codes used as Team** (P6 assignments 7 codes / 35 rows; history 8 codes / 3,181 rows /
  583,138.80 h) are **department-level bookings, not roll-ups**: in 0 of 3,181 history rows does the value equal
  the family's 3-digit sum. **Add them** (no double counting); they belong to a family but to no team.
* **Supervisors `6x0`** (610 … 690): indirect. As P6 *Team* only 600 and 680 occur; 610…690 occur as *Resource
  ID* (every 4-digit Team row carries its supervisor resource). Non-team resources: 300, 310, 720.
* **Class** (PSR): every 6xx production code is Direct or Indirect (`Inferred by code (report not split)` in
  reports 1–5, `Reported` after); **Indirect** = 600–607, supervisors 610…690, 693, 697, 699 (Accuracy
  control); 608 Re-Docking is Direct; **7xx = Fixed price** (711 … **756**; no actuals reported); 1xx–4xx, 8xx,
  9xx (management, design, procurement, production management, QA) have no class.
* **Comparable for productivity** (default): Direct 6xx teams except the not-comparable list {693, 697}; never
  supervisors, Indirect or Fixed price. Editable in the team master.
* Team-sheet titles differ from PSR descriptions for 45 codes (abbreviations, typos "Boundry", "CCOT/WBT",
  "Accomodations"). The team master shows the latest PSR description and keeps the history.
* Codes on team sheets but **not in the PSR**: 621, 658, 668, 674, 683, 754. PSR codes not on any team sheet:
  150–901 non-production, 600–608, supervisors, 608 Re-Docking.

**Name drift** (same code, different description; PVA-25):

| Code | Descriptions (ships, report weeks) |
|---|---|
| 612 | General Services (S035–S041, 1–45); Deck Machinery (ALL, S040–S042, 3–45); Tank Outfitting (S040, 21–45) |
| 615 | Electrical Outfitting (all); Electrical (S040, 21–45) |
| 641 | Section Assembly Fitting - G0 (all but S037); Section Assembly I - G0 (S037) |
| 642 | Section Assembly Shipfitting (ALL, S035); Grand Block Assembly III - I0 (S040–S042) |
| 643 | Section Assembly Welding - G0; Section Assembly Welding I - G0 (S037) |
| 669 | T&M Turnkey Work (S040, 1–24); T&M Turnkey Scope (25–45) |
| 699 | blank (13–22); Accuracy control (Indirect, 23–45); T&M Turnkey Scope (Direct, 26–27) |
| 716 | Public Spaces Contract; Accommodation Joinery Contract (S038) |
| 719 | Reefer Plant Contract; Joinery Hot Work Contract (S038) |
| 745 | Hi-Fog Contract; LNG Piping (S040/S041, report 8) |
| 747 | Inergen System Contract; Novec Firefighting Contract (S038) |
| 749 | Diesel Generators Contract; Diesel Generators & Lifeboats Contract (S038); truncated "…Contrac" (S038, 7–10) |

The full code list with team-sheet titles, PSR descriptions, classes and categories is research A §7
(golden `pva-raw-checks.json → teams`, 120 codes).

---

## 2. Source formats

### 2.1 Planned vs Actual PSR-Hours workbook (`pva-workbook`)
23 sheets; `calcPr fullCalcOnLoad="1"`; one Excel table `RawData`; a Python-in-Excel init part (unused).

| Sheet(s) | Role | Parse |
|---|---|---|
| `610` `620` `630` `640` `650` `660` `670` `680` `690` `700` | team sheets: sub-team blocks + ALL TABLES + dashboard + charts | → `fact_weekly` |
| `Raw Data (Parsed)` | PSR long table (A1:Z34109) + report side table (AD1:AI46) | → `fact_psr`, `dim_week` |
| `610-690 Review` (hidden) | data-confidence report | read for PVA-38 (vintage) only; rebuilt live by checks |
| `Productivity Report` | 11 static labels, **no charts, no formulas** | skipped (layout only) → built-in report template |
| `TEMP Dashboard` | 86 chart copies on a small-multiples grid | skipped (charts) → built-in dashboard |
| `610 … 690 Project Cumulative Data` (8 hidden) | cumulative + shaded-gap helper rows | skipped – **recomputed** (stale/missing caches) |

#### Team-sheet block pattern (all 10 sheets)
Every sub-team block is **13 rows** (header + 12 body rows), columns B … last week column:

| Offset | B | C | D … |
|---|---|---|---|
| 0 header | `612 - General Services` (code, ` - `, name; exceptions: `654 -  Hull…` double space, `754 T&C Marine Engineer` no dash) | `Weekly Direct` (59 blocks) / `Weekly Indirect (as reported)` (693, 697) | `Week 1`, `Week 2` … |
| +1 / +2 | `S036` / blank | `Planned` / `Actual` | values |
| +3/+4, +5/+6, +7/+8, +9/+10 | `S037`, `S040`, `S041`, `S042` | Planned / Actual | values |
| +11 / +12 | `Total` / blank | `Total Planned` / `Total Actual` | formulas (`#N/A` when the column is empty) |

* The S-code sits only on the Planned row; the Actual row is the next row with C = `Actual`. S-code order is
  always S036, S037, S040, S041, S042.
* **Locate by pattern**: a row whose D cell is the text `Week 1` starts a block; read contiguous `Week N` labels
  for the width; read rows until B and C are both empty. Header rows: 610 → 6, 21 … 111 (spacing 15); 690 → **3**,
  17, 32 … (spacing 14 then 15); 700 → 4, 18 … 326 (spacing **14**); all others → 4, 19, 34 … (15).
* Week columns: **D…BA (50) on 610/620**, D…BC (52) on 630…700.
* `ALL TABLES` block: B = `<team> – ALL TABLES` (U+2013), C = `Weekly total`, header 17 rows after the last
  sub-block header; its four body rows carry the label in **column B**: `Total Planned`, `Total Actual`,
  `Cumulative Planned`, `Cumulative Actual`. Every ALL TABLES row on 610…690 has exactly 7 `#N/A`.
* Dashboard area: labels in `BD`/values in `BH` (610/620), `BF`/`BJ` (630…700), rows 5–10: Total planned,
  Total actual, Variance, Planned ÷ Actual, Weeks actual > planned (**`#VALUE!`**), Latest week with data
  (`Week 43` on 610/620 although data runs to report 45). 700: `n/a` text.
* Hard-coded total cells (values where formulas are expected): the two most recent week columns of every block
  (`AS/AT` on 610/620, `AU/AV` on 630…700) and the whole 621 block total rows (`620!D15:AT16`). They reconcile.
* Cell comments ("Recovered value…") at `640!AP116:AS116`, `700!AE233:AH233`, `700!AC261`, `700!AH261` mark the
  10 `Derived = Yes` PSR rows.

#### Header trap – labels are right, positions are not (610/620)

| Sheet | Blocks | Cells | Labels at positions | Missing report weeks |
|---|---|---|---|---|
| 610 | 612 … 619 (8) | `AS<hr>:BA<hr>` | positions 42..50 labelled **44..52** | 42, 43 |
| 610 | ALL TABLES (row 128) | `AU128:BA128` | positions 44..50 labelled 46..52 | – (labels wrong: data at positions 42/43 labelled "Week 42/43" holds reports 44/45) |
| 620 | 621, 623, 624 | `AS<hr>:BA<hr>` | positions 42..50 labelled 44..52 | 42, 43 |
| 620 | ALL TABLES (row 51) | `AU51:BA51` | positions 44..50 labelled 46..52 | – |
| 630…700 | all 77 blocks | – | `Week 1..52` in D..BC, no trap | – |

A join of every cell to the PSR proves **the sub-block header label is the report index** (0 mismatches by label,
85 by position, all at positions 42/43 of 610/620). Reports 42 and 43 are **absent** from 610/620. Parser rule:
`reportIndex = N` from the sub-block label `Week N`; keep `position`; never use the ALL TABLES labels (recompute
ALL TABLES from the blocks). No duplicated labels anywhere.

#### Cell-kind census (S-code rows within the week columns)

| Sheet | Planned blank / 0 / >0 / <0 | Actual blank / 0 / >0 / <0 | `#N/A` in block totals (P / A) |
|---|---|---|---|
| 610 | 480 / 1,053 / 459 / 8 | 480 / 1,006 / 510 / 4 | 56 / 56 |
| 620 | 198 / 452 / 100 / 0 | 198 / 443 / 109 / 0 | 21 / 21 |
| 630 | 496 / 1,149 / 427 / 8 | 496 / 1,161 / 417 / 6 | 56 / 56 |
| 640 | 778 / 1,147 / 400 / 15 | 778 / 1,142 / 419 / 1 | 63 / 63 |
| 650 | 748 / 1,298 / 291 / 3 | 748 / 1,250 / 341 / 1 | 106 / 106 |
| 660 | 763 / 1,084 / 231 / 2 | 763 / 1,087 / 229 / 1 | 99 / 99 |
| 670 | 686 / 1,101 / 288 / 5 | 686 / 1,069 / 324 / 1 | 99 / 99 |
| 680 | 376 / 341 / 61 / 2 | 376 / 306 / 98 / 0 | 64 / 64 |
| 690 | 420 / 987 / 152 / 1 | 420 / 951 / 186 / 3 | 54 / 54 |
| 700 | 3,278 / 2,718 / 239 / 5 | **6,240 / 0 / 0 / 0** | 389 / **1,248** |

#### Sheet 700 (fixed-price contracts)
24 blocks (711–719, 741–749, 751–756), spacing 14, **Actual rows entirely blank** (6,240 cells), every Actual
total `#N/A`; Planned matches PSR Period Progress (2,938 / 0). Total planned 349,230. **Block 747 is well-formed**
(rows 214–226; the "duplicated, misaligned S-code rows" of the spec do not exist in this file). 12 blocks start
at position 33. Blocks 754, 755 (S037), 756 hold only W44–45 zeros.

#### `Raw Data (Parsed)` – the PSR long table (34,108 rows)

| Col | Header | Profile |
|---|---|---|
| A | Week | int 1–45 (report index) |
| B | Report Week | text `2552 - 2601`, `2602` … `2645` |
| C | Report Date | **text** `M/D/YYYY`; 135 blank (report 40) |
| D | Ship | S035 (reports 1, 16), S036, S037, S038, S040, S041, S042 (from 20), `ALL` (from 19) |
| E | Ship Name | NSMV III/IV/V, SRIV I, CV3600 Aloha Class-L I / II (S041 **and** S042), All Ships (S.036-42) |
| F | Level | Yard Total 264, Category 2,085, Group 4,890, Code 26,869 |
| G/H | Category No / Category | text `1` Management, `3` DESIGN TOTAL, `4` Procurement & Material Control, `6` PRODUCTION TOTAL (reports 1–5) → PRODUCTION TOTAL (DIRECT) / (INDIRECT) (6–45), `7` FIXED PRICE LABOR CONTRACTS, `8` Production Management, `9` QUALITY & ACCURACY CONTROL |
| I/J | Group No / Group | `60`…`69` (upper-case), `669` T&M Turnkey Scope (234 rows), `74`/`75` with blank Group (4 derived rows) |
| K | Code | text, 131 distinct |
| L | Description | 58 blank (code 699, reports 13–22) |
| M | Coordinator | 99 non-blank |
| N | Class | Direct 16,391 / Indirect 7,315 / Fixed price 4,168 |
| O | Class Basis | `Reported` 26,005; `Inferred by code (report not split)` 1,869 |
| P | Budget | 19,164 filled |
| Q | % Comp | 0–100, 4,706 blank; decreases week-on-week 378 times, never > 100 |
| R/S/T | Overall Actual / Progress / Prod % | cumulative; Actual blank on all fixed-price rows |
| U/V/W | Period Actual / Progress / Prod % | Actual −7,479…54,426 (89 negative, 4,162 blank); Progress never blank (155 negative) |
| X | Source | 54 source PDFs |
| Y/Z | Derived / Note | 10 `Yes` rows ("recovered as All Ships minus other ships") |

Hierarchy: Yard Total → Category → Group (production only) → Code. Code rows under category 7 have no group.
**Yard Total = Σ categories excluding FIXED PRICE LABOR CONTRACTS and PRODUCTION TOTAL (INDIRECT)** (264/264,
tolerance 3 h). Duplicate key: code 699 twice per (report, ship) in reports 26–27 (Direct "T&M Turnkey Scope" +
Indirect "Accuracy control").

#### `610-690 Review` (hidden) – a two-vintage report
Formula columns (hours, ratios, %, W40–43, weekly totals) recalculate **positionally** on the current cells (slot
= column, D = 1; W14 = Q, W36 = AM; "W40–43" = AQ:AT). Hard-coded columns (ratings, negative pairs, active pairs,
sheet 0-Planned %, active teams, S-code status, rationale text) were computed on a **snapshot ending at report 43**
with 610/620 reports 42–43 back-filled from the PSR. Both vintages reproduce exactly (A §3.10); see PVA-11, PVA-38.

#### `6x0 Project Cumulative Data`
Per S-code: title (`S036 - cumulative hours`), `Planned`, `Actual` (running sums over all blocks of the sheet,
positional), helper rows `Gap baseline` = MIN(P, A), `Planned > Actual` = MAX(P − A, 0), `Actual > Planned` =
MAX(A − P, 0). Layouts: 610 (A1:BA48, helpers at rows 30–48), 620…690 (A1:BA34, 7-row blocks). **Cached values are
missing** for 520 formula cells on each of 630, 640, 650, 660, 670, 690 (40 on 610/620, 90 on 680) and helpers are
stale → the app computes cumulative series itself.

### 2.2 Stand-alone PSR extract (`psr-raw`)
The `Raw Data (Parsed)` layout (columns A…Z, optional side table) without team sheets. Same parsing as §2.1.

### 2.3 P6 assignments – Query A (`p6-assignments`: `Query2` / `P6_Data`)
Header in **row 1 from A1**, no title/total rows, Excel `queryTable` named **`Query2`** in both files. 28 columns
(the SQL in `P6_Queries` is authoritative; transcribed in research B §1):

| Col | Header | P6 source | Type / profile (P6_Data) |
|---|---|---|---|
| A | Project | PROJECT.proj_short_name | S.040 7,052 · S.041 6,082 · S.042 5,426 |
| B | task_id | TASK.task_id | number; 244 tasks have > 1 assignment |
| C | taskrsrc_id | TASKRSRC.taskrsrc_id | number, **unique** (key) |
| D | Activity ID | TASK.task_code | text (one all-digit ID); 3 IDs reused across projects |
| E | Activity Name | TASK.task_name | 12,081 end with `[code]` (department bracket code) |
| F | Status | status_code → Not Started / In Progress / Completed | 9,690 / 853 / 8,017 |
| G | Activity Type | task_type | `TT_Task` only |
| H | WBS | `_WBS_Code(wbs_id,'.')` | starts with `<Project>.`; 6 levels for 99.9 % |
| I | Team | ACTVCODE type 1571 | text, 80 codes; never blank (SQL filter `6%`/`7%`) |
| J | Department | ACTVCODE type 147 | 11 values, 5 blank |
| K | Location | ACTVCODE type 1599 | 43 values (`L0`, `L0/M0`, `G0/H0`, `PREFAB` …), 11.8 % blank |
| L | Resource ID | RSRC.rsrc_short_name | text, 84 values |
| M | Role | ROLES.role_short_name | Paint 355, Fit 317, Weld 251, BoundTest 222, StrOut 108, Super 23; 93 % blank |
| N | Budget Hrs | TASKRSRC.target_qty | Σ 4,245,125.84; 1,781 zeros |
| O | Actual Hrs | act_reg_qty + act_ot_qty (ISNULL → 0) | Σ 1,995,838.06; never null |
| P | Remaining Hrs | remain_qty | Σ 2,478,918.89 (600s on S.040–42: **2,163,851.39**) |
| Q/R | Planned Start / Finish | target dates | never blank |
| S/T | Actual Start / Finish | act dates | blank when not started/finished; 1 AF after the data date (2027-02-10) |
| U/V | Remaining Start / Finish | restart / reend | blank on Completed rows |
| W/X/Y | Early Start / Finish, Late Finish | TASK dates | blank ⇔ Total Float blank (8,020 rows) |
| Z | Total Float Hrs | total_float_hr_cnt | −504 … 3,880; 40 negatives |
| AA | Calendar Hrs/Week | CALENDAR.week_hr_cnt | 40 (18,499) · **48** (61, all team 671) |
| AB | Data Date | PROJECT.last_recalc_date | 46341 (= 15 Nov 2026) on every row |

Completeness: Completed → actual dates set (1 row has neither), no remaining/early/float; In Progress → AS set,
remaining/early/float set; Not Started → remaining dates set (3 rows without early/late/float). Rows are sorted by
Project, Team, Activity ID. **Query2 and P6_Data are different refreshes with the same data date** (38/6 rows
added/removed, 1,072 renames, 73 IP→Completed, −87,018 remaining h): diff by `taskrsrc_id`, never by position.
The rebalancing formulas read the sheet **by position** via defined names; the app matches **by header** and
reports missing/extra/reordered columns.

### 2.4 P6 weekly history – Query B (`p6-history`: `Query3` / `P6_History`)
Header row 1 from A1, `queryTable` named **`Query3`**. 8 columns:

| Col | Header | Source | Profile (P6_History) |
|---|---|---|---|
| A | Project | PROJECT.proj_short_name | 42 projects incl. copies |
| B | Project Group | `In Scope` (proj_id 7447–7449 = S.040–S.042) / `Other Project` | 3,337 / 24,158 |
| C | Period Name | FINDATES.fin_dates_name | text `YYYY-MM-DD` = Period Start |
| D | Period Start | FINDATES.start_date | Monday 00:00; 154 periods 2023-12-04 … 2026-12-07 |
| E | Period End | FINDATES.end_date | Sunday 00:00 = start + 6 |
| F | Team | ACTVCODE type 1571 | text, 91 codes (6xx, 7xx, 6x00) |
| G | Actual Hrs | SUM(TRSRCFIN.act_qty) | −18,413.5 … 26,550; Σ 13,159,712.75; 215 negative; 777 zero |
| H | Activities Worked | COUNT(DISTINCT task_id) | 1 … 433 |

Key (Project, Period Start, Team) is unique. Window = 156 weeks back from the **refresh time**, not the data date:
periods run up to 4 weeks after the data date (16, 23, 30 Nov, 7 Dec 2026). Missing weeks: 2023-12-18,
2024-12-23, 2026-01-19, 2026-07-06. Query3 vs P6_History: the first week dropped out (159 rows, 68,146.5 h), copy
project `S.041-1` appeared (785 rows), 1 hours change and 4 activity-count changes in closed weeks.

### 2.5 Manhour Rebalancing workbook (`rebalancing-workbook`)
Sheets: `Inputs` (the only edited sheet), `Results`, `Bottlenecks`, `600 Rebalance`, `Trades`, `Capacity`,
`P6_Data` (§2.3), `P6_History` (§2.4), `P6_Queries` (SQL + field documentation), `Directions` (help text).
The app parses `Inputs` into `RebalancingWorkbookInputs`, `P6_Data`/`P6_History` into the P6 facts, and treats
the output sheets as golden references only (the rebalance package recomputes everything; 2,673 cells reproduced).

`Inputs` (B1:N57) as found:

| Lever | Cell | Value in the file |
|---|---|---|
| Projects / priority / milestone month | B6:D8 | S.040 1 2027-03-31 · S.041 2 2027-09-30 · S.042 3 2028-02-29 |
| Priority check | D9 | `OK` (else `Use each of 1, 2, 3 once`) |
| Margin method / custom / floor / cap / apply to | C12:C16 | Blend / 0.15 / 0 / 0.40 / All remaining work |
| Historical overrun / margin in use (cached) | D17 / D18 | 0.16516613427259985 / 0.15758306713629994 |
| Capacity basis / manual / factor / reserved / std hrs | C21:C25 | Best 13-week average / blank / 1 / 4,000 / 40 |
| Capacity in use (cached) | D26 | 76,379.83769230769 |
| Demand basis / curve / bell σ | C29:C31 | P6 dates / Bell / 0.2 |
| Target completion / chart family | C36 / C37 | 2028-04-30 / `'67` (text) |
| Data date / plan start / target quarter # (cached) | D38:D40 | 2026-11-15 / 2026-11-16 / 7 |
| Trade families | B44:C53 | 60 … 69 with names (§1.8) |
| Hulls counted in capacity history | H44:H57 | S.033, S.034, S.035, S.036, S.037, S.038, S.040, S.041, S.042, ST02, T.120, T.121 (no S.039, no ST01) |
| Teams excluded from margin history | J44:J49 | 607, 655 |
| Teams to watch | M44:M55 | 671, 672, 673, 651, 653, 654, 617, 646, 618, 698, 697, 645 |

Data validations: priorities `1,2,3`; margin `Historical,Custom,Blend`; apply-to `All remaining work,Not-started
work only`; basis `Best 13-week average,Recent 26-week average,Manual`; demand `P6 dates,Curve`; curve
`Flat,Front-loaded,Back-loaded,Bell`. The model itself is specified in `docs/REBALANCING_SPEC.md` (rebalance stream)
and research C.

---

## 3. Canonical model

All tables are per dataset (`datasetId` on every fact row) and every fact row carries a `sourceRef`
(`{ fileName, sheet, cell | range, row? }`) for "Show source".

### 3.1 `fact_weekly` (`FactWeekly`) – one row per source × hull × team × report week
Built from PvA team-sheet blocks (`source = 'pva-team-sheet'`, 610…700, ALL TABLES excluded – recomputed) and,
optionally, PSR Code rows (`source = 'psr-raw'`: `planned = Period Progress`, `actual = Period Actual`).

| Field | Rule |
|---|---|
| `hull`, `sourceProject` | S-code of the Planned row → canonical (§1.7); raw kept |
| `team` | 3-digit code from the block title (`612`) – same meaning as P6 `Team` and PSR `Code` |
| `teamSheet` | sheet name (`610` … `700`); absent for PSR rows |
| `subTeam` | reserved (no finer split exists in the files) |
| `workstream` | block title as found (`612 - General Services`) – the Review's workstream (62 on 610…690) |
| `reportIndex` | **from the sub-block header label** `Week N` (not the position) |
| `isoWeek`, `isoWeeksCovered` | via the report calendar (report 1 → `2026-W01`, covers 2025-W52 + 2026-W01) |
| `weekLabel`, `position` | header text and 1-based column position (D = 1) |
| `isLabelPositionMismatch` | `weekLabel ≠ "Week <position>"` (610/620 positions 42–50) |
| `planned`, `actual` | numeric value or `null` (blank / non-numeric); negatives kept |
| `isBlankPlanned`, `isBlankActual`, `rawPlanned`, `rawActual`, `raw*Text` | cell kinds (§1.4) |
| `sourceRef` | pair range, Planned row above Actual row (`610!G37:G38`) |

Slots that exist only as position (610/620 positions 51–52 with no column, future weeks) produce no row; empty
future slots inside the width produce rows only when the parser is asked for dense output (checks use the cell
kinds of existing rows).

### 3.2 `fact_psr` (`FactPsr`) – the PSR long table
All columns A…Z (§2.1) with `reportDate` parsed (null when blank – use `dim_week.reportDate`), `hull` (null for
`ALL`, `isAllShips`), `levelDepth` (Yard Total 0 … Code 3), `nodeKey` (`YT`, `C6`, `C6/G61`, `C6/G61/612`,
`C7/753`) and `parentKey`, plus `isoWeek`/`isoWeeksCovered`.

### 3.3 `fact_assignment` (`FactAssignment`) – P6 assignments
All 28 columns (§2.3; dates as serials, null when blank) plus:

| Derived field | Rule |
|---|---|
| `hull`, `isCopy` | §1.7 (assignment projects map 1:1: S.040/S.041/S.042) |
| `eac` | `actualHrs + remainingHrs` |
| `growthPct` | row value `eac / budgetHrs − 1`; null when budget = 0 (filters only). As a measure it is always hours-weighted: Σ (eac − budget) / Σ budget = Σ eac / Σ budget − 1 (A-60) |
| `growthHrs` *(query-derived)* | `eac − budgetHrs` (positive = overrun; −VAC) |
| `vac` | `budgetHrs − eac` |
| `floatWeeks` | `totalFloatHrs ÷ calendarHrsPerWeek` (40 when blank/0); null when float blank. (The rebalancing trade check divides by the standard 40 h instead – rebalance package.) |
| `isOverdue` | `floor(remainingStart) ≤ floor(dataDate) + 1` (calendar days; 3,581 rows: In Progress 848 of 853, Not Started 2,733) |
| `isFirstWeek` | workbook "first week": `remainingFinish < planStart + 7`, planStart = dataDate + 1 (6.885 % of 600s remaining) |
| `family` | first two characters of `team` |
| `expectedDepartment` | rule of §1.8 |
| `isSixHundreds` | team text starts with `6` |
| `isDepartmentCode` | team is a 4-digit `6x00` code |
| `wbsLevels` | **strip the project prefix (it contains a dot), then split on `.`**; level 1 = project (`S.040`, `07`, `Z01`, `DCNS`, `OUT`, `00`). `ZOO` (letters) and `Z01` are different real codes – never "fix". |
| `nameBracketCode` | `[code]` at the end of the activity name, trimmed |
| `remainingDurationDays`, `slippageDays` | `floor(RF) − floor(RS)`, `floor(RF) − floor(PF)` |

### 3.4 `fact_history` (`FactHistory`) – P6 weekly actuals
All 8 columns plus `hull`, `isCopy`, `isoWeek` (of Period Start), `family`, `isSixHundreds`, `isDepartmentCode`,
`isCountedHull` (project ∈ counted list – workbook default, editable via scenario / team master),
`isAfterDataDate` (`periodStart > dataDate`; the data date comes from an assignments dataset of the same pull,
else the user's choice), `duplicateOf` (H-04/H-08).

### 3.5 Dimensions
* **`dim_team`** (`DimTeam`): union of all sources; `code` (text), `name` (latest PSR description, else team-sheet
  title, else P6 code), `nameHistory[{name, source, sourceDetail, firstSeen, lastSeen, ships}]`, `hasNameDrift`,
  `family`, `familyName`, `department`, `class`, `isSupervisor`, `isDepartmentCode`, `comparableForProductivity`,
  `sources`, `isEdited` (team-master definition applied).
* **`dim_project`** (`DimProject`): one row per key – canonical hull for primaries (all spellings in `aliases`),
  raw code for copies; `isCopy`, `copyKind`, `suffix`, `name`, `copyOf`, `duplicateOf`, `isCountedHull`,
  `classificationSource` (`rule` / `content` / `user`).
* **`dim_week`** (`DimWeek`): every ISO week touched by any dataset; `key`, `isoYear`, `isoWeek`, `monday`,
  `sunday` (ISO dates), `quarter`/`quarterKey`, `month`/`monthKey` (of the Thursday), `reportIndex`,
  `reportLabel`, `reportDate` (from the side table; report 1 is attached to both 2025-W52 and 2026-W01).
* **`dim_wbs`** (`DimWbs`): WBS tree nodes per project (`path`, `levels`, `depth`, `code`, `parentPath`,
  `assignmentCount`); level-3 values BLK 13,447 · ZOO 2,208 · Z01 1,297 · GEN 1,123 · TAC 478 · 300 6 · 100 1.
* **`rebalancing_inputs`** (`RebalancingWorkbookInputs`): the Inputs values of §2.5.

---

## 4. Semantic field catalogue

`FIELD_CATALOGUE` (`packages/contracts/src/data/fields.ts`) – the names charts, filters and templates bind to.
The resolver tries the exact name, then synonyms (case- and punctuation-insensitive; every synonym maps to
exactly one field – tested). A column value `dim_team.family` means "looked up through the row's team code";
`dim_week.*` through its ISO week. Regenerate this table with
`pnpm --filter @chartmaker/contracts exec tsx scripts/print-field-catalogue.ts`.

| Field | Label | Type | Role | Unit | Default agg | Tables (column if different) | Synonyms |
|---|---|---|---|---|---|---|---|
| `dataset` | Dataset | string | dimension |  | none | fact_weekly (`datasetId`), fact_psr (`datasetId`), fact_assignment (`datasetId`), fact_history (`datasetId`) | dataset id, datasetId, upload |
| `source` | Source | string | dimension |  | none | fact_weekly | weekly source |
| `hull` | Hull | string | dimension |  | none | fact_weekly, fact_psr, fact_assignment, fact_history, dim_project (`canonical`), dim_wbs | ship, s-code, scode, hull code, vessel, canonical project |
| `project` | Project (as found) | string | dimension |  | none | fact_weekly (`sourceProject`), fact_psr (`ship`), fact_assignment, fact_history, dim_wbs | sourceProject, proj_short_name, project code, raw project |
| `shipName` | Ship name | string | dimension |  | none | fact_psr, dim_project (`name`) | Ship Name, hull name |
| `isCopy` | Copy / snapshot | boolean | dimension |  | none | fact_assignment, fact_history, dim_project | copy, is copy, snapshot |
| `isCountedHull` | Counted in capacity | boolean | dimension |  | none | fact_history, dim_project | counted hull, hulls counted |
| `projectGroup` | Project group | string | dimension |  | none | fact_history | Project Group, scope |
| `team` | Team | string | dimension |  | none | fact_weekly, fact_psr (`code`), fact_assignment, fact_history, dim_team (`code`) | team code, code, crew, trade code, activity code 1571 |
| `teamName` | Team name | string | dimension |  | none | fact_weekly (`dim_team.name`), fact_psr (`description`), fact_assignment (`dim_team.name`), fact_history (`dim_team.name`), dim_team (`name`) | Description, team description, name |
| `teamSheet` | Team sheet | string | dimension |  | none | fact_weekly | sheet, team group, supervisor group |
| `subTeam` | Sub-team | string | dimension |  | none | fact_weekly | sub team, subteam |
| `workstream` | Workstream | string | dimension |  | none | fact_weekly | block, block title, sub-team block |
| `family` | Trade family | string | dimension |  | none | fact_weekly (`dim_team.family`), fact_psr (`dim_team.family`), fact_assignment, fact_history, dim_team | trade family, trade, family code |
| `familyName` | Trade family name | string | dimension |  | none | fact_weekly (`dim_team.familyName`), fact_psr (`dim_team.familyName`), fact_assignment (`dim_team.familyName`), fact_history (`dim_team.familyName`), dim_team | trade name, family description |
| `department` | Department | string | dimension |  | none | fact_weekly (`dim_team.department`), fact_psr (`dim_team.department`), fact_assignment, fact_history (`dim_team.department`), dim_team | Department, dept, activity code 147 |
| `class` | Class | string | dimension |  | none | fact_weekly (`dim_team.class`), fact_psr, fact_assignment (`dim_team.class`), fact_history (`dim_team.class`), dim_team | Class, labour class, direct/indirect |
| `classBasis` | Class basis | string | dimension |  | none | fact_psr | Class Basis |
| `isSupervisor` | Supervisor code | boolean | dimension |  | none | dim_team | supervisor |
| `comparable` | Comparable for productivity | boolean | dimension |  | none | fact_weekly (`dim_team.comparableForProductivity`), dim_team (`comparableForProductivity`) | comparableForProductivity, comparable for productivity |
| `isDepartmentCode` | Department-level code | boolean | dimension |  | none | fact_assignment, fact_history, dim_team | 4-digit code, department code |
| `isSixHundreds` | 600s scope | boolean | dimension |  | none | fact_assignment, fact_history | 600s, six hundreds |
| `isoWeek` | ISO week | week | dimension |  | none | fact_weekly, fact_psr, fact_history, dim_week (`key`) | week, iso week, week key, yyyy-www |
| `isoYear` | ISO year | number | dimension |  | none | fact_weekly (`dim_week.isoYear`), fact_psr (`dim_week.isoYear`), fact_history (`dim_week.isoYear`), dim_week | year, iso year |
| `quarter` | Quarter | string | dimension |  | none | fact_weekly (`dim_week.quarterKey`), fact_psr (`dim_week.quarterKey`), fact_history (`dim_week.quarterKey`), dim_week (`quarterKey`) | qtr, quarter key |
| `month` | Month | string | dimension |  | none | fact_weekly (`dim_week.monthKey`), fact_psr (`dim_week.monthKey`), fact_history (`dim_week.monthKey`), dim_week (`monthKey`) | month key, yyyy-mm |
| `weekStart` | Week start (Monday) | date | dimension |  | none | fact_weekly (`dim_week.monday`), fact_psr (`dim_week.monday`), fact_history (`periodStart`), dim_week (`monday`) | monday, Period Start, period start |
| `weekEnd` | Week end (Sunday) | date | dimension |  | none | fact_weekly (`dim_week.sunday`), fact_psr (`dim_week.sunday`), fact_history (`periodEnd`), dim_week (`sunday`) | sunday, Period End, period end |
| `periodName` | Period name | string | dimension |  | none | fact_history | Period Name, fin_dates_name |
| `reportWeek` | Report week | number | dimension |  | none | fact_weekly (`reportIndex`), fact_psr (`reportIndex`), dim_week (`reportIndex`) | reportIndex, report index, psr week, report number |
| `reportLabel` | Report week label | string | dimension |  | none | fact_psr (`reportWeekLabel`), dim_week | report week label, yyww |
| `reportDate` | Report date | date | dimension |  | none | fact_psr, dim_week | Report Date, publication date |
| `weekLabel` | Week header label | string | dimension |  | none | fact_weekly | header label, week label |
| `position` | Column position | number | dimension |  | none | fact_weekly | slot, week slot, column position |
| `planned` | Planned (earned) hours | number | measure | hours | sum | fact_weekly, fact_psr (`periodProgress`) | Planned, planned hours, earned, earned hours, Period Progress, credited hours |
| `actual` | Worked (actual) hours | number | measure | hours | sum | fact_weekly, fact_psr (`periodActual`), fact_history (`actualHrs`) | Actual, worked, worked hours, Period Actual, hours worked, act_qty |
| `gap` | Worked − Planned | number | measure | hours | sum | fact_weekly, fact_psr | gap, variance, W-P, worked minus planned |
| `ratio` | Planned / Worked | number | measure | ratio | ratio(planned, actual); only `ratio` allowed | fact_weekly, fact_psr | P/W, planned/worked, productivity ratio, Planned ÷ Actual |
| `rawPlanned` | Planned cell kind | string | dimension |  | none | fact_weekly | planned cell kind |
| `rawActual` | Actual cell kind | string | dimension |  | none | fact_weekly | actual cell kind |
| `isBlankPlanned` | Planned blank | boolean | dimension |  | none | fact_weekly | planned blank |
| `isBlankActual` | Actual blank | boolean | dimension |  | none | fact_weekly | actual blank |
| `isLabelPositionMismatch` | Label ≠ position | boolean | dimension |  | none | fact_weekly | label position mismatch |
| `level` | PSR level | string | dimension |  | none | fact_psr | Level, hierarchy level |
| `categoryNo` | Category no | string | dimension |  | none | fact_psr | Category No |
| `category` | Category | string | dimension |  | none | fact_psr | Category |
| `groupNo` | Group no | string | dimension |  | none | fact_psr | Group No |
| `group` | Group | string | dimension |  | none | fact_psr | Group, psr group |
| `coordinator` | Coordinator | string | dimension |  | none | fact_psr | Coordinator |
| `sourcePdf` | Source PDF | string | dimension |  | none | fact_psr | source pdf, psr source |
| `derived` | Recovered (derived) row | boolean | dimension |  | none | fact_psr | Derived |
| `pctComplete` | % complete | number | measure | percent | avg | fact_psr | % Comp, percent complete |
| `overallActual` | Overall actual | number | measure | hours | max | fact_psr | Overall Actual, cumulative actual |
| `overallProgress` | Overall progress | number | measure | hours | max | fact_psr | Overall Progress, cumulative progress |
| `overallProdPct` | Overall prod % | number | measure | percent | avg | fact_psr | Overall Prod % |
| `periodProdPct` | Period prod % | number | measure | percent | avg | fact_psr | Period Prod % |
| `status` | Status | string | dimension |  | none | fact_assignment | Status, status_code |
| `activityId` | Activity ID | string | dimension |  | none | fact_assignment | Activity ID, task_code |
| `activityName` | Activity name | string | dimension |  | none | fact_assignment | Activity Name, task_name |
| `activityType` | Activity type | string | dimension |  | none | fact_assignment | Activity Type, task_type |
| `taskId` | Task id | number | dimension |  | none | fact_assignment | task_id |
| `taskrsrcId` | Assignment id | number | dimension |  | none | fact_assignment | taskrsrc_id, assignment id |
| `wbs` | WBS | string | dimension |  | none | fact_assignment, dim_wbs (`path`) | WBS, wbs path, _WBS_Code |
| `wbsL1` | WBS level 1 | string | dimension |  | none | fact_assignment (`wbsLevels[0]`), dim_wbs (`levels[0]`) | wbs level 1, wbs1, wbs_l1 |
| `wbsL2` | WBS level 2 | string | dimension |  | none | fact_assignment (`wbsLevels[1]`), dim_wbs (`levels[1]`) | wbs level 2, wbs2, wbs_l2 |
| `wbsL3` | WBS level 3 | string | dimension |  | none | fact_assignment (`wbsLevels[2]`), dim_wbs (`levels[2]`) | wbs level 3, wbs3, wbs_l3 |
| `wbsL4` | WBS level 4 | string | dimension |  | none | fact_assignment (`wbsLevels[3]`), dim_wbs (`levels[3]`) | wbs level 4, wbs4, wbs_l4 |
| `wbsL5` | WBS level 5 | string | dimension |  | none | fact_assignment (`wbsLevels[4]`), dim_wbs (`levels[4]`) | wbs level 5, wbs5, wbs_l5 |
| `wbsL6` | WBS level 6 | string | dimension |  | none | fact_assignment (`wbsLevels[5]`), dim_wbs (`levels[5]`) | wbs level 6, wbs6, wbs_l6 |
| `location` | Location | string | dimension |  | none | fact_assignment | Location, activity code 1599 |
| `resource` | Resource | string | dimension |  | none | fact_assignment (`resourceId`) | Resource ID, resourceId, rsrc_short_name |
| `role` | Role | string | dimension |  | none | fact_assignment | Role, role_short_name |
| `nameBracketCode` | Name bracket code | string | dimension |  | none | fact_assignment | bracket code |
| `expectedDepartment` | Expected department | string | dimension |  | none | fact_assignment | expected dept |
| `isOverdue` | Overdue (starts ≤ data date + 1 day) | boolean | dimension |  | none | fact_assignment | overdue |
| `isFirstWeek` | Dated in first week | boolean | dimension |  | none | fact_assignment | first week, stacked on data date |
| `plannedStart` | Planned start | date | dimension |  | none | fact_assignment | Planned Start, target_start_date |
| `plannedFinish` | Planned finish | date | dimension |  | none | fact_assignment | Planned Finish, target_end_date |
| `actualStart` | Actual start | date | dimension |  | none | fact_assignment | Actual Start, act_start_date |
| `actualFinish` | Actual finish | date | dimension |  | none | fact_assignment | Actual Finish, act_end_date |
| `remainingStart` | Remaining start | date | dimension |  | none | fact_assignment | Remaining Start, restart_date |
| `remainingFinish` | Remaining finish | date | dimension |  | none | fact_assignment | Remaining Finish, reend_date |
| `earlyStart` | Early start | date | dimension |  | none | fact_assignment | Early Start, early_start_date |
| `earlyFinish` | Early finish | date | dimension |  | none | fact_assignment | Early Finish, early_end_date |
| `lateFinish` | Late finish | date | dimension |  | none | fact_assignment | Late Finish, late_end_date |
| `dataDate` | Data date | date | dimension |  | none | fact_assignment | Data Date, last_recalc_date |
| `budget` | Budget hours | number | measure | hours | sum | fact_assignment (`budgetHrs`), fact_psr | Budget Hrs, Budget, target_qty, budgeted units |
| `actualHrs` | Actual hours (to date) | number | measure | hours | sum | fact_assignment | Actual Hrs, actual to date, act_reg_qty |
| `remaining` | Remaining hours | number | measure | hours | sum | fact_assignment (`remainingHrs`) | Remaining Hrs, remain_qty, remaining hours |
| `eac` | EAC (actual + remaining) | number | measure | hours | sum | fact_assignment | estimate at completion, EAC |
| `vac` | VAC (budget − EAC) | number | measure | hours | sum | fact_assignment | variance at completion, VAC |
| `growthHrs` | Growth vs budget (hours) | number | measure | hours | sum | fact_assignment | growth hours, EAC − budget, overrun hours |
| `growthPct` | Growth vs budget (%) | number | measure | fraction | ratio(growthHrs, budget); only `ratio` allowed | fact_assignment | growth, growth %, overrun |
| `totalFloat` | Total float (hrs) | number | measure | hours | avg | fact_assignment (`totalFloatHrs`) | Total Float Hrs, total_float_hr_cnt, float hours |
| `floatWeeks` | Float (weeks) | number | measure | weeks | avg | fact_assignment | float weeks, float |
| `calendarHrsPerWeek` | Calendar hrs/week | number | measure | hours/week | avg | fact_assignment | Calendar Hrs/Week, week_hr_cnt |
| `remainingDurationDays` | Remaining duration (days) | number | measure | days | avg | fact_assignment | remaining duration |
| `slippageDays` | Slippage (days) | number | measure | days | avg | fact_assignment | slippage, finish slip |
| `activitiesWorked` | Activities worked | number | measure | count | sum | fact_history | Activities Worked |
| `hoursPerActivity` | Hours per activity | number | measure | hours | ratio(actual, activitiesWorked); only `ratio` allowed | fact_history | hours/activity |
| `isAfterDataDate` | After data date | boolean | dimension |  | none | fact_history | future period |
| `rowCount` | Rows | number | measure | count | count | fact_weekly, fact_psr, fact_assignment, fact_history | count, rows, number of rows |
| `rating` | Data-confidence rating *(computed by checks)* | string | dimension |  | none | fact_weekly | data confidence, confidence rating, Rating |
| `severity` | Highest check severity *(computed by checks)* | string | dimension |  | none | fact_weekly, fact_psr, fact_assignment, fact_history | check severity |
| `flagged` | Flagged by checks *(computed by checks)* | boolean | dimension |  | none | fact_weekly, fact_psr, fact_assignment, fact_history | only flagged, has finding |

---

## 5. Source detection

Detection uses sheet names, header cells and Excel table names – never the file name.

| Kind | Rule (all must hold unless noted) | Evidence recorded |
|---|---|---|
| `pva-workbook` | ≥ 1 sheet whose name is a team code `6x0`/`700` with a `Week 1` header in column D, **and** a sheet with the PSR header (`Week`, `Report Week`, `Report Date`, `Ship`, `Level`, … `Period Progress`) | matched sheets, `RawData` table name |
| `psr-raw` | the PSR header set on a sheet, no team sheets | header cells |
| `p6-assignments` | a header row containing `taskrsrc_id` **and** `Remaining Hrs` (table `Query2` is a supporting hint) | header cells, table name |
| `p6-history` | a header row containing `Period Start` **and** `Activities Worked` (table `Query3`) | header cells, table name |
| `rebalancing-workbook` | sheets `Inputs` and `600 Rebalance` (or `Results` + `Trades`), plus embedded P6 tables | sheet names |

A rebalancing workbook yields the Inputs metadata plus the embedded assignments and history datasets; the
`Rebalancing Dataset Queries.xlsx` file yields two datasets (Query2, Query3).

---

## 6. Corrections to `SPEC.md` (data wins)

| Spec statement | What the data shows | Source |
|---|---|---|
| §4.2 "values are positional: value *i* is report week *i*" | **Wrong on 610/620**: the sub-block label is the report week; positions 42/43 hold reports 44/45; reports 42/43 are missing. Labels = positions on 630…700. | A §0.1, §4.2 |
| §4.2 block start rows | also row 4 on all other sheets; spacing 15 (14 on 700 and 690's first gap) | A §2.1 |
| §4.2 week columns | 52 on 630…700, **50 on 610/620** | A §2.1 |
| §4.2 sheet 700 "malformed block 747" | 747 is well-formed; the oddities are no Actuals, Planned-only charts, `n/a` dashboard | A §2.6 |
| §4.2 report date "Tuesday after the week" | Tue 15 / Wed 19 / Thu 10 / Fri 1; Report Date column is text with 135 blanks | A §6 |
| §4.2 category list | category 6 has three spellings over time; group 669 and derived 74/75 exist | A §4.1 |
| §4.2 Review "52 week slots", "Recent (W40–43)" | slots are **column positions**; W40–43 = fixed columns AQ:AT; ratings/active pairs/negatives are a W1–43 snapshot | A §3 |
| §4.2 helper rows "stacked as areas" | stacked **columns** (gap 70, overlap 100) under two lines; per-block "shaded gap" = up/down bars | A §8 |
| §4.2 Productivity Report sections / TEMP Dashboard grid | no charts on the Productivity Report; TEMP S-code columns only for 610/620, 630 band shows 640 charts | A §5 |
| §4.1 fixed-price codes 711–752 | 711–**756** (753 Outside Paint, 754 T&C Marine Engineer, 755 LNG Piping, 756 Piping Penetration…) | A §7 |
| §4.1 name drift list | also 612 (3 names), 615, 643, 669, 699, 745 | A §7 |
| §4.1 "6100 … are department roll-ups" | department-level **bookings**, not roll-ups – add them | B §7.3 |
| §4.1 "Codes 6x0 are supervisors" | as Team only 600 and 680 occur in P6; 610…690 appear as Resource IDs | B §7.3 |
| §4.3 row counts | Query2 18,528; P6_Data 18,560; Query3 **26,823**; P6_History **27,495** | B §9 |
| §4.3 "most not-started work is dated on the first day after the data date" | 28.2 % of Not Started; it is **In Progress** work (848 of 853) that is stacked there | B §9.3 |
| §4.3 "607 under 7100/6700/P600" | P600 is 607's normal department; real mismatches 6600 ×2, 6700 ×1, 7100 ×2, plus 669→7100, 667→6100, 615→6600, 5 blanks | B §9.4 |
| §4.3 Role "mostly Super" | Paint 355, Fit 317, Weld 251, BoundTest 222, StrOut 108, Super 23 | B §9.8 |
| §4.3 Location values | 43 values incl. multi-values `L0/M0`, `G0/H0` | B §9.9 |
| §4.3 Calendar Hrs/Week usually 40 | 40 or 48 (team 671 only) | B §9.10 |
| §4.3 WBS levels | strip the project prefix first (it contains a dot) | B §4.3 |
| §6 `isOverdue` "remaining start ≤ data date + 1 day" | must compare calendar days (floor) | B §11 |
| §4.3 history | 154 weeks with 4 missing; window relative to refresh time; periods after the data date | B §9.13 |
| §9.1 counted hulls | T.120 duplicates ST01 and 94.7 % of S.040; T.121 = ST02 – Best-13 capacity 80,379.84 would be 59,861.74 without them (kept for parity, flagged H-08) | B §5.2 |
